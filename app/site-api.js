// The website's side of the app's site-api door (the app repo's supabase/functions/site-api):
// the sponsors strip on the home page and the Ride With Us join form. Pure functions, so
// `npm test` checks them; index.html wires them to the page.

export const SITE_API = 'https://mfhbvsybudneimgbfjpy.supabase.co/functions/v1/site-api';
export const CHAPTERS = ['west', 'north', 'either'];

// The same words and order as the app and the function, so what the form says before sending
// matches what comes back if something slips past.
export const WORDS = {
  noName: 'Tell us your name.',
  longName: 'Keep your name to 80 characters.',
  badEmail: 'That email address does not look right.',
  noChapter: 'Pick a chapter: West, North or either.',
  longAbout: 'Keep it to 600 characters.',
  offline: 'Could not reach the club just now. Try again in a minute, or email rustnutssmc@outlook.com.',
  thanks: 'Thanks, your enquiry is with the chapter board. Someone will be in touch.',
};
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Why this form can't be sent, or null when it can. */
export function enquiryProblem(input) {
  const name = String(input.name ?? '').trim();
  if (!name) return WORDS.noName;
  if (name.length > 80) return WORDS.longName;
  const email = String(input.email ?? '').trim();
  if (email.length > 200 || !EMAIL.test(email)) return WORDS.badEmail;
  if (!CHAPTERS.includes(input.chapter)) return WORDS.noChapter;
  if (String(input.about ?? '').trim().length > 600) return WORDS.longAbout;
  return null;
}

