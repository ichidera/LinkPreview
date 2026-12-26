// Build helper: compiles server, shared and web TypeScript, then copies static assets.
// Set LINKPREVIEW_BUILD_TESTS=1 to also compile the test suite.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tsc = join(root, 'node_modules', 'typescript', 'bin', 'tsc');

function runTsc(project) {
  const result = spawnSync(process.execPath, [tsc, '-p', project], {
    cwd: root,
    stdio: 'inherit',
  });
  if (result.status !== 0) {
    console.error(`TypeScript build failed for ${project}`);
    process.exit(result.status ?? 1);
  }
}

function clean(path) {
  rmSync(path, { recursive: true, force: true });
}

clean(join(root, 'dist', 'server'));
clean(join(root, 'dist', 'web'));
// A normal build packs a clean dist/; test builds are recreated only when requested.
clean(join(root, 'dist', 'test-build'));
runTsc('tsconfig.server.json');
runTsc('tsconfig.web.json');

const webSrc = join(root, 'src', 'web');
const webOut = join(root, 'dist', 'web', 'web');
mkdirSync(webOut, { recursive: true });
cpSync(join(webSrc, 'index.html'), join(webOut, 'index.html'));
cpSync(join(webSrc, 'styles'), join(webOut, 'styles'), { recursive: true });

if (process.env.LINKPREVIEW_BUILD_TESTS === '1') {
  runTsc('tsconfig.tests.json');
}

console.log('Build complete.');
