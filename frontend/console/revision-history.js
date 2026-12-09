/* Native revision review. Changes are conditional; the service decides what applies. */
(function(){
  'use strict';
  const value=v=>v===null || v===undefined?'Not set':typeof v==='object'?JSON.stringify(v):String(v);
  window.ConsoleRevisionHistory=({node,button,services,body,revisions,order,operator,current,refresh})=>{
    body.append(node('p','Up to 100 revisions.'));
    const list=node('ol',null,'execution-list');body.append(list);
    if(!revisions.length){list.append(node('li','No configuration revisions returned.'));return;}
    function changes(host,rows,invert){const scroll=node('div',null,'table-scroll'),table=node('table'),head=node('thead'),tr=node('tr');['Setting',invert?'Expected value':'Before',invert?'Restore value':'After'].forEach(t=>{const th=node('th',t);th.scope='col';tr.append(th);});head.append(tr);table.append(head);const tbody=node('tbody');rows.forEach(c=>{const row=node('tr');row.append(node('td',c.path),node('td',value(invert?c.to:c.from)),node('td',value(invert?c.from:c.to)));tbody.append(row);});table.append(tbody);scroll.append(table);host.append(scroll);}
    revisions.forEach(r=>{
      const li=node('li');li.append(node('strong',r.words),node('small','Revision '+r.rev+' · '+(Number.isFinite(r.at_ms)?new Date(r.at_ms).toLocaleString():'Time not recorded')+' · '+r.actor));list.append(li);
      if(r.undone || r.redone)li.append(node('p',(r.undone?'Undone':'Redone')+' by '+(r.undone || r.redone).actor+' · Revision '+(r.undone || r.redone).rev));
      if(!Array.isArray(r.changes) || !r.changes.length)return;
      const details=node('details');details.append(node('summary','Changed settings'));changes(details,r.changes,false);li.append(details);
      const action=r.undo?'undo':r.redo?'redo':null;if(!action)return;
      const verb=action==='undo'?'Undo':'Redo',review=node('section',null,'revision-review');
      const start=button(verb+' revision '+r.rev,()=>{
        start.disabled=true;review.replaceChildren(node('h4',verb+' revision '+r.rev),node('p','Only fields that still match the expected value can be restored. Newer changes are kept. This changes settings; it does not reverse completed game actions.'));changes(review,r.changes,true);
        const status=node('p');status.setAttribute('role','status');let attempted=false;
        const cancel=button('Cancel',()=>{review.replaceChildren();start.disabled=false;});
        const apply=button(verb+' settings',async()=>{
          if(attempted)return;attempted=true;apply.disabled=true;cancel.disabled=true;status.textContent='Applying revision…';
          try{const result=await services.reviseOrder({operator,order,revision:structuredClone(r),action});if(!current())return;
            const applied=new Set(result.changes.map(c=>c.path)),skipped=r.changes.filter(c=>!applied.has(c.path));
            status.textContent='Recorded revision '+result.rev+' · '+result.changes.length+' fields changed · '+skipped.length+' skipped.';
            changes(review,result.changes,false);if(skipped.length)review.append(node('p','Skipped: '+skipped.map(c=>c.path).join(', ')));review.append(button('Refresh Order and history',refresh));
          }catch(e){if(current())status.textContent=String(e.message || e)+' Refresh Order history before another attempt.';}
        });apply.className='primary';review.append(cancel,apply,status);
      });start.disabled=!operator || !services.reviseOrder;li.append(start,review);
    });
  };
})();
