import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import * as api from '../app/site-api.js';
import * as sessions from '../app/guest-pass.js';
import * as views from '../app/guest-pass-view.js';
import {createRecoveryStore} from '../app/guest-pass-recovery.js';

const source=readFileSync(new URL('../charity.html',import.meta.url),'utf8').match(/<script type="module">([\s\S]*?)<\/script>/)[1].replace(/^\s*import .*;$/gm,'');
const id=n=>'ca000000-0000-4000-8000-'+String(n).padStart(12,'0');
const ride=id(1),receipt={rideId:ride,reference:id(2),expiresAt:'2098-01-01T00:00:00Z'};
const occurrence={startsAt:'2097-03-01T00:00:00Z',endsAt:null,allDay:false,location:'Town oval',cause:'Children’s hospital'};
const event={...occurrence,rideId:ride,title:'Autumn run',places:10,placesLeft:0,about:null,closesOn:null,bookingOpen:true,status:'on',jobs:[],declarationAvailable:false};
const wait={id:id(3),joinedAt:'2026-01-01T10:00:00Z',state:'waiting',mode:'new',version:1,places:3,job:null,reason:null};
const waiting=(w=wait)=>({kind:'waitingPass',receipt,eventStatus:'on',wait:w});
const booked=(w=null,status='reserved')=>({kind:'booking',pass:{...receipt,eventStatus:'on',event,booking:{status,riding:w?.state==='promoted',pillion:false,guests:0,job:status==='reserved'?'Marshal':null,partySize:status==='reserved'?1:0},meetup:null,
 meetups:[{id:id(7),place:'Private gate',hostName:'Mick',departsAt:'2097-03-01T00:00:00Z',contactText:'Club flag'}]},wait:w});
const record=v=>({version:v,...receipt,token:(v===1?'a':'b').repeat(64)});
const ok=body=>Response.json({ok:true,...body});
const denied=(error,status=400)=>Response.json({error},{status});
const tick=()=>new Promise(r=>setImmediate(r));

// Evaluate the real page module, feed renderer, private pass and mounted controls. This is a
// small synchronous DOM fixture. Navigation, browser form layout and accessibility trees are external checks.
class Events {
 listeners=new Map();
 addEventListener(n,f){if(!this.listeners.has(n))this.listeners.set(n,new Set());this.listeners.get(n).add(f);}
 removeEventListener(n,f){this.listeners.get(n)?.delete(f);}
 async emit(n,target=this){const e={type:n,target,preventDefault(){}};for(const f of this.listeners.get(n)??[])await f(e);await this['on'+n]?.(e);}
}
class El extends Events {
 children=[];dataset={};style={};attributes={};value='';checked=false;disabled=false;hidden=false;txt='';
 constructor(tag){super();this.tag=tag;}
 append(...nodes){for(let n of nodes){if(typeof n==='string'){const s=new El('text');s.txt=n;n=s;}this.children.push(n);n.parent=this;}}
 replaceChildren(...nodes){this.children=[];this.txt='';this.append(...nodes);}
 get textContent(){return this.txt+this.children.map(n=>n.textContent).join(' ');}
 set textContent(s){this.children=[];this.txt=String(s);}
 set innerHTML(s){this.replaceChildren();const stack=[this];for(const m of s.matchAll(/<!--[\s\S]*?-->|<\/(\w+)>|<(\w+)([^>]*)>|([^<]+)/g)){
   if(m[1]){if(stack.length>1)stack.pop();}else if(m[2]){const el=new El(m[2]);for(const a of m[3].matchAll(/([\w-]+)(?:="([^"]*)")?/g)){
     const [_,name,value='']=a;if(name==='data-ride')el.dataset.ride=value;else if(name==='class')el.className=value;else if(['checked','disabled','hidden'].includes(name))el[name]=true;else el[name]=value;
   }stack.at(-1).append(el);if(!['input','br','img'].includes(el.tag))stack.push(el);}else if(m[4])stack.at(-1).append(m[4]);}}
 all(){return [this,...this.children.flatMap(c=>c.all())];}
 querySelectorAll(s){return this.all().filter(n=>match(n,s));}
 querySelector(s){return this.querySelectorAll(s)[0]??null;}
 closest(s){for(let n=this;n;n=n.parent)if(match(n,s))return n;return null;}
 get elements(){return this.all().filter(n=>['button','input','textarea','select'].includes(n.tag));}
 reset(){} reportValidity(){return true;} focus(){document.activeElement=this;}
 setAttribute(k,v){this.attributes[k]=String(v);} removeAttribute(k){delete this.attributes[k];}
 remove(){if(this.parent)this.parent.children=this.parent.children.filter(n=>n!==this);}
 cloneNode(deep){const c=new El(this.tag);c.txt=this.txt;if(deep)for(const n of this.children)c.append(n.cloneNode(true));return c;}
}
function match(n,s){const m=s.match(/^(\w+)?(?:\.([\w-]+))?(?:\[(\w+)=(\w+)\])?$/);return m&&(!m[1]||n.tag===m[1])&&(!m[2]||n.className?.split(' ').includes(m[2]))&&(!m[3]||n[m[3]]===m[4]);}
class Data {constructor(form){this.form=form;}get(k){const n=this.form.elements.find(n=>n.name===k);return !n||n.disabled||n.type==='checkbox'&&!n.checked?null:n.value;}}
class Storage {data=new Map();get length(){return this.data.size;}key(i){return [...this.data.keys()][i];}getItem(k){return this.data.get(k)??null;}setItem(k,v){this.data.set(k,v);}removeItem(k){this.data.delete(k);}}

