# <img src="output/linkpreview-skill-logo-512.png" alt="LinkPreview logo" width="64" height="64" align="absmiddle" /> LinkPreview

LinkPreview is a local-only link preview and page inspector. Paste a URL and it opens the page in a bundled headless Chromium on your machine, then builds one report showing how the link should look in browsers, on phones, in search results and in social apps — alongside metadata, SEO, icon/PWA, accessibility and performance checks with separate scores.

Nothing leaves your machine: no external APIs, CDNs, remote fonts, analytics or telemetry. The same engine also runs from the command line (`linkpreview scan <url-or-built-folder>`) and on demand as an MCP server (`linkpreview mcp`) for any web project you are building with a coding agent.

Website: <https://ichidera.github.io/LinkPreview/> · Repository: <https://github.com/ichidera/LinkPreview> · Maintained by [ichidera](https://github.com/ichidera)

## Screenshots

<p align="center">
  <img src="output/screenshots/02-report-overview.png" alt="LinkPreview report overview showing four scores and section navigation" width="100%" />
</p>
<p align="center"><sub><b>Report overview</b> — four local heuristic scores, section tabs and one-click offline export.</sub></p>

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="output/screenshots/03-browser-previews.png" alt="Light and dark browser previews with tab titles, address bars and theme colors" width="100%" />
      <br />
      <sub><b>Browser previews</b> — tabs, address bars and theme colors in light and dark mode.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="output/screenshots/04-social-previews.png" alt="WhatsApp and Facebook social share card previews with their source metadata" width="100%" />
      <br />
      <sub><b>Social cards</b> — how the link looks when shared, with the tag behind every value.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="output/screenshots/05-screenshot-gallery.png" alt="Desktop light and dark viewport captures of the scanned site" width="100%" />
      <br />
      <sub><b>Viewport captures</b> — desktop, tablet and phone views in light and dark mode.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="output/screenshots/06-issues-and-fixes.png" alt="Issues and fixes list with suggested fixes and copy buttons" width="100%" />
      <br />
      <sub><b>Issues &amp; fixes</b> — plain-language findings with copyable suggested fixes.</sub>
    </td>
  </tr>
</table>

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

## Use from the command line

The built `linkpreview` CLI scans one URL or built static folder, prints a compact Markdown report (or JSON) and can write the same self-contained offline HTML report as the UI. Prepare it with `npm link` from this checkout or install it globally from a pinned release tag (`npm install -g github:ichidera/LinkPreview#v0.1.0`; both the install and `npx playwright install chromium` use the network during setup).

```sh
linkpreview scan <url-or-built-folder> [--json] [--export <file>] [--allow-third-party]

linkpreview scan https://example.com/page
linkpreview scan ./dist
linkpreview scan ./dist --export linkpreview-report.html
linkpreview scan ./dist --json
linkpreview scan https://example.com --allow-third-party
linkpreview scan --help
```

- Pass an `http(s)` URL, a local dev server, a `.onion` address (via a local Tor SOCKS proxy) or a built folder containing `index.html` at its root. A built folder is served briefly on an ephemeral `127.0.0.1` port for that scan only and shut down afterwards.
- `--json` keeps stdout pure JSON for scripts and agents; with `--json --export <file>`, the export path note goes to stderr.
- `--export <file>` embeds card previews and screenshots; the HTML has no scripts and uses a strict CSP.
- `--allow-third-party` relaxes the blocked-by-default third-party request policy for that one scan only.
- Exit codes: `0` scan completed (even with low scores or findings), `1` scan/setup/export failure, `2` usage error such as missing folder or bad arguments. Errors go to stderr with the `ScanError` code and a short hint.
- Without linking the CLI, run the built entry point directly: `node dist/server/server/cli.js scan ./dist`.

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

## Website and browser playground (GitHub Pages)

