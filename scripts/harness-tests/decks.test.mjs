// Decks: your own sections (P6-D; DESIGN §1 rule 4, §2 Deck, §8 Starter decks;
// boards B13 1, 1c, 2a, 2b, 3, 4, 4′; CODEMAP §1.13, D7, R4).
//
//   bash scripts/make_harness.sh && node scripts/harness-tests/decks.test.mjs
//
// The world is `?fixture=decks` (scripts/make_harness.sh, P6-D block): Vesk ·
// 1-195 with the deck Night shift (Overnight · Economy, 8 cards) as terminal.rs
// stores it (`title`, `tabs`, each card's `tab`), the share / revoke / import
// commands of matrix/decks.rs, and terminal_deck_migrate (R4).
import { JSDOM } from 'jsdom';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';
import { existsSync } from 'node:fs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const harness = resolve(repo, 'frontend', '_harness_command.html');
if (!existsSync(harness)) { console.error('missing frontend/_harness_command.html — run: bash scripts/make_harness.sh'); process.exit(2); }

let failures = 0;
function check(name, ok, detail) {
  console.log((ok ? '  ok ' : 'FAIL ') + name + (ok || detail == null ? '' : ' — ' + detail));
  if (!ok) failures++;
}
async function until(fn, ms = 15000) {
  const t0 = Date.now();
  for (;;) { let v = null; try { v = fn(); } catch (e) { v = null; } if (v) return v; if (Date.now() - t0 > ms) return null; await new Promise((r) => setTimeout(r, 25)); }
}
const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));
const fold = (s) => String(s || '').replace(/[\s ]+/g, ' ').trim();
const words = (n) => fold(n && n.textContent);
const said = (n) => words(n).replace(/^✓\s*/, '✓ ');

