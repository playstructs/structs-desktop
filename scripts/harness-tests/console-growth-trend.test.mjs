import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const dom=new JSDOM('<main></main>',{runScripts:'outside-only'});
const w=dom.window,host=w.document.querySelector('main');
w.eval(fs.readFileSync('frontend/console/growth-trend.js','utf8'));
const node=(tag,text,cls)=>Object.assign(w.document.createElement(tag),{textContent:text??'',className:cls||''});
const dayMs=86400000,end=Date.parse('2026-12-10T00:00:00Z');
const days=Array.from({length:60},(_,i)=>new Date(end-(59-i)*dayMs).toISOString().slice(0,10));
const mount=(dates,joins,activations)=>{
  host.replaceChildren();
  w.ConsoleGrowthTrend({host,node,segment:{pirate_series:{days:dates,series:{new:joins,activations}}},generatedMs:end+12*3600000});
};
const joins=days.map((_,i)=>i),acts=days.map((_,i)=>i%6===0?null:i%5);
mount(days,joins,acts);
assert.equal(host.querySelectorAll('tbody tr').length,30);
assert.match(host.querySelector('.growth-trend-readout').textContent,/2026-12-10 · Partial day.*Players joined · 59.*First activations · 4/);
const slider=host.querySelector('input[type=range]'),range=host.querySelector('select');
const shared=host.querySelector('[type=checkbox]');
const ceiling=()=>host.querySelectorAll('.growth-trend-measure small')[1].textContent;
assert.equal(ceiling(),'0–4 players');shared.checked=true;shared.dispatchEvent(new w.Event('change'));assert.equal(ceiling(),'0–59 players');
const peaks=host.querySelectorAll('button');
peaks[1].click();assert.match(slider.getAttribute('aria-valuetext'),/First activations · 4/);assert.equal(w.document.activeElement,slider);
assert.match(peaks[0].parentElement.textContent,/1,335 recorded/);
range.value='7';range.dispatchEvent(new w.Event('change'));
assert.equal(host.querySelectorAll('tbody tr').length,7);
slider.value='1';slider.dispatchEvent(new w.Event('input'));
assert.match(slider.getAttribute('aria-valuetext'),/2026-12-05.*Players joined · 54.*First activations · Unavailable/);
range.value='60';range.dispatchEvent(new w.Event('change'));
assert.equal(slider.value,'54');assert.equal(host.querySelectorAll('[data-current]').length,2);
assert.ok(host.querySelector('[data-measure="activations"] [data-current] .missing'));
const lane=host.querySelector('.growth-trend-lane');
lane.getBoundingClientRect=()=>({left:10,width:600});
lane.dispatchEvent(new w.MouseEvent('click',{clientX:11}));
assert.equal(slider.value,'0');assert.equal(w.document.activeElement,slider);
assert.match(slider.getAttribute('aria-valuetext'),/Players joined · 0/);
mount(['2026-12-07','2026-12-09'],[3,0],[1]);
assert.equal(host.querySelectorAll('tbody tr').length,3);
assert.match(host.querySelectorAll('tbody tr')[1].textContent,/2026-12-08UnavailableUnavailable/);
assert.equal(host.querySelector('[data-measure="activations"] .zero'),null);
assert.doesNotMatch(host.textContent,/Partial day/);
for(const invalid of [['2026-02-31'],['2026-12-09','2026-12-08'],['2026-12-11'],[]]){
  mount(invalid,[],[]);assert.equal(host.querySelector('input'),null);
}
console.log('Growth trend: UTC buckets, shared scale, partial day, date selection, gaps and malformed series passed.');
dom.window.close();
