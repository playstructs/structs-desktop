/* Structs Desktop — System ▸ Signals: what the galaxy is saying as it says it, and charts of anything that is kept.
 *
 *   #settings/signals[/<kind>]                          live: raids · ore · power · fleets · moved · builds
 *   #settings/signals/charts[/saved/<name>|/providers/<10-N,…>]
 *
 * One act on the chain sends several signals (a rig switched on is a struct's state, its load, a start block and a last
 * action): those of one player in one moment are one line here, led by the one that says most.
 */
(function () {
  'use strict';
  const K = window.Kit, S = window.ConsoleServices, Shell = window.Shell, Live = window.ConsoleLive, Paint = window.ConsolePaint, P = window.ConsoleParts, X = window.ConsoleEnergy, C = window.ConsoleGuild, Y = window.ConsoleSystem;
  const { scr, chunk, panel, door } = P, { n0, small, many, low, at, button, cut, num, clock, words, err } = X, el = K.el, up = K.up;
  const OBJ = /^\d{1,2}-\d{1,9}$/, PLAYER = /^1-\d{1,9}$/, PLANET = /^2-\d{1,9}$/, ADDRESS = /^structs1[0-9a-z]{20,}$/;

  /* ── Signals in words ── */
  const KINDS = [['raid', 'COMBAT', 'raid'], ['ore', 'ORE', 'mine'], ['build', 'STRUCTS', 'deploy'], ['fleet', 'FLEETS', 'fleet-tile'], ['power', 'POWER', 'transfers'], ['moved', 'SENT', 'outgoing']];
  const KIND = c => (/^(raid_status|block_raid_start|struct_attack|seized|forfeited|struct_health)$/.test(c) ? 'raid' : /ore_mine|ore_refine|^mined$|^refined$|^ore$/.test(c) ? 'ore' : /build_start|^(struct_status|struct_defense_add|struct_defense_remove|shield_change)$/.test(c) ? 'build' : /^fleet/.test(c) ? 'fleet'
    : /^(structsLoad|load|capacity|connectionCapacity|connectionCount|power|fuel|infused|defused)$/.test(c) ? 'power' : /^(sent|received|minted|burned|migrated)$/.test(c) ? 'moved' : 'other');
  /* Health that went up is a struct finished or mended; only health lost is combat. */
  const grew = f => f.category === 'struct_health' && num((f.detail || {}).health) !== null && !none((f.detail || {}).health_old) && Number(f.detail.health) > Number(f.detail.health_old);
  /* Which of the signals of one act says what it was: the lower, the more it says. */
  const RANK = ['raid_status', 'block_raid_start', 'seized', 'forfeited', 'struct_attack', 'struct_health', 'mined', 'refined', 'fleet_arrive', 'fleet_depart', 'sent', 'received', 'minted', 'burned', 'infused', 'defused', 'struct_block_ore_mine_start', 'struct_block_ore_refine_start', 'struct_block_build_start', 'shield_change', 'struct_defense_add', 'struct_defense_remove', 'struct_status', 'ore', 'fuel', 'capacity', 'connectionCapacity', 'connectionCount', 'load', 'structsLoad', 'power', 'player_consensus', 'lastAction'];
  const rank = f => { const i = RANK.indexOf(f.category); return i < 0 ? 29.5 : i; };
  const known = { players: {}, structs: {}, guilds: {}, addresses: {}, denoms: {} };
  const learn = l => { if (l && typeof l === 'object') for (const k of Object.keys(known)) if (l[k] && typeof l[k] === 'object') Object.assign(known[k], l[k]); };
  const none = v => v === null || v === undefined || v === '' || v === 'noPlayer' || v === 'noGuild';
  const tokens = f => String(f.subject || '').split('.');
  const who = f => { const d = f.detail || {}; return [d.player_id, d.owner_id, d.object_id, ...tokens(f)].find(x => PLAYER.test(x || '')) || [d.address, ...tokens(f)].filter(x => ADDRESS.test(x || '')).map(behind).find(x => PLAYER.test(x || '')) || null; };
  const planet = f => { const d = f.detail || {}; return [d.planet_id, ...tokens(f)].find(x => PLANET.test(x || '')) || null; };
  const guildName = id => known.guilds[id] || id;
  const person = id => { const n = P.nameOf(id); return n && n !== id ? n : known.players[id] ? Shell.named(known.players[id], id) : id; };
  const place = id => { const n = K.places.label(id); if (n === id && !K.places.known(id)) K.places.need([id]); return n; };
  /* A planet nobody has named yet is left out of a sentence: its id says nothing there, and the row opens it. */
  const onto = (word, id) => (place(id) === id ? '' : ' ' + word + ' ' + place(id));
  function named(id) {
    id = String(none(id) ? '' : id);
    if (PLAYER.test(id)) return person(id); if (PLANET.test(id)) return place(id); if (/^0-\d+$/.test(id)) return guildName(id);
    if (/^5-\d+$/.test(id) && known.structs[id]) return K.structName(known.structs[id]) || known.structs[id];
    const p = behind(id); if (p) return PLAYER.test(p) ? person(p) : p; return ADDRESS.test(id) ? id.slice(0, 10) + '…' + id.slice(-4) : id;
  }
  /* An address is its player: the backend labels it "Name (1-23)"; an older one called your own "primary", which is no name. */
  function behind(id) { const v = known.addresses[id]; if (!v) return null; const own = (Live.rows() || []).find(r => r.role === 'primary'), m = /\((1-\d+)\)$/.exec(v); return /^primary$/i.test(v) ? (own && own.player_id) || 'you' : m ? (known.players[m[1]] = known.players[m[1]] || v.slice(0, m.index).trim(), m[1]) : v; }
  /* A name as its player spells it; everything else in sentence case. */
  const said = id => (PLAYER.test(String(id)) || ADDRESS.test(String(id)) ? named(id) : low(up(named(id))));
  const denom = dn => { const q = known.denoms[dn]; return (q && (q.display_name || q.base_name)) || (dn === 'ualpha' ? 'Alpha' : String(dn || '').replace(/^uguild\./, 'token of ')); };
  const STATE = v => { const n = Number(v); return n & 32 ? 'destroyed' : n & 4 ? 'on' : n & 2 ? 'off' : 'being built'; };
  const hull = f => { const id = (f.detail || {}).struct_id; const n = id ? named(id) : ''; return n && !/^\d+-\d+$/.test(n) ? low(up(n)) : 'A struct'; };
  const mw = v => K.watts(v).textContent;
  /* What one signal says, as a sentence. */
  function says(f) {
    const d = f.detail || {}, c = f.category, on = planet(f), home = on && who(f) ? person(who(f)) : '', at_ = on ? (home && /^['’]s planet$/i.test(place(on).slice(home.length)) && place(on).toLowerCase().startsWith(home.toLowerCase()) ? ' at home' : onto('on', on)) : '', was = num(d.value_old_p) === null ? d.value_old : d.value_old_p, now = num(d.value_p) === null ? d.value : d.value_p;
    if (c === 'raid_status') return (d.status ? K.raidEnd && !/^(initiated|ongoing|shieldsVulnerable)$/.test(d.status) ? low(K.raidEnd(d.status).result) : 'Raid ' + (d.status === 'initiated' ? 'started' : d.status === 'shieldsVulnerable' ? 'has the shields down' : 'under way') : 'Raid') + at_;
    if (c === 'block_raid_start') return Number(d.block) ? 'Raid proof opened' + at_ : 'Raid over' + at_;
    if (c === 'struct_attack') { const s = Array.isArray(d.eventAttackShotDetail) ? d.eventAttackShotDetail : [], k = s.filter(z => z && z.targetDestroyed).length; return (s.length ? many(s.length, 'shot') : 'Shots') + ' fired' + (k ? ', ' + many(k, 'struct') + ' destroyed' : '') + at_; }
    if (/ore_mine_start$/.test(c)) return (Number(d.block) ? 'Mining started' : 'Mining ended') + at_; if (/ore_refine_start$/.test(c)) return (Number(d.block) ? 'Refining started' : 'Refining ended') + at_;
    if (/build_start$/.test(c)) return (Number(d.block) ? 'Build started' : 'Build ended') + at_;
    if (c === 'struct_status') return hull(f) + ' ' + STATE(d.status) + at_; if (c === 'struct_health') return grew(f) && Number(d.health_old) === 0 ? hull(f) + ' finished' + at_ : hull(f) + ' health ' + n0(d.health) + (none(d.health_old) ? '' : ', was ' + n0(d.health_old)) + at_;
    if (c === 'fleet_depart') return PLANET.test(d.destination || '') ? 'Fleet left' + onto('for', d.destination) : 'Fleet left' + at_; if (c === 'fleet_arrive') return 'Fleet arrived' + at_;
    if (c === 'shield_change') return 'Shield ' + n0(d.planetary_shield) + (none(d.planetary_shield_old) ? '' : ', was ' + n0(d.planetary_shield_old)) + at_;
    if (c === 'struct_defense_add') return hull(f) + ' guards another' + at_; if (c === 'struct_defense_remove') return hull(f) + ' stops guarding' + at_;
    if (d.denom && num(d.amount) !== null) {
      const v = d.denom === 'ualpha' ? K.alpha(num(d.amount_p) !== null ? d.amount_p / 1e6 : Number(d.amount), '', { exact: true }).textContent : d.denom === 'ore' ? n0(d.amount) + ' ore' : K.num(Number(d.amount)) + ' ' + low(up(denom(d.denom)));
      const to = [d.counterparty_player_id, d.counterparty].find(x => !none(x)), verb = { sent: 'Sent ', received: 'Got ', mined: 'Mined ', refined: 'Refined ', minted: 'Minted ', burned: 'Burned ', infused: 'Infused ', defused: 'Took back ', seized: 'Took ', forfeited: 'Lost ', migrated: 'Moved ' }[c] || 'Moved '; return verb + v + (to && c === 'sent' ? ' to ' + said(to) : to && c === 'received' ? ' from ' + said(to) : '') + at_;
    }
    if (c === 'structsLoad' || c === 'load') return (c === 'load' ? 'Load now ' : 'Now draws ') + mw(now) + (none(was) ? '' : ', was ' + mw(was)); if (/apacity$|^power$/.test(c)) return ({ capacity: 'Capacity ', connectionCapacity: 'Power for each player ', power: 'Power ' }[c] || 'Power ') + mw(now) + (none(was) ? '' : ', was ' + mw(was));
    if (c === 'connectionCount') return many(Number(now) || 0, 'player') + ' connected'; if (c === 'ore') return n0(now) + ' ore held'; if (c === 'fuel') return 'Fuel ' + n0(now); if (c === 'lastAction') return 'Acted';
    return low(up(String(c || 'Signal').replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2')));
  }
  /* Yours too when somebody else's act lands on you: sent to one of yours, or on a planet of yours. */
  const touches = a => a.all.some(f => { const c = [(f.detail || {}).counterparty_player_id, (f.detail || {}).counterparty].map(x => (ADDRESS.test(x || '') ? behind(x) : x)); return c.some(x => PLAYER.test(x || '') && P.own(x)); }) || !!(a.planet && (Live.rows() || []).some(r => r.planet_id === a.planet));
  /* The signals of one player in one moment are one act. Newest first in, newest first out. */
  function fold(frames) {
    const out = [], open = new Map();
    for (const f of frames) {
      const p = who(f), t = f.timestamp, key = p || f.subject, a = open.get(key);
      if (a && Math.abs(a.t - t) < 1200 && !(rank(f) < 6 && rank(a.lead) < 6 && f.category === a.lead.category)) { a.all.push(f); if (rank(f) < rank(a.lead)) a.lead = f; continue; }
      const n = { id: key + '@' + t, t, who: p, lead: f, all: [f] }; open.set(key, n); out.push(n);
    }
    for (const a of out) { a.kind = grew(a.lead) ? 'build' : KIND(a.lead.category); a.planet = planet(a.lead) || a.all.map(planet).find(Boolean) || null; a.block = a.all.map(f => num((f.detail || {}).block_height)).find(v => v) || null; a.mine = !!(a.who && P.own(a.who)) || touches(a); }
    return out.filter(a => a.lead.category !== 'block');
  }
  window.StreamWords = { says, fold, learn };

  const MAX = 2000, SPAN = 900000, BINS = 30, PER = 60;
  function live(ctx, rest) {
    const st = { rows: [], held: [], paused: false, kind: KINDS.some(k => k[0] === rest[0]) ? rest[0] : null, side: 'all', pick: null, page: 0, loaded: false, err: null, acts: [] };
    const root = el('div', 'cm ar eg gl sy'), main = chunk('eg-mainc', true), side = chunk('gl-side'), top = scr('sy-lanes sy-sig5'), L = scr('gl-list gl-grow'), R = scr('gl-list'), O = scr('gl-list');
    main.append(top, L); side.append(R, O); root.append(panel('ar-main', main, side)); ctx.host.append(root);
    const paintRows = () => { st.acts = fold(st.rows); };
    const all = () => st.acts.filter(a => (st.side === 'all' ? true : st.side === 'mine' ? a.mine : !a.mine)), shown = () => all().filter(a => (st.kind ? a.kind === st.kind : a.kind !== 'other'));
    const flip = () => { st.paused = !st.paused; st.at = Date.now(); if (!st.paused) { st.rows = st.held.concat(st.rows).slice(0, MAX); st.held = []; paintRows(); } paint(); };
    function drawTop() {
      const A = all(), now = st.paused ? st.at : Date.now(), oldest = st.rows.length ? st.rows[st.rows.length - 1].timestamp : now, from = Math.max(now - SPAN, Math.min(oldest, now - 60000)), w = (now - from) / BINS, box = el('div', 'sy-lbox'), end = el('span', 'sy-end');
      const deaf = st.err || Live.stale('roster'), unread = !st.loaded || (st.err && !st.rows.length);
      end.append(small(st.paused ? 'Paused' + (st.held.length ? ', ' + many(fold(st.held).length, 'act') + ' behind' : '') : deaf ? 'Not answering' : unread ? 'Reading' : 'Live', st.paused || deaf ? 'warning' : unread ? 'hint' : 'primary'), at(K.link(st.paused ? 'RESUME' : 'PAUSE', flip), 'pause'));
      const hd = el('div', 'sui-screen-info fr-hd'); hd.append(C.seg([['all', 'EVERYONE'], ['mine', 'YOURS'], ['others', 'OTHERS']], st.side, v => { st.side = v; st.page = 0; paint(); }, 'side '), K.sp(), end);
      for (const [id, name, ic] of KINDS) {
        const L_ = A.filter(a => a.kind === id && a.t >= from), bins = Array(BINS).fill(0); for (const a of L_) bins[Math.min(BINS - 1, Math.floor((a.t - from) / w))]++; const mx = Math.max(1, ...bins), on = st.kind === id;
        const x = at(door('sy-lane' + (on ? ' wr-on' : ''), name + ', ' + n0(L_.length), () => { st.kind = on ? null : id; st.page = 0; try { history.replaceState(history.state, '', '#settings/signals' + (st.kind ? '/' + st.kind : '')); } catch (e) { /* the list still draws */ } paint(); }), 'kind ' + id), track = el('span', 'sy-track'); x.setAttribute('aria-pressed', String(on));
        bins.forEach((n, i) => { const c = el('i'), b = el('b', id === 'raid' ? 'sy-war' : ''); b.style.height = n ? Math.max(14, n / mx * 100) + '%' : '0'; c.title = clock(from + i * w) + ': ' + n0(n); c.append(b); track.append(c); });
        x.append(K.ic(ic, 'sm', on ? 'accent-primary' : 'text-hint'), K.L(name), track, P.figure(el('span', 'fr-n' + (L_.length ? '' : ' sui-text-hint')), unread ? '—' : n0(L_.length)), small('', 'hint')); box.append(x);
      }
      const ax = el('div', 'sy-axis'), mins = Math.round((now - from) / 60000); ax.append(small(unread ? '' : many(Math.max(1, mins), 'minute') + ' ago', 'hint'), small('Now', 'hint')); X.swap(top, hd, box, ax);
    }
    function drawList() {
      const A = shown(), body = el('div', 'gl-body jb-body'), pages = Math.max(1, Math.ceil(A.length / PER)); st.page = Math.min(st.page, pages - 1);
      if (!st.loaded) return X.swap(L, C.headline('ACTS'), K.empty('READING'));
      for (const a of A.slice(st.page * PER, (st.page + 1) * PER)) {
        const n = a.who ? person(a.who) : named(tokens(a.lead).find(x => OBJ.test(x)) || ''), x = at(door('sy-act' + (a === st.pick || (st.pick && a.id === st.pick.id) ? ' wr-on' : ''), (n || 'Signal') + ', ' + says(a.lead), () => { st.pick = st.pick && st.pick.id === a.id ? null : a; paint(); }), 'act ' + a.id);
        x.append(small(clock(a.t), 'hint'), K.ic((KINDS.find(k => k[0] === a.kind) || [0, 0, 'detected'])[2], 'sm', a.kind === 'raid' ? 'accent-destructive' : 'text-hint'), a.who ? C.pface(a.who, 24) : el('span'), cut(K.L(up(n || '—'), a.mine ? 'primary' : '')), cut(small(says(a.lead)))); body.append(x);
      }
      if (!A.length) body.append(K.empty(st.err ? 'NOT READ' : 'NOTHING HEARD YET'));
      let pager = null; if (pages > 1) { pager = el('div', 'gl-pager'); const b = at(button('NEWER', 'secondary', () => { st.page--; paint(); }), 'newer'), o = at(button('OLDER', 'secondary', () => { st.page++; paint(); }), 'older'); if (!st.page) K.disable(b, true); if (st.page >= pages - 1) K.disable(o, true); pager.append(small(n0(st.page * PER + 1) + ' to ' + n0(Math.min(A.length, (st.page + 1) * PER)) + ' of ' + n0(A.length), 'hint'), K.sp(), b, o); }
      X.swap(L, C.headline(st.kind ? KINDS.find(k => k[0] === st.kind)[1] : 'ACTS', st.err ? st.err : null), body, pager);
      P.learn(A.slice(st.page * PER, (st.page + 1) * PER).map(a => a.who).filter(Boolean), soon);
    }
    /* Raids anywhere: the ones under way, the ones with most ore first; then how the last ones ended. */
    function drawRaids() {
      const v = Live.state.raids.v, body = el('div', 'gl-body jb-body'), F = Live.fights(), ore = id => { const f = F.find(q => q.planet === id); return f ? f.ore : null; };
      if (!v || !Array.isArray(v.raids)) return X.swap(R, C.headline('RAIDS'), Live.state.raids.err ? K.empty('NOT READ') : K.empty('READING'));
      const on = v.raids.filter(q => q.live && !q.stale).sort((a, b) => (ore(b.planet_id) || 0) - (ore(a.planet_id) || 0)), done = v.raids.filter(q => !q.live).sort((a, b) => b.updated_ms - a.updated_ms), row = (q, now) => {
        const x = at(door('sy-dev', person(q.attacker) + ' raids ' + place(q.planet_id), () => (now && q.our_side !== 'none' ? Shell.go('#war/fights/' + q.planet_id) : Shell.open(q.planet_id))), 'raid ' + q.planet_id + q.updated_ms), end = K.raidEnd ? K.raidEnd(q.status) : null, got = num(q.seized_ore), o = now ? ore(q.planet_id) : got || null;
        x.append(C.pface(q.attacker, 28), words(cut(K.L(up(person(q.attacker)), P.own(q.attacker) ? 'primary' : q.our_side === 'defender' ? 'destructive' : '')), (w => { w.classList.add('wr-two'); return w; })(small((now ? 'Raids ' + place(q.planet_id) : low((end && end.result) || q.status) + ', ' + K.ago(q.updated_ms).toLowerCase() + ' ago') + (o === null ? '' : ', ' + n0(o) + (now ? 'g ore at stake' : 'g ore taken')), now && q.our_side === 'defender' ? 'destructive' : 'hint'))));
        return x;
      };
      for (const q of on) body.append(row(q, true)); if (!on.length) body.append((n => { n.classList.add('sy-pad'); return n; })(small('Nobody is raiding', 'hint')));
      if (done.length) { body.append(C.headline('LAST TO END')); for (const q of done.slice(0, 12)) body.append(row(q, false)); }
      P.learn([...on, ...done.slice(0, 12)].flatMap(q => [q.attacker]).filter(x => PLAYER.test(x || '')), soon); X.swap(R, C.headline('RAIDS NOW', n0(on.length)), body);
    }
    /* The act picked, signal by signal. */
    function drawOne() {
      const a = st.pick; if (!a) return X.swap(O, C.headline('TELL ME'), (() => { const b = el('div', 'gl-body jb-body'); b.append(C.way('alerts', 'alert', 'ALERTS', 'What reaches you, and how', () => Shell.go('#settings/settings/alerts')), C.way('charts', 'detected', 'CHARTS', 'Anything that is kept', () => Shell.go('#settings/signals/charts')), C.way('log', 'copy', 'HISTORY', 'What happened to you', () => Shell.go('#lab/history'))); return b; })());
      const body = el('div', 'gl-body jb-body'), f = el('div', 'od-foot'), n = a.who ? person(a.who) : 'Signal', hd = el('div', 'sy-ohd'); if (a.who) hd.append(C.pface(a.who, 32)); hd.append(words(cut(K.L(up(n), a.mine ? 'primary' : '')), small(clock(a.t) + (a.block ? ', block ' + n0(a.block) : ''), 'hint'))); body.append(hd);
      for (const q of a.all.slice().sort((x, y) => rank(x) - rank(y))) { const l = el('div', 'od-line sy-pad'); l.append(small(says(q))); body.append(l); }
      if (a.who) f.append(at(button('PLAYER', 'secondary', () => Shell.open(a.who)), 'open')); if (a.planet) f.append(at(button('PLANET', 'secondary', () => Shell.open(a.planet)), 'planet'), at(button('MAP', 'secondary', () => Shell.map(a.planet)), 'map'));
      const c = at(button('COPY', 'secondary', async () => { let t = 'COPIED'; try { await navigator.clipboard.writeText(JSON.stringify(a.all, null, 1)); } catch (e) { t = 'NOT COPIED'; } c.replaceChildren(t); }), 'copy'); f.append(c); X.swap(O, C.headline('THIS ONE', many(a.all.length, 'signal')), body, f);
    }
    /* What was picked stays only while the list still holds it. */
    const paint = () => { if (!ctx.alive()) return; if (st.pick) { const id = st.pick.id; st.pick = shown().find(a => a.id === id) || null; } O.classList.toggle('sy-onpick', !!st.pick); drawTop(); drawList(); drawOne(); };
    let t = null; const soon = () => { if (!t) t = setTimeout(() => { t = null; if (ctx.alive()) { paintRows(); paint(); drawRaids(); } }, 700); };
    ctx.cleanup(() => clearTimeout(t));
    const hear = (name, fn) => { const ev = window.__TAURI__ && window.__TAURI__.event; if (!ev || !ev.listen) return; let off = null, dead = false; Promise.resolve(ev.listen(name, e => { if (ctx.alive()) fn(e.payload); })).then(u => { off = u; if (dead && u) u(); }).catch(() => {}); ctx.cleanup(() => { dead = true; if (off) off(); }); };
    const read = () => S.grassRecent(MAX).then(v => {
      if (!ctx.alive()) return; learn(v && v.lookups); const key = f => f.timestamp + '|' + f.category + '|' + f.subject, seen = new Set(st.rows.map(key));
      st.rows = st.rows.concat(((v && v.events) || []).filter(f => f && !seen.has(key(f)))).sort((a, b) => b.timestamp - a.timestamp).slice(0, MAX); st.loaded = true; st.err = null; paintRows(); paint();
    }, e => { if (ctx.alive()) { st.loaded = true; st.err = err(e); paint(); } });
    hear('grass-event', f => { if (!f || typeof f !== 'object') return; const q = st.paused ? st.held : st.rows; q.unshift(f); if (q.length > MAX) q.pop(); soon(); }); hear('grass-lookups', l => { learn(l); soon(); });
    ctx.refresh = () => { read(); Live.poke('raids'); }; const every = setInterval(() => { if (!ctx.alive()) return; if (st.err) read(); if (!st.paused) drawTop(); }, 10000); ctx.cleanup(() => clearInterval(every));
    ctx.cleanup(Live.watch(() => { if (ctx.alive()) drawRaids(); }));
    drawRaids(); drawOne(); read();
  }

  /* ── Charts ── */
  const WINDOWS = [[86400, '24 H'], [604800, '7 D'], [2592000, '30 D']], FROM = [['galaxy', 'EVERYONE'], ['guild', 'YOUR GUILD'], ['armada', 'YOUR ARMADA'], ['me', 'YOU'], ['player', 'ONE PLAYER']], UNIT = { ore: 'ore', rate: 'a kW a day', ratio: 'a token', pct: '%' };
  const fin = v => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));
  const figure = (v, u) => (!fin(v) ? '—' : u === 'power' || u === 'mw' ? K.watts(v).textContent : u === 'alpha' || u === 'rate' || u === 'ratio' ? K.alpha(Number(v), '', { exact: Math.abs(Number(v)) < 1 }).textContent : Number(v) % 1 && Math.abs(v) < 100 ? Number(v).toFixed(2) : K.num(Number(v)));
  const ask = { from: 'armada', metric: 'ore_mined', window: 604800, mode: 'line', player: '', name: null };
  async function readSeries(list, w) { const v = await S.chartSeries(list, w); if (!v || !Array.isArray(v.series) || v.series.length !== list.length) throw Error('The chart that came back is not the one asked for'); return v; }
  /* One series, with its scale at the left and the reading under the pointer. A bin with no sample draws nothing. */
  function plot(ctx, s, v, mode, tall) {
    const cv = el('canvas', 'sy-plot' + (tall ? ' sy-big' : '')), V = (s.values || []).map(x => (fin(x) ? Number(x) : null)), G = V.filter(x => x !== null), lo0 = Math.min(...G), hi = Math.max(...G), lo = mode === 'bars' || lo0 < 0 || lo0 < hi * .5 ? Math.min(0, lo0) : lo0 - (hi - lo0) * .15, L = 64; let over = null;
    const stage = Paint.stage(cv, (x, w, h) => {
      const H = h - 16, W = w - L - 4, Y_ = q => Math.round(6 + (H - 10) * (1 - (q - lo) / Math.max(1e-9, hi - lo))), X_ = i => L + i / Math.max(1, V.length) * W; x.font = '8px DirectiveZero'; x.textBaseline = 'middle';
      for (const q of hi > lo ? [hi, (hi + lo) / 2, lo] : [hi]) { x.fillStyle = Paint.colour('border-subtle'); x.fillRect(L, Y_(q), W, 1); x.fillStyle = Paint.colour('text-hint'); const t = figure(q, s.unit); x.fillText(t, L - 6 - x.measureText(t).width, Y_(q)); }
      if (mode === 'bars') { const n = Math.min(60, V.length), per = V.length / n; x.fillStyle = Paint.colour('accent-primary'); for (let i = 0; i < n; i++) { const p = V.slice(Math.floor(i * per), Math.max(Math.floor(i * per) + 1, Math.floor((i + 1) * per))).filter(q => q !== null); if (!p.length) continue; const q = p[p.length - 1], a = L + i / n * W; x.fillRect(Math.round(a), Y_(q), Math.max(1, Math.floor(W / n) - 2), Math.max(1, H - 4 - Y_(q))); } }
      else { x.strokeStyle = Paint.colour('accent-primary'); x.lineWidth = 2; x.beginPath(); let up_ = false; V.forEach((q, i) => { if (q === null) { up_ = false; return; } if (!up_) x.moveTo(X_(i), Y_(q)); else x.lineTo(X_(i), Y_(q)); x.lineTo(X_(i + 1), Y_(q)); up_ = true; }); x.stroke(); }
      const day = ms => { const d = new Date(ms); return v.end_ms - v.start_ms <= 90000000 ? clock(ms) : d.getDate() + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()]; }; x.fillStyle = Paint.colour('text-hint'); x.fillText(day(v.start_ms), L, h - 6); x.fillText('Now', L + W - x.measureText('Now').width, h - 6);
      if (over !== null) { const i = Math.max(0, Math.min(V.length - 1, Math.floor((over - L) / W * V.length))), t = v.start_ms + i * (v.end_ms - v.start_ms) / V.length, w_ = day(t) + (v.end_ms - v.start_ms > 90000000 ? ' ' + clock(t) : '') + ': ' + (V[i] === null ? 'not recorded' : figure(V[i], s.unit)); x.fillStyle = Paint.colour('text-body'); x.fillRect(Math.round(X_(i)), 4, 1, H - 8); const m = x.measureText(w_).width; x.fillText(w_, Math.min(L + W - m, Math.max(L, X_(i) + 6)), h - 6); }
    });
    cv.setAttribute('role', 'img'); cv.setAttribute('aria-label', (s.label || s.metric) + ', from ' + figure(lo0, s.unit) + ' to ' + figure(hi, s.unit)); cv.addEventListener('pointermove', e => { const b = cv.getBoundingClientRect(); over = (e.clientX - b.left) * (cv.clientWidth / b.width); stage.draw(); }); cv.addEventListener('pointerleave', () => { over = null; stage.draw(); });
    return cv;
  }
  const title = s => up(String(s.label || s.metric || 'Series').split(' · ')[0].replace(/_/g, ' '));
  function series(ctx, s, v, mode, tall) {
    if (!s || s.error) { const x = el('div', 'eg-none'); x.append(K.L('NOT READ', 'warning'), small((s && s.error) || 'Series unavailable', 'hint')); return [C.headline(s ? title(s) : 'SERIES'), x]; }
    const G = (s.values || []).filter(fin).map(Number); if (!G.length) return [C.headline(title(s)), K.empty('NOTHING RECORDED IN THIS TIME')];
    const last = fin(s.last) ? s.last : G[G.length - 1], row = el('div', 'sy-now'), f = (q, w, big) => { const x = el('span', 'od-fig'); x.append(P.figure(el('span', big ? 'cm-big' : 'fr-n'), figure(q, s.unit)), small(w, 'hint')); return x; };
    row.append(f(last, 'Now' + (UNIT[s.unit] && s.unit !== 'pct' ? ', ' + UNIT[s.unit] : ''), true), f(Math.max(...G), 'Most'), f(Math.min(...G), 'Least')); return [C.headline(title(s), many(Number(s.samples_in_window) || G.length, 'reading')), row, plot(ctx, s, v, mode, tall)];
  }
  function charts(ctx, rest) {
    const root = el('div', 'cm ar eg gl sy'), main = chunk('eg-mainc', true), side = chunk('gl-side'), M = scr('gl-list gl-grow sy-chartp'), Q = scr('gl-list'), V = scr('gl-list'); main.append(M); side.append(Q, V); root.append(panel('ar-main', main, side)); ctx.host.append(root);
    const st = { cat: null, saved: null, me: null, err: null, res: null, bad: null, note: null, run: 0, show: null }; let field = null;
    const many_ = rest[0] === 'providers' ? String(rest[1] || '').split(',').filter(id => /^10-\d{1,9}$/.test(id)).slice(0, 8) : null, want = rest[0] === 'saved' ? rest.slice(1).join('/') : null;
    const src = () => (ask.from === 'player' ? 'activity' : 'ledger'), metrics = () => (((st.cat && st.cat.sources) || []).find(x => x.source === src()) || {}).metrics || [];
    const subject = () => (ask.from === 'player' ? (PLAYER.test(ask.player) ? ask.player : null) : ask.from === 'guild' ? (st.me && st.me.guild_id ? 'guild:' + st.me.guild_id : null) : ask.from);
    async function draw() {
      const n = ++st.run; st.res = null; st.bad = null; let list, w = ask.window, mode = ask.mode;
      if (st.show) { const p = st.show.params || {}; try { list = JSON.parse(p.series || '[]'); } catch (e) { list = []; } if (!Array.isArray(list) || !list.length) { st.bad = p.template ? 'A built-in chart of the old screen' : 'This chart has no series'; return paint(); } list = list.slice(0, 8).map(s => ({ source: s.source, metric: s.metric, subject: s.subject == null ? null : s.subject })); w = Math.max(60, Math.min(2592000, Number(p.window) || 86400)); mode = p.mode === 'bars' ? 'bars' : 'line'; }
      else if (many_ && many_.length) { list = many_.map(id => ({ source: 'provider', metric: 'rate', subject: id })); w = 604800; }
      else { if (!metrics().some(m => m.metric === ask.metric)) ask.metric = metrics().length ? metrics()[0].metric : ''; if (!ask.metric || !subject()) { st.bad = ask.from === 'guild' ? 'You are in no guild' : ask.from === 'player' ? 'Name a player, like 1-194' : 'Nothing to measure'; return paint(); } list = [{ source: src(), metric: ask.metric, subject: subject() }]; }
      paint(); try { const v = await readSeries(list, w); if (n !== st.run || !ctx.alive()) return; st.res = { v, mode, list }; } catch (e) { if (n !== st.run || !ctx.alive()) return; st.bad = err(e); } paint();
    }
    const set = (k, v) => { ask[k] = v; st.show = null; st.note = null; if (many_) many_.length = 0; try { history.replaceState(history.state, '', '#settings/signals/charts'); } catch (e) { /* the chart still draws */ } draw(); };
    function paint() {
      if (!st.show && !(many_ && many_.length)) { const bar = el('div', 'sy-pick'); bar.append(C.seg(WINDOWS.map(([w, l]) => [w, l]), ask.window, v => set('window', v), 'win '), K.sp(), C.seg([['line', 'LINE'], ['bars', 'BARS']], ask.mode, v => set('mode', v), 'mode ')); const name = FROM.find(f => f[0] === ask.from); M.replaceChildren(bar, ...(st.res ? series(ctx, st.res.v.series[0], st.res.v, st.res.mode, true) : [C.headline(name ? name[1] : ''), st.bad ? K.empty(up(st.bad)) : K.empty('READING')])); }
      else { const hd = el('div', 'sui-screen-info fr-hd'); hd.append(at(K.link('BACK', () => (many_ && many_.length ? Shell.go('#energy/market') : set('window', ask.window)), ''), 'back'), K.sp(), small(st.show ? st.show.name + about() : 'Offer rates, 7 days', 'hint')); const b = el('div', 'gl-body jb-body sy-stack'); if (st.res) st.res.v.series.forEach((s, i) => { if (many_ && many_.length) s = Object.assign({}, s, { label: 'Offer ' + (s.subject || many_[i]) }); const d = el('div', 'sy-one-s'); d.append(...series(ctx, s, st.res.v, st.res.mode, st.res.v.series.length === 1)); b.append(d); }); else b.append(K.empty(st.bad ? up(st.bad) : 'READING')); M.replaceChildren(hd, b); }
      drawAsk(); drawSaved();
    }
    /* Whose a saved chart is, and over what time. */
    function about() {
      const p = st.show.params || {}; let q = []; try { q = JSON.parse(p.series || '[]'); } catch (e) { q = []; }
      const who = [...new Set((Array.isArray(q) ? q : []).map(s => (s && s.subject ? String(s.subject) : '')).filter(Boolean))].map(s => (FROM.some(f => f[0] === s) ? low((FROM.find(f => f[0] === s))[1]) : s.startsWith('guild:') ? (st.me && s.slice(6) === st.me.guild_id ? 'Your guild' : Shell.named(s.slice(6), s.slice(6))) : Shell.named(s, s))), w = Number(p.window) || 86400;
      return (who.length ? ', ' + who.slice(0, 2).join(' and ') + (who.length > 2 ? ' and ' + (who.length - 2) + ' more' : '') : '') + ', ' + (w >= 172800 ? many(Math.round(w / 86400), 'day') : many(Math.round(w / 3600), 'hour'));
    }
    function drawAsk() {
      const body = el('div', 'gl-body jb-body'); if (!st.cat) return X.swap(Q, C.headline('SHOW'), st.err ? K.empty('NOT READ') : K.empty('READING'));
      const opt = (key, on, text, act) => { const x = at(door('sy-opt' + (on ? ' wr-on' : ''), text, act), key); x.setAttribute('aria-pressed', String(on)); x.append(cut(small(text, on ? 'primary' : ''))); return x; };
      for (const [id, t] of FROM) body.append(opt('from ' + id, !st.show && ask.from === id, low(t), () => set('from', id)));
      if (ask.from === 'player') { const i = K.input('Player ID', '1-194', ask.player, v => { ask.player = v.trim(); }); i.field.addEventListener('change', () => set('player', i.field.value.trim())); i.classList.add('sy-pad'); body.append(i); }
      body.append(C.headline('MEASURE')); for (const m of metrics()) body.append(opt('metric ' + m.metric, !st.show && ask.metric === m.metric, low(up(m.label || m.metric).replace(/_/g, ' ')), () => set('metric', m.metric))); if (!metrics().length) body.append(K.empty('NOTHING KEPT'));
      X.swap(Q, C.headline('SHOW'), body);
    }
    async function save() { const n = field ? field.value.trim() : ''; if (!n) { st.note = ['Name it first', 'warning']; return drawSaved(); } if (!st.res || st.show) return; try { const before = (st.saved || []).find(x => x.name === n) || null; await S.changeSavedChart({ action: 'save', name: n, before, params: { series: JSON.stringify(st.res.list), window: String(ask.window), mode: ask.mode, scale: 'linear', index: '0', name: n } }, () => ctx.alive()); field = null; st.note = ['Saved', 'primary']; st.saved = await S.savedCharts(); } catch (e) { st.note = [err(e), 'destructive']; } if (ctx.alive()) drawSaved(); }
    const drop = x => Shell.ticket({ title: 'Delete chart', rows: [['chart', x.name]], verb: 'DELETE', tone: 'destructive', sign: () => S.changeSavedChart({ action: 'delete', name: x.name, before: x }, () => true).then(() => ({ message: 'Deleted' })) }).then(async y => { if (!y || !ctx.alive()) return; st.saved = await S.savedCharts().catch(() => st.saved); if (st.show && st.show.name === x.name) set('window', ask.window); else drawSaved(); });
    function open(x) { st.show = x; st.note = null; try { history.replaceState(history.state, '', '#settings/signals/charts/saved/' + encodeURIComponent(x.name)); } catch (e) { /* the chart still draws */ } draw(); }
    function drawSaved() {
      const body = el('div', 'gl-body jb-body'), f = el('div', 'od-foot'), typed = field ? field.value : '';
      if (!Array.isArray(st.saved)) body.append(K.empty(st.saved === null ? 'READING' : 'NOT READ')); else if (!st.saved.length) body.append(K.empty('NONE SAVED')); else for (const x of st.saved) { const w = el('div', 'sy-keep' + (st.show && st.show.name === x.name ? ' wr-on' : '')), a = at(door('sy-opt', x.name, () => open(x)), 'saved ' + x.name); a.append(cut(small(x.name))); w.append(a, at(K.link('DELETE', () => drop(x), 'destructive'), 'drop ' + x.name)); body.append(w); }
      const i = K.input('Chart name', 'Name', typed); field = i.field; const b = at(button('SAVE THIS', 'primary', save), 'save'); if (!st.res || st.show) K.disable(b, true); i.classList.add('sy-name'); f.append(i, b); X.swap(V, C.headline('SAVED', Array.isArray(st.saved) ? n0(st.saved.length) : null), body, st.note ? (n => { n.classList.add('sy-pad'); return n; })(small(st.note[0], st.note[1])) : null, st.show ? null : f);
    }
    ctx.refresh = () => { load(); };
    async function load() {
      const [cat, saved, me] = await Promise.all([S.chartCatalog().catch(e => { st.err = err(e); return null; }), S.savedCharts().catch(() => undefined), S.accountContext().catch(() => null)]); if (!ctx.alive()) return; Object.assign(st, { cat, saved: saved === undefined ? undefined : saved, me });
      if (want && !st.show) { st.show = (Array.isArray(saved) ? saved : []).find(x => x.name === want) || null; if (!st.show) st.note = ['No chart named ' + want, 'warning']; } if (!cat && !(many_ && many_.length)) { st.bad = st.err || 'Charts unavailable'; return paint(); } draw();
    }
    paint(); load();
  }
  Y.views.signals = (ctx, rest) => {
    (rest[0] === 'charts' ? charts : live)(ctx, rest[0] === 'charts' ? rest.slice(1) : rest);
  };
})();
