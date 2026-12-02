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
 const signed=new URL(SITE_API).origin+'/storage/v1/object/sign/guest-meetup-media/'+ref+'.jpg?token=signature';
 const calls=[];
 const pass=createPass(ride,{},async(url,init)=>{
   calls.push({url,init});
   if(url===signed)return new Response(new Blob(['fixture'],{type:'image/jpeg'}));
   if(url.endsWith('/book'))return Response.json({ok:true,receipt});
   return Response.json({ok:true,photo:{url:signed,expiresAt:new Date(Date.now()+55000).toISOString()}});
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
