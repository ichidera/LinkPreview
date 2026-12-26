import { MAX_BLOCKED_ENTRIES } from './constants.js';
import type { BlockedRequest, NetworkSummary } from '../shared/types.js';

interface BlockedEntry {
  url: string;
  host: string;
  types: Set<string>;
  count: number;
  source: 'page' | 'direct';
}

function parseHttpUrl(raw: string): URL | null {
  try {
    const url = new URL(raw);
    if (url.protocol === 'http:' || url.protocol === 'https:' || url.protocol === 'ws:' || url.protocol === 'wss:') {
      return url;
    }
    return null;
  } catch {
    return null;
  }
}

function originForPolicy(url: URL): string {
  const protocol = url.protocol === 'ws:' ? 'http:' : url.protocol === 'wss:' ? 'https:' : url.protocol;
  return `${protocol}//${url.host}`;
}

/**
 * Decides which requests a scan may make.
 * Only origins belonging to the scanned page are allowed unless the scan opted into third parties.
 * Everything that is refused is recorded so the report can list it.
 */
export class NetworkPolicy {
  readonly thirdPartyAllowed: boolean;
  readonly isOnion: boolean;
  private allowedOrigins = new Set<string>();
  private entries = new Map<string, BlockedEntry>();
  private allowedThirdParty = new Set<string>();
  private totalBlocked = 0;

  constructor(initialOrigin: string | null, options: { thirdPartyAllowed?: boolean; isOnion?: boolean } = {}) {
    this.thirdPartyAllowed = options.thirdPartyAllowed === true;
    this.isOnion = options.isOnion === true;
    if (initialOrigin) this.allowedOrigins.add(initialOrigin);
  }

  setInitialOrigin(origin: string): void {
    this.allowedOrigins = new Set([origin]);
    // The landing origin is the page's own origin, not a third party that was allowed through.
    this.allowedThirdParty.delete(origin);
  }

  /** Top-level navigation (initial load, redirects, fallback) is always allowed and joins the page's origins. */
  allowTopLevelNavigation(rawUrl: string): void {
    const url = parseHttpUrl(rawUrl);
    if (!url) return;
    const origin = originForPolicy(url);
    if (!this.allowedOrigins.has(origin)) {
      this.allowedOrigins.add(origin);
      if (!this.isOnion) this.allowedThirdParty.add(origin);
    }
  }

  check(rawUrl: string, resourceType: string, source: 'page' | 'direct' = 'page'): boolean {
    const url = parseHttpUrl(rawUrl);
    if (!url) {
      this.recordBlocked(rawUrl, resourceType, source);
      return false;
    }
    const origin = originForPolicy(url);
    if (this.allowedOrigins.has(origin)) return true;
    if (this.thirdPartyAllowed) {
      if (!this.isOnion) this.allowedThirdParty.add(origin);
      return true;
    }
    this.recordBlocked(url.href, resourceType, source);
    return false;
  }

  recordBlocked(rawUrl: string, resourceType: string, source: 'page' | 'direct' = 'direct'): void {
    this.totalBlocked += 1;
    const parsed = parseHttpUrl(rawUrl);
    const href = parsed ? `${parsed.origin}${parsed.pathname}${parsed.search}` : rawUrl;
    const key = href;
    const existing = this.entries.get(key);
    if (existing) {
      existing.count += 1;
      existing.types.add(resourceType);
      return;
    }
    if (this.entries.size >= MAX_BLOCKED_ENTRIES) return;
    this.entries.set(key, {
      url: href,
      host: parsed ? parsed.host : 'unknown',
      types: new Set([resourceType]),
      count: 1,
      source,
    });
  }

  getTotalBlocked(): number {
    return this.totalBlocked;
  }

  snapshot(): NetworkSummary {
    const blocked: BlockedRequest[] = [...this.entries.values()]
      .map((entry) => ({
        url: entry.url.length > 400 ? `${entry.url.slice(0, 397)}...` : entry.url,
        host: entry.host,
        resourceTypes: [...entry.types].sort(),
        count: entry.count,
        source: entry.source,
      }))
      .sort((a, b) => b.count - a.count || a.host.localeCompare(b.host) || a.url.localeCompare(b.url));
    return {
      thirdPartyAllowed: this.thirdPartyAllowed,
      blocked,
      totalBlocked: this.totalBlocked,
      allowedThirdPartyOrigins: [...this.allowedThirdParty].sort(),
    };
  }
}
