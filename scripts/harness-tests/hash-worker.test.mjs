// The Rust hasher stands in for the webapp's TaskWorker. This runs the shim out
// of frontend/structs-config.js against the webapp's OWN TaskProcess, TaskState
// and WorkDifficulty, so a protocol the game has moved on from fails here
// instead of as a task that quietly terminates in a player's browser.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

const root = new URL('../../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');
const webapp = (p) => read('structs-webapp/src/js/' + p);
const strip = (t) => t.replace(/^import .*$/mg, '').replace(/^export /mg, '');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const config = read('frontend/structs-config.js');
const shim = config.slice(config.indexOf('// ── Rust Hasher: Worker Shim ──'), config.indexOf('// ── GameState Sync to Rust ──'));
assert.ok(shim.length > 1000, 'the shim is where it was');

// The page: a Worker to wrap, the app's event bus, and Rust's side of invoke.
const calls = [], heard = {}, events = [];
class FakeWorker { postMessage() {} terminate() { this.gone = true; } }
const win = {
  Worker: FakeWorker, gameState: { currentBlockHeight: 0 },
  StructsEvents: { listen: async (name, fn) => { (heard[name] ||= new Set()).add(fn); return () => heard[name].delete(fn); } },
  __TAURI__: { core: { invoke: async (cmd, args) => { calls.push([cmd, args]); return true; } } },
  dispatchEvent: (e) => events.push(e),
};
const emit = (name, payload) => [...(heard[name] || [])].forEach((fn) => fn({ payload }));
new Function('window', 'Blob', 'URL', 'console', shim)(win, class {}, { createObjectURL: () => 'blob:x', revokeObjectURL() {} }, { info() {}, error() {}, warn() {} });

const sha256 = (v) => createHash('sha256').update(typeof v === 'string' ? v : Buffer.from(v)).digest('hex');
const game = new Function('window', 'Worker', 'sha256', 'TaskWorkerChangedEvent', 'TaskStateChangedEvent', 'AbstractFactory', 'console',
  ['constants/TaskConstants.js', 'constants/TaskStatus.js', 'constants/TaskTypes.js', 'constants/ObjectTypes.js', 'util/ExactInteger.js', 'util/WorkDifficulty.js',
    'util/DifficultyEstimator.js', 'models/TaskState.js', 'factories/TaskStateFactory.js', 'models/TaskProcess.js']
    .map((p) => strip(webapp(p)).replace(/OBJECT_TYPES\b/g, 'OBJECT_TYPE').replace(/import\.meta\.url/g, '"http://x/"')
      .replace(/^import\s*\{[^}]*\}[^;]*;/mg, '')).join('\n')
  + '\nreturn { TASK, TaskState, TaskProcess, TaskStateFactory, timedTarget, workProof, proofScore, firstLegalHeight };')(
  win, win.Worker, sha256, class { constructor(s) { this.kind = 'worker'; this.state = s; } }, class { constructor(s) { this.kind = 'state'; this.state = s; } }, class {}, { log() {}, warn() {} });

const CHALLENGE = '879ca5f58008ccc782e6622f45e9209601d09c65c20319b021a678460c77f005';
const task = (over) => {
  const s = new game.TaskStateFactory().initStructTask('5-12', 'BUILD', 1000, 700);
  Object.assign(s, { challenge: CHALLENGE, rules_height: '1002' }, over);
  s.setBlockCheckpoint(1002);
  return s;
};
const replies = () => events.filter((e) => e.kind === 'worker').map((e) => e.state);
const started = () => calls.filter(([c]) => c === 'start_hash_task').map(([, a]) => a.params);
// What Rust sends: the state it was given, in the webapp's spelling, Dates as ms.
const fromRust = (over) => ({ ...started().at(-1), status: 'running', ...over });

