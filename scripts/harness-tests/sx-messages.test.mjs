// Messages: the icon's count, the inbox, the conversation, the dock, people, search, identity.
import { readFileSync } from 'node:fs';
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
  check('unread rooms carry their count', d.querySelector('[data-room="' + rid('cluster') + '"]').textContent.match(/^#CLUSTER\d+ (S|MIN)6$/) !== null);
  check('reading a conversation clears its mark in the inbox', /^TERN\d+ (S|MIN)$/.test(d.querySelector('[data-room="' + rid('tern') + '"]').textContent));
  check('a muted room reads muted', d.querySelector('[data-room="' + rid('trade') + '"]').textContent.includes('MUTED'));
  check('it opens on the conversation that named you', d.querySelector('[data-room="' + rid('tern') + '"]').getAttribute('aria-current') === 'true' && /Can you cover Dockside\?/.test(t));
  check('opening a conversation marks it read', last(w, 'matrix_mark_read') && last(w, 'matrix_mark_read').args.eventId === '$d2' && last(w, 'matrix_mark_read').args.expectedActor === ME);

  await go(w, room('guild'));
  const g = text(w);
  check('the room is named with its people', /#ORBITAL HYDRO5,078PINGMUTE/.test(g), g.slice(0, 200));
  check('messages are drawn with who said them', /TERNOH/.test(g) && /North Ring is full/.test(g) && /Two starfighters on station/.test(g));
  check('a run from one sender is collapsed under one name', d.querySelector('[data-event="$g1b"]').textContent === 'Water fleets only.');
  check('your own message says YOU, once, and not your name as well', /^YOU\d\d:\d\d/.test(d.querySelector('[data-event="$g3"]').textContent) && !/MARROW/.test(d.querySelector('[data-event="$g3"]').textContent), d.querySelector('[data-event="$g3"]').textContent);
  /* (Two day dividers whatever the hour: just after midnight the older day reads as a date and the newer as YESTERDAY.) */
  check('days and the unread line divide the room', new Set(g.match(/TODAY|YESTERDAY|(?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC) \d{1,2}(?!\d)/g) || []).size >= 2 && /NEW · 2/.test(g), g.slice(0, 400));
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
  check('the more menu holds the readings and the other verbs', /SHIELD62/.test(more) && /COPY ID/.test(more) && /WATCH LIVEMESSAGESOPEN ASHFALL(PING|$)/.test(more) && !/DOSSIER/.test(more) && !/ITS ROOM/.test(more) && /PING ABOUT IT/.test(more), more);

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
  check('a command answers only to you, and sends nothing', /ONLY YOU SEE THIS/.test(text(w)) && /Tern · \[OH\] PID #1-61 · Alpha 1\.2K\u03b1/.test(text(w)) && calls(w, 'matrix_send').length === sends);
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

  /* D-13 · W-20: the power offer in a message */
  await go(w, room('sable')); await settle(w, 80);
  const deals = [...d.querySelectorAll('[data-card="deal"]')], deal = deals[0];
  check('a provider in a message is an offer card, open or not as the market says', /POWER OFFERSABLEOPEN/.test(deal.textContent) && deals.length === 3 && /GUILD ONLY/.test(deals[2].textContent) && !act(deals[2], 'RENT'), deal.textContent);
  check('capacity is asked in watts, never raw milliwatts', deal.querySelector('input[aria-label="Capacity in watts"]').value === '100' && !deal.querySelector('input[aria-label="Capacity in milliwatts"]') && /POWER100W–500W/.test(deal.textContent), deal.textContent);
  check('the cost is written as Alpha, the mark in its own case', deal.querySelector('.sx-alpha .sx-a').textContent === '\u03b1' && /YOU SEND10/.test(deal.textContent) && !/UALPHA/.test(deal.textContent), deal.textContent);
  check('it says where the power lands, and offers the substations you own', /LANDS ON/.test(deal.textContent) && [...deal.querySelectorAll('[data-landing] .sx-chip')].map(c => c.textContent).join('|') === '4-1 · JOINED|4-15', deal.textContent);
  check('a substation that is closing is not offered', !/4-16/.test(deal.textContent) && !/4-9/.test(deal.textContent));
  type(w, deal.querySelector('input[aria-label="Blocks"]'), '200');
  await click(w, act(deal, 'RENT'));
  let tk = d.querySelector('.sx-float');
  check('renting shows a ticket first: power in watts, where it lands, the whole cost', /RENT POWER/.test(tk.textContent) && /POWER100W/.test(tk.textContent) && /LANDS ON4-1/.test(tk.textContent) && /TOTAL20/.test(tk.textContent) && !calls(w, 'mcp_energy_rent').length && !calls(w, 'matrix_agreement_open').length, tk.textContent);
  await click(w, act(tk, 'RENT'), 120);
  const ag = last(w, 'mcp_energy_rent').args;
  check('signing rents through the Market\u2019s own act, in milliwatts, after the terms are read again', ag.providerId === '10-88' && ag.capacity === 100000 && ag.duration === 200 && !('substationId' in ag) && calls(w, 'terminal_market').length > 0 && !calls(w, 'matrix_agreement_open').length, JSON.stringify(ag));
  await click(w, act(d.querySelector('.sx-float'), 'DONE'), 60);
  await click(w, [...deal.querySelectorAll('[data-landing] .sx-chip')][1]);
  await click(w, act(deal, 'RENT'));
  tk = d.querySelector('.sx-float');
  check('another landing substation is on the ticket', /LANDS ON4-15/.test(tk.textContent), tk.textContent);
  await click(w, act(tk, 'RENT'), 120);
  const lg = last(w, 'mcp_energy_rent').args;
  check('and the rent lands there', lg.providerId === '10-88' && lg.substationId === '4-15' && lg.capacity === 100000 && lg.duration === 200 && calls(w, 'mcp_energy_rent').length === 2, JSON.stringify(lg));
  await click(w, act(d.querySelector('.sx-float'), 'DONE'), 60);
  /* a rent whose product passes 2^53: 7 × 9,000,000,000,000 mW × 1,000,000 blocks */
  const big = deals[1];
  type(w, big.querySelector('input[aria-label="Capacity in watts"]'), '9000000000');
  type(w, big.querySelector('input[aria-label="Blocks"]'), '1000000');
  check('a cost past 2^53 keeps every digit', /YOU SEND63,000,000,000,000 EEP/.test(big.textContent), big.textContent);
  type(w, big.querySelector('input[aria-label="Blocks"]'), '50');
  check('outside the offer\u2019s terms there is no cost and nothing to press', /YOU SEND—/.test(big.textContent) && act(big, 'RENT').getAttribute('aria-disabled') === 'true');
  const wR = await open({ hash: room('sable'), fix: { terminal_market: { providers: [Object.assign({}, w.__MSG__.REFS['10-88'], { policy: 'closedMarket' })] } } });
  await settle(wR, 80);
  await click(wR, act(wR.document.querySelector('[data-card="deal"]'), 'RENT'));
  await click(wR, act(wR.document.querySelector('.sx-float'), 'RENT'), 120);
  check('an offer that closed since the message is refused before anything is signed', /PUBLISHED TERMS CHANGED/.test(wR.document.querySelector('.sx-float').textContent) && !calls(wR, 'mcp_energy_rent').length && !calls(wR, 'matrix_agreement_open').length, wR.document.querySelector('.sx-float').textContent);
  /* R10E: a rental never lands on the station that sells it (AgreementOpen makes its allocation FROM that station;
     SubstationAllocationConnect refuses it there, source_destination_match, after the rent is paid). */
  {
    const sellsOn = st => ({ terminal_market: { providers: [Object.assign({}, w.__MSG__.REFS['10-88'], { provider: Object.assign({}, w.__MSG__.REFS['10-88'].provider, { substation_id: st }) })] } });
    const wS = await open({ hash: room('sable'), fix: sellsOn('4-1') });
    await settle(wS, 120);
    let dl = wS.document.querySelector('[data-card="deal"]');
    check('R10E messages: on the selling station, the landing is another station, never the seller\'s', !dl.querySelector('[data-landing]') && /LANDS ON4-15/.test(dl.textContent) && !/4-1 · JOINED/.test(dl.textContent), dl.textContent);
    await click(wS, act(dl, 'RENT'));
    const tS = wS.document.querySelector('.sx-float');
    check('R10E messages: the ticket says it lands elsewhere, not on the seller\'s', /LANDS ON4-15 · NOT THE SELLER'S/.test(tS.textContent) && !calls(wS, 'mcp_energy_rent').length, tS.textContent);
    await click(wS, act(tS, 'RENT'), 120);
    const sg = last(wS, 'mcp_energy_rent');
    check('R10E messages: redirected before paying, the rent signs onto the other station', sg && sg.args.substationId === '4-15', JSON.stringify(sg && sg.args));
    const wN = await open({ hash: room('sable'), fix: Object.assign(sellsOn('4-1'), { terminal_substations: { ok: true, owner: '1-194', guild_id: '0-1', substations: [] } }) });
    await settle(wN, 120);
    dl = wN.document.querySelector('[data-card="deal"]');
    check('R10E messages: nowhere but the seller\'s station: RENT shut, CONNECT TO ANOTHER STATION offered', /LANDS ONNOWHERE BUT 4-1/.test(dl.textContent) && !!act(dl, 'CONNECT TO ANOTHER STATION') && act(dl, 'RENT').getAttribute('aria-disabled') === 'true', dl.textContent);
    await click(wN, act(dl, 'RENT'));
    check('R10E messages: and nothing is signed', !wN.document.querySelector('.sx-float') && !calls(wN, 'mcp_energy_rent').length);
  }
  /* with the Energy area loaded, its sum and its list of landing stations are the ones used */
  const wE = await open({ hash: '#comms/people' });
  wE.EnergyMath = { cost: (c, b, r) => (BigInt(c) * BigInt(b) * BigInt(r)).toString(), landing: async () => [{ id: '4-1', joined: true }, { id: '4-9', joined: false, role: 'FED' }] };
  await go(wE, room('sable')); await settle(wE, 100);
  const de = wE.document.querySelector('[data-card="deal"]');
  check('the Energy area\u2019s own rule decides where power can land, and its sum the cost', [...de.querySelectorAll('[data-landing] .sx-chip')].map(c => c.textContent).join('|') === '4-1 · JOINED|4-9' && /YOU SEND10/.test(de.textContent), de.textContent);
  const wN = await open({ hash: room('sable'), fix: { terminal_energy: { player_id: '1-194', substation: null, wallet_g: 5, block_secs: 5.3 }, terminal_substations: { owner: '1-194', substations: [] } } });
  await settle(wN, 80);
  const dn = wN.document.querySelector('[data-card="deal"]');
  check('with nowhere to land, it says so and RENT cannot be pressed', /LANDS ONNOT CONNECTED/.test(dn.textContent) && act(dn, 'RENT').getAttribute('aria-disabled') === 'true', dn.textContent);
}

/* ── Routes: a message, an object, a player ──────────────────────────────── */
{
  const w = await open({ hash: room('guild', '/event/' + enc('$g1')) }), d = w.document;
  const cx = last(w, 'matrix_message_context').args;
  check('a room that named you says so', /^TERN\d+ (S|MIN)@1$/.test(d.querySelector('[data-room="' + rid('tern') + '"]').textContent));
  check('a link to a message opens the room at it', cx.eventId === '$g1' && cx.roomId === rid('guild') && cx.expectedActor === ME && /AROUND/.test(text(w)) && !!d.querySelector('[data-event="$g1"]').style.background);
  await click(w, act(d, 'LATEST'), 100);
  check('latest returns to the live room', /Eyes on the shield\./.test(text(w)));

  await go(w, '#comms/object/2-8812');
  check('an object’s conversation names its subject first', /ASHFALL 2-8812/.test(d.querySelector('[data-subject="2-8812"]').textContent) && /RAIDED/.test(d.querySelector('[data-subject="2-8812"]').textContent) && /SHIELD 62/.test(text(w)) && /Two of their starfighters just left\./.test(text(w)));

  // Planets by name: a planet's conversation and its card lead with the planet's NAME; the id stays on the title. An unnamed planet says PLANET and its id.
  await go(w, '#comms/object/2-223');
  {
    const subj = d.querySelector('[data-subject="2-223"]'), head = subj && [...subj.querySelectorAll('[title]')].find(n => n.title === 'Oymop Major · 2-223');
    check('PLANETS: a planet’s conversation names the planet by its name, the id on the title', !!subj && /^OYMOP MAJOR/.test(subj.textContent) && !!head && head.textContent === 'OYMOP MAJOR' && !/PLANET 2-223/.test(text(w)), subj ? subj.textContent : text(w));
  }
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
  check('picking a conversation in the dock opens it there', /^ASHFALL 2-…INBOX$/.test(dock().querySelector('.sui-screen-nav-items').textContent) && dock().querySelector('.sui-screen-nav-items a').title === 'ASHFALL 2-8812' && /Two of their starfighters just left\./.test(dock().textContent));

  w.Shell.messagesDock({ objectId: '2-8812' }); await settle(w, 100);
  check('a row’s message icon opens that object in the dock', /ASHFALL 2-/.test(dock().querySelector('.sui-screen-nav-items').textContent) && !!dock().querySelector('[data-subject="2-8812"]') && last(w, 'matrix_object_room').args.objectId === '2-8812');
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
  check('people lists players with their guild and presence', /TERN1-61OHNOW/.test(text(w)) && /SABLE1-1204TW/.test(text(w)) && /NOW/.test(text(w)) && /AWAY/.test(text(w)) && /1–4 OF 4 LISTED OF 15,300/.test(text(w)), text(w).slice(0, 400));
  check('a lookalike keeps its own id', /TERN1-9914CW/.test(text(w)));
  type(w, d.querySelector('input[aria-label="Find a player"]'), 'sab'); await settle(w, 250);
  check('finding narrows the list from the directory', last(w, 'matrix_people').args.query === 'sab' && /1–1 OF 1/.test(text(w)));
  {
    /* People rows (owner decision): the whole row opens that person's dossier; the row ends with its doors. */
    const opened = [], was = w.Shell.dossier; w.Shell.dossier = id => opened.push(id);
    await click(w, d.querySelector('#workspace tbody tr'), 100);
    w.Shell.dossier = was;
    check('people rows: pressing a person opens their dossier', opened.join() === '1-1204', opened.join());
    const doorOf = d.querySelector('#workspace tbody tr td.sx-door a.door:not(.sx-planet-door)');
    check('people rows: the row ends with the message door', !!doorOf && /^Message sable$/i.test(doorOf.getAttribute('aria-label')), doorOf && doorOf.getAttribute('aria-label'));
    check('people rows: no "pick a player" box stands beside the list', !/PICK A PLAYER/.test(text(w)));
    await click(w, doorOf, 120);
    check('people rows: the message door opens that conversation', w.location.hash === '#comms/dm/1-1204', w.location.hash);
    await go(w, '#comms/people/1-1204'); await settle(w, 250);
  }
  check('a player named in the address opens beside the list, with MESSAGE and CHALLENGE', /SABLE/.test(d.querySelector('#workspace .sx-grid > :last-child .sx-sec').textContent) && !!act(d, 'MESSAGE') && !!act(d, 'CHALLENGE'));
  await click(w, d.querySelector('#workspace input[type="checkbox"]'));
  d.querySelector('#workspace input[type="checkbox"]').dispatchEvent(new w.Event('change', { bubbles: true })); await settle(w);
  check('showing you are here is your own switch', last(w, 'matrix_status_sharing') && last(w, 'matrix_status_sharing').args.guildId === '0-1' && typeof last(w, 'matrix_status_sharing').args.enabled === 'boolean');
  await click(w, act(d, 'MESSAGE'), 100);
  check('message opens that player', w.location.hash === '#comms/dm/1-1204' && /Take 10-88/.test(text(w)));

  await go(w, '#comms/search');
  /* T9 (review 2): no tutorial sentence under the field. */
  check('search waits for a word, and says nothing about how to type one (T9)', !/TYPE A WORD|PRESS ENTER/.test(text(w)) && w.document.querySelector('#workspace input[aria-label="Search messages"]').placeholder === 'SEARCH' && !calls(w, 'matrix_search').length);
  const sf = d.querySelector('input[aria-label="Search messages"]');
  sf.value = 'dockside'; key(w, sf, 'Enter'); await settle(w, 100);
  const sq = last(w, 'matrix_search').args;
  check('search asks the server as you', sq.query === 'dockside' && sq.expectedActor === ME && sq.guildId === '0-1' && sq.roomId == null);
  check('hits show who, where and the words', /TERN ?#ORBITAL HYDRO/.test(text(w)) && /North Ring is full/.test(text(w)) && /2 FOUND/.test(text(w)) && /WHERE/.test(text(w)), text(w));
  check('a hit links to its message', d.querySelector('#workspace a[href*="/event/"]').getAttribute('href') === room('guild', '/event/' + enc('$g1')));
  await click(w, act(d, 'MORE'), 100);
  check('more reads the next page', last(w, 'matrix_search').args.nextBatch === 'page2' && /4 FOUND/.test(text(w)));
  const w3 = await open({ hash: '#comms/search/zzz', fix: { matrix_search: a => ({ actor: a.expectedActor, query: a.query, hits: [], next_batch: null }) } });
  check('a search that finds nothing says so', /NOTHING FOUND/.test(text(w3)));
  const w4 = await open({ hash: '#comms/search/zzz', fix: { matrix_search: () => { throw new Error('search is not available on this server'); } } });
  check('a search the server refuses is shown', /SEARCH IS NOT AVAILABLE ON THIS SERVER/.test(text(w4)));

  await go(w, '#comms/inbox/new');
  check('new message lists people to add', /NEW MESSAGE/.test(text(w)) && /TERN1-61/.test(text(w)) && /NOBODY YET/.test(text(w)));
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
  check('your room lists who is in it and their role', /YOUR ROOM/.test(text(w)) && /YOU · OWNER/.test(text(w)) && /ILEX1-322MODERATOR/.test(text(w)) && /TERN1-61MEMBER/.test(text(w)), text(w));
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
  const w5 = await open({ hash: room('trade'), fix: { matrix_timeline: () => ({ room: null, messages: [], seen: null }) } });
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
  const act1 = w.__FIX__.matrix_rooms({ guildId: '0-1' }).activity;
  w = await open({ hash: '#comms', fix: { matrix_rooms: a => ({ guild_id: a.guildId, rooms: Object.values(R).concat([twin, other]).map(r => JSON.parse(JSON.stringify(r))), rally_room_id: null, activity: act1 }) } });
  d = w.document;
  const hint = n => d.querySelector('[data-room="' + rid(n) + '"]').dataset.apart || '';
  /* The second conversation with Sable was never spoken in: it is folded under QUIET until that is pressed. */
  check('a second, empty conversation with one player is folded under QUIET', !d.querySelector('[data-room="' + rid('sable2') + '"]') && /QUIET · 2/.test(d.querySelector('#workspace .ms-fold').textContent));
  await click(w, d.querySelector('#workspace .ms-fold'));
  check('two conversations with one player are told apart by when they were made', /^MADE [A-Z]{3} \d{1,2}$/.test(hint('sable')) && /^MADE [A-Z]{3} \d{1,2}$/.test(hint('sable2')) && hint('sable') !== hint('sable2') && d.querySelector('[data-room="' + rid('sable2') + '"] .ms-name').textContent === 'SABLE' && d.querySelector('[data-room="' + rid('sable2') + '"] .sx-conv-apart').textContent === hint('sable2') + ' · NO MESSAGES', hint('sable') + ' / ' + hint('sable2'));
  check('two players with one name are told apart by id', hint('tern') === '1-61' && hint('sable3') === '1-9914');
  check('a conversation with a name of its own carries no hint', !d.querySelector('[data-room="' + rid('cluster') + '"]').dataset.apart);
}

/* ── The review list: M-11 M-12 M-22 W-09 W-15 X-04 X-06 X-07 X-08 X-15 X-16 X-17 X-21 ── */
{
  const quiet = a => { const R = JSON.parse(JSON.stringify(Object.values(globalThis.__R))); for (const r of R) { r.unread = 0; r.mention = false; } return R; };
  /* X-07 · W-09: where Messages opens, and machine lines */
  let w = await open({ hash: '#comms' }), d = w.document;
  globalThis.__R = w.__MSG__.R;
  const act0 = w.__FIX__.matrix_rooms({ guildId: '0-1' }).activity;
  w = await open({ hash: '#comms', fix: { matrix_rooms: a => ({ guild_id: a.guildId, rooms: quiet(), rally_room_id: rid('guild'), activity: act0 }) } }); d = w.document;
  check('with nothing unread, Messages opens where a person spoke last, not on the first pinned room', d.querySelector('[data-room="' + rid('guild') + '"]').getAttribute('aria-current') === 'true' && /Eyes on the shield/.test(text(w)), text(w).slice(0, 200));
  /* The proofs are stamped just after today began, so the run is one day's whatever the hour this runs at. */
  const dawn = new Date(); dawn.setHours(0, 0, 0, 0);
  const sameDay = t => a => { const r = t(a); if (a.roomId === rid('proofs')) r.messages.forEach((m, n) => { if (m.work) m.ts = dawn.getTime() + n * 1000; }); return r; };
  w = await open({ hash: '#comms', fix: { matrix_rooms: a => ({ guild_id: a.guildId, rooms: quiet(), rally_room_id: rid('guild') }) } }); d = w.document;
  w.__FIX__.matrix_timeline = sameDay(w.__FIX__.matrix_timeline);
  check('when the app has not said who spoke last, it opens the guild\u2019s own room', d.querySelector('[data-room="' + rid('guild') + '"]').getAttribute('aria-current') === 'true');
  await go(w, room('proofs')); await settle(w, 80);
  const fold = d.querySelector('#workspace [data-fold]');
  check('a run of machine lines is one quiet line with its count', fold && fold.dataset.fold === '4' && /^4 PROOFS · ILEX, TERN · MINE, REFINE · 00:00–00:00$/.test(fold.textContent) && d.querySelectorAll('#workspace [data-kind="event"]').length === 1 && !/PROOF FOUND BY/.test(text(w)), fold && fold.textContent);
  check('and what a person said is not buried', /Anyone running the late shift\?/.test(text(w)));
  await click(w, fold);
  check('pressing the line shows each proof', /PROOF FOUND BY ILEX · MINE 5-12/.test(text(w)) && /PROOF SENT BY 1-61 · REFINE 5-13/.test(text(w)) && d.querySelector('#workspace [data-fold]').getAttribute('aria-expanded') === 'true' && d.querySelectorAll('#workspace [data-kind="event"]').length === 5, text(w));
  await click(w, d.querySelector('#workspace [data-fold]'));
  check('and pressing again folds them', d.querySelectorAll('#workspace [data-kind="event"]').length === 1);
  check('a year that is not this one is written', /[A-Z]{3} \d{1,2} \d{4}|[A-Z]{3} \d{1,2}/.test(text(w)));

  /* X-16: the list stays while a conversation loads; the first read keeps the screen's shape */
  let free;
  w.__FIX__.matrix_timeline = () => new Promise(r => { free = () => r({ room: null, messages: [], seen: null }); });
  const statusBefore = calls(w, 'matrix_status').length;
  await go(w, room('cluster'));
  check('switching rooms keeps the list on screen', d.querySelectorAll('#workspace [data-room]').length >= 8 && d.querySelector('[data-room="' + rid('cluster') + '"]').getAttribute('aria-current') === 'true' && !/READING MESSAGES/.test(text(w)), text(w).slice(0, 120));
  check('the conversation waits as rows, not a bare line', !!d.querySelector('#workspace [data-skeleton]') && d.querySelector('#workspace [data-skeleton]').getAttribute('aria-busy') === 'true');
  check('a room switch does not read the account again', calls(w, 'matrix_status').length === statusBefore);
  free(); await settle(w, 60);
  check('and the rows give way to the conversation', !d.querySelector('#workspace [role="log"] [data-skeleton]') && /NO MESSAGES YET/.test(text(w)));
  let go1;
  const cold = await open({ hash: '#comms', fix: { matrix_status: a => new Promise(r => { go1 = () => r(w.__FIX__.matrix_status(a)); }) } });
  check('a cold read shows the list and the conversation as rows', cold.document.querySelectorAll('#workspace [data-skeleton]').length === 2 && !/READING MESSAGES/.test(text(cold)));
  go1(); await settle(cold, 120);
  check('then the inbox', /#ORBITAL HYDRO/.test(text(cold)) && !cold.document.querySelector('#workspace [data-reading]'));
  check('the account it found is remembered for the next cold read', cold.localStorage.getItem('structs.console.speak-as') === '0-1');
  /* a cold read that knows its account asks for the account and its conversations at once */
  const real = cold.__FIX__.matrix_status; let go2;
  await go(cold, '#comms/identity'); await settle(cold, 80);
  cold.__FIX__.matrix_status = a => new Promise(r => { go2 = () => r(real(a)); });
  const n1 = calls(cold, 'matrix_rooms').length;
  await click(cold, act(cold.document.querySelector('[data-identity="0-1#1-271"]'), 'SPEAK AS'), 60);
  check('the account and its conversations are asked for together', calls(cold, 'matrix_rooms').length === n1 + 1 && last(cold, 'matrix_rooms').args.guildId === '0-1#1-271' && last(cold, 'matrix_status').args.asPlayer === '1-271' && !!go2);
  go2(); await settle(cold, 120);
  check('and the conversations are not asked for twice', calls(cold, 'matrix_rooms').length === n1 + 1);
  cold.localStorage.removeItem('structs.console.speak-as');

  /* X-21: rows have names and Enter opens them */
  w = await open({ hash: '#comms' }); d = w.document;
  const rowC = d.querySelector('[data-room="' + rid('cluster') + '"]');
  check('every conversation row has an accessible name', [...d.querySelectorAll('#workspace [data-room]')].every(a => (a.getAttribute('aria-label') || '').length > 2) && /^#CLUSTER, 6 unread, last heard \d+ (S|MIN) ago$/.test(rowC.getAttribute('aria-label')) && /muted/.test(d.querySelector('[data-room="' + rid('trade') + '"]').getAttribute('aria-label')), rowC.getAttribute('aria-label'));
  key(w, rowC, 'Enter'); await settle(w, 100);
  check('Enter opens a conversation row', w.location.hash === room('cluster'));
  await go(w, '#comms/people'); await settle(w, 250);
  check('people rows are named for a screen reader, and reachable', [...d.querySelectorAll('#workspace tbody tr')].every(r => { const b = r.cells[0].querySelector('.sx-row-door'); return !r.hasAttribute('role') && !!b && b.getAttribute('role') === 'button' && (b.getAttribute('aria-label') || b.textContent || '').trim().length > 2; }), d.querySelector('#workspace tbody tr').cells[0].textContent);
  check('filters are pressed controls with a name', [...d.querySelectorAll('#workspace .sx-chip')].map(c => c.textContent + ':' + c.getAttribute('aria-pressed')).join(' ') === 'GUILD:false ALL:true HERE NOW:false REPLICANTS:false', [...d.querySelectorAll('#workspace .sx-chip')].map(c => c.textContent + ':' + c.getAttribute('aria-pressed')).join(' '));

  /* X-08 · X-06: People */
  const names = () => [...d.querySelectorAll('#workspace tbody tr')].map(r => r.querySelector('[data-dossier] .sui-text-label').textContent + ' ' + r.querySelector('a.el').dataset.dossier);
  check('people here now lead, then guild-mates, then everyone else; replicants are not listed until asked for', names().join('|') === 'TERN 1-61|ILEX 1-322|SABLE 1-1204|TERN 1-9914', names().join('|'));
  check('the total is the directory\u2019s, not the page\u2019s', /1–4 OF 4 LISTED OF 15,300/.test(text(w)));
  await click(w, [...d.querySelectorAll('#workspace .sx-chip')].find(c => c.textContent === 'REPLICANTS'));
  check('replicants are behind their own filter, last and marked', names().length === 5 && /ABYSSAL-0257 1-13524$/.test(names()[4]) && /REPLICANT/.test([...d.querySelectorAll('#workspace tbody tr')][4].textContent));
  const dossiers = []; w.Shell.dossier = id => dossiers.push(id);
  await click(w, d.querySelector('#workspace tbody tr a.el'));
  check('a name in a People row opens that player\u2019s dossier', dossiers.join() === '1-61');
  await go(w, '#comms/people/1-61'); await settle(w, 300);
  const card = d.querySelector('#workspace .sx-grid > :last-child .sx-sec');
  check('the detail writes the id whole and Alpha one way', [...card.querySelectorAll('.sui-text-label')].some(l => l.textContent === '1-61' && !l.classList.contains('el')) && card.querySelector('.sx-alpha').getAttribute('aria-label') === '1,200 Alpha' && card.querySelector('.sx-alpha .sx-a').textContent === '\u03b1' && !/PID #/.test(card.textContent), card.textContent);
  check('and when they were seen, from the chat service', /SEENNOW/.test(card.textContent));
  const noSeen = await open({ hash: '#comms/people', fix: { matrix_presence: { sharing: true, status: null, known: false, presence: {} } } });
  await settle(noSeen, 250);
  check('with nothing known of anyone, there is no SEEN column of dashes', !/SEEN/.test(noSeen.document.querySelector('#workspace thead').textContent) && !/—/.test(noSeen.document.querySelector('#workspace tbody').textContent));

  /* M-12: names and portraits open dossiers */
  await go(w, room('guild')); await settle(w, 120);
  dossiers.length = 0;
  await click(w, d.querySelector('[data-event="$g2"] a.el[data-dossier]'));
  await click(w, d.querySelector('[data-event="$g1"] a[data-dossier]:not(.el)'));
  const here = [...d.querySelectorAll('#workspace .sx-sec')].find(x => /^HERE/.test(x.textContent));
  await click(w, here.querySelector('a.ms-wrap[data-dossier]'));
  check('a sender\u2019s name, a portrait and a name in HERE open that player\u2019s dossier', dossiers.join() === '1-322,1-61,1-61', dossiers.join());
  check('your own message carries no dossier link', !d.querySelector('[data-event="$g3"] [data-dossier]'));

  /* X-17: controls in the header, no address lines */
  const ping = act(d, 'PING'), muted = [...d.querySelectorAll('#workspace .sx-chip')].find(c => c.textContent === 'MUTED');
  check('PING is a button and MUTED a switch that shows its state', ping.classList.contains('sui-screen-btn') && ping.getAttribute('role') === 'button' && muted.getAttribute('aria-pressed') === 'false');
  await click(w, muted, 100);
  check('the switch mutes the room', last(w, 'matrix_mute').args.roomId === rid('guild') && last(w, 'matrix_mute').args.muted === true && [...d.querySelectorAll('#workspace .sx-chip')].find(c => c.textContent === 'MUTED').getAttribute('aria-pressed') === 'true');
  await go(w, room('tern')); await settle(w, 80);
  check('a battle message is its card, without the address above it', !/structs\.app/.test(text(w)) && !/Mirror match · Hard · 9 v 9 —/.test(text(w)) && /MIRROR MATCH/.test(d.querySelector('[data-card="sim"]').textContent), d.querySelector('[data-event="$d1"]').textContent);
  await go(w, '#comms/search');
  w.__FIX__.matrix_search = a => ({ actor: a.expectedActor, query: a.query, next_batch: null, hits: [{ room_id: rid('tern'), room_name: 'Tern', message: w.__MSG__.T[rid('tern')][0] }, { room_id: rid('guild'), room_name: 'Orbital Hydro', message: Object.assign({}, w.__MSG__.T[rid('guild')][1], { ts: Date.UTC(2024, 4, 9, 12) }) }, { room_id: rid('guild'), room_name: 'Orbital Hydro', message: w.__MSG__.T[rid('guild')][7] }] });
  const sf = d.querySelector('input[aria-label="Search messages"]');
  sf.value = 'ring'; key(w, sf, 'Enter'); await settle(w, 100);
  const hit = [...d.querySelectorAll('#workspace a[href*="/event/"]')];
  check('a battle found by its link shows the battle, not the address', /BATTLE · Mirror match · hard · 9 V 9/.test(hit[0].textContent) && !/structs\.app|https?:/.test(text(w)), hit[0].textContent);
  check('the term is marked in the words', [...hit[1].querySelectorAll('mark')].map(m => m.textContent).join('|') === 'Ring' && /North Ring is full/.test(hit[1].textContent));
  check('a hit from another year says the year', /MAY 9 2024/.test(hit[1].textContent), hit[1].textContent);
  check('your own hit says YOU', /^YOU/.test(hit[2].textContent) && !/MARROW/.test(hit[2].textContent));
  await go(w, room('wing', '/manage')); await settle(w, 80);
  const leave = d.querySelector('#workspace [data-leave]');
  check('X-04: the people badge counts the list, whatever the room summary says', /4 PEOPLE/.test(text(w)) && !/0 PEOPLE/.test(text(w)));
  check('leaving sits apart from MUTED and PINNED, as a button', leave.classList.contains('sx-set-apart') && act(leave, 'LEAVE THE ROOM').classList.contains('sui-screen-btn') && !leave.closest('.sx-sec'));
  await click(w, act(leave, 'LEAVE THE ROOM'));
  check('and asks first', /LEAVE ROOM/.test(d.querySelector('.sx-float').textContent) && /PEOPLE4/.test(d.querySelector('.sx-float').textContent) && !calls(w, 'matrix_leave').length);
  await click(w, act(d.querySelector('.sx-float'), 'CANCEL'));
  await go(w, '#comms/identity'); await settle(w, 80);
  const mine = d.querySelector('[data-identity="0-1"]'), other = d.querySelector('[data-identity="0-1#1-271"]');
  check('an identity row carries one status', mine.querySelectorAll('.sui-badge').length === 1 && mine.querySelector('.sui-badge').textContent === 'SPEAKING' && !/CONNECTED/.test(mine.textContent) && other.querySelectorAll('.sui-badge').length === 1 && other.querySelector('.sui-badge').textContent === 'CONNECTED', mine.textContent + ' | ' + other.textContent);

  /* W-15: who you speak as, from the line's face */
  await go(w, room('guild')); await settle(w, 80);
  const me = d.querySelector('#workspace a[data-speaker]');
  check('the face on the line says who you speak as', me.dataset.speaker === '1-194' && /Speaking as MARROW/.test(me.getAttribute('aria-label')) && me.getAttribute('role') === 'button');
  await click(w, me, 100);
  const menu = d.querySelector('#workspace [data-open="as"]');
  check('pressing it lists the identities that can speak', menu && /SPEAK AS/.test(menu.textContent) && /YOUSPEAKING/.test(menu.textContent) && /VANTA-017REPLICANTSPEAK AS/.test(menu.textContent) && !/VANTA-044/.test(menu.textContent), menu && menu.textContent);
  await click(w, act(menu.querySelector('[data-speak="0-1#1-271"]'), 'SPEAK AS'), 150);
  check('picking one switches the chat account and opens its inbox', last(w, 'matrix_status').args.asPlayer === '1-271' && /#CLUSTER/.test(text(w)) && !/#ORBITAL HYDRO/.test(text(w)) && d.querySelector('#workspace a[data-speaker]').dataset.speaker === '1-271', w.location.hash);
  w.localStorage.removeItem('structs.console.speak-as');
}

/* ── M-11: attach an object from the line; Messages about an object ─────── */
{
  let w = await open({ hash: room('guild') }), d = w.document;
  const sends = () => calls(w, 'matrix_send').length, n0 = sends();
  const picker = () => d.querySelector('#workspace [data-open="attach"]'), picks = () => [...picker().querySelectorAll('[data-pick]')].map(a => a.dataset.pick);
  type(w, line(w), 'Look at this #'); await settle(w, 120);
  check('# on the line opens the picker on what is yours, without an id typed', picker() && /MINE/.test(picker().textContent) && picks().slice(0, 6).join() === '2-223,9-194,4-1,4-15,0-1,1-194', picker() && picker().textContent);
  check('and what was named here lately', /RECENT/.test(picker().textContent) && picks().includes('2-8812'));
  check('every row says what it is: a planet by its name, then its kind and its id', /OYMOP MAJORPLANET2-223FLEET 9-194/.test(picker().textContent) && picker().querySelector('[data-pick="2-223"]').getAttribute('aria-label') === 'Attach PLANET OYMOP MAJOR' && /ORBITAL HYDROGUILD0-1/.test(picker().textContent) && picker().querySelector('[data-pick="4-15"]').getAttribute('aria-label') === 'Attach SUBSTATION SUBSTATION 4-15');
  await click(w, picker().querySelector('[data-pick="4-15"]'), 60);
  check('picking attaches it above the line and clears the mark', !picker() && line(w).value === 'Look at this ' && d.querySelector('#workspace [data-attached="4-15"]').textContent === 'SUBSTATION 4-15' && sends() === n0);
  type(w, line(w), 'Look at this #ter'); await settle(w, 150);
  check('a name finds the player, and their planet and fleet', picks().join() === '1-61,1-9914,2-61,9-61' || picks().slice(0, 1).join() === '1-61' && picks().includes('2-61') && picks().includes('9-61'), picks().join());
  check('the people search asked the directory by name', last(w, 'matrix_people').args.query === 'ter');
  key(w, line(w), 'Enter'); await settle(w, 60);
  check('Enter takes the first, and sends nothing', !picker() && !!d.querySelector('#workspace [data-attached="1-61"]') && line(w).value === 'Look at this ' && sends() === n0);
  await click(w, d.querySelector('#workspace [data-attached="1-61"] [aria-label="Remove 1-61"]'));
  check('an attached object can be taken off again', !d.querySelector('#workspace [data-attached="1-61"]') && !!d.querySelector('#workspace [data-attached="4-15"]'));
  await say(w, line(w), 'Look at this');
  check('what is attached travels in the message as the id a message unfurls', last(w, 'matrix_send').args.body === 'Look at this 4-15' && sends() === n0 + 1 && !d.querySelector('#workspace [data-attached]'), last(w, 'matrix_send').args.body);
  await settle(w, 80);
  check('and lands as its row under the message', !![...d.querySelectorAll('#workspace [data-ref="4-15"]')].length);
  await say(w, line(w), '/ref frig'); await settle(w, 150);
  check('/ref opens the same picker; your structs are found by type', picker() && picks().join() === '5-2358' && sends() === n0 + 1, picker() && picker().textContent);
  key(w, line(w), 'Escape');
  check('Esc closes the picker', !picker());
  type(w, line(w), '#4-4'); await settle(w, 120);
  check('an id still works', picks().join() === '4-4');
  key(w, line(w), 'Escape');

  /* a ping takes what is attached as its subject */
  type(w, line(w), '#'); await settle(w, 120);
  await click(w, picker().querySelector('[data-pick="4-1"]'), 60);
  await say(w, line(w), '/ping power');
  check('/ping needs no typed id: it is about what is attached', d.querySelector('[data-ping-form] input[aria-label="About"]').value === '4-1' && !calls(w, 'matrix_ping_post').length);

  /* "Messages about <object>" from another area */
  w = await open({ hash: '#comms/people' }); d = w.document;
  const dock = () => d.getElementById('sx-dock'), posted = calls(w, 'matrix_send').length;
  w.Shell.state.room = 'energy'; /* as if another area were on screen */
  w.Shell.talk('4-4'); await settle(w, 150);
  check('messages about a substation open the guild\u2019s room with it attached, not an empty inbox', dock() && /^#ORBITAL H…INBOX$/.test(dock().querySelector('.sui-screen-nav-items').textContent) && dock().querySelector('[data-attached="4-4"]').textContent === 'NORTH RING' && /Eyes on the shield/.test(dock().textContent), dock() && dock().textContent.slice(0, 200));
  w.Shell.talk('10-88'); await settle(w, 150);
  check('an object with an owner opens with its owner', /^SABLEINBOX$/.test(dock().querySelector('.sui-screen-nav-items').textContent) && !!dock().querySelector('[data-attached="10-88"]'));
  w.Shell.talk('5-2071', '1-61'); await settle(w, 150);
  check('the owner the caller names wins', /^TERNINBOX$/.test(dock().querySelector('.sui-screen-nav-items').textContent) && !!dock().querySelector('[data-attached="5-2071"]'));
  check('nothing is sent by opening', calls(w, 'matrix_send').length === posted && !calls(w, 'matrix_dm').length);
  w.Shell.talk('2-8812'); await settle(w, 150);
  check('a planet still opens its own room', !!dock().querySelector('[data-subject="2-8812"]') && !dock().querySelector('[data-attached]'));
  w.Shell.undock();
  w.Shell.state.room = 'comms';
  w.Shell.talk('4-4'); await settle(w, 150);
  check('from inside Messages the same act is a route', w.location.hash === '#comms/about/4-4' && !dock());
  check('the same hand-off has a route in the window', d.querySelector('[data-room="' + rid('guild') + '"]').getAttribute('aria-current') === 'true' && !!d.querySelector('#workspace [data-attached="4-4"]'));

  /* X-15: Esc and the dock */
  w.Shell.messagesDock(); await settle(w, 100);
  d.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); await settle(w);
  check('Esc closes the dock when nothing else is open', !dock(), String(d.activeElement && (d.activeElement.tagName + ' ' + d.activeElement.className + ' in-dock=' + !!(d.activeElement.closest && d.activeElement.closest('#sx-dock')))));
  w.Shell.messagesDock({ roomId: rid('guild') }); await settle(w, 100);
  const dl = dock().querySelector('input[aria-label="Message"]');
  dl.focus(); key(w, dl, 'Escape'); await settle(w);
  check('and from inside it', !dock());
  w.Shell.messagesDock(); await settle(w, 100);
  w.Shell.ticket({ title: 'T', rows: [], verb: 'GO', sign: async () => ({}) }); await settle(w);
  d.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); await settle(w);
  check('a ticket takes Esc first; the dock stays', !!dock() && !d.querySelector('.sx-float'));
  w.Shell.undock();
}

/* ── M-22: hide names ────────────────────────────────────────────────────── */
{
  const PFP = ['frontend/pfp.js'];
  const w = await open({ hash: room('guild'), extra: PFP }), d = w.document;
  check('names are shown unless the switch is on', /TERNOH/.test(text(w)) && /#ORBITAL HYDRO/.test(text(w)) && w.localStorage.getItem('structs.console.hide-names') !== '1');
  await go(w, '#comms/identity'); await settle(w, 80);
  const sw = [...d.querySelectorAll('#workspace .sui-checkbox-container')].find(c => /HIDE NAMES/.test(c.textContent)).querySelector('input');
  check('the switch lives in Identity, off', sw.checked === false);
  sw.checked = true; sw.dispatchEvent(new w.Event('change', { bubbles: true })); await settle(w, 100);
  check('and is kept on this machine', w.localStorage.getItem('structs.console.hide-names') === '1');
  await go(w, room('guild')); await settle(w, 120);
  const t = text(w), g2 = d.querySelector('[data-event="$g2"]'), g3 = d.querySelector('[data-event="$g3"]');
  check('other people\u2019s names are stand-ins, the same one each time', !/TERN|ILEX|SABLE|WREN/.test(t.replace(/North Ring[^.]*\./g, '')) && /PLAYER \d/.test(g2.textContent) && d.querySelector('[data-event="$g1"]').textContent.match(/PLAYER \d/)[0] === d.querySelector('[data-event="$g5"]').textContent.match(/PLAYER \d/)[0], t.slice(0, 300));
  check('their portraits are the plain glyph, yours is your own', !g2.querySelector('.pp img') && !!g2.querySelector('.pp .icon-member') && !!g3.querySelector('.pp img') && /^YOU/.test(g3.textContent));
  check('room names are stand-ins too', !/ORBITAL HYDRO|#CLUSTER|WATER WING|WAR ROOM|#TRADE/.test(t) && [...d.querySelectorAll('#workspace [data-room]')].every(a => /^(ROOM|PLAYER) \d+/.test(a.textContent)) && /ROOM \d/.test(d.querySelector('[data-room="' + rid('cluster') + '"]').textContent));
  check('what people wrote is not touched', /North Ring is full/.test(t));
  w.Shell.messagesDock({ playerId: '1-61' }); await settle(w, 120);
  const dk = d.getElementById('sx-dock');
  check('the dock hides them as well', !/TERN/.test(dk.textContent.replace(/North Ring[^.]*\./g, '')) && /PLAYER \d/.test(dk.querySelector('.sui-screen-nav-items').textContent), dk.textContent.slice(0, 200));
  w.Shell.undock();
  await go(w, '#comms/people'); await settle(w, 250);
  check('People hides names and ids', !/TERN|ILEX|SABLE|1-61|1-322/.test(text(w)) && /PLAYER \d/.test(text(w)), text(w).slice(0, 200));
  await go(w, '#comms/identity'); await settle(w, 80);
  check('your own replicants keep their names', /VANTA-017/.test(text(w)) && /MARROW · YOU/.test(text(w)));
  const sw2 = [...d.querySelectorAll('#workspace .sui-checkbox-container')].find(c => /HIDE NAMES/.test(c.textContent)).querySelector('input');
  sw2.checked = false; sw2.dispatchEvent(new w.Event('change', { bubbles: true })); await settle(w, 100);
  await go(w, room('guild')); await settle(w, 120);
  check('switching it off brings the names back', /TERNOH/.test(text(w)) && /#ORBITAL HYDRO/.test(text(w)));
}

/* ── Review 2: W3 (§9 W-11) · W4 · L5 · L7 ───────────────────────────────── */
{
  const M = (await open({ hash: '#comms' })).__MSG__, R = M.R, T = M.T, day = 86400000, now = Date.now();
  const sim = (id, kind, ageMs) => ({ event_id: '$' + id, sender: '@1-61:' + HS, sender_name: 'Tern', body: 'Battle — https://structs.app/sim/' + id, kind: 'text', self: false, ts: now - ageMs, player_id: '1-61',
    sim: Object.assign({ v: 1, kind, battle: id, name: 'Spearpoint', units: [9, 9], link: 'https://structs.app/sim/' + id }, kind === 'invite' ? { block_ms: 6000 } : { difficulty: 'hard', block_ms: 6000 }) });
  /* W3: invites from Oct 8 and 9 still wore LIVE and OPEN two months on. Last round's rule lived in Sim's list only;
     the card in the conversation chose its badge from the message's kind and never looked at its age. */
  const msgs = [sim('old-invite', 'invite', 65 * day), sim('old-challenge', 'challenge', 64 * day), sim('week-invite', 'invite', 2 * day), sim('new-invite', 'invite', 5 * 60000), sim('new-challenge', 'challenge', 3600000)];
  let w = await open({ hash: room('tern'), fix: { matrix_timeline: a => JSON.parse(JSON.stringify({ room: Object.values(R).find(r => r.room_id === a.roomId) || null, messages: a.roomId === R.tern.room_id ? msgs : T[a.roomId] || [], seen: null })) } }), d = w.document;
  const card = id => d.querySelector('[data-event="$' + id + '"] [data-card="sim"]'), badges = id => [...card(id).querySelectorAll('.sui-badge')].map(b => b.textContent).join('|');
  check('a two-month-old invite is STALE, not LIVE (W3)', card('old-invite').dataset.sim === 'stale' && badges('old-invite') === 'STALE' && !/LIVE/.test(card('old-invite').textContent) && /65 D OLD/.test(card('old-invite').textContent), card('old-invite').textContent);
  check('and so is a challenge nobody answered in a week (W3)', card('old-challenge').dataset.sim === 'stale' && badges('old-challenge') === 'STALE');
  check('a stale battle does not lead with OPEN: it can still be seen (W3)', !act(card('old-invite'), 'OPEN') && act(card('old-invite'), 'SEE BATTLE').classList.contains('sui-mod-secondary') && !act(card('old-challenge'), 'OPEN'));
  check('an invite past its lobby but inside the week is an invite, not LIVE (W3)', badges('week-invite') === 'INVITE' && !card('week-invite').querySelector('.sui-badge.sui-mod-warning'));
  check('LIVE is only an invite whose lobby can still be open (W3)', badges('new-invite') === 'LIVE' && !!act(card('new-invite'), 'OPEN'));
  check('a fresh challenge keeps its card (W3)', badges('new-challenge') === 'SIMULATION' && !!act(card('new-challenge'), 'OPEN'));
  await click(w, act(card('old-invite'), 'SEE BATTLE'));
  check('a stale battle still opens its thread', last(w, 'matrix_sim_thread').args.eventId === '$old-invite');

  /* W4: four "#UNTITLED ROOM", two "#SN CORP". matrix/client.rs answers "Untitled room" for a room with no name,
     address or other member to name it after; a second SN Corp lives on another guild's chat service. */
  const blank = (id, more) => Object.assign({}, R.wing, { room_id: rid(id), name: 'Untitled room', canonical_alias: undefined, members: 0, my_power: 0 }, more);
  const rooms = Object.values(R).concat([blank('u1', { members: 3 }), blank('u2', { members: 1, created_ts: R.wing.created_ts - 9 * day }), blank('u3', { members: 1, created_ts: R.wing.created_ts - 20 * day }), blank('u4', { members: 12 }),
    Object.assign({}, R.proofs, { room_id: '!proofs2:matrix.rekt.test', canonical_alias: '#sn-corp:matrix.rekt.test', home_rank: null, default_pin: false })]);
  w = await open({ hash: '#comms', fix: { matrix_rooms: a => JSON.parse(JSON.stringify({ guild_id: a.guildId, rooms, rally_room_id: null })) } }); d = w.document;
  const row = id => d.querySelector('[data-room="' + id + '"]'), name = id => row(id).querySelector('.ms-name').textContent;
  check('no conversation is listed as UNTITLED ROOM (W4)', !/UNTITLED/.test(text(w)), text(w).slice(0, 400));
  check('an unnamed room is named by who is in it (W4)', name(rid('u1')) === 'ROOM OF 3' && name(rid('u4')) === 'ROOM OF 12' && name(rid('u2')) === 'EMPTY ROOM' && row(rid('u1')).querySelector('.sx-conv-lead').textContent === '#' && row(rid('u1')).querySelector('.ms-name').title === '#ROOM OF 3');
  check('the list reads at a glance: groups under a rule with a count, a mark for each kind, what tells twins apart under the name', (() => {
    const g = [...d.querySelectorAll('#workspace .sx-conv-group')], twin = row(rid('u2')).querySelector('.sx-conv-apart');
    return g.length >= 2 && g.every(h => /\d/.test(h.textContent)) && [...d.querySelectorAll('#workspace [data-room]')].every(a => a.classList.contains('sx-conv') && !!a.querySelector('.sx-conv-lead'))
      && !!twin && twin.classList.contains('sui-text-tiny') && twin.parentElement === row(rid('u2')) && !row(rid('u2')).querySelector('.ln').contains(twin);
  })());
  check('the columns that scroll keep a lane for the bar', !!d.querySelector('#workspace .sx-scroll-y [data-room]') && d.querySelectorAll('#workspace .sx-scroll-y').length >= 2 && /\.sx-scroll-y::-webkit-scrollbar \{ width: 8px; \}/.test(readFileSync(new URL('../../frontend/console/kit.css', import.meta.url), 'utf8')));
  check('two that still read alike are told apart (W4)', !!row(rid('u2')).dataset.apart && !!row(rid('u3')).dataset.apart && row(rid('u2')).dataset.apart !== row(rid('u3')).dataset.apart && !row(rid('u1')).dataset.apart);
  check('two rooms of one name are told apart by the chat service each is on (W4)', row(rid('proofs')).dataset.apart === 'SN.TEST' && row('!proofs2:matrix.rekt.test').dataset.apart === 'REKT.TEST', row(rid('proofs')).dataset.apart + ' / ' + row('!proofs2:matrix.rekt.test').dataset.apart);
  w = await open({ hash: '#comms', fix: { matrix_rooms: a => JSON.parse(JSON.stringify({ guild_id: a.guildId, rooms: Object.values(R).concat([blank('u5', { joined: false, invited: true, invited_by: 'Tern' })]), rally_room_id: null })) } });
  check('an unnamed room you were asked into is named for who asked (W4)', w.document.querySelector('[data-room="' + rid('u5') + '"] .ms-name').title === '#ROOM FROM TERN');

  /* L5: the person card cut ENERGY to "E…" to fit "7.5KW/5.76KW", and a draw over the limit had no state. */
  w = await open({ hash: room('tern') }); await settle(w, 120); d = w.document;
  const fact = d.querySelector('#workspace [data-fact="energy"]');
  check('a card\'s label is never the part that gives way (L5)', !!fact && fact.firstChild.textContent === 'ENERGY' && !fact.firstChild.classList.contains('el') && /^(none|0 0 auto)$/.test(fact.firstChild.style.flex) && fact.style.flexWrap === 'wrap', fact && fact.outerHTML);
  check('a draw over what the player can power carries its state (L5)', fact.dataset.state === 'short of power' && fact.lastChild.classList.contains('sui-text-destructive') && fact.nextElementSibling.querySelector('.sui-badge').textContent === 'SHORT OF POWER', fact.parentElement.textContent);
  const alphaFact = d.querySelector('#workspace [data-fact="alpha"]');
  check('a row with no state is drawn plain (L5)', !!alphaFact && !alphaFact.dataset.state && !alphaFact.nextElementSibling.querySelector('.sui-badge'));

  /* L7: SUI pads a focused input 24px on the left. Sized by its content box, the composer's input ran that far under
     SEND, and the search field under the EVERYWHERE chip. Layout is not drawn here: the sizing that caused it is checked. */
  const box = i => i.style.boxSizing === 'border-box' && i.style.width === '100%' && i.parentElement.style.overflow === 'hidden' && /^0(px)?$/.test(i.parentElement.style.minWidth);
  check('the composer\'s input is sized inside its own box, beside SEND (L7)', box(line(w)) && line(w).parentElement.nextElementSibling.textContent === 'SEND');
  await go(w, '#comms/search');
  const sf = w.document.querySelector('#workspace input[aria-label="Search messages"]');
  check('the search field is sized inside its own box, beside EVERYWHERE (L7)', box(sf) && sf.parentElement.nextElementSibling.textContent === 'EVERYWHERE');
}

/* ── Round 3: the list as a long-lived account has it ────────────────────── */
{
  const M0 = (await open({ hash: '#comms/identity' })).__MSG__, DATA = JSON.stringify({ rooms: M0.ACCOUNT.rooms, activity: M0.ACCOUNT.activity() }), COUNT = M0.ACCOUNT.rooms.length;
  const boot3 = async (hash, extra) => { const w = await open({ hash, fix: { matrix_rooms: a => Object.assign({ guild_id: a.guildId, rally_room_id: rid('guild') }, JSON.parse(DATA)), ...extra } }); await settle(w, 250); return w; };
  /* The own planet's room exists and is not joined (a read answers that; nothing is made). */
  const homeRoom = { matrix_object_room: a => (a.objectId === '2-223' ? { connected: true, alias: '#planet-2-223:' + HS, can_create: false, room_id: '!home:' + HS, joined: false, guild_id: a.guildId, server_name: HS }
    : { connected: true, alias: '#planet-' + a.objectId + ':' + HS, can_create: true, room_id: null, joined: false, guild_id: a.guildId, server_name: HS }) };
  let w = await boot3('#comms', homeRoom), d = w.document;
  const row = n => d.querySelector('#workspace [data-room="' + (n.startsWith('!') ? n : rid(n)) + '"]'), nm = n => row(n).querySelector('.ms-name').textContent, meta = n => (row(n).querySelector('.ms-meta') || {}).textContent || '';
  const fold = () => d.querySelector('#workspace .ms-fold'), groupOf = n => { let x = row(n).previousElementSibling; while (x && !x.classList.contains('sx-conv-group')) x = x.previousElementSibling; return x ? x.textContent : ''; };
  const quiet = ['e1', 'e2', 'e3', 'e4', 'live1', 'live2', 'trendy2'];

  /* 1 · W9: empty and stale rooms fold into one group at the foot */
  check('empty rooms and stale battle rooms are one folded line at the foot (W9)', !!fold() && fold().textContent === 'QUIET · 7' && fold().getAttribute('aria-expanded') === 'false' && quiet.every(n => !row(n)) && !fold().nextElementSibling, fold() && fold().textContent);
  check('no row reads EMPTY ROOM or SPEARPOINT while it is folded', !/EMPTY ROOM|SPEARPOINT/.test(d.querySelector('#workspace .sx-scroll-y').textContent));
  await click(w, fold());
  check('pressed, it opens and says so; the choice is kept on this machine', fold().getAttribute('aria-expanded') === 'true' && quiet.every(n => !!row(n) && !!row(n).dataset.quiet) && w.localStorage.getItem('structs.console.quiet-open') === '1');
  check('nothing was left or deleted by folding', !calls(w, 'matrix_leave').length && !calls(w, 'matrix_membership').length);
  check('a battle room from OCT 8 no longer says LIVE: it is STALE, with its age (W9)', nm('live1') === 'BATTLE · SPEARPOINT' && !/LIVE/.test(row('live1').textContent) && /STALE/.test(meta('live1')) && row('live1').querySelector('.ms-age').textContent === '67 D' && row('live1').dataset.quiet === 'stale', row('live1').textContent);
  check('a battle room whose lobby can still be open says LIVE and is not folded', nm('liveNow') === 'LIVE · MIRROR MATCH' && !row('liveNow').dataset.quiet && /GALAXY NET/.test(groupOf('liveNow')));
  check('a room with unread, a pinned room and the guild’s own are never folded', !row('cluster').dataset.quiet && !row('proofs').dataset.quiet && !row('guild').dataset.quiet);

  /* 2 · duplicates */
  const hints = ns => ns.map(n => row(n).dataset.apart || '');
  check('TRENDY is listed once under DIRECT; the empty second conversation is under QUIET, told apart by when it was made', /DIRECT/.test(groupOf('trendy')) && /QUIET/.test(groupOf('trendy2')) && hints(['trendy', 'trendy2']).every(h => /^MADE [A-Z]{3} \d{1,2}$/.test(h)) && new Set(hints(['trendy', 'trendy2'])).size === 2, hints(['trendy', 'trendy2']).join(' / '));
  check('a pinned room is not listed a second time; the other SN CORP says which service it is on', d.querySelectorAll('#workspace [data-room="' + rid('proofs') + '"]').length === 1 && /PINNED/.test(groupOf('proofs')) && /GALAXY NET/.test(groupOf('!sn2:matrix.rekt.test'))
    && row('proofs').dataset.apart === 'SN.TEST' && row('!sn2:matrix.rekt.test').dataset.apart === 'REKT.TEST', hints(['proofs', '!sn2:matrix.rekt.test']).join(' / '));
  check('the two stale battle rooms and the four empty rooms are each told apart', new Set(hints(['live1', 'live2'])).size === 2 && hints(['live1', 'live2']).every(Boolean) && new Set(hints(['e1', 'e2', 'e3', 'e4'])).size === 4, hints(['live1', 'live2', 'e1', 'e2', 'e3', 'e4']).join(' / '));
  check('every row in the list is one room, once', (() => { const ids = [...d.querySelectorAll('#workspace [data-room]')].map(a => a.dataset.room); return new Set(ids).size === ids.length && ids.length === COUNT; })());

  /* 3 · rooms named by id */
  check('your own fleet’s room is YOUR FLEET; the id stays under it and on its title', nm('fleet') === 'YOUR FLEET' && /FLEET 9-194/.test(meta('fleet')) && /9-194/.test(row('fleet').querySelector('.ms-name').title), nm('fleet') + ' | ' + meta('fleet'));
  check('a fleet is its owner’s', nm('fleet172') === 'LORRAINE-HAMILTON\'S FLEET' && /FLEET 9-172/.test(meta('fleet172')));
  check('a fleet whose owner has no name keeps its id (no name is made up)', nm('fleet1') === 'FLEET 9-1' && !/9-1/.test(meta('fleet1')));
  check('an unnamed planet is its owner’s, by one rule, whichever read knew the owner', nm('planet') === 'GRAHAM-EDWARDS\'S PLANET' && nm('planet2') === 'MARILYN-FENWICK\'S PLANET' && /PLANET 2-22432/.test(meta('planet')) && /PLANET 2-39322/.test(meta('planet2')), nm('planet') + ' | ' + nm('planet2'));
  check('no room about an object whose owner is known is named by an id', ['fleet', 'fleet172', 'planet', 'planet2'].every(n => !/\d-\d/.test(nm(n))));
  check('the names arrived after the list was first drawn (one read of planet names, cards for the rest)', calls(w, 'mcp_planet_names').some(c => (c.args.ids || []).includes('2-39322')) && calls(w, 'matrix_refs').some(c => c.args.ids.includes('9-172')));
  const mine = d.querySelector('#workspace [data-home="2-223"]');
  check('your own planet’s room is in the list when it exists and you are not in it (P6)', !!mine && mine.querySelector('.ms-name').textContent === 'OYMOP MAJOR' && /PLANET 2-223 · NOT JOINED/.test(mine.textContent) && /LOCAL NET/.test((() => { let x = mine.previousElementSibling; while (x && !x.classList.contains('sx-conv-group')) x = x.previousElementSibling; return x.textContent; })()), mine && mine.textContent);
  check('finding it made and joined nothing', !calls(w, 'matrix_object_room_create').length && !calls(w, 'matrix_join').length && calls(w, 'matrix_object_room').filter(c => c.args.objectId === '2-223').length === 1);
  await click(w, mine, 150);
  check('it opens the planet’s conversation', w.location.hash === '#comms/object/2-223' && !calls(w, 'matrix_object_room_create').length);

  /* 5 · every row says when it last heard anything */
  await go(w, '#comms'); await settle(w, 200);
  const ages = [...d.querySelectorAll('#workspace [data-room]')].map(a => [a.dataset.room, a.dataset.quiet || '', (a.querySelector('.ms-age') || {}).textContent]);
  check('every joined row carries an age, written one way', ages.length === COUNT && ages.every(x => /^(\d+ (S|MIN|H|D)|—)$/.test(x[2] || '')), JSON.stringify(ages.filter(x => !/^(\d+ (S|MIN|H|D)|—)$/.test(x[2] || ''))));
  check('a dash is only a room nothing was ever said in, and those are under QUIET', ages.filter(x => x[2] === '—').every(x => x[1] === 'empty') && ages.filter(x => !x[1]).every(x => /^\d+ (S|MIN|H|D)$/.test(x[2])), JSON.stringify(ages.filter(x => x[2] === '—')));
  check('the age is in the row’s spoken name', /last heard \d+ (MIN|H|D) ago$/.test(row('kilgore').getAttribute('aria-label')), row('kilgore').getAttribute('aria-label'));

  /* 6 · cut text */
  const sheet = readFileSync(new URL('../../frontend/console/kit.css', import.meta.url), 'utf8');
  check('a name in the list wraps instead of being cut (W2: "KILGORE CRABLA – GUIL…")', nm('kilgore') === 'KILGORE CRABLA – GUILD OF THE LONG NAME' && !row('kilgore').querySelector('.el') && [...d.querySelectorAll('#workspace [data-room] .ms-name')].every(n => n.classList.contains('ms-wrap') && !n.classList.contains('el'))
    && /\.ms-wrap, \.ms-wrap > \.sui-text-label \{ white-space: normal; overflow: visible; text-overflow: clip; overflow-wrap: break-word; min-width: 0; \}/.test(sheet) && /\.sx-conv-apart\.ms-meta \{ white-space: normal;/.test(sheet));
  check('a guild named in Hangul keeps its name', nm('hangul') === '우주상사' && row('hangul').getAttribute('aria-label').startsWith('#우주상사'));
  await go(w, '#comms/0-1/' + enc(rid('guild'))); await settle(w, 250);
  const sec = t => [...d.querySelectorAll('#workspace .sx-sec')].find(x => x.firstChild.textContent.startsWith(t));
  const hereNames = [...sec('HERE').querySelectorAll('.ms-name')];
  check('HERE names wrap beside YOU and the tag (W2: "MARK… YOU")', hereNames.length === 3 && hereNames.every(n => n.classList.contains('ms-wrap') && !n.classList.contains('el')) && /MARROWYOU/.test(sec('HERE').textContent), sec('HERE').textContent);
  const namedRow = sec('NAMED HERE') && sec('NAMED HERE').querySelector('[data-named="4-1"]');
  check('NAMED HERE says the whole name, with its count (W2: "SUBSTATION …")', !!namedRow && namedRow.textContent === 'SUBSTATION 4-11' && namedRow.firstChild.classList.contains('ms-wrap') && !namedRow.querySelector('.el'), sec('NAMED HERE') && sec('NAMED HERE').textContent);
  check('the conversation’s heading wraps too', d.querySelector('#workspace [data-head]').classList.contains('ms-wrap') && d.querySelector('#workspace [data-head]').textContent === '#ORBITAL HYDRO');
  check('what is still cut by design says its whole text: title and spoken name', [...d.querySelectorAll('#workspace span.el')].filter(n => n.textContent).every(n => n.title === n.textContent && n.getAttribute('aria-label') === n.textContent));
  /* A player named in a message whose only name is the id (W2: "1-61 · [OH] PID #1-61"). */
  const ref = id => d.querySelector('#workspace [data-ref="' + id + '"] .bx');
  check('a player row under a message says the id once', !!ref('1-777') && (ref('1-777').textContent.match(/1-777/g) || []).length === 1 && !/PID/.test(ref('1-777').textContent), ref('1-777') && ref('1-777').textContent);
  w.Shell.state.room = 'energy'; w.Shell.messagesDock({ roomId: rid('live1') }); await settle(w, 200);
  const tab = d.querySelector('#sx-dock [role="tab"]');
  check('the dock’s tab is called by the room’s whole name, not the cut one (W2: "#LIVE · SP…")', tab.getAttribute('aria-label') === '#BATTLE · SPEARPOINT' && tab.title === '#BATTLE · SPEARPOINT' && !/LIVE/.test(tab.textContent), tab.getAttribute('aria-label') + ' | ' + tab.textContent);
  w.Shell.undock(); w.Shell.state.room = 'comms';

  /* 4 · the person beside a direct conversation */
  await go(w, '#comms/0-1/' + enc(rid('reactin'))); await settle(w, 250);
  const side = () => d.querySelector('#workspace [data-person]'), count = (t, re) => (t.match(re) || []).length;
  check('the person is drawn once: portrait, name, guild, and the id a single quiet line (W2: "1-195 / 1-195 / 1-195")', !!side() && side().dataset.person === '1-195' && side().textContent === 'REACTIN[OH]1-195' && !!side().querySelector('.pp') && count(side().closest('.sx-sec').textContent, /1-195/g) === 1 && count(side().closest('.sx-sec').textContent, /REACTIN/g) === 1, side() && side().closest('.sx-sec').textContent);
  check('the battle inside is 66 D OLD · STALE, by the rule the list uses', /66 D OLDSTALE/.test(d.querySelector('#workspace [data-card="sim"]').textContent) && d.querySelector('#workspace [data-card="sim"]').dataset.sim === 'stale');
  await go(w, '#comms/0-1/' + enc(rid('nameless'))); await settle(w, 250);
  check('a player known only by an id shows it once, not as name, tag and sub-line', side().dataset.person === '1-777' && count(side().closest('.sx-sec').textContent, /1-777/g) === 1 && count(d.querySelector('#workspace [data-head]').parentElement.textContent, /1-777/g) === 1, side().closest('.sx-sec').textContent + ' | ' + d.querySelector('#workspace [data-head]').parentElement.textContent);
  await go(w, '#comms/0-1/' + enc(rid('kilgore'))); await settle(w, 250);
  check('a long name wraps in the card; the guild is its own line', side().textContent === 'KILGORE CRABLA – GUILD OF THE LONG NAME[GLN]1-4410' && !side().querySelector('.el') && side().querySelectorAll('.ms-wrap').length >= 2);
  await go(w, '#comms/people/1-61'); await settle(w, 300);
  check('People draws its picked player the same way', !!side() && side().textContent === 'TERN[OH]1-61' && count(side().closest('.sx-sec').textContent, /TERN/g) === 1, side() && side().closest('.sx-sec').textContent);
}

/* ── Round 3: People sized to the pane ───────────────────────────────────── */
{
  const many = n => Array.from({ length: n }, (_, i) => ({ player_id: '1-' + (5000 + i), username: i === 0 ? 'Lorraine-Hamilton' : 'Abyssal-' + String(i).padStart(4, '0'), tag: 'OH', guild_id: '0-1', pfp_attrs: null, replicant: false }));
  const w = await open({ hash: '#comms/identity', fix: { matrix_people: a => ({ people: many(200), total: 15216, replicants: 0 }) } }), d = w.document;
  let tall = 525;
  Object.defineProperty(w.HTMLElement.prototype, 'clientHeight', { configurable: true, get() { return this.classList && this.classList.contains('sx-body') ? tall : 0; } });
  await go(w, '#comms/people'); await settle(w, 300);
  const rows = () => d.querySelectorAll('#workspace tbody tr').length, pager = () => (text(w).match(/\d+–\d+ OF [\d,]+ LISTED OF [\d,]+/) || [''])[0];
  check('the page is as many rows as the pane shows: 20 in a 1680×1050 window, not 12', !!d.querySelector('.sx-body') && rows() === 20 && pager() === '1–20 OF 200 LISTED OF 15,216', rows() + ' ' + pager());
  await click(w, act(d.getElementById('workspace'), 'NEXT'));
  check('NEXT moves by the same page', pager() === '21–40 OF 200 LISTED OF 15,216', pager());
  tall = 400; w.dispatchEvent(new w.Event('resize')); await settle(w, 60);
  check('a smaller window is measured again: 14 rows at 1280×800, the place kept', rows() === 14 && pager() === '15–28 OF 200 LISTED OF 15,216', rows() + ' ' + pager());
  tall = 150; w.dispatchEvent(new w.Event('resize')); await settle(w, 60);
  check('never fewer than eight', rows() === 8, String(rows()));
}

/* ── Round 3 · M2: an attached object goes where the player picks ─────────── */
{
  let w = await open({ hash: '#comms/people' }), d = w.document;
  const dock = () => d.getElementById('sx-dock'), tabs = () => dock().querySelector('.sui-screen-nav-items').textContent, sends = () => calls(w, 'matrix_send').length, n0 = sends();
  const to = root => [...root.querySelectorAll('[data-to] [data-dest]')].map(a => a.dataset.dest + ':' + a.textContent + (a.getAttribute('aria-pressed') === 'true' ? '*' : '')).join(' ');
  w.Shell.state.room = 'energy';
  w.Shell.talk('10-88'); await settle(w, 250);
  check('an object’s message icon opens with its owner, attached, and says where else it can go (M2)', /^SABLEINBOX$/.test(tabs()) && !!dock().querySelector('[data-attached="10-88"]') && to(dock()) === 'owner:SABLE* guild:#ORBITAL HYDRO', to(dock()));
  check('the line is still a face, one field and SEND', dock().querySelectorAll('input[aria-label="Message"]').length === 1 && !!act(dock(), 'SEND') && !!dock().querySelector('[data-speaker]'));
  await click(w, dock().querySelector('[data-to] [data-dest="guild"]'), 250);
  check('picking the guild’s room opens it with the object still attached (M2)', /^#ORBITAL H…INBOX$/.test(tabs()) && dock().querySelector('[data-attached="10-88"]').textContent === 'PROVIDER 10-88' && to(dock()) === 'owner:SABLE guild:#ORBITAL HYDRO*' && /Eyes on the shield/.test(dock().textContent), tabs() + ' | ' + to(dock()));
  check('nothing was sent, made or joined by picking', sends() === n0 && !calls(w, 'matrix_dm').length && !calls(w, 'matrix_join').length);
  await click(w, dock().querySelector('[data-to] [data-dest="owner"]'), 250);
  check('and back to its owner, still attached', /^SABLEINBOX$/.test(tabs()) && !!dock().querySelector('[data-attached="10-88"]'));
  await click(w, dock().querySelector('[data-to] [data-dest="guild"]'), 250);
  await say(w, dock().querySelector('input[aria-label="Message"]'), 'Who rents this?'); await settle(w, 120);
  check('sent in the channel, the attachment travels in that message', sends() === n0 + 1 && last(w, 'matrix_send').args.roomId === rid('guild') && last(w, 'matrix_send').args.body === 'Who rents this? 10-88', JSON.stringify(last(w, 'matrix_send').args));
  check('once sent it is off the line, and the offer of where it goes with it', !dock().querySelector('[data-attached]') && to(dock()) === '');
  w.Shell.messagesDock({ playerId: '1-61' }); await settle(w, 200);
  check('and it does not follow into the next conversation', !dock().querySelector('[data-attached]'));

  /* the chip can be taken off, and then nothing is carried */
  w.Shell.talk('5-2071', '1-61'); await settle(w, 250);
  check('a struct opens with the owner the caller names', /^TERNINBOX$/.test(tabs()) && to(dock()) === 'owner:TERN* guild:#ORBITAL HYDRO', to(dock()));
  await click(w, dock().querySelector('[data-attached="5-2071"] [aria-label="Remove 5-2071"]'));
  check('the attachment can be removed, and the TO line goes with it', !dock().querySelector('[data-attached]') && to(dock()) === '');
  w.Shell.messagesDock({ roomId: rid('guild') }); await settle(w, 200);
  check('a removed attachment is not carried', !dock().querySelector('[data-attached]'));

  /* a planet: its own room, its owner, the guild */
  w.Shell.messagesDock({ about: '2-8812' }); await settle(w, 250);
  check('a planet opens in its own room, which is one of three places (M2)', !!dock().querySelector('[data-subject="2-8812"]') && !dock().querySelector('[data-attached]') && to(dock()) === 'room:ASHFALL 2-8812* owner:KESTREL guild:#ORBITAL HYDRO', to(dock()));
  await click(w, dock().querySelector('[data-to] [data-dest="owner"]'), 250);
  check('picked for its owner, the planet is attached there', /^KESTRELINBOX$/.test(tabs()) && !!dock().querySelector('[data-attached="2-8812"]') && to(dock()) === 'room:ASHFALL 2-8812 owner:KESTREL* guild:#ORBITAL HYDRO', tabs() + ' | ' + to(dock()));
  await click(w, dock().querySelector('[data-to] [data-dest="room"]'), 250);
  check('back in its own room it is the subject, not an attachment to itself', !!dock().querySelector('[data-subject="2-8812"]') && !dock().querySelector('[data-attached]') && /^room:ASHFALL 2-8812\*/.test(to(dock())));
  w.Shell.talk('2-8812'); await settle(w, 250);
  check('the planet’s own message icon offers the same places', !!dock().querySelector('[data-subject="2-8812"]') && /^room:ASHFALL 2-8812\* owner:KESTREL guild:/.test(to(dock())), to(dock()));
  check('none of that sent anything', sends() === n0 + 1 && !calls(w, 'matrix_dm').length && !calls(w, 'matrix_object_room_create').length);
  w.Shell.undock();

  /* in the window: the route, and switching conversation from the list */
  w.Shell.state.room = 'comms';
  await go(w, '#comms/about/4-4/1-61'); await settle(w, 250);
  const ws = d.getElementById('workspace');
  check('the route opens with the owner named, attached', /TERN/.test(ws.querySelector('[data-head]').textContent) && !!ws.querySelector('[data-attached="4-4"]') && to(ws) === 'owner:TERN* guild:#ORBITAL HYDRO', to(ws));
  await click(w, ws.querySelector('[data-room="' + rid('cluster') + '"]'), 250);
  check('switching conversation from the list keeps the attachment (M2)', w.location.hash === room('cluster') && d.querySelector('#workspace [data-attached="4-4"]').textContent === 'NORTH RING', w.location.hash);
  await click(w, d.querySelector('#workspace [data-to] [data-dest="guild"]'), 250);
  check('and the TO line still takes it to the guild’s room', w.location.hash === room('guild') && !!d.querySelector('#workspace [data-attached="4-4"]') && /guild:#ORBITAL HYDRO\*/.test(to(d.getElementById('workspace'))), w.location.hash + ' | ' + to(d.getElementById('workspace')));
  check('still nothing sent', sends() === n0 + 1);
  /* a thread's line is its own: what is carried does not land in a reply */
  await click(w, d.querySelector('#workspace [data-attached="4-4"] [aria-label="Remove 4-4"]'));
  await go(w, room('cluster')); await settle(w, 200);
  check('taken off in the window, it is gone from the next conversation too', !d.querySelector('#workspace [data-attached]'));
}
/* ── An invitation to a guild, in a conversation (invites.js) ─────────────── */
{
  const now = Date.now(), T0 = { id: '1-61', name: 'Tern' }, me = { id: '1-194', name: 'Marrow' };
  const m = (id, who, body, ago, invite) => ({ event_id: id, sender: '@' + who.id + ':' + HS, sender_name: who.name, sender_tag: 'OH', body, kind: 'text', self: who.id === '1-194', admin: false, ts: now - ago * 60000, player_id: who.id, invite });
  const offer = (guild, to) => ({ v: 1, kind: 'offer', guild, to, ends: now + 6 * 86400000, rank: 1, rights: ['admin'] });   /* what a message claims is never what is shown */
  const open2 = async (messages, prep, fix = {}) => {
    const w = await open({ hash: '#comms/identity', fix: Object.assign({ matrix_timeline: a => ({ room: null, messages, seen: null }) }, fix) });
    if (prep) prep(w.__INVITES__);
    await go(w, room('tern')); await settle(w, 120);
    return w;
  };
  const card = w => w.document.querySelector('#workspace [data-card="invite"]'), words = w => (card(w) ? card(w).textContent.replace(/\s+/g, ' ') : '');
  const btn = (w, label) => [...w.document.querySelectorAll('#workspace [data-card="invite"] a.sui-screen-btn')].find(b => b.textContent === label);
  const float = w => { const f = w.document.querySelector('.sx-ticket'); return f ? f.closest('.sx-float').textContent.replace(/\s+/g, ' ') : ''; };
  const fbtn = (w, label) => [...w.document.querySelectorAll('.sx-float a.sui-screen-btn')].find(b => b.textContent === label);
  const radios = w => [...w.document.querySelectorAll('.sx-float input[type=radio]')], its = [m('$ho1', T0, 'Invitation · Slipway 0-15 · rank 1', 4, offer('0-15', '1-194'))];

  let w = await open2(its);
  check('invited: the rank and what you may do first, then whose guild it stays, as the app read it', /^INVITATIONSLIPWAY0-15OFFEREDYOU COME IN ATRANK 5YOU MAY DOMEMBERS · TOKEN · TREASURYOWNERTERN · STAYSMEMBERS9ENDS6 D/.test(words(w)) && !/ADMIN|RANK 1\b/.test(words(w)) && !!btn(w, 'JOIN') && !!btn(w, 'DECLINE'), words(w));
  check('an invitation\'s own words are not drawn beside its card', !/Invitation ·/.test(text(w)));
  await click(w, btn(w, 'JOIN'), 80);
  check('join: which account, a new one first; your own guild does not change', /JOIN SLIPWAY/.test(float(w)) && /A NEW ACCOUNT/.test(float(w)) && /MARROW · 1-194/.test(float(w)) && radios(w)[0].checked && /YOUR GUILDUNCHANGED/.test(float(w)) && /HELD BYYOU/.test(float(w)) && !calls(w, 'mcp_invite_accept').length, float(w));
  type(w, w.document.querySelector('.sx-float input[aria-label="Label"]'), 'slipkeeper');
  await click(w, fbtn(w, 'JOIN'), 80);
  check('join: for that invitation, with a new account under that label', JSON.stringify(last(w, 'mcp_invite_accept').args) === '{"id":"$ho1","own":false,"label":"slipkeeper"}');
  await click(w, fbtn(w, 'DONE'), 200);
  check('joining: the card says so, with nothing to press', /JOININGYOUR ACCOUNTJOININGRANK5/.test(words(w)) && !btn(w, 'JOIN'), words(w));

  w = await open2(its); await click(w, btn(w, 'JOIN'), 80); radios(w)[1].click(); await settle(w, 60);
  check('join with your own: the guild you leave, the rank you lose and your power are said first', /YOU LEAVEORBITAL HYDRO/.test(float(w)) && /YOUR RANK THERE4 · LOST/.test(float(w)) && /YOUR POWER166W → 1\.4W/.test(float(w)) && !w.document.querySelector('.sx-float input[aria-label="Label"]'), float(w));
  await click(w, fbtn(w, 'JOIN'), 80);
  check('…and signed with your own account', JSON.stringify(last(w, 'mcp_invite_accept').args) === '{"id":"$ho1","own":true,"label":null}');
  w = await open2(its, H => { H.offers.$ho1.own = { ok: false, why: 'you own 0-1' }; }); await click(w, btn(w, 'JOIN'), 80);
  check('join: your own account that cannot is shut, with why', radios(w)[1].disabled && /YOU OWN 0-1/.test(float(w)) && radios(w)[0].checked, float(w));
  w = await open2(its, null, { mcp_invite_accept: () => { throw 'that invitation is not open'; } }); await click(w, btn(w, 'JOIN'), 80); await click(w, fbtn(w, 'JOIN'), 80);
  check('join refused stays on the ticket', /THAT INVITATION IS NOT OPEN/.test(float(w)) && !!fbtn(w, 'JOIN'));
  w = await open2(its); await click(w, btn(w, 'DECLINE'), 200);
  check('declined: told, and the card ends with nothing to press', last(w, 'mcp_invite_decline').args.id === '$ho1' && /DECLINED/.test(words(w)) && !btn(w, 'JOIN') && !btn(w, 'DECLINE'), words(w));

  w = await open2([m('$strange', T0, 'x', 4, offer('0-15', '1-88'))]);
  check('an invitation this app does not know (to somebody else) has nothing to press', /NOT YOURS/.test(words(w)) && !card(w).querySelector('a.sui-screen-btn'), words(w));

  const mine = o => H => { H.offers.$mine = H.view(Object.assign({ id: '$mine', guild: '0-16', guild_name: 'North Ring', mine: true, local: true, from: '1-194', from_name: 'Marrow', to: '1-61', to_name: 'Tern', rights: ['members', 'join_rules'], owner: '1-5124', owner_name: 'ashfall-ops', own: null }, o)); }, sent = [m('$mine', me, 'x', 4, offer('0-16', '1-61'))];
  w = await open2(sent, mine({}));
  check('yours, waiting: to whom, at what rank, until when; only WITHDRAW', /NORTH RING0-16WAITINGTOTERNRANK5MAY DOMEMBERS · JOIN RULESENDS6 D/.test(words(w)) && !!btn(w, 'WITHDRAW') && !btn(w, 'JOIN'), words(w));
  await click(w, btn(w, 'WITHDRAW'), 200); check('yours, withdrawn', last(w, 'mcp_invite_withdraw').args.id === '$mine' && /WITHDRAWN/.test(words(w)));
  w = await open2(sent.concat(m('$a', T0, 'Invitation accepted · North Ring', 2, { v: 1, kind: 'accept', offer: '$mine', claim: {} })), mine({ state: 'accepted', new_account: true, player: '1-5410' }));
  check('yours, in but not yet at its rank: what is still to come, and no taking it back', /JOININGTOTERNJOINS AS1-5410RANK5.*NEXTRANK AND RIGHTS/.test(words(w)) && !btn(w, 'WITHDRAW'), words(w));
  check('an answer is one quiet line', /INVITATION ACCEPTED ·/.test(text(w)) && !/Invitation accepted/.test(text(w)));
  w = await open2(sent, mine({ state: 'stuck', error: 'the entry station is full' })); await click(w, btn(w, 'RETRY'), 200);
  check('yours, stuck: RETRY by its id; then the same card says who joined, with the way to change it', last(w, 'mcp_invite_admit').args.id === '$mine' && /JOINEDJOINED ASTERN · 1-5410RANK5/.test(words(w)) && (() => { const a = [...card(w).querySelectorAll('a')].find(x => x.textContent === 'CHANGE'); if (!a) return false; const seen = []; const was = w.Shell.open; w.Shell.open = (...x) => { seen.push(x); }; a.click(); w.Shell.open = was; return seen.length === 1 && seen[0][0] === '1-5410' && seen[0][1] === 'guild'; })(), words(w));
  for (const st of ['withdrawn', 'expired']) {
    w = await open2(its, H => { H.offers.$ho1.state = st; });
    check('an invitation ' + st + ' says so and has nothing to press', words(w).includes(st.toUpperCase()) && !card(w).querySelector('a.sui-screen-btn'), words(w));
  }
  const N = w.ConsoleMenu.needRoute;
  check('needs you: an invitation opens the conversation; one with none, the guild\'s members', N({ kind: 'invite', plan: { args: { guild_id: '0-15', player_id: '1-61' } } }) === 'comms/dm/1-61' && N({ kind: 'invite', plan: { args: { guild_id: '0-16' } } }) === 'guild/members/0-16');
}

/* ── E (app round 5): what a message lets you sign, in place ─────────────────────────────────────────────────── */
{
  const profile = a => ({ entity: { Player: { id: a.player, substationId: a.player === '1-61' ? '4-4' : '4-1', guildId: a.player === '1-1204' ? '0-2' : '0-1' } } });
  const fix = {
    mcp_player_profile: profile,
    mcp_grid_preview: a => ({ ok: true, review_key: 'a'.repeat(64), effect: { station: { share_mw: 2880000, share_after_mw: 9200000 }, source: { spare_mw: 25e9, spare_after_mw: 24.9e9 } }, problems: [] }),
    mcp_grid_act: () => ({ ok: true }),
    mcp_ticket_preview: a => ({ act: a.act, effect: [], signs_words: 'YOU · ONCE', signs_as: { id: '1-194', words: 'MARROW · 1-194' } }),
    mcp_ticket_sign: () => ({ ok: true, result: { words: 'SENT 200 α TO SABLE' } }),
    mcp_roster: { rows: [{ player_id: '1-194', role: 'primary' }] }, mcp_profiles_get: { profiles: [], assignments: [] },
    terminal_guild_admin_preview: a => ({ ok: true, guild_id: a.guildId, action: a.action, signed_as: { player_id: '1-194' }, impact: { substation: '4-1', share_now_mw: 5000, share_after_mw: 4998 }, problems: [], warnings: [] }),
    terminal_guild_admin: () => ({ ok: true, tx: 'ABC' }),
    terminal_agreements: { bought: [{ id: '11-412', provider_id: '10-88', owner: '1-194', counterparty: '1-1204', capacity: 500000, start_block: 2612000, end_block: 2612466, blocks_remaining: 466, active: true, allocation_id: '6-412' }], sold: [] },
    terminal_agreement_terms: a => ({ id: a.agreementId, owner: '1-194', capacity: '500000', rate: '1', denom: 'ualpha', end_block: '2612466' }),
    terminal_extend_agreement: () => ({ state: 'confirmed' }),
    terminal_change_agreement: () => ({ state: 'confirmed' }),
    terminal_providers: { ok: true, owner: '1-194', providers: [{ id: '10-91', owner: '1-194', access: 'guildMarket' }] },
    mcp_chain_act_preview: a => ({ ok: true, act: a.act, title: 'Rights', verb: 'SET', rows: [['RIGHTS', 'RENT FROM THIS OFFER']], problems: [], warnings: [], review_key: 'b'.repeat(64) }),
    mcp_chain_act_sign: () => ({ ok: true, tx: 'TX1234567890' }),
  };
  const fl = w => [...w.document.querySelectorAll('.sx-float')];
  /* The person card: Tern is short of power, so ADD POWER leads, then SEND; INVITE only for someone outside your guild. */
  const w = await open({ hash: room('tern'), fix }); await settle(w, 120);
  const dos = w.document.querySelector('[data-do="1-61"]');
  check('E: the person card leads with ADD POWER when they are short of it, then SEND; their page is OPEN TERN', !!dos && /SHORT OF POWER/.test(dos.textContent) && [...dos.querySelectorAll('a.sui-screen-btn')].map(a => a.textContent).join('|') === 'ADD POWER|SEND' && !!act(w.document, 'OPEN TERN') && !/DOSSIER/.test(text(w)), dos && dos.textContent);
  await click(w, act(dos, 'ADD POWER'), 150);
  let tk = fl(w).at(-1);
  type(w, tk.querySelector('input'), '6.4 KW'); await settle(w, 80);
  const gp = last(w, 'mcp_grid_preview').args;
  check('E: ADD POWER is the allocation from your spare to their station, previewed as typed', /ADD POWER FOR TERN/.test(tk.textContent) && /TOSTATION 4-4/.test(tk.textContent) && gp.act === 'allocate' && gp.args.source === '1-194' && gp.args.to === '4-4' && gp.args.power_mw === 6400000 && /EACH THERE/.test(tk.textContent) && w.location.hash === room('tern'), tk.textContent + JSON.stringify(gp));
  await click(w, act(tk, 'ALLOCATE'), 120);
  check('E: …and signs it, connected in the same act', last(w, 'mcp_grid_act').args.act === 'allocate' && /POWER ADDED/.test(fl(w).at(-1).textContent));
  await click(w, act(fl(w).at(-1), 'DONE'));
  await click(w, act(w.document.querySelector('[data-do="1-61"]'), 'SEND'), 120);
  tk = fl(w).at(-1);
  check('E: SEND on the person card is a ticket over the conversation, from you or the treasury', /SEND TO TERN/.test(tk.textContent) && /FROM/.test(tk.textContent) && !!act(tk, 'TREASURY') && /CANNOT BE TAKEN BACK/.test(tk.textContent), tk.textContent);
  await click(w, act(tk, 'CANCEL'));
  /* A person in another guild: INVITE. */
  const wS = await open({ hash: room('sable'), fix }); await settle(wS, 150);
  const sDo = wS.document.querySelector('[data-do="1-1204"]');
  check('E: someone outside your guild can be invited from their card', !!sDo && !!act(sDo, 'INVITE') && !/ADD POWER/.test(sDo.textContent), sDo && sDo.textContent);
  await click(wS, act(sDo, 'INVITE'), 150);
  tk = fl(wS).at(-1);
  check('E: INVITE names who, where they land, that they pay nothing', /INVITE SABLE/.test(tk.textContent) && /LANDS ON4-1/.test(tk.textContent) && /THEY PAYNOTHING/.test(tk.textContent) && last(wS, 'terminal_guild_admin_preview').args.action === 'invite' && last(wS, 'terminal_guild_admin_preview').args.args.player === '1-1204', tk.textContent);
  await click(wS, act(tk, 'INVITE'), 120);
  check('E: …signed as you for your guild', last(wS, 'terminal_guild_admin').args.action === 'invite' && last(wS, 'terminal_guild_admin').args.guildId === '0-1');
  await click(wS, act(fl(wS).at(-1), 'DONE')); await settle(wS, 400);
  /* The deal card lives on after RENT: 10-88 is rented, so the card is the rental with RENEW · SET POWER · END. */
  const rental = wS.document.querySelector('[data-rental="11-412"]');
  check('E: a rented offer\'s card becomes the rental: power arrived, ends in, RENEW · SET POWER · END', !!rental && /RENTED/.test(rental.textContent) && /500W ARRIVED/.test(rental.textContent) && /RENTAL11-412 · FOR YOU/.test(rental.textContent) && /ENDS IN41 MIN/.test(rental.textContent) && ['END', 'SET POWER', 'RENEW'].every(v => act(rental, v)), rental && rental.textContent);
  await click(wS, act(rental, 'RENEW'), 150);
  tk = fl(wS).at(-1);
  check('E: RENEW from the message: blocks added, the new end, the cost, the term limit', /RENEW RENTAL 11-412/.test(tk.textContent) && /ADD BLOCKS/.test(tk.textContent) && /COSTS500/.test(tk.textContent) && /TERM LIMIT1,000 BLOCKS · TOO LONG/.test(tk.textContent), tk.textContent);
  type(wS, tk.querySelector('input'), '400'); await settle(wS, 40);
  check('E: …the term limit is checked as typed', /TERM LIMIT1,000 BLOCKS · FITS/.test(tk.textContent), tk.textContent);
  await click(wS, act(tk, 'RENEW'), 150);
  check('E: …and signs the renewal on the terms read', last(wS, 'terminal_extend_agreement').args.endBlock === '2612866', JSON.stringify(last(wS, 'terminal_extend_agreement')));
  await click(wS, act(fl(wS).at(-1), 'DONE'), 400);
  const rental2 = wS.document.querySelector('[data-rental="11-412"]');
  await click(wS, act(rental2, 'SET POWER'), 150);
  tk = fl(wS).at(-1);
  type(wS, tk.querySelector('input'), '800 W'); await settle(wS, 40);
  check('E: SET POWER: more than now is shut when the term would fall under the offer\'s minimum', /THE TERM WOULD FALL UNDER THE OFFER'S 100 BLOCKS/.test(tk.textContent) === false && /RUNS SHORTER/.test(tk.textContent), tk.textContent);
  type(wS, tk.querySelector('input'), '250 W'); await settle(wS, 40);
  await click(wS, act(tk, 'SET POWER'), 150);
  check('E: …less power runs longer, signed as a capacity change', last(wS, 'terminal_change_agreement').args.action === 'capacity' && last(wS, 'terminal_change_agreement').args.value === '250000');
  await click(wS, act(fl(wS).at(-1), 'DONE'), 400);
  await click(wS, act(wS.document.querySelector('[data-rental="11-412"]'), 'END'), 150);
  tk = fl(wS).at(-1);
  check('E: END names the power you lose and the allocation that goes with it', /END RENTAL 11-412/.test(tk.textContent) && /YOU LOSE500W/.test(tk.textContent) && /ENDS WITH ITALLOCATION 6-412/.test(tk.textContent), tk.textContent);
  await click(wS, act(tk, 'END RENTAL'), 150);
  check('E: …and closes it', last(wS, 'terminal_change_agreement').args.action === 'close');
  await click(wS, act(fl(wS).at(-1), 'DONE'), 120);
  /* The rent ticket says it signs twice and where the power arrives. */
  const wR = await open({ hash: room('sable'), fix: Object.assign({}, fix, { terminal_agreements: { bought: [], sold: [] } }) }); await settle(wR, 150);
  await click(wR, act(wR.document.querySelector('[data-card="deal"]'), 'RENT'));
  check('E: renting from a message lands it: two signatures, rent then connect, and where the power arrives', /SIGNSTWICE: RENT, THEN CONNECT/.test(fl(wR).at(-1).textContent) && /THEN100W ARRIVES AT 4-1/.test(fl(wR).at(-1).textContent), fl(wR).at(-1).textContent);
  /* The seller's guild-only offer in a conversation with another player: LET <NAME> RENT. */
  const R = wR.__MSG__.REFS, mineGuildOnly = Object.assign({}, R['10-91'], { owner: { id: '1-194', name: 'Marrow', tag: 'OH', pfp_attrs: null } });
  const wG = await open({ hash: room('sable'), fix: Object.assign({}, fix, { matrix_refs: a => ({ refs: a.ids.map(id => (id === '10-91' ? mineGuildOnly : R[id])).filter(Boolean) }) }) }); await settle(wG, 150);
  const shut = [...wG.document.querySelectorAll('[data-card="deal"]')].find(c => c.querySelector('[data-let-rent]'));
  check('E: the seller sees LET SABLE RENT on their guild-only offer', !!shut && /WHO MAY RENTGUILD ONLY/.test(shut.textContent) && act(shut, 'LET SABLE RENT').dataset.letRent === '1-1204', shut && shut.textContent);
  await click(wG, act(shut, 'LET SABLE RENT'), 150);
  tk = fl(wG).at(-1);
  const cp = last(wG, 'mcp_chain_act_preview').args;
  check('E: …its ticket: who, what they may do, everyone else still shut; the rent right on that offer', /LET SABLE RENT/.test(tk.textContent) && /EVERYONE ELSESTILL GUILD ONLY/.test(tk.textContent) && cp.act === 'object_grant_rights' && cp.args.object === '10-91' && cp.args.player === '1-1204' && cp.args.permissions === '262144', tk.textContent + JSON.stringify(cp));
  await click(wG, act(tk, 'LET SABLE RENT'), 150);
  check('E: …signed exactly as reviewed', last(wG, 'mcp_chain_act_sign').args.reviewed === 'b'.repeat(64));
  await click(wG, act(fl(wG).at(-1), 'DONE'));
  /* Attach: a deal they can sign — your offers, a rank your guild sells, an amount of Alpha. */
  type(wG, line(wG), '#'); await settle(wG, 200);
  const pick = wG.document.querySelector('[data-open="attach"]');
  check('E: the attach picker offers A DEAL THEY CAN SIGN: your offer, a rank for sale, an amount of Alpha', /A DEAL THEY CAN SIGN/.test(pick.textContent) && [...pick.querySelectorAll('[data-pick="10-91"]')].some(a => a.textContent.includes('OFFER')) && !!pick.querySelector('[data-deal="alpha"]'), pick.textContent);
  await click(wG, pick.querySelector('[data-deal="alpha"]'));
  const payRow = wG.document.querySelector('[data-pay]');
  check('E: an amount rides the line until SEND signs it', !!payRow && /ATTACH · ALPHA/.test(payRow.textContent));
  type(wG, payRow.querySelector('input'), '200'); type(wG, line(wG), 'for the tanks');
  const sent = calls(wG, 'matrix_send').length;
  key(wG, line(wG), 'Enter'); await settle(wG, 150);
  tk = fl(wG).at(-1);
  check('E: SEND with Alpha attached opens the send ticket first; nothing is posted yet', /SEND TO SABLE/.test(tk.textContent) && calls(wG, 'matrix_send').length === sent && tk.querySelector('input').value === '200', tk.textContent);
  await settle(wG, 120);
  await click(wG, act(tk, 'SEND'), 200);
  const tsign = last(wG, 'mcp_ticket_sign');
  await click(wG, act(fl(wG).at(-1), 'DONE'), 200);
  const posted = calls(wG, 'matrix_send').slice(sent);
  check('E: …PlayerSend signs, then the line goes', !!tsign && tsign.args.act === 'send' && tsign.args.args.to[0].player === '1-1204' && tsign.args.args.to[0].amount === 200000000 && posted.length === 1 && /for the tanks/.test(JSON.stringify(posted[0].args)) && !wG.document.querySelector('[data-pay]'), JSON.stringify(tsign && tsign.args) + JSON.stringify(posted.map(c => c.args)));
  /* A guild named in a message: BUY RANK from its card. */
  const N = w.ConsoleMenu && w.ConsoleMenu.needRoute;
  check('E: no DOSSIER word is left in Messages', !/DOSSIER/.test(readFileSync(new URL('../../frontend/console/room-messages.js', import.meta.url), 'utf8').replace(/dataset\.dossier|data-dossier|Shell\.dossier|\.dossier\b/g, '')));
}

/* ── G1: an ask for power (Energy ▸ ASK THE GUILD) lands as a card; ADD POWER for whoever may add power ── */
{
  const KEY = 'e'.repeat(64);
  const grid = { mcp_grid_preview: a => ({ ok: true, review_key: KEY, problems: [], effect: { station: { share_mw: 5000, share_after_mw: 15000 }, source: { spare_mw: 90000000000, spare_after_mw: 36000000000 } } }), mcp_grid_act: a => ({ ok: true }) };
  const w = await open({ hash: room('ash'), extra: ['frontend/console/needs.js'], fix: grid }), d = w.document;
  await settle(w, 120);
  const card = d.querySelector('[data-event="$ask1"] [data-card="power_ask"]'), old = d.querySelector('[data-event="$ask0"] [data-card="power_ask"]');
  const ct = card ? card.textContent : '';
  check('G1 messages: the ask is its card: asks for power, what is needed, how short, the station', !!card && /ASKS FOR POWER/.test(ct) && /NEEDS10\.0KW/.test(ct) && /SHORT BY20W/.test(ct) && /STATION4-3/.test(ct), ct);
  check('G1 messages: the card stands for the words: the body is not drawn as well', !/asks the guild for power/.test(d.querySelector('[data-event="$ask1"]').textContent) && !d.querySelector('[data-event="$ask1"] [data-ref="4-3"]'), d.querySelector('[data-event="$ask1"]').textContent);
  check('G1 messages: where this player may add power (the ask is in their Needs you), the card carries ADD POWER', !!act(card, 'ADD POWER') && calls(w, 'mcp_power_ask_state').length >= 1);
  check('G1 messages: an ask already answered says ANSWERED and offers nothing', !!old && /ANSWERED/.test(old.textContent) && !act(old, 'ADD POWER'), old && old.textContent);
  const ev = [...d.querySelectorAll('#workspace [data-kind="event"]')].map(x => x.textContent).find(x => /POWER ADDED/.test(x)) || '';
  check('G1 messages: the answer is a line: power added for whom, by whom', /^POWER ADDED FOR ILEX BY TERN · \d\d:\d\d$/.test(ev), ev);
  await click(w, act(card, 'ADD POWER'), 150);
  const tk = [...d.querySelectorAll('.sx-float')].at(-1), tt = tk ? tk.textContent.replace(/\s+/g, ' ') : '', pv = calls(w, 'mcp_grid_preview').at(-1);
  check('G1 messages: ADD POWER opens the same prefilled ticket: who asked and when, to their station, sized on what lifts everyone there', /ADD POWER FOR LARCH/.test(tt) && /ASKED ?ASK THE GUILD · 1 MIN AGO/.test(tt) && /NEEDS ?10\.0KW · SHORT 20W/.test(tt) && /TO ?STATION 4-3/.test(tt) && !!pv && pv.args.act === 'allocate' && pv.args.args.to === '4-3' && pv.args.args.power_mw === 53911111112, tt + ' ' + JSON.stringify(pv && pv.args));
  await click(w, act(tk, 'ALLOCATE'), 200);
  const done_ = calls(w, 'mcp_power_ask_done').at(-1);
  check('G1 messages: once power is added the ask is closed for everyone: the follow-up names the ask', calls(w, 'mcp_grid_act').length === 1 && !!done_ && done_.args.eventId === '$ask1' && /POWER ADDED/.test(tk.textContent), JSON.stringify(done_) + tk.textContent);

  const w2 = await open({ hash: room('ash'), extra: ['frontend/console/needs.js'], fix: { ...grid, mcp_power_ask_state: { mine: null, answerable: [] } } });
  await settle(w2, 120);
  check('G1 messages: where this player may not add power, the card offers nothing', !act(w2.document.querySelector('[data-event="$ask1"] [data-card="power_ask"]'), 'ADD POWER'));
  const w3 = await open({ hash: room('ash'), extra: ['frontend/console/needs.js'], fix: { ...grid, mcp_power_ask_done: () => { throw new Error('Comms is not connected — open Comms to sign in'); } } });
  await settle(w3, 120);
  await click(w3, act(w3.document.querySelector('[data-event="$ask1"] [data-card="power_ask"]'), 'ADD POWER'), 150);
  const tk3 = [...w3.document.querySelectorAll('.sx-float')].at(-1);
  await click(w3, act(tk3, 'ALLOCATE'), 200);
  check('G1 messages: the power is added even when the follow-up cannot go, and it says the ask is still open', /POWER ADDED · ASK STILL OPEN: COMMS IS NOT CONNECTED/.test(tk3.textContent), tk3.textContent);
  check('G1 messages: no markup from strings in the card', !/innerHTML|outerHTML|insertAdjacentHTML/.test(readFileSync(new URL('../../frontend/console/room-messages.js', import.meta.url), 'utf8')));
}

done();
