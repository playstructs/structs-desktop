/* Source ages describe this read, not a promise of a continuously updating table. */
(function(){
 'use strict';
 const age=s=>typeof s!=='number'||!Number.isFinite(s)?'Not reported':s<60?Math.max(0,Math.round(s))+'s':s<3600?Math.floor(s/60)+'m':Math.floor(s/3600)+'h '+Math.floor(s%3600/60)+'m';
 const time=ms=>typeof ms==='number'&&ms>0?new Date(ms).toLocaleString():'Not reported';
 window.ConsoleRosterFreshness=({host,info,rows,node,button,inspect,facts})=>{
  const f=info||{},p=f.perception,failed=rows.filter(r=>r.err).length;
  const overdue=!!p&&typeof p.age_s==='number'&&typeof p.refresh_every_s==='number'&&p.age_s>=p.refresh_every_s;
  const strip=node('div',null,'roster-freshness actions');
  const summary=[f.readAt?'Read at '+new Date(f.readAt).toLocaleTimeString():'Source times not reported'];
  if(failed)summary.push(failed+' unavailable');
  if(f.refreshing)summary.push('Roster refresh in progress');
  if(overdue)summary.push(f.perceptionRefreshing?'Full snapshot refreshing':'Full snapshot refresh due');
  strip.append(node('span',summary.join(' · '),'muted'),button('Data sources',()=>inspect('Armada data sources',body=>{
   body.append(node('p','These times describe the displayed roster. Refresh Armada to read it again.'));
   facts(body,[['Read',time(f.readAt)],['Roster sweep',time(f.rosterAt)],['Roster refresh',f.refreshing===true?'In progress':f.refreshing===false?'Not in progress':'Not reported'],['Unavailable rows',failed],['Full snapshot age',p?age(p.age_s):'Not reported'],['Snapshot refresh interval',p?age(p.refresh_every_s):'Not reported'],['Native event stream',f.streamCurrent===true?'Current at this read':f.streamCurrent===false?'Not current at this read':'Not reported'],['Last applied event',p&&typeof p.last_event_age_s==='number'?age(p.last_event_age_s)+' before this read':'Not reported'],['Snapshot refresh',f.perceptionRefreshing===true?'In progress':f.perceptionRefreshing===false?'Not in progress':'Not reported']]);
   body.append(node('p','Events can update the underlying snapshot between full refreshes. A recent event does not mean every field was refreshed. Balances and individual roster rows may have different read times.','muted'));
   if(failed)body.append(node('p','Unavailable rows retain their last values. Use the Unavailable state filter to inspect them.'));
  })));
  host.append(strip);
 };
})();
