import type { Page } from 'playwright';
import type { RawPageData } from './raw-types.js';

/**
 * Runs before any page script:
 * - records lab metrics (LCP, CLS, long tasks) that are only observable through observers;
 * - removes WebRTC / WebTransport / WebSocket / Worker entry points so scanned pages cannot open
 *   network paths that bypass request interception or the Tor proxy.
 */
export const INIT_SCRIPT = `(() => {
  for (const key of ['RTCPeerConnection', 'webkitRTCPeerConnection', 'mozRTCPeerConnection', 'WebTransport', 'WebSocket', 'Worker', 'SharedWorker']) {
    try {
      Object.defineProperty(window, key, { value: undefined, configurable: false, writable: false });
    } catch (_) {}
  }
  const state = { lcp: 0, cls: 0, longTask: 0 };
  try {
    Object.defineProperty(window, '__lpMetrics', { value: state, enumerable: false, configurable: false, writable: false });
  } catch (_) {}
  const observe = (type, handler) => {
    try {
      const observer = new PerformanceObserver((list) => {
        try { handler(list.getEntries()); } catch (_) {}
      });
      observer.observe({ type, buffered: true });
    } catch (_) {}
  };
  observe('largest-contentful-paint', (entries) => {
    for (const entry of entries) state.lcp = Math.max(state.lcp, entry.startTime || 0);
  });
  observe('layout-shift', (entries) => {
    for (const entry of entries) {
      if (!entry.hadRecentInput) state.cls += entry.value || 0;
    }
  });
  observe('longtask', (entries) => {
    for (const entry of entries) state.longTask += entry.duration || 0;
  });
})();`;

export async function collectPageData(page: Page): Promise<RawPageData> {
  return page.evaluate(collectInPage);
}