<https://ichidera.github.io/LinkPreview/> is a static site built from `src/site/` and deployed by `.github/workflows/pages.yml` on pushes to `main`. Everything on it runs in the browser:

- a landing page explaining the local tool and its on-demand MCP server;
- an interactive metadata playground that renders the same browser, icons/PWA, search and social preview components from the values you type and the images you pick. Uploaded images stay in the tab as in-memory `data:` URLs, the URL field is never fetched, and the page's CSP sets `connect-src 'none'` so it cannot make network requests.

GitHub Pages cannot run Node or headless Chromium, so the real scanner, screenshots, checks and scores always run locally on your own machine. The playground says so too.

## Use as an MCP server (on demand)

LinkPreview ships an MCP server over stdio, so any MCP-capable coding agent can inspect the site you are working on. Nothing runs in the background: the MCP client starts the server when it needs it, every tool call launches a fresh local headless-Chromium scan (one at a time), and the process exits as soon as the client closes its stdin. No port is opened and no separate service has to be kept alive.

Prepare the command once, for example by linking this checkout onto your `PATH`:

```sh
npm install
npx playwright install chromium
npm link
```

This exposes `linkpreview` (local web UI, `linkpreview scan` or `linkpreview mcp`) and `linkpreview-mcp` (stdio server). Alternatively run `npm install -g github:ichidera/LinkPreview` (or pin a release tag such as `#v0.1.0`); the `prepare` script builds `dist/` during install.

Add the server to a project's MCP configuration — the same `mcpServers` shape used by Claude Code, Cursor, VS Code, OpenCode and similar clients (check your client's docs for the exact file name):

```json
{
  "mcpServers": {
    "linkpreview": {
      "command": "linkpreview-mcp"
    }
  }
}
```

Without putting anything on `PATH`, point `node` at the built entry point (this form works directly on Windows too):

```json
{
  "mcpServers": {
    "linkpreview": {
      "command": "node",
      "args": ["C:/path/to/LinkPreview/dist/server/mcp/index.js"]
    }
  }
}
```

or let `npx` fetch and run it from the GitHub repository:

```json
{
  "mcpServers": {
    "linkpreview": {
      "command": "npx",
      "args": ["-y", "github:ichidera/LinkPreview", "mcp"]
    }
  }
}
```

On Windows, clients that cannot launch `.cmd` shims directly should use the `node` form or their documented `cmd /c` wrapper. To use a non-default Tor proxy, add `"env": { "LINKPREVIEW_TOR_SOCKS": "socks5://127.0.0.1:9050" }` to the server entry.

### MCP tools

| Tool | Arguments | What it returns |
| --- | --- | --- |
| `scan_page` | `url`, optional `allow_third_party` (default `false`) | Compact Markdown plus structured content: the four heuristic scores, every issue with severity, explanation, evidence and suggested fix, check totals with non-passing checks, preview values with the tag that supplied each and any fallback, screenshot availability, blocked third-party requests, lab timings and the manual checklist. Screenshot pixels and icon data URLs are omitted to keep the agent's context small. |
| `capture_screenshot` | `url`, optional `viewport` (`desktop` 1440×900, `tablet` 820×1180, `phone` 390×844; default `desktop`), optional `color_scheme` (`light` or `dark`; default `light`), optional `allow_third_party` | One screenshot as an MCP image block, with viewport, colour scheme, dimensions and byte size. Runs a fresh scan, so it takes a few seconds. |
| `export_report` | `url`, optional `output_path`, optional `allow_third_party` | Writes the full standalone offline HTML report to disk and returns its absolute path, byte size, scores and finding counts. Relative paths resolve against the server's working directory (normally your project root), parent folders are created, and the default name is `linkpreview-<host>-<timestamp>.html` there. |

