(function(){
 'use strict';
 window.ConsoleProduction=({host,services,node,button,inspect,current,player,initialFilter='all'})=>{
  const root=node('section',null,'energy-production');host.replaceChildren(root);const visible=()=>current()&&host.contains(root);let serial=0,query='',filter=initialFilter,page=0,sortKey=initialFilter==='mine'?'mine_eta_s':initialFilter==='refine'?'refine_eta_s':'',ascending=true;
  const quantity=(v,scale=1)=>v==null||!Number.isFinite(Number(v))?'Unavailable':(Number(v)/scale).toLocaleString(undefined,{maximumFractionDigits:3});
  const cycle=v=>v==null?'Not observed':!Number.isFinite(Number(v))?'Unavailable':Number(v)<=0?'Ready / working':Math.ceil(Number(v)/60)+' min to threshold';
  async function load(){const token=++serial;root.replaceChildren(node('h2','Extraction and refining'),node('p','Reading production…'));try{
   const data=await services.production();if(!visible()||token!==serial)return;if(!Array.isArray(data?.rows))throw Error('No production rows returned.');if(player&&data.rows.find(r=>r.role==='primary')?.player_id!==player)throw Error('Account changed. Refresh Energy.');
   root.replaceChildren(node('h2','Extraction and refining'),node('p','Observed balances and cycle thresholds across your accounts. A ready cycle still needs work to complete; these are not production-rate forecasts.','muted'));
   const search=node('input');search.type='search';search.value=query;search.placeholder='Find player or planet';search.setAttribute('aria-label','Find production account');const select=node('select');select.setAttribute('aria-label','Production filter');[['all','All accounts'],['mine','Extraction observed'],['refine','Refining observed'],['ready','Any cycle ready'],['mine-ready','Extraction ready'],['refine-ready','Refining ready'],['error','Read failures']].forEach(([value,label])=>{const o=node('option',label);o.value=value;select.append(o);});
   select.value=filter;const controls=node('div',null,'actions'),results=node('section');controls.append(search,select,button('Read production',load));root.append(controls,results,node('p','Reads use the latest roster snapshot and request a background refresh. Read again after the sweep completes. Missing cycles can mean no active cycle or incomplete enrichment.','muted'));
   function threshold(row,key){
    const seconds=row[key];
    return row.err||seconds==null||!Number.isFinite(seconds)?null:Math.max(0,seconds);
   }
   function draw(){
    const q=search.value.toLowerCase().trim();
    const rows=data.rows.filter(r=>{
     if(![r.name,r.chain_name,r.player_id,r.planet_id].join(' ').toLowerCase().includes(q))return false;
     const extraction=threshold(r,'mine_eta_s'),refining=threshold(r,'refine_eta_s');
     switch(select.value){
      case 'mine':return extraction!==null;
      case 'refine':return refining!==null;
      case 'ready':return extraction===0||refining===0;
      case 'mine-ready':return extraction===0;
      case 'refine-ready':return refining===0;
      case 'error':return !!r.err;
      default:return true;
     }
    });
    if(sortKey)rows.sort((a,b)=>{
     const left=threshold(a,sortKey),right=threshold(b,sortKey);
     if(left===null||right===null)return Number(left===null)-Number(right===null);
     return ascending?left-right:right-left;
    });
    page=Math.min(page,Math.max(0,Math.ceil(rows.length/25)-1));results.replaceChildren(node('p',rows.length+' matching accounts'));
    const replicants=[...new Set(rows.filter(r=>r.role!=='primary'&&r.role!=='founder'&&/^1-\d{1,9}$/.test(r.player_id)).map(r=>r.player_id))];
    if(replicants.length&&/^1-\d{1,9}$/.test(player)){
     const roster=node('a','View '+replicants.length+(replicants.length===1?' Replicant':' Replicants')+' in Armada');
     roster.href='#armada/production/'+player+'/'+replicants.join(',');
     results.firstChild.append(' · ',roster);
    }
    const scroll=node('div',null,'table-scroll');scroll.tabIndex=0;scroll.setAttribute('role','region');scroll.setAttribute('aria-label','Production accounts');const table=node('table'),head=node('thead'),tr=node('tr'),body=node('tbody');['Account / planet','Ore held','Alpha (g)','Extraction','Refining','Last read',''].forEach(label=>{const th=node('th',label);th.scope='col';
     const key=label==='Extraction'?'mine_eta_s':label==='Refining'?'refine_eta_s':null;
     if(key){
      const active=key===sortKey;
      if(active)th.setAttribute('aria-sort',ascending?'ascending':'descending');
      const order=button(label+(active?(ascending?' ↑':' ↓'):''),()=>{
       ascending=active?!ascending:true;sortKey=key;page=0;draw();
       results.querySelector('[data-cycle="'+key+'"]').focus();
      },'text-button');
      order.dataset.cycle=key;
      order.setAttribute('aria-label','Sort '+label.toLowerCase()+' by '+(active&&ascending?'latest':'soonest')+' threshold');
      th.replaceChildren(order);
     }
     tr.append(th);});head.append(tr);table.append(head,body);scroll.append(table);results.append(scroll);
    rows.slice(page*25,page*25+25).forEach(r=>{const row=node('tr'),identity=node('td');const context=node('small',r.player_id+' · ');
     if(/^2-\d+$/.test(r.planet_id||'')){
      const planet=node('a',r.planet_id);
      planet.href='#spectator/planet/'+r.planet_id;
      planet.setAttribute('aria-label','Watch planet '+r.planet_id);
      context.append(planet);
     }else context.append(r.planet_id||'No planet recorded');
     identity.append(node('strong',r.chain_name||r.name||r.player_id),context);const stamp=Number(r.fetched_at_ms)>0?new Date(r.fetched_at_ms).toLocaleString():'Unavailable',readTime=node('td',Number(r.fetched_at_ms)>0?new Date(r.fetched_at_ms).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'}):'Unavailable');readTime.title=stamp;row.append(identity,node('td',r.err?'Read failed':quantity(r.ore)),node('td',r.err?'Read failed':quantity(r.alpha_ualpha,1e6)),node('td',r.err?'Unavailable':cycle(r.mine_eta_s)),node('td',r.err?'Unavailable':cycle(r.refine_eta_s)),readTime);const action=node('td');action.append(button('Inspect',()=>inspect(r.name||r.player_id,(detail)=>{const dl=node('dl',null,'object-facts');[['Account',r.player_id],['Planet',r.planet_id||'Not recorded'],['Buried ore (g)',quantity(r.planet_ore)],['Last read',stamp],['Read failure',r.err||'None recorded']].forEach(([label,value])=>dl.append(node('dt',label),node('dd',value)));detail.append(dl,button('Recorded activity',()=>window.ConsoleTrace({services,node,button,inspect,player:r})));})));row.append(action);body.append(row);});if(!rows.length){const tr=node('tr'),td=node('td','No accounts match this view.');td.colSpan=7;tr.append(td);body.append(tr);}
    const nav=node('div',null,'actions'),prev=button('Previous',()=>{page--;draw();}),next=button('Next',()=>{page++;draw();});prev.disabled=page===0;next.disabled=(page+1)*25>=rows.length;nav.append(prev,node('span','Page '+(page+1)+' of '+Math.max(1,Math.ceil(rows.length/25))),next);results.append(nav);
   }search.oninput=select.onchange=()=>{query=search.value;filter=select.value;page=0;draw();};draw();
  }catch(error){if(visible()&&token===serial)root.replaceChildren(node('h2','Extraction and refining'),node('p','Production unavailable. '+(error.message||error)),button('Retry production',load));}}
  load();return {refresh:load};
 };
})();
