import net from 'node:net';
import { MAX_URL_LENGTH } from './constants.js';
import { ScanError } from './errors.js';
import type { TargetKind } from '../shared/types.js';

export interface ParsedTarget {
  rawInput: string;
  /** Candidate URLs in the order they should be tried. */
  candidates: string[];
  explicitScheme: boolean;
  scheme: 'http' | 'https';
  host: string;
  port: string;
  kind: TargetKind;
}

const SCHEME_WITH_SLASHES = /^([a-zA-Z][a-zA-Z0-9+.-]*):\/\//;
const ANY_SCHEME = /^([a-zA-Z][a-zA-Z0-9+.-]*):/;
const HOST_PORT = /^[^/?#\s]+:\d+(?:[/?#]|$)/;

/** Classify a hostname as a local address, an onion service, or a public domain. */
export function classifyHost(hostname: string): TargetKind {
  const host = hostname
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '');
  if (host.endsWith('.onion')) return 'onion';
  if (host === 'localhost' || host.endsWith('.localhost')) return 'local';
  const family = net.isIP(host);
  if (family === 4) return isLocalIpv4(host) ? 'local' : 'public';
  if (family === 6) return isLocalIpv6(host) ? 'local' : 'public';
  return 'public';
}

export function isLocalIpv4(ip: string): boolean {
  const parts = ip.split('.').map((part) => Number(part));
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
    return false;
  }
  const [a, b] = parts;
  if (a === 127) return true; // loopback
  if (a === 10) return true; // private
  if (a === 192 && b === 168) return true; // private
  if (a === 172 && b >= 16 && b <= 31) return true; // private
  if (a === 169 && b === 254) return true; // link-local
  if (a === 0) return true; // unspecified / "this" network
  return false;
}

function isLocalIpv6(ip: string): boolean {
  const lower = ip.toLowerCase();
  if (lower === '::1' || lower === '::') return true;
  if (lower.startsWith('fe8') || lower.startsWith('fe9') || lower.startsWith('fea') || lower.startsWith('feb')) {
    return true; // link-local fe80::/10
  }
  const first = parseInt(lower.split(':')[0] || '0', 16);
  return (first & 0xfe00) === 0xfc00; // unique local fc00::/7
}

function stripLeadingSlashes(value: string): string {
  return value.replace(/^\/+/, '');
}

function buildCandidate(protocol: 'http' | 'https', raw: string): string {
  return new URL(`${protocol}://${stripLeadingSlashes(raw)}`).href;
}

/**
 * Validate and normalize user input. With no scheme, returns https then http candidates.
 * Only http/https URLs are accepted; credentials in URLs are rejected.
 */
export function parseTargetInput(input: string): ParsedTarget {
  const raw = input.trim();
  if (!raw) throw new ScanError('EMPTY_INPUT', 'Paste a link to scan.');
  if (raw.length > MAX_URL_LENGTH) {
    throw new ScanError('URL_TOO_LONG', `That link is longer than ${MAX_URL_LENGTH} characters.`);
  }
  if (/\s/.test(raw)) {
    throw new ScanError('INVALID_URL', 'That does not look like a single web address (it contains spaces).');
  }

  const schemeWithSlashes = SCHEME_WITH_SLASHES.exec(raw);
  let explicitScheme = false;
  let protocol: 'http' | 'https' = 'https';

  if (schemeWithSlashes) {
    const scheme = schemeWithSlashes[1].toLowerCase();
    if (scheme !== 'http' && scheme !== 'https') {
      throw new ScanError(
        'UNSUPPORTED_SCHEME',
        `LinkPreview only scans http and https links. "${scheme}://" is not supported.`,
      );
    }
    explicitScheme = true;
    protocol = scheme;
  } else {
    const schemeOnly = ANY_SCHEME.exec(raw);
    const looksLikeHostPort = HOST_PORT.test(raw);
    if (schemeOnly && !looksLikeHostPort) {
      throw new ScanError(
        'UNSUPPORTED_SCHEME',
        `LinkPreview only scans http and https links. "${schemeOnly[1].toLowerCase()}:" links are not supported.`,
      );
    }
  }

  let url: URL;
  try {
    url = new URL(explicitScheme ? raw : `https://${stripLeadingSlashes(raw)}`);
  } catch {
    throw new ScanError('INVALID_URL', 'That does not look like a valid web address.');
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new ScanError('UNSUPPORTED_SCHEME', 'Only http and https links can be scanned.');
  }
  if (!url.hostname) throw new ScanError('INVALID_URL', 'The link has no hostname.');
  if (url.username || url.password) {
    throw new ScanError(
      'INVALID_URL',
      'Links containing a username or password are not supported. Remove the credentials and try again.',
    );
  }

  const hostNoBrackets = url.hostname.replace(/^\[|\]$/g, '');
  if (hostNoBrackets.length > 253) throw new ScanError('INVALID_URL', 'The hostname is too long.');
  const kind = classifyHost(hostNoBrackets);

  let candidates: string[];
  if (explicitScheme) {
    candidates = [url.href];
  } else {
    candidates = [buildCandidate('https', raw), buildCandidate('http', raw)];
  }

  return {
    rawInput: raw,
    candidates,
    explicitScheme,
    scheme: protocol,
    host: url.hostname,
    port: url.port,
    kind,
  };
}

export function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

export function safeUrl(value: string, base?: string): URL | null {
  try {
    return base ? new URL(value, base) : new URL(value);
  } catch {
    return null;
  }
}

export function originOf(value: string): string | null {
  const url = safeUrl(value);
  return url && (url.protocol === 'http:' || url.protocol === 'https:') ? url.origin : null;
}


/** Strip fragment and normalize trailing slash for comparing URLs heuristically. */
export function comparableUrl(value: string): string {
  const url = safeUrl(value);
  if (!url) return value.trim();
  url.hash = '';
  let text = url.href;
  if (text.endsWith('/') && url.pathname !== '/') text = text.slice(0, -1);
  return text;
}

export function sameComparableUrl(a: string, b: string): boolean {
  const norm = (value: string): string => {
    const stripped = comparableUrl(value).replace(/\/$/, '');
    return stripped;
  };
  return norm(a) === norm(b);
}

