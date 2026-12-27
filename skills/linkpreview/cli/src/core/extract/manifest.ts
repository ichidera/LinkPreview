import type { ManifestIconSummary, ManifestSummary } from '../../shared/types.js';
import type { AssetStore } from '../assets.js';
import { ASSET_LIMITS } from '../constants.js';
import { safeCssColor } from '../color.js';
import { isHttpUrl } from '../url.js';
import { linkLabel, normalizeText, type MetaIndex } from './meta.js';

export interface ParsedSizes {
  sizes: { w: number; h: number }[];
  any: boolean;
}

export function parseSizes(value: string | null | undefined): ParsedSizes {
  const text = (value ?? '').trim().toLowerCase();
  const sizes: { w: number; h: number }[] = [];
  const pattern = /(\d+)\s*[x×]\s*(\d+)/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    const w = Number(match[1]);
    const h = Number(match[2]);
    if (w > 0 && h > 0) sizes.push({ w, h });
  }
  return { sizes, any: /\bany\b/.test(text) };
}

export function emptyManifest(overrides: Partial<ManifestSummary> = {}): ManifestSummary {
  return {
    linked: false,
    sourceLabel: null,
    url: null,
    status: 'missing',
    name: null,
    shortName: null,
    startUrl: null,
    display: null,
    themeColor: null,
    backgroundColor: null,
    icons: [],
    hasMaskable: false,
    has192: false,
    has512: false,
    ...overrides,
  };
}

function trimmedString(value: unknown, max = 300): string | null {
  if (typeof value !== 'string') return null;
  const text = normalizeText(value, max);
  return text || null;
}

function purposeTokens(purpose: string): string[] {
  const tokens = purpose.toLowerCase().split(/\s+/).filter(Boolean);
  return tokens.length > 0 ? tokens : ['any'];
}

/** Fetch and parse the linked web app manifest. Icons are resolved against the manifest URL. */
export async function loadManifest(meta: MetaIndex, assets: AssetStore): Promise<ManifestSummary> {
  const link = meta.linksWithToken('manifest')[0];
  if (!link) return emptyManifest();
  const sourceLabel = linkLabel(link);
  if (!link.absHref || !isHttpUrl(link.absHref)) {
    return emptyManifest({ linked: true, sourceLabel, url: link.absHref || null, status: 'invalid', error: 'Manifest link has no usable http(s) URL' });
  }
  const asset = await assets.get(link.absHref, 'manifest', { maxBytes: ASSET_LIMITS.manifest });
  if (!asset.ok) {
    return emptyManifest({
      linked: true,
      sourceLabel,
      url: link.absHref,
      status: asset.blocked ? 'blocked' : 'error',
      error: asset.error ?? `HTTP ${asset.status}`,
    });
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(asset.text.replace(/^\uFEFF/, ''));
  } catch {
    return emptyManifest({ linked: true, sourceLabel, url: asset.finalUrl, status: 'invalid', error: 'Manifest is not valid JSON' });
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return emptyManifest({ linked: true, sourceLabel, url: asset.finalUrl, status: 'invalid', error: 'Manifest JSON must be an object' });
  }
  const obj = parsed as Record<string, unknown>;
  const manifestBase = asset.finalUrl;

  const name = trimmedString(obj.name);
  const shortName = trimmedString(obj.short_name);
  const display = trimmedString(obj.display, 40);
  const themeColorRaw = trimmedString(obj.theme_color, 60);
  const backgroundRaw = trimmedString(obj.background_color, 60);
  const themeColor = safeCssColor(themeColorRaw);
  const backgroundColor = safeCssColor(backgroundRaw);

  let startUrl: string | null = null;
  const startRaw = trimmedString(obj.start_url, 500);
  if (startRaw) {
    try {
      const resolved = new URL(startRaw, manifestBase);
      if (resolved.protocol === 'http:' || resolved.protocol === 'https:') startUrl = resolved.href;
    } catch {
      startUrl = null;
    }
  }

  const icons: ManifestIconSummary[] = [];
  const rawIcons = Array.isArray(obj.icons) ? obj.icons : [];
  let index = 0;
  for (const rawIcon of rawIcons) {
    if (icons.length >= 20) break;
    if (!rawIcon || typeof rawIcon !== 'object' || Array.isArray(rawIcon)) {
      index += 1;
      continue;
    }
    const icon = rawIcon as Record<string, unknown>;
    const src = trimmedString(icon.src, 500);
    const i = index;
    index += 1;
    if (!src) continue;
    let absUrl: string;
    try {
      absUrl = new URL(src, manifestBase).href;
    } catch {
      continue;
    }
    if (!isHttpUrl(absUrl)) continue;
    const sizes = trimmedString(icon.sizes, 80) ?? '';
    const purpose = trimmedString(icon.purpose, 80) ?? 'any';
    const type = trimmedString(icon.type, 80) ?? '';
    const label = `manifest.icons[${i}]${sizes ? ` (${sizes})` : ''}`;
    icons.push({
      src,
      absUrl,
      sizes,
      purpose,
      type,
      label,
      sizesList: parseSizes(sizes).sizes,
    });
  }

  const usable = icons.filter((icon) => purposeTokens(icon.purpose).includes('any'));
  const hasMaskable = icons.some((icon) => purposeTokens(icon.purpose).includes('maskable'));
  const hasSize = (list: ManifestIconSummary[], px: number): boolean =>
    list.some((icon) => {
      const parsedSizes = parseSizes(icon.sizes);
      if (parsedSizes.sizes.some((size) => size.w >= px && size.h >= px)) return true;
      return parsedSizes.any && /svg/.test(icon.type);
    });

  return {
    linked: true,
    sourceLabel,
    url: asset.finalUrl,
    status: 'ok',
    name,
    shortName,
    startUrl,
    display,
    themeColor,
    backgroundColor,
    icons,
    hasMaskable,
    has192: hasSize(usable, 192),
    has512: hasSize(usable, 512),
  };
}