async function page(t,options={}){
 const world=new Events(),doc=new Events();doc.hidden=false;doc.body=new El('body');doc.createElement=tag=>new El(tag);doc.createTextNode=s=>{const n=new El('text');n.txt=s;return n;};
 const nodes={};for(const id of ['guest-passes','charity-rides','charity-status','charity-refresh']){nodes[id]=new El(id==='charity-refresh'?'button':'div');doc.body.append(nodes[id]);}
 doc.getElementById=k=>nodes[k];const calls=[],storage=new Storage(),store=createRecoveryStore(()=>storage);
 for(const r of options.records??[])store.save(r);
 const server={state:waiting(),token:'c'.repeat(64),...options};
 async function wire(url,init){
   assert.ok(url.startsWith(api.SITE_API+'/guest-pass/'));const path=url.split('/').at(-1),body=JSON.parse(init.body);calls.push({path,body});
   assert.equal(init.referrerPolicy,'no-referrer');assert.equal(init.cache,'no-store');
   const result=await server.reply?.(path,body);if(result)return result;
   if(path==='wait-context')return ok({context:server.noContext?null:{mode:body.mode,occurrence,helperJob:body.mode==='helper'?'Marshal':null,contextToken:server.token}});
   if(path==='book'||path==='wait')return ok({receipt});
   if(path==='state-v2')return ok({state:server.state});
   if(path==='wait-withdraw')return ok({decision:{requestId:body.request,operationId:body.operation,outcome:'withdrawn'}});
   throw Error('Unexpected fixture route '+path);
 }
 const previous={document:globalThis.document,window:globalThis.window};Object.assign(globalThis,{document:doc,window:world});
 vm.runInNewContext(source,{...api,...sessions,...views,createRecoveryStore:()=>store,
  createPass:(ride,input)=>sessions.createPass(ride,input,wire),createWaitPass:r=>sessions.createWaitPass(r,wire),restorePass:r=>sessions.restorePass(r,wire),
  document:doc,window:world,location:{hash:''},FormData:Data,loadGuestCharityEvents:async()=>server.feed??({ok:true,events:[{...event,...server.event}]})});
 t.after(async()=>{await world.emit('pagehide');Object.assign(globalThis,previous);});
 await tick();await tick();
 const all=()=>doc.body.all(),button=label=>all().find(n=>n.tag==='button'&&n.textContent===label&&!n.hidden);
 const form=()=>nodes['charity-rides'].querySelector('form.charity-form');
 function field(name){return form().elements.find(n=>n.name===name);}
 function fill(){for(const [k,v] of Object.entries({name:'Lee',email:'LEE@example.com',phone:'0400',guests:'1',notes:'Test',guestNames:'Sam'}))field(k).value=v;
   field('riding').checked=true;field('pillion').disabled=false;field('pillion').checked=true;}
 async function click(label){const b=button(label);assert.ok(b,label);assert.equal(b.disabled,false,label);await b.emit('click');if(b.type==='submit')await b.closest('form')?.emit('submit');await tick();}
 const consent=()=>all().find(n=>n.type==='checkbox'&&n.parent?.textContent.includes('organiser'));
 async function agree(){const box=consent();assert.ok(box,'explicit organiser consent');box.checked=true;await box.emit('change');}
 async function submit(){await form().emit('submit');await tick();}
 return {server,calls,store,storage,doc,world,nodes,form,field,fill,button,click,consent,agree,submit,text:()=>nodes['guest-passes'].textContent};
}
for(const placesLeft of [0,2])test('actual form reviews the whole party with '+placesLeft+' available, then the pass follows promotion and removal',async t=>{
 const f=await page(t,{event:{placesLeft}});assert.ok(f.form());f.fill();await f.submit();
 assert.deepEqual(f.calls.map(c=>c.path),['wait-context']);const {body}=f.calls[0];assert.deepEqual(Object.keys(body).sort(),['mode','ride','token']);assert.equal(body.mode,'new');
 assert.equal(f.consent().checked,false);assert.ok(f.button('Join waiting list').disabled);assert.match(f.form().textContent,/3 bike places/);
 await f.agree();await f.click('Join waiting list');assert.deepEqual(f.calls.map(c=>c.path),['wait-context','wait','state-v2']);
 const sent=f.calls[1].body;assert.equal(sent.token,body.token);assert.equal(sent.intent.contextToken,f.server.token);assert.deepEqual(sent.intent.occurrence,occurrence);
 assert.equal(sent.intent.consent,true);assert.equal(sent.intent.party.email,'lee@example.com');assert.equal(sent.intent.party.job,null);
 assert.match(f.text(),/On the waiting list · no bike places booked/);assert.doesNotMatch(f.text(),/booking was recorded|Meet before the ride|Ride buddy/i);
 await f.click('Remember on this browser');assert.equal(f.store.list().records[0].version,2);
 f.server.state=booked({...wait,state:'promoted',version:2,places:null});await f.click('Refresh pass');
 assert.match(f.text(),/Booking confirmed/);assert.match(f.text(),/Private gate/);
 f.server.state=booked(null,'removed');await f.click('Refresh pass');assert.match(f.text(),/Booking removed/);assert.doesNotMatch(f.text(),/Private gate/);
});
test('waiting intake validates every field before any private context read',async t=>{
 const f=await page(t,{event:{jobs:['Marshal']}});assert.ok(f.form());f.fill();
 for(const [name,value,msg] of [['name','','Tell us your name'],['email','bad','email address'],['phone','x'.repeat(31),'phone number'],['guests','11','0 to 10'],['guestNames','x'.repeat(201),'200'],['job','Foreign','on the list'],['notes','x'.repeat(201),'200']]){
   const n=f.field(name),old=n.value;n.value=value;await f.submit();assert.match(f.form().textContent,new RegExp(msg));assert.deepEqual(f.calls,[]);n.value=old;
 }
});
test('late full preserves typed fields for a fresh, separate wait review',async t=>{
 const f=await page(t,{event:{placesLeft:8},reply:(p)=>p==='book'?denied(api.SIGNUP_WORDS.full):undefined});f.fill();await f.submit();
 assert.equal(f.field('name').value,'Lee');await f.submit();assert.ok(f.consent());assert.equal(f.consent().checked,false);
});
test('unknown ordinary reply cannot lead to a waiting-list write',async t=>{
 const f=await page(t,{event:{placesLeft:8},reply:p=>{if(p==='book')throw Error();if(p==='state')return ok({state:null});}});
 f.fill();await f.submit();await f.submit();assert.deepEqual(f.calls.map(c=>c.path),['book','state','book']);assert.deepEqual(f.calls[0].body,f.calls[2].body);assert.equal(f.consent(),undefined);
});
test('event reversal resets consent, unknown wait retries exact command, ack failure retries only current state',async t=>{
 let writes=0;const f=await page(t,{reply:p=>{if(p==='wait'){writes++;if(writes===1)return denied('Your request has changed. Refresh to check it.');if(writes===2)throw Error();}
   if(p==='state-v2')throw Error();}});f.fill();await f.submit();await f.agree();await f.click('Join waiting list');
 f.server.token='e'.repeat(64);await f.submit();assert.equal(f.consent().checked,false);await f.agree();await f.click('Join waiting list');
 await f.click('Retry same request');assert.deepEqual(f.calls.filter(c=>c.path==='wait')[1].body,f.calls.filter(c=>c.path==='wait')[2].body);
 assert.equal(f.calls.filter(c=>c.path==='wait')[1].body.intent.contextToken,f.server.token);
 assert.doesNotMatch(f.text(),/booking was recorded|On the waiting list/i);
 await f.click('Refresh pass');assert.deepEqual(f.calls.slice(-2).map(c=>c.path),['state-v2','state-v2']);
});
test('ordinary helper can still book a job at capacity',async t=>{
 const f=await page(t,{event:{jobs:['Marshal']},state:booked()});f.fill();f.field('riding').checked=false;f.field('pillion').checked=false;f.field('guests').value='0';f.field('job').value='Marshal';
 await f.submit();assert.equal(f.calls[0].path,'book');assert.equal(f.calls[0].body.signup.job,'Marshal');assert.match(f.text(),/Booking confirmed/);
});
test('a restored helper uses its existing secret, sees the original job and keeps its booking after withdrawal',async t=>{
 const f=await page(t,{records:[record(1)],state:booked(),event:{jobs:['Marshal']}});await f.click('Ask for bike places');
 await f.click('Review bike places');assert.equal(f.consent().checked,false);assert.match(f.text(),/Marshal/);await f.agree();
 f.server.state=booked({...wait,mode:'helper',places:1,job:'Marshal'});await f.click('Join waiting list');
 const sent=f.calls.find(c=>c.path==='wait').body;assert.equal(sent.token,record(1).token);assert.deepEqual(sent.intent.party,{riding:true,pillion:false,guests:0});
 assert.match(f.text(),/Helper job booked · waiting for bike places/);assert.match(f.text(),/Private gate/);
 await f.click('Withdraw bike request');f.server.state=booked({...wait,mode:'helper',state:'withdrawn',version:2,job:null,places:null});await f.click('Confirm withdrawal');
 assert.match(f.text(),/Booking confirmed/);assert.match(f.text(),/Private gate/);assert.equal(f.store.list().records[0].version,1);
});
test('terminal waiting pass needs fresh proof and explicit restart; cross-tab closure disables a retained restart',async t=>{
 const f=await page(t,{records:[record(2)],state:waiting({...wait,state:'withdrawn',version:2,places:null})});
 const old=f.button('Start a new booking');assert.ok(old);await f.world.emit('blur');await old.emit('click');assert.equal(f.form()?.elements.length??0,0);
 await f.world.emit('focus');await tick();const live=f.button('Start a new booking');assert.ok(live);
 const k='rustnuts.guest-pass.v2.'+ride;for(const h of f.world.listeners.get('storage'))h({storageArea:f.storage,key:k,oldValue:'old',newValue:null});
 await live.emit('click');assert.equal(f.form()?.elements.length??0,0);assert.doesNotMatch(f.text(),/Start a new booking|Withdraw bike request/);
});

