import type { CheckItem, Issue, ManifestSummary, PwaPreview, TargetKind } from '../../shared/types.js';
import { formatBytes } from '../assets.js';
import { metaValue, type MetaIndex } from '../extract/meta.js';
import type { RawPageData } from '../extract/raw-types.js';
import type { ResolvedIcons } from '../previews/icons.js';

export interface IconsContext {
  raw: RawPageData;
  meta: MetaIndex;
  manifest: ManifestSummary;
  icons: ResolvedIcons;
  pwa: PwaPreview;
  finalUrl: string;
  kind: TargetKind;
}

const APPLE_TOUCH_RECOMMENDED = 180;

function isLoopbackHost(hostname: string): boolean {
  return /^(localhost|127(?:\.\d{1,3}){3}|\[?::1\]?)$/i.test(hostname);
}

function sizeText(width: number | null, height: number | null): string {
  return width && height ? `${width}×${height}` : 'dimensions unknown';
}

function attemptLines(attempts: { source: string; url?: string; found: boolean; note?: string }[]): string[] {
  return attempts.slice(0, 8).map((attempt) => `${attempt.found ? 'OK' : 'Miss'} — ${attempt.source}${attempt.url ? ` (${attempt.url})` : ''}${attempt.note ? `: ${attempt.note}` : ''}`);
}

