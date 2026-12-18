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
  check('…said by its owner\'s name when it has none of its own ("<OWNER>\'S PLANET"), the id beside it', /LORRAINE-HAMILTON.S PLANET/.test(words(planet)) && /2-6100/.test(words(planet)), words(planet));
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
  check('a fleet is its owner\'s, said whole ("LORRAINE-HAMILTON\'S FLEET"), and where it is', /LORRAINE-HAMILTON.S FLEET/i.test(words(fleet)) && /AWAY/.test(words(fleet)) && !!act(fleet, 'VIEW'), words(fleet));
  check('a rival: his portrait, what the grudge counts (ATTACKED YOU 3 TIMES), red; r5 R5-6: one worded act like its neighbours, MESSAGE KESTREL (no bare icons)', /KESTREL/.test(words(kes)) && /ATTACKED YOU 3 TIMES/.test(words(kes)) && kes.querySelector('.cc-chip').classList.contains('cc-them') && !kes.querySelector('.cc-chip .sx-planet-door') && !kes.querySelector('.cc-chip .cc-doors .door') && !!kes.querySelector('.cc-chip .cc-verb[aria-label="MESSAGE KESTREL"]'), words(kes));
  check('a guild named in Hangul is drawn whole, with its tag, its id as the hint (#24) and members', /우주상사/.test(words(guild)) && /\[WJ\] 0-44/.test(words(guild)) && /1,204 MEMBERS/.test(words(guild)), words(guild));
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
  check('r5 R5-15 / R5-5: an opened person card draws their portrait once (large, in the body, not again in the head); its head is the name alone, the id on the line under it', !kc.querySelector('.cc-head > .cc-tile, .cc-head > a > .pp, .cc-head > .pp') && !kc.querySelector('.cc-head .cc-title > .sui-text-label + .sui-text-label') && /^1-88/.test(kc.querySelector('.cc-head .cc-words > .sui-text-label:last-child').textContent), kc.querySelector('.cc-head') && kc.querySelector('.cc-head').innerHTML.slice(0, 400));
  check('r5 R5-5 / r9 N2: the head\'s dots are glued to the word after them; its steps are measured and taken by every opened head in the view together (one step per view)', !!kc.querySelector('.cc-head .cc-glue > .cc-dot') && /function regroupHeads\(\)/.test(src) && /small = need\.some\(k => k\.size\)/.test(src) && /h\.classList\.toggle\('cc-head-notile', need\[i\]\.art\)/.test(src) /* r10 N10: the art per card, the size per view */ && typeof w.ChatCards.fitDown === 'function');
  check('r3 R3-14: the card\'s act is SEND ALPHA, as in ACTIONS', [...kc.querySelectorAll('.cc-pb-label')].some(l => l.textContent === 'SEND ALPHA'), words(kc));
  check('a rival\'s card: ATTACKS ON YOU 3 · SINCE, MESSAGE, SEND, no INVITE for a rival (#16), MAP · his home by name (#14)', /ATTACKS ON YOU3 · SINCE 30 D/.test(words(kc)) && !!kc.querySelector('[data-act="send"]') && !kc.querySelector('[data-act="invite"]') && /^MAP$/.test(kc.querySelector('.cc-plan-verb').textContent) && kc.querySelector('.cc-plan-rest').textContent.replace(/\u00a0/g, ' ') === 'ASHFALL', words(kc));
  check('…HOME is the planet\'s name with its id quiet beside it, and OPEN in teal while his home is open (players #13)', /HOMEASHFALL2-8812RAIDABLE/.test(words(kc)) && ![...kc.querySelectorAll('.cc-lv .sui-text-primary')].some(n => n.textContent === 'RAIDABLE') /* r7 R7-12: a rival's state plain, never our teal */, words(kc));
}

