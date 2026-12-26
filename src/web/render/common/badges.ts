// Small labelled coloured pills shared by previews, issues and checks.

import type {
  CheckGroup,
  CheckStatus,
  ImageStatus,
  IssueCategory,
  Severity,
  TargetKind,
} from '../../../shared/types.js';
import { h } from '../../dom.js';

export type BadgeTone = 'neutral' | 'good' | 'warn' | 'bad' | 'info' | 'accent';

export function badge(text: string, tone: BadgeTone = 'neutral', title?: string): HTMLSpanElement {
  return h('span', { class: `badge badge-${tone}`, text, ...(title ? { title } : {}) });
}

const SEVERITY_LABEL: Record<Severity, string> = {
  critical: 'Critical',
  serious: 'Serious',
  moderate: 'Moderate',
  minor: 'Minor',
  info: 'Info',
};

const SEVERITY_TONE: Record<Severity, BadgeTone> = {
  critical: 'bad',
  serious: 'bad',
  moderate: 'warn',
  minor: 'info',
  info: 'neutral',
};

export function severityBadge(severity: Severity): HTMLSpanElement {
  return badge(SEVERITY_LABEL[severity], SEVERITY_TONE[severity]);
}

const CHECK_STATUS_LABEL: Record<CheckStatus, string> = {
  pass: 'Pass',
  warn: 'Warning',
  fail: 'Fail',
  info: 'Info',
};

const CHECK_STATUS_TONE: Record<CheckStatus, BadgeTone> = {
  pass: 'good',
  warn: 'warn',
  fail: 'bad',
  info: 'info',
};

export function checkStatusBadge(status: CheckStatus): HTMLSpanElement {
  return badge(CHECK_STATUS_LABEL[status], CHECK_STATUS_TONE[status]);
}

const CATEGORY_LABEL: Record<IssueCategory, string> = {
  seo: 'SEO',
  social: 'Social sharing',
  icons: 'Icons & PWA',
  accessibility: 'Accessibility',
  performance: 'Performance',
  privacy: 'Privacy & offline',
};

export function categoryLabel(category: IssueCategory): string {
  return CATEGORY_LABEL[category];
}

export function categoryBadge(category: IssueCategory): HTMLSpanElement {
  return badge(CATEGORY_LABEL[category], 'neutral');
}

const CHECK_GROUP_LABEL: Record<CheckGroup, string> = {
  seo: 'SEO',
  social: 'Social sharing',
  icons: 'Icons & PWA',
  accessibility: 'Accessibility',
  performance: 'Performance',
};

export function checkGroupLabel(group: CheckGroup): string {
  return CHECK_GROUP_LABEL[group];
}

const IMAGE_STATUS_LABEL: Record<ImageStatus, string> = {
  ok: 'Loaded',
  blocked: 'Blocked',
  missing: 'Not found',
  error: 'Failed',
  unsupported: 'Unsupported format',
  placeholder: 'No image tag',
};

const IMAGE_STATUS_TONE: Record<ImageStatus, BadgeTone> = {
  ok: 'good',
  blocked: 'warn',
  missing: 'warn',
  error: 'bad',
  unsupported: 'warn',
  placeholder: 'neutral',
};

export function imageStatusLabel(status: ImageStatus): string {
  return IMAGE_STATUS_LABEL[status];
}

export function imageStatusTone(status: ImageStatus): BadgeTone {
  return IMAGE_STATUS_TONE[status];
}

const KIND_LABEL: Record<TargetKind, string> = {
  local: 'Local / private address',
  public: 'Public website',
  onion: '.onion service (Tor)',
};

export function kindLabel(kind: TargetKind): string {
  return KIND_LABEL[kind];
}
