// Fast UI interactions against a deterministic stub report (no Chromium scan per test):
// rendering and provenance, copy-fix clipboard, third-party toggle, error states, .onion without
// Tor, and the offline HTML export opened in an offline browser context.

import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import { runScan, type ScanInput } from '../../src/core/scan.js';
import type { ScanReport } from '../../src/shared/types.js';
import { createLinkPreviewServer, type LinkPreviewServer, type ListenInfo } from '../../src/server/app.js';
import {
  makeStubReport,
  STUB_CHECKLIST_ITEM,
  STUB_DESCRIPTION,
  STUB_EVIDENCE,
  STUB_FIX_TEXT,
  STUB_HOST,
  STUB_INPUT_URL,
  STUB_ISSUE_ID,
  STUB_LIMIT,
  STUB_PERF_NOTE,
  STUB_PRIVACY_FIX_TEXT,
  STUB_SECOND_CHECKLIST_ITEM,
  STUB_TITLE,
  STUB_UNSCORED_ISSUE_ID,
  STUB_WARNING,
} from '../helpers/report.js';
import { monitorPage, type CspViolation, type PageMonitor } from '../helpers/ui.js';

// Scripts and tests run from the project root; the built UI lives here after `node scripts/build.mjs`.
const WEB_ROOT = resolve('dist/web/web');
const DOWNLOAD_DIR = resolve('test-results', 'e2e-downloads');
// An unreachable local SOCKS endpoint keeps Tor checks deterministic and offline.
const TEST_ENV: NodeJS.ProcessEnv = { ...process.env, LINKPREVIEW_TOR_SOCKS: 'socks5://127.0.0.1:1' };
const TOR_PROXY_MESSAGE = "Tor's SOCKS proxy is not reachable at 127.0.0.1:1 (set by LINKPREVIEW_TOR_SOCKS)";
const REPORT_WAIT_MS = 20_000;
const EXPORT_WAIT_MS = 20_000;
const EXPORT_SETTLE_MS = 200;
const COPY_FEEDBACK_TIMEOUT_MS = 5_000;
const EXPORT_BUTTON_RESET_TIMEOUT_MS = 6_000;

interface AppSession {
  context: BrowserContext;
  page: Page;
  monitor: PageMonitor;
}

let browser: Browser;
let app: LinkPreviewServer;
let info: ListenInfo;
let baseOrigin = '';

/** Stub URL requests answer instantly from makeStubReport; everything else takes the real path. */
function stubAwareScan(input: ScanInput, deps: { env: NodeJS.ProcessEnv }): Promise<ScanReport> {
  return input.url.includes(STUB_HOST) ? Promise.resolve(makeStubReport(input)) : runScan(input, deps);
}

before(async () => {
  mkdirSync(DOWNLOAD_DIR, { recursive: true });
  app = createLinkPreviewServer({ env: TEST_ENV, webRoot: WEB_ROOT, scan: stubAwareScan });
  info = await app.listen(0);
  baseOrigin = new URL(info.url).origin;
  browser = await chromium.launch({ headless: true });
});

after(async () => {
  await browser?.close();
  await app?.close();
});

async function openApp(suffix = ''): Promise<AppSession> {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: baseOrigin });
  const page = await context.newPage();
  const monitor = await monitorPage(page);
  await page.goto(`${info.url}${suffix}`, { waitUntil: 'load' });
  await page.waitForSelector('#tor-status.is-unavailable', { timeout: 10_000 });
  return { context, page, monitor };
}

async function waitForReport(page: Page): Promise<void> {
  await page.waitForSelector('.report #overview', { timeout: REPORT_WAIT_MS });
  await page.waitForFunction(
    () => document.getElementById('scan-status')?.textContent?.startsWith('Scan complete in ') === true,
    undefined,
    { timeout: REPORT_WAIT_MS },
  );
}

