// Deterministic ScanReport for tests that exercise the server or UI without launching Chromium.
// Every value is synthetic; image payloads are real tiny PNG data URLs so the UI renders them.

import { LIMITS_NOTE } from '../../src/core/constants.js';
import type { ScanInput } from '../../src/core/scan.js';
import { scoreIssues } from '../../src/core/scoring.js';
import type {
  BrowserPreview,
  CheckItem,
  ImageField,
  Issue,
  ManualChecklistGroup,
  PreviewField,
  ScanReport,
  Screenshot,
  SearchResultPreview,
  SocialPlatform,
  SocialPreview,
} from '../../src/shared/types.js';
import { makePng } from './png.js';

export const STUB_HOST = 'stub.example';
export const STUB_INPUT_URL = `https://${STUB_HOST}/`;
export const STUB_SCAN_ID = 'stub-scan-0001';
export const STUB_TITLE = 'Stub Example — deterministic report';
export const STUB_DESCRIPTION =
  'A deterministic stub report served without touching the network so UI behaviour can be tested quickly.';

export const STUB_ISSUE_ID = 'a11y-button-name';
export const STUB_UNSCORED_ISSUE_ID = 'privacy-local-external-images';
export const STUB_FIX_TEXT =
  'Give the icon-only button an accessible name: <button type="button" aria-label="Close dialog"><svg aria-hidden="true">…</svg></button>';
export const STUB_PRIVACY_FIX_TEXT = 'Self-host the image or tick “Allow third-party requests” before scanning again.';
export const STUB_EVIDENCE = '<button class="icon-only" type="button"><svg viewBox="0 0 16 16"></svg></button>';

export const STUB_CHECKLIST_ITEM =
  'Search for the exact title in Google and Bing and compare the live snippet with the simulated ones.';
export const STUB_SECOND_CHECKLIST_ITEM =
  'Add the site to a real iOS and Android home screen and confirm the icon, name and splash screen.';

export const STUB_LIMIT = 'Automatic checks are heuristics from one headless Chromium session on this machine.';
export const STUB_PERF_NOTE = 'Lab timings from a single headless Chromium run on this machine — not field data from real visitors.';
export const STUB_WARNING = 'Stub report: third-party requests were blocked by default.';

const STUB_PNG = makePng(8, 8, [15, 118, 110]);
export const STUB_PNG_BYTES = STUB_PNG.byteLength;
export const STUB_PNG_DATA_URL = `data:image/png;base64,${STUB_PNG.toString('base64')}`;

const STUB_STARTED_AT = '2026-01-02T03:04:05.000Z';
const STUB_DURATION_MS = 1234;

function field(
  key: string,
  label: string,
  value: string,
  source: string,
  extra: Partial<PreviewField> = {},
): PreviewField {
  return {
    key,
    label,
    value,
    source,
    fallbackUsed: false,
    generated: false,
    attempts: [{ source, found: true }],
    ...extra,
  };
}

function image(key: string, label: string, extra: Partial<ImageField> = {}): ImageField {
  const url = `https://${STUB_HOST}/${key}.png`;
  const source = '<link rel="icon">';
  return {
    key,
    label,
    url,
    dataUrl: STUB_PNG_DATA_URL,
    status: 'ok',
    width: 64,
    height: 64,
    bytes: STUB_PNG_BYTES,
    contentType: 'image/png',
    source,
    fallbackUsed: false,
    attempts: [{ source, url, found: true }],
    placeholderLetter: 'S',
    ...extra,
  };
}

function searchResult(): SearchResultPreview {
  return {
    title: field('title', 'Title', STUB_TITLE, '<title>'),
    description: field('description', 'Description', STUB_DESCRIPTION, '<meta name="description">'),
    siteName: field('siteName', 'Site name', 'Stub Example', '<meta property="og:site_name">', {
      fallbackUsed: true,
      attempts: [
        { source: '<meta property="og:site_name">', found: true },
        { source: '<title>', found: true },
      ],
    }),
    url: field('url', 'Display URL', STUB_INPUT_URL, 'Final URL'),
    favicon: image('favicon', 'Search favicon', { source: '<link rel="icon">' }),
    breadcrumb: `${STUB_HOST} › stub`,
    noindex: false,
  };
}