test('helper review cannot submit an earlier party after Back and a second review',async t=>{
 const f=await page(t,{records:[record(1)],state:booked()});await f.click('Ask for bike places');await f.click('Review bike places');
 await f.agree();const earlier=f.button('Join waiting list');await f.click('Back');f.server.token='d'.repeat(64);
 await f.click('Review bike places');assert.equal(f.consent().checked,false);await earlier.emit('click');
 assert.deepEqual(f.calls.filter(c=>c.path==='wait'),[]);assert.equal(f.consent().checked,false);
});
test('a helper or event reversal is refused on first delivery and requires new unchecked consent',async t=>{
 let writes=0;const f=await page(t,{records:[record(1)],state:booked(),reply:p=>p==='wait'&&++writes===1?denied('Your request has changed. Refresh to check it.'):undefined});
 await f.click('Ask for bike places');await f.click('Review bike places');await f.agree();f.server.token='d'.repeat(64);await f.click('Join waiting list');
 const first=f.calls.find(c=>c.path==='wait').body;assert.notEqual(first.intent.contextToken,f.server.token);assert.match(f.text(),/changed/);
 await f.click('Ask for bike places');await f.click('Review bike places');assert.equal(f.consent().checked,false);
 await f.agree();f.server.state=booked({...wait,mode:'helper',job:'Marshal'});await f.click('Join waiting list');
 const last=f.calls.filter(c=>c.path==='wait').at(-1).body;assert.equal(last.intent.contextToken,f.server.token);assert.notEqual(last.request,first.request);
});
test('available places keep the proven helper job and provide a route back to the pass',async t=>{
 const f=await page(t,{records:[record(1)],state:booked(),event:{placesLeft:2}});
 await f.click('Ask for bike places');await f.click('Review bike places');
 assert.match(f.text(),/Places currently fit · your helper job is still booked/);assert.ok(f.button('Back to your pass'));
 assert.equal(f.consent(),undefined);assert.equal(f.calls.filter(c=>c.path==='wait-context').length,0);
 await f.click('Back to your pass');assert.match(f.text(),/Private gate/);
});
test('capacity returning during helper admission also keeps helper-specific guidance',async t=>{
 const f=await page(t,{records:[record(1)],state:booked(),reply:p=>p==='wait'?denied('A place is available. Check the booking form.'):undefined});
 await f.click('Ask for bike places');await f.click('Review bike places');await f.agree();await f.click('Join waiting list');
 assert.match(f.text(),/Places currently fit · your helper job is still booked/);assert.ok(f.button('Back to your pass'));assert.doesNotMatch(f.text(),/Check the booking form/);
});
test('unknown intake remains retryable across blur and a failed events feed; page destruction discards it',async t=>{
 let writes=0;const f=await page(t,{reply:p=>{if(p==='wait'&&++writes===1)throw Error('lost');}});f.fill();await f.submit();await f.agree();await f.click('Join waiting list');
 const original=f.calls.find(c=>c.path==='wait').body;assert.deepEqual(f.store.list().records,[]);
 await f.world.emit('blur');f.server.feed={ok:false,error:'Feed offline',events:[]};await f.world.emit('focus');await tick();
 await f.click('Retry same request');assert.deepEqual(f.calls.filter(c=>c.path==='wait').at(-1).body,original);
 await f.world.emit('pagehide');assert.deepEqual(f.store.list().records,[]);
 for(const h of f.world.listeners.get('pageshow'))h({persisted:true});await tick();assert.equal(f.button('Retry same request'),undefined);
});
test('remembered booking and waiting pass for one event revoke and forget independently',async t=>{
 const f=await page(t,{records:[record(1),record(2)],reply:(p,b)=>p==='state-v2'?ok({state:b.token===record(1).token?booked():waiting()}):undefined});
 assert.match(f.text(),/Private gate/);assert.match(f.text(),/On the waiting list/);
 const k='rustnuts.guest-pass.v1.'+ride;
 for(const h of f.world.listeners.get('storage'))h({storageArea:f.storage,key:k,oldValue:'old',newValue:null});
 assert.doesNotMatch(f.text(),/Private gate/);assert.match(f.text(),/On the waiting list/);
 f.server.reply=(p,b)=>p==='state-v2'&&b.token===record(2).token?ok({state:null}):undefined;
 await f.click('Refresh pass');assert.doesNotMatch(f.text(),/On the waiting list|Start a new booking/);
 assert.equal(f.store.list().records.some(r=>r.version===2),false);assert.equal(f.form().elements.length,0);
});
test('a fresh terminal wait may restart after another current read; an offline check cannot unlock it',async t=>{
 const f=await page(t,{records:[record(2)],state:waiting({...wait,state:'withdrawn',version:2,places:null})});
 f.server.reply=p=>{if(p==='state-v2')throw Error('offline');};await f.click('Start a new booking');
 assert.equal(f.form().elements.length,0);assert.equal(f.store.list().records.length,1);
 f.server.reply=undefined;await f.click('Refresh pass');await f.click('Start a new booking');await tick();
 assert.ok(f.field('name'));assert.deepEqual(f.store.list().records,[]);
});
test('429 preserves the form and announces the refusal without claiming an intake',async t=>{
 const f=await page(t,{reply:p=>p==='wait'?denied(api.SIGNUP_WORDS.tooMany,429):undefined});f.fill();await f.submit();await f.agree();await f.click('Join waiting list');
 assert.match(f.form().textContent,/Too many sign-ups/);assert.equal(f.field('name').value,'Lee');assert.equal(f.text(),'');
 assert.deepEqual(f.store.list().records,[]);await f.submit();assert.equal(f.consent().checked,false);
});
test('a foreign or unavailable restored receipt keeps the form suppressed with safe recovery copy',async t=>{
 const f=await page(t,{records:[record(2)],state:{...waiting(),receipt:{...receipt,rideId:id(6)}}});
 assert.equal(f.form().elements.length,0);assert.doesNotMatch(f.text(),/booking was recorded|On the waiting list|Start a new booking/i);
 assert.match(f.text(),/Couldn’t refresh/);assert.equal(f.button('Withdraw bike request'),undefined);
});
test('detached forget confirmation cannot delete a pass after focus loss',async t=>{
 const f=await page(t,{records:[record(2)]});await f.click('Forget pass');const confirm=f.button('Confirm forget');await f.world.emit('blur');await confirm.emit('click');
 assert.equal(f.store.list().records.length,1);await f.world.emit('focus');await tick();assert.match(f.text(),/On the waiting list/);
});

