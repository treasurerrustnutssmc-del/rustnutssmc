import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SITE_API, GUEST_EVENT_WORDS, loadGuestCharityEvents, guestCharityEventHtml, guestEventWhen, sendGuestCharitySignup } from '../app/site-api.js';

const id = '00000000-0000-0000-0000-00000000e711';
const appUrl = 'https://treasurerrustnutssmc-del.github.io/RUSTNUTS-APP/ride-68e58a114b/?charity=' + id;
const event = { rideId: id, title: 'Ride for <Kids>', startsAt: '2026-12-07T00:00:00Z', endsAt: '2026-12-07T03:00:00Z',
  allDay: false, location: 'Public park', cause: 'Local relief', about: 'A public description', jobs: ['BBQ'],
  places: 10, placesLeft: 2, closesOn: null, bookingOpen: true, status: 'on', declarationAvailable: false, event_url: appUrl };
const input = { ride: id, name: ' Visitor ', email: 'VISITOR@example.com', phone: '', riding: true, pillion: true, guests: 0,
  guestNames: '', job: '', notes: '', website: '' };

test('website guest discovery uses the strict endpoint only, drops unknown fields and distinguishes unavailable from empty', async () => {
  let calls = [];
  const good = await loadGuestCharityEvents(async (url, options) => {
    calls.push(url); assert.equal(options.cache, 'no-store');
    return { ok: true, json: async () => ({ events: [{ ...event, private_notes: 'SECRET', attendees: ['SECRET'] }] }) };
  });
  assert.deepEqual(calls, [SITE_API + '/guest-charity-events']);
  assert.deepEqual(good, { ok: true, events: [event] });
  assert.equal(JSON.stringify(good).includes('SECRET'), false);
  assert.deepEqual(await loadGuestCharityEvents(async () => ({ ok: true, json: async () => ({ events: [] }) })), { ok: true, events: [] });
  for (const response of [async () => { throw new Error('offline'); }, async () => ({ ok: false }),
    async () => ({ ok: true, json: async () => ({ rides: [event] }) }),
    async () => ({ ok: true, json: async () => ({ events: [{ ...event, startsAt: 'bad date' }] }) })]) {
    calls = [];
    const result = await loadGuestCharityEvents(async (...args) => { calls.push(args[0]); return response(...args); });
    assert.deepEqual(result, { ok: false, events: [], error: GUEST_EVENT_WORDS.unavailable });
    assert.equal(calls.length, 1, 'never fall back to the broader legacy list');
  }
});

test('event details and exact app invitation are independent of declaration readiness; all public text is escaped', () => {
  const html = guestCharityEventHtml({ ...event, about: '<script>bad()</script>', jobs: ['<img src=x onerror=bad()>'] });
  assert.match(html, /Ride for &lt;Kids&gt;/);
  assert.match(html, /&lt;script&gt;bad\(\)&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<script|<img/);
  assert.ok(html.includes(`id="ride-${id}"`), 'existing shared anchors remain valid');
  assert.ok(html.includes(`href="${appUrl}"`));
  assert.match(html, /declaration is not open/i);
  assert.match(html, /<form/);
  for (const event_url of ['https://bad.example/', appUrl + '&email=private', appUrl.replace(id, 'another-id'), 'javascript:bad()']) {
    assert.doesNotMatch(guestCharityEventHtml({ ...event, event_url }), /href="(?:https|javascript)/);
  }
});

test('closed and changed events stay discoverable, while only full rides with listed helper jobs keep a form', () => {
  for (const state of [{ status: 'cancelled' }, { status: 'postponed' }, { status: 'finished' }, { bookingOpen: false }]) {
    const html = guestCharityEventHtml({ ...event, ...state });
    assert.doesNotMatch(html, /<form/);
    assert.ok(html.includes(`href="${appUrl}"`));
  }
  assert.match(guestCharityEventHtml({ ...event, status: 'cancelled' }), /Cancelled/);
  assert.match(guestCharityEventHtml({ ...event, status: 'postponed' }), /Postponed/);
  const full = guestCharityEventHtml({ ...event, placesLeft: 0 });
  assert.match(full, /<form/);
  assert.match(full, /Helpers are still welcome/);
  assert.match(full, /Helping with <span class="optional">\(required\)<\/span>/);
  assert.match(full, /name="riding"[^>]*disabled/);
  assert.doesNotMatch(guestCharityEventHtml({ ...event, placesLeft: 0, jobs: [] }), /<form/);
});

test('Melbourne times and exclusive all-day ends are explicit', () => {
  assert.match(guestEventWhen(event), /07\/12\/2026.*11:00.*2:00.*Melbourne/);
  const allDay = guestEventWhen({ ...event, allDay: true, startsAt: '2026-12-06T13:00:00Z', endsAt: '2026-12-08T13:00:00Z' });
  assert.match(allDay, /07\/12\/2026.*08\/12\/2026.*All day/);
  assert.doesNotMatch(allDay, /09\/12\/2026/);
  assert.match(guestEventWhen({ ...event, startsAt: '2027-04-03T22:00:00Z', endsAt: null }), /04\/04\/2027.*8:00/);
});

test('new website bookings use the strict wrapper, preserve payloads and permit helpers when bike places are full', async () => {
  let sent;
  const fetcher = async (url, options) => { sent = { url, body: JSON.parse(options.body) }; return { ok: true, json: async () => ({ ok: true }) }; };
  assert.deepEqual(await sendGuestCharitySignup(input, event, fetcher), { ok: true });
  assert.equal(sent.url, SITE_API + '/guest-charity-signup');
  assert.deepEqual(sent.body, { ...input, name: 'Visitor', email: 'visitor@example.com' });
  assert.deepEqual(await sendGuestCharitySignup({ ...input, riding: false, pillion: false, job: 'BBQ' }, { ...event, placesLeft: 0 }, fetcher), { ok: true });
  const unused = async () => { throw new Error('must refuse before sending'); };
  assert.match((await sendGuestCharitySignup(input, { ...event, placesLeft: 1 }, unused)).error, /full/);
  assert.match((await sendGuestCharitySignup(input, { ...event, status: 'postponed' }, unused)).error, /closed/);
  assert.match((await sendGuestCharitySignup({ ...input, ride: '00000000-0000-0000-0000-00000000e712' }, event, unused)).error, /isn’t taking/);
  assert.match((await sendGuestCharitySignup({ ...input, riding: false, pillion: false, job: 'Unknown' }, event, unused)).error, /isn’t on the list/);
});

test('a bad or lost response never claims a booking, and server refusals remain clear', async () => {
  const lost = await sendGuestCharitySignup(input, event, async () => { throw new Error('offline'); });
  assert.equal(lost.ok, false);
  const malformed = await sendGuestCharitySignup(input, event, async () => ({ ok: true, json: async () => ({}) }));
  assert.equal(malformed.ok, false);
  const duplicate = 'That email is already on the list for this ride. To change it, email the club.';
  assert.deepEqual(await sendGuestCharitySignup(input, event, async () => ({ ok: false, json: async () => ({ error: duplicate }) })), { ok: false, error: duplicate });
});
