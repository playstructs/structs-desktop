// Chat cards (chat-cards.js): the chip under a message and the card it opens into, for every kind a conversation
// draws, on the `cards_scene` room of scripts/console-fixtures/messages.js (its `/* cards */` block).
import { readFileSync } from 'node:fs';
import { boot, calls, go, settle, check, done } from './_sx.mjs';

const HS = 'matrix.oh.test', rid = n => '!' + n + ':' + HS, enc = encodeURIComponent;
const room = (name, tail) => '#comms/0-1/' + enc(rid(name)) + (tail || '');
/* The conversation component itself (ConsoleMessages.conversation), drawn on the scene room: the chips do not depend
   on which window lays the conversation out. */
async function draw(w, name) {
  const M = w.ConsoleMessages, d = w.document;
  /* The Console sends #comms to the Messages window; a quiet room stands in so nothing redraws over the tickets. */
  if (!w.__quiet) { w.__quiet = true; w.Shell.register('armada', { title: 'Armada', render() {} }); await go(w, '#armada'); }
  if (w.__conv) { w.__conv.destroy(); d.getElementById('cc-host').remove(); }
  await M.load('0-1');
  const host = d.createElement('div'); host.id = 'cc-host'; d.body.append(host);
  const room = M.hub.rooms.find(r => r.room_id === rid(name || 'cards'));
  w.__navs = [];
  w.__conv = M.conversation({ target: { room }, alive: () => true, nav: h => w.__navs.push(h) });
  host.append(w.__conv.node);
  await settle(w, 400);
  return w;
}
async function open(fix = {}) {
  const w = await boot({ hash: '#comms', rooms: ['messages'], fixtures: ['messages'], extra: ['frontend/console/chat-cards.js', 'frontend/console/dossier.js', 'frontend/console/objects.js'], fix: Object.assign({ cards_scene: true }, fix) });
  return draw(w);
}
const again = async w => { w.ChatCards._memo.clear(); return draw(w); };
const act = (root, label) => [...root.querySelectorAll('a')].find(a => a.textContent.trim() === label);
/* A chip's verb by the plan it names (its accessible name): the button itself shows the plan's first word. */
const vb = (root, label) => [...root.querySelectorAll('.cc-chip .cc-verb')].find(a => a.getAttribute('aria-label') === label || (label.endsWith('…') && a.getAttribute('aria-label').startsWith(label.slice(0, -1))));
const click = async (w, node, ms) => { node.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true })); await settle(w, ms || 80); };
const last = (w, cmd) => calls(w, cmd).pop();
const ev = (d, id) => d.querySelector('[data-event="$' + id + '"]');
const unitIn = (d, id, ref) => ev(d, id) && ev(d, id).querySelector(ref ? '[data-ref="' + ref + '"]' : '.cc-unit');
const words = n => (n ? n.textContent.replace(/\s+/g, ' ') : '');
const fl = w => [...w.document.querySelectorAll('.sx-float')];
const src = readFileSync(new URL('../../frontend/console/chat-cards.js', import.meta.url), 'utf8');

