// Messages: the icon's count, the inbox, the conversation, the dock, people, search, identity.
// The conversations are drawn in the Messages window (frontend/console/messages.html): this suite boots that page.
// The window's own frame (rail, list, head, context, doors) is sx-messages-window; the cards inside a conversation
// are sx-chat-cards.
import { readFileSync } from 'node:fs';
import { JSDOM } from './node_modules/jsdom/lib/api.js';
import { text, calls, go, settle, check, done } from './_sx.mjs';

const HS = 'matrix.oh.test', ME = '@1-194:' + HS, rid = n => '!' + n + ':' + HS, enc = encodeURIComponent;
const readRepo = p => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const PAGE = readRepo('frontend/console/messages.html');
const SCRIPTS = [...PAGE.matchAll(/<script src="([^"]+)"/g)].map(m => m[1]).map(s => (s.startsWith('../') ? 'frontend/' + s.slice(3) : 'frontend/console/' + s));
async function open({ hash = '#comms', fix = {}, extra = [] } = {}) {
  const dom = new JSDOM('<!doctype html><body class="sui-theme-player" data-window="messages"><div id="sx-root"></div></body>', { url: 'https://app.test/console/messages.html' + hash, runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  w.eval(readRepo('scripts/console-fixtures/_base.js'));
  w.eval(readRepo('scripts/console-fixtures/messages.js'));
  /* (No live raid unless a check brings one: C · Focus opens on the guild's room while a raid is on you, and this suite
     is about the conversations — sx-messages-window holds the raid-first opening.) */
  w.__BASE_RAIDS__ = w.__FIX__.mcp_raids;
  Object.assign(w.__FIX__, { mcp_raids: { raids: [] } }, fix);
  for (const f of SCRIPTS.concat((extra || []).filter(x => !SCRIPTS.includes(x)))) w.eval(readRepo(f));
  w.document.dispatchEvent(new w.Event('DOMContentLoaded'));
  await settle(w, 60);
  return w;
}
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
  /* (C · Focus: a cold open lands in the guild's own room — sx-messages-focus holds it; this suite opens the DM that named you.) */
  const w = await open({ hash: room('tern') }), d = w.document;
  const words = n => (n ? n.textContent.replace(/\s+/g, ' ').trim() : ''), row = n => d.querySelector('.mw-list [data-room="' + rid(n) + '"]');
  const cats = () => [...d.querySelectorAll('.mw-list [data-cat]')].map(c => c.dataset.cat).join(' ');
  check('the guild\'s door on the rail carries its rooms\' unread, without machine traffic', words(d.querySelector('.mw-guilds [data-rail="guild"]')) === 'OH8', words(d.querySelector('.mw-guilds')));
  check('the window draws no Console tabs (people, search and identity are its routes)', !d.querySelector('.sui-screen-nav-item'));
  const t = text(w);
  check('the conversation that named you opens; C · Focus: the guild\'s channels stay in the list beside it', row('tern').getAttribute('aria-current') === 'true' && /Can you cover Dockside\?/.test(t) && cats() === 'guild:rooms guild:objects guild:direct guild:invited', cats());
  check('reading a conversation clears its mark in the list', words(row('tern')) === 'TERN', words(row('tern')));
  check('opening a conversation marks it read', last(w, 'matrix_mark_read') && last(w, 'matrix_mark_read').args.eventId === '$d2' && last(w, 'matrix_mark_read').args.expectedActor === ME);

  await go(w, room('guild'));
  const g = text(w), lt = words(d.querySelector('.mw-list'));
  check('the list groups conversations (C · Focus: fixed groups, fixed order)', cats() === 'guild:rooms guild:objects guild:direct guild:invited', cats());
  check('the list names rooms (their # the lead) and people', /# ?ORBITAL HYDRO/.test(lt) && /ASHFALL/.test(lt) && /TERN/.test(lt) && /# ?WAR ROOM/.test(lt), lt);
  check('machine rooms are not listed', !/WORK BUS/.test(lt));
  check('unread rooms carry their count', /^# ?CLUSTER ?6$/.test(words(row('cluster'))), words(row('cluster')));
  check('the room is named with its topic and its acts (r3 A3: how many are here once presence is known; C · Focus: PING · PEOPLE N · MORE)', /^#ORBITAL HYDRO ?GUILD CHANNEL · (5,078 MEMBERS|4 HERE) ?PING ?PEOPLE ?(4|5,078) ?MORE$/.test(words(d.querySelector('.mw-head'))), words(d.querySelector('.mw-head')));
  check('messages are drawn with who said them', /TERNOH/.test(g) && /North Ring is full/.test(g) && /Two starfighters on station/.test(g));
  check('a run from one sender is collapsed under one name', d.querySelector('[data-event="$g1b"]').textContent === 'Water fleets only.');
  check('C · Focus: your own message says your name, once (teal), never YOU as well', /^MARROW\d\d:\d\d/.test(d.querySelector('[data-event="$g3"]').textContent) && !/YOU/.test(d.querySelector('[data-event="$g3"] .ms-head').textContent), d.querySelector('[data-event="$g3"]').textContent);
  /* (Two day dividers whatever the hour: just after midnight the older day reads as a date and the newer as YESTERDAY.) */
  check('days and the unread line divide the room', new Set(g.match(/TODAY|YESTERDAY|(?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC) \d{1,2}(?!\d)/g) || []).size >= 2 && /NEW · 2/.test(g), g.slice(0, 400));
  check('a reply quotes what it answers', /TERN North Ring is full\./.test(d.querySelector('[data-event="$g2"]').textContent));
  check('thread replies are counted on their root, not drawn in the room', /3 REPLIES/.test(d.querySelector('[data-event="$g2"]').textContent) && !d.querySelector('[data-event="$t1"]'));
  check('reactions show their counts', d.querySelector('[data-event="$g1"] .rx.sx-on').textContent === '3' && d.querySelectorAll('[data-event="$g1"] .rx').length === 3);
  check('an object named in a message unfurls as a row under it', /ASHFALL 2-8812PLANET ·\sRAIDED ·\sSHIELD 62WATCH/.test(d.querySelector('[data-event="$g1"] [data-ref="2-8812"]').textContent), d.querySelector('[data-event="$g1"]').textContent);
  check('a message body is never markup', ![...d.querySelectorAll('[data-event="$g5"] img, [data-event="$g5"] b')].some(n => !n.closest('.pp')) && /<img src=x onerror=alert\(1\)> <b>bold<\/b>/.test(d.querySelector('[data-event="$g5"]').textContent));
  check('an edited message says so', /EDITED/.test(d.querySelector('[data-event="$g5"]').textContent));
  check('a removed message leaves a line', /MESSAGE REMOVED/.test(d.querySelector('[data-event="$g6"]').textContent));
  check('a ping lands as its card', /NEED POWER/.test(d.querySelector('[data-card="ping"]').textContent) && /NORTH RING/.test(d.querySelector('[data-card="ping"]').textContent) && /use Dockside/.test(d.querySelector('[data-card="ping"]').textContent));
  check('a channel never says who has seen your last message', !/SEEN BY/.test(g));
  check('the side column reads who is here and what is pinned', /HERE · 4/.test(g) && /PINNED · 1/.test(g), g.slice(-300));
  check('images wait to be asked for', ![...d.querySelectorAll('[data-event="$g7"] img')].some(n => !n.closest('.pp')) && !calls(w, 'matrix_media').length);
  await click(w, act(d.querySelector('[data-event="$g7"]'), 'SHOW'));
  check('an image only ever comes from the desktop app as data', last(w, 'matrix_media').args.mxc === 'mxc://' + HS + '/shield' && [...d.querySelectorAll('[data-event="$g7"] img')].find(n => !n.closest('.pp')).src.startsWith('data:image/png'));

  /* the more menu of an object row */
  await click(w, d.querySelector('[data-ref="2-8812"] [aria-label^="More for ASHFALL"]'));
  const more = d.querySelector('[data-ref="2-8812"]').textContent;
  check('the more menu holds the readings and the other verbs', /SHIELD62/.test(more) && /COPY ID/.test(more) && /OPEN ASHFALL/.test(more) && /ROOM/.test(more) && !/DOSSIER/.test(more) && !/ITS ROOM/.test(more) && /PING ABOUT IT/.test(more), more);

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
  check('a failed send stays on screen in the backend\'s words', /Second try\./.test(text(w)) && /NOT SENT · COMMS IS NOT CONNECTED/.test(text(w)) && !!act(d, 'RETRY'));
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
  /* B (chat round 2): "/" opens the command palette above the line. */
  type(w, line(w), '/'); await settle(w, 120);
  const pal = () => d.querySelector('#workspace .ms-pal'), palCmds = () => [...pal().querySelectorAll('.ms-cmd')].map(a => a.dataset.cmd).join(' ');
  const groups = () => [...pal().querySelectorAll('.ms-cmd-group')].map(g => g.textContent).join(' '), picked = () => (pal().querySelector('.ms-cmd[aria-selected="true"]') || {}).dataset;
  check('B: "/" opens the palette, grouped (C · Focus: GAME first in the window) GAME · TALK · GO · ROOM · MODERATE; a row is the command, what it takes and a phrase of six words at most', !pal().hidden && groups() === 'GAME TALK GO ROOM MODERATE' && pal().querySelector('[data-cmd="/send"] .ms-cmd-arg').textContent === 'PLAYER AMOUNT' && [...pal().querySelectorAll('.ms-cmd-say')].every(x => x.textContent && x.textContent.split(' ').length <= 6), groups() + ' / ' + palCmds());
  check('B: …it is the slot above the line (the line itself is not touched), the field owns it as a list', pal().compareDocumentPosition(line(w)) & w.Node.DOCUMENT_POSITION_FOLLOWING && !pal().contains(line(w)) && pal().getAttribute('role') === 'listbox' && line(w).getAttribute('aria-controls') === pal().id && line(w).getAttribute('aria-expanded') === 'true');
  check('B: only what works here: the room\'s moderation (your power 100 here), pins (you may pin), no guild invite, guild kick or rally (no such right)', ['/kick', '/ban', '/pin', '/unpin', '/mute', '/leave', '/ping', '/power', '/me', '/send', '/raid', '/challenge'].every(c => palCmds().split(' ').includes(c)) && !['/invite', '/gkick', '/rally'].some(c => palCmds().split(' ').includes(c)), palCmds());
  type(w, line(w), '/p'); await settle(w, 30);
  check('B: typing filters it, in group order', palCmds() === '/ping /power /profile /pin' && picked().cmd === '/ping', palCmds());
  key(w, line(w), 'ArrowDown');
  check('B: ↓ walks it', picked().cmd === '/power' && line(w).getAttribute('aria-activedescendant') === pal().querySelector('[data-cmd="/power"]').id);
  key(w, line(w), 'Tab');
  check('B: Tab completes the one picked, and its row stays as the reminder of what it takes', line(w).value === '/power ' && palCmds() === '/power' && pal().classList.contains('ms-pal-one'), line(w).value + ' | ' + palCmds());
  type(w, line(w), '/j'); await settle(w, 30);
  check('B: a name a command also answers to finds it (/j is /join)', palCmds() === '/join');
  key(w, line(w), 'Escape');
  check('B: Escape puts the palette away and keeps the line', pal().hidden && line(w).value === '/j');
  type(w, line(w), '/wh'); key(w, line(w), 'Tab');
  check('tab completes a command (/whois is /profile now: one row, two names)', line(w).value === '/profile ');
  /* /help: the same list, in the timeline, for you alone. */
  const sent0 = calls(w, 'matrix_send').length;
  type(w, line(w), '/he'); await settle(w, 30); key(w, line(w), 'Enter'); await settle(w, 120);
  const help = d.querySelector('#workspace [data-help]');
  check('B /help: Enter on a command that takes nothing runs it; /help draws the grouped list as an only-you-see-this card (not one run-on line)', !!help && /ONLY YOU SEE THIS/.test(help.textContent) && [...help.querySelectorAll('.ms-cmd-group')].map(g => g.textContent).join(' ') === 'GAME TALK GO ROOM MODERATE KEYS' && /⌘K ?Find a room or a person/.test(help.textContent) && help.querySelectorAll('.ms-cmd').length >= 20 && !/ · \/join/.test(help.textContent) && calls(w, 'matrix_send').length === sent0 && line(w).value === '');
  await click(w, help.querySelector('[data-cmd="/dm"]'), 30);
  check('B /help: pressing a row puts the command on the line', line(w).value === '/dm ');
  await click(w, help.querySelector('[aria-label="Close the command list"]'), 30);
  check('B /help: and the card closes', !d.querySelector('#workspace [data-help]'));
  type(w, line(w), '');
  await say(w, line(w), '/profile zork');
  check('a command answers only to you, and sends nothing', /ONLY YOU SEE THIS/.test(text(w)) && /No player named zork\./.test(text(w)) && calls(w, 'matrix_send').length === sends);
  await say(w, line(w), '/nope');
  check('an unknown command is refused, not sent', /Unknown command \/nope/.test(text(w)) && calls(w, 'matrix_send').length === sends);
  key(w, line(w), 'ArrowUp');
  check('up recalls what you sent', line(w).value === '/nope');
  key(w, line(w), 'ArrowUp');
  check('and steps back through it', line(w).value === '/profile zork');
  type(w, line(w), 'te'); key(w, line(w), 'Tab');
  check('tab completes a name from the room', line(w).value === 'Tern ');
  type(w, line(w), '');

  /* B (chat round 2) Ping: a call-out picked by name, about a subject filled in, previewed as the card that lands. */
  w.__FIX__.mcp_raids = w.__BASE_RAIDS__; /* (the raids the app knows: one on yours) */
  await click(w, d.querySelector('.mw-head [aria-label="Ping"]'), 150);
  const pf = () => d.querySelector('[data-ping-form]'), tile = k => pf().querySelector('[data-ping-kind="' + k + '"]'), plan = () => words(pf().querySelector('[data-ping-send]'));
  check('B Ping: five call-outs above the line, each its icon and its word', [...pf().querySelectorAll('.ms-ping-tile')].map(x => x.textContent).join('|') === 'RAID WARNING|NEED POWER|CLUSTER CALL|TARGET|STATUS' && [...pf().querySelectorAll('.ms-ping-tile')].every(x => x.querySelector('.sui-icon')) && pf().compareDocumentPosition(line(w)) & w.Node.DOCUMENT_POSITION_FOLLOWING && !calls(w, 'matrix_ping_post').length);
  check('B Ping: a raid on yours (Oymop Major, in the raids the app knows) is the call-out already pressed, and its subject', tile('raid_warning').getAttribute('aria-checked') === 'true' && tile('raid_warning').classList.contains('sx-on') && /OYMOP MAJOR/.test(plan()), plan());
  check('B Ping: a call-out nothing can be about (no proof open) says so on its tile, as its accessible name; TARGET and STATUS stay open, to be picked', tile('cluster_call').getAttribute('aria-disabled') === 'true' && /no proof/.test(tile('cluster_call').getAttribute('aria-label')) && !tile('target').hasAttribute('aria-disabled') && !tile('status').hasAttribute('aria-disabled') && !tile('need_power').hasAttribute('aria-disabled'), ['cluster_call', 'target', 'status'].map(k => tile(k).getAttribute('aria-label')).join(' | '));
  const pv = pf().querySelector('.ms-ping-preview [data-card="ping"]');
  check('B Ping: the preview is the real ping card (ChatCards), closed and read-only, as it will land', !!pv && !pv.classList.contains('cc-open') && pv.hasAttribute('inert') && /RAID WARNING/.test(pv.textContent) && /OYMOP MAJOR/.test(pv.textContent), pv && pv.textContent);
  check('B Ping: under it, who hears it: TO #ORBITAL HYDRO · 5,078 MEMBERS', /^TO #ORBITAL HYDRO · 5,078 MEMBERS/.test(words(pf().querySelector('.ms-ping-facts'))), words(pf().querySelector('.ms-ping-facts')));
  check('B Ping: one button that says the whole plan', plan() === 'PING #ORBITAL HYDRO · RAID WARNING · OYMOP MAJOR', plan());
  key(w, tile('raid_warning'), '2'); await settle(w, 60);
  check('B Ping: 1–5 pick a call-out; NEED POWER is about you', tile('need_power').getAttribute('aria-checked') === 'true' && plan() === 'PING #ORBITAL HYDRO · NEED POWER · MARROW' && d.activeElement === tile('need_power'), plan());
  key(w, tile('need_power'), 'ArrowRight'); await settle(w, 200);
  const pk = () => pf() && pf().querySelector('[data-open="attach"]');
  check('B Ping: the arrows step over a call-out nothing can be about (CLUSTER CALL) to TARGET, which opens the object picker inside the panel, in the preview\'s place', tile('target').getAttribute('aria-checked') === 'true' && !!pk() && !pf().querySelector('.ms-ping-preview') && !pf().querySelector('[data-ping-send]'), [...pf().querySelectorAll('[aria-checked="true"]')].map(x => x.dataset.pingKind).join());
  const heads = [...pk().querySelectorAll('.sui-text-label.sui-text-hint')].map(x => x.textContent), picks = [...pk().querySelectorAll('[data-pick]')].map(a => a.dataset.pick);
  check('B Ping: TARGET\'s picker leads with raids and rivals (our raid on Ashfall; for the raid on a guild-mate, its raider Kestrel, never Tern\'s planet) before anything of yours', heads[0] === 'RAIDS AND RIVALS' && picks.indexOf('2-8812') > -1 && picks.indexOf('2-8812') < picks.indexOf('2-223') && !picks.includes('2-61') && picks.includes('1-88') && picks.indexOf('1-88') < picks.indexOf('2-223') && /PING ABOUT/.test(pk().textContent), heads.join('/') + ' · ' + picks.join(' '));
  check('B Ping (keys): a tile that opens the picker hands it the keys: its first row is focused', d.activeElement === pk().querySelector('[data-pick]'), d.activeElement && d.activeElement.outerHTML.slice(0, 80));
  check('B Ping: a picker row says the kind once', [...pk().querySelectorAll('[data-pick]')].every(a => !/ (\w+) \1 /.test(' ' + a.getAttribute('aria-label') + ' ')), [...pk().querySelectorAll('[data-pick]')].map(a => a.getAttribute('aria-label')).join(' | '));
  key(w, d.activeElement, 'Escape'); await settle(w, 80);
  check('B Ping: Escape on the picker closes the picker alone; the Ping stays, the keys back on the call-out', !!pf() && !pk() && d.activeElement === tile('target'));
  await click(w, pf().querySelector('[data-ping-change]'), 200);
  check('B Ping: with nothing picked, CHANGE says PICK WHAT and opens the picker, its first row focused (never the page heading)', !!pk() && !!pk().querySelector('[data-pick="4-4"]') && d.activeElement === pk().querySelector('[data-pick]'), pk() && pk().textContent);
  key(w, d.activeElement, 'Escape'); await settle(w, 80);
  check('B Ping (keys): Escape from CHANGE\'s picker gives the keys back to the pressed call-out', !!pf() && !pk() && d.activeElement === tile('target'));
  await click(w, pf().querySelector('[data-ping-change]'), 200);
  await click(w, pk().querySelector('[data-pick="4-4"]'), 200);
  check('B Ping (keys): a pick gives the keys back to the pressed call-out', d.activeElement === tile('target'), d.activeElement && d.activeElement.outerHTML.slice(0, 80));
  check('B Ping: the subject picked is shown by name in the preview and the plan; nothing was attached to the line', plan() === 'PING #ORBITAL HYDRO · TARGET · NORTH RING' && /NORTH RING/.test(pf().querySelector('.ms-ping-preview').textContent) && !d.querySelector('#workspace [data-attached="4-4"]') && !pk(), plan());
  check('B Ping: the preview takes the timeline\'s card rules (.ms-text), so it is drawn at the measure and scale it lands at', pf().querySelector('.ms-ping-preview').classList.contains('ms-text'));
  key(w, tile('target'), '2'); await settle(w, 100);
  check('B Ping: a subject picked for TARGET is TARGET\'s: NEED POWER is still about you, CLUSTER CALL still shut', plan() === 'PING #ORBITAL HYDRO · NEED POWER · MARROW' && tile('cluster_call').getAttribute('aria-disabled') === 'true', plan());
  key(w, tile('need_power'), '4'); await settle(w, 100);
  check('B Ping: and TARGET keeps it', plan() === 'PING #ORBITAL HYDRO · TARGET · NORTH RING', plan());
  const nf = pf().querySelector('input[aria-label="Note"]');
  check('B Ping: the note is one optional line (the backend caps it at 280), typed in the reading face as it lands', nf.maxLength === 280 && nf.classList.contains('ms-ping-typed') && !nf.classList.contains('sui-text-label') && !calls(w, 'matrix_ping_post').length);
  type(w, nf, 'browning out'); await settle(w, 200);
  check('B Ping: the note rides in the preview as it is written', /browning out/.test(pf().querySelector('.ms-ping-preview').textContent));
  key(w, nf, 'Enter'); await settle(w, 150);
  const pg = last(w, 'matrix_ping_post').args;
  check('a ping posts its kind, subject and note to this room (Enter sends)', pg.kind === 'target' && pg.subject.kind === 'substation' && pg.subject.id === '4-4' && pg.words === 'browning out' && pg.room === rid('guild') && pg.expected_actor === ME && !d.querySelector('[data-ping-form]'), JSON.stringify(pg));
  await say(w, line(w), '/ping target 2-8812 eyes up');
  check('B Ping: /ping kind id note opens the same call-outs filled (nothing is posted by it)', !!pf() && tile('target').getAttribute('aria-checked') === 'true' && /ASHFALL/.test(plan()) && pf().querySelector('input[aria-label="Note"]').value === 'eyes up' && calls(w, 'matrix_ping_post').length === 1, pf() && plan());
  key(w, pf().querySelector('input[aria-label="Note"]'), 'Escape'); await settle(w, 30);
  check('B Ping: Escape closes it and gives the keys back to the line', !pf() && d.activeElement === line(w));

  /* a thread */
  await click(w, act(d.querySelector('[data-event="$g2"]'), '3 REPLIES'), 100);
  const th = text(w);
  check('a thread opens beside the room with its replies', /THREAD/.test(th) && /Mine\. 64% and climbing\./.test(th) && /Slots sent\. Two of mine\./.test(th) && last(w, 'matrix_thread_page').args.eventId === '$g2');
  const tline = [...d.querySelectorAll('#workspace input[aria-label="Message"]')].find(i => i.placeholder === 'REPLY');
  await say(w, tline, 'Sending two more.');
  const tr = last(w, 'matrix_thread_reply').args;
  check('a reply in the thread goes to the thread', tr.eventId === '$g2' && tr.body === 'Sending two more.' && tr.replyTo.eventId === '$t3' && tr.roomId === rid('guild'), JSON.stringify(tr));
  await click(w, d.querySelector('[aria-label="Close the thread"]'));
  check('closing the thread brings the room\'s people back', /HERE · 4/.test(text(w)));
  await click(w, act(d, 'EARLIER'), 100);
  check('earlier messages are read from before the first one', last(w, 'matrix_backfill').args.beforeEvent === '$g0' && last(w, 'matrix_backfill').args.expectedActor === ME && /From before\./.test(text(w)));
}

/* (Cards — a Cluster call, a battle, a deal, an offer to rent — are drawn by chat-cards.js: sx-chat-cards.) */

/* ── 10x: the conversation list (CHAT_10X_SPEC) — grouping, reading length, the hover bar, event runs ─────────── */
{
  const w = await open({ hash: room('long'), fix: { list_scene: true } }), d = w.document;
  await settle(w, 200);
  const L = w.__LIST__, ev = id => d.querySelector('[data-event="' + id + '"]');
  const first = id => ev(id) && ev(id).classList.contains('ms-first'), cont = id => ev(id) && ev(id).classList.contains('ms-cont');
  check('10x one author\'s messages within seven minutes are one group: a face and a name once, then words only', first('$l5') && cont('$l6') && cont('$l7') && !!ev('$l5').querySelector('.ms-head') && !ev('$l6').querySelector('.ms-head') && !ev('$l6').querySelector('.pp') && ev('$l6').querySelector('.ms-prose').textContent === 'Two water fleets on station, one more coming.');
  check('10x …past seven minutes the same author starts a new group (Ilex at 30, 29, then 21 minutes ago)', first('$l16') && cont('$l17') && first('$l18'));
  check('10x …and never across an event line or a day (the joins break Tern\'s run from Ilex\'s)', first('$l16') && first('$l11'));
  check('10x a later line keeps its time in the gutter, drawn from an attribute so its words stay its words', /^\d\d:\d\d$/.test(ev('$l6').querySelector('.ms-gut').dataset.time) && !/\d\d:\d\d/.test(ev('$l6').textContent) && !!ev('$l6').querySelector('.ms-gut').title);
  check('10x the first line: face, name by side, rank tag and the time beside the name (not at the far right)', (h => !!h && h.children[0].classList.contains('ms-author') && /^TERN$/.test(h.children[0].textContent) && h.children[1].textContent === 'OH' && h.children[2].classList.contains('ms-time') && !h.querySelector('.sp'))(ev('$l5').querySelector('.ms-head')) && !!ev('$l5').querySelector('.ms-gut .pp'));
  check('10x a long message is drawn whole, as typed, in the reading face (sentence case, no cut)', ev('$l8').querySelector('.ms-prose').textContent === L.LONG && L.LONG.length >= 300 && ev('$l8').querySelector('.ms-prose').classList.contains('sui-text-tiny') && !ev('$l8').querySelector('.ms-prose').classList.contains('el'));
  check('10x a later line that was edited says so after its words', /EDITED$/.test(ev('$l7').querySelector('.ms-prose').textContent));
  check('10x what a message answers sits above its words', (n => n.querySelector('.ms-quote') && n.querySelector('.ms-quote').compareDocumentPosition(n.querySelector('.ms-prose')) & 4)(ev('$l9')));
  /* The hover bar */
  check('10x no standing column of menus: the acts are one bar per message, outside its head', !d.querySelector('.ms-head [aria-label^="Actions for"]') && d.querySelectorAll('.ms-msg > .ms-tools').length === d.querySelectorAll('.ms-msg').length);
  const bar = ev('$l5').querySelector('.ms-tools'), tl = [...bar.querySelectorAll('a')].map(a => a.getAttribute('aria-label'));
  check('10x the bar: react, reply, and the menu that holds the rest (thread, pin, edit, delete) — each with its name', tl.join('|') === 'Add a reaction|Reply to Tern|Actions for the message from Tern' && [...bar.querySelectorAll('a')].every(a => a.title && a.getAttribute('role') === 'button'), tl.join('|'));
  check('10x a message that has reactions keeps its + beside them, not on the bar', !ev('$l17').querySelector('.ms-tools [aria-label="Add a reaction"]') && !!ev('$l17').querySelector('.rx[aria-label="Add a reaction"]'));
  await click(w, ev('$l5').querySelector('[aria-label="Add a reaction"]'));
  check('10x REACT on the bar opens the quick reactions under the message, and the bar stays up', ev('$l5').querySelectorAll('.rx').length >= 8 && ev('$l5').querySelector('.ms-tools').classList.contains('ms-on'));
  await click(w, ev('$l5').querySelector('.rx'));
  check('10x …picking one sends it', last(w, 'matrix_react') && last(w, 'matrix_react').args.eventId === '$l5' && last(w, 'matrix_react').args.on === true);
  await click(w, ev('$l11').querySelector('[aria-label="Reply to Tern"]'));
  check('10x REPLY on the bar puts what it answers above the line', /REPLY TOTERN/.test(text(w)));
  await click(w, ev('$l11').querySelector('[aria-label^="Actions for"]'));
  check('10x the menu opens its acts under the message (keyboard and pointer alike), the bar marks it open', !!act(ev('$l11'), 'PIN') === false && !!act(ev('$l11'), 'REPLY') && ev('$l11').querySelector('[aria-label^="Actions for"]').getAttribute('aria-expanded') === 'true');
  /* Event runs */
  const lines = [...d.querySelectorAll('#workspace [data-kind="event"]')];
  const four = lines.find(x => x.dataset.event === '$l12');
  check('10x a run of four joins is one line, each named', !!four && /^\* 4 JOINED: ILEX, SABLE, WREN, CHATRBOCKS · \d\d:\d\d$/.test(four.textContent.replace(/\u00a0/g, ' ')) && !ev('$l13'), four && four.textContent);
  const mixed = lines.find(x => x.dataset.event === '$l1');
  check('10x / R5-8 / R6-6 a mixed run too long for one short line is said in short ("2 JOINED · ROOM NAMED · TOPIC SET"), its caret glued to its last word (R8-5), every "·" glued to what follows, every line a press away', !!mixed && /^\* 2 JOINED · ROOM NAMED · TOPIC SET · \d\d:\d\d$/.test(mixed.textContent.replace(/\u00a0/g, ' ').trim()) && mixed.dataset.events === '4' && mixed.getAttribute('aria-expanded') === 'false' && !ev('$l2') && !mixed.querySelector('.sp') && !!mixed.querySelector('.ms-wrap > .ms-glue:last-child > .sui-icon:last-child') && mixed.querySelectorAll('.ms-glue > .ms-dot').length === 3 && /ORBITALHYDRO BOT, CHATRBOCKS JOINED · ORBITALHYDRO BOT NAMED THE ROOM "DOCKSIDE WATCH", CHANGED THE TOPIC/.test(mixed.querySelector('.sui-text-label').title), mixed && mixed.textContent);
  await click(w, mixed);
  check('10x …pressing it shows each line, pressing again folds them', d.querySelectorAll('#workspace .ms-each').length === 4 && /ORBITALHYDRO BOT CHANGED THE TOPIC/.test(text(w)));
  await click(w, d.querySelector('#workspace [data-events="4"]'));
  check('10x …folded again', !d.querySelector('#workspace .ms-each'));
}


/* ── Routes: a message, an object, a player ──────────────────────────────── */
{
  const w = await open({ hash: room('guild', '/event/' + enc('$g1')) }), d = w.document;
  const cx = last(w, 'matrix_message_context').args;
  check('a room that named you says so', /^TERN ?@1$/.test(d.querySelector('.mw-list [data-room="' + rid('tern') + '"]').textContent.trim()));
  check('a link to a message opens the room at it', cx.eventId === '$g1' && cx.roomId === rid('guild') && cx.expectedActor === ME && /AROUND/.test(text(w)) && d.querySelector('[data-event="$g1"]').classList.contains('ms-at'));
  await click(w, act(d, 'LATEST'), 100);
  check('latest returns to the live room', /Eyes on the shield\./.test(text(w)));

  await go(w, '#comms/object/2-8812');
  check('an object\'s conversation names its subject first', /ASHFALL 2-8812/.test(d.querySelector('[data-subject="2-8812"]').textContent) && /RAIDED/.test(d.querySelector('[data-subject="2-8812"]').textContent) && /SHIELD 62/.test(text(w)) && /Two of their starfighters just left\./.test(text(w)));

  // Planets by name: a planet's conversation and its card lead with the planet's NAME; the id stays on the title. An unnamed planet says PLANET and its id.
  await go(w, '#comms/object/2-223');
  {
    const subj = d.querySelector('[data-subject="2-223"]'), head = subj && [...subj.querySelectorAll('[title]')].find(n => n.title === 'Oymop Major · 2-223');
    check('PLANETS: a planet\'s conversation names the planet by its name, the id on the title', !!subj && /^OYMOP MAJOR/.test(subj.textContent) && !!head && head.textContent === 'OYMOP MAJOR' && !/PLANET 2-223/.test(text(w)), subj ? subj.textContent : text(w));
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
  check('the new name routes too', !!d.querySelector('.mw-talk .mw-head') && !/THAT CONVERSATION/.test(text(w)));
}

/* (The dock is gone: every Messages door in the Console opens the window — sx-messages-window.) */

/* ── People, search, new message, rooms ──────────────────────────────────── */
{
  const w = await open({ hash: '#comms/people' }), d = w.document;
  check('people lists players with their guild and presence', /TERN1-61OHNOW/.test(text(w)) && /SABLE1-1204TW/.test(text(w)) && /NOW/.test(text(w)) && /AWAY/.test(text(w)) && /1 TO 4 OF 4 LISTED OF 15,300/.test(text(w)), text(w).slice(0, 400));
  check('a lookalike keeps its own id', /TERN1-9914CW/.test(text(w)));
  type(w, d.querySelector('input[aria-label="Find a player"]'), 'sab'); await settle(w, 250);
  check('finding narrows the list from the directory', last(w, 'matrix_people').args.query === 'sab' && /1 TO 1 OF 1/.test(text(w)));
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
  check('and the inbox is that identity\'s', /#CLUSTER/.test(text(w)) && !/#ORBITAL HYDRO/.test(text(w)));
  await say(w, line(w), 'Raider reporting.');
  check('sends go out as the replicant', last(w, 'matrix_send').args.guildId === '0-1#1-271' && last(w, 'matrix_send').args.expectedActor === '@1-271:' + HS);
  await go(w, '#comms/identity');
  await click(w, act(d.querySelector('[data-identity="0-1#1-272"]'), 'OPEN'), 100);
  check('a signed-out replicant opens in its own window to sign in', last(w, 'matrix_open_as').args.playerId === '1-272');
  await click(w, act(d.querySelector('[data-identity="0-1"]'), 'SPEAK AS'), 120);

  await go(w, '#comms/identity/connection');
  const c = text(w);
  check('connection reads the service', /CONNECTION/.test(c) && /CHATCONNECTED/.test(c) && /HOMEMATRIX\.OH\.TEST/.test(c) && /SYNCIN SYNC/.test(c) && new RegExp('ID' + ME).test(c), c);
  check('and every identity\'s state', /VANTA-017CONNECTED/.test(c) && /VANTA-044SIGNED OUT/.test(c));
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
  check('sign in connects this guild\'s chat', last(w, 'matrix_connect').args.guildId === '0-1');
  const w1 = await open({ hash: '#comms', fix: { matrix_status: out, matrix_connect: () => { throw new Error('Guild sign-in refused'); } } });
  await click(w1, act(w1.document, 'SIGN IN'), 100);
  check('a refused sign-in is shown', /GUILD SIGN-IN REFUSED/.test(text(w1)));

  const w2 = await open({ hash: '#comms', fix: { matrix_rooms: a => ({ guild_id: a.guildId, rooms: [], rally_room_id: null }) } });
  check('no conversations is said in a few words', /NO CONVERSATIONS YET/.test(text(w2)) && /BROWSE/.test(text(w2)));
  const w3 = await open({ hash: '#comms', fix: { matrix_rooms: () => { throw new Error('Comms session expired — signing in again'); } } });
  check('a failed read is shown in the backend\'s words with a retry', /COMMS SESSION EXPIRED/.test(text(w3)) && /TRY AGAIN/.test(text(w3)));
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
  let w = await open({ hash: room('tern'), extra: PFP }), d = w.document;
  check('opening Messages reads ONE timeline: the conversation on screen', reads(w, 'matrix_timeline') === 1 && calls(w, 'matrix_timeline')[0].args.roomId === rid('tern') && reads(w, 'matrix_sim_thread') === 0 && reads(w, 'matrix_rooms') === 1 && reads(w, 'matrix_members') === 0,
    JSON.stringify(w.__CALLS__.filter(c => /^matrix_/.test(c.command)).map(c => c.command)));
  check('the window says who you speak as by name (C · Focus: at the foot of the list, the id on its title; the line has no line of its own here)', d.querySelector('.mw-me').textContent === 'MARROW' && /1-194/.test(d.querySelector('.mw-me').title) && !d.querySelector('[data-speaking]'), d.querySelector('.mw-me').textContent);
  check('the line carries your own portrait', heads(line(w).closest('.bx')) === '4', line(w).closest('.bx').innerHTML.slice(0, 300));

  await go(w, room('guild')); await settle(w, 120);
  check('another conversation is read when it is opened, once', reads(w, 'matrix_timeline') === 2 && calls(w, 'matrix_timeline')[1].args.roomId === rid('guild'));
  check('its people and its pins are read once, however often the column redraws', reads(w, 'matrix_members') === 1 && reads(w, 'matrix_pinned') === 1, reads(w, 'matrix_members') + ' ' + reads(w, 'matrix_pinned'));
  check('a message carries its sender\'s portrait', heads(d.querySelector('[data-event="$g2"]')) === '3' && heads(d.querySelector('[data-event="$g1"]')) === '1' && heads(d.querySelector('[data-event="$g3"]')) === '4');
  const here = [...d.querySelectorAll('#workspace .sx-sec')].find(x => /^HERE/.test(x.textContent));
  check('the people here are drawn with their portraits, owners first (you own the room); who is away is one count (Ilex)', heads(here) === '4,6,1' && /^HERE · 4@MARROW/.test(here.textContent) && /1 AWAY/.test(here.textContent), heads(here) + ' ' + here.textContent);

  await go(w, room('wing')); await settle(w, 120);
  const lines = [...d.querySelectorAll('#workspace [data-kind="event"]')].map(x => x.textContent.replace(/\u00a0/g, ' ').trim());
  /* The three joins and the leave are one run unless midnight falls between them (the fixture is stamped from now). */
  const wingT = w.__MSG__.T[rid('wing')].slice(0, 4), sameDay = new Set(wingT.map(m => new Date(m.ts).toDateString())).size === 1, all = lines.join(' | ');
  check('people who joined one after another are one line, each named', sameDay ? /^\* ILEX, SABLE, WREN JOINED · SABLE LEFT · \d\d:\d\d$/.test(lines[0].replace(/\u00a0/g, ' ').trim()) && d.querySelector('[data-event="$wj1"]').dataset.events === '4' && !d.querySelector('[data-event="$wj2"]')
    : /ILEX/.test(all) && /SABLE/.test(all) && /WREN/.test(all) && /SABLE LEFT/.test(all) && lines.length <= 4, all);
  check('one person coming or going is named (C · Focus: a play line — NAME JOINED, the time)', /^TERN JOINED \d\d:\d\d$/.test(lines[lines.length - 1].replace(/\s+/g, ' ')), all);
  check('no membership line is left without a name', !lines.some(x => /^\* (JOINED|LEFT)\b/.test(x)), lines.join(' | '));
  w.__EMIT__('matrix::timeline', { guild_id: '0-1', room_id: rid('wing'), messages: [{ event_id: '$wj5', sender: '@1-322:' + HS, sender_name: 'Ilex', player_id: '1-322', body: 'joined', kind: 'event', self: false, ts: Date.now() }] });
  await settle(w, 60);
  check('one who joins live extends the line', [...d.querySelectorAll('#workspace [data-kind="event"]')].pop().textContent.replace(/\u00a0/g, ' ').replace(/ · \d\d:\d\d$/, '') === '* 2 JOINED: TERN, ILEX');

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
  check('a second, empty conversation with one player is folded under QUIET', !d.querySelector('[data-room="' + rid('sable2') + '"]') && /QUIET ?2/.test(d.querySelector('#workspace .mw-list [data-quiet]').textContent));
  await click(w, d.querySelector('#workspace .mw-list [data-quiet]'));
  check('two conversations with one player are told apart by when they were made', /^MADE [A-Z]{3} \d{1,2}$/.test(hint('sable')) && /^MADE [A-Z]{3} \d{1,2}$/.test(hint('sable2')) && hint('sable') !== hint('sable2') && d.querySelector('[data-room="' + rid('sable2') + '"] .mw-name').textContent === 'SABLE' && d.querySelector('[data-room="' + rid('sable2') + '"] .mw-meta').textContent === hint('sable2') && /NO MESSAGES/.test(d.querySelector('[data-room="' + rid('sable2') + '"]').title), hint('sable') + ' / ' + hint('sable2'));
  check('two players with one name are told apart by id', hint('tern') === '1-61' && hint('sable3') === '1-9914');
  await click(w, d.querySelector('.mw-guilds [data-rail="guild"]'), 150);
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
  check('a run of machine lines is one quiet line with its count', fold && fold.dataset.fold === '4' && /^4 PROOFS · ILEX, TERN · MINE, REFINE · 00:00 TO 00:00$/.test(fold.textContent) && d.querySelectorAll('#workspace [data-kind="event"]').length === 1 && !/PROOF FOUND BY/.test(text(w)), fold && fold.textContent);
  check('and what a person said is not buried', /Anyone running the late shift\?/.test(text(w)));
  await click(w, fold);
  check('pressing the line shows each proof', /PROOF FOUND BY ILEX · MINE 5-12/.test(text(w)) && /PROOF SENT BY TERN · REFINE 5-13/.test(text(w)) && d.querySelector('#workspace [data-fold]').getAttribute('aria-expanded') === 'true' && d.querySelectorAll('#workspace [data-kind="event"]').length === 5, text(w));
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
  check('then the list', !!cold.document.querySelector('.mw-list [data-room]') && !cold.document.querySelector('.mw-list [data-skeleton]'));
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
  w = await open({ hash: room('tern') }); d = w.document;
  await click(w, d.querySelector('.mw-guilds [data-rail="galaxy"]'), 150);
  check('a muted row says so to a screen reader', /muted/.test(d.querySelector('[data-room="' + rid('trade') + '"]').getAttribute('aria-label')));
  await click(w, d.querySelector('.mw-guilds [data-rail="guild"]'), 150);
  const rowC = d.querySelector('[data-room="' + rid('cluster') + '"]');
  check('every conversation row has an accessible name', [...d.querySelectorAll('#workspace [data-room]')].every(a => (a.getAttribute('aria-label') || '').length > 2) && /^#CLUSTER, 6 unread$/.test(rowC.getAttribute('aria-label')), rowC.getAttribute('aria-label'));
  key(w, rowC, 'Enter'); await settle(w, 100);
  check('Enter opens a conversation row', w.location.hash === room('cluster'));
  await go(w, '#comms/people'); await settle(w, 250);
  check('people rows are named for a screen reader, and reachable', [...d.querySelectorAll('#workspace tbody tr')].every(r => { const b = r.cells[0].querySelector('.sx-row-door'); return !r.hasAttribute('role') && !!b && b.getAttribute('role') === 'button' && (b.getAttribute('aria-label') || b.textContent || '').trim().length > 2; }), d.querySelector('#workspace tbody tr').cells[0].textContent);
  check('filters are pressed controls with a name', [...d.querySelectorAll('#workspace .sx-chip')].map(c => c.textContent + ':' + c.getAttribute('aria-pressed')).join(' ') === 'GUILD:false ALL:true HERE NOW:false REPLICANTS:false', [...d.querySelectorAll('#workspace .sx-chip')].map(c => c.textContent + ':' + c.getAttribute('aria-pressed')).join(' '));

  /* X-08 · X-06: People */
  const names = () => [...d.querySelectorAll('#workspace tbody tr')].map(r => r.querySelector('[data-dossier] .sui-text-label').textContent + ' ' + r.querySelector('a.el').dataset.dossier);
  check('people here now lead, then guild-mates, then everyone else; replicants are not listed until asked for', names().join('|') === 'TERN 1-61|ILEX 1-322|SABLE 1-1204|TERN 1-9914', names().join('|'));
  check('the total is the directory\u2019s, not the page\u2019s', /1 TO 4 OF 4 LISTED OF 15,300/.test(text(w)));
  await click(w, [...d.querySelectorAll('#workspace .sx-chip')].find(c => c.textContent === 'REPLICANTS'));
  check('replicants are behind their own filter, last and marked', names().length === 5 && /ABYSSAL-0257 1-13524$/.test(names()[4]) && /REPLICANT/.test([...d.querySelectorAll('#workspace tbody tr')][4].textContent));
  const dossiers = []; w.Shell.dossier = id => dossiers.push(id);
  /* M10: a name opens the person's menu; its PROFILE is the dossier. */
  const viaMenu = async a => { await click(w, a); const m = d.querySelector('[data-person-menu]'); if (m) await click(w, m.querySelector('[data-act="profile"]')); };
  await viaMenu(d.querySelector('#workspace tbody tr a.el'));
  check('a name in a People row opens that player\u2019s menu, whose PROFILE is the dossier', dossiers.join() === '1-61');
  await go(w, '#comms/people/1-61'); await settle(w, 300);
  const card = d.querySelector('#workspace .sx-grid > :last-child .sx-sec');
  check('the detail writes the id whole and Alpha one way', [...card.querySelectorAll('.sui-text-label')].some(l => /^1-61( \u00b7\u00a0\[OH\])?$/.test(l.textContent) && !l.classList.contains('el')) /* r9 N9: id, then tag, as the header */ && card.querySelector('.sx-alpha').getAttribute('aria-label') === '1.20 kilograms' && card.querySelector('.sx-alpha small.sui-unit.sx-g').textContent === 'kg' && !/\u03b1/.test(card.textContent) && !/PID #/.test(card.textContent), card.textContent);
  check('and when they were seen, from the chat service', /SEENNOW/.test(card.textContent));
  const noSeen = await open({ hash: '#comms/people', fix: { matrix_presence: { sharing: true, status: null, known: false, presence: {} } } });
  await settle(noSeen, 250);
  check('with nothing known of anyone, there is no SEEN column of dashes', !/SEEN/.test(noSeen.document.querySelector('#workspace thead').textContent) && !/—/.test(noSeen.document.querySelector('#workspace tbody').textContent));

  /* M-12: names and portraits open dossiers */
  await go(w, room('guild')); await settle(w, 120);
  dossiers.length = 0;
  await viaMenu(d.querySelector('[data-event="$g2"] a.ms-author[data-dossier]'));
  await viaMenu(d.querySelector('[data-event="$g1"] a[data-dossier]:not(.ms-author)'));
  const here = [...d.querySelectorAll('#workspace .sx-sec')].find(x => /^HERE/.test(x.textContent));
  await viaMenu([...here.querySelectorAll('a.ms-wrap[data-dossier]')].find(x => x.dataset.dossier !== '1-194')); /* (your own name is first-class now: M10) */
  check('a sender\u2019s name, a portrait and a name in HERE open that player\u2019s menu (PROFILE: the dossier)', dossiers.join() === '1-322,1-61,1-88', dossiers.join());
  await click(w, d.querySelector('[data-event="$g3"] a.ms-author'));
  { const m = d.querySelector('[data-person-menu]'); check('M10: your own name opens your menu: PROFILE · PLANET · FLEET only', !!m && [...m.querySelectorAll('[data-act]')].map(r => r.dataset.act).join(' ') === 'profile planet fleet', m && m.textContent); }
  key(w, d.querySelector('[data-person-menu] [role="menuitem"]'), 'Escape'); await settle(w, 30);

  /* X-17: controls in the header, no address lines */
  const ping = d.querySelector('.mw-head [aria-label="Ping"]');
  await click(w, d.querySelector('.mw-head .mw-more'), 60);
  const muted = d.querySelector('.mw-more-menu .mw-mute');
  check('PING is a button and MUTE a switch in MORE that shows its state: the plain word MUTE while the room is not muted', ping.classList.contains('sui-screen-nav-close') && ping.getAttribute('role') === 'button' && muted.getAttribute('aria-pressed') === 'false' && muted.textContent === 'MUTE' && !muted.querySelector('.sui-badge'));
  await click(w, muted, 100);
  await click(w, d.querySelector('.mw-head .mw-more'), 60);
  check('the switch mutes the room, and then MORE says UNMUTE (pressed)', last(w, 'matrix_mute').args.roomId === rid('guild') && last(w, 'matrix_mute').args.muted === true && d.querySelector('.mw-more-menu .mw-mute').getAttribute('aria-pressed') === 'true' && d.querySelector('.mw-more-menu .mw-mute').textContent === 'UNMUTE');
  await click(w, d.querySelector('.mw-head .mw-more'), 60);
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
  check('X-04: the people badge counts the list, whatever the room summary says', /6 PEOPLE/.test(text(w)) && !/0 PEOPLE/.test(text(w)));
  check('leaving sits apart from MUTED and PINNED, as a button', leave.classList.contains('sx-set-apart') && act(leave, 'LEAVE THE ROOM').classList.contains('sui-screen-btn') && !leave.closest('.sx-sec'));
  await click(w, act(leave, 'LEAVE THE ROOM'));
  check('and asks first', /LEAVE ROOM/.test(d.querySelector('.sx-float').textContent) && /PEOPLE6/.test(d.querySelector('.sx-float').textContent) && !calls(w, 'matrix_leave').length);
  await click(w, act(d.querySelector('.sx-float'), 'CANCEL'));
  await go(w, '#comms/identity'); await settle(w, 80);
  const mine = d.querySelector('[data-identity="0-1"]'), other = d.querySelector('[data-identity="0-1#1-271"]');
  check('an identity row carries one status', mine.querySelectorAll('.sui-badge').length === 1 && mine.querySelector('.sui-badge').textContent === 'SPEAKING' && !/CONNECTED/.test(mine.textContent) && other.querySelectorAll('.sui-badge').length === 1 && other.querySelector('.sui-badge').textContent === 'CONNECTED', mine.textContent + ' | ' + other.textContent);

  /* W-15: who you speak as, from the line's face */
  await go(w, room('guild')); await settle(w, 80);
  const me = d.querySelector('.mw-talk a[data-speaker]');
  check('the face on the line says who you speak as', me.dataset.speaker === '1-194' && /Speaking as MARROW/.test(me.getAttribute('aria-label')) && me.getAttribute('role') === 'button');
  await click(w, me, 100);
  const menu = d.querySelector('#workspace [data-open="as"]');
  check('pressing it lists the identities that can speak', menu && /SPEAK AS/.test(menu.textContent) && /YOUSPEAKING/.test(menu.textContent) && /VANTA-017REPLICANTSPEAK AS/.test(menu.textContent) && !/VANTA-044/.test(menu.textContent), menu && menu.textContent);
  await click(w, act(menu.querySelector('[data-speak="0-1#1-271"]'), 'SPEAK AS'), 150);
  check('picking one switches the chat account and opens its inbox', last(w, 'matrix_status').args.asPlayer === '1-271' && /#CLUSTER/.test(text(w)) && !/#ORBITAL HYDRO/.test(text(w)) && d.querySelector('.mw-talk a[data-speaker]').dataset.speaker === '1-271', w.location.hash);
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
  check('every row says what it is: a planet by its name, then its kind and its id (the kind said once)', /OYMOP MAJORPLANET2-223FLEET 9-194/.test(picker().textContent) && picker().querySelector('[data-pick="2-223"]').getAttribute('aria-label') === 'Attach PLANET OYMOP MAJOR' && /ORBITAL HYDROGUILD0-1/.test(picker().textContent) && picker().querySelector('[data-pick="4-15"]').getAttribute('aria-label') === 'Attach SUBSTATION 4-15');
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
  await say(w, line(w), '/ping status');
  const planNow = () => d.querySelector('[data-ping-form] [data-ping-send]').textContent.replace(/\s+/g, ' ').trim();
  check('/ping needs no typed id: it is about what is attached', /^PING #ORBITAL HYDRO · STATUS · \S/.test(planNow()) && !calls(w, 'matrix_ping_post').length, planNow());

  /* "Messages about <object>": in the window every door is a route (the Console's own doors open this window there) */
  w = await open({ hash: '#comms/people' }); d = w.document;
  const posted = calls(w, 'matrix_send').length, talk = d2 => d.querySelector('.mw-talk [data-attached="' + d2 + '"]');
  w.Shell.talk('4-4'); await settle(w, 200);
  check('messages about a substation open the guild\u2019s room with it attached, not an empty list', w.location.hash === '#comms/about/4-4' && d.querySelector('.mw-list [data-room="' + rid('guild') + '"]').getAttribute('aria-current') === 'true' && !!talk('4-4') && talk('4-4').textContent === 'NORTH RING' && /Eyes on the shield/.test(text(w)), w.location.hash);
  w.Shell.talk('10-88'); await settle(w, 200);
  check('an object with an owner opens with its owner', w.location.hash === '#comms/about/10-88' && /^SABLE/.test(d.querySelector('.mw-head [data-head]').textContent) && !!talk('10-88'));
  w.Shell.talk('5-2071', '1-61'); await settle(w, 200);
  check('the owner the caller names wins', w.location.hash === '#comms/about/5-2071/1-61' && /^TERN/.test(d.querySelector('.mw-head [data-head]').textContent) && !!talk('5-2071'));
  check('nothing is sent by opening', calls(w, 'matrix_send').length === posted && !calls(w, 'matrix_dm').length);
  w.Shell.talk('2-8812'); await settle(w, 200);
  check('a planet still opens its own room', !!d.querySelector('.mw-talk [data-subject="2-8812"]') && !d.querySelector('.mw-talk [data-attached]'));
  check('no dock is ever drawn', !d.getElementById('sx-dock'));
}

/* ── B (chat round 2) Ping defaults: CLUSTER CALL is about the proof this desktop is working on (list_hash_tasks);
   a planet's own room is what TARGET and STATUS are about; RAID WARNING about a planet is the planet's raid. ── */
{
  const HASH = { list_hash_tasks: { engine: 'gpu', tasks: [{ task_id: '5-12', task_type: 'mine', status: 'running', result_exists: false }, { task_id: '9-194', task_type: 'raid', status: 'running', result_exists: false }, { task_id: '5-13', task_type: 'refine', status: 'done', result_exists: true }] } };
  const w = await open({ hash: room('ash'), fix: HASH }), d = w.document;
  await click(w, d.querySelector('.mw-head [aria-label="Ping"]'), 200);
  const pf = () => d.querySelector('[data-ping-form]'), tile = k => pf().querySelector('[data-ping-kind="' + k + '"]'), plan = () => pf().querySelector('[data-ping-send]').textContent.replace(/\s+/g, ' ').trim();
  check('B Ping: in a planet\'s room every call-out has a subject; none is pressed until one is picked (no raid on yours there… but there is: Oymop Major)', [...pf().querySelectorAll('.ms-ping-tile')].every(x => !x.hasAttribute('aria-disabled')), [...pf().querySelectorAll('.ms-ping-tile')].map(x => x.getAttribute('aria-label')).join(' / '));
  key(w, tile('raid_warning'), '3'); await settle(w, 120);
  check('B Ping: CLUSTER CALL is about the raid proof this desktop is working on, raids first', /^PING #?ASHFALL.* · CLUSTER CALL · /.test(plan()) && !/MINE/.test(plan()) && /9-194|FLEET/.test(plan()), plan());
  key(w, tile('cluster_call'), '4'); await settle(w, 120);
  check('B Ping: TARGET is about the room\'s own planet', /· TARGET · ASHFALL/.test(plan()), plan());
  await click(w, pf().querySelector('[data-ping-send]'), 200);
  const pg = last(w, 'matrix_ping_post').args;
  check('B Ping: and posts it as the subject (a planet named as a planet)', pg.kind === 'target' && pg.subject.kind === 'planet' && pg.subject.id === '2-8812' && pg.room === rid('ash'), JSON.stringify(pg));
}

/* ── B (chat round 2): every command reaches the path it names — a ticket filled in, a route, a read; nothing signs ── */
{
  const POWER = { mcp_power_ask_preview: { player_id: '1-194', name: 'Marrow', rank: 4, guild_id: '0-1', guild_name: 'Orbital Hydro', substation_id: '4-1', share_mw: 2000000, connections: 3, short_mw: 0, room_id: rid('guild'), room_name: 'Orbital Hydro', open: null } };
  let w = await open({ hash: room('guild'), fix: POWER }), d = w.document;
  const notes = () => [...d.querySelectorAll('#workspace .mw-talk [role="log"] .bx.sx-quiet')].map(n => n.textContent).join(' | ');
  const ticket = () => d.querySelector('.sx-ticket'), closeTicket = async () => { const b = ticket() && [...ticket().querySelectorAll('a')].find(a => /^(CANCEL|CLOSE|DONE)$/.test(a.textContent.trim())); if (b) await click(w, b, 60); };
  const spy = (obj, name) => { const got = []; obj[name] = (...a) => { got.push(a); return Promise.resolve(false); }; return got; };
  await say(w, line(w), '/me holds the north');
  const em = last(w, 'matrix_send').args;
  check('B /me: an emote (m.emote), drawn as a play line "MARROW holds the north" (C · Focus)', em.msgtype === 'm.emote' && em.body === 'holds the north' && /MARROW ?holds the north/i.test(text(w)), JSON.stringify(em));
  const emo = [...d.querySelectorAll('#workspace .mw-talk [role="log"] > *')].pop();
  check('B /me: one line naming its author (the play line), no author line over it', emo.classList.contains('ms-play') && !emo.querySelector('.ms-head') && /^MARROW/.test(emo.textContent.trim()), emo.outerHTML.slice(0, 160));
  const dossier = spy(w.Shell, 'dossier'), map = spy(w.Shell, 'map');
  await say(w, line(w), '/profile tern');
  check('B /profile: a player by name opens their profile', dossier.length === 1 && dossier[0][0] === '1-61', JSON.stringify(dossier));
  await say(w, line(w), '/map 2-8812');
  check('B /map: an id shows it on the map', map.length === 1 && map[0][0] === '2-8812', JSON.stringify(map));
  await say(w, line(w), '/map tern', 200);
  check('B /map: a player shows their planet', map.length === 2 && map[1][0] === '2-61', JSON.stringify(map));
  await say(w, line(w), '/whois 2-8812', 200);
  check('B /whois: is /profile, and takes any id', dossier.length === 2 && dossier[1][0] === '2-8812', JSON.stringify(dossier));
  await say(w, line(w), '/dm zork', 200);
  check('B: a player nobody knows is one clear line, nothing opened', /No player named zork\./.test(notes()) && dossier.length === 2, notes());
  await say(w, line(w), '/dm zork', 200);
  check('B: the same note again replaces the last, it does not stack a twin', (notes().match(/No player named zork\./g) || []).length === 1, notes());
  await say(w, line(w), '/profile kestrel', 200);
  check('B: a name on the DIRECT rail resolves before the directory (KESTREL 1-88, not on your guild\'s server)', dossier.length === 3 && dossier[2][0] === '1-88', JSON.stringify(dossier));
  await say(w, line(w), '/challenge tern', 150);
  check('B /challenge: opens the simulator addressed to them (sim_address_open)', last(w, 'sim_address_open') && last(w, 'sim_address_open').args.playerId === '1-61');
  const raid = w.ObjPages ? spy(w.ObjPages, 'raidTicket') : [];
  await say(w, line(w), '/raid 2-8812', 150);
  check('B /raid: opens the one raid ticket for that planet (objects.js raidTicket), signs nothing', raid.length === 1 && raid[0][0] === null && raid[0][1] === '2-8812' && !calls(w, 'mcp_raid_send').length, JSON.stringify(raid));
  await say(w, line(w), '/power 2kw', 200);
  check('B /power: the ask-the-guild ticket, filled with what was typed; nothing sent until SEND', !!ticket() && /ASK ORBITAL HYDRO FOR POWER/.test(ticket().textContent) && ticket().querySelector('input[aria-label="Power asked for, in watts"]').value === '2000' && !calls(w, 'mcp_power_ask_send').length, ticket() && ticket().textContent);
  await closeTicket();
  await say(w, line(w), '/send tern 25', 300);
  check('B /send: the Send ticket opens to them with the amount filled; nothing signed', !!ticket() && /SEND (ALPHA )?TO TERN/.test(ticket().textContent) && ticket().querySelector('input[aria-label="Amount to send"]').value === '25' && !calls(w, 'mcp_send').length, ticket() && ticket().textContent.slice(0, 200));
  await closeTicket();
  await say(w, line(w), '/unpin', 150);
  check('B /unpin: unpins the newest pin through the room\'s own act', last(w, 'matrix_pin') && last(w, 'matrix_pin').args.pin === false && last(w, 'matrix_pin').args.eventId === '$g1', JSON.stringify(last(w, 'matrix_pin') && last(w, 'matrix_pin').args));
  await say(w, line(w), '/as', 150);
  check('B /as: opens who you speak as', !!d.querySelector('#workspace [data-open="as"]'));
  key(w, line(w), 'Escape');
  await say(w, line(w), '/kick tern', 200);
  check('B /kick: the room\'s KICK ticket for them (a confirm step)', !!ticket() && /KICK TERN/.test(ticket().textContent) && !calls(w, 'matrix_membership').length, ticket() && ticket().textContent);
  await closeTicket();
  await say(w, line(w), '/search north ring', 150);
  check('B /search: the search, with the words', decodeURIComponent(w.location.hash) === '#comms/search/north ring', w.location.hash);
  await go(w, room('guild')); await settle(w, 150);
  await say(w, line(w), '/dm tern', 150);
  check('B /dm: by name', w.location.hash === '#comms/dm/1-61', w.location.hash);
  /* In a direct conversation: no room moderation or pins, and a player command defaults to them. */
  await go(w, room('tern')); await settle(w, 200);
  type(w, line(w), '/'); await settle(w, 120);
  const cmds = [...d.querySelectorAll('#workspace .ms-pal .ms-cmd')].map(a => a.dataset.cmd);
  check('B: a direct conversation lists no room moderation, no pins and no /ping (its head has no PING either)', !cmds.includes('/kick') && !cmds.includes('/ban') && !cmds.includes('/pin') && !cmds.includes('/ping') && !d.querySelector('.mw-head [aria-label="Ping"]') && cmds.includes('/send') && cmds.includes('/challenge'), cmds.join(' '));
  type(w, line(w), '');
  await say(w, line(w), '/send 25', 300);
  check('B /send AMOUNT in a direct conversation sends to them', !!ticket() && /SEND (ALPHA )?TO TERN/.test(ticket().textContent) && ticket().querySelector('input[aria-label="Amount to send"]').value === '25', ticket() && ticket().textContent.slice(0, 120));
  await closeTicket();
  /* /rally: an officer's rally ticket on a raided guild-mate's planet (the cards scene: Lorraine-Hamilton's 2-6100). */
  w = await open({ hash: room('cards'), fix: { cards_scene: true } }); d = w.document;
  w.__CARDS__.rallyOpen = false;
  const rally = spy(w.ObjPages, 'rallyTicket');
  type(w, line(w), '/ra'); await settle(w, 200);
  check('B /rally: offered where your rank may rally', [...d.querySelectorAll('#workspace .ms-pal .ms-cmd')].map(a => a.dataset.cmd).join(' ') === '/rally /raid', [...d.querySelectorAll('#workspace .ms-pal .ms-cmd')].map(a => a.dataset.cmd).join(' '));
  type(w, line(w), '');
  await say(w, line(w), '/rally 2-6100', 300);
  check('B /rally: opens the Console\'s rally ticket on that member\'s raid (objects.js rallyTicket), posts nothing', rally.length === 1 && rally[0][1] === '0-1' && rally[0][3].planet_id === '2-6100' && rally[0][3].player_id === '1-172' && !calls(w, 'matrix_rally_post').length, JSON.stringify(rally.map(r => [r[1], r[3] && r[3].planet_id, r[4]])));
  w = await open({ hash: room('cards'), fix: { cards_scene: true } }); d = w.document;
  const rally2 = spy(w.ObjPages, 'rallyTicket');
  await say(w, line(w), '/rally 2-6100', 300);
  check('B /rally: refuses a raid an open rally already covers', !rally2.length && /A rally already covers/.test(text(w)), text(w).slice(-200));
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
  check('their portraits are the plain glyph, yours is your own', !g2.querySelector('.pp img') && !!g2.querySelector('.pp .icon-member') && !!g3.querySelector('.pp img') && /^MARROW/.test(g3.textContent));
  check('room names are stand-ins too', (globalThis.__rn = [...d.querySelectorAll('#workspace [data-room]')].map(a => a.textContent).join('|')) && !/ORBITAL HYDRO|#CLUSTER|WATER WING|WAR ROOM|#TRADE/.test(t) && [...d.querySelectorAll('#workspace [data-room]')].every(a => /^#?(ROOM|PLAYER) \d+/.test(a.textContent)) && /ROOM \d/.test(d.querySelector('[data-room="' + rid('cluster') + '"]').textContent), globalThis.__rn);
  check('what people wrote is not touched', /North Ring is full/.test(t));
  w.Shell.messagesDock({ playerId: '1-61' }); await settle(w, 150);
  const dk = d.querySelector('.mw-talk .mw-head');
  check('a direct conversation\u2019s head hides them as well', !/TERN|1-61|\[OH\]/.test(dk.textContent) && /PLAYER \d/.test(dk.textContent), dk.textContent.slice(0, 200));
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
  const card = id => d.querySelector('[data-event="$' + id + '"] [data-card="sim"]'), badges = id => [...card(id).querySelectorAll('.cc-chip [data-state]')].map(b => b.textContent).join('|');
  check('a two-month-old invite is STALE, not LIVE (W3)', card('old-invite').dataset.sim === 'stale' && badges('old-invite') === 'STALE' && !/LIVE/.test(card('old-invite').textContent) && /9 V 9 · 65 DAYS AGO/.test(card('old-invite').textContent.replace(/\u00a0/g, ' ')), card('old-invite').textContent);
  check('and so is a challenge nobody answered in a week (W3)', card('old-challenge').dataset.sim === 'stale' && badges('old-challenge') === 'STALE');
  check('a stale battle does not lead with OPEN: it can still be seen, VIEW (W3; chat r2: one word)', !act(card('old-invite'), 'OPEN') && act(card('old-invite'), 'VIEW').classList.contains('cc-verb') && !act(card('old-challenge'), 'OPEN'));
  check('an invite past its lobby but inside the week is an invite, not LIVE (W3)', badges('week-invite') === 'INVITE' && !card('week-invite').querySelector('.cc-chip [data-state].sui-text-warning'));
  check('LIVE is only an invite whose lobby can still be open (W3)', badges('new-invite') === 'LIVE' && !!act(card('new-invite'), 'OPEN'));
  check('a fresh challenge keeps its card (W3)', badges('new-challenge') === 'SIMULATION' && !!act(card('new-challenge'), 'OPEN'));
  await click(w, act(card('old-invite'), 'VIEW'));
  check('a stale battle still opens its thread', last(w, 'matrix_sim_thread').args.eventId === '$old-invite');

  /* W4: four "#UNTITLED ROOM", two "#SN CORP". matrix/client.rs answers "Untitled room" for a room with no name,
     address or other member to name it after; a second SN Corp lives on another guild's chat service. */
  const blank = (id, more) => Object.assign({}, R.wing, { room_id: rid(id), name: 'Untitled room', canonical_alias: undefined, members: 0, my_power: 0 }, more);
  const rooms = Object.values(R).concat([blank('u1', { members: 3 }), blank('u2', { members: 1, created_ts: R.wing.created_ts - 9 * day }), blank('u3', { members: 1, created_ts: R.wing.created_ts - 20 * day }), blank('u4', { members: 12 }),
    Object.assign({}, R.proofs, { room_id: '!proofs2:matrix.rekt.test', canonical_alias: '#sn-corp:matrix.rekt.test', home_rank: null, default_pin: false })]);
  w = await open({ hash: '#comms', fix: { matrix_rooms: a => JSON.parse(JSON.stringify({ guild_id: a.guildId, rooms, rally_room_id: null })) } }); d = w.document;
  await go(w, room('guild'));
  const row = id => d.querySelector('[data-room="' + id + '"]'), name = id => row(id).querySelector('.mw-name').textContent;
  check('no conversation is listed as UNTITLED ROOM (W4)', !/UNTITLED/.test(text(w)), text(w).slice(0, 400));
  check('an unnamed room is named by who is in it (W4)', name(rid('u1')) === 'ROOM OF 3' && name(rid('u4')) === 'ROOM OF 12' && name(rid('u2')) === 'EMPTY ROOM' && row(rid('u1')).querySelector('.mw-name').title === '#ROOM OF 3');
  check('the list reads at a glance: groups under a rule with a count, a mark for each kind, what tells twins apart under the name', (() => {
    const g = [...d.querySelectorAll('#workspace .mw-list .mw-cat')], twin = row(rid('u2')).querySelector('.mw-meta');
    return g.length >= 2 && g.every(h => /\d/.test(h.textContent)) && [...d.querySelectorAll('#workspace .mw-list [data-room]')].every(a => a.classList.contains('mw-ch') && !!a.querySelector('.mw-ch-top'))
      && !!twin && twin.classList.contains('sui-text-tiny') && twin.parentElement === row(rid('u2')) && !row(rid('u2')).querySelector('.mw-ch-top').contains(twin);
  })());
  check('the columns that scroll keep a lane for the bar', !!d.querySelector('#workspace .sx-scroll-y [data-room]') && d.querySelectorAll('#workspace .sx-scroll-y').length >= 2 && /\.sx-scroll-y::-webkit-scrollbar \{ width: 8px; \}/.test(readFileSync(new URL('../../frontend/console/kit.css', import.meta.url), 'utf8')));
  check('two that still read alike are told apart (W4)', !!row(rid('u2')).dataset.apart && !!row(rid('u3')).dataset.apart && row(rid('u2')).dataset.apart !== row(rid('u3')).dataset.apart && !row(rid('u1')).dataset.apart);
  await click(w, d.querySelector('.mw-guilds [data-rail="galaxy"]'), 150);
  check('two rooms of one name are told apart by the chat service each is on (W4)', row(rid('proofs')).dataset.apart === 'SN.TEST' && row('!proofs2:matrix.rekt.test').dataset.apart === 'REKT.TEST', row(rid('proofs')).dataset.apart + ' / ' + row('!proofs2:matrix.rekt.test').dataset.apart);
  w = await open({ hash: '#comms', fix: { matrix_rooms: a => JSON.parse(JSON.stringify({ guild_id: a.guildId, rooms: Object.values(R).concat([blank('u5', { joined: false, invited: true, invited_by: 'Tern' })]), rally_room_id: null })) } });
  check('an unnamed room you were asked into is named for who asked (W4)', w.document.querySelector('[data-room="' + rid('u5') + '"] .mw-name').textContent === 'ROOM FROM TERN' && w.document.querySelector('[data-room="' + rid('u5') + '"] .mw-name').title.startsWith('#ROOM FROM TERN'));

  /* L5: the person card cut ENERGY to "E…" to fit "7.5KW/5.76KW", and a draw over the limit had no state. */
  w = await open({ hash: room('tern') }); await settle(w, 120); d = w.document;
  const fact = d.querySelector('#workspace [data-fact="energy"]');
  check('a card\'s label is never the part that gives way (L5)', !!fact && fact.firstChild.textContent === 'LOAD' && !fact.firstChild.classList.contains('el') && /^(none|0 0 auto)$/.test(fact.firstChild.style.flex) && fact.style.flexWrap === 'wrap', fact && fact.outerHTML);
  check('a draw over what the player can power carries its state, in our trouble\u2019s yellow for a guild-mate, the load and the cap named (L5 · #9)', fact.dataset.state === 'short of power' && fact.lastChild.classList.contains('sui-text-warning') && fact.lastChild.textContent === '9.2KW' && fact.nextElementSibling.dataset.fact === 'cap' && fact.nextElementSibling.textContent === 'CAP2.88KW' && !fact.nextElementSibling.nextElementSibling.querySelector('.sui-badge') && fact.nextElementSibling.nextElementSibling.textContent === 'SHORT OF POWER' && fact.nextElementSibling.nextElementSibling.querySelector('.ms-wrap'), fact.parentElement.textContent);
  check('review #11: ENERGY is two readings, each whole on its own line (LOAD, CAP), the state under them', [...fact.parentElement.querySelectorAll('[data-fact="energy"], [data-fact="cap"]')].map(r => r.textContent).join(' | ') === 'LOAD9.2KW | CAP2.88KW', fact.parentElement.textContent);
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

/* ── Round 3: the list as a long-lived account has it (the Messages window's conversations) ───── */
{
  const M0 = (await open({ hash: '#comms/identity' })).__MSG__, DATA = JSON.stringify({ rooms: M0.ACCOUNT.rooms, activity: M0.ACCOUNT.activity() });
  const boot3 = async (hash, extra) => { const w = await open({ hash, fix: { matrix_rooms: a => Object.assign({ guild_id: a.guildId, rally_room_id: rid('guild') }, JSON.parse(DATA)), ...extra } }); await settle(w, 250); return w; };
  const homeRoom = { matrix_object_room: a => (a.objectId === '2-223' ? { connected: true, alias: '#planet-2-223:' + HS, can_create: false, room_id: '!home:' + HS, joined: false, guild_id: a.guildId, server_name: HS }
    : { connected: true, alias: '#planet-' + a.objectId + ':' + HS, can_create: true, room_id: null, joined: false, guild_id: a.guildId, server_name: HS }) };
  let w = await boot3('#comms/0-1/' + enc(rid('guild')), homeRoom), d = w.document;
  const row = n => d.querySelector('#workspace .mw-list [data-room="' + (n.startsWith('!') ? n : rid(n)) + '"]'), nm = n => row(n).querySelector('.mw-name').textContent, meta = n => (row(n).querySelector('.mw-meta') || {}).textContent || '';
  const fold = () => d.querySelector('#workspace .mw-list [data-quiet]'), rail = k => d.querySelector('.mw-guilds [data-rail="' + k + '"]');
  const quiet = ['e1', 'e2', 'e3', 'e4', 'live1', 'live2', 'trendy2'];

  /* 1 · W9: empty and stale rooms fold into one group at the foot, whichever part of the list is on show */
  check('empty rooms and stale battle rooms are one folded line at the foot (W9)', !!fold() && /^QUIET ?7$/.test(fold().textContent) && fold().getAttribute('aria-expanded') === 'false' && quiet.every(n => !row(n)), fold() && fold().textContent);
  await click(w, fold());
  check('pressed, it opens and says so; the choice is kept on this machine', fold().getAttribute('aria-expanded') === 'true' && quiet.every(n => !!row(n) && !!row(n).dataset.quiet) && w.localStorage.getItem('structs.console.quiet-open') === '1');
  check('nothing was left or deleted by folding', !calls(w, 'matrix_leave').length && !calls(w, 'matrix_membership').length);
  check('a battle room from OCT 8 no longer says LIVE: it is STALE (W9)', nm('live1') === 'BATTLE · SPEARPOINT' && !/LIVE/.test(row('live1').textContent) && /STALE/.test(row('live1').title) && row('live1').dataset.quiet === 'stale', nm('live1') + ' | ' + row('live1').title);
  check('a room with unread, a pinned room and the guild\'s own are never folded', !row('cluster').dataset.quiet && !row('proofs').dataset.quiet && !row('guild').dataset.quiet);
  const hints = ns => ns.map(n => row(n).dataset.apart || '');
  check('the two stale battle rooms and the four empty rooms are each told apart', new Set(hints(['live1', 'live2'])).size === 2 && hints(['live1', 'live2']).every(Boolean) && new Set(hints(['e1', 'e2', 'e3', 'e4'])).size === 4, hints(['live1', 'live2', 'e1', 'e2', 'e3', 'e4']).join(' / '));
  check('every row in the list is one room, once', (() => { const ids = [...d.querySelectorAll('#workspace .mw-list [data-room]')].map(a => a.dataset.room); return new Set(ids).size === ids.length; })());

  /* 3 · rooms named by id */
  check('your own fleet\'s room is YOUR FLEET; the id is on its title (10x: one line per conversation)', nm('fleet') === 'YOUR FLEET' && /FLEET 9-194/.test(row('fleet').title) && !meta('fleet') && /9-194/.test(row('fleet').querySelector('.mw-name').title), nm('fleet') + ' | ' + row('fleet').title);
  check('a fleet is its owner\'s', nm('fleet172') === 'LORRAINE-HAMILTON\'S FLEET' && /FLEET 9-172/.test(row('fleet172').title));
  check('a fleet whose owner has no name keeps its id (no name is made up)', nm('fleet1') === 'FLEET 9-1' && !/9-1/.test(meta('fleet1')));
  check('an unnamed planet is its owner\'s, by one rule, whichever read knew the owner', nm('planet') === 'GRAHAM-EDWARDS\'S PLANET' && nm('planet2') === 'MARILYN-FENWICK\'S PLANET' && /PLANET 2-22432/.test(row('planet').title) && /PLANET 2-39322/.test(row('planet2').title), nm('planet') + ' | ' + nm('planet2'));
  check('the names arrived after the list was first drawn (one read of planet names, cards for the rest)', calls(w, 'mcp_planet_names').some(c => (c.args.ids || []).includes('2-39322')) && calls(w, 'matrix_refs').some(c => c.args.ids.includes('9-172')));
  const mine = d.querySelector('#workspace .mw-list [data-home="2-223"]');
  check('your own planet\'s room is in the list when it exists and you are not in it (P6)', !!mine && mine.querySelector('.mw-name').textContent === 'OYMOP MAJOR' && /PLANET 2-223 · NOT JOINED/.test(mine.title), mine && mine.title);
  check('finding it made and joined nothing', !calls(w, 'matrix_object_room_create').length && !calls(w, 'matrix_join').length);
  await click(w, mine, 150);
  check('it opens the planet\'s conversation', w.location.hash === '#comms/object/2-223' && !calls(w, 'matrix_object_room_create').length);

  /* 2 · duplicates, a guild in Hangul, a long name */
  await click(w, rail('galaxy'), 200);
  check('a pinned room is not listed a second time; the other SN CORP says which service it is on', d.querySelectorAll('#workspace .mw-list [data-room="' + rid('proofs') + '"]').length === 1 && row('proofs').dataset.apart === 'SN.TEST' && row('!sn2:matrix.rekt.test').dataset.apart === 'REKT.TEST', hints(['proofs', '!sn2:matrix.rekt.test']).join(' / '));
  check('a guild named in Hangul keeps its name', nm('hangul') === '우주상사' && row('hangul').getAttribute('aria-label').startsWith('#우주상사'));
  check('a battle room whose lobby can still be open says LIVE and is not folded', nm('liveNow') === 'LIVE · MIRROR MATCH' && !row('liveNow').dataset.quiet);
  await click(w, rail('dm'), 200);
  check('TRENDY is listed once under DIRECT; the empty second conversation is told apart by when it was made', hints(['trendy', 'trendy2']).every(h => /^MADE [A-Z]{3} \d{1,2}$/.test(h)) && new Set(hints(['trendy', 'trendy2'])).size === 2 && !!row('trendy2').dataset.quiet, hints(['trendy', 'trendy2']).join(' / '));
  check('a name in the list wraps instead of being cut (W2: "KILGORE CRABLA – GUIL…")', nm('kilgore') === 'KILGORE CRABLA – GUILD OF THE LONG NAME' && !row('kilgore').querySelector('.el') && row('kilgore').querySelector('.mw-name').classList.contains('ms-wrap'));

  /* 4 · the person beside a direct conversation */
  await go(w, '#comms/0-1/' + enc(rid('reactin'))); await settle(w, 250);
  const side = () => d.querySelector('#workspace [data-person]'), count = (t, re) => (t.match(re) || []).length;
  check('the person is drawn once: portrait, name, guild, and the id a single quiet line (W2: "1-195 / 1-195 / 1-195")', !!side() && side().dataset.person === '1-195' && side().textContent === 'REACTIN1-195 \u00b7\u00a0[OH]' /* r9 N9: id, then tag */ && !!side().querySelector('.pp') && count(side().closest('.sx-sec').textContent, /1-195/g) === 1 && count(side().closest('.sx-sec').textContent, /REACTIN/g) === 1, side() && side().closest('.sx-sec').textContent);
  check('the battle inside is 66 DAYS AGO · STALE, by the rule the list uses', /66 DAYS AGO ·\sSTALE/.test(d.querySelector('#workspace [data-card="sim"]').textContent) && d.querySelector('#workspace [data-card="sim"]').dataset.sim === 'stale');
  await go(w, '#comms/0-1/' + enc(rid('nameless'))); await settle(w, 250);
  check('a player known only by an id shows it once, not as name, tag and sub-line', side().dataset.person === '1-777' && count(side().closest('.sx-sec').textContent, /1-777/g) === 1 && count(d.querySelector('#workspace [data-head]').parentElement.textContent, /1-777/g) === 1, side().closest('.sx-sec').textContent + ' | ' + d.querySelector('#workspace [data-head]').parentElement.textContent);
  await go(w, '#comms/0-1/' + enc(rid('kilgore'))); await settle(w, 250);
  check('a long name wraps in the card; the id and tag are its quiet line (id first, as the header)', side().textContent === 'KILGORE CRABLA – GUILD OF THE LONG NAME1-4410 \u00b7\u00a0[GLN]' && !side().querySelector('.el') && side().querySelectorAll('.ms-wrap').length >= 2);
  await go(w, '#comms/people/1-61'); await settle(w, 300);
  check('People draws its picked player the same way', !!side() && side().textContent === 'TERN1-61 \u00b7\u00a0[OH]' && count(side().closest('.sx-sec').textContent, /TERN/g) === 1, side() && side().closest('.sx-sec').textContent);
}

/* ── Round 3: People sized to the pane ───────────────────────────────────── */
{
  const many = n => Array.from({ length: n }, (_, i) => ({ player_id: '1-' + (5000 + i), username: i === 0 ? 'Lorraine-Hamilton' : 'Abyssal-' + String(i).padStart(4, '0'), tag: 'OH', guild_id: '0-1', pfp_attrs: null, replicant: false }));
  const w = await open({ hash: '#comms/identity', fix: { matrix_people: a => ({ people: many(200), total: 15216, replicants: 0 }) } }), d = w.document;
  let tall = 525;
  Object.defineProperty(w.HTMLElement.prototype, 'clientHeight', { configurable: true, get() { return this.classList && this.classList.contains('sx-body') ? tall : 0; } });
  await go(w, '#comms/people'); await settle(w, 300);
  const rows = () => d.querySelectorAll('#workspace tbody tr').length, pager = () => (text(w).match(/\d+ TO \d+ OF [\d,]+ LISTED OF [\d,]+/) || [''])[0];
  check('the page is as many rows as the pane shows: 20 in a 1680×1050 window, not 12', !!d.querySelector('.sx-body') && rows() === 20 && pager() === '1 TO 20 OF 200 LISTED OF 15,216', rows() + ' ' + pager());
  await click(w, act(d.getElementById('workspace'), 'NEXT'));
  check('NEXT moves by the same page', pager() === '21 TO 40 OF 200 LISTED OF 15,216', pager());
  tall = 400; w.dispatchEvent(new w.Event('resize')); await settle(w, 60);
  check('a smaller window is measured again: 14 rows at 1280×800, the place kept', rows() === 14 && pager() === '15 TO 28 OF 200 LISTED OF 15,216', rows() + ' ' + pager());
  tall = 150; w.dispatchEvent(new w.Event('resize')); await settle(w, 60);
  check('never fewer than eight', rows() === 8, String(rows()));
}

/* ── Round 3 · M2: an attached object goes where the player picks ─────────── */
{
  let w = await open({ hash: '#comms/people' }), d = w.document;
  const dock = () => d.querySelector('.mw-talk'), tabs = () => ((d.querySelector('.mw-talk [data-head]') || {}).textContent || ''), sends = () => calls(w, 'matrix_send').length, n0 = sends();
  const to = root => [...root.querySelectorAll('[data-to] [data-dest]')].map(a => a.dataset.dest + ':' + a.textContent + (a.getAttribute('aria-pressed') === 'true' ? '*' : '')).join(' ');
  w.Shell.talk('10-88'); await settle(w, 250);
  check('an object\'s message icon opens with its owner, attached, and says where else it can go (M2)', /^SABLE$/.test(tabs()) && !!dock().querySelector('[data-attached="10-88"]') && to(dock()) === 'owner:SABLE* guild:#ORBITAL HYDRO', to(dock()));
  check('the line is still a face, one field and SEND', dock().querySelectorAll('input[aria-label="Message"]').length === 1 && !!act(dock(), 'SEND') && !!dock().querySelector('[data-speaker]'));
  await click(w, dock().querySelector('[data-to] [data-dest="guild"]'), 250);
  check('picking the guild\'s room opens it with the object still attached (M2)', /^#ORBITAL HYDRO$/.test(tabs()) && dock().querySelector('[data-attached="10-88"]').textContent === 'PROVIDER 10-88' && to(dock()) === 'owner:SABLE guild:#ORBITAL HYDRO*' && /Eyes on the shield/.test(dock().textContent), tabs() + ' | ' + to(dock()));
  check('nothing was sent, made or joined by picking', sends() === n0 && !calls(w, 'matrix_dm').length && !calls(w, 'matrix_join').length);
  await click(w, dock().querySelector('[data-to] [data-dest="owner"]'), 250);
  check('and back to its owner, still attached', /^SABLE$/.test(tabs()) && !!dock().querySelector('[data-attached="10-88"]'));
  await click(w, dock().querySelector('[data-to] [data-dest="guild"]'), 250);
  await say(w, dock().querySelector('input[aria-label="Message"]'), 'Who rents this?'); await settle(w, 120);
  check('sent in the channel, the attachment travels in that message', sends() === n0 + 1 && last(w, 'matrix_send').args.roomId === rid('guild') && last(w, 'matrix_send').args.body === 'Who rents this? 10-88', JSON.stringify(last(w, 'matrix_send').args));
  check('once sent it is off the line, and the offer of where it goes with it', !dock().querySelector('[data-attached]') && to(dock()) === '');
  w.Shell.messagesDock({ playerId: '1-61' }); await settle(w, 200);
  check('and it does not follow into the next conversation', !dock().querySelector('[data-attached]'));

  /* the chip can be taken off, and then nothing is carried */
  w.Shell.talk('5-2071', '1-61'); await settle(w, 250);
  check('a struct opens with the owner the caller names', /^TERN$/.test(tabs()) && to(dock()) === 'owner:TERN* guild:#ORBITAL HYDRO', to(dock()));
  await click(w, dock().querySelector('[data-attached="5-2071"] [aria-label="Remove 5-2071"]'));
  check('the attachment can be removed, and the TO line goes with it', !dock().querySelector('[data-attached]') && to(dock()) === '');
  w.Shell.messagesDock({ roomId: rid('guild') }); await settle(w, 200);
  check('a removed attachment is not carried', !dock().querySelector('[data-attached]'));

  /* a planet: its own room, its owner, the guild */
  w.Shell.messagesDock({ about: '2-8812' }); await settle(w, 250);
  check('a planet opens in its own room, which is one of three places (M2)', !!dock().querySelector('[data-subject="2-8812"]') && !dock().querySelector('[data-attached]') && to(dock()) === 'room:ASHFALL 2-8812* owner:KESTREL guild:#ORBITAL HYDRO', to(dock()));
  await click(w, dock().querySelector('[data-to] [data-dest="owner"]'), 250);
  check('picked for its owner, the planet is attached there', /^KESTREL$/.test(tabs()) && !!dock().querySelector('[data-attached="2-8812"]') && to(dock()) === 'room:ASHFALL 2-8812 owner:KESTREL* guild:#ORBITAL HYDRO', tabs() + ' | ' + to(dock()));
  await click(w, dock().querySelector('[data-to] [data-dest="room"]'), 250);
  check('back in its own room it is the subject, not an attachment to itself', !!dock().querySelector('[data-subject="2-8812"]') && !dock().querySelector('[data-attached]') && /^room:ASHFALL 2-8812\*/.test(to(dock())));
  w.Shell.talk('2-8812'); await settle(w, 250);
  check('the planet\'s own message icon offers the same places', !!dock().querySelector('[data-subject="2-8812"]') && /^room:ASHFALL 2-8812\* owner:KESTREL guild:/.test(to(dock())), to(dock()));
  check('none of that sent anything', sends() === n0 + 1 && !calls(w, 'matrix_dm').length && !calls(w, 'matrix_object_room_create').length);

  /* in the window: the route, and switching conversation from the list */
  await go(w, '#comms/about/4-4/1-61'); await settle(w, 250);
  const ws = d.getElementById('workspace');
  check('the route opens with the owner named, attached', /TERN/.test(ws.querySelector('[data-head]').textContent) && !!ws.querySelector('[data-attached="4-4"]') && to(ws) === 'owner:TERN* guild:#ORBITAL HYDRO', to(ws));
  await click(w, d.querySelector('.mw-guilds [data-rail="guild"]'), 250);
  await click(w, d.querySelector('.mw-list [data-room="' + rid('cluster') + '"]'), 250);
  check('switching conversation from the list keeps the attachment (M2)', w.location.hash === room('cluster') && d.querySelector('#workspace [data-attached="4-4"]').textContent === 'NORTH RING', w.location.hash);
  await click(w, d.querySelector('#workspace [data-to] [data-dest="guild"]'), 250);
  check('and the TO line still takes it to the guild\'s room', w.location.hash === room('guild') && !!d.querySelector('#workspace [data-attached="4-4"]') && /guild:#ORBITAL HYDRO\*/.test(to(d.getElementById('workspace'))), w.location.hash + ' | ' + to(d.getElementById('workspace')));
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

/* ── E (app round 5): what a person's card lets you sign, in place, in the window ─────────────────────────────
   The window's labels (`messages`, `messages-1-N`) are trusted like the Console's: ADD POWER, SEND and INVITE on a
   person's card, and an amount of Alpha on the line, sign here through their tickets. (The cards' own acts — rent,
   renew, let rent, an ask for power — are sx-chat-cards.) */
{
  const profile = a => ({ entity: { Player: { id: a.player, substationId: a.player === '1-61' ? '4-4' : '4-1', guildId: a.player === '1-1204' ? '0-2' : '0-1' } } });
  const fix = {
    mcp_player_profile: profile,
    mcp_grid_preview: a => ({ ok: true, review_key: 'a'.repeat(64), effect: { station: { share_mw: 2880000, share_after_mw: 9200000 }, source: { spare_mw: 25e9, spare_after_mw: 24.9e9 } }, problems: [] }),
    mcp_grid_act: () => ({ ok: true }),
    mcp_ticket_preview: a => ({ act: a.act, effect: [], signs_words: 'YOU · ONCE', signs_as: { id: '1-194', words: 'MARROW · 1-194' } }),
    mcp_ticket_sign: () => ({ ok: true, result: { words: 'SENT 200g TO SABLE' } }),
    mcp_roster: { rows: [{ player_id: '1-194', role: 'primary' }] }, mcp_profiles_get: { profiles: [], assignments: [] },
    terminal_guild_admin_preview: a => ({ ok: true, guild_id: a.guildId, action: a.action, signed_as: { player_id: '1-194' }, impact: { substation: '4-1', share_now_mw: 5000, share_after_mw: 4998 }, problems: [], warnings: [] }),
    terminal_guild_admin: () => ({ ok: true, tx: 'ABC' }),
  };
  const fl = w => [...w.document.querySelectorAll('.sx-float')], tkt = w => fl(w).at(-1);
  const w = await open({ hash: room('tern'), fix }); await settle(w, 150);
  const dos = w.document.querySelector('[data-do="1-61"]');
  check('10x: the person\'s acts are ONE ACTIONS stack (no DO / MORE split): ADD POWER leads when they are short of it, then SEND ALPHA, CHALLENGE, GAME PROFILE', !!dos && /^ACTIONS/.test(dos.textContent) && !/SHORT OF POWER/.test(dos.textContent) && [...dos.querySelectorAll('a.sui-screen-btn')].map(a => a.textContent).join('|') === 'ADD POWER|SEND ALPHA|CHALLENGE|GAME PROFILE' && !/^(DO|MORE)/m.test([...w.document.querySelectorAll('.mw-ctx .sui-section-tag')].map(t => t.textContent).join('\n')), dos && dos.textContent);
  check('10x: …each a full-width screen button with its icon and its plan; only the first is primary; each says what it does to a reader', [...dos.querySelectorAll('a.ms-act')].every(a => !!a.querySelector('.sui-icon') && !!a.getAttribute('aria-label')) && [...dos.querySelectorAll('a.sui-mod-primary')].map(a => a.dataset.act).join() === 'add-power' && dos.querySelector('[data-act="send"]').getAttribute('aria-label') === 'Send Alpha to TERN' && !!dos.querySelector('[data-act="send"] .icon-send-alpha') && !!dos.querySelector('[data-act="profile"] .icon-link-out'), dos && dos.innerHTML.slice(0, 300));
  check('10x: the person card: portrait large, name, guild tag, id, presence', !!w.document.querySelector('.mw-ctx .ms-who .pp') && w.document.querySelector('.mw-ctx .ms-who .pp').style.width === '56px' && /TERN/.test(w.document.querySelector('.mw-ctx .ms-who').textContent) && /1-61/.test(w.document.querySelector('.mw-ctx .ms-who').textContent) && !!w.document.querySelector('.mw-ctx .ms-who [data-seen]'), w.document.querySelector('.mw-ctx .ms-who') && w.document.querySelector('.mw-ctx .ms-who').textContent);
  {
    const wQ = await open({ hash: room('tern'), fix }); await settle(wQ, 150);
    const q = wQ.document.querySelector('[data-do="1-61"]');
    await click(wQ, act(q, 'GAME PROFILE'), 80);
    check('10x / r4 R4-13: GAME PROFILE (never OPEN PROFILE beside the head\'s PROFILE) opens their one page (in the Console)', !!last(wQ, 'open_console_window') && last(wQ, 'open_console_window').args.route === 'lab/dossier/1-61', JSON.stringify(last(wQ, 'open_console_window')));
    await click(wQ, act(q, 'CHALLENGE'), 80);
    check('10x: CHALLENGE opens a battle with them in the simulator', !!last(wQ, 'sim_address_open') && last(wQ, 'sim_address_open').args.playerId === '1-61', JSON.stringify(last(wQ, 'sim_address_open')));
    const wR = await open({ hash: '#comms/dm/1-88', fix }); await settle(wR, 250);
    const r = wR.document.querySelector('[data-do="1-88"]');
    check('review #13 / r5 R5-11: one fixed order (SEND ALPHA, CHALLENGE, GAME PROFILE); toward a rival CHALLENGE is the primary, SEND ALPHA secondary; no INVITE', !!r && [...r.querySelectorAll('a.sui-screen-btn')].map(a => a.textContent).join('|') === 'SEND ALPHA|CHALLENGE|GAME PROFILE' && [...r.querySelectorAll('a.sui-mod-primary')].map(a => a.dataset.act).join() === 'challenge', r && r.textContent);
  }
  await click(w, act(dos, 'ADD POWER'), 150);
  let tk = tkt(w);
  check('E: ADD POWER is a ticket over the conversation, to their station; nothing leaves the window', !!tk && /ADD POWER FOR TERN/.test(tk.textContent) && /TOSTATION 4-4/.test(tk.textContent) && !calls(w, 'open_console_window').length, tk && tk.textContent);
  type(w, tk.querySelector('input'), '6.4 KW'); await settle(w, 100);
  const gp = last(w, 'mcp_grid_preview');
  check('E: …previewed as typed, from your spare to their station', !!gp && gp.args.act === 'allocate' && gp.args.args.to === '4-4' && gp.args.args.power_mw === 6400000, JSON.stringify(gp && gp.args));
  await click(w, act(tk, 'ALLOCATE'), 200);
  check('E: …and signs in place', last(w, 'mcp_grid_act') && last(w, 'mcp_grid_act').args.act === 'allocate' && /POWER ADDED/.test(tkt(w).textContent), tkt(w) && tkt(w).textContent);
  await click(w, act(tkt(w), 'CLOSE') || act(tkt(w), 'DONE') || tkt(w), 60);
  const wS = await open({ hash: room('sable'), fix }); await settle(wS, 150);
  const sDo = wS.document.querySelector('[data-do="1-1204"]');
  check('E: someone outside your guild can be invited from their card (INVITE before CHALLENGE in the one stack)', !!sDo && !!act(sDo, 'INVITE') && !/ADD POWER/.test(sDo.textContent) && [...sDo.querySelectorAll('a.sui-screen-btn')].map(a => a.textContent).join('|') === 'SEND ALPHA|INVITE|CHALLENGE|GAME PROFILE', sDo && sDo.textContent);
  await click(wS, act(sDo, 'INVITE'), 150);
  tk = tkt(wS);
  check('E: INVITE names who, where they land, that they pay nothing', !!tk && /INVITE SABLE/.test(tk.textContent) && /LANDS ON4-1/.test(tk.textContent) && /THEY PAYNOTHING/.test(tk.textContent), tk && tk.textContent);
  await click(wS, act(tk, 'INVITE'), 200);
  check('E: …signed as you for your guild, here', last(wS, 'terminal_guild_admin') && last(wS, 'terminal_guild_admin').args.action === 'invite' && last(wS, 'terminal_guild_admin').args.guildId === '0-1' && !calls(wS, 'open_console_window').length);
  const wP = await open({ hash: room('sable'), fix }); await settle(wP, 150);
  await click(wP, act(wP.document.querySelector('[data-do="1-1204"]'), 'SEND ALPHA'), 150);
  tk = tkt(wP);
  check('E: SEND on the person card is a ticket over the conversation', !!tk && /SEND ALPHA TO SABLE/.test(tk.textContent) && /FROM/.test(tk.textContent), tk && tk.textContent);
  /* 10x SEND: the amount a proper field with the α unit after it and quick amounts; FROM a radio per source with
     what it holds; LEAVES live; the plan on the commit, shut with its reason until the amount is valid. */
  const amt = tk.querySelector('input[aria-label="Amount to send"]'), commit = () => [...tk.querySelectorAll('a.sui-screen-btn.sui-mod-primary')].pop();
  check('10x SEND / r3 R3-5: AMOUNT is its own field, the gram unit after it; the coins you hold named over it (ALPHA · TIDE), quick amounts 10g · 100g · 1kg · MAX', !!amt && amt === tk.querySelector('input') && tk.querySelector('.ms-send-unit').textContent === 'g' && tk.querySelector('.ms-send-coins').textContent === 'ALPHATIDE' && [...tk.querySelectorAll('[data-quick]')].map(c => c.dataset.quick).join(' ') === '10g 100g 1kg MAX', tk.querySelector('.ms-send-amount') && tk.querySelector('.ms-send-amount').textContent);
  check('10x SEND: FROM is a radio per source with what each holds (you, the treasury you sign for; never one you cannot spend)', [...tk.querySelectorAll('[data-from]')].map(r => r.dataset.from).join() === 'you,0-1' && /YOU2\.41kg/.test(tk.querySelector('[data-from="you"]').textContent) && /ORBITAL HYDRO TREASURY12\.40kg/.test(tk.querySelector('[data-from="0-1"]').textContent) /* M8: readings; the exact figure on the row's title */ && /2,418\.5g/.test(tk.querySelector('[data-from="you"] label').title) && tk.querySelector('[data-from="you"] input').checked && !tk.querySelector('[data-from="0-15"]'), tk.querySelector('.ms-send-from') && tk.querySelector('.ms-send-from').textContent);
  check('review #4/#10/#23: the field has no placeholder (a lone pixel 0 read as an icon); SIGNS AS has its own row from the start (— until checked); their face is in the title tab, not on the TO row', amt.placeholder === '' && [...tk.querySelectorAll('.sx-ticket-row')].some(r => /^SIGNS\sAS\u2014$/.test(r.textContent) && r.style.display !== 'none') /* r9 N7: the row always stands (— until an amount), so ARRIVES never moves */ && !!tk.querySelector('.sui-section-tag.ms-send-tag > .pp') && !tk.querySelector('.ms-send-to .pp'), tk.textContent);
  check('r2 N9: CANNOT BE TAKEN BACK is one piece that never leaves BACK alone; the coin chips are one height (CSS)', !!tk.querySelector('.ms-nowrap') && tk.querySelector('.ms-nowrap').textContent === 'CANNOT BE TAKEN BACK');
  check('r3 R3-3: TO is in the window\'s colour for who they are (Sable serves a rival guild: never our teal)', tk.querySelector('.ms-send-to').dataset.stance !== 'primary' && !tk.querySelector('.ms-send-to .sui-text-primary'), tk.querySelector('.ms-send-to').outerHTML);
  check('r3 R3-4: the typed amount is drawn as typed, in the reading face (1mg is not 1Mg)', amt.classList.contains('sui-text-tiny') && amt.classList.contains('ms-send-typed') && !amt.classList.contains('sui-text-label'));
  type(wP, amt, '1MG'); await settle(wP, 60);
  check('r3 R3-4: MG is asked about, never guessed (mg or Mg); KG and G are read whatever their case', /MG IS mg \(MILLIGRAMS\) OR Mg \(MEGAGRAMS\)/.test(tk.textContent) && commit().getAttribute('aria-disabled') === 'true', tk.textContent);
  { const mg = tk.querySelector('[data-mg]'), us = mg ? [...mg.querySelectorAll('small.sui-unit.sx-g')].map(x => x.textContent) : [];
    check('r4 R4-3: the MG question draws mg and Mg in the unit\'s own type, their case kept (the label face capitalises the rest)', us.join(' ') === 'mg Mg', mg && mg.innerHTML); }
  type(wP, amt, '1.5kg'); await settle(wP, 60);
  check('r4 R4-8: a typed amount that carries its unit ("1.5kg") is not followed by a second g', tk.querySelector('.ms-send-unit').hidden === true);
  type(wP, amt, '0.001KG'); await settle(wP, 350);
  check('r4 R4-10: …checked, then a new figure: the commit stays open and SIGNS AS keeps its answer while the new one is asked for (no flicker)', (type(wP, amt, '0.002KG'), commit().getAttribute('aria-disabled') !== 'true' && /SIGNS\sASMARROW/.test(tk.textContent)), tk.textContent);
  await settle(wP, 350);
  type(wP, amt, '0.001KG'); await settle(wP, 350);
  check('r3 R3-4: …0.001KG is 1g', commit().textContent === 'SEND 1g TO SABLE', commit().textContent);
  type(wP, amt, '');  await settle(wP, 60);
  check('10x SEND: with no amount the commit is shut and says why; LEAVES is what you hold', !!commit() && commit().getAttribute('aria-disabled') === 'true' && commit().textContent === 'SEND' && /NAME AN AMOUNT/.test(tk.textContent) && /LEAVES2,418\.5g/.test(tk.textContent) && /ARRIVESAT ONCE, CANNOT BE TAKEN BACK/.test(tk.textContent), tk.textContent);
  type(wP, amt, '99999'); await settle(wP, 80);
  check('10x SEND: more than you hold is said on LEAVES and the commit stays shut, before anything is checked', /LEAVESMORE THAN YOU HOLD/.test(tk.textContent) && commit().getAttribute('aria-disabled') === 'true' && !calls(wP, 'mcp_ticket_preview').some(c => c.args.args && c.args.args.to && c.args.args.to[0].amount === 99999000000), tk.textContent);
  check('r9 N6: the figure keeps the prompt\'s inset focused or not, and the unit the same inset at the far end', /\.ms-send-line > \.ms-send-field > input \{ padding-inline-end: 64px; padding-left: 24px; \}/.test(readFileSync(new URL('../../frontend/console/kit.css', import.meta.url), 'utf8')));
  check('r8 R7-9: the unit sits inside the amount field, on its rule (one framed field, not a bare rule with a unit floating over it)', !!amt.closest('.ms-send-field') && !!amt.closest('.ms-send-field').querySelector('.ms-send-unit'));
  await click(wP, tk.querySelector('[data-quick="100g"]'), 20);
  { const row = [...tk.querySelectorAll('.sx-ticket-row')].find(r => /^SIGNS\sAS/.test(r.textContent));
    check('r7 R7-9: a valid amount reserves the SIGNS AS row at once (CHECKING until the signer answers); a quick amount leaves the keys in AMOUNT', !!row && row.style.display !== 'none' && /CHECKING|MARROW/.test(row.textContent) && wP.document.activeElement === amt, row && row.textContent); }
  await settle(wP, 330);
  check('10x SEND: a quick amount fills the field; LEAVES follows; the commit carries the plan once the backend checked it', amt.value === '100' && /LEAVES2,318\.5g/.test(tk.textContent) && commit().textContent === 'SEND 100g TO SABLE' && commit().getAttribute('aria-disabled') !== 'true' && /SIGNS\sASMARROW · 1-194/.test(tk.textContent), commit().textContent + ' ' + tk.textContent);
  await click(wP, tk.querySelector('[data-quick="MAX"]'), 350);
  check('10x SEND: MAX is all of it, every digit; it leaves 0g', amt.value === '2,418.5' && /LEAVES0g/.test(tk.textContent) && tk.querySelector('[data-fact]') === null && tk.querySelector('.ms-send-amount').parentElement && [...tk.querySelectorAll('.sx-ticket-value')].some(v => v.textContent === '0g' && v.classList.contains('sui-text-warning')) && commit().textContent === 'SEND 2,418.5g TO SABLE', amt.value + ' ' + commit().textContent);
  const tr = tk.querySelector('[data-from="0-1"] input'); tr.checked = true; tr.dispatchEvent(new wP.Event('change', { bubbles: true })); await settle(wP, 350);
  check('10x SEND: from the treasury it is a VaultSend from that guild, checked as typed; the unit is g only (the treasury holds no other coin)', last(wP, 'mcp_ticket_preview').args.act === 'guild_send' && last(wP, 'mcp_ticket_preview').args.args.guild === '0-1' && tk.querySelector('.ms-send-unit').textContent === 'g' && !!tk.querySelector('.ms-send-unit small.sui-unit.sx-g'), JSON.stringify(last(wP, 'mcp_ticket_preview').args));
  const you = tk.querySelector('[data-from="you"] input'); you.checked = true; you.dispatchEvent(new wP.Event('change', { bubbles: true })); await settle(wP, 50);
  type(wP, amt, '1.5kg'); await settle(wP, 350);
  check('grams: an amount typed with its unit is read exactly (1.5kg is 1,500g); the plan says it in grams', last(wP, 'mcp_ticket_preview').args.args.to[0].amount === 1500000000 && commit().textContent === 'SEND 1,500g TO SABLE', commit().textContent);
  type(wP, amt, '250mg'); await settle(wP, 350);
  check('grams: …below a gram too (250mg)', last(wP, 'mcp_ticket_preview').args.args.to[0].amount === 250000 && commit().textContent === 'SEND 250mg TO SABLE', commit().textContent);
  type(wP, amt, '200'); await settle(wP, 350);
  await click(wP, commit(), 200);
  const ts = last(wP, 'mcp_ticket_sign');
  check('E: …PlayerSend signs in place', !!ts && ts.args.act === 'send' && ts.args.args.to[0].player === '1-1204' && ts.args.args.to[0].amount === 200000000, JSON.stringify(ts && ts.args));
  check('E: no DOSSIER word is left in Messages', !/DOSSIER/.test(readFileSync(new URL('../../frontend/console/room-messages.js', import.meta.url), 'utf8').replace(/dataset\.dossier|data-dossier|Shell\.dossier|K\.dossier/g, '')));
  check('no markup from strings in Messages or its window', !/innerHTML|outerHTML|insertAdjacentHTML/.test(readFileSync(new URL('../../frontend/console/room-messages.js', import.meta.url), 'utf8') + readFileSync(new URL('../../frontend/console/messages-window.js', import.meta.url), 'utf8')));
}


done();
