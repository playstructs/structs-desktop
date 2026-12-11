(function(){
  'use strict';
  const actions=[['defending','Defending'],['raiding','Raiding'],['contributing','Contributing'],['cant','Can’t help']];
  const icons={defending:'sui/icon/icon-defending.png',raiding:'journal/fleet.png',contributing:'journal/extractor-icon.png',cant:'sui/icon/icon-energy-deactivated.png'};
  const outcomes={repelled:'Raid repelled','attacker left':'Attacker withdrew',landed:'Raid landed',voided:'Raid voided'};
  const eventId=id=>typeof id==='string'&&/^\$[!-~]{1,254}$/.test(id);
  const planetId=id=>typeof id==='string'&&/^2-\d{1,9}$/.test(id);
  const title=record=>Object.hasOwn(outcomes,record.outcome?.word)?outcomes[record.outcome.word]:'Raid result unknown';
  const date=ms=>Number.isFinite(ms)&&ms>0&&Number.isFinite(new Date(ms).getTime())?new Date(ms).toLocaleString():null;
  const known=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0;
  window.ConsoleRallyOutcome=({record,event,planet,guildId,room,node,button,services})=>{
    if(!eventId(event)||record?.event_id!==event||!planetId(record.planet)||(planet&&planet!==record.planet))return null;
    const root=node('section',null,'rally-outcome'),summary=node('header');
    summary.append(node('h3',title(record)));
    const when=date(record.to_ms);
    if(when)summary.append(node('small','Closed '+when));
    root.append(summary);
    const facts=node('dl',null,'rally-outcome-facts');
    const fact=(label,value)=>{const group=node('div');group.append(node('dt',label),node('dd',value));facts.append(group);};
    const result=record.outcome||{};
    if(known(result.kept_ore))fact('Ore on planet at close',result.kept_ore.toLocaleString());
    if(known(result.taken_ore))fact('Ore taken in counter-raid',result.taken_ore.toLocaleString()+(result.taker?' · '+result.taker:''));
    if(Number.isSafeInteger(result.hulls_lost)&&result.hulls_lost>=0)fact('Hulls lost',result.hulls_lost.toLocaleString());
    if(facts.childElementCount)root.append(facts);
    const list=node('dl',null,'rally-outcome-answers');
    for(const [key,label] of actions){
      const count=record.answers?.[key];if(!Number.isSafeInteger(count)||count<0)continue;
      const row=node('div'),term=node('dt',label),detail=node('dd');
      const icon=node('img');icon.src='../img/'+icons[key];icon.alt='';term.prepend(icon);
      detail.append(node('strong',count.toLocaleString()));
      const names=key!=='cant'&&count&&Array.isArray(record.named)&&record.named.find(n=>n?.key===':'+key+':')?.names;
      if(Array.isArray(names)&&names.length)detail.append(node('span',names.join(', ')));
      row.append(term,detail);list.append(row);
    }
    if(list.childElementCount)root.append(node('h4','Responses at close'),list);
    const links=node('div',null,'actions');
    const planetLink=node('a','Planet '+record.planet);planetLink.href='#lab/lookup/object/'+record.planet;links.append(planetLink);
    if(services&&button){
      window.ConsoleMapAction?.({host:links,id:record.planet,label:'Current planet map',node,button,services});
      if(/^9-\d{1,9}$/.test(record.fleet))
        window.ConsoleMapAction?.({host:links,id:record.fleet,label:'Current map of fleet '+record.fleet,node,button,services});
    }
    const origin=record.room_id||room;
    if(typeof origin==='string'&&/^![!-~]{1,254}$/.test(origin)&&guildId&&(!room||origin===room)){
      const link=node('a','Open original rally');link.href=window.ConsoleCommsLink(guildId,origin,event);links.append(link);
    }
    root.append(links);
    if(services?.rallyActivity&&window.ConsoleSpectatorActivity&&date(record.from_ms)&&date(record.to_ms)&&record.from_ms<=record.to_ms){
      const history=node('details',null,'rally-activity');
      const period=node('p',date(record.from_ms)+' – '+date(record.to_ms),'muted');
      const body=node('div'),status=node('p');status.setAttribute('role','status');
      const more=button('Read earlier activity',read);
      history.append(node('summary','Planet activity during this rally'),period,body,status,more);
      more.hidden=true;root.append(history);
      let view=null,page=null,busy=false;
      async function read(){
        if(busy||!history.open||!history.isConnected)return;
        busy=true;more.setAttribute('aria-disabled','true');status.textContent='Reading activity for '+record.planet+'…';
        try{
          const result=await services.rallyActivity(record.planet,record.from_ms,record.to_ms,page);
          if(!history.isConnected)return;
          if(result?.planet_id!==record.planet||result.from_ms!==record.from_ms||result.to_ms!==record.to_ms||
            !Number.isSafeInteger(result.page)||result.page<1||(page!==null&&result.page!==page)||
            !(result.next_page===null||result.next_page===result.page+1)||!Array.isArray(result.rows)||
            result.rows.some(r=>!Number.isFinite(r?.at_ms)||r.at_ms<record.from_ms||r.at_ms>record.to_ms||typeof r.event_key!=='string'))
            throw Error('The activity response does not match this rally.');
          if(!view)view=window.ConsoleSpectatorActivity({host:body,node,button,rows:result.rows,archived:true});
          else view.loadHistory(result.rows,{},document.activeElement===more);
          page=result.next_page;
          status.textContent=page?'Earlier entries are available.':'Reached the start of the rally period.';
          more.textContent='Read earlier activity';more.hidden=page===null;
          if(more.hidden&&document.activeElement===more){status.tabIndex=-1;status.focus();}
        }catch(error){
          if(history.isConnected){status.textContent=String(error.message||error);more.textContent='Retry activity';more.hidden=false;}
        }finally{busy=false;more.removeAttribute('aria-disabled');}
      }
      history.ontoggle=()=>{if(history.open&&!view)read();};
    }
    return root;
  };
  window.ConsoleRallyHistory=({host,records,guildId,node,button})=>{
    if(!records.size)return;
    const list=[...records.values()].sort((a,b)=>(b.to_ms||0)-(a.to_ms||0));
    const panel=node('details',null,'rally-history'),search=node('input'),entries=node('ul'),range=node('span');
    search.type='search';search.placeholder='Planet, outcome or responder';search.setAttribute('aria-label','Find recorded rally outcomes');
    const pager=node('div',null,'pagination'),prev=button('Previous',()=>{page--;draw();}),next=button('Next',()=>{page++;draw();});
    range.setAttribute('role','status');pager.append(prev,range,next);let page=0;
    function draw(){
      const q=search.value.trim().toLowerCase();
      const matches=list.filter(record=>[record.planet,title(record),...(Array.isArray(record.named)?record.named:[])
        .filter(item=>[':defending:',':raiding:',':contributing:'].includes(item?.key)).flatMap(item=>Array.isArray(item.names)?item.names:[])].join(' ').toLowerCase().includes(q));
      const start=page*10;entries.replaceChildren();
      for(const record of matches.slice(start,start+10)){
        const item=node('li'),link=node('a',record.planet+' · '+title(record));
        link.href='#guild/'+guildId+'/defence/rally/'+encodeURIComponent(record.event_id);item.append(link);
        if(date(record.to_ms))item.append(node('small',date(record.to_ms)));entries.append(item);
      }
      prev.hidden=next.hidden=matches.length<=10;prev.disabled=!page;next.disabled=start+10>=matches.length;
      range.textContent=matches.length?(start+1)+'–'+Math.min(start+10,matches.length)+' of '+matches.length:'No matching outcomes';
    }
    search.oninput=()=>{page=0;draw();};panel.ontoggle=()=>{if(panel.open)draw();};
    panel.append(node('summary','Recorded rally outcomes · '+list.length),search,pager,entries);host.append(panel);
  };
})();
