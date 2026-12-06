// Does every command the window calls actually exist in Rust, with the
// argument names Rust expects?
//
// The harness stubs `invoke`, so a mistyped command name or a wrong argument
// name passes every other test in this directory and fails only in the real
// app — silently, as a rejected promise inside a .catch(). That is the one
// class of bug the fixtures structurally cannot catch, and it is exactly the
// class that a long run of new commands produces.
//
// Tauri converts JS camelCase arguments to Rust snake_case, so `roomId` in
// the window must be `room_id` in the signature.
import { readFileSync, readdirSync } from 'fs';
import { topLevelKeys, nestedObject, rustFiles } from './_parse.mjs';

let failures = 0;
const check = (label, ok, detail) => {
  if (ok) { console.log('  ok ' + label); return; }
  failures++;
  console.log('FAIL ' + label + (detail ? ' — ' + detail : ''));
};

const root = process.cwd();
const rustDir = root + '/src-tauri/src';


// ── What Rust offers ────────────────────────────────────────────────────────
// A command is `#[tauri::command]` (or `#[tauri::command(rename_all = …)]`) followed by a fn, whose parameters are the
// argument names it will accept.
const commands = new Map();
for (const f of rustFiles(rustDir)) {
  const src = readFileSync(f, 'utf8');
  const re = /#\[tauri::command(?:\([^)]*\))?\][\s\S]{0,200}?fn\s+([a-z0-9_]+)\s*\(([\s\S]*?)\)\s*(?:->|\{)/g;
  let m;
  while ((m = re.exec(src))) {
    const params = m[2]
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean)
      .map((p) => p.split(':')[0].trim().replace(/^mut\s+/, ''))
      .filter((p) => p && p !== 'self');
    commands.set(m[1], { params, file: f.slice(root.length + 1) });
  }
}
check('Rust exposes commands to find', commands.size > 40, String(commands.size));

// ── Structs an argument can carry ───────────────────────────────────────────
//
// Tauri renames top-level command arguments from camelCase to snake_case. It
// does NOT touch the fields inside a struct one of them carries — those are
// plain serde, so they need `rename_all` or the window must send them exactly
// as Rust spells them.
//
// This check exists because the version without it passed while a real reply
// was failing in the app with "missing field event_id". Checking only the
// outer names is checking the easy half.
const structs = new Map();
for (const f of rustFiles(rustDir)) {
  const src = readFileSync(f, 'utf8');
  const re = /#\[derive\([^)]*Deserialize[^)]*\)\]\s*((?:#\[[^\]]*\]\s*)*)pub struct\s+([A-Za-z0-9_]+)\s*\{([\s\S]*?)\n\}/g;
  let m;
  while ((m = re.exec(src))) {
    const camel = /rename_all\s*=\s*"camelCase"/.test(m[1]);
    const fields = new Set(
      (m[3].match(/^\s*pub\s+([a-z0-9_]+)\s*:/gm) || [])
        .map((x) => x.replace(/^\s*pub\s+/, '').replace(/\s*:$/, '').trim())
        .map((x) => (camel ? x.replace(/_([a-z])/g, (_, c) => c.toUpperCase()) : x))
    );
    if (fields.size) structs.set(m[2], { fields, camel });
  }
}

const structArgs = new Map();
for (const f of rustFiles(rustDir)) {
  const src = readFileSync(f, 'utf8');
  const re = /#\[tauri::command(?:\([^)]*\))?\][\s\S]{0,200}?fn\s+([a-z0-9_]+)\s*\(([\s\S]*?)\)\s*(?:->|\{)/g;
  let m;
  while ((m = re.exec(src))) {
    for (const p of m[2].split(',')) {
      const bits = p.split(':');
      if (bits.length < 2) continue;
      const arg = bits[0].trim().replace(/^mut\s+/, '');
      const ty = bits.slice(1).join(':').trim().replace(/^Option</, '').replace(/>$/, '');
      if (!structs.has(ty)) continue;
      if (!structArgs.has(m[1])) structArgs.set(m[1], new Map());
      structArgs.get(m[1]).set(arg, ty);
    }
  }
}
check('command arguments carrying structs are found',
  structArgs.size > 0, [...structArgs.keys()].join(', '));

