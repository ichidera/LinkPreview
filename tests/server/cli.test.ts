// Spawns the built `linkpreview` CLI for help, version and unknown-command behaviour.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { VERSION } from '../../src/shared/version.js';

const CLI = resolve('dist/server/server/cli.js');

function runCli(args: string[]): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync(process.execPath, [CLI, ...args], { cwd: resolve('.'), encoding: 'utf8' });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

test('linkpreview --help describes the UI, scan, MCP and environment variables', () => {
  const result = runCli(['--help']);
  assert.equal(result.status, 0);
  assert.ok(result.stdout.includes(`LinkPreview ${VERSION}`));
  assert.match(result.stdout, /linkpreview \[serve\]\s+Start the local web UI/);
  assert.match(result.stdout, /linkpreview scan <url-or-built-folder>/);
  assert.match(result.stdout, /linkpreview mcp\s+Run the MCP server over stdio/);
  assert.ok(result.stdout.includes('LINKPREVIEW_PORT'));
  assert.ok(result.stdout.includes('LINKPREVIEW_TOR_SOCKS'));
  assert.equal(result.stderr, '');
});

test('linkpreview --version prints the package version and unknown commands fail', () => {
  const version = runCli(['--version']);
  assert.equal(version.status, 0);
  assert.equal(version.stdout.trim(), VERSION);

  const unknown = runCli(['frobnicate']);
  assert.equal(unknown.status, 1);
  assert.match(unknown.stderr, /Unknown command: frobnicate/);
  assert.match(unknown.stderr, /Usage:/);
});
