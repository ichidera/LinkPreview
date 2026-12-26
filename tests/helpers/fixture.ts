// Local fixture websites used by scan, server and end-to-end tests.
// Everything is served from 127.0.0.1 on an ephemeral port; no request leaves the machine.

import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { makePng } from './png.js';

export type FixtureScenario = 'good' | 'bad' | 'third-party' | 'cross-domain' | 'injection';

export const GOOD_TITLE = 'Acme Widgets — Local Demo';
export const GOOD_DESCRIPTION =
  'Acme Widgets is a local demo page with everything needed to test link previews, SEO and accessibility checks offline.';
export const GOOD_OG_TITLE = 'Acme Widgets';
export const GOOD_X_TITLE = 'Acme Widgets on X';

export const INJECTION_TITLE = '<script>window.__pwned=1</script>Acme <img src=x onerror="window.__pwned=2"> Demo';
export const INJECTION_DESCRIPTION =
  'Injection test description <img src=x onerror="window.__pwned=3"> kept as plain text by the report UI.';
export const INJECTION_OG_TITLE = 'OG <script>window.__pwned=4</script> <svg onload="window.__pwned=5">';
export const INJECTION_OG_IMAGE_ALT = 'Alt <img src=x onerror="window.__pwned=8"> text';

export interface FixtureSite {
  origin: string;
  host: string;
  port: number;
  requests: string[];
  close(): Promise<void>;
}

export interface FixtureOptions {
  /** Origin of the third-party tracker server (required for the "third-party" scenario). */
  thirdPartyOrigin?: string;
}

export interface ThirdPartyTracker {
  origin: string;
  hits: string[];
  reset(): void;
  close(): Promise<void>;
}

interface Asset {
  type: string;
  body: Buffer;
}

const HTML_TYPE = 'text/html; charset=utf-8';

