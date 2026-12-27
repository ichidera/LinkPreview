#!/usr/bin/env node
// Short verification for the LinkPreview skill: run the wrapper against the bundled sample
// page (as a built folder) and assert the key scores, issues and preview values.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SKILL_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const WRAPPER = join(SKILL_DIR, 'scripts', 'linkpreview.mjs');
const SAMPLE_SITE = join(SKILL_DIR, 'assets', 'sample-site');
const MAX_BUFFER_BYTES = 16 * 1024 * 1024;

function fail(message, details = '') {
  process.stderr.write(`LinkPreview skill self-test failed: ${message}\n${details}`);
  process.exit(1);
}

const result = spawnSync(process.execPath, [WRAPPER, SAMPLE_SITE, '--json'], {
  cwd: process.cwd(),
  encoding: 'utf8',
  maxBuffer: MAX_BUFFER_BYTES,
});
if (result.error) fail(result.error.message);
if (result.status !== 0) fail(`wrapper exited with status ${result.status}`, `${result.stderr}\n`);

let summary;
try {
  summary = JSON.parse(result.stdout);
} catch (error) {
  fail(`wrapper did not print valid JSON (${error instanceof Error ? error.message : String(error)})`, `${result.stdout.slice(0, 500)}\n`);
}

try {
  assert.match(summary.finalUrl, /^http:\/\/127\.0\.0\.1:\d+\/$/);
  assert.equal(summary.input, SAMPLE_SITE);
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
} catch (error) {
  fail(error instanceof Error ? error.message : String(error), `${result.stderr}\n`);
}

const scoreLine = summary.scores.map((score) => `${score.category} ${score.score}/100 (${score.grade})`).join(', ');
process.stdout.write(`LinkPreview skill self-test passed: sample page scanned locally with ${summary.issues.length} findings (${scoreLine}).\n`);
