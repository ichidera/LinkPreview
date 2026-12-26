// End-to-end MCP test over real stdio: spawns the built CLI with `mcp`, lists tools,
// scans a local fixture site in headless Chromium and checks coded error responses.

import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport, getDefaultEnvironment } from '@modelcontextprotocol/sdk/client/stdio.js';
import { VERSION } from '../../src/shared/version.js';
import { GOOD_TITLE, startFixtureSite, type FixtureSite } from '../helpers/fixture.js';

const CLI = resolve('dist/server/server/cli.js');

let site: FixtureSite;
let client: Client;
let transport: StdioClientTransport;

before(async () => {
  site = await startFixtureSite('good');
  transport = new StdioClientTransport({
    command: process.execPath,
    args: [CLI, 'mcp'],
    cwd: resolve('.'),
    env: { ...getDefaultEnvironment(), LINKPREVIEW_TOR_SOCKS: 'socks5://127.0.0.1:1' },
    stderr: 'pipe',
  });
  // Drain stderr so a chatty child can never block on a full pipe.
  transport.stderr?.on('data', () => undefined);
  client = new Client({ name: 'linkpreview-stdio-test', version: '0.0.0' });
  await client.connect(transport);
});

after(async () => {
  await client?.close();
  await site?.close();
});

function textOf(result: unknown): string {
  const content = (result as { content?: unknown }).content;
  if (!Array.isArray(content)) return '';
  return (content as Array<{ type?: unknown; text?: unknown }>)
    .filter((item) => item.type === 'text' && typeof item.text === 'string')
    .map((item) => item.text as string)
    .join('\n');
}

function fixtureUrl(): string {
  return `${site.origin}/`;
}

test('spawned `linkpreview mcp` completes the MCP handshake and lists the tools', async () => {
  assert.deepEqual(client.getServerVersion(), { name: 'linkpreview', version: VERSION });
  const { tools } = await client.listTools();
  assert.deepEqual(
    tools.map((tool) => tool.name),
    ['scan_page', 'capture_screenshot', 'export_report'],
  );
});

test('scan_page over stdio runs a real local scan of the fixture page', async () => {
  const result = await client.callTool({ name: 'scan_page', arguments: { url: fixtureUrl() } });
  assert.notEqual(result.isError, true, textOf(result));

  const text = textOf(result);
  assert.ok(text.includes(`# LinkPreview scan: ${fixtureUrl()}`));
  assert.ok(text.includes(`Tab title: ${JSON.stringify(GOOD_TITLE)} (source: <title>)`));
  assert.match(text, /Accessibility: 100\/100 \(A\+\) — no deductions/);
  assert.doesNotMatch(text, /data:image/);

  const data = result.structuredContent as {
    finalUrl: string;
    httpStatus: number;
    thirdPartyAllowed: boolean;
    kind: string;
    scores: { category: string; score: number; grade: string }[];
    checks: { total: number; counts: Record<string, number> };
    screenshots: { id: string; device: string; colorScheme: string }[];
    previews: { tabTitle: { value: string; source: string }; pwaInstallable: boolean };
  };
  assert.equal(data.finalUrl, fixtureUrl());
  assert.equal(data.httpStatus, 200);
  assert.equal(data.kind, 'local');
  assert.equal(data.thirdPartyAllowed, false);
  assert.deepEqual(
    data.scores.map((score) => [score.category, score.score, score.grade]),
    [
      ['seo', 100, 'A+'],
      ['social', 100, 'A+'],
      ['icons', 100, 'A+'],
      ['accessibility', 100, 'A+'],
    ],
  );
  assert.ok(data.checks.total >= 45, `expected a full check list, got ${data.checks.total}`);
  assert.equal(data.previews.tabTitle.value, GOOD_TITLE);
  assert.equal(data.previews.tabTitle.source, '<title>');
  assert.equal(data.previews.pwaInstallable, true);
  assert.equal(data.screenshots.length, 6);
});

test('scan errors over stdio stay coded tool errors and the session keeps working', async () => {
  const invalid = await client.callTool({ name: 'scan_page', arguments: { url: 'not a url' } });
  assert.equal(invalid.isError, true);
  assert.match(textOf(invalid), /^INVALID_URL: /);

  const onion = await client.callTool({ name: 'scan_page', arguments: { url: 'http://abcdefghijklmnop.onion/' } });
  assert.equal(onion.isError, true);
  assert.match(textOf(onion), /^TOR_UNAVAILABLE: /);
  assert.match(textOf(onion), /No request was sent for this \.onion address\./);

  const { tools } = await client.listTools();
  assert.equal(tools.length, 3);
});
