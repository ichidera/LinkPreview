#!/usr/bin/env node
// Standalone skill self-test. The sample page is embedded below as strings, written to a
// temp folder under os.tmpdir(), scanned with the bundled LinkPreview scan CLI (or a CLI
// on PATH), then removed. This script reads no other package file and does not search for a checkout.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const CLI_USAGE_HINT =
  'Run with the bundled CLI, for example "node scripts/selftest.mjs --cli cli/run.mjs" after the setup steps in SKILL.md, or put the bundled linkpreview CLI on PATH.';
const MAX_OUTPUT_BYTES = 16 * 1024 * 1024;
const IS_WINDOWS = process.platform === 'win32';
const TEMP_PREFIX = 'linkpreview-skill-';

// Keep these embedded literals in sync with the sample assets in this skill.
const SAMPLE_FILES = {
  'index.html': `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Pocket Garden — a tiny windowsill herb garden</title>
  <meta name="description" content="Pocket Garden is a small demo page for trying LinkPreview locally: a few plants, simple tips and no external requests.">
  <meta name="theme-color" content="#166534">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; font-size: 16px; line-height: 1.6; color: #1f2937; background: #ffffff; }
    main { max-width: 680px; margin: 0 auto; padding: 24px 16px 32px; }
    h1 { margin: 0 0 8px; font-size: 32px; line-height: 1.2; color: #14532d; }
    h2 { margin: 24px 0 8px; font-size: 24px; line-height: 1.3; color: #14532d; }
    p, ul { margin: 0 0 16px; }
    .lede { color: #374151; }
    img { display: block; max-width: 100%; height: auto; margin: 16px 0; border-radius: 16px; }
    li { margin-bottom: 6px; }
    .back-link { display: inline-flex; align-items: center; min-height: 44px; padding: 0 4px; color: #166534; font-weight: 600; }
    :focus-visible { outline: 3px solid #1d4ed8; outline-offset: 3px; }
  </style>
</head>
<body>
  <main id="main">
    <h1>Pocket Garden</h1>
    <p class="lede">A tiny herb garden that fits on a sunny windowsill. This page is deliberately small: it is the sample site used to verify the LinkPreview agent skill against a local built folder.</p>
    <!-- Intentional issue for the self-test: this image has no alt attribute. -->
    <img src="/sprout.svg" width="160" height="120">
    <h2 id="tips">Three windowsill tips</h2>
    <ul>
      <li>Give herbs at least four hours of direct sun each day.</li>
      <li>Water when the top of the soil feels dry.</li>
      <li>Pick leaves often so the plants keep growing.</li>
    </ul>
    <p><a class="back-link" href="#main">Back to top</a></p>
  </main>
</body>
</html>
`,
  '404.html': `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Page not found — Pocket Garden</title>
</head>
<body>
  <main>
    <h1>Page not found</h1>
    <p>That page is not part of the Pocket Garden sample. Return to the home page and try another link.</p>
    <p><a href="/">Go to the home page</a></p>
  </main>
</body>
</html>
`,
  'favicon.svg': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">
  <rect width="64" height="64" rx="14" fill="#166534"/>
  <path d="M32 47V26" stroke="#f0fdf4" stroke-width="4" stroke-linecap="round"/>
  <path d="M32 31c-2-10-11-15-20-13 1 10 9 16 20 13Z" fill="#86efac"/>
  <path d="M32 35c2-8 9-12 17-11-1 8-7 13-17 11Z" fill="#bbf7d0"/>
</svg>
`,
  'sprout.svg': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 120" width="160" height="120">
  <rect width="160" height="120" rx="16" fill="#ecfdf5"/>
  <path d="M80 98V58" stroke="#166534" stroke-width="6" stroke-linecap="round"/>
  <path d="M80 68c-4-20-24-30-42-26 2 20 18 32 42 26Z" fill="#22c55e"/>
  <path d="M80 78c4-16 20-24 36-21-2 16-14 26-36 21Z" fill="#86efac"/>
</svg>
`,
};

function quoteForWindowsShell(value) {
  return `"${value.replace(/"/g, '""')}"`;
}

function parseCliTarget(argv) {
  let entry = process.env.LINKPREVIEW_CLI?.trim() || null;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--cli') {
      const value = argv[index + 1];
      if (!value) throw new Error(`--cli needs a path. ${CLI_USAGE_HINT}`);
      entry = value;
      index += 1;
    } else {
      throw new Error(`Unknown argument "${arg}". ${CLI_USAGE_HINT}`);
    }
  }
  return entry ? { entry: resolve(entry) } : { command: 'linkpreview' };
}

