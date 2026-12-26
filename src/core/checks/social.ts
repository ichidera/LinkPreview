import type { CheckItem, Issue, PreviewField } from '../../shared/types.js';
import { formatBytes } from '../assets.js';
import { SOCIAL_IMAGE_MINIMUM, SOCIAL_IMAGE_RECOMMENDED } from '../constants.js';
import { metaFallbackLabel, metaValue, normalizeText, type MetaIndex } from '../extract/meta.js';
import type { ScanError } from '../errors.js';
import type { RawPageData } from '../extract/raw-types.js';
import type { ShareImages } from '../previews/build.js';
import type { CheckBundle } from './seo.js';

export interface SocialContext {
  raw: RawPageData;
  meta: MetaIndex;
  finalUrl: string;
  shareImages: ShareImages;
}

const GROUP = 'social' as const;
const OG_CORE = ['og:title', 'og:description', 'og:image', 'og:url', 'og:type', 'og:site_name'] as const;
const CONFLICT_KEYS = ['og:title', 'og:description', 'og:image', 'og:url', 'twitter:title', 'twitter:description', 'twitter:image', 'description'];

function tagState(meta: MetaIndex, key: string): { any: boolean; value: string | null; label: string } {
  const value = metaValue(meta, key);
  return { any: meta.metaHits(key).length > 0, value: value?.content ?? null, label: value?.label ?? metaFallbackLabel(key) };
}

