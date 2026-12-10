import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const dom=new JSDOM('<main></main>',{runScripts:'outside-only',url:'https://console.test/#energy'}),w=dom.window,d=w.document;
for(const name of ['energy','energy-production','energy-market'])w.eval(fs.readFileSync(`frontend/console/${name}.js`,'utf8'));
const node=(t,text,c)=>{const n=d.createElement(t);if(text!=null)n.textContent=text;if(c)n.className=c;return n;},button=(label,fn)=>{const n=node('button',label);n.onclick=fn;return n;},tick=()=>new Promise(r=>setTimeout(r,0)),click=label=>{const control=[...d.querySelectorAll('button,a')].find(b=>b.textContent===label);if(control.tagName==='A'){w.location.hash=control.hash;mount();}else control.click();};let reads=0;
const services={energy:async()=>({player_id:'1-1'}),stations:async()=>({substations:[]}),production:async()=>{reads++;return {rows:[{player_id:'1-1',role:'primary',name:'Alpha'},{player_id:'1-2',name:'Beta'}]};},energyMarket:async()=>({providers:[]}),energyAgreements:async player=>({player,bought:[],sold:[]})};
const mount=()=>w.ConsoleEnergy({host:d.querySelector('main'),node,button,services,inspect:()=>{},facts:()=>{},current:()=>true});mount();await tick();click('Production');await tick();assert.equal(d.querySelector('[aria-current=page]').textContent,'Production');const search=d.querySelector('input');search.value='Beta';search.dispatchEvent(new w.Event('input'));click('Refresh');await tick();assert.equal(reads,2);assert.equal(d.querySelector('input').value,'Beta');assert.equal(d.querySelectorAll('tbody tr').length,1);click('Market & agreements');await tick();assert.match(d.body.textContent,/Published offers/);click('Refresh');await tick();assert.match(d.body.textContent,/Published offers/);click('Overview');await tick();assert.match(d.body.textContent,/Energy lifecycle/);assert.equal(d.querySelector('[aria-current=page]').textContent,'Overview');
for(const [stage,filter] of [['extraction','mine'],['refining','refine']]){
  const link=d.querySelector('.energy-stages a[href="#energy/production/'+stage+'"]');
  w.location.hash=link.hash;mount();await tick();
  assert.equal(d.querySelector('[aria-label="Production filter"]').value,filter);
  click('Refresh');await tick();assert.equal(d.querySelector('[aria-label="Production filter"]').value,filter);
  click('Overview');await tick();
}
services.energy=async()=>{throw Error('Disconnected');};
services.energyAgreements=async()=>assert.fail('An account is required for agreements');
w.location.hash='#energy/market/sell';mount();await tick();
assert.match(d.body.textContent,/Published offers/);
assert.match(d.body.textContent,/Select an account to read agreements/);
assert.doesNotMatch(d.body.textContent,/Sell power|Could not open this view/);
assert.equal(d.querySelector('.control-rail').hidden,true);
services.energy=async()=>({player_id:'1-2'});
services.energyAgreements=async player=>({player,bought:[],sold:[]});
w.location.hash='#energy/market';
click('Refresh');await tick();assert.match(d.body.textContent,/Account 1-2/);
assert.match(d.body.textContent,/No agreements returned/);
assert.equal(d.querySelector('.control-rail').hidden,false);
console.log('Energy navigation: explicit views, refresh stays in view, production search survives reread and overview return passed.');dom.window.close();
