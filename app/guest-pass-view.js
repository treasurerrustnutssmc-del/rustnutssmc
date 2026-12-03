import { guestEventWhen, guestEventLink } from './site-api.js';
import { buddyCard } from './guest-ride-buddy.js';

// Guest data only enters text nodes; photos use temporary object URLs owned by the open card.
const node = (tag, text) => {
  const el = document.createElement(tag);
  if (text !== undefined) el.textContent = text;
  return el;
};
function button(label, action) {
  const el=node('button',label); el.type='button'; el.className='btn btn-primary'; el.onclick=action; return el;
}
const departure = new Intl.DateTimeFormat('en-AU',{timeZone:'Australia/Melbourne',dateStyle:'medium',timeStyle:'short'});
let reviewNumber=0;

export function showWaitConsent(area,context,party,{current,submit,back}) {
  const places=Number(party.riding)+Number(party.pillion)+party.guests;
  const job=context.helperJob || party.job;
  const summary=node('p',places+(places===1?' bike place':' bike places')+(job?' · Helper job: '+job: ' · No helper job'));
  const event=context.occurrence;
  const when=node('p',guestEventWhen(event)),where=node('p',[event.location,event.cause].filter(Boolean).join(' · '));
  const id='wait-review-'+(++reviewNumber);
  summary.id=id+'-party';when.id=id+'-when';where.id=id+'-event';
  const consent=node('input');consent.type='checkbox';consent.checked=false;
  consent.setAttribute('aria-describedby',[summary.id,when.id,where.id].join(' '));
  const label=node('label');label.className='wait-consent';
  label.append(consent,node('span','I agree that a charity organiser may book this whole party with these details later.'));
  const confirm=button('Join waiting list',()=>{if(current() && consent.checked===true && !confirm.disabled){confirm.disabled=true;return submit();}});
  confirm.disabled=true;consent.onchange=()=>{if(current())confirm.disabled=!consent.checked;};
  const heading=node('h3','Review your waiting-list request');heading.tabIndex=-1;
  area.replaceChildren(heading,summary,when,where,
    node('p','Waiting reserves no places. Check this pass for an update. We won’t send an automatic email or text.'),
    label,confirm,button('Back',()=>{if(current())back();}));
  heading.focus();
}

