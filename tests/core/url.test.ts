import assert from 'node:assert/strict';
import test from 'node:test';
import { ScanError } from '../../src/core/errors.js';
import {
  classifyHost,
  comparableUrl,
  isHttpUrl,
  isLocalIpv4,
  originOf,
  parseTargetInput,
  safeUrl,
  sameComparableUrl,
} from '../../src/core/url.js';

function expectScanError(action: () => unknown, code: string, httpStatus: number): ScanError {
  try {
    action();
  } catch (error) {
    assert.ok(error instanceof ScanError, `expected ScanError, got ${String(error)}`);
    assert.equal(error.code, code);
    assert.equal(error.httpStatus, httpStatus);
    return error;
  }
  assert.fail(`expected a ${code} ScanError to be thrown`);
}

test('classifyHost separates local, onion and public hosts', () => {
  for (const host of [
    'localhost',
    'LOCALHOST',
    'localhost.',
    'app.localhost',
    '127.0.0.1',
    '127.42.0.9',
    '10.0.0.1',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.0.1',
    '169.254.10.20',
    '0.0.0.0',
    '::1',
    '[::1]',
    '::',
    'fe80::1',
    'febf::1',
    'fc00::1',
    'fd12:3456:789a::1',
  ]) {
    assert.equal(classifyHost(host), 'local', host);
  }

  for (const host of [
    'example.com',
    'sub.example.org',
    '8.8.8.8',
    '172.15.0.1',
    '172.32.0.1',
    '192.169.1.1',
    '11.0.0.1',
    '9.255.255.255',
    '255.255.255.255',
    '2001:4860:4860::8888',
    'fec0::1',
    'onion',
    'not-onion.example',
  ]) {
    assert.equal(classifyHost(host), 'public', host);
  }

  for (const host of ['abc.onion', 'ABC.ONION', 'abc.onion.', 'sub.abc.onion']) {
    assert.equal(classifyHost(host), 'onion', host);
  }
});

test('isLocalIpv4 follows the documented local ranges', () => {
  assert.equal(isLocalIpv4('127.0.0.1'), true);
  assert.equal(isLocalIpv4('172.20.1.1'), true);
  assert.equal(isLocalIpv4('172.32.0.1'), false);
  assert.equal(isLocalIpv4('192.168.1.1'), true);
  assert.equal(isLocalIpv4('192.168.1'), false);
  assert.equal(isLocalIpv4('192.168.1.256'), false);
  assert.equal(isLocalIpv4('example.com'), false);
});

test('parseTargetInput without a scheme tries https first, then http', () => {
  const parsed = parseTargetInput('example.com');
  assert.deepEqual(parsed.candidates, ['https://example.com/', 'http://example.com/']);
  assert.equal(parsed.explicitScheme, false);
  assert.equal(parsed.scheme, 'https');
  assert.equal(parsed.host, 'example.com');
  assert.equal(parsed.port, '');
  assert.equal(parsed.kind, 'public');
  assert.equal(parsed.rawInput, 'example.com');

  const deep = parseTargetInput('  example.com/path?q=1#frag  ');
  assert.deepEqual(deep.candidates, ['https://example.com/path?q=1#frag', 'http://example.com/path?q=1#frag']);
  assert.equal(deep.rawInput, 'example.com/path?q=1#frag');

  const slashes = parseTargetInput('//example.com/x');
  assert.deepEqual(slashes.candidates, ['https://example.com/x', 'http://example.com/x']);
  assert.equal(slashes.explicitScheme, false);

  const local = parseTargetInput('localhost:3000');
  assert.deepEqual(local.candidates, ['https://localhost:3000/', 'http://localhost:3000/']);
  assert.equal(local.host, 'localhost');
  assert.equal(local.port, '3000');
  assert.equal(local.kind, 'local');
});

test('parseTargetInput keeps an explicit scheme and normalizes the URL', () => {
  const http = parseTargetInput('http://localhost:3000/start');
  assert.deepEqual(http.candidates, ['http://localhost:3000/start']);
  assert.equal(http.explicitScheme, true);
  assert.equal(http.scheme, 'http');
  assert.equal(http.kind, 'local');

  const upper = parseTargetInput('HTTP://Example.COM/Path');
  assert.deepEqual(upper.candidates, ['http://example.com/Path']);
  assert.equal(upper.host, 'example.com');
  assert.equal(upper.scheme, 'http');

  const ipv6 = parseTargetInput('https://[::1]:8443/x');
  assert.equal(ipv6.host, '[::1]');
  assert.equal(ipv6.port, '8443');
  assert.equal(ipv6.kind, 'local');
  assert.deepEqual(ipv6.candidates, ['https://[::1]:8443/x']);

  const publicV6 = parseTargetInput('https://[2001:4860:4860::8888]/');
  assert.equal(publicV6.kind, 'public');

  const lan = parseTargetInput('http://192.168.1.50:8080/');
  assert.equal(lan.kind, 'local');
  assert.equal(lan.port, '8080');

  const onion = parseTargetInput('abc.onion');
  assert.equal(onion.kind, 'onion');
  assert.deepEqual(onion.candidates, ['https://abc.onion/', 'http://abc.onion/']);

  const onionHttp = parseTargetInput('http://abc.onion/page');
  assert.equal(onionHttp.kind, 'onion');
  assert.equal(onionHttp.scheme, 'http');
});

