(function(){
 'use strict';
 const sorts={alpha:'Most Alpha',ore:'Most ore',charge:'Highest charge',stale:'Oldest reading'};
 const roles={all:'All roles',primary:'Primary',productive:'Productive',raider:'Raider',bait:'Bait'};
 const fields={alpha:'alpha_ualpha',ore:'ore',charge:'charge',stale:'fetched_at_ms'};
 function value(row,sort){
  const n=row[fields[sort]];
  return Number.isFinite(n)&&n>=0&&(sort==='stale'?n>0:!row.err)?n:null;
 }
 function compare(a,b,sort){
  const left=value(a,sort),right=value(b,sort);
  if(left===null||right===null)return (sort==='stale'?-1:1)*(Number(left===null)-Number(right===null));
  return sort==='stale'?left-right:right-left;
 }
 function reading(row,sort){
  const n=value(row,sort);
  if(n===null)return 'Unavailable';
  if(sort==='stale'){const date=new Date(n);return Number.isFinite(date.getTime())?date.toLocaleString():'Unavailable';}
  if(sort==='alpha')return window.StructsUnits.fmtAlpha(n);
  if(sort==='ore')return window.StructsUnits.fmtOre(n);
  return String(n);
 }
 window.ConsoleRosterMetrics={sorts,roles,compare,reading,value};
 window.ConsoleDeckArmada=({host,card,node,button,services,current})=>{
  const root=node('section',null,'deck-armada'),params=card.params||{},role=params.role||'all',sort=params.sort||'alpha';
  const heading=node('h3',card.title||'Armada');root.append(heading);host.append(root);
  if(!Object.hasOwn(roles,role)||!Object.hasOwn(sorts,sort)){
   root.append(node('p','Unknown saved role or sort order. Edit this Deck section.'));return;
  }
  const toolbar=node('div',null,'actions'),summary=node('p'),status=node('p'),content=node('div'),links=node('div',null,'actions');
  const totals=node('dl',null,'energy-readings');
  const search=node('input'),refresh=button('Refresh roster',()=>load(true));
  search.type='search';search.placeholder='Player name or ID';search.setAttribute('aria-label','Find a roster player');
  toolbar.append(search,refresh);status.setAttribute('role','status');
  root.append(toolbar,summary,totals,status,content,links);
  let rows=[],page=0,busy=false,timer;
  const active=()=>current()&&root.isConnected;
  function draw(){
   const query=search.value.trim().toLowerCase();
   const matches=rows.filter(r=>(r.name+' '+r.player_id).toLowerCase().includes(query));
   page=Math.min(page,Math.max(0,Math.ceil(matches.length/20)-1));content.replaceChildren();
   summary.textContent=roles[role]+' · '+sorts[sort]+' · '+rows.length.toLocaleString()+' players';
   if(!matches.length){content.append(node('p',query?'No players match this search.':'No players in this role.'));return;}
   const region=node('div',null,'table-scroll'),table=node('table'),head=table.createTHead().insertRow(),body=table.createTBody();
   region.tabIndex=0;region.setAttribute('role','region');region.setAttribute('aria-label','Saved Armada roster');
   const columns=['alpha','ore','charge'];if(sort==='stale')columns.push('stale');
   for(const label of ['Player',...columns.map(c=>({alpha:'Alpha',ore:'Ore',charge:'Charge',stale:'Last read'})[c])]){
    const th=node('th',label);th.scope='col';head.append(th);
   }
   for(const r of matches.slice(page*20,page*20+20)){
    const row=body.insertRow(),who=node('th'),link=node('a',r.name||r.player_id);
    who.scope='row';link.href='#lab/lookup/object/'+r.player_id;who.append(link,node('small',[r.name?r.player_id:'',r.role,r.err?'Read failed':''].filter(Boolean).join(' · ')));row.append(who);
    for(const c of columns)row.append(node('td',reading(r,c)));
   }
   region.append(table);content.append(region);
   if(matches.length>20){
    const nav=node('div',null,'actions'),prev=button('Previous',()=>{page--;draw();focusPager('Previous');}),next=button('Next',()=>{page++;draw();focusPager('Next');});
    prev.disabled=!page;next.disabled=(page+1)*20>=matches.length;nav.append(prev,node('span',(page*20+1)+'–'+Math.min((page+1)*20,matches.length)+' of '+matches.length.toLocaleString()),next);content.append(nav);
   }
  }
  function focusPager(label){const buttons=[...content.querySelectorAll('button:not(:disabled)')];(buttons.find(b=>b.textContent===label)||buttons[0])?.focus();}
  async function load(fresh){
   if(busy||!active())return;busy=true;refresh.disabled=true;status.textContent='Reading roster…';
   try{
    const d=await services.armada(fresh);if(!active())return;
    if(!Array.isArray(d.rows)||!/^1-\d{1,9}$/.test(d.primary?.player_id))throw Error('Operator or roster unavailable.');
    rows=[d.primary,...d.rows].filter(r=>role==='all'||r.role===role).sort((a,b)=>compare(a,b,sort)||a.player_id.localeCompare(b.player_id,undefined,{numeric:true}));
    totals.replaceChildren();
    for(const key of ['alpha','ore']){
     const amounts=rows.map(r=>value(r,key)).filter(n=>n!==null);
     const sum=amounts.reduce((a,b)=>a+b,0),format=key==='alpha'?window.StructsUnits.fmtAlpha:window.StructsUnits.fmtOre;
     const pair=node('div'),amount=node('dd',amounts.length?format(sum):rows.length?'Unavailable':format(0));
     if(amounts.length<rows.length)amount.append(node('small',amounts.length.toLocaleString()+' of '+rows.length.toLocaleString()+' read'));
     pair.append(node('dt',key==='alpha'?'Alpha held':'Ore held'),amount);totals.append(pair);
    }
    draw();links.replaceChildren();const open=node('a',role==='primary'?'Inspect primary player':'Open Replicant roster');
    open.href=role==='primary'?'#lab/lookup/object/'+d.primary.player_id:'#armada/roster/'+d.primary.player_id+'/'+role+'/'+sort;
    const births=node('a','Replication queue'),sweep=node('a','Sweep Order');births.href='#armada/replication/queue';sweep.href='#armada/orders/sweep';const immediate=node('a','Review Armada sweep');immediate.href='#armada/sweep';const create=node('a','Create one Replicant');create.href='#armada/replication/create';links.append(open,births,create,immediate,sweep);status.textContent='';
   }catch(error){if(active()){summary.textContent='';totals.replaceChildren();rows=[];content.replaceChildren();links.replaceChildren();status.textContent=String(error.message||error);}}
   finally{if(active()){busy=false;refresh.disabled=false;}}
  }
  search.oninput=()=>{page=0;draw();};
  timer=setInterval(()=>{if(!document.hidden&&!root.contains(document.activeElement))load(false);},30000);
  host.consoleCleanup=()=>clearInterval(timer);load(false);
 };
})();
