import type { ManualChecklistGroup } from '../shared/types.js';

const CHECKLIST: ManualChecklistGroup[] = [
  {
    title: 'Search visibility',
    items: [
      'Search for the page’s main keyword(s) and compare the title and description with the top results; confirm the page matches search intent.',
      'Verify indexing, queries and rich-result reports in Google Search Console / Bing Webmaster Tools after launch.',
      'Confirm titles and descriptions are unique across the site and spot-check how they are rewritten in results.',
      'Validate structured data with a schema validator where JSON-LD is used.',
      'Review thin, duplicate or outdated pages and decide whether to improve, consolidate or redirect them.',
    ],
  },
  {
    title: 'Social & share cards',
    items: [
      'Run the live URL through each platform’s own card debugger while online (Facebook Sharing Debugger, LinkedIn Post Inspector, X Card Validator) and refresh cached cards.',
      'Open the link in WhatsApp, Telegram, Slack, Discord and iMessage on real devices to confirm cropping, dark mode and small-image behaviour.',
      'Check that the share image still reads well when platforms crop it to a square or wide strip (keep key content in the centre).',
      'Check how the preview reads alongside a personal message, not only on its own.',
    ],
  },
  {
    title: 'Icons & PWA',
    items: [
      'Install the app on a real Android device (Chrome) and iPhone/iPad (Safari “Add to Home Screen”); check icon, name, splash screen, standalone window and orientation.',
      'Verify the maskable icon’s safe zone: keep key artwork inside the central 80% circle.',
      'Test offline launch, update prompts and caching behaviour on a real device (service workers are not exercised by the scanner).',
      'Check the home-screen icon against light and dark wallpapers.',
    ],
  },
  {
    title: 'Accessibility',
    items: [
      'Complete the main task using only the keyboard (Tab, Shift+Tab, Enter, Space, Escape).',
      'Test with a screen reader (NVDA or JAWS on Windows, VoiceOver on macOS/iOS, TalkBack on Android), including images and forms.',
      'Zoom to 200% and 400% and confirm text reflows without horizontal scrolling; check prefers-reduced-motion.',
      'Trigger form validation errors, empty states, loading states, menus and modals, and check their focus handling and announcements.',
      'Check that focus is trapped inside open dialogs and returns to the triggering control when they close.',
    ],
  },
  {
    title: 'Performance, privacy & security',
    items: [
      'Measure with browser DevTools throttling (Slow 4G / mid-tier CPU) and real devices; local lab timings are not field data.',
      'After launch, review Core Web Vitals field data (CrUX / Search Console) for real users.',
      'Review cookies, consent banners and third-party requests/trackers against applicable privacy rules (GDPR/ePrivacy).',
      'Exercise interactive states: carousels, menus, lazy-loaded images, infinite scroll and embedded media.',
      'Check HTTP security headers, http→https and www/non-www redirects, and confirm the canonical host you want.',
    ],
  },
];

/** Tasks that cannot be verified locally or automatically and need a human/real device. */
export function buildManualChecklist(): ManualChecklistGroup[] {
  return CHECKLIST.map((group) => ({ title: group.title, items: [...group.items] }));
}