/* ── Chips: one per new object, at most three, the art, the name whole, one reading, one verb, the menu door ── */
{
  const w = await open();
  const d = w.document;
  const planet = unitIn(d, 'k1', '2-6100');
  check('a planet named in a message is a chip under it', !!planet && planet.classList.contains('cc-unit') && !!planet.querySelector('.cc-chip'), words(ev(d, 'k1')));
  check('…said by its owner\'s name when it has none of its own, the noun kept (LORRAINE-HAMILTON\'S PLANET — a possessive alone reads as cut off), the kind not said again under it (FLEET AWAY), the id beside it', /^LORRAINE-HAMILTON'S PLANET\s*2-6100$/.test(words(planet.querySelector('.cc-title'))) && /^FLEET AWAY$/.test(words(planet.querySelector('.cc-read'))), words(planet));
  check('…the name is never cut: it wraps between words', !planet.querySelector('.cc-name.el') && planet.querySelector('.cc-name').title.length > 0);
  check('a raided guild-mate\'s planet reads WHY it is open (FLEET AWAY), not its shield', /FLEET AWAY/.test(words(planet)) && !/SHIELD 62/.test(words(planet.querySelector('.cc-chip'))), words(planet));
  check('…its art is the HUD\'s shield symbol, open to a raid (vulnerable), ours', !!planet.querySelector('.cc-shield img[src*="shield_vulnerable_player"]'));
  check('…one verb: WATCH (the map), and the more door', !!act(planet, 'WATCH') && !!planet.querySelector('[aria-label^="More for LORRAINE-HAMILTON"]') && planet.querySelectorAll('.cc-chip .sui-screen-btn').length === 1);
  check('no MOVE FLEET HERE anywhere: a planet holds one visiting fleet (the raider\'s)', !/MOVE FLEET HERE/.test(src) && !/MOVE FLEET HERE/.test(words(d.body)));
  check('an object already on screen gets no second chip (the 8 messages above)', !unitIn(d, 'k3') && /Still on 2-6100/.test(words(ev(d, 'k3'))));
  const pdc = unitIn(d, 'k4', '5-3311');
  check('a bare-id message is said by its chip alone: the body is not drawn', !!pdc && !/^\s*5-3311\s*$/m.test([...ev(d, 'k4').querySelectorAll('.sx-body-text')].map(n => n.textContent).join('\n')), words(ev(d, 'k4')));
  check('a struct: its 24-letter type name whole, on its ambit tile, its sprite, its health as pips', /PLANETARY DEFENSE CANNON/.test(words(pdc)) && !!pdc.querySelector('img[src*="tiles/land/land-2-2-middle-middle.png"]') && !!pdc.querySelector('img[src*="structs/pdc/pdc-struct-base.png"]') && pdc.querySelector('.cc-pips').getAttribute('aria-label') === 'Health 1 of 3' && pdc.querySelectorAll('.cc-pip.cc-on').length === 1, words(pdc));
  check('…a rival\'s struct is ringed red and its chip is red', !!pdc.querySelector('img[src*="focus/focus-enemy.png"]') && pdc.querySelector('.cc-chip').classList.contains('cc-them'));
  const five = [...ev(d, 'k5').querySelectorAll('.cc-unit')].map(u => u.dataset.ref);
  check('at most three chips a message, in the order named', five.join(' ') === '9-172 1-88 0-44', five.join(' '));
  const fleet = unitIn(d, 'k5', '9-172'), kes = unitIn(d, 'k5', '1-88'), guild = unitIn(d, 'k5', '0-44');
  check('a fleet is its owner\'s (LORRAINE-HAMILTON\'S FLEET — the name says the kind, so the reading does not), and where it is', /^LORRAINE-HAMILTON'S FLEET\s*9-172$/.test(words(fleet.querySelector('.cc-title'))) && /^AWAY AT /.test(words(fleet.querySelector('.cc-read'))) && !!act(fleet, 'VIEW'), words(fleet));
  check('a rival: his portrait, what the grudge counts (ATTACKED YOU 3 TIMES), red; r5 R5-6: one worded act like its neighbours, MESSAGE KESTREL (no bare icons)', /KESTREL/.test(words(kes)) && /ATTACKED YOU 3 TIMES/.test(words(kes)) && kes.querySelector('.cc-chip').classList.contains('cc-them') && !kes.querySelector('.cc-chip .sx-planet-door') && !kes.querySelector('.cc-chip .cc-doors .door') && !!kes.querySelector('.cc-chip .cc-verb[aria-label="MESSAGE KESTREL"]'), words(kes));
  check('a guild named in Hangul is drawn whole, its id as the hint (#24), its tag and members on the reading', /우주상사/.test(words(guild)) && /0-44/.test(words(guild.querySelector('.cc-title'))) && /^GUILD · \[WJ\] · 1,204 MEMBERS$/.test(words(guild.querySelector('.cc-read'))), words(guild));
  check('ids inside a sentence stay plain text: no chip is put in the prose', /Watch 9-172, 1-88, 0-44 and 2-22432\./.test(words(ev(d, 'k5'))) && !ev(d, 'k5').querySelector('.sx-body-text .cc-unit'));

  /* The more menu: the readings, when they were read, COPY ID, the other acts. */
  await click(w, planet.querySelector('[aria-label^="More for LORRAINE-HAMILTON"]'));
  const more = words(unitIn(d, 'k1', '2-6100').querySelector('.cc-more'));
  check('the more menu holds the readings and the other acts', /SHIELD62/.test(more) && /COPY ID/.test(more) && /OPEN LORRAINE-HAMILTON.S PLANET/.test(more) && /ROOM/.test(more) && /PING ABOUT IT/.test(more), more);

  /* The card: the chip opened in place. */
  await click(w, unitIn(d, 'k1', '2-6100').querySelector('.cc-main'), 120);
  const card = unitIn(d, 'k1', '2-6100').querySelector('.cc-card');
  check('pressing the chip opens it in place into the card, with a fold-back door', !!card && !!card.querySelector('[aria-label$="back to the row"]') && !unitIn(d, 'k1', '2-6100').querySelector('.cc-chip'));
  check('…the face-off: the raider and his hulls ringed red, against the planet and why it is open', /KESTREL/.test(words(card.querySelector('.cc-band'))) && card.querySelectorAll('.cc-band img[src*="focus-enemy"]').length >= 2 && !!card.querySelector('.cc-band [aria-label="FLEET AWAY"]'), words(card));
  check('r2 N12: RAIDING is said once: the swords alone between the sides, the alert line under them says it with its clock', (words(card).match(/RAIDING/g) || []).length === 1 && card.querySelector('.cc-faceoff .cc-mid').getAttribute('aria-label') === 'raiding', words(card));
  check('…the alert line is theirs, red: KESTREL RAIDING · PROOF IN 1:20 (a clock, in glyphs the pixel face draws)', card.querySelector('.cc-alert').dataset.alert === 'destructive' && /KESTREL RAIDING · PROOF IN 1:20/.test(words(card.querySelector('.cc-alert'))), words(card.querySelector('.cc-alert')));
  check('…the face-off is one row: the raider\'s stills at 32, the band marked to keep its three columns (#3)', card.querySelector('.cc-band').classList.contains('cc-faceoff') && [...card.querySelectorAll('.cc-faceoff .cc-tile')].every(t => t.style.width === '32px'));
  check('…a guild-mate\'s planet under raid offers RALLY only when no rally covers it (this one is covered)', !card.querySelector('[data-act="rally"]'));
  check('…the readings: why, ore at stake, the shield neutral', /FLEET AWAY/.test(words(card)) && /418g ORE AT STAKE/.test(words(card)) && card.querySelector('[aria-label="SHIELD 62"] .sui-text-label').className === 'sui-text-label', words(card));
  check('…labelled panel buttons (never the red offence glow) and one plan button: verb over what it says', [...card.querySelectorAll('.cc-pb-label')].map(n => n.textContent).join(' ') === 'OPEN ROOM PING' && !card.querySelector('.sui-mod-active-offense') && /^WATCH$/.test(card.querySelector('.cc-plan .cc-plan-verb').textContent) && /LORRAINE-HAMILTON.S PLANET/.test(card.querySelector('.cc-plan .cc-plan-rest').textContent.replace(/\u00a0/g, ' ')), words(card.querySelector('.cc-actrow')));
  check('the open card outlives a redraw of the conversation', (w.__EMIT__('matrix::typing', { guild_id: '0-1', room_id: rid('cards'), names: ['Ilex'] }), await settle(w, 60), !!unitIn(d, 'k1', '2-6100').querySelector('.cc-card')));
  await click(w, unitIn(d, 'k1', '2-6100').querySelector('[aria-label$="back to the row"]'));
  check('…and folds back to the chip', !!unitIn(d, 'k1', '2-6100').querySelector('.cc-chip'));

  /* A fleet's card: its hulls, each with its pips and its id; a hull still building says so. */
  await click(w, fleet.querySelector('.cc-main'), 150);
  const fc = unitIn(d, 'k5', '9-172').querySelector('.cc-card');
  check('a fleet opens into its hulls, each a still with pips, named by its type (r5 R5-7: names, not ids; the id on its title)', !!fc && fc.querySelectorAll('.cc-hull').length === 4 && /CMD SHIP/.test(words(fc)) && !/5-1720/.test(words(fc)) && /5-1720/.test(fc.querySelector('.cc-hull').title) && /BUILDING/.test(words(fc)) && !/5-2210/.test(words(fc)) && last(w, 'mcp_raid_state').args.fleetId === '9-172', words(fc));
  check('…CMD SHIP ONLINE, read from its own hull', /CMD SHIP ONLINE/.test(words(fc)));
  check('…a 24-letter hull keeps its name on its tile\'s title', !!fc.querySelector('[aria-label="HIGH ALTITUDE INTERCEPTOR"]'));

  /* A player's card: the acts by relationship. */
  await click(w, kes.querySelector('.cc-main'), 150);
  const kc = unitIn(d, 'k5', '1-88').querySelector('.cc-card');
  { const rally = [...d.querySelectorAll('.cc-unit[data-kind="rally"] .cc-chip .cc-name')][0];
    check('r7 R7-6: a closed chip\'s title glues its "·" to the word after it (the dot pass hides it at a line start)', !rally || (!!rally.querySelector('.cc-glue > .cc-dot') && ![...rally.querySelectorAll('.cc-w')].some(w => w.textContent === '\u00b7')), rally && rally.innerHTML.slice(0, 200)); }
  { const call = d.querySelector('.cc-unit[data-kind="work"] .cc-chip');
    check('r7 R7-2 / R6-8: the call says its proof and its object by name, never a bare id beside the name', !!call && !/MINE 5-301|PROOF 9-172/.test(call.textContent), call && call.textContent); }
  { const head = kc.querySelector(':scope > .cc-head'), chipRow = '.cc-row > .cc-tile + .cc-main + .cc-acts > .cc-slot + .cc-door';
    check('chat r2 A5: an opened card is its chip grown: the same row heads it (art 40 · name · id · the fold door in the verb slot · the menu door where the chip had it), the body under it; a portrait drawn once (in the head, never again in the body)', !!head && head.classList.contains('cc-row') && !!kc.querySelector(chipRow) && head.querySelector('.cc-tile').style.width === '40px' && head.querySelector('.cc-slot > [aria-expanded="true"]') && head.querySelector('.cc-title .cc-id').textContent === '1-88' && !kc.querySelector('.cc-body .pp, .cc-body .cc-tile.cc-face'), head && head.innerHTML.slice(0, 400)); }
  check('chat r2 A1: a row\'s dots are glued to the word after them; in the Console its one step (a word wider than its column) is measured and taken by every row in the view together; C · Focus: the Messages window never steps a row down', !!kc.querySelector('.cc-head .cc-glue > .cc-dot') && /function fitRows\(\)/.test(src) && /c\.classList\.add\('cc-row-small'\)/.test(src) && !/cc-row-small/.test(readFileSync(new URL('../../frontend/console/kit.css', import.meta.url), 'utf8').split('/* ── Messages window')[1]) && !/regroupHeads|cc-tight|cc-head-notile/.test(src) && typeof w.ChatCards.fitDown === 'function');
  check('r3 R3-14: the card\'s act is SEND ALPHA, as in ACTIONS', [...kc.querySelectorAll('.cc-pb-label')].some(l => l.textContent === 'SEND ALPHA'), words(kc));
  check('a rival\'s card: ATTACKS ON YOU 3 · SINCE, MESSAGE, SEND, no INVITE for a rival (#16), MAP · his home by name (#14)', /ATTACKS ON YOU3 · SINCE 30 D/.test(words(kc)) && !!kc.querySelector('[data-act="send"]') && !kc.querySelector('[data-act="invite"]') && /^MAP$/.test(kc.querySelector('.cc-plan-verb').textContent) && kc.querySelector('.cc-plan-rest').textContent.replace(/\u00a0/g, ' ') === 'ASHFALL', words(kc));
  check('…HOME is the planet\'s name with its id quiet beside it, and OPEN in teal while his home is open (players #13)', /HOMEASHFALL2-8812RAIDABLE/.test(words(kc)) && ![...kc.querySelectorAll('.cc-lv .sui-text-primary')].some(n => n.textContent === 'RAIDABLE') /* r7 R7-12: a rival's state plain, never our teal */, words(kc));
}

/* ── chat r2 A: one chip grammar — the same row for every kind, one-word verbs in one slot, every id a row ── */
{
  const w = await open(), d = w.document;
  const chips = [...d.querySelectorAll('.cc-chip')];
  check('chat r2 A1: every chip is the one row: art · words (name over ONE reading line) · the verb slot · the menu door, in that order', chips.length >= 8 && chips.every(c => c.classList.contains('cc-row') && c.children[0].classList.contains('cc-tile') && c.children[1].classList.contains('cc-main') && c.lastElementChild.classList.contains('cc-acts') && c.lastElementChild.firstElementChild.classList.contains('cc-slot') && c.querySelectorAll('.cc-main > .cc-read').length <= 1), chips.map(c => [...c.children].map(k => k.className).join('/')).find(x => !/cc-tile\/cc-main\/cc-acts/.test(x)));
  const verbs = [...d.querySelectorAll('.cc-chip .cc-verb')];
  check('chat r2 A1: every chip verb is ONE word on the quiet secondary button (never the primary), its plan its accessible name', verbs.length >= 8 && verbs.every(v => /^[A-Z']+$/.test(v.textContent) && v.classList.contains('sui-mod-secondary') && !v.classList.contains('sui-mod-primary') && v.getAttribute('aria-label').startsWith(v.textContent)), verbs.map(v => v.textContent + ' / ' + v.getAttribute('aria-label')).join(' | '));
  check('chat r2 A1: every art square is the one 40 frame', chips.every(c => c.querySelector('.cc-tile').style.width === '40px' && c.querySelector('.cc-tile').style.height === '40px'));
  check('chat r2 A1: no bordered badge, no doors and no icon inside a chip\'s words (the art says the kind)', !d.querySelector('.cc-chip .cc-main .sui-badge, .cc-chip .cc-main .sui-icon, .cc-chip .cc-doors, .cc-chip .sx-planet-door'));
  const pdc = unitIn(d, 'k4', '5-3311'), fleet = unitIn(d, 'k5', '9-172'), kes = unitIn(d, 'k5', '1-88'), tallow = unitIn(d, 'k9', '2-5127');
  check('panel r1 #9: every verb\'s accessible name says what it acts on (WATCH TALLOW, VIEW LORRAINE-HAMILTON\'S FLEET, OPEN 우주상사…, MAP KORRIN II), never a bare verb', [...d.querySelectorAll('.cc-chip .cc-verb')].every(v => / /.test(v.getAttribute('aria-label'))) && tallow.querySelector('.cc-verb').getAttribute('aria-label') === 'WATCH TALLOW' && fleet.querySelector('.cc-verb').getAttribute('aria-label') === "VIEW LORRAINE-HAMILTON'S FLEET" && /^OPEN 우주상사/.test(unitIn(d, 'k5', '0-44').querySelector('.cc-verb').getAttribute('aria-label')) && pdc.querySelector('.cc-verb').getAttribute('aria-label') === 'MAP KORRIN II', [...d.querySelectorAll('.cc-chip .cc-verb')].map(v => v.getAttribute('aria-label')).join(' | '));
  check('chat r2 A1 / panel r1 #11: ONE rule for the kind — an object\'s reading always leads with its kind word, quiet (STRUCT · …, PLAYER · …, PLANET · …) unless its name already ends with it (…\'S FLEET: AWAY AT …); a call leads with its own words (the rally\'s RAID KORRIN II, the offer\'s price)', /^STRUCT · /.test(words(pdc.querySelector('.cc-read'))) && /^PLAYER · ATTACKED YOU 3 TIMES/.test(words(kes.querySelector('.cc-read'))) && /^PLANET · YOUR RAID/.test(words(tallow.querySelector('.cc-read'))) && /^AWAY AT /.test(words(fleet.querySelector('.cc-read'))) && /^RAID KORRIN II/.test(words(ev(d, 'k2').querySelector('.cc-read'))) && /^250W · 250g/.test(words(unitIn(d, 'k6', '10-31').querySelector('.cc-read'))) && pdc.querySelector('.cc-read > .sui-text-label').className.includes('hint'), [pdc, kes, tallow, fleet].map(u => words(u.querySelector('.cc-read'))).join(' | '));
  check('chat r2 A4: a reading names a planet, never its id: the fleet is AWAY AT GRAHAM-EDWARDS\'S PLANET (a planet with no name of its own by its owner\'s possessive and its noun; not AWAY · 2-22432)', /AWAY AT GRAHAM-EDWARDS'S PLANET$/.test(words(fleet.querySelector('.cc-read'))) && !/2-22432/.test(words(fleet.querySelector('.cc-chip'))), words(fleet.querySelector('.cc-read')));
  await click(w, pdc.querySelector('[aria-label^="More for"]'));
  const more = words(unitIn(d, 'k4', '5-3311').querySelector('.cc-more'));
  check('chat r2 A4: …and so do the readings in the menu (LOCATION KORRIN II, not 2-8840)', /KORRIN II/.test(more) && !/2-8840/.test(more), more);
  check('chat r2 A1: a side is a rule at the row\'s left edge: red for theirs (Kestrel, Tallow), teal for ours (Lorraine-Hamilton\'s fleet, the rally), none for nobody\'s', kes.querySelector('.cc-chip').classList.contains('cc-them') && tallow.querySelector('.cc-chip').classList.contains('cc-them') && fleet.querySelector('.cc-chip').classList.contains('cc-ours') && ev(d, 'k2').querySelector('.cc-chip').classList.contains('cc-ours') && !unitIn(d, 'k5', '0-44').querySelector('.cc-chip').className.match(/cc-(ours|them|warn|red)\b/));
  const css = readFileSync(new URL('../../frontend/console/kit.css', import.meta.url), 'utf8');
  check('chat r2 A1/A2: a quiet row (one hairline, no fill of its own, the rule drawn inside the frame); in Messages every row is the prose\'s measure (68ch of the reading face), never wider than the column', /\.cc-chip, \.cc-card \{[^}]*border: 1px solid var\(--border-subtle\); background: none;/.test(css) && /\.cc-chip\.cc-them, \.cc-card\.cc-them, \.cc-chip\.cc-red, \.cc-card\.cc-red \{ box-shadow: inset 2px 0 0 var\(--accent-destructive\); \}/.test(css) && /\.cc-chip\.cc-ours, \.cc-card\.cc-ours \{ box-shadow: inset 2px 0 0 var\(--accent-primary\); \}/.test(css) && /* C · Focus: in the window a chip is one tint with a 4-px side bar, at most 680 screen px */ /\.mw-frame \.cc-chip, body\[data-window="messages"\] \.mw-frame \.cc-card \{ border: 0; background: var\(--surface-default\); box-shadow: inset var\(--mw-bar\) 0 0 var\(--border-subtle\); \}/.test(css) && /\.mw-frame \.cc-unit \{ margin-top: 0; max-width: calc\(680 \* var\(--mw-px\)\); \}/.test(css));
}

/* ── chat r2 A3: every id a row — an id-only message never prints a bare id; what the app cannot draw is the same row ── */
{
  const w = await open(), d = w.document;
  const refs = new Map([['5-34', { card: null, at: Date.now() }]]), asked = [];
  const C = w.ChatCards.context({ alive: () => true, msgs: () => [], own: () => '', thread: false, joined: () => true, me: () => '1-194', account: () => ({}), ref: id => refs.get(id) || null, nameOf: (n, pid) => n || pid, personName: () => '', refTitle: (c, id) => c.title || id, guildOf: () => '', reading: r => w.Kit.L(r.value || ''), whoOf: m => m.sender_name || 'TERN', room: () => null,
    refsFor: ids => { asked.push(...ids); for (const id of ids) refs.set(id, { card: null, at: Date.now() }); return Promise.resolve(ids.length); } });
  const one = { event_id: '$x1', body: '5-33333', ts: Date.now() }, run = { event_id: '$x2', body: '3-43 8-21 8-1 7-2', ts: Date.now() }, said = { event_id: '$x3', body: 'Watch 5-33333 now', ts: Date.now() };
  check('chat r2 A3: before the conversation draws with chips(), bare() keeps its old rule (an unknown id\'s body still prints)', C.bare(one) === false);
  const host = d.createElement('div'); d.body.append(host);
  const a = C.chips(one), b = C.chips(run);
  host.append(...a, ...b);
  check('chat r2 A3: an id the app has not read yet is a row at once: the kind\'s art (dashed), its id as the name, STRUCT · READING, COPY and a menu door that names it (More for STRUCT 5-33333)', a.length === 1 && a[0].dataset.kind === 'missing' && words(a[0].querySelector('.cc-title')) === '5-33333' && /^STRUCT · READING$/.test(words(a[0].querySelector('.cc-read'))) && !!a[0].querySelector('.cc-tile.cc-miss .icon-deploy') && act(a[0], 'COPY') && a[0].querySelector('.cc-verb').getAttribute('aria-label') === 'COPY · 5-33333' && !!a[0].querySelector('.cc-slot + .cc-door[aria-label="More for STRUCT 5-33333"]'), words(a[0]));
  await settle(w, 120);
  check('chat r2 A3: …it is asked for once (the conversation asks for a message\'s first three ids only); kinds with no card are never asked', asked.join(' ') === '5-33333', asked.join(' '));
  check('chat r2 A3: …and once read and not there it says NOT FOUND, in place', /NOT FOUND/.test(words(host.querySelector('[data-ref="5-33333"]'))), words(host));
  check('chat r2 A3: three or more ids that cannot be drawn in one message are ONE row: 4 OBJECTS · NO DETAIL · each id whole (a reactor, an address, an infusion, an allocation: kinds with no card)', b.length === 1 && /^4 OBJECTS/.test(words(b[0].querySelector('.cc-title'))) && words(b[0].querySelector('.cc-read')) === 'NO DETAIL · 3-43 · 8-21 · 8-1 · 7-2' && b[0].querySelector('.cc-verb').getAttribute('aria-label') === 'COPY · 3-43 8-21 8-1 7-2', words(b[0]));
  check('chat r2 A3: once the conversation draws with chips(), every id-only message is said by its rows (bare), a sentence keeps its words', C.bare(one) === true && C.bare(run) === true && C.bare(said) === false && C.chips(said).length === 0);
  refs.set('5-33333', { card: { id: '5-33333', kind: 'struct', type_name: 'Tank', title: 'Tank', ambit: 'land', health: 3, max_health: 3, owner: '1-194', planet_id: '2-223', rows: [] }, at: Date.now() });
  w.ChatCards.refresh(); await settle(w, 200);
  check('chat r2 A3: a row whose object is read later becomes that object\'s chip, in its place', host.querySelector('[data-ref="5-33333"]').dataset.kind === 'struct' && /TANK/.test(words(host.querySelector('[data-ref="5-33333"]'))) && act(host.querySelector('[data-ref="5-33333"]'), 'MAP'), words(host.querySelector('[data-ref="5-33333"]')));
  /* §B5: a landed ping is a call-out in the same grammar, louder; a STATUS ping names its subjects in refs. */
  const status = C.ping({ event_id: '$p1', ts: Date.now(), sender: '@1-61:' + HS, ping: { v: 1, kind: 'status', subject: null, refs: [{ kind: 'planet', id: '2-8840' }, { kind: 'fleet', id: '9-172' }], note: 'holding <b>here</b>' } });
  const warn = C.ping({ event_id: '$p2', ts: Date.now(), sender: '@1-61:' + HS, ping: { v: 1, kind: 'raid_warning', subject: { kind: 'planet', id: '2-8840' }, refs: [], note: '' } });
  host.append(status, warn); await settle(w, 60);
  check('chat r2 B5: a STATUS ping takes its subject from refs (subject null): STATUS, the first subject by name, +1 for the rest, one verb', /^STATUS/.test(words(status.querySelector('.cc-title'))) && /^PLANET · KORRIN II · \+1/.test(words(status.querySelector('.cc-read'))) && !/2-8840/.test(words(status.querySelector('.cc-read'))) && act(status, 'WATCH') && status.querySelectorAll('.cc-verb').length === 1 && !!status.querySelector('.cc-tile .icon-success') && !/OK/.test(status.querySelector('.cc-tile').textContent) /* panel r1: an icon, never the literal OK */, words(status));
  check('chat r2 B5: …a call-out, louder than an object row: cc-call (the strong frame, the kind word at twice the label size), the note as plain text (a stranger\'s words, never markup)', status.querySelector('.cc-chip').classList.contains('cc-call') && !status.querySelector('.cc-chip').className.match(/cc-(red|warn|ours)\b/) && status.querySelector('.cc-note').textContent === 'holding <b>here</b>' && !status.querySelector('.cc-note b') && /\.cc-call > \.cc-main > \.cc-title > \.cc-name \{ font-size: 16px;/.test(readFileSync(new URL('../../frontend/console/kit.css', import.meta.url), 'utf8')), words(status));
  check('chat r2 B5: …a RAID WARNING wears its kind\'s colour as the wide rule (red), its name red', warn.querySelector('.cc-chip').classList.contains('cc-call') && warn.querySelector('.cc-chip').classList.contains('cc-red') && warn.querySelector('.cc-name').classList.contains('sui-text-destructive'), warn.querySelector('.cc-chip').className);
  /* (Drawn by the conversation itself once room-messages.js asks chips() for a message's rows: the cards scene's
     k10 · k11 · k12 are id-only messages naming four objects and six the app cannot draw.) */
  const rm = readFileSync(new URL('../../frontend/console/room-messages.js', import.meta.url), 'utf8');
  if (/cards\.chips\(m\)/.test(rm)) {
    const k10 = [...ev(d, 'k10').querySelectorAll('.cc-unit')].map(u => u.dataset.kind).join(' '), k11 = ev(d, 'k11'), k12 = ev(d, 'k12');
    check('chat r2 A3 (in the conversation): an id-only message draws one row per id in order, the known as their chips, the rest as the same row', k10 === 'player planet fleet guild missing missing' && !ev(d, 'k10').querySelector('.ms-prose'), k10);
    check('chat r2 A3 (in the conversation): …a run of four it cannot draw is one row; a lone missing struct says NOT FOUND; no bare id line anywhere', k11.querySelectorAll('.cc-unit').length === 1 && /4 OBJECTS/.test(words(k11)) && !k11.querySelector('.ms-prose') && /NOT FOUND/.test(words(k12)) && !k12.querySelector('.ms-prose'), words(k11) + ' | ' + words(k12));
  }
}

/* ── A rally: the member's computed plan on the button, the slot, who answered; live when it is claimed ── */
{
  const w = await open();
  const d = w.document, C = w.__CARDS__;
  const rally = () => ev(d, 'k2').querySelector('[data-kind="rally"]');
  check('a rally is a chip: RALLY · whom it is for (the owner, where the planet has no name of its own); panel r1 #4: its reading names the raid target first, in red (RAID KORRIN II), then who answered', !!rally() && /^RALLY · LORRAINE-HAMILTON$/.test(words(rally().querySelector('.cc-title'))) && /^RAID KORRIN II · 14 ANSWERED/.test(words(rally().querySelector('.cc-read'))) && [...rally().querySelectorAll('.cc-read .sui-text-destructive')].some(n => n.textContent === 'RAID KORRIN II'), words(rally()));
  check('…the plan is Needs you\'s: RAID ‹their home› (one verb: RAID, its plan RAID KORRIN II its name), never a wanted count', !!vb(rally(), 'RAID KORRIN II') && act(rally(), 'RAID') === vb(rally(), 'RAID KORRIN II') && !/OF 20/.test(words(rally())) && !/DEFEND/.test(words(rally())), words(rally()));
  check('…its tile is our guild\'s (not ringed red: red is the raid\'s alert)', !rally().querySelector('.cc-tile').classList.contains('cc-them'));
  await click(w, rally().querySelector('.cc-main'), 150);
  const rc = rally().querySelector('.cc-card');
  check('r4 R4-14: the plan\'s cost (YOUR HOME OPENS) is our own trouble, yellow among its quiet words', !!rc.querySelector('.cc-plan-rest .cc-cost.sui-text-warning') && /YOUR HOME OPENS/.test(rc.querySelector('.cc-cost').textContent), rc.querySelector('.cc-plan') && rc.querySelector('.cc-plan').innerHTML.slice(0, 300));
  check('r3 R3-9: the rally says who called it (CALLED BY …), and who raids once, in its alert', /CALLED BY/.test(words(rc)) && (words(rc).match(/KESTREL RAIDING/g) || []).length === 1, words(rc));
  check('…its card: the faces of who answered, the slot OPEN, the raid\'s clock in red', rc.querySelectorAll('.cc-faces .cc-facebox').length === 2 && /KORRIN II SLOT/.test(words(rc)) && /OPEN/.test(words(rc)) && /KESTREL RAIDING LORRAINE-HAMILTON.S PLANET · PROOF IN 1:20/.test(words(rc.querySelector('.cc-alert'))), words(rc));
  check('…the card\'s button is the chip\'s verb with the whole plan after it: RAID KORRIN II / CLAIMS THE SLOT · YOUR HOME OPENS (#6)', rc.querySelector('.cc-plan .cc-plan-verb').textContent === 'RAID KORRIN II' && rc.querySelector('.cc-plan .cc-plan-rest').textContent.replace(/\u00a0/g, ' ') === 'CLAIMS THE SLOT · YOUR HOME OPENS', words(rc.querySelector('.cc-plan')));
  check('…the other asks as labelled panel buttons: CONTRIBUTE (shut until a raid is claimed), WATCH, CAN\'T', [...rc.querySelectorAll('.cc-pb-label')].map(n => n.textContent).join(' ') === "CONTRIBUTE WATCH CAN'T" && rc.querySelector('[data-act="contribute"]').getAttribute('aria-disabled') === 'true', words(rc.querySelector('.cc-actrow')));
  check('…a shut CONTRIBUTE says why in its name (#18)', rc.querySelector('[data-act="contribute"]').getAttribute('aria-label') === 'CONTRIBUTE · ONCE A RAID IS CLAIMED', rc.querySelector('[data-act="contribute"]').getAttribute('aria-label'));
  await click(w, rc.querySelector('.cc-plan'), 150);
  let tk = fl(w).at(-1);
  check('claiming goes through a ticket that says your home opens', /CLAIM THE TARGET/.test(words(tk)) && /KORRIN II/.test(words(tk)) && /YOUR HOMEOPENS WHILE YOUR FLEET IS AWAY/.test(words(tk)), words(tk));
  await click(w, act(tk, 'CLAIM'), 200);
  check('…and claims the slot on the chain\'s guild room (mcp_rally_claim), as you', last(w, 'mcp_rally_claim').args.eventId === '$k2' && last(w, 'mcp_rally_claim').args.release === false);
  await click(w, act(fl(w).at(-1), 'DONE'), 300);
  check('…the card re-reads and says the slot is yours', /YOURS · YOU HOLD THE SLOT/.test(words(rally())), words(rally()));
  const held = rally().querySelector('.cc-card');
  check('the slot holder\'s plan is the raid itself: RAID KORRIN II · YOUR FLEET MOVES · YOUR HOME OPENS; RELEASE a panel, no CAN\'T (players #2)', held.querySelector('.cc-plan-verb').textContent === 'RAID KORRIN II' && /YOUR FLEET MOVES · YOUR HOME OPENS/.test(held.querySelector('.cc-plan-rest').textContent.replace(/\u00a0/g, ' ')) && !!held.querySelector('[data-act="release"]') && !held.querySelector('[data-act="cant"]'), words(held));
  await click(w, held.querySelector('.cc-plan'), 250);
  check('…RAID opens the Console\'s one raid ticket on their home, signing in place', /RAID KORRIN II/.test(words(fl(w).at(-1))) && /ORE TO WIN/.test(words(fl(w).at(-1))) && last(w, 'mcp_ticket_preview').args.args.planet === '2-8840', words(fl(w).at(-1)));
  await click(w, act(fl(w).at(-1), 'CANCEL'), 100);

  /* Someone else takes the slot: the reaction is heard and the chip repaints in place. */
  C.claim = { player: '1-5', name: 'Pike' }; C.plan = C.planContribute;
  await click(w, rally().querySelector('[aria-label$="back to the row"]'));
  w.__EMIT__('matrix::reactions', { guild_id: '0-1', room_id: rid('cards'), event_id: '$k2', reactions: [{ key: ':raiding:', count: 1, mine: false, who: ['Pike'] }] });
  await settle(w, 300);
  check('a claim by another member repaints the chip: TAKEN BY PIKE, and the plan left to you: CONTRIBUTE', /TAKEN BY PIKE/.test(words(rally())) && !!act(rally(), 'CONTRIBUTE') && !vb(rally(), 'RAID KORRIN II'), words(rally()));
  await click(w, rally().querySelector('.cc-main'), 150);
  check('…the card\'s plan begins with the chip\'s verb: CONTRIBUTE / HASHES PIKE\'S RAID PROOF ON KORRIN II', rally().querySelector('.cc-plan-verb').textContent === 'CONTRIBUTE' && rally().querySelector('.cc-plan-rest').textContent.replace(/\u00a0/g, ' ') === "HASHES PIKE'S RAID PROOF ON KORRIN II", words(rally().querySelector('.cc-plan')));
  await click(w, rally().querySelector('[aria-label$="back to the row"]'));
  await click(w, act(rally(), 'CONTRIBUTE'), 150);
  tk = fl(w).at(-1);
  await click(w, act(tk, 'ANSWER'), 200);
  check('contributing answers the rally (mcp_rally_answer :contributing:)', last(w, 'mcp_rally_answer').args.answer === ':contributing:' && last(w, 'mcp_rally_answer').args.on === true);
  await click(w, act(fl(w).at(-1), 'DONE'), 200);
  /* In sync, the Cluster takes the hash ask by itself (players #5), read as Work ▸ Cluster reads it. */
  C.contributing = false; C.inSync = true; await again(w);
  check('in sync, the rally reads IN SYNC · CONTRIBUTING in place of CONTRIBUTE (the Cluster page\'s own read)', /IN SYNC · CONTRIBUTING/.test(words(rally())) && !act(rally(), 'CONTRIBUTE') && calls(w, 'crew_links').length > 0, words(rally()));
}

/* ── RALLY from a raided guild-mate's planet when no rally covers it: the Console's own rally ticket ── */
{
  const w = await open(); w.__CARDS__.rallyOpen = false; await again(w);
  await click(w, unitIn(w.document, 'k1', '2-6100').querySelector('.cc-main'), 200);
  const card = unitIn(w.document, 'k1', '2-6100').querySelector('.cc-card');
  check('a raided guild-mate\'s planet offers RALLY when your rank may and no rally covers it (players #3)', !!card.querySelector('[data-act="rally"]'), words(card.querySelector('.cc-actrow')));
  await click(w, card.querySelector('[data-act="rally"]'), 250);
  const tk = fl(w).at(-1);
  check('…RALLY opens the Console\'s rally ticket (objects.js rallyTicket): raided by, call for, their home', /RALLY THE GUILD/.test(words(tk)) && /RAIDED BYKESTREL 1-88/.test(words(tk)) && /RAID THEIR HOME/.test(words(tk)), words(tk));
  await click(w, act(tk, 'POST RALLY'), 250);
  check('…and posts it to the guild room (matrix_rally_post), on the roster\'s own observation of the raid', last(w, 'matrix_rally_post') && last(w, 'matrix_rally_post').args.planet === '2-6100' && last(w, 'matrix_rally_post').args.home === '2-8840' && last(w, 'matrix_rally_post').args.asks.includes('raid'), JSON.stringify(last(w, 'matrix_rally_post')));
}

/* ── A Cluster call: CONTRIBUTE, then the state in its place; in sync, the state and no button ── */
{
  const w = await open({ matrix_work_status: { known: true, live: true, current: 2612000 } });
  const d = w.document, call = () => ev(d, 'k7').querySelector('[data-card="work"]');
  check('a Cluster call: the proof, its target by name, OPEN, and CONTRIBUTE', /CLUSTER CALL/.test(words(call())) && /PROOF ON KORRIN II/.test(words(call())) && /OPEN/.test(words(call())) && !!act(call(), 'CONTRIBUTE'), words(call()));
  await click(w, call().querySelector('.cc-main'), 150);
  check('…its card names whose proof it is, then where: CONTRIBUTE / HASHES LORRAINE-HAMILTON\'S FLEET\'S RAID PROOF ON KORRIN II (players #4); no CYCLE, no reading said twice', call().querySelector('.cc-plan-verb').textContent === 'CONTRIBUTE' && call().querySelector('.cc-plan-rest').textContent.replace(/\u00a0/g, ' ') === "HASHES LORRAINE-HAMILTON'S FLEET'S RAID PROOF ON KORRIN II" && !/CYCLE/.test(words(call())), words(call()));
  await click(w, call().querySelector('[aria-label$="back to the row"]'));
  await click(w, act(call(), 'CONTRIBUTE'), 150);
  check('…contributing replaces the button with the state, never both (#8)', /CONTRIBUTING/.test(words(call())) && !act(call(), 'CONTRIBUTE') && last(w, 'matrix_work_accept').args.offerEvent === '$k7', words(call()));
  const w2 = await open({ matrix_work_status: { known: true, live: true, current: 2612000 } }); w2.__CARDS__.inSync = true; await again(w2);
  const c2 = ev(w2.document, 'k7').querySelector('[data-card="work"]');
  check('an in-sync Cluster member reads IN SYNC · CONTRIBUTING, with no button (it contributes by itself)', /IN SYNC · CONTRIBUTING/.test(words(c2)) && !act(c2, 'CONTRIBUTE'), words(c2));
  w2.__CARDS__.stalled = true; await again(w2);
  const c3 = ev(w2.document, 'k7').querySelector('[data-card="work"]');
  check('…a stalled node is not in sync (the Cluster page\'s BEHIND): no CONTRIBUTING claimed, CONTRIBUTE offered (players #6)', !/IN SYNC/.test(words(c3)) && !!act(c3, 'CONTRIBUTE'), words(c3));
  const w3 = await open({ matrix_work_status: { known: true, live: true, current: 2612400 } }); w3.__CARDS__.inSync = true; await again(w3);
  const c4 = ev(w3.document, 'k7').querySelector('[data-card="work"]');
  check('…a call that moved on is never said to be CONTRIBUTING', /MOVED ON/.test(words(c4)) && !/CONTRIBUTING/.test(words(c4)), words(c4));
  check('chat r2 A1 (was r2 N6): a call\'s state is a quiet word on its one reading line (MOVED ON in our trouble\'s yellow), never a bordered badge, never a third line', !c4.querySelector('.cc-chip .sui-badge') && !c2.querySelector('.cc-chip .sui-badge') && [...c4.querySelectorAll('.cc-chip .cc-read .sui-text-warning')].some(n => n.textContent === 'MOVED ON') && c4.querySelector('.cc-chip .cc-main').children.length === 2 && [...c2.querySelectorAll('.cc-chip .cc-read .sui-text-primary')].some(n => /IN SYNC/.test(n.textContent)), words(c4) + ' | ' + words(c2));
}

/* ── Our raid on a rival's planet: YOUR RAID, and why it is open is our opening, in teal (players #14, #17) ── */
{
  const w = await open();
  const t = unitIn(w.document, 'k9', '2-5127');
  check('our raid on a rival: the name red (theirs), YOUR RAID in teal (ours), never "YOU RAIDING"', t.querySelector('.cc-chip').classList.contains('cc-them') && /YOUR RAID/.test(words(t)) && !/YOU RAIDING/.test(words(t)) && !!t.querySelector('.cc-read .sui-text-primary'), words(t));
  const seen = [];
  w.HTMLElement.prototype.scrollIntoView = function (o) { seen.push(o); };
  await click(w, t.querySelector('.cc-main'), 200);
  const c = unitIn(w.document, 'k9', '2-5127').querySelector('.cc-card');
  check('…its card: CMD SHIP DOWN is our opening (teal, a teal dashed box), YOUR RAID · PROOF IN 0:40 in teal', /CMD SHIP DOWN/.test(words(c)) && !!c.querySelector('.cc-tile.cc-open') && !c.querySelector('.cc-tile.cc-warn') && c.querySelector('.cc-alert').dataset.alert === 'primary' && /YOUR RAID · PROOF IN 0:40/.test(words(c.querySelector('.cc-alert'))), words(c));
  check('opening a card brings it into view, as little as it takes (#11)', seen.some(o => o && o.block === 'nearest'));
  check('r6 R6-10 / C · Focus: YOU in the face-off is teal (teal is you; lavender is only what you can press)', !!c.querySelector('.cc-faceoff .cc-side .sui-text-primary') && c.querySelector('.cc-faceoff .cc-side .sui-text-primary').textContent === 'YOU', c.querySelector('.cc-faceoff') && c.querySelector('.cc-faceoff').innerHTML.slice(0, 200));
  check('r6 R6-1: a card head\'s dots stand where nothing is measured (only a dot at a line\'s start is hidden, measured against its line)', !c.querySelector('.cc-dot-off') && !!c.querySelector('.cc-head .cc-dot') && /function lastBefore\(g, root\)/.test(src) && /me\.top - prev\.top > me\.height \/ 2/.test(src));
  check('r8 R8-2: a dot is hidden only where its word starts a line (measured against the letter before it); if hiding it lets the word climb back, the word is held at the line start (cc-break); ChatCards.dots is shared', /if \(!startsLine\(d\)\) d\.parentElement\.classList\.add\(brk\)/.test(src) && /\.cc-glue\.cc-break::before \{ content: '\\A'; white-space: pre; \}/.test(readFileSync(new URL('../../frontend/console/kit.css', import.meta.url), 'utf8')) && typeof w.ChatCards.dots === 'function');
}

/* ── An ask for power: ADD POWER without needs.js (the player card's ticket), and a menu door like every chip (#22) ── */
{
  const w = await draw(await open(), 'ash');
  const ask = ev(w.document, 'ask1').querySelector('[data-card="power_ask"]');
  check('an ask for power has its menu door and ADD (its plan ADD POWER · … its name) even where Needs you is not loaded', !!ask.querySelector('[aria-label^="More for"]') && !!vb(ask, 'ADD POWER · …') && act(ask, 'ADD') === vb(ask, 'ADD POWER · …') && !w.NeedsView, words(ask));
  await click(w, vb(ask, 'ADD POWER · …'), 250);
  check('…ADD POWER opens the player card\'s ticket (ES.addPower) for the one who asked', /ADD POWER FOR LARCH/.test(words(fl(w).at(-1))), words(fl(w).at(-1)));
}

/* ── Your own Cluster call asks the others: no CONTRIBUTE on it (players #7) ── */
{
  const w = await open({ matrix_work_status: { known: true, live: true, current: 2612000 } });
  const own = ev(w.document, 'k8').querySelector('[data-card="work"]');
  check('your own Cluster call is named YOUR CLUSTER CALL, with no CONTRIBUTE (its state not said again)', /^YOUR CLUSTER CALL$/.test(words(own.querySelector('.cc-title'))) && !/YOUR CALL/.test(words(own.querySelector('.cc-read'))) && !act(own, 'CONTRIBUTE'), words(own));
}

/* ── An offer: RATE per kW per block, the plan on the chip and the card from one string; the figures are set in the
   RENT ticket; then the rental ── */
const RICH = { terminal_energy: { player_id: '1-194', substation: { id: '4-1', connections: 5078 }, wallet_g: 2418, block_secs: 5.3, headroom_mw: 25940811565, rentals: [], rented_mw: 0 } };
{
  const w = await open(RICH);
  const d = w.document, offer = () => unitIn(d, 'k6', '10-31');
  check('an offer is a chip: its seller (a straight apostrophe the pixel face draws); panel r1 #10: its reading is what a rent costs (250W · 250g, g lower-case), the rate on the opened card', /SABLE'S OFFER/.test(words(offer())) && /^250W · 250g$/.test(words(offer().querySelector('.cc-read'))) && offer().dataset.card === 'deal', words(offer()));
  const v = offer().querySelector('[data-act="rent"]');
  check('…its one verb RENT, the plan priced in its name: RENT 250W · 250g (the least it rents, 1,000 blocks)', !!v && v.textContent === 'RENT' && v.getAttribute('aria-label') === 'RENT 250W · 250g', v && v.textContent);
  await click(w, offer().querySelector('.cc-main'), 200);
  const oc = offer().querySelector('.cc-card');
  check('its card: the seller\'s face, CAN GIVE and TERM as ranges in words (TO), the rate, where it lands; no repeated lines, no form (#13)', !!oc.querySelector('.cc-band .pp') && /CAN GIVE250W TO 3.2KW/.test(words(oc)) && /TERM1 H 28 MIN TO 14 H 43 MIN/.test(words(oc)) && /INTO YOUR STATION/.test(words(oc)) && !/INTO 4-1/.test(words(oc)) && !oc.querySelector('input') && !/POWER250W/.test(words(oc)) && !/BLOCKS1,000/.test(words(oc)), words(oc));
  check('…its plan button: the chip\'s verb on its first line (RENT 250W · 250g), the time and the station under it (#6)', oc.querySelector('.cc-plan .cc-plan-verb').textContent === 'RENT 250W · 250g' && oc.querySelector('.cc-plan .cc-plan-rest').textContent.replace(/\u00a0/g, ' ') === '1 H 28 MIN · INTO YOUR STATION', words(oc.querySelector('.cc-plan')));
  check('…panel labels have room: AGREEMENTS is its own word, never run into its neighbour (#5)', [...oc.querySelectorAll('.cc-pb-label')].map(n => n.textContent).join('|') === "MARKET|AGREEMENTS|MESSAGE" && [...oc.querySelectorAll('.cc-pb a')].some(a => a.getAttribute('aria-label') === 'MESSAGE SABLE'));
  await click(w, oc.querySelector('.cc-plan'), 150);
  const tk = fl(w).at(-1);
  check('RENT opens the ticket with the figures: CAPACITY 250 W (unit after the number), BLOCKS, LASTS, where it lands, the total', /RENT POWER/i.test(words(tk)) && tk.querySelector('input[aria-label="Capacity in watts"]').value === '250' && !!tk.querySelector('.cc-unitfield') && /LANDS ON/.test(words(tk)) && /TOTAL250/.test(words(tk)), words(tk));
  const cap = tk.querySelector('input[aria-label="Capacity in watts"]'); cap.value = '400'; cap.dispatchEvent(new w.Event('input', { bubbles: true })); await settle(w, 60);
  check('…typing a figure re-prices the ticket', /TOTAL400/.test(words(tk)), words(tk));
  await click(w, act(tk, 'RENT'), 200);
  check('…and rents on those terms', last(w, 'mcp_energy_rent') && last(w, 'mcp_energy_rent').args.capacity === 400000, JSON.stringify(last(w, 'mcp_energy_rent')));

  /* More than you hold: the chip says why instead of opening a ticket (players #9), in our own-trouble yellow (#9). */
  const wp = await open();
  const ov = unitIn(wp.document, 'k6', '10-31').querySelector('[data-act="rent"]');
  check('a rent you cannot pay: the verb is shut and its name says why (YOU HAVE 5g), no ticket', ov.getAttribute('aria-disabled') === 'true' && /YOU HAVE 5g/.test(ov.getAttribute('aria-label')) && (await click(wp, ov, 120), !fl(wp).some(f => /RENT POWER/i.test(f.textContent))), ov.getAttribute('aria-label'));
  { const why = unitIn(wp.document, 'k6', '10-31').querySelector('.cc-chip [data-short-why]');
    check('review #5: …and the chip says it in words (YOU HAVE 5g, yellow), not only in the verb\'s hover title', !!why && /^YOU HAVE 5g$/.test(why.textContent) && why.classList.contains('sui-text-warning'), why && why.textContent); }
  await click(wp, unitIn(wp.document, 'k6', '10-31').querySelector('.cc-main'), 200);
  const poor = unitIn(wp.document, 'k6', '10-31').querySelector('.cc-card');
  check('…the card says YOU HAVE 5g in the warning colour (our trouble, never red)', !!poor.querySelector('[aria-label="YOU HAVE YOU HAVE 5g"] .sui-text-warning') || /YOU HAVE 5g/.test(words(poor)) && !!poor.querySelector('.cc-res .sui-text-warning') && !poor.querySelector('.cc-res .sui-text-destructive'), words(poor));

  /* Rented: the same card is the rental, its times adding up with the EXTEND ticket (players #10). */
  const w2 = await open(); w2.__CARDS__.rented = true; await again(w2);
  const r = unitIn(w2.document, 'k6', '10-31');
  check('a rented offer\'s chip is the rental: power, ends in (hours and minutes), EXTEND (AgreementDurationIncrease, never RENEW)', /RENTAL 11-412/.test(words(r)) && /500W · ENDS IN 1 H 18 MIN/.test(words(r)) && !!act(r, 'EXTEND') && !act(r, 'RENEW'), words(r));
  await click(w2, r.querySelector('.cc-main'), 300);
  const rc = unitIn(w2.document, 'k6', '10-31').querySelector('.cc-card');
  check('…its card: seller → station, W ARRIVED, ENDS IN with its bar, EXTEND / +1 H 28 MIN · 500g, SET POWER, END', !!rc && /SABLE/.test(words(rc)) && /500W ARRIVED/.test(words(rc)) && /ENDS IN1 H 18 MIN/.test(words(rc)) && !!rc.querySelector('.sui-progress-bar') && rc.querySelector('.cc-plan-verb').textContent === 'EXTEND' && rc.querySelector('.cc-plan-rest').textContent.replace(/\u00a0/g, ' ') === '+1 H 28 MIN · 500g' && !!rc.querySelector('[data-act="set-power"]') && !!rc.querySelector('[data-act="end"]') && unitIn(w2.document, 'k6', '10-31').dataset.rental === '11-412', words(rc));
  await click(w2, rc.querySelector('[data-act="end"]'), 200);
  check('…END opens its ticket on the agreement\'s terms (AgreementClose), the power you lose', /END RENTAL 11-412/.test(words(fl(w2).at(-1))) && /YOU LOSE500W/.test(words(fl(w2).at(-1))), words(fl(w2).at(-1)));
  await click(w2, act(fl(w2).at(-1), 'CANCEL'), 100);
  await click(w2, unitIn(w2.document, 'k6', '10-31').querySelector('.cc-plan'), 200);
  const et = fl(w2).at(-1);
  check('…EXTEND\'s ticket adds up with the card: ENDS NOW IN 1 H 18 MIN, ENDS AFTER IN 2 H 46 MIN, COSTS 500', /EXTEND RENTAL 11-412/.test(words(et)) && !!act(et, 'EXTEND') && /ENDS NOWIN 1 H 18 MIN/.test(words(et)) && /ENDS AFTERIN 2 H 46 MIN/.test(words(et)) && /COSTS500/.test(words(et)), words(et));
}

/* ── Every act signs in place, through its ticket, in whichever window draws the card (Console or Messages) ── */
{
  const w = await open(RICH); w.ConsoleMessages.WINDOW = true; await again(w);
  const offer = unitIn(w.document, 'k6', '10-31');
  await click(w, offer.querySelector('[data-act="rent"]'), 200);
  check('in the Messages window RENT opens its ticket right here (no hand-off to the Console)', /RENT POWER/i.test(words(fl(w).at(-1))) && /TOTAL250/.test(words(fl(w).at(-1))) && !calls(w, 'open_console_window').length, words(fl(w).at(-1)));
  await click(w, act(fl(w).at(-1), 'RENT'), 200);
  check('…and signs there (mcp_energy_rent)', !!last(w, 'mcp_energy_rent') && last(w, 'mcp_energy_rent').args.capacity === 250000, JSON.stringify(last(w, 'mcp_energy_rent')));
  await click(w, act(fl(w).at(-1), 'DONE'), 200);
  const kes = unitIn(w.document, 'k5', '1-88');
  await click(w, kes.querySelector('.cc-main'), 150);
  await click(w, unitIn(w.document, 'k5', '1-88').querySelector('[data-act="send"]'), 200);
  check('…SEND to a person opens its ticket in the window too', /SEND ALPHA TO KESTREL/.test(words(fl(w).at(-1))) && !calls(w, 'open_console_window').length, words(fl(w).at(-1)));
  check('no window is sniffed to choose where an act signs', !/open_console_window|ConsoleMessages\.WINDOW|inWindow/.test(src));
}

/* ── 10x: a chip says it can be pressed: its edge lights on hover, our primary on press (a rival's stays red) ── */
{
  const css = readFileSync(new URL('../../frontend/console/kit.css', import.meta.url), 'utf8'), block = css.slice(css.indexOf('/* ── Chat cards'), css.indexOf('/* ── The SEND ticket'));
  check('10x a hovered chip lights its edge, a pressed one our primary; a rival\'s edge stays red', /\.cc-chip\.cc-opens:hover, \.cc-chip\.cc-opens:has\(:focus-visible\) \{[^}]*border-color: var\(--accent-secondary\)/.test(block) && /\.cc-chip\.cc-opens:active \{ border-color: var\(--accent-primary\)/.test(block) && /\.cc-chip\.cc-them\.cc-opens:hover[^{]*\{ border-color: var\(--accent-destructive\)/.test(block));
}

/* ── r4 R4-4: an opened card's title is the closed chip's size; a wide-script name matches its label ── */
{
  const css = readFileSync(new URL('../../frontend/console/kit.css', import.meta.url), 'utf8');
  check('r6 R6-2: a reading beside a badge (9 V 9 · SIMULATION) keeps its words on one line, the badge drops under it', /\.cc-res:has\(> \.sui-badge\) \{ flex-wrap: wrap;/.test(css) && /\.cc-res:has\(> \.sui-badge\) > \.sui-text-label \{ flex: none; white-space: nowrap; \}/.test(css));
  check('r6 R6-4 / 7-16: a squeezed plan takes its own row (measured), the shield and slots move as one', /\.cc-actrow\.cc-actrow-stack > \.cc-planwrap \{ flex: 1 0 100%/.test(css) && /\.cc-pair \{ display: inline-flex; flex-wrap: nowrap;/.test(css) && /cc-actrow-stack/.test(src) && /cc-pair/.test(src));
  check('r6 R6-7 / R6-8: a count stays with its word (3\u00a0TIMES); a call names its proof, never a bare id; a stated call keeps to its words', /'\\u00a0TIMES'/.test(src) && /\[K\.up\(w\.task\) \+ ' PROOF'/.test(src) && /\.cc-state > \.sui-badge \{ align-self: flex-start; \}/.test(css));
  check('chat r2 A1: the verb sits in a slot of one width on every row (10 characters of the button face: CONTRIBUTE fits), the verb filling it, so verbs and menu doors line up down a stack; no beside / under layout modes', /\.cc-slot \{[^}]*width: calc\(10ch \+ 2 \* var\(--spacing-xs\)\)/.test(css) && /\.cc-slot > a\.sui-screen-btn\.cc-verb \{[^}]*width: 100%/.test(css) && !/cc-tight/.test(src + css) && /shape,/.test(src));
  check('chat r2 A1 / panel r1 #3 #5: one view, one row — the verb slot as wide as the widest verb in the view (set by fitRows, the same on every row), the slot and door under the words only where a word cannot fit beside them, every closed object row the height of the tallest; rows take the hover margin too', /w = Math\.max\(w, /.test(src) && /sl\.style\.width = \(w \|\| 24\) \+ 'px'/.test(src) && /const stack = list\.some\(rowBad\)/.test(src) && /c\.style\.minHeight = tall \+ 'px'/.test(src) && /\.cc-row\.cc-row-stack > \.cc-acts \{ flex: 1 0 100%; justify-content: flex-end; \}/.test(css) && /if \(WIN\) \{ if \(\[\.\.\.rows\]\.some\(c => c\.clientWidth\)\) redots\(\); return; \}/.test(src) /* (C · Focus: the Console's rows only — in the window no slot, no step, no equal heights) */);
  check('chat r2 A1 (was r8 R8-1) / C · Focus: in the Console a row steps down only for a word wider than its column; in the window nothing steps down (fitDown keeps its dot pass only)', /m\.scrollWidth > m\.clientWidth \+ 1/.test(src) && /shape\(l\)\.broken/.test(src) && /n\.ccFit = \{ steps: WIN \? \[\] : \[\]\.concat\(steps\)/.test(src) && !/cc-row-small/.test(css.slice(css.indexOf('/* ── Messages window'))));
  check('chat r2 A5 (was r7 R7-1): an opened card\'s head is the chip\'s own row (no grid of its own, no row of doors alone); the body grows under it at the row\'s width', /\.cc-card > \.cc-head \{/.test(css) && /\.cc-body \{ display: flex; flex-direction: column;/.test(css) && !/cc-words|cc-head-notile|cc-head-small/.test(css + src) && /head = row\(d, true\)/.test(src));
  check('r7 R7-2: a dotted piece glues only its dot and first word (the rest may wrap)', /const \[first, \.\.\.rest\] = String\(t\)\.length <= 16 \? \[String\(t\)\] : String\(t\)\.split\(' '\)/.test(src));
  check('r8: a row is measured again on timers (a hidden window sends no resize notice); a reading of several pieces glues its dots and gets the dot pass; any fit asks every dot to be looked at again', /setTimeout\(fitSoon, 0\); setTimeout\(fitSoon, 150\); setTimeout\(fitSoon, 600\)/.test(src) && /if \(parts\.length > 1\) fitDown\(l, \[\], \(\) => false\)/.test(src) && /function redots\(\)/.test(src));
  check('r8 R6-8: the opened call says its state (YOUR CALL) as words, never a solid badge that reads as a button; a call with no target names its object, its card asked for once', /s \? put\(el\('div', 'cc-col cc-state'\), K\.L\(s, 'primary'\)\)/.test(src) && /want\('ref:' \+ w\.object/.test(src));
  check('r9: fit-probe.js has (f) a crushed-verb check and (g) a sibling-consistency check', (() => { try { const t = readFileSync(new URL('../fit-probe.js', import.meta.url), 'utf8'); return /crushed-verb/.test(t) && /siblings-out-of-step/.test(t); } catch (e) { return false; } })());
  check('r9 N8: a battle card says its rules once (the head\'s CHALLENGE · HARD), not again as a reading and a row', !/res\(null, K\.up\(f\.difficulty/.test(src) && !/out\.push\(K\.kv\(f\.kind === 'result' \? 'RESULT' : f\.kind === 'invite' \? 'INVITE' : 'CHALLENGE', K\.up\(f\.difficulty/.test(src));
  check('fit-probe.js has the hidden-dot check (a hidden "·" whose neighbours share a line)', (() => { try { return /hidden-dot-mid-line/.test(readFileSync(new URL('../fit-probe.js', import.meta.url), 'utf8')); } catch (e) { return false; } })());
  check('scripts/fit-probe.js exists: text past its frame, crushed labels, dots at a line edge, ids split', (() => { try { const p = readFileSync(new URL('../fit-probe.js', import.meta.url), 'utf8'); return /past-frame/.test(p) && /crushed/.test(p) && /dot-starts-line/.test(p) && /id-split/.test(p); } catch (e) { return false; } })());
  check('r4 R4-4 / C · Focus: one title size closed and open (the head is the same .cc-main as the chip): its name LABEL, its reading META; a Hangul name at its label\'s size', /\.mw-frame \.cc-read, body\[data-window="messages"\] \.mw-frame \.cc-read \.sui-text-label, body\[data-window="messages"\] \.mw-frame \.cc-res > \.sui-text-label \{ font-family: 'DirectiveZero', sans-serif; font-size: var\(--mw-meta\); line-height: var\(--mw-meta-lh\); \}/.test(css) && /const main = el\('div', 'cc-main'\)/.test(src) && /\.mw-frame \.sui-unit\.sx-g, body\[data-window="messages"\] \.mw-frame \.sx-wide \{ font-size: 1em;/.test(css));
}

/* ── r5 R5-2: the keys stay on the chip that was opened (two CLUSTER CALLs share a name) ── */
{
  const w = await open(), d = w.document;
  const calls = [...d.querySelectorAll('.cc-unit[data-kind="work"]')];
  await click(w, calls[0].querySelector('.cc-main'), 150);
  const opened = d.querySelectorAll('.cc-unit[data-kind="work"]')[0];
  check('r5 R5-2: opening a chip keeps the keys on that chip (its own fold), never on another of the same name', calls.length >= 2 && opened.contains(d.activeElement) && d.activeElement.getAttribute('aria-expanded') === 'true' && !d.querySelectorAll('.cc-unit[data-kind="work"]')[1].contains(d.activeElement), d.activeElement && d.activeElement.outerHTML.slice(0, 160));
  check('r5 R5-2: …a chip lights on keyboard focus only (:focus-visible), never on a pointer\'s', /\.cc-chip\.cc-opens:has\(:focus-visible\)/.test(readFileSync(new URL('../../frontend/console/kit.css', import.meta.url), 'utf8')));
}

/* ── Holding the longest names at 640×400 (half size): wrap or stack, never cut, never sideways ── */
{
  const css = readFileSync(new URL('../../frontend/console/kit.css', import.meta.url), 'utf8'), block = css.slice(css.indexOf('/* ── Chat cards'), css.indexOf('/* ── The SEND ticket'));
  check('the chip is one row: the name breaks only between whole words (the id rides in its last word), the words take what the art, the verb slot and the menu door leave', /\.cc-row \{[^}]*flex-wrap: nowrap/.test(block) && /\.cc-name > \.cc-w \{ white-space: nowrap/.test(block) && /\.cc-main \{[^}]*flex: 1 1 0; min-width: 0/.test(block) && /lastW\.append\(' ', i\)/.test(src));
  check('chips and cards are capped near 520 px (#12, 10x); a pressed / hovered chip lights in our token (#19); the menu hangs in the chip\'s edge colour (#20)', /\.cc-unit \{[^}]*max-width: 520px/.test(block) && /\.cc-chip\.cc-opens:hover[^{]*\{ background: var\(--surface-player-highlight\)/.test(block) && /\.cc-unit\.cc-them > \.cc-more \{ border-color: var\(--accent-destructive\)/.test(block));
  check('the raid face-off holds its three columns (#3; review #6: a grid, each side\'s name and tiles wrap inside their own column, nothing overdrawn); panel buttons grow to their label (#5); hulls are spaced (#5)', /\.cc-band\.cc-faceoff \{ display: grid; grid-template-columns: minmax\(0, 1fr\) auto minmax\(0, 1fr\)/.test(block) && /\.cc-band\.cc-faceoff \.cc-tiles \{ flex-wrap: wrap; \}/.test(block) && /\.cc-res \{[^}]*flex-wrap: nowrap/.test(block) && /\.cc-pb \{[^}]*width: auto; min-width: 56px/.test(block) && /\.cc-hulls \{[^}]*justify-content: space-between; gap: var\(--spacing-sm\)/.test(block));
  check('no glyph the pixel face lacks in what the cards write: no ’ ≈ × – → in the code\'s strings', !/[\u2019\u2248\u00d7\u2013\u2192]/.test(src.replace(/\/\*[\s\S]*?\*\//g, '')));
  check('names, readings and alerts break between words, never cut with an ellipsis', /\.cc-title > \.sui-text-label[^{]*\{[^}]*white-space: normal/.test(block) && !/text-overflow: ellipsis/.test(block) && !/classList\.add\('el'\)|el\('[a-z]+', 'el'\)/.test(src));
  check('the plan button takes its own line when the panel buttons fill one, and its words wrap', /\.cc-actrow \{[^}]*flex-wrap: wrap/.test(block) && /\.cc-planwrap \{[^}]*flex: 1 1 140px/.test(block) && /a\.sui-screen-btn\.cc-plan \{[^}]*height: auto[^}]*white-space: normal/.test(block));
  check('no colour, font or rounded corner of its own: tokens only', !/#[0-9a-f]{3,8}\b|rgba?\(|font-family|border-radius: [1-9]/i.test(block));
  { const win = css.slice(css.indexOf('/* ── Messages window'));
    check('C · Focus: the window\'s language block too: tokens only (no hex, no rgba, no rounded corner), and only SUI\'s own two faces', !/#[0-9a-f]{3,8}\b|rgba?\(|border-radius: [1-9]/i.test(win.replace(/\/\*[\s\S]*?\*\//g, '')) && [...win.matchAll(/font-family: ([^;]+);/g)].every(m => /^'(ExtremeHazard|DirectiveZero)', sans-serif$/.test(m[1].trim()))); }
}

/* ── chat r3: reporting (B) and nameless objects (E3, E4) — the cards scene's k13–k17 and its finished raids ── */
{
  const w = await open(), d = w.document;
  await settle(w, 300);
  const st = unitIn(d, 'k13', '4-1');
  check('chat r3 E4: a substation with no name is SUBSTATION 4-1 (its id quiet beside the kind), never a bare 4-1, and its reading does not say SUBSTATION again', !!st && /^SUBSTATION\s*4-1$/.test(words(st.querySelector('.cc-title'))) && st.querySelector('.cc-title .cc-id').textContent === '4-1' && !/SUBSTATION/.test(words(st.querySelector('.cc-read'))), st && words(st));
  const of = unitIn(d, 'k14', '10-1');
  check('chat r3 E3: an offer whose seller has no name is OFFER 10-1 (never 1-170\'S OFFER 10-1), its reading says whose first: BY 1-170 · 1W · 0.1 EEP', !!of && /^OFFER\s*10-1$/.test(words(of.querySelector('.cc-title'))) && /^BY 1-170 · 1W · 0\.1 EEP/.test(words(of.querySelector('.cc-read'))) && !/'S OFFER/.test(words(of)), of && words(of));
  check('chat r3 E3: …a seller with a name keeps it (SABLE\'S OFFER)', /^SABLE'S OFFER/.test(words(unitIn(d, 'k6', '10-31').querySelector('.cc-title'))));
  const lost = ev(d, 'k15').querySelector('.cc-unit[data-kind="report"]'), red = ev(d, 'k17').querySelector('.cc-unit[data-kind="report"]');
  check('chat r3 B3: a shared raid is the raid\'s chip: RAID ON BRACKWATER (by name), the outcome first — LOST, ours, in our trouble\'s yellow (the rule too); its art the planet\'s shield; VIEW', !!lost && words(lost.querySelector('.cc-title')) === 'RAID ON BRACKWATER' && /^LOST$/.test(words(lost.querySelector('.cc-read'))) && lost.querySelector('[data-outcome="LOST"]').classList.contains('sui-text-warning') && lost.querySelector('.cc-chip').classList.contains('cc-warn') && !!lost.querySelector('.cc-shield img[src*="shield_secure_raid_enemy"]') && lost.querySelector('.cc-verb').getAttribute('aria-label') === 'VIEW BRACKWATER', lost && words(lost));
  check('chat r3 B3: …a rival\'s win over nobody of ours says who won, red, then the haul in grams: RAIDER WON · 640g ORE', !!red && /^RAID ON CINDERFALL$/.test(words(red.querySelector('.cc-title'))) && /^RAIDER WON · 640g ORE$/.test(words(red.querySelector('.cc-read'))) && red.querySelector('[data-outcome]').classList.contains('sui-text-destructive') && red.querySelector('.cc-chip').classList.contains('cc-red'), red && words(red));
  check('chat r3 B1: a shared raid is a STATUS ping like any other: its body is not printed, no note is drawn', !ev(d, 'k15').querySelector('.cc-note') && !/Status · 2-9177/.test([...ev(d, 'k15').querySelectorAll('.sx-body-text')].map(n => n.textContent).join(' ')));
  await click(w, lost.querySelector('.cc-main'), 150);
  const lc = ev(d, 'k15').querySelector('.cc-card');
  check('chat r3 B3: …opened, the head leads with the outcome, the card names both sides and when it ended; OPEN, AFTER ACTION, VIEW', !!lc && /^LOST/.test(words(lc.querySelector('.cc-head .cc-read'))) && /RAIDERYOU/.test(words(lc)) && /DEFENDERKESTREL/.test(words(lc)) && /ENDED/.test(words(lc)) && [...lc.querySelectorAll('.cc-pb-label')].map(n => n.textContent).join(' ') === 'OPEN AFTER ACTION' && lc.querySelector('.cc-plan-verb').textContent === 'VIEW', lc && words(lc));
  const sim = ev(d, 'k16').querySelector('.cc-unit[data-kind="sim"]');
  check('chat r3 B3: a battle result leads with how it went in the poster\'s side colour (a guild-mate\'s win: WON, teal), then the haul: WON · 02:31 · 1 OF 9 LOST (a piece short enough to stay whole on a line)', !!sim && /^WON · 02:31 · 1 OF 9 LOST$/.test(words(sim.querySelector('.cc-read'))) && sim.querySelector('[data-outcome="WON"]').classList.contains('sui-text-primary') && sim.querySelector('.cc-chip').classList.contains('cc-ours'), sim && words(sim));
  check('chat r3: every new chip keeps the one-row grammar (art · words · verb slot · menu door) and a one-word verb', [st, of, lost, red, sim].every(u => { const c = u.querySelector('.cc-chip, .cc-head'); return c && c.children[0].classList.contains('cc-tile') && c.children[1].classList.contains('cc-main') && c.lastElementChild.classList.contains('cc-acts'); }) && [st, of, red, sim].every(u => /^[A-Z']+$/.test((u.querySelector('.cc-chip .cc-verb') || {}).textContent || '')));

  /* The reporting API (room-messages.js wires the strip and /report): a context of its own, the room holding k15 only. */
  const refs = new Map(), held = [w.__CARDS__.lines.find(m => m.event_id === '$k15')];
  const C = w.ChatCards.context({ alive: () => true, msgs: () => held, own: () => '', thread: false, joined: () => true, me: () => '1-194', account: () => ({ player_id: '1-194', guild_id: '0-1' }), ref: id => refs.get(id) || null,
    nameOf: (n, pid) => n || pid, personName: pid => ({ '1-88': 'Kestrel' }[pid] || ''), refTitle: (c, id) => c.title || id, guildOf: () => '', reading: r => w.Kit.L(r.value || ''), whoOf: m => m.sender_name || '', room: () => null, idText: id => id, masked: () => false,
    refsFor: ids => { for (const id of ids) refs.set(id, { card: null, at: Date.now() }); return Promise.resolve(ids.length); } });
  const r = await C.report();
  check('chat r3 B1: report() is your raid that finished in the last hour and the room has not seen: Saltmarsh (Brackwater is shared here; the 5-hour-old one is past the hour; Cinderfall is not yours)', !!r && r.planet === '2-9040' && r.label === 'RAID ON SALTMARSH' && r.outcome.word === 'WON' && r.outcome.tone === 'primary' && r.haul === '1.20kg ORE', JSON.stringify(r && { p: r.planet, l: r.label, o: r.outcome, h: r.haul }));
  check('chat r3 B1: …it posts the room\'s ordinary STATUS ping naming the raid and its fleet, no prose', !!r && JSON.stringify(r.frame) === JSON.stringify({ kind: 'status', subject: null, refs: [{ kind: 'raid', id: '2-9040' }, { kind: 'fleet', id: '9-194' }], note: '' }), JSON.stringify(r && r.frame));
  const shared = [];
  const strip = C.shareStrip(r, { onShare: f => { shared.push(f); return Promise.resolve(); } });
  d.body.append(strip); await settle(w, 60);
  check('chat r3 B1: the SHARE strip is one row: the art, RAID ON SALTMARSH · WON (teal) · 1.20kg ORE (the game\'s two decimals), SHARE, a close door', strip.classList.contains('cc-share') && !!strip.querySelector(':scope > .cc-tile .cc-shield, :scope > .cc-tile img[src*="shield_breached"]') && /^RAID ON SALTMARSH · WON · 1\.20kg ORE$/.test(words(strip.querySelector('.cc-share-words')).trim()) && strip.querySelector('[data-outcome="WON"]').classList.contains('sui-text-primary') && strip.querySelector('[data-act="share"]').textContent === 'SHARE' && !!strip.querySelector('[data-act="dismiss"] .icon-close'), words(strip));
  await click(w, strip.querySelector('[data-act="share"]'));
  check('chat r3 B1: …SHARE hands the frame to the caller to post, and the strip goes once it is posted', shared.length === 1 && shared[0] === r.frame && strip.dataset.state === 'shared');
  const failing = C.shareStrip(r, { onShare: () => Promise.reject(new Error('This room is unavailable for posting.')) });
  d.body.append(failing); await click(w, failing.querySelector('[data-act="share"]'));
  check('chat r3 B1: …a refused post stays, says why under the words, and SHARE can be pressed again', !failing.dataset.state && /THIS ROOM IS UNAVAILABLE FOR POSTING/.test(words(failing)) && !failing.querySelector('[data-act="share"]').hasAttribute('aria-disabled'), words(failing));
  check('chat r3 B2: report({latest}) is your latest finished raid whatever the hour (Saltmarsh); reportFor names a planet or a player, an id whole, a name whole or its start', (await C.report({ latest: true })).planet === '2-9040' && (await C.reportFor('Brackwater')).planet === '2-9177' && (await C.reportFor('2-7311')).planet === '2-7311' && (await C.reportFor('2-73')) === null && (await C.reportFor('cinder')).planet === '2-7311' && (await C.reportFor('@Kestrel')).planet === '2-9040' && (await C.reportFor('')).planet === '2-9040');
  const dismissed = C.shareStrip(r, {});
  d.body.append(dismissed); await click(w, dismissed.querySelector('[data-act="dismiss"]'));
  check('chat r3 B1: the close door dismisses that result on this device: the strip goes and report() offers nothing more', dismissed.dataset.state === 'dismissed' && (await C.report()) === null && /2-9040/.test(w.localStorage.getItem('structs.console.report.dismissed') || ''));
  w.localStorage.removeItem('structs.console.report.dismissed');
  held.length = 0;
  check('chat r3 B1: …and in a room that has not seen Brackwater either, the newest unseen one still leads (Saltmarsh), Brackwater next once that is dismissed', (await C.report()).planet === '2-9040' && (C.dismiss(await C.report()), (await C.report()).planet === '2-9177'));
  w.localStorage.removeItem('structs.console.report.dismissed');
  /* The frame goes through the room's ping post unchanged (services.js postObjectMessage → matrix_ping_post). */
  let posted = null;
  try { await w.ConsoleServices.postObjectMessage({ network: { guild_id: '0-1', user_id: '@1-194:' + HS }, room: { room_id: rid('cards') }, ping: r.frame, current: () => true }); posted = last(w, 'matrix_ping_post'); } catch (e) { posted = String(e && e.message || e); }
  check('chat r3 B1: the frame posts through the ping path as it is (matrix_ping_post: kind status, the raid and fleet refs, no words)', posted && posted.args && posted.args.kind === 'status' && JSON.stringify(posted.args.refs) === JSON.stringify(r.frame.refs) && posted.args.words === '' && posted.args.subject === null, JSON.stringify(posted && posted.args || posted));
  const css = readFileSync(new URL('../../frontend/console/kit.css', import.meta.url), 'utf8');
  { const con = css.split('/* ── Messages window')[0], win = css.split('/* ── Messages window')[1] || '';
    check('chat r3 B1: in the Console the strip is a quiet row (one hairline), its words wrap between words, never cut; C · Focus: in the window it is the TELL offer, one row (its sentence cut with …)', /\.cc-share \{[^}]*border: 1px solid var\(--border-subtle\)/.test(con) && /\.cc-share-words > \.sui-text-label \{ white-space: normal; overflow-wrap: break-word; \}/.test(con) && !/\.cc-share[^{]*\{[^}]*text-overflow/.test(con) && /\.mw-frame \.cc-share \{[^}]*flex-wrap: nowrap;/.test(win)); }
}

/* ── Failures and safety ── */
{
  /* A raid that cannot be read: the chip says what is known (RAIDED), not a guess. */
  const w = await open({ mcp_raid_state: () => { throw new Error('planet unavailable'); } });
  const p = unitIn(w.document, 'k1', '2-6100');
  check('a raid snapshot that cannot be read leaves the chip on what refs knows: RAIDED, the shield', /RAIDED · SHIELD 62/.test(words(p)) && !/FLEET AWAY/.test(words(p)), words(p));
  check('no markup from strings in chat-cards.js', !/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(src));
  check('the plan is never drawn in the red offence glow', !/active-offense/.test(src));
  check('the words a stranger wrote go in as text (a rally\'s note)', (() => { const n = ev(w.document, 'k2'); return !n.querySelector('b,img[src="x"],script'); })());
  check('Alpha keeps its lower-case mark wherever a chip writes it', !/\u0391/.test(src));
}

done();