/* ── A rally: the member's computed plan on the button, the slot, who answered; live when it is claimed ── */
{
  const w = await open();
  const d = w.document, C = w.__CARDS__;
  const rally = () => ev(d, 'k2').querySelector('[data-kind="rally"]');
  check('a rally is a chip: RALLY · the planet, who answered', !!rally() && /RALLY · LORRAINE-HAMILTON.S PLANET/.test(words(rally())) && /14 ANSWERED/.test(words(rally())), words(rally()));
  check('…the plan is Needs you\'s: RAID ‹their home› (one verb), never a wanted count', !!act(rally(), 'RAID KORRIN II') && !/OF 20/.test(words(rally())) && !/DEFEND/.test(words(rally())), words(rally()));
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
  check('a claim by another member repaints the chip: TAKEN BY PIKE, and the plan left to you: CONTRIBUTE', /TAKEN BY PIKE/.test(words(rally())) && !!act(rally(), 'CONTRIBUTE') && !act(rally(), 'RAID KORRIN II'), words(rally()));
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
  check('review #20 / r2 N6: a call\'s state is quiet words on a line of its own under the one reading line, never a bordered badge (OPEN CALL / MOVED ON)', !c4.querySelector('.cc-res .sui-badge') && !c2.querySelector('.cc-res .sui-badge') && /MOVED ON/.test(words(c4)) && !!c4.querySelector('.cc-col > .cc-res + .sui-text-warning'), words(c4) + ' | ' + words(c2));
}

/* ── Our raid on a rival's planet: YOUR RAID, and why it is open is our opening, in teal (players #14, #17) ── */
{
  const w = await open();
  const t = unitIn(w.document, 'k9', '2-5127');
  check('our raid on a rival: the name red (theirs), YOUR RAID in teal (ours), never "YOU RAIDING"', t.querySelector('.cc-chip').classList.contains('cc-them') && /YOUR RAID/.test(words(t)) && !/YOU RAIDING/.test(words(t)) && !!t.querySelector('.cc-res .sui-text-primary'), words(t));
  const seen = [];
  w.HTMLElement.prototype.scrollIntoView = function (o) { seen.push(o); };
  await click(w, t.querySelector('.cc-main'), 200);
  const c = unitIn(w.document, 'k9', '2-5127').querySelector('.cc-card');
  check('…its card: CMD SHIP DOWN is our opening (teal, a teal dashed box), YOUR RAID · PROOF IN 0:40 in teal', /CMD SHIP DOWN/.test(words(c)) && !!c.querySelector('.cc-tile.cc-open') && !c.querySelector('.cc-tile.cc-warn') && c.querySelector('.cc-alert').dataset.alert === 'primary' && /YOUR RAID · PROOF IN 0:40/.test(words(c.querySelector('.cc-alert'))), words(c));
  check('opening a card brings it into view, as little as it takes (#11)', seen.some(o => o && o.block === 'nearest'));
  check('r6 R6-10: YOU in the face-off is the accent (as everywhere), never our teal', !!c.querySelector('.cc-faceoff .cc-side .sui-text-accent') && c.querySelector('.cc-faceoff .cc-side .sui-text-accent').textContent === 'YOU', c.querySelector('.cc-faceoff') && c.querySelector('.cc-faceoff').innerHTML.slice(0, 200));
  check('r6 R6-1: a card head\'s dots stand where nothing is measured (only a dot at a line\'s start is hidden, measured against its line)', !c.querySelector('.cc-dot-off') && !!c.querySelector('.cc-head .cc-dot') && /function lastBefore\(g, root\)/.test(src) && /me\.top - prev\.top > me\.height \/ 2/.test(src));
  check('r8 R8-2: a dot is hidden only where its word starts a line (measured against the letter before it); if hiding it lets the word climb back, the word is held at the line start (cc-break); ChatCards.dots is shared', /if \(!startsLine\(d\)\) d\.parentElement\.classList\.add\(brk\)/.test(src) && /\.cc-glue\.cc-break::before \{ content: '\\A'; white-space: pre; \}/.test(readFileSync(new URL('../../frontend/console/kit.css', import.meta.url), 'utf8')) && typeof w.ChatCards.dots === 'function');
}

