(function(){
  'use strict';
  window.ConsoleSoundTrace=({host,services,node,button,inspect,current})=>{
    let stopped=false,unsubscribe=null,paused=false,enabled=false;
    const records=[],rows=new Map();
    host.consoleCleanup=()=>{stopped=true;unsubscribe?.();unsubscribe=null;};
    const alive=()=>!stopped&&current();
    const heading=node('header',null,'workspace-header');heading.append(node('h1','Sound trace'));
    const status=node('p');status.setAttribute('role','status');
    const controls=node('div',null,'actions');
    const toggle=button('Reading capture state…',async()=>{
      toggle.disabled=true;
      try{
        const config=await services.soundTraceSet(!enabled);
        if(!alive())return;
        enabled=config.trace===true;labelToggle();status.textContent=enabled?'Global cue capture enabled.':'Global cue capture disabled.';
      }catch(error){if(alive())status.textContent=String(error.message||error);}
      finally{if(alive())toggle.disabled=false;}
    });
    function labelToggle(){toggle.textContent=enabled?'Disable global capture':'Enable global capture';}
    const pause=button('Pause display',()=>{paused=!paused;pause.textContent=paused?'Resume display':'Pause display';if(!paused)draw();});
    const search=node('input');toggle.disabled=true;search.type='search';search.placeholder='Cue, file, window or reason';search.setAttribute('aria-label','Filter sound trace');
    controls.append(toggle,pause,button('Clear display',()=>{records.length=0;draw();}),search);
    const list=node('section'),count=node('p'),empty=node('p','No captured cues match.');
    host.replaceChildren(heading,node('p','Capture is shared across windows. Pause display keeps collecting the latest 100 cues.','muted'),controls,status,count,list,empty);

    function traceRow(record){
      const row=node('div',null,'member-row'),text=node('div');
      const ids=[...new Set([...(record.candidates||[]),record.resolved].filter(Boolean))];
      const selected=record.resolved||ids[0];
      const outcome=record.silent?'Silent: '+(record.reason||'No reason recorded'):
        record.reason==='muted'?'Muted · '+(record.file||'File unavailable'):'Selected '+(record.file||'file unavailable');
      text.append(node('strong',selected||'Unknown cue'),node('small',(record.window||'Unknown window')+' · '+outcome),
        node('small',record.ts_ms?new Date(record.ts_ms).toLocaleTimeString():'Time unavailable'));
      const detail=node('details');detail.append(node('summary','Resolution details'));
      const chain=node('ol',null,'sound-resolution-chain');
      for(const id of ids){
        const item=node('li'),name=node('code',id);item.append(name);
        if(record.resolved===id)item.append(node('span','Selected'));
        const catalogue=window.StructsSoundCatalogue;
        if(catalogue?.describe?.(id)||catalogue?.byId?.[id]){
          const actions=node('div',null,'actions');
          actions.append(button('Cue settings',()=>window.ConsoleSoundCue({id,services,node,button,inspect})));
          if(!window.__BOARD_WEB__){
            const pick=button('Add audio file',async()=>{
              pick.disabled=true;
              try{
                const result=await services.soundPick(id);
                if(alive()&&!result?.cancelled)status.textContent='File assigned to '+id+'.';
              }catch(error){if(alive())status.textContent=String(error.message||error);}
              finally{pick.disabled=false;}
            });
            actions.append(pick);
          }
          item.append(actions);
        }
        chain.append(item);
      }
      if(chain.children.length)detail.append(chain);
      const raw=node('details');raw.append(node('summary','Recorded data'),node('pre',JSON.stringify(record,null,2)));
      detail.append(raw);text.append(detail);row.append(text);return row;
    }
    function draw(){
      const q=search.value.trim().toLowerCase();
      const matches=records.filter(r=>[r.window,r.resolved,r.reason,r.file,...(r.candidates||[])].join(' ').toLowerCase().includes(q));
      const keep=new Set(matches);
      for(const [record,row] of rows){if(!keep.has(record)){row.remove();rows.delete(record);}}
      let next=list.firstElementChild;
      for(const record of matches){
        let row=rows.get(record);
        if(!row){row=traceRow(record);rows.set(record,row);list.insertBefore(row,next);}
        next=row.nextElementSibling;
      }
      count.textContent=matches.length+' of '+records.length+' buffered cues';empty.hidden=matches.length!==0;
    }
    search.oninput=()=>{if(!paused)draw();};draw();
    (async()=>{
      try{
        const stop=await services.watchSoundTrace(payload=>{
          if(!alive())return;
          for(const cue of payload?.cues||[])records.unshift({...cue,window:payload.window||cue.window});
          records.splice(100);if(!paused)draw();
        });
        if(!alive()){stop();return;}unsubscribe=stop;
        const config=await services.soundConfig();if(!alive())return;enabled=config.trace===true;labelToggle();toggle.disabled=false;
      }catch(error){if(alive())status.textContent='Trace unavailable. '+String(error.message||error);}
    })();
  };
})();
