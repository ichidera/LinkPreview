import type { APIRequestContext, APIResponse } from 'playwright';
import { ASSET_TIMEOUT_MS } from './constants.js';
import { errorMessage } from './errors.js';
import type { NetworkPolicy } from './network.js';

export interface FetchOptions {
  timeoutMs?: number;
  headers?: Record<string, string>;
  resourceType?: string;
  source?: 'page' | 'direct';
}

export interface FetchResult {
  requestedUrl: string;
  finalUrl: string;
  /** True for HTTP 2xx responses. */
  ok: boolean;
  status: number;
  headers: Record<string, string>;
  contentType: string;
  buffer: Buffer;
  blocked: boolean;
  error?: string;
  redirects: string[];
}

function fail(requestedUrl: string, currentUrl: string, error: string, extra: Partial<FetchResult> = {}): FetchResult {
  return {
    requestedUrl,
    finalUrl: currentUrl,
    ok: false,
    status: 0,
    headers: {},
    contentType: '',
    buffer: Buffer.alloc(0),
    blocked: false,
    error,
    redirects: [],
    ...extra,
  };
}

function normalizeHeaders(input: Record<string, string>): Record<string, string> {
  const output: Record<string, string> = {};
  for (const [key, value] of Object.entries(input)) output[key.toLowerCase()] = value;
  return output;
}

export function humanizeRequestError(raw: string): string {
  const timeout = /Timeout\s+(\d+)ms exceeded/i.exec(raw);
  if (timeout) return `Timed out after ${Math.round(Number(timeout[1]) / 100) / 10}s`;
  if (/ERR_NAME_NOT_RESOLVED|ENOTFOUND|getaddrinfo/i.test(raw)) return 'Host could not be resolved';
  if (/ERR_CONNECTION_REFUSED|ECONNREFUSED/i.test(raw)) return 'Connection refused';
  if (/ERR_CONNECTION_RESET|ECONNRESET|socket hang up/i.test(raw)) return 'Connection closed unexpectedly';
  if (/ERR_SSL_PROTOCOL_ERROR|ERR_SSL_VERSION_OR_CIPHER_MISMATCH|ERR_EMPTY_RESPONSE/i.test(raw)) {
    return 'TLS handshake failed (the server may be plain HTTP)';
  }
  if (/ERR_CERT|SSL|TLS|certificate/i.test(raw)) return 'TLS/certificate error';
  if (/ERR_ABORTED/i.test(raw)) return 'Navigation was aborted';
  if (/ERR_BLOCKED_BY_CLIENT|blockedbyclient/i.test(raw)) return 'Blocked by network policy';
  if (/ERR_PROXY|SOCKS|proxy/i.test(raw)) return 'Proxy connection failed';
  const firstLine = raw.split('\n')[0]?.trim() ?? raw;
  return firstLine.length > 160 ? `${firstLine.slice(0, 157)}...` : firstLine;
}

/**
 * Small HTTP client for supporting files (robots.txt, manifests, icons, feeds...).
 * Runs on Playwright's request stack so it shares cookies and the Tor proxy, and
 * follows redirects manually so every hop passes through the network policy.
 */
export class ResourceFetcher {
  constructor(
    private readonly request: APIRequestContext,
    private readonly policy: NetworkPolicy,
  ) {}

  async fetch(rawUrl: string, options: FetchOptions = {}): Promise<FetchResult> {
    const resourceType = options.resourceType ?? 'fetch';
    const source = options.source ?? 'direct';
    const timeout = options.timeoutMs ?? ASSET_TIMEOUT_MS;
    let current = rawUrl;
    const redirects: string[] = [];
    const maxRedirects = 5;

    for (let hop = 0; hop <= maxRedirects; hop += 1) {
      let url: URL;
      try {
        url = new URL(current);
      } catch {
        return fail(rawUrl, current, 'Invalid URL', { redirects });
      }
      if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        return fail(rawUrl, current, 'Unsupported URL scheme', { redirects });
      }
      if (!this.policy.check(url.href, resourceType, source)) {
        return fail(rawUrl, url.href, 'Blocked by network policy (third-party origin)', {
          blocked: true,
          redirects,
        });
      }

      let response: APIResponse;
      try {
        response = await this.request.get(url.href, {
          maxRedirects: 0,
          timeout,
          headers: { Accept: '*/*', ...(options.headers ?? {}) },
        });
      } catch (error) {
        return fail(rawUrl, url.href, humanizeRequestError(errorMessage(error)), { redirects });
      }

      const status = response.status();
      const headers = normalizeHeaders(response.headers());
      const contentType = (headers['content-type'] ?? '').split(';')[0]?.trim().toLowerCase() ?? '';

      if ([301, 302, 303, 307, 308].includes(status)) {
        const location = headers['location'];
        await response.dispose().catch(() => undefined);
        if (!location) return fail(rawUrl, url.href, 'Redirect without a Location header', { status, headers, redirects });
        if (hop === maxRedirects) {
          return fail(rawUrl, url.href, 'Too many redirects', { status, headers, redirects });
        }
        let next: string;
        try {
          next = new URL(location, url.href).href;
        } catch {
          return fail(rawUrl, url.href, 'Invalid redirect target', { status, headers, redirects });
        }
        redirects.push(next);
        current = next;
        continue;
      }

      let buffer: Buffer;
      try {
        buffer = Buffer.from(await response.body());
      } catch (error) {
        return fail(rawUrl, url.href, `Response body could not be read: ${humanizeRequestError(errorMessage(error))}`, {
          status,
          headers,
          contentType,
          redirects,
        });
      }

      return {
        requestedUrl: rawUrl,
        finalUrl: url.href,
        ok: status >= 200 && status < 300,
        status,
        headers,
        contentType,
        buffer,
        blocked: false,
        redirects,
      };
    }

    return fail(rawUrl, current, 'Too many redirects', { redirects });
  }
}
