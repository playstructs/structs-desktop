/* Incremental history keeps existing message rows and the composer mounted. */
(function(){
 'use strict';
 // A taller writer shortens the transcript without adding or removing messages.
 window.ConsoleFollowTranscriptResize=(scroller,isRecent)=>{
  if(!window.ResizeObserver)return;
  let height=scroller.clientHeight,width=scroller.clientWidth;
  const observer=new ResizeObserver(()=>{
   if(!scroller.isConnected){observer.disconnect();return;}
   const nextHeight=scroller.clientHeight,nextWidth=scroller.clientWidth;
   if(isRecent()&&height>nextHeight&&nextHeight>0&&width===nextWidth){
    const previousGap=scroller.scrollHeight-height-scroller.scrollTop;
    if(previousGap<=1)scroller.scrollTop=scroller.scrollHeight;
   }
   height=nextHeight;width=nextWidth;
  });
  observer.observe(scroller);
 };
 window.ConsoleConversationHistory=({host,messages,timeline,services,network,room,node,button,render,current,isRecent,onLoaded})=>{
  let busy=false,more=true,cursor=null;const status=node('span');status.setAttribute('role','status');const load=button('Load older messages',async()=>{
   if(busy||!more)return;busy=true;load.disabled=true;status.textContent='Reading older messages…';
   try{
    const actor=network.user_id;
    if(!actor)throw Error('Comms account unavailable.');
    const added=[],visited=new Set();
    // Filtered Matrix events and overlapping pages can advance the cursor
    // without returning a new message. Bound the work per button press.
    for(let page=0;page<4;page++){
     visited.add(cursor);
     const result=await services.commsHistory(network.guild_id,room.room_id,actor,cursor?null:timeline.firstEvent,cursor);
     if(!current())return;
     if(result?.actor!==actor||result.room_id!==room.room_id||!Array.isArray(result.messages)||
        typeof result.more!=='boolean'||(result.more&&(typeof result.next!=='string'||!result.next||visited.has(result.next))))
       throw Error('History page was not returned for this conversation.');
     cursor=result.next||null;more=result.more;
     const known=new Set(timeline.messages.map(m=>m.event_id).filter(Boolean));
     for(const m of result.messages){
      if(!m?.event_id||known.has(m.event_id))continue;
      known.add(m.event_id);timeline.messages.push(m);added.push(m);
     }
     if(added.length||!more||!isRecent())break;
    }
    if(added.length)onLoaded?.();
    const recent=isRecent();
    let scroller,anchor,top;
    if(recent){
     scroller=messages.closest('.conversation-scroll');
     const edge=scroller?.getBoundingClientRect().top||0;
     anchor=[...messages.children].find(row=>row.getBoundingClientRect().bottom>edge);
     top=anchor?.getBoundingClientRect().top;
     if(added.length)messages.querySelectorAll(':scope>li:not([data-event-id])').forEach(n=>n.remove());
     added.sort((a,b)=>(a.ts||0)-(b.ts||0)).forEach(m=>{const row=render(m),after=[...messages.children].find(n=>(n.messageState?.ts||0)>(m.ts||0));messages.insertBefore(row,after||null);});
     window.ConsoleGroupConversation?.(messages);
    }
    // Keep the final marker as tall as the paging control at this text size.
    if(!more&&load.offsetHeight)host.style.minHeight=load.offsetHeight+'px';
    status.textContent=added.length?added.length+(added.length===1?' older message loaded.':' older messages loaded.')+(more?'':' Beginning of available history.'):more?'No earlier messages on these pages. Continue further back.':'Beginning of available history.';load.hidden=!more;load.textContent='Load older messages';
    if(anchor?.isConnected&&Number.isFinite(top)){const shift=anchor.getBoundingClientRect().top-top;if(shift){if(scroller)scroller.scrollTop+=shift;else window.scrollBy(0,shift);}}
   }catch(error){if(current()){status.textContent='Could not read older messages. '+String(error.message||error);load.textContent='Retry older messages';}}
   finally{busy=false;if(current())load.disabled=!more;}
  });host.append(load,status);
 };
})();
