(function(){
  'use strict';
  window.ConsoleContextHistory=({list,data,services,network,room,current,node,button,render})=>{
    if(!data.actor||data.actor!==network.user_id||!services.commsContextPage)return;
    const ids=new Set(data.messages.map(m=>m.event_id));
    for(const direction of ['earlier','later']){
      let cursor=data[direction],pending=false;
      if(typeof cursor!=='string'||!cursor)continue;
      const earlier=direction==='earlier',used=new Set(),holder=node('li',null,'context-page-control');
      const status=node('span');status.setAttribute('role','status');
      const load=button(earlier?'Earlier messages':'Later messages',read);
      const jump=button('Matching message',()=>{
        const match=[...list.children].find(row=>row.dataset.eventId===data.event_id);
        if(!match)return;
        match.tabIndex=-1;match.focus({preventScroll:true});match.scrollIntoView?.({block:'center'});
      });
      jump.hidden=true;holder.append(load,jump,status);
      if(earlier)list.prepend(holder);else list.append(holder);
      async function read(){
        if(pending||!cursor||!current()||!holder.isConnected)return;
        pending=true;load.setAttribute('aria-disabled','true');status.textContent='Reading messages…';
        const scroller=list.closest('.conversation-scroll');
        const oldTop=scroller?.scrollTop;
        try{
          const page=await services.commsContextPage(network.guild_id,room.room_id,data.event_id,direction,cursor,data.actor);
          if(!current()||!holder.isConnected)return;
          if(page?.actor!==data.actor||page.room_id!==room.room_id||page.event_id!==data.event_id||
            page.direction!==direction||page.cursor!==cursor||!Array.isArray(page.messages)||
            !(page.next===null||typeof page.next==='string'))throw Error('The room returned a different history page.');
          const readerStayed=oldTop==null||Math.abs(oldTop-scroller.scrollTop)<2;
          const viewport=scroller?.getBoundingClientRect();
          const anchor=viewport&&[...list.children].find(row=>{
            if(!row.dataset.eventId)return false;
            const bounds=row.getBoundingClientRect();
            return bounds.bottom>viewport.top&&bounds.top<viewport.bottom;
          });
          const before=anchor?.getBoundingClientRect().top;
          const newRows=document.createDocumentFragment(),added=new Set();
          for(const m of page.messages){
            if(!m?.event_id||ids.has(m.event_id)||added.has(m.event_id))continue;
            newRows.append(render(m));added.add(m.event_id);
          }
          const count=newRows.childElementCount,adjacent=earlier?newRows.lastElementChild:newRows.firstElementChild;
          if(earlier)holder.after(newRows);else holder.before(newRows);
          for(const id of added)ids.add(id);
          if(count)jump.hidden=false;
          used.add(cursor);
          const repeated=used.has(page.next);
          cursor=repeated?null:page.next;
          status.textContent=count?count+(count===1?' message loaded.':' messages loaded.'):'No displayable messages on this page.';
          if(repeated)status.textContent+=' The server repeated the history cursor.';
          if(repeated)load.textContent='Paging stopped';
          else if(!cursor)load.textContent=earlier?'Start of available history':'End of available history';
          if(anchor&&earlier)scroller.scrollTop+=anchor.getBoundingClientRect().top-before;
          if(adjacent&&document.activeElement===load&&readerStayed){
            adjacent.tabIndex=-1;adjacent.focus({preventScroll:true});adjacent.scrollIntoView?.({block:'nearest'});
          }
        }catch(error){
          if(current()&&holder.isConnected)status.textContent='Could not read messages. '+String(error.message||error);
        }finally{
          pending=false;load.setAttribute('aria-disabled',String(!cursor));
        }
      }
    }
  };
})();
