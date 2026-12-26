// Checks the built static Pages artifact in dist/pages: relative local assets, no inline
// scripts, strict CSP and client-side-only site modules with no network or HTML-injection APIs.

import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { extname, join, relative, resolve, sep } from 'node:path';
import { test } from 'node:test';

const PAGES_ROOT = resolve('dist', 'pages');
const SITE_SCRIPT = './assets/site/main.js';
const EXPECTED_ASSETS = [
  'favicon.svg',
  'og-card.jpg',
  'assets/site/main.js',
  'assets/site/playground.js',
  'assets/site/sample-assets.js',
  'assets/site/styles/site.css',
  'assets/site/styles/playground.css',
  'assets/web/styles/base.css',
  'assets/web/styles/layout.css',
  'assets/web/styles/components.css',
  'assets/web/styles/previews.css',
  'assets/web/render/previews/browser.js',
  'assets/web/render/previews/icons.js',
  'assets/web/render/previews/search.js',
  'assets/web/render/previews/social.js',
];
const FORBIDDEN_SCRIPT_APIS = [
  /\bfetch\s*\(/,
  /\bXMLHttpRequest\b/,
  /\bWebSocket\b/,
  /\bEventSource\b/,
  /\bsendBeacon\b/,
  /\.innerHTML\b/,
  /\.outerHTML\b/,
  /\binsertAdjacentHTML\b/,
  /\bdocument\.write\b/,
  /\beval\s*\(/,
];

function readIndex(): string {
  return readFileSync(join(PAGES_ROOT, 'index.html'), 'utf8');
}

function collectFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...collectFiles(full));
    else if (entry.isFile()) files.push(full);
  }
  return files;
}

test('Pages build emits the site shell and all local assets', () => {
  assert.ok(existsSync(join(PAGES_ROOT, 'index.html')), 'dist/pages/index.html exists after build');
  for (const asset of EXPECTED_ASSETS) {
    assert.ok(existsSync(join(PAGES_ROOT, asset)), `${asset} exists in dist/pages`);
  }
  const files = collectFiles(PAGES_ROOT);
  assert.ok(files.length > EXPECTED_ASSETS.length);
  assert.equal(
    files.some((file) => file.endsWith('.map')),
    false,
    'no source maps are shipped in the Pages artifact',
  );
  assert.equal(
    files.some((file) => relative(PAGES_ROOT, file).split(sep)[0] === 'tests'),
    false,
    'no test files are shipped in the Pages artifact',
  );
  assert.equal(
    files.some((file) => relative(PAGES_ROOT, file).startsWith(join('assets', 'server'))),
    false,
    'no server modules are shipped in the Pages artifact',
  );
});

test('Pages HTML uses relative assets, one module script and a strict no-network CSP', () => {
  const html = readIndex();

  const cspMeta = /<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]+)">/i.exec(html);
  assert.ok(cspMeta, 'CSP meta tag is present');
  const csp = cspMeta[1] ?? '';
  for (const directive of [
    "default-src 'self'",
    "script-src 'self'",
    "connect-src 'none'",
    "img-src 'self' data:",
    "style-src 'self' 'unsafe-inline'",
    "object-src 'none'",
    "form-action 'none'",
  ]) {
    assert.ok(csp.includes(directive), `CSP includes ${directive}`);
  }
  assert.equal(csp.includes('unsafe-eval'), false);
  assert.equal(csp.includes('https:'), false);

  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
  assert.equal(scripts.length, 1, 'exactly one script tag is present');
  const attrs = scripts[0]?.[1] ?? '';
  const body = (scripts[0]?.[2] ?? '').trim();
  assert.ok(attrs.includes('type="module"'), 'the script is an ES module');
  assert.ok(attrs.includes(`src="${SITE_SCRIPT}"`), 'the script loads the built module entry');
  assert.equal(body, '', 'the script tag has no inline code');

  const assetTagPattern = /<(?:link|script|img)\b[^>]*?\b(?:href|src)="([^"]+)"/gi;
  const localAssetRefs: string[] = [];
  for (const match of html.matchAll(assetTagPattern)) {
    const ref = match[1] ?? '';
    if (ref.startsWith('https://') || ref.startsWith('http://')) continue;
    assert.equal(ref.startsWith('/'), false, `local asset ${ref} must be relative for project Pages`);
    localAssetRefs.push(ref);
  }
  assert.ok(localAssetRefs.includes(SITE_SCRIPT));
  assert.ok(localAssetRefs.includes('./favicon.svg'));
  for (const ref of localAssetRefs) {
    const target = resolve(PAGES_ROOT, ref.replace(/^\.\//, ''));
    assert.ok(target.startsWith(PAGES_ROOT + sep), `${ref} stays inside dist/pages`);
    assert.ok(existsSync(target), `${ref} exists in dist/pages`);
  }

  assert.equal(/<[^>]+\son[a-z]+\s*=/i.test(html), false, 'no inline event handler attributes');
  assert.equal(/<[^>]+\sstyle\s*=/i.test(html), false, 'no inline style attributes in static HTML');
  assert.ok(html.includes('<link rel="canonical" href="https://ichidera.github.io/LinkPreview/">'));
  assert.ok(html.includes('property="og:image" content="https://ichidera.github.io/LinkPreview/og-card.jpg"'));
  assert.ok(html.includes('name="twitter:card" content="summary_large_image"'));
  assert.ok(html.includes('<title>LinkPreview — local link preview &amp; page inspector</title>'));
});

test('site scripts are client-side only, import relative built modules and use inert DOM APIs', () => {
  const siteScripts = collectFiles(join(PAGES_ROOT, 'assets', 'site')).filter((file) => file.endsWith('.js'));
  assert.equal(siteScripts.length, 3, 'main, playground and sample-assets are present');
  for (const file of siteScripts) {
    const source = readFileSync(file, 'utf8');
    const name = relative(PAGES_ROOT, file);
    for (const pattern of FORBIDDEN_SCRIPT_APIS) {
      assert.equal(pattern.test(source), false, `${name} does not match ${pattern}`);
    }
    for (const match of source.matchAll(/from\s+['"]([^'"]+)['"]/g)) {
      const specifier = match[1] ?? '';
      assert.ok(specifier.startsWith('.'), `${name} imports ${specifier} relatively`);
      const resolved = resolve(file, '..', specifier);
      assert.equal(existsSync(resolved), true, `${name} import ${specifier} resolves to a built file`);
    }
  }

  const cssFiles = collectFiles(PAGES_ROOT).filter((file) => extname(file) === '.css');
  assert.ok(cssFiles.length >= 6);
  for (const file of cssFiles) {
    const css = readFileSync(file, 'utf8');
    const name = relative(PAGES_ROOT, file);
    assert.equal(css.includes('@import'), false, `${name} has no @import`);
    assert.equal(/url\(\s*['"]?https?:/i.test(css), false, `${name} has no remote url()`);
  }

  const jsFiles = collectFiles(PAGES_ROOT).filter((file) => extname(file) === '.js');
  for (const file of jsFiles) {
    assert.equal(statSync(file).size > 0, true, `${relative(PAGES_ROOT, file)} is not empty`);
  }
});
