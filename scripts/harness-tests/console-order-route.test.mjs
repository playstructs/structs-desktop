import {JSDOM} from 'jsdom';import fs from 'node:fs';import assert from 'node:assert/strict';
const dom=new JSDOM(fs.readFileSync('frontend/console/index.html','utf8'),{runScripts:'outside-only',url:'https://console.test/#armada/orders/cluster_work'}),w=dom.window,d=w.document;
w.HTMLDialogElement.prototype.close=function(){this.open=false;};w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
const opens=[],reads=[];w.ConsoleServices={armada:async fresh=>{reads.push(fresh);return {primary:{player_id:'1-271'},rows:[],profiles:[]};}};w.ConsoleOrders=ctx=>opens.push(ctx);w.eval(fs.readFileSync('frontend/console/armada.js','utf8'));
const tick=()=>new Promise(r=>setTimeout(r,0));await tick();assert.equal(opens.length,1,d.body.textContent);assert.equal(opens[0].initialOrder,'cluster_work');assert.equal(opens[0].operator,'1-271');assert.equal(reads[0],true);
w.dispatchEvent(new w.HashChangeEvent('hashchange'));await tick();assert.equal(opens.length,2);assert.equal(opens[1].initialOrder,'cluster_work');
w.history.replaceState(null,'','#armada/orders');w.dispatchEvent(new w.HashChangeEvent('hashchange'));await tick();assert.equal(opens.at(-1).initialOrder,null);
console.log('Order navigation: exact selection, fresh account context, repeated launch and general catalogue route passed.');dom.window.close();
