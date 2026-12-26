// Local server contract tests: session info, scan endpoint validation, error mapping,
// serial scan queue, static UI allowlist, traversal defense and security headers.

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import net from 'node:net';
import { resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { ScanError } from '../../src/core/errors.js';
import type { ScanInput } from '../../src/core/scan.js';
import { createLinkPreviewServer, type LinkPreviewServer } from '../../src/server/app.js';
import type { ScanErrorPayload, ScanReport } from '../../src/shared/types.js';
import { makeStubReport, STUB_HOST } from '../helpers/report.js';

const WEB_ROOT = resolve('tests/fixtures/webroot');
const TEST_ENV: NodeJS.ProcessEnv = { LINKPREVIEW_TOR_SOCKS: 'socks5://127.0.0.1:1' };
const EXPECTED_CSP =
  "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'";
const MAX_BODY_BYTES = 16 * 1024;

interface RawResponse {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: Buffer;
  text: string;
}

type ScanImpl = (input: ScanInput, deps: { env: NodeJS.ProcessEnv }) => Promise<ScanReport>;

const defaultScan: ScanImpl = async (input) => makeStubReport(input);

let app: LinkPreviewServer;
let port = 0;
let scanCalls: { input: ScanInput; env: NodeJS.ProcessEnv }[] = [];
let scanImpl: ScanImpl = defaultScan;

before(async () => {
  app = createLinkPreviewServer({
    env: TEST_ENV,
    webRoot: WEB_ROOT,
    scan: async (input, deps) => {
      scanCalls.push({ input, env: deps.env });
      return scanImpl(input, deps);
    },
  });
  const info = await app.listen(0);
  port = info.port;
});

after(async () => {
  await app.close();
});

function request(
  path: string,
  options: { method?: string; headers?: Record<string, string>; body?: string | Buffer } = {},
): Promise<RawResponse> {
  return new Promise((resolveRequest, rejectRequest) => {
    const req = http.request(
      { host: '127.0.0.1', port, path, method: options.method ?? 'GET', headers: options.headers ?? {} },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          const body = Buffer.concat(chunks);
          resolveRequest({ status: res.statusCode ?? 0, headers: res.headers, body, text: body.toString('utf8') });
        });
      },
    );
    req.on('error', rejectRequest);
    req.end(options.body);
  });
}

function postJson(path: string, payload: unknown, contentType = 'application/json'): Promise<RawResponse> {
  return request(path, {
    method: 'POST',
    headers: { 'Content-Type': contentType },
    body: JSON.stringify(payload),
  });
}

function header(res: RawResponse, name: string): string {
  const value = res.headers[name.toLowerCase()];
  return Array.isArray(value) ? value.join(', ') : (value ?? '');
}

function errorOf(res: RawResponse): ScanErrorPayload {
  const parsed = JSON.parse(res.text) as { error?: ScanErrorPayload };
  assert.ok(parsed.error, `expected an error envelope, got ${res.text.slice(0, 120)}`);
  assert.equal(typeof parsed.error.code, 'string');
  assert.equal(typeof parsed.error.message, 'string');
  return parsed.error;
}

function assertSecurityHeaders(res: RawResponse): void {
  assert.equal(header(res, 'x-content-type-options'), 'nosniff');
  assert.equal(header(res, 'referrer-policy'), 'no-referrer');
  assert.equal(header(res, 'x-frame-options'), 'DENY');
  assert.equal(header(res, 'cross-origin-opener-policy'), 'same-origin');
  assert.equal(header(res, 'cross-origin-resource-policy'), 'same-origin');
  assert.match(header(res, 'permissions-policy'), /camera=\(\), microphone=\(\), geolocation=\(\), payment=\(\), usb=\(\)/);
  assert.equal(header(res, 'content-security-policy'), EXPECTED_CSP);
  assert.equal(header(res, 'cache-control'), 'no-store');
  assert.equal(header(res, 'access-control-allow-origin'), '');
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolveSleep) => setTimeout(resolveSleep, ms));
}

async function waitFor(predicate: () => boolean, label: string, timeoutMs = 5000): Promise<void> {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) assert.fail(`timed out waiting for ${label}`);
    await sleep(5);
  }
}

// ---------------------------------------------------------------------------------------- session

