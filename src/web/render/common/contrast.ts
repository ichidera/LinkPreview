// Picks dark or light text for an arbitrary theme colour so mockup labels stay readable.
// Uses the browser's own colour parser via getComputedStyle, so any validated CSS colour works.

const DARK_INK = [17, 24, 39] as const;
const WHITE: [number, number, number] = [255, 255, 255];

let probe: HTMLSpanElement | null = null;

function probeElement(): HTMLSpanElement {
  if (!probe) {
    probe = document.createElement('span');
    probe.className = 'sr-only';
    probe.setAttribute('aria-hidden', 'true');
  }
  if (!probe.isConnected) document.body.appendChild(probe);
  return probe;
}

function parseRgb(value: string): [number, number, number] | null {
  const match = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(value);
  if (!match) return null;
  const r = Number(match[1]);
  const g = Number(match[2]);
  const b = Number(match[3]);
  if (![r, g, b].every((channel) => Number.isFinite(channel))) return null;
  return [r, g, b];
}

function channelLuminance(channel: number): number {
  const srgb = channel / 255;
  return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
}

function relativeLuminance(rgb: readonly [number, number, number]): number {
  return 0.2126 * channelLuminance(rgb[0]) + 0.7152 * channelLuminance(rgb[1]) + 0.0722 * channelLuminance(rgb[2]);
}

function contrastRatio(a: number, b: number): number {
  const lighter = Math.max(a, b);
  const darker = Math.min(a, b);
  return (lighter + 0.05) / (darker + 0.05);
}

/** Return '#ffffff' or '#111827' (or the caller's fallback when the colour cannot be resolved). */
export function readableTextColor(backgroundColor: string | null | undefined, fallback: string): string {
  if (!backgroundColor) return fallback;
  try {
    const el = probeElement();
    el.style.color = backgroundColor;
    const computed = getComputedStyle(el).color;
    el.style.color = '';
    const rgb = parseRgb(computed);
    if (!rgb) return fallback;
    const background = relativeLuminance(rgb);
    const onWhite = contrastRatio(background, relativeLuminance(WHITE));
    const onDark = contrastRatio(background, relativeLuminance(DARK_INK));
    return onWhite >= onDark ? '#ffffff' : '#111827';
  } catch {
    return fallback;
  }
}