/** Sends the form; resolves to { ok: true } or { ok: false, error }. Never throws. */
export async function sendEnquiry(input, fetchFn = fetch) {
  const problem = enquiryProblem(input);
  if (problem) return { ok: false, error: problem };
  try {
    const r = await fetchFn(`${SITE_API}/enquiry`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: String(input.name).trim(),
        email: String(input.email).trim(),
        chapter: input.chapter,
        about: String(input.about ?? '').trim(),
        website: String(input.website ?? ''),
      }),
    });
    const body = await r.json().catch(() => ({}));
    if (r.ok) return { ok: true };
    return { ok: false, error: typeof body.error === 'string' && body.error ? body.error : WORDS.offline };
  } catch {
    return { ok: false, error: WORDS.offline };
  }
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const safeHref = (u) => (/^https?:\/\//i.test(String(u ?? '')) ? String(u) : null);

/** The sponsor cards as HTML, or '' when there's nothing to show. */
export function sponsorsHtml(sponsors) {
  if (!Array.isArray(sponsors) || sponsors.length === 0) return '';
  return sponsors.map((s) => {
    const href = safeHref(s.url);
    const logo = safeHref(s.logo);
    const inner = `${logo ? `<img src="${esc(logo)}" alt="" loading="lazy">` : ''}<h3>${esc(s.name)}</h3>${s.blurb ? `<p>${esc(s.blurb)}</p>` : ''}`;
    return href
      ? `<a class="sponsor" href="${esc(href)}" target="_blank" rel="noopener sponsored">${inner}</a>`
      : `<div class="sponsor">${inner}</div>`;
  }).join('');
}

/** Loads the sponsors; resolves to [] on any failure so the strip just stays hidden. */
export async function loadSponsors(fetchFn = fetch) {
  try {
    const r = await fetchFn(`${SITE_API}/sponsors`);
    if (!r.ok) return [];
    const body = await r.json();
    return Array.isArray(body.sponsors) ? body.sponsors : [];
  } catch {
    return [];
  }
}

// The ride list. The app reads the club's Google calendars every quarter hour (its sync-rides
// function) and this feed is its copy, so the website shows what the app shows: the same rides,
// the app's cancellations, and later rides made in the app. Each ride is mapped to the shape the
// home page's calendar code has always used for a Google Calendar event (summary, start, end,
// description with a "Label: West" tag), so the colours, labels and chapter lists work unchanged.
export const RIDE_LABELS = {
  north: 'North',
  west: 'West',
  club: 'Rustnuts',
  supported: 'Supported Club Rides',
  non_nuts: 'Non-Nuts Events',
};

const MELBOURNE_DATE = new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Melbourne', year: 'numeric', month: '2-digit', day: '2-digit' });
/** The Melbourne calendar date (YYYY-MM-DD) of an instant: the app stores an all-day ride as
 *  Melbourne midnight, which the feed returns in UTC, the evening before. */
export function melbourneDate(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : MELBOURNE_DATE.format(d);
}
const LABEL_TAG = /label\s*:\s*[^\n\r<]+/gi;

/** One app ride as a calendar event, or null when it is not a ride the page can show. */
export function rideToEvent(ride) {
  if (!ride || typeof ride !== 'object' || typeof ride.starts_at !== 'string' || typeof ride.title !== 'string') return null;
  const label = RIDE_LABELS[ride.category];
  if (!label) return null;
  const allDay = ride.all_day === true;
  const when = (iso) => (allDay ? { date: melbourneDate(iso) } : { dateTime: iso });
  const start = when(ride.starts_at);
  if (allDay && !start.date) return null;
  const summary = ride.cancelled_at ? `CANCELLED: ${ride.title}` : ride.title;
  // The app's category is the one label the page reads (it takes the first "Label:" tag), so it
  // goes first and any tag typed into the calendar notes is dropped rather than shown twice.
  const lines = [`Label: ${label}`];
  if (ride.location) lines.push(`Where: ${ride.location}`);
  const notes = ride.notes ? String(ride.notes).replace(LABEL_TAG, '').trim() : '';
  if (notes) lines.push(notes);
  return {
    id: ride.id,
    summary,
    start,
    end: ride.ends_at ? when(ride.ends_at) : start,
    description: lines.join('\n'),
    cancelled: Boolean(ride.cancelled_at),
    ...(Array.isArray(ride.labels) ? {
      labels: [...new Set(ride.labels.map(value => RIDE_LABELS[value]).filter(value => typeof value === 'string'))],
      primaryLabel: label,
      hostChapter: ['north', 'west'].includes(ride.host_category) ? RIDE_LABELS[ride.host_category] : null,
      guestsWelcome: ride.guests_welcome === true,
    } : {}),
  };
}

/** Loads the app's public rides as calendar events; resolves to [] on any failure, so the page
 *  falls back to the calendar worker. */
export async function loadRides(fetchFn = fetch) {
  try {
    const r = await fetchFn(`${SITE_API}/rides`);
    if (!r.ok) return [];
    const body = await r.json();
    if (!Array.isArray(body.rides)) return [];
    return body.rides.map(rideToEvent).filter(Boolean);
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------------------
// Charity ride sign-ups (charity.html): the rides whose organiser ticked "Take sign-ups from the
// website" in the app, and a sign-up form under each that posts into the app's sign-up sheet.
// ---------------------------------------------------------------------------

// The same words and order as the app's src/domain/websiteSignups.ts and the function.
export const SIGNUP_WORDS = {
  notOnWebsite: 'This ride isn’t taking sign-ups from the website.',
  closed: 'Sign-ups have closed.',
  noName: 'Tell us your name.',
  longName: 'Keep your name to 80 characters.',
  badEmail: 'That email address does not look right.',
  longPhone: 'Keep the phone number to 30 characters.',
  nothingPicked: 'Say you’re riding, or pick a job to help with.',
  pillionNeedsRider: 'A pillion needs a rider: say you’re riding too.',
  guests: 'Guests: 0 to 10.',
  jobNotListed: 'That job isn’t on the list.',
  tooLong: 'Keep it short: 200 characters for guests’ names, 200 for notes.',
  tooMany: 'Too many sign-ups just now. Try again later, or email the club.',
  full: 'The ride’s full.',
  offline: 'Could not reach the club just now. Try again in a minute, or email rustnutssmc@outlook.com.',
  thanks: 'You’re on the list. The organisers have your details; to change your answer, email the club.',
  none: 'No charity rides are taking sign-ups just now. Keep an eye on the calendar.',
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_GUESTS = 10;
const RIDE_SIGN_IN = 'https://treasurerrustnutssmc-del.github.io/RUSTNUTS-APP/ride-68e58a114b/?charity=';

/** Why this sign-up can't be sent, or null when it can; `jobs` is the ride's helper-job list. */
export function charitySignupProblem(input, jobs) {
  if (!UUID.test(String(input.ride ?? ''))) return SIGNUP_WORDS.notOnWebsite;
  const name = String(input.name ?? '').trim();
  if (!name) return SIGNUP_WORDS.noName;
  if (name.length > 80) return SIGNUP_WORDS.longName;
  const email = String(input.email ?? '').trim();
  if (email.length > 200 || !EMAIL.test(email)) return SIGNUP_WORDS.badEmail;
  if (String(input.phone ?? '').trim().length > 30) return SIGNUP_WORDS.longPhone;
  const riding = input.riding === true;
  const job = String(input.job ?? '').trim();
  if (!riding && !job) return SIGNUP_WORDS.nothingPicked;
  if (!riding && input.pillion === true) return SIGNUP_WORDS.pillionNeedsRider;
  if (!Number.isInteger(input.guests) || input.guests < 0 || input.guests > MAX_GUESTS) return SIGNUP_WORDS.guests;
  if (job && !(Array.isArray(jobs) && jobs.includes(job))) return SIGNUP_WORDS.jobNotListed;
  if (String(input.guestNames ?? '').trim().length > 200 || String(input.notes ?? '').trim().length > 200) return SIGNUP_WORDS.tooLong;
  return null;
}

/** The fields of one sign-up form (a FormData, or anything with .get) as the input above. */
export function signupFromForm(data) {
  const text = (k) => String(data.get(k) ?? '');
  // A blank field (or one a full ride leaves out) is no guests.
  const guestsTyped = text('guests').trim() || '0';
  return {
    ride: text('ride'), name: text('name'), email: text('email'), phone: text('phone'),
    riding: data.get('riding') != null, pillion: data.get('pillion') != null,
    guests: /^\d+$/.test(guestsTyped) ? Number(guestsTyped) : Number.NaN,
    guestNames: text('guestNames'), job: text('job'), notes: text('notes'), website: text('website'),
  };
}

/** Sends the sign-up; resolves to { ok: true } or { ok: false, error }. Never throws. */
export async function sendCharitySignup(input, jobs, fetchFn = fetch) {
  const problem = charitySignupProblem(input, jobs);
  if (problem) return { ok: false, error: problem };
  const riding = input.riding === true;
  try {
    const r = await fetchFn(`${SITE_API}/charity-signup`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        ride: String(input.ride),
        name: String(input.name).trim(),
        email: String(input.email).trim().toLowerCase(),
        phone: String(input.phone ?? '').trim(),
        riding,
        pillion: riding && input.pillion === true,
        guests: input.guests,
        guestNames: String(input.guestNames ?? '').trim(),
        job: String(input.job ?? '').trim(),
        notes: String(input.notes ?? '').trim(),
        website: String(input.website ?? ''),
      }),
    });
    const body = await r.json().catch(() => ({}));
    if (r.ok) return { ok: true };
    return { ok: false, error: typeof body.error === 'string' && body.error ? body.error : SIGNUP_WORDS.offline };
  } catch {
    return { ok: false, error: SIGNUP_WORDS.offline };
  }
}

const MELBOURNE_AU = new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Melbourne', day: '2-digit', month: '2-digit', year: 'numeric' });
const MELBOURNE_TIME = new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Melbourne', hour: 'numeric', minute: '2-digit' });
/** 2027-12-05 or an instant as DD/MM/YYYY (Melbourne). */
export function auDate(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value ?? ''));
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '' : MELBOURNE_AU.format(d);
}