/* ── An ask for power: ADD POWER without needs.js (the player card's ticket), and a menu door like every chip (#22) ── */
{
  const w = await draw(await open(), 'ash');
  const ask = ev(w.document, 'ask1').querySelector('[data-card="power_ask"]');
  check('an ask for power has its menu door and ADD POWER even where Needs you is not loaded', !!ask.querySelector('[aria-label^="More for"]') && !!act(ask, 'ADD POWER') && !w.NeedsView, words(ask));
  await click(w, act(ask, 'ADD POWER'), 250);
  check('…ADD POWER opens the player card\'s ticket (ES.addPower) for the one who asked', /ADD POWER FOR LARCH/.test(words(fl(w).at(-1))), words(fl(w).at(-1)));
}

/* ── Your own Cluster call asks the others: no CONTRIBUTE on it (players #7) ── */
{
  const w = await open({ matrix_work_status: { known: true, live: true, current: 2612000 } });
  const own = ev(w.document, 'k8').querySelector('[data-card="work"]');
  check('your own Cluster call reads YOUR CALL, with no CONTRIBUTE', /YOUR CALL/.test(words(own)) && !act(own, 'CONTRIBUTE'), words(own));
}

/* ── An offer: RATE per kW per block, the plan on the chip and the card from one string; the figures are set in the
   RENT ticket; then the rental ── */
