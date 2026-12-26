import type { CheckItem, Issue, TargetKind } from '../../shared/types.js';
import { metaValue, normalizeText, type MetaIndex } from '../extract/meta.js';
import type { RawPageData } from '../extract/raw-types.js';
import { safeUrl } from '../url.js';
import type { CheckBundle } from './seo.js';

export interface CrossOriginContext {
  raw: RawPageData;
  meta: MetaIndex;
  finalUrl: string;
  kind: TargetKind;
}

export interface CrossOriginBundle extends CheckBundle {
  warnings: string[];
}

const IMAGE_META_KEYS = ['og:image', 'og:image:url', 'og:image:secure_url', 'twitter:image', 'twitter:image:src'];
const GROUP = 'seo' as const;

function resolveHttp(value: string | null | undefined, base: string): URL | null {
  if (!value) return null;
  const url = safeUrl(value.trim(), base);
  if (!url || (url.protocol !== 'http:' && url.protocol !== 'https:')) return null;
  return url;
}

function uniqueHosts(items: { url: string }[], finalHost: string): { urls: string[]; hosts: string[] } {
  const urls: string[] = [];
  const hosts = new Set<string>();
  for (const item of items) {
    const host = safeUrl(item.url)?.hostname.toLowerCase() ?? '';
    if (!host || host === finalHost) continue;
    urls.push(item.url);
    hosts.add(host);
  }
  return { urls, hosts: [...hosts].sort() };
}

/**
 * Lists references a local page makes to other domains (images, scripts, styles, hints, canonical).
 * Local pages are warned about images and canonicals pointing elsewhere, since those leak requests
 * to other hosts and do not work offline. Other target kinds are not warned about cross-domain use.
 */
