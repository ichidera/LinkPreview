// Consistent report sections: numbered header, title, intro, then content.

import { appendChildren, h, type Child } from '../../dom.js';

export function section(id: string, number: string, title: string, intro: string, ...children: Child[]): HTMLElement {
  const headingId = `${id}-heading`;
  const root = h(
    'section',
    { class: 'report-section', attrs: { id, 'aria-labelledby': headingId } },
    h(
      'header',
      { class: 'section-head' },
      h('span', { class: 'section-eyebrow', text: `Section ${number}` }),
      h('h2', { text: title, attrs: { id: headingId } }),
      h('p', { text: intro }),
    ),
  );
  appendChildren(root, children);
  return root;
}

export function subhead(text: string): HTMLHeadingElement {
  return h('h3', { class: 'subhead', text });
}

