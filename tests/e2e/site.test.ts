// End-to-end tests for the static GitHub Pages site. The built artifact in dist/pages is served
// under the /LinkPreview/ project-site prefix, mirroring github.io, and must work entirely in the
// browser: no console errors, CSP violations, failed requests or network calls beyond the page's
// own static files and local data: images.

import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { after, before, test } from 'node:test';
import { extname, resolve, sep } from 'node:path';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import { DEFAULT_PLAYGROUND_INPUT } from '../../src/site/playground.js';
import { makePng } from '../helpers/png.js';
import { monitorPage, type CspViolation, type PageMonitor } from '../helpers/ui.js';

const PAGES_ROOT = resolve('dist', 'pages');
const PROJECT_BASE = '/LinkPreview/';
const DEFAULT_TITLE = DEFAULT_PLAYGROUND_INPUT.title;
const DEFAULT_URL = DEFAULT_PLAYGROUND_INPUT.url;
const DEFAULT_DESCRIPTION = DEFAULT_PLAYGROUND_INPUT.description;
const DEFAULT_SITE_NAME = DEFAULT_PLAYGROUND_INPUT.siteName;
const URL_HINT_DEFAULT = 'Scheme-less addresses are tried over https:// first. Nothing is fetched in this playground.';
const URL_HINT_INVALID = 'That does not look like a valid http(s) URL — the example URL is shown instead.';
const SAMPLE_ICON_STATUS = 'Using the built-in sample icon (512 × 512).';
const SAMPLE_SHARE_STATUS = 'Using the built-in sample share image.';
const REQUIRED_CSP_DIRECTIVES = [
  "default-src 'self'",
  "script-src 'self'",
  "connect-src 'none'",
  "img-src 'self' data:",
  "style-src 'self' 'unsafe-inline'",
];
const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.json': 'application/json; charset=utf-8',
};

interface SiteSession {
  context: BrowserContext;
  page: Page;
  monitor: PageMonitor;
}

let browser: Browser;
let server: Server | undefined;
let baseOrigin = '';
let baseUrl = '';

/** Serves dist/pages only under the /LinkPreview/ prefix so absolute-path bugs fail loudly. */
function createStaticServer(): Server {
  return createServer((request, response) => {
    const method = request.method ?? 'GET';
    if (method !== 'GET' && method !== 'HEAD') {
      response.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('Method not allowed');
      return;
    }
    const pathname = new URL(request.url ?? '/', 'http://127.0.0.1').pathname;
    if (!pathname.startsWith(PROJECT_BASE)) {
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('Not found');
      return;
    }
    let relativePath: string;
    try {
      relativePath = decodeURIComponent(pathname.slice(PROJECT_BASE.length));
    } catch {
      response.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('Bad request');
      return;
    }
    if (relativePath === '' || relativePath.endsWith('/')) relativePath += 'index.html';
    const filePath = resolve(PAGES_ROOT, relativePath);
    if (!filePath.startsWith(PAGES_ROOT + sep) || !existsSync(filePath) || !statSync(filePath).isFile()) {
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('Not found');
      return;
    }
    const body = readFileSync(filePath);
    response.writeHead(200, {
      'Content-Type': MIME_TYPES[extname(filePath).toLowerCase()] ?? 'application/octet-stream',
      'Content-Length': body.length,
      'Cache-Control': 'no-store',
    });
    response.end(method === 'HEAD' ? undefined : body);
  });
}

before(async () => {
  server = createStaticServer();
  await new Promise<void>((resolveListen, rejectListen) => {
    server?.once('error', rejectListen);
    server?.listen(0, '127.0.0.1', () => {
      server?.off('error', rejectListen);
      resolveListen();
    });
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Static test server did not report a TCP port');
  baseOrigin = `http://127.0.0.1:${address.port}`;
  baseUrl = `${baseOrigin}${PROJECT_BASE}`;
  browser = await chromium.launch({ headless: true });
});

after(async () => {
  await browser?.close();
  if (server) {
    server.closeAllConnections();
    await new Promise<void>((resolveClose) => server?.close(() => resolveClose()));
  }
});

async function openSite(options: { clipboard?: boolean } = {}): Promise<SiteSession> {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  if (options.clipboard) {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: baseOrigin });
  }
  const page = await context.newPage();
  const monitor = await monitorPage(page);
  await page.goto(baseUrl, { waitUntil: 'networkidle' });
  await page.waitForSelector('.browser-window');
  await page.bringToFront();
  return { context, page, monitor };
}

