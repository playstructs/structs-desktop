(function(){
 'use strict';
 window.ConsoleGuildComms=({guild,services,node,button,inspect})=>inspect('Guild conversations',async(body,current)=>{
  body.append(node('h3',guild.name||guild.guild_id),node('p',guild.guild_id));const status=node('p','Reading Comms accounts and guild directory…');status.setAttribute('role','status');body.append(status);
  try{
   if(!/^0-\d{1,9}$/.test(guild.guild_id))throw Error('An exact guild ID is required.');
   const [state,directory]=await Promise.all([services.commsStatus(),services.commsServers()]);if(!current())return;
   if(!Array.isArray(state?.networks)||!Array.isArray(directory?.servers))throw Error('Comms accounts or guild directory unavailable.');
   const published=directory.servers.find(s=>s.guild_id===guild.guild_id&&typeof s.server==='string'&&s.server.trim());
   if(!published){status.textContent='This guild has no published Comms directory.';return;}
   const networks=state.networks.filter(n=>n.logged_in&&n.user_id);if(!networks.length){status.textContent='Connect a Comms account to browse this guild’s conversations.';const link=node('a','Open Comms');link.href='#comms';link.onclick=()=>body.closest('dialog')?.close();body.append(link);return;}
   status.textContent='';body.append(node('p','Published directory: '+published.server));const label=node('label','Comms account','direct-message-account'),choice=node('select');choice.setAttribute('aria-label','Guild conversation account');for(const network of networks){const option=node('option',(network.guild_name||network.guild_id)+' · '+network.user_id);option.value=network.guild_id;choice.append(option);}if(networks.some(n=>n.guild_id===state.selected))choice.value=state.selected;label.append(choice);body.append(label,node('p','Browse public channels using this account. Review a channel before joining it.','muted'));
   const browse=button('Browse guild channels',async()=>{if(browse.disabled||!current())return;browse.disabled=true;choice.disabled=true;status.textContent='Checking Comms account…';const network=networks.find(n=>n.guild_id===choice.value);try{const fresh=await services.commsStatus();if(!current())return;const session=fresh?.networks?.find(n=>n.guild_id===network.guild_id);if(!session?.logged_in||session.user_id!==network.user_id)throw Error('Comms account changed. Reopen guild conversations.');window.ConsoleCommsDiscovery({network,profile:fresh.selected===network.guild_id?fresh.profile:null,services,node,button,inspect,current:()=>true,initialServer:published.server,directoryName:guild.name||guild.guild_id});}catch(error){if(current()){status.textContent=String(error.message||error);browse.disabled=false;choice.disabled=false;}}});body.append(browse);
  }catch(error){if(current())status.textContent='Guild conversations unavailable. '+String(error.message||error);}
 });
})();
