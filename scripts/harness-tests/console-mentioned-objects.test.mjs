import fs from 'node:fs';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';

const dom=new JSDOM('<main></main><aside></aside><textarea></textarea>',{runScripts:'outside-only',url:'https://console.test/#comms/0-1/room'});
const w=dom.window,d=w.document,host=d.querySelector('main'),modal=d.querySelector('aside');
for(const file of ['energy','energy-market','message-text','object-summary','message'])w.eval(fs.readFileSync('frontend/console/'+file+'.js','utf8'));
const node=(tag,text,cls)=>{const n=d.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
const button=(text,fn)=>Object.assign(node('button',text),{onclick:fn});
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
const find=(root,label)=>[...root.querySelectorAll('button')].find(b=>b.textContent===label);
const reads=[],network={as_player:'1-27'};
let offers,inspections=0,pendingSummary;
const offer={id:'10-6',title:'Provider 10-6',policy:'openMarket',provider:{rate_amount:2,rate_denom:'ualpha',capacity_min:100,capacity_max:8000,duration_min:2,duration_max:9}};
const services={
  objectSummaries:async ids=>{
    reads.push([...ids]);
    if(pendingSummary)return pendingSummary;
    return {refs:ids.map(id=>({id,title:'Object '+id,rows:[{label:'Observed',value:'Available'}]}))};
  },
  accountContext:async()=>({player_id:'1-27'}),
  energyMarket:()=>new Promise(resolve=>{offers=resolve;})
};
const inspect=(_,draw)=>{inspections++;modal.replaceChildren();draw(modal,()=>true);};
host.append(w.ConsoleMessageContent({node,button,inspect,services,network,message:{body:'Move 9-2 to 2-11. Ask about 10-6.'},current:()=>true}));
d.querySelector('textarea').value='Keep this draft.';
const ref=id=>host.querySelector('.message-prose a[href$="/'+id+'"]');
assert.equal(reads.length,0);
ref('9-2').click();await tick();assert.deepEqual(reads,[['9-2']]);
assert.equal(host.querySelector('.reference-controls > a').hash,'#spectator/fleet/9-2');
assert.equal(w.location.hash,'#comms/0-1/room');
ref('10-6').click();await tick();
assert.equal(ref('9-2').getAttribute('aria-expanded'),'false');
find(host,'View offer').click();ref('10-6').click();offers({providers:[offer]});await tick();
assert.equal(inspections,0);assert.equal(host.querySelector('.shared-object'),null);
ref('10-6').click();await tick();find(host,'View offer').click();offers({providers:[]});await tick();
assert.match(host.textContent,/no published offer/);
find(host,'View offer').click();offers({providers:[offer]});await tick();
assert.match(modal.textContent,/2 ualpha/);assert.ok(find(modal,'Arrange rental'));
assert.equal(d.querySelector('textarea').value,'Keep this draft.');
network.as_player='1-88';
const old=host.querySelector('.message-body');old.replaceWith(old.withEditedText('Try 10-6 instead.'));
ref('10-6').click();await tick();find(host,'View offer').click();offers({providers:[offer]});await tick();
assert.match(modal.textContent,/Speaking as 1-88/);assert.equal(find(modal,'Arrange rental'),undefined);
let finish;
pendingSummary=new Promise(r=>{finish=r;});ref('10-6').click();ref('10-6').click();
host.replaceChildren(node('p','Message removed.'));
finish({refs:[{id:'10-6',title:'Late quote'}]});await tick();
assert.equal(host.textContent,'Message removed.');
dom.window.close();
console.log('Verified in-message reference expansion, exact reads, editable messages, stale response isolation and actor-aware offer review.');
