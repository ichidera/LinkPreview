import type { MetaIndex } from './meta.js';

export interface RobotsMetaSummary {
  raw: string | null;
  directives: string[];
  labels: string[];
  noindex: boolean;
  nofollow: boolean;
  noarchive: boolean;
  nosnippet: boolean;
  none: boolean;
  googlebotRaw: string | null;
  googlebotNoindex: boolean;
}

function tokensOf(content: string): string[] {
  return content
    .toLowerCase()
    .split(/[\s,]+/)
    .map((token) => token.trim())
    .filter(Boolean);
}

function collectRobots(meta: MetaIndex, key: string): { content: string | null; labels: string[] } {
  const hits = meta.nonEmptyMeta(key);
  if (hits.length === 0) return { content: null, labels: [] };
  const content = hits.map((hit) => hit.content).join(', ');
  const labels = hits.map((hit) => {
    const attr = hit.attr === 'property' ? 'property' : 'name';
    return `<meta ${attr}="${key}">`;
  });
  return { content, labels };
}

/** Aggregate robots / googlebot meta directives. `none` expands to noindex + nofollow. */
export function readRobotsMeta(meta: MetaIndex): RobotsMetaSummary {
  const robots = collectRobots(meta, 'robots');
  const google = collectRobots(meta, 'googlebot');
  const tokens = tokensOf(robots.content ?? '');
  const googleTokens = tokensOf(google.content ?? '');
  const none = tokens.includes('none');
  const googleNone = googleTokens.includes('none');
  return {
    raw: robots.content,
    directives: tokens,
    labels: robots.labels,
    noindex: tokens.includes('noindex') || none,
    nofollow: tokens.includes('nofollow') || none,
    noarchive: tokens.includes('noarchive'),
    nosnippet: tokens.includes('nosnippet'),
    none,
    googlebotRaw: google.content,
    googlebotNoindex: googleTokens.includes('noindex') || googleNone,
  };
}

export interface ViewportSummary {
  raw: string | null;
  width: string | null;
  initialScale: string | null;
  maximumScale: string | null;
  userScalable: string | null;
  zoomBlocked: boolean;
}

export function readViewport(raw: string | null): ViewportSummary {
  const map = new Map<string, string>();
  for (const part of (raw ?? '').split(',')) {
    const [key, ...rest] = part.split('=');
    if (!key || rest.length === 0) continue;
    map.set(key.trim().toLowerCase(), rest.join('=').trim().toLowerCase());
  }
  const userScalable = map.get('user-scalable') ?? null;
  const maximumScale = map.get('maximum-scale') ?? null;
  const maxValue = maximumScale !== null ? Number.parseFloat(maximumScale) : Number.NaN;
  const userBlocked = userScalable === 'no' || userScalable === '0' || userScalable === 'false';
  const maxBlocks = Number.isFinite(maxValue) && maxValue < 2;
  return {
    raw: raw && raw.trim() ? raw.trim() : null,
    width: map.get('width') ?? null,
    initialScale: map.get('initial-scale') ?? null,
    maximumScale,
    userScalable,
    zoomBlocked: userBlocked || maxBlocks,
  };
}