test('GET /api/session reports Tor status and limits with security headers', async () => {
  const res = await request('/api/session');
  assert.equal(res.status, 200);
  assert.equal(header(res, 'content-type'), 'application/json; charset=utf-8');
  assert.equal(header(res, 'content-length'), String(res.body.byteLength));
  assertSecurityHeaders(res);

  const session = JSON.parse(res.text) as {
    tor: { available: boolean; proxy: string | null; checked: string[]; message: string };
    limits: { maxUrlLength: number; scanTimeoutMs: number; thirdPartyDefault: string };
  };
  assert.equal(session.tor.available, false);
  assert.equal(session.tor.proxy, null);
  assert.deepEqual(session.tor.checked, ['127.0.0.1:1']);
  assert.match(session.tor.message, /Tor's SOCKS proxy is not reachable at 127\.0\.0\.1:1 \(set by LINKPREVIEW_TOR_SOCKS\)/);
  assert.match(session.tor.message, /No request was sent for this \.onion address\./);
  assert.deepEqual(session.limits, { maxUrlLength: 2048, scanTimeoutMs: 90_000, thirdPartyDefault: 'blocked' });
});

test('session endpoint rejects methods other than GET', async () => {
  for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) {
    const res = await request('/api/session', { method });
    assert.equal(res.status, 405, method);
    assert.equal(header(res, 'allow'), 'GET');
    assert.equal(header(res, 'content-type'), 'application/json; charset=utf-8');
    const error = errorOf(res);
    assert.equal(error.code, 'METHOD_NOT_ALLOWED');
    assert.equal(error.message, 'Use GET /api/session.');
    assert.equal(error.details, undefined);
  }
});

test('unknown API routes return a JSON 404 envelope', async () => {
  for (const [method, path] of [
    ['GET', '/api/nope'],
    ['POST', '/api/unknown/route'],
    ['GET', '/api/'],
    ['DELETE', '/api/scan/extra'],
  ] as const) {
    const res = await request(path, { method });
    assert.equal(res.status, 404, `${method} ${path}`);
    assertSecurityHeaders(res);
    const error = errorOf(res);
    assert.equal(error.code, 'NOT_FOUND');
    assert.equal(error.message, 'Unknown API route.');
  }
});

// ----------------------------------------------------------------------------------- scan endpoint

test('scan endpoint requires POST and an application/json content type', async () => {
  const get = await request('/api/scan');
  assert.equal(get.status, 405);
  assert.equal(header(get, 'allow'), 'POST');
  const getError = errorOf(get);
  assert.equal(getError.code, 'METHOD_NOT_ALLOWED');
  assert.equal(getError.message, 'Use POST /api/scan.');

  scanCalls = [];
  const missingType = await request('/api/scan', { method: 'POST', body: '{"url":"https://stub.example/"}' });
  assert.equal(missingType.status, 415);
  assert.equal(errorOf(missingType).code, 'UNSUPPORTED_MEDIA_TYPE');
  assert.equal(errorOf(missingType).message, 'Send Content-Type: application/json.');

  const textType = await request('/api/scan', {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain' },
    body: '{"url":"https://stub.example/"}',
  });
  assert.equal(textType.status, 415);
  assert.equal(errorOf(textType).code, 'UNSUPPORTED_MEDIA_TYPE');
  assert.equal(scanCalls.length, 0);

  // Parameters such as charset are accepted.
  const withCharset = await request('/api/scan', {
    method: 'POST',
    headers: { 'Content-Type': 'Application/JSON; charset=utf-8' },
    body: JSON.stringify({ url: 'https://stub.example/' }),
  });
  assert.equal(withCharset.status, 200);
  assert.equal(scanCalls.length, 1);
});

