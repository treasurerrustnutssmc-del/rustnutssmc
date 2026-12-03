# Optional website pass recovery checkpoint

3 December 2026, Australia/Sydney. Held source candidate; not deployed.

Confirmed event passes can be remembered explicitly on the guest's own browser. Storage holds only the private key, event/pass references and expiry. Reload uses state reads, never another booking. Unconfirmed bookings remain in memory with the existing exact-request retry and a leave-page warning. Forget verifies removal and does not cancel the booking. A storage change from another tab closes the old view.

The independent reviewer found no Critical or Important findings. A minor redundant token copy passed to the view was removed; the view now receives only receipt references and expiry. Phone testing exposed stale Checking text after a failed refresh; that now has accurate failure/retry wording. Both fixes have red-to-green regressions and clean re-review (28 independently run focused tests).

Full website tests: 107 total, 106 passed, zero failures, one existing iPhone-association skip. Diff whitespace check passed. Root's local fictional preview at 390 and 320 pixels verified booking, default-off Remember, explicit save, reload recovery, failed pass refresh with private details hidden and no new booking form, successful retry, explicit Forget and reload without the pass. The copy-only follow-up was checked through its regression tests. No actual guest details, messages, booking service or hosted data were used.

The authoritative app policy and both generated privacy copies were updated to 03/12/2026. Browser storage is not the phone app's secure storage; the shared/public-device warning is explicit. The same policy revision describes the separate held member-tool additions. These source branches must be reconciled together before publication.

Pre-existing changes in styles.css and the other app information pages were left outside this feature commit. Physical phone browsers, hosted event revocation/expiry and production activation remain release gates. No SQL, native dependency, deployment, outgoing message or paid service was added.