// ── What main.rs actually registers ─────────────────────────────────────────
// A command that exists but is never handed to the handler list is not
// callable: the window gets "command not found" at runtime.
const main = readFileSync(rustDir + '/main.rs', 'utf8');
const handler = main.slice(main.indexOf('generate_handler!'));
// Match the WHOLE path and take its last segment. Matching `a::b` greedily
// from the start turns `mcp::raid_view::mcp_raid_view_open` into `raid_view`
// and reports every multi-segment registration as missing.
const registered = new Set(
  (handler.match(/([a-z0-9_]+(?:::[a-z0-9_]+)*)\s*,/g) || [])
    .map((s) => s.replace(/,\s*$/, '').trim().split('::').pop())
);

// ── What the window calls ───────────────────────────────────────────────────
const camelToSnake = (s) => s.replace(/([A-Z])/g, (c) => '_' + c.toLowerCase());
const front = readdirSync(root + '/frontend')
  .filter((f) => f.endsWith('.js') && !f.startsWith('_'))
  .map((f) => 'frontend/' + f);


// Rust spells the argument snake_case; the window spells it camelCase.
function camelOf(snake) {
  return snake.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
}


const calls = [];
// A file's own one-line wrappers around invoke: `function read0(cmd, args) {
// return invoke(cmd, args)… }`. The r24 room files reach Rust through them
// (`read0('mcp_diplomacy', {…})`), and a call through a wrapper is exactly as
// able to misspell a command or an argument as a bare invoke.
const WRAPPER = /function\s+([A-Za-z0-9_]+)\s*\(\s*cmd\s*,\s*args\s*\)\s*\{[^}]*?\binvoke\(\s*cmd\s*,\s*args\s*\)/g;
const wrapped = [];
for (const f of front) {
  const src = readFileSync(root + '/' + f, 'utf8');
  // invoke('name', { … }) — only the TOP-LEVEL keys of the literal, which is
  // all Tauri looks at. A flat split on commas walks into nested objects and
  // reports their keys as arguments: `{request: {mode, args}}` came out as
  // three arguments named request, mode and args.
  const names = ['invoke', ...[...src.matchAll(WRAPPER)].map((w) => w[1]).filter((n) => n !== 'invoke')];
  const re = new RegExp('\\b(' + names.join('|') + ")\\(\\s*'([a-z0-9_]+)'\\s*(?:,\\s*(\\{))?", 'g');
  let m;
  while ((m = re.exec(src))) {
    calls.push({ cmd: m[2], args: m[3] ? topLevelKeys(src, re.lastIndex - 1) : [], file: f, via: m[1] });
    if (m[1] !== 'invoke') wrapped.push(m[2]);
  }
}
check('calls through a file\'s own invoke wrappers are checked too',
  wrapped.length > 20, String(wrapped.length));
check('the window makes calls to check', calls.length > 40, String(calls.length));

// ── Every called command exists, is registered, and takes those arguments ───
const unknown = [];
const unregistered = [];
const badArgs = [];
/* Commands an EMBEDDED page asks its host frame for, never Rust: the Map
 * Viewer in the Battle Simulator (raidview.html?sim=1) reaches its parent
 * through bridge.js, and the simulator answers these itself
 * (simulator.js commsInvoke). Named, so a typo in a real command still fails. */
const FRAME_HOST = new Set(['sim_comms_room']);
for (const c of calls) {
  if (FRAME_HOST.has(c.cmd)) continue;
  const def = commands.get(c.cmd);
  if (!def) { unknown.push(c.cmd + ' (' + c.file + ')'); continue; }
  if (!registered.has(c.cmd)) unregistered.push(c.cmd);
  for (const a of c.args) {
    const snake = camelToSnake(a);
    // `app`, `window` and state are injected by Tauri, never sent by the
    // window, so they are absent from the call by design.
    if (!def.params.includes(snake) && !def.params.includes(a)) {
      badArgs.push(c.cmd + '.' + a + ' → expected one of [' + def.params.join(', ') + ']');
    }
  }
}