async function submitScan(page: Page, url: string): Promise<void> {
  await page.fill('#url-input', url);
  await page.click('#scan-button');
}

function assertCleanExpectations(monitor: PageMonitor, violations: CspViolation[]): void {
  assert.deepEqual(monitor.pageErrors, [], 'uncaught page errors');
  assert.deepEqual(monitor.consoleErrors, [], 'console errors or warnings');
  assert.deepEqual(violations, [], 'CSP violations');
  const foreign = monitor.requests.filter((url) => !url.startsWith(baseOrigin));
  assert.deepEqual(foreign, [], 'requests outside the local app origin');
  assert.deepEqual(monitor.failedRequests, []);
}

test('stub report renders provenance, scores and checklist; copy-fix buttons write the exact fix text', async () => {
  const { context, page, monitor } = await openApp();
  try {
    await submitScan(page, STUB_INPUT_URL);
    await waitForReport(page);

    assert.equal(await page.locator('#scan-error').isHidden(), true);
    assert.equal(await page.locator('#scan-status').textContent(), 'Scan complete in 1.2 s. Report updated below.');
    assert.equal(await page.locator('#report-title').textContent(), STUB_HOST);
    assert.equal(await page.locator('.identity-url').textContent(), STUB_INPUT_URL);
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'report-title');

    const chips = await page.locator('.identity .chip').allTextContents();
    assert.deepEqual(chips, [
      'HTTP 200',
      'Public website',
      'HTTPS',
      'Scanned in 1.2 s',
      'Third-party requests blocked',
    ]);

    assert.equal(await page.locator('.report-section').count(), 10);
    assert.equal(await page.locator('.score-card').count(), 4);
    assert.equal(await page.locator('.social-card').count(), 8);
    assert.equal(await page.locator('.shot-card').count(), 6);
    assert.equal(await page.locator('.issue-card').count(), 2);
    assert.equal(await page.locator('.check-item').count(), 5);
    assert.equal(await page.locator('#checklist input[type="checkbox"]').count(), 4);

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
      ['accessibility', '85', 'Grade B'],
    ]);
    assert.equal(await page.locator('.score-none').count(), 3);
    const deductionText = (await page.locator('.score-card[data-score-category="accessibility"] details summary').textContent()) ?? '';
    assert.equal(deductionText, '1 deduction · −15 pts');

    const scored = page.locator(`.issue-card[data-issue-id="${STUB_ISSUE_ID}"]`);
    assert.equal(await scored.getAttribute('data-scored'), 'true');
    const scoredText = (await scored.textContent()) ?? '';
    assert.ok(scoredText.includes(STUB_EVIDENCE));
    assert.ok(scoredText.includes(STUB_FIX_TEXT));
    const unscored = page.locator(`.issue-card[data-issue-id="${STUB_UNSCORED_ISSUE_ID}"]`);
    assert.equal(await unscored.getAttribute('data-scored'), 'false');
    assert.ok(((await unscored.textContent()) ?? '').includes(STUB_PRIVACY_FIX_TEXT));
    assert.ok(((await page.locator('[data-issue-group="privacy"]').textContent()) ?? '').includes('Not included in scores'));

    // Provenance: tag source, fallback state, generated defaults and raw attempts.
    const searchSources = await page.locator('#search .prov-source code').allTextContents();
    for (const source of ['<title>', '<meta name="description">', '<meta property="og:site_name">', 'Final URL']) {
      assert.ok(searchSources.includes(source), `missing search provenance source: ${source}`);
    }
    const searchText = (await page.locator('#search').textContent()) ?? '';
    assert.ok(searchText.includes(STUB_TITLE));
    assert.ok(searchText.includes(STUB_DESCRIPTION));
    assert.ok(searchText.includes('fallback used'));
    assert.ok(searchText.includes('Stub Example'));

    const whatsappSources = await page
      .locator('.social-card[data-platform="whatsapp"] .prov-source code')
      .allTextContents();
    assert.ok(whatsappSources.includes('<meta property="og:title">'));
    assert.ok(whatsappSources.includes('<meta property="og:image">'));
    assert.ok(whatsappSources.includes('Final URL host'));

    const iconsText = (await page.locator('#icons').textContent()) ?? '';
    assert.ok(iconsText.includes('fallback used'));
    assert.ok(iconsText.includes('<link rel="icon">'));

    const technicalText = (await page.locator('#technical').textContent()) ?? '';
    assert.ok(technicalText.includes(STUB_PERF_NOTE));
    assert.ok(technicalText.includes(STUB_LIMIT));
    assert.ok(technicalText.includes('cdn.example.test'));
    assert.ok(technicalText.includes('https://cdn.example.test/stub.png'));

    const checklistText = (await page.locator('#checklist').textContent()) ?? '';
    assert.ok(checklistText.includes(STUB_CHECKLIST_ITEM));
    assert.ok(checklistText.includes(STUB_SECOND_CHECKLIST_ITEM));

    const warning = page.locator('#overview .notice-warn');
    assert.equal(await warning.count(), 1);
    assert.ok(((await warning.textContent()) ?? '').includes(STUB_WARNING));

    // Copy fix buttons: exact text on the clipboard plus inline feedback.
    const scoredCopy = page.locator(`[data-copy-fix="${STUB_ISSUE_ID}"]`);
    await scoredCopy.click();
    await page.waitForFunction(
      (id) => document.querySelector(`[data-copy-fix="${id}"]`)?.textContent === 'Copied ✓',
      STUB_ISSUE_ID,
      { timeout: COPY_FEEDBACK_TIMEOUT_MS },
    );
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), STUB_FIX_TEXT);
    assert.ok(((await scoredCopy.getAttribute('class')) ?? '').includes('is-copied'));

    const privacyCopy = page.locator(`[data-copy-fix="${STUB_UNSCORED_ISSUE_ID}"]`);
    await privacyCopy.click();
    await page.waitForFunction(
      (id) => document.querySelector(`[data-copy-fix="${id}"]`)?.textContent === 'Copied ✓',
      STUB_UNSCORED_ISSUE_ID,
      { timeout: COPY_FEEDBACK_TIMEOUT_MS },
    );
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), STUB_PRIVACY_FIX_TEXT);

    assertCleanExpectations(monitor, await monitor.cspViolations());
  } finally {
    await context.close();
  }
});

