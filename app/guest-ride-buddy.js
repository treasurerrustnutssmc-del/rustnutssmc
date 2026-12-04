// Optional Buddy fields never become authority for the rest of an event pass.
const uuid=/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
const id=value=>typeof value==='string' && uuid.test(value)?value.toLowerCase():undefined;
const exact=(value,keys)=>Object.keys(value).length===keys.length && keys.every(key=>Object.hasOwn(value,key));

export function readBuddy(value,pass,now=Date.now()) {
  if(pass.booking?.status!=='reserved' || pass.eventStatus!=='on' || pass.event?.status!=='on' ||
    pass.event.rideId!==pass.rideId || !(Date.parse(pass.expiresAt)>now) || !value || typeof value!=='object')return;
  const prototype=Object.getPrototypeOf(value);
  if(prototype!==Object.prototype && prototype!==null)return;
  if(value.status==='ended' && exact(value,['status']))return {status:'ended'};
  const selection=id(value.selection),publication=id(value.publication);
  if(!selection || !publication || pass.meetup?.status!=='joined' || id(pass.meetup.id)!==publication)return;
  const cards=pass.meetups.filter(card=>id(card.id)===publication),card=cards[0];
  if(cards.length!==1 || !(Date.parse(card.departsAt)>now))return;
  const scope={selection,publication},keys=['selection','publication'];
  if(value.status===undefined && exact(value,keys))return scope;
  if(value.status==='ended' && exact(value,[...keys,'status']))return {...scope,status:'ended'};
  const request=id(value.request),status=value.status;
  if(!request)return;
  const activeKeys=[...keys,'request','status'];
  if(['requested','offered','confirmed'].includes(status) && exact(value,activeKeys))return {...scope,request,status};
  if(status!=='confirmed' || !exact(value,[...activeKeys,'recognition']))return;
  const recognition=id(value.recognition),r=card.recognition;
  const validPhoto=p=>id(p?.id) && [p.width,p.height].every(n=>Number.isInteger(n) && n>=1 && n<=2048);
  if(recognition && id(r?.id)===recognition && typeof r.description==='string' &&
    [...r.description.trim()].length>=1 && [...r.description.trim()].length<=120 &&
    validPhoto(r.portrait) && validPhoto(r.bike) && id(r.portrait.id)!==id(r.bike.id))return {...scope,request,status,recognition};
}

// Recheck the clock at the point of use, including after a blocked refresh.
export function buddyCard(state,expiresAt,now=Date.now()) {
  const buddy=state?.buddy;
  if(!buddy?.selection || state.status!=='reserved' || state.eventStatus!=='on' ||
    !(Date.parse(expiresAt)>now) || state.meetup?.status!=='joined' || state.meetup.id!==buddy.publication)return;
  const cards=state.meetups.filter(card=>card.id===buddy.publication);
  return cards.length===1 && Date.parse(cards[0].departsAt)>now?cards[0]:undefined;
}
