import test from 'node:test';
import assert from 'node:assert/strict';
import * as passes from '../app/guest-pass.js';
import { createRecoveryStore } from '../app/guest-pass-recovery.js';

const ride='00000000-0000-4000-8000-000000000001', reference='00000000-0000-4000-8000-000000000002';
const receipt={rideId:ride,reference,expiresAt:'2099-01-01T00:00:00Z'};
const state={...receipt,booking:{status:'reserved',partySize:1},eventStatus:'on',meetups:[],meetup:null};
const record={version:1,...receipt,token:'a'.repeat(64)};
class Storage {
  data=new Map();get length(){return this.data.size;}key(i){return [...this.data.keys()][i];}
  getItem(k){return this.data.get(k)??null;}setItem(k,v){this.data.set(k,v);}removeItem(k){this.data.delete(k);}
}
async function store(storage=new Storage()) {
  return {storage,vault:createRecoveryStore(()=>storage)};
}

test('confirmed passes persist only explicit opt-in credentials; unconfirmed details never persist',async()=>{
  const {storage,vault}=await store();
  const pass=passes.createPass(ride,{name:'PRIVATE NAME',email:'private@example.test'},async()=>Response.json({ok:true,receipt}));
  assert.equal(typeof pass.remember,'function');
  assert.equal(storage.length,0);
  assert.throws(()=>pass.remember(vault));assert.equal(storage.length,0);
  await pass.book();assert.equal(storage.length,0);
  assert.equal(pass.remember(vault),true);
  const [saved]=vault.list().records;
  assert.deepEqual(Object.keys(saved).sort(),['expiresAt','reference','rideId','token','version']);
  assert.doesNotMatch([...storage.data.values()].join(''),/PRIVATE|private@|signup|request|name/);
  pass.close();assert.equal(vault.list().records.length,1,'page departure keeps opted-in recovery');
  assert.equal(vault.forget(ride),true);assert.equal(storage.length,0);
});

test('restored sessions only read state; the stored key cannot replay a booking',async()=>{
  assert.equal(typeof passes.restorePass,'function','confirmed pass recovery is available');
  const calls=[];
  const pass=passes.restorePass(record,async(url,init)=>{calls.push({url,init});return Response.json({ok:true,state});});
  assert.equal((await pass.state()).reference,reference);
  await assert.rejects(pass.book());
  assert.equal(calls.length,1);assert.ok(calls[0].url.endsWith('/state'));
  assert.deepEqual(JSON.parse(calls[0].init.body),{ride,token:record.token});
  assert.equal(calls[0].init.cache,'no-store');assert.equal(calls[0].init.referrerPolicy,'no-referrer');
  assert.equal(calls[0].url.includes(record.token),false);
  pass.close();await assert.rejects(pass.state());assert.equal(calls.length,1);
});

test('unknown or revoked passes are terminal while unavailable service remains retryable',async()=>{
  assert.equal(typeof passes.restorePass,'function');
  for(const response of [()=>Response.json({ok:true,state:null}),()=>Response.json({error:'This event pass is unavailable.'},{status:400})]){
    const pass=passes.restorePass(record,async()=>response());
    await assert.rejects(pass.state(),e=>e.passUnavailable===true);
  }
  const pass=passes.restorePass(record,async()=>{throw Error('PRIVATE SERVER DETAIL');});
  await assert.rejects(pass.state(),e=>!e.passUnavailable && !e.message.includes('PRIVATE'));
});

test('storage rejects malformed and extra fields, removes expired credentials, and isolates other site storage',async()=>{
  const {storage,vault}=await store();
  storage.setItem('unrelated','keep');assert.equal(vault.save(record),true);
  const key=[...storage.data.keys()].find(k=>k!=='unrelated');
  storage.setItem(key,JSON.stringify({...record,email:'must not survive'}));
  assert.deepEqual(vault.list().records,[]);assert.equal(storage.getItem(key),null);
  storage.setItem(key,JSON.stringify({...record,expiresAt:'2001-01-01T00:00:00Z'}));
  assert.deepEqual(vault.list().expired,[ride]);assert.equal(storage.getItem(key),null);
  assert.equal(storage.getItem('unrelated'),'keep');
  assert.equal(vault.save({...record,token:'short'}),false);
});

test('blocked browser storage never claims remember or forget succeeded',async()=>{
  const denied={get length(){throw Error('blocked');},setItem(){throw Error('blocked');},removeItem(){throw Error('blocked');}};
  const {vault}=await store(denied);
  assert.equal(vault.save(record),false);assert.equal(vault.forget(ride),false);
  assert.equal(vault.list().unavailable,true);
});

test('storage verifies persisted values and recognises another tab clearing or replacing a key',async()=>{
 const {storage,vault}=await store();vault.save(record);
 const key=storage.key(0),oldValue=storage.getItem(key);
 assert.equal(vault.changed({storageArea:storage,key,oldValue,newValue:null},ride),true);
 assert.equal(vault.changed({storageArea:storage,key:null,oldValue:null,newValue:null},ride),true);
 assert.equal(vault.changed({storageArea:storage,key:'unrelated',oldValue,newValue:null},ride),false);
 assert.equal(vault.changed({storageArea:new Storage(),key,oldValue,newValue:null},ride),false);
 storage.setItem=()=>{};assert.equal(vault.save({...record,token:'b'.repeat(64)}),false);
 storage.removeItem=()=>{};assert.equal(vault.forget(ride),false);
});

test('v1 and wait-origin v2 survive independently for the same ride; old clients only enumerate v1',async()=>{
 const {storage,vault}=await store();const wait={...record,version:2,token:'b'.repeat(64)};
 assert.ok(vault.save(record));assert.ok(vault.save(wait));
 assert.equal(vault.save({...wait,request:reference}),false);
 const bookedKey='rustnuts.guest-pass.v1.'+ride,waitKey='rustnuts.guest-pass.v2.'+ride;
 assert.equal(storage.getItem(bookedKey),JSON.stringify(record));assert.deepEqual(JSON.parse(storage.getItem(waitKey)),wait);
 assert.deepEqual([...storage.data.keys()].filter(k=>k.startsWith('rustnuts.guest-pass.v1.')),[bookedKey]);
 assert.equal(vault.changed({storageArea:storage,key:waitKey,oldValue:'before',newValue:null},ride,1),false);
 assert.equal(vault.changed({storageArea:storage,key:waitKey,oldValue:'before',newValue:null},ride,2),true);
 assert.ok(vault.forget(ride,2));assert.deepEqual(vault.list().records,[record]);
 storage.setItem(waitKey,JSON.stringify({...wait,expiresAt:'2001-01-01T00:00:00Z'}));
 assert.deepEqual(vault.list().expiredWaits,[ride]);assert.equal(storage.getItem(waitKey),null);
});

test('remembering or clearing one pass cannot overwrite another same-version receipt in storage',async()=>{
 const {vault}=await store();const wait={...record,version:2};assert.equal(vault.save(wait),true);
 const foreign={...wait,reference:'00000000-0000-4000-8000-000000000099',token:'c'.repeat(64)};
 assert.equal(vault.save(foreign),false);assert.equal(vault.forget(ride,2,foreign.reference),false);
 assert.deepEqual(vault.list().records,[wait]);assert.equal(vault.forget(ride,2,wait.reference),true);
});
