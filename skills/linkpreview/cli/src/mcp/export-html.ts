// Renders a ScanReport into the same self-contained offline HTML the web UI exports.
// The built web modules run inside a local headless Chromium page whose only origin is
// intercepted in-process: no port is opened and every other request is aborted.

import { readFile } from 'node:fs/promises';
import { dirname, extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser } from 'playwright';
import { errorMessage } from '../core/errors.js';
import type { ScanReport } from '../shared/types.js';

export interface ReportHtmlOptions {
  /** Directory containing the built web UI. Defaults to dist/web/web next to this module. */
  webRoot?: string;
}

const DEFAULT_WEB_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../web/web');
const INTERCEPTED_ORIGIN = 'http://linkpreview.local';
const SHELL_HTML = '<!doctype html><html><head><meta charset="utf-8"></head><body></body></html>';
const PAGE_TIMEOUT_MS = 20_000;
const LAUNCH_ARGS = ['--disable-background-networking', '--disable-component-update', '--no-first-run'];
const CONTENT_TYPES: Record<string, string> = {
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
};
const STYLESHEET_HREF = /<link\b[^>]*href="([^"]+\.css)"/g;

function webFilePath(webRoot: string, pathname: string): string | null {
  if (!pathname.startsWith('/')) return null;
  const candidate = resolve(webRoot, `.${pathname}`);
  const rootWithSep = webRoot.endsWith(sep) ? webRoot : `${webRoot}${sep}`;
  if (!candidate.startsWith(rootWithSep)) return null;
  if (!(extname(candidate).toLowerCase() in CONTENT_TYPES)) return null;
  return candidate;
}

async function readStylesheets(webRoot: string): Promise<string> {
  const indexPath = resolve(webRoot, 'index.html');
  let indexHtml: string;
  try {
    indexHtml = await readFile(indexPath, 'utf8');
  } catch (error) {
    throw new Error(`Built web UI not found at ${webRoot} (${errorMessage(error)}). Run "npm run build" first.`);
  }
  const hrefs = Array.from(indexHtml.matchAll(STYLESHEET_HREF), (match) => match[1]);
  if (hrefs.length === 0) throw new Error(`No stylesheets are linked from ${indexPath}.`);
  const parts: string[] = [];
  for (const href of hrefs) {
    if (!href.startsWith('/')) throw new Error(`Unexpected stylesheet path ${href} in ${indexPath}.`);
    const filePath = webFilePath(webRoot, href);
    if (!filePath) throw new Error(`Unexpected stylesheet path ${href} in ${indexPath}.`);
    parts.push(await readFile(filePath, 'utf8'));
  }
  return parts.join('\n\n');
}

/** Build the standalone offline HTML document for a scan report. */
export async function renderReportHtml(report: ScanReport, options: ReportHtmlOptions = {}): Promise<string> {
  const webRoot = resolve(options.webRoot ?? DEFAULT_WEB_ROOT);
  const css = await readStylesheets(webRoot);
  let browser: Browser | null = null;
  try {
    browser = await chromium.launch({ headless: true, args: LAUNCH_ARGS });
    const context = await browser.newContext({ serviceWorkers: 'block' });
    const page = await context.newPage();
    page.setDefaultTimeout(PAGE_TIMEOUT_MS);

    await context.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== INTERCEPTED_ORIGIN) {
        await route.abort();
        return;
      }
      if (url.pathname === '/') {
        await route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: SHELL_HTML });
        return;
      }
      const filePath = webFilePath(webRoot, url.pathname);
      if (!filePath) {
        await route.fulfill({ status: 404, body: '' });
        return;
      }
      try {
        const body = await readFile(filePath);
        await route.fulfill({ status: 200, contentType: CONTENT_TYPES[extname(filePath).toLowerCase()], body });
      } catch {
        await route.fulfill({ status: 404, body: '' });
      }
    });

    await page.goto(`${INTERCEPTED_ORIGIN}/`, { waitUntil: 'domcontentloaded' });

    const html: unknown = await page.evaluate(
      async (input: { report: ScanReport; css: string }) => {
        // Import paths are resolved by the intercepted origin, so keep them as runtime strings.
        const reportModulePath = '/render/report.js';
        const exportModulePath = '/export.js';
        const { renderReport } = await import(reportModulePath);
        const { buildExportHtml } = await import(exportModulePath);
        const reportElement = renderReport(input.report, { onExport: () => undefined });
        return buildExportHtml(input.report, reportElement, input.css);
      },
      { report, css },
    );

    if (typeof html !== 'string' || !html.startsWith('<!doctype html>')) {
      throw new Error('The web renderer did not return an HTML document.');
    }
    return html;
  } finally {
    if (browser) await browser.close();
  }
}
