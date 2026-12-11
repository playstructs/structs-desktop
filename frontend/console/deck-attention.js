(function(){
  'use strict';
  window.ConsoleDeckAttention=ctx=>{
    const {host,services,node,button,current}=ctx;
    const heading=node('h3',ctx.card.title||'Needs you'),status=node('p'),list=node('ul',null,'activity deck-attention'),refresh=button('Refresh readings',load);
    const bar=node('header',null,'deck-attention-header');bar.append(heading,refresh);
    status.setAttribute('role','status');host.append(bar,status,list);
    const count=(n,one,many)=>n+' '+(n===1?one:many);
    const checks=[
      ['Power margins',()=>services.powerMargins(),d=>{
        if(!Array.isArray(d.players))throw Error();
        const affected=d.players.filter(p=>p.state==='short'||p.state==='limit');
        if(affected.length)return [count(affected.length,'player','players')+' at or above power capacity','Review power margins','#energy/margins'];
        if(d.coverage===false||d.players.some(p=>p.state==='unread'))throw Error();
      }],
      ['Raid observations',()=>services.raids(),d=>{
        const rows=d.raids.filter(r=>r.live&&!r.stale&&['defender','both'].includes(r.our_side));
        if(rows.length)return [count(rows.length,'active raid','active raids')+' against our players','Inspect raids',rows.length===1&&/^2-\d{1,9}$/.test(rows[0].planet_id)?'#spectator/planet/'+rows[0].planet_id:'#spectator'];
      }],
      ['Guild notices',()=>services.needsYou(),guildNotices],
      ['Order health',()=>services.networkHealth(),d=>{
        const n=Array.isArray(d.loops_wedged)?d.loops_wedged.length:d.loops_wedged;
        if(!Number.isFinite(n))throw Error();
        if(n>0)return [count(n,'stalled Order','stalled Orders'),'Inspect Order health','#lab/operations'];
      }],
      ['Signing history',()=>services.transactionSnapshot(),d=>{
        if(d.history_error)throw Error();
        const n=d.history.filter(r=>r.outcome&&!['success','skipped'].includes(r.outcome)).length;
        if(n>=3)return [count(n,'unsuccessful transaction attempt','unsuccessful transaction attempts'),'Inspect attempts','#lab/operations'];
      }],
      ['Reactor fuel',()=>services.infusions(),d=>{
        const dead=d.totals?.dead_fuel_ualpha;if(!Number.isFinite(dead))throw Error();
        if(dead>0)return [(dead/1e6).toLocaleString(undefined,{maximumFractionDigits:6})+' Alpha in reactors producing no capacity','Review infusions','#energy/infusions'];
      }],
      ['Hashing',()=>services.operations(),d=>{
        if(typeof d.hash_config?.enabled!=='boolean')throw Error();
        if(!d.hash_config.enabled)return ['Hashing is paused','Inspect hashing engine','#settings/engine'];
        if(!Number.isFinite(d.counts?.waiting)||!Number.isFinite(d.hash_config.max_concurrent))throw Error();
        if(d.counts.waiting>d.hash_config.max_concurrent*4)return [count(d.counts.waiting,'proof waiting','proofs waiting'),'Inspect hashing engine','#settings/engine'];
      }],
      ['Raid targets',()=>services.combatRelationships(),d=>{
        if(typeof d.raid?.enabled!=='boolean')throw Error();
        const n=d.targets.filter(t=>!t.blocked_by).length;
        if(n&&d.raid.enabled)return [count(n,'unblocked raid target','unblocked raid targets'),'Inspect targets'];
      }]
    ];
    function link(label,route){
      const control=node('a',label);control.href=route;return control;
    }
    function guildNotices(data,add){
      if(!Array.isArray(data?.rows))throw Error();
      const seen=new Set();
      let incomplete=false;
      for(const notice of data.rows){
        const args=notice?.plan?.args;
        const plan=notice?.kind==='war_plan';
        const ownRaid=notice?.kind==='raid_on_us'&&args?.rally;
        if(!plan&&!ownRaid&&notice?.kind!=='rally')continue;
        const source=ownRaid?args.rally:args;
        const guild=source?.guild,event=source?.event_id;
        const scoped=/^0-\d{1,9}$/.test(guild)&&/^\$[!-~]{1,254}$/.test(event);
        const planet=plan?null:(source?.planet||args?.planet_id||notice.subject?.id);
        const hasMap=/^2-\d{1,9}$/.test(planet);
        if(!scoped&&!hasMap){incomplete=true;continue;}
        const route=scoped?'#guild/'+guild+'/defence/'+(plan?'plan/':'rally/')+encodeURIComponent(event):null;
        if(route&&seen.has(route))continue;
        if(route)seen.add(route);
        const item=node('li',null,'deck-guild-notice'),info=node('div'),actions=node('div',null,'actions');
        item.dataset.notice=plan?'plan':'rally';
        const title=notice.title||(plan?'Guild plan':'Guild rally');
        const heading=node('strong');
        heading.append(route?link(title,route):document.createTextNode(title));info.append(heading);
        if(notice.reason)info.append(node('p',notice.reason,'muted'));
        if(hasMap)window.ConsoleMapAction({host:actions,id:planet,label:'Watch planet '+planet,node,button,services});
        if(!plan&&scoped&&/^![!-~]{1,254}$/.test(source.room)){
          const message=link('Guild message',window.ConsoleCommsLink(guild,source.room,event));
          message.setAttribute('aria-label','Open rally message · '+title);actions.append(message);
        }
        item.append(info);if(actions.childElementCount)item.append(actions);add(item);
      }
      if(incomplete)throw Error();
    }
    async function load(){
      refresh.disabled=true;
      const missing=new Set(),anchors=checks.map(()=>document.createComment(''));
      let total=0,pending=checks.length;
      list.replaceChildren(...anchors);status.textContent='Reading '+pending+' sources…';
      await Promise.all(checks.map(async([source,read,evaluate],index)=>{
        const add=item=>{anchors[index].before(item);total++;};
        try{
          const data=await read();
          if(!current())return;
          const result=evaluate(data,add);
          if(!result)return;
          const [title,label,route]=result,item=node('li');
          item.append(node('strong',title));
          if(route)item.append(link(label,route));
          else item.append(button(label,()=>ctx.inspect('Raid targets',(body,visible)=>window.ConsoleDeckTargets({...ctx,host:body,current:visible,card:{type:'targets'}}))));
          add(item);
        }catch{missing.add(source);}
        finally{
          pending--;
          if(current()){
            const progress=pending?'Reading '+pending+' more…':missing.size?'Readings unavailable for '+[...missing].join(', ')+'.':'';
            status.textContent=[total?count(total,'item','items'):pending?'':missing.size?'No items in available readings.':'No items need attention.',progress].filter(Boolean).join(' · ');
          }
        }
      }));
      if(current())refresh.disabled=false;
    }
    load();
  };
})();
