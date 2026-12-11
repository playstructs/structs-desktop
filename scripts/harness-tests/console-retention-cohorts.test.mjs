import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const dom=new JSDOM('<main></main>',{runScripts:'outside-only'}),w=dom.window,d=w.document;
w.eval(fs.readFileSync('frontend/console/retention-players.js','utf8'));
w.eval(fs.readFileSync('frontend/console/lab.js','utf8'));
const node=(tag,text,cls)=>Object.assign(d.createElement(tag),{textContent:text??'',className:cls||''});
const button=(label,fn)=>Object.assign(node('button',label),{onclick:fn});
const week={week:'2026-11-02',joined:4,activated:2,retained_w1:0,retained_w2:3,retained_w3:2,retained_w4:null,retained_w8:8,exact:false,ledger_unread:0,activity_unread:1};
week.players=Array.from({length:4},(_,i)=>({
  player_id:'1-'+(41+i),name:'Pilot '+i,joined:'2026-11-03',
  first_play:i<3?{'2':'2026-11-10'}:{},activity_unread:i===3,last_activity_read:['2026-11-14','2026-11-22','2026-12-20',null][i]
}));
const weeks=[week];
w.ConsoleGrowth({host:d.querySelector('main'),node,button,current:()=>true,services:{growthTelemetry:async()=>({segments:[{label:'Guild',left:{days:7,left:4,players:12,furthest:{activated:1,refined_no_raid:3},who:{refined_no_raid:[{player_id:'1-29',name:'Ember'}]}},active_users:{within:{1:0,7:5,30:12},total:12,players:[
  {player_id:'1-21',name:'Scout',played_30:5,last_ms:Date.UTC(2026,11,8,20,3)},
  {player_id:'1-22',name:'Courier',played_30:null,last_ms:null}
]},pirate_cohorts:{weeks,activity_window_days:30,played_since:'2026-10-01'}}]})}});
await new Promise(resolve=>setTimeout(resolve,0));
const table=d.querySelector('.retention-cohorts'),cells=table.tBodies[0].rows[0].cells;
assert.match(d.querySelector('.lab-stages').children[2].textContent,/75% recordedRecorded play 7–13 days after joining · 3 of 4 joined the week of 2026-11-02/);
assert.equal(table.tHead.rows[0].cells.length,12);
assert.match(cells[0].textContent,/Approximate/);
assert.equal(cells[2].textContent,'2 / 4');
assert.equal(cells[3].textContent,'0%0 / 4');
assert.equal(cells[5].textContent,'50%2 / 4');
assert.equal(cells[6].textContent,'Not yet');
assert.equal(cells[10].textContent,'Unavailable');
assert.match(cells[11].textContent,/Activity 1/);
assert.match(d.body.textContent,/Latest activity reads begin on 2026-10-01/);
const cell=cells[4].querySelector('button'),players=d.querySelector('.retention-players');
const gap=d.querySelector('.lab-stages button.return-coverage');
assert.equal(gap.textContent,'Review coverage · 1 player');
gap.click();assert.equal(players.querySelector('select').value,'unverified');
assert.deepEqual([...players.querySelectorAll('tbody a')].map(link=>link.hash),['#lab/lookup/object/1-44']);
players.querySelector('button').click();assert.equal(d.activeElement,gap);assert.equal(players.hidden,true);
cell.click();assert.equal(players.hidden,false);assert.equal(d.activeElement,players.querySelector('h4'));
assert.match(players.textContent,/3 of 4 with recorded play/);assert.match(players.textContent,/approximate/);
assert.equal(players.querySelector('tbody a').hash,'#lab/lookup/object/1-44');assert.match(players.querySelector('tbody').textContent,/No activity read/);
assert.match(players.querySelector('tbody').textContent,/2026-11-10 – 2026-11-16/);
const choice=players.querySelector('select');choice.value='returned';choice.dispatchEvent(new w.Event('change'));
const reads=players.querySelectorAll('select')[1];reads.value='Read before week closed';reads.dispatchEvent(new w.Event('change'));
assert.equal(players.querySelectorAll('tbody tr').length,1);assert.match(players.querySelector('tbody').textContent,/2026-11-14/);
reads.value='Latest read may miss early days';reads.dispatchEvent(new w.Event('change'));assert.equal(players.querySelector('tbody a').hash,'#lab/lookup/object/1-43');
reads.value='';reads.dispatchEvent(new w.Event('change'));
assert.equal(players.querySelectorAll('tbody tr').length,3);assert.match(players.textContent,/2026-11-10/);
const findReturn=players.querySelector('input');findReturn.value='1-42';findReturn.dispatchEvent(new w.Event('input'));
assert.equal(players.querySelectorAll('tbody tr').length,1);assert.equal(players.querySelector('tbody a').hash,'#lab/lookup/object/1-42');
players.querySelector('button').click();assert.equal(players.hidden,true);assert.equal(d.activeElement,cell);
assert.equal(cells[6].querySelector('button'),null);
cells[5].querySelector('button').click();assert.match(players.textContent,/do not match this cohort reading/);assert.equal(players.querySelector('tbody'),null);
const milestone=[...d.querySelectorAll('label')].find(l=>l.textContent.startsWith('Last recorded milestone')).control;
assert.match(d.body.textContent,/4 of 12 players across all join dates/);
assert.equal(milestone.value,'refined_no_raid');
const records=milestone.parentElement.nextElementSibling;
assert.match(records.textContent,/1 of 3 listed/);
assert.equal(records.querySelector('a').hash,'#lab/lookup/object/1-29');
milestone.value='activated';milestone.dispatchEvent(new w.Event('change'));
assert.equal(records.textContent,'Player list unavailable.');
const active=d.querySelector('[aria-label="Recently active players"]'),detail=active.closest('details');
assert.match(detail.textContent,/Showing 2 of 12/);detail.open=true;detail.dispatchEvent(new w.Event('toggle'));
assert.equal(active.querySelector('a').getAttribute('href'),'#lab/lookup/object/1-21');
assert.match(active.textContent,/2026-12-08 20:03/);
const find=detail.querySelector('input');find.value='1-22';find.dispatchEvent(new w.Event('input'));
assert.equal(active.querySelectorAll('tbody tr').length,1);assert.match(active.textContent,/Courier1-22UnavailableUnavailable/);
find.value='absent';find.dispatchEvent(new w.Event('input'));assert.match(active.textContent,/No listed player matches/);
const retention=()=>d.querySelector('.lab-stages').children[2].textContent;
assert.match(retention(),/Some play records are unread/);
weeks.push({...week,week:'2026-11-09',retained_w2:null});
const refresh=()=>[...d.querySelectorAll('button')].find(b=>b.textContent==='Refresh').click();
refresh();await new Promise(resolve=>setTimeout(resolve,0));
assert.equal(d.querySelector('.lab-stages').children[2].querySelector('b').textContent,'75% recorded');
weeks.shift();refresh();await new Promise(resolve=>setTimeout(resolve,0));
assert.match(retention(),/Not yet/);assert.doesNotMatch(retention(),/0%/);
weeks.push({...week,week:'2026-10-26',retained_w2:1},{...week,week:'2026-11-16',joined:0,retained_w2:0},week);
weeks.reverse();refresh();await new Promise(resolve=>setTimeout(resolve,0));
assert.match(retention(),/75%.*2026-11-02/);assert.match(d.body.textContent,/Week 2 recorded return · Up 50 percentage points/);
const trendGaps=[...d.querySelectorAll('p button.return-coverage')].filter(b=>!b.closest('.lab-stages'));
assert.equal(trendGaps.length,1);trendGaps[0].click();
assert.equal(d.querySelector('.retention-players tbody a').hash,'#lab/lookup/object/1-44');
weeks.splice(weeks.findIndex(w=>w.week==='2026-10-26'),1,{...week,week:'2026-10-19',retained_w2:1});
refresh();await new Promise(resolve=>setTimeout(resolve,0));assert.doesNotMatch(d.body.textContent,/Week 2 recorded return · Up/);
// Equal return rates can describe a different set of players.
const decayed={...week,retained_w1:2,retained_w2:2,players:week.players.map((row,i)=>({
  ...row,first_play:[{'1':'2026-11-03','2':'2026-11-10'},{'1':'2026-11-05'},{'2':'2026-11-12'},{}][i]
}))};
weeks.splice(0,weeks.length,{...week,week:'2026-10-26',players:undefined},decayed);refresh();await new Promise(resolve=>setTimeout(resolve,0));
const recent=d.querySelector('[aria-label="Inspect joiners from 2026-11-02 for return week 2"]');
recent.click();
const details=d.querySelector('.retention-players'),matrix=details.querySelector('.return-patterns');
assert.deepEqual([...matrix.querySelectorAll('b')].map(b=>b.textContent),['1','1','1','1']);
const patterns=[...matrix.querySelectorAll('button')],ids=['1-41','1-42','1-43','1-44'];
for(let i=0;i<patterns.length;i++){
  patterns[i].click();
  assert.equal(patterns[i].getAttribute('aria-pressed'),'true');
  const rows=details.querySelectorAll('tbody tr');assert.equal(rows.length,1);
  assert.equal(rows[0].querySelector('a').hash,'#lab/lookup/object/'+ids[i]);
  assert.match(rows[0].cells[2].textContent,/Week 1 · /);
}
details.querySelector('.return-comparison .text-button').click();
assert.equal(details.querySelectorAll('tbody tr').length,2);
assert.equal(matrix.querySelector('[aria-pressed=true]'),null);
details.querySelector('button').click();
assert.equal(d.activeElement,recent);assert.equal(recent.getAttribute('aria-expanded'),'false');
decayed.players[0].first_play[1]='2026-11-25';
recent.click();assert.match(details.textContent,/Week 1 records do not match/);
assert.equal(details.querySelector('.return-patterns'),null);assert.equal(details.querySelectorAll('tbody tr').length,2);
const report=d.createElement('section');d.body.append(report);
const comparisonWeek={...week,exact:true,players:week.players.map((row,i)=>({...row,
  week_one_activation:['recorded','recorded','unknown','no_record'][i]}))};
