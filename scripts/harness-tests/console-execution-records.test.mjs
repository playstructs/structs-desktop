import {JSDOM} from 'jsdom';import fs from 'node:fs';import assert from 'node:assert/strict';const dom=new JSDOM('<main></main>',{runScripts:'outside-only',url:'https://console.test'}),w=dom.window,d=w.document;w.eval(fs.readFileSync('frontend/console/execution.js','utf8'));const node=(tag,text,cls)=>{const n=d.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};const host=d.querySelector('main');w.ConsoleExecutionList({node,body:host,lines:[{id:'a',words:'Failed provider update',actor:'ORDER Sell',severity:'error',t_ms:3,subject:{kind:'provider',id:'10-2'},refs:[{kind:'provider',id:'10-2'},{kind:'planet',id:'1-2'}],lines:[{words:'No-ID attempt one',actor:'ORDER Sell',severity:'warn',t_ms:2}]},{id:'a',words:'Duplicate'},{words:'No-ID attempt two',actor:'PLAYER',severity:'warn',t_ms:1},{words:'Unsafe text <img src=x>',severity:'info',subject:{kind:'player',id:'1-1/extra'}}]});assert.equal(host.querySelectorAll('.execution-list>li').length,4);assert.match(host.textContent,/No-ID attempt one/);assert.match(host.textContent,/No-ID attempt two/);assert.doesNotMatch(host.textContent,/Duplicate/);assert.equal(host.querySelector('img'),null);assert.equal(host.querySelectorAll('a').length,1);assert.equal(host.querySelector('a').getAttribute('href'),'#lab/lookup/object/10-2');const severity=host.querySelector('[aria-label="Activity severity"]');severity.value='warn';severity.dispatchEvent(new w.Event('change'));assert.equal(host.querySelectorAll('.execution-list>li').length,2);const actor=host.querySelector('[aria-label="Activity actor"]');actor.value='PLAYER';actor.dispatchEvent(new w.Event('change'));assert.equal(host.querySelectorAll('.execution-list>li').length,1);assert.match(host.querySelector('.execution-list').textContent,/No-ID attempt two/);host.replaceChildren();
w.ConsoleExecutionList({node,body:host,lines:[{words:'Order failed',more:{request_id:'tx/job:42',player:'1-42'}}]});
assert.equal(host.querySelector('a').hash,'#lab/lookup/request/1-42/tx%2Fjob%3A42');
assert.equal(host.querySelector('.execution-references a').hash,'#lab/lookup/object/1-42');
const traceHost=node('section');host.append(traceHost);
let fail=false;
w.ConsoleRequestTrace({host:traceHost,node,button:(text,click)=>Object.assign(node('button',text),{onclick:click}),
  services:{assignmentTrace:async()=>{if(fail)throw Error('Disconnected');return {lines:[{words:'Order failed',more:{request_id:'r',player:'1-42'},subject:{kind:'replicant',id:'1-42'}}]};}},
  player:'1-42',requestId:'r',current:()=>true});
await new Promise(resolve=>setTimeout(resolve,0));
const record=traceHost.querySelector('.execution-list li');
assert.equal(record.querySelectorAll('.execution-references a').length,1);
record.querySelector('details').open=true;
fail=true;await traceHost.querySelector('button').onclick();
assert.match(traceHost.querySelector('[role=status]').textContent,/Showing trace read at .*Disconnected/);
assert.equal(traceHost.querySelector('.execution-list li'),record);
assert.equal(record.querySelector('details').open,true);
console.log('Execution records: unkeyed events retained, keyed duplicates removed, combined severity/actor filters and exact safe object links passed.');dom.window.close();
