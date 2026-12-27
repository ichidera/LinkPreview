import type { ImageField, ManifestIconSummary } from '../../shared/types.js';
import type { AssetStore } from '../assets.js';
import { ASSET_LIMITS } from '../constants.js';
import { emptyManifest, parseSizes, type ParsedSizes } from '../extract/manifest.js';
import { linkLabel, type MetaIndex } from '../extract/meta.js';
import type { RawLinkTag } from '../extract/raw-types.js';
import { isHttpUrl } from '../url.js';
import { cloneImageField, resolveImageField, type ImageCandidate } from './resolve-image.js';

export interface ResolvedIcons {
  favicon: ImageField;
  appleTouch: ImageField;
  android: ImageField;
  splashIcon: ImageField;
}

export interface IconResolutionContext {
  meta: MetaIndex;
  manifest: ReturnType<typeof emptyManifest>;
  assets: AssetStore;
  finalUrl: string;
  letter: string;
}

function relTokens(link: RawLinkTag): string[] {
  return link.rel.split(/\s+/).filter(Boolean);
}

function isStandardIcon(link: RawLinkTag): boolean {
  const tokens = relTokens(link);
  return tokens.includes('icon') && !tokens.includes('apple-touch-icon') && Boolean(link.absHref) && isHttpUrl(link.absHref);
}

function isAppleTouchIcon(link: RawLinkTag): boolean {
  const tokens = relTokens(link);
  return tokens.some((token) => token === 'apple-touch-icon' || token === 'apple-touch-icon-precomposed') && Boolean(link.absHref) && isHttpUrl(link.absHref);
}

function linkSizes(link: RawLinkTag): ParsedSizes {
  return parseSizes(link.sizes);
}

function hasExact(parsed: ParsedSizes, px: number): boolean {
  return parsed.sizes.some((size) => size.w === px && size.h === px);
}

function closestSize(parsed: ParsedSizes, target: number): number {
  if (parsed.sizes.length === 0) return Number.POSITIVE_INFINITY;
  return Math.min(...parsed.sizes.map((size) => Math.abs(Math.max(size.w, size.h) - target)));
}

function scoreFaviconLink(link: RawLinkTag): number {
  const parsed = linkSizes(link);
  if (hasExact(parsed, 32)) return 0;
  if (parsed.sizes.length === 0 && !parsed.any) return 1;
  if (parsed.any) return 2;
  if (hasExact(parsed, 48)) return 3;
  if (hasExact(parsed, 16)) return 4;
  return 5 + closestSize(parsed, 32) / 100;
}

function scoreAppleLink(link: RawLinkTag): number {
  const parsed = linkSizes(link);
  if (hasExact(parsed, 180)) return 0;
  if (hasExact(parsed, 167)) return 1;
  if (hasExact(parsed, 152)) return 2;
  if (hasExact(parsed, 120)) return 3;
  if (parsed.sizes.length === 0 && !parsed.any) return 4;
  if (parsed.any) return 5;
  return 6 + closestSize(parsed, 180) / 100;
}

function scoreAndroidLink(link: RawLinkTag): number {
  const parsed = linkSizes(link);
  if (hasExact(parsed, 192)) return 0;
  if (parsed.any) return 1;
  if (hasExact(parsed, 512)) return 2;
  if (parsed.sizes.length === 0) return 3;
  return 4 + closestSize(parsed, 192) / 100;
}

function scoreManifestIcon(icon: ManifestIconSummary, target: number): number {
  const parsed = parseSizes(icon.sizes);
  const maxDeclared = parsed.sizes.length ? Math.max(...parsed.sizes.map((size) => Math.max(size.w, size.h))) : 0;
  const svgAny = parsed.any && /svg/.test(icon.type);
  if (target === 192) {
    if (hasExact(parsed, 192)) return 0;
    if (svgAny) return 1;
    if (hasExact(parsed, 512)) return 2;
    if (maxDeclared > 0) return 3 + Math.abs(maxDeclared - 192) / 1000;
    return 4;
  }
  if (hasExact(parsed, 512)) return 0;
  if (hasExact(parsed, 192)) return 1;
  if (svgAny) return 2;
  if (maxDeclared > 0) return 3 + Math.abs(maxDeclared - 512) / 1000;
  return 4;
}

function sorted<T>(items: T[], score: (item: T) => number): T[] {
  return items
    .map((item, index) => ({ item, index, score: score(item) }))
    .sort((a, b) => a.score - b.score || a.index - b.index)
    .map((entry) => entry.item);
}

function usableManifestIcons(manifest: ReturnType<typeof emptyManifest>): ManifestIconSummary[] {
  return manifest.icons.filter((icon) => {
    const tokens = icon.purpose.toLowerCase().split(/\s+/).filter(Boolean);
    if (tokens.length === 0) return true;
    return tokens.includes('any');
  });
}

function appendUnique(target: ImageCandidate[], seen: Set<string>, candidates: ImageCandidate[], limit?: number): void {
  let added = 0;
  for (const candidate of candidates) {
    if (limit !== undefined && added >= limit) break;
    const key = candidate.url ?? `null|${candidate.source}`;
    if (seen.has(key)) continue;
    seen.add(key);
    target.push(candidate);
    added += 1;
  }
}

