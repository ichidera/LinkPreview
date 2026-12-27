// Runs the standalone skill self-test in the repo against the locally built CLI without
// installing it globally: a temporary `linkpreview` shim is put first on PATH for this run.
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { projectRoot, runBuild } from './lib/run.mjs';

const CLI = join(projectRoot, 'dist', 'server', 'server', 'cli.js');
const SELFTEST = join(projectRoot, 'skills', 'linkpreview', 'scripts', 'selftest.mjs');
const SHIM_DIR = join(projectRoot, 'test-results', `skill-cli-shim-${process.pid}`);
const IS_WINDOWS = process.platform === 'win32';

function writeShim() {
  if (IS_WINDOWS) {
    const content = `@echo off\r\n"${process.execPath}" "${CLI}" %*\r\n`;
    writeFileSync(join(SHIM_DIR, 'linkpreview.cmd'), content, 'utf8');
    return;
  }
  const shimPath = join(SHIM_DIR, 'linkpreview');
  writeFileSync(shimPath, `#!/bin/sh\nexec "${process.execPath}" "${CLI}" "$@"\n`, 'utf8');
  chmodSync(shimPath, 0o755);
}

function envWithShimOnPath() {
  const env = { ...process.env };
  const pathKey = Object.keys(env).find((key) => key.toUpperCase() === 'PATH') ?? 'PATH';
  env[pathKey] = `${SHIM_DIR}${process.platform === 'win32' ? ';' : ':'}${env[pathKey] ?? ''}`;
  return env;
}

if (!existsSync(CLI) && runBuild() !== 0) process.exit(1);

rmSync(SHIM_DIR, { recursive: true, force: true });
mkdirSync(SHIM_DIR, { recursive: true });
try {
  writeShim();
  const result = spawnSync(process.execPath, [SELFTEST], {
    cwd: projectRoot,
    env: envWithShimOnPath(),
    stdio: 'inherit',
  });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  rmSync(SHIM_DIR, { recursive: true, force: true });
}