Every tool accepts local dev servers (`http://localhost:3000`), LAN IPs, public domains and `.onion` addresses (via local Tor), follows the same privacy rules as the UI, and treats text copied from scanned pages as untrusted data. `scan_page` says so explicitly if third-party requests were blocked, and `allow_third_party: true` relaxes that for one scan only. Scores and checklist stay identical to the web UI and still never predict search rankings.

## Use as an agent skill

`skills/linkpreview/` is a self-contained Agent Skill for coding agents that follow the `SKILL.md` convention. It bundles the scan-only CLI source (`cli/src/`), ready-to-run modules (`cli/dist/`), pinned dependency metadata (`cli/package.json` and `cli/package-lock.json` for `playwright@1.66.1`) and a standalone self-test, plus a score guide, worked example and sample page. `SKILL.md` runs `node cli/run.mjs scan ...`; it does not install a global CLI or fetch LinkPreview from elsewhere. The skill's one-time setup installs the pinned dependency from the npm registry with `npm ci --omit=dev --ignore-scripts` inside `cli/` and Playwright Chromium, and notes that those setup steps use the network; scans themselves stay local-only with no API keys and no external services.

```sh
# CLI scans (after `npm link` or global install; or use `node dist/server/server/cli.js scan ...`)
linkpreview scan ./dist
linkpreview scan https://example.com/page --export linkpreview-report.html
linkpreview scan ./dist --json

# Verify the skill self-test from a checkout (uses the bundled skill CLI)
npm run test:skill
# Or from the repo root with the bundled CLI explicitly:
node skills/linkpreview/scripts/selftest.mjs --cli skills/linkpreview/cli/run.mjs

# Refresh the bundled skill CLI source/build, then build the text-only skill ZIP
npm run sync:skill-cli
npm run package:skill
```

The CLI serves a built folder only on `127.0.0.1` on an ephemeral port for the duration of that scan; no background server is kept. `--export` writes the same self-contained offline HTML report as the UI (with the visual card previews), and `--allow-third-party` relaxes the network policy for one scan only. The self-test embeds its own sample page, writes it under `os.tmpdir()`, runs `scan --json` with the bundled CLI and removes the temp folder; it reads no other package file. `npm run package:skill` syncs `cli/src/` and `cli/dist/` from `src/` and the server build, validates and packages `skills/linkpreview/` plus the MIT `LICENSE` (only UTF-8 text files, one `SKILL.md`, no `node_modules`, valid names, scripts under 20 KB, exact pinned CLI dependencies with a matching lockfile) into `output/linkpreview-skill.zip` and prints the file list and size. Committed listing media sits beside it: `output/linkpreview-skill-logo-512.png` (512×512 PNG) and six PoC screenshots under `output/screenshots/`. See [`skills/linkpreview/SKILL.md`](skills/linkpreview/SKILL.md), [`references/scores.md`](skills/linkpreview/references/scores.md) and [`references/example-run.md`](skills/linkpreview/references/example-run.md).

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

