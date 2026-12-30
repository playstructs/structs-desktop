/* Structs.Tel — the conversation: one room, thread or direct line, drawn as the black screen of the device. It reads the
 * room, keeps it at its newest line, groups what one person says, folds what the room does, sends, and holds the message
 * box. Objects are drawn by tel-cards.js, Ping by tel-ping.js, commands by comms-commands.js.
 * → Tel.log(o) = { node, focus, cards, msgs, room, ping, draft, attach, offer, share, plays, goEvent, destroy }
 *   o: { target, at, thread, root, alive(), onThread(m), onRoom(room, why), nav(hash), onSpeakAs(key), onGo(hash), noAs, draft } */
(function () {
  'use strict';
  const K = window.Kit, S = window.ConsoleServices, Shell = window.Shell, C = window.Comms, T = window.Tel;
  const { ANY_ID, ICONS, PLAYER_ID, QUICK, carried, carry, clean, commandOf, countSoon, cue, dayOf, destinations, emoteKind, hhmm, hub, idsIn, imageKind, isLine, learnAll, machine, mineId, nameOf, objectOf, objectSaid, personSaid, pidOf, playerNames, quietLine, rawFile, refsFor, removed, roomName, runWhen, say, sideOf, sideTone, speaker, watch, when, whoOf } = window.Comms;
  const { el, put, fill, verb, icon, face, meta, menuMark } = T;

  /* Raids and shares already offered are not offered again in any room this window opens. */
  const shared = new Set();
  const full = ts => (when(ts) === hhmm(ts) ? hhmm(ts) : when(ts) + ' \u00b7 ' + hhmm(ts));
  const attr = id => String(id).replace(/["\\]/g, '');

  /* A code section, as typed: its own box, and COPY. */
  function codeBox(text) {
    let back = 0;
    const v = verb('COPY', () => { try { navigator.clipboard.writeText(text); v.textContent = 'COPIED'; clearTimeout(back); back = setTimeout(() => { v.textContent = 'COPY'; }, 2000); } catch (e) { /* no clipboard */ } }, { label: 'Copy the code', act: 'copy-code' });
    const pre = put(el('pre'), el('code', '', text)), n = put(el('div', 'tel-code'), pre, v); pre.tabIndex = 0;
    /* A line that runs on past the edge fades there until it has been scrolled to its end. */
    const more = () => n.classList.toggle('more', pre.scrollWidth - pre.clientWidth - pre.scrollLeft > 2);
    pre.addEventListener('scroll', more, { passive: true });
    if (window.ResizeObserver) new ResizeObserver(more).observe(pre);
    return n;
  }
  /* A person's own words: exactly as typed (Alpha in grams), with their marks drawn (chat-text.js) and who is named and what
     the game knows picked out. */
  function prose(text) {
    const s = el('span', 'words'), names = [...playerNames.values()].filter(n => n && n.length > 1).sort((a, b) => b.length - a.length).slice(0, 300);
    const re = names.length ? new RegExp('(@(?:' + names.map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + '))(?![\\w-])', 'gi') : null;
    const plain = t => { const said = K.gramsIn(t, { exact: true }); if (!re) return said; const n = el('span'); said.split(re).forEach((b, i) => { if (b) n.append(i % 2 ? el('span', 'at', b) : b); }); return n; };
    s.append(window.StructsChatText.draw(text, plain, codeBox));
    /* (A short piece of code is one word: an id never breaks at its hyphen.) */
    for (const c of s.querySelectorAll('code')) if (c.parentNode.tagName !== 'PRE' && c.textContent.length <= 24) c.classList.add('whole');
    return T.colourNames(s);
  }

  T.log = o => {
    const t = o.target, net = hub.net, guild = hub.key, actor = net.user_id, nav = o.nav || (h => Shell.go(h));
    let room = t.room || null, msgs = [], state = 'reading', failure = '', reply = null, editing = null, seen = null, newAt = null, dead = false,
      hasOlder = true, cursor = null, olderBusy = false, lseq = 0, marked = '', at = o.at || null, plays = [], tellOffer = null;
    const notes = [], unfolded = new Set(), alive = () => !dead && o.alive(), joined = () => !!(room && room.joined);
    const ownObject = () => t.objectId || objectOf(room) || '', own = () => { const id = ownObject(); return ANY_ID.test(id || '') ? id : ''; };
    const direct = () => (room && room.section === 'direct' && PLAYER_ID.test(room.player_id || '') ? room.player_id : PLAYER_ID.test(t.playerId || '') ? t.playerId : null);
    const me = () => hub.selfName || speaker().name || 'You';

    const top = el('div', 'tel-subject'), jump = el('div'), list = el('div', 'tel-log'), pingSlot = el('div', 'tel-pingslot'), tellSlot = el('div'), typing = el('div', 'tel-typing'), line0 = el('div', 'tel-line');
    const node = put(el('div', 'tel-conv'), top, jump, list, pingSlot, tellSlot, typing, line0);
    list.setAttribute('role', 'log'); list.setAttribute('aria-label', 'Messages'); list.tabIndex = -1; typing.setAttribute('aria-live', 'polite');
    const density = () => list.classList.toggle('compact', C.density() === 'compact');
    density();

    /* ── Where the log stands ──────────────────────────────────────────────
       A room opens on its newest line (or its first unread one) and stays there as rows grow, until the reader's own hand
       moves it; a redraw keeps the line they were reading. */
    let pinned = true, landing = null, handAt = 0, timers = [];
    const atFoot = () => list.scrollHeight - list.scrollTop - list.clientHeight < 24;
    const toFoot = () => { list.scrollTop = list.scrollHeight; };
    for (const ev of ['wheel', 'touchmove', 'pointerdown', 'keydown']) list.addEventListener(ev, () => { handAt = Date.now(); }, { passive: true });
    list.addEventListener('scroll', () => {
      if (atFoot()) { pinned = true; landing = null; if (jump.firstChild) paintJump(); return; }
      if (Date.now() - handAt < 1500) { pinned = false; landing = null; }
    }, { passive: true });
    function placeNew() {
      const dv = list.querySelector('[data-new]');
      if (!dv) { landing = null; return false; }
      const y = Math.max(0, list.scrollTop + dv.getBoundingClientRect().top - list.getBoundingClientRect().top - 8);
      if (y >= list.scrollHeight - list.clientHeight - 1) { landing = null; toFoot(); return true; }
      list.scrollTop = y;
      return true;
    }
    const hold = () => { if (at || !alive()) return; if (landing) { placeNew(); return; } if (pinned && list.scrollHeight - list.scrollTop - list.clientHeight > 1) toFoot(); };
    const grow = typeof ResizeObserver === 'function' ? new ResizeObserver(hold) : null;
    function watchRows() {
      for (const h of timers) clearTimeout(h);
      timers = [80, 300, 900].map(ms => setTimeout(hold, ms));
      if (grow) { grow.disconnect(); grow.observe(list); for (const c of list.children) grow.observe(c); }
    }

    /* ── The message box ──────────────────────────────────────────────────── */
    let ready = false, commands = null;
    /* What was named here lately, newest first. */
    const namedHere = () => [...new Set(msgs.slice(-40).flatMap(m => idsIn(m.body).concat(m.ping && m.ping.subject && m.ping.subject.id || [])).reverse())];
    const comp = window.CommsComposer({
      onPaid: (to, said) => offer({ key: 'send:' + to.id + ':' + said, kind: 'send', parts: [[me(), 'n', 'primary'], ['SENT', 'v'], [to.name, 'o', sideTone(to.id)], [said, 'o']], text: 'sent ' + to.name + ' ' + said }),
      noAs: !!o.noAs, ph: o.thread ? 'Reply' : 'Message \u00b7 # attach \u00b7 /help', off: !!t.unavailable, commands: o.thread ? null : repaint => (commands && !editing ? commands.list(repaint) : []), words: () => !!editing, onSend: submit, onSpeakAs: o.onSpeakAs, nav,
      payTo: () => { const pid = direct(); return pid && pid !== mineId() ? { id: pid, name: nameOf(((hub.refs.get(pid) || {}).card || {}).title || (room && room.name) || pid, pid) } : null; },
      treasury: () => !!(hub.me && /^0-\d{1,9}$/.test(hub.me.guild_id || '')),
      complete: before => { const x = commandOf(String(before || '').split(/\s+/)[0]), who = x && /PLAYER/.test(x.arg) && String(before).trim().split(/\s+/).length === 1;
        return [...new Set((who ? [...playerNames.values()] : []).concat(msgs.map(m => m.sender_name).filter(Boolean), who ? [] : msgs.flatMap(m => idsIn(m.body))))]; },
      named: namedHere,
      onEscape: () => { if (editing) { stopEdit(); return true; } if (reply) { reply = null; comp.setChip(); return true; } return false; },
      onRefs: (ids, why) => { if (o.thread || !ready) return; const c = carried(), mine = ownObject(); if (why === 'sent') hub.carry = null; else carry(ids.concat(c && mine && c.ids.includes(mine) ? [mine] : [])); routes(); },
    });
    line0.append(comp.node);
    if (!o.thread) {
      const c = carried(), mine = ownObject();
      if (c && c.about && !c.ids.includes(c.about.id) && c.about.id !== mine) c.about = null;
      for (const id of [...new Set(((c && c.ids) || []).concat(o.draft || []))]) if (id !== mine) comp.attach(id);
    }
    ready = true;
    /* TO: where an object carried here may go instead. */
    function routes() {
      const c = carried(), mine = ownObject();
      comp.dest.replaceChildren();
      if (o.thread || !o.onGo || !c || !c.about || !(c.ids.includes(c.about.id) || c.about.id === mine)) return;
      const to = destinations(c);
      if (to.length < 2) return;
      comp.dest.append(put(el('div', 'tel-to'), meta('To'), ...to.map(d => { const on = d.is(t, room), v = verb(d.label, () => { if (on) return; const now = carried(); if (now) carry([...new Set(now.ids.concat(now.about ? [now.about.id] : []))]); o.onGo(d.open); }, { on }); v.dataset.dest = d.key; return v; })));
    }
    if (!o.thread && carried() && carried().about) {
      routes(); const c = carried();
      refsFor([c.about.id].concat(c.about.owner ? [c.about.owner] : [])).then(() => { const card = (hub.refs.get(c.about.id) || {}).card, ow = card && card.owner && card.owner.id; return ow ? refsFor([ow]) : 0; }).then(() => { if (alive()) routes(); }).catch(() => {});
    }
    if (room) hub.viewing.set(node, room.room_id);

    const cards = T.cards({
      alive, nav, guild, net, actor, room: () => room, joined, thread: !!o.thread, own: ownObject, msgs: () => msgs, account: () => hub.me, directTo: direct,
      ping: (kind, id) => ping.open(kind, id), tell: offer, seeRally: m => (window.TelWindow && window.TelWindow.seeRally ? window.TelWindow.seeRally(m.event_id, m.room_id) : null),
      redraw: () => { if (state === 'ok') draw(); },
    });
    const ping = T.ping({ alive, joined, thread: !!o.thread, room: () => room, own, comp, cards, net, actor, named: namedHere, slot: pingSlot });
    if (!o.thread) commands = window.CommsCommands({ target: t, comp, cards, guild, net, actor, nav, alive, own, msgs: () => msgs, submit, note, help, back: text => { if (!comp.field.value) comp.field.value = text; }, ping: (k, id, n) => ping.open(k, id, n), get room() { return room; },
      shared: (res, posted) => { shared.add(res.key); cards.dismiss(res); echoPost(posted, res.frame); paintTell(); }, onRoom: o.onRoom, onSpeakAs: o.onSpeakAs });

    /* What only you see: a refusal, or /help. The same note again replaces the last. */
    function note(text) { cue('ui.denied'); const last = notes[notes.length - 1]; if (last && !last.help && last.body === text) last.ts = Date.now(); else notes.push({ local: 'note', event_id: '~n' + (++lseq), body: text, ts: Date.now() }); draw(); }
    function help() { notes.push({ local: 'note', help: true, event_id: '~n' + (++lseq), body: '', ts: Date.now() }); draw(); toFoot();
      /* (It opens on its first line, however long it is.) */
      const c = [...list.querySelectorAll('[data-help]')].pop(), up = c ? list.getBoundingClientRect().top - c.getBoundingClientRect().top : 0; if (up > 0) { pinned = false; list.scrollTop -= up + 8; } }

    /* A room that is an object's: the object heads it. */
    function subject() {
      const id = own(), card = id && (hub.refs.get(id) || {}).card;
      fill(top, card && !o.thread ? cards.subject(card, (hub.refs.get(id) || {}).at) : null);
    }

    /* ── What can be done to a line ───────────────────────────────────────── */
    /* Changing a line borrows the message box: what was being written is held, and comes back when the change is sent or left. */
    let held = '';
    function startEdit(m, text) { if (!editing) held = comp.field.value; editing = m; reply = null; comp.field.value = text; comp.setChip('EDITING', m.sender_name, clean(m.body), stopEdit); comp.field.focus(); }
    function stopEdit() { if (!editing) return; editing = null; comp.field.value = held; held = ''; comp.setChip(); }
    const startReply = m => { stopEdit(); reply = m; comp.setChip('REPLY TO', whoOf(m), clean(m.body), () => { reply = null; comp.setChip(); }); comp.field.focus(); };
    async function react(m, k, on) {
      if (m.reacting) return;
      m.reacting = true;
      try { const r = await S.commsReact({ guildId: guild, roomId: room.room_id, userId: actor, eventId: m.event_id, key: k, on, current: alive }); m.reactions = r.reactions; m.refusal = ''; } catch (e) { m.refusal = say(e); }
      m.reacting = false;
      if (alive()) draw();
    }
    const keyWord = k => K.up(String(k || '').replace(/^:|:$/g, ''));
    const reactArt = k => { const n = String(k || '').replace(/^:|:$/g, ''); return /^:.+:$/.test(k) && ICONS.has(n) ? icon(n, '') : el('span', 'glyph', k); };
    function reactMenu(anchor, m) {
      const f = T.float('tel-react-pick'), row = el('div', 'tel-reacts');
      for (const k of QUICK) { const on = (m.reactions || []).some(r => r.key === k && r.mine), b = T.press(put(el('a', 'item tel-react' + (on ? ' mine' : '')), reactArt(k)), 'React ' + keyWord(k), () => { pop.close(true); react(m, k, !on); }); b.title = keyWord(k); row.append(b); }
      f.scr.append(row);
      const pop = T.layer(anchor, f, { end: true });
      row.firstChild.focus();
    }
    async function moderate(m, action) {
      try { const r = await S.commsModerate({ action, guildId: guild, roomId: room.room_id, userId: actor, eventId: m.event_id, sender: m.sender, current: alive }); if (Array.isArray(r.pinned)) room.pinned = r.pinned; if (o.onRoom) o.onRoom(room, 'pins'); } catch (e) { m.refusal = say(e); }
      if (alive()) draw();
    }
    function msgMenu(anchor, m) {
      const mine = m.self, talk = [], keep = [], end = [];
      if (joined()) talk.push(['reply', 'REPLY', () => startReply(m)]);
      if (joined() && !o.thread && o.onThread) talk.push(['combat-log', 'OPEN THREAD', () => o.onThread(m)]);
      if (joined()) talk.push(['add', 'REACT', () => reactMenu(anchor, m)]);
      if (room && room.can_pin_messages === true) { const on = (room.pinned || []).includes(m.event_id); keep.push(['beacon', on ? 'UNPIN' : 'PIN', () => moderate(m, on ? 'unpin' : 'pin')]); }
      if (mine && ['text', 'emote'].includes(m.kind)) keep.push(['edit', 'EDIT', () => startEdit(m, m.body)]);
      keep.push(['copy', 'COPY WORDS', () => { try { navigator.clipboard.writeText(String(m.body || '')); } catch (e) { /* no clipboard */ } }]);
      if (mine || (room && room.can_redact_others === true)) end.push(['close', 'DELETE', () => Shell.ticket({ title: 'Delete message', verb: 'DELETE', tone: 'destructive', rows: [['from', whoOf(m)], ['sent', when(m.ts)], ['in', roomName(room)]], note: (t => (t.length > 120 ? t.slice(0, 119) + '\u2026' : t))(clean(m.body)),
        sign: () => S.commsModerate({ action: 'remove', guildId: guild, roomId: room.room_id, userId: actor, eventId: m.event_id, sender: m.sender, current: alive }) }).then(ok => { if (ok && alive()) { m.kind = 'notice'; m.body = 'message removed'; m.gone = true; draw(); } }), 'trouble']);
      T.menu(anchor, [talk, keep, end], { end: true, label: 'Message from ' + whoOf(m), onClose: () => anchor.closest('.tel-msg') && anchor.closest('.tel-msg').classList.remove('held') });
      const row = anchor.closest('.tel-msg'); if (row && T.menuOpen()) row.classList.add('held');
    }
    function tools(m) {
      if (m.local || !String(m.event_id).startsWith('$') || !room) return null;
      const tool = (kid, label, act) => { const a = T.press(put(el('a'), kid), label, () => act(a)); a.title = label; return a; };
      return put(el('div', 'tel-tools'), joined() ? tool(icon('add', ''), 'React', a => reactMenu(a, m)) : null, joined() ? tool(icon('reply', ''), 'Reply', () => startReply(m)) : null, tool(icon('menu', ''), 'More', a => msgMenu(a, m)));
    }
    function reactions(m) {
      const rs = m.reactions || [];
      if (!rs.length || m.local) return null;
      return put(el('div', 'tel-reacts'), ...rs.map(r => { const c = T.press(put(el('a', 'tel-react' + (r.mine ? ' mine' : '')), reactArt(r.key), String(r.count)), keyWord(r.key) + ', ' + r.count, () => react(m, r.key, !r.mine)); c.setAttribute('aria-pressed', String(!!r.mine)); c.title = keyWord(r.key); return c; }));
    }
    function media(m) {
      const slot = el('div', 'tel-media'), kind = imageKind(m.body);
      const show = verb('SHOW', async () => {
        fill(slot, T.loading('Reading the image'));
        try {
          const r = await S.commsMedia(guild, m.mxc, 320);
          if (!alive()) return;
          if (!r || !/^data:image\/(png|jpeg|gif|webp);base64,/.test(r.data_url || '')) throw Error('Image unavailable.');
          const i = el('img', 'tel-image'); i.alt = 'Image from ' + (whoOf(m) || 'a player'); i.src = r.data_url; m.shown = i; fill(slot, i);
        } catch (e) { if (alive()) fill(slot, el('span', 'trouble', say(e))); }
      }, { label: 'Show the image from ' + (whoOf(m) || 'a player') });
      return fill(slot, m.shown || put(el('div', 'tel-file'), icon('document'), el('span', 'tel-fig', 'IMAGE' + (kind ? ' \u00b7 ' + kind : '')), show));
    }

    /* ── One line ─────────────────────────────────────────────────────────── */
    const drew = new Set(), openedAt = Date.now();
    let primed = false;
    /* What you did reads "You claimed …"; any other words after /me were written after your name, and keep it. */
    const PAST = /^(claimed|launched|raided|defended|responded|hashed|covered|added|sent)\b/i;
    const playName = (m, pid) => [m.self ? 'YOU' : whoOf(m), 'n', m.self ? 'primary' : sideTone(pid)];
    /* What happened in the room, said by the device: play lines, joins, proofs, notes. null = a person speaking. */
    /* What the chat service says it did, in the window's words: it is a channel here, and a place's channel is called by
       the place's name, not by the "Planet 2-39322" it was made under. */
    const setup = body => String(body || '').replace(/^named the room\b( \u201c(?:planet|fleet) \d{1,2}-\d{1,9}\u201d)?/i, 'named the channel').replace(/^removed the room name/i, 'removed the channel\'s name');
    function event(m) {
      const pid = m.player_id || pidOf(m.sender), clock = [hhmm(m.ts), 't'];
      if (m.local === 'play') return T.play(m.play, m.parts, m.verb ? m.verb() : null);
      if (m.local === 'note') return m.help ? helpCard(m) : put(el('div', 'tel-note'), meta('Only you see this'), el('span', '', m.body));
      if (m.gone || (m.kind === 'notice' && m.body === 'message removed')) return T.play('note', [['transmission withdrawn', 'v'], clock]);
      if (m.kind === 'emote' && m.local !== 'echo') { const s = clean(m.body); return T.play(emoteKind(s), [m.self && !PAST.test(s) ? [nameOf(m.sender_name || pid, pid), 'n', 'primary'] : playName(m, pid), [s, 'v'], clock]); }
      if (m.power_ask && m.power_ask.kind === 'ask' && room) return cards.askLine(m);
      if (m.power_ask && m.power_ask.kind === 'done') {
        const ask = msgs.find(x => x.event_id === m.power_ask.ask), mw = ask && ask.power_ask ? (Number(ask.power_ask.short_mw) > 0 ? ask.power_ask.short_mw : ask.power_ask.need_mw) : 0;
        return T.play('covered', [playName(m, pid), ['covered', 'v'], [ask ? whoOf(ask) : personSaid(m.power_ask.player), 'n'], [mw ? 'with ' + K.watts(Number(mw)).textContent : '', 'v'], clock]);
      }
      if (m.invite && m.invite.kind !== 'offer') { const a = window.GuildInvites.answered(m.invite); return T.play('join', [[a[1], 'v'], clock]); }
      if (m.kind === 'guild_plan') return T.play('join', [[m.body, 'v'], clock]);
      if (machine(m)) return T.play('proof', [[m.work.kind === 'done' && PLAYER_ID.test(m.work.helper || '') ? personSaid(m.work.helper) : whoOf(m), 'n'], [(m.work.kind === 'done' ? 'sent the proof for the ' : 'found the proof for the ') + String(m.work.task || 'work').toLowerCase() + ' on', 'v'], [objectSaid(m.work.object), 'o'], clock]);
      if (m.kind === 'event') return T.play('join', [[whoOf(m), 'n'], [setup(String(m.body || '').replace(/(^|\s)(1-\d{1,9})(?=$|[\s,.])/g, (all, gap, id) => gap + (id === mineId() ? 'you' : personSaid(id)))), 'v'], clock]);
      return null;
    }
    function one(m, prev) {
      const n = event(m) || said(m, prev), id = m.event_id;
      n.dataset.event = id; if (m.kind === 'emote' || m.local === 'play') n.title = full(m.ts);
      if (id && !drew.has(id)) { drew.add(id); if (primed) { n.classList.add('arrive'); if (m.mentions_me && !m.self) cue('alert.chime'); } }
      return n;
    }
    const runs = (m, p) => !!p && !isLine(p) && p.kind !== 'emote' && !event1(p) && p.sender === m.sender && Math.abs(m.ts - p.ts) < 420000 && dayOf(p.ts) === dayOf(m.ts);
    const event1 = m => !!(m.gone || m.local === 'play' || m.local === 'note' || m.kind === 'event' || (m.power_ask && room) || (m.invite && m.invite.kind !== 'offer'));
    function said(m, prev) {
      const pid = m.player_id || pidOf(m.sender), cont = runs(m, prev), side = sideOf(pid), n = el('div', 'tel-msg' + (m.self ? ' mine' : side === 'rival' ? ' rivalm' : '') + (cont ? ' cont' : ''));
      if (m.event_id === at) n.classList.add('sought'); else if (m.mentions_me && !m.self) { n.classList.add('named'); n.dataset.named = '1'; }
      if (m.local === 'echo' && m.state === 'failed') n.classList.add('failed');
      const shownName = K.up(nameOf(m.sender_name || (m.self ? me() : m.sender), pid, m.self));
      const who = tag => { const a = el('a', tag, shownName); return PLAYER_ID.test(pid || '') ? T.personDoor(a, pid, m.sender_name, () => room) : a; };
      const time = el('span', 'ctime', hhmm(m.ts)); time.title = full(m.ts);
      const body = el('div', 'said');
      if (!cont) {
        const f = face(pid, m.pfp_attrs, 40), clock = meta(hhmm(m.ts)); clock.title = full(m.ts);
        if (PLAYER_ID.test(pid || '')) { f.addEventListener('click', e => { e.stopPropagation(); T.personMenu(f, pid, m.sender_name, room); }); f.classList.add('door'); }
        put(n, f);
        put(body, put(el('div', 'who'), who('tel-name'), !m.self && m.sender_tag && !C.hidden() ? T.tag(K.up(m.sender_tag)) : null, m.admin ? T.tag('ADMIN') : null, clock, m.mentions_me && !m.self ? meta('names you', 'you') : null));
      }
      put(n, time);
      if (m.reply_to && (m.reply_sender || m.reply_excerpt)) { const q = put(el('div', 'quote'), el('span', '', (m.reply_sender ? T.cased(nameOf(m.reply_sender)) + ': ' : '') + clean(m.reply_excerpt || '').replace(/\s+/g, ' '))); q.title = q.textContent; put(body, q); }
      /* What it carries is drawn first: a message that is only a battle, a ping or ids is said by its card. */
      const carries = [];
      if (m.mxc) carries.push(media(m));
      if (m.ping) carries.push(cards.ping(m));
      if (m.work && m.work.kind === 'offer' && room) carries.push(cards.work(m));
      if (m.sim && room) carries.push(cards.sim(m));
      if (m.invite && m.invite.kind === 'offer' && room) carries.push(cards.invite(m));
      carries.push(...cards.chips(m));
      const raw = m.sim || (m.mxc && rawFile(m.body)) || m.invite || cards.bare(m) ? '' : m.ping ? (m.ping.kind === 'rally' ? String(m.ping.note || '').trim() : '') : String(m.body == null ? '' : m.body).trim();
      const p = el('p', '', null); put(p, who('cn'));
      if (/\n/.test(raw) || window.StructsChatText.parse(raw).some(b => b.t !== 'p')) n.classList.add('many');
      if (raw) put(p, prose(raw)); else if (!carries.filter(Boolean).length) put(p, el('span', 'quiet', m.kind === 'image' ? 'Image' : 'No words'));
      if (m.edited) put(p, el('span', 'tel-edited', 'edited'));
      if (!raw && carries.filter(Boolean).length) p.classList.add('wordless');
      put(body, p, ...carries, reactions(m));
      if (m.replies) put(body, put(el('div', 'tel-replies'), verb(m.replies.n + (m.replies.n === 1 ? ' REPLY' : ' REPLIES'), () => o.onThread && o.onThread(m)), meta('last ' + hhmm(m.replies.last))));
      if (m.local === 'echo' && m.state === 'sending') put(body, put(el('div', 'tel-sending'), meta('Transmitting\u2026')));
      if (m.local === 'echo' && m.state === 'failed') put(body, put(el('div', 'tel-fail'), icon('attention'), el('span', 'why', 'Not transmitted' + (m.error ? ' \u00b7 ' + m.error : '')), verb('RETRY', () => deliver(m)), verb('DELETE', () => { msgs = msgs.filter(x => x !== m); draw(); })));
      if (m.refusal) put(body, put(el('div', 'tel-fail'), icon('attention'), el('span', 'why', m.refusal)));
      return put(n, body, tools(m));
    }
    function helpCard(m) {
      const f = el('div', 'tel-help'); f.dataset.help = '1';
      const groups = new Map(); for (const c of (commands ? commands.list() : []).slice().sort((a, b) => C.GROUPS.indexOf(a.g) - C.GROUPS.indexOf(b.g))) { if (!groups.has(c.g)) groups.set(c.g, []); groups.get(c.g).push(c); }
      const cmd = c => T.press(put(el('a', 'cmd'), put(el('span', 'c'), el('span', 'tel-fig press', c.c), c.arg ? el('span', 'arg', ' ' + c.arg.toLowerCase()) : null), el('span', 'say', c.say)), c.c + ' ' + c.say, () => { comp.field.value = c.c + (c.arg ? ' ' : ''); comp.field.dispatchEvent(new Event('input', { bubbles: true })); comp.field.focus(); });
      const col = (label, ...kids) => put(el('div', 'col'), el('div', 'tel-sec', label), ...kids);
      const keys = [['\u2318K', 'Find a channel'], ['ALT \u2191 \u2193', 'Channel up or down'], ['ALT SHIFT \u2193', 'Next unread channel'], ['ESC', 'Close, then mark read']].map(([k, s]) => put(el('div', 'cmd'), el('span', 'c', k), el('span', 'say', s)));
      const how = [['**bold**', '\u2318B'], ['*italic*', '\u2318I'], ['`code`', '\u2318E'], ['```', 'A code section, to the next ```'], ['- ', 'A bullet, at the start of a line'], ['SHIFT ENTER', 'New line']].map(([k, s]) => put(el('div', 'cmd'), el('span', 'c', k), el('span', 'say', s)));
      return put(f, put(el('div', 'top'), T.title('Commands'), meta('Only you see this'), menuMark('Close the command list', () => { notes.splice(notes.indexOf(m), 1); draw(); }, 'close')), put(el('div', 'cols'), ...[...groups].map(([g, cs]) => col(g, ...cs.map(cmd))), col('WRITING', ...how), col('KEYS', ...keys)));
    }

    /* ── Folds: what a room does without anyone speaking is one line ───────── */
    function fold(key, kind, parts, time, n, each) {
      const open = unfolded.has(key), a = T.play(kind, parts.concat([[time, 't']]));
      a.dataset.event = key; a.dataset.fold = String(n); a.classList.add('fold');
      if (n > 1) { T.press(a, a.querySelector('.said').textContent + (open ? ' Hide each.' : ' Show each.'), () => { if (open) unfolded.delete(key); else unfolded.add(key); draw(); }); a.setAttribute('aria-expanded', String(open)); a.querySelector('.said').append(el('span', 'quiet', open ? ' \u2212' : ' +')); }
      return open ? [a].concat(each()) : [a];
    }
    function quietRun(run) {
      const by = new Map(), gone = run.filter(removed).length;
      /* (Each person once, with everything they did; people who did the same are said together.) */
      const did = new Map(); for (const m of run) if (!removed(m)) { const n = whoOf(m), b = setup(m.body); if (!did.has(n)) did.set(n, []); if (!did.get(n).includes(b)) did.get(n).push(b); }
      for (const [n, acts] of did) { const b = acts.length > 1 ? acts.slice(0, -1).join(', ') + ' and ' + acts[acts.length - 1] : acts[0]; by.set(b, (by.get(b) || []).concat(n)); }
      const parts = [];
      for (const [body, names] of by) { if (parts.length) parts.push([';', 'v']); if (names.length > 3) parts.push([names.length + ' players', 'v']); else names.forEach((n, i) => { if (i) parts.push([i === names.length - 1 ? 'and' : ',', 'v']); parts.push([n, 'n']); }); parts.push([body, 'v']); }
      if (gone) { if (parts.length) parts.push([',', 'v']); parts.push([gone === 1 ? 'a transmission was withdrawn' : gone + ' transmissions were withdrawn', 'v']); }
      return fold(run[0].event_id, 'join', parts, runWhen(run), run.length, () => run.map(m => { const n = event(m) || said(m, null); n.dataset.event = m.event_id; n.classList.add('each'); return n; }));
    }
    function proofRun(run) {
      const names = [...new Set(run.map(whoOf))], parts = [];
      names.slice(0, 2).forEach((n, i) => { if (i) parts.push([names.length > 2 ? ',' : 'and', 'v']); parts.push([n, 'n']); });
      parts.push([(names.length > 2 ? 'and ' + (names.length - 2) + ' more ' : '') + 'found ' + run.length + ' proofs', 'v']);
      return fold(run[0].event_id, 'proof', parts, runWhen(run), run.length, () => run.map(m => { const n = event(m); n.dataset.event = m.event_id; n.classList.add('each'); return n; }));
    }
    /* Thread replies are counted on their root here, and read in the thread. */
    function shown() {
      const tally = new Map(), out = [];
      for (const m of msgs) {
        if (!o.thread && m.thread_root && !m.local) { const x = tally.get(m.thread_root) || { n: 0, last: 0 }; x.n++; x.last = Math.max(x.last, m.ts); tally.set(m.thread_root, x); continue; }
        out.push(m);
      }
      for (const m of out) m.replies = tally.get(m.event_id) || null;
      return out.concat(notes, o.thread ? [] : plays).sort((a, b) => a.ts - b.ts);
    }

    /* ── Drawing ──────────────────────────────────────────────────────────── */
    function draw() {
      if (!alive()) return;
      const stick = atFoot() || (pinned && !at && !landing);
      let anchor = null;
      if (!stick && !landing && list.firstChild) {
        const lt = list.getBoundingClientRect().top;
        for (const c of list.children) { const r = c.getBoundingClientRect(); if (c.dataset.event && r.bottom > lt) { anchor = { id: c.dataset.event, dy: r.top - lt }; break; } }
        if (!anchor) anchor = { foot: list.scrollHeight - list.scrollTop };
      }
      const out = [];
      if (state === 'reading') out.push(T.loading('Establishing link'));
      else if (state === 'failed') out.push(T.trouble('Link lost \u00b7 ' + failure, loadTimeline));
      else {
        const all = shown();
        if (at) out.push(put(el('div', 'tel-jump'), el('span', 'what', 'Around ' + when((msgs.find(m => m.event_id === at) || {}).ts)), verb('LATEST', () => { at = null; loadTimeline(); })));
        let earlier = !at && joined() && hasOlder && msgs.length && !o.thread ? (olderBusy ? meta('Reading\u2026') : verb('EARLIER', older)) : null;
        if (o.thread && o.root) out.push(one(Object.assign({}, o.root, { replies: null }), null), T.day(msgs.length + (msgs.length === 1 ? ' reply' : ' replies')));
        if (!all.length && !(o.thread && o.root)) out.push(T.empty(t.unavailable ? 'No channel for this' : joined() || !room ? 'All quiet' : 'Not joined', t.unavailable ? '' : joined() || !room ? 'No transmissions on this channel.' : ''));
        let prev = null, day = '';
        for (let i = 0; i < all.length; i++) {
          const m = all[i], d = dayOf(m.ts);
          if (d !== day && !o.thread) { out.push(T.day(T.cased(d, true), earlier)); earlier = null; day = d; prev = null; }
          if (newAt && m.event_id === newAt) { out.push(T.fresh(all.slice(i).filter(x => !x.self && !x.local).length)); prev = null; }
          const run = test => { let j = i + 1; while (j < all.length && test(all[j]) && all[j].event_id !== newAt) j++; const r = all.slice(i, j); i = j - 1; return r; };
          if (quietLine(m) && !(removed(m) && !quietLine(all[i + 1]))) { const r = run(quietLine); out.push(...quietRun(r)); if (dayOf(r[r.length - 1].ts) !== d) day = dayOf(r[r.length - 1].ts); prev = null; }
          else if (machine(m)) { const r = run(x => machine(x) && dayOf(x.ts) === d); out.push(...(r.length > 1 ? proofRun(r) : [one(m, prev)])); prev = null; }
          else { out.push(one(m, prev)); prev = m; }
        }
        if (earlier) out.push(put(el('div', 'tel-day'), put(el('span'), earlier)));
        const last = msgs.filter(m => m.self && !m.local).pop();
        if (room && room.section === 'direct' && seen && last && seen.event_id === last.event_id && seen.names && seen.names.length) out.push(put(el('div', 'tel-seen'), meta('Seen')));
      }
      fill(list, ...out);
      if (state === 'ok') primed = true;
      paintTyping(); paintJump();
      if (landing && placeNew()) { /* held on the new line */ }
      else if (stick) toFoot();
      else if (anchor) {
        const back = anchor.id ? list.querySelector('[data-event="' + attr(anchor.id) + '"]') : null;
        if (back) list.scrollTop += back.getBoundingClientRect().top - list.getBoundingClientRect().top - anchor.dy; else list.scrollTop = Math.max(0, list.scrollHeight - (anchor.foot || list.clientHeight));
      }
      watchRows();
    }
    /* Reading above the newest line: how many came in, and the way down. */
    let below = 0;
    function paintJump() {
      if (pinned || atFoot()) below = 0;
      fill(jump, below ? put(el('div', 'tel-jump'), el('span', 'what', below + (below === 1 ? ' new transmission below' : ' new transmissions below')), verb('JUMP', () => { pinned = true; below = 0; toFoot(); paintJump(); })) : null);
    }
    function paintTyping() {
      const who = (room && hub.typing[room.room_id]) || [], text = who.length ? who.slice(0, 2).map(n => T.cased(nameOf(n))).join(' and ') + (who.length > 2 ? ' and ' + (who.length - 2) + ' more' : '') + (who.length > 1 ? ' are transmitting\u2026' : ' is transmitting\u2026') : '';
      if (typing.textContent !== text) typing.textContent = text;
    }

    /* ── Telling the room what you did ────────────────────────────────────────
       After a game act, the line it would post waits above the message box. Nothing posts unless TELL is pressed. */
    function offer(x) {
      if (!x || !x.text || o.thread || !joined()) return;
      tellOffer = x; paintTell();
      if (window.TelWindow && window.TelWindow.acted) window.TelWindow.acted();
    }
    function strip(k, line, tell, let0) {
      const status = el('span'), go = verb('TELL ' + roomName(room), () => { T.off(go); Promise.resolve().then(tell).then(() => { tellSlot.replaceChildren(); delete tellSlot.dataset.key; paintTell(); }, e => { T.off(go, false); fill(status, meta(say(e), 'trouble')); }); }, { act: 'tell' });
      const said0 = line.querySelector('.said'), art = line.querySelector('.ico');
      tellSlot.dataset.key = k;
      return put(el('div', 'tel-tell'), art, put(el('span', 'what'), said0, status), go, menuMark('Let it go', () => { let0(); tellSlot.replaceChildren(); delete tellSlot.dataset.key; paintTell(); }, 'close'));
    }
    let ask = 0;
    const shareHere = r => !!room && (room.section === 'local' || (room.section === 'direct' && [r.attacker, r.defender].includes(room.player_id)));
    function paintTell() {
      const n = ++ask;
      if (o.thread || !joined()) return void fill(tellSlot);
      if (tellOffer) { const x = tellOffer, k = 'tell:' + (x.key || x.text); if (tellSlot.dataset.key !== k) fill(tellSlot, strip(k, T.play(x.kind, x.parts), () => { tellOffer = null; return submit(x.text, 'emote'); }, () => { tellOffer = null; })); return; }
      if (window.TelWindow && window.TelWindow.raidOnYou && window.TelWindow.raidOnYou()) { delete tellSlot.dataset.key; return void fill(tellSlot); }
      Promise.resolve().then(() => cards.report()).then(r => {
        if (!alive() || n !== ask) return;
        if (!r || shared.has(r.key) || !shareHere(r)) { delete tellSlot.dataset.key; return void fill(tellSlot); }
        if (tellSlot.dataset.key === r.key && tellSlot.firstChild) return;
        fill(tellSlot, strip(r.key, T.play('raid', cards.resultParts(r)), () => S.postObjectMessage({ network: net, room, current: alive, ping: r.frame }).then(p => { shared.add(r.key); cards.dismiss(r); if (alive()) echoPost(p, r.frame); }), () => cards.dismiss(r)));
      }).catch(() => {});
    }
    /* A result posted from here lands at once; the room's own copy replaces it by its event id. */
    function echoPost(r, frame) {
      if (!r || !r.event_id || msgs.some(m => m.event_id === r.event_id)) return;
      msgs.push({ event_id: r.event_id, ping: r.ping || Object.assign({ v: 1 }, frame), body: r.body || '', kind: 'text', self: true, sender: actor, sender_name: me(), player_id: speaker().id || undefined, ts: Date.now() });
      pinned = true; landing = null; draw(); toFoot();
    }

    /* ── Reading ──────────────────────────────────────────────────────────── */
    async function loadTimeline() {
      state = 'reading'; failure = ''; draw();
      try {
        if (o.thread) { const p = await S.commsThread(guild, room.room_id, o.thread, null, actor); msgs = (p.messages || []).filter(m => !(o.root && m.event_id === o.thread)); }
        else if (at) { const c = await S.commsContext(guild, room.room_id, at, actor); msgs = c.messages || []; }
        else if (joined()) {
          const r = await S.commsTimeline(guild, room.room_id);
          msgs = (r && r.messages) || []; seen = (r && r.seen) || null; hasOlder = true; cursor = null;
          const main = msgs.filter(m => !m.thread_root), n = Number(room.unread) || 0;
          newAt = n > 0 && n < main.length ? main[main.length - n].event_id : null;
        } else msgs = [];
        if (!alive()) return;
        learnAll(msgs);
        const mine = msgs.find(m => m.self); if (mine) hub.selfName = mine.sender_name || hub.selfName;
        pinned = true; landing = newAt && !at && !o.thread ? 'new' : null;
        state = 'ok'; draw(); if (!landing || !placeNew()) toFoot();
        if (o.onRoom && room && !o.thread) o.onRoom(room, 'lines');
        markRead(); unfurl(); paintTell();
        if (at) goEvent(at);
      } catch (e) { if (!alive()) return; state = 'failed'; failure = say(e); draw(); }
    }
    async function older() {
      const first = msgs.find(m => String(m.event_id).startsWith('$'));
      if (!first || olderBusy) return;
      olderBusy = true; draw();
      try {
        const p = await S.commsHistory(guild, room.room_id, actor, cursor ? null : first.event_id, cursor);
        if (!alive()) return;
        const have = new Set(msgs.map(m => m.event_id));
        learnAll(p.messages);
        msgs = (p.messages || []).filter(m => !have.has(m.event_id)).concat(msgs);
        cursor = p.next || null; hasOlder = !!p.more && !!cursor;
        unfurl();
      } catch (e) { if (!alive()) return; note(say(e)); }
      olderBusy = false; draw();
    }
    async function unfurl() {
      const ids = [...new Set(msgs.flatMap(m => idsIn(m.body).slice(0, 3).concat(m.ping ? [m.ping.subject && m.ping.subject.id, m.ping.raid && m.ping.raid.planet, ...(m.ping.refs || []).map(r => r.id)] : [])).concat([ownObject()]).filter(Boolean))];
      if (await refsFor(ids) && alive()) { subject(); if (state === 'ok') draw(); if (o.onRoom) o.onRoom(room, 'refs'); }
    }
    function markRead() {
      if (at || o.thread || !joined()) return;
      const last = msgs.filter(m => !m.local && String(m.event_id).startsWith('$')).pop();
      if (!last || marked === last.event_id || (last.self && !(Number(room.unread) > 0))) return;
      marked = last.event_id;
      S.commsMarkRead({ network: net, roomId: room.room_id, eventId: last.event_id }).then(() => {
        const live = hub.rooms.find(r => r.room_id === room.room_id);
        if (live) { live.unread = 0; live.mention = false; }
        room.unread = 0; countSoon();
        for (const h of [...hub.handlers]) h('hub::read', { room_id: room.room_id });
      }).catch(() => { marked = ''; });
    }

    /* ── Sending: it shows at once; a refusal stays, with RETRY ─────────────── */
    async function deliver(echo) {
      echo.state = 'sending'; echo.error = ''; draw();
      try {
        if (!joined()) { room = await t.ensure(); hub.viewing.set(node, room.room_id); if (o.onRoom) o.onRoom(room, 'joined'); }
        const plan = { guildId: guild, roomId: room.room_id, userId: actor, body: echo.body, kind: echo.kind === 'emote' ? 'emote' : 'text' };
        if (o.thread) { plan.threadRoot = o.thread; const lastIn = msgs.filter(m => !m.local).pop() || o.root; plan.reply = echo.reply || (lastIn && { event_id: lastIn.event_id, sender: lastIn.sender, body: lastIn.body }) || null; }
        else if (echo.reply) plan.reply = echo.reply;
        const r = await S.commsSend(plan);
        if (!alive()) return;
        if (msgs.some(m => m.event_id === r.event_id)) msgs = msgs.filter(m => m !== echo);
        else { drew.add(r.event_id); Object.assign(echo, { event_id: r.event_id, local: false, state: 'sent', sender: actor, thread_root: o.thread || undefined }); }
      } catch (e) { if (!alive()) return; echo.state = 'failed'; echo.error = say(e); }
      pinned = true; landing = null; draw(); toFoot();
    }
    function submit(text, kind) {
      if (!kind) { hub.sent.push(text); if (hub.sent.length > 50) hub.sent.shift(); }
      /* (While a message is being changed, whatever is on the line is its words.) */
      if (text[0] === '/' && commands && !kind && !editing) return void commands.run(text);
      if (editing) {
        const m = editing; stopEdit();
        return void S.commsModerate({ action: 'edit', guildId: guild, roomId: room.room_id, userId: actor, eventId: m.event_id, sender: m.sender, kind: m.kind, body: text, current: alive })
          .then(() => { const n = msgs.find(x => x.event_id === m.event_id) || m; n.body = text; n.edited = true; n.refusal = ''; }, e => { (msgs.find(x => x.event_id === m.event_id) || m).refusal = say(e); if (alive() && !editing) startEdit(m, text); }).then(() => alive() && draw());
      }
      const echo = { local: 'echo', event_id: '~' + (++lseq), body: text, ts: Date.now(), self: true, sender: actor, sender_name: me(), player_id: speaker().id || undefined, kind: kind === 'emote' ? 'emote' : 'text', state: 'sending', reply: reply ? { event_id: reply.event_id, sender: reply.sender, body: reply.body } : null };
      if (reply) { echo.reply_to = reply.event_id; echo.reply_sender = reply.sender_name; echo.reply_excerpt = clean(reply.body).slice(0, 300); }
      reply = null; comp.setChip(); newAt = null; pinned = true; landing = null;
      msgs.push(echo);
      deliver(echo);
    }

    const stop = watch((name, p) => {
      if (name === 'matrix::rooms') { const live = room && hub.rooms.find(r => r.room_id === room.room_id); if (live) { room = live; if (o.onRoom) o.onRoom(room, 'rooms'); } return; }
      if (name === 'hub::density') { density(); hold(); return; }
      if (name === 'hub::hide' || name === 'hub::rivals') return void (state === 'ok' && draw());
      if (!room || p.room_id !== room.room_id || (p.guild_id && p.guild_id !== guild)) return;
      const hit = () => msgs.find(x => x.event_id === p.event_id);
      if (name === 'matrix::timeline' && !at && state === 'ok') {
        let come = 0;
        for (const m of p.messages || []) {
          if (o.thread && m.thread_root !== o.thread) continue;
          const i = msgs.findIndex(x => x.event_id === m.event_id);
          if (i >= 0) msgs[i] = Object.assign(m, { reactions: m.reactions || msgs[i].reactions });
          else { msgs.push(m); if (!m.self) come++; }
        }
        msgs.sort((a, b) => a.ts - b.ts);
        if (come && !pinned && !atFoot()) below += come;
        draw(); unfurl(); paintTell(); if (come && !o.thread) markRead();
      } else if (name === 'matrix::edited') { const m = hit(); if (m) { m.body = p.body; m.edited = true; draw(); } }
      else if (name === 'matrix::redacted') { const m = hit(); if (m) { m.gone = true; m.body = 'message removed'; m.kind = 'notice'; draw(); } }
      else if (name === 'matrix::reactions') { const m = hit(); if (m) { m.reactions = p.reactions || []; draw(); } }
      else if (name === 'matrix::typing') paintTyping();
      else if (name === 'matrix::seen') { seen = p.seen || null; draw(); }
    }, alive);
    /* Escape with nothing open to close marks the room read. */
    node.addEventListener('keydown', e => {
      if (e.key !== 'Escape' || e.defaultPrevented || o.thread || at || !joined() || ping.isOpen() || state !== 'ok') return;
      e.preventDefault(); newAt = null; landing = null; pinned = true; marked = ''; markRead(); draw(); toFoot();
    });
    subject();
    if (room && (joined() || at || o.thread)) loadTimeline(); else { state = 'ok'; draw(); unfurl(); }

    /* What was half written here is still here when you come back to it (this window only; nothing is stored). */
    const draftKey = [guild, actor, o.thread || (room && room.room_id) || t.playerId || t.objectId || ''].join('|');
    /* (With what it was for: the message it answers, or the one being changed.) */
    { const d = hub.drafts.get(draftKey); hub.drafts.delete(draftKey);
      if (d) { comp.field.value = d.text; if (d.reply) startReply(d.reply); if (d.edit) startEdit(d.edit.m, d.edit.text); } }
    const keepDraft = () => {
      const text = editing ? held : comp.field.value, d = { text: text.trim() && text[0] !== '/' ? text : '', reply, edit: editing ? { m: editing, text: comp.field.value } : null };
      if (d.text || d.edit || (d.reply && text.trim())) hub.drafts.set(draftKey, d);
    };

    /* Saying you are writing: refreshed while you type, stopped when the field goes quiet or empties. */
    let typingAt = 0, typingQuiet = 0, typingTo = null;
    const typingSay = on => { const core = window.__TAURI__ && window.__TAURI__.core; if (core && core.invoke && typingTo) core.invoke('matrix_typing', { guildId: typingTo.guild, roomId: typingTo.room, typing: on, expectedActor: typingTo.actor }).catch(() => {}); };
    const typingStop = () => { clearTimeout(typingQuiet); if (!typingTo) return; typingSay(false); typingTo = null; typingAt = 0; };
    if (!o.thread) comp.field.addEventListener('input', () => {
      const v = comp.field.value; clearTimeout(typingQuiet);
      if (!v.trim() || v[0] === '/' || !joined() || !actor) return typingStop();
      if (Date.now() - typingAt > 8000) { typingTo = { guild, room: room.room_id, actor }; typingAt = Date.now(); typingSay(true); }
      typingQuiet = setTimeout(typingStop, 5000);
    });

    function goEvent(id) {
      const n = list.querySelector('[data-event="' + attr(id) + '"]');
      if (!n) return false;
      pinned = false; landing = null;
      try { n.scrollIntoView({ block: 'center' }); } catch (e) { /* no scrolling here */ }
      n.classList.remove('tel-blink'); void n.offsetWidth; n.classList.add('tel-blink');
      return true;
    }
    return { node, focus: () => comp.field.focus(), cards: () => cards, msgs: () => msgs, room: () => room, comp, ping: () => ping.toggle(),
      /* A draft handed over from elsewhere: it lands after what is already written, and is never sent. */
      draft: text => { const v = comp.field.value; comp.field.value = (v ? v.replace(/\s*$/, '') + ' ' : '') + String(text || '') + ' '; comp.field.focus(); },
      attach: id => comp.attach(id), offer, share: paintTell, goEvent,
      plays: l => { plays = Array.isArray(l) ? l : []; if (Date.now() - openedAt < 4000) for (const p of plays) drew.add(p.event_id); if (state !== 'reading') draw(); },
      destroy() { keepDraft(); typingStop(); dead = true; stop(); hub.viewing.delete(node); if (grow) grow.disconnect(); for (const h of timers) clearTimeout(h); } };
  };
})();
