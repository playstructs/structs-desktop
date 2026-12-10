// ⌘K over the game: the palette as a frame, and the game window that hosts it.
//
//   bash scripts/make_harness.sh && node scripts/harness-tests/palette.test.mjs
//
// Two halves, tested separately because they run in different windows:
//   the FRAME  — board.html?view=palette, the real palette and nothing else
//   the HOST   — the block structs-config.js injects into the game window
import { JSDOM } from 'jsdom';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const harness = resolve(repo, 'frontend', '_harness.html');
const read = (p) => readFileSync(resolve(repo, p), 'utf8');
if (!existsSync(harness)) { console.error('missing frontend/_harness.html — run: bash scripts/make_harness.sh'); process.exit(2); }

let failures = 0;
function check(name, ok, detail) {
  console.log((ok ? '  ok ' : 'FAIL ') + name + (ok || detail == null ? '' : ' — ' + detail));
  if (!ok) failures++;
}
const load = (q) => JSDOM.fromFile(harness, { url: pathToFileURL(harness).href + q, runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, beforeParse(win) {
  // The order of: the palette stamp landing on <html>, and the first <link>.
  win.__STAMP_ORDER__ = [];
  new win.MutationObserver((recs) => { recs.forEach((r) => {
    if (r.type === 'attributes' && r.attributeName === 'data-view' && !win.__STAMP_ORDER__.includes('stamp')) win.__STAMP_ORDER__.push('stamp');
    if (r.type === 'childList') r.addedNodes.forEach((n) => { if (n.nodeName === 'LINK' && !win.__STAMP_ORDER__.includes('link')) win.__STAMP_ORDER__.push('link'); });
  }); }).observe(win.document, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-view'] });
} });
async function until(fn, ms = 6000) {
  const t0 = Date.now();
  for (;;) { const v = fn(); if (v) return v; if (Date.now() - t0 > ms) return null; await new Promise((r) => setTimeout(r, 50)); }
}
const tick = (ms) => new Promise((r) => setTimeout(r, ms));

// ══════════════════════════════════════════════════════════════════════════
// The frame: board.html?view=palette
// ══════════════════════════════════════════════════════════════════════════
{
  console.log('\n— the frame carries the palette and nothing else');
  const dom = await load('?view=palette');
  const w = dom.window, d = w.document;
  await until(() => d.getElementById('tm-palette'));

  check('the palette is built and already open — the frame IS the palette',
    d.getElementById('tm-palette') !== null && d.getElementById('tm-palette').hidden === false);
  check('…marked as a palette so the page can paint itself out of the way',
    d.documentElement.getAttribute('data-view') === 'palette');
  check('…and it is not a solo VIEW, which would route to a section it has none of',
    d.documentElement.getAttribute('data-solo') === null && w.Board.solo === null);
  check('the board itself is not drawn', w.getComputedStyle(d.getElementById('board-layout')).display === 'none');

  /* ⌘K's own overlay window loads this page unframed and is only as big as
   * the palette: the game-dimming scrim there drew a dark box around it. */
  const pal = d.getElementById('tm-palette');
  const cs = w.getComputedStyle(pal);
  check('unframed (⌘K\'s own window) the page is marked as the palette window',
    d.documentElement.hasAttribute('data-palette-window'));
  // jsdom's cascade lets the later SUI scrim rule win regardless of
  // specificity, so ask the sheets: a rule that matches here clears the fill.
  const clears = [...d.styleSheets].flatMap((sh) => { try { return [...sh.cssRules]; } catch { return []; } })
    .some((r) => { try { return r.selectorText && /^html\[data-palette-window\]/.test(r.selectorText) && pal.matches(r.selectorText)
      && r.style.getPropertyValue('background-color') === 'transparent' && r.style.getPropertyValue('background-image') === 'none'; } catch { return false; } });
  check('…and draws no scrim around the box', clears);
  check('…nor pushes the box down inside a window Rust already placed', parseFloat(cs.paddingTop || '0') === 0, cs.paddingTop);
  {
    // Framed over the game (the older ⌘K), the same head script keeps the scrim.
    const head = d.querySelector('head script').textContent;
    const fake = { top: {}, location: { search: '?view=palette' }, document: { documentElement: { attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } } } };
    new Function('window', 'location', 'document', head.split('/* Structs Command')[0])(fake, fake.location, fake.document);
    check('framed, the page stays a scrim over the game', fake.document.documentElement.attrs['data-view'] === 'palette'
      && !('data-palette-window' in fake.document.documentElement.attrs), JSON.stringify(fake.document.documentElement.attrs));
  }

  /* ⌘K's own window is hidden, not closed, and Rust runs SHOW_SCRIPT when it
   * shows it again. The script once asked for `window.Terminal`, which this
   * page never publishes, so every ⌘K after Escape (or after a run) showed an
   * empty window and the press after it toggled the palette back. */
  {
    const rs = read('src-tauri/src/mcp/command_windows.rs');
    const m = rs.match(/const SHOW_SCRIPT: &str = "((?:[^"\\]|\\.)*)";/);
    check('command_windows.rs still has the script that re-opens the palette', !!m);
    if (m) {
      w.Board.Terminal.closePalette();
      const closed = pal.hidden === true;
      w.eval(JSON.parse('"' + m[1] + '"'));
      check('the overlay\'s show script opens a palette Escape had closed', closed && pal.hidden === false,
        'closed=' + closed + ' after=' + pal.hidden);
    }
  }

  /* The whole reason this is a mode and not a `SOLO_VIEWS` entry: solo skips
   * almost nothing. A palette that dragged in the Ops snapshot, the feed, the
   * 15-second Comms poll and the grass tail would cost more than the card it
   * opens. */
  await tick(600);
  const boot = (w.__HARNESS_CALLS__ || []).map((c) => c.cmd);
  check('…opening reads only account scope and saved charts', boot.length > 0 && boot.every(cmd => ['desktop_account_context','terminal_charts'].includes(cmd)), boot.join(', '));
  check('…so nothing is listening either', (w.__HARNESS_LISTENERS__ ? Object.keys(w.__HARNESS_LISTENERS__) : []).length === 0,
    Object.keys(w.__HARNESS_LISTENERS__ || {}).join(', '));

  {
    const terminal = w.Board.Terminal;
    check('Simulator appears in the empty palette', terminal.suggestFor('').some((r) => r.line === 'SIMULATOR'));
    check('Simulator parses without requiring a player or fleet', terminal.parse('Simulator')?.kind === 'simulator');
    check('Simulator rejects unexpected arguments', terminal.parse('Simulator 2-1') === null);
    const layoutBefore = terminal.state.layout;
    terminal.execute('Simulator');
    await tick(30);
    check('Simulator opens its own window from the palette', (w.__HARNESS_CALLS__ || []).some((c) => c.cmd === 'simulator_open'));
    check('Simulator adds no workspace card', terminal.state.layout === layoutBefore);
  }

  /* Escape reaches the framed palette only as a KEYUP (WKWebView swallows
   * the keydown when the frame's input has focus), so keyup closes it too
   * and tells the host. */
  {
    const told = [];
    const orig = w.parent && w.parent !== w ? null : null;
    const cmd = d.getElementById('tm-cmd');
    const pal = d.getElementById('tm-palette');
    pal.hidden = false;
    cmd.dispatchEvent(new w.KeyboardEvent('keyup', { key: 'Escape', bubbles: true }));
    check('Escape on keyup closes the palette (the keydown never arrives in the framed WKWebView)', pal.hidden === true, String(pal.hidden));
    pal.hidden = false;
    cmd.dispatchEvent(new w.KeyboardEvent('keyup', { key: 'a', bubbles: true }));
    check('…and any other keyup leaves it open', pal.hidden === false);
  }

  /* The stamp the palette CSS keys on lands on <html> BEFORE the first
   * stylesheet is parsed, so the board's skeleton is never painted in the
   * frame. The observer watched from before <html> existed. */
  check('palette mode is stamped on <html> before the first stylesheet is parsed', w.__STAMP_ORDER__.indexOf('stamp') === 0 && w.__STAMP_ORDER__.indexOf('link') === 1, JSON.stringify(w.__STAMP_ORDER__));

  /* Registration is free — the registry is filled at script-eval with no I/O —
   * so the grammar is whole even though the page fetched nothing. */
  const T = w.Board.Terminal;
  check('game palette shares all replacement workspace destinations', w.ConsoleDestinations.length > 19 && w.ConsoleDestinations.every(item => T.parse(item.label)?.route === item.hash.slice(1)));
  check('game palette uses canonical Inspect syntax and retains specialized room commands', T.parse('Inspect planet 2-1')?.route === 'lab/lookup/object/2-1' && T.parse('ROOM 2-1')?.kind !== 'console');
  {
    const invoke = w.Board.T.core.invoke, launches = [];
    w.Board.T.core.invoke = async (cmd,args) => { launches.push({cmd,args}); };
    await T.execute('MARKET');
    check('game palette opens replacement market through native route', launches.filter(c => c.cmd === 'open_console_window').length === 1 && launches.find(c => c.cmd === 'open_console_window').args.route === 'energy/market');
    w.Board.T.core.invoke = async (cmd,args) => { if(cmd==='open_console_window')throw Error('Window unavailable');return invoke(cmd,args); };
    const commandInput=d.getElementById('tm-cmd');commandInput.value='Energy';commandInput.dispatchEvent(new w.Event('input',{bubbles:true}));
    commandInput.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Enter',bubbles:true}));await tick(20);
    check('failed workspace launch stays visible and explains the error', !pal.hidden && d.querySelector('.tm-navigation-error')?.textContent.includes('Window unavailable') && !commandInput.disabled);
    d.querySelector('.tm-navigation-error')?.remove();commandInput.value='';commandInput.dispatchEvent(new w.Event('input',{bubbles:true}));
    w.Board.T.core.invoke = invoke;
    const native = read('src-tauri/src/mcp/command_windows.rs');
    const routes = native.slice(native.indexOf('fn console_route('),native.indexOf('pub const PALETTE_LABEL'));
    check('every shared destination has a native allowlisted route', w.ConsoleDestinations.every(item=>routes.includes('"'+item.hash.slice(1)+'"')));
  }
  check('the grammar is whole: every card, its groups and its completions',
    T.types().length > 20 && T.groups().length >= 6
    && T.suggestFor('').filter((o) => o.group !== 'Comms' && o.group !== 'Charts' && o.group !== 'Training').length === T.types().length
    && T.suggestFor('').filter((o) => o.group === 'Comms').length === 7,
    T.types().length + ' types, ' + T.suggestFor('').length + ' rows');
  {
    const routes = [];
    w.Command = { openDossier() {}, go(section, tab) { routes.push([section, tab]); } };
    check('Command workspace search finds growth by AARRR stage and signing by failure', T.workspaceRows('retention').some(r => r.line === 'LAB') && T.workspaceRows('failure').some(r => r.line === 'SIGNING'));
    check('account recovery and device searches lead to System settings', ['devices','recovery','profile'].every(q=>T.workspaceRows(q).some(r=>r.line==='SYSTEM')));
    check('all workspace results are runnable exact destinations', T.workspaceRows('').length === 18 && T.workspaceRows('').every(r => r.run && ['place', 'comms'].includes(T.parse(r.line).kind)));
    check('AGENT opens actual Activity and telemetry opens Lab Growth', T.parse('AGENT').section === 'lab' && T.parse('AGENT').tab === 'activity' && T.parse('TELEMETRY').tab === 'growth');
    check('LOOKUP opens Lab data lookup', T.parse('LOOKUP').section === 'lab' && T.parse('LOOKUP').tab === 'lookup');
    check('NETWORK opens Lab diagnostics', T.parse('NETWORK').section === 'lab' && T.parse('NETWORK').tab === 'network');
    check('Armada explicitly targets Replicants', T.parse('ARMADA').section === 'armada' && T.parse('ARMADA').tab === 'replicants');
    T.execute('MARKET');
    check('workspace execution forwards the exact tab without a write', JSON.stringify(routes) === '[["power","market"]]');
    check('parameterized telemetry and object commands keep their card grammar', T.parse('TELEMETRY retention 7d').kind === 'card' && T.parse('GUILD 0-18').kind === 'card');
    delete w.Command;
    check('standalone palette does not offer Command destinations', T.workspaceRows('').length === 0);
  }
  // r24 S1: over the game there is no Command, so a room's name is not a word
  // here, and LEDGER / SITREP (Command places only) are not offered.
  check('over the game the rooms\' names are no command (NOW, INDUSTRY, MILITARY, GUILDS & GALAXY, SYSTEM)',
    ['NOW', 'INDUSTRY', 'MILITARY', 'GUILDS & GALAXY', 'SYSTEM'].every((x) => T.parse(x) === null && T.roomRows(x).length === 0)
    && T.retiredRows('LEDGER').length === 0 && T.retiredRows('SITREP').length === 0);
  /* Typing must not lose what the empty list showed: `COM` used to walk the
   * card words only and offer a chart, with COMMS nowhere. */
  const typed = (l) => T.suggestFor(l).map((r) => r.words).join(' | ');
  check('the window\'s words complete when typed, aliases on one row',
    /(^|\| )COMMS( \||$)/.test(typed('COM')) && /DIRECT/.test(typed('DI')) && !/\bDMS?\b/.test(typed('D')) /* P6-S: N6 DM → Direct (DM still typed) */ && /MSG/.test(typed('MS'))
    && /ROOM/.test(typed('RO')) && /SAY/.test(typed('SA')) && /FIND/.test(typed('FIN')) && /WHO/.test(typed('WH'))
    && /CHANNELS · CHAT|CHAT/.test(typed('CHA')) && /FLEET/.test(typed('FL')) && /BUS/.test(typed('BU')), typed('COM'));
  check('…and the workspace verbs are not offered over the game, where they are refused',
    !T.suggestFor('').some((o) => o.group === 'Workspace') && !/RESET/.test(typed('RES')) && !/SHARE/.test(typed('SHA')) && !/SETTINGS/.test(typed('SET')));
  check('…including subject-first completion, which is what the palette is FOR',
    T.functionsFor('2-29604').some((f) => f.word === 'PLANET'));

  // ── A pick becomes a window, because there is no page to land on ─────────
  const ran = [];
  w.addEventListener('message', () => {});
  const posted = [];
  w.parent = { postMessage: (m) => posted.push(m) };   // stand in for the game window
  check('picking a card asks for a card AND a window, in one call',
    T.execute('RECORD 1-194') === true
    && (w.__HARNESS_CALLS__ || []).some((c) => c.cmd === 'open_terminal_card_new'
      && c.args.kind === 'record' && c.args.params.id === '1-194'),
    JSON.stringify((w.__HARNESS_CALLS__ || []).slice(-1)));
  check('…and never adds a card here — there is no layout, and touching one would throw',
    !(w.__HARNESS_CALLS__ || []).some((c) => c.cmd === 'terminal_layout_set'));
  /* `MAP` over the game is the full viewer — the Raid View window — not a
   * one-card Terminal window around the map frame. It parsed and its row
   * appeared, and Enter did nothing: the two commands it needs were not on
   * the game window's allowlist (the exact-match check below is what says so). */
  check('MAP <id> over the game opens the Raid View window, not a card window',
    T.execute('MAP 2-29604') === true
    && (w.__HARNESS_CALLS__ || []).some((c) => c.cmd === 'mcp_raid_view_open' && c.args.planetId === '2-29604')
    && !(w.__HARNESS_CALLS__ || []).some((c) => c.cmd === 'open_terminal_card_new' && c.args.kind === 'map'),
    JSON.stringify((w.__HARNESS_CALLS__ || []).slice(-1)));
  check('…bare MAP asks the roster for your own planet', T.execute('MAP') === true
    && await until(() => (w.__HARNESS_CALLS__ || []).some((c) => c.cmd === 'mcp_roster'))
    && await until(() => (w.__HARNESS_CALLS__ || []).some((c) => c.cmd === 'mcp_raid_view_open' && c.args.planetId === '2-194')));

  /* The other verbs all MUTATE a workspace this page never loaded. A preset
   * would overwrite the layout with `state.layout` still null. */
  check('a verb that would rewrite a workspace is refused, not half done',
    T.execute('RESET') === false && T.execute('PRESET war') === false,
    String(T.execute('RESET')));

  /* PET is the one verb here that is neither a card nor a workspace edit.
   *
   * It opens a WINDOW — the desktop companion — so it touches no layout and
   * has nothing to be half done. It is therefore handled ABOVE the
   * palette-only gate on purpose, and this is the check that keeps it there:
   * move it below and the companion becomes unreachable from the ⌘K over the
   * game, which is the only surface most people will ever type it into.
   */
  {
    const before = (w.__HARNESS_CALLS__ || []).length;
    check('PET opens the companion from the palette, where every other non-card verb is refused',
      T.execute('PET') === true
      && (w.__HARNESS_CALLS__ || []).slice(before).some((c) => c.cmd === 'companion_toggle'),
      JSON.stringify((w.__HARNESS_CALLS__ || []).slice(before).map((c) => c.cmd)));
    check('…and it still adds no card and rewrites no layout',
      !(w.__HARNESS_CALLS__ || []).slice(before).some(
        (c) => c.cmd === 'terminal_layout_set' || c.cmd === 'open_terminal_card_new'));
  }

  await tick(50);
  check('…and running one tells the host to put the overlay away',
    posted.some((m) => m && m.structs === 'palette' && m.act === 'ran'), JSON.stringify(posted));
  T.closePalette();
  check('Escape and a click on the scrim say the same thing',
    posted.some((m) => m && m.structs === 'palette' && m.act === 'close'), JSON.stringify(posted));
}

