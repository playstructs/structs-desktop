import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const dom=new JSDOM('<main></main><dialog><section></section></dialog>',{runScripts:'outside-only'}),w=dom.window,d=w.document;
for(const file of ['deck-behaviours','deck-editor','decks'])w.eval(fs.readFileSync('frontend/console/'+file+'.js','utf8'));
const node=(tag,text,cls)=>Object.assign(d.createElement(tag),{textContent:text??'',className:cls||''});
const button=(text,onclick)=>Object.assign(node('button',text),{type:'button',onclick});
const tick=()=>new Promise(r=>setTimeout(r,0));let saved=null,writes=0;
const services={profiles:async()=>({profiles:[]}),accountContext:async()=>({player_id:'1-2'}),decks:async()=>({names:saved?['mine']:[]}),deck:async()=>saved,saveDeck:async(name,before,draft)=>{
 assert.equal(name,undefined);assert.equal(before,undefined);writes++;saved=JSON.parse(JSON.stringify(draft));return {name:'mine'};
}};
d.querySelector('dialog').close=()=>{};
w.ConsoleDecks({host:d.querySelector('main'),node,button,current:()=>true,services,inspect:(_,render)=>{
 const body=d.querySelector('dialog section');body.replaceChildren();render(body,()=>true);
}});
await tick();
const click=text=>[...d.querySelectorAll('button')].find(b=>b.textContent===text).click();
const titles=['Power trader','Guild officer','Replicant operator','Hasher','Raid leader'];
for(const role of titles){
 click('New deck');const pick=[...d.querySelectorAll('.deck-starters button')].find(b=>b.querySelector('strong').textContent===role);
 const preview=pick.querySelector('span').textContent.split(' · ');pick.click();
 assert.equal(d.querySelector('form label input').value,role);
 assert.deepEqual([...d.querySelectorAll('.deck-edit-sections li > label:first-child input')].map(el=>el.value),preview);
 assert.equal(writes,0);
}
click('New deck');click('Start with a blank deck');assert.equal(d.querySelector('form label input').value,'');
click('New deck');d.querySelectorAll('.deck-starters button')[2].click();
d.querySelector('form label input').value='Night operator';click('Save deck');await tick();
assert.match(d.querySelector('.deck-content').textContent,/No Replicant Behaviours/);assert.equal(writes,1);assert.equal(saved.title,'Night operator');assert.equal(new Set(saved.cards.map(c=>c.id)).size,4);
assert.deepEqual(saved.cards.filter(c=>c.type==='page').map(c=>c.params.page),['config:profiles','config:loops','config:appearance']);
dom.window.close();console.log('Deck starters: five role previews, blank draft, editable names, independent section IDs and explicit save passed.');
