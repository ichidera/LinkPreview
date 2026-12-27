// Finds the LinkPreview checkout that provides the built scanner and helpers.
// Supports LINKPREVIEW_HOME, a checkout containing this skill, or an installed node_modules copy.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const PACKAGE_NAME = 'linkpreview';
const REQUIRED_BUILT_FILES = [
  'dist/server/core/scan.js',
  'dist/server/core/errors.js',
  'dist/server/mcp/summary.js',
  'dist/server/mcp/format.js',
  'dist/server/mcp/export-html.js',
];

export class SetupError extends Error {
  constructor(message) {
    super(message);
    this.name = 'SetupError';
  }
}

function isLinkPreviewRoot(dir) {
  const manifest = join(dir, 'package.json');
  if (!existsSync(manifest)) return false;
  try {
    return JSON.parse(readFileSync(manifest, 'utf8')).name === PACKAGE_NAME;
  } catch {
    return false;
  }
}

function findUp(startDir) {
  let dir = resolve(startDir);
  for (;;) {
    if (isLinkPreviewRoot(dir)) return dir;
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

function findInstalledCopy(cwd) {
  let dir = resolve(cwd);
  for (;;) {
    const installed = join(dir, 'node_modules', PACKAGE_NAME);
    if (isLinkPreviewRoot(installed)) return installed;
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

function findRoot(env, skillDir, cwd) {
  const configured = env.LINKPREVIEW_HOME?.trim();
  if (configured) {
    const home = resolve(configured);
    if (!isLinkPreviewRoot(home)) {
      throw new SetupError(
        `LINKPREVIEW_HOME points to "${home}", but that folder has no package.json with "name": "${PACKAGE_NAME}". Point it at the LinkPreview repository root.`,
      );
    }
    return home;
  }
  const fromSkill = findUp(skillDir);
  if (fromSkill) return fromSkill;
  const installed = findInstalledCopy(cwd);
  if (installed) return installed;
  throw new SetupError(
    `Could not find the LinkPreview checkout. Set LINKPREVIEW_HOME to the repository root (the folder whose package.json has "name": "${PACKAGE_NAME}"), or run the skill from inside the LinkPreview repository.`,
  );
}

function missingBuiltFiles(root) {
  return REQUIRED_BUILT_FILES.filter((relative) => !existsSync(join(root, relative)));
}

function ensureBuilt(root) {
  const missing = missingBuiltFiles(root);
  if (missing.length === 0) return;

  const buildScript = join(root, 'scripts', 'build.mjs');
  const tsc = join(root, 'node_modules', 'typescript', 'bin', 'tsc');
  if (!existsSync(buildScript) || !existsSync(tsc)) {
    throw new SetupError(
      `LinkPreview is checked out at ${root}, but its built scanner is missing. Run "npm install" there once, then "npx playwright install chromium".`,
    );
  }

  // Build output goes to stderr so stdout stays a clean report (or valid JSON).
  const result = spawnSync(process.execPath, [buildScript], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] });
  if (result.error || result.status !== 0) {
    throw new SetupError(`Could not build LinkPreview in ${root}. Run "npm install" and "npm run build" there, then retry.`);
  }
  const stillMissing = missingBuiltFiles(root);
  if (stillMissing.length > 0) {
    throw new SetupError(`LinkPreview built in ${root}, but these files are still missing: ${stillMissing.join(', ')}. Run "npm run build" there and retry.`);
  }
}

/** Import the built LinkPreview modules needed by the wrapper. */
export async function loadLinkPreview({ env = process.env, cwd = process.cwd() } = {}) {
  const skillDir = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
  const root = findRoot(env, skillDir, cwd);
  ensureBuilt(root);

  const load = (relative) => import(pathToFileURL(join(root, relative)).href);
  const [scan, errors, summary, format, exportHtml] = await Promise.all([
    load('dist/server/core/scan.js'),
    load('dist/server/core/errors.js'),
    load('dist/server/mcp/summary.js'),
    load('dist/server/mcp/format.js'),
    load('dist/server/mcp/export-html.js'),
  ]);

  return {
    root,
    runScan: scan.runScan,
    ScanError: errors.ScanError,
    summarizeReport: summary.summarizeReport,
    formatScanSummary: format.formatScanSummary,
    renderReportHtml: exportHtml.renderReportHtml,
  };
}
