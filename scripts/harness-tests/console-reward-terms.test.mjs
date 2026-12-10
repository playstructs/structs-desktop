import {JSDOM} from 'jsdom';import fs from 'node:fs';import assert from 'node:assert/strict';
const dom=new JSDOM('<main></main>',{runScripts:'outside-only'}),w=dom.window,d=w.document;
w.eval(fs.readFileSync('frontend/console/reward-terms.js','utf8'));
const node=(tag,text)=>Object.assign(d.createElement(tag),{textContent:text??''}),button=(text,onclick)=>Object.assign(node('button',text),{type:'button',onclick});
const before={enabled:false,denom:'ualpha',rate_per_difficulty:1,per_helper_cap:0,epoch_cap:100,min_payout:5,epoch_secs:3600};
let writes=0,saved=null;
const services={clusterCrews:async()=>({player_id:'1-4',guild_id:'0-9',crews:[{room_id:'!crew',pay:before}]}),transferInventory:async()=>({assets:[{denom:'uguild.0-8',display_name:'Eight'}]}),saveRewardTerms:async edit=>{
 writes++;assert.equal(edit.operator,'1-4');assert.equal(edit.room,'!crew');assert.deepEqual({...edit.before},before);
 return {room:edit.room,pay:edit.after};
}};
await w.ConsoleRewardTerms({services,node,button,facts:(parent,pairs)=>parent.append(node('p',pairs.flat().join(' '))),
 operator:'1-4',guild:'0-9',crew:{room_id:'!crew',pay:before},inspect:(_,draw)=>draw(d.querySelector('main'),()=>true),onSaved:pay=>saved=pay});
const click=text=>[...d.querySelectorAll('button')].find(b=>b.textContent===text).click();
const select=d.querySelector('select');select.value='uguild.0-8';select.dispatchEvent(new w.Event('change'));
d.querySelector('input[type=checkbox]').click();click('Review terms');assert.equal(writes,0);assert.match(d.body.textContent,/100 µAlpha → 100 uguild.0-8/);
click('Back');const rate=d.querySelector('input[type=number]');rate.value='1.5';click('Review terms');click('Save reward terms');click('Save reward terms');await new Promise(r=>setTimeout(r,0));
assert.equal(writes,1);assert.equal(saved.rate_per_difficulty,1.5);assert.equal(saved.enabled,true);assert.equal(before.enabled,false);
dom.window.close();console.log('Reward terms: token units, review, fractional rates and single save passed.');