const RICH = { terminal_energy: { player_id: '1-194', substation: { id: '4-1', connections: 5078 }, wallet_g: 2418, block_secs: 5.3, headroom_mw: 25940811565, rentals: [], rented_mw: 0 } };
{
  const w = await open(RICH);
  const d = w.document, offer = () => unitIn(d, 'k6', '10-31');
  check('an offer is a chip: its seller (a straight apostrophe the pixel face draws), the rate per kW per block in grams (g lower-case)', /SABLE'S OFFER/.test(words(offer())) && /1g \/ KW \/ BLOCK/.test(words(offer())) && offer().dataset.card === 'deal', words(offer()));
  const v = offer().querySelector('[data-act="rent"]');
  check('…the plan priced on its one button: RENT 250W · 250g (the least it rents, 1,000 blocks), with its icon for a narrow chip', !!v && v.textContent === 'RENT 250W · 250g' && !!v.querySelector('.icon-transfers') && v.getAttribute('aria-label') === 'RENT 250W · 250g', v && v.textContent);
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
  const css = readFileSync(new URL('../../frontend/console/kit.css', import.meta.url), 'utf8'), block = css.slice(css.indexOf('/* ── Chat cards'));
  check('10x a hovered chip lights its edge, a pressed one our primary; a rival\'s edge stays red', /\.cc-chip\.cc-opens:hover, \.cc-chip\.cc-opens:has\(:focus-visible\) \{[^}]*border-color: var\(--accent-secondary\)/.test(block) && /\.cc-chip\.cc-opens:active \{ border-color: var\(--accent-primary\)/.test(block) && /\.cc-chip\.cc-them\.cc-opens:hover[^{]*\{ border-color: var\(--accent-destructive\)/.test(block));
}

/* ── r4 R4-4: an opened card's title is the closed chip's size; a wide-script name matches its label ── */
{
  const css = readFileSync(new URL('../../frontend/console/kit.css', import.meta.url), 'utf8');
  check('r6 R6-2: a reading beside a badge (9 V 9 · SIMULATION) keeps its words on one line, the badge drops under it', /\.cc-res:has\(> \.sui-badge\) \{ flex-wrap: wrap;/.test(css) && /\.cc-res:has\(> \.sui-badge\) > \.sui-text-label \{ flex: none; white-space: nowrap; \}/.test(css));
  check('r6 R6-4 / 7-16: a squeezed plan takes its own row (measured), the shield and slots move as one', /\.cc-actrow\.cc-actrow-stack > \.cc-planwrap \{ flex: 1 0 100%/.test(css) && /\.cc-pair \{ display: inline-flex; flex-wrap: nowrap;/.test(css) && /cc-actrow-stack/.test(src) && /cc-pair/.test(src));
  check('r6 R6-7 / R6-8: a count stays with its word (3\u00a0TIMES); a call names its proof, never a bare id; a stated call keeps to its words', /'\\u00a0TIMES'/.test(src) && /\[K\.up\(w\.task\) \+ ' PROOF'/.test(src) && /\.cc-state > \.sui-badge \{ align-self: flex-start; \}/.test(css));
  check('r9 N1: a closed chip\'s verb sits beside its words only if, measured both ways, no label then has a word alone on a line or broken, nor a line more than it takes with the verb under; the same width always gives the same layout', /function shape\(el\)/.test(src) && /beside\.every\(\(x, i\) => !x\.lone && !x\.broken && x\.lines <= under\[i\]\.lines \+ 1\)/.test(src) && /shape,/.test(src));
  check('r8 R8-1 / r9 N2: a chip steps down only for a word wider than the whole chip, and then every chip in its log with it (title, id and reading together)', /under\.some\(x => x\.broken\)\) c\.classList\.add\('cc-chip-small'\)/.test(src) && /\.ms-log:has\(\.cc-chip\.cc-chip-small\) \.ms-text \.cc-chip \.cc-main \.sui-text-label/.test(css));
  check('r7 R7-1 / r9 N2: an opened head is a grid: the title beside its doors, the sub-line under both at the card\'s width (no row of doors alone); its steps: the small art, then the size', /function titleBad\(h\)/.test(src) && /\.cc-head > \.cc-words \{ display: contents; \}/.test(css) && /\.cc-head > \.cc-words > :not\(:first-child\) \{ grid-column: 1 \/ -1; grid-row: 2;/.test(css) /* r10 N10: the sub-line runs under the art */ && !/cc-head-wrap/.test(css) && /\.cc-head\.cc-head-notile > :first-child:not\(\.cc-words\) \{ display: none; \}/.test(css));
  check('r7 R7-2: a dotted piece glues only its dot and first word (the rest may wrap)', /const \[first, \.\.\.rest\] = String\(t\)\.length <= 16 \? \[String\(t\)\] : String\(t\)\.split\(' '\)/.test(src));
  check('r8: a closed chip is measured again on timers (a hidden window sends no resize notice); a reading of several pieces glues its dots and gets the dot pass; any fit asks every dot to be looked at again', /setTimeout\(again, 0\); setTimeout\(again, 150\); setTimeout\(again, 600\)/.test(src) && /said\.split\(' \\u00b7 '\), tone \|\| null, true\)/.test(src) && /function redots\(\)/.test(src));
  check('r8 R6-8: the opened call says its state (YOUR CALL) as words, never a solid badge that reads as a button; a call with no target names its object, its card asked for once', /s \? put\(el\('div', 'cc-col cc-state'\), K\.L\(s, 'primary'\)\)/.test(src) && /want\('ref:' \+ w\.object/.test(src));
  check('r9: fit-probe.js has (f) a crushed-verb check and (g) a sibling-consistency check', (() => { try { const t = readFileSync(new URL('../fit-probe.js', import.meta.url), 'utf8'); return /crushed-verb/.test(t) && /siblings-out-of-step/.test(t); } catch (e) { return false; } })());
  check('r9 N8: a battle card says its rules once (the head\'s CHALLENGE · HARD), not again as a reading and a row', !/res\(null, K\.up\(f\.difficulty/.test(src) && !/out\.push\(K\.kv\(f\.kind === 'result' \? 'RESULT' : f\.kind === 'invite' \? 'INVITE' : 'CHALLENGE', K\.up\(f\.difficulty/.test(src));
  check('fit-probe.js has the hidden-dot check (a hidden "·" whose neighbours share a line)', (() => { try { return /hidden-dot-mid-line/.test(readFileSync(new URL('../fit-probe.js', import.meta.url), 'utf8')); } catch (e) { return false; } })());
  check('scripts/fit-probe.js exists: text past its frame, crushed labels, dots at a line edge, ids split', (() => { try { const p = readFileSync(new URL('../fit-probe.js', import.meta.url), 'utf8'); return /past-frame/.test(p) && /crushed/.test(p) && /dot-starts-line/.test(p) && /id-split/.test(p); } catch (e) { return false; } })());
  check('r4 R4-4: one title size closed and open (the card head\'s words at the chip\'s 12-screen-px step); a Hangul name at its label\'s size', /\.ms-text \.cc-head \.cc-words \.sui-text-label \{ font-size: max\(8px, calc\(12px \/ var\(--mw-step\)\)\)/.test(css) && /\.ms-text \.cc-main \.sui-text-label \{ font-size: max\(8px, calc\(12px \/ var\(--mw-step\)\)\)/.test(css) && /\.ms-text \.cc-unit \.sx-wide \{ font-size: 1em; \}/.test(css));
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
  const css = readFileSync(new URL('../../frontend/console/kit.css', import.meta.url), 'utf8'), block = css.slice(css.indexOf('/* ── Chat cards'));
  check('the chip is one row: the name breaks only between whole words, and a crowded chip shows its verb as the icon (#1)', /\.cc-chip \{[^}]*flex-wrap: nowrap/.test(block) && /\.cc-name > \.cc-w \{ white-space: nowrap/.test(block) && /\.cc-chip\.cc-tight \.cc-verb > \.cc-verb-words \{ display: none/.test(block) && /\.cc-main \{[^}]*flex: 1 1 120px; min-width: 0/.test(block));
  check('chips and cards are capped near 520 px (#12, 10x); a pressed / hovered chip lights in our token (#19); the menu hangs in the chip\'s edge colour (#20)', /\.cc-unit \{[^}]*max-width: 520px/.test(block) && /\.cc-chip\.cc-opens:hover[^{]*\{ background: var\(--surface-player-highlight\)/.test(block) && /\.cc-unit\.cc-them > \.cc-more \{ border-color: var\(--accent-destructive\)/.test(block));
  check('the raid face-off holds its three columns (#3; review #6: a grid, each side\'s name and tiles wrap inside their own column, nothing overdrawn); panel buttons grow to their label (#5); hulls are spaced (#5)', /\.cc-band\.cc-faceoff \{ display: grid; grid-template-columns: minmax\(0, 1fr\) auto minmax\(0, 1fr\)/.test(block) && /\.cc-band\.cc-faceoff \.cc-tiles \{ flex-wrap: wrap; \}/.test(block) && /\.cc-res \{[^}]*flex-wrap: nowrap/.test(block) && /\.cc-pb \{[^}]*width: auto; min-width: 56px/.test(block) && /\.cc-hulls \{[^}]*justify-content: space-between; gap: var\(--spacing-sm\)/.test(block));
  check('no glyph the pixel face lacks in what the cards write: no ’ ≈ × – → in the code\'s strings', !/[\u2019\u2248\u00d7\u2013\u2192]/.test(src.replace(/\/\*[\s\S]*?\*\//g, '')));
  check('names, readings and alerts break between words, never cut with an ellipsis', /\.cc-title > \.sui-text-label[^{]*\{[^}]*white-space: normal/.test(block) && !/text-overflow: ellipsis/.test(block) && !/classList\.add\('el'\)|el\('[a-z]+', 'el'\)/.test(src));
  check('the plan button takes its own line when the panel buttons fill one, and its words wrap', /\.cc-actrow \{[^}]*flex-wrap: wrap/.test(block) && /\.cc-planwrap \{[^}]*flex: 1 1 140px/.test(block) && /a\.sui-screen-btn\.cc-plan \{[^}]*height: auto[^}]*white-space: normal/.test(block));
  check('no colour, font or rounded corner of its own: tokens only', !/#[0-9a-f]{3,8}\b|rgba?\(|font-family|border-radius: [1-9]/i.test(block));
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
