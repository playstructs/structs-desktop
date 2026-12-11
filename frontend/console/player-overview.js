/* Exact-player dossier with explicit management entry points for owned players. */
(function(){
 'use strict';
 window.ConsolePlayerOverview=({host,player,services,node,button,current,inspect,facts,shared=false,replicantComms=false,network})=>{
  let serial=0;
  const exact=(value,exponent=0)=>window.ConsoleTransferDisplayUnits(value,exponent)??'Unavailable';
  const sum=(a,b)=>{if(![a,b].every(v=>typeof v==='string'?/^\d+$/.test(v):Number.isSafeInteger(v)&&v>=0))return null;return (BigInt(a)+BigInt(b)).toString();};
  async function load(){const turn=++serial;host.replaceChildren(node('p','Reading player profile…'));
   try{
    if(!/^1-\d{1,9}$/.test(player))throw Error('An exact player ID is required.');
    const data=await services.playerProfile(player);if(!current()||turn!==serial)return;
    const entity=data?.entity,p=entity?.Player;
    if(data?.player_id!==player||!p||p.id!==player)throw Error('Profile did not match the requested player.');
    const header=node('header',null,'player-overview-heading'),identity=node('div');
    header.dataset.commandSubjectRoute='#lab/lookup/object/'+player;
    if(window.ConsolePortrait)header.append(window.ConsolePortrait(node,p.pfpClientRenderAttributes));
    identity.append(node('h3',p.name||player),node('p',player,'muted'));header.append(identity,button('Refresh profile',load));host.replaceChildren(header);
    const links=node('div',null,'player-overview-links');
    for(const [label,id,pattern,route] of [['Guild',p.guildId,/^0-\d+$/,'#lab/lookup/object/'],['Watch planet',p.planetId,/^2-\d+$/,'#spectator/planet/'],['Follow fleet',p.fleetId,/^9-\d+$/,'#spectator/fleet/']])if(pattern.test(id||'')){const guild=data.guild,guildLabel=label==='Guild'&&(guild?.id===id||guild?.guild_id===id)&&guild.name?((guild.tag?'['+guild.tag+'] ':'')+guild.name):label;const a=node('a',guildLabel+' · '+id);a.href=route+encodeURIComponent(id);links.append(a);}
    if(!shared&&inspect&&facts&&window.ConsolePlayerTransferAction){
      links.append(window.ConsolePlayerTransferAction({node,button,services,inspect,facts,network,player,current:()=>current()&&turn===serial}));
    }
    if(!shared&&inspect&&window.ConsoleShareReference)links.append(button('Share in Comms',()=>{if(current()&&turn===serial)window.ConsoleShareReference({id:player,name:p.name,services,node,button,inspect});}));
    if(!shared&&inspect&&window.ConsoleDirectMessage)links.append(button('Message player',()=>{if(current()&&turn===serial)window.ConsoleDirectMessage({player,name:p.name,services,node,button,inspect,network});}));
    if(replicantComms&&!shared&&!window.__BOARD_WEB__){
      const speaker=p.name&&p.name!==player?p.name+' · '+player:player;
      const notice=node('span');notice.setAttribute('role','status');
      const open=button('Open Comms as '+speaker,async()=>{
        if(open.disabled||!current()||turn!==serial)return;
        open.disabled=true;notice.textContent='';
        try{await services.openReplicantChat(player);}
        catch(error){if(current()&&turn===serial)notice.textContent='Comms unavailable. '+String(error.message||error);}
        finally{if(current()&&turn===serial)open.disabled=false;}
      });
      links.append(open,notice);
    }
    host.append(links);
    if(!shared && (p.planetId===undefined || p.planetId==='') && services.canExplore){
     window.ConsolePlayerExplore({links,player,name:p.name,services,node,button,current:()=>current()&&turn===serial});
    }
    if(!shared&&inspect&&facts&&window.ConsoleFleetMove&&services.ownedPlayer&&/^9-\d{1,9}$/.test(p.fleetId||'')){
     const ownership=node('small','Checking fleet controls…');links.append(ownership);
     services.ownedPlayer(player).then(owned=>{if(!current()||turn!==serial)return;ownership.remove();if(owned===true)links.append(button('Manage fleet',()=>{if(current()&&turn===serial)window.ConsoleFleetMove({player,services,node,button,inspect,facts});}));}).catch(()=>{if(current()&&turn===serial)ownership.textContent='Fleet controls unavailable: owned roster could not be read.';});
    }
    if(!shared&&window.ConsolePlayerStanding){const relationships=node('section');host.append(relationships);window.ConsolePlayerStanding({host:relationships,player,guild:p.guildId,services,node,button,current:()=>current()&&turn===serial});}
    const columns=node('div',null,'player-overview-columns');
    const section=(title,rows)=>{const area=node('section'),list=node('dl',null,'object-facts');area.append(node('h4',title),list);for(const [label,value] of rows)list.append(node('dt',label),node('dd',value));columns.append(area);};
    const grid=entity.gridAttributes||{},energyLoad=sum(grid.load,grid.structsLoad),capacity=sum(grid.capacity,grid.connectionCapacity);
    if(energyLoad!==null&&capacity!==null&&BigInt(energyLoad)>BigInt(capacity)){const gap=node('p','Energy shortfall · '+exact((BigInt(energyLoad)-BigInt(capacity)).toString())+' mW · recorded load exceeds capacity','roster-exception');header.after(gap);}
    section('Current resources',[
     ['Alpha',exact(entity.playerInventory?.rocks?.amount,6)],['Ore held',exact(grid.ore)],
     ['Energy load (mW)',exact(energyLoad)],['Energy capacity (mW)',exact(capacity)]
    ]);
    if(window.ConsoleRentalHistory)columns.lastElementChild.append(window.ConsoleRentalHistory({
      player,services,node,button,current:()=>current()&&turn===serial
    }));
    section('Lifetime record',[
     ['Ore mined',exact(data.ore_stats?.mined)],['Ore seized',exact(data.ore_stats?.seized)],
     ['Planets completed',exact(data.planets_completed?.count)],['Raids launched',exact(data.raids_launched?.count)]
    ]);
    section('Last 30 days',[
     ['Attacks made',exact(data.activity?.attacks_made)],['Attacks taken',exact(data.activity?.attacks_taken)]
    ]);
    host.append(columns,node('p','Read '+new Date().toLocaleTimeString()+'. Unavailable values are not zero; historical coverage depends on the guild index.','muted'));
    const source=node('details');source.append(node('summary','Player source data'),node('pre',JSON.stringify(data,null,2)));host.append(source);
    if(!shared&&window.ConsolePlayerPresence){const presence=node('details'),body=node('div');presence.append(node('summary','Comms presence'),body);let loaded=false;presence.ontoggle=()=>{if(!presence.open||loaded||!current()||turn!==serial)return;loaded=true;window.ConsolePlayerPresence({host:body,player,services,node,button,current:()=>current()&&turn===serial});};host.append(presence);}
    if(window.ConsolePlayerInventory){const inventory=node('details'),body=node('div');inventory.append(node('summary','Struct inventory'),body);let loaded=false;inventory.ontoggle=()=>{if(!inventory.open||loaded||!current()||turn!==serial)return;loaded=true;window.ConsolePlayerInventory({host:body,player,services,node,button,current:()=>current()&&turn===serial});};host.append(inventory);}
    if(window.ConsolePlayerHistory){const history=node('details'),body=node('div');history.append(node('summary','History and rankings'),body);let loaded=false;history.ontoggle=()=>{if(!history.open||loaded||!current()||turn!==serial)return;loaded=true;window.ConsolePlayerHistory({host:body,player,services,node,button,current:()=>current()&&turn===serial});};host.append(history);}
    if(window.ConsoleServiceRecord){const records=node('details'),body=node('div');records.append(node('summary','Service record and hull tally'),body);let loaded=false;records.ontoggle=()=>{if(!records.open||loaded||!current()||turn!==serial)return;loaded=true;window.ConsoleServiceRecord({host:body,player,services,node,button,current:()=>current()&&turn===serial});};host.append(records);}
   }catch(error){if(current()&&turn===serial)host.replaceChildren(node('p','Player profile unavailable. '+String(error.message||error)),button('Retry profile',load));}
  }
  load();
 };
})();
