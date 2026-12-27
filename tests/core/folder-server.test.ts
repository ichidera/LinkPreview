// Tests the ephemeral loopback static server used for built-folder scans.

import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { serveFolder } from '../../src/core/folder-server.js';

const SAMPLE_FOLDER = resolve('skills/linkpreview/assets/sample-site');

test('serveFolder serves index.html, uses custom 404.html and blocks traversal', async () => {
  const served = await serveFolder(SAMPLE_FOLDER);
  try {
    const index = await fetch(served.url);
    assert.equal(index.status, 200);
    assert.match(index.headers.get('content-type') ?? '', /^text\/html/);
    assert.match(await index.text(), /Pocket Garden/);

    const missing = await fetch(`${served.url}missing-page`);
    assert.equal(missing.status, 404);
    assert.match(await missing.text(), /Page not found/);

    const traversal = await fetch(`${served.url}..%2f..%2fpackage.json`);
    assert.equal(traversal.status, 404);
    assert.doesNotMatch(await traversal.text(), /"name": "linkpreview"/);
  } finally {
    await served.close();
  }
});

test('serveFolder rejects folders without index.html', async () => {
  await assert.rejects(serveFolder(resolve('skills/linkpreview/references')), /has no index\.html/);
});
