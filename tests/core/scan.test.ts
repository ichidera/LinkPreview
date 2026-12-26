// Real end-to-end scans against local fixture sites with headless Chromium.
// Covers the good page, a page with many problems, cross-domain references, third-party blocking,
// injection payloads that must stay plain text, Tor-unavailable .onion handling and input errors.

import assert from 'node:assert/strict';
import net from 'node:net';
import { after, before, test } from 'node:test';
import { LIMITS_NOTE, SCORE_DISCLAIMER, SCORE_LABELS, VIEWPORTS } from '../../src/core/constants.js';
import { ScanError } from '../../src/core/errors.js';
import { runScan } from '../../src/core/scan.js';
import type { ImageField, Issue, PreviewField, ScanReport, SocialPlatform } from '../../src/shared/types.js';
import {
  GOOD_DESCRIPTION,
  GOOD_OG_TITLE,
  GOOD_TITLE,
  GOOD_X_TITLE,
  INJECTION_DESCRIPTION,
  INJECTION_OG_IMAGE_ALT,
  INJECTION_OG_TITLE,
  INJECTION_TITLE,
  startFixtureSite,
  startThirdPartyTracker,
  type FixtureSite,
  type ThirdPartyTracker,
} from '../helpers/fixture.js';

const SCAN_ENV: NodeJS.ProcessEnv = { ...process.env, LINKPREVIEW_TOR_SOCKS: 'socks5://127.0.0.1:1' };

let goodSite!: FixtureSite;
let badSite!: FixtureSite;
let crossSite!: FixtureSite;
let injectionSite!: FixtureSite;
let tracker!: ThirdPartyTracker;
let thirdSite!: FixtureSite;

before(async () => {
  goodSite = await startFixtureSite('good');
  badSite = await startFixtureSite('bad');
  crossSite = await startFixtureSite('cross-domain');
  injectionSite = await startFixtureSite('injection');
  tracker = await startThirdPartyTracker();
  thirdSite = await startFixtureSite('third-party', { thirdPartyOrigin: tracker.origin });
});

after(async () => {
  await Promise.all([
    goodSite?.close(),
    badSite?.close(),
    crossSite?.close(),
    injectionSite?.close(),
    tracker?.close(),
    thirdSite?.close(),
  ]);
});

let goodScan: Promise<ScanReport> | undefined;
function scanGood(): Promise<ScanReport> {
  goodScan ??= runScan({ url: `${goodSite.origin}/` }, { env: SCAN_ENV });
  return goodScan;
}

let badScan: Promise<ScanReport> | undefined;
function scanBad(): Promise<ScanReport> {
  badScan ??= runScan({ url: `${badSite.origin}/` }, { env: SCAN_ENV });
  return badScan;
}

let crossScan: Promise<ScanReport> | undefined;
function scanCross(): Promise<ScanReport> {
  crossScan ??= runScan({ url: `${crossSite.origin}/` }, { env: SCAN_ENV });
  return crossScan;
}

let injectionScan: Promise<ScanReport> | undefined;
function scanInjection(): Promise<ScanReport> {
  injectionScan ??= runScan({ url: `${injectionSite.origin}/` }, { env: SCAN_ENV });
  return injectionScan;
}

function attemptSummary(field: PreviewField | ImageField): string[] {
  return field.attempts.map((attempt) => `${attempt.source}=${attempt.found}`);
}

function fieldByKey(fields: PreviewField[], key: string): PreviewField {
  const found = fields.find((field) => field.key === key);
  assert.ok(found, `expected field "${key}"`);
  return found;
}

function issueById(report: ScanReport, id: string): Issue {
  const found = report.issues.find((issue) => issue.id === id);
  assert.ok(found, `expected issue "${id}"`);
  return found;
}

function checkStatus(report: ScanReport, id: string): string {
  const found = report.checks.find((check) => check.id === id);
  assert.ok(found, `expected check "${id}"`);
  return found.status;
}

function expectFallbackField(field: PreviewField, source: string): void {
  assert.equal(field.fallbackUsed, true, `${field.key} should report fallbackUsed`);
  assert.equal(field.source, source, `${field.key} source`);
  const last = field.attempts.at(-1);
  assert.ok(last, `${field.key} should list attempts`);
  assert.equal(last.source, source);
  assert.equal(last.found, true);
  assert.ok(field.attempts.slice(0, -1).every((attempt) => !attempt.found), `${field.key} earlier attempts should be misses`);
}

function listen(server: net.Server): Promise<number> {
  return new Promise((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(0, '127.0.0.1', () => {
      server.removeListener('error', rejectListen);
      const address = server.address();
      assert.ok(address && typeof address === 'object');
      resolveListen(address.port);
    });
  });
}

async function closedLocalPort(): Promise<number> {
  const server = net.createServer();
  const port = await listen(server);
  await new Promise<void>((resolveClose) => server.close(() => resolveClose()));
  return port;
}

// ----------------------------------------------------------------------------------- good fixture

