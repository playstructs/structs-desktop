// No Tauri command may run on the main thread.
//
//   node scripts/harness-tests/commands.test.mjs
//
// Tauri runs a plain `#[tauri::command] pub fn` ON THE MAIN THREAD, the one
// that delivers every click and key to every window. 107 commands were
// written that way. One of them, `mcp_needs_you`, recomputes Needs you by
// walking the perception snapshot under its RwLock, and that lock has a
// writer for every GRASS frame: a sample of the running app (2026-12-04)
// caught it on the main thread, and the player saw clicks on the map not
// register for seconds right after opening the Cluster panel. Others wrote
// config files with fsync, SQLite telemetry rows, or the board's HTML.
//
// `#[tauri::command(async)]` runs a plain fn on the worker pool instead. An
// `async fn` already runs there. This test fails on any command that is
// neither, so a new one cannot quietly bring the freeze back.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

let failures = 0;
const check = (label, ok, detail) => {
  if (ok) { console.log('  ok ' + label); return; }
  failures++;
  console.log('FAIL ' + label + (detail ? ' — ' + detail : ''));
};

const root = process.cwd();
const src = join(root, 'src-tauri', 'src');
const files = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (name.endsWith('.rs')) files.push(p);
  }
})(src);

// The attribute, any further attributes or `///` doc lines, then the signature.
// (A doc line under the attribute once hid hasher/mod.rs start_hash_task_core.)
const CMD = /#\[tauri::command(?:\(([^\]]*)\))?\]\s*(?:(?:#\[[^\]]*\]|\/\/[^\n]*)\s*)*pub\s+(async\s+)?fn\s+(\w+)/g;
let total = 0;
const onMain = [];
for (const f of files) {
  const text = readFileSync(f, 'utf8');
  for (const m of text.matchAll(CMD)) {
    total++;
    const flagged = /\basync\b/.test(m[1] || '');
    if (!m[2] && !flagged) onMain.push(relative(root, f) + ' ' + m[3]);
  }
}

console.log('\n— Tauri commands stay off the main thread');
check('the scan finds the app\'s commands', total >= 200, `found ${total}`);
check('every command is an async fn or #[tauri::command(async)]', onMain.length === 0, onMain.join(', '));

console.log(failures ? `\n${failures} failure(s)` : '\nall passed');
process.exit(failures ? 1 : 0);
