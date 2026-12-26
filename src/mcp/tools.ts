// Implementations behind the MCP tools: fresh local scan, one screenshot, offline HTML export.

import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, resolve } from 'node:path';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { ScanError, errorMessage } from '../core/errors.js';
import type { ScanInput } from '../core/scan.js';
import type { ScanReport, Screenshot } from '../shared/types.js';
import { renderReportHtml } from './export-html.js';
import { formatScanSummary } from './format.js';
import { summarizeReport } from './summary.js';

export type ScanImplementation = (input: ScanInput, deps: { env: NodeJS.ProcessEnv }) => Promise<ScanReport>;

export interface ToolDeps {
  scan: ScanImplementation;
  env: NodeJS.ProcessEnv;
  /** Built web UI directory used by export_report. Undefined lets the renderer use its default. */
  webRoot?: string;
  cwd: string;
  now?: () => Date;
}

export interface ScanPageArgs {
  url: string;
  allow_third_party?: boolean;
}

export interface CaptureScreenshotArgs extends ScanPageArgs {
  viewport?: Screenshot['device'];
  color_scheme?: Screenshot['colorScheme'];
}

export interface ExportReportArgs extends ScanPageArgs {
  output_path?: string;
}

const MAX_FILENAME_STEM_LENGTH = 60;

// MCP reports tool failures as isError results carrying the thrown message, so include the code.
function toolFailure(error: unknown): Error {
  if (error instanceof ScanError) return new Error(`${error.code}: ${error.message}`);
  return error instanceof Error ? error : new Error(String(error));
}

async function runToolScan(deps: ToolDeps, args: ScanPageArgs): Promise<ScanReport> {
  try {
    return await deps.scan({ url: args.url, allowThirdParty: args.allow_third_party === true }, { env: deps.env });
  } catch (error) {
    throw toolFailure(error);
  }
}

function sanitizeFilenameStem(value: string): string {
  const cleaned = value
    .toLowerCase()
    .replace(/[^a-z0-9.-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX_FILENAME_STEM_LENGTH);
  return cleaned || 'report';
}

function filenameTimestamp(date: Date): string {
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`;
}

function defaultReportFilename(report: ScanReport, now: Date): string {
  return `linkpreview-${sanitizeFilenameStem(report.target.host)}-${filenameTimestamp(now)}.html`;
}

function resolveOutputPath(deps: ToolDeps, requested: string | undefined, report: ScanReport, now: Date): string {
  if (requested === undefined) return resolve(deps.cwd, defaultReportFilename(report, now));
  if (requested.trim() === '') throw new Error('output_path must not be empty.');
  return isAbsolute(requested) ? requested : resolve(deps.cwd, requested);
}

function formatKilobytes(bytes: number): string {
  return `${(bytes / 1024).toFixed(1)} KB`;
}

export async function scanPage(deps: ToolDeps, args: ScanPageArgs): Promise<CallToolResult> {
  const report = await runToolScan(deps, args);
  const summary = summarizeReport(report);
  return {
    content: [{ type: 'text', text: formatScanSummary(summary) }],
    structuredContent: { ...summary },
  };
}

export async function captureScreenshot(deps: ToolDeps, args: CaptureScreenshotArgs): Promise<CallToolResult> {
  const viewport = args.viewport ?? 'desktop';
  const colorScheme = args.color_scheme ?? 'light';
  const report = await runToolScan(deps, args);
  const shot = report.screenshots.find((item) => item.device === viewport && item.colorScheme === colorScheme);
  if (!shot) {
    const warning = report.warnings.length > 0 ? ` Warnings: ${report.warnings.join(' ')}` : '';
    throw new Error(`The scan did not capture a ${viewport} ${colorScheme} screenshot.${warning}`);
  }
  const match = /^data:([^;,]+);base64,([\s\S]*)$/.exec(shot.dataUrl);
  if (!match) throw new Error(`The ${viewport} ${colorScheme} screenshot was not a base64 data URL.`);
  const [, mimeType, data] = match;
  const text = [
    `Screenshot of ${report.target.finalUrl}`,
    `${shot.label} (${shot.device}, ${shot.colorScheme}) — ${shot.width}×${shot.height}, ${formatKilobytes(shot.bytes)}`,
    ...(report.warnings.length > 0 ? [`Warnings: ${report.warnings.join(' ')}`] : []),
  ].join('\n');
  return {
    content: [
      { type: 'text', text },
      { type: 'image', data, mimeType },
    ],
    structuredContent: {
      finalUrl: report.target.finalUrl,
      viewport: shot.device,
      colorScheme: shot.colorScheme,
      label: shot.label,
      width: shot.width,
      height: shot.height,
      bytes: shot.bytes,
      mimeType,
    },
  };
}

export async function exportReport(deps: ToolDeps, args: ExportReportArgs): Promise<CallToolResult> {
  const report = await runToolScan(deps, args);
  const now = deps.now ? deps.now() : new Date();
  const outputPath = resolveOutputPath(deps, args.output_path, report, now);

  let html: string;
  try {
    html = await renderReportHtml(report, { webRoot: deps.webRoot });
  } catch (error) {
    throw new Error(`Could not render the offline HTML report: ${errorMessage(error)}`);
  }

  try {
    await mkdir(dirname(outputPath), { recursive: true });
    await writeFile(outputPath, html, 'utf8');
  } catch (error) {
    throw new Error(`Could not write the report to ${outputPath}: ${errorMessage(error)}`);
  }

  const summary = summarizeReport(report);
  const bytes = Buffer.byteLength(html, 'utf8');
  const scoreLine = summary.scores.map((score) => `${score.category} ${score.score}/100 (${score.grade})`).join(', ');
  const text = [
    `Exported a self-contained offline HTML report to: ${outputPath}`,
    `Size: ${bytes} bytes`,
    'Offline file: no scripts, data: images only, strict CSP blocks all network requests, checklist frozen.',
    `Target: ${report.target.finalUrl} (HTTP ${report.target.httpStatus ?? 'n/a'})`,
    `Scores: ${scoreLine}`,
    `Findings: ${summary.issues.length} issue(s), ${summary.checks.counts.fail} failing check(s), ${summary.checks.counts.warn} warning check(s).`,
    ...(report.warnings.length > 0 ? [`Warnings: ${report.warnings.join(' ')}`] : []),
  ].join('\n');

  return {
    content: [{ type: 'text', text }],
    structuredContent: {
      path: outputPath,
      bytes,
      finalUrl: report.target.finalUrl,
      issues: summary.issues.length,
      scores: summary.scores.map((score) => ({ category: score.category, score: score.score, grade: score.grade })),
    },
  };
}