test('withdrawal retries the original operation and keeps its acknowledgement distinct from current status',async t=>{
 let writes=0;const f=await page(t,{records:[record(2)],reply:p=>{if(p==='wait-withdraw' && ++writes===1)throw Error();if(p==='state-v2'&&writes>1)throw Error();}});
 await f.click('Withdraw bike request');await f.click('Confirm withdrawal');await f.click('Retry same request');
 const ops=f.calls.filter(c=>c.path==='wait-withdraw');assert.deepEqual(ops[0].body,ops[1].body);assert.equal(ops[0].body.version,1);
 assert.match(f.text(),/withdrawal reply received/i);assert.doesNotMatch(f.text(),/Bike request withdrawn|Start a new booking/);
 await f.click('Refresh pass');assert.deepEqual(f.calls.slice(-2).map(c=>c.path),['state-v2','state-v2']);
 f.server.reply=undefined;f.server.state=booked({...wait,state:'promoted',version:2,places:null});
 await f.click('Refresh pass');assert.match(f.text(),/Booking confirmed/);assert.doesNotMatch(f.text(),/withdrawal reply received/i);
});
test('a promoted rider gets the reviewed declaration link when available; a helper keeps current job guidance',async t=>{
 const event_url='https://treasurerrustnutssmc-del.github.io/RUSTNUTS-APP/ride-68e58a114b/?charity='+ride;
 const promoted=booked({...wait,state:'promoted',version:2,places:null});
 promoted.pass.event={...event,declarationAvailable:true};
 const f=await page(t,{records:[record(2)],event:{event_url,declarationAvailable:true},state:promoted});
 const links=f.nodes['guest-passes'].all().filter(n=>n.tag==='a');assert.ok(links.some(a=>a.href===event_url));assert.match(f.text(),/separate ride declaration/);
 promoted.pass.event={...event,declarationAvailable:false};
 await f.click('Refresh pass');assert.equal(f.nodes['guest-passes'].all().some(a=>a.href===event_url),false);
 assert.match(f.text(),/Booking confirmed/);
 f.server.state=waiting();await f.click('Refresh pass');assert.equal(f.nodes['guest-passes'].all().some(a=>a.href===event_url),false);
});
test('a received wait receipt can be remembered even if its current read fails, then reopening only reads current state',async t=>{
 const f=await page(t,{reply:p=>{if(p==='state-v2')throw Error();}});f.fill();await f.submit();await f.agree();await f.click('Join waiting list');
 assert.match(f.text(),/waiting-list request received/i);await f.click('Remember on this browser');await f.world.emit('pagehide');
 f.server.reply=undefined;const count=f.calls.length;for(const h of f.world.listeners.get('pageshow'))h({persisted:true});await tick();
 assert.ok(f.calls.slice(count).every(c=>c.path==='state-v2'));assert.match(f.text(),/On the waiting list/);
});
test('a failed public read still permits forgetting a remembered pass on this browser',async t=>{
 const f=await page(t,{records:[record(2)],feed:{ok:false,events:[],error:'offline'}});
 await f.click('Forget pass');await f.click('Confirm forget');assert.deepEqual(f.store.list().records,[]);
});

