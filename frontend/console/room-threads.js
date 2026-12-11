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
    const search=node('input');
    search.type='search';search.placeholder='Find in loaded threads';search.setAttribute('aria-label',search.placeholder);
    const reload=button('Refresh',()=>load(true)),more=button('Older threads',()=>load(false));
    more.hidden=true;
    const status=node('p'),list=node('ul',null,'room-thread-list');
    status.setAttribute('role','status');
    controls.append(label,search,reload);host.append(heading,controls,status,list,more);heading.focus({preventScroll:true});
    let serial=0,next=null,loading=false,error='';
    const rows=new Map(),byEvent=new Map(),activity=new Map(),cursors=new Set();
    function report(){
      const query=search.value.trim().toLowerCase();
      let matched=0;
      for(const entry of rows.values()){
        entry.row.hidden=!!query&&!entry.searchText.includes(query);
        if(!entry.row.hidden)matched++;
      }
      reload.textContent=activity.size?'Refresh · '+activity.size+(activity.size===1?' active thread':' active threads'):'Refresh';
      if(error||loading){status.textContent=error||'Reading threads…';return;}
      if(query){
        status.textContent=matched+' of '+rows.size+' loaded threads match.'+(next?' Older threads available.':'');
      }else{
        status.textContent=rows.size?rows.size+(rows.size===1?' thread':' threads')+(next?' loaded.':'.'):next?'No threads on this page.':filter.value==='participated'?'You haven’t participated in any threads in this room.':'No threads in this room.';
      }
    }
    function add(record){
      const id=record.event_id;
      if(!id||rows.has(id))return;
      const root=record.message||{event_id:id},row=node('li'),title=node('strong'),meta=node('small');
      const preview=node('span',null,'room-thread-preview'),text=node('span');
      const open=button('',()=>{
        if(!current())return;
        const returnFocus=()=>{
          const item=rows.get(id);return item&&!item.row.hidden?item.open:search;
        };
        openThread({...root,...messageChanges.get(id),event_id:id,redacted:root.redacted||record.redacted||messageChanges.get(id)?.redacted===true},returnFocus);
      });
      const entry={row,open,record,searchText:'',update};
      rows.set(id,entry);byEvent.set(id,entry);
      let previewId;
      function update(){
        const change=messageChanges.get(id),live=activity.get(id);
        const latest=live||record.latest,edited=latest&&messageChanges.get(latest.event_id);
        const who=root.sender_name||root.sender,when=live?.ts??record.latest_ts;
        title.textContent=record.redacted||root.redacted||change?.redacted?'Message removed':change?.body??root.body??'Thread '+id;
        preview.hidden=!latest;
        preview.textContent=latest?[latest.sender_name||latest.sender,latest.redacted||edited?.redacted?'Message removed':edited?.body??latest.body].filter(Boolean).join(' · '):'';
        if(previewId&&byEvent.get(previewId)===entry)byEvent.delete(previewId);
        previewId=latest?.event_id;if(previewId)byEvent.set(previewId,entry);
        const count=Number.isSafeInteger(record.count)?record.count.toLocaleString()+(record.count===1?' reply':' replies')+(live?' at last refresh':''):null;
        const date=Number.isFinite(when)?new Date(when):null;
        const last=date?'Last reply '+(date.toDateString()===new Date().toDateString()
          ?date.toLocaleTimeString([], {hour:'numeric',minute:'2-digit'})
          :date.toLocaleDateString([], {year:'numeric',month:'short',day:'numeric'})):null;
        meta.textContent=[who,count,last].filter(Boolean).join(' · ');
        entry.searchText=[id,who,root.sender,title.textContent,preview.textContent,latest?.sender].filter(Boolean).join(' ').toLowerCase();
      }
      update();
      if(window.ConsolePortrait&&root.pfp_attrs)open.append(window.ConsolePortrait(node,root.pfp_attrs));
      text.append(title,preview,meta);open.append(text);row.append(open);list.append(row);
    }
    host.updateRoot=id=>{
      const entry=byEvent.get(id);
      if(entry){entry.update();report();}
    };
    host.receiveReplies=messages=>{
      if(!current())return;
      let changed=false;
      for(const reply of messages){
        const id=reply?.thread_root,entry=rows.get(id);
        if(!id||!reply.event_id||reply.event_id===id||!Number.isFinite(reply.ts))continue;
        if(filter.value==='participated'&&!entry&&reply.sender!==network.user_id)continue;
        const latest=activity.get(id);
        if(latest?.event_id===reply.event_id||entry?.record.latest?.event_id===reply.event_id)continue;
        if(reply.ts<(latest?.ts??entry?.record.latest_ts??0))continue;
        activity.set(id,reply);entry?.update();changed=true;
      }
      if(changed)report();
    };
    async function load(reset){
      const token=++serial,participated=filter.value==='participated',cursor=reset?null:next;
      const atStart=new Map(activity);
      loading=true;error='';more.disabled=true;reload.disabled=true;report();
      try{
        const page=await services.commsRoomThreads(network,room.room_id,participated,cursor);
        if(!current()||token!==serial)return;
        if(page.next_batch&&(page.next_batch===cursor||(!reset&&cursors.has(page.next_batch))))throw Error('Thread history did not advance. Refresh the list.');
        if(reset){
          rows.clear();byEvent.clear();cursors.clear();list.replaceChildren();
          const returned=new Set(page.threads.map(record=>record.event_id));
          for(const [id,reply] of atStart){
            if(!returned.has(id)&&activity.get(id)===reply)activity.delete(id);
          }
        }
        for(const record of page.threads){
          const pending=activity.get(record.event_id);
          if(pending&&(record.latest?.event_id===pending.event_id||record.latest_ts>pending.ts))activity.delete(record.event_id);
          add(record);
        }
        next=page.next_batch||null;if(next)cursors.add(next);more.hidden=!next;
      }catch(e){
        if(current()&&token===serial)error='Thread list unavailable. '+String(e.message||e);
      }finally{
        if(current()&&token===serial){loading=false;more.disabled=false;reload.disabled=false;report();}
      }
    }
    search.oninput=report;
    filter.onchange=()=>{
      rows.clear();byEvent.clear();activity.clear();cursors.clear();list.replaceChildren();next=null;more.hidden=true;load(true);
    };
    load(true);
  };
})();
