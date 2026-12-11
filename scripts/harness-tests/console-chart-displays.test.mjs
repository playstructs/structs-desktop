import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const dom=new JSDOM('<main></main>',{runScripts:'outside-only'}),w=dom.window,d=w.document,host=d.querySelector('main');
for(const f of ['chart-definition','lab-charts'])w.eval(fs.readFileSync('frontend/console/'+f+'.js','utf8'));
const node=(tag,text,cls)=>{const n=d.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
const draw=(values,display)=>{host.replaceChildren();const data={start_ms:0,step_ms:1000,series:[{source:'stat',metric:'power',unit:'mw',values}]},before=JSON.stringify(data);w.ConsoleMetricPlots({host,node,data,display});assert.equal(JSON.stringify(data),before);assert.doesNotMatch(host.innerHTML,/NaN|Infinity/);};
draw([0,10,null,100,-20],{mode:'bars'});assert.equal(host.querySelectorAll('rect').length,4);assert.match(host.textContent,/-20 mW/);assert.equal(host.querySelectorAll('tbody tr').length,5);
draw([1,10,null,100,1000],{mode:'area',scale:'log'});assert.equal(host.querySelector('path[fill-opacity]').getAttribute('d').split('Z').length-1,2);assert.equal(host.querySelector('path[fill="none"]').getAttribute('d').split('M').length-1,2);
draw([0,-3,10,100],{scale:'log'});assert.match(host.textContent,/zero and negative values are omitted/);assert.equal(host.querySelectorAll('tbody tr').length,4);const cursor=host.querySelector('input');cursor.value=1;cursor.dispatchEvent(new w.Event('input'));assert.match(host.querySelector('.metric-plot>p').textContent,/-3 mW · Outside logarithmic scale/);
draw([0,null,5,10],{index:'1'});assert.match(host.textContent,/Index 200/);assert.deepEqual([...host.querySelectorAll('tbody tr')].map(r=>r.lastChild.textContent),['0','No reading','100','200']);
draw([0,null,0],{index:'1'});assert.equal(host.querySelector('svg'),null);assert.match(host.textContent,/No non-zero reading/);assert.equal(host.querySelectorAll('tbody tr').length,3);
draw([0,-1,null],{scale:'log'});assert.equal(host.querySelector('svg'),null);assert.match(host.textContent,/No positive readings/);
for(const v of [0.001,100,Number.MIN_VALUE,1e308])draw([v,v],{scale:'log'});
host.replaceChildren();w.ConsoleMetricPlots({host,node,data:{start_ms:0,step_ms:60000,series:[
 {source:'stat',metric:'power',unit:'mw',values:[null,20,20,4]},
 {source:'stat',metric:'load',unit:'mw',values:[1,null,8,3]}
]}});
const plots=host.querySelectorAll('.metric-plot'),timeCursor=host.querySelector('input');
plots[0].querySelectorAll('.metric-extremes button')[1].click();
assert.equal(timeCursor.value,'1');assert.equal(d.activeElement,timeCursor);
assert.match(plots[1].querySelector('p').textContent,/No reading/);
plots[1].querySelectorAll('.metric-extremes button')[1].click();
assert.equal(timeCursor.value,'2');assert.equal(plots[0].querySelector('p').textContent,'20 mW');
const series=[
  {source:'provider',metric:'rate',subject:'10-6',unit:'rate',values:[2,4]},
  {source:'provider',metric:'rate',subject:'10-9',unit:'rate',values:[8,6]},
  {source:'provider',metric:'rate',subject:'10-11',unit:'rate',error:'Offline',values:[100]},
  {source:'stat',metric:'ore',subject:'2-4',unit:'ore',values:[4,100]}
];
function compare(display){
  host.replaceChildren();w.ConsoleMetricPlots({host,node,data:{start_ms:0,step_ms:1000,series},display});
  return [...host.querySelectorAll('svg')].map(svg=>[...svg.querySelectorAll('text')].map(t=>t.textContent));
}
assert.deepEqual(compare({}),[['0','8'],['0','8'],['0','100']]);
assert.deepEqual(compare({scale:'log'}),[['2','8'],['2','8'],['4','100']]);
assert.deepEqual(compare({index:'1'}),Array(3).fill(['0',(2500).toLocaleString()]));
assert.match(host.querySelector('.metric-extremes').textContent,/High 200 index/);
series[0].values=[-1e308];series[1].values=[1e308];
compare({});assert.doesNotMatch(host.querySelector('svg').innerHTML,/NaN|Infinity/);
assert.throws(()=>draw([1],{mode:'pie'}),/Unsupported/);
console.log('Chart displays: signed bars, area gaps, logarithmic exclusions, indexing with zero/missing baselines, unchanged raw tables, flat log domains and finite SVG geometry passed.');w.close();
