// Browser entry point for the static GitHub Pages site: copy buttons, preview tabs and the
// client-side playground. Everything is rendered from values in this tab; nothing is fetched.

import type { ScanReport } from '../shared/types.js';
import { copyText } from '../web/clipboard.js';
import { renderBrowserSection } from '../web/render/previews/browser.js';
import { renderIconsSection } from '../web/render/previews/icons.js';
import { renderSearchSection } from '../web/render/previews/search.js';
import { renderSocialSection } from '../web/render/previews/social.js';
import {
  DEFAULT_PLAYGROUND_INPUT,
  buildPlaygroundReport,
  parsePlaygroundUrl,
  type PlaygroundImage,
  type PlaygroundInput,
} from './playground.js';

type TextFieldKey = 'url' | 'title' | 'description' | 'siteName' | 'themeColor' | 'themeColorDark' | 'backgroundColor';
type PreviewKind = 'browser' | 'icons' | 'search' | 'social';
type UploadKind = 'share' | 'icon';
type StatusTone = 'neutral' | 'error';

interface TextFieldSpec {
  key: TextFieldKey;
  inputId: string;
}

interface UploadBinding {
  reset(): void;
}

const TEXT_FIELD_SPECS: TextFieldSpec[] = [
  { key: 'url', inputId: 'pg-url' },
  { key: 'title', inputId: 'pg-title' },
  { key: 'description', inputId: 'pg-description' },
  { key: 'siteName', inputId: 'pg-site-name' },
  { key: 'themeColor', inputId: 'pg-theme-color' },
  { key: 'themeColorDark', inputId: 'pg-theme-dark' },
  { key: 'backgroundColor', inputId: 'pg-bg-color' },
];

const PREVIEW_RENDERERS: Record<PreviewKind, (report: ScanReport) => HTMLElement> = {
  browser: renderBrowserSection,
  icons: renderIconsSection,
  search: renderSearchSection,
  social: renderSocialSection,
};

const UPLOAD_TYPES = new Map<string, string>([
  ['image/png', 'PNG'],
  ['image/jpeg', 'JPEG'],
  ['image/webp', 'WebP'],
  ['image/gif', 'GIF'],
  ['image/avif', 'AVIF'],
]);
const UPLOAD_TYPES_LABEL = Array.from(UPLOAD_TYPES.values()).join(', ');
const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
const MAX_UPLOAD_MB = MAX_UPLOAD_BYTES / (1024 * 1024);
const COPY_FEEDBACK_MS = 1800;
const URL_HINT_DEFAULT = 'Scheme-less addresses are tried over https:// first. Nothing is fetched in this playground.';
const URL_HINT_INVALID = 'That does not look like a valid http(s) URL — the example URL is shown instead.';

function requireElement<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Missing required element: ${selector}`);
  return element;
}

let state: PlaygroundInput = { ...DEFAULT_PLAYGROUND_INPUT };
let frameHandle = 0;

const form = requireElement<HTMLFormElement>('#pg-form');
const urlInput = requireElement<HTMLInputElement>('#pg-url');
const urlHint = requireElement<HTMLElement>('#pg-url-hint');
const textFields = TEXT_FIELD_SPECS.map((spec) => ({
  key: spec.key,
  element: requireElement<HTMLInputElement | HTMLTextAreaElement>(`#${spec.inputId}`),
}));

function syncStateFromInputs(): void {
  for (const field of textFields) state[field.key] = field.element.value;
}

function applyStateToInputs(): void {
  for (const field of textFields) field.element.value = state[field.key];
  setUrlHint(parsePlaygroundUrl(state.url).invalid);
}

function setUrlHint(invalid: boolean): void {
  urlHint.textContent = invalid ? URL_HINT_INVALID : URL_HINT_DEFAULT;
  urlHint.classList.toggle('is-error', invalid);
  if (invalid) urlInput.setAttribute('aria-invalid', 'true');
  else urlInput.removeAttribute('aria-invalid');
}

function setUploadStatus(element: HTMLElement, message: string, tone: StatusTone = 'neutral'): void {
  element.textContent = message;
  element.classList.toggle('is-error', tone === 'error');
}

function renderPreviews(): void {
  frameHandle = 0;
  const report = buildPlaygroundReport(state);
  for (const kind of Object.keys(PREVIEW_RENDERERS) as PreviewKind[]) {
    const panel = requireElement<HTMLElement>(`[data-pg-panel="${kind}"]`);
    panel.replaceChildren(PREVIEW_RENDERERS[kind](report));
    for (const details of panel.querySelectorAll<HTMLDetailsElement>('.prov-panel')) details.open = false;
  }
}

function scheduleRender(): void {
  if (frameHandle !== 0) return;
  frameHandle = window.requestAnimationFrame(renderPreviews);
}

function renderNow(): void {
  if (frameHandle !== 0) {
    window.cancelAnimationFrame(frameHandle);
    frameHandle = 0;
  }
  renderPreviews();
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Unexpected file reader result'));
    };
    reader.onerror = () => reject(reader.error ?? new Error('Could not read file'));
    reader.readAsDataURL(file);
  });
}

function readImageSize(dataUrl: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      if (image.naturalWidth > 0 && image.naturalHeight > 0) {
        resolve({ width: image.naturalWidth, height: image.naturalHeight });
      } else {
        reject(new Error('Image has no dimensions'));
      }
    };
    image.onerror = () => reject(new Error('Image could not be decoded'));
    image.src = dataUrl;
  });
}

