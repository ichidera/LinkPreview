# LinkPreview

LinkPreview is a local-only link preview and page inspector. Paste a URL and it opens the page in a bundled headless Chromium on your machine, then builds one report showing how the link should look in browsers, on phones, in search results and in social apps — alongside metadata, SEO, icon/PWA, accessibility and performance checks with separate scores.

Nothing leaves your machine: no external APIs, CDNs, remote fonts, analytics or telemetry.

Repository: <https://github.com/ichidera/LinkPreview> · Maintained by [ichidera](https://github.com/ichidera)

## Requirements

- Node.js 22 or newer
- npm
- Playwright's Chromium build (`npx playwright install chromium`; on Linux CI machines use `npx playwright install --with-deps chromium`)

## Quick start

```sh
npm install
npx playwright install chromium
npm run build
npm start
```

Open <http://127.0.0.1:4173/> in your browser, paste a URL and press **Scan page**. `npm run dev` builds and starts in one step.

## What you get

### Address input

- Public domains, `localhost:port`, `127.0.0.1`, LAN addresses such as `192.168.1.20`, and `.onion` services.
- Without a scheme, `https://` is tried first and `http://` is used as a fallback, with a warning saying which one loaded.
- Self-signed or invalid HTTPS certificates are accepted only for local addresses, and the report warns that the certificate was not trusted.
- `.onion` targets are routed through a local Tor SOCKS proxy. If Tor is not running, the scan fails immediately with an explanation and sends no request.

### Previews

- **Browser chrome** in light and dark: active tab title, bookmark title, pinned tab label, address bar (with a local-HTTP vs HTTPS hint) and theme colour.
- **Icons & PWA**: iOS and Android home screen icons, the PWA install prompt and splash screen.
- **Search results**: Google and Bing snippets on desktop and mobile.
- **Social cards**: WhatsApp, Facebook, LinkedIn, X, Telegram, Discord, Slack and Pinterest.
- **Screenshots**: desktop 1440×900, tablet 820×1180 and phone 390×844 in light and dark colour schemes, with a lightbox.

Every preview value lists which tag supplied it, which fallback won, whether a generated default was used, and every candidate that was tried.

### Checks

- Metadata and SEO: title, description, canonical, robots meta, robots.txt, sitemap, hreflang, Open Graph, X cards, JSON-LD, headings, semantic HTML, alt text, internal links, feeds and the 404 page.
- Icons and PWA: favicons, Apple touch icons, Android icons, web manifest validity and installability hints.
- Accessibility basics: colour contrast, focus visibility, keyboard order, touch target size and accessible names for buttons and links.
- Performance and privacy: image dimensions and weight, lazy loading, font loading, lab load timings (clearly labelled as single-run lab figures), and warnings when a local page points images, scripts or its canonical URL at another domain.

### Scores, issues and checklist

- Four separate 0–100 scores — SEO foundations, social sharing, icons & PWA, accessibility — each starting at 100 minus severity-weighted deductions.
- Every issue has a severity, a plain-language explanation, evidence where available and a suggested fix with a **Copy fix** button.
- Privacy and performance findings are listed without affecting the four scores.
- A manual checklist covers what a local scan cannot verify, such as live platform cards, real-device installs and search-console checks.
- Scores are a local heuristic checklist. They are **not** a prediction of search rankings or real-world results.

### Offline HTML export

**Export offline HTML** downloads one self-contained report file: inline CSS, `data:` images only, no scripts, no external references, interactive controls stripped and checklist ticks frozen. A strict CSP meta tag in the exported file blocks any network access or script execution.

## Privacy and untrusted pages

- The server binds to `127.0.0.1` only and serves the UI and two JSON endpoints (`/api/session`, `/api/scan`).
- Scanned pages are untrusted. Their HTML is parsed inside headless Chromium and only plain extracted values reach the UI; the UI renders them through DOM text nodes, never as HTML. The export escapes the same way and drops all buttons and scripts.
- During a scan only the target's own origin may be requested. Every third-party request is refused and listed in the report. The **Allow third-party requests for this scan** switch relaxes this for that one scan only (for `.onion` targets every request still goes through Tor).
- Service workers, WebRTC/WebTransport, WebSockets and Web/Shared Workers are disabled during scans so pages cannot open unproxied network paths; features that rely on them are not exercised.
- Only local assets the page references (icons, manifest, robots.txt, sitemap, feeds, images, internal links) are fetched directly by the scanner, under size and time limits.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `LINKPREVIEW_PORT` (or `PORT`) | `4173` | Port for the local UI on `127.0.0.1`. `0` picks a free port. |
| `LINKPREVIEW_TOR_SOCKS` (or `TOR_SOCKS`) | probes `127.0.0.1:9050`, then `127.0.0.1:9150` | Local SOCKS5 proxy used for `.onion` targets. Accepts `socks5://host:port`, `host:port`, `[ipv6]:port` or a bare host. |

`LINKPREVIEW_PORT` takes precedence over `PORT`; `LINKPREVIEW_TOR_SOCKS` takes precedence over `TOR_SOCKS`.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run build` | Compiles the server and web UI into `dist/`. |
| `npm start` | Runs the built server (`dist/server/server/index.js`). |
| `npm run dev` | Builds, then starts the server. |
| `npm test` | Builds with tests and runs unit, scan and server test files serially with `--test-concurrency=1`. Launches headless Chromium for the scan tests (about 30 seconds). |
| `npm run test:e2e` | Builds and runs the Playwright browser tests of the UI, interactions and offline export (about 20 seconds). |
| `npm run smoke` | Builds, boots the built server on an ephemeral port and checks the UI, session API and error responses without launching Chromium. |

Tests use their own local fixture websites on `127.0.0.1` and never contact external hosts. Downloaded exports during tests are written under `test-results/`, which is gitignored.

## Project layout

```text
src/core/      Scanning engine: URL and Tor handling, network policy, extraction, checks, previews, scoring
src/core/checks/    SEO, social, icons/PWA, accessibility, performance and cross-origin checks
src/core/extract/   Page metadata, manifest, directives and accessibility data extraction
src/core/previews/  Preview value construction and image resolution
src/server/    Local HTTP server (app.ts) and CLI entry point (index.ts)
src/shared/    Types shared by server and web UI
src/web/       Browser UI: DOM rendering, previews, findings, technical details and export
src/web/render/     Section renderers grouped into previews, findings and shared parts
src/web/styles/     Stylesheets, including print rules for the exported report
scripts/       Build, test, E2E and smoke entry points (scripts/lib holds shared helpers)
tests/         Unit, server, real-scan and E2E tests, plus local fixture sites and helpers
.github/       Issue templates, pull request template and CI workflow
```

Build output (`dist/`), dependencies (`node_modules/`), test downloads (`test-results/`) and local scratch files are gitignored and never part of the tracked project.

## Contributing

Bug reports, fixture ideas and focused pull requests are welcome at <https://github.com/ichidera/LinkPreview>. See [CONTRIBUTING.md](CONTRIBUTING.md) for setup, test and review expectations, and use the templates in `.github/`.

## License

[MIT](LICENSE) © ichidera
