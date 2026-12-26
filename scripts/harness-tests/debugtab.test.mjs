// The SYSTEM tab the desktop app injects into the game's menu
// (frontend/structs-config.js, the `System Tab` block; design:
// .claude/canvas-desktop-sui/b_stats.py Game-Desktop-Tab). It took the place of
// the DEBUG tab, and keeps the fixes that tab earned from live play: the page
// is put back (not rebuilt) when the webapp wipes it, a throttled rebuild is
// deferred (never dropped), and a redraw replaces its timer instead of racing it.
//
//   node scripts/harness-tests/debugtab.test.mjs        (from the repo root)
//
// The block is lifted out of the file by its markers and run in a bare page
// that has the webapp's menu markup and a stub __TAURI__.
import { readFileSync } from 'fs';
import { JSDOM } from 'jsdom';

let failures = 0;
const check = (label, ok, detail) => {
  if (ok) { console.log('  ok ' + label); return; }
  failures++;
  console.log('FAIL ' + label + (detail ? ' — ' + detail : ''));
};
const tick = (ms = 40) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 4000) {
  const t0 = Date.now();
  for (;;) { let v = null; try { v = fn(); } catch (e) { v = null; } if (v) return v; if (Date.now() - t0 > ms) return null; await tick(20); }
}
const words = (n) => String((n && n.textContent) || '').replace(/\s+/g, ' ').trim();

const src = readFileSync(process.cwd() + '/frontend/structs-config.js', 'utf8');
const a = src.indexOf('// ── System Tab ──');
const b = src.indexOf('// ── end System Tab ──');
check('the System tab block exists between its markers', a > 0 && b > a);
const block = src.slice(a, b);
const code = block.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').map((l) => l.replace(/\/\/.*$/, '')).join('\n');

