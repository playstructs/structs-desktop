import {JSDOM} from 'jsdom';import fs from 'node:fs';import assert from 'node:assert/strict';
const dom=new JSDOM('<main></main>',{runScripts:'outside-only',url:'https://console.test'}),w=dom.window,d=w.document;for(const f of ['services','raid-batch'])w.eval(fs.readFileSync('frontend/console/'+f+'.js','utf8'));
const node=(tag,text)=>{const n=d.createElement(tag);if(text!=null)n.textContent=text;return n;},button=(text,fn)=>{const n=node('button',text);n.onclick=fn;return n;},tick=()=>new Promise(r=>setTimeout(r,0)),host=d.querySelector('main');let writes=[],changed=false,stopIndex=1,unknown=false;
const pairs=[{planet:'2-4',raider:'1-271',fleet:'9-1'},{planet:'2-5',raider:'1-272',fleet:'9-2'},{planet:'2-6',raider:'1-273',fleet:'9-3'}];
w.__TAURI__={core:{invoke:async(cmd,args)=>{if(cmd==='mcp_roster')return {rows:[{role:'primary',player_id:'1-195'},...pairs.map(p=>({player_id:p.raider}))]};if(cmd==='mcp_ticket_preview')return {act:'raid_bulk',pairs:pairs.filter(p=>args.args.planets.includes(p.planet)).map((p,i)=>({...p,fleet:changed&&i===1?'9-99':p.fleet,plan:'Raid '+p.planet})),effect:[],signs:[],signs_words:'3 moves'};if(cmd==='mcp_ticket_sign'){writes.push(args);if(unknown)throw Error('Connection lost');
return {ok:false,fleets:pairs.slice(0,stopIndex).map(p=>p.fleet),refusal:{code:'stopped',stopped_at:pairs[stopIndex].planet,words:'Stopped at '+pairs[stopIndex].planet}};}throw Error(cmd);}}};
const mount=()=>w.ConsoleRaidBatch({planets:pairs.map(p=>p.planet),services:w.ConsoleServices,node,button,inspect:(_,fn)=>{host.replaceChildren();return fn(host,()=>true);}});
const click=text=>[...d.querySelectorAll('button')].find(b=>b.textContent===text).click();const assign=()=>{pairs.forEach(p=>{const input=d.querySelector('[aria-label="Lead for '+p.planet+'"]');input.value=p.raider;input.dispatchEvent(new w.Event('input'));});};
await mount();assign();click('Review batch');await tick();assert.equal(d.querySelector('input').closest('section').hidden,true);click('Edit assignments');assert.equal(d.querySelector('input').value,'1-271');assert.equal(d.querySelector('input').closest('section').hidden,false);click('Review batch');await tick();assert.equal(writes.length,0);click('Submit 3 raids');click('Submit 3 raids');await tick();assert.equal(writes.length,1);assert.deepEqual(Array.from(writes[0].args.raiders),pairs.map(p=>p.raider));assert.match(host.textContent,/Submitted/);assert.match(host.textContent,/Stopped here/);assert.match(host.textContent,/Not attempted/);
assert.equal(host.querySelector('[aria-label="Follow fleet 9-2"]').hash,'#spectator/fleet/9-2');
assert.equal(host.querySelector('a[href="#lab/operations/player/1-272"]').textContent,'Review transaction attempts for 1-272');
click('Review unattempted raids');
assert.deepEqual([...host.querySelectorAll('input')].map(n=>n.value),['1-273']);
assert.equal(d.activeElement.getAttribute('aria-label'),'Lead for 2-6');
click('Review batch');await tick();
assert.ok([...host.querySelectorAll('button')].some(b=>b.textContent==='Submit 1 raid'));
assert.equal(writes.length,1);
await mount();assign();click('Review batch');await tick();changed=true;click('Submit 3 raids');await tick();assert.equal(writes.length,1);assert.match(host.textContent,/conditions changed/);assert.equal(d.querySelector('input').disabled,false);
assert.throws(()=>w.ConsoleServices.validateRaidPairs([{planet:'2-4',raider:'1-271'},{planet:'2-5',raider:'1-271'}]),/only once/);
changed=false;
for(let i=3;i<28;i++)pairs.push({planet:'2-'+(4+i),raider:'1-'+(271+i),fleet:'9-'+(1+i)});
stopIndex=26;
async function submitLarge(){
  await mount();
  for(const page of [0,1]){
    if(page)click('Next assignments');
    for(const pair of pairs.slice(page*25,page*25+25)){
      const input=host.querySelector('[aria-label="Lead for '+pair.planet+'"]');
      input.value=pair.raider;input.dispatchEvent(new w.Event('input'));
    }
  }
  click('Review batch');await tick();click('Submit 28 raids');await tick();
}
await submitLarge();
const results=d.activeElement.parentElement;
assert.equal(d.activeElement.textContent,'Batch results');
assert.match(results.textContent,/26 submitted · 1 stopped · 1 not attempted/);
assert.match(results.textContent,/Page 2 of 2/);
const stopRow=results.querySelector('a[href="#lab/operations/player/1-297"]').closest('tr');
assert.deepEqual([...stopRow.cells].slice(0,3).map(cell=>cell.textContent),['2-30','1-297','9-27']);
assert.match(stopRow.cells[3].textContent,/Stopped here/);
assert.equal(results.querySelectorAll('a[href*="lab/operations"]').length,1);
unknown=true;await submitLarge();
const unknownResults=d.activeElement.parentElement;
assert.match(unknownResults.textContent,/Unknown — inspect fleet/);
assert.equal(unknownResults.querySelectorAll('a[href*="lab/operations/player/"]').length,25);
assert.doesNotMatch(unknownResults.textContent,/Review unattempted raids|Stopped here/);
console.log('Bulk raids: explicit assignments and review, exact native pairing, duplicate submission suppression, partial outcomes and changed-fleet refusal passed.');dom.window.close();
