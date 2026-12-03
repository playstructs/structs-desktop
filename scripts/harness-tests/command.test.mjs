// Structs Command (frontend/command.html + command.js + command-kit.css)
// against the static harness, and the board.html → command.html switch.
//
//   bash scripts/make_harness.sh && node scripts/harness-tests/command.test.mjs
//
// The deck is the REAL board.html framed in Command, with no __TAURI__ of its
// own: it asks Command through bridge.js, and Command answers a section's
// layout itself and sends everything else to the (fixture) app. That is the
// path the app takes, so it is the one tested. jsdom's postMessage carries no
// `source`, which Command requires before it answers a frame; the test gives
// each framed window a parent whose postMessage names its sender, and nothing
// else changes.
import { JSDOM } from 'jsdom';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import vm from 'node:vm';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const harness = resolve(repo, 'frontend', '_harness_command.html');
const read = (p) => readFileSync(resolve(repo, p), 'utf8');
if (!existsSync(harness)) { console.error('missing frontend/_harness_command.html — run: bash scripts/make_harness.sh'); process.exit(2); }

let failures = 0;
function check(name, ok, detail) {
  console.log((ok ? '  ok ' : 'FAIL ') + name + (ok || detail == null ? '' : ' — ' + detail));
  if (!ok) failures++;
}
async function until(fn, ms = 15000) {
  const t0 = Date.now();
  for (;;) { let v = null; try { v = fn(); } catch (e) { v = null; } if (v) return v; if (Date.now() - t0 > ms) return null; await new Promise((r) => setTimeout(r, 50)); }
}
const tick = (ms) => new Promise((r) => setTimeout(r, ms));

function load(query = '', opts = {}) {
  return JSDOM.fromFile(harness, {
    url: pathToFileURL(harness).href + query,
    runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true,
    beforeParse(w) {
      // A file: page has no localStorage in jsdom; the app's window does.
      const mem = new Map(Object.entries(opts.storage || {}));
      Object.defineProperty(w, 'localStorage', { configurable: true, value: {
        getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => { mem.set(k, String(v)); },
        removeItem: (k) => { mem.delete(k); }, clear: () => mem.clear(),
      } });
      // Each framed window posts to a parent that names it as the source.
      const desc = Object.getOwnPropertyDescriptor(w.HTMLIFrameElement.prototype, 'src');
      Object.defineProperty(w.HTMLIFrameElement.prototype, 'src', {
        configurable: true, get: desc.get,
        set(v) {
          desc.set.call(this, v);
          const fw = this.contentWindow;
          if (!fw) return;
          const parent = new Proxy(w, {
            get(t, p) {
              if (p === 'postMessage') return (m) => w.dispatchEvent(new w.MessageEvent('message', { data: m, origin: '', source: fw }));
              const v2 = Reflect.get(t, p);
              return typeof v2 === 'function' ? v2.bind(t) : v2;
            },
          });
          Object.defineProperty(fw, 'parent', { configurable: true, get: () => parent });
        },
      });
      if (opts.before) opts.before(w);
    },
  });
}

