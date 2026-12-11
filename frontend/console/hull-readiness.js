(function(){
  'use strict';
  const conditions=[['damaged','Damaged'],['destroyed','Destroyed'],['building','Building'],['unknown','HP unknown'],['full','Full HP'],['all','All hulls']];
  const count=n=>Number.isSafeInteger(n)&&n>=0;
  window.ConsoleHullReadiness=({body,current,node,button,services,owners,scope,inspect})=>{
    const names=new Map(owners.map(r=>[r.player_id,r.name||r.player_id])),ids=[...names.keys()];
    const filters=node('div',null,'actions hull-conditions'),status=node('p'),results=node('section'),pager=node('div',null,'pagination');
    const caption=node('p',ids.length.toLocaleString()+' '+(scope==='roster'?'':scope+' ')+(ids.length===1?'Replicant':'Replicants')+(scope==='roster'?' in roster':''));
    results.className='hull-readings';
    status.setAttribute('role','status');filters.setAttribute('role','group');filters.setAttribute('aria-label','Hull condition');
    let condition='damaged',page=0,revision=0,columns={},sort='hp_share';
    const options=node('details',null,'hull-options'),optionsTitle=node('summary','Filter and sort hulls'),form=node('form');
    const search=node('input');search.type='search';search.placeholder='Type, Struct or player ID';
    function label(text,input){const field=node('label',text);field.append(input);return field;}
    function choose(choices){
      const control=node('select');
      for(const [value,text] of choices){const option=node('option',text);option.value=value;control.append(option);}
      return control;
    }
    const ambit=choose([['','All ambits'],['space','Space'],['air','Air'],['land','Land'],['water','Water']]);
    const state=choose([['','All states'],['online','Online'],['offline','Offline'],['building','Building'],['destroyed','Destroyed'],['unknown','Unknown']]);
    const order=choose([['hp_share','Weakest hull first'],['id','Struct ID'],['type','Struct type'],['owner','Replicant'],['-per_shot','Highest charge per shot']]);
    const apply=node('button','Apply');apply.type='submit';
    const clear=button('Reset filters and sort',()=>{
      form.reset();applyOptions();
    },'text-button');clear.type='button';
    function applyOptions(){
      columns={};
      if(search.value.trim())columns.q=search.value.trim();
      if(ambit.value)columns.ambit=ambit.value;
      if(state.value)columns.state=state.value;
      sort=order.value;page=0;
      optionsTitle.textContent=['Filter and sort hulls',columns.q,columns.ambit&&ambit.selectedOptions[0].textContent,
        columns.state&&state.selectedOptions[0].textContent,sort!=='hp_share'&&order.selectedOptions[0].textContent].filter(Boolean).join(' · ');
      options.open=false;optionsTitle.focus();read();
    }
    form.onsubmit=event=>{event.preventDefault();applyOptions();};
    const filterActions=node('div',null,'actions');filterActions.append(apply,clear);
    form.append(label('Find hulls',search),label('Ambit',ambit),label('Operating state',state),label('Sort by',order),filterActions);
    options.append(optionsTitle,form);
    const buttons=new Map();
    for(const [key,label] of conditions){
      const control=button(label,()=>{condition=key;page=0;read();});
      filters.append(control);buttons.set(key,control);
    }
    const previous=button('Previous page',()=>{page--;read();}),next=button('Next page',()=>{page++;read();});
    const refresh=button('Refresh readings',()=>read());
    const nav=node('div',null,'energy-navigation'),hulls=node('section'),ships=node('section');
    nav.setAttribute('role','group');nav.setAttribute('aria-label','Readiness view');
    const hullTab=button('Hull condition',()=>switchView(false)),shipTab=button('Command Ships',()=>switchView(true));
    hullTab.setAttribute('aria-pressed','true');shipTab.setAttribute('aria-pressed','false');ships.hidden=true;
    nav.append(hullTab,shipTab);pager.append(previous,next);hulls.append(filters,options,status,results,pager,refresh);
    body.append(caption,nav,hulls,ships);
    function switchView(showShips){
      hullTab.setAttribute('aria-pressed',String(!showShips));shipTab.setAttribute('aria-pressed',String(showShips));
      hulls.hidden=showShips;ships.hidden=!showShips;
      if(showShips&&!ships.childElementCount)window.ConsoleCommandShipReadiness({host:ships,current,node,button,services,owners});
    }
    async function read(){
      const token=++revision;
      for(const [key,label] of conditions){
        const control=buttons.get(key);control.setAttribute('aria-pressed',String(condition===key));control.textContent=label;
      }
      previous.disabled=next.disabled=true;refresh.disabled=true;results.replaceChildren();
      status.textContent='Reading hull conditions…';
      try{
        const data=await services.hullReadiness(ids,condition,page,columns,sort);
        if(!current()||revision!==token)return;
        if(!data?.conditions)throw Error('This desktop connection does not supply scoped hull readings.');
        if(!conditions.slice(0,-1).every(([key])=>count(data.conditions[key]))||
          !Array.isArray(data.rows)||data.rows.some(r=>!names.has(r.owner)||!/^5-\d{1,9}$/.test(r.id))||
          !count(data.total)||!count(data.page)||!count(data.pages)||!data.pages)throw Error('Incomplete hull readings.');
        if(Object.entries(columns).some(([key,value])=>data.columns?.[key]!==value)||
          (sort!=='hp_share'&&data.sort!==sort))throw Error('This desktop connection did not apply the requested filters and sort.');
        const total=conditions.slice(0,-1).reduce((sum,[key])=>sum+data.conditions[key],0);
        if(data.total!==(condition==='all'?total:data.conditions[condition])||data.page>=data.pages)throw Error('Hull totals do not match this scope.');
        for(const [key,label] of conditions)buttons.get(key).textContent=label+' · '+(key==='all'?total:data.conditions[key]).toLocaleString();
        page=data.page;
        const seen=count(data.at_block)&&data.at_block>0?' · Block '+data.at_block.toLocaleString():'';
        if(!data.rows.length){
          status.textContent=(total?'No hulls in this condition.':Object.keys(columns).length?'No hulls match these filters.':'No hulls observed for this group.')+seen;
          if(total)results.append(button('Show all '+total.toLocaleString()+(total===1?' matching hull':' matching hulls'),()=>{
            buttons.get('all').focus();buttons.get('all').click();
          }));
          pager.hidden=true;return;
        }
        status.textContent=data.total.toLocaleString()+' '+(data.total===1?'hull':'hulls')+(data.pages>1?' · Page '+(page+1)+' of '+data.pages:'')+seen;
        const table=node('table'),head=node('thead'),tr=node('tr'),rows=node('tbody'),scroll=node('div',null,'table-scroll');
        for(const label of ['Struct','Replicant','Hull HP','State','Actions']){
          const th=node('th',label);th.scope='col';tr.append(th);
        }
        head.append(tr);
        for(const r of data.rows){
          const row=node('tr'),unit=node('td'),operator=node('td'),health=node('td'),actions=node('td');
          const link=node('a',r.type||r.id);link.href='#lab/lookup/object/'+r.id;
          const identity=node('div',null,'observed-unit-heading'),title=node('div');
          const slug=String(r.type||'').trim().toLowerCase().replace(/[^a-z0-9]+/g,'_');
          const portrait=window.ConsoleStructPortrait?.(node,{type_slug:slug,health:r.hp_observed?r.hp:null,max_health:r.hp_max});
          if(portrait)identity.append(portrait);
          title.append(link,node('small',r.id));identity.append(title);unit.append(identity);
          const ownerLink=node('a',names.get(r.owner));ownerLink.href='#lab/lookup/object/'+r.owner;
          operator.append(ownerLink);
          if(names.get(r.owner)!==r.owner)operator.append(node('small',r.owner));
          const hasHealth=r.hp_observed&&count(r.hp)&&count(r.hp_max)&&r.hp_max>0&&r.hp<=r.hp_max;
          if(hasHealth){
            health.append(node('span',r.hp+' / '+r.hp_max));
            const meter=node('meter');meter.max=r.hp_max;meter.low=r.hp_max/3;meter.high=r.hp_max*2/3;meter.optimum=r.hp_max;meter.value=r.hp;meter.setAttribute('aria-label',r.id+' hull health');health.append(meter);
          }else health.textContent='Unavailable';
          window.ConsoleMapAction({host:actions,id:r.id,label:'Show on map',node,button,services});
          if(inspect&&window.ConsoleShareReference){
            const share=button('Share reading',()=>{
              if(!current()||token!==revision||!row.isConnected)return;
              const readings=[hasHealth?r.hp+' / '+r.hp_max+' HP':'HP unavailable',r.state,r.ambit].filter(Boolean);
              const block=count(data.at_block)&&data.at_block>0?'Block '+data.at_block.toLocaleString():null;
              const note=[block,r.type,...readings].filter(Boolean).join(' · ');
              window.ConsoleShareReference({id:r.id,name:r.type||'Struct',relatedIds:[r.owner],note,services,node,button,inspect});
            },'text-button');
            share.setAttribute('aria-label','Share hull reading for '+r.id);actions.append(share);
          }
          const operating=node('td',r.state);
          if(r.ambit)operating.append(node('small',r.ambit));
          if(count(r.per_shot))operating.append(node('small',r.per_shot+' charge / shot'));
          row.append(unit,operator,health,operating,actions);rows.append(row);
        }
        table.append(head,rows);scroll.append(table);scroll.tabIndex=0;scroll.setAttribute('role','region');scroll.setAttribute('aria-label','Hull readings');results.append(scroll);
        pager.hidden=data.pages<=1;previous.disabled=page===0;next.disabled=page+1>=data.pages;
      }catch(error){
        if(current()&&revision===token){
          for(const [key,label] of conditions)buttons.get(key).textContent=label;
          status.textContent='Hull readings unavailable. '+String(error.message||error);pager.hidden=true;
        }
      }finally{if(current()&&revision===token)refresh.disabled=false;}
    }
    read();
  };
})();