const MANIFEST = {
  name: 'Acme Widgets',
  short_name: 'Acme',
  start_url: '/',
  display: 'standalone',
  theme_color: '#1d4ed8',
  background_color: '#ffffff',
  icons: [
    { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    { src: '/icon-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
};

const GOOD_CSS = `
* { box-sizing: border-box; }
body { margin: 0; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; color: #111827; background: #ffffff; line-height: 1.5; }
a, button, input { display: inline-flex; align-items: center; min-height: 44px; min-width: 44px; padding: 10px 14px; font: inherit; font-size: 16px; }
nav { display: flex; flex-wrap: wrap; gap: 8px; padding: 8px 16px; }
main { padding: 16px; max-width: 960px; }
h1 { font-size: 32px; margin: 8px 0 12px; }
h2 { font-size: 24px; }
p { margin: 0 0 16px; }
img { display: block; max-width: 100%; height: auto; margin: 16px 0; }
label { display: block; font-weight: 600; margin-bottom: 4px; }
form { display: flex; flex-wrap: wrap; gap: 12px; align-items: flex-end; }
input { border: 2px solid #374151; border-radius: 6px; background: #ffffff; color: #111827; }
button { border: 2px solid #1d4ed8; background: #1d4ed8; color: #ffffff; border-radius: 6px; }
:focus-visible { outline: 3px solid #b45309; outline-offset: 2px; }
footer { padding: 16px; }
`.trim();

function goodPage(origin: string, extraHead = ''): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${GOOD_TITLE}</title>
<meta name="description" content="${GOOD_DESCRIPTION}">
<meta name="theme-color" content="#1d4ed8">
<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#0f172a">
<link rel="canonical" href="${origin}/">
<link rel="icon" href="/icon.png" sizes="96x96" type="image/png">
<link rel="apple-touch-icon" href="/apple.png" sizes="180x180">
<link rel="manifest" href="/manifest.webmanifest">
<link rel="alternate" type="application/rss+xml" title="Acme Widgets feed" href="/feed.xml">
<meta property="og:title" content="${GOOD_OG_TITLE}">
<meta property="og:description" content="A local demo page for link previews.">
<meta property="og:image" content="${origin}/social.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Acme Widgets logo card">
<meta property="og:url" content="${origin}/">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Acme">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${GOOD_X_TITLE}">
<meta name="twitter:description" content="X description for the local demo page.">
<meta name="twitter:image" content="${origin}/social.png">
<meta name="twitter:image:alt" content="Acme Widgets logo card">
<script type="application/ld+json">{"@context":"https://schema.org","@type":"WebSite","name":"Acme Widgets","url":"${origin}/"}</script>
<style>${GOOD_CSS}</style>
${extraHead}
</head>
<body>
<a href="#main">Skip to content</a>
<header>
  <nav aria-label="Primary">
    <a href="/">Home</a>
    <a href="/about">About</a>
  </nav>
</header>
<main id="main">
  <h1>Acme Widgets</h1>
  <p>Acme Widgets makes exemplary anvils and rockets for discerning coyotes across the desert southwest.</p>
  <img src="/social.png" alt="Acme Widgets logo card" width="600" height="315">
  <section aria-labelledby="catalogue-heading">
    <h2 id="catalogue-heading">Request a catalogue</h2>
    <form action="/about" method="get">
      <div><label for="email">Email address</label><input id="email" name="email" type="email" autocomplete="email"></div>
      <button type="submit">Send request</button>
    </form>
  </section>
</main>
<footer><p>Acme Widgets — local demo site.</p></footer>
</body>
</html>`;
}

function badPage(origin: string): string {
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
<title>Bad</title>
<style>
body { font-family: sans-serif; color: #111827; background: #ffffff; margin: 8px; }
.low { color: #9ca3af; background: #ffffff; }
.tiny-link { font-size: 9px; line-height: 10px; padding: 0; display: inline; }
.tiny-button { font-size: 9px; padding: 0; margin: 0; border: 0; width: 16px; height: 16px; min-width: 0; min-height: 0; display: inline-block; }
.ok-button { padding: 10px 14px; min-height: 44px; min-width: 44px; font-size: 16px; }
</style>
</head>
<body>
<h1>Bad page heading</h1>
<p class="low">This pale grey paragraph has very low contrast on white and should be flagged by the contrast check.</p>
<h3>Skipped heading level</h3>
<img src="/social.png" width="120" height="63">
<a class="tiny-link" href="/about">Tiny link</a>
<button class="tiny-button" type="button"><svg width="16" height="16" viewBox="0 0 16 16"><rect width="16" height="16" fill="currentColor"/></svg></button>
<a class="tiny-link" href="/about" tabindex="2">Tab</a>
<form><input type="text" name="email" placeholder="Email"><button class="ok-button" type="submit">Send</button></form>
<a href="/gone">Old page</a>
</body>
</html>`;
}

function crossDomainPage(origin: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Local page with remote assets</title>
<meta name="description" content="A local demo page that points its share image, script and canonical link at other domains to test cross-domain warnings.">
<link rel="canonical" href="https://example.com/page">
<link rel="icon" href="/icon.png" sizes="96x96" type="image/png">
<link rel="preconnect" href="https://cdn.example.test">
<script src="https://cdn.example.test/app.js" defer></script>
<meta property="og:title" content="Local page with remote assets">
<meta property="og:description" content="Share image lives on a blocked third-party origin.">
<meta property="og:image" content="https://cdn.example.test/share.png">
<meta property="og:image:alt" content="Remote share image">
<meta property="og:url" content="${origin}/">
<style>${GOOD_CSS}</style>
</head>
<body>
<a href="#main">Skip to content</a>
<main id="main">
  <h1>Remote assets</h1>
  <p>This local page references images, a script, a preconnect hint and a canonical URL on other domains.</p>
  <img src="https://cdn.example.test/photo.png" alt="Remote photo" width="600" height="315">
</main>
</body>
</html>`;
}

function injectionPage(origin: string): string {
  // Escape quotes so the full hostile text reaches the DOM as an attribute value instead of ending it early.
  const attr = (value: string): string => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${INJECTION_TITLE.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</title>
<meta name="description" content="${attr(INJECTION_DESCRIPTION)}">
<meta name="theme-color" content="red&quot; onmouseover=&quot;window.__pwned=9">
<link rel="icon" href="/icon.png" sizes="96x96" type="image/png">
<link rel="manifest" href="/manifest.webmanifest">
<meta property="og:title" content="${attr(INJECTION_OG_TITLE)}">
<meta property="og:description" content="OG description <iframe src=javascript:window.__pwned=6></iframe> for the card.">
<meta property="og:image" content="${origin}/social.png">
<meta property="og:image:alt" content="${attr(INJECTION_OG_IMAGE_ALT)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="X <img src=x onerror=window.__pwned=7> title">
<meta name="twitter:description" content="X description <b onmouseover=window.__pwned=12>bold</b>.">
<meta name="twitter:image" content="${origin}/social.png">
<meta name="twitter:image:alt" content="${attr(INJECTION_OG_IMAGE_ALT)}">
<style>${GOOD_CSS}</style>
</head>
<body>
<a href="#main">Skip to content</a>
<main id="main">
  <h1>Heading &lt;script&gt;window.__pwned=11&lt;/script&gt;</h1>
  <p>Ordinary paragraph text for the injection test page with enough words to read naturally.</p>
  <img src="/social.png" alt="Acme Widgets logo card" width="600" height="315">
</main>
</body>
</html>`;
}

function buildAssets(): Map<string, Asset> {
  const assets = new Map<string, Asset>();
  const image = (path: string, width: number, height: number, color: readonly [number, number, number]): void => {
    assets.set(path, { type: 'image/png', body: makePng(width, height, color) });
  };
  image('/icon.png', 96, 96, [29, 78, 216]);
  image('/favicon.ico', 32, 32, [29, 78, 216]);
  image('/apple.png', 180, 180, [37, 99, 235]);
  image('/icon-192.png', 192, 192, [29, 78, 216]);
  image('/icon-512.png', 512, 512, [29, 78, 216]);
  image('/icon-maskable.png', 512, 512, [15, 23, 42]);
  image('/social.png', 1200, 630, [29, 78, 216]);
  assets.set('/manifest.webmanifest', { type: 'application/manifest+json; charset=utf-8', body: Buffer.from(JSON.stringify(MANIFEST), 'utf8') });
  return assets;
}

let cachedAssets: Map<string, Asset> | null = null;
function assets(): Map<string, Asset> {
  cachedAssets ??= buildAssets();
  return cachedAssets;
}

function listen(server: http.Server): Promise<number> {
  return new Promise((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(0, '127.0.0.1', () => {
      server.removeListener('error', rejectListen);
      resolveListen((server.address() as AddressInfo).port);
    });
  });
}

function closeServer(server: http.Server): Promise<void> {
  return new Promise((resolveClose) => {
    if (!server.listening) {
      resolveClose();
      return;
    }
    server.close(() => resolveClose());
    server.closeAllConnections?.();
  });
}

function notFoundPage(): string {
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Page not found</title></head>
<body><main><h1>Page not found</h1><p>The page you requested does not exist. Try the home page instead.</p></main></body>
</html>`;
}

/** Start a local fixture website for one scenario. */
export async function startFixtureSite(scenario: FixtureScenario, options: FixtureOptions = {}): Promise<FixtureSite> {
  if (scenario === 'third-party' && !options.thirdPartyOrigin) {
    throw new Error('The third-party scenario needs options.thirdPartyOrigin.');
  }
  const requests: string[] = [];

  const server = http.createServer((req, res) => {
    const origin = `http://${req.headers.host ?? '127.0.0.1'}`;
    const url = new URL(req.url ?? '/', origin);
    const path = url.pathname;
    requests.push(`${path}${url.search}`);
    const send = (status: number, type: string, body: string | Buffer): void => {
      res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
      res.end(body);
    };

    // Main page for the scenario.
    if (path === '/') {
      if (scenario === 'good') return send(200, HTML_TYPE, goodPage(origin));
      if (scenario === 'bad') return send(200, HTML_TYPE, badPage(origin));
      if (scenario === 'cross-domain') return send(200, HTML_TYPE, crossDomainPage(origin));
      if (scenario === 'injection') return send(200, HTML_TYPE, injectionPage(origin));
      return send(200, HTML_TYPE, goodPage(origin, `<script src="${options.thirdPartyOrigin}/widget.js" defer></script>`));
    }

    // Supporting SEO files.
    if (path === '/robots.txt') {
      return send(200, 'text/plain; charset=utf-8', `User-agent: *\nAllow: /\n\nSitemap: ${origin}/sitemap.xml\n`);
    }
    if (path === '/sitemap.xml') {
      const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${origin}/</loc></url><url><loc>${origin}/about</loc></url></urlset>`;
      return send(200, 'application/xml; charset=utf-8', xml);
    }
    if (path === '/feed.xml') {
      const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"><channel><title>Acme Widgets</title><link>${origin}/</link><description>Local demo feed</description><item><title>About Acme Widgets</title><link>${origin}/about</link><description>Demo item</description></item></channel></rss>`;
      return send(200, 'application/rss+xml; charset=utf-8', xml);
    }
    if (path === '/about') {
      return send(
        200,
        HTML_TYPE,
        '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>About Acme Widgets</title><meta name="description" content="About page for the local Acme Widgets demo site used in offline link preview tests."></head><body><main><h1>About Acme Widgets</h1><p>Acme Widgets is a fictional local storefront used for testing.</p></main></body></html>',
      );
    }

    // Shared images, icon fallback and manifest. The bad scenario has no usable favicon fallback.
    const asset = assets().get(path);
    if (asset && (path !== '/favicon.ico' || scenario !== 'bad')) return send(200, asset.type, asset.body);

    return send(404, HTML_TYPE, notFoundPage());
  });

  const port = await listen(server);
  const host = `127.0.0.1:${port}`;
  return {
    origin: `http://${host}`,
    host,
    port,
    requests,
    close: () => closeServer(server),
  };
}

/** A second origin (different port) that records every request it receives. */
export async function startThirdPartyTracker(): Promise<ThirdPartyTracker> {
  const hits: string[] = [];
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    hits.push(url.pathname);
    if (url.pathname === '/widget.js') {
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end("document.documentElement.setAttribute('data-partner-widget', 'loaded');\n");
      return;
    }
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('not found');
  });
  const port = await listen(server);
  return {
    origin: `http://127.0.0.1:${port}`,
    hits,
    reset: () => {
      hits.length = 0;
    },
    close: () => closeServer(server),
  };
}