// ── What it is built from ───────────────────────────────────────────────────
// The old panel was assembled as innerHTML strings, so escaping was its whole
// safety story. This one has no markup to escape: DOM builders and textContent.
{
  console.log('\n— built without markup');
  check('no innerHTML, outerHTML, insertAdjacentHTML or document.write', !/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(code),
    (/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.exec(code) || [''])[0]);
  check('no colour or font of its own: tokens and SUI classes only',
    !/#[0-9a-fA-F]{3,8}\b/.test(code.replace(/'#[a-z-]+'|#menu[a-z-]*|#nav[a-z-]*/g, '')) && !/rgba?\(/.test(code)
    && (code.match(/font-family|font-size/g) || []).length === 2);
  // …but for the one door the owner keeps as a joke (sui.test.mjs names it).
  check('the π door is kept, and opens the Console', /el\('span', '', 'π'\)/.test(code) && /Georgia/.test(code) && /open_console_window', \{ route: 'command' \}/.test(code));
  check('the DEBUG tab and everything it launched are gone from the file',
    !/nav-item-Debug|renderDebugPage|debug-engine|debug-energy|debug-policies|debug-teamops|debug-comms|debug-gamestats|debug-terminal/.test(src)
    && !/list_hash_tasks|list_policies|open_game_stats_window|save_identity_backup/.test(code),
    (/nav-item-Debug|renderDebugPage|debug-[a-z]+/.exec(src) || [''])[0]);
  check('no account key leaves through this tab', !/mnemonic/.test(code));
  // Exactly one escaper in the file, for the panels elsewhere in it that
  // still build strings (the agent UI directives).
  const escDefs = (src.match(/function\s*\(s\)\s*\{\s*\n?\s*return String\(s == null/g) || []).length;
  check('the file still has one escaper, defined once', escDefs === 1, String(escDefs));
  check('…and it covers quotes, not just angle brackets', /\[&<>"'\]/.test(src.slice(0, 2000)));
}

// ── 1. The sticky re-assert must DEFER, never drop ──────────────────────────
// The webapp navigates the menu on its own schedule and each navigation wipes
// the page we drew. A full rebuild is throttled so a burst of grass events
// does not mean a rebuild per event — but a throttle that `return`s has nothing
// left to call it again once the burst goes quiet, and the user is stranded on
// whatever panel the webapp chose.
{
  console.log('\n— sticky page');
  const fn = block.slice(block.indexOf('function reassertSystemPage()'));
  const body = fn.slice(0, fn.indexOf('\n    }\n'));
  const throttle = body.slice(body.indexOf('REASSERT_MIN_GAP_MS'));
  check('a throttled rebuild schedules a catch-up instead of dropping it', /setTimeout\(/.test(throttle),
    'the throttle returns with nothing left to put the page back');
  check('…and the catch-up calls the re-assert again', /reassertSystemPage\(\)/.test(throttle));
  check('leaving cancels a pending catch-up', (block.match(/clearTimeout\(reassertTimer\)/g) || []).length >= 2,
    'a scheduled redraw survives the user navigating away');
  check('a wipe re-attaches the kept node without waiting out the throttle',
    /if \(systemRoot\) \{[\s\S]{0,400}?content\.appendChild\(systemRoot\)/.test(block)
    && block.indexOf('content.appendChild(systemRoot)') < block.indexOf('if (since < REASSERT_MIN_GAP_MS)'));
  check('the observer coalesces to one pass and ignores its own writes',
    /requestAnimationFrame/.test(block) && /passQueued/.test(block) && /systemRoot\.contains\(t\)/.test(block) && /takeRecords\(\)/.test(block));
  // A hidden or covered window gets no frames: a pass queued on a frame alone,
  // behind a flag only the frame clears, never runs (v0.3.12: no SYSTEM tab).
  const sched = block.slice(block.indexOf('function schedulePass()'));
  const schedBody = sched.slice(0, sched.indexOf('\n    }\n'));
  check('a queued pass rides a frame AND a timer, never a frame alone', /requestAnimationFrame\(/.test(schedBody) && /setTimeout\(/.test(schedBody), schedBody);
  check('…a queue that was lost is taken as stale, not waited on for ever', /passQueuedAt < PASS_STALE_MS/.test(schedBody));
  const run = block.slice(block.indexOf('function runPass('));
  const runBody = run.slice(0, run.indexOf('\n    }\n'));
  check('…the queued flag is cleared before the work, and each step is isolated',
    runBody.indexOf('cancelQueued()') > 0 && runBody.indexOf('cancelQueued()') < runBody.indexOf('step(ensureSystemTab)')
      && /step\(ensureMessagesDoor\)/.test(runBody) && /step\(reassertSystemPage\)/.test(runBody) && /try \{ fn\(\); \} catch/.test(block));
  check('no flag in the block is set outside a try/finally or a function that clears it first',
    !/observerQueued/.test(block) && (block.match(/reasserting = true;\s*\n\s*try \{/g) || []).length === (block.match(/reasserting = true/g) || []).length);
}

// ── 2. A redraw must REPLACE its timers, not race them ──────────────────────
{
  console.log('\n— live-refresh timers');
  const render = block.slice(block.indexOf('function renderSystemPage()'));
  const body = render.slice(0, render.indexOf('\n    }\n'));
  const leaked = [...body.matchAll(/var\s+(\w+)\s*=\s*setInterval\(/g)].map((m) => m[1]);
  check('no timer is declared fresh inside the redraw', leaked.length === 0, leaked.join(', '));
  const starts = [...body.matchAll(/(\w+)\s*=\s*setInterval\(/g)].map((m) => m[1]);
  check('every live-refresh timer is owned outside the redraw',
    starts.length > 0 && starts.every((id) => new RegExp('var\\s+' + id + '\\s*=\\s*null').test(block)), starts.join(', '));
  check('…and each redraw clears the timer it is replacing',
    starts.every((id) => new RegExp('if \\(' + id + '\\) clearInterval\\(' + id + '\\)').test(body)), starts.join(', '));
  check('the ticks only set text, skipping writes that change nothing', /node\.textContent !== text/.test(block));
}

// ── 3. The injection guard must track the webapp's nav, not a count ────────
// The tab is injected into a container the webapp owns and rebuilds. The guard
// that waits for the game menu once counted items ("3" meant Fleet + Guild +
// Account). Webapp 247ac06d moved ACCOUNT to a second container and added
// JOURNAL in the same release: the count stayed 3 and the tab survived by luck.
// So pin the ids to the game's OWN source.
{
  console.log('\n— injection guard');
  const guard = block.slice(block.indexOf('function ensureSystemTab()'));
  const body = guard.slice(0, guard.indexOf('navItems.appendChild(systemTab)'));
  check('the guard does not gate on how many nav items there are',
    !/\.length\s*[<>]=?\s*\d/.test(body), 'a count returns to breaking on any nav reshuffle');
  const menuPage = readFileSync(process.cwd() + '/structs-webapp/src/js/framework/MenuPage.js', 'utf8');
  const ids = [...body.matchAll(/#(nav-item-[A-Za-z]+)/g)].map((m) => m[1]);
  check('the guard anchors on at least one nav id', ids.length > 0, ids.join(', '));
  for (const id of ids) {
    check(`the game still defines ${id}`, menuPage.includes(`'${id}'`), 'MenuPage.js no longer has it — the tab will never inject');
  }
  for (const id of ['menu-page-nav-items', 'menu-page-nav-right-items', 'menu-page-body-content', 'menu-page-layout', 'menu-page-nav-close']) {
    check(`the game page still has #${id}`, readFileSync(process.cwd() + '/frontend/index.html', 'utf8').includes('id="' + id + '"') || menuPage.includes(id));
  }
  check('our tab\'s id is not one the game uses', !menuPage.includes('nav-item-desktop-system'));
}

// ── 4. The tab, running ─────────────────────────────────────────────────────
const STATUS = (over) => Object.assign({ verdict: 'ok', word: 'OK', words: '', parts: [
  { key: 'relay1', name: 'Relay 1', state: 'ok', word: 'OK', words: ['1 block behind'] },
  { key: 'relay2', name: 'Relay 2', state: 'ok', word: 'OK', words: ['12 reads this minute'] },
  { key: 'sensor', name: 'Sensor feed', state: 'ok', word: 'OK', words: ['last frame 2s ago'] },
  { key: 'comms', name: 'Comms', state: 'ok', word: 'OK', words: ['connecting'] },
  { key: 'agent', name: 'Agent', state: 'ok', word: 'OK', words: ['last call'], at_ms: 1765450000000 },
] }, over || {});
const HOSTILE = '<img src=x onerror="window.__PWN__=1">Kes';
const ADDRESS = 'structs1q8w3e7r5t9y2u4i6o0pasdfghjklzxcvbnmf2a';
async function boot(opts = {}) {
  const dom = new JSDOM('<!doctype html><html><head></head><body>'
    + '<div id="menu-page-layout"><div id="menu-page-nav-items"></div>' + (opts.noRight ? '' : '<div id="menu-page-nav-right-items"><a id="nav-item-account" class="sui-screen-nav-item">ACCOUNT</a></div>')
    + '<a id="menu-page-nav-close"></a><div id="menu-page-body-content"><p id="webapp-page">fleet page</p></div></div></body></html>',
  { url: 'http://tauri.localhost/index.html', runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window, d = w.document;
  const calls = [], copied = [], listeners = {}, state = { fail: {}, status: STATUS(opts.status), keys: [], live: new Set(), made: 0, hold: null };
  w.__TAURI__ = { event: {}, app: { getVersion: () => Promise.resolve('0.1.524') }, core: { invoke: (cmd, args) => {
    calls.push({ cmd, args });
    if (state.fail[cmd] && (typeof state.fail[cmd] !== 'function' || state.fail[cmd](args))) return Promise.reject(typeof state.fail[cmd] === 'function' ? 'Unknown Console destination' : state.fail[cmd]);
    if (cmd === 'mcp_status') return Promise.resolve(JSON.parse(JSON.stringify(state.status)));
    if (cmd === 'get_mcp_config') return Promise.resolve(opts.mcp || { enabled: true, port: 8420, bearer_token: 'tok-abcdef-1234' });
    if (cmd === 'export_log_bundle') return new Promise((res) => { state.hold = () => res({ mb: 12 }); });
    return Promise.resolve({ ok: true });
  } } };
  w.StructsEvents = { listen: (n, cb) => { (listeners[n] = listeners[n] || []).push(cb); return Promise.resolve(() => {}); } };
  Object.defineProperty(w.navigator, 'clipboard', { configurable: true, value: { writeText: (t) => { copied.push(t); return Promise.resolve(); } } });
  w.gameState = opts.game === null ? undefined : { currentBlockHeight: 2612440, signingAccount: { address: ADDRESS, mnemonic: 'never read' }, mnemonic: 'never read',
    keyPlayers: { player: { id: '1-194', player: { username: HOSTILE, guild_id: '0-1' }, planet: { id: '2-223', name: 'Dockside' } }, guild: { name: 'Orbital Hydro' } } };
  w.fetch = () => { calls.push({ cmd: 'fetch' }); return Promise.reject(Error('no network from this tab')); };
  const si = w.setInterval.bind(w), ci = w.clearInterval.bind(w);
  w.setInterval = (fn, ms) => { const id = si(fn, 1e9); state.live.add(id); state.made++; state.lastTick = fn; return id; };
  w.clearInterval = (id) => { state.live.delete(id); ci(id); };
  w.addEventListener('keydown', (e) => { if (e.metaKey && e.key === 'k') state.keys.push('⌘K'); });
  w.console.info = () => {};
  w.console.debug = () => {};
  // A window in the background: 'never' = no frame ever fires; 'held' = frames
  // are kept (cancel ignored, the harshest case) and fired by state.frames().
  const held = [];
  if (opts.raf === 'never') { w.requestAnimationFrame = () => 1; w.cancelAnimationFrame = () => {}; }
  if (opts.raf === 'held') { w.requestAnimationFrame = (fn) => held.push(fn); w.cancelAnimationFrame = () => {}; }
  state.frames = () => { const n = held.length; held.splice(0).forEach((fn) => fn(0)); return n; };
  // Timers can be swallowed too (state.swallow), to lose a queued pass outright.
  const st = w.setTimeout.bind(w);
  w.setTimeout = (fn, ms) => (state.swallow ? 0 : st(fn, ms));
  if (opts.noObserver) w.MutationObserver = class { observe() {} disconnect() {} takeRecords() { return []; } };
  w.eval('(function(){\n' + block + '\n})();');
  await tick(30);   // jsdom fires DOMContentLoaded and load after construction: let the load passes go by first
  const nav = (ids) => { const n = d.getElementById('menu-page-nav-items'); n.textContent = ''; ids.forEach((id) => { const x = d.createElement('a'); x.id = 'nav-item-' + id; x.className = 'sui-screen-nav-item'; x.textContent = id.toUpperCase(); n.appendChild(x); }); };
  const tab = () => d.getElementById('nav-item-desktop-system');
  const root = () => d.getElementById('structs-system-root');
  const act = (id) => root().querySelector('[data-system-act="' + id + '"]');
  const rows = () => [...root().querySelectorAll('div')].filter((r) => r.children.length >= 2 && [...r.children].every((c) => c.tagName !== 'DIV'))
    .map((r) => [...r.children].filter((c) => !c.hidden).map(words).filter(Boolean).join(' '));
  return { w, d, calls, copied, listeners, state, nav, tab, root, act, rows, asked: (c) => calls.filter((x) => x.cmd === c) };
}
{
  console.log('\n— the tab in the game\'s menu');
  let t = await boot();
  t.nav(['signup']);
  await tick(80);
  check('a signup or tutorial nav gets no tab', !t.tab());
  t.nav(['fleet', 'guild', 'journal']);
  await until(() => t.tab());
  {
    const door = () => t.d.getElementById('structs-nav-messages'), right = t.d.getElementById('menu-page-nav-right-items');
    await until(() => door());
    check('the Messages icon stands beside the Settings cog, before it, as a nav item of the game\'s own', door().parentElement === right && door().nextElementSibling === right.querySelector('#nav-item-account')
      && door().classList.contains('sui-screen-nav-item') && !!door().querySelector('i.icon-phone') && door().getAttribute('aria-label') === 'Messages' && right.querySelectorAll('#structs-nav-messages').length === 1);
    check('…its icon is the cog\'s size (16px), so it cannot stretch the menu bar', door().querySelector('i').classList.contains('sui-icon-sm') && !door().querySelector('.sui-icon-md, .sui-icon-lg'), door().innerHTML);
    door().click(); await tick(20);
    check('pressing it opens the Messages window on its own, and nothing else', t.asked('open_chat_window').length === 1 && t.asked('open_console_window').length === 0);
    right.querySelector('#nav-item-account').id = 'nav-item-Account'; door().remove(); t.nav(['fleet', 'guild', 'journal']);
    await until(() => door());
    check('it finds the cog under the webapp\'s own id (nav-item-Account) and comes back after the menu is rebuilt', door().nextElementSibling === right.querySelector('#nav-item-Account'));
    right.querySelector('#nav-item-Account').id = 'nav-item-account';
    t.calls.length = 0;   // the icon's own calls (the unread count, the window) are not the tab's
  }
  check('the game menu gets a SYSTEM tab, last in the webapp\'s own nav', !!t.tab() && words(t.tab()) === 'SYSTEM' && t.tab().className === 'sui-screen-nav-item'
    && t.tab() === t.d.getElementById('menu-page-nav-items').lastElementChild && !/DEBUG/.test(words(t.d.body)));
  t.nav(['fleet', 'guild', 'journal']);          // the webapp rebuilds its nav wholesale
  await until(() => t.tab());
  check('…and it is put back when the webapp rebuilds the nav, once', t.d.querySelectorAll('#nav-item-desktop-system').length === 1);
  check('nothing is read until the tab is opened', t.calls.length === 0, t.calls.map((c) => c.cmd).join());

  t.d.getElementById('nav-item-fleet').classList.add('sui-mod-active');
  t.d.getElementById('nav-item-account').classList.add('sui-mod-active');
  t.tab().click();
  await until(() => t.root() && /1 connecting/.test(words(t.root())) && /0\.1\.524/.test(words(t.root())) && /On/.test(words(t.root())));
  const page = words(t.root());
  check('opening it marks it active and clears both nav groups', t.tab().classList.contains('sui-mod-active') && !t.d.querySelector('#nav-item-fleet.sui-mod-active, #nav-item-account.sui-mod-active'));
  check('it replaces the webapp\'s page in the menu body', t.root().parentNode === t.d.getElementById('menu-page-body-content') && !t.d.getElementById('webapp-page'));
  /* #92: the verdict is ok but Messages is still connecting: the head badge names it, never ALL RUNNING over it. */
  check('#92 status line: a connection not live yet is named on the head badge (warning), with the app version', t.rows()[0] === '1 connecting Structs Desktop 0.1.524' && t.root().querySelector('.sui-badge').classList.contains('sui-mod-warning') && !t.root().querySelector('.sui-badge.sui-mod-solid'), t.rows()[0]);
  check('sections, in the design\'s order: YOU · CONNECTIONS · AGENT ACCESS', [...t.root().querySelectorAll('.sui-section-tag')].map(words).join(' · ') === 'You · Connections · Agent access');
  check('YOU: player, address, guild, planet, block', ['Player ' + HOSTILE + ' 1-194', 'Address structs1q8…f2a Copy', 'Guild Orbital Hydro 0-1', 'Planet Dockside 2-223', 'Block 2,612,440'].every((r) => t.rows().includes(r)), t.rows().join(' | '));
  check('…a player\'s own name is text, never markup', !t.w.__PWN__ && !t.root().querySelector('img'));
  check('CONNECTIONS: guild service, chain node, game stream, messages, each a state badge',
    ['Guild service Connected', 'Chain node Connected', 'Game stream Live', 'Messages connecting'].every((r) => t.rows().includes(r))
      && t.root().querySelectorAll('[data-system-conn].sui-badge').length === 4 && t.root().querySelector('[data-system-conn="comms"]').classList.contains('sui-mod-warning'), t.rows().join(' | '));
  check('AGENT ACCESS: its state, COPY SETUP and COPY FIRST PROMPT', t.rows().some((r) => /^State On · last call \d/.test(r)) && t.rows().includes('Copy setup Copy first prompt'), t.rows().join(' | '));
  check('the ways out: SAVE A LOG BUNDLE · BACK UP IDENTITY, then ALL SETTINGS · OPEN THE MENU',
    t.rows().includes('Save a log bundle Back up identity') && t.rows().includes('All settings Open the menu')
      && t.act('settings').className === 'sui-screen-btn sui-mod-secondary' && t.act('menu').className === 'sui-screen-btn sui-mod-primary');
  check('gone from the tab: Game Stats, Decks, Comms and Command doors, Hash Engine, Energy, Policies, the account key',
    !/Game Stats|Decks|Comms|Command|Hash Engine|Energy|Polic|Download|account key|Infrastructure|Token/i.test(page.replace(HOSTILE, '')) && !t.root().querySelector('#debug-teamops'), page);
  check('it reads the verdict, the agent setting and nothing else', [...new Set(t.calls.map((c) => c.cmd))].sort().join() === 'get_mcp_config,mcp_status', [...new Set(t.calls.map((c) => c.cmd))].join());

  console.log('\n— its actions');
  t.act('copy-address').click();
  await tick();
  check('COPY copies the whole address and says so on the control', t.copied[0] === ADDRESS && words(t.act('copy-address')) === 'Copied');
  t.act('copy-setup').click();
  t.act('copy-prompt').click();
  await tick();
  const setup = JSON.parse(t.copied[1]);
  check('COPY SETUP copies the MCP client config (url, bearer token)', setup.mcpServers['structs-game'].url === 'http://127.0.0.1:8420/mcp' && setup.mcpServers['structs-game'].headers.Authorization === 'Bearer tok-abcdef-1234');
  check('COPY FIRST PROMPT copies the connection details and the first instructions', /Connect to my Structs game via MCP/.test(t.copied[2]) && /Bearer tok-abcdef-1234/.test(t.copied[2]) && /getting_started/.test(t.copied[2]));
  check('…naming no vendor or tool', !/claude|anthropic|openai|chatgpt|cursor|copilot|gemini/i.test(t.copied[2]) && !/claude|anthropic|openai|chatgpt|copilot|gemini/i.test(block));
  t.act('logs').click();
  t.act('logs').click();
  await tick();
  check('SAVE A LOG BUNDLE says it is packaging and ignores a second press', t.asked('export_log_bundle').length === 1 && words(t.act('logs')) === 'Packaging…');
  t.state.hold();
  await tick();
  check('…then where it went and how big', words(t.act('logs')) === 'Saved to Downloads · 12 MB');
  t.act('identity').click();
  await tick();
  check('BACK UP IDENTITY opens the Console at settings/accounts', t.asked('open_console_window').map((c) => c.args.route).join() === 'settings/accounts');
  t.state.fail.open_console_window = (args) => args.route === 'settings/accounts';
  t.act('identity').click();
  await tick();
  check('…or Settings, while this build\'s Console has no such screen', t.asked('open_console_window').map((c) => c.args.route).slice(-2).join() === 'settings/accounts,settings' && words(t.act('identity')) === 'Back up identity');
  check('…and never writes the key out itself', !t.asked('save_identity_backup').length);
  t.state.fail = {};
  t.act('settings').click();
  await tick();
  check('ALL SETTINGS opens the Console at settings', t.asked('open_console_window').slice(-1)[0].args.route === 'settings');
  t.state.fail.open_console_window = 'window refused';
  t.act('settings').click();
  await tick();
  check('a door that does not open says why on itself', words(t.act('settings')) === 'Could not open: window refused');
  t.state.fail = {};
  t.act('menu').click();
  check('OPEN THE MENU sends the ⌘K keystroke the palette answers', t.state.keys.length === 1);
  check('no network request leaves this tab', !t.asked('fetch').length);
  t.d.getElementById('system-console-door').click();
  await tick();
  check('the π door opens the Console (Command)', t.asked('open_console_window').slice(-1)[0].args.route === 'command' && words(t.d.getElementById('system-console-door')) === 'π');

  console.log('\n— sticky, without rebuilding');
  const kept = t.root();
  const madeBefore = t.state.made;
  const content = t.d.getElementById('menu-page-body-content');
  let canScroll = false;
  try { kept.scrollTop = 120; canScroll = kept.scrollTop === 120; kept.dispatchEvent(new t.w.Event('scroll')); } catch (e) { canScroll = false; }
  for (let i = 0; i < 3; i++) {
    content.textContent = '';                     // a webapp navigation wipes the body…
    content.appendChild(t.d.createElement('p')).textContent = 'guild page';
    t.nav(['fleet', 'guild', 'journal']);         // …and rebuilds the nav
    await until(() => t.root() && t.root().parentNode === content && t.tab() && t.tab().classList.contains('sui-mod-active'));
  }
  check('a wipe puts the SAME node back (no rebuild, no flicker)', t.root() === kept && content.children.length === 1 && words(t.act('settings')) !== '');
  check('…with the tab marked active again', t.tab().classList.contains('sui-mod-active'));
  check('…its handlers still bound', (() => { const n = t.asked('open_console_window').length; t.act('identity').click(); return t.asked('open_console_window').length === n + 1; })());
  if (canScroll) check('…and the reader back where they were', kept.scrollTop === 120, String(kept.scrollTop));
  else check('…and the reader back where they were (the offset is kept and restored)', /keep\.scrollTop = at/.test(block) && /systemScrollTop = root\.scrollTop/.test(block));
  check('re-attaching starts no new timer and no new read', t.state.made === madeBefore && t.state.live.size === 1 && t.asked('get_mcp_config').length === 1, t.state.made + ' made, ' + t.state.live.size + ' live');

  console.log('\n— live');
  t.w.gameState.currentBlockHeight = 2612441;
  let statusReads = t.asked('mcp_status').length;
  t.state.lastTick(); t.state.lastTick();
  check('a tick moves the block without asking the app', t.rows().includes('Block 2,612,441') && t.asked('mcp_status').length === statusReads);
  t.state.lastTick();
  check('…and every third reads the verdict', t.asked('mcp_status').length === statusReads + 1);
  Object.defineProperty(t.d, 'hidden', { configurable: true, get: () => true });
  statusReads = t.asked('mcp_status').length;
  for (let i = 0; i < 6; i++) t.state.lastTick();
  check('hidden, the ticks ask nothing', t.asked('mcp_status').length === statusReads);
  Object.defineProperty(t.d, 'hidden', { configurable: true, get: () => false });
  check('the verdict\'s own event is listened for once, for the life of the window', (t.listeners['status-changed'] || []).length === 1);
  t.listeners['status-changed'][0]({ payload: STATUS({ verdict: 'degraded', word: 'Degraded', words: 'relay 2',
    parts: [{ key: 'relay2', state: 'degraded', word: 'Degraded', words: ['login failing', 'reads on relay 1'] }, { key: 'relay1', state: 'stopped', word: 'Stopped', words: ['stalled', '40 blocks behind'] }] }) });
  check('what is not running leads the page, in its colour', t.rows()[0] === 'Degraded · relay 2 Structs Desktop 0.1.524' && t.root().querySelector('.sui-badge').classList.contains('sui-mod-warning'), t.rows()[0]);
  check('…and on its connection: the app\'s own words, amber or red', t.rows().includes('Guild service login failing · reads on relay 1') && t.rows().includes('Chain node stalled · 40 blocks behind')
    && t.root().querySelector('[data-system-conn="relay2"]').classList.contains('sui-mod-warning') && t.root().querySelector('[data-system-conn="relay1"]').classList.contains('sui-mod-destructive')
    && t.rows().includes('Game stream Unavailable') && t.rows().includes('Messages Signed out'), t.rows().join(' | '));
  /* #92: every connection live → ALL RUNNING, solid (and only then). */
  t.listeners['status-changed'][0]({ payload: STATUS({ parts: STATUS().parts.map(p => (p.key === 'comms' ? Object.assign({}, p, { words: ['3 rooms'] }) : p)) }) });
  check('#92 every connection live: ALL RUNNING, solid', t.rows()[0] === 'All running Structs Desktop 0.1.524' && !!t.root().querySelector('.sui-badge.sui-mod-solid'), t.rows()[0]);

  console.log('\n— leaving');
  t.d.getElementById('nav-item-guild').click();   // the human leaves
  content.textContent = '';
  content.appendChild(t.d.createElement('p')).textContent = 'guild page';
  await tick(120);
  check('a click on another nav item is leaving: the page is not put back', !t.root() && words(content) === 'guild page');
  t.state.lastTick();
  check('…and the live timer stops itself', t.state.live.size === 0, String(t.state.live.size));
  t.tab().click();
  await until(() => t.root());
  check('coming back builds a fresh page with one timer', t.root() !== kept && t.state.live.size === 1);
  t.tab().click();
  await until(() => t.root());
  check('…and opening it again replaces that timer rather than adding one', t.state.live.size === 1, String(t.state.live.size));
  t.d.getElementById('menu-page-layout').classList.add('hidden');   // the menu closes
  content.textContent = '';
  await tick(120);
  t.d.getElementById('menu-page-layout').classList.remove('hidden');
  content.appendChild(t.d.createElement('p')).textContent = 'fleet page';
  await tick(120);
  check('closing the menu is leaving too: the next open is the page the player asked for', !t.root() && words(content) === 'fleet page');

  console.log('\n— honest states');
  t = await boot({ game: null, mcp: { enabled: false, port: 8420, bearer_token: null }, status: { verdict: 'stopped', word: 'Stopped', words: 'signer link', parts: [] } });
  t.state.fail.mcp_status = 'status unavailable';
  t.nav(['fleet', 'guild']);
  await until(() => t.tab());
  t.tab().click();
  await until(() => t.root() && /Status unavailable/.test(words(t.root())) && /Off/.test(words(t.root())));
  check('no verdict: it says so, amber, and each connection is unavailable (never "running")', t.rows()[0].indexOf('Status unavailable') === 0 && t.root().querySelector('.sui-badge').classList.contains('sui-mod-warning')
    && t.rows().filter((r) => / Unavailable$/.test(r)).length === 4, t.rows().join(' | '));
  check('before the game has signed in: dashes, and no COPY for an address that is not there', ['Player —', 'Address —', 'Guild —', 'Planet —', 'Block —'].every((r) => t.rows().includes(r)) && t.act('copy-address').hidden, t.rows().join(' | '));
  check('agent access off: OFF, and nothing to copy', t.rows().includes('State Off') && t.act('copy-setup').hidden && t.act('copy-prompt').hidden);
  t.state.fail = {};
  t.state.lastTick(); t.state.lastTick(); t.state.lastTick();
  await until(() => /Stopped · signer link/.test(words(t.root())));
  check('a stop is named, in the destructive colour', t.rows()[0].indexOf('Stopped · signer link') === 0 && t.root().querySelector('.sui-badge').classList.contains('sui-mod-destructive'), t.rows()[0]);
}

// ── 5. The window in the background ─────────────────────────────────────────
// v0.3.12, real build, window behind others and driven by automation: the menu
// showed FLEET · GUILD · JOURNAL · cog · ✕ and neither injected item. A covered
// window gets no animation frames, and the pass was queued on a frame alone.
{
  console.log('\n— a window that gets no frames');
  const NAV = ['fleet', 'guild', 'journal'];
  const webappNav = (t) => {                     // MenuPage.setNavItems: both groups reset wholesale
    t.nav(NAV);
    const r = t.d.getElementById('menu-page-nav-right-items');
    if (r) { r.textContent = ''; const c = t.d.createElement('a'); c.id = 'nav-item-Account'; c.className = 'sui-screen-nav-item'; r.appendChild(c); }
  };
  const count = (t) => ({ tab: t.d.querySelectorAll('#nav-item-desktop-system').length, door: t.d.querySelectorAll('#structs-nav-messages').length });
  const both = (t) => { const c = count(t); return c.tab === 1 && c.door === 1; };
  const stats = (t) => t.w.__structsMenuInject;

  let t = await boot({ raf: 'never' });
  check('the marker for checking a build is there, and says nothing on the page', !!stats(t) && stats(t).runs >= 1 && !/structsMenuInject|menu items in place/.test(words(t.d.body)));
  webappNav(t);
  await until(() => both(t), 1000);
  check('(a) no frame ever fires: the tab and the Messages icon still arrive, by the timer', both(t) && stats(t).by.timer >= 1 && !stats(t).by.frame, JSON.stringify([count(t), stats(t).by]));
  check('…in their places: SYSTEM last on the left, the icon before the cog', t.tab() === t.d.getElementById('menu-page-nav-items').lastElementChild
    && t.d.getElementById('structs-nav-messages').nextElementSibling === t.d.getElementById('nav-item-Account'));
  for (let i = 0; i < 3; i++) {
    webappNav(t);
    check('(b) the webapp resets the nav after our insert: both are gone…', !t.tab() && !t.d.getElementById('structs-nav-messages'));
    await until(() => both(t), 1000);
    check('…and both are back, once each (round ' + (i + 1) + ': no stranded flag)', both(t), JSON.stringify(count(t)));
  }
  await tick(200);
  const settled = stats(t).runs;
  await tick(400);
  check('(d) our own writes start no loop: once both stand, no further pass runs', stats(t).runs === settled, settled + ' → ' + stats(t).runs);
  webappNav(t);
  await until(() => both(t), 1000);
  await tick(300);
  check('…and one nav reset costs one pass', stats(t).runs === settled + 1, String(stats(t).runs - settled));
  check('no step threw', stats(t).errors === 0, String(stats(t).errors));

  // The menu opening is a class change on the layout, which a childList observer never sees.
  const layout = t.d.getElementById('menu-page-layout');
  layout.classList.add('hidden');
  await tick(5);
  const menuRuns = stats(t).by.menu || 0;
  layout.classList.remove('hidden');
  await tick(5);
  check('the menu opening runs a pass directly, with no frame and no timer', (stats(t).by.menu || 0) === menuRuns + 1 && menuRuns >= 1, JSON.stringify(stats(t).by));
  const vis = stats(t).by.visible || 0;
  t.d.dispatchEvent(new t.w.Event('visibilitychange'));
  check('…and so does the page becoming visible', (stats(t).by.visible || 0) === vis + 1);

  // A queued pass that is lost outright (no frame, and its timer never fires).
  t = await boot({ raf: 'never' });
  t.state.swallow = true;
  webappNav(t);
  await tick(150);
  t.state.swallow = false;
  check('a pass whose frame and timer are both lost leaves nothing behind…', !t.tab());
  await tick(1000);
  t.d.body.appendChild(t.d.createElement('i'));    // any later mutation, after the queue has gone stale
  await until(() => both(t), 1000);
  check('…but the next mutation queues again instead of waiting on it for ever', both(t), JSON.stringify(count(t)));

  // (c) The right-hand group arriving late.
  t = await boot({ raf: 'never', noRight: true });
  t.nav(NAV);
  await until(() => t.tab(), 1000);
  check('(c) no right-hand group yet: the tab stands, the icon waits', !!t.tab() && !t.d.getElementById('structs-nav-messages'));
  const right = t.d.createElement('div');
  right.id = 'menu-page-nav-right-items';
  right.appendChild(t.d.createElement('a')).id = 'nav-item-Account';
  t.d.getElementById('menu-page-layout').appendChild(right);
  await until(() => both(t), 1000);
  check('…and it appears once the group and its cog do', both(t) && t.d.getElementById('structs-nav-messages').parentElement === right, JSON.stringify(count(t)));

  // (e) Frames held back, then released all at once.
  t = await boot({ raf: 'held' });
  webappNav(t);
  await until(() => both(t), 1000);
  webappNav(t);
  await until(() => both(t), 1000);
  const fired = t.state.frames();
  await tick(150);
  t.state.frames();
  check('(e) frames resuming later insert nothing twice', fired >= 2 && both(t), fired + ' frames, ' + JSON.stringify(count(t)));

  // The menu layout replaced: the watcher must follow the new node.
  const old = t.d.getElementById('menu-page-layout'), fresh = old.cloneNode(true);
  old.replaceWith(fresh);
  await until(() => both(t), 1000);
  await tick(150);
  const m = stats(t).by.menu || 0;
  fresh.classList.add('hidden');
  await tick(5);
  check('a replaced menu layout is watched, not the detached one', (stats(t).by.menu || 0) === m + 1 && both(t));

  // The net: the observer delivering nothing at all.
  t = await boot({ raf: 'never', noObserver: true });
  webappNav(t);
  await until(() => both(t), 3000);
  check('with no observer at all, the heartbeat puts both in within a few seconds', both(t) && stats(t).by.heartbeat >= 1, JSON.stringify([count(t), stats(t).by]));
  const beat = stats(t).runs;
  await tick(2300);
  check('…and rests once they stand', stats(t).runs === beat, beat + ' → ' + stats(t).runs);
}

/* ── Remote images go through Rust ─────────────────────────────────────────
 *
 * The CSP is `img-src 'self' data: blob:`, so a remote `<img>` renders a blank
 * box. Guild logos are the visible case and they are GUILD-AUTHORED URLs on
 * hosts of that guild's choosing, so loading them directly would tell an
 * arbitrary host who is browsing the directory. The proxy is the fix; these
 * check it cannot quietly become "just widen the policy".
 */
{
  console.log('\n— remote images');
  /* The policy is the OWNER's call, and it has been made.
   *
   * `img-src` was `'self' data: blob:` — no remote images at all — which is
   * why guild logos go through `remote_image` and come back as data URIs. The
   * owner widened it to `https: http:` in 758ebf2 ("Fixing Comms issue"). That
   * is their decision to make and this does not override it; what it must not
   * do is drift further without anyone noticing, so the directive is pinned to
   * exactly what was chosen.
   *
   * What it costs, recorded so the choice stays informed: a remote `<img>` now
   * loads straight from whatever host wrote the URL. Guild logo URLs are
   * guild-authored and can point anywhere, so opening a screen that shows one
   * tells that host who is looking and when. `http:` additionally permits
   * cleartext. The proxy below still runs and still adopts remote images, so
   * the tight path is intact — this only decides what happens to an image the
   * proxy has not reached yet.
   */
  const csp = readFileSync(process.cwd() + '/src-tauri/tauri.conf.json', 'utf8');
  const imgSrc = /"csp":[^"]*"([^"]*)"/.exec(csp);
  const directive = imgSrc && /img-src ([^;"]*)/.exec(imgSrc[1]);
  check('the image policy is the one the owner chose, unchanged',
    !!directive && directive[1].trim() === "'self' data: blob: https: http:",
    directive && directive[1]);

  check('a blocked src is dropped, not left to paint an empty box',
    /removeAttribute\('src'\)/.test(src));
  check('…and the URL is remembered so it can be filled in',
    /dataset\.remoteSrc = url/.test(src));
  check('the bytes come from Rust, not the window',
    /invoke\('remote_image'/.test(src) && !/img\.src = url/.test(src));
  check('every element waiting on one URL is filled, not just the first',
    /querySelectorAll\('img\[data-remote-src\]'\)/.test(src));
  // A one-shot sweep only ever fixes what happened to be on screen at load;
  // this window rebuilds whole panels as you navigate.
  check('it keeps up with re-rendered panels',
    /new MutationObserver/.test(src) && /attributeFilter: \['src'\]/.test(src));

  const rust = readFileSync(process.cwd() + '/src-tauri/src/remote_image.rs', 'utf8');
  check('the fetcher refuses anything but https',
    /scheme\(\) != "https"/.test(rust));
  check('…and refuses private hosts, resolved not just spelled',
    /to_socket_addrs/.test(rust) && /is_loopback/.test(rust));
  check('…and re-checks every redirect',
    /redirect::Policy::custom/.test(rust) && /refuse_reason\(attempt\.url\(\)/.test(rust));
  check('…and caps what it will hold',
    /MAX_BYTES/.test(rust) && /content_length\(\)/.test(rust));
  check('…and will not pass off a non-image as one',
    /starts_with\("image\/"\)/.test(rust));
}


console.log(failures ? `\n${failures} failing check(s)` : '\nall checks passed');
process.exit(failures ? 1 : 0);