const isRide = (r) => r && typeof r === 'object' && UUID.test(String(r.ride_id)) && typeof r.title === 'string' && typeof r.starts_at === 'string' && typeof r.cause === 'string';

/** One charity ride as a card with its sign-up form, or '' when it isn't a ride the page can show. */
export function charityRideHtml(r) {
  if (!isRide(r)) return '';
  const jobs = Array.isArray(r.jobs) ? r.jobs.filter((j) => typeof j === 'string' && j.trim()) : [];
  const id = String(r.ride_id);
  // Only accept the club app's invitation for this exact ride.
  const signIn = RIDE_SIGN_IN + id;
  const invitation = r.sign_in_url === signIn
    ? `<p class="charity-note">Already booked? Each rider and pillion needs a separate sign-in. <a class="ride-sign-in" href="${esc(signIn)}">Open ride sign-in in the club app</a></p>`
    : '';
  const start = new Date(r.starts_at);
  const when = Number.isNaN(start.getTime()) ? '' : `${auDate(r.starts_at)}${r.all_day ? '' : ` · ${MELBOURNE_TIME.format(start)}`}`;
  const left = typeof r.places_left === 'number' ? r.places_left : null;
  const full = left !== null && left <= 0;
  const open = r.open === true;
  const chips = [
    open && r.closes_on ? `<span class="chip chip-warn">Closes ${esc(auDate(r.closes_on))}</span>` : '',
    !open ? '<span class="chip">Closed</span>' : '',
    left !== null && open ? `<span class="chip ${full ? 'chip-warn' : ''}">${full ? 'Full' : `${left} place${left === 1 ? '' : 's'} left`}</span>` : '',
  ].join('');
  // Closed: no form. Full with jobs: helpers only. Full without jobs: nothing to sign up for.
  let body;
  if (!open) body = `<p class="charity-note">${esc(SIGNUP_WORDS.closed)}</p>`;
  else if (full && jobs.length === 0) body = `<p class="charity-note">${esc(SIGNUP_WORDS.full)}</p>`;
  else body = signupFormHtml(id, jobs, full);
  return `<article class="charity-ride" id="ride-${esc(id)}">
  <div class="charity-head">
    <p class="eyebrow">${esc(when)}${r.location ? ` · ${esc(r.location)}` : ''}</p>
    <h2 class="display">${esc(r.title)}</h2>
    <p class="charity-cause">Raising money for <strong>${esc(r.cause)}</strong></p>
    <div class="chips">${chips}</div>
  </div>
  ${r.about ? `<p class="charity-about">${esc(r.about)}</p>` : ''}
  ${invitation}
  ${body}
</article>`;
}