test('parseTargetInput rejects empty input', () => {
  expectScanError(() => parseTargetInput(''), 'EMPTY_INPUT', 400);
  expectScanError(() => parseTargetInput('   \t '), 'EMPTY_INPUT', 400);
});

test('parseTargetInput enforces the maximum URL length', () => {
  const base = 'https://example.com/';
  const atLimit = base + 'a'.repeat(2048 - base.length);
  assert.equal(atLimit.length, 2048);
  assert.equal(parseTargetInput(atLimit).candidates.length, 1);

  const error = expectScanError(() => parseTargetInput(`${atLimit}a`), 'URL_TOO_LONG', 400);
  assert.match(error.message, /2048/);
});

test('parseTargetInput rejects whitespace, malformed URLs and credentials', () => {
  assert.match(expectScanError(() => parseTargetInput('not a url'), 'INVALID_URL', 400).message, /spaces/);
  assert.match(expectScanError(() => parseTargetInput('example.com/a b'), 'INVALID_URL', 400).message, /spaces/);
  expectScanError(() => parseTargetInput('http://'), 'INVALID_URL', 400);
  expectScanError(() => parseTargetInput('https://'), 'INVALID_URL', 400);
  expectScanError(() => parseTargetInput('https://example.com:99999/'), 'INVALID_URL', 400);

  const creds = expectScanError(() => parseTargetInput('http://user:pass@example.com/'), 'INVALID_URL', 400);
  assert.match(creds.message, /username or password/);
  expectScanError(() => parseTargetInput('https://user@example.com/'), 'INVALID_URL', 400);
  expectScanError(() => parseTargetInput('http://user@localhost:3000/'), 'INVALID_URL', 400);
});

test('parseTargetInput rejects hostnames longer than 253 characters', () => {
  const longHost = `${Array.from({ length: 5 }, () => 'a'.repeat(50)).join('.')}.com`;
  assert.ok(longHost.length > 253);
  const error = expectScanError(() => parseTargetInput(`https://${longHost}/`), 'INVALID_URL', 400);
  assert.match(error.message, /hostname is too long/);
});

test('parseTargetInput rejects non-http schemes', () => {
  for (const input of ['ftp://example.com/file', 'file:///etc/passwd', 'javascript:alert(1)', 'data:text/html,hi', 'mailto:someone@example.com']) {
    const error = expectScanError(() => parseTargetInput(input), 'UNSUPPORTED_SCHEME', 400);
    assert.match(error.message, /http and https/);
  }
  const ftp = expectScanError(() => parseTargetInput('ftp://example.com/'), 'UNSUPPORTED_SCHEME', 400);
  assert.match(ftp.message, /"ftp:\/\/" is not supported/);
});

test('URL predicates and comparators', () => {
  assert.equal(isHttpUrl('https://example.com/a'), true);
  assert.equal(isHttpUrl('http://localhost:3000'), true);
  assert.equal(isHttpUrl('ftp://example.com'), false);
  assert.equal(isHttpUrl('not a url'), false);
  assert.equal(isHttpUrl('file:///c:/x'), false);

  assert.equal(safeUrl('https://example.com/a')?.href, 'https://example.com/a');
  assert.equal(safeUrl('relative', 'https://example.com/dir/page')?.href, 'https://example.com/dir/relative');
  assert.equal(safeUrl('//cdn.example/x', 'https://example.com/')?.href, 'https://cdn.example/x');
  assert.equal(safeUrl('http://[bad'), null);
  assert.equal(safeUrl('https://example.com/', 'not a base'), null);

  assert.equal(originOf('https://example.com:8443/a?b#c'), 'https://example.com:8443');
  assert.equal(originOf('http://localhost:3000/'), 'http://localhost:3000');
  assert.equal(originOf('ftp://example.com/a'), null);
  assert.equal(originOf('nope'), null);

  assert.equal(comparableUrl('https://example.com/'), 'https://example.com/');
  assert.equal(comparableUrl('https://example.com'), 'https://example.com/');
  assert.equal(comparableUrl('https://example.com/a/#frag'), 'https://example.com/a');
  assert.equal(comparableUrl('https://example.com/a?b=1#c'), 'https://example.com/a?b=1');
  assert.equal(comparableUrl('  not a url  '), 'not a url');

  assert.equal(sameComparableUrl('https://example.com/page/', 'https://example.com/page#top'), true);
  assert.equal(sameComparableUrl('https://example.com/', 'https://example.com'), true);
  assert.equal(sameComparableUrl('https://example.com/a', 'https://example.com/b'), false);
  assert.equal(sameComparableUrl('https://example.com/a?x=1', 'https://example.com/a?x=2'), false);
});
