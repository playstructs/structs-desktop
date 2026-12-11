(function () {
  'use strict';
  const time = new Intl.DateTimeFormat(undefined, {hour:'numeric',minute:'2-digit',second:'2-digit',fractionalSecondDigits:3});

  window.ConsoleIntervalAttempts = ({host,services,node,button,inspect,facts,start,end,includeEnd,count,issues,current}) => {
    const panel = node('details',null,'interval-attempts');
    panel.append(node('summary','Transaction attempts in this interval'+(count==null?'':' · '+count.toLocaleString())));
    host.append(panel);
    const active = () => current() && panel.isConnected;
    const {createInspector,actionLabel,outcomeLabel} = window.ConsoleAttempts;
    const inspectAttempt = createInspector({services,node,button,inspect,facts,current:active});
    const controls = node('div',null,'actions'), filter = node('select'), label = node('label','Outcomes ');
    for (const [value,text] of [['all','All outcomes'],['issues','Issues only'+(count==null?'':' ('+issues.toLocaleString()+')')]]) {
      const option = node('option',text); option.value=value; filter.append(option);
    }
    filter.value = issues>0?'issues':'all';
    label.append(filter); controls.append(label);
    const status = node('p'); status.setAttribute('role','status');
    const results = node('div',null,'table-scroll interval-records');
    results.setAttribute('role','region'); results.setAttribute('aria-label','Transaction records'); results.tabIndex=0;
    const pager = node('div',null,'actions');
    const newer = button('Newer',()=>load(page-1)), older = button('Older',()=>load(page+1));
    pager.append(newer,older); pager.hidden=true;
    panel.append(controls,status,results,pager);
    let page = 0, cursors = [null], serial = 0, started = false;
    filter.onchange = () => {
      page=0; cursors=[null]; results.replaceChildren(); pager.hidden=true; load(0);
    };
    panel.ontoggle = () => { if (panel.open && !started) load(0); };

    async function load(index) {
      if (!active() || index<0 || index>=cursors.length) return;
      started=true;
      const request = ++serial, issues = filter.value==='issues';
      newer.disabled=older.disabled=true;
      status.textContent='Reading transaction attempts…';
      try {
        const data=await services.intervalAttempts(start,end,includeEnd,issues,cursors[index]);
        if (!active() || request!==serial) return;
        const rows=data?.history;
        if (data?.start_ms!==start || data.end_ms!==end || data.include_end!==includeEnd || data.issues_only!==issues ||
            !Array.isArray(rows) || rows.length>50 || rows.some(r=>!/^\d+$/.test(r?.record_id) || !Number.isFinite(r.ts_ms) ||
              r.ts_ms<start || r.ts_ms>end || (!includeEnd && r.ts_ms===end) || r.outcome==='skipped' || (issues && r.outcome==='success')) ||
            (data.next!==null && (rows.length!==50 || data.next!==rows.at(-1).record_id))) throw Error('The recorded page did not match this interval.');
        page=index; cursors.length=page+1;
        if (data.next) cursors.push(data.next);
        results.replaceChildren();
        if (rows.length) {
          const table=node('table'), head=node('thead'), headings=node('tr'), body=node('tbody');
          for (const text of ['Time','Action and subject','Outcome']) {
            const th=node('th',text); th.scope='col'; headings.append(th);
          }
          head.append(headings); table.append(head,body);
          for (const row of rows) {
            const tr=node('tr'), action=node('td'), name=actionLabel(row.action||row.context);
            const open=button(name,()=>inspectAttempt(row,row.order)); open.className='interval-action';
            open.setAttribute('aria-label','Inspect '+name+' · '+(row.player_id||'Unknown subject')+' · '+time.format(row.ts_ms));
            action.append(open,node('small',[row.order?.name,row.player_id].filter(Boolean).join(' · ')||'Subject unavailable'));
            tr.append(node('td',time.format(row.ts_ms)),action,node('td',outcomeLabel(row.outcome)));
            body.append(tr);
          }
          results.append(table); results.scrollTop=0;
        }
        results.hidden=!rows.length;
        if (rows.length===1) status.textContent=page?'Attempt '+(page*50+1):'1 attempt';
        else if (rows.length) status.textContent='Attempts '+(page*50+1)+'–'+(page*50+rows.length);
        else status.textContent=issues?'No issues recorded in this interval.':'No transaction attempts recorded in this interval.';
      } catch (error) {
        if (!active() || request!==serial) return;
        status.replaceChildren(document.createTextNode('Could not read this page. '+String(error.message||error)+' '),button('Retry',()=>load(index)));
      } finally {
        if (active() && request===serial) {
          newer.disabled=page===0; older.disabled=page+1>=cursors.length;
          pager.hidden=newer.disabled && older.disabled;
        }
      }
    }
  };
})();
