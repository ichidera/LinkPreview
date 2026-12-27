#!/usr/bin/env node
// Builds the Agensi-ready skill archive at output/linkpreview-skill.zip and validates
// the packaging rules: only UTF-8 text files, one SKILL.md, no node_modules or symlinks,
// MIT LICENSE included, valid file names, and scripts under 20 KB.
import { lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createZip } from './lib/zip.mjs';

const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SKILL_DIR = join(PROJECT_ROOT, 'skills', 'linkpreview');
const LICENSE_FILE = join(PROJECT_ROOT, 'LICENSE');
const OUTPUT_FILE = join(PROJECT_ROOT, 'output', 'linkpreview-skill.zip');

const MAX_NAME_BYTES = 255;
const MAX_SCRIPT_BYTES = 20 * 1024;
const MAX_CHARACTERS = 6_000_000;
const NAME_SEGMENT = /^[A-Za-z0-9._ -]+$/;
const UTF8_DECODER = new TextDecoder('utf-8', { fatal: true });

function toPosix(path) {
  return path.split(sep).join('/');
}

function collectFiles(dir, prefix = '') {
  const files = [];
  const items = readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const item of items) {
    const fullPath = join(dir, item.name);
    const name = prefix ? `${prefix}/${item.name}` : item.name;
    const stat = lstatSync(fullPath);
    if (stat.isSymbolicLink()) throw new Error(`Symlinks are not allowed: ${name}`);
    if (stat.isDirectory()) {
      if (item.name === 'node_modules' || item.name === '.git') {
        throw new Error(`Disallowed folder in skill package: ${name}`);
      }
      files.push(...collectFiles(fullPath, name));
    } else if (stat.isFile()) {
      files.push({ name, data: readFileSync(fullPath), sourcePath: fullPath });
    } else {
      throw new Error(`Only regular files are allowed: ${name}`);
    }
  }
  return files;
}

function validateName(name) {
  if (!name || name.includes('\\') || name.startsWith('/') || name.endsWith('/')) {
    throw new Error(`Invalid package path: ${name}`);
  }
  const segments = name.split('/');
  for (const segment of segments) {
    if (!segment || segment === '.' || segment === '..') {
      throw new Error(`Invalid package path segment in: ${name}`);
    }
    if (segment === 'node_modules') throw new Error(`node_modules is not allowed: ${name}`);
    if (Buffer.byteLength(segment, 'utf8') > MAX_NAME_BYTES) {
      throw new Error(`File name is longer than ${MAX_NAME_BYTES} bytes: ${name}`);
    }
    if (!NAME_SEGMENT.test(segment) || segment.startsWith('-')) {
      throw new Error(`Invalid characters or leading dash in name: ${name}`);
    }
  }
}

function validateEntries(entries) {
  if (entries.length > 1000) throw new Error(`Too many files in package: ${entries.length} (limit 1000)`);
  let characterCount = 0;
  for (const entry of entries) {
    validateName(entry.name);
    if (entry.data.includes(0)) throw new Error(`Not a text file (contains NUL): ${entry.name}`);
    let text;
    try {
      text = UTF8_DECODER.decode(entry.data);
    } catch {
      throw new Error(`Not valid UTF-8 text: ${entry.name}`);
    }
    characterCount += text.length;
    if (entry.name.startsWith('scripts/') && /\.(?:m?js)$/.test(entry.name) && entry.data.byteLength > MAX_SCRIPT_BYTES) {
      throw new Error(`Script exceeds ${MAX_SCRIPT_BYTES} bytes: ${entry.name}`);
    }
  }
  if (characterCount > MAX_CHARACTERS) {
    throw new Error(`Package text exceeds ${MAX_CHARACTERS} characters: ${characterCount}`);
  }
  const skillFiles = entries.filter((entry) => entry.name.split('/').pop() === 'SKILL.md');
  if (skillFiles.length !== 1) {
    throw new Error(`Expected exactly one SKILL.md in the package, found ${skillFiles.length}`);
  }
  const license = entries.find((entry) => entry.name === 'LICENSE');
  if (!license) throw new Error('MIT LICENSE is missing from the package');
  const licenseText = license.data.toString('utf8');
  if (!licenseText.includes('MIT License')) throw new Error('LICENSE does not look like the MIT License');
}

const files = collectFiles(SKILL_DIR);
if (!files.some((entry) => entry.name === 'LICENSE')) {
  files.push({ name: 'LICENSE', data: readFileSync(LICENSE_FILE), sourcePath: LICENSE_FILE });
}
files.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
validateEntries(files);

const archive = createZip(files);
mkdirSync(dirname(OUTPUT_FILE), { recursive: true });
writeFileSync(OUTPUT_FILE, archive);

const outputPath = toPosix(relative(PROJECT_ROOT, OUTPUT_FILE));
console.log(`Built ${outputPath}`);
console.log(`Size: ${archive.byteLength} bytes (${(archive.byteLength / 1024).toFixed(1)} KB)`);
console.log(`Files (${files.length}):`);
for (const file of files) {
  console.log(`  ${file.name} (${file.data.byteLength} bytes)`);
}