test('a definite places-fit refusal restores the original guest form for an explicit ordinary booking',async t=>{
 const f=await page(t,{reply:p=>p==='wait'?denied('A place is available. Check the booking form.'):undefined});f.fill();await f.submit();await f.agree();await f.click('Join waiting list');
 assert.equal(f.field('name').value,'Lee');assert.ok(f.button('Sign Up'));assert.equal(f.calls.filter(c=>c.path==='book').length,0);
 f.server.state=booked();await f.submit();assert.equal(f.calls.at(-2).path,'book');
});
test('a newer storage event invalidates an open preparation even when the incoming key was cleared',async t=>{
 const f=await page(t);f.fill();await f.submit();await f.agree();const old=f.button('Join waiting list');
 for(const h of f.world.listeners.get('storage'))h({storageArea:f.storage,key:'rustnuts.guest-pass.v2.'+ride,oldValue:'old',newValue:null});
 await tick();await old.emit('click');assert.equal(f.calls.filter(c=>c.path==='wait').length,0);
 assert.ok(f.form().elements.some(n=>n.type==='submit' && !n.hidden && !n.disabled));
});
test('after waiting-only withdrawal an unsaved pass can restart even when local storage is denied',async t=>{
 const f=await page(t);f.fill();await f.submit();await f.agree();await f.click('Join waiting list');
 f.storage.getItem=()=>{throw Error('denied');};f.server.state=waiting({...wait,state:'withdrawn',version:2,places:null});await f.click('Refresh pass');
 await f.click('Start a new booking');await tick();assert.ok(f.field('name'));
});

