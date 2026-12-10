(function(){
 'use strict';
 const labels={none:'No standing',rival:'Rival',ally:'Ally',partner:'Partner',yours:'Your guild'};
 const effects={none:'Raid and Patrol may select this guild.',rival:'Patrol prioritizes this guild. This does not start or resume Patrol.',ally:'Excluded from automatic raid targeting.',partner:'Excluded from automatic raid targeting; listed as a Partner.'};
 window.ConsoleGuildDiplomacy=({guild,services,node,button,inspect,facts})=>inspect('Diplomacy · '+(guild.name||guild.guild_id),(body,current)=>{
  let serial=0,busy=false,windowSize='14d';const heading=node('div',null,'actions'),period=node('select');period.setAttribute('aria-label','Diplomacy period');for(const [value,label] of [['7d','7 days'],['14d','14 days'],['30d','30 days']]){const option=node('option',label);option.value=value;period.append(option);}period.value=windowSize;
  const refresh=button('Refresh diplomacy',load);heading.append(period,refresh);if(window.ConsoleGuildComparison)heading.append(button('Compare guilds',()=>window.ConsoleGuildComparison({guild,services,node,button,inspect,facts})));const status=node('p'),content=node('section');status.setAttribute('role','status');body.append(node('p',guild.guild_id),heading,status,content);period.onchange=()=>{windowSize=period.value;load();};
  async function load(){if(busy)return;const token=++serial;status.textContent='Reading diplomacy…';content.replaceChildren();try{
   const data=await services.guildDiplomacy(guild.guild_id,windowSize);if(!current()||token!==serial)return;
   if(data.window!==windowSize||!Array.isArray(data.guilds))throw Error('Diplomacy response unavailable.');const standing=services.guildStanding(data,guild.guild_id),pair=data.guilds.find(g=>g.guild_id===guild.guild_id);status.textContent='';
   content.append(node('h3','Your combat standing'),node('p',labels[standing]),node('p',effects[standing]||'A guild held by your players.'));
   content.append(node('p','These preferences affect your local automation, not a treaty or guild-wide policy.','muted'));
   if(standing!=='yours'){
    const form=node('form',null,'actions'),choice=node('select');choice.setAttribute('aria-label','Guild standing');for(const key of ['none','rival','ally','partner']){const option=node('option',labels[key]);option.value=key;choice.append(option);}choice.value=standing;const submit=button('Review standing',()=>{});submit.type='submit';form.append(choice,submit);const review=node('section');content.append(form,review);
    choice.onchange=()=>review.replaceChildren();form.onsubmit=event=>{event.preventDefault();if(busy)return;const next=choice.value;review.replaceChildren();if(next===standing){review.append(node('p','Standing is unchanged.'));return;}
     facts(review,[['Guild',guild.guild_id],['Current',labels[standing]],['New',labels[next]]]);review.append(node('p',effects[next]),node('p','If Patrol is held, its hunt-list change waits until Patrol resumes.','muted'));
     const apply=button('Save standing',async()=>{if(busy||!current()||token!==serial)return;busy=true;apply.disabled=true;choice.disabled=true;submit.disabled=true;period.disabled=true;refresh.disabled=true;status.textContent='Saving standing…';try{await services.changeGuildStanding({guild:guild.guild_id,name:guild.name,before:standing,next},()=>current()&&token===serial);if(!current())return;review.replaceChildren(node('p','Saved · '+labels[next]));status.textContent='Standing saved. Refresh to read the current combat lists.';
       const undo=button('Undo standing change',async()=>{if(busy||!current()||token!==serial)return;busy=true;undo.disabled=true;period.disabled=true;refresh.disabled=true;try{await services.changeGuildStanding({guild:guild.guild_id,name:guild.name,before:next,next:standing},()=>current()&&token===serial);if(current())status.textContent='Previous standing restored.';}catch(error){if(current())status.textContent=String(error.message||error);}finally{busy=false;if(current()){period.disabled=false;refresh.disabled=false;}}});review.append(undo);
      }catch(error){if(current())status.textContent=String(error.message||error)+' Refresh before trying again.';}finally{busy=false;if(current()){period.disabled=false;refresh.disabled=false;}}});review.append(apply);
    };
   }
   content.append(node('h3','Between your guilds and '+(guild.name||guild.guild_id)));
   const totals=pair?.totals;if(!totals)content.append(node('p','No recorded totals available for this period.'));else{
    const table=node('table'),head=node('thead'),hr=node('tr'),tbody=node('tbody');for(const title of ['Measure','By your guilds','By this guild']){const th=node('th',title);th.scope='col';hr.append(th);}head.append(hr);
    const value=v=>typeof v==='number'&&Number.isFinite(v)?v.toLocaleString():'Unavailable';
    for(const [label,ours,theirs] of [['Raids',totals.raids_by?.total,totals.raids_on?.total],['Ore taken (g)',totals.ore_taken_g,totals.ore_lost_g],['Structs destroyed',totals.hulls_killed,totals.hulls_lost]]){const tr=node('tr'),th=node('th',label);th.scope='row';tr.append(th,node('td',value(ours)),node('td',value(theirs)));tbody.append(tr);}table.append(head,tbody);content.append(table);
    facts(content,[['Mining time erased by your guilds',totals.erased_blocks?.dealt_words||(Number.isFinite(totals.erased_blocks?.dealt)?value(totals.erased_blocks.dealt)+' blocks':'Unavailable')],['Mining time erased by this guild',totals.erased_blocks?.by_fire_words||(Number.isFinite(totals.erased_blocks?.by_fire)?value(totals.erased_blocks.by_fire)+' blocks':'Unavailable')]]);
   }
   if(window.ConsoleGuildHistory){const history=node('section');content.append(history);window.ConsoleGuildHistory({host:history,data,pair,node,button});}
   content.append(node('p','History uses available local records in six-hour intervals. Unrecorded intervals are not evidence of no activity. Reads may be cached for one minute.','muted'));
   if(window.ConsoleGuildTargets)content.append(button('Inspect guild targets',()=>window.ConsoleGuildTargets({guild,services,node,button,inspect})));
   if(window.ConsoleGuildComms)content.append(button('Find guild conversations',()=>window.ConsoleGuildComms({guild,services,node,button,inspect})));const links=node('nav',null,'guild-diplomacy-links');links.setAttribute('aria-label','Diplomacy workspaces');for(const [label,href] of [['Energy market','#energy/market'],['Patrol controls','#armada/orders'],['Comms','#comms']]){const a=node('a',label);a.href=href;a.onclick=()=>body.closest('dialog')?.close();links.append(a);}content.append(links);
  }catch(error){if(current()&&token===serial)status.textContent='Diplomacy unavailable. '+String(error.message||error);}}
  load();
 });
})();
