(function(){
 'use strict';
 const fields=[['enabled','Harvest enabled','checkbox'],['difficulty_threshold','Mine / refine at difficulty ≤','number'],['interval_secs','Scan interval · seconds','number'],['refine','Refine stored ore','checkbox'],['include_primary','Include my primary player','checkbox'],['auto_explore','Explore when a Replicant’s planet is mined out','checkbox']];
 window.ConsoleOrderSettings=({host,order,operator,services,node,button,current})=>{
  if(order.id!=='harvest')return;
  const root=node('section',null,'order-settings'),status=node('p'),body=node('div');status.setAttribute('role','status');root.append(node('h3','Harvest settings'),status,body);host.append(root);let before,draft,busy=false,previous=null;
  const active=()=>current()&&root.isConnected;
  function draw(){body.replaceChildren();const form=node('form'),inputs=node('fieldset'),review=node('section');inputs.disabled=busy;inputs.append(node('legend','Mining and refining'));
   for(const [key,label,type] of fields){const wrap=node('label',label),input=node('input');input.type=type;input.name=key;if(key==='enabled'&&order.hold)input.disabled=true;input.setAttribute('aria-label',label);if(type==='checkbox'){wrap.className='engine-toggle';input.checked=draft[key];wrap.prepend(input);}else{input.value=draft[key];input.required=true;input.min=key==='interval_secs'?'60':'1';if(key==='difficulty_threshold')input.max='64';input.step='1';wrap.append(input);}input.oninput=()=>{draft[key]=type==='checkbox'?input.checked:input.valueAsNumber;preview();};inputs.append(wrap);}
   form.append(inputs,review);body.append(form,node('p','A held Order must be resumed before changing its enabled setting. Higher difficulty starts proofs earlier and requires more hashing.','muted'));
   const save=button('Save Harvest settings',()=>{});save.type='submit';
   function preview(){review.replaceChildren();const changed=fields.filter(([key])=>draft[key]!==before[key]);if(changed.length){review.append(node('h4','Changes'));for(const [key,label] of changed)review.append(node('p',label+': '+format(before[key])+' → '+format(draft[key])));if(draft.auto_explore)review.append(node('p','Exploring a mined-out planet destroys its existing Structs. Rebuilding depends on Build settings.'));if(draft.include_primary)review.append(node('p','Mining and refining will also apply to your primary player.'));}save.disabled=busy||!changed.length;review.append(save);}
   form.onsubmit=async event=>{event.preventDefault();if(busy||save.disabled||!form.reportValidity()||!active())return;busy=true;draw();status.textContent='Saving Harvest settings…';try{const result=await services.saveHarvestSettings(operator,before,draft,active);if(!active())return;previous=before;before=result;draft={...result};status.textContent='Harvest settings saved.';}catch(error){if(active())status.textContent=String(error.message||error);}finally{busy=false;if(active())draw();}};
   if(previous){const restore=button('Review previous settings',()=>{draft={...before};for(const [key] of fields)draft[key]=previous[key];draw();});restore.disabled=busy;body.append(restore);}preview();
  }
  function format(value){return typeof value==='boolean'?(value?'On':'Off'):String(value);}
  async function load(){status.textContent='Reading Harvest settings…';try{const result=await services.harvestSettings();if(!active())return;before=result;draft={...result};draw();status.textContent='';}catch(error){if(active()){status.textContent=String(error.message||error);body.replaceChildren(button('Retry Harvest settings',load));}}}load();
 };
})();
