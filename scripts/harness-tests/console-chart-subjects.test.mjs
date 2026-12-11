import assert from 'node:assert/strict';
import fs from 'node:fs';
import {JSDOM} from 'jsdom';

const dom = new JSDOM('<main></main>', {runScripts:'outside-only', url:'https://console.test/#lab/charts'});
const w = dom.window, d = w.document, host = d.querySelector('main');
const node = (tag,text,cls) => {
  const el = d.createElement(tag);
  if(text!=null) el.textContent=text;
  if(cls) el.className=cls;
  return el;
};
const button = (text,fn) => Object.assign(node('button',text),{onclick:fn});
for(const file of ['chart-definition','lab-charts']) w.eval(fs.readFileSync('frontend/console/'+file+'.js','utf8'));
const metrics=[{metric:'power',object_types:['substation','allocation']},{metric:'ore',object_types:['fleet','planet']}];
const sources=[
  {source:'stat',subject:'id',metrics},{source:'galaxy',subject:'object_type',metrics},
  {source:'provider',subject:'provider',metrics:[{metric:'rate'}],known:['10-10','10-2','10-2']},
  {source:'ledger',subject:'scope',metrics:[{metric:'ore_net'}]},
  {source:'traffic',subject:null,metrics:[{metric:'all'}]}
];
let received;
const services={
  chartCatalog:async()=>({sources}),
  chartSeries:async list=>{
    received=JSON.parse(JSON.stringify(list));
    return {start_ms:0,step_ms:1000,series:list.map(r=>({...r,values:[10,20]}))};
  }
};
w.ConsoleLabCharts({host,services,node,button,current:()=>true});
const tick=()=>new Promise(r=>setTimeout(r,0));
await tick();
const form=host.querySelector('form');
const [source,metric,choice]=form.querySelectorAll('select'),id=form.querySelector('input');
const select=(control,value)=>{control.value=value;control.dispatchEvent(new w.Event('change',{bubbles:true}));};
const add=()=>form.dispatchEvent(new w.Event('submit',{cancelable:true}));
id.value='1-60';add();
assert.match(form.textContent,/Enter a valid substation \/ allocation ID/);
id.value='6-8';add();
select(source,'galaxy');
assert.equal(id.disabled,true);
select(choice,'allocation');
select(metric,'ore');
assert.deepEqual(Array.from(choice.options,o=>o.value),['fleet','planet']);
assert.equal(choice.value,'fleet');
add();
select(source,'provider');
assert.deepEqual(Array.from(choice.options,o=>o.value),['10-2','10-10','other']);
add();
select(choice,'other');id.value='10-444';add();
select(source,'ledger');
assert.equal(id.value,'');
add();
select(choice,'guild');id.value='1-8';add();
assert.match(form.textContent,/valid guild ID/);
id.value='0-8';add();
select(source,'traffic');
assert.ok(id.disabled && choice.disabled);add();
[...host.querySelectorAll('button')].find(b=>b.textContent==='Read chart').click();await tick();
assert.deepEqual(received.map(r=>r.subject),['6-8','fleet','10-2','10-444','armada','guild:0-8',null]);
assert.equal(host.querySelectorAll('svg').length,7);
const remove=host.querySelector('[aria-label="Remove rate · 10-2"]');
remove.click();
assert.equal(d.activeElement.getAttribute('aria-label'),'Remove rate · 10-444');
dom.window.close();
console.log('Lab custom series translates catalogue choices to exact chart subjects and keeps keyboard focus on removal.');
