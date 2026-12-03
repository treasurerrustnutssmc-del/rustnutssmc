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

export function mountPass(container, title, pass, receipt, bookingNote, recovery) {
  const panel=node('section');panel.className='charity-ride guest-pass';
  const heading=node('h2','Your event pass');heading.tabIndex=-1;
  const eventHeading=node('h3',title);
  const content=node('div');const status=node('p');status.setAttribute('role','status');
  const refreshButton=button('Refresh meet-ups',()=>load());
  let remembered=Boolean(recovery?.remembered);
  const rememberedMessage=()=> 'Remembered on this browser until '+departure.format(new Date(receipt.expiresAt))+' Melbourne time. Forget pass removes the saved key.';
  const uncheckedMessage='Remembered on this browser. Current access could not be checked.';
  const rememberControls=node('div'),rememberStatus=node('p');rememberStatus.setAttribute('role','status');
  const pageHint=node('p','Keep this page open. Reloading or leaving closes your pass unless you choose Remember on this browser. Your booking stays with the organisers.');
  const rememberButton=button('Remember on this browser',()=>{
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
    forgetControls.replaceChildren(node('p','Forgetting closes this pass and removes its saved key from this browser. You cannot reopen it using a booking reference. Your booking stays with the organisers.'),
      button('Confirm forget',()=>close()),button('Keep pass',()=>forgetControls.replaceChildren(forgetButton)));
  });
  forgetControls.append(forgetButton);
  let publicStatus='on', mutationInFlight=null;
  panel.append(heading,eventHeading,pageHint,bookingNote,status,content,rememberControls,refreshButton,forgetControls);
  container.append(panel);heading.focus();
  let generation=0, photoGeneration=0, urls=[], images=[], photoTimer, expiryTimer, refreshTimer, cutoffTimer, photoArea=null, closed=false, blurred=false;
  const fields=new Map(),focusTargets=new Map();
  let renderedKey=null,pendingDraft=null,navigationCleanup=null;
  const visible=()=>!closed && !document.hidden && !blurred;
  const current=ticket=>ticket===generation && visible() && publicStatus!=='loading' && publicStatus!=='failed' && Date.parse(receipt.expiresAt)>Date.now();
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
    generation++;clearPhotos();clearTimeout(refreshTimer);clearTimeout(cutoffTimer);content.replaceChildren();
    fields.clear();focusTargets.clear();renderedKey=null;if(!keepDraft)pendingDraft=null;
  }
  function close({forget=true,message='This pass has closed. Your booking stays with the organisers. Contact them if you need help.'}={}) {
    if(closed)return;
    closed=true;clear();clearTimeout(expiryTimer);pass.close();refreshButton.remove();forgetControls.remove();rememberControls.remove();pageHint.remove();
    status.textContent=message;
    if(forget && recovery && !recovery.store.forget(receipt.rideId)){
      status.textContent=message+' This browser couldn’t remove its saved key. Clear this site’s browser data before sharing this browser.';
      const retry=button('Retry forgetting',()=>{if(recovery.store.forget(receipt.rideId)){status.textContent=message;retry.remove();}});panel.append(retry);
    }
    document.removeEventListener('visibilitychange',visibility);
    globalThis.window?.removeEventListener('blur',blur);
    globalThis.window?.removeEventListener('focus',focus);
  }
  function suspend() {
    if(closed)return;
    clear();pass.invalidate?.();refreshButton.disabled=true;
    status.textContent='Your pass is hidden. Return to this page to check its current details.';
  }
  function visibility() {
    if (document.hidden) suspend();
    else if (Date.parse(receipt.expiresAt)<=Date.now()) expire();
    else if (!blurred) void load();
  }
  function blur(){blurred=true;suspend();}
  function focus(){blurred=false;if(!document.hidden)void load();}
  document.addEventListener('visibilitychange',visibility);
  globalThis.window?.addEventListener('blur',blur);
  globalThis.window?.addEventListener('focus',focus);
  function expire(){close({message:'This pass has expired or is no longer available. This does not cancel a booking. Contact the organisers if you need help.'});}
  function scheduleExpiry() {
    const left=Date.parse(receipt.expiresAt)-Date.now();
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
  async function load(mutation,{updating='Updating your meet-up…',buddyMutation=false,background=false}={}) {
    if(!visible() || publicStatus==='loading' || publicStatus==='failed' || (mutation && (mutationInFlight || refreshButton.disabled)))return;
    if(Date.parse(receipt.expiresAt)<=Date.now()){expire();return;}
    pendingDraft=background?captureDraft():null;
    clear(Boolean(pendingDraft));const ticket=generation;refreshButton.disabled=true;
    watchDraftNavigation();
    status.textContent=mutation?updating:'Checking your event pass…';
    if(remembered)rememberStatus.textContent='Remembered on this browser. Checking its current access…';
    let failed='';
    if(mutation) mutationInFlight=mutation();
    const pending=mutationInFlight;
    if(pending){
      try{await pending;}catch(e){failed=buddyMutation?'Couldn’t confirm that change. Check the current pass below or contact the club.':e.message;}
      finally{if(mutationInFlight===pending)mutationInFlight=null;}
    }
    try{
      if(!current(ticket))return;
      const state=await pass.state();
      if(!current(ticket))return;
      if(remembered)rememberStatus.textContent=rememberedMessage();
      const eventStatus=publicStatus==='on'?state.eventStatus:publicStatus;
      const authority=JSON.stringify({...state,eventStatus});
      const cards=eventStatus==='on'?state.meetups:[];
      status.textContent=[failed,state.status==='removed'?'Booking removed.':eventStatus!=='on'?'Event status: '+eventStatus+'.':'Booking confirmed.'].filter(Boolean).join(' ');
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
        status.textContent=[failed,'Couldn’t refresh your pass. Your earlier booking was recorded; its current status could not be checked. Refresh meet-ups to try again or contact the club at rustnutssmc@outlook.com.'].filter(Boolean).join(' ');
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
      refreshButton.disabled=true;
      status.textContent='Checking current events and meet-ups…';
      if(remembered)rememberStatus.textContent='Remembered on this browser. Checking its current access…';
    },
    async finishPublicRefresh(nextStatus) {
      if(closed)return;
      publicStatus=nextStatus;
      if(nextStatus==='failed'){
        status.textContent='Couldn’t refresh events. Use Try again below to check current meet-ups.';
        if(remembered)rememberStatus.textContent=uncheckedMessage;
        return;
      }
      await load();
    }
  };
}
