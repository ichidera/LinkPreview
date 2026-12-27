import type { Page } from 'playwright';

export interface ContrastViolation {
  text: string;
  tag: string;
  color: string;
  background: string;
  ratio: number;
  required: number;
  fontSize: number;
  fontWeight: number;
}

export interface ContrastResult {
  checked: number;
  violations: ContrastViolation[];
  violationsCapped: boolean;
  skippedGradients: number;
  skippedColors: number;
  truncated: boolean;
}

export interface TouchViolation {
  tag: string;
  label: string;
  width: number;
  height: number;
}

export interface A11yData {
  contrast: ContrastResult;
  touch: {
    total: number;
    below24: TouchViolation[];
    below44: TouchViolation[];
    below24Count: number;
    below44Count: number;
  };
  focusables: number;
  positiveTabindex: { count: number; samples: string[] };
  clickableNonInteractive: { count: number; samples: string[] };
  anchorsWithoutHref: number;
}

export interface FocusStep {
  tag: string;
  label: string;
  visible: boolean;
  outline: string;
  boxShadow: string;
}

export interface FocusProbeResult {
  tested: FocusStep[];
  invisibleCount: number;
  focusableCount: number;
  note: string | null;
}

/** Run at the phone viewport: text contrast and touch target measurements. */
export async function collectA11yData(page: Page): Promise<A11yData> {
  return page.evaluate(collectInPage);
}