test('good fixture: target resolution, clean warnings, checks and perfect scores', async () => {
  const report = await scanGood();
  const pageUrl = `${goodSite.origin}/`;

  assert.equal(report.version, 1);
  assert.match(report.scanId, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  assert.equal(Number.isNaN(Date.parse(report.startedAt)), false);
  assert.ok(report.durationMs > 0);
  assert.deepEqual(report.warnings, []);
  assert.deepEqual(report.limits, [...LIMITS_NOTE]);

  const target = report.target;
  assert.equal(target.input, pageUrl);
  assert.equal(target.finalUrl, pageUrl);
  assert.equal(target.origin, goodSite.origin);
  assert.equal(target.host, goodSite.host);
  assert.equal(target.kind, 'local');
  assert.equal(target.scheme, 'http');
  assert.equal(target.httpStatus, 200);
  assert.deepEqual(target.candidatesTried, [{ url: pageUrl, ok: true }]);
  assert.equal(target.selfSignedWarning, null);
  assert.equal(target.tor, null);
  assert.equal(target.thirdPartyAllowed, false);
  assert.match(target.browserVersion, /^\d+\.\d+\.\d+\.\d+$/);

  assert.deepEqual(report.network, {
    thirdPartyAllowed: false,
    blocked: [],
    totalBlocked: 0,
    allowedThirdPartyOrigins: [],
  });

  const perf = report.performance;
  assert.match(perf.note, /headless Chromium/);
  assert.match(perf.note, /not field data/);
  assert.ok(perf.resourceCount >= 1);
  assert.ok((perf.transferBytes ?? 0) > 0);
  assert.equal(perf.fontsLoaded, 0);
  for (const key of ['ttfbMs', 'fcpMs', 'lcpMs', 'domContentLoadedMs', 'loadMs', 'longTaskMs'] as const) {
    const value = perf[key];
    assert.ok(value === null || (typeof value === 'number' && Number.isFinite(value) && value >= 0), key);
  }

  assert.equal(report.checks.length, 49);
  assert.equal(new Set(report.checks.map((check) => check.id)).size, 49);
  const counts: Record<string, number> = {};
  for (const check of report.checks) {
    counts[check.group] = (counts[check.group] ?? 0) + 1;
    assert.ok(check.status === 'pass' || check.status === 'info', `${check.id} is ${check.status}`);
    assert.ok(check.title.length > 0 && check.summary.length > 0, check.id);
  }
  assert.deepEqual(counts, { seo: 13, social: 4, icons: 9, accessibility: 14, performance: 9 });
  assert.equal(report.checks.filter((check) => check.status === 'pass').length, 44);
  assert.equal(report.checks.filter((check) => check.status === 'info').length, 5);
  assert.equal(checkStatus(report, 'seo-hreflang'), 'info');
  assert.ok(report.checks.some((check) => check.details && check.details.length > 0));

  assert.deepEqual(report.issues, []);
  for (const category of ['seo', 'social', 'icons', 'accessibility'] as const) {
    assert.equal(report.scores[category].score, 100);
    assert.equal(report.scores[category].grade, 'A+');
    assert.equal(report.scores[category].label, SCORE_LABELS[category]);
    assert.equal(report.scores[category].category, category);
    assert.deepEqual(report.scores[category].deductions, []);
  }
  assert.equal(report.scores.disclaimer, SCORE_DISCLAIMER);

  assert.deepEqual(
    report.manualChecklist.map((group) => group.title),
    ['Search visibility', 'Social & share cards', 'Icons & PWA', 'Accessibility', 'Performance, privacy & security'],
  );
  assert.deepEqual(
    report.manualChecklist.map((group) => group.items.length),
    [5, 4, 4, 5, 5],
  );
  for (const group of report.manualChecklist) {
    for (const item of group.items) assert.ok(item.trim().length > 10, group.title);
  }
});

test('good fixture: six lab screenshots cover desktop, tablet and phone in light and dark', async () => {
  const report = await scanGood();
  const expected = [
    ['desktop-light', 'desktop', 'light', 'Desktop 1440×900 — light'],
    ['desktop-dark', 'desktop', 'dark', 'Desktop 1440×900 — dark'],
    ['tablet-light', 'tablet', 'light', 'Tablet 820×1180 — light'],
    ['tablet-dark', 'tablet', 'dark', 'Tablet 820×1180 — dark'],
    ['phone-light', 'phone', 'light', 'Phone 390×844 — light'],
    ['phone-dark', 'phone', 'dark', 'Phone 390×844 — dark'],
  ] as const;
  assert.equal(report.screenshots.length, 6);
  expected.forEach(([id, device, colorScheme, label], index) => {
    const shot = report.screenshots[index]!;
    assert.equal(shot.id, id);
    assert.equal(shot.device, device);
    assert.equal(shot.colorScheme, colorScheme);
    assert.equal(shot.label, label);
    assert.equal(shot.width, VIEWPORTS[device].width);
    assert.equal(shot.height, VIEWPORTS[device].height);
    assert.ok(shot.dataUrl.startsWith('data:image/jpeg;base64,'));
    const bytes = Buffer.from(shot.dataUrl.slice('data:image/jpeg;base64,'.length), 'base64');
    assert.equal(shot.bytes, bytes.byteLength);
    assert.ok(shot.bytes > 1000, id);
    assert.equal(bytes[0], 0xff);
    assert.equal(bytes[1], 0xd8);
  });
});

test('good fixture: browser and icon previews come from the declared tags', async () => {
  const report = await scanGood();
  const browser = report.previews.browser;
  const pageUrl = `${goodSite.origin}/`;

  assert.equal(browser.tabTitle.value, GOOD_TITLE);
  assert.equal(browser.tabTitle.source, '<title>');
  assert.equal(browser.tabTitle.fallbackUsed, false);
  assert.equal(browser.bookmarkTitle.value, GOOD_TITLE);
  assert.equal(browser.bookmarkTitle.source, '<title>');
  assert.equal(browser.pinnedTitle.value, GOOD_TITLE);
  assert.equal(browser.pinnedTitle.source, '<title>');
  assert.equal(browser.addressBar.url.value, pageUrl);
  assert.equal(browser.addressBar.url.source, 'final page URL');
  assert.equal(browser.addressBar.secure, false);
  assert.equal(browser.addressBar.lockLabel, 'Local HTTP — not encrypted');

  assert.equal(browser.favicon.status, 'ok');
  assert.equal(browser.favicon.width, 96);
  assert.equal(browser.favicon.height, 96);
  assert.equal(browser.favicon.url, `${goodSite.origin}/icon.png`);
  assert.ok(browser.favicon.dataUrl?.startsWith('data:image/png;base64,'));
  assert.match(browser.favicon.source ?? '', /rel="icon"/);

  assert.equal(browser.themeColor.light.color.value, '#1d4ed8');
  assert.equal(browser.themeColor.light.color.source, '<meta name="theme-color">');
  assert.equal(browser.themeColor.light.color.fallbackUsed, false);
  assert.equal(browser.themeColor.light.color.generated, false);
  assert.equal(browser.themeColor.light.cssColor, '#1d4ed8');
  assert.equal(browser.themeColor.dark.color.value, '#0f172a');
  assert.equal(browser.themeColor.dark.color.source, '<meta name="theme-color" media="(prefers-color-scheme: dark)">');
  assert.equal(browser.themeColor.dark.color.fallbackUsed, false);
  assert.equal(browser.themeColor.dark.cssColor, '#0f172a');

  const icons = report.previews.icons;
  assert.equal(icons.favicon.status, 'ok');
  assert.equal(icons.favicon.width, 96);
  assert.equal(icons.appleTouch.status, 'ok');
  assert.equal(icons.appleTouch.width, 180);
  assert.equal(icons.appleTouch.height, 180);
  assert.equal(icons.appleTouch.source, '<link rel="apple-touch-icon" sizes="180x180">');
  assert.equal(icons.android.status, 'ok');
  assert.equal(icons.android.width, 192);
  assert.equal(icons.android.source, 'manifest.icons[0] (192x192)');
  assert.equal(icons.android.url, `${goodSite.origin}/icon-192.png`);
  assert.equal(icons.splashIcon.status, 'ok');
  assert.equal(icons.splashIcon.width, 512);
  assert.equal(icons.splashIcon.source, 'manifest.icons[1] (512x512)');

  const manifest = icons.manifest;
  assert.equal(manifest.linked, true);
  assert.equal(manifest.status, 'ok');
  assert.equal(manifest.name, 'Acme Widgets');
  assert.equal(manifest.shortName, 'Acme');
  assert.equal(manifest.startUrl, pageUrl);
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.themeColor, '#1d4ed8');
  assert.equal(manifest.backgroundColor, '#ffffff');
  assert.equal(manifest.url, `${goodSite.origin}/manifest.webmanifest`);
  assert.equal(manifest.sourceLabel, '<link rel="manifest">');
  assert.equal(manifest.icons.length, 3);
  assert.deepEqual(manifest.icons.map((icon) => icon.sizes), ['192x192', '512x512', '512x512']);
  assert.deepEqual(manifest.icons.map((icon) => icon.purpose), ['any', 'any', 'maskable']);
  assert.equal(manifest.has192, true);
  assert.equal(manifest.has512, true);
  assert.equal(manifest.hasMaskable, true);

  const pwa = icons.pwa;
  assert.equal(pwa.installable, true);
  assert.equal(pwa.installNotes.length, 2);
  assert.equal(pwa.install.name.value, 'Acme Widgets');
  assert.equal(pwa.install.name.source, 'manifest.name');
  assert.equal(pwa.install.themeColor.value, '#1d4ed8');
  assert.equal(pwa.install.themeColor.source, 'manifest.theme_color');
  assert.equal(pwa.install.background.value, '#ffffff');
  assert.equal(pwa.install.background.source, 'manifest.background_color');
  assert.equal(pwa.install.display.value, 'standalone');
  assert.equal(pwa.install.display.source, 'manifest.display');
  assert.equal(pwa.install.icon.status, 'ok');
  assert.equal(pwa.install.icon.width, 192);
  assert.equal(pwa.splash.name.value, 'Acme Widgets');
  assert.equal(pwa.splash.name.source, 'manifest.name');
  assert.equal(pwa.splash.background.value, '#ffffff');
  assert.equal(pwa.splash.background.source, 'manifest.background_color');
  assert.equal(pwa.splash.icon.status, 'ok');
  assert.equal(pwa.splash.icon.width, 512);
});

