(function(){
 'use strict';
 window.ConsoleRaidBatch=({planets,services,node,button,inspect})=>inspect('Review selected raids',async(body,current)=>{
  let serial=0,busy=false,page=0;const status=node('p','Reading owned players…');status.setAttribute('role','status');body.append(status);
  try{if(!Array.isArray(planets)||!planets.length||planets.some(p=>!/^2-\d{1,9}$/.test(p))||new Set(planets).size!==planets.length)throw Error('Select distinct planets.');const roster=await services.raidRoster();if(!current())return;const operator=roster?.rows?.find(r=>r.role==='primary')?.player_id;if(!operator)throw Error('Account context unavailable.');
   const pairs=planets.map(planet=>({planet,raider:''})),editor=node('section'),review=node('section');status.textContent='';const guidance=node('p','Assign one lead player to each planet. Each player can lead only one raid in this batch.');body.append(guidance,editor);const previewButton=button('Review batch',preview);body.append(previewButton,review);
   function edit(){editor.replaceChildren();const table=node('table'),head=node('thead'),hr=node('tr'),tbody=node('tbody');for(const label of ['Planet','Lead player ID']){const th=node('th',label);th.scope='col';hr.append(th);}head.append(hr);pairs.slice(page*25,page*25+25).forEach((pair,index)=>{const tr=node('tr'),cell=node('td'),input=node('input'),list=node('datalist');list.id='raid-batch-lead-'+(page*25+index);input.setAttribute('list',list.id);input.setAttribute('aria-label','Lead for '+pair.planet);input.placeholder='Name or player ID';input.value=pair.raider;const suggest=()=>{list.replaceChildren();const q=input.value.toLowerCase();roster.rows.filter(r=>[r.name,r.player_id].join(' ').toLowerCase().includes(q)).slice(0,50).forEach(r=>{const option=node('option');option.value=r.player_id;option.label=(r.name||r.player_id)+(r.role==='primary'?' · Primary account':'');list.append(option);});};input.oninput=()=>{pair.raider=input.value.trim();++serial;review.replaceChildren();suggest();};suggest();cell.append(input,list);tr.append(node('td',pair.planet),cell);tbody.append(tr);});table.append(head,tbody);editor.append(table);const controls=node('div',null,'pagination'),previous=button('Previous assignments',()=>{page--;edit();}),next=button('Next assignments',()=>{page++;edit();});previous.disabled=page===0;next.disabled=(page+1)*25>=pairs.length;controls.append(previous,node('span',pairs.length+' planets · Page '+(page+1)+' of '+Math.ceil(pairs.length/25)),next);editor.append(controls);}
   function lock(value){busy=value;previewButton.disabled=value;editor.querySelectorAll('input,button').forEach(n=>n.disabled=value);if(!value)edit();}
   function tableResults(rows,column='Result',startIndex=0){let resultPage=Math.floor(startIndex/25);const wrapper=node('section');review.append(wrapper);function draw(){wrapper.replaceChildren();const scroll=node('div',null,'table-scroll'),table=node('table'),head=node('thead'),hr=node('tr'),tbody=node('tbody');for(const label of ['Planet','Lead','Fleet',column]){const th=node('th',label);th.scope='col';hr.append(th);}head.append(hr);for(const row of rows.slice(resultPage*25,resultPage*25+25)){const tr=node('tr'),target=node('td'),link=node('a',row.planet);link.href='#spectator/planet/'+row.planet;link.onclick=()=>body.closest('dialog')?.close();target.append(link);
      const fleet=node('td','Unavailable');
      if(/^9-\d{1,9}$/.test(row.fleet)){
        const follow=node('a',row.fleet);follow.href='#spectator/fleet/'+row.fleet;
        follow.setAttribute('aria-label','Follow fleet '+row.fleet);
        follow.onclick=()=>body.closest('dialog')?.close();fleet.replaceChildren(follow);
      }
      const outcome=node('td',row.result);
      if(row.inspectAttempts){
        const log=node('a','Review transaction attempts for '+row.raider);
        log.href='#lab/operations/player/'+row.raider;
        log.onclick=()=>body.closest('dialog')?.close();
        const actions=node('div');actions.append(log);
        outcome.replaceChildren(node('strong',row.result,'operation-exception'),actions);
      }
      tr.append(target,node('td',row.raider),fleet,outcome);tbody.append(tr);}table.append(head,tbody);scroll.append(table);wrapper.append(scroll);const nav=node('div',null,'pagination'),previous=button('Previous results',()=>{resultPage--;draw();}),next=button('Next results',()=>{resultPage++;draw();});previous.disabled=resultPage===0;next.disabled=(resultPage+1)*25>=rows.length;nav.append(previous,node('span',rows.length+' targets · Page '+(resultPage+1)+' of '+Math.ceil(rows.length/25)),next);if(rows.length>25)wrapper.append(nav);else wrapper.append(node('p',rows.length+' targets'));}draw();}
   async function preview(){if(busy)return;const token=++serial,draft=pairs.map(p=>({...p}));review.replaceChildren();try{services.validateRaidPairs(draft);if(draft.some(p=>!roster.rows.some(r=>r.player_id===p.raider)))throw Error('Choose every lead from your owned roster.');status.textContent='Reading batch preview…';lock(true);const pv=await services.previewBulkRaid(draft);if(!current()||token!==serial)return;if(pv?.act!=='raid_bulk')throw Error('Batch preview unavailable.');if(pv.refusal){status.textContent=pv.refusal.words||'Batch refused.';return;}
     if(!Array.isArray(pv.pairs)||pv.pairs.length!==draft.length||pv.pairs.some((p,i)=>p.planet!==draft[i].planet||p.raider!==draft[i].raider||!/^9-\d{1,9}$/.test(p.fleet||'')))throw Error('Batch preview does not match your assignments.');status.textContent='';editor.hidden=true;guidance.hidden=true;previewButton.hidden=true;const heading=node('h3',pv.plan?.label||'Raid batch');heading.tabIndex=-1;review.append(heading,node('p',pv.signs_words||'Signing plan unavailable'),button('Edit assignments',()=>{if(busy)return;++serial;review.replaceChildren();editor.hidden=false;guidance.hidden=false;previewButton.hidden=false;editor.querySelector('input')?.focus();}));heading.focus();tableResults(pv.pairs.map(p=>({...p,result:p.refusal?.words||p.plan||'Preview returned'})),'Plan');for(const effect of pv.effect||[])review.append(node('p',effect.label+': '+effect.value,effect.warn?'energy-warning':null));for(const gap of pv.gaps||[])review.append(node('p',gap.why||'Preview information unavailable.','muted'));review.append(node('p','Raids submit in the displayed order. If one stops, later targets are not automatically retried.'));
     const send=button('Submit '+draft.length+(draft.length===1?' raid':' raids'),async()=>{if(busy||!current()||token!==serial)return;lock(true);send.disabled=true;status.textContent='Rechecking and submitting batch…';let result;try{result=await services.submitBulkRaid({pairs:draft,operator,preview:pv},()=>current()&&token===serial);if(!current())return;status.textContent=result?.ok===true?(result.result?.words||'Batch acknowledged.'):(result?.refusal?.words||'Batch outcome unavailable.');}catch(error){if(!current())return;status.textContent=(error.beforeSubmission?'Not submitted. ':'Batch outcome unknown. Check each fleet before retrying. ')+String(error.message||error);if(error.beforeSubmission){lock(false);return;}}finally{busy=false;}
       if(!current())return;
       const sent=Array.isArray(result?.fleets)?result.fleets:[];
       const stop=pv.pairs.findIndex(p=>p.planet===result?.refusal?.stopped_at);
       const prefix=sent.every((fleet,i)=>fleet===pv.pairs[i]?.fleet);
       const stopped=result?.ok===false&&result.refusal?.code==='stopped'&&Array.isArray(result.fleets)&&prefix&&stop===sent.length;
       const heading=node('h3','Batch results');heading.tabIndex=-1;
       review.replaceChildren(heading);heading.focus();
       if(stopped)review.append(node('p',sent.length+' submitted · 1 stopped · '+(draft.length-stop-1)+' not attempted'));
       const refused=result?.refusal&&!Object.hasOwn(result,'fleets')&&result.refusal.code!=='stopped';
       const outcomes=pv.pairs.map((pair,index)=>{
         if(prefix&&index<sent.length)return {...pair,result:'Submitted'};
         if(stopped&&index===stop)return {...pair,result:'Stopped here',inspectAttempts:true};
         if(stopped)return {...pair,result:'Not attempted'};
         if(refused)return {...pair,result:'Not submitted'};
         return {...pair,result:'Unknown — inspect fleet',inspectAttempts:true};
       });
       tableResults(outcomes,'Result',stopped?stop:0);
       if(stopped&&stop+1<draft.length){
         review.append(button('Review unattempted raids',()=>{
           if(!current()||token!==serial)return;
           ++serial;page=0;
           pairs.splice(0,pairs.length,...draft.slice(stop+1));
           review.replaceChildren();editor.hidden=false;guidance.hidden=false;previewButton.hidden=false;
           status.textContent='Only targets after '+draft[stop].planet+' are included. Check the assignments before reviewing.';
           lock(false);editor.querySelector('input')?.focus();
         }));
       }
       if(result?.key)review.append(node('p','Operation '+result.key));
       if(!outcomes.some(row=>row.inspectAttempts)){
         const log=node('a','Review transaction attempts');log.href='#lab/operations';
         log.onclick=()=>body.closest('dialog')?.close();review.append(log);
       }
     },'primary');review.append(send);
    }catch(error){if(current()&&token===serial)status.textContent=String(error.message||error);}finally{if(current()&&token===serial)lock(false);}}
   edit();
  }catch(error){if(current())status.textContent='Batch unavailable. '+String(error.message||error);}
 });
})();
