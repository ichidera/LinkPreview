import type { BlockedRequest, CheckItem, Issue, PerfSummary } from '../../shared/types.js';
import { formatBytes } from '../assets.js';
import { PERF_LIMITS } from '../constants.js';
import { normalizeText } from '../extract/meta.js';
import type { RawPageData, RawPerfResource } from '../extract/raw-types.js';

export interface PerfContext {
  raw: RawPageData;
  finalUrl: string;
  blocked: BlockedRequest[];
}

export interface PerfBundle {
  checks: CheckItem[];
  issues: Issue[];
  performance: PerfSummary;
}

const GROUP = 'performance' as const;
const LAB_NOTE = 'Lab figures from a single headless Chromium load at 1440×900 on this machine; they are not field data (no real-user monitoring) and are not a ranking signal.';

function formatMs(value: number | null): string {
  return value === null ? 'n/a' : `${value} ms`;
}

function formatCls(value: number | null): string {
  return value === null ? 'n/a' : String(Math.round(value * 1000) / 1000);
}

function resourceTotal(resources: RawPerfResource[]): number {
  return resources.reduce((sum, resource) => sum + (resource.transferSize > 0 ? resource.transferSize : 0), 0);
}

/** Performance checks: images, font loading, resource weight and lab-only timings. None are scored. */
export function collectPerfChecks(ctx: PerfContext): PerfBundle {
  const { raw, blocked } = ctx;
  const perf = raw.perf;
  const checks: CheckItem[] = [];
  const issues: Issue[] = [];

  const addCheck = (id: string, title: string, status: CheckItem['status'], summary: string, details?: string[]): void => {
    checks.push({
      id: `perf-${id}`,
      group: GROUP,
      title,
      status,
      summary: normalizeText(summary, 400) ?? summary,
      ...(details && details.length > 0 ? { details: details.filter(Boolean).slice(0, 16).map((line) => normalizeText(line, 400) ?? line) } : {}),
    });
  };
  const addIssue = (issue: Omit<Issue, 'category' | 'scored'>): void => {
    issues.push({ ...issue, category: 'performance', scored: false });
  };

  const resourcesBytes = resourceTotal(perf.resources);
  const transferBytes = perf.navigation ? perf.navigation.transferBytes + resourcesBytes : resourcesBytes;
  const fontsLoaded = perf.fonts.filter((font) => font.status === 'loaded').length;
  const performance: PerfSummary = {
    ttfbMs: perf.navigation?.ttfbMs ?? null,
    fcpMs: perf.fcpMs,
    lcpMs: perf.lcpMs,
    domContentLoadedMs: perf.navigation?.domContentLoadedMs ?? null,
    loadMs: perf.navigation?.loadMs ?? null,
    cls: perf.cls,
    longTaskMs: perf.longTaskMs,
    transferBytes,
    resourceCount: perf.resourceTotal,
    fontsLoaded,
    note: LAB_NOTE,
  };

  // -------------------------------------------------------------- Lab timings
  {
    const parts = [
      `TTFB ${formatMs(performance.ttfbMs)}`,
      `FCP ${formatMs(performance.fcpMs)}`,
      `LCP ${formatMs(performance.lcpMs)}`,
      `DOMContentLoaded ${formatMs(performance.domContentLoadedMs)}`,
      `Load ${formatMs(performance.loadMs)}`,
    ];
    addCheck('lab-timings', 'Lab load timings', 'info', `${parts.join(' · ')}.`, [
      'Lab figures (single synthetic run), not real-user field data.',
      `CLS ${formatCls(performance.cls)}; long tasks total ${formatMs(performance.longTaskMs)}.`,
      `Document and ${performance.resourceCount} recorded resource request(s) transferred ${formatBytes(transferBytes)}.`,
      'LCP/CLS/long-task values come from in-page PerformanceObserver callbacks and can be n/a when nothing qualifies.',
    ]);
  }

  // -------------------------------------------------------- Stability & tasks
  {
    if (performance.cls === null) {
      addCheck('layout-stability', 'Layout stability (CLS)', 'info', 'Cumulative Layout Shift could not be measured (n/a).');
    } else if (performance.cls > PERF_LIMITS.clsWarn) {
      addCheck('layout-stability', 'Layout stability (CLS)', 'warn', `Lab CLS ${formatCls(performance.cls)} is above the ${PERF_LIMITS.clsWarn} "good" threshold.`);
      addIssue({
        id: 'perf-layout-shift',
        severity: 'minor',
        title: 'Layout shifts during load (lab CLS)',
        explanation: `In this local headless run, content moved after first paint (Cumulative Layout Shift ${formatCls(performance.cls)}, above ${PERF_LIMITS.clsWarn}). Layout shifts make people tap the wrong button and feel the page is unstable.`,
        fix: 'Reserve space for media and embeds with width/height attributes or CSS aspect-ratio, set explicit sizes for ads/banners, and avoid injecting content above existing content after load:\n\n<img src="/hero.jpg" width="1200" height="630" alt="…">\n.banner { aspect-ratio: 16 / 9; min-height: 90px; }',
        evidence: `Lab CLS (desktop 1440×900, single run): ${formatCls(performance.cls)}.`,
      });
    } else {
      addCheck('layout-stability', 'Layout stability (CLS)', 'pass', `Lab CLS ${formatCls(performance.cls)} (≤ ${PERF_LIMITS.clsWarn} is considered good).`, [LAB_NOTE]);
    }

    if (performance.longTaskMs === null) {
      addCheck('main-thread', 'Long main-thread tasks', 'info', 'Long-task timing could not be measured (n/a).');
    } else if (performance.longTaskMs > PERF_LIMITS.longTaskWarnMs) {
      addCheck('main-thread', 'Long main-thread tasks', 'warn', `Long tasks blocked the main thread for ${performance.longTaskMs} ms in total during load.`);
      addIssue({
        id: 'perf-long-tasks',
        severity: 'minor',
        title: 'Long tasks block the main thread (lab)',
        explanation: `During load the main thread was blocked for ${performance.longTaskMs} ms in tasks over 50 ms. While it is blocked, taps, key presses and rendering wait. Local timings vary by machine, so treat this as a hint rather than a field score.`,
        fix: 'Split large scripts into smaller chunks, defer non-critical JavaScript, and move heavy work to a Web Worker:\n\n<script src="/app.js" defer></script>\n<script src="/analytics.js" async></script>\n// budget: keep individual tasks under 50 ms',
        evidence: `Lab total long-task time: ${performance.longTaskMs} ms (desktop 1440×900, single run).`,
      });
    } else {
      addCheck('main-thread', 'Long main-thread tasks', 'pass', `No long tasks above ${PERF_LIMITS.longTaskWarnMs} ms were recorded during load (lab).`);
    }
  }

  // ----------------------------------------------------------------- Images
  const images = raw.images;
  const displayed = images.filter((image) => image.displayed && image.renderedWidth > 0 && image.renderedHeight > 0);
  const loaded = displayed.filter((image) => image.naturalWidth > 0 && image.naturalHeight > 0);
  const nameOf = (src: string): string => normalizeText(src.replace(/^https?:\/\/[^/]+/i, ''), 100) || '(inline)';

  if (images.length === 0) {
    addCheck('image-dimensions', 'Image dimensions', 'info', 'No <img> elements found (CSS backgrounds and inline SVG are not measured).');
    addCheck('image-sizing', 'Image sizing', 'info', 'No <img> elements found.');
    addCheck('image-lazy-loading', 'Image lazy loading', 'info', 'No <img> elements found.');
  } else {
    // Missing width/height attributes reserve no space before the image loads.
    const missingDims = loaded.filter((image) => image.widthAttr === null || image.heightAttr === null);
    if (missingDims.length > 0) {
      addCheck('image-dimensions', 'Image dimensions', 'warn', `${missingDims.length} of ${loaded.length} loaded visible images lack width or height attributes.`, [`${images.length} <img> elements inspected${raw.imagesOmitted > 0 ? ` (${raw.imagesOmitted} omitted by the cap)` : ''}.`, ...missingDims.slice(0, 6).map((image) => `${nameOf(image.currentSrc || image.src)} — natural ${image.naturalWidth}×${image.naturalHeight}, attributes ${image.widthAttr ?? 'missing'}×${image.heightAttr ?? 'missing'}`)]);
      addIssue({
        id: 'perf-img-dimensions',
        severity: 'minor',
        title: 'Images do not declare width and height',
        explanation: `${missingDims.length} visible image${missingDims.length === 1 ? ' has' : 's have'} no width/height attributes. Until the file loads, the browser reserves no space for it, so surrounding content can jump (layout shift).`,
        fix: 'Add the intrinsic width and height (in pixels) of each image; CSS can still scale it responsively:\n\n<img src="/hero.jpg" alt="…" width="1200" height="630" style="max-width:100%; height:auto">',
        evidence: missingDims.slice(0, 5).map((image) => `${nameOf(image.currentSrc || image.src)} — ${image.naturalWidth}×${image.naturalHeight} natural`).join('\n'),
      });
    } else {
      addCheck('image-dimensions', 'Image dimensions', loaded.length > 0 ? 'pass' : 'info', loaded.length > 0 ? `All ${loaded.length} loaded visible images declare width and height attributes.` : 'No loaded visible images to measure.');
    }

    // Served much larger than displayed size.
    const oversized = loaded.filter(
      (image) =>
        image.naturalWidth >= PERF_LIMITS.imageOversizedMinNaturalPx &&
        image.renderedWidth > 0 &&
        image.naturalWidth > image.renderedWidth * PERF_LIMITS.imageOversizedRatio,
    );
    if (oversized.length > 0) {
      addCheck('image-sizing', 'Image sizing', 'warn', `${oversized.length} visible image${oversized.length === 1 ? ' is' : 's are'} more than ${PERF_LIMITS.imageOversizedRatio}× wider than displayed at 1440×900.`, oversized.slice(0, 6).map((image) => `${nameOf(image.currentSrc || image.src)} — ${image.naturalWidth}×${image.naturalHeight} natural vs ${image.renderedWidth}×${image.renderedHeight} rendered`));
      addIssue({
        id: 'perf-img-oversized',
        severity: 'minor',
        title: 'Images are much larger than their displayed size',
        explanation: `${oversized.length} image${oversized.length === 1 ? ' is' : 's are'} served at more than ${PERF_LIMITS.imageOversizedRatio}× the rendered CSS width at a 1440 px desktop viewport. Extra pixels waste mobile data and slow down decoding; 2× covers high-density screens.`,
        fix: 'Resize the source file to about twice its largest rendered size and offer smaller variants with srcset/sizes:\n\n<img src="/card-800.jpg" srcset="/card-400.jpg 400w, /card-800.jpg 800w, /card-1200.jpg 1200w" sizes="(max-width: 600px) 100vw, 400px" width="800" height="450" alt="…">',
        evidence: oversized.slice(0, 5).map((image) => `${nameOf(image.currentSrc || image.src)}: ${image.naturalWidth}px natural → ${image.renderedWidth}px rendered`).join('\n'),
      });
    } else {
      addCheck('image-sizing', 'Image sizing', 'pass', `No visible image is served more than ${PERF_LIMITS.imageOversizedRatio}× larger than its rendered width.`, ['Intrinsic pixel size was compared with the rendered CSS width at 1440×900.']);
    }

    // Heavy image files.
    const heavy = images.filter((image) => image.bytes !== null && image.bytes > PERF_LIMITS.imageHeavyBytes);
    if (heavy.length > 0) {
      addCheck('image-weight', 'Image file weight', 'warn', `${heavy.length} image${heavy.length === 1 ? '' : 's'} transferred more than ${formatBytes(PERF_LIMITS.imageHeavyBytes)} (lab byte counts).`, heavy.slice(0, 6).map((image) => `${nameOf(image.currentSrc || image.src)} — ${formatBytes(image.bytes ?? 0)}`));
      addIssue({
        id: 'perf-img-heavy',
        severity: 'minor',
        title: 'Heavy image files',
        explanation: `${heavy.length} image${heavy.length === 1 ? '' : 's'} transferred more than ${formatBytes(PERF_LIMITS.imageHeavyBytes)} each in this run. Large images dominate page weight and are slow on mobile connections.`,
        fix: 'Convert to WebP/AVIF or compress JPEG/PNG, resize to the displayed dimensions, and lazy-load below-the-fold images:\n\n<picture>\n  <source type="image/avif" srcset="/hero.avif">\n  <source type="image/webp" srcset="/hero.webp">\n  <img src="/hero.jpg" width="1200" height="630" loading="lazy" alt="…">\n</picture>',
        evidence: heavy.slice(0, 5).map((image) => `${nameOf(image.currentSrc || image.src)} — ${formatBytes(image.bytes ?? 0)}`).join('\n'),
      });
    }

    // Lazy loading: below-fold images should be lazy; above-fold images should not.
    const minLazySize = PERF_LIMITS.imageLazyMinRenderedPx;
    const belowFold = displayed.filter((image) => !image.inViewport && (image.renderedWidth >= minLazySize || image.renderedHeight >= minLazySize));
    const notLazy = belowFold.filter((image) => image.loading !== 'lazy');
    const lazyAboveFold = displayed.filter((image) => image.inViewport && image.loading === 'lazy');
    if (notLazy.length > 0) {
      addIssue({
        id: 'perf-img-lazy',
        severity: 'minor',
        title: 'Below-the-fold images are not lazy-loaded',
        explanation: `${notLazy.length} image${notLazy.length === 1 ? '' : 's'} below the fold at 1440×900 load immediately and compete with the content people actually see first.`,
        fix: 'Add loading="lazy" (and decoding="async") to images that are off-screen on first load; keep the hero/LCP image eager:\n\n<img src="/gallery-1.jpg" width="800" height="600" loading="lazy" decoding="async" alt="…">',
        evidence: notLazy.slice(0, 5).map((image) => `${nameOf(image.currentSrc || image.src)} — ${image.renderedWidth}×${image.renderedHeight} px, loading="${image.loading ?? 'eager (default)'}"`).join('\n'),
      });
    }
    if (lazyAboveFold.length > 0) {
      addIssue({
        id: 'perf-img-lcp-lazy',
        severity: 'minor',
        title: 'Above-the-fold images use lazy loading',
        explanation: `${lazyAboveFold.length} image${lazyAboveFold.length === 1 ? '' : 's'} visible on first paint at 1440×900 are marked loading="lazy". That delays discovery and can push back the Largest Contentful Paint.`,
        fix: 'Remove loading="lazy" from above-the-fold images and set fetchpriority="high" on the main hero image:\n\n<img src="/hero.jpg" width="1200" height="630" fetchpriority="high" alt="…">',
        evidence: lazyAboveFold.slice(0, 5).map((image) => `${nameOf(image.currentSrc || image.src)} — first viewport, loading="lazy"`).join('\n'),
      });
    }
    if (notLazy.length === 0 && lazyAboveFold.length === 0) {
      addCheck('image-lazy-loading', 'Image lazy loading', 'pass', `Lazy loading is used appropriately: ${belowFold.filter((image) => image.loading === 'lazy').length} below-fold image(s) lazy, none in the first viewport.`);
    } else {
      addCheck(
        'image-lazy-loading',
        'Image lazy loading',
        'warn',
        `${notLazy.length} below-fold image(s) not lazy-loaded; ${lazyAboveFold.length} above-fold image(s) lazy-loaded.`,
        [...notLazy.slice(0, 4).map((image) => `Should be lazy: ${nameOf(image.currentSrc || image.src)}`), ...lazyAboveFold.slice(0, 4).map((image) => `Should not be lazy: ${nameOf(image.currentSrc || image.src)}`)],
      );
    }
  }

  // ------------------------------------------------------------------ Fonts
  {
    const faces = raw.fontFaces;
    const blockedFonts = blocked.filter((entry) => entry.resourceTypes.includes('font'));
    const fontNote = `document.fonts reports ${fontsLoaded} loaded face(s) of ${perf.fonts.length} tracked; ${perf.fonts.filter((font) => font.status === 'error').length} failed.`;
    if (faces.length === 0) {
      addCheck('font-loading', 'Web font loading', 'info', `No @font-face rules found in ${raw.inaccessibleStylesheets > 0 ? 'the accessible stylesheets' : 'the page stylesheets'}. ${fontNote}`, raw.inaccessibleStylesheets > 0 ? [`${raw.inaccessibleStylesheets} cross-origin stylesheet(s) could not be read for @font-face rules (likely blocked third-party CSS).`] : undefined);
    } else {
      const unspecified = faces.filter((face) => {
        const value = face.display.toLowerCase();
        return value === '' || value === 'auto';
      });
      const blocking = faces.filter((face) => face.display.toLowerCase() === 'block');
      const familyList = [...new Set(faces.map((face) => face.family || '(unnamed)'))];
      const details = [
        ...faces.slice(0, 8).map((face) => `${face.family || '(unnamed)'} ${face.weight} ${face.style} — font-display: ${face.display || 'auto (default)'}`),
        fontNote,
        ...(blockedFonts.length > 0 ? [`Blocked third-party font requests: ${blockedFonts.slice(0, 4).map((entry) => entry.host).join(', ')}`] : []),
      ];
      if (unspecified.length > 0) {
        addCheck('font-loading', 'Web font loading', 'warn', `${unspecified.length} @font-face rule(s) rely on font-display: auto/default, which can hide text while fonts load.`, details);
        addIssue({
          id: 'perf-font-display',
          severity: 'minor',
          title: 'Web fonts do not declare font-display',
          explanation: `${unspecified.length} @font-face rule${unspecified.length === 1 ? '' : 's'} use the default font-display. Browsers may render nothing in that font's place for up to about 3 seconds while the file downloads, so headings or body text can be temporarily invisible.`,
          fix: 'Declare font-display in every @font-face rule. swap shows fallback text immediately; optional avoids layout shifts for non-critical fonts; preload only the one or two faces used above the fold:\n\n@font-face {\n  font-family: "Brand Sans";\n  src: url("/fonts/brand-sans.woff2") format("woff2");\n  font-weight: 400 700;\n  font-display: swap;\n}',
          evidence: `Families: ${familyList.join(', ')}. ${blockedFonts.length > 0 ? `Fonts hosted on blocked hosts: ${blockedFonts.map((entry) => entry.host).join(', ')}.` : ''}`,
        });
      } else {
        addCheck('font-loading', 'Web font loading', blocking.length > 0 ? 'info' : 'pass', `${faces.length} @font-face rule(s) declare font-display (${[...new Set(faces.map((face) => face.display))].join(', ')}); families: ${familyList.join(', ')}.`, details);
      }
    }
  }

  // ----------------------------------------------------- Resources & hints
  {
    const top = [...perf.resources].sort((a, b) => b.transferSize - a.transferSize).slice(0, 6);
    const hintLines = raw.resourceHints.slice(0, 8).map((hint) => `Hint: ${hint.rel} → ${normalizeText(hint.href, 110)}`);
    const blockedByHost = new Map<string, number>();
    for (const entry of blocked) blockedByHost.set(entry.host, (blockedByHost.get(entry.host) ?? 0) + entry.count);
    const blockedLine = blocked.length > 0 ? `Blocked third-party requests: ${[...blockedByHost.entries()].slice(0, 6).map(([host, count]) => `${host} (${count})`).join(', ')}${blockedByHost.size > 6 ? ', …' : ''}.` : null;
    addCheck(
      'resource-loading',
      'Resources and hints',
      'info',
      `${raw.stylesheetHrefs.length} external stylesheet(s), ${raw.scriptSrcs.length} external script(s), ${raw.inlineScriptCount} inline script(s), ${perf.resourceTotal} resource request(s) recorded (lab).`,
      [
        `Transferred in this run: ${formatBytes(transferBytes)} (document ${formatBytes(perf.navigation?.transferBytes ?? 0)} + ${perf.resources.length} recorded resource(s) ${formatBytes(resourcesBytes)}).`,
        ...top.map((resource) => `${formatBytes(resource.transferSize)} · ${resource.duration} ms · ${resource.initiatorType || 'other'} · ${normalizeText(resource.name.replace(/^https?:\/\/[^/]+/i, ''), 90)}`),
        ...hintLines,
        ...(blockedLine ? [blockedLine] : []),
        ...(raw.inaccessibleStylesheets > 0 ? [`${raw.inaccessibleStylesheets} stylesheet(s) could not be read from CSSOM.`] : []),
      ],
    );

    if (transferBytes > PERF_LIMITS.pageWeightWarnBytes) {
      addCheck('page-weight', 'Page weight', 'warn', `${formatBytes(transferBytes)} transferred in this local run, above the ${formatBytes(PERF_LIMITS.pageWeightWarnBytes)} lab warning line.`);
      addIssue({
        id: 'perf-page-weight',
        severity: 'minor',
        title: 'Heavy page weight (lab)',
        explanation: `The document plus recorded resources transferred ${formatBytes(transferBytes)} in a single local headless load (above ${formatBytes(PERF_LIMITS.pageWeightWarnBytes)}). Heavy pages are slow and costly on mobile data. Lab byte counts exclude blocked third-party requests and vary with caching/compression.`,
        fix: 'Compress and resize images, convert them to WebP/AVIF, defer non-critical scripts, enable gzip/Brotli compression and split bundles so each page only ships what it uses:\n\n# example: inspect local bundle sizes\nnpx source-map-explorer dist/assets/*.js',
        evidence: `Document ${formatBytes(perf.navigation?.transferBytes ?? 0)} + resources ${formatBytes(resourcesBytes)} across ${perf.resourceTotal} request(s).`,
      });
    } else {
      addCheck('page-weight', 'Page weight', 'pass', `${formatBytes(transferBytes)} transferred across ${perf.resourceTotal} resource request(s) (lab byte counts).`, ['Blocked third-party requests contribute 0 bytes.']);
    }
  }

  return { checks, issues, performance };
}
