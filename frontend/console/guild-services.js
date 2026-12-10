(function(){
 'use strict';
 window.ConsoleGuildServices=({host,guild,services,node,button,inspect,facts,current})=>{
  const fields=[['guild_api','Guild API'],['reactor_api','Chain LCD'],['client_ws','Chain websocket'],['grass_nats_ws','GRASS websocket'],['matrix_url','Matrix homeserver (optional)']],key='structs.console.connections.'+guild.me?.player_id+'.'+guild.guild_id;let serial=0,busy=false;
  async function load(){const turn=++serial;host.replaceChildren(node('h2','Guild services'));const status=node('p','Reading saved connections…');status.setAttribute('role','status');host.append(status);try{const configs=await services.guildConnections();if(!current()||turn!==serial)return;if(!Array.isArray(configs))throw Error('Saved connections unavailable.');const config=configs.find(c=>c.guild_id===guild.guild_id);status.textContent='';host.append(button('Manage saved connections',()=>window.ConsoleConnectionManager({services,node,button,inspect,facts,operator:guild.me?.player_id})));
   host.append(node('h3','Published guild endpoint'));facts(host,[['Guild',guild.guild_id],['Published URL',guild.endpoint||'Not recorded']]);host.append(button('Review published endpoint',()=>publish()));host.append(node('h3','This device’s connection'),node('p','Manual changes are saved on this device and are no longer overwritten by discovery. Saving does not publish them to the guild.'));
   if(!config){host.append(node('p','No saved connection for this guild.'),button('Discover guild services',discover));return;}
   facts(host,[['Source',({chain:'Guild discovery',user:'Manual settings',seed:'Bundled default'})[config.source]||'Unknown'],['Active connection',config.is_active?'Yes':'No'],['Last discovery',config.last_refreshed?new Date(config.last_refreshed*1000).toLocaleString():'Not recorded']]);let draft={...config};try{const saved=JSON.parse(localStorage.getItem(key)||'null');if(saved?.guild===guild.guild_id){for(const [k] of fields)if(Object.hasOwn(saved.fields,k))draft[k]=saved.fields[k];}}catch{}
   const form=node('form',null,'rental-form redemption-form'),inputs=node('fieldset'),review=node('section'),save=button('Save local connection',()=>{});save.type='submit';for(const [k,label] of fields){const wrap=node('label',label),input=node('input');input.value=draft[k]||'';input.setAttribute('aria-label',label);input.type='url';input.required=k!=='matrix_url';input.oninput=()=>{draft[k]=input.value.trim()||null;try{localStorage.setItem(key,JSON.stringify({guild:guild.guild_id,fields:Object.fromEntries(fields.map(([f])=>[f,draft[f]]))}));}catch{status.textContent='Draft could not be saved on this device.';}preview();};wrap.append(input);inputs.append(wrap);}inputs.append(save);form.append(inputs,review);host.append(form);
   function preview(){review.replaceChildren();const changes=fields.filter(([k])=>(draft[k]||null)!==(config[k]||null));if(changes.length)review.append(node('h4','Local changes'));for(const [k,label] of changes)review.append(node('p',label+': '+(config[k]||'None')+' → '+(draft[k]||'None')));save.disabled=busy||!changes.length;}
   form.onsubmit=async event=>{event.preventDefault();if(busy||save.disabled||!form.reportValidity())return;busy=true;inputs.disabled=true;status.textContent='Saving local connection…';try{await services.saveGuildConnection(config,draft,()=>current()&&turn===serial);localStorage.removeItem(key);if(current()&&turn===serial){busy=false;await load();host.prepend(node('p','Local connection saved. Use it to reload the game connection.'));}}catch(error){if(current()&&turn===serial)status.textContent=String(error.message||error);}finally{busy=false;if(current()&&turn===serial)inputs.disabled=false;}};preview();
   const actions=node('div',null,'actions'),use=button('Use saved connection',()=>{if(!current()||busy)return;inspect('Use guild connection',(body,visible)=>{body.append(node('p','Reload the game using the saved connection for '+guild.guild_id+'? Unsaved fields on the Services page are not applied.'));const note=node('p');const apply=button('Reload game connection',async()=>{apply.disabled=true;try{if(!visible())return;await services.useGuildConnection(guild.guild_id);if(visible())note.textContent='Connection switch requested. Check the game window.';}catch(error){if(visible())note.textContent=String(error.message||error);}});body.append(apply,note);});});if(window.__BOARD_WEB__){use.disabled=true;use.textContent='Use connection · desktop only';}actions.append(use,button('Reload saved connection',load),button('Refresh discovery',discover));host.append(actions);const diagnostics=node('a','Open network diagnostics');diagnostics.href='#lab/network';host.append(diagnostics);
  }catch(error){if(current()&&turn===serial)status.textContent=String(error.message||error);}}
  async function discover(){if(busy)return;busy=true;try{await services.discoverGuildConnections();if(current())await load();}catch(error){if(current())host.append(node('p','Discovery failed. '+String(error.message||error)));}finally{busy=false;}}
  function publish(){window.ConsoleGuildEndpoint({guild,services,node,button,inspect,facts});}load();
 };
 window.ConsoleGuildEndpoint=({guild,services,node,button,inspect,facts})=>inspect('Published guild endpoint',(body,current)=>{
  const key='structs.console.endpoint.'+guild.me?.player_id+'.'+guild.guild_id,status=node('p'),form=node('form',null,'rental-form'),label=node('label','Hosted guild.json URL'),input=node('input'),review=node('section');status.setAttribute('role','status');input.type='url';input.required=true;input.setAttribute('aria-label','Hosted guild.json URL');input.value=guild.endpoint||'';try{input.value=localStorage.getItem(key)||input.value;}catch{}label.append(input);
  function showPending(marker){
   let record=null,latestGuild=guild;
   try{record=JSON.parse(marker);}catch{}
   const destination=record?.guild===guild.guild_id&&typeof record.endpoint==='string'?record.endpoint:null;
   const reading=node('p');reading.setAttribute('role','status');
   const activity=node('a','Review transaction attempts');
   activity.href='#lab/operations/player/'+guild.me.player_id;activity.onclick=()=>body.closest('dialog')?.close();
   const check=button('Read published endpoint',async()=>{
    if(check.disabled||!current())return;
    check.disabled=true;reading.textContent='Reading guild endpoint…';
    try{
     const observed=await services.guildOverview(guild.guild_id);
     if(!current()||!body.contains(reading))return;
     if(observed?.guild_id!==guild.guild_id||observed.me?.player_id!==guild.me.player_id||typeof observed.endpoint!=='string')
       throw Error('Guild endpoint could not be verified for this account.');
     latestGuild={...guild,endpoint:observed.endpoint};
     reading.textContent=destination&&observed.endpoint===destination?'The guild currently publishes the proposed endpoint.':
       'Currently published: '+(observed.endpoint||'No endpoint')+'.';
    }catch(error){if(current())reading.textContent='Endpoint reading unavailable. '+String(error.message||error);}
    finally{if(current())check.disabled=false;}
   });
   const back=button('I checked the published endpoint and activity',()=>{
    if(!current())return;
    if(localStorage.getItem(key+'.pending')===marker)localStorage.removeItem(key+'.pending');
    window.ConsoleGuildEndpoint({guild:latestGuild,services,node,button,inspect,facts});
   });
   body.replaceChildren(node('h3','Check endpoint publication'));
   if(destination)facts(body,[['Proposed endpoint',destination],['Submitted at',record.at]]);
   body.append(check,reading,activity,back);
  }
  try{const pending=localStorage.getItem(key+'.pending');if(pending){showPending(pending);return;}}catch{}
  const next=button('Check and review publication',()=>{});next.type='submit';form.append(label,next);body.append(node('p','This changes the endpoint published for the guild on-chain. It does not upload guild.json or replace your local connection edits.'),form,status,review);let serial=0,busy=false;
  input.oninput=()=>{serial++;review.replaceChildren();status.textContent='';try{localStorage.setItem(key,input.value);}catch{status.textContent='Draft could not be saved.';}};
  form.onsubmit=async event=>{event.preventDefault();if(busy||!form.reportValidity())return;const endpoint=input.value.trim(),turn=++serial;busy=true;next.disabled=true;review.replaceChildren();status.textContent='Checking hosted endpoint…';try{const checked=await services.checkGuildEndpoint(guild.guild_id,endpoint);if(!current()||turn!==serial)return;review.append(node('details'));const detail=review.lastChild;detail.append(node('summary','Endpoint check result'),node('pre',JSON.stringify(checked,null,2)));if(checked?.ok!==true)throw Error(checked?.why||'Hosted endpoint check failed.');const preview=await services.guildPreview(guild.guild_id,'endpoint',{endpoint});if(!current()||turn!==serial)return;if(preview.guild_id!==guild.guild_id||preview.action!=='endpoint')throw Error('Publication preview did not match this guild.');status.textContent='';facts(review,[['Guild',guild.guild_id],['Current endpoint',guild.endpoint||'Not recorded'],['Proposed endpoint',endpoint]]);for(const text of [...preview.problems||[],...preview.warnings||[]])review.append(node('p',text));const apply=button('Publish endpoint',async()=>{if(busy||!current()||turn!==serial)return;busy=true;apply.disabled=true;input.disabled=true;next.disabled=true;status.textContent='Submitting endpoint change…';
      const pendingKey=key+'.pending',marker=JSON.stringify({guild:guild.guild_id,endpoint,at:new Date().toISOString()});
      let marked=false;
      try{
       if(localStorage.getItem(pendingKey))throw Error('Another publication needs checking.');
       localStorage.setItem(pendingKey,marker);marked=true;
       const result=await services.guildApply({guildId:guild.guild_id,operator:guild.me?.player_id,action:'endpoint',args:{endpoint},preview},current);
       if(localStorage.getItem(pendingKey)===marker)localStorage.removeItem(pendingKey);
       if(localStorage.getItem(key)===endpoint)localStorage.removeItem(key);
       if(current())status.textContent='Endpoint change submitted. '+(result.tx&&result.tx!=='(pending)'?'Transaction '+result.tx+'. ':'')+'Refresh Guild to read the published endpoint.';
      }catch(error){
       if(marked&&error.beforeSubmission){
        if(localStorage.getItem(pendingKey)===marker)localStorage.removeItem(pendingKey);
        if(current()){
         busy=false;input.disabled=false;next.disabled=false;review.replaceChildren();
         status.textContent='Not submitted. '+String(error.message||error);next.focus();
        }
       }else if(current()){
        if(marked){showPending(marker);body.prepend(node('p','Publication unconfirmed. '+String(error.message||error)));}
        else status.textContent=String(error.message||error);
       }
      }},'primary');apply.disabled=preview.ok!==true;review.append(apply);
  }catch(error){if(current()&&turn===serial)status.textContent=String(error.message||error);}finally{busy=false;if(current())next.disabled=false;}};
 });
})();
