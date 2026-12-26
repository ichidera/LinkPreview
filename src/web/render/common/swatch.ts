// A small colour chip. Colours must already be validated (safeCssColor/safeColor) or null.

import { h, setBackground } from '../../dom.js';

export function swatch(color: string | null, large = false): HTMLSpanElement {
  const el = h('span', {
    class: `swatch${large ? ' swatch-lg' : ''}${color ? '' : ' is-empty'}`,
    attrs: { 'aria-hidden': 'true' },
  });
  if (color) setBackground(el, color, '#ffffff');
  return el;
}
