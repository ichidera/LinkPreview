import { randomUUID } from 'node:crypto';
import { chromium, type Browser, type BrowserContext, type Page, type Response } from 'playwright';
import type {
  CheckItem,
  Issue,
  NetworkSummary,
  ScanReport,
  Screenshot,
  TargetInfo,
} from '../shared/types.js';
import { AssetStore } from './assets.js';
import { placeholderLetterFor } from './color.js';
import {
  LIMITS_NOTE,
  MAX_SCREENSHOTS_BYTES,
  NAV_TIMEOUT_MS,
  NETWORK_IDLE_MS,
  SCAN_TIMEOUT_MS,
  SCREENSHOT_TIMEOUT_MS,
  SETTLE_PAUSE_MS,
  SETTLE_TIMEOUT_MS,
  VIEWPORTS,
} from './constants.js';
import { collectA11yChecks } from './checks/a11y.js';
import { collectCrossOriginCheck } from './checks/cross-origin.js';
import { collectIconsChecks } from './checks/icons.js';
import { collectPerfChecks } from './checks/perf.js';
import { collectSeoChecks } from './checks/seo.js';
import { collectSocialChecks } from './checks/social.js';
import { ScanError, errorMessage } from './errors.js';
import { probeFocusVisible, collectA11yData } from './extract/a11y-data.js';
import { loadManifest } from './extract/manifest.js';
import { MetaIndex } from './extract/meta.js';
import { INIT_SCRIPT, collectPageData } from './extract/page-data.js';
import { ResourceFetcher, humanizeRequestError } from './fetcher.js';
import { buildManualChecklist } from './manual-checklist.js';
import { NetworkPolicy } from './network.js';
import { buildPreviews } from './previews/build.js';
import { resolveIcons } from './previews/icons.js';
import { scoreIssues } from './scoring.js';
import { probeTlsCertificate } from './tls.js';
import { detectTor, torUnavailableError, type TorStatus } from './tor.js';
import { originOf, parseTargetInput } from './url.js';

export interface ScanInput {
  url: string;
  allowThirdParty?: boolean;
}

export interface ScanDependencies {
  env?: NodeJS.ProcessEnv;
}

const CHROMIUM_ARGS = [
  '--disable-background-networking',
  '--disable-component-update',
  '--disable-default-apps',
  '--disable-domain-reliability',
  '--disable-sync',
  '--metrics-recording-only',
  '--no-first-run',
];

const DEVICE_LABELS: Record<Screenshot['device'], string> = {
  desktop: 'Desktop 1440×900',
  tablet: 'Tablet 820×1180',
  phone: 'Phone 390×844',
};

const SHOT_PLAN: { device: Screenshot['device']; colorScheme: Screenshot['colorScheme'] }[] = [
  { device: 'desktop', colorScheme: 'light' },
  { device: 'desktop', colorScheme: 'dark' },
  { device: 'tablet', colorScheme: 'light' },
  { device: 'tablet', colorScheme: 'dark' },
  { device: 'phone', colorScheme: 'light' },
  { device: 'phone', colorScheme: 'dark' },
];

interface CaptureResult {
  screenshots: Screenshot[];
  warnings: string[];
}

async function captureScreenshots(page: Page, deadline: number): Promise<CaptureResult> {
  const screenshots: Screenshot[] = [];
  const warnings: string[] = [];
  let skippedForTime = 0;

  try {
    await page.evaluate(() => {
      window.scrollTo(0, 0);
      const active = document.activeElement as HTMLElement | null;
      if (active && typeof active.blur === 'function') active.blur();
    });
  } catch {
    // Non-fatal: the page may already be in an odd state.
  }

  for (const shot of SHOT_PLAN) {
    const timeLeft = deadline - Date.now();
    if (timeLeft < 1200) {
      skippedForTime += 1;
      continue;
    }
    const viewport = VIEWPORTS[shot.device];
    try {
      await page.setViewportSize(viewport);
      await page.emulateMedia({ colorScheme: shot.colorScheme });
      await page.waitForTimeout(140);
      const buffer = await page.screenshot({
        type: 'jpeg',
        quality: 70,
        fullPage: false,
        animations: 'disabled',
        caret: 'hide',
        scale: 'css',
        timeout: Math.max(500, Math.min(SCREENSHOT_TIMEOUT_MS, deadline - Date.now())),
      });
      if (buffer.byteLength > MAX_SCREENSHOTS_BYTES) {
        warnings.push(`The ${DEVICE_LABELS[shot.device]} ${shot.colorScheme} screenshot exceeded the ${Math.round(MAX_SCREENSHOTS_BYTES / (1024 * 1024))} MB cap and was skipped.`);
        continue;
      }
      screenshots.push({
        id: `${shot.device}-${shot.colorScheme}`,
        label: `${DEVICE_LABELS[shot.device]} — ${shot.colorScheme}`,
        device: shot.device,
        width: viewport.width,
        height: viewport.height,
        colorScheme: shot.colorScheme,
        dataUrl: `data:image/jpeg;base64,${buffer.toString('base64')}`,
        bytes: buffer.byteLength,
      });
    } catch (error) {
      warnings.push(`Could not capture the ${DEVICE_LABELS[shot.device]} ${shot.colorScheme} screenshot (${humanizeRequestError(errorMessage(error))}).`);
    }
  }

  if (skippedForTime > 0) {
    warnings.push(`The scan time budget ran out before ${skippedForTime} of ${SHOT_PLAN.length} screenshots could be captured.`);
  }
  return { screenshots, warnings };
}

