(function(){
  'use strict';
  window.ConsoleRoomThreads=({host,node,button,services,network,room,messageChanges,current,openThread})=>{
    const heading=node('h3','Room threads'),controls=node('div',null,'actions'),filter=node('select');
    heading.tabIndex=-1;
    const label=node('label','Show ');
    for(const [value,text] of [['all','All threads'],['participated','My threads']]){
      const option=node('option',text);option.value=value;filter.append(option);
    }
    label.append(filter);
    const reload=button('Refresh',()=>load(true)),more=button('Older threads',()=>load(false));
    more.hidden=true;
    const status=node('p'),list=node('ul',null,'room-thread-list');
    status.setAttribute('role','status');
    controls.append(label,reload);host.append(heading,controls,status,list,more);heading.focus({preventScroll:true});
    let serial=0,next=null;
    const seen=new Set(),updates=new Map(),cursors=new Set();
    function add(record){
      const id=record.event_id;
      if(!id||seen.has(id))return;
      const root=record.message||{event_id:id},row=node('li'),title=node('strong'),meta=node('small');
      const preview=node('span',null,'room-thread-preview'),text=node('span');
      const open=button('',()=>{
        if(!current())return;
        openThread({...root,...messageChanges.get(id),event_id:id,redacted:record.redacted||messageChanges.get(id)?.redacted===true},open);
      });
      function update(){
        const change=messageChanges.get(id);
        title.textContent=record.redacted||change?.redacted?'Message removed':change?.body||root.body||'Thread '+id;
        if(record.latest){
          const edited=messageChanges.get(record.latest.event_id);
          const body=record.latest.redacted||edited?.redacted?'Message removed':edited?.body??record.latest.body;
          preview.textContent=[record.latest.sender_name,body].filter(Boolean).join(' · ');
        }
      }
      update();
      const who=root.sender_name||root.sender;
      const count=Number.isSafeInteger(record.count)?record.count.toLocaleString()+(record.count===1?' reply':' replies'):null;
      const date=Number.isFinite(record.latest_ts)?new Date(record.latest_ts):null;
      const last=date?'Last reply '+(date.toDateString()===new Date().toDateString()
        ?date.toLocaleTimeString([], {hour:'numeric',minute:'2-digit'})
        :date.toLocaleDateString([], {year:'numeric',month:'short',day:'numeric'})):null;
      meta.textContent=[who,count,last].filter(Boolean).join(' · ');
      if(window.ConsolePortrait&&root.pfp_attrs)open.append(window.ConsolePortrait(node,root.pfp_attrs));
      text.append(title);if(record.latest)text.append(preview);text.append(meta);
      open.append(text);row.append(open);list.append(row);seen.add(id);updates.set(id,update);
      if(record.latest?.event_id)updates.set(record.latest.event_id,update);
    }
    host.updateRoot=id=>updates.get(id)?.();
    async function load(reset){
      const token=++serial,participated=filter.value==='participated',cursor=reset?null:next;
      if(reset){seen.clear();updates.clear();cursors.clear();list.replaceChildren();next=null;more.hidden=true;}
      more.disabled=true;reload.disabled=true;status.textContent='Reading threads…';
      try{
        const page=await services.commsRoomThreads(network,room.room_id,participated,cursor);
        if(!current()||token!==serial)return;
        if(page.next_batch&&(page.next_batch===cursor||cursors.has(page.next_batch)))throw Error('Thread history did not advance. Refresh the list.');
        for(const record of page.threads)add(record);
        next=page.next_batch||null;if(next)cursors.add(next);
        more.hidden=!next;
        status.textContent=seen.size?seen.size+(seen.size===1?' thread':' threads')+(next?' loaded.':'.'):next?'No threads on this page.':participated?'You haven’t participated in any threads in this room.':'No threads in this room.';
      }catch(error){
        if(current()&&token===serial)status.textContent='Thread list unavailable. '+String(error.message||error);
      }finally{
        if(current()&&token===serial){more.disabled=false;reload.disabled=false;}
      }
    }
    filter.onchange=()=>load(true);
    load(true);
  };
})();