`LINKPREVIEW_PORT` takes precedence over `PORT`; `LINKPREVIEW_TOR_SOCKS` takes precedence over `TOR_SOCKS`. The port variable only applies to the local web UI; the MCP server reads `LINKPREVIEW_TOR_SOCKS` / `TOR_SOCKS` from the environment its client passes in.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run build` | Compiles the server, MCP server and web UI into `dist/`, refreshes the bundled skill CLI copy under `skills/linkpreview/cli/`, and builds the static GitHub Pages site into `dist/pages/`. |
| `npm start` | Runs the built local web UI server (`dist/server/server/index.js`). `linkpreview` (built CLI) does the same and adds `linkpreview scan <url-or-built-folder>`, `linkpreview mcp`, `--help` and `--version`. |
| `npm run dev` | Builds, then starts the local web UI server. |
| `npm test` | Builds with tests and runs unit, scan, server, CLI, MCP, site and skill test files serially with `--test-concurrency=1`. Launches headless Chromium for scan, MCP export and skill tests (about 50 seconds). |
| `npm run test:e2e` | Builds and runs the Playwright browser tests of the UI, interactions, offline export and GitHub Pages playground (about 25 seconds). |
| `npm run test:skill` | Runs the standalone agent skill self-test with the bundled CLI (`skills/linkpreview/cli/run.mjs`; uses the embedded sample page in `os.tmpdir()`, requires root dependencies and Chromium; about 5 seconds). |
| `npm run sync:skill-cli` | Copies the scan-only CLI TypeScript source (`cli/src/`) and compiled modules (`cli/dist/`; gitignored) into `skills/linkpreview/cli/` from `src/` and the server build. `npm run build` also runs this. |
| `npm run package:skill` | Syncs the bundled skill CLI, validates `skills/linkpreview/` plus MIT `LICENSE` and pinned CLI dependencies, and builds `output/linkpreview-skill.zip`; prints the file list and size. The ZIP, 512×512 skill logo and PoC screenshots are committed; other files under `output/` are ignored. |
| `npm run smoke` | Builds, boots the built server on an ephemeral port and checks the UI, session API and error responses without launching Chromium. |

Tests use their own local fixture websites on `127.0.0.1` and never contact external hosts. Downloaded exports during tests are written under `test-results/`, which is gitignored; the standalone skill self-test is the one exception and writes/removes its sample under `os.tmpdir()`. Installing or packing runs `prepare` (`node scripts/build.mjs`); the npm package ships only `dist/server/`, `dist/web/`, `README.md`, `LICENSE` and `package.json` (configured through `files` in `package.json`), so the Pages site, skill files and test builds are not packed.

## Project layout

```text
src/core/      Scanning engine: URL and Tor handling, network policy, extraction, checks, previews, scoring
src/core/checks/    SEO, social, icons/PWA, accessibility, performance and cross-origin checks
src/core/extract/   Page metadata, manifest, directives and accessibility data extraction
src/core/previews/  Preview value construction and image resolution
src/mcp/       MCP stdio server: tool definitions, compact scan summary, Markdown formatter and offline export renderer
src/server/    Local HTTP server (app.ts), scan command modules (scan-*.ts) and CLI entry point (cli.ts, index.ts)
src/shared/    Types and version constant shared by server, CLI, MCP server and web UI
src/site/      Static GitHub Pages landing page plus its client-side preview playground (main.ts, playground.ts, styles)
src/web/       Browser UI: DOM rendering, previews, findings, technical details and export
src/web/render/     Section renderers grouped into previews, findings and shared parts
src/web/styles/     Stylesheets, including print rules for the exported report
skills/linkpreview/ Agent Skill: SKILL.md, standalone self-test, score guide, example run, sample page assets and bundled CLI (cli/src + cli/dist + pinned package files)
output/        Committed listing deliverables: skill ZIP, 512×512 skill logo and PoC screenshots (other files ignored)
scripts/       Build, sync, test, E2E, smoke and skill-packaging entry points (scripts/lib holds shared helpers)
tests/         Unit, server, real-scan, MCP, skill, site and E2E tests, plus local fixture sites and helpers
.github/       Issue templates, pull request template, CI workflow and GitHub Pages deployment workflow
```

Build output (`dist/`, including the Pages site in `dist/pages/`), dependencies (`node_modules/`), test downloads (`test-results/`) and local scratch files are gitignored and never part of the tracked project. Tracked deliverables under `output/` are the packaged skill archive `output/linkpreview-skill.zip`, the 512×512 skill logo `output/linkpreview-skill-logo-512.png` and the six PoC screenshots under `output/screenshots/`; any other files under `output/` are gitignored.

## Contributing

Bug reports, fixture ideas and focused pull requests are welcome at <https://github.com/ichidera/LinkPreview>. See [CONTRIBUTING.md](CONTRIBUTING.md) for setup, test and review expectations, and use the templates in `.github/`.

## License

[MIT](LICENSE) © ichidera
