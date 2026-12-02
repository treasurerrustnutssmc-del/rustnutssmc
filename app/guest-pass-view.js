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

export function mountPass(container, title, pass, receipt, bookingNote) {
  const panel=node('section');panel.className='charity-ride guest-pass';
  const heading=node('h2','Your event pass');heading.tabIndex=-1;
  const content=node('div');const status=node('p');status.setAttribute('role','status');
  const refreshButton=button('Refresh meet-ups',()=>load());
  const forgetControls=node('div');
  const forgetButton=button('Forget pass',()=>{
    forgetControls.replaceChildren(node('p','Forgetting closes this pass on this page. You cannot reopen it using a booking reference. Your booking stays with the organisers.'),
      button('Confirm forget',close),button('Keep pass',()=>forgetControls.replaceChildren(forgetButton)));
  });
  forgetControls.append(forgetButton);
  let publicStatus='on', mutationInFlight=null;
  panel.append(heading,node('h3',title),node('p','Keep this page open. Reloading or leaving closes your pass. Your booking stays with the organisers.'),
    bookingNote,status,content,refreshButton,forgetControls);
  container.append(panel);heading.focus();
  let generation=0, photoGeneration=0, urls=[], photoTimer, expiryTimer, photoArea=null, closed=false;
  function clearPhotos() {
    photoGeneration++;
    clearTimeout(photoTimer);
    photoArea?.replaceChildren();photoArea=null;
    urls.forEach(url=>URL.revokeObjectURL(url));urls=[];
  }
  function clear() {generation++;clearPhotos();content.replaceChildren();}
  function close() {
    if(closed)return;
    closed=true;clear();clearTimeout(expiryTimer);pass.close();refreshButton.remove();forgetControls.remove();
    status.textContent='This pass has closed. Your booking stays with the organisers. Contact them if you need help.';
    document.removeEventListener('visibilitychange',visibility);
  }
  function visibility() {
    if (document.hidden) clearPhotos();
    else if (Date.parse(receipt.expiresAt)<=Date.now()) close();
    else if (!refreshButton.disabled) void load();
  }
  document.addEventListener('visibilitychange',visibility);
  function scheduleExpiry() {
    const left=Date.parse(receipt.expiresAt)-Date.now();
    if(left<=0){close();return;}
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
    }catch(e){if(ticket===generation)status.textContent=[failed,'Couldn’t refresh your pass. Your confirmed booking was recorded. Contact the organisers if you need help.'].filter(Boolean).join(' ');}
    finally{if(ticket===generation)refreshButton.disabled=false;}
  }
  void load();
  return {
    close,
    beginPublicRefresh() {
      if(closed)return;
      publicStatus='loading';
      clear();
      refreshButton.disabled=true;
      status.textContent='Checking current events and meet-ups…';
    },
    async finishPublicRefresh(nextStatus) {
      if(closed)return;
      publicStatus=nextStatus;
      if(nextStatus==='failed'){
        status.textContent='Couldn’t refresh events. Use Try again below to check current meet-ups.';
        return;
      }
      await load();
    }
  };
}
