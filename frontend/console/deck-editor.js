/* Local layout drafts; existing section parameters remain intact. */
(function(){
 'use strict';
 const catalogue=[['Energy','energy',{}],['Market & agreements','market',{}],['Guild','members',{}],['Transactions','queue',{}],['Replication','replication',{}],['Orders','page',{page:'config:loops'}]];
 window.ConsoleDeckEditor=({name,original,services,node,button,inspect,onSaved})=>inspect(original?'Edit deck':'New deck',(body,current)=>{
  const draft=JSON.parse(JSON.stringify(original || {version:0,title:'',tabs:[],cards:[]}));
  if(draft.seat){body.append(node('p','Shared-seat decks cannot be edited here.'));return;}
  const form=node('form',null,'deck-editor'),titleLabel=node('label','Deck name'),title=node('input');title.value=draft.title || name || '';title.required=true;title.maxLength=100;titleLabel.append(title);form.append(titleLabel);
  const list=node('ol',null,'deck-edit-sections');form.append(node('h3','Sections'),list);
  const addLabel=node('label','Add section'),choices=node('select');catalogue.forEach(([label],i)=>{const o=node('option',label);o.value=i;choices.append(o);});addLabel.append(choices);
  const add=button('Add section',()=>{const [title,type,params]=catalogue[Number(choices.value)];draft.cards.push({id:'section-'+crypto.randomUUID().replaceAll('-',''),type,title,params:{...params},w:1,...(draft.tabs?.length?{tab:draft.tabs[0].key}:{})});draw();});form.append(addLabel,add);
  const status=node('p');status.setAttribute('role','status');const save=button('Save deck',()=>{});save.type='submit';save.className='primary';const cancel=button('Cancel',()=>body.closest('dialog').close());const actions=node('div',null,'actions');actions.append(save,cancel);form.append(status,actions);body.append(form);
  function draw(){list.replaceChildren();draft.cards.forEach((card,i)=>{const li=node('li'),label=node('label','Section name'),input=node('input');input.value=card.title || catalogue.find(c=>c[1]===card.type)?.[0] || card.type;input.maxLength=100;input.oninput=()=>{card.title=input.value;};label.append(input);li.append(label);
    if(draft.tabs?.length){const tabLabel=node('label','Tab'),tabs=node('select');draft.tabs.forEach(t=>{const o=node('option',t.label || t.key);o.value=t.key;tabs.append(o);});tabs.value=card.tab || draft.tabs[0].key;tabs.onchange=()=>{card.tab=tabs.value;};tabLabel.append(tabs);li.append(tabLabel);}
    const up=button('Move up',()=>move(i,-1)),down=button('Move down',()=>move(i,1)),remove=button('Remove',()=>{draft.cards.splice(i,1);draw();});up.disabled=i===0;down.disabled=i===draft.cards.length-1;for(const b of [up,down,remove])b.setAttribute('aria-label',b.textContent+' '+(card.title || card.type));li.append(up,down,remove);list.append(li);
   });if(!draft.cards.length)list.append(node('li','No sections yet.'));}
  function move(i,delta){const [card]=draft.cards.splice(i,1);draft.cards.splice(i+delta,0,card);draw();list.children[i+delta]?.querySelector('input')?.focus();}
  let saving=false;
  form.onsubmit=async e=>{e.preventDefault();if(saving)return;draft.title=title.value.trim();if(!draft.title){title.focus();return;}saving=true;form.querySelectorAll('input,select,button').forEach(n=>n.disabled=true);status.textContent='Saving deck…';
   try {const saved=await services.saveDeck(name,original,draft);if(!current())return;status.textContent='Deck saved.';onSaved(saved.name);body.closest('dialog').close();}
   catch(error){if(current()){status.textContent='Could not confirm the save. '+String(error.message || error)+' Refresh Decks before trying again.';form.querySelectorAll('button').forEach(b=>b.disabled=true);cancel.disabled=false;}}
  };draw();
 });
})();