test('the third-party toggle is sent with the scan request and changes the rendered report', async () => {
  const { context, page, monitor } = await openApp();
  try {
    const posted: unknown[] = [];
    page.on('request', (request) => {
      if (request.method() === 'POST' && request.url() === `${baseOrigin}/api/scan`) {
        posted.push(request.postDataJSON());
      }
    });

    await submitScan(page, STUB_INPUT_URL);
    await waitForReport(page);
    assert.ok((await page.locator('.identity .chip').allTextContents()).includes('Third-party requests blocked'));
    assert.equal(await page.locator('#overview .notice-warn').count(), 1);
    let technicalText = (await page.locator('#technical').textContent()) ?? '';
    assert.ok(technicalText.includes('cdn.example.test'));
    assert.ok(technicalText.includes('https://cdn.example.test/stub.png'));
    assert.ok(technicalText.includes('Blocked by default (page origin only)'));

    await page.check('#allow-third-party');
    assert.equal(await page.isChecked('#allow-third-party'), true);
    await page.click('#scan-button');
    await page.waitForSelector('.report .chip-warn', { timeout: REPORT_WAIT_MS });
    await page.waitForFunction(
      () => document.getElementById('scan-status')?.textContent?.startsWith('Scan complete in ') === true,
      undefined,
      { timeout: REPORT_WAIT_MS },
    );

    assert.deepEqual(await page.locator('.identity .chip-warn').allTextContents(), [
      'Third-party requests allowed for this scan',
    ]);
    assert.equal((await page.locator('.identity .chip').allTextContents()).includes('Third-party requests blocked'), false);
    assert.equal(await page.locator('#overview .notice-warn').count(), 0);
    technicalText = (await page.locator('#technical').textContent()) ?? '';
    assert.equal(technicalText.includes('cdn.example.test'), false);
    assert.ok(technicalText.includes('Allowed for this scan'));
    assert.ok(technicalText.includes('No requests were blocked by the network policy (0 total blocked).'));
    assert.equal(await page.isChecked('#allow-third-party'), true);

    assert.deepEqual(posted, [
      { url: STUB_INPUT_URL, allowThirdParty: false },
      { url: STUB_INPUT_URL, allowThirdParty: true },
    ]);
    assertCleanExpectations(monitor, await monitor.cspViolations());
  } finally {
    await context.close();
  }
});

