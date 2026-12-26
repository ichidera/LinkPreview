// Exports the rendered report as one self-contained offline HTML file:
// inline CSS, data: images only, no scripts, no external references, controls stripped/disabled.
// The exported document also carries a strict CSP meta so it can never fetch anything.

import type { ScanReport } from '../shared/types.js';
import { formatDateTime } from './format.js';

const EXPORT_CSP = "default-src 'none'; img-src data:; style-src 'unsafe-inline'";
const EXPORT_BRAND = 'LinkPreview — offline report';
const EXPORT_FOOTNOTE =
  'This report was produced locally by LinkPreview. Preview mockups are simulations, scores are heuristics, and lab timings describe one local headless-browser run only.';
const STYLE_END_TAG = /<\/style/i;

async function collectStyles(): Promise<string> {
  const links = Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"][href]'));
  if (links.length === 0) throw new Error('No stylesheets are linked, so the export would be unstyled.');
  const parts: string[] = [];
  for (const link of links) {
    const href = link.getAttribute('href');
    if (!href) continue;
    const response = await fetch(href, { cache: 'no-store' });
    if (!response.ok) throw new Error(`Could not read stylesheet ${href} (HTTP ${response.status}).`);
    parts.push(await response.text());
  }
  return parts.join('\n\n');
}

/** Deep-clone the report, strip interactive-only controls and freeze checkbox state. */
export function cloneReportForExport(reportElement: HTMLElement): HTMLElement {
  const liveInputs = Array.from(reportElement.querySelectorAll('input'));
  const clone = reportElement.cloneNode(true) as HTMLElement;
  for (const removable of Array.from(clone.querySelectorAll('[data-export-remove]'))) removable.remove();

  const clonedInputs = Array.from(clone.querySelectorAll('input'));
  liveInputs.forEach((live, index) => {
    const copied = clonedInputs[index];
    if (!(live instanceof HTMLInputElement) || !(copied instanceof HTMLInputElement)) return;
    copied.checked = live.checked;
    copied.toggleAttribute('checked', live.checked);
    copied.disabled = true;
    copied.removeAttribute('data-copy-fix');
  });

  // Any control left after stripping buttons must not be interactive in the static file.
  for (const control of Array.from(clone.querySelectorAll('button, select, textarea'))) {
    control.setAttribute('disabled', '');
  }
  return clone;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Build the complete standalone HTML string for a report.
 * Built as text rather than DOM nodes: a detached document inherits this page's CSP,
 * so inserting an inline <style> into it would be blocked. The exported document only
 * becomes a live document once saved to disk and opened, where its own CSP applies.
 */
export function buildExportHtml(report: ScanReport, reportElement: HTMLElement, css: string, now = new Date()): string {
  if (STYLE_END_TAG.test(css)) throw new Error('A stylesheet contains a closing style tag and cannot be inlined.');
  const title = `LinkPreview report — ${report.target.host}`;
  const summary = `Scanned ${report.target.finalUrl} · ${formatDateTime(report.startedAt)} · scan ${report.scanId} · exported ${formatDateTime(now.toISOString())} · static file, no scripts, no network requests`;
  const clone = cloneReportForExport(reportElement);

  return [
    '<!doctype html>',
    '<html lang="en">',
    '<head>',
    '  <meta charset="utf-8">',
    '  <meta name="viewport" content="width=device-width, initial-scale=1">',
    '  <meta name="referrer" content="no-referrer">',
    `  <meta http-equiv="Content-Security-Policy" content="${escapeHtml(EXPORT_CSP)}">`,
    `  <title>${escapeHtml(title)}</title>`,
    `  <style>${css}</style>`,
    '</head>',
    '<body>',
    '<header class="export-banner"><div class="export-banner-inner">',
    `<div class="export-brand">${escapeHtml(EXPORT_BRAND)}</div>`,
    `<p class="export-meta">${escapeHtml(summary)}</p>`,
    '</div></header>',
    '<main class="export-main">',
    clone.outerHTML,
    '</main>',
    `<p class="export-footnote">${escapeHtml(EXPORT_FOOTNOTE)}</p>`,
    '</body>',
    '</html>',
    '',
  ].join('\n');
}

function safeFilenamePart(value: string): string {
  const cleaned = value
    .toLowerCase()
    .replace(/[^a-z0-9.-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return cleaned || 'report';
}

function fileTimestamp(date: Date): string {
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`;
}

export function exportFilename(report: ScanReport, now = new Date()): string {
  return `linkpreview-${safeFilenamePart(report.target.host)}-${fileTimestamp(now)}.html`;
}

function downloadHtml(html: string, filename: string): void {
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  link.className = 'clipboard-proxy';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export interface ExportResult {
  filename: string;
  bytes: number;
}

/** Build the standalone HTML and trigger a browser download. */
export async function exportReport(report: ScanReport, reportElement: HTMLElement): Promise<ExportResult> {
  const css = await collectStyles();
  const now = new Date();
  const html = buildExportHtml(report, reportElement, css, now);
  const filename = exportFilename(report, now);
  downloadHtml(html, filename);
  return { filename, bytes: new Blob([html]).size };
}
