import {JSDOM} from 'jsdom';import fs from 'node:fs';import assert from 'node:assert/strict';const dom=new JSDOM('<main></main>',{runScripts:'outside-only'}),w=dom.window,d=w.document;w.eval(fs.readFileSync('frontend/console/cluster-bounty.js','utf8'));
const node=(t,text,c)=>{const n=d.createElement(t);if(text!=null)n.textContent=text;if(c)n.className=c;return n;},button=(text,fn)=>{const b=node('button',text);b.onclick=fn;return b;},tick=()=>new Promise(r=>setTimeout(r,0));const credits=[{helper_player:'1-42',object_id:'5-1',category:'mine',amount_base:3000000,paid_base:1000000,denom:'ualpha'},{helper_player:'1-43',object_id:'5-2',category:'refine',amount_base:50,paid_base:10,denom:'other'},{helper_player:'1-44',amount_base:20,paid_base:20,denom:'other',settled_at:10}];
w.ConsoleClusterBounty({host:d.querySelector('main'),node,button,facts:(p,rows)=>rows.forEach(r=>p.append(node('p',r.join(': ')))),current:()=>true,services:{clusterLedger:async()=>({credits,unconfirmed:[{helper_player:'1-42',amount_base:1000000,denom:'ualpha'}]})}});await tick();assert.match(d.body.textContent,/2 Alpha/);assert.match(d.body.textContent,/40 other/);assert.match(d.body.textContent,/1 unconfirmed transfer/);assert.equal(d.querySelectorAll('tbody tr').length,2);const filter=d.querySelector('select');filter.value='paid';filter.dispatchEvent(new w.Event('change'));assert.equal(d.querySelectorAll('tbody tr').length,1);assert.match(d.querySelector('tbody').textContent,/1-44/);
w.eval(fs.readFileSync('frontend/console/deck-bounties.js','utf8'));
const host=d.querySelector('main'),rooms=[],crews=['A','B'].map(room_id=>({room_id,pay:{denom:'ualpha',enabled:false,epoch_cap:0}}));
const context={host,node,button,current:()=>true,card:{params:{room:'B'}},facts:(p,rows)=>rows.forEach(r=>p.append(node('p',r.join(': ')))),
 services:{clusterCrews:async()=>({player_id:'1-22',crews}),clusterLedger:async room=>{rooms.push(room);return {unconfirmed:[],credits:[]};}}};
host.replaceChildren();await w.ConsoleDeckBounties(context);await tick();assert.deepEqual(rooms,['B']);assert.match(host.textContent,/Epoch cap: Unlimited/);
let review;w.ConsoleClusterSettlement=ctx=>review=ctx;[...host.querySelectorAll('button')].find(b=>b.textContent==='Review settlement').click();assert.equal(review.room,'B');assert.equal(review.operator,'1-22');
context.card.params.room='missing';host.replaceChildren();await w.ConsoleDeckBounties(context);await tick();assert.deepEqual(rooms,['B']);assert.match(host.textContent,/Saved contribution unavailable/);

const hash='a'.repeat(64),room='!crew:g',id='payment-44';
const payment={id,room_id:room,helper_player:'1-42',state:'open',amount_base:1000000,denom:'ualpha',tx:hash,
 parts:Array.from({length:21},(_,i)=>['credit-'+i,40000])};
const detail=d.createElement('section');d.body.append(detail);
let result,receipt,reading=true,receiptReads=0,ledgerReads=0;
const records=payment.parts.map(([id])=>({...credits[0],id,room_id:room}));
records[20].room_id='!other:g';
const api={clusterLedger:async()=>{ledgerReads++;return {credits:records,unconfirmed:[payment]};},
 clusterPaymentRecord:async(r,p)=>{assert.equal(r,room);assert.equal(p,id);return result;},
 transactionReceipt:async(h)=>{receiptReads++;assert.equal(h,hash);return await receipt;}};
const draw=(p,rows)=>rows.forEach(([k,v])=>p.append(node('p',k+' '+(v??''))));
host.replaceChildren();
w.ConsoleClusterBounty({host,node,button,services:api,facts:draw,current:()=>true,inspect:(_,run)=>{detail.replaceChildren();run(detail,()=>reading);}});
await tick();
result={room_id:room,payment_id:id,payment,credits:records};
receipt={hash:hash.toUpperCase(),height:'12345',code:0};
host.querySelector('.energy-warning button').click();await tick();
assert.match(detail.textContent,/Awaiting confirmation/);assert.match(detail.textContent,/Succeeded · Block 12345/);
assert.equal(detail.querySelectorAll('.bounty-parts li').length,20);assert.equal(detail.querySelector('.bounty-parts a').hash,'#lab/lookup/object/5-1');
const action=text=>[...detail.querySelectorAll('button')].find(b=>b.textContent===text);
action('Next credits').click();assert.match(detail.querySelector('.bounty-parts').textContent,/Credit record unavailablecredit-20/);
const check=()=>action('Check transfer').click();
result={...result,payment:{...payment,state:'paid'}};check();await tick();
assert.match(detail.textContent,/Confirmed paid/);assert.equal(ledgerReads,2);
result={...result,payment:null};receipt={hash,code:9,error:'fee rejected',height:'12346'};check();await tick();
assert.match(detail.textContent,/record no longer present/);assert.match(detail.textContent,/Failed \(code 9\).*fee rejected/);
receipt={hash:'b'.repeat(64),code:0};check();await tick();assert.match(detail.textContent,/Receipt hash does not match/);
result={...result,payment:{...payment,tx:null}};const reads=receiptReads;check();await tick();assert.equal(receiptReads,reads);
assert.match(detail.textContent,/No transaction hash recorded/);
result={...result,payment:{...payment,room_id:'!other:g'}};check();await tick();assert.match(detail.textContent,/does not match this transfer/);
let finish;receipt=new Promise(resolve=>finish=resolve);result={...result,payment};
check();await tick();assert.equal(action('Check transfer').disabled,true);reading=false;finish({hash,code:0});await tick();
assert.doesNotMatch(detail.textContent,/Chain receipt · Succeeded/);
console.log('Cluster bounty: separate denominations, partial confirmed payments, unconfirmed transfers and paid filtering passed.');dom.window.close();
