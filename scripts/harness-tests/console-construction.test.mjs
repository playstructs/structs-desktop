import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const dom=new JSDOM('<main></main>',{url:'https://local.test/console/#decks',runScripts:'outside-only'});
const w=dom.window,d=w.document,host=d.querySelector('main');
for(const file of ['services','map-action','planet-construction','decks'])w.eval(fs.readFileSync('frontend/console/'+file+'.js','utf8'));
const node=(tag,text,cls)=>Object.assign(d.createElement(tag),{textContent:text??'',className:cls||''});
const button=(text,onclick)=>Object.assign(node('button',text),{type:'button',onclick});
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
const player='1-37',planet='2-12';
const snapshot={planet_id:planet,planet_observed:true,owner:player,local_owners:{[player]:'Helm'},height:103,
  slots:{space:1,land:2,air:4,water:0},open_planet_slots:{space:[],land:[1],water:[]},structs:[
    {category:'fleet',ambit:'land',slot:1,type_name:'Frigate'},
    {category:'planet',ambit:'land',slot:0,type_name:'Ore Extractor'}
  ]};
const catalog=[
  {category:'planet',possible_ambit:4,name:'Field Generator',build_charge:0},
  {category:'planet',possible_ambit:4,name:'Ore Extractor',build_charge:9},
  {category:'planet',possible_ambit:2,name:'Water only',build_charge:3},
  {category:'fleet',possible_ambit:4,name:'Fleet only',build_charge:1}
];
let reads=0,sends=[],state,card,seat,hold;
w.__TAURI__={core:{invoke:async(command,args)=>{
  if(command==='mcp_raid_state'){reads++;assert.equal(args.planetId,planet);if(hold)await hold;return structuredClone({snapshot:state,catalog});}
  if(command==='mcp_struct_act'){sends.push(JSON.parse(JSON.stringify(args)));return 'Queued · receipt test-4';}
  throw Error(command);
}}};
const services={...w.ConsoleServices,decks:async()=>({names:['Construction']}),deck:async()=>({cards:[card],seat})};
const click=text=>[...host.querySelectorAll('button')].find(b=>b.textContent===text).click();
async function mount(id=planet){
  card={id:'build-1',type:'build',params:id?{id}:{}};state=structuredClone(snapshot);
  w.ConsoleDecks({host,services,node,button,current:()=>true});await tick();await tick();
}
function choose(){
  host.querySelector('[aria-label="land slot 2 · Open"]').click();
  const select=host.querySelector('.construction-selection select');
  assert.deepEqual([...select.options].map(o=>o.value),['Field Generator','Ore Extractor']);
  assert.match(host.querySelector('.construction-selection').textContent,/0 charge/);
  select.value='Ore Extractor';select.dispatchEvent(new w.Event('change'));click('Review build');
  assert.match(host.querySelector('.construction-selection').textContent,/9 charge · Signing as 1-37/);
}
await mount();
assert.match(host.textContent,/Slots unavailable/);assert.match(host.textContent,/Ore Extractor/);
assert.equal(host.querySelectorAll('.construction-slot button,button.construction-slot').length,1);
choose();assert.equal(sends.length,0);click('Build Ore Extractor');await tick();
assert.deepEqual(sends,[{player,exactPlayer:true,action:'build',args:{struct_type:'Ore Extractor',ambit:'land',slot:1}}]);
assert.match(host.textContent,/receipt test-4/);
for(const change of [s=>s.open_planet_slots.land=[],s=>s.owner='1-8',s=>s.local_owners={},s=>s.planet_observed=false]){
  await mount();choose();change(state);click('Build Ore Extractor');await tick();assert.equal(sends.length,1);
}
await mount();choose();let release;hold=new Promise(r=>release=r);click('Build Ore Extractor');host.replaceChildren();release();await tick();hold=null;assert.equal(sends.length,1);
seat={owner:'1-8'};await mount();assert.match(host.textContent,/Read only/);assert.equal(host.querySelectorAll('button.construction-slot').length,0);
seat=null;const before=reads;await mount('');assert.equal(reads,before);
host.querySelector('.deck-content input').value=planet;host.querySelector('.deck-content form').dispatchEvent(new w.Event('submit',{cancelable:true}));await tick();
assert.equal(host.querySelectorAll('button.construction-slot').length,1);
dom.window.close();console.log('Construction Deck: planet occupancy, catalogue, shared seats, exact signer and pre-submit changes passed.');
