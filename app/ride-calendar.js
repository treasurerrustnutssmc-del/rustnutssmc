// One public event model drives both the calendar and chapter lists.
import { melbourneDate, RIDE_LABELS } from './site-api.js';

export const CALENDAR_TIME_ZONE = 'Australia/Melbourne';
const calendarClock = new Intl.DateTimeFormat('en-GB', { timeZone: CALENDAR_TIME_ZONE,
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
// FullCalendar 6's named-zone mode without a plugin keeps wall times and ignores
// offsets. Convert each instant with Intl first, including Melbourne's DST offset.
// https://legacy.fullcalendar.io/v6/timeZone#without-a-plugin-utc-coercion
export function melbourneCalendarTime(value = new Date()) {
  const instant = new Date(value);
  if (!Number.isFinite(instant.getTime())) return null;
  const p = Object.fromEntries(calendarClock.formatToParts(instant).map(({ type, value }) => [type, value]));
  const minutes = Math.round((Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second)
    - Math.floor(instant.getTime() / 1000) * 1000) / 60000);
  const offset = `${minutes < 0 ? '-' : '+'}${String(Math.floor(Math.abs(minutes) / 60)).padStart(2, '0')}:${String(Math.abs(minutes) % 60).padStart(2, '0')}`;
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}${offset}`;
}

export const LABEL_COLORS = { North: '#000000', West: '#D2D2D2', Rustnuts: '#B92632',
  'Supported Club Rides': '#0B8043', 'Non-Nuts Events': '#8E24AA' };
export const LABEL_ALIASES = { north: 'North', west: 'West', rustnuts: 'Rustnuts', club: 'Rustnuts',
  'whole club': 'Rustnuts', 'whole-club': 'Rustnuts', 'supported club rides': 'Supported Club Rides',
  'supported club ride': 'Supported Club Rides', supported: 'Supported Club Rides',
  'non-nuts events': 'Non-Nuts Events', 'non nuts events': 'Non-Nuts Events',
  'non-nuts event': 'Non-Nuts Events', 'non nuts event': 'Non-Nuts Events' };
const LABEL_TAG = /labels?\s*:\s*([^\n\r<]+)/gi;
const plain = item => String(item?.description ?? '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div)>/gi, '\n');
const known = value => Object.values(RIDE_LABELS).includes(value);

export function labelsFromDescription(item) {
  const labels = [];
  for (const match of plain(item).matchAll(LABEL_TAG)) for (const value of match[1].split(/[,;|]/)) {
    const label = LABEL_ALIASES[value.trim().toLowerCase().replace(/\s+/g, ' ')];
    if (known(label) && !labels.includes(label)) labels.push(label);
  }
  return labels;
}
export function eventLabels(item) {
  return Array.isArray(item?.labels) ? [...new Set(item.labels.filter(known))] : labelsFromDescription(item);
}
export function eventLabel(item) {
  if (known(item?.primaryLabel)) return item.primaryLabel;
  const labels = eventLabels(item);
  return ['Supported Club Rides', 'Non-Nuts Events', 'Rustnuts', 'North', 'West'].find(label => labels.includes(label)) ?? null;
}
export function eventColor(item) { return LABEL_COLORS[eventLabel(item)] ?? '#A71111'; }
export function calendarEvent(item) {
  const color = eventColor(item);
  let url;
  try { const parsed = new URL(item.htmlLink); if (parsed.protocol === 'https:') url = parsed.href; } catch { /* App events have no external calendar link. */ }
  return { title: item.summary || '(No title)', start: item.start.dateTime ? melbourneCalendarTime(item.start.dateTime) : item.start.date,
    end: item.end?.dateTime ? melbourneCalendarTime(item.end.dateTime) : item.end?.date, allDay: !item.start.dateTime,
    backgroundColor: color, borderColor: color, ...(url ? { url } : {}) };
}
export function eventChapters(item) {
  const labels = eventLabels(item);
  return labels.includes('Rustnuts') ? ['West', 'North'] : ['West', 'North'].filter(chapter => labels.includes(chapter));
}
export function eventLabelText(item) {
  const labels = eventLabels(item);
  const host = ['North', 'West'].includes(item?.hostChapter) && labels.includes(item.hostChapter) ? item.hostChapter : null;
  return [...(host ? [`Hosted by ${host}`] : []), ...labels.filter(label => label !== host).map(label => label === 'Rustnuts' ? 'Whole club' : label),
    ...(item?.guestsWelcome === true ? ['Guests welcome'] : [])].join(' · ');
}
export function cleanDescription(item) {
  return plain(item).replace(LABEL_TAG, '').replace(/<a\b[^>]*>([\s\S]*?)<\/a>/gi, '$1')
    .replace(/<[^>]+>/g, '').replace(/&nbsp;/gi, ' ').replace(/\n{3,}/g, '\n\n').trim();
}
function day(value) {
  if (typeof value?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.date)) return value.date;
  return typeof value?.dateTime === 'string' ? melbourneDate(value.dateTime) : null;
}
export function eventDateLabel(item) {
  const date = day(item?.start);
  return date ? new Date(`${date}T12:00:00Z`).toLocaleDateString('en-AU', { timeZone: 'Australia/Melbourne', day: 'numeric', month: 'long', year: 'numeric' }) : '';
}
export function upcomingByChapter(items, today = melbourneDate(new Date().toISOString())) {
  const result = { West: [], North: [] };
  for (const item of items) {
    const start = day(item?.start), end = day(item?.end);
    if (!start) continue;
    // Google all-day ends are exclusive. Timed ends include their Melbourne date.
    const active = item?.start?.date && end && end > start ? end > today : (end && end > start ? end : start) >= today;
    if (!active) continue;
    for (const chapter of eventChapters(item)) result[chapter].push({ item, startDate: new Date(item.start.dateTime ?? `${start}T00:00:00Z`) });
  }
  for (const rows of Object.values(result)) rows.sort((a, b) => a.startDate - b.startDate || String(a.item.id ?? '').localeCompare(String(b.item.id ?? '')));
  return result;
}
