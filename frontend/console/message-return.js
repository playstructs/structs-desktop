/* Keep the source of a message action in this window's navigation history. */
(function(){
  'use strict';
  const sources=new Map(),eventId=/^\$[!-~]{1,254}$/;
  const objects='.shared-object,.shared-result,.guild-plan-post';
  window.ConsoleMessageReturn={
    follow(event,{network,room,thread,scroll,pinned}){
      const link=event.target.closest?.('a[href^="#"]');
      if(!link||event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey||link.target||link.hasAttribute('download'))return;
      const objectSearch=link.hash.startsWith(window.ConsoleCommsLink?.(network.guild_id,room.room_id)+'/mentions/');
      if(!link.closest(objects)||(!objectSearch&&!link.hash.startsWith('#comms/object/')&&!/^#(?:armada|guild|energy|lab|spectator|cluster)(?:\/|$)/.test(link.hash)))return;
      const inThread=thread.contains(link)&&!thread.hidden;
      const row=link.closest('[data-event-id]'),id=row?.dataset.eventId;
      if(!network.user_id||!eventId.test(id||'')||(inThread&&!eventId.test(thread.threadRoot||'')))return;
      const list=thread.querySelector(':scope > .comms-messages');
      const reading=inThread?(list?.contains(row)?list:null):scroll;
      const key=Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
      if(sources.size>=32)sources.delete(sources.keys().next().value);
      const reference=link.closest('.message-reference')?.id;
      const trigger=reference&&[...row.querySelectorAll('.message-prose a[aria-expanded=true]')].find(a=>a.getAttribute('aria-controls')===reference);
      sources.set(key,{sourceHash:location.hash,reference:trigger?.textContent,account:network.guild_id,actor:network.user_id,room:room.room_id,id,destination:link.hash,pinned,
        root:inThread?thread.threadRoot:null,pinId:inThread&&pinned?thread.threadOriginEvent:null,
        cursor:inThread?row.threadPageCursor??null:null,
        offset:reading?link.getBoundingClientRect().top-reading.getBoundingClientRect().top:null});
      event.preventDefault();
      history.replaceState({...history.state,commsMessageOrigin:key},'',location.href);
      history.pushState({commsMessageReturn:key},'',link.hash);
      window.dispatchEvent(new Event('hashchange'));
    },
    source(network,room){
      const item=sources.get(history.state?.commsMessageOrigin);
      return item&&item.account===network.guild_id&&item.actor===network.user_id&&item.room===room.room_id?item:null;
    },
    async focus(row,source,scroll){
      if(!row?.isConnected||document.activeElement?.closest('.comms-composer textarea'))return;
      const trigger=source.reference&&[...row.querySelectorAll('.message-prose a')].find(a=>a.textContent===source.reference);
      let area=row;
      if(trigger){
        trigger.focus({preventScroll:true});
        if(trigger.getAttribute('aria-expanded')!=='true')trigger.click();
        area=document.getElementById(trigger.getAttribute('aria-controls'))||row;
        await area.querySelector('.shared-object')?.ready;
        if(!trigger.isConnected||document.activeElement!==trigger||trigger.getAttribute('aria-expanded')!=='true')return;
      }
      const link=[...area.querySelectorAll('a[href^="#"]')].find(a=>a.hash===source.destination&&a.closest(objects));
      for(let el=link;el&&row.contains(el);el=el.parentElement){if(el.tagName==='DETAILS')el.open=true;}
      const target=link||trigger||row;
      if(target===row)row.tabIndex=-1;
      target.focus({preventScroll:true});
      if(scroll&&Number.isFinite(source.offset))scroll.scrollTop+=target.getBoundingClientRect().top-scroll.getBoundingClientRect().top-source.offset;
      else target.scrollIntoView?.({block:'nearest'});
    },
    enterObjectRoom(route,network,receipt){
      const item=sources.get(history.state?.commsMessageReturn);
      if(!item||item.destination!==location.hash||item.actor!==network.user_id||item.account!==network.guild_id)return false;
      if(route===item.sourceHash){history.back();return true;}
      item.openRoom=route;
      history.replaceState({...history.state,objectRoomReceipt:receipt},'',route);
      window.dispatchEvent(new Event('hashchange'));
      return true;
    },
    updateBack(){
      const header=document.querySelector('.shell-header');
      if(!header)return;
      header.querySelector('.message-return')?.remove();
      const item=sources.get(history.state?.commsMessageReturn);
      if(!item||(item.destination!==location.hash&&item.openRoom!==location.hash))return;
      const back=document.createElement('button');back.type='button';back.className='message-return text-button';
      back.textContent=item.root?'Back to thread':item.pinned?'Back to pinned message':'Back to message';
      back.onclick=()=>history.back();header.append(back);
    }
  };
})();
