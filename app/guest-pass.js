import { SITE_API, SIGNUP_WORDS } from './site-api.js';
import { recoveryRecord } from './guest-pass-recovery.js';
import { readBuddy, buddyCard } from './guest-ride-buddy.js';

const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
const changed = 'Your request has changed. Refresh to check it.';
const passGone = () => Object.assign(new Error('This pass has expired or is no longer available.'),{passUnavailable:true});
const unavailable = 'Your event pass is unavailable. Keep this page open and try again.';
const refused = new Set([SIGNUP_WORDS.notOnWebsite,SIGNUP_WORDS.closed,SIGNUP_WORDS.noName,SIGNUP_WORDS.longName,
  SIGNUP_WORDS.badEmail,SIGNUP_WORDS.longPhone,SIGNUP_WORDS.nothingPicked,SIGNUP_WORDS.pillionNeedsRider,
  SIGNUP_WORDS.guests,SIGNUP_WORDS.jobNotListed,SIGNUP_WORDS.tooLong,SIGNUP_WORDS.tooMany,SIGNUP_WORDS.full, 'Check the booking details and try again.',
  'That booking request cannot be reused.', 'This event pass is unavailable.', 'That guest meet-up is unavailable.',
  'Choose a party size within this booking.', 'Enter a name of 1 to 80 characters for the host.',
  'That email is already on the list for this ride. To change it, email the club.',
  'These guest photos are unavailable. Refresh and try again.', 'This introduction is unavailable.', changed, 'A place is available. Check the booking form.', 'This waiting-list request is unavailable.']);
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

const exact = (value,fields) => value && typeof value==='object' && Object.keys(value).length===fields.length && fields.every(k=>Object.hasOwn(value,k));
const eventStatuses=['on','cancelled','postponed','finished','unavailable'];
const timestamp = value => typeof value==='string' && /T.*(?:Z|[+-]\d\d:\d\d)$/.test(value) && Number.isFinite(Date.parse(value));
const waitJob = value => typeof value==='string' && value.trim()!=='' && !/[\0\uD800-\uDFFF]/u.test(value) && [...value].length<=40;
function admissionContext(value,mode) {
  if(value===null)return null;
  check(exact(value,['mode','occurrence','contextToken','helperJob']) && value.mode===mode && /^[0-9a-f]{64}$/.test(value.contextToken));
  const o=value.occurrence;
  check(exact(o,['startsAt','endsAt','allDay','location','cause']) && timestamp(o.startsAt) && (o.endsAt===null || timestamp(o.endsAt)) &&
    typeof o.allDay==='boolean' && (o.location===null || typeof o.location==='string') && typeof o.cause==='string' && o.cause.trim() &&
    (mode==='new'?value.helperJob===null:waitJob(value.helperJob)));
  return value;
}
function waitRow(w) {
  if(w===null)return null;
  check(exact(w,['id','mode','state','version','places','job','reason','joinedAt']) && uuid.test(w.id) && timestamp(w.joinedAt) && ['new','helper'].includes(w.mode));
  if(w.state==='waiting')check(w.version===1 && Number.isInteger(w.places) && w.places>=1 && w.places<=12 && w.reason===null &&
    ((w.job===null && w.mode==='new') || waitJob(w.job)));
  else check(w.version===2 && w.places===null && w.job===null && (w.state==='closed'
    ? ['event_changed','closed','signup_changed','ineligible','unpublished','pass_unavailable','job_changed'].includes(w.reason)
    : ['withdrawn','promoted'].includes(w.state) && w.reason===null));
  return w;
}
function mintToken() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)),n=>n.toString(16).padStart(2,'0')).join('');
}
// A prospective capability owns one preparation and can never be used to book directly.
export function createWaitPass(ride,request=fetch) {
  check(uuid.test(ride));
  return passSession(ride,mintToken(),null,null,null,request,2);
}

// Recovery has no signup payload or request ID and can never submit a booking.
export function restorePass(value, request = fetch) {
  const record=recoveryRecord(value);
  const receipt=receiptOf(record,record.rideId);
  return passSession(record.rideId,record.token,null,null,receipt,request,record.version);
}

