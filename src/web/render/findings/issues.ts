// Issues & fixes: scored findings grouped by category, then unscored privacy/performance findings.

import type { Issue, IssueCategory, ScanReport } from '../../../shared/types.js';
import { attachCopyButton } from '../../clipboard.js';
import { h, type Child } from '../../dom.js';
import { badge, categoryBadge, categoryLabel, severityBadge } from '../common/badges.js';
import { section } from '../common/section.js';

const SCORED_CATEGORIES: IssueCategory[] = ['seo', 'social', 'icons', 'accessibility'];
const UNSCORED_CATEGORIES: IssueCategory[] = ['privacy', 'performance'];
const CATEGORY_ORDER: IssueCategory[] = [...SCORED_CATEGORIES, ...UNSCORED_CATEGORIES];

function issueCard(issue: Issue): HTMLElement {
  const card = h('article', {
    class: `issue-card severity-${issue.severity}`,
    attrs: { 'data-issue-id': issue.id, 'data-scored': issue.scored ? 'true' : 'false' },
  });
  card.appendChild(
    h(
      'header',
      { class: 'issue-head' },
      severityBadge(issue.severity),
      categoryBadge(issue.category),
      h('h4', { class: 'issue-title', text: issue.title }),
    ),
  );
  card.appendChild(h('p', { class: 'issue-explanation', text: issue.explanation }));
  if (issue.evidence) card.appendChild(h('pre', { class: 'issue-evidence', text: issue.evidence }));

  const copyButton = h('button', {
    class: 'btn btn-ghost btn-sm copy-btn',
    text: 'Copy fix',
    attrs: {
      type: 'button',
      'data-copy-fix': issue.id,
      'data-export-remove': '',
      'aria-label': `Copy suggested fix for: ${issue.title}`,
    },
  });
  attachCopyButton(copyButton, issue.fix);

  card.appendChild(
    h(
      'div',
      { class: 'issue-fix' },
      h('div', { class: 'issue-fix-head' }, h('span', { class: 'issue-fix-label', text: 'Suggested fix' }), copyButton),
      h('pre', { class: 'issue-fix-code', text: issue.fix }),
    ),
  );
  return card;
}

function issueGroup(category: IssueCategory, issues: Issue[], scored: boolean): HTMLElement {
  return h(
    'div',
    { class: 'issue-group', attrs: { 'data-issue-group': category } },
    h(
      'div',
      { class: 'group-head' },
      h('h3', { text: categoryLabel(category) }),
      badge(`${issues.length} issue${issues.length === 1 ? '' : 's'}`, scored ? 'warn' : 'neutral'),
      h('span', {
        class: 'group-note',
        text: scored ? 'Counts toward this category’s score' : 'Not included in scores — shown for information',
      }),
    ),
    h('div', { class: 'issue-list' }, ...issues.map(issueCard)),
  );
}

export function renderIssuesSection(report: ScanReport): HTMLElement {
  const content: Child[] = [];
  if (report.issues.length === 0) {
    content.push(
      h('p', {
        class: 'notice notice-good',
        text: 'No issues were found by the automatic checks. Use the manual checklist further down for things a local scan cannot verify.',
      }),
    );
  }
  for (const category of CATEGORY_ORDER) {
    const issues = report.issues.filter((issue) => issue.category === category);
    if (issues.length === 0) continue;
    content.push(issueGroup(category, issues, SCORED_CATEGORIES.includes(category)));
  }

  return section(
    'issues',
    '07',
    'Issues & fixes',
    'Every finding with its explanation and a fix you can copy. Scored issues deduct severity-weighted points from their category score in the overview; privacy and performance findings are unscored and listed for information.',
    content,
  );
}