function assertNoPageProblems(monitor: PageMonitor, violations: CspViolation[]): void {
  assert.deepEqual(monitor.pageErrors, [], 'uncaught page errors');
  assert.deepEqual(monitor.consoleErrors, [], 'console errors or warnings');
  assert.deepEqual(violations, [], 'CSP violations');
}

function assertOnlyLocalRequests(requests: string[], base: string): void {
  const foreign = requests.filter((url) => !url.startsWith(base) && !url.startsWith('data:'));
  assert.deepEqual(foreign, [], 'requests outside the Pages site or data: URLs');
}

function httpRequests(monitor: PageMonitor): string[] {
  return monitor.requests.filter((url) => !url.startsWith('data:'));
}

async function waitForExactText(page: Page, selector: string, expected: string): Promise<void> {
  await page.waitForFunction(
    ({ target, wanted }: { target: string; wanted: string }) => {
      const nodes = Array.from(document.querySelectorAll(target));
      return nodes.length > 0 && nodes.every((node) => node.textContent === wanted);
    },
    { target: selector, wanted: expected },
  );
}

async function waitForTextContaining(page: Page, selector: string, part: string): Promise<void> {
  await page.waitForFunction(
    ({ target, wanted }: { target: string; wanted: string }) => {
      const node = document.querySelector(target);
      return node !== null && (node.textContent ?? '').includes(wanted);
    },
    { target: selector, wanted: part },
  );
}

async function panelHiddenState(page: Page): Promise<boolean[]> {
  return page
    .locator('[data-pg-panel]')
    .evaluateAll((panels) => panels.map((panel) => panel.hasAttribute('hidden')));
}

async function selectedTabId(page: Page): Promise<string | null> {
  return page.evaluate(
    () => document.querySelector('#pg-tabs [role="tab"][aria-selected="true"]')?.id ?? null,
  );
}

async function focusedElementId(page: Page): Promise<string | null> {
  return page.evaluate(() => document.activeElement?.id ?? null);
}

