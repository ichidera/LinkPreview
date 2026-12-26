// Icons, web app manifest, installability notes and simulated PWA install / splash screens.

import type { ImageField, ManifestSummary, ScanReport } from '../../../shared/types.js';
import { h, safeColor, setBackground, setColor } from '../../dom.js';
import { formatBytes } from '../../format.js';
import { badge, imageStatusLabel, imageStatusTone, type BadgeTone } from '../common/badges.js';
import { readableTextColor } from '../common/contrast.js';
import { fact, factGrid } from '../common/facts.js';
import { imageBox, imageProvenance, provenancePanel, type ImageFrame } from '../common/provenance.js';
import { section, subhead } from '../common/section.js';
import { swatch } from '../common/swatch.js';

const NOT_DECLARED = 'Not declared';
const DEFAULT_SCREEN_BG = '#f4f6fb';
const DEFAULT_SCREEN_INK = '#182136';
const DEFAULT_SPLASH_BG = '#1f2937';

function muted(value: string): HTMLSpanElement {
  return h('span', { class: 'muted-value', text: value });
}

function colorValue(value: string | null): HTMLElement {
  if (!value) return muted(NOT_DECLARED);
  const valid = safeColor(value);
  const wrap = h('span', { class: 'swatch-line' }, swatch(valid), h('code', { text: value }));
  if (!valid) wrap.appendChild(muted('(not a valid CSS colour)'));
  return wrap;
}

