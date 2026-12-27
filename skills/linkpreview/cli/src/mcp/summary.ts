// Condenses a full ScanReport into an image-free summary that is cheap to return over MCP.
// Screenshot pixels and embedded icon/social data URLs are replaced by metadata only.

import type {
  CheckGroup,
  CheckStatus,
  ImageField,
  ImageStatus,
  IssueCategory,
  PerfSummary,
  PreviewField,
  ScanReport,
  ScoreCategory,
  Severity,
  TargetKind,
} from '../shared/types.js';

export interface SummaryField {
  value: string | null;
  source: string | null;
  fallbackUsed: boolean;
}

export interface SummaryImage {
  url: string | null;
  source: string | null;
  status: ImageStatus;
  width: number | null;
  height: number | null;
  bytes: number | null;
  fallbackUsed: boolean;
}

export interface SummaryIcon extends SummaryImage {
  key: string;
  label: string;
}

export interface SummaryDeduction {
  title: string;
  severity: Severity;
  points: number;
}

export interface SummaryScore {
  category: ScoreCategory;
  label: string;
  score: number;
  grade: string;
  deductions: SummaryDeduction[];
}

export interface SummaryIssue {
  id: string;
  category: IssueCategory;
  severity: Severity;
  scored: boolean;
  title: string;
  explanation: string;
  fix: string;
  evidence: string | null;
}

export interface SummaryCheck {
  id: string;
  group: CheckGroup;
  status: 'warn' | 'fail';
  title: string;
  summary: string;
  details: string[];
}

export interface SummaryScreenshot {
  id: string;
  label: string;
  device: 'phone' | 'tablet' | 'desktop';
  colorScheme: 'light' | 'dark';
  width: number;
  height: number;
  bytes: number;
}

export interface SummaryBlockedHost {
  host: string;
  requests: number;
}

export interface ScanSummary {
  scanId: string;
  input: string;
  finalUrl: string;
  host: string;
  kind: TargetKind;
  scheme: 'http' | 'https';
  httpStatus: number | null;
  durationMs: number;
  thirdPartyAllowed: boolean;
  warnings: string[];
  scores: SummaryScore[];
  scoreDisclaimer: string;
  issues: SummaryIssue[];
  checks: {
    total: number;
    counts: Record<CheckStatus, number>;
    notPassing: SummaryCheck[];
  };
  previews: {
    tabTitle: SummaryField;
    searchTitle: SummaryField;
    searchDescription: SummaryField;
    siteName: SummaryField;
    shareImage: SummaryImage | null;
    icons: SummaryIcon[];
    pwaInstallable: boolean;
  };
  screenshots: SummaryScreenshot[];
  network: {
    thirdPartyAllowed: boolean;
    totalBlocked: number;
    blockedHosts: SummaryBlockedHost[];
    allowedThirdPartyOrigins: string[];
  };
  performance: PerfSummary;
  manualChecklist: { title: string; items: number }[];
  limits: string[];
}

const SCORE_ORDER: ScoreCategory[] = ['seo', 'social', 'icons', 'accessibility'];

function fieldRef(field: PreviewField): SummaryField {
  return { value: field.value, source: field.source, fallbackUsed: field.fallbackUsed };
}

function imageRef(image: ImageField): SummaryImage {
  return {
    url: image.url,
    source: image.source,
    status: image.status,
    width: image.width,
    height: image.height,
    bytes: image.bytes,
    fallbackUsed: image.fallbackUsed,
  };
}

export function summarizeReport(report: ScanReport): ScanSummary {
  const counts: Record<CheckStatus, number> = { pass: 0, warn: 0, fail: 0, info: 0 };
  for (const check of report.checks) counts[check.status] += 1;

  const notPassing: SummaryCheck[] = [];
  for (const check of report.checks) {
    if (check.status !== 'warn' && check.status !== 'fail') continue;
    notPassing.push({
      id: check.id,
      group: check.group,
      status: check.status,
      title: check.title,
      summary: check.summary,
      details: [...(check.details ?? [])],
    });
  }

  const blockedByHost = new Map<string, number>();
  for (const blocked of report.network.blocked) {
    blockedByHost.set(blocked.host, (blockedByHost.get(blocked.host) ?? 0) + blocked.count);
  }

  const { icons } = report.previews;
  const iconRefs: SummaryIcon[] = [
    { key: 'favicon', label: 'Favicon', ...imageRef(icons.favicon) },
    { key: 'appleTouch', label: 'iOS home screen icon', ...imageRef(icons.appleTouch) },
    { key: 'android', label: 'Android home screen icon', ...imageRef(icons.android) },
    { key: 'splashIcon', label: 'PWA splash icon', ...imageRef(icons.splashIcon) },
  ];

  const shareCard = report.previews.social.find((card) => card.platform === 'x') ?? report.previews.social[0];
  const google = report.previews.search.results.google;

  return {
    scanId: report.scanId,
    input: report.target.input,
    finalUrl: report.target.finalUrl,
    host: report.target.host,
    kind: report.target.kind,
    scheme: report.target.scheme,
    httpStatus: report.target.httpStatus,
    durationMs: report.durationMs,
    thirdPartyAllowed: report.target.thirdPartyAllowed,
    warnings: [...report.warnings],
    scores: SCORE_ORDER.map((category) => {
      const breakdown = report.scores[category];
      return {
        category,
        label: breakdown.label,
        score: breakdown.score,
        grade: breakdown.grade,
        deductions: breakdown.deductions.map((deduction) => ({
          title: deduction.title,
          severity: deduction.severity,
          points: deduction.points,
        })),
      };
    }),
    scoreDisclaimer: report.scores.disclaimer,
    issues: report.issues.map((issue) => ({
      id: issue.id,
      category: issue.category,
      severity: issue.severity,
      scored: issue.scored,
      title: issue.title,
      explanation: issue.explanation,
      fix: issue.fix,
      evidence: issue.evidence ?? null,
    })),
    checks: { total: report.checks.length, counts, notPassing },
    previews: {
      tabTitle: fieldRef(report.previews.browser.tabTitle),
      searchTitle: fieldRef(google.title),
      searchDescription: fieldRef(google.description),
      siteName: fieldRef(google.siteName),
      shareImage: shareCard ? imageRef(shareCard.image) : null,
      icons: iconRefs,
      pwaInstallable: icons.pwa.installable,
    },
    screenshots: report.screenshots.map((shot) => ({
      id: shot.id,
      label: shot.label,
      device: shot.device,
      colorScheme: shot.colorScheme,
      width: shot.width,
      height: shot.height,
      bytes: shot.bytes,
    })),
    network: {
      thirdPartyAllowed: report.network.thirdPartyAllowed,
      totalBlocked: report.network.totalBlocked,
      blockedHosts: Array.from(blockedByHost, ([host, requests]) => ({ host, requests })),
      allowedThirdPartyOrigins: [...report.network.allowedThirdPartyOrigins],
    },
    performance: { ...report.performance },
    manualChecklist: report.manualChecklist.map((group) => ({ title: group.title, items: group.items.length })),
    limits: [...report.limits],
  };
}
