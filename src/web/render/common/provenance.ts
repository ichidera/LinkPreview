// Provenance UI: shows which tag supplied every preview value, what fallback was used,
// which candidates were tried, and how each image was resolved.

import type { Attempt, ImageAttempt, ImageField, PreviewField } from '../../../shared/types.js';
import { h } from '../../dom.js';
import { formatBytes } from '../../format.js';
import { badge, imageStatusLabel, imageStatusTone } from './badges.js';

export type ImageFrame = 'tiny' | 'sm' | 'md' | 'lg' | 'app' | 'app-lg' | 'thumb' | 'wide' | 'pin';

/** Render a resolved image (only data:image URLs become <img>; everything else is a letter placeholder). */
export function imageBox(field: ImageField, frame: ImageFrame, alt = ''): HTMLElement {
  const title = `${field.label}: ${imageStatusLabel(field.status)}${field.note ? ` — ${field.note}` : ''}`;
  const box = h('span', { class: `img-frame img-frame-${frame}`, title });
  if (field.status === 'ok' && typeof field.dataUrl === 'string' && field.dataUrl.startsWith('data:image/')) {
    box.classList.add('is-loaded');
    box.appendChild(h('img', { attrs: { src: field.dataUrl, alt, loading: 'lazy', decoding: 'async' } }));
    return box;
  }
  box.classList.add('is-placeholder', `is-${field.status}`);
  if (alt) {
    box.setAttribute('role', 'img');
    box.setAttribute('aria-label', title);
  } else {
    box.setAttribute('aria-hidden', 'true');
  }
  box.appendChild(h('span', { class: 'img-letter', text: field.placeholderLetter || '?', attrs: { 'aria-hidden': 'true' } }));
  box.appendChild(h('span', { class: 'img-status', text: imageStatusLabel(field.status), attrs: { 'aria-hidden': 'true' } }));
  return box;
}

interface AttemptLike {
  source: string;
  found: boolean;
  note?: string;
  url?: string;
}

function attemptsList(attempts: AttemptLike[] | Attempt[] | ImageAttempt[], ariaLabel = 'Sources tried in order'): HTMLElement {
  const list = h('ul', { class: 'attempts', attrs: { 'aria-label': ariaLabel } });
  for (const raw of attempts as AttemptLike[]) {
    const item = h(
      'li',
      { class: `attempt ${raw.found ? 'is-found' : 'is-missed'}` },
      h('span', { class: 'attempt-mark', text: raw.found ? '✓' : '–', attrs: { 'aria-hidden': 'true' } }),
      h('span', { class: 'sr-only', text: raw.found ? 'found: ' : 'not found: ' }),
      h('span', { class: 'attempt-source', text: raw.source }),
    );
    if (raw.url) item.appendChild(h('span', { class: 'attempt-url', text: raw.url }));
    if (raw.note) item.appendChild(h('span', { class: 'attempt-note', text: `(${raw.note})` }));
    list.appendChild(item);
  }
  return list;
}

/** One text field: value, source tag, fallback/generated state, and every attempted source. */
export function fieldProvenance(field: PreviewField): HTMLElement {
  const detail = h('div', { class: 'prov-detail' });
  detail.appendChild(h('div', { class: `prov-value${field.value === null ? ' is-empty' : ''}`, text: field.value ?? 'Not set' }));

  const meta = h('div', { class: 'prov-meta' });
  if (field.source) {
    meta.appendChild(h('span', { class: 'prov-source' }, 'Source: ', h('code', { text: field.source })));
  } else {
    meta.appendChild(h('span', { class: 'prov-source is-empty', text: 'No source value found' }));
  }
  if (field.generated) {
    meta.appendChild(badge('generated fallback', 'info', 'Generated locally by LinkPreview because no page tag supplied this value.'));
  } else if (field.fallbackUsed) {
    meta.appendChild(badge('fallback used', 'warn', 'The first-choice source was missing or empty, so a later fallback supplied this value.'));
  } else if (field.value !== null) {
    meta.appendChild(badge('first choice', 'neutral', 'This value came from the first source LinkPreview tried.'));
  }
  detail.appendChild(meta);

  if (field.note) detail.appendChild(h('div', { class: 'prov-note', text: field.note }));
  if (field.attempts.length > 0) detail.appendChild(attemptsList(field.attempts));
  return h('div', { class: 'prov-row' }, h('div', { class: 'prov-label', text: field.label }), detail);
}

/** One resolved image: status, source, dimensions, URL and every candidate attempted. */
export function imageProvenance(field: ImageField): HTMLElement {
  const ok = field.status === 'ok';
  const detail = h('div', { class: 'prov-detail' });
  detail.appendChild(
    h('div', {
      class: `prov-value${ok ? '' : ' is-empty'}`,
      text: ok ? (field.source ?? 'Image resolved') : `No image — ${imageStatusLabel(field.status).toLowerCase()}`,
    }),
  );

  const meta = h('div', { class: 'prov-meta' });
  if (field.source) meta.appendChild(h('span', { class: 'prov-source' }, 'Source: ', h('code', { text: field.source })));
  meta.appendChild(badge(imageStatusLabel(field.status), imageStatusTone(field.status)));
  if (field.fallbackUsed) {
    meta.appendChild(badge('fallback used', 'warn', 'The first-choice candidate could not be used, so a later candidate supplied this image.'));
  }
  if (field.width && field.height) meta.appendChild(h('span', { text: `${field.width}×${field.height}` }));
  if (field.bytes !== null) meta.appendChild(h('span', { text: formatBytes(field.bytes) }));
  if (field.contentType) meta.appendChild(h('span', { text: field.contentType.replace(/^image\//, '').toUpperCase() }));
  detail.appendChild(meta);

  if (field.url) {
    detail.appendChild(h('div', { class: 'prov-note' }, 'Resolved URL: ', h('code', { text: field.url })));
  }
  if (field.note) detail.appendChild(h('div', { class: 'prov-note', text: field.note }));
  if (field.attempts.length > 0) detail.appendChild(attemptsList(field.attempts, 'Image sources tried in order'));
  return h('div', { class: 'prov-row' }, h('div', { class: 'prov-label', text: field.label }), detail);
}

export interface ProvenancePanelOptions {
  title?: string;
  fields?: PreviewField[];
  images?: ImageField[];
  open?: boolean;
}

/** Collapsible panel listing provenance for a preview's fields and images. Open by default. */
export function provenancePanel(options: ProvenancePanelOptions): HTMLElement {
  const fields = options.fields ?? [];
  const images = options.images ?? [];
  const parts: string[] = [];
  if (fields.length > 0) parts.push(`${fields.length} value${fields.length === 1 ? '' : 's'}`);
  if (images.length > 0) parts.push(`${images.length} image${images.length === 1 ? '' : 's'}`);

  const details = h('details', {
    class: 'prov-panel',
    attrs: { ...(options.open !== false ? { open: true } : {}) },
  });
  details.appendChild(
    h(
      'summary',
      { class: 'prov-summary' },
      h('span', { class: 'prov-summary-title', text: options.title ?? 'Where these values came from' }),
      h('span', { class: 'prov-summary-meta', text: parts.join(' · ') || 'no values' }),
    ),
  );
  const content = h('div', { class: 'prov-content' });
  for (const field of fields) content.appendChild(fieldProvenance(field));
  for (const image of images) content.appendChild(imageProvenance(image));
  details.appendChild(content);
  return details;
}
