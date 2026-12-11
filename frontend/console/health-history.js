(function () {
  'use strict';

  const labels = {ok:'OK', degraded:'Degraded', stopped:'Stopped', missing:'No reading'};
  const clock = new Intl.DateTimeFormat(undefined, {hour:'numeric', minute:'2-digit'});
  const dateTime = new Intl.DateTimeFormat(undefined, {month:'short', day:'numeric', hour:'numeric', minute:'2-digit'});
  const issue = value => value === 'degraded' || value === 'stopped';

  window.ConsoleHealthHistory = ({host,services,node,button,inspect,facts,state,current}) => {
    const history = node('details', null, 'health-history');
    const controls = node('div', null, 'actions'), label = node('label', 'History window ');
    const period = node('select'), body = node('div');
    for (const [value, name] of [['1h','1 hour'],['8h','8 hours'],['24h','24 hours'],['7d','7 days']]) {
      const option = node('option', name);
      option.value = value;
      period.append(option);
    }
    period.value = state.period;
    label.append(period);
    controls.append(label);
    history.append(node('summary','System health history'), controls, body);
    host.append(history);
    let started = false, serial = 0;
    period.onchange = () => { state.period = period.value; state.at = null; load(); };
    history.ontoggle = () => {
      if (!current()) return;
      state.open = history.open;
      if (history.open && !started) load();
    };
    history.open = state.open;
    if (state.open) load();

    async function load() {
      const request = ++serial;
      started = true;
      body.replaceChildren(node('p','Reading recorded health…'));
      try {
        const data = await services.networkHealthHistory(state.period);
        if (!current() || request !== serial) return;
        if (!Array.isArray(data?.verdict_changes)) throw Error('Health history unavailable.');
        body.replaceChildren();
        if (data.bins) draw(data);
        const log = node('details'), list = node('ol', null, 'activity');
        log.append(node('summary','Recorded status changes (' + data.verdict_changes.length + ')'));
        for (const [i, row] of data.verdict_changes.entries()) {
          if (!Number.isFinite(row?.t_ms) || !Object.hasOwn(labels,row.verdict)) throw Error('Unrecognized health reading.');
          const item = node('li');
          item.append(node('time',dateTime.format(row.t_ms)), document.createTextNode(' · ' + labels[row.verdict] + (i === 0 ? ' (first reading)' : '')));
          list.prepend(item);
        }
        log.append(list);
        if (!data.bins) log.open = true;
        if (list.childElementCount) body.append(log);
        else if (!data.bins) body.append(node('p','No system health readings recorded in this window.'));
      } catch (error) {
        if (current() && request === serial) body.replaceChildren(node('p',String(error.message || error)),button('Retry history',load));
      }
    }

    function draw(data) {
      const {bins,verdict,bin_ms:width,from_ms:from,now_ms:now} = data;
      if (!Array.isArray(bins) || !bins.length || !Array.isArray(verdict) || bins.length !== verdict.length ||
          !Number.isFinite(width) || width <= 0 || !Number.isFinite(from) || !Number.isFinite(now) ||
          bins.some((t,i) => !Number.isFinite(t) || (i && t !== bins[i-1]+width)) ||
          from < bins[0] || from >= bins[0]+width || now < bins.at(-1) || now >= bins.at(-1)+width ||
          verdict.some(v => v !== null && !['ok','degraded','stopped'].includes(v))) throw Error('Health intervals could not be read.');

      const panel = node('div', null, 'health-intervals'), band = node('div',null,'health-band');
      const lane = node('div',null,'health-lane'), slider = node('input'), axis = node('div',null,'health-axis');
      const detail = node('section',null,'health-interval-detail'), legend = node('div',null,'health-legend');
      lane.setAttribute('aria-hidden','true');
      for (const v of verdict) lane.append(node('i',null,'state-'+(v || 'missing')));
      for (const [key,name] of Object.entries(labels)) {
        const entry = node('span'); entry.append(node('i',null,'state-'+key),document.createTextNode(name)); legend.append(entry);
      }
      slider.type = 'range'; slider.min = 0; slider.max = bins.length-1; slider.step = 1;
      slider.setAttribute('aria-label','Inspect health interval');
      const incidents = bins.map((_,i)=>i).filter(i=>issue(verdict[i]) && !issue(verdict[i-1]));
      function previousIncident(i) {
        while (i>0 && issue(verdict[i]) && issue(verdict[i-1])) --i;
        return incidents.filter(start=>start<i).at(-1);
      }
      const previous = button('Previous incident',()=>select(previousIncident(Number(slider.value))));
      const next = button('Next incident',()=>select(incidents.find(i=>i>Number(slider.value))));
      const jump = node('div',null,'actions'); jump.append(previous,next);
      axis.append(node('time',dateTime.format(from)),node('time',dateTime.format(now)));
      band.append(lane,slider);
      panel.append(node('h3','Worst recorded health per interval'),legend,band,axis);
      if (incidents.length) panel.append(jump);
      const refused=bins.map((_,i)=>(data.signatures||[]).reduce((sum,record)=>{
        const n=record.outcomes?.refused?.[i];
        return sum+(Number.isInteger(n)&&n>0?n:0);
      },0));
      const issueInterval=node('select');
      if(refused.some(n=>n>0)){
        const label=node('label','Transaction issues '),prompt=node('option','Choose an interval');
        prompt.value='';issueInterval.append(prompt);
        for(let i=bins.length-1;i>=0;i--){
          if(!refused[i])continue;
          const option=node('option',dateTime.format(Math.max(from,bins[i]))+' · '+refused[i].toLocaleString()+(refused[i]===1?' issue':' issues'));
          option.value=String(i);issueInterval.append(option);
        }
        issueInterval.onchange=()=>{if(issueInterval.value!=='')select(Number(issueInterval.value));};
        label.append(issueInterval);panel.append(label);
      }
      panel.append(detail);
      body.append(panel);
      slider.oninput = () => select(Number(slider.value));

      function select(i) {
        if (!Number.isInteger(i) || i<0 || i>=bins.length) return;
        const start = Math.max(bins[i],from), end = Math.min(bins[i]+width,now);
        const range = dateTime.format(start)+' – '+(new Date(start).toDateString()===new Date(end).toDateString()?clock:dateTime).format(end);
        slider.value = i;
        issueInterval.value=refused[i]?String(i):'';
        slider.setAttribute('aria-valuetext',range+' · '+labels[verdict[i] || 'missing']);
        state.at = bins[i];
        previous.disabled = previousIncident(i) == null;
        next.disabled = !incidents.some(n=>n>i);
        detail.replaceChildren(node('h4',range+' · '+labels[verdict[i] || 'missing']));
        const lines = node('ul',null,'health-evidence');
        let failedRuns = 0;
        for (const worker of data.loops || []) {
          const total = worker.runs?.[i], failed = worker.with_errors?.[i];
          if (Number.isInteger(total) && total > 0) {
            const line = node('li',worker.loop+' · '+total+(total===1?' run':' runs')+' · '+(Number.isInteger(failed)?failed+' with errors':'error count unavailable'));
            if (failed>0) { failedRuns+=failed; lines.prepend(line); }
            else lines.append(line);
          }
        }
        let count = 0;
        for (const record of data.signatures || []) {
          const outcomes = Object.entries(record.outcomes || {}).filter(([,series])=>Number.isInteger(series?.[i]) && series[i]>0);
          for (const [,series] of outcomes) count += series[i];
          if (outcomes.length) lines.append(node('li',record.who+' · '+outcomes.map(([outcome,series])=>series[i]+' '+outcome.replaceAll('_',' ')).join(' · ')));
        }
        for (const [task,series] of Object.entries(data.proofs || {})) {
          if (Number.isInteger(series?.[i]) && series[i]>0) lines.append(node('li',task+' · '+series[i]+(series[i]===1?' proof':' proofs')));
        }
        const faults = (data.faults || []).filter(f=>f.t_ms>=start && f.t_ms<=now && f.t_ms<bins[i]+width);
        if (faults.length) {
          const list = node('ul',null,'health-evidence');
          for (const f of faults) list.append(node('li',clock.format(f.t_ms)+' · '+f.severity+' · '+f.words));
          detail.append(node('h5','Watchdog findings'),list);
        } else detail.append(node('p','No watchdog findings returned for this interval.','muted'));
        if (data.faults?.length >= 500) detail.append(node('p','The watchdog list reached its 500-finding limit. Choose a shorter window to check for later findings.','muted'));
        const hasWork = Array.isArray(data.loops) && Array.isArray(data.signatures) && data.proofs && typeof data.proofs === 'object';
        if (lines.childElementCount) {
          const work = node('details');
          work.append(node('summary',failedRuns?'Recorded work · '+failedRuns+(failedRuns===1?' run':' runs')+' with errors':'Recorded work'),lines);
          detail.append(work);
        } else detail.append(node('p',hasWork?'No work recorded in this interval.':'Work readings unavailable for this interval.','muted'));
        window.ConsoleIntervalAttempts({host:detail,services,node,button,inspect,facts,start,end,count:Array.isArray(data.signatures)?count:null,issues:refused[i],
          includeEnd:now<bins[i]+width,current:()=>current() && detail.isConnected && state.at===bins[i]});
      }
      const retained = bins.indexOf(state.at);
      const lastIssue = verdict.findLastIndex(issue), lastSample = verdict.findLastIndex(v=>v!==null);
      select(retained>=0?retained:lastIssue>=0?lastIssue:lastSample>=0?lastSample:bins.length-1);

    }
  };
})();
