import {JSDOM} from 'jsdom';import fs from 'node:fs';import assert from 'node:assert/strict';
const dom=new JSDOM('<main></main>',{runScripts:'outside-only'}),w=dom.window,d=w.document;
w.eval(fs.readFileSync('frontend/console/assignment-report.js','utf8'));
const node=(tag,text,cls)=>{const n=d.createElement(tag);n.textContent=text||'';if(cls)n.className=cls;return n;},button=(text,fn)=>{const b=node('button',text);b.onclick=fn;return b;};
const update=w.ConsoleAssignmentReport({host:d.querySelector('main'),node,button}),rows=Array.from({length:3024},(_,i)=>({id:'1-'+i,name:'Pilot '+i,state:i===3000?'Unconfirmed':'Confirmed',error:i===3000?'No acknowledgement':null,requestId:'req-'+i}));update({rows});assert.equal(d.querySelectorAll('li').length,50);
const filter=d.querySelector('select');filter.value='Unconfirmed';filter.dispatchEvent(new w.Event('change'));assert.equal(d.querySelectorAll('li').length,1);assert.match(d.querySelector('li').textContent,/req-3000/);
rows[0].state='Unconfirmed';update({rows});assert.equal(filter.value,'Unconfirmed');assert.equal(d.querySelectorAll('li').length,2);
const search=d.querySelector('input');search.value='req-3000';search.dispatchEvent(new w.Event('input'));assert.equal(d.querySelectorAll('li').length,1);assert.match(d.querySelector('li').textContent,/No acknowledgement/);
filter.value='All';search.value='';search.dispatchEvent(new w.Event('input'));d.querySelector('.pagination').lastChild.click();assert.match(d.querySelector('li').textContent,/Pilot 50/);dom.window.close();console.log('Assignment reports: 3024 outcomes, bounded rendering, failure/request search and filter retention passed.');
