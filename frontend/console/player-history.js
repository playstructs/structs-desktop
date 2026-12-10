(function(){
 'use strict';
 window.ConsolePlayerHistory=({host,player,services,node,button,current})=>{
  host.classList.add('player-history');let serial=0;
  async function load(){const turn=++serial;host.replaceChildren(node('p','Reading history and rankings…'));try{
   if(!/^1-\d{1,9}$/.test(player))throw Error('An exact player ID is required.');const data=await services.playerHistory(player);if(!current()||turn!==serial)return;if(data?.kind!=='player'||data.id!==player)throw Error('History did not match the requested player.');
   host.replaceChildren(node('h4','History and rankings'),button('Refresh history',load));const facts=node('dl',null,'object-facts');host.append(facts);const add=(name,value)=>facts.append(node('dt',name),node('dd',value==null?'Unavailable':String(value)));
   add('Snapshot height',data.height||null);add('Last action block',data.standing?.known?data.standing.last_action:null);add('Blocks since last action',data.standing?.known?data.standing.ago_blocks:null);
   for(const [key,label] of [['alpha','Alpha rank'],['ore','Ore rank'],['structs_load','Structs load rank']])add(label,data.ranks?.[key]?.rank);
   host.append(node('p','Ranks use the recorded leaderboard; missing ranks do not mean last place.','muted'));
   for(const [key,label] of [['ore','Ore history'],['planets','Completed planets'],['raids','Raids launched'],['activity','Activity · last 30 days'],['ledger','Ledger history']]){
    const section=node('section'),list=node('dl',null,'object-facts'),value=data[key];section.append(node('h4',label));host.append(section);
    if(!value||typeof value!=='object'||value.unavailable){section.append(node('p','Unavailable'+(value?.unavailable?': '+value.unavailable:'')));continue;}
    const rows=Array.isArray(value)?value:[value];let shown=0;for(const [i,row] of rows.entries()){if(!row||typeof row!=='object')continue;for(const [field,v] of Object.entries(row)){if(v!==null&&typeof v==='object')continue;list.append(node('dt',(rows.length>1?'Record '+(i+1)+' · ':'')+field.replace(/_/g,' ').replace(/^./,s=>s.toUpperCase())),node('dd',v==null?'Unavailable':String(v)));shown++;}}section.append(list);if(!shown)section.append(node('p','No scalar readings returned.'));
    const raw=node('details');raw.append(node('summary','Source data'),node('pre',JSON.stringify(value,null,2)));section.append(raw);
   }
  }catch(error){if(current()&&turn===serial)host.replaceChildren(node('p','Player history unavailable. '+String(error.message||error)),button('Retry history',load));}}
  load();
 };
})();
