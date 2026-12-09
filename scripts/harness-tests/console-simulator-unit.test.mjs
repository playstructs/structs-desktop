import {JSDOM} from 'jsdom';import fs from 'node:fs';import assert from 'node:assert/strict';
const dom=new JSDOM('<main></main>',{runScripts:'outside-only'}),w=dom.window,d=w.document;
for(const f of ['simulator-types','simulator-chain','simulator-setup','battle-art','console/simulator-unit'])w.eval(fs.readFileSync('frontend/'+f+'.js','utf8'));
const node=(tag,text,cls)=>{const n=d.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
for(const t of Object.values(w.SimulatorSetup.types)){
 const art=w.ConsoleSimulatorUnit.art(t,node);assert.ok(art.querySelectorAll('img').length,t.type+' has bundled art');for(const img of art.querySelectorAll('img'))assert.ok(fs.existsSync('frontend/'+img.getAttribute('src').slice(3)),img.src);
 for(const ambit of w.SimulatorChain.AMBITS){const host=d.querySelector('main');w.ConsoleSimulatorUnit.detail({host,node,typeId:t.id,ambit});assert.match(host.textContent,new RegExp(t.maxHealth+' health'));const actual=w.ConsoleSimulatorUnit.weapons(t,ambit);for(const weapon of actual){const key=['primaryWeapon','secondaryWeapon'].find(k=>(t[k==='primaryWeapon'?'primary_weapon_label':'secondary_weapon_label']||'')===weapon.name);if(key)assert.equal(weapon.damage,w.SimulatorChain.weaponField(t,key,'Damage'));assert.ok(weapon.reach.every(a=>w.SimulatorChain.AMBITS.includes(a)));}}
}
const command=w.SimulatorSetup.types[w.SimulatorSetup.commandId],a=w.ConsoleSimulatorUnit.weapons(command,'land'),b=w.ConsoleSimulatorUnit.weapons(command,'water');assert.equal(JSON.stringify(a[0].reach),JSON.stringify(['land']));assert.equal(JSON.stringify(b[0].reach),JSON.stringify(['water']));
const art=w.ConsoleSimulatorUnit.art(command,node),img=art.querySelector('img');img.dispatchEvent(new w.Event('error'));assert.equal(art.contains(img),false);
w.close();console.log('Simulator unit presentation: every fleet type has existing art layers, facts use native type fields, local weapon reach follows current ambit and failed images degrade safely.');