/* Serialized into Chromium; must remain self-contained. */
async function collectInPage(): Promise<A11yData> {
  const norm = (value: string | null | undefined, max: number): string => {
    const text = (value ?? '').replace(/\s+/g, ' ').trim();
    return text.length > max ? `${text.slice(0, max - 1)}…` : text;
  };
  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = 1;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  const parseColor = (input: string): [number, number, number, number] | null => {
    const value = input.trim().toLowerCase();
    if (!value || value === 'transparent') return [0, 0, 0, 0];
    const rgb = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+%?))?\s*\)$/.exec(value);
    if (rgb) {
      const alphaRaw = rgb[4];
      let alpha = 1;
      if (alphaRaw !== undefined) alpha = alphaRaw.endsWith('%') ? Number.parseFloat(alphaRaw) / 100 : Number.parseFloat(alphaRaw);
      return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3]), Math.max(0, Math.min(1, alpha))];
    }
    const hex = /^#([0-9a-f]{3,8})$/.exec(value);
    if (hex && [3, 4, 6, 8].includes(hex[1]!.length)) {
      const h = hex[1]!;
      if (h.length <= 4) {
        return [parseInt(h[0]! + h[0]!, 16), parseInt(h[1]! + h[1]!, 16), parseInt(h[2]! + h[2]!, 16), h.length === 4 ? parseInt(h[3]! + h[3]!, 16) / 255 : 1];
      }
      return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1];
    }
    if (!ctx) return null;
    ctx.fillStyle = '#010203';
    ctx.fillStyle = input;
    const normalized = String(ctx.fillStyle).toLowerCase();
    if (normalized === value) return null;
    if (normalized.startsWith('#') || normalized.startsWith('rgb')) return parseColor(normalized);
    return null;
  };

  const composite = (top: [number, number, number, number], bottom: [number, number, number, number]): [number, number, number, number] => {
    const a = top[3] + bottom[3] * (1 - top[3]);
    if (a <= 0) return [255, 255, 255, 1];
    return [
      (top[0] * top[3] + bottom[0] * bottom[3] * (1 - top[3])) / a,
      (top[1] * top[3] + bottom[1] * bottom[3] * (1 - top[3])) / a,
      (top[2] * top[3] + bottom[2] * bottom[3] * (1 - top[3])) / a,
      a,
    ];
  };

  const luminance = (rgb: [number, number, number, number]): number => {
    const channel = (c: number): number => {
      const s = c / 255;
      return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2]);
  };

  const toHex = (rgb: [number, number, number, number]): string =>
    `#${[rgb[0], rgb[1], rgb[2]].map((c) => Math.round(Math.max(0, Math.min(255, c))).toString(16).padStart(2, '0')).join('')}`;

  const describeTag = (el: Element): string => {
    const tag = el.tagName.toLowerCase();
    const id = el.id ? `#${el.id}` : '';
    const cls = typeof el.className === 'string' && el.className.trim() ? `.${el.className.trim().split(/\s+/).slice(0, 2).join('.')}` : '';
    return `${tag}${id}${cls}`.slice(0, 60);
  };

  // ---------- Contrast ----------
  const MAX_TEXT_NODES = 1200;
  const MAX_CHECKED = 350;
  const MAX_VIOLATIONS = 25;
  const violations: ContrastViolation[] = [];
  let violationCount = 0;
  let checked = 0;
  let skippedGradients = 0;
  let skippedColors = 0;
  let truncated = false;

  if (document.body) {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let nodesSeen = 0;
    let node = walker.nextNode();
    while (node) {
      nodesSeen += 1;
      if (nodesSeen > MAX_TEXT_NODES || checked >= MAX_CHECKED) {
        truncated = true;
        break;
      }
      const text = norm(node.nodeValue, 80);
      if (text.length === 0 || !/[\p{L}\p{N}]/u.test(text)) {
        node = walker.nextNode();
        continue;
      }
      const el = node.parentElement;
      if (!el) {
        node = walker.nextNode();
        continue;
      }
      const tag = el.tagName.toLowerCase();
      if (['script', 'style', 'noscript', 'option', 'select', 'textarea', 'template', 'title'].includes(tag)) {
        node = walker.nextNode();
        continue;
      }
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      if (rect.width <= 1 || rect.height <= 1 || style.visibility === 'hidden' || style.visibility === 'collapse' || style.display === 'none') {
        node = walker.nextNode();
        continue;
      }
      const disabled = el.closest('[disabled], [aria-disabled="true"]');
      if (disabled) {
        node = walker.nextNode();
        continue;
      }
      const color = parseColor(style.color);
      if (!color) {
        skippedColors += 1;
        node = walker.nextNode();
        continue;
      }
      if (color[3] === 0) {
        node = walker.nextNode();
        continue;
      }

      // Collect background layers from the element up to the root.
      const layers: [number, number, number, number][] = [];
      let uncertain = false;
      let current: Element | null = el;
      while (current) {
        const cs = getComputedStyle(current);
        if (cs.backgroundImage && cs.backgroundImage !== 'none') uncertain = true;
        const opacity = Number.parseFloat(cs.opacity);
        if (Number.isFinite(opacity) && opacity < 0.999) uncertain = true;
        const bg = parseColor(cs.backgroundColor);
        if (bg && bg[3] > 0) {
          layers.push(bg);
          if (bg[3] >= 0.999) break;
        }
        current = current.parentElement;
      }
      if (uncertain) {
        skippedGradients += 1;
        node = walker.nextNode();
        continue;
      }
      let background: [number, number, number, number] = [255, 255, 255, 1];
      for (let i = layers.length - 1; i >= 0; i -= 1) background = composite(layers[i]!, background);
      const foreground = composite([color[0], color[1], color[2], color[3]], background);

      const fontSize = Number.parseFloat(style.fontSize) || 16;
      const weightRaw = style.fontWeight;
      const weight = weightRaw === 'bold' ? 700 : weightRaw === 'normal' ? 400 : Number.parseInt(weightRaw, 10) || 400;
      const large = fontSize >= 24 || (fontSize >= 18.66 && weight >= 700);
      const required = large ? 3 : 4.5;
      const l1 = luminance(foreground);
      const l2 = luminance(background);
      const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      checked += 1;
      if (ratio + 0.01 < required) {
        violationCount += 1;
        if (violations.length < MAX_VIOLATIONS) {
          violations.push({
            text,
            tag: describeTag(el),
            color: toHex(foreground),
            background: toHex(background),
            ratio: Math.round(ratio * 100) / 100,
            required,
            fontSize: Math.round(fontSize * 10) / 10,
            fontWeight: weight,
          });
        }
      }
      node = walker.nextNode();
    }
  }

  // ---------- Touch targets and focusable/static keyboard facts ----------
  const isVisible = (el: Element): boolean => {
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    const cs = getComputedStyle(el);
    return cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity) > 0;
  };
  const accessibleName = (el: Element): string => {
    const aria = norm(el.getAttribute('aria-label'), 60);
    if (aria) return aria;
    const labelledBy = el.getAttribute('aria-labelledby');
    if (labelledBy) {
      const text = labelledBy
        .split(/\s+/)
        .map((id) => document.getElementById(id)?.textContent ?? '')
        .join(' ');
      if (norm(text, 60)) return norm(text, 60);
    }
    if (el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA') {
      const control = el as HTMLInputElement;
      const value = control.type === 'submit' || control.type === 'button' ? control.value : '';
      if (value) return norm(value, 60);
    }
    const text = norm((el as HTMLElement).innerText || el.textContent, 60);
    if (text) return text;
    return norm(el.getAttribute('title') || el.getAttribute('name') || el.getAttribute('placeholder') || el.getAttribute('alt'), 60);
  };

  const below24: TouchViolation[] = [];
  const below44: TouchViolation[] = [];
  let below24Count = 0;
  let below44Count = 0;
  let touchTotal = 0;
  const interactiveSelector =
    'a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="link"], [role="tab"], [role="checkbox"], [role="radio"], [role="switch"], [tabindex]:not([tabindex="-1"])';
  const interactiveEls = Array.from(new Set(Array.from(document.querySelectorAll(interactiveSelector))));
  for (const el of interactiveEls) {
    if (!isVisible(el)) continue;
    if ((el as HTMLButtonElement).disabled === true || el.getAttribute('aria-disabled') === 'true') continue;
    const cs = getComputedStyle(el);
    let rect = el.getBoundingClientRect();
    // Inline links inside running text are exempt from WCAG 2.5.8.
    if (el.tagName === 'A' && cs.display === 'inline' && el.closest('p, li, td, th, dd, label, span, figcaption')) continue;
    // A checkbox/radio's label extends its clickable area.
    if (el.tagName === 'INPUT' && ['checkbox', 'radio'].includes((el as HTMLInputElement).type)) {
      const labels = Array.from((el as HTMLInputElement).labels ?? []);
      for (const label of labels) {
        const lr = label.getBoundingClientRect();
        if (lr.width <= 0 || lr.height <= 0) continue;
        const left = Math.min(rect.left, lr.left);
        const top = Math.min(rect.top, lr.top);
        const right = Math.max(rect.right, lr.right);
        const bottom = Math.max(rect.bottom, lr.bottom);
        rect = new DOMRect(left, top, right - left, bottom - top);
      }
    }
    touchTotal += 1;
    const width = Math.round(rect.width * 10) / 10;
    const height = Math.round(rect.height * 10) / 10;
    const violation: TouchViolation = {
      tag: describeTag(el),
      label: accessibleName(el) || '(no name)',
      width,
      height,
    };
    if (width < 24 || height < 24) {
      below24Count += 1;
      if (below24.length < 12) below24.push(violation);
    } else if (width < 44 || height < 44) {
      below44Count += 1;
      if (below44.length < 12) below44.push(violation);
    }
  }

  const positiveTabindex = { count: 0, samples: [] as string[] };
  for (const el of Array.from(document.querySelectorAll('[tabindex]'))) {
    const value = Number.parseInt(el.getAttribute('tabindex') ?? '', 10);
    if (Number.isFinite(value) && value > 0) {
      positiveTabindex.count += 1;
      if (positiveTabindex.samples.length < 6) positiveTabindex.samples.push(`${describeTag(el)} (tabindex=${value})`);
    }
  }

  const clickableNonInteractive = { count: 0, samples: [] as string[] };
  const nativeInteractive = new Set(['A', 'BUTTON', 'INPUT', 'SELECT', 'TEXTAREA', 'SUMMARY', 'DETAILS', 'AUDIO', 'VIDEO', 'IFRAME']);
  const seenProblem = new Set<Element>();
  const noteProblem = (el: Element, reason: string): void => {
    if (seenProblem.has(el)) return;
    seenProblem.add(el);
    clickableNonInteractive.count += 1;
    if (clickableNonInteractive.samples.length < 8) clickableNonInteractive.samples.push(`${describeTag(el)} ${reason}`);
  };
  for (const el of Array.from(document.querySelectorAll('[onclick], [role="button"], [role="link"]'))) {
    if (!isVisible(el)) continue;
    const isNative = nativeInteractive.has(el.tagName) || (el.tagName === 'A' && el.hasAttribute('href'));
    if (isNative) continue;
    const tabindex = Number.parseInt(el.getAttribute('tabindex') ?? '', 10);
    const reachable = Number.isFinite(tabindex) && tabindex >= 0;
    if (el.hasAttribute('onclick') && !reachable) {
      noteProblem(el, 'has onclick but no tabindex/role');
    } else if ((el.getAttribute('role') === 'button' || el.getAttribute('role') === 'link') && !reachable) {
      noteProblem(el, `has role="${el.getAttribute('role')}" but is not keyboard focusable`);
    }
  }

  let anchorsWithoutHref = 0;
  for (const el of Array.from(document.querySelectorAll('a:not([href])'))) {
    if (isVisible(el)) anchorsWithoutHref += 1;
  }

  const focusableSelector =
    'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';
  let focusables = 0;
  for (const el of Array.from(document.querySelectorAll(focusableSelector))) {
    if (isVisible(el)) focusables += 1;
  }

  return {
    contrast: {
      checked,
      violations,
      violationsCapped: violationCount > MAX_VIOLATIONS,
      skippedGradients,
      skippedColors,
      truncated,
    },
    touch: {
      total: touchTotal,
      below24,
      below44,
      below24Count,
      below44Count,
    },
    focusables,
    positiveTabindex,
    clickableNonInteractive,
    anchorsWithoutHref,
  };
}

