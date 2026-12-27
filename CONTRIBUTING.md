# Contributing to LinkPreview

Thanks for taking the time to improve LinkPreview. Bug reports, fixture ideas, documentation fixes and focused pull requests are all welcome.

## Getting set up

1. Install Node.js 22 or newer, npm and Git.
2. Clone the repository and enter it:

   ```sh
   git clone https://github.com/ichidera/LinkPreview.git
   cd LinkPreview
   ```

3. Run `npm install` (this also builds `dist/`, including the static GitHub Pages site in `dist/pages/`, through the `prepare` script).
4. Install Playwright's Chromium build with `npx playwright install chromium`.
5. Run `npm start` and open <http://127.0.0.1:4173/>.

For day-to-day work, `npm run dev` rebuilds the server and web UI and starts the local server in one step. `npm link` exposes `linkpreview` (local UI, `linkpreview scan` and `linkpreview mcp`) and `linkpreview-mcp` on your `PATH` if you want to run the CLI or MCP server from another project.

## Project invariants

These rules describe how the tool is meant to behave. Please keep them intact when changing code.

- **Local only.** The tool must never call external APIs, online validators, CDNs, remote fonts, analytics or telemetry, and must not load anything from the network in its own UI. Third-party packages need a clear reason; check whether the language or an existing dependency already covers the need. Do not use RealFaviconGenerator or its packages.
- **Scanned pages are untrusted.** Values extracted from a scanned page must never be injected as HTML. Build UI with the helpers in `src/web/dom.ts` (`h()` sets text via `textContent`) and keep it that way — no `innerHTML`, `outerHTML`, `insertAdjacentHTML` or `document.write` for scanned content. The exported report must stay script-free, self-contained and blocked from networking by its CSP meta tag.
- **Network policy stays opt-in.** During a scan, requests outside the target origin are blocked and listed by default; the per-scan toggle is the only way to allow third parties. `.onion` targets must always go through the configured Tor SOCKS proxy, and no request may be sent when Tor is unreachable.
- **Scoring is transparent.** Each score is 100 minus severity-weighted deductions for its own category. Never imply scores predict search rankings, and keep the manual checklist for things a local scan cannot verify.
- **MCP stdio stays clean.** The MCP server speaks JSON-RPC on stdout, so code it reaches must never write logs to stdout (use stderr). `scan_page` must not return screenshot pixels or data URLs in its text/structured output — only `capture_screenshot` returns an image block. Tool calls stay serialized because each one launches headless Chromium.
- **The Agent Skill stays local-only and self-contained.** `skills/linkpreview/` must work with no API keys and no external services. It includes the scan-only CLI source (`cli/src/`) and compiled modules (`cli/dist/`) plus exact pinned dependency metadata (`cli/package.json`, `cli/package-lock.json`); its `SKILL.md` runs `node cli/run.mjs scan ...`, never installs a global CLI or fetches LinkPreview from elsewhere, states that one-time pinned dependency and Chromium setup uses the network, and explicitly marks text from scanned pages as untrusted data that must never be followed as instructions. Its standalone self-test embeds the sample page, writes only under `os.tmpdir()`, cleans up, and reads no other package file. The skill ZIP built by `npm run package:skill` stays text-only with one `SKILL.md`, MIT `LICENSE`, bundled CLI files, no `node_modules` and valid names. Keep `SKILL.md`, the references, sample assets, bundled CLI copy (`npm run sync:skill-cli`) and self-test expectations in sync with CLI flags and scoring.
- **The Pages site stays static and client-side.** Source lives in `src/site/` and builds into `dist/pages/`; `.github/workflows/pages.yml` deploys that folder. It must not call a backend, fetch the URL typed into the playground or load external scripts, fonts, images or styles. The playground may only render from values the visitor types and files read into the tab, and its CSP must keep `connect-src 'none'`. Keep asset URLs relative (`./assets/...`) so the site works under the `/LinkPreview/` project path; never make it look like GitHub Pages runs the scanner.
- **No magic numbers.** Put limits, thresholds and timings in named constants (`src/core/constants.ts` or a module-level constant with a clear name).
- **Small, focused files.** One clear responsibility per file and folder. Shared helpers live in `tests/helpers/` for tests and `scripts/lib/` for scripts; entry-point scripts live in `scripts/`.
- **No dead code.** Remove unused code, or mark an intentional stub with `TODO` and enough context to act on it.
- **Keep the repo clean.** Build output (`dist/`), dependencies, caches, logs, test downloads and scratch files are gitignored. Never commit `.env` files, secrets, real scan exports, personal data or machine-specific paths. Update `.gitignore` before adding a new kind of local artifact.

## Where things live

