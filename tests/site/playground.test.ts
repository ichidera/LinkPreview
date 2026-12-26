// Unit tests for the pure Pages playground builder: URL/colour parsing, generated fallbacks,
// provenance attempts, social card fields and icon/PWA install heuristics.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEFAULT_PLAYGROUND_INPUT,
  buildPlaygroundReport,
  normalizeHexColor,
  parsePlaygroundUrl,
  type PlaygroundImage,
  type PlaygroundInput,
} from '../../src/site/playground.js';
import type { PreviewField } from '../../src/shared/types.js';

function input(overrides: Partial<PlaygroundInput> = {}): PlaygroundInput {
  return { ...DEFAULT_PLAYGROUND_INPUT, ...overrides };
}

function findSocialField(
  report: ReturnType<typeof buildPlaygroundReport>,
  platform: string,
  key: string,
): PreviewField | undefined {
  const card = report.previews.social.find((item) => item.platform === platform);
  assert.ok(card, `social card ${platform} exists`);
  return card.fields.find((item) => item.key === key);
}

function previewField(report: ReturnType<typeof buildPlaygroundReport>, platform: string, key: string): PreviewField {
  const field = findSocialField(report, platform, key);
  assert.ok(field, `${platform} field ${key} exists`);
  return field;
}

function uploadedImage(overrides: Partial<PlaygroundImage> = {}): PlaygroundImage {
  return {
    dataUrl: 'data:image/png;base64,iVBORw0KGgo=',
    width: 512,
    height: 512,
    bytes: 128,
    contentType: 'image/png',
    kind: 'upload',
    ...overrides,
  };
}

test('parsePlaygroundUrl accepts scheme-less hosts and rejects non-http input', () => {
  const local = parsePlaygroundUrl('localhost:3000/path?x=1');
  assert.equal(local.invalid, false);
  assert.equal(local.url.href, 'https://localhost:3000/path?x=1');

  const insecure = parsePlaygroundUrl('http://192.168.1.20:8080/');
  assert.equal(insecure.invalid, false);
  assert.equal(insecure.url.protocol, 'http:');

  const onion = parsePlaygroundUrl('example.onion');
  assert.equal(onion.invalid, false);
  assert.equal(onion.url.hostname, 'example.onion');

  const invalid = parsePlaygroundUrl('not a valid://url');
  assert.equal(invalid.invalid, true);
  assert.equal(invalid.url.href, DEFAULT_PLAYGROUND_INPUT.url);

  const nonHttp = parsePlaygroundUrl('ftp://example.com/file');
  assert.equal(nonHttp.invalid, true);
  assert.equal(nonHttp.url.href, DEFAULT_PLAYGROUND_INPUT.url);

  const mailto = parsePlaygroundUrl('mailto:someone@example.com');
  assert.equal(mailto.invalid, true);
  assert.equal(mailto.url.href, DEFAULT_PLAYGROUND_INPUT.url);

  const credentials = parsePlaygroundUrl('https://user:secret@example.com/');
  assert.equal(credentials.invalid, true);
  assert.equal(credentials.url.href, DEFAULT_PLAYGROUND_INPUT.url);

  const empty = parsePlaygroundUrl('   ');
  assert.equal(empty.invalid, false);
  assert.equal(empty.url.href, DEFAULT_PLAYGROUND_INPUT.url);
});

test('normalizeHexColor expands shorthand, lowercases and rejects non-hex colours', () => {
  assert.equal(normalizeHexColor('#ABC'), '#aabbcc');
  assert.equal(normalizeHexColor('  #2C56D6 '), '#2c56d6');
  assert.equal(normalizeHexColor('blue'), null);
  assert.equal(normalizeHexColor('rgb(0, 0, 0)'), null);
  assert.equal(normalizeHexColor('#12'), null);
  assert.equal(normalizeHexColor('#12345g'), null);
});