test('landing page renders locally under the project Pages prefix with copy support and no external requests', async () => {
  const { context, page, monitor } = await openSite({ clipboard: true });
  try {
    assert.equal(await page.title(), 'LinkPreview — local link preview & page inspector');
    const description = await page.locator('meta[name="description"]').getAttribute('content');
    assert.ok(description?.includes('local'), 'meta description mentions local previews');
    assert.equal(
      await page.locator('link[rel="canonical"]').getAttribute('href'),
      'https://ichidera.github.io/LinkPreview/',
    );
    assert.ok(((await page.locator('meta[property="og:title"]').getAttribute('content')) ?? '').includes('LinkPreview'));
    assert.equal(
      await page.locator('meta[property="og:image"]').getAttribute('content'),
      'https://ichidera.github.io/LinkPreview/og-card.jpg',
    );
    assert.equal(await page.locator('meta[name="twitter:card"]').getAttribute('content'), 'summary_large_image');

    const csp = (await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content')) ?? '';
    for (const directive of REQUIRED_CSP_DIRECTIVES) {
      assert.ok(csp.includes(directive), `CSP includes ${directive}`);
    }

    assert.equal(await page.locator('.site-feature').count(), 6);
    assert.equal(await page.locator('.browser-card').count(), 2);

    const provenanceOpen = await page
      .locator('details.prov-panel')
      .evaluateAll((panels) => panels.map((panel) => (panel as HTMLDetailsElement).open));
    assert.equal(provenanceOpen.length, 12, 'browser, icon, search and social previews have provenance panels');
    assert.equal(provenanceOpen.every((open) => !open), true, 'provenance panels start collapsed');
    assert.equal(await page.locator('details.prov-panel[open]').count(), 0);

    assert.deepEqual(
      await page.locator('#pg-tabs [role="tab"]').evaluateAll((tabs) => tabs.map((tab) => tab.getAttribute('aria-selected'))),
      ['true', 'false', 'false', 'false'],
    );
    assert.deepEqual(await panelHiddenState(page), [false, true, true, true]);

    const copyButton = page.locator('button[data-copy="install-local"]');
    await copyButton.scrollIntoViewIfNeeded();
    await copyButton.click();
    await page.waitForFunction(
      () => document.querySelector('button[data-copy="install-local"]')?.textContent === 'Copied ✓',
    );
    const expectedClipboard = (await page.locator('#install-local').textContent())?.trim() ?? '';
    assert.ok(expectedClipboard.startsWith('git clone https://github.com/ichidera/LinkPreview.git'));
    const clipboardText = await page.evaluate(() => navigator.clipboard.readText());
    // Line endings follow the checked-out HTML file, so compare them newline-normalized.
    assert.equal(clipboardText.replace(/\r\n/g, '\n'), expectedClipboard.replace(/\r\n/g, '\n'));
    assert.equal(await copyButton.evaluate((button) => button.classList.contains('is-copied')), true);

    assertNoPageProblems(monitor, await monitor.cspViolations());
    assertOnlyLocalRequests(monitor.requests, baseUrl);
    assert.ok(
      monitor.requests.includes(`${baseUrl}assets/site/main.js`),
      'site module was loaded from the /LinkPreview/ prefix',
    );
    assert.equal(
      monitor.requests.includes(`${baseUrl}og-card.jpg`),
      false,
      'the social card meta image is not fetched by the page itself',
    );
    assert.deepEqual(monitor.failedRequests, []);
  } finally {
    await context.close();
  }
});

test('playground previews follow inputs, uploads and tabs with no network access or markup injection', async () => {
  const { context, page, monitor } = await openSite();
  try {
    const initialHttpRequests = httpRequests(monitor);

    assert.equal(await page.locator('#pg-panel-social .social-card').count(), 8);
    assert.equal(await page.locator('#pg-panel-icons .icon-card').count(), 4);
    assert.equal(await page.locator('#pg-panel-search .search-engine').count(), 2);

    // Hostile input must render as literal text only, never as elements or executed handlers.
    const hostileTitle = 'Edited <img src=x onerror=window.__xss=1> title';
    await page.fill('#pg-title', hostileTitle);
    await waitForExactText(page, '.browser-tab-title', hostileTitle);
    const injection = await page.evaluate(() => {
      const preview = document.querySelector('#pg-preview');
      return {
        flag: (window as unknown as { __xss?: number }).__xss ?? null,
        injectedImages: preview?.querySelectorAll('img[src="x"]').length ?? 0,
        scripts: preview?.querySelectorAll('script').length ?? 0,
        handlers: preview?.querySelectorAll('[onerror], [onload], [onclick]').length ?? 0,
      };
    });
    assert.equal(injection.flag, null, 'an injected handler executed');
    assert.equal(injection.injectedImages, 0);
    assert.equal(injection.scripts, 0);
    assert.equal(injection.handlers, 0);
    assert.ok(((await page.locator('#pg-panel-browser').textContent()) ?? '').includes(hostileTitle));

    const description = 'Edited description with <b>markup</b> & "quotes".';
    await page.fill('#pg-description', description);
    await waitForExactText(page, '.search-desc', description);
    await waitForExactText(page, '.social-mock-facebook .social-desc', description);
    assert.equal(await page.locator('#pg-panel-search b, #pg-panel-social b').count(), 0, 'no markup was injected');
    assert.ok(((await page.locator('#pg-panel-search').textContent()) ?? '').includes('<b>markup</b>'));

    await page.fill('#pg-url', 'localhost:3000/demo');
    await waitForExactText(page, '.browser-url', 'localhost:3000/demo');
    await waitForExactText(page, '.search-breadcrumb', 'localhost:3000 › demo');
    assert.equal(await page.locator('#pg-url-hint').evaluate((hint) => hint.classList.contains('is-error')), false);
    assert.equal(await page.locator('#pg-url').getAttribute('aria-invalid'), null);
    assert.equal(
      await page.locator('#pg-panel-browser .browser-address').first().getAttribute('title'),
      'Secure HTTPS connection',
    );

    await page.fill('#pg-url', 'not a valid://url');
    await waitForExactText(page, '#pg-url-hint', URL_HINT_INVALID);
    await waitForExactText(page, '.browser-url', 'example.com/blog/hello-world');
    await waitForExactText(page, '.search-breadcrumb', 'example.com › blog › hello-world');
    assert.equal(await page.locator('#pg-url-hint').evaluate((hint) => hint.classList.contains('is-error')), true);
    assert.equal(await page.locator('#pg-url').getAttribute('aria-invalid'), 'true');

    await page.locator('#pg-theme-color').evaluate((input) => {
      (input as HTMLInputElement).value = '#ff6600';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await waitForExactText(page, '.browser-card[data-scheme="light"] .theme-token code', '#ff6600');
    assert.equal(await page.locator('.browser-card[data-scheme="dark"] .theme-token code').textContent(), '#0f172a');
    await waitForTextContaining(page, '#pg-panel-icons .manifest-card', '#ff6600');

    await page.click('#pg-tab-social');
    assert.equal(await selectedTabId(page), 'pg-tab-social');
    assert.deepEqual(await panelHiddenState(page), [true, true, true, false]);

    await page.focus('#pg-tab-social');
    await page.keyboard.press('ArrowLeft');
    assert.equal(await selectedTabId(page), 'pg-tab-search');
    assert.equal(await focusedElementId(page), 'pg-tab-search');
    assert.deepEqual(await panelHiddenState(page), [true, true, false, true]);

    await page.keyboard.press('Home');
    assert.equal(await selectedTabId(page), 'pg-tab-browser');
    assert.equal(await focusedElementId(page), 'pg-tab-browser');
    assert.deepEqual(await panelHiddenState(page), [false, true, true, true]);

    await page.keyboard.press('End');
    assert.equal(await selectedTabId(page), 'pg-tab-social');
    assert.equal(await focusedElementId(page), 'pg-tab-social');
    assert.deepEqual(await panelHiddenState(page), [true, true, true, false]);

    await page.keyboard.press('ArrowRight');
    assert.equal(await selectedTabId(page), 'pg-tab-browser');
    assert.equal(await focusedElementId(page), 'pg-tab-browser');

    await page.keyboard.press('ArrowRight');
    assert.equal(await selectedTabId(page), 'pg-tab-icons');
    assert.equal(await focusedElementId(page), 'pg-tab-icons');
    assert.deepEqual(await panelHiddenState(page), [true, false, true, true]);

    await page.click('#pg-tab-browser');
    assert.equal(await selectedTabId(page), 'pg-tab-browser');

    // Unsupported uploads are rejected and leave the sample icon in place.
    await page.setInputFiles('#pg-icon', {
      name: 'notes.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('not an image'),
    });
    await page.waitForFunction(
      () => document.getElementById('pg-icon-status')?.classList.contains('is-error') === true,
    );
    const invalidStatus = (await page.locator('#pg-icon-status').textContent()) ?? '';
    assert.ok(invalidStatus.startsWith('Unsupported image type.'));
    assert.ok(invalidStatus.includes('PNG, JPEG, WebP, GIF, AVIF'));
    assert.equal(
      await page.locator('#pg-icon').evaluate((input) => (input as HTMLInputElement).files?.length ?? 0),
      0,
    );
    assert.ok(((await page.locator('#pg-panel-icons .manifest-card').textContent()) ?? '').includes('512x512'));
    assert.ok(((await page.locator('#pg-panel-icons .manifest-flags').textContent()) ?? '').includes('512px+ icon declared'));
    assert.ok(
      ((await page.locator('#pg-panel-icons .notice').textContent()) ?? '').includes('Likely installable (local heuristic)'),
    );

    // A real 64×64 icon: local dimensions drive the manifest table and installability notes.
    const smallIcon = makePng(64, 64, [220, 38, 38]);
    await page.setInputFiles('#pg-icon', { name: 'icon.png', mimeType: 'image/png', buffer: smallIcon });
    await waitForExactText(page, '#pg-icon-status', 'Using icon.png (64×64). It stays in this browser tab.');
    assert.equal(
      await page.locator('#pg-icon-status').evaluate((status) => status.classList.contains('is-error')),
      false,
    );
    await page.waitForFunction(() => {
      const flags = document.querySelector('#pg-panel-icons .manifest-flags')?.textContent ?? '';
      const notice = document.querySelector('#pg-panel-icons .notice-title')?.textContent ?? '';
      return (
        flags.includes('No 192px icon') &&
        flags.includes('No 512px icon') &&
        notice === 'Not installable from the automatic signals'
      );
    });
    const manifestText = (await page.locator('#pg-panel-icons .manifest-card').textContent()) ?? '';
    assert.ok(manifestText.includes('64x64'));
    assert.ok(manifestText.includes('image/png'));
    const iconCards = await page.locator('#pg-panel-icons .icon-card').evaluateAll((cards) =>
      cards.map((card) => ({
        meta: card.querySelector('.icon-meta')?.textContent ?? '',
        source: card.querySelector('.image-prov')?.textContent ?? '',
        src: card.querySelector('img')?.getAttribute('src') ?? '',
      })),
    );
    assert.equal(iconCards.length, 4);
    for (const card of iconCards) {
      assert.ok(card.meta.includes('64×64'), 'icon card shows uploaded dimensions');
      assert.ok(card.meta.includes('PNG'), 'icon card shows uploaded content type');
      assert.ok(card.source.includes('your uploaded icon'), 'icon provenance names the upload');
      assert.ok(card.src.startsWith('data:image/png;base64,'), 'uploaded icon is inlined as a data URL');
    }
    const installNotice = (await page.locator('#pg-panel-icons .notice').textContent()) ?? '';
    assert.ok(installNotice.includes('Not installable from the automatic signals'));
    assert.ok(installNotice.includes('smaller than 192px'));
    assert.ok(installNotice.includes('smaller than 512px'));

    // A square share image switches the X card to the compact summary layout.
    const squareShare = makePng(600, 600, [22, 163, 74]);
    await page.setInputFiles('#pg-share-image', {
      name: 'share.png',
      mimeType: 'image/png',
      buffer: squareShare,
    });
    await waitForExactText(page, '#pg-share-image-status', 'Using share.png (600×600). It stays in this browser tab.');
    await page.waitForFunction(
      () => document.querySelectorAll('#pg-panel-social .social-mock-x.is-summary').length === 1,
    );
    assert.equal(await page.locator('#pg-panel-social .social-mock-x').count(), 1);
    assert.equal(
      await page.locator('#pg-panel-social .social-card[data-platform="x"] .mock-card-head .badge').textContent(),
      'card: summary',
    );
    const xImage = await page
      .locator('#pg-panel-social .social-card[data-platform="x"] img')
      .first()
      .getAttribute('src');
    assert.ok(xImage?.startsWith('data:image/png;base64,'), 'X summary uses the uploaded share image');
    const facebookImage = await page
      .locator('#pg-panel-social .social-card[data-platform="facebook"] img')
      .first()
      .getAttribute('src');
    assert.ok(facebookImage?.startsWith('data:image/png;base64,'), 'Facebook card uses the uploaded share image');

    // Reset restores the default example, uploads, sample manifest and card layouts.
    await page.click('#pg-reset');
    await waitForExactText(page, '.browser-tab-title', DEFAULT_TITLE);
    assert.equal(await page.inputValue('#pg-url'), DEFAULT_URL);
    assert.equal(await page.inputValue('#pg-title'), DEFAULT_TITLE);
    assert.equal(await page.inputValue('#pg-description'), DEFAULT_DESCRIPTION);
    assert.equal(await page.inputValue('#pg-site-name'), DEFAULT_SITE_NAME);
    assert.equal(await page.inputValue('#pg-theme-color'), '#2c56d6');
    assert.equal(await page.inputValue('#pg-theme-dark'), '#0f172a');
    assert.equal(await page.inputValue('#pg-bg-color'), '#ffffff');
    assert.equal(await page.locator('#pg-icon-status').textContent(), SAMPLE_ICON_STATUS);
    assert.equal(
      await page.locator('#pg-icon-status').evaluate((status) => status.classList.contains('is-error')),
      false,
    );
    assert.equal(await page.locator('#pg-share-image-status').textContent(), SAMPLE_SHARE_STATUS);
    assert.equal(
      await page.locator('#pg-share-image').evaluate((input) => (input as HTMLInputElement).files?.length ?? 0),
      0,
    );
    assert.equal(await page.locator('#pg-url-hint').textContent(), URL_HINT_DEFAULT);
    assert.equal(await page.locator('#pg-url-hint').evaluate((hint) => hint.classList.contains('is-error')), false);
    assert.equal(await page.locator('#pg-url').getAttribute('aria-invalid'), null);
    const resetFlags = (await page.locator('#pg-panel-icons .manifest-flags').textContent()) ?? '';
    assert.ok(resetFlags.includes('192px+ icon declared'));
    assert.ok(resetFlags.includes('512px+ icon declared'));
    assert.ok(((await page.locator('#pg-panel-icons .manifest-card').textContent()) ?? '').includes('512x512'));
    assert.equal(
      await page.locator('#pg-panel-icons .notice-title').textContent(),
      'Likely installable (local heuristic)',
    );
    assert.equal(await page.locator('#pg-panel-social .social-mock-x').count(), 1);
    assert.equal(await page.locator('#pg-panel-social .social-mock-x.is-summary').count(), 0);
    assert.equal(
      await page.locator('#pg-panel-social .social-card[data-platform="x"] .mock-card-head .badge').textContent(),
      'card: summary_large_image',
    );
    assert.equal(await page.locator('.browser-card[data-scheme="light"] .theme-token code').textContent(), '#2c56d6');
    assert.equal(await page.locator('.browser-url').first().textContent(), 'example.com/blog/hello-world');

    // Every interaction stayed inside the tab: no HTTP request was made after the initial load.
    assert.deepEqual(httpRequests(monitor), initialHttpRequests, 'interactions made no HTTP requests');
    assertOnlyLocalRequests(monitor.requests, baseUrl);
    assert.deepEqual(monitor.failedRequests, []);

    // Narrow phone viewport: the tab strip fits and the page never scrolls sideways.
    await page.setViewportSize({ width: 390, height: 844 });
    const mobile = await page.evaluate(() => {
      const clientWidth = document.documentElement.clientWidth;
      const tabs = document.getElementById('pg-tabs');
      const rect = tabs?.getBoundingClientRect();
      return {
        clientWidth,
        documentOverflow: document.documentElement.scrollWidth - clientWidth,
        tabsLeft: rect?.left ?? -1,
        tabsRight: rect?.right ?? Number.POSITIVE_INFINITY,
        tabsHeight: rect?.height ?? 0,
      };
    });
    assert.ok(mobile.documentOverflow <= 0, `site overflows horizontally by ${mobile.documentOverflow}px at 390px`);
    assert.ok(mobile.tabsHeight > 0, 'tab strip stays visible on mobile');
    assert.ok(
      mobile.tabsLeft >= 0 && mobile.tabsRight <= mobile.clientWidth,
      `tab strip [${mobile.tabsLeft}, ${mobile.tabsRight}] fits inside ${mobile.clientWidth}px`,
    );

    assertNoPageProblems(monitor, await monitor.cspViolations());
    assertOnlyLocalRequests(monitor.requests, baseUrl);
    assert.deepEqual(monitor.failedRequests, []);
  } finally {
    await context.close();
  }
});
