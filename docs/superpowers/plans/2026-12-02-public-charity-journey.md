# Public Charity Website Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans inline, task by task. Root coordinates independent review; this worker must not spawn agents or commit.

**Goal:** Make the website charity page a safe public front door to the shared guest event and booking service.

**Architecture:** Add strict public-event consumer helpers alongside existing legacy helpers in `app/site-api.js`. Wire the existing `charity.html` to those helpers and retain its current form and anchor contracts. No duplicate records or new dependencies.

**Tech Stack:** Existing static HTML/CSS, browser ES modules, Node built-in test runner.

**Spec:** `docs/superpowers/specs/2026-12-02-public-charity-journey.md`.

## Global constraints

- Only page/API/test/spec/plan files in this slice; no generated app pages or deployment.
- New endpoint failures must not fall back to `/charity-rides` or look like empty data.
- Keep older helpers, payloads, `#ride-UUID` anchors, branding and exact app links compatible.
- Discovery, booking, payment, declaration and arrival remain separate.

## Review focus

- Malformed payload or failed network: error and Retry, no stale forms or private fallback.
- Full/closed/cancelled/postponed/finished: correct action availability; full still allows listed helpers.
- Malicious HTML, URL mismatch or an extra private field: escaped, rejected or omitted.
- Melbourne DST and exclusive all-day end: honest start/end date labels.
- Double submission, empty helper choice and a lost response: no false confirmation or overwritten booking.

## Tasks

- [x] Add RED tests in `test/guest-charity.test.js` for strict read/error/empty handling, safe rendering/statuses/times/links and strict booking payloads/refusals.
- [x] Add `loadGuestCharityEvents`, `guestCharityEventHtml`, `sendGuestCharitySignup` and small pure helpers in `app/site-api.js`; retain legacy helpers unchanged in behavior. Run focused tests GREEN.
- [x] Wire `charity.html` to public events and strict bookings, with refresh/error/empty states, truthful success and app return links. Inspect craft and keyboard/mobile markup; preserve scope.
- [x] Run `npm test`, script syntax and `git diff --check`. Record results and hand off independent review. No deployment or commits.

## Results and review handoff

- RED observed for missing new exports, then for the helper-only job incorrectly marked optional. New consumer and legacy API checks: **17/17 pass**.
- Full website `npm test`: **75 pass, 0 fail, 1 existing iPhone-association skip** (76 total). `node --check app/site-api.js`, all three inline charity scripts and JSON structured data pass; `git diff --check` clean.
- Browser proof used actual Chrome through CUA, synthetic-only local server at `http://127.0.0.1:8783/__preview/happy/charity.html`. Server code lives outside the repository at `C:\Users\trish\.codex\tmp\rustnuts-guest-website-preview.mjs`, managed exec session 74673. It replaces the API host only in served JS; all reads, bookings and visit pings stay local. `/__preview/empty/charity.html` and `/__preview/unavailable/charity.html` exercise empty/error states.
- Checked desktop and 390×844/320×844 layouts, title/cause/time/location/status and exact app links, expanded booking controls, synthetic rider plus pillion success, full-event helper success, no-events state, unavailable state and Retry. Both narrow viewports had document scrollWidth equal clientWidth (375 and 305px respectively after scrollbar). Confirmations have the intended body font and readable green text on steel, with inputs removed after success. Temporary viewport reset; test tab closed.
- Craft pass found and corrected the helper-only job label: required when bikes are full, conditional on not riding otherwise. Native details/summary and existing labelled controls preserve keyboard access; Retry cannot erase an in-flight booking form.
- Independent review and actual hosted-service rollout remain root-owned release gates. No source page was deployed and no real reservation was created.

Independent review completed: no Critical or Important findings. The reviewer independently ran the 75 passing tests (one existing skip), API and all three inline script syntax checks, JSON structured-data parsing and whitespace checks. All 33 previous exports remain compatible, and four legacy card variants produce identical HTML to the base revision. The eight generated files match committed bytes. The reviewer did not repeat browser or hosted database tests; deployment must follow the new migration and site-api.

## Generated artifact audit (root-requested)

The freshly cloned sibling repository initially caused exact-text app and sitemap checks to fail. Root approved a full-history fetch, which resolved sitemap dates. Remaining differences were exclusively CRLF checkout bytes: sitemap, styles.css brand block, index.html generated links and five app pages. Restored these untouched working-copy files to their committed LF bytes with root approval; **no git-content diff** and no generation, dates, colours, copy or links changed. App generated-artifact tests now **14/14 pass**. The stencil font and all 17 Chris road-rule diagrams match the app byte-for-byte. Do not run `build:site` to fix these checkout-only differences.