// Each closure owns exactly one booking request. Closing drops its credential and original personal details.
export function createPass(ride, input, request = fetch) {
  check(uuid.test(ride));
  const token = mintToken();
  const requestId = crypto.randomUUID();
  const signup = { name:input.name, email:input.email, phone:input.phone, riding:input.riding, pillion:input.pillion,
    guests:input.guests, guestNames:input.guestNames, job:input.job, notes:input.notes };
  return passSession(ride,token,signup,requestId,null,request);
}
function passSession(ride,token,signup,requestId,receipt,request,version=1) {
  let uncertain = false;
  let current=null,attempt=null,needsRead=false,writing=false,readGeneration=0;
  let preparation=null, command=null, selection=null, preparationGeneration=0, currentExpiry=receipt?.expiresAt;
  function live() {
    check(token);
    if(receipt && (Date.parse(receipt.expiresAt)<=Date.now() || Date.parse(currentExpiry)<=Date.now()))throw passGone();
  }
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
  function applyBookedState(checked) {
    current=checked;needsRead=false;
    if(attempt && (checked.status!=='reserved' || checked.eventStatus!=='on' || checked.meetup?.status!=='joined' ||
      checked.meetup.id!==attempt.publication || (checked.buddy && (checked.buddy.selection!==attempt.selection ||
        checked.buddy.publication!==attempt.publication || ['requested','offered','confirmed'].includes(checked.buddy.status)))))attempt=null;
  }
  async function state() {
    check(receipt);current=null;const ticket=++readGeneration;
    const value=(await post('state')).state;
    if(value===null){const error=new Error('This pass has expired or is no longer available.');error.passUnavailable=true;throw error;}
    const checked=readState(value,receipt);check(ticket===readGeneration);
    applyBookedState(checked);
    return checked;
  }
  async function stateV2() {
    live();check(receipt);const ticket=++readGeneration;
    current=null;selection=null;preparation=null;preparationGeneration++;
    const value=(await post('state-v2')).state;
    check(ticket===readGeneration);live();
    if(value===null)throw passGone();
    const w=waitRow(value?.wait);
    let view,verified;
    if(value.kind==='booking'){
      check(exact(value,['kind','pass','wait']) && (w?.mode!=='new' || w.state==='promoted'));
      if(Date.parse(value.pass?.expiresAt)<=Date.now())throw passGone();
      const b=value.pass?.booking;
      check(b && typeof b.riding==='boolean' && typeof b.pillion==='boolean' && Number.isInteger(b.guests) && b.guests>=0 && b.guests<=10 &&
        (!b.pillion || b.riding) && (b.job===null || typeof b.job==='string') && (b.status==='removed'
          ? !b.riding && !b.pillion && b.guests===0 && b.job===null && b.partySize===0
          : (b.riding || b.job) && b.partySize===1+Number(b.pillion)+b.guests));
      verified=readState(value.pass,receipt);
      verified.helperJob=!b.riding && !b.pillion && b.guests===0?b.job:null;
      verified.bikePlaces=Number(b.riding)+Number(b.pillion)+b.guests;
      const event=value.pass.event;
      verified.declarationAvailable=event?.rideId===ride && event.status==='on' && event.declarationAvailable===true;
      applyBookedState(verified);
      view={kind:'booking',pass:verified};
    }else{
      check(version===2 && exact(value,['kind','receipt','eventStatus','wait']) && value.kind==='waitingPass' &&
        w?.mode==='new' && w.state!=='promoted' && eventStatuses.includes(value.eventStatus) && value.receipt?.reference===receipt.reference &&
        value.receipt?.rideId===ride);
      if(Date.parse(value.receipt.expiresAt)<=Date.now())throw passGone();
      verified=receiptOf(value.receipt,ride);attempt=null;view={kind:'waitingPass',eventStatus:value.eventStatus,receipt:verified};
    }
    currentExpiry=verified.expiresAt;needsRead=false;
    if(w?.state==='waiting')selection={request:w.id,version:w.version};
    // Command IDs and versions stay in this closure. Detached controls use their view generation.
    return {...view,wait:w?{mode:w.mode,state:w.state,places:w.places,job:w.job,reason:w.reason}:null};
  }
  async function beginWait(mode) {
    live();
    check(!command && !writing && ((mode==='new' && version===2 && !receipt) ||
      (mode==='helper' && receipt && current?.status==='reserved' && current.eventStatus==='on' && !selection)));
    const ticket=++preparationGeneration,request=crypto.randomUUID();preparation=null;
    const value=admissionContext((await post('wait-context',{mode})).context,mode);
    check(ticket===preparationGeneration);live();
    if(!value)return null;
    preparation={request,value};
    return {occurrence:{...value.occurrence},helperJob:value.helperJob};
  }
  async function runCommand() {
    live();check(command && !writing);
    const pending=command;writing=true;
    try{
      const result=await post(pending.path,pending.body);check(command===pending);
      if(pending.path==='wait'){
        const next=receiptOf(result.receipt,ride);check(!receipt || next.reference===receipt.reference);
        receipt=next;currentExpiry=next.expiresAt;
      }else{
        const d=result.decision;
        check(exact(d,['requestId','operationId','outcome']) && d.requestId===pending.body.request &&
          d.operationId===pending.body.operation && ['withdrawn','changed'].includes(d.outcome));
      }
      command=null;
      return {...receipt};
    }catch(error){
      if(error.refused)command=null;
      throw error;
    }finally{writing=false;}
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
    state,stateV2,beginWait,
    get expiresAt(){return currentExpiry ?? receipt?.expiresAt;},
    get pendingWait(){return command?.path ?? null;},
    discardPreparation(){preparation=null;preparationGeneration++;},
    submitWait(party,consent){
      live();check(preparation && !command && consent===true);
      const {request,value:{mode,occurrence,contextToken}}=preparation;
      const clean=mode==='helper'?{riding:true,pillion:party.pillion,guests:party.guests}:{
        name:party.name.trim(),email:party.email.trim().toLowerCase(),phone:party.phone.trim(),
        riding:party.riding,pillion:party.pillion,guests:party.guests,guestNames:party.guestNames.trim(),
        job:party.job.trim()||null,notes:party.notes.trim()};
      check(typeof clean.pillion==='boolean' && Number.isInteger(clean.guests) && clean.guests>=0 && clean.guests<=10);
      preparation=null;command={path:'wait',body:{request,intent:{mode,occurrence,contextToken,party:clean,consent:true}}};
      return runCommand();
    },
    withdrawWait(){
      live();check(selection && !command);
      command={path:'wait-withdraw',body:{...selection,operation:crypto.randomUUID()}};selection=null;
      return runCommand();
    },
    retryWait:runCommand,
    remember(store) {
      check(token && receipt && Date.parse(receipt.expiresAt)>Date.now());
      live();return store.save({version,...receipt,token});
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
    invalidate() {current=null;selection=null;preparation=null;preparationGeneration++;needsRead=true;readGeneration++;},
    close() { token=null;signup=null;receipt=null;current=null;attempt=null;command=null;selection=null;preparation=null;preparationGeneration++;readGeneration++; }
  };
}
