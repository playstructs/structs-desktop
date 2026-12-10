(function(){
 'use strict';
 window.ConsoleSubstations=({services,node,button,inspect,facts,player,selectedStation,onRecorded,nameOfPlayer})=>inspect('Manage substations',(body,current)=>{
  let generation=0,selected=selectedStation;const drafts=new Map();
  const power=v=>window.ConsolePower(v),cap=v=>{
    if(String(v)==='0')return 'Unlimited';
    if(typeof v==='string'&&/^\d+$/.test(v)&&BigInt(v)>BigInt(Number.MAX_SAFE_INTEGER))return BigInt(v).toLocaleString()+' mW';
    return power(v);
  };
  async function load(){const turn=++generation;body.replaceChildren(node('p','Reading substations…'));try{const data=await services.energySubstations();if(!current()||turn!==generation)return;if(!player||data.owner!==player||!Array.isArray(data.substations))throw Error('Substation account could not be verified.');const toolbar=node('div',null,'actions');toolbar.append(button('Refresh substations',load));body.replaceChildren(toolbar);if(selected&&!data.substations.some(s=>s.id===selected))throw Error('Requested substation '+selected+' was not returned.');if(!data.substations.length){body.append(node('p','No substations returned.'));return;}
   const select=node('select');select.setAttribute('aria-label','Substation');for(const station of data.substations){const option=node('option',(station.name||station.id)+(station.guild_owned?' · Guild':''));option.value=station.id;select.append(option);}if(selected)select.value=selected;toolbar.append(select);const content=node('section');body.append(content);
   function draw(){const station=data.substations.find(s=>s.id===select.value);selected=station.id;const token=++generation;content.replaceChildren();facts(content,[['Substation',station.id],['Owner',station.owner],['Connections',station.connection_count],['Usable power',power(station.usable_mw)],['Share per player',power(station.share_mw)],['Current cap',cap(station.connection_max_exact_mw??station.connection_max_mw)],['Players without enough power',station.dark??'Unavailable']]);if(station.closing)content.append(node('p','This substation is closing.','energy-warning'));
    if(window.ConsoleShareReference){
      content.append(button('Share in Comms',()=>{
        if(current() && token===generation)window.ConsoleShareReference({id:station.id,name:station.name||'Substation',services,node,button,inspect});
      }));
    }
    if(station.can_update===false||station.closing){
      content.append(node('p',station.closing?'Cap changes are closed.':'You have read-only access to this cap.'),stationLink(station.id));
      return;
    }
    const form=node('form',null,'guild-settings-form'),label=node('label','Per-player cap'),input=node('input');
    const submit=button('Review cap change',()=>{}),status=node('p');status.setAttribute('role','status');
    input.required=true;input.maxLength=80;input.placeholder='e.g. 7.5 kW';
    input.value=drafts.get(station.id)??station.connection_max_exact_mw??(typeof station.connection_max_mw==='string'||Number.isSafeInteger(station.connection_max_mw)?String(station.connection_max_mw):'');
    input.oninput=()=>drafts.set(station.id,input.value);label.append(input);submit.type='submit';
    form.append(label,node('p','Enter mW, W, kW or MW. A bare number is mW. Enter 0 for unlimited.','muted'),submit);content.append(form,status);
    form.onsubmit=async e=>{
      e.preventDefault();if(!current()||token!==generation||submit.disabled||!form.reportValidity())return;
      const draft=input.value.trim(),mw=window.StructsUnits.parseMilliwatts(draft);drafts.set(station.id,draft);
      if(mw===null||mw>18446744073709551615n){status.textContent='Enter a whole number of milliwatts within the station cap range.';return;}
      const plan={player,station:station.id,value:String(mw)};
      submit.disabled=true;
      try{
        const preview=await services.previewSubstation(plan);
        if(!current()||token!==generation)return;
        if(input.value.trim()!==draft){submit.disabled=false;status.textContent='The cap was edited. Review the new value.';return;}
        if(preview.substation_id!==plan.station||preview.action!=='connection_max'||preview.signed_as?.player_id!==player||
          preview.payload?.substationId!==plan.station||preview.payload?.connectionCapacityMaximum!==plan.value)throw Error('Preview does not match this cap change.');
        review(plan,preview);
      }catch(error){if(current()&&token===generation){status.textContent=String(error.message||error);submit.disabled=false;}}
    };
   }select.onchange=draw;draw();
  }catch(error){
    if(current()&&turn===generation){
      body.replaceChildren(node('p','Substations unavailable. '+String(error.message||error)),button('Retry substations',load));
      if(/^4-\d{1,9}$/.test(selected))body.append(stationLink(selected));
    }
  }}
  function link(text,hash){
    const a=node('a',text);a.href=hash;a.onclick=()=>body.closest('dialog')?.close();return a;
  }
  function stationLink(id){return link('Station power · '+id,'#energy/station/'+id);}
  function players(title,ids){
    const group=node('details',null,'station-impact-group'),summary=node('summary',title+' · '+ids.length),list=node('ul');
    const more=button('Show more players',append);let offset=0;
    function append(){
      const chunk=ids.slice(offset,offset+25);
      for(const id of chunk){
        const item=node('li');
        const name=nameOfPlayer?.(id);
        item.append(/^1-\d{1,9}$/.test(id)?link(name?name+' · '+id:id,'#lab/lookup/object/'+id):document.createTextNode(String(id)));
        list.append(item);
      }
      offset+=chunk.length;more.hidden=offset>=ids.length;
    }
    group.append(summary,list,more);
    if(ids.length<=3){append();group.open=true;}
    group.ontoggle=()=>{if(group.open&&!offset)append();};
    return group;
  }
  function review(plan,preview){
    const turn=++generation,active=()=>current()&&turn===generation;
    const title=node('h3','Review per-player cap');title.tabIndex=-1;body.replaceChildren(title);title.focus();
    body.append(node('p','Substation '+plan.station+' · Signing as '+plan.player,'muted'));
    const comparison=node('table',null,'station-cap-comparison'),head=node('thead'),labels=node('tr');
    for(const text of ['Power per player','Current','After change']){
      const th=node('th',text);th.scope='col';labels.append(th);
    }
    head.append(labels);comparison.append(head);
    const values=node('tbody');
    for(const [label,before,after] of [
      ['Cap',cap(preview.connection_max_exact_mw??preview.connection_max_mw),cap(plan.value)],
      ['Share',power(preview.share_mw),power(preview.share_after_mw)]
    ]){
      const row=node('tr'),th=node('th',label);th.scope='row';row.append(th,node('td',before),node('td',after));values.append(row);
    }
    comparison.append(values);body.append(comparison);
    if(BigInt(plan.value)>0n&&BigInt(plan.value)<=BigInt(Number.MAX_SAFE_INTEGER)&&window.StructsUnits.parseMilliwatts(cap(plan.value))!==BigInt(plan.value))
      body.append(node('p','Exact requested cap · '+BigInt(plan.value).toLocaleString()+' mW','muted'));
    const impact=preview.power_impact;
    body.append(node('h4','Projected player power'));
    if(impact&&[impact.regaining,impact.losing,impact.still_short].every(Array.isArray)){
      body.append(node('p',impact.assessed+' players assessed · '+(preview.connection_count??'Unknown')+' station connections','muted'));
      for(const [label,ids] of [['Regain power',impact.regaining],['Lose power',impact.losing],['Still short',impact.still_short]]){
        if(ids.length)body.append(players(label,ids));
      }
      if(impact.assessed>0&&!impact.regaining.length&&!impact.losing.length&&!impact.still_short.length)
        body.append(node('p','All assessed players stay powered.'));
    }else if(preview.knocked_offline?.length){
      body.append(players('Lose power',preview.knocked_offline));
    }else body.append(node('p',preview.offline_checked===true?'No players reported losing power.':'Player impact unavailable.'));
    for(const message of [...(preview.problems||[]),...(preview.warnings||[])])body.append(node('p',message,'energy-warning'));
    const status=node('p');status.setAttribute('role','status');
    const back=button('Back',load),apply=button('Confirm cap change',async()=>{
      if(!active()||apply.disabled)return;
      apply.disabled=back.disabled=true;status.textContent='Submitting cap change…';
      try{
        const result=await services.changeSubstation({...plan,preview},active);
        if(!active())return;
        drafts.delete(plan.station);receipt(plan,result,null);
      }catch(error){
        if(!active())return;
        const message=String(error.message||error);
        if(error.beforeSubmission||message==='Substation impact changed. Review again.'){
          status.textContent=message;back.disabled=false;back.focus();
        }else receipt(plan,null,message);
      }
    },'primary');
    apply.disabled=preview.ok!==true;
    const actions=node('div',null,'actions');actions.append(back,apply);body.append(actions,status);
  }
  function receipt(plan,result,error){
    const turn=++generation,active=()=>current()&&turn===generation;
    const heading=node('h3',result?'Cap change submitted':'Cap change unconfirmed');
    heading.tabIndex=-1;body.replaceChildren(heading);heading.focus();
    const rows=[['Substation',plan.station],['Signing player',plan.player],['Requested cap',cap(plan.value)]];
    if(result?.tx&&result.tx!=='(pending)')rows.push(['Transaction',result.tx]);
    facts(body,rows);
    if(error)body.append(node('p',error,'energy-warning'));
    const reading=node('div'),message=node('p');message.setAttribute('role','status');
    const check=button('Check recorded cap',async()=>{
      if(check.disabled||!active())return;
      check.disabled=true;message.textContent='Reading station record…';
      try{
        const data=await services.objectRecords([plan.station]);if(!active())return;
        const record=window.ConsoleStationReading(data,plan.station);
        if(record.maximum===null)throw Error('Per-player cap unavailable.');
        reading.replaceChildren();
        facts(reading,[['Recorded cap',record.value('connectionCapacityMaximum',true)],['Share per connection',record.value('connectionCapacity',true)],['Block',record.height]]);
        const matches=record.maximum===BigInt(plan.value);
        message.textContent=matches?'The recorded cap matches the request.':'The recorded cap differs from the request.';
        if(matches)onRecorded?.();
      }catch(e){if(active()){reading.replaceChildren();message.textContent='Station read unavailable. '+String(e.message||e);}}
      finally{if(active())check.disabled=false;}
    });
    const actions=node('div',null,'actions');
    actions.append(check,stationLink(plan.station),link('Affected players in Armada','#armada/station/'+plan.station+'/affected'),button('Refresh substations',load));
    body.append(reading,message,actions);
    if(result)check.click();
  }
  load();
 });
})();
