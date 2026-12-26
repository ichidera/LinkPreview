// Builds the app and web UI, compiles the tests and runs the browser end-to-end files serially.
// Use `npm test` for unit, scan and server tests; this entry point covers Playwright UI flows.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { projectRoot, runBuild, runNode } from './lib/run.mjs';

const E2E_DIR = join(projectRoot, 'dist', 'test-build', 'tests', 'e2e');

if (runBuild({ tests: true }) !== 0) process.exit(1);

const files = existsSync(E2E_DIR)
  ? readdirSync(E2E_DIR)
      .filter((name) => name.endsWith('.test.js'))
      .sort()
      .map((name) => join(E2E_DIR, name))
  : [];
if (files.length === 0) {
  console.error('No compiled E2E test files were found under dist/test-build/tests/e2e. Run the build first.');
  process.exit(1);
}

console.log(`Running ${files.length} E2E test files with --test-concurrency=1...`);
process.exit(runNode(['--test', '--test-concurrency=1', ...files]));