// 1. It starts, answers the handshake, and hands Rust the job as posted.
assert.equal(game.TASK.WORKER_VERSION, 'work-v024-1', 'a new protocol: read TaskWorker.js again, then move this');
const p = new game.TaskProcess(task());
p.start();
await sleep(20);
assert.equal(p.workerHandshake, null, 'the handshake is answered');
assert.equal(replies().at(-1).status, 'waiting');
assert.equal(started().length, 1);
const params = started()[0];
assert.deepEqual([params.challenge, params.work_range, params.block_start, params.first_legal_height], [CHALLENGE, '700', '1000', String(game.firstLegalHeight(1000, 700))]);
assert.equal(typeof params.block_checkpoint_time, 'number', 'Dates cross as ms');

// 2. A new block is not news to Rust; newer rules are. Replies keep up with both.
p.setBlockCheckpoint(1003);
await sleep(5);
assert.equal(calls.filter(([c]) => c === 'update_hash_task').length, 0);
const newer = task({ rules_height: '1004', work_range: '650', submission_blocker: 'under_raid' });
newer.setBlockCheckpoint(1004);
p.replaceState(newer);
await sleep(5);
const updates = calls.filter(([c]) => c === 'update_hash_task');
assert.equal(updates.length, 1);
assert.deepEqual([updates[0][1].params.work_range, updates[0][1].params.submission_blocker], ['650', 'under_raid']);
const n = replies().length;
emit('hash_progress', fromRust({ iterations: 5_000_000 }));
assert.equal(replies().length, n + 1, 'progress after an update carries the revision the game expects');
assert.deepEqual([replies().at(-1).work_range, replies().at(-1).rules_height], ['650', '1004'], 'and that revision’s rules, not the ones Rust began with');
assert.ok(replies().at(-1).process_start_time instanceof Date);

// 3. A finished proof waits for the height the game will take it at.
const eligible = win.__STRUCTS_PROOF_ELIGIBLE__;
let nonce = 0;
while (game.proofScore(game.workProof(CHALLENGE, String(nonce))) > (2n ** 64n - 1n) / 4096n) nonce++;
const done = fromRust({ status: 'completed', result_exists: true, result_nonce: String(nonce), result_hash: game.workProof(CHALLENGE, String(nonce)) });
win.gameState.currentBlockHeight = 1100;
const before = replies().length;
emit('hash_complete', done);
await sleep(20);
assert.equal(replies().length, before, 'held: the limit has not risen to it');
win.gameState.currentBlockHeight = 1650;
await sleep(1100);
const last = replies().at(-1);
assert.equal(last.status, 'completed');
last.setBlockCheckpoint(1650);
assert.ok(last.checkResultProof(), 'the game’s own check takes it');

// 4. Eligible is the game's own rule, on both kinds of work.
const hash = (score) => score.toString(16).padStart(16, '0') + '0'.repeat(48);
for (const range of [165, 700, 3600]) {
  for (let h = 1000; h <= 1000 + range + 2; h += Math.max(1, Math.floor(range / 90))) {
    const { limit } = game.timedTarget(1000, range, h);
    const snap = (score) => ({ block_start: 1000, work_range: String(range), score_limit: null, result_hash: hash(score) });
    assert.equal(eligible(snap(limit), h), limit > 0n, `range ${range} at ${h}`);
    assert.equal(eligible(snap(limit + 1n), h), false, `range ${range} at ${h}, one over`);
  }
}
const daily = { block_start: '1000', work_range: null, score_limit: '30744573456', first_legal_height: '1001', result_hash: hash(30744573456n) };
assert.deepEqual([eligible(daily, 1000), eligible(daily, 1001), eligible({ ...daily, result_hash: hash(30744573457n) }, 9999)], [false, true, false]);

// 5. A stopped worker stops Rust, and says nothing more.
const quiet = replies().length;
p.clearWorker();
await sleep(5);
assert.deepEqual(calls.at(-1), ['stop_hash_task', { pid: '5-12' }]);
emit('hash_progress', fromRust({}));
assert.equal(replies().length, quiet);

console.log('all checks passed');
process.exit(0);
