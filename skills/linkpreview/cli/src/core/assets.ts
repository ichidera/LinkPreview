import type { ResourceFetcher } from './fetcher.js';
import { detectImageMime, readImageDimensions } from './images.js';

export interface AssetOptions {
  maxBytes: number;
  timeoutMs?: number;
  image?: boolean;
}

export interface AssetResult {
  requestedUrl: string;
  finalUrl: string;
  /** Transport/HTTP/size success. For images also check imageMime. */
  ok: boolean;
  status: number;
  blocked: boolean;
  error?: string;
  contentTypeHeader: string;
  byteLength: number;
  buffer: Buffer;
  text: string;
  dataUrl: string | null;
  imageMime: string | null;
  imageWidth: number | null;
  imageHeight: number | null;
  redirects: string[];
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function looksTextual(contentType: string): boolean {
  return (
    contentType.startsWith('text/') ||
    /^application\/(json|xml|xhtml\+xml|rss\+xml|atom\+xml|manifest\+json|ld\+json|javascript|x-javascript|x-www-form-urlencoded)/.test(contentType)
  );
}

/**
 * Caches supporting assets fetched during one scan.
 * Every fetch goes through ResourceFetcher, so the network policy and Tor proxy still apply.
 */
export class AssetStore {
  private readonly cache = new Map<string, Promise<AssetResult>>();

  constructor(private readonly fetcher: ResourceFetcher) {}

  get(url: string, resourceType: string, options: AssetOptions): Promise<AssetResult> {
    const key = `${resourceType}|${url}`;
    const cached = this.cache.get(key);
    if (cached) return cached;
    const pending = this.load(url, resourceType, options);
    this.cache.set(key, pending);
    return pending;
  }

  private async load(url: string, resourceType: string, options: AssetOptions): Promise<AssetResult> {
    const response = await this.fetcher.fetch(url, {
      resourceType,
      timeoutMs: options.timeoutMs,
      headers: options.image
        ? { Accept: 'image/avif,image/webp,image/png,image/svg+xml,image/*;q=0.8,*/*;q=0.5' }
        : { Accept: '*/*' },
    });
    const contentTypeHeader = response.headers['content-type'] ?? '';
    const base: AssetResult = {
      requestedUrl: url,
      finalUrl: response.finalUrl,
      ok: false,
      status: response.status,
      blocked: response.blocked,
      error: response.error,
      contentTypeHeader,
      byteLength: 0,
      buffer: Buffer.alloc(0),
      text: '',
      dataUrl: null,
      imageMime: null,
      imageWidth: null,
      imageHeight: null,
      redirects: response.redirects,
    };

    if (response.blocked || (response.status === 0 && !response.ok)) {
      return { ...base, error: response.error ?? 'Request failed' };
    }
    if (response.buffer.byteLength > options.maxBytes) {
      return {
        ...base,
        error: `Response is larger than the ${formatBytes(options.maxBytes)} inspection limit`,
        byteLength: response.buffer.byteLength,
      };
    }

    // Keep the body even for 4xx/5xx responses: error pages (e.g. a custom 404) are useful evidence.
    const textual = looksTextual(response.contentType) || response.contentType === '';
    const text = textual ? response.buffer.toString('utf8') : '';
    const result: AssetResult = {
      ...base,
      ok: response.ok,
      error: response.ok ? undefined : response.error ?? `HTTP ${response.status}`,
      byteLength: response.buffer.byteLength,
      buffer: response.buffer,
      text,
    };

    if (options.image && response.ok) {
      const mime = detectImageMime(response.buffer, contentTypeHeader);
      if (mime) {
        const dims = readImageDimensions(mime, response.buffer);
        result.imageMime = mime;
        result.imageWidth = dims.width;
        result.imageHeight = dims.height;
        result.dataUrl = `data:${mime};base64,${response.buffer.toString('base64')}`;
      }
    }
    return result;
  }
}
