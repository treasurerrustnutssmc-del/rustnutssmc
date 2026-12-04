# Public charity journey: website consumer

Bounded extension of the existing charity page, approved under the user's autonomous build instruction. The club website is the public front door; the app and website use the same rides, charity settings, reservations and declaration service. No duplicate event records or new membership requirement.

## Contract and scope

Modify only `app/site-api.js`, `charity.html`, focused tests and these design/plan documents. Preserve the existing header, logo, stencil typeface, palette, navigation, page anchors and all other pages. The consumer uses `GET /guest-charity-events` and `POST /guest-charity-signup` from the existing site-api host. The app migration requires charity publication AND a feed ride or explicitly website-published app ride. There is no fallback to the broader legacy list. Existing exported legacy helpers remain compatible for old consumers.

Discovery must work when a declaration is unavailable. Show title, cause, public description, Melbourne date/start/end or inclusive all-day range, location, available bike places, booking deadline and safe event status. Preserve rider, pillion, additional guest and helper inputs and their existing validation/payload. Full bike places may still accept listed helpers. Cancelled/postponed/finished/closed events expose no new-booking form. The server remains authoritative about capacity, publication, helper jobs and duplicate email refusal.

The exact existing app URL in `event_url` remains reachable for published events, including full or closed bookings, independently of declaration readiness. Accept only the known club app route for the same ride UUID; never arbitrary returned links. Do not publish member records, private notes, attendee details or speculative organiser/buddy contacts. Escape all event text before rendering.

## Experience and craft

Operate mode inside the established Rustnuts website. A visitor first sees the event and cause, then time/location/status, then chooses to book or continue in the app. Keep forms legible and keyboard accessible at 320/390px. Put metadata below the event heading. Use existing stencil headings, body text, colours and form styles. Preserve actual artwork; no new imagery.

Loading, empty and unavailable are different states. An unavailable or malformed API response gives a recoverable error and Retry; it never says there are no events. Retrying clears stale booking controls. Success acknowledges a reservation only and does not imply a payment, declaration or arrival. Each riding participant uses the existing declaration flow; do not alter or activate legal forms. Existing email contact remains the fallback for changing bookings.

## Delivery boundaries

Install app guest migration and deploy the updated existing site-api before publishing this consumer. This work changes local sources only. No `build:site` generation, website deployment, hosted writes, messages, spend, native dependency, commits or unrelated page edits. Root owns independent review and browser proof, and gates deployment.
