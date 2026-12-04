import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rideToEvent } from '../app/site-api.js';
import { eventLabels, eventChapters, eventLabel, cleanDescription, upcomingByChapter, eventLabelText, eventDateLabel, calendarEvent, melbourneCalendarTime } from '../app/ride-calendar.js';

const raw = { id: 'r1', title: 'Pre Xmas Pub Run', starts_at: '2026-12-05T00:00:00Z', ends_at: null,
  all_day: false, category: 'supported', labels: ['north', 'club', 'supported'], host_category: 'north',
  guests_welcome: false, location: 'Public park', notes: null, cancelled_at: null };

test('one North-hosted whole-club supported ride appears once under both chapters', () => {
  const event = rideToEvent(raw);
  assert.deepEqual(eventLabels(event), ['North', 'Rustnuts', 'Supported Club Rides']);
  assert.deepEqual(eventChapters(event), ['West', 'North']);
  assert.equal(eventLabel(event), 'Supported Club Rides');
  assert.equal(eventLabelText(event), 'Hosted by North · Whole club · Supported Club Rides');
  const grouped = upcomingByChapter([event], '2026-12-02');
  assert.equal(grouped.West.length, 1); assert.equal(grouped.North.length, 1);
  assert.doesNotMatch(eventLabelText(event), /Guests/);
  assert.match(eventLabelText(rideToEvent({ ...raw, guests_welcome: true })), /Guests welcome/);
});

test('legacy feeds parse repeated and comma-separated tags without inventing a host or guest welcome', () => {
  const event = { summary: 'Legacy', start: { date: '2026-12-05' }, description: 'Label: North, Whole club<br>Label: Supported Club Rides\nMeet at the pub' };
  assert.deepEqual(eventLabels(event), ['North', 'Rustnuts', 'Supported Club Rides']);
  assert.deepEqual(eventChapters(event), ['West', 'North']);
  assert.equal(cleanDescription(event), 'Meet at the pub');
  assert.deepEqual(eventChapters({ description: 'Label: West' }), ['West']);
  assert.deepEqual(eventChapters({ description: 'Label: Non-Nuts Events' }), []);
  assert.equal(eventLabelText({ description: 'Label: North' }), 'North');
});

test('typed labels beat stale prose, are deduplicated and cannot insert markup', () => {
  const event = rideToEvent({ ...raw, labels: ['north', 'club', 'club', '<script>'], notes: 'Label: West' });
  assert.deepEqual(eventLabels(event), ['North', 'Rustnuts']);
  assert.doesNotMatch(eventLabelText(event), /<|West/);
  assert.deepEqual(eventLabels({ labels: ['North', 'North'], description: 'Label: West' }), ['North']);
});

test('Melbourne days and exclusive all-day ends keep current multi-day rides but remove finished ones', () => {
  const timed = rideToEvent({ ...raw, starts_at: '2026-12-01T13:30:00Z', ends_at: '2026-12-03T01:00:00Z' });
  assert.match(eventDateLabel(timed), /2 December 2026/);
  const allDay = { ...timed, start: { date: '2026-12-01' }, end: { date: '2026-12-03' } };
  assert.equal(upcomingByChapter([timed, allDay], '2026-12-02').North.length, 2);
  assert.equal(upcomingByChapter([timed, allDay], '2026-12-03').North.length, 1);
  assert.equal(upcomingByChapter([timed, allDay], '2026-12-04').North.length, 0);
  assert.equal(upcomingByChapter([{ ...timed, start: { dateTime: 'nonsense' } }], '2026-12-02').North.length, 0);
});

test('cancelled rides remain labelled and visible through their day', () => {
  const event = rideToEvent({ ...raw, cancelled_at: '2026-12-01T00:00:00Z' });
  assert.match(event.summary, /^CANCELLED:/);
  assert.equal(upcomingByChapter([event], '2026-12-05').North.length, 1);
});

test('calendar events never link to undefined or an unsafe destination', () => {
  const event = rideToEvent(raw);
  assert.equal(Object.hasOwn(calendarEvent(event), 'url'), false);
  assert.equal(calendarEvent({ ...event, htmlLink: 'https://calendar.google.com/calendar/event?eid=test' }).url, 'https://calendar.google.com/calendar/event?eid=test');
  for (const htmlLink of ['undefined', 'javascript:alert(1)', '//example.invalid', 'http://example.invalid']) {
    assert.equal(Object.hasOwn(calendarEvent({ ...event, htmlLink }), 'url'), false);
  }
});

test('calendar wall times use Melbourne in every visitor timezone, including midnight and DST', () => {
  const original = process.env.TZ;
  try {
    for (const zone of ['Australia/Melbourne', 'America/Los_Angeles', 'Pacific/Honolulu', 'UTC']) {
      process.env.TZ = zone;
      assert.equal(melbourneCalendarTime('2026-12-04T13:30:00Z'), '2026-12-05T00:30:00+11:00');
      const event = calendarEvent(rideToEvent({ ...raw, starts_at: '2026-12-04T13:30:00Z', ends_at: '2026-12-04T14:30:00Z' }));
      assert.equal(event.start, '2026-12-05T00:30:00+11:00', zone);
      assert.equal(event.end, '2026-12-05T01:30:00+11:00', zone);
      assert.equal(calendarEvent(rideToEvent({ ...raw, starts_at: '2026-06-04T14:30:00Z' })).start, '2026-06-05T00:30:00+10:00', zone);
      assert.equal(calendarEvent(rideToEvent({ ...raw, starts_at: '2026-10-03T15:30:00Z' })).start, '2026-10-04T01:30:00+10:00', zone);
      assert.equal(calendarEvent(rideToEvent({ ...raw, starts_at: '2026-10-03T16:30:00Z' })).start, '2026-10-04T03:30:00+11:00', zone);
      const allDay = calendarEvent({ start: { date: '2026-12-05' }, end: { date: '2026-12-06' } });
      assert.equal(allDay.start, '2026-12-05'); assert.equal(allDay.end, '2026-12-06');
    }
  } finally {
    if (original === undefined) delete process.env.TZ; else process.env.TZ = original;
  }
});
