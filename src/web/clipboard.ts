// Clipboard helpers for the "Copy fix" buttons. Falls back to a hidden textarea when the
// async Clipboard API is unavailable (for example when the UI is opened via a LAN IP over HTTP).

import { h } from './dom.js';

const COPY_FEEDBACK_MS = 1800;

export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Permission denied or unavailable: fall through to the legacy path.
  }
  return legacyCopy(text);
}

function legacyCopy(text: string): boolean {
  const area = h('textarea', { class: 'clipboard-proxy' });
  area.value = text;
  area.setAttribute('readonly', '');
  area.setAttribute('aria-hidden', 'true');
  area.setAttribute('tabindex', '-1');
  document.body.appendChild(area);
  area.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  area.remove();
  return ok;
}

export function attachCopyButton(button: HTMLButtonElement, text: string, idleLabel = 'Copy fix'): void {
  button.addEventListener('click', () => {
    void copyText(text).then((ok) => {
      button.textContent = ok ? 'Copied ✓' : 'Copy failed';
      button.classList.toggle('is-copied', ok);
      button.title = ok
        ? 'Copied to clipboard'
        : 'Could not access the clipboard — select the fix text and copy it manually.';
      window.setTimeout(() => {
        if (!button.isConnected) return;
        button.textContent = idleLabel;
        button.classList.remove('is-copied');
        button.removeAttribute('title');
      }, COPY_FEEDBACK_MS);
    });
  });
}