function signupFormHtml(id, jobs, full, guestHub = false) {
  const jobOptions = jobs.map((j) => `<option value="${esc(j)}">${esc(j)}</option>`).join('');
  return `<form class="enquiry charity-form" data-ride="${esc(id)}" data-jobs="${esc(JSON.stringify(jobs))}" novalidate>
    <input type="hidden" name="ride" value="${esc(id)}">
    ${full ? `<p class="charity-note">${esc(SIGNUP_WORDS.full)} Helpers are still welcome.</p>` : ''}
    <div class="enquiry-row">
      <label>Your name<input type="text" name="name" autocomplete="name" maxlength="80" required></label>
      <label>Email<input type="email" name="email" autocomplete="email" maxlength="200" required></label>
    </div>
    <label>Phone <span class="optional">(optional)</span><input type="tel" name="phone" autocomplete="tel" maxlength="30"></label>
    <fieldset class="enquiry-chapter charity-ride-opts">
      <legend>On the day</legend>
      <label><input type="checkbox" name="riding" ${full ? '' : 'checked'} ${full ? 'disabled' : ''}> I’m riding</label>
      <label><input type="checkbox" name="pillion" ${full ? 'disabled' : ''}> Bringing a pillion</label>
    </fieldset>
    <div class="enquiry-row">
      <label>Guests on bikes <span class="optional">(0 to ${MAX_GUESTS})</span><input type="number" name="guests" inputmode="numeric" min="0" max="${MAX_GUESTS}" value="0" ${full ? 'disabled' : ''}></label>
      <label>Guests’ names <span class="optional">(optional)</span><input type="text" name="guestNames" maxlength="200" ${full ? 'disabled' : ''}></label>
    </div>
    ${jobs.length > 0 ? `<label>Helping with <span class="optional">(${guestHub ? (full ? 'required' : 'choose a job if you’re not riding') : 'optional'})</span><select name="job"><option value="">${guestHub && full ? 'Choose a helper job' : 'Not helping'}</option>${jobOptions}</select></label>` : ''}
    <label>Notes <span class="optional">(optional)</span><textarea name="notes" rows="2" maxlength="200" placeholder="Arriving late, bringing the trailer"></textarea></label>
    <!-- Not for people: left empty by everyone but robots -->
    <label class="enquiry-hp" aria-hidden="true">Website<input type="text" name="website" tabindex="-1" autocomplete="off"></label>
    <p class="enquiry-msg" role="status" aria-live="polite"></p>
    <button type="submit" class="btn btn-primary">Sign Up</button>
  </form>`;
}

/** Loads the charity rides taking website sign-ups; resolves to [] on any failure. */
export async function loadCharityRides(fetchFn = fetch) {
  try {
    const r = await fetchFn(`${SITE_API}/charity-rides`);
    if (!r.ok) return [];
    const body = await r.json();
    return Array.isArray(body.rides) ? body.rides.filter(isRide) : [];
  } catch {
    return [];
  }
}

