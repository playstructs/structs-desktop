/* Local layout drafts; existing section parameters remain intact. */
(function(){
 'use strict';
 const catalogue=[['Energy','energy',{}],['Market & agreements','market',{}],['Guild','members',{}],['Transactions','queue',{}],['Replication','replication',{}],['Orders','page',{page:'config:loops'}],['Object inspector','inspector',{id:''}],['Watchlist','watchlist',{ids:''}],['Player wallet','wallet',{id:'primary'}],['Cluster','crew',{}],['Network health','health',{}],['Sound controls','sounds',{}],['Energy providers','providers',{}]];
 window.ConsoleDeckEditor=({name,original,services,node,button,inspect,onSaved})=>inspect(original?'Edit deck':'New deck',(body,current)=>{
  let saving=false;
  const draft=JSON.parse(JSON.stringify(original || {version:0,title:'',tabs:[],cards:[]}));
  if(draft.seat){body.append(node('p','Shared-seat decks cannot be edited here.'));return;}
  const form=node('form',null,'deck-editor'),titleLabel=node('label','Deck name'),title=node('input');title.value=draft.title || name || '';title.required=true;title.maxLength=100;titleLabel.append(title);form.append(titleLabel);
  draft.tabs=draft.tabs || [];
  const tabSettings=node('details',null,'deck-tab-settings'),tabSummary=node('summary','Organize tabs'),tabList=node('ol',null,'deck-edit-sections');tabSettings.append(tabSummary,tabList);
  const newLabel=node('label','New tab name'),newName=node('input');newName.maxLength=60;newLabel.append(newName);
  const addTab=button('Add tab',()=>{const label=newName.value.trim();if(!label){newName.focus();return;}const key='tab-'+crypto.randomUUID().replaceAll('-','').slice(0,28);draft.tabs.push({key,label});if(draft.tabs.length===1)draft.cards.forEach(c=>{if(!c.tab)c.tab=key;});newName.value='';drawTabs();draw();});tabSettings.append(newLabel,addTab);form.append(tabSettings);
  function pinImplicitTabs(){const key=draft.tabs[0]?.key;if(key)draft.cards.forEach(c=>{if(!c.tab)c.tab=key;});}
  function moveTab(index,delta){pinImplicitTabs();const [tab]=draft.tabs.splice(index,1);draft.tabs.splice(index+delta,0,tab);drawTabs();draw();tabList.children[index+delta]?.querySelector('input')?.focus();}
  function drawTabs(){tabList.replaceChildren();draft.tabs.forEach((tab,index)=>{const li=node('li'),label=node('label','Tab name'),input=node('input');input.value=tab.label || tab.key;input.required=true;input.maxLength=60;label.append(input);input.oninput=()=>{tab.label=input.value;draw();};li.append(label);
    const up=button('Move tab up',()=>moveTab(index,-1)),down=button('Move tab down',()=>moveTab(index,1));up.disabled=index===0;down.disabled=index===draft.tabs.length-1;
    const remove=button('Remove tab',()=>{pinImplicitTabs();const affected=draft.cards.filter(c=>c.tab===tab.key),review=node('div',null,'deck-tab-removal');li.append(review);remove.disabled=true;
      const alternatives=draft.tabs.filter(t=>t.key!==tab.key),destination=node('select');alternatives.forEach(t=>{const o=node('option',t.label || t.key);o.value=t.key;destination.append(o);});
      review.append(node('p',affected.length+' sections will be kept'+(alternatives.length?' and moved to the selected tab.':'. This deck will have no tabs.')));
      if(alternatives.length){const target=node('label','Move sections to');target.append(destination);review.append(target);}
      review.append(button('Keep sections and remove tab',()=>{affected.forEach(c=>{if(alternatives.length)c.tab=destination.value;else delete c.tab;});draft.tabs=draft.tabs.filter(t=>t.key!==tab.key);drawTabs();draw();}),button('Cancel removal',()=>{remove.disabled=false;review.remove();}));
    });for(const b of [up,down,remove])b.setAttribute('aria-label',b.textContent+' '+(tab.label || tab.key));li.append(up,down,remove);tabList.append(li);
  });if(!draft.tabs.length)tabList.append(node('li','All sections appear together.'));}
  const list=node('ol',null,'deck-edit-sections');form.append(node('h3','Sections'),list);
  const addLabel=node('label','Add section'),choices=node('select');catalogue.forEach(([label],i)=>{const o=node('option',label);o.value=i;choices.append(o);});addLabel.append(choices);
  const add=button('Add section',()=>{const [title,type,params]=catalogue[Number(choices.value)];draft.cards.push({id:'section-'+crypto.randomUUID().replaceAll('-',''),type,title,params:{...params},w:1,...(draft.tabs?.length?{tab:draft.tabs[0].key}:{})});draw();});form.append(addLabel,add);
  window.ConsoleDeckChartPicker?.({host:form,services,node,button,current:()=>current()&&!saving,onAdd:section=>{if(!current()||saving)return;draft.cards.push({...section,id:'section-'+crypto.randomUUID().replaceAll('-',''),...(draft.tabs.length?{tab:draft.tabs[0].key}:{})});draw();}});
  const status=node('p');status.setAttribute('role','status');const save=button('Save deck',()=>{});save.type='submit';save.className='primary';const cancel=button('Cancel',()=>body.closest('dialog').close());const actions=node('div',null,'actions');actions.append(save,cancel);form.append(status,actions);body.append(form);
  function draw(){list.replaceChildren();draft.cards.forEach((card,i)=>{const li=node('li'),label=node('label','Section name'),input=node('input');input.value=card.title || catalogue.find(c=>c[1]===card.type)?.[0] || card.type;input.maxLength=100;input.oninput=()=>{card.title=input.value;};label.append(input);li.append(label);
    if(['inspector','watchlist','wallet'].includes(card.type)){const key=card.type==='watchlist'?'ids':'id',objectsLabel=node('label',card.type==='wallet'?'Player ID or primary':key==='id'?'Object ID':'Object IDs, separated by spaces or commas'),objects=node('input');objects.value=card.params?.[key]||'';objects.placeholder=card.type==='wallet'?'primary or 1-271':key==='id'?'11-34':'2-34 10-17 11-34';if(card.type==='wallet')objects.pattern='primary|1-[0-9]{1,9}';objects.required=true;objects.oninput=()=>{card.params={...card.params,[key]:objects.value};};objectsLabel.append(objects);li.append(objectsLabel);}
    if(draft.tabs?.length){const tabLabel=node('label','Tab'),tabs=node('select');draft.tabs.forEach(t=>{const o=node('option',t.label || t.key);o.value=t.key;tabs.append(o);});tabs.value=card.tab || draft.tabs[0].key;tabs.onchange=()=>{card.tab=tabs.value;};tabLabel.append(tabs);li.append(tabLabel);}
    const up=button('Move up',()=>move(i,-1)),down=button('Move down',()=>move(i,1)),remove=button('Remove',()=>{draft.cards.splice(i,1);draw();});up.disabled=i===0;down.disabled=i===draft.cards.length-1;for(const b of [up,down,remove])b.setAttribute('aria-label',b.textContent+' '+(card.title || card.type));li.append(up,down,remove);list.append(li);
   });if(!draft.cards.length)list.append(node('li','No sections yet.'));}
  function move(i,delta){const [card]=draft.cards.splice(i,1);draft.cards.splice(i+delta,0,card);draw();list.children[i+delta]?.querySelector('input')?.focus();}
  form.onsubmit=async e=>{e.preventDefault();if(saving||!form.reportValidity())return;draft.title=title.value.trim();if(!draft.title){title.focus();return;}saving=true;form.querySelectorAll('input,select,button').forEach(n=>n.disabled=true);status.textContent='Saving deck…';
   try {const saved=await services.saveDeck(name,original,draft);if(!current())return;status.textContent='Deck saved.';onSaved(saved.name);body.closest('dialog').close();}
   catch(error){if(current()){status.textContent='Could not confirm the save. '+String(error.message || error)+' Refresh Decks before trying again.';form.querySelectorAll('button').forEach(b=>b.disabled=true);cancel.disabled=false;}}
  };drawTabs();draw();
 });
})();