test('default playground input produces the full preview set with sample assets', () => {
  const report = buildPlaygroundReport(input());

  assert.equal(report.target.finalUrl, DEFAULT_PLAYGROUND_INPUT.url);
  assert.equal(report.target.host, 'example.com');
  assert.equal(report.target.kind, 'public');
  assert.equal(report.target.scheme, 'https');
  assert.equal(report.checks.length, 0);
  assert.equal(report.issues.length, 0);
  assert.equal(report.screenshots.length, 0);

  assert.equal(report.previews.social.length, 8);
  assert.deepEqual(
    report.previews.social.map((card) => card.name),
    ['WhatsApp', 'Facebook', 'LinkedIn', 'X', 'Telegram', 'Discord', 'Slack', 'Pinterest'],
  );
  for (const card of report.previews.social) {
    assert.equal(card.image.status, 'ok');
    assert.equal(card.image.source, 'built-in sample share image');
    assert.ok(card.image.dataUrl?.startsWith('data:image/svg+xml'));
    assert.equal(previewField(report, card.platform, 'title').source, 'your title input');
    assert.equal(previewField(report, card.platform, 'description').source, 'your description input');
  }
  assert.equal(previewField(report, 'x', 'card').value, 'summary_large_image');
  assert.equal(previewField(report, 'x', 'card').source, 'image aspect ratio (demo)');
  assert.equal(previewField(report, 'telegram', 'siteName').value, 'LinkPreview');
  assert.equal(findSocialField(report, 'pinterest', 'siteName'), undefined);

  assert.equal(report.previews.browser.tabTitle.value, DEFAULT_PLAYGROUND_INPUT.title);
  assert.equal(report.previews.browser.tabTitle.source, 'your title input');
  assert.equal(report.previews.browser.themeColor.light.cssColor, '#2c56d6');
  assert.equal(report.previews.browser.themeColor.dark.cssColor, '#0f172a');
  assert.equal(report.previews.browser.favicon.source, 'built-in sample icon');
  assert.equal(report.previews.browser.favicon.width, 512);

  assert.equal(report.previews.search.results.google.title.value, DEFAULT_PLAYGROUND_INPUT.title);
  assert.equal(report.previews.search.results.bing.description.value, DEFAULT_PLAYGROUND_INPUT.description);

  const icons = report.previews.icons;
  assert.equal(icons.manifest.status, 'ok');
  assert.equal(icons.manifest.name, 'LinkPreview');
  assert.equal(icons.manifest.has192, true);
  assert.equal(icons.manifest.has512, true);
  assert.equal(icons.manifest.icons.length, 1);
  assert.equal(icons.manifest.icons[0]?.sizes, '512x512');
  assert.equal(icons.pwa.installable, true);
  assert.equal(icons.pwa.install.themeColor.value, '#2c56d6');
  assert.equal(icons.pwa.install.background.value, '#ffffff');
  assert.ok(icons.pwa.installNotes[0]?.includes('Core install signals are present'));
});

test('blank fields fall back with recorded attempts and invalid colours stay unset', () => {
  const report = buildPlaygroundReport(
    input({
      url: 'example.com',
      title: '   ',
      description: '',
      siteName: '',
      themeColor: 'not-a-colour',
      themeColorDark: '#ABC',
      backgroundColor: 'rgb(1, 2, 3)',
    }),
  );

  const browser = report.previews.browser;
  assert.equal(browser.tabTitle.value, 'example.com');
  assert.equal(browser.tabTitle.generated, true);
  assert.equal(browser.tabTitle.fallbackUsed, true);
  assert.deepEqual(browser.tabTitle.attempts, [
    { source: 'your title input', found: false },
    { source: 'page address (generated fallback)', found: true, note: 'generated fallback' },
  ]);
  assert.equal(browser.bookmarkTitle.source, 'hostname (generated fallback)');
  assert.equal(browser.themeColor.light.cssColor, null);
  assert.equal(browser.themeColor.light.color.attempts[0]?.found, false);
  assert.equal(browser.themeColor.dark.cssColor, '#aabbcc');

  const google = report.previews.search.results.google;
  assert.equal(google.title.value, 'example.com');
  assert.equal(google.title.generated, true);
  assert.equal(google.description.value, null);
  assert.equal(google.description.source, null);
  assert.deepEqual(google.description.attempts, [{ source: 'your description input', found: false }]);
  assert.equal(google.siteName.value, 'example.com');
  assert.equal(google.siteName.generated, true);

  assert.equal(previewField(report, 'x', 'title').value, 'example.com');
  assert.equal(previewField(report, 'x', 'title').generated, true);
  assert.equal(previewField(report, 'x', 'description').value, null);
  assert.equal(previewField(report, 'telegram', 'siteName').generated, true);

  const icons = report.previews.icons;
  assert.equal(icons.manifest.themeColor, null);
  assert.equal(icons.manifest.backgroundColor, null);
  assert.equal(icons.pwa.install.name.value, 'example.com');
  assert.equal(icons.pwa.install.name.generated, true);
  assert.deepEqual(icons.pwa.install.name.attempts, [
    { source: 'your site name input', found: false },
    { source: 'your title input', found: false },
    { source: 'hostname (generated fallback)', found: true, note: 'generated fallback' },
  ]);
  assert.equal(icons.pwa.install.themeColor.value, '#ffffff');
  assert.equal(icons.pwa.install.themeColor.generated, true);
  assert.equal(icons.pwa.install.background.value, '#ffffff');
  assert.equal(icons.pwa.install.background.generated, true);
  assert.equal(icons.pwa.splash.background.value, '#ffffff');
  assert.equal(icons.pwa.splash.background.generated, true);
  assert.deepEqual(icons.pwa.install.background.attempts, [
    { source: 'your PWA background input', found: false },
    { source: 'default #ffffff (generated fallback)', found: true, note: 'generated fallback' },
  ]);
});

