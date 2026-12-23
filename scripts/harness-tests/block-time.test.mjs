/* The block time is measured, never written down (src-tauri/src/chain_clock.rs → units.js `blockSecs`).
 * It was 5.2 s until 2026-12-09 and about 1.5 s since; every fixed copy went on saying the old one. */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
let failed = 0;
const check = (name, ok, detail) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok || !detail ? '' : ' — ' + detail)); if (!ok) failed++; };
const units = readFileSync(resolve(repo, 'frontend/units.js'), 'utf8');
const settle = () => new Promise(r => setTimeout(r, 5));
const load = answer => { const w = {}; if (answer) w.__TAURI__ = { core: { invoke: c => (w.asked = c, answer()) } }; new Function('window', units)(w); return w; };

let w = load();
check('with no app to ask, a window uses the last measure on record', w.StructsUnits.blockSecs() === 1.5);
w = load(() => Promise.resolve({ block_ms: 2310 })); await settle();
check('a window follows the pace the app measured', w.asked === 'mcp_chain_pace' && w.StructsUnits.blockSecs() === 2.31);
for (const [what, answer] of [['nothing', () => Promise.resolve(null)], ['a refusal', () => Promise.reject(new Error('no'))], ['an impossible pace', () => Promise.resolve({ block_ms: 90000 })], ['a zero', () => Promise.resolve({ block_ms: 0 })]]) {
  w = load(answer); await settle();
  check('…and ' + what + ' changes nothing', w.StructsUnits.blockSecs() === 1.5);
}

/* No fixed copy comes back. The Simulator plays at speeds of its own, and a test may name the pace it was drawn at. */
const walk = dir => readdirSync(dir).flatMap(n => { const p = resolve(dir, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
const front = [...readdirSync(resolve(repo, 'frontend')).map(n => resolve(repo, 'frontend', n)).filter(p => statSync(p).isFile()), ...walk(resolve(repo, 'frontend/console'))]
  .filter(p => /\.js$/.test(p) && !/\/_|\/simulator|\/simcode\.js|\/units\.js/.test(p));
const rust = walk(resolve(repo, 'src-tauri/src')).filter(p => /\.rs$/.test(p) && !/chain_clock\.rs|hasher\/difficulty\.rs|simulator\.rs|matrix\/sim\.rs/.test(p));
const FIXED = /\b5\.28\b|\b5\.3\b|\b5\.76\b|\b5\.9\b|\b5[_]?280\b|\b5[_]?300\b|\b16[_]?36[34]\b|BLOCK_(S|SECS|SECONDS)\s*(:\s*f64\s*)?=\s*\d|blocks\w*(\([^)]*\))?\s*\*\s*6\b/;
const hits = [];
for (const p of [...front, ...rust]) {
  const src = readFileSync(p, 'utf8').replace(/\/\*[\s\S]*?\*\//g, c => c.replace(/[^\n]/g, '')), body = p.endsWith('.rs') ? src.split(/\n#\[cfg\(test\)\]\s*\n(?:pub(?:\(crate\))? )?mod /)[0] : src;
  body.split('\n').forEach((line, i) => { const code = line.replace(/^\s*(\/\/|\*|\/\*).*$/, '').replace(/\s\/\/.*$/, ''); if (FIXED.test(code) && !/REACT_BLOCK_SECS|REACT_SOURCE/.test(code)) hits.push(relative(repo, p) + ':' + (i + 1) + ' ' + code.trim().slice(0, 90)); });
}
check(`no fixed block time in ${front.length} window files and ${rust.length} Rust files`, !hits.length, '\n  ' + hits.join('\n  '));

/* A proof's age is the one guess that must stay slow: ahead of the chain, the proof is refused. */
const users = rust.filter(p => /SLOWEST_BLOCK_MS/.test(readFileSync(p, 'utf8'))).map(p => relative(repo, p));
check('only the proof-age guess uses the slow figure', !users.length, users.join(', '));
process.exit(failed ? 1 : 0);
