(function(){
  'use strict';
  window.ConsoleSpectatorRoster=({host,snapshot,mapId,services,node,button,facts,view={}})=>{
    const root=node('section',null,'spectator-roster');
    host.append(root);root.append(node('h3','Tactical roster'));
    if(snapshot.warning)root.append(node('p',snapshot.warning,'roster-exception'));
    if(!Array.isArray(snapshot.structs)){root.append(node('p','Structure observations unavailable.'));return;}
    const units=snapshot.structs,local=snapshot.local_owners;
    const isLocal=id=>local!=null&&Object.hasOwn(local,id);
    const ownerName=id=>isLocal(id)&&local[id] || (id===snapshot.owner?snapshot.owner_name:id===snapshot.raider_id?snapshot.raider_name:'') || id;
    function ownerLabel(id){
      if(!id)return 'Owner unavailable';
      const name=ownerName(id);
      return (name===id?id:name+' · '+id)+(isLocal(id)?' · Local':'');
    }
    function showOnMap(host,structId){
      if(mapId&&services&&structId)window.ConsoleMapAction?.({host,id:mapId,structId,node,button,services});
    }
    const filters=node('div',null,'actions'),search=node('input'),side=node('select'),ambit=node('select'),owner=node('select');
    search.type='search';search.placeholder='Struct, owner or type';search.setAttribute('aria-label','Find structures');
    side.setAttribute('aria-label','Structure side');ambit.setAttribute('aria-label','Structure ambit');owner.setAttribute('aria-label','Structure owner');
    function option(select,value,label){
      const o=node('option',label);o.value=value;select.append(o);return o;
    }
    for(const [value,label] of [['','Both sides'],['defender','Defenders'],['attacker','Attackers']])option(side,value,label);
    option(ambit,'','All ambits');
    for(const value of new Set([...units.map(s=>s.ambit),view.ambit].filter(Boolean)))option(ambit,value,value);
    option(owner,'','All owners');
    if(local||view.owner==='local'){
      const count=units.filter(s=>isLocal(s.owner)).length;
      option(owner,'local',local?'Local players · '+count+(count===1?' Struct':' Structs'):'Local players · roster unavailable');
    }
    const ids=new Set(units.map(s=>s.owner).filter(Boolean));
    if(view.owner&&view.owner!=='local')ids.add(view.owner);
    for(const id of [...ids].sort((a,b)=>Number(isLocal(b))-Number(isLocal(a))||ownerName(a).localeCompare(ownerName(b)))){
      option(owner,id,ownerLabel(id));
    }
    search.value=view.query||'';side.value=view.side||'';ambit.value=view.ambit||'';owner.value=view.owner||'';
    let mode=view.mode||'table';
    const toggle=button('',()=>{mode=mode==='table'?'map':'table';draw();});
    filters.append(search,side,ambit,owner,toggle);
    const content=node('div');root.append(filters,content);
    search.oninput=side.onchange=ambit.onchange=owner.onchange=draw;

    function draw(){
      Object.assign(view,{mode,query:search.value,side:side.value,ambit:ambit.value,owner:owner.value});
      toggle.textContent=mode==='table'?'Show tactical view':'Show table';
      const q=search.value.trim().toLowerCase();
      const rows=units.filter(s=>(!side.value||s.side===side.value)&&(!ambit.value||s.ambit===ambit.value)&&
        (!owner.value||(owner.value==='local'?isLocal(s.owner):s.owner===owner.value))&&
        [s.id,s.owner,ownerName(s.owner),s.type_name].join(' ').toLowerCase().includes(q));
      content.replaceChildren(node('p',rows.length+(rows.length===1?' structure':' structures')));
      if(mode==='map'){
        window.ConsoleSpectatorMap({host:content,structs:rows,node,button,facts,view,showOnMap,ownerLabel});
        return;
      }
      const scroll=node('div',null,'table-scroll'),table=node('table'),head=node('thead'),tr=node('tr'),tbody=node('tbody');
      scroll.tabIndex=0;scroll.setAttribute('role','region');scroll.setAttribute('aria-label','Tactical structures');
      for(const label of ['Struct','Owner','Side / position','Health','State','Details']){
        const th=node('th',label);th.scope='col';tr.append(th);
      }
      head.append(tr);
      for(const s of rows){
        const row=node('tr'),who=node('td'),operator=node('td'),position=node('td'),health=node('td'),state=node('td'),details=node('td');
        who.append(node('strong',s.type_name||s.id));
        if(s.type_name)who.append(node('small',s.id));
        if(s.owner){
          const link=node('a',ownerName(s.owner));link.href='#lab/lookup/object/'+encodeURIComponent(s.owner);operator.append(link);
          const note=[ownerName(s.owner)!==s.owner?s.owner:null,isLocal(s.owner)?'Local':null].filter(Boolean);
          if(note.length)operator.append(node('small',note.join(' · ')));
        }else operator.append(node('span','Unavailable'));
        position.append(node('span',s.side||'Unavailable'),node('small',[s.category,s.ambit,s.slot!=null?'Slot '+s.slot:null].filter(Boolean).join(' · ')));
        if(Number.isFinite(s.health)&&Number.isFinite(s.max_health)&&s.max_health>0){
          const meter=node('meter');meter.min=0;meter.max=s.max_health;meter.value=s.health;
          meter.setAttribute('aria-label',(s.type_name||s.id)+' health');health.append(node('span',s.health+' / '+s.max_health),meter);
        }else health.append(node('span',Number.isFinite(s.health)?String(s.health):'Unavailable'));
        const states=[];
        if(s.destroyed)states.push('Destroyed');
        else{
          if(s.built===false)states.push('Deploying');if(s.online===false)states.push('Offline');
          if(s.hidden)states.push('Hidden');if(s.defending)states.push('Guarding');if(s.defended)states.push('Guarded');
          if(!states.length)states.push(s.online===true&&s.built===true?'Ready':'Not observed');
        }
        state.textContent=states.join(' · ');
        const disclosure=node('details');disclosure.append(node('summary','Inspect'));
        facts(disclosure,[['Owner',ownerLabel(s.owner)],['Protects',s.protects||'None recorded'],['Command ship',s.is_command===true?'Yes':s.is_command===false?'No':'Unavailable']]);
        showOnMap(disclosure,s.id);
        const type=snapshot.struct_types?.[String(s.type_id)];
        if(type)disclosure.append(node('p','Recorded type capabilities'),node('pre',JSON.stringify(type,null,2)));
        details.append(disclosure);row.append(who,operator,position,health,state,details);tbody.append(row);
      }
      table.append(head,tbody);scroll.append(table);content.append(scroll);
      if(!rows.length)content.append(node('p','No structures match.'));
    }
    draw();
  };
})();