test('scan request validation rejects malformed bodies before scanning', async () => {
  scanCalls = [];
  const cases: { payload: string | null; status: number; code: string; message?: RegExp }[] = [
    { payload: '{not json', status: 400, code: 'BAD_JSON', message: /valid JSON/ },
    { payload: null, status: 400, code: 'BAD_REQUEST', message: /JSON object/ },
    { payload: '[]', status: 400, code: 'BAD_REQUEST', message: /JSON object/ },
    { payload: '"just a string"', status: 400, code: 'BAD_REQUEST', message: /JSON object/ },
    { payload: 'null', status: 400, code: 'BAD_REQUEST', message: /JSON object/ },
    { payload: '{}', status: 400, code: 'BAD_REQUEST', message: /"url" field must be a string/ },
    { payload: '{"url":42}', status: 400, code: 'BAD_REQUEST', message: /"url" field must be a string/ },
    { payload: '{"url":"https://stub.example/","allowThirdParty":"yes"}', status: 400, code: 'BAD_REQUEST', message: /"allowThirdParty" field must be true or false/ },
    { payload: '{"url":"   "}', status: 400, code: 'EMPTY_INPUT', message: /Paste a link/ },
    { payload: '{"url":"ftp://example.com/file"}', status: 400, code: 'UNSUPPORTED_SCHEME', message: /http and https/ },
    { payload: '{"url":"not a url"}', status: 400, code: 'INVALID_URL', message: /spaces/ },
    { payload: '{"url":"https://example.com/","allowThirdParty":null}', status: 400, code: 'BAD_REQUEST', message: /"allowThirdParty"/ },
  ];

  for (const { payload, status, code, message } of cases) {
    const res = await request('/api/scan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      ...(payload === null ? {} : { body: payload }),
    });
    assert.equal(res.status, status, String(payload));
    const error = errorOf(res);
    assert.equal(error.code, code, String(payload));
    if (message) assert.match(error.message, message, String(payload));
  }
  assert.equal(scanCalls.length, 0);
});

test('request bodies are capped at exactly 16 KiB', async () => {
  scanCalls = [];
  const base = JSON.stringify({ url: 'https://stub.example/' });
  const baseBytes = Buffer.byteLength(base);

  const exact = base + ' '.repeat(MAX_BODY_BYTES - baseBytes);
  assert.equal(Buffer.byteLength(exact), MAX_BODY_BYTES);
  const accepted = await request('/api/scan', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: exact,
  });
  assert.equal(accepted.status, 200);
  assert.equal(scanCalls.length, 1);

  const tooBig = base + ' '.repeat(MAX_BODY_BYTES - baseBytes + 1);
  const rejected = await request('/api/scan', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: tooBig,
  });
  assert.equal(rejected.status, 413);
  const error = errorOf(rejected);
  assert.equal(error.code, 'BODY_TOO_LARGE');
  assert.equal(error.message, 'Request body is larger than 16384 bytes.');
  assert.equal(scanCalls.length, 1);
});

test('successful scans receive the parsed input and server env, and return the report verbatim', async () => {
  scanCalls = [];
  scanImpl = defaultScan;

  const res = await postJson('/api/scan', { url: 'https://stub.example/', allowThirdParty: true });
  assert.equal(res.status, 200);
  assert.equal(header(res, 'content-type'), 'application/json; charset=utf-8');
  assertSecurityHeaders(res);
  const report = JSON.parse(res.text) as ScanReport;
  assert.deepEqual(report, makeStubReport({ url: 'https://stub.example/', allowThirdParty: true }));
  assert.equal(report.target.host, STUB_HOST);
  assert.equal(report.target.thirdPartyAllowed, true);

  assert.equal(scanCalls.length, 1);
  assert.deepEqual(scanCalls[0]?.input, { url: 'https://stub.example/', allowThirdParty: true });
  assert.equal(scanCalls[0]?.env, TEST_ENV);

  // allowThirdParty is optional and defaults to false.
  const res2 = await postJson('/api/scan', { url: 'https://stub.example/other' });
  assert.equal(res2.status, 200);
  assert.deepEqual(scanCalls[1]?.input, { url: 'https://stub.example/other', allowThirdParty: false });
  const report2 = JSON.parse(res2.text) as ScanReport;
  assert.equal(report2.target.thirdPartyAllowed, false);
  assert.equal(report2.target.finalUrl, 'https://stub.example/other');

  const res3 = await postJson('/api/scan', { url: 'https://stub.example/', allowThirdParty: false }, 'application/json; charset=utf-8');
  assert.equal(res3.status, 200);
  assert.deepEqual(scanCalls[2]?.input, { url: 'https://stub.example/', allowThirdParty: false });
});

