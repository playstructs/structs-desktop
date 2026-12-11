/* Readable work and simulation objects shared by timeline, pins and threads. */
(function(){
 'use strict';
 window.ConsoleSharedResults=({node,button,services,inspect,message,network,room,current,compact=false})=>{
  const host=node('div',null,'shared-results');
  function fact(parent,label,value){const row=node('div');row.append(node('dt',label),node('dd',value==null?'Not recorded':String(value)));parent.append(row);}
  function link(parent,label,hash){const a=node('a',label);a.href=hash;parent.append(a);}
  function raw(parent,data){const details=node('details');details.append(node('summary','Object data'),node('pre',JSON.stringify(data,null,2)));parent.append(details);}
  if(message.work){const w=message.work,section=node('section',null,'shared-result'),labels={MINE:'Mining',REFINE:'Refining',BUILD:'Building',RAID:'Raid'},kinds={offer:'Help requested',result:'Proof shared',done:'Completion reported'};section.append(node('h4',(kinds[w.kind]||'Shared work')+' · '+(labels[w.task]||w.task||'Unknown task')));const facts=node('dl');fact(facts,w.task==='RAID'?'Fleet':'Struct',w.object);fact(facts,'Cycle start',w.block_start==null?null:'Block '+w.block_start);if(w.target)fact(facts,'Target',w.target);if(w.helper)fact(facts,'Proof by',w.helper);if(w.kind==='done')fact(facts,'Transaction',w.tx);if(w.kind==='result')fact(facts,'Nonce',w.nonce);section.append(facts);const actions=node('div',null,'actions');if(/^(5|9)-\d+$/.test(w.object))link(actions,'Inspect '+w.object,'#lab/lookup/object/'+w.object);link(actions,'Open Cluster','#cluster');section.append(actions);
   if(w.kind==='done')section.append(node('p','Reported by this message. Transaction confirmation has not been checked.','muted'));
   if(w.kind==='result')section.append(node('p','A shared proof is not a confirmed completion.','muted'));
   const valid=w.kind==='offer'&&labels[w.task]&&/^(5|9)-\d+$/.test(w.object)&&Number.isSafeInteger(w.block_start)&&w.block_start>0&&Number.isSafeInteger(w.difficulty)&&w.difficulty>=0&&(w.task!=='RAID'||/^2-\d+$/.test(w.target));
   if(valid&&inspect&&message.event_id&&network?.guild_id&&room?.room_id)actions.append(button('Review help',()=>inspect('Help with '+labels[w.task].toLowerCase(),(body,visible)=>{
    body.append(node('p','Compute a proof for '+w.object+' · cycle '+w.block_start+'. This uses local hashing resources and posts the result back to '+(room.name||room.room_id)+'. The owner must submit the completion.'));const status=node('p');status.setAttribute('role','status');const start=button('Start helping',async()=>{if(start.disabled)return;start.disabled=true;
    function canStart(){
      if(!visible())return false;
      if(current())return true;
      status.textContent='The original work offer is no longer available. No work started.';return false;
    }
    if(!canStart())return;
    status.textContent='Checking the work cycle…';try{const latest=await services.workStatus(w);if(!canStart())return;if(latest?.known&&latest.live===false){status.textContent='This work cycle has ended. No work started.';return;}const result=await services.acceptWork(network.guild_id,room.room_id,message.event_id,w);if(!visible())return;if(result?.ok!==true)throw Error('Work acknowledgement unavailable.');status.textContent=result.already?'Already computing a proof for this object.':'Helping started. A result will be posted to the room when a proof is found.';}catch(error){if(visible())status.textContent=String(error.message||error)+' Check Cluster before trying again.';}},'primary');body.append(start,status);link(body,'Open Cluster','#cluster');
   })));
   if(compact)section.insertBefore(actions,facts);
   raw(section,w);host.append(section);
  }
  if(message.sim){const s=message.sim,section=node('section',null,'shared-result');section.append(node('h4',s.kind==='result'?'Simulation result':s.kind==='invite'?'Simulation invitation':'Simulation challenge'));if(s.name)section.append(node('strong',s.name));const facts=node('dl');if(s.outcome){for(const [label,key] of [['Outcome','verdict'],['Duration','time'],['Units lost','lost']])fact(facts,label,s.outcome[key]);}else section.append(node('p','Shared battle setup.'));section.append(facts,node('p','Simulation only; this does not describe a live fleet battle.','muted'));if(window.ConsoleSimulation&&inspect&&!message.pending&&message.event_id&&network?.guild_id&&room?.room_id&&typeof s.battle==='string')section.append(button('Open simulation',()=>window.ConsoleSimulation({node,button,services,inspect,message,network,room,current})));raw(section,s);host.append(section);}
  return host;
 };
})();