test('uploaded images drive icon install checks and X card layout', () => {
  const smallIcon = uploadedImage({ width: 64, height: 64, bytes: 321, contentType: 'image/png' });
  const squareShare = uploadedImage({ width: 800, height: 800, bytes: 2048, contentType: 'image/png' });
  const report = buildPlaygroundReport(input({ icon: smallIcon, shareImage: squareShare }));

  const icons = report.previews.icons;
  assert.equal(icons.manifest.has192, false);
  assert.equal(icons.manifest.has512, false);
  assert.equal(icons.manifest.icons[0]?.sizes, '64x64');
  assert.deepEqual(icons.manifest.icons[0]?.sizesList, [{ w: 64, h: 64 }]);
  assert.equal(icons.manifest.icons[0]?.type, 'image/png');
  assert.equal(icons.pwa.installable, false);
  assert.ok(icons.pwa.installNotes.some((note) => note.includes('smaller than 192px')));
  assert.ok(icons.pwa.installNotes.some((note) => note.includes('smaller than 512px')));
  assert.equal(icons.favicon.source, 'your uploaded icon');
  assert.equal(icons.favicon.attempts[0]?.source, 'your uploaded icon');
  assert.equal(icons.favicon.width, 64);
  assert.equal(icons.favicon.bytes, 321);

  assert.equal(previewField(report, 'x', 'card').value, 'summary');
  assert.equal(previewField(report, 'whatsapp', 'domain').value, 'example.com');
  const xCard = report.previews.social.find((card) => card.platform === 'x');
  assert.equal(xCard?.image.label, 'X card image');
  assert.equal(xCard?.image.source, 'your uploaded share image');
  assert.equal(xCard?.image.width, 800);

  const wideReport = buildPlaygroundReport(
    input({ shareImage: uploadedImage({ width: 1200, height: 600, bytes: 4096, contentType: 'image/jpeg' }) }),
  );
  assert.equal(previewField(wideReport, 'x', 'card').value, 'summary_large_image');
  assert.equal(wideReport.previews.social[0]?.image.contentType, 'image/jpeg');
});

test('URL kinds classify local, onion and public targets; local HTTP address bar is explicit', () => {
  const local = buildPlaygroundReport(input({ url: 'http://192.168.1.5:3000/app' }));
  assert.equal(local.target.kind, 'local');
  assert.equal(local.previews.browser.addressBar.url.value, 'http://192.168.1.5:3000/app');
  assert.equal(local.previews.browser.addressBar.secure, false);
  assert.equal(local.previews.browser.addressBar.lockLabel, 'Not secure — HTTP');

  const loopback = buildPlaygroundReport(input({ url: 'http://localhost:3000/' }));
  assert.equal(loopback.target.kind, 'local');
  assert.equal(loopback.previews.browser.addressBar.lockLabel, 'Local HTTP — not encrypted');

  const onion = buildPlaygroundReport(input({ url: 'http://example.onion/' }));
  assert.equal(onion.target.kind, 'onion');
  assert.equal(onion.previews.search.results.google.breadcrumb, 'example.onion');

  const invalid = buildPlaygroundReport(input({ url: 'not a valid://url' }));
  assert.equal(invalid.target.finalUrl, DEFAULT_PLAYGROUND_INPUT.url);
});
