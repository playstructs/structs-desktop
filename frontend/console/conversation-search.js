(function(){
 'use strict';
 window.ConsoleConversationSearch=ctx=>{
  const {node,button,services,host,network,room,current}=ctx;
  const form=node('form',null,'actions'),input=node('input'),submit=button('Search',()=>{}),status=node('p'),results=node('ol',null,'comms-messages');input.type='search';input.required=true;input.placeholder='Search this conversation';input.setAttribute('aria-label','Search this conversation');submit.type='submit';form.append(input,submit);status.setAttribute('role','status');host.append(form,status,results);
  let generation=0,next=null,query='',busy=false;const seen=new Set(),cursors=new Set();const more=button('Load more results',()=>load(false));more.hidden=true;host.append(more);
  form.onsubmit=e=>{e.preventDefault();if(!form.reportValidity())return;query=input.value.trim();if(!query)return;++generation;busy=false;next=null;seen.clear();cursors.clear();results.replaceChildren();load(true);};
  async function load(first){if(busy || (!first && !next))return;const serial=generation,cursor=next,captured=query;busy=true;more.disabled=true;status.textContent='Searching…';
   try{const page=await services.commsSearch(network.guild_id,room.room_id,captured,cursor);if(!current() || serial!==generation)return;if(!Array.isArray(page?.hits) || page.query!==captured)throw Error('Search response did not match this query.');if(page.next_batch && (page.next_batch===cursor || cursors.has(page.next_batch)))throw Error('Search did not advance. Start the search again.');
    page.hits.forEach(hit=>{if(hit.room_id!==room.room_id || !hit.message?.event_id || seen.has(hit.message.event_id))return;seen.add(hit.message.event_id);const row=window.ConsoleMessage({...ctx,message:hit.message,current:()=>current() && serial===generation}),context=node('section');let pending=false,loaded=false;
      const href=window.ConsoleMessageLink?.(network.guild_id,room.room_id,hit.message.event_id);
      if(href){
        const jump=node('a','Open in conversation');jump.href=href;
        jump.onclick=event=>{
          if(!event.metaKey&&!event.ctrlKey&&!event.shiftKey&&!event.altKey&&location.hash===href&&ctx.reopenEvent){
            event.preventDefault();ctx.reopenEvent(hit.message.event_id);
          }
        };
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
    });next=page.next_batch || null;if(next)cursors.add(next);status.textContent=seen.size+(seen.size===1?' result loaded for “':' results loaded for “')+captured+'”.';more.hidden=!next;
   }catch(e){if(current() && serial===generation)status.textContent=String(e.message || e);}
   finally{if(current() && serial===generation){busy=false;more.disabled=false;}}
  }
  input.focus();
 };
})();
