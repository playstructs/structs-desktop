import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const dom=new JSDOM('<main></main>',{runScripts:'outside-only'}),w=dom.window,d=w.document;
for(const name of ['map-action','fleet-move','decks'])w.eval(fs.readFileSync('frontend/console/'+name+'.js','utf8'));
const node=(tag,text,cls)=>Object.assign(d.createElement(tag),{textContent:text??'',className:cls||''});
const button=(label,fn)=>Object.assign(node('button',label),{onclick:fn,type:'button'});
const facts=(host,rows)=>rows.forEach(([key,value])=>host.append(node('p',key+' '+value)));
const tick=()=>new Promise(r=>setTimeout(r,0));
let id='1-271',type='fleet',seat,primary='1-194',held=true,reads=0;
const opened=[],players=[],maps=[];
w.ConsoleFleetMove=ctx=>opened.push(ctx.player);
const services={
  decks:async()=>({names:['Fleet']}),
  deck:async()=>({cards:[{id:'f',type,params:{id}}],seat}),
  accountContext:async()=>{reads++;return {player_id:primary};},
  fleetPosition:async player=>{players.push(player);return {player,fleet_id:'9-38',at:'2-27',home:'2-21',locally_held:held,height:7920};},
  openMap:async target=>maps.push(target)
};
const mount=async()=>{w.ConsoleDecks({host:d.querySelector('main'),services,node,button,facts,current:()=>true});await tick();await tick();};
const control=name=>[...d.querySelectorAll('button')].find(b=>b.textContent===name);
const open=()=>control('Open fleet controls');

await mount();
assert.match(d.body.textContent,/Current planet 2-27/);assert.match(d.body.textContent,/Observed block 7,920/);
control('Follow fleet').click();control('View current planet').click();await tick();
assert.deepEqual(maps,['9-38','2-27']);
assert.equal(opened.length,0);open().click();await tick();assert.deepEqual(opened,['1-271']);assert.equal(reads,0);
id='';await mount();assert.equal(players.at(-1),'1-194');
primary='1-198';open().click();await tick();assert.equal(opened.length,1);assert.match(d.body.textContent,/Active player changed/);
control('Refresh position').click();await tick();open().click();await tick();assert.equal(opened.at(-1),'1-198');
primary='1-194';id='9-1';await mount();assert.equal(open(),undefined);
const previousReads=reads;
id='1-271';seat={owner:'1-9'};await mount();assert.equal(open(),undefined);assert.equal(players.at(-1),'1-271');
id='primary';await mount();assert.equal(players.at(-1),'1-9');assert.equal(reads,previousReads);
control('View player’s planet').click();await tick();assert.equal(maps.at(-1),'2-21');
seat={};const previousPositions=players.length;await mount();assert.equal(players.length,previousPositions);assert.equal(reads,previousReads);
seat=undefined;held=false;id='1-271';await mount();assert.equal(open(),undefined);assert.ok(control('Follow fleet'));
const normal=services.fleetPosition;
services.fleetPosition=async()=>({player:'1-999',fleet_id:'9-38'});await mount();
assert.match(d.body.textContent,/No matching fleet/);assert.equal(control('Follow fleet'),undefined);
services.fleetPosition=normal;control('Refresh position').click();await tick();assert.ok(control('Follow fleet'));
seat=undefined;type='provider';id='10-7';let provider;w.ConsoleEnergyProviders=ctx=>provider=ctx;await mount();[...d.querySelectorAll('button')].find(b=>b.textContent==='Open provider controls').click();await tick();assert.equal(provider.selectedProvider,'10-7');assert.equal(provider.player,'1-194');id='';await mount();[...d.querySelectorAll('button')].find(b=>b.textContent==='Open provider controls').click();await tick();assert.equal(provider.selectedProvider,undefined);type='substation';id='4-12';let station;w.ConsoleSubstations=ctx=>station=ctx;await mount();[...d.querySelectorAll('button')].find(b=>b.textContent==='Open substation controls').click();await tick();assert.equal(station.selectedStation,'4-12');assert.equal(station.player,'1-194');id='10-7';await mount();assert.match(d.body.textContent,/exact substation ID/);seat={owner:'1-9'};id='4-12';await mount();assert.ok(![...d.querySelectorAll('button')].some(b=>b.textContent==='Open substation controls'));dom.window.close();console.log('Saved fleet: exact player, current primary resolution, invalid ID and shared-owner isolation passed.');