// ══════════════════════════════════════════════════════════════════════════
// The host: the block structs-config.js puts in the game window
// ══════════════════════════════════════════════════════════════════════════
{
  console.log('\n— the game window hosts it');
  const src = read('frontend/structs-config.js');
  const start = src.indexOf('/* ── [structs-universe] ⌘K over the game');
  check('the host block is in structs-config.js, which is what the game window loads',
    start > 0 && /<script src="structs-config\.js">/.test(read('frontend/index.html')));
  const end = src.indexOf('} else if (!window.__STRUCTS_CONFIG__) {');
  const block = src.slice(start, end);

  const dom = new JSDOM('<!doctype html><body><div id=game>the game</div></body>', { runScripts: 'outside-only', url: 'https://tauri.localhost/' });
  const w = dom.window, d = w.document;
  // jsdom has no window.focus; the host calls it to hand the keyboard back to
  // the game, inside a try/catch. Stub it so the log is about the test.
  w.focus = () => {};
  const calls = [];
  /* Eval'd with NOTHING in scope but the window, exactly as structs-config.js
   * runs it. Handing the block a `TAURI` parameter is what let a
   * `ReferenceError: Can't find variable: TAURI` ship: there is no file-wide
   * binding in that file — every block declares its own from `window.__TAURI__`
   * — and a harness that supplies one tests a file that does not exist. */
  w.__TAURI__ = { core: { invoke: (cmd, args) => { calls.push({ cmd, args }); return Promise.resolve({ ok: 1 }); } } };
  w.eval('(function(){\n' + block + '\n})()');

  const host = () => d.getElementById('structs-palette-host');
  check('nothing is built until it is asked for', host() === null);
  // Comments stripped: the block's own prose explains why it declares one.
  const code = block.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  check('the block declares its own bridge — this file has no file-wide TAURI',
    /var TAURI = window\.__TAURI__;/.test(code)
    && code.indexOf('TAURI') === code.indexOf('var TAURI = window.__TAURI__;') + 'var '.length,
    JSON.stringify(code.slice(Math.max(0, code.indexOf('TAURI') - 40), code.indexOf('TAURI') + 40)));

  const key = (init) => w.dispatchEvent(new w.KeyboardEvent('keydown', Object.assign({ bubbles: true, cancelable: true }, init)));
  key({ key: 'k', metaKey: true });
  check('⌘K builds the overlay and shows it', host() !== null && host().style.display === 'block');
  /* …but keeps it invisible until the frame says it is ready: a page still
   * loading is never on screen, whatever it happens to be painting. */
  check('…invisible until the frame is ready', host().style.visibility === 'hidden');
  check('the frame is warmed after load, at idle — never on the game\'s own load path',
    /addEventListener\('load', scheduleWarm/.test(code) && /requestIdleCallback/.test(code) && /setTimeout\(warm, WARM_AFTER_MS\)/.test(code) && /if \(host\) return;/.test(code));
  const frame = host().querySelector('iframe');
  check('…which frames the real palette, not a copy of it',
    frame !== null && /board\.html\?view=palette/.test(frame.getAttribute('src')), frame && frame.getAttribute('src'));
  /* It hangs off <body>. The webapp's own grass listeners `goto()` the menu on
   * the slightest provocation and wipe anything injected into the menu page. */
  check('…on the body, out of reach of the webapp\'s own navigation',
    host().parentNode === d.body);

  key({ key: 'k', metaKey: true });
  check('⌘K again puts it away', host().style.display === 'none');
  key({ key: 'k', ctrlKey: true });
  check('Ctrl-K is the same key on the other platform', host().style.display === 'block');
  key({ key: 'k', metaKey: true, altKey: true });
  check('…and a modifier we do not claim is left to the game', host().style.display === 'block');
  key({ key: 'j', metaKey: true });
  check('…as is every other key', host().style.display === 'block');

  // ── The frame may ask for exactly one thing ─────────────────────────────
  /* An iframe shares its host window's LABEL, so anything the game window may
   * invoke, this frame could ask it to. It is answered for the command that
   * turns a pick into a window, and nothing else. */
  const replies = [];
  const fakeFrame = { postMessage: (m) => replies.push(m), focus: () => {}, blur: () => {} };
  Object.defineProperty(frame, 'contentWindow', { value: fakeFrame, configurable: true });
  const ask = (id, cmd) => w.dispatchEvent(new w.MessageEvent('message', {
    data: { structs: 'bridge', kind: 'invoke', id, cmd, args: {} }, origin: w.location.origin, source: fakeFrame,
  }));
  const tell = (act) => w.dispatchEvent(new w.MessageEvent('message', { data: { structs: 'palette', act }, origin: w.location.origin, source: fakeFrame }));
  tell('ready');
  check('the frame saying ready makes the host visible and re-sends open', host().style.visibility === 'visible' && replies.some((m) => m.structs === 'palette' && m.act === 'open'));
  ask(1, 'open_terminal_card_new');
  ask(2, 'mcp_transfer_execute');
  ask(3, 'mcp_action');
  ask(4, 'terminal_layout_set');
  await tick(30);
  const byId = (n) => replies.filter((m) => m.structs === 'bridge' && m.id === n)[0];
  check('the pick reaches the app', byId(1) && byId(1).ok === true && calls.some((c) => c.cmd === 'open_terminal_card_new'));
  check('…and nothing else does, with a reason rather than silence',
    [2, 3, 4].every((n) => byId(n) && byId(n).ok === false && /not available to the palette/.test(byId(n).error))
    && !calls.some((c) => /transfer|mcp_action|layout_set/.test(c.cmd)),
    JSON.stringify([2, 3, 4].map((n) => byId(n) && byId(n).error)));

  /* Everything the palette PAGE actually invokes, over the game. `PLANET jpeg`
   * was fixed in the Terminal window and still did nothing over the map,
   * because the search it needs was not on this list — and the palette
   * swallows a refusal, so nothing said why. The list below is what the
   * palette's own code calls (search, prose search, SAY, the rows' acts, the
   * server names); it must match the allowlist exactly, so a command added to
   * one side without the other fails here rather than in the window. */
  const PALETTE_CALLS = ['open_console_window', 'open_terminal_card_new', 'log_ui_events', 'mcp_player_search', 'matrix_open', 'terminal_charts', 'desktop_account_context',
    // `MAP <id>` is the Raid View window; bare `MAP` reads the roster for your own planet.
    'mcp_raid_view_open', 'mcp_roster', 'simulator_open',
    // An ordinal subject (`Starfighter 3 on 2-8812`) reads the structs at that place.
    'mcp_raid_state'];
  const cfgSrc = readFileSync(resolve(repo, 'frontend/structs-config.js'), 'utf8');
  const listed = (cfgSrc.match(/var FRAME_CMDS = \{([\s\S]*?)\};/) || ['', ''])[1].match(/\b[a-z_]+(?=: 1)/g) || [];
  check('the palette frame may invoke exactly what the palette page calls',
    listed.slice().sort().join(',') === PALETTE_CALLS.slice().sort().join(','), listed.sort().join(','));
  PALETTE_CALLS.forEach((cmd, i) => ask(100 + i, cmd));
  await tick(30);
  check('…and each of them is answered, not refused — `PLANET jpeg` included',
    PALETTE_CALLS.every((cmd, i) => byId(100 + i) && byId(100 + i).ok === true)
    && calls.some((c) => c.cmd === 'mcp_player_search'),
    JSON.stringify(PALETTE_CALLS.map((cmd, i) => cmd + ':' + (byId(100 + i) ? byId(100 + i).ok : '?'))));

  /* A message whose source is not our frame is not our frame's. */
  const stranger = { postMessage: () => {} };
  const before = calls.length;
  w.dispatchEvent(new w.MessageEvent('message', {
    data: { structs: 'bridge', kind: 'invoke', id: 9, cmd: 'open_terminal_card_new', args: {} },
    origin: w.location.origin, source: stranger,
  }));
  await tick(20);
  check('a window that is not the palette is not answered', calls.length === before);

  // ── The frame closing itself closes the overlay ──────────────────────────
  const say = (act) => w.dispatchEvent(new w.MessageEvent('message', {
    data: { structs: 'palette', act }, origin: w.location.origin, source: fakeFrame,
  }));
  say('ran');
  check('a card opened means the overlay is done', host().style.display === 'none');
  key({ key: 'k', metaKey: true });
  say('close');
  check('…and so does Escape or a click on the scrim, which the frame reports',
    host().style.display === 'none');
}

console.log(failures ? `\n${failures} failed` : '\nall ok');
process.exit(failures ? 1 : 0);
