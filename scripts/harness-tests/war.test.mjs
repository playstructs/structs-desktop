// What is left of War's suite now that its window is retired: the two Map
// Viewer fixes it pinned (the end banner by seat; a raid-status rebuild
// re-places every struct) and war.js's number words, which the Simulator's
// raid mode still draws with (simulator.html loads war.js).
//
//   bash scripts/make_harness.sh && node scripts/harness-tests/war.test.mjs
//
// Raids, targets and posture are the Console's now: sx-armada.test.mjs.
import { JSDOM } from 'jsdom';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const raidHarness = resolve(repo, 'frontend', '_harness_raid.html');
if (!existsSync(raidHarness)) { console.error('missing ' + raidHarness + ' — run: bash scripts/make_harness.sh'); process.exit(2); }

let failures = 0;
function check(name, ok, detail) {
  console.log((ok ? '  ok ' : 'FAIL ') + name + (ok || detail == null ? '' : ' — ' + detail));
  if (!ok) failures++;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 15000) {
  const t0 = Date.now();
  for (;;) { let v = null; try { v = fn(); } catch (e) { v = null; } if (v) return v; if (Date.now() - t0 > ms) return null; await sleep(30); }
}
const fold = (s) => String(s || '').replace(/[\s ]+/g, ' ').trim();
const errors = [];

// ══════════════════════════════════════════════════════════════════════════
// raidview: the end banner by seat; a raid-status rebuild keeps the structs
// ══════════════════════════════════════════════════════════════════════════
console.log('— raidview fixes');
async function loadRaid(qs) {
  const rdom = await JSDOM.fromFile(raidHarness, {
    url: pathToFileURL(raidHarness).href + '?label=raid-harness&' + qs, runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true,
    beforeParse(rw) { rw.HTMLCanvasElement.prototype.getContext = () => ({ fillStyle: null, fillRect() {}, drawImage() {}, getImageData: () => ({ data: [] }), clearRect() {}, canvas: { width: 0, height: 0 } }); },
  });
  const rw = rdom.window;
  await until(() => rw.RaidView && rw.RaidView._state.snapshot && rw.document.querySelector('#rv-map [id*="-struct-"]'), 15000);
  return rw;
}
for (const seat of ['commander', 'defender']) {
  const rw = await loadRaid('planet=2-8812&fixture=map' + (seat === 'defender' ? '' : ''));
  const cues = [];
  rw.StructsSound = { cue: (names) => cues.push(names[0]) };
  if (seat === 'defender') {
    // The same planet from the owner's chair: the install signs for Halcyon, not Tollan-3.
    rw.RaidView._state.controlled = { '1-3318': true };
  }
  const placed = () => rw.document.querySelectorAll('#rv-map [id*="-struct-"]').length;
  const before = placed();
  rw.RaidView._applyDelta({ category: 'raid_status', detail: { status: 'raidSuccessful', fleet_id: '9-4219' } });
  await sleep(50);
  if (seat === 'commander') check('a raid-status rebuild re-places every struct (the map no longer stands empty)', before > 0 && placed() === before, before + ' → ' + placed());
  await until(() => cues.length, 3000);
  check(seat + ': a landing reads ' + (seat === 'commander' ? 'VICTORY (we raided)' : 'DEFEAT (our planet)'), cues[0] === (seat === 'commander' ? 'banner.victory' : 'banner.defeat'), cues.join(','));
  rw.close();
}

// Net / Loss never read "−0g": -0 and anything that rounds to 0 is 0. Alpha is grams (units.js).
console.log('— no negative zero');
const dom = new JSDOM('<!doctype html><body></body>', { runScripts: 'outside-only', url: 'https://tauri.localhost/simulator.html' });
const w = dom.window;
w.addEventListener('error', (e) => errors.push(String(e.message)));
for (const f of ['units.js', 'sref.js', 'war.js']) w.eval(readFileSync(resolve(repo, 'frontend', f), 'utf8'));
check('war.js loads on its own, as the Simulator loads it', !!(w.War && w.War.nums && w.WarSim));
{
  const N = w.War.nums;
  check('approx (Net): −0 → 0, −0.4 → 0, 0.3 → 0, −20 → −20, 2,220 → ~2,220',
    [N.approx(-0), N.approx(-0.4), N.approx(0.3), N.approx(-20), N.approx(2220)].join('|') === '0|0|0|−20|~2,220', [N.approx(-0), N.approx(-0.4), N.approx(0.3), N.approx(-20), N.approx(2220)].join('|'));
  check('signed: −0 → 0, −0.4 → 0, −5 → −5', [N.signed(-0), N.signed(-0.4), N.signed(-5)].join('|') === '0|0|−5', [N.signed(-0), N.signed(-0.4), N.signed(-5)].join('|'));
  const lp = w.WarSim.lossParts({ lands_first: 3, of: 20, losses: [{ side: 'attacker', in: 3, count: 3, type: 'Starfighter', alpha: 0.2 }] });
  const host = w.document.createElement('div');
  lp.forEach((p) => host.appendChild(typeof p === 'string' ? w.document.createTextNode(p) : p));
  check('Loss column: a loss that rounds to nothing reads `0g`, never `−0g`', /· 0g$/.test(fold(host.textContent)) && !/−0/.test(host.textContent), fold(host.textContent));
  const lp2 = w.WarSim.lossParts({ lands_first: 3, of: 20, losses: [{ side: 'attacker', in: 3, count: 3, type: 'Starfighter', alpha: 120 }] });
  const host2 = w.document.createElement('div');
  lp2.forEach((p) => host2.appendChild(typeof p === 'string' ? w.document.createTextNode(p) : p));
  check('…and a real loss still reads `−120g`, its unit in small type that keeps its case', /· −120g$/.test(fold(host2.textContent)) && host2.querySelector('small.sui-unit.sx-g').textContent === 'g', fold(host2.textContent));
}
dom.window.close();

check('no page errors', errors.length === 0, errors.slice(0, 4).join(' | '));
console.log(failures ? failures + ' FAILED' : 'all passed');
process.exit(failures ? 1 : 0);
