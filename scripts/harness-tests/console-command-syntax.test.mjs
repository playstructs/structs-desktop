import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const dom=new JSDOM('<main></main>',{runScripts:'outside-only',url:'https://console.test/'}),w=dom.window,d=w.document;
for(const file of ['destinations','command-syntax','lab-lookup'])w.eval(fs.readFileSync('frontend/console/'+file+'.js','utf8'));
const syntax=w.ConsoleCommandSyntax;
assert.equal(syntax.parse('Open Comms').hash,'#comms');
assert.equal(syntax.parse('Open Comms window').chatWindow,true);
assert.ok(syntax.suggestions('standalone chat').some(command=>command.chatWindow));
w.__BOARD_WEB__=true;
w.eval(fs.readFileSync('frontend/console/destinations.js','utf8'));
assert.equal(syntax.parse('Open Comms window'),null);
assert.equal(syntax.parse('Open Comms').hash,'#comms');
delete w.__BOARD_WEB__;
w.eval(fs.readFileSync('frontend/console/destinations.js','utf8'));
assert.equal(syntax.parse('Trace Order Cluster work').hash,'#lab/operations/order/cluster_work');
assert.equal(syntax.claims('Trace Order'),true);
assert.equal(syntax.parse('Trace Order Unknown'),null);
assert.equal(syntax.suggestions('Trace Order repl')[0].label,'Trace Order Replicate');
for(const label of ['Open replication queue','Queue Replicants','Queue births'])assert.equal(syntax.parse(label).hash,'#armada/replication/queue');
for(const label of ['Open replication limits','Open roster ceiling'])assert.equal(syntax.parse(label).hash,'#armada/replication');
assert.equal(syntax.parse('Message Replicant 1-29').hash,'#comms/player/1-29');
assert.equal(syntax.parse('Message player 2-29'),null);
assert.ok(syntax.suggestions('1-29').some(row=>row.label==='Message player 1-29'));
const requestCommand=syntax.parse('Trace request tx/job:42 for Replicant 1-42');
assert.equal(requestCommand.hash,'#lab/lookup/request/1-42/tx%2Fjob%3A42');
assert.equal(syntax.suggestions(requestCommand.label)[0].hash,requestCommand.hash);
assert.equal(syntax.claims('Trace request'),true);assert.match(syntax.hint('Trace request'),/for player/);
assert.equal(syntax.parse('Trace request tx-42 for player 2-42'),null);
for(const stage of ['Acquisition','Activation','Retention']){
 const route='#lab/growth/'+stage.toLowerCase();
 assert.equal(syntax.parse('Open '+stage).hash,route);
 assert.ok(syntax.suggestions(stage).some(result=>result.hash===route));
}
for(const [kind,id] of [['planet','2-4410'],['fleet','9-2']]){
 const results=syntax.suggestions(id);
 assert.equal(results[0].label,'Inspect '+kind+' '+id);
 const map=results[1];assert.equal(map.label,'Open '+kind+' map '+id);assert.equal(map.mapId,id);
 assert.equal(syntax.parse(map.label).hash,'#spectator/'+kind+'/'+id);
 const watch=results[2];assert.equal(watch.label,(kind==='planet'?'Watch planet ':'Follow fleet ')+id);
 assert.equal(syntax.parse(watch.label).hash,map.hash);assert.equal(watch.mapId,undefined);
 const discuss=results[3];assert.equal(discuss.hash,'#comms/object/'+id);assert.equal(syntax.parse(discuss.label).hash,discuss.hash);
 const guards=kind==='planet'?['Inspect planet defences '+id]:[];
 assert.deepEqual(Array.from(results.slice(4),r=>r.label),guards);
 w.__BOARD_WEB__=true;assert.deepEqual(Array.from(syntax.suggestions(id),r=>r.label),[results[0].label,watch.label,discuss.label,...guards]);delete w.__BOARD_WEB__;

}
for(const q of ['Follow fleet 2-4410','Watch planet 9-2','Watch planet 2-1/extra','Follow fleet']){
 assert.equal(syntax.parse(q),null);assert.equal(syntax.claims(q),true);assert.ok(syntax.hint(q));
}
const guardRoute='#spectator/planet/2-4410/guards';
assert.equal(syntax.parse('Inspect planet defences 2-4410').hash,guardRoute);
assert.equal(syntax.contextForRoute(guardRoute).title,'Planet 2-4410');
assert.equal(syntax.parse('Inspect planet defences 9-2'),null);
assert.match(syntax.hint('Inspect planet defences'),/defences 2-/);
assert.equal(syntax.parse('Discuss fleet 2-4410'),null);
assert.equal(syntax.parse('Open fleet map 2-4410'),null);
assert.equal(syntax.parse('Open planet map 2-4410/extra'),null);
for(const [name,id] of [['Raid','raid'],['Cluster work','cluster_work'],['Rebuild losses','rebuild_losses'],['Damage control','damage_control']])assert.equal(syntax.parse('Inspect Order '+name).hash,'#armada/orders/'+id);
assert.equal(syntax.suggestions('Inspect Order').length,14);
assert.equal(syntax.suggestions('Inspect Order Cluster').length,2);
assert.equal(syntax.suggestions('Inspect Order missing').length,0);
assert.equal(syntax.parse('Inspect Order cluster_sign').hash,'#armada/orders/cluster_sign');
for(const query of ['Inspect Order missing','Inspect Order raid/extra','Inspect Order'])assert.equal(syntax.parse(query),null);

