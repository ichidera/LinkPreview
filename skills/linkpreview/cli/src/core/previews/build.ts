import type {
  BrowserPreview,
  IconsPreview,
  ImageField,
  ManifestSummary,
  PreviewField,
  Previews,
  PwaPreview,
  SearchPreview,
  SearchResultPreview,
  SocialPlatform,
  SocialPreview,
  ThemeColorPreview,
} from '../../shared/types.js';
import type { AssetStore } from '../assets.js';
import { safeCssColor } from '../color.js';
import { ASSET_LIMITS } from '../constants.js';
import { readRobotsMeta } from '../extract/directives.js';
import {
  buildField,
  linkLabel,
  metaCandidate,
  metaFallbackLabel,
  metaValue,
  plainField,
  type FieldCandidate,
  type MetaIndex,
} from '../extract/meta.js';
import type { RawLinkTag, RawPageData } from '../extract/raw-types.js';
import type { ResolvedIcons } from './icons.js';
import { resolveImageField, type ImageCandidate } from './resolve-image.js';

export interface ShareImages {
  ogImage: ImageField;
  xImage: ImageField;
  ogImageAlt: PreviewField;
  xImageAlt: PreviewField;
}

export interface BuiltPreviews {
  previews: Previews;
  shareImages: ShareImages;
}

export interface PreviewBuildInput {
  raw: RawPageData;
  meta: MetaIndex;
  manifest: ManifestSummary;
  icons: ResolvedIcons;
  assets: AssetStore;
  finalUrl: string;
  letter: string;
}

function metaImageCandidate(meta: MetaIndex, key: string, baseHref: string): ImageCandidate {
  const value = metaValue(meta, key);
  if (!value) return { source: metaFallbackLabel(key), url: null };
  let url: string | null = null;
  try {
    const resolved = new URL(value.content, baseHref);
    if (resolved.protocol === 'http:' || resolved.protocol === 'https:') url = resolved.href;
  } catch {
    url = null;
  }
  return { source: value.label, url };
}

function imageSrcLinks(meta: MetaIndex): RawLinkTag[] {
  return meta.links.filter((link) => {
    const tokens = link.rel.split(/\s+/);
    return tokens.includes('image_src') && Boolean(link.absHref);
  });
}

async function resolveShareImages(input: PreviewBuildInput): Promise<ShareImages> {
  const { meta, raw, assets, finalUrl, letter } = input;
  const baseHref = raw.baseHref || finalUrl;
  const imageSrc = imageSrcLinks(meta).slice(0, 2).map((link) => ({ source: linkLabel(link), url: link.absHref }));

  const ogTags = ['og:image', 'og:image:url', 'og:image:secure_url', 'twitter:image', 'twitter:image:src'];
  const xTags = ['twitter:image', 'twitter:image:src', 'og:image', 'og:image:url', 'og:image:secure_url'];
  const ogCandidates: ImageCandidate[] = [...ogTags.map((tag) => metaImageCandidate(meta, tag, baseHref)), ...imageSrc];
  const xCandidates: ImageCandidate[] = [...xTags.map((tag) => metaImageCandidate(meta, tag, baseHref)), ...imageSrc];

  const [ogImage, xImage] = await Promise.all([
    resolveImageField({
      key: 'ogImage',
      label: 'Share image',
      candidates: ogCandidates,
      assets,
      resourceType: 'share-image',
      maxBytes: ASSET_LIMITS.socialImage,
      placeholderLetter: letter,
    }),
    resolveImageField({
      key: 'xImage',
      label: 'X card image',
      candidates: xCandidates,
      assets,
      resourceType: 'share-image',
      maxBytes: ASSET_LIMITS.socialImage,
      placeholderLetter: letter,
    }),
  ]);

  const ogImageAlt = buildField('imageAlt', 'Image alt text', [
    metaCandidate(meta, 'og:image:alt'),
    metaCandidate(meta, 'twitter:image:alt'),
  ]);
  const xImageAlt = buildField('imageAlt', 'Image alt text', [
    metaCandidate(meta, 'twitter:image:alt'),
    metaCandidate(meta, 'og:image:alt'),
  ]);

  return { ogImage, xImage, ogImageAlt, xImageAlt };
}

