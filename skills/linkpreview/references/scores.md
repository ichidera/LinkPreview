# LinkPreview scores: SEO and accessibility guide

Scores are a transparent local checklist heuristic, not a prediction of search rankings, real-user performance or how any specific platform will render a page. Every deduction is listed with the issue that caused it.

## How every score is calculated

There are four independent categories: **SEO foundations** (`seo`), **Social sharing** (`social`), **Icons & PWA** (`icons`) and **Accessibility** (`accessibility`). Each starts at 100 and loses the weight of every **scored** issue in its category; the result never drops below 0.

| Severity | Points deducted |
| --- | --- |
| critical | 25 |
| serious | 15 |
| moderate | 8 |
| minor | 3 |
| info | 0 |

| Score | Grade |
| --- | --- |
| 95–100 | A+ |
| 90–94 | A |
| 80–89 | B |
| 70–79 | C |
| 60–69 | D |
| below 60 | F |

- Different issues can stack (for example, a page can lose points for both a missing title and a missing meta description).
- Only issues marked `scored` affect the four scores. Performance findings (`perf-*`), local cross-domain/privacy findings (`privacy-*`), and icon/manifest findings blocked by the network policy are reported with `scored: false` and leave the scores unchanged. Review them anyway.
- Checks with status `pass` or `info` and warnings without an issue do not deduct points. The report's **Checks** section lists every `warn`/`fail` check, including ones that do not create an issue.
- Fix a scored issue and rerun: the score should recover by exactly that issue's points unless the change reveals a new issue.

## SEO foundations score

The SEO checks cover metadata, crawl directives, discoverability files, headings, links and structured data. Common issue IDs and their deductions:

| Issue ID | Severity (points) | Trigger and quick fix |
| --- | --- | --- |
| `seo-title-missing` | serious (15) | No non-empty `<title>`. Add one unique, descriptive title. |
| `seo-title-short` / `seo-title-long` | minor (3) | Title outside about 15–60 characters. Lead with the page topic; keep the brand at the end. |
| `seo-title-multiple` | minor (3) | More than one `<title>`; keep a single one in `<head>`. |
| `seo-description-missing` | moderate (8) | No non-empty `<meta name="description">`. Add a concise summary. |
| `seo-description-length` | minor (3) | Description outside about 70–160 characters. Rewrite to fit without padding. |
| `seo-description-multiple` | minor (3) | More than one non-empty meta description; keep the first/only intended one. |
| `seo-canonical-multiple` | moderate (8) | Several `rel="canonical"` links; keep one self-referencing absolute URL unless syndicating deliberately. |
| `seo-canonical-invalid` | moderate (8) | Canonical has no usable http(s) URL. Point it at the page's absolute URL. |
| `seo-canonical-external` | moderate (8) | Canonical names another domain, telling search engines this page duplicates it. Use a self-referencing canonical unless intentional. |
| `seo-noindex` | serious (15) | Robots meta blocks indexing (`noindex`, including googlebot). Remove it on pages meant to be found; it is not access control. |
| `seo-nofollow` | minor (3) | Robots meta sets `nofollow`; remove it when internal links should carry crawl signals. |
| `seo-robots-txt-invalid` | minor (3) | `/robots.txt` returned an HTML page (often an SPA fallback). Serve real `text/plain` rules or a clean 404. |
| `seo-robots-blocked` | serious (15) | `robots.txt` disallows the scanned path for `*` or Googlebot. Narrow or remove the blocking `Disallow` rule. |
| `seo-robots-txt-unavailable` | minor (3) | `/robots.txt` returned an unexpected HTTP error other than 404/410. Serve a valid 200 plain-text file or 404. |
| `seo-sitemap-invalid` | moderate (8) | A sitemap URL returned something other than `<urlset>`/`<sitemapindex>` XML. Serve valid XML at `/sitemap.xml` and declare it in `robots.txt`. |
| `seo-sitemap-missing` | minor (3) | No sitemap at declared URLs or `/sitemap.xml`. Optional for tiny sites, useful as the site grows. |
| `seo-hreflang-invalid` | minor (3) | An hreflang entry has an invalid code or URL. Use BCP 47 codes (`en`, `en-GB`, `x-default`) and absolute URLs. |
| `seo-hreflang-duplicate` | moderate (8) | The same hreflang code appears more than once; emit one link per language/region. |
| `seo-hreflang-xdefault` | minor (3) | An hreflang set has no `x-default` fallback entry. |
| `seo-hreflang-self` | minor (3) | The hreflang set never references the scanned page itself; add its self-referencing entry. |
| `seo-h1-missing` | moderate (8) | No `<h1>` in the document. Add one clear page heading in `<main>`. |
| `seo-h1-multiple` | minor (3) | More than one `<h1>`; keep one and use `<h2>`/`<h3>` for sections. |
| `seo-heading-structure` | minor (3) | Skipped heading levels (for example `h2` → `h4`) or empty headings. Step down one level at a time and remove empty headings. |
| `seo-broken-internal-links` | moderate (8) | A sample of same-origin links (up to 8, excluding action/logout/download links) failed to load. Fix or redirect the URLs. |
| `seo-feed-broken` | minor (3) | An advertised `<link rel="alternate">` feed failed or was not valid RSS/Atom/JSON Feed. Fix or remove the link. |
| `seo-404-empty` | minor (3) | Missing URLs return 404 but the body has almost no content. Serve a helpful 404 page. |
| `seo-404-redirect` | minor (3) | Unknown URLs redirect instead of returning 404. Return 404 directly. |
| `seo-404-soft` | moderate (8) | Unknown URLs return HTTP 200 (SPA fallback or catch-all). Return a real 404 status for unmatched routes. |
| `seo-404-server-error` | moderate (8) | Unknown URLs return 5xx; handle unmatched routes with a 404 page. |
| `seo-jsonld-invalid` | moderate (8) | An `application/ld+json` block is not valid JSON; fix the syntax. |
| `seo-jsonld-context` | minor (3) | Valid JSON-LD lacks `"@context": "https://schema.org"`. |

