/* Local combat relationships are context, not a new targeting authority. */
(function(){
 'use strict';
 window.ConsolePlayerStanding=({host,player,guild,services,node,button,current})=>{
  host.classList.add('player-relationships');let serial=0;
  const count=v=>window.ConsoleTransferDisplayUnits(v,0)??'Unavailable';
  async function load(){const turn=++serial;host.replaceChildren(node('h4','Relationships'),node('p','Reading combat lists…'));
   try{if(!/^1-\d{1,9}$/.test(player))throw Error('An exact player ID is required.');const result=await services.combatRelationships();if(!current()||turn!==serial)return;const lists=result?.lists;
    if(!lists||!['protected_players','grudges','allies','priority_guilds'].every(k=>Array.isArray(lists[k])))throw Error('Combat lists were not returned.');
    const heading=node('div',null,'relationship-heading');heading.append(node('h4','Relationships'),button('Refresh relationships',load));host.replaceChildren(heading);const rows=node('dl',null,'object-facts');host.append(rows);const add=(label,text)=>rows.append(node('dt',label),node('dd',text));
    const protectedPlayer=lists.protected_players.includes(player),grudge=lists.grudges.find(g=>g.player_id===player),allied=!!guild&&lists.allies.includes(guild),partner=!!guild&&lists.partners?.includes(guild),priority=lists.priority_guilds.find(g=>(typeof g==='string'?g:g.guild_id)===guild);
    if(protectedPlayer)add('Player','Protected · excluded from automatic raid targeting');
    if(allied)add('Guild',(partner?'Partner':'Ally')+' · '+guild+' · excluded from automatic raid targeting');
    if(priority)add('Guild priority',guild+(typeof priority==='object'&&Number.isFinite(priority.weight)?' · weight '+priority.weight:''));
    if(grudge){const state=grudge.expired===true?'Expired rivalry':grudge.muted===true?'Muted rivalry':grudge.expired===false&&grudge.muted===false?'Rival':'Rival status unavailable';add('Rivalry',state);add('Recorded losses',count(grudge.attacks)+' attacks · '+count(grudge.structs_lost)+' Structs lost · '+count(grudge.ore_lost)+' g ore lost');if(grudge.note)add('Note',String(grudge.note));}
    if(!protectedPlayer&&!allied&&!priority&&!grudge)host.append(node('p',guild?'No player or guild relationship recorded in these combat lists.':'No player relationship recorded. Guild relationship unavailable without a guild ID.'));
    host.append(node('p','Your combat lists · Read '+new Date().toLocaleTimeString()+'.','muted'));
   }catch(error){if(current()&&turn===serial)host.replaceChildren(node('h4','Relationships'),node('p','Relationships unavailable. '+String(error.message||error)),button('Retry relationships',load));}
  }
  load();
 };
})();