test('ScanError codes map to their HTTP statuses and keep their details', async () => {
  const cases: [string, number][] = [
    ['EMPTY_INPUT', 400],
    ['URL_TOO_LONG', 400],
    ['TOR_UNAVAILABLE', 422],
    ['UNREACHABLE', 502],
    ['SCAN_TIMEOUT', 504],
    ['BROWSER_UNAVAILABLE', 500],
    ['SCAN_FAILED', 500],
  ];
  try {
    for (const [code, status] of cases) {
      scanImpl = async () => {
        throw new ScanError(code as ConstructorParameters<typeof ScanError>[0], `failure: ${code}`, { code, checked: ['127.0.0.1:1'] });
      };
      const res = await postJson('/api/scan', { url: 'https://stub.example/' });
      assert.equal(res.status, status, code);
      assertSecurityHeaders(res);
      const error = errorOf(res);
      assert.equal(error.code, code);
      assert.equal(error.message, `failure: ${code}`);
      assert.deepEqual(error.details, { code, checked: ['127.0.0.1:1'] });
    }

    scanImpl = async () => {
      throw new ScanError('SCAN_FAILED', 'without details');
    };
    const withoutDetails = await postJson('/api/scan', { url: 'https://stub.example/' });
    assert.equal(withoutDetails.status, 500);
    assert.equal(errorOf(withoutDetails).details, undefined);
    assert.equal('details' in errorOf(withoutDetails), false);

    scanImpl = async () => {
      throw new Error('kaboom');
    };
    const unexpected = await postJson('/api/scan', { url: 'https://stub.example/' });
    assert.equal(unexpected.status, 500);
    const unexpectedError = errorOf(unexpected);
    assert.equal(unexpectedError.code, 'SCAN_FAILED');
    assert.equal(unexpectedError.message, 'Unexpected server error: kaboom');

    scanImpl = async () => {
      throw 'plain failure';
    };
    const nonError = await postJson('/api/scan', { url: 'https://stub.example/' });
    assert.equal(nonError.status, 500);
    assert.equal(errorOf(nonError).message, 'Unexpected server error: plain failure');
  } finally {
    scanImpl = defaultScan;
  }
});

test('scans are queued: at most one runs at a time and order is preserved', async () => {
  const gates: (() => void)[] = [];
  const events: string[] = [];
  let active = 0;
  let maxActive = 0;
  let activeAtRequest = 0;

  scanCalls = [];
  scanImpl = async (input) => {
    active += 1;
    maxActive = Math.max(maxActive, active);
    events.push(`start:${input.url}`);
    await new Promise<void>((resolveGate) => gates.push(resolveGate));
    active -= 1;
    events.push(`end:${input.url}`);
    return makeStubReport(input);
  };

  const releaseNext = (): void => {
    const gate = gates.shift();
    assert.ok(gate, 'expected a pending scan to release');
    gate();
  };

  try {
    const urls = ['https://queue.test/one', 'https://queue.test/two', 'https://queue.test/three'];
    const pending = urls.map((url) => postJson('/api/scan', { url }));
    await waitFor(() => gates.length === 1, 'the first scan to start');
    await sleep(40);
    assert.equal(gates.length, 1, 'the second scan must wait for the first');
    assert.equal(active, 1);
    assert.equal(activeAtRequest, 0);

    releaseNext();
    await waitFor(() => gates.length === 1, 'the second scan to start');
    await sleep(20);
    assert.equal(active, 1, 'still only one scan at a time');

    releaseNext();
    await waitFor(() => gates.length === 1, 'the third scan to start');
    await sleep(20);
    assert.equal(active, 1);

    releaseNext();
    const responses = await Promise.all(pending);
    actualLoop: for (let index = 0; index < responses.length; index += 1) {
      const res = responses[index]!;
      assert.equal(res.status, 200);
      const report = JSON.parse(res.text) as ScanReport;
      assert.equal(report.target.input, urls[index]);
      activeAtRequest += 1;
    }
    assert.equal(activeAtRequest, 3);
    assert.equal(maxActive, 1);
    assert.deepEqual(events, [
      'start:https://queue.test/one',
      'end:https://queue.test/one',
      'start:https://queue.test/two',
      'end:https://queue.test/two',
      'start:https://queue.test/three',
      'end:https://queue.test/three',
    ]);
    assert.deepEqual(scanCalls.map((call) => call.input.url), urls);
  } finally {
    scanImpl = defaultScan;
  }
});

