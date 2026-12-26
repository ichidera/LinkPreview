import assert from 'node:assert/strict';
import test from 'node:test';
import { MAX_BLOCKED_ENTRIES } from '../../src/core/constants.js';
import { NetworkPolicy } from '../../src/core/network.js';

test('only the page origin is allowed by default and other origins are recorded', () => {
  const policy = new NetworkPolicy('https://site.test');
  assert.equal(policy.thirdPartyAllowed, false);
  assert.equal(policy.isOnion, false);

  assert.equal(policy.check('https://site.test/app.js', 'script', 'page'), true);
  assert.equal(policy.check('https://site.test:443/also-same', 'xhr', 'page'), true);
  assert.equal(policy.check('https://cdn.test/lib.js', 'script', 'page'), false);
  assert.equal(policy.check('http://site.test/insecure.js', 'script', 'page'), false);

  const snapshot = policy.snapshot();
  assert.equal(snapshot.thirdPartyAllowed, false);
  assert.equal(snapshot.totalBlocked, 2);
  assert.equal(policy.getTotalBlocked(), 2);
  assert.deepEqual(snapshot.allowedThirdPartyOrigins, []);
  assert.deepEqual(snapshot.blocked, [
    {
      url: 'https://cdn.test/lib.js',
      host: 'cdn.test',
      resourceTypes: ['script'],
      count: 1,
      source: 'page',
    },
    {
      url: 'http://site.test/insecure.js',
      host: 'site.test',
      resourceTypes: ['script'],
      count: 1,
      source: 'page',
    },
  ]);
});

test('a policy with no initial origin blocks everything', () => {
  const policy = new NetworkPolicy(null);
  assert.equal(policy.check('https://site.test/', 'document', 'page'), false);
  const snapshot = policy.snapshot();
  assert.equal(snapshot.totalBlocked, 1);
  assert.equal(snapshot.blocked[0]?.source, 'page');
});

test('web socket URLs are compared using their http origin', () => {
  const httpsPage = new NetworkPolicy('https://site.test');
  assert.equal(httpsPage.check('wss://site.test/socket', 'websocket'), true);
  assert.equal(httpsPage.check('ws://site.test/socket', 'websocket'), false);

  const httpPage = new NetworkPolicy('http://site.test');
  assert.equal(httpPage.check('ws://site.test/socket', 'websocket'), true);
  assert.equal(httpPage.check('wss://site.test/socket', 'websocket'), false);

  const blocked = httpsPage.snapshot().blocked[0];
  assert.equal(blocked?.url, 'ws://site.test/socket');
  assert.equal(blocked?.host, 'site.test');
});

test('unparseable and non-http URLs are blocked and recorded verbatim', () => {
  const policy = new NetworkPolicy('https://site.test');
  assert.equal(policy.check('not a url', 'fetch', 'page'), false);
  assert.equal(policy.check('data:text/plain,hello', 'fetch', 'page'), false);
  assert.equal(policy.check('ftp://site.test/file', 'other', 'page'), false);

  const snapshot = policy.snapshot();
  assert.equal(snapshot.totalBlocked, 3);
  assert.deepEqual(
    snapshot.blocked.map((entry) => ({ url: entry.url, host: entry.host })),
    [
      { url: 'data:text/plain,hello', host: 'unknown' },
      { url: 'ftp://site.test/file', host: 'unknown' },
      { url: 'not a url', host: 'unknown' },
    ],
  );
});

test('thirdPartyAllowed lets other origins through and reports them', () => {
  const policy = new NetworkPolicy('https://site.test', { thirdPartyAllowed: true });
  assert.equal(policy.thirdPartyAllowed, true);

  assert.equal(policy.check('https://cdn.test/a.png', 'image'), true);
  assert.equal(policy.check('https://cdn.test/b.png', 'image'), true);
  assert.equal(policy.check('http://other.test/x', 'xhr'), true);

  const snapshot = policy.snapshot();
  assert.equal(snapshot.thirdPartyAllowed, true);
  assert.equal(snapshot.totalBlocked, 0);
  assert.deepEqual(snapshot.blocked, []);
  assert.deepEqual(snapshot.allowedThirdPartyOrigins, ['http://other.test', 'https://cdn.test']);
});

test('setInitialOrigin replaces the allowed origin and clears it from allowed third parties', () => {
  const policy = new NetworkPolicy('https://site.test');
  policy.allowTopLevelNavigation('https://www.site.test/start');
  assert.equal(policy.check('https://www.site.test/page.js', 'script'), true);
  // Before the final origin is known both the original and the redirect target stay allowed.
  assert.equal(policy.check('https://site.test/still-ok.js', 'script'), true);
  assert.deepEqual(policy.snapshot().allowedThirdPartyOrigins, ['https://www.site.test']);

  policy.setInitialOrigin('https://www.site.test');
  assert.deepEqual(policy.snapshot().allowedThirdPartyOrigins, []);
  assert.equal(policy.check('https://www.site.test/still-ok.js', 'script'), true);
  assert.equal(policy.check('https://site.test/old.js', 'script'), false);
  assert.equal(policy.snapshot().blocked[0]?.url, 'https://site.test/old.js');
});