function memStorage(w) {
  const mem = new Map();
  Object.defineProperty(w, 'localStorage', { configurable: true, value: {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => { mem.set(k, String(v)); },
    removeItem: (k) => { mem.delete(k); }, clear: () => mem.clear(),
  } });
}
export function load(query, extra = {}) {
  return JSDOM.fromFile(harness, {
    url: pathToFileURL(harness).href + query, runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true,
    beforeParse(w) {
      memStorage(w);
      w.focus = () => {};
      if (extra.room) w.__SEAT_ROOM__ = extra.room;
      if (extra.before) extra.before(w);
      const desc = Object.getOwnPropertyDescriptor(w.HTMLIFrameElement.prototype, 'src');
      Object.defineProperty(w.HTMLIFrameElement.prototype, 'src', {
        configurable: true, get: desc.get,
        set(v) {
          desc.set.call(this, v);
          const fw = this.contentWindow;
          if (!fw) return;
          memStorage(fw);
          fw.focus = () => {};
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
    },
  });
}
const calls = (w, cmd) => w.__HARNESS_CALLS__.filter((c) => c.cmd === cmd);
const key = (w, target, k, o = {}) => target.dispatchEvent(new w.KeyboardEvent('keydown', Object.assign({ key: k, bubbles: true, cancelable: true }, o)));

if (process.argv[1] && process.argv[1].endsWith("decks.test.mjs")) {
console.log("— My decks: Night shift (B13:1)");
let dom = await load('?fixture=decks#/deck/Night-shift');
let w = dom.window, d = w.document;
await until(() => w.Command && d.querySelector('#dk-head h1') && words(d.querySelector('#cmd-rail')).includes('Night shift'), 20000);
const H = w.__HARNESS_DECKS__;
check('R4: Command migrates the Terminal\'s workspaces to decks once at boot', calls(w, 'terminal_deck_migrate').length === 1, calls(w, 'terminal_deck_migrate').length);
const rail = d.getElementById('cmd-rail');
const deckLink = [...rail.querySelectorAll('a[data-deck]')].find((a) => a.getAttribute('data-deck') === 'Night-shift');
check('the rail names the deck by its title, under My decks', deckLink && words(deckLink) === 'Night shift' && deckLink.getAttribute('aria-current') === 'page', deckLink && words(deckLink));
const head = () => d.getElementById('dk-head');
check('the head: H1 Night shift · yours · 2 tabs · 8 cards · Add card · Share · ⋯ (B13:1)',
  words(head().querySelector('h1')) === 'Night shift' && words(head().querySelector('[data-deck-meta]')) === 'yours · 2 tabs · 8 cards'
  && !!head().querySelector('[data-act="deck-add-card"]') && !!head().querySelector('[data-act="deck-share"]') && head().querySelector('[data-act="deck-more"]').getAttribute('aria-label') === 'Night shift, more',
  words(head()));
const tabs = () => [...d.querySelectorAll('#cmd-tabs [role="tab"]')];
check('the deck\'s tabs are its own (Overnight · Economy), then + Tab', tabs().map((t) => t.textContent).join('|') === 'Overnight|Economy' && !!d.querySelector('#cmd-tabs [data-act="deck-tab-add"]'), tabs().map((t) => t.textContent).join('|'));
check('the window bar and title name the deck', words(d.getElementById('cmd-title')) === 'Command · Night shift');
const frame = () => d.getElementById('cmd-deck');
const vOver = w.StructsDecks.vname('Night-shift', 'overnight'), vEco = w.StructsDecks.vname('Night-shift', 'economy');
check('a tab is a deck frame on a short handle Command answers (the Terminal reads ws as 40 plain characters)', frame().getAttribute('src').endsWith('ws=' + vOver) && /^dk-\d+$/.test(vOver), frame().getAttribute('src'));
const fT = () => { try { return frame().contentWindow.Board.Terminal; } catch (e) { return null; } };
await until(() => fT() && fT().state && fT().state.layout && fT().state.layout.cards && fT().state.layout.cards.length === 6, 20000);
check('Overnight shows its six cards', fT() && fT().state.layout.cards.length === 6, fT() && fT().state.layout && fT().state.layout.cards.map((c) => c.id).join(','));
// The route: a tab's save merges back into the deck; the other tab is untouched.
let got = await w.Command.route('terminal_layout_get', { workspace: vEco });
check('route: Economy\'s layout is its two cards', got.cards.map((c) => c.id).join(',') === 'market-1,provider-1', got.cards.map((c) => c.id).join(','));
await w.Command.route('terminal_layout_set', { workspace: vEco, layout: { version: 99, cards: [got.cards[0]] } });
let st = H.store['Night-shift'];
check('route: a tab\'s save replaces that tab only, keeps the deck\'s title and tabs, and tags each card', st.cards.length === 7 && st.title === 'Night shift' && st.tabs.length === 2
  && st.cards.filter((c) => c.tab === 'overnight').length === 6 && st.cards.filter((c) => c.tab === 'economy').map((c) => c.id).join() === 'market-1', JSON.stringify(st.cards.map((c) => c.id + ':' + c.tab)));
check('route: a tab\'s card pops out from the deck itself', await w.Command.route('open_terminal_card', { workspace: vOver, cardId: 'energy-1' }).then(() => calls(w, 'open_terminal_card').some((c) => c.args.workspace === 'Night-shift'), () => false));
tabs()[1].click();
await until(() => fT() && fT().state && fT().state.ws === vEco, 10000);
check('Economy switches the frame to that tab', fT() && fT().state.ws === vEco && tabs()[1].getAttribute('aria-selected') === 'true', fT() && fT().state.ws);
d.querySelector('#cmd-tabs [data-act="deck-tab-add"]').click();
await until(() => H.store['Night-shift'].tabs.length === 3);
check('+ Tab adds Tab 3 and opens it', H.store['Night-shift'].tabs[2].label === 'Tab 3' && tabs().length === 3 && tabs()[2].getAttribute('aria-selected') === 'true', JSON.stringify(H.store['Night-shift'].tabs));
// Deck ⋯ → Pop out deck (B13:1c)
head().querySelector('[data-act="deck-more"]').click();
let menu = head().querySelector('[role="menu"]');
check('the deck\'s ⋯ is a menu: Pop out deck · Delete deck', menu && [...menu.querySelectorAll('[role=menuitem]')].map((b) => b.textContent).join('|') === 'Pop out deck|Delete deck');
menu.querySelector('[data-menu="popout"]').click();
await tick(50);
check('Pop out deck opens the deck window (open_deck_window)', calls(w, 'open_deck_window').some((c) => c.args.name === 'Night-shift'));

// ══════════════════════════════════════════════════════════════════════════
console.log('— + New deck: from a starter (B13:2a → 2b)');
d.getElementById('cmd-new-deck').click();
const tk = () => d.querySelector('#dk-tk section[data-ticket]');
await until(() => tk() && tk().querySelector('[data-plan]'));
check('the New deck Ticket opens above the tabs, as Vesk', words(tk().querySelector('h2')) === 'New deck' && /as Vesk · 1-195/.test(words(tk().querySelector('.pnl-h'))), words(tk() && tk().querySelector('.pnl-h')));
const radioWords = [...tk().querySelectorAll('[role=radiogroup] [role=radio]')].map((r) => r.textContent);
check('Start from: Blank and the five starters (DESIGN §8)', radioWords.join('|') === 'Blank|Power trader|Guild officer|Replicant operator|Hasher|Raid leader', radioWords.join('|'));
const pt = tk().querySelector('[role=radio][data-value="power-trader"]');
check('each starter is described by its four cards', pt && pt.getAttribute('aria-checked') === 'true' && d.getElementById(pt.getAttribute('aria-describedby')).textContent === 'Power, Market, Your agreements, Signing');
const plan = () => tk() && tk().querySelector('[data-plan]');
check('the plan: Create deck · Power trader ↵ (decks are local: Enter)', words(plan()) === 'Create deck · Power trader Enter' && plan().getAttribute('data-key') === 'enter', words(plan()));
check('Signs · none', /Signs\s*none/.test(words(tk().querySelector('dl.eff'))), words(tk().querySelector('dl.eff')));
key(w, tk(), 'Enter');
await until(() => H.store['Power-trader'] && /#\/deck\/Power-trader/.test(w.location.hash) && d.querySelector('#dk-res .res'));
st = H.store['Power-trader'];
check('Enter makes the deck from the starter\'s four cards', st && st.title === 'Power trader' && st.cards.map((c) => c.type).join(',') === 'energy,market,book,queue' && st.from && st.from.starter === 'power-trader', JSON.stringify(st));
const res = () => d.querySelector('#dk-res .res');
check('…opens it, in the rail, with ✓ Power trader added to My decks + Undo (B13:2b)', said(res()).startsWith('✓ Power trader added to My decks') && !!res().querySelector('[data-inverse="undo"]')
  && [...rail.querySelectorAll('a[data-deck]')].some((a) => words(a) === 'Power trader'), words(res()));
res().querySelector('[data-inverse="undo"]').click();
await until(() => !H.store['Power-trader']);
check('Undo removes it again', !H.store['Power-trader'] && calls(w, 'terminal_workspace_delete').some((c) => c.args.name === 'Power-trader'));

// ══════════════════════════════════════════════════════════════════════════
console.log('— Copy to My decks is retired (r24 Phase 7)');
// No section is a deck any more, so nothing copies one.
w.location.hash = '#/war';
await until(() => d.querySelector('#cmd-tabs [role="tablist"][aria-label="Military"]'));
check('a room carries no section ⋯', !d.querySelector('#cmd-tabs [data-act="section-more"]'));
w.location.hash = '#/war/incidents';
await until(() => /#\/war\/record$/.test(w.location.hash));
check('…nor does War\'s old Incidents tab, which lands on Record', !d.querySelector('#cmd-tabs [data-act="section-more"]'));
check('StructsDecks has no copySection', typeof w.StructsDecks.copySection === 'undefined');

// The menu itself, on the deck's ⋯ (it was first tested on the section's).
w.location.hash = '#/deck/Night-shift';
await until(() => head() && words(head().querySelector('h1')) === 'Night shift');
{
  /* Left alone, the menu stayed open for good: only a pick or Esc with focus
   * inside it closed it. */
  const sm = head().querySelector('[data-act="deck-more"]');
  const open = () => head().querySelector('[role=menu]');
  const press = (el) => el.dispatchEvent(new w.MouseEvent('pointerdown', { bubbles: true }));
  sm.click();
  check('the deck\'s ⋯ opens its menu', !!open());
  press(d.body);
  check('a press anywhere else puts the menu away', !open() && sm.getAttribute('aria-expanded') === 'false');
  sm.click();
  check('…its own ⋯ opens it again', !!open());
  sm.click();
  check('…and closes it, as a toggle', !open());
  sm.click();
  d.body.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  check('Esc puts it away with focus anywhere', !open());
  sm.click();
  w.dispatchEvent(new w.Event('blur'));
  check('…and so does a click in the deck below, which only takes focus from this window', !open());
  sm.click();
  press(open().querySelector('[role=menuitem]'));
  check('a press on the menu itself leaves it open', !!open());
  d.body.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
}

// ══════════════════════════════════════════════════════════════════════════
console.log('— Share (B13:4 → 4′)');
w.location.hash = '#/deck/Night-shift';
await until(() => words(head().querySelector('h1')) === 'Night shift');
const originalShareInvoke=w.__TAURI__.core.invoke;
w.__TAURI__.core.invoke=(cmd,args)=>cmd==='terminal_layout_get'?Promise.reject('offline'):originalShareInvoke(cmd,args);
await w.StructsDecks.share('Night-shift');
check('failed layout read shows a retry instead of an empty share review', !!d.querySelector('.dk-share-error') && !d.querySelector('#dk-share-code') && /Nothing has been shared/.test(words(d.querySelector('.dk-share-error'))));
w.__TAURI__.core.invoke=originalShareInvoke;
d.querySelector('.dk-share-error button').click();
await until(() => tk() && words(tk().querySelector('h2')) === 'Share Night shift');
const code = tk().querySelector('#dk-share-code');
const codeText = code && code.value.replace(/^DECK /, '');
check('Code: a short code, read only, focused (DECK XXXX-XXXX-XXXX)', code && code.readOnly && /^DECK [2-9A-Z]{4}-[2-9A-Z]{4}-[2-9A-Z]{4}$/.test(code.value) && d.activeElement === code, code && code.value);
let resolveCopy, copiedText;
Object.defineProperty(w.navigator,'clipboard',{configurable:true,value:{writeText:text=>{copiedText=text;return new Promise(resolve=>{resolveCopy=resolve;});}}});
const copyButton=tk().querySelector('[data-act=copy-code]');copyButton.click();await tick();
check('copy remains pending until clipboard confirms', copyButton.disabled && /Copying/.test(words(tk().querySelector('.dk-copy-status'))) && copiedText===code.value);
resolveCopy();await tick();
check('copy success distinguishes unposted code', !copyButton.disabled && /Code copied.*does not publish/.test(words(tk().querySelector('.dk-copy-status'))));
w.navigator.clipboard.writeText=()=>Promise.reject('denied');copyButton.click();await tick();
check('copy refusal keeps code selectable and permits retry', !copyButton.disabled && /Could not copy/.test(words(tk().querySelector('.dk-copy-status'))) && d.activeElement===code);
const fx = words(tk().querySelector('.col'));
const NS = H.store['Night-shift'];
check('Tabs · Cards · Named subjects read rows', /Tabs\s*Overnight · Economy · Tab 3/.test(fx) && new RegExp('Cards\\s*' + NS.cards.length + ', with their settings').test(fx) && /Named subjects\s*1-2207/.test(fx), fx);
const seatR = () => [...tk().querySelectorAll('[role=radiogroup]')][0];
const holdCk = () => tk().querySelector('[data-act="can-hold"]');
check('Seat: Opener\'s seat (checked) · Vesk\'s seat; Can hold is off and unavailable', [...seatR().querySelectorAll('[role=radio]')].map((r) => r.textContent).join('|') === 'Opener’s seat|Vesk’s seat'
  && seatR().querySelector('[aria-checked=true]').textContent === 'Opener’s seat' && holdCk().getAttribute('aria-checked') === 'false' && holdCk().getAttribute('aria-disabled') === 'true');
check('Can hold names its one right', words(holdCk().parentNode) === 'Can hold Vesk’s Orders');
// Post in Orbital Hydro: a plain post (Enter).
[...tk().querySelectorAll('[role=radio][data-value]')].find((r) => r.getAttribute('data-value') === '!orbital-hydro:h').click();
await tick(30);
check('Post in Orbital Hydro: Post DECK … to Orbital Hydro ↵', words(plan()) === 'Post DECK ' + codeText + ' · to Orbital Hydro Enter' && plan().getAttribute('data-key') === 'enter', words(plan()));
// Vesk's seat + Can hold → Direct only, ⌘↵.
seatR().querySelector('[data-value="owner"]').click();
await tick(30);
check('Vesk\'s seat describes the cards that keep reading Vesk', /keep reading Vesk, read only/.test(d.getElementById(seatR().querySelector('[data-value="owner"]').getAttribute('aria-describedby')).textContent));
holdCk().click();
await tick(30);
const postOpts = [...tk().querySelectorAll('[role=radio][data-value]')].filter((r) => r.closest('[role=radiogroup]') !== seatR()).map((r) => r.textContent);
check('Can hold posts Direct only', postOpts.join('|') === 'Direct ▸' && !!tk().querySelector('#dk-share-to'), postOpts.join('|'));
const to = tk().querySelector('#dk-share-to');
to.value = '1-311';
to.dispatchEvent(new w.Event('input', { bubbles: true }));
await tick(30);
check('the plan names the grant and signs with ⌘↵: Post DECK … · can stand down Vesk\'s Orders · to 1-311 ⌘↵', words(plan()) === 'Post DECK ' + codeText + ' · can stand down Vesk’s Orders · to 1-311 Cmd Enter' && plan().getAttribute('data-key') === 'cmd-enter', words(plan()));
key(w, tk(), 'Enter');
await tick(60);
check('Enter does not post a grant', !calls(w, 'mcp_deck_share').length);
const reviewedVersion=H.store['Night-shift'].version;
H.store['Night-shift'].version=(reviewedVersion || 0)+1;
let refusedSnapshot;
const snapshotInvoke=w.__TAURI__.core.invoke;
w.__TAURI__.core.invoke=(cmd,args)=>{
  if(cmd==='mcp_deck_share') { refusedSnapshot=args.expected_layout; return Promise.reject('Deck changed since review. Refresh the layout review before sharing.'); }
  return snapshotInvoke(cmd,args);
};
key(w, tk(), 'Enter', {metaKey:true});
await until(()=>tk().querySelector('[role=alert]'));
check('changed layout refusal preserves reviewed snapshot and recipient', refusedSnapshot.version===reviewedVersion && tk().querySelector('#dk-share-to').value==='1-311' && /changed since review/.test(words(tk().querySelector('[role=alert]'))));
w.__TAURI__.core.invoke=snapshotInvoke;
tk().querySelector('[data-act=refresh-share-layout]').click();
await until(()=>tk() && !tk().querySelector('[role=alert]') && tk().querySelector('#dk-share-to'));
check('refresh review preserves recipient, seat, hold choice and code', tk().querySelector('#dk-share-to').value==='1-311' && seatR().querySelector('[data-value=owner]').getAttribute('aria-checked')==='true' && holdCk().getAttribute('aria-checked')==='true' && tk().querySelector('#dk-share-code').value==='DECK '+codeText);
key(w, tk(), 'Enter', { metaKey: true });
await until(() => calls(w, 'mcp_deck_share').length && d.querySelector('#dk-res .res'));
const sh = calls(w, 'mcp_deck_share')[0].args;
check('⌘↵ shares: {deck, to, seat owner, can_hold, the code shown}', sh.deck === 'Night-shift' && sh.to === '1-311' && sh.seat === 'owner' && sh.can_hold === true && sh.code === codeText, JSON.stringify(sh));
check('share sends the newly reviewed layout snapshot', sh.expected_layout.version===H.store['Night-shift'].version && JSON.stringify(sh.expected_layout.cards)===JSON.stringify(H.store['Night-shift'].cards));
check('4′: ✓ Posted DECK … to Orrin · Direct · Vesk\'s seat · can hold', said(res()).startsWith('✓ Posted DECK ' + codeText + ' to Orrin · Direct · Vesk’s seat · can hold'), words(res()));
const pm = res().querySelector('[data-act="posted-more"]');
check('…with ⋯ and no Undo (only ▲ Revoke code returns a grant)', pm && pm.getAttribute('aria-label') === 'Posted DECK ' + codeText + ', more' && !res().querySelector('[data-inverse]'));
pm.click();
menu = res().querySelector('[role=menu]');
check('⋯: Share · ── · ▲ Revoke code (press and hold)', menu && [...menu.children].map((c) => c.getAttribute('role') === 'separator' ? '──' : c.getAttribute('data-menu')).join('|') === 'share|──|revoke'
  && menu.querySelector('[data-menu="revoke"]').classList.contains('dz') && words(menu.querySelector('[data-menu="revoke"]')).startsWith('Revoke code'), menu && words(menu));
await w.StructsDecks.revoke(codeText);
check('▲ Revoke code revokes it and says the right is gone', calls(w, 'mcp_deck_revoke').some((c) => c.args.code === codeText) && /Revoked DECK .* · the hold right is gone/.test(words(res())), words(res()));

// ══════════════════════════════════════════════════════════════════════════
console.log('— Starters replace the presets (DESIGN §8)');
const T2 = fT();
check('the Terminal\'s PRESET words are the five starters', T2 && Object.keys(T2.PRESETS).join(',') === 'power-trader,guild-officer,replicant-operator,hasher,raid-leader', T2 && Object.keys(T2.PRESETS).join(','));
const pl = T2 && T2.presetLayout('trader');
check('an old preset word opens its starter (PRESET trader → Power trader)', pl && pl.cards.map((c) => c.type).join(',') === 'energy,market,book,queue', pl && JSON.stringify(pl.cards));
check('codes read back however typed', w.StructsDecks.parseCode('deck 7q4m k2xa 9tbe') === '7Q4M-K2XA-9TBE' && w.StructsDecks.parseCode('7Q4M-K2XA-9TB0') === null);

// ══════════════════════════════════════════════════════════════════════════
console.log('— Escaping');
dom.window.close();
dom = await load('?fixture=decks#/deck/Night-shift', { before(win) { win.__P6D_HOSTILE__ = 1; } });
w = dom.window; d = w.document;
await until(() => w.__HARNESS_DECKS__ && w.Command);
w.__HARNESS_DECKS__.store['Night-shift'].title = '<img src=x onerror="window.__PWN__=1">Rogue';
w.dispatchEvent(new w.Event('hashchange'));
await w.StructsDecks.loadMetas(['Night-shift']);
w.dispatchEvent(new w.Event('hashchange'));
await until(() => /Rogue/.test(words(d.getElementById('dk-head'))));
await tick(80);
check('a deck title is text everywhere (head, rail, bar)', !w.__PWN__ && !d.querySelector('#dk-head img, #cmd-rail img[src="x"]') && words(d.querySelector('#dk-head h1')).startsWith('<img'), words(d.querySelector('#dk-head h1')));
dom.window.close();

// A native section hides the deck frame; the deck's paint must not show it again
// (System and Guild once drew a deck's cards beside themselves). Since r24 Phase 7
// only My decks are decks. Judged by the
// stylesheets: some display:none rule must match the frame (not jsdom's display).
console.log('\n— a native section after a deck hides the deck frame');
{
  const hiddenByCss = (win, node) => {
    for (const sh of win.document.styleSheets) {
      let rules; try { rules = sh.cssRules; } catch (e) { continue; }
      for (const r of rules || []) {
        if (!r.selectorText || !r.style || r.style.getPropertyValue('display') !== 'none') continue;
        try { if (node.matches(r.selectorText)) return true; } catch (e) { /* selector jsdom can't parse */ }
      }
    }
    return false;
  };
  dom = await load('?fixture=system#/deck/main');
  w = dom.window; d = w.document;
  const fr = await until(() => d.getElementById('cmd-deck'), 15000);
  check('a deck of yours (main) shows the deck frame', !!fr && !hiddenByCss(w, fr), fr && fr.className);
  w.location.hash = '#/system';
  await until(() => { const n = d.getElementById('cmd-native-system'); return n && !n.classList.contains('hidden'); }, 15000);
  w.dispatchEvent(new w.Event('hashchange'));   // another render: the deck's paint runs again
  await tick(200);
  check('System (native): the deck frame is hidden by a display:none rule', hiddenByCss(w, fr), fr.className);
  w.location.hash = '#/deck/main';
  await until(() => !hiddenByCss(w, fr), 15000);
  check('back to the deck: the frame shows again', !hiddenByCss(w, fr), fr.className);
  dom.window.close();
}

console.log(failures ? `\n${failures} FAILED` : '\nall ok');
process.exit(failures ? 1 : 0);
}
