import assert from 'node:assert/strict';
import fs from 'node:fs';
import {JSDOM} from 'jsdom';

const dom=new JSDOM('<main></main>',{runScripts:'outside-only'});
const w=dom.window,d=w.document,host=d.querySelector('main');
for(const file of ['services','transfers','map-action','player-explore','player-overview'])
  w.eval(fs.readFileSync('frontend/console/'+file+'.js','utf8'));
const player='1-271',primary='1-194',record={id:player,name:'Rook',planetId:''};
let row,submissions=0,fail=false,opened;
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
w.__TAURI__={core:{invoke:async(command,args)=>{
  switch(command){
    case 'mcp_player_profile':return {player_id:player,entity:{Player:record}};
    case 'mcp_roster':return {rows:[{player_id:primary,role:'primary'},row]};
    case 'terminal_player_explore':
      assert.equal(args.player,player);submissions++;
      if(fail)throw Error('Connection lost');
      return 'Explore submitted for '+player+' · tx ABC';
    default:throw Error(command);
  }
}}};
const services={...w.ConsoleServices,openMap:async id=>{opened=id;}};
const node=(tag,text)=>{const el=d.createElement(tag);if(text!=null)el.textContent=text;return el;};
const button=(label,click)=>{const el=node('button',label);el.onclick=click;return el;};
const find=label=>[...host.querySelectorAll('button')].find(el=>el.textContent===label);
async function mount(shared=false){
  w.ConsolePlayerOverview({host,player,services,node,button,shared,current:()=>true});await tick();
}
row={player_id:player,index:7,role:'raider'};
for(const invalid of [{index:0},{role:'founder'},{planet_id:'2-10'},{err:'read failed'}]){
  const good=row;row={...row,...invalid};await mount();assert.equal(find('Explore a planet'),undefined);row=good;
}
assert.equal(await services.canExplore(primary),false);
await mount(true);assert.equal(find('Explore a planet'),undefined);
await mount();find('Explore a planet').click();assert.match(host.textContent,/Rook · 1-271/);
find('Cancel').click();assert.equal(submissions,0);
find('Explore a planet').click();const confirm=find('Confirm Explore');confirm.click();confirm.click();await tick();
assert.equal(submissions,1);assert.match(host.textContent,/tx ABC/);assert.match(host.textContent,/No planet recorded yet/);
record.planetId='2-92';find('Check planet').click();await tick();find('Open planet map').click();
assert.equal(opened,'2-92');assert.equal(submissions,1);
await mount();assert.equal(find('Explore a planet'),undefined);
record.planetId='';fail=true;await mount();find('Explore a planet').click();find('Confirm Explore').click();await tick();
assert.match(host.textContent,/could not be confirmed.*Connection lost/);
find('Check planet').click();await tick();assert.equal(submissions,2);
dom.window.close();
console.log('Replicant Explore: eligibility, review, cancellation, single submission, uncertain receipt and exact map readback passed.');