test('good fixture: Google and Bing snippets use title, description and site name tags', async () => {
  const report = await scanGood();
  const google = report.previews.search.results.google;
  const bing = report.previews.search.results.bing;
  assert.deepEqual(bing, google);

  assert.equal(google.title.value, GOOD_TITLE);
  assert.equal(google.title.source, '<title>');
  assert.equal(google.title.fallbackUsed, false);
  assert.equal(google.description.value, GOOD_DESCRIPTION);
  assert.equal(google.description.source, '<meta name="description">');
  assert.equal(google.description.fallbackUsed, false);
  assert.equal(google.siteName.value, 'Acme');
  assert.equal(google.siteName.source, '<meta property="og:site_name">');
  assert.equal(google.siteName.generated, false);
  assert.equal(google.url.value, `${goodSite.origin}/`);
  assert.equal(google.url.source, 'final page URL');
  assert.equal(google.breadcrumb, goodSite.host);
  assert.equal(google.noindex, false);
  assert.equal(google.favicon.status, 'ok');
});

test('good fixture: all eight social cards read Open Graph and X tags', async () => {
  const report = await scanGood();
  const expectedPlatforms: SocialPlatform[] = ['whatsapp', 'facebook', 'linkedin', 'x', 'telegram', 'discord', 'slack', 'pinterest'];
  assert.deepEqual(report.previews.social.map((card) => card.platform), expectedPlatforms);
  assert.deepEqual(
    report.previews.social.map((card) => card.name),
    ['WhatsApp', 'Facebook', 'LinkedIn', 'X', 'Telegram', 'Discord', 'Slack', 'Pinterest'],
  );

  for (const card of report.previews.social) {
    assert.equal(card.image.status, 'ok', card.platform);
    assert.equal(card.image.width, 1200);
    assert.equal(card.image.height, 630);
    assert.equal(card.image.url, `${goodSite.origin}/social.png`);
    assert.ok(card.image.dataUrl?.startsWith('data:image/png;base64,'));
    assert.ok((card.image.bytes ?? 0) > 1000);
    for (const field of card.fields) {
      assert.equal(field.fallbackUsed, false, `${card.platform}.${field.key}`);
      assert.equal(field.generated, false, `${card.platform}.${field.key}`);
      assert.ok(field.value !== null && field.value.length > 0, `${card.platform}.${field.key}`);
      assert.ok(field.attempts.length > 0 && field.attempts.every((attempt) => attempt.found), `${card.platform}.${field.key}`);
    }
  }

  const ogField = (platform: SocialPlatform, key: string): PreviewField => {
    const card = report.previews.social.find((item) => item.platform === platform);
    assert.ok(card, platform);
    return fieldByKey(card.fields, key);
  };

  for (const platform of ['whatsapp', 'facebook', 'linkedin', 'pinterest'] as const) {
    assert.equal(ogField(platform, 'title').value, GOOD_OG_TITLE);
    assert.equal(ogField(platform, 'title').source, '<meta property="og:title">');
    assert.equal(ogField(platform, 'description').value, 'A local demo page for link previews.');
    assert.equal(ogField(platform, 'description').source, '<meta property="og:description">');
    assert.equal(ogField(platform, 'domain').value, goodSite.host);
    assert.equal(ogField(platform, 'domain').source, 'final hostname');
    assert.equal(ogField(platform, 'imageAlt').source, '<meta property="og:image:alt">');
    assert.equal(ogField(platform, 'imageAlt').value, 'Acme Widgets logo card');
  }

  for (const platform of ['telegram', 'discord', 'slack'] as const) {
    assert.equal(ogField(platform, 'siteName').value, 'Acme');
    assert.equal(ogField(platform, 'siteName').source, '<meta property="og:site_name">');
    assert.equal(ogField(platform, 'title').value, GOOD_OG_TITLE);
    const card = report.previews.social.find((item) => item.platform === platform);
    assert.ok(card);
    assert.equal(card.image.source, '<meta property="og:image">');
  }

  assert.equal(ogField('x', 'title').value, GOOD_X_TITLE);
  assert.equal(ogField('x', 'title').source, '<meta name="twitter:title">');
  assert.equal(ogField('x', 'description').value, 'X description for the local demo page.');
  assert.equal(ogField('x', 'description').source, '<meta name="twitter:description">');
  assert.equal(ogField('x', 'card').value, 'summary_large_image');
  assert.equal(ogField('x', 'card').source, '<meta name="twitter:card">');
  assert.equal(ogField('x', 'imageAlt').source, '<meta name="twitter:image:alt">');
  const xCard = report.previews.social.find((item) => item.platform === 'x');
  assert.ok(xCard);
  assert.equal(xCard.image.source, '<meta name="twitter:image">');
  assert.equal(xCard.image.width, 1200);
});

