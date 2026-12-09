import { JSDOM } from 'jsdom';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
const file=resolve('frontend/_harness.html');
const dom=await JSDOM.fromFile(file,{url:pathToFileURL(file).href+'?view=palette',runScripts:'dangerously',resources:'usable',pretendToBeVisual:true});
try {
 await new Promise(resolve=>dom.window.addEventListener('load',resolve,{once:true}));
 const w=dom.window,T=w.Board.Terminal;
 for(const [text,route] of [['Open chart Ore trend','lab/charts/saved/Ore%20trend'],['Open Armada','armada'],['Inspect planet 2-4410','lab/lookup/object/2-4410'],['Inspect Replicant 1-9','lab/lookup/object/1-9'],['Find player Vesk','lab/lookup/find/Vesk']]) {
  assert.equal(T.parse(text)?.route,route,text);
 }
 for(const text of ['Inspect','Inspect planet','Inspect planet 1-9','Find player','Open missing'])assert.equal(T.parse(text),null,text);
 assert.notEqual(T.parse('ROOM 2-1')?.kind,'console');
 T.charts=[{name:'Ore trend',word:'ORE'}];
 assert.equal(T.parse('Open chart ore')?.route,'lab/charts/saved/Ore%20trend');
 T.paletteOnly();T.openPalette('Open chart Or');
 assert.match(w.document.querySelector('.tm-suggest').textContent,/Open chart Ore trend/);
 assert.ok(w.document.querySelector('#tm-palette .sui-panel'));
 const calls=[];w.Board.T.core.invoke=async(cmd,args)=>{calls.push({cmd,args});};
 await T.execute('Inspect planet 2-4410');
 assert.deepEqual(calls.map(c=>[c.cmd,c.args.route]),[['open_console_window','lab/lookup/object/2-4410']]);
 console.log('Game SUI palette: new object syntax, incomplete-command isolation and native Console handoff passed.');
} finally {dom.window.close();}
