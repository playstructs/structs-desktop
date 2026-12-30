// The Messages window (frontend/console/messages.html, on Structs.Tel): a conversation and everything said in one.
// The channel list and the log, sending and retrying, live events, reactions, replies, delete, the "/" commands, Ping,
// threads, how a run of lines reads, attaching an object, a guild invitation, and what a person's profile lets you sign.
// Its other half (addresses, the directory, search, new messages, channels, identity, connection, names) is
// sx-messages-pages. Run from the repo root: node scripts/harness-tests/sx-messages.test.mjs
import { bootWindow, calls, go, settle, check, done } from './_sx.mjs';

const HS = 'matrix.oh.test', ME = '@1-194:' + HS, rid = n => '!' + n + ':' + HS, enc = encodeURIComponent;
const room = (name, tail) => '#comms/0-1/' + enc(rid(name)) + (tail || '');
/* (No live raid unless a check brings one, and the side screen open: it starts shut in a window this narrow.) */
async function open({ hash = '#comms', fix = {}, side = true, ms = 180 } = {}) {
  return bootWindow({ hash, fix, ms, before: w => {
    /* (jsdom has no CSS.escape; every webview does.) */
    w.CSS = w.CSS || { escape: x => String(x).replace(/[^\w-]/g, c => '\\' + c) };
    w.__BASE_RAIDS__ = w.__FIX__.mcp_raids; if (!fix.mcp_raids) w.__FIX__.mcp_raids = { raids: [] };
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
const line = w => w.document.querySelector('.tel-main [aria-label="Message"]');
const last = (w, cmd) => calls(w, cmd).pop();
const has = async (w, f) => { for (let n = 0; n < 40 && !f(); n++) await settle(w, 25); return !!f(); };
const menu = w => w.document.querySelector('.tel-popmenu'), item = (w, a) => menu(w) && menu(w).querySelector('.item[data-act="' + a + '"]');
const items = w => (menu(w) ? [...menu(w).querySelectorAll('.item')].map(a => a.dataset.act).join(' ') : '');
const ev = (w, id) => w.document.querySelector('.tel-log [data-event="' + id + '"]');
const tool = (w, id, label) => ev(w, id).querySelector('.tel-tools [aria-label="' + label + '"]');
const doMsg = async (w, id, a) => { await click(w, tool(w, id, 'More')); await click(w, item(w, a)); };
const art = n => !!n.querySelector('img, .sui-icon');
/* The heads of the portraits drawn in a node, in order (kit's own drawing: a player's part numbers, never a path). */
const heads = n => [...n.querySelectorAll('.tel-face img')].map(i => (/pfp_head_(\d+)/.exec(i.getAttribute('src')) || [])[1]).filter(Boolean).join();
const float = w => w.document.querySelector('.sx-float'), ticket = w => w.document.querySelector('.sx-ticket');
const closeTicket = async w => { const b = ticket(w) && [...ticket(w).querySelectorAll('a')].find(a => /^(CANCEL|CLOSE|DONE)$/.test(a.textContent.trim())); if (b) await click(w, b, 60); };

/* ── The list, a conversation, the log ───────────────────────────────────── */
{
  const w = await open({ hash: room('tern') }), d = w.document;
  const row = n => d.querySelector('.tel-side [data-room="' + rid(n) + '"]'), groups = () => [...d.querySelectorAll('.tel-side [data-group]')].map(c => c.dataset.group).join(' ');
  const count = n => words(row(n).querySelector('.tel-count')), side = () => d.querySelector('.tel-panel');
  check('the guild\'s key on the rail carries its channels\' unread, without machine traffic', words(d.querySelector('.tel-railbar [data-scope="guild"] .tel-count')) === '8', words(d.querySelector('.tel-railbar')));
  check('the window draws no Console tabs (the directory, search and identity are its pages)', !d.querySelector('#tel .sui-screen-nav-item'));
  check('the conversation that named you opens, the guild\'s channels in the list beside it', row('tern').getAttribute('aria-current') === 'true' && /Can you cover Dockside\?/.test(text(w)) && groups() === 'guild:invited guild:rooms guild:kept guild:objects guild:direct', groups());
  check('reading a conversation clears its mark in the list', await has(w, () => words(row('tern')) === 'TERN') && !/unread|named you/.test(row('tern').getAttribute('aria-label')), row('tern').getAttribute('aria-label'));
  check('opening a conversation marks it read', last(w, 'matrix_mark_read') && last(w, 'matrix_mark_read').args.eventId === '$d2' && last(w, 'matrix_mark_read').args.expectedActor === ME);

  await go(w, room('guild')); await settle(w, 100);
  const g = text(w), lt = words(d.querySelector('.tel-side .tel-list'));
  check('the list groups conversations, an invitation first, in one fixed order', groups() === 'guild:invited guild:rooms guild:kept guild:objects guild:direct', groups());
  check('the list names channels, places and people', /ORBITAL HYDRO/.test(lt) && /ASHFALL/.test(lt) && /TERN/.test(lt) && /WAR ROOM/.test(lt), lt);
  check('machine channels are not listed', !/WORK BUS/.test(lt));
  check('an unread channel carries its count', words(row('cluster').querySelector('.tel-name')) === 'CLUSTER' && count('cluster') === '6' && row('cluster').getAttribute('aria-label') === 'CLUSTER, 6 unread', words(row('cluster')));
  check('the channel is named with its topic, how many are on the line, and its acts', words(d.querySelector('.tel-main > .tel-tab .tel-title')) === 'ORBITAL HYDRO' && words(d.querySelector('.tel-main > .tel-tab .topic')) === 'Guild channel · 4 on the line' && [...d.querySelectorAll('.tel-main > .tel-tab .acts [data-act]')].map(a => a.dataset.act).join() === 'ping,people,more', words(d.querySelector('.tel-main > .tel-tab')));
  check('messages are drawn with who said them', words(ev(w, '$g1').querySelector('.who .tel-name')) === 'TERN' && /North Ring is full/.test(words(ev(w, '$g1'))) && words(ev(w, '$g2').querySelector('.who .tel-name')) === 'ILEX' && /Two starfighters on station/.test(words(ev(w, '$g2'))) && /TERN ?OH/.test(words(ev(w, '$g1').querySelector('.who'))));
  check('a run from one sender is collapsed under one name', ev(w, '$g1b').classList.contains('cont') && !ev(w, '$g1b').querySelector('.who') && !ev(w, '$g1b').querySelector('.tel-face') && words(ev(w, '$g1b').querySelector('.words')) === 'Water fleets only.');
  check('your own message says your name, once, in your colour, never YOU as well', words(ev(w, '$g3').querySelector('.who .tel-name')) === 'MARROW' && ev(w, '$g3').classList.contains('mine') && !/\bYOU\b/.test(words(ev(w, '$g3'))), words(ev(w, '$g3')));
  /* (Two day lines whatever the hour: just after midnight the older day reads as a date and the newer as Yesterday.) */
  const days = [...d.querySelectorAll('.tel-log .tel-day')].map(n => words(n).replace(/^EARLIER ?/, ''));
  check('days and the unread line divide the log', new Set(days).size >= 2 && days.every(x => /^(Today|Yesterday|[A-Z]{3} \d{1,2})/i.test(x)) && words(d.querySelector('.tel-log [data-new]')) === '2 NEW TRANSMISSIONS', days.join('|') + ' ' + words(d.querySelector('[data-new]')));
  check('the unread line stands over the first unread message', d.querySelector('.tel-log [data-new]').nextElementSibling === ev(w, '$g7') || ev(w, '$g7').compareDocumentPosition(d.querySelector('.tel-log [data-new]')) & 2);
  check('a reply quotes what it answers', words(ev(w, '$g2').querySelector('.quote')) === 'Tern: North Ring is full.');
  check('thread replies are counted on their root, not drawn in the channel', /3 REPLIES/.test(words(ev(w, '$g2').querySelector('.tel-replies'))) && !ev(w, '$t1'));
  check('reactions show their counts, yours marked', words(ev(w, '$g1').querySelector('.tel-react.mine')) === '3' && ev(w, '$g1').querySelector('.tel-react.mine').getAttribute('aria-pressed') === 'true' && ev(w, '$g1').querySelectorAll('.tel-react').length === 2);
  const chip = ev(w, '$g1').querySelector('[data-ref="2-8812"]');
  check('an object named in a message unfurls as a chip under it: its name, its state, one verb', /^ASHFALL ?RAIDED ?WATCH/.test(words(chip)) && chip.dataset.kind === 'planet', words(chip));
  await click(w, chip.querySelector('.tel-chip'), 100);
  check('pressing the chip opens its readings in place', !!ev(w, '$g1').querySelector('[data-ref="2-8812"] .tel-card') && /62/.test(words(ev(w, '$g1').querySelector('[data-ref="2-8812"]'))) && /418g/.test(words(ev(w, '$g1').querySelector('[data-ref="2-8812"]'))), words(ev(w, '$g1').querySelector('[data-ref="2-8812"]')));
  check('a message body is never markup', !ev(w, '$g5').querySelector('.said img, .said b, .said script') && words(ev(w, '$g5').querySelector('.words')) === '<img src=x onerror=alert(1)> <b>bold</b>');
  check('an edited message says so', /edited/.test(words(ev(w, '$g5').querySelector('.tel-edited'))));
  check('a removed message leaves a line', /transmission withdrawn/.test(words(ev(w, '$g6'))) && ev(w, '$g6').classList.contains('tel-play'));
  const pc = ev(w, '$g4').querySelector('[data-kind="ping"]');
  check('a ping lands as its card: the call, what it is about, the caller\'s note', /NEEDS POWER/.test(words(pc)) && /NORTH RING/.test(words(pc)) && /use Dockside/.test(words(pc)), words(pc));
  check('a channel never says who has seen your last message', !/\bSeen\b/i.test(words(d.querySelector('.tel-conv'))));
  check('the side screen reads who is on the line and what is pinned', /On the line ?4/.test(words(side())) && /Pinned ?1/.test(words(side())) && !!side().querySelector('.pins [data-pinned="$g1"]'), words(side()));
  check('images wait to be asked for', !ev(w, '$g7').querySelector('.tel-media img:not(.tel-icon)') && !calls(w, 'matrix_media').length);
  await click(w, act(ev(w, '$g7'), 'SHOW'));
  check('an image only ever comes from the desktop app as data', last(w, 'matrix_media').args.mxc === 'mxc://' + HS + '/shield' && ev(w, '$g7').querySelector('.tel-media img:not(.tel-icon)').src.startsWith('data:image/png'));

  /* the more menu of an object */
  await click(w, ev(w, '$g1').querySelector('[data-ref="2-8812"] [aria-label="More for ASHFALL"]'));
  check('the more menu of an object holds its other verbs', /OPEN/.test(words(menu(w))) && /CHANNEL/.test(words(menu(w))) && /COPY ID/.test(words(menu(w))) && /PING ABOUT IT/.test(words(menu(w))) && !/DOSSIER/.test(words(menu(w))), words(menu(w)));
  key(w, menu(w).querySelector('.item'), 'Escape'); await settle(w, 40);
  check('Escape puts a menu away and gives the keys back to what opened it', !menu(w) && d.activeElement === ev(w, '$g1').querySelector('[aria-label="More for ASHFALL"]'), d.activeElement && d.activeElement.outerHTML.slice(0, 90));

  /* sending */
  const before = calls(w, 'matrix_send').length;
  let release;
  w.__FIX__.matrix_send = () => new Promise(r => { release = () => r({ event_id: '$mine1', msgtype: 'm.text', mentioned: 0 }); });
  type(w, line(w), 'Four slots free at Dockside.'); key(w, line(w), 'Enter'); await settle(w, 60);
  check('a send shows at once, before the server answers', /Four slots free at Dockside\./.test(text(w)) && /Transmitting…/.test(text(w)) && line(w).value === '');
  release(); await settle(w, 60);
  const s = last(w, 'matrix_send').args;
  check('send goes to the channel as the account on screen', calls(w, 'matrix_send').length === before + 1 && s.roomId === rid('guild') && s.guildId === '0-1' && s.expectedActor === ME && s.body === 'Four slots free at Dockside.' && s.msgtype === 'm.text', JSON.stringify(s));
  check('the sent message settles in place', !/Transmitting…/.test(text(w)) && !!ev(w, '$mine1'));
  w.__EMIT__('matrix::timeline', { guild_id: '0-1', room_id: rid('guild'), messages: [{ event_id: '$mine1', sender: ME, sender_name: 'Marrow', body: 'Four slots free at Dockside.', kind: 'text', self: true, admin: false, ts: Date.now() }] });
  await settle(w);
  check('the echo from the server does not double it', d.querySelectorAll('[data-event="$mine1"]').length === 1 && (text(w).match(/Four slots free at Dockside\./g) || []).length === 1);

  w.__FIX__.matrix_send = () => { throw new Error('Comms is not connected — open Comms to sign in'); };
  await say(w, line(w), 'Second try.');
  check('a failed send stays on screen in the backend\'s words', /Second try\./.test(text(w)) && /Not transmitted · Comms is not connected/i.test(text(w)) && !!act(d.querySelector('.tel-msg.failed'), 'RETRY'), text(w).slice(-300));
  w.__FIX__.matrix_send = () => ({ event_id: '$mine2', msgtype: 'm.text', mentioned: 0 });
  await click(w, act(d.querySelector('.tel-msg.failed'), 'RETRY'));
  check('retry sends the same words again', last(w, 'matrix_send').args.body === 'Second try.' && !/Not transmitted/.test(text(w)) && !!ev(w, '$mine2'));

  /* live events */
  const emit = (name, p) => w.__EMIT__('matrix::' + name, Object.assign({ guild_id: '0-1', room_id: rid('guild') }, p));
  emit('timeline', { messages: [{ event_id: '$live1', sender: '@1-61:' + HS, sender_name: 'Tern', sender_tag: 'OH', body: 'Hold the line.', kind: 'text', self: false, admin: false, ts: Date.now() }] });
  check('a message that arrives is drawn', await has(w, () => ev(w, '$live1') && /Hold the line\./.test(words(ev(w, '$live1')))));
  await settle(w, 60);
  check('and read, since you are looking at it', last(w, 'matrix_mark_read').args.eventId === '$live1');
  emit('timeline', { room_id: rid('cluster'), messages: [{ event_id: '$else', sender: '@1-61:' + HS, sender_name: 'Tern', body: 'Elsewhere.', kind: 'text', self: false, admin: false, ts: Date.now() }] });
  await settle(w, 60);
  check('a message for another channel stays out', !/Elsewhere\./.test(text(w)));
  emit('edited', { actor: ME, event_id: '$live1', body: 'Hold the line, all of you.' });
  emit('reactions', { actor: ME, event_id: '$live1', reactions: [{ key: ':okay:', count: 4, mine: false, who: [] }] });
  emit('typing', { names: ['Ilex'] });
  await settle(w, 60);
  check('an edit, a reaction and typing arrive live', /Hold the line, all of you\./.test(words(ev(w, '$live1'))) && /edited/.test(words(ev(w, '$live1'))) && words(ev(w, '$live1').querySelector('.tel-react')) === '4' && /Ilex is transmitting…/i.test(text(w)), words(ev(w, '$live1')));
  emit('redacted', { actor: ME, event_id: '$live1' }); await settle(w, 60);
  check('a removal arrives live', /transmission withdrawn/.test(words(ev(w, '$live1'))) && !/Hold the line, all/.test(text(w)));
  emit('sync_health', { ok: false, reason: 'timeout' }); await settle(w, 60);
  const banner = () => d.querySelector('.tel-top .tel-banner');
  check('a stalled link says so and offers a way back', !!banner() && /Link lost/.test(words(banner())) && !!act(banner(), 'TRY NOW'), words(d.querySelector('.tel-top')));
  emit('sync_health', { ok: true }); await settle(w, 60);
  check('and clears when it recovers', !banner() && !/Link lost/.test(text(w)));

  /* reactions, replies, delete */
  await click(w, ev(w, '$g1').querySelector('.tel-react.mine'));
  const rx = last(w, 'matrix_react').args;
  check('pressing your reaction takes it back', rx.eventId === '$g1' && rx.key === ':raid:' && rx.on === false && rx.expectedActor === ME && !ev(w, '$g1').querySelector('.tel-react.mine'), JSON.stringify(rx));
  await doMsg(w, '$g2', 'reply');
  check('a reply shows what it answers above the line, and hands you the line', /ILEX/i.test(words(d.querySelector('.tel-line'))) && /REPLY/i.test(words(d.querySelector('.tel-line'))) && d.activeElement === line(w), words(d.querySelector('.tel-line')));
  await say(w, line(w), 'I have it.');
  const rp = last(w, 'matrix_send').args;
  check('a reply names the message it answers', rp.replyTo && rp.replyTo.eventId === '$g2' && rp.replyTo.sender === '@1-322:' + HS && rp.body === 'I have it.', JSON.stringify(rp));
  await doMsg(w, '$g3', 'delete');
  check('deleting asks first: nothing is sent yet', /DELETE MESSAGE/.test(words(float(w))) && !calls(w, 'matrix_redact').length);
  await click(w, act(float(w), 'DELETE'));
  check('delete removes that message as you', last(w, 'matrix_redact').args.eventId === '$g3' && last(w, 'matrix_redact').args.expectedActor === ME);
  /* (A delete answers with no words of its own: its ticket puts itself away, no DONE to press.) */
  check('the delete ticket closes by itself once done', await has(w, () => !float(w)));
  check('and the channel shows it gone', /transmission withdrawn/.test(words(ev(w, '$g3'))));
  /* editing: your own message only, on the line, sent as an edit of it */
  await click(w, tool(w, '$mine2', 'More'));
  check('your own message can be edited or deleted; another player\'s cannot be edited', /\bedit\b/.test(items(w)) && /\bdelete\b/.test(items(w)), items(w));
  await click(w, item(w, 'edit'));
  check('EDIT puts the words back on the line', line(w).value === 'Second try.', line(w).value);
  await say(w, line(w), 'Third try.');
  check('and sending changes that message, it does not send another', last(w, 'matrix_edit') && last(w, 'matrix_edit').args.eventId === '$mine2' && last(w, 'matrix_edit').args.body === 'Third try.' && /Third try\./.test(words(ev(w, '$mine2'))), JSON.stringify(last(w, 'matrix_edit') && last(w, 'matrix_edit').args));

  /* the line is a command line */
  const sends = calls(w, 'matrix_send').length;
  type(w, line(w), '/'); await settle(w, 120);
  const pal = () => d.querySelector('.tel-line .ms-pal'), palCmds = () => [...pal().querySelectorAll('.ms-cmd')].map(a => a.dataset.cmd).join(' ');
  const palGroups = () => [...pal().querySelectorAll('.ms-cmd-group')].map(x => x.textContent).join(' '), picked = () => (pal().querySelector('.ms-cmd[aria-selected="true"]') || {}).dataset;
  check('"/" opens the palette, grouped GAME · TALK · GO · CHANNEL · MODERATE; a row is the command, what it takes and a phrase of six words at most', !pal().hidden && /^GAME TALK GO CHANNEL MODERATE$/.test(palGroups()) && pal().querySelector('[data-cmd="/send"] .ms-cmd-arg').textContent === 'player amount' && pal().querySelector('[data-cmd="/send"] .ms-cmd-name').textContent === '/send' && [...pal().querySelectorAll('.ms-cmd-say')].every(x => x.textContent && x.textContent.split(' ').length <= 6), palGroups() + ' / ' + palCmds());
  check('…above the line, which owns it as a list', pal().compareDocumentPosition(line(w)) & w.Node.DOCUMENT_POSITION_FOLLOWING && !pal().contains(line(w)) && pal().getAttribute('role') === 'listbox' && line(w).getAttribute('aria-controls') === pal().id && line(w).getAttribute('aria-expanded') === 'true');
  check('only what works here: the channel\'s moderation (your power is 100), pins (you may pin), no guild invite, guild kick or rally (no such right)', ['/kick', '/ban', '/pin', '/unpin', '/mute', '/leave', '/ping', '/power', '/me', '/send', '/raid', '/challenge'].every(c => palCmds().split(' ').includes(c)) && !['/invite', '/gkick', '/rally'].some(c => palCmds().split(' ').includes(c)), palCmds());
  type(w, line(w), '/p'); await settle(w, 30);
  check('typing filters it, in group order', palCmds() === '/ping /power /profile /pin' && picked().cmd === '/ping', palCmds());
  key(w, line(w), 'ArrowDown');
  check('↓ walks it', picked().cmd === '/power' && line(w).getAttribute('aria-activedescendant') === pal().querySelector('[data-cmd="/power"]').id);
  key(w, line(w), 'Tab');
  check('Tab completes the one picked, and its row stays as the reminder of what it takes', line(w).value === '/power ' && palCmds() === '/power' && pal().classList.contains('ms-pal-one'), line(w).value + ' | ' + palCmds());
  type(w, line(w), '/j'); await settle(w, 30);
  check('a name a command also answers to finds it (/j is /join)', palCmds() === '/join');
  key(w, line(w), 'Escape');
  check('Escape puts the palette away and keeps the line', pal().hidden && line(w).value === '/j');
  type(w, line(w), '/wh'); key(w, line(w), 'Tab');
  check('Tab completes a command (/whois is /profile: one row, two names)', line(w).value === '/profile ');
  /* /help: the same list, in the log, for you alone. */
  const sent0 = calls(w, 'matrix_send').length;
  type(w, line(w), '/he'); await settle(w, 30); key(w, line(w), 'Enter'); await settle(w, 120);
  const help = d.querySelector('.tel-main [data-help]'), helpGroups = () => [...help.querySelectorAll('.tel-sec')].map(x => words(x).toUpperCase());
  check('/help: Enter on a command that takes nothing runs it: the grouped list, for you only, with nothing sent', !!help && /Only you see this/i.test(words(help)) && helpGroups().slice().sort().join(' ').replace('CHANNEL ', '').replace('ROOM ', '') === 'GAME GO KEYS MODERATE TALK WRITING' && /⌘K ?(Tune to|Find) a (room|channel)/i.test(words(help)) && help.querySelectorAll('a.cmd').length >= 18 && calls(w, 'matrix_send').length === sent0 && line(w).value === '', words(help));
  check('/help: its groups stand in the palette\'s order, GAME first', /^GAME TALK GO CHANNEL MODERATE WRITING KEYS$/.test(helpGroups().join(' ')), helpGroups().join(' '));
  await click(w, [...help.querySelectorAll('.cmd')].find(x => /^\/dm\b/.test(words(x))), 30);
  check('/help: pressing a row puts the command on the line', line(w).value === '/dm ');
  await click(w, help.querySelector('[aria-label="Close the command list"]'), 30);
  check('/help: and the card closes', !d.querySelector('.tel-main [data-help]'));
  type(w, line(w), '');
  await say(w, line(w), '/profile zork');
  check('a command answers only to you, and sends nothing', /Only you see this/i.test(text(w)) && /No player named zork\./.test(text(w)) && calls(w, 'matrix_send').length === sends);
  await say(w, line(w), '/nope');
  check('an unknown command is refused, not sent', /Unknown command \/nope/.test(text(w)) && calls(w, 'matrix_send').length === sends);
  check('…and stays on the line to be put right', line(w).value === '/nope', line(w).value);
  type(w, line(w), ''); key(w, line(w), 'ArrowUp');
  check('↑ recalls what you sent', line(w).value === '/nope');
  key(w, line(w), 'ArrowUp');
  check('and steps back through it', line(w).value === '/profile zork');
  type(w, line(w), 'te'); key(w, line(w), 'Tab');
  check('Tab completes a name from the channel', line(w).value === 'Tern ');
  type(w, line(w), '');

  /* Ping: a call-out picked by name, about a subject filled in, shown as the card that lands. */
  w.__FIX__.mcp_raids = w.__BASE_RAIDS__; /* (the raids the app knows: one on yours) */
  await click(w, d.querySelector('.tel-main > .tel-tab [data-act="ping"]'), 150);
  const pf = () => d.querySelector('[data-ping-form]'), tile = k => pf().querySelector('[data-ping-kind="' + k + '"]'), send = () => pf().querySelector('[data-act="ping-send"]'), plan = () => words(send()), lands = () => pf().querySelector('.lands');
  const tiles = () => [...pf().querySelectorAll('[data-ping-kind]')];
  check('Ping: five call-outs, each its icon and its word, a shut one its reason; opening it posts nothing', tiles().map(x => words(x)).join('|') === 'RAID WARNING|NEED POWER|CLUSTER CALLno proof of yours open|TARGET|STATUS' && tiles().every(x => art(x) && x.getAttribute('role') === 'radio') && !calls(w, 'matrix_ping_post').length, pf() && words(pf()));
  check('Ping: a raid on yours (Oymop Major, in the raids the app knows) is the call-out already pressed, and its subject', tile('raid_warning').getAttribute('aria-checked') === 'true' && /OYMOP MAJOR/.test(plan()), plan());
  check('Ping: a call-out nothing can be about (no proof open) says so on its key, as its accessible name; the others stay open', tile('cluster_call').getAttribute('aria-disabled') === 'true' && /no proof/.test(tile('cluster_call').getAttribute('aria-label')) && !['target', 'status', 'need_power'].some(k => tile(k).hasAttribute('aria-disabled')), tiles().map(x => x.getAttribute('aria-label')).join(' | '));
  const pv = lands().querySelector('[data-kind="ping"]');
  check('Ping: the preview is the real card, closed and read-only, as it will land', !!pv && !pv.querySelector('.tel-card') && pv.hasAttribute('inert') && /RAID WARNING/.test(words(pv)) && /OYMOP MAJOR/.test(words(pv)), words(pv));
  check('Ping: it says who hears it: the channel, and its members', /PING ORBITAL HYDRO/.test(words(pf())) && /To 5,078 members/.test(words(pf())), words(pf()));
  check('Ping: one key that says the whole plan', plan() === 'PING ORBITAL HYDRO · RAID WARNING · OYMOP MAJOR', plan());
  key(w, tile('raid_warning'), '2'); await settle(w, 60);
  check('Ping: 1–5 pick a call-out; NEED POWER is about you', tile('need_power').getAttribute('aria-checked') === 'true' && plan() === 'PING ORBITAL HYDRO · NEED POWER · MARROW' && d.activeElement === tile('need_power'), plan());
  key(w, tile('need_power'), 'ArrowRight'); await settle(w, 200);
  const pk = () => pf() && pf().querySelector('[data-picking]'), pickField = () => pk().querySelector('input[aria-label="What it is about"]'), picks = () => [...pk().querySelectorAll('[data-pick]')].map(a => a.dataset.pick);
  check('Ping: the arrows step over a call-out nothing can be about (CLUSTER CALL) to TARGET, which opens the picker inside the panel, in the preview\'s place', tile('target').getAttribute('aria-checked') === 'true' && !!pk() && !lands() && !send(), tiles().filter(x => x.getAttribute('aria-checked') === 'true').map(x => x.dataset.pingKind).join());
  check('Ping: TARGET\'s picker leads with raids and rivals (our raid on Ashfall; for the raid on a guild-mate, its raider Kestrel, never Tern\'s planet) before anything of yours', /raids and rivals/i.test(words(pk().querySelector('.tel-sec'))) && picks().includes('2-8812') && picks().indexOf('2-8812') < picks().indexOf('2-223') && !picks().includes('2-61') && picks().includes('1-88') && picks().indexOf('1-88') < picks().indexOf('2-223'), picks().join(' '));
  check('Ping (keys): a call-out that opens the picker hands it the keys', pk().contains(d.activeElement) && d.activeElement === pickField(), d.activeElement && d.activeElement.outerHTML.slice(0, 80));
  key(w, pickField(), 'ArrowDown'); await settle(w, 30);
  check('Ping (keys): ↓ goes from the field to the first row', d.activeElement === pk().querySelector('[data-pick]'));
  const said = [...pk().querySelectorAll('[data-pick]')].map(a => a.getAttribute('aria-label'));
  check('Ping: a picker row says the kind once', said.every(a => !/ (\w+) \1 /.test(' ' + a + ' ')), said.join(' | '));
  check('Ping: a planet in the picker goes by its name, not its id', said.includes('Ping about ASHFALL') && !said.includes('Ping about 2-8812'), said.join(' | '));
  check('Ping: your guild in the picker goes by its name, not its id', said.includes('Ping about ORBITAL HYDRO') && !said.includes('Ping about 0-1'), said.join(' | '));
  check('Ping: the picker offers what was named here lately (North Ring, in the call above), without an id typed', picks().includes('4-4'), picks().join(' '));
  key(w, d.activeElement, 'Escape'); await settle(w, 80);
  check('Ping: Escape on the picker closes the picker alone; the Ping stays, the keys back on the call-out', !!pf() && !pk() && d.activeElement === tile('target'));
  const change = () => pf().querySelector('[data-act="ping-change"]');
  await click(w, change(), 200);
  check('Ping: with nothing picked, the picker can be opened again, and has the keys', !!pk() && !!pk().querySelector('[data-pick="2-8812"]') && pk().contains(d.activeElement), pk() && words(pk()));
  key(w, d.activeElement, 'Escape'); await settle(w, 80);
  check('Ping (keys): Escape from it gives the keys back to the pressed call-out', !!pf() && !pk() && d.activeElement === tile('target'));
  await click(w, change(), 200);
  type(w, pickField(), '4-4'); await settle(w, 250);
  await click(w, pk().querySelector('[data-pick="4-4"]'), 200);
  check('Ping (keys): a pick gives the keys back to the pressed call-out', d.activeElement === tile('target'), d.activeElement && d.activeElement.outerHTML.slice(0, 80));
  check('Ping: the subject picked is shown by name in the preview and the plan; nothing was attached to the line', plan() === 'PING ORBITAL HYDRO · TARGET · NORTH RING' && /NORTH RING/.test(words(lands())) && !d.querySelector('.tel-line [data-attached="4-4"]') && !pk(), plan());
  key(w, tile('target'), '2'); await settle(w, 100);
  check('Ping: a subject picked for TARGET is TARGET\'s: NEED POWER is still about you, CLUSTER CALL still shut', plan() === 'PING ORBITAL HYDRO · NEED POWER · MARROW' && tile('cluster_call').getAttribute('aria-disabled') === 'true', plan());
  key(w, tile('need_power'), '4'); await settle(w, 100);
  check('Ping: and TARGET keeps it', plan() === 'PING ORBITAL HYDRO · TARGET · NORTH RING', plan());
  const nf = () => pf().querySelector('input[aria-label="Note"]');
  check('Ping: the note is one optional line, capped as the backend caps it (280)', nf().maxLength === 280 && !calls(w, 'matrix_ping_post').length);
  type(w, nf(), 'browning out'); await settle(w, 200);
  check('Ping: the note rides in the preview as it is written', /browning out/.test(words(lands())));
  key(w, nf(), 'Enter'); await settle(w, 150);
  const pg = last(w, 'matrix_ping_post').args;
  check('a ping posts its kind, subject and note to this channel (Enter sends)', pg.kind === 'target' && pg.subject.kind === 'substation' && pg.subject.id === '4-4' && pg.words === 'browning out' && pg.room === rid('guild') && pg.expected_actor === ME && !pf(), JSON.stringify(pg));
  await say(w, line(w), '/ping target 2-8812 eyes up', 200);
  check('Ping: /ping kind id note opens the same call-outs filled (nothing is posted by it)', !!pf() && tile('target').getAttribute('aria-checked') === 'true' && /ASHFALL/.test(plan()) && nf().value === 'eyes up' && calls(w, 'matrix_ping_post').length === 1, pf() && plan());
  key(w, nf(), 'Escape'); await settle(w, 30);
  check('Ping: Escape closes it and gives the keys back to the line', !pf() && d.activeElement === line(w), d.activeElement && d.activeElement.outerHTML.slice(0, 90));

  /* a thread */
  await click(w, act(ev(w, '$g2'), '3 REPLIES'), 120);
  const th = words(side());
  check('a thread opens beside the channel with its replies', /THREAD/.test(th) && /Mine\. 64% and climbing\./.test(th) && /Slots sent\. Two of mine\./.test(th) && last(w, 'matrix_thread_page').args.eventId === '$g2' && !!ev(w, '$g1'), th);
  await say(w, side().querySelector('[aria-label="Message"]'), 'Sending two more.');
  const tr = last(w, 'matrix_thread_reply').args;
  check('a reply in the thread goes to the thread', tr.eventId === '$g2' && tr.body === 'Sending two more.' && tr.replyTo.eventId === '$t3' && tr.roomId === rid('guild'), JSON.stringify(tr));
  await click(w, d.querySelector('[aria-label="Close the thread"]'), 120);
  check('closing the thread brings the channel\'s people back', !!side() && /On the line ?4/.test(words(side())), words(side()));
  await click(w, act(d.querySelector('.tel-log'), 'EARLIER'), 100);
  check('earlier messages are read from before the first one', last(w, 'matrix_backfill').args.beforeEvent === '$g0' && last(w, 'matrix_backfill').args.expectedActor === ME && /From before\./.test(text(w)));
}

/* ── How the log reads: groups, long messages, a message's tools, runs of events ─ */
{
  const w = await open({ hash: room('long'), fix: { list_scene: true }, ms: 300 }), d = w.document, L = w.__LIST__;
  const first = id => !!ev(w, id) && ev(w, id).classList.contains('tel-msg') && !ev(w, id).classList.contains('cont'), cont = id => !!ev(w, id) && ev(w, id).classList.contains('cont');
  const said = id => ev(w, id).querySelector('p .words');
  check('one author\'s messages within seven minutes are one group: a face and a name once, then words only', first('$l5') && cont('$l6') && cont('$l7') && !!ev(w, '$l5').querySelector('.who') && !ev(w, '$l6').querySelector('.who') && !ev(w, '$l6').querySelector('.tel-face') && words(said('$l6')) === 'Two water fleets on station, one more coming.');
  check('…past seven minutes the same author starts a new group (Ilex at 30, 29, then 21 minutes ago)', first('$l16') && cont('$l17') && first('$l18'));
  check('…and never across an event line (the joins break Tern\'s run from Ilex\'s)', first('$l16') && first('$l11'));
  check('a later line keeps its time in the gutter, apart from its words', /^\d\d:\d\d$/.test(words(ev(w, '$l6').querySelector('.ctime'))) && !/\d\d:\d\d/.test(words(ev(w, '$l6').querySelector('.said'))) && !!ev(w, '$l6').querySelector('.ctime').title);
  const h = ev(w, '$l5').querySelector('.who');
  check('the first line: face, name, guild tag and the time beside the name', h.children[0].classList.contains('tel-name') && words(h.children[0]) === 'TERN' && words(h.children[1]) === 'OH' && /^\d\d:\d\d$/.test(words(h.children[2])) && !!ev(w, '$l5').querySelector('.tel-face'));
  check('a long message is drawn whole, as typed', said('$l8').textContent === L.LONG && L.LONG.length >= 300);
  check('a later line that was edited says so after its words', !!(said('$l7').compareDocumentPosition(ev(w, '$l7').querySelector('.tel-edited')) & (w.Node.DOCUMENT_POSITION_FOLLOWING | w.Node.DOCUMENT_POSITION_CONTAINED_BY)) && /edited$/.test(words(ev(w, '$l7').querySelector('p'))));
  check('what a message answers sits above its words', !!(ev(w, '$l9').querySelector('.quote').compareDocumentPosition(said('$l9')) & 4));
  /* a message's tools */
  const msgs = [...d.querySelectorAll('.tel-log .tel-msg')], bar = ev(w, '$l5').querySelector('.tel-tools');
  check('the acts are one bar per message, outside its head', !d.querySelector('.who .tel-tools') && msgs.length > 5 && msgs.every(m => m.querySelectorAll('.tel-tools').length === 1));
  check('the bar: react, reply, and the menu that holds the rest — each a button with its name', [...bar.querySelectorAll('a')].map(a => a.getAttribute('aria-label')).join('|') === 'React|Reply|More' && [...bar.querySelectorAll('a')].every(a => a.title && a.getAttribute('role') === 'button'));
  await click(w, tool(w, '$l5', 'React'));
  const quick = () => [...d.querySelectorAll('.tel-react-pick .item')];
  check('REACT on the bar opens the quick reactions, each with its name', quick().length === 8 && quick().every(a => /^React \w/.test(a.getAttribute('aria-label'))), quick().map(a => a.getAttribute('aria-label')).join());
  await click(w, quick()[0]);
  check('…picking one sends it', last(w, 'matrix_react') && last(w, 'matrix_react').args.eventId === '$l5' && last(w, 'matrix_react').args.on === true && !quick().length);
  await click(w, tool(w, '$l11', 'Reply'));
  check('REPLY on the bar puts what it answers above the line', /REPLY/i.test(words(d.querySelector('.tel-line'))) && /TERN/i.test(words(d.querySelector('.tel-line'))), words(d.querySelector('.tel-line')));
  await click(w, tool(w, '$l11', 'More'));
  check('the menu opens a message\'s acts, without PIN where you may not pin nor EDIT on another player\'s words', /\breply\b/.test(items(w)) && !/\bpin\b/.test(items(w)) && !/\bedit\b/.test(items(w)) && menu(w).getAttribute('role') === 'menu' && menu(w).contains(d.activeElement), items(w));
  key(w, d.activeElement, 'Escape'); await settle(w, 30);
  /* runs of events */
  const four = ev(w, '$l12');
  check('a run of four joins is one line', !!four && /^\/\/ 4 players joined\. \+ ?(\d\d:\d\d|YESTERDAY TO TODAY)$/.test(words(four)) && four.dataset.fold === '4' && !ev(w, '$l13'), words(four));
  await click(w, four);
  check('…pressing it names each', ['ILEX', 'SABLE', 'WREN', 'CHATRBOCKS'].every(n => new RegExp(n, 'i').test([...d.querySelectorAll('.tel-log .each')].map(words).join(' '))), [...d.querySelectorAll('.tel-log .each')].map(words).join(' | '));
  await click(w, ev(w, '$l12'));
  const mixed = () => ev(w, '$l1');
  check('a mixed run is one line that says everything in it, folded', /^\/\/ OrbitalHydro Bot joined, named the channel “Dockside Watch” and changed the topic; Chatrbocks joined\. \+ ?(\d\d:\d\d|YESTERDAY TO TODAY)$/.test(words(mixed())) && mixed().dataset.fold === '4' && mixed().getAttribute('aria-expanded') === 'false' && !ev(w, '$l2'), words(mixed()));
  await click(w, mixed());
  check('…pressing it shows each line, pressing again folds them', d.querySelectorAll('.tel-log .each').length === 4 && d.querySelector('.tel-log [data-fold="4"]').getAttribute('aria-expanded') === 'true' && [...d.querySelectorAll('.tel-log .each')].some(n => /OrbitalHydro Bot changed the topic\./.test(words(n))), d.querySelectorAll('.tel-log .each').length + '');
  await click(w, d.querySelector('.tel-log [data-fold="4"]'));
  check('…folded again', !d.querySelector('.tel-log .each'));
}

/* ── What a real account showed: reads, portraits, membership lines ─────── */
{
  const reads = (w, cmd) => calls(w, cmd).length;
  let w = await open({ hash: room('tern') }), d = w.document;
  check('opening Messages reads ONE timeline: the conversation on screen', reads(w, 'matrix_timeline') === 1 && calls(w, 'matrix_timeline')[0].args.roomId === rid('tern') && reads(w, 'matrix_sim_thread') === 0 && reads(w, 'matrix_rooms') === 1 && reads(w, 'matrix_members') === 0, JSON.stringify(w.__CALLS__.filter(c => /^matrix_/.test(c.command)).map(c => c.command)));
  check('the window says who you speak as by name, at the foot of the list', words(d.querySelector('.tel-me .tel-name')) === 'MARROW' && d.querySelector('.tel-me').dataset.speaker === '1-194', words(d.querySelector('.tel-me')));
  check('the line carries your own portrait', [...line(w).closest('.bx').querySelectorAll('img')].some(i => /pfp_head_4\b/.test(i.getAttribute('src'))), line(w).closest('.bx').innerHTML.slice(0, 300));
  await go(w, room('guild')); await settle(w, 120);
  check('another conversation is read when it is opened, once', reads(w, 'matrix_timeline') === 2 && calls(w, 'matrix_timeline')[1].args.roomId === rid('guild'));
  check('its people and its pins are read once, however often the side screen redraws', reads(w, 'matrix_members') === 1 && reads(w, 'matrix_pinned') === 1, reads(w, 'matrix_members') + ' ' + reads(w, 'matrix_pinned'));
  check('a message carries its sender\'s portrait', heads(ev(w, '$g2')) === '3' && heads(ev(w, '$g1')) === '1' && heads(ev(w, '$g3')) === '4', [heads(ev(w, '$g2')), heads(ev(w, '$g1')), heads(ev(w, '$g3'))].join('|'));
  const here = d.querySelector('.tel-panel .here');
  check('who is on the line is drawn with their portraits, owners first (you own the channel); who is not comes after', heads(here).startsWith('4,6,1') && /^On the line ?4 ?MARROW ?owner/.test(words(here)) && /Off the line ?2 ?ILEX/.test(words(here)), heads(here) + ' ' + words(here));

  await go(w, room('wing')); await settle(w, 120);
  const plays = () => [...d.querySelectorAll('.tel-log > .tel-play')].map(words);
  /* The three joins and the leave are one run unless midnight falls between them (the fixture is stamped from now). */
  const wingT = w.__MSG__.T[rid('wing')].slice(0, 4), sameDay = new Set(wingT.map(m => new Date(m.ts).toDateString())).size === 1, all = plays().join(' | ');
  check('people who joined one after another are one line, each named', sameDay ? /^\/\/ Ilex and Wren joined; Sable joined and left\. \+ ?(\d\d:\d\d|YESTERDAY TO TODAY)$/.test(plays()[0]) && ev(w, '$wj1').dataset.fold === '4' && !ev(w, '$wj2') : /Ilex/.test(all) && /Sable/.test(all) && /Wren/.test(all) && /Sable (joined and )?left/.test(all) && plays().length <= 4, all);
  check('a list of three names reads as a sentence does ("Ilex, Sable and Wren joined, Sable left")', !sameDay || (!/ and \w+ and /.test(plays()[0]) && !/ ,/.test(plays()[0])), plays()[0]);
  check('one person coming or going is named, with the time', /^\/\/ Tern joined ?\. ?\d\d:\d\d$/.test(plays().at(-1)), all);
  check('no membership line is left without a name', !plays().some(x => /^\/\/ (joined|left)\b/.test(x)), all);
  w.__EMIT__('matrix::timeline', { guild_id: '0-1', room_id: rid('wing'), messages: [{ event_id: '$wj5', sender: '@1-322:' + HS, sender_name: 'Ilex', player_id: '1-322', body: 'joined', kind: 'event', self: false, ts: Date.now() }] });
  check('one who joins live extends the line', await has(w, () => /^\/\/ Tern and Ilex joined/.test(plays().at(-1))), plays().at(-1));

  /* a portrait known from elsewhere stands in when the message carries none; a stranger's attributes are never a path */
  const bare = (id, who, pid, more) => Object.assign({ event_id: id, sender: '@' + pid + ':' + HS, sender_name: who, player_id: pid, body: 'hello', kind: 'text', self: false, admin: false, ts: Date.now() - 60000 }, more);
  w = await open({ hash: room('tern'), fix: { matrix_timeline: () => ({ room: null, seen: null, messages: [bare('$n1', 'Tern', '1-61'), bare('$n2', 'Mallory', '1-9', { pfp_attrs: '{"head":"../../evil","body":"<img src=x onerror=alert(1)>"}', ts: Date.now() - 30000 })] }) } });
  check('a sender whose message carries no portrait is drawn from what the conversation list knows', heads(ev(w, '$n1')) === '1', ev(w, '$n1').innerHTML.slice(0, 200));
  const bad = ev(w, '$n2').querySelector('.tel-face');
  check('portrait attributes are never a path or markup', !!bad && !/evil|onerror/.test(bad.outerHTML), bad && bad.outerHTML);
}

/* ── Machine lines, waiting, who you speak as, names in a conversation ───── */
{
  /* The proofs are stamped just after today began, so the run is one day's whatever the hour this runs at. */
  const dawn = new Date(); dawn.setHours(0, 0, 0, 0);
  let w = await open({ hash: room('guild') }), d = w.document;
  const base = w.__FIX__.matrix_timeline;
  w.__FIX__.matrix_timeline = a => { const r = base(a); if (a.roomId === rid('proofs')) r.messages.forEach((m, n) => { if (m.work) m.ts = dawn.getTime() + n * 1000; }); return r; };
  await go(w, room('proofs')); await settle(w, 100);
  const fold = () => d.querySelector('.tel-log [data-fold]');
  check('a run of machine lines is one quiet line with its count, and whose', !!fold() && fold().dataset.fold === '4' && /^\/\/ Ilex and Tern found 4 proofs ?\. \+ ?00:00$/.test(words(fold())) && d.querySelectorAll('.tel-log > .tel-play').length === 1, fold() && words(fold()));
  check('and what a person said is not buried', /Anyone running the late shift\?/.test(text(w)));
  await click(w, fold());
  const each = [...d.querySelectorAll('.tel-log .each')].map(words);
  check('pressing the line shows each proof: who found it, of what kind', each.length === 4 && each.filter(x => /Ilex/.test(x) && /mine/i.test(x)).length === 3 && each.some(x => /Tern/.test(x) && /refine/i.test(x)) && fold().getAttribute('aria-expanded') === 'true', each.join(' | '));
  await click(w, fold());
  check('and pressing again folds them', !d.querySelector('.tel-log .each'));

  /* the list stays while a conversation loads */
  let free;
  w.__FIX__.matrix_timeline = () => new Promise(r => { free = () => r({ room: null, messages: [], seen: null }); });
  const statusBefore = calls(w, 'matrix_status').length;
  await go(w, room('cluster'));
  check('switching channels keeps the list on screen', d.querySelectorAll('.tel-side [data-room]').length >= 8 && d.querySelector('.tel-side [data-room="' + rid('cluster') + '"]').getAttribute('aria-current') === 'true');
  check('the conversation says it is being read, and does not pretend to be empty', /Establishing link/.test(words(d.querySelector('.tel-main'))) && !/All quiet/.test(text(w)), words(d.querySelector('.tel-main')));
  check('a channel switch does not read the account again', calls(w, 'matrix_status').length === statusBefore);
  free(); await settle(w, 60);
  check('and gives way to the conversation', !/Establishing link/.test(text(w)) && /All quiet/.test(text(w)));
  w.__FIX__.matrix_timeline = base;

  /* names and portraits open the person's menu; PROFILE is the game's page of them */
  const profiles = []; w.Shell.dossier = id => profiles.push(id);
  const viaMenu = async a => { await click(w, a); await has(w, () => item(w, 'profile')); await click(w, item(w, 'profile')); };
  await go(w, room('guild')); await settle(w, 150);
  await viaMenu(ev(w, '$g2').querySelector('.who .tel-name'));
  await viaMenu(ev(w, '$g1').querySelector('.tel-face'));
  await viaMenu(d.querySelector('.tel-panel .here [data-member="1-88"]'));
  check('a sender\'s name, a portrait and a name on the line open that player\'s menu (PROFILE: their page)', profiles.join() === '1-322,1-61,1-88', profiles.join());
  await click(w, ev(w, '$g3').querySelector('.who .tel-name')); await has(w, () => /fleet/.test(items(w)));
  check('your own name opens your menu: PROFILE · PLANET · FLEET only', items(w) === 'profile planet fleet', items(w));
  key(w, d.activeElement, 'Escape'); await settle(w, 30);

  /* PING is a button; MUTE sits in the options and says its state */
  const more = () => d.querySelector('.tel-main > .tel-tab [data-act="more"]'), pingB = d.querySelector('.tel-main > .tel-tab [data-act="ping"]');
  await click(w, more());
  check('PING is a button, and the options say MUTE while the channel is not muted', pingB.getAttribute('role') === 'button' && !!item(w, 'mute') && !item(w, 'unmute'), items(w));
  await click(w, item(w, 'mute'), 100);
  await click(w, more());
  check('it mutes the channel; the options then say UNMUTE, and the tab says it is muted', last(w, 'matrix_mute').args.roomId === rid('guild') && last(w, 'matrix_mute').args.muted === true && !!item(w, 'unmute') && !item(w, 'mute') && /muted/.test(words(d.querySelector('.tel-main > .tel-tab'))), items(w) + ' ' + words(d.querySelector('.tel-main > .tel-tab')));
  key(w, d.activeElement, 'Escape'); await settle(w, 30);
  await go(w, room('tern')); await settle(w, 100);
  check('a battle message is its card, without the address above it', !/structs\.app/.test(text(w)) && !/Mirror match · Hard · 9 v 9 —/.test(text(w)) && /MIRROR MATCH/.test(words(ev(w, '$d1').querySelector('[data-kind="sim"]'))), words(ev(w, '$d1')));

  /* who you speak as, from the line's face */
  await go(w, room('guild')); await settle(w, 100);
  const me = () => d.querySelector('.tel-line a[data-speaker]');
  check('the face on the line says who you speak as', me().dataset.speaker === '1-194' && /Speaking as MARROW/.test(me().getAttribute('aria-label')) && me().getAttribute('role') === 'button');
  await click(w, me(), 100);
  const as = d.querySelector('.tel-line [data-open="as"]');
  check('pressing it lists the identities that can speak', !!as && /SPEAK AS/.test(words(as)) && /YOU ?SPEAKING/.test(words(as)) && /VANTA-017 ?REPLICANT ?SPEAK AS/.test(words(as)) && !/VANTA-044/.test(words(as)), as && words(as));
  await click(w, act(as.querySelector('[data-speak="0-1#1-271"]'), 'SPEAK AS'), 200);
  check('picking one switches the chat account and opens its conversations', last(w, 'matrix_status').args.asPlayer === '1-271' && !!d.querySelector('.tel-side [data-room="' + rid('cluster') + '"]') && !d.querySelector('.tel-side [data-room="' + rid('guild') + '"]') && me().dataset.speaker === '1-271', w.location.hash);
}

/* ── A conversation that cannot be read, or has nothing in it ────────────── */
{
  const w4 = await open({ hash: room('guild'), fix: { matrix_timeline: () => { throw new Error('the homeserver did not answer'); } } });
  check('a conversation that cannot be read keeps the list and says why, with a retry', /the homeserver did not answer/i.test(words(w4.document.querySelector('.tel-main'))) && !!act(w4.document.querySelector('.tel-main'), 'TRY NOW') && !!w4.document.querySelector('.tel-side [data-room="' + rid('cluster') + '"]'), words(w4.document.querySelector('.tel-main')));
  const w5 = await open({ hash: room('trade'), fix: { matrix_timeline: () => ({ room: null, messages: [], seen: null }) } });
  check('an empty channel says so', /No transmissions on this channel\./.test(text(w5)));
}

/* ── Attaching an object from the line ───────────────────────────────────── */
{
  const w = await open({ hash: room('guild') }), d = w.document;
  const sends = () => calls(w, 'matrix_send').length, n0 = sends();
  const picker = () => d.querySelector('.tel-line [data-open="attach"]'), picks = () => [...picker().querySelectorAll('[data-pick]')].map(a => a.dataset.pick);
  type(w, line(w), 'Look at this #'); await settle(w, 120);
  check('# on the line opens the picker on what is yours, without an id typed', picker() && /MINE/.test(words(picker())) && picks().slice(0, 6).join() === '2-223,9-194,4-1,4-15,0-1,1-194', picker() && picks().join() + words(picker()));
  check('and what was named here lately', /RECENT/.test(words(picker())) && picks().includes('2-8812'));
  check('every row says what it is: a planet by its name, then its kind and its id (the kind said once)', /OYMOP MAJOR ?PLANET ?2-223 ?FLEET 9-194/.test(words(picker())) && picker().querySelector('[data-pick="2-223"]').getAttribute('aria-label') === 'Attach PLANET OYMOP MAJOR' && /ORBITAL HYDRO ?GUILD ?0-1/.test(words(picker())) && picker().querySelector('[data-pick="4-15"]').getAttribute('aria-label') === 'Attach SUBSTATION 4-15', words(picker()));
  await click(w, picker().querySelector('[data-pick="4-15"]'), 60);
  check('picking attaches it above the line and clears the mark', !picker() && line(w).value === 'Look at this ' && words(d.querySelector('.tel-line [data-attached="4-15"]')) === 'SUBSTATION 4-15' && sends() === n0);
  type(w, line(w), 'Look at this #ter'); await settle(w, 180);
  check('a name finds the player, and their planet and fleet', picks()[0] === '1-61' && picks().includes('2-61') && picks().includes('9-61'), picks().join());
  check('the people search asked the directory by name', last(w, 'matrix_people').args.query === 'ter');
  key(w, line(w), 'Enter'); await settle(w, 60);
  check('Enter takes the first, and sends nothing', !picker() && !!d.querySelector('.tel-line [data-attached="1-61"]') && line(w).value === 'Look at this ' && sends() === n0);
  await click(w, d.querySelector('.tel-line [data-attached="1-61"] [aria-label="Remove 1-61"]'));
  check('an attached object can be taken off again', !d.querySelector('.tel-line [data-attached="1-61"]') && !!d.querySelector('.tel-line [data-attached="4-15"]'));
  await say(w, line(w), 'Look at this');
  check('what is attached travels in the message as the id a message unfurls', last(w, 'matrix_send').args.body === 'Look at this 4-15' && sends() === n0 + 1 && !d.querySelector('.tel-line [data-attached]'), last(w, 'matrix_send').args.body);
  check('and lands as its chip under the message', await has(w, () => d.querySelector('.tel-log [data-ref="4-15"]')));
  await say(w, line(w), '/ref frig'); await settle(w, 150);
  check('/ref opens the same picker; your structs are found by type', picker() && picks().join() === '5-2358' && sends() === n0 + 1, picker() && words(picker()));
  key(w, line(w), 'Escape');
  check('Escape closes the picker', !picker());
  type(w, line(w), '#4-4'); await settle(w, 120);
  check('an id still works', picks().join() === '4-4');
  key(w, line(w), 'Escape');
  /* a ping takes what is attached as its subject */
  type(w, line(w), '#'); await settle(w, 120);
  await click(w, picker().querySelector('[data-pick="4-1"]'), 60);
  await say(w, line(w), '/ping status', 200);
  const plan = () => words(d.querySelector('[data-ping-form] [data-act="ping-send"]'));
  check('/ping needs no typed id: it is about what is attached', /^PING ORBITAL HYDRO · STATUS · SUBSTATION 4-1$/.test(plan()) && !calls(w, 'matrix_ping_post').length, plan());
}

/* ── What a ping is about before you choose ──────────────────────────────── */
{
  const HASH = { list_hash_tasks: { engine: 'gpu', tasks: [{ task_id: '5-12', task_type: 'mine', status: 'running', result_exists: false }, { task_id: '9-194', task_type: 'raid', status: 'running', result_exists: false }, { task_id: '5-13', task_type: 'refine', status: 'done', result_exists: true }] } };
  const w = await open({ hash: room('ash'), fix: HASH }), d = w.document;
  await click(w, d.querySelector('.tel-main > .tel-tab [data-act="ping"]'), 250);
  const pf = () => d.querySelector('[data-ping-form]'), tile = k => pf().querySelector('[data-ping-kind="' + k + '"]'), send = () => pf().querySelector('[data-act="ping-send"]'), plan = () => words(send());
  check('Ping: in a planet\'s channel every call-out has a subject', [...pf().querySelectorAll('[data-ping-kind]')].every(x => !x.hasAttribute('aria-disabled')), [...pf().querySelectorAll('[data-ping-kind]')].map(x => x.getAttribute('aria-label')).join(' / '));
  key(w, tile('raid_warning'), '3'); await settle(w, 120);
  check('Ping: CLUSTER CALL is about the raid proof this desktop is working on, raids first', /^PING ASHFALL.* · CLUSTER CALL · /.test(plan()) && !/MINE/.test(plan()) && /9-194|FLEET/.test(plan()), plan());
  key(w, tile('cluster_call'), '4'); await settle(w, 120);
  check('Ping: TARGET is about the channel\'s own planet', /· TARGET · ASHFALL$/.test(plan()), plan());
  await click(w, send(), 200);
  const pg = last(w, 'matrix_ping_post').args;
  check('Ping: and posts it as the subject (a planet named as a planet)', pg.kind === 'target' && pg.subject.kind === 'planet' && pg.subject.id === '2-8812' && pg.room === rid('ash'), JSON.stringify(pg));
}

/* ── Every command reaches the path it names: a ticket filled in, an address, a read; nothing signs ─ */
{
  const POWER = { mcp_power_ask_preview: { player_id: '1-194', name: 'Marrow', rank: 4, guild_id: '0-1', guild_name: 'Orbital Hydro', substation_id: '4-1', share_mw: 2000000, connections: 3, short_mw: 0, room_id: rid('guild'), room_name: 'Orbital Hydro', open: null } };
  let w = await open({ hash: room('guild'), fix: POWER }), d = w.document;
  const notes = () => [...d.querySelectorAll('.tel-main .tel-note')].map(words).join(' | ');
  const spy = (obj, name) => { const got = []; obj[name] = (...a) => { got.push(a); return Promise.resolve(false); }; return got; };
  await say(w, line(w), '/me holds the north');
  const em = last(w, 'matrix_send').args, emo = [...d.querySelectorAll('.tel-log > *')].pop();
  check('/me: an emote (m.emote), one play line with no author line over it', em.msgtype === 'm.emote' && em.body === 'holds the north' && emo.classList.contains('tel-play') && !emo.querySelector('.who') && /holds the north/.test(words(emo)), JSON.stringify(em) + words(emo));
  check('/me: …it names its author as everyone else reads it ("Marrow holds the north", never "You holds")', /^\/\/ Marrow holds the north/i.test(words(emo)), words(emo));
  const dossier = spy(w.Shell, 'dossier'), map = spy(w.Shell, 'map');
  await say(w, line(w), '/profile tern');
  check('/profile: a player by name opens their profile', dossier.length === 1 && dossier[0][0] === '1-61', JSON.stringify(dossier));
  await say(w, line(w), '/map 2-8812');
  check('/map: an id shows it on the map', map.length === 1 && map[0][0] === '2-8812', JSON.stringify(map));
  await say(w, line(w), '/map tern', 200);
  check('/map: a player shows their planet', map.length === 2 && map[1][0] === '2-61', JSON.stringify(map));
  await say(w, line(w), '/whois 2-8812', 200);
  check('/whois: is /profile, and takes any id', dossier.length === 2 && dossier[1][0] === '2-8812', JSON.stringify(dossier));
  await say(w, line(w), '/dm zork', 200);
  check('a player nobody knows is one clear line, nothing opened', /No player named zork\./.test(notes()) && dossier.length === 2 && w.location.hash === room('guild'), notes());
  await say(w, line(w), '/dm zork', 200);
  check('the same note again replaces the last, it does not stack a twin', (notes().match(/No player named zork\./g) || []).length === 1, notes());
  await say(w, line(w), '/profile kestrel', 200);
  check('a name in your direct conversations resolves before the directory (KESTREL 1-88, not on your guild\'s server)', dossier.length === 3 && dossier[2][0] === '1-88', JSON.stringify(dossier));
  await say(w, line(w), '/challenge tern', 150);
  check('/challenge: opens the simulator addressed to them', last(w, 'sim_address_open') && last(w, 'sim_address_open').args.playerId === '1-61');
  const raid = w.ObjPages ? spy(w.ObjPages, 'raidTicket') : [];
  await say(w, line(w), '/raid 2-8812', 150);
  check('/raid: opens the one raid ticket for that planet, signs nothing', raid.length === 1 && raid[0][0] === null && raid[0][1] === '2-8812' && !calls(w, 'mcp_raid_send').length, JSON.stringify(raid));
  await say(w, line(w), '/power 2kw', 200);
  check('/power: the ask-the-guild ticket, filled with what was typed; nothing sent until SEND', !!ticket(w) && /ASK ORBITAL HYDRO FOR POWER/.test(words(ticket(w))) && ticket(w).querySelector('input[aria-label="Power asked for, in watts"]').value === '2000' && !calls(w, 'mcp_power_ask_send').length, words(ticket(w)));
  await closeTicket(w);
  await say(w, line(w), '/send tern 25', 300);
  check('/send: the Send ticket opens to them with the amount filled; nothing signed', !!ticket(w) && /SEND (ALPHA )?TO TERN/.test(words(ticket(w))) && ticket(w).querySelector('input[aria-label="Amount to send"]').value === '25' && !calls(w, 'mcp_send').length && !calls(w, 'mcp_ticket_sign').length, words(ticket(w)).slice(0, 200));
  await closeTicket(w);
  await say(w, line(w), '/unpin', 150);
  check('/unpin: unpins the newest pin through the channel\'s own act', last(w, 'matrix_pin') && last(w, 'matrix_pin').args.pin === false && last(w, 'matrix_pin').args.eventId === '$g1', JSON.stringify(last(w, 'matrix_pin') && last(w, 'matrix_pin').args));
  check('…and the pinned line goes with it', await has(w, () => !d.querySelector('.tel-pins [data-pinned="$g1"]') && !d.querySelector('.tel-panel [data-pinned="$g1"]')), words(d.querySelector('.tel-pins')));
  await say(w, line(w), '/as', 150);
  check('/as: opens who you speak as', !!d.querySelector('.tel-line [data-open="as"]') || /Speak as/.test(menu(w) ? menu(w).innerHTML : ''));
  key(w, line(w), 'Escape');
  await say(w, line(w), '/kick tern', 200);
  check('/kick: the channel\'s KICK ticket for them (a confirm step)', !!ticket(w) && /KICK TERN/.test(words(ticket(w))) && !calls(w, 'matrix_membership').length, words(ticket(w)));
  await closeTicket(w);
  await say(w, line(w), '/search north ring', 150);
  check('/search: the search, with the words', decodeURIComponent(w.location.hash) === '#comms/search/north ring', w.location.hash);
  await go(w, room('guild')); await settle(w, 150);
  await say(w, line(w), '/dm tern', 150);
  check('/dm: by name', w.location.hash === '#comms/dm/1-61', w.location.hash);
  /* In a direct conversation: no moderation or pins, and a player command defaults to them. */
  await go(w, room('tern')); await settle(w, 200);
  type(w, line(w), '/'); await settle(w, 120);
  const cmds = [...d.querySelectorAll('.tel-line .ms-pal .ms-cmd')].map(a => a.dataset.cmd);
  check('a direct conversation lists no moderation, no pins and no /ping (its tab has no PING either)', !['/kick', '/ban', '/pin', '/ping'].some(c => cmds.includes(c)) && !d.querySelector('.tel-main > .tel-tab [data-act="ping"]') && cmds.includes('/send') && cmds.includes('/challenge'), cmds.join(' '));
  type(w, line(w), '');
  await say(w, line(w), '/send 25', 300);
  check('/send AMOUNT in a direct conversation sends to them', !!ticket(w) && /SEND (ALPHA )?TO TERN/.test(words(ticket(w))) && ticket(w).querySelector('input[aria-label="Amount to send"]').value === '25', words(ticket(w)).slice(0, 120));
  await closeTicket(w);
  /* /rally: an officer's rally ticket on a raided guild-mate's planet (the cards scene: Lorraine-Hamilton's 2-6100). */
  w = await open({ hash: room('cards'), fix: { cards_scene: true } }); d = w.document;
  w.__CARDS__.rallyOpen = false;
  const rally = spy(w.ObjPages, 'rallyTicket'), offered = () => [...d.querySelectorAll('.tel-line .ms-pal .ms-cmd')].map(a => a.dataset.cmd).join(' ');
  type(w, line(w), '/ra'); await settle(w, 200);
  check('/rally: offered where your rank may rally', offered() === '/rally /raid', offered());
  type(w, line(w), '');
  await say(w, line(w), '/rally 2-6100', 300);
  check('/rally: opens the rally ticket on that member\'s raid, posts nothing', rally.length === 1 && rally[0][1] === '0-1' && rally[0][3].planet_id === '2-6100' && rally[0][3].player_id === '1-172' && !calls(w, 'matrix_rally_post').length, JSON.stringify(rally.map(r => [r[1], r[3] && r[3].planet_id, r[4]])));
  w = await open({ hash: room('cards'), fix: { cards_scene: true } });
  const rally2 = spy(w.ObjPages, 'rallyTicket');
  await say(w, line(w), '/rally 2-6100', 300);
  check('/rally: refuses a raid an open rally already covers', !rally2.length && /A rally already covers/.test(text(w)), text(w).slice(-200));
}

/* ── A battle's card by its age; a person's readings ─────────────────────── */
{
  const day = 86400000, now = Date.now();
  const sim = (id, kind, ageMs) => ({ event_id: '$' + id, sender: '@1-61:' + HS, sender_name: 'Tern', body: 'Battle — https://structs.app/sim/' + id, kind: 'text', self: false, ts: now - ageMs, player_id: '1-61',
    sim: Object.assign({ v: 1, kind, battle: id, name: 'Spearpoint', units: [9, 9], link: 'https://structs.app/sim/' + id }, kind === 'invite' ? { block_ms: 6000 } : { difficulty: 'hard', block_ms: 6000 }) });
  const msgs = [sim('old-invite', 'invite', 65 * day), sim('old-challenge', 'challenge', 64 * day), sim('week-invite', 'invite', 2 * day), sim('new-invite', 'invite', 5 * 60000), sim('new-challenge', 'challenge', 3600000)];
  const w = await open({ hash: room('tern'), fix: { matrix_timeline: a => JSON.parse(JSON.stringify({ room: null, messages: a.roomId === rid('tern') ? msgs : [], seen: null })) } }), d = w.document;
  const card = id => words(ev(w, '$' + id).querySelector('[data-kind="sim"]'));
  check('a two-month-old invite says its age, never that its lobby is open', /^SPEARPOINT ?9 V 9 · 65 D(AYS)? AGO/.test(card('old-invite')) && !/LIVE|LOBBY OPEN/.test(card('old-invite')), card('old-invite'));
  check('and so does a challenge nobody answered in a week', /64 D(AYS)? AGO/.test(card('old-challenge')), card('old-challenge'));
  check('an invite past its lobby but inside the week does not say its lobby is open', !/LIVE|LOBBY OPEN|AGO/.test(card('week-invite')), card('week-invite'));
  check('LOBBY OPEN is only an invite whose lobby can still be open', /LOBBY OPEN/.test(card('new-invite')) && !!ev(w, '$new-invite').querySelector('[data-kind="sim"] [data-act="open"]'), card('new-invite'));
  check('a fresh challenge says its rules', /9 V 9 · HARD/.test(card('new-challenge')), card('new-challenge'));
  await click(w, ev(w, '$old-invite').querySelector('[data-kind="sim"] [data-act="open"]'));
  check('a stale battle still opens its thread', last(w, 'matrix_sim_thread').args.eventId === '$old-invite');

  /* the person beside a direct conversation */
  const prof = d.querySelector('.tel-panel .tel-prof'), facts = words(prof.querySelector('.facts'));
  check('a player short of power says so, in our trouble\'s colour', /short of power/i.test(facts) && [...prof.querySelectorAll('.facts .trouble')].some(n => /short of power/i.test(n.textContent)), facts);
  check('…with what they draw and what they can power, each figure whole', /9\.2KW/.test(facts) && /2\.88KW/.test(facts), facts);
  check('a reading with no trouble is drawn plain, Alpha in grams', /1\.20kg ?alpha/.test(facts) && ![...prof.querySelectorAll('.facts .trouble')].some(n => /kg/.test(n.textContent)), facts);
}

/* ── An invitation to a guild, in a conversation ─────────────────────────── */
{
  const now = Date.now(), T0 = { id: '1-61', name: 'Tern' }, me = { id: '1-194', name: 'Marrow' };
  const m = (id, who, body, ago, invite) => ({ event_id: id, sender: '@' + who.id + ':' + HS, sender_name: who.name, sender_tag: 'OH', body, kind: 'text', self: who.id === '1-194', admin: false, ts: now - ago * 60000, player_id: who.id, invite });
  const offer = (guild, to) => ({ v: 1, kind: 'offer', guild, to, ends: now + 6 * 86400000, rank: 1, rights: ['admin'] });   /* what a message claims is never what is shown */
  const card = w => w.document.querySelector('.tel-log [data-kind="invite"]'), said = w => words(card(w)), btn = (w, a) => card(w).querySelector('[data-act="' + a + '"]');
  /* The invitation, opened in place: its readings and its acts. */
  const open2 = async (messages, prep, fix = {}) => {
    const w = await open({ hash: '#comms/identity', fix: Object.assign({ matrix_timeline: () => ({ room: null, messages, seen: null }) }, fix), ms: 120 });
    if (prep) prep(w.__INVITES__);
    await go(w, room('tern')); await settle(w, 120);
    await click(w, card(w).querySelector('.tel-chip'), 80);
    return w;
  };
  const JOIN = w => btn(w, 'plan'), fl = w => { const f = ticket(w); return f ? words(f.closest('.sx-float')) : ''; };
  const fbtn = (w, label) => [...w.document.querySelectorAll('.sx-float a.sui-screen-btn')].find(b => b.textContent === label);
  const radios = w => [...w.document.querySelectorAll('.sx-float input[type=radio]')], its = [m('$ho1', T0, 'Invitation · Slipway 0-15 · rank 1', 4, offer('0-15', '1-194'))];
  const shut = w => !btn(w, 'join') && !btn(w, 'plan') && !btn(w, 'decline') && !btn(w, 'withdraw') && !btn(w, 'retry');

  let w = await open2(its);
  check('invited: the guild, the rank you come in at, whose it stays and what you may do, as the app read it (never as the message claims)', /SLIPWAY/.test(said(w)) && /RANK 5 ?as/.test(said(w)) && /TERN ?owner/.test(said(w)) && /9 ?members/.test(said(w)) && /6 D ?left/.test(said(w)) && /May members · token · treasury/.test(said(w)) && !/ADMIN|RANK 1\b/i.test(said(w)) && !!JOIN(w) && !!btn(w, 'decline'), said(w));
  check('an invitation\'s own words are not drawn beside its card', !/Invitation ·/.test(text(w)));
  await click(w, JOIN(w), 80);
  check('join: which account, a new one first; your own guild does not change', /JOIN SLIPWAY/.test(fl(w)) && /A NEW ACCOUNT/.test(fl(w)) && /MARROW · 1-194/.test(fl(w)) && radios(w)[0].checked && /YOUR GUILD ?UNCHANGED/.test(fl(w)) && /HELD BY ?YOU/.test(fl(w)) && !calls(w, 'mcp_invite_accept').length, fl(w));
  type(w, w.document.querySelector('.sx-float input[aria-label="Label"]'), 'slipkeeper');
  await click(w, fbtn(w, 'JOIN'), 80);
  check('join: for that invitation, with a new account under that label', JSON.stringify(last(w, 'mcp_invite_accept').args) === '{"id":"$ho1","own":false,"label":"slipkeeper"}');
  { const dn = fbtn(w, 'DONE'); if (dn) await click(w, dn, 200); else await settle(w, 200); }
  check('joining: the card says so, with nothing to press', /JOINING/.test(said(w)) && /RANK 5/.test(said(w)) && shut(w), said(w));

  w = await open2(its); await click(w, JOIN(w), 80); radios(w)[1].click(); await settle(w, 60);
  check('join with your own: the guild you leave, the rank you lose and your power are said first', /YOU LEAVE ?ORBITAL HYDRO/.test(fl(w)) && /YOUR RANK THERE ?4 · LOST/.test(fl(w)) && /YOUR POWER ?166W → 1\.4W/.test(fl(w)) && !w.document.querySelector('.sx-float input[aria-label="Label"]'), fl(w));
  await click(w, fbtn(w, 'JOIN'), 80);
  check('…and signed with your own account', JSON.stringify(last(w, 'mcp_invite_accept').args) === '{"id":"$ho1","own":true,"label":null}');
  w = await open2(its, H => { H.offers.$ho1.own = { ok: false, why: 'you own 0-1' }; }); await click(w, JOIN(w), 80);
  check('join: your own account that cannot is shut, with why', radios(w)[1].disabled && /YOU OWN 0-1/.test(fl(w)) && radios(w)[0].checked, fl(w));
  w = await open2(its, null, { mcp_invite_accept: () => { throw 'that invitation is not open'; } }); await click(w, JOIN(w), 80); await click(w, fbtn(w, 'JOIN'), 80);
  check('join refused stays on the ticket', /THAT INVITATION IS NOT OPEN/.test(fl(w)) && !!fbtn(w, 'JOIN'));
  w = await open2(its); await click(w, btn(w, 'decline'), 200);
  check('declined: told, and the card ends with nothing to press', last(w, 'mcp_invite_decline').args.id === '$ho1' && /DECLINED/.test(said(w)) && shut(w), said(w));
  w = await open2([m('$strange', T0, 'x', 4, offer('0-15', '1-88'))]);
  check('an invitation this app does not know (to somebody else) has nothing to press', /NOT YOURS/.test(said(w)) && shut(w), said(w));

  const mine = o => H => { H.offers.$mine = H.view(Object.assign({ id: '$mine', guild: '0-16', guild_name: 'North Ring', mine: true, local: true, from: '1-194', from_name: 'Marrow', to: '1-61', to_name: 'Tern', rights: ['members', 'join_rules'], owner: '1-5124', owner_name: 'ashfall-ops', own: null }, o)); }, sent = [m('$mine', me, 'x', 4, offer('0-16', '1-61'))];
  w = await open2(sent, mine({}));
  check('yours, waiting: to whom, at what rank, until when; only WITHDRAW', /NORTH RING/.test(said(w)) && /WAITING/.test(said(w)) && /TERN ?invited/.test(said(w)) && /RANK 5/.test(said(w)) && /May members · join rules/.test(said(w)) && /6 D ?left/.test(said(w)) && !!btn(w, 'withdraw') && !JOIN(w) && !btn(w, 'join'), said(w));
  await click(w, btn(w, 'withdraw'), 200); check('yours, withdrawn', last(w, 'mcp_invite_withdraw').args.id === '$mine' && /WITHDRAWN/.test(said(w)) && shut(w), said(w));
  w = await open2(sent.concat(m('$a', T0, 'Invitation accepted · North Ring', 2, { v: 1, kind: 'accept', offer: '$mine', claim: {} })), mine({ state: 'accepted', new_account: true, player: '1-5410' }));
  check('yours, in but not yet at its rank: JOINING, and no taking it back', /JOINING/.test(said(w)) && /RANK 5/.test(said(w)) && !btn(w, 'withdraw'), said(w));
  check('…who joins as which account, and that their rank and rights are still to come', /1-5410/.test(said(w)) && /rank and rights/i.test(said(w)), said(w));
  check('an answer is one quiet line', !!ev(w, '$a') && ev(w, '$a').classList.contains('tel-play') && /accepted/i.test(words(ev(w, '$a'))) && !/Invitation accepted · North Ring/.test(text(w)), words(ev(w, '$a')));
  w = await open2(sent, mine({ state: 'stuck', error: 'the entry station is full' }));
  check('yours, stuck: why, and TRY AGAIN', /the entry station is full/i.test(said(w)) && !!(btn(w, 'plan') || btn(w, 'retry')), said(w));
  await click(w, btn(w, 'plan') || btn(w, 'retry'), 200);
  check('…which tries again by its id; then the same card says who joined', last(w, 'mcp_invite_admit').args.id === '$mine' && /JOINED/.test(said(w)) && /1-5410/.test(said(w)) && /RANK 5/.test(said(w)), said(w));
  const seen = []; w.Shell.open = (...x) => { seen.push(x); };
  const ch = [...card(w).querySelectorAll('a')].find(x => x.textContent.trim() === 'CHANGE'); if (ch) await click(w, ch);
  check('yours, joined: the way to change their rank and rights is on the card (CHANGE)', seen.length === 1 && seen[0][0] === '1-5410' && seen[0][1] === 'guild', said(w));
  for (const st of ['withdrawn', 'expired']) {
    w = await open2(its, H => { H.offers.$ho1.state = st; });
    check('an invitation ' + st + ' says so and has nothing to press', said(w).includes(st.toUpperCase()) && shut(w), said(w));
  }
}

/* ── What a person's profile lets you sign, in place ─────────────────────── */
{
  const profile = a => ({ entity: { Player: { id: a.player, substationId: a.player === '1-61' ? '4-4' : '4-1', guildId: a.player === '1-1204' ? '0-2' : '0-1' } } });
  const fix = {
    mcp_player_profile: profile,
    mcp_grid_preview: () => ({ ok: true, review_key: 'a'.repeat(64), effect: { station: { share_mw: 2880000, share_after_mw: 9200000 }, source: { spare_mw: 25e9, spare_after_mw: 24.9e9 } }, problems: [] }),
    mcp_grid_act: () => ({ ok: true }),
    mcp_ticket_preview: a => ({ act: a.act, effect: [], signs_words: 'YOU · ONCE', signs_as: { id: '1-194', words: 'MARROW · 1-194' } }),
    mcp_ticket_sign: () => ({ ok: true, result: { words: 'SENT 200g TO SABLE' } }),
    mcp_roster: { rows: [{ player_id: '1-194', role: 'primary' }] }, mcp_profiles_get: { profiles: [], assignments: [] },
    terminal_guild_admin_preview: a => ({ ok: true, guild_id: a.guildId, action: a.action, signed_as: { player_id: '1-194' }, impact: { substation: '4-1', share_now_mw: 5000, share_after_mw: 4998 }, problems: [], warnings: [] }),
    terminal_guild_admin: () => ({ ok: true, tx: 'ABC' }),
    terminal_guild_admin_overview: a => ({ ok: true, guild_id: a.guildId || '0-1', name: 'Orbital Hydro', owner: '1-1', levers: { invite: { ok: true, why: null }, kick: { ok: false, why: 'needs membership' } }, entry_rank: 101 }),
  };
  const tkt = w => [...w.document.querySelectorAll('.sx-float')].at(-1), prof = w => w.document.querySelector('.tel-panel .tel-prof');
  const acts = w => [...prof(w).querySelectorAll('.acts [data-act]')], does = w => acts(w).map(a => a.dataset.act).join(), lead = w => acts(w).filter(a => a.classList.contains('tel-key')).map(a => a.dataset.act).join();
  const press = (w, a) => prof(w).querySelector('.acts [data-act="' + a + '"]');
  const w = await open({ hash: room('tern'), fix, ms: 300 });
  check('a person\'s acts are one stack: ADD POWER leads when they are short of it, then SEND, CHALLENGE, GAME PROFILE', does(w) === 'add-power,send,challenge,profile' && lead(w) === 'add-power', does(w) + ' / ' + lead(w));
  check('…the leading key says its plan; each says what it does to a reader', words(press(w, 'add-power')) === 'ADD POWER TO TERN' && press(w, 'send').getAttribute('aria-label') === 'Send Alpha to Tern' && acts(w).every(a => a.getAttribute('role') === 'button' && (a.getAttribute('aria-label') || words(a))));
  check('the person: portrait large, name, what they are to you, whether they are on the line', !!prof(w).querySelector('.tel-face.s128') && words(prof(w).querySelector('.top .tel-name')) === 'TERN' && words(prof(w).querySelector('.top .tel-meta')) === 'Guild-mate · on the line', words(prof(w)));
  await click(w, press(w, 'profile'), 80);
  check('GAME PROFILE opens their one page (in the Console)', !!last(w, 'open_console_window') && last(w, 'open_console_window').args.route === 'lab/dossier/1-61', JSON.stringify(last(w, 'open_console_window')));
  await click(w, press(w, 'challenge'), 80);
  check('CHALLENGE opens a battle with them in the simulator', !!last(w, 'sim_address_open') && last(w, 'sim_address_open').args.playerId === '1-61', JSON.stringify(last(w, 'sim_address_open')));
  const wR = await open({ hash: '#comms/dm/1-88', fix, ms: 350 });
  check('toward a rival CHALLENGE leads and SEND follows; no INVITE', does(wR) === 'challenge,send,profile' && lead(wR) === 'challenge' && words(prof(wR).querySelector('.top .tel-meta')).startsWith('Rival'), does(wR) + words(prof(wR)));
  const opened = calls(w, 'open_console_window').length;
  await click(w, press(w, 'add-power'), 150);
  let tk = tkt(w);
  check('ADD POWER is a ticket over the conversation, to their station; nothing leaves the window', !!tk && /ADD POWER FOR TERN/.test(words(tk)) && /TO ?STATION 4-4/.test(words(tk)) && calls(w, 'open_console_window').length === opened, words(tk));
  type(w, tk.querySelector('input'), '6.4 KW'); await settle(w, 100);
  const gp = last(w, 'mcp_grid_preview');
  check('…previewed as typed, from your spare to their station', !!gp && gp.args.act === 'allocate' && gp.args.args.to === '4-4' && gp.args.args.power_mw === 6400000, JSON.stringify(gp && gp.args));
  check('…with nothing signed yet', !calls(w, 'mcp_grid_act').length);
  await click(w, act(tk, 'ALLOCATE'), 200);
  check('…and signs in place', last(w, 'mcp_grid_act') && last(w, 'mcp_grid_act').args.act === 'allocate' && /POWER ADDED/.test(words(tkt(w))), words(tkt(w)));
  await click(w, act(tkt(w), 'CLOSE') || act(tkt(w), 'DONE') || tkt(w), 60);

  const wS = await open({ hash: room('sable'), fix, ms: 300 });
  check('someone outside your guild can be invited from their profile', !!press(wS, 'invite') && !press(wS, 'add-power'), does(wS));
  let inv = press(wS, 'invite');
  if (!inv) { /* (their menu is the other door: the ticket itself is held through it) */
    await click(wS, ev(wS, '$s1').querySelector('.who .tel-name')); await has(wS, () => item(wS, 'invite to guild')); inv = item(wS, 'invite to guild');
  }
  if (inv) await click(wS, inv, 200);
  tk = tkt(wS);
  check('INVITE names who, where they land, that they pay nothing', !!tk && /INVITE SABLE/.test(words(tk)) && /LANDS ON ?4-1/.test(words(tk)) && /THEY PAY ?NOTHING/.test(words(tk)) && !calls(wS, 'terminal_guild_admin').length, words(tk));
  if (tk) await click(wS, act(tk, 'INVITE'), 200);
  check('…signed as you for your guild, here', !!last(wS, 'terminal_guild_admin') && last(wS, 'terminal_guild_admin').args.action === 'invite' && last(wS, 'terminal_guild_admin').args.guildId === '0-1' && !calls(wS, 'open_console_window').length);

  const wP = await open({ hash: room('sable'), fix, ms: 300 });
  const opener = press(wP, 'send'); opener.focus();
  await click(wP, opener, 150);
  tk = tkt(wP);
  check('SEND on the profile is a ticket over the conversation', !!tk && /SEND ALPHA TO SABLE/.test(words(tk)) && /FROM/.test(words(tk)), words(tk));
  key(wP, tk.querySelector('input'), 'Escape'); await settle(wP, 80);
  check('Escape puts the ticket away and gives the keys back to SEND', !tkt(wP) && wP.document.activeElement === press(wP, 'send'), wP.document.activeElement && wP.document.activeElement.outerHTML.slice(0, 100));
  if (tkt(wP)) await closeTicket(wP);
  await click(wP, press(wP, 'send'), 150); tk = tkt(wP);
  /* The amount a proper field with its unit after it and quick amounts; FROM a radio per source with what it holds;
     LEAVES live; the plan on the commit, shut with its reason until the amount is valid. */
  const amt = tk.querySelector('input[aria-label="Amount to send"]'), commit = () => [...tk.querySelectorAll('a.sui-screen-btn.sui-mod-primary')].pop(), quick = q => tk.querySelector('[data-quick="' + q + '"]'), from = k => tk.querySelector('[data-from="' + k + '"]');
  check('SEND: AMOUNT is its own field, the gram unit after it; the coins you hold named over it (ALPHA · TIDE), quick amounts 10g · 100g · 1kg · MAX', !!amt && amt === tk.querySelector('input') && tk.querySelector('.ms-send-unit').textContent === 'g' && words(tk.querySelector('.ms-send-coins')) === 'ALPHATIDE' && [...tk.querySelectorAll('[data-quick]')].map(c => c.dataset.quick).join(' ') === '10g 100g 1kg MAX', words(tk.querySelector('.ms-send-amount')));
  check('SEND: FROM is a radio per source with what each holds (you, the treasury you sign for; never one you cannot spend)', [...tk.querySelectorAll('[data-from]')].map(r => r.dataset.from).join() === 'you,0-1' && /YOU ?2\.41kg/.test(words(from('you'))) && /ORBITAL HYDRO TREASURY ?12\.40kg/.test(words(from('0-1'))) && /2,418\.5g/.test(from('you').querySelector('label').title) && from('you').querySelector('input').checked, words(tk.querySelector('.ms-send-from')));
  check('SEND: the field has no placeholder; SIGNS AS has its own row from the start (— until checked); their face is in the title', amt.placeholder === '' && [...tk.querySelectorAll('.sx-ticket-row')].some(r => /^SIGNS AS ?—$/.test(words(r)) && r.style.display !== 'none') && !!tk.querySelector('.sui-section-tag.ms-send-tag > .pp') && !tk.querySelector('.ms-send-to .pp'), words(tk));
  check('SEND: CANNOT BE TAKEN BACK is one piece', !!tk.querySelector('.ms-nowrap') && words(tk.querySelector('.ms-nowrap')) === 'CANNOT BE TAKEN BACK');
  check('SEND: TO is in the colour of who they are to you (Sable serves another guild: never our teal)', tk.querySelector('.ms-send-to').dataset.stance !== 'primary' && !tk.querySelector('.ms-send-to .sui-text-primary'), tk.querySelector('.ms-send-to').outerHTML);
  type(wP, amt, '1MG'); await settle(wP, 60);
  check('SEND: MG is asked about, never guessed (mg or Mg); KG and G are read whatever their case', /MG IS mg \(MILLIGRAMS\) OR Mg \(MEGAGRAMS\)/.test(words(tk)) && commit().getAttribute('aria-disabled') === 'true', words(tk));
  { const mg = tk.querySelector('[data-mg]'), us = mg ? [...mg.querySelectorAll('small.sui-unit.sx-g')].map(x => x.textContent) : [];
    check('SEND: the MG question draws mg and Mg in the unit\'s own type, their case kept', us.join(' ') === 'mg Mg', mg && mg.innerHTML); }
  type(wP, amt, '1.5kg'); await settle(wP, 60);
  check('SEND: a typed amount that carries its unit ("1.5kg") is not followed by a second g', tk.querySelector('.ms-send-unit').hidden === true);
  type(wP, amt, '0.001KG'); await settle(wP, 350);
  check('SEND: checked, then a new figure: the commit stays open and SIGNS AS keeps its answer while the new one is asked for', (type(wP, amt, '0.002KG'), commit().getAttribute('aria-disabled') !== 'true' && /SIGNS AS ?MARROW/.test(words(tk))), words(tk));
  await settle(wP, 350);
  type(wP, amt, '0.001KG'); await settle(wP, 350);
  check('SEND: …0.001KG is 1g', words(commit()) === 'SEND 1g TO SABLE', words(commit()));
  type(wP, amt, ''); await settle(wP, 60);
  check('SEND: with no amount the commit is shut and says why; LEAVES is what you hold', commit().getAttribute('aria-disabled') === 'true' && words(commit()) === 'SEND' && /NAME AN AMOUNT/.test(words(tk)) && /LEAVES ?2,418\.5g/.test(words(tk)) && /ARRIVES ?AT ONCE, ?CANNOT BE TAKEN BACK/.test(words(tk)), words(tk));
  type(wP, amt, '99999'); await settle(wP, 80);
  check('SEND: more than you hold is said on LEAVES and the commit stays shut, before anything is checked', /LEAVES ?MORE THAN YOU HOLD/.test(words(tk)) && commit().getAttribute('aria-disabled') === 'true' && !calls(wP, 'mcp_ticket_preview').some(c => c.args.args && c.args.args.to && c.args.args.to[0].amount === 99999000000), words(tk));
  check('SEND: the unit sits inside the amount field', !!amt.closest('.ms-send-field') && !!amt.closest('.ms-send-field').querySelector('.ms-send-unit'));
  amt.focus(); await click(wP, quick('100g'), 20);
  { const r = [...tk.querySelectorAll('.sx-ticket-row')].find(x => /^SIGNS AS/.test(words(x)));
    check('SEND: a valid amount holds the SIGNS AS row at once (CHECKING until the signer answers); a quick amount leaves the keys in AMOUNT', !!r && r.style.display !== 'none' && /CHECKING|MARROW/.test(words(r)) && wP.document.activeElement === amt, r && words(r)); }
  await settle(wP, 330);
  check('SEND: a quick amount fills the field; LEAVES follows; the commit carries the plan once the backend checked it', amt.value === '100' && /LEAVES ?2,318\.5g/.test(words(tk)) && words(commit()) === 'SEND 100g TO SABLE' && commit().getAttribute('aria-disabled') !== 'true' && /SIGNS AS ?MARROW · 1-194/.test(words(tk)), words(commit()) + ' ' + words(tk));
  await click(wP, quick('MAX'), 350);
  check('SEND: MAX is all of it, every digit; it leaves 0g, as a warning', amt.value === '2,418.5' && [...tk.querySelectorAll('.sx-ticket-value')].some(v => v.textContent === '0g' && v.classList.contains('sui-text-warning')) && words(commit()) === 'SEND 2,418.5g TO SABLE', amt.value + ' ' + words(commit()));
  const pick = async k => { const r = from(k).querySelector('input'); r.checked = true; r.dispatchEvent(new wP.Event('change', { bubbles: true })); await settle(wP, 350); };
  await pick('0-1');
  check('SEND: from the treasury it is a VaultSend from that guild, checked as typed; the unit is g only', last(wP, 'mcp_ticket_preview').args.act === 'guild_send' && last(wP, 'mcp_ticket_preview').args.args.guild === '0-1' && !!tk.querySelector('.ms-send-unit small.sui-unit.sx-g'), JSON.stringify(last(wP, 'mcp_ticket_preview').args));
  await pick('you');
  type(wP, amt, '1.5kg'); await settle(wP, 350);
  check('grams: an amount typed with its unit is read exactly (1.5kg is 1,500g); the plan says it in grams', last(wP, 'mcp_ticket_preview').args.args.to[0].amount === 1500000000 && words(commit()) === 'SEND 1,500g TO SABLE', words(commit()));
  type(wP, amt, '250mg'); await settle(wP, 350);
  check('grams: …below a gram too (250mg)', last(wP, 'mcp_ticket_preview').args.args.to[0].amount === 250000 && words(commit()) === 'SEND 250mg TO SABLE', words(commit()));
  type(wP, amt, '200'); await settle(wP, 350);
  check('SEND: nothing was signed by typing, checking or picking', !calls(wP, 'mcp_ticket_sign').length);
  await click(wP, commit(), 200);
  const ts = last(wP, 'mcp_ticket_sign');
  check('…and SEND signs in place', !!ts && ts.args.act === 'send' && ts.args.args.to[0].player === '1-1204' && ts.args.args.to[0].amount === 200000000, JSON.stringify(ts && ts.args));
  check('no DOSSIER word is left in the window', ![w, wS, wP, wR].some(x => /DOSSIER/i.test(text(x))));
}

done();
