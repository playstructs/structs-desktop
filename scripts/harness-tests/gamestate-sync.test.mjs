// The game window's push of the webapp's gameState to Rust (frontend/structs-config.js, the
// `GameState Sync to Rust` block → sync_game_state, src-tauri/src/game_state.rs).
// The build draw crosses in the unit its source gives: the Guild API's snake_case `build_draw` is
// WATTS (Rust multiplies it, `into_milliwatts`); its raw `build_draw_p` and the chain's camelCase
// `buildDraw` are MILLIWATTS and cross as `build_draw_mw`, never multiplied.
// Run from the repo root: node scripts/harness-tests/gamestate-sync.test.mjs
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { check, done } from './_sx.mjs';

const src = readFileSync(new URL('../../frontend/structs-config.js', import.meta.url), 'utf8');
const a = src.indexOf('// ── GameState Sync to Rust ──'), b = src.indexOf('// ── Web Locks probe ──');
check('the sync block exists between its markers', a > 0 && b > a);
const block = src.slice(a, b);

/* Push one catalogue through the block, as the Rust tick would trigger it; answer the struct types sent. */
function push(types) {
  const listeners = {}, sent = [];
  const win = {
    addEventListener: (k, f) => { listeners[k] = f; },
    gameState: { currentBlockHeight: 2612440, structTypes: { structTypes: types } },
    __TAURI__: { core: { invoke: (cmd, args) => { if (cmd === 'sync_game_state') sent.push(args.state); return Promise.resolve(10000); } } },
  };
  win.self = win;
  const ctx = vm.createContext({ window: win, self: win, setTimeout: () => 0, console: { info() {}, warn() {} }, Date });
  vm.runInContext(block, ctx);
  listeners['structs:sync-tick']();
  return sent.length ? sent[0].struct_types : null;
}
const T = (more) => Object.assign({ id: 1, type: 'Command Ship', category: 'fleet', passive_draw: 50 }, more);

let t = push([T({ build_draw: 50 })])['1'];
check('the Guild API\'s snake_case watts cross as build_draw (Rust multiplies), no milliwatt figure', t.build_draw === 50 && t.build_draw_mw === null, JSON.stringify(t));
t = push([T({ buildDraw: '50000' })])['1'];
check('the chain\'s camelCase buildDraw (milliwatts) crosses as build_draw_mw, never as watts', t.build_draw === null && t.build_draw_mw === 50000, JSON.stringify(t));
t = push([T({ build_draw: 50, build_draw_p: 50000 })])['1'];
check('the Guild API\'s raw build_draw_p wins: milliwatts as they are, the watt figure not sent', t.build_draw === null && t.build_draw_mw === 50000, JSON.stringify(t));
t = push([T({ build_draw: 2, buildDraw: 2000000 })])['1'];
check('snake_case present: it is the watt figure, camelCase beside it is not taken as milliwatts', t.build_draw === 2 && t.build_draw_mw === null, JSON.stringify(t));
t = push([T({ build_draw: 1.5 })])['1'];
check('a fractional watt figure crosses as whole milliwatts (Rust holds whole watts; 1.5 would drop the push)', t.build_draw === null && t.build_draw_mw === 1500, JSON.stringify(t));
t = push([T({})])['1'];
check('no draw at all: both absent, never a zero', t.build_draw === null && t.build_draw_mw === null, JSON.stringify(t));
t = push([{ id: 14, type: 'Ore Extractor', category: 'planet', build_draw: 500, build_draw_p: 500000, passive_draw: 500 }])['14'];
check('the 500 W extractor: 500,000 mW from build_draw_p', t.build_draw_mw === 500000 && t.passive_draw === 500, JSON.stringify(t));

done();
