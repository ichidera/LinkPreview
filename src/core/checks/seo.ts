import type { CheckItem, Issue } from '../../shared/types.js';
import type { AssetResult, AssetStore } from '../assets.js';
import { ASSET_LIMITS, DESCRIPTION_RECOMMENDED, MAX_LINK_CHECKS, TITLE_RECOMMENDED } from '../constants.js';
import { readRobotsMeta } from '../extract/directives.js';
import { linkLabel, normalizeText, type MetaIndex } from '../extract/meta.js';
import type { RawAnchor, RawPageData } from '../extract/raw-types.js';
import { comparableUrl, isHttpUrl, originOf, safeUrl, sameComparableUrl } from '../url.js';
import { evaluateRobots, parseRobotsTxt, type RobotsFile } from './robots-txt.js';

export interface CheckBundle {
  checks: CheckItem[];
  issues: Issue[];
}

export interface SeoContext {
  raw: RawPageData;
  meta: MetaIndex;
  finalUrl: string;
  store: AssetStore;
  scanId: string;
}

const GROUP = 'seo' as const;

function plural(count: number, one: string, many = `${one}s`): string {
  return count === 1 ? one : many;
}

const ACTION_LINK_PATTERN = /(logout|log-out|signout|sign-out|delete|remove|destroy|unsubscribe|checkout|cart|admin|wp-admin|action=|_method=)/i;

function visibleTextLength(html: string): number {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim().length;
}

function decodeXmlText(value: string): string {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .trim();
}

interface SitemapParse {
  valid: boolean;
  type: 'urlset' | 'sitemapindex' | null;
  count: number;
  includesTarget: boolean | null;
  note: string;
}

function parseSitemap(text: string, finalUrl: string): SitemapParse {
  const head = text.slice(0, 4000);
  const isIndex = /<sitemapindex[\s>]/i.test(head);
  const isUrlset = /<urlset[\s>]/i.test(head);
  if (!isIndex && !isUrlset) {
    return { valid: false, type: null, count: 0, includesTarget: null, note: 'Response is not a <urlset> or <sitemapindex> XML document' };
  }
  const locs = [...text.matchAll(/<loc>\s*([\s\S]*?)\s*<\/loc>/gi)]
    .slice(0, 20_000)
    .map((match) => decodeXmlText(match[1] ?? ''))
    .filter(Boolean);
  if (isIndex) {
    return {
      valid: true,
      type: 'sitemapindex',
      count: locs.length,
      includesTarget: null,
      note: `Sitemap index listing ${locs.length} child ${plural(locs.length, 'sitemap')}${locs.length > 0 ? ` (first: ${locs[0]})` : ''}`,
    };
  }
  const includesTarget = locs.some((loc) => sameComparableUrl(loc, finalUrl));
  return {
    valid: true,
    type: 'urlset',
    count: locs.length,
    includesTarget,
    note: `URL set with ${locs.length} ${plural(locs.length, 'URL')}`,
  };
}

interface FeedParse {
  valid: boolean;
  kind: string;
  items: number;
  note: string;
}

