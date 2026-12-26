import net from 'node:net';
import { ScanError } from './errors.js';

export interface TorEndpoint {
  host: string;
  port: number;
}

export interface TorConfig {
  endpoints: TorEndpoint[];
  configured: boolean;
  source: string | null;
}

export interface TorStatus {
  available: boolean;
  proxy: string | null;
  endpoint: TorEndpoint | null;
  checked: string[];
  message: string;
}

export const DEFAULT_TOR_ENDPOINTS: TorEndpoint[] = [
  { host: '127.0.0.1', port: 9050 },
  { host: '127.0.0.1', port: 9150 },
];

export function formatEndpoint(endpoint: TorEndpoint): string {
  const host = endpoint.host.includes(':') && !endpoint.host.startsWith('[') ? `[${endpoint.host}]` : endpoint.host;
  return `socks5://${host}:${endpoint.port}`;
}

function parseProxyValue(value: string): TorEndpoint | null {
  const raw = value.trim();
  if (!raw) return null;
  let host = '';
  let port = 9050;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) {
    try {
      const url = new URL(raw);
      if (!/^socks5h?:$/i.test(url.protocol)) return null;
      host = url.hostname.replace(/^\[|\]$/g, '');
      if (url.port) port = Number(url.port);
      if (!host) return null;
    } catch {
      return null;
    }
  } else {
    const bracketed = /^\[([^\]]+)\](?::(\d+))?$/.exec(raw);
    const hostPort = /^([^:\s]+):(\d+)$/.exec(raw);
    if (bracketed) {
      host = bracketed[1] ?? '';
      if (bracketed[2]) port = Number(bracketed[2]);
    } else if (hostPort) {
      host = hostPort[1] ?? '';
      port = Number(hostPort[2]);
    } else if (/^[^\s:]+$/.test(raw)) {
      host = raw;
    } else if (/^[0-9a-fA-F:]+$/.test(raw) && (raw.match(/:/g)?.length ?? 0) >= 2) {
      host = raw; // bare IPv6 such as ::1
    } else {
      return null;
    }
  }
  if (!host || !Number.isInteger(port) || port < 1 || port > 65535) return null;
  return { host, port };
}

/** Env LINKPREVIEW_TOR_SOCKS (or TOR_SOCKS) overrides the default 9050/9150 local endpoints. */
export function torConfigFromEnv(env: NodeJS.ProcessEnv = process.env): TorConfig {
  for (const name of ['LINKPREVIEW_TOR_SOCKS', 'TOR_SOCKS']) {
    const value = env[name];
    if (value && value.trim()) {
      const endpoint = parseProxyValue(value);
      if (endpoint) {
        return { endpoints: [endpoint], configured: true, source: name };
      }
    }
  }
  return { endpoints: DEFAULT_TOR_ENDPOINTS.map((endpoint) => ({ ...endpoint })), configured: false, source: null };
}

export function probeTcp(host: string, port: number, timeoutMs = 450): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port });
    let settled = false;
    const finish = (result: boolean): void => {
      if (settled) return;
      settled = true;
      socket.removeAllListeners();
      socket.destroy();
      resolve(result);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
  });
}

/** Check whether a local Tor SOCKS proxy is accepting connections. Never sends application data. */
export async function detectTor(env: NodeJS.ProcessEnv = process.env, timeoutMs = 450): Promise<TorStatus> {
  const config = torConfigFromEnv(env);
  const checked: string[] = [];
  for (const endpoint of config.endpoints) {
    const label = `${endpoint.host}:${endpoint.port}`;
    checked.push(label);
    const reachable = await probeTcp(endpoint.host, endpoint.port, timeoutMs);
    if (reachable) {
      const proxy = formatEndpoint(endpoint);
      return {
        available: true,
        proxy,
        endpoint,
        checked,
        message: `Tor SOCKS proxy reachable at ${proxy}. All .onion requests and their DNS go through it.`,
      };
    }
  }
  const sourceNote = config.source ? ` (set by ${config.source})` : '';
  return {
    available: false,
    proxy: null,
    endpoint: null,
    checked,
    message:
      `Tor's SOCKS proxy is not reachable at ${checked.join(' or ')}${sourceNote}. ` +
      'Start Tor (or Tor Browser, which listens on 9150) and try again. No request was sent for this .onion address.',
  };
}

export function torUnavailableError(status: TorStatus): ScanError {
  return new ScanError('TOR_UNAVAILABLE', status.message, { checked: status.checked });
}
