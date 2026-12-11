import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const dom=new JSDOM('<main></main>',{runScripts:'outside-only',url:'http://localhost/#decks/saved/economy'});
const w=dom.window,d=w.document;
for(const file of ['transfers','guild-banks','decks','guild-treasury'])w.eval(fs.readFileSync('frontend/console/'+file+'.js','utf8'));
const node=(tag,text,cls)=>{const el=d.createElement(tag);if(text!=null)el.textContent=text;if(cls)el.className=cls;return el;};
const button=(text,fn)=>{const el=node('button',text);el.onclick=fn;return el;};
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
const card={id:'b',type:'banks',params:{sort:'collateral'}};
const records=[
  {guild_id:'0-2',name:'Two',denom:'uguild.0-2',ratio:0.9,collateral_exact:'9007199254740992',supply_exact:'2000000'},
  {guild_id:'0-3',name:'Three',denom:'uguild.0-3',ratio:0.8,collateral_exact:'9007199254740993',supply_exact:'1000000'},
  {guild_id:'0-4',name:'Four',denom:'uguild.0-4',ratio:null,collateral_exact:null,collateral:9e20,supply_exact:'0'}
];
let reads=0,seat=null,reply={banks:records};
const services={decks:async()=>({names:['economy'],titles:{economy:'Guild economy'}}),
  deck:async()=>({title:'Guild economy',cards:[card],seat}),guildBanks:async()=>{reads++;return reply;},
  transferStores:async()=>({guilds:[]}),guildBankHistory:async()=>({guild_id:'0-2',series:[]})};
const common={host:d.querySelector('main'),node,button,current:()=>true,services};
const mount=async()=>{w.ConsoleDecks(common);await tick();await tick();};
const names=()=>[...d.querySelectorAll('.guild-banks-table tbody a')].map(a=>a.textContent);
await mount();
assert.deepEqual(names(),['Three','Two','Four']);
assert.match(d.querySelector('.guild-banks-table tbody').textContent,/9,007,199,254\.740993/);
assert.equal(d.querySelector('.guild-banks-table tbody a').hash,'#guild/0-3/treasury');
const sort=d.querySelector('.deck-content select');sort.value='supply';sort.dispatchEvent(new w.Event('change'));
assert.deepEqual(names(),['Two','Three','Four']);
const find=d.querySelector('[aria-label="Find guild or token"]');find.value='UGUILD.0-4';find.dispatchEvent(new w.Event('input'));
assert.deepEqual(names(),['Four']);
assert.deepEqual([...d.querySelectorAll('.guild-banks-table tbody td')].map(c=>c.lastChild.textContent),['Unavailable','Unavailable','0']);
const refresh=[...d.querySelectorAll('button')].find(b=>b.textContent==='Refresh banks');
reply={};refresh.click();await tick();assert.match(d.body.textContent,/Could not read/);assert.deepEqual(names(),[]);
reply={banks:records};refresh.click();await tick();assert.deepEqual(names(),['Four']);
seat={owner:'1-9'};await mount();assert.deepEqual(names(),['Three','Two','Four']);
const before=reads;card.params.sort='unknown';await mount();assert.equal(reads,before);
w.ConsoleGuildTreasury({...common,guild:{guild_id:'0-2',me:{player_id:'1-1'}},
  inspect:(_,render)=>{const detail=node('div');d.body.append(detail);render(detail,()=>true);}});
await tick();
const treasuryReads=reads;
[...d.querySelectorAll('button')].find(b=>b.textContent==='Compare guild banks').click();
assert.deepEqual(names(),['Two','Three','Four']);assert.equal(reads,treasuryReads);
dom.window.close();
console.log('Guild bank comparison passed for saved and shared Decks, exact sorting, empty readings, refresh recovery and Treasury navigation.');
