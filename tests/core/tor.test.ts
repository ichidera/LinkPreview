import assert from 'node:assert/strict';
import net from 'node:net';
import test from 'node:test';
import { ScanError } from '../../src/core/errors.js';
import {
  DEFAULT_TOR_ENDPOINTS,
  detectTor,
  formatEndpoint,
  probeTcp,
  torConfigFromEnv,
  torUnavailableError,
} from '../../src/core/tor.js';

function openTcpServer(onConnection?: (socket: net.Socket) => void): Promise<{ port: number; close: () => Promise<void> }> {
  return new Promise((resolveServer, rejectServer) => {
    const sockets = new Set<net.Socket>();
    const server = net.createServer((socket) => {
      sockets.add(socket);
      socket.on('close', () => sockets.delete(socket));
      onConnection?.(socket);
    });
    server.once('error', rejectServer);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      assert.ok(address && typeof address === 'object');
      resolveServer({
        port: address.port,
        close: () =>
          new Promise((resolveClose) => {
            for (const socket of sockets) socket.destroy();
            server.close(() => resolveClose());
          }),
      });
    });
  });
}

async function unusedPort(): Promise<number> {
  const probe = await openTcpServer();
  await probe.close();
  return probe.port;
}

test('formatEndpoint renders IPv4 and IPv6 SOCKS addresses', () => {
  assert.equal(formatEndpoint({ host: '127.0.0.1', port: 9050 }), 'socks5://127.0.0.1:9050');
  assert.equal(formatEndpoint({ host: '::1', port: 9150 }), 'socks5://[::1]:9150');
  assert.equal(formatEndpoint({ host: '[::1]', port: 9150 }), 'socks5://[::1]:9150');
  assert.equal(formatEndpoint({ host: 'localhost', port: 1 }), 'socks5://localhost:1');
});

test('torConfigFromEnv defaults to the local 9050 and 9150 proxies', () => {
  const config = torConfigFromEnv({});
  assert.equal(config.configured, false);
  assert.equal(config.source, null);
  assert.deepEqual(config.endpoints, DEFAULT_TOR_ENDPOINTS);
  assert.notEqual(config.endpoints, DEFAULT_TOR_ENDPOINTS);
  assert.deepEqual(
    config.endpoints.map((endpoint) => `${endpoint.host}:${endpoint.port}`),
    ['127.0.0.1:9050', '127.0.0.1:9150'],
  );

  const empty = torConfigFromEnv({ LINKPREVIEW_TOR_SOCKS: '   ', TOR_SOCKS: '' });
  assert.equal(empty.configured, false);
  assert.deepEqual(empty.endpoints, DEFAULT_TOR_ENDPOINTS);
});

test('torConfigFromEnv parses proxy URLs and bare host:port values', () => {
  const explicit = torConfigFromEnv({ LINKPREVIEW_TOR_SOCKS: 'socks5://127.0.0.1:9999' });
  assert.deepEqual(explicit, {
    endpoints: [{ host: '127.0.0.1', port: 9999 }],
    configured: true,
    source: 'LINKPREVIEW_TOR_SOCKS',
  });

  const socks5h = torConfigFromEnv({ TOR_SOCKS: 'socks5h://localhost:9150' });
  assert.deepEqual(socks5h, { endpoints: [{ host: 'localhost', port: 9150 }], configured: true, source: 'TOR_SOCKS' });

  const defaultPort = torConfigFromEnv({ LINKPREVIEW_TOR_SOCKS: 'socks5://127.0.0.2' });
  assert.deepEqual(defaultPort.endpoints, [{ host: '127.0.0.2', port: 9050 }]);

  const bareHostPort = torConfigFromEnv({ TOR_SOCKS: '127.0.0.1:19050' });
  assert.deepEqual(bareHostPort.endpoints, [{ host: '127.0.0.1', port: 19050 }]);
  assert.equal(bareHostPort.source, 'TOR_SOCKS');

  const bareHost = torConfigFromEnv({ TOR_SOCKS: '127.0.0.1' });
  assert.deepEqual(bareHost.endpoints, [{ host: '127.0.0.1', port: 9050 }]);

  const bareV6 = torConfigFromEnv({ TOR_SOCKS: '[::1]:9150' });
  assert.deepEqual(bareV6.endpoints, [{ host: '::1', port: 9150 }]);
});

