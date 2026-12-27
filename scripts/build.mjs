// Build helper: compiles server, shared and web TypeScript, copies static assets, and builds
// the static GitHub Pages site into dist/pages.
// Set LINKPREVIEW_BUILD_TESTS=1 to also compile the test suite.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tsc = join(root, 'node_modules', 'typescript', 'bin', 'tsc');
// The playground previews reuse the report styles; print.css is not needed on the site.
const SITE_WEB_STYLES = ['base.css', 'layout.css', 'components.css', 'previews.css'];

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

function copy(source, destination) {
  mkdirSync(dirname(destination), { recursive: true });
  cpSync(source, destination, { recursive: true });
}

function buildSite() {
  const siteSrc = join(root, 'src', 'site');
  const webStyles = join(root, 'src', 'web', 'styles');
  const pagesOut = join(root, 'dist', 'pages');
  const siteAssets = join(pagesOut, 'assets', 'site');
  const webStyleAssets = join(pagesOut, 'assets', 'web', 'styles');

  clean(pagesOut);
  runTsc('tsconfig.site.json');
  copy(join(siteSrc, 'index.html'), join(pagesOut, 'index.html'));
  copy(join(siteSrc, 'static'), pagesOut);
  copy(join(siteSrc, 'styles'), join(siteAssets, 'styles'));
  for (const style of SITE_WEB_STYLES) copy(join(webStyles, style), join(webStyleAssets, style));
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

// Keep the skill's bundled CLI source and compiled modules in step with this build.
const syncSkillCli = spawnSync(process.execPath, [join(root, 'scripts', 'sync-skill-cli.mjs')], {
  cwd: root,
  stdio: 'inherit',
});
if (syncSkillCli.status !== 0) process.exit(syncSkillCli.status ?? 1);

buildSite();

if (process.env.LINKPREVIEW_BUILD_TESTS === '1') {
  runTsc('tsconfig.tests.json');
}

console.log('Build complete.');
