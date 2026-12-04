import test from 'node:test';
import assert from 'node:assert/strict';
import { createPass, readState, photoLink } from '../app/guest-pass.js';
import { SITE_API } from '../app/site-api.js';
const ride='00000000-0000-4000-8000-000000000001', ref='00000000-0000-4000-8000-000000000002';
const receipt={rideId:ride,reference:ref,expiresAt:'2099-01-01T00:00:00Z'};
test('an uncertain booking replays the exact request; confirmation drops identifying inputs', async()=>{
 const calls=[];const pass=createPass(ride,{name:'Ada'},async(url,init)=>{
 calls.push([url,init]); if(calls.length===1)throw Error('lost');
 if(url.endsWith('/state'))return Response.json({ok:true,state:null});
 return Response.json({ok:true,receipt});});
 await assert.rejects(pass.book()); await pass.book(); await pass.book();
 assert.equal(calls.length,3);assert.equal(calls[0][0],SITE_API+'/guest-pass/book');assert.equal(calls[0][1].body,calls[2][1].body);
 assert.match(JSON.parse(calls[0][1].body).token,/^[0-9a-f]{64}$/);assert.equal(calls[0][1].cache,'no-store');
});
test('state refuses other bookings and hides unchecked fields',()=>{
 const state={...receipt,booking:{status:'reserved',partySize:2},eventStatus:'on',meetups:[],meetup:null,privateNotes:'PRIVATE'};
 assert.equal(JSON.stringify(readState(state,receipt)).includes('PRIVATE'),false);
 assert.throws(()=>readState({...state,reference:ride},receipt));assert.throws(()=>readState({...state,booking:{status:'unknown'}},receipt));
});
test('recognition URLs require exact project, signed bucket, opaque media path and live expiry',()=>{
 const media=ref, url=new URL(SITE_API).origin+'/storage/v1/object/sign/guest-meetup-media/'+media+'.jpg?token=signed';
 const expiresAt=new Date(Date.now()+45000).toISOString();
 assert.equal(photoLink({url,expiresAt},media).url,url);
 for(const bad of [url.replace('supabase.co','example.org'),url.replace(media,"foreign-path"),url.replace('/sign/','/public/')])assert.throws(()=>photoLink({url:bad,expiresAt},media));
 assert.throws(()=>photoLink({url,expiresAt:'2001-01-01'},media));
 assert.throws(()=>photoLink({url,expiresAt},ride));
 for(const suffix of ['#private','&token=second','&redirect=elsewhere'])assert.throws(()=>photoLink({url:url+suffix,expiresAt},media));
});

test('a committed booking with a missing reply is recovered by state without another write',async()=>{
 const calls=[];
 const pass=createPass(ride,{name:'Guest'},async(url,init)=>{
   const body=JSON.parse(init.body);calls.push([url,body]);
   if(url.endsWith('/book'))throw Error('irrelevant private server detail');
   return Response.json({ok:true,state:{...receipt,booking:{status:'reserved',partySize:1},eventStatus:'on',meetups:[],meetup:null}});
 });
 await assert.rejects(pass.book(),/Booking not confirmed/);
 assert.deepEqual(await pass.book(),receipt);assert.equal(calls.length,2);
 assert.equal(calls[1][0],SITE_API+'/guest-pass/state');assert.equal(calls[0][1].token,calls[1][1].token);
 assert.deepEqual(Object.keys(calls[1][1]).sort(),['ride','token']);pass.close();
 await assert.rejects(pass.state());assert.equal(calls.length,2);
});
test('first business refusals allow editing; an uncertain attempt stays locked even after a later refusal',async()=>{
 const message='Sign-ups have closed.';
 const refusal=()=>Response.json({error:message},{status:400});
 const denied=createPass(ride,{},async()=>refusal());
 await assert.rejects(denied.book(),e=>e.refused===true && e.message===message);
 let count=0;
 const unclear=createPass(ride,{},async()=> count++===0 ? Response.json({ok:true,receipt:{...receipt,rideId:ref}}):refusal());
 await assert.rejects(unclear.book(),/not confirmed/);
 await assert.rejects(unclear.book(),e=>!e.refused && e.message.includes('not confirmed'));
});
test('closed events and removed bookings suppress cards even with unexpected response fields',()=>{
 const card={id:ref,hostName:'Host',place:'Hall',departsAt:receipt.expiresAt,contactText:'Look near entrance',privatePhone:'private'};
 const state={...receipt,booking:{status:'reserved',partySize:1},eventStatus:'on',meetups:[card],meetup:null};
 assert.equal(readState(state,receipt).meetups[0].privatePhone,undefined);
 assert.deepEqual(readState({...state,eventStatus:'cancelled'},receipt).meetups,[]);
 assert.deepEqual(readState({...state,booking:{status:'removed',partySize:0}},receipt).meetups,[]);
});
test('photo authorization and JPEG downloads both bypass caching; URLs never contain the booking credential',async()=>{
 const prefix=new URL(SITE_API).origin+'/storage/v1/object/sign/guest-meetup-media/';
 const calls=[];
 const pass=createPass(ride,{},async(url,init)=>{
   calls.push({url,init});
   if(url.startsWith(prefix))return new Response(new Blob(['fixture'],{type:'image/jpeg'}));
   if(url.endsWith('/book'))return Response.json({ok:true,receipt});
   return Response.json({ok:true,photo:{url:prefix+JSON.parse(init.body).media+'.jpg?token=signature',expiresAt:new Date(Date.now()+55000).toISOString()}});
 });
 await pass.book();assert.equal(calls.length,1);
 const photos=await pass.photos({id:ref,recognition:{id:ride,portrait:ref,bike:ride}});
 assert.equal(photos.blobs.length,2);
 const credential=JSON.parse(calls[0].init.body).token;
 for(const {url,init} of calls){
   assert.equal(url.includes(credential),false);assert.equal(init.cache,'no-store');
   assert.equal(init.referrerPolicy,'no-referrer');assert.equal(init.redirect,'error');
 }
});

