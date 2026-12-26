// Manual checklist: tasks the local scan cannot verify and that need a human or real device.

import type { ScanReport } from '../../../shared/types.js';
import { h } from '../../dom.js';
import { section } from '../common/section.js';

export function renderChecklistSection(report: ScanReport): HTMLElement {
  const groups = report.manualChecklist.map((group, groupIndex) => {
    const list = h('ul', { class: 'checklist-items' });
    group.items.forEach((item, itemIndex) => {
      const checkbox = h('input', {
        attrs: {
          type: 'checkbox',
          'data-manual-check': `${groupIndex + 1}.${itemIndex + 1}`,
        },
      });
      list.appendChild(
        h('li', null, h('label', { class: 'manual-item' }, checkbox, h('span', { text: item }))),
      );
    });
    return h(
      'div',
      { class: 'checklist-group' },
      h('h3', { text: group.title }),
      list,
    );
  });

  return section(
    'checklist',
    '09',
    'Manual checklist',
    'Things a local scan cannot verify. Tick items off as you check them on real devices, search consoles and the platforms’ own debuggers. Ticks are not saved.',
    h('div', { class: 'checklist-grid' }, ...groups),
  );
}
