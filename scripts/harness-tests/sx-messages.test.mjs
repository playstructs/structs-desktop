// Messages: the icon's count, the inbox, the conversation, the dock, people, search, identity.
import { boot, text, calls, go, settle, check, done } from './_sx.mjs';

const HS = 'matrix.oh.test', ME = '@1-194:' + HS, rid = n => '!' + n + ':' + HS, enc = encodeURIComponent;
const open = (extra = {}) => boot({ rooms: ['messages'], fixtures: ['messages'], ...extra });
const act = (root, label) => [...root.querySelectorAll('a')].find(a => a.textContent.trim() === label);
const click = async (w, node, ms) => { node.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true })); await settle(w, ms || 60); };
const key = (w, field, k) => field.dispatchEvent(new w.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
const type = (w, field, v) => { field.value = v; field.dispatchEvent(new w.Event('input', { bubbles: true })); };
const say = async (w, field, v) => { type(w, field, v); key(w, field, 'Enter'); await settle(w, 80); };
const line = w => w.document.querySelector('#workspace input[aria-label="Message"]');
const last = (w, cmd) => calls(w, cmd).pop();
const room = (name, tail) => '#comms/0-1/' + enc(rid(name)) + (tail || '');

/* ── The icon, the inbox, a conversation ─────────────────────────────────── */
{
  const w = await open({ hash: '#comms' }), d = w.document;
  check('the message icon carries the unread total, without machine traffic', d.getElementById('sx-messages').textContent.trim() === '9', d.getElementById('sx-messages').textContent);
  check('messages has its four tabs', [...d.querySelectorAll('.sui-screen-nav-item')].map(a => a.textContent).join(' ') === 'INBOX PEOPLE SEARCH IDENTITY');
  const t = text(w);
  check('the inbox groups conversations', /INVITED · 1/.test(t) && /PINNED/.test(t) && /DIRECT/.test(t) && /LOCAL NET/.test(t) && /GALAXY NET/.test(t), t.slice(0, 300));
  check('the inbox names rooms and people', /#ORBITAL HYDRO/.test(t) && /ASHFALL 2-8812/.test(t) && /TERN/.test(t) && /#WAR ROOM/.test(t));
  check('machine rooms are not listed', !/WORK BUS/.test(t));
  check('unread rooms carry their count', d.querySelector('[data-room="' + rid('cluster') + '"]').textContent === '#CLUSTER6');
  check('reading a conversation clears its mark in the inbox', d.querySelector('[data-room="' + rid('tern') + '"]').textContent === 'TERN');
  check('a muted room reads muted', d.querySelector('[data-room="' + rid('trade') + '"]').textContent.includes('MUTED'));
  check('it opens on the conversation that named you', d.querySelector('[data-room="' + rid('tern') + '"]').getAttribute('aria-current') === 'true' && /Can you cover Dockside\?/.test(t));
  check('opening a conversation marks it read', last(w, 'matrix_mark_read') && last(w, 'matrix_mark_read').args.eventId === '$d2' && last(w, 'matrix_mark_read').args.expectedActor === ME);

  await go(w, room('guild'));
  const g = text(w);
  check('the room is named with its people', /#ORBITAL HYDRO5,078PINGMUTE/.test(g), g.slice(0, 200));
  check('messages are drawn with who said them', /TERNOH/.test(g) && /North Ring is full/.test(g) && /Two starfighters on station/.test(g));
  check('a run from one sender is collapsed under one name', d.querySelector('[data-event="$g1b"]').textContent === 'Water fleets only.');
  check('your own message is marked yours', /MARROWYOU/.test(d.querySelector('[data-event="$g3"]').textContent));
  check('days and the unread line divide the room', /YESTERDAY/.test(g) && /TODAY/.test(g) && /NEW · 2/.test(g));
  check('a reply quotes what it answers', /TERN North Ring is full\./.test(d.querySelector('[data-event="$g2"]').textContent));
  check('thread replies are counted on their root, not drawn in the room', /3 REPLIES/.test(d.querySelector('[data-event="$g2"]').textContent) && !d.querySelector('[data-event="$t1"]'));
  check('reactions show their counts', d.querySelector('[data-event="$g1"] .rx.sx-on').textContent === '3' && d.querySelectorAll('[data-event="$g1"] .rx').length === 3);
  check('an object named in a message unfurls as a row under it', /ASHFALL 2-8812RAIDED · SHIELD 62WATCH/.test(d.querySelector('[data-event="$g1"] [data-ref="2-8812"]').textContent), d.querySelector('[data-event="$g1"]').textContent);
  check('a message body is never markup', !d.querySelector('[data-event="$g5"] img, [data-event="$g5"] b') && /<img src=x onerror=alert\(1\)> <b>bold<\/b>/.test(d.querySelector('[data-event="$g5"]').textContent));
  check('an edited message says so', /EDITED/.test(d.querySelector('[data-event="$g5"]').textContent));
  check('a removed message leaves a line', /MESSAGE REMOVED/.test(d.querySelector('[data-event="$g6"]').textContent));
  check('a ping lands as its card', /NEED POWER/.test(d.querySelector('[data-card="ping"]').textContent) && /NORTH RING/.test(d.querySelector('[data-card="ping"]').textContent) && /use Dockside/.test(d.querySelector('[data-card="ping"]').textContent));
  check('who has seen your last message is shown', /SEEN BY ILEX, TERN/.test(g));
  check('the side column reads who is here and what is pinned', /HERE · 3/.test(g) && /PINNED · 1/.test(g) && /NAMED HERE/.test(g), g.slice(-300));
  check('images wait to be asked for', !d.querySelector('[data-event="$g7"] img') && !calls(w, 'matrix_media').length);
  await click(w, act(d.querySelector('[data-event="$g7"]'), 'SHOW IMAGE'));
  check('an image only ever comes from the desktop app as data', last(w, 'matrix_media').args.mxc === 'mxc://' + HS + '/shield' && d.querySelector('[data-event="$g7"] img').src.startsWith('data:image/png'));

  /* the more menu of an object row */
  await click(w, d.querySelector('[data-ref="2-8812"] [aria-label="More for 2-8812"]'));
  const more = d.querySelector('[data-ref="2-8812"]').textContent;
  check('the more menu holds the readings and the other verbs', /SHIELD62/.test(more) && /COPY ID/.test(more) && /OPEN ITS ROOM/.test(more) && /PING ABOUT IT/.test(more), more);

  /* sending */
  const before = calls(w, 'matrix_send').length;
  let release;
  w.__FIX__.matrix_send = () => new Promise(r => { release = () => r({ event_id: '$mine1', msgtype: 'm.text', mentioned: 0 }); });
  type(w, line(w), 'Four slots free at Dockside.'); key(w, line(w), 'Enter'); await settle(w, 60);
  check('a send shows at once, before the server answers', /Four slots free at Dockside\./.test(text(w)) && /WAITING TO SEND/.test(text(w)) && line(w).value === '');
  release(); await settle(w, 60);
  const s = last(w, 'matrix_send').args;
  check('send goes to the room as the account on screen', calls(w, 'matrix_send').length === before + 1 && s.roomId === rid('guild') && s.guildId === '0-1' && s.expectedActor === ME && s.body === 'Four slots free at Dockside.' && s.msgtype === 'm.text', JSON.stringify(s));
  check('the sent message settles in place', !/WAITING TO SEND/.test(text(w)) && !!d.querySelector('[data-event="$mine1"]'));
  w.__EMIT__('matrix::timeline', { guild_id: '0-1', room_id: rid('guild'), messages: [{ event_id: '$mine1', sender: ME, sender_name: 'Marrow', body: 'Four slots free at Dockside.', kind: 'text', self: true, admin: false, ts: Date.now() }] });
  await settle(w);
  check('the echo from the server does not double it', d.querySelectorAll('[data-event="$mine1"]').length === 1);

  w.__FIX__.matrix_send = () => { throw new Error('Comms is not connected — open Comms to sign in'); };
  await say(w, line(w), 'Second try.');
  check('a failed send stays on screen in the backend’s words', /Second try\./.test(text(w)) && /NOT SENT · COMMS IS NOT CONNECTED/.test(text(w)) && !!act(d, 'RETRY'));
  w.__FIX__.matrix_send = () => ({ event_id: '$mine2', msgtype: 'm.text', mentioned: 0 });
  await click(w, act(d, 'RETRY'));
  check('retry sends the same words again', last(w, 'matrix_send').args.body === 'Second try.' && !/NOT SENT/.test(text(w)) && !!d.querySelector('[data-event="$mine2"]'));

  /* live events */
  w.__EMIT__('matrix::timeline', { guild_id: '0-1', room_id: rid('guild'), messages: [{ event_id: '$live1', sender: '@1-61:' + HS, sender_name: 'Tern', sender_tag: 'OH', body: 'Hold the line.', kind: 'text', self: false, admin: false, ts: Date.now() }] });
  await settle(w);
  check('a message that arrives is drawn', /Hold the line\./.test(text(w)));
  check('and read, since you are looking at it', last(w, 'matrix_mark_read').args.eventId === '$live1');
  w.__EMIT__('matrix::timeline', { guild_id: '0-1', room_id: rid('cluster'), messages: [{ event_id: '$else', sender: '@1-61:' + HS, sender_name: 'Tern', body: 'Elsewhere.', kind: 'text', self: false, admin: false, ts: Date.now() }] });
  await settle(w);
  check('a message for another room stays out', !/Elsewhere\./.test(text(w)));
  w.__EMIT__('matrix::edited', { actor: ME, guild_id: '0-1', room_id: rid('guild'), event_id: '$live1', body: 'Hold the line, all of you.' });
  w.__EMIT__('matrix::reactions', { actor: ME, guild_id: '0-1', room_id: rid('guild'), event_id: '$live1', reactions: [{ key: ':okay:', count: 4, mine: false, who: [] }] });
  w.__EMIT__('matrix::typing', { guild_id: '0-1', room_id: rid('guild'), names: ['Ilex'] });
  await settle(w);
  const lv = d.querySelector('[data-event="$live1"]').textContent;
  check('an edit, a reaction and typing arrive live', /Hold the line, all of you\./.test(lv) && /EDITED/.test(lv) && /4/.test(d.querySelector('[data-event="$live1"] .rx').textContent) && /ILEX IS WRITING/.test(text(w)));
  w.__EMIT__('matrix::redacted', { actor: ME, guild_id: '0-1', room_id: rid('guild'), event_id: '$live1' });
  await settle(w);
  check('a removal arrives live', /MESSAGE REMOVED/.test(d.querySelector('[data-event="$live1"]').textContent));
  w.__EMIT__('matrix::sync_health', { guild_id: '0-1', ok: false, reason: 'timeout' });
  await settle(w);
  check('a stalled chat says so and offers a way back', /CHAT STALLED/.test(text(w)) && /RECONNECT/.test(text(w)));
  w.__EMIT__('matrix::sync_health', { guild_id: '0-1', ok: true });
  await settle(w);
  check('and clears when it recovers', !/CHAT STALLED/.test(text(w)));

  /* reactions, replies, delete */
  await click(w, d.querySelector('[data-event="$g1"] .rx.sx-on'));
  const rx = last(w, 'matrix_react').args;
  check('pressing your reaction takes it back', rx.eventId === '$g1' && rx.key === ':raid:' && rx.on === false && rx.expectedActor === ME && d.querySelectorAll('[data-event="$g1"] .rx.sx-on').length === 0, JSON.stringify(rx));
  await click(w, d.querySelector('[data-event="$g2"] [aria-label^="Actions for"]'));
  await click(w, act(d.querySelector('[data-event="$g2"]'), 'REPLY'));
  check('a reply shows what it answers above the line', /REPLY TOILEX/.test(text(w)));
  await say(w, line(w), 'I have it.');
  const rp = last(w, 'matrix_send').args;
  check('a reply names the message it answers', rp.replyTo && rp.replyTo.eventId === '$g2' && rp.replyTo.sender === '@1-322:' + HS && rp.body === 'I have it.', JSON.stringify(rp));
  await click(w, d.querySelector('[data-event="$g3"] [aria-label^="Actions for"]'));
  await click(w, act(d.querySelector('[data-event="$g3"]'), 'DELETE'));
  check('deleting asks first: nothing is sent yet', /DELETE MESSAGE/.test(d.querySelector('.sx-float').textContent) && !calls(w, 'matrix_redact').length);
  await click(w, act(d.querySelector('.sx-float'), 'DELETE'));
  check('delete removes that message as you', last(w, 'matrix_redact').args.eventId === '$g3' && last(w, 'matrix_redact').args.expectedActor === ME);
  await click(w, act(d.querySelector('.sx-float'), 'DONE'));
  check('and the room shows it gone', /MESSAGE REMOVED/.test(d.querySelector('[data-event="$g3"]').textContent));

  /* the line is a command line */
  const sends = calls(w, 'matrix_send').length;
  type(w, line(w), '/');
  check('a slash lists the commands', /\/DMPLAYER/.test(text(w)) && /\/WHOISID/.test(text(w)));
  type(w, line(w), '/wh'); key(w, line(w), 'Tab');
  check('tab completes a command', line(w).value === '/whois ');
  await say(w, line(w), '/whois 1-61');
  check('a command answers only to you, and sends nothing', /ONLY YOU SEE THIS/.test(text(w)) && /Tern · \[OH\] Orbital Hydro · Alpha 1,204/.test(text(w)) && calls(w, 'matrix_send').length === sends);
  await say(w, line(w), '/nope');
  check('an unknown command is refused, not sent', /Unknown command \/nope/.test(text(w)) && calls(w, 'matrix_send').length === sends);
  key(w, line(w), 'ArrowUp');
  check('up recalls what you sent', line(w).value === '/nope');
  key(w, line(w), 'ArrowUp');
  check('and steps back through it', line(w).value === '/whois 1-61');
  type(w, line(w), 'te'); key(w, line(w), 'Tab');
  check('tab completes a name from the room', line(w).value === 'Tern ');
  type(w, line(w), '');

  /* ping */
  await click(w, act(d, 'PING'));
  await click(w, d.querySelector('[data-ping-form] [aria-label="NEED POWER"]'));
  type(w, d.querySelector('[data-ping-form] input[aria-label="About"]'), '4-4');
  type(w, d.querySelector('[data-ping-form] input[aria-label="Note"]'), 'browning out');
  await click(w, act(d.querySelector('[data-ping-form]'), 'PING'), 100);
  const pg = last(w, 'matrix_ping_post').args;
  check('a ping posts its kind, subject and note to this room', pg.kind === 'need_power' && pg.subject.kind === 'substation' && pg.subject.id === '4-4' && pg.words === 'browning out' && pg.room === rid('guild') && pg.expected_actor === ME && !d.querySelector('[data-ping-form]'), JSON.stringify(pg));

  /* a thread */
  await click(w, act(d.querySelector('[data-event="$g2"]'), '3 REPLIES'), 100);
  const th = text(w);
  check('a thread opens beside the room with its replies', /THREAD/.test(th) && /Mine\. 64% and climbing\./.test(th) && /Slots sent\. Two of mine\./.test(th) && last(w, 'matrix_thread_page').args.eventId === '$g2');
  const tline = [...d.querySelectorAll('#workspace input[aria-label="Message"]')].find(i => i.placeholder === 'REPLY');
  await say(w, tline, 'Sending two more.');
  const tr = last(w, 'matrix_thread_reply').args;
  check('a reply in the thread goes to the thread', tr.eventId === '$g2' && tr.body === 'Sending two more.' && tr.replyTo.eventId === '$t3' && tr.roomId === rid('guild'), JSON.stringify(tr));
  await click(w, d.querySelector('[aria-label="Close the thread"]'));
  check('closing the thread brings the room’s people back', /HERE · 3/.test(text(w)));
  await click(w, act(d, 'EARLIER'), 100);
  check('earlier messages are read from before the first one', last(w, 'matrix_backfill').args.beforeEvent === '$g0' && last(w, 'matrix_backfill').args.expectedActor === ME && /From before\./.test(text(w)));
}

/* ── Cards: a Cluster call, a battle, a deal ─────────────────────────────── */
{
  const w = await open({ hash: room('cluster') }), d = w.document;
  const card = d.querySelector('[data-card="work"]');
  check('a Cluster call is a card with its proof and state', /CLUSTER CALL/.test(card.textContent) && /RAID 9-194/.test(card.textContent) && /OPEN/.test(card.textContent) && last(w, 'matrix_work_status').args.blockStart === 2612000, card.textContent);
  check('a finished proof is a line', /PROOF SENT BY 1-322 · RAID 9-194/.test(text(w)));
  await click(w, act(card, 'CONTRIBUTE'));
  const wa = last(w, 'matrix_work_accept').args;
  check('contribute accepts that offer', wa.offerEvent === '$c1' && wa.objectId === '9-194' && wa.task === 'RAID' && wa.blockStart === 2612000 && wa.targetId === '2-8812' && wa.roomId === rid('cluster') && /CONTRIBUTING/.test(card.textContent), JSON.stringify(wa));

  const w2 = await open({ hash: room('cluster'), fix: { matrix_work_accept: () => { throw new Error('that offer is stale — 9-194 is now on cycle 2612400, not 2612000'); }, matrix_work_status: { known: true, live: true, current: 2612000 } } });
  await click(w2, act(w2.document.querySelector('[data-card="work"]'), 'CONTRIBUTE'));
  check('a refused contribution is shown in the backend’s words', /THAT OFFER IS STALE/.test(w2.document.querySelector('[data-card="work"]').textContent));

  await go(w, room('tern'));
  const sim = d.querySelector('[data-card="sim"]');
  check('a battle challenge is a card', /MIRROR MATCH/.test(sim.textContent) && /SIMULATION/.test(sim.textContent) && /CHALLENGEHARD/.test(sim.textContent), sim.textContent);
  await click(w, act(sim, 'OPEN'));
  check('opening it reads the challenge and its best run', last(w, 'matrix_sim_thread').args.eventId === '$d1' && /BESTTERN · 02:10/.test(sim.textContent));
  await click(w, act(sim, 'PRACTICE'), 100);
  const so = last(w, 'sim_challenge_open').args;
  check('practice hands off to the simulator', so.eventId === '$d1' && so.battle === 'mirror-1' && so.roomId === rid('tern') && /SIMULATOR OPENED/.test(sim.textContent), JSON.stringify(so));
  check('a direct conversation shows the player beside it', /SEENNOW/.test(text(w)) && /CHALLENGE/.test(text(w)));

  await go(w, room('sable'));
  const deal = d.querySelector('[data-card="deal"]');
  check('a provider in a message is an offer card', /POWER OFFERSABLEOPEN/.test(deal.textContent) && /YOU PAY10\.0M UALPHA/.test(deal.textContent), deal.textContent);
  type(w, deal.querySelector('input[aria-label="Blocks"]'), '200');
  await click(w, act(deal, 'RENT'));
  const tk = d.querySelector('.sx-float');
  check('renting shows a ticket first', /RENT POWER/.test(tk.textContent) && /20\.0M UALPHA/.test(tk.textContent) && !calls(w, 'matrix_agreement_open').length, tk.textContent);
  await click(w, act(tk, 'RENT'));
  const ag = last(w, 'matrix_agreement_open').args;
  check('signing opens the agreement with what the ticket said', ag.providerId === '10-88' && ag.capacity === 100000 && ag.duration === 200, JSON.stringify(ag));
}

/* ── Routes: a message, an object, a player ──────────────────────────────── */
{
  const w = await open({ hash: room('guild', '/event/' + enc('$g1')) }), d = w.document;
  const cx = last(w, 'matrix_message_context').args;
  check('a room that named you says so', d.querySelector('[data-room="' + rid('tern') + '"]').textContent === 'TERN@1');
  check('a link to a message opens the room at it', cx.eventId === '$g1' && cx.roomId === rid('guild') && cx.expectedActor === ME && /AROUND/.test(text(w)) && !!d.querySelector('[data-event="$g1"]').style.background);
  await click(w, act(d, 'LATEST'), 100);
  check('latest returns to the live room', /Eyes on the shield\./.test(text(w)));

  await go(w, '#comms/object/2-8812');
  check('an object’s conversation names its subject first', /ASHFALL 2-8812/.test(d.querySelector('[data-subject="2-8812"]').textContent) && /RAIDED/.test(d.querySelector('[data-subject="2-8812"]').textContent) && /SHIELD 62/.test(text(w)) && /Two of their starfighters just left\./.test(text(w)));

  await go(w, '#comms/object/2-999');
  check('opening an object with no room makes nothing', !calls(w, 'matrix_object_room_create').length && /NO MESSAGES YET/.test(text(w)));
  await say(w, line(w), 'Anyone home?');
  const oc = last(w, 'matrix_object_room_create');
  check('sending makes the room, then sends into it', oc && oc.args.objectId === '2-999' && oc.args.review.alias === '#planet-2-999:' + HS && last(w, 'matrix_send').args.roomId === '!obj-2-999:' + HS && last(w, 'matrix_send').args.body === 'Anyone home?', JSON.stringify(oc && oc.args));

  await go(w, '#comms/dm/1-322');
  check('opening a player you have never written to makes nothing', !calls(w, 'matrix_dm').length && /ILEX/.test(text(w)));
  await say(w, line(w), 'Thanks.');
  check('sending opens the direct conversation, then sends', last(w, 'matrix_dm').args.playerId === '1-322' && last(w, 'matrix_dm').args.expectedActor === ME && last(w, 'matrix_send').args.roomId === '!dm-1-322:' + HS);
  await go(w, '#comms/dm/1-61');
  check('a player you already talk to opens that conversation', /Can you cover Dockside\?/.test(text(w)));
  await go(w, '#comms/0-1/' + enc('!missing:test'));
  check('an unknown room is refused with a way back', /THAT CONVERSATION IS NOT IN YOUR LIST/.test(text(w)) && /TRY AGAIN/.test(text(w)));
  await go(w, '#messages');
  check('the new name routes too', /INVITED · 1/.test(text(w)));
}

/* ── The dock ─────────────────────────────────────────────────────────────── */
{
  const w = await open({ hash: '#comms/people' }), d = w.document, dock = () => d.getElementById('sx-dock');
  w.Shell.messagesDock(); await settle(w, 100);
  check('the dock opens as the inbox', dock() && /INBOX/.test(dock().querySelector('.sui-screen-nav-items').textContent) && /#ORBITAL HYDRO/.test(dock().textContent) && /BROWSE/.test(dock().textContent));
  await click(w, dock().querySelector('[data-room="' + rid('ash') + '"]'), 100);
  check('picking a conversation in the dock opens it there', /ASHFALL 2-8812/.test(dock().querySelector('.sui-screen-nav-items').textContent) && /Two of their starfighters just left\./.test(dock().textContent));

  w.Shell.messagesDock({ objectId: '2-8812' }); await settle(w, 100);
  check('a row’s message icon opens that object in the dock', /ASHFALL 2-8812/.test(dock().querySelector('.sui-screen-nav-items').textContent) && !!dock().querySelector('[data-subject="2-8812"]') && last(w, 'matrix_object_room').args.objectId === '2-8812');
  await say(w, dock().querySelector('input[aria-label="Message"]'), 'On my way.');
  check('the dock sends like the window', last(w, 'matrix_send').args.roomId === rid('ash') && last(w, 'matrix_send').args.body === 'On my way.' && /On my way\./.test(dock().textContent));
  await click(w, dock().querySelector('[aria-label="Open in the full window"]'), 100);
  check('expanding the dock opens the same conversation in the window', w.location.hash === room('ash') && !dock() && /Two of their starfighters just left\./.test(text(w)));

  await go(w, '#comms/people');
  w.Shell.messagesDock({ playerId: '1-61' }); await settle(w, 100);
  check('a player opens as a direct conversation in the dock', /TERN/.test(dock().querySelector('.sui-screen-nav-items').textContent) && /Can you cover Dockside\?/.test(dock().textContent));
  w.Shell.messagesDock({ roomId: rid('guild'), guildId: '0-1' }); await settle(w, 100);
  await click(w, act(dock(), '3 REPLIES'), 100);
  check('a thread opens inside the dock', /THREAD/.test(dock().textContent) && /Slots sent\. Two of mine\./.test(dock().textContent) && !/Eyes on the shield\./.test(dock().textContent));
  await click(w, act(dock(), 'BACK'), 100);
  check('and steps back to the room', /Eyes on the shield\./.test(dock().textContent));
  w.Shell.undock(); await settle(w);

  /* a message arrives while you are elsewhere */
  w.__EMIT__('matrix::timeline', { guild_id: '0-1', room_id: rid('tern'), messages: [{ event_id: '$pv', sender: '@1-61:' + HS, sender_name: 'Tern', sender_tag: 'OH', body: 'North Ring is full.', kind: 'text', self: false, admin: false, ts: Date.now() }] });
  await settle(w);
  const pv = d.querySelector('[data-preview]');
  check('a direct message arriving elsewhere shows a preview', pv && /TERN/.test(pv.textContent) && /North Ring is full\./.test(pv.textContent) && /LATER/.test(pv.textContent));
  await say(w, pv.querySelector('input[aria-label="Message"]'), 'On it.');
  check('the preview answers in that conversation and closes', last(w, 'matrix_send').args.roomId === rid('tern') && last(w, 'matrix_send').args.body === 'On it.' && !d.querySelector('[data-preview]'));
  w.__EMIT__('matrix::timeline', { guild_id: '0-1', room_id: rid('trade'), messages: [{ event_id: '$pv2', sender: '@1-61:' + HS, sender_name: 'Tern', body: 'Ore for sale.', kind: 'text', self: false, mentions_me: true, admin: false, ts: Date.now() }] });
  await settle(w);
  check('a muted room never interrupts', !d.querySelector('[data-preview]'));
  w.__EMIT__('matrix::rooms', { guild_id: '0-1', rooms: Object.values(w.__MSG__.R).map(r => (r.room_id === rid('cluster') ? { ...r, unread: 9 } : r)) });
  await settle(w, 500);
  check('the icon follows the live unread count', d.getElementById('sx-messages').textContent.trim() === '12', d.getElementById('sx-messages').textContent);
}

/* ── People, search, new message, rooms ──────────────────────────────────── */
{
  const w = await open({ hash: '#comms/people' }), d = w.document;
  check('people lists players with their guild and presence', /TERN1-61OHNOW/.test(text(w)) && /SABLE1-1204TW/.test(text(w)) && /NOW/.test(text(w)) && /AWAY/.test(text(w)) && /1–4 OF 4/.test(text(w)), text(w).slice(0, 300));
  check('a lookalike keeps its own id', /TERN1-9914CW/.test(text(w)));
  type(w, d.querySelector('input[aria-label="Find a player"]'), 'sab'); await settle(w, 250);
  check('finding narrows the list from the directory', last(w, 'matrix_people').args.query === 'sab' && /1–1 OF 1/.test(text(w)));
  await click(w, d.querySelector('#workspace tbody tr'), 100);
  check('a player opens beside the list', /SABLE/.test(d.querySelector('.sx-sec').textContent) && !!act(d, 'MESSAGE'));
  await click(w, d.querySelector('#workspace input[type="checkbox"]'));
  d.querySelector('#workspace input[type="checkbox"]').dispatchEvent(new w.Event('change', { bubbles: true })); await settle(w);
  check('showing you are here is your own switch', last(w, 'matrix_status_sharing') && last(w, 'matrix_status_sharing').args.guildId === '0-1' && typeof last(w, 'matrix_status_sharing').args.enabled === 'boolean');
  await click(w, act(d, 'MESSAGE'), 100);
  check('message opens that player', w.location.hash === '#comms/dm/1-1204' && /Take 10-88/.test(text(w)));

  await go(w, '#comms/search');
  check('search waits for a word', /TYPE A WORD AND PRESS ENTER/.test(text(w)) && !calls(w, 'matrix_search').length);
  const sf = d.querySelector('input[aria-label="Search messages"]');
  sf.value = 'dockside'; key(w, sf, 'Enter'); await settle(w, 100);
  const sq = last(w, 'matrix_search').args;
  check('search asks the server as you', sq.query === 'dockside' && sq.expectedActor === ME && sq.guildId === '0-1' && sq.roomId == null);
  check('hits show who, where and the words', /TERN ?ORBITAL HYDRO/.test(text(w)) && /North Ring is full/.test(text(w)) && /2 FOUND/.test(text(w)) && /WHERE/.test(text(w)), text(w));
  check('a hit links to its message', d.querySelector('#workspace a[href*="/event/"]').getAttribute('href') === room('guild', '/event/' + enc('$g1')));
  await click(w, act(d, 'MORE'), 100);
  check('more reads the next page', last(w, 'matrix_search').args.nextBatch === 'page2' && /4 FOUND/.test(text(w)));
  const w3 = await open({ hash: '#comms/search/zzz', fix: { matrix_search: a => ({ actor: a.expectedActor, query: a.query, hits: [], next_batch: null }) } });
  check('a search that finds nothing says so', /NOTHING FOUND/.test(text(w3)));
  const w4 = await open({ hash: '#comms/search/zzz', fix: { matrix_search: () => { throw new Error('search is not available on this server'); } } });
  check('a search the server refuses is shown', /SEARCH IS NOT AVAILABLE ON THIS SERVER/.test(text(w4)));

  await go(w, '#comms/inbox/new');
  check('new message lists people to add', /NEW MESSAGE/.test(text(w)) && /TERN 1-61/.test(text(w)) && /NOBODY YET/.test(text(w)));
  await click(w, act(d, 'ADD')); await click(w, act(d, 'ADD'));
  check('two people make a group', /TO · 2/.test(text(w)) && /GROUP/.test(text(w)) && !calls(w, 'matrix_group').length);
  type(w, d.querySelector('input[aria-label="Group name"]'), 'Water wing');
  type(w, d.querySelector('input[aria-label="First message"]'), 'South side, water only.');
  await click(w, act(d, 'SEND'), 150);
  const gp = last(w, 'matrix_group').args;
  check('the group is made by its first message', gp.playerIds.join() === '1-61,1-322' && gp.name === 'Water wing' && last(w, 'matrix_send').args.roomId === '!group:' + HS && last(w, 'matrix_send').args.body === 'South side, water only.', JSON.stringify(gp));

  await go(w, '#comms/inbox/rooms');
  check('rooms lists the directory with where you stand', /#RECRUITS/.test(text(w)) && /940/.test(text(w)) && /JOINED/.test(text(w)) && /OPEN/.test(text(w)) && /LOCAL/.test(text(w)), text(w));
  check('an invitation waits with who asked', /INVITED/.test(text(w)) && /#WAR ROOM/.test(text(w)) && /FROM TERN · 31 HERE/.test(text(w)));
  await click(w, act(d, 'JOIN'), 100);
  check('join answers the invitation', last(w, 'matrix_join').args.roomId === rid('war') && last(w, 'matrix_join').args.expectedActor === ME);
  await go(w, '#comms/inbox/rooms');
  const joins = calls(w, 'matrix_join').length;
  await click(w, [...d.querySelectorAll('#workspace tbody tr')].find(r => /RECRUITS/.test(r.textContent)), 100);
  check('opening a listed room does not join it', calls(w, 'matrix_join').length === joins && /NOT JOINED/.test(text(w)) && w.location.hash === room('recruits'));
  await say(w, line(w), 'Hello.');
  check('sending joins, then sends', calls(w, 'matrix_join').length === joins + 1 && last(w, 'matrix_join').args.roomId === rid('recruits') && last(w, 'matrix_send').args.roomId === rid('recruits'));
  const w5 = await open({ hash: '#comms/inbox/rooms', fix: { matrix_browse: () => { throw new Error('room directory unavailable'); } } });
  check('a directory that cannot be read says why', /ROOM DIRECTORY UNAVAILABLE/.test(text(w5)));
}

/* ── Running a room ──────────────────────────────────────────────────────── */
{
  const w = await open({ hash: room('wing', '/manage') }), d = w.document;
  check('your room lists who is in it and their role', /YOUR ROOM/.test(text(w)) && /YOU · OWNER/.test(text(w)) && /ILEX 1-322MODERATOR/.test(text(w)) && /TERN 1-61MEMBER/.test(text(w)), text(w));
  await click(w, [...d.querySelectorAll('#workspace tbody tr')].find(r => /TERN/.test(r.textContent)));
  await click(w, act(d, 'REMOVE'));
  check('removing someone asks first', /REMOVE FROM ROOM/.test(d.querySelector('.sx-float').textContent) && !calls(w, 'matrix_membership').length);
  await click(w, act(d.querySelector('.sx-float'), 'REMOVE'));
  const mk = last(w, 'matrix_membership').args;
  check('remove names the member, the room and you', mk.action === 'kick' && mk.userId === '@1-61:' + HS && mk.roomId === rid('wing') && mk.expectedActor === ME, JSON.stringify(mk));
  await click(w, act(d.querySelector('.sx-float'), 'DONE'), 100);
  await click(w, [...d.querySelectorAll('#workspace tbody tr')].find(r => /TERN/.test(r.textContent)));
  await click(w, act(d, 'PROMOTE'));
  await click(w, act(d.querySelector('.sx-float'), 'PROMOTE'));
  const rs = last(w, 'matrix_room_role_set').args;
  check('promote sets the level against the roles that were read', rs.userId === '@1-61:' + HS && rs.level === 50 && rs.expectedActor === ME && rs.expectedLevels.users[ME] === 100, JSON.stringify(rs));
  await click(w, act(d.querySelector('.sx-float'), 'DONE'), 100);
  type(w, d.querySelector('input[aria-label="Invite a player"]'), '1-702');
  await click(w, act(d, 'INVITE'), 100);
  check('invite asks a player in by id', last(w, 'matrix_membership').args.action === 'invite' && last(w, 'matrix_membership').args.userId === '@1-702:' + HS && /INVITED 1-702/.test(text(w)));
  const mute = [...d.querySelectorAll('#workspace .sui-checkbox-container')].find(c => /MUTED/.test(c.textContent)).querySelector('input');
  mute.checked = true; mute.dispatchEvent(new w.Event('change', { bubbles: true })); await settle(w, 100);
  check('muting is your own setting for the room', last(w, 'matrix_mute').args.roomId === rid('wing') && last(w, 'matrix_mute').args.muted === true);
  const w2 = await open({ hash: room('wing', '/manage'), fix: { matrix_members: () => { throw new Error('Comms is still signing in — try again in a moment'); } } });
  check('a room that cannot be read says why', /COMMS IS STILL SIGNING IN/.test(text(w2)) && /TRY AGAIN/.test(text(w2)));
}

/* ── Identity and connection ─────────────────────────────────────────────── */
{
  const w = await open({ hash: '#comms/identity' }), d = w.document;
  const t = text(w);
  check('identities list you by name, and your replicants with their state', /MARROW · YOU1-194 · ORBITAL HYDRO/.test(t) && /VANTA-017/.test(t) && /1-271 · REPLICANT/.test(t) && /VANTA-044/.test(t) && /SIGNED OUT/.test(t) && /2 OF 3 SIGNED IN/.test(t), t);
  check('the one speaking is marked', /SPEAKING/.test(d.querySelector('[data-identity="0-1"]').textContent) && !!act(d.querySelector('[data-identity="0-1#1-271"]'), 'SPEAK AS'));
  check('muted rooms are listed with a way out', /MUTED/.test(t) && /#TRADE/.test(t) && /UNMUTE/.test(t));
  await click(w, act(d.querySelector('[data-identity="0-1#1-271"]'), 'SPEAK AS'), 120);
  check('speaking as a replicant switches the chat account', last(w, 'matrix_status').args.asPlayer === '1-271' && last(w, 'matrix_rooms').args.guildId === '0-1#1-271' && /SPEAKING/.test(d.querySelector('[data-identity="0-1#1-271"]').textContent));
  await go(w, '#comms');
  check('and the inbox is that identity’s', /#CLUSTER/.test(text(w)) && !/#ORBITAL HYDRO/.test(text(w)));
  await say(w, line(w), 'Raider reporting.');
  check('sends go out as the replicant', last(w, 'matrix_send').args.guildId === '0-1#1-271' && last(w, 'matrix_send').args.expectedActor === '@1-271:' + HS);
  await go(w, '#comms/identity');
  await click(w, act(d.querySelector('[data-identity="0-1#1-272"]'), 'OPEN'), 100);
  check('a signed-out replicant opens in its own window to sign in', last(w, 'matrix_open_as').args.playerId === '1-272');
  await click(w, act(d.querySelector('[data-identity="0-1"]'), 'SPEAK AS'), 120);

  await go(w, '#comms/identity/connection');
  const c = text(w);
  check('connection reads the service', /CONNECTION/.test(c) && /CHATCONNECTED/.test(c) && /HOMEMATRIX\.OH\.TEST/.test(c) && /SYNCIN SYNC/.test(c) && new RegExp('ID' + ME).test(c), c);
  check('and every identity’s state', /VANTA-017CONNECTED/.test(c) && /VANTA-044SIGNED OUT/.test(c));
  w.__EMIT__('matrix::status', { connecting: true, as_player: null, steps: [{ key: 'key', label: 'Game key to guild', state: 'done' }, { key: 'oidc', label: 'Guild to sign-in', state: 'failed', detail: 'refused' }, { key: 'sync', label: 'Sync', state: 'todo' }] });
  await settle(w);
  check('the sign-in steps are shown as they happen', /1GAME KEY TO GUILDDONE/.test(text(w)) && /2GUILD TO SIGN-INREFUSED/.test(text(w)) && /3SYNCWAITING/.test(text(w)), text(w));
  await click(w, act(d, 'SIGN OUT'));
  check('signing out asks first', /SIGN OUT OF MESSAGES/.test(d.querySelector('.sx-float').textContent) && !calls(w, 'matrix_disconnect').length);
  await click(w, act(d.querySelector('.sx-float'), 'SIGN OUT'), 100);
  check('then signs this account out', last(w, 'matrix_disconnect').args.guildId === '0-1');
}

/* ── States: signed out, empty, failed ───────────────────────────────────── */
{
  const out = a => ({ networks: [{ guild_id: '0-1', as_player: null, guild_name: 'Orbital Hydro', tag: 'OH', homeserver: 'https://' + HS, active: true, logged_in: false, user_id: null, state: 'signed_out', since_ms: Date.now(), reason: 'The sign-in service refused the token', step: null, next_try_ms: null }], selected: '0-1', as_player: null, profile: null, resources: null, error: null });
  const w = await open({ hash: '#comms', fix: { matrix_status: out } }), d = w.document;
  check('signed out says so, with the reason and a way in', /SIGNED OUT OF MESSAGES/.test(text(w)) && /The sign-in service refused the token/.test(text(w)) && !!act(d, 'SIGN IN') && !calls(w, 'matrix_rooms').length, text(w));
  await click(w, act(d, 'SIGN IN'), 100);
  check('sign in connects this guild’s chat', last(w, 'matrix_connect').args.guildId === '0-1');
  w.Shell.messagesDock(); await settle(w, 100);
  check('the dock says signed out too', /SIGNED OUT OF MESSAGES/.test(d.getElementById('sx-dock').textContent));
  const w1 = await open({ hash: '#comms', fix: { matrix_status: out, matrix_connect: () => { throw new Error('Guild sign-in refused'); } } });
  await click(w1, act(w1.document, 'SIGN IN'), 100);
  check('a refused sign-in is shown', /GUILD SIGN-IN REFUSED/.test(text(w1)));

  const w2 = await open({ hash: '#comms', fix: { matrix_rooms: a => ({ guild_id: a.guildId, rooms: [], rally_room_id: null }) } });
  check('no conversations is said in a few words', /NO CONVERSATIONS YET/.test(text(w2)) && /BROWSE/.test(text(w2)));
  const w3 = await open({ hash: '#comms', fix: { matrix_rooms: () => { throw new Error('Comms session expired — signing in again'); } } });
  check('a failed read is shown in the backend’s words with a retry', /COMMS SESSION EXPIRED/.test(text(w3)) && /TRY AGAIN/.test(text(w3)));
  const w4 = await open({ hash: room('guild'), fix: { matrix_timeline: () => { throw new Error('the homeserver did not answer'); } } });
  check('a conversation that cannot be read keeps the inbox and says why', /THE HOMESERVER DID NOT ANSWER/.test(text(w4)) && /#CLUSTER/.test(text(w4)));
  const w5 = await open({ hash: room('trade') });
  check('an empty room says so', /NO MESSAGES YET/.test(text(w5)));
  const w6 = await open({ hash: '#comms', fix: { matrix_status: () => ({ networks: [], selected: null, as_player: null, profile: null, resources: null, error: null }) } });
  check('a guild without chat says so', /NO CHAT SERVICE FOR THIS GUILD/.test(text(w6)));
}
/* ── Seen on a real account: portraits, reads, membership lines, names ───── */
{
  const PFP = ['frontend/pfp.js'], heads = n => [...n.querySelectorAll('.pp img')].map(i => (/pfp_head_(\d+)/.exec(i.getAttribute('src')) || [])[1]).filter(Boolean).join();
  const reads = (w, cmd) => calls(w, cmd).length;
  let w = await open({ hash: '#comms', extra: PFP }), d = w.document;
  check('opening Messages reads ONE timeline: the conversation on screen', reads(w, 'matrix_timeline') === 1 && calls(w, 'matrix_timeline')[0].args.roomId === rid('tern') && reads(w, 'matrix_sim_thread') === 0 && reads(w, 'matrix_rooms') === 1 && reads(w, 'matrix_members') === 0,
    JSON.stringify(w.__CALLS__.filter(c => /^matrix_/.test(c.command)).map(c => c.command)));
  check('the line says who you speak as by name, the id after it', d.querySelector('[data-speaking="1-194"]').textContent === 'SPEAKING ASMARROW1-194', d.querySelector('[data-speaking]').textContent);
  check('the line carries your own portrait', heads(line(w).closest('.bx')) === '4', line(w).closest('.bx').innerHTML.slice(0, 300));

  await go(w, room('guild')); await settle(w, 120);
  check('another conversation is read when it is opened, once', reads(w, 'matrix_timeline') === 2 && calls(w, 'matrix_timeline')[1].args.roomId === rid('guild'));
  check('its people and its pins are read once, however often the column redraws', reads(w, 'matrix_members') === 1 && reads(w, 'matrix_pinned') === 1, reads(w, 'matrix_members') + ' ' + reads(w, 'matrix_pinned'));
  check('a message carries its sender’s portrait', heads(d.querySelector('[data-event="$g2"]')) === '3' && heads(d.querySelector('[data-event="$g1"]')) === '1' && heads(d.querySelector('[data-event="$g3"]')) === '4');
  const here = [...d.querySelectorAll('#workspace .sx-sec')].find(x => /^HERE/.test(x.textContent));
  check('the people here are drawn with their portraits', heads(here) === '4,1,3' && /MARROW/.test(here.textContent), heads(here) + ' ' + here.textContent);

  await go(w, room('wing')); await settle(w, 120);
  const lines = [...d.querySelectorAll('#workspace [data-kind="event"]')].map(x => x.textContent);
  check('people who joined one after another are one line, each named', lines[0] === '3 JOINED · ILEX, SABLE, WREN' && d.querySelector('[data-event="$wj1"]').dataset.count === '3' && !d.querySelector('[data-event="$wj2"]'), lines.join(' | '));
  check('one person coming or going is named', /^SABLE LEFT · \d\d:\d\d$/.test(lines[1]) && /^TERN JOINED · \d\d:\d\d$/.test(lines[2]), lines.join(' | '));
  check('no membership line is left without a name', !lines.some(x => /^(JOINED|LEFT)\b/.test(x)), lines.join(' | '));
  w.__EMIT__('matrix::timeline', { guild_id: '0-1', room_id: rid('wing'), messages: [{ event_id: '$wj5', sender: '@1-322:' + HS, sender_name: 'Ilex', player_id: '1-322', body: 'joined', kind: 'event', self: false, ts: Date.now() }] });
  await settle(w, 60);
  check('one who joins live extends the line', [...d.querySelectorAll('#workspace [data-kind="event"]')].pop().textContent === '2 JOINED · TERN, ILEX');

  await go(w, '#comms/people'); await settle(w, 250);
  const rows = [...d.querySelectorAll('#workspace tbody tr')];
  check('people are listed with their portraits; one without a portrait keeps the glyph', heads(rows[0]) === '1' && heads(rows[1]) === '3' && !rows[2].querySelector('.pp img') && !!rows[2].querySelector('.pp .icon-member'), rows.map(r => heads(r)).join('|'));

  /* a portrait known from elsewhere stands in when the message carries none; a stranger's attributes are only ever drawn by the kit */
  const T = w.__MSG__.T, bare = (id, who, pid, more) => Object.assign({ event_id: id, sender: '@' + pid + ':' + HS, sender_name: who, player_id: pid, body: 'hello', kind: 'text', self: false, admin: false, ts: Date.now() - 60000 }, more);
  w = await open({ hash: room('tern'), extra: PFP, fix: { matrix_timeline: a => ({ room: null, seen: null, messages: [bare('$n1', 'Tern', '1-61'), bare('$n2', 'Mallory', '1-9', { pfp_attrs: '{"head":"../../evil","body":"<img src=x onerror=alert(1)>"}', ts: Date.now() - 30000 })] }) } });
  d = w.document;
  check('a sender whose message carries no portrait is drawn from what the conversation list knows', heads(d.querySelector('[data-event="$n1"]')) === '1', d.querySelector('[data-event="$n1"]').innerHTML.slice(0, 200));
  const bad = d.querySelector('[data-event="$n2"] .pp');
  check('portrait attributes are never a path or markup', ![...bad.querySelectorAll('img')].some(i => /evil|onerror/.test(i.getAttribute('src'))) && !/evil|onerror/.test(bad.innerHTML), bad.innerHTML);

  /* two conversations that read the same */
  const R = w.__MSG__.R, day = 86400000;
  const twin = Object.assign({}, R.sable, { room_id: rid('sable2'), encrypted: true, created_ts: R.sable.created_ts - 18 * day });
  const other = Object.assign({}, R.sable, { room_id: rid('sable3'), name: 'Tern', player_id: '1-9914' });
  w = await open({ hash: '#comms', fix: { matrix_rooms: a => ({ guild_id: a.guildId, rooms: Object.values(R).concat([twin, other]).map(r => JSON.parse(JSON.stringify(r))), rally_room_id: null }) } });
  d = w.document;
  const hint = n => d.querySelector('[data-room="' + rid(n) + '"]').dataset.apart || '';
  check('two conversations with one player are told apart by when they were made', /^[A-Z]{3} \d{1,2}$/.test(hint('sable')) && /^[A-Z]{3} \d{1,2}$/.test(hint('sable2')) && hint('sable') !== hint('sable2') && d.querySelector('[data-room="' + rid('sable2') + '"]').textContent === 'SABLE' + hint('sable2'), hint('sable') + ' / ' + hint('sable2'));
  check('two players with one name are told apart by id', hint('tern') === '1-61' && hint('sable3') === '1-9914');
  check('a conversation with a name of its own carries no hint', !d.querySelector('[data-room="' + rid('cluster') + '"]').dataset.apart);
}
done();