const publication='00000000-0000-4000-8000-000000000003',selection='00000000-0000-4000-8000-000000000004';
const requestId='00000000-0000-4000-8000-000000000005',recognition='00000000-0000-4000-8000-000000000006';
const portrait='00000000-0000-4000-8000-000000000007',bike='00000000-0000-4000-8000-000000000008';
const scope={publication,selection};
function buddyState(buddy=scope){return {...receipt,booking:{status:'reserved',partySize:2},eventStatus:'on',event:{rideId:ride,status:'on'},
 meetup:{id:publication,status:'joined',displayName:'Alias',people:2},meetups:[{id:publication,hostName:'Mo',place:'The oval',contactText:'Club flag',departsAt:'2098-01-01T00:00:00Z',
 recognition:{id:recognition,description:'Blue bike',portrait:{id:portrait,width:120,height:120},bike:{id:bike,width:120,height:120}}}],buddy};}

test('Buddy accepts only the exact optional lifecycle shape without changing ordinary pass data',()=>{
 for(const buddy of [scope,{...scope,status:'requested',request:requestId},{...scope,status:'offered',request:requestId},
  {...scope,status:'confirmed',request:requestId},{...scope,status:'confirmed',request:requestId,recognition},{...scope,status:'ended'},{status:'ended'}]){
  const state=readState(buddyState(buddy),receipt);assert.deepEqual(state.buddy,buddy);assert.equal(state.meetup.displayName,'Alias');
 }
 const legacy=buddyState();delete legacy.buddy;assert.equal(Object.hasOwn(readState(legacy,receipt),'buddy'),false);
});

test('malformed, unsupported and foreign Buddy fields never break the pass or join controls',()=>{
 for(const buddy of [null,[],{...scope,extra:'private'},{...scope,selection:'wrong'},{...scope,publication:ride},
  {...scope,status:'automatic',request:requestId},{...scope,status:'confirmed',request:'wrong'},
  {...scope,status:'requested',request:requestId,recognition},{...scope,status:'confirmed',request:requestId,recognition:ride},
  {status:'ended',request:requestId},Object.assign(Object.create({request:requestId}),scope)]){
  const state=readState(buddyState(buddy),receipt);assert.equal(state.buddy,undefined);assert.equal(state.meetups.length,1);assert.equal(state.meetup.id,publication);
 }
 const invalidPhoto=buddyState({...scope,status:'confirmed',request:requestId,recognition});invalidPhoto.meetups[0].recognition.bike.width=0;
 assert.equal(readState(invalidPhoto,receipt).buddy,undefined);
});