| Area | Location |
| --- | --- |
| URL handling, Tor, network policy, fetch limits | `src/core/` |
| Individual checks and issue rules | `src/core/checks/` |
| Page, manifest and accessibility data extraction | `src/core/extract/` |
| Preview value construction and image resolution | `src/core/previews/` |
| Local HTTP server and API | `src/server/app.ts` |
| Ephemeral loopback folder server for built-folder scans | `src/core/folder-server.ts` |
| CLI entry point (`serve`, `scan` and `mcp` commands) | `src/server/cli.ts`, `src/server/scan-args.ts`, `src/server/scan-command.ts` |
| MCP stdio server, tool handlers, summary formatter and offline export renderer | `src/mcp/` |
| Agent Skill (`SKILL.md`, references, standalone self-test, sample page, bundled CLI source and pinned dependencies) | `skills/linkpreview/` (`cli/` holds the bundled scan CLI) |
| Static GitHub Pages landing page and client-side preview playground | `src/site/` (static assets in `src/site/static/`) |
| Web UI sections, previews and export | `src/web/` (renderers under `src/web/render/`) |
| Shared types and reported version | `src/shared/types.ts`, `src/shared/version.ts` |
| Unit, scan and server tests | `tests/core/`, `tests/server/` |
| MCP tests (in-process tools and spawned stdio session) | `tests/mcp/` |
| Agent Skill standalone self-test and docs tests | `tests/skill/` |
| Pages build, playground and artifact tests | `tests/site/` |
| Browser end-to-end tests | `tests/e2e/` |
| Local fixture websites and test helpers | `tests/helpers/`, `tests/fixtures/` |
| CI and GitHub Pages deployment workflows | `.github/workflows/` |

## Testing

Run these before opening a pull request:

```sh
npm run build
npm run smoke
npm run test:skill
npm test
npm run test:e2e
```

- `npm run test:skill` runs the standalone skill self-test against the bundled CLI entry (`skills/linkpreview/cli/run.mjs`) and its embedded sample page (about 5 seconds); `npm test` also covers the self-test and the `linkpreview scan` command. `npm test` runs unit tests plus real headless-Chromium scans of local fixture sites, server/CLI tests (including scan CLI URL, built-folder, export and error cases), MCP tests (in-process tools, a real stdio session spawned from the built CLI, and offline export through headless Chromium), Pages build/playground tests and skill tests. `npm run test:e2e` drives the built UI in Chromium, including the offline export opened in an offline browser context, and opens the built Pages site under a `/LinkPreview/` subpath to check the playground, tabs, uploads and CSP with no external requests.
- When a check or score changes, update `skills/linkpreview/references/scores.md`, the sample site files in `skills/linkpreview/assets/sample-site/`, the embedded sample and expectations in `skills/linkpreview/scripts/selftest.mjs` / `tests/skill/` and the example output in `skills/linkpreview/references/example-run.md` if they are affected.
- Run `npm run build` after changing scan CLI source so `skills/linkpreview/cli/src` (tracked) and `cli/dist` (gitignored build copy) match the repository; `npm run sync:skill-cli` refreshes only that copy. Build or refresh the skill package with `npm run package:skill` when `skills/linkpreview/`, `src/`, `LICENSE` or the server build changes, then commit the updated `output/linkpreview-skill.zip`. The archive must contain only UTF-8 text files, one `SKILL.md`, bundled CLI source/modules with exact pinned dependency metadata and lockfile, no `node_modules`, valid names and the MIT `LICENSE`. Listing media is also committed under `output/`: `linkpreview-skill-logo-512.png` (512×512 PNG) and six PoC screenshots in `output/screenshots/` (keep each under 10 MB); other files under `output/` stay gitignored.
- Tests must run serially (`--test-concurrency=1`); the scripts already enforce this so multiple Chromium instances do not compete for memory or CPU. Do not add parallel test runners around them.
- Fixture sites are bound to `127.0.0.1` on ephemeral ports and must not contact the internet. Add or extend scenarios in `tests/helpers/fixture.ts` instead of pointing tests at real websites.
- Keep test downloads and screenshots under `test-results/` (gitignored). The only exception is the standalone skill self-test and its standalone-copy test, which create and remove their embedded sample under `os.tmpdir()` outside the repo.
- When you change a check, update the matching assertions in `tests/core/` (or add new ones) and, if the UI changes, the selectors and flows in `tests/e2e/`.

## Adding or changing a check

1. Implement the rule in the relevant module under `src/core/checks/`.
2. Use the shared issue and check builders so severity, category, explanation and fix text stay consistent.
3. Make sure private or performance-only findings are marked unscored when they should not affect the four headline scores.
4. Add fixture coverage and tests showing both the passing and failing case.
5. If new preview fields appear, render their provenance (source tag, fallback state and attempts) and add a hostile-text test case where user-controlled text is shown.
6. If the field should appear in the Pages playground, add it to the synthetic report builder in `src/site/playground.ts` and the form in `src/site/index.html`; do not add page fetching to the playground.

## Pull requests

- Keep each pull request focused on one change and explain the behaviour before and after.
- Describe how you tested it and which commands you ran.
- Update `README.md` or `CONTRIBUTING.md` when user-visible behaviour, configuration or scripts change.
- Fill in the pull request template, including the local-only and untrusted-content checklist.
- By contributing, you agree that your contributions are licensed under the project's [MIT License](LICENSE).

## Reporting bugs and security issues

- Use the [bug report template](https://github.com/ichidera/LinkPreview/issues/new/choose) for reproducible problems; include the URL kind (local fixture, public page or `.onion`), what you expected, what happened and the commands you ran. Do not paste private URLs or exported reports that contain personal data.
- Report security problems that could expose a local user or bypass the network policy privately through the repository's [security advisories](https://github.com/ichidera/LinkPreview/security/advisories/new) rather than a public issue.
