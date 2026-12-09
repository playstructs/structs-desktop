/* Ordered protection targets; native defence rules still choose eligible defenders. */
window.ConsoleDefence = function ({node,button,draft,catalog,slots}) {
  const root=node('section',null,'defence-editor');root.append(node('h3','Defence priorities'));
  if(!draft.defence || !Array.isArray(draft.defence.protect)){root.append(node('p','Defence settings were not returned. Existing settings will be preserved.','muted'));return root;}
  const defence=draft.defence,names=[...new Set((catalog || []).map(t=>t.name))];
  const typeName=e=>typeof e==='string'?e:e.type_name;
  function editable(index) {if(typeof defence.protect[index]==='string')defence.protect[index]={type_name:defence.protect[index],weight:1,by:[]};return defence.protect[index];}
  root.append(node('p','The first surviving target gets the primary blocker. Weights guide how the remaining eligible defenders are distributed.','muted'));
  const guards=node('div',null,'temperament-grid');
  [['guards_on_primary','Guards on primary target'],['guards_on_blocker','Guards on its blocker']].forEach(([key,title])=>{const label=node('label',title),input=node('input');input.type='number';input.min=0;input.step=1;input.required=true;input.value=defence[key]??'';input.dataset.field=key;if(Number.isInteger(slots))input.max=slots*4;input.oninput=()=>defence[key]=input.value===''?null:Number(input.value);label.append(input);guards.append(label);});root.append(guards);
  const list=node('ol',null,'defence-list'),status=node('p');status.setAttribute('role','status');root.append(list,status);
  const addRow=node('div',null,'build-add'),pick=node('select');pick.setAttribute('aria-label','Protection target to add');names.forEach(name=>{const o=node('option',name);o.value=name;pick.append(o);});
  const add=button('Add protection target',()=>{if(!pick.value)return;if(defence.protect.some(e=>typeName(e)===pick.value)){status.textContent='This target is already listed.';return;}defence.protect.push(pick.value);paint(defence.protect.length-1,'weight');});pick.disabled=add.disabled=!names.length;addRow.append(pick,add);root.append(addRow);
  if(!names.length)root.append(node('p','Struct catalogue unavailable. Existing targets and defender choices are retained.','muted'));
  function paint(focusIndex,action) {
    list.replaceChildren();root.dataset.invalid=String(!defence.protect.length);status.textContent=defence.protect.length?'':'Add at least one protection target.';
    defence.protect.forEach((entry,index)=>{
      const item=node('li'),line=node('div',null,'defence-line'),name=typeName(entry);line.append(node('span',String(index+1),'build-position'),node('strong',name));
      const label=node('label','Weight'),weight=node('input');weight.type='number';weight.min=0;weight.max=100;weight.step='any';weight.required=true;weight.value=typeof entry==='string'?1:entry.weight??1;weight.dataset.action='weight';weight.setAttribute('aria-label','Defence weight for '+name);weight.oninput=()=>editable(index).weight=weight.value===''?null:Number(weight.value);label.append(weight);line.append(label);
      const actions=node('div',null,'build-row-actions');
      function move(delta){const to=index+delta;[defence.protect[index],defence.protect[to]]=[defence.protect[to],defence.protect[index]];paint(to,delta<0?'up':'down');}
      const up=button('Up',()=>move(-1)),down=button('Down',()=>move(1)),remove=button('Remove',()=>{defence.protect.splice(index,1);paint(Math.min(index,defence.protect.length-1),'weight');if(!defence.protect.length)add.focus();});up.disabled=index===0;down.disabled=index===defence.protect.length-1;
      [[up,'up'],[down,'down'],[remove,'remove']].forEach(([control,key])=>{control.dataset.action=key;control.setAttribute('aria-label',key==='remove'?'Remove protection for '+name:'Move protection for '+name+' '+key);actions.append(control);});line.append(actions);item.append(line);
      const allowed=typeof entry==='string'?[]:entry.by || [],details=node('details'),summary=node('summary');details.append(summary);const choices=node('div',null,'defender-choices');details.append(choices);
      const currentNames=[...new Set([...names,...allowed])];
      function summaryText(){const selected=typeof defence.protect[index]==='string'?[]:defence.protect[index].by || [];summary.textContent=selected.length?'Defenders: '+selected.join(', '):'Defenders: any eligible type';}
      currentNames.forEach(type=>{const label=node('label'),check=node('input');check.type='checkbox';check.checked=allowed.includes(type);check.onchange=()=>{const row=editable(index),by=new Set(row.by || []);check.checked?by.add(type):by.delete(type);row.by=[...by];summaryText();};label.append(check,document.createTextNode(type));choices.append(label);});
      details.append(node('p','No selected types means any eligible defender.','muted'));summaryText();item.append(details);list.append(item);
    });
    if(focusIndex>=0){let control=list.children[focusIndex]?.querySelector('[data-action="'+action+'"]');if(control?.disabled)control=list.children[focusIndex]?.querySelector('input');control?.focus();}
  }
  paint();return root;
};
