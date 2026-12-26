// End-to-end UI tests backed by real headless-Chromium scans of local fixture sites.
// Verifies the complete report renders, scanned-page payloads stay inert in the UI and in the
// exported file, the export loads with no scripts/network/CSP violations, and the UI only talks
// to its own local origin.

import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import { runScan } from '../../src/core/scan.js';
import { createLinkPreviewServer, type LinkPreviewServer, type ListenInfo } from '../../src/server/app.js';
import {
  GOOD_DESCRIPTION,
  GOOD_OG_TITLE,
  GOOD_TITLE,
  INJECTION_DESCRIPTION,
  INJECTION_OG_IMAGE_ALT,
  INJECTION_OG_TITLE,
  INJECTION_TITLE,
  startFixtureSite,
  type FixtureSite,
} from '../helpers/fixture.js';
import { monitorPage, type CspViolation, type PageMonitor } from '../helpers/ui.js';

// Scripts and tests run from the project root; the built UI lives here after `node scripts/build.mjs`.
const WEB_ROOT = resolve('dist/web/web');
const DOWNLOAD_DIR = resolve('test-results', 'e2e-downloads');
// An unreachable local SOCKS endpoint makes the session report deterministic without any Tor daemon.
const TEST_ENV: NodeJS.ProcessEnv = { ...process.env, LINKPREVIEW_TOR_SOCKS: 'socks5://127.0.0.1:1' };
const SCAN_WAIT_MS = 90_000;
const EXPORT_WAIT_MS = 20_000;
const EXPORT_SETTLE_MS = 200;

interface AppSession {
  context: BrowserContext;
  page: Page;
  monitor: PageMonitor;
}

let browser: Browser;
let app: LinkPreviewServer;
let info: ListenInfo;
let baseOrigin = '';
let goodSite: FixtureSite;
let injectionSite: FixtureSite;

before(async () => {
  mkdirSync(DOWNLOAD_DIR, { recursive: true });
  goodSite = await startFixtureSite('good');
  injectionSite = await startFixtureSite('injection');
  app = createLinkPreviewServer({ env: TEST_ENV, webRoot: WEB_ROOT, scan: runScan });
  info = await app.listen(0);
  baseOrigin = new URL(info.url).origin;
  browser = await chromium.launch({ headless: true });
});

after(async () => {
  await browser?.close();
  await app?.close();
  await Promise.all([goodSite?.close(), injectionSite?.close()]);
});

async function openApp(): Promise<AppSession> {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
  const page = await context.newPage();
  const monitor = await monitorPage(page);
  await page.goto(info.url, { waitUntil: 'load' });
  await page.waitForSelector('#tor-status.is-unavailable', { timeout: 10_000 });
  return { context, page, monitor };
}

function assertNoPageProblems(monitor: PageMonitor, violations: CspViolation[]): void {
  assert.deepEqual(monitor.pageErrors, [], 'uncaught page errors');
  assert.deepEqual(monitor.consoleErrors, [], 'console errors or warnings');
  assert.deepEqual(violations, [], 'CSP violations');
}

function assertOnlyOriginRequests(requests: string[], origin: string): void {
  const foreign = requests.filter((url) => !url.startsWith(origin));
  assert.deepEqual(foreign, [], 'requests outside the allowed origin');
}

