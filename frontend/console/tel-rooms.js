/* Structs.Tel — the channels: the rail of keys, the list of rooms and people, and "Tune to…" (⌘K). The order never moves
 * under the cursor: rooms and objects by name, people by who spoke last. A long name is cut in the list and whole on
 * hover. → Tel.rooms(win) = { rail(host), list(host), switcher(), step(dir, unread) } */
(function () {
  'use strict';
  const K = window.Kit, S = window.ConsoleServices, C = window.Comms, T = window.Tel;
  const { PLAYER_ID, QUIET_KEY, aboutOf, hub, identities, learnAll, listed, liveOf, mineId, nameOf, nameRooms, quietOf, roomHash, roomName, sideOf, speaker, talkAt, twins } = window.Comms;
  const { el, put, fill, verb, icon, face, planet, meta, badge } = T;
  const FOLD_KEY = 'structs.console.mw-fold', enc = encodeURIComponent, card = id => (hub.refs.get(id) || {}).card || null;
  const read = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } }, keep = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } };
  let folds = new Set(); try { const v = JSON.parse(read(FOLD_KEY, '[]')); if (Array.isArray(v)) folds = new Set(v.filter(q => typeof q === 'string')); } catch (e) { /* none kept */ }
  let quietOpen = read(QUIET_KEY, '') === '1';

  const scopeOf = room => (!room ? null : room.section === 'direct' ? 'dm' : room.section === 'local' ? 'guild' : 'galaxy');
  const plain = room => { const n = roomName(room).replace(/^#\s*/, ''), id = aboutOf(room); if (!id || C.hidden()) return n; const bare = n.replace(new RegExp('\\s+' + id + '$'), ''); /* (Whose it is not being known, its id is all that tells it apart.) */ return !bare || /^(planet|fleet)$/i.test(bare) ? n : bare; }, joined = () => hub.rooms.filter(r => listed(r) && r.joined);
  const loud = r => !!r && r.joined && !r.muted && (Number(r.unread) > 0 || !!r.mention);
  const countOf = r => (r.mention ? '@' + (Number(r.unread) > 1 ? r.unread : '') : r.unread > 99 ? '99+' : String(r.unread));
  const rank = r => (r.home_rank == null ? 99 : r.home_rank), byName = (a, b) => plain(a).localeCompare(plain(b));
  /* Whether a list holds a channel: your guild's has its own, the people, and the galaxy's you keep at the top. */
  const holds = (scope, r) => (scope === 'dm' ? r.section === 'direct' : scope === 'guild' ? r.section === 'local' || r.section === 'direct' || r.home_rank != null : r.section !== 'local');
  /* The room to open of several: one that named you, then unread, then where a person last spoke. */
  const best = list => list.slice().sort((a, b) => (!!b.mention - !!a.mention) || ((b.unread > 0) - (a.unread > 0)) || (talkAt(b) - talkAt(a)) || (rank(a) - rank(b)))[0] || null;
  const lead = r => (r.section === 'direct' ? face(r.player_id, r.pfp_attrs, 24) : aboutOf(r) ? (aboutOf(r)[0] === '2' ? planet(aboutOf(r), 24) : icon('fleet-tile', 'tel-art')) : T.mark());
  /* (The count is drawn with its own colour: teal when you were named.) */
  const unread = r => { const b = badge(countOf(r)); if (r.mention) b.classList.add('at'); return b; };

  T.rooms = function (win) {
    const st = { scope: null };
    const open = r => win.go(roomHash(r));

    /* ── The rail ─────────────────────────────────────────────────────────── */
    function rail(host) {
      const on = win.room() ? (st.scope || scopeOf(win.room())) : win.page() ? '' : st.scope || 'guild', all = joined();
      const cap = (k, art, label, act) => {
        const list = all.filter(r => scopeOf(r) === k && loud(r)), n = list.reduce((t, r) => t + (Number(r.unread) || 0), 0), raid = k === 'guild' && win.live.raidOnYou();
        const c = T.cap(art, label, act, on === k, raid ? '!' : list.some(r => r.mention) ? '@' : n ? (n > 99 ? '99+' : String(n)) : '', raid ? 'a raid on you' : list.some(r => r.mention) ? 'named you' : n ? n + ' unread' : ''); c.dataset.scope = k; return c;
      };
      const to = k => () => { st.scope = k; const b = k === 'guild' ? joined().find(r => r.room_id === hub.rally) || best(joined().filter(r => scopeOf(r) === k)) : best(joined().filter(r => scopeOf(r) === k)); if (b) open(b); else { win.changed(); if (k === 'dm') win.go('#comms/inbox/new'); else win.go('#comms/inbox/rooms'); } };
      const net = hub.net || {}, gname = C.hidden() ? 'Your guild' : net.guild_name || net.tag || 'Your guild';
      const plus = T.cap(icon('add', '', 'md'), 'Find a channel', () => win.go('#comms/inbox/rooms'), win.page() === 'rooms'); plus.dataset.scope = 'add';
      const guildArt = icon('guild', '', 'md');
      fill(host, ...(net.logged_in ? [cap('guild', guildArt, gname, to('guild')), cap('dm', icon('member', '', 'md'), 'Direct', to('dm')), cap('galaxy', icon('planet', '', 'md'), 'Galaxy', to('galaxy')), plus] : []), el('div', 'grill'));
    }

    /* Two rows that read alike, told apart at the row's end where there is room for it: a player's guild or id, and the
       planet its owner has moved on from. Never at the cost of the name (.apart gives way first). */
    function apart(r, note) {
      if (!note || C.hidden()) return null;
      const about = aboutOf(r), own = about && about[0] === '2' ? ((card(about) || {}).owner || {}).id : '', now = own ? (card(own) || {}).planet_id : '';
      const said = r.section === 'direct' ? (note === r.player_id ? note : hub.rooms.some(q => q !== r && q.section === 'direct' && q.player_id !== r.player_id && roomName(q) === roomName(r)) ? T.cased(note) : '') : own && now && now !== about ? 'old' : '';
      if (!said) return null;
      const n = meta(said); n.classList.add('apart'); return n;
    }

    /* ── The list ─────────────────────────────────────────────────────────── */
    function row(r, note) {
      const cur = win.room() && win.room().room_id === r.room_id, inv = r.invited && !r.joined, about = aboutOf(r), full = plain(r), tone = r.section === 'direct' ? T.personTone(r.player_id) : '';
      const pc = about && about[0] === '2' ? card(about) : null, raid = !!pc && !!pc.raided && !!pc.owner && ['you', 'mate'].includes(sideOf(pc.owner.id));
      const here = r.section === 'direct' && !!r.player_id && C.presenceOf(r.player_id) === 'here';
      const hint = [full, about && !C.hidden() && !full.includes(about) ? about : '', inv && r.invited_by ? 'invited by ' + nameOf(r.invited_by) : '', r.muted ? 'muted' : '', here ? 'on the line' : '', (liveOf(r) || {}).stale ? 'stale' : '', note || ''].filter(Boolean).join(' \u00b7 ');
      const n = T.press(put(el('div', 'tel-row' + (cur ? ' on' : '') + (loud(r) || inv ? ' unread' : '') + (r.muted ? ' muted' : '') + (here ? ' here' : '')), lead(r), T.cutName(full, tone), !loud(r) && !inv ? apart(r, note) : null, raid ? badge('!') : loud(r) ? unread(r) : inv ? meta('invited') : null),
        full + (raid ? ', under raid' : '') + (inv ? ', invited' : r.mention ? ', named you' : loud(r) ? ', ' + r.unread + ' unread' : '') + (r.muted ? ', muted' : '') + (here ? ', on the line' : ''), () => open(r));
      n.title = n.querySelector('.tel-name').title = hint; n.dataset.room = r.room_id; if (cur) n.setAttribute('aria-current', 'true');
      return n;
    }
    /* Your own planet's channel, before you have joined it. */
    function homeRow() {
      const id = (hub.me && hub.me.planet_id) || (card(mineId()) || {}).planet_id || '', r = id && hub.homeRoom && hub.homeRoom.key === hub.key + ' ' + id ? hub.homeRoom.room : null;
      if (!r || hub.rooms.some(q => q.room_id === r.room_id && (q.joined || q.invited))) return null;
      const full = win.live.placeUp(id), n = T.press(put(el('div', 'tel-row muted'), planet(id, 24), T.cutName(full)), full + ', your planet, not joined', () => win.go('#comms/object/' + enc(id)));
      n.dataset.home = id; n.title = full + ' \u00b7 not joined'; return n;
    }
    function group(host, key, label, rows, shut, toggle) {
      if (!rows.length) return;
      const g = T.press(T.sec(label, rows.length, shut ? icon('caret-right', '') : null), label + ', ' + rows.length + ', ' + (shut ? 'show' : 'hide'), () => { toggle(); win.changed(); const again = document.querySelector('#tel [data-group="' + key + '"]'); if (again) again.focus({ preventScroll: true }); });
      g.classList.add('fold'); g.dataset.group = key; g.setAttribute('aria-expanded', String(!shut)); put(host, g, shut ? null : rows.map(q => q()));
    }
    function list(host) {
      const net = hub.net || {}, had = host.querySelector('.tel-list'), top = had ? had.scrollTop : 0, held = host.contains(document.activeElement) ? document.activeElement.dataset.room : '';
      const out = el('div', 'tel-list'); out.setAttribute('role', 'navigation'); out.setAttribute('aria-label', 'Channels');
      if (net.logged_in) {
        nameRooms();
        const scope = st.scope || 'guild', all = hub.rooms.filter(r => listed(r) && (r.joined || r.invited)), twin = twins(all), live = all.filter(r => r.joined && !quietOf(r));
        const inside = live.filter(r => holds(scope, r));
        const chan = inside.filter(r => r.section !== 'direct'), make = l => l.map(r => () => row(r, twin.get(r.room_id))), home = scope === 'guild' ? homeRow() : null;
        const part = (key, label, rows) => { const k = scope + ':' + key; group(out, k, label, rows, folds.has(k), () => { if (folds.has(k)) folds.delete(k); else folds.add(k); keep(FOLD_KEY, JSON.stringify([...folds])); }); };
        part('invited', 'Invited', make(all.filter(r => r.invited && !r.joined)));
        if (scope !== 'dm') { const talk = chan.filter(r => !aboutOf(r)).sort((a, b) => rank(a) - rank(b) || byName(a, b)), ours = r => r.section === 'local';
          /* (Your guild's own channels first; the galaxy's you keep at the top have a part of their own.) */
          if (scope === 'guild') { part('rooms', 'Channels', make(talk.filter(ours))); part('kept', 'Galaxy', make(talk.filter(r => !ours(r)))); } else part('rooms', 'Galaxy', make(talk));
          part('objects', 'Places', (home ? [() => home] : []).concat(make(chan.filter(r => aboutOf(r)).sort(byName)))); }
        part('direct', 'Direct', make(inside.filter(r => r.section === 'direct').sort((a, b) => talkAt(b) - talkAt(a) || byName(a, b))));
        const quiet = all.filter(r => r.joined && quietOf(r)).sort((a, b) => (Number(b.created_ts) || 0) - (Number(a.created_ts) || 0)), here = win.room() && quiet.some(r => r.room_id === win.room().room_id);
        group(out, 'quiet', 'Quiet', make(quiet), !quietOpen && !here, () => { quietOpen = !quietOpen; keep(QUIET_KEY, quietOpen ? '1' : '0'); });
        if (!out.childNodes.length) put(out, hub.loaded ? T.empty('', scope === 'dm' ? 'Nobody on this line yet.' : 'No channels yet.', verb('FIND ONE', () => win.go(scope === 'dm' ? '#comms/inbox/new' : '#comms/inbox/rooms'))) : T.loading('Finding channels'));
      } else if (!hub.loaded) put(out, T.loading());
      const home = hub.rooms.find(r => r.room_id === hub.rally && r.joined), on = home && hub.known ? win.hereIn(home) : null, mem = home && Number(home.members) > 0 ? K.num(home.members) + ' in chat' : '';
      const gname = C.hidden() ? 'YOUR GUILD' : K.up(net.guild_name || net.tag || 'MESSAGES'), find = T.press(put(el('div', 'tel-find'), el('span', '', 'Tune to\u2026'), el('span', 'tel-kbd', '\u2318K')), 'Find a channel or a person', switcher); find.dataset.find = '1';
      const me = speaker(), mine = mineId(), pc = card(mine), mineAt = (hub.me && hub.me.planet_id) || (pc && pc.planet_id) || '', myName = K.up(me.name || me.id || 'YOU'), foot = el('div', 'tel-me');
      T.press(put(foot, face(me.id || mine, null, 32), put(el('div'), T.cutName(myName, 'you'), meta(!net.logged_in ? 'Off the line' : net.as_player ? 'Replicant' : mineAt ? T.cased(win.live.placeUp(mineAt), true) : 'On the line')), put(el('span', 'tel-menu'), icon('menu', ''))), myName + ', your options', () => mineMenu(foot));
      foot.dataset.speaker = me.id || ''; foot.setAttribute('aria-haspopup', 'menu');
      const gn = T.cutName(gname), headline = [on != null ? K.num(on) + ' on the line' : '', mem].filter(Boolean).join(' \u00b7 ');
      fill(host, put(el('div', 'tel-side-head'), put(el('div', 'tel-guild'), icon('guild', '', 'md'), put(el('div'), gn, headline ? Object.assign(meta(headline), { title: headline }) : null)), net.logged_in ? find : null), out, foot);
      out.scrollTop = top;
      if (held) { const b = out.querySelector('[data-room="' + CSS.escape(held) + '"]'); if (b) b.focus({ preventScroll: true }); }
      if (!had) { const c = out.querySelector('[aria-current]'); if (c && c.scrollIntoView) c.scrollIntoView({ block: 'nearest' }); }
    }
    /* You: who you speak as, and the window's own pages. */
    function mineMenu(anchor) {
      const compact = C.density() === 'compact';
      const pages = [['guild-directory', 'DIRECTORY', () => win.go('#comms/people')], ['detected', 'SEARCH MESSAGES', () => win.go('#comms/search')], ['reply', 'NEW MESSAGE', () => win.go('#comms/inbox/new')]], sets = [['menu', compact ? 'COZY LINES' : 'COMPACT LINES', () => C.setDensity(compact ? 'cozy' : 'compact')], ['member', 'IDENTITY', () => win.go('#comms/identity')]];
      const m = T.menu(anchor, [pages, sets], { label: 'Your options' }); if (!m) return;
      identities().then(d => {
        const can = d.rows.filter(r => r.send || r.key === hub.key); if (can.length < 2 || !T.menuOpen()) return;
        m.draw([can.map(r => [face(r.pid || (hub.me && hub.me.player_id), null, 24), r.pid ? K.up(r.name) : K.up((hub.me && hub.me.name) || 'YOU'), () => { if (r.key !== hub.key) win.speakAs(r.key); }, r.key === hub.key ? 'you' : '', r.key === hub.key ? 'speaking' : '', 'Speak as ' + (r.pid ? r.name : 'yourself')]), pages, sets]);
      }).catch(() => {});
    }

    /* ── Tune to… ─────────────────────────────────────────────────────────── */
    let shut = null;
    function rowsFor(q) {
      const low = q.trim().toLowerCase(), out = [], had = new Set(), cur = win.room();
      const score = r => (r.mention ? 2 : 0) + (loud(r) ? 1 : 0);
      for (const r of hub.rooms.filter(z => listed(z) && (z.joined || z.invited)).sort((a, b) => score(b) - score(a) || talkAt(b) - talkAt(a))) {
        if (r.section === 'direct' && r.player_id) had.add(r.player_id);
        if ((cur && cur.room_id === r.room_id) || (low && !(plain(r) + ' ' + (r.player_id || '') + ' ' + (r.canonical_alias || '')).toLowerCase().includes(low))) continue;
        out.push({ id: r.room_id, art: lead(r), name: plain(r), tone: r.section === 'direct' ? T.personTone(r.player_id) : '', note: r.invited && !r.joined ? 'invited' : (r.section === 'direct' ? 'direct' : aboutOf(r) ? (aboutOf(r)[0] === '2' ? 'planet' : 'fleet') : scopeOf(r) === 'guild' ? 'guild channel' : 'galaxy'), count: loud(r) ? unread(r) : null, go: () => open(r) });
      }
      for (const m of win.live.known()) { const p = m.player_id; if (!PLAYER_ID.test(p || '') || m.is_self || had.has(p)) continue; const n = K.up(nameOf(m.name || p, p)); if (low && !n.toLowerCase().includes(low) && !p.includes(low)) continue; had.add(p); out.push(personRow(p, n, m.pfp_attrs)); }
      return out.slice(0, 40);
    }
    const personRow = (p, n, attrs) => ({ id: p, pid: p, art: face(p, attrs, 24), name: n, tone: T.personTone(p), note: 'new line', go: () => win.go('#comms/dm/' + enc(p)) });
    function switcher() {
      if (shut || !hub.net || !hub.net.logged_in) return;
      T.closeMenu();
      const back = document.activeElement, out = el('div', 'tel-list'), veil = el('div', 'tel-veil'); let rows = [], at = 0, extra = [], timer = 0, asked = '', looked = '';
      const f = T.field('Find a channel or a person', '', v => { at = 0; extra = []; paint(); clearTimeout(timer); timer = setTimeout(() => look(v.trim()), 250); }, 'Channel, player or any id');
      shut = take => { shut = null; clearTimeout(timer); veil.remove(); if (take) return take(); if (back && back.isConnected && back.focus) back.focus(); };
      const pick = r => shut(r.go);
      const mark = () => { [...out.children].forEach((n, i) => { const on = i === at; n.classList.toggle('on', on); n.setAttribute('aria-selected', String(on)); if (on) { f.field.setAttribute('aria-activedescendant', n.id); if (n.scrollIntoView) n.scrollIntoView({ block: 'nearest' }); } }); };
      function paint() {
        rows = rowsFor(f.field.value); rows = rows.concat(extra.filter(e => !rows.some(r => r.id === e.id))); at = Math.min(at, Math.max(0, rows.length - 1));
        fill(out, ...rows.map((r, i) => { const n = T.press(put(el('a', 'item'), put(el('span', 'art'), r.art), T.cutName(r.name, r.tone), r.count, meta(r.note)), r.name + ', ' + r.note, () => pick(r)); n.id = 'tel-tune-' + i; n.tabIndex = -1; n.setAttribute('role', 'option'); n.dataset.tune = r.id; n.addEventListener('mousemove', () => { if (at !== i) { at = i; mark(); } }); return n; }));
        if (!rows.length) put(out, T.empty('', C.ANY_ID.test(f.field.value.trim()) && !PLAYER_ID.test(f.field.value.trim()) ? (looked === f.field.value.trim() ? 'Nothing by that id.' : looked === '!' + f.field.value.trim() ? 'Not read. Type it again.' : 'Looking') : 'No channel or person by that name.'));
        mark();
      }
      function look(q) {
        if (q.length < 2 || q === asked) return; asked = q;
        /* A thing by its id: a place opens its channel, anything else (an offer, a station, a guild) its page. */
        if (C.ANY_ID.test(q) && !PLAYER_ID.test(q)) {
          C.refsFor([q]).then(() => { const c = card(q); if (!shut || f.field.value.trim() !== q) return; looked = q; if (!c) return paint(); const spot = /^[29]-/.test(q), kind = { substation: 'station', provider: 'offer', agreement: 'rental' }[C.KIND_OF[q.split('-')[0]]] || C.KIND_OF[q.split('-')[0]], t = spot && q[0] === '2' ? win.live.placeUp(q) : K.up(C.refTitle(c, q));
            extra = [{ id: q, art: q[0] === '2' ? planet(q, 24) : icon(spot ? 'fleet-tile' : /^(3|4|6|10|11)-/.test(q) ? 'energy' : q[0] === '0' ? 'guild' : 'info', 'tel-art'), name: !t || t === q ? K.up(kind) + ' ' + q : t, tone: '', note: t.includes(q) ? kind : kind + ' ' + q, go: () => (spot ? win.go('#comms/object/' + enc(q)) : window.Shell.open(q)) }]; paint(); }).catch(() => { if (!shut || f.field.value.trim() !== q) return; looked = '!' + q; asked = ''; paint(); });
          return;
        }
        S.people(hub.key, q).then(r => { if (!shut || f.field.value.trim() !== q) return; const l = ((r && r.people) || []).filter(p => PLAYER_ID.test(p.player_id || '') && p.player_id !== mineId()).slice(0, 8); learnAll(l); const had = new Set(hub.rooms.filter(z => z.section === 'direct').map(z => z.player_id)); extra = l.filter(p => !had.has(p.player_id)).map(p => personRow(p.player_id, K.up(nameOf(p.username || p.name || p.player_id, p.player_id)), p.pfp_attrs)); paint(); }).catch(() => {});
      }
      out.id = 'tel-tune'; out.setAttribute('role', 'listbox'); out.setAttribute('aria-label', 'Channels and people');
      f.field.setAttribute('role', 'combobox'); f.field.setAttribute('aria-expanded', 'true'); f.field.setAttribute('aria-controls', 'tel-tune');
      veil.addEventListener('keydown', e => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); return shut(); }
        if (e.key === 'Tab') return e.preventDefault();
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (rows.length) { at = (at + (e.key === 'ArrowDown' ? 1 : rows.length - 1)) % rows.length; mark(); } }
        else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); if (rows[at]) pick(rows[at]); }
      }, true);
      veil.addEventListener('pointerdown', e => { if (e.target === veil) shut(); });
      const box = T.float('tel-tune', 'TUNE TO', () => shut(), f, out); box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', 'Tune to'); box.dataset.switcher = '1';
      document.getElementById('tel').append(put(veil, box)); paint(); f.field.focus();
    }
    /* Alt+↑/↓: the channel above or below; with Shift, the next one with unread, all round the window's channels. */
    function step(dir, onlyUnread) {
      const shown = [...document.querySelectorAll('#tel .tel-side [data-room]')].map(n => hub.rooms.find(r => r.room_id === n.dataset.room)).filter(Boolean), cur = win.room() ? win.room().room_id : '';
      if (!onlyUnread) { const r = shown[shown.findIndex(q => q.room_id === cur) + dir]; if (r) open(r); return; }
      const ring = shown.concat(joined().filter(r => !shown.includes(r))), at = Math.max(-1, ring.findIndex(r => r.room_id === cur));
      for (let k = 1; k <= ring.length; k++) { const r = ring[((at + dir * k) % ring.length + ring.length) % ring.length]; if (loud(r) && r.room_id !== cur) return void open(r); }
    }
    return { rail, list, switcher, step, best, scopeOf, holds, plain, joined, tuning: () => !!shut, close: () => { if (shut) shut(() => {}); }, get scope() { return st.scope; }, set scope(v) { st.scope = v; } };
  };
})();
