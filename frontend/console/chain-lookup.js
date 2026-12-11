(function () {
  'use strict';

  window.ConsoleChainLookup = async ({host,status,ids,kinds,services,node,button,onInspect,current}) => {
    status.textContent='Reading chain records…';
    try {
      const data=await services.objectRecords(ids);
      if (!current()) return;
      if (!Array.isArray(data?.records)) throw Error('No chain response returned.');

      const table=node('table'), head=node('thead'), columns=node('tr'), rows=node('tbody');
      for (const name of ['Object','Block','Read']) {
        const heading=node('th',name); heading.scope='col'; columns.append(heading);
      }
      head.append(columns); table.append(head,rows);
      const selected=node('section',null,'chain-lookup-detail'), buttons=new Map();
      let returned=0;
      for (const id of ids) {
        const entry=data.records.find(record=>record?.id===id);
        const kind=kinds[id.split('-')[0]];
        const label=kind==='struct'?'Struct':kind[0].toUpperCase()+kind.slice(1);
        const record=entry?.record;
        const entity=record?.[label]??record?.[kind];
        const error=entry?.error||(!record?'No record returned.':entity?.id!==id?'Record does not match '+id+'.':'');
        if (!error) returned++;
        const row=node('tr'), cell=node('th'); cell.scope='row';
        const open=button(label+' '+id,()=>{
          for (const [key,b] of buttons) b.setAttribute('aria-pressed',String(key===id));
          selected.replaceChildren(node('h3',label+' '+id));
          if (entry?.path) selected.append(node('code',entry.path));
          if (error) {
            if (entry?.absent) {
              const details=node('details');
              details.append(node('summary','Chain response'),node('pre',error));
              selected.append(node('p',label+' '+id+' was not found on chain.'),details);
            } else selected.append(node('p',error));
            return;
          }
          const json=JSON.stringify(record,null,2), raw=node('pre',json);
          raw.tabIndex=0; raw.setAttribute('aria-label','Chain JSON for '+id);
          const feedback=node('span'); feedback.setAttribute('role','status');
          const copy=button('Copy JSON',async()=>{
            copy.disabled=true;
            try { await navigator.clipboard.writeText(json); feedback.textContent='Copied.'; }
            catch { feedback.textContent='Select the JSON to copy it manually.'; }
            finally { copy.disabled=false; }
          });
          const link=node('a','Inspect object'); link.href='#lab/lookup/object/'+id;
          link.onclick=event=>{
            if (location.hash===link.hash && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
              event.preventDefault(); onInspect(id);
            }
          };
          const actions=node('div',null,'actions'); actions.append(copy,link,feedback);
          selected.append(actions,raw);
        });
        buttons.set(id,open); cell.append(open);
        row.append(cell,node('td',entry?.height??'—'),node('td',error?(entry?.absent?'Not found':'Unavailable'):'Received'));
        rows.append(row);
      }
      const region=node('div',null,'table-scroll chain-lookup-table');region.append(table);
      host.replaceChildren(region,selected);
      status.textContent=returned+' of '+ids.length+' chain '+(ids.length===1?'record':'records')+' received'+(ids.length>1?' · Each object carries its own block height.':'.');
      buttons.get(ids[0]).click();
    } catch(error) {
      if (current()) status.textContent='Chain lookup failed. '+String(error.message||error);
    }
  };
})();
