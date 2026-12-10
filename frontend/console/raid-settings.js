(function(){
 'use strict';
 const raidGroups=[['Execution',[['enabled','Raid enabled','checkbox'],['autonomy','Execution mode','mode'],['interval_secs','Scan interval · seconds','integer'],['hunt_only','While Patrol names guilds, dispatch only hunts','checkbox']]],['Target thresholds',[['posture','Posture preset','posture'],['min_ore','Minimum stored ore','number'],['min_score','Minimum score · 0–100','number'],['rivals_first','Rank eligible Rivals first','checkbox']]],['Fleet limits',[['give_up_after_mins','Recall after · minutes','integer'],['max_concurrent_raids','Concurrent raids','integer'],['target_cooldown_mins','Target cooldown · minutes','integer']]],['Scoring weights',[['w_ore','Ore','number'],['w_opening','Open raid window','number'],['w_weakness','Target weakness','number'],['w_grudge','Grudge / guild priority','number']]]];
 const patrolGroups=[['Hunted guilds',[['hunt_guilds','Guild IDs · one per line','guilds']]],['Hunt rules',[['hunt_bots_only','Hunt only chain-identified Replicants','checkbox'],['hunt_skips_rest','Waive the hunted target’s rest period','checkbox']]]];
 window.ConsoleRaidSettings=({host,order,operator,services,node,button,current,onSaved})=>{
  const patrol=order.id==='patrol',name=patrol?'Patrol':'Raid',groups=patrol?patrolGroups:raidGroups,fields=groups.flatMap(([,rows])=>rows);
  const root=node('section',null,'order-settings'),status=node('p'),body=node('div');status.setAttribute('role','status');root.append(node('h3',name+' settings'),status,body);host.append(root);let before,draft,postures,busy=false,previous=null;
  const active=()=>current()&&root.isConnected;
  if(!patrol&&window.ConsoleProtectedLists){
   const disclosure=node('details'),summary=node('summary','Protected and priority targets'),panel=node('div');
   disclosure.append(summary,panel);root.append(disclosure);
   disclosure.ontoggle=()=>{
    if(disclosure.open&&!panel.firstChild)window.ConsoleProtectedLists({host:panel,node,button,services,current:active});
   };
  }
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  function show(value){return Array.isArray(value)?value.join(', ')||'None':typeof value==='boolean'?(value?'On':'Off'):String(value);}
  function draw(){body.replaceChildren();const form=node('form'),review=node('section'),save=button('Save '+name+' settings',()=>{});save.type='submit';
   for(const [title,rows] of groups){const group=node('fieldset');group.disabled=busy||(patrol&&!!order.hold);group.append(node('legend',title));for(const [key,label,type] of rows){const wrap=node('label',label),input=node(type==='guilds'?'textarea':['mode','posture'].includes(type)?'select':'input');input.name=key;input.setAttribute('aria-label',label);
     if(type==='checkbox'){input.type='checkbox';input.checked=draft[key];wrap.className='engine-toggle';wrap.prepend(input);if(key==='enabled'&&order.hold)input.disabled=true;}
     else{if(type==='mode'||type==='posture'){const options=type==='mode'?[['advise','Advise · no new dispatch'],['auto','Automatic · execute']]:postures.map(p=>[p.posture,p.posture[0].toUpperCase()+p.posture.slice(1)]);for(const [value,text] of options){const option=node('option',text);option.value=value;input.append(option);}input.value=draft[key];}
      else if(type==='guilds'){input.rows=4;input.value=draft[key].join('\n');wrap.className='order-wide';}
      else{input.type='number';input.min='0';input.step=type==='integer'?'1':'any';input.required=true;input.value=draft[key];if(key==='min_score')input.max='100';if(['give_up_after_mins','target_cooldown_mins'].includes(key))input.max='4294967295';}wrap.append(input);}
     input.oninput=()=>{draft[key]=type==='checkbox'?input.checked:type==='guilds'?input.value.split(/[\s,]+/).filter(Boolean):['mode','posture'].includes(type)?input.value:input.valueAsNumber;
      if(type==='posture'){const preset=postures.find(p=>p.posture===draft.posture);for(const k of ['min_ore','min_score','give_up_after_mins'])draft[k]=preset[k];draw();body.querySelector('[name=posture]')?.focus();}else preview();};group.append(wrap);}form.append(group);}
   form.append(review);body.append(form);
   if(patrol){body.append(node('p','Patrol prioritizes targets in the named guilds. Team, ally and protected-player exclusions still apply. Raid’s enabled state and execution mode govern dispatch.'));if(order.hold)body.append(node('p','Patrol is held. Resume it to restore its guild list before editing.'));}
   else body.append(node('p','Changing posture loads its native ore, score and recall defaults; you can then adjust them. Cautious uses existing raid windows. Other postures may open a window by attacking the Command Ship. Scoring weights are relative.'));
   if(previous){const restore=button('Review previous settings',()=>{draft=structuredClone(before);for(const [key] of fields)draft[key]=structuredClone(previous[key]);draw();});restore.disabled=busy;body.append(restore);}
   function preview(){review.replaceChildren();const changed=fields.filter(([key])=>!same(draft[key],before[key]));if(changed.length){review.append(node('h4','Changes'));for(const [key,label] of changed)review.append(node('p',label+': '+show(before[key])+' → '+show(draft[key])));
     if(!patrol)review.append(node('p',draft.autonomy==='auto'?'Automatic Raid can dispatch fleets, attack and submit raid proofs.':'Advise does not dispatch new raids. Existing expeditions remain supervised.'));
     else if(!draft.hunt_guilds.length)review.append(node('p','No guilds are named. Patrol has no hunt targets; Raid may still select other targets.'));
     if(!patrol&&draft.max_concurrent_raids===0)review.append(node('p','Zero concurrent raids prevents new dispatches.'));
    }save.disabled=busy||!changed.length||(patrol&&!!order.hold);review.append(save);}
   form.onsubmit=async event=>{event.preventDefault();if(!active()||busy||save.disabled||!form.reportValidity())return;busy=true;draw();status.textContent='Saving '+name+' settings…';try{const observed=await services.saveRaidSettings(order.id,operator,before,draft,active);if(!active())return;previous=before;before=observed;draft=structuredClone(observed);status.textContent=name+' settings saved.';try{await onSaved?.();}catch(error){if(active())status.textContent=name+' settings saved; refresh Order details. '+String(error.message||error);}}catch(error){if(active())status.textContent=String(error.message||error);}finally{busy=false;if(active())draw();}};preview();
  }
  async function load(){status.textContent='Reading '+name+' settings…';try{const data=await services.raidSettings();if(!active())return;before=data.config;postures=data.postures;if(fields.some(([key,,type])=>type==='checkbox'?typeof before[key]!=='boolean':type==='guilds'?!Array.isArray(before[key]):['number','integer'].includes(type)?!Number.isFinite(before[key]):typeof before[key]!=='string'))throw Error('Combat configuration incomplete.');if(!patrol&&(!['advise','auto'].includes(before.autonomy)||!postures.some(p=>p.posture===before.posture)||postures.some(p=>!['min_ore','min_score','give_up_after_mins'].every(k=>Number.isFinite(p[k])))))throw Error('Native posture options unavailable.');draft=structuredClone(before);draw();status.textContent='';}catch(error){if(active()){status.textContent=String(error.message||error);body.replaceChildren(button('Retry combat settings',load));}}}load();
 };
})();
