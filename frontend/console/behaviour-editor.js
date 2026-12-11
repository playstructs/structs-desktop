/* Behaviour editing uses the same inspector and controls as the new roster. */
window.ConsoleBehaviourEditor = function (ctx) {
  'use strict';
  const {services,inspect,node,button,facts,profileId,operator}=ctx;
  const rules=[['raids','Raid other players'],['refines','Run refineries'],['explore_when_drained_only','Explore only after the planet and stored ore are drained'],['sweeps_alpha','Sweep Alpha to the primary player'],['auto_defends','Maintain automated defence']];
  inspect('Edit Behaviour',async(body,current)=>{
    const status=node('p','Reading Behaviour…');status.setAttribute('role','status');body.append(status);
    let original,draft,assigned=0,attempted=false,catalog=[],slots;
    try {
      const data=await services.profiles();if(!current())return;
      catalog=Array.isArray(data.catalog)?data.catalog:[];slots=data.slots_per_ambit;
      original=data?.profiles?.find(p=>p.id===profileId);
      if(!original?.document)throw new Error('The complete Behaviour document is unavailable.');
      draft=JSON.parse(JSON.stringify(original.document));assigned=data.assigned?.[profileId] || 0;
      if(original.builtin){draft.id='';draft.label=original.label+' copy';}
      status.textContent='';edit();
    }catch(e){if(current())status.textContent=String(e.message || e);}
    function edit() {
      body.replaceChildren();
      body.append(node('p',original.builtin?'Create an editable copy of '+original.label+'. Existing Replicants keep their assignments.':assigned+' Replicants are explicitly assigned to this Behaviour. Saving changes their activity rules.','muted'));
      const form=node('form',null,'behaviour-form');body.append(form);
      function field(title,key) {const label=node('label',title),input=node('input');input.value=draft[key];input.required=true;if(key==='id')input.pattern='[A-Za-z0-9_-]+';input.disabled=key==='id' && !original.builtin;input.oninput=()=>draft[key]=input.value;label.append(input);form.append(label);}
      field('Behaviour name','label');field('Behaviour ID','id');
      const group=node('fieldset');group.append(node('legend','Activity rules'));
      rules.forEach(([key,title])=>{const label=node('label'),check=node('input');check.type='checkbox';check.checked=draft.capabilities?.[key]===true;check.onchange=()=>{draft.capabilities={...draft.capabilities,[key]:check.checked};};label.append(check,document.createTextNode(title));group.append(label);});form.append(group);
      const temperament=window.ConsoleTemperament({node,draft});form.append(temperament);
      const builds=window.ConsoleBuildPriorities({node,button,draft,catalog,slots});form.append(builds);
      const defence=window.ConsoleDefence({node,button,draft,catalog,slots});form.append(defence);
      form.append(node('p','Appearance is preserved.','muted'));
      const review=button('Review changes',()=>{},'primary');review.type='submit';form.append(review);
      form.onsubmit=e=>{e.preventDefault();if(form.reportValidity() && builds.dataset.invalid!=='true' && temperament.dataset.invalid!=='true' && defence.dataset.invalid!=='true')reviewChanges();};
    }
    function reviewChanges() {
      body.replaceChildren(node('h3',original.builtin?'Create Behaviour':'Review Behaviour changes'));
      const changes=[];for(const key of ['id','label'])if(draft[key]!==original.document[key])changes.push([key==='id'?'Behaviour ID':'Name',original.document[key],draft[key]]);
      rules.forEach(([key,label])=>{if(draft.capabilities?.[key]!==original.document.capabilities?.[key])changes.push([label,original.document.capabilities?.[key]?'On':'Off',draft.capabilities?.[key]?'On':'Off']);});
      [['temperament','temperature','Choice variation',1],['temperament','mistake_rate','Mistake chance (%)',100],['temperament','hesitate_min_ms','Minimum delay (ms)',1],['temperament','hesitate_max_ms','Maximum delay (ms)',1],['limits','temperature_max','Maximum choice variation',1],['limits','mistake_rate_max','Maximum mistake chance (%)',100]].forEach(([section,key,label,scale])=>{
        const before=original.document[section]?.[key],after=draft[section]?.[key];
        if(before!==after)changes.push([label,before==null?'Not recorded':String(before*scale),after==null?'Not recorded':String(after*scale)]);
      });
      if(JSON.stringify(draft.loadout)!==JSON.stringify(original.document.loadout)) {
        const describe=rows=>(rows || []).map((r,i)=>(i+1)+'. '+r.want+' '+r.type_name+' · '+r.target+' / '+r.ambit).join('\n');
        changes.push(['Build priority order',describe(original.document.loadout),describe(draft.loadout)]);
      }
      [['guards_on_primary','Guards on primary target'],['guards_on_blocker','Guards on its blocker']].forEach(([key,label])=>{
        const before=original.document.defence?.[key],after=draft.defence?.[key];if(before!==after)changes.push([label,before??'Not recorded',after??'Not recorded']);
      });
      if(JSON.stringify(draft.defence?.protect)!==JSON.stringify(original.document.defence?.protect)) {
        const describe=rows=>(rows || []).map((r,i)=>{const e=typeof r==='string'?{type_name:r,weight:1,by:[]}:r;return (i+1)+'. '+e.type_name+' · weight '+(e.weight??1)+' · '+(e.by?.length?e.by.join(', '):'any eligible defender');}).join('\n');
        changes.push(['Defence priority order',describe(original.document.defence?.protect),describe(draft.defence?.protect)]);
      }
      if(!changes.length){body.append(node('p','No changes to save.'),button('Back to editing',edit));return;}
      const wrap=node('div',null,'table-scroll'),table=node('table'),head=node('thead'),tr=node('tr');['Setting','Before','After'].forEach(text=>{const th=node('th',text);th.scope='col';tr.append(th);});head.append(tr);table.append(head);const rows=node('tbody');changes.forEach(change=>{const row=node('tr');change.forEach(value=>row.append(node('td',value,'change-value')));rows.append(row);});table.append(rows);wrap.append(table);body.append(wrap);
      facts(body,[['Acting account',operator],['Existing assignments',original.builtin?'Unchanged':assigned],['Replication weight',draft.replication_weight]]);
      const message=node('p');message.setAttribute('role','status');body.append(message);
      const actions=node('div',null,'actions'),back=button('Back to editing',edit),save=button(original.builtin?'Create Behaviour':'Save Behaviour',async()=>{
        if(attempted)return;attempted=true;save.disabled=true;back.disabled=true;message.textContent='Saving Behaviour…';
        try {
          await services.saveProfile(original,JSON.parse(JSON.stringify(draft)),operator);
          if(!current())return;
          message.textContent='Saved '+draft.label+'.';
          const reopen=button('Inspect saved Behaviour',()=>window.ConsoleBehaviourInspection({...ctx,profileId:draft.id}));
          actions.replaceChildren(reopen);
          reopen.focus();
        }
        catch(e){if(current())message.textContent=String(e.message || e)+' Your draft remains visible. Refresh Behaviours before another save.';}
      },'primary');actions.append(back,save);body.append(actions);
    }
  });
};