function truncate(value: string, max = 120): string {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

export function collectSocialChecks(ctx: SocialContext): CheckBundle {
  const { raw, meta, finalUrl, shareImages } = ctx;
  const checks: CheckItem[] = [];
  const issues: Issue[] = [];
  const origin = new URL(finalUrl).origin;

  const addCheck = (id: string, title: string, status: CheckItem['status'], summary: string, details?: string[]): void => {
    checks.push({ id: `social-${id}`, group: GROUP, title, status, summary, ...(details && details.length > 0 ? { details } : {}) });
  };
  const addIssue = (issue: Omit<Issue, 'category' | 'scored'>): void => {
    issues.push({ ...issue, category: 'social', scored: true });
  };

  const ogStates = Object.fromEntries(OG_CORE.map((key) => [key, tagState(meta, key)])) as Record<(typeof OG_CORE)[number], { any: boolean; value: string | null; label: string }>;
  const ogUsable = OG_CORE.filter((key) => Boolean(ogStates[key].value));
  const ogMissing = OG_CORE.filter((key) => !ogStates[key].value);
  const emptyOg = OG_CORE.filter((key) => ogStates[key].any && !ogStates[key].value);
  const anyOgTag = OG_CORE.some((key) => ogStates[key].any);

  // ------------------------------------------------------------- Open Graph
  {
    const details: string[] = [];
    for (const key of OG_CORE) {
      const state = ogStates[key];
      details.push(`${state.label}: ${state.value ? truncate(state.value, 140) : state.any ? '(empty content)' : '(missing)'}`);
    }
    if (ogUsable.length === 0) {
      addCheck('open-graph', 'Open Graph tags', 'fail', emptyOg.length > 0 ? `Open Graph tags exist but all ${emptyOg.length} have empty content.` : 'No Open Graph tags were found; link cards fall back to page title, description and other hints.', details);
      addIssue({
        id: 'social-og-missing',
        severity: 'serious',
        title: 'No Open Graph tags',
        explanation: 'Open Graph tags (og:title, og:description, og:image, og:url) are what most chat apps and social networks read to build link cards. Without them each app invents its own title, summary and image, and many show no image at all.',
        fix: `Add Open Graph tags inside <head>:\n\n<meta property="og:title" content="${truncate(raw.title || 'Page title', 60)}">\n<meta property="og:description" content="One or two sentences that make people want to click.">\n<meta property="og:url" content="${finalUrl}">\n<meta property="og:type" content="website">\n<meta property="og:image" content="${origin}/social-card.png">\n<meta property="og:image:width" content="1200">\n<meta property="og:image:height" content="630">\n<meta property="og:image:alt" content="Describe the image">`,
      });
    } else {
      const problemKeys = ogMissing.filter((key) => ['og:title', 'og:description', 'og:image', 'og:url'].includes(key));
      let status: CheckItem['status'] = 'pass';
      if (problemKeys.length > 0) status = 'warn';
      const summary = `Open Graph tags present: ${ogUsable.join(', ')}.${ogMissing.length > 0 ? ` Missing: ${ogMissing.join(', ')}.` : ' All six core tags are present.'}`;
      addCheck('open-graph', 'Open Graph tags', status, summary, details);

      if (!ogStates['og:title'].value) {
        addIssue({
          id: 'social-og-title-missing',
          severity: 'minor',
          title: 'og:title is missing',
          explanation: 'Without og:title, each app picks its own headline from the page title, H1 or URL, so cards can differ from what you intended.',
          fix: `Add a concise share title:\n\n<meta property="og:title" content="${truncate(raw.title || 'Page title', 70)}">`,
          evidence: `<title> is “${truncate(raw.title || '(empty)', 90)}”; apps fall back to it.`,
        });
      }
      if (!ogStates['og:description'].value) {
        addIssue({
          id: 'social-og-description-missing',
          severity: 'minor',
          title: 'og:description is missing',
          explanation: 'Without og:description, apps fall back to the meta description, first paragraph or nothing. The share text may be cut oddly or missing.',
          fix: 'Add a short summary written for sharing:\n\n<meta property="og:description" content="What the page offers and why it is worth opening.">',
        });
      }
      if (!ogStates['og:url'].value) {
        addIssue({
          id: 'social-og-url-missing',
          severity: 'minor',
          title: 'og:url is missing',
          explanation: 'og:url names the canonical URL for the shared item. Apps can usually use the pasted URL instead, but tracking parameters and alternate hosts then produce duplicate cards.',
          fix: `Add the canonical share URL:\n\n<meta property="og:url" content="${finalUrl}">`,
        });
      }
      if (!ogStates['og:type'].value) details.push('og:type missing: defaults to "website" on most platforms; add "article" for articles if you want richer treatment.');
      if (!ogStates['og:site_name'].value) details.push('og:site_name missing: some cards show the domain instead of a brand name.');
    }
  }

  // ---------------------------------------------------------- Conflicts/dupes
  {
    const conflicts: string[] = [];
    for (const key of CONFLICT_KEYS) {
      const hits = meta.nonEmptyMeta(key);
      const distinct = [...new Set(hits.map((hit) => hit.content))];
      if (distinct.length > 1) {
        conflicts.push(`${metaFallbackLabel(key)}: ${distinct.map((value) => `“${truncate(value, 70)}”`).join(' vs ')}`);
      }
    }
    if (conflicts.length > 0) {
      addCheck('duplicates', 'Conflicting share tags', 'warn', `${conflicts.length} tag ${conflicts.length === 1 ? 'group has' : 'groups have'} multiple different values; previews use the first one.`, conflicts);
      addIssue({
        id: 'social-duplicate-tags',
        severity: 'moderate',
        title: 'Conflicting share tags',
        explanation: 'Some share-related tags appear more than once with different content. Platforms pick one (usually the first) or handle duplicates differently, so your card can change unexpectedly.',
        fix: 'Output each share tag once per page from a single metadata source or layout component, and remove duplicate tags from plugins or partial templates.',
        evidence: conflicts.slice(0, 4).join('\n'),
      });
    } else {
      addCheck('duplicates', 'Conflicting share tags', 'pass', 'No conflicting duplicate share tags were found.');
    }
  }

  // ------------------------------------------------------------ Share image
  const ogImage = shareImages.ogImage;
  const xImage = shareImages.xImage;
  const ogTagValues = ['og:image', 'og:image:url', 'og:image:secure_url'].map((key) => metaValue(meta, key)).filter((value): value is NonNullable<typeof value> => Boolean(value));
  const xTagValues = ['twitter:image', 'twitter:image:src'].map((key) => metaValue(meta, key)).filter((value): value is NonNullable<typeof value> => Boolean(value));
  const imageSrcValue = meta.links.find((link) => link.rel.split(/\s+/).includes('image_src') && Boolean(link.absHref));
  const anyImageTag = ogTagValues.length + xTagValues.length + (imageSrcValue ? 1 : 0) > 0;
  const primaryIsOg = Boolean(ogImage.source && /^<meta property="og:image/.test(ogImage.source));
  const primaryIsX = Boolean(xImage.source && /^<meta name="twitter:image/.test(xImage.source));
  const altMissing = !shareImages.ogImageAlt.value || (xImage.status === 'ok' && xImage.url !== ogImage.url && !shareImages.xImageAlt.value);
  const altValue = shareImages.ogImageAlt.value ?? shareImages.xImageAlt.value;

  const imageDetails: string[] = [];
  const describeAttempts = (attempts: { source: string; url?: string; found: boolean; note?: string }[]): string[] =>
    attempts.slice(0, 5).map((attempt) => `${attempt.source}: ${attempt.found ? `loaded (${attempt.note ?? 'ok'})` : attempt.note ?? 'not available'}`);
  if (ogImage.status === 'ok') {
    imageDetails.push(`Resolved image: ${ogImage.url}`);
    imageDetails.push(`Source: ${ogImage.source}${ogImage.fallbackUsed ? ' (fallback)' : ' (primary tag)'}`);
    imageDetails.push(`Actual file: ${ogImage.contentType ?? 'image'}${ogImage.width && ogImage.height ? `, ${ogImage.width}×${ogImage.height}` : ', dimensions unknown'}, ${formatBytes(ogImage.bytes ?? 0)}`);
    imageDetails.push(...describeAttempts(ogImage.attempts).map((line) => `Attempt — ${line}`));
  } else {
    imageDetails.push(`No usable share image: ${ogImage.note ?? ogImage.status}`);
    imageDetails.push(...describeAttempts(ogImage.attempts).map((line) => `Attempt — ${line}`));
  }
  const declaredWidth = Number.parseInt(meta.firstMeta('og:image:width') ?? '', 10);
  const declaredHeight = Number.parseInt(meta.firstMeta('og:image:height') ?? '', 10);
  if (Number.isFinite(declaredWidth) && Number.isFinite(declaredHeight) && declaredWidth > 0 && declaredHeight > 0) {
    imageDetails.push(`Declared og:image:width/height: ${declaredWidth}×${declaredHeight}`);
  }
  imageDetails.push(`Alt text: ${shareImages.ogImageAlt.value ? `og:image:alt “${truncate(shareImages.ogImageAlt.value, 90)}”` : shareImages.xImageAlt.value ? `twitter:image:alt “${truncate(shareImages.xImageAlt.value, 90)}”` : '(missing)'}`);
  if (shareImages.xImageAlt.value || shareImages.xImage.source) {
    imageDetails.push(`X image: ${xImage.status === 'ok' ? `${xImage.source}${xImage.url === ogImage.url ? ' (same file as OG image)' : ` → ${xImage.url}`}` : xImage.note ?? xImage.status}`);
  }

  let imageStatus: CheckItem['status'] = 'pass';
  let imageSummary = '';

  if (ogImage.status === 'ok') {
    if (ogImage.fallbackUsed || !primaryIsOg) {
      imageStatus = 'warn';
      const failedPrimary = ogImage.attempts.find((attempt) => attempt.url && !attempt.found && /og:image/.test(attempt.source) && attempt.source.startsWith('<meta property="og:image'));
      if (failedPrimary) {
        imageSummary = `og:image could not be used (${failedPrimary.note ?? 'failed'}); cards fall back to ${ogImage.source}.`;
        addIssue({
          id: 'social-og-image-broken',
          severity: 'moderate',
          title: 'og:image cannot be loaded',
          explanation: 'The primary Open Graph image URL returned an error or was not an image. Most platforms rely on og:image specifically; this preview only shows an image because another image tag was found as a fallback.',
          fix: `Point og:image at a public, absolute image URL that returns HTTP 200 with an image content type (1200×630, ideally under 1 MB):\n\n<meta property="og:image" content="${origin}/social-card.png">\n<meta property="og:image:width" content="1200">\n<meta property="og:image:height" content="630">\n<meta property="og:image:alt" content="Describe the image">`,
          evidence: describeAttempts(ogImage.attempts).slice(0, 4).join('\n'),
        });
      } else if (ogTagValues.length === 0) {
        imageSummary = `No og:image tag; previews fall back to ${ogImage.source} (${ogImage.url}).`;
        addIssue({
          id: 'social-og-image-missing',
          severity: 'moderate',
          title: 'og:image is missing',
          explanation: 'An image is available from another tag, so X may show it, but most other platforms read og:image for link cards. Without it they show a blank or generic card.',
          fix: `Add an Open Graph image (1200×630, JPG/PNG/WebP, under 1 MB, absolute URL):\n\n<meta property="og:image" content="${ogImage.url ?? `${origin}/social-card.png`}">\n<meta property="og:image:width" content="${ogImage.width ?? 1200}">\n<meta property="og:image:height" content="${ogImage.height ?? 630}">\n<meta property="og:image:alt" content="Describe the image">`,
          evidence: `og:image tags: none. Fallback used: ${ogImage.source}.`,
        });
      } else {
        imageSummary = `Share image comes from fallback ${ogImage.source}.`;
      }
    } else if (ogImage.source !== ogImage.attempts.find((attempt) => attempt.found)?.source) {
      imageSummary = `Share image loaded from ${ogImage.source}.`;
    }

    const width = ogImage.width;
    const height = ogImage.height;
    const bytes = ogImage.bytes ?? 0;
    const sizeNotes: string[] = [];

    if (width && height) {
      if (width < SOCIAL_IMAGE_MINIMUM.width || height < SOCIAL_IMAGE_MINIMUM.height) {
        imageStatus = 'fail';
        sizeNotes.push(`only ${width}×${height}`);
        addIssue({
          id: 'social-image-small',
          severity: 'moderate',
          title: 'Share image is too small',
          explanation: `The image is ${width}×${height}. Many platforms drop or refuse images smaller than ${SOCIAL_IMAGE_MINIMUM.width}×${SOCIAL_IMAGE_MINIMUM.height} or show a tiny blurry thumbnail.`,
          fix: `Supply a ${SOCIAL_IMAGE_RECOMMENDED.width}×${SOCIAL_IMAGE_RECOMMENDED.height} image (1.91:1) and declare it:\n\n<meta property="og:image" content="${ogImage.url ?? `${origin}/social-card.png`}">\n<meta property="og:image:width" content="${SOCIAL_IMAGE_RECOMMENDED.width}">\n<meta property="og:image:height" content="${SOCIAL_IMAGE_RECOMMENDED.height}">`,
          evidence: `${ogImage.url} is ${width}×${height}.`,
        });
      } else if (width < SOCIAL_IMAGE_RECOMMENDED.width || height < SOCIAL_IMAGE_RECOMMENDED.height) {
        imageStatus = imageStatus === 'pass' ? 'warn' : imageStatus;
        sizeNotes.push(`${width}×${height} is below the 1200×630 recommendation`);
        addIssue({
          id: 'social-image-below-recommended',
          severity: 'minor',
          title: 'Share image is smaller than recommended',
          explanation: `The image is ${width}×${height}. It will display, but large cards look sharper at ${SOCIAL_IMAGE_RECOMMENDED.width}×${SOCIAL_IMAGE_RECOMMENDED.height} and some apps crop or upscale smaller files.`,
          fix: `Export a ${SOCIAL_IMAGE_RECOMMENDED.width}×${SOCIAL_IMAGE_RECOMMENDED.height} version and update the tags:\n\n<meta property="og:image" content="${ogImage.url ?? `${origin}/social-card.png`}">\n<meta property="og:image:width" content="${SOCIAL_IMAGE_RECOMMENDED.width}">\n<meta property="og:image:height" content="${SOCIAL_IMAGE_RECOMMENDED.height}">`,
          evidence: `${width}×${height} (${Math.round((width / height) * 100) / 100}:1).`,
        });
      }
      const ratio = width / height;
      if (ratio < 0.8 || ratio > 2.4) {
        if (imageStatus === 'pass') imageStatus = 'warn';
        sizeNotes.push(`aspect ratio ${Math.round(ratio * 100) / 100}:1 may be cropped`);
        addIssue({
          id: 'social-image-aspect',
          severity: 'minor',
          title: 'Share image aspect ratio may be cropped',
          explanation: `The image is ${width}×${height} (${Math.round(ratio * 100) / 100}:1). Most link cards are designed around 1.91:1 and crop other shapes, which can cut off logos or text.`,
          fix: `Design a ${SOCIAL_IMAGE_RECOMMENDED.width}×${SOCIAL_IMAGE_RECOMMENDED.height} (1.91:1) card with safe margins, and keep a separate square version only if a platform asks for it.`,
          evidence: `${ogImage.url} is ${width}×${height}.`,
        });
      }
    } else {
      sizeNotes.push('dimensions unknown (vector or unsupported header)');
    }

    if (bytes > 5 * 1024 * 1024) {
      imageStatus = 'fail';
      sizeNotes.push(`${formatBytes(bytes)} exceeds 5 MB`);
      addIssue({
        id: 'social-image-huge',
        severity: 'serious',
        title: 'Share image file is too heavy',
        explanation: `The file is ${formatBytes(bytes)}. Several platforms reject or time out on share images above about 5 MB, so cards may show no image at all.`,
        fix: 'Compress the image to well under 1 MB (JPG or WebP at 1200×630 usually lands around 100–300 KB), then update og:image and twitter:image to the new file.',
        evidence: `${ogImage.url} is ${formatBytes(bytes)}.`,
      });
    } else if (bytes > 1024 * 1024) {
      if (imageStatus === 'pass') imageStatus = 'warn';
      sizeNotes.push(`${formatBytes(bytes)} is heavy`);
      addIssue({
        id: 'social-image-heavy',
        severity: 'minor',
        title: 'Share image is heavy',
        explanation: `The image is ${formatBytes(bytes)}. Platforms fetch share images from their own crawlers, and heavy files slow card generation and are more likely to hit size or timeout limits.`,
        fix: 'Compress the image to roughly 100–300 KB at 1200×630 (WebP or JPEG quality ~80). Keep text large and simple.',
        evidence: `${ogImage.url} is ${formatBytes(bytes)}.`,
      });
    }

    if (ogImage.fallbackUsed || !primaryIsOg) {
      imageSummary = `${imageSummary} ${ogImage.width && ogImage.height ? `${ogImage.width}×${ogImage.height}, ` : ''}${formatBytes(bytes)}, from ${ogImage.source}${ogImage.fallbackUsed ? ' (fallback)' : ''}.`;
    } else {
      imageSummary = `${ogImage.width && ogImage.height ? `${ogImage.width}×${ogImage.height}` : 'Dimensions unknown'}, ${formatBytes(bytes)}, from ${ogImage.source}.${sizeNotes.length > 0 ? ` ${sizeNotes.join('; ')}.` : ''}`;
    }
    if (ogImage.fallbackUsed || !primaryIsOg) {
      imageSummary = `${imageSummary}${sizeNotes.length > 0 ? ` Issues: ${sizeNotes.join('; ')}.` : ''}`;
    }
  } else if (!anyImageTag) {
    imageStatus = 'fail';
    imageSummary = 'No og:image, twitter:image or image_src tag was found.';
    addIssue({
      id: 'social-no-image',
      severity: 'serious',
      title: 'No social preview image',
      explanation: 'No share image tag was found. Most chat apps and social networks will show a text-only card or a generic placeholder, which gets far fewer clicks than a visual card.',
      fix: `Create a ${SOCIAL_IMAGE_RECOMMENDED.width}×${SOCIAL_IMAGE_RECOMMENDED.height} share image under 1 MB and reference it with absolute URLs:\n\n<meta property="og:image" content="${origin}/social-card.png">\n<meta property="og:image:width" content="${SOCIAL_IMAGE_RECOMMENDED.width}">\n<meta property="og:image:height" content="${SOCIAL_IMAGE_RECOMMENDED.height}">\n<meta property="og:image:alt" content="Describe the image">\n<meta name="twitter:image" content="${origin}/social-card.png">\n<meta name="twitter:image:alt" content="Describe the image">`,
    });
  } else if (ogImage.status === 'blocked') {
    imageStatus = 'warn';
    imageSummary = 'Share image is on a third-party origin; the request was blocked by default so the scan could not verify it.';
    addIssue({
      id: 'social-image-blocked',
      severity: 'moderate',
      title: 'Share image is on a blocked third-party origin',
      explanation: 'The image tag points at a different origin than the page, and LinkPreview blocks third-party requests by default. Real platforms fetch the image themselves, so it may work in production, but this scan cannot verify its size, format or availability.',
      fix: `Re-run the scan with "Allow third-party requests" switched on to verify it, or self-host the image on the page's own origin:\n\n<meta property="og:image" content="${origin}/social-card.png">`,
      evidence: describeAttempts(ogImage.attempts).slice(0, 3).join('\n'),
    });
  } else {
    imageStatus = 'fail';
    imageSummary = `Share image tags exist, but none could be loaded (${ogImage.note ?? ogImage.status}).`;
    addIssue({
      id: 'social-image-unusable',
      severity: 'serious',
      title: 'Social preview image cannot be loaded',
      explanation: 'Image tags are present, but their URLs failed (missing, not an image, too large or unreachable). Platforms will show a blank or generic card instead of your image.',
      fix: `Check that each image URL is absolute, publicly reachable without cookies, returns HTTP 200 with an image content type, and is ${SOCIAL_IMAGE_RECOMMENDED.width}×${SOCIAL_IMAGE_RECOMMENDED.height} under 1 MB:\n\n<meta property="og:image" content="${origin}/social-card.png">\n<meta name="twitter:image" content="${origin}/social-card.png">`,
      evidence: describeAttempts(ogImage.attempts).slice(0, 5).join('\n'),
    });
  }

  if (ogImage.status === 'ok' && altMissing) {
    if (imageStatus === 'pass') imageStatus = 'warn';
    addIssue({
      id: 'social-image-alt-missing',
      severity: 'minor',
      title: 'Share image has no alt text',
      explanation: 'og:image:alt / twitter:image:alt describe the image for people using screen readers when a card is shown without the picture, and for platforms that display alt text.',
      fix: 'Describe what the share image shows in one short sentence:\n\n<meta property="og:image:alt" content="Short description of the share image">\n<meta name="twitter:image:alt" content="Short description of the share image">',
      evidence: 'No non-empty og:image:alt or twitter:image:alt tag was found.',
    });
  }
  addCheck('share-image', 'Share image', imageStatus, imageSummary, imageDetails);

  // --------------------------------------------------------- X / Twitter card
  {
    const twitterKeys = ['twitter:card', 'twitter:title', 'twitter:description', 'twitter:image', 'twitter:image:alt', 'twitter:site', 'twitter:creator'];
    const present = twitterKeys.filter((key) => Boolean(meta.firstMeta(key)));
    const card = metaValue(meta, 'twitter:card')?.content.trim().toLowerCase() ?? null;
    const validCards = new Set(['summary', 'summary_large_image', 'app', 'player']);
    const details: string[] = [
      `Tags present: ${present.length > 0 ? present.join(', ') : '(none)'}.`,
      `Card type: ${card ?? '(not declared)'}.`,
      `X image: ${xImage.status === 'ok' ? `from ${xImage.source}${xImage.fallbackUsed ? ' (fallback)' : ''}${xImage.fallbackUsed ? '' : ''}` : xImage.note ?? xImage.status}.`,
    ];
    if (meta.firstMeta('twitter:site')) details.push(`Site handle: ${meta.firstMeta('twitter:site')}`);
    if (meta.firstMeta('twitter:creator')) details.push(`Creator handle: ${meta.firstMeta('twitter:creator')}`);

    let status: CheckItem['status'] = 'info';
    let summary = '';
    if (card && !validCards.has(card)) {
      status = 'warn';
      summary = `twitter:card has unknown value “${truncate(card, 40)}”; valid values are summary, summary_large_image, app and player.`;
      addIssue({
        id: 'social-x-card-invalid',
        severity: 'minor',
        title: 'Invalid twitter:card value',
        explanation: 'X only understands a few card types. An unknown value is ignored or treated as a generic summary, so the layout you intended may not appear.',
        fix: 'Use one of the supported card types:\n\n<meta name="twitter:card" content="summary_large_image">\n\nUse "summary" for a small square thumbnail, "summary_large_image" for a wide image, or app/player cards only with the required extra tags.',
        evidence: `<meta name="twitter:card" content="${truncate(card, 60)}">`,
      });
    } else if (present.length === 0) {
      status = primaryIsX || ogUsable.length === 0 ? 'warn' : 'info';
      summary = 'No twitter:* tags; X falls back to Open Graph tags and guesses the card layout.';
      if (primaryIsX || ogUsable.length === 0) {
        addIssue({
          id: 'social-x-tags-missing',
          severity: 'minor',
          title: 'No X / Twitter card tags',
          explanation: 'X can fall back to Open Graph tags, but without twitter:card it guesses between a small summary and a large image card, and twitter:image:alt is missing for accessibility.',
          fix: `Declare the card explicitly:\n\n<meta name="twitter:card" content="summary_large_image">\n<meta name="twitter:title" content="${truncate(raw.title || 'Page title', 70)}">\n<meta name="twitter:description" content="Short summary for X.">\n<meta name="twitter:image" content="${origin}/social-card.png">\n<meta name="twitter:image:alt" content="Describe the image">`,
        });
      }
    } else if (xImage.status !== 'ok') {
      status = 'fail';
      summary = 'X card tags exist but no usable X card image could be loaded.';
    } else if (!card) {
      status = 'warn';
      summary = 'twitter:* tags are present but twitter:card is missing; X will guess the layout.';
      addIssue({
        id: 'social-x-card-missing',
        severity: 'minor',
        title: 'twitter:card is missing',
        explanation: 'Without twitter:card, X guesses between summary and summary_large_image from the image and other tags, so the card may look different from this preview.',
        fix: 'Add the card type that matches your image:\n\n<meta name="twitter:card" content="summary_large_image">',
        evidence: `Other twitter tags present: ${present.join(', ')}.`,
      });
    } else {
      status = 'pass';
      summary = `twitter:card = ${card}; ${present.length} X tag${present.length === 1 ? '' : 's'} present; image from ${xImage.source}${xImage.fallbackUsed ? ' (fallback)' : ''}.`;
    }
    addCheck('x-card', 'X / Twitter card', status, summary, details);
  }

  return { checks, issues };
}

// Re-export the field type loosely so future platform-specific checks can share it without a DOM import.
export type { PreviewField };