Not every check creates an issue: no canonical, no hreflang, no JSON-LD, optional JSON-LD fields, and missing `robots.txt` (clean 404) are informational or pass. A page can still score 100 with those optional items absent.

Quick triage: fix `seo-title-missing`, `seo-noindex`, `seo-robots-blocked` first (15 each), then canonical/description/H1/sitemap/404 issues, then small metadata and optional hints.

## Accessibility score

Accessibility checks run against DOM data collected at the **390×844 phone viewport**, plus a real Tab-key focus probe on that rendered page. They catch common WCAG basics but cannot judge whether alt text is meaningful, whether reading order makes sense with a screen reader, or contrast over images/gradients/opacity.

| Issue ID | Severity (points) | Trigger and quick fix |
| --- | --- | --- |
| `a11y-lang-missing` | serious (15) | `<html>` has no `lang`. Add the page language, for example `<html lang="en">`. |
| `a11y-lang-invalid` | minor (3) | `lang` does not look like a valid BCP 47 tag; use forms such as `en`, `en-GB`, `pt-BR`, `zh-Hans`. |
| `a11y-viewport-missing` | minor (3) | No mobile viewport meta; add `<meta name="viewport" content="width=device-width, initial-scale=1">`. |
| `a11y-zoom-blocked` | serious (15) | Viewport meta uses `user-scalable=no` or `maximum-scale` below 2, blocking pinch zoom (WCAG 1.4.4). Remove those restrictions. |
| `a11y-img-alt-missing` | serious (15) if any affected image is visible at desktop width; moderate (8) if only hidden/offscreen | At least one `<img>` has no `alt` attribute. Describe meaningful images and use `alt=""` for decorative ones. Empty `alt=""` is valid and not flagged. |
| `a11y-contrast-low` | serious (15) | Visible text nodes fail WCAG 2.1 AA contrast: 4.5:1 for normal text, 3:1 for large text (24px+, or 18.66px+ bold). Darken text or lighten the background; check both themes. |
| `a11y-touch-targets` | serious (15) | Interactive targets smaller than 24×24 CSS px at 390×844 (WCAG 2.5.8 minimum). Give controls padding / `min-width` / `min-height`; 44×44 px is comfortable. |
| `a11y-focus-invisible` | serious (15) | Tabbing to a tested control showed no visible focus change (outline, border, shadow or colour). Add a clear `:focus-visible` style; never remove outlines without a replacement. |
| `a11y-tabindex-positive` | moderate (8) | Positive `tabindex` values override natural focus order. Remove them and follow DOM order. |
| `a11y-button-name` | serious (15) | A `<button>`, input button or `role="button"` has no accessible name. Add text, or `aria-label` plus `aria-hidden="true"` on the icon. |
| `a11y-link-name` | serious (15) | A displayed link has no text, `aria-label`, `title` or image alt. Give icon links an accessible label. |
| `a11y-form-label` | serious (15) | A visible form control has no programmatic label (`<label for>`, `aria-label`, `aria-labelledby` or `title`). Placeholders alone are not labels. |
| `a11y-clickable-not-focusable` | serious (15) | Elements with `onclick` or `role="button"`/`role="link"` are not native focusable controls. Use `<button>`/`<a href>`, or add `tabindex="0"`, role, name and Enter/Space handling. |
| `a11y-anchor-without-href` | minor (3) | Visible `<a>` without `href` is not focusable or announced as a link. Use a real link or a button. |
| `a11y-iframe-title` | minor (3) | An `<iframe src>` has no title. Add a short title describing the embedded content. |
| `a11y-main-landmark` | minor (3) | No `<main>` landmark; wrap the unique page content in `<main>`. |

Missing skip links, informational "no images/forms/iframes found" checks and all-passing checks do not deduct points.

Quick triage: fix `a11y-lang-missing`, `a11y-zoom-blocked`, missing alt on visible images, low contrast, small touch targets, missing focus indicators, unlabeled controls and unnamed buttons/links first (15 each), then positive tabindex (8), then minor semantics issues (3).

## Social sharing and Icons & PWA

These two scores use the same severity weights and appear in the same report format. They are not covered in detail in this reference because their issue IDs and fixes are self-explanatory in the report (`social-*` and `icons-*`). Common high-value items are Open Graph tags and a share image around 1200×630, a favicon, an iOS touch icon, and a valid web app manifest with 192×192, 512×512 and maskable icons. Findings blocked by the default third-party network policy are reported but are **not scored**, so rerun with `--allow-third-party` if you need to verify externally hosted icons or share images.
