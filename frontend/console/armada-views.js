(function(){
 'use strict';
 const sorts=['name','id','behaviour','state','alpha','ore','charge','stale'];
 const cohortIds=v=>Array.isArray(v.cohorts)?v.cohorts:v.cohort?[v.cohort]:[];
 const validCohorts=v=>v.cohorts===undefined?typeof v.cohort==='string'&&v.cohort.length<=200:
   Array.isArray(v.cohorts)&&v.cohorts.every(id=>typeof id==='string'&&id.length<=200)&&new Set(v.cohorts).size===v.cohorts.length;
  const valid=(v,station)=>v&&(v.assignmentSource==null||['','default','assigned','unknown'].includes(v.assignmentSource))&&(v.ranges==null||window.ConsoleRosterRanges?.valid(v.ranges))&&(v.role==null||['','productive','raider','bait'].includes(v.role))&&(v.productionIds==null||(!station&&Array.isArray(v.productionIds)&&v.productionIds.length>0&&v.productionIds.every(id=>typeof id==='string'&&/^1-\d{1,9}$/.test(id))))&&typeof v.name==='string'&&v.name.length>0&&v.name.length<=60&&typeof v.query==='string'&&validCohorts(v)&&typeof v.status==='string'&&v.status.length<=200&&(v.powerFilter==null||['','confirmed','incomplete'].includes(v.powerFilter))&&(sorts.includes(v.sort)||(station&&v.sort==='shortfall'))&&[20,50,100].includes(v.size);
 const storageKey=(operator,station)=>'structs.console.armada.views.'+operator+(station?'.station.'+station:'');
 function read(operator,station){
  const views=JSON.parse(localStorage.getItem(storageKey(operator,station))||'[]');
  if(!Array.isArray(views)||views.length>50||!views.every(v=>valid(v,station)))throw Error('Saved view data is invalid.');
  return views;
 }
 const settings=(v,station)=>({query:v.query,ranges:v.ranges||{},cohorts:[...cohortIds(v)],role:v.role||'',assignmentSource:v.assignmentSource||'',status:v.status,sort:v.sort,size:v.size,...(station?{powerFilter:v.powerFilter||''}:{})});
 window.ConsoleRosterViewCatalog=operator=>{
  const base=storageKey(operator),stations=[null];
  for(let i=0;i<localStorage.length;i++){
   const key=localStorage.key(i);
   if(key?.startsWith(base+'.station.')){
    const station=key.slice(base.length+9);
    if(/^4-\d{1,9}$/.test(station))stations.push(station);
   }
  }
  return stations.flatMap(station=>read(operator,station).map(v=>({
   name:v.name,station,view:settings(v,station),
   destination:station?'#armada/station/'+station+'/affected':v.productionIds?'#armada/production/'+operator+'/'+v.productionIds.join(','):'#armada'
  })));
 };
 window.ConsoleArmadaViews=({host,node,button,operator,station,snapshot,onApply})=>{
  if(!operator)return;const key=storageKey(operator,station);
  const root=node('details',null,'roster-views'),status=node('p');status.setAttribute('role','status');root.append(node('summary','Saved roster views'));host.append(root);let views;
  try{views=read(operator,station);}catch(e){root.append(node('p','Saved views unavailable. '+String(e.message||e)));return;}
  const controls=node('div',null,'actions'),select=node('select'),name=node('input');select.setAttribute('aria-label','Saved roster view');name.placeholder='View name';name.maxLength=60;name.setAttribute('aria-label','Roster view name');
  function write(next){try{localStorage.setItem(key,JSON.stringify(next));views=next;return true;}catch(e){status.textContent='Could not save views. '+String(e.message||e);return false;}}
  function draw(){const selected=select.value;select.replaceChildren();const none=node('option','Choose a saved view');none.value='';select.append(none);views.forEach(v=>{const o=node('option',v.name);o.value=v.name;select.append(o);});select.value=views.some(v=>v.name===selected)?selected:'';remove.disabled=!select.value;}
  const apply=button('Apply view',()=>{const v=views.find(v=>v.name===select.value);if(v)onApply(settings(v,station),v.productionIds||null);});
  const save=button('Save view',()=>{const title=name.value.trim();if(!title){status.textContent='Enter a view name.';name.focus();return;}const s=snapshot(),v={name:title,...(s.production?{productionIds:[...s.production]}:{}),query:s.query,...(s.ranges&&Object.keys(s.ranges).length?{ranges:s.ranges}:{}),cohorts:[...cohortIds(s)],...(s.role?{role:s.role}:{}),...(s.assignmentSource?{assignmentSource:s.assignmentSource}:{}),status:s.status,sort:s.sort,size:s.size,...(station?{powerFilter:s.powerFilter||''}:{})};if(!valid(v,station)){status.textContent='View settings are invalid.';return;}const exists=views.some(x=>x.name===title);if(!exists&&views.length>=50){status.textContent='Remove a saved view before adding another (50 maximum).';return;}const next=exists?views.map(x=>x.name===title?v:x):[...views,v];if(write(next)){draw();select.value=title;remove.disabled=false;status.textContent=exists?'View updated.':'View saved on this device.';}});
  const remove=button('Remove view',()=>{const title=select.value;if(!title)return;if(write(views.filter(v=>v.name!==title))){name.value='';draw();status.textContent='View removed.';}});select.onchange=()=>{name.value=select.value;remove.disabled=!select.value;};controls.append(select,apply,name,save,remove);root.append(controls,node('p',(station?'Saved for this station and account.':'Saved per account on this device.')+' Switching groups clears the current selection.','muted'),status);draw();
 };
})();
