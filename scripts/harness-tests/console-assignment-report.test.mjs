import {JSDOM} from 'jsdom';import fs from 'node:fs';import assert from 'node:assert/strict';
const dom=new JSDOM('<main></main>',{runScripts:'outside-only'}),w=dom.window,d=w.document;
w.eval(fs.readFileSync('frontend/console/assignment-report.js','utf8'));
const node=(tag,text,cls)=>{const n=d.createElement(tag);n.textContent=text||'';if(cls)n.className=cls;return n;},button=(text,fn)=>{const b=node('button',text);b.onclick=fn;return b;};
const update=w.ConsoleAssignmentReport({host:d.querySelector('main'),node,button}),rows=Array.from({length:3024},(_,i)=>({id:'1-'+i,name:'Pilot '+i,state:i===3000?'Unconfirmed':'Confirmed',error:i===3000?'No acknowledgement':null,requestId:'req-'+i}));update({rows});assert.equal(d.querySelectorAll('li').length,50);
const choice=key=>[...d.querySelectorAll('.assignment-outcomes button')].find(c=>c.textContent.toLowerCase().includes(key));choice('unconfirmed').click();assert.equal(d.querySelectorAll('li').length,1);assert.match(d.querySelector('li').textContent,/req-3000/);
rows[0].state='Unconfirmed';update({rows});assert.equal(choice('unconfirmed').getAttribute('aria-pressed'),'true');assert.equal(d.querySelectorAll('li').length,2);
const search=d.querySelector('input');search.value='req-3000';search.dispatchEvent(new w.Event('input'));assert.equal(d.querySelectorAll('li').length,1);assert.match(d.querySelector('li').textContent,/No acknowledgement/);
const paste=new w.Event('paste',{cancelable:true,bubbles:true});
Object.defineProperty(paste,'clipboardData',{value:{getData:()=> '1-3000\r\n1-22\n1-9000'}});
search.select();search.dispatchEvent(paste);
assert.ok(paste.defaultPrevented);assert.equal(search.value,'1-3000 1-22 1-9000');
assert.equal(d.querySelectorAll('li').length,1);
const absent=d.querySelector('.assignment-report > details');
assert.equal(absent.hidden,false);assert.equal(absent.querySelector('p').textContent,'1-9000');
choice('all').click();assert.equal(d.querySelectorAll('li').length,2);search.value='';search.dispatchEvent(new w.Event('input'));d.querySelector('.pagination').lastChild.click();assert.match(d.querySelector('li').textContent,/Pilot 50/);const href=d.querySelector('li a[href^="#lab/lookup/request/"]');
assert.equal(href.hash,'#lab/lookup/request/1-50/req-50');
const pages=d.querySelector('[aria-label="Assignment results page"]');
assert.equal(pages.options.length,61);
pages.value='59';pages.dispatchEvent(new w.Event('change'));
d.querySelector('.pagination').lastChild.click();
assert.equal(pages.selectedOptions[0].textContent,'3001–3024 of 3024');
assert.equal(d.activeElement,pages);
assert.equal(d.querySelector('li a[href^="#lab/lookup/request/"]').hash,'#lab/lookup/request/1-3000/req-3000');
choice('unconfirmed').click();
const trace=d.querySelectorAll('li a[href^="#lab/lookup/request/"]')[1].getAttribute('href');assert.equal(trace,'#lab/lookup/request/1-3000/req-3000');
w.location.hash=trace;for(const file of ['execution','lab-lookup'])w.eval(fs.readFileSync('frontend/console/'+file+'.js','utf8'));
let subject;
const lines=[{id:'group',lines:[{id:'x',words:'Exact error',more:{request_id:'req-3000'}},{id:'y',words:'Different attempt',more:{request_id:'req-30001'}}]}];
w.ConsoleLabLookup({host:d.querySelector('main'),node,button,current:()=>true,services:{assignmentTrace:async (player,request)=>{subject={kind:'player',id:player};assert.equal(request,'req-3000');return {lines};}}});
await new Promise(resolve=>setTimeout(resolve,0));
assert.equal(subject.id,'1-3000');assert.equal(subject.kind,'player');assert.match(d.body.textContent,/Exact error/);assert.doesNotMatch(d.body.textContent,/Different attempt/);
const progressHost=node('section');d.body.append(progressHost);
const progress=w.ConsoleAssignmentReport({host:progressHost,node,button,running:true});
const activeBatch={finished:false,rows:[{id:'1-77',name:'Pilot 77',state:'Unconfirmed',preparedAt:5}]};
progress(activeBatch);
const waiting=[...progressHost.querySelectorAll('button')].find(b=>b.textContent==='1 awaiting acknowledgement');
assert.equal(waiting.hidden,false);waiting.click();
assert.match(progressHost.querySelector('li').textContent,/Awaiting acknowledgement/);
activeBatch.finished=true;progress(activeBatch);
assert.equal(waiting.hidden,true);
assert.match(progressHost.querySelector('[aria-pressed=true]').textContent,/1 unconfirmed/);
progressHost.remove();
const reportHost=node('section');d.body.append(reportHost);
const inline=w.ConsoleAssignmentReport({host:reportHost,node,button,current:()=>true,services:{assignmentTrace:async(id)=>{assert.equal(id,'1-3000');return {lines};}}});
inline({finished:true,rows:[rows[3000]]});
const disclosure=reportHost.querySelector('li details');disclosure.open=true;
await new Promise(resolve=>setTimeout(resolve,10));
assert.match(disclosure.textContent,/Exact error/);assert.doesNotMatch(disclosure.textContent,/Different attempt/);
disclosure.open=false;assert.ok(reportHost.querySelector('li').textContent.includes('Pilot 3000'));
const lookupHost=node('section');d.body.append(lookupHost);
const batch={id:'batch',finished:true,operator:'1-9',target:'guard',rows:[1,2,3,4].map(i=>({id:'1-'+i,name:'Pilot '+i,state:'Unconfirmed'}))};
batch.rows.push({id:'1-5',name:'Pilot 5',state:'Confirmed',requestId:'ack-5'},
  {id:'1-6',name:'Pilot 6',state:'Not attempted'});
