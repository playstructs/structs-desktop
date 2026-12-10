(function(){
 'use strict';
 window.ConsoleGuildRecord=({guild,services,node,button,inspect,facts})=>inspect('Guild record',(body,current)=>{
  let serial=0;
  async function load(){const turn=++serial;body.replaceChildren(node('p','Reading guild record…'));try{
   const data=await services.guildRecord(guild.guild_id);if(!current()||turn!==serial)return;if(data?.kind!=='guild'||data.id!==guild.guild_id)throw Error('Record did not match this guild.');
   body.replaceChildren(node('h3',guild.name||guild.guild_id),button('Refresh record',load));
   if(/^0-\d{1,9}$/.test(guild.guild_id)){
     const link='structs://guild/'+guild.guild_id;
     const feedback=node('span');feedback.setAttribute('role','status');
     const copy=button('Copy guild link',async()=>{
       try{await navigator.clipboard.writeText(link);feedback.textContent='Guild link copied.';}
       catch{feedback.textContent=link;}
     });
     const actions=node('div',null,'actions');
     actions.append(copy);
     if(window.ConsoleShareReference)actions.append(button('Share in Comms',()=>{
       if(current() && turn===serial)window.ConsoleShareReference({id:guild.guild_id,name:guild.name,services,node,button,inspect});
     }));
     body.append(actions,feedback);
   }
   const count=value=>(typeof value==='string'&&/^\d+$/.test(value))||(Number.isSafeInteger(value)&&value>=0)?String(value):'Unavailable';
   const board=data.board?.guild_id===guild.guild_id?data.board:null;
   facts(body,[['Guild',guild.guild_id],['Snapshot height',data.height>0?count(data.height):'Unavailable'],['Members in directory',count(board?.members)],['Members in snapshot',data.height>0?count(data.members_in_snapshot):'Unavailable'],['Completed planets',data.planets?.unavailable?'Unavailable':count(data.planets?.count)]]);
   body.append(node('p','Directory and snapshot counts may differ. Completed planets are counted for the guild’s current members.','muted'),node('h3','Recorded member power'));
   const power=data.power?.guild_id===guild.guild_id&&!data.power.unavailable?data.power:null;
   facts(body,[['Total load',window.ConsolePower(power?.total_load_p)],['Total capacity',window.ConsolePower(power?.total_capacity_p)],['Average connection capacity',window.ConsolePower(power?.avg_connection_capacity_p)]]);
   body.append(node('p','Power figures require precise readings from the guild API. Missing readings remain unavailable.','muted'));
   const stations=node('section'),stationList=node('div'),stationStatus=node('p');
   stationStatus.setAttribute('role','status');
   const readStations=button('Read station power',async()=>{
     if(readStations.disabled||!current()||turn!==serial)return;
     readStations.disabled=true;stationStatus.textContent='Reading substations…';stationList.replaceChildren();
     try{
       const result=await services.energySubstations();
       if(!current()||turn!==serial)return;
       if(!Array.isArray(result?.substations)||!/^1-\d{1,9}$/.test(result.owner||''))throw Error('Account station list unavailable.');
       const owned=result.substations.filter(s=>s?.owner===guild.guild_id&&/^4-\d{1,9}$/.test(s.id));
       stationStatus.textContent=owned.length?'Stations visible to '+result.owner:
         'No stations owned by this guild were returned for '+result.owner+'.';
       for(const station of owned){
         const row=node('section'),link=node('a',station.name?station.name+' · '+station.id:station.id);
         link.href='#lab/lookup/object/'+station.id;row.append(link);
         facts(row,[['Capacity',window.ConsolePower(station.capacity_mw)],['Share per connection',window.ConsolePower(station.share_mw)],
           ['Connections',count(station.connection_count)],['Players short on power',count(station.dark)]]);
         stationList.append(row);
       }
       readStations.textContent='Refresh station power';
     }catch(error){if(current()&&turn===serial)stationStatus.textContent='Station power unavailable. '+String(error.message||error);}
     finally{readStations.disabled=false;}
   });
   stations.append(node('h3','Guild-owned substations'),readStations,stationStatus,stationList);body.append(stations);
   for(const key of ['guild','power','planets'])if(data[key]?.unavailable)body.append(node('p',key[0].toUpperCase()+key.slice(1)+' unavailable: '+String(data[key].unavailable)));
   const details=node('details');details.append(node('summary','Source data'),node('pre',JSON.stringify(data,null,2)));body.append(details);
  }catch(error){if(current()&&turn===serial)body.replaceChildren(node('p','Guild record unavailable. '+String(error.message||error)),button('Retry record',load));}}
  load();
 });
})();
