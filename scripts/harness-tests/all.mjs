// Every front-end suite, each in its own process, judged by its exit code.
//
//   node scripts/harness-tests/all.mjs            all of them
//   node scripts/harness-tests/all.mjs sx- sound  only suites whose name contains one of these
//
// The list is the folder: a new `*.test.mjs` runs without being registered, and
// a deleted one is not missed. Suites read the repo by relative path, so they
// run from the repo root wherever this is started from. A suite that crashes
// prints no FAIL line, which is why only the exit code counts.
import { spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', '..');
// The longest first, so a slow suite never starts last and holds the run up.
const SLOW = ['sx-objects.test.mjs'];
const LIMIT_MS = 15 * 60_000;
const jobs = Math.max(1, Math.min(8, Math.floor(availableParallelism() / 2)));

const want = process.argv.slice(2);
const suites = readdirSync(here)
  .filter(f => f.endsWith('.test.mjs') && (!want.length || want.some(w => f.includes(w))))
  .sort((a, b) => SLOW.includes(b) - SLOW.includes(a) || a.localeCompare(b));
if (!suites.length) { console.error('no suite matches ' + want.join(' ')); process.exit(1); }

function run(file) {
  return new Promise(done => {
    const t0 = Date.now();
    const p = spawn(process.execPath, [resolve(here, file)], { cwd: root, timeout: LIMIT_MS });
    let out = '';
    p.stdout.on('data', d => { out += d; });
    p.stderr.on('data', d => { out += d; });
    p.on('error', e => done({ file, ok: false, why: e.message, out, s: 0 }));
    p.on('close', (code, signal) => done({ file, ok: code === 0, why: signal ? 'stopped by ' + signal : 'exit ' + code, out, s: (Date.now() - t0) / 1000 }));
  });
}

const results = [], queue = [...suites];
await Promise.all(Array.from({ length: Math.min(jobs, suites.length) }, async () => {
  while (queue.length) {
    const r = await run(queue.shift());
    results.push(r);
    console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${r.file} · ${r.s.toFixed(1)} s${r.ok ? '' : ' · ' + r.why}`);
  }
}));

const bad = results.filter(r => !r.ok);
for (const r of bad) {
  const fails = r.out.split('\n').filter(l => /^\s*(FAIL|not ok)\b/.test(l));
  console.log(`\n── ${r.file} (${r.why})\n` + (fails.length ? fails : r.out.trim().split('\n').slice(-15)).join('\n'));
}
console.log(`\n${results.length - bad.length} of ${results.length} suites passed`);
process.exit(bad.length ? 1 : 0);