for(const [name,route] of [['Guild administrators','administrators'],['Guild rank permissions','permissions'],['Guild settings','settings'],['Guild diplomacy','diplomacy'],['Guild targets','targets'],['Guild conversations','conversations']])assert.equal(syntax.parse('Open '+name).hash,'#guild/'+route);
for(const q of ['Open Substation controls','substations','station caps'])assert.equal(syntax.parse(q).hash,'#energy/substations');
for(const q of ['Open Guild inbox','Guild invitations','Membership requests'])assert.equal(syntax.parse(q).hash,'#guild/inbox');
for(const [command,path] of [['Compare a rental','compare'],['Compare offers','compare'],['Your agreements','agreements'],['agreements','agreements'],['Manage providers','providers']])
 assert.equal(syntax.parse(command).hash,'#energy/market/'+path);
for(const query of ['Compare a rental','Compare offers','Open Compare a rental']){
 const command=syntax.parse(query);
 assert.equal(command.label,'Compare a rental');
 assert.equal(command.key,'Open Compare a rental');
 assert.equal(command.hash,'#energy/market/compare');
}
assert.equal(syntax.suggestions('rental').find(c=>c.hash==='#energy/market/compare').label,'Compare a rental');
assert.equal(syntax.parse('Open Energy market').hash,'#energy/market');
assert.equal(syntax.parse('Open   Energy   market').hash,'#energy/market');
for(const query of ['Inspect','Inspect planet','Inspect planet 1-9','Find player','Open missing']) {
 assert.equal(syntax.claims(query),true);
 assert.equal(syntax.suggestions(query).length,0);
 assert.ok(syntax.hint(query));
}
for(const query of ['4-17','station 4-17','Inspect substation 4-17']){
 const options=syntax.suggestions(query);
 assert.deepEqual(Array.from(options,x=>x.hash),['#lab/lookup/object/4-17','#energy/station/4-17','#armada/station/4-17/affected','#energy/distribution/4-17','#energy/substations/4-17','#energy/providers/4-17']);
 for(const option of options)assert.equal(syntax.parse(option.label).hash,option.hash);
}
for(const query of ['Review power contribution to 1-17','Open affected Replicants at 4-17/extra']){
 assert.equal(syntax.parse(query),null);assert.equal(syntax.claims(query),true);assert.ok(syntax.hint(query));
}
assert.equal(syntax.suggestions('capacity provider').some(o=>o.hash==='#energy/market/compare'),true);
assert.equal(syntax.suggestions('Inspect planet 2-8')[1].mapId,'2-8');
assert.equal(syntax.suggestions('Inspect fleet 2-8').length,0);
const scoped=syntax.suggestions('0-53');
assert.equal(scoped[0].hash,'#lab/lookup/object/0-53');
assert.equal(scoped[1].hash,'#guild/0-53');assert.equal(scoped[2].hash,'#guild/0-53/defence');
for(const item of scoped)assert.equal(syntax.parse(item.label).hash,item.hash);
assert.equal(syntax.parse('Open guild 0-53').hash,'#guild/0-53');
assert.equal(syntax.parse('Open guild rank permissions 0-53').hash,'#guild/0-53/permissions');
assert.equal(syntax.parse('Open guild inbox 0-53'),null);assert.equal(syntax.parse('Open guild members 1-53'),null);
const charts=[{name:'Ore trend',word:'ORE'},{name:'Power demand',word:'DEMAND'}];
assert.equal(syntax.parse('Open chart ore',charts).hash,'#lab/charts/saved/Ore%20trend');
assert.ok(syntax.suggestions('demand',charts).some(d=>d.label==='Open chart Power demand'));
assert.equal(syntax.suggestions('Open chart Or',charts)[0].label,'Open chart Ore trend');
assert.equal(syntax.suggestions('Open chart',charts).length,2);
assert.equal(syntax.suggestions('Inspect',charts).length,0);
assert.equal(syntax.claims('ROOM 2-1'),false);
assert.equal(syntax.claims('opening'),false);
assert.equal(syntax.parse('Inspect planet 2-4410').hash,'#lab/lookup/object/2-4410');
assert.equal(syntax.parse('Inspect Replicant 1-9').label,'Inspect Replicant 1-9');
assert.equal(syntax.parse('substation 4-7').label,'Inspect station 4-7');
assert.equal(syntax.parse('2-4410').label,'Inspect planet 2-4410');
assert.equal(syntax.parse('Inspect planet 1-9'),null);
assert.equal(syntax.parse('Inspect planet 2-1/extra'),null);
assert.equal(syntax.parse('Find player Vesk & Orrin').hash,'#lab/lookup/find/Vesk%20%26%20Orrin');
assert.ok(syntax.suggestions('').every(item=>syntax.parse(item.label)?.hash===item.hash));
assert.equal(syntax.suggestions('Inspect fleet 9-2')[0].label,'Inspect fleet 9-2');
const node=(tag,text)=>{const el=d.createElement(tag);if(text!=null)el.textContent=text;return el;},button=(text,fn)=>{const el=node('button',text);el.onclick=fn;return el;};
let requested,search;
const services={objectSummaries:async ids=>{requested=ids;return {refs:[{id:ids[0],title:'Planet',rows:[]}]};},playerSearch:async query=>{search=query;return {results:[]};}};
const mount=()=>w.ConsoleLabLookup({host:d.querySelector('main'),services,node,button,current:()=>true});
w.location.hash=syntax.parse('Inspect planet 2-4410').hash;mount();await new Promise(r=>setTimeout(r,0));assert.equal(requested[0],'2-4410');assert.match(d.body.textContent,/Recorded activity/);
w.location.hash=syntax.parse('Find player Vesk & Orrin').hash;mount();await new Promise(r=>setTimeout(r,0));assert.equal(search,'Vesk & Orrin');
w.location.hash='#lab/lookup/find/%XX';mount();assert.match(d.body.textContent,/Invalid lookup link/);
assert.equal(syntax.parse('Inspect planet 2-1234567890'),null);
assert.ok(syntax.parse('Inspect planet 2-123456789'));
console.log('Command language: canonical verbs, typed IDs, aliases, safe search encoding and lookup handoff passed.');const language=w.ConsoleCommandSyntax;
const fromStation=language.contextForRoute('#energy/station/4-17');
assert.equal(fromStation.title,'Station 4-17');assert.ok(fromStation.items.some(item=>item.hash==='#armada/station/4-17/affected'));
assert.ok(fromStation.items.every(item=>item.hash!=='#energy/station/4-17'));
const issues=language.parse('Trace Order Raid failures and skips for 5-17');
assert.equal(issues.hash,'#lab/operations/order/raid/subject/5-17/issues');
assert.ok(language.suggestions('trace order raid fail').some(item=>item.hash==='#lab/operations/order/raid/issues'));
assert.equal(language.contextForRoute(issues.hash).items[0].hash,'#lab/operations/order/raid/subject/5-17');
for(const path of ['#armada/orders/missing','#energy/station/1-17','#lab/lookup/object/1-3/wrong'])assert.equal(language.contextForRoute(path),null);
const mapByStruct=syntax.suggestions('5-17').find(c=>c.mapId==='5-17');
assert.equal(mapByStruct.label,'Show Struct 5-17 on map');
assert.equal(syntax.parse(mapByStruct.label).hash,'#spectator/struct/5-17');
assert.equal(syntax.parse('Show Struct 9-17 on map'),null);
assert.equal(syntax.claims('Show Struct 5-17'),true);
for(const locationId of ['2-8','9-2']){
  assert.equal(await syntax.locateStruct('5-17',async ids=>({records:[{id:ids[0],record:{Struct:{id:ids[0],locationId}}}]})),locationId);
}
await assert.rejects(syntax.locateStruct('5-17',async()=>({records:[{id:'5-17',record:{Struct:{id:'5-18',locationId:'2-8'}}}]})),/did not return/);
await assert.rejects(syntax.locateStruct('5-17',async()=>({records:[{id:'5-17',record:{Struct:{id:'5-17',locationId:'1-8'}}}]})),/no recorded planet or fleet/);
const energyForGuild='#energy/guild/0-5';
assert.equal(syntax.parse('Open Guild distribution 0-5').hash,energyForGuild);
assert.equal(syntax.parse('Open Guild distribution').hash,'#energy/guild');
assert.equal(syntax.suggestions('0-5').find(c=>c.label==='Open Guild distribution 0-5').hash,energyForGuild);
for(const route of ['permissions','administrators','settings']){
 const hash='#guild/0-5/'+route,context=syntax.contextForRoute(hash);
 assert.ok(context.items.some(c=>c.hash===energyForGuild));
 assert.ok(context.items.every(c=>c.hash!==hash&&c.hash.includes('0-5')));
}
assert.equal(syntax.contextForRoute(energyForGuild).items[0].hash,'#guild/0-5');
assert.ok(syntax.contextForRoute('#guild/0-5/members/raid-unread').items.some(c=>c.hash==='#guild/0-5/defence'));
const atStation=syntax.contextForRoute('#guild/0-5/members/station/4-9');
assert.deepEqual(Array.from(atStation.items.slice(0,4),c=>c.hash),
 ['#energy/station/4-9/guild/0-5',energyForGuild,'#armada/station/4-9/affected','#energy/distribution/4-9/guild/0-5']);
assert.equal(syntax.parse(atStation.items[0].label).hash,atStation.items[0].hash);
const stationContext=syntax.contextForRoute(atStation.items[0].hash);
assert.ok(stationContext.items.some(c=>c.hash==='#guild/0-5/members/station/4-9'));
assert.ok(stationContext.items.every(c=>c.hash!==atStation.items[0].hash));
assert.equal(syntax.parse('Review power contribution to 4-9 for guild 0-5').hash,atStation.items[3].hash);
assert.ok(syntax.contextForRoute(atStation.items[3].hash).items.some(c=>c.hash==='#guild/0-5/members/station/4-9'));
assert.equal(syntax.contextForRoute('#guild/0-5/members/station/1-9'),null);
dom.window.close();
