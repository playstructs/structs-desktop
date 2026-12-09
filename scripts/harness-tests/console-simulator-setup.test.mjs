import {JSDOM} from 'jsdom';import fs from 'node:fs';import assert from 'node:assert/strict';
const dom=new JSDOM('<main id="battle-setup"></main>',{runScripts:'outside-only'}),w=dom.window,d=w.document;
for(const f of ['simulator-types','simulator-chain','simulator-setup','simcode'])w.eval(fs.readFileSync('frontend/'+f+'.js','utf8'));
const setup=w.SimulatorSetup;
for(const mode of ['easy','difficult','hard','random'])for(const seed of ['training','test','another']){const units=setup.layout(mode,seed);setup.validate(units);assert.equal(JSON.stringify(units),JSON.stringify(setup.layout(mode,seed)));const config={difficulty:'difficult',blockMs:6000,seed,charge:{player:9,computer:12},units};const decoded=w.StructsSimCode.decode(w.StructsSimCode.encode(config));setup.validate(decoded.units);assert.equal(JSON.stringify(decoded.units),JSON.stringify(units));assert.equal(JSON.stringify(setup.swappedConfig(setup.swappedConfig(config))),JSON.stringify(config));}
assert.throws(()=>setup.validate([]),/command ship/);
w.eval(fs.readFileSync('frontend/console/simulator-fleet-editor.js','utf8'));
w.eval(fs.readFileSync('frontend/console/simulator-setup.js','utf8'));
const click=text=>[...d.querySelectorAll('button')].find(b=>b.textContent===text).click();assert.equal(d.querySelectorAll('table').length,2);click('Export battle link');const output=d.querySelector('[aria-label="Exported battle link"]'),initial=output.value;assert.ok(initial.startsWith('https://structs.app/sim/'));
d.querySelector('[aria-label="Your opening charge"]').value=30;click('Swap fleets');assert.equal(d.querySelector('[aria-label="Computer opening charge"]').value,'30');click('Export battle link');assert.notEqual(output.value,initial);
const input=d.querySelector('[aria-label="Battle code or link"]');input.value='invalid!!!';click('Import battle');assert.match(d.body.textContent,/Invalid battle code/);input.value=initial;click('Import battle');click('Load battle setup');click('Export battle link');assert.equal(output.value,initial);
console.log('Simulator setup: deterministic presets, fleet validity, code round trips, reversible swap, new setup rendering, import failure and export settings passed.');w.close();