for(const mode of ['new','helper'])test('delayed first '+mode+' admission stays bound to the occurrence and job seen before reversal',async t=>{
 let release;const f=await page(t,{records:mode==='helper'?[record(1)]:[],state:booked(),reply:(p,b)=>{
   if(p==='wait')return new Promise(resolve=>{release=()=>resolve(b.intent.contextToken===f.server.token?ok({receipt}):denied('Your request has changed. Refresh to check it.'));});
 }});
 async function review(){if(mode==='helper'){await f.click('Ask for bike places');await f.click('Review bike places');}else{f.fill();await f.submit();}}
 await review();await f.agree();const pending=f.click('Join waiting list');await tick();
 const sent=f.calls.find(c=>c.path==='wait').body;assert.equal(sent.intent.contextToken,f.server.token);
 // The visible event and helper job are equal after the source reversal. Its private marker changed.
 f.server.token='f'.repeat(64);release();await pending;await review();assert.equal(f.consent().checked,false);
 assert.deepEqual(f.calls.filter(c=>c.path==='wait').map(c=>c.body),[sent]);
 const reads=f.calls.filter(c=>c.path==='wait-context');assert.equal(reads.length,2);
 if(mode==='helper')assert.equal(reads[1].body.token,record(1).token);else assert.notEqual(reads[0].body.token,reads[1].body.token);
});
test('a malformed foreign record under this ride’s waiting key is cleared without unlocking intake',async t=>{
 const f=await page(t);await f.world.emit('pagehide');const key='rustnuts.guest-pass.v2.'+ride;
 f.storage.setItem(key,JSON.stringify({...record(2),rideId:id(8)}));
 for(const h of f.world.listeners.get('pageshow'))h({persisted:true});await tick();
 assert.equal(f.storage.getItem(key),null);assert.equal(f.form()?.elements.length??0,0);assert.match(f.text(),/unavailable/i);
});

