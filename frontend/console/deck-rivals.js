(function(){
 'use strict';
 window.ConsoleDeckRivals=({host,card,node,button,services,current,inspect})=>{
  const panel=node('section',null,'deck-rivals'),title=node('h3',card.title||'Rivals');
  const tools=node('div',null,'actions'),find=node('input'),scope=node('select'),list=node('ul'),details=node('section'),status=node('p');
  const refresh=button('Refresh rivals',load);
  find.type='search';find.placeholder='Player, guild or name';find.setAttribute('aria-label','Find a rival');
  scope.setAttribute('aria-label','Rival status');
  for(const [value,label] of [['all','All rivals'],['active','Active'],['muted','Muted'],['expired','Expired']]){
   const option=node('option',label);option.value=value;scope.append(option);
  }
  status.setAttribute('role','status');list.setAttribute('aria-label','Recorded rivals');
  const roster=node('div',null,'rival-roster');roster.append(list,details);
  tools.append(find,scope,refresh);panel.append(title,tools,status,roster);host.append(panel);
  let rows=[],selected=null,busy=false,polling=false,revision=0;
  const visible=()=>current()&&panel.isConnected;
  const idle=()=>visible()&&!document.hidden&&!busy&&!panel.contains(document.activeElement)&&!details.querySelector('.rival-review button');
  const timer=setInterval(async()=>{
   if(polling||!idle())return;
   polling=true;
   const turn=++revision;
   try{
    const next=window.ConsoleRivalRows(await services.combatRelationships());
    if(turn!==revision||!idle())return;
    if(JSON.stringify(next)!==JSON.stringify(rows)){rows=next;draw();}
    status.textContent='';
   }catch(error){if(turn===revision&&idle())status.textContent='Refresh unavailable. '+String(error.message||error);}
   finally{polling=false;}
  },30000);
  host.consoleCleanup=()=>{clearInterval(timer);revision++;};
  const state=r=>r.expired?(r.muted?'Expired · Muted':'Expired'):r.muted?'Muted':'Active';
  const number=v=>Number.isFinite(v)&&v>=0?v.toLocaleString(undefined,{maximumFractionDigits:2}):'Unavailable';
  function draw(){
   const query=find.value.trim().toLowerCase();
   const shown=rows.filter(r=>(scope.value==='all'||(scope.value==='active'?!r.expired&&!r.muted:r[scope.value]===true))&&
    [r.player_id,r.label,r.guild_id].some(value=>typeof value==='string'&&value.toLowerCase().includes(query)));
   if(!shown.some(r=>r.player_id===selected))selected=shown[0]?.player_id||null;
   list.replaceChildren();details.replaceChildren();
   if(!shown.length){details.append(node('p',rows.length?'No rivals match these filters.':'No rivals recorded.'));return;}
   for(const row of shown){
    const li=node('li'),pick=button(row.label||row.player_id,()=>{selected=row.player_id;draw();list.querySelector('[aria-pressed="true"]')?.focus();});
    pick.setAttribute('aria-pressed',String(selected===row.player_id));
    li.append(pick,node('small',[row.label?row.player_id:'',state(row)].filter(Boolean).join(' · ')));list.append(li);
   }
   const rival=shown.find(r=>r.player_id===selected);
   const heading=node('h4'),who=node('a',rival.label?rival.label+' · '+selected:selected);who.href='#lab/lookup/object/'+selected;heading.append(who);details.append(heading);
   const facts=node('dl',null,'object-facts');
   for(const [term,value] of [['Status',state(rival)],['Attacks on us',number(rival.attacks)],['Structs lost',number(rival.structs_lost)],['Damage taken',number(rival.damage_taken)],['Ore lost',window.StructsUnits?.fmtOre(rival.ore_lost)||number(rival.ore_lost)],['Heat',number(rival.heat)],['Weight',number(rival.weight)],['Source',({auto:'Recorded attack',manual:'Added by player'})[rival.source]]]){
    facts.append(node('dt',term),node('dd',value??'Unavailable'));
   }
   const last=new Date(rival.last_seen_ms);
   if(Number.isFinite(rival.last_seen_ms)&&rival.last_seen_ms>0&&Number.isFinite(last.getTime())){
    facts.append(node('dt','Last seen'),node('dd',last.toLocaleString()));
   }
   if(/^0-\d{1,9}$/.test(rival.guild_id)){
    const guild=node('a',rival.guild_id),value=node('dd');guild.href='#guild/'+rival.guild_id+'/diplomacy';value.append(guild);facts.append(node('dt','Guild'),value);
   }
   details.append(facts);if(rival.note)details.append(node('p',rival.note));
   const actions=node('div',null,'actions'),review=node('div',null,'rival-review');
   const label=rival.muted?'Unmute':'Mute';
   const mute=button(label,()=>confirm(rival.muted?'unmute':'mute',label));
   const forget=button('Forget rival',()=>confirm('remove','Forget rival'));
   function confirm(action,verb){
    if(busy)return;
    const apply=button(verb+' '+rival.player_id,async()=>{
     if(!visible()||busy||!apply.isConnected)return;
     ++revision;lock(true);apply.disabled=true;status.textContent='Updating rival…';
     try{
      const saved=await services.changeRival(rival,action,()=>visible()&&apply.isConnected);
      if(!visible())return;
      rows=saved;status.textContent=action==='remove'?'Rival forgotten.':action==='mute'?'Rival muted.':'Rival unmuted.';
      draw();list.querySelector('[aria-pressed="true"]')?.focus();
     }catch(error){if(visible()){review.replaceChildren();status.textContent=String(error.message||error);}}
     finally{if(visible())lock(false);}
    });
    const cancel=button('Cancel',()=>{review.replaceChildren();(action==='remove'?forget:mute).focus();});
    review.replaceChildren(node('p',action==='remove'?'Remove this player’s local rivalry record?':action==='mute'?'Keep the record and stop treating this player as an active rival?':'Allow this rivalry to count again while it is active?'),apply,cancel);cancel.focus();
   }
   actions.append(mute,forget);
   if(inspect&&window.ConsoleShareReference){
    actions.append(button('Share in Comms',()=>window.ConsoleShareReference({id:rival.player_id,name:rival.label||rival.player_id,services,node,button,inspect})));
   }
   details.append(actions,review);
  }
  function lock(on){busy=on;for(const control of panel.querySelectorAll('input,select,button'))control.disabled=on;}
  async function load(){
   if(busy)return;++revision;lock(true);status.textContent='Reading rivals…';
   try{
    const result=await services.combatRelationships();if(!visible())return;
    rows=window.ConsoleRivalRows(result);draw();status.textContent='';
   }catch(error){if(visible()){rows=[];list.replaceChildren();details.replaceChildren();status.textContent='Rivals unavailable. '+String(error.message||error);}}
   finally{if(visible())lock(false);}
  }
  find.oninput=draw;scope.onchange=draw;load();
 };
})();
