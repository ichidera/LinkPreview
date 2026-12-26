// Page screenshots at phone, tablet and desktop sizes in light and dark schemes, with a dialog lightbox.

import type { ScanReport, Screenshot } from '../../../shared/types.js';
import { h, type Child } from '../../dom.js';
import { formatBytes } from '../../format.js';
import { section, subhead } from '../common/section.js';

const DEVICE_ORDER: Screenshot['device'][] = ['desktop', 'tablet', 'phone'];

const DEVICE_TITLE: Record<Screenshot['device'], string> = {
  desktop: 'Desktop · 1440 × 900 viewport',
  tablet: 'Tablet · 820 × 1180 viewport',
  phone: 'Phone · 390 × 844 viewport',
};

function openLightbox(shot: Screenshot): void {
  const dialog = document.getElementById('lightbox');
  const image = document.getElementById('lightbox-image');
  const caption = document.getElementById('lightbox-caption');
  if (!(dialog instanceof HTMLDialogElement) || !(image instanceof HTMLImageElement) || !caption) return;
  if (!shot.dataUrl.startsWith('data:image/') || typeof dialog.showModal !== 'function') return;
  image.src = shot.dataUrl;
  image.alt = `Screenshot: ${shot.label}`;
  caption.textContent = shot.label;
  if (!dialog.open) dialog.showModal();
}

function shotCard(shot: Screenshot, host: string): HTMLElement {
  const frame = h('div', { class: 'shot-frame' });
  if (shot.dataUrl.startsWith('data:image/')) {
    frame.appendChild(
      h('img', {
        attrs: {
          src: shot.dataUrl,
          alt: `Screenshot of ${host} — ${shot.label}`,
          width: shot.width,
          height: shot.height,
          loading: 'lazy',
          decoding: 'async',
        },
      }),
    );
  } else {
    frame.appendChild(h('p', { class: 'empty-state', text: 'Screenshot image unavailable.' }));
  }

  const enlarge = h('button', {
    class: 'btn btn-ghost btn-sm',
    text: 'Enlarge',
    attrs: { type: 'button', 'data-export-remove': '', 'aria-label': `Enlarge screenshot: ${shot.label}` },
  });
  enlarge.addEventListener('click', () => openLightbox(shot));

  return h(
    'figure',
    { class: `shot-card shot-${shot.device}`, attrs: { 'data-shot-id': shot.id } },
    h(
      'figcaption',
      { class: 'shot-head' },
      h('h4', { class: 'shot-title', text: shot.label }),
      h('span', { class: 'chip', text: `prefers-color-scheme: ${shot.colorScheme}` }),
    ),
    frame,
    h(
      'div',
      { class: 'shot-meta' },
      h('span', { text: `${shot.width}×${shot.height} px · ${formatBytes(shot.bytes)}` }),
      enlarge,
    ),
  );
}

export function renderScreenshotsSection(report: ScanReport): HTMLElement {
  const intro =
    'Viewport captures of the loaded page at phone, tablet and desktop sizes in light and dark colour schemes. Only the first viewport is captured, so sticky headers and lazy-loaded content may differ from a full scroll.';
  if (report.screenshots.length === 0) {
    return section(
      'screenshots',
      '06',
      'Screenshots',
      intro,
      h('p', {
        class: 'empty-state',
        text: 'No screenshots were captured for this scan. Check the warnings above — a long scan can run out of its time budget before captures finish.',
      }),
    );
  }

  const content: Child[] = [];
  for (const device of DEVICE_ORDER) {
    const shots = report.screenshots.filter((shot) => shot.device === device);
    if (shots.length === 0) continue;
    content.push(subhead(DEVICE_TITLE[device]));
    content.push(h('div', { class: 'shot-grid' }, ...shots.map((shot) => shotCard(shot, report.target.host))));
  }
  return section('screenshots', '06', 'Screenshots', intro, content);
}