// ── The shell ─────────────────────────────────────────────────────────────
console.log('— the shell');
{
  const dom = await load('#/sitrep', {
    before(w) {
      // The fixture's primary, renamed to something hostile before the first
      // read: a player-chosen name reaches ACTING AS as text, never as markup.
      let F = null;
      Object.defineProperty(w, '__HARNESS_FIXTURES__', {
        configurable: true, get: () => F,
        set(v) {
          F = v;
          Object.defineProperty(F, 'mcp_roster', { configurable: true, writable: true,
            value: { rows: [{ player_id: '1-195', name: '<img src=x onerror="window.__pwned=1">', role: 'primary', load: 92, capacity: 100 }] } });
        },
      });
    },
  });
  const w = dom.window, d = w.document;
  await until(() => w.Command && d.querySelectorAll('#cmd-rail a').length > 5);
  const C = w.Command;

  const words = [...d.querySelectorAll('#cmd-rail a[data-section]')].map((a) => a.textContent.trim());
  check('the rail holds the ten sections in order (DESIGN §3)',
    words.join(',') === 'Sitrep,War,Armada,Orders,Power,Cluster,Ledger,Guild,Galaxy,System', words.join(','));
  check('…each with a webapp icon, never a glyph or emoji', [...d.querySelectorAll('#cmd-rail a[data-section] img')].every((i) => existsSync(resolve(repo, 'frontend', i.getAttribute('src')))));
  check('My decks heads the player\'s own decks, then + New deck', !!d.querySelector('#cmd-rail .rail-h') && d.querySelector('#cmd-rail .rail-h').textContent === 'My decks' && !!d.getElementById('cmd-new-deck'));
  await until(() => d.querySelectorAll('#cmd-rail a[data-deck]').length > 0, 4000);
  const decks = [...d.querySelectorAll('#cmd-rail a[data-deck]')].map((a) => a.getAttribute('data-deck'));
  check('My decks lists the player\'s Terminal workspaces (terminal_workspaces), never a section deck', decks.length > 0 && decks.every((n) => !/^cmd-/.test(n)), decks.join(','));
  check('Sitrep is current: on, aria-current', d.querySelector('#cmd-rail a.on') && d.querySelector('#cmd-rail a.on').getAttribute('data-section') === 'sitrep'
    && d.querySelector('#cmd-rail a.on').getAttribute('aria-current') === 'page');
  check('the window bar reads COMMAND · Sitrep', d.getElementById('cmd-title').textContent === 'Command\u00a0· Sitrep');
  const tabs = [...d.querySelectorAll('#cmd-tabs [role="tab"]')];
  check('Sitrep\'s tabs are Now · Stream, a real tablist (DESIGN §2)', tabs.map((t) => t.textContent).join(',') === 'Now,Stream'
    && tabs[0].getAttribute('aria-selected') === 'true' && !!d.querySelector('#cmd-tabs [role="tablist"]'));

  // ACTING AS and the chips, from the roster.
  await until(() => d.getElementById('cmd-as').textContent.indexOf('1-195') >= 0, 6000);
  const as = d.getElementById('cmd-as');
  check('ACTING AS names the primary and its id (read-only: no ▾)', as.textContent.indexOf('1-195') >= 0 && as.textContent.indexOf('▾') < 0);
  check('…and a hostile name stays text', !as.querySelector('img') && as.textContent.indexOf('<img') === 0 && !w.__pwned);
  await until(() => d.querySelector('#cmd-chips [data-chip="power"]'), 6000);
  const pw = d.querySelector('#cmd-chips [data-chip="power"]');
  check('Power used 92% is an amber chip at 90% or more (one string, DESIGN §2)', !!pw && pw.textContent === 'Power used 92%' && pw.classList.contains('warn'));
  check('the ⌘K field is one button named for the palette', d.getElementById('cmd-k').tagName === 'BUTTON'
    && /^Search or command\. Command palette/.test(d.getElementById('cmd-k').getAttribute('aria-label')));

  // The block clock: the GRASS block frame, as the Terminal's clock reads it.
  check('no block yet reads "no block"', d.getElementById('cmd-clock').textContent === 'no block');
  w.__HARNESS_EMIT__('grass-event', { category: 'block', detail: JSON.stringify({ height: 2591340 }) });
  check('a block frame sets the clock: Block 2,591,340 · hh:mm', /^Block 2,591,340\u00a0· \d\d:\d\d$/.test(d.getElementById('cmd-clock').textContent), d.getElementById('cmd-clock').textContent);

  // The status strip, live where a source exists.
  await until(() => d.querySelector('#cmd-status [data-status="signing"]'), 6000);
  const strip = d.getElementById('cmd-status').textContent;
  check('the status strip counts the signing queue (in flight + queued)', /Signing 3 queued/.test(strip), strip);
  check('…the hash rate in MH/s', /Hashing 1,200 MH\/s/.test(strip), strip);
  check('…Orders running, a lower-case state word', /Orders \d+ running/.test(strip), strip);
  {
    // A narrow window: the strip wraps a segment to the next line whole rather
    // than shrinking it under its neighbour (Orders once drew over Signing).
    const st = d.getElementById('cmd-status');
    const ruleFor = (prop, value, node) => {
      for (const sh of d.styleSheets) {
        let rules; try { rules = sh.cssRules; } catch (e) { continue; }
        for (const r of rules || []) {
          if (!r.selectorText || !r.style || r.style.getPropertyValue(prop) !== value) continue;
          try { if (node.matches(r.selectorText)) return r; } catch (e) { /* skip */ }
        }
      }
      return null;
    };
    check('the status strip wraps (flex-wrap: wrap), left-aligned, gaps from SUI tokens', !!ruleFor('flex-wrap', 'wrap', st) && !!ruleFor('text-align', 'left', st)
      && /var\(--spacing-/.test((ruleFor('flex-wrap', 'wrap', st) || { style: { getPropertyValue: () => '' } }).style.getPropertyValue('row-gap')));
  }
  const hold = d.querySelector('#cmd-status button.lb');
  check('the strip ends in Hold ▾, a line button that cannot act yet', !!hold && hold.getAttribute('aria-disabled') === 'true' && hold.getAttribute('aria-haspopup') === 'menu' && /Hold/.test(hold.textContent));

  // ── The deck: board.html framed, the section's cards through the bridge ──
  console.log('\n— the deck');
  const frame = d.getElementById('cmd-deck');
  check('the deck is board.html framed as a Terminal workspace, host=command', !!frame
    && /board\.html\?view=terminal&host=command&ws=cmd-sitrep-now$/.test(frame.getAttribute('src')), frame && frame.getAttribute('src'));
  const fw = () => frame.contentWindow;
  const grid = await until(() => fw().document.querySelectorAll('#tm-grid .tm-card').length >= 3 && fw().document.getElementById('tm-grid'), 20000);
  check('the framed board has no __TAURI__ of its own: it asks Command (bridge.js)', !!fw().__TAURI__ && fw().__TAURI__.embedded === true);
  check('it knows it is framed in Command (data-host)', fw().document.documentElement.getAttribute('data-host') === 'command');
  const want = C.layoutFor('cmd-sitrep-now').cards.map((c) => c.type);
  const got = grid ? [...grid.querySelectorAll('.tm-card')].map((n) => n.getAttribute('data-type') || '') : [];
  const T = fw().Board && fw().Board.Terminal;
  check('Sitrep · Now draws its curated cards, in order', !!T && T.state.ws === 'cmd-sitrep-now'
    && T.state.layout.cards.map((c) => c.type).join(',') === want.join(','), T && T.state.layout.cards.map((c) => c.type).join(','));
  const calls = w.__HARNESS_CALLS__;
  check('a section\'s layout never reached the app (Command answered it)', !calls.some((c) => /^terminal_layout_(get|set)$/.test(c.cmd) && /^cmd-/.test(String((c.args || {}).workspace))));
  check('…while the cards\' own reads did (the bridge forwards them)', calls.some((c) => c.cmd === 'mcp_raids') && calls.some((c) => c.cmd === 'mcp_grass_recent' || c.cmd === 'mcp_feed_rollup' || /feed|grass/.test(c.cmd)));

  // Every card a section names is one the Terminal registers; every page it adopts exists.
  const bad = [];
  for (const sec of C.SECTIONS.concat([C.SYSTEM])) {
    for (const tab of sec.tabs) {
      for (const [type, params] of tab.cards) {
        if (!T.known(type)) bad.push(sec.key + '/' + tab.key + ': ' + type);
        if (type === 'page') {
          const name = String(params.page).split(':')[0];
          if (!fw().document.getElementById('page-' + name)) bad.push(sec.key + '/' + tab.key + ': no page ' + name);
        }
        const def = T.types().concat([]).find((t) => t.type === type);
        const idp = def && (def.params || []).find((p) => p.kind === 'id');
        if (idp && params[idp.key] == null && /^(player|guild|inspector|sheet|log|planet|map|scout|book|gt|influence|record|tally)$/.test(type)) bad.push(sec.key + '/' + tab.key + ': ' + type + ' needs an id');
      }
    }
  }
  check('every section card is a registered Terminal card that opens without configuring', bad.length === 0, bad.join('; '));
  {
    const n = C.SECTIONS.length + 1;
    const names = C.SECTIONS.concat([C.SYSTEM]).flatMap((s) => s.tabs.map((t) => C.deckName(s.key, t.key)));
    check('every section has a deck, every deck name is a plain workspace name', n === 10 && names.every((x) => /^cmd-[a-z]+-[a-z]+$/.test(x)), names.join(','));
  }

  // Switching section: the same frame, the Terminal switches workspace in place.
  w.location.hash = '#/war';
  await until(() => T.state.ws === 'cmd-war-targets' && T.state.layout && T.state.layout.cards.length === C.layoutFor('cmd-war-targets').cards.length, 10000);
  check('a rail link switches the deck in place (one frame, no reload)', d.getElementById('cmd-deck') === frame && T.state.ws === 'cmd-war-targets');
  check('…and the window bar follows (COMMAND · War)', d.getElementById('cmd-title').textContent === 'Command\u00a0· War');
  d.querySelector('#cmd-tabs [role="tab"][data-tab="lists"]').click();   // P5-W: War's tabs are B6's five
  await tick(60);
  await until(() => T.state.ws === 'cmd-war-lists', 8000);
  check('a tab is its own deck (War · Lists)', T.state.ws === 'cmd-war-lists' && /#\/war\/lists$/.test(w.location.hash));

  // A section card moved: kept in this browser, never written to the app.
  const before = calls.length;
  T.move(T.state.layout.cards[1].id, -1);
  await until(() => w.localStorage.getItem('structs.command.deck.cmd-war-lists'), 3000);
  const kept = JSON.parse(w.localStorage.getItem('structs.command.deck.cmd-war-lists') || 'null');
  check('a rearranged section is kept per viewer and read back', !!kept && kept.cards[0].type === 'vetoes'
    && !calls.slice(before).some((c) => c.cmd === 'terminal_layout_set'));
  const back = await C.route('terminal_layout_get', { workspace: 'cmd-war-lists' });
  check('…the next read answers the kept arrangement', back.cards[0].type === 'vetoes');

  // A section card popped out becomes a card window of its own.
  const b2 = calls.length;
  await C.route('open_terminal_card', { workspace: 'cmd-war-lists', cardId: kept.cards[0].id, title: 'x' });
  const pop = calls.slice(b2).find((c) => c.cmd === 'open_terminal_card_new');
  check('popping a section card out opens it as a new card window (open_terminal_card_new)', !!pop && pop.args.kind === 'vetoes');
  let refused = null;
  await C.route('open_terminal_workspace', { name: 'cmd-war-lists' }).catch((e) => { refused = e; });
  check('a section has no workspace window of its own', !!refused);
  // A workspace list from another window does not kick the deck off a section.
  w.__HARNESS_EMIT__('terminal-workspaces', { names: ['main'], active: 'main' });
  await tick(200);
  check('another window re-listing workspaces leaves the section on screen', T.state.ws === 'cmd-war-lists', T.state.ws);

  // My decks: the player's own workspace, read and saved by the app.
  w.location.hash = '#/deck/' + decks[0];
  await until(() => T.state.ws === decks[0], 8000);
  check('a My decks link shows that Terminal workspace (layout from the app)', T.state.ws === decks[0]
    && calls.some((c) => c.cmd === 'terminal_layout_get' && c.args && c.args.workspace === decks[0]));
  check('…the rail marks it', d.querySelector('#cmd-rail a.on') && d.querySelector('#cmd-rail a.on').getAttribute('data-deck') === decks[0]);

  // ── The bridge answers only its own frames ──
  console.log('\n— the bridge');
  const b3 = calls.length;
  w.dispatchEvent(new w.MessageEvent('message', { data: { structs: 'bridge', kind: 'invoke', id: 99, cmd: 'mcp_roster', args: {} }, origin: '', source: w }));
  await tick(50);
  check('a message from a window that is not one of its frames is not answered', calls.length === b3);
  const other = new JSDOM('<body></body>').window;
  w.dispatchEvent(new w.MessageEvent('message', { data: { structs: 'bridge', kind: 'invoke', id: 98, cmd: 'mcp_roster', args: {} }, origin: 'https://evil.example', source: fw() }));
  await tick(50);
  check('…nor one from another origin', calls.length === b3);
  other.close();

  // ── ⌘K: the real palette, framed over the window ──
  console.log('\n— the palette');
  d.getElementById('cmd-k').click();
  const host = await until(() => d.querySelector('.cmd-palette'), 4000);
  check('the ⌘K field opens the palette: board.html?view=palette over the whole window', !!host && !host.classList.contains('hidden')
    && /board\.html\?view=palette$/.test(host.querySelector('iframe').getAttribute('src')));
  const pf = host.querySelector('iframe').contentWindow;
  await until(() => pf.document.getElementById('tm-palette') && !pf.document.getElementById('tm-palette').hidden, 15000);
  check('…which boots as the palette and opens', !!pf.document.getElementById('tm-palette') && !pf.document.getElementById('tm-palette').hidden);
  pf.Board.Terminal.closePalette();
  await until(() => host.classList.contains('hidden'), 3000);
  check('closing it in the frame hides the host', host.classList.contains('hidden'));
  // ⌘K pressed inside the deck goes to Command, not to a palette inside the deck.
  { const fwin = fw(); fwin.document.body.dispatchEvent(new fwin.KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true, cancelable: true })); }
  await until(() => !host.classList.contains('hidden'), 3000);
  const deckPal = fw().document.getElementById('tm-palette');
  check('⌘K in the deck opens Command\'s palette, not the deck\'s', !host.classList.contains('hidden') && (!deckPal || deckPal.hidden));
  w.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  check('Esc closes the palette', host.classList.contains('hidden'));

  // ── The Dossier pane ──
  console.log('\n— the Dossier pane');
  const pane = d.getElementById('dossier-pane');
  check('the pane is an empty host, closed until something opens', !!pane && pane.classList.contains('hidden') && pane.children.length === 0 && C.dossier === null);
  const heard = [];
  w.addEventListener('command-dossier', (e) => heard.push(e.detail));
  check('openDossier(kind, id) answers true', C.openDossier('planet', '2-4410') === true);
  check('…shows the pane named "Dossier · Planet 2-4410"', !pane.classList.contains('hidden') && pane.getAttribute('aria-label') === 'Dossier\u00a0· Planet 2-4410'
    && pane.getAttribute('data-kind') === 'planet' && pane.getAttribute('data-id') === '2-4410');
  check('…and says so (command-dossier event)', heard.length === 1 && heard[0].open === true && heard[0].kind === 'planet' && heard[0].id === '2-4410');
  check('Command.dossier reads what is open', C.dossier && C.dossier.kind === 'planet' && C.dossier.id === '2-4410');
  const kinds = { '0-1': 'guild', '1-195': 'player', '2-4410': 'planet', '3-1': 'reactor', '4-7': 'substation', '5-9021': 'struct', '9-4219': 'fleet', '10-5': 'provider', '11-2': 'agreement', 'bh-raider': 'behaviour' };
  const wrongK = Object.entries(kinds).filter(([id, k]) => C.kindOf(id) !== k).map(([id]) => id);
  check('a kind is read from an id\'s prefix (all ten that have one)', wrongK.length === 0, wrongK.join(','));
  check('the 13 kinds are named (DESIGN §5a)', Object.keys(C.KINDS).length === 13);
  C.openDossier(null, '5-9021');
  check('a null kind is read from the id', pane.getAttribute('data-kind') === 'struct');
  // A hostile id stays text.
  C.openDossier('player', '<img src=x onerror="window.__pwned2=1">');
  check('an id is drawn as text', !pane.querySelector('img') && !w.__pwned2);
  w.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  check('Esc closes the pane (DESIGN §3)', pane.classList.contains('hidden') && C.dossier === null && heard[heard.length - 1].open === false);
  // dossier.js plugs in through window.Dossier.render(host, kind, id, opts).
  const seen = [];
  w.Dossier = { render(h, k, i, o) { seen.push([h, k, i, o && o.where]); const p = d.createElement('p'); p.className = 'probe'; p.textContent = k + ' ' + i; h.appendChild(p); } };
  C.openDossier('guild', '0-1');
  check('with dossier.js loaded, the pane is handed to Dossier.render(host, kind, id, { where: "pane" })',
    seen.length === 1 && seen[0][0] === pane && seen[0][1] === 'guild' && seen[0][2] === '0-1' && seen[0][3] === 'pane' && !!pane.querySelector('.probe'));
  // A framed page opens one by message.
  fw().parent.postMessage({ structs: 'command', act: 'dossier', kind: 'fleet', id: '9-4219' }, '*');
  await until(() => C.dossier && C.dossier.id === '9-4219', 2000);
  check('a framed page (the deck, the palette) opens one by message', !!C.dossier && C.dossier.kind === 'fleet');
  check('dossierUrl names the popped-out page', C.dossierUrl('planet', '2-4410') === 'command.html?view=dossier&kind=planet&id=2-4410');
  C.closeDossier();
  delete w.Dossier;

  // The Power chip opens its object.
  pw.click();
  check('a chip opens its object\'s Dossier (Power used → the player)', !!C.dossier && C.dossier.kind === 'player' && C.dossier.id === '1-195');
  C.closeDossier();

  // G then a letter jumps section.
  w.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'g', bubbles: true }));
  w.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'p', bubbles: true }));
  await tick(30);
  check('G then P jumps to Power', /#\/power$/.test(w.location.hash), w.location.hash);

  // System carries the setting that makes this window Command.
  w.location.hash = '#/system';
  await tick(60);
  const box = d.getElementById('cmd-layer');
  check('System\'s strip carries the Command layer setting, checked', !!box && box.getAttribute('role') === 'checkbox' && box.getAttribute('aria-checked') === 'true'
    && box.parentNode.textContent.indexOf('Command layer') >= 0);
  dom.window.close();
}

