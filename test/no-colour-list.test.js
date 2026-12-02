import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// The home page once carried a hand-kept list of older calendar events and their colours. Colours
// now come from each event's "Label:" tag, which the club app reads too, so the list stays gone.
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('the home page has no hand-kept event colour list', () => {
  assert.doesNotMatch(html, /EVENT_LABELS/);
  assert.doesNotMatch(html, /\|Heathcote Loop/);
  assert.doesNotMatch(html, /function eventKey/);
});

test('the home page uses the shared multi-label calendar helper', () => {
  assert.match(html, /from '\.\/app\/ride-calendar\.js'/);
  const helper = readFileSync(new URL('../app/ride-calendar.js', import.meta.url), 'utf8');
  assert.match(helper, /function labelsFromDescription/);
  assert.match(helper, /LABEL_ALIASES/);
});
