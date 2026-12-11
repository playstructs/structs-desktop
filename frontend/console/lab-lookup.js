(function(){
 'use strict';
 window.ConsoleLabLookup=({host,services,node,button,current,facts,inspect:openInspector})=>{
  host.replaceChildren();let serial=0,detailSerial=0;const header=node('header',null,'workspace-header'),title=node('div');title.append(node('h1','Lab'),node('p','Data lookup','muted'));header.append(title);const form=node('form',null,'actions'),input=node('input');input.type='search';input.required=true;input.placeholder='Player name, address or object ID';input.setAttribute('aria-label','Player or object lookup');const search=button('Look up',()=>{});search.type='submit';form.append(input,search);const status=node('p'),layout=node('div',null,'lookup-layout'),results=node('section'),detail=node('section');status.setAttribute('role','status');layout.append(results,detail);host.append(header,form,status,layout);
  const source=node('select'),sourceLabel=node('label','Source ');
  for(const [value,title] of [['auto','Auto'],['chain','Chain records']]){
    const option=node('option',title);option.value=value;source.append(option);
  }
  form.classList.add('lookup-form');
  sourceLabel.append(source);form.insertBefore(sourceLabel,search);
  source.onchange=()=>{
    const chain=source.value==='chain';
    input.placeholder=chain?'Up to 8 object IDs, separated by commas':'Player name, address or object IDs';
    input.setAttribute('aria-label',chain?'Chain record IDs':'Player or object lookup');
  };
  source.onchange();
  const kinds={0:'guild',1:'player',2:'planet',3:'reactor',6:'allocation',11:'agreement',4:'substation',5:'struct',9:'fleet',10:'provider'};
  function activityControl(id,token,actions,activity){let request=0;actions.append(button('Recorded activity',async()=>{const turn=++request;activity.replaceChildren(node('p','Reading activity…'));try{const data=await services.objectActivity({kind:kinds[id.split('-')[0]],id});if(!current()||token!==detailSerial||turn!==request)return;if(!Array.isArray(data?.lines)||data.error)throw Error(data?.error||'No activity response.');activity.replaceChildren(node('h3','Recorded activity'),node('p','Up to 100 feed entries.'));window.ConsoleExecutionList({node,body:activity,lines:data.lines});}catch(error){if(current()&&token===detailSerial&&turn===request)activity.replaceChildren(node('p','Activity unavailable. '+(error.message||error)));}}));}
  async function inspect(id){const token=++detailSerial;
   if(id.startsWith('1-')&&window.ConsolePlayerOverview){const overview=node('section'),actions=node('div',null,'actions'),activity=node('section');detail.replaceChildren(overview,actions,activity);window.ConsolePlayerOverview({host:overview,player:id,services,node,button,inspect:openInspector,facts,current:()=>current()&&token===detailSerial});activityControl(id,token,actions,activity);if(window.ConsolePlayerChallenge)actions.append(window.ConsolePlayerChallenge({player:id,services,node,button,current:()=>current()&&token===detailSerial}));return;}
if(['3','6','11'].includes(id.split('-')[0])){window.ConsoleEnergyRecord({host:detail,services,node,button,id,kind:kinds[id.split('-')[0]],facts,inspect:openInspector,current:()=>current()&&token===detailSerial});return;}detail.replaceChildren(node('h2',id),node('p','Reading object…'));try{const data=await services.objectSummaries([id]);if(!current()||token!==detailSerial)return;const object=data?.refs?.find(o=>o.id===id);if(!object)throw Error('No summary returned for this object.');detail.replaceChildren(node('h2',object.title||id),node('p',object.subtitle||id));const factList=node('dl',null,'object-facts');for(const row of object.rows||[])factList.append(node('dt',row.label),node('dd',row.value??'Unavailable'));detail.append(factList,node('p','Read '+new Date().toLocaleTimeString()+'. Native summary readings may be cached.','muted'));
    const actions=node('div',null,'actions'),activity=node('section');actions.append(button('Refresh object',()=>inspect(id)));activityControl(id,token,actions,activity);if(id.startsWith('5-'))window.ConsoleMapAction?.({host:actions,id,node,button,services});if(id.startsWith('1-')&&!window.ConsolePlayerOverview&&openInspector&&window.ConsoleDirectMessage)actions.append(button('Message player',()=>window.ConsoleDirectMessage({player:id,name:object.title,services,node,button,inspect:openInspector})));if(/^(?:2|9)-/.test(id)){const watch=node('a',id.startsWith('2-')?'Watch planet':'Follow fleet');watch.href='#spectator/'+(id.startsWith('2-')?'planet/':'fleet/')+encodeURIComponent(id);actions.append(watch);}if(/^(?:2|9)-/.test(id)&&openInspector&&window.ConsoleObjectConversation)actions.append(button('Discuss '+kinds[id.split('-')[0]],()=>window.ConsoleObjectConversation({id,name:object.title,services,node,button,inspect:openInspector})));if(id.startsWith('1-')&&window.ConsolePlayerChallenge)actions.append(window.ConsolePlayerChallenge({player:id,services,node,button,current:()=>current()&&token===detailSerial}));detail.append(actions);
    if(openInspector && window.ConsoleShareReference && object.id===id && !object.error){
      actions.append(button('Share in Comms',()=>{
        if(current() && token===detailSerial)window.ConsoleShareReference({id,name:object.title,services,node,button,inspect:openInspector});
      }));
    }
    if(openInspector&&facts&&/^(4|10)-/.test(id)){
     const provider=id.startsWith('10-'),component=window[provider?'ConsoleEnergyProviders':'ConsoleSubstations'];
     if(component){const message=node('p');message.setAttribute('role','status');const manage=button(provider?'Provider controls':'Substation controls',async()=>{if(!current()||token!==detailSerial||manage.disabled)return;manage.disabled=true;message.textContent='Reading account…';try{const account=await services.accountContext();if(!current()||token!==detailSerial)return;if(!/^1-\d{1,9}$/.test(account?.player_id||''))throw Error('Account unavailable.');message.textContent='';component({services,node,button,inspect:openInspector,facts,player:account.player_id,...(provider?{selectedProvider:id}:{selectedStation:id})});}catch(error){if(current()&&token===detailSerial)message.textContent='Controls unavailable. '+String(error.message||error);}finally{if(current()&&token===detailSerial)manage.disabled=false;}});actions.append(manage);detail.append(message);}
    }
    if(id.startsWith('0-')){const workspace=node('a','Open guild workspace');workspace.href='#guild/'+encodeURIComponent(id);actions.append(workspace);}
    const raw=node('details');raw.append(node('summary','Summary response'),node('pre',JSON.stringify(object,null,2)));detail.append(raw);
    if(id.startsWith('1-')){const player=node('details'),body=node('div');player.append(node('summary','Player entity and Struct IDs'),body);let loaded=false;player.ontoggle=async()=>{if(!player.open||loaded)return;loaded=true;body.replaceChildren(node('p','Reading player entity…'));try{const data=await services.playerDetail(id);if(!current()||token!==detailSerial)return;if(data?.player_id!==id)throw Error('Player response mismatch.');body.replaceChildren(node('pre',JSON.stringify(data,null,2)));}catch(error){if(current()&&token===detailSerial){loaded=false;body.replaceChildren(node('p',String(error.message||error)+' Close and reopen to retry.'));}}};detail.append(player);}
    detail.append(activity);
   }catch(error){if(current()&&token===detailSerial)detail.replaceChildren(node('h2',id),node('p','Object unavailable. '+(error.message||error)),button('Retry object',()=>inspect(id)));}}
  form.onsubmit=async event=>{event.preventDefault();const query=input.value.trim();if(!query)return;const token=++serial;++detailSerial;results.replaceChildren();detail.replaceChildren();status.textContent='Looking up…';const ids=[...new Set(query.split(/[\s,]+/).filter(Boolean))];
   if(source.value==='chain'||(ids.length&&ids.every(id=>/^\d+-\d+$/.test(id))&&(ids.length>1||query!==ids[0]))){
    if(!ids.length||ids.length>8||ids.some(id=>!/^\d+-\d+$/.test(id)||!Object.hasOwn(kinds,id.split('-')[0]))){
     status.textContent='Enter one to eight supported object IDs, separated by spaces or commas.';return;
    }
    await window.ConsoleChainLookup({host:detail,status,ids,kinds,services,node,button,onInspect:id=>{
      input.value=id;source.value='auto';source.onchange();form.requestSubmit();
    },current:()=>current()&&token===serial});
    return;
   }
   const exact=/^(\d+)-\d+$/.exec(query);if(exact){if(!Object.hasOwn(kinds,exact[1])){status.textContent='This object type is not supported by the summary lookup.';return;}status.textContent='Exact object · '+query;inspect(query);return;}
   try{const data=await services.playerSearch(query);if(!current()||token!==serial)return;if(!Array.isArray(data?.results))throw Error('Search results unavailable.');status.textContent=data.results.length+' players returned';for(const player of data.results){const row=node('div',null,'member-row'),identity=node('div');identity.append(node('strong',player.username||player.player_id),node('small',player.player_id+' · '+(player.guild_id||'Guild unknown')));row.append(identity,button('Inspect',()=>inspect(player.player_id)));results.append(row);}if(!data.results.length)results.append(node('p','No players returned. Name search may be limited by the available guild index.'));}catch(error){if(current()&&token===serial)status.textContent='Lookup failed. '+(error.message||error);}
  };
  const parts=location.hash.split('/');
  if(parts[2]==='request'){
   let requestId;
   try{requestId=decodeURIComponent(parts[4]||'');}catch{}
   const player=parts[3];
   if(parts.length!==5||!/^1-\d{1,9}$/.test(player)||!requestId){status.textContent='Invalid request trace link.';return;}
   input.value=player;
   const token=++detailSerial,trace=node('section');
   const profile=node('a','Open player record');profile.href='#lab/lookup/object/'+player;
   const activity=node('a','View player activity');activity.href='#armada/trace/'+player;
   const actions=node('div',null,'actions');actions.append(profile,activity);
   detail.append(node('h2','Request trace'),node('p','Player '+player),node('p','Request '+requestId),actions,trace);
   if(services.assignmentForRequest&&openInspector&&window.ConsoleAssignmentReport){
     const active=()=>current()&&token===detailSerial;
     services.assignmentForRequest(player,requestId).then(found=>{
       if(!active()||!found)return;
       const operator=found.operator;
       const open=button('Inspect assignment batch',()=>openInspector('Assignment batch',async(body,visible)=>{
         const message=node('p','Reading saved batch…');message.setAttribute('role','status');body.append(message);
         try{
           const batch=await services.assignmentForRequest(player,requestId,operator);
           if(!active()||!visible())return;
           if(!batch){message.textContent='The batch for this request is no longer available for the active account.';return;}
           body.replaceChildren();
           window.ConsoleAssignmentReport({host:body,node,button,services,current:()=>active()&&visible(),origin:{player,requestId}})(batch);
         }catch(error){if(active()&&visible())message.textContent='Assignment history unavailable. '+String(error.message||error);}
       }));
       actions.append(open);
     }).catch(()=>{}); // The request trace works independently of this device’s saved assignments.
   }
   window.ConsoleRequestTrace({host:trace,node,button,services,player,requestId,current:()=>current()&&token===detailSerial});return;
  }
  if(parts[0]==='#lab'&&parts[1]==='lookup'&&['object','find'].includes(parts[2])){
   try{input.value=decodeURIComponent(parts.slice(3).join('/'));if(input.value)form.requestSubmit();}catch(error){status.textContent='Invalid lookup link.';}
  }
 };
})();