test('good fixture: a scheme-less host tries https, falls back to http and says so', async () => {
  const report = await runScan({ url: goodSite.host }, { env: SCAN_ENV });
  const httpsUrl = `https://${goodSite.host}/`;
  const httpUrl = `http://${goodSite.host}/`;

  assert.equal(report.target.input, goodSite.host);
  assert.equal(report.target.finalUrl, httpUrl);
  assert.equal(report.target.scheme, 'http');
  assert.equal(report.target.candidatesTried.length, 2);
  const [first, second] = report.target.candidatesTried;
  assert.equal(first?.url, httpsUrl);
  assert.equal(first?.ok, false);
  assert.ok(first?.error && first.error.length > 0);
  assert.deepEqual(second, { url: httpUrl, ok: true });

  assert.equal(report.warnings.length, 1);
  assert.equal(report.warnings[0], `The https:// version could not be loaded (${first?.error}); fell back to ${httpUrl}.`);
  assert.match(report.warnings[0] ?? '', /^The https:\/\/ version could not be loaded \(.+\); fell back to http:\/\/127\.0\.0\.1:\d+\/\.$/);

  assert.equal(report.checks.length, 49);
  assert.deepEqual(report.issues, []);
  for (const category of ['seo', 'social', 'icons', 'accessibility'] as const) {
    assert.equal(report.scores[category].score, 100);
  }
  assert.equal(report.screenshots.length, 6);
  assert.equal(report.previews.browser.tabTitle.value, GOOD_TITLE);
});

// ------------------------------------------------------------------------------------ bad fixture

test('bad fixture: exact issue list, severity/category attribution and scores', async () => {
  const report = await scanBad();
  assert.equal(report.target.httpStatus, 200);
  assert.equal(report.target.kind, 'local');
  assert.deepEqual(report.warnings, []);
  assert.deepEqual(report.network, {
    thirdPartyAllowed: false,
    blocked: [],
    totalBlocked: 0,
    allowedThirdPartyOrigins: [],
  });

  const expectedIssues: [string, Issue['severity'], boolean, Issue['category']][] = [
    ['seo-title-short', 'minor', true, 'seo'],
    ['seo-description-missing', 'moderate', true, 'seo'],
    ['seo-heading-structure', 'minor', true, 'seo'],
    ['seo-broken-internal-links', 'moderate', true, 'seo'],
    ['social-og-missing', 'serious', true, 'social'],
    ['social-no-image', 'serious', true, 'social'],
    ['social-x-tags-missing', 'minor', true, 'social'],
    ['icons-favicon-missing', 'serious', true, 'icons'],
    ['icons-apple-touch-missing', 'moderate', true, 'icons'],
    ['icons-android-missing', 'serious', true, 'icons'],
    ['icons-manifest-missing', 'serious', true, 'icons'],
    ['icons-theme-color-missing', 'minor', true, 'icons'],
    ['a11y-lang-missing', 'serious', true, 'accessibility'],
    ['a11y-zoom-blocked', 'serious', true, 'accessibility'],
    ['a11y-img-alt-missing', 'serious', true, 'accessibility'],
    ['a11y-contrast-low', 'serious', true, 'accessibility'],
    ['a11y-touch-targets', 'serious', true, 'accessibility'],
    ['a11y-tabindex-positive', 'moderate', true, 'accessibility'],
    ['a11y-button-name', 'serious', true, 'accessibility'],
    ['a11y-form-label', 'serious', true, 'accessibility'],
    ['a11y-main-landmark', 'minor', true, 'accessibility'],
    ['perf-img-oversized', 'minor', false, 'performance'],
  ];
  assert.deepEqual(
    report.issues.map((issue) => [issue.id, issue.severity, issue.scored, issue.category]),
    expectedIssues,
  );
  for (const issue of report.issues) {
    assert.ok(issue.title.length > 5, issue.id);
    assert.ok(issue.explanation.length > 20, issue.id);
    assert.ok(issue.fix.length > 10, issue.id);
    assert.notEqual(issue.fix, issue.explanation, issue.id);
  }

  const expectedScores = {
    seo: { score: 78, grade: 'C' },
    social: { score: 67, grade: 'D' },
    icons: { score: 44, grade: 'F' },
    accessibility: { score: 0, grade: 'F' },
  } as const;
  for (const category of ['seo', 'social', 'icons', 'accessibility'] as const) {
    const breakdown = report.scores[category];
    assert.equal(breakdown.score, expectedScores[category].score, category);
    assert.equal(breakdown.grade, expectedScores[category].grade, category);
    assert.equal(breakdown.category, category);
    assert.equal(breakdown.label, SCORE_LABELS[category]);
    const scoredIssues = report.issues.filter((issue) => issue.scored && issue.category === category);
    assert.deepEqual(breakdown.deductions.map((deduction) => deduction.issueId), scoredIssues.map((issue) => issue.id));
  }
  assert.equal(report.scores.disclaimer, SCORE_DISCLAIMER);

  assert.equal(report.issues.filter((issue) => issue.scored).length, 21);
  assert.equal(report.issues.filter((issue) => !issue.scored).length, 1);
  assert.equal(issueById(report, 'seo-title-short').evidence?.includes('Bad'), true);
  assert.match(issueById(report, 'seo-title-short').evidence ?? '', /3 characters/);
  assert.match(issueById(report, 'a11y-zoom-blocked').evidence ?? '', /user-scalable=no/);
  assert.match(issueById(report, 'perf-img-oversized').evidence ?? '', /1200px natural/);
  assert.match(issueById(report, 'perf-img-oversized').evidence ?? '', /120px rendered/);

  // 47 checks: the icon checks collapse to 7 when no manifest or icons exist.
  const counts: Record<string, number> = {};
  for (const check of report.checks) counts[check.group] = (counts[check.group] ?? 0) + 1;
  assert.deepEqual(counts, { seo: 13, social: 4, icons: 7, accessibility: 14, performance: 9 });
  assert.equal(checkStatus(report, 'seo-title'), 'warn');
  assert.equal(checkStatus(report, 'seo-description'), 'warn');
  assert.equal(checkStatus(report, 'seo-internal-links'), 'fail');
  assert.equal(checkStatus(report, 'seo-canonical'), 'info');
  assert.equal(checkStatus(report, 'social-open-graph'), 'fail');
  assert.equal(checkStatus(report, 'social-share-image'), 'fail');
  assert.equal(checkStatus(report, 'social-x-card'), 'warn');
  assert.equal(checkStatus(report, 'icons-favicon'), 'fail');
  assert.equal(checkStatus(report, 'icons-manifest'), 'fail');
  assert.equal(checkStatus(report, 'icons-pwa-install'), 'info');
  assert.equal(checkStatus(report, 'a11y-language'), 'fail');
  assert.equal(checkStatus(report, 'a11y-contrast'), 'fail');
  assert.equal(checkStatus(report, 'perf-image-sizing'), 'warn');
  assert.equal(checkStatus(report, 'perf-lab-timings'), 'info');
});

