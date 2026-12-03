import { SITE_API, SIGNUP_WORDS } from './site-api.js';
import { recoveryRecord } from './guest-pass-recovery.js';
import { readBuddy, buddyCard } from './guest-ride-buddy.js';

const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
const unavailable = 'Your event pass is unavailable. Keep this page open and try again.';
const refused = new Set([SIGNUP_WORDS.notOnWebsite,SIGNUP_WORDS.closed,SIGNUP_WORDS.noName,SIGNUP_WORDS.longName,
  SIGNUP_WORDS.badEmail,SIGNUP_WORDS.longPhone,SIGNUP_WORDS.nothingPicked,SIGNUP_WORDS.pillionNeedsRider,
  SIGNUP_WORDS.guests,SIGNUP_WORDS.jobNotListed,SIGNUP_WORDS.tooLong,SIGNUP_WORDS.tooMany,SIGNUP_WORDS.full, 'Check the booking details and try again.',
  'That booking request cannot be reused.', 'This event pass is unavailable.', 'That guest meet-up is unavailable.',
  'Choose a party size within this booking.', 'Enter a name of 1 to 80 characters for the host.',
  'That email is already on the list for this ride. To change it, email the club.',
  'These guest photos are unavailable. Refresh and try again.', 'This introduction is unavailable.']);
function check(ok) { if (!ok) throw new Error(unavailable); }
function receiptOf(value, ride) {
  check(value && value.rideId === ride && uuid.test(value.reference) && Date.parse(value.expiresAt) > Date.now());
  return { rideId: ride, reference: value.reference, expiresAt: value.expiresAt };
}
export function readState(value, receipt) {
  const checked = receiptOf(value, receipt.rideId);
  check(checked.reference === receipt.reference && ['on','cancelled','postponed','finished','unavailable'].includes(value.eventStatus));
  const booking = value.booking;
  check(booking && ['reserved','removed'].includes(booking.status) && Number.isInteger(booking.partySize) &&
    booking.partySize >= (booking.status === 'reserved' ? 1 : 0) && booking.partySize <= 12 && Array.isArray(value.meetups));
  const open = booking.status === 'reserved' && value.eventStatus === 'on';
  const meetups = open ? value.meetups.map(m => {
    check(uuid.test(m.id) && typeof m.hostName === 'string' && typeof m.place === 'string' &&
      typeof m.contactText === 'string' && Number.isFinite(Date.parse(m.departsAt)));
    const r = m.recognition;
    const recognition = r && uuid.test(r.id) && uuid.test(r.portrait?.id) && uuid.test(r.bike?.id) &&
      r.portrait.id !== r.bike.id && typeof r.description === 'string'
      ? { id:r.id.toLowerCase(), description:r.description, portrait:r.portrait.id.toLowerCase(), bike:r.bike.id.toLowerCase() } : null;
    return { id:m.id.toLowerCase(), hostName:m.hostName, place:m.place, contactText:m.contactText, departsAt:m.departsAt, recognition };
  }) : [];
  let meetup = null;
  if (value.meetup) {
    const m = value.meetup;
    check(uuid.test(m.id) && ['joined','unavailable'].includes(m.status) && typeof m.displayName === 'string' && Number.isInteger(m.people));
    meetup = { id:m.id.toLowerCase(), status:m.status, displayName:m.displayName, people:m.people };
  }
  const buddy=readBuddy(value.buddy,value);
  return { ...checked, status:booking.status, partySize:booking.partySize, eventStatus:value.eventStatus, meetups, meetup, ...(buddy?{buddy}:{}) };
}

export function photoLink(link,media) {
  const url = new URL(link.url);
  const prefix = '/storage/v1/object/sign/guest-meetup-media/';
  const expiry = Date.parse(link.expiresAt);
  check(uuid.test(media) && url.origin === new URL(SITE_API).origin && !url.username && !url.password && !url.hash &&
    url.pathname===prefix+media+'.jpg' && [...url.searchParams.keys()].length===1 && url.searchParams.get('token') &&
    expiry > Date.now() && expiry <= Date.now()+65000);
  return { url:url.href, expiresAt:link.expiresAt };
}

// Recovery has no signup payload or request ID and can never submit a booking.
export function restorePass(value, request = fetch) {
  const record=recoveryRecord(value);
  const receipt=receiptOf(record,record.rideId);
  return passSession(record.rideId,record.token,null,null,receipt,request);
}