/* The function below is serialized and executed inside Chromium; it must stay self-contained. */
async function collectInPage(): Promise<RawPageData> {
  const norm = (value: string | null | undefined, max: number): string => {
    const text = (value ?? '').replace(/\s+/g, ' ').trim();
    return text.length > max ? `${text.slice(0, max - 1)}…` : text;
  };
  const attr = (el: Element, name: string): string | null => {
    const value = el.getAttribute(name);
    return value === null ? null : norm(value, 2000);
  };
  const lowerAttr = (el: Element, name: string): string | null => {
    const value = attr(el, name);
    return value === null || value === '' ? null : value.toLowerCase();
  };
  const parseIntAttr = (el: Element, name: string): number | null => {
    const raw = el.getAttribute(name);
    if (raw === null) return null;
    const value = Number.parseInt(raw, 10);
    return Number.isFinite(value) && value > 0 ? value : null;
  };
  const isDisplayed = (el: Element): boolean => {
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    const style = getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity) > 0;
  };

  // Performance resource entries are collected first so images can look up their transfer size.
  const resourceEntries = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
  const bytesByName = new Map<string, number>();
  for (const entry of resourceEntries) {
    const bytes = entry.transferSize > 0 ? entry.transferSize : entry.encodedBodySize || 0;
    if (entry.name) bytesByName.set(entry.name, bytes);
  }

  const metas = Array.from(document.querySelectorAll('meta')).slice(0, 400).map((el) => ({
    name: lowerAttr(el, 'name'),
    property: lowerAttr(el, 'property'),
    itemprop: lowerAttr(el, 'itemprop'),
    httpEquiv: lowerAttr(el, 'http-equiv'),
    charset: lowerAttr(el, 'charset'),
    content: norm(el.getAttribute('content'), 4000),
    media: lowerAttr(el, 'media'),
  }));

  const links = Array.from(document.querySelectorAll('link')).slice(0, 300).map((el) => {
    const hrefAttr = norm(el.getAttribute('href'), 2000);
    let absHref = '';
    if (hrefAttr) {
      try {
        absHref = new URL(hrefAttr, document.baseURI).href;
      } catch {
        absHref = '';
      }
    }
    return {
      rel: (attr(el, 'rel') ?? '').toLowerCase(),
      hrefAttr,
      absHref,
      hreflang: attr(el, 'hreflang'),
      type: lowerAttr(el, 'type'),
      sizes: attr(el, 'sizes'),
      media: lowerAttr(el, 'media'),
      title: attr(el, 'title'),
      as: lowerAttr(el, 'as'),
    };
  });

  const title = norm(document.title, 500);
  const titleTagCount = document.querySelectorAll('title').length;
  const lang = norm(document.documentElement.getAttribute('lang'), 80);
  const dir = lowerAttr(document.documentElement, 'dir') ?? '';
  const doctype = document.doctype ? document.doctype.name.toLowerCase() : null;
  const viewportMeta = metas.find((m) => m.name === 'viewport')?.content ?? null;

  const headingEls = Array.from(document.querySelectorAll('h1, h2, h3, h4, h5, h6'));
  const headings = headingEls.slice(0, 120).map((el) => ({
    level: Number(el.tagName.slice(1)),
    text: norm(el.textContent, 240),
  }));

  const semantic: Record<string, number> = {};
  for (const tag of ['header', 'nav', 'main', 'footer', 'article', 'section', 'aside', 'figure', 'figcaption', 'time', 'address', 'details', 'summary', 'mark']) {
    semantic[tag] = document.querySelectorAll(tag).length;
  }
  const mainCount = document.querySelectorAll('main').length;

  const skipLinks: string[] = [];
  for (const anchor of Array.from(document.querySelectorAll('a[href^="#"]'))) {
    if (skipLinks.length >= 3) break;
    const label = norm(anchor.textContent || anchor.getAttribute('aria-label') || '', 120);
    const idOrClass = `${anchor.id} ${anchor.className}`.toLowerCase();
    if (/skip|jump/.test(label.toLowerCase()) || /skip/.test(idOrClass)) skipLinks.push(label || '(unlabelled skip link)');
  }

  const imageEls = Array.from(document.querySelectorAll('img'));
  const images = imageEls.slice(0, 200).map((el) => {
    const rect = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    const srcAttr = norm(el.getAttribute('src'), 2000);
    const currentSrc = el.currentSrc || '';
    let resolved = currentSrc || '';
    if (!resolved && srcAttr) {
      try {
        resolved = new URL(srcAttr, document.baseURI).href;
      } catch {
        resolved = '';
      }
    }
    const bytes = (currentSrc ? bytesByName.get(currentSrc) : undefined) ?? (el.src ? bytesByName.get(el.src) : undefined) ?? null;
    const displayed = rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity) > 0;
    const inViewport = rect.top < window.innerHeight && rect.bottom > 0 && rect.width > 0 && rect.height > 0;
    const loading = lowerAttr(el, 'loading');
    return {
      src: resolved,
      srcAttr,
      currentSrc,
      srcset: norm(el.getAttribute('srcset'), 1200),
      alt: el.hasAttribute('alt') ? norm(el.getAttribute('alt'), 400) : null,
      hasAlt: el.hasAttribute('alt'),
      widthAttr: parseIntAttr(el, 'width'),
      heightAttr: parseIntAttr(el, 'height'),
      loading,
      decoding: lowerAttr(el, 'decoding'),
      fetchpriority: lowerAttr(el, 'fetchpriority'),
      naturalWidth: el.naturalWidth || 0,
      naturalHeight: el.naturalHeight || 0,
      renderedWidth: Math.round(rect.width * 10) / 10,
      renderedHeight: Math.round(rect.height * 10) / 10,
      displayed,
      inViewport,
      bytes,
      lazyLoaded: loading === 'lazy',
    };
  });

  const anchorEls = Array.from(document.querySelectorAll('a'));
  const anchors = anchorEls.slice(0, 500).map((el) => {
    const hasHref = el.hasAttribute('href');
    const hrefAttr = norm(el.getAttribute('href'), 2000);
    let href = '';
    if (hasHref) {
      try {
        href = new URL(hrefAttr, document.baseURI).href;
      } catch {
        href = '';
      }
    }
    let text = norm(el.innerText, 160);
    if (!text) text = norm(el.getAttribute('aria-label'), 160);
    if (!text) text = norm(el.getAttribute('title'), 160);
    if (!text) {
      const img = el.querySelector('img[alt]');
      if (img) text = norm(img.getAttribute('alt'), 160);
    }
    if (!text) text = norm(el.textContent, 160);
    return {
      hrefAttr,
      href,
      hasHref,
      text,
      rel: (attr(el, 'rel') ?? '').toLowerCase(),
      target: (attr(el, 'target') ?? '').toLowerCase(),
      download: el.hasAttribute('download'),
      displayed: isDisplayed(el),
    };
  });

  const formEls = Array.from(document.querySelectorAll('input:not([type="hidden"]), select, textarea'));
  const forms = formEls.slice(0, 200).map((el) => {
    const control = el as HTMLInputElement;
    const labels = control.labels ? Array.from(control.labels) : [];
    const ariaLabel = norm(el.getAttribute('aria-label'), 160);
    const labelledBy = norm(el.getAttribute('aria-labelledby'), 200);
    let labelledByHasText = false;
    if (labelledBy) {
      labelledByHasText = labelledBy
        .split(/\s+/)
        .some((id) => {
          const target = document.getElementById(id);
          return Boolean(target && norm(target.textContent, 160));
        });
    }
    const hasLabel =
      labels.some((label) => norm(label.textContent, 160).length > 0) ||
      ariaLabel.length > 0 ||
      labelledByHasText ||
      norm(el.getAttribute('title'), 160).length > 0;
    const tag = el.tagName.toLowerCase();
    return {
      tag,
      type: (attr(el, 'type') ?? (tag === 'input' ? 'text' : tag)).toLowerCase(),
      name: norm(el.getAttribute('name'), 80),
      id: norm(el.getAttribute('id'), 80),
      hasLabel,
      ariaLabel,
      placeholder: norm(el.getAttribute('placeholder'), 160),
      displayed: isDisplayed(el),
    };
  });

  const iframeEls = Array.from(document.querySelectorAll('iframe'));
  const iframes = iframeEls.slice(0, 40).map((el) => ({
    src: norm(el.getAttribute('src'), 400),
    title: norm(el.getAttribute('title'), 160),
  }));

  const buttonEls = Array.from(document.querySelectorAll('button, [role="button"], input[type="submit"], input[type="button"], input[type="reset"], input[type="image"]'));
  let unnamedButtons = 0;
  const unnamedButtonSamples: string[] = [];
  for (const el of buttonEls) {
    const input = el as HTMLInputElement;
    let name = '';
    if (el.tagName === 'INPUT') {
      const type = (input.type || '').toLowerCase();
      if (type === 'image') name = norm(input.getAttribute('alt') || input.getAttribute('title') || input.getAttribute('aria-label'), 160);
      else name = norm(input.value || input.getAttribute('aria-label') || input.getAttribute('title'), 160);
    } else {
      name =
        norm(el.getAttribute('aria-label'), 160) ||
        norm((el as HTMLElement).innerText, 160) ||
        norm(el.getAttribute('title'), 160) ||
        (() => {
          const img = el.querySelector('img[alt]');
          return img ? norm(img.getAttribute('alt'), 160) : '';
        })() ||
        (() => {
          const svgTitle = el.querySelector('svg title');
          return svgTitle ? norm(svgTitle.textContent, 160) : '';
        })();
    }
    if (!name) {
      unnamedButtons += 1;
      if (unnamedButtonSamples.length < 8) {
        const tag = el.tagName.toLowerCase();
        const id = el.id ? `#${el.id}` : '';
        unnamedButtonSamples.push(`<${tag}${id}>`);
      }
    }
  }

  const scriptSrcs = Array.from(document.querySelectorAll('script[src]'))
    .slice(0, 120)
    .map((el) => (el as HTMLScriptElement).src)
    .filter(Boolean);
  const inlineScriptCount = Array.from(document.querySelectorAll('script:not([src])')).length;
  const stylesheetHrefs = Array.from(document.querySelectorAll('link[rel~="stylesheet" i]'))
    .slice(0, 80)
    .map((el) => (el as HTMLLinkElement).href)
    .filter(Boolean);
  const inlineStyleCount = document.querySelectorAll('style').length;

  const jsonLdEls = Array.from(document.querySelectorAll('script')).filter((el) => {
    const type = (el.getAttribute('type') ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
    return type === 'application/ld+json';
  });
  const jsonLd = jsonLdEls.slice(0, 25).map((el) => {
    const full = (el.textContent ?? '').trim();
    const limit = 30_000;
    return { text: full.slice(0, limit), truncated: full.length > limit };
  });

  const paragraphs: string[] = [];
  for (const p of Array.from(document.querySelectorAll('p'))) {
    const text = norm(p.innerText || p.textContent, 400);
    if (text.length >= 40) paragraphs.push(text);
    if (paragraphs.length >= 5) break;
  }

  const fontFaces: { family: string; weight: string; style: string; display: string }[] = [];
  const focusSuppressions: { selector: string }[] = [];
  let inaccessibleStylesheets = 0;
  let visitedRules = 0;
  const walkRules = (rules: CSSRuleList, depth: number): void => {
    for (const rule of Array.from(rules)) {
      visitedRules += 1;
      if (visitedRules > 12_000) return;
      try {
        if (rule.type === 7) {
          const face = rule as CSSFontFaceRule;
          if (fontFaces.length < 80) {
            fontFaces.push({
              family: (face.style.getPropertyValue('font-family') || '').trim().replace(/^['"]|['"]$/g, ''),
              weight: (face.style.getPropertyValue('font-weight') || '400').trim(),
              style: (face.style.getPropertyValue('font-style') || 'normal').trim(),
              display: (face.style.getPropertyValue('font-display') || 'auto').trim(),
            });
          }
        } else if (rule.type === 1) {
          const styleRule = rule as CSSStyleRule;
          const selector = styleRule.selectorText || '';
          if (selector.includes(':focus') && !selector.includes(':not(:focus-visible)')) {
            const style = styleRule.style;
            const outline = (style.getPropertyValue('outline') || '').trim().toLowerCase();
            const outlineStyle = (style.getPropertyValue('outline-style') || '').trim().toLowerCase();
            const outlineWidth = (style.getPropertyValue('outline-width') || '').trim().toLowerCase();
            const shadow = (style.getPropertyValue('box-shadow') || '').trim().toLowerCase();
            const removesOutline =
              /^(none|0(px)?)(\s|$)/.test(outline) || outlineStyle === 'none' || outlineWidth === '0px' || outlineWidth === '0';
            const addsShadow = shadow.length > 0 && shadow !== 'none';
            if (removesOutline && !addsShadow && focusSuppressions.length < 20) {
              focusSuppressions.push({ selector: norm(selector, 200) });
            }
          }
        }
      } catch {
        // ignore malformed rules
      }
      let nested: CSSRuleList | null = null;
      try {
        nested = (rule as CSSGroupingRule).cssRules ?? null;
      } catch {
        nested = null;
      }
      if (nested && nested.length > 0 && depth < 3) walkRules(nested, depth + 1);
    }
  };
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      walkRules(sheet.cssRules, 0);
    } catch {
      inaccessibleStylesheets += 1;
    }
  }

  const resourceHints: { rel: string; href: string }[] = [];
  for (const link of links) {
    const rels = link.rel.split(/\s+/).filter(Boolean);
    const hint = rels.find((rel) => ['preconnect', 'dns-prefetch', 'prefetch', 'prerender'].includes(rel));
    if (hint && link.absHref) resourceHints.push({ rel: hint, href: link.absHref });
  }

  // Navigation timing and lab metrics.
  const navEntries = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
  const nav = navEntries[0];
  const navigation = nav
    ? {
        ttfbMs: Math.max(0, Math.round(nav.responseStart - nav.startTime)),
        domContentLoadedMs: Math.round(nav.domContentLoadedEventEnd || performance.now()),
        loadMs: Math.round(nav.loadEventEnd > 0 ? nav.loadEventEnd : performance.now()),
        transferBytes: nav.transferSize || nav.encodedBodySize || 0,
      }
    : null;
  let fcpMs: number | null = null;
  for (const entry of performance.getEntriesByType('paint')) {
    if (entry.name === 'first-contentful-paint') fcpMs = Math.round(entry.startTime);
  }
  const resources = resourceEntries.slice(0, 300).map((entry) => ({
    name: entry.name,
    initiatorType: entry.initiatorType || '',
    transferSize: entry.transferSize || 0,
    encodedBodySize: entry.encodedBodySize || 0,
    duration: Math.round(entry.duration || 0),
  }));
  const fontEntries = 'fonts' in document && document.fonts ? Array.from(document.fonts) : [];
  const fonts = fontEntries.slice(0, 80).map((font) => ({
    family: norm(font.family, 120),
    weight: String(font.weight || ''),
    style: String(font.style || ''),
    status: String(font.status || ''),
  }));
  const metrics = (window as unknown as { __lpMetrics?: { lcp: number; cls: number; longTask: number } }).__lpMetrics;
  const bodyText = document.body ? document.body.innerText || '' : '';

  return {
    url: location.href,
    title,
    titleTagCount,
    lang,
    dir,
    charset: document.characterSet || '',
    doctype,
    baseHref: document.baseURI,
    viewportMeta,
    metas,
    metaTotal: document.querySelectorAll('meta').length,
    links,
    linkTotal: document.querySelectorAll('link').length,
    headings,
    headingTotal: headingEls.length,
    semantic,
    mainCount,
    skipLinks,
    images,
    imageTotal: imageEls.length,
    imagesOmitted: Math.max(0, imageEls.length - images.length),
    anchors,
    anchorTotal: anchorEls.length,
    anchorsOmitted: Math.max(0, anchorEls.length - anchors.length),
    forms,
    formTotal: formEls.length,
    formOmitted: Math.max(0, formEls.length - forms.length),
    iframes,
    iframeTotal: iframeEls.length,
    buttonTotal: buttonEls.length,
    unnamedButtons,
    unnamedButtonSamples,
    scriptSrcs,
    inlineScriptCount,
    stylesheetHrefs,
    inlineStyleCount,
    jsonLd,
    paragraphs,
    bodyTextLength: bodyText.trim().length,
    bodyTextSample: norm(bodyText, 800),
    fontFaces,
    focusSuppressions,
    resourceHints,
    inaccessibleStylesheets,
    perf: {
      navigation,
      fcpMs,
      resources,
      resourceTotal: resourceEntries.length,
      fonts,
      lcpMs: metrics && metrics.lcp > 0 ? Math.round(metrics.lcp) : null,
      cls: metrics ? Math.round(metrics.cls * 1000) / 1000 : null,
      longTaskMs: metrics ? Math.round(metrics.longTask) : null,
    },
  };
}
