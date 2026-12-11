import { JSDOM } from 'jsdom';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
const file=resolve('frontend/_harness.html');
const dom=await JSDOM.fromFile(file,{url:pathToFileURL(file).href+'?view=palette',runScripts:'dangerously',resources:'usable',pretendToBeVisual:true});
try {
 await new Promise(resolve=>dom.window.addEventListener('load',resolve,{once:true}));
 const w=dom.window,T=w.Board.Terminal;
 const stored=new Map();Object.defineProperty(w,'localStorage',{value:{getItem:k=>stored.get(k)||null,setItem:(k,v)=>stored.set(k,v),removeItem:k=>stored.delete(k)}});
 for(const [text,route] of [['Open station power for 4-37 in guild 0-17','energy/station/4-37/guild/0-17'],['Open Guild distribution 0-17','energy/guild/0-17'],['Open Guild members 0-17 at 4-37','guild/0-17/members/station/4-37'],['Trace Order Raid for 5-17','lab/operations/order/raid/subject/5-17'],['Extend agreement 11-84','energy/market/extend/11-84'],['Trace Order Replicate','lab/operations/order/replicate'],['Open chart Ore trend','lab/charts/saved/Ore%20trend'],['Open Armada','armada'],['Open station power for 4-17','energy/station/4-17'],['Open provider agreements at 4-17','energy/providers/4-17'],['Open substation controls for 4-17','energy/substations/4-17'],['Message player 1-29','comms/player/1-29'],['Trace Replicant 1-42','armada/trace/1-42'],['Open affected Replicants at 4-17','armada/station/4-17/affected'],['Review power contribution to 4-17','energy/distribution/4-17'],['Inspect planet 2-4410','lab/lookup/object/2-4410'],['Inspect Replicant 1-9','lab/lookup/object/1-9'],['Find player Vesk','lab/lookup/find/Vesk']]) {
  assert.equal(T.parse(text)?.route,route,text);
 }
 assert.equal(T.parse('Open Combat Training outcomes').route,'lab/growth/view/all/tutorial/players/30/0/source/finished');
 const view='lab/growth/view/all/interface/everyone/30/3/rate/Web%20client';
 const growth=w.ConsoleCommandSyntax.suggestions('Open growth view #'+view)[0];
 assert.equal(T.parse(growth.key).route,view);
 for(const text of ['Inspect','Inspect planet','Inspect planet 1-9','Find player','Open missing'])assert.equal(T.parse(text),null,text);
 assert.notEqual(T.parse('ROOM 2-1')?.kind,'console');
 T.charts=[{name:'Ore trend',word:'ORE'}];
 assert.equal(T.parse('Open chart ore')?.route,'lab/charts/saved/Ore%20trend');
 const charts=T.charts;let actor='1-195',fail=false;const calls=[];w.Board.T.core.invoke=async(cmd,args)=>{calls.push({cmd,args});if(cmd==='desktop_account_context')return {player_id:actor};if(cmd==='terminal_charts')return charts;if(cmd==='open_console_window'&&fail)throw Error('Unavailable');};
 T.paletteOnly();T.openPalette('Open chart Or');await new Promise(r=>setTimeout(r,0));
 assert.match(w.document.querySelector('.tm-suggest').textContent,/Open chart Ore trend/);
 assert.ok(w.document.querySelector('#tm-palette .sui-panel'));
 calls.length=0;
 await T.execute('Inspect planet 2-4410');
 assert.deepEqual(calls.filter(c=>c.cmd==='open_console_window').map(c=>[c.cmd,c.args.route]),[['open_console_window','lab/lookup/object/2-4410']]);
 await T.loadCommandRecents();assert.equal(T.commandRecentRows()[0].line,'Inspect planet 2-4410');
 await T.execute('Open chart ore');assert.equal(T.commandRecentRows()[0].line,'Open chart Ore trend');
 fail=true;await assert.rejects(()=>T.execute('Open Energy'),/Unavailable/);assert.ok(!T.commandRecentRows().some(r=>r.line==='Open Energy'));fail=false;
 actor='1-196';await T.loadCommandRecents();assert.equal(T.commandRecentRows().length,0);
 actor='1-195';await T.loadCommandRecents();assert.equal(T.commandRecentRows().length,2);
 T.charts=[];assert.equal(T.commandRecentRows().length,1);
 await T.execute(growth.key);
 assert.equal(calls.filter(c=>c.cmd==='open_console_window').at(-1).args.route,view);
 assert.equal(T.commandRecentRows()[0].line,growth.key);
 assert.equal(T.commandRecentRows()[0].words,'Open growth view · Web client');
 const sharedKey='structs.console.commands.1-195',legacyKey='structs.game.commands.1-195';
 stored.set(legacyKey,JSON.stringify(['Open Energy','Inspect planet 2-4410']));
 assert.equal(T.commandRecentRows().filter(r=>r.line==='Inspect planet 2-4410').length,1);
 assert.ok(T.commandRecentRows().some(r=>r.line==='Open Energy'));
 actor='1-196';const before=calls.filter(c=>c.cmd==='open_console_window').length;
 await assert.rejects(()=>T.execute('Open Energy','1-195'),/Account changed/);
 assert.equal(calls.filter(c=>c.cmd==='open_console_window').length,before);
 actor='1-195';await T.execute('Open Energy','1-195');
 assert.equal(JSON.parse(stored.get(sharedKey))[0],'Open Energy');assert.ok(!stored.has(legacyKey));
 const heldCharts=[];const realInvoke=w.Board.T.core.invoke;
 w.Board.T.core.invoke=(cmd,args)=>cmd==='terminal_charts'?new Promise(resolve=>heldCharts.push(resolve)):realInvoke(cmd,args);
 T.closePalette();T.openPalette('Open');T.closePalette();T.openPalette('Open');
 const field=w.document.querySelector('#tm-cmd');
 field.dispatchEvent(new w.KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}));
 const choice=()=>w.document.querySelector('.tm-suggest-row.is-on .tm-help-words')?.textContent;
 const chosen=choice();assert.ok(chosen);
 heldCharts[1]([{name:'Fresh chart',word:'FRESH'}]);await new Promise(r=>setTimeout(r,0));
 heldCharts[0]([{name:'Old chart',word:'OLD'}]);await new Promise(r=>setTimeout(r,0));
 assert.equal(T.charts[0].name,'Fresh chart');assert.equal(choice(),chosen);
 w.Board.T.core.invoke=realInvoke;
 T.closePalette();T.openPalette('');await new Promise(r=>setTimeout(r,0));
 const clear=[...w.document.querySelectorAll('.tm-suggest-row')].find(n=>n.textContent.includes('Clear recent commands'));assert.ok(clear);clear.dispatchEvent(new w.MouseEvent('mousedown',{bubbles:true,cancelable:true}));await new Promise(r=>setTimeout(r,0));assert.equal(T.commandRecentRows().length,0);
 for(const [locationId,key] of [['2-8','planetId'],['9-2','fleetId']]){
   const opens=[];
   w.Board.T.core.invoke=async(cmd,args)=>{
     if(cmd==='mcp_object_records'){
       assert.deepEqual([...args.ids],['5-17']);
       return {records:[{id:'5-17',record:{Struct:{id:'5-17',locationId}}}]};
     }
     if(cmd==='mcp_raid_view_open')opens.push({...args});
   };
   await T.execute('Show Struct 5-17 on map');assert.deepEqual(opens,[{[key]:locationId,structId:'5-17'}]);
 }
 console.log('Game SUI palette: new object syntax, incomplete-command isolation and native Console handoff passed.');
} finally {dom.window.close();}
