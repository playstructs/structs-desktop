import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
const signup='signup.connect',training='tutorial.raid';
const step=key=>({key,next:'next',reached:9,skipped:0,dropped:3});
const segment=label=>({key:label,label,signup:{steps:[step(signup)]},tutorial:{steps:[step(training)]}});
const records=id=>Object.fromEntries([signup,training].map(key=>[key,{total:7,players:[
  {player_id:id,name:'Test pilot',last_ms:1700000000000},
  {player_id:'invalid',name:'Invalid record',last_ms:0}
]}]));
async function mount(data){
  const dom=new JSDOM('<main></main>',{runScripts:'outside-only',url:'https://test.invalid/#lab'});
  const w=dom.window,d=w.document;
  for(const f of ['growth-step-players','growth-training','lab'])w.eval(fs.readFileSync('frontend/console/'+f+'.js','utf8'));
  const node=(tag,text,cls)=>Object.assign(d.createElement(tag),{textContent:text??'',className:cls??''});
  const button=(text,click)=>Object.assign(node('button',text),{onclick:click});
  let inspected;
  w.ConsolePlayerOverview=({player})=>{inspected=player;};
  const inspect=(title,render)=>render(node('section'),()=>true);
  w.ConsoleGrowth({host:d.querySelector('main'),current:()=>true,node,button,services:{growthTelemetry:async()=>data},inspect});
  await tick();
  return {d,dom,inspected:()=>inspected};
}
const combined=await mount({segments:[segment('Combined')],stopped:records('1-117')});
const {d}=combined;
const overview=d.querySelector('.signup-dropoff button[aria-expanded]');
overview.click();
const sample=d.querySelector('.growth-acquisition .growth-step-players');
assert.equal(d.activeElement,sample.querySelector('h4'));
assert.match(sample.textContent,/1 of 7 known players/);
assert.equal(sample.querySelector('time').dateTime,new Date(1700000000000).toISOString());
sample.querySelector('a').click();assert.equal(combined.inspected(),'1-117');
sample.querySelector('button').click();assert.equal(d.activeElement,overview);assert.equal(sample.hidden,true);
const trainingPanel=d.querySelector('.growth-training');trainingPanel.open=true;await tick();
trainingPanel.querySelector('th button').click();
assert.match(trainingPanel.querySelector('.growth-step-players a').href,/#lab\/lookup\/object\/1-117$/);
trainingPanel.querySelector('input').dispatchEvent(new combined.dom.window.Event('input'));
assert.equal(trainingPanel.querySelector('.growth-step-players').hidden,true);
combined.dom.window.close();

const group=await mount({filters:{compare:'guild'},segments:[
  {...segment('First'),step_players:records('1-21')},{...segment('Second'),step_players:records('1-22')},segment('Unavailable')
],stopped:records('1-99')});
for(const [label,id] of [['First','1-21'],['Second','1-22'],['Unavailable',null]]){
  group.d.querySelector('[aria-label="Show details for '+label+'"]').click();
  const open=group.d.querySelector('.signup-dropoff button[aria-expanded]');
  if(!id){assert.equal(open,null);continue;}
  open.click();
  const links=group.d.querySelectorAll('.growth-acquisition .growth-step-players a');
  assert.equal(links.length,1);assert.equal(links[0].hash,'#lab/lookup/object/'+id);
}
group.dom.window.close();
const legacy=await mount({filters:{compare:'guild'},segments:[segment('Only')],stopped:records('1-99')});
assert.equal(legacy.d.querySelector('.signup-dropoff button[aria-expanded]'),null);legacy.dom.window.close();
console.log('Growth step player samples passed for combined, compared and legacy readings.');
