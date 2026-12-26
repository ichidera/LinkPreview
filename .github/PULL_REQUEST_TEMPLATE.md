## Summary

<!-- What problem does this change solve, and how? Keep it focused on one topic. -->

## What changed

-

## Tests run

- [ ] `npm run build`
- [ ] `npm run smoke`
- [ ] `npm test`
- [ ] `npm run test:e2e`

## Checklist

- [ ] The tool's own UI makes no external requests; no CDNs, remote fonts, analytics, telemetry or online validators were added
- [ ] Scanned-page values are rendered as text only (no HTML injection), and the exported report stays script-free and offline
- [ ] Third-party requests are still blocked by default and listed; `.onion` targets still go through Tor only
- [ ] New limits and thresholds are named constants; no dead code, debug output or leftover scratch files
- [ ] Tests or fixtures cover the change, including a hostile-text case when new scanned text is displayed
- [ ] `README.md` or `CONTRIBUTING.md` is updated when behaviour, configuration, scripts or scoring change
- [ ] No secrets, local paths, exported reports or other gitignored artifacts are included