test('an unavailable public feed preserves an independent waiting pass and suppresses new intake',async t=>{
 const f=await page(t,{records:[record(2)],feed:{ok:false,events:[],error:'offline'}});
 assert.match(f.text(),/On the waiting list/);assert.equal(f.form(),null);
 const before=f.calls.length;await f.click('Refresh pass');
 assert.deepEqual(f.calls.slice(before).map(c=>c.path),['state-v2']);
 f.server.state=waiting({...wait,state:'closed',version:2,places:null,reason:'unpublished'});
 await f.click('Refresh pass');assert.match(f.text(),/Bike request closed/);assert.equal(f.button('Start a new booking'),undefined);
});
test('a lost withdrawal can retry its exact body during a public outage, then checks current booking privately',async t=>{
 let writes=0;
 const f=await page(t,{records:[record(2)],reply:p=>{if(p==='wait-withdraw' && ++writes===1)throw Error('lost');}});
 await f.click('Withdraw bike request');await f.click('Confirm withdrawal');
 const original=f.calls.find(c=>c.path==='wait-withdraw').body;
 await f.world.emit('blur');f.server.feed={ok:false,events:[],error:'offline'};await f.world.emit('focus');await tick();
 f.server.state=booked({...wait,state:'promoted',version:2,places:null});
 await f.click('Retry same request');assert.deepEqual(f.calls.at(-2),{path:'wait-withdraw',body:original});
 assert.equal(f.calls.at(-1).path,'state-v2');assert.match(f.text(),/Booking confirmed/);
 assert.doesNotMatch(f.text(),/Mick|Private gate|Ride buddy|Meet before the ride|Start a new booking/i);
 f.server.feed=undefined;await f.nodes['charity-refresh'].emit('click');await tick();
 assert.match(f.text(),/Private gate/);
});
test('a current helper on an uncapped ride returns to the booked pass without a context read',async t=>{
 const f=await page(t,{records:[record(1)],state:booked(),event:{places:null,placesLeft:null}});
 await f.click('Ask for bike places');await f.click('Review bike places');
 assert.match(f.text(),/Places currently fit · your helper job is still booked/);
 assert.equal(f.calls.some(c=>c.path==='wait-context'),false);assert.equal(f.button('Join waiting list'),undefined);
 await f.click('Back to your pass');assert.match(f.text(),/Booking confirmed/);
});
test('a waiting pass accepts a 40-code-point job including supplementary characters and rejects 41',async t=>{
 const job='Marshal '+'🏍'.repeat(32);
 const f=await page(t,{records:[record(2)],state:waiting({...wait,job})});
 assert.ok(f.text().includes(job));assert.ok(f.button('Withdraw bike request'));
 f.server.state=waiting({...wait,job:job+'x'});await f.click('Refresh pass');
 assert.equal(f.button('Withdraw bike request'),undefined);assert.match(f.text(),/Couldn’t refresh/);
});
test('a mounted helper reviews the terms from the heading, before the consent checkbox',async t=>{
 const f=await page(t,{records:[record(1)],state:booked()});await f.click('Ask for bike places');await f.click('Review bike places');
 const heading=f.doc.activeElement;assert.equal(heading.tag,'h3');assert.equal(heading.textContent,'Review your waiting-list request');
 assert.equal(heading.tabIndex,-1);assert.equal(f.consent().checked,false);
 const contents=heading.parent.all();assert.ok(contents.indexOf(heading)<contents.indexOf(f.consent()));
 for(const value of ['1 bike place','Marshal',occurrence.location,occurrence.cause])assert.ok(heading.parent.textContent.includes(value));
 const terms=(f.consent().attributes['aria-describedby']??'').split(' ').map(id=>contents.find(el=>el.id===id)?.textContent).join(' ');
 for(const value of ['1 bike place','Marshal',api.guestEventWhen(occurrence),occurrence.location,occurrence.cause])assert.ok(terms.includes(value));
});
test('a mounted Buddy request gets a fresh ID after observed acceptance and cancellation on the same selection',async t=>{
 const state=booked();const publication=state.pass.meetups[0].id,selection=id(9),scope={publication,selection};
 state.pass.meetup={id:publication,status:'joined',displayName:'Lee',people:1};state.pass.buddy=scope;
 const requests=new Set();let first=true;
 const f=await page(t,{state,records:[record(1)],reply:(path,body)=>{
   if(path==='buddy-request'){
     if(!requests.has(body.request)){requests.add(body.request);state.pass.buddy={...scope,status:'requested',request:body.request};}
     if(first){first=false;throw Error('successful write, lost reply');}return ok({});
   }
   if(path==='buddy-cancel'){state.pass.buddy={...scope,status:'ended'};return ok({});}
 }});
 async function ask(){
   const form=f.button('Ask for a ride buddy').closest('form'),box=form.elements.find(el=>el.type==='checkbox');
   box.checked=true;await box.emit('change');await f.click('Ask for a ride buddy');
 }
 await ask();assert.ok(f.button('Cancel buddy request'));await f.click('Cancel buddy request');await f.click('Confirm cancel request');
 await ask();assert.equal(requests.size,2);assert.ok(f.button('Cancel buddy request'));
});

