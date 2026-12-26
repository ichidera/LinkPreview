// Post-build smoke check: compiles the app, verifies the static Pages site exists, boots the
// built server on an ephemeral 127.0.0.1 port and checks the static UI, session API and error
// envelopes. It does not launch Chromium or contact any external host.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { projectRoot, runBuild } from './lib/run.mjs';

const SERVER_ENTRY = join(projectRoot, 'dist', 'server', 'server', 'index.js');
const SERVER_APP = join(projectRoot, 'dist', 'server', 'server', 'app.js');
const WEB_ROOT = join(projectRoot, 'dist', 'web', 'web');
const SITE_ROOT = join(projectRoot, 'dist', 'pages');

function check(condition, message) {
  if (!condition) throw new Error(message);
}

if (runBuild() !== 0) process.exit(1);
check(existsSync(SERVER_ENTRY), `Missing server entry: ${SERVER_ENTRY}`);
check(existsSync(SERVER_APP), `Missing server app module: ${SERVER_APP}`);
check(existsSync(join(WEB_ROOT, 'index.html')), `Missing built web UI in ${WEB_ROOT}`);
check(existsSync(join(SITE_ROOT, 'index.html')), `Missing built Pages site in ${SITE_ROOT}`);
check(existsSync(join(SITE_ROOT, 'assets', 'site', 'main.js')), 'Missing built Pages site script');
check(existsSync(join(SITE_ROOT, 'assets', 'site', 'styles', 'site.css')), 'Missing built Pages site styles');

const { createLinkPreviewServer } = await import(pathToFileURL(SERVER_APP).href);
const app = createLinkPreviewServer({ webRoot: WEB_ROOT });
const info = await app.listen(0);

try {
  check(info.host === '127.0.0.1', `Server bound to ${info.host} instead of 127.0.0.1`);

  const home = await fetch(info.url);
  check(home.status === 200, `GET / returned HTTP ${home.status}`);
  check(
    (home.headers.get('content-security-policy') ?? '').includes("default-src 'self'"),
    'GET / is missing the strict CSP header',
  );
  check(home.headers.get('x-content-type-options') === 'nosniff', 'GET / is missing X-Content-Type-Options');
  const html = await home.text();
  check(html.includes('<title>LinkPreview'), 'GET / did not return the LinkPreview UI');

  const sessionResponse = await fetch(new URL('/api/session', info.url));
  check(sessionResponse.status === 200, `GET /api/session returned HTTP ${sessionResponse.status}`);
  const session = await sessionResponse.json();
  check(typeof session.tor?.available === 'boolean' && typeof session.tor?.message === 'string', 'Session is missing Tor status');
  check(session.limits?.thirdPartyDefault === 'blocked', 'Session limits do not default to blocking third-party requests');

  const missing = await fetch(new URL('/not-a-real-page.html', info.url));
  check(missing.status === 404, `Unknown path returned HTTP ${missing.status} instead of 404`);
  const missingBody = await missing.json();
  check(missingBody.error?.code === 'NOT_FOUND', 'Unknown path did not return the NOT_FOUND error envelope');

  const wrongMethod = await fetch(new URL('/api/scan', info.url));
  check(wrongMethod.status === 405, `GET /api/scan returned HTTP ${wrongMethod.status} instead of 405`);

  console.log(`Smoke check passed: ${info.url} serves the UI and API locally (Tor available: ${session.tor.available}).`);
} catch (error) {
  console.error(`Smoke check failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  await app.close();
}
