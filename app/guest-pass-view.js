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
  let generation=0, photoGeneration=0, urls=[], photoTimer, expiryTimer, photoArea=null, closed=false;
  function clearPhotos() {
    photoGeneration++;
    clearTimeout(photoTimer);
    photoArea?.replaceChildren();photoArea=null;
    urls.forEach(url=>URL.revokeObjectURL(url));urls=[];
  }
  function clear() {generation++;clearPhotos();content.replaceChildren();}
  function close({forget=true,message='This pass has closed. Your booking stays with the organisers. Contact them if you need help.'}={}) {
    if(closed)return;
    closed=true;clear();clearTimeout(expiryTimer);pass.close();refreshButton.remove();forgetControls.remove();rememberControls.remove();pageHint.remove();
    status.textContent=message;
    if(forget && recovery && !recovery.store.forget(receipt.rideId)){
      status.textContent=message+' This browser couldn’t remove its saved key. Clear this site’s browser data before sharing this browser.';
      const retry=button('Retry forgetting',()=>{if(recovery.store.forget(receipt.rideId)){status.textContent=message;retry.remove();}});panel.append(retry);
    }
    document.removeEventListener('visibilitychange',visibility);
  }
  function visibility() {
    if (document.hidden) clearPhotos();
    else if (Date.parse(receipt.expiresAt)<=Date.now()) expire();
    else if (!refreshButton.disabled) void load();
  }
  document.addEventListener('visibilitychange',visibility);
  function expire(){close({message:'This pass has expired or is no longer available. This does not cancel a booking. Contact the organisers if you need help.'});}
  function scheduleExpiry() {
    const left=Date.parse(receipt.expiresAt)-Date.now();
    if(left<=0){expire();return;}
    expiryTimer=setTimeout(scheduleExpiry,Math.min(left,2147483647));
  }
  scheduleExpiry();
  async function show(card,area) {
    clearPhotos();photoArea=area;
    const ticket=photoGeneration;
    area.textContent='Loading photos…';
    try {
      const {blobs,until}=await pass.photos(card);
      if(ticket!==photoGeneration || closed || document.hidden || until<=Date.now()){if(ticket===photoGeneration)clearPhotos();return;}
      area.replaceChildren();
      ['Guest host portrait','Host’s bike'].forEach((label,i)=>{
        const img=node('img'); const url=URL.createObjectURL(blobs[i]);urls.push(url);
        img.alt=label;img.src=url;img.onerror=()=>{if(ticket===photoGeneration){clearPhotos();area.textContent='Photos unavailable.';}};
        area.append(img);
      });
      area.append(node('p',card.recognition.description),button('Hide photos',clearPhotos));
      photoTimer=setTimeout(clearPhotos,Math.max(0,until-Date.now()));
    }catch{if(ticket===photoGeneration){clearPhotos();area.textContent='Photos unavailable. Refresh meet-ups and try again.';}}
  }
  async function load(mutation) {
    if(closed || publicStatus==='loading' || publicStatus==='failed')return;
    clear();const ticket=generation;refreshButton.disabled=true;
    status.textContent=mutation?'Updating your meet-up…':'Checking your event pass…';
    if(remembered)rememberStatus.textContent='Remembered on this browser. Checking its current access…';
    let failed='';
    if(mutation) mutationInFlight=mutation();
    const pending=mutationInFlight;
    if(pending){
      try{await pending;}catch(e){failed=e.message;}
      finally{if(mutationInFlight===pending)mutationInFlight=null;}
    }
    try{
      if(ticket!==generation)return;
      const state=await pass.state();
      if(ticket!==generation)return;
      if(remembered)rememberStatus.textContent=rememberedMessage();
      const eventStatus=publicStatus==='on'?state.eventStatus:publicStatus;
      const cards=eventStatus==='on'?state.meetups:[];
      status.textContent=[failed,state.status==='removed'?'Booking removed.':eventStatus!=='on'?'Event status: '+eventStatus+'.':'Booking confirmed.'].filter(Boolean).join(' ');
      content.append(node('h3','Meet before the ride'));
      if(state.meetup){
        const choice=state.meetup;
        const available=choice.status==='joined' && cards.some(card=>card.id===choice.id);
        const line=available?'Your meet-up RSVP: '+choice.displayName+' · '+choice.people+(choice.people===1?' person.':' people.'):'Your previous meet-up is unavailable.';
        content.append(node('p',line),button('Leave meet-up',()=>load(()=>pass.join(choice.id,false,'',0))));
      }
      if(!cards.length)content.append(node('p','No approved guest meet-ups are available.'));
      for(const card of cards) {
        const article=node('article');article.append(node('h3',card.place),node('p','Hosted by '+card.hostName),
          node('p',departure.format(new Date(card.departsAt))+' Melbourne time'),node('p',card.contactText));
        if(card.recognition){const area=node('div');article.append(button('Show photos',()=>show(card,area)),area);}
        const joined=state.meetup?.status==='joined' && state.meetup.id===card.id;
        const form=node('form');form.className='enquiry';
        const nameLabel=node('label','Name to share with the host');const name=node('input');name.type='text';name.required=true;name.maxLength=80;
        const partyLabel=node('label','People meeting the host');const party=node('input');party.type='number';party.min='1';party.max=String(state.partySize);party.required=true;
        name.value=joined?state.meetup.displayName:'';party.value=joined?String(state.meetup.people):'1';
        nameLabel.append(name);partyLabel.append(party);
        const submit=node('button',joined?'Update RSVP':state.meetup?.status==='joined'?'Switch to this meet-up':'Join meet-up');submit.className='btn btn-primary';
        form.append(nameLabel,partyLabel,submit);
        form.onsubmit=e=>{e.preventDefault();const chosen=name.value.trim(),people=Number(party.value);
          if(!chosen){name.setCustomValidity('Enter a name for the host.');name.reportValidity();return;}
          if(!form.reportValidity())return;
          void load(()=>pass.join(card.id,true,chosen,people));};
        name.oninput=()=>name.setCustomValidity('');
        article.append(form);
        content.append(article);
      }
    }catch(e){if(ticket===generation){
      if(e.passUnavailable)expire();
      else {
        status.textContent=[failed,'Couldn’t refresh your pass. Your earlier booking was recorded; its current status could not be checked. Refresh meet-ups to try again or contact the organisers.'].filter(Boolean).join(' ');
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
      clear();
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
