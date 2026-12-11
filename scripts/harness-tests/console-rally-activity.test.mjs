import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const dom=new JSDOM('<main></main>',{runScripts:'outside-only',url:'https://console.test/#guild'});
const w=dom.window,d=w.document,host=d.querySelector('main');
for(const file of ['spectator-activity','rally-outcome'])w.eval(fs.readFileSync('frontend/console/'+file+'.js','utf8'));
const node=(tag,t,cls)=>Object.assign(d.createElement(tag),{textContent:t??'',className:cls||''});
const button=(t,onclick,cls)=>Object.assign(node('button',t,cls),{onclick});
const tick=()=>new Promise(r=>setTimeout(r,10));
const record={event_id:'$watch',planet:'2-17',from_ms:1000000,to_ms:1600000,outcome:{word:'repelled'}};
const row=i=>({at_ms:record.to_ms-i,event_key:'evt-'+i,date:'1970-01-01',time:'00:26:39',kind:'combat',category:'struct_attack',detail:'Rail Gun hit',block:'219'});
const rows=Array.from({length:220},(_,i)=>row(i));
let failed=false,wrong=false,attempts=[];
const services={rallyActivity:async(planet,from,to,page)=>{
  attempts.push(page);assert.equal(planet,record.planet);assert.deepEqual([from,to],[record.from_ms,record.to_ms]);
  if(page===22&&!failed){failed=true;throw Error('Index unavailable.');}
  return {planet_id:wrong?'2-18':planet,from_ms:from,to_ms:to,page:page??21,next_page:page===23?null:(page??21)+1,
    rows:page===23?rows.slice(199):page===22?rows.slice(99,200):rows.slice(0,100)};
}};
const mount=r=>host.replaceChildren(w.ConsoleRallyOutcome({record:r,event:r.event_id,guildId:'0-1',node,button,services}));
mount({...record,from_ms:null});assert.equal(host.querySelector('.rally-activity'),null);
mount(record);assert.equal(attempts.length,0);host.querySelector('.rally-activity').open=true;await tick();
const action=t=>[...host.querySelectorAll('button')].find(b=>b.textContent===t);
assert.equal(attempts.length,1);assert.match(host.textContent,/100 loaded entries/);
action('Read earlier activity').click();await tick();assert.match(host.textContent,/Index unavailable/);assert.match(host.textContent,/100 loaded entries/);
action('Retry activity').focus();action('Retry activity').click();await tick();assert.match(host.textContent,/200 loaded entries/);assert.match(host.textContent,/Page 6 of 10/);
action('Read earlier activity').click();await tick();assert.match(host.textContent,/220 loaded entries/);
assert.deepEqual(attempts,[null,22,22,23]);
while(action('Next activity')&&!action('Next activity').disabled)action('Next activity').click();
assert.match(host.textContent,/Page 11 of 11/);assert.equal(host.querySelectorAll('.execution-list li').length,20);
wrong=true;mount(record);host.querySelector('.rally-activity').open=true;await tick();
assert.match(host.textContent,/does not match this rally/);assert.equal(host.querySelector('.execution-list'),null);
dom.window.close();console.log('Verified exact rally period, lazy reads, failed-page retry, overlapping pages and distinct events above 200 rows.');
