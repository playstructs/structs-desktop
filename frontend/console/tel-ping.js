/* Structs.Tel — Ping: one call-out about one thing. Five named keys, what it is about already filled in, the line that
 * will land shown as it will land, and one keycap that says the whole plan. A ping is a message: nothing is signed.
 * Arrows or 1–5 pick a call-out, Enter sends it, Escape closes the picker and then the panel. → Tel.ping(h) */
(function () {
  'use strict';
  const K = window.Kit, S = window.ConsoleServices, T = window.Tel;
  const { ANY_ID, KIND_OF, PINGS, PING_KINDS, PLAYER_ID, hub, mineId, objectSaid, readRivals, recent, refTitle, refsFor, rival, rivals, roomName, say, sideOf, speaker } = window.Comms;
  const { el, put, fill, box, verb, key, icon, meta, name, words } = T;

  const ART = { raid_warning: 'attention', need_power: 'energy-insufficient', cluster_call: 'computer', target: 'range', status: 'info' };
  const TONE = { raid_warning: 'trouble', need_power: 'trouble', cluster_call: 'you', target: 'rival', status: '' };
  /* The call-outs whose subject can be picked; the others have only the one the app knows. */
  const PICKS = ['raid_warning', 'target', 'status'];
  const PLANET = /^2-\d{1,9}$/, FLEET = /^9-\d{1,9}$/;
  const card = id => (hub.refs.get(id) || {}).card || null;
  /* (A planet the map's names have not reached yet has one on its card.) */
  const planetName = (id, c) => { const n = K.placeText(id), t = n === id && c ? String(refTitle(c, id) || '').replace(new RegExp('\\s*' + id + '$'), '').trim() : ''; return t && !/^planet$/i.test(t) ? t : n; };
  const said = id => { const c = card(id); return K.up(PLANET.test(id) ? planetName(id, c) : c ? refTitle(c, id) : objectSaid(id) || id); };

  T.ping = function (h) {
    const reads = {};
    let st = null;
    const me = () => mineId(), mine = () => card(me()) || {}, val = k => (reads[k] && reads[k].v) || null;

    function readFacts() {
      const want = (k, read) => {
        const e = reads[k];
        if (e && (e.busy || Date.now() - e.at < 20000)) return;
        const n = reads[k] = { at: 0, v: e ? e.v : null, busy: true };
        Promise.resolve().then(read).then(v => { n.v = v; }, () => {}).then(() => { n.at = Date.now(); n.busy = false; if (st && h.alive()) draw(); });
      };
      want('raids', () => S.raids().then(r => (r && Array.isArray(r.raids) ? r.raids : [])));
      if (S.hashEngine) want('proofs', () => S.hashEngine());
      readRivals();
      if (me() && !card(me())) refsFor([me()]).then(n => { if (n && st && h.alive()) draw(); });
    }
    /* Your planet under raid now: the raids the app knows of, else your planet's own card. */
    function ownRaid() {
      const r = (val('raids') || []).find(q => q && q.live && (q.our_side === 'defender' || (me() && q.defender === me())) && PLANET.test(q.planet_id || ''));
      if (r) return r.planet_id;
      const pid = mine().planet_id;
      return pid && (card(pid) || {}).raided ? pid : '';
    }
    /* The proofs this desktop is working on, raids first. */
    function openProofs() {
      const ts = ((val('proofs') || {}).tasks || []).filter(t => t && !t.result_exists && ['starting', 'running', 'waiting'].includes(String(t.status || '')) && ANY_ID.test(t.task_id || '')), raid = t => /raid/i.test(t.task_type || '');
      return ts.filter(raid).concat(ts.filter(t => !raid(t))).map(t => t.task_id);
    }
    /* Live raids that are ours to talk about: the planet we raid; the raider (their fleet and them), never a planet of
       ours; then the rivals. */
    function raidsAndRivals() {
      const out = [];
      for (const r of (val('raids') || []).filter(q => q && q.live)) {
        if (r.our_side === 'attacker' && PLANET.test(r.planet_id || '')) out.push(r.planet_id);
        else if (r.our_side === 'defender' || rival(r.attacker)) { if (FLEET.test(r.fleet_id || '')) out.push(r.fleet_id); if (PLAYER_ID.test(r.attacker || '') && r.attacker !== me()) out.push(r.attacker); }
      }
      return [...new Set(out.concat([...rivals.players]).filter(id => ANY_ID.test(id || '')))];
    }
    const own = () => { const id = h.own(); return ANY_ID.test(id || '') ? id : ''; };
    function accepts(kind, id) {
      if (!ANY_ID.test(id || '')) return false;
      if (kind === 'raid_warning') return PLANET.test(id);
      if (kind === 'need_power') return id === me() || id === mine().planet_id;
      if (kind === 'cluster_call') return openProofs().includes(id);
      return true;
    }
    /* What a call-out is about when nothing was picked: [ids, why it has none]. */
    function standard(kind) {
      const att = h.comp.attached(), o = own();
      if (kind === 'raid_warning') { const r = ownRaid() || [o].concat(att).find(id => PLANET.test(id || '')); return r ? [[r]] : [[], 'pick the planet']; }
      if (kind === 'need_power') return PLAYER_ID.test(me() || '') ? [[me()]] : [[], 'no account to ask for'];
      if (kind === 'cluster_call') { const p = openProofs()[0]; return p ? [[p]] : [[], 'no proof of yours open']; }
      if (kind === 'status') { const ids = [...new Set(att.concat(o ? [o] : []))].slice(0, 4); return ids.length ? [ids] : [[], 'pick what it is about']; }
      const t = att[0] || o; return t ? [[t]] : [[], 'pick what it is about'];
    }
    const subject = kind => { const p = st.picks[kind]; return p && accepts(kind, p) ? [[p]] : standard(kind); };
    function frameOf(kind) {
      const refs = subject(kind)[0].map(id => { const k = KIND_OF[id.split('-')[0]]; return k ? { kind: kind === 'raid_warning' && k === 'planet' ? 'raid' : k, id } : null; }).filter(Boolean);
      if (!refs.length) return null;
      return kind === 'status' ? { kind, subject: null, refs: refs.slice(0, 4), note: (st.note || '').trim() } : { kind, subject: refs[0], refs: [], note: (st.note || '').trim() };
    }
    /* The line as it will land. */
    function preview(frame) {
      const u = h.cards.ping({ event_id: '~ping-draft', local: 'draft', ping: Object.assign({}, frame), sender: h.actor, player_id: me() || undefined, self: true, sender_name: hub.selfName || speaker().name || 'You', ts: Date.now(), kind: 'text', body: '' });
      u.setAttribute('inert', ''); u.setAttribute('aria-hidden', 'true');
      return u;
    }

    /* ── What it is about: raids and rivals, what is attached, yours, what you used last; or by name or id. ── */
    let seq = 0;
    function picker(kind, host) {
      const list = box('tel-list'), mineSeq = ++seq, live = () => mineSeq === seq && st && st.picking === kind && h.alive();
      const take = id => { if (!accepts(kind, id)) return; st.picks[kind] = id; st.picking = ''; st.focus = 'tile'; draw(); };
      const row = (id, note) => { const c = card(id), r = T.press(put(el('div', 'tel-row'), PLAYER_ID.test(id) ? T.face(id, c && c.pfp_attrs, 24) : PLANET.test(id) ? T.planet(id, 24) : icon({ 9: 'fleet-tile', 4: 'energy', 0: 'guild' }[id.split('-')[0]] || 'info'), T.cutName(said(id), sideOf(id) === 'rival' ? 'rival' : ''), note ? meta(note) : null), 'Ping about ' + said(id), () => take(id)); r.dataset.pick = id; return r; };
      const groups = gs => { const seen = new Set(), out = []; for (const [head, ids, note] of gs) { const fit = [...new Set(ids)].filter(id => accepts(kind, id) && !seen.has(id)); fit.forEach(id => seen.add(id)); if (fit.length) out.push(T.sec(head, null), ...fit.slice(0, 8).map(id => row(id, note))); } fill(list, ...(out.length ? out : [T.empty('', 'Nothing by that name.')])); };
      async function find(q) {
        const n = ++find.n, on = () => live() && n === find.n;
        if (!q) {
          const m = mine(), first = kind === 'raid_warning' ? [ownRaid()].concat(raidsAndRivals()) : raidsAndRivals(), extra = { mine: [] }, here = (h.named ? h.named() : []).slice(0, 6);
          const show = () => groups([['Raids and rivals', first.filter(Boolean)], ['Attached', h.comp.attached()], ['Named here', here], ['Yours', [m.planet_id, m.fleet_id].concat(extra.mine, [(hub.me || {}).guild_id, me()]).filter(Boolean)], ['Used last', recent()]]);
          show(); const ids = [...first, m.planet_id, m.fleet_id, (hub.me || {}).guild_id, ...here, ...recent()].filter(id => ANY_ID.test(id || ''));
          refsFor(ids).then(() => { if (on()) show(); }).catch(() => {});
          if (S.energySubstations) S.energySubstations().then(r => { extra.mine = ((r && (r.substations || r.rows)) || (Array.isArray(r) ? r : [])).filter(z => z && z.owner === me()).map(z => z.id).slice(0, 4); return refsFor(extra.mine); }).then(() => { if (on()) show(); }).catch(() => {});
          return;
        }
        if (/^\d{1,2}-\d{1,9}$/.test(q)) { fill(list, T.loading('Looking')); await refsFor([q]).catch(() => {}); if (on()) { if (card(q)) groups([['Found', [q]]]); else fill(list, T.empty('', 'Nothing by that id.')); } return; }
        fill(list, T.loading('Looking'));
        await new Promise(r => setTimeout(r, 180)); if (!on()) return;
        const [ppl, srv, hulls] = await Promise.all([S.people(hub.key, q).catch(() => null), S.commsServers().catch(() => null), S.hullReadiness && me() ? S.hullReadiness([me()], 'all', 0).catch(() => null) : null]); if (!on()) return;
        const low = q.toLowerCase(), pids = ((ppl && ppl.people) || []).slice(0, 4).map(p => p.player_id), guilds = ((srv && srv.servers) || []).filter(z => (z.name + ' ' + (z.tag || '')).toLowerCase().includes(low)).slice(0, 3).map(z => z.guild_id);
        const known = [...hub.refs].filter(([id, r]) => r.card && said(id).toLowerCase().includes(low)).map(([id]) => id).slice(0, 6), own1 = ((hulls && hulls.rows) || []).filter(z => String(z.type || '').toLowerCase().includes(low)).slice(0, 4).map(z => z.id);
        await refsFor(pids.concat(guilds)).catch(() => {}); if (!on()) return;
        const theirs = pids.flatMap(p => { const c = card(p) || {}; return [c.planet_id, c.fleet_id]; }).filter(Boolean); await refsFor(theirs).catch(() => {});
        if (on()) groups([['People', pids], ['Theirs', theirs], ['Guilds', guilds], ['Your structs', own1], ['Seen here', known]]);
      }
      find.n = 0;
      const f = T.field('What it is about', '', v => find(v.trim()), 'Name or id');
      put(host, f, list); find('');
      list.addEventListener('keydown', e => { if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return; const rs = [...list.querySelectorAll('.tel-row')], at = rs.indexOf(document.activeElement); if (!rs.length) return; e.preventDefault(); if (e.key === 'ArrowUp' && at <= 0) f.field.focus(); else rs[Math.min(rs.length - 1, Math.max(0, at + (e.key === 'ArrowDown' ? 1 : -1)))].focus(); });
      f.field.addEventListener('keydown', e => { const r = list.querySelector('.tel-row'); if (!r) return; if (e.key === 'ArrowDown') { e.preventDefault(); r.focus(); } if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); take(r.dataset.pick); } });
      setTimeout(() => { if (live()) f.field.focus(); }, 0);
    }

    function close(back) { st = null; seq++; fill(h.slot); if (back !== false) h.comp.field.focus(); }
    function choose(k) { st.kind = k; st.picked = true; st.picking = !subject(k)[0].length && PICKS.includes(k) ? k : ''; st.focus = 'tile'; draw(); }
    async function send() {
      const frame = st && st.kind && frameOf(st.kind);
      if (!frame || st.busy) return;
      /* Asking for power is one act everywhere: an ask guild-mates can answer with power. */
      if (frame.kind === 'need_power') { close(); return window.CommsActs.askPower(0); }
      const mineSt = st; st.busy = true; st.err = ''; draw();
      try { await S.postObjectMessage({ network: h.net, room: h.room(), current: h.alive, ping: frame }); if (h.alive() && st === mineSt) close(); }
      catch (e) { if (h.alive() && st === mineSt) { st.busy = false; st.err = say(e); draw(); } }
    }

    function draw() {
      if (!st) return;
      readFacts();
      if (!st.kind && !st.picked && ownRaid()) st.kind = 'raid_warning';
      const room = h.room(), to = K.up(roomName(room)).replace(/^#\s*/, ''), frame = st.kind ? frameOf(st.kind) : null, held = document.activeElement, was = h.slot.contains(held) ? (held.dataset.pingKind ? 'tile' : held === st.noteField ? 'note' : '') : '';
      /* While the picker is open it stays as it is: a reading that lands does not take the words being typed. */
      if (st.picking && h.slot.querySelector('[data-picking="' + st.picking + '"]')) return;
      const tiles = el('div', 'tel-tiles'); tiles.setAttribute('role', 'radiogroup'); tiles.setAttribute('aria-label', 'What you call out');
      for (const [n, k] of PING_KINDS.entries()) {
        const [ids, why] = subject(k), on = st.kind === k, shut = !ids.length && !PICKS.includes(k);
        const t = T.press(put(el('div', 'tel-tile' + (on ? ' on' : '') + (TONE[k] ? ' ' + TONE[k] : '')), icon(ART[k], '', 'md'), put(el('span', 'what'), name(PINGS[k][1], on ? TONE[k] : ''), shut ? meta(why) : null)), PINGS[k][1] + (shut ? ': ' + why : ''), () => choose(k));
        t.setAttribute('role', 'radio'); t.setAttribute('aria-checked', String(on)); t.dataset.pingKind = k; t.title = shut ? why : ''; t.tabIndex = on || (!st.kind && !n) ? 0 : -1; if (shut) T.off(t);
        put(tiles, t);
      }
      const ids = frame ? (frame.subject ? [frame.subject.id] : frame.refs.map(r => r.id)) : [], about = ids.length ? said(ids[0]) + (ids.length > 1 ? ' +' + (ids.length - 1) : '') : '';
      const missing = ids.filter(id => !card(id)); if (missing.length) refsFor(missing).then(n => { if (n && st && h.alive()) draw(); }).catch(() => {});
      let body;
      if (st.picking) { body = el('div', 'pick'); body.dataset.picking = st.picking; picker(st.picking, body); }
      else {
        const lands = el('div', 'lands'), show = () => { const f = st && st.kind && frameOf(st.kind); fill(lands, f ? preview(f) : null); };
        const note = T.field('Note', st.note, v => { if (!st) return; st.note = v; clearTimeout(st.soon); st.soon = setTimeout(() => { if (st && h.alive() && !st.picking) show(); }, 120); }, 'Add a few words'); note.field.maxLength = 280; st.noteField = note.field;
        show();
        body = put(el('div', 'two'),
          put(el('div', 'col'), T.sec('About'), put(el('div', 'about'), about ? words(T.kw(PLANET.test(ids[0]) || about !== about.toUpperCase() ? T.cased(about, true) : T.cased(about), sideOf(ids[0]) === 'rival' ? 'rival' : ids[0] === me() ? 'you' : '')) : words('Nothing yet'), st.kind && PICKS.includes(st.kind) ? verb(about ? 'CHANGE' : 'PICK', () => { st.picking = st.kind; draw(); }, { act: 'ping-change', label: about ? 'Change what the ping is about' : 'Pick what the ping is about' }) : null), T.sec('Note'), note),
          put(el('div', 'col'), T.sec('Lands as'), lands));
      }
      const plan = 'PING ' + to + (st.kind ? ' \u00b7 ' + PINGS[st.kind][1] : '') + (about ? ' \u00b7 ' + about : ''), go = key(st.busy ? 'SENDING' : window.innerWidth < 900 ? plan.replace('PING ' + to, 'PING') : plan, st.kind ? TONE[st.kind] : '', send, { act: 'ping-send', label: plan }); if (!frame || st.busy) T.off(go.key);
      const members = room && Number(room.members) > 0 ? K.num(room.members) + (Number(room.members) === 1 ? ' member' : ' members') : '';
      const panel = T.float('tel-ping', 'PING ' + to, () => close(), tiles, body, st.picking ? null : put(el('div', 'acts'), st.err ? el('span', 'why trouble', st.err) : members ? meta('To ' + members) : null, verb('CANCEL', () => close(), { act: 'ping-cancel' }), go));
      /* (A short window says who hears it in the sheet's bar, and leaves the row to the key.) */
      if (window.innerHeight <= 520 && members && !st.err && !st.picking) { const m = panel.querySelector('.acts > .tel-meta'), end = panel.querySelector('.fbar .end'); if (m && end) end.prepend(m); }
      panel.setAttribute('role', 'group'); panel.setAttribute('aria-label', 'Ping ' + to); panel.dataset.pingForm = '1';
      panel.addEventListener('keydown', keys, true);
      const at = st.noteField && was === 'note' ? st.noteField.selectionStart : null;
      fill(h.slot, panel);
      const tile = tiles.querySelector('[aria-checked="true"]') || tiles.querySelector('.tel-tile:not([aria-disabled])');
      if (was === 'note' && st.noteField && !st.picking) { st.noteField.focus(); const n = at == null ? st.noteField.value.length : st.noteField.value.length; st.noteField.setSelectionRange(n, n); }
      else if (!st.picking && (st.focus || was === 'tile') && tile) tile.focus({ preventScroll: true });
      st.focus = '';
    }
    function keys(e) {
      if (!st) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (st.picking) { st.picking = ''; st.focus = 'tile'; seq++; return draw(); } return close(); }
      if (st.picking) return;
      const note = e.target === st.noteField;
      if (e.key === 'Enter' && (note || e.target.dataset.pingKind)) { e.preventDefault(); e.stopPropagation(); if (note || frameOf(st.kind)) return void send(); return choose(e.target.dataset.pingKind); }
      if (note) return;
      const open = PING_KINDS.filter(k => subject(k)[0].length || PICKS.includes(k)); let k = null;
      if (/^[1-5]$/.test(e.key)) k = PING_KINDS[Number(e.key) - 1];
      else if (e.key.startsWith('Arrow') && open.length) { const fwd = e.key === 'ArrowRight' || e.key === 'ArrowDown', at = open.indexOf(st.kind); k = open[at < 0 ? (fwd ? 0 : open.length - 1) : (at + (fwd ? 1 : open.length - 1)) % open.length]; }
      if (k && open.includes(k)) { e.preventDefault(); choose(k); }
    }

    /* Opens the call-outs. id: the thing named, which every call-out that may be about it takes. → false where a room
       takes none (a direct conversation, a thread, a room not joined). */
    function open(kind, id, note) {
      const room = h.room();
      if (!h.joined() || h.thread || (room && room.section === 'direct')) return false;
      st = { kind: kind || null, picked: !!kind, picks: {}, picking: '', note: note || '', focus: 'tile', busy: false, err: '' };
      if (ANY_ID.test(id || '')) for (const k of PING_KINDS) if (accepts(k, id)) st.picks[k] = id;
      if (kind && PICKS.includes(kind) && !subject(kind)[0].length) st.picking = kind;
      draw();
      return true;
    }
    return { open, toggle: () => (st ? (close(), true) : open(null)), isOpen: () => !!st };
  };
})();