const showActivation=()=>w.ConsoleRetentionPlayers({host:report,node,week:comparisonWeek,period:2,segment:'Guild',trigger:recent,close:()=>{}});
showActivation();
const breakdown=report.querySelector('.activation-return');breakdown.open=true;
const groups=[...breakdown.querySelectorAll('button')];
assert.deepEqual(groups.map(b=>b.lastChild.textContent),['2 / 2 · 100%','0 / 1 · 0%','1 / 1 · 100%']);
groups[2].click();
assert.equal(report.querySelector('.filters select option[value=all]').textContent,'All joiners · 1');
assert.match(report.querySelector('.pagination').textContent,/Incomplete records/);
assert.deepEqual([...report.querySelectorAll('tbody tr a')].map(a=>a.hash),['#lab/lookup/object/1-43']);
groups[0].click();
assert.equal(report.querySelectorAll('tbody tr').length,2);
const outcome=report.querySelector('.filters select');outcome.value='missing';outcome.onchange();
assert.match(report.querySelector('.pagination').textContent,/No matching players/);
breakdown.open=false;breakdown.ontoggle();assert.equal(report.querySelector('tbody a').hash,'#lab/lookup/object/1-44');
delete comparisonWeek.players[1].week_one_activation;showActivation();
assert.equal(report.querySelector('.activation-return'),null);
assert.ok(report.querySelector('tbody a'),'older reports retain their return roster');
dom.window.close();console.log('Eight retention columns, cohort denominators, immature windows and missing readings passed.');
