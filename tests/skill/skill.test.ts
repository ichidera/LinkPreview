// Tests for the bundled LinkPreview agent skill: its self-test, URL and built-folder
// wrapper modes, offline export and usage/scan failure handling.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { GOOD_TITLE, startFixtureSite } from '../helpers/fixture.js';

const ROOT = resolve('.');
const WRAPPER = resolve('skills/linkpreview/scripts/linkpreview.mjs');
const SELFTEST = resolve('skills/linkpreview/scripts/selftest.mjs');
const SAMPLE_REL = 'skills/linkpreview/assets/sample-site';
const EXPORT_DIR = resolve('test-results');
const EXPORT_REL = 'test-results/skill-sample-report.html';
const EXPORT_ABS = resolve(EXPORT_REL);

interface CommandResult {
  status: number | null;
  stdout: string;
  stderr: string;
}

function runNode(script: string, args: string[] = []): Promise<CommandResult> {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(process.execPath, [script, ...args], { cwd: ROOT });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk;
    });
    child.on('error', rejectPromise);
    child.on('close', (code) => resolvePromise({ status: code, stdout, stderr }));
  });
}

test('bundled skill self-test passes against the sample page', async () => {
  const result = await runNode(SELFTEST);

  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, '');
  assert.match(
    result.stdout,
    /^LinkPreview skill self-test passed: sample page scanned locally with 8 findings \(seo 97\/100 \(A\+\), social 67\/100 \(D\), icons 74\/100 \(C\), accessibility 85\/100 \(B\)\)\./,
  );
});

test('skill wrapper scans a URL through the local engine and prints JSON', async () => {
  const site = await startFixtureSite('good');
  try {
    const result = await runNode(WRAPPER, [`${site.origin}/`, '--json']);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, '');
    const summary = JSON.parse(result.stdout) as {
      input: string;
      finalUrl: string;
      httpStatus: number;
      kind: string;
      thirdPartyAllowed: boolean;
      scores: { category: string; score: number; grade: string }[];
      previews: { tabTitle: { value: string | null; source: string | null }; pwaInstallable: boolean };
    };
    assert.equal(summary.input, `${site.origin}/`);
    assert.equal(summary.finalUrl, `${site.origin}/`);
    assert.equal(summary.httpStatus, 200);
    assert.equal(summary.kind, 'local');
    assert.equal(summary.thirdPartyAllowed, false);
    assert.deepEqual(
      summary.scores.map((score) => [score.category, score.score, score.grade]),
      [
        ['seo', 100, 'A+'],
        ['social', 100, 'A+'],
        ['icons', 100, 'A+'],
        ['accessibility', 100, 'A+'],
      ],
    );
    assert.equal(summary.previews.tabTitle.value, GOOD_TITLE);
    assert.equal(summary.previews.tabTitle.source, '<title>');
    assert.equal(summary.previews.pwaInstallable, true);
  } finally {
    await site.close();
  }
});

test('skill wrapper scans a built folder, prints Markdown and exports offline HTML', async () => {
  mkdirSync(EXPORT_DIR, { recursive: true });
  rmSync(EXPORT_ABS, { force: true });
  try {
    const result = await runNode(WRAPPER, [SAMPLE_REL, '--export', EXPORT_REL]);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, '');
    assert.match(result.stdout, /^# LinkPreview scan: http:\/\/127\.0\.0\.1:\d+\/$/m);
    assert.ok(result.stdout.includes(`- Input: ${SAMPLE_REL}`));
    assert.ok(result.stdout.includes('- Result: HTTP 200, local target, http'));
    assert.ok(result.stdout.includes('- SEO foundations: 97/100 (A+) — −3 No XML sitemap found [minor]'));
    assert.ok(result.stdout.includes('- Accessibility: 85/100 (B) — −15 Images are missing alt attributes [serious]'));
    assert.ok(result.stdout.includes('`seo-sitemap-missing` · seo · minor · scored'));
    assert.ok(result.stdout.includes('`a11y-img-alt-missing` · accessibility · serious · scored'));
    assert.ok(result.stdout.includes('Tab title: "Pocket Garden — a tiny windowsill herb garden" (source: <title>)'));
    assert.ok(result.stdout.includes('fallback used'));
    assert.ok(
      result.stdout.includes(
        'Pixels are omitted here to keep context small; export the offline report with --export <file> to view them.',
      ),
    );
    assert.ok(result.stdout.includes('Re-run with --allow-third-party to load them.'));
    assert.ok(!result.stdout.includes('capture_screenshot'));
    assert.ok(result.stdout.includes(`Offline report: ${EXPORT_ABS}`));

    assert.ok(existsSync(EXPORT_ABS), 'export file exists');
    const html = readFileSync(EXPORT_ABS, 'utf8');
    assert.ok(html.startsWith('<!doctype html>'));
    assert.ok(html.includes('WhatsApp'));
    assert.ok(html.includes('Pinterest'));
    assert.ok(html.includes('Content-Security-Policy'));
    assert.doesNotMatch(html, /<script[\s>]/i);
  } finally {
    rmSync(EXPORT_ABS, { force: true });
  }
});

test('skill wrapper reports clear errors for bad targets and prints help', async () => {
  const missing = await runNode(WRAPPER, ['./no-such-built-folder']);
  assert.equal(missing.status, 2);
  assert.equal(missing.stdout, '');
  assert.match(missing.stderr, /Built folder not found/);

  const noIndex = await runNode(WRAPPER, ['skills/linkpreview/references']);
  assert.equal(noIndex.status, 2);
  assert.equal(noIndex.stdout, '');
  assert.match(noIndex.stderr, /has no index\.html/);

  const invalid = await runNode(WRAPPER, ['not a url', '--json']);
  assert.equal(invalid.status, 1);
  assert.equal(invalid.stdout, '');
  assert.match(invalid.stderr, /\[INVALID_URL\]/);
  assert.match(invalid.stderr, /Hint:/);

  const help = await runNode(WRAPPER, ['--help']);
  assert.equal(help.status, 0);
  assert.equal(help.stderr, '');
  assert.match(help.stdout, /^LinkPreview skill wrapper/);
  assert.ok(help.stdout.includes('--allow-third-party'));
  assert.ok(help.stdout.includes('--export <file>'));
});
