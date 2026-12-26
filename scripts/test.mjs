// Builds the app with the compiled test suite and runs every non-E2E test file serially.
// --test-concurrency=1 keeps Chromium scans from competing for memory and CPU across files.
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { projectRoot, runBuild, runNode } from './lib/run.mjs';

const TESTS_ROOT = join(projectRoot, 'dist', 'test-build', 'tests');
const E2E_DIR = join(TESTS_ROOT, 'e2e');

function collectTests(dir) {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (full !== E2E_DIR) files.push(...collectTests(full));
    } else if (entry.name.endsWith('.test.js')) {
      files.push(full);
    }
  }
  return files.sort();
}

if (runBuild({ tests: true }) !== 0) process.exit(1);

const files = collectTests(TESTS_ROOT);
if (files.length === 0) {
  console.error('No compiled test files were found under dist/test-build/tests. Run the build first.');
  process.exit(1);
}

console.log(`Running ${files.length} test files (unit, scan and server) with --test-concurrency=1...`);
process.exit(runNode(['--test', '--test-concurrency=1', ...files]));
