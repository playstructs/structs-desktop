// The game's objects in a conversation of the Messages window (tel-cards.js · comms-acts.js · tel-live.js): the chip
// under a message and the card it opens into, for every kind a conversation draws, in the real window (#tel) on the
// `cards_scene` room of scripts/console-fixtures/messages.js. A chip is one line: art · name · one reading · one verb · ☰;
// a card is icon rows, one keycap carrying the plan, then the other acts as words. Whatever signs does so in its ticket.
import { bootWindow, calls, settle, check, done } from './_sx.mjs';

const HS = 'matrix.oh.test', rid = n => '!' + n + ':' + HS, at = n => '#comms/0-1/' + encodeURIComponent(rid(n));
const open = (fix = {}, o = {}) => bootWindow(Object.assign({ hash: at('cards'), fix: Object.assign({ cards_scene: true }, fix), ms: 550 }, o));
const click = async (w, node, ms) => { node.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true })); await settle(w, ms || 80); };
const press = async (w, node, key, ms) => { node.dispatchEvent(new w.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); await settle(w, ms || 60); };
const last = (w, cmd) => calls(w, cmd).pop();
const words = n => (n ? n.textContent.replace(/\s+/g, ' ').trim() : '');
const row = (w, id) => w.document.querySelector('[data-event="$' + id + '"]');
/* The readout under a message, by the object it names or by its kind. */
const unit = (w, id, ref) => (row(w, id) ? [...row(w, id).querySelectorAll('.tel-unit')].find(u => !ref || u.dataset.ref === ref || u.dataset.kind === ref) || null : null);
const chip = u => u && u.querySelector('.tel-chip');
const name = u => words(u && u.querySelector('.tel-chip > .tel-name'));
const read = u => words(u && u.querySelector('.tel-chip > .read'));
const vb = u => u && u.querySelector('.tel-chip > .tel-verb');
/* A piece of the reading (or of a card) that says exactly this, and its colour: you · rival · trouble. */
const piece = (root, text) => (root ? [...root.querySelectorAll('span')].find(s => !s.children.length && s.textContent.trim() === text) : null) || null;
const toned = (root, text, tone) => { const p = piece(root, text); return !!p && (tone ? p.classList.contains(tone) : !/\b(you|rival|trouble)\b/.test(p.className)); };
/* An opened card: its facts by the quiet word after each figure, its keycap, its other acts, its menu. */
const body = u => u && u.querySelector('.tel-card > .body');
const fact = (u, word) => { const r = body(u) && [...body(u).querySelectorAll('.tel-irow')].find(x => words(x.querySelector('.w')) === word); return r ? words(r.children[1]) : ''; };
const factTone = (u, word) => { const r = body(u) && [...body(u).querySelectorAll('.tel-irow')].find(x => words(x.querySelector('.w')) === word); return r ? (/\b(you|rival|trouble)\b/.exec(r.children[1].className) || [''])[0] : null; };
const plan = u => body(u) && body(u).querySelector('.foot .tel-key');
const act = (u, k) => body(u) && body(u).querySelector('.foot [data-act="' + k + '"]');
const acts = u => (body(u) ? [...body(u).querySelectorAll('.foot > .tel-verb')].map(words).join(' ') : '');
const unfold = async (w, id, ref, ms) => { const u = unit(w, id, ref); if (u && !body(u)) await click(w, chip(u), ms || 160); return unit(w, id, ref); };
const menu = async (w, u) => { await click(w, u.querySelector('.tel-menu')); const items = [...w.document.querySelectorAll('.tel-popmenu .item')]; return { items, says: items.map(words).join(' | '), pick: k => items.find(i => i.dataset.act === k) }; };
/* The signing ticket on top, and a control in it by its words. */
const ticket = w => [...w.document.querySelectorAll('.sx-float')].at(-1) || null;
const press1 = (root, label) => root && [...root.querySelectorAll('a')].find(a => a.textContent.trim() === label);
const routes = w => calls(w, 'open_console_window').map(c => c.args.route);
/* The shared reads are read again (what the 20 s refresh does), and every chip on screen repaints in place. */
const again = async w => { w.Tel.facts._memo.clear(); w.Tel.facts.bump(); await settle(w, 250); };