test('bad fixture: every missing tag shows its fallback chain and generated defaults', async () => {
  const report = await scanBad();
  const browser = report.previews.browser;

  assert.equal(browser.tabTitle.value, 'Bad');
  assert.equal(browser.tabTitle.source, '<title>');
  assert.equal(browser.favicon.status, 'missing');
  assert.equal(browser.favicon.url, null);
  assert.equal(browser.favicon.dataUrl, null);
  assert.equal(browser.favicon.source, null);
  assert.equal(browser.favicon.placeholderLetter, '1');
  assert.deepEqual(attemptSummary(browser.favicon), ['default probe /favicon.ico=false']);
  assert.match(browser.favicon.note ?? '', /could not be loaded/);

  assert.equal(browser.themeColor.light.color.value, null);
  assert.equal(browser.themeColor.light.color.source, null);
  assert.equal(browser.themeColor.light.cssColor, null);
  assert.equal(browser.themeColor.light.color.fallbackUsed, false);
  assert.deepEqual(attemptSummary(browser.themeColor.light.color), [
    '<meta name="theme-color">=false',
    'manifest.theme_color=false',
  ]);
  assert.equal(browser.themeColor.dark.color.value, null);
  assert.equal(browser.themeColor.dark.cssColor, null);
  assert.deepEqual(attemptSummary(browser.themeColor.dark.color), [
    '<meta name="theme-color" media="(prefers-color-scheme: dark)">=false',
    '<meta name="theme-color">=false',
    'manifest.theme_color=false',
  ]);

  const search = report.previews.search.results.google;
  assert.equal(search.title.value, 'Bad');
  assert.equal(search.title.source, '<title>');
  const description = search.description;
  assert.equal(description.fallbackUsed, true);
  assert.equal(description.generated, false);
  assert.equal(description.source, 'first <p>');
  assert.equal(
    description.value,
    'This pale grey paragraph has very low contrast on white and should be flagged by the contrast check.',
  );
  assert.deepEqual(attemptSummary(description), [
    '<meta name="description">=false',
    '<meta property="og:description">=false',
    '<meta name="twitter:description">=false',
    'first <p>=true',
  ]);
  expectFallbackField(description, 'first <p>');

  const siteName = search.siteName;
  assert.equal(siteName.fallbackUsed, true);
  assert.equal(siteName.generated, true);
  assert.equal(siteName.value, badSite.host);
  assert.equal(siteName.source, 'hostname (generated fallback)');
  assert.deepEqual(attemptSummary(siteName), [
    '<meta property="og:site_name">=false',
    '<meta name="application-name">=false',
    'hostname (generated fallback)=true',
  ]);
  assert.deepEqual(report.previews.search.results.bing, search);

  const icons = report.previews.icons;
  for (const [name, field] of [
    ['favicon', icons.favicon],
    ['appleTouch', icons.appleTouch],
    ['android', icons.android],
  ] as const) {
    assert.equal(field.status, 'missing', name);
    assert.equal(field.url, null, name);
    assert.equal(field.dataUrl, null, name);
    assert.equal(field.source, null, name);
  }
  assert.deepEqual(attemptSummary(icons.appleTouch), [
    'default probe /apple-touch-icon.png=false',
    'default probe /apple-touch-icon-precomposed.png=false',
  ]);
  assert.equal(icons.splashIcon.status, 'missing');
  assert.equal(icons.splashIcon.fallbackUsed, true);
  assert.deepEqual(attemptSummary(icons.splashIcon), ['default probe /favicon.ico=false']);
  assert.match(icons.splashIcon.note ?? '', /No usable web app manifest icon for the splash screen; using the Android home icon instead\./);

  assert.equal(icons.manifest.linked, false);
  assert.equal(icons.manifest.status, 'missing');
  assert.equal(icons.manifest.url, null);
  assert.equal(icons.manifest.sourceLabel, null);
  assert.equal(icons.manifest.name, null);
  assert.deepEqual(icons.manifest.icons, []);
  assert.equal(icons.manifest.has192, false);
  assert.equal(icons.manifest.has512, false);
  assert.equal(icons.manifest.hasMaskable, false);

  const pwa = icons.pwa;
  assert.equal(pwa.installable, false);
  assert.equal(pwa.installNotes.join(' ').includes('No <link rel="manifest"> was found.'), true);
  expectFallbackField(pwa.install.name, '<title>');
  assert.equal(pwa.install.name.value, 'Bad');
  assert.deepEqual(attemptSummary(pwa.install.name), [
    'manifest.name=false',
    'manifest.short_name=false',
    '<meta property="og:site_name">=false',
    '<title>=true',
  ]);

  assert.equal(pwa.install.themeColor.value, '#ffffff');
  assert.equal(pwa.install.themeColor.source, 'default #ffffff (generated fallback)');
  assert.equal(pwa.install.themeColor.fallbackUsed, true);
  assert.equal(pwa.install.themeColor.generated, true);
  assert.deepEqual(attemptSummary(pwa.install.themeColor), [
    'manifest.theme_color=false',
    '<meta name="theme-color">=false',
    'default #ffffff (generated fallback)=true',
  ]);

  assert.equal(pwa.install.background.value, '#ffffff');
  assert.equal(pwa.install.background.generated, true);
  assert.equal(pwa.install.background.fallbackUsed, true);
  assert.deepEqual(attemptSummary(pwa.install.background), [
    'manifest.background_color=false',
    'default #ffffff (generated fallback)=true',
  ]);

  assert.equal(pwa.install.display.value, 'browser');
  assert.equal(pwa.install.display.source, 'browser (generated fallback)');
  assert.equal(pwa.install.display.generated, true);
  assert.equal(pwa.install.display.fallbackUsed, true);
  assert.deepEqual(attemptSummary(pwa.install.display), ['manifest.display=false', 'browser (generated fallback)=true']);

  assert.equal(pwa.splash.name.value, 'Bad');
  assert.equal(pwa.splash.name.source, '<title>');
  assert.equal(pwa.splash.name.fallbackUsed, true);
  assert.equal(pwa.splash.background.value, '#ffffff');
  assert.equal(pwa.splash.background.source, 'default #ffffff (generated fallback)');
  assert.equal(pwa.splash.background.generated, true);
  assert.deepEqual(attemptSummary(pwa.splash.background), [
    'manifest.background_color=false',
    'manifest.theme_color=false',
    '<meta name="theme-color">=false',
    'default #ffffff (generated fallback)=true',
  ]);
});

