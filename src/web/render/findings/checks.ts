// All automatic checks, grouped by area, each expandable to show its supporting details.

import type { CheckGroup, CheckItem, CheckStatus, ScanReport } from '../../../shared/types.js';
import { h, type Child } from '../../dom.js';
import { checkGroupLabel, checkStatusBadge } from '../common/badges.js';
import { section } from '../common/section.js';

const GROUP_ORDER: CheckGroup[] = ['seo', 'social', 'icons', 'accessibility', 'performance'];

const TALLY_LABEL: Record<CheckStatus, string> = {
  pass: 'pass',
  warn: 'warn',
  fail: 'fail',
  info: 'info',
};

const TALLY_ORDER: CheckStatus[] = ['pass', 'warn', 'fail', 'info'];

function tally(checks: CheckItem[]): string {
  const counts = new Map<CheckStatus, number>();
  for (const check of checks) counts.set(check.status, (counts.get(check.status) ?? 0) + 1);
  return TALLY_ORDER.filter((status) => (counts.get(status) ?? 0) > 0)
    .map((status) => `${counts.get(status)} ${TALLY_LABEL[status]}`)
    .join(' · ');
}

function checkHead(check: CheckItem): HTMLElement {
  return h(
    'span',
    null,
    checkStatusBadge(check.status),
    h('strong', { class: 'check-title', text: check.title }),
    h('span', { class: 'check-text', text: check.summary }),
  );
}

function checkItem(check: CheckItem): HTMLElement {
  const attrs = { 'data-check-id': check.id, 'data-check-status': check.status };
  if (check.details && check.details.length > 0) {
    const details = h('details', { class: `check-item is-${check.status}`, attrs });
    const summary = h('summary', { class: 'check-summary' }, checkHead(check));
    const list = h('ul', { class: 'check-details' });
    for (const detail of check.details) list.appendChild(h('li', { text: detail }));
    details.appendChild(summary);
    details.appendChild(h('div', { class: 'check-body' }, list));
    return details;
  }
  return h('div', { class: `check-item is-${check.status}`, attrs }, h('div', { class: 'check-summary' }, checkHead(check)));
}

export function renderChecksSection(report: ScanReport): HTMLElement {
  const content: Child[] = [];
  for (const group of GROUP_ORDER) {
    const checks = report.checks.filter((check) => check.group === group);
    if (checks.length === 0) continue;
    content.push(
      h(
        'div',
        { class: 'check-group', attrs: { 'data-check-group': group } },
        h(
          'div',
          { class: 'group-head' },
          h('h3', { text: checkGroupLabel(group) }),
          h('span', { class: 'check-tally', text: `${checks.length} checks · ${tally(checks)}` }),
        ),
        h('div', { class: 'check-list' }, ...checks.map(checkItem)),
      ),
    );
  }
  if (content.length === 0) {
    content.push(h('p', { class: 'empty-state', text: 'No automatic check results were recorded for this scan.' }));
  }
  return section(
    'checks',
    '08',
    'All automatic checks',
    'Every check the scan ran, grouped by area. Open a check marked with a triangle to see the evidence and measurements behind its result.',
    content,
  );
}