// The guest hub uses the stricter shared projection. Do not substitute loadCharityRides:
// that legacy endpoint has a different publication contract and must stay compatible.
export const GUEST_EVENT_WORDS = {
  unavailable: 'Could not check the charity events just now. Try again, or email rustnutssmc@outlook.com.',
  none: 'There are no upcoming charity events published for guests at the moment. Check back soon or email the club.',
};
const GUEST_EVENT_FIELDS = ['rideId','title','startsAt','endsAt','allDay','location','cause','about','jobs','places','placesLeft','closesOn','bookingOpen','status','declarationAvailable'];
const isDate = value => typeof value === 'string' && Number.isFinite(Date.parse(value));
const countOrNull = value => value === null || (Number.isInteger(value) && value >= 0);
const textOrNull = value => value === null || typeof value === 'string';
function isGuestEvent(e) {
  return e && typeof e === 'object' && UUID.test(String(e.rideId)) && typeof e.title === 'string' && typeof e.cause === 'string'
    && isDate(e.startsAt) && (e.endsAt === null || isDate(e.endsAt)) && typeof e.allDay === 'boolean'
    && textOrNull(e.location) && textOrNull(e.about) && (e.closesOn === null || /^\d{4}-\d{2}-\d{2}$/.test(e.closesOn))
    && Array.isArray(e.jobs) && e.jobs.every(job => typeof job === 'string' && job.trim())
    && countOrNull(e.places) && countOrNull(e.placesLeft) && typeof e.bookingOpen === 'boolean'
    && ['on','cancelled','postponed','finished'].includes(e.status) && typeof e.declarationAvailable === 'boolean';
}
export const guestEventLink = e => e.event_url === RIDE_SIGN_IN + e.rideId ? e.event_url : null;

/** A failed/malformed read is unavailable, never an empty programme or a private-data fallback. */
export async function loadGuestCharityEvents(fetchFn = fetch) {
  try {
    const response = await fetchFn(`${SITE_API}/guest-charity-events`, { cache: 'no-store' });
    if (!response.ok) throw new Error('Unavailable');
    const body = await response.json();
    if (!Array.isArray(body.events) || !body.events.every(isGuestEvent)) throw new Error('Invalid public event response');
    return { ok: true, events: body.events.map(e => ({ ...Object.fromEntries(GUEST_EVENT_FIELDS.map(key => [key,e[key]])), event_url: guestEventLink(e) })) };
  } catch {
    return { ok: false, events: [], error: GUEST_EVENT_WORDS.unavailable };
  }
}

/** Melbourne times, including the calendar's exclusive all-day end without adding a false day. */
export function guestEventWhen(e) {
  const start = auDate(e.startsAt);
  const end = e.endsAt ? new Date(Date.parse(e.endsAt) - (e.allDay ? 1 : 0)).toISOString() : null;
  const endDate = end ? auDate(end) : null;
  if (e.allDay) return `${start}${endDate && endDate !== start ? ' – ' + endDate : ''} · All day`;
  return `${start} · ${MELBOURNE_TIME.format(new Date(e.startsAt))}${end ? ' – ' + (endDate !== start ? endDate + ' · ' : '') + MELBOURNE_TIME.format(new Date(end)) : ''} (Melbourne time)`;
}

/** Public details come before any form; published events remain useful without a declaration. */
export function guestCharityEventHtml(e) {
  if (!isGuestEvent(e)) return '';
  const open = e.status === 'on' && e.bookingOpen;
  const full = e.placesLeft !== null && e.placesLeft <= 0;
  const status = e.status === 'cancelled' ? 'Cancelled' : e.status === 'postponed' ? 'Postponed' : e.status === 'finished' ? 'Finished'
    : !open ? 'Bookings closed' : full ? 'Bike places full' : 'Bookings open';
  const link = guestEventLink(e);
  const invitation = link ? `<p class="charity-note"><a class="ride-sign-in" href="${esc(link)}">Open this event in the club app</a> — no club account needed.</p>` : '';
  const readiness = e.status !== 'on' ? '' : e.declarationAvailable
    ? '<p class="charity-note">Already booked? Each rider and pillion completes a separate ride declaration in the club app. A booking does not complete it for them.</p>'
    : '<p class="charity-note">The ride declaration is not open. You can still browse this event' + (open ? ' and book a place or helper job' : '') + '. Check back or ask the organiser at the ride desk.</p>';
  const booking = !open ? `<p class="charity-note">${e.status === 'on' ? esc(SIGNUP_WORDS.closed) : 'New bookings are closed. Contact the club about the current plan.'}</p>`
    : `<details class="charity-booking"><summary>${full ? (e.jobs.length ? 'Wait for bike places or offer to help' : 'Wait for bike places') : 'Book a bike or offer to help'}</summary>
      <p class="charity-note">If a rider or organiser already counted you, do not book again. Use the app for your own declaration.</p>
      ${signupFormHtml(e.rideId,e.jobs,false,true)}</details>`;
  return `<article class="charity-ride" id="ride-${esc(e.rideId)}">
    <div class="charity-head"><h2 class="display">${esc(e.title)}</h2>
      <p class="charity-cause">Raising money for <strong>${esc(e.cause)}</strong></p>
      <p class="charity-when">${esc(guestEventWhen(e))}</p>
      <p>${esc(e.location || 'The meeting place has not been published yet. Check with the club before travelling.')}</p>
      <div class="chips"><span class="chip${!open || full ? ' chip-warn' : ''}">${status}</span>
      ${open && e.placesLeft !== null && !full ? `<span class="chip">${e.placesLeft} place${e.placesLeft === 1 ? '' : 's'} on bikes available</span>` : ''}</div>
    </div>
    ${e.about ? `<p class="charity-about">${esc(e.about)}</p>` : ''}
    ${open && e.closesOn ? `<p class="charity-note">Book by ${esc(auDate(e.closesOn))} or ${e.allDay ? 'the end of the first event day' : 'the ride start'}, whichever is earlier.</p>` : ''}
    ${invitation}${readiness}${full && open && e.jobs.length ? '<p>Helpers are still welcome.</p>' : ''}${booking}
  </article>`;
}

