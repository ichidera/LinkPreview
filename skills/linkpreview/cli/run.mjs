#!/usr/bin/env node
// Bundled scan-only entry point for the LinkPreview agent skill CLI.
import { VERSION } from './dist/shared/version.js';

const USAGE = `LinkPreview ${VERSION} (bundled skill CLI)

Usage:
  node cli/run.mjs scan <url-or-built-folder> [--json] [--export <file>] [--allow-third-party]
  node cli/run.mjs --version
  node cli/run.mjs --help

Run from this skill folder (where SKILL.md lives) or use an absolute path to this file.
Setup from the skill folder: cd cli && npm ci --omit=dev --ignore-scripts && npx playwright install chromium`;

const command = process.argv[2];

if (command === 'scan') {
  const { runScanCommand } = await import('./dist/server/scan-command.js');
  process.exitCode = await runScanCommand(process.argv.slice(3));
} else if (command === '--version' || command === '-v') {
  console.log(VERSION);
} else if (command === '--help' || command === '-h' || command === 'help' || command === undefined) {
  console.log(USAGE);
} else {
  console.error(`Unknown command: ${command}\n`);
  console.error(USAGE);
  process.exitCode = 1;
}
