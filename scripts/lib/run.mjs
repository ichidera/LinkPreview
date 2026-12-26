// Process helpers shared by the scripts/ entry points. All commands run from the project root.
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

export function runNode(args, env = process.env) {
  const result = spawnSync(process.execPath, args, { cwd: projectRoot, env, stdio: 'inherit' });
  if (result.error) throw result.error;
  return result.status ?? 1;
}

/** Compile the app; with tests enabled the test suite is compiled into dist/test-build. */
export function runBuild({ tests = false } = {}) {
  const env = { ...process.env };
  if (tests) env.LINKPREVIEW_BUILD_TESTS = '1';
  return runNode(['scripts/build.mjs'], env);
}