function classifyFeed(asset: AssetResult): FeedParse {
  const text = asset.text.replace(/^\uFEFF/, '').trim();
  if (!text) return { valid: false, kind: '', items: 0, note: 'empty response' };
  if (text.startsWith('{')) {
    try {
      const json = JSON.parse(text) as Record<string, unknown>;
      if (typeof json.version === 'string' && json.version.includes('jsonfeed.org') && Array.isArray(json.items)) {
        return { valid: true, kind: 'JSON Feed', items: json.items.length, note: `JSON Feed, ${json.items.length} ${plural(json.items.length, 'item')}` };
      }
      return { valid: false, kind: '', items: 0, note: 'JSON response is not a JSON Feed' };
    } catch {
      return { valid: false, kind: '', items: 0, note: 'invalid JSON' };
    }
  }
  const head = text.slice(0, 2500);
  if (/<rss[\s>]/i.test(head) && /<channel[\s>]/i.test(text)) {
    const items = (text.match(/<item[\s>]/gi) ?? []).length;
    return { valid: true, kind: 'RSS 2.0', items, note: `RSS 2.0, ${items} ${plural(items, 'item')}` };
  }
  if (/<rdf:RDF[\s>]/i.test(head)) {
    const items = (text.match(/<item[\s>]/gi) ?? []).length;
    return { valid: true, kind: 'RSS 1.0', items, note: `RSS 1.0, ${items} ${plural(items, 'item')}` };
  }
  if (/<feed[\s>]/i.test(head) && (/<entry[\s>]/i.test(text) || /xmlns[^=]*=["']http:\/\/www\.w3\.org\/2005\/Atom["']/i.test(head))) {
    const items = (text.match(/<entry[\s>]/gi) ?? []).length;
    return { valid: true, kind: 'Atom', items, note: `Atom, ${items} ${plural(items, 'entry', 'entries')}` };
  }
  if (/<html[\s>]|<!doctype html/i.test(head)) {
    return { valid: false, kind: '', items: 0, note: 'HTML page, not a feed' };
  }
  return { valid: false, kind: '', items: 0, note: 'not a recognized RSS, Atom or JSON feed' };
}

function collectTypes(node: unknown, types: Set<string>, flags: { context: boolean; objects: Record<string, unknown>[] }): void {
  if (Array.isArray(node)) {
    for (const item of node) collectTypes(item, types, flags);
    return;
  }
  if (!node || typeof node !== 'object') return;
  const obj = node as Record<string, unknown>;
  if ('@context' in obj) flags.context = true;
  const rawType = obj['@type'];
  const typeValues = Array.isArray(rawType) ? rawType : typeof rawType === 'string' ? [rawType] : [];
  let hasKnownType = false;
  for (const value of typeValues) {
    if (typeof value !== 'string') continue;
    const short = value.replace(/^https?:\/\/schema\.org\//i, '').trim();
    if (short) {
      types.add(short);
      hasKnownType = true;
    }
  }
  if (hasKnownType) flags.objects.push(obj);
  if (Array.isArray(obj['@graph'])) collectTypes(obj['@graph'], types, flags);
}

const RECOMMENDED_FIELDS: Record<string, string[]> = {
  Article: ['headline', 'author', 'datePublished'],
  NewsArticle: ['headline', 'author', 'datePublished'],
  BlogPosting: ['headline', 'author', 'datePublished'],
  Organization: ['name', 'url'],
  LocalBusiness: ['name', 'url'],
  WebSite: ['name', 'url'],
  WebPage: ['name', 'url'],
  Product: ['name', 'offers'],
  Event: ['name', 'startDate', 'location'],
  Recipe: ['name', 'image', 'recipeIngredient'],
  VideoObject: ['name', 'description', 'thumbnailUrl', 'uploadDate'],
  BreadcrumbList: ['itemListElement'],
  Person: ['name'],
};

function jsonLdRecommendedNotes(blocks: unknown[]): string[] {
  const notes: string[] = [];
  for (const block of blocks) {
    if (!block || typeof block !== 'object') continue;
    const queue: unknown[] = Array.isArray(block) ? block : [block];
    while (queue.length > 0 && notes.length < 8) {
      const node = queue.shift();
      if (!node || typeof node !== 'object') continue;
      const obj = node as Record<string, unknown>;
      if (Array.isArray(obj['@graph'])) queue.push(...obj['@graph']);
      const types = (Array.isArray(obj['@type']) ? obj['@type'] : [obj['@type']]).filter((value): value is string => typeof value === 'string');
      for (const type of types) {
        const short = type.replace(/^https?:\/\/schema\.org\//i, '');
        const recommended = RECOMMENDED_FIELDS[short];
        if (!recommended) continue;
        const missing = recommended.filter((field) => !(field in obj));
        if (missing.length > 0) notes.push(`${short}: missing recommended ${missing.join(', ')}`);
      }
    }
  }
  return notes;
}

/**
 * All SEO / discoverability checks, including same-origin fetches for robots.txt, sitemaps,
 * feeds, samples of internal links and a 404 probe. Every request obeys the scan's network policy.
 */
export async function collectSeoChecks(ctx: SeoContext): Promise<CheckBundle> {
  const { raw, meta, finalUrl, store } = ctx;
  const final = new URL(finalUrl);
  const finalOrigin = final.origin;
  const checks: CheckItem[] = [];
  const issues: Issue[] = [];

  const addCheck = (id: string, title: string, status: CheckItem['status'], summary: string, details?: string[]): void => {
    checks.push({
      id: `seo-${id}`,
      group: GROUP,
      title,
      status,
      summary,
      ...(details && details.length > 0 ? { details: details.map((line) => normalizeText(line, 400) ?? line) } : {}),
    });
  };
  const addIssue = (issue: Omit<Issue, 'category' | 'scored'>): void => {
    issues.push({ ...issue, category: 'seo', scored: true });
  };

  // ------------------------------------------------------------------ Title
  {
    const title = raw.title; // already whitespace-normalized
    const len = title.length;
    if (!title) {
      addCheck('title', 'Page title', 'fail', 'No non-empty <title> tag was found.');
      addIssue({
        id: 'seo-title-missing',
        severity: 'serious',
        title: 'Missing or empty page title',
        explanation: 'The <title> tag is the main headline browsers show in tabs and bookmarks and search engines use for result titles. Without one, each of those picks something on its own.',
        fix: 'Add a unique, descriptive <title> inside <head>:\n\n<title>Primary topic – Brand name</title>',
        evidence: raw.titleTagCount === 0 ? 'No <title> element in the document.' : '<title> element is empty.',
      });
    } else {
      const notes: string[] = [];
      if (raw.titleTagCount > 1) {
        addCheck('title-count', 'Title tags', 'warn', `${raw.titleTagCount} <title> elements found; browsers use the first one.`);
        addIssue({
          id: 'seo-title-multiple',
          severity: 'minor',
          title: 'Multiple <title> elements',
          explanation: 'A page should have exactly one <title>. Extra title elements are ignored by browsers and can be indexed inconsistently.',
          fix: 'Keep one <title> in <head> and remove the others (or move component-level titles to headings).',
          evidence: `${raw.titleTagCount} <title> elements in the DOM.`,
        });
        notes.push('multiple title tags');
      }
      if (len < TITLE_RECOMMENDED.min) {
        notes.push('shorter than recommended');
        addIssue({
          id: 'seo-title-short',
          severity: 'minor',
          title: 'Page title is very short',
          explanation: `The title is ${len} characters. Short titles give search engines and social apps little to work with and are often rewritten with extra site text.`,
          fix: `Expand the title to roughly ${TITLE_RECOMMENDED.min}–${TITLE_RECOMMENDED.max} characters, leading with the page's main topic:\n\n<title>Primary topic – Short descriptor – Brand</title>`,
          evidence: `“${title}” (${len} characters)`,
        });
      } else if (len > TITLE_RECOMMENDED.max) {
        notes.push('may be truncated');
        addIssue({
          id: 'seo-title-long',
          severity: 'minor',
          title: 'Page title may be truncated in search results',
          explanation: `The title is ${len} characters. Search engines and browser tabs cut off titles that run long, so the end (often the brand or key detail) may be hidden.`,
          fix: `Shorten the title to about ${TITLE_RECOMMENDED.min}–${TITLE_RECOMMENDED.max} characters and put the most important words first.`,
          evidence: `“${title}” (${len} characters)`,
        });
      }
      addCheck(
        'title',
        'Page title',
        notes.length > 0 ? 'warn' : 'pass',
        `“${title}” (${len} characters${notes.length > 0 ? `; ${notes.join(', ')}` : ''}).`,
        [`Recommended: about ${TITLE_RECOMMENDED.min}–${TITLE_RECOMMENDED.max} characters / ~600 pixels. Search engines may still rewrite titles.`],
      );
    }
  }

  // ------------------------------------------------------------ Description
  {
    const descHits = meta.nonEmptyMeta('description');
    const desc = descHits[0]?.content ?? '';
    if (!desc) {
      addCheck('description', 'Meta description', 'warn', 'No non-empty <meta name="description"> was found.');
      addIssue({
        id: 'seo-description-missing',
        severity: 'moderate',
        title: 'Missing meta description',
        explanation: 'Without a meta description, search engines and link previews generate their own snippet from page text, which may be irrelevant or awkward.',
        fix: 'Add a concise summary inside <head>:\n\n<meta name="description" content="One or two sentences describing what this page offers and why it is useful.">',
      });
    } else {
      const len = desc.length;
      const problems: string[] = [];
      if (descHits.length > 1) {
        problems.push('multiple description tags');
        addIssue({
          id: 'seo-description-multiple',
          severity: 'minor',
          title: 'Multiple meta descriptions',
          explanation: 'Only the first meta description is normally used. Duplicate tags send conflicting signals and are easy to avoid.',
          fix: 'Keep one <meta name="description"> in <head> and remove the duplicates.',
          evidence: `${descHits.length} non-empty <meta name="description"> tags.`,
        });
      }
      if (len < DESCRIPTION_RECOMMENDED.min || len > DESCRIPTION_RECOMMENDED.max) {
        const short = len < DESCRIPTION_RECOMMENDED.min;
        problems.push(short ? 'short' : 'long');
        addIssue({
          id: 'seo-description-length',
          severity: 'minor',
          title: short ? 'Meta description is short' : 'Meta description may be truncated',
          explanation: short
            ? `The description is ${len} characters. Short descriptions waste snippet space that could explain the page.`
            : `The description is ${len} characters. Search engines usually truncate snippets beyond roughly ${DESCRIPTION_RECOMMENDED.max} characters.`,
          fix: `Rewrite the description to about ${DESCRIPTION_RECOMMENDED.min}–${DESCRIPTION_RECOMMENDED.max} characters, with the key benefit first:\n\n<meta name="description" content="What the page offers and why it matters, in one or two clear sentences.">`,
          evidence: `“${desc}” (${len} characters)`,
        });
      }
      addCheck(
        'description',
        'Meta description',
        problems.length > 0 ? 'warn' : 'pass',
        `“${desc}” (${len} characters${problems.length > 0 ? `; ${problems.join(', ')}` : ''}).`,
        [`Recommended: about ${DESCRIPTION_RECOMMENDED.min}–${DESCRIPTION_RECOMMENDED.max} characters.`],
      );
    }
  }

  // --------------------------------------------------------------- Canonical
  {
    const canonicalLinks = meta.linksWithToken('canonical');
    if (canonicalLinks.length === 0) {
      addCheck('canonical', 'Canonical URL', 'info', 'No canonical link declared. This is optional, but helps when the same content is reachable at several URLs.');
    } else {
      const first = canonicalLinks[0]!;
      const canonicalHref = first.absHref;
      const details: string[] = [`First canonical: ${canonicalHref || '(empty href)'}`];
      let status: CheckItem['status'] = 'pass';
      let summary = '';
      if (canonicalLinks.length > 1) {
        status = 'warn';
        details.push(`All canonicals: ${canonicalLinks.map((link) => link.absHref || '(empty)').join(', ')}`);
        addIssue({
          id: 'seo-canonical-multiple',
          severity: 'moderate',
          title: 'Multiple canonical links',
          explanation: 'Several rel="canonical" links make it ambiguous which URL should be indexed. Search engines may ignore all of them when they conflict.',
          fix: 'Keep exactly one <link rel="canonical"> in <head>, pointing at the preferred absolute URL.',
          evidence: `${canonicalLinks.length} rel="canonical" links; first points to ${canonicalHref || '(empty)'}.`,
        });
      }
      if (!canonicalHref || !isHttpUrl(canonicalHref)) {
        addCheck('canonical', 'Canonical URL', 'fail', 'The canonical link has no usable http(s) URL.', details);
        addIssue({
          id: 'seo-canonical-invalid',
          severity: 'moderate',
          title: 'Canonical link is invalid',
          explanation: 'A canonical link without a valid URL cannot be followed, so the hint is ignored.',
          fix: `Point the canonical at this page's absolute URL:\n\n<link rel="canonical" href="${finalUrl}">`,
          evidence: `href="${first.hrefAttr}"`,
        });
      } else {
        const canonical = new URL(canonicalHref);
        if (canonical.hostname.toLowerCase() !== final.hostname.toLowerCase()) {
          status = 'fail';
          summary = `Canonical points to another domain: ${canonical.hostname}. Search engines may index that URL instead of this one.`;
          addIssue({
            id: 'seo-canonical-external',
            severity: 'moderate',
            title: 'Canonical URL points to another domain',
            explanation: 'A canonical link tells search engines which URL is the master copy. Pointing at a different domain tells them this page is a duplicate of that page, so this URL may be dropped from results.',
            fix: `Use a self-referencing canonical on this page unless you deliberately syndicate it:\n\n<link rel="canonical" href="${finalUrl}">`,
            evidence: `Canonical: ${canonical.href}\nScanned page: ${finalUrl}`,
          });
        } else if (canonical.origin !== finalOrigin) {
          status = 'info';
          summary = `Canonical points to a different origin (${canonical.origin}). Verify this scheme/port change is intentional.`;
        } else if (!sameComparableUrl(canonical.href, finalUrl)) {
          status = 'info';
          summary = 'Canonical points to a different URL on this origin (fine if intentional, e.g. stripping tracking parameters).';
        } else {
          summary = 'Canonical points to this page.';
        }
        if (!/^[a-z][a-z0-9+.-]*:/i.test(first.hrefAttr)) {
          details.push('The href is relative; browsers resolve it, but absolute canonical URLs are less ambiguous for crawlers.');
          if (status === 'info' && canonical.hostname.toLowerCase() === final.hostname.toLowerCase()) status = 'info';
        }
        if (status === 'pass') details.push('Canonical matches the scanned URL.');
        addCheck('canonical', 'Canonical URL', status, summary, details);
      }
    }
  }

  // -------------------------------------------------------------- Robots meta
  {
    const robots = readRobotsMeta(meta);
    const details: string[] = [];
    if (robots.raw !== null) details.push(`robots: ${robots.raw}`);
    if (robots.googlebotRaw !== null) details.push(`googlebot: ${robots.googlebotRaw}`);
    const blockedIndex = robots.noindex || robots.googlebotNoindex;
    if (robots.raw === null && robots.googlebotRaw === null) {
      addCheck('robots-meta', 'Robots meta tag', 'pass', 'No robots meta tag; indexing and following links are allowed by default.');
    } else if (blockedIndex) {
      addCheck('robots-meta', 'Robots meta tag', 'fail', `This page asks search engines not to index it (${robots.raw ?? robots.googlebotRaw}).`, details);
      addIssue({
        id: 'seo-noindex',
        severity: 'serious',
        title: 'Page is marked noindex',
        explanation: 'A robots meta directive tells search engines to keep this page out of search results. That is right for staging or private pages, but it removes pages meant to be found.',
        fix: 'If this page should appear in search, replace the blocking directive:\n\n<meta name="robots" content="index, follow">\n\nIf it is intentionally private, keep noindex — and protect it with real access control, since noindex is not privacy.',
        evidence: details.join('; '),
      });
    } else if (robots.nofollow) {
      addCheck('robots-meta', 'Robots meta tag', 'warn', 'Indexing is allowed, but links on this page are marked nofollow.', details);
      addIssue({
        id: 'seo-nofollow',
        severity: 'minor',
        title: 'Links are marked nofollow',
        explanation: 'nofollow asks search engines not to follow or endorse links on this page. That is fine for untrusted user content, but it stops internal link equity from flowing.',
        fix: 'Remove nofollow if you want crawlers to follow links:\n\n<meta name="robots" content="index, follow">',
        evidence: details.join('; '),
      });
    } else {
      addCheck('robots-meta', 'Robots meta tag', robots.noarchive || robots.nosnippet ? 'info' : 'pass', 'Indexing is allowed; no noindex or nofollow directives are set.', details);
    }
  }

  // -------------------------------------------------------------- robots.txt
  const robotsUrl = new URL('/robots.txt', finalUrl).href;
  let robotsFile: RobotsFile | null = null;
  let declaredSitemaps: string[] = [];
  {
    const asset = await store.get(robotsUrl, 'robots.txt', { maxBytes: ASSET_LIMITS.robots });
    if (asset.ok) {
      const looksHtml = /^\s*(<!doctype html|<html|<head|<body)/i.test(asset.text.slice(0, 400)) || asset.contentTypeHeader.includes('text/html');
      if (looksHtml) {
        addCheck('robots-txt', 'robots.txt', 'warn', 'robots.txt returned an HTML page instead of plain-text rules; treated as invalid.', [`URL: ${robotsUrl}`, `Content-Type: ${asset.contentTypeHeader || 'unknown'}`, `HTTP ${asset.status}`]);
        addIssue({
          id: 'seo-robots-txt-invalid',
          severity: 'minor',
          title: 'robots.txt is not plain text',
          explanation: 'The /robots.txt URL returned an HTML page, usually a single-page-app fallback or soft 404. Crawlers treat it as having no valid rules, or as errors, instead of the rules you intended.',
          fix: 'Serve a real plain-text robots.txt (Content-Type: text/plain), or return HTTP 404 when the site has none. Do not rewrite /robots.txt to index.html.',
          evidence: `${robotsUrl} returned ${asset.contentTypeHeader || 'an unknown content type'} (${asset.byteLength} bytes).`,
        });
      } else {
        robotsFile = parseRobotsTxt(asset.text);
        declaredSitemaps = robotsFile.sitemaps;
        const path = `${final.pathname}${final.search}` || '/';
        const star = evaluateRobots(robotsFile, '*', path);
        const google = evaluateRobots(robotsFile, 'googlebot', path);
        const ruleCount = robotsFile.groups.reduce((sum, group) => sum + group.rules.length, 0);
        const details = [
          `${robotsFile.groups.length} user-agent ${plural(robotsFile.groups.length, 'group')}, ${ruleCount} ${plural(ruleCount, 'rule')}.`,
          star.matchedRule ? `For *: ${star.allowed ? 'allowed' : 'disallowed'} by "${star.matchedRule}".` : 'For *: no matching rule (allowed).',
          google.matchedRule ? `For Googlebot: ${google.allowed ? 'allowed' : 'disallowed'} by "${google.matchedRule}".` : 'For Googlebot: no matching rule (allowed).',
        ];
        const delays = robotsFile.groups.map((group) => group.crawlDelay).filter((value): value is string => Boolean(value));
        if (delays.length > 0) details.push(`Crawl-delay: ${[...new Set(delays)].join(', ')} (most crawlers ignore it).`);
        if (declaredSitemaps.length > 0) details.push(`Sitemap directives: ${declaredSitemaps.join(', ')}`);

        if (!star.allowed || !google.allowed) {
          const who = !star.allowed && !google.allowed ? '* and Googlebot' : !star.allowed ? '*' : 'Googlebot';
          const rule = !star.allowed ? (star.matchedRule ?? '') : (google.matchedRule ?? '');
          addCheck('robots-txt', 'robots.txt', 'fail', `robots.txt disallows ${path} for ${who} (matched "${rule}").`, details);
          addIssue({
            id: 'seo-robots-blocked',
            severity: 'serious',
            title: 'robots.txt blocks this page',
            explanation: 'robots.txt tells crawlers they may not fetch this path. A blocked page cannot be crawled or indexed from its own content, even if other pages link to it.',
            fix: 'Remove or narrow the blocking Disallow rule in robots.txt so this path is allowed:\n\nUser-agent: *\nAllow: /\n\nKeep private areas disallowed, and list your sitemap:\nSitemap: ' + new URL('/sitemap.xml', finalUrl).href,
            evidence: `${robotsUrl}\nDisallow pattern: ${rule}\nPath tested: ${path}`,
          });
        } else {
          addCheck('robots-txt', 'robots.txt', 'pass', `robots.txt fetched (${asset.byteLength} bytes); this path is allowed for * and Googlebot.`, details);
        }
      }
    } else if (asset.blocked) {
      addCheck('robots-txt', 'robots.txt', 'info', 'robots.txt fetch was blocked by the network policy.');
    } else if (asset.status === 404 || asset.status === 410) {
      addCheck('robots-txt', 'robots.txt', 'pass', 'No robots.txt (HTTP 404). Nothing is disallowed, which is valid; add one to declare sitemaps and crawl rules.');
    } else if (asset.status === 0) {
      addCheck('robots-txt', 'robots.txt', 'warn', `robots.txt could not be fetched (${asset.error ?? 'request failed'}).`);
    } else {
      addCheck('robots-txt', 'robots.txt', 'warn', `robots.txt returned HTTP ${asset.status}.`, [`URL: ${robotsUrl}`]);
      addIssue({
        id: 'seo-robots-txt-unavailable',
        severity: 'minor',
        title: 'robots.txt could not be fetched',
        explanation: `The /robots.txt URL returned HTTP ${asset.status}. Crawlers treat server errors differently from a clean "no robots.txt" 404, and may delay crawling.`,
        fix: 'Serve a 200 text/plain robots.txt, or return 404 if the site has none. Avoid 5xx or auth errors for /robots.txt.',
        evidence: `${robotsUrl} → HTTP ${asset.status}`,
      });
    }
  }

  // ---------------------------------------------------------------- Sitemap
  {
    const candidates: { url: string; discovered: boolean }[] = [];
    const seen = new Set<string>();
    const addCandidate = (url: string, discovered: boolean): void => {
      if (!isHttpUrl(url) || seen.has(url)) return;
      seen.add(url);
      candidates.push({ url, discovered });
    };
    for (const declared of declaredSitemaps.slice(0, 5)) {
      try {
        addCandidate(new URL(declared, robotsUrl).href, true);
      } catch {
        // ignore malformed directive
      }
    }
    addCandidate(new URL('/sitemap.xml', finalUrl).href, false);

    const failures: string[] = [];
    let found: { url: string; discovered: boolean; parse: SitemapParse } | null = null;
    let sawInvalidDocument = false;

    for (const candidate of candidates.slice(0, 6)) {
      const asset = await store.get(candidate.url, 'sitemap', { maxBytes: ASSET_LIMITS.sitemap, timeoutMs: 7000 });
      if (asset.blocked) {
        failures.push(`${candidate.url}: blocked by network policy (third-party origin)`);
        continue;
      }
      if (!asset.ok) {
        failures.push(`${candidate.url}: ${asset.status >= 400 ? `HTTP ${asset.status}` : asset.error ?? asset.error ?? 'request failed'}`);
        continue;
      }
      const parsed = parseSitemap(asset.text, finalUrl);
      if (!parsed.valid) {
        sawInvalidDocument = true;
        failures.push(`${candidate.url}: ${parsed.note} (${asset.contentTypeHeader || 'unknown content type'})`);
        continue;
      }
      found = { url: candidate.url, discovered: candidate.discovered, parse: parsed };
      break;
    }

    if (found) {
      const { parse } = found;
      const details = [`${found.discovered ? 'Declared in robots.txt' : 'Found at the default location'}: ${found.url}`, parse.note];
      if (parse.type === 'urlset') {
        details.push(parse.includesTarget ? 'This page is listed in the sitemap.' : 'This page is NOT listed in the sampled sitemap URL set (it may be new, dynamic, or represented by another canonical URL).');
      } else {
        details.push('Child sitemaps are not downloaded; open them to confirm this URL is listed.');
      }
      details.push(...failures.map((failure) => `Not used — ${failure}`));
      addCheck(
        'sitemap',
        'XML sitemap',
        parse.type === 'urlset' && parse.includesTarget === false ? 'info' : 'pass',
        parse.type === 'sitemapindex'
          ? `XML sitemap found (${found.url}): index listing ${parse.count} child ${plural(parse.count, 'sitemap')}.`
          : `XML sitemap found (${found.url}): ${parse.count} ${plural(parse.count, 'URL')}; includes this page: ${parse.includesTarget ? 'yes' : 'no'}.`,
        details,
      );
    } else if (sawInvalidDocument) {
      addCheck('sitemap', 'XML sitemap', 'fail', 'No valid XML sitemap was found; /sitemap.xml did not return a <urlset> or <sitemapindex>.', failures);
      addIssue({
        id: 'seo-sitemap-invalid',
        severity: 'moderate',
        title: 'Sitemap is not valid XML',
        explanation: 'A sitemap URL returned a page that is not a <urlset> or <sitemapindex>. Search engines ignore it, so your list of important URLs is not being read.',
        fix: `Serve a valid XML sitemap at ${new URL('/sitemap.xml', finalUrl).href}:\n\n<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>${finalUrl}</loc></url>\n</urlset>\n\nThen reference it in robots.txt with a Sitemap: line.`,
        evidence: failures.slice(0, 3).join('\n'),
      });
    } else {
      addCheck('sitemap', 'XML sitemap', 'warn', 'No XML sitemap found at declared URLs or /sitemap.xml.', failures);
      addIssue({
        id: 'seo-sitemap-missing',
        severity: 'minor',
        title: 'No XML sitemap found',
        explanation: 'Search engines can still discover pages by following links, but a sitemap helps them find new or isolated URLs faster and is especially useful for larger sites.',
        fix: `Publish ${new URL('/sitemap.xml', finalUrl).href} as XML and declare it in robots.txt:\n\nSitemap: ${new URL('/sitemap.xml', finalUrl).href}\n\nFor small sites a sitemap is optional; keep it if you add pages often.`,
        evidence: failures.slice(0, 3).join('\n') || 'No sitemap candidate responded.',
      });
    }
  }

  // --------------------------------------------------------------- Hreflang
  {
    const altLinks = raw.links.filter((link) => {
      const tokens = link.rel.split(/\s+/);
      return tokens.includes('alternate') && link.hreflang !== null;
    });
    if (altLinks.length === 0) {
      addCheck('hreflang', 'Hreflang', 'info', 'No hreflang annotations found. They are only needed for multilingual or multi-regional sites.');
    } else {
      const seenCodes = new Map<string, number>();
      const invalid: string[] = [];
      const entries: { code: string; href: string; self: boolean }[] = [];
      const validCode = /^(x-default|[a-z]{2,3}(-[a-z0-9]{2,8})*)$/i;
      for (const link of altLinks) {
        const code = (link.hreflang ?? '').trim();
        const href = link.absHref;
        const codeOk = validCode.test(code);
        const hrefOk = Boolean(href) && isHttpUrl(href);
        if (!codeOk || !hrefOk) {
          invalid.push(`${code || '(empty code)'} → ${href || '(invalid URL)'}`);
          continue;
        }
        const lower = code.toLowerCase();
        seenCodes.set(lower, (seenCodes.get(lower) ?? 0) + 1);
        entries.push({ code: lower, href, self: sameComparableUrl(href, finalUrl) });
      }
      const duplicates = [...seenCodes.entries()].filter(([, count]) => count > 1).map(([code]) => code);
      const hasXDefault = entries.some((entry) => entry.code === 'x-default') || invalid.some((line) => line.startsWith('x-default'));
      const hasSelf = entries.some((entry) => entry.self);
      const details = entries.slice(0, 20).map((entry) => `${entry.code} → ${entry.href}${entry.self ? ' (self)' : ''}`);
      if (invalid.length > 0) details.push(`Invalid: ${invalid.join('; ')}`);
      let ok = true;

      if (invalid.length > 0) {
        ok = false;
        addIssue({
          id: 'seo-hreflang-invalid',
          severity: 'minor',
          title: 'Invalid hreflang annotation',
          explanation: 'Search engines ignore hreflang entries with an unknown language/region code or a missing URL. That means the alternate version may not be linked correctly.',
          fix: 'Use ISO 639-1 language codes with optional ISO 3166-1 region codes (for example en, en-GB, pt-BR, zh-Hans) or x-default, and give every entry an absolute URL:\n\n<link rel="alternate" hreflang="en" href="https://example.com/page">\n<link rel="alternate" hreflang="x-default" href="https://example.com/page">',
          evidence: invalid.join('; '),
        });
      }
      if (duplicates.length > 0) {
        ok = false;
        addIssue({
          id: 'seo-hreflang-duplicate',
          severity: 'moderate',
          title: 'Duplicate hreflang codes',
          explanation: 'The same language/region code appears more than once. Conflicting entries for one hreflang value are ignored by search engines.',
          fix: 'Keep one link per hreflang value and deduplicate generated tags in your templates.',
          evidence: `Duplicated: ${duplicates.join(', ')}`,
        });
      }
      if (!hasXDefault) {
        ok = false;
        addIssue({
          id: 'seo-hreflang-xdefault',
          severity: 'minor',
          title: 'No x-default hreflang',
          explanation: 'x-default tells search engines which page to show when no language/region matches the visitor. Without it, that choice is left to guesswork.',
          fix: `Add an x-default entry pointing at your global or default version:\n\n<link rel="alternate" hreflang="x-default" href="${finalUrl}">`,
          evidence: `${entries.length} valid hreflang entries; no x-default.`,
        });
      }
      if (!hasSelf && entries.length > 0) {
        ok = false;
        addIssue({
          id: 'seo-hreflang-self',
          severity: 'minor',
          title: 'Hreflang set does not reference this page',
          explanation: 'Each page in a hreflang cluster should include a link back to itself. Missing self-references can make search engines ignore the entire set.',
          fix: `Add a self-referencing entry for this page (and keep the matching entries on every alternate page):\n\n<link rel="alternate" hreflang="en" href="${finalUrl}">`,
          evidence: `None of the ${entries.length} valid hreflang URLs equals ${finalUrl}.`,
        });
      }
      addCheck(
        'hreflang',
        'Hreflang',
        ok ? 'pass' : 'warn',
        `${entries.length} hreflang ${plural(entries.length, 'link')}${invalid.length ? `, ${invalid.length} invalid` : ''}: ${entries.map((entry) => entry.code).join(', ') || '(none valid)'}${hasXDefault ? '; x-default present' : '; no x-default'}${hasSelf ? '; self-reference present' : ''}.`,
        details,
      );
    }
  }

  // ---------------------------------------------------------------- Headings
  {
    const headings = raw.headings;
    const h1s = headings.filter((heading) => heading.level === 1);
    const skipped: string[] = [];
    const empty: string[] = [];
    let prev = 0;
    for (const heading of headings) {
      if (!heading.text) empty.push(`empty h${heading.level}`);
      if (prev > 0 && heading.level > prev + 1) skipped.push(`h${prev} → h${heading.level}${heading.text ? ` at “${heading.text.slice(0, 40)}”` : ''}`);
      prev = heading.level;
    }
    const details = headings.slice(0, 16).map((heading) => `h${heading.level}: ${heading.text || '(empty)'}`);
    if (raw.headingTotal > headings.length) details.push(`…and ${raw.headingTotal - headings.length} more headings (not listed).`);

    let status: CheckItem['status'] = 'pass';
    if (h1s.length === 0) {
      status = headings.length === 0 ? 'fail' : 'warn';
      addIssue({
        id: 'seo-h1-missing',
        severity: 'moderate',
        title: 'No H1 heading found',
        explanation: 'An H1 gives the page a clear main heading for readers, screen readers and search engines. Without one, the page outline starts in the middle.',
        fix: 'Add one descriptive <h1> near the top of the main content (matching the visible page headline):\n\n<h1>What this page is about</h1>',
        evidence: headings.length === 0 ? 'No heading elements at all.' : `${headings.length} headings found, none are <h1>.`,
      });
    }
    if (h1s.length > 1) {
      if (status === 'pass') status = 'warn';
      addIssue({
        id: 'seo-h1-multiple',
        severity: 'minor',
        title: 'Multiple H1 headings',
        explanation: `Found ${h1s.length} H1 headings. HTML allows this, but a single page-level H1 gives a clearer outline; other sections should use H2/H3.`,
        fix: 'Keep one <h1> for the page title and change additional H1s to <h2> (or lower) according to their place in the outline.',
        evidence: h1s.slice(0, 5).map((heading) => `“${heading.text.slice(0, 70)}”`).join(', '),
      });
    }
    if (skipped.length > 0 || empty.length > 0) {
      if (status === 'pass') status = 'warn';
      const parts: string[] = [];
      if (skipped.length > 0) parts.push(`${skipped.length} skipped heading ${plural(skipped.length, 'level')} (${skipped.slice(0, 3).join('; ')})`);
      if (empty.length > 0) parts.push(`${empty.length} empty ${plural(empty.length, 'heading')}`);
      addIssue({
        id: 'seo-heading-structure',
        severity: 'minor',
        title: 'Heading structure has gaps',
        explanation: `Heading levels should nest in order (H1 → H2 → H3) and contain text. ${parts.join('; ')}. Skipped levels make the outline harder to follow with assistive technology.`,
        fix: 'Choose heading levels by structure, not by font size. Step down one level at a time (for example change a jump from H2 to H4 into H3), and remove empty headings. Use CSS for visual size.',
        evidence: [...skipped, ...empty].slice(0, 5).join('; '),
      });
    }
    const issueCount = issues.filter((issue) => ['seo-h1-missing', 'seo-h1-multiple', 'seo-heading-structure'].includes(issue.id)).length;
    addCheck(
      'headings',
      'Headings',
      status,
      `${raw.headingTotal} ${plural(raw.headingTotal, 'heading')}; H1 × ${h1s.length}${skipped.length ? `; skipped levels: ${skipped.length}` : ''}${empty.length ? `; empty: ${empty.length}` : ''}${issueCount === 0 ? '; outline looks sequential' : ''}.`,
      details,
    );
  }

  // ---------------------------------------------------------- Internal links
  {
    let internal = 0;
    let external = 0;
    let hashOnly = 0;
    let contact = 0;
    let javascript = 0;
    let invalid = 0;
    let blankWithoutRel = 0;
    const internalMap = new Map<string, RawAnchor>();
    const externalHosts = new Set<string>();
    for (const anchor of raw.anchors) {
      if (!anchor.hasHref) continue;
      if (anchor.hrefAttr.trim().startsWith('#')) {
        hashOnly += 1;
        continue;
      }
      const url = safeUrl(anchor.href);
      if (!url) {
        invalid += 1;
        continue;
      }
      if (url.protocol === 'http:' || url.protocol === 'https:') {
        if (url.origin === finalOrigin) {
          internal += 1;
          const key = `${url.href.split('#')[0]}`;
          if (!internalMap.has(key)) internalMap.set(key, anchor);
        } else {
          external += 1;
          externalHosts.add(url.host);
          if (anchor.target === '_blank' && !/\b(noopener|noreferrer)\b/.test(anchor.rel)) blankWithoutRel += 1;
        }
      } else if (url.protocol === 'mailto:' || url.protocol === 'tel:') {
        contact += 1;
      } else if (url.protocol === 'javascript:') {
        javascript += 1;
      } else {
        invalid += 1;
      }
    }

    const eligible: { url: string; anchor: RawAnchor }[] = [];
    for (const [url, anchor] of internalMap) {
      if (anchor.download) continue;
      if (ACTION_LINK_PATTERN.test(url)) continue;
      if (comparableUrl(url) === comparableUrl(finalUrl)) continue;
      eligible.push({ url, anchor });
    }
    const sample = eligible.slice(0, MAX_LINK_CHECKS);
    const results = await Promise.all(
      sample.map(async (item) => {
        const asset = await store.get(item.url, 'link-check', { maxBytes: ASSET_LIMITS.document, timeoutMs: 6000 });
        return { ...item, asset };
      }),
    );
    const broken = results.filter((result) => !result.asset.ok && !result.asset.blocked);
    const blockedRedirect = results.filter((result) => result.asset.blocked);

    const details: string[] = [];
    for (const result of results) {
      if (result.asset.ok) details.push(`OK ${result.asset.status} — ${result.url}`);
      else if (result.asset.blocked) details.push(`Skipped (redirected off-origin and blocked) — ${result.url}`);
      else details.push(`Broken — ${result.url} (${result.asset.status >= 400 ? `HTTP ${result.asset.status}` : result.asset.error ?? 'request failed'})`);
    }
    if (externalHosts.size > 0) details.push(`External hosts (not fetched): ${[...externalHosts].slice(0, 6).join(', ')}${externalHosts.size > 6 ? ', …' : ''}`);
    if (blankWithoutRel > 0) details.push(`${blankWithoutRel} external ${plural(blankWithoutRel, 'link')} use target="_blank" without rel="noopener noreferrer".`);
    details.push(`${internal} internal link${internal === 1 ? '' : 's'} (${internalMap.size} unique), ${external} external, ${hashOnly} in-page #, ${contact} mailto/tel, ${javascript} javascript:${invalid > 0 ? `, ${invalid} invalid` : ''}.`);
    if (eligible.length > sample.length) details.push(`Checked a sample of ${sample.length} of ${eligible.length} eligible internal links; action/logout links and downloads are skipped on purpose.`);

    if (internal + external + contact + hashOnly + javascript + invalid === 0) {
      addCheck('internal-links', 'Internal links', 'info', 'No links were found on this page.');
    } else if (broken.length > 0) {
      addCheck('internal-links', 'Internal links', 'fail', `${broken.length} of ${sample.length} sampled internal ${plural(sample.length, 'link')} failed (${broken.map((item) => item.url).slice(0, 2).join(', ')}); ${internal} internal and ${external} external links in total.`, details);
      addIssue({
        id: 'seo-broken-internal-links',
        severity: 'moderate',
        title: `Broken internal ${plural(broken.length, 'link')}`,
        explanation: `${broken.length} of ${sample.length} sampled internal links returned an error or could not be loaded. Broken links strand visitors and waste crawl attention; they often appear after pages move or get deleted.`,
        fix: 'Update each broken href to a live URL, or restore a redirect from the old path. In templates, check navigation and footer links as well as in-content links:\n\n<a href="/working-path">Descriptive link text</a>',
        evidence: broken.slice(0, 5).map((item) => `${item.url} → ${item.asset.status >= 400 ? `HTTP ${item.asset.status}` : item.asset.error ?? 'failed'}`).join('\n'),
      });
    } else {
      addCheck(
        'internal-links',
        'Internal links',
        'pass',
        `${internal} internal and ${external} external ${plural(internal + external, 'link')}${sample.length > 0 ? `; ${sample.length} sampled internal ${plural(sample.length, 'link')} ${sample.length === 1 ? 'was' : 'were'} reachable` : ''}.`,
        details,
      );
    }
    void blockedRedirect;
  }

  // ------------------------------------------------------------------- Feeds
  {
    const feedTypes = new Set(['application/rss+xml', 'application/atom+xml', 'application/rdf+xml', 'application/feed+json', 'application/json']);
    const discovered = raw.links
      .filter((link) => link.rel.split(/\s+/).includes('alternate') && link.type !== null && feedTypes.has(link.type.split(';')[0]?.trim() ?? '') && Boolean(link.absHref))
      .slice(0, 4)
      .map((link) => ({ url: link.absHref, source: 'discovered' as const, label: linkLabel(link) }));
    const candidates: { url: string; source: 'discovered' | 'probe'; label: string }[] = [...discovered];
    const seen = new Set(candidates.map((item) => item.url));
    for (const probePath of ['/feed', '/rss.xml', '/atom.xml', '/feed.xml']) {
      const url = new URL(probePath, finalUrl).href;
      if (seen.has(url)) continue;
      seen.add(url);
      candidates.push({ url, source: 'probe', label: `probe ${probePath}` });
    }
    const results = await Promise.all(
      candidates.slice(0, 8).map(async (candidate) => {
        const asset = await store.get(candidate.url, 'feed', { maxBytes: ASSET_LIMITS.feed, timeoutMs: 6000 });
        return { ...candidate, asset };
      }),
    );
    const found: { url: string; source: string; note: string; label: string }[] = [];
    const brokenDiscovered: { url: string; note: string; label: string }[] = [];
    const blockedDiscovered: string[] = [];
    const probeNotes: string[] = [];
    const details: string[] = [];

    for (const result of results) {
      if (result.asset.blocked) {
        if (result.source === 'discovered') blockedDiscovered.push(result.url);
        continue;
      }
      if (!result.asset.ok) {
        const note = result.asset.status >= 400 ? `HTTP ${result.asset.status}` : result.asset.error ?? 'request failed';
        if (result.source === 'discovered') {
          brokenDiscovered.push({ url: result.url, note, label: result.label });
          details.push(`Advertised feed failed — ${result.url} (${note})`);
        } else if (result.asset.status !== 404 && result.asset.status !== 410) {
          probeNotes.push(`${result.url}: ${note}`);
        }
        continue;
      }
      const parsed = classifyFeed(result.asset);
      if (parsed.valid) {
        found.push({ url: result.asset.finalUrl, source: result.source, note: parsed.note, label: result.label });
        details.push(`Found — ${result.asset.finalUrl} (${parsed.note}; ${result.source === 'discovered' ? `discovered via ${result.label}` : result.label})`);
      } else if (result.source === 'discovered') {
        brokenDiscovered.push({ url: result.url, note: parsed.note, label: result.label });
        details.push(`Advertised feed invalid — ${result.url} (${parsed.note})`);
      }
    }
    if (probeNotes.length > 0) details.push(...probeNotes.map((note) => `Probe error — ${note}`));
    if (blockedDiscovered.length > 0) details.push(`Advertised feed on another origin was blocked and not fetched: ${blockedDiscovered.join(', ')}`);

    let feedStatus: CheckItem['status'] = 'info';
    let feedSummary = 'No RSS, Atom or JSON feed found via autodiscovery or common paths (/feed, /rss.xml, /atom.xml, /feed.xml).';
    if (brokenDiscovered.length > 0) {
      addIssue({
        id: 'seo-feed-broken',
        severity: 'minor',
        title: 'Advertised feed is not working',
        explanation: 'A <link rel="alternate"> in the page advertises a feed, but the URL did not return a valid RSS, Atom or JSON feed. Feed readers and auto-discovery will fail.',
        fix: 'Either fix the feed endpoint so it returns valid XML/JSON with a 200 status, or remove the broken <link rel="alternate" type="application/rss+xml" href="..."> tag from <head>.',
        evidence: brokenDiscovered.map((item) => `${item.url} → ${item.note}`).join('\n'),
      });
      feedStatus = found.length > 0 ? 'warn' : 'fail';
      feedSummary = found.length > 0
        ? `${found.length} working ${plural(found.length, 'feed')} found, but ${brokenDiscovered.length} advertised ${plural(brokenDiscovered.length, 'feed')} failed (${brokenDiscovered[0]!.url}).`
        : `Advertised feed failed: ${brokenDiscovered[0]!.url} (${brokenDiscovered[0]!.note}).`;
    } else if (found.length > 0) {
      feedStatus = 'pass';
      feedSummary = `Found ${found.length} working ${plural(found.length, 'feed')}: ${found.map((item) => `${item.url} (${item.note})`).join('; ')}.`;
    } else if (blockedDiscovered.length > 0) {
      feedStatus = 'info';
      feedSummary = 'Advertised feed is on another origin and was blocked by the network policy; allow third-party requests for this scan to verify it.';
    }
    addCheck('feeds', 'Feeds', feedStatus, feedSummary, details);
  }

  // ------------------------------------------------------------------ 404
  {
    const probeUrl = new URL(`/__linkpreview_404_probe_${ctx.scanId.slice(0, 12)}`, finalUrl).href;
    const asset = await store.get(probeUrl, '404-probe', { maxBytes: ASSET_LIMITS.document, timeoutMs: 7000 });
    if (asset.blocked) {
      addCheck('404-page', '404 handling', 'info', 'The missing-page probe was blocked by the network policy.');
    } else if (asset.status === 0) {
      addCheck('404-page', '404 handling', 'info', `The missing-page probe could not be completed (${asset.error ?? 'request failed'}).`);
    } else if (asset.status === 404 || asset.status === 410) {
      const body = asset.text;
      const title = normalizeText(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(body)?.[1] ?? '', 120);
      const textLen = visibleTextLength(body);
      if (textLen >= 20) {
        addCheck('404-page', '404 handling', 'pass', `Missing URLs return HTTP ${asset.status}${title ? ` with a custom page (“${title}”)` : ''}.`, [`Probe: ${probeUrl}`, `Body: ${asset.byteLength} bytes, about ${textLen} visible characters.`]);
      } else {
        addCheck('404-page', '404 handling', 'warn', `Missing URLs return HTTP ${asset.status}, but the page has almost no content.`, [`Probe: ${probeUrl}`, `Body: ${asset.byteLength} bytes.`]);
        addIssue({
          id: 'seo-404-empty',
          severity: 'minor',
          title: '404 page has no helpful content',
          explanation: 'The server returns the right 404 status for unknown URLs, but the body is empty or tiny. A useful 404 page explains what happened and offers links back into the site.',
          fix: 'Return a custom 404 page with HTTP status 404 that includes a short message, a link home and links to popular sections:\n\n<h1>Page not found</h1>\n<p>The page may have moved or no longer exists.</p>\n<a href="/">Go to the homepage</a>',
          evidence: `${probeUrl} → HTTP ${asset.status}, ${asset.byteLength} bytes.`,
        });
      }
    } else if (asset.ok) {
      if (comparableUrl(asset.finalUrl) !== comparableUrl(probeUrl)) {
        addCheck('404-page', '404 handling', 'warn', `Unknown URLs redirect (${asset.status} → ${asset.finalUrl}) instead of returning 404.`, [`Probe: ${probeUrl}`, `Ended at: ${asset.finalUrl} (HTTP ${asset.status})`]);
        addIssue({
          id: 'seo-404-redirect',
          severity: 'minor',
          title: 'Missing pages redirect instead of returning 404',
          explanation: 'Unknown URLs are sent to another page with a success status. Search engines can treat this as a soft 404, and visitors may not realise the page they wanted is gone.',
          fix: 'Return HTTP 404 for unknown paths (while still rendering a helpful page). Do not redirect every miss to the homepage.',
          evidence: `${probeUrl} → HTTP ${asset.status} at ${asset.finalUrl}`,
        });
      } else {
        const title = normalizeText(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(asset.text)?.[1] ?? '', 120);
        addCheck('404-page', '404 handling', 'fail', `Soft 404: unknown URLs return HTTP 200${title ? ` (“${title}”)` : ''} instead of 404.`, [`Probe: ${probeUrl}`, `HTTP ${asset.status}, ${asset.byteLength} bytes.`]);
        addIssue({
          id: 'seo-404-soft',
          severity: 'moderate',
          title: 'Soft 404: missing pages return HTTP 200',
          explanation: 'The random missing URL returned a success status, often the app shell or homepage. Search engines may index these as real pages or waste time on infinite URL variants.',
          fix: 'Return HTTP 404 for unknown paths. For single-page apps, configure the server to send 404 for unmatched routes (or pre-render routes) while still rendering your not-found view:\n\n// Express example\napp.use((req, res) => res.status(404).sendFile("not-found.html"));',
          evidence: `${probeUrl} → HTTP ${asset.status}, ${asset.byteLength} bytes${title ? `, title “${title}”` : ''}.`,
        });
      }
    } else if (asset.status >= 500) {
      addCheck('404-page', '404 handling', 'fail', `Unknown URLs return HTTP ${asset.status} instead of 404.`, [`Probe: ${probeUrl}`]);
      addIssue({
        id: 'seo-404-server-error',
        severity: 'moderate',
        title: 'Missing pages return a server error',
        explanation: `A missing URL responded with HTTP ${asset.status}. Crawlers treat 5xx as temporary server trouble and may retry, while visitors see a broken error page.`,
        fix: 'Handle unmatched routes explicitly and return HTTP 404 with a helpful page. Fix the error path that crashes on unknown URLs.',
        evidence: `${probeUrl} → HTTP ${asset.status}`,
      });
    } else {
      addCheck('404-page', '404 handling', 'info', `Missing URLs returned HTTP ${asset.status}, so normal 404 handling could not be judged.`, [`Probe: ${probeUrl}`]);
    }
  }

  // ---------------------------------------------------------------- JSON-LD
  {
    if (raw.jsonLd.length === 0) {
      addCheck('json-ld', 'Structured data (JSON-LD)', 'info', 'No JSON-LD blocks found. Structured data is optional, but helps search engines understand entities (articles, products, organisations).');
    } else {
      const types = new Set<string>();
      const flags = { context: false, objects: [] as Record<string, unknown>[] };
      const validBlocks: unknown[] = [];
      const invalid: string[] = [];
      let truncatedCount = 0;
      raw.jsonLd.forEach((block, index) => {
        if (block.truncated) truncatedCount += 1;
        try {
          const parsed: unknown = JSON.parse(block.text);
          validBlocks.push(parsed);
          collectTypes(parsed, types, flags);
        } catch (error) {
          invalid.push(`Block ${index + 1}: ${normalizeText((error as Error).message, 140)}`);
        }
      });
      const details: string[] = [];
      if (validBlocks.length > 0) details.push(`Types: ${[...types].join(', ') || '(none declared)'}`);
      if (invalid.length > 0) details.push(`Invalid blocks: ${invalid.join('; ')}`);
      if (truncatedCount > 0) details.push(`${truncatedCount} block(s) were longer than 30,000 characters and only partially inspected.`);
      const recommendedNotes = jsonLdRecommendedNotes(validBlocks);
      details.push(...recommendedNotes);

      if (invalid.length > 0) {
        addIssue({
          id: 'seo-jsonld-invalid',
          severity: 'moderate',
          title: 'Invalid JSON-LD structured data',
          explanation: 'At least one application/ld+json block is not valid JSON. Search engines ignore broken blocks, so the markup gives no benefit and may hide errors in generated schema.',
          fix: 'Fix the JSON syntax error and validate with a structured-data testing tool. Keep the script in <head> or <body> as:\n\n<script type="application/ld+json">\n{"@context":"https://schema.org","@type":"WebPage","name":"Page title","url":"' + finalUrl + '"}\n</script>',
          evidence: invalid.slice(0, 3).join('\n'),
        });
      }
      if (validBlocks.length > 0 && !flags.context) {
        addIssue({
          id: 'seo-jsonld-context',
          severity: 'minor',
          title: 'JSON-LD is missing @context',
          explanation: 'Without "@context": "https://schema.org", search engines do not know what vocabulary the type names come from and may ignore the block.',
          fix: 'Add the schema.org context at the top level of the JSON-LD object:\n\n"@context": "https://schema.org",\n"@type": "WebPage"',
          evidence: `Types without @context: ${[...types].join(', ') || '(none)'}`,
        });
      }
      let status: CheckItem['status'] = 'pass';
      let summary = `${validBlocks.length} JSON-LD ${plural(validBlocks.length, 'block')} parsed; types: ${[...types].join(', ') || '(none declared)'}.`;
      if (invalid.length > 0) {
        status = 'fail';
        summary = `${invalid.length} of ${raw.jsonLd.length} JSON-LD ${plural(raw.jsonLd.length, 'block')} could not be parsed${validBlocks.length > 0 ? `; ${validBlocks.length} valid` : ''}.`;
      } else if (validBlocks.length > 0 && !flags.context) {
        status = 'warn';
        summary = `Valid JSON-LD, but @context is missing; types: ${[...types].join(', ') || '(none)'}.`;
      } else if (types.size === 0) {
        status = 'info';
        summary = 'JSON-LD parsed, but no @type was found.';
      } else if (recommendedNotes.length > 0) {
        status = 'info';
        summary = `${validBlocks.length} valid JSON-LD ${plural(validBlocks.length, 'block')} (${[...types].join(', ')}); some recommended fields are missing.`;
      }
      addCheck('json-ld', 'Structured data (JSON-LD)', status, summary, details);
    }
  }

  return { checks, issues };
}
