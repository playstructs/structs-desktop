(function(){
 'use strict';
 const sorts=['name','id','behaviour','state'];
 window.ConsoleArmadaViews=({host,node,button,operator,station,snapshot,onApply})=>{
  if(!operator)return;const key='structs.console.armada.views.'+operator+(station?'.station.'+station:'');
  const valid=v=>v&&typeof v.name==='string'&&v.name.length>0&&v.name.length<=60&&typeof v.query==='string'&&['cohort','status'].every(k=>typeof v[k]==='string'&&v[k].length<=200)&&(sorts.includes(v.sort)||(station&&v.sort==='shortfall'))&&[20,50,100].includes(v.size);
  const root=node('details',null,'roster-views'),status=node('p');status.setAttribute('role','status');root.append(node('summary','Saved roster views'));host.append(root);let views;
  try{const parsed=JSON.parse(localStorage.getItem(key)||'[]');if(!Array.isArray(parsed)||parsed.length>50||!parsed.every(valid))throw Error('Saved view data is invalid.');views=parsed;}catch(e){root.append(node('p','Saved views unavailable. '+String(e.message||e)));return;}
  const controls=node('div',null,'actions'),select=node('select'),name=node('input');select.setAttribute('aria-label','Saved roster view');name.placeholder='View name';name.maxLength=60;name.setAttribute('aria-label','Roster view name');
  function write(next){try{localStorage.setItem(key,JSON.stringify(next));views=next;return true;}catch(e){status.textContent='Could not save views. '+String(e.message||e);return false;}}
  function draw(){const selected=select.value;select.replaceChildren();const none=node('option','Choose a saved view');none.value='';select.append(none);views.forEach(v=>{const o=node('option',v.name);o.value=v.name;select.append(o);});select.value=views.some(v=>v.name===selected)?selected:'';remove.disabled=!select.value;}
  const apply=button('Apply view',()=>{const v=views.find(v=>v.name===select.value);if(v)onApply({query:v.query,cohort:v.cohort,status:v.status,sort:v.sort,size:v.size});});
  const save=button('Save view',()=>{const title=name.value.trim();if(!title){status.textContent='Enter a view name.';name.focus();return;}const s=snapshot(),v={name:title,query:s.query,cohort:s.cohort,status:s.status,sort:s.sort,size:s.size};if(!valid(v)){status.textContent='View settings are invalid.';return;}const exists=views.some(x=>x.name===title);if(!exists&&views.length>=50){status.textContent='Remove a saved view before adding another (50 maximum).';return;}const next=exists?views.map(x=>x.name===title?v:x):[...views,v];if(write(next)){draw();select.value=title;remove.disabled=false;status.textContent=exists?'View updated.':'View saved on this device.';}});
  const remove=button('Remove view',()=>{const title=select.value;if(!title)return;if(write(views.filter(v=>v.name!==title))){name.value='';draw();status.textContent='View removed.';}});select.onchange=()=>{name.value=select.value;remove.disabled=!select.value;};controls.append(select,apply,name,save,remove);root.append(controls,node('p',(station?'Saved for this station and account.':'Saved per account on this device.')+' Applying a view preserves your selection and shows all matching identities.','muted'),status);draw();
 };
})();
