// Browser entry point: wires the scan form, session info, report rendering, export and lightbox.

import type { ScanReport, SessionInfo } from '../shared/types.js';
import { ApiError, fetchSession, requestScan } from './api.js';
import { clear, h } from './dom.js';
import { exportReport } from './export.js';
import { formatDuration } from './format.js';
import { renderReport } from './render/report.js';

function requireElement<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`LinkPreview UI is missing #${id}`);
  return el as T;
}

const form = requireElement<HTMLFormElement>('scan-form');
const urlInput = requireElement<HTMLInputElement>('url-input');
const allowThirdParty = requireElement<HTMLInputElement>('allow-third-party');
const scanButton = requireElement<HTMLButtonElement>('scan-button');
const statusLine = requireElement<HTMLDivElement>('scan-status');
const errorBox = requireElement<HTMLDivElement>('scan-error');
const reportRoot = requireElement<HTMLDivElement>('report-root');
const torStatus = requireElement<HTMLParagraphElement>('tor-status');
const torStatusText = requireElement<HTMLSpanElement>('tor-status-text');
const scanLimits = requireElement<HTMLSpanElement>('scan-limits');
const lightbox = requireElement<HTMLDialogElement>('lightbox');

const EXPORT_FEEDBACK_MS = 2200;

let currentReport: ScanReport | null = null;
let currentReportElement: HTMLElement | null = null;
let scanning = false;

function setStatus(text: string): void {
  statusLine.textContent = text;
}

function showError(title: string, message: string): void {
  clear(errorBox);
  errorBox.appendChild(h('p', { class: 'scan-error-title', text: title }));
  errorBox.appendChild(h('p', { text: message }));
  errorBox.hidden = false;
}

function hideError(): void {
  errorBox.hidden = true;
  clear(errorBox);
}

function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function applySession(session: SessionInfo): void {
  torStatus.classList.remove('is-unknown', 'is-available', 'is-unavailable');
  torStatus.classList.add(session.tor.available ? 'is-available' : 'is-unavailable');
  torStatusText.textContent = session.tor.message;
  scanLimits.textContent = `Up to ${session.limits.maxUrlLength} characters and ${Math.round(session.limits.scanTimeoutMs / 1000)} seconds per scan.`;
}

async function loadSession(): Promise<void> {
  try {
    applySession(await fetchSession());
  } catch (error) {
    torStatus.classList.remove('is-unknown');
    torStatus.classList.add('is-unavailable');
    torStatusText.textContent =
      error instanceof ApiError
        ? `Could not read session info: ${error.message}`
        : 'Could not read session info from the local server.';
  }
}

async function handleExport(button: HTMLButtonElement): Promise<void> {
  const report = currentReport;
  const element = currentReportElement;
  if (!report || !element) return;
  const idle = button.textContent ?? 'Export offline HTML';
  button.disabled = true;
  button.textContent = 'Preparing export…';
  try {
    await exportReport(report, element);
    button.textContent = 'Export downloaded ✓';
  } catch (error) {
    button.textContent = 'Export failed';
    showError('Export failed', error instanceof Error ? error.message : String(error));
  } finally {
    window.setTimeout(() => {
      if (!button.isConnected) return;
      button.disabled = false;
      button.textContent = idle;
    }, EXPORT_FEEDBACK_MS);
  }
}

function showReport(report: ScanReport, element: HTMLElement): void {
  clear(reportRoot);
  reportRoot.appendChild(element);
  const title = element.querySelector<HTMLElement>('#report-title');
  if (title) title.focus({ preventScroll: true });
  element.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
}

async function startScan(url: string): Promise<void> {
  if (scanning) return;
  scanning = true;
  hideError();
  setStatus(`Scanning ${url} locally in headless Chromium… this can take several seconds.`);
  scanButton.disabled = true;
  scanButton.textContent = 'Scanning…';
  form.setAttribute('aria-busy', 'true');
  try {
    const report = await requestScan({ url, allowThirdParty: allowThirdParty.checked });
    const element = renderReport(report, {
      onExport: (button) => {
        void handleExport(button);
      },
    });
    currentReport = report;
    currentReportElement = element;
    showReport(report, element);
    setStatus(`Scan complete in ${formatDuration(report.durationMs)}. Report updated below.`);
  } catch (error) {
    if (error instanceof ApiError) {
      showError(`Scan failed · ${error.code}`, error.message);
    } else {
      showError('Scan failed', error instanceof Error ? error.message : 'An unexpected error occurred.');
    }
    setStatus('');
  } finally {
    scanning = false;
    scanButton.disabled = false;
    scanButton.textContent = 'Scan page';
    form.removeAttribute('aria-busy');
  }
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  if (scanning) return;
  const url = urlInput.value.trim();
  if (!url) {
    showError('Enter an address to scan', 'Type a public domain, a local address such as localhost:3000, or a .onion address.');
    urlInput.focus();
    return;
  }
  void startScan(url);
});

lightbox.addEventListener('click', (event) => {
  if (event.target === lightbox) lightbox.close();
});

const initialUrl = new URLSearchParams(window.location.search).get('url');
if (initialUrl && !urlInput.value) urlInput.value = initialUrl;

void loadSession();
