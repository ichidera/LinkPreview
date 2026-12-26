// Pure builder for the browser-only preview playground on the GitHub Pages site.
// It turns values typed into the form into a synthetic ScanReport so the real preview
// renderers can draw browser, search, social and icon/PWA mockups. No DOM or network access.

import type {
  Attempt,
  BrowserPreview,
  IconsPreview,
  ImageField,
  ManifestSummary,
  PreviewField,
  Previews,
  PwaPreview,
  ScanReport,
  ScoreCategory,
  ScoreSummary,
  SearchResultPreview,
  SocialPlatform,
  SocialPreview,
  TargetKind,
  ThemeColorPreview,
} from '../shared/types.js';
import { SAMPLE_ICON_IMAGE, SAMPLE_SHARE_IMAGE, type SampleImage } from './sample-assets.js';

export interface PlaygroundImage {
  dataUrl: string;
  width: number | null;
  height: number | null;
  bytes: number | null;
  contentType: string | null;
  kind: 'sample' | 'upload';
}

export interface PlaygroundInput {
  url: string;
  title: string;
  description: string;
  siteName: string;
  themeColor: string;
  themeColorDark: string;
  backgroundColor: string;
  /** Null means the built-in sample image is used. */
  shareImage: PlaygroundImage | null;
  /** Null means the built-in sample icon is used. */
  icon: PlaygroundImage | null;
}

export interface ParsedPlaygroundUrl {
  url: URL;
  invalid: boolean;
}

export const DEFAULT_PLAYGROUND_URL = 'https://example.com/blog/hello-world';
export const DEFAULT_PLAYGROUND_INPUT: PlaygroundInput = {
  url: DEFAULT_PLAYGROUND_URL,
  title: 'LinkPreview — see how any link looks before you share it',
  description:
    'Local-only previews and checks for browser tabs, search results, social cards, icons and PWAs. Nothing leaves your machine.',
  siteName: 'LinkPreview',
  themeColor: '#2c56d6',
  themeColorDark: '#0f172a',
  backgroundColor: '#ffffff',
  shareImage: null,
  icon: null,
};

