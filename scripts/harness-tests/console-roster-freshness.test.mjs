import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const dom=new JSDOM('<main></main><aside></aside>',{runScripts:'outside-only'}),w=dom.window,d=w.document;
w.eval(fs.readFileSync('frontend/console/roster-freshness.js','utf8'));
const node=(tag,text,cls)=>{const n=d.createElement(tag);n.textContent=text||'';if(cls)n.className=cls;return n;};
const button=(text,fn)=>{const b=node('button',text);b.onclick=fn;return b;};
const host=d.querySelector('main'),body=d.querySelector('aside');
function mount(info,rows=[]){host.replaceChildren();body.replaceChildren();w.ConsoleRosterFreshness({host,info,rows,node,button,inspect:(_,fn)=>fn(body),facts:(h,items)=>items.forEach(([k,v])=>h.append(node('p',k+': '+v)))});}
mount({readAt:Date.now(),rosterAt:Date.now()-60000,streamCurrent:true,perception:{age_s:2880,refresh_every_s:3600,last_event_age_s:2}});
assert.doesNotMatch(host.textContent,/refresh due/);host.querySelector('button').click();assert.match(body.textContent,/Full snapshot age: 48m/);assert.match(body.textContent,/Last applied event: 2s before this read/);assert.match(body.textContent,/Current at this read/);
mount({streamCurrent:false,perception:{age_s:2880,refresh_every_s:600}},[{err:'read failed'}]);assert.match(host.textContent,/1 unavailable/);assert.match(host.textContent,/refresh due/);host.querySelector('button').click();assert.match(body.textContent,/Not current/);assert.match(body.textContent,/Unavailable state filter/);
mount({perceptionRefreshing:true,perception:{age_s:800,refresh_every_s:600}});assert.match(host.textContent,/Full snapshot refreshing/);
mount();assert.match(host.textContent,/Source times not reported/);host.querySelector('button').click();assert.doesNotMatch(body.textContent,/Invalid Date|NaN|undefined/);
dom.window.close();console.log('Roster freshness: stream vs snapshot age, overdue refresh, failed rows and missing metadata passed.');