const SOCIAL_PLATFORMS: { platform: SocialPlatform; name: string }[] = [
  { platform: 'whatsapp', name: 'WhatsApp' },
  { platform: 'facebook', name: 'Facebook' },
  { platform: 'linkedin', name: 'LinkedIn' },
  { platform: 'x', name: 'X' },
  { platform: 'telegram', name: 'Telegram' },
  { platform: 'discord', name: 'Discord' },
  { platform: 'slack', name: 'Slack' },
  { platform: 'pinterest', name: 'Pinterest' },
];

function socialCard(platform: SocialPlatform, name: string): SocialPreview {
  const fields: PreviewField[] = [
    field('title', 'Title', STUB_TITLE, '<meta property="og:title">'),
    field('description', 'Description', STUB_DESCRIPTION, '<meta property="og:description">'),
    field('domain', 'Domain', STUB_HOST, 'Final URL host'),
  ];
  if (platform === 'x') {
    fields.unshift(field('card', 'Card type', 'summary_large_image', '<meta name="twitter:card">'));
  }
  if (platform === 'telegram' || platform === 'discord' || platform === 'slack') {
    fields.push(field('siteName', 'Site name', 'Stub Example', '<meta property="og:site_name">'));
  }
  return {
    platform,
    name,
    fields,
    image: image('social', 'Share image', {
      width: 1200,
      height: 630,
      bytes: 48_210,
      source: '<meta property="og:image">',
      attempts: [{ source: '<meta property="og:image">', url: `https://${STUB_HOST}/social.png`, found: true }],
    }),
  };
}

const SHOT_DEVICES: { device: Screenshot['device']; width: number; height: number; label: string }[] = [
  { device: 'desktop', width: 1440, height: 900, label: 'Desktop 1440×900' },
  { device: 'tablet', width: 820, height: 1180, label: 'Tablet 820×1180' },
  { device: 'phone', width: 390, height: 844, label: 'Phone 390×844' },
];

function screenshots(): Screenshot[] {
  const shots: Screenshot[] = [];
  for (const { device, width, height, label } of SHOT_DEVICES) {
    for (const colorScheme of ['light', 'dark'] as const) {
      const dataUrl = STUB_PNG_DATA_URL;
      shots.push({
        id: `${device}-${colorScheme}`,
        label: `${label} — ${colorScheme}`,
        device,
        width,
        height,
        colorScheme,
        dataUrl,
        bytes: STUB_PNG_BYTES,
      });
    }
  }
  return shots;
}

const CHECKS: CheckItem[] = [
  {
    id: 'seo-title-length',
    group: 'seo',
    title: 'Title length',
    status: 'pass',
    summary: 'Title is 34 characters (recommended 15–60).',
    details: [`Title: ${STUB_TITLE}`],
  },
  {
    id: 'seo-description-length',
    group: 'seo',
    title: 'Meta description length',
    status: 'pass',
    summary: 'Description is 104 characters (recommended 70–160).',
  },
  {
    id: 'social-og-complete',
    group: 'social',
    title: 'Open Graph basics',
    status: 'pass',
    summary: 'og:title, og:description and og:image are all present.',
  },
  {
    id: 'icons-favicon',
    group: 'icons',
    title: 'Favicon declared',
    status: 'warn',
    summary: 'A favicon is linked but no 180px Apple touch icon was found.',
    details: ['<link rel="icon" href="/favicon.png" sizes="64x64">'],
  },
  {
    id: 'a11y-button-names',
    group: 'accessibility',
    title: 'Button accessible names',
    status: 'fail',
    summary: '1 button has no accessible name.',
    details: [STUB_EVIDENCE],
  },
];

