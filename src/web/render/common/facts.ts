// Term/value pairs rendered as <dt>/<dd> inside the responsive .fact-grid.

import { h, type Child } from '../../dom.js';

export function fact(term: string, value: Child, options: { wide?: boolean } = {}): HTMLElement {
  return h(
    'div',
    { class: `fact${options.wide ? ' fact-wide' : ''}` },
    h('dt', { text: term }),
    h('dd', null, value),
  );
}

export function factGrid(...items: Child[]): HTMLDListElement {
  return h('dl', { class: 'fact-grid' }, ...items);
}