test('top-level navigation allows redirects but .onion targets never list third parties', () => {
  const policy = new NetworkPolicy('http://site.test', { isOnion: false });
  policy.allowTopLevelNavigation('http://site.test/');
  policy.allowTopLevelNavigation('https://redirected.test/home');
  policy.allowTopLevelNavigation('not a url');
  assert.equal(policy.check('https://redirected.test/a.js', 'script'), true);
  assert.deepEqual(policy.snapshot().allowedThirdPartyOrigins, ['https://redirected.test']);

  const onion = new NetworkPolicy('http://a.onion', { isOnion: true });
  onion.allowTopLevelNavigation('http://b.onion/');
  assert.equal(onion.check('http://b.onion/x.js', 'script'), true);
  assert.deepEqual(onion.snapshot().allowedThirdPartyOrigins, []);
});

test('repeated blocked URLs aggregate counts and resource types', () => {
  const policy = new NetworkPolicy('https://site.test');
  assert.equal(policy.check('https://cdn.test/a.js', 'script'), false);
  assert.equal(policy.check('https://cdn.test/a.js', 'image'), false);
  assert.equal(policy.check('https://cdn.test/a.js#fragment', 'fetch'), false);
  assert.equal(policy.check('https://cdn.test/a.js?v=2', 'script'), false);

  const snapshot = policy.snapshot();
  assert.equal(snapshot.totalBlocked, 4);
  assert.equal(snapshot.blocked.length, 2);
  assert.deepEqual(snapshot.blocked[0], {
    url: 'https://cdn.test/a.js',
    host: 'cdn.test',
    resourceTypes: ['fetch', 'image', 'script'],
    count: 3,
    source: 'page',
  });
  assert.deepEqual(snapshot.blocked[1], {
    url: 'https://cdn.test/a.js?v=2',
    host: 'cdn.test',
    resourceTypes: ['script'],
    count: 1,
    source: 'page',
  });
});

test('direct fetches are recorded with source "direct" and snapshots are sorted', () => {
  const policy = new NetworkPolicy('https://site.test');
  assert.equal(policy.check('https://b.test/hot.png', 'image', 'direct'), false);
  assert.equal(policy.check('https://b.test/hot.png', 'image', 'direct'), false);
  policy.recordBlocked('https://a.test/z-icon', 'icon', 'direct');
  policy.recordBlocked('https://a.test/a-icon', 'icon', 'direct');
  policy.recordBlocked('https://c.test/direct', 'share-image', 'direct');

  const snapshot = policy.snapshot();
  assert.equal(snapshot.totalBlocked, 5);
  assert.deepEqual(
    snapshot.blocked.map((entry) => `${entry.url}|${entry.count}|${entry.source}`),
    [
      'https://b.test/hot.png|2|direct',
      'https://a.test/a-icon|1|direct',
      'https://a.test/z-icon|1|direct',
      'https://c.test/direct|1|direct',
    ],
  );
  assert.deepEqual(snapshot.blocked[0]?.resourceTypes, ['image']);
});

test('the blocked list is capped while the total keeps counting', () => {
  const policy = new NetworkPolicy('https://site.test');
  for (let index = 0; index <= MAX_BLOCKED_ENTRIES + 4; index += 1) {
    policy.recordBlocked(`https://cdn.test/asset-${index}.png`, 'image', 'page');
  }
  const snapshot = policy.snapshot();
  assert.equal(snapshot.blocked.length, MAX_BLOCKED_ENTRIES);
  assert.equal(snapshot.totalBlocked, MAX_BLOCKED_ENTRIES + 5);

  // A duplicate of an already-recorded URL still increments its count after the cap.
  policy.recordBlocked('https://cdn.test/asset-0.png', 'script', 'page');
  const afterDuplicate = policy.snapshot();
  assert.equal(afterDuplicate.blocked.length, MAX_BLOCKED_ENTRIES);
  assert.equal(afterDuplicate.totalBlocked, MAX_BLOCKED_ENTRIES + 6);
  const first = afterDuplicate.blocked.find((entry) => entry.url === 'https://cdn.test/asset-0.png');
  assert.equal(first?.count, 2);
  assert.deepEqual(first?.resourceTypes, ['image', 'script']);
});

test('very long blocked URLs are truncated in the snapshot', () => {
  const policy = new NetworkPolicy('https://site.test');
  const longUrl = `https://cdn.test/${'a'.repeat(600)}`;
  policy.recordBlocked(longUrl, 'fetch', 'page');
  const entry = policy.snapshot().blocked[0];
  assert.ok(entry);
  assert.equal(entry.url.length, 400);
  assert.ok(entry.url.endsWith('...'));
  assert.equal(entry.host, 'cdn.test');
});