const ISSUES: Issue[] = [
  {
    id: STUB_ISSUE_ID,
    category: 'accessibility',
    severity: 'serious',
    title: 'Icon-only button has no accessible name',
    explanation:
      'Screen readers announce only “button” because the button contains an icon and no text alternative.',
    fix: STUB_FIX_TEXT,
    evidence: STUB_EVIDENCE,
    scored: true,
  },
  {
    id: STUB_UNSCORED_ISSUE_ID,
    category: 'privacy',
    severity: 'minor',
    title: 'Images point at another origin',
    explanation:
      'A page image is loaded from a different origin. Local pages should keep images on their own origin so previews work offline and do not leak visits.',
    fix: STUB_PRIVACY_FIX_TEXT,
    scored: false,
  },
];

const MANUAL_CHECKLIST: ManualChecklistGroup[] = [
  {
    title: 'Search appearance',
    items: [
      STUB_CHECKLIST_ITEM,
      'Check the canonical URL in Search Console or Bing Webmaster Tools once the page is indexed.',
    ],
  },
  {
    title: 'Devices and sharing',
    items: [STUB_SECOND_CHECKLIST_ITEM, 'Paste the link into a real chat app to confirm the live card.'],
  },
];

function browserPreview(): BrowserPreview {
  const themeSource = '<meta name="theme-color">';
  return {
    tabTitle: field('tabTitle', 'Tab title', STUB_TITLE, '<title>'),
    bookmarkTitle: field('bookmarkTitle', 'Bookmark title', STUB_TITLE, '<title>'),
    favicon: image('favicon', 'Favicon'),
    pinnedTitle: field('pinnedTitle', 'Pinned tab label', 'Stub Example', '<title>', {
      note: 'Shortened locally for the pinned tab strip.',
    }),
    addressBar: {
      url: field('url', 'Address bar URL', STUB_INPUT_URL, 'Scanned URL'),
      secure: true,
      lockLabel: 'Secure HTTPS connection (simulated for the scanned URL)',
    },
    themeColor: {
      light: {
        color: field('themeColorLight', 'Theme colour (light)', '#0f766e', themeSource),
        cssColor: '#0f766e',
      },
      dark: {
        color: field('themeColorDark', 'Theme colour (dark)', '#042f2e', `${themeSource} (prefers-color-scheme: dark)`),
        cssColor: '#042f2e',
      },
    },
  };
}

function previews(social: SocialPreview[]): ScanReport['previews'] {
  const manifestIcon = image('android', 'Android home screen icon', {
    width: 192,
    height: 192,
    source: 'manifest.icons[0] (192x192)',
  });
  const favicon = image('favicon', 'Favicon', { width: 64, height: 64 });
  const appleTouch = image('appleTouch', 'iOS home screen icon', {
    width: 180,
    height: 180,
    source: '<link rel="apple-touch-icon">',
    fallbackUsed: true,
    attempts: [
      { source: '<link rel="apple-touch-icon">', url: `https://${STUB_HOST}/apple-touch-icon.png`, found: false },
      { source: '<link rel="icon">', url: `https://${STUB_HOST}/favicon.png`, found: true },
    ],
  });
  const splashIcon = image('splashIcon', 'PWA splash icon', {
    width: 512,
    height: 512,
    source: 'manifest.icons[1] (512x512)',
  });
  return {
    browser: browserPreview(),
    icons: {
      favicon,
      appleTouch,
      android: manifestIcon,
      splashIcon,
      manifest: {
        linked: true,
        sourceLabel: '<link rel="manifest">',
        url: `https://${STUB_HOST}/manifest.webmanifest`,
        status: 'ok',
        name: 'Stub Example',
        shortName: 'Stub',
        startUrl: '/',
        display: 'standalone',
        themeColor: '#0f766e',
        backgroundColor: '#ffffff',
        icons: [
          {
            src: '/icon-192.png',
            absUrl: `https://${STUB_HOST}/icon-192.png`,
            sizes: '192x192',
            purpose: 'any',
            type: 'image/png',
            label: 'manifest.icons[0]',
            sizesList: [{ w: 192, h: 192 }],
          },
          {
            src: '/icon-512.png',
            absUrl: `https://${STUB_HOST}/icon-512.png`,
            sizes: '512x512',
            purpose: 'any',
            type: 'image/png',
            label: 'manifest.icons[1]',
            sizesList: [{ w: 512, h: 512 }],
          },
        ],
        hasMaskable: false,
        has192: true,
        has512: true,
      },
      pwa: {
        install: {
          name: field('name', 'App name', 'Stub Example', 'manifest.name'),
          icon: manifestIcon,
          themeColor: field('themeColor', 'Theme colour', '#0f766e', 'manifest.theme_color'),
          background: field('background', 'Background colour', '#ffffff', 'manifest.background_color'),
          display: field('display', 'Display mode', 'standalone', 'manifest.display'),
        },
        splash: {
          name: field('name', 'Splash app name', 'Stub Example', 'manifest.name'),
          background: field('background', 'Splash background', '#ffffff', 'manifest.background_color'),
          icon: splashIcon,
        },
        installable: true,
        installNotes: [
          'Stub manifest supplies a name, start_url, display mode and 192px + 512px icons.',
          'Real installation prompts also depend on browser engagement heuristics.',
        ],
      },
    },
    search: {
      results: { google: searchResult(), bing: searchResult() },
    },
    social,
  };
}