// The nested half: for a struct-carrying argument, the object the window
// sends must use the field names serde will actually look for.
const badNested = [];
const nestedChecked = [];
for (const f of front) {
  const src = readFileSync(root + '/' + f, 'utf8');
  const re = /invoke\(\s*'([a-z0-9_]+)'\s*,\s*\{/g;
  let m;
  while ((m = re.exec(src))) {
    const wants = structArgs.get(m[1]);
    if (!wants) continue;
    for (const [arg, ty] of wants) {
      const at = nestedObject(src, re.lastIndex - 1, camelOf(arg));
      if (at === -1) continue;                 // sent as null, or not sent here
      nestedChecked.push(m[1] + '.' + camelOf(arg));
      const expect = structs.get(ty).fields;
      for (const k of topLevelKeys(src, at)) {
        if (!expect.has(k)) {
          badNested.push(m[1] + '.' + camelOf(arg) + '.' + k +
            ' → ' + ty + ' wants [' + [...expect].join(', ') + ']');
        }
      }
    }
  }
}

check('every command the window calls exists in Rust',
  unknown.length === 0, unknown.join('; '));
check('…and objects inside an argument use the field names serde expects',
  badNested.length === 0, [...new Set(badNested)].slice(0, 6).join('; '));
console.log('  · nested-checked: ' +
  ([...new Set(nestedChecked)].sort().join(', ') || 'none'));
check('…and every one is registered in the handler list',
  unregistered.length === 0, unregistered.join('; '));
check('…and every argument matches its parameter name',
  badArgs.length === 0, badArgs.slice(0, 8).join('; '));

/* ── r24: the Command rooms' commands, end to end ─────────────────────────
 *
 * Every command Phases 1–6 registered (IMPLEMENTATION §5) is defined, is
 * registered, runs off the main thread, and has an arm in the web board's
 * dispatcher (`web_board.rs board_invoke`) and its allow-list
 * (`COMMAND_ROUTED`), so the rooms work over the web board as they do in the
 * window. The arm must read every argument a window sends to that command
 * (camelCase or snake_case): an arm that reads `guildId` while the window
 * sends `guild_id` answers as if the argument were absent.
 */
{
  console.log('\n— r24 commands: defined, registered, routed over the web');
  const R24 = [
    // 1A · 1B
    'mcp_status', 'mcp_signer_for', 'mcp_held_guilds', 'mcp_ui_prefs', 'mcp_ui_prefs_set',
    // 1C · the chart kit's reads
    'viz_day', 'viz_flow', 'viz_pulse', 'viz_wall', 'viz_timeline', 'viz_record', 'viz_health',
    // 2B · 2C
    'mcp_protect', 'mcp_protect_set', 'mcp_contest',
    // 5I
    'mcp_harvest_waves', 'mcp_alpha_stores',
    // 6A · 6B · 6C
    'mcp_diplomacy', 'mcp_raid_room', 'mcp_raid_room_beats_set',
    'mcp_harm', 'mcp_erasures', 'mcp_service_record', 'mcp_rival', 'mcp_chronicle',
    // 6E · Guild command
    'matrix_rally_post', 'mcp_guild_command', 'mcp_rally_answer', 'mcp_rally_claim', 'mcp_rally_tally',
    'mcp_guild_priority_set', 'mcp_war_plan_publish', 'mcp_war_plan_preview', 'mcp_war_plan_adopt',
    'mcp_war_plan_decline', 'mcp_guild_ladder_set',
    // 6D · Doctrine
    'mcp_doctrine', 'mcp_doctrine_versions', 'mcp_doctrine_decisions', 'mcp_doctrine_save',
    'mcp_doctrine_restore', 'mcp_doctrine_undo', 'mcp_doctrine_replay', 'mcp_doctrine_fights',
    // D5 · By us, replayed
    'mcp_doctrine_by_us', 'mcp_doctrine_pick_replay',
    // G11 · replicant work for the guild
    'mcp_replicant_work', 'mcp_replicant_work_open', 'mcp_replicant_work_close',
  ];
  // Routed and registered, but no window calls them yet: named, with why.
  const UNCALLED = {
    mcp_guild_ladder_set: 'Ranks (C1:5) shows the ladder; setting it is the owner\'s act, with no window control yet (6E)',
    mcp_doctrine_decisions: 'a fight\'s decision rows for the web board and later windows; Doctrine reads them through its replay (6D)',
  };
  const web = readFileSync(rustDir + '/mcp/web_board.rs', 'utf8');
  const body = web.slice(web.indexOf('async fn board_invoke('), web.indexOf('\n        other => ('));
  const allow = web.slice(web.indexOf('const COMMAND_ROUTED'), web.indexOf('const LEGACY_UNROUTED'));
  // The arm of one command: its line to the next top-level arm.
  const armOf = (c) => {
    const m = new RegExp('\\n {8}"(?:[a-z0-9_]+"\\s*\\|\\s*")*' + c + '"(?:\\s*\\|\\s*"[a-z0-9_]+")*\\s*=>').exec(body);
    if (!m) return null;
    const rest = body.slice(m.index + 1);
    const next = rest.slice(1).search(/\n {8}(?:"[a-z0-9_]+"|other) /);
    return next === -1 ? rest : rest.slice(0, next + 1);
  };
  const asyncCmd = new Set();
  for (const f of rustFiles(rustDir)) {
    const src = readFileSync(f, 'utf8');
    for (const m of src.matchAll(/#\[tauri::command(?:\(([^\]]*)\))?\]\s*(?:(?:#\[[^\]]*\]|\/\/[^\n]*)\s*)*pub\s+(async\s+)?fn\s+(\w+)/g)) {
      if (m[2] || /\basync\b/.test(m[1] || '')) asyncCmd.add(m[3]);
    }
  }
  const missing = [], unregistered = [], onMain = [], unrouted = [], unallowed = [], unread = [], uncalled = [];
  for (const c of R24) {
    if (!commands.has(c)) { missing.push(c); continue; }
    if (!registered.has(c)) unregistered.push(c);
    if (!asyncCmd.has(c)) onMain.push(c);
    const arm = armOf(c);
    if (!arm) unrouted.push(c);
    if (!allow.includes('"' + c + '"')) unallowed.push(c);
    const sites = calls.filter((x) => x.cmd === c);
    if (!sites.length && !UNCALLED[c]) uncalled.push(c);
    if (!arm) continue;
    for (const site of sites) {
      for (const a of site.args) {
        const snake = camelToSnake(a), camel = camelOf(snake);
        if (!arm.includes('"' + a + '"') && !arm.includes('"' + snake + '"') && !arm.includes('"' + camel + '"')) {
          unread.push(c + '.' + a + ' (' + site.file + ')');
        }
      }
    }
  }
  check('the list is the r24 set (' + R24.length + ' commands; D5 added By us, G11 replicant work)', R24.length === 49, String(R24.length));
  check('every r24 command exists in Rust', missing.length === 0, missing.join(', '));
  check('…is registered in generate_handler!', unregistered.length === 0, unregistered.join(', '));
  check('…runs off the main thread', onMain.length === 0, onMain.join(', '));
  check('…has an arm in the web board\'s dispatcher', unrouted.length === 0, unrouted.join(', '));
  check('…is on the web board\'s allow-list (COMMAND_ROUTED)', unallowed.length === 0, unallowed.join(', '));
  check('…is called by a window, or named in UNCALLED with why', uncalled.length === 0, uncalled.join(', '));
  check('…and its web arm reads every argument a window sends it', unread.length === 0, [...new Set(unread)].slice(0, 8).join('; '));
  for (const c of Object.keys(UNCALLED)) {
    check(c + ' is still uncalled (else drop it from UNCALLED)', !calls.some((x) => x.cmd === c));
  }
}

/* ── Every area in the manifest is reachable ───────────────────────────────
 *
 * The area tabs were hand-written in board.html beside `AREAS`, so adding an
 * area left it routable, paged, sub-navigated — and completely unreachable,
 * because nothing in the nav pointed at it. Two lists of the same thing.
 */
{
  console.log('\n— the nav is the manifest');
  const boardJs = readFileSync(root + "/frontend/board.js", "utf8");
  const boardHtml = readFileSync(root + "/frontend/board.html", "utf8");
  const areas = [...boardJs.matchAll(/\{ key: '([a-z]+)', label: '([A-Za-z ]+)', sections:/g)]
    .map((m) => ({ key: m[1], label: m[2] }));
  check('the manifest parses', areas.length >= 6, JSON.stringify(areas.map((a) => a.key)));
  const tabs = [...boardHtml.matchAll(/data-area="([a-z]+)"/g)].map((m) => m[1]);
  check('every area has a tab in the first paint',
    areas.every((a) => tabs.includes(a.key)),
    'manifest: ' + areas.map((a) => a.key).join(',') + ' | tabs: ' + tabs.join(','));
  check('…in the manifest’s own order',
    tabs.join(',') === areas.map((a) => a.key).join(','),
    'tabs: ' + tabs.join(',') + ' | manifest: ' + areas.map((a) => a.key).join(','));
  // …and the markup is only the first paint: the router reconciles it, so an
  // area added to the manifest alone still appears.
  check('the router reconciles the tabs against the manifest',
    /function syncAreaTabs\(\)/.test(boardJs) && /syncAreaTabs\(\);/.test(boardJs),
    'without this, the html list is a second source of truth');

  // Explore's page div has to exist or the router hides a page that is not there.
  check('every page in the manifest has a container',
    [...boardJs.matchAll(/page: '([a-z]+)'/g)].map((m) => m[1])
      .filter((p, i, a) => a.indexOf(p) === i)
      .every((p) => boardHtml.includes('id="page-' + p + '"') || p === 'gamestats'),
    'a section pointing at a missing div renders nothing at all');
}

console.log(failures ? `\n${failures} failing check(s)` : '\nall checks passed');
process.exit(failures ? 1 : 0);