/**
 * Run one complete local scan: parse the target, enforce the network policy (and Tor for .onion),
 * load the page in headless Chromium, build previews, collect checks/issues/scores and screenshots.
 * Every network request the scan makes goes through the policy; nothing is sent elsewhere.
 */
export async function runScan(input: ScanInput, deps: ScanDependencies = {}): Promise<ScanReport> {
  const env = deps.env ?? process.env;
  const startedAt = new Date().toISOString();
  const started = Date.now();
  const deadline = started + SCAN_TIMEOUT_MS;
  const scanId = randomUUID();
  const allowThirdParty = input.allowThirdParty === true;
  const parsed = parseTargetInput(input.url);

  const remaining = (cap: number): number => Math.max(250, Math.min(cap, deadline - Date.now()));
  const ensureBudget = (stage: string): void => {
    if (Date.now() >= deadline - 300) {
      throw new ScanError('SCAN_TIMEOUT', `The scan exceeded its ${Math.round(SCAN_TIMEOUT_MS / 1000)}-second time budget ${stage}.`);
    }
  };

  // .onion targets are only attempted when a local Tor SOCKS proxy is reachable.
  let torStatus: TorStatus | null = null;
  if (parsed.kind === 'onion') {
    torStatus = await detectTor(env);
    if (!torStatus.available || !torStatus.proxy) throw torUnavailableError(torStatus);
  }
  const torProxy = torStatus?.proxy ?? null;

  let browser: Browser | null = null;
  let context: BrowserContext | null = null;
  try {
    try {
      browser = await chromium.launch({
        headless: true,
        args: CHROMIUM_ARGS,
        ...(torProxy ? { proxy: { server: torProxy } } : {}),
      });
    } catch (error) {
      throw new ScanError(
        'BROWSER_UNAVAILABLE',
        `Could not launch the bundled headless Chromium (${humanizeRequestError(errorMessage(error))}). Install browser binaries with "npx playwright install chromium" and try again.`,
      );
    }

    const initialOrigin = originOf(parsed.candidates[0] ?? '') ?? null;
    const policy = new NetworkPolicy(initialOrigin, {
      thirdPartyAllowed: allowThirdParty,
      isOnion: parsed.kind === 'onion',
    });

    context = await browser.newContext({
      viewport: VIEWPORTS.desktop,
      colorScheme: 'light',
      locale: 'en-US',
      serviceWorkers: 'block',
      // Self-signed certificates are only tolerated for local addresses (and a warning is shown).
      ignoreHTTPSErrors: parsed.kind === 'local',
      ...(torProxy ? { proxy: { server: torProxy } } : {}),
    });
    await context.addInitScript(INIT_SCRIPT);

    let mainPage: Page | null = null;
    let allowNavigation = true;

    // Every request the page makes passes through this policy and is aborted when blocked.
    await context.route('**/*', async (route) => {
      const request = route.request();
      try {
        let isMainNavigation = false;
        if (allowNavigation && mainPage && request.isNavigationRequest()) {
          try {
            isMainNavigation = request.frame() === mainPage.mainFrame();
          } catch {
            isMainNavigation = false;
          }
        }
        if (isMainNavigation) {
          // Server redirects and scheme-less https→http fallback are top-level navigations of the target.
          policy.allowTopLevelNavigation(request.url());
          await route.continue();
          return;
        }
        if (policy.check(request.url(), request.resourceType(), 'page')) {
          await route.continue();
        } else {
          await route.abort('blockedbyclient');
        }
      } catch {
        // The page or request may be gone already; nothing useful to do.
      }
    });

    // ------------------------------------------------------------ Navigate
    ensureBudget('before loading the page');
    const candidatesTried: TargetInfo['candidatesTried'] = [];
    let response: Response | null = null;
    let page: Page | null = null;
    for (const candidate of parsed.candidates) {
      ensureBudget('while loading the page');
      // Use a fresh tab per candidate: Chromium's chrome-error page can otherwise
      // interrupt an immediate fallback navigation (https → http).
      const attemptPage = await context.newPage();
      mainPage = attemptPage;
      attemptPage.on('dialog', (dialog) => {
        void dialog.dismiss().catch(() => undefined);
      });
      try {
        const result = await attemptPage.goto(candidate, { waitUntil: 'domcontentloaded', timeout: remaining(NAV_TIMEOUT_MS) });
        if (result) {
          response = result;
          page = attemptPage;
          candidatesTried.push({ url: candidate, ok: true });
          break;
        }
        candidatesTried.push({ url: candidate, ok: false, error: 'Navigation returned no response' });
      } catch (error) {
        candidatesTried.push({ url: candidate, ok: false, error: humanizeRequestError(errorMessage(error)) });
      }
      await attemptPage.close().catch(() => undefined);
      if (Date.now() >= deadline - 500) {
        throw new ScanError('SCAN_TIMEOUT', `The scan exceeded its ${Math.round(SCAN_TIMEOUT_MS / 1000)}-second time budget while loading the page.`, { candidatesTried });
      }
    }
    if (!response || !page) {
      const lastError = [...candidatesTried].reverse().find((attempt) => !attempt.ok)?.error ?? 'request failed';
      const message =
        parsed.kind === 'onion'
          ? `The .onion address could not be reached through the Tor proxy (${lastError}). No request left the Tor proxy.`
          : `The page could not be loaded${candidatesTried.length > 1 ? ` (tried ${candidatesTried.map((attempt) => attempt.url).join(' then ')})` : ''}: ${lastError}.`;
      throw new ScanError('UNREACHABLE', message, { candidatesTried });
    }
    const activePage: Page = page;
    context.on('page', (extra) => {
      if (extra !== activePage) void extra.close().catch(() => undefined);
    });
    allowNavigation = false;

    const landedUrl = activePage.url();
    const landedOrigin = originOf(landedUrl);
    if (landedOrigin) policy.setInitialOrigin(landedOrigin);
    const httpStatus = response.status();

    // Let late scripts, fonts and lazy requests settle briefly (bounded).
    let loadReached = true;
    try {
      await activePage.waitForLoadState('load', { timeout: remaining(SETTLE_TIMEOUT_MS) });
    } catch {
      loadReached = false;
    }
    try {
      await activePage.waitForLoadState('networkidle', { timeout: Math.min(NETWORK_IDLE_MS, remaining(NETWORK_IDLE_MS)) });
    } catch {
      // Busy pages (polling, animations) never go idle; that is fine.
    }
    await activePage.waitForTimeout(Math.max(0, Math.min(SETTLE_PAUSE_MS, deadline - Date.now())));

    ensureBudget('after loading the page');
    const raw = await collectPageData(activePage);
    const finalUrl = raw.url || activePage.url();
    const finalParsed = new URL(finalUrl);
    const finalOrigin = originOf(finalUrl);
    if (finalOrigin) policy.setInitialOrigin(finalOrigin);
    const finalScheme: TargetInfo['scheme'] = finalParsed.protocol === 'https:' ? 'https' : 'http';

    let selfSignedWarning: string | null = null;
    if (parsed.kind === 'local' && finalScheme === 'https') {
      const port = finalParsed.port ? Number(finalParsed.port) : 443;
      const tlsProbe = await probeTlsCertificate(finalParsed.hostname, port);
      if (!tlsProbe.trusted) {
        selfSignedWarning = `Local HTTPS certificate at ${finalParsed.host} is not trusted (${tlsProbe.error ?? 'certificate error'}). LinkPreview accepted it for this local address — self-signed certificates are allowed only for local targets with this warning. Real browsers normally show a security warning for it.`;
      }
    }

    // ------------------------------------------------------ Assets & previews
    ensureBudget('while fetching supporting assets');
    const meta = new MetaIndex(raw);
    const store = new AssetStore(new ResourceFetcher(context.request, policy));
    const letter = placeholderLetterFor(finalParsed.host);
    const manifest = await loadManifest(meta, store);
    const resolvedIcons = await resolveIcons({ meta, manifest, assets: store, finalUrl, letter });
    const built = await buildPreviews({
      raw,
      meta,
      manifest,
      icons: resolvedIcons,
      assets: store,
      finalUrl,
      letter,
    });

    // ------------------------------------------------------------- A11y data
    ensureBudget('while measuring accessibility');
    await activePage.setViewportSize(VIEWPORTS.phone);
    await activePage.waitForTimeout(120);
    const a11y = await collectA11yData(activePage);
    const focus = await probeFocusVisible(activePage);

    // ----------------------------------------------------------------- Checks
    ensureBudget('while running checks');
    const seo = await collectSeoChecks({ raw, meta, finalUrl, store, scanId });
    const social = collectSocialChecks({ raw, meta, finalUrl, shareImages: built.shareImages });
    const iconChecks = collectIconsChecks({
      raw,
      meta,
      manifest,
      icons: resolvedIcons,
      pwa: built.previews.icons.pwa,
      finalUrl,
      kind: parsed.kind,
    });
    const a11yChecks = collectA11yChecks({ raw, a11y, focus });
    const crossOrigin = collectCrossOriginCheck({ raw, meta, finalUrl, kind: parsed.kind });

    // ------------------------------------------------------------ Screenshots
    const capture = await captureScreenshots(activePage, deadline);

    const perf = collectPerfChecks({ raw, finalUrl, blocked: policy.snapshot().blocked });

    const checks: CheckItem[] = [
      ...seo.checks,
      ...social.checks,
      ...iconChecks.checks,
      ...a11yChecks.checks,
      ...crossOrigin.checks,
      ...perf.checks,
    ];
    const issues: Issue[] = [
      ...seo.issues,
      ...social.issues,
      ...iconChecks.issues,
      ...a11yChecks.issues,
      ...crossOrigin.issues,
      ...perf.issues,
    ];
    const scores = scoreIssues(issues);
    const network: NetworkSummary = policy.snapshot();

    const warnings: string[] = [];
    if (selfSignedWarning) warnings.push(selfSignedWarning);
    if (parsed.kind === 'local' && finalScheme === 'https' && !selfSignedWarning) {
      warnings.push('Local HTTPS certificate was trusted, but certificates for local addresses are still accepted without browser-style interstitial checks.');
    }
    const failedCandidate = candidatesTried.find((attempt) => !attempt.ok);
    if (!parsed.explicitScheme && failedCandidate) {
      warnings.push(`The https:// version could not be loaded (${failedCandidate.error ?? 'failed'}); fell back to ${finalUrl}.`);
    }
    if (httpStatus >= 400) {
      warnings.push(`The page responded with HTTP ${httpStatus}; the report describes that response.`);
    }
    if (!loadReached) {
      warnings.push(`The page did not reach its load event within ${Math.round(SETTLE_TIMEOUT_MS / 1000)} seconds; results may be incomplete.`);
    }
    warnings.push(...crossOrigin.warnings);
    warnings.push(...capture.warnings);
    if (parsed.kind === 'onion' && torStatus) {
      warnings.push(`.onion target fetched through the Tor SOCKS proxy at ${torStatus.proxy}; every page and supporting-asset request used that proxy.`);
    }

    const durationMs = Date.now() - started;
    const report: ScanReport = {
      version: 1,
      scanId,
      startedAt,
      durationMs,
      target: {
        input: input.url,
        finalUrl,
        origin: finalOrigin ?? finalParsed.origin,
        host: finalParsed.host,
        kind: parsed.kind,
        scheme: finalScheme,
        httpStatus,
        candidatesTried,
        selfSignedWarning,
        tor: torStatus ? { used: true, proxy: torProxy } : null,
        thirdPartyAllowed: allowThirdParty,
        browserVersion: browser.version(),
      },
      previews: built.previews,
      screenshots: capture.screenshots,
      checks,
      issues,
      scores,
      manualChecklist: buildManualChecklist(),
      network,
      performance: perf.performance,
      warnings: [...new Set(warnings)],
      limits: [...LIMITS_NOTE],
    };
    return report;
  } finally {
    if (context) await context.close().catch(() => undefined);
    if (browser) await browser.close().catch(() => undefined);
  }
}
