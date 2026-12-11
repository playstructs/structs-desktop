/* Local layout drafts; existing section parameters remain intact. */
(function(){
 'use strict';
 const catalogue=[['Armada roster','armada',{}],['Protected and priority targets','vetoes',{}],['Rivals','grudges',{}],['Power margins','halt',{}],['Substation controls','substation',{id:''}],['Substations','substations',{}],['Provider controls','provider',{id:''}],['Cluster bounties','crewpay',{}],['Proof queue','pow',{}],['Proof tasks','tasks',{}],['Transaction results','results',{}],['Solve performance','solve',{}],['Needs you','next',{}],['War orders','posture',{}],['Defence incidents','incidents',{}],['Raid targets','targets',{}],['Raid observations','raids',{}],['Planet construction','build',{id:''}],['Planet activity','log',{id:''}],['Planet view','planet',{id:''}],['Planet or fleet view','map',{id:''}],['Fleet movement','fleet',{id:'primary'}],['Your guild invitations','guildinbox',{}],['Energy','energy',{}],['Market & agreements','market',{}],['Player agreements','book',{id:'primary'}],['Guild','members',{id:''}],['Transactions','queue',{}],['Replication','replication',{}],['Orders','page',{page:'config:loops'}],['Behaviours','page',{page:'config:profiles'}],['Replicant appearance','page',{page:'config:appearance'}],['Object inspector','inspector',{id:''}],['Watchlist','watchlist',{ids:''}],['Player wallet','wallet',{id:'primary'}],['Cluster','crew',{}],['Network health','health',{}],['Sound controls','sounds',{}],['Energy providers','providers',{}],['Service record','record',{id:'',family:''}],['Hull tally','tally',{id:'',columns:''}],['Send Alpha or tokens','deliver',{to:''}],['Player overview','player',{id:''}],['Buy guild rank','rank',{id:''}],['Watch guild','guild',{id:''}],['Guild token','gt',{id:''}],['Guild banks','banks',{sort:'ratio'}],['Guild settings','guildset',{id:''}],['Guild administrators','guildadmin',{id:''}],['Manage guild members','guildmember',{id:''}]];
 const starters=[
  ['Power trader',['Energy','Market & agreements','Energy providers','Transactions']],
  ['Guild officer',['Needs you','Guild','Your guild invitations','Substations']],
  ['Replicant operator',['Behaviours','Armada roster','Replication','Orders','Replicant appearance']],
  ['Hasher',['Proof queue','Cluster','Cluster bounties','Solve performance']],
  ['Raid leader',['Raid targets','Raid observations','War orders','Defence incidents','Rivals','Protected and priority targets']]
 ];
 function section(label){
  const [title,type,params]=catalogue.find(entry=>entry[0]===label);
  return {id:'section-'+crypto.randomUUID().replaceAll('-',''),title,type,params:{...params},w:1};
 }
 window.ConsoleNewDeck=ctx=>ctx.inspect('New deck',body=>{
  const {node,button}=ctx,choices=node('div',null,'deck-starters');
  function choose(title,labels){
   window.ConsoleDeckEditor({...ctx,initial:{version:0,title,tabs:[],cards:labels.map(section)}});
  }
  for(const [title,labels] of starters){
   const pick=button('',()=>choose(title,labels));
   pick.append(node('strong',title),node('span',labels.join(' · ')));choices.append(pick);
  }
  body.append(choices,button('Start with a blank deck',()=>choose('',[])));
 });
 window.ConsoleDeckEditor=({name,original,initial,services,node,button,inspect,onSaved})=>inspect(original?'Edit deck':'New deck',(body,current)=>{
  let saving=false;
  const draft=JSON.parse(JSON.stringify(original || initial || {version:0,title:'',tabs:[],cards:[]}));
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
  const add=button('Add section',()=>{const draftSection=section(catalogue[Number(choices.value)][0]);if(draft.tabs.length)draftSection.tab=draft.tabs[0].key;draft.cards.push(draftSection);draw();});form.append(addLabel,add);
  window.ConsoleDeckChartPicker?.({host:form,services,node,button,current:()=>current()&&!saving,onAdd:section=>{if(!current()||saving)return;draft.cards.push({...section,id:'section-'+crypto.randomUUID().replaceAll('-',''),...(draft.tabs.length?{tab:draft.tabs[0].key}:{})});draw();}});
  const status=node('p');status.setAttribute('role','status');const save=button('Save deck',()=>{});save.type='submit';save.className='primary';const cancel=button('Cancel',()=>body.closest('dialog').close());const actions=node('div',null,'actions');actions.append(save,cancel);form.append(status,actions);body.append(form);
  function draw(){list.replaceChildren();draft.cards.forEach((card,i)=>{const li=node('li'),label=node('label','Section name'),input=node('input');input.value=card.title || catalogue.find(c=>c[1]===card.type&&(card.type!=='page'||c[2].page===card.params?.page))?.[0] || card.type;input.maxLength=100;input.oninput=()=>{card.title=input.value;};label.append(input);li.append(label);
    if(['inspector','watchlist','book','wallet','fleet','record','tally','player'].includes(card.type)){const key=card.type==='watchlist'?'ids':'id',objectsLabel=node('label',['book','wallet','fleet'].includes(card.type)?'Player ID or primary':key==='id'?'Object ID':'Object IDs, separated by spaces or commas'),objects=node('input');objects.value=card.params?.[key]||(card.type==='book'?'primary':'');objects.placeholder=['book','wallet','fleet'].includes(card.type)?'primary or 1-271':key==='id'?'11-34':'2-34 10-17 11-34';if(['book','wallet','fleet'].includes(card.type))objects.pattern='primary|1-[0-9]{1,9}';if(['record','tally','player'].includes(card.type)){objects.pattern='1-[0-9]{1,9}';objects.placeholder='1-271';objectsLabel.firstChild.textContent='Player ID';}objects.required=true;objects.oninput=()=>{card.params={...card.params,[key]:objects.value};};objectsLabel.append(objects);li.append(objectsLabel);}
    if(card.type==='crewpay'){
      const label=node('label','Contribution room (optional)'),room=node('input');room.value=card.params?.room||'';
      room.oninput=()=>{card.params={...card.params,room:room.value.trim()};};label.append(room);li.append(label);
    }
    if(['raids','targets'].includes(card.type)){
      const targets=card.type==='targets',key=targets?'sort':'scope',label=node('label',targets?'Target sort':'Raid scope'),scope=node('select'),saved=card.params?.[key]||(targets?'score':'');
      const choices=targets?[['score','Raid score'],['ore','Stored ore'],['shield','Weakest shield'],['raid_minutes','Quickest proof']]:[['','All tracked raids'],['live','Live raids'],['ours','Our accounts'],['incoming','Active raids against our accounts'],['outgoing','Active raids by our accounts']];
      if(!choices.some(([value])=>value===saved))choices.push([saved,'Saved: '+saved]);
      for(const [value,text] of choices){const option=node('option',text);option.value=value;scope.append(option);}
      scope.value=saved;scope.onchange=()=>{card.params={...card.params,[key]:scope.value};};label.append(scope);li.append(label);
    }
    if(card.type==='market'){
      const select=node('select'),label=node('label','Offer access'),saved=card.params?.policy||'';
      const choices=[['','All access policies'],['open','Open market'],['guild','All except open market']];
      if(!choices.some(([value])=>value===saved))choices.push([saved,saved+' (saved)']);
      for(const [value,text] of choices){const option=node('option',text);option.value=value;select.append(option);}
      select.value=saved;select.onchange=()=>{card.params={...card.params,policy:select.value};};
      label.append(select);li.append(label);
    }
    if(card.type==='banks'){
      const select=node('select'),label=node('label','Bank sort'),saved=card.params?.sort||'ratio';
      const choices=[['ratio','Alpha per token'],['collateral','Collateral (Alpha)'],['supply','Token supply']];
      if(!choices.some(([value])=>value===saved))choices.push([saved,saved+' (saved)']);
      for(const [value,text] of choices){const option=node('option',text);option.value=value;select.append(option);}
      select.value=saved;select.onchange=()=>{card.params={...card.params,sort:select.value};};
      label.append(select);li.append(label);
    }
    if(['tasks','results'].includes(card.type)){
      const fields=card.type==='tasks'?
        [['type','Proof type',[['','All types'],['MINE','Mine'],['REFINE','Refine'],['BUILD','Build'],['RAID','Raid']]],
         ['status','Proof state',[['','Active proofs'],['running','Running'],['waiting','Waiting'],['completed','Completed']]]]:
        [['outcome','Transaction outcome',[['','All outcomes'],['failed','All failures'],['success','Accepted'],['skipped','Skipped']]]];
      for(const [key,caption,choices] of fields){
        const select=node('select'),label=node('label',caption),saved=card.params?.[key]||'';
        if(!choices.some(([value])=>value===saved))choices.push([saved,saved+' (saved)']);
        for(const [value,text] of choices){const option=node('option',text);option.value=value;select.append(option);}
        select.value=saved;select.onchange=()=>{card.params={...card.params,[key]:select.value};};
        label.append(select);li.append(label);
      }
      if(card.type==='results'){
        const label=node('label','Signer (optional)'),input=node('input');
        input.pattern='1-[0-9]{1,9}';input.placeholder='1-271';input.value=card.params?.signer||'';
        input.oninput=()=>{card.params={...card.params,signer:input.value.trim()};};label.append(input);li.append(label);
      }
    }
    if(card.type==='armada'&&window.ConsoleRosterMetrics){
      for(const [key,caption,choices,initial] of [['role','Roster role',window.ConsoleRosterMetrics.roles,'all'],['sort','Sort by',window.ConsoleRosterMetrics.sorts,'alpha']]){
       const label=node('label',caption),select=node('select');
       const value=card.params?.[key]||initial;
       for(const [id,text] of Object.entries(choices)){const option=node('option',text);option.value=id;select.append(option);}
       if(!Object.hasOwn(choices,value)){const option=node('option',value+' (unavailable)');option.value=value;select.append(option);}
       select.value=value;select.onchange=()=>{card.params={...card.params,[key]:key==='role'&&select.value==='all'?'':select.value};};
       label.append(select);li.append(label);
      }
    }
    if(card.type==='substation'){const label=node('label','Substation ID (optional)'),input=node('input');input.pattern='4-[0-9]{1,9}';input.placeholder='4-12';input.value=card.params?.id||'';input.oninput=()=>{card.params={...card.params,id:input.value};};label.append(input);li.append(label);}
    if(card.type==='provider'){const label=node('label','Provider ID (optional)'),input=node('input');input.pattern='10-[0-9]{1,9}';input.placeholder='10-5';input.value=card.params?.id||'';input.oninput=()=>{card.params={...card.params,id:input.value};};label.append(input);li.append(label);}
    if(['planet','map','log','build'].includes(card.type)){const label=node('label',card.type!=='map'?'Planet ID':'Planet or fleet ID'),input=node('input');input.required=card.type!=='build';input.pattern=card.type!=='map'?'2-[0-9]{1,9}':'(2|9)-[0-9]{1,9}';input.placeholder='2-123';input.value=card.params?.id||'';input.oninput=()=>{card.params={...card.params,id:input.value};};label.append(input);li.append(label);}
    if(['rank','guild','members','gt','guildset','guildadmin','guildmember'].includes(card.type)){const label=node('label',['guild','gt'].includes(card.type)?'Guild ID':'Guild ID (blank uses your current guild)'),input=node('input');input.value=card.params?.id||'';input.placeholder='0-1';input.required=['guild','gt'].includes(card.type);input.pattern='0-[0-9]{1,9}';input.oninput=()=>{card.params={...card.params,id:input.value};};label.append(input);li.append(label);}
    if(card.type==='deliver'){const label=node('label','Recipient player ID (optional)'),input=node('input');input.value=card.params?.to||'';input.placeholder='1-271';input.pattern='1-[0-9]{1,9}';input.oninput=()=>{card.params={...card.params,to:input.value};delete card.params.name;};label.append(input);li.append(label);}
    if(['record','tally'].includes(card.type)){const key=card.type==='record'?'family':'columns',label=node('label',key==='family'?'Achievement section':'Hull columns'),select=node('select');const options=key==='family'?[['','All sections'],...(window.StructsAchievements?.FAMILIES||[]).map(f=>[f.key,f.label])]:[['','All five'],['kills','Kills by this hull'],['destroyed','Enemy hulls destroyed'],['damage','Damage by this hull'],['built,lost','Built and lost']];if(card.params?.[key]&&!options.some(([v])=>v===card.params[key]))options.push([card.params[key],'Saved: '+card.params[key]]);for(const [v,t] of options){const o=node('option',t);o.value=v;select.append(o);}select.value=card.params?.[key]||'';select.onchange=()=>{card.params={...card.params,[key]:select.value};};label.append(select);li.append(label);}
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