function linkCandidates(links: RawLinkTag[]): ImageCandidate[] {
  return links.map((link) => ({ source: linkLabel(link), url: link.absHref || null }));
}

function manifestCandidates(icons: ManifestIconSummary[]): ImageCandidate[] {
  return icons.map((icon) => ({ source: icon.label, url: icon.absUrl }));
}

function originProbe(finalUrl: string, path: string): string | null {
  try {
    return new URL(path, finalUrl).href;
  } catch {
    return null;
  }
}

/** Resolve favicon, iOS touch icon, Android home icon and splash icon with ordered fallbacks. */
export async function resolveIcons(context: IconResolutionContext): Promise<ResolvedIcons> {
  const { meta, manifest, assets, finalUrl, letter } = context;

  // --- Favicon: declared rel=icon links, then /favicon.ico ---
  const iconLinks = sorted(meta.links.filter(isStandardIcon), scoreFaviconLink);
  const faviconCandidates: ImageCandidate[] = [];
  const favSeen = new Set<string>();
  appendUnique(faviconCandidates, favSeen, linkCandidates(iconLinks), 5);
  const defaultFavicon = originProbe(finalUrl, '/favicon.ico');
  if (defaultFavicon) appendUnique(faviconCandidates, favSeen, [{ source: 'default probe /favicon.ico', url: defaultFavicon }]);

  const favicon = await resolveImageField({
    key: 'favicon',
    label: 'Favicon',
    candidates: faviconCandidates,
    assets,
    resourceType: 'image',
    maxBytes: ASSET_LIMITS.icon,
    placeholderLetter: letter,
  });

  // --- Apple touch icon: link rel=apple-touch-icon(-precomposed), then default file names ---
  const appleLinks = sorted(meta.links.filter(isAppleTouchIcon), scoreAppleLink);
  const appleCandidates: ImageCandidate[] = [];
  const appleSeen = new Set<string>();
  appendUnique(appleCandidates, appleSeen, linkCandidates(appleLinks), 4);
  const appleProbe = originProbe(finalUrl, '/apple-touch-icon.png');
  if (appleProbe) appendUnique(appleCandidates, appleSeen, [{ source: 'default probe /apple-touch-icon.png', url: appleProbe }]);
  const appleProbePre = originProbe(finalUrl, '/apple-touch-icon-precomposed.png');
  if (appleProbePre) appendUnique(appleCandidates, appleSeen, [{ source: 'default probe /apple-touch-icon-precomposed.png', url: appleProbePre }]);

  const appleTouch = await resolveImageField({
    key: 'appleTouch',
    label: 'iOS home screen icon',
    candidates: appleCandidates,
    assets,
    resourceType: 'image',
    maxBytes: ASSET_LIMITS.icon,
    placeholderLetter: letter,
  });

  // --- Android home icon: manifest 'any' icons, then rel=icon links, apple icons, /favicon.ico ---
  const usableIcons = usableManifestIcons(manifest);
  const androidCandidates: ImageCandidate[] = [];
  const androidSeen = new Set<string>();
  appendUnique(androidCandidates, androidSeen, manifestCandidates(sorted(usableIcons, (icon) => scoreManifestIcon(icon, 192))), 5);
  appendUnique(androidCandidates, androidSeen, linkCandidates(sorted(iconLinks, scoreAndroidLink)), 3);
  appendUnique(androidCandidates, androidSeen, linkCandidates(sorted(appleLinks, scoreAndroidLink)), 2);
  if (defaultFavicon) appendUnique(androidCandidates, androidSeen, [{ source: 'default probe /favicon.ico', url: defaultFavicon }]);

  const android = await resolveImageField({
    key: 'android',
    label: 'Android home screen icon',
    candidates: androidCandidates,
    assets,
    resourceType: 'image',
    maxBytes: ASSET_LIMITS.icon,
    placeholderLetter: letter,
  });

  // --- Splash icon: the largest manifest 'any' icon; falls back to the Android icon ---
  const splashCandidates = manifestCandidates(sorted(usableIcons, (icon) => scoreManifestIcon(icon, 512))).slice(0, 5);
  let splashIcon = await resolveImageField({
    key: 'splashIcon',
    label: 'PWA splash icon',
    candidates: splashCandidates,
    assets,
    resourceType: 'image',
    maxBytes: ASSET_LIMITS.icon,
    placeholderLetter: letter,
  });
  if (splashIcon.status !== 'ok') {
    const missingManifestNote = 'No usable web app manifest icon for the splash screen; using the Android home icon instead.';
    if (splashCandidates.length === 0) {
      splashIcon = cloneImageField(android, {
        key: 'splashIcon',
        label: 'PWA splash icon',
        fallbackUsed: true,
        note: missingManifestNote,
      });
    } else {
      const mergedAttempts = [...splashIcon.attempts, ...android.attempts].slice(0, 12);
      splashIcon = cloneImageField(android, {
        key: 'splashIcon',
        label: 'PWA splash icon',
        fallbackUsed: true,
        attempts: mergedAttempts,
        note: missingManifestNote,
      });
    }
  }

  return { favicon, appleTouch, android, splashIcon };
}