function toThemeColor(field: PreviewField): ThemeColorPreview {
  return { color: field, cssColor: field.value ? safeCssColor(field.value) : null };
}

function buildBrowserPreview(input: PreviewBuildInput): BrowserPreview {
  const { raw, meta, manifest, icons, finalUrl } = input;
  const url = new URL(finalUrl);
  const host = url.host;
  const addressText = url.protocol === 'https:' ? finalUrl.replace(/^https:\/\//, '') : finalUrl;
  const pageAddress = `${url.host}${url.pathname === '/' ? '' : url.pathname}${url.search}`;
  const titleTag: FieldCandidate = { label: '<title>', get: () => raw.title };

  const tabTitle = buildField('tabTitle', 'Tab title', [
    titleTag,
    { label: 'page address (generated fallback)', get: () => pageAddress, generated: true },
  ]);
  const bookmarkTitle = buildField('bookmarkTitle', 'Bookmark title', [
    titleTag,
    { label: 'hostname (generated fallback)', get: () => host, generated: true },
  ]);
  const pinnedTitle = buildField('pinnedTitle', 'Pinned tab title', [
    titleTag,
    { label: 'hostname (generated fallback)', get: () => host, generated: true },
  ]);

  const lightHit = meta.nonEmptyMeta('theme-color').find((h) => !h.media || /light|no-preference/.test(h.media.toLowerCase()));
  const lightLabel = `<meta name="theme-color"${lightHit?.media ? ` media="${lightHit.media}"` : ''}>`;
  const themeColorLight = buildField('themeColorLight', 'Theme colour (light)', [
    { label: lightLabel, get: () => safeCssColor(lightHit?.content) },
    { label: 'manifest.theme_color', get: () => manifest.themeColor },
  ]);

  const themeColorDark = buildField('themeColorDark', 'Theme colour (dark)', [
    {
      label: '<meta name="theme-color" media="(prefers-color-scheme: dark)">',
      get: () => safeCssColor(metaValue(meta, 'theme-color', (h) => Boolean(h.media && /dark/.test(h.media.toLowerCase())))?.content),
    },
    {
      label: '<meta name="theme-color">',
      get: () => safeCssColor(metaValue(meta, 'theme-color', (h) => !h.media)?.content),
    },
    { label: 'manifest.theme_color', get: () => manifest.themeColor },
  ]);

  const addressField = plainField('url', 'Address bar URL', addressText, 'final page URL');
  const secure = url.protocol === 'https:';
  const loopback = /^(localhost|127(?:\.\d{1,3}){3}|\[?::1\]?)$/i.test(url.hostname);
  const lockLabel = secure ? 'Secure HTTPS connection' : loopback ? 'Local HTTP — not encrypted' : 'Not secure — HTTP';

  return {
    tabTitle,
    bookmarkTitle,
    favicon: icons.favicon,
    pinnedTitle,
    addressBar: { url: addressField, secure, lockLabel },
    themeColor: { light: toThemeColor(themeColorLight), dark: toThemeColor(themeColorDark) },
  };
}

const INSTALL_DISPLAYS = new Set(['standalone', 'fullscreen', 'minimal-ui', 'window-controls-overlay']);

function buildPwaPreview(input: PreviewBuildInput): PwaPreview {
  const { raw, meta, manifest, icons, finalUrl } = input;
  const url = new URL(finalUrl);
  const host = url.host;
  const titleTag: FieldCandidate = { label: '<title>', get: () => raw.title };

  const nameCandidates = (): FieldCandidate[] => [
    { label: 'manifest.name', get: () => manifest.name },
    { label: 'manifest.short_name', get: () => manifest.shortName },
    metaCandidate(meta, 'og:site_name'),
    titleTag,
    { label: 'hostname (generated fallback)', get: () => host, generated: true },
  ];
  const installName = buildField('installName', 'App name', nameCandidates());
  const splashName = buildField('splashName', 'App name', nameCandidates());

  const anyThemeColor = (): string | null =>
    safeCssColor(metaValue(meta, 'theme-color', (h) => !h.media || /light|no-preference/.test(h.media.toLowerCase()))?.content);

  const installThemeColor = buildField('installThemeColor', 'Theme colour', [
    { label: 'manifest.theme_color', get: () => manifest.themeColor },
    { label: '<meta name="theme-color">', get: () => anyThemeColor() },
    { label: 'default #ffffff (generated fallback)', get: () => '#ffffff', generated: true },
  ]);
  const installBackground = buildField('installBackground', 'Background colour', [
    { label: 'manifest.background_color', get: () => manifest.backgroundColor },
    { label: 'default #ffffff (generated fallback)', get: () => '#ffffff', generated: true },
  ]);
  const splashBackground = buildField('splashBackground', 'Splash background', [
    { label: 'manifest.background_color', get: () => manifest.backgroundColor },
    { label: 'manifest.theme_color', get: () => manifest.themeColor },
    { label: '<meta name="theme-color">', get: () => anyThemeColor() },
    { label: 'default #ffffff (generated fallback)', get: () => '#ffffff', generated: true },
  ]);
  const display = buildField('display', 'Display mode', [
    { label: 'manifest.display', get: () => manifest.display },
    { label: 'browser (generated fallback)', get: () => 'browser', generated: true },
  ]);

  const notes: string[] = [];
  const manifestUsable = manifest.linked && manifest.status === 'ok';
  if (!manifest.linked) notes.push('No <link rel="manifest"> was found.');
  else if (manifest.status !== 'ok') notes.push(`The manifest could not be used (${manifest.status}${manifest.error ? `: ${manifest.error}` : ''}).`);
  const displayValue = (manifest.display ?? '').toLowerCase();
  const displayOk = INSTALL_DISPLAYS.has(displayValue);
  const baked = manifestUsable && Boolean(manifest.name || manifest.shortName) && manifest.has192 && manifest.has512 && displayOk && Boolean(manifest.startUrl);

  if (manifestUsable) {
    if (!manifest.name && !manifest.shortName) notes.push('The manifest has no name or short_name.');
    if (!manifest.has192) notes.push('No icon of 192px or larger with purpose "any" is declared.');
    if (!manifest.has512) notes.push('No icon of 512px or larger with purpose "any" is declared.');
    if (!displayOk) notes.push('display is not standalone, fullscreen, minimal-ui or window-controls-overlay.');
    if (!manifest.startUrl) notes.push('start_url is missing or not a valid URL.');
  }

  const loaded192 = icons.android.status === 'ok' && Boolean(icons.android.source?.startsWith('manifest.icons')) && (icons.android.width === null || icons.android.width >= 192);
  const loaded512 =
    icons.splashIcon.status === 'ok' &&
    Boolean(icons.splashIcon.source?.startsWith('manifest.icons')) &&
    !(icons.splashIcon.note ?? '').includes('No usable web app manifest icon') &&
    (icons.splashIcon.width === null || icons.splashIcon.width >= 512);
  if (manifest.has192 && !loaded192) notes.push('The manifest icon chosen for 192px could not be loaded from the manifest.');
  if (manifest.has512 && !loaded512) notes.push('The manifest icon chosen for 512px could not be loaded from the manifest.');

  const isSecureContext =
    url.protocol === 'https:' ||
    /^(localhost|.*\.localhost|127(?:\.\d{1,3}){3}|\[?::1\]?)$/i.test(url.hostname);
  if (!isSecureContext) notes.push('The page is not on HTTPS or a loopback address, so browsers will not offer installation.');

  const installable = baked && loaded192 && loaded512 && isSecureContext;
  if (installable) {
    notes.unshift('Core install signals are present. This is a local heuristic; real installability also depends on browser policy and a service worker.');
  }
  notes.push('Service worker/offline behaviour and installation on a real device are not checked automatically.');

  return {
    install: {
      name: installName,
      icon: icons.android,
      themeColor: installThemeColor,
      background: installBackground,
      display,
    },
    splash: {
      name: splashName,
      background: splashBackground,
      icon: icons.splashIcon,
    },
    installable,
    installNotes: notes,
  };
}

function breadcrumbFor(url: URL): string {
  const segments = url.pathname
    .split('/')
    .filter(Boolean)
    .slice(0, 3)
    .map((segment) => {
      try {
        return decodeURIComponent(segment);
      } catch {
        return segment;
      }
    });
  const more = url.pathname.split('/').filter(Boolean).length > 3 ? ' › …' : '';
  const suffix = segments.length > 0 ? ` › ${segments.join(' › ')}${more}` : '';
  return `${url.host}${suffix}`.slice(0, 140);
}

function buildSearchPreview(input: PreviewBuildInput, noindex: boolean): SearchPreview {
  const { raw, meta, icons, finalUrl } = input;
  const url = new URL(finalUrl);
  const host = url.host;
  const firstH1 = raw.headings.find((heading) => heading.level === 1)?.text ?? null;

  const title = buildField('title', 'Title', [
    { label: '<title>', get: () => raw.title },
    metaCandidate(meta, 'og:title'),
    metaCandidate(meta, 'twitter:title'),
    { label: 'first <h1>', get: () => firstH1 },
    { label: 'hostname (generated fallback)', get: () => host, generated: true },
  ]);
  const description = buildField('description', 'Description', [
    metaCandidate(meta, 'description'),
    metaCandidate(meta, 'og:description'),
    metaCandidate(meta, 'twitter:description'),
    { label: 'first <p>', get: () => raw.paragraphs[0] ?? null },
  ]);
  const siteName = buildField('siteName', 'Site name', [
    metaCandidate(meta, 'og:site_name'),
    metaCandidate(meta, 'application-name'),
    { label: 'hostname (generated fallback)', get: () => host, generated: true },
  ]);
  const urlField = plainField('url', 'URL', finalUrl, 'final page URL');
  const breadcrumb = breadcrumbFor(url);
  const result: SearchResultPreview = {
    title,
    description,
    siteName,
    url: urlField,
    favicon: icons.favicon,
    breadcrumb,
    noindex,
  };
  return {
    results: {
      google: { ...result },
      bing: { ...result },
    },
  };
}

interface SocialFieldOptions {
  titleOrder: 'og-first' | 'x-first';
  includeSiteName: boolean;
}

function buildSocialCard(
  platform: SocialPlatform,
  name: string,
  input: PreviewBuildInput,
  share: ShareImages,
  options: SocialFieldOptions,
): SocialPreview {
  const { raw, meta, finalUrl } = input;
  const url = new URL(finalUrl);
  const host = url.host;
  const firstH1 = raw.headings.find((heading) => heading.level === 1)?.text ?? null;
  const titleTag: FieldCandidate = { label: '<title>', get: () => raw.title };
  const h1Candidate: FieldCandidate = { label: 'first <h1>', get: () => firstH1 };
  const hostCandidate: FieldCandidate = { label: 'hostname (generated fallback)', get: () => host, generated: true };
  const paragraphCandidate: FieldCandidate = { label: 'first <p>', get: () => raw.paragraphs[0] ?? null };

  const ogTitle = metaCandidate(meta, 'og:title');
  const xTitle = metaCandidate(meta, 'twitter:title');
  const ogDescription = metaCandidate(meta, 'og:description');
  const xDescription = metaCandidate(meta, 'twitter:description');
  const descriptionTag = metaCandidate(meta, 'description');
  const xFirst = options.titleOrder === 'x-first';

  const title = buildField('title', 'Title', xFirst ? [xTitle, ogTitle, titleTag, h1Candidate, hostCandidate] : [ogTitle, xTitle, titleTag, h1Candidate, hostCandidate]);
  const description = buildField(
    'description',
    'Description',
    xFirst ? [xDescription, ogDescription, descriptionTag, paragraphCandidate] : [ogDescription, xDescription, descriptionTag, paragraphCandidate],
  );
  const domain = plainField('domain', 'Domain', host, 'final hostname');
  const fields: PreviewField[] = [title, description];

  if (options.includeSiteName) {
    fields.push(
      buildField('siteName', 'Site name', [
        metaCandidate(meta, 'og:site_name'),
        metaCandidate(meta, 'application-name'),
        hostCandidate,
      ]),
    );
  }
  fields.push(domain);

  let image: ImageField;
  if (platform === 'x') {
    image = share.xImage;
    const assumedCard = share.xImage.status === 'ok' && share.xImage.width && share.xImage.height && share.xImage.width / share.xImage.height >= 1.2 ? 'summary_large_image' : 'summary';
    fields.push(
      buildField('card', 'Card type', [
        metaCandidate(meta, 'twitter:card'),
        { label: 'assumed from available image (generated fallback)', get: () => assumedCard, generated: true },
      ]),
    );
    const site = buildField('site', 'Site handle', [metaCandidate(meta, 'twitter:site')]);
    if (site.value) fields.push(site);
    const creator = buildField('creator', 'Creator handle', [metaCandidate(meta, 'twitter:creator')]);
    if (creator.value) fields.push(creator);
    if (share.xImageAlt.value) fields.push({ ...share.xImageAlt, key: 'imageAlt', label: 'Image alt text' });
  } else {
    image = share.ogImage;
    if (share.ogImageAlt.value) fields.push({ ...share.ogImageAlt, key: 'imageAlt', label: 'Image alt text' });
  }

  return { platform, name, fields, image };
}

const SOCIAL_CARDS: { platform: SocialPlatform; name: string; siteName: boolean; titleOrder: 'og-first' | 'x-first' }[] = [
  { platform: 'whatsapp', name: 'WhatsApp', siteName: false, titleOrder: 'og-first' },
  { platform: 'facebook', name: 'Facebook', siteName: false, titleOrder: 'og-first' },
  { platform: 'linkedin', name: 'LinkedIn', siteName: false, titleOrder: 'og-first' },
  { platform: 'x', name: 'X', siteName: false, titleOrder: 'x-first' },
  { platform: 'telegram', name: 'Telegram', siteName: true, titleOrder: 'og-first' },
  { platform: 'discord', name: 'Discord', siteName: true, titleOrder: 'og-first' },
  { platform: 'slack', name: 'Slack', siteName: true, titleOrder: 'og-first' },
  { platform: 'pinterest', name: 'Pinterest', siteName: false, titleOrder: 'og-first' },
];

/** Resolve every preview value, keeping provenance for every field. */
export async function buildPreviews(input: PreviewBuildInput): Promise<BuiltPreviews> {
  const shareImages = await resolveShareImages(input);
  const robots = readRobotsMeta(input.meta);
  const noindex = robots.noindex || robots.googlebotNoindex;

  const browser = buildBrowserPreview(input);
  const pwa = buildPwaPreview(input);
  const icons: IconsPreview = {
    favicon: input.icons.favicon,
    appleTouch: input.icons.appleTouch,
    android: input.icons.android,
    splashIcon: input.icons.splashIcon,
    manifest: input.manifest,
    pwa,
  };
  const search = buildSearchPreview(input, noindex);
  const social = SOCIAL_CARDS.map((card) =>
    buildSocialCard(
      card.platform,
      card.name,
      input,
      shareImages,
      { titleOrder: card.titleOrder, includeSiteName: card.siteName },
    ),
  );

  return {
    previews: { browser, icons, search, social },
    shareImages,
  };
}
