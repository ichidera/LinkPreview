// Runs the standalone skill self-test against the CLI source bundled in the skill folder.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { projectRoot, runBuild } from './lib/run.mjs';

const CLI = join(projectRoot, 'skills', 'linkpreview', 'cli', 'run.mjs');
const CLI_ENTRY = join(projectRoot, 'skills', 'linkpreview', 'cli', 'dist', 'server', 'scan-command.js');
const SELFTEST = join(projectRoot, 'skills', 'linkpreview', 'scripts', 'selftest.mjs');

if (!existsSync(CLI) || !existsSync(CLI_ENTRY)) {
  if (runBuild() !== 0) process.exit(1);
  const sync = spawnSync(process.execPath, [join(projectRoot, 'scripts', 'sync-skill-cli.mjs')], {
    cwd: projectRoot,
    stdio: 'inherit',
  });
  if (sync.error) throw sync.error;
  if (sync.status !== 0) process.exit(sync.status ?? 1);
}

const result = spawnSync(process.execPath, [SELFTEST, '--cli', CLI], {
  cwd: projectRoot,
  stdio: 'inherit',
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