test('bad fixture: social cards fall back to page text and show placeholders without images', async () => {
  const report = await scanBad();
  for (const card of report.previews.social) {
    assert.equal(card.image.status, 'placeholder', card.platform);
    assert.equal(card.image.url, null, card.platform);
    assert.equal(card.image.dataUrl, null, card.platform);
    assert.equal(card.image.source, null, card.platform);
    assert.equal(card.image.width, null, card.platform);
    assert.match(card.image.note ?? '', /No image tag with a usable URL was found\./, card.platform);
  }

  const card = (platform: SocialPlatform) => {
    const found = report.previews.social.find((item) => item.platform === platform);
    assert.ok(found, platform);
    return found;
  };
  const paragraph = 'This pale grey paragraph has very low contrast on white and should be flagged by the contrast check.';

  const whatsapp = card('whatsapp');
  expectFallbackField(fieldByKey(whatsapp.fields, 'title'), '<title>');
  assert.equal(fieldByKey(whatsapp.fields, 'title').value, 'Bad');
  expectFallbackField(fieldByKey(whatsapp.fields, 'description'), 'first <p>');
  assert.equal(fieldByKey(whatsapp.fields, 'description').value, paragraph);
  assert.equal(fieldByKey(whatsapp.fields, 'domain').source, 'final hostname');
  assert.equal(fieldByKey(whatsapp.fields, 'domain').value, badSite.host);

  const x = card('x');
  expectFallbackField(fieldByKey(x.fields, 'title'), '<title>');
  expectFallbackField(fieldByKey(x.fields, 'description'), 'first <p>');
  const cardType = fieldByKey(x.fields, 'card');
  assert.equal(cardType.value, 'summary');
  assert.equal(cardType.source, 'assumed from available image (generated fallback)');
  assert.equal(cardType.generated, true);
  assert.equal(cardType.fallbackUsed, true);
  assert.equal(x.image.attempts.length, 5);
  assert.deepEqual(attemptSummary(x.image), [
    '<meta name="twitter:image">=false',
    '<meta name="twitter:image:src">=false',
    '<meta property="og:image">=false',
    '<meta property="og:image:url">=false',
    '<meta property="og:image:secure_url">=false',
  ]);

  const telegram = card('telegram');
  expectFallbackField(fieldByKey(telegram.fields, 'siteName'), 'hostname (generated fallback)');
  assert.equal(fieldByKey(telegram.fields, 'siteName').value, badSite.host);
  assert.equal(fieldByKey(telegram.fields, 'siteName').generated, true);
});

// ---------------------------------------------------------------------------- cross-domain fixture