const TEXT_MAX_LENGTH = 600;
const BREADCRUMB_MAX_LENGTH = 140;
const MAX_BREADCRUMB_SEGMENTS = 3;
const WIDE_IMAGE_RATIO = 1.2;
const INSTALL_ICON_MIN_SMALL = 192;
const INSTALL_ICON_MIN_LARGE = 512;
const DISPLAY_MODE = 'standalone';
const X_CARD_SUMMARY = 'summary';
const X_CARD_LARGE = 'summary_large_image';
const HEX_COLOR = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
const SCHEME_WITH_SLASHES = /^([a-zA-Z][a-zA-Z0-9+.-]*):\/\//;
const ANY_SCHEME = /^([a-zA-Z][a-zA-Z0-9+.-]*):/;
const HOST_PORT = /^[^/?#\s]+:\d+(?:[/?#]|$)/;

const SOURCE = {
  title: 'your title input',
  description: 'your description input',
  siteName: 'your site name input',
  url: 'entered page URL',
  themeLight: 'your theme colour (light) input',
  themeDark: 'your theme colour (dark) input',
  background: 'your PWA background input',
  manifestDisplay: 'demo manifest.display (assumed)',
  cardType: 'image aspect ratio (demo)',
  hostFallback: 'hostname (generated fallback)',
  addressFallback: 'page address (generated fallback)',
  defaultWhite: 'default #ffffff (generated fallback)',
} as const;

const IMAGE_KIND_LABEL = {
  share: 'share image',
  icon: 'icon',
} as const;

const SOCIAL_CARDS: { platform: SocialPlatform; name: string; siteName: boolean }[] = [
  { platform: 'whatsapp', name: 'WhatsApp', siteName: false },
  { platform: 'facebook', name: 'Facebook', siteName: false },
  { platform: 'linkedin', name: 'LinkedIn', siteName: false },
  { platform: 'x', name: 'X', siteName: false },
  { platform: 'telegram', name: 'Telegram', siteName: true },
  { platform: 'discord', name: 'Discord', siteName: true },
  { platform: 'slack', name: 'Slack', siteName: true },
  { platform: 'pinterest', name: 'Pinterest', siteName: false },
];

const SCORE_LABELS: Record<ScoreCategory, string> = {
  seo: 'SEO foundations',
  social: 'Social sharing',
  icons: 'Icons & PWA',
  accessibility: 'Accessibility',
};

/** Accept an http(s) URL or a scheme-less host by trying https://, mirroring the local app. */
export function parsePlaygroundUrl(raw: string): ParsedPlaygroundUrl {
  const trimmed = raw.trim();
  const fallback = new URL(DEFAULT_PLAYGROUND_URL);
  if (!trimmed) return { url: fallback, invalid: false };
  if (/\s/.test(trimmed)) return { url: fallback, invalid: true };

  const schemeWithSlashes = SCHEME_WITH_SLASHES.exec(trimmed);
  if (schemeWithSlashes) {
    const scheme = schemeWithSlashes[1]!.toLowerCase();
    if (scheme !== 'http' && scheme !== 'https') return { url: fallback, invalid: true };
  } else {
    // "localhost:3000" looks like a scheme but is a host with a port; "mailto:" is not.
    const schemeOnly = ANY_SCHEME.exec(trimmed);
    if (schemeOnly && !HOST_PORT.test(trimmed)) return { url: fallback, invalid: true };
  }

  let parsed: URL;
  try {
    parsed = new URL(schemeWithSlashes ? trimmed : `https://${trimmed.replace(/^\/+/, '')}`);
  } catch {
    return { url: fallback, invalid: true };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return { url: fallback, invalid: true };
  if (!parsed.hostname || parsed.username || parsed.password) return { url: fallback, invalid: true };
  return { url: parsed, invalid: false };
}

/** Normalise a 3- or 6-digit hex colour to lowercase #rrggbb, or null when it is not hex. */
export function normalizeHexColor(raw: string): string | null {
  const match = HEX_COLOR.exec(raw.trim());
  if (!match) return null;
  const hex = match[1]!;
  const full = hex.length === 3 ? hex.split('').map((part) => part + part).join('') : hex;
  return `#${full.toLowerCase()}`;
}

function sampleToImage(sample: SampleImage): PlaygroundImage {
  return { ...sample, kind: 'sample' };
}

function normalizeText(value: string): string {
  const text = value.replace(/\s+/g, ' ').trim();
  if (!text) return '';
  return text.length > TEXT_MAX_LENGTH ? `${text.slice(0, TEXT_MAX_LENGTH - 1)}…` : text;
}

interface TextCandidate {
  source: string;
  value: string;
  generated?: boolean;
}

/** Resolve one field from ordered candidates, recording every attempt like the real scanner. */
function resolveField(key: string, label: string, candidates: TextCandidate[]): PreviewField {
  const attempts: Attempt[] = [];
  for (let index = 0; index < candidates.length; index += 1) {
    const candidate = candidates[index]!;
    const value = normalizeText(candidate.value);
    if (value) {
      const generated = candidate.generated === true;
      attempts.push({ source: candidate.source, found: true, ...(generated ? { note: 'generated fallback' } : {}) });
      return {
        key,
        label,
        value,
        source: candidate.source,
        fallbackUsed: index > 0 || generated,
        generated,
        attempts,
      };
    }
    attempts.push({ source: candidate.source, found: false });
  }
  return { key, label, value: null, source: null, fallbackUsed: false, generated: false, attempts };
}

function plainField(key: string, label: string, value: string, source: string): PreviewField {
  return {
    key,
    label,
    value,
    source,
    fallbackUsed: false,
    generated: false,
    attempts: [{ source, found: true }],
  };
}

interface ColorCandidate {
  source: string;
  raw: string;
}

/** A colour field where a missing or invalid value stays unset. */
function optionalColorField(key: string, label: string, candidate: ColorCandidate): PreviewField {
  const color = normalizeHexColor(candidate.raw);
  if (color) return plainField(key, label, color, candidate.source);
  return {
    key,
    label,
    value: null,
    source: null,
    fallbackUsed: false,
    generated: false,
    attempts: [{ source: candidate.source, found: false }],
  };
}

/** A colour field that ends in a generated default, as the PWA preview does. */
function defaultedColorField(
  key: string,
  label: string,
  candidates: ColorCandidate[],
  defaultColor: string,
  defaultSource: string,
): PreviewField {
  const attempts: Attempt[] = [];
  for (let index = 0; index < candidates.length; index += 1) {
    const candidate = candidates[index]!;
    const color = normalizeHexColor(candidate.raw);
    if (color) {
      attempts.push({ source: candidate.source, found: true });
      return {
        key,
        label,
        value: color,
        source: candidate.source,
        fallbackUsed: index > 0,
        generated: false,
        attempts,
      };
    }
    attempts.push({ source: candidate.source, found: false });
  }
  attempts.push({ source: defaultSource, found: true, note: 'generated fallback' });
  return {
    key,
    label,
    value: defaultColor,
    source: defaultSource,
    fallbackUsed: true,
    generated: true,
    attempts,
  };
}

function themeColorPreview(field: PreviewField): ThemeColorPreview {
  return { color: field, cssColor: field.value };
}

function imageField(image: PlaygroundImage, key: string, label: string, kind: (typeof IMAGE_KIND_LABEL)[keyof typeof IMAGE_KIND_LABEL]): ImageField {
  const isSample = image.kind === 'sample';
  const source = isSample ? `built-in sample ${kind}` : `your uploaded ${kind}`;
  const size = image.width && image.height ? `${image.width}×${image.height}px` : null;
  return {
    key,
    label,
    url: null,
    dataUrl: image.dataUrl,
    status: 'ok',
    width: image.width,
    height: image.height,
    bytes: image.bytes,
    contentType: image.contentType,
    source,
    fallbackUsed: false,
    attempts: [{ source, found: true }],
    placeholderLetter: 'L',
    note: isSample
      ? 'Generated in your browser; no file or network request is involved.'
      : `Read from your file in this tab${size ? ` (${size})` : ''}; it never leaves your browser.`,
  };
}

function breadcrumbFor(url: URL): string {
  const parts = url.pathname.split('/').filter(Boolean);
  const segments = parts.slice(0, MAX_BREADCRUMB_SEGMENTS).map((segment) => {
    try {
      return decodeURIComponent(segment);
    } catch {
      return segment;
    }
  });
  const more = parts.length > MAX_BREADCRUMB_SEGMENTS ? ' › …' : '';
  const suffix = segments.length > 0 ? ` › ${segments.join(' › ')}${more}` : '';
  return `${url.host}${suffix}`.slice(0, BREADCRUMB_MAX_LENGTH);
}

function targetKindFor(hostname: string): TargetKind {
  const host = hostname.toLowerCase();
  if (host.endsWith('.onion')) return 'onion';
  if (host === 'localhost' || host.endsWith('.localhost') || host === '[::1]' || host === '::1') return 'local';
  if (/^(?:127(?:\.\d{1,3}){3}|10(?:\.\d{1,3}){3}|192\.168(?:\.\d{1,3}){2})$/.test(host)) return 'local';
  const private172 = /^172\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(host);
  if (private172) {
    const second = Number(private172[1]);
    if (second >= 16 && second <= 31) return 'local';
  }
  return 'public';
}

function emptyScores(): ScoreSummary {
  const category = (key: ScoreCategory): ScoreSummary[ScoreCategory] => ({
    category: key,
    label: SCORE_LABELS[key],
    score: 0,
    grade: '—',
    deductions: [],
  });
  return {
    seo: category('seo'),
    social: category('social'),
    icons: category('icons'),
    accessibility: category('accessibility'),
    disclaimer: 'Static playground preview — no scan was run and no score was calculated.',
  };
}

function buildBrowserPreview(input: PlaygroundInput, url: URL, favicon: ImageField): BrowserPreview {
  const finalUrl = url.href;
  const host = url.host;
  const pageAddress = `${url.host}${url.pathname === '/' ? '' : url.pathname}${url.search}`;
  const addressText = url.protocol === 'https:' ? finalUrl.replace(/^https:\/\//, '') : finalUrl;
  const secure = url.protocol === 'https:';
  const loopback = /^(localhost|127(?:\.\d{1,3}){3}|\[?::1\]?)$/i.test(url.hostname);
  const lockLabel = secure ? 'Secure HTTPS connection' : loopback ? 'Local HTTP — not encrypted' : 'Not secure — HTTP';

  return {
    tabTitle: resolveField('tabTitle', 'Tab title', [
      { source: SOURCE.title, value: input.title },
      { source: SOURCE.addressFallback, value: pageAddress, generated: true },
    ]),
    bookmarkTitle: resolveField('bookmarkTitle', 'Bookmark title', [
      { source: SOURCE.title, value: input.title },
      { source: SOURCE.hostFallback, value: host, generated: true },
    ]),
    favicon,
    pinnedTitle: resolveField('pinnedTitle', 'Pinned tab title', [
      { source: SOURCE.title, value: input.title },
      { source: SOURCE.hostFallback, value: host, generated: true },
    ]),
    addressBar: {
      url: plainField('url', 'Address bar URL', addressText, SOURCE.url),
      secure,
      lockLabel,
    },
    themeColor: {
      light: themeColorPreview(optionalColorField('themeColorLight', 'Theme colour (light)', { source: SOURCE.themeLight, raw: input.themeColor })),
      dark: themeColorPreview(optionalColorField('themeColorDark', 'Theme colour (dark)', { source: SOURCE.themeDark, raw: input.themeColorDark })),
    },
  };
}

function buildSearchResult(input: PlaygroundInput, url: URL, favicon: ImageField): SearchResultPreview {
  const host = url.host;
  return {
    title: resolveField('title', 'Title', [
      { source: SOURCE.title, value: input.title },
      { source: SOURCE.hostFallback, value: host, generated: true },
    ]),
    description: resolveField('description', 'Description', [{ source: SOURCE.description, value: input.description }]),
    siteName: resolveField('siteName', 'Site name', [
      { source: SOURCE.siteName, value: input.siteName },
      { source: SOURCE.hostFallback, value: host, generated: true },
    ]),
    url: plainField('url', 'URL', url.href, SOURCE.url),
    favicon,
    breadcrumb: breadcrumbFor(url),
    noindex: false,
  };
}

function buildSocialCard(
  input: PlaygroundInput,
  url: URL,
  platform: SocialPlatform,
  name: string,
  includeSiteName: boolean,
  shareImage: ImageField,
  xImage: ImageField,
  cardType: string,
): SocialPreview {
  const host = url.host;
  const fields: PreviewField[] = [
    resolveField('title', 'Title', [
      { source: SOURCE.title, value: input.title },
      { source: SOURCE.hostFallback, value: host, generated: true },
    ]),
    resolveField('description', 'Description', [{ source: SOURCE.description, value: input.description }]),
  ];
  if (includeSiteName) {
    fields.push(
      resolveField('siteName', 'Site name', [
        { source: SOURCE.siteName, value: input.siteName },
        { source: SOURCE.hostFallback, value: host, generated: true },
      ]),
    );
  }
  fields.push(plainField('domain', 'Domain', host, 'final hostname'));
  if (platform === 'x') fields.push(plainField('card', 'Card type', cardType, SOURCE.cardType));
  return { platform, name, fields, image: platform === 'x' ? xImage : shareImage };
}

function buildIconsPreview(input: PlaygroundInput, url: URL, iconImage: PlaygroundImage): IconsPreview {
  const host = url.host;
  const lightColor = normalizeHexColor(input.themeColor);
  const backgroundValue = normalizeHexColor(input.backgroundColor);
  const favicon = imageField(iconImage, 'favicon', 'Favicon', IMAGE_KIND_LABEL.icon);
  const appleTouch = imageField(iconImage, 'appleTouch', 'iOS home screen icon', IMAGE_KIND_LABEL.icon);
  const android = imageField(iconImage, 'android', 'Android home screen icon', IMAGE_KIND_LABEL.icon);
  const splashIcon = imageField(iconImage, 'splashIcon', 'PWA splash icon', IMAGE_KIND_LABEL.icon);

  const iconSide =
    iconImage.width !== null && iconImage.height !== null ? Math.min(iconImage.width, iconImage.height) : null;
  const has192 = iconSide !== null && iconSide >= INSTALL_ICON_MIN_SMALL;
  const has512 = iconSide !== null && iconSide >= INSTALL_ICON_MIN_LARGE;
  const iconSizes = iconImage.width && iconImage.height ? `${iconImage.width}x${iconImage.height}` : 'any';
  const iconSizesList = iconImage.width && iconImage.height ? [{ w: iconImage.width, h: iconImage.height }] : [];

  const nameField = (key: string): PreviewField =>
    resolveField(key, 'App name', [
      { source: SOURCE.siteName, value: input.siteName },
      { source: SOURCE.title, value: input.title },
      { source: SOURCE.hostFallback, value: host, generated: true },
    ]);
  const installName = nameField('installName');
  const splashName = nameField('splashName');

  const manifest: ManifestSummary = {
    linked: true,
    sourceLabel: 'demo manifest',
    url: null,
    status: 'ok',
    name: installName.value,
    shortName: installName.value,
    startUrl: url.href,
    display: DISPLAY_MODE,
    themeColor: lightColor,
    backgroundColor: backgroundValue,
    icons: [
      {
        src: 'icon',
        absUrl: `${url.origin}/icon.png`,
        sizes: iconSizes,
        purpose: 'any',
        type: iconImage.contentType ?? 'image/png',
        label: 'App icon',
        sizesList: iconSizesList,
      },
    ],
    hasMaskable: false,
    has192,
    has512,
  };

  const installThemeColor = defaultedColorField(
    'installThemeColor',
    'Theme colour',
    [{ source: SOURCE.themeLight, raw: input.themeColor }],
    '#ffffff',
    SOURCE.defaultWhite,
  );
  const installBackground = defaultedColorField(
    'installBackground',
    'Background colour',
    [{ source: SOURCE.background, raw: input.backgroundColor }],
    '#ffffff',
    SOURCE.defaultWhite,
  );
  const splashBackground = defaultedColorField(
    'splashBackground',
    'Splash background',
    [
      { source: SOURCE.background, raw: input.backgroundColor },
      { source: SOURCE.themeLight, raw: input.themeColor },
    ],
    '#ffffff',
    SOURCE.defaultWhite,
  );

  const installable = has192 && has512 && Boolean(installName.value);
  const installNotes: string[] = [];
  if (installable) {
    installNotes.push('Core install signals are present in this demo. The full app also checks the real manifest, icons and secure context.');
  }
  if (!has192) installNotes.push('The icon is smaller than 192px, so Android install signals are incomplete.');
  if (!has512) installNotes.push('The icon is smaller than 512px, so splash-screen and install signals are incomplete.');
  installNotes.push('No maskable icon is declared in this demo; real apps should add one so Android can mask the icon cleanly.');
  installNotes.push('Service worker/offline behaviour and installation on a real device are not checked in this playground.');

  const pwa: PwaPreview = {
    install: {
      name: installName,
      icon: android,
      themeColor: installThemeColor,
      background: installBackground,
      display: plainField('display', 'Display mode', DISPLAY_MODE, SOURCE.manifestDisplay),
    },
    splash: {
      name: splashName,
      background: splashBackground,
      icon: splashIcon,
    },
    installable,
    installNotes,
  };

  return { favicon, appleTouch, android, splashIcon, manifest, pwa };
}

/** Build a complete synthetic report whose previews mirror the local report structure. */
export function buildPlaygroundReport(input: PlaygroundInput): ScanReport {
  const { url } = parsePlaygroundUrl(input.url);
  const host = url.host;
  const hostname = url.hostname;
  const shareImage = input.shareImage ?? sampleToImage(SAMPLE_SHARE_IMAGE);
  const iconImage = input.icon ?? sampleToImage(SAMPLE_ICON_IMAGE);

  const icons = buildIconsPreview(input, url, iconImage);
  const browser = buildBrowserPreview(input, url, icons.favicon);
  const searchResult = buildSearchResult(input, url, icons.favicon);
  const shareField = imageField(shareImage, 'ogImage', 'Share image', IMAGE_KIND_LABEL.share);
  const xImageField = imageField(shareImage, 'xImage', 'X card image', IMAGE_KIND_LABEL.share);
  const isWide =
    shareImage.width !== null &&
    shareImage.height !== null &&
    shareImage.height > 0 &&
    shareImage.width / shareImage.height >= WIDE_IMAGE_RATIO;
  const cardType = isWide ? X_CARD_LARGE : X_CARD_SUMMARY;
  const social = SOCIAL_CARDS.map((card) =>
    buildSocialCard(input, url, card.platform, card.name, card.siteName, shareField, xImageField, cardType),
  );

  const previews: Previews = {
    browser,
    icons,
    search: {
      results: {
        google: { ...searchResult },
        bing: { ...searchResult },
      },
    },
    social,
  };

  return {
    version: 1,
    scanId: 'playground-preview',
    startedAt: new Date().toISOString(),
    durationMs: 0,
    target: {
      input: input.url,
      finalUrl: url.href,
      origin: url.origin,
      host,
      kind: targetKindFor(hostname),
      scheme: url.protocol === 'https:' ? 'https' : 'http',
      httpStatus: null,
      candidatesTried: [],
      selfSignedWarning: null,
      tor: null,
      thirdPartyAllowed: false,
      browserVersion: 'browser playground',
    },
    previews,
    screenshots: [],
    checks: [],
    issues: [],
    scores: emptyScores(),
    manualChecklist: [],
    network: { thirdPartyAllowed: false, blocked: [], totalBlocked: 0, allowedThirdPartyOrigins: [] },
    performance: {
      ttfbMs: null,
      fcpMs: null,
      lcpMs: null,
      domContentLoadedMs: null,
      loadMs: null,
      cls: null,
      longTaskMs: null,
      transferBytes: null,
      resourceCount: 0,
      fontsLoaded: 0,
      note: 'Static playground preview — no page was loaded.',
    },
    warnings: [],
    limits: ['Static playground preview: no page was requested or scanned.'],
  };
}