/** Same form fields as the legacy website, now checked against the public event before sending. */
export function guestBookingProblem(input, event) {
  if (!isGuestEvent(event) || String(input.ride) !== event.rideId) return SIGNUP_WORDS.notOnWebsite;
  if (event.status !== 'on' || !event.bookingOpen) return SIGNUP_WORDS.closed;
  const problem = charitySignupProblem(input, event.jobs);
  if (problem) return problem;
  const riding = input.riding === true;
  const places = Number(riding) + Number(input.pillion === true) + input.guests;
  if (event.placesLeft !== null && places > event.placesLeft) return SIGNUP_WORDS.full;
  return null;
}

export async function sendGuestCharitySignup(input, event, fetchFn = fetch) {
  const problem = guestBookingProblem(input, event);
  if (problem) return { ok: false, error: problem };
  const riding = input.riding === true;
  try {
    const response = await fetchFn(`${SITE_API}/guest-charity-signup`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ride: String(input.ride), name: String(input.name).trim(), email: String(input.email).trim().toLowerCase(),
        phone: String(input.phone ?? '').trim(), riding, pillion: riding && input.pillion === true, guests: input.guests,
        guestNames: String(input.guestNames ?? '').trim(), job: String(input.job ?? '').trim(), notes: String(input.notes ?? '').trim(), website: String(input.website ?? '') }),
    });
    const body = await response.json();
    if (response.ok && body.ok === true) return { ok: true };
    return { ok: false, error: typeof body.error === 'string' && body.error ? body.error : SIGNUP_WORDS.offline };
  } catch {
    return { ok: false, error: SIGNUP_WORDS.offline };
  }
}

// ---------------------------------------------------------------------------
// Club documents: the Constitution from the app's document library
// ---------------------------------------------------------------------------

export const DOCUMENT_WORDS = {
  offline: 'The club app can’t be reached just now, so here is the Constitution as a PDF.',
  publishedPrefix: 'Published',
  approvedPrefix: 'Approved by',
  commencesPrefix: 'in force from',
};

/** The approving bodies, in the app's words. */
export const APPROVING_BODIES = {
  association_general_meeting: 'Association general meeting',
  association_committee: 'Association Committee',
  full_members: 'Full Members’ vote',
  nec: 'NEC',
  chapter_board: 'Chapter Board',
};

/**
 * The library's text format, as the app reads it (rulesBlocks in the app repo): a line starting
 * "# " is a heading, "- " a bullet, a blank line ends a paragraph, other lines join a paragraph.
 */
export function documentBlocks(body) {
  const blocks = [];
  let para = [];
  const push = (kind, text) => { if (text !== '') blocks.push({ kind, text }); };
  const endPara = () => { push('para', para.join(' ')); para = []; };
  for (const raw of String(body ?? '').split(/\r\n|\r|\n/)) {
    const line = raw.trimEnd();
    const marker = line === '#' || line.startsWith('# ') ? 'heading' : line === '-' || line.startsWith('- ') ? 'bullet' : null;
    if (marker) {
      endPara();
      push(marker, line.slice(1).trim());
    } else if (line === '') {
      endPara();
    } else {
      para.push(line.trim());
    }
  }
  endPara();
  return blocks;
}

