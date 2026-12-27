// Pure unit tests for parsing and target classification of `linkpreview scan`.

import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { classifyScanTarget, parseScanArgs, UsageError } from '../../src/server/scan-args.js';

test('parseScanArgs accepts all scan options in any order', () => {
  assert.deepEqual(parseScanArgs(['https://example.com', '--json', '--export', 'out.html', '--allow-third-party']), {
    target: 'https://example.com',
    allowThirdParty: true,
    json: true,
    exportPath: 'out.html',
    help: false,
  });
  assert.equal(parseScanArgs(['./dist', '--export=report.html']).exportPath, 'report.html');
  assert.equal(parseScanArgs(['--help']).help, true);
  assert.equal(parseScanArgs(['-h']).help, true);
  assert.equal(parseScanArgs([]).target, null);
});

test('parseScanArgs rejects invalid options and missing option values', () => {
  assert.throws(() => parseScanArgs(['./dist', '--export']), (error: unknown) => error instanceof UsageError && /--export needs/.test(error.message));
  assert.throws(() => parseScanArgs(['./dist', '--export', '--json']), UsageError);
  assert.throws(() => parseScanArgs(['./dist', '--export=']), UsageError);
  assert.throws(() => parseScanArgs(['./dist', '--nope']), /Unknown option: --nope/);
  assert.throws(() => parseScanArgs(['./one', './two']), /Unexpected extra argument/);
});

test('classifyScanTarget distinguishes built folders, missing paths and URLs', () => {
  const cwd = resolve('.');
  assert.deepEqual(classifyScanTarget('skills/linkpreview/assets/sample-site', cwd), {
    kind: 'folder',
    folder: resolve('skills/linkpreview/assets/sample-site'),
  });
  assert.deepEqual(classifyScanTarget('example.com/page', cwd), { kind: 'url', url: 'example.com/page' });

  assert.throws(() => classifyScanTarget('./missing-folder', cwd), /Built folder not found/);
  assert.throws(() => classifyScanTarget('skills/linkpreview/references', cwd), /has no index\.html/);
  assert.throws(
    () => classifyScanTarget('skills/linkpreview/SKILL.md', cwd),
    /is a file, not a built folder/,
  );
});
