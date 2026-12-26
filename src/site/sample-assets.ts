// Built-in sample images for the static GitHub Pages playground, generated as inline SVG data URLs.
// Keeping them as data URLs means the playground never fetches an image or contacts a host.

export interface SampleImage {
  dataUrl: string;
  width: number;
  height: number;
  bytes: number;
  contentType: string;
}

const SAMPLE_SHARE_WIDTH = 1200;
const SAMPLE_SHARE_HEIGHT = 630;
const SAMPLE_ICON_WIDTH = 512;
const SAMPLE_ICON_HEIGHT = 512;
const SVG_CONTENT_TYPE = 'image/svg+xml';

function svgDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function svgBytes(svg: string): number {
  return new TextEncoder().encode(svg).length;
}

const SAMPLE_SHARE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="${SAMPLE_SHARE_WIDTH}" height="${SAMPLE_SHARE_HEIGHT}" viewBox="0 0 ${SAMPLE_SHARE_WIDTH} ${SAMPLE_SHARE_HEIGHT}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#0f1c42"/>
      <stop offset="0.55" stop-color="#1f41ad"/>
      <stop offset="1" stop-color="#2f7fc4"/>
    </linearGradient>
    <linearGradient id="card" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#ffffff"/>
      <stop offset="1" stop-color="#e8efff"/>
    </linearGradient>
    <linearGradient id="thumb" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#3f6bf0"/>
      <stop offset="0.6" stop-color="#2c56d6"/>
      <stop offset="1" stop-color="#25a18e"/>
    </linearGradient>
  </defs>
  <rect width="${SAMPLE_SHARE_WIDTH}" height="${SAMPLE_SHARE_HEIGHT}" fill="url(#bg)"/>
  <circle cx="1080" cy="80" r="230" fill="#65a8ff" opacity="0.18"/>
  <circle cx="110" cy="590" r="200" fill="#59d3c2" opacity="0.14"/>
  <g transform="translate(84 86)">
    <rect width="72" height="72" rx="20" fill="#2c56d6"/>
    <rect x="20" y="20" width="32" height="32" rx="9" fill="none" stroke="#ffffff" stroke-width="5"/>
    <circle cx="51" cy="51" r="6" fill="#9fe3ff" stroke="#1f3fa8" stroke-width="2.5"/>
  </g>
  <text x="176" y="118" font-family="system-ui, -apple-system, 'Segoe UI', Arial, sans-serif" font-size="34" font-weight="700" fill="#dbe7ff">LinkPreview</text>
  <text x="176" y="154" font-family="system-ui, -apple-system, 'Segoe UI', Arial, sans-serif" font-size="22" fill="#a9c0f5">Local link preview &amp; page inspector</text>
  <text x="84" y="300" font-family="system-ui, -apple-system, 'Segoe UI', Arial, sans-serif" font-size="62" font-weight="800" fill="#ffffff">See how any link looks</text>
  <text x="84" y="376" font-family="system-ui, -apple-system, 'Segoe UI', Arial, sans-serif" font-size="62" font-weight="800" fill="#ffffff">before you share it.</text>
  <text x="84" y="448" font-family="system-ui, -apple-system, 'Segoe UI', Arial, sans-serif" font-size="27" fill="#c9d9ff">Browser tabs · search results · social cards</text>
  <text x="84" y="490" font-family="system-ui, -apple-system, 'Segoe UI', Arial, sans-serif" font-size="27" fill="#c9d9ff">Icons &amp; PWAs · checks · screenshots</text>
  <g transform="translate(84 544)">
    <rect width="292" height="50" rx="25" fill="#0c1738" opacity="0.55"/>
    <circle cx="30" cy="25" r="7" fill="#55d28b"/>
    <text x="48" y="32" font-family="system-ui, -apple-system, 'Segoe UI', Arial, sans-serif" font-size="20" font-weight="600" fill="#e8f0ff">Runs locally · no telemetry</text>
  </g>
  <g transform="translate(884 236) rotate(4)">
    <rect width="252" height="308" rx="24" fill="#06112e" opacity="0.35"/>
    <rect x="10" y="10" width="232" height="288" rx="18" fill="url(#card)"/>
    <circle cx="34" cy="38" r="5" fill="#9fb2d8"/>
    <circle cx="52" cy="38" r="5" fill="#9fb2d8"/>
    <circle cx="70" cy="38" r="5" fill="#9fb2d8"/>
    <rect x="28" y="60" width="196" height="26" rx="8" fill="#dfe8fb"/>
    <rect x="40" y="69" width="12" height="8" rx="2" fill="#2c56d6"/>
    <rect x="62" y="69" width="118" height="8" rx="4" fill="#8296be"/>
    <rect x="28" y="102" width="196" height="120" rx="12" fill="url(#thumb)"/>
    <rect x="46" y="130" width="72" height="12" rx="6" fill="#ffffff" opacity="0.9"/>
    <rect x="46" y="152" width="112" height="8" rx="4" fill="#ffffff" opacity="0.6"/>
    <rect x="28" y="240" width="140" height="12" rx="6" fill="#2a3a62"/>
    <rect x="28" y="262" width="184" height="8" rx="4" fill="#b5c3e0"/>
    <rect x="28" y="278" width="120" height="8" rx="4" fill="#b5c3e0"/>
  </g>
</svg>`;

const SAMPLE_ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="${SAMPLE_ICON_WIDTH}" height="${SAMPLE_ICON_HEIGHT}" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#3f6bf0"/>
      <stop offset="1" stop-color="#1f3fa8"/>
    </linearGradient>
  </defs>
  <rect width="512" height="512" rx="116" fill="url(#g)"/>
  <rect x="124" y="124" width="216" height="216" rx="66" fill="none" stroke="#ffffff" stroke-width="40"/>
  <circle cx="366" cy="366" r="36" fill="#9fe3ff" stroke="#1f3fa8" stroke-width="20"/>
</svg>`;

export const SAMPLE_SHARE_IMAGE: SampleImage = {
  dataUrl: svgDataUrl(SAMPLE_SHARE_SVG),
  width: SAMPLE_SHARE_WIDTH,
  height: SAMPLE_SHARE_HEIGHT,
  bytes: svgBytes(SAMPLE_SHARE_SVG),
  contentType: SVG_CONTENT_TYPE,
};

export const SAMPLE_ICON_IMAGE: SampleImage = {
  dataUrl: svgDataUrl(SAMPLE_ICON_SVG),
  width: SAMPLE_ICON_WIDTH,
  height: SAMPLE_ICON_HEIGHT,
  bytes: svgBytes(SAMPLE_ICON_SVG),
  contentType: SVG_CONTENT_TYPE,
};