test('real scan through the UI renders the complete report and only talks to the local server', async () => {
  const { context, page, monitor } = await openApp();
  try {
    assert.equal(await page.locator('#scan-limits').textContent(), 'Up to 2048 characters and 90 seconds per scan.');
    assert.match(
      (await page.locator('#tor-status-text').textContent()) ?? '',
      /not reachable at 127\.0\.0\.1:1 \(set by LINKPREVIEW_TOR_SOCKS\)/,
    );

    // Scheme-less local address: https is tried first, fails, and http is used with a warning.
    const schemeLess = `127.0.0.1:${goodSite.port}`;
    await page.fill('#url-input', schemeLess);
    await page.click('#scan-button');
    await page.waitForSelector('.report #overview', { timeout: SCAN_WAIT_MS });
    await page.waitForFunction(
      () => document.getElementById('scan-status')?.textContent?.startsWith('Scan complete in ') === true,
      undefined,
      { timeout: SCAN_WAIT_MS },
    );

    assert.equal(await page.locator('#scan-error').isHidden(), true);
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'report-title');
    assert.equal(await page.locator('#report-title').textContent(), schemeLess);
    assert.equal(await page.locator('.identity-url').textContent(), `${goodSite.origin}/`);

    const chips = await page.locator('.identity .chip').allTextContents();
    assert.ok(chips.includes('HTTP 200'));
    assert.ok(chips.includes('Local / private address'));
    assert.ok(chips.includes('HTTP'));
    assert.ok(chips.includes('Third-party requests blocked'));
    assert.ok(chips.some((chip) => chip.startsWith('Scanned in ')));

    assert.equal(await page.locator('.report-section').count(), 10);
    assert.equal(await page.locator('.score-card').count(), 4);
    assert.equal(await page.locator('.social-card').count(), 8);
    assert.equal(await page.locator('.shot-card').count(), 6);
    assert.equal(await page.locator('.issue-card').count(), 0);
    assert.equal(await page.locator('.check-item').count(), 49);
    assert.equal(await page.locator('.manual-item').count(), 23);

    const scores = await page.locator('.score-card').evaluateAll((cards) =>
      cards.map((card) => [
        card.getAttribute('data-score-category'),
        card.querySelector('.score-number')?.textContent,
        card.querySelector('.score-head .badge')?.textContent,
      ]),
    );
    assert.deepEqual(scores, [
      ['seo', '100', 'Grade A+'],
      ['social', '100', 'Grade A+'],
      ['icons', '100', 'Grade A+'],
      ['accessibility', '100', 'Grade A+'],
    ]);

    const warning = page.locator('#overview .notice-warn');
    assert.equal(await warning.count(), 1);
    assert.match((await warning.locator('.notice-title').textContent()) ?? '', /^1 warning from this scan$/);
    const warningText = (await warning.textContent()) ?? '';
    assert.ok(warningText.includes('The https:// version could not be loaded'));
    assert.ok(warningText.includes(`fell back to ${goodSite.origin}/.`));

    const platforms = await page
      .locator('.social-card')
      .evaluateAll((cards) => cards.map((card) => card.getAttribute('data-platform')));
    assert.deepEqual(platforms, ['whatsapp', 'facebook', 'linkedin', 'x', 'telegram', 'discord', 'slack', 'pinterest']);

    const whatsapp = page.locator('.social-card[data-platform="whatsapp"]');
    const whatsappText = (await whatsapp.textContent()) ?? '';
    assert.ok(whatsappText.includes(GOOD_OG_TITLE));
    const whatsappSources = await whatsapp.locator('.prov-source code').allTextContents();
    assert.ok(whatsappSources.includes('<meta property="og:title">'));
    assert.ok(whatsappSources.includes('<meta property="og:image">'));
    assert.ok(whatsappText.includes('first choice'));

    const searchText = (await page.locator('#search').textContent()) ?? '';
    assert.ok(searchText.includes(GOOD_TITLE));
    assert.ok(searchText.includes(GOOD_DESCRIPTION));
    const searchSources = await page.locator('#search .prov-source code').allTextContents();
    assert.ok(searchSources.includes('<title>'));
    assert.ok(searchSources.includes('<meta name="description">'));

    const browserText = (await page.locator('#browser').textContent()) ?? '';
    assert.ok(browserText.includes('Local HTTP — not encrypted'));
    assert.ok(browserText.includes(`Address bar URL`) || browserText.includes('Address bar'));
    const browserSources = await page.locator('#browser .prov-source code').allTextContents();
    assert.ok(browserSources.includes('<title>'));
    assert.ok(browserSources.includes('<meta name="theme-color">'));
    assert.ok(browserSources.includes('final page URL'));

    const shotSources = await page
      .locator('.shot-card img')
      .evaluateAll((images) => images.map((image) => (image as HTMLImageElement).getAttribute('src') ?? ''));
    assert.equal(shotSources.length, 6);
    for (const src of shotSources) assert.ok(src.startsWith('data:image/jpeg;base64,'), src.slice(0, 32));

    // Lightbox opens from the screenshot card and closes with Escape.
    const desktopLight = page.locator('[data-shot-id="desktop-light"]');
    const cardSrc = await desktopLight.locator('img').getAttribute('src');
    await desktopLight.locator('button').click();
    await page.waitForFunction(() => document.getElementById('lightbox')?.hasAttribute('open') === true);
    assert.equal(await page.locator('#lightbox-caption').textContent(), 'Desktop 1440×900 — light');
    assert.equal(await page.locator('#lightbox-image').getAttribute('src'), cardSrc);
    assert.equal(
      await page.locator('#lightbox-image').getAttribute('alt'),
      'Screenshot: Desktop 1440×900 — light',
    );
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.getElementById('lightbox')?.hasAttribute('open') === false);

    // Manual checklist ticks are live in the UI.
    const firstBox = page.locator('#checklist input[type="checkbox"]').first();
    assert.equal(await firstBox.isChecked(), false);
    await firstBox.check();
    assert.equal(await firstBox.isChecked(), true);

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    assert.ok(overflow <= 0, `report overflows horizontally by ${overflow}px`);

    assertNoPageProblems(monitor, await monitor.cspViolations());
    assertOnlyOriginRequests(monitor.requests, baseOrigin);
    assert.deepEqual(monitor.failedRequests, []);
  } finally {
    await context.close();
  }
});

