import type { Attempt, PreviewField } from '../../shared/types.js';
import type { RawLinkTag, RawMetaTag, RawPageData } from './raw-types.js';

export function normalizeText(value: string | null | undefined, max = 600): string {
  const text = (value ?? '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return '';
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export interface MetaHit {
  key: string;
  attr: 'property' | 'name' | 'itemprop' | 'http-equiv' | 'charset';
  content: string;
  label: string;
  media: string | null;
}

export function linkLabel(link: RawLinkTag): string {
  let label = `<link rel="${link.rel}"`;
  if (link.sizes) label += ` sizes="${link.sizes}"`;
  if (link.hreflang) label += ` hreflang="${link.hreflang}"`;
  if (link.type) label += ` type="${link.type}"`;
  if (link.media) label += ` media="${link.media}"`;
  return `${label}>`;
}

/** Read-only index over a page's meta tags and link tags. */
export class MetaIndex {
  private readonly metaMap = new Map<string, MetaHit[]>();
  readonly links: RawLinkTag[];

  constructor(readonly raw: RawPageData) {
    this.links = raw.links.filter((link) => link.rel.length > 0);
    for (const tag of raw.metas) this.indexMeta(tag);
  }

  private indexMeta(tag: RawMetaTag): void {
    const content = normalizeText(tag.content, 4000);
    const add = (key: string | null, attr: MetaHit['attr']): void => {
      if (!key) return;
      const normalizedKey = key.trim().toLowerCase();
      if (!normalizedKey) return;
      let label = `<meta ${attr}="${normalizedKey}"`;
      if (tag.media) label += ` media="${tag.media}"`;
      label += '>';
      const hit: MetaHit = { key: normalizedKey, attr, content, label, media: tag.media };
      const list = this.metaMap.get(normalizedKey);
      if (list) list.push(hit);
      else this.metaMap.set(normalizedKey, [hit]);
    };
    if (tag.charset) add('charset', 'charset');
    add(tag.property, 'property');
    add(tag.name, 'name');
    add(tag.itemprop, 'itemprop');
    add(tag.httpEquiv, 'http-equiv');
  }

  /** All hits for a meta key, regardless of whether content is empty. */
  metaHits(key: string): MetaHit[] {
    return this.metaMap.get(key.trim().toLowerCase()) ?? [];
  }

  /** All hits that carry non-empty content. */
  nonEmptyMeta(key: string): MetaHit[] {
    return this.metaHits(key).filter((hit) => hit.content.length > 0);
  }

  firstMeta(key: string): string | null {
    return this.nonEmptyMeta(key)[0]?.content ?? null;
  }

  linksWithToken(token: string): RawLinkTag[] {
    const wanted = token.toLowerCase();
    return this.links.filter((link) => link.rel.split(/\s+/).some((part) => part === wanted));
  }

  linksWithAnyToken(tokens: string[]): RawLinkTag[] {
    const wanted = new Set(tokens.map((token) => token.toLowerCase()));
    return this.links.filter((link) => link.rel.split(/\s+/).some((part) => wanted.has(part)));
  }
}

export interface FieldCandidate {
  label: string;
  get: () => string | null | undefined;
  /** Marks a locally generated fallback (hostname, default colour...). */
  generated?: boolean;
  max?: number;
}

/** Resolve a text preview field from ordered candidates and record every attempt. */
export function buildField(key: string, label: string, candidates: FieldCandidate[]): PreviewField {
  const attempts: Attempt[] = [];
  for (let index = 0; index < candidates.length; index += 1) {
    const candidate = candidates[index]!;
    const value = normalizeText(candidate.get(), candidate.max ?? 600);
    if (value) {
      const generated = candidate.generated === true;
      attempts.push({ source: candidate.label, found: true, ...(generated ? { note: 'generated fallback' } : {}) });
      return {
        key,
        label,
        value,
        source: candidate.label,
        fallbackUsed: index > 0 || generated,
        generated,
        attempts,
      };
    }
    attempts.push({ source: candidate.label, found: false });
  }
  return { key, label, value: null, source: null, fallbackUsed: false, generated: false, attempts };
}

/** A field that is simply a known fact (final URL, hostname). */
export function plainField(key: string, label: string, value: string, source: string): PreviewField {
  const cleaned = normalizeText(value, 800);
  return {
    key,
    label,
    value: cleaned,
    source,
    fallbackUsed: false,
    generated: false,
    attempts: [{ source, found: true }],
  };
}

export interface MetaValue {
  content: string;
  label: string;
  hit: MetaHit;
}

function isPropertyKey(key: string): boolean {
  return /^(og|article|product|profile|book|music|video|fb|al):/.test(key);
}

/** Read the first non-empty value for a meta key and a human-readable tag label. */
export function metaValue(meta: MetaIndex, key: string, filter?: (hit: MetaHit) => boolean): MetaValue | null {
  const hits = meta.nonEmptyMeta(key).filter((hit) => (filter ? filter(hit) : true));
  const hit = hits[0];
  if (!hit) return null;
  const attr = hit.attr === 'charset' || hit.attr === 'http-equiv' ? hit.attr : isPropertyKey(key) ? 'property' : hit.attr;
  const label = `<meta ${attr}="${key}"${hit.media && hit.attr !== 'charset' ? ` media="${hit.media}"` : ''}>`;
  return { content: hit.content, label, hit };
}

export function metaFallbackLabel(key: string): string {
  return `<meta ${isPropertyKey(key) ? 'property' : 'name'}="${key}">`;
}

/** Candidate for a meta key. The label is present even when the tag is missing. */
export function metaCandidate(meta: MetaIndex, key: string, filter?: (hit: MetaHit) => boolean): FieldCandidate {
  const value = metaValue(meta, key, filter);
  return { label: value?.label ?? metaFallbackLabel(key), get: () => value?.content ?? null };
}

