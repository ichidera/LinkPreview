// Composes the full scan report: sticky section nav, export action and every section in order.

import type { ScanReport } from '../../shared/types.js';
import { h } from '../dom.js';
import { renderChecklistSection } from './findings/checklist.js';
import { renderChecksSection } from './findings/checks.js';
import { renderIssuesSection } from './findings/issues.js';
import { renderOverview } from './findings/overview.js';
import { renderTechnicalSection } from './findings/technical.js';
import { renderBrowserSection } from './previews/browser.js';
import { renderIconsSection } from './previews/icons.js';
import { renderScreenshotsSection } from './previews/screenshots.js';
import { renderSearchSection } from './previews/search.js';
import { renderSocialSection } from './previews/social.js';

export interface ReportActions {
  onExport: (button: HTMLButtonElement) => void;
}

const NAV_ITEMS: { id: string; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'browser', label: 'Browser' },
  { id: 'icons', label: 'Icons & PWA' },
  { id: 'search', label: 'Search' },
  { id: 'social', label: 'Social' },
  { id: 'screenshots', label: 'Screenshots' },
  { id: 'issues', label: 'Issues' },
  { id: 'checks', label: 'Checks' },
  { id: 'checklist', label: 'Checklist' },
  { id: 'technical', label: 'Technical' },
];

function reportNav(report: ScanReport, actions: ReportActions): HTMLElement {
  const links = h('div', { class: 'report-nav-links' });
  for (const item of NAV_ITEMS) {
    links.appendChild(h('a', { text: item.label, attrs: { href: `#${item.id}` } }));
  }
  const exportButton = h('button', {
    class: 'btn btn-secondary btn-sm',
    text: 'Export offline HTML',
    attrs: {
      type: 'button',
      id: 'export-report',
      'data-export-remove': '',
      'aria-label': `Export an offline HTML report for ${report.target.host}`,
    },
  });
  exportButton.addEventListener('click', () => actions.onExport(exportButton));
  return h(
    'nav',
    { class: 'report-nav', attrs: { 'aria-label': 'Report sections' } },
    links,
    exportButton,
  );
}

export function renderReport(report: ScanReport, actions: ReportActions): HTMLElement {
  return h(
    'div',
    { class: 'report' },
    reportNav(report, actions),
    renderOverview(report),
    renderBrowserSection(report),
    renderIconsSection(report),
    renderSearchSection(report),
    renderSocialSection(report),
    renderScreenshotsSection(report),
    renderIssuesSection(report),
    renderChecksSection(report),
    renderChecklistSection(report),
    renderTechnicalSection(report),
  );
}
