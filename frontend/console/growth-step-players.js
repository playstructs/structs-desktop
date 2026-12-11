(function(){
  'use strict';
  window.ConsoleGrowthStepPlayers=({node,records,segment,inspectPlayer})=>{
    const panel=node('section',null,'growth-step-players');
    panel.hidden=true;
    let opener;
    function close(restoreFocus=false){
      panel.hidden=true;panel.replaceChildren();
      if(opener){
        opener.setAttribute('aria-expanded','false');
        if(restoreFocus)opener.focus();
        opener=null;
      }
    }
    function addTo(host,key,label){
      const sample=records?.[key];
      if(!Array.isArray(sample?.players))return;
      const entries=sample.players.filter(entry=>typeof entry?.player_id==='string'&&/^1-\d{1,9}$/.test(entry.player_id));
      if(!entries.length)return;
      const trigger=node('button','View players');
      trigger.type='button';trigger.setAttribute('aria-label','View players at '+label);
      trigger.setAttribute('aria-expanded','false');
      trigger.onclick=()=>{
        if(opener===trigger){close(true);return;}
        close();opener=trigger;trigger.setAttribute('aria-expanded','true');
        const heading=node('h4',label+' · sampled players');heading.tabIndex=-1;
        const back=node('button','Back to step');back.type='button';back.onclick=()=>close(true);
        const list=node('ul');
        for(const entry of entries){
          const row=node('li'),id=entry.player_id,link=node('a',entry.name?entry.name+' · '+id:id);
          link.href='#lab/lookup/object/'+id;
          if(inspectPlayer)link.onclick=event=>{
            if(event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
            event.preventDefault();link.focus();inspectPlayer(id,entry.name);
          };
          row.append(link);
          const date=new Date(entry.last_ms);
          if(Number.isSafeInteger(entry.last_ms)&&entry.last_ms>0&&Number.isFinite(date.getTime())){
            const time=node('time',date.toLocaleString());time.dateTime=date.toISOString();row.append(time);
          }
          list.append(row);
        }
        const shown=list.children.length,total=sample.total;
        const coverage=Number.isSafeInteger(total)&&total>=shown?shown+' of '+total: String(shown);
        panel.append(heading,node('p',(segment.label||'Selected population')+' · '+coverage+' known players shown. Each date is the player’s latest recorded stop here. Later play is possible.'),back,list);
        panel.hidden=false;heading.focus();
      };
      host.append(trigger);
    }
    return {panel,addTo,close};
  };
})();