/** The line under the heading: label, publication date and the approval facts when recorded. */
export function documentMetaLine(doc) {
  const parts = [];
  if (doc.label) parts.push(doc.label);
  const date = (v) => (v ? auDate(v) : '');
  const published = date(doc.published_at);
  if (published) parts.push(`${DOCUMENT_WORDS.publishedPrefix} ${published}`);
  const body = APPROVING_BODIES[doc.approving_body];
  const approved = date(doc.approved_on);
  const commences = date(doc.commences_on);
  if (body && approved) parts.push(`${DOCUMENT_WORDS.approvedPrefix} ${body} ${approved}${commences ? `, ${DOCUMENT_WORDS.commencesPrefix} ${commences}` : ''}`);
  return parts.join(' · ');
}

/** The document's text as HTML: headings with anchors, bullets grouped into lists, paragraphs. Takes the text or its blocks. */
export function documentHtml(body) {
  const out = [];
  let list = [];
  let headings = 0;
  const endList = () => { if (list.length) { out.push(`<ul>${list.join('')}</ul>`); list = []; } };
  for (const b of Array.isArray(body) ? body : documentBlocks(body)) {
    if (b.kind === 'bullet') { list.push(`<li>${esc(b.text)}</li>`); continue; }
    endList();
    if (b.kind === 'heading') out.push(`<h2 id="s${++headings}">${esc(b.text)}</h2>`);
    else out.push(`<p>${esc(b.text)}</p>`);
  }
  endList();
  return out.join('\n');
}

/** The Contents list: one link per heading, in order. Takes the text or its blocks. */
export function documentContentsHtml(body) {
  const items = (Array.isArray(body) ? body : documentBlocks(body)).filter((b) => b.kind === 'heading').map((b, i) => `<li><a href="#s${i + 1}">${esc(b.text)}</a></li>`);
  return items.length ? `<ol>${items.join('')}</ol>` : '';
}

const isDocument = (d) => d && typeof d === 'object' && typeof d.kind === 'string' && typeof d.title === 'string' && typeof d.label === 'string' && typeof d.body === 'string' && d.body.trim() !== '';

/** Loads the club documents from the app; resolves to [] on any failure (the page then offers the PDF). */
export async function loadDocuments(fetchFn = fetch) {
  try {
    const r = await fetchFn(`${SITE_API}/documents`);
    if (!r.ok) return [];
    const body = await r.json();
    return Array.isArray(body.documents) ? body.documents.filter(isDocument) : [];
  } catch {
    return [];
  }
}

// Club news. The board writes a short notice on the app's Board screen and the feed gives the
// newest five that are less than 60 days old, with nothing personal (id, title, body, link, date).
// The home page's "Club news" strip stays hidden until there's something to show.
const isNews = (n) => n && typeof n === 'object' && typeof n.title === 'string' && n.title.trim() !== ''
  && typeof n.body === 'string' && n.body.trim() !== '' && typeof n.created_at === 'string';
const httpsHref = (u) => (/^https:\/\/\S+$/.test(String(u ?? '')) ? String(u) : null);

/** The notice cards as HTML, or '' when there's nothing to show. */
export function newsHtml(list) {
  if (!Array.isArray(list)) return '';
  const items = list.filter(isNews);
  if (items.length === 0) return '';
  return items.map((n) => {
    const href = httpsHref(n.link);
    return `<article class="news-item">`
      + `<time datetime="${esc(n.created_at)}">${esc(auDate(n.created_at))}</time>`
      + `<h3>${esc(n.title)}</h3>`
      + `<p>${esc(n.body)}</p>`
      + (href ? `<a class="news-more" href="${esc(href)}" target="_blank" rel="noopener">More</a>` : '')
      + `</article>`;
  }).join('');
}

/** Loads the news; resolves to [] on any failure so the strip just stays hidden. */
export async function loadNews(fetchFn = fetch) {
  try {
    const r = await fetchFn(`${SITE_API}/news`);
    if (!r.ok) return [];
    const body = await r.json();
    return Array.isArray(body.news) ? body.news.filter(isNews) : [];
  } catch {
    return [];
  }
}

// Club photos and videos. The Social Media Officer (or their crew) picks them in the app, or
// approves the ones members ticked "OK for the website" in the app's gallery. The feed carries signed
// links (an hour), sizes, captions and albums, never names. Videos play from the club's Cloudflare
// storage; `url` is then the video's still.
const isPhoto = (p) => p && typeof p === 'object' && typeof p.id === 'string' && /^https:\/\/\S+$/.test(String(p.url ?? ''))
  && typeof p.taken_at === 'string';
const isHttps = (u) => typeof u === 'string' && /^https:\/\/\S+$/.test(u);
const PHOTOS_ON_HOME = 8;
/** The album name for photos from no ride. */
export const CLUB_LIFE = 'Club life';
const albumOf = (p) => (typeof p.album === 'string' && p.album.trim() ? p.album.trim() : '');

