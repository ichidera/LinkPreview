#!/usr/bin/env node
// Skill wrapper: run the local LinkPreview scanner on a URL or a built folder,
// then print the compact Markdown report (or JSON) and optionally export offline HTML.
import { existsSync, statSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { loadLinkPreview, SetupError } from './lib/locate.mjs';
import { serveFolder } from './lib/static-server.mjs';

const USAGE = `LinkPreview skill wrapper

Usage:
  node scripts/linkpreview.mjs <url | folder> [options]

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

const EXIT_SCAN_FAILURE = 1;
const EXIT_USAGE = 2;

const SCAN_FAILURE_HINTS = {
  EMPTY_INPUT: 'Pass a URL (https://example.com, http://localhost:3000) or a path to a built folder that contains index.html.',
  INVALID_URL: 'Check the URL for typos or spaces, or pass a folder path that exists.',
  UNSUPPORTED_SCHEME: 'Only http:// and https:// pages can be scanned (scheme-less hosts such as example.com work too).',
  URL_TOO_LONG: 'Use a shorter URL; LinkPreview caps URLs at 2048 characters.',
  TOR_UNAVAILABLE:
    'For .onion targets, start a local Tor SOCKS proxy (LinkPreview probes 127.0.0.1:9050 then 9150) or set LINKPREVIEW_TOR_SOCKS, then retry. No request was sent without Tor.',
  UNREACHABLE:
    'Make sure the site is running and reachable from this machine. If the site is a built folder on disk, pass the folder path instead of a URL.',
  BROWSER_UNAVAILABLE:
    "Install Playwright's Chromium once with: npx playwright install chromium (run it in the LinkPreview checkout if needed).",
  SCAN_TIMEOUT: 'The page exceeded the scan time budget. Confirm it loads locally, then retry.',
  SCAN_FAILED: 'The scan failed unexpectedly. Retry; if it keeps failing, run "npm run build" in the LinkPreview checkout and reinstall Chromium with "npx playwright install chromium".',
};

class UsageError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UsageError';
  }
}

function oneLine(value) {
  return String(value).replace(/\s+/g, ' ').trim();
}

function parseArgs(argv) {
  const options = { target: null, allowThirdParty: false, json: false, exportPath: null, help: false };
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
      if (value === '') throw new UsageError('--export needs a file path, for example: --export linkpreview-report.html');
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

function isClearlyLocalPath(value) {
  if (value === '.' || value === '..') return true;
  if (value.startsWith('./') || value.startsWith('../') || value.startsWith('.\\') || value.startsWith('..\\')) return true;
  if (value.startsWith('/') || value.startsWith('\\')) return true;
  if (/^[a-zA-Z]:[\\/]/.test(value)) return true;
  return value.includes('\\');
}

function classifyTarget(target, cwd) {
  const candidate = resolve(cwd, target);
  if (existsSync(candidate)) {
    const stat = statSync(candidate);
    if (stat.isDirectory()) {
      const folder = candidate;
      if (!existsSync(join(folder, 'index.html'))) {
        throw new UsageError(
          `Built folder "${target}" has no index.html at its root. Pass the build output folder that contains index.html.`,
        );
      }
      return { kind: 'folder', folder };
    }
    throw new UsageError(`"${target}" is a file, not a built folder. Pass the folder containing index.html, or an http(s) URL.`);
  }
  if (isClearlyLocalPath(target)) {
    throw new UsageError(`Built folder not found: ${target}`);
  }
  return { kind: 'url', url: target };
}

function printScanFailure(target, error) {
  const hint = SCAN_FAILURE_HINTS[error.code];
  process.stderr.write(`LinkPreview could not scan ${oneLine(target)} [${error.code}]: ${error.message}\n`);
  if (hint) process.stderr.write(`Hint: ${hint}\n`);
}

async function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    if (error instanceof UsageError) {
      process.stderr.write(`linkpreview: ${error.message}\nRun with --help for usage.\n`);
      process.exitCode = EXIT_USAGE;
      return;
    }
    throw error;
  }

  if (options.help) {
    process.stdout.write(`${USAGE}\n`);
    return;
  }
  if (options.target === null) {
    process.stderr.write(`linkpreview: a URL or built folder is required.\nRun with --help for usage.\n`);
    process.exitCode = EXIT_USAGE;
    return;
  }

  let folderServer = null;
  try {
    const target = classifyTarget(options.target, process.cwd());
    let scanUrl = target.url;
    if (target.kind === 'folder') {
      folderServer = await serveFolder(target.folder);
      scanUrl = folderServer.url;
    }

    const linkPreview = await loadLinkPreview({ env: process.env, cwd: process.cwd() });

    let report;
    try {
      report = await linkPreview.runScan(
        { url: scanUrl, allowThirdParty: options.allowThirdParty },
        { env: process.env },
      );
    } catch (error) {
      if (error instanceof linkPreview.ScanError) {
        printScanFailure(options.target, error);
        process.exitCode = EXIT_SCAN_FAILURE;
        return;
      }
      throw error;
    } finally {
      if (folderServer) {
        await folderServer.close();
        folderServer = null;
      }
    }

    const exportPath = options.exportPath ? resolve(process.cwd(), options.exportPath) : null;
    if (exportPath) {
      let html;
      try {
        html = await linkPreview.renderReportHtml(report);
      } catch (error) {
        throw new Error(`Could not render the offline HTML report: ${error instanceof Error ? error.message : String(error)}`);
      }
      try {
        await mkdir(dirname(exportPath), { recursive: true });
        await writeFile(exportPath, html, 'utf8');
      } catch (error) {
        throw new Error(`Could not write the offline HTML report to ${exportPath}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }

    const summary = linkPreview.summarizeReport(report);
    // Folder scans run against an ephemeral loopback URL; show what the caller asked for.
    summary.input = options.target;

    if (options.json) {
      if (exportPath) process.stderr.write(`Exported offline report: ${exportPath}\n`);
      process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
    } else {
      process.stdout.write(
        `${linkPreview.formatScanSummary(summary, {
          screenshotNote: 'Pixels are omitted here to keep context small; export the offline report with --export <file> to view them.',
          blockedRequestsHint: 'Re-run with --allow-third-party to load them.',
        })}\n`,
      );
      if (exportPath) {
        process.stdout.write(`\nOffline report: ${exportPath} (self-contained HTML; open it in a browser to see the card previews and screenshots).\n`);
      }
    }
  } catch (error) {
    if (folderServer) await folderServer.close().catch(() => undefined);
    if (error instanceof UsageError) {
      process.stderr.write(`linkpreview: ${error.message}\n`);
      process.exitCode = EXIT_USAGE;
      return;
    }
    if (error instanceof SetupError) {
      process.stderr.write(`linkpreview: ${error.message}\n`);
      process.exitCode = EXIT_SCAN_FAILURE;
      return;
    }
    process.stderr.write(`linkpreview: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = EXIT_SCAN_FAILURE;
  }
}

await main();
