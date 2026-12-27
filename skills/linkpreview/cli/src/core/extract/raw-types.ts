export interface RawMetaTag {
  name: string | null;
  property: string | null;
  itemprop: string | null;
  httpEquiv: string | null;
  charset: string | null;
  content: string;
  media: string | null;
}

export interface RawLinkTag {
  rel: string;
  hrefAttr: string;
  absHref: string;
  hreflang: string | null;
  type: string | null;
  sizes: string | null;
  media: string | null;
  title: string | null;
  as: string | null;
}

export interface RawHeading {
  level: number;
  text: string;
}

export interface RawImage {
  /** Resolved source the browser would load (currentSrc, else src). */
  src: string;
  srcAttr: string;
  currentSrc: string;
  srcset: string;
  alt: string | null;
  hasAlt: boolean;
  widthAttr: number | null;
  heightAttr: number | null;
  loading: string | null;
  decoding: string | null;
  fetchpriority: string | null;
  naturalWidth: number;
  naturalHeight: number;
  renderedWidth: number;
  renderedHeight: number;
  displayed: boolean;
  inViewport: boolean;
  bytes: number | null;
  lazyLoaded: boolean;
}

export interface RawAnchor {
  hrefAttr: string;
  href: string;
  hasHref: boolean;
  /** Approximate accessible name (text, then aria-label, title, image alt). */
  text: string;
  rel: string;
  target: string;
  download: boolean;
  displayed: boolean;
}

export interface RawFormControl {
  tag: string;
  type: string;
  name: string;
  id: string;
  hasLabel: boolean;
  ariaLabel: string;
  placeholder: string;
  displayed: boolean;
}

export interface RawIframe {
  src: string;
  title: string;
}

export interface RawJsonLd {
  text: string;
  truncated: boolean;
}

export interface RawFontFace {
  family: string;
  weight: string;
  style: string;
  display: string;
}

export interface RawFocusRule {
  selector: string;
}

export interface RawResourceHint {
  rel: string;
  href: string;
}

export interface RawPerfResource {
  name: string;
  initiatorType: string;
  transferSize: number;
  encodedBodySize: number;
  duration: number;
}

export interface RawFontEntry {
  family: string;
  weight: string;
  style: string;
  status: string;
}

export interface RawNavigationTiming {
  ttfbMs: number;
  domContentLoadedMs: number;
  loadMs: number;
  transferBytes: number;
}

export interface RawPageData {
  url: string;
  title: string;
  titleTagCount: number;
  lang: string;
  dir: string;
  charset: string;
  doctype: string | null;
  baseHref: string;
  viewportMeta: string | null;
  metas: RawMetaTag[];
  metaTotal: number;
  links: RawLinkTag[];
  linkTotal: number;
  headings: RawHeading[];
  headingTotal: number;
  semantic: Record<string, number>;
  mainCount: number;
  skipLinks: string[];
  images: RawImage[];
  imageTotal: number;
  imagesOmitted: number;
  anchors: RawAnchor[];
  anchorTotal: number;
  anchorsOmitted: number;
  forms: RawFormControl[];
  formTotal: number;
  formOmitted: number;
  iframes: RawIframe[];
  iframeTotal: number;
  buttonTotal: number;
  unnamedButtons: number;
  unnamedButtonSamples: string[];
  scriptSrcs: string[];
  inlineScriptCount: number;
  stylesheetHrefs: string[];
  inlineStyleCount: number;
  jsonLd: RawJsonLd[];
  paragraphs: string[];
  bodyTextLength: number;
  bodyTextSample: string;
  fontFaces: RawFontFace[];
  focusSuppressions: RawFocusRule[];
  resourceHints: RawResourceHint[];
  inaccessibleStylesheets: number;
  perf: {
    navigation: RawNavigationTiming | null;
    fcpMs: number | null;
    resources: RawPerfResource[];
    resourceTotal: number;
    fonts: RawFontEntry[];
    lcpMs: number | null;
    cls: number | null;
    longTaskMs: number | null;
  };
}
