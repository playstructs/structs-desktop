(function(){
 'use strict';
 window.ConsoleFleetMove=({player,services,node,button,inspect,facts})=>inspect('Fleet movement · '+player,(body,current)=>{
  let generation=0,draft='';
  async function load(){const turn=++generation;body.replaceChildren(node('p','Reading fleet position…'));try{const data=await services.fleetPosition(player);if(!current()||turn!==generation)return;if(data.player!==player||!/^9-\d{1,9}$/.test(data.fleet_id))throw Error('No matching fleet was returned.');body.replaceChildren();facts(body,[['Player',player],['Fleet',data.fleet_id],['Current planet',data.at||'Unavailable'],...(data.is_primary?[['Home planet',data.home||'Unavailable']]:[])]);if(data.away)body.append(node('p','Away from home. The Command Ship is exposed.','energy-warning'));
   const maps=node('div',null,'actions');
   const map=(id,label)=>window.ConsoleMapAction?.({host:maps,id,label,node,button,services});
   map(data.fleet_id,'Follow fleet');
   if(/^2-\d{1,9}$/.test(data.at))map(data.at,'View current planet');
   if(data.home!==data.at&&/^2-\d{1,9}$/.test(data.home))map(data.home,data.is_primary?'View home planet':'View player’s planet');
   body.append(maps);
   const form=node('form',null,'guild-settings-form'),label=node('label','Destination planet'),input=node('input'),submit=button('Review movement',()=>{});input.required=true;input.pattern='2-[0-9]{1,9}';input.placeholder='2-123';input.value=draft;input.oninput=()=>{draft=input.value;};label.append(input);submit.type='submit';form.append(label,submit);body.append(form,button('Refresh position',load));form.onsubmit=e=>{e.preventDefault();if(form.reportValidity()){draft=input.value.trim();review(data,draft);}};if(data.is_primary&&data.away&&/^2-\d{1,9}$/.test(data.home))body.append(button('Review return home',()=>{draft=data.home;review(data,draft);}));input.focus();
  }catch(error){if(current()&&turn===generation)body.replaceChildren(node('p','Fleet unavailable. '+String(error.message||error)),button('Retry',load));}}
  function review(before,destination){const turn=++generation;const heading=node('h3','Review fleet movement');heading.tabIndex=-1;body.replaceChildren(heading);heading.focus();facts(body,[['Signing player',player],['Fleet',before.fleet_id],['From',before.at||'Unavailable'],['To',destination]]);body.append(node('p','This sends one movement command. Active Orders or agents may move this fleet again.'));const status=node('p'),back=button('Back',load),submit=button('Confirm movement',async()=>{if(!current()||turn!==generation||submit.disabled)return;submit.disabled=true;back.disabled=true;status.textContent='Submitting movement…';try{const result=await services.moveFleet({player,before,destination},()=>current()&&turn===generation);if(current()&&turn===generation){status.textContent=String(result);body.append(button('Refresh fleet position',load));}}catch(error){if(current()&&turn===generation){status.textContent='Movement not confirmed. '+String(error.message||error);body.append(button('Check fleet position',load));}}});status.setAttribute('role','status');const actions=node('div',null,'actions');actions.append(back,submit);body.append(actions,status);}
  load();
 });
})();