export function collectCrossOriginCheck(ctx: CrossOriginContext): CrossOriginBundle {
  const { raw, meta, finalUrl, kind } = ctx;
  const final = new URL(finalUrl);
  const finalHost = final.hostname.toLowerCase();
  const base = raw.baseHref || finalUrl;
  const checks: CheckItem[] = [];
  const issues: Issue[] = [];
  const warnings: string[] = [];

  // Images referenced by <img> and share-image meta tags on other hosts.
  const imageRefs: { url: string; via: string }[] = [];
  const seenImages = new Set<string>();
  const addImage = (url: URL | null, via: string): void => {
    if (!url || url.hostname.toLowerCase() === finalHost) return;
    const href = url.href;
    if (seenImages.has(href)) return;
    seenImages.add(href);
    imageRefs.push({ url: href, via });
  };
  for (const image of raw.images) addImage(resolveHttp(image.src || image.srcAttr, base), '<img>');
  for (const key of IMAGE_META_KEYS) {
    const hit = metaValue(meta, key);
    if (hit) addImage(resolveHttp(hit.content, base), hit.label);
  }
  for (const link of meta.linksWithToken('image_src')) addImage(resolveHttp(link.absHref || link.hrefAttr, base), 'link rel="image_src"');
  const externalImages = uniqueHosts(imageRefs, finalHost);

  // Scripts, stylesheets and resource hints on other hosts.
  const assetRefs: { url: string; via: string }[] = [];
  const seenAssets = new Set<string>();
  const addAsset = (url: URL | null, via: string): void => {
    if (!url || url.hostname.toLowerCase() === finalHost) return;
    const key = `${via}|${url.href}`;
    if (seenAssets.has(key)) return;
    seenAssets.add(key);
    assetRefs.push({ url: url.href, via });
  };
  for (const src of raw.scriptSrcs) addAsset(resolveHttp(src, base), 'script');
  for (const href of raw.stylesheetHrefs) addAsset(resolveHttp(href, base), 'stylesheet');
  for (const hint of raw.resourceHints) addAsset(resolveHttp(hint.href, base), hint.rel);
  const externalAssets = uniqueHosts(assetRefs, finalHost);

  // Canonical on another host.
  const canonicalLink = meta.linksWithToken('canonical')[0];
  const canonical = canonicalLink ? resolveHttp(canonicalLink.absHref || canonicalLink.hrefAttr, base) : null;
  const canonicalHost = canonical && canonical.hostname.toLowerCase() !== finalHost ? canonical.hostname.toLowerCase() : null;

  const details: string[] = [];
  if (externalImages.urls.length > 0) {
    details.push(`Images on other hosts (${externalImages.urls.length}): ${externalImages.urls.slice(0, 6).join(', ')}${externalImages.urls.length > 6 ? ', …' : ''}`);
  }
  if (externalAssets.urls.length > 0) {
    details.push(`Scripts/styles/hints on other hosts: ${assetRefs.slice(0, 6).map((item) => `${item.via} → ${item.url}`).join(', ')}${assetRefs.length > 6 ? ', …' : ''}`);
  }
  if (canonicalHost && canonical) details.push(`Canonical points at another domain: ${canonical.href}`);

  if (kind !== 'local') {
    checks.push({
      id: 'seo-cross-origin-references',
      group: GROUP,
      title: 'Local cross-domain references',
      status: 'info',
      summary:
        kind === 'onion'
          ? 'Cross-domain warnings apply to local pages; for .onion pages every allowed request still goes through the Tor SOCKS proxy.'
          : `Cross-domain warnings apply to local pages only. This page references ${externalImages.urls.length} image(s) and ${assetRefs.length} script/style/hint(s) on other hosts.`,
      ...(details.length > 0 ? { details } : {}),
    });
    return { checks, issues, warnings };
  }

  // ------------------------------------------------------------- Local page
  const hasAny = externalImages.urls.length > 0 || assetRefs.length > 0 || canonicalHost !== null;

  if (externalImages.urls.length > 0) {
    const hosts = externalImages.hosts;
    warnings.push(`Local page points ${externalImages.urls.length} image${externalImages.urls.length === 1 ? '' : 's'} at another domain: ${hosts.join(', ')}.`);
    issues.push({
      id: 'privacy-local-external-images',
      category: 'privacy',
      severity: 'minor',
      scored: false,
      title: 'Local page points images at another domain',
      explanation: `A local/offline page references ${externalImages.urls.length} image${externalImages.urls.length === 1 ? '' : 's'} hosted on ${hosts.join(', ')}. When opened in a normal browser, those requests go to the other domain (sharing the visitor's IP address and referrer) and images break without internet access. LinkPreview blocks them unless third-party requests are allowed.`,
      fix: `Download the images into your local site and point the tags at your own origin:\n\n<img src="/images/hero.png" alt="…">\n<meta property="og:image" content="${final.origin}/images/social-card.png">\n\nThen make sure the page's canonical URL uses ${final.origin} as well.`,
      evidence: imageRefs.slice(0, 6).map((item) => `${item.via} → ${item.url}`).join('\n'),
    });
  }

  if (assetRefs.length > 0) {
    const hosts = externalAssets.hosts;
    warnings.push(`Local page loads ${assetRefs.length} script/style/hint reference${assetRefs.length === 1 ? '' : 's'} from another domain: ${hosts.join(', ')}.`);
    issues.push({
      id: 'privacy-local-external-assets',
      category: 'privacy',
      severity: 'minor',
      scored: false,
      title: 'Local page loads assets or hints from another domain',
      explanation: `The local page references ${assetRefs.length} script, stylesheet or resource hint${assetRefs.length === 1 ? '' : 's'} on ${hosts.join(', ')}. Even a preconnect or DNS-prefetch hint leaks a request to that host, and offline use breaks when the asset is missing. Third-party scripts can also change the page after you tested it.`,
      fix: 'Vendor the required scripts/styles into the local site (or remove them) and delete preconnect/dns-prefetch links to remote hosts:\n\n<link rel="stylesheet" href="/vendor/fonts.css">\n<script src="/vendor/app.js" defer></script>',
      evidence: assetRefs.slice(0, 6).map((item) => `${item.via} → ${item.url}`).join('\n'),
    });
  }

  if (canonicalHost && canonical) {
    warnings.push(`Local page canonical points at another domain (${canonicalHost}).`);
    details.push('The canonical link names another domain, so search engines would treat that URL as the master copy instead of this page.');
  }

  let status: CheckItem['status'] = 'pass';
  let summary = 'No cross-domain images, scripts, hints or canonical links were found on this local page.';
  if (hasAny) {
    status = 'warn';
    summary = `Local page references other domains: ${externalImages.urls.length} image(s), ${assetRefs.length} script/style/hint(s)${canonicalHost ? `, canonical → ${canonicalHost}` : ''}. These requests are blocked by default and fail offline.`;
  }
  checks.push({
    id: 'seo-cross-origin-references',
    group: GROUP,
    title: 'Local cross-domain references',
    status,
    summary,
    ...(details.length > 0 ? { details } : {}),
  });

  return { checks, issues, warnings: warnings.map((warning) => normalizeText(warning, 400) ?? warning) };
}
