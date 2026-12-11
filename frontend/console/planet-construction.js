(function(){
  'use strict';
  const bands={space:16,air:8,land:4,water:2};
  const planetId=/^2-\d{1,9}$/;
  function readSite(result,planet){
    const s=result?.snapshot;
    if(s?.planet_observed!==true||s.planet_id!==planet)throw Error(result?.reason||'Planet reading unavailable.');
    return {snapshot:s,types:(result.catalog||[]).filter(t=>t.category==='planet'&&typeof t.name==='string'&&t.name&&Number.isSafeInteger(t.possible_ambit)&&Number.isSafeInteger(t.build_charge)&&t.build_charge>=0)};
  }
  function locallyHeld(s){
    return /^1-\d{1,9}$/.test(s.owner)&&Object.hasOwn(s.local_owners||{},s.owner);
  }
  function freeSlots(s,ambit){
    const rows=s.open_planet_slots?.[ambit],count=s.slots?.[ambit];
    return Number.isSafeInteger(count)&&count>=0&&Array.isArray(rows)&&rows.every(i=>Number.isSafeInteger(i)&&i>=0&&i<count)?rows:null;
  }
  window.ConsolePlanetConstruction=({host,planet,readOnly=false,title,services,node,button,current})=>{
    const header=node('header',null,'construction-heading'),heading=node('h3',title||'Planet construction');
    const content=node('section'),status=node('p'),picker=node('form',null,'actions');
    status.setAttribute('role','status');header.append(heading);
    host.replaceChildren(header,picker,status,content);
    let revision=0,signing=false;
    const active=turn=>current()&&turn===revision&&content.isConnected&&host.contains(content);
    const refresh=button('Refresh slots',()=>load());header.append(refresh);
    if(!planet&&!readOnly){
      const label=node('label','Planet ID'),input=node('input');
      input.required=true;input.pattern='2-[0-9]{1,9}';input.placeholder='2-123';label.append(input);
      const open=node('button','Show slots');open.type='submit';picker.append(label,open);
      picker.onsubmit=event=>{event.preventDefault();if(signing||!planetId.test(input.value.trim()))return;planet=input.value.trim();load();};
    }
    function selectSlot(site,ambit,slot,turn,panel,tiles){
      if(!active(turn)||signing)return;
      tiles.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.ambit===ambit&&Number(b.dataset.slot)===slot)));
      const location=ambit[0].toUpperCase()+ambit.slice(1)+' · Slot '+(slot+1);
      const available=site.types.filter(t=>(t.possible_ambit&bands[ambit])!==0);
      panel.replaceChildren(node('h4',location));
      if(!available.length){panel.append(node('p',site.types.length?'No planetary Struct in the catalogue can build here.':'Struct catalogue unavailable.'));return;}
      const label=node('label','Struct'),types=node('select');
      for(const t of available){const opt=node('option',t.name);opt.value=t.name;types.append(opt);}
      label.append(types);
      const cost=node('p'),review=node('section'),controls=node('div',null,'actions');
      const chosen=()=>available.find(t=>t.name===types.value);
      const reviewButton=button('Review build',()=>{
        if(!active(turn)||signing)return;
        const type=chosen(),player=site.snapshot.owner,reviewedPlanet=planet;
        const confirm=button('Build '+type.name,async()=>{
          if(!active(turn)||signing||!review.contains(confirm))return;
          signing=true;refresh.disabled=true;confirm.disabled=true;types.disabled=true;reviewButton.disabled=true;
          const live=()=>active(turn)&&planet===reviewedPlanet;
          let attempted=false;
          try{
            status.textContent='Checking the selected slot…';
            const fresh=readSite(await services.raidState(reviewedPlanet),reviewedPlanet);
            if(!live())return;
            const stillValid=fresh.types.some(t=>t.name===type.name&&t.build_charge===type.build_charge&&(t.possible_ambit&bands[ambit]));
            if(!locallyHeld(fresh.snapshot)||fresh.snapshot.owner!==player||!freeSlots(fresh.snapshot,ambit)?.includes(slot)||!stillValid){
              throw Error('The owner, slot or build catalogue changed. Refresh slots to review again.');
            }
            attempted=true;status.textContent='Submitting build…';
            const receipt=await services.submitPlanetBuild({player,type:type.name,ambit,slot});
            if(live())status.textContent=typeof receipt==='string'&&receipt.trim()?receipt:'No submission receipt was returned. Check planet activity before submitting again.';
          }catch(e){if(live())status.textContent=(attempted?'Check planet activity before submitting again. ':'')+String(e.message||e);}
          finally{signing=false;if(live()){panel.replaceChildren();refresh.disabled=false;tiles.querySelectorAll('button').forEach(b=>b.disabled=true);refresh.focus();}}
        });
        confirm.className='primary';
        const cancel=button('Change build',()=>{
          if(signing)return;
          controls.hidden=false;review.replaceChildren();types.focus();
        });
        const actions=node('div',null,'actions');actions.append(confirm,cancel);
        controls.hidden=true;
        review.replaceChildren(node('h4','Build '+type.name+'?'),node('p',reviewedPlanet+' · '+type.build_charge+' charge · Signing as '+player),actions);
        confirm.focus();
      });
      function update(){cost.textContent=chosen().build_charge+' charge';review.replaceChildren();}
      types.onchange=update;controls.append(label,cost,reviewButton);panel.append(controls,review);update();types.focus();
    }
    function paint(site,turn){
      const s=site.snapshot,canBuild=!readOnly&&locallyHeld(s);
      const actions=node('div',null,'actions'),tiles=node('div',null,'construction-bands'),panel=node('section',null,'construction-selection');
      const owner=s.local_owners?.[s.owner],identity=[planet,owner?owner+' · '+s.owner:s.owner,s.height?'Block '+s.height:null].filter(Boolean);
      actions.append(node('strong',identity.join(' · ')));
      const activity=node('a','Planet activity');activity.href='#lab/lookup/object/'+planet;actions.append(activity);
      window.ConsoleMapAction?.({host:actions,id:planet,node,button,services});
      content.replaceChildren(actions,tiles,panel);
      if(readOnly||!canBuild)content.append(node('p',readOnly?'Shared view · Read only':'Only a locally held planet owner can build here.','muted'));
      for(const ambit of Object.keys(bands)){
        const group=node('section'),band=node('h4',ambit),slots=freeSlots(s,ambit);
        group.append(band);tiles.append(group);
        if(!slots){group.append(node('span','Slots unavailable'));continue;}
        if(!s.slots[ambit]){group.append(node('span','No slots'));continue;}
        band.append(node('small',slots.length+' / '+s.slots[ambit]+' open'));
        const list=node('div',null,'construction-slots');group.append(list);
        for(let i=0;i<s.slots[ambit];i++){
          const free=slots.includes(i),unit=s.structs?.find(u=>u.category==='planet'&&u.ambit===ambit&&u.slot===i);
          const tile=free&&canBuild?button('',()=>selectSlot(site,ambit,i,turn,panel,tiles)):node('div');
          tile.className='construction-slot';tile.append(node('small','Slot '+(i+1)),node('strong',free?'Open':unit?.type_name||'Occupied'));
          if(free&&canBuild){tile.setAttribute('aria-label',ambit+' slot '+(i+1)+' · Open');tile.setAttribute('aria-pressed','false');tile.dataset.ambit=ambit;tile.dataset.slot=i;}
          if(!free&&unit){const art=window.ConsoleStructPortrait?.(node,unit);if(art)tile.prepend(art);}
          list.append(tile);
        }
      }
    }
    async function load(){
      if(signing||!planetId.test(planet||''))return;
      const turn=++revision;refresh.hidden=false;refresh.disabled=true;
      content.replaceChildren();status.textContent='Reading '+planet+'…';
      try{const site=readSite(await services.raidState(planet),planet);if(active(turn)){status.textContent='';paint(site,turn);}}
      catch(e){if(active(turn))status.textContent=String(e.message||e);}
      finally{if(active(turn))refresh.disabled=false;}
    }
    refresh.hidden=!planetId.test(planet||'');
    if(planet&&!planetId.test(planet))status.textContent='Set an exact planet ID in the Deck editor.';
    else if(planet)load();
  };
})();