test('cross-domain fixture: external canonical, assets and share image are flagged and blocked', async () => {
  const report = await scanCross();
  assert.equal(report.target.thirdPartyAllowed, false);

  const expectedScores = {
    seo: { score: 92, grade: 'A' },
    social: { score: 92, grade: 'A' },
    icons: { score: 71, grade: 'C' },
    accessibility: { score: 100, grade: 'A+' },
  } as const;
  for (const category of ['seo', 'social', 'icons', 'accessibility'] as const) {
    assert.equal(report.scores[category].score, expectedScores[category].score, category);
    assert.equal(report.scores[category].grade, expectedScores[category].grade, category);
  }

  const expectedIssues: [string, Issue['severity'], boolean, Issue['category']][] = [
    ['seo-canonical-external', 'moderate', true, 'seo'],
    ['social-image-blocked', 'moderate', true, 'social'],
    ['icons-apple-touch-missing', 'moderate', true, 'icons'],
    ['icons-android-fallback', 'minor', true, 'icons'],
    ['icons-manifest-missing', 'serious', true, 'icons'],
    ['icons-theme-color-missing', 'minor', true, 'icons'],
    ['privacy-local-external-images', 'minor', false, 'privacy'],
    ['privacy-local-external-assets', 'minor', false, 'privacy'],
  ];
  assert.deepEqual(
    report.issues.map((issue) => [issue.id, issue.severity, issue.scored, issue.category]),
    expectedIssues,
  );

  const canonical = issueById(report, 'seo-canonical-external');
  assert.match(canonical.evidence ?? '', /https:\/\/example\.com\/page/);
  const externalImages = issueById(report, 'privacy-local-external-images');
  assert.match(externalImages.evidence ?? '', /https:\/\/cdn\.example\.test\/photo\.png/);
  assert.match(externalImages.evidence ?? '', /https:\/\/cdn\.example\.test\/share\.png/);
  const externalAssets = issueById(report, 'privacy-local-external-assets');
  assert.match(externalAssets.evidence ?? '', /https:\/\/cdn\.example\.test\/app\.js/);
  assert.match(externalAssets.evidence ?? '', /preconnect → https:\/\/cdn\.example\.test/);

  assert.deepEqual(report.warnings, [
    'Local page points 2 images at another domain: cdn.example.test.',
    'Local page loads 2 script/style/hint references from another domain: cdn.example.test.',
    'Local page canonical points at another domain (example.com).',
  ]);

  assert.deepEqual(report.network, {
    thirdPartyAllowed: false,
    blocked: [
      {
        url: 'https://cdn.example.test/app.js',
        host: 'cdn.example.test',
        resourceTypes: ['script'],
        count: 1,
        source: 'page',
      },
      {
        url: 'https://cdn.example.test/photo.png',
        host: 'cdn.example.test',
        resourceTypes: ['image'],
        count: 1,
        source: 'page',
      },
      {
        url: 'https://cdn.example.test/share.png',
        host: 'cdn.example.test',
        resourceTypes: ['share-image'],
        count: 1,
        source: 'direct',
      },
    ],
    totalBlocked: 3,
    allowedThirdPartyOrigins: [],
  });

  const crossOriginCheck = report.checks.find((check) => check.id === 'seo-cross-origin-references');
  assert.ok(crossOriginCheck);
  assert.equal(crossOriginCheck.status, 'warn');
  assert.match(crossOriginCheck.summary, /^Local page references other domains: 2 image\(s\), 2 script\/style\/hint\(s\), canonical → example\.com\./);
  assert.match(crossOriginCheck.summary, /blocked by default and fail offline/);
  assert.deepEqual(crossOriginCheck.details, [
    'Images on other hosts (2): https://cdn.example.test/photo.png, https://cdn.example.test/share.png',
    'Scripts/styles/hints on other hosts: script → https://cdn.example.test/app.js, preconnect → https://cdn.example.test/',
    'Canonical points at another domain: https://example.com/page',
    'The canonical link names another domain, so search engines would treat that URL as the master copy instead of this page.',
  ]);
  assert.equal(checkStatus(report, 'seo-canonical'), 'fail');
  assert.equal(checkStatus(report, 'social-share-image'), 'warn');
  assert.equal(checkStatus(report, 'icons-manifest'), 'fail');
  assert.equal(checkStatus(report, 'icons-android-icon'), 'warn');
  assert.equal(checkStatus(report, 'icons-theme-color'), 'warn');
  assert.equal(checkStatus(report, 'icons-splash-icon'), 'info');

  for (const card of report.previews.social) {
    assert.equal(card.image.status, 'blocked', card.platform);
    assert.equal(card.image.url, null, card.platform);
    assert.equal(card.image.dataUrl, null, card.platform);
    assert.equal(card.image.source, null, card.platform);
    assert.equal(
      card.image.note,
      'Every image candidate was blocked because it is hosted on a third-party origin. Allow third-party requests for this scan to load it.',
      card.platform,
    );
  }

  // Local icons still resolve; only the remote share image and script are refused.
  const icons = report.previews.icons;
  assert.equal(icons.favicon.status, 'ok');
  assert.equal(icons.favicon.width, 96);
  assert.equal(icons.android.status, 'ok');
  assert.equal(icons.android.source, '<link rel="icon" sizes="96x96" type="image/png">');
  assert.equal(icons.appleTouch.status, 'missing');
  assert.equal(icons.splashIcon.status, 'ok');
  assert.equal(icons.splashIcon.fallbackUsed, true);
  assert.equal(icons.manifest.status, 'missing');
  assert.equal(icons.pwa.installable, false);

  const browser = report.previews.browser;
  assert.equal(browser.themeColor.light.color.value, null);
  assert.equal(browser.themeColor.dark.color.value, null);
  assert.equal(browser.tabTitle.value, 'Local page with remote assets');
});

// ------------------------------------------------------------------------------ third-party fixture

test('third-party fixture: tracker is blocked by default and contacted only when allowed', async () => {
  tracker.reset();
  const blocked = await runScan({ url: `${thirdSite.origin}/`, allowThirdParty: false }, { env: SCAN_ENV });
  assert.deepEqual(tracker.hits, []);
  assert.equal(blocked.target.thirdPartyAllowed, false);
  const trackerHost = new URL(tracker.origin).host;
  assert.deepEqual(blocked.network, {
    thirdPartyAllowed: false,
    blocked: [
      {
        url: `${tracker.origin}/widget.js`,
        host: trackerHost,
        resourceTypes: ['script'],
        count: 1,
        source: 'page',
      },
    ],
    totalBlocked: 1,
    allowedThirdPartyOrigins: [],
  });
  assert.equal(blocked.checks.length, 49);
  assert.deepEqual(blocked.issues, []);
  for (const category of ['seo', 'social', 'icons', 'accessibility'] as const) {
    assert.equal(blocked.scores[category].score, 100);
  }

  tracker.reset();
  const allowed = await runScan({ url: `${thirdSite.origin}/`, allowThirdParty: true }, { env: SCAN_ENV });
  assert.deepEqual(tracker.hits, ['/widget.js']);
  assert.equal(allowed.target.thirdPartyAllowed, true);
  assert.deepEqual(allowed.network, {
    thirdPartyAllowed: true,
    blocked: [],
    totalBlocked: 0,
    allowedThirdPartyOrigins: [tracker.origin],
  });
  assert.equal(allowed.checks.length, 49);
  assert.deepEqual(allowed.issues, []);
  for (const category of ['seo', 'social', 'icons', 'accessibility'] as const) {
    assert.equal(allowed.scores[category].score, 100);
  }
  assert.deepEqual(allowed.warnings, []);
});

// ------------------------------------------------------------------------------ injection fixture

