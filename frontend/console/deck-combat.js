(function(){
  'use strict';
  const shown=value=>value==null||value===''?'Unknown':String(value);
  window.ConsoleDeckCombat=context=>{
    const {host,card,node,button,services,current}=context;
    const orders=card.type==='posture',title=orders?'War orders':'Defence incidents';
    const status=node('p'),content=node('section',null,orders?'deck-war-orders':'deck-defence-incidents'),refresh=button('Refresh '+(orders?'orders':'incidents'),load);
    status.setAttribute('role','status');host.append(node('h3',card.title||title),refresh,status,content);

    function showOrders(data){
      if(!data.raid||!data.response)throw Error('Combat Order settings unavailable.');
      for(const [id,label] of [['raid','Raid'],['response','Response']]){
        const config=data[id],link=node('a','Open '+label+' Order');link.href='#armada/orders/'+id;
        const section=node('section'),heading=node('h4',label);
        section.append(heading);
        const state=config.enabled===true?'Enabled':config.enabled===false?'Disabled':'Unknown';
        const entries=[['Switch',state],['Autonomy',config.autonomy],['Scan interval',Number.isFinite(config.interval_secs)?config.interval_secs+' s':null]];
        if(id==='raid')entries.push(['Posture',config.posture]);
        else entries.push(['Shots in the last hour',shown(data.shot_budget?.used)+' / '+shown(data.shot_budget?.cap)]);
        if(config.blocked_reason)entries.push(['Blocker',config.blocked_reason]);
        context.facts(section,entries);section.append(link);content.append(section);
      }
    }
    function showIncidents(data){
      if(!Array.isArray(data.incidents))throw Error('Defence incidents unavailable.');
      if(!data.incidents.length){content.append(node('p','No defence incidents recorded.'));return;}
      const records=[...data.incidents].sort((a,b)=>(b.at_ms||0)-(a.at_ms||0));
      const list=node('ol',null,'activity');content.append(list);
      for(const event of records){
        const item=node('li'),details=node('details'),summary=node('summary');
        const time=Number.isFinite(event.at_ms)?new Date(event.at_ms).toLocaleString():'Time unknown';
        summary.textContent=[event.planet_id||'Planet unknown',time,shown(event.shots_fired)+' fired / '+shown(event.shots_planned)+' planned'].join(' · ');
        details.open=list.childElementCount===0;details.append(summary);
        context.facts(details,[['Mode',event.mode],['Defender',event.defender_player],['Attacker',event.attacker_player],
          ['Attacking Struct',event.attacker_struct],['Fire target',event.fire_target],['Projected damage',event.projected_damage]]);
        if(event.note)details.append(node('p',event.note));
        if(/^2-\d{1,9}$/.test(event.planet_id)){
          const actions=node('div',null,'actions');
          actions.append(button('Battle log',()=>window.ConsoleSpectator({...context,routeHash:'#spectator/planet/'+event.planet_id,detailOnly:true,activityFirst:true})));
          window.ConsoleMapAction({host:actions,id:event.planet_id,node,button,services});details.append(actions);
        }
        item.append(details);list.append(item);
      }
    }
    async function load(){
      refresh.disabled=true;status.textContent='Reading '+title.toLowerCase()+'…';
      try{
        const data=await services.combatRelationships();if(!current())return;
        content.replaceChildren();if(orders)showOrders(data);else showIncidents(data);status.textContent='';
      }catch(error){if(current()){content.replaceChildren();status.textContent=title+' unavailable. '+String(error.message||error);}}
      finally{if(current())refresh.disabled=false;}
    }
    load();
  };
})();
