/* Presentation of the bundled game art and combat type data. */
(function(){
 'use strict';
 const setup=window.SimulatorSetup,chain=window.SimulatorChain;
 const words=value=>String(value||'').replace(/([a-z])([A-Z])/g,'$1 $2').replace(/^./,c=>c.toUpperCase());
 function art(type,node){const span=node('span',null,'simulator-unit-art'),slug=type.type.toLowerCase().replace(/[^a-z0-9]+/g,'_'),entry=window.BattleArt?.ART[slug];span.setAttribute('aria-hidden','true');if(!entry)return span;
  for(const suffix of [...entry.bottom||[],'struct-base',...entry.top||[]]){const img=node('img');img.src='../'+window.BattleArt.artPath(entry.dir,suffix);img.alt='';img.draggable=false;img.onerror=()=>img.remove();span.append(img);}return span;
 }
 function weapons(type,ambit){return ['primaryWeapon','secondaryWeapon'].filter(key=>chain.weaponField(type,key,'')!=='noActiveWeaponry'&&chain.weaponField(type,key,'')).map(key=>({name:type[key==='primaryWeapon'?'primary_weapon_label':'secondary_weapon_label']||words(chain.weaponField(type,key,'')),charge:chain.weaponField(type,key,'Charge'),damage:chain.weaponField(type,key,'Damage'),shots:chain.weaponField(type,key,'Shots'),reach:chain.AMBITS.filter(to=>chain.canTargetAmbit(type,key,ambit,to))}));}
 function detail({host,node,typeId,ambit}){const type=setup.types[typeId];host.replaceChildren();if(!type)return;const header=node('header',null,'simulator-unit-heading');header.append(art(type,node),node('h3',type.type));host.append(header,node('p',type.maxHealth+' health · '+(type.canDefend?'Can defend another Struct':'Cannot defend another Struct')+(type.counterAttack?' · '+type.counterAttack+' counter damage':'')));
  if(type.unitDefenses&&!/^no[A-Z]/.test(type.unitDefenses))host.append(node('p',type.unit_defenses_label||words(type.unitDefenses)));
  const rows=weapons(type,ambit);for(const w of rows){const row=node('p');row.append(node('strong',w.name+' · '),document.createTextNode(w.damage+' damage per shot · '+w.shots+' shot'+(w.shots===1?'':'s')+' · '+w.charge+' charge'),node('small','Targets from '+ambit+': '+w.reach.join(', ')));host.append(row);}if(!rows.length)host.append(node('p','No active weapons.'));
 }
 window.ConsoleSimulatorUnit={art,weapons,detail};
})();
