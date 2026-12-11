/* Stage object references separately from message drafts; never send here. */
(function(){
 'use strict';
 const valid=id=>/^(?:0|1|2|3|4|5|6|9|10|11)-\d{1,9}$/.test(id);
 const key=(network,room)=>'structs.console.references.'+JSON.stringify([network.guild_id,network.user_id,room.room_id]);
 function entries(network,room){
   const stored=JSON.parse(sessionStorage.getItem(key(network,room))||'[]');
   if(!Array.isArray(stored))throw Error('Staged references could not be read.');
   const rows=stored.map(value=>typeof value==='string'?{id:value}:value);
   for(const row of rows){
     if(!row||!valid(row.id))throw Error('Staged references could not be read.');
     if(row.note!==undefined&&(typeof row.note!=='string'||row.note.length>280))throw Error('The staged note could not be read.');
     const ids=row.relatedIds;
     if(ids!==undefined&&(!Array.isArray(ids)||ids.length>4||!ids.every(valid)))throw Error('Related references could not be read.');
     if(row.comparison&&!window.StructsAttemptComparison?.valid(row.comparison,[row.id,...(ids||[])]))throw Error('Staged attempt comparison is unavailable.');
   }
   return rows;
 }
 function sameDraft(a,b){
   return a.id===b.id&&(a.kind||'status')===(b.kind||'status')&&(a.note||'')===(b.note||'')&&
     JSON.stringify(a.relatedIds||[])===JSON.stringify(b.relatedIds||[])&&
     JSON.stringify(a.comparison||null)===JSON.stringify(b.comparison||null);
 }
 window.ConsoleReferenceDraft={
   entries,
   read:(network,room)=>entries(network,room).map(row=>row.id),
   remove(network,room,entry,comparison){
     const rows=entries(network,room);
     if(typeof entry==='string'){
       const matches=rows.filter(row=>row.id===entry&&JSON.stringify(row.comparison||null)===JSON.stringify(comparison||null));
       if(matches.length>1)throw Error('Choose the specific staged message to remove.');
       entry=matches[0];
     }
     if(entry)sessionStorage.setItem(key(network,room),JSON.stringify(rows.filter(row=>!sameDraft(row,entry))));
   }
 };
 function powerNote(observation){
   if(!Array.isArray(observation?.members)||!['guild','armada'].includes(observation.scope))return '';
   const members=new Map();
   for(const row of observation.members){
     const id=row.id||row.player_id;
     if(!/^1-\d{1,9}$/.test(id)||members.has(id))continue;
     if(Number.isSafeInteger(row.headroom_mw)&&row.headroom_mw<0)members.set(id,-row.headroom_mw);
     else if(row.headroom_mw==null&&row.online===false)members.set(id,null);
   }
   if(!members.size)return '';
   const noun=observation.scope==='guild'?'guild member':'Armada player';
   const block=Number.isSafeInteger(observation.height)&&observation.height>0?' at block '+observation.height.toLocaleString():'';
   let largest=null;
   for(const [id,amount] of members){
     if(amount!==null&&(!largest||amount>largest.amount))largest={id,amount};
   }
   if(members.size===1){
     const who=noun[0].toUpperCase()+noun.slice(1)+' '+members.keys().next().value;
     return who+' was '+(largest?window.ConsolePower(largest.amount)+' short':'short on power')+block+'.';
   }
   const count=members.size.toLocaleString()+' '+noun+'s were short on power'+block+'.';
   return largest?count+' Player '+largest.id+' was '+window.ConsolePower(largest.amount)+' short.':count;
 }
 window.ConsoleShareReference=({id,name,kind='status',preferredGuild,relatedIds=[],note='',powerObservation,comparison,services,node,button,inspect})=>inspect(kind==='need_power'?'Request power in Comms':kind==='raid_warning'?'Share raid warning':'Share in Comms',async(body,current)=>{
  let serial=0,networks=[],rooms=[],choosing=false,limit=50;const status=node('p'),networkLabel=node('label','Comms account'),networkSelect=node('select'),searchLabel=node('label','Find a conversation'),search=node('input'),list=node('div');search.type='search';networkLabel.append(networkSelect);searchLabel.append(search);status.setAttribute('role','status');const controls=node('div',null,'record-filters');controls.append(networkLabel,searchLabel);body.append(node('p',(name?name+' · ':'')+id),node('p','Choose the conversation where you want to share this object.'),controls,status,list);
  const draftNote=(typeof note==='string'&&note.trim() || (kind==='need_power'&&powerNote(powerObservation)) || '').slice(0,280);
  if(draftNote)controls.before(node('p',draftNote));
  const ids=[...new Set(relatedIds)];
  const stationWide=kind==='need_power' && (ids.length>4 || !ids.every(valid));
  const references=stationWide?[]:ids.filter(valid).slice(0,4);
  if(stationWide)controls.before(node('p','This request links the whole station. Members can open its affected roster from the message.'));
  if(references.length)controls.before(node('p','Related objects · '+references.join(', ')));
  async function choose(room){if(choosing||!current())return;choosing=true;const token=serial,network=networks.find(n=>n.guild_id===networkSelect.value);if(!network){choosing=false;return;}list.querySelectorAll('button').forEach(b=>b.disabled=true);status.textContent='Checking Comms account…';try{
    const fresh=await services.commsStatus();if(!current()||token!==serial)return;const active=fresh?.networks?.find(n=>n.guild_id===network.guild_id);if(!active?.logged_in||active.user_id!==network.user_id)throw Error('Comms account changed. Reopen sharing.');
    const draft={id,kind};
    if(references.length)draft.relatedIds=references;
    if(draftNote)draft.note=draftNote;
    if(comparison)draft.comparison=comparison;
    const rows=entries(network,room).filter(row=>!sameDraft(row,draft));
    rows.push(draft);sessionStorage.setItem(key(network,room),JSON.stringify(rows));
    body.closest('dialog')?.close();location.hash='#comms/'+encodeURIComponent(network.guild_id)+'/'+encodeURIComponent(room.room_id);
   }catch(error){if(current()&&token===serial){status.textContent=String(error.message||error);draw();}}finally{choosing=false;}
  }
  function draw(){
    list.replaceChildren();
    const q=search.value.trim().toLowerCase();
    const matches=rooms.filter(room=>[room.name,room.canonical_alias,room.room_id].some(value=>value?.toLowerCase().includes(q)));
    const byName=(a,b)=>String(a.name||a.canonical_alias||a.room_id).localeCompare(String(b.name||b.canonical_alias||b.room_id))||
      a.room_id.localeCompare(b.room_id);
    matches.sort((a,b)=>(a.home_rank??Infinity)-(b.home_rank??Infinity)||byName(a,b));
    for(const room of matches.slice(0,limit)){
      const row=node('div',null,'member-row'),identity=node('span');
      const title=room.name||room.canonical_alias||room.room_id;
      identity.append(node('strong',title));
      if(room.canonical_alias&&room.canonical_alias!==title)identity.append(node('small',room.canonical_alias));
      if(title!==room.room_id&&(!room.canonical_alias||(q&&room.room_id.toLowerCase().includes(q))))identity.append(node('small',room.room_id));
      const prepare=button('Prepare draft',()=>choose(room));
      const destination=[...new Set([title,room.canonical_alias,room.room_id].filter(Boolean))];
      prepare.setAttribute('aria-label','Prepare draft in '+destination.join(' · '));
      row.append(identity,prepare);
      list.append(row);
    }
    if(matches.length>limit)list.append(button('Show more conversations',()=>{limit+=50;draw();}));
    if(!matches.length)list.append(node('p','No matching writable conversations.'));
  }
  async function load(){const token=++serial;rooms=[];limit=50;list.replaceChildren();status.textContent='Reading conversations…';try{const result=await services.commsRooms(networkSelect.value);if(!current()||token!==serial)return;if(!Array.isArray(result?.rooms))throw Error('Conversation list unavailable.');rooms=result.rooms.filter(r=>r.joined&&!r.encrypted&&!r.replaced_by&&!r.superseded);status.textContent='';draw();}catch(error){if(current()&&token===serial)status.textContent=String(error.message||error);}}
  search.oninput=()=>{limit=50;draw();};networkSelect.onchange=load;
  try{if(!valid(id))throw Error('An exact object ID is required.');const state=await services.commsStatus();if(!current())return;networks=state?.networks?.filter(n=>n.logged_in&&n.user_id)||[];if(!networks.length)throw Error('No connected Comms account is available.');for(const network of networks){const option=node('option',(network.guild_name||network.guild_id)+' · '+network.user_id);option.value=network.guild_id;networkSelect.append(option);}const belongs=id=>id===preferredGuild||id.startsWith(preferredGuild+'#');
    const connected=networks.map(n=>n.guild_id);
    const initial=preferredGuild&&[state.selected,...connected].find(id=>connected.includes(id)&&belongs(id))||state.selected;
    if(connected.includes(initial))networkSelect.value=initial;
    await load();}catch(error){if(current())status.textContent=String(error.message||error);}
 });
})();
