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
const fold = (t) => String(t || '').replace(/[\s\u00a0]+/g, ' ').trim();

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

  // Direct workspaces reuse existing renderer routes and retain room aliases.
  const links = [...d.querySelectorAll('#cmd-rail a[data-workspace]')];
  check('direct workspaces have the reviewed labels and order', links.map(a => a.getAttribute('data-workspace')).join(',') === 'now,armada,orders,energy,guild,comms,lab,cluster,spectator,analytics,system');
  check('navigation is named Workspaces', d.getElementById('cmd-rail').getAttribute('aria-label') === 'Workspaces');
  check('Decks remain between workspaces and System', d.querySelector('.rail-h').textContent === 'Decks' && !!d.getElementById('cmd-new-deck') && links.at(-1).dataset.workspace === 'system');
  check('navigation images use shipped assets', [...d.querySelectorAll('#cmd-rail img')].every(i => existsSync(resolve(repo, 'frontend', i.getAttribute('src')))));
  check('Energy and Lab link to distinct existing renderers', d.querySelector('[data-workspace="energy"]').getAttribute('href') === '#/power/overview' && d.querySelector('[data-workspace="lab"]').getAttribute('href') === '#/lab/growth');
  check('Comms names its separate native window', d.querySelector('[data-workspace="comms"]').getAttribute('aria-label') === 'Comms, open chat window');
  const originalInvoke = w.__TAURI__.core.invoke;
  const windowCalls = [];
  w.__TAURI__.core.invoke = (cmd, args) => {
    if (cmd === 'open_chat_window') { windowCalls.push(cmd); return Promise.resolve(); }
    return originalInvoke(cmd, args);
  };
  const beforeChat = w.location.hash;
  d.querySelector('[data-workspace="comms"]').click();
  await tick(20);
  check('Comms opens the native window without changing active workspace', windowCalls.length === 1 && w.location.hash === beforeChat && !d.querySelector('[data-workspace="comms"]').hasAttribute('aria-busy'));
  w.__TAURI__.core.invoke = (cmd, args) => cmd === 'open_chat_window' ? Promise.reject(new Error('window unavailable')) : originalInvoke(cmd, args);
  d.querySelector('[data-workspace="comms"]').click();
  await tick(20);
  check('Comms failure is visible and permits retry', d.getElementById('cmd-navigation-feedback').textContent.includes('could not open') && !d.querySelector('[data-workspace="comms"]').hasAttribute('aria-busy'));
  w.__TAURI__.core.invoke = originalInvoke;
  // r24 Phase 5: Industry, Military and Guilds & Galaxy are rooms with their own
  // tabs (command.js ROOMS); Now and System are drawn by their one part.
  const ALLR = C.ROOMS.concat([C.SYSTEM_ROOM]), ALLS = C.SECTIONS.concat([C.SYSTEM]);
  check('every section sits in exactly one room', ALLS.every((sec) => ALLR.filter((r) => r.parts.includes(sec.key)).length === 1),
    ALLS.filter((sec) => ALLR.filter((r) => r.parts.includes(sec.key)).length !== 1).map((s) => s.key).join(','));
  check('the rooms\' sections: Now = Now · Industry = Power, Orders, Cluster, History · Military = War, Armada · Guilds & Galaxy = Guild, Galaxy · System',
    ALLR.map((r) => r.label + '=' + r.parts.map((k) => ALLS.find((x) => x.key === k).label).join('+')).join(' | ')
    === 'Lab=Lab | Now=Now | Industry=Power+Orders+Cluster+History | Military=War+Armada | Guilds & Galaxy=Guild+Galaxy | System=System'
    && ['orders', 'power', 'cluster', 'ledger'].every((k) => C.roomOf(k) === 'industry') && C.roomOf('armada') === 'military');
  check('…three rooms draw themselves, each with its own tabs (I1, M1, G1)',
    ALLR.filter((r) => r.tabs).map((r) => r.label + ': ' + r.tabs.map((t) => t.label).join(' · ')).join(' | ')
    === 'Industry: Overview · Flow · Harvest · Alpha · Power · Market · Workforce | Military: Readiness · Record · Targets · Raids · Force · Replicants · Behaviours · Structs · Groups · Hangar · Rivals & allies · Doctrine | Guilds & Galaxy: Your guilds · Diplomacy · Galaxy · Telemetry',
    ALLR.filter((r) => r.tabs).map((r) => r.label + ': ' + r.tabs.map((t) => t.label).join(' · ')).join(' | '));
  // r24 Phase 7 prune: only the sections no room draws register a native.
  check('section natives are Orders, Cluster, History (Send) and System only', Object.keys(w.CommandNative).sort().join(',') === 'cluster,lab,ledger,orders,system', Object.keys(w.CommandNative).sort().join(','));
  check('…each one a room native of its own (window.CommandRoom), none a section\'s',
    ['industry', 'military', 'galaxy'].every((k) => w.CommandRoom && w.CommandRoom[k] && typeof w.CommandRoom[k].render === 'function')
    && !Object.values(w.CommandNative).some((n) => Object.values(w.CommandRoom).includes(n)));
  check('…the sections keep their own names and tabs (War stays War; Power stays Power)', ALLS.find((x) => x.key === 'war').label === 'War'
    && ALLS.find((x) => x.key === 'war').tabs.map((t) => t.key).join(',') === 'targets,raids,posture,lists' && ALLS.find((x) => x.key === 'power').label === 'Power');
  // r24 Phase 7: a section is a route and the file that draws it, never a deck of cards.
  check('…and no section names a Terminal card (Phase 7 retired the section decks)', ALLS.every((x) => x.tabs.every((t) => !t.cards)) && !C.layoutFor && !C.deckName,
    ALLS.filter((x) => x.tabs.some((t) => t.cards)).map((x) => x.key).join(','));
  check('…a lead above the tabs for Industry, Military and System (I1, M1, Y1); Now draws no tab row over Now (N1)',
    ALLR.filter((r) => r.lead).map((r) => r.key).join(',') === 'industry,military,system' && JSON.stringify(ALLR.find((r) => r.key === 'now').bare) === '["now"]');
  check('My decks heads the player\'s own decks, then + New deck', !!d.querySelector('#cmd-rail .rail-h') && d.querySelector('#cmd-rail .rail-h').textContent === 'Decks' && !!d.getElementById('cmd-new-deck'));
  await until(() => d.querySelectorAll('#cmd-rail a[data-deck]').length > 0, 4000);
  const decks = [...d.querySelectorAll('#cmd-rail a[data-deck]')].map((a) => a.getAttribute('data-deck'));
  check('My decks lists the player\'s Terminal workspaces (terminal_workspaces), never a section deck', decks.length > 0 && decks.every((n) => !/^cmd-/.test(n)), decks.join(','));
  check('Now is current: on, aria-current', d.querySelector('#cmd-rail a.on') && d.querySelector('#cmd-rail a.on').getAttribute('data-room') === 'now'
    && d.querySelector('#cmd-rail a.on').getAttribute('aria-current') === 'page');
  check('the window bar reads COMMAND · Overview', d.getElementById('cmd-title').textContent === 'Command\u00a0· Overview');
  check('…no room draws a parts row any more (r24 Phase 5)', !d.getElementById('cmd-parts'));
  const tabs = [...d.querySelectorAll('#cmd-tabs [role="tab"]')];
  check('Now\'s tabs are Now · Log, a real tablist (DESIGN §2; r24 S4)', tabs.map((t) => t.textContent).join(',') === 'Now,Log'
    && tabs[0].getAttribute('aria-selected') === 'true' && !!d.querySelector('#cmd-tabs [role="tablist"]'));
  check('…but over Now itself the room draws no tab row (N1; ROOMS `bare`)', d.getElementById('cmd-tabs').classList.contains('hidden'));

  // r24 S2: SCOPE ▾ where ACTING AS was; the chips, from the roster.
  check('ACTING AS has left the strip; SCOPE ▾ sits in its place', !d.getElementById('cmd-as') && /Acting as/.test(d.getElementById('cmd-strip').textContent) === false
    && fold(d.querySelector('#cmd-scope-host > .lbl-s').textContent) === 'Scope' && fold(d.getElementById('cmd-scope').textContent) === 'Armada ▾'
    && d.getElementById('cmd-scope').getAttribute('aria-haspopup') === 'menu' && d.getElementById('cmd-scope').getAttribute('aria-label') === 'Scope: Armada, menu',
    fold(d.getElementById('cmd-scope-host').textContent));
  await until(() => C.state.me && C.state.me.player_id === '1-195', 6000);
  d.getElementById('cmd-scope').click();
  const meItem = d.querySelector('.v-scope [data-scope="me"]');
  check('…its Me names the primary and its id, and a hostile name stays text', !!meItem && meItem.textContent.indexOf('1-195') >= 0 && !meItem.querySelector('img[src="x"]') && meItem.textContent.indexOf('<img') >= 0 && !w.__pwned,
    meItem && meItem.textContent);
  w.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  check('…Esc closes the menu', !d.querySelector('.v-scope'));
  await until(() => d.querySelector('#cmd-chips [data-chip="power"]'), 6000);
  const pw = d.querySelector('#cmd-chips [data-chip="power"]');
  check('Power used 92% is an amber chip at 90% or more (one string, DESIGN §2)', !!pw && pw.textContent === 'Power used 92%' && pw.classList.contains('warn'));
  check('the ⌘K field is one button named for the palette', d.getElementById('cmd-k').tagName === 'BUTTON'
    && /^Search or command\. Command palette/.test(d.getElementById('cmd-k').getAttribute('aria-label')));
  check('…its keycaps are words (`Cmd` `K`, r24 K3), never ⌘', fold(d.querySelector('#cmd-k .v-keys').textContent) === 'Cmd K' && d.querySelectorAll('#cmd-k kbd.v-key').length === 2 && !/⌘/.test(d.getElementById('cmd-k').textContent));

  // The block clock: the GRASS block frame, as the Terminal's clock reads it.
  check('no block yet reads "no block"', d.getElementById('cmd-clock').textContent === 'no block');
  w.__HARNESS_EMIT__('grass-event', { category: 'block', detail: JSON.stringify({ height: 2591340 }) });
  check('a block frame sets the clock: Block 2,591,340 · hh:mm', /^Block 2,591,340\u00a0· \d\d:\d\d$/.test(d.getElementById('cmd-clock').textContent), d.getElementById('cmd-clock').textContent);

  // The status strip, live where a source exists.
  await until(() => d.querySelector('#cmd-status [data-status="signing"]'), 6000);
  const strip = d.getElementById('cmd-status').textContent;
  check('the status strip counts the signing queue (in flight + queued)', /Signing 3 queued/.test(strip), strip);
  check('…the hash rate in MH/s', /Work 1,200 MH\/s/.test(strip), strip);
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

  // ── A section that draws itself never falls back to Terminal cards ──
  // This fixture is an app whose Sitrep sources do not answer.
  const down = await until(() => d.querySelector('#cmd-down:not(.hidden)'), 8000);
  check('Now with no sources says `Now not read · Retry`, no deck frame', !!down && !d.getElementById('cmd-deck')
    && down.textContent.replace(/\s+/g, ' ').trim() === 'Now not read Retry', down && down.textContent);

  // ── Phase 7: the retired deck tabs land in their rooms ──
  console.log('\n— the retired deck tabs');
  for (const [from, to] of [['war/incidents', 'war/record'], ['guild/ranks', 'guild/yours'], ['guild/treasury', 'guild/yours'], ['galaxy/explore', 'galaxy/galaxy'],
    ['galaxy/stats', 'galaxy/galaxy'], ['galaxy/contest', 'galaxy/galaxy'], ['ledger/balances', 'power/alpha'], ['ledger/history', 'system/signing']]) {
    w.location.hash = '#/' + from;
    await until(() => new RegExp('#/' + to + '$').test(w.location.hash), 4000);
    check('#/' + from + ' → #/' + to + ', no deck frame', new RegExp('#/' + to + '$').test(w.location.hash) && !d.getElementById('cmd-deck'), w.location.hash);
  }

  // ── My decks: board.html framed, the player's own workspace ──
  console.log('\n— the deck');
  const calls = w.__HARNESS_CALLS__;
  w.location.hash = '#/deck/' + decks[0];
  const frame = await until(() => d.getElementById('cmd-deck'), 10000);
  check('a My decks link frames board.html as that Terminal workspace, host=command', !!frame
    && new RegExp('board\\.html\\?view=terminal&host=command&ws=' + decks[0] + '$').test(frame.getAttribute('src')), frame && frame.getAttribute('src'));
  check('…and the not-read line steps aside', !d.getElementById('cmd-down') || d.getElementById('cmd-down').classList.contains('hidden'));
  const fw = () => frame.contentWindow;
  await until(() => fw().Board && fw().Board.Terminal && fw().Board.Terminal.state.ws === decks[0], 20000);
  const T = fw().Board && fw().Board.Terminal;
  check('the framed board has no __TAURI__ of its own: it asks Command (bridge.js)', !!fw().__TAURI__ && fw().__TAURI__.embedded === true);
  check('it knows it is framed in Command (data-host)', fw().document.documentElement.getAttribute('data-host') === 'command');
  check('…its layout comes from the app', !!T && T.state.ws === decks[0]
    && calls.some((c) => c.cmd === 'terminal_layout_get' && c.args && c.args.workspace === decks[0]));
  check('…the rail marks it', d.querySelector('#cmd-rail a.on') && d.querySelector('#cmd-rail a.on').getAttribute('data-deck') === decks[0]);

  // The one card a room frames (Guilds & Galaxy › Telemetry) is answered here.
  {
    const ws = Object.keys(C.FRAMED)[0];
    check('one framed card is left: Telemetry, the onboarding card', Object.keys(C.FRAMED).join(',') === 'cmd-system-telemetry' && C.FRAMED[ws][0][0] === 'onboarding');
    const b0 = calls.length;
    const lay = await C.route('terminal_layout_get', { workspace: ws });
    check('…its layout is Command\'s answer, never the app\'s', lay.cards.map((c) => c.type).join(',') === 'onboarding'
      && !calls.slice(b0).some((c) => /^terminal_layout_(get|set)$/.test(c.cmd)));
    await C.route('terminal_layout_set', { workspace: ws, layout: { version: 0, cards: lay.cards.map((c) => Object.assign({}, c, { w: 2 })) } });
    const kept = JSON.parse(w.localStorage.getItem('structs.command.deck.' + ws) || 'null');
    check('…a rearrangement is kept in this browser and read back', !!kept && kept.cards[0].w === 2 && (await C.route('terminal_layout_get', { workspace: ws })).cards[0].w === 2
      && !calls.slice(b0).some((c) => c.cmd === 'terminal_layout_set'));
    const b2 = calls.length;
    await C.route('open_terminal_card', { workspace: ws, cardId: kept.cards[0].id, title: 'x' });
    const pop = calls.slice(b2).find((c) => c.cmd === 'open_terminal_card_new');
    check('…popped out, it opens as a new card window (open_terminal_card_new)', !!pop && pop.args.kind === 'onboarding');
    let refused = null;
    await C.route('open_terminal_workspace', { name: ws }).catch((e) => { refused = e; });
    check('…and has no workspace window of its own', !!refused);
  }

  // ── The bridge answers only its own frames ──
  console.log('\n— the bridge');
  const rejectedCalls = () => calls.filter(c => c.args && c.args.__bridgeProbe === 'rejected').length;
  const b3 = rejectedCalls();
  w.dispatchEvent(new w.MessageEvent('message', { data: { structs: 'bridge', kind: 'invoke', id: 99, cmd: 'mcp_roster', args: { __bridgeProbe: 'rejected' } }, origin: '', source: w }));
  await tick(50);
  check('a message from a window that is not one of its frames is not answered', rejectedCalls() === b3);
  const other = new JSDOM('<body></body>').window;
  w.dispatchEvent(new w.MessageEvent('message', { data: { structs: 'bridge', kind: 'invoke', id: 98, cmd: 'mcp_roster', args: { __bridgeProbe: 'rejected' } }, origin: 'https://evil.example', source: fw() }));
  await tick(50);
  check('…nor one from another origin', rejectedCalls() === b3);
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

  // G then a room's letter (r24 S1): G N · G I · G M · G G.
  const gKey = async (k) => { w.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'g', bubbles: true })); w.dispatchEvent(new w.KeyboardEvent('keydown', { key: k, bubbles: true })); await tick(40); };
  await gKey('m');
  check('G then M opens Military (its first part, War)', /#\/war$/.test(w.location.hash) && d.querySelector('#cmd-rail a.on').getAttribute('data-room') === 'military', w.location.hash);
  w.location.hash = '#/armada'; await tick(60);
  check('…the Armada lands on Military › Force (r24 5M)', /#\/war\/force$/.test(w.location.hash) && d.querySelector('#cmd-rail a.on').getAttribute('data-room') === 'military', w.location.hash);
  await gKey('i');
  check('G then I opens Industry (the room, on its own tabs)', /#\/power$/.test(w.location.hash) && d.querySelector('#cmd-rail a.on').getAttribute('data-room') === 'industry'
    && d.querySelector('#cmd-tabs [role="tablist"]').getAttribute('aria-label') === 'Energy', w.location.hash);
  await gKey('m');
  check('…G M reopens Military (the room)', /#\/war$/.test(w.location.hash) && d.querySelector('#cmd-tabs [role="tablist"]').getAttribute('aria-label') === 'Armada', w.location.hash);
  await gKey('g');
  check('G then G opens Guilds & Galaxy (the second G is the room\'s letter)', d.querySelector('#cmd-rail a.on').getAttribute('data-room') === 'galaxy'
    && d.querySelector('#cmd-tabs [role="tablist"]').getAttribute('aria-label') === 'Analytics', w.location.hash);
  await gKey('n');
  check('G then N opens Now', /#\/sitrep$/.test(w.location.hash), w.location.hash);
  await gKey('p');
  check('…an old section letter is not a room (G P stays)', /#\/sitrep$/.test(w.location.hash), w.location.hash);
  check('Command.go takes a room (`industry`) as well as a section', (C.go('industry'), true) && await until(() => /#\/power$/.test(w.location.hash), 2000));
  check('the section once called Ledger is History, in Industry; its Signing tab moved to System (r24 5Y)', C.SECTIONS.find((x) => x.key === 'ledger').label === 'History' && C.roomOf('ledger') === 'industry'
    && !C.SECTIONS.find((x) => x.key === 'ledger').tabs.some((t) => t.key === 'signing'));
  check('Command.go(room, tab) opens that tab of the room (System\'s Doctrine door: military, doctrine)', (C.go('military', 'doctrine'), true) && await until(() => /#\/war\/doctrine$/.test(w.location.hash), 2000)
    && await until(() => d.querySelector('#cmd-tabs [data-tab="doctrine"][aria-selected="true"]'), 3000)
    && d.querySelector('#cmd-tabs [data-tab="doctrine"]') && d.querySelector('#cmd-tabs [data-tab="doctrine"]').getAttribute('aria-selected') === 'true');

  // r24 Phase 5 · every older route lands where its place lives now.
  {
    const lands = async (from) => { w.location.hash = from; await tick(80); return w.location.hash + ' ' + (d.querySelector('#cmd-rail a.on') ? d.querySelector('#cmd-rail a.on').getAttribute('data-room') : '-'); };
    const want = [
      ['#/armada', '#/war/force military'], ['#/armada/behaviours', '#/war/force military'], ['#/armada/replicate', '#/power/replicate industry'],
      ['#/war/lists', '#/war/rivals military'], ['#/war/posture', '#/war/doctrine military'], ['#/war/targets', '#/war/targets military'],
      ['#/power/substations', '#/power/power industry'], ['#/power/agreements', '#/power/market industry'], ['#/power', '#/power industry'],
      ['#/orders', '#/orders industry'], ['#/cluster', '#/cluster industry'], ['#/ledger', '#/ledger system'], ['#/ledger/signing', '#/system/signing system'],
      ['#/guild/requests', '#/guild/yours galaxy'], ['#/guild/members', '#/guild/yours galaxy'], ['#/galaxy', '#/galaxy galaxy'],
      ['#/system/telemetry', '#/galaxy/telemetry lab'],
    ];
    const got = [];
    for (const [from, to] of want) { const at = await lands(from); if (at !== to) got.push(from + ' → ' + at + ' (want ' + to + ')'); }
    check('older routes land in their rooms: #/armada* → Military › Force (replicate → Industry › Workforce), War\'s old tabs, Power\'s, History, Guild, System › Telemetry → Guilds & Galaxy', got.length === 0, got.join('; '));
    w.location.hash = '#/galaxy'; await tick(80);
    check('…#/galaxy opens the room on its Galaxy tab', d.querySelector('#cmd-tabs [data-tab="galaxy"]').getAttribute('aria-selected') === 'true');
    w.location.hash = '#/armada/behaviours'; await tick(120);
    check('…#/armada/behaviours opens Force on the Behaviours view (the old route reaches the room as `via`)', w.MilitaryRoom.state.forceView === 'behaviours', w.MilitaryRoom.state.forceView);
    // System's old decks: each a Settings row, the log Health.
    const sys = [];
    for (const k of ['notifications', 'prices', 'engine', 'access', 'doctrine']) { w.location.hash = '#/system/' + k; await until(() => /#\/system\/settings$/.test(w.location.hash), 2000); if (!/#\/system\/settings$/.test(w.location.hash)) sys.push(k + ' → ' + w.location.hash); }
    w.location.hash = '#/system/log'; await until(() => /#\/system\/health$/.test(w.location.hash), 2000);
    if (!/#\/system\/health$/.test(w.location.hash)) sys.push('log → ' + w.location.hash);
    check('…System\'s old decks land where they live: Notifications, Prices, Engine, Access, Doctrine on Settings; Systems log on Health', sys.length === 0, sys.join('; '));
  }

  // System carries the setting that makes this window Command.
  w.location.hash = '#/system';
  await tick(60);
  const box = d.getElementById('cmd-layer');
  check('System\'s strip carries the Command layer setting, checked', !!box && box.getAttribute('role') === 'checkbox' && box.getAttribute('aria-checked') === 'true'
    && box.parentNode.textContent.indexOf('Command layer') >= 0);
  dom.window.close();
}

// ── r24 Phase 4 · CANON 07:13: N1 frame 1's chrome ───────────────────────
console.log('\n— the CANON chrome (N1:1): strip, rail, badges, scope');
{
  const dom = await load('?fixture=sitrep&canon=1#/sitrep');
  const w = dom.window, d = w.document;
  await until(() => w.Command && d.querySelector('#cmd-status [data-room="military"]') && d.querySelector('#cmd-status [data-status="cluster"]') && d.querySelector('#cmd-rail a[data-room] .badge'), 20000);
  const strip = [...d.getElementById('cmd-status').children].map((n) => fold(n.textContent)).filter(Boolean).join(' · ');
  check('the strip: `Industry 6 running · 1 blocked by power · Military 4 running · 1 holding · Signing 3 queued · Work 12.4 MH/s · Cluster in sync · Hold ▾`',
    strip === 'Industry 6 running · 1 blocked by power · Military 4 running · 1 holding · Signing 3 queued · Work 12.4 MH/s · Cluster in sync · Hold ▾', strip);
  check('…System\'s two Orders stay off it (counted in Health)', !d.querySelector('#cmd-status [data-room="system"]') && !/Delegation|Damage control|System \d/.test(strip));
  check('…the strip says Work, never Hashing', !/Hashing/.test(d.getElementById('cmd-status').textContent));
  check('…a Degraded machine draws no verdict on the strip (CANON 07:13: relay 2 down, N1 shows none)', !d.querySelector('#cmd-status [data-status="verdict"]'));
  const badges = Object.fromEntries([...d.querySelectorAll('#cmd-rail a[data-workspace]')].map(a => [a.dataset.workspace, a.querySelector('.badge') ? Number(a.querySelector('.badge').textContent) : 0]));
  check('Overview carries the exact aggregate; workspace counts are not inferred from old room totals', badges.now === 4 && Object.entries(badges).every(([key, value]) => key === 'now' || value === 0));
  const kb = Number(d.querySelector('#cmd-k .badge').textContent);
  check('…they sum to 4 = the ⌘K count, named "4 need you"', Object.values(badges).reduce((a, b) => a + b, 0) === kb && kb === 4 && /4 need you$/.test(d.getElementById('cmd-k').getAttribute('aria-label')));
  check('SCOPE Armada ▾ (the default), the label and the pick', fold(d.getElementById('cmd-scope').textContent) === 'Armada ▾');
  d.getElementById('cmd-scope').click();
  await until(() => d.querySelector('.v-scope [data-scope="guild:0-18"]'), 4000);
  const items = [...d.querySelectorAll('.v-scope [role=menuitemradio]')].map((b) => fold(b.querySelector('.v-sn').textContent) + ':' + (b.querySelector('.badge') ? b.querySelector('.badge').textContent : '0'));
  check('the menu: Me 1 · Armada 2 · Guild Orbital Hydro 2 · Tidewright · Lantern · Ashfall 1 · Galaxy 4 (CANON scope badges)',
    items.join(',') === 'Me:1,Armada:2,Orbital Hydro:2,Tidewright:0,Lantern:0,Ashfall:1,Galaxy:4', items.join(','));
  d.querySelector('.v-scope [data-scope="guild:0-18"]').click();
  await tick(60);
  check('picking Ashfall: the pick reads Ashfall ▾; the ⌘K count and the rail badges stay (scope never removes a row)',
    fold(d.getElementById('cmd-scope').textContent) === 'Ashfall ▾' && Number(d.querySelector('#cmd-k .badge').textContent) === 4 && d.querySelectorAll('#cmd-rail a[data-workspace] .badge').length === 1);
  // A Stopped machine leads the strip (status-changed).
  w.__HARNESS_EMIT__('status-changed', { verdict: 'stopped', word: 'Stopped', words: 'signer link', line: 'System stopped · signer link' });
  const v = await until(() => d.querySelector('#cmd-status [data-status="verdict"]'), 3000);
  check('a Stopped verdict leads the strip: `System stopped · signer link ›`, opening System › Health', !!v && fold(v.textContent) === 'System stopped · signer link ›' && v === d.getElementById('cmd-status').firstElementChild);
  v && v.click(); await tick(40);
  check('…its door is System › Health', /#\/system\/health$/.test(w.location.hash) && d.querySelector('#cmd-rail a.on').getAttribute('data-room') === 'system', w.location.hash);
  // K4: contest parts only while a contest runs.
  check('mcp_contest says one runs: contest parts stay', !d.documentElement.classList.contains('no-contest'));
  const part = d.createElement('span'); part.setAttribute('data-ctx', 'contest'); part.id = 'probe-contest'; d.getElementById('cmd-main').appendChild(part);
  w.__HARNESS_EMIT__('contest-changed', { running: null });
  await tick(30);
  check('contest-changed {running: null}: every [data-ctx=contest] leaves the page (PixelKit.contest)', d.documentElement.classList.contains('no-contest') && !d.getElementById('probe-contest'));
  w.__HARNESS_EMIT__('contest-changed', { running: { contest_id: '2' } });
  await tick(30);
  check('…and comes back when one runs again', !d.documentElement.classList.contains('no-contest') && !!d.getElementById('probe-contest'));
  check('the kit is linked in command.html (pixelkit.css, glyphs.js, pixelkit.js, gifonce.js, scope.js)',
    ['pixelkit.css', 'glyphs.js', 'pixelkit.js', 'gifonce.js', 'scope.js'].every((f) => read('frontend/command.html').indexOf('"' + f + '"') > 0) && !!w.PixelKit && !!w.StructsScope && !!w.StructsGlyphs && !!w.GifOnce);
  dom.window.close();
}
{
  const dom = await load('?fixture=system#/lab');
  const w = dom.window, d = w.document;
  await until(() => d.querySelector('#cmd-native-lab iframe.rg-telemetry')?.contentDocument?.querySelector('.ob'));
  check('Lab has its own tool tabs and active workspace', [...d.querySelectorAll('#cmd-tabs [role=tab]')].map(n => n.dataset.tab).join(',') === 'growth,signing,health,network,lookup,activity' && d.querySelector('[data-workspace=lab]').getAttribute('aria-current') === 'page');
  for (const [tab, selector] of [['signing', '[data-card=queue]'], ['health', '[data-sys=parts]'], ['activity', '.ord-act']]) {
    w.location.hash = '#/lab/' + tab;
    const content = await until(() => d.querySelector('#cmd-native-lab ' + selector));
    check('Lab ' + tab + ' reuses its native renderer and stays in Lab', !!content && w.location.hash === '#/lab/' + tab && d.querySelector('[data-workspace=lab]').getAttribute('aria-current') === 'page');
  }
  w.location.hash = '#/lab/growth';
  check('returning to Growth restores its telemetry frame', !!await until(() => d.querySelector('#cmd-native-lab iframe.rg-telemetry')));
  dom.window.close();
}
{
  // r24 Phase 7: `?rooms=0` (the old ten-section rail) is gone.
  const dom = await load('?rooms=0#/sitrep');
  const w = dom.window, d = w.document;
  w.localStorage.setItem('structs.command.rooms', '0');
  await until(() => w.Command && d.querySelectorAll('#cmd-rail a[data-workspace]').length === 11, 15000);
  check('?rooms=0 cannot restore the retired room navigation', d.querySelectorAll('#cmd-rail a[data-workspace]').length === 11 && !d.querySelector('#cmd-rail a[data-section]') && w.Command.roomsOn === undefined);
  w.location.hash = '#/armada'; await tick(80);
  check('…#/armada lands on Military › Force', /#\/war\/force$/.test(w.location.hash), w.location.hash);
  dom.window.close();
}
{
  const src = read('frontend/command.js').replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, '');
  check('command.js has no rooms switch and no section decks (roomsOn, curatedLayout, deckName)', !/\broomsOn\b|curatedLayout|deckName|railLink/.test(src));
  check('…and forgets a remembered ?rooms=0', /removeItem\('structs\.command\.rooms'\)/.test(read('frontend/command.js')));
}
{
  // r24 Phase 5: the rooms are command.js's; a room file only draws. No room
  // file changes Command's room or section tables at runtime.
  const files = ['room-now.js', 'room-industry.js', 'room-military.js', 'room-guilds.js', 'sitrep.js', 'system.js'];
  const bad = [];
  for (const f of files) {
    const src = read('frontend/' + f).replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, '');
    if (/\b(ROOMS|SECTIONS|SYSTEM_ROOM)\b/.test(src)) bad.push(f + ': reads ROOMS/SECTIONS');
    if (/\.parts\s*(=(?!=)|\.(push|splice|length\s*=))/.test(src)) bad.push(f + ': writes a room\'s parts');
    if (/defineProperty\([^)]*\b(parts|tabs|label)\b/.test(src)) bad.push(f + ': redefines a table');
    if (/getElementById\('cmd-parts'\)|data-now/.test(src)) bad.push(f + ': works around the shell');
  }
  for (const f of ['room-industry.js', 'room-military.js', 'room-guilds.js']) {
    const src = read('frontend/' + f).replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, '');
    if (/CommandNative\s*(\.\w+|\[[^\]]+\])\s*=(?!=)|\bR\.(war|power|guild|galaxy)\s*=(?!=)/.test(src)) bad.push(f + ': overrides a section native');
    if (!/CommandRoom/.test(src)) bad.push(f + ': not a room native');
  }
  check('no room file mutates Command\'s ROOMS / SECTIONS or a section native at runtime (rooms are command.js\'s)', bad.length === 0, bad.join('; '));
  check('…and the Now tab-row hack is gone (room-now.css)', !/data-now/.test(read('frontend/room-now.css')));
}
{
  const html = read('frontend/board.html');
  check('a framed deck forwards ⇧⌘H (Hold all) to Command with ⌘K, Esc and G then a letter', /var holdAll = \(e\.metaKey \|\| e\.ctrlKey\) && e\.shiftKey && !e\.altKey && k === 'h';/.test(html) && /if \(cmdK \|\| holdAll\)/.test(html));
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
  const pageRoot = new JSDOM(page).window.document.documentElement;
  check('the kit\'s scope (.s) is the document root', pageRoot.lang === 'en' && pageRoot.classList.contains('s'));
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