/** The gallery as HTML (every photo, or the first `limit`), or '' when there's nothing to show.
 *  `album`: only that album ('' for Club life); left out, every album. */
export function photosHtml(list, limit = Infinity, album) {
  if (!Array.isArray(list)) return '';
  const items = list.filter(isPhoto).filter((p) => album === undefined || albumOf(p) === album).slice(0, limit);
  if (items.length === 0) return '';
  return items.map((p) => {
    const caption = typeof p.caption === 'string' && p.caption.trim() ? p.caption.trim() : '';
    const w = Number.isFinite(p.width) && p.width > 0 ? ` width="${Math.round(p.width)}"` : '';
    const h = Number.isFinite(p.height) && p.height > 0 ? ` height="${Math.round(p.height)}"` : '';
    const video = p.kind === 'video' && isHttps(p.video) ? p.video : '';
    const open = video
      ? `<a href="${esc(video)}" target="_blank" rel="noopener" data-video="${esc(video)}" aria-label="${esc(`Play the video${caption ? `: ${caption}` : ''}`)}">`
      : `<a href="${esc(p.url)}" target="_blank" rel="noopener">`;
    const download = isHttps(p.download)
      ? `<a href="${esc(p.download)}" class="photo-download" download>Download</a>`
      : '';
    return `<figure class="photo-item${video ? ' is-video' : ''}">`
      + open
      + `<img src="${esc(p.url)}" alt="${esc(caption || (video ? 'Rustnuts club video' : 'Rustnuts club photo'))}" loading="lazy" decoding="async"${w}${h} />`
      + (video ? `<span class="play-mark" aria-hidden="true">▶</span>` : '')
      + `</a>`
      + (caption || download ? `<figcaption>${caption && download ? `<span>${esc(caption)}</span>` : esc(caption)}${download}</figcaption>` : '')
      + `</figure>`;
  }).join('');
}

/** The album chips: All, each ride album (newest ride first, with its date), then Club life.
 *  '' when everything is in one album. data-album '' is Club life; no data-album is All. */
export function albumsHtml(list) {
  if (!Array.isArray(list)) return '';
  const albums = new Map();
  let clubLife = false;
  for (const p of list.filter(isPhoto)) {
    const name = albumOf(p);
    if (!name) { clubLife = true; continue; }
    if (!albums.has(name)) albums.set(name, typeof p.album_date === 'string' ? p.album_date : '');
  }
  if (albums.size + (clubLife ? 1 : 0) < 2) return '';
  const rides = [...albums.entries()].sort((a, b) => b[1].localeCompare(a[1]) || a[0].localeCompare(b[0]));
  const chip = (label, attr, pressed) => `<button type="button" class="album-chip"${attr} aria-pressed="${pressed}">${label}</button>`;
  return chip('All', '', true)
    + rides.map(([name, date]) => chip(`${esc(name)}${date ? ` · ${esc(auDate(date))}` : ''}`, ` data-album="${esc(name)}"`, false)).join('')
    + (clubLife ? chip(CLUB_LIFE, ' data-album=""', false) : '');
}

/** The home page strip: the newest few. */
export function homePhotosHtml(list) {
  return photosHtml(list, PHOTOS_ON_HOME);
}

/** Loads the photos; resolves to [] on any failure so the strip and page just show nothing. */
export async function loadPhotos(fetchFn = fetch) {
  try {
    const r = await fetchFn(`${SITE_API}/photos`);
    if (!r.ok) return [];
    const body = await r.json();
    return Array.isArray(body.photos) ? body.photos.filter(isPhoto) : [];
  } catch {
    return [];
  }
}

// Visitor counts. One ping per page view into the club app's counter, kept there as a number per
// day per page: no cookies, no addresses, nothing about the person. Skipped when the browser asks
// not to be tracked. Never waits for an answer and never throws.
export function recordVisit(path = location.pathname, fetchFn = fetch, nav = navigator) {
  try {
    if (nav.doNotTrack === '1' || nav.globalPrivacyControl === true) return false;
    const body = JSON.stringify({ page: path === '/index.html' ? '/' : path });
    // Plain fetch with keepalive, not sendBeacon: the API gateway answers a beacon POST with 503 (seen 1 Nov 2026), fetch gets 204.
    fetchFn(`${SITE_API}/visit`, { method: 'POST', headers: { 'content-type': 'application/json' }, body, keepalive: true }).catch(() => {});
    return true;
  } catch {
    return false;
  }
}
