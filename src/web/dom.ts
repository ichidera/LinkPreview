// Tiny DOM helpers. Everything from a scan report is inserted with textContent or DOM APIs,
// never with innerHTML, so scanned markup can never execute in this UI.

export type Child = Node | string | number | null | undefined | false | Child[];

export interface Props {
  class?: string;
  text?: string;
  title?: string;
  attrs?: Record<string, string | number | boolean | null | undefined>;
  data?: Record<string, string>;
  on?: { [K in keyof HTMLElementEventMap]?: (event: HTMLElementEventMap[K]) => void };
}

export function appendChildren(parent: Node, children: Child[]): void {
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    if (Array.isArray(child)) appendChildren(parent, child);
    else if (child instanceof Node) parent.appendChild(child);
    else parent.appendChild(document.createTextNode(String(child)));
  }
}

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props | null = null, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props) {
    if (props.class) el.className = props.class;
    if (props.text !== undefined) el.textContent = props.text;
    if (props.title !== undefined) el.title = props.title;
    if (props.attrs) {
      for (const [name, value] of Object.entries(props.attrs)) {
        if (value === null || value === undefined || value === false) continue;
        el.setAttribute(name, value === true ? '' : String(value));
      }
    }
    if (props.data) {
      for (const [name, value] of Object.entries(props.data)) el.dataset[name] = value;
    }
    if (props.on) {
      for (const [event, handler] of Object.entries(props.on)) {
        if (typeof handler === 'function') el.addEventListener(event, handler as EventListener);
      }
    }
  }
  appendChildren(el, children);
  return el;
}

export function clear(el: Element): void {
  while (el.firstChild) el.removeChild(el.firstChild);
}

/** Re-validate a server-supplied colour in the browser before putting it in a style property. */
export function safeColor(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 60) return null;
  try {
    return typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('color', trimmed) ? trimmed : null;
  } catch {
    return null;
  }
}

export function setBackground(el: HTMLElement, color: string | null | undefined, fallback: string): void {
  const safe = safeColor(color) ?? fallback;
  el.style.backgroundColor = safe;
}

export function setColor(el: HTMLElement, color: string | null | undefined): void {
  const safe = safeColor(color);
  if (safe) el.style.color = safe;
}