/** Icons, web app manifest, theme colour and PWA install-readiness checks. */
export function collectIconsChecks(ctx: IconsContext): { checks: CheckItem[]; issues: Issue[] } {
  const { manifest, icons, pwa, finalUrl, raw, meta } = ctx;
  const checks: CheckItem[] = [];
  const issues: Issue[] = [];
  const origin = new URL(finalUrl).origin;
  const GROUP = 'icons' as const;

  const addCheck = (id: string, title: string, status: CheckItem['status'], summary: string, details?: string[]): void => {
    checks.push({ id: `icons-${id}`, group: GROUP, title, status, summary, ...(details && details.length > 0 ? { details } : {}) });
  };
  const addIssue = (issue: Omit<Issue, 'category' | 'scored'> & { scored?: boolean }): void => {
    issues.push({ ...issue, category: 'icons', scored: issue.scored ?? true });
  };

  // ---------------------------------------------------------------- Favicon
  const favicon = icons.favicon;
  if (favicon.status === 'ok') {
    addCheck(
      'favicon',
      'Favicon',
      'pass',
      `Loaded from ${favicon.source} (${sizeText(favicon.width, favicon.height)}, ${formatBytes(favicon.bytes ?? 0)})${favicon.fallbackUsed ? '; a fallback source was used' : ''}.`,
      attemptLines(favicon.attempts),
    );
  } else if (favicon.status === 'blocked') {
    addCheck('favicon', 'Favicon', 'warn', `Favicon is hosted on a blocked origin (${favicon.source ?? 'unknown'}).`, attemptLines(favicon.attempts));
    addIssue({
      id: 'icons-favicon-blocked',
      severity: 'moderate',
      scored: false,
      title: 'Favicon is on a blocked third-party origin',
      explanation: 'The declared favicon lives on another origin, and third-party requests are blocked in this scan. Real browsers would request it, but the scan cannot verify the file.',
      fix: `Self-host the favicon on the same origin:\n\n<link rel="icon" href="${origin}/favicon.ico" sizes="32x32">\n\nOr re-run the scan with "Allow third-party requests" switched on to verify it.`,
      evidence: attemptLines(favicon.attempts).slice(0, 3).join('\n'),
    });
  } else {
    addCheck('favicon', 'Favicon', 'fail', 'No usable favicon was found from rel="icon" links or /favicon.ico.', attemptLines(favicon.attempts));
    addIssue({
      id: 'icons-favicon-missing',
      severity: 'serious',
      title: 'No usable favicon',
      explanation: 'Browsers show a generic globe or blank icon in tabs, bookmarks and history when no favicon can be loaded, which makes the site harder to recognise among open tabs.',
      fix: `Add an icon link in <head> and place the file on your own origin:\n\n<link rel="icon" href="${origin}/favicon.ico" sizes="32x32">\n<link rel="icon" href="${origin}/favicon.svg" type="image/svg+xml">\n\nSVG or a 32×32 / 48×48 PNG or ICO works in modern browsers.`,
      evidence: `${favicon.note ?? 'No usable image.'} Tried ${favicon.attempts.length} source(s).`,
    });
  }

  // ---------------------------------------------------------- Apple touch icon
  const apple = icons.appleTouch;
  if (apple.status === 'ok') {
    const tooSmall = apple.width !== null && apple.height !== null && (apple.width < APPLE_TOUCH_RECOMMENDED || apple.height < APPLE_TOUCH_RECOMMENDED);
    if (tooSmall) {
      addCheck('apple-touch-icon', 'iOS home screen icon', 'warn', `Using ${apple.source} at ${sizeText(apple.width, apple.height)}; Apple recommends ${APPLE_TOUCH_RECOMMENDED}×${APPLE_TOUCH_RECOMMENDED}.`, attemptLines(apple.attempts));
      addIssue({
        id: 'icons-apple-touch-small',
        severity: 'minor',
        title: 'iOS home screen icon is below 180×180',
        explanation: `The apple-touch-icon is ${apple.width}×${apple.height}. iOS scales it up on the home screen, which looks soft on high-density displays.`,
        fix: `Export a ${APPLE_TOUCH_RECOMMENDED}×${APPLE_TOUCH_RECOMMENDED} opaque PNG (no transparency or rounded corners; iOS applies the mask) and link it:\n\n<link rel="apple-touch-icon" sizes="${APPLE_TOUCH_RECOMMENDED}x${APPLE_TOUCH_RECOMMENDED}" href="${origin}/apple-touch-icon.png">`,
        evidence: `${apple.source}: ${apple.width}×${apple.height} (${formatBytes(apple.bytes ?? 0)}).`,
      });
    } else {
      addCheck('apple-touch-icon', 'iOS home screen icon', 'pass', `Loaded from ${apple.source} (${sizeText(apple.width, apple.height)}, ${formatBytes(apple.bytes ?? 0)})${apple.fallbackUsed ? '; fallback source used' : ''}.`, attemptLines(apple.attempts));
    }
  } else if (apple.status === 'blocked') {
    addCheck('apple-touch-icon', 'iOS home screen icon', 'warn', `iOS icon is on a blocked origin (${apple.source ?? 'unknown'}).`, attemptLines(apple.attempts));
    addIssue({
      id: 'icons-apple-touch-blocked',
      severity: 'moderate',
      scored: false,
      title: 'iOS home screen icon is on a blocked third-party origin',
      explanation: 'The apple-touch-icon is hosted on another origin, so this scan blocked it. The icon may work in production but could not be verified.',
      fix: `Host the icon on your own origin:\n\n<link rel="apple-touch-icon" sizes="180x180" href="${origin}/apple-touch-icon.png">\n\nOr re-run the scan with third-party requests allowed.`,
      evidence: attemptLines(apple.attempts).slice(0, 3).join('\n'),
    });
  } else {
    addCheck('apple-touch-icon', 'iOS home screen icon', 'warn', 'No usable apple-touch-icon was found (checked apple-touch-icon links and default file names).', attemptLines(apple.attempts));
    addIssue({
      id: 'icons-apple-touch-missing',
      severity: 'moderate',
      title: 'No iOS home screen icon',
      explanation: 'When someone adds the page to an iPhone or iPad home screen, iOS falls back to a screenshot of the page instead of a clean app icon.',
      fix: `Create a ${APPLE_TOUCH_RECOMMENDED}×${APPLE_TOUCH_RECOMMENDED} opaque PNG with no transparency and add:\n\n<link rel="apple-touch-icon" sizes="${APPLE_TOUCH_RECOMMENDED}x${APPLE_TOUCH_RECOMMENDED}" href="${origin}/apple-touch-icon.png">`,
      evidence: `${apple.note ?? 'No usable image.'} Tried ${apple.attempts.length} source(s).`,
    });
  }

  // --------------------------------------------------------- Android home icon
  const android = icons.android;
  const androidFromManifest = android.status === 'ok' && Boolean(android.source?.startsWith('manifest.icons'));
  if (androidFromManifest) {
    addCheck('android-icon', 'Android home screen icon', 'pass', `From ${android.source} (${sizeText(android.width, android.height)}, ${formatBytes(android.bytes ?? 0)}).`, attemptLines(android.attempts));
  } else if (android.status === 'ok') {
    addCheck('android-icon', 'Android home screen icon', 'warn', `No manifest icon matched; Android preview falls back to ${android.source} (${sizeText(android.width, android.height)}).`, attemptLines(android.attempts));
    addIssue({
      id: 'icons-android-fallback',
      severity: 'minor',
      title: 'Android home screen icon uses a fallback',
      explanation: `No usable icon from the web app manifest was selected for the home screen, so the preview falls back to ${android.source}. Home-screen icons are expected to come from manifest icons of 192px or more.`,
      fix: `Declare at least a 192×192 and a 512×512 PNG in the manifest:\n\n"icons": [\n  { "src": "/icons/icon-192.png", "sizes": "192x192", "type": "image/png", "purpose": "any" },\n  { "src": "/icons/icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any" }\n]`,
      evidence: attemptLines(android.attempts).slice(0, 4).join('\n'),
    });
  } else if (android.status === 'blocked') {
    addCheck('android-icon', 'Android home screen icon', 'warn', `All candidate Android icons are on a blocked origin (${android.source ?? 'unknown'}).`, attemptLines(android.attempts));
    addIssue({
      id: 'icons-android-blocked',
      severity: 'moderate',
      scored: false,
      title: 'Android home screen icon is on a blocked third-party origin',
      explanation: 'The icon candidates are hosted on another origin and were blocked by the network policy, so the icon could not be verified.',
      fix: `Self-host the icon:\n\n"icons": [{ "src": "/icons/icon-192.png", "sizes": "192x192", "type": "image/png" }]\n\nOr re-run the scan with third-party requests allowed.`,
      evidence: attemptLines(android.attempts).slice(0, 3).join('\n'),
    });
  } else {
    addCheck('android-icon', 'Android home screen icon', 'fail', 'No usable Android home screen icon was found from the manifest, link icons or /favicon.ico.', attemptLines(android.attempts));
    addIssue({
      id: 'icons-android-missing',
      severity: 'serious',
      title: 'No Android home screen icon',
      explanation: 'Without a manifest icon (or icon link) at 192px or larger, Android cannot show a crisp icon when the page is added to the home screen.',
      fix: `Add 192×192 and 512×512 PNG icons and reference them from the manifest:\n\n"icons": [\n  { "src": "${origin}/icons/icon-192.png", "sizes": "192x192", "type": "image/png", "purpose": "any" },\n  { "src": "${origin}/icons/icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any" }\n]`,
      evidence: `${android.note ?? 'No usable image.'} Tried ${android.attempts.length} source(s).`,
    });
  }

  // ---------------------------------------------------------------- Manifest
  const manifestBasics: string[] = [];
  if (manifest.status === 'blocked') {
    addCheck('manifest', 'Web app manifest', 'warn', `The manifest is hosted on a blocked origin (${manifest.url ?? 'unknown'}).`, [manifest.sourceLabel ?? 'link rel="manifest"']);
    addIssue({
      id: 'icons-manifest-blocked',
      severity: 'moderate',
      scored: false,
      title: 'Web app manifest is on a blocked third-party origin',
      explanation: 'The manifest URL points to another origin, so third-party blocking prevented the scan from reading it. Browsers would normally fetch it.',
      fix: `Host the manifest on your own origin:\n\n<link rel="manifest" href="${origin}/manifest.webmanifest">\n\nOr re-run the scan with third-party requests allowed.`,
      evidence: `${manifest.sourceLabel ?? 'manifest link'} → ${manifest.url ?? 'unknown'}`,
    });
  } else if (manifest.status === 'invalid' || manifest.status === 'error') {
    addCheck('manifest', 'Web app manifest', 'fail', `The manifest could not be used (${manifest.status}${manifest.error ? `: ${manifest.error}` : ''}).`, [manifest.sourceLabel ?? 'link rel="manifest"', manifest.url ?? '']);
    addIssue({
      id: 'icons-manifest-invalid',
      severity: 'serious',
      title: 'Web app manifest cannot be used',
      explanation: 'The linked manifest did not load or is not valid JSON describing the app. Browsers ignore it, so install prompts, names, icons and colours fall back to other sources.',
      fix: `Serve a valid JSON manifest at ${origin}/manifest.webmanifest with Content-Type application/manifest+json, and link it:\n\n<link rel="manifest" href="${origin}/manifest.webmanifest">\n\n{\n  "name": "Your app",\n  "short_name": "App",\n  "start_url": "/",\n  "display": "standalone",\n  "icons": [{ "src": "/icons/icon-192.png", "sizes": "192x192", "type": "image/png" }]\n}`,
      evidence: `${manifest.url ?? manifest.sourceLabel ?? 'manifest'}: ${manifest.error ?? manifest.status}`,
    });
  } else if (manifest.status === 'ok') {
    manifestBasics.push(`name: ${manifest.name ?? '(missing)'}`, `short_name: ${manifest.shortName ?? '(missing)'}`, `start_url: ${manifest.startUrl ?? '(missing)'}`, `display: ${manifest.display ?? '(missing)'}`, `theme_color: ${manifest.themeColor ?? '(missing)'}`, `background_color: ${manifest.backgroundColor ?? '(missing)'}`, `${manifest.icons.length} icon(s) declared`);
    let manifestOk = true;

    if (!manifest.name && !manifest.shortName) {
      manifestOk = false;
      addIssue({
        id: 'icons-manifest-name-missing',
        severity: 'minor',
        title: 'Manifest has no name or short_name',
        explanation: 'Browsers use the manifest name on install prompts and the home screen. Without it they fall back to the page title or hostname.',
        fix: 'Add both fields to the manifest:\n\n"name": "Your App — short description",\n"short_name": "Your App"',
      });
    }
    if (!manifest.startUrl) {
      manifestOk = false;
      addIssue({
        id: 'icons-manifest-start-url',
        severity: 'minor',
        title: 'Manifest start_url is missing',
        explanation: 'start_url tells the browser which page to open when the installed app launches. Without it, installability checks can fail or the app may open an unexpected URL.',
        fix: 'Add a start_url that resolves inside your site:\n\n"start_url": "/"',
      });
    }
    if (!manifest.display) {
      manifestOk = false;
      addIssue({
        id: 'icons-manifest-display',
        severity: 'minor',
        title: 'Manifest display mode is missing',
        explanation: 'Without a display mode, browsers assume "browser" and open the installed app with a full address bar instead of an app-like window.',
        fix: 'Choose a display mode:\n\n"display": "standalone"',
      });
    } else {
      const displayValue = manifest.display.toLowerCase();
      if (!['standalone', 'fullscreen', 'minimal-ui', 'window-controls-overlay'].includes(displayValue)) {
        manifestOk = false;
        addIssue({
          id: 'icons-manifest-display',
          severity: 'minor',
          title: 'Manifest display mode is not app-like',
          explanation: `display is "${manifest.display}". Browsers do not offer an installed-app window for that mode, so the PWA install preview is not app-like.`,
          fix: 'Set an app-like display mode:\n\n"display": "standalone"',
          evidence: `display: ${manifest.display}`,
        });
      }
    }
    if (!manifest.backgroundColor) {
      addIssue({
        id: 'icons-manifest-background-missing',
        severity: 'minor',
        title: 'Manifest has no background_color',
        explanation: 'The splash screen shown while an installed app starts uses background_color. Without it the splash falls back to white, which can flash badly on dark apps.',
        fix: 'Add a background colour that matches the app:\n\n"background_color": "#ffffff"',
      });
    }

    addCheck('manifest', 'Web app manifest', manifestOk ? 'pass' : 'warn', `Manifest parsed: ${manifest.name ?? manifest.shortName ?? '(unnamed)'}; display: ${manifest.display ?? 'browser'}; start_url: ${manifest.startUrl ?? 'missing'}.`, manifestBasics);

    // Manifest icons
    const iconDetails = manifest.icons.slice(0, 10).map((icon) => `${icon.label} — ${icon.absUrl} (purpose: ${icon.purpose}${icon.type ? `, ${icon.type}` : ''})`);
    let iconsOk = true;
    if (!manifest.has192) {
      iconsOk = false;
      addIssue({
        id: 'icons-manifest-icon-192',
        severity: 'moderate',
        title: 'Manifest has no 192px icon',
        explanation: 'A 192×192 icon with purpose "any" is the Android home-screen baseline. Without it installability checks fail or Android uses a scaled fallback.',
        fix: 'Add a 192×192 PNG icon to the manifest:\n\n{ "src": "/icons/icon-192.png", "sizes": "192x192", "type": "image/png", "purpose": "any" }',
        evidence: manifest.icons.length === 0 ? 'No icons declared in the manifest.' : iconDetails.join('\n'),
      });
    }
    if (!manifest.has512) {
      iconsOk = false;
      addIssue({
        id: 'icons-manifest-icon-512',
        severity: 'moderate',
        title: 'Manifest has no 512px icon',
        explanation: 'A 512×512 icon is used for splash screens, app lists and high-density home screens. Without it those surfaces look blurry or fall back to a smaller image.',
        fix: 'Add a 512×512 PNG icon to the manifest:\n\n{ "src": "/icons/icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any" }',
        evidence: manifest.icons.length === 0 ? 'No icons declared in the manifest.' : iconDetails.join('\n'),
      });
    }
    if (!manifest.hasMaskable) {
      addIssue({
        id: 'icons-manifest-maskable-missing',
        severity: 'minor',
        title: 'No maskable icon declared',
        explanation: 'Android adapts home-screen icons to many shapes. Without a maskable version it shrinks or crops your "any" icon into a white badge or cuts off important edges.',
        fix: 'Add a maskable icon with the key artwork inside the middle 80% safe zone:\n\n{ "src": "/icons/icon-maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable" }',
      });
    }

    // Declared sizes that could not actually be loaded
    if (manifest.has192 && !(android.status === 'ok' && androidFromManifest)) {
      iconsOk = false;
      addIssue({
        id: 'icons-manifest-icon-192-unloadable',
        severity: 'moderate',
        scored: android.status !== 'blocked',
        title: 'Manifest 192px icon could not be loaded',
        explanation: 'The manifest declares an icon large enough for Android, but the file could not be fetched or was not a supported image. Android would show a missing or fallback icon.',
        fix: 'Verify that each manifest icon URL returns HTTP 200 with an image content type and is a PNG/WebP/SVG file of the declared size:\n\n{ "src": "/icons/icon-192.png", "sizes": "192x192", "type": "image/png" }',
        evidence: attemptLines(android.attempts).slice(0, 4).join('\n') || (android.note ?? 'No usable icon.'),
      });
    }
    const splashFromManifest = icons.splashIcon.status === 'ok' && Boolean(icons.splashIcon.source?.startsWith('manifest.icons'));
    if (manifest.has512 && !splashFromManifest) {
      iconsOk = false;
      addIssue({
        id: 'icons-manifest-icon-512-unloadable',
        severity: 'moderate',
        scored: icons.splashIcon.status !== 'blocked',
        title: 'Manifest 512px icon could not be loaded',
        explanation: 'The manifest declares a 512px icon, but the file could not be fetched or was not a usable image, so the splash screen falls back to another icon.',
        fix: 'Verify the 512×512 icon URL returns HTTP 200 with an image content type:\n\n{ "src": "/icons/icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any" }',
        evidence: attemptLines(icons.splashIcon.attempts).slice(0, 4).join('\n') || (icons.splashIcon.note ?? 'No usable icon.'),
      });
    }
    addCheck(
      'manifest-icons',
      'Manifest icons',
      !iconsOk ? 'fail' : manifest.hasMaskable ? 'pass' : 'warn',
      `${manifest.icons.length} icon(s) declared; 192px "any": ${manifest.has192 ? 'yes' : 'no'}; 512px "any": ${manifest.has512 ? 'yes' : 'no'}; maskable: ${manifest.hasMaskable ? 'yes' : 'no'}.`,
      iconDetails,
    );

    addCheck(
      'manifest-install',
      'Manifest app fields',
      manifestOk ? 'pass' : 'warn',
      `name: ${manifest.name ?? '(none)'}${manifest.shortName ? ` / ${manifest.shortName}` : ''}; display: ${manifest.display ?? '(missing)'}; start_url: ${manifest.startUrl ?? '(missing)'}.`,
      manifestBasics,
    );
  } else {
    addCheck('manifest', 'Web app manifest', 'fail', 'No <link rel="manifest"> was found.', [`Expected something like <link rel="manifest" href="${origin}/manifest.webmanifest"> in <head>.`]);
    addIssue({
      id: 'icons-manifest-missing',
      severity: 'serious',
      title: 'No web app manifest',
      explanation: 'Without a manifest, browsers have no app name, icons, colours, start URL or display mode. "Add to home screen" and install prompts will not offer a proper app-like experience.',
      fix: `Create ${origin}/manifest.webmanifest, link it in <head>, and include name, icons (192×192 and 512×512), start_url, display and colours:\n\n<link rel="manifest" href="${origin}/manifest.webmanifest">\n\n{\n  "name": "Your app",\n  "short_name": "App",\n  "start_url": "/",\n  "display": "standalone",\n  "theme_color": "#1f2937",\n  "background_color": "#ffffff",\n  "icons": [\n    { "src": "/icons/icon-192.png", "sizes": "192x192", "type": "image/png", "purpose": "any" },\n    { "src": "/icons/icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any" }\n  ]\n}`,
    });
  }

  // -------------------------------------------------------------- Splash icon
  const splash = icons.splashIcon;
  if (splash.status === 'ok') {
    addCheck(
      'splash-icon',
      'Splash screen icon',
      splash.fallbackUsed ? 'info' : 'pass',
      `${splash.fallbackUsed ? 'Falls back to' : 'From'} ${splash.source} (${sizeText(splash.width, splash.height)})${splash.note ? `. ${splash.note}` : ''}`,
      attemptLines(splash.attempts),
    );
  } else {
    addCheck('splash-icon', 'Splash screen icon', 'warn', `No usable splash icon (${splash.note ?? splash.status}).`, attemptLines(splash.attempts));
  }

  // -------------------------------------------------------------- Theme colour
  const themeMeta = metaValue(meta, 'theme-color');
  if (themeMeta) {
    addCheck('theme-color', 'Theme colour', 'pass', `Declared in ${themeMeta.label}: ${themeMeta.content}.`, [`Manifest theme_color: ${manifest.themeColor ?? '(none)'}`]);
  } else if (manifest.themeColor) {
    addCheck('theme-color', 'Theme colour', 'pass', `Only in manifest.theme_color (${manifest.themeColor}); no <meta name="theme-color"> for browser UI.`, [`Manifest source: ${manifest.sourceLabel ?? 'manifest'}`]);
  } else {
    addCheck('theme-color', 'Theme colour', 'warn', 'No theme colour in <meta name="theme-color"> or the manifest.');
    addIssue({
      id: 'icons-theme-color-missing',
      severity: 'minor',
      title: 'No theme colour declared',
      explanation: 'Browsers tint the toolbar or status bar with theme-color, and installed PWAs use it for the title bar. Without one the browser shows its default UI colour, which may clash with the site.',
      fix: 'Add a colour that matches your header and works in light and dark mode:\n\n<meta name="theme-color" content="#1f2937">\n<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#0b1220">\n\nAlso set "theme_color" in the manifest.',
    });
  }

  // --------------------------------------------------------------- PWA install
  const url = new URL(finalUrl);
  const secureContext = url.protocol === 'https:' || isLoopbackHost(url.hostname);
  if (!secureContext && manifest.status === 'ok') {
    addIssue({
      id: 'icons-pwa-insecure-context',
      severity: 'moderate',
      title: 'Page is not in a secure context',
      explanation: 'Browsers only offer installation and service-worker features on HTTPS (or localhost). On plain HTTP to a network address, visitors will not be prompted to install the app.',
      fix: 'Serve the site over HTTPS with a valid certificate, then test installation from that address (localhost and 127.0.0.1 count as secure contexts for development).',
      evidence: `Scanned URL uses ${url.protocol.replace(':', '')} at ${url.host}.`,
    });
  }
  addCheck(
    'pwa-install',
    'PWA install readiness',
    pwa.installable ? 'pass' : 'info',
    pwa.installable
      ? 'Local heuristic says the main install signals are present (manifest, name, 192/512 icons, display, start_url, secure context).'
      : 'Local heuristic says the page is not installable as-is; see notes.',
    pwa.installNotes,
  );

  return { checks, issues };
}
