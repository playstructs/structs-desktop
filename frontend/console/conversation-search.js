(function(){
 'use strict';
 window.ConsoleConversationSearch=ctx=>{
  const {node,button,services,host,network,room,current}=ctx;
  const form=node('form',null,'conversation-search-form');
  const input=node('input'),submit=button('Search',()=>{}),scope=node('select');
  const scopeLabel=node('label','Search in '),status=node('p'),results=node('ol',null,'comms-messages');
  for(const [value,label] of [['room','This conversation'],['account','All joined conversations']]){
    const option=node('option',label);option.value=value;scope.append(option);
  }
  scopeLabel.append(scope);
  input.type='search';input.required=true;submit.type='submit';
  form.append(scopeLabel,input,submit);
  status.setAttribute('role','status');
  host.classList.add('conversation-search');host.append(form,status,results);
  let generation=0,next=null,query='',busy=false,pages=0;
  const objectId=ctx.initialObject||ctx.restoreSearch?.objectId;
  const exact=()=>Boolean(objectId&&query===objectId);
  function objectMatches(body){
    return [...window.ConsoleMessageTokens(String(body??''))].filter(match=>match[0]===objectId);
  }
  const seen=new Set(),cursors=new Set(),changes=new Map(),previews=new Map();
  const more=button('Load more results',()=>load(false));more.hidden=true;host.append(more);

  function reset(){
    ++generation;busy=false;next=null;pages=0;more.hidden=true;
    seen.clear();cursors.clear();changes.clear();previews.clear();
    results.replaceChildren();status.textContent='';
  }
  function setScope(){
    const all=scope.value==='account';
    input.placeholder=all?'Search all joined conversations':'Search this conversation';
    input.setAttribute('aria-label',input.placeholder);ctx.setAccountScope?.(all);
  }
  function search(){
    ctx.onNewSearch?.();reset();query=input.value.trim();
    if(query)load();
  }
  form.onsubmit=e=>{e.preventDefault();if(form.reportValidity())search();};
  scope.onchange=()=>{setScope();search();};
  setScope();

  function report(){
    const count=scope.value==='account'?previews.size:seen.size;
    if(exact()){
      status.textContent=count?(count+' exact mention'+(count===1?'':'s')+' of '+query+' loaded.'):'No exact mentions of '+query+' in the loaded results.';
      return;
    }
    status.textContent=count+(count===1?' result loaded for “':' results loaded for “')+query+'”.';
  }
  function paintExcerpt(entry,text,redacted){
    entry.redacted=entry.redacted||redacted;
    if(entry.redacted){entry.preview.textContent='Message removed.';return;}
    const body=String(text??'');
    const pattern=new RegExp(query.replace(/[.*+?^$(){}|[\]\\]/g,'\\$&'),'gi');
    const excerpt=document.createDocumentFragment();
    const matches=exact()?objectMatches(body):[...body.matchAll(pattern)];
    const first=matches[0],start=body.length>280?Math.max(0,(first?.index||0)-80):0;
    const end=body.length>280?Math.min(body.length,start+Math.max(260,(first?.[0].length||0)+160)):body.length;
    let offset=start;
    if(start)excerpt.append('…');
    for(const match of matches){
      if(match.index>=end)break;
      excerpt.append(body.slice(offset,match.index),node('mark',body.slice(match.index,Math.min(end,match.index+match[0].length))));
      offset=match.index+match[0].length;
    }
    excerpt.append(body.slice(offset,end));
    if(end<body.length)excerpt.append('…');
    entry.preview.replaceChildren(excerpt);
  }
  function bindResult(link,hit){
    link.dataset.searchResult=hit.message.event_id;
    link.onclick=event=>{
      if(event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey||!current())return;
      if(ctx.openSearchResult?.(hit.room_id,hit.message.event_id,{query,scope:scope.value,pages,objectId:exact()?objectId:null})){
        event.preventDefault();
      }else if(link.hash===location.hash&&ctx.reopenEvent&&hit.room_id===room.room_id){
        event.preventDefault();ctx.reopenEvent(hit.message.event_id);
      }
    };
  }
  function accountResult(hit,source){
    const message=hit.message,href=window.ConsoleMessageLink(network.guild_id,hit.room_id,message.event_id);
    if(!href)return;
    const row=node('li'),link=node('a',source.name||hit.room_name||hit.room_id),meta=node('div',null,'message-identity');
    link.href=href;bindResult(link,hit);link.setAttribute('aria-label','Open message in '+link.textContent);
    if(message.pfp_attrs && window.ConsolePortrait)meta.append(window.ConsolePortrait(node,message.pfp_attrs));
    meta.append(node('strong',message.sender_name||message.sender));
    if(Number.isFinite(message.ts))meta.append(node('time',new Date(message.ts).toLocaleString()));
    const preview=node('p',null,'message-body');
    row.append(link,meta,preview);results.append(row);
    const entry={room:hit.room_id,row,preview};
    previews.set(message.event_id,entry);
    const change=changes.get(message.event_id);
    paintExcerpt(entry,change?.body??message.body,message.redacted||change?.redacted);
  }
  host.receiveSearchChange=(name,payload)=>{
    if(scope.value!=='account'||!query||!current()||!ctx.joinedRoom(payload.room_id)||!payload.event_id)return;
    if(name!=='matrix::redacted'&&(name!=='matrix::edited'||typeof payload.body!=='string'))return;
    const id=payload.event_id;
    if(changes.get(id)?.redacted)return;
    const change=name==='matrix::redacted'?{redacted:true}:{body:payload.body};
    changes.set(id,change);
    const entry=previews.get(id);
    if(entry?.room===payload.room_id){
      if(exact()&&(change.redacted||!objectMatches(change.body).length)){
        entry.row.remove();previews.delete(id);seen.delete(id);if(!busy)report();
      }else paintExcerpt(entry,change.body,change.redacted);
    }
  };
  host.refreshSearchRooms=()=>{
    if(scope.value!=='account'||!query)return;
    for(const [id,entry] of previews){
      if(!ctx.joinedRoom(entry.room)){entry.row.remove();previews.delete(id);seen.delete(id);}
    }
    if(!busy)report();
  };
  async function load(first=true){
   if(busy||(!first&&!next))return;
   const serial=generation,cursor=next,captured=query,all=scope.value==='account';
   busy=true;more.disabled=true;status.textContent='Searching…';
   try{
    const page=await services.commsSearch(network.guild_id,all?null:room.room_id,captured,cursor,network.user_id);
    if(!current()||serial!==generation)return;
    if(network.user_id&&page?.actor!==network.user_id)throw Error('Comms account changed. Reopen search.');
    if(!Array.isArray(page?.hits)||page.query!==captured)throw Error('Search response did not match this query.');
    if(page.next_batch&&(page.next_batch===cursor||cursors.has(page.next_batch)))throw Error('Search did not advance. Start the search again.');
    page.hits.forEach(hit=>{
      if(!hit.message?.event_id||seen.has(hit.message.event_id))return;
      if(exact()){
        const change=changes.get(hit.message.event_id);
        if(hit.message.redacted||change?.redacted||!objectMatches(change?.body??hit.message.body).length)return;
      }
      if(all){
        const source=ctx.joinedRoom(hit.room_id);
        if(source){accountResult(hit,source);seen.add(hit.message.event_id);}
        return;
      }
      if(hit.room_id!==room.room_id)return;
      seen.add(hit.message.event_id);
      const row=window.ConsoleMessage({...ctx,message:hit.message,current:()=>current()&&serial===generation}),context=node('section');
      let pending=false,loaded=false;
      const href=window.ConsoleMessageLink?.(network.guild_id,room.room_id,hit.message.event_id);
      if(href){
        const jump=node('a','Open in conversation');jump.href=href;
        bindResult(jump,hit);
        row.append(jump);
      }
      context.hidden=true;
      function expand(show){
        context.hidden=!show;
        open.setAttribute('aria-expanded',String(show));
        open.textContent=show?'Hide surrounding conversation':'Surrounding conversation';
      }
      const open=button('Surrounding conversation',async()=>{
        if(loaded||pending){expand(context.hidden);return;}
        pending=true;
        expand(true);
        const reading=node('p','Reading surrounding messages…');
        reading.setAttribute('role','status');context.replaceChildren(reading);
        try{
          const data=await services.commsContext(network.guild_id,room.room_id,hit.message.event_id,network.user_id);
          if(!current()||serial!==generation)return;
          if((data?.actor!=null&&data.actor!==network.user_id)||data?.room_id!==room.room_id||data.event_id!==hit.message.event_id||
             !Array.isArray(data.messages)||!data.messages.some(m=>m.event_id===hit.message.event_id))
            throw Error('Surrounding conversation did not include this message.');
          const list=node('ol',null,'comms-messages');
          for(const message of data.messages){
            const item=window.ConsoleMessage({...ctx,message,current:()=>current()&&serial===generation});
            if(message.event_id===hit.message.event_id)item.classList.add('search-match');
            list.append(item);
          }
          window.ConsoleContextHistory?.({...ctx,list,data,current:()=>current()&&serial===generation,
            render:message=>window.ConsoleMessage({...ctx,message,current:()=>current()&&serial===generation})});
          const back=button('Back to search result',()=>{expand(false);open.focus();});
          context.replaceChildren(list,back);loaded=true;
        }catch(error){
          if(current()&&serial===generation){
            reading.textContent=String(error.message||error);
            open.textContent='Retry surrounding conversation';
          }
        }finally{pending=false;}
      });
      open.setAttribute('aria-expanded','false');
      row.append(open,context);results.append(row);
    });pages++;next=page.next_batch || null;if(next)cursors.add(next);report();more.hidden=!next;return true;
   }catch(e){if(current() && serial===generation)status.textContent=String(e.message || e);}
   finally{if(current() && serial===generation){busy=false;more.disabled=false;}}
  }
  async function restore(saved){
    scope.value=saved.scope;input.value=query=saved.query;setScope();
    const serial=generation;
    do{
      if(!await load(pages===0)||!current()||generation!==serial)return;
    }while(next&&pages<saved.pages);
    const match=[...results.querySelectorAll('[data-search-result]')].find(a=>a.dataset.searchResult===saved.event);
    if(document.activeElement!==input||input.value!==saved.query)return;
    if(match){match.focus();match.scrollIntoView?.({block:'nearest'});}
    else{status.textContent+=' The original match is no longer among these results.';input.focus();}
  }
  input.focus();
  if(ctx.restoreSearch)restore(ctx.restoreSearch);
  else if(ctx.initialObject){scope.value='account';input.value=ctx.initialObject;setScope();search();}
 };
})();
