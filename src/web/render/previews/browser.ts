// Browser chrome mockups in light and dark mode: active tab, bookmark, pinned tab,
// address bar and theme colour, each paired with its provenance.

import type { BrowserPreview, ScanReport, ThemeColorPreview } from '../../../shared/types.js';
import { h, setBackground, setColor } from '../../dom.js';
import { badge } from '../common/badges.js';
import { readableTextColor } from '../common/contrast.js';
import { imageBox, provenancePanel } from '../common/provenance.js';
import { section } from '../common/section.js';
import { swatch } from '../common/swatch.js';

type Scheme = 'light' | 'dark';

const SCHEME_LABEL: Record<Scheme, string> = { light: 'Light mode', dark: 'Dark mode' };
const DEFAULT_CHROME: Record<Scheme, string> = { light: '#e8edf6', dark: '#2a2e3c' };
const DEFAULT_INK: Record<Scheme, string> = { light: '#182136', dark: '#f1f5f9' };

function tabTitleText(browser: BrowserPreview): string {
  return browser.tabTitle.value ?? browser.addressBar.url.value ?? 'New tab';
}

function browserWindow(browser: BrowserPreview, scheme: Scheme, theme: ThemeColorPreview): HTMLElement {
  const windowEl = h('div', { class: `browser-window scheme-${scheme}` });

  const tabs = h('div', { class: 'browser-tabs' });
  if (theme.cssColor) {
    setBackground(tabs, theme.cssColor, DEFAULT_CHROME[scheme]);
    setColor(tabs, readableTextColor(theme.cssColor, DEFAULT_INK[scheme]));
  }
  tabs.appendChild(
    h(
      'span',
      { class: 'browser-dots', attrs: { 'aria-hidden': 'true' } },
      h('span', { class: 'browser-dot' }),
      h('span', { class: 'browser-dot' }),
      h('span', { class: 'browser-dot' }),
    ),
  );
  tabs.appendChild(
    h(
      'span',
      { class: 'browser-tab is-active' },
      imageBox(browser.favicon, 'tiny'),
      h('span', { class: 'browser-tab-title', text: tabTitleText(browser) }),
      h('span', { class: 'browser-tab-close', text: '×', attrs: { 'aria-hidden': 'true' } }),
    ),
  );
  tabs.appendChild(h('span', { class: 'browser-tab browser-tab-ghost', text: 'New tab', attrs: { 'aria-hidden': 'true' } }));
  windowEl.appendChild(tabs);

  windowEl.appendChild(
    h(
      'div',
      { class: 'browser-toolbar' },
      h('span', { class: 'browser-nav-btn', text: '←', attrs: { 'aria-hidden': 'true' } }),
      h('span', { class: 'browser-nav-btn', text: '→', attrs: { 'aria-hidden': 'true' } }),
      h('span', { class: 'browser-nav-btn', text: '⟳', attrs: { 'aria-hidden': 'true' } }),
      h(
        'div',
        { class: 'browser-address', title: browser.addressBar.lockLabel },
        h('span', {
          class: `lock-icon${browser.addressBar.secure ? '' : ' is-insecure'}`,
          attrs: { 'aria-hidden': 'true' },
        }),
        h('span', { class: 'browser-url', text: browser.addressBar.url.value ?? '' }),
      ),
    ),
  );

  windowEl.appendChild(
    h(
      'div',
      { class: 'browser-bookmarks' },
      h(
        'span',
        { class: 'bookmark-item' },
        imageBox(browser.favicon, 'tiny'),
        h('span', { class: 'bookmark-title', text: browser.bookmarkTitle.value ?? '' }),
      ),
      h('span', { class: 'browser-bookmarks-hint', text: 'Bookmarks', attrs: { 'aria-hidden': 'true' } }),
    ),
  );

  return windowEl;
}

function themeToken(theme: ThemeColorPreview, scheme: Scheme): HTMLElement {
  const label = scheme === 'light' ? 'Theme colour (light)' : 'Theme colour (dark)';
  const token = h('div', { class: 'theme-token' }, swatch(theme.cssColor), h('strong', { text: label }));
  if (theme.cssColor) {
    token.appendChild(h('code', { text: theme.cssColor }));
    if (theme.color.generated) token.appendChild(badge('generated fallback', 'info'));
    else if (theme.color.fallbackUsed) token.appendChild(badge('fallback used', 'warn'));
  } else if (theme.color.value) {
    token.appendChild(h('span', { text: `Invalid or unsupported CSS colour: ${theme.color.value}` }));
  } else {
    token.appendChild(h('span', { text: 'None declared for this scheme' }));
  }
  return token;
}

function browserCard(browser: BrowserPreview, scheme: Scheme, theme: ThemeColorPreview): HTMLElement {
  const card = h('article', { class: 'mock-card browser-card', attrs: { 'data-scheme': scheme } });
  card.appendChild(
    h(
      'header',
      { class: 'mock-card-head' },
      h('h3', { class: 'mock-card-title', text: SCHEME_LABEL[scheme] }),
      h('span', { class: 'mock-card-sub', text: 'Simulated browser chrome' }),
    ),
  );
  card.appendChild(browserWindow(browser, scheme, theme));

  card.appendChild(
    h(
      'p',
      { class: 'browser-caption' },
      h('span', {
        class: `lock-icon${browser.addressBar.secure ? '' : ' is-insecure'}`,
        attrs: { 'aria-hidden': 'true' },
      }),
      h('span', { text: `Address bar: ${browser.addressBar.lockLabel}` }),
    ),
  );

  const strip = h('div', { class: 'pinned-strip' });
  if (theme.cssColor) {
    setBackground(strip, theme.cssColor, DEFAULT_CHROME[scheme]);
    setColor(strip, readableTextColor(theme.cssColor, DEFAULT_INK[scheme]));
  }
  strip.appendChild(h('span', { class: 'pinned-tab' }, imageBox(browser.favicon, 'tiny')));
  strip.appendChild(h('span', { class: 'pinned-tab pinned-tab-ghost', text: '+', attrs: { 'aria-hidden': 'true' } }));
  card.appendChild(
    h(
      'div',
      { class: `pinned-row scheme-${scheme}` },
      h('span', { class: 'pinned-row-label', text: 'Pinned tab · label shown on hover' }),
      strip,
      h('span', { class: 'pinned-tooltip', text: browser.pinnedTitle.value ?? '' }),
    ),
  );

  card.appendChild(themeToken(theme, scheme));
  return card;
}

export function renderBrowserSection(report: ScanReport): HTMLElement {
  const browser = report.previews.browser;
  return section(
    'browser',
    '02',
    'Browser previews',
    'Tab title, bookmark title, pinned tab, address bar and theme colour in light and dark browser chrome. Each value lists the tag that supplied it and every fallback tried before it.',
    h(
      'div',
      { class: 'browser-grid' },
      browserCard(browser, 'light', browser.themeColor.light),
      browserCard(browser, 'dark', browser.themeColor.dark),
    ),
    provenancePanel({
      title: 'Where the browser preview values came from',
      fields: [
        browser.tabTitle,
        browser.bookmarkTitle,
        browser.pinnedTitle,
        browser.addressBar.url,
        browser.themeColor.light.color,
        browser.themeColor.dark.color,
      ],
      images: [browser.favicon],
    }),
  );
}