function runScanCli(sampleDir, cli) {
  if (cli.entry) {
    return spawnSync(process.execPath, [cli.entry, 'scan', sampleDir, '--json'], {
      encoding: 'utf8',
      maxBuffer: MAX_OUTPUT_BYTES,
      windowsHide: true,
    });
  }
  if (IS_WINDOWS) {
    // A Windows CLI installed on PATH is a .cmd shim; run it through the command shell and quote the path.
    return spawnSync('linkpreview', ['scan', quoteForWindowsShell(sampleDir), '--json'], {
      encoding: 'utf8',
      maxBuffer: MAX_OUTPUT_BYTES,
      shell: true,
      windowsHide: true,
    });
  }
  return spawnSync('linkpreview', ['scan', sampleDir, '--json'], {
    encoding: 'utf8',
    maxBuffer: MAX_OUTPUT_BYTES,
  });
}

function verifySummary(summary, sampleDir) {
  assert.match(summary.finalUrl, /^http:\/\/127\.0\.0\.1:\d+\/$/);
  assert.equal(summary.input, sampleDir);
  assert.equal(summary.httpStatus, 200);
  assert.equal(summary.kind, 'local');
  assert.equal(summary.thirdPartyAllowed, false);
  assert.deepEqual(summary.warnings, []);
  assert.equal(summary.screenshots.length, 6);

  assert.deepEqual(
    summary.scores.map((score) => [score.category, score.score, score.grade]),
    [
      ['seo', 97, 'A+'],
      ['social', 67, 'D'],
      ['icons', 74, 'C'],
      ['accessibility', 85, 'B'],
    ],
  );
  assert.deepEqual(
    summary.issues.map((issue) => issue.id),
    [
      'seo-sitemap-missing',
      'social-og-missing',
      'social-no-image',
      'social-x-tags-missing',
      'icons-apple-touch-missing',
      'icons-android-fallback',
      'icons-manifest-missing',
      'a11y-img-alt-missing',
    ],
  );
  const altIssue = summary.issues.find((issue) => issue.id === 'a11y-img-alt-missing');
  assert.equal(altIssue.severity, 'serious');
  assert.equal(altIssue.scored, true);

  assert.equal(summary.previews.tabTitle.value, 'Pocket Garden — a tiny windowsill herb garden');
  assert.equal(summary.previews.tabTitle.source, '<title>');
  assert.equal(summary.previews.tabTitle.fallbackUsed, false);
  assert.equal(summary.previews.shareImage?.status, 'placeholder');
  assert.equal(summary.previews.pwaInstallable, false);
  assert.equal(summary.previews.icons.find((icon) => icon.key === 'favicon')?.status, 'ok');
}

function run() {
  const cli = parseCliTarget(process.argv.slice(2));
  const sampleDir = mkdtempSync(join(tmpdir(), TEMP_PREFIX));
  try {
    for (const [name, contents] of Object.entries(SAMPLE_FILES)) {
      writeFileSync(join(sampleDir, name), contents, 'utf8');
    }

    const result = runScanCli(sampleDir, cli);
    if (result.error) {
      throw new Error(`Could not run the LinkPreview scan CLI (${result.error.message}). ${CLI_USAGE_HINT}`);
    }
    if (result.status !== 0) {
      const detail = (result.stderr || result.stdout || '').trim();
      throw new Error(
        `LinkPreview scan CLI exited with status ${result.status}${detail ? `: ${detail}` : ''}. ${CLI_USAGE_HINT}`,
      );
    }
    if (result.stderr !== '') {
      throw new Error(`Expected empty stderr from "scan --json", got: ${result.stderr.trim()}`);
    }

    let summary;
    try {
      summary = JSON.parse(result.stdout);
    } catch (error) {
      throw new Error(
        `Could not parse JSON from the LinkPreview scan CLI (${error instanceof Error ? error.message : String(error)}).`,
      );
    }
    verifySummary(summary, sampleDir);

    const scoreLine = summary.scores.map((score) => `${score.category} ${score.score}/100 (${score.grade})`).join(', ');
    return `LinkPreview skill self-test passed: standalone sample page scanned locally with ${summary.issues.length} findings (${scoreLine}).`;
  } finally {
    rmSync(sampleDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

try {
  process.stdout.write(`${run()}\n`);
} catch (error) {
  process.stderr.write(`LinkPreview skill self-test failed: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
