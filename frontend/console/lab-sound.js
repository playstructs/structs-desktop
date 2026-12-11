(function(){
  'use strict';
  window.ConsoleLabSound=({host,services,node,button,inspect,current})=>{
    const header=node('header',null,'workspace-header'),content=node('section');
    const heading=node('h1','Sound'),status=node('p');
    status.setAttribute('role','status');
    let config,serial=0,drawLibrary,filter='',group='',assignment='',overridesOnly=false,page=0,selected=null;
    const linked=/^#lab\/sound\/cue\/([a-z0-9._:-]{1,96})$/.exec(location.hash)?.[1];
    const origin=history.state?.notificationSound;
    let locateCue=!!linked;
    const pageSize=20;
    const catalogue=window.StructsSoundCatalogue;
    const tools=node('div',null,'actions');
    header.append(heading,tools);
    tools.append(button('Sound packs',()=>window.ConsoleSoundPacks({services,node,button,inspect,onChanged:refreshLibrary})),
      button('Refresh',load),button('Stop preview',()=>window.StructsSound?.stopAll()));
    if(origin&&origin.cue===(linked||null)&&typeof origin.label==='string'){
      tools.prepend(button('Back to '+origin.label,()=>history.back()));
    }
    host.replaceChildren(header,status,content);

    // Refresh only the directory after an edit so the mixer keeps its unsaved values.
    async function refreshLibrary(){
      const turn=++serial;
      try{
        const fresh=await services.soundConfig();
        if(!current()||turn!==serial)return;
        if(!fresh?.mounts)throw Error('Sound settings unavailable.');
        config=fresh;drawLibrary?.();
      }catch(error){if(current()&&turn===serial)status.textContent=String(error.message||error);}
    }
    function mixer(){
      const form=node('form',null,'actions sound-mixer'),fields={},baseline={};
      for(const [key,label] of [['master_volume','Master'],['music_volume','Music'],['sfx_volume','Effects']]){
        const wrap=node('label',label+' %'),input=node('input');
        input.type='number';input.min=0;input.max=200;input.step=1;input.required=true;
        baseline[key]=Math.round(config[key]*100);input.value=baseline[key];fields[key]=input;wrap.append(input);form.append(wrap);
      }
      const mute=node('label','Mute '),muted=node('input');muted.type='checkbox';muted.checked=config.muted;baseline.muted=muted.checked;mute.append(muted);
      const save=button('Save mix',()=>{});save.type='submit';form.append(mute,save);
      form.onsubmit=async event=>{
        event.preventDefault();if(save.disabled||!form.reportValidity())return;
        const patch={},submitted={muted:muted.checked};
        if(muted.checked!==baseline.muted)patch.muted=muted.checked;
        for(const [key,input] of Object.entries(fields)){
          submitted[key]=input.valueAsNumber;
          if(submitted[key]!==baseline[key])patch[key]=submitted[key]/100;
        }
        if(!Object.keys(patch).length){status.textContent='No mix changes to save.';return;}
        save.disabled=true;
        try{
          const result=await services.soundMix(patch);
          if(!current()||!form.isConnected)return;
          if(typeof result?.muted!=='boolean'||Object.keys(fields).some(key=>!Number.isFinite(result[key])))throw Error('Mix save could not be confirmed. Refresh to check the settings.');
          for(const [key,input] of Object.entries(fields)){
            baseline[key]=Math.round(result[key]*100);
            if(input.valueAsNumber===submitted[key])input.value=baseline[key];
          }
          baseline.muted=result.muted;
          if(muted.checked===submitted.muted)muted.checked=result.muted;
          status.textContent='Mix saved.';
        }
        catch(error){if(current()&&form.isConnected)status.textContent=String(error.message||error);}
        finally{save.disabled=false;}
      };
      return form;
    }
    function directory(){
      const section=node('section',null,'sound-library'),filters=node('div',null,'sound-filters');
      const search=node('input');search.type='search';search.value=filter;search.placeholder='Cue, event or file';search.setAttribute('aria-label','Filter sound cues');
      const groups=node('select'),states=node('select');groups.setAttribute('aria-label','Cue group');states.setAttribute('aria-label','File assignment');
      function option(select,value,label){const opt=node('option',label);opt.value=value;select.append(opt);}
      for(const [value,label] of [['','All assignments'],['assigned','File assigned'],['unassigned','No files'],['missing','Missing files']])option(states,value,label);
      states.value=assignment;
      const overrideLabel=node('label'),overrideToggle=node('input');
      overrideToggle.type='checkbox';overrideToggle.checked=overridesOnly;
      overrideLabel.append(overrideToggle,document.createTextNode('Playback overrides only'));
      filters.append(search,groups,states,overrideLabel);
      const summary=node('p',null,'muted'),columns=node('div',null,'sound-library-columns');
      const entries=node('div',null,'sound-library-list'),detail=node('section',null,'sound-cue-detail');
      detail.setAttribute('aria-label','Selected sound cue');
      const pages=node('nav',null,'actions');pages.setAttribute('aria-label','Sound cue pages');
      function turnPage(step){
        page+=step;selected=null;draw();entries.scrollTop=0;
        entries.querySelector('button')?.focus();
      }
      const prev=button('Previous',()=>turnPage(-1)),next=button('Next',()=>turnPage(1));
      pages.append(prev,next);columns.append(entries,detail);section.append(node('h2','Sound cues'),filters,summary,columns,pages);

      const playbackFields=[
          ['enabled','Playback',v=>v?'Enabled':'Disabled'],
          ['volume','Volume',v=>Math.round(v*100)+'%'],
          ['delay_ms','Delay',v=>v.toLocaleString()+' ms'],
          ['loop','Looping',v=>v?'Loop':'One pass'],
          ['loop_count','Loop count',v=>v===0?'Until stopped':String(v)],
          ['pick','File selection',v=>v==='sequence'?'In order':'Random']
        ];
      function showCue(cue){
        const {id}=cue,files=config.mounts[id]?.files||[];
        const heading=node('h3',cue.label||id);
        heading.tabIndex=-1;
        const title=node('header',null,'sound-cue-heading'),text=node('div');
        const hull=cue.id.split('.').find(part=>Object.hasOwn(catalogue?.TYPES||{},part));
        const portrait=hull&&window.ConsoleStructPortrait?.(node,{type_slug:hull});
        if(portrait)title.append(portrait);
        text.append(heading,node('code',id));title.append(text);detail.replaceChildren(title);
        if(cue.when)detail.append(node('p',cue.when));
        const settings=config.mounts[id]||{};
        const overrides=playbackFields.filter(([key])=>settings[key]!=null);
        if(overrides.length){
          const values=node('dl',null,'object-facts');
          detail.append(node('h4','Playback overrides'),values);
          for(const [key,label,format] of overrides){
            const value=node('dd',format(settings[key]));
            const fallback=cue.defaults?.[key];
            if(fallback!=null&&fallback!==settings[key])value.append(document.createTextNode(' · default '+format(fallback)));
            values.append(node('dt',label),value);
          }
        }
        const fileList=node('ul');
        files.forEach(file=>fileList.append(node('li',file.name+(file.ok===false?' · '+(file.reason||'File unavailable'):''))));
        detail.append(files.length?fileList:node('p','No file assigned.','muted'));
        const actions=node('div',null,'actions');
        const preview=button('Preview',async()=>{
          preview.disabled=true;
          try{
            await window.StructsSound?.reload();
            if(!current()||!preview.isConnected)return;
            const result=await window.StructsSound?.test(id);
            if(current()&&preview.isConnected)status.textContent=result?.ok?'Preview playing.':'Preview unavailable. '+(result?.error||'No sound engine.');
          }catch(error){if(current()&&preview.isConnected)status.textContent=String(error.message||error);}
          finally{preview.disabled=false;}
        });
        const add=button('Add audio file',async()=>{
          add.disabled=true;
          try{const result=await services.soundPick(id);if(current()&&!result?.cancelled)await refreshLibrary();}
          catch(error){if(current())status.textContent=String(error.message||error);}
          finally{add.disabled=false;}
        });
        if(window.__BOARD_WEB__){add.disabled=true;add.textContent='Add audio · desktop only';}
        const context={id,services,node,button,inspect,onChanged:refreshLibrary};
        actions.append(preview,add,button('Files',()=>window.ConsoleSoundFiles(context)),button('Settings',()=>window.ConsoleSoundCue(context)));
        detail.append(actions);
      }
      function draw(){
        const ids=new Set([...Object.keys(catalogue?.byId||{}),...Object.keys(config.mounts)]);
        const cues=[...ids].map(id=>({id,...(catalogue?.describe?.(id)||catalogue?.byId?.[id])}));
        if(locateCue){
          const target=cues.find(c=>c.id===linked);
          if(target){group=target.group||'Custom';selected=linked;}
          else status.textContent='This sound cue is unavailable: '+linked;
        }
        groups.replaceChildren();option(groups,'','All groups');
        const names=new Set(cues.map(c=>c.group||'Custom'));
        for(const name of names)option(groups,name,name);
        if(!names.has(group))group='';groups.value=group;
        const query=filter.trim().toLowerCase();
        const matches=cues.filter(cue=>{
          const mount=config.mounts[cue.id],files=mount?.files||[];
          if(overridesOnly&&!playbackFields.some(([key])=>mount?.[key]!=null))return false;
          if(group&&(cue.group||'Custom')!==group)return false;
          if(assignment==='assigned'&&!files.length||assignment==='unassigned'&&files.length||assignment==='missing'&&!files.some(f=>f.ok===false))return false;
          return [cue.id,cue.label,cue.when,...files.map(f=>f.name)].join(' ').toLowerCase().includes(query);
        });
        if(locateCue)page=Math.floor(matches.findIndex(c=>c.id===linked)/pageSize);
        page=Math.max(0,Math.min(page,Math.ceil(matches.length/pageSize)-1));
        const start=page*pageSize,visible=matches.slice(start,start+pageSize);
        summary.textContent=matches.length?(start+1)+'–'+(start+visible.length)+' of '+matches.length+' '+(matches.length===1?'cue':'cues'):'No matching cues.';
        entries.replaceChildren();detail.replaceChildren();detail.hidden=!visible.length;
        pages.hidden=matches.length<=pageSize;prev.disabled=page===0;next.disabled=start+visible.length>=matches.length;
        const active=visible.find(c=>c.id===selected)||visible[0];selected=active?.id;
        for(const cue of visible){
          const pick=button(cue.label||cue.id,()=>{
            selected=cue.id;status.textContent='';
            for(const b of entries.children)b.setAttribute('aria-pressed',String(b===pick));
            showCue(cue);
            if(window.matchMedia?.('(max-width:720px)').matches){
              detail.querySelector('h3').focus({preventScroll:true});
              detail.scrollIntoView?.({block:'nearest'});
            }
          });
          pick.setAttribute('aria-pressed',String(cue===active));entries.append(pick);
        }
        if(active)showCue(active);
      }
      function apply(){filter=search.value;group=groups.value;assignment=states.value;overridesOnly=overrideToggle.checked;page=0;selected=null;draw();entries.scrollTop=0;}
      overrideToggle.onchange=groups.onchange=states.onchange=search.oninput=apply;
      drawLibrary=draw;draw();return section;
    }
    async function load(){
      const turn=++serial;drawLibrary=null;status.textContent='Reading sound settings…';content.replaceChildren();
      try{
        const fresh=await services.soundConfig();
        if(!current()||turn!==serial)return;
        if(!fresh?.mounts)throw Error('Sound settings unavailable.');
        config=fresh;status.textContent='';content.append(node('h2','Mix'),mixer(),directory());
        if(locateCue&&selected===linked){
          const target=content.querySelector('.sound-cue-detail h3');
          target.focus({preventScroll:true});
          target.scrollIntoView?.({block:'nearest'});
        }
        locateCue=false;
      }catch(error){if(current()&&turn===serial){status.textContent='Sound unavailable. '+String(error.message||error);content.append(button('Retry',load));}}
    }
    load();
  };
})();
