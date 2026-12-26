/** Accept only compact, plain CSS colour values; the UI re-validates with CSS.supports. */
export function safeCssColor(value: string | null | undefined): string | null {
  const trimmed = (value ?? '').trim();
  if (!trimmed || trimmed.length > 60) return null;
  if (/[<>"'`;{}\\]/.test(trimmed)) return null;
  if (/^#[0-9a-f]{3,8}$/i.test(trimmed)) return trimmed;
  if (/^[a-zA-Z]{3,24}$/.test(trimmed)) return trimmed;
  if (/^(rgb|rgba|hsl|hsla|hwb|lab|lch|oklab|oklch|color)\([0-9a-zA-Z.%,\s/+-]+\)$/i.test(trimmed)) return trimmed;
  return null;
}

export function placeholderLetterFor(host: string): string {
  const match = /[a-z0-9]/i.exec(host.replace(/^www\./i, ''));
  return (match?.[0] ?? '?').toUpperCase();
}