test('empty input, invalid input and .onion without Tor show errors in the UI and the form recovers', async () => {
  const { context, page, monitor } = await openApp();
  try {
    const posted: unknown[] = [];
    page.on('request', (request) => {
      if (request.method() === 'POST' && request.url() === `${baseOrigin}/api/scan`) posted.push(request.postDataJSON());
    });

    // Empty input is caught client-side: nothing is posted and focus moves to the field.
    await page.click('#scan-button');
    await page.waitForSelector('#scan-error:not([hidden])');
    assert.equal(await page.locator('#scan-error .scan-error-title').textContent(), 'Enter an address to scan');
    assert.ok(((await page.locator('#scan-error').textContent()) ?? '').includes('Type a public domain'));
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'url-input');
    assert.equal(posted.length, 0);
    assert.equal(await page.locator('#report-root > *').count(), 0);

    // Invalid input is rejected by the server and surfaced with its error code.
    await submitScan(page, 'not a url');
    await page.waitForFunction(
      () => document.querySelector('#scan-error .scan-error-title')?.textContent === 'Scan failed · INVALID_URL',
      undefined,
      { timeout: REPORT_WAIT_MS },
    );
    const invalidLines = await page.locator('#scan-error p').allTextContents();
    assert.equal(invalidLines.length, 2);
    assert.ok((invalidLines[1] ?? '').length > 10);
    assert.equal(await page.locator('#scan-status').textContent(), '');
    assert.equal(await page.locator('#scan-button').isEnabled(), true);
    assert.equal(await page.locator('#scan-button').textContent(), 'Scan page');
    assert.equal(await page.locator('#report-root > *').count(), 0);
    assert.equal(posted.length, 1);

    // .onion without a reachable Tor proxy fails fast with a clear explanation.
    await submitScan(page, 'http://abcdefghijklmnop.onion/');
    await page.waitForFunction(
      () => document.querySelector('#scan-error .scan-error-title')?.textContent === 'Scan failed · TOR_UNAVAILABLE',
      undefined,
      { timeout: REPORT_WAIT_MS },
    );
    const onionError = (await page.locator('#scan-error').textContent()) ?? '';
    assert.ok(onionError.includes(TOR_PROXY_MESSAGE));
    assert.ok(onionError.includes('No request was sent for this .onion address.'));
    assert.equal(await page.locator('#report-root > *').count(), 0);
    assert.equal(await page.locator('#scan-button').isEnabled(), true);
    assert.equal(posted.length, 2);

    // A later valid scan clears the error and renders normally.
    await submitScan(page, STUB_INPUT_URL);
    await waitForReport(page);
    assert.equal(await page.locator('#scan-error').isHidden(), true);
    assert.equal(await page.locator('#report-title').textContent(), STUB_HOST);
    assert.equal(posted.length, 3);

    assert.deepEqual(monitor.pageErrors, [], 'uncaught page errors');
    assert.deepEqual(await monitor.cspViolations(), [], 'CSP violations');
    const foreign = monitor.requests.filter((url) => !url.startsWith(baseOrigin));
    assert.deepEqual(foreign, [], 'requests outside the local app origin');
    // The browser logs the rejected HTTP responses itself; anything else is an app problem.
    const unexpectedConsole = monitor.consoleErrors.filter((line) => !line.includes('Failed to load resource'));
    assert.deepEqual(unexpectedConsole, []);
  } finally {
    await context.close();
  }
});