test('hostile scanned-page payloads stay inert in the UI and in the exported offline report', async () => {
  const { context, page, monitor } = await openApp();
  try {
    await page.fill('#url-input', injectionSite.origin);
    await page.click('#scan-button');
    await page.waitForSelector('.report #overview', { timeout: SCAN_WAIT_MS });
    await page.waitForFunction(
      () => document.getElementById('scan-status')?.textContent?.startsWith('Scan complete in ') === true,
      undefined,
      { timeout: SCAN_WAIT_MS },
    );

    // Live report: no injected markup, no executed handler, payload text present literally.
    const live = await page.evaluate(() => {
      const report = document.querySelector('.report');
      const images = Array.from(document.querySelectorAll('.report img'));
      return {
        pwned: (window as unknown as { __pwned?: number }).__pwned ?? null,
        dangerousElements: document.querySelectorAll('.report script, .report iframe, .report object, .report embed')
          .length,
        handlerAttributes: document.querySelectorAll(
          '.report [onerror], .report [onload], .report [onmouseover], .report [onclick]',
        ).length,
        injectedImages: document.querySelectorAll('.report img[src="x"]').length,
        partnerWidget: document.querySelectorAll('[data-partner-widget]').length,
        nonDataImages: images.filter((img) => !(img.getAttribute('src') ?? '').startsWith('data:image/')).length,
        // Only data: images and in-page #fragment links may carry src/href; evidence text is inert.
        externalAttrs: Array.from(document.querySelectorAll('.report [src], .report [href]')).flatMap((element) => {
          const found: string[] = [];
          const src = element.getAttribute('src');
          const href = element.getAttribute('href');
          if (src !== null && !src.startsWith('data:image/')) found.push(`src=${src}`);
          if (href !== null && !href.startsWith('#')) found.push(`href=${href}`);
          return found;
        }),
        reportText: report?.textContent ?? '',
      };
    });
    assert.equal(live.pwned, null, 'an injected handler executed in the UI page');
    assert.equal(live.dangerousElements, 0);
    assert.equal(live.handlerAttributes, 0);
    assert.equal(live.injectedImages, 0);
    assert.equal(live.partnerWidget, 0);
    assert.equal(live.nonDataImages, 0);
    assert.deepEqual(live.externalAttrs, [], 'report rendered a resource outside data: or in-page links');
    for (const payload of [INJECTION_TITLE, INJECTION_DESCRIPTION, INJECTION_OG_TITLE, INJECTION_OG_IMAGE_ALT]) {
      assert.ok(live.reportText.includes(payload), `payload not shown as literal text: ${payload.slice(0, 40)}`);
    }

    const issueIds = await page
      .locator('.issue-card')
      .evaluateAll((cards) => cards.map((card) => card.getAttribute('data-issue-id')));
    assert.deepEqual(issueIds, ['seo-title-long', 'social-og-url-missing', 'icons-apple-touch-missing']);
    const scores = await page.locator('.score-card').evaluateAll((cards) =>
      cards.map((card) => [
        card.getAttribute('data-score-category'),
        card.querySelector('.score-number')?.textContent,
      ]),
    );
    assert.deepEqual(scores, [
      ['seo', '97'],
      ['social', '97'],
      ['icons', '92'],
      ['accessibility', '100'],
    ]);
    // The rejected theme-color meta must not have supplied a colour; the manifest colour is marked as a fallback.
    const themeTokens = (await page.locator('#browser .theme-token').allTextContents()).join(' | ');
    assert.ok(themeTokens.includes('#1d4ed8'));
    assert.ok(themeTokens.includes('fallback used'));

    // Tick one checklist item so the export must freeze it.
    const boxes = page.locator('#checklist input[type="checkbox"]');
    assert.ok((await boxes.count()) >= 2);
    await boxes.first().check();

    assertNoPageProblems(monitor, await monitor.cspViolations());
    assertOnlyOriginRequests(monitor.requests, baseOrigin);
    assert.deepEqual(monitor.failedRequests, []);

    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: EXPORT_WAIT_MS }),
      page.click('#export-report'),
    ]);
    assert.match(download.suggestedFilename(), /^linkpreview-127\.0\.0\.1-\d+-\d{8}-\d{4}\.html$/);
    const savedPath = resolve(DOWNLOAD_DIR, 'injection-export.html');
    await download.saveAs(savedPath);
    await page.waitForFunction(
      () => document.getElementById('export-report')?.textContent === 'Export downloaded ✓',
      undefined,
      { timeout: EXPORT_WAIT_MS },
    );

    const html = readFileSync(savedPath, 'utf8');
    assert.ok(html.startsWith('<!doctype html>'));
    assert.ok(
      html.includes(
        `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">`,
      ),
    );
    assert.ok(html.includes(`<title>LinkPreview report — 127.0.0.1:${injectionSite.port}</title>`));
    assert.equal(/<script\b/i.test(html), false, 'exported HTML contains a raw script tag');
    assert.equal(/<iframe\b/i.test(html), false, 'exported HTML contains a raw iframe tag');
    assert.equal(/<img src=x/i.test(html), false, 'exported HTML contains a raw injected img tag');
    assert.equal(/<svg onload/i.test(html), false, 'exported HTML contains a raw injected svg tag');
    assert.ok(html.includes('&lt;script&gt;window.__pwned=1&lt;/script&gt;'), 'escaped title payload missing');
    assert.ok(html.includes('&lt;img src=x onerror='), 'escaped attribute payload missing');
    assert.ok(html.includes('&lt;iframe src=javascript:window.__pwned=6&gt;'), 'escaped iframe payload missing');
    assert.ok(html.includes('&lt;svg onload='), 'escaped svg payload missing');
    assert.equal(html.includes('id="export-report"'), false);
    assert.equal(html.includes('data-copy-fix'), false);
    // The string still appears inside the inlined print CSS selector; no element may carry the attribute.
    assert.equal(html.includes('data-export-remove='), false);
    assert.equal((html.match(/<style\b/g) ?? []).length, 1);
    assert.equal(/<link\b[^>]*rel=["']?stylesheet/i.test(html), false);
    assert.ok(html.includes('class="export-banner"'));

    // Open the saved file offline: no network, no scripts, no CSP violations, state frozen.
    const exportContext = await browser.newContext({ viewport: { width: 1440, height: 1000 }, offline: true });
    try {
      const exportPage = await exportContext.newPage();
      const exportMonitor = await monitorPage(exportPage);
      await exportPage.goto(pathToFileURL(savedPath).href, { waitUntil: 'load' });
      await exportPage.waitForTimeout(EXPORT_SETTLE_MS);

      const facts = await exportPage.evaluate(() => {
        const report = document.querySelector('.report');
        const inputs = Array.from(document.querySelectorAll('input')) as HTMLInputElement[];
        const images = Array.from(document.querySelectorAll('.report img'));
        return {
          pwned: (window as unknown as { __pwned?: number }).__pwned ?? null,
          scripts: document.querySelectorAll('script').length,
          sections: document.querySelectorAll('.report-section').length,
          socialCards: document.querySelectorAll('.social-card').length,
          shots: document.querySelectorAll('.shot-card').length,
          issues: document.querySelectorAll('.issue-card').length,
          checks: document.querySelectorAll('.check-item').length,
          scores: Array.from(document.querySelectorAll('.score-card')).map((card) => [
            card.getAttribute('data-score-category'),
            card.querySelector('.score-number')?.textContent,
          ]),
          exportButton: document.getElementById('export-report') !== null,
          copyButtons: document.querySelectorAll('[data-copy-fix]').length,
          removeMarkers: document.querySelectorAll('[data-export-remove]').length,
          buttons: document.querySelectorAll('button').length,
          inputsDisabled: inputs.length > 0 && inputs.every((input) => input.disabled),
          checkedCount: inputs.filter((input) => input.checked).length,
          firstChecked: inputs[0]?.checked ?? false,
          banner: document.querySelector('.export-banner')?.textContent ?? '',
          reportText: report?.textContent ?? '',
          imagesAllData:
            images.length > 0 && images.every((img) => (img.getAttribute('src') ?? '').startsWith('data:image/')),
          // Escaped evidence text may mention URLs, but no element may actually reference an external resource.
          externalAttrs: Array.from(document.querySelectorAll('[src], [href]')).flatMap((element) => {
            const found: string[] = [];
            const src = element.getAttribute('src');
            const href = element.getAttribute('href');
            if (src !== null && !src.startsWith('data:image/')) found.push(`src=${src}`);
            if (href !== null && !href.startsWith('#')) found.push(`href=${href}`);
            return found;
          }),
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        };
      });

      assert.equal(facts.pwned, null);
      assert.equal(facts.scripts, 0);
      assert.equal(facts.sections, 10);
      assert.equal(facts.socialCards, 8);
      assert.equal(facts.shots, 6);
      assert.equal(facts.issues, 3);
      assert.equal(facts.checks, 49);
      assert.deepEqual(facts.scores, [
        ['seo', '97'],
        ['social', '97'],
        ['icons', '92'],
        ['accessibility', '100'],
      ]);
      assert.equal(facts.exportButton, false);
      assert.equal(facts.copyButtons, 0);
      assert.equal(facts.removeMarkers, 0);
      assert.equal(facts.buttons, 0);
      assert.equal(facts.inputsDisabled, true);
      assert.equal(facts.checkedCount, 1);
      assert.equal(facts.firstChecked, true);
      assert.ok(facts.banner.includes(`Scanned ${injectionSite.origin}/`));
      assert.ok(facts.banner.includes('static file, no scripts, no network requests'));
      assert.ok(facts.imagesAllData);
      assert.deepEqual(facts.externalAttrs, [], 'exported document references an external resource');
      assert.ok(facts.overflow <= 0, `export overflows horizontally by ${facts.overflow}px`);
      for (const payload of [INJECTION_TITLE, INJECTION_DESCRIPTION, INJECTION_OG_TITLE, INJECTION_OG_IMAGE_ALT]) {
        assert.ok(facts.reportText.includes(payload), `payload missing from export: ${payload.slice(0, 40)}`);
      }

      assertNoPageProblems(exportMonitor, await exportMonitor.cspViolations());
      const nonFileRequests = exportMonitor.requests.filter(
        (url) => !url.startsWith('file://') && !url.startsWith('data:'),
      );
      assert.deepEqual(nonFileRequests, []);
      assert.deepEqual(exportMonitor.failedRequests, []);
    } finally {
      await exportContext.close();
    }
  } finally {
    await context.close();
  }
});
