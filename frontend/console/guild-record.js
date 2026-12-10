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
   for(const key of ['guild','power','planets'])if(data[key]?.unavailable)body.append(node('p',key[0].toUpperCase()+key.slice(1)+' unavailable: '+String(data[key].unavailable)));
   const details=node('details');details.append(node('summary','Source data'),node('pre',JSON.stringify(data,null,2)));body.append(details);
  }catch(error){if(current()&&turn===serial)body.replaceChildren(node('p','Guild record unavailable. '+String(error.message||error)),button('Retry record',load));}}
  load();
 });
})();