function validateUpload(file: File): string | null {
  if (!UPLOAD_TYPES.has(file.type)) return `Unsupported image type. Choose a ${UPLOAD_TYPES_LABEL} file.`;
  if (file.size > MAX_UPLOAD_BYTES) return `That image is larger than ${MAX_UPLOAD_MB} MB. Choose a smaller file.`;
  if (file.size === 0) return 'That file is empty. Choose another image.';
  return null;
}

function bindUpload(kind: UploadKind): UploadBinding {
  const inputId = kind === 'share' ? '#pg-share-image' : '#pg-icon';
  const statusId = kind === 'share' ? '#pg-share-image-status' : '#pg-icon-status';
  const input = requireElement<HTMLInputElement>(inputId);
  const status = requireElement<HTMLElement>(statusId);
  const defaultMessage =
    kind === 'share' ? 'Using the built-in sample share image.' : 'Using the built-in sample icon (512 × 512).';
  let requestToken = 0;

  setUploadStatus(status, defaultMessage);

  input.addEventListener('change', () => {
    const file = input.files?.[0];
    if (!file) return;
    const token = ++requestToken;
    const problem = validateUpload(file);
    if (problem) {
      input.value = '';
      setUploadStatus(status, problem, 'error');
      return;
    }
    setUploadStatus(status, `Reading ${file.name}…`);
    void (async () => {
      try {
        const dataUrl = await readFileAsDataUrl(file);
        const size = await readImageSize(dataUrl);
        if (token !== requestToken) return;
        const image: PlaygroundImage = {
          dataUrl,
          width: size.width,
          height: size.height,
          bytes: file.size,
          contentType: file.type,
          kind: 'upload',
        };
        if (kind === 'share') state.shareImage = image;
        else state.icon = image;
        setUploadStatus(status, `Using ${file.name} (${size.width}×${size.height}). It stays in this browser tab.`);
        scheduleRender();
      } catch {
        if (token !== requestToken) return;
        input.value = '';
        setUploadStatus(status, 'That file could not be read as an image. The previous image is still in use.', 'error');
      }
    })();
  });

  return {
    reset(): void {
      requestToken += 1;
      input.value = '';
      setUploadStatus(status, defaultMessage);
    },
  };
}

function setupCopyButtons(): void {
  for (const button of document.querySelectorAll<HTMLButtonElement>('button[data-copy]')) {
    const targetId = button.dataset.copy;
    const idleLabel = button.textContent ?? 'Copy';
    button.addEventListener('click', () => {
      const target = targetId ? document.getElementById(targetId) : null;
      const text = target?.textContent?.trim() ?? '';
      if (!text) return;
      void copyText(text).then((ok) => {
        button.textContent = ok ? 'Copied ✓' : 'Copy failed';
        button.classList.toggle('is-copied', ok);
        window.setTimeout(() => {
          if (!button.isConnected) return;
          button.textContent = idleLabel;
          button.classList.remove('is-copied');
        }, COPY_FEEDBACK_MS);
      });
    });
  }
}

function setupTabs(): void {
  const tabs = Array.from(document.querySelectorAll<HTMLButtonElement>('#pg-tabs [role="tab"]'));
  if (tabs.length === 0) return;

  const selectTab = (tab: HTMLButtonElement, moveFocus = false): void => {
    for (const other of tabs) {
      const selected = other === tab;
      other.setAttribute('aria-selected', String(selected));
      other.tabIndex = selected ? 0 : -1;
      const panelId = other.getAttribute('aria-controls');
      const panel = panelId ? document.getElementById(panelId) : null;
      if (panel) panel.hidden = !selected;
    }
    if (moveFocus) tab.focus();
  };

  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => selectTab(tab));
    tab.addEventListener('keydown', (event) => {
      let nextIndex: number | null = null;
      if (event.key === 'ArrowRight') nextIndex = (index + 1) % tabs.length;
      else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + tabs.length) % tabs.length;
      else if (event.key === 'Home') nextIndex = 0;
      else if (event.key === 'End') nextIndex = tabs.length - 1;
      if (nextIndex === null) return;
      event.preventDefault();
      selectTab(tabs[nextIndex]!, true);
    });
  });

  const initial = tabs.find((tab) => tab.getAttribute('aria-selected') === 'true') ?? tabs[0]!;
  selectTab(initial);
}

function setupPlayground(): void {
  form.addEventListener('submit', (event) => event.preventDefault());
  form.addEventListener('input', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) return;
    if (!TEXT_FIELD_SPECS.some((spec) => spec.inputId === target.id)) return;
    syncStateFromInputs();
    setUrlHint(parsePlaygroundUrl(state.url).invalid);
    scheduleRender();
  });

  const shareUpload = bindUpload('share');
  const iconUpload = bindUpload('icon');
  const resetButton = requireElement<HTMLButtonElement>('#pg-reset');
  resetButton.addEventListener('click', () => {
    state = { ...DEFAULT_PLAYGROUND_INPUT };
    applyStateToInputs();
    shareUpload.reset();
    iconUpload.reset();
    renderNow();
  });

  applyStateToInputs();
  renderNow();
}

setupCopyButtons();
setupTabs();
setupPlayground();
