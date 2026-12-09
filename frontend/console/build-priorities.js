/* Ordered build editor shared by new Behaviour surfaces. Catalogue owns type choices. */
window.ConsoleBuildPriorities = function ({node,button,draft,catalog,slots}) {
  const root=node('section',null,'build-editor');
  const heading=node('h3','Build priorities');root.append(heading,node('p','Build from the top of this list first. Quantities are the total to maintain in each location.','muted'));
  const list=node('ol',null,'build-list'),status=node('p');status.setAttribute('role','status');root.append(list,status);
  const choices=(catalog || []).flatMap(type=>(type.ambits || []).map(ambit=>({type_name:type.name,target:type.target,ambit,one:type.one_per_player})));
  const addRow=node('div',null,'build-add'),pick=node('select');pick.setAttribute('aria-label','Struct and location to add');
  choices.forEach((choice,index)=>{const option=node('option',choice.type_name+' · '+choice.target+' / '+choice.ambit);option.value=index;pick.append(option);});
  const add=button('Add build priority',()=>{const choice=choices[Number(pick.value)];if(!choice)return;
    if(draft.loadout.some(r=>r.type_name===choice.type_name && r.target===choice.target && r.ambit===choice.ambit)){status.textContent='This build is already listed. Change its quantity or priority.';return;}
    draft.loadout.push({type_name:choice.type_name,target:choice.target,ambit:choice.ambit,want:1});paint(draft.loadout.length-1,'quantity');
  });add.disabled=!choices.length;pick.disabled=!choices.length;addRow.append(pick,add);root.append(addRow);
  if(!choices.length)root.append(node('p','Struct catalogue unavailable. Existing priorities are retained; adding builds needs a catalogue read.','muted'));
  draft.loadout=draft.loadout || [];
  function paint(focusIndex,action) {
    list.replaceChildren();status.textContent='';
    draft.loadout.forEach((row,index)=>{
      const item=node('li'),title=node('div',null,'build-title');item.append(node('span',String(index+1),'build-position'));item.setAttribute('aria-label','Priority '+(index+1)+': '+row.type_name);title.append(node('strong',row.type_name),node('small',row.target+' / '+row.ambit));item.append(title);
      const qtyLabel=node('label','Maintain'),qty=node('input');qty.type='number';qty.min='1';qty.step='1';qty.required=true;qty.value=row.want;qty.dataset.action='quantity';qty.setAttribute('aria-label','Maintain '+row.type_name+' in '+row.target+' / '+row.ambit);
      const type=(catalog || []).find(t=>t.name===row.type_name);if(type?.one_per_player)qty.max='1';else if(Number.isInteger(slots) && slots>0)qty.max=slots;
      qty.oninput=()=>{row.want=qty.value===''?null:Number(qty.value);showTotals();};qtyLabel.append(qty);item.append(qtyLabel);
      const controls=node('div',null,'build-row-actions');
      function move(direction){const to=index+direction;[draft.loadout[index],draft.loadout[to]]=[draft.loadout[to],draft.loadout[index]];paint(to,direction<0?'up':'down');}
      const up=button('Up',()=>move(-1)),down=button('Down',()=>move(1)),remove=button('Remove',()=>{draft.loadout.splice(index,1);paint(Math.min(index,draft.loadout.length-1),'quantity');if(!draft.loadout.length)add.focus();});
      up.disabled=index===0;down.disabled=index===draft.loadout.length-1;
      [[up,'up'],[down,'down'],[remove,'remove']].forEach(([control,key])=>{control.dataset.action=key;control.setAttribute('aria-label',key==='remove'?'Remove '+row.type_name:'Move '+row.type_name+' '+key);controls.append(control);});item.append(controls);list.append(item);
    });
    showTotals();
    if(focusIndex>=0){let control=list.children[focusIndex]?.querySelector('[data-action="'+action+'"]');if(control?.disabled)control=list.children[focusIndex]?.querySelector('input');control?.focus();}
  }
  function showTotals(){
    const totals={};draft.loadout.forEach(r=>{const key=r.target+' / '+r.ambit;totals[key]=(totals[key] || 0)+(Number(r.want) || 0);});
    const over=Object.entries(totals).filter(([,count])=>Number.isInteger(slots) && count>slots);
    status.textContent=over.length?over.map(([key,count])=>key+': '+count+' requested / '+slots+' slots').join(' · '):!draft.loadout.length?'Add at least one build priority.':Object.entries(totals).map(([key,count])=>key+': '+count+(Number.isInteger(slots)?' / '+slots+' slots':' requested')).join(' · ');
    pick.setCustomValidity(over.length?'Build quantities exceed the available slots.':!draft.loadout.length?'Add at least one build priority.':'');
    // A disabled catalogue picker does not participate in validation.
    root.dataset.invalid=String(!!over.length || !draft.loadout.length);
  }
  paint();return root;
};
