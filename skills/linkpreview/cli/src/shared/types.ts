// Shared contracts between the local server and the browser UI.
// Nothing here executes; both sides import these types only.

export type Severity = 'critical' | 'serious' | 'moderate' | 'minor' | 'info';

export type IssueCategory =
  | 'seo'
  | 'social'
  | 'icons'
  | 'accessibility'
  | 'performance'
  | 'privacy';

export type ScoreCategory = 'seo' | 'social' | 'icons' | 'accessibility';

export type CheckGroup = 'seo' | 'social' | 'icons' | 'accessibility' | 'performance';

export type CheckStatus = 'pass' | 'warn' | 'fail' | 'info';

export type TargetKind = 'local' | 'public' | 'onion';

export interface Attempt {
  source: string;
  found: boolean;
  note?: string;
}

/** A text preview value with provenance: which tag supplied it and what was tried first. */
export interface PreviewField {
  key: string;
  label: string;
  value: string | null;
  source: string | null;
  fallbackUsed: boolean;
  /** True when the value was generated locally (hostname, default colour) rather than read from the page. */
  generated: boolean;
  attempts: Attempt[];
  note?: string;
}

export interface ImageAttempt {
  source: string;
  url?: string;
  found: boolean;
  note?: string;
}

export type ImageStatus = 'ok' | 'blocked' | 'missing' | 'error' | 'unsupported' | 'placeholder';

/** A resolved image (icon or share image) including embedded bytes when available. */
export interface ImageField {
  key: string;
  label: string;
  url: string | null;
  dataUrl: string | null;
  status: ImageStatus;
  width: number | null;
  height: number | null;
  bytes: number | null;
  contentType: string | null;
  source: string | null;
  fallbackUsed: boolean;
  attempts: ImageAttempt[];
  placeholderLetter: string;
  note?: string;
}

export interface ThemeColorPreview {
  color: PreviewField;
  /** A colour value that passed client-side validation, ready for a swatch. */
  cssColor: string | null;
}

export interface BrowserPreview {
  tabTitle: PreviewField;
  bookmarkTitle: PreviewField;
  favicon: ImageField;
  pinnedTitle: PreviewField;
  addressBar: {
    url: PreviewField;
    secure: boolean;
    lockLabel: string;
  };
  themeColor: {
    light: ThemeColorPreview;
    dark: ThemeColorPreview;
  };
}

export interface ManifestIconSummary {
  src: string;
  absUrl: string;
  sizes: string;
  purpose: string;
  type: string;
  label: string;
  sizesList: { w: number; h: number }[];
}

export interface ManifestSummary {
  linked: boolean;
  sourceLabel: string | null;
  url: string | null;
  status: 'ok' | 'missing' | 'blocked' | 'invalid' | 'error';
  error?: string;
  name: string | null;
  shortName: string | null;
  startUrl: string | null;
  display: string | null;
  themeColor: string | null;
  backgroundColor: string | null;
  icons: ManifestIconSummary[];
  hasMaskable: boolean;
  has192: boolean;
  has512: boolean;
}

export interface PwaPreview {
  install: {
    name: PreviewField;
    icon: ImageField;
    themeColor: PreviewField;
    background: PreviewField;
    display: PreviewField;
  };
  splash: {
    name: PreviewField;
    background: PreviewField;
    icon: ImageField;
  };
  installable: boolean;
  installNotes: string[];
}

export interface IconsPreview {
  favicon: ImageField;
  appleTouch: ImageField;
  android: ImageField;
  splashIcon: ImageField;
  manifest: ManifestSummary;
  pwa: PwaPreview;
}

export interface SearchPreview {
  results: {
    google: SearchResultPreview;
    bing: SearchResultPreview;
  };
}

export interface SearchResultPreview {
  title: PreviewField;
  description: PreviewField;
  siteName: PreviewField;
  url: PreviewField;
  favicon: ImageField;
  breadcrumb: string;
  noindex: boolean;
}

export type SocialPlatform =
  | 'whatsapp'
  | 'facebook'
  | 'linkedin'
  | 'x'
  | 'telegram'
  | 'discord'
  | 'slack'
  | 'pinterest';

export interface SocialPreview {
  platform: SocialPlatform;
  name: string;
  fields: PreviewField[];
  image: ImageField;
}

export interface Previews {
  browser: BrowserPreview;
  icons: IconsPreview;
  search: SearchPreview;
  social: SocialPreview[];
}

export interface Screenshot {
  id: string;
  label: string;
  device: 'phone' | 'tablet' | 'desktop';
  width: number;
  height: number;
  colorScheme: 'light' | 'dark';
  dataUrl: string;
  bytes: number;
  note?: string;
}

export interface CheckItem {
  id: string;
  group: CheckGroup;
  title: string;
  status: CheckStatus;
  summary: string;
  details?: string[];
}

export interface Issue {
  id: string;
  category: IssueCategory;
  severity: Severity;
  title: string;
  explanation: string;
  fix: string;
  evidence?: string;
  /** Scores only include scored issues from the four scored categories. */
  scored: boolean;
}

export interface ScoreDeduction {
  issueId: string;
  title: string;
  severity: Severity;
  points: number;
}

export interface ScoreBreakdown {
  category: ScoreCategory;
  label: string;
  score: number;
  grade: string;
  deductions: ScoreDeduction[];
}

export interface ScoreSummary {
  seo: ScoreBreakdown;
  social: ScoreBreakdown;
  icons: ScoreBreakdown;
  accessibility: ScoreBreakdown;
  disclaimer: string;
}

export interface ManualChecklistGroup {
  title: string;
  items: string[];
}

export interface BlockedRequest {
  url: string;
  host: string;
  resourceTypes: string[];
  count: number;
  source: 'page' | 'direct';
}

export interface RawTag {
  label: string;
  value: string;
}

export interface PerfSummary {
  ttfbMs: number | null;
  fcpMs: number | null;
  lcpMs: number | null;
  domContentLoadedMs: number | null;
  loadMs: number | null;
  cls: number | null;
  longTaskMs: number | null;
  transferBytes: number | null;
  resourceCount: number;
  fontsLoaded: number;
  note: string;
}

export interface TargetInfo {
  input: string;
  finalUrl: string;
  origin: string;
  host: string;
  kind: TargetKind;
  scheme: 'http' | 'https';
  httpStatus: number | null;
  candidatesTried: { url: string; ok: boolean; error?: string }[];
  selfSignedWarning: string | null;
  tor: { used: boolean; proxy: string | null } | null;
  thirdPartyAllowed: boolean;
  browserVersion: string;
}

export interface NetworkSummary {
  thirdPartyAllowed: boolean;
  blocked: BlockedRequest[];
  totalBlocked: number;
  allowedThirdPartyOrigins: string[];
}

export interface ScanReport {
  version: 1;
  scanId: string;
  startedAt: string;
  durationMs: number;
  target: TargetInfo;
  previews: Previews;
  screenshots: Screenshot[];
  checks: CheckItem[];
  issues: Issue[];
  scores: ScoreSummary;
  manualChecklist: ManualChecklistGroup[];
  network: NetworkSummary;
  performance: PerfSummary;
  warnings: string[];
  limits: string[];
}

export interface ScanErrorPayload {
  code: string;
  message: string;
  details?: unknown;
}

export interface SessionInfo {
  tor: {
    available: boolean;
    proxy: string | null;
    checked: string[];
    message: string;
  };
  limits: {
    maxUrlLength: number;
    scanTimeoutMs: number;
    thirdPartyDefault: 'blocked';
  };
}
