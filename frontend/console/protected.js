(function(){
 'use strict';
 const groups=[
  ['player','Protected players','The Raid Order skips these players.'],
  ['allied','Allied guilds','Raid and Patrol skip members of allied and partner guilds.'],
  ['priority','Priority guilds','These weights affect how the Raid Order ranks eligible targets.']
 ];
 const valid=(kind,id)=>typeof id==='string'&&(kind==='player'?/^1-\d{1,9}$/:/^0-\d{1,9}$/).test(id);
 window.ConsoleProtectedLists=({host,services,node,button,current,title='Protected and priority targets'})=>{
  const root=node('section',null,'raid-target-rules'),heading=node('h3',title),tabs=node('div',null,'actions');
  const find=node('input'),actions=node('div',null,'actions'),description=node('p'),status=node('p'),entries=node('ul'),editor=node('section');
  let data=null,kind='player',busy=false,revision=0,timer;
  const active=()=>current()&&root.isConnected;
  function idle(){return active()&&!busy&&!document.hidden&&!editor.childElementCount&&!root.contains(document.activeElement)&&!root.closest('details:not([open])');}
  async function observe(){
   if(!active())return;
   if(idle()){
    const readRevision=revision;
    try{
     const result=await services.combatRelationships();
     if(readRevision===revision&&idle()){
      const next=window.ConsoleTargetLists(result);
      if(JSON.stringify(data)!==JSON.stringify(next)){data=next;draw();lock(false);}
     }
    }catch(error){if(readRevision===revision&&idle())status.textContent='Refresh unavailable. '+String(error.message||error);}
   }
   if(active())timer=setTimeout(observe,60000);
  }
  host.consoleCleanup=()=>{clearTimeout(timer);revision++;};
  const refresh=button('Refresh lists',load),add=button('Add player',()=>edit(null));
  find.type='search';find.placeholder='Find an ID or name';find.setAttribute('aria-label','Filter target list');find.oninput=drawRows;
  status.setAttribute('role','status');tabs.setAttribute('role','group');tabs.setAttribute('aria-label','Raid target lists');
  actions.append(find,add,refresh);root.append(heading,tabs,description,actions,status,editor,entries);host.append(root);
  for(const [key,label] of groups){
   const tab=button(label,()=>{if(busy)return;kind=key;editor.replaceChildren();find.value='';status.textContent='';draw();});
   tab.dataset.kind=key;tabs.append(tab);
  }
  function lock(on){busy=on;root.querySelectorAll('button,input,select').forEach(el=>{el.disabled=on;});add.disabled=on||!data;}
  function draw(){
   for(const [key,label,copy] of groups){
    const tab=tabs.querySelector('[data-kind="'+key+'"]');
    tab.textContent=label+(data?' · '+data[key].length:'');tab.setAttribute('aria-pressed',String(key===kind));
    if(key===kind){description.textContent=copy;entries.setAttribute('aria-label',label);}
   }
   add.textContent=kind==='player'?'Protect player':kind==='priority'?'Add priority guild':'Set guild standing';
   drawRows();
  }
  function drawRows(){
   entries.replaceChildren();if(!data)return;
   const query=find.value.trim().toLowerCase();
   const shown=data[kind].filter(r=>[r.id,r.label].some(v=>v?.toLowerCase().includes(query)));
   if(!shown.length){entries.append(node('li',query?'No matches.':'No entries in this list.'));return;}
   for(const row of shown){
    const li=node('li'),link=node('a',row.label?row.label+' · '+row.id:row.id);
    link.href=kind==='player'?'#lab/lookup/object/'+row.id:'#guild/'+row.id+'/diplomacy';li.append(link);
    if(kind==='allied'){li.append(node('span',row.partner?'Partner':'Ally'));}
    else{
     if(kind==='priority'){
      const ally=data.allied.find(a=>a.id===row.id);
      if(ally)li.append(node('span',(ally.partner?'Partner':'Ally')+' · excluded from raids'));
      li.append(node('span','Weight '+row.weight),button('Edit weight',()=>edit(row)));
     }
     const remove=button('Remove',()=>review(row.id,row,null));remove.setAttribute('aria-label','Remove '+row.id);li.append(remove);
    }
    entries.append(li);
   }
  }
  function focusEditor(){editor.tabIndex=-1;editor.focus();}
  function cancel(){editor.replaceChildren();add.focus();}
  function edit(row){
   if(!active()||busy||!data)return;
   const form=node('form',null,'actions'),id=node('input'),idLabel=node('label',kind==='player'?'Player ID':'Guild ID');
   id.required=true;id.pattern=kind==='player'?'1-[0-9]{1,9}':'0-[0-9]{1,9}';id.value=row?.id||'';id.readOnly=!!row;idLabel.append(id);form.append(idLabel);
   const weight=node('input');
   if(kind==='priority'){
    const label=node('label','Priority weight (0–10)');weight.type='number';weight.min='0';weight.max='10';weight.step='any';weight.required=true;
    weight.value=String(row?.weight??1);label.append(weight);form.append(label);
   }
   const next=button(kind==='allied'?'Open guild diplomacy':'Review change',()=>{});next.type='submit';
   form.append(next,button('Cancel',cancel));editor.replaceChildren(form);
   form.onsubmit=e=>{
    e.preventDefault();if(!form.reportValidity()||busy||!active()||!form.isConnected)return;
    if(kind==='allied'){location.hash='#guild/'+id.value+'/diplomacy';return;}
    const old=data[kind].find(r=>r.id===id.value),value=kind==='player'?true:weight.valueAsNumber;
    if(old&&(kind==='player'||value===old.weight)){status.textContent=id.value+' already has this setting.';return;}
    review(id.value,old,value);
   };
   (row?weight:id).focus();
  }
  function review(id,old,next){
   if(!active()||busy||!valid(kind,id))return;
   const group=kind,expected=group==='player'?!!old:old?.weight??null;
   const change=next===null?(group==='player'?'Remove player protection':'Remove guild priority'):group==='player'?'Protect player':old?'Change priority weight':'Prioritize guild';
   const detail=group==='player'?(next?'Raid will skip this player.':'Raid may select this player if other rules allow it.'):
    'Priority weight: '+(expected??'None')+' → '+(next??'None')+'.';
   const save=button(change,async()=>{
    if(busy||!active()||!save.isConnected)return;
    revision++;lock(true);status.textContent='Saving target list…';
    try{
     const saved=await services.saveTargetRule({kind:group,id,expected,next},()=>active()&&save.isConnected);
     if(!active())return;data=saved;editor.replaceChildren();draw();status.textContent='Saved · '+id;lock(false);add.focus();
    }catch(error){if(active()){editor.replaceChildren();status.textContent=String(error.message||error);}}
    finally{if(active())lock(false);}
   });
   editor.replaceChildren(node('h4',change+' · '+id),node('p',detail),save,button('Cancel',cancel));focusEditor();
  }
  async function load(){
   if(busy)return;revision++;
   editor.replaceChildren();lock(true);status.textContent='Reading local combat lists…';
   try{const result=await services.combatRelationships();if(!active())return;data=window.ConsoleTargetLists(result);status.textContent='';}
   catch(error){if(active()){data=null;status.textContent=String(error.message||error);}}
   finally{if(active()){draw();lock(false);}}
  }
  draw();load();timer=setTimeout(observe,60000);
 };
})();
