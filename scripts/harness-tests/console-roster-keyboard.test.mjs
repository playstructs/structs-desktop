import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const dom=new JSDOM(fs.readFileSync('frontend/console/index.html','utf8'),{url:'https://console.test/#armada',runScripts:'outside-only'});
const w=dom.window,d=w.document;
w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'));};
const rows=Array.from({length:425},(_,i)=>({player_id:'1-'+(800+i),name:(i<75?'Scout ':'Reserve ')+i,role:'raider',planet_id:'2-'+i,doing:i%17===0?'Idle':'Mining'}));
let scope,opened;
w.ConsoleServices={armada:async()=>({primary:{player_id:'1-8'},rows,profiles:[{id:'raider',label:'Raider'}]})};
w.ConsolePlayerOverview=({player})=>{opened=player;};
w.ConsoleSweep=s=>{scope=s;};
w.eval(fs.readFileSync('frontend/console/armada.js','utf8'));await new Promise(r=>setTimeout(r,0));
const field=d.querySelector('[aria-label="Find Replicants"]'),scroll=d.querySelector('.roster-scroll'),page=d.querySelector('[aria-label="Roster page"]');
const key=(key,opts={})=>!d.activeElement.dispatchEvent(new w.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,...opts}));
const id=()=>d.activeElement.dataset.id,check=id=>scroll.querySelector('input[data-id="'+id+'"]');
const button=(scope,name)=>[...scope.querySelectorAll('button')].find(b=>b.textContent===name);
function sweep(){d.querySelector('.armada-operations button').click();return [...scope.players].sort();}
function find(value){field.value=value;field.dispatchEvent(new w.Event('input'));}
function close(){d.querySelector('#inspector').close();}
find('1-1199');check('1-1199').click();find('Scout');field.focus();
assert.equal(key('a',{metaKey:true}),false);assert.equal(key('.'),false);
scroll.focus();assert.ok(key('ArrowDown'));assert.equal(id(),'1-800');key('PageDown');assert.equal(id(),'1-820');assert.equal(page.value,'2');
key('ArrowUp');assert.equal(id(),'1-819');assert.equal(page.value,'1');
key('ArrowDown',{shiftKey:true});key('ArrowDown',{shiftKey:true});
assert.equal(id(),'1-821');assert.deepEqual(sweep(),['1-1199','1-819','1-820','1-821']);
key('ArrowUp',{shiftKey:true});assert.deepEqual(sweep(),['1-1199','1-819','1-820']);
key('End');assert.equal(id(),'1-874');assert.equal(page.value,'4');key(' ');assert.ok(check('1-874').checked);
key('Enter');assert.equal(opened,'1-874');close();assert.equal(id(),'1-874');
key('.');assert.equal(opened,'1-800');close();key('.');assert.equal(opened,'1-817');close();
assert.equal(field.value,'Scout');assert.match(d.querySelector('.selection-summary').textContent,/4 selected · 1 selected outside/);
assert.equal(button(d,'Next idle · 5').disabled,false);button(d,'Next idle · 5').click();assert.equal(opened,'1-834');close();
assert.ok(key('a',{ctrlKey:true}));assert.deepEqual(sweep(),['1-1199',...rows.slice(0,75).map(r=>r.player_id)].sort());assert.deepEqual([...scope.outsideIds],['1-1199']);
key('Home');key('PageDown');key('PageUp');assert.equal(id(),'1-800');
const rowButton=d.activeElement.closest('tr').querySelector('.replicant-identity button');rowButton.focus();assert.equal(key(' '),false);
find('mining');assert.equal(button(d,'Next idle · 0').disabled,true);assert.match(d.querySelector('.selection-summary').textContent,/400 matching/);
find('No match');scroll.focus();assert.equal(key('End'),false);assert.ok(button(d,'Next idle · 0').disabled);
dom.window.close();console.log('Roster keyboard moves, reverses a range across pages, inspects idle players and reviews the exact selected IDs.');
