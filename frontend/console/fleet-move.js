(function(){
 'use strict';
 const playerId=/^1-\d{1,9}$/,fleetId=/^9-\d{1,9}$/,planetId=/^2-\d{1,9}$/;

 async function readPosition(services,player){
   const data=await services.fleetPosition(player);
   if(data?.player!==player||!fleetId.test(data.fleet_id))throw Error('No matching fleet was returned.');
   return data;
 }

 function showPosition({node,button,facts,services},host,data,followHost){
   const at=planetId.test(data.at)?data.at:null,home=planetId.test(data.home)?data.home:null;
   const rows=[['Player',data.player],['Fleet',data.fleet_id],['Current planet',at||'Unavailable']];
   if(data.is_primary||home&&home!==at)rows.push([data.is_primary?'Home planet':'Player’s planet',home||'Unavailable']);
   if(Number.isSafeInteger(data.height)&&data.height>0)rows.push(['Observed block',data.height.toLocaleString()]);
   facts(host,rows);
   if(data.is_primary&&data.away)host.append(node('p','Away from home. The Command Ship is exposed.','energy-warning'));
   const maps=node('div',null,'actions');
   const map=(id,label)=>window.ConsoleMapAction?.({host:maps,id,label,node,button,services});
   window.ConsoleMapAction?.({host:followHost||maps,id:data.fleet_id,label:'Follow fleet',node,button,services});
   if(at)map(at,'View current planet');
   if(home&&home!==at)map(home,data.is_primary?'View home planet':'View player’s planet');
   host.append(maps);
 }

 window.ConsoleSavedFleet=({host,card,seat,services,node,button,inspect,facts,current})=>{
   const saved=card.params?.id,relative=saved==null||saved===''||saved==='primary';
   const title=node('h3',card.title||'Fleet position'),status=node('p'),position=node('section');
   status.setAttribute('role','status');
   const header=node('header',null,'fleet-position-heading'),icon=node('img'),follow=node('div',null,'actions');
   icon.src='../img/journal/fleet.png';icon.alt='';header.append(icon,title,follow);
   host.replaceChildren(header,status,position);
   const known=relative?seat?.owner:saved;
   if((!relative||seat)&&!playerId.test(known||'')){
     status.textContent=relative?'Shared fleet owner unavailable.':'This saved player ID is not supported.';
     return;
   }
   let revision=0;
   const valid=turn=>current()&&turn===revision&&host.contains(position);
   const refresh=button('Refresh position',load);
   host.append(refresh);
   async function load(){
     const turn=++revision;
     refresh.disabled=true;
     position.replaceChildren();follow.replaceChildren();
     status.textContent='Reading fleet position…';
     try{
       const player=known??(await services.accountContext())?.player_id;
       if(!valid(turn))return;
       if(!playerId.test(player||''))throw Error('Player unavailable.');
       const reading=await readPosition(services,player);
       if(!valid(turn))return;
       status.textContent='';
       showPosition({node,button,facts,services},position,reading,follow);
       if(!seat&&reading.locally_held!==false){
         const move=button('Open fleet controls',async()=>{
           if(!valid(turn)||move.disabled)return;
           move.disabled=true;
           try{
             if(relative&&(await services.accountContext())?.player_id!==player)throw Error('Active player changed. Refresh the fleet position.');
             if(valid(turn))window.ConsoleFleetMove({player,services,node,button,inspect,facts});
           }catch(error){if(valid(turn))status.textContent=String(error.message||error);}
           finally{if(valid(turn))move.disabled=false;}
         });
         position.append(move);
       }
     }catch(error){if(valid(turn))status.textContent='Fleet unavailable. '+String(error.message||error);}
     finally{if(valid(turn))refresh.disabled=false;}
   }
   load();
 };

 window.ConsoleFleetMove=({player,services,node,button,inspect,facts})=>inspect('Fleet movement · '+player,(body,current)=>{
  let generation=0,draft='';
  async function load(){const turn=++generation;body.replaceChildren(node('p','Reading fleet position…'));try{
   const data=await readPosition(services,player);if(!current()||turn!==generation)return;
   body.replaceChildren();showPosition({node,button,facts,services},body,data);
   if(data.locally_held===false){body.append(button('Refresh position',load));return;}
   const form=node('form',null,'guild-settings-form'),label=node('label','Destination planet'),input=node('input'),submit=button('Review movement',()=>{});input.required=true;input.pattern='2-[0-9]{1,9}';input.placeholder='2-123';input.value=draft;input.oninput=()=>{draft=input.value;};label.append(input);submit.type='submit';form.append(label,submit);body.append(form,button('Refresh position',load));form.onsubmit=e=>{e.preventDefault();if(form.reportValidity()){draft=input.value.trim();review(data,draft);}};if(data.is_primary&&data.away&&/^2-\d{1,9}$/.test(data.home))body.append(button('Review return home',()=>{draft=data.home;review(data,draft);}));input.focus();
  }catch(error){if(current()&&turn===generation)body.replaceChildren(node('p','Fleet unavailable. '+String(error.message||error)),button('Retry',load));}}
  function review(before,destination){const turn=++generation;const heading=node('h3','Review fleet movement');heading.tabIndex=-1;body.replaceChildren(heading);heading.focus();facts(body,[['Signing player',player],['Fleet',before.fleet_id],['From',before.at||'Unavailable'],['To',destination]]);body.append(node('p','This sends one movement command. Active Orders or agents may move this fleet again.'));const status=node('p'),back=button('Back',load),submit=button('Confirm movement',async()=>{if(!current()||turn!==generation||submit.disabled)return;submit.disabled=true;back.disabled=true;status.textContent='Submitting movement…';try{const result=await services.moveFleet({player,before,destination},()=>current()&&turn===generation);if(current()&&turn===generation){status.textContent=String(result);body.append(button('Refresh fleet position',load));}}catch(error){if(current()&&turn===generation){status.textContent='Movement not confirmed. '+String(error.message||error);body.append(button('Check fleet position',load));}}});status.setAttribute('role','status');const actions=node('div',null,'actions');actions.append(back,submit);body.append(actions,status);}
  load();
 });
})();
