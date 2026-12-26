// Overview: scan identity, warnings, the four category scores and headline counts.

import type { ScanReport, ScoreBreakdown, ScoreCategory } from '../../../shared/types.js';
import { h } from '../../dom.js';
import { formatDuration } from '../../format.js';
import { badge, kindLabel, severityBadge, type BadgeTone } from '../common/badges.js';
import { imageBox } from '../common/provenance.js';
import { section } from '../common/section.js';

const SCORE_ORDER: ScoreCategory[] = ['seo', 'social', 'icons', 'accessibility'];

function scoreTone(score: number): BadgeTone {
  if (score >= 90) return 'good';
  if (score >= 70) return 'warn';
  return 'bad';
}

function scoreCard(breakdown: ScoreBreakdown): HTMLElement {
  const tone = scoreTone(breakdown.score);
  const card = h('article', { class: 'score-card', attrs: { 'data-score-category': breakdown.category } });
  card.appendChild(
    h(
      'div',
      { class: 'score-head' },
      h('span', { class: 'score-label', text: breakdown.label }),
      badge(`Grade ${breakdown.grade}`, tone),
    ),
  );
  card.appendChild(
    h(
      'div',
      { class: 'score-figure' },
      h('span', { class: 'score-number', text: String(breakdown.score) }),
      h('span', { class: 'score-out', text: '/ 100' }),
    ),
  );
  const bar = h('div', {
    class: 'score-bar',
    attrs: { role: 'img', 'aria-label': `${breakdown.label}: ${breakdown.score} out of 100, grade ${breakdown.grade}` },
  });
  const fill = h('span', { class: `score-fill tone-${tone}` });
  fill.style.width = `${Math.max(0, Math.min(100, breakdown.score))}%`;
  bar.appendChild(fill);
  card.appendChild(bar);

  const total = breakdown.deductions.reduce((sum, deduction) => sum + deduction.points, 0);
  if (breakdown.deductions.length === 0) {
    card.appendChild(h('p', { class: 'score-none', text: 'No scored issues in this category.' }));
  } else {
    const details = h('details', { class: 'score-deductions' });
    details.appendChild(
      h('summary', {
        text: `${breakdown.deductions.length} deduction${breakdown.deductions.length === 1 ? '' : 's'} · −${total} pts`,
      }),
    );
    const list = h('ul');
    for (const deduction of breakdown.deductions) {
      list.appendChild(
        h(
          'li',
          null,
          h('span', { class: 'deduction-points', text: `−${deduction.points}` }),
          severityBadge(deduction.severity),
          h('span', { text: deduction.title }),
        ),
      );
    }
    details.appendChild(list);
    card.appendChild(details);
  }
  return card;
}

function statusChip(report: ScanReport): HTMLElement {
  const status = report.target.httpStatus;
  const tone: BadgeTone = status === null ? 'neutral' : status >= 400 ? 'bad' : status >= 300 ? 'warn' : 'good';
  const cls = tone === 'neutral' ? 'chip' : `chip chip-${tone}`;
  return h('span', { class: cls, text: `HTTP ${status ?? 'n/a'}` });
}

function identity(report: ScanReport): HTMLElement {
  const target = report.target;
  const chips = h(
    'div',
    { class: 'chip-row' },
    statusChip(report),
    h('span', { class: 'chip chip-accent', text: kindLabel(target.kind) }),
    h('span', { class: 'chip', text: target.scheme.toUpperCase() }),
    h('span', { class: 'chip', text: `Scanned in ${formatDuration(report.durationMs)}` }),
    h('span', {
      class: `chip${target.thirdPartyAllowed ? ' chip-warn' : ''}`,
      text: target.thirdPartyAllowed ? 'Third-party requests allowed for this scan' : 'Third-party requests blocked',
    }),
  );
  if (target.tor) chips.appendChild(h('span', { class: 'chip chip-info', text: `Tor proxy ${target.tor.proxy ?? 'used'}` }));

  return h(
    'div',
    { class: 'identity' },
    imageBox(report.previews.browser.favicon, 'md', 'Site favicon'),
    h(
      'div',
      { class: 'identity-main' },
      h('h3', { class: 'identity-host', text: target.host, attrs: { id: 'report-title', tabindex: '-1' } }),
      h('code', { class: 'identity-url', text: target.finalUrl }),
      chips,
    ),
  );
}

function warningsNotice(report: ScanReport): HTMLElement | null {
  if (report.warnings.length === 0) return null;
  const notice = h('div', { class: 'notice notice-warn' });
  notice.appendChild(
    h('p', {
      class: 'notice-title',
      text: `${report.warnings.length} warning${report.warnings.length === 1 ? '' : 's'} from this scan`,
    }),
  );
  const list = h('ul');
  for (const warning of report.warnings) list.appendChild(h('li', { text: warning }));
  notice.appendChild(list);
  return notice;
}

function stat(value: number, label: string): HTMLElement {
  return h('span', { class: 'stat' }, h('strong', { text: String(value) }), h('span', { text: label }));
}

export function renderOverview(report: ScanReport): HTMLElement {
  const scored = report.issues.filter((issue) => issue.scored).length;
  const unscored = report.issues.filter((issue) => !issue.scored).length;
  const content: (HTMLElement | null)[] = [identity(report), warningsNotice(report)];

  const scores = h(
    'div',
    { class: 'overview-block' },
    h('h3', { text: 'Scores' }),
    h(
      'div',
      { class: 'score-grid' },
      ...SCORE_ORDER.map((category) => scoreCard(report.scores[category])),
    ),
    h('p', { class: 'score-disclaimer', text: report.scores.disclaimer }),
  );
  content.push(scores);

  content.push(
    h(
      'div',
      { class: 'stat-row' },
      stat(report.checks.length, 'automatic checks'),
      stat(scored, 'scored issues'),
      stat(unscored, 'unscored findings'),
      stat(report.screenshots.length, 'screenshots'),
    ),
  );

  return section(
    'overview',
    '01',
    'Overview',
    'What was scanned, anything unusual about the request, and the four headline scores. Scores are local checklists with severity-weighted deductions — never a prediction of search rankings.',
    content,
  );
}
