import assert from 'node:assert/strict';
import fs from 'node:fs';
import {JSDOM} from 'jsdom';

const dom=new JSDOM('<main></main>',{url:'https://console.test',runScripts:'outside-only'});
const w=dom.window,d=w.document,host=d.querySelector('main');
for(const name of ['command-syntax','retention-players','growth-cohort-path','lab'])
  w.eval(fs.readFileSync('frontend/console/'+name+'.js','utf8'));
const node=(tag,text,cls)=>Object.assign(d.createElement(tag),{textContent:text??'',className:cls||''});
const button=(text,fn,cls)=>Object.assign(node('button',text,cls),{onclick:fn});
const sample={week:'2026-11-16',joined:5,retained_w2:3,exact:true,
  players:['recorded','recorded','no_record','unknown','no_record'].map((a,i)=>({
    player_id:'1-'+(41+i),joined:'2026-11-16',week_one_activation:a,first_play:[0,2,3].includes(i)?{2:'2026-11-26'}:{}
  }))};
const older={...sample,week:'2026-11-09',exact:false,players:sample.players.map(p=>({...p,joined:'2026-11-09',
  first_play:p.first_play[2]?{2:'2026-11-19'}:{}}))};
const weeks=[older,sample,{week:'2026-11-23',joined:30,retained_w2:null}];
const segment={key:'all',label:'All players',pirate_cohorts:{weeks,windows:[{days:7,joined:12,activated:6}]}};
let command;
Object.defineProperty(w.navigator,'clipboard',{value:{writeText:async s=>{command=s;}}});
const tick=()=>new Promise(r=>setTimeout(r,0));
async function mount(route='#lab'){
  w.location.hash=route;
  w.ConsoleGrowth({host,node,button,current:()=>true,services:{growthTelemetry:async()=>({segments:[segment]})}});
  await tick();
}
const path=()=>host.querySelector('.growth-cohort-path'),roster=()=>host.querySelector('.retention-players');
const buttons=()=>[...path().querySelectorAll('button')];
const ids=()=>[...roster().querySelectorAll('tbody a')].map(a=>a.hash.split('/').pop());
await mount();
assert.deepEqual([...path().querySelectorAll('meter')].map(m=>[m.value,m.max]),[[5,5],[2,5],[1,5]]);
assert.match(path().textContent,/1 of 2 activated players played again in week 2 \(50%\)/);
assert.equal(path().querySelector('select').options.length,3);
for(const [i,expected] of [[0,['1-41','1-42','1-43','1-44','1-45']],[1,['1-41','1-42']],[2,['1-41']],[3,['1-43','1-45']],[4,['1-44']],[5,['1-42']]]){
  const trigger=buttons()[i];trigger.click();await tick();
  assert.deepEqual(ids(),expected);assert.equal(trigger.getAttribute('aria-expanded'),'true');
  roster().querySelector('button').click();assert.equal(d.activeElement,trigger);assert.equal(trigger.getAttribute('aria-expanded'),'false');
}
const date=path().querySelector('select');date.value=older.week;date.onchange();
assert.match(path().textContent,/Approximate join dates/);
await [...host.querySelectorAll('button')].find(b=>b.textContent.startsWith('Copy view')).onclick();
assert.match(command,/\/cohort\/2026-11-09$/);await mount(command.split(' ').at(-1));
assert.equal(path().querySelector('select').value,older.week);
weeks.shift();await mount(command.split(' ').at(-1));
assert.match(path().textContent,/breakdown is unavailable/);assert.equal(path().querySelector('meter'),null);
const latest=path().querySelector('select');latest.value='';latest.onchange();assert.equal(buttons().length,6);
sample.players[0].first_play[2]='2026-11-01';await mount();assert.equal(path().querySelector('meter'),null);
delete sample.players;await mount();assert.equal(path().hidden,true);
assert.equal(w.ConsoleCommandSyntax.growthRoute('#lab/growth/view/all/combined/players/7/2/source/all/cohort/2026-11-10'),null);
dom.window.close();console.log('Join-to-return cohort: matched denominators, six player groups, copy/restore, immature weeks, invalid dates and incomplete rosters passed.');