test('a failing scan does not block the scans queued behind it', async () => {
  scanCalls = [];
  scanImpl = async (input) => {
    if (input.url.includes('fail')) throw new ScanError('UNREACHABLE', `could not load ${input.url}`);
    return makeStubReport(input);
  };
  try {
    const urls = [
      'https://queue.test/fail-1',
      'https://queue.test/ok-2',
      'https://queue.test/fail-3',
      'https://queue.test/ok-4',
    ];
    const responses = await Promise.all(urls.map((url) => postJson('/api/scan', { url })));
    assert.deepEqual(responses.map((res) => res.status), [502, 200, 502, 200]);
    assert.equal(errorOf(responses[0]!).code, 'UNREACHABLE');
    assert.equal(errorOf(responses[0]!).message, 'could not load https://queue.test/fail-1');
    assert.equal((JSON.parse(responses[1]!.text) as ScanReport).target.input, urls[1]);
    assert.equal(errorOf(responses[2]!).message, 'could not load https://queue.test/fail-3');
    assert.equal((JSON.parse(responses[3]!.text) as ScanReport).target.input, urls[3]);
    assert.deepEqual(scanCalls.map((call) => call.input.url), urls);
  } finally {
    scanImpl = defaultScan;
  }
});

// ---------------------------------------------------------------------------------- static web UI

test('static UI files are served with the strict security headers', async () => {
  const indexHtml = readFileSync(resolve(WEB_ROOT, 'index.html'), 'utf8');
  const cases: { path: string; type: string; body: string; contentType: string }[] = [
    { path: '/', type: 'html', body: indexHtml, contentType: 'text/html; charset=utf-8' },
    { path: '/index.html', type: 'html', body: indexHtml, contentType: 'text/html; charset=utf-8' },
    { path: '/assets/site.css', type: 'css', body: 'margin: 0', contentType: 'text/css; charset=utf-8' },
    { path: '/assets/app.js', type: 'js', body: 'fixtureScript', contentType: 'text/javascript; charset=utf-8' },
    { path: '/assets/app.js?v=2', type: 'js', body: 'fixtureScript', contentType: 'text/javascript; charset=utf-8' },
    { path: '/nested/page.html', type: 'html', body: 'Nested fixture page', contentType: 'text/html; charset=utf-8' },
  ];
  for (const item of cases) {
    const res = await request(item.path);
    assert.equal(res.status, 200, item.path);
    assert.equal(header(res, 'content-type'), item.contentType, item.path);
    assert.equal(header(res, 'content-length'), String(res.body.byteLength), item.path);
    assertSecurityHeaders(res);
    if (item.path === '/') assert.equal(res.text, indexHtml);
    else assert.ok(res.text.includes(item.body), item.path);
  }
});