// Each closure owns exactly one booking request. Closing drops its credential and original personal details.
export function createPass(ride, input, request = fetch) {
  check(uuid.test(ride));
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const token = Array.from(bytes, n => n.toString(16).padStart(2,'0')).join('');
  const requestId = crypto.randomUUID();
  const signup = { name:input.name, email:input.email, phone:input.phone, riding:input.riding, pillion:input.pillion,
    guests:input.guests, guestNames:input.guestNames, job:input.job, notes:input.notes };
  return passSession(ride,token,signup,requestId,null,request);
}
function passSession(ride,token,signup,requestId,receipt,request) {
  let uncertain = false;
  let current=null,attempt=null,needsRead=false,writing=false,readGeneration=0;
  async function post(path, extra = {}) {
    check(token);
    let response, body;
    try {
      response = await request(SITE_API+'/guest-pass/'+path, { method:'POST', cache:'no-store', credentials:'omit',
        redirect:'error', referrerPolicy:'no-referrer', headers:{'content-type':'application/json'}, body:JSON.stringify({ride,token,...extra}) });
      body = await response.json();
    } catch { throw new Error(unavailable); }
    check(token);
    if (!response.ok || body?.ok !== true) {
      if ([400,429].includes(response.status) && refused.has(body?.error)) {
        const error = new Error(body.error); error.refused = true;error.retryable=response.status===429;
        if(response.status===400 && body.error==='This event pass is unavailable.')error.passUnavailable=true;
        throw error;
      }
      throw new Error(unavailable);
    }
    return body;
  }
  async function state() {
    check(receipt);current=null;const ticket=++readGeneration;
    const value=(await post('state')).state;
    if(value===null){const error=new Error('This pass has expired or is no longer available.');error.passUnavailable=true;throw error;}
    const checked=readState(value,receipt);check(ticket===readGeneration);
    current=checked;needsRead=false;
    if(attempt && (checked.status!=='reserved' || checked.eventStatus!=='on' || checked.meetup?.status!=='joined' ||
      checked.meetup.id!==attempt.publication || (checked.buddy && (checked.buddy.selection!==attempt.selection ||
        checked.buddy.publication!==attempt.publication || ['requested','offered','confirmed'].includes(checked.buddy.status)))))attempt=null;
    return checked;
  }
  async function prepare() {
    check(token && receipt && !writing);
    if(needsRead)await state();
    check(token && receipt && Date.parse(receipt.expiresAt)>Date.now() && !writing);
  }
  async function mutate(path,body) {
    writing=true;needsRead=true;current=null;readGeneration++;
    try{await post(path,body);}finally{writing=false;}
  }
  async function photos(path,card,assignment,valid=()=>Boolean(token)) {
    const r=card.recognition;check(r && valid());
    const links=await Promise.all([r.portrait,r.bike].map(async media=>photoLink((await post(path,{
      ...(assignment?{request:assignment}:{}),publication:card.id,recognition:r.id,media})).photo,media)));
    check(valid());
    const blobs=await Promise.all(links.map(async link=>{
      const response=await request(link.url,{cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error'});
      check(response.ok);const blob=await response.blob();check(blob.type==='image/jpeg');return blob;
    }));
    const until=Math.min(...links.map(link=>Date.parse(link.expiresAt)),Date.parse(receipt?.expiresAt),card.departsAt?Date.parse(card.departsAt):Infinity);
    check(token && valid() && until>Date.now());return {blobs,until};
  }
  return {
    async book() {
      check(requestId && token);
      if (receipt) return receipt;
      try {
        if (uncertain) {
          const existing = (await post('state')).state;
          if (existing) {
            const recovered = receiptOf(existing, ride);
            readState(existing, recovered);
            receipt = recovered;
            signup = null;
            return receipt;
          }
          check(existing === null);
        }
        const result = await post('book', { request:requestId, signup });
        receipt = receiptOf(result.receipt,ride); signup = null; return receipt;
      } catch (error) {
        if (!error.refused) uncertain = true;
        if (uncertain) throw new Error('Booking not confirmed. Keep this page open and retry this same booking.');
        throw error;
      }
    },
    state,
    remember(store) {
      check(token && receipt && Date.parse(receipt.expiresAt)>Date.now());
      return store.save({version:1,...receipt,token});
    },
    async join(publication,joined,displayName,people) {
      await prepare();await mutate('meetup',{publication,joined,displayName,people});
    },
    async requestBuddy(publication,selection,consent) {
      check(consent===true && uuid.test(publication) && uuid.test(selection));await prepare();
      const buddy=current?.buddy;check(buddyCard(current,receipt.expiresAt) && buddy.publication===publication && buddy.selection===selection &&
        (!buddy.status || buddy.status==='ended'));
      if(!attempt || attempt.publication!==publication || attempt.selection!==selection)attempt={publication,selection,request:crypto.randomUUID()};
      const pending=attempt;
      try{
        await mutate('buddy-request',{...pending,consent:true});
        if(attempt===pending)attempt=null;
      }catch(error){
        // Generic ended state cannot identify an uncertain request. Only a known
        // operation result or changed parent authority releases its retry ID.
        if(error.refused && !error.retryable && attempt===pending)attempt=null;
        throw error;
      }
    },
    async cancelBuddy(request) {
      check(uuid.test(request));await prepare();
      check(buddyCard(current,receipt.expiresAt) && current.buddy.request===request && ['requested','offered','confirmed'].includes(current.buddy.status));
      await mutate('buddy-cancel',{request});
    },
    photos(card) {return photos('photo',card);},
    async buddyPhotos(buddy) {
      const snapshot=current,card=buddyCard(snapshot,receipt?.expiresAt),active=snapshot?.buddy;
      check(card && active.status==='confirmed' && active.request===buddy?.request && active.selection===buddy.selection &&
        active.publication===buddy.publication && active.recognition && active.recognition===buddy.recognition && card.recognition?.id===active.recognition);
      return photos('buddy-photo',card,active.request,()=>current===snapshot && Boolean(buddyCard(current,receipt?.expiresAt)));
    },
    invalidate() {current=null;needsRead=true;readGeneration++;},
    close() { token=null; signup=null; receipt=null;current=null;attempt=null;readGeneration++; }
  };
}
