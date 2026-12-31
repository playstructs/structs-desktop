// The Messages window's addresses, list and pages (frontend/console/messages.html, on Structs.Tel): where each address
// opens, the list as a long-lived account has it, the directory, search, a new message, finding and running a channel,
// who you speak as, the link to the chat service, hidden names, and carrying an object to a conversation.
// What is said inside a conversation is sx-messages. Run from the repo root: node scripts/harness-tests/sx-messages-pages.test.mjs
import { readFileSync } from 'node:fs';
import { bootWindow, calls, go, settle, check, done } from './_sx.mjs';

const HS = 'matrix.oh.test', ME = '@1-194:' + HS, rid = n => '!' + n + ':' + HS, enc = encodeURIComponent, DAY = 86400000;
const room = (name, tail) => '#comms/0-1/' + enc(rid(name)) + (tail || '');
/* (No live raid unless a check brings one, and the side screen open: it starts shut in a window this narrow.) */
async function open({ hash = '#comms', fix = {}, side = true, ms = 180 } = {}) {
  return bootWindow({ hash, fix, ms, before: w => {
    /* (jsdom has no CSS.escape; every webview does.) */
    w.CSS = w.CSS || { escape: x => String(x).replace(/[^\w-]/g, c => '\\' + c) };
    if (!fix.mcp_raids) w.__FIX__.mcp_raids = { raids: [] };
    if (side) for (const k of ['room', 'person']) w.localStorage.setItem('structs.console.tel-' + k, '1');
  } });
}
const words = n => (n ? n.textContent.replace(/\s+/g, ' ').trim() : ''), text = w => words(w.document.getElementById('tel'));
const act = (root, label) => [...root.querySelectorAll('a')].find(a => a.textContent.trim() === label);
/* (As a browser does it: the press gives the pressed control the keys, then clicks it.) */
const click = async (w, node, ms) => { const f = node.closest('[tabindex], input'); if (f) f.focus(); node.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true })); await settle(w, ms || 60); };
const key = (w, field, k) => field.dispatchEvent(new w.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
const type = (w, field, v) => { field.value = v; field.dispatchEvent(new w.Event('input', { bubbles: true })); };
const say = async (w, field, v, ms) => { type(w, field, v); key(w, field, 'Enter'); await settle(w, ms || 80); };
const KIT = readFileSync('frontend/console/kit.css', 'utf8');
const line = w => w.document.querySelector('.tel-main [aria-label="Message"]');
const last = (w, cmd) => calls(w, cmd).pop();
const has = async (w, f) => { for (let n = 0; n < 40 && !f(); n++) await settle(w, 25); return !!f(); };
const main = w => w.document.querySelector('.tel-main'), page = w => main(w).querySelector('.tel-page'), title = w => words(main(w).querySelector('.tel-tab .tel-title'));
const field = (w, label) => main(w).querySelector('input[aria-label="' + label + '"]'), rail = (w, k) => w.document.querySelector('.tel-railbar [data-scope="' + k + '"]');
const menu = w => w.document.querySelector('.tel-popmenu'), item = (w, a) => menu(w) && menu(w).querySelector('.item[data-act="' + a + '"]');
const row = (w, n) => w.document.querySelector('.tel-side .tel-list [data-room="' + (n.startsWith('!') ? n : rid(n)) + '"]'), nameOf = (w, n) => words(row(w, n).querySelector('.tel-name'));
/* What a row's title says after its name: its id, "stale", or what tells it from its twin. */
const hint = (w, n) => row(w, n).title.split(' · ').slice(nameOf(w, n).split(' · ').length).join(' · ');
const check1 = (w, label) => [...main(w).querySelectorAll('[role="checkbox"]')].find(c => c.getAttribute('aria-label') === label);
const float = w => w.document.querySelector('.sx-float');
const heads = n => [...n.querySelectorAll('.tel-face img')].map(i => (/pfp_head_(\d+)/.exec(i.getAttribute('src')) || [])[1]).filter(Boolean).join();
const J = v => JSON.parse(JSON.stringify(v));

/* ── Where an address opens: a message, an object, a player, nothing at all ─ */
{
  const w = await open({ hash: room('guild', '/event/' + enc('$g1')) }), d = w.document;
  const cx = last(w, 'matrix_message_context').args;
  check('a conversation that named you says so', words(row(w, 'tern').querySelector('.tel-count')) === '@' && /named you/.test(row(w, 'tern').getAttribute('aria-label')));
  check('a link to a message opens the channel at it, marked', cx.eventId === '$g1' && cx.roomId === rid('guild') && cx.expectedActor === ME && /Around/.test(words(main(w))) && d.querySelector('.tel-log [data-event="$g1"]').classList.contains('sought'));
  await click(w, act(main(w), 'LATEST'), 100);
  check('LATEST returns to the live channel', /Eyes on the shield\./.test(text(w)) && !d.querySelector('.tel-log .sought'));

  await go(w, '#comms/object/2-8812'); await settle(w, 80);
  const subj = id => d.querySelector('.tel-subject [data-ref="' + id + '"]');
  check('an object\'s conversation names its subject first, with its state', /ASHFALL/.test(words(subj('2-8812'))) && /RAIDED/.test(words(subj('2-8812'))) && /Two of their starfighters just left\./.test(text(w)), words(subj('2-8812')));
  await go(w, '#comms/object/2-223'); await settle(w, 80);
  check('a planet\'s conversation names the planet by its name; the id is on the title', title(w) === 'OYMOP MAJOR' && /^OYMOP MAJOR/.test(words(subj('2-223'))) && /2-223/.test(main(w).querySelector('.tel-tab .tel-title').title) && !/PLANET 2-223/.test(text(w)), title(w) + ' | ' + words(subj('2-223')));
  await go(w, '#comms/object/2-999'); await settle(w, 60);
  check('opening an object with no channel makes nothing', !calls(w, 'matrix_object_room_create').length && /No transmissions on this channel\./.test(text(w)));
  await say(w, line(w), 'Anyone home?', 150);
  const oc = last(w, 'matrix_object_room_create');
  check('sending makes the channel, then sends into it', oc && oc.args.objectId === '2-999' && oc.args.review.alias === '#planet-2-999:' + HS && last(w, 'matrix_send').args.roomId === '!obj-2-999:' + HS && last(w, 'matrix_send').args.body === 'Anyone home?', JSON.stringify(oc && oc.args));

  await go(w, '#comms/dm/1-322'); await settle(w, 60);
  check('opening a player you have never written to makes nothing', !calls(w, 'matrix_dm').length && title(w) === 'ILEX', title(w));
  await say(w, line(w), 'Thanks.', 150);
  check('sending opens the direct conversation, then sends', last(w, 'matrix_dm').args.playerId === '1-322' && last(w, 'matrix_dm').args.expectedActor === ME && last(w, 'matrix_send').args.roomId === '!dm-1-322:' + HS && last(w, 'matrix_send').args.body === 'Thanks.');
  await go(w, '#comms/dm/1-61'); await settle(w, 60);
  check('a player you already talk to opens that conversation', /Can you cover Dockside\?/.test(text(w)));
  await go(w, '#comms/0-1/' + enc('!missing:test'));
  check('an unknown channel is refused with a way back', /That conversation is not in your list/i.test(text(w)) && !!act(main(w), 'TRY NOW'));
  await go(w, '#messages'); await settle(w, 80);
  check('#messages is an address of the window too', !!main(w).querySelector('.tel-log') && !/That conversation is not/i.test(text(w)));

  /* where Messages opens */
  const R = w.__MSG__.R, act0 = w.__FIX__.matrix_rooms({ guildId: '0-1' }).activity, quiet = () => J(Object.values(R)).map(r => Object.assign(r, { unread: 0, mention: false }));
  let q = await open({ fix: { matrix_rooms: a => ({ guild_id: a.guildId, rooms: quiet(), rally_room_id: rid('guild'), activity: act0 }) } });
  check('with nothing unread, Messages opens where a person spoke last, not on the first pinned channel', row(q, 'guild').getAttribute('aria-current') === 'true' && /Eyes on the shield/.test(text(q)), title(q));
  q = await open({ fix: { matrix_rooms: a => ({ guild_id: a.guildId, rooms: quiet(), rally_room_id: rid('guild') }) } });
  check('when the app has not said who spoke last, it opens the guild\u2019s own channel', row(q, 'guild').getAttribute('aria-current') === 'true', title(q));

  /* a first read */
  let go1;
  const cold = await open({ fix: { matrix_status: a => new Promise(r => { go1 = () => r(w.__FIX__.matrix_status(a)); }) } });
  check('a first read says the link is being made, in the list and in the conversation, and claims nothing', words(cold.document.querySelector('.tel-side .tel-list')) !== '' && /Establishing link/.test(words(main(cold))) && !/No conversations|OFF THE LINE|NO LINK/.test(text(cold)), text(cold));
  go1(); await settle(cold, 200);
  check('then the list', !!cold.document.querySelector('.tel-side [data-room]') && !/Establishing link/.test(text(cold)));
  check('the account it found is remembered for the next first read', cold.localStorage.getItem('structs.console.speak-as') === '0-1');
  /* a read that knows its account asks for the account and its conversations at once */
  const real = w.__FIX__.matrix_status; let go2;
  cold.__FIX__.matrix_status = real; await go(cold, '#comms/identity'); await settle(cold, 100);
  cold.__FIX__.matrix_status = a => new Promise(r => { go2 = () => r(real(a)); });
  const n1 = calls(cold, 'matrix_rooms').length;
  await click(cold, act(main(cold).querySelector('[data-identity="0-1#1-271"]'), 'SPEAK AS'), 60);
  check('the account and its conversations are asked for together', calls(cold, 'matrix_rooms').length === n1 + 1 && last(cold, 'matrix_rooms').args.guildId === '0-1#1-271' && last(cold, 'matrix_status').args.asPlayer === '1-271' && !!go2);
  if (go2) go2(); await settle(cold, 150);
  check('and the conversations are not asked for twice', calls(cold, 'matrix_rooms').length === n1 + 1);
}

/* ── The rows of the list, by ear and by key ─────────────────────────────── */
{
  const w = await open({ hash: room('tern') }), d = w.document;
  await click(w, rail(w, 'galaxy'), 150);
  check('a muted row says so to a screen reader', /muted/.test(row(w, 'trade').getAttribute('aria-label')), row(w, 'trade').getAttribute('aria-label'));
  await click(w, rail(w, 'guild'), 150);
  check('every conversation row has an accessible name', [...d.querySelectorAll('.tel-side [data-room]')].every(a => (a.getAttribute('aria-label') || '').length > 2 && a.getAttribute('role') === 'button' && a.tabIndex === 0) && row(w, 'cluster').getAttribute('aria-label') === 'CLUSTER, 6 unread', row(w, 'cluster').getAttribute('aria-label'));
  key(w, row(w, 'cluster'), 'Enter'); await settle(w, 100);
  check('Enter opens a conversation row', w.location.hash === room('cluster'));
}

/* ── The directory ───────────────────────────────────────────────────────── */
{
  const w = await open({ hash: '#comms/people' }), d = w.document;
  const rows = () => [...page(w).querySelectorAll('[data-pid]')], at = id => page(w).querySelector('[data-pid="' + id + '"]'), ids = () => rows().map(r => r.dataset.pid).join(), tab = t => act(page(w).querySelector('.tel-tabs'), t);
  await has(w, () => rows().length === 4);
  check('the directory lists players with their guild and when they were on the line', /^TERN ?OH · on the line$/.test(words(at('1-61'))) && /^SABLE ?TW/.test(words(at('1-1204'))) && /away/.test(words(at('1-322'))), words(page(w)));
  check('those on the line lead, then guild-mates, then everyone else; replicants are not listed until asked for', ids() === '1-61,1-322,1-1204,1-9914', ids());
  check('the total is the directory\u2019s, not the page\u2019s', /Players ?4 of 15,300/.test(words(page(w))), words(page(w)).slice(0, 120));
  const said = id => [words(at(id)), at(id).title, at(id).getAttribute('aria-label'), at(id).querySelector('.tel-name').title].join(' ');
  check('two players with one name can be told apart: each row can say its id (the second TERN is 1-9914)', /1-9914/.test(said('1-9914')) && /1-61/.test(said('1-61')), said('1-9914') + ' / ' + said('1-61'));
  check('they are drawn with their portraits; one without a portrait keeps the glyph', heads(at('1-61')) === '1' && heads(at('1-322')) === '3' && !heads(at('1-1204')) && !!at('1-1204').querySelector('.tel-face'));
  check('rows are named for a screen reader, and reachable', rows().every(r => r.getAttribute('role') === 'button' && r.tabIndex === 0 && (r.getAttribute('aria-label') || '').length > 2));
  check('filters are pressed controls with a name', [...page(w).querySelectorAll('.tel-tabs a')].map(c => words(c) + ':' + c.getAttribute('aria-pressed')).join(' ') === 'EVERYONE:true YOUR GUILD:false ON THE LINE:false REPLICANTS:false', words(page(w).querySelector('.tel-tabs')));
  await click(w, tab('ON THE LINE')); const live = ids(); await click(w, tab('YOUR GUILD')); const mates = ids(); await click(w, tab('EVERYONE'));
  check('…and each filters: on the line, your guild, everyone', live === '1-61' && mates.split(',').includes('1-322') && !mates.split(',').includes('1-1204') && ids() === '1-61,1-322,1-1204,1-9914', live + ' | ' + mates);
  await click(w, tab('REPLICANTS'));
  check('replicants are behind their own filter, last', rows().length === 5 && rows()[4].dataset.pid === '1-13524' && /ABYSSAL-0257/.test(words(rows()[4])), ids());
  check('…and marked as replicants', /replicant/i.test([words(rows()[4]), rows()[4].title, rows()[4].getAttribute('aria-label')].join(' ')), words(rows()[4]));
  await click(w, tab('REPLICANTS'));
  type(w, field(w, 'Find a player'), 'sab'); await settle(w, 280);
  check('finding narrows the list from the directory', last(w, 'matrix_people').args.query === 'sab' && ids() === '1-1204', ids());
  const opened = []; w.Shell.dossier = id => opened.push(id);
  await click(w, at('1-1204'), 100);
  check('pressing a person opens what can be done about them', !!item(w, 'message') && !!item(w, 'profile') && !opened.length, menu(w) && words(menu(w)));
  await click(w, item(w, 'profile'));
  check('…PROFILE is their game page', opened.join() === '1-1204', opened.join());
  await click(w, at('1-1204'), 100); await click(w, item(w, 'message'), 150);
  check('…and MESSAGE opens that conversation', w.location.hash === '#comms/dm/1-1204' && /Take 10-88/.test(text(w)), w.location.hash);
  await go(w, '#comms/people/1-1204'); await settle(w, 300);
  const all = words(main(w)) + ' ' + words(d.querySelector('.tel-panel')) + ' ' + (menu(w) ? words(menu(w)) : '');
  check('a player named in the address is opened, with MESSAGE and CHALLENGE', /SABLE/.test(all) && /MESSAGE/.test(all) && /CHALLENGE/.test(all), all.slice(0, 200));
  const w2 = await open({ hash: '#comms/people', fix: { matrix_presence: { sharing: true, status: null, known: false, presence: {} } } });
  await settle(w2, 200);
  check('with nothing known of anyone, no row says when, and there is no ON THE LINE filter', !/on the line|off the line|away|—/i.test(words(page(w2))), words(page(w2)));

  /* a long directory */
  const many = Array.from({ length: 200 }, (_, i) => ({ player_id: '1-' + (5000 + i), username: 'Abyssal-' + String(i).padStart(4, '0'), tag: 'OH', guild_id: '0-1', pfp_attrs: null, replicant: false }));
  const w3 = await open({ hash: '#comms/people', fix: { matrix_people: () => ({ people: many, total: 15216, replicants: 0 }) } });
  const count = () => page(w3).querySelectorAll('[data-pid]').length;
  await has(w3, () => count() > 0);
  check('a long directory draws a page of itself, and says how many there are', count() === 60 && /Players ?200 of 15,216/.test(words(page(w3))), count() + ' ' + words(page(w3)).slice(0, 80));
  await click(w3, act(page(w3), 'MORE'));
  check('MORE adds the next page under it, the place kept', count() === 120 && page(w3).querySelector('[data-pid]').dataset.pid === '1-5000');
  await click(w3, act(page(w3), 'MORE')); await click(w3, act(page(w3), 'MORE'));
  check('…to the last one, and then offers no more', count() === 200 && !act(page(w3), 'MORE'), count() + '');
}

/* ── Search ──────────────────────────────────────────────────────────────── */
{
  const w = await open({ hash: '#comms/search' }), hits = x => [...page(x).querySelectorAll('[data-hit]')];
  check('search waits for a word: nothing is asked, nothing claimed', !calls(w, 'matrix_search').length && !/Nothing found|Searching/.test(text(w)) && !!field(w, 'Search messages'));
  const sf = field(w, 'Search messages'); sf.value = 'dockside'; key(w, sf, 'Enter'); await settle(w, 100);
  const sq = last(w, 'matrix_search').args;
  check('search asks the server as you, everywhere', sq.query === 'dockside' && sq.expectedActor === ME && sq.guildId === '0-1' && sq.roomId == null);
  check('hits show who, where and the words', /^TERN ?ORBITAL HYDRO · /.test(words(hits(w)[0])) && /North Ring is full/.test(words(hits(w)[0])) && /2 found/.test(words(page(w))), words(page(w)));
  await click(w, act(page(w), 'MORE'), 100);
  check('MORE reads the next page', last(w, 'matrix_search').args.nextBatch === 'page2' && /4 found/.test(words(page(w))) && hits(w).length === 4, words(page(w)));
  await click(w, hits(w)[0], 120);
  check('a hit opens its message where it was said', w.location.hash === room('guild', '/event/' + enc('$g1')) && !!w.document.querySelector('.tel-log .sought'), w.location.hash);
  const T = w.__MSG__.T, hit = (r, name, m) => ({ room_id: rid(r), room_name: name, message: m });
  w.__FIX__.matrix_search = a => ({ actor: a.expectedActor, query: a.query, next_batch: null, hits: [hit('tern', 'Tern', T[rid('tern')][0]), hit('guild', 'Orbital Hydro', Object.assign({}, T[rid('guild')][1], { ts: Date.UTC(2024, 4, 9, 12) })), hit('guild', 'Orbital Hydro', T[rid('guild')][7])] });
  await go(w, '#comms/search/ring'); await settle(w, 100);
  const h = hits(w);
  check('a battle found by its link shows the battle, not the address', /Battle · Mirror match · hard/i.test(words(h[0])) && !/structs\.app|https?:/.test(text(w)), words(h[0]));
  check('the term is marked in the words', [...h[1].querySelectorAll('mark')].map(m => m.textContent).join('|') === 'Ring' && /North Ring is full/.test(words(h[1])));
  check('a hit from another year says the year', /may 9 2024/i.test(words(h[1])), words(h[1]));
  check('your own hit is marked yours', h[2].classList.contains('mine') && !h[1].classList.contains('mine') && /^(MARROW|YOU)$/.test(words(h[2].querySelector('.tel-name'))), words(h[2]));
  const w3 = await open({ hash: '#comms/search/zzz', fix: { matrix_search: a => ({ actor: a.expectedActor, query: a.query, hits: [], next_batch: null }) } });
  check('a search that finds nothing says so', /Nothing found/.test(text(w3)));
  const w4 = await open({ hash: '#comms/search/zzz', fix: { matrix_search: () => { throw new Error('search is not available on this server'); } } });
  check('a search the server refuses is shown, with a retry', /search is not available on this server/i.test(text(w4)) && !!act(page(w4), 'TRY NOW') && !/Nothing found/.test(text(w4)), text(w4).slice(-200));
}

/* ── A new message; finding a channel; an invitation ─────────────────────── */
{
  const w = await open({ hash: '#comms/inbox/new' }), at = id => page(w).querySelector('.tel-row[data-pid="' + id + '"]');
  await has(w, () => at('1-61'));
  check('new message lists people to add, and waits for one', title(w) === 'NEW MESSAGE' && !!at('1-61') && !!at('1-322') && /Pick who it goes to/.test(words(page(w))) && !field(w, 'Message'));
  const said = id => [words(at(id)), at(id).title, at(id).getAttribute('aria-label'), at(id).querySelector('.tel-name').title].join(' ');
  check('two players with one name can be told apart before you write to one: each row can say its id', /1-9914/.test(said('1-9914')) && /1-61/.test(said('1-61')), said('1-9914') + ' / ' + said('1-61'));
  await click(w, at('1-61')); await click(w, at('1-322'));
  check('two people make a group, and nothing is made yet', /To ?2/.test(words(page(w))) && !!field(w, 'Group name') && at('1-61').getAttribute('aria-pressed') === 'true' && !!act(page(w), 'SEND TO 2 PLAYERS') && !calls(w, 'matrix_group').length, words(page(w)));
  await click(w, act(page(w), 'SEND TO 2 PLAYERS'), 100);
  check('a group cannot be made without a first message', /Write a message first/.test(words(page(w))) && !calls(w, 'matrix_group').length);
  type(w, field(w, 'Group name'), 'Water wing'); type(w, field(w, 'Message'), 'South side, water only.');
  await click(w, act(page(w), 'SEND TO 2 PLAYERS'), 200);
  const gp = last(w, 'matrix_group').args;
  check('the group is made by its first message', gp.playerIds.join() === '1-61,1-322' && gp.name === 'Water wing' && last(w, 'matrix_send').args.roomId === '!group:' + HS && last(w, 'matrix_send').args.body === 'South side, water only.', JSON.stringify(gp));
  /* one player: a direct conversation, made by its first message */
  await go(w, '#comms/inbox/new'); await has(w, () => at('1-322'));
  await click(w, at('1-322'));
  check('one player: no group name, and the key says who', !field(w, 'Group name') && !!act(page(w), 'SEND TO ILEX') && !calls(w, 'matrix_dm').length);
  type(w, field(w, 'Message'), 'Morning.'); key(w, field(w, 'Message'), 'Enter'); await settle(w, 200);
  check('Enter opens the direct conversation with it', last(w, 'matrix_dm').args.playerId === '1-322' && last(w, 'matrix_send').args.body === 'Morning.' && calls(w, 'matrix_group').length === 1);

  await go(w, '#comms/inbox/rooms'); await settle(w, 100);
  const listed = n => page(w).querySelector('[data-browse="' + rid(n) + '"]'), inv = () => main(w).querySelector('[data-invited="' + rid('war') + '"]');
  check('finding a channel lists the directory with where you stand', /RECRUITS ?940 members/.test(words(listed('recruits'))) && /joined/.test(words(listed('guild'))) && !/joined/.test(words(listed('recruits'))), words(page(w)));
  check('an invitation waits with who asked', /Tern invited you to War Room\. 31 members\./.test(words(inv())), words(inv()));
  await click(w, act(inv(), 'JOIN WAR ROOM'), 120);
  check('JOIN answers the invitation', last(w, 'matrix_join').args.roomId === rid('war') && last(w, 'matrix_join').args.expectedActor === ME && w.location.hash === room('war'));
  await go(w, '#comms/inbox/rooms'); await settle(w, 100);
  const joins = calls(w, 'matrix_join').length;
  await click(w, listed('recruits'), 120);
  check('opening a listed channel does not join it', calls(w, 'matrix_join').length === joins && /Not joined/.test(text(w)) && w.location.hash === room('recruits'), text(w).slice(-200));
  await say(w, line(w), 'Hello.', 150);
  check('sending joins, then sends', calls(w, 'matrix_join').length === joins + 1 && last(w, 'matrix_join').args.roomId === rid('recruits') && last(w, 'matrix_send').args.roomId === rid('recruits'));
  const w5 = await open({ hash: '#comms/inbox/rooms', fix: { matrix_browse: () => { throw new Error('room directory unavailable'); } } });
  check('a directory that cannot be read says why', /room directory unavailable/i.test(text(w5)) && !!act(page(w5), 'TRY NOW'));
  /* the invited channel itself: the invitation stands over it, and DECLINE leaves it */
  const w6 = await open({ hash: room('war') });
  const card = main(w6).querySelector('[data-invited]');
  check('an invited channel shows its invitation, and opening it answers nothing', !!card && !!act(card, 'DECLINE') && !calls(w6, 'matrix_join').length && !calls(w6, 'matrix_leave').length);
  await click(w6, act(card, 'DECLINE'), 120);
  check('DECLINE turns it down', !calls(w6, 'matrix_join').length && w6.__CALLS__.some(c => /matrix_(leave|decline)/.test(c.command) && c.args.roomId === rid('war')), w6.__CALLS__.map(c => c.command).filter(c => /^matrix/.test(c)).slice(-4).join());
}

/* ── Running a channel ───────────────────────────────────────────────────── */
{
  const w = await open({ hash: room('wing', '/manage') }), d = w.document;
  const mem = pid => main(w).querySelector('[data-member="@' + pid + ':' + HS + '"]'), acts = pid => mem(pid).closest('.tel-line2'), by = label => main(w).querySelector('a[aria-label="' + label + '"]');
  check('your channel lists who is in it and their role', /MARROW ?you · owner/.test(words(mem('1-194'))) && /ILEX ?moderator/.test(words(mem('1-322'))) && /TERN ?member/.test(words(mem('1-61'))), words(page(w)));
  check('the count is the list\u2019s, whatever the summary says', /People ?6/.test(words(page(w))) && main(w).querySelectorAll('[data-member]').length === 6);
  check('you cannot remove or ban yourself', !acts('1-194') && !!act(acts('1-61'), 'REMOVE') && !!act(acts('1-61'), 'BAN'));
  await click(w, by('Remove Tern'));
  check('removing someone asks first', /REMOVE FROM CHANNEL/.test(words(float(w))) && /TERN/i.test(words(float(w))) && !calls(w, 'matrix_membership').length, words(float(w)));
  await click(w, act(float(w), 'REMOVE'), 100);
  const mk = last(w, 'matrix_membership').args;
  check('REMOVE names the member, the channel and you', mk.action === 'kick' && mk.userId === '@1-61:' + HS && mk.roomId === rid('wing') && mk.expectedActor === ME, JSON.stringify(mk));
  check('an act with nothing to add closes its ticket by itself', await has(w, () => !float(w)));
  await has(w, () => by('Promote Tern'));
  await click(w, by('Promote Tern'));
  check('promoting asks first', !!float(w) && !calls(w, 'matrix_room_role_set').length);
  await click(w, act(float(w), 'PROMOTE'), 100);
  const rs = last(w, 'matrix_room_role_set').args;
  check('PROMOTE sets the level against the roles that were read', rs.userId === '@1-61:' + HS && rs.level === 50 && rs.expectedActor === ME && rs.expectedLevels.users[ME] === 100, JSON.stringify(rs));
  check('…and its ticket closes by itself too', await has(w, () => !float(w)));
  await has(w, () => field(w, 'Invite a player'));
  type(w, field(w, 'Invite a player'), 'zork'); await click(w, main(w).querySelector('[data-act="invite"]'), 100);
  check('an invitation needs a player\'s id', /Use an id like 1-61/.test(words(page(w))) && last(w, 'matrix_membership').args.action !== 'invite');
  type(w, field(w, 'Invite a player'), '1-702'); await click(w, main(w).querySelector('[data-act="invite"]'), 120);
  check('INVITE asks a player in by id', last(w, 'matrix_membership').args.action === 'invite' && last(w, 'matrix_membership').args.userId === '@1-702:' + HS);
  check('…and says it was sent, and to whom', /invited/i.test(words(page(w).querySelector('.aside')).replace(/Invite a player/g, '')) && /1-702/.test(words(page(w).querySelector('.aside'))), words(page(w).querySelector('.aside')));
  await click(w, check1(w, 'Muted'), 100);
  check('muting is your own setting for the channel', last(w, 'matrix_mute').args.roomId === rid('wing') && last(w, 'matrix_mute').args.muted === true && check1(w, 'Muted').getAttribute('aria-checked') === 'true');
  const leave = main(w).querySelector('[data-act="leave"]');
  check('leaving sits apart from the settings, as a press', !!leave && leave.getAttribute('role') === 'button' && !leave.closest('.pad').querySelector('[role="checkbox"]'));
  await click(w, leave);
  check('and asks first', /LEAVE (THE )?CHANNEL/.test(words(float(w))) && /PEOPLE ?6/.test(words(float(w))) && !calls(w, 'matrix_leave').length, words(float(w)));
  await click(w, act(float(w), 'CANCEL'));
  check('CANCEL leaves nothing', !float(w) && !calls(w, 'matrix_leave').length && !!d.querySelector('.tel-side [data-room="' + rid('wing') + '"]'));
  const w2 = await open({ hash: room('wing', '/manage'), fix: { matrix_members: () => { throw new Error('Comms is still signing in — try again in a moment'); } } });
  check('a channel that cannot be read says why', /Comms is still signing in/i.test(text(w2)) && !!act(main(w2), 'TRY NOW'), words(main(w2)));
}

/* ── Who you speak as, and the link ──────────────────────────────────────── */
{
  const w = await open({ hash: '#comms/identity' }), who = k => main(w).querySelector('[data-identity="' + k + '"]');
  await has(w, () => who('0-1'));
  check('identities list you by name, and your replicants with their state', /^MARROW ?you · speaking$/.test(words(who('0-1'))) && /^VANTA-017 ?replicant · connected/.test(words(who('0-1#1-271'))) && /^VANTA-044 ?replicant · signed out/.test(words(who('0-1#1-272'))) && /2 of 3 signed in/.test(words(page(w))), words(page(w)));
  check('the one speaking is marked, and cannot be pressed again; each carries one state', !act(who('0-1'), 'SPEAK AS') && !!act(who('0-1#1-271'), 'SPEAK AS') && !/connected/.test(words(who('0-1'))));
  check('muted channels are listed with a way out', /Muted ?1 ?TRADE ?UNMUTE/.test(words(page(w))), words(page(w)));
  const sharing = check1(w, 'Show I am on the line');
  await click(w, sharing, 100);
  check('showing you are on the line is your own switch', last(w, 'matrix_status_sharing') && last(w, 'matrix_status_sharing').args.guildId === '0-1' && last(w, 'matrix_status_sharing').args.enabled === (sharing.getAttribute('aria-checked') !== 'true'));
  await click(w, act(page(w), 'UNMUTE'), 100);
  check('UNMUTE unmutes that channel', last(w, 'matrix_mute').args.roomId === rid('trade') && last(w, 'matrix_mute').args.muted === false);
  await has(w, () => who('0-1#1-271'));
  await click(w, act(who('0-1#1-271'), 'SPEAK AS'), 200);
  check('speaking as a replicant switches the chat account', last(w, 'matrix_status').args.asPlayer === '1-271' && last(w, 'matrix_rooms').args.guildId === '0-1#1-271' && w.document.querySelector('.tel-me').dataset.speaker === '1-271', words(w.document.querySelector('.tel-me')));
  await go(w, '#comms'); await settle(w, 100);
  check('and the conversations are that identity\'s', !!row(w, 'cluster') && !row(w, 'guild'));
  await say(w, line(w), 'Raider reporting.');
  check('sends go out as the replicant', last(w, 'matrix_send').args.guildId === '0-1#1-271' && last(w, 'matrix_send').args.expectedActor === '@1-271:' + HS);
  await go(w, '#comms/identity'); await has(w, () => who('0-1#1-272'));
  await click(w, act(who('0-1#1-272'), 'OPEN'), 100);
  check('a signed-out replicant opens in its own window to sign in', last(w, 'matrix_open_as').args.playerId === '1-272');
  await click(w, act(who('0-1'), 'SPEAK AS'), 200);

  await go(w, '#comms/identity/connection'); await settle(w, 120);
  const c = words(page(w));
  check('connection reads the service', title(w) === 'CONNECTION' && /State ?connected/.test(c) && /Server ?matrix\.oh\.test/.test(c) && /In step ?yes/.test(c) && c.includes('Id' + ME), c);
  check('and every identity\'s state', /Vanta-017 ?connected/i.test(c) && /Vanta-044 ?signed out/i.test(c), c);
  w.__EMIT__('matrix::status', { connecting: true, as_player: null, steps: [{ key: 'key', label: 'Game key to guild', state: 'done' }, { key: 'oidc', label: 'Guild to sign-in', state: 'failed', detail: 'refused' }, { key: 'sync', label: 'Sync', state: 'todo' }] });
  await settle(w, 60);
  const c2 = words(page(w));
  check('the sign-in steps are shown as they happen', /Game key to guild ?done/.test(c2) && /Guild to sign-in ?refused/.test(c2) && /Sync ?waiting/.test(c2), c2);
  await click(w, main(w).querySelector('[data-act="sign-out"]'));
  check('signing out asks first', /SIGN OUT OF MESSAGES/.test(words(float(w))) && !calls(w, 'matrix_disconnect').length);
  await click(w, act(float(w), 'SIGN OUT'), 100);
  check('then signs this account out', last(w, 'matrix_disconnect').args.guildId === '0-1');
}

/* ── Signed out, empty, failed ───────────────────────────────────────────── */
{
  const net = { guild_id: '0-1', as_player: null, guild_name: 'Orbital Hydro', tag: 'OH', homeserver: 'https://' + HS, active: true, logged_in: false, user_id: null, state: 'signed_out', since_ms: Date.now(), reason: 'The sign-in service refused the token', step: null, next_try_ms: null };
  const out = () => ({ networks: [net], selected: '0-1', as_player: null, profile: null, resources: null, error: null });
  const w = await open({ fix: { matrix_status: out } });
  check('signed out says so, with the reason and a way in, and reads no conversations', /OFF THE LINE/.test(text(w)) && /The sign-in service refused the token/.test(text(w)) && !!act(main(w), 'SIGN IN') && !calls(w, 'matrix_rooms').length, text(w));
  await click(w, act(main(w), 'SIGN IN'), 100);
  check('SIGN IN connects this guild\'s chat', last(w, 'matrix_connect').args.guildId === '0-1');
  const w1 = await open({ fix: { matrix_status: out, matrix_connect: () => { throw new Error('Guild sign-in refused'); } } });
  await click(w1, act(main(w1), 'SIGN IN'), 100);
  check('a refused sign-in is shown', /Guild sign-in refused/i.test(text(w1)));
  const w2 = await open({ fix: { matrix_rooms: a => ({ guild_id: a.guildId, rooms: [], rally_room_id: null }) } });
  check('no conversations is said in a few words, with a way to one', /No conversations yet/.test(text(w2)) && !!act(main(w2), 'FIND A CHANNEL') && !!act(main(w2), 'NEW MESSAGE'), text(w2));
  const w3 = await open({ fix: { matrix_rooms: () => { throw new Error('Comms session expired — signing in again'); } } });
  check('a failed read is shown in the backend\'s words with a retry', /Comms session expired/i.test(text(w3)) && !!act(main(w3), 'TRY NOW'), text(w3));
  const w6 = await open({ fix: { matrix_status: () => ({ networks: [], selected: null, as_player: null, profile: null, resources: null, error: null }) } });
  check('a guild without chat says so', /Your guild runs no chat service/.test(text(w6)) && !act(main(w6), 'SIGN IN'));
}

/* ── Conversations that read the same, or have no name ───────────────────── */
{
  const M = (await open({ hash: room('tern') })), R = M.__MSG__.R, act1 = M.__FIX__.matrix_rooms({ guildId: '0-1' }).activity;
  const list = (rooms, more) => ({ matrix_rooms: a => J(Object.assign({ guild_id: a.guildId, rooms, rally_room_id: null }, more)) });
  const twin = Object.assign({}, R.sable, { room_id: rid('sable2'), encrypted: true, created_ts: R.sable.created_ts - 18 * DAY });
  const other = Object.assign({}, R.sable, { room_id: rid('sable3'), name: 'Tern', player_id: '1-9914' });
  let w = await open({ hash: room('tern'), fix: list(Object.values(R).concat([twin, other]), { activity: act1 }) }); const quiet = () => w.document.querySelector('.tel-side [data-group="quiet"]');
  check('a second, empty conversation with one player is folded under QUIET', !row(w, 'sable2') && /Quiet ?2/.test(words(quiet())) && quiet().getAttribute('aria-expanded') === 'false', quiet() && words(quiet()));
  await click(w, quiet());
  check('two conversations with one player are told apart by when they were made, on the title, never as a note beside the name', /^MADE [A-Z]{3} \d{1,2}$/.test(hint(w, 'sable')) && /MADE [A-Z]{3} \d{1,2}/.test(hint(w, 'sable2')) && hint(w, 'sable') !== hint(w, 'sable2') && words(row(w, 'sable2')) === 'SABLE', hint(w, 'sable') + ' / ' + hint(w, 'sable2'));
  { const said = Object.assign({}, act1, { [twin.room_id]: { last_ts: Date.now() - 9 * DAY, last_talk_ts: 0 } }), w9 = await open({ hash: room('tern'), fix: list(Object.values(R).concat([twin]), { activity: said }) });
    check('…and folded too when it holds only who joined, while the first was spoken in', act1[R.sable.room_id].last_talk_ts > 0 && !row(w9, 'sable2') && !!row(w9, 'sable')); }
  check('two players with one name are told apart by id', /1-61/.test(hint(w, 'tern')) && /1-9914/.test(hint(w, 'sable3')), hint(w, 'tern') + ' / ' + hint(w, 'sable3'));
  check('a conversation with a name of its own carries no such note', hint(w, 'cluster') === '');

  const blank = (id, more) => Object.assign({}, R.wing, { room_id: rid(id), name: 'Untitled room', canonical_alias: undefined, members: 0, my_power: 0 }, more);
  const rooms = Object.values(R).concat([blank('u1', { members: 3 }), blank('u2', { members: 1, created_ts: R.wing.created_ts - 9 * DAY }), blank('u3', { members: 1, created_ts: R.wing.created_ts - 20 * DAY }), blank('u4', { members: 12 }), Object.assign({}, R.proofs, { room_id: '!proofs2:matrix.rekt.test', canonical_alias: '#sn-corp:matrix.rekt.test', home_rank: null, default_pin: false })]);
  w = await open({ hash: room('guild'), fix: list(rooms) });
  check('no conversation is listed as UNTITLED ROOM', !/UNTITLED/i.test(text(w)));
  check('an unnamed channel is named by who is in it', /^CHANNEL OF 3$/.test(nameOf(w, 'u1')) && /^CHANNEL OF 12$/.test(nameOf(w, 'u4')) && /^EMPTY CHANNEL$/.test(nameOf(w, 'u2')));
  check('two that still read alike are told apart; one that does not needs no note', !!hint(w, 'u2') && !!hint(w, 'u3') && hint(w, 'u2') !== hint(w, 'u3') && !hint(w, 'u1'), hint(w, 'u2') + ' / ' + hint(w, 'u3'));
  await click(w, rail(w, 'galaxy'), 150);
  check('two channels of one name are told apart by the chat service each is on', hint(w, 'proofs') === 'SN.TEST' && hint(w, '!proofs2:matrix.rekt.test') === 'REKT.TEST', hint(w, 'proofs') + ' / ' + hint(w, '!proofs2:matrix.rekt.test'));
  w = await open({ hash: room('tern'), fix: list(Object.values(R).concat([blank('u5', { joined: false, invited: true, invited_by: 'Tern' })])) });
  check('an unnamed channel you were asked into is named for who asked', /^CHANNEL FROM TERN$/.test(nameOf(w, 'u5')), nameOf(w, 'u5'));
  /* a focused input is padded 24px on the left: sized by its content box it ran out under SEND */
  const i = line(w);
  check('the message box is sized inside its own box, beside SEND', i.tagName === 'TEXTAREA' && /\.ms-field \{[^}]*width: 100%; box-sizing: border-box/.test(KIT) && i.parentElement.nextElementSibling.textContent === 'SEND');
}

/* ── The list as a long-lived account has it ─────────────────────────────── */
{
  const M0 = (await open({ hash: '#comms/identity' })).__MSG__, DATA = JSON.stringify({ rooms: M0.ACCOUNT.rooms, activity: M0.ACCOUNT.activity() });
  const w = await open({ hash: room('guild'), ms: 400, fix: {
    matrix_rooms: a => Object.assign({ guild_id: a.guildId, rally_room_id: rid('guild') }, JSON.parse(DATA)),
    matrix_object_room: a => (a.objectId === '2-223' ? { connected: true, alias: '#planet-2-223:' + HS, can_create: false, room_id: '!home:' + HS, joined: false, guild_id: a.guildId, server_name: HS } : { connected: true, alias: '#planet-' + a.objectId + ':' + HS, can_create: true, room_id: null, joined: false, guild_id: a.guildId, server_name: HS }) } }), d = w.document;
  const fold = () => d.querySelector('.tel-side [data-group="quiet"]'), quiet = ['e1', 'e2', 'e3', 'e4', 'live1', 'live2', 'trendy2'], under = n => !!(fold().compareDocumentPosition(row(w, n)) & 4);
  check('empty channels and stale battle channels are one folded line at the foot', !!fold() && /^Quiet ?7\b/.test(words(fold())) && fold().getAttribute('aria-expanded') === 'false' && quiet.every(n => !row(w, n)) && !d.querySelector('.tel-side [data-group="quiet"] ~ [data-group]'), fold() && words(fold()));
  await click(w, fold());
  check('pressed, it opens and says so; the choice is kept on this machine', fold().getAttribute('aria-expanded') === 'true' && quiet.every(n => !!row(w, n) && under(n)) && w.localStorage.getItem('structs.console.quiet-open') === '1');
  check('…and the keys stay on it', d.activeElement === fold());
  check('nothing was left or deleted by folding', !calls(w, 'matrix_leave').length && !calls(w, 'matrix_membership').length);
  check('a battle channel from two months ago does not say LIVE: it is stale', nameOf(w, 'live1') === 'BATTLE · SPEARPOINT' && !/LIVE/.test(words(row(w, 'live1'))) && /stale/.test(row(w, 'live1').title), nameOf(w, 'live1') + ' | ' + row(w, 'live1').title);
  check('a channel with unread, a pinned one and the guild\'s own are never folded', ['cluster', 'proofs', 'guild'].every(n => !under(n)));
  const hints = ns => ns.map(n => hint(w, n));
  check('the two stale battle channels and the four empty channels are each told apart', new Set(hints(['live1', 'live2'])).size === 2 && hints(['e1', 'e2', 'e3', 'e4']).every(Boolean) && new Set(hints(['e1', 'e2', 'e3', 'e4'])).size === 4, hints(['live1', 'live2', 'e1', 'e2', 'e3', 'e4']).join(' / '));
  check('every row in the list is one channel, once', (() => { const ids = [...d.querySelectorAll('.tel-side [data-room]')].map(a => a.dataset.room); return new Set(ids).size === ids.length; })());
  check('your own fleet\'s channel is YOUR FLEET; the id is on its title', nameOf(w, 'fleet') === 'YOUR FLEET' && /9-194/.test(row(w, 'fleet').title) && !/9-194/.test(words(row(w, 'fleet'))), row(w, 'fleet').title);
  check('a fleet is its owner\'s', nameOf(w, 'fleet172') === 'LORRAINE-HAMILTON\'S FLEET' && /9-172/.test(row(w, 'fleet172').title));
  check('a fleet whose owner has no name is given none (the id is on its title)', /^FLEET( 9-1)?$/.test(nameOf(w, 'fleet1')) && /9-1/.test(row(w, 'fleet1').title), nameOf(w, 'fleet1'));
  check('an unnamed planet is its owner\'s, by one rule, whichever read knew the owner', nameOf(w, 'planet') === 'GRAHAM-EDWARDS\'S PLANET' && nameOf(w, 'planet2') === 'MARILYN-FENWICK\'S PLANET' && /2-22432/.test(row(w, 'planet').title) && /2-39322/.test(row(w, 'planet2').title), nameOf(w, 'planet') + ' | ' + nameOf(w, 'planet2'));
  check('the names arrived after the list was first drawn (one read of planet names, cards for the rest)', calls(w, 'mcp_planet_names').some(c => (c.args.ids || []).includes('2-39322')) && calls(w, 'matrix_refs').some(c => c.args.ids.includes('9-172')));
  const mine = d.querySelector('.tel-side [data-home="2-223"]');
  check('your own planet\'s channel is in the list when it exists and you are not in it', !!mine && words(mine) === 'OYMOP MAJOR' && /not joined/.test(mine.title) && /not joined/.test(mine.getAttribute('aria-label')), mine && mine.title);
  check('finding it made and joined nothing', !calls(w, 'matrix_object_room_create').length && !calls(w, 'matrix_join').length);
  await click(w, mine, 150);
  check('it opens the planet\'s conversation, and still makes and joins nothing', w.location.hash === '#comms/object/2-223' && !calls(w, 'matrix_object_room_create').length && !calls(w, 'matrix_join').length);

  await click(w, rail(w, 'galaxy'), 250);
  check('a pinned channel is not listed a second time; the other SN CORP says which service it is on', d.querySelectorAll('.tel-side [data-room="' + rid('proofs') + '"]').length === 1 && hint(w, 'proofs') === 'SN.TEST' && hint(w, '!sn2:matrix.rekt.test') === 'REKT.TEST');
  check('a guild named in Hangul keeps its name', nameOf(w, 'hangul') === '우주상사' && row(w, 'hangul').getAttribute('aria-label').startsWith('우주상사'));
  check('a battle channel whose lobby can still be open says LIVE and is not folded', nameOf(w, 'liveNow') === 'LIVE · MIRROR MATCH' && !under('liveNow'));
  await click(w, rail(w, 'dm'), 250);
  check('TRENDY is listed once under Direct; the empty second conversation is under QUIET, told apart by when it was made', hints(['trendy', 'trendy2']).every(h => /MADE [A-Z]{3} \d{1,2}/.test(h)) && new Set(hints(['trendy', 'trendy2'])).size === 2 && !under('trendy') && under('trendy2'), hints(['trendy', 'trendy2']).join(' / '));
  check('a name too long for its row is whole on its title and to a reader', nameOf(w, 'kilgore') === 'KILGORE CRABLA – GUILD OF THE LONG NAME' && row(w, 'kilgore').title.startsWith('KILGORE CRABLA – GUILD OF THE LONG NAME') && row(w, 'kilgore').getAttribute('aria-label').startsWith('KILGORE CRABLA – GUILD OF THE LONG NAME'));

  /* the person beside a direct conversation */
  const prof = () => d.querySelector('.tel-panel .tel-prof'), count = (n, re) => (words(n).match(re) || []).length;
  await go(w, room('reactin')); await settle(w, 300);
  check('the person is drawn once: portrait, name, what they are to you, and no id', !!prof().querySelector('.tel-face') && count(prof(), /REACTIN/g) === 1 && words(prof().querySelector('.top')) === 'REACTIN Guild-mate'.replace(' ', '') && !/1-195\b/.test(words(prof()).replace(/2-195/g, '')), words(prof()));
  check('the battle inside says how old it is, by the rule the list uses', /66 D(AYS)? AGO/.test(words(d.querySelector('.tel-log [data-kind="sim"]'))) && !/LOBBY OPEN/.test(words(d.querySelector('.tel-log [data-kind="sim"]'))), words(d.querySelector('.tel-log [data-kind="sim"]')));
  await go(w, room('nameless')); await settle(w, 300);
  check('a player known only by an id shows it once in their profile, not as a name and again under it', count(prof().querySelector('.top'), /1-777/g) === 1, words(prof().querySelector('.top')));
  check('…and once on the tab', count(main(w).querySelector('.tel-tab'), /1-777/g) === 1, words(main(w).querySelector('.tel-tab')));
  await go(w, room('kilgore')); await settle(w, 300);
  check('a long name is whole in the profile, with their guild', words(prof().querySelector('.top .tel-name')) === 'KILGORE CRABLA – GUILD OF THE LONG NAME' && !prof().querySelector('.top .tel-name').classList.contains('cut') && /GLN/.test(words(prof().querySelector('.top .tel-meta'))));
}

/* ── Carrying an object to a conversation ────────────────────────────────── */
{
  const w = await open({ hash: '#comms/people' }), d = w.document;
  const sends = () => calls(w, 'matrix_send').length, n0 = sends(), tied = id => main(w).querySelector('.tel-line [data-attached' + (id ? '="' + id + '"' : '') + ']'), subject = id => main(w).querySelector('.tel-subject [data-ref="' + id + '"]');
  const to = () => [...main(w).querySelectorAll('[data-to] [data-dest]')].map(a => a.dataset.dest + ':' + words(a).replace(/^#/, '') + (a.getAttribute('aria-pressed') === 'true' ? '*' : '')).join(' '), dest = k => main(w).querySelector('[data-to] [data-dest="' + k + '"]');
  w.Shell.talk('4-4'); await settle(w, 250);
  check('messages about a substation open the guild\u2019s channel with it attached, not an empty list', w.location.hash === '#comms/about/4-4' && row(w, 'guild').getAttribute('aria-current') === 'true' && !!tied('4-4') && words(tied('4-4')) === 'NORTH RING' && /Eyes on the shield/.test(text(w)), w.location.hash);
  w.Shell.talk('10-88'); await settle(w, 250);
  check('an object with an owner opens with its owner, attached, and says where else it can go', w.location.hash === '#comms/about/10-88' && title(w) === 'SABLE' && !!tied('10-88') && to() === 'owner:SABLE* guild:ORBITAL HYDRO', title(w) + ' ' + to());
  check('the line is still a face, one field and SEND', main(w).querySelectorAll('[aria-label="Message"]').length === 1 && !!act(main(w).querySelector('.tel-line'), 'SEND') && !!main(w).querySelector('.tel-line [data-speaker]'));
  await click(w, dest('guild'), 250);
  check('picking the guild\'s channel opens it with the object still attached', title(w) === 'ORBITAL HYDRO' && !!tied('10-88') && to() === 'owner:SABLE guild:ORBITAL HYDRO*' && /Eyes on the shield/.test(text(w)), title(w) + ' | ' + to());
  check('nothing was sent, made or joined by picking', sends() === n0 && !calls(w, 'matrix_dm').length && !calls(w, 'matrix_join').length);
  await click(w, dest('owner'), 250);
  check('and back to its owner, still attached', title(w) === 'SABLE' && !!tied('10-88'));
  await click(w, dest('guild'), 250);
  await say(w, line(w), 'Who rents this?', 200);
  check('sent in the channel, the attachment travels in that message', sends() === n0 + 1 && last(w, 'matrix_send').args.roomId === rid('guild') && last(w, 'matrix_send').args.body === 'Who rents this? 10-88', JSON.stringify(last(w, 'matrix_send').args));
  check('once sent it is off the line, and the offer of where it goes with it', !tied() && to() === '');
  w.Shell.messagesDock({ playerId: '1-61' }); await settle(w, 200);
  check('and it does not follow into the next conversation', !tied());
  w.Shell.talk('5-2071', '1-61'); await settle(w, 250);
  check('the owner the caller names wins', w.location.hash === '#comms/about/5-2071/1-61' && title(w) === 'TERN' && !!tied('5-2071') && to() === 'owner:TERN* guild:ORBITAL HYDRO', to());
  await click(w, tied('5-2071').querySelector('[aria-label="Remove 5-2071"]'));
  check('the attachment can be removed, and the TO line goes with it', !tied() && to() === '');
  w.Shell.messagesDock({ roomId: rid('guild') }); await settle(w, 200);
  check('a removed attachment is not carried', !tied());
  w.Shell.messagesDock({ about: '2-8812' }); await settle(w, 250);
  check('a planet opens in its own channel, which is one of three places', !!subject('2-8812') && !tied() && /^room:ASHFALL( 2-8812)?\* owner:KESTREL guild:ORBITAL HYDRO$/.test(to()), to());
  await click(w, dest('owner'), 250);
  check('picked for its owner, the planet is attached there', title(w) === 'KESTREL' && !!tied('2-8812') && /^room:ASHFALL( 2-8812)? owner:KESTREL\* guild:ORBITAL HYDRO$/.test(to()), title(w) + ' | ' + to());
  await click(w, dest('room'), 250);
  check('back in its own channel it is the subject, not an attachment to itself', !!subject('2-8812') && !tied() && /^room:ASHFALL( 2-8812)?\*/.test(to()));
  w.Shell.talk('2-8812'); await settle(w, 250);
  check('the planet\'s own message icon offers the same places', !!subject('2-8812') && !tied() && /^room:ASHFALL( 2-8812)?\* owner:KESTREL guild:/.test(to()), to());
  check('none of that sent anything', sends() === n0 + 1 && !calls(w, 'matrix_dm').length && !calls(w, 'matrix_object_room_create').length);
  await go(w, '#comms/about/4-4/1-61'); await settle(w, 250);
  check('the address opens with the owner named, attached', title(w) === 'TERN' && !!tied('4-4') && to() === 'owner:TERN* guild:ORBITAL HYDRO', to());
  await click(w, rail(w, 'guild'), 250);
  await click(w, row(w, 'cluster'), 250);
  check('switching conversation from the list keeps the attachment', w.location.hash === room('cluster') && !!tied('4-4') && words(tied('4-4')) === 'NORTH RING', w.location.hash);
  await click(w, dest('guild'), 250);
  check('and the TO line still takes it to the guild\'s channel', w.location.hash === room('guild') && !!tied('4-4') && /guild:ORBITAL HYDRO\*/.test(to()), w.location.hash + ' | ' + to());
  check('still nothing sent', sends() === n0 + 1);
  await click(w, tied('4-4').querySelector('[aria-label="Remove 4-4"]'));
  await go(w, room('cluster')); await settle(w, 200);
  check('taken off, it is gone from the next conversation too', !tied());
  check('no dock is ever drawn', !d.getElementById('sx-dock'));
  const N = w.ConsoleMenu.needRoute;
  check('needs you: an invitation opens the conversation; one with none, the guild\'s members', N({ kind: 'invite', plan: { args: { guild_id: '0-15', player_id: '1-61' } } }) === 'comms/dm/1-61' && N({ kind: 'invite', plan: { args: { guild_id: '0-16' } } }) === 'guild/members/0-16');
}

/* ── Hide names ──────────────────────────────────────────────────────────── */
{
  const w = await open({ hash: room('guild'), ms: 300 }), d = w.document, ev = id => d.querySelector('.tel-log [data-event="' + id + '"]');
  const KEY = 'structs.console.hide-names', stand = id => (words(ev(id).querySelector('.who .tel-name')).match(/^PLAYER \d+$/i) || [''])[0].toUpperCase();
  check('names are shown unless the switch is on', /TERN/.test(words(ev('$g1'))) && nameOf(w, 'guild') === 'ORBITAL HYDRO' && w.localStorage.getItem(KEY) !== '1');
  await go(w, '#comms/identity'); await has(w, () => check1(w, 'Hide names'));
  check('the switch lives in Identity, off', check1(w, 'Hide names').getAttribute('aria-checked') === 'false');
  await click(w, check1(w, 'Hide names'), 150);
  check('and is kept on this machine', w.localStorage.getItem(KEY) === '1' && check1(w, 'Hide names').getAttribute('aria-checked') === 'true');
  await go(w, room('guild')); await settle(w, 200);
  const t = text(w), rooms = [...d.querySelectorAll('.tel-side [data-room]')];
  check('other people\u2019s names are stand-ins, the same one each time', !/\b(TERN|ILEX|SABLE|WREN|KESTREL)\b/i.test(t) && !!stand('$g2') && stand('$g1') === stand('$g5') && stand('$g1') !== stand('$g2'), (t.match(/.{0,40}\b(TERN|ILEX|SABLE|WREN|KESTREL)\b.{0,40}/i) || [stand('$g1') + stand('$g2')])[0]);
  check('their portraits are the plain glyph, yours is your own', !heads(ev('$g2')) && !!ev('$g2').querySelector('.tel-face') && heads(ev('$g3')) === '4' && /MARROW/.test(words(ev('$g3').querySelector('.who'))));
  check('channel names are stand-ins too', !/ORBITAL HYDRO|CLUSTER\b|WATER WING|WAR ROOM|TRADE/.test(t) && rooms.length > 5 && rooms.every(a => /^(CHANNEL|PLAYER) \d+/.test(words(a))), rooms.map(words).join('|') + (t.match(/.{0,30}(ORBITAL HYDRO|WATER WING|WAR ROOM).{0,30}/) || [''])[0]);
  const hidden = /\b(TERN|ILEX|SABLE|KESTREL|ASHFALL|ORBITAL HYDRO|WAR ROOM)\b|\b1-(61|322|1204|88)\b|2-8812/i, told = [...d.querySelectorAll('#tel .tel-railbar *, #tel .tel-side *, #tel .tel-tab *, #tel .tel-log .who *')].flatMap(n => [n.getAttribute('title'), n.getAttribute('aria-label')]).filter(x => x && hidden.test(x));
  check('…and no title or spoken name gives one away', !told.length, [...new Set(told)].join(' | '));
  check('what people wrote is not touched', /North Ring is full/.test(t));
  w.Shell.messagesDock({ playerId: '1-61' }); await settle(w, 250);
  const tab = words(main(w).querySelector('.tel-tab')), prof = words(d.querySelector('.tel-panel'));
  check('a direct conversation\u2019s tab and profile hide them as well', !/TERN|1-61|\bOH\b/.test(tab + prof) && /PLAYER \d/.test(tab), tab + ' | ' + prof);
  await go(w, '#comms/people'); await has(w, () => page(w) && page(w).querySelector('[data-pid]'));
  const p = words(page(w)) + [...page(w).querySelectorAll('[aria-label], [title]')].map(n => (n.getAttribute('aria-label') || '') + ' ' + (n.title || '')).join(' ');
  check('the directory hides names and ids', !/TERN|ILEX|SABLE|1-61|1-322/i.test(p) && /PLAYER \d/.test(p), p.slice(0, 200));
  await go(w, '#comms/identity'); await has(w, () => main(w).querySelector('[data-identity="0-1"]'));
  check('your own replicants keep their names', /VANTA-017/.test(text(w)) && /MARROW/.test(words(main(w).querySelector('[data-identity="0-1"]'))));
  await click(w, check1(w, 'Hide names'), 150);
  await go(w, room('guild')); await settle(w, 200);
  check('switching it off brings the names back', /TERN/.test(words(ev('$g1'))) && nameOf(w, 'guild') === 'ORBITAL HYDRO');
}

done();
