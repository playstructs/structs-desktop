(function(){
 'use strict';
 window.ConsoleObjectSummary=({node,button,services,ping,current})=>{
  const host=node('section',null,'shared-object'),labels={raid_warning:'Raid warning',need_power:'Need power',cluster_call:'Cluster call',target:'Target',status:'Status',rally:'Rally'};
  host.append(node('h4',labels[ping.kind] || 'Shared objects'));if(ping.note)host.append(node('p',ping.note));
  const codes={guild:0,player:1,replicant:1,planet:2,raid:2,reactor:3,substation:4,struct:5,fleet:9,provider:10,agreement:11};
  const refs=[ping.subject,...(Array.isArray(ping.refs)?ping.refs:[])].filter(r=>r && Object.hasOwn(codes,r.kind) && new RegExp('^'+codes[r.kind]+'-[0-9]+$').test(r.id));
  const unique=[...new Map(refs.map(r=>[r.kind+':'+r.id,r])).values()].slice(0,8);
  if(!unique.length){host.append(node('p','Object references unavailable.'));return host;}
  const status=node('p');status.setAttribute('role','status');const entries=node('div');host.append(entries);const refresh=button('Read current state',load);host.append(refresh,status);let serial=0;
  function paint(summaries){entries.replaceChildren();unique.forEach(ref=>{const summary=summaries?.find(s=>s.id===ref.id),entry=node('section',null,'object-entry');entry.append(node('strong',summary?.title || ref.kind+' '+ref.id),node('small',ref.id));if(summary?.subtitle)entry.append(node('p',summary.subtitle));
    if(summaries && !summary)entry.append(node('p','Current summary unavailable.'));
    if(Array.isArray(summary?.rows)){const facts=node('dl',null,'object-facts');summary.rows.forEach(r=>{if(r?.label)facts.append(node('dt',r.label),node('dd',r.value==null?'Not recorded':String(r.value)));});entry.append(facts);}
    const actions=node('div',null,'actions'),lookup=node('a','Inspect');lookup.href='#lab/lookup/object/'+encodeURIComponent(ref.id);actions.append(lookup);if(/^(?:2|9)-/.test(ref.id)){const watch=node('a',ref.id.startsWith('2-')?'Watch planet':'Follow fleet');watch.href='#spectator/'+(ref.id.startsWith('2-')?'planet/':'fleet/')+encodeURIComponent(ref.id);actions.append(watch);}entry.append(actions);
    const activity=node('details');activity.append(node('summary','Recorded activity'));const content=node('div');activity.append(content);let requested=false;
    activity.ontoggle=async()=>{if(!activity.open || requested)return;requested=true;content.replaceChildren(node('p','Reading activity…'));
      try{const result=await services.objectActivity({kind:ref.kind,id:ref.id});if(!current() || !entries.contains(entry))return;if(!Array.isArray(result?.lines) || result.error)throw Error(result?.error || 'Activity unavailable.');content.replaceChildren(node('p','Up to 100 feed entries for '+ref.id+'.'));window.ConsoleExecutionList({node,body:content,lines:result.lines});}
      catch(e){if(current() && entries.contains(entry)){requested=false;content.replaceChildren(node('p',String(e.message || e)+' Close and reopen to retry.'));}}
    };entry.append(activity);entries.append(entry);
  });}
  async function load(){const request=++serial;refresh.disabled=true;status.textContent='Reading object summaries…';try{const result=await services.objectSummaries([...new Set(unique.map(r=>r.id))]);if(!current() || request!==serial)return;if(!Array.isArray(result?.refs))throw Error('Object summaries unavailable.');paint(result.refs);status.textContent='Read at '+new Date().toLocaleTimeString()+'. Cached readings may lag current state.';refresh.textContent='Refresh object state';}catch(e){if(current() && request===serial)status.textContent=String(e.message || e);}finally{if(current() && request===serial)refresh.disabled=false;}}
  paint(null);return host;
 };
})();
