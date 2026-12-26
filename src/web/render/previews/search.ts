// Simulated Google and Bing result snippets on desktop and mobile, with provenance.

import type { ScanReport, SearchResultPreview } from '../../../shared/types.js';
import { h } from '../../dom.js';
import { badge } from '../common/badges.js';
import { imageBox, provenancePanel } from '../common/provenance.js';
import { section } from '../common/section.js';

type SearchEngineId = 'google' | 'bing';
type SearchDevice = 'desktop' | 'mobile';

const DEVICE_CAPTION: Record<SearchDevice, string> = {
  desktop: 'Desktop result',
  mobile: 'Mobile result',
};

function searchMock(result: SearchResultPreview, engine: SearchEngineId, device: SearchDevice): HTMLElement {
  const description = result.description.value;
  const surface = h(
    'div',
    { class: 'search-surface' },
    h(
      'div',
      { class: 'search-site' },
      imageBox(result.favicon, 'sm'),
      h(
        'div',
        { class: 'search-site-text' },
        h('span', { class: 'search-site-name', text: result.siteName.value ?? result.url.value ?? '' }),
        h('span', { class: 'search-breadcrumb', text: result.breadcrumb }),
      ),
    ),
    h('div', { class: 'search-title', text: result.title.value ?? 'Untitled page' }),
    h('div', {
      class: `search-desc${description ? '' : ' is-empty'}`,
      text: description ?? 'No meta description found — search engines would generate a snippet from page content.',
    }),
  );
  return h(
    'figure',
    { class: `search-mock search-mock-${device} engine-${engine}` },
    h('figcaption', { class: 'mock-caption', text: DEVICE_CAPTION[device] }),
    surface,
  );
}

function searchEngineCard(id: SearchEngineId, name: string, result: SearchResultPreview): HTMLElement {
  const head = h('div', { class: 'search-engine-head' }, h('h3', { text: name }));
  head.appendChild(
    result.noindex
      ? badge('noindex — likely hidden from results', 'warn')
      : badge('indexable (no noindex directive seen)', 'good'),
  );
  return h(
    'div',
    { class: `search-engine engine-${id}` },
    head,
    h('div', { class: 'search-devices' }, searchMock(result, id, 'desktop'), searchMock(result, id, 'mobile')),
    provenancePanel({
      title: `Where these ${name} values came from`,
      fields: [result.title, result.description, result.siteName, result.url],
      images: [result.favicon],
    }),
  );
}

export function renderSearchSection(report: ScanReport): HTMLElement {
  const { google, bing } = report.previews.search.results;
  return section(
    'search',
    '04',
    'Search results',
    'Simulated Google and Bing result snippets on desktop and mobile. Both engines read the same extracted values; layouts are local approximations, not live search results.',
    h('div', { class: 'stack' }, searchEngineCard('google', 'Google', google), searchEngineCard('bing', 'Bing', bing)),
  );
}
