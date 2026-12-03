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