test('Buddy drops closed, changed, duplicate and departed selections without hiding an ordinary pass',()=>{
 const confirmed={...scope,status:'confirmed',request:requestId};
 for(const patch of [{eventStatus:'cancelled'},{event:{rideId:ride,status:'cancelled'}},{event:{rideId:ref,status:'on'}},
  {booking:{status:'removed',partySize:0}},{meetup:null},{meetup:{id:publication,status:'unavailable',displayName:'Alias',people:2}}]){
  assert.equal(readState({...buddyState(confirmed),...patch},receipt).buddy,undefined);
 }
 const duplicate=buddyState(confirmed);duplicate.meetups.push({...duplicate.meetups[0]});assert.equal(readState(duplicate,receipt).buddy,undefined);
 const departed=buddyState(confirmed);departed.meetups[0].departsAt='2001-01-01T00:00:00Z';assert.equal(readState(departed,receipt).buddy,undefined);
});

test('Buddy requests require explicit adult consent and send only the exact capability scope',async()=>{
 const calls=[];const pass=createPass(ride,{},async(url,init)=>{calls.push({url,init});return Response.json(url.endsWith('/book')?{ok:true,receipt}:url.endsWith('/state')?{ok:true,state:buddyState()}:{ok:true});});
 await pass.book();await pass.state();assert.equal(typeof pass.requestBuddy,'function');
 await assert.rejects(pass.requestBuddy(publication,selection,false));assert.equal(calls.length,2);
 await pass.requestBuddy(publication,selection,true);
 const {url,init}=calls.at(-1),body=JSON.parse(init.body);assert.equal(url,SITE_API+'/guest-pass/buddy-request');
 assert.deepEqual(Object.keys(body).sort(),['consent','publication','request','ride','selection','token']);
 assert.deepEqual({...body,request:'id',token:'key'},{ride,token:'key',...scope,consent:true,request:'id'});
 assert.match(body.request,/^[0-9a-f-]{36}$/);assert.equal(init.cache,'no-store');assert.equal(url.includes(body.token),false);pass.close();
});

test('an unknown Buddy request rechecks access then retries the same UUID; failed recheck never writes',async()=>{
 const calls=[];let lost=true,offline=false;
 const pass=createPass(ride,{},async(url,init)=>{const body=JSON.parse(init.body);calls.push({url,body});
  if(url.endsWith('/book'))return Response.json({ok:true,receipt});
  if(url.endsWith('/state')){if(offline)throw Error('offline');return Response.json({ok:true,state:buddyState()});}
  if(lost){lost=false;throw Error('lost response');}return Response.json({ok:true});});
 await pass.book();await pass.state();assert.equal(typeof pass.requestBuddy,'function');
 await assert.rejects(pass.requestBuddy(publication,selection,true));offline=true;
 await assert.rejects(pass.requestBuddy(publication,selection,true));assert.equal(calls.filter(c=>c.url.endsWith('/buddy-request')).length,1);
 offline=false;await pass.requestBuddy(publication,selection,true);
 const writes=calls.filter(c=>c.url.endsWith('/buddy-request'));assert.deepEqual(writes[0].body,writes[1].body);
 assert.ok(calls.at(-2).url.endsWith('/state'));pass.close();
});

test('an unsupported optional read does not replace an uncertain request UUID',async()=>{
 let state=buddyState(),lost=true;const requests=[];
 const pass=createPass(ride,{},async(url,init)=>{
  if(url.endsWith('/book'))return Response.json({ok:true,receipt});if(url.endsWith('/state'))return Response.json({ok:true,state});
  requests.push(JSON.parse(init.body).request);if(lost){lost=false;throw Error('lost');}return Response.json({ok:true});});
 await pass.book();await pass.state();await assert.rejects(pass.requestBuddy(publication,selection,true));
 state=buddyState({unsupported:true});await pass.state();state=buddyState();await pass.state();
 await pass.requestBuddy(publication,selection,true);assert.equal(requests[0],requests[1]);pass.close();
});

test('a lost request from an ended introduction keeps its UUID across the same ended reread',async()=>{
 const requests=[];let lost=true;
 const pass=createPass(ride,{},async(url,init)=>{
  if(url.endsWith('/book'))return Response.json({ok:true,receipt});
  if(url.endsWith('/state'))return Response.json({ok:true,state:buddyState({...scope,status:'ended'})});
  requests.push(JSON.parse(init.body).request);if(lost){lost=false;throw Error('lost');}return Response.json({ok:true});});
 await pass.book();await pass.state();await assert.rejects(pass.requestBuddy(publication,selection,true));
 await pass.requestBuddy(publication,selection,true);assert.equal(requests.length,2);assert.equal(requests[0],requests[1]);pass.close();
});

