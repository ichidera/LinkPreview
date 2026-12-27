// Pure argument parsing and target classification for `linkpreview scan`.
import { existsSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

export interface ScanOptions {
  target: string | null;
  allowThirdParty: boolean;
  json: boolean;
  exportPath: string | null;
  help: boolean;
}

export type ScanTarget = { kind: 'folder'; folder: string } | { kind: 'url'; url: string };

export class UsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UsageError';
  }
}

export const SCAN_USAGE = `LinkPreview scan

Usage:
  linkpreview scan <url-or-built-folder> [--json] [--export <file>] [--allow-third-party]

Targets:
  https://example.com/page      Public page or dev server (http://localhost:3000 works too)
  example.onion                 .onion address via a local Tor SOCKS proxy
  ./dist                        Built folder containing index.html (served briefly on 127.0.0.1)

Options:
  --allow-third-party   Load third-party requests for this scan instead of blocking and listing them
  --json                Print the compact scan summary as JSON instead of Markdown
  --export <file>       Also write the full self-contained offline HTML report (visual previews, issues, checklist)
  -h, --help            Show this message

Exit codes:
  0  Scan completed (low scores or issues still exit 0; read the report)
  1  Scan, setup or export failed
  2  Usage error (bad arguments, missing folder or index.html)

No API keys and no external services are used. Third-party requests from the scanned
page are blocked by default; allow them only for the scan that needs them.`;

export function parseScanArgs(argv: string[]): ScanOptions {
  const options: ScanOptions = {
    target: null,
    allowThirdParty: false,
    json: false,
    exportPath: null,
    help: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--help' || arg === '-h') {
      options.help = true;
    } else if (arg === '--json') {
      options.json = true;
    } else if (arg === '--allow-third-party') {
      options.allowThirdParty = true;
    } else if (arg === '--export') {
      const value = argv[index + 1];
      if (value === undefined || value === '' || value.startsWith('--')) {
        throw new UsageError('--export needs a file path, for example: --export linkpreview-report.html');
      }
      options.exportPath = value;
      index += 1;
    } else if (arg.startsWith('--export=')) {
      const value = arg.slice('--export='.length);
      if (value === '') {
        throw new UsageError('--export needs a file path, for example: --export linkpreview-report.html');
      }
      options.exportPath = value;
    } else if (arg.startsWith('-')) {
      throw new UsageError(`Unknown option: ${arg}`);
    } else if (options.target !== null) {
      throw new UsageError(`Unexpected extra argument: ${arg}`);
    } else {
      options.target = arg;
    }
  }
  return options;
}

function isClearlyLocalPath(value: string): boolean {
  if (value === '.' || value === '..') return true;
  if (value.startsWith('./') || value.startsWith('../') || value.startsWith('.\\') || value.startsWith('..\\')) return true;
  if (value.startsWith('/') || value.startsWith('\\')) return true;
  if (/^[a-zA-Z]:[\\/]/.test(value)) return true;
  return value.includes('\\');
}

export function classifyScanTarget(target: string, cwd: string): ScanTarget {
  const candidate = resolve(cwd, target);
  if (existsSync(candidate)) {
    const stat = statSync(candidate);
    if (stat.isDirectory()) {
      if (!existsSync(join(candidate, 'index.html'))) {
        throw new UsageError(
          `Built folder "${target}" has no index.html at its root. Pass the build output folder that contains index.html.`,
        );
      }
      return { kind: 'folder', folder: candidate };
    }
    throw new UsageError(
      `"${target}" is a file, not a built folder. Pass the folder containing index.html, or an http(s) URL.`,
    );
  }
  if (isClearlyLocalPath(target)) {
    throw new UsageError(`Built folder not found: ${target}`);
  }
  return { kind: 'url', url: target };
}
