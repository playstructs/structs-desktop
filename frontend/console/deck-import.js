(function(){
 'use strict';
 window.ConsoleDeckImport=({services,node,button,inspect,facts,onSaved,onOpen,initialCode})=>inspect('Open Deck code',(body,current)=>{
  const form=node('form',null,'deck-editor'),label=node('label','Deck code'),input=node('input');input.placeholder='DECK 2345-6789-ABCD';input.required=true;input.value=initialCode || '';label.append(input);const read=button('Preview deck',()=>{});read.type='submit';const status=node('p'),preview=node('section');status.setAttribute('role','status');form.append(label,read);body.append(form,status,preview);let generation=0;
  input.oninput=()=>{++generation;preview.replaceChildren();status.textContent='';read.disabled=false;};
  form.onsubmit=async e=>{e.preventDefault();const serial=++generation;preview.replaceChildren();status.textContent='Reading shared deck…';read.disabled=true;
   try{const record=await services.importDeck(input.value);if(!current()||serial!==generation)return;status.textContent='';facts(preview,[['Deck',record.title],['Shared by',record.from?.name || record.from?.player],['Reads',record.seat?.kind==='owner'?(record.seat.name || record.seat.owner):'Your account'],['Permission',record.seat?.can_hold?'Can hold owner’s Orders':'No control granted'],['Sections',record.cards.length]]);
    if(record.seat?.kind==='owner')preview.append(node('p','Owner-seat sections are not yet available in this interface. The saved deck will retain its owner and permissions.'));
    const sections=node('ul');record.cards.forEach(c=>sections.append(node('li',c.title || c.type)));preview.append(sections);const settings=node('details'),raw=node('pre');settings.append(node('summary','Section settings'));raw.textContent=JSON.stringify(record.cards,null,2);settings.append(raw);preview.append(settings);
    let saving=false;const save=button('Add to my decks',async()=>{if(saving)return;saving=true;save.disabled=true;input.disabled=read.disabled=true;status.textContent='Saving deck…';try{const value=await services.acceptDeck(record);if(!current()||serial!==generation)return;onSaved(value.name);body.closest('dialog').close();}catch(error){if(current()&&serial===generation)status.textContent='Could not confirm the save. '+String(error.message || error)+' Close this view and refresh Decks before trying again.';}});save.className='primary';preview.append(save);if(onOpen)preview.append(button('Open once',()=>{if(saving)return;onOpen(record);body.closest('dialog').close();}));
   }catch(error){if(current()&&serial===generation)status.textContent=String(error.message || error);}finally{if(current()&&serial===generation&&!input.disabled)read.disabled=false;}
  };
 });
})();