/** Press Tab up to six times and check whether each focused element gets a visible focus style. */
export async function probeFocusVisible(page: Page): Promise<FocusProbeResult> {
  const setup = await page.evaluate(() => {
    const selector =
      'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';
    const isVisible = (el: Element): boolean => {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return false;
      const cs = getComputedStyle(el);
      return cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity) > 0;
    };
    const win = window as unknown as {
      __lpFocusMap?: WeakMap<Element, Record<string, string>>;
      __lpFocusCount?: number;
    };
    const map = new WeakMap<Element, Record<string, string>>();
    let count = 0;
    for (const el of Array.from(document.querySelectorAll(selector))) {
      if (!isVisible(el)) continue;
      count += 1;
      if (count > 200) break;
      const cs = getComputedStyle(el);
      map.set(el, {
        outlineStyle: cs.outlineStyle,
        outlineWidth: cs.outlineWidth,
        boxShadow: cs.boxShadow,
        backgroundColor: cs.backgroundColor,
        borderTopColor: cs.borderTopColor,
        borderTopWidth: cs.borderTopWidth,
        borderTopStyle: cs.borderTopStyle,
        color: cs.color,
        textDecorationLine: cs.textDecorationLine,
      });
    }
    win.__lpFocusMap = map;
    win.__lpFocusCount = count;
    const active = document.activeElement;
    if (active && active !== document.body && typeof (active as HTMLElement).blur === 'function') {
      (active as HTMLElement).blur();
    }
    return { count };
  });

  const result: FocusProbeResult = { tested: [], invisibleCount: 0, focusableCount: setup.count, note: null };
  if (setup.count === 0) {
    result.note = 'No visible keyboard-focusable elements were found.';
    return result;
  }

  const seen = new Set<string>();
  for (let index = 0; index < 6; index += 1) {
    await page.keyboard.press('Tab');
    await page.waitForTimeout(45);
    const step = await page.evaluate(() => {
      const win = window as unknown as {
        __lpFocusMap?: WeakMap<Element, Record<string, string>>;
      };
      const el = document.activeElement;
      if (!el || el === document.body || el === document.documentElement) return { done: true as const };
      const norm = (value: string | null | undefined, max: number): string => {
        const text = (value ?? '').replace(/\s+/g, ' ').trim();
        return text.length > max ? `${text.slice(0, max - 1)}…` : text;
      };
      const tag = el.tagName.toLowerCase();
      if (tag === 'iframe' || tag === 'frame') {
        return { done: false as const, iframe: true, key: 'iframe', tag, label: '(iframe)', visible: true, outline: getComputedStyle(el).outline, boxShadow: 'none' };
      }
      const cs = getComputedStyle(el);
      const before = win.__lpFocusMap?.get(el) ?? null;
      const outlineWidth = Number.parseFloat(cs.outlineWidth) || 0;
      const hasOutline = cs.outlineStyle !== 'none' && outlineWidth > 0 && /visible|auto|solid|dashed|dotted|double|groove|ridge|inset|outset/.test(cs.outlineStyle);
      const hasNewShadow = cs.boxShadow !== 'none' && (!before || cs.boxShadow !== before.boxShadow);
      const props = ['outlineStyle', 'outlineWidth', 'boxShadow', 'backgroundColor', 'borderTopColor', 'borderTopWidth', 'borderTopStyle', 'color', 'textDecorationLine'];
      const changed = before ? props.some((prop) => String(cs[prop as keyof CSSStyleDeclaration]) !== before[prop]) : false;
      const visible = hasOutline || hasNewShadow || changed;
      const label = norm(
        el.getAttribute('aria-label') || (el as HTMLElement).innerText || el.getAttribute('title') || el.getAttribute('name') || '',
        48,
      );
      const idPart = el.id ? `#${el.id}` : '';
      return {
        done: false as const,
        iframe: false,
        key: `${tag}${idPart}|${label}`,
        tag,
        label: label || '(no name)',
        visible,
        outline: `${cs.outlineStyle} ${cs.outlineWidth}`.trim(),
        boxShadow: cs.boxShadow === 'none' ? 'none' : 'set',
      };
    });
    if (step.done) break;
    if (seen.has(step.key)) break;
    seen.add(step.key);
    result.tested.push({ tag: step.tag, label: step.label, visible: step.visible, outline: step.outline, boxShadow: step.boxShadow });
    if (!step.visible) result.invisibleCount += 1;
    if (step.iframe) {
      result.note = 'Tab focus moved into an iframe; focus indicators inside frames are not inspected.';
      break;
    }
  }
  if (result.tested.length === 0) result.note = 'Pressing Tab did not move focus to a page element.';
  return result;
}