export function mountPass(container, title, pass, receipt, bookingNote, recovery) {
  const panel=node('section');panel.className='charity-ride guest-pass';
  const heading=node('h2','Your event pass');heading.tabIndex=-1;
  const eventHeading=node('h3',title);
  const content=node('div');const status=node('p');status.setAttribute('role','status');
  const modern=typeof pass.stateV2==='function';
  const refreshButton=button(modern?'Refresh pass':'Refresh meet-ups',()=>load());
  let remembered=Boolean(recovery?.remembered);
  let saveAttempted=remembered;
  let acknowledgement=recovery?.version===2 && !remembered?'Waiting-list request received.':'';
  const rememberedMessage=()=> 'Remembered on this browser until '+departure.format(new Date(receipt.expiresAt))+' Melbourne time. Forget pass removes the saved key.';
  const uncheckedMessage='Remembered on this browser. Current access could not be checked.';
  const rememberControls=node('div'),rememberStatus=node('p');rememberStatus.setAttribute('role','status');
  const pageHint=node('p','Keep this page open. Reloading or leaving closes your pass unless you choose Remember on this browser. Closing this page only closes your access.');
  const rememberButton=button('Remember on this browser',()=>{
    if(!visible() || !accessLive())return;
    saveAttempted=true;
    let saved=false;try{saved=pass.remember(recovery.store);}catch{}
    if(saved){remembered=true;rememberButton.disabled=true;rememberStatus.textContent=rememberedMessage();}
    else rememberStatus.textContent='Couldn’t remember this pass. Keep this page open or try Remember again.';
  });
  if(recovery){
    rememberControls.append(node('p','Only remember on your own browser. Anyone using it can open this pass. No booking form, names or contact details are saved.'),rememberButton,rememberStatus);
    if(recovery.remembered){rememberButton.disabled=true;rememberStatus.textContent='Remembered on this browser. Checking its current access…';}
  }
  const forgetControls=node('div');
  const forgetButton=button('Forget pass',()=>{
    if(!visible())return;
    const ticket=generation;
    forgetControls.replaceChildren(node('p','Forgetting closes this pass and removes its saved key from this browser. You cannot reopen it using a booking reference. Your request or booking stays with the organisers.'),
      button('Confirm forget',()=>{if(visible() && ticket===generation)close();}),button('Keep pass',()=>{if(visible())forgetControls.replaceChildren(forgetButton);}));
  });
  forgetControls.append(forgetButton);
  let publicEvent=recovery?.event,publicStatus=publicEvent?.status??(modern?'loading':'on'), mutationInFlight=null;
  const priorNote=node('div');
  panel.append(heading,eventHeading,pageHint,priorNote,status,content,rememberControls,refreshButton,forgetControls);
  container.append(panel);heading.focus();
  let generation=0, photoGeneration=0, urls=[], images=[], photoTimer, expiryTimer, refreshTimer, cutoffTimer, photoArea=null, closed=false, blurred=false;
  const fields=new Map(),focusTargets=new Map();
  let renderedKey=null,pendingDraft=null,navigationCleanup=null;
  const visible=()=>!closed && !document.hidden && !blurred;
  const endTime=()=>Math.min(Date.parse(receipt.expiresAt),Date.parse(pass.expiresAt || receipt.expiresAt));
  const accessLive=()=>endTime()>Date.now();
  const current=ticket=>ticket===generation && visible() && accessLive();
  function clearPhotos() {
    photoGeneration++;
    clearTimeout(photoTimer);
    images.forEach(img=>{img.onerror=null;img.removeAttribute('src');});images=[];
    photoArea?.replaceChildren();photoArea=null;
    urls.forEach(url=>URL.revokeObjectURL(url));urls=[];
  }
  function rememberControl(key,control){focusTargets.set(key,control);return control;}
  function rememberField(key,field){fields.set(key,field);rememberControl(key,field);}
  function captureDraft() {
    if(!renderedKey)return null;
    const values=[];let focused=null;
    for(const [key,field] of fields){
      values.push({key,value:field.value,checked:field.checked});
    }
    for(const [key,control] of focusTargets){
      if(document.activeElement===control)focused={key,start:control.selectionStart,end:control.selectionEnd,direction:control.selectionDirection};
    }
    const view=globalThis.window;
    const reading=view && Number.isFinite(view.scrollX) && Number.isFinite(view.scrollY)?{left:view.scrollX,top:view.scrollY}:null;
    return {authority:renderedKey,values,focused,reading};
  }
  function stopNavigationWatch(){navigationCleanup?.();navigationCleanup=null;}
  function watchDraftNavigation() {
    const draft=pendingDraft,view=globalThis.window;
    if(!draft || !view)return;
    const navigate=()=>{
      if(pendingDraft!==draft)return;
      draft.reading=null;draft.focused=null;stopNavigationWatch();
    };
    const scrolled=()=>{
      if(!draft.reading)return;
      const page=document.scrollingElement || document.documentElement;
      const left=Math.min(draft.reading.left,Math.max(0,(page?.scrollWidth??0)-(page?.clientWidth??0)));
      const top=Math.min(draft.reading.top,Math.max(0,(page?.scrollHeight??0)-(page?.clientHeight??0)));
      // Removing private content can clamp the viewport without user navigation.
      if(Math.abs(view.scrollX-left)>1 || Math.abs(view.scrollY-top)>1)navigate();
    };
    const inputOptions={capture:true,passive:true},scrollOptions={passive:true};
    const inputs=['wheel','touchstart','touchmove','pointerdown','keydown','focusin'];
    for(const name of inputs)view.addEventListener(name,navigate,inputOptions);
    view.addEventListener('scroll',scrolled,scrollOptions);
    navigationCleanup=()=>{
      for(const name of inputs)view.removeEventListener(name,navigate,inputOptions);
      view.removeEventListener('scroll',scrolled,scrollOptions);
    };
  }
  function restoreDraft(authority) {
    stopNavigationWatch();
    const draft=pendingDraft;pendingDraft=null;
    if(!draft || draft.authority!==authority)return;
    for(const saved of draft.values){
      const field=fields.get(saved.key);if(!field)continue;
      if(field.type==='checkbox'){field.checked=saved.checked;field.onchange();}
      else field.value=saved.value;
    }
    // A newer focus choice also owns the viewport, even if no input event was observed.
    const movedFocus=draft.focused && document.activeElement && document.activeElement!==document.body;
    if(movedFocus)draft.reading=null;
    if(draft.focused && !movedFocus){
      const control=focusTargets.get(draft.focused.key);
      if(control && !control.disabled){
        control.focus({preventScroll:true});
        if(typeof draft.focused.start==='number')control.setSelectionRange(draft.focused.start,draft.focused.end,draft.focused.direction);
      }
    }
    if(draft.reading)globalThis.window?.scrollTo({...draft.reading,behavior:'instant'});
  }
  function clear(keepDraft=false) {
    stopNavigationWatch();
    generation++;forgetControls.replaceChildren(forgetButton);priorNote.replaceChildren();clearPhotos();clearTimeout(refreshTimer);clearTimeout(cutoffTimer);content.replaceChildren();
    fields.clear();focusTargets.clear();renderedKey=null;if(!keepDraft)pendingDraft=null;
  }
  function close({forget=true,message=recovery?.version===2?'This pass has closed. Contact the club for help with your request.':'This pass has closed. Your booking stays with the organisers. Contact them if you need help.'}={}) {
    if(closed)return;
    closed=true;clear();clearTimeout(expiryTimer);pass.close();refreshButton.remove();forgetControls.remove();rememberControls.remove();pageHint.remove();
    status.textContent=message;
    if(forget && recovery && !recovery.store.forget(receipt.rideId,recovery.version??1,receipt.reference)){
      status.textContent=message+' This browser couldn’t remove its saved key. Clear this site’s browser data before sharing this browser.';
      const retry=button('Retry forgetting',()=>{if(recovery.store.forget(receipt.rideId,recovery.version??1,receipt.reference)){status.textContent=message;retry.remove();}});panel.append(retry);
    }
    document.removeEventListener('visibilitychange',visibility);
    globalThis.window?.removeEventListener('blur',blur);
    globalThis.window?.removeEventListener('focus',focus);
  }
  function suspend() {
    if(closed)return;
    clear();pass.invalidate?.();refreshButton.disabled=true;
    if(remembered)rememberStatus.textContent='Remembered on this browser.';
    status.textContent='Your pass is hidden. Return to this page to check its current details.';
  }
  function visibility() {
    if (document.hidden) suspend();
    else if (!accessLive()) expire();
    else if (!blurred) void load();
  }
  function blur(){blurred=true;suspend();}
  function focus(){blurred=false;if(!document.hidden)void load();}
  document.addEventListener('visibilitychange',visibility);
  globalThis.window?.addEventListener('blur',blur);
  globalThis.window?.addEventListener('focus',focus);
  function expire(){close({message:'This pass has expired or is no longer available. This does not cancel a booking. Contact the organisers if you need help.'});}
  function scheduleExpiry() {
    clearTimeout(expiryTimer);
    const left=endTime()-Date.now();
    if(left<=0){expire();return;}
    expiryTimer=setTimeout(scheduleExpiry,Math.min(left,2147483647));
  }
  scheduleExpiry();
  function photoFailure() {
    clear();pass.invalidate?.();refreshButton.disabled=false;
    status.textContent='Photos unavailable. Refresh meet-ups to check your pass or contact the club at rustnutssmc@outlook.com.';
  }
  async function show(card,area,ticket,buddy) {
    if(!current(ticket))return;
    clearPhotos();photoArea=area;
    const photoTicket=photoGeneration;
    area.textContent='Loading photos…';
    try {
      const {blobs,until}=await (buddy?pass.buddyPhotos(buddy):pass.photos(card));
      if(photoTicket!==photoGeneration || !current(ticket) || until<=Date.now()){if(photoTicket===photoGeneration)clearPhotos();return;}
      area.replaceChildren();
      (buddy?['Your ride buddy','Ride buddy’s bike']:['Guest host portrait','Host’s bike']).forEach((label,i)=>{
        const img=node('img'); const url=URL.createObjectURL(blobs[i]);urls.push(url);
        img.alt=label;img.src=url;img.onerror=()=>{if(photoTicket===photoGeneration)photoFailure();};
        images.push(img);area.append(img);
      });
      area.append(node('p',card.recognition.description),button('Hide photos',clearPhotos));
      photoTimer=setTimeout(clearPhotos,Math.max(0,until-Date.now()));
    }catch{if(photoTicket===photoGeneration)photoFailure();}
  }
  function contact() {
    const line=node('p','Need help with your welcome? '),link=node('a','Email the club');
    link.href='mailto:rustnutssmc@outlook.com';link.className='ride-sign-in';rememberControl('buddy-contact',link);line.append(link);return line;
  }
  function renderBuddy(state,ticket) {
    const section=node('section');section.className='enquiry';
    const buddy=state.buddy,card=buddyCard(state,receipt.expiresAt),confirmed=card && buddy?.status==='confirmed';
    section.append(node('h3',confirmed?'Your ride buddy':'Ride buddy'));
    const message=node('p');message.setAttribute('role','status');section.append(message);
    if(confirmed){
      section.append(node('h4',card.hostName),node('p',card.place),node('p',departure.format(new Date(card.departsAt))+' Melbourne time'));
      if(buddy.recognition && card.recognition?.id===buddy.recognition){
        const area=node('div');section.append(rememberControl('buddy:'+buddy.request+':photos:'+buddy.recognition,
          button('Show buddy and bike photos',()=>show(card,area,ticket,buddy))),area);
      }
      message.textContent='Your personal welcome is confirmed for this meet-up.';
    }else if(card && buddy?.status==='requested')message.textContent='You’ve asked for a ride buddy. We’ll show their name here if it’s confirmed.';
    else if(card && buddy?.status==='offered')message.textContent='Your request is waiting for organiser confirmation.';
    else if(buddy?.status==='ended')message.textContent='This introduction has ended.';
    else if(state.meetup?.status!=='joined')message.textContent='Join a meet-up to ask for a ride buddy.';
    else if(!card)message.textContent='Ride buddy introductions aren’t available here right now. Your meet-up RSVP is separate.';
    else message.textContent='Ask the host at your selected meet-up for a personal welcome. A host offer needs organiser confirmation.';
    if(card && ['requested','offered','confirmed'].includes(buddy?.status)){
      const controls=node('div'),label=confirmed?'End introduction':'Cancel buddy request';
      const cancel=button(label,()=>{
        if(!current(ticket))return;
        controls.replaceChildren(node('p','This ends your introduction. Your booking and meet-up RSVP stay in place.'),
          button(confirmed?'Confirm end introduction':'Confirm cancel request',()=>{
            if(current(ticket))return load(()=>pass.cancelBuddy(buddy.request),{updating:'Updating your ride buddy…',buddyMutation:true});
          }),button('Keep introduction',()=>{if(current(ticket)){controls.replaceChildren(cancel);cancel.focus();}}));
      });
      rememberControl('buddy:'+buddy.request+':end',cancel);
      controls.append(cancel);section.append(controls);
    }else if(card && (!buddy.status || buddy.status==='ended')){
      section.append(node('p','The host and organisers will use your meet-up name, '+state.meetup.displayName+', and party size for this introduction.'));
      const form=node('form');form.className='enquiry';
      const consent=node('input');consent.type='checkbox';consent.required=true;consent.checked=false;
      rememberField('buddy-consent',consent);
      const label=node('label');label.className='optional';label.style.minHeight='48px';label.style.display='flex';label.style.alignItems='center';label.style.gap='12px';
      label.append(consent,node('span','I am an adult asking for myself, and I agree to use my meet-up name for this introduction.'));
      const ask=node('button','Ask for a ride buddy');ask.type='submit';ask.className='btn btn-primary';ask.disabled=true;
      rememberControl('buddy:'+buddy.selection+':ask',ask);
      consent.onchange=()=>{ask.disabled=!consent.checked;};
      form.onsubmit=e=>{e.preventDefault();if(!current(ticket) || consent.checked!==true || !form.reportValidity())return;
        return load(()=>pass.requestBuddy(buddy.publication,buddy.selection,true),{updating:'Asking for a ride buddy…',buddyMutation:true});};
      form.append(label,ask);section.append(form);
    }
    section.append(node('p','Going straight to the start? See the event details above or contact the club.'),contact());
    content.append(section);
    if(card){
      const left=Math.min(Date.parse(card.departsAt),Date.parse(receipt.expiresAt))-Date.now();
      cutoffTimer=setTimeout(()=>{clear();void load();},Math.max(0,Math.min(left,2147483647)));
    }
  }
  function helperControls(state,ticket) {
    if(!state.helperJob || !publicEvent?.bookingOpen || publicStatus!=='on')return;
    const area=node('div');area.className='enquiry';content.append(area);
    let editor=0;
    function edit(){
      if(!current(ticket))return;
      const version=++editor,active=()=>version===editor && current(ticket);
      clearTimeout(refreshTimer);
      pass.discardPreparation?.();
      const pillion=node('input');pillion.type='checkbox';pillion.checked=false;
      const label=node('label');label.className='wait-consent';label.append(pillion,node('span','Bringing a pillion'));
      const guests=node('input');guests.type='number';guests.min='0';guests.max='10';guests.step='1';guests.value='0';
      const guestsLabel=node('label','Additional guests on bikes (0 to 10)');guestsLabel.append(guests);
      const feedback=node('p');feedback.setAttribute('role','status');
      const review=button('Review bike places',async()=>{
        if(!active() || review.disabled)return;
        if(!/^\d+$/.test(guests.value) || Number(guests.value)>10){feedback.textContent='Enter 0 to 10 additional guests.';return;}
        const party={riding:true,pillion:pillion.checked,guests:Number(guests.value)};
        if(publicEvent.placesLeft===null || 1+Number(party.pillion)+party.guests<=publicEvent.placesLeft){
          feedback.textContent='Places currently fit · your helper job is still booked';return;
        }
        review.disabled=true;pillion.disabled=true;guests.disabled=true;feedback.textContent='Checking your helper booking…';
        try{
          const ctx=await pass.beginWait('helper');if(!active())return;
          if(!ctx){feedback.textContent='Couldn’t verify this helper booking. Refresh your pass or contact the club.';return;}
          showWaitConsent(area,ctx,party,{current:active,back:edit,submit:()=>load(()=>pass.submitWait(party,true),{updating:'Sending your bike request…'})});
        }catch(error){if(active()){if(error.passUnavailable)expire();else feedback.textContent='Couldn’t check your helper job. Refresh your pass and try again.';}}
        finally{review.disabled=false;pillion.disabled=false;guests.disabled=false;}
      });
      area.replaceChildren(node('h3','Add bike places to your helper booking'),node('p','Your job: '+state.helperJob+'. Count yourself as one rider.'),label,guestsLabel,review,
        button('Back to your pass',()=>{if(active())return load();}),feedback);
      review.focus();
    }
    area.append(button('Ask for bike places',edit));
  }
  function waitControls(view,ticket) {
    const w=view.wait,waitingOnly=view.kind==='waitingPass',active=()=>current(ticket);
    if(w?.state==='waiting'){
      const commitment=waitingOnly?'On the waiting list · no bike places booked':'Helper job booked · waiting for bike places';
      status.textContent=[commitment,status.textContent.replace('Booking confirmed.','').trim()].filter(Boolean).join('. ');
      content.append(node('p',w.places+(w.places===1?' bike place requested':' bike places requested')+(w.job?' · '+w.job:'')),
        node('p','Check this pass for an update. We won’t send an automatic email or text.'));
      const area=node('div');content.append(area);
      const withdraw=button('Withdraw bike request',()=>{
        if(!active())return;
        let open=true;
        const confirm=button('Confirm withdrawal',()=>{
          if(!active() || !open)return;
          open=false;return load(()=>pass.withdrawWait(),{updating:'Withdrawing your bike request…'});
        });
        const keep=button('Keep waiting',()=>{
          if(!active() || !open)return;
          open=false;area.replaceChildren(withdraw);withdraw.focus();
        });
        area.replaceChildren(node('p',waitingOnly?'Take your party off the waiting list?':'Withdraw the bike request? Your helper job stays booked.'),confirm,keep);
        confirm.focus();
      });area.append(withdraw);
    }else if(w?.state==='withdrawn' || w?.state==='closed'){
      status.textContent+=(status.textContent?' ':'')+(w.state==='closed'?'Bike request closed.':'Bike request withdrawn.')+(waitingOnly?' No bike places booked.':'');
      if(waitingOnly && recovery?.restart && publicStatus==='on' && publicEvent?.bookingOpen)content.append(button('Start a new booking',async()=>{
        if(!active())return;
        clear();const check=generation;
        try{
          const latest=await pass.stateV2();if(!current(check))return;
          if(latest.kind==='waitingPass' && ['withdrawn','closed'].includes(latest.wait.state)){
            if(saveAttempted && !recovery.store.forget(receipt.rideId,2,receipt.reference)){status.textContent='Couldn’t remove the old pass. Retry after checking browser storage.';return;}
            close({forget:false});recovery.restart();panel.remove();return;
          }
          await load();
        }catch(error){if(current(check)){if(error.passUnavailable)expire();else status.textContent='Couldn’t check this pass. Refresh before starting a new booking.';}}
      }));
    }
  }
  async function load(mutation,{updating='Updating your meet-up…',buddyMutation=false,background=false}={}) {
    if(!visible() || (mutation && (mutationInFlight || refreshButton.disabled)))return;
    if(!accessLive()){expire();return;}
    pendingDraft=background?captureDraft():null;
    clear(Boolean(pendingDraft));const ticket=generation;refreshButton.disabled=true;
    watchDraftNavigation();
    status.textContent=mutation?updating:'Checking your event pass…';
    if(remembered)rememberStatus.textContent='Remembered on this browser. Checking its current access…';
    let failed='';
    if(mutation){
      try{
        const result=mutation();
        const purpose=pass.pendingWait;
        mutationInFlight=Promise.resolve(result).then(()=>{
          if(purpose)acknowledgement=purpose==='wait-withdraw'?'Withdrawal reply received.':'Waiting-list request received.';
        });
      }catch(error){mutationInFlight=Promise.reject(error);}
    }
    const pending=mutationInFlight;
    if(pending){
      try{await pending;}catch(e){failed=e.message==='A place is available. Check the booking form.'?'Places currently fit · your helper job is still booked':buddyMutation?'Couldn’t confirm that change. Check the current pass below or contact the club.':e.message;}
      finally{if(mutationInFlight===pending)mutationInFlight=null;}
    }
    try{
      if(!current(ticket))return;
      if(pass.pendingWait){
        status.textContent=[failed,'The club’s reply is unknown. Keep this page open to retry the same request.'].filter(Boolean).join(' ');
        content.append(button('Retry same request',()=>{if(current(ticket))return load(()=>pass.retryWait(),{updating:'Retrying your request…'});}));
        return;
      }
      const view=modern?await pass.stateV2():{kind:'booking',pass:await pass.state(),wait:null};
      if(ticket!==generation || !visible())return;
      if(!accessLive()){expire();return;}
      scheduleExpiry();acknowledgement='';
      if(view.kind==='waitingPass'){
        status.textContent=failed;waitControls(view,ticket);
        if(remembered)rememberStatus.textContent=rememberedMessage();
        return;
      }
      const state=view.pass;
      if(remembered)rememberStatus.textContent=rememberedMessage();
      const publicDetailsKnown=!['loading','failed','unavailable'].includes(publicStatus);
      const eventStatus=publicStatus==='on'?state.eventStatus:publicStatus;
      const authority=JSON.stringify({...state,eventStatus});
      const cards=eventStatus==='on'?state.meetups:[];
      const commitment=state.status==='removed'?'Booking removed.':'Booking confirmed.';
      const eventNote=!publicDetailsKnown?'Public event details are unavailable.':eventStatus!=='on'?'Event status: '+eventStatus+'.':'';
      status.textContent=[failed,commitment,eventNote].filter(Boolean).join(' ');
      if(state.status==='reserved'){
        if(!modern)priorNote.append(bookingNote);
        else if(state.bikePlaces>0){
          const line=node('p','Each rider and pillion needs a separate ride declaration.');
          const href=state.declarationAvailable && publicEvent?.declarationAvailable && guestEventLink(publicEvent);
          if(href && eventStatus==='on'){
            const link=node('a','Open this event in the club app');link.href=href;link.className='ride-sign-in';line.append(node('span',' '),link);
          }
          priorNote.append(line);
        }else if(state.helperJob)priorNote.append(node('p','Your helper job is booked: '+state.helperJob+'. Check in with the organiser on the day.'));
      }
      if(failed==='Places currently fit · your helper job is still booked')content.append(button('Back to your pass',()=>{if(current(ticket))return load();}));
      if(view.wait)waitControls(view,ticket);
      if(!publicDetailsKnown){
        if(publicStatus==='unavailable' && state.status==='removed' && state.meetup?.status==='unavailable'){
          const publication=state.meetup.id;
          content.append(node('p','Your previous meet-up is unavailable.'),button('Leave meet-up',()=>{
            if(current(ticket))return load(()=>pass.join(publication,false,'',0));
          }));
        }
        return;
      }
      if(!view.wait || view.wait.state!=='waiting')helperControls(state,ticket);
      if(state.status==='removed' && !state.meetup)return;
      content.append(node('h3','Meet before the ride'));
      const hasIntroduction=eventStatus==='on' && buddyCard(state,receipt.expiresAt) && ['requested','offered','confirmed'].includes(state.buddy?.status);
      function changeMeetup(action,area,changed=true) {
        if(!current(ticket))return;
        if(!hasIntroduction || !changed)return load(action);
        area.replaceChildren(node('p','Changing your meet-up or party will end this introduction. Your event booking stays in place.'),
          button('Confirm meet-up change',()=>{if(current(ticket))return load(action);}),button('Keep meet-up',()=>{if(current(ticket))area.replaceChildren();}));
      }
      if(state.meetup){
        const choice=state.meetup;
        const available=choice.status==='joined' && cards.some(card=>card.id===choice.id);
        const line=available?'Your meet-up RSVP: '+choice.displayName+' · '+choice.people+(choice.people===1?' person.':' people.'):'Your previous meet-up is unavailable.';
        const confirmation=node('div');
        content.append(node('p',line),rememberControl('rsvp:'+choice.id+':leave',button('Leave meet-up',()=>changeMeetup(()=>pass.join(choice.id,false,'',0),confirmation))),confirmation);
      }
      renderBuddy({...state,eventStatus},ticket);
      if(!cards.length)content.append(node('p','No approved guest meet-ups are available.'));
      for(const card of cards) {
        const article=node('article');article.append(node('h3',card.place),node('p','Hosted by '+card.hostName),
          node('p',departure.format(new Date(card.departsAt))+' Melbourne time'),node('p',card.contactText));
        if(card.recognition){const area=node('div');article.append(rememberControl('meetup:'+card.id+':photos:'+card.recognition.id,button('Show photos',()=>show(card,area,ticket))),area);}
        const joined=state.meetup?.status==='joined' && state.meetup.id===card.id;
        const form=node('form');form.className='enquiry';
        const nameLabel=node('label','Name to share with the host');const name=node('input');name.type='text';name.required=true;name.maxLength=80;
        const partyLabel=node('label','People meeting the host');const party=node('input');party.type='number';party.min='1';party.max=String(state.partySize);party.required=true;
        rememberField('rsvp:'+card.id+':name',name);rememberField('rsvp:'+card.id+':people',party);
        name.value=joined?state.meetup.displayName:'';party.value=joined?String(state.meetup.people):'1';
        nameLabel.append(name);partyLabel.append(party);
        const submit=node('button',joined?'Update RSVP':state.meetup?.status==='joined'?'Switch to this meet-up':'Join meet-up');submit.className='btn btn-primary';
        rememberControl('rsvp:'+card.id+':submit',submit);
        form.append(nameLabel,partyLabel,submit);
        const confirmation=node('div');
        form.onsubmit=e=>{e.preventDefault();if(!current(ticket))return;const chosen=name.value.trim(),people=Number(party.value);
          if(!chosen){name.setCustomValidity('Enter a name for the host.');name.reportValidity();return;}
          if(!form.reportValidity())return;
          return changeMeetup(()=>pass.join(card.id,true,chosen,people),confirmation,!joined || chosen!==state.meetup.displayName || people!==state.meetup.people);};
        name.oninput=()=>name.setCustomValidity('');
        article.append(form,confirmation);
        content.append(article);
      }
      restoreDraft(authority);renderedKey=authority;
      if(eventStatus==='on' && state.status==='reserved')refreshTimer=setTimeout(()=>void load(undefined,{background:true}),30000);
    }catch(e){if(ticket===generation){
      if(e.passUnavailable)expire();
      else {
        clear();pass.invalidate?.();refreshButton.disabled=false;
        status.textContent=[acknowledgement,failed,'Couldn’t refresh your pass. Try again or contact the club at rustnutssmc@outlook.com.'].filter(Boolean).join(' ');
        if(remembered)rememberStatus.textContent=uncheckedMessage;
      }
    }}
    finally{if(ticket===generation)refreshButton.disabled=false;}
  }
  void load();
  return {
    close,
    dispose(message) { close({forget:false,...(message?{message}:{})}); },
    setTitle(nextTitle) { eventHeading.textContent=nextTitle; },
    beginPublicRefresh() {
      if(closed)return;
      publicStatus='loading';
      clear();pass.invalidate?.();
      refreshButton.disabled=false;
      status.textContent='Checking current events…';
      if(remembered)rememberStatus.textContent='Remembered on this browser. Checking its current access…';
      if(pass.pendingWait)void load();
    },
    async finishPublicRefresh(nextStatus,event) {
      publicEvent=event;
      if(closed)return;
      publicStatus=nextStatus;
      await load();
    }
  };
}
