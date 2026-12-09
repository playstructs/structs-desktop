/* Role appearance uses the existing native restyle operation. */
(function(){
 'use strict';
 const parts=['background','arms','body','neck','head'],roles={productive:'Productive',bait:'Bait',raider:'Raider'};
 window.ConsoleAppearance=({services,inspect,node,button,facts,operator})=>inspect('Replicant appearance',async(body,current)=>{
  const status=node('p','Reading appearance settings…');status.setAttribute('role','status');body.append(status);
  try{
   const source=await services.appearance();if(!current())return;
   if(!source?.config||parts.some(p=>source.part_counts?.[p]!==window.StructsPfp.PFP_PART_COUNTS[p]))throw Error('Portrait inventory is unavailable or does not match the installed artwork.');
   status.textContent='Choose a shared look for a managed role. This applies to its current Replicants and future Replicants created in that role.';
   const role=node('select');role.setAttribute('aria-label','Appearance role');Object.entries(roles).filter(([id])=>source.config[id]).forEach(([id,name])=>{const o=node('option',name);o.value=id;role.append(o);});body.append(role);
   const editor=node('div',null,'appearance-editor'),review=node('section');body.append(editor,review);let draft,busy=false;
   function draw(){
    editor.replaceChildren();review.replaceChildren();draft={...source.config[role.value]};
    const preview=node('div',null,'appearance-preview'),fields=node('div',null,'appearance-fields');editor.append(preview,fields);
    const paint=()=>{preview.replaceChildren(window.ConsolePortrait(node,Object.fromEntries(parts.map(p=>[p,draft[p]??1]))),node('p','Illustration only. Varied layers keep a stable, individual choice for each Replicant.','muted'));};
    parts.forEach(part=>{const label=node('label',part[0].toUpperCase()+part.slice(1)),select=node('select');select.setAttribute('aria-label',part);const varying=node('option','Vary by Replicant');varying.value='';select.append(varying);for(let i=1;i<=source.part_counts[part];i++){const o=node('option',String(i));o.value=i;select.append(o);}select.value=draft[part]??'';select.onchange=()=>{draft[part]=select.value===''?null:Number(select.value);review.replaceChildren();paint();};label.append(select);fields.append(label);});paint();
    fields.append(button('Review appearance',()=>{
     review.replaceChildren(node('h3','Apply '+roles[role.value]+' appearance'));
     const chosenRole=role.value,config={...draft};facts(review,parts.map(p=>[p[0].toUpperCase()+p.slice(1),config[p]??'Vary by Replicant']));
     review.append(node('p','This saves the role’s look and submits portrait updates for every current Replicant in that role. It does not use the roster selection. Completion and failures appear in recorded activity.'));
     const apply=button('Apply role appearance',async()=>{if(busy)return;busy=true;apply.disabled=true;role.disabled=true;fields.querySelectorAll('button,select').forEach(n=>n.disabled=true);status.textContent='Submitting appearance…';try{const result=await services.saveAppearance({operator,role:chosenRole,before:source.config[chosenRole],config},current);if(!current())return;source.config[chosenRole]=result.config;status.textContent='Appearance saved; '+result.restyling+' portrait updates started. Refresh Armada after checking activity for failures.';review.replaceChildren();}catch(e){if(current())status.textContent='Appearance could not be confirmed. '+String(e.message||e);}finally{busy=false;if(current()){role.disabled=false;draw();}}},'primary');review.append(apply);
    }));
   }
   role.onchange=draw;draw();
  }catch(e){if(current())status.textContent='Appearance unavailable. '+String(e.message||e);}
 });
})();
