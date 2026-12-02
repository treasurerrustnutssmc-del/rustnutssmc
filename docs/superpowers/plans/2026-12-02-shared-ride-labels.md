# Shared public ride labels

Bounded repair under Jeff's autonomous app and website instruction. Preserve the existing Rustnuts visual identity and one shared calendar source. The canonical design/plan is in the sibling app checkout under `docs/superpowers/specs/2026-12-02-website-ride-labels-design.md` and the matching plan.

`app/ride-calendar.js` now gives the home calendar and chapter lists one tested interpretation of typed ride labels, host, guest welcome, legacy Label tags and Melbourne event days. Whole-club rides appear once in both chapter lists, while the calendar's existing category colours remain. Cancelled rides remain visible. Media, branding, charity forms and publication permissions are unchanged.

The app's new `public_rides_labeled()` projection and existing `/rides` API carry this information. Deploy migration 150 before its Edge adapter. This website tolerates the old single-label feed, though full labels require the new adapter. The old public SQL RPC remains compatible. No change has been deployed.

Tests: 82 passed, one skipped. Seven calendar scenarios cover mixed labels, fallback, malicious/duplicate labels, Melbourne dates/exclusive ends, cancellation, absent/unsafe event links and visitor-timezone/DST independence. Synthetic desktop/390px/320px previews verified both chapter lists and readable wrapping. Independent review and focused re-review found no remaining important issues.

Observed repair: FullCalendar rendered a literal `undefined` link for app events with no external link. The mapper now omits the URL entirely unless it is valid HTTPS; no made-up event destination is supplied.

Review also caught the grid using the visitor's local timezone while the chapter lists used Melbourne. For the installed FullCalendar 6.1.15 global bundle, the helper converts instants with Intl into Melbourne wall times and offsets, and the calendar uses named-zone UTC coercion plus a matching now callback. This follows https://legacy.fullcalendar.io/v6/timeZone and adds no timezone package. A red-to-green test covers summer/winter, the October DST jump, four visitor zones and unchanged all-day dates. Rendered with a temporary Los Angeles browser timezone, the synthetic 4 December 13:30 UTC ride appeared on 5 December at 12:30 am, matching both lists. The override was cleared. All four synthetic app event links remained absent, not `/undefined`.
