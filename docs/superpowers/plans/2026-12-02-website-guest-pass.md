# Website guest pass implementation

1. Add failing pure booking, response boundary and transient photo tests.
2. Extract shared booking validation, retain the booking form and implement one in-memory request per selected event with idempotent retry.
3. Render a separate session panel with approved state, explicit RSVP and photo controls; clear private content on lifecycle changes.
4. Exercise focused and full website tests, synthetic phone/desktop fixture and whitespace checks. Root owns integration and publication decisions.

## Reviewed checkpoint

Implemented using existing atomic guest-pass services; no new backend, native package or hosted action. Independent review found three P2 issues: unavailable meet-ups lacked Leave, there was no explicit Forget control, and public-event refresh left private information stale. All three have red-to-green regression coverage and a clean narrow re-review (27 focused tests). Single-person copy is corrected. The booked marker survives local forgetting and public redraws.

Root used the built-in browser controls against loopback fictional fixtures at 390/320px. Verified a lost booking reply locks the original form and recovers the existing receipt; joining/leaving; withdrawal followed by leaving an unavailable group; cancellation clearing host instructions/images/actions; failed public and private refresh clearing old content; failed photo loading leaving joining usable; two-second image expiry; and Forget confirmation followed by public refresh without a new booking form. No actual guest information or photos were used. The fixture uses the existing logo solely as a synthetic image, not a real host portrait.

After regenerating sitemap.xml for the changed home-page date, the full website suite passed: 93 tests, 92 passed, one existing iPhone association skip, zero failed. This does not establish hosted services or native deep-link behavior. Source status is feature-branch only; deployment requires the matching database/Edge services first. Session-only pass recovery after leaving/reloading remains unavailable and the page explains this limitation.

The builder's extra local-check command (second fixture plus browser-debug endpoint query) was rejected before execution with “blocked by policy”; it was not retried. Root's verification used the already-running fixture and built-in browser controls. No additional browser process or direct debug-endpoint control was used by root.
