import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { restorePass } from '../app/guest-pass.js';
const ride='00000000-0000-4000-8000-000000000001';
const record={version:1,rideId:ride,reference:'00000000-0000-4000-8000-000000000002',expiresAt:'2099-01-01T00:00:00Z',token:'a'.repeat(64)};
const source=readFileSync(new URL('../charity.html',import.meta.url),'utf8').match(/<script type="module">([\s\S]*?)<\/script>/)[1].replace(/^\s*import .*;$/gm,'');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function boot(saved,uncertain=false) {
 const events={},reads=[],formListeners={},mounted=[];
 const node=()=>({children:[],textContent:'',disabled:false,append(...n){this.children.push(...n);},replaceChildren(...n){this.children=n;},setAttribute(){},addEventListener(){}});
 const form={...node(),elements:[],dataset:{ride},querySelector:()=>node(),closest:()=>({querySelector:()=>null}),addEventListener:(name,fn)=>{formListeners[name]=fn;}};
 const elements=Object.fromEntries(['guest-passes','charity-rides','charity-status','charity-refresh'].map(id=>[id,node()]));
 elements['charity-rides'].querySelectorAll=()=>[form];
 vm.runInNewContext(source,{
   document:{addEventListener(){},getElementById:id=>elements[id],createElement:node,createTextNode:text=>({textContent:text})},
   window:{addEventListener:(name,fn)=>{events[name]=fn;}},location:{hash:''},
   createRecoveryStore:()=>({list:()=>saved,forget:()=>true,changed:()=>true}),
   restorePass:r=>restorePass(r,async url=>{reads.push(url);throw Error('offline');}),
   createPass:()=>{if(!uncertain)throw Error('must not create a new pass');return {book:async()=>{throw Error('Booking not confirmed.');},close(){}};},
   SIGNUP_WORDS:{full:"Ride full"},FormData:class {},signupFromForm:()=>({name:'PRIVATE',riding:true}),guestBookingProblem:()=>null,
   mountPass:(container,title,pass,receipt)=>{const panel={receipt,setTitle(){},beginPublicRefresh(){},async finishPublicRefresh(){try{await pass.stateV2();}catch{}},dispose(){this.disposed=true;pass.close();}};mounted.push(panel);return panel;},
   loadGuestCharityEvents:async()=>({ok:true,events:[{rideId:ride,status:'on'}]}),guestCharityEventHtml:()=>'',GUEST_EVENT_WORDS:{},
 });
 return {events,reads,form,formListeners,mounted,elements};
}
test('reload checks saved access without booking; offline recovery reserves its booking form',async()=>{
 const f=boot({records:[record],expired:[],unavailable:false});await tick();
 assert.equal(f.reads.length,1);assert.ok(f.reads[0].endsWith('/state-v2'));
 assert.match(f.form.children[0].textContent,/pass above/i);
 assert.equal(f.formListeners.submit,undefined);
 assert.deepEqual(Object.keys(f.mounted[0].receipt).sort(),['expiresAt','reference','rideId']);
 assert.equal(f.mounted[0].receipt.token,undefined);
 f.events.storage({});assert.equal(f.mounted[0].disposed,true);
});
test('expired passes keep a booking marker and explain expiry without sending a request',async()=>{
 const f=boot({records:[],expired:[ride],unavailable:false});await tick();
 assert.deepEqual(f.reads,[]);assert.equal(f.formListeners.submit,undefined);
 assert.match(f.elements['guest-passes'].children[0].textContent,/expired/);
});
test('page departure disposes memory and back-forward restoration rechecks remembered keys',async()=>{
 const f=boot({records:[record],expired:[],unavailable:false});await tick();
 f.events.pagehide();assert.equal(f.mounted[0].disposed,true);
 f.events.pageshow({persisted:true});await tick();assert.equal(f.reads.length,2);
});
test('an uncertain booking requests a leave-page warning and keeps its original retry handler',async()=>{
 const f=boot({records:[],expired:[],unavailable:false},true);await tick();
 let warned=false;f.events.beforeunload({preventDefault(){warned=true;}});assert.equal(warned,false);
 const submit=f.formListeners.submit;await submit({preventDefault(){}});
 f.events.beforeunload({preventDefault(){warned=true;}});assert.equal(warned,true);
 assert.equal(f.formListeners.submit,submit);assert.equal(f.mounted.length,0);
});
