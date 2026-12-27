// Implements `linkpreview scan`: scan one URL or built folder locally, print a compact
// Markdown or JSON summary, and optionally write the standalone offline HTML report.
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { errorMessage, ScanError, type ScanErrorCode } from '../core/errors.js';
import { serveFolder, type ServedFolder } from '../core/folder-server.js';
import { runScan } from '../core/scan.js';
import { renderReportHtml } from '../mcp/export-html.js';
import { formatScanSummary } from '../mcp/format.js';
import { summarizeReport } from '../mcp/summary.js';
import { classifyScanTarget, parseScanArgs, SCAN_USAGE, UsageError } from './scan-args.js';

const EXIT_OK = 0;
const EXIT_SCAN_FAILURE = 1;
const EXIT_USAGE = 2;

const SCREENSHOT_NOTE =
  'Pixels are omitted here to keep context small; export the offline report with --export <file> to view them.';
const BLOCKED_REQUESTS_HINT = 'Re-run with --allow-third-party to load them.';

const SCAN_FAILURE_HINTS: Record<ScanErrorCode, string> = {
  EMPTY_INPUT: 'Pass a URL (https://example.com, http://localhost:3000) or a path to a built folder that contains index.html.',
  INVALID_URL: 'Check the URL for typos or spaces, or pass a folder path that exists.',
  UNSUPPORTED_SCHEME: 'Only http:// and https:// pages can be scanned (scheme-less hosts such as example.com work too).',
  URL_TOO_LONG: 'Use a shorter URL; LinkPreview caps URLs at 2048 characters.',
  TOR_UNAVAILABLE:
    'For .onion targets, start a local Tor SOCKS proxy (LinkPreview probes 127.0.0.1:9050 then 9150) or set LINKPREVIEW_TOR_SOCKS, then retry. No request was sent without Tor.',
  UNREACHABLE:
    'Make sure the site is running and reachable from this machine. If the site is a built folder on disk, pass the folder path instead of a URL.',
  BROWSER_UNAVAILABLE: "Install Playwright's Chromium once with: npx playwright install chromium.",
  SCAN_TIMEOUT: 'The page exceeded the scan time budget. Confirm it loads locally, then retry.',
  SCAN_FAILED:
    'The scan failed unexpectedly. Retry; if it keeps failing, reinstall Chromium with "npx playwright install chromium".',
};

function oneLine(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function printScanFailure(target: string, error: ScanError): void {
  process.stderr.write(`LinkPreview could not scan ${oneLine(target)} [${error.code}]: ${error.message}\n`);
  process.stderr.write(`Hint: ${SCAN_FAILURE_HINTS[error.code]}\n`);
}

function printUsageError(message: string): number {
  process.stderr.write(`linkpreview: ${message}\nRun 'linkpreview scan --help' for usage.\n`);
  return EXIT_USAGE;
}

/** Run the `scan` subcommand with arguments after `scan`; returns the process exit code. */
export async function runScanCommand(argv: string[]): Promise<number> {
  let options;
  try {
    options = parseScanArgs(argv);
  } catch (error) {
    if (error instanceof UsageError) return printUsageError(error.message);
    throw error;
  }

  if (options.help) {
    process.stdout.write(`${SCAN_USAGE}\n`);
    return EXIT_OK;
  }
  if (options.target === null) {
    return printUsageError('scan needs a URL or built folder.');
  }

  let folderServer: ServedFolder | null = null;
  try {
    const target = classifyScanTarget(options.target, process.cwd());
    let scanUrl: string;
    if (target.kind === 'folder') {
      folderServer = await serveFolder(target.folder);
      scanUrl = folderServer.url;
    } else {
      scanUrl = target.url;
    }

    let report;
    try {
      report = await runScan(
        { url: scanUrl, allowThirdParty: options.allowThirdParty },
        { env: process.env },
      );
    } catch (error) {
      if (error instanceof ScanError) {
        printScanFailure(options.target, error);
        return EXIT_SCAN_FAILURE;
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
      let html: string;
      try {
        html = await renderReportHtml(report);
      } catch (error) {
        throw new Error(`Could not render the offline HTML report: ${errorMessage(error)}`);
      }
      try {
        await mkdir(dirname(exportPath), { recursive: true });
        await writeFile(exportPath, html, 'utf8');
      } catch (error) {
        throw new Error(`Could not write the offline HTML report to ${exportPath}: ${errorMessage(error)}`);
      }
    }

    const summary = summarizeReport(report);
    // Folder scans run against an ephemeral loopback URL; show what the caller asked for.
    summary.input = options.target;

    if (options.json) {
      if (exportPath) process.stderr.write(`Exported offline report: ${exportPath}\n`);
      process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
    } else {
      process.stdout.write(
        `${formatScanSummary(summary, {
          screenshotNote: SCREENSHOT_NOTE,
          blockedRequestsHint: BLOCKED_REQUESTS_HINT,
        })}\n`,
      );
      if (exportPath) {
        process.stdout.write(
          `\nOffline report: ${exportPath} (self-contained HTML; open it in a browser to see the card previews and screenshots).\n`,
        );
      }
    }
    return EXIT_OK;
  } catch (error) {
    if (folderServer) await folderServer.close().catch(() => undefined);
    if (error instanceof UsageError) return printUsageError(error.message);
    process.stderr.write(`linkpreview: ${errorMessage(error)}\n`);
    return EXIT_SCAN_FAILURE;
  }
}
