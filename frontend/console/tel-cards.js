/* Structs.Tel — readouts: the game's objects in the conversation. Every object is one chip (its art, its name, one
 * reading, one verb, ☰) that opens in place into its card (icon rows, then one keycap carrying the plan and the other
 * acts as words). What a chip says is read live and shared by every chip on screen; an act signs in its own ticket.
 * → Tel.cards(ctx): what one conversation draws · Tel.facts: the shared reads and the raid clocks */
(function () {
  'use strict';
  const K = window.Kit, S = window.ConsoleServices, Shell = window.Shell, C = window.Comms, T = window.Tel, A = window.CommsActs;
  const { ANY_ID, SIM_FRESH_MS, SIM_STALE_MS, fleetSaid, guildOf, hhmm, hub, idsIn, learn, machine, masked, mineId, nameOf, pidOf, presenceOf, refTitle, refsFor, say, sideOf, whoOf } = window.Comms;
  const { el, put, fill, verb, key, icon, face, irow, rows, meta, fig } = T;
  const PLAYER = /^1-\d{1,9}$/, PLANET = /^2-\d{1,9}$/, FLEET = /^9-\d{1,9}$/, STATION = /^4-\d{1,9}$/, GUILD = /^0-\d{1,9}$/;
  const RAID_DONE = new Set(['raidSuccessful', 'attackerDefeated', 'attackerRetreated']), REPORT_MS = 3600000, DISMISSED = 'structs.console.dismissed-reports';
  const enc1 = id => encodeURIComponent(id), watts = mw => K.watts(Number(mw)).textContent;

  /* ── What has been read: one entry a key, read again after its time ─────── */
  const memos = new Map(), units = new Set(), hearers = new Set();
  let bumpTimer = 0, tick = 0, heard = false;
  function want(k, ttl, read) {
    const m = memos.get(k);
    if (m && (m.p || Date.now() - m.at < ttl)) return m;
    const e = { at: m ? m.at : 0, p: null, v: m ? m.v : undefined, err: null };
    e.p = Promise.resolve().then(read).then(v => { e.v = v; e.err = null; }, err => { e.err = err; }).then(() => { e.at = Date.now(); e.p = null; bump(); });
    memos.set(k, e);
    return e;
  }
  const drop = (...ks) => { for (const k of [...memos.keys()]) if (ks.some(p => k === p || k.startsWith(p + ':'))) memos.delete(k); };
  const gone = u => (!u.node.isConnected && Date.now() - u.born > 2000) || !u.alive();
  function bump() {
    if (bumpTimer) return;
    bumpTimer = setTimeout(() => {
      bumpTimer = 0;
      for (const u of [...units]) { if (gone(u)) { units.delete(u); continue; } try { u.paint(); } catch (e) { console.warn('readout', u.key, e); } }
      for (const h of [...hearers]) { try { h(); } catch (e) { console.warn('readout listener', e); } }
    }, 0);
  }
  /* While a readout is on screen: its object is read again every 20 s, a raid's own figures with it. */
  async function refresh() {
    const ids = [...new Set([...units].filter(u => !gone(u) && u.id).map(u => u.id))].slice(0, 24);
    for (const k of [...memos.keys()]) if (/^(snap|race|hulls|needs|cmd|work)(:|$)/.test(k)) memos.get(k).at = 0;
    if (ids.length) try { const r = await S.objectSummaries(ids); for (const c of (r && r.refs) || []) if (c && c.id) store(c); } catch (e) { /* they keep what they read last */ }
    bump();
  }
  const store = c => { hub.refs.set(c.id, { card: c, at: Date.now() }); if (c.kind === 'player') learn(c.id, c.pfp_attrs); };
  function watching() {
    if (!tick) tick = setInterval(() => { if (!units.size) { clearInterval(tick); tick = 0; } else if (!document.hidden) refresh(); }, 20000);
    const ev = !heard && window.__TAURI__ && window.__TAURI__.event;
    if (ev && ev.listen) { heard = true; ev.listen('matrix::reactions', e => { const p = (e && e.payload) || {}; if ([...units].some(u => u.event && u.event === p.event_id)) { drop('cmd', 'needs'); bump(); } }); }
  }
  /* One clock a raid: the raider's proof as a deadline every view ticks from. A later read moves it 3 s at most. */
  const clocks = new Map(), mmss = s => { const t = Math.max(0, Math.round(s)); return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'); };
  function clockSet(planet, secs, at) { if (secs == null || !Number.isFinite(Number(secs))) return; const d = (Number(at) || Date.now()) + Number(secs) * 1000, was = clocks.get(planet); clocks.set(planet, was && d > was + 3000 ? was + 3000 : d); }
  function tickClock(n) { const d = clocks.get(n.dataset.clock); n.hidden = !d; n.textContent = d ? mmss((d - Date.now()) / 1000) : ''; if (d) n.title = 'Their raid proof lands in about ' + n.textContent + ' at their hash rate'; }
  function clockEl(planet, cls) { const n = el('span', cls || 'tel-fig trouble'); n.dataset.clock = planet; n.setAttribute('role', 'timer'); tickClock(n); return n; }
  setInterval(() => { for (const n of document.querySelectorAll('[data-clock]')) tickClock(n); }, 1000);
  T.facts = { want, drop, bump, refresh, clockSet, clockEl, clockLeft: p => (clocks.has(p) ? (clocks.get(p) - Date.now()) / 1000 : null), onChange: f => { hearers.add(f); return () => hearers.delete(f); }, _memo: memos };

  const dismissed = () => { try { const v = JSON.parse(localStorage.getItem(DISMISSED) || '[]'); return new Set(Array.isArray(v) ? v : []); } catch (e) { return new Set(); } };
  const dismiss = r => { if (r && r.key) try { localStorage.setItem(DISMISSED, JSON.stringify([...dismissed()].filter(k => k !== r.key).concat(r.key).slice(-60))); } catch (e) { /* private mode */ } };
  const lasts = (blocks, secs) => A.lasts(blocks, secs || A.blockSecs());
  const clockIn = s => (Number(s) < 3600 ? mmss(s) : A.span(s));

  /* What outlives a redraw: which cards are open, a form's figures, a sheet's pending confirm, a battle read. */
  const OPEN = new Set(), FORM = new Map(), form = (k, d) => { if (!FORM.has(k)) FORM.set(k, d); return FORM.get(k); };

  T.cards = ctx => {
    const nav = ctx.nav, me = () => mineId() || '', acct = () => ctx.account() || {}, isMe = pid => !!pid && (pid === me() || pid === acct().player_id);
    const card0 = id => (hub.refs.get(id) || {}).card || null, asked = new Set();
    const ask = (...ids) => { const n = ids.filter(id => id && !card0(id) && !asked.has(id)); if (n.length) { for (const id of n) asked.add(id); refsFor(n).then(k => { if (k) bump(); }).catch(() => {}); } };
    const up = t => K.up(String(t == null ? '' : t));
    const lists = () => { const e = want('lists', 60000, () => (S.combatRelationships ? S.combatRelationships() : null)); return (e.v && e.v.lists) || {}; };
    const grudge = pid => (lists().grudges || []).find(g => g && g.player_id === pid && !g.expired) || null;
    const side = pid => { if (!PLAYER.test(pid || '')) return ''; ask(pid); return isMe(pid) ? 'you' : grudge(pid) ? 'rival' : sideOf(pid); };
    const toneOf = s => (s === 'you' ? 'you' : s === 'rival' ? 'rival' : '');
    const person = (pid, given) => { if (!pid) return ''; ask(pid); const n = [given, C.nameFor(pid)].find(v => v && v !== pid); return up(isMe(pid) ? 'YOU' : nameOf(n || pid, pid)); };
    /* A planet or a station by its name; its id only while none is known. */
    function place(id) {
      if (STATION.test(id || '')) { ask(id); const t = (card0(id) || {}).title || ''; return up(t && !new RegExp('^(substation\\s+)?' + id + '$', 'i').test(t.trim()) ? t : 'YOUR STATION'); }
      if (!PLANET.test(id || '')) return up(id);
      const book = K.placeText(id); if (book !== id) return up(book);
      if (!asked.has('p' + id)) { asked.add('p' + id); if (K.places && K.places.need) Promise.resolve(K.places.need([id])).then(bump).catch(() => {}); }
      ask(id);
      const n = card0(id) ? String(refTitle(card0(id), id) || '').replace(new RegExp('\\s*' + id + '$'), '').trim() : '';
      return n && !/^planet$/i.test(n) ? up(n) : T.placeUp(id);
    }
    const nameOfThing = id => (PLANET.test(id) || STATION.test(id) ? place(id) : PLAYER.test(id) ? person(id) : FLEET.test(id) ? up(fleetSaid(id) || 'FLEET ' + id) : card0(id) ? up(refTitle(card0(id), id)) : up(id));
    const meWord = () => up(hub.selfName || acct().name || 'YOU');
    const tell = (kind, parts, text) => ctx.tell({ key: kind + ':' + text, kind, parts: [[meWord(), 'n', 'primary']].concat(parts), text });
    const pingsHere = () => ctx.joined() && !ctx.thread && (ctx.room() || {}).section !== 'direct';
    const dm = pid => nav('#comms/dm/' + enc1(pid)), watch = id => Shell.map(id), openIt = id => (STATION.test(id) && Shell.open ? Shell.open(id) : Shell.dossier(id));
    /* Where you stand in the Cluster: in sync only while you contribute and your node keeps up. */
    function cluster() {
      const e = want('cluster', 30000, () => (S.cluster ? S.cluster() : null)), d = e.v;
      if (!d || e.err) return '';
      if (d.helping !== true) return 'ALONE';
      return (d.bus || {}).node_stalled === true || (((d.cluster || {}).work || {}).state === 'blocked') ? 'BEHIND' : 'IN SYNC';
    }
    const thing = id => [['OPEN', () => openIt(id)], /^(2|9)-/.test(id) && ctx.own() !== id ? ['CHANNEL', () => nav('#comms/object/' + enc1(id))] : null, pingsHere() ? ['PING ABOUT IT', () => ctx.ping('status', id)] : null, ['COPY ID', () => copy(id)]].filter(Boolean);
    const copy = t => { try { navigator.clipboard.writeText(t); } catch (e) { /* no clipboard */ } };
    const MENU_ICON = { OPEN: 'link-out', CHANNEL: 'phone', 'PING ABOUT IT': 'alert', 'COPY ID': 'copy', MESSAGE: 'reply', MAP: 'planet', WATCH: 'detected', MARKET: 'transfers', AGREEMENTS: 'document' };

    /* ── The one shape ────────────────────────────────────────────────────────
       spec: { key, id, kind, event, tone(), art(), name(), read() → [[text, tone]…], verb() → [word, act, said, off] | null,
               rows() → nodes, plan() → [text, tone, act, off] | null, acts() → [[word, act, said]…], menu() → [[word, act]…], note() } */
    function unit(spec) {
      const u = { node: el('div', 'tel-unit'), key: spec.key, id: spec.id || null, event: spec.event || null, born: Date.now(), alive: ctx.alive, status: el('div', 'tel-status') };
      const node = u.node; node.dataset.kind = spec.kind; if (spec.id) node.dataset.ref = spec.id;
      u.fail = e => fill(u.status, e ? el('span', 'trouble', say(e)) : null);
      const run = act => () => { u.fail(); return Promise.resolve().then(act).catch(u.fail); };
      const word = v => { const b = verb(v[0], run(v[1]), { act: String(v[0]).toLowerCase().replace(/[^a-z]+/g, '-'), label: v[2] }); if (v[3]) { T.off(b); b.title = v[3]; } return b; };
      const doors = () => { const m = spec.menu ? spec.menu() : []; return m.length ? T.menuMark('More for ' + spec.name(), () => T.menu(node.querySelector('.tel-menu'), [m.map(([w, act]) => [MENU_ICON[w.split(' ')[0]] || MENU_ICON[w] || 'info', w, run(act)])], { end: true, label: spec.name() })) : null; };
      u.paint = () => {
        if (node.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return;
        const swap = spec.swap && spec.swap(); if (swap) { units.delete(u); node.replaceWith(swap); return; }
        const can = !!spec.rows, open = can && OPEN.has(spec.key), tone = spec.tone ? spec.tone() : '', read = (spec.read ? spec.read() : []).filter(p => p && p[0]);
        const v = open || !spec.verb ? null : spec.verb(), body = open ? el('div', 'body') : null;
        const line = el('span', 'read tel-fig'); read.forEach((p, i) => { if (i) line.append(' \u00b7 '); line.append(p[1] ? el('span', p[1], p[0]) : String(p[0])); }); line.title = line.textContent;
        const chip = put(el('div', 'tel-chip' + (tone ? ' ' + tone : '')), spec.art(), T.name(spec.name(), tone === 'rival' ? 'rival' : ''), line, v ? word(v) : null, doors());
        if (body) {
          const plan = spec.plan && spec.plan(), acts = spec.acts ? spec.acts().filter(Boolean) : [];
          put(body, ...spec.rows());
          let k = null; if (plan) { k = key(plan[0], plan[1], run(plan[2]), { act: 'plan' }); if (plan[3]) { T.off(k.key); k.key.title = plan[3]; } }
          if (k || acts.length) put(body, put(el('div', 'foot'), k, ...acts.map(word)));
          put(body, u.status);
        }
        const note = spec.note && spec.note(), sig = chip.outerHTML + '|' + (body ? body.outerHTML : '') + '|' + (note ? note.textContent : '');
        if (sig === u.sig) return;
        const back = node.contains(document.activeElement) ? document.activeElement.dataset.act || 'chip' : '';
        u.sig = sig;
        if (can) {
          chip.classList.add('opens'); chip.dataset.act = 'chip';
          T.press(chip, spec.name() + ', ' + line.textContent + (open ? ', close' : ', open'), () => { if (open) OPEN.delete(spec.key); else OPEN.add(spec.key); u.paint(); if (!open && node.scrollIntoView) node.scrollIntoView({ block: 'nearest' }); });
          chip.setAttribute('aria-expanded', String(open));
        }
        fill(node, open ? put(el('div', 'tel-card' + (tone ? ' ' + tone : '')), chip, body) : chip, note || null, open ? null : u.status);
        if (back) { const f = back === 'chip' ? chip : node.querySelector('[data-act="' + back + '"]'); if (f) f.focus({ preventScroll: true }); }
      };
      u.paint(); units.add(u); watching();
      return node;
    }
    /* A piece that draws itself whole (a rally's sheet, an ask's line) and again when what it reads lands. */
    function live(k, event, draw) {
      const u = { node: el('div', 'tel-unit'), key: k, event, born: Date.now(), alive: ctx.alive };
      const text = n => { const c = n.cloneNode(true); for (const x of c.querySelectorAll('[data-clock]')) x.textContent = ''; return c.outerHTML; };
      u.paint = () => { const n = draw(), sig = text(n); if (sig === u.sig) return; const f = u.node.contains(document.activeElement) && document.activeElement.dataset.act; u.sig = sig; fill(u.node, n); if (f) { const b = u.node.querySelector('[data-act="' + f + '"]') || u.node.querySelector('[data-act]'); if (b) b.focus({ preventScroll: true }); } };
      u.paint(); units.add(u); watching(); u.node.repaint = u.paint;
      return u.node;
    }

    /* ── Objects ──────────────────────────────────────────────────────────── */
    /* A raid on a planet, as its readers need it: who, whose, how open, when the proof lands. */
    function raidOn(id) {
      const s = (want('snap:' + id, 20000, () => S.raidState(id)).v || {}).snapshot || null, re = want('race:' + id, 20000, () => S.raidRace(id)), r = re.v && !re.err ? re.v : null;
      const ours = !!((r && r.raider && r.raider.ours) || (s && isMe(s.raider_id))), est = r ? (ours ? r.est_seconds_at_our_rate : r.est_seconds_at_their_rate) : null;
      const why = s && s.owner_defenses_secure === false ? (s.simraid && s.simraid.defender_fleet_away ? 'FLEET AWAY' : 'CMD SHIP DOWN') : '';
      if (!ours && est != null) clockSet(id, est, re.at);
      return { s, ours, why, raider: s && s.raider_id ? s.raider_id : '', name: s && s.raider_id ? person(s.raider_id, s.raider_name) : '', est: est != null && Number.isFinite(Number(est)) ? Number(est) : null, state: !s ? '' : s.raid_status === 'raidSuccessful' ? 'breached' : why ? 'vulnerable' : 'secure' };
    }
    function planetSpec(id, c) {
      const owner = () => (c().owner || {}).id, sd = () => side(owner()), raided = () => !!c().raided, trouble = () => raided() && ['you', 'mate'].includes(sd());
      return {
        id, kind: 'planet', tone: () => (trouble() ? 'trouble' : toneOf(sd())), art: () => T.planet(id, 28), name: () => place(id),
        read: () => { const r = raided() ? raidOn(id) : null; if (r) return [[r.ours ? 'YOUR RAID' : trouble() ? 'UNDER RAID' : 'RAIDED', r.ours ? 'you' : 'trouble'], r.why ? [r.why, sd() === 'rival' ? 'you' : 'trouble'] : r.name && !r.ours ? ['BY ' + r.name] : null]; return [owner() ? [person(owner(), (c().owner || {}).name)] : null, Number.isFinite(Number(c().shield)) && c().shield != null ? ['SHIELD ' + K.num(c().shield)] : null]; },
        verb: () => (sd() === 'you' && raided() ? ['RESPOND', () => nav('#war/fights/' + enc1(id)), 'Respond to the raid on ' + place(id)] : ['WATCH', () => watch(id), 'Watch ' + place(id)]),
        rows: () => {
          const r = raided() ? raidOn(id) : null, out = [];
          if (r && r.s) {
            const hulls = (r.s.structs || []).filter(x => x && x.category === 'fleet' && x.owner === r.raider && !x.destroyed).slice(0, 4);
            out.push(put(el('div', 'tel-faceoff'), put(el('div', 'tel-party'), put(el('div', 'who'), face(r.raider, r.s.raider_pfp, 40, true), T.name(r.name || 'RAIDER', r.ours ? 'you' : 'rival')), put(el('div', 'tel-hulls'), ...hulls.map(h => T.hull(h.type_name, { n: h.health, m: h.max_health })))),
              icon('raid', 'vs'), put(el('div', 'tel-party'), put(el('div', 'who'), T.planet(id, 40, r.state || null), T.name(place(id), toneOf(sd()))), r.why ? fig(r.why, sd() === 'rival' ? 'you' : 'trouble') : null)));
          }
          out.push(rows(owner() ? irow('member', person(owner(), (c().owner || {}).name), 'owner', toneOf(sd())) : null, Number.isFinite(Number(c().shield)) && c().shield != null ? irow('planetary-shield', String(K.num(c().shield)), 'shield') : null,
            c().ore_text ? irow('alpha-ore', K.gramsIn(up(c().ore_text)), raided() ? 'ore at stake' : 'ore', trouble() ? 'trouble' : '') : null, c().structs_text ? irow('deployed-structs', up(c().structs_text), 'structs') : null, r && r.est != null ? irow('in-progress', clockIn(r.est), 'to the proof', r.ours ? 'you' : 'trouble') : null));
          return out;
        },
        plan: () => (sd() === 'you' && raided() ? ['RESPOND TO THE RAID', 'trouble', () => nav('#war/fights/' + enc1(id))] : ['WATCH ' + place(id), toneOf(sd()), () => watch(id)]),
        acts: () => { const g = String(ctx.guild || '').split('#')[0]; if (sd() === 'rival' && !raided() && window.ObjPages && window.ObjPages.raidTicket) return [['RAID', () => window.ObjPages.raidTicket(null, id), 'Plan a raid on ' + place(id)]];
          /* RALLY: a raid on one of ours, when your rank may call one and none covers it yet. */
          if (!trouble() || !GUILD.test(g) || !window.ObjPages || !window.ObjPages.rallyTicket) return [];
          const cmd = want('cmd:' + g, 15000, () => S.guildCommand(g)).v; if (!cmd || !cmd.me || !cmd.me.rights || cmd.me.rights.rally !== true || !cmd.rally_room_id || (cmd.rallies || []).some(r => r && !r.closed && r.rally && r.rally.raid && r.rally.raid.planet === id)) return [];
          const row = (((want('members:' + g, 30000, () => S.guildMembers(g)).v || {}).members) || []).find(x => x && x.player_id === owner()); if (!row || !row.under_attack) return [];
          return [['RALLY', () => Promise.resolve(window.ObjPages.rallyTicket(null, g, cmd, Object.assign({}, row, { planet_id: id }), person(owner()))).then(ok => { if (ok) { drop('cmd'); bump(); } }), 'Rally the guild to ' + place(id)]]; },
        menu: () => thing(id),
      };
    }
    function fleetSpec(id, c) {
      const o = () => c().owner || {}, sd = () => side(o().id), away = () => !!c().away, at = () => (c().location ? place(c().location) : '');
      const hulls = () => { const s = (want('hulls:' + id, 30000, () => S.fleetState(id)).v || {}).snapshot; return s ? (s.structs || []).filter(x => x && x.category === 'fleet' && x.owner === o().id && !x.destroyed) : null; };
      return {
        id, kind: 'fleet', tone: () => toneOf(sd()), art: () => icon('fleet-tile', 'tel-art'), name: () => up(fleetSaid(id) || 'FLEET ' + id),
        read: () => [[(away() ? 'AWAY' : 'ON STATION') + (at() ? ' AT ' + at() : ''), away() && sd() === 'you' ? 'trouble' : '']],
        verb: () => ['VIEW', () => watch(id), 'View ' + up(fleetSaid(id) || 'fleet ' + id)],
        rows: () => { const hs = hulls(); if (!hs) return [T.loading('Reading the fleet')]; const cmd = hs.find(h => /command ship/i.test(h.type_name || ''));
          return [hs.length ? put(el('div', 'tel-hulls'), ...hs.slice(0, 8).map(h => T.hull(h.type_name, h.built ? { n: h.health, m: h.max_health } : null, !h.built))) : null, rows(irow('deployed-structs', String(hs.length), hs.length === 1 ? 'hull' : 'hulls'), cmd ? irow(cmd.online ? 'energy' : 'no-power', cmd.online ? 'ONLINE' : 'OFFLINE', 'Command Ship', cmd.online ? '' : 'trouble') : null, at() ? irow('planet', at(), away() ? 'away at' : 'on station', away() && sd() === 'you' ? 'trouble' : '') : null)]; },
        plan: () => ['VIEW ' + (at() || 'ON THE MAP'), toneOf(sd()), () => watch(id)], menu: () => thing(id),
      };
    }
    function structSpec(id, c) {
      const o = () => c().owner_ref || (c().owner && typeof c().owner === 'object' ? c().owner : { id: c().owner }), sd = () => side(o().id), type = () => c().type_name || c().title, there = () => PLANET.test(c().planet_id || ''), hp = () => (Number(c().max_health) > 0 && c().health != null ? { n: c().health, m: c().max_health } : null);
      const state = () => (c().destroyed ? ['DESTROYED', 'trouble'] : c().work_text ? [up(c().work_text)] : c().online === false ? ['OFFLINE', 'trouble'] : c().online ? ['ONLINE'] : null);
      return {
        id, kind: 'struct', tone: () => toneOf(sd()), art: () => T.structArt(type()), name: () => K.structName(type()), read: () => [state(), there() ? ['AT ' + place(c().planet_id)] : c().ambit ? [up(c().ambit)] : null],
        verb: () => (there() ? ['VIEW', () => watch(c().planet_id), 'View it at ' + place(c().planet_id)] : ['OPEN', () => openIt(id)]),
        rows: () => [hp() ? T.pips(hp().n, hp().m) : null, rows(o().id ? irow('member', person(o().id, o().name), 'owner', toneOf(sd())) : null, state() ? irow('energy', state()[0], 'state', state()[1]) : null, c().ambit ? irow(String(c().ambit).toLowerCase(), up(c().ambit), 'ambit') : null, there() ? irow('planet', place(c().planet_id), 'planet') : null)],
        plan: () => (there() ? ['VIEW AT ' + place(c().planet_id), toneOf(sd()), () => watch(c().planet_id)] : null), menu: () => thing(id),
      };
    }
    function playerSpec(id, c) {
      const sd = () => side(id), who = () => T.knownName(id, c().title), self = () => isMe(id), short = () => (c().rows || []).some(r => r && /short of power/i.test(String(r.state || ''))), g = () => grudge(id);
      const home = () => (PLANET.test(c().planet_id || '') ? c().planet_id : '');
      return {
        id, kind: 'player', tone: () => toneOf(sd()), art: () => face(id, c().pfp_attrs, 28), name: () => up(nameOf(c().title || id, id)),
        read: () => { const n = Number((g() || {}).attacks) || 0, p = presenceOf(id), tag = masked(id) ? '' : guildOf(c()); return n ? [['HIT YOU ' + K.num(n) + (n === 1 ? ' TIME' : ' TIMES')]] : [short() ? ['SHORT OF POWER', 'trouble'] : p === 'here' ? ['ON THE LINE', 'you'] : p === 'away' ? ['AWAY'] : null, tag ? [up(tag)] : null]; },
        verb: () => (self() ? null : ['MESSAGE', () => dm(id), 'Message ' + who()]),
        rows: () => { const s = sd() === 'rival' && home() ? raidOn(home()) : null; return [rows(...T.readings(c(), id), g() && Number(g().attacks) > 0 ? irow('raid', K.num(g().attacks), Number(g().attacks) === 1 ? 'attack on you' : 'attacks on you', 'rival') : null, s && s.why ? irow('attention', 'RAIDABLE', s.why.toLowerCase(), 'you') : null)]; },
        plan: () => (self() ? null : short() && sd() !== 'rival' ? ['ADD POWER TO ' + up(who()), 'trouble', () => A.addPower(id, who())] : ['MESSAGE ' + up(who()), toneOf(sd()), () => dm(id)]),
        acts: () => (self() ? [] : [['SEND ALPHA', () => A.send(id, who()), 'Send Alpha to ' + who()], sd() === 'rival' ? ['CHALLENGE', () => S.challengePlayer(id)] : null, home() ? ['MAP', () => watch(home()), 'Show ' + place(home()) + ' on the map'] : null]), menu: () => thing(id),
      };
    }
    function guildSpec(id, c) {
      const st = () => c().stats || {}, sd = () => (acct().guild_id === id ? 'you' : (lists().rival_guilds || []).some(r => (r && (r.guild_id || r)) === id) ? 'rival' : '');
      return { id, kind: 'guild', tone: sd, art: () => icon('guild', 'tel-art'), name: () => up(c().title || id), read: () => [c().tag ? ['[' + up(c().tag) + ']'] : null, st().members_text ? [st().members_text + ' MEMBERS'] : null], verb: () => ['OPEN', () => openIt(id), 'Open ' + (c().title || id)],
        rows: () => [rows(st().members_text ? irow('players', st().members_text, 'members') : null, st().planets_text ? irow('planet', st().planets_text, 'planets') : null, st().alpha_text ? irow('alpha-matter', K.alphaText(st().alpha_text), 'Alpha') : null, st().capacity_text ? irow('energy', st().capacity_text, 'power') : null)],
        plan: () => ['OPEN ' + up(c().title || id), sd(), () => openIt(id)], acts: () => (c().site && S.openUrl ? [['SITE', () => S.openUrl(c().site)]] : []), menu: () => thing(id) };
    }
    function plainSpec(id, c) {
      const station = c().kind === 'substation', full = () => (/^(\d+)/.test(c().load_pct || '') ? Number(c().load_pct) : null);
      return { id, kind: c().kind || 'object', tone: () => '', art: () => icon(String(c().icon || 'info').replace(/^icon-/, ''), 'tel-art'), name: () => (station && place(id) !== 'YOUR STATION' ? place(id) : up(refTitle(c(), id)).replace(/^SUBSTATION\b/, 'STATION')),
        read: () => (station ? [c().load_text ? [up(c().load_text) + ' OF ' + up(c().capacity_text || '\u2014') + ' USED'] : c().capacity_text ? [up(c().capacity_text)] : null] : c().subtitle && !C.hidden() ? [[K.places && K.places.words ? K.places.words(up(c().subtitle)) : up(c().subtitle)]] : []), verb: () => ['OPEN', () => openIt(id), 'Open ' + (station ? place(id) : up(refTitle(c(), id)))],
        rows: station ? () => [rows(c().load_text ? irow('energy', c().load_text, 'load') : null, c().capacity_text ? irow('energy', c().capacity_text, 'capacity') : null, ...(c().rows || []).filter(r => r && r.value && !/load|capacity/i.test(r.label || '')).slice(0, 4).map(r => irow(/gets/i.test(r.label || '') ? 'energy' : /connections/i.test(r.label || '') ? 'players' : 'info', K.gramsIn(String(r.value)), String(r.label || '').toLowerCase()))), full() != null ? T.meter(full(), full() > 90 ? 'trouble' : '') : null] : null,
        plan: () => ['OPEN ' + up(refTitle(c(), id)), '', () => openIt(id)], menu: () => thing(id) };
    }

    /* ── An offer of power, and the rental it became ──────────────────────── */
    function offerSpec(id, c, k) {
      const p = () => c().provider || {}, o = () => c().owner || {}, int = v => (Number.isSafeInteger(v) && v >= 0 ? v : null), TERMS = ['rate_amount', 'capacity_min', 'capacity_max', 'duration_min', 'duration_max'];
      const sound = () => TERMS.every(t => int(p()[t]) != null) && !!p().rate_denom && p().capacity_min <= p().capacity_max && p().duration_min <= p().duration_max, open = () => (c().policy ? c().policy === 'openMarket' && p().open !== false : !!p().open), alpha = () => p().rate_denom === 'ualpha';
      const leastW = () => { const n = Math.max(1, int(p().rate_capacity) || 1), M = window.EnergyMath; return (M && M.least ? M.least(p().capacity_min, n) : Math.ceil((p().capacity_min || 0) / 1000) * 1000) / 1000; };
      const f = form(k, { watts: leastW(), dur: Math.min(Math.max(A.day(), p().duration_min || 1), p().duration_max || Infinity), land: null }), sd = () => side(o().id), mineOffer = () => isMe(o().id), who = () => person(o().id, o().name) || 'OFFER';
      /* The mW one rate buys; a rental is a whole number of them. */
      const per = () => Math.max(1, int(p().rate_capacity) || 1);
      const left = () => { const g = ground(); return g && g.left != null ? g.left : null; }, most = () => { const m = left() == null ? p().capacity_max : Math.min(p().capacity_max, left()); return Math.floor(m / per()) * per(); };
      const mw = () => (Number.isSafeInteger(f.watts) && f.watts > 0 ? f.watts * 1000 : null), fits = () => mw() != null && mw() >= p().capacity_min && mw() <= most() && mw() % per() === 0 && Number.isSafeInteger(f.dur) && f.dur >= p().duration_min && f.dur <= p().duration_max;
      const priced = (m, d) => A.cost({ capacity: m, rate: p().rate_amount, rate_capacity: per() }, d), cost = () => (fits() ? priced(mw(), f.dur) : null);
      const coin = v => A.coin(v, p().rate_denom, p().denom_display), rate = () => (int(p().rate_amount) == null ? '\u2014' : A.dayPrice(p().rate_amount, per(), p().rate_denom, p().denom_display, secs()));
      /* Where it lands: your station first, then ones you own; never the seller's own. */
      const groundE = () => want('ground:' + id, 30000, async () => {
        const M = window.EnergyMath, listed = await Promise.resolve().then(() => (S.energyMarket ? S.energyMarket() : null)).catch(() => null).then(m => (((m && m.providers) || []).find(x => x && x.id === id) || {}).provider || {}), seller = [p().substation_id, listed.substation_id].find(s => STATION.test(s || '')) || null;
        const [e, more] = await Promise.all([S.energy(), M && M.landing ? M.landing(seller).then(r => r.map(s => ({ id: s.id, mine: true }))) : S.energySubstations().catch(() => null).then(r => ((r && r.substations) || []).filter(s => !s.closing).map(s => ({ id: s.id, owner: s.owner })))]);
        const joined = (e.substation && e.substation.id) || null, have = alpha() ? (Number.isFinite(Number(e.wallet_g)) && e.wallet_g != null ? BigInt(Math.round(Number(e.wallet_g) * 1e6)) : null) : await A.purse(e.player_id, p().rate_denom);
        return { e, joined, seller, have, left: listed.station_available_mw != null ? Number(listed.station_available_mw) : null, all: [...new Set([joined].concat(more.filter(s => s.mine || s.owner === e.player_id).map(s => s.id)))].filter(x => STATION.test(x || '') && x !== seller) };
      });
      const ground = () => groundE().v || null, land = () => { const g = ground(); if (!g || !g.all.length) return null; if (!g.all.includes(f.land)) f.land = g.all[0]; return f.land; }, secs = () => Number((ground() || { e: {} }).e.block_secs) || A.blockSecs();
      const rental = () => { const pid = ground() && ground().e.player_id; if (!pid || !S.energyAgreements) return null; const r = want('rental:' + id + ':' + pid, 30000, () => S.energyAgreements(pid, true)).v; return ((r && r.bought) || []).find(x => x && x.provider_id === id && x.active && (!x.owner || x.owner === pid) && /^11-\d{1,9}$/.test(x.id || '')) || null; };
      /* What you hold of the coin it is sold for; `broke`: not even its least power for its shortest term. */
      const wallet = () => { const g = ground(); return g ? g.have : null; }, over = c => c != null && wallet() != null && c > wallet(), poor = () => over(cost()), broke = () => over(priced(leastW() * 1000, p().duration_min));
      const dry = () => (left() != null && most() < p().capacity_min ? 'Its station has ' + watts(Math.max(0, left())) + ' left to give' : '');
      const why = () => (!ground() ? 'Reading where it lands' : !land() ? 'No station to land it on' : dry() || (broke() ? 'You have ' + coin(wallet()) + ', it costs ' + coin(cost() == null ? priced(leastW() * 1000, p().duration_min) : cost()) : ''));
      /* Why the figures in the ticket cannot be rented, in the offer's own; null when they can. */
      const whyNot = () => {
        if (!land() || dry()) return why();
        if (mw() == null) return 'Say how much power';
        if (mw() < p().capacity_min) return 'Its least is ' + watts(p().capacity_min);
        if (mw() > most()) return 'It has ' + watts(most()) + ' at most';
        if (mw() % per()) return 'It is sold in steps of ' + watts(per());
        if (!(f.dur >= p().duration_min)) return 'Its shortest is ' + K.num(p().duration_min) + ' blocks';
        if (f.dur > p().duration_max) return 'Its longest is ' + K.num(p().duration_max) + ' blocks';
        return poor() ? 'It costs ' + coin(cost()) + ', you have ' + coin(wallet()) : null;
      };
      const again = t => Promise.resolve(t).then(ok => { if (ok && ctx.alive()) { drop('rental', 'terms'); bump(); } }), extend = a => again(A.renew(a.id, a, p().duration_max));
      const letTo = () => { const x = ctx.directTo(); return mineOffer() && c().policy === 'guildMarket' && x && x !== o().id ? x : ''; };
      /* What EXTEND opens on, a day or all that is left, costs at the rate it was signed for. */
      const longer = a => { const r = a.rate_amount != null ? a.rate_amount : a.rate != null ? a.rate : p().rate_amount; return a.capacity != null && r != null ? A.cost({ capacity: a.capacity, rate: r, rate_capacity: a.rate_capacity || p().rate_capacity }, A.more(a, p().duration_max)) : null; }, spent = a => A.more(a, p().duration_max) > 0 ? '' : 'It already runs as long as the offer allows';
      const range = (a, b) => (a === b ? a : a + ' TO ' + b);
      /* RENT: its figures are set in the ticket, priced as they are typed; the rent and the connect sign there. */
      function rent() {
        const g = ground(), mine = g && g.e.player_id; if (!g || !mine) return null;
        const last = el('span'), total = el('span'), where = el('span'), num = v => Math.round(Number(String(v).replace(/,/g, '')));
        const cap = K.input('Capacity in watts', '', String(f.watts), v => { f.watts = num(v); paint(); }), blk = K.input('Blocks', '', String(f.dur), v => { f.dur = num(v); paint(); });
        function paint() {
          last.textContent = f.dur > 0 ? lasts(f.dur, secs()) : '\u2014'; fill(total, cost() == null ? K.L('\u2014') : alpha() ? K.grams(cost(), poor() ? 'warning' : 'primary', { exact: true }) : K.L(coin(cost()), poor() ? 'warning' : 'primary'));
          fill(where, !g.all.length ? K.L('NOT CONNECTED', 'destructive') : g.all.length === 1 ? K.L(place(land()), 'primary') : K.chips(...g.all.slice(0, 6).map(x => K.chip(x !== g.joined && place(x) === 'YOUR STATION' ? 'STATION\u00a0' + x : place(x), x === land(), () => { f.land = x; paint(); }))));
        }
        paint();
        return Shell.ticket({ title: 'Rent power', verb: 'RENT', w: 380, why: whyNot, rows: [['OFFER', id + (o().id ? ' \u00b7 ' + who() : '')], ['WATTS', K.col(cap, K.L(range(watts(p().capacity_min), watts(most())) + (per() > 1000 ? ' \u00b7 STEPS OF ' + watts(per()) : ''), 'hint'))], ['BLOCKS', K.col(blk, A.lengths(blk, p().duration_min, p().duration_max, secs()))], ['LASTS', last], ['LANDS ON', where], ['TOTAL', total], wallet() == null ? null : ['YOU HAVE', coin(wallet())], ['SIGNS', 'TWICE: RENT, THEN CONNECT']],
          sign: async () => {
            const onto = land(), no = whyNot(); if (no) throw Error(no); if (onto === g.seller) throw Error('It cannot land on the seller\u2019s own station.');
            const r = await S.rentEnergy(Object.assign({ player: mine, substation: onto, provider: id, capacity: mw(), duration: f.dur, terms: Object.fromEntries(TERMS.concat('rate_denom', 'rate_capacity').map(t => [t, p()[t]])) }, onto === g.joined ? {} : { landing: onto }), ctx.alive);
            return { message: r.note || 'RENTED' + (r.agreement_id ? ' \u00b7 ' + r.agreement_id : '') };
          } }).then(ok => { if (ok && ctx.alive()) { drop('rental'); bump(); } });
      }
      if (open() && sound()) groundE();
      const planned = () => 'RENT ' + (mw() ? watts(mw()) : '\u2014') + ' FOR ' + A.term(f.dur, secs()) + ' \u00b7 ' + coin(cost());
      /* What the row says of it. What stops you renting comes first: the row's end is what a narrow window cuts. */
      const each = () => { const t = A.term(f.dur, secs()); return t === 'A DAY' ? ' A DAY' : ' FOR ' + t; };
      const offered = () => (!open() ? [[rate() + ' A KW A DAY'], [c().policy === 'guildMarket' ? 'GUILD ONLY' : 'CLOSED']] : mineOffer() || !sound() ? [[rate() + ' A KW A DAY']] : dry() ? [['NO POWER LEFT', 'trouble'], [rate() + ' A KW A DAY']]
        : poor() ? [['YOU HAVE ' + coin(wallet()), 'trouble'], [(alpha() ? coin(cost()) : coin(cost()).split(' ')[0]) + each()]] : [[watts(mw() || p().capacity_min) + ' FOR ' + A.term(f.dur, secs()) + ' \u00b7 ' + coin(cost())]]);
      return {
        id, kind: 'offer', tone: () => (rental() ? 'you' : toneOf(sd())), art: () => icon('energy', 'tel-art'), name: () => (rental() ? 'RENTAL ' + rental().id : !o().id || person(o().id, o().name) === o().id ? 'OFFER ' + id : mineOffer() ? 'YOUR OFFER' : who() + "'S OFFER"),
        read: () => { const a = rental(); return a ? [[watts(a.capacity)], ['ENDS IN ' + lasts(a.blocks_remaining), Number(a.blocks_remaining) * A.blockSecs() < 3600 ? 'trouble' : '']] : offered(); },
        verb: () => { const a = rental(); if (a) return ['EXTEND', () => extend(a), 'Extend rental ' + a.id, spent(a)]; if (letTo()) return ['ALLOW', () => A.letRent(id, letTo(), person(letTo())), 'Allow ' + person(letTo()) + ' to rent']; if (mineOffer()) return null; if (open() && sound()) return ['RENT', rent, planned(), why()]; return o().id ? ['MESSAGE', () => dm(o().id), 'Message ' + who()] : null; },
        rows: () => { const a = rental(); if (a) { const all = Number(a.end_block) - Number(a.start_block), left = Number(a.blocks_remaining) || 0; return [rows(irow('energy', watts(a.capacity), 'arriving'), irow('in-progress', lasts(left), 'left', left * A.blockSecs() < 3600 ? 'trouble' : ''), irow('member', who(), 'from', toneOf(sd())), ground() && ground().joined ? irow('incoming', place(ground().joined), 'lands on') : null), all > 0 ? T.meter(left / all * 100, left * A.blockSecs() < 3600 ? 'trouble' : '') : null]; }
          return [rows(o().id ? irow('member', who(), 'seller', toneOf(sd())) : null, p().capacity_min != null ? irow('energy', dry() ? '0W' : range(watts(p().capacity_min), watts(most())), 'on offer', dry() ? 'trouble' : '') : null, per() > 1000 ? irow('energy', watts(per()), 'steps') : null, irow('alpha-matter', rate(), 'a kW a day'), p().duration_min != null ? irow('in-progress', range(lasts(p().duration_min, secs()), lasts(p().duration_max, secs())), 'term') : null, land() && !mineOffer() ? irow('incoming', place(land()), 'lands on') : null, poor() ? irow('alpha-matter', coin(wallet()), 'you have', 'trouble') : null)]; },
        plan: () => { const a = rental(); return a ? ['EXTEND BY ' + A.term(A.more(a, p().duration_max)) + (longer(a) == null ? '' : ' \u00b7 ' + coin(longer(a))), 'you', () => extend(a), spent(a)] : letTo() ? ['ALLOW ' + person(letTo()) + ' TO RENT', 'you', () => A.letRent(id, letTo(), person(letTo()))] : open() && sound() && !mineOffer() ? [planned(), 'you', rent, why()] : null; },
        acts: () => { const a = rental(); return a ? [['SET POWER', () => again(A.setPower(a.id, a, p()))], ['END', () => again(A.end(a.id, a)), 'End rental ' + a.id]] : [['MARKET', () => nav('#energy/market/' + enc1(id))], o().id && !mineOffer() ? ['MESSAGE', () => dm(o().id), 'Message ' + who()] : null]; },
        menu: () => [['AGREEMENTS', () => nav('#energy/market' + (rental() ? '/@' + enc1(rental().id) : '/rented'))], ['MARKET', () => nav('#energy/market/' + enc1(id))]].concat(thing(id).slice(1)),
      };
    }

    const SPECS = { planet: planetSpec, fleet: fleetSpec, struct: structSpec, player: playerSpec, guild: guildSpec, provider: offerSpec };
    function object(id, k) { const kk = (k || '') + '|' + id, spec = (SPECS[card0(id).kind] || plainSpec)(id, () => card0(id), kk); spec.key = kk; return unit(spec); }

    /* ── What a message carries ───────────────────────────────────────────── */
    /* A call-out: its kind is the title, its subject the reading, the caller's own words under it. */
    const PING = { raid_warning: ['attention', 'RAID WARNING', 'trouble'], need_power: ['energy-insufficient', 'NEEDS POWER', 'trouble'], cluster_call: ['computer', 'CLUSTER CALL', 'you'], target: ['range', 'TARGET', 'rival'], status: ['info', 'STATUS', ''] };
    function pingUnit(m) {
      const p = m.ping, def = PING[p.kind] || PING.status, refs = (p.refs || []).filter(r => r && r.id), sid = (p.subject && p.subject.id) || (refs[0] || {}).id || '', more = p.subject && p.subject.id ? 0 : Math.max(0, refs.length - 1);
      const act = () => (!sid ? null : /^(2|9)-/.test(sid) ? ['WATCH', () => watch(sid), 'Watch ' + nameOfThing(sid)] : p.kind === 'cluster_call' ? ['OPEN', () => nav('#cluster/cluster')] : ['OPEN', () => openIt(sid), 'Open ' + nameOfThing(sid)]);
      ask(...refs.map(r => r.id), sid);
      /* What the row has no room for: every other object it names, and two attempts side by side. */
      const tries = Array.isArray(p.comparison) ? p.comparison.filter(Boolean) : [], rest = more ? refs.slice(1) : [];
      const inside = () => [tries.length ? rows(...tries.map(t => irow('computer', PLAYER.test(t.player_id || '') ? person(t.player_id) : up(t.order_name || 'ATTEMPT'), [t.order_name && PLAYER.test(t.player_id || '') ? String(t.order_name) : '', T.lower(up(t.outcome || ''))].filter(Boolean).join(' \u00b7 '), t.outcome === 'confirmed' ? 'you' : t.outcome === 'refused' ? 'trouble' : ''))) : null, ...rest.map(r => put(el('div', 'tel-irow'), icon('link-out', ''), T.fig(nameOfThing(r.id)), verb('OPEN', () => openIt(r.id), { label: 'Open ' + nameOfThing(r.id) })))];
      return unit({ key: m.event_id + '|ping', rows: tries.length || rest.length ? inside : null, kind: 'ping', tone: () => def[2], art: () => icon(def[0], 'tel-art'), name: () => def[1], read: () => [sid ? [nameOfThing(sid) + (more ? ' +' + more : '')] : null, (card0(sid) || {}).raided ? ['UNDER RAID', 'trouble'] : null], verb: act, note: () => (p.note ? el('p', 'tel-body said', K.gramsIn(p.note, { exact: true })) : null), menu: () => (sid ? thing(sid) : []) });
    }
    /* A Cluster call: the proof, whether it still runs, and joining in. */
    function workUnit(m) {
      const w = m.work, k = m.event_id + '|work', st = form(k, { joined: '', busy: false }), e = () => want('work:' + w.object + ':' + w.task + ':' + w.block_start, 20000, () => S.workStatus(w));
      const runs = () => { const x = e(); return !x.v && !x.err ? '' : x.err || !x.v.known ? 'unknown' : x.v.live && Number(x.v.current) === Number(w.block_start) ? 'open' : 'moved'; };
      ask(w.object, w.target);
      const where = () => (w.target ? nameOfThing(w.target) : nameOfThing(w.object)), state = () => (runs() === 'moved' ? 'MOVED ON' : m.self ? 'YOUR CALL' : st.joined || (cluster() === 'IN SYNC' && runs() === 'open' ? 'YOU ARE HASHING IT' : ''));
      const go = async () => { st.busy = true; bump(); try { const r = await S.acceptWork(ctx.guild, ctx.room().room_id, m.event_id, w); st.joined = r && r.already ? 'ALREADY CONTRIBUTING' : 'CONTRIBUTING'; } finally { st.busy = false; bump(); } };
      const can = () => !state() && !m.self;
      return unit({ key: k, event: m.event_id, kind: 'work', tone: () => 'you', art: () => icon('computer', 'tel-art'), name: () => 'CLUSTER CALL', read: () => [[up(w.task) + ' PROOF ON ' + where()], state() ? [state()] : null], verb: () => (can() ? ['CONTRIBUTE', go, 'Hash the ' + w.task + ' proof on ' + where(), st.busy ? 'Joining' : ''] : null),
        rows: () => [rows(irow('computer', up(w.task) + ' PROOF', 'to hash'), irow('fleet-tile', nameOfThing(w.object), 'for'), w.target ? irow('planet', where(), 'on') : null, cluster() ? irow('in-progress', cluster(), 'your Cluster', cluster() === 'BEHIND' ? 'trouble' : '') : null)], plan: () => (can() ? ['HASH THE PROOF ON ' + where(), 'you', go, st.busy ? 'Joining' : ''] : null), acts: () => [['CLUSTER', () => nav('#cluster/cluster')], w.target ? ['WATCH', () => watch(w.target)] : null], menu: () => thing(w.object) });
    }
    /* An old battle's age is said whole: "71 DAYS AGO". */
    const daysAgo = ts => { const d = Math.floor((Date.now() - ts) / 86400000); return d < 1 ? K.agoWords(ts) : d === 1 ? '1 DAY AGO' : d + ' DAYS AGO'; };
    /* A battle in the simulator: a challenge, an open lobby, a result. */
    function simUnit(m) {
      const f = m.sim, k = m.event_id + '|sim', st = form(k, { view: null, busy: false, opened: '', err: '' }), r = f.kind === 'result' ? f.outcome || {} : null, age = Date.now() - Number(m.ts), old = !r && age > SIM_STALE_MS, from = m.player_id || pidOf(m.sender);
      const sd = m.self ? 'you' : side(from), v = r && String(r.verdict || ''), won = v === 'Victory', word0 = r ? (won ? 'WON' : v === 'Draw' ? 'DRAW' : v === 'Forfeit' || r.forfeit === true ? 'FORFEIT' : 'LOST') : '', tone = !r || word0 === 'DRAW' ? '' : sd === 'rival' ? (won ? 'rival' : '') : won ? 'you' : 'trouble';
      const open = async () => { st.busy = true; st.err = ''; OPEN.add(k); bump(); try { st.view = await S.simulation(ctx.guild, ctx.room().room_id, m.thread_root || m.event_id); if (!st.view) st.err = 'The battle did not answer.'; } catch (e) { st.err = say(e); } finally { st.busy = false; bump(); } };
      const roles = () => (st.view && window.ConsoleSimulationRoles ? window.ConsoleSimulationRoles(st.view) : []), WORD = { practice: 'PRACTICE', guest: 'JOIN', watch: 'WATCH' }, role = x => async () => { await S.openSimulation(st.view, x, ctx.alive); st.opened = 'Simulator opened'; bump(); };
      const vs = Array.isArray(f.units) ? f.units.join(' V ') : '';
      return unit({ key: k, kind: 'sim', tone: () => tone, art: () => icon('raid', 'tel-art'), name: () => up(f.name || 'BATTLE'), read: () => (r ? [[word0, tone], r.time ? [String(r.time)] : null, Number.isFinite(Number(r.lost)) ? [K.num(r.lost) + (Number(r.fielded) > 0 ? ' OF ' + K.num(r.fielded) : '') + ' LOST'] : null] : [vs ? [vs] : null, old ? [daysAgo(Number(m.ts))] : age <= SIM_FRESH_MS && f.kind === 'invite' ? ['LOBBY OPEN', 'you'] : [up(f.difficulty || 'BATTLE')]]), verb: () => ['OPEN', open, 'Open ' + (f.name || 'the battle'), st.busy ? 'Reading' : ''],
        rows: () => { const best = ((st.view || {}).ladder || [])[0]; if (!st.view && !st.busy && !st.err) open(); return [rows(vs ? irow('fleet-tile', vs, 'hulls') : null, f.difficulty ? irow('document', up(f.difficulty), 'rules') : null, r && r.time ? irow('in-progress', String(r.time), 'time') : null, best ? irow('stats', person(best.player_id, best.name || best.sender) + ' ' + ((best.outcome && best.outcome.time) || ''), 'best run') : null), st.busy ? T.loading('Reading the battle') : st.err ? T.trouble(st.err, open) : st.view && !roles().length ? el('div', 'note', 'Not open to you.') : null, st.opened ? el('div', 'note', st.opened) : null]; },
        plan: () => { const x = roles()[0]; return x ? [(WORD[x] || up(x)) + ' ' + up(f.name || 'THE BATTLE'), 'you', role(x)] : null; }, acts: () => roles().slice(1).map(x => [WORD[x] || up(x), role(x)]).concat(from && !isMe(from) ? [['MESSAGE', () => dm(from)]] : []), menu: () => [] });
    }
    /* An invitation to a guild: JOIN and DECLINE are the invited player's, WITHDRAW its sender's. An answer that is still
       being carried out is read again every 5 s, and any answer in the conversation reads it again. */
    function inviteUnit(m) {
      const G = window.GuildInvites, id = m.event_id; let heardOf = -1;
      const answers = () => ctx.msgs().filter(x => x && x.invite && x.invite.kind !== 'offer').length;
      const e = () => { const was = memos.get('invite:' + id), going = was && was.v && /^(accepted|stuck)$/.test(was.v.state), n = answers(); if (was && !was.p && n !== heardOf) was.at = 0; heardOf = n; return want('invite:' + id, going ? 5000 : 15000, () => S.inviteState(id)); }, v = () => e().v || null;
      const guildId = () => (v() && v().guild) || (GUILD.test(m.invite.guild || '') ? m.invite.guild : ''), guild = () => up((v() && v().guild_name) || (guildId() && refTitle(card0(guildId()), guildId())) || 'A GUILD');
      const is = s => !!v() && v().state === s, yours = () => is('offered') && !v().mine, mine = () => is('offered') && !!v().mine;
      const run = f => () => Promise.resolve().then(f).then(() => { const x = memos.get('invite:' + id); if (x) x.at = 0; bump(); });
      const join = run(() => G.join(v())), decline = run(() => S.inviteDecline(v().id)), withdraw = run(() => S.inviteWithdraw(v().id)), retry = run(() => S.inviteAdmit(v().guild, { id: v().id }));
      const word = () => { const x = v(); if (!x) return e().err ? (/not known/i.test(say(e().err)) ? 'NOT YOURS' : 'NOT READ') : 'READING'; return { offered: x.mine ? 'WAITING' : up(G.span(x.ends_ms - Date.now())) + ' LEFT', accepted: 'JOINING', stuck: 'STUCK', joined: 'JOINED', declined: 'DECLINED', withdrawn: 'WITHDRAWN', expired: 'EXPIRED' }[x.state] || up(x.state || ''); };
      return unit({ key: id + '|invite', event: id, kind: 'invite', tone: () => (yours() || is('joined') ? 'you' : is('stuck') ? 'trouble' : ''), art: () => icon('guild', 'tel-art'), name: () => 'INVITATION', read: () => [[guild()], [word()]],
        verb: () => (yours() ? ['JOIN', join, 'Join ' + guild()] : mine() ? ['WITHDRAW', withdraw, 'Withdraw the invitation'] : is('stuck') ? ['RETRY', retry, 'Try to let them in again'] : null),
        rows: () => { const x = v(), may = x && G.mayWords(x.rights); return [rows(irow('guild', guild(), 'guild'), x && x.rank != null ? irow('stats', 'RANK ' + x.rank, 'as') : null, x && x.owner ? irow('key', person(x.owner, x.owner_name), 'owner') : null, x && Number(x.members) > 0 ? irow('players', K.num(x.members), 'members') : null, x && x.mine && x.to ? irow('member', person(x.to, x.to_name), 'invited') : null, (is('joined') || is('accepted') || is('stuck')) && x.player ? irow('member', String(x.player), is('joined') ? 'joined as' : 'joins as') : null, is('offered') ? irow('in-progress', up(G.span(x.ends_ms - Date.now())), 'left') : null),
          may ? el('div', 'note', 'May ' + T.lower(may) + '.') : null, is('accepted') ? el('div', 'note', 'Rank and rights come next.') : null, x && x.error ? el('div', 'note trouble', String(x.error)) : null]; },
        plan: () => (yours() ? ['JOIN ' + guild(), 'you', join] : is('stuck') ? ['TRY AGAIN', 'trouble', retry] : null), acts: () => (yours() ? [['DECLINE', decline]] : mine() || (is('stuck') && !v().player) ? [['WITHDRAW', withdraw]] : is('joined') && v().mine && v().player ? [['CHANGE', () => Shell.open(v().player, 'guild'), 'Change their rank and rights']] : []), menu: () => (guildId() ? [['OPEN GUILD', () => Shell.dossier(guildId())]] : []) });
    }

    /* An ask for power, one line: who is short, by how much, and ADD where you may. */
    function askFacts(m) {
      const a = m.power_ask, done = ctx.msgs().some(x => x.power_ask && x.power_ask.kind === 'done' && x.power_ask.ask === m.event_id), st = !done && !m.self && S.powerAskState ? want('askstate', 20000, () => S.powerAskState()).v : null, y = ((st && st.answerable) || []).find(x => x && x.event_id === m.event_id) || null;
      const who = up(whoOf(m)), short = Number(a.short_mw) > 0, amount = watts(short ? a.short_mw : a.need_mw), pid = PLAYER.test(a.player || '') ? a.player : m.player_id || '';
      const add = done || !y ? null : () => Promise.resolve(window.NeedsView && window.NeedsView.addPower ? window.NeedsView.addPower({ kind: 'power_ask', subject: { kind: 'player', id: y.player_id, label: y.name || who }, since_ms: y.at_ms, plan: { label: 'Add power', act: 'feed_player', args: { player_id: y.player_id, substation_id: y.substation_id, need_mw: y.need_mw, short_mw: y.short_mw, add_mw: y.add_mw, ask_event: y.event_id } } }) : A.addPower(y.player_id, y.name || who))
        .then(ok => { if (ok && ctx.alive()) { drop('askstate'); tell('covered', [['covered', 'v'], [who, 'n'], ['with ' + amount, 'v']], 'covered ' + who + ' \u00b7 ' + amount); } });
      return { who, short, amount, pid, done, add, station: a.station };
    }
    const askLine = m => live(m.event_id + '|ask', m.event_id, () => { const f = askFacts(m), n = T.play(f.done ? 'covered' : 'power', [[m.self ? 'YOU' : f.who, 'n', m.self ? 'you' : ''], [m.self ? (f.short ? 'are short' : 'need') : f.short ? 'is short' : 'needs', 'v'], [f.amount, 'o', f.done ? '' : 'trouble'], [f.done ? 'and was covered' : '', 'v'], [hhmm(m.ts), 't']], f.add ? verb('ADD ' + f.amount, f.add, { act: 'add-power', label: 'Add ' + f.amount + ' of power for ' + f.who }) : null); n.dataset.ask = m.event_id; return n; });

    /* ── A rally: a sign-up sheet ───────────────────────────────────────────── */
    function rallyFacts(m) {
      const f = m.ping, raid = f.raid || {}, g = String(ctx.guild || '').split('#')[0], cmd = GUILD.test(g) ? want('cmd:' + g, 15000, () => S.guildCommand(g)).v || null : null, r = ((cmd && cmd.rallies) || []).find(x => x && x.event_id === m.event_id) || null, c = r && r.claim;
      const re = PLANET.test(raid.planet || '') ? want('race:' + raid.planet, 20000, () => S.raidRace(raid.planet)) : null, est = re && re.v && !re.err ? re.v.est_seconds_at_their_rate : null; if (est != null) clockSet(raid.planet, est, re.at);
      return { planet: raid.planet, home: PLANET.test(f.home || '') ? f.home : '', attacker: raid.attacker || '', cmd, r, held: !!c && isMe(c.player), taken: c && !isMe(c.player) ? person(c.player, c.name) : '', total: r && r.tally && Number.isFinite(Number(r.tally.total)) ? Number(r.tally.total) : null,
        names: k => (((r && r.tally && r.tally.keys) || []).find(x => x && x.key === k) || {}).names || [], mine: k => !!r && (Array.isArray(r.my_answers) ? r.my_answers.includes(k) : r.mine === k) };
    }
    function rallySheet(m) {
      const st = form(m.event_id + '|sheet', { confirm: '', busy: '', err: '' }), g = String(ctx.guild || '').split('#')[0], paint = () => node.repaint && node.repaint();
      const frame = f => ({ guildId: g, operator: f.cmd.me.player, sessionKey: f.cmd.signs_as ? f.cmd.session_key : null, eventId: f.r.event_id, roomId: f.r.room_id, frame: f.r.rally });
      async function send(what, call, done) {
        const f = rallyFacts(m); if (!f.r || !f.cmd || !f.cmd.me || st.busy) return;
        st.busy = what; st.err = ''; st.confirm = ''; paint();
        try { const x = await call(frame(f), f); if (!x || x.ok !== true) throw Error('The rally did not answer.'); if (done && ctx.alive()) done(f); } catch (e) { st.err = say(e); }
        st.busy = ''; drop('cmd', 'needs'); bump(); paint();
      }
      const answer = k => send(k, (b, f) => { const x = Object.assign(b, { answer: k, on: !f.mine(k) }); return S.answerRallyAs ? S.answerRallyAs(x) : S.updateRally(Object.assign(x, { action: 'answer' })); });
      const claim = () => send('claim', b => (S.claimRaidAs ? S.claimRaidAs(Object.assign(b, { release: false })) : S.updateRally(Object.assign(b, { action: 'claim', release: false }))), f => tell('claim', [['claimed the counter-raid on', 'v'], [place(f.home), 'o']], 'claimed the counter-raid on ' + T.cased(place(f.home), true)));
      const release = () => send('release', b => (S.claimRaidAs ? S.claimRaidAs(Object.assign(b, { release: true })) : S.updateRally(Object.assign(b, { action: 'claim', release: true }))));
      /* The one way to launch it: while your own planet is under raid it asks first, for your fleet leaves it. */
      function launch(sure) {
        const f = rallyFacts(m), mp = card0(acct().planet_id || (card0(me()) || {}).planet_id || '');
        if (mp && mp.raided && !sure) { st.confirm = 'launch'; return paint(); }
        st.confirm = ''; paint();
        Promise.resolve(window.ObjPages && window.ObjPages.raidTicket ? window.ObjPages.raidTicket(null, f.home) : watch(f.home)).then(ok => { if (ok === true && ctx.alive()) tell('claim', [['launched the counter-raid on', 'v'], [place(f.home), 'o']], 'launched the counter-raid on ' + T.cased(place(f.home), true)); });
      }
      const faces0 = list => put(el('span', 'faces'), ...list.slice(0, 6).map(n => { const fo = C.faceOfName(n), x = face(fo && fo.pid, fo && fo.attrs, 24); x.title = up(n); return x; }), list.length > 6 ? meta('+' + (list.length - 6)) : null);
      const node = live(m.event_id + '|sheet', m.event_id, () => {
        const f = rallyFacts(m), busy = b => { if (st.busy || !f.r) T.off(b.key || b); return b; }, box = el('div', 'tel-card you tel-rally'), sheet = el('div', 'tel-sheet');
        const line = (label, mid, act) => put(sheet, T.fig(label), mid, act || el('span'));
        if (f.attacker) line('RAIDER', put(el('span', 'foe'), face(f.attacker, (card0(f.attacker) || {}).pfp_attrs, 24), T.name(person(f.attacker), side(f.attacker) === 'you' ? 'you' : 'rival')));
        if (f.home) line('COUNTER', put(el('span', 'faces'), f.held ? face(me(), null, 24) : null, T.name(f.held ? 'YOU' : f.taken || place(f.home), f.held ? 'you' : f.taken ? '' : 'rival'), f.taken || f.held ? meta('on ' + place(f.home)) : meta('open')), !f.held && !f.taken && !st.confirm ? busy(verb('CLAIM', () => { st.confirm = 'claim'; paint(); }, { act: 'claim', label: 'Claim the counter-raid on ' + place(f.home) })) : f.held ? busy(verb('RELEASE', release, { act: 'release' })) : null);
        if (f.home) { const l = f.names(':contributing:'); line('HASH', put(faces0(l), l.length && !f.held && !f.taken ? meta('will hash') : null), busy(verb(f.mine(':contributing:') ? 'LEAVE' : 'JOIN', () => answer(':contributing:'), { act: 'hash', label: (f.mine(':contributing:') ? 'Stop hashing' : 'Hash') + ' the proof on ' + place(f.home) }))); }
        const cant = f.names(':cant:'); if (cant.length) line("CAN'T", faces0(cant));
        const foot = el('div', 'foot');
        if (st.confirm === 'claim') put(foot, el('span', 'why trouble', 'Your home opens while your fleet is away.'), busy(key('CLAIM ' + place(f.home), 'you', claim, { act: 'claim-yes' })), verb('CANCEL', () => { st.confirm = ''; paint(); }, { act: 'cancel' }));
        else if (st.confirm === 'launch') put(foot, el('span', 'why trouble', 'Your planet is under raid, and your fleet leaves it.'), busy(key('LAUNCH ANYWAY', 'trouble', () => launch(true), { act: 'launch-yes' })), verb('CANCEL', () => { st.confirm = ''; paint(); }, { act: 'cancel' }));
        else put(foot, f.held ? busy(key('LAUNCH THE RAID ON ' + place(f.home), 'you', () => launch(false), { act: 'launch' })) : null, verb('WATCH', () => watch(f.planet), { act: 'watch', label: 'Watch the raid on ' + place(f.planet) }), f.held ? null : busy(verb(f.mine(':cant:') ? 'I CAN AFTER ALL' : "CAN'T", () => answer(':cant:'), { act: 'cant' })), meta(f.total != null ? f.total + ' answered' : 'Reading\u2026'));
        put(box, put(el('div', 'tel-chip'), icon('attention', 'tel-art'), T.name('RALLY'), put(el('span', 'read tel-fig'), 'DEFEND ' + place(f.planet)), clockEl(f.planet)), put(el('div', 'body'), sheet, foot, st.err ? el('div', 'tel-status trouble', st.err) : null));
        box.dataset.rally = m.event_id; box.setAttribute('role', 'group'); box.setAttribute('aria-label', 'Rally: defend ' + place(f.planet));
        return box;
      });
      node.launch = () => launch(false); node.dataset.kind = 'rally';
      return node;
    }

    /* ── Results: a finished raid, told in a room ───────────────────────────── */
    const raidsE = () => want('raids', 30000, () => (S.raids ? S.raids() : null)), doneRow = r => !!r && PLANET.test(r.planet_id || '') && RAID_DONE.has(r.status) && Number(r.updated_ms) > 0, resultKey = r => [r.planet_id, r.fleet_id || '', r.status, Math.round(Number(r.updated_ms))].join('|');
    const raidRows = async () => { const e = raidsE(); if (e.p) await e.p; const v = (memos.get('raids') || {}).v; return v && Array.isArray(v.raids) ? v.raids.filter(doneRow).sort((a, b) => Number(b.updated_ms) - Number(a.updated_ms)) : null; };
    const raidPlace = r => (r.planet_name && String(r.planet_name).trim() ? up(r.planet_name) : place(r.planet_id)), haul = r => (r.status === 'raidSuccessful' && Number(r.seized_ore) > 0 ? K.alphaWord(Number(r.seized_ore)) + ' ORE' : '');
    function outcome(r) {
      const end = K.raidEnd(r.status), us = s => s === 'you' || s === 'mate', a = us(side(r.attacker)) || ['attacker', 'both'].includes(r.our_side), d = us(side(r.defender)) || ['defender', 'both'].includes(r.our_side);
      if (a !== d) { if (r.status === 'attackerRetreated' && a) return ['WITHDREW', 'trouble']; const won = (end.won === 'raider') === a; return won ? ['WON', 'you'] : ['LOST', 'trouble']; }
      return [end.result, !a && (end.won === 'raider' ? side(r.attacker) : end.won === 'defender' ? side(r.defender) : '') === 'rival' ? 'rival' : ''];
    }
    const resultOf = r => ({ key: resultKey(r), planet: r.planet_id, fleet: r.fleet_id || null, at: Number(r.updated_ms), attacker: r.attacker || null, defender: r.defender || null, name: raidPlace(r), outcome: outcome(r), haul: haul(r), label: 'RAID ON ' + raidPlace(r), frame: { kind: 'status', subject: null, refs: [{ kind: 'raid', id: r.planet_id }].concat(FLEET.test(r.fleet_id || '') ? [{ kind: 'fleet', id: r.fleet_id }] : []), note: '' } });
    const resultParts = r => [['The raid on', 'v'], [r.name, 'o'], [({ WON: 'was won', LOST: 'was lost', WITHDREW: 'was called off' }[r.outcome[0]] || 'is over'), 'v', r.outcome[1]], [r.haul ? '\u00b7 ' + r.haul.replace(/ ORE$/, ' ore') : '', 'v']];
    const sharedHere = r => ctx.msgs().some(x => { const refs = x && x.ping && x.ping.kind === 'status' && Array.isArray(x.ping.refs) ? x.ping.refs : null; if (!refs || !refs.some(f => f && f.kind === 'raid' && f.id === r.planet)) return false; const fl = refs.find(f => f && f.kind === 'fleet'); return (!r.fleet || !fl || fl.id === r.fleet) && Number(x.ts) >= r.at - 60000; });
    async function report(o) {
      const done = await raidRows(); if (!done) return null;
      const yours = r => isMe(r.attacker) || isMe(r.defender);
      if (o && o.latest) { const r = done.find(yours) || done.find(x => x.our_side && x.our_side !== 'none'); return r ? resultOf(r) : null; }
      const no = dismissed(), r = done.find(x => yours(x) && Date.now() - Number(x.updated_ms) <= REPORT_MS && !no.has(resultKey(x)) && !sharedHere(resultOf(x)));
      return r ? resultOf(r) : null;
    }
    async function reportFor(q0) {
      const q = String(q0 == null ? '' : q0).trim().replace(/^@/, ''), low = q.toLowerCase(); if (!q) return report({ latest: true });
      const done = await raidRows(); if (!done) return null;
      if (ANY_ID.test(q)) { const r = done.find(x => [x.planet_id, x.attacker, x.defender, x.fleet_id].includes(q)); return r ? resultOf(r) : null; }
      const names = r => [raidPlace(r), K.placeText(r.planet_id), C.nameFor(r.attacker), C.nameFor(r.defender)].filter(n => n && !ANY_ID.test(String(n))).map(n => String(n).toLowerCase()), r = done.find(x => names(x).includes(low)) || done.find(x => names(x).some(n => n.startsWith(low)));
      return r ? resultOf(r) : null;
    }
    const isResult = m => m.ping.kind === 'status' && Array.isArray(m.ping.refs) && m.ping.refs.some(r => r && r.kind === 'raid' && PLANET.test(r.id || ''));
    function resultUnit(m) {
      const refs = m.ping.refs, pid = refs.find(r => r.kind === 'raid').id, fl = (refs.find(r => r.kind === 'fleet') || {}).id || '', row = () => (((raidsE().v || {}).raids) || []).find(r => doneRow(r) && r.planet_id === pid && (!fl || r.fleet_id === fl) && Number(r.updated_ms) <= (Number(m.ts) || Date.now()) + 600000) || null;
      const where = () => (row() ? raidPlace(row()) : place(pid)), out = () => (row() ? outcome(row()) : ['', '']);
      return unit({ key: m.event_id + '|result', kind: 'report', tone: () => out()[1], art: () => T.planet(pid, 28), name: () => 'RAID ON ' + where(), read: () => (row() ? [out(), haul(row()) ? [haul(row())] : null] : [[raidsE().p ? 'READING' : 'OVER']]), verb: () => ['VIEW', () => watch(pid), 'View ' + where()],
        rows: () => { const r = row(); return [r ? rows(r.attacker ? irow('raid', person(r.attacker), 'raider', toneOf(side(r.attacker))) : null, r.defender ? irow('defend', person(r.defender), 'defender', toneOf(side(r.defender))) : null, haul(r) ? irow('alpha-ore', haul(r).replace(/ ORE$/, ''), 'ore taken') : null, irow('in-progress', K.agoWords(Number(r.updated_ms)), 'ended')) : null]; },
        plan: () => ['VIEW ' + where(), '', () => watch(pid)], acts: () => [['AFTER ACTION', () => nav('#lab/history/raid/' + enc1(pid))]], menu: () => thing(pid) });
    }

    /* ── Ids in words ───────────────────────────────────────────────────────────
       A message that is only ids is said by its readouts, one an id; words with ids in them keep their words, and each
       object new to the last few lines is drawn under them, three at most. */
    const ID_ANY = /(^|[^\w-])((?:1[01]|\d)-\d{1,9})(?![\w-])/g, ONLY = /^(?:(?:1[01]|\d)-\d{1,9}[\s,;\u00b7]*)+$/, HELD = new Set(['0', '1', '2', '4', '5', '9', '10']), KIND = ['GUILD', 'PLAYER', 'PLANET', 'REACTOR', 'SUBSTATION', 'STRUCT', 'ALLOCATION', 'INFUSION', 'ADDRESS', 'FLEET', 'OFFER', 'AGREEMENT'];
    const tried = new Set(), typeOf = id => String(id).split('-')[0];
    /* (An id inside a code section is quoted, not named.) */
    const words = t => window.StructsChatText.said(t);
    const everyId = t => { const out = []; let x; ID_ANY.lastIndex = 0; while ((x = ID_ANY.exec(String(t || '')))) { if (!out.includes(x[2])) out.push(x[2]); ID_ANY.lastIndex = x.index + x[0].length; } return out; };
    const bare = m => !!m && !machine(m) && !m.ping && !m.invite && !m.power_ask && !m.sim && m.kind !== 'emote' && ONLY.test(String(m.body || '').trim());
    const missing = id => (!HELD.has(typeOf(id)) || tried.has(id) ? 'NO DETAIL' : hub.refs.has(id) ? 'NOT FOUND' : 'READING');
    const missUnit = (ids, k) => unit({ key: k + '|' + ids.join(), kind: 'missing', id: ids.length === 1 ? ids[0] : null, swap: () => (ids.length === 1 && card0(ids[0]) ? object(ids[0], k) : null), art: () => icon('unknown', 'tel-art'), name: () => (ids.length === 1 ? (KIND[typeOf(ids[0])] || 'OBJECT') + ' ' + ids[0] : ids.length + ' OBJECTS'), read: () => [[ids.length === 1 ? missing(ids[0]) : 'NO DETAIL'], ids.length > 1 ? [ids.join(' \u00b7 ')] : null], verb: () => ['COPY', () => copy(ids.join(' ')), 'Copy ' + ids.join(', ')] });
    function chips(m) {
      if (!m || machine(m) || m.ping || m.invite || m.power_ask || m.sim) return [];
      if (bare(m)) {
        const ids = everyId(m.body), need = ids.filter(id => HELD.has(typeOf(id)) && !hub.refs.has(id) && !tried.has(id) && !asked.has('r' + id));
        if (need.length) { for (const id of need) asked.add('r' + id); Promise.resolve().then(() => refsFor(need)).catch(() => {}).then(() => { for (const id of need) if (!hub.refs.has(id)) tried.add(id); bump(); ctx.redraw(); }); }
        const none = ids.filter(id => !card0(id) && missing(id) !== 'READING'), fold = none.length > 2;
        return ids.filter(id => !fold || !none.includes(id) || id === none[0]).map(id => (card0(id) ? object(id, m.event_id) : missUnit(fold && id === none[0] ? none : [id], m.event_id)));
      }
      const all = ctx.msgs().filter(x => x && !x.local && !machine(x)), i = all.indexOf(m), above = new Set([ctx.own()]);
      for (let j = i - 1, n = 0; j >= 0 && n < 8 && Math.abs(Number(m.ts) - Number(all[j].ts)) < 900000; j--, n++) for (const id of idsIn(words(all[j].body))) above.add(id);
      return idsIn(words(m.body)).filter(id => !above.has(id) && card0(id)).slice(0, 3).map(id => object(id, m.event_id));
    }

    return {
      chips, bare, askLine, askFacts, rallyFacts, place, person, side, raidOn, cluster, work: workUnit, sim: simUnit, invite: inviteUnit, object,
      ping: m => (m.ping.kind === 'rally' ? rallySheet(m) : isResult(m) ? resultUnit(m) : pingUnit(m)),
      subject: c => object(c.id, 'subject'), report, reportFor, resultParts, dismiss,
    };
  };
})();
