// The raid's payoff in the Map Viewer: the landing band's words, the reads the
// band makes when a raid ends, and where After action leads now (the raid's
// history in the Console).
//
//   node scripts/harness-tests/payoff.test.mjs
//
// payoff.js is loaded by the raid window on demand (raidview-map.js). The After
// action card it could also draw belonged to the retired Command window.
import { JSDOM } from 'jsdom';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { readFileSync } from 'node:fs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
let failures = 0;
function check(name, ok, detail) {
  console.log((ok ? '  ok ' : 'FAIL ') + name + (ok || detail == null ? '' : ' — ' + detail));
  if (!ok) failures++;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [];
const dom = new JSDOM('<!doctype html><body></body>', { runScripts: 'outside-only', url: 'https://tauri.localhost/raidview.html?planet=2-8812' });
const w = dom.window;
const invokes = [];
const ANSWERS = {
  mcp_service_record: { now: { stored_ore_g: 4033 }, hulls: [] },
  mcp_erasures: { rows: [{ kv: { cause: 'own_act', planet: '2-8812', blocks: 6710 } }, { kv: { cause: 'raid', planet: '2-8812' } }, { kv: { cause: 'own_act', planet: '2-1' } }], block_ms: 5900 },
};
w.__TAURI__ = { core: { invoke: (cmd, args) => { invokes.push({ cmd, args }); return cmd in ANSWERS ? Promise.resolve(JSON.parse(JSON.stringify(ANSWERS[cmd]))) : Promise.resolve(null); } } };
w.addEventListener('error', (e) => errors.push(String(e.message)));
w.eval(readFileSync(resolve(repo, 'frontend', 'payoff.js'), 'utf8'));
const calls = (cmd) => invokes.filter((c) => c.cmd === cmd);

// ══════════════════════════════════════════════════════════════════════════
console.log('— the words (pure; the landing band and the cards share them)');
const W = w.Payoff.words;
check('`3,900 ore taken · his store emptied` (ore is ore: never priced in α)', W.oreTaken(3900, true, 'his') === '3,900 ore taken · his store emptied');
check('`4,033 ore to refine · about 1g of Alpha a day at this hash`', W.queue(4033, 1) === '4,033 ore to refine · about 1g of Alpha a day at this hash', W.queue(4033, 1));
check('…no refinery read: the pace is absent, never invented', W.queue(4033, null) === '4,033 ore to refine' && W.pace(0) === null);
check('`~11 h of refining lost · he took his Refinery offline at 375` (6,710 blocks at 5.9 s)',
  W.ownAct({ kv: { blocks: 6710, block_ms: 5900, type: 'Ore Refinery', work: 'refining', at: 2591375, destroyed: false } }) === '~11 h of refining lost · he took his Refinery offline at 375');
check('hours wear `~`: 7,210 → `~11 h 49 m`, 6,570 → `~10 h 46 m`, 28 → `~2 min 45 s`',
  W.hours(7210, 5900) === '~11 h 49 m' && W.hours(6570, 5900) === '~10 h 46 m' && W.hours(28, 5900) === '~2 min 45 s', [W.hours(7210, 5900), W.hours(6570, 5900), W.hours(28, 5900)].join(' / '));
check('…clears in ~11 years at this hash (one figure, in years)', W.clears(4033, 1) === 'clears in ~11 years at this hash');


console.log('\n— what the band reads when a raid ends');
{
  const r = await w.Payoff.landing('2-8812', '1-2207');
  check('the raider\'s queue and the planet\'s own acts are read once each', calls('mcp_service_record').length === 1 && calls('mcp_service_record')[0].args.player === '1-2207'
    && calls('mcp_erasures').length === 1 && calls('mcp_erasures')[0].args.planet === '2-8812' && calls('mcp_erasures')[0].args.window === '24h');
  check('…the queue as read, and only this planet\'s own acts', r.queue === 4033 && r.own.length === 1 && r.block_ms === 5900, JSON.stringify(r));
  ANSWERS.mcp_service_record = null; ANSWERS.mcp_erasures = null;
  const none = await w.Payoff.landing('2-8812', null);
  check('a read that fails is absent, never a zero', none.queue === null && none.own.length === 0, JSON.stringify(none));
}

console.log('\n— After action leads to the raid\'s history in the Console');
{
  invokes.length = 0;
  check('After action opens for a planet', w.Payoff.open('2-8812') === true);
  await sleep(10);
  check('…the Console at Intel ▸ History for that planet', JSON.stringify(calls('open_console_window').map((c) => c.args)) === '[{"route":"lab/history/raid/2-8812"}]', JSON.stringify(invokes));
  check('…a route Rust accepts', /\["history", "raid", planet\] => id\(planet, "2"\)/.test(readFileSync(resolve(repo, 'src-tauri', 'src', 'mcp', 'command_windows.rs'), 'utf8')));
  invokes.length = 0;
  check('anything that is not a planet opens nothing', w.Payoff.open('9-61') === false && w.Payoff.open('2-8812/x') === false && invokes.length === 0);
  check('no retired window is asked for', !/open_board_window/.test(readFileSync(resolve(repo, 'frontend', 'payoff.js'), 'utf8')));
}

console.log('\n— the landing band (raidview-map.js, P1:1 = S2:4)');
const rv = readFileSync(resolve(repo, 'frontend', 'raidview-map.js'), 'utf8');
const band = rv.slice(rv.indexOf('function endBand('), rv.indexOf('function lostOf('));
check('the band prices no ore in α (no `Net … α`) and says the haul in Payoff\'s words', !/'Net /.test(band) && !/'α'/.test(band) && /W\.oreTaken\(/.test(band) && /W\.queue\(/.test(band) && /W\.ownAct\(/.test(band));
check('…its one Next line, `raidable: …`, his own act in its own group, and focus lands once on `After action ›`',
  /'Next' \+ SEP/.test(band) && /raidable: /.test(band) && /'His own act'/.test(band) && /mem\.afterFocused/.test(band) && /After action /.test(band) && /PO\.open\(mem\.planet\)/.test(band) && /P\.landing\(mem\.planet, mem\.raider\)/.test(band));
check('payoff.js loads on demand in the raid window only (never in a framed card, whose commands are measured)',
  !/payoff\.js/.test(readFileSync(resolve(repo, 'frontend', 'raidview.html'), 'utf8')) && /sc\.src = 'payoff\.js'/.test(rv) && /hasAttribute\('data-embed'\)\) return;/.test(rv) && !/invoke\('mcp_(service_record|erasures)'/.test(rv));
const src = readFileSync(resolve(repo, 'frontend', 'payoff.js'), 'utf8');
check('payoff.js never writes markup (no innerHTML)', !/innerHTML/.test(src));
check('no page errors', errors.length === 0, errors.join(' | '));
console.log(failures ? '\n' + failures + ' FAILED' : '\nall passed');
process.exit(failures ? 1 : 0);