/** Build a complete, internally consistent stub report. Input defaults to https://stub.example/. */
export function makeStubReport(input: Partial<ScanInput> = {}): ScanReport {
  const rawUrl = input.url ?? STUB_INPUT_URL;
  const allowThirdParty = input.allowThirdParty === true;
  const parsed = new URL(rawUrl, STUB_INPUT_URL);
  const host = parsed.host || STUB_HOST;
  const origin = `${parsed.protocol}//${host}`;
  const finalUrl = parsed.href;
  const social = SOCIAL_PLATFORMS.map(({ platform, name }) => socialCard(platform, name));

  return {
    version: 1,
    scanId: STUB_SCAN_ID,
    startedAt: STUB_STARTED_AT,
    durationMs: STUB_DURATION_MS,
    target: {
      input: rawUrl,
      finalUrl,
      origin,
      host,
      kind: host.startsWith('127.0.0.1') || host.startsWith('localhost') ? 'local' : 'public',
      scheme: parsed.protocol === 'http:' ? 'http' : 'https',
      httpStatus: 200,
      candidatesTried: [{ url: finalUrl, ok: true }],
      selfSignedWarning: null,
      tor: null,
      thirdPartyAllowed: allowThirdParty,
      browserVersion: 'stub-1.0',
    },
    previews: previews(social),
    screenshots: screenshots(),
    checks: CHECKS.map((check) => ({
      ...check,
      ...(check.details ? { details: [...check.details] } : {}),
    })),
    issues: ISSUES.map((issue) => ({ ...issue })),
    scores: scoreIssues(ISSUES),
    manualChecklist: MANUAL_CHECKLIST.map((group) => ({ title: group.title, items: [...group.items] })),
    network: {
      thirdPartyAllowed: allowThirdParty,
      blocked: allowThirdParty
        ? []
        : [
            {
              url: 'https://cdn.example.test/stub.png',
              host: 'cdn.example.test',
              resourceTypes: ['image'],
              count: 1,
              source: 'page',
            },
          ],
      totalBlocked: allowThirdParty ? 0 : 1,
      allowedThirdPartyOrigins: [],
    },
    performance: {
      ttfbMs: 12,
      fcpMs: 45,
      lcpMs: 80,
      domContentLoadedMs: 60,
      loadMs: 95,
      cls: 0.001,
      longTaskMs: null,
      transferBytes: 18_432,
      resourceCount: 5,
      fontsLoaded: 0,
      note: STUB_PERF_NOTE,
    },
    warnings: allowThirdParty ? [] : [STUB_WARNING],
    limits: [...LIMITS_NOTE],
  };
}
