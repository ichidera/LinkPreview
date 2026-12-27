import type { CheckItem, Issue } from '../../shared/types.js';
import type { A11yData, FocusProbeResult } from '../extract/a11y-data.js';
import { readViewport } from '../extract/directives.js';
import { normalizeText } from '../extract/meta.js';
import type { RawPageData } from '../extract/raw-types.js';

export interface A11yContext {
  raw: RawPageData;
  a11y: A11yData;
  focus: FocusProbeResult;
}

const GROUP = 'accessibility' as const;
const LANG_PATTERN = /^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i;

function lineList(lines: string[], limit: number): string[] {
  const unique = [...new Set(lines.filter(Boolean))];
  return unique.slice(0, limit);
}

/** Accessibility checks from DOM data collected at the 390×844 phone viewport plus a keyboard probe. */
export function collectA11yChecks(ctx: A11yContext): { checks: CheckItem[]; issues: Issue[] } {
  const { raw, a11y, focus } = ctx;
  const checks: CheckItem[] = [];
  const issues: Issue[] = [];

  const addCheck = (id: string, title: string, status: CheckItem['status'], summary: string, details?: string[]): void => {
    checks.push({
      id: `a11y-${id}`,
      group: GROUP,
      title,
      status,
      summary: normalizeText(summary, 400) ?? summary,
      ...(details && details.length > 0 ? { details: details.filter(Boolean).slice(0, 20).map((line) => normalizeText(line, 400) ?? line) } : {}),
    });
  };
  const addIssue = (issue: Omit<Issue, 'category' | 'scored'> & { scored?: boolean }): void => {
    issues.push({ ...issue, category: 'accessibility', scored: issue.scored ?? true });
  };

  // -------------------------------------------------------------- Language
  {
    const lang = raw.lang.trim();
    if (!lang) {
      addCheck('language', 'Page language', 'fail', 'The <html> element has no lang attribute.');
      addIssue({
        id: 'a11y-lang-missing',
        severity: 'serious',
        title: 'Page language is not declared',
        explanation: 'Without lang on <html>, screen readers may read the page with the wrong pronunciation rules, which can make content unintelligible for users relying on speech.',
        fix: 'Add the main content language to the <html> element:\n\n<html lang="en">\n\nUse the appropriate BCP 47 code, for example "en", "en-GB", "fr", "de" or "ar".',
        evidence: raw.lang ? `<html lang="${raw.lang}">` : '<html> has no lang attribute.',
      });
    } else if (!LANG_PATTERN.test(lang)) {
      addCheck('language', 'Page language', 'warn', `lang="${lang}" does not look like a valid BCP 47 language tag.`);
      addIssue({
        id: 'a11y-lang-invalid',
        severity: 'minor',
        title: 'Page language tag looks invalid',
        explanation: 'Screen readers and translation tools expect a language code such as "en", "pt-BR" or "zh-Hans". Unrecognised values may be ignored.',
        fix: 'Use a valid BCP 47 language tag on <html>:\n\n<html lang="en">',
        evidence: `<html lang="${lang}">`,
      });
    } else {
      addCheck('language', 'Page language', 'pass', `Declared as "${lang}".`, [`Text direction attribute: ${raw.dir || '(not set; defaults to ltr)'}`]);
    }
  }

  // -------------------------------------------------------------- Viewport
  {
    const viewport = readViewport(raw.viewportMeta);
    if (!viewport.raw) {
      addCheck('viewport', 'Mobile viewport meta', 'warn', 'No <meta name="viewport"> was found; phones may render the page zoomed out at desktop width.');
      addIssue({
        id: 'a11y-viewport-missing',
        severity: 'minor',
        title: 'No mobile viewport meta tag',
        explanation: 'Without a viewport tag, mobile browsers lay the page out at a desktop-width canvas and shrink it, making text tiny. It also affects how zoom and reflow behave.',
        fix: 'Add this inside <head>:\n\n<meta name="viewport" content="width=device-width, initial-scale=1">',
      });
    } else if (viewport.zoomBlocked) {
      addCheck('viewport', 'Mobile viewport meta', 'fail', `Viewport zoom is restricted: “${viewport.raw}”.`, ['user-scalable=no or maximum-scale below 2 prevents pinch zoom (WCAG 1.4.4).']);
      addIssue({
        id: 'a11y-zoom-blocked',
        severity: 'serious',
        title: 'Pinch zoom is disabled',
        explanation: 'The viewport meta tag prevents users from zooming on phones and tablets. People with low vision rely on pinch zoom to read text, and WCAG asks that text can be enlarged to at least 200%.',
        fix: 'Remove user-scalable=no and any maximum-scale below 2:\n\n<meta name="viewport" content="width=device-width, initial-scale=1">',
        evidence: `<meta name="viewport" content="${viewport.raw}">`,
      });
    } else {
      addCheck('viewport', 'Mobile viewport meta', 'pass', `Present and zoom allowed: “${viewport.raw}”.`);
    }
  }

  // ---------------------------------------------------------------- Images
  {
    const images = raw.images;
    const missingAlt = images.filter((image) => !image.hasAlt);
    const missingOnScreen = missingAlt.filter((image) => image.displayed);
    const emptyAlt = images.filter((image) => image.hasAlt && (image.alt ?? '').trim() === '').length;
    if (raw.imageTotal === 0) {
      addCheck('image-alt', 'Image alternatives', 'info', 'No <img> elements found. Images added through CSS or inline SVG need manual review.');
    } else if (missingAlt.length > 0) {
      addCheck(
        'image-alt',
        'Image alternatives',
        missingOnScreen.length > 0 ? 'fail' : 'warn',
        `${missingAlt.length} of ${images.length} inspected <img> elements have no alt attribute (${missingOnScreen.length} visible at desktop width).`,
        [
          `${images.length} inspected of ${raw.imageTotal} total <img> elements${raw.imagesOmitted > 0 ? ` (${raw.imagesOmitted} not inspected)` : ''}.`,
          `${images.filter((image) => image.hasAlt).length} have an alt attribute (${emptyAlt} use empty alt="" for decorative images).`,
          ...missingAlt.slice(0, 8).map((image) => `${image.displayed ? '[visible]' : '[hidden]'} ${normalizeText(image.src || image.srcAttr || '(empty src)', 110)}`),
        ],
      );
      addIssue({
        id: 'a11y-img-alt-missing',
        severity: missingOnScreen.length > 0 ? 'serious' : 'moderate',
        title: 'Images are missing alt attributes',
        explanation: `${missingAlt.length} <img> element${missingAlt.length === 1 ? ' has' : 's have'} no alt attribute. Screen readers then announce the file name or URL instead of describing the image, and images that fail to load lose their meaning.`,
        fix: 'Give every meaningful image a short alt description, and mark purely decorative images with an empty alt:\n\n<img src="/chart.png" alt="Sales rose 18% in Q3" width="1200" height="630">\n<img src="/divider.svg" alt="" role="presentation">\n\nIf an image is a link, describe where the link goes.',
        evidence: lineList(missingAlt.map((image) => `${normalizeText(image.src || image.srcAttr || '(empty src)', 140)}`), 5).join('\n'),
      });
    } else {
      addCheck('image-alt', 'Image alternatives', 'pass', `All ${images.length} inspected <img> elements have an alt attribute (${emptyAlt} use empty alt="" for decorative images).`, [`${raw.imageTotal} total <img> elements${raw.imagesOmitted > 0 ? `; ${raw.imagesOmitted} beyond the inspection cap` : ''}. Automated checks cannot judge whether alt text is actually descriptive.`]);
    }
  }

  // -------------------------------------------------------------- Contrast
  {
    const contrast = a11y.contrast;
    const skipped = `Skipped ${contrast.skippedGradients} text nodes over gradients/images/opacity and ${contrast.skippedColors} with unsupported colour syntax; automated contrast is a heuristic.`;
    if (contrast.checked === 0) {
      addCheck('contrast', 'Colour contrast', 'info', `No text nodes could be measured for contrast. ${skipped}`);
    } else if (contrast.violations.length > 0) {
      const lines = contrast.violations.slice(0, 8).map(
        (item) => `“${normalizeText(item.text, 44)}” (${item.tag}) ${item.color} on ${item.background} = ${item.ratio}:1, needs ${item.required}:1 (${item.fontSize}px, weight ${item.fontWeight})`,
      );
      addCheck(
        'contrast',
        'Colour contrast',
        'fail',
        `${contrast.checked} visible text nodes checked at 390×844; ${contrast.violations.length}${contrast.violationsCapped ? '+' : ''} failed WCAG AA contrast (below 4.5:1 normal, 3:1 large).`,
        [
          `${contrast.checked} text nodes measured; ${contrast.violations.length} failing shown${contrast.violationsCapped ? ' (samples capped)' : ''}${contrast.truncated ? '; scan capped before the whole page' : ''}.`,
          skipped,
          ...contrast.violations.slice(0, 10).map((item) => `“${normalizeText(item.text, 50)}” — ${item.color} on ${item.background}: ${item.ratio}:1 (needs ${item.required}:1)`),
        ],
      );
      addIssue({
        id: 'a11y-contrast-low',
        severity: 'serious',
        title: 'Text fails colour contrast requirements',
        explanation: `${contrast.violations.length}${contrast.violationsCapped ? '+' : ''} visible text elements do not reach WCAG 2.1 AA contrast (4.5:1 for normal text, 3:1 for large text of 24px+ or 18.66px+ bold). Low-contrast text is hard to read for people with low vision, in bright sunlight, or on cheap screens.`,
        fix: 'Darken text or lighten the background until the ratio meets 4.5:1 for body text (3:1 for large headings). Check both light and dark themes. Example using a darker token:\n\n:root { --text-muted: #4b5563; } /* 7.0:1 on #ffffff */\n.hero-subtitle { color: var(--text-muted); } /* was #9ca3af, 2.5:1 */',
        evidence: lines.join('\n'),
      });
    } else {
      addCheck(
        'contrast',
        'Colour contrast',
        'pass',
        `${contrast.checked} visible text nodes checked at 390×844; no WCAG AA contrast failures found.`,
        [`${contrast.checked} text nodes measured${contrast.truncated ? ' (page truncated by node cap)' : ''}. ${skipped}`],
      );
    }
  }

  // --------------------------------------------------------- Touch targets
  {
    const touch = a11y.touch;
    if (touch.total === 0) {
      addCheck('touch-targets', 'Touch target size', 'info', 'No visible interactive targets were found at 390×844.');
    } else if (touch.below24Count > 0) {
      addCheck(
        'touch-targets',
        'Touch target size',
        'fail',
        `${touch.below24Count} of ${touch.total} visible interactive targets are smaller than 24×24 px at 390×844 (${touch.below44Count} more are under 44×44 px).`,
        [
          'WCAG 2.5.8 (AA) requires at least 24×24 CSS px or sufficient spacing for pointer targets; 44×44 px is a comfortable touch size.',
          ...touch.below24.slice(0, 8).map((item) => `${item.tag} “${item.label}” — ${item.width}×${item.height} px`),
        ],
      );
      addIssue({
        id: 'a11y-touch-targets',
        severity: 'serious',
        title: 'Touch targets are too small',
        explanation: `${touch.below24Count} interactive element${touch.below24Count === 1 ? ' is' : 's are'} smaller than the WCAG 2.5.8 minimum of 24×24 CSS px (measured at 390×844). Small links and icon buttons are easy to miss or hit by mistake on a phone.`,
        fix: 'Give small controls a larger hit area with padding or min-width/min-height (44×44 px is comfortable):\n\n.icon-button, .footer-link {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  min-width: 44px;\n  min-height: 44px;\n  padding: 10px 12px;\n}',
        evidence: lineList(touch.below24.map((item) => `${item.tag} “${item.label}” ${item.width}×${item.height} px`), 6).join('\n'),
      });
    } else {
      addCheck(
        'touch-targets',
        'Touch target size',
        'pass',
        `${touch.total} visible interactive targets at 390×844; none below 24×24 px${touch.below44Count > 0 ? `; ${touch.below44Count} below 44×44 px (comfort advisory only).` : '.'}`,
        touch.below44.slice(0, 8).map((item) => `Under 44 px: ${item.tag} “${item.label}” — ${item.width}×${item.height} px`),
      );
    }
  }

  // ----------------------------------------------------------- Focus visible
  {
    const suppressions = raw.focusSuppressions.map((rule) => rule.selector);
    const testedLines = focus.tested.map((step) => `${step.visible ? 'Visible' : 'NOT VISIBLE'} — ${step.tag} “${step.label}” (outline: ${step.outline}; box-shadow: ${step.boxShadow})`);
    const suppressionNote = suppressions.length > 0 ? `CSS removes the default outline on :focus without adding a replacement (${suppressions.slice(0, 5).join(' | ')}).` : null;
    if (focus.focusableCount === 0) {
      addCheck('focus-visible', 'Visible keyboard focus', 'info', 'No visible keyboard-focusable elements were found.', focus.note ? [focus.note] : undefined);
    } else if (focus.invisibleCount > 0) {
      addCheck(
        'focus-visible',
        'Visible keyboard focus',
        'fail',
        `${focus.invisibleCount} of ${focus.tested.length} elements showed no visible focus indicator when tabbing (${focus.focusableCount} focusable elements on the page).`,
        [...testedLines, ...(suppressionNote ? [suppressionNote] : []), ...(focus.note ? [focus.note] : [])],
      );
      addIssue({
        id: 'a11y-focus-invisible',
        severity: 'serious',
        title: 'Keyboard focus indicator is missing',
        explanation: 'When a keyboard or switch-device user presses Tab, focused controls must be visibly obvious. Some tested elements showed no change in outline, border, shadow or colours, so users cannot tell where they are on the page.',
        fix: 'Never remove outlines without providing a visible replacement. Add an explicit focus-visible style:\n\n:focus-visible {\n  outline: 3px solid #1d4ed8;\n  outline-offset: 2px;\n}\n\n/* Do not write outline: none on :focus without a replacement. */',
        evidence: lineList(focus.tested.filter((step) => !step.visible).map((step) => `${step.tag} “${step.label}” — outline: ${step.outline}, box-shadow: ${step.boxShadow}`), 6).join('\n') + (suppressionNote ? `\n${suppressionNote}` : ''),
      });
    } else if (focus.tested.length === 0) {
      addCheck('focus-visible', 'Visible keyboard focus', 'info', focus.note ?? 'Pressing Tab did not move focus to a page element.', suppressionNote ? [suppressionNote] : undefined);
    } else {
      addCheck(
        'focus-visible',
        'Visible keyboard focus',
        'pass',
        `Visible focus indicator found on all ${focus.tested.length} tested elements (of ${focus.focusableCount} focusable).`,
        [...testedLines, ...(suppressionNote ? [suppressionNote] : []), ...(focus.note ? [focus.note] : [])],
      );
    }
  }

  // -------------------------------------------------------- Positive tabindex
  {
    const positive = a11y.positiveTabindex;
    if (positive.count > 0) {
      addCheck('tabindex', 'Tab order', 'warn', `${positive.count} element(s) use a positive tabindex, which overrides natural focus order.`, positive.samples);
      addIssue({
        id: 'a11y-tabindex-positive',
        severity: 'moderate',
        title: 'Positive tabindex disrupts focus order',
        explanation: 'Elements with tabindex greater than 0 are focused before everything else, in numeric order. That often does not match the visual layout, so keyboard users jump around the page unexpectedly.',
        fix: 'Use tabindex="0" only to make custom controls focusable where needed, and let the DOM order define the tab sequence:\n\n<div role="button" tabindex="0">Open menu</div>\n\nRemove positive values such as tabindex="1" or tabindex="2" and reorder the HTML instead.',
        evidence: positive.samples.join('\n'),
      });
    } else {
      addCheck('tabindex', 'Tab order', 'pass', 'No positive tabindex values; focus order follows the document.', [`${a11y.focusables} visible focusable elements counted.`]);
    }
  }

  // ------------------------------------------------------------- Buttons
  {
    if (raw.buttonTotal === 0) {
      addCheck('button-names', 'Button names', 'info', 'No <button>, input buttons or role="button" elements found.');
    } else if (raw.unnamedButtons > 0) {
      addCheck('button-names', 'Button names', 'fail', `${raw.unnamedButtons} of ${raw.buttonTotal} buttons have no accessible name.`, raw.unnamedButtonSamples);
      addIssue({
        id: 'a11y-button-name',
        severity: 'serious',
        title: 'Buttons have no accessible name',
        explanation: `${raw.unnamedButtons} button${raw.unnamedButtons === 1 ? ' has' : 's have'} no visible text, aria-label, title or image alt. Screen readers announce them only as "button", so users cannot tell what they do.`,
        fix: 'Add visible text, or an aria-label for icon-only buttons, and hide the icon from assistive tech:\n\n<button type="button" aria-label="Close dialog">\n  <svg aria-hidden="true" focusable="false">…</svg>\n</button>',
        evidence: raw.unnamedButtonSamples.join('\n'),
      });
    } else {
      addCheck('button-names', 'Button names', 'pass', `All ${raw.buttonTotal} buttons/role="button" controls have an accessible name.`);
    }
  }

  // --------------------------------------------------------------- Links
  {
    const displayedLinks = raw.anchors.filter((anchor) => anchor.hasHref && anchor.displayed);
    const unnamed = displayedLinks.filter((anchor) => anchor.text.trim().length === 0 && !anchor.href.toLowerCase().startsWith('javascript:'));
    if (raw.anchorTotal === 0) {
      addCheck('link-names', 'Link names', 'info', 'No links found.');
    } else if (unnamed.length > 0) {
      addCheck('link-names', 'Link names', 'fail', `${unnamed.length} displayed link${unnamed.length === 1 ? ' has' : 's have'} no accessible name.`, [
        ...unnamed.slice(0, 8).map((anchor) => `href="${normalizeText(anchor.hrefAttr || anchor.href, 110)}"`),
        ...(raw.anchorsOmitted > 0 ? [`${raw.anchorsOmitted} links beyond the inspection cap were not checked.`] : []),
      ]);
      addIssue({
        id: 'a11y-link-name',
        severity: 'serious',
        title: 'Links have no accessible name',
        explanation: `${unnamed.length} link${unnamed.length === 1 ? ' has' : 's have'} no text, aria-label, title or image alt. Screen readers may announce only the URL or "link", so users cannot know where the link goes.`,
        fix: 'Give every link discernible text. For icon links use aria-label and hide the icon; for "read more" links include the destination:\n\n<a href="/pricing"><svg aria-hidden="true">…</svg><span class="sr-only">View pricing</span></a>\n<a href="/guide">Read the accessibility guide</a>',
        evidence: lineList(unnamed.map((anchor) => `${anchor.hrefAttr || anchor.href || '(empty href)'}`), 6).join('\n'),
      });
    } else {
      addCheck('link-names', 'Link names', 'pass', `All ${displayedLinks.length} displayed links have text or an accessible name.`, [`${raw.anchorTotal} links in total${raw.anchorsOmitted > 0 ? `; ${raw.anchorsOmitted} beyond the inspection cap` : ''}.`]);
    }
  }

  // --------------------------------------------------------- Form controls
  {
    const displayed = raw.forms.filter((form) => form.displayed);
    const unlabeled = displayed.filter((form) => !form.hasLabel);
    if (raw.formTotal === 0) {
      addCheck('form-labels', 'Form labels', 'info', 'No form controls found.');
    } else if (unlabeled.length > 0) {
      addCheck('form-labels', 'Form labels', 'fail', `${unlabeled.length} visible form control${unlabeled.length === 1 ? ' has' : 's have'} no label (checked <label>, aria-label, aria-labelledby and title).`, unlabeled.slice(0, 8).map((form) => `<${form.tag} type="${form.type}"${form.name ? ` name="${form.name}"` : ''}${form.placeholder ? ` placeholder="${normalizeText(form.placeholder, 40)}"` : ''}>`));
      addIssue({
        id: 'a11y-form-label',
        severity: 'serious',
        title: 'Form controls are missing labels',
        explanation: `${unlabeled.length} visible input${unlabeled.length === 1 ? ' has' : 's have'} no programmatic label. Placeholders disappear once typing starts and are not a reliable substitute; screen readers may announce only "edit text".`,
        fix: 'Associate a visible <label> with every control using for/id, or use aria-label when no visible label fits:\n\n<label for="email">Email address</label>\n<input id="email" name="email" type="email" autocomplete="email">\n\n<button aria-label="Search">…</button>',
        evidence: unlabeled.slice(0, 6).map((form) => `<${form.tag} type="${form.type}" name="${form.name || '(none)'}" placeholder="${form.placeholder || ''}">`).join('\n'),
      });
    } else {
      addCheck('form-labels', 'Form labels', 'pass', `All ${displayed.length} visible form controls have labels.`, raw.formOmitted > 0 ? [`${raw.formOmitted} controls beyond the inspection cap were not checked.`] : undefined);
    }
  }

  // -------------------------------------------- Interactive semantics
  {
    const clickable = a11y.clickableNonInteractive;
    const anchorsNoHref = a11y.anchorsWithoutHref;
    if (clickable.count > 0) {
      addCheck('interactive-semantics', 'Interactive semantics', 'fail', `${clickable.count} element(s) look clickable but are not keyboard-focusable native controls.`, [...clickable.samples, ...(anchorsNoHref > 0 ? [`${anchorsNoHref} visible <a> elements without href.`] : [])]);
      addIssue({
        id: 'a11y-clickable-not-focusable',
        severity: 'serious',
        title: 'Clickable elements are not keyboard accessible',
        explanation: 'Elements with onclick handlers, or with role="button"/"link", but no native button/link tag and no tabindex cannot be reached or activated with a keyboard. Touch and mouse users can click them, keyboard and screen-reader users cannot.',
        fix: 'Use a real <button> or <a href> whenever possible. If a div must act as a control, add tabindex="0", a role, an accessible name and Enter/Space key handling:\n\n<button type="button" onclick="openMenu()">Menu</button>\n\n<div role="button" tabindex="0" aria-label="Open menu"\n     onclick="openMenu()" onkeydown="if(event.key===\'Enter\'||event.key===\' \'){event.preventDefault();openMenu();}">…</div>',
        evidence: clickable.samples.join('\n'),
      });
      if (anchorsNoHref > 0) {
        addIssue({
          id: 'a11y-anchor-without-href',
          severity: 'minor',
          title: 'Anchor elements without href',
          explanation: `${anchorsNoHref} visible <a> element${anchorsNoHref === 1 ? ' has' : 's have'} no href attribute. Without href an anchor is not focusable and is not announced as a link.`,
          fix: 'Give links a real destination with href. For buttons or JavaScript actions use <button type="button"> instead of <a>:\n\n<a href="/docs">Documentation</a>\n<button type="button" onclick="openMenu()">Menu</button>',
          evidence: `${anchorsNoHref} visible <a> element(s) without href.`,
        });
      }
    } else if (anchorsNoHref > 0) {
      addCheck('interactive-semantics', 'Interactive semantics', 'warn', `${anchorsNoHref} visible <a> element(s) without href are not keyboard-focusable or announced as links.`);
      addIssue({
        id: 'a11y-anchor-without-href',
        severity: 'minor',
        title: 'Anchor elements without href',
        explanation: `${anchorsNoHref} visible <a> element${anchorsNoHref === 1 ? ' has' : 's have'} no href attribute. Without href an anchor is not focusable and is not announced as a link.`,
        fix: 'Give links a real destination with href. For buttons or JavaScript actions use <button type="button"> instead of <a>:\n\n<a href="/docs">Documentation</a>\n<button type="button" onclick="openMenu()">Menu</button>',
        evidence: `${anchorsNoHref} visible <a> element(s) without href.`,
      });
    } else {
      addCheck('interactive-semantics', 'Interactive semantics', 'pass', 'No clickable non-interactive elements or href-less anchors were detected on screen.');
    }
  }

  // -------------------------------------------------------------- Iframes
  {
    const untitled = raw.iframes.filter((iframe) => iframe.src && !iframe.title.trim());
    if (raw.iframeTotal === 0) {
      addCheck('iframes', 'Iframe titles', 'info', 'No iframes found.');
    } else if (untitled.length > 0) {
      addCheck('iframes', 'Iframe titles', 'warn', `${untitled.length} of ${raw.iframes.length} inspected iframes have no title attribute.`, untitled.slice(0, 6).map((iframe) => `src="${normalizeText(iframe.src, 110)}"`));
      addIssue({
        id: 'a11y-iframe-title',
        severity: 'minor',
        title: 'Iframes have no title',
        explanation: 'Screen readers use the iframe title to describe the embedded frame. Without it users hear only "frame" and cannot tell what it contains.',
        fix: 'Add a short title that describes the embedded content:\n\n<iframe src="/map" title="Office location map"></iframe>',
        evidence: untitled.slice(0, 5).map((iframe) => `<iframe src="${normalizeText(iframe.src, 90)}">`).join('\n'),
      });
    } else {
      addCheck('iframes', 'Iframe titles', 'pass', `All ${raw.iframes.length} inspected iframes with a src have titles.`);
    }
  }

  // ------------------------------------------------------------- Landmarks
  {
    const semanticParts = ['header', 'nav', 'main', 'footer', 'article', 'section', 'aside']
      .map((tag) => `${tag} × ${raw.semantic[tag] ?? 0}`)
      .join(', ');
    if (raw.mainCount === 0) {
      addCheck('landmarks', 'Landmarks and semantic HTML', 'warn', 'No <main> landmark found; screen reader users cannot jump straight to the main content.', [`Element counts: ${semanticParts}.`]);
      addIssue({
        id: 'a11y-main-landmark',
        severity: 'minor',
        title: 'No <main> landmark',
        explanation: 'A <main> element marks the primary content. Without it, screen reader and keyboard users must wade through repeated headers and navigation on every page.',
        fix: 'Wrap the unique page content in <main>, keeping header, nav and footer outside:\n\n<header>…</header>\n<nav aria-label="Primary">…</nav>\n<main id="main">\n  <h1>Page title</h1>\n  …\n</main>\n<footer>…</footer>',
        evidence: `Semantic elements found: ${semanticParts}.`,
      });
    } else {
      addCheck('landmarks', 'Landmarks and semantic HTML', 'pass', '<main> landmark present.', [`Element counts: ${semanticParts}. Uses native HTML structure rather than role attributes where possible.`]);
    }
  }

  // ------------------------------------------------------------- Skip link
  {
    if (raw.skipLinks.length > 0) {
      addCheck('skip-link', 'Skip link', 'pass', `Skip link found: “${raw.skipLinks[0]}”.`);
    } else {
      addCheck('skip-link', 'Skip link', 'info', 'No skip link detected. It is optional, but helps keyboard users bypass repeated navigation.');
    }
  }

  return { checks, issues };
}
