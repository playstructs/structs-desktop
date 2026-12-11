import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const dom=new JSDOM('<main></main>',{runScripts:'outside-only'}),w=dom.window,d=w.document;const node=(t,text,c)=>{const n=d.createElement(t);if(text!=null)n.textContent=text;if(c)n.className=c;return n;};const button=(text,fn)=>{const n=node('button',text);n.onclick=fn;return n;};for(const f of ['execution','object-summary'])w.eval(fs.readFileSync('frontend/console/'+f+'.js','utf8'));let reads=[],subjects=[];
const card=w.ConsoleObjectSummary({node,button,current:()=>true,ping:{kind:'need_power',subject:{kind:'substation',id:'4-7'},refs:[{kind:'substation',id:'4-7'},{kind:'player',id:'4-7'}],note:'<img> North Ring'},services:{objectSummaries:async ids=>{reads.push(ids);return {refs:[{id:'4-7',title:'North Ring',rows:[{label:'Power',value:'4 MW'}]}]};},objectActivity:async s=>{subjects.push(s);return {lines:[{id:'activity',words:'Allocation changed',t_ms:1}]};}}});d.querySelector('main').append(card);assert.equal(d.querySelector('img'),null);assert.equal(d.querySelectorAll('.object-entry').length,1);const disclosure=card.querySelector('details');
assert.equal(disclosure.open,false);disclosure.open=true;
disclosure.querySelector('button').click();await new Promise(r=>setTimeout(r,0));assert.deepEqual(Array.from(reads[0]),['4-7']);assert.match(card.textContent,/Power4 MW/);
const detail=[...card.querySelectorAll('details')].find(el=>el.querySelector('summary')?.textContent==='Recorded activity');detail.open=true;detail.dispatchEvent(new w.Event('toggle'));await new Promise(r=>setTimeout(r,0));assert.equal(subjects[0].id,'4-7');assert.equal(subjects[0].kind,'substation');assert.match(card.textContent,/Allocation changed/);
const ping={kind:'need_power',subject:{kind:'substation',id:'4-7'},refs:[{kind:'player',id:'1-27'}],note:'Cover the station.'};
const canonical={ping,body:'Need power · 4-7, 1-27 · Cover the station.'};
assert.ok(w.ConsoleHasPowerRequestFallback(canonical));
assert.equal(w.ConsoleHasPowerRequestFallback({...canonical,body:'I can cover it.'}),false);
assert.equal(w.ConsoleHasPowerRequestFallback({...canonical,ping:{...ping,refs:[{kind:'player',id:'2-27'}]}}),false);
const shared=w.ConsoleObjectSummary({node,button,services:{},ping:{...ping,refs:[{kind:'guild',id:'0-15'},{kind:'guild',id:'4-8'}]},current:()=>true});
assert.deepEqual(Array.from(shared.querySelectorAll('.actions a[href*="/members/station/"]'),a=>a.hash),['#guild/0-15/members/station/4-7']);
assert.equal(shared.querySelector('.request-references'),null);
const withGuild=w.ConsoleObjectSummary({node,button,services:{},ping:{...ping,refs:[{kind:'guild',id:'0-15'},{kind:'player',id:'1-27'}]},current:()=>true});
assert.equal(withGuild.querySelector('.request-references span').textContent,'Linked player');
assert.equal(withGuild.querySelector('.request-references a').textContent,'1-27');
const compact=w.ConsoleObjectSummary({node,button,services:{},ping,current:()=>true});
assert.equal(compact.querySelector('h4 a').hash,'#energy/station/4-7');
assert.equal(compact.querySelector('.request-references a').hash,'#lab/lookup/object/1-27');
assert.equal(compact.querySelector('.request-references a').closest('details'),null);
assert.equal(compact.querySelector('details').open,false);
let target;
w.ConsoleSubstations=ctx=>{target=ctx;};
const mixed=w.ConsoleObjectSummary({node,button,current:()=>true,inspect:()=>{},facts:()=>{},ping:{
  subject:{kind:'agreement',id:'11-8'},refs:[{kind:'substation',id:'4-7'},{kind:'guild',id:'0-9'},{kind:'reactor',id:'3-6'},{kind:'allocation',id:'6-21'}]
},services:{
  accountContext:async()=>({player_id:'1-271'}),
  objectSummaries:async ids=>{assert.deepEqual(Array.from(ids),['4-7','0-9']);throw Error('Summary offline');},
  objectRecords:async ids=>{assert.deepEqual(Array.from(ids),['11-8','3-6','6-21']);return {records:[
    {id:'11-8',height:42,record:{Agreement:{id:'11-8',capacity:'0',providerId:'10-2'}}},
    {id:'6-21',height:42,record:{Allocation:{id:'6-21',sourceObjectId:'3-7',destinationId:'4-7'},gridAttributes:{power:'9007199254740993'}}},
    {id:'3-6',record:{Reactor:{id:'3-60',owner:'Wrong reactor'}}}
  ]};}
}});
d.body.append(mixed);
const find=label=>[...mixed.querySelectorAll('button')].find(b=>b.textContent===label);
await find('Read current state').onclick();
assert.match(mixed.textContent,/Block 42/);assert.match(mixed.textContent,/Capacity \(mW\)0/);
assert.doesNotMatch(mixed.textContent,/Wrong reactor/);assert.match(mixed.textContent,/Source3-7Destination4-7Power \(mW\)9007199254740993/);
assert.equal(mixed.querySelector('a[href="#guild/0-9"]').textContent,'Open guild');
await find('Substation controls').onclick();assert.equal(target.selectedStation,'4-7');assert.equal(target.player,'1-271');
console.log('Objects: exact typed references, deduplication, safe text, native facts and scoped activity passed.');dom.window.close();