// ── The popped-out Dossier page ───────────────────────────────────────────
console.log('\n— a popped-out Dossier');
{
  const dom = await load('?view=dossier&kind=struct&id=5-9021');
  const w = dom.window, d = w.document;
  await until(() => w.Command && w.Command.dossier, 6000);
  check('command.html?view=dossier is the Dossier alone (no rail, strip or deck)', !d.getElementById('cmd-rail') && !d.getElementById('cmd-strip') && !d.getElementById('cmd-deck'));
  check('…its bar names it "Dossier · Struct 5-9021"', d.getElementById('cmd-title').textContent === 'Dossier\u00a0· Struct 5-9021');
  check('…and the pane is open on it', w.Command.dossier.kind === 'struct' && !d.getElementById('dossier-pane').classList.contains('hidden'));
  dom.window.close();
}

// ── The switch: board.html → command.html on the `command_layer` setting ──
console.log('\n— the switch');
{
  const html = read('frontend/board.html');
  const script = /<script>([\s\S]*?)<\/script>/.exec(html)[1];
  check('the switch runs in board.html\'s head, before any stylesheet (decided before the first paint)',
    html.indexOf(script) < html.indexOf('<link rel="stylesheet"') && /command_layer/.test(script));
  function run(search, hash = '', stored = null) {
    const store = new Map(stored == null ? [] : [['structs.command_layer', stored]]);
    let replaced = null;
    const attrs = {};
    const ctx = {
      location: { search, hash, origin: 'null', replace(u) { replaced = u; } },
      document: { documentElement: { setAttribute(k, v) { attrs[k] = v; } } },
      addEventListener() {},
      localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) },
    };
    ctx.window = ctx;
    vm.runInNewContext(script, ctx);
    return { replaced, stored: store.get('structs.command_layer') || null, attrs, api: ctx.StructsCommandLayer };
  }
  check('on by default: the board window becomes command.html', run('').replaced === 'command.html');
  check('turned off (stored 0): Team Ops stays', run('', '', '0').replaced === null);
  check('on: the board window becomes command.html, keeping its hash', run('', '#/war', '1').replaced === 'command.html#/war');
  const on = run('?command_layer=1');
  check('?command_layer=1 turns the setting on and switches', on.replaced === 'command.html' && on.stored === '1');
  const off = run('?command_layer=0', '', '1');
  check('?command_layer=0 turns it off, remembers it and stays', off.replaced === null && off.stored === '0');
  check('other parameters ride along', run('?x=1&command_layer=1&y=2').replaced === 'command.html?x=1&y=2');
  for (const q of ['?view=terminal', '?view=palette', '?view=stream', '?view=terminal&host=command&ws=cmd-sitrep-now', '?view=terminal&ws=main&card=feed-1']) {
    check('…but never a pop-out, the palette frame or a framed deck (' + q + ')', run(q, '', '1').replaced === null);
  }
  check('a deck framed in Command is marked data-host="command"', run('?view=terminal&host=command&ws=x').attrs['data-host'] === 'command');
  check('with no storage at all, the default (Command) still holds', (() => {
    let replaced = null;
    const ctx = { location: { search: '', hash: '', replace(u) { replaced = u; } }, document: { documentElement: { setAttribute() {} } }, addEventListener() {} };
    ctx.window = ctx;
    Object.defineProperty(ctx, 'localStorage', { get() { throw new Error('blocked'); } });
    vm.runInNewContext(script, ctx);
    return replaced === 'command.html';
  })());
  const door = /<a id="board-command"[^>]*href="board\.html\?command_layer=1"/.test(html);
  check('Team Ops carries the door that turns it on (#board-command)', door);
  check('…which its pop-outs hide', /html\[data-solo\] #board-command \{ display: none; \}/.test(html));
  check('a framed deck draws no board chrome of its own (no panel, nav or workspace strip)',
    /html\[data-host="command"\] \.tm-chrome \{ display: none; \}/.test(html.replace(/,\s*\n\s*/g, ', '))
    && /html\[data-host="command"\] #board-layout > \.sui-panel > \.sui-panel-chunk > \.sui-screen:has\(> \.sui-screen-nav\)/.test(html));
}

// ── The kit ───────────────────────────────────────────────────────────────
console.log('\n— the kit');
{
  const kit = read('frontend/command-kit.css');
  const page = read('frontend/command.html');
  const order = ['css/normalize.css', 'css/structicons.css', 'css/sui/sui.css', 'css/main.css', 'command-kit.css'].map((h) => page.indexOf('href="' + h + '"'));
  check('command.html links the four SUI sheets in order, then the kit', order.every((v, i) => v > 0 && (i === 0 || v > order[i - 1])));
  check('the kit\'s scope (.s) is the document root', /<html lang="en" class="s">/.test(page));
  check('no canvas blob survives the port', kit.indexOf('/_blob/') < 0);
  const urls = [...kit.matchAll(/url\(([^)'"]+)\)/g)].map((m) => m[1]).filter((u) => !/^data:/.test(u));
  const gone = urls.filter((u) => !existsSync(resolve(repo, 'frontend', u)));
  check('every url() in the kit is a shipped asset (img/sui, img/tiles)', urls.length > 20 && gone.length === 0, gone.join(', '));
  const code = kit.replace(/\/\*[\s\S]*?\*\//g, '');
  const defined = new Set([...(code + read('frontend/css/sui/sui.css') + read('frontend/css/main.css')).matchAll(/(--[a-z0-9-]+)\s*:/g)].map((m) => m[1]));
  const undef = [...new Set([...code.matchAll(/var\((--[a-z0-9-]+)\)/g)].map((m) => m[1]).filter((t) => !defined.has(t)))];
  check('every token the kit reads is defined (no fallback paints an invented colour)', undef.length === 0, undef.join(', '));
  const board = ['.board{', '.step{', '.notes{', '.ax{', '.card-legend{', '.sk-sw{', '.pre19', '.k0-ix'].filter((s) => code.indexOf(s) >= 0);
  check('the canvas-only board chrome is gone', board.length === 0, board.join(', '));
  const rules = [...code.matchAll(/([^{}]+)\{([^{}]*)\}/g)];
  const literal = rules.filter((m) => m[2].split(';').some((dcl) => !/^\s*--/.test(dcl) && /#[0-9A-Fa-f]{3,8}(?![0-9A-Za-z_-])|rgba?\(/.test(dcl)));
  check('no rule paints a literal colour: every colour is a token on .s', literal.length === 0, literal.slice(0, 3).map((m) => m[1].trim().slice(0, 60)).join(' | '));
  // The parts the Dossier (P1-B) and ⌘K (P1-C) build with.
  const parts = ['.side.dos', '.dos-h', '.dos-v', '.vbar', '.tabs.sm', '.dimr', '.sref', '.sown', '.pill.st', '.pill.them', '.lb', '.lb.na', '.door', '.btn.pri', '.btn.wrap', '.pl', '.kbd', '.badge', '.chip', '.kv', '.feed', '.fl', '.ref', '.menu', '.pnl-h', '.pnl-b', '.sug', '.sug.on', '.grp', '.cmd', '.planet', '.slot', '.idl', '.cp', '.mt', '.segs', '.u-kw', '.res'];
  const missing = parts.filter((p) => !new RegExp(p.replace(/\./g, '\\.') + '(?![\\w-])').test(code));
  check('the kit carries the parts the Dossier and ⌘K build with', missing.length === 0, missing.join(', '));
}

console.log(failures ? `\n${failures} failing check(s)` : '\nall checks passed');
process.exit(failures ? 1 : 0);