function iconCard(field: ImageField, title: string, subtitle: string, frame: ImageFrame): HTMLElement {
  const meta = h('div', { class: 'icon-meta' }, badge(imageStatusLabel(field.status), imageStatusTone(field.status)));
  if (field.status === 'ok') {
    if (field.width && field.height) meta.appendChild(h('span', { text: `${field.width}×${field.height}` }));
    if (field.bytes !== null) meta.appendChild(h('span', { text: formatBytes(field.bytes) }));
    if (field.contentType) meta.appendChild(h('span', { text: field.contentType.replace(/^image\//, '').toUpperCase() }));
  }
  return h(
    'article',
    { class: 'icon-card' },
    h('div', { class: 'icon-visual' }, imageBox(field, frame, `${title} preview`)),
    h(
      'div',
      { class: 'icon-info' },
      h('h4', { text: title }),
      h('p', { class: 'icon-sub', text: subtitle }),
      meta,
    ),
    h('div', { class: 'image-prov' }, imageProvenance(field)),
  );
}

function manifestBadge(manifest: ManifestSummary): HTMLSpanElement {
  const map: Record<ManifestSummary['status'], { label: string; tone: BadgeTone }> = {
    ok: { label: 'Manifest loaded', tone: 'good' },
    missing: { label: 'No manifest linked', tone: 'warn' },
    blocked: { label: 'Manifest blocked', tone: 'warn' },
    invalid: { label: 'Invalid manifest', tone: 'bad' },
    error: { label: 'Manifest failed to load', tone: 'bad' },
  };
  const info = map[manifest.status];
  return badge(info.label, info.tone);
}

function manifestIconsTable(manifest: ManifestSummary): HTMLElement {
  const head = h(
    'tr',
    null,
    h('th', { text: 'Source' }),
    h('th', { text: 'Sizes' }),
    h('th', { text: 'Purpose' }),
    h('th', { text: 'Type' }),
    h('th', { text: 'URL' }),
  );
  const body = h('tbody');
  for (const icon of manifest.icons) {
    body.appendChild(
      h(
        'tr',
        null,
        h('td', { text: icon.label }),
        h('td', { text: icon.sizes || 'any' }),
        h('td', { text: icon.purpose || 'any' }),
        h('td', { text: icon.type || '—' }),
        h('td', null, h('code', { text: icon.absUrl })),
      ),
    );
  }
  return h('div', { class: 'table-wrap' }, h('table', { class: 'data-table' }, h('thead', null, head), body));
}

function manifestCard(manifest: ManifestSummary): HTMLElement {
  const head = h('div', { class: 'manifest-head' }, manifestBadge(manifest));
  if (manifest.sourceLabel) head.appendChild(h('code', { text: manifest.sourceLabel }));
  if (manifest.url) head.appendChild(h('code', { text: manifest.url }));
  if (manifest.error) head.appendChild(h('span', { text: manifest.error }));

  const body = h('div', { class: 'manifest-body' });
  if (manifest.status === 'ok') {
    body.appendChild(
      factGrid(
        fact('Name', manifest.name ?? muted(NOT_DECLARED)),
        fact('Short name', manifest.shortName ?? muted(NOT_DECLARED)),
        fact('Start URL', manifest.startUrl ? h('code', { text: manifest.startUrl }) : muted(NOT_DECLARED)),
        fact('Display', manifest.display ?? muted(NOT_DECLARED)),
        fact('Theme colour', colorValue(manifest.themeColor)),
        fact('Background colour', colorValue(manifest.backgroundColor)),
      ),
    );
    body.appendChild(
      h(
        'div',
        { class: 'manifest-flags' },
        manifest.has192 ? badge('192px+ icon declared', 'good') : badge('No 192px icon', 'warn'),
        manifest.has512 ? badge('512px+ icon declared', 'good') : badge('No 512px icon', 'warn'),
        manifest.hasMaskable ? badge('Maskable icon declared', 'good') : badge('No maskable icon', 'info'),
      ),
    );
    body.appendChild(h('p', { class: 'manifest-icons-title', text: `Manifest icons (${manifest.icons.length})` }));
    if (manifest.icons.length === 0) {
      body.appendChild(h('p', { class: 'subhead-note', text: 'The manifest lists no icons.' }));
    } else {
      body.appendChild(manifestIconsTable(manifest));
    }
  } else {
    body.appendChild(
      h('p', {
        class: 'subhead-note',
        text: manifest.linked
          ? 'The manifest link could not be used, so the PWA previews fall back to page tags and generated defaults.'
          : 'No <link rel="manifest"> was found, so the PWA previews fall back to page tags and generated defaults.',
      }),
    );
  }
  return h('div', { class: 'manifest-card' }, head, body);
}

function pwaInstallMock(report: ScanReport): HTMLElement {
  const pwa = report.previews.icons.pwa;
  const themeColor = safeColor(pwa.install.themeColor.value);
  const background = safeColor(pwa.install.background.value);

  const top = h('div', { class: 'pwa-install-top', text: 'Add to Home screen' });
  if (themeColor) {
    setBackground(top, themeColor, DEFAULT_SPLASH_BG);
    setColor(top, readableTextColor(themeColor, '#ffffff'));
  } else {
    setBackground(top, DEFAULT_SPLASH_BG, DEFAULT_SPLASH_BG);
    setColor(top, '#ffffff');
  }

  const screen = h('div', { class: 'phone-screen' });
  if (background) {
    setBackground(screen, background, DEFAULT_SCREEN_BG);
    setColor(screen, readableTextColor(background, DEFAULT_SCREEN_INK));
  }
  screen.appendChild(top);

  const facts = h('dl', { class: 'pwa-facts' });
  facts.appendChild(h('div', { class: 'pwa-fact' }, h('dt', { text: 'Display' }), h('dd', { text: pwa.install.display.value ?? 'browser' })));
  facts.appendChild(
    h(
      'div',
      { class: 'pwa-fact' },
      h('dt', { text: 'Theme colour' }),
      h('dd', null, swatch(themeColor), h('code', { text: pwa.install.themeColor.value ?? 'not set' })),
    ),
  );
  facts.appendChild(
    h(
      'div',
      { class: 'pwa-fact' },
      h('dt', { text: 'Background' }),
      h('dd', null, swatch(background), h('code', { text: pwa.install.background.value ?? 'not set' })),
    ),
  );

  const buttonBackground = themeColor ?? '#2c56d6';
  const installButton = h('span', { class: 'pwa-install-btn', text: 'Install app' });
  setBackground(installButton, buttonBackground, '#2c56d6');
  setColor(installButton, readableTextColor(buttonBackground, '#ffffff'));

  const body = h(
    'div',
    { class: 'pwa-install-body' },
    imageBox(pwa.install.icon, 'app', `${pwa.install.name.value ?? 'App'} install icon`),
    h('strong', { class: 'pwa-app-name', text: pwa.install.name.value ?? report.target.host }),
    h('span', { class: 'pwa-app-host', text: report.target.host }),
    facts,
    installButton,
    h('span', { class: 'pwa-app-host', text: 'Simulated prompt — not a real browser dialog' }),
  );
  screen.appendChild(body);

  return h('figure', { class: 'pwa-demo' }, h('div', { class: 'phone-frame' }, screen), h('figcaption', { text: 'Simulated Android install prompt' }));
}

function pwaSplashMock(report: ScanReport): HTMLElement {
  const pwa = report.previews.icons.pwa;
  const background = safeColor(pwa.splash.background.value) ?? DEFAULT_SPLASH_BG;
  const screen = h('div', { class: 'phone-screen pwa-splash' });
  setBackground(screen, background, DEFAULT_SPLASH_BG);
  setColor(screen, readableTextColor(background, '#ffffff'));
  screen.appendChild(imageBox(pwa.splash.icon, 'app-lg', `${pwa.splash.name.value ?? 'App'} splash icon`));
  screen.appendChild(h('strong', { class: 'pwa-splash-name', text: pwa.splash.name.value ?? report.target.host }));
  screen.appendChild(h('span', { class: 'pwa-splash-host', text: report.target.host }));
  return h('figure', { class: 'pwa-demo' }, h('div', { class: 'phone-frame' }, screen), h('figcaption', { text: 'Simulated splash screen' }));
}

export function renderIconsSection(report: ScanReport): HTMLElement {
  const icons = report.previews.icons;
  const manifest = icons.manifest;
  const pwa = icons.pwa;

  const installNotice = h('div', { class: `notice ${pwa.installable ? 'notice-good' : 'notice-warn'}` });
  installNotice.appendChild(
    h('p', {
      class: 'notice-title',
      text: pwa.installable ? 'Likely installable (local heuristic)' : 'Not installable from the automatic signals',
    }),
  );
  const notes = h('ul');
  for (const note of pwa.installNotes) notes.appendChild(h('li', { text: note }));
  installNotice.appendChild(notes);

  return section(
    'icons',
    '03',
    'Icons & PWA',
    'Favicon, iOS touch icon, Android home-screen icon and splash icon as resolved from page tags and the web app manifest, followed by the manifest summary and simulated install and splash screens.',
    subhead('Icons'),
    h(
      'div',
      { class: 'icon-grid' },
      iconCard(icons.favicon, 'Favicon', 'Browser tab and bookmarks', 'lg'),
      iconCard(icons.appleTouch, 'iOS home screen icon', 'Apple touch icon', 'app'),
      iconCard(icons.android, 'Android home screen icon', 'Manifest icon or touch icon', 'app'),
      iconCard(icons.splashIcon, 'PWA splash icon', 'Largest manifest icon', 'app-lg'),
    ),
    subhead('Web app manifest'),
    manifestCard(manifest),
    subhead('Install & splash previews'),
    installNotice,
    h('div', { class: 'pwa-grid' }, pwaInstallMock(report), pwaSplashMock(report)),
    provenancePanel({
      title: 'Where the PWA preview values came from',
      fields: [
        pwa.install.name,
        pwa.install.themeColor,
        pwa.install.background,
        pwa.install.display,
        pwa.splash.name,
        pwa.splash.background,
      ],
      images: [pwa.install.icon, pwa.splash.icon],
    }),
  );
}