test('a known request result permits a distinct explicit request after a terminal reread',async()=>{
 for(const outcome of ['accepted','refused']){
  const requests=[];
  const pass=createPass(ride,{},async(url,init)=>{
   if(url.endsWith('/book'))return Response.json({ok:true,receipt});
   if(url.endsWith('/state'))return Response.json({ok:true,state:buddyState({...scope,status:'ended'})});
   requests.push(JSON.parse(init.body).request);
   return outcome==='refused'?Response.json({error:'This introduction is unavailable.'},{status:400}):Response.json({ok:true});});
  await pass.book();await pass.state();
  if(outcome==='refused'){await assert.rejects(pass.requestBuddy(publication,selection,true));await assert.rejects(pass.requestBuddy(publication,selection,true));}
  else{await pass.requestBuddy(publication,selection,true);await pass.requestBuddy(publication,selection,true);}
  assert.equal(requests.length,2);assert.notEqual(requests[0],requests[1]);pass.close();
 }
});

test('rate limiting after a lost ended-state request retains its unresolved UUID',async()=>{
 const requests=[];
 const pass=createPass(ride,{},async(url,init)=>{
  if(url.endsWith('/book'))return Response.json({ok:true,receipt});
  if(url.endsWith('/state'))return Response.json({ok:true,state:buddyState({...scope,status:'ended'})});
  requests.push(JSON.parse(init.body).request);
  if(requests.length===1)throw Error('lost');
  if(requests.length===2)return Response.json({error:'Too many sign-ups just now. Try again later, or email the club.'},{status:429});
  return Response.json({ok:true});});
 await pass.book();await pass.state();await assert.rejects(pass.requestBuddy(publication,selection,true));
 await assert.rejects(pass.requestBuddy(publication,selection,true));await pass.requestBuddy(publication,selection,true);
 assert.equal(new Set(requests).size,1);pass.close();
});

test('an authoritative selection change discards the old uncertain request',async()=>{
 let chosen=selection;const requests=[];
 const pass=createPass(ride,{},async(url,init)=>{
  if(url.endsWith('/book'))return Response.json({ok:true,receipt});
  if(url.endsWith('/state'))return Response.json({ok:true,state:buddyState({publication,selection:chosen,status:'ended'})});
  requests.push(JSON.parse(init.body));if(requests.length===1)throw Error('lost');return Response.json({ok:true});});
 await pass.book();await pass.state();await assert.rejects(pass.requestBuddy(publication,selection,true));
 chosen=ref;await pass.requestBuddy(publication,ref,true);
 assert.equal(requests[1].selection,ref);assert.notEqual(requests[0].request,requests[1].request);pass.close();
});

test('a lost cancel cannot target a newer request after the required state recheck',async()=>{
 let state=buddyState({...scope,status:'confirmed',request:requestId});const paths=[];
 const pass=createPass(ride,{},async(url)=>{paths.push(url.split('/').at(-1));
  if(url.endsWith('/book'))return Response.json({ok:true,receipt});if(url.endsWith('/state'))return Response.json({ok:true,state});throw Error('lost');});
 await pass.book();await pass.state();assert.equal(typeof pass.cancelBuddy,'function');
 await assert.rejects(pass.cancelBuddy(requestId));state=buddyState({...scope,status:'requested',request:ref});
 await assert.rejects(pass.cancelBuddy(requestId));assert.deepEqual(paths,['book','state','buddy-cancel','state']);pass.close();
});