let account='1-9',reads=0;
const render=w.ConsoleAssignmentReport({host:lookupHost,node,button,current:()=>true,services:{currentAssignments:async operator=>{
  reads++;if(operator!==account)throw Error('The active account differs from this batch.');return [
    {player_id:'1-1',profile:'guard'},{player_id:'1-2',profile:'mine'},{player_id:'1-3',role:'guard',profile:null},{player_id:'1-5',role:'mine',profile:'mine'}
  ];
}}});
render(batch);
const check=[...lookupHost.querySelectorAll('button')].find(b=>b.textContent==='Check current assignments');
await check.onclick();
assert.equal(reads,1);assert.match(lookupHost.textContent,/1 on guard · 2 on another Behaviour · 1 using role default · 1 unavailable/);
assert.deepEqual([...lookupHost.querySelectorAll('li p')].map(n=>n.textContent),['Current Behaviour · guard','Current Behaviour · mine','Current Behaviour · Role default (guard)','Current Behaviour · Unavailable']);
assert.ok(batch.rows.slice(0,4).every(r=>r.state==='Unconfirmed'));
const rosterChoice=[...lookupHost.querySelectorAll('label')].find(label=>label.textContent.startsWith('Current assignment')).control;
const filterBy=value=>{rosterChoice.value=value;rosterChoice.dispatchEvent(new w.Event('change'));};
assert.equal(rosterChoice.parentElement.hidden,false);
filterBy('other');assert.equal(lookupHost.querySelectorAll('li').length,1);
assert.match(lookupHost.querySelector('li').textContent,/Pilot 2/);
filterBy('default');assert.equal(lookupHost.querySelectorAll('li').length,1);assert.match(lookupHost.querySelector('li').textContent,/Pilot 3/);
const resultFilter=key=>[...lookupHost.querySelectorAll('.assignment-outcomes button')].find(b=>b.textContent.endsWith(' '+key));
resultFilter('confirmed').click();filterBy('other');
assert.match(lookupHost.querySelector('li').textContent,/Pilot 5.*Confirmed.*Current Behaviour · mine/);
assert.equal(lookupHost.querySelector('li a[href^="#lab/lookup/request/"]').hash,'#lab/lookup/request/1-5/ack-5');
resultFilter('not attempted').click();assert.equal(rosterChoice.parentElement.hidden,true);
assert.equal(lookupHost.querySelector('li a[href^="#lab/lookup/request/"]'),null);
resultFilter('unconfirmed').click();
filterBy('missing');assert.equal(lookupHost.querySelectorAll('li').length,1);
const findPilot=lookupHost.querySelector('input');findPilot.value='Pilot 4';findPilot.dispatchEvent(new w.Event('input'));
assert.equal(lookupHost.querySelectorAll('li').length,1);
assert.match(lookupHost.querySelector('li').textContent,/Pilot 4/);
const copy=[...lookupHost.querySelectorAll('button')].find(b=>b.textContent==='Copy matching IDs');
let copied;
Object.defineProperty(w.navigator,'clipboard',{value:{writeText:async value=>{copied=value;}}});
await copy.onclick();assert.equal(copied,'1-4');
w.navigator.clipboard.writeText=async()=>{throw Error('Clipboard unavailable');};
findPilot.value='';findPilot.dispatchEvent(new w.Event('input'));
await copy.onclick();const manual=lookupHost.querySelector('textarea');
assert.equal(manual.hidden,false);assert.equal(manual.value,'1-4');assert.equal(d.activeElement,manual);
filterBy('other');assert.equal(manual.hidden,true);
const largeHost=node('section');d.body.append(largeHost);
w.ConsoleAssignmentReport({host:largeHost,node,button})({finished:true,rows:rows.map(r=>({...r,state:'Confirmed'}))});
await [...largeHost.querySelectorAll('button')].find(b=>b.textContent==='Copy matching IDs').onclick();
assert.equal(largeHost.querySelector('textarea').value,rows.map(r=>r.id).join(' '));
const failuresHost=node('section');d.body.append(failuresHost);
w.ConsoleAssignmentReport({host:failuresHost,node,button})({finished:true,rows:[
  {...rows[0],error:'No acknowledgement'}, {...rows[3000],requestId:null,error:'Roster unavailable'}
]});
const errors=[...failuresHost.querySelectorAll('label')].find(label=>label.textContent.startsWith('Reported error')).control;
errors.value='Roster unavailable';errors.dispatchEvent(new w.Event('change'));
assert.equal(failuresHost.querySelectorAll('li').length,1);
assert.equal(failuresHost.querySelector('li a[href^="#armada/trace/"]').hash,'#armada/trace/1-3000');
const mixed=w.ConsoleAssignmentReport({host:failuresHost,node,button});
mixed({finished:true,rows:[
  {...rows[0],state:'Unconfirmed',error:'No acknowledgement'},
  {...rows[1],state:'Unconfirmed',error:null},
  {...rows[2],state:'Confirmed',error:null}
]});
const mixedRoot=failuresHost.lastChild;
const singleError=[...mixedRoot.querySelectorAll('label')].find(label=>label.textContent.startsWith('Reported error')).control;
assert.equal(singleError.parentElement.hidden,false);
singleError.value='No acknowledgement';singleError.dispatchEvent(new w.Event('change'));
assert.equal(mixedRoot.querySelectorAll('li').length,1);
assert.match(mixedRoot.querySelector('li').textContent,/Pilot 0/);
const missingError=[...singleError.options].find(option=>option.textContent.endsWith('No error recorded'));
missingError.selected=true;singleError.dispatchEvent(new w.Event('change'));
assert.equal(mixedRoot.querySelectorAll('li').length,1);
assert.equal(mixedRoot.querySelector('li a[href^="#lab/lookup/request/"]').hash,'#lab/lookup/request/1-1/req-1');
singleError.selectedIndex=0;singleError.dispatchEvent(new w.Event('change'));
assert.equal(mixedRoot.querySelectorAll('li').length,2);
failuresHost.remove();
largeHost.remove();
account='1-10';await check.onclick();assert.equal(rosterChoice.parentElement.hidden,true);assert.match(lookupHost.textContent,/active account differs/);
assert.equal(lookupHost.querySelectorAll('li p').length,0);lookupHost.remove();
reportHost.remove();
lines.length=0;[...d.querySelectorAll('button')].find(b=>b.textContent==='Refresh trace').click();
await new Promise(resolve=>setTimeout(resolve,0));assert.match(d.body.textContent,/No matching request/);
const originHost=node('section'),modal=node('section');
d.body.append(originHost,modal);
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
const archived={id:'batch-older',finished:true,operator:'1-9',target:'guard',rows};
let operator='1-9';
function openRequest(id){
  w.location.hash='#lab/lookup/request/1-'+id+'/req-'+id;
  w.ConsoleLabLookup({
    host:originHost,node,button,current:()=>true,
    inspect:(_title,render)=>{modal.replaceChildren();return render(modal,()=>true);},
    services:{
      assignmentTrace:async()=>({lines:[]}),
      assignmentForRequest:async(player,request,expected)=>operator===archived.operator&&(!expected||expected===operator)
        &&archived.rows.some(row=>row.id===player&&row.requestId===request)?archived:null
    }
  });
}
openRequest(2901);await tick();
const inspectBatch=[...originHost.querySelectorAll('button')].find(b=>b.textContent==='Inspect assignment batch');
await inspectBatch.onclick();
assert.equal(modal.querySelectorAll('li').length,50);
assert.equal(modal.querySelector('li:first-child.assignment-origin a').hash,'#lab/lookup/object/1-2901');
assert.match(modal.querySelector('[aria-pressed="true"]').textContent,/ confirmed$/);
assert.equal(modal.querySelector('li.assignment-origin [href^="#lab/lookup/request/"]'),null);
[...modal.querySelectorAll('button')].find(b=>b.textContent.endsWith(' unconfirmed')).click();
assert.equal(modal.querySelectorAll('li').length,2);
assert.equal(modal.querySelector('.assignment-origin'),null);
operator='1-10';await inspectBatch.onclick();
assert.match(modal.textContent,/no longer available for the active account/);
assert.equal(modal.querySelector('li'),null);
openRequest(9000);await tick();
assert.doesNotMatch(originHost.textContent,/Inspect assignment batch/);
dom.window.close();console.log('Assignment reports: 3024 outcomes, bounded rendering, failure/request search and filter retention passed.');
