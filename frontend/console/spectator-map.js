/* Logical battle positions, using native slots and the game’s layered Struct portraits. */
(function(){
 'use strict';
 function healthLabel(unit){
   if(!Number.isFinite(unit.health))return null;
   return unit.max_health>0?unit.health+' / '+unit.max_health:String(unit.health);
 }
 function portrait(node,unit){
   const library=window.BattleArt;
   if(!library||!Object.hasOwn(library.ART,unit.type_slug))return null;
   const art=library.ART[unit.type_slug];
   const damaged=Number.isFinite(unit.health)&&unit.health<unit.max_health;
   const hull=unit.hidden&&art.hidden?'struct-hidden':damaged?'struct-dmg':'struct-base';
   const frame=node('span',null,'tactical-portrait');
   frame.setAttribute('aria-hidden','true');
   for(const layer of [...art.bottom||[],hull,...art.top||[]]){
     const img=node('img');img.alt='';img.src='../'+library.artPath(art.dir,layer);
     frame.append(img);
   }
   return frame;
 }
 window.ConsoleStructPortrait=portrait;
 window.ConsoleSpectatorMap=({host,structs,node,button,facts,view={},showOnMap,ownerLabel=id=>id})=>{
  const map=node('section',null,'tactical-map'),detail=node('section',null,'tactical-selection');detail.setAttribute('aria-live','polite');host.append(map,detail);map.append(node('p','Units grouped by side and ambit. Slot numbers are native positions, not geographic distances.','muted'));
  const ambits=[...new Set(['space','air','land','water',...structs.map(s=>s.ambit || 'unknown')])];
  for(const ambit of ambits){const rows=structs.filter(s=>(s.ambit || 'unknown')===ambit);if(!rows.length)continue;const band=node('section',null,'tactical-band');band.append(node('h4',ambit));const sides=node('div',null,'tactical-sides');for(const side of ['defender','attacker',...new Set(rows.map(s=>s.side).filter(s=>!['defender','attacker'].includes(s)))]){const units=rows.filter(s=>s.side===side).sort((a,b)=>String(a.category).localeCompare(String(b.category))||(a.slot??0)-(b.slot??0));if(!units.length&& !['defender','attacker'].includes(side))continue;const lane=node('section');lane.append(node('h5',side==='defender'?'Defenders':side==='attacker'?'Attackers':'Unassigned'));const tiles=node('div',null,'tactical-units');for(const s of units){const showDetails=()=>{detail.replaceChildren(node('h4',s.type_name || s.id));facts(detail,[['Struct',s.id],['Owner',ownerLabel(s.owner)],['Position',[s.category,s.ambit,s.slot!=null?'Slot '+s.slot:'Slot unavailable'].join(' · ')],['Protects',s.protects || 'None recorded'],['Health',healthLabel(s)??'Unavailable']]);if(/^5-\d{1,9}$/.test(s.id)){const record=node('a','Inspect Struct '+s.id);record.href='#lab/lookup/object/'+s.id;detail.append(record);}showOnMap?.(detail,s.id);};const tile=button('',()=>{view.selected=s.id;map.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b===tile)));showDetails();});tile.className='tactical-unit';tile.dataset.structId=s.id;tile.setAttribute('aria-pressed',String(view.selected===s.id));if(view.selected===s.id)showDetails();const image=portrait(node,s);if(image)tile.append(image);tile.append(node('strong',s.type_name || s.id),node('small',[s.id,s.category].filter(Boolean).join(' · ')+' · '+(s.slot!=null?'Slot '+s.slot:'Slot unavailable')));const state=s.destroyed?'Destroyed':s.built===false?'Deploying':s.online===false?'Offline':s.hidden?'Hidden':s.defending?'Guarding':s.defended?'Guarded':s.online===true&&s.built===true?'Ready':'Not observed';if(s.owner)tile.append(node('small',ownerLabel(s.owner),'tactical-owner'));tile.append(node('span',state),node('small',healthLabel(s)==null?'Health unavailable':'HP '+healthLabel(s)));if(s.destroyed)tile.classList.add('destroyed');tiles.append(tile);}if(!units.length)tiles.append(node('p','No observed units.','muted'));lane.append(tiles);sides.append(lane);}band.append(sides);map.append(band);}
  if(view.focusStruct){
    const tile=[...map.querySelectorAll('.tactical-unit')].find(unit=>unit.dataset.structId===view.focusStruct);
    if(tile){tile.focus({preventScroll:true});tile.scrollIntoView?.({block:'nearest'});}
    else detail.append(node('p','Struct '+view.focusStruct+' is absent from this observation.'));
    delete view.focusStruct;
  }
  if(!structs.length)map.append(node('p','No structures match.'));
 };
})();
