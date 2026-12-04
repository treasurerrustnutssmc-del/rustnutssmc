import test from 'node:test';
import assert from 'node:assert/strict';
import { mountPass } from '../app/guest-pass-view.js';

// Minimal DOM surface for exercising actual mounted controls and late asynchronous responses.
class Element {
  children=[]; textContent=''; disabled=false; checked=false; style={}; attributes={};
  constructor(tag){this.tag=tag;}
  append(...nodes){this.children.push(...nodes);for(const n of nodes)n.parent=this;}
  replaceChildren(...nodes){
    if(this.children.some(n=>n.flatten().includes(globalThis.document?.activeElement)))document.activeElement=document.body;
    this.children=[];this.textContent='';this.append(...nodes);
  }
  remove(){if(this.parent)this.parent.children=this.parent.children.filter(n=>n!==this);}
  setAttribute(key,value){this.attributes[key]=value;} removeAttribute(key){delete this.attributes[key];delete this[key];}
  focus(){document.activeElement=this;} setSelectionRange(start,end,direction){this.selectionStart=start;this.selectionEnd=end;this.selectionDirection=direction;}
  reportValidity(){return true;} setCustomValidity(){}
  flatten(){return [this,...this.children.flatMap(c=>c.flatten())];}
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(recovery,initialRead,options={}) {
  const listeners=new Map(),windowListeners=new Map();
  globalThis.document={hidden:false,body:new Element('body'),createElement:tag=>new Element(tag),addEventListener:(name,fn)=>listeners.set(name,fn),removeEventListener:name=>listeners.delete(name)};
  globalThis.window={addEventListener:(name,fn)=>windowListeners.set(name,fn),removeEventListener:name=>windowListeners.delete(name)};
  const root=new Element('div'), calls=[];
  const card={id:'pub',place:'The oval',hostName:'Mo',departsAt:'2098-02-03T12:00Z',contactText:'Flag',...options.card};
  let state={status:'reserved',eventStatus:'on',partySize:1,meetups:[card],meetup:{id:'pub',status:'joined',displayName:'Alias',people:1},...options.state};
  let read=initialRead || (async()=>state);
  const pass={state:()=>read(),remember:store=>store.save(),join:async(...args)=>{calls.push(args);state={...state,meetup:null};},
    requestBuddy:async(...args)=>{calls.push(['request',...args]);state={...state,buddy:{...state.buddy,status:'requested',request:'request'}};},
    cancelBuddy:async(...args)=>{calls.push(['cancel',...args]);state={...state,buddy:{selection:'selection',publication:'pub',status:'ended'}};},
    close:()=>calls.push('closed'),...options.pass};
  const controller=mountPass(root,'Event',pass,{rideId:'ride',expiresAt:options.expiresAt || new Date(Date.now()+60000).toISOString()},new Element('p'),recovery);
  return {controller,calls,root,button:name=>root.flatten().find(el=>el.tag==='button'&&el.textContent===name),
    text:()=>root.flatten().map(el=>el.textContent).join(' '),read:fn=>{read=fn;},state,
    hide:()=>{document.hidden=true;listeners.get('visibilitychange')?.();},show:()=>{document.hidden=false;listeners.get('visibilitychange')?.();},
    blur:()=>windowListeners.get('blur')?.(),focus:()=>windowListeners.get('focus')?.(),
    dispatch:(name,event={})=>windowListeners.get(name)?.({type:name,...event}),listeners,windowListeners};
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
 assert.match(f.text(),/Remembered on this browser until/);
 assert.match(f.text(),/Public event details are unavailable/);assert.doesNotMatch(f.text(),/The oval/);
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

const eligible={selection:'selection',publication:'pub'};
const active=status=>({...eligible,status,request:'request'});
const buddyFixture=(options={})=>fixture(undefined,undefined,{...options,state:{buddy:eligible,...options.state}});

test('a guest must explicitly check adult consent before asking; joining never creates a request',async t=>{
 const f=buddyFixture();t.after(()=>f.controller.close());await tick();
 const ask=f.button('Ask for a ride buddy');assert.ok(ask);assert.equal(ask.disabled,true);assert.deepEqual(f.calls,[]);
 const consent=f.root.flatten().find(el=>el.type==='checkbox');assert.equal(consent.checked,false);
 assert.match(f.text(),/adult.*myself/i);assert.match(f.text(),/Alias/);assert.match(f.text(),/host and organisers/i);
 const form=consent.parent.parent;await form.onsubmit({preventDefault(){}});assert.deepEqual(f.calls,[]);
 consent.checked=true;consent.onchange();assert.equal(ask.disabled,false);await form.onsubmit({preventDefault(){}});await tick();
 assert.deepEqual(f.calls,[['request','pub','selection',true]]);assert.match(f.text(),/asked for a ride buddy/i);assert.ok(f.button('Cancel buddy request'));
});

test('Buddy states use current confirmed names and exact optional photos, with a name-only welcome',async t=>{
 const f=buddyFixture({state:{buddy:active('offered')}});t.after(()=>f.controller.close());await tick();
 assert.match(f.text(),/waiting for organiser confirmation/i);assert.ok(!f.button('Show buddy and bike photos'));
 f.read(async()=>({...f.state,buddy:active('confirmed')}));await f.button('Refresh meet-ups').onclick();
 assert.match(f.text(),/Your ride buddy/);assert.match(f.text(),/Mo/);assert.match(f.text(),/Melbourne time/);assert.ok(!f.button('Show buddy and bike photos'));
 f.read(async()=>({...f.state,buddy:{status:'ended'}}));await f.button('Refresh meet-ups').onclick();
 assert.match(f.text(),/This introduction has ended/);assert.doesNotMatch(f.text(),/Your ride buddy/);assert.ok(f.button('Update RSVP'));
});

test('absent Buddy and no meet-up keep the ordinary booking and RSVP independently usable',async t=>{
 const f=fixture();t.after(()=>f.controller.close());await tick();assert.ok(f.button('Update RSVP'));assert.ok(!f.button('Ask for a ride buddy'));
 f.read(async()=>({...f.state,meetup:null}));await f.button('Refresh meet-ups').onclick();
 assert.match(f.text(),/Join a meet-up to ask for a ride buddy/);assert.match(f.text(),/Going straight to the start/);assert.ok(f.button('Join meet-up'));
});

test('ending a confirmed introduction is an inline choice and cancels only the displayed request',async t=>{
 const f=buddyFixture({state:{buddy:active('confirmed')}});t.after(()=>f.controller.close());await tick();
 const end=f.button('End introduction');assert.ok(end);end.onclick();assert.deepEqual(f.calls,[]);
 f.button('Keep introduction').onclick();assert.ok(!f.button('Confirm end introduction'));
 f.button('End introduction').onclick();await f.button('Confirm end introduction').onclick();
 assert.deepEqual(f.calls,[['cancel','request']]);assert.match(f.text(),/This introduction has ended/);assert.ok(f.button('Update RSVP'));
});

test('changing a joined party first explains that its current introduction will end',async t=>{
 const f=buddyFixture({state:{buddy:active('confirmed')}});t.after(()=>f.controller.close());await tick();
 f.button('Leave meet-up').onclick();assert.deepEqual(f.calls,[]);assert.match(f.text(),/end.*introduction/i);
 f.button('Keep meet-up').onclick();assert.deepEqual(f.calls,[]);
 f.button('Leave meet-up').onclick();await f.button('Confirm meet-up change').onclick();assert.deepEqual(f.calls,[['pub',false,'',0]]);
});

test('a detached confirmation cannot cancel a new request after refresh',async t=>{
 const f=buddyFixture({state:{buddy:active('confirmed')}});t.after(()=>f.controller.close());await tick();
 f.button('End introduction').onclick();const oldConfirm=f.button('Confirm end introduction');assert.ok(oldConfirm);
 f.read(async()=>({...f.state,buddy:{...active('requested'),request:'new'}}));await f.button('Refresh meet-ups').onclick();
 await oldConfirm.onclick();assert.deepEqual(f.calls,[]);assert.ok(f.button('Cancel buddy request'));
});

test('a lost Buddy reply refreshes before showing a result and failed refresh suspends actions',async t=>{
 const f=buddyFixture({pass:{requestBuddy:async()=>{throw Error('private server detail');}}});t.after(()=>f.controller.close());await tick();
 const consent=f.root.flatten().find(el=>el.type==='checkbox');assert.ok(consent);consent.checked=true;consent.onchange();
 f.read(async()=>{throw Error('offline');});await consent.parent.parent.onsubmit({preventDefault(){}});await tick();
 assert.doesNotMatch(f.text(),/private server detail|Booking confirmed|Your ride buddy/);assert.match(f.text(),/couldn’t.*check|couldn’t refresh/i);
 assert.ok(!f.button('Ask for a ride buddy'));assert.ok(f.button('Refresh meet-ups'));assert.match(f.text(),/contact/i);
});

test('hide and blur clear private DOM; late reads stay hidden and focus rereads',async t=>{
 const f=buddyFixture({state:{buddy:active('confirmed')}});t.after(()=>f.controller.close());await tick();
 let resolve;f.read(()=>new Promise(r=>resolve=r));const pending=f.button('Refresh meet-ups').onclick();f.hide();
 resolve(f.state);await pending;assert.doesNotMatch(f.text(),/Your ride buddy|The oval|Alias/);
 f.read(async()=>f.state);f.show();await tick();assert.match(f.text(),/Your ride buddy/);
 f.blur();assert.doesNotMatch(f.text(),/Your ride buddy|The oval|Alias/);f.focus();await tick();assert.match(f.text(),/Your ride buddy/);
 f.controller.close();assert.equal(f.listeners.size,0);assert.equal(f.windowListeners.size,0);
});

test('Buddy media uses a separate loader; hide revokes both blobs and discards a late pair',async t=>{
 const revoked=[];let issued=0,resolve;const originalCreate=URL.createObjectURL,originalRevoke=URL.revokeObjectURL;
 URL.createObjectURL=()=>`blob:fixture-${++issued}`;URL.revokeObjectURL=url=>revoked.push(url);
 t.after(()=>{URL.createObjectURL=originalCreate;URL.revokeObjectURL=originalRevoke;});
 const photo={id:'recognition',description:'Blue bike',portrait:'portrait',bike:'bike'};
 const f=buddyFixture({card:{recognition:photo},state:{buddy:{...active('confirmed'),recognition:'recognition'}},
  pass:{buddyPhotos:()=>new Promise(r=>resolve=r),photos:()=>{throw Error('wrong audience');}}});t.after(()=>f.controller.close());await tick();
 const show=f.button('Show buddy and bike photos');assert.ok(show);const pending=show.onclick();f.hide();
 resolve({blobs:[new Blob(),new Blob()],until:Date.now()+45000});await pending;assert.equal(issued,0);
 f.show();await tick();const second=f.button('Show buddy and bike photos').onclick();resolve({blobs:[new Blob(),new Blob()],until:Date.now()+45000});await second;
 const images=f.root.flatten().filter(el=>el.tag==='img');assert.equal(issued,2);assert.equal(images.length,2);f.blur();assert.equal(revoked.length,2);
 assert.ok(images.every(img=>img.src===undefined));
 assert.equal(f.root.flatten().filter(el=>el.tag==='img').length,0);
});

test('a general meet-up photo response cannot fill the personal Buddy area',async t=>{
 const original=URL.createObjectURL;let issued=0,resolveGeneral,resolveBuddy;
 URL.createObjectURL=()=>`blob:context-${++issued}`;t.after(()=>{URL.createObjectURL=original;});
 const f=buddyFixture({card:{recognition:{id:'recognition',description:'Blue bike',portrait:'portrait',bike:'bike'}},
  state:{buddy:{...active('confirmed'),recognition:'recognition'}},
  pass:{photos:()=>new Promise(r=>resolveGeneral=r),buddyPhotos:()=>new Promise(r=>resolveBuddy=r)}});t.after(()=>f.controller.close());await tick();
 const general=f.button('Show photos').onclick(),personal=f.button('Show buddy and bike photos').onclick();
 const pair={blobs:[new Blob(),new Blob()],until:Date.now()+45000};resolveGeneral(pair);await general;assert.equal(issued,0);
 resolveBuddy(pair);await personal;assert.equal(issued,2);assert.deepEqual(f.root.flatten().filter(el=>el.tag==='img').map(el=>el.alt),['Your ride buddy','Ride buddy’s bike']);
});

test('a late Buddy write cannot restore the page while hidden and return checks current state',async t=>{
 let resolve;const f=buddyFixture({pass:{requestBuddy:()=>new Promise(r=>resolve=r)}});t.after(()=>f.controller.close());await tick();
 const consent=f.root.flatten().find(el=>el.type==='checkbox');consent.checked=true;consent.onchange();
 const pending=consent.parent.parent.onsubmit({preventDefault(){}});f.hide();resolve();await pending;
 assert.doesNotMatch(f.text(),/Your ride buddy|Alias|The oval|asked for a ride buddy/);
 f.read(async()=>({...f.state,buddy:active('offered')}));f.show();await tick();assert.match(f.text(),/waiting for organiser confirmation/i);
});

test('the departure cutoff clears Buddy details while a refresh is blocked',async t=>{
 t.mock.timers.enable({apis:['setTimeout','Date'],now:Date.parse('2030-01-01T00:00:00Z')});
 const f=buddyFixture({card:{departsAt:'2030-01-01T00:00:02Z'},state:{buddy:active('confirmed')}});t.after(()=>f.controller.close());await tick();
 assert.match(f.text(),/Your ride buddy/);f.read(()=>new Promise(()=>{}));t.mock.timers.tick(2000);await tick();
 assert.doesNotMatch(f.text(),/Your ride buddy|The oval|Alias/);assert.ok(!f.button('End introduction'));
});

test('bounded refresh runs only while visible and pass expiry removes all actions',async t=>{
 t.mock.timers.enable({apis:['setTimeout','Date'],now:Date.parse('2030-01-01T00:00:00Z')});
 let reads=0;const f=buddyFixture({state:{buddy:active('confirmed')}});t.after(()=>f.controller.close());await tick();
 f.read(async()=>{reads++;return f.state;});t.mock.timers.tick(30000);await tick();assert.equal(reads,1);
 f.hide();t.mock.timers.tick(20000);await tick();assert.equal(reads,1);f.show();await tick();assert.equal(reads,2);
 t.mock.timers.tick(10000);await tick();assert.doesNotMatch(f.text(),/Your ride buddy|Alias|The oval/);assert.ok(!f.button('Refresh meet-ups'));
});

function editDraft(f){
 const name=f.root.flatten().find(el=>el.type==='text'),people=f.root.flatten().find(el=>el.type==='number');
 name.value='Unsubmitted replacement name';people.value='2';name.focus();name.setSelectionRange(4,13,'forward');
 const consent=f.root.flatten().find(el=>el.type==='checkbox');if(consent){consent.checked=true;consent.onchange();}
}

test('an identical background refresh restores unsent RSVP fields, consent, focus and caret',async t=>{
 t.mock.timers.enable({apis:['setTimeout','Date'],now:Date.parse('2030-01-01T00:00:00Z')});
 const f=buddyFixture({state:{partySize:2}});t.after(()=>f.controller.close());await tick();editDraft(f);
 let resolve;f.read(()=>new Promise(r=>resolve=r));t.mock.timers.tick(30000);await tick();
 assert.doesNotMatch(f.text(),/Alias|The oval/);assert.ok(!f.button('Ask for a ride buddy'));
 resolve({...f.state});await tick();
 const name=f.root.flatten().find(el=>el.type==='text'),people=f.root.flatten().find(el=>el.type==='number');
 assert.equal(name.value,'Unsubmitted replacement name');assert.equal(people.value,'2');
 assert.equal(f.root.flatten().find(el=>el.type==='checkbox').checked,true);assert.equal(f.button('Ask for a ride buddy').disabled,false);
 assert.equal(document.activeElement,name);assert.equal(name.selectionStart,4);assert.equal(name.selectionEnd,13);assert.equal(name.selectionDirection,'forward');
 assert.deepEqual(f.calls,[]);
});

test('background refresh discards drafts and consent when the selection or shared party changes',async t=>{
 t.mock.timers.enable({apis:['setTimeout','Date'],now:Date.parse('2030-01-01T00:00:00Z')});
 for(const change of [state=>({...state,buddy:{...eligible,selection:'different'}}),
  state=>({...state,meetup:{...state.meetup,displayName:'Fresh alias',people:2}})]){
  const f=buddyFixture({state:{partySize:2}});await tick();editDraft(f);const changed=change(f.state);
  f.read(async()=>changed);t.mock.timers.tick(30000);await tick();
  const name=f.root.flatten().find(el=>el.type==='text'),people=f.root.flatten().find(el=>el.type==='number');
  assert.equal(name.value,changed.meetup.displayName);assert.equal(people.value,String(changed.meetup.people));
  assert.equal(f.root.flatten().find(el=>el.type==='checkbox').checked,false);assert.equal(f.button('Ask for a ride buddy').disabled,true);
  assert.notEqual(document.activeElement,name);f.controller.close();
 }
});

test('a failed background check clears confirmed details and forgets unsent edits before recovery',async t=>{
 t.mock.timers.enable({apis:['setTimeout','Date'],now:Date.parse('2030-01-01T00:00:00Z')});
 const f=buddyFixture({state:{partySize:2,buddy:active('confirmed')}});t.after(()=>f.controller.close());await tick();editDraft(f);
 f.read(async()=>{throw Error('offline');});t.mock.timers.tick(30000);await tick();
 assert.doesNotMatch(f.text(),/Your ride buddy|Alias|The oval|Unsubmitted/);assert.ok(!f.button('Update RSVP'));assert.ok(!f.button('End introduction'));
 f.read(async()=>f.state);await f.button('Refresh meet-ups').onclick();
 assert.equal(f.root.flatten().find(el=>el.type==='text').value,'Alias');assert.equal(f.root.flatten().find(el=>el.type==='number').value,'1');
 assert.notEqual(document.activeElement,f.root.flatten().find(el=>el.type==='text'));
});

test('hiding or blurring during a poll discards drafts and consent before a later identical read',async t=>{
 t.mock.timers.enable({apis:['setTimeout','Date'],now:Date.parse('2030-01-01T00:00:00Z')});
 for(const mode of ['hide','blur']){
  const f=buddyFixture({state:{partySize:2}});await tick();editDraft(f);let resolve;
  f.read(()=>new Promise(r=>resolve=r));t.mock.timers.tick(30000);await tick();f[mode]();resolve(f.state);await tick();
  assert.doesNotMatch(f.text(),/Alias|The oval|Unsubmitted/);f.read(async()=>f.state);f[mode==='hide'?'show':'focus']();await tick();
  assert.equal(f.root.flatten().find(el=>el.type==='text').value,'Alias');assert.equal(f.root.flatten().find(el=>el.type==='number').value,'1');
  assert.equal(f.root.flatten().find(el=>el.type==='checkbox').checked,false);f.controller.close();
 }
});

test('an identical poll restores focus to the still-current Ask, RSVP and introduction actions',async t=>{
 t.mock.timers.enable({apis:['setTimeout','Date'],now:Date.parse('2030-01-01T00:00:00Z')});
 const photo={id:'recognition',description:'Blue bike',portrait:'portrait',bike:'bike'};
 const cases=[
  ['Ask for a ride buddy',{}],['Update RSVP',{}],['Leave meet-up',{}],
  ['End introduction',{state:{buddy:active('confirmed')}}],['Cancel buddy request',{state:{buddy:active('requested')}}],
  ['Show buddy and bike photos',{state:{buddy:{...active('confirmed'),recognition:'recognition'}},card:{recognition:photo}}],
  ['Show photos',{card:{recognition:photo}}]
 ];
 for(const [label,options] of cases){
  const f=buddyFixture(options);await tick();
  const consent=f.root.flatten().find(el=>el.type==='checkbox');if(consent){consent.checked=true;consent.onchange();}
  f.button(label).focus();t.mock.timers.tick(30000);await tick();
  assert.equal(document.activeElement?.textContent,label);assert.ok(document.activeElement===f.button(label));assert.equal(document.activeElement.disabled,false);assert.deepEqual(f.calls,[]);
  f.controller.close();
 }
});

test('an unchanged poll does not revive an open destructive confirmation or move focus from another control',async t=>{
 t.mock.timers.enable({apis:['setTimeout','Date'],now:Date.parse('2030-01-01T00:00:00Z')});
 const f=buddyFixture({expiresAt:'2030-01-01T00:02:00Z',state:{buddy:active('confirmed')}});t.after(()=>f.controller.close());await tick();
 f.button('End introduction').onclick();f.button('Confirm end introduction').focus();
 t.mock.timers.tick(30000);await tick();assert.equal(document.activeElement,document.body);assert.ok(!f.button('Confirm end introduction'));
 f.button('End introduction').focus();let resolve;f.read(()=>new Promise(r=>resolve=r));
 t.mock.timers.tick(30000);await tick();f.button('Forget pass').focus();resolve(f.state);await tick();
 assert.equal(document.activeElement,f.button('Forget pass'));assert.deepEqual(f.calls,[]);
});

test('an identical authorised poll restores the reading position without the page smooth-scroll animation',async t=>{
 t.mock.timers.enable({apis:['setTimeout','Date'],now:Date.parse('2030-01-01T00:00:00Z')});
 const f=buddyFixture({state:{buddy:active('confirmed')}});t.after(()=>f.controller.close());await tick();
 const scrolls=[];window.scrollX=0;window.scrollY=780;
 document.scrollingElement={scrollWidth:390,clientWidth:390,scrollHeight:1800,clientHeight:844};
 window.scrollTo=position=>{scrolls.push(position);window.scrollX=position.left;window.scrollY=position.top;};
 let resolve;f.read(()=>new Promise(r=>resolve=r));t.mock.timers.tick(30000);await tick();
 document.scrollingElement.scrollHeight=1084;window.scrollY=240;f.dispatch('scroll');
 assert.doesNotMatch(f.text(),/Your ride buddy|The oval/);resolve({...f.state});await tick();
 assert.equal(window.scrollY,780);assert.deepEqual(scrolls,[{left:0,top:780,behavior:'instant'}]);assert.match(f.text(),/Your ride buddy/);
 assert.deepEqual([...f.windowListeners.keys()].sort(),['blur','focus']);
});

test('changed requests, failed checks, hide, blur and expiry discard pending focus and reading position',async t=>{
 t.mock.timers.enable({apis:['setTimeout','Date'],now:Date.parse('2030-01-01T00:00:00Z')});
 for(const condition of ['changed','failed','hide','blur','expiry']){
  const f=buddyFixture({state:{buddy:active('confirmed')}});await tick();f.button('End introduction').focus();
  const scrolls=[];window.scrollX=0;window.scrollY=640;window.scrollTo=position=>{scrolls.push(position);window.scrollY=position.top;};
  let resolve,reject;f.read(()=>new Promise((yes,no)=>{resolve=yes;reject=no;}));t.mock.timers.tick(30000);await tick();window.scrollY=0;
  if(condition==='hide' || condition==='blur')f[condition]();
  if(condition==='expiry')t.mock.timers.tick(30000);
  if(condition==='failed')reject(Error('offline'));
  else resolve(condition==='changed'?{...f.state,buddy:{...active('confirmed'),request:'new-request'}}:f.state);
  await tick();assert.equal(window.scrollY,0,condition);assert.deepEqual(scrolls,[],condition);assert.equal(document.activeElement,document.body,condition);
  assert.deepEqual([...f.windowListeners.keys()].sort(),condition==='expiry'?[]:['blur','focus']);
  if(condition==='changed'){assert.ok(f.button('End introduction'));assert.deepEqual(f.calls,[]);}
  else assert.doesNotMatch(f.text(),/Your ride buddy|The oval/);
  f.controller.close();
 }
});

test('newer focus and scroll during a delayed identical poll take precedence over saved navigation',async t=>{
 t.mock.timers.enable({apis:['setTimeout','Date'],now:Date.parse('2030-01-01T00:00:00Z')});
 const f=buddyFixture();t.after(()=>f.controller.close());await tick();
 const consent=f.root.flatten().find(el=>el.type==='checkbox');consent.checked=true;consent.onchange();f.button('Ask for a ride buddy').focus();
 window.scrollX=0;window.scrollY=780;const scrolls=[];
 window.scrollTo=position=>{scrolls.push(position);window.scrollY=position.top;};
 let resolve;f.read(()=>new Promise(r=>resolve=r));t.mock.timers.tick(30000);await tick();
 window.scrollY=120;f.button('Forget pass').focus();resolve(f.state);await tick();
 assert.equal(document.activeElement,f.button('Forget pass'));assert.equal(window.scrollY,120);assert.deepEqual(scrolls,[]);
 assert.equal(f.button('Ask for a ride buddy').disabled,false);assert.deepEqual([...f.windowListeners.keys()].sort(),['blur','focus']);
});

test('pending wheel, touch, pointer, keyboard and focus navigation suppress old reading and focus restoration',async t=>{
 t.mock.timers.enable({apis:['setTimeout','Date'],now:Date.parse('2030-01-01T00:00:00Z')});
 for(const input of ['wheel','touchstart','touchmove','pointerdown','keydown','focusin']){
  const f=buddyFixture();await tick();const consent=f.root.flatten().find(el=>el.type==='checkbox');consent.checked=true;consent.onchange();f.button('Ask for a ride buddy').focus();
  window.scrollX=0;window.scrollY=780;const scrolls=[];window.scrollTo=position=>{scrolls.push(position);window.scrollY=position.top;};
  let resolve;f.read(()=>new Promise(r=>resolve=r));t.mock.timers.tick(30000);await tick();
  window.scrollY=0;f.dispatch(input,{key:'PageDown',target:document.body});resolve(f.state);await tick();
  assert.equal(window.scrollY,0,input);assert.deepEqual(scrolls,[],input);assert.equal(document.activeElement,document.body,input);
  assert.equal(f.button('Ask for a ride buddy').disabled,false);assert.deepEqual([...f.windowListeners.keys()].sort(),['blur','focus']);f.controller.close();
 }
});

test('viewport scrolling away from the layout clamp suppresses a pending reading restore',async t=>{
 t.mock.timers.enable({apis:['setTimeout','Date'],now:Date.parse('2030-01-01T00:00:00Z')});
 const f=buddyFixture();t.after(()=>f.controller.close());await tick();
 document.scrollingElement={scrollWidth:390,clientWidth:390,scrollHeight:1800,clientHeight:844};
 window.scrollX=0;window.scrollY=780;const scrolls=[];window.scrollTo=position=>{scrolls.push(position);window.scrollY=position.top;};
 let resolve;f.read(()=>new Promise(r=>resolve=r));t.mock.timers.tick(30000);await tick();
 document.scrollingElement.scrollHeight=1084;window.scrollY=240;f.dispatch('scroll');
 window.scrollY=120;f.dispatch('scroll');resolve(f.state);await tick();
 assert.equal(window.scrollY,120);assert.deepEqual(scrolls,[]);assert.deepEqual([...f.windowListeners.keys()].sort(),['blur','focus']);
});

test('waiting projection stays distinct from booked content on refresh, failure and exact expiry',async t=>{
 let now=Date.now(),resolve;const realNow=Date.now;Date.now=()=>now;
 const end=now+40000;
 const state={kind:'waitingPass',eventStatus:'on',wait:{state:'waiting',mode:'new',places:2,job:null}};
 let read=async()=>state;
 const f=fixture({version:2,store:{forget:()=>true},remembered:true},undefined,{expiresAt:new Date(end).toISOString(),pass:{stateV2:()=>read()}});
 t.after(()=>{Date.now=realNow;f.controller.dispose();});await tick();
 assert.match(f.text(),/On the waiting list · no bike places booked/);
 const refresh=()=>f.button('Refresh pass').onclick();
 read=async()=>{throw Error('offline');};await refresh();
 assert.doesNotMatch(f.text(),/booking was recorded|ride buddy|The oval/i);
 read=()=>new Promise(r=>resolve=r);const late=refresh();now=end;await refresh();resolve(state);await late;
 assert.match(f.text(),/expired/);assert.doesNotMatch(f.text(),/On the waiting list|The oval/);
});

test('focus enters the withdrawal confirmation and Keep waiting restores the original action',async t=>{
 const state={kind:'waitingPass',eventStatus:'on',wait:{mode:'new',state:'waiting',places:2,job:null}};
 const f=fixture(undefined,undefined,{pass:{stateV2:async()=>state}});t.after(()=>f.controller.dispose());await tick();
 const withdraw=f.button('Withdraw bike request');withdraw.focus();withdraw.onclick();
 assert.equal(document.activeElement,f.button('Confirm withdrawal'));
 f.button('Keep waiting').onclick();assert.equal(document.activeElement,withdraw);assert.equal(f.button('Withdraw bike request'),withdraw);
});