test('Buddy photos use their own exact request and consented recognition and reject old state',async()=>{
 let state=buddyState({...scope,status:'confirmed',request:requestId,recognition});const calls=[];
 const prefix=new URL(SITE_API).origin+'/storage/v1/object/sign/guest-meetup-media/';
 const pass=createPass(ride,{},async(url,init)=>{calls.push({url,init});if(url.startsWith(prefix))return new Response(new Blob(['fixture'],{type:'image/jpeg'}));
  const body=JSON.parse(init.body);return Response.json(url.endsWith('/book')?{ok:true,receipt}:url.endsWith('/state')?{ok:true,state}:
   {ok:true,photo:{url:prefix+body.media+'.jpg?token=signature',expiresAt:new Date(Date.now()+45000).toISOString()}});});
 await pass.book();const current=await pass.state();assert.equal(typeof pass.buddyPhotos,'function');
 const photos=await pass.buddyPhotos(current.buddy);assert.equal(photos.blobs.length,2);
 const writes=calls.filter(c=>c.url.endsWith('/buddy-photo')).map(c=>JSON.parse(c.init.body));
 assert.deepEqual(writes.map(({ride:_,token:__,...rest})=>rest),[portrait,bike].map(media=>({request:requestId,publication,recognition,media})));
 state=buddyState({...scope,status:'confirmed',request:requestId});await pass.state();const count=calls.length;
 await assert.rejects(pass.buddyPhotos(current.buddy));assert.equal(calls.length,count);pass.close();
});

test('invalidating the pass while Buddy signing is pending prevents media downloads',async()=>{
 const state=buddyState({...scope,status:'confirmed',request:requestId,recognition}),pending=[];let downloads=0;
 const prefix=new URL(SITE_API).origin+'/storage/v1/object/sign/guest-meetup-media/';
 const pass=createPass(ride,{},async(url,init)=>{
  if(url.startsWith(prefix)){downloads++;return new Response(new Blob(['fixture'],{type:'image/jpeg'}));}
  if(url.endsWith('/book'))return Response.json({ok:true,receipt});if(url.endsWith('/state'))return Response.json({ok:true,state});
  return new Promise(resolve=>pending.push(()=>resolve(Response.json({ok:true,photo:{url:prefix+JSON.parse(init.body).media+'.jpg?token=signature',expiresAt:new Date(Date.now()+45000).toISOString()}}))));});
 await pass.book();const current=await pass.state();const photos=pass.buddyPhotos(current.buddy);pass.invalidate();pending.forEach(resolve=>resolve());
 await assert.rejects(photos);assert.equal(downloads,0);pass.close();
});

test('waiting state checks the pass binding and terminal discriminant before allowing intake',async()=>{
 const {restorePass}=await import('../app/guest-pass.js');
 const record={version:2,...receipt,token:'d'.repeat(64)};
 const wait={id:requestId,mode:'new',state:'withdrawn',version:2,places:null,job:null,reason:null,joinedAt:'2026-02-01T00:00:00Z'};
 let remote={kind:'waitingPass',receipt,wait,eventStatus:'on'};
 const pass=restorePass(record,async()=>Response.json({ok:true,state:remote}));
 assert.equal((await pass.stateV2()).kind,'waitingPass');
 for(const bad of [{receipt:{...receipt,reference:ride}},{wait:{...wait,state:'promoted'}},{wait:{...wait,places:2}},{wait:{...wait,mode:'helper'}}]){
   remote={kind:'waitingPass',receipt,wait,eventStatus:'on',...bad};await assert.rejects(pass.stateV2());
 }
 remote=null;await assert.rejects(pass.stateV2(),e=>e.passUnavailable);
 pass.close();
});

test('both current readers reconcile a lost Buddy request only after an observed active request or authority change',async()=>{
 for(const version of [1,2]){
   const requests=[];let buddy={...scope,status:'ended'};
   const pass=createPass(ride,{},async(url,init)=>{
     if(url.endsWith('/book'))return Response.json({ok:true,receipt});
     const state=buddyState(buddy);Object.assign(state.booking,{riding:true,pillion:true,guests:0,job:null});
     if(url.endsWith('/state-v2'))return Response.json({ok:true,state:{kind:'booking',pass:state,wait:null}});
     if(url.endsWith('/state'))return Response.json({ok:true,state});
     requests.push(JSON.parse(init.body).request);throw Error('unknown delivery');
   });
   const read=()=>version===2?pass.stateV2():pass.state();
   await pass.book();await read();await assert.rejects(pass.requestBuddy(publication,selection,true));
   await read();await assert.rejects(pass.requestBuddy(publication,selection,true));
   assert.equal(requests[0],requests[1]);
   buddy={...scope,status:'requested',request:requests[1]};await read();
   buddy={...scope,status:'ended'};await read();await assert.rejects(pass.requestBuddy(publication,selection,true));
   assert.notEqual(requests[2],requests[1]);pass.close();
 }
});
