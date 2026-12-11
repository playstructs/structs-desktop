import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const dom=new JSDOM('<main></main>',{url:'https://structs.local/#lab/lookup',runScripts:'outside-only'});
const {window:w}=dom,d=w.document;
for(const name of ['lab-lookup','chain-lookup']) w.eval(fs.readFileSync('frontend/console/'+name+'.js','utf8'));
const node=(tag,text,cls)=>{const el=d.createElement(tag);if(text!=null) el.textContent=text;if(cls) el.className=cls;return el;};
const button=(text,fn)=>{const el=node('button',text);el.type='button';el.onclick=fn;return el;};
const calls=[];
let copied, finish;
Object.defineProperty(w.navigator,'clipboard',{value:{writeText:async text=>{copied=text;}}});
const services={
  objectRecords:async ids=>{
    calls.push([...ids]);
    if(ids.includes('1-99')) return new Promise(resolve=>{finish=resolve;});
    return {records:[
      {id:'2-11',path:'/structs/planet/2-11',height:301,record:{Planet:{id:'2-11',name:'<script>'}}},
      {id:'10-7',path:'/structs/provider/10-7',error:'Transport unavailable'},
      {id:'9-88',absent:true,error:'codespace structs code 1050: object not found'},
      {id:'5-7',record:{Struct:{id:'5-8'}}}
    ]};
  },
  playerSearch:async query=>({results:[{player_id:'1-25',username:query}]}),
  objectSummaries:async ids=>({refs:[{id:ids[0],title:'Planet view'}]})
};
w.ConsoleLabLookup({host:d.querySelector('main'),services,node,button,current:()=>true});
const run=async value=>{d.querySelector('input').value=value;d.querySelector('form').requestSubmit();await new Promise(r=>setTimeout(r,0));};
const byText=text=>[...d.querySelectorAll('button')].find(b=>b.textContent===text);
await run('2-11, 10-7 2-11 5-7 9-4');
assert.deepEqual(calls,[['2-11','10-7','5-7','9-4']]);
assert.match(d.body.textContent,/1 of 4 chain records received/);
assert.equal(d.querySelector('.chain-lookup-table tbody tr').textContent,'Planet 2-11301Received');
assert.equal(d.querySelector('pre').textContent.includes('<script>'),true);
assert.equal(d.querySelectorAll('script').length,0);
byText('Copy JSON').click();
assert.equal(JSON.parse(copied).Planet.id,'2-11');
byText('Provider 10-7').click();
assert.match(d.querySelector('.chain-lookup-detail').textContent,/Transport unavailable/);
byText('Struct 5-7').click();
assert.match(d.querySelector('.chain-lookup-detail').textContent,/does not match/);
byText('Fleet 9-4').click();
assert.match(d.querySelector('.chain-lookup-detail').textContent,/No record returned/);
await run('1-1 1-2 1-3 1-4 1-5 1-6 1-7 1-8 1-9');
assert.equal(calls.length,1);
assert.match(d.body.textContent,/one to eight/);
await run('9-88 10-7');
assert.equal(byText('Fleet 9-88').closest('tr').cells[2].textContent,'Not found');
assert.equal(byText('Provider 10-7').closest('tr').cells[2].textContent,'Unavailable');
assert.match(d.querySelector('.chain-lookup-detail p').textContent,/Fleet 9-88 was not found on chain/);
assert.match(d.querySelector('.chain-lookup-detail details').textContent,/code 1050/);
await run('named player');
assert.match(d.body.textContent,/named player/);
const mode=d.querySelector('select');
mode.value='chain';mode.onchange();
await run('named player');
assert.match(d.body.textContent,/supported object IDs/);
w.location.hash='#lab/lookup/object/2-11';
await run('2-11');
assert.equal(d.querySelector('pre').textContent.includes('Planet'),true);
d.querySelector('.chain-lookup-detail a').click();
await new Promise(r=>setTimeout(r,0));
assert.match(d.body.textContent,/Planet view/);
assert.equal(mode.value,'auto');
mode.value='chain';
await run('1-99');
mode.value='auto';
await run('New player');
finish({records:[]});await new Promise(r=>setTimeout(r,0));
assert.match(d.body.textContent,/New player/);
assert.equal(d.querySelector('.chain-lookup-table'),null);
dom.window.close();
console.log('Chain lookup passed single and batch reads, exact records, partial failures, copy, object handoff and stale reads.');
