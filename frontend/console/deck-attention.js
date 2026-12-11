(function(){
  'use strict';
  window.ConsoleDeckAttention=ctx=>{
    const {host,services,node,button,current}=ctx;
    const heading=node('h3',ctx.card.title||'Needs you'),status=node('p'),list=node('ul',null,'activity deck-attention'),refresh=button('Refresh readings',load);
    status.setAttribute('role','status');host.append(heading,refresh,status,list);
    const count=(n,one,many)=>n+' '+(n===1?one:many);
    const checks=[
      ['Power margins',()=>services.powerMargins(),d=>{
        if(!Array.isArray(d.players))throw Error();
        const affected=d.players.filter(p=>!p.err&&Number.isFinite(p.margin_pct)&&p.margin_pct<=0&&p.load_mw>0);
        if(affected.length)return [count(affected.length,'player','players')+' at or above power capacity','Review distribution','#energy'];
        if(d.players.some(p=>p.err))throw Error();
      }],
      ['Raid observations',()=>services.raids(),d=>{
        const rows=d.raids.filter(r=>r.live&&!r.stale&&['defender','both'].includes(r.our_side));
        if(rows.length)return [count(rows.length,'active raid','active raids')+' against our players','Inspect raids',rows.length===1&&/^2-\d{1,9}$/.test(rows[0].planet_id)?'#spectator/planet/'+rows[0].planet_id:'#spectator'];
      }],
      ['Guild plans',()=>services.needsYou(),d=>{
        if(!Array.isArray(d?.rows))throw Error();
        const notice=d.rows.find(row=>row.kind==='war_plan'&&row.plan?.act==='war_plan_adopt');
        if(!notice)return;
        const args=notice.plan.args;
        if(!/^0-\d{1,9}$/.test(args?.guild)||!/^\$[!-~]{1,254}$/.test(args?.event_id))throw Error();
        return [notice.title||'Guild plan','Review plan','#guild/'+args.guild+'/defence/plan/'+encodeURIComponent(args.event_id),notice.reason];
      }],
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
    async function load(){
      refresh.disabled=true;
      const items=new Map(),missing=new Set();let pending=checks.length;
      list.replaceChildren();status.textContent='Reading '+pending+' sources…';
      await Promise.all(checks.map(async([source,read,evaluate],index)=>{
        try{
          const result=evaluate(await read());
          if(!current()||!result)return;
          const [title,label,route,reason]=result,item=node('li');item.append(node('strong',title));
          if(reason)item.append(node('span',reason,'muted'));
          if(route){const link=node('a',label);link.href=route;item.append(link);}
          else item.append(button(label,()=>ctx.inspect('Raid targets',(body,visible)=>window.ConsoleDeckTargets({...ctx,host:body,current:visible,card:{type:'targets'}}))));
          items.set(index,item);
          let next=null;
          for(let i=index+1;i<checks.length;i++){if(items.has(i)){next=items.get(i);break;}}
          list.insertBefore(item,next);
        }catch{missing.add(source);}
        finally{
          pending--;
          if(current()){
            const progress=pending?'Reading '+pending+' more…':missing.size?'Readings unavailable for '+[...missing].join(', ')+'.':'';
            status.textContent=[items.size?count(items.size,'item','items'):pending?'':missing.size?'No items in available readings.':'No items need attention.',progress].filter(Boolean).join(' · ');
          }
        }
      }));
      if(current())refresh.disabled=false;
    }
    load();
  };
})();