test('HEAD returns headers without a body', async () => {
  const get = await request('/assets/app.js');
  const head = await request('/assets/app.js', { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(head.body.byteLength, 0);
  assert.equal(header(head, 'content-length'), String(get.body.byteLength));
  assert.equal(header(head, 'content-type'), 'text/javascript; charset=utf-8');
  assert.equal(header(head, 'content-security-policy'), EXPECTED_CSP);

  const headRoot = await request('/', { method: 'HEAD' });
  assert.equal(headRoot.status, 200);
  assert.equal(headRoot.body.byteLength, 0);
  assert.equal(header(headRoot, 'content-type'), 'text/html; charset=utf-8');
  assert.equal(header(headRoot, 'content-length'), String((await request('/')).body.byteLength));
});

test('static paths reject methods other than GET and HEAD', async () => {
  for (const [method, path] of [
    ['POST', '/'],
    ['PUT', '/assets/app.js'],
    ['DELETE', '/nested/page.html'],
    ['PATCH', '/index.html'],
  ] as const) {
    const res = await request(path, { method });
    assert.equal(res.status, 405, `${method} ${path}`);
    assert.equal(header(res, 'allow'), 'GET, HEAD');
    const error = errorOf(res);
    assert.equal(error.code, 'METHOD_NOT_ALLOWED');
    assert.equal(error.message, 'Only GET and HEAD are supported for static files.');
  }
});

test('static allowlist hides files with other extensions and missing files', async () => {
  // The hidden files exist on disk, proving the allowlist (not a missing file) causes the 404.
  assert.equal(existsSync(resolve(WEB_ROOT, 'secret.txt')), true);
  assert.equal(existsSync(resolve(WEB_ROOT, 'data.json')), true);

  for (const path of ['/secret.txt', '/data.json', '/missing.html', '/assets/', '/assets', '/favicon.ico', '/nested']) {
    const res = await request(path);
    assert.equal(res.status, 404, path);
    assert.equal(header(res, 'content-type'), 'application/json; charset=utf-8');
    const error = errorOf(res);
    assert.equal(error.code, 'NOT_FOUND');
    assert.equal(error.message, 'Not found.');
    assert.equal(res.text.includes('top secret'), false);
  }
});

test('traversal and malformed paths cannot escape the web root', async () => {
  const packageJson = readFileSync(resolve('package.json'), 'utf8');
  const secret = readFileSync(resolve(WEB_ROOT, 'secret.txt'), 'utf8').trim();
  const attacks = [
    '/../package.json',
    '/%2e%2e/package.json',
    '/%2e%2e%2fpackage.json',
    '/..%2fpackage.json',
    '/assets/../../package.json',
    '/assets/..%2f..%2fpackage.json',
    '/assets/%2e%2e/%2e%2e/package.json',
    '/assets/%2e%2e%2f%2e%2e%2fpackage.json',
    '/assets/..%5c..%5cpackage.json',
    '/%252e%252e/package.json',
    '/assets/%00.css',
    '/%E0%A4%A.css',
    '/assets/%2e%2e/index.html',
    '/assets/..%5cindex.html',
    '/assets%5c..%5cindex.html',
    '/secret.txt%00.html',
    '/..%2f..%2fsecret.txt',
  ];
  for (const path of attacks) {
    const res = await request(path);
    assert.equal(res.status, 404, path);
    assert.equal(errorOf(res).code, 'NOT_FOUND', path);
    assert.equal(res.text.includes('"name": "linkpreview"'), false, path);
    assert.equal(res.text.includes(packageJson.slice(0, 40)), false, path);
    assert.equal(res.text.includes(secret), false, path);
  }
  // The server keeps working normally after hostile paths.
  const after = await request('/');
  assert.equal(after.status, 200);
});

// ------------------------------------------------------------------------------------ listen/close

test('server binds 127.0.0.1 only and reports its URL', async () => {
  const address = app.server.address() as AddressInfo;
  assert.equal(address.address, '127.0.0.1');
  assert.equal(address.port, port);
  assert.ok(port > 0);

  const ephemeral = createLinkPreviewServer({ env: { LINKPREVIEW_PORT: '0' }, webRoot: WEB_ROOT, scan: defaultScan });
  try {
    const info = await ephemeral.listen();
    assert.equal(info.host, '127.0.0.1');
    assert.ok(info.port > 0);
    assert.equal(info.url, `http://127.0.0.1:${info.port}/`);
    assert.equal((ephemeral.server.address() as AddressInfo).address, '127.0.0.1');
  } finally {
    await ephemeral.close();
  }

  const fromPortEnv = createLinkPreviewServer({ env: { PORT: '0' }, webRoot: WEB_ROOT, scan: defaultScan });
  try {
    const info = await fromPortEnv.listen();
    assert.ok(info.port > 0);
    assert.equal(info.url, `http://127.0.0.1:${info.port}/`);
  } finally {
    await fromPortEnv.close();
  }
});

test('a busy port produces an actionable error and close() is safe to call twice', async () => {
  const blocker = net.createServer();
  await new Promise<void>((resolveListen) => blocker.listen(0, '127.0.0.1', () => resolveListen()));
  const busyPort = (blocker.address() as AddressInfo).port;

  const second = createLinkPreviewServer({ env: {}, webRoot: WEB_ROOT, scan: defaultScan });
  try {
    await assert.rejects(
      second.listen(busyPort),
      new RegExp(`^Error: Port ${busyPort} on 127\\.0\\.0\\.1 is already in use\\. Stop the other process or set LINKPREVIEW_PORT to a free port\\.$`),
    );
  } finally {
    await new Promise<void>((resolveClose) => blocker.close(() => resolveClose()));
    await second.close();
    await second.close();
  }

  const neverListened = createLinkPreviewServer({ env: {}, webRoot: WEB_ROOT, scan: defaultScan });
  await neverListened.close();
});
