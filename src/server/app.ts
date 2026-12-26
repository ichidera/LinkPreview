import { readFile } from 'node:fs/promises';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import { dirname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BINDS, DEFAULT_PORT, MAX_URL_LENGTH, SCAN_TIMEOUT_MS } from '../core/constants.js';
import { ScanError, errorMessage } from '../core/errors.js';
import { runScan, type ScanInput } from '../core/scan.js';
import { detectTor } from '../core/tor.js';
import { parseTargetInput } from '../core/url.js';
import type { ScanErrorPayload, ScanReport, SessionInfo } from '../shared/types.js';

export interface AppOptions {
  env?: NodeJS.ProcessEnv;
  /** Directory containing the built web UI (defaults to dist/web/web next to this module). */
  webRoot?: string;
  /** Override the scan function in tests. */
  scan?: (input: ScanInput, deps: { env: NodeJS.ProcessEnv }) => Promise<ScanReport>;
}

export interface ListenInfo {
  host: string;
  port: number;
  url: string;
}

export interface LinkPreviewServer {
  readonly server: http.Server;
  listen(port?: number): Promise<ListenInfo>;
  close(): Promise<void>;
}

const DEFAULT_WEB_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../web/web');
const MAX_BODY_BYTES = 16 * 1024;
const ALLOWED_STATIC_EXTENSIONS: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
};
const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'Content-Security-Policy':
    "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
  'Cache-Control': 'no-store',
};

class HttpError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly details?: unknown) {
    super(message);
  }
}

function sendJson(res: ServerResponse, status: number, payload: unknown, extraHeaders: Record<string, string> = {}): void {
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': String(body.length),
    ...extraHeaders,
  });
  res.end(body);
}

function sendError(res: ServerResponse, status: number, error: ScanErrorPayload, extraHeaders: Record<string, string> = {}): void {
  sendJson(res, status, { error }, extraHeaders);
}

function readJsonBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolveBody, rejectBody) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let settled = false;
    const fail = (status: number, code: string, message: string): void => {
      if (settled) return;
      settled = true;
      rejectBody(new HttpError(status, code, message));
    };
    req.on('data', (chunk: Buffer | string) => {
      if (settled) return;
      const buffer = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
      size += buffer.byteLength;
      if (size > MAX_BODY_BYTES) {
        req.resume();
        fail(413, 'BODY_TOO_LARGE', `Request body is larger than ${MAX_BODY_BYTES} bytes.`);
        return;
      }
      chunks.push(buffer);
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      const text = Buffer.concat(chunks).toString('utf8').trim();
      if (!text) {
        resolveBody(null);
        return;
      }
      try {
        resolveBody(JSON.parse(text) as unknown);
      } catch {
        rejectBody(new HttpError(400, 'BAD_JSON', 'Request body must be valid JSON.'));
      }
    });
    req.on('error', (error) => {
      if (settled) return;
      settled = true;
      rejectBody(new HttpError(400, 'BAD_REQUEST', `Request could not be read: ${errorMessage(error)}`));
    });
  });
}

function parseScanRequest(body: unknown): ScanInput {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, 'BAD_REQUEST', 'Send a JSON object like {"url": "example.com", "allowThirdParty": false}.');
  }
  const record = body as Record<string, unknown>;
  if (typeof record.url !== 'string') {
    throw new HttpError(400, 'BAD_REQUEST', 'The "url" field must be a string.');
  }
  if (record.allowThirdParty !== undefined && typeof record.allowThirdParty !== 'boolean') {
    throw new HttpError(400, 'BAD_REQUEST', 'The "allowThirdParty" field must be true or false.');
  }
  // Reject invalid input before queueing a scan (parseTargetInput throws ScanError with proper codes).
  parseTargetInput(record.url);
  return { url: record.url, allowThirdParty: record.allowThirdParty === true };
}

function staticFilePath(webRoot: string, pathname: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  const relative = decoded === '/' ? '/index.html' : decoded;
  if (relative.includes('\0') || relative.includes('\\') || relative.includes('..')) return null;
  const dot = relative.lastIndexOf('.');
  if (dot < 0) return null;
  const extension = relative.slice(dot).toLowerCase();
  if (!(extension in ALLOWED_STATIC_EXTENSIONS)) return null;
  if (!/^\/[A-Za-z0-9._/-]+$/.test(relative)) return null;
  const filePath = resolve(webRoot, `.${relative}`);
  const rootWithSep = webRoot.endsWith(sep) ? webRoot : `${webRoot}${sep}`;
  return filePath.startsWith(rootWithSep) ? filePath : null;
}

async function serveStatic(webRoot: string, req: IncomingMessage, res: ServerResponse, pathname: string): Promise<void> {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendError(res, 405, { code: 'METHOD_NOT_ALLOWED', message: 'Only GET and HEAD are supported for static files.' }, { Allow: 'GET, HEAD' });
    return;
  }
  const filePath = staticFilePath(webRoot, pathname);
  if (!filePath) {
    sendError(res, 404, { code: 'NOT_FOUND', message: 'Not found.' });
    return;
  }
  let body: Buffer;
  try {
    body = await readFile(filePath);
  } catch {
    sendJson(res, 404, { error: { code: 'NOT_FOUND', message: 'Not found.' } });
    return;
  }
  const extension = filePath.slice(filePath.lastIndexOf('.')).toLowerCase();
  res.writeHead(200, {
    ...SECURITY_HEADERS,
    'Content-Type': ALLOWED_STATIC_EXTENSIONS[extension] ?? 'application/octet-stream',
    'Content-Length': String(body.length),
  });
  res.end(req.method === 'HEAD' ? undefined : body);
}

