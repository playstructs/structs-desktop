// Native Energy overview boundaries: missing observations, exact targets and retries.
import { JSDOM } from 'jsdom';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const dom = new JSDOM('<main></main>', { runScripts: 'outside-only' });
const w = dom.window, host = w.document.querySelector('main');
const calls = [];
let fail = false, pending;
w.Power = { fmt: { pw: n => n + 'kW' }, infuse: (...args) => calls.push(['infuse', ...args]) };
w.StructsScope = { get: () => 'guild:0-12', word: () => 'Selected guild' };
w.Command = {
  route: (name, args) => {
    calls.push([name, args]);
    if (fail) return Promise.reject(new Error('offline'));
    if (pending) return pending;
    return Promise.resolve({ substations: [{ id: '4-27', name: '<img src=x>', capacity_mw: 0, connections: 0 }] });
  },
  go: (...args) => calls.push(['go', ...args]),
  openDossier: (...args) => calls.push(['dossier', ...args]),
};
w.eval(readFileSync(new URL('../../frontend/energy-workspace.js', import.meta.url), 'utf8'));
const model = { player: '1-23', raw: { own_mw: 0, shared_mw: 2000000 }, reactor: { id: '3-8' } };
const options = { host: 'native-ticket' };
const tick = () => new Promise(resolve => setTimeout(resolve, 0));
const click = text => [...host.querySelectorAll('button')].find(b => b.textContent === text).click();
const render = () => { host.textContent = ''; w.EnergyWorkspace.render(host, model, options, () => calls.push(['refresh'])); };
render(); await tick();
assert.deepEqual([...host.querySelectorAll('dd')].map(n => n.textContent), ['0kW', '2kW', 'Unavailable', 'Unavailable', 'Unavailable', 'Unavailable']);
assert.deepEqual(JSON.parse(JSON.stringify(calls[0])), ['viz_wall', { scope: 'guild:0-12', group_by: 'substation' }]);
assert.equal(host.querySelector('tbody img'), null);
assert.match(host.querySelector('tbody').textContent, /<img src=x>/);
assert.match(host.querySelector('tbody').textContent, /Unavailable/);
click('Inspect');
assert.deepEqual(calls.at(-1), ['dossier', 'substation', '4-27']);
click('Review infusion');
assert.equal(calls.at(-1)[1], model);
assert.equal(calls.at(-1)[2], options);
click('Market');
assert.deepEqual(calls.at(-1), ['go', 'power', 'market']);
fail = true; render(); await tick();
assert.match(host.textContent, /Station observations unavailable/);
fail = false; click('Retry station read'); await tick();
assert.ok(host.querySelector('tbody'));
fail = true; click('Open Comms'); await tick();
assert.match(host.textContent, /Comms could not open/);
fail = false;
let resolveRead;
pending = new Promise(resolve => { resolveRead = resolve; });
render(); host.remove(); resolveRead({ substations: [{ id: '4-stale' }] }); await tick();
assert.equal(host.querySelector('tbody'), null);
dom.window.close();
console.log('Energy overview: observation, target, native action, retry and stale-read checks passed');
