import type { ScoreCategory, Severity } from '../shared/types.js';

export const MAX_URL_LENGTH = 2048;

export const VIEWPORTS = {
  desktop: { width: 1440, height: 900 },
  tablet: { width: 820, height: 1180 },
  phone: { width: 390, height: 844 },
} as const;

export const NAV_TIMEOUT_MS = 15_000;
export const SETTLE_TIMEOUT_MS = 6_000;
export const NETWORK_IDLE_MS = 600;
export const SETTLE_PAUSE_MS = 200;
export const SCAN_TIMEOUT_MS = 90_000;
export const ASSET_TIMEOUT_MS = 8_000;
export const SCREENSHOT_TIMEOUT_MS = 15_000;
export const MAX_SCREENSHOTS_BYTES = 4 * 1024 * 1024;
export const MAX_LINK_CHECKS = 8;
export const MAX_BLOCKED_ENTRIES = 80;

export const ASSET_LIMITS = {
  icon: 1_500_000,
  socialImage: 8_000_000,
  manifest: 512_000,
  robots: 256_000,
  sitemap: 3_000_000,
  feed: 1_500_000,
  document: 3_000_000,
} as const;

export const TITLE_RECOMMENDED = { min: 15, max: 60 } as const;
export const DESCRIPTION_RECOMMENDED = { min: 70, max: 160 } as const;
export const SOCIAL_IMAGE_RECOMMENDED = { width: 1200, height: 630 } as const;
export const SOCIAL_IMAGE_MINIMUM = { width: 300, height: 200 } as const;
export const PERF_LIMITS = {
  imageOversizedRatio: 3,
  imageOversizedMinNaturalPx: 600,
  imageHeavyBytes: 500 * 1024,
  imageLazyMinRenderedPx: 80,
  pageWeightWarnBytes: 3_000_000,
  clsWarn: 0.1,
  longTaskWarnMs: 200,
} as const;

export const SEVERITY_POINTS: Record<Severity, number> = {
  critical: 25,
  serious: 15,
  moderate: 8,
  minor: 3,
  info: 0,
};

export const SCORE_LABELS: Record<ScoreCategory, string> = {
  seo: 'SEO foundations',
  social: 'Social sharing',
  icons: 'Icons & PWA',
  accessibility: 'Accessibility',
};

export const SCORE_DISCLAIMER =
  'Scores are a local checklist heuristic (100 minus severity-weighted deductions), not a prediction of search rankings or real-world results.';

export const BINDS = '127.0.0.1';
export const DEFAULT_PORT = 4173;

export const LIMITS_NOTE = [
  'Automatic checks are heuristics from one headless Chromium session on this machine.',
  'Service workers, WebRTC/WebTransport, WebSockets and Web/Shared Workers are disabled during scans so pages cannot open unproxied network paths; features that depend on them are not exercised.',
  'Cross-origin frames and third-party resources are blocked by default, so pages that rely on them may look different from a normal browser until you allow third parties for a scan.',
  'Self-signed or invalid HTTPS certificates are accepted only for local addresses, and a warning is shown when the certificate is not trusted. Other targets must present a valid certificate.',
  'Search, browser, and social previews are local simulations, not screenshots or live results from those platforms.',
  'The scanner is fully local: there are no external APIs, CDNs, remote fonts or telemetry in the tool itself.',
];