/* ── Chips: one line each, the name whole, one reading, one verb ── */
{
  const w = await open(), d = w.document;
  const planet = unit(w, 'k1', '2-6100'), pdc = unit(w, 'k4', '5-3311'), fleet = unit(w, 'k5', '9-172'), kes = unit(w, 'k5', '1-88'), guild = unit(w, 'k5', '0-44'), tallow = unit(w, 'k9', '2-5127');
  check('a planet named in a message is a chip under it, named by its owner when it has no name of its own', !!planet && name(planet) === "LORRAINE-HAMILTON'S PLANET", planet && words(planet));
  check('…a raided guild-mate\'s planet reads that it is under raid and WHY it is open, in our trouble\'s yellow, not its shield', read(planet) === 'UNDER RAID · FLEET AWAY' && toned(chip(planet), 'UNDER RAID', 'trouble') && toned(chip(planet), 'FLEET AWAY', 'trouble') && chip(planet).classList.contains('trouble'), read(planet));
  check('…one verb: WATCH opens the map on it', words(vb(planet)) === 'WATCH' && planet.querySelectorAll('.tel-verb').length === 1 && (await click(w, vb(planet)), last(w, 'mcp_raid_view_open').args.planetId === '2-6100'));
  check('no MOVE FLEET HERE: a planet holds one visiting fleet (the raider\'s)', !/MOVE FLEET HERE/.test(words(d.body)));
  check('an object already on screen gets no second chip (the 8 messages above)', !unit(w, 'k3') && /Still on 2-6100/.test(words(row(w, 'k3'))));
  check('a message that is only an id is said by its chip alone: the body is not printed', !!pdc && !/5-3311/.test(words(row(w, 'k4'))), words(row(w, 'k4')));
  check('a struct: its 24-letter type name whole, its own art, its state and where it is by name', name(pdc) === 'PLANETARY DEFENSE CANNON' && !!pdc.querySelector('img[src*="structs/pdc/pdc-struct-base.png"]') && read(pdc) === 'IDLE · AT KORRIN II', words(pdc));
  check('…a rival\'s struct is red: its frame and its name', chip(pdc).classList.contains('rival') && pdc.querySelector('.tel-name').classList.contains('rival'));
  const three = [...row(w, 'k5').querySelectorAll('.tel-unit')].map(u => u.dataset.ref).join(' ');
  check('at most three chips a message, in the order named', three === '9-172 1-88 0-44', three);
  check('ids inside a sentence stay plain text: no chip is put in the prose', /Watch 9-172, 1-88, 0-44 and 2-22432\./.test(words(row(w, 'k5').querySelector('.words'))) && !row(w, 'k5').querySelector('.words .tel-unit'));
  check('a fleet is its owner\'s, and where it is by the planet\'s name, never its id', name(fleet) === "LORRAINE-HAMILTON'S FLEET" && read(fleet) === "AWAY AT GRAHAM-EDWARDS'S PLANET" && words(vb(fleet)) === 'VIEW', words(fleet));
  check('a rival: what the grudge counts (HIT YOU 3 TIMES), red, one worded act (MESSAGE)', name(kes) === 'KESTREL' && read(kes) === 'HIT YOU 3 TIMES' && chip(kes).classList.contains('rival') && words(vb(kes)) === 'MESSAGE', words(kes));
  check('a guild named in Hangul is drawn whole, its tag and its members on the reading', name(guild) === '우주상사 INTERSTELLAR TRADING' && read(guild) === '[WJ] · 1,204 MEMBERS', words(guild));
  check('our raid on a rival: the name red (theirs), YOUR RAID and why it is open teal (ours, our opening), never "YOU RAIDING"', name(tallow) === 'TALLOW' && tallow.querySelector('.tel-name').classList.contains('rival') && read(tallow) === 'YOUR RAID · CMD SHIP DOWN' && toned(chip(tallow), 'YOUR RAID', 'you') && toned(chip(tallow), 'CMD SHIP DOWN', 'you'), words(tallow));
  check('whose colour: red for theirs (Kestrel, Tallow), none for a guild-mate\'s fleet or nobody\'s guild', chip(tallow).classList.contains('rival') && ![fleet, guild].some(u => /\b(you|rival|trouble)\b/.test(chip(u).className)));

  const all = [...d.querySelectorAll('.tel-log .tel-unit:not([data-kind="rally"]) .tel-chip')];
  check('one chip grammar: art · name · reading · one verb · ☰, in that order, for every kind', all.length >= 18 && all.every(c => { const k = [...c.children]; return /^(IMG|SPAN|I)$/.test(k[0].tagName) && !/tel-name/.test(k[0].className) && k[1].classList.contains('tel-name') && k[2].classList.contains('read') && k.slice(3).every((x, i, l) => (x.classList.contains('tel-verb') && i === 0) || (x.classList.contains('tel-menu') && i === l.length - 1)); }), all.map(c => [...c.children].map(k => k.className).join('/')).join(' | '));
  const verbs = all.map(c => c.querySelector('.tel-verb')).filter(Boolean);
  check('…every verb is one word', verbs.length >= 16 && verbs.every(v => /^[A-Z']+$/.test(v.textContent)), verbs.map(words).join(' '));
  check('…its accessible name says what it acts on (Watch TALLOW, View LORRAINE-HAMILTON\'S FLEET), never a bare verb', vb(tallow).getAttribute('aria-label') === 'Watch TALLOW' && vb(fleet).getAttribute('aria-label') === "View LORRAINE-HAMILTON'S FLEET" && verbs.every(v => / /.test(v.getAttribute('aria-label') || v.textContent)), verbs.filter(v => !/ /.test(v.getAttribute('aria-label') || v.textContent)).map(v => name(v.closest('.tel-unit')) + ': ' + v.textContent).join(' | '));
  check('…no chip that knows a name says an id', all.filter(c => !/^(missing|substation)$/.test(c.closest('.tel-unit').dataset.kind) && c.closest('.tel-unit').dataset.ref !== '10-1').every(c => !/(^|[^\w-])\d{1,2}-\d+/.test(c.textContent)), all.map(words).filter(t => /\d-\d/.test(t)).join(' | '));
  check('…one menu a chip, named for it', all.every(c => c.querySelectorAll('.tel-menu').length <= 1) && planet.querySelector('.tel-menu').getAttribute('aria-label') === "More for LORRAINE-HAMILTON'S PLANET");

  /* The menu: what can be done with any object. */
  let copied = '';
  Object.defineProperty(w.navigator, 'clipboard', { configurable: true, value: { writeText: t => { copied = t; } } });
  let m = await menu(w, planet);
  check('the menu holds the other acts: OPEN · CHANNEL · PING ABOUT IT · COPY ID', m.says === 'OPEN | CHANNEL | PING ABOUT IT | COPY ID', m.says);
  await click(w, m.pick('copy id'));
  check('…COPY ID copies the id', copied === '2-6100' && !d.querySelector('.tel-popmenu'), copied);
  m = await menu(w, planet); await click(w, m.pick('open'));
  check('…OPEN opens its page in the Console', routes(w).at(-1) === 'lab/dossier/2-6100', routes(w).join());
  m = await menu(w, planet); await click(w, m.pick('ping about it'), 200);
  check('…PING ABOUT IT opens the Ping about it, in this room', /LORRAINE-HAMILTON'S PLANET/.test(words(d.querySelector('.tel-conv')).split('PING OUTER HARBOUR OPS')[1] || ''));
  m = await menu(w, unit(w, 'k4', '5-3311'));
  check('…a struct has no room of its own: no ROOM', m.says === 'OPEN | PING ABOUT IT | COPY ID', m.says);
  w.Tel.closeMenu();
  check('a name\'s own verb goes where it says: OPEN a guild\'s page, MESSAGE a direct line', (await click(w, vb(guild)), routes(w).at(-1) === 'lab/dossier/0-44') && (await click(w, vb(unit(w, 'k5', '1-88')), 200), w.location.hash === '#comms/dm/1-88'), w.location.hash);
}

/* ── Opened in place: planet, struct, fleet, player, guild ── */
{
  const w = await open(), d = w.document, seen = [];
  w.HTMLElement.prototype.scrollIntoView = function (o) { seen.push([this, o]); };
  let p = await unfold(w, 'k1', '2-6100');
  check('pressing the chip opens it in place: the same line heads the card, now the way back', !!body(p) && chip(p).getAttribute('aria-expanded') === 'true' && name(p) === "LORRAINE-HAMILTON'S PLANET" && !vb(p));
  check('opening a card brings it into view, as little as it takes', seen.some(([n, o]) => p.contains(n) && o && o.block === 'nearest'), String(seen.length));
  const fo = body(p).querySelector('.tel-faceoff');
  check('…the face-off: the raider in red with his hulls, against the planet and why it is open', !!fo && toned(fo, 'KESTREL', 'rival') && fo.querySelectorAll('.tel-hull').length === 2 && fo.querySelector('.tel-pips').getAttribute('aria-label') === 'Health 3 of 3' && /LORRAINE-HAMILTON'S PLANETFLEET AWAY/.test(words(fo)) && toned(fo, 'FLEET AWAY', 'trouble') && !!fo.querySelector('img[src*="shield_vulnerable"]'), fo && words(fo));
  check('…its facts: owner, shield (neutral), ore at stake in grams, structs, the clock to his proof', fact(p, 'owner') === 'LORRAINE-HAMILTON' && fact(p, 'shield') === '62' && factTone(p, 'shield') === '' && fact(p, 'ore at stake') === '418g' && fact(p, 'structs') === '7 / 16' && /^1:(20|1\d)$/.test(fact(p, 'to the proof')) && factTone(p, 'to the proof') === 'trouble', words(body(p)));
  check('…one keycap carrying the plan: WATCH LORRAINE-HAMILTON\'S PLANET', body(p).querySelectorAll('.tel-key').length === 1 && words(plan(p)) === "WATCH LORRAINE-HAMILTON'S PLANET" && (await click(w, plan(p)), last(w, 'mcp_raid_view_open').args.planetId === '2-6100'), words(plan(p)));
  check('…no RALLY while a rally covers it', !act(p, 'rally'));
  w.__EMIT__('matrix::edited', { guild_id: '0-1', room_id: rid('cards'), event_id: '$k3', body: 'Still on 2-6100, shield falling.' }); await settle(w, 80);
  check('the open card outlives a redraw of the conversation', /shield falling/.test(words(row(w, 'k3'))) && !!body(unit(w, 'k1', '2-6100')));
  await click(w, chip(unit(w, 'k1', '2-6100')));
  check('…and folds back to the chip', !body(unit(w, 'k1', '2-6100')) && !!vb(unit(w, 'k1', '2-6100')));

  const s = await unfold(w, 'k4', '5-3311');
  check('a struct opens into its health as pips, its owner, state, ambit and planet by name', body(s).querySelector('.tel-pips').getAttribute('aria-label') === 'Health 1 of 3' && body(s).querySelectorAll('.tel-pips i:not(.off)').length === 1 && fact(s, 'owner') === 'KESTREL' && factTone(s, 'owner') === 'rival' && fact(s, 'state') === 'IDLE' && fact(s, 'ambit') === 'LAND' && fact(s, 'planet') === 'KORRIN II', words(body(s)));
  check('…its plan: VIEW AT KORRIN II, on the map', words(plan(s)) === 'VIEW AT KORRIN II' && (await click(w, plan(s)), last(w, 'mcp_raid_view_open').args.planetId === '2-8840'));

  const f = await unfold(w, 'k5', '9-172'), hulls = [...body(f).querySelectorAll('.tel-hull')], sub = hulls.find(h => /SUBMERSIBLE/i.test(h.title));
  check('a fleet opens into its own hulls, each with its art and pips, named by type and never by id (the planet\'s Tank is not one)', hulls.length === 4 && last(w, 'mcp_raid_state').args.fleetId === '9-172' && /COMMAND SHIP|CMD SHIP/i.test(hulls[0].title) && hulls.some(h => /HIGH ALTITUDE INTERCEPTOR/i.test(h.title)) && !hulls.some(h => /TANK|\d-\d/i.test(h.title)) && fact(f, 'hulls') === '4', hulls.map(h => h.title).join(' | '));
  check('…a hull still building says so', !!sub && (sub.classList.contains('off') || /BUILDING/i.test(sub.title + sub.textContent)), sub && sub.outerHTML.slice(0, 200));
  check('…its Command Ship ONLINE, read from its own hull, and where it is', fact(f, 'Command Ship') === 'ONLINE' && fact(f, 'away at') === "GRAHAM-EDWARDS'S PLANET" && words(plan(f)) === "VIEW GRAHAM-EDWARDS'S PLANET", words(body(f)));

  const k = await unfold(w, 'k5', '1-88', 250);
  check('a rival\'s card: his home by name, 3 attacks on you in red, and that his home is open (RAIDABLE, our opening)', fact(k, 'home') === 'ASHFALL' && fact(k, 'attacks on you') === '3' && factTone(k, 'attacks on you') === 'rival' && fact(k, 'fleet away') === 'RAIDABLE' && factTone(k, 'fleet away') === 'you', words(body(k)));
  check('…his acts: MESSAGE KESTREL the plan, then SEND ALPHA · CHALLENGE · MAP; no INVITE for a rival', words(plan(k)) === 'MESSAGE KESTREL' && acts(k) === 'SEND ALPHA CHALLENGE MAP' && !/INVITE/.test(words(k)), words(plan(k)) + ' / ' + acts(k));
  await click(w, act(k, 'map'));
  check('…MAP shows his home, CHALLENGE opens the Simulator against him', last(w, 'mcp_raid_view_open').args.planetId === '2-8812' && (await click(w, act(unit(w, 'k5', '1-88'), 'challenge')), last(w, 'sim_address_open').args.playerId === '1-88'));
  await click(w, act(unit(w, 'k5', '1-88'), 'send-alpha'), 250);
  check('…SEND ALPHA opens the send ticket to him, over the conversation', /SEND ALPHA TO KESTREL/.test(words(ticket(w))) && !routes(w).length, words(ticket(w)));
  await click(w, press1(ticket(w), 'CANCEL'));

  const l = await unfold(w, 'k10', '1-172');
  check('a guild-mate\'s card: home and fleet by the planets\' names, Alpha in grams, power; not a rival (no CHALLENGE)', fact(l, 'home') === "LORRAINE-HAMILTON'S PLANET" && fact(l, 'fleet') === "AT GRAHAM-EDWARDS'S PLANET" && fact(l, 'alpha') === '88g' && fact(l, 'power') === '1.1KW/2.88KW' && acts(l) === 'SEND ALPHA MAP', words(body(l)));
  const g = await unfold(w, 'k5', '0-44');
  check('a guild\'s card: members, planets, its Alpha with a lower-case mark (3.20Mg), power, OPEN', fact(g, 'members') === '1,204' && fact(g, 'planets') === '988' && fact(g, 'Alpha') === '3.20Mg' && fact(g, 'power') === '41.2MW' && words(plan(g)) === 'OPEN 우주상사 INTERSTELLAR TRADING', words(body(g)));

  /* Our raid on a rival's planet: everything about it is ours to win. */
  const t = await unfold(w, 'k9', '2-5127');
  check('our raid opened: YOU in teal against TALLOW in red, your proof\'s clock in teal', toned(body(t).querySelector('.tel-faceoff'), 'YOU', 'you') && toned(body(t).querySelector('.tel-faceoff'), 'TALLOW', 'rival') && /^0:(40|3\d)$/.test(fact(t, 'to the proof')) && factTone(t, 'to the proof') === 'you', words(body(t)));
  check('…CMD SHIP DOWN in the face-off is our opening (teal), as the chip says it', toned(body(t).querySelector('.tel-faceoff'), 'CMD SHIP DOWN', 'you'), (piece(body(t), 'CMD SHIP DOWN') || {}).className);
  check('…his ore at stake is not our trouble (no yellow)', fact(t, 'ore at stake') === '312g' && factTone(t, 'ore at stake') !== 'trouble', factTone(t, 'ore at stake'));

  /* The keys stay on the chip they opened: two CLUSTER CALLs share a name. */
  const calls2 = [...d.querySelectorAll('.tel-unit[data-kind="work"]')];
  chip(calls2[0]).focus(); await press(w, chip(calls2[0]), 'Enter', 150);
  check('Enter opens the chip under the keys, and the keys stay on that chip, never on another of the same name', calls2.length === 2 && !!body(calls2[0]) && !body(calls2[1]) && d.activeElement === chip(calls2[0]), d.activeElement && d.activeElement.outerHTML.slice(0, 160));
  await press(w, d.activeElement, ' ', 120);
  check('…and Space folds it, the keys still on it', !body(calls2[0]) && d.activeElement === chip(calls2[0]));
}

/* ── Live, in place: what a chip says is read again and repainted where it stands ── */
{
  const w = await open(), pdc = unit(w, 'k4', '5-3311'), planet = unit(w, 'k1', '2-6100'), C = w.__CARDS__;
  C.REFS['5-3311'].destroyed = true; C.REFS['5-3311'].work_text = null; C.REFS['2-6100'].raided = false; C.REFS['2-6100'].shield = 71;
  await w.Tel.facts.refresh(); await settle(w, 120);
  check('an object read again repaints its chip in place (DESTROYED in yellow, the raid over: the owner and SHIELD 71)', unit(w, 'k4', '5-3311') === pdc && read(pdc) === 'DESTROYED · AT KORRIN II' && toned(chip(pdc), 'DESTROYED', 'trouble') && unit(w, 'k1', '2-6100') === planet && read(planet) === 'LORRAINE-HAMILTON · SHIELD 71' && !chip(planet).classList.contains('trouble'), read(pdc) + ' | ' + read(planet));
}

/* ── Every id a row: an id-only message never prints a bare id line, and never loses one ── */
{
  let gate = null; const waits = new Promise(r => { gate = r; });
  const w = await open({}, { before: w => {
    const L = w.__CARDS__.lines, M = w.__MSG__, ILEX = { id: '1-322', name: 'Ilex', tag: 'OH', pfp: null };
    L.push(M.msg('n1', ILEX, '5-77777', 1), M.msg('n2', ILEX, 'Watch 5-33333 now', 0.9), M.msg('n3', ILEX, Array.from({ length: 14 }, (x, i) => '6-' + (100 + i)).join(' '), 0.8),
      M.msg('n4', ILEX, 'Found it', 0.7, { work: { kind: 'done', task: 'MINE', object: '5-301', helper: '1-322', block_start: 2612000 } }));
    const door = w.__TAURI__.core.invoke;
    w.__TAURI__.core.invoke = (c, a) => (c === 'matrix_refs' && (a.ids || []).includes('5-77777') ? waits.then(() => door(c, a)).then(r => { r.refs.push({ id: '5-77777', kind: 'struct', type_name: 'Tank', title: 'Tank', ambit: 'land', health: 3, max_health: 3, online: true, owner: '1-194', planet_id: '2-8840', rows: [] }); return r; }) : door(c, a));
  } });
  const k10 = [...row(w, 'k10').querySelectorAll('.tel-unit')].map(u => u.dataset.kind).join(' '), miss = unit(w, 'k10', '5-33333'), k11 = unit(w, 'k11');
  check('an id-only message draws one row per id in order: the known as their chips, the rest as the same row', k10 === 'player planet fleet guild missing missing' && !/1-172/.test(words(row(w, 'k10'))), k10);
  check('…what is not there says so by its kind: STRUCT 5-33333 NOT FOUND; a kind with no card NO DETAIL', name(miss) === 'STRUCT 5-33333' && read(miss) === 'NOT FOUND' && name(unit(w, 'k10', '3-43')) === 'REACTOR 3-43' && read(unit(w, 'k10', '3-43')) === 'NO DETAIL' && read(unit(w, 'k12', '5-34')) === 'NOT FOUND', words(row(w, 'k10')));
  check('…kinds with no card are never asked for', !calls(w, 'matrix_refs').some(c => (c.args.ids || []).some(id => /^(3|6|7|8)-/.test(id))));
  check('…three or more it cannot draw are ONE row, each id whole; COPY takes them all', row(w, 'k11').querySelectorAll('.tel-unit').length === 1 && name(k11) === '4 OBJECTS' && read(k11) === 'NO DETAIL · 8-21 · 8-1 · 7-2 · 6-2' && vb(k11).getAttribute('aria-label') === 'Copy 8-21, 8-1, 7-2, 6-2', words(k11));
  let copied = ''; Object.defineProperty(w.navigator, 'clipboard', { configurable: true, value: { writeText: t => { copied = t; } } });
  await click(w, vb(k11));
  check('…COPY copies the ids', copied === '8-21 8-1 7-2 6-2', copied);
  check('…a long list of ids loses none of them (their body is not printed, so the rows are all there is)', Array.from({ length: 14 }, (x, i) => '6-' + (100 + i)).every(id => words(row(w, 'n3')).includes(id)), words(row(w, 'n3')));
  check('…a sentence keeps its words, and an object nobody has draws no chip', /Watch 5-33333 now/.test(words(row(w, 'n2'))) && !unit(w, 'n2'));
  check('an id not read yet is a row at once: STRUCT 5-77777 · READING', name(unit(w, 'n1')) === 'STRUCT 5-77777' && read(unit(w, 'n1')) === 'READING', words(row(w, 'n1')));
  gate(); await settle(w, 250);
  check('…and becomes that object\'s chip in its place once it is read', unit(w, 'n1').dataset.kind === 'struct' && name(unit(w, 'n1')) === 'TANK' && read(unit(w, 'n1')) === 'ONLINE · AT KORRIN II' && words(vb(unit(w, 'n1'))) === 'VIEW', words(row(w, 'n1')));
  check('a finished proof is a line the game says, not a card', row(w, 'n4').dataset.play === 'proof' && !unit(w, 'n4') && /^\/\/ .*mine/i.test(words(row(w, 'n4').querySelector('.said'))), words(row(w, 'n4')));
  const st = unit(w, 'k13', '4-1'), of = unit(w, 'k14', '10-1');
  check('a substation with no name of its own is STATION 4-1 as in the Console, never a bare 4-1, the kind said once', name(st) === 'STATION 4-1' && !/STATION/.test(read(st)), words(st));
  check('…OPEN opens it', (await click(w, vb(st)), routes(w).at(-1) === 'lab/dossier/4-1'), routes(w).join());
  check('an offer whose seller has no name is OFFER 10-1 (never 1-170\'S OFFER 10-1)', name(of) === 'OFFER 10-1' && !/'S OFFER/.test(words(of)), words(of));
  check('…priced in its own whole coin, for a day: one 1 KW step at 1 base unit a block is 0.016364 BLEEP, never 0', read(of) === '1.0KW FOR A DAY · 0.016364 BLEEP · YOU HAVE 0 BLEEP' && toned(chip(of), 'YOU HAVE 0 BLEEP', 'trouble'), read(of));
  check('…a guild\'s token you do not hold shuts RENT before anything is signed, and says why', vb(of).getAttribute('aria-disabled') === 'true' && /You have 0 BLEEP, it costs 0\.016364 BLEEP/.test(vb(of).title), vb(of).outerHTML);
  const oc = await unfold(w, 'k14', '10-1');
  check('…opened: whose it is, the steps it sells in, its price for a kilowatt a day, what you hold', fact(oc, 'seller') === '1-170' && fact(oc, 'on offer') === '1.0KW TO 3.0MW' && fact(oc, 'steps') === '1.0KW' && fact(oc, 'a kW a day') === '0.0163 BLEEP' && fact(oc, 'you have') === '0 BLEEP' && words(plan(oc)) === 'RENT 1.0KW FOR A DAY · 0.016364 BLEEP', words(body(oc)));
}

/* ── A rally: the sign-up sheet ── */
{
  const w = await open(), C = w.__CARDS__, sheet = () => row(w, 'k2').querySelector('.tel-rally'), on = k => sheet().querySelector('[data-act="' + k + '"]');
  const line = label => { const kids = [...sheet().querySelector('.tel-sheet').children], i = kids.findIndex(k => words(k) === label); return i < 0 ? '' : words(kids[i + 1]); };
  check('a rally is its own sheet: what it defends by name, the raid\'s one clock, the caller\'s words over it', !!sheet() && /^RALLY\s*DEFEND LORRAINE-HAMILTON'S PLANET\s*1:(20|1\d)$/.test(words(sheet().querySelector('.tel-chip'))) && sheet().querySelector('[data-clock="2-6100"]').getAttribute('role') === 'timer' && /Hit his home while he is out\./.test(words(row(w, 'k2'))), words(sheet()));
  check('…who called it (the message is theirs), and who is raiding: KESTREL', /TERN/.test(words(row(w, 'k2').querySelector('.who'))) && /KESTREL/i.test(words(sheet())), words(sheet()));
  check('…the counter-raid on his home, open; who will hash it; how many answered (never a wanted count)', /^KORRIN II\s*open$/.test(line('COUNTER')) && toned(sheet(), 'KORRIN II', 'rival') && sheet().querySelectorAll('.faces .tel-face').length === 2 && /will hash/.test(line('HASH')) && /14 answered/.test(words(sheet())) && !/OF 20/.test(words(sheet())), words(sheet()));
  check('…the faces are named', [...sheet().querySelectorAll('.faces .tel-face')].map(f => f.title).join(' ') === 'ILEX TERN');
  await click(w, on('claim'));
  check('CLAIM asks once, in place, and says what it costs you: your home opens (our trouble, yellow); nothing sent yet', /Your home opens while your fleet is away/.test(words(sheet())) && !!sheet().querySelector('.why.trouble') && words(on('claim-yes')) === 'CLAIM KORRIN II' && !calls(w, 'mcp_rally_claim').length, words(sheet()));
  w.__EMIT__('matrix::edited', { guild_id: '0-1', room_id: rid('cards'), event_id: '$k3', body: 'Still there.' }); await settle(w, 80);
  check('…the question outlives a redraw of the conversation, and CANCEL takes it back', !!on('claim-yes') && (await click(w, on('cancel')), !on('claim-yes') && !!on('claim')));
  await click(w, on('claim')); await click(w, on('claim-yes'), 250);
  const c = last(w, 'mcp_rally_claim');
  check('…confirmed, it claims the slot in the guild\'s room, as you', !!c && c.args.eventId === '$k2' && c.args.release === false && calls(w, 'mcp_rally_claim').length === 1, JSON.stringify(c));
  check('…the sheet says it is yours; the plan is the raid itself; RELEASE, and no CAN\'T', /^YOU\s*on KORRIN II$/.test(line('COUNTER')) && toned(sheet(), 'YOU', 'you') && words(on('launch')) === 'LAUNCH THE RAID ON KORRIN II' && !!on('release') && !on('cant') && !on('claim'), words(sheet()));
  check('…and offers to tell the room', /claimed the counter-raid on Korrin II/i.test(words(w.document.querySelector('.tel-tell'))), words(w.document.querySelector('.tel-tell')));
  await click(w, on('launch'), 300);
  check('LAUNCH opens the one raid ticket on their home, signing in place', /RAID KORRIN II/.test(words(ticket(w))) && /ORE TO WIN/.test(words(ticket(w))) && last(w, 'mcp_ticket_preview').args.act === 'raid' && last(w, 'mcp_ticket_preview').args.args.planet === '2-8840' && !routes(w).length, words(ticket(w)));
  await click(w, press1(ticket(w), 'CANCEL'));
  await click(w, on('release'), 250);
  check('RELEASE gives the slot back (release: true), and it is open again', last(w, 'mcp_rally_claim').args.release === true && !!on('claim') && /open/.test(line('COUNTER')), words(sheet()));

  /* Someone else takes it: their reaction is heard and the sheet repaints. */
  C.claim = { player: '1-5', name: 'Pike' };
  w.__EMIT__('matrix::reactions', { guild_id: '0-1', room_id: rid('cards'), event_id: '$k2', reactions: [{ key: ':raiding:', count: 1, mine: false, who: ['Pike'] }] }); await settle(w, 300);
  check('a claim by another member repaints it: PIKE on KORRIN II, nothing left to claim, launch or release', /^PIKE\s*on KORRIN II$/.test(line('COUNTER')) && !on('claim') && !on('launch') && !on('release') && !!on('hash'), words(sheet()));
  check('…HASH is still yours to join, by name', words(on('hash')) === 'JOIN' && on('hash').getAttribute('aria-label') === 'Hash the proof on KORRIN II');
  await click(w, on('hash'), 250);
  check('…JOIN answers the rally at once (:contributing:, a guild message, no ticket), and becomes LEAVE', last(w, 'mcp_rally_answer').args.answer === ':contributing:' && last(w, 'mcp_rally_answer').args.on === true && last(w, 'mcp_rally_answer').args.eventId === '$k2' && !ticket(w) && words(on('hash')) === 'LEAVE', words(sheet()));
  await click(w, on('hash'), 250);
  check('…LEAVE takes it back (on: false)', last(w, 'mcp_rally_answer').args.on === false && words(on('hash')) === 'JOIN');
  await click(w, on('cant'), 250);
  check('CAN\'T answers :cant:', last(w, 'mcp_rally_answer').args.answer === ':cant:' && last(w, 'mcp_rally_answer').args.on === true);
  await click(w, on('watch'));
  check('WATCH opens the map on the raid it answers', last(w, 'mcp_raid_view_open').args.planetId === '2-6100');
  w.__CARDS__.claim = null; w.__FIX__.mcp_rally_claim = () => { throw new Error('Pike holds it already.'); }; await again(w);
  await click(w, on('claim')); await click(w, on('claim-yes'), 250);
  check('a refused claim says why on the sheet, and can be tried again', /Pike holds it already/.test(words(sheet().querySelector('.tel-status.trouble'))) && !!on('claim'), words(sheet()));
  check('the words a stranger wrote go in as text', !row(w, 'k2').querySelector('b, script, img[src="x"]'));
}

/* ── RALLY from a raided guild-mate's planet when no rally covers it: the one rally ticket ── */
{
  const w = await open({}, { before: w => { w.__CARDS__.rallyOpen = false; } });
  const p = await unfold(w, 'k1', '2-6100', 300);
  check('a raided guild-mate\'s planet offers RALLY when your rank may call one and none covers it', !!act(p, 'rally') && act(p, 'rally').getAttribute('aria-label') === "Rally the guild to LORRAINE-HAMILTON'S PLANET", acts(p));
  await click(w, act(p, 'rally'), 250);
  check('…it opens the rally ticket: raided by, call for, their home', /RALLY THE GUILD/.test(words(ticket(w))) && /RAIDED BYKESTREL/.test(words(ticket(w))) && /RAID THEIR HOME/.test(words(ticket(w))), words(ticket(w)));
  await click(w, press1(ticket(w), 'POST RALLY'), 250);
  const r = last(w, 'matrix_rally_post');
  check('…and posts it to the guild\'s room, on the roster\'s own observation of the raid', !!r && r.args.planet === '2-6100' && r.args.home === '2-8840' && r.args.asks.includes('raid'), JSON.stringify(r));
}

/* ── A Cluster call: CONTRIBUTE, then the state in its place ── */
const RUNS = { matrix_work_status: { known: true, live: true, current: 2612000 } };
{
  const w = await open(RUNS), call = () => unit(w, 'k7', 'work');
  check('a Cluster call: its proof and where by name, and CONTRIBUTE (ours: teal)', name(call()) === 'CLUSTER CALL' && read(call()) === 'RAID PROOF ON KORRIN II' && words(vb(call())) === 'CONTRIBUTE' && chip(call()).classList.contains('you'), words(call()));
  await unfold(w, 'k7', 'work');
  check('…opened: the proof, whose it is, where, how your Cluster stands; HASH THE PROOF ON KORRIN II', fact(call(), 'to hash') === 'RAID PROOF' && fact(call(), 'for') === "LORRAINE-HAMILTON'S FLEET" && fact(call(), 'on') === 'KORRIN II' && fact(call(), 'your Cluster') === 'ALONE' && words(plan(call())) === 'HASH THE PROOF ON KORRIN II', words(call()));
  await click(w, chip(call())); await click(w, vb(call()), 150);
  const a = last(w, 'matrix_work_accept');
  check('…contributing takes that very call, and the state replaces the button, never both', a.args.offerEvent === '$k7' && a.args.objectId === '9-172' && a.args.task === 'RAID' && a.args.blockStart === 2612000 && a.args.targetId === '2-8840' && /CONTRIBUTING/.test(read(call())) && !vb(call()), JSON.stringify(a.args) + words(call()));
  const own = unit(w, 'k8', 'work');
  check('your own call asks the others: YOUR CALL, no CONTRIBUTE; a proof with no target is named by its struct', read(own) === 'MINE PROOF ON ORE EXTRACTOR · YOUR CALL' && !vb(own) && !plan(await unfold(w, 'k8', 'work')), words(own));

  const w2 = await open(RUNS, { before: w => { w.__CARDS__.inSync = true; } }), c2 = () => unit(w2, 'k7', 'work');
  check('in sync, your Cluster hashes it by itself: said, with no button', /YOU ARE HASHING IT/.test(read(c2())) && !vb(c2()), words(c2()));
  w2.__CARDS__.stalled = true; await again(w2);
  check('…a stalled node is not in sync: nothing claimed, CONTRIBUTE offered', !/HASHING IT/.test(read(c2())) && words(vb(c2())) === 'CONTRIBUTE', words(c2()));
  check('…and the card says BEHIND, in yellow', (await unfold(w2, 'k7', 'work'), fact(c2(), 'your Cluster') === 'BEHIND' && factTone(c2(), 'your Cluster') === 'trouble'));

  const w3 = await open({ matrix_work_status: { known: true, live: true, current: 2612400 } }, { before: w => { w.__CARDS__.inSync = true; } }), c3 = unit(w3, 'k7', 'work');
  check('a call that moved on says so, with no CONTRIBUTE and no claim that you are hashing it', /MOVED ON$/.test(read(c3)) && !/HASHING|CONTRIBUTING/.test(words(c3)) && !vb(c3), words(c3));

  const w4 = await open(Object.assign({ matrix_work_accept: () => { throw new Error('That proof is already found.'); } }, RUNS)), c4 = () => unit(w4, 'k7', 'work');
  await click(w4, vb(c4()), 150);
  check('a refused CONTRIBUTE says why under the chip, and can be pressed again', /That proof is already found/.test(words(c4().querySelector('.tel-status'))) && !!vb(c4()) && !vb(c4()).hasAttribute('aria-disabled'), words(c4()));
}

/* ── An ask for power: one line, ADD where you may ── */
{
  const w = await open({}, { hash: at('ash') }), ask = () => w.document.querySelector('[data-ask="$ask1"]');
  check('an ask for power is one line: who, that they are short, by how much; ADD says for whom', /Larch is short 20W\./i.test(words(ask().querySelector('.said'))) && toned(ask(), '20W', 'trouble') && words(ask().querySelector('[data-act="add-power"]')) === 'ADD 20W' && ask().querySelector('[data-act="add-power"]').getAttribute('aria-label') === 'Add 20W of power for LARCH', words(ask()));
  await click(w, ask().querySelector('[data-act="add-power"]'), 300);
  check('…ADD opens the prefilled ticket for the one who asked, over the conversation', /LARCH/i.test(words(ticket(w))) && /POWER/i.test(words(ticket(w))) && !routes(w).length, words(ticket(w)));
  await click(w, press1(ticket(w), 'CANCEL'));
  w.NeedsView = undefined; await click(w, ask().querySelector('[data-act="add-power"]'), 300);
  check('…and without Needs you, the person\'s own ADD POWER ticket', /ADD POWER FOR LARCH/.test(words(ticket(w))) && !!press1(ticket(w), 'ALLOCATE'), words(ticket(w)));
  const w2 = await open({ mcp_power_ask_state: { mine: null, answerable: [] } }, { hash: at('ash') });
  check('…no ADD where you may not', !!w2.document.querySelector('[data-ask="$ask1"]') && !w2.document.querySelector('[data-ask="$ask1"] [data-act="add-power"]'));
}

/* ── An offer of power: what a rent costs, its ticket, then the rental ── */
const RICH = { terminal_energy: { player_id: '1-194', substation: { id: '4-1', connections: 5078 }, wallet_g: 24180, block_secs: 5.3, headroom_mw: 25940811565, rentals: [], rented_mw: 0 } };
{
  const w = await open(RICH), offer = () => unit(w, 'k6', '10-31');
  check('an offer is its seller\'s by name; its reading is what the least rent costs, for a day or the offer\'s longest, in grams (lower-case g)', name(offer()) === "SABLE'S OFFER" && read(offer()) === '250W FOR 14 H 43 MIN · 2,500g', words(offer()));
  check('…its one verb RENT, the plan its accessible name', words(vb(offer())) === 'RENT' && vb(offer()).getAttribute('aria-label') === 'RENT 250W FOR 14 H 43 MIN · 2,500g' && !vb(offer()).hasAttribute('aria-disabled'), vb(offer()).outerHTML);
  await unfold(w, 'k6', '10-31', 200);
  check('its card: seller, what is on offer as a range in words, the rate, where it lands; no form', fact(offer(), 'seller') === 'SABLE' && fact(offer(), 'on offer') === '250W TO 3.2KW' && fact(offer(), 'a kW a day') === '16.30kg' && !fact(offer(), 'steps') && fact(offer(), 'lands on') === 'YOUR STATION' && !body(offer()).querySelector('input') && words(plan(offer())) === 'RENT 250W FOR 14 H 43 MIN · 2,500g', words(body(offer())));
  check('…the term is counted at the chain\'s measured block time (5.3 s: 1 H 28 MIN TO 14 H 43 MIN)', fact(offer(), 'term') === '1 H 28 MIN TO 14 H 43 MIN', fact(offer(), 'term'));
  check('…its other acts: MARKET, MESSAGE; AGREEMENTS in its menu', acts(offer()) === 'MARKET MESSAGE' && act(offer(), 'message').getAttribute('aria-label') === 'Message SABLE' && /^AGREEMENTS \| MARKET/.test((await menu(w, offer())).says)); w.Tel.closeMenu();
  await click(w, act(offer(), 'market'));
  check('…MARKET opens the offer in the Console\'s market', routes(w).at(-1) === 'energy/market/10-31', routes(w).join());
  const n = routes(w).length;
  await click(w, plan(offer()), 200);
  const tk = ticket(w), cap = tk.querySelector('input[aria-label="Capacity in watts"]'), blk = tk.querySelector('input[aria-label="Blocks"]'), type = async (i, v) => { i.value = v; i.dispatchEvent(new w.Event('input', { bubbles: true })); await settle(w, 60); };
  check('RENT opens its ticket right here, with the figures to set: watts, blocks, how long, where it lands, the total', /RENT POWER/i.test(words(tk)) && cap.value === '250' && blk.value === '10000' && /LASTS14 H 43 MIN/.test(words(tk)) && /LANDS ONYOUR STATION(STATION 4-\d+)*/.test(words(tk)) && !/YOUR STATIONYOUR STATION/.test(words(tk)) && /TOTAL2,500\s*g/.test(words(tk)) && /YOU HAVE24,180\s*g/.test(words(tk)) && routes(w).length === n, words(tk));
  await click(w, press1(tk, 'SHORTEST'), 60);
  check('…SHORTEST sets the offer\'s least term', blk.value === '1000' && /LASTS1 H 28 MIN/.test(words(tk)) && /TOTAL250\s*g/.test(words(tk)), words(tk));
  await type(cap, '400');
  check('…typing a figure re-prices it', /TOTAL400\s*g/.test(words(tk)), words(tk));
  await type(cap, '100');
  check('…a figure outside the offer says which limit and rents nothing', /250W TO 3\.2KW/.test(words(tk)) && /ITS LEAST IS 250W/.test(words(tk)) && (await click(w, press1(tk, 'RENT'), 150), !calls(w, 'mcp_energy_rent').length), words(tk));
  await type(cap, '400'); await click(w, press1(ticket(w), 'RENT'), 250);
  const r = last(w, 'mcp_energy_rent');
  check('…and rents on exactly those terms', !!r && r.args.capacity === 400000 && r.args.duration === 1000 && r.args.providerId === '10-31', JSON.stringify(r));

  /* More than you hold. */
  const wp = await open(), poor = () => unit(wp, 'k6', '10-31');
  check('a rent you cannot pay: the chip says why in words (YOU HAVE 5g, yellow), RENT is shut and opens no ticket', read(poor()) === '250W FOR 14 H 43 MIN · 2,500g · YOU HAVE 5g' && toned(chip(poor()), 'YOU HAVE 5g', 'trouble') && vb(poor()).getAttribute('aria-disabled') === 'true' && /You have 5g/.test(vb(poor()).title) && (await click(wp, vb(poor()), 120), !ticket(wp)), words(poor()));
  await unfold(wp, 'k6', '10-31', 200);
  check('…and so does the card, its keycap shut (our trouble: yellow, never red)', fact(poor(), 'you have') === '5g' && factTone(poor(), 'you have') === 'trouble' && plan(poor()).getAttribute('aria-disabled') === 'true' && /You have 5g/.test(plan(poor()).title), words(body(poor())));

  /* Rented: the same chip is the rental. */
  const w2 = await open(RICH, { before: w => { w.__CARDS__.rented = true; } }), rent = () => unit(w2, 'k6', '10-31');
  /* (The rentals are read apart from the messages: wait for theirs, not for a length of time.) */
  for (let i = 0; i < 40 && !/RENTAL/.test(words(rent())); i++) await settle(w2, 50);
  check('a rented offer is the rental: its power, what is left in hours and minutes, EXTEND (never RENEW); yours, teal', name(rent()) === 'RENTAL 11-412' && read(rent()) === '500W · ENDS IN 1 H 18 MIN' && words(vb(rent())) === 'EXTEND' && chip(rent()).classList.contains('you'), words(rent()));
  await unfold(w2, 'k6', '10-31', 250);
  check('…its card: from whom, how much, what is left with its bar, where it lands', fact(rent(), 'from') === 'SABLE' && fact(rent(), 'arriving') === '500W' && fact(rent(), 'left') === '1 H 18 MIN' && fact(rent(), 'lands on') === 'YOUR STATION' && !!body(rent()).querySelector('.tel-meter') && acts(rent()) === 'SET POWER END', words(body(rent())));
  check('…its plan says how much longer and what that costs: all the offer has left, 9,112 blocks', /^EXTEND BY 13 H 2\d MIN · 4,556g/.test(words(plan(rent()))), words(plan(rent())));
  await click(w2, act(rent(), 'end'), 200);
  check('…END opens its ticket on the agreement: the power you lose', /END RENTAL 11-412/.test(words(ticket(w2))) && /YOU LOSE500W/.test(words(ticket(w2))), words(ticket(w2)));
  await click(w2, press1(ticket(w2), 'CANCEL'), 100);
  await click(w2, act(rent(), 'set-power'), 200);
  check('…SET POWER opens its own', /SET POWER · RENTAL 11-412/.test(words(ticket(w2))) && /NOW500W · ENDS IN 1 H 18 MIN/.test(words(ticket(w2))), words(ticket(w2)));
  await click(w2, press1(ticket(w2), 'CANCEL'), 100);
  await click(w2, plan(rent()), 200);
  const et = words(ticket(w2));
  check('…EXTEND\'s ticket adds up with the card: IN 1 H 18 MIN now, IN 14 H 43 MIN after, 4,556g, and what you hold; more than you hold is refused', /EXTEND RENTAL 11-412/.test(et) && /ENDS NOWIN 1 H 18 MIN/.test(et) && /ENDS AFTERIN 14 H 4\d MIN/.test(et) && /COSTS4,556\s*g/.test(et) && /YOU HAVE2,418\.5g/.test(et) && /IT COSTS 4,556g, YOU HAVE 2,418\.5g/.test(et), et);

  /* Under an hour left is our trouble: the words and the colour are the same count of time. */
  const w3 = await open(RICH, { before: w => { w.__CARDS__.rented = true; const door = w.__TAURI__.core.invoke; w.__TAURI__.core.invoke = (c, a) => (c === 'terminal_agreements' ? door(c, a).then(r => { for (const x of r.bought) x.blocks_remaining = 650; return r; }) : door(c, a)); } }), soon = unit(w3, 'k6', '10-31');
  /* The rental is its own read: on a busy machine it can answer after the card is drawn. */
  for (let i = 0; i < 40 && !/ENDS IN/.test(read(soon)); i++) await settle(w3, 100);
  check('a rental with under an hour left says so in yellow (650 blocks: ENDS IN 57 MIN)', toned(chip(soon), 'ENDS IN 57 MIN', 'trouble'), read(soon) + ' ' + ((piece(chip(soon), 'ENDS IN 57 MIN') || {}).className || 'plain'));
}

/* ── v0.24: an offer sold in steps, for a guild's token ── */
{
  const inv = n => a => ({ player: { player_id: a.player }, bank_error: null, assets: [{ denom: 'uguild.0-1', amount: n, amount_exact: String(n) }] });
  const w = await open(Object.assign({ mcp_inventory: inv(100000) }, RICH)), offer = () => unit(w, 'k14', '10-1'), type = async (i, v) => { i.value = v; i.dispatchEvent(new w.Event('input', { bubbles: true })); await settle(w, 60); };
  for (let i = 0; i < 40 && vb(offer()).hasAttribute('aria-disabled'); i++) await settle(w, 50);
  await click(w, vb(offer()), 200);
  const tk = ticket(w), cap = tk.querySelector('input[aria-label="Capacity in watts"]'), blk = tk.querySelector('input[aria-label="Blocks"]');
  check('RENT opens on a step for a day, with the steps, lengths to press and what you hold in whole coins', cap.value === '1000' && blk.value === String(w.CommsActs.day()) && /1\.0KW TO 3\.0MW · STEPS OF 1\.0KW/.test(words(tk)) && /SHORTEST1 DAY7 DAYS30 DAYSLONGEST/.test(words(tk)) && /YOU HAVE0\.1 BLEEP/.test(words(tk)), words(tk));
  await type(cap, '1500');
  check('…half a step is refused with the reason', /IT IS SOLD IN STEPS OF 1\.0KW/.test(words(tk)) && (await click(w, press1(tk, 'RENT'), 150), !calls(w, 'mcp_energy_rent').length), words(tk));
  await type(cap, '10000');
  check('…more than your tokens cover is refused before it is signed', /IT COSTS 0\.\d+ BLEEP, YOU HAVE 0\.1 BLEEP/.test(words(tk)) && (await click(w, press1(tk, 'RENT'), 150), !calls(w, 'mcp_energy_rent').length), words(tk));
  await click(w, press1(tk, 'CANCEL'), 100);
  /* SET POWER on a rental sold in steps: whole steps, inside the offer's range and term. */
  const terms = { agreement: '11-9', owner: '1-194', provider: '10-1', capacity: '5000000', rate: '1', denom: 'uguild.0-1', denom_display: 'Bleep', rate_capacity: '1000000', end_block: '2700000' };
  const w2 = await open({ terminal_agreement_terms: () => terms, mcp_inventory: inv(100000) });
  w2.__TAURI__.core.invoke = (d => (c, a) => (c === 'terminal_agreement_terms' ? Promise.resolve(terms) : d(c, a)))(w2.__TAURI__.core.invoke);
  w2.CommsActs.setPower('11-9', { blocks_remaining: 90000, start_block: 2600000, end_block: 2700000 }, { capacity_min: 1000000, capacity_max: 3000000000, duration_min: 100, duration_max: 1000000 }); await settle(w2, 200);
  const sp = ticket(w2), pw = sp.querySelector('input'), set = async v => { pw.value = v; pw.dispatchEvent(new w2.Event('input', { bubbles: true })); await settle(w2, 60); };
  check('SET POWER opens on half of it in whole steps, and says the step', pw.value === '2.0KW' && /SOLD IN STEPS OF1\.0KW/.test(words(sp)), pw.value + ' ' + words(sp));
  await set('2500'); check('…half a step is refused', /IT IS SOLD IN STEPS OF 1\.0KW/.test(words(sp)), words(sp));
  await set('5KW'); check('…the power it has is no change', /THAT IS THE POWER IT HAS/.test(words(sp)), words(sp));
  await set('0.4KW'); await click(w2, press1(sp, 'SET POWER'), 120); check('…and none of it was signed', !calls(w2, 'terminal_change_agreement').length);
  w2.CommsActs.renew('11-9', { blocks_remaining: 90000, start_block: 2600000, end_block: 2700000 }, 1000000); await settle(w2, 200);
  check('EXTEND in a guild\'s token: a day, in whole coins by name, with what you hold', ticket(w2).querySelector('input').value === String(w2.CommsActs.day()) && /COSTS0\.0\d+ BLEEP/.test(words(ticket(w2))) && /YOU HAVE0\.1 BLEEP/.test(words(ticket(w2))), words(ticket(w2)));
}

/* ── A battle ── */
{
  const w = await open({}, { before: w => {
    const TERN = { id: '1-61', name: 'Tern', tag: 'OH', pfp: null }, sim = o => ({ sim: Object.assign({ v: 1, kind: 'challenge', battle: 'mirror-1', name: 'Mirror match', difficulty: 'hard', block_ms: 6000, units: [9, 9], link: 'https://structs.app/sim/mirror-1' }, o) });
    w.__CARDS__.lines.push(w.__MSG__.msg('s1', TERN, 'https://structs.app/sim/mirror-1', 1, sim({})), w.__MSG__.msg('s2', TERN, 'https://structs.app/sim/mirror-1', 0.5, sim({ kind: 'invite' })));
    w.__CARDS__.lines.unshift(w.__MSG__.msg('s0', TERN, 'https://structs.app/sim/mirror-1', 71 * 1440, sim({})));
  } });
  const res = unit(w, 'k16', 'sim');
  check('a battle\'s result leads with how it went, in the poster\'s side (a guild-mate\'s win: WON, teal), then the haul', name(res) === 'SPEARPOINT' && read(res) === 'WON · 02:31 · 1 OF 9 LOST' && toned(chip(res), 'WON', 'you') && !/structs\.app/.test(words(row(w, 'k16'))), words(res));
  check('a challenge says its sides and its rules; an open lobby that it is open; an old one how long ago', read(unit(w, 's1', 'sim')) === '9 V 9 · HARD' && read(unit(w, 's2', 'sim')) === '9 V 9 · LOBBY OPEN' && /^9 V 9 · 71 D/.test(read(unit(w, 's0', 'sim'))), ['s0', 's1', 's2'].map(k => read(unit(w, k, 'sim'))).join(' | '));
  await click(w, vb(res), 250);
  const u = () => unit(w, 'k16', 'sim');
  check('OPEN reads the battle and opens the card: its rules once, the best run, and what you may do', last(w, 'matrix_sim_thread').args.eventId === '$k16' && fact(u(), 'rules') === 'HARD' && (words(u()).match(/HARD/g) || []).length === 1 && fact(u(), 'best run') === 'TERN 02:10' && words(plan(u())) === 'PRACTICE SPEARPOINT', words(u()));
  await click(w, plan(u()), 250);
  check('…PRACTICE opens the Simulator on it', !!last(w, 'sim_challenge_open') && last(w, 'sim_challenge_open').args.eventId === '$k16' && /Simulator opened/.test(words(u())), words(u()));

  const wf = await open({ matrix_sim_thread: () => { throw new Error('That battle is gone.'); } }), uf = () => unit(wf, 'k16', 'sim');
  await click(wf, vb(uf()), 700);
  const n = calls(wf, 'matrix_sim_thread').length;
  check('a battle that cannot be read is asked for once or twice, never again and again', n >= 1 && n <= 3, n + ' reads in 0.7 s');
  check('…and the card says why', /That battle is gone/.test(words(uf())), words(uf()));
}

/* ── A ping: a call-out about an object ── */
{
  const w = await open({}, { before: w => {
    const M = w.__MSG__, TERN = { id: '1-61', name: 'Tern', tag: 'OH', pfp: null }, ping = (id, p, ago) => w.__CARDS__.lines.push(M.msg(id, TERN, 'Ping', ago, { ping: Object.assign({ v: 1, subject: null, refs: [], note: '' }, p) }));
    ping('p1', { kind: 'status', refs: [{ kind: 'planet', id: '2-8840' }, { kind: 'fleet', id: '9-172' }], note: 'holding <b>here</b>' }, 0.9);
    ping('p2', { kind: 'raid_warning', subject: { kind: 'planet', id: '2-6100' } }, 0.8);
    ping('p3', { kind: 'need_power', subject: { kind: 'substation', id: '4-1' } }, 0.7);
    ping('p4', { kind: 'target', subject: { kind: 'player', id: '1-88' } }, 0.6);
    ping('p5', { kind: 'status', comparison: [{ player_id: '1-61', order_name: 'Autoraid', outcome: 'refused' }, { player_id: '1-322', order_name: 'Autoraid', outcome: 'confirmed' }] }, 0.5);
  } });
  const p1 = unit(w, 'p1', 'ping'), p2 = unit(w, 'p2', 'ping'), p3 = unit(w, 'p3', 'ping'), p4 = unit(w, 'p4', 'ping'), p5 = unit(w, 'p5', 'ping');
  check('a STATUS ping: its first subject by name, +1 for the rest, one verb, never an id', name(p1) === 'STATUS' && read(p1) === 'KORRIN II +1' && words(vb(p1)) === 'WATCH' && !/\d-\d/.test(words(chip(p1))) && !/Ping/.test(words(row(w, 'p1').querySelector('p'))), words(p1));
  check('…the note in the caller\'s own words, as text', words(p1.querySelector('.said')) === 'holding <b>here</b>' && !p1.querySelector('b'), words(p1));
  check('…its verb goes to its subject', (await click(w, vb(p1)), last(w, 'mcp_raid_view_open').args.planetId === '2-8840') && vb(p1).getAttribute('aria-label') === 'Watch KORRIN II');
  check('a RAID WARNING is our trouble (yellow) and says it is under raid; a TARGET is a rival (red); a need for power yellow', chip(p2).classList.contains('trouble') && read(p2) === "LORRAINE-HAMILTON'S PLANET · UNDER RAID" && chip(p4).classList.contains('rival') && read(p4) === 'KESTREL' && chip(p3).classList.contains('trouble') && name(p3) === 'NEEDS POWER', [p2, p3, p4].map(words).join(' | '));
  check('…a station\'s need opens the station', words(vb(p3)) === 'OPEN' && (await click(w, vb(p3)), routes(w).at(-1) === 'lab/dossier/4-1'), routes(w).join());
  if (!body(p1) && chip(p1).classList.contains('opens')) await click(w, chip(p1));
  const more1 = words(p1) + (p1.querySelector('.tel-menu') ? (await menu(w, p1)).says : ''); w.Tel.closeMenu();
  check('…and what "+1" is can be found from it: LORRAINE-HAMILTON\'S FLEET, named', /LORRAINE-HAMILTON'S FLEET/.test(more1), more1);
  if (!body(p5) && chip(p5).classList.contains('opens')) await click(w, chip(p5));
  check('a STATUS that carries a comparison of two attempts shows both: who, and how each went', /TERN/i.test(words(unit(w, 'p5', 'ping'))) && /REFUSED/i.test(words(unit(w, 'p5', 'ping'))) && /CONFIRMED/i.test(words(unit(w, 'p5', 'ping'))), words(p5));
}

/* ── A raid's result, told in a room ── */
const QUIET = { mcp_raids: { raids: [], live: 0, ours: 0, finished: 0 } };
{
  const w = await open(QUIET), d = w.document, tell = () => d.querySelector('.tel-tell'), lost = unit(w, 'k15', 'report'), red = unit(w, 'k17', 'report');
  check('a shared raid is the raid\'s chip: RAID ON BRACKWATER by name, the outcome from our side first: LOST, our trouble\'s yellow; VIEW', name(lost) === 'RAID ON BRACKWATER' && read(lost) === 'LOST' && toned(chip(lost), 'LOST', 'trouble') && chip(lost).classList.contains('trouble') && vb(lost).getAttribute('aria-label') === 'View BRACKWATER', words(lost));
  check('…a rival\'s win over nobody of ours says who won, red, then the haul in grams', name(red) === 'RAID ON CINDERFALL' && read(red) === 'RAIDER WON · 640g ORE' && toned(chip(red), 'RAIDER WON', 'rival'), words(red));
  check('…its body is not printed', !/Status/.test(words(row(w, 'k15'))), words(row(w, 'k15')));
  const lc = await unfold(w, 'k15', 'report');
  check('…opened: both sides, when it ended; VIEW BRACKWATER, AFTER ACTION', fact(lc, 'raider') === 'YOU' && factTone(lc, 'raider') === 'you' && fact(lc, 'defender') === 'KESTREL' && factTone(lc, 'defender') === 'rival' && fact(lc, 'ended') === '22 MIN AGO' && words(plan(lc)) === 'VIEW BRACKWATER' && acts(lc) === 'AFTER ACTION', words(body(lc)));
  await click(w, act(lc, 'after-action'));
  check('…AFTER ACTION opens its page in the Console', routes(w).at(-1) === 'lab/history/raid/2-9177', routes(w).join());

  /* The offer to tell the room, above the message box. */
  check('your raid that finished in the last hour, not told here yet, is offered: won, on Saltmarsh, 1.20kg of ore; TELL, and a way to let it go', !!tell() && /The raid on Saltmarsh was won · 1\.20kg ore\./i.test(words(tell().querySelector('.said'))) && toned(tell(), 'was won', 'you') && words(tell().querySelector('[data-act="tell"]')) === 'TELL #OUTER HARBOUR OPS' && !!tell().querySelector('.tel-menu[aria-label="Let it go"]'), words(tell()));
  let refuse = true; w.__FIX__.matrix_ping_post = a => { if (refuse) throw new Error('This room is unavailable for posting.'); return { event_id: '$told', room_id: a.room, guild_id: a.guild_id, ping: { v: 1, kind: a.kind, subject: a.subject, refs: a.refs, note: '' }, body: 'Status' }; };
  await click(w, tell().querySelector('[data-act="tell"]'), 200);
  check('…a refused post stays, says why, and can be pressed again', !!tell() && /unavailable for posting/i.test(words(tell())) && !tell().querySelector('[data-act="tell"]').hasAttribute('aria-disabled'), words(tell()));
  refuse = false; await click(w, tell().querySelector('[data-act="tell"]'), 250);
  const post = last(w, 'matrix_ping_post');
  check('…TELL posts the room\'s ordinary STATUS ping naming the raid and its fleet, no words', post.args.kind === 'status' && post.args.subject === null && JSON.stringify(post.args.refs) === JSON.stringify([{ kind: 'raid', id: '2-9040' }, { kind: 'fleet', id: '9-194' }]) && !post.args.words && post.args.room === rid('cards'), JSON.stringify(post.args));
  check('…it lands in the room at once as the raid\'s chip, and is not offered again', !!row(w, 'told') && name(unit(w, 'told', 'report')) === 'RAID ON SALTMARSH' && read(unit(w, 'told', 'report')) === 'WON · 1.20kg ORE' && !tell(), words(row(w, 'told')) + ' / ' + words(tell()));

  const w2 = await open(QUIET), tell2 = () => w2.document.querySelector('.tel-tell');
  await click(w2, tell2().querySelector('.tel-menu'), 200);
  check('…let go, it is offered no more on this device', !tell2() && /2-9040/.test(JSON.stringify(Object.assign({}, w2.localStorage))));
}

/* ── The raid-report API, for a room that has seen only Brackwater (/report and the offer ask it) ── */
{
  const w = await open(QUIET), held = [w.__CARDS__.lines.find(m => m.event_id === '$k15')];
  w.localStorage.clear();
  const R = w.Tel.cards({ alive: () => true, nav: () => {}, guild: '0-1', room: () => null, joined: () => true, thread: false, own: () => '', msgs: () => held, account: () => ({ player_id: '1-194', guild_id: '0-1' }), directTo: () => null, ping: () => {}, tell: () => {}, redraw: () => {} });
  const r = await R.report();
  check('report() is your raid of the last hour the room has not seen: Saltmarsh, WON (teal), 1.20kg of ore', !!r && r.planet === '2-9040' && r.label === 'RAID ON SALTMARSH' && r.outcome[0] === 'WON' && r.outcome[1] === 'you' && r.haul === '1.20kg ORE', JSON.stringify(r));
  check('…its frame is a STATUS ping of the raid and its fleet, no prose', !!r && JSON.stringify(r.frame) === JSON.stringify({ kind: 'status', subject: null, refs: [{ kind: 'raid', id: '2-9040' }, { kind: 'fleet', id: '9-194' }], note: '' }));
  const on = async q => { const x = await R.reportFor(q); return x && x.planet; };
  check('report({latest}) is your latest whatever the hour; reportFor names a planet or a player: an id whole (never the start of one), a name whole or its start', (await R.report({ latest: true })).planet === '2-9040' && (await on('Brackwater')) === '2-9177' && (await on('2-7311')) === '2-7311' && (await on('2-73')) === null && (await on('cinder')) === '2-7311' && (await on('@Kestrel')) === '2-9040' && (await on('')) === '2-9040');
  R.dismiss(r);
  check('dismissed, it is offered no more (Brackwater is told here, Cinderfall is not yours)', (await R.report()) === null);
  held.length = 0;
  check('…and in a room that has not seen Brackwater, that one is next', ((await R.report()) || {}).planet === '2-9177');
}

/* ── ALLOW: your own guild-only offer, in a direct line with someone who may not rent it yet ── */
{
  const w = await open(), hub = w.Comms.hub, offer = Object.assign(JSON.parse(JSON.stringify(w.__CARDS__.REFS['10-31'])), { id: '10-90', policy: 'guildMarket', owner: { id: '1-194', name: 'Marrow' } });
  hub.refs.set('10-90', { card: offer, at: Date.now() });
  const ctx = to => w.Tel.cards({ alive: () => true, nav: () => {}, guild: '0-1', room: () => null, joined: () => true, thread: false, own: () => '', msgs: () => [], account: () => hub.me, directTo: () => to, ping: () => {}, tell: () => {}, redraw: () => {} });
  const a = ctx('1-322').object('10-90', 'dm'), b = ctx(null).object('10-90', 'room'); w.document.body.append(a, b);
  check('your guild-only offer in a direct line offers ALLOW, by the other\'s name; elsewhere it is only YOUR OFFER · GUILD ONLY', name(a) === 'YOUR OFFER' && words(vb(a)) === 'ALLOW' && /^Allow ILEX to rent$/i.test(vb(a).getAttribute('aria-label')) && /GUILD ONLY$/.test(read(b)) && !vb(b), words(a) + ' | ' + words(b));
  await click(w, vb(a), 200);
  check('…ALLOW opens its ticket: that one player, on that offer', /LET ILEX RENT/i.test(words(ticket(w))), words(ticket(w)));
}

/* ── The contest, in the room's NOW: only while one runs ── */
{
  const RUN = { mcp_contest: { running: { contest_id: '2', status: 'active' } }, terminal_influence: { success: true, errors: [], data: [{ guild_id: '0-3', rank: 1, points: '4400' }, { guild_id: '0-1', rank: 2, points: '3800' }] } };
  const w = await open(RUN, { ms: 800 }), now = () => w.document.querySelector('[data-now="contest"]');
  const shown = async w => { if (!w.document.querySelector('[data-now]')) { const v = [...w.document.querySelectorAll('.tel-tab a')].find(a => /NOW|PEOPLE|HERE/i.test(a.textContent + (a.getAttribute('aria-label') || ''))); if (v) await click(w, v, 400); } const more = w.document.querySelector('[data-act="more-now"]'); if (more && !/FEWER/.test(more.textContent)) await click(w, more, 400); return w.document.querySelectorAll('[data-now]').length; };
  await shown(w);
  check('a running contest is one row: SECTOR BLITZ, your guild\'s rank and points; OPEN goes to its standings', !!now() && /SECTOR BLITZ/.test(words(now())) && /rank 2 of 2 · 3,800 points/.test(words(now())) && (await click(w, now().querySelector('.tel-verb')), routes(w).at(-1) === 'lab/stats/contest'), now() ? words(now()) + routes(w).join() : 'no row');
  const w2 = await open({ mcp_contest: { running: null } }, { ms: 800 });
  check('…and with none running, nothing of it', (await shown(w2)) >= 1 && !w2.document.querySelector('[data-now="contest"]') && !/SECTOR BLITZ/.test(words(w2.document.getElementById('tel'))));
}

/* ── Failures and safety ── */
{
  /* A raid that cannot be read: what is known (under raid), never a guess at why. */
  const w = await open({ mcp_raid_state: () => { throw new Error('planet unavailable'); } }), p = unit(w, 'k1', '2-6100');
  check('a raid that cannot be read leaves the chip on what is known: UNDER RAID, no reason guessed', read(p) === 'UNDER RAID' && !/FLEET AWAY/.test(words(p)), words(p));
  const c = await unfold(w, 'k1', '2-6100');
  check('…and its card still says its shield and its ore', fact(c, 'shield') === '62' && fact(c, 'ore at stake') === '418g' && !body(c).querySelector('.tel-faceoff'), words(body(c)));

  /* Names are other people's words: they are text wherever a chip writes them. */
  const x = '<img src=x onerror=alert(1)>', w2 = await open({}, { before: w => { const R = w.__CARDS__.REFS; R['0-44'].title = x; R['2-5127'].title = R['2-5127'].planet_name = x; R['10-31'].owner.name = x; w.__CARDS__.SNAP['2-6100'].snapshot.raider_name = x; } });
  for (const [e, r] of [['k5', '0-44'], ['k9', '2-5127'], ['k6', '10-31'], ['k1', '2-6100']]) await unfold(w2, e, r);
  check('no markup from names: a guild, a planet, a seller and a raider named in HTML are drawn as those letters', !w2.document.querySelector('img[src="x"], [onerror]') && /<IMG SRC=X/i.test(words(unit(w2, 'k5', '0-44'))), words(unit(w2, 'k5', '0-44')));
}

done();