test('injection fixture: hostile tag text is kept literally, never interpreted', async () => {
  const report = await scanInjection();

  assert.deepEqual(
    report.issues.map((issue) => [issue.id, issue.severity, issue.scored, issue.category]),
    [
      ['seo-title-long', 'minor', true, 'seo'],
      ['social-og-url-missing', 'minor', true, 'social'],
      ['icons-apple-touch-missing', 'moderate', true, 'icons'],
    ],
  );
  assert.equal(issueById(report, 'seo-title-long').evidence?.includes('<script>window.__pwned=1</script>'), true);
  assert.equal(report.scores.seo.score, 97);
  assert.equal(report.scores.social.score, 97);
  assert.equal(report.scores.icons.score, 92);
  assert.equal(report.scores.accessibility.score, 100);
  assert.equal(report.scores.seo.grade, 'A+');
  assert.equal(report.scores.icons.grade, 'A');
  assert.equal(report.checks.length, 49);
  assert.deepEqual(report.warnings, []);

  const browser = report.previews.browser;
  assert.equal(browser.tabTitle.value, INJECTION_TITLE);
  assert.equal(browser.tabTitle.source, '<title>');
  assert.equal(browser.bookmarkTitle.value, INJECTION_TITLE);
  assert.equal(browser.pinnedTitle.value, INJECTION_TITLE);

  // The invalid theme-color meta is ignored; the manifest colour is used with a recorded fallback.
  assert.equal(browser.themeColor.light.color.value, '#1d4ed8');
  assert.equal(browser.themeColor.light.color.source, 'manifest.theme_color');
  assert.equal(browser.themeColor.light.color.fallbackUsed, true);
  assert.equal(browser.themeColor.light.color.generated, false);
  assert.equal(browser.themeColor.light.cssColor, '#1d4ed8');
  assert.deepEqual(attemptSummary(browser.themeColor.light.color), [
    '<meta name="theme-color">=false',
    'manifest.theme_color=true',
  ]);
  assert.equal(browser.themeColor.dark.color.value, '#1d4ed8');
  assert.equal(browser.themeColor.dark.color.source, 'manifest.theme_color');
  assert.equal(browser.themeColor.dark.color.fallbackUsed, true);
  assert.deepEqual(attemptSummary(browser.themeColor.dark.color), [
    '<meta name="theme-color" media="(prefers-color-scheme: dark)">=false',
    '<meta name="theme-color">=false',
    'manifest.theme_color=true',
  ]);

  const search = report.previews.search.results.google;
  assert.equal(search.title.value, INJECTION_TITLE);
  assert.equal(search.description.value, INJECTION_DESCRIPTION);
  assert.equal(search.title.source, '<title>');
  assert.equal(search.description.source, '<meta name="description">');
  assert.deepEqual(report.previews.search.results.bing, search);

  const card = (platform: SocialPlatform) => {
    const found = report.previews.social.find((item) => item.platform === platform);
    assert.ok(found, platform);
    return found;
  };
  const whatsapp = card('whatsapp');
  assert.equal(fieldByKey(whatsapp.fields, 'title').value, INJECTION_OG_TITLE);
  assert.equal(fieldByKey(whatsapp.fields, 'title').source, '<meta property="og:title">');
  assert.equal(
    fieldByKey(whatsapp.fields, 'description').value,
    'OG description <iframe src=javascript:window.__pwned=6></iframe> for the card.',
  );
  assert.equal(fieldByKey(whatsapp.fields, 'description').source, '<meta property="og:description">');
  assert.equal(fieldByKey(whatsapp.fields, 'imageAlt').value, INJECTION_OG_IMAGE_ALT);
  assert.equal(fieldByKey(whatsapp.fields, 'imageAlt').source, '<meta property="og:image:alt">');
  assert.equal(whatsapp.image.status, 'ok');

  const x = card('x');
  assert.equal(fieldByKey(x.fields, 'title').value, 'X <img src=x onerror=window.__pwned=7> title');
  assert.equal(fieldByKey(x.fields, 'title').source, '<meta name="twitter:title">');
  assert.equal(fieldByKey(x.fields, 'description').value, 'X description <b onmouseover=window.__pwned=12>bold</b>.');
  assert.equal(fieldByKey(x.fields, 'card').value, 'summary_large_image');
  assert.equal(fieldByKey(x.fields, 'imageAlt').value, INJECTION_OG_IMAGE_ALT);
  assert.equal(fieldByKey(x.fields, 'imageAlt').source, '<meta name="twitter:image:alt">');
  assert.equal(x.image.source, '<meta name="twitter:image">');
});

// ---------------------------------------------------------------------- errors, onion and invalid input

test('.onion targets fail fast with TOR_UNAVAILABLE and the checked proxy address', async () => {
  const env: NodeJS.ProcessEnv = { ...process.env, LINKPREVIEW_TOR_SOCKS: 'socks5://127.0.0.1:1', TOR_SOCKS: 'socks5://127.0.0.1:2' };
  await assert.rejects(runScan({ url: 'http://abcdefghijklmnop.onion/' }, { env }), (error: unknown) => {
    assert.ok(error instanceof ScanError);
    assert.equal(error.code, 'TOR_UNAVAILABLE');
    assert.equal(error.httpStatus, 422);
    assert.match(error.message, /Tor's SOCKS proxy is not reachable at 127\.0\.0\.1:1 \(set by LINKPREVIEW_TOR_SOCKS\)/);
    assert.match(error.message, /No request was sent for this \.onion address\./);
    assert.deepEqual(error.details, { checked: ['127.0.0.1:1'] });
    return true;
  });
});

test('invalid inputs are rejected before launching the browser', async () => {
  const cases: { input: string; code: string; status: number }[] = [
    { input: '', code: 'EMPTY_INPUT', status: 400 },
    { input: '   ', code: 'EMPTY_INPUT', status: 400 },
    { input: 'ftp://example.com/file', code: 'UNSUPPORTED_SCHEME', status: 400 },
    { input: 'javascript:alert(1)', code: 'UNSUPPORTED_SCHEME', status: 400 },
    { input: 'not a url', code: 'INVALID_URL', status: 400 },
    { input: 'http://user:pass@example.com/', code: 'INVALID_URL', status: 400 },
    { input: `https://example.com/${'a'.repeat(2100)}`, code: 'URL_TOO_LONG', status: 400 },
  ];
  for (const { input, code, status } of cases) {
    const started = Date.now();
    await assert.rejects(runScan({ url: input }, { env: SCAN_ENV }), (error: unknown) => {
      assert.ok(error instanceof ScanError, input.slice(0, 30));
      assert.equal(error.code, code, input.slice(0, 30));
      assert.equal(error.httpStatus, status, input.slice(0, 30));
      assert.ok(error.message.length > 5);
      return true;
    });
    assert.ok(Date.now() - started < 3000, `${code} should fail without launching Chromium`);
  }
});

test('an unreachable local address rejects with UNREACHABLE', async () => {
  const port = await closedLocalPort();
  const url = `http://127.0.0.1:${port}/`;
  await assert.rejects(runScan({ url }, { env: SCAN_ENV }), (error: unknown) => {
    assert.ok(error instanceof ScanError);
    assert.equal(error.code, 'UNREACHABLE');
    assert.equal(error.httpStatus, 502);
    assert.match(error.message, /^The page could not be loaded: .+\.$/s);
    const details = error.details as { candidatesTried?: { url: string; ok: boolean; error?: string }[] };
    assert.equal(details.candidatesTried?.length, 1);
    assert.equal(details.candidatesTried?.[0]?.url, url);
    assert.equal(details.candidatesTried?.[0]?.ok, false);
    assert.ok(details.candidatesTried?.[0]?.error);
    return true;
  });
});
