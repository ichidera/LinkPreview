// Technical details: lab timings, target facts, network policy / blocked requests and scan limits.

import type { BlockedRequest, PerfSummary, ScanReport } from '../../../shared/types.js';
import { h, type Child } from '../../dom.js';
import { formatBytes, formatDateTime, formatDuration } from '../../format.js';
import { badge, kindLabel } from '../common/badges.js';
import { fact, factGrid } from '../common/facts.js';
import { section, subhead } from '../common/section.js';

function ms(value: number | null): string {
  return value === null ? 'n/a' : `${Math.round(value)} ms`;
}

function perfTable(perf: PerfSummary): HTMLElement {
  const rows: { label: string; value: string }[] = [
    { label: 'Time to first byte (TTFB)', value: ms(perf.ttfbMs) },
    { label: 'First Contentful Paint (FCP)', value: ms(perf.fcpMs) },
    { label: 'Largest Contentful Paint (LCP)', value: ms(perf.lcpMs) },
    { label: 'DOMContentLoaded', value: ms(perf.domContentLoadedMs) },
    { label: 'Load event', value: ms(perf.loadMs) },
    { label: 'Cumulative Layout Shift (CLS)', value: perf.cls === null ? 'n/a' : perf.cls.toFixed(3) },
    { label: 'Longest long task', value: ms(perf.longTaskMs) },
    { label: 'Bytes transferred in this run', value: perf.transferBytes === null ? 'n/a' : formatBytes(perf.transferBytes) },
    { label: 'Resource requests recorded', value: String(perf.resourceCount) },
    { label: 'Fonts loaded', value: String(perf.fontsLoaded) },
  ];
  const body = h('tbody');
  for (const row of rows) {
    body.appendChild(h('tr', null, h('td', { text: row.label }), h('td', { class: 'num', text: row.value })));
  }
  return h(
    'div',
    { class: 'table-wrap' },
    h(
      'table',
      { class: 'data-table' },
      h('thead', null, h('tr', null, h('th', { text: 'Lab metric' }), h('th', { text: 'Value — this machine only' }))),
      body,
    ),
  );
}

function blockedTable(blocked: BlockedRequest[]): HTMLElement {
  const body = h('tbody');
  for (const entry of blocked) {
    body.appendChild(
      h(
        'tr',
        null,
        h('td', { text: entry.host }),
        h('td', { text: entry.resourceTypes.join(', ') }),
        h('td', { class: 'num', text: String(entry.count) }),
        h('td', { text: entry.source === 'page' ? 'Page request' : 'Direct fetch' }),
        h('td', null, h('code', { text: entry.url })),
      ),
    );
  }
  return h(
    'div',
    { class: 'table-wrap' },
    h(
      'table',
      { class: 'data-table' },
      h(
        'thead',
        null,
        h(
          'tr',
          null,
          h('th', { text: 'Host' }),
          h('th', { text: 'Resource types' }),
          h('th', { text: 'Requests' }),
          h('th', { text: 'Source' }),
          h('th', { text: 'URL' }),
        ),
      ),
      body,
    ),
  );
}

function candidateList(report: ScanReport): HTMLElement {
  const list = h('ul', { class: 'fact-list' });
  for (const attempt of report.target.candidatesTried) {
    list.appendChild(
      h(
        'li',
        null,
        badge(attempt.ok ? 'loaded' : 'failed', attempt.ok ? 'good' : 'bad'),
        h('code', { text: attempt.url }),
        ...(attempt.error ? [h('span', { class: 'subhead-note', text: attempt.error })] : []),
      ),
    );
  }
  return list;
}

function targetFacts(report: ScanReport): HTMLElement {
  const target = report.target;
  const items: Child[] = [
    fact('Input', h('code', { text: target.input })),
    fact('Final URL', h('code', { text: target.finalUrl })),
    fact('Origin', h('code', { text: target.origin })),
    fact('Host', target.host),
    fact('Target kind', kindLabel(target.kind)),
    fact('Scheme', target.scheme.toUpperCase()),
    fact('HTTP status', target.httpStatus === null ? 'n/a' : String(target.httpStatus)),
    fact('Scan started', formatDateTime(report.startedAt)),
    fact('Scan duration', formatDuration(report.durationMs)),
    fact('Scan ID', h('code', { text: report.scanId })),
    fact('Headless browser', `Chromium ${target.browserVersion}`),
    fact(
      'Third-party requests',
      target.thirdPartyAllowed ? 'Allowed for this scan' : 'Blocked by default (page origin only)',
    ),
    fact('Tor proxy', target.tor ? `Used — ${target.tor.proxy ?? 'local SOCKS proxy'}` : 'Not used'),
    fact('URL candidates tried', candidateList(report), { wide: true }),
  ];
  if (target.selfSignedWarning) items.push(fact('TLS certificate warning', target.selfSignedWarning, { wide: true }));
  return factGrid(...items);
}

function networkNotes(report: ScanReport): Child[] {
  const network = report.network;
  const content: Child[] = [];
  if (network.thirdPartyAllowed) {
    content.push(
      h('p', {
        class: 'notice notice-info',
        text: 'Third-party requests were allowed for this scan. Requests the browser still could not complete are not counted as blocked by the policy.',
      }),
    );
  } else {
    content.push(
      h('p', {
        class: 'subhead-note',
        text: 'By default only the page’s own origin may be requested. Every other request is refused and recorded below so you can see what the page tried to load.',
      }),
    );
  }

  if (network.allowedThirdPartyOrigins.length > 0) {
    const chips = h('div', { class: 'chip-row' });
    for (const origin of network.allowedThirdPartyOrigins) chips.appendChild(h('span', { class: 'chip chip-info', text: origin }));
    content.push(h('div', { class: 'network-origins' }, h('p', { class: 'mock-card-sub', text: 'Third-party origins contacted with permission:' }), chips));
  }

  if (network.blocked.length === 0) {
    content.push(
      h('p', {
        class: 'empty-state',
        text: `No requests were blocked by the network policy (${network.totalBlocked} total blocked).`,
      }),
    );
  } else {
    content.push(
      h('p', {
        class: 'subhead-note',
        text: `${network.totalBlocked} request${network.totalBlocked === 1 ? '' : 's'} across ${network.blocked.length} URL${network.blocked.length === 1 ? '' : 's'} were blocked by the network policy.`,
      }),
    );
    content.push(blockedTable(network.blocked));
  }
  return content;
}

export function renderTechnicalSection(report: ScanReport): HTMLElement {
  const perfNote = h('div', { class: 'notice notice-info' });
  perfNote.appendChild(h('p', { class: 'notice-title', text: 'Lab figures from this machine — not field data' }));
  perfNote.appendChild(h('p', { text: report.performance.note }));

  const limits = h('ul', { class: 'limits-list' });
  for (const limit of report.limits) limits.appendChild(h('li', { text: limit }));

  return section(
    'technical',
    '10',
    'Technical details',
    'Lab timings, target resolution, network policy and the limits of what a local scan can measure.',
    subhead('Loading & lab timings'),
    perfNote,
    h('div', { class: 'technical-table' }, perfTable(report.performance)),
    subhead('Target & scan'),
    targetFacts(report),
    subhead('Network policy & blocked requests'),
    networkNotes(report),
    subhead('What this scan does not cover'),
    limits,
  );
}