test('an ordinary retry that completes without a public event can show its booking while keeping meetup and Buddy details closed',async t=>{
 let writes=0;
 const f=await page(t,{event:{placesLeft:8},state:booked(),reply:p=>{
   if(p==='book' && ++writes===1)throw Error('lost');
   if(p==='state')return ok({state:null});
 }});
 f.fill();await f.submit();await f.world.emit('blur');
 f.server.feed={ok:false,events:[],error:'offline'};await f.world.emit('focus');await tick();
 await f.click('Retry same booking');assert.match(f.text(),/Booking confirmed/);
 assert.doesNotMatch(f.text(),/Mick|Private gate|Ride buddy|Meet before the ride|Ask for bike places/i);
});

test('a removed booking omitted by the public feed can leave only its currently proved unavailable meetup',async t=>{
 const state=booked(null,'removed');
 state.pass.event=null;state.pass.eventStatus='unavailable';
 state.pass.meetup={id:id(7),status:'unavailable',displayName:'Private Alias',people:1};
 const f=await page(t,{records:[record(1)],state,feed:{ok:true,events:[]},reply:path=>{
   if(path==='meetup'){state.pass.meetup=null;return ok({});}
 }});
 assert.match(f.text(),/Booking removed/);
 assert.doesNotMatch(f.text(),/Private Alias|Private gate|Mick|Club flag|Join meet-up|Ride buddy|Meet before the ride/i);
 const old=f.button('Leave meet-up');assert.ok(old,'offer the private RSVP cleanup after a successful public omission');

 state.pass.meetup={...state.pass.meetup,id:id(8)};
 await f.click('Refresh pass');await old.emit('click');
 assert.equal(f.calls.some(c=>c.path==='meetup'),false,'superseded cleanup must not leave the old RSVP');
 await f.click('Leave meet-up');
 assert.deepEqual(f.calls.filter(c=>c.path==='meetup').map(c=>c.body),[
   {ride,token:record(1).token,publication:id(8),joined:false,displayName:'',people:0}
 ]);
 assert.equal(f.calls.at(-1).path,'state-v2');
 assert.equal(f.button('Leave meet-up'),undefined);
 assert.doesNotMatch(f.text(),/Private Alias|Private gate|Mick|Join meet-up|Ride buddy/i);
});
test('a waiting-only pass on an omitted event cannot access meetup cleanup or discovery',async t=>{
 const f=await page(t,{records:[record(2)],state:waiting(),feed:{ok:true,events:[]}});
 assert.match(f.text(),/On the waiting list/);assert.ok(f.button('Withdraw bike request'));
 assert.equal(f.button('Leave meet-up'),undefined);
 assert.doesNotMatch(f.text(),/Meet before the ride|Join meet-up|Ride buddy|Private gate/i);
 assert.ok(f.calls.every(c=>c.path==='state-v2'));
});