function parsePort(value: number | undefined, env: NodeJS.ProcessEnv): number {
  if (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 65535) return value;
  const raw = env.LINKPREVIEW_PORT ?? env.PORT;
  if (raw !== undefined && raw.trim() !== '') {
    const parsed = Number(raw);
    if (Number.isInteger(parsed) && parsed >= 0 && parsed <= 65535) return parsed;
  }
  return DEFAULT_PORT;
}

/** Create the local HTTP app: static UI files plus /api/session and /api/scan. Bind it to 127.0.0.1 only. */
export function createLinkPreviewServer(options: AppOptions = {}): LinkPreviewServer {
  const env = options.env ?? process.env;
  const webRoot = resolve(options.webRoot ?? DEFAULT_WEB_ROOT);
  const scan = options.scan ?? runScan;

  // One scan at a time: Playwright uses noticeable local memory/CPU, and queued scans keep reports ordered.
  let queue: Promise<unknown> = Promise.resolve();
  const enqueue = <T>(task: () => Promise<T>): Promise<T> => {
    const run = queue.then(task, task);
    queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  };

  const handleSession = async (res: ServerResponse): Promise<void> => {
    const tor = await detectTor(env);
    const session: SessionInfo = {
      tor: {
        available: tor.available,
        proxy: tor.proxy,
        checked: tor.checked,
        message: tor.message,
      },
      limits: {
        maxUrlLength: MAX_URL_LENGTH,
        scanTimeoutMs: SCAN_TIMEOUT_MS,
        thirdPartyDefault: 'blocked',
      },
    };
    sendJson(res, 200, session);
  };

  const handleScan = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const contentType = (req.headers['content-type'] ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
    if (contentType !== 'application/json') {
      sendError(res, 415, { code: 'UNSUPPORTED_MEDIA_TYPE', message: 'Send Content-Type: application/json.' });
      // Drain the body so the connection can be reused.
      req.resume();
      return;
    }
    const body = await readJsonBody(req);
    const input = parseScanRequest(body);
    const report = await enqueue(() => scan(input, { env }));
    sendJson(res, 200, report);
  };

  const server = http.createServer((req, res) => {
    void (async () => {
      try {
        const method = (req.method ?? 'GET').toUpperCase();
        const rawTarget = req.url ?? '/';
        const parsed = new URL(rawTarget, 'http://127.0.0.1');
        const pathname = parsed.pathname;
        if (pathname === '/api/session') {
          if (method !== 'GET') {
            sendError(res, 405, { code: 'METHOD_NOT_ALLOWED', message: 'Use GET /api/session.' }, { Allow: 'GET' });
            return;
          }
          await handleSession(res);
          return;
        }
        if (pathname === '/api/scan') {
          if (method !== 'POST') {
            sendError(res, 405, { code: 'METHOD_NOT_ALLOWED', message: 'Use POST /api/scan.' }, { Allow: 'POST' });
            return;
          }
          await handleScan(req, res);
          return;
        }
        if (pathname.startsWith('/api/')) {
          sendError(res, 404, { code: 'NOT_FOUND', message: 'Unknown API route.' });
          return;
        }
        // Validate the raw path, not the URL-normalized one: `new URL()` collapses `%2e%2e` into `..`
        // and would turn a traversal attempt into a quiet 200 for the rewritten file.
        const rawPathname = rawTarget.startsWith('/') ? (rawTarget.split(/[?#]/, 1)[0] ?? '/') : pathname;
        await serveStatic(webRoot, req, res, rawPathname);
      } catch (error) {
        if (res.headersSent) {
          res.end();
          return;
        }
        if (error instanceof ScanError) {
          sendError(res, error.httpStatus, { code: error.code, message: error.message, ...(error.details !== undefined ? { details: error.details } : {}) });
          return;
        }
        if (error instanceof HttpError) {
          sendError(res, error.status, { code: error.code, message: error.message, ...(error.details !== undefined ? { details: error.details } : {}) });
          return;
        }
        sendError(res, 500, { code: 'SCAN_FAILED', message: `Unexpected server error: ${errorMessage(error)}` });
      }
    })();
  });

  server.on('clientError', (_error, socket) => {
    if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
  });

  return {
    server,
    listen(port) {
      const wanted = parsePort(port, env);
      return new Promise<ListenInfo>((resolveListen, rejectListen) => {
        const onError = (error: NodeJS.ErrnoException): void => {
          const message =
            error.code === 'EADDRINUSE'
              ? `Port ${wanted} on ${BINDS} is already in use. Stop the other process or set LINKPREVIEW_PORT to a free port.`
              : `Could not start the local server on ${BINDS}:${wanted}: ${error.message}`;
          rejectListen(new Error(message));
        };
        server.once('error', onError);
        server.listen(wanted, BINDS, () => {
          server.removeListener('error', onError);
          const address = server.address();
          const actualPort = typeof address === 'object' && address ? address.port : wanted;
          resolveListen({ host: BINDS, port: actualPort, url: `http://${BINDS}:${actualPort}/` });
        });
      });
    },
    close() {
      return new Promise<void>((resolveClose) => {
        if (!server.listening) {
          resolveClose();
          return;
        }
        server.close(() => resolveClose());
        // Do not let idle keep-alive sockets hold shutdown open.
        server.closeIdleConnections?.();
      });
    },
  };
}