test('LINKPREVIEW_TOR_SOCKS wins over TOR_SOCKS and invalid values fall back to defaults', () => {
  const both = torConfigFromEnv({ LINKPREVIEW_TOR_SOCKS: '127.0.0.1:1111', TOR_SOCKS: '127.0.0.1:2222' });
  assert.equal(both.source, 'LINKPREVIEW_TOR_SOCKS');
  assert.deepEqual(both.endpoints, [{ host: '127.0.0.1', port: 1111 }]);

  for (const value of ['http://127.0.0.1:8080', 'socks4://127.0.0.1:1080', 'socks5://127.0.0.1:99999', 'socks5://127.0.0.1:0', 'not a proxy', ':9050']) {
    const config = torConfigFromEnv({ LINKPREVIEW_TOR_SOCKS: value });
    assert.equal(config.configured, false, value);
    assert.equal(config.source, null, value);
    assert.deepEqual(config.endpoints, DEFAULT_TOR_ENDPOINTS, value);
  }

  const invalidFirstValidSecond = torConfigFromEnv({ LINKPREVIEW_TOR_SOCKS: 'http://127.0.0.1:8080', TOR_SOCKS: '127.0.0.1:3333' });
  assert.equal(invalidFirstValidSecond.source, 'TOR_SOCKS');
  assert.deepEqual(invalidFirstValidSecond.endpoints, [{ host: '127.0.0.1', port: 3333 }]);
});

test('probeTcp reports open and closed ports', async () => {
  const open = await openTcpServer();
  try {
    assert.equal(await probeTcp('127.0.0.1', open.port, 500), true);
  } finally {
    await open.close();
  }
  assert.equal(await probeTcp('127.0.0.1', open.port, 500), false);
  assert.equal(await probeTcp('127.0.0.1', await unusedPort(), 500), false);
});

test('detectTor reports an unreachable proxy with the env source and sends nothing', async () => {
  const port = await unusedPort();
  const status = await detectTor({ LINKPREVIEW_TOR_SOCKS: `socks5://127.0.0.1:${port}` }, 500);
  assert.equal(status.available, false);
  assert.equal(status.proxy, null);
  assert.equal(status.endpoint, null);
  assert.deepEqual(status.checked, [`127.0.0.1:${port}`]);
  assert.match(status.message, new RegExp(`Tor's SOCKS proxy is not reachable at 127\\.0\\.0\\.1:${port} \\(set by LINKPREVIEW_TOR_SOCKS\\)`));
  assert.match(status.message, /No request was sent for this \.onion address\./);
});

test('detectTor accepts a reachable TCP endpoint without sending application data', async () => {
  let received = 0;
  const listener = await openTcpServer((socket) => {
    socket.on('data', (chunk) => {
      received += chunk.byteLength;
    });
    socket.on('error', () => undefined);
  });
  try {
    const status = await detectTor({ TOR_SOCKS: `socks5://127.0.0.1:${listener.port}` }, 1000);
    assert.equal(status.available, true);
    assert.equal(status.proxy, `socks5://127.0.0.1:${listener.port}`);
    assert.deepEqual(status.endpoint, { host: '127.0.0.1', port: listener.port });
    assert.deepEqual(status.checked, [`127.0.0.1:${listener.port}`]);
    assert.match(status.message, /Tor SOCKS proxy reachable at socks5:\/\/127\.0\.0\.1:/);
    assert.match(status.message, /All \.onion requests and their DNS go through it\./);
    assert.equal(received, 0);
  } finally {
    await listener.close();
  }
});

test('torUnavailableError wraps the status in a TOR_UNAVAILABLE ScanError', async () => {
  const status = await detectTor({ LINKPREVIEW_TOR_SOCKS: 'socks5://127.0.0.1:1' }, 500);
  const error = torUnavailableError(status);
  assert.ok(error instanceof ScanError);
  assert.equal(error.code, 'TOR_UNAVAILABLE');
  assert.equal(error.httpStatus, 422);
  assert.equal(error.message, status.message);
  assert.deepEqual(error.details, { checked: status.checked });
});
