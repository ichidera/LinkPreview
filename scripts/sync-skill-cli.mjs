#!/usr/bin/env node
// Copies the scan-only CLI TypeScript source and its compiled JS into the agent skill
// package so the skill ZIP ships the CLI code itself instead of fetching it remotely.
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SRC_ROOT = join(ROOT, 'src');
const DIST_SERVER_ROOT = join(ROOT, 'dist', 'server');
const SKILL_CLI_DIR = join(ROOT, 'skills', 'linkpreview', 'cli');
const CLI_SRC_DIR = join(SKILL_CLI_DIR, 'src');
const CLI_DIST_DIR = join(SKILL_CLI_DIR, 'dist');

const ENTRY_SOURCES = [
  'server/scan-command.ts',
  'server/scan-args.ts',
  'mcp/export-html.ts',
  'mcp/format.ts',
  'mcp/summary.ts',
  'shared/version.ts',
];

const LOCAL_IMPORT = /(?:from\s+|import\s*\(\s*|import\s+)['"](\.[^'"]+)['"]/g;

function toPosix(path) {
  return path.split(sep).join('/');
}

function sourceForImport(fromRelative, specifier) {
  const base = resolve(SRC_ROOT, dirname(fromRelative), specifier);
  const candidate = base.endsWith('.js') ? `${base.slice(0, -3)}.ts` : `${base}.ts`;
  return toPosix(relative(SRC_ROOT, candidate));
}

function collectSourceClosure() {
  const collected = new Set();
  const queue = [...ENTRY_SOURCES];
  while (queue.length > 0) {
    const relativeFile = queue.shift();
    if (collected.has(relativeFile)) continue;
    const fullPath = join(SRC_ROOT, relativeFile);
    if (!existsSync(fullPath)) {
      throw new Error(`Missing CLI source file: src/${relativeFile}`);
    }
    collected.add(relativeFile);
    const source = readFileSync(fullPath, 'utf8');
    for (const match of source.matchAll(LOCAL_IMPORT)) {
      const specifier = match[1];
      if (!specifier.startsWith('.')) continue;
      queue.push(sourceForImport(relativeFile, specifier));
    }
  }
  return [...collected].sort();
}

function sync() {
  if (!existsSync(join(DIST_SERVER_ROOT, 'server', 'scan-command.js'))) {
    throw new Error('The server build is missing. Run "npm run build" before syncing the skill CLI.');
  }

  const sources = collectSourceClosure();
  rmSync(CLI_SRC_DIR, { recursive: true, force: true });
  rmSync(CLI_DIST_DIR, { recursive: true, force: true });

  for (const relativeTs of sources) {
    const sourcePath = join(SRC_ROOT, relativeTs);
    const targetTs = join(CLI_SRC_DIR, relativeTs);
    mkdirSync(dirname(targetTs), { recursive: true });
    copyFileSync(sourcePath, targetTs);

    const relativeJs = relativeTs.replace(/\.ts$/, '.js');
    const builtPath = join(DIST_SERVER_ROOT, relativeJs);
    if (!existsSync(builtPath)) {
      throw new Error(`Missing built CLI module: dist/server/${relativeJs}. Run "npm run build".`);
    }
    const targetJs = join(CLI_DIST_DIR, relativeJs);
    mkdirSync(dirname(targetJs), { recursive: true });
    copyFileSync(builtPath, targetJs);
  }

  console.log(`Synced ${sources.length} CLI source files and ${sources.length} built modules into skills/linkpreview/cli.`);
}

sync();
