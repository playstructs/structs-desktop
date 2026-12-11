import assert from 'node:assert/strict';
import fs from 'node:fs';
import {JSDOM} from 'jsdom';
const dom=new JSDOM('<main></main><aside></aside>',{url:'https://console.test/#energy/market',runScripts:'outside-only'});
const w=dom.window, d=w.document, host=d.querySelector('main'), inspector=d.querySelector('aside');
const node=(tag,text,cls)=>{
  const n=d.createElement(tag);
  if(text!=null)n.textContent=text;
  if(cls)n.className=cls;
  return n;
};
const button=(label,click)=>Object.assign(node('button',label),{onclick:click});
const tick=()=>new Promise(r=>setTimeout(r,0));
const find=(root,label)=>[...root.querySelectorAll('button')].find(b=>b.textContent===label);
for(const name of ['energy','energy-market','chart-definition','deck-chart','lab-charts']){
  w.eval(fs.readFileSync('frontend/console/'+name+'.js','utf8'));
}
let seriesReads=[],revision=0;
const providers=Array.from({length:30},(_,i)=>({id:'10-'+(i+1),title:'Offer '+(i+1),provider:{}}));
const services={
  energyMarket:async()=>({providers}),energyAgreements:async player=>({player,bought:[],sold:[]}),
  chartCatalog:async()=>({sources:[{source:'provider',metrics:[{metric:'rate'}],subject:'provider'}]}),
  chartSeries:async (list,seconds)=>{
    assert.equal(seconds,604800);
    const ids=Array.from(list,s=>{assert.equal(s.source,'provider');assert.equal(s.metric,'rate');return s.subject;});
    seriesReads.push(ids);
    return {start_ms:5000,step_ms:1000,series:list.map((s,i)=>({...s,label:s.subject+' rate',unit:'rate',
      samples:100,samples_in_window:i,last_sample_ms:i?6000:1000,values:[2,2]}))};
  }
};
const inspect=(_,render)=>{const version=++revision;inspector.replaceChildren();render(inspector,()=>version===revision);};
w.ConsoleEnergyMarket({host,services,node,button,inspect,current:()=>true,player:'1-27'});
await tick();
find(host,'Terms').click();find(inspector,'Rate history').click();await tick();
assert.deepEqual(seriesReads,[['10-1']]);
assert.match(inspector.textContent,/0 samples in this window · Carried forward from/);
assert.equal(inspector.querySelectorAll('.metric-plot h3')[0].textContent,'10-1 rate');
const disclosure=host.querySelector('.market-rate-comparison');
disclosure.open=true;await tick();
const box=id=>host.querySelector('input[data-rate-provider][value="'+id+'"]');
box('10-2').click();
const page=host.querySelector('[aria-label="Published offers page"]');
page.value='1';page.dispatchEvent(new w.Event('change'));
box('10-26').click();
find(host,'Refresh offers').click();await tick();
assert.ok(host.querySelector('.market-rate-comparison').open);
assert.equal(box('10-26').checked,true);
const filter=host.querySelector('[aria-label="Find provider or owner"]');
filter.value='absent';filter.dispatchEvent(new w.Event('input'));
assert.equal(host.querySelector('input[data-rate-provider]'),null);
find(host,'View rate history').click();await tick();
assert.deepEqual(seriesReads.at(-1),['10-2','10-26']);
assert.equal(inspector.querySelectorAll('svg').length,2);
assert.match(inspector.textContent,/1 sample in this window · Last sample/);
assert.equal(inspector.querySelector('a').hash,'#lab/charts/providers/10-2,10-26');
const scale=inspector.querySelector('[aria-label="Axis scale"]');
scale.value='log';scale.dispatchEvent(new w.Event('change'));
const route=inspector.querySelector('a').hash;
assert.equal(route,'#lab/charts/providers/10-2,10-26?scale=log');
filter.value='';filter.dispatchEvent(new w.Event('input'));
for(const i of [1,3,4,5,6,7])box('10-'+i).click();
assert.equal(box('10-8').disabled,true);
host.querySelector('button[aria-label="Remove provider 10-26 from comparison"]').click();
assert.equal(box('10-8').disabled,false);
w.location.hash=route;
const lab=()=>w.ConsoleLabCharts({host,services,node,button,current:()=>true});
lab();await tick();
assert.deepEqual(seriesReads.at(-1),['10-2','10-26']);
assert.equal(host.querySelectorAll('.chart-series-list li').length,2);
assert.equal(host.querySelector('[aria-label="Axis scale"]').value,'log');
assert.equal(host.querySelector('[aria-label="Chart window"]').value,'604800');
const count=seriesReads.length;
for(const bad of ['1-3','10-2,10-2',Array.from({length:9},(_,i)=>'10-'+i).join(',')]){
  w.location.hash='#lab/charts/providers/'+bad;lab();await tick();
  assert.match(host.textContent,/one to eight distinct providers/);
}
assert.equal(seriesReads.length,count);
dom.window.close();
console.log('Verified offer terms, cross-page rate comparisons, filters, refresh, limits, sampling dates and editable Lab links.');
