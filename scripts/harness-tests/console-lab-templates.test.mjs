import assert from 'node:assert/strict';
import fs from 'node:fs';
import {JSDOM} from 'jsdom';

const dom = new JSDOM('<main></main>', {runScripts:'outside-only', url:'https://console.test/#lab/charts'});
const w = dom.window;
const host = w.document.querySelector('main');
const node = (tag, text, cls) => {
  const el = w.document.createElement(tag);
  if (text != null) el.textContent = text;
  if (cls) el.className = cls;
  return el;
};
const button = (text, fn) => Object.assign(node('button', text), {onclick:fn});
const tick = () => new Promise(resolve => setTimeout(resolve, 0));
for (const file of ['chart-definition','chart-library','lab-charts']) {
  w.eval(fs.readFileSync('frontend/console/'+file+'.js','utf8'));
}

const reads = [];
let provideContext;
const services = {
  chartCatalog: async () => ({sources:[{source:'provider',subject:'provider',
    metrics:[{metric:'rate'}],known:Array.from({length:10},(_,i)=>'10-'+(10-i))}]}),
  chartSeries: async (requests,seconds) => {
    reads.push({requests,seconds});
    return {start_ms:100,step_ms:1000,series:requests.map(r=>({...r,values:[0,4]}))};
  },
  chartContext: () => new Promise(resolve => { provideContext = resolve; }),
  savedCharts: async () => [{name:'Fleet reserves',params:{template:'RESERVES'}}]
};
w.ConsoleLabCharts({host,services,node,button,current:()=>true});
await tick();
const select = host.querySelector('label select');
const action = label => [...host.querySelectorAll('button')].find(b=>b.textContent===label);
function open(key) {
  select.value=key;
  select.dispatchEvent(new w.Event('change'));
  (action('Open chart') || action('Replace current series')).click();
}
assert.equal(Array.from(select.options).filter(option=>option.value).length,11);
open('TRAFFIC');
await tick();
assert.equal(reads.at(-1).seconds,604800);
assert.equal(reads.at(-1).requests.length,4);
assert.equal(host.querySelector('[aria-label="Chart style"]').value,'bars');
assert.equal(host.querySelectorAll('svg').length,4);

open('RESERVES');
provideContext(null);
await tick();
assert.match(host.textContent,/Primary player unavailable/);
assert.equal(host.querySelectorAll('svg').length,4);
assert.equal(reads.length,1);

open('LOAD');
open('OFFERS');
provideContext({player_id:'1-27'});
await tick();
assert.deepEqual(Array.from(reads.at(-1).requests,r=>r.subject),Array.from({length:8},(_,i)=>'10-'+(i+1)));
assert.match(host.textContent,/first 8 of 10/);
assert.equal(reads.length,2);

const saved=host.querySelector('[aria-label="Saved chart"]');
saved.value='Fleet reserves';
action('Load chart').click();
open('PULSE');
provideContext({player_id:'1-27'});
await tick();
assert.equal(reads.at(-1).seconds,3600);
assert.equal(host.querySelectorAll('svg').length,3);
assert.equal(host.querySelector('[aria-label="Chart style"]').value,'line');
open('LOAD');
const period=host.querySelector('[aria-label="Chart window"]');
period.value='21600';
period.dispatchEvent(new w.Event('change'));
provideContext({player_id:'1-27'});
await tick();
assert.equal(reads.length,3);
assert.equal(period.value,'21600');
assert.equal(host.querySelector('svg'),null);
dom.window.close();
console.log('Built-in charts open from Lab with native settings, subject notes and editable series. Failed and superseded selections preserve the draft.');