test('export downloads a standalone offline report with frozen checklist state and no active content', async () => {
  const { context, page, monitor } = await openApp(`?url=${encodeURIComponent(STUB_INPUT_URL)}`);
  try {
    // The ?url= query parameter prefills the form.
    assert.equal(await page.inputValue('#url-input'), STUB_INPUT_URL);
    await page.click('#scan-button');
    await waitForReport(page);

    const boxes = page.locator('#checklist input[type="checkbox"]');
    assert.equal(await boxes.count(), 4);
    await boxes.nth(0).check();
    await boxes.nth(1).check();

    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: EXPORT_WAIT_MS }),
      page.click('#export-report'),
    ]);
    assert.match(download.suggestedFilename(), /^linkpreview-stub\.example-\d{8}-\d{4}\.html$/);
    const savedPath = resolve(DOWNLOAD_DIR, 'stub-export.html');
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
    assert.ok(html.includes('<title>LinkPreview report — stub.example</title>'));
    assert.equal(/<script\b/i.test(html), false, 'exported HTML contains a script tag');
    assert.equal(/<iframe\b/i.test(html), false, 'exported HTML contains an iframe tag');
    assert.equal(/<link\b[^>]*rel=["']?stylesheet/i.test(html), false);
    assert.equal(/(?:src|href)\s*=\s*["']https?:/i.test(html), false, 'exported HTML references an external resource');
    assert.equal((html.match(/<style\b/g) ?? []).length, 1);
    assert.equal(html.includes('id="export-report"'), false);
    assert.equal(html.includes('data-copy-fix'), false);
    // The string still appears inside the inlined print CSS selector; no element may carry the attribute.
    assert.equal(html.includes('data-export-remove='), false);
    assert.ok(html.includes('class="export-banner"'));
    // Payload text is preserved as escaped text, never as live markup.
    assert.ok(html.includes('&lt;button type="button" aria-label="Close dialog"&gt;'));
    assert.ok(html.includes('&lt;button class="icon-only" type="button"'));
    assert.equal(html.includes(STUB_FIX_TEXT), false);
    for (const text of [
      STUB_TITLE,
      STUB_DESCRIPTION,
      STUB_PRIVACY_FIX_TEXT,
      STUB_CHECKLIST_ITEM,
      STUB_SECOND_CHECKLIST_ITEM,
      STUB_WARNING,
      STUB_PERF_NOTE,
      'Self-host the image',
    ]) {
      assert.ok(html.includes(text), `exported HTML is missing text: ${text.slice(0, 40)}`);
    }

    // Open the saved export in a fresh, offline browser context.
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
          title: document.title,
          scripts: document.querySelectorAll('script').length,
          sections: document.querySelectorAll('.report-section').length,
          socialCards: document.querySelectorAll('.social-card').length,
          shots: document.querySelectorAll('.shot-card').length,
          issues: document.querySelectorAll('.issue-card').length,
          checks: document.querySelectorAll('.check-item').length,
          navLinks: document.querySelectorAll('.report-nav-links a').length,
          scores: Array.from(document.querySelectorAll('.score-card')).map((card) => [
            card.getAttribute('data-score-category'),
            card.querySelector('.score-number')?.textContent,
          ]),
          exportButton: document.getElementById('export-report') !== null,
          copyButtons: document.querySelectorAll('[data-copy-fix]').length,
          removeMarkers: document.querySelectorAll('[data-export-remove]').length,
          buttons: document.querySelectorAll('button').length,
          enabledControls: Array.from(document.querySelectorAll('button, select, textarea')).filter(
            (control) => !(control as HTMLButtonElement).disabled,
          ).length,
          inputCount: inputs.length,
          inputsDisabled: inputs.length > 0 && inputs.every((input) => input.disabled),
          checkedFlags: inputs.map((input) => input.checked),
          banner: document.querySelector('.export-banner')?.textContent ?? '',
          reportText: report?.textContent ?? '',
          imagesAllData:
            images.length > 0 && images.every((img) => (img.getAttribute('src') ?? '').startsWith('data:image/')),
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

      assert.equal(facts.title, 'LinkPreview report — stub.example');
      assert.equal(facts.scripts, 0);
      assert.equal(facts.sections, 10);
      assert.equal(facts.socialCards, 8);
      assert.equal(facts.shots, 6);
      assert.equal(facts.issues, 2);
      assert.equal(facts.checks, 5);
      assert.equal(facts.navLinks, 10);
      assert.deepEqual(facts.scores, [
        ['seo', '100'],
        ['social', '100'],
        ['icons', '100'],
        ['accessibility', '85'],
      ]);
      assert.equal(facts.exportButton, false);
      assert.equal(facts.copyButtons, 0);
      assert.equal(facts.removeMarkers, 0);
      assert.equal(facts.buttons, 0);
      assert.equal(facts.enabledControls, 0);
      assert.equal(facts.inputCount, 4);
      assert.equal(facts.inputsDisabled, true);
      assert.deepEqual(facts.checkedFlags, [true, true, false, false]);
      assert.ok(facts.banner.includes(`Scanned ${STUB_INPUT_URL}`));
      assert.ok(facts.banner.includes('static file, no scripts, no network requests'));
      assert.ok(facts.imagesAllData);
      assert.deepEqual(facts.externalAttrs, [], 'exported document references an external resource');
      assert.ok(facts.overflow <= 0, `export overflows horizontally by ${facts.overflow}px at 1440px`);
      for (const text of [
        STUB_TITLE,
        STUB_DESCRIPTION,
        STUB_EVIDENCE,
        STUB_FIX_TEXT,
        STUB_PRIVACY_FIX_TEXT,
        STUB_CHECKLIST_ITEM,
        STUB_WARNING,
        STUB_PERF_NOTE,
      ]) {
        assert.ok(facts.reportText.includes(text), `rendered export is missing text: ${text.slice(0, 40)}`);
      }

      assert.deepEqual(exportMonitor.pageErrors, [], 'uncaught page errors in export');
      assert.deepEqual(exportMonitor.consoleErrors, [], 'console errors in export');
      assert.deepEqual(await exportMonitor.cspViolations(), [], 'CSP violations in export');
      const nonFileRequests = exportMonitor.requests.filter(
        (url) => !url.startsWith('file://') && !url.startsWith('data:'),
      );
      assert.deepEqual(nonFileRequests, [], 'export requested a non-file resource');
      assert.deepEqual(exportMonitor.failedRequests, []);

      // The standalone report stays inside a phone-width viewport too.
      await exportPage.setViewportSize({ width: 390, height: 844 });
      await exportPage.waitForTimeout(EXPORT_SETTLE_MS);
      const narrowOverflow = await exportPage.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      assert.ok(narrowOverflow <= 0, `export overflows horizontally by ${narrowOverflow}px at 390px`);
    } finally {
      await exportContext.close();
    }

    // Export button returns to its idle state after the feedback delay.
    await page.waitForFunction(
      () => {
        const button = document.getElementById('export-report');
        return button instanceof HTMLButtonElement && !button.disabled && button.textContent === 'Export offline HTML';
      },
      undefined,
      { timeout: EXPORT_BUTTON_RESET_TIMEOUT_MS },
    );

    assertCleanExpectations(monitor, await monitor.cspViolations());
  } finally {
    await context.close();
  }
});
