(function(){
  'use strict';
  const valid=id=>/^5-\d{1,9}$/.test(id);
  const count=n=>Number.isSafeInteger(n)&&n>=0;
  const equipped=value=>typeof value==='string'&&value.length>0&&!/^no[A-Z]/.test(value);
  const words=value=>value.replace(/([a-z])([A-Z])/g,'$1 $2').replace(/^./,s=>s.toUpperCase());
  function equipment(host,node,type){
    const gear=node('details',null,'unit-loadout');
    gear.append(node('summary','Equipment and capabilities'));host.append(gear);
    if(!type){gear.append(node('p','Type record unavailable.'));return;}
    const list=node('dl');
    for(const slot of ['primary_weapon','secondary_weapon','passive_weaponry','unit_defenses','ore_reserve_defenses','planetary_defenses','planetary_mining','planetary_refinery','power_generation']){
      if(!equipped(type[slot]))continue;
      const label=type[slot+'_label']||words(type[slot]),detail=[];
      if(slot==='primary_weapon'||slot==='secondary_weapon'){
        const shots=type[slot+'_shots'],damage=type[slot+'_damage'],charge=type[slot+'_charge'],mask=type[slot+'_ambits'];
        if(count(damage)&&count(shots))detail.push(shots+' × '+damage+' damage');
        if(count(charge))detail.push(charge+' charge');
        const ambits=[[2,'water'],[4,'land'],[8,'air'],[16,'space']].filter(([bit])=>count(mask)&&(mask&bit)).map(([,name])=>name);
        if(ambits.length)detail.push(ambits.join(', '));
        if(type[slot+'_armour_piercing'])detail.push('Armour piercing');
      }
      list.append(node('dt',slot==='primary_weapon'?'Primary weapon':slot==='secondary_weapon'?'Secondary weapon':words(slot.replaceAll('_',' '))),node('dd',[label,...detail].join(' · ')));
    }
    if(type.movable)list.append(node('dt','Drive'),node('dd',[type.drive_label||'Mobile',count(type.move_charge)?type.move_charge+' charge':null].filter(Boolean).join(' · ')));
    if(type.stealth_systems)list.append(node('dt','Stealth'),node('dd',count(type.stealth_activate_charge)?type.stealth_activate_charge+' charge':'Equipped'));
    if(type.planetary_shield_contribution>0)list.append(node('dt','Planetary shield'),node('dd',String(type.planetary_shield_contribution)));
    gear.append(list.children.length?list:node('p','No equipment recorded.'));
    const record=node('details');record.append(node('summary','Full type record'),node('pre',JSON.stringify(type,null,2)));gear.append(record);
  }
  window.ConsoleSpectatorUnit=({host,node,button,facts,unit,snapshot,showOnMap,ownerLabel=id=>id,view={},close})=>{
    const units=new Map(snapshot.structs.map(s=>[s.id,s])),path=[unit];
    if(view.guardPath?.[0]===unit.id){
      for(const id of view.guardPath.slice(1)){
        const next=units.get(id),last=path.at(-1);
        if(!next||next.destroyed||(next.protects!==last.id&&last.protects!==next.id))break;
        path.push(next);
      }
    }
    function draw(focus=false){
      view.guardPath=path.map(s=>s.id);
      const selected=path.at(-1),name=selected.type_name||selected.id;
      const heading=node('h4',name);heading.tabIndex=-1;
      const header=node('header'),title=node('div'),actions=node('div',null,'actions');
      const identity=node('div',null,'observed-unit-heading'),art=window.ConsoleStructPortrait?.(node,selected);
      const type=snapshot.struct_types?.[String(selected.type_id)];
      if(art)identity.append(art);
      title.append(heading,node('small',[selected.id,type?.default_cosmetic_model_number].filter(Boolean).join(' · ')));
      identity.append(title);header.append(identity);
      if(close)header.append(button('Close details',close));
      host.replaceChildren(header);
      if(path.length>1)host.append(button('Back to '+(path.at(-2).type_name||path.at(-2).id),()=>{path.pop();draw(true);},'text-button'));
      const health=count(selected.health)?selected.health+(selected.max_health>0?' / '+selected.max_health:''):'Unavailable';
      facts(host,[['Owner',ownerLabel(selected.owner)],['Position',[selected.side,selected.category,selected.ambit,count(selected.slot)?'Slot '+selected.slot:null].filter(Boolean).join(' · ')],['Health',health]]);
      if(valid(selected.id)){
        showOnMap?.(actions,selected.id);
        const lookup=node('a','Inspect Struct '+selected.id);lookup.href='#lab/lookup/object/'+selected.id;actions.append(lookup);
      }
      host.append(actions);
      const guards=node('section',null,'unit-guards');
      function related(group,id){
        const target=units.get(id);
        if(!target){
          const link=node('a',id+' · outside this observation');link.href='#lab/lookup/object/'+id;group.append(link);return;
        }
        const link=button((target.type_name||'Struct')+' · '+id,()=>{
          const existing=path.findIndex(s=>s.id===id);
          if(existing<0)path.push(target);else path.splice(existing+1);
          draw(true);
        },'text-button');
        group.append(link);
      }
      if(valid(selected.protects)){
        const line=node('div');line.append(node('strong','Protects'));related(line,selected.protects);guards.append(line);
      }
      const defenders=snapshot.structs.filter(s=>s.protects===selected.id&&!s.destroyed&&valid(s.id));
      const line=node('div');line.append(node('strong','Guarded by'));
      if(defenders.length)for(const defender of defenders)related(line,defender.id);
      else line.append(node('span',selected.defended?'Guard identity unavailable':'No guard observed'));
      guards.append(line);host.append(guards);
      equipment(host,node,type);
      if(focus)heading.focus();
    }
    draw();
  };
})();
