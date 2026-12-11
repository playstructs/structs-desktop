import {JSDOM} from 'jsdom';import fs from 'node:fs';import assert from 'node:assert/strict';const dom=new JSDOM('<button id="origin">Commands</button>',{runScripts:'outside-only'}),w=dom.window,d=w.document;w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'));};w.eval(fs.readFileSync('frontend/console/command-menu.js','utf8'));const node=(t,text)=>{const n=d.createElement(t);if(text!=null)n.textContent=text;return n;},button=(text,fn)=>{const n=node('button',text);n.onclick=fn;return n;},tick=()=>new Promise(r=>setTimeout(r,0));let ran;const menu=w.ConsoleCommandMenu({node,button,commands:[{label:'Armada',description:'Replicants',run:()=>ran='armada'},{label:'Network',description:'Diagnostics',run:()=>ran='network'}]});d.querySelector('#origin').focus();menu.open();const input=d.querySelector('input');assert.equal(d.activeElement,input);input.dispatchEvent(new w.KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}));input.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Enter',bubbles:true}));await tick();assert.equal(ran,'network');assert.equal(d.activeElement.id,'origin');menu.open();input.value='no match';input.dispatchEvent(new w.Event('input'));assert.match(d.body.textContent,/No matching commands/);input.value='Replicants';input.dispatchEvent(new w.Event('input'));assert.equal(d.querySelectorAll('[role=option]').length,1);assert.match(d.querySelector('[role=option]').textContent,/Armada/);d.querySelector('dialog').close();
let resume,activeAfterReopen;
const many=Array.from({length:80},(_,i)=>({label:'View '+i,description:'Saved roster',run:()=>{ran=i;}}));
many[0].run=async active=>{await new Promise(resolve=>{resume=resolve;});activeAfterReopen=active();};
const large=w.ConsoleCommandMenu({node,button,commands:many});large.open();
const dialog=d.querySelector('dialog[open]'),field=dialog.querySelector('input'),list=dialog.querySelector('[role=listbox]');
Object.defineProperty(list,'clientHeight',{value:180});
[...list.children].forEach((row,i)=>Object.defineProperty(row,'offsetTop',{value:i*60}));
const keypress=key=>field.dispatchEvent(new w.KeyboardEvent('keydown',{key,bubbles:true}));
keypress('PageDown');assert.equal(list.children[3].getAttribute('aria-selected'),'true');
keypress('PageUp');assert.equal(list.children[0].getAttribute('aria-selected'),'true');
keypress('Enter');dialog.close();large.open();resume();await tick();
assert.equal(activeAfterReopen,false);assert.equal(dialog.open,true);assert.equal(d.activeElement,field);
keypress('ArrowUp');keypress('Enter');await tick();assert.equal(ran,79);
// Commands over an assignment inspector act on that report after the menu closes.
const inspector=node('dialog');d.body.append(inspector);inspector.showModal();
w.eval(fs.readFileSync('frontend/console/assignment-report.js','utf8'));
const report=w.ConsoleAssignmentReport({host:inspector,node,button,current:()=>inspector.open});
report({finished:true,rows:[
  {id:'1-8',name:'Hopper',state:'Unconfirmed',error:'Interrupted',requestId:'r8'},
  {id:'1-9',name:'Runner',state:'Confirmed',requestId:'r9'}
]});
const local=w.ConsoleCommandMenu({node,button,commands:[],getContext:foreground=>{
  assert.equal(foreground,inspector);
  return foreground.querySelector('[data-workspace-commands]').workspaceCommands();
}});
async function choose(label){
  local.open();
  const palette=[...d.querySelectorAll('dialog[open]')].find(n=>n!==inspector);
  const option=[...palette.querySelectorAll('[role=option]')].find(n=>n.querySelector('strong')?.textContent===label);
  assert.ok(option,label);option.click();await tick();
  assert.equal(palette.open,false);assert.equal(inspector.open,true);
}
await choose('Find assignment result');assert.equal(d.activeElement,inspector.querySelector('input'));
const exactLink=inspector.querySelector('a[href*="lookup/request/"]');let followed;
exactLink.onclick=e=>{e.preventDefault();followed=exactLink.getAttribute('href');};
await choose('Trace assignment request · 1-8');assert.equal(followed,'#lab/lookup/request/1-8/r8');
console.log('Commands: keyboard selection, focus restoration, keyword search and empty results passed.');dom.window.close();
