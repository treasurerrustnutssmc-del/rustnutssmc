import test from 'node:test';
import assert from 'node:assert/strict';
import { mountPass } from '../app/guest-pass-view.js';

// Minimal DOM surface for exercising actual mounted controls and late asynchronous responses.
class Element {
  children=[]; textContent=''; disabled=false;
  constructor(tag){this.tag=tag;}
  append(...nodes){this.children.push(...nodes);for(const n of nodes)n.parent=this;}
  replaceChildren(...nodes){this.children=[];this.textContent='';this.append(...nodes);}
  remove(){if(this.parent)this.parent.children=this.parent.children.filter(n=>n!==this);}
  setAttribute(){} focus(){}
  flatten(){return [this,...this.children.flatMap(c=>c.flatten())];}
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(recovery,initialRead) {
  globalThis.document={createElement:tag=>new Element(tag),addEventListener(){},removeEventListener(){}};
  const root=new Element('div'), calls=[];
  const card={id:'pub',place:'The oval',hostName:'Mo',departsAt:'2030-02-03T12:00Z',contactText:'Flag'};
  let state={status:'reserved',eventStatus:'on',partySize:1,meetups:[card],meetup:{id:'pub',status:'joined',displayName:'Alias',people:1}};
  let read=initialRead || (async()=>state);
  const pass={state:()=>read(),remember:store=>store.save(),join:async(...args)=>{calls.push(args);state={...state,meetup:null};},close:()=>calls.push('closed')};
  const controller=mountPass(root,'Event',pass,{rideId:'ride',expiresAt:new Date(Date.now()+60000).toISOString()},new Element('p'),recovery);
  return {controller,calls,button:name=>root.flatten().find(el=>el.tag==='button'&&el.textContent===name),
    text:()=>root.flatten().map(el=>el.textContent).join(' '),read:fn=>{read=fn;},state};
}
test('a withdrawn publication can be left independently of currently approved cards',async t=>{
 const f=fixture();t.after(()=>typeof f.controller==='function'?f.controller():f.controller.close());await tick();
 f.read(async()=>({...f.state,meetups:[],meetup:{...f.state.meetup,status:'unavailable'}}));
 await f.button('Refresh meet-ups').onclick();assert.ok(!f.button('Join meet-up'));
 assert.ok(f.button('Leave meet-up'));await f.button('Leave meet-up').onclick();assert.deepEqual(f.calls[0],['pub',false,'',0]);
});

test('remember is explicit; navigation preserves it while confirmed forgetting removes it',async t=>{
 let saves=0,forgot=0;const store={save:()=>{saves++;return true;},forget:()=>{forgot++;return true;}};
 const f=fixture({store,remembered:false});t.after(()=>f.controller.dispose?.());await tick();
 assert.equal(saves,0);assert.match(f.text(),/Anyone using/i);
 assert.ok(f.button('Remember on this browser'));f.button('Remember on this browser').onclick();
 assert.equal(saves,1);assert.match(f.text(),/Remembered on this browser/);
 assert.equal(typeof f.controller.dispose,'function');f.controller.dispose();assert.equal(forgot,0);
 const reopened=fixture({store,remembered:true});await tick();
 reopened.button('Forget pass').onclick();assert.equal(forgot,0);
 reopened.button('Confirm forget').onclick();assert.equal(forgot,1);
});

test('failed storage operations never announce successful remembering or forgetting',async t=>{
 const f=fixture({store:{save:()=>false,forget:()=>false},remembered:false});t.after(()=>f.controller.dispose?.());await tick();
 assert.ok(f.button('Remember on this browser'));f.button('Remember on this browser').onclick();
 assert.match(f.text(),/Couldn’t remember/i);assert.doesNotMatch(f.text(),/Remembered on this browser/);
 f.button('Forget pass').onclick();f.button('Confirm forget').onclick();
 assert.match(f.text(),/couldn’t remove/i);assert.doesNotMatch(f.text(),/The oval/);
});

test('revoked recovery clears saved key and private content; offline retry keeps key available',async t=>{
 let forgotten=0;const f=fixture({store:{forget:()=>{forgotten++;return true;}},remembered:true});
 t.after(()=>f.controller.dispose?.());await tick();
 f.read(async()=>{throw Error('offline');});await f.button('Refresh meet-ups').onclick();
 assert.equal(forgotten,0);assert.ok(f.button('Refresh meet-ups'));assert.doesNotMatch(f.text(),/The oval/);
 f.read(async()=>{throw Object.assign(Error('unavailable'),{passUnavailable:true});});
 await f.button('Refresh meet-ups').onclick();
 assert.equal(forgotten,1);assert.match(f.text(),/expired or is no longer available/i);
 assert.ok(!f.button('Refresh meet-ups'));assert.doesNotMatch(f.text(),/The oval/);
});

test('failed remembered access stops claiming to check, and retry restores the saved-key message',async t=>{
 const f=fixture({store:{forget:()=>true},remembered:true},async()=>{throw Error('offline');});
 t.after(()=>f.controller.dispose());await tick();
 assert.doesNotMatch(f.text(),/Checking its current access/);
 assert.match(f.text(),/Remembered on this browser\. Current access could not be checked/);
 f.read(async()=>f.state);await f.button('Refresh meet-ups').onclick();
 assert.match(f.text(),/Remembered on this browser until/);
 assert.doesNotMatch(f.text(),/Current access could not be checked/);
 f.controller.beginPublicRefresh();await f.controller.finishPublicRefresh('failed');
 assert.match(f.text(),/Remembered on this browser\. Current access could not be checked/);
});
test('public refresh removes old contacts immediately, and cancellation, missing events and errors suppress stale cards',async t=>{
 const f=fixture();t.after(()=>typeof f.controller==='function'?f.controller():f.controller.close());await tick();
 assert.match(f.text(),/1 person\./);
 for(const publicState of ['cancelled','unavailable','failed']){
   f.controller.beginPublicRefresh();assert.doesNotMatch(f.text(),/The oval/);
   await f.controller.finishPublicRefresh(publicState);
   assert.doesNotMatch(f.text(),/The oval/);assert.ok(!f.button('Join meet-up'));
 }
 f.controller.beginPublicRefresh();await f.controller.finishPublicRefresh('on');assert.match(f.text(),/The oval/);
});
test('forget requires confirmation, clears the pass, and a late refresh cannot restore its cards',async t=>{
 const f=fixture();t.after(()=>typeof f.controller==='function'?f.controller():f.controller.close());await tick();
 f.button('Forget pass').onclick();assert.ok(!f.calls.length);
 f.button('Keep pass').onclick();assert.ok(!f.button('Confirm forget'));
 let resolve;f.read(()=>new Promise(r=>resolve=r));const pending=f.button('Refresh meet-ups').onclick();
 f.button('Forget pass').onclick();f.button('Confirm forget').onclick();
 resolve(f.state);await pending;f.controller.beginPublicRefresh();await f.controller.finishPublicRefresh('on');
 assert.deepEqual(f.calls,['closed']);assert.doesNotMatch(f.text(),/The oval/);assert.match(f.text(),/booking stays/i);
});
