/* Structs Desktop — Guild ▸ Members: who is in the guild, who among them needs something, and what your rank lets you do
 * about it: let people in, invite, set ranks, remove.
 *
 *   #guild/members[/<0-N>]                      everybody; the ones without power first
 *   #guild/members[/<0-N>]/station/<4-N>        the ones on one station
 *   #guild/members[/<0-N>]/raid-unread          the ones whose raid state is not read
 *   #guild/members[/<0-N>]/invite[/<1-N>] · admit[/<1-N>] · invited · ranks · rank
 */
(function () {
  'use strict';
  const K = window.Kit, S = window.ConsoleServices, Shell = window.Shell, P = window.ConsoleParts, X = window.ConsoleEnergy, A = window.GuildActs, C = window.ConsoleGuild, I = window.GuildInvites;
  const { chunk, scr, panel, door } = P, { n0, small, many, lap, go, at, button, cut, num, facts, mw } = X, el = K.el, up = K.up;
  const SIDE = ['invite', 'admit', 'invited', 'ranks', 'rank'], PAGE = 100, state = new Map(), STN = /^4-\d{1,9}$/;
  const settled = (r, n) => ({ v: r.data[n].v, e: r.data[n].err ? Error(r.data[n].err) : null });
  const SORT = {
    name: m => String(m.name || m.player_id).toLowerCase(), rank: m => (m.rank === null || m.rank === undefined ? 1e9 : Number(m.rank)), spare: m => (num(m.headroom_mw) === null ? 1e18 : -m.headroom_mw),
    ore: m => { const o = A.oreHeld(m.player_id); return o && o.v !== null && o.v !== undefined ? -o.v : 1e18; }, quiet: m => (num(m.quiet_secs) !== null ? -m.quiet_secs : num(m.quiet_blocks) === null ? 1e18 : -m.quiet_blocks),
  };

  C.views.members = function members(ctx, rest0) {
    const { gid, rest } = C.about(rest0), r = C.of(gid), mode = SIDE.includes(rest[0]) ? rest[0] : null, station = rest[0] === 'station' && STN.test(rest[1] || '') ? rest[1] : null, unread = rest[0] === 'raid-unread';
    const base = '#guild/members' + (gid ? '/' + gid : ''), key = (gid || 'mine') + '/' + (station || (unread ? 'unread' : '')), st = state.get(key) || { q: '', f: 'all', sort: 'rank', dir: 1, page: 0, picked: new Set() }; state.set(key, st);
    const R = { sub: 'members', gid, rest, page: 'members', keep: ['invite', 'admit', 'ranks'].includes(mode) ? '/' + mode : '' };
    const left = chunk('eg-mainc', true), right = chunk('eg-actc gl-acts'), top = scr('gl-top'), need = scr('gl-need'), main = scr('gl-list gl-grow'), side = scr('gl-side_'), root = el('div', 'cm ar eg gl');
    left.append(top, need, main); right.append(side); root.append(panel('ar-main', left, right)); ctx.host.append(root);
    const hd = el('div', 'sui-screen-info fr-hd'), find = K.entry('Find a member by name or id', 'FIND', st.q, v => { st.q = v.trim(); st.page = 0; sig.list = ''; list(); }), body = el('div', 'jb-body gl-body'), pager = el('div', 'gl-pager'); find.classList.add('gl-find'); main.append(hd, body, pager);
    let sig = {};
    const reload = ctx.refresh = X.after(ctx, [], () => { for (const n of ['over', 'members', 'waiting', 'invites']) r.get(n, true); st.picked.clear(); sig = {}; paint(); });
    const g = () => r.data.over.v, roster = () => r.data.members.v, everybody = () => (roster() ? roster().members.filter(m => (station ? m.substation_id === station : unread ? !Object.prototype.hasOwnProperty.call(m, 'under_attack') : true)) : []);
    /* Nobody may touch their own rank, the owner's, or that of somebody not below them: the chain's own rule. */
    const shut = m => { const o = g(), mine = o.me && num(o.me.rank); return m.player_id === o.owner ? 'The owner' : m.player_id === A.meOf(o) ? 'You' : A.ownsIt(o) ? null : mine === null || mine === undefined ? 'You are not a member' : num(m.rank) !== null && Number(m.rank) <= mine ? 'Not below your rank' : null; };
    const secs = () => (roster() && num(roster().block_secs)) || null, dated = m => num(m.quiet_secs) !== null || (num(m.quiet_blocks) !== null && !!secs()), idle = m => (m.player_id === A.meOf(g()) ? 0 : A.quietSecs(m, secs())), week = m => dated(m) && idle(m) >= 7 * 86400;
    const quiet = m => (m.player_id === A.meOf(g()) ? 'Now' : !dated(m) ? '—' : idle(m) < 900 ? 'Now' : X.wait(idle(m)));
    const KINDS = () => { const e = num(g().entry_rank); return [['all', 'All', () => true], ['officers', 'Officers', m => e !== null && num(m.rank) !== null && m.rank < e], ['dark', 'Dark', m => m.online === false], ['raided', 'Raided', m => !!m.under_attack], ...(secs() ? [['quiet', 'Quiet a week', week]] : [])]; };
    const who = m => { const w = el('span', 'gl-who'); w.append(C.pface(m.player_id, 24), cut(K.L(up(Shell.named(m.name, m.player_id)), m.player_id === A.meOf(g()) ? 'primary' : null))); if (m.under_attack) w.append(K.B('RAIDED', 'destructive')); return w; };
    const open = m => Shell.open(m.player_id, 'guild');

    function list() {
      if (!g() || !roster()) { hd.replaceChildren(el('span', '', 'MEMBERS')); pager.replaceChildren(); return K.put(body, C.guildless(r) ? C.homeless() : C.missing(r, ['over', 'members'], paint)); }
      const t = st.q.toLowerCase(), idq = /^[1249]-\d+$/.test(t), pool = everybody().filter(m => !t || (idq ? [m.player_id, m.planet_id, m.fleet_id, m.substation_id].includes(t) : [m.name, m.player_id, K.places.name(m.planet_id)].join(' ').toLowerCase().includes(t)));
      const kinds = KINDS(), f = kinds.find(k => k[0] === st.f) || kinds[0], sort = SORT[st.sort], rows = pool.filter(f[2]).sort((a, b) => { const x = sort(a), y = sort(b); return (x < y ? -1 : x > y ? 1 : 0) * st.dir || A.byId(a.player_id, b.player_id); });
      st.page = Math.max(0, Math.min(st.page, Math.ceil(rows.length / PAGE) - 1)); const on = rows.slice(st.page * PAGE, st.page * PAGE + PAGE);
      const k = [r.data.members.at, r.data.over.at, st.q, st.f, st.sort, st.dir, st.page, lap(), st.ore].join('|'); if (k === sig.list) return; sig.list = k;
      const seg = C.seg(kinds.map(([id, w, test]) => [id, w + ' ' + n0(pool.filter(test).length)]), f[0], id => { st.f = id; st.page = 0; list(); }, 'f');
      if (!find.isConnected) hd.replaceChildren(find, seg); else hd.replaceChildren(...(station || unread ? [at(door('gl-x', 'All members', go(base)), 'allof'), small(station ? 'On ' + station : 'Raid state not read')] : []), find, seg);
      if (station || unread) { const b = hd.querySelector('.gl-x'); if (b) b.append(K.ic('close', 'sm')); }
      const head = [['name', 'Member', 'minmax(0,2.1fr)'], ['rank', 'Rank', '52px', 1], ['spare', 'Spare', 'minmax(0,.8fr)', 1], ['ore', 'Ore', 'minmax(0,.7fr)', 1], ['quiet', 'Last seen', 'minmax(0,.8fr)', 1]], cols = [['', '24px'], ...head.map(h => [h[1], h[2], h[3]])];
      const nodes = C.table(cols, on.map(m => {
        const why = shut(m), b = el('input'); b.type = 'checkbox'; b.className = 'gl-pick'; b.checked = st.picked.has(m.player_id); b.dataset.pick = m.player_id; b.setAttribute('aria-label', 'Pick ' + (m.name || m.player_id) + (why ? ': ' + why : '')); if (why) { b.disabled = true; b.title = why; }
        b.addEventListener('click', e => e.stopPropagation()); b.addEventListener('change', () => { if (b.checked) st.picked.add(m.player_id); else st.picked.delete(m.player_id); sig.side = ''; aside(); });
        const ore = A.oreHeld(m.player_id), box = el('span', 'gl-pk'); box.addEventListener('click', e => e.stopPropagation()); box.append(b);
        return { key: 'm' + m.player_id, label: m.name || m.player_id, act: () => open(m), cls: m.player_id === A.meOf(g()) ? 'gl-you' : '', cells: [box, who(m), small(num(m.rank) === null ? '—' : String(m.rank)),
          m.online === false ? small(num(m.headroom_mw) !== null && m.headroom_mw < 0 ? 'Short ' + mw(-m.headroom_mw) : 'Dark', 'destructive') : small(num(m.headroom_mw) === null ? '—' : mw(m.headroom_mw)), small(ore && num(ore.v) !== null ? C.ore(ore.v) : '—', ore && ore.v ? null : 'hint'), small(quiet(m), week(m) ? 'warning' : 'hint')] };
      }));
      [...nodes[0].children].slice(1).forEach((c, i) => { const [id, w] = head[i], live = st.sort === id, a = at(door('gl-sort' + (live ? ' wr-on' : '') + (head[i][3] ? ' gl-end' : ''), 'Sort by ' + w.toLowerCase(), () => { if (live) st.dir = -st.dir; else { st.sort = id; st.dir = 1; } st.page = 0; list(); }), 'by' + id); a.append(small(w + (live ? (st.dir > 0 ? ' ▼' : ' ▲') : ''), live ? null : 'hint')); c.replaceWith(a); });
      const y = body.scrollTop, same = sig.page === [st.f, st.q, st.sort, st.page].join(); sig.page = [st.f, st.q, st.sort, st.page].join(); body.replaceChildren(...(on.length ? nodes : [K.empty(t || st.f !== 'all' ? 'NO MATCH' : station ? 'NOBODY ON THIS STATION' : 'NO MEMBERS')])); body.scrollTop = same ? y : 0;
      const pages = Math.ceil(rows.length / PAGE); pager.hidden = pages < 2; pager.replaceChildren(small(n0(st.page * PAGE + 1) + ' to ' + n0(st.page * PAGE + on.length) + ' of ' + n0(rows.length), 'hint'), K.sp(), ...[['PREV', -1, st.page > 0], ['NEXT', 1, st.page < pages - 1]].map(([w, d, ok]) => { const b = at(button(w, 'secondary', () => { st.page += d; list(); }), w); if (!ok) K.disable(b, true); return b; }));
      P.learn(on.slice(0, 40).map(m => m.player_id), () => { if (ctx.alive()) { sig.list = ''; list(); } });
      A.readOre(on.map(m => m.player_id)).then(x => { if (x && ctx.alive()) { st.ore = (st.ore || 0) + 1; list(); } }, () => {});
    }
    /* The ones in the dark, by the station that leaves them there: power goes to a station, not to a person. */
    function dark() {
      const o = roster(); need.hidden = !o || station || unread; if (need.hidden) return;
      const out = o.members.filter(m => m.online === false), k = [r.data.members.at, r.data.stations.at, lap()].join('|'); if (k === sig.need) return; sig.need = k; need.hidden = !out.length; if (!out.length) return;
      const by = new Map(); for (const m of out) { const id = STN.test(m.substation_id || '') ? m.substation_id : ''; by.set(id, (by.get(id) || []).concat(m)); }
      const all = (r.data.stations.v && r.data.stations.v.stations) || [], G = window.ConsoleGrid, rows = [...by].sort((a, b) => b[1].length - a[1].length).slice(0, lap() ? 2 : 3), box = el('div', 'gl-darks');
      for (const [id, list_] of rows) {
        const s = all.find(z => z.id === id), a = at(door('gl-dark', id || 'No station', id ? go(base + '/station/' + id) : () => { st.f = 'dark'; list(); }), 'dark' + id), w = el('span', 'fr-words'), faces = K.ic(id ? 'cmd-post' : 'member', 'md', 'text-hint');
        w.append(cut(K.L(id ? up((s && G.stationTitle(s)) || id).replace(/^.+ ENTRY$/, 'ENTRY STATION') : 'ON NO STATION')), small(n0(list_.length) + ' dark', 'destructive')); a.append(faces, w); const row = el('div', 'gl-call'); row.append(a, id ? at(button('SEND POWER', 'secondary', go('#energy/capacity/give/' + id)), 'send' + id) : button('PICK THEM', 'secondary', () => { st.f = 'dark'; st.page = 0; list(); })); box.append(row);
      }
      need.replaceChildren(C.headline('WITHOUT POWER', many(out.length, 'member')), box); P.learn(out.slice(0, 12).map(m => m.player_id), () => { sig.need = ''; if (ctx.alive()) dark(); });
    }

    /* ── The right: what you may do, a form, or the picked ── */
    function aside() {
      const o = g(); if (!o) return side.replaceChildren(C.missing(r, ['over'], paint));
      if (st.picked.size) return picks(o);
      if (mode) return form(o);
      const w = r.data.waiting, k = ['ways', r.data.over.at, w.at, r.data.invites.at].join('|'); if (k === sig.side) return; sig.side = k;
      const inv = A.can(o, 'invite'), px = A.can(o, 'join_proxy'), asks = w.v && w.v.requests ? w.v.requests.length : null, told = r.data.invites.v && r.data.invites.v.invites, sent = told ? told.length + ((w.v && w.v.invites) || []).filter(q => !told.some(t => t.to === q.player_id)).length : null, may = o.me && (o.me.member || o.founder);
      side.replaceChildren(C.headline('MEMBERS'),
        C.way('invite', 'member', 'INVITE', inv.ok || px.ok ? 'By name, id or code' : low(inv.why), go(base + '/invite'), !(inv.ok || px.ok)),
        C.way('admit', 'incoming', 'AT THE DOOR', asks === null ? (w.err ? 'Not read' : null) : asks ? many(asks, 'person', 'people') + ' asking to join' : 'Nobody waiting', go(base + '/admit'), !may, asks ? 'warning' : null),
        C.way('invited', 'outgoing', 'INVITED', sent === null ? (r.data.invites.err ? 'Not read' : null) : sent ? n0(sent) + ' not answered yet' : 'None open', go(base + '/invited'), !may),
        C.way('ranks', 'guild-directory', 'RANKS', 'New members start at ' + (o.entry_rank === null || o.entry_rank === undefined ? '—' : o.entry_rank), go(base + '/ranks')),
        C.way('rights', 'key', 'RIGHTS', 'What each rank may do', go('#guild/rights' + (gid ? '/' + gid : ''))),
        C.way('rank', 'send-alpha', 'BUY A RANK', o.rank_sale && Number(o.rank_sale.minimum_rank) ? 'Down to rank ' + o.rank_sale.minimum_rank + ', in its token' : 'None on sale', go(base + '/rank'), !(o.rank_sale && Number(o.rank_sale.minimum_rank)) || !!o.founder));
    }
    const low = t => X.low(t || '');
    const back = title => { const h = el('div', 'sui-screen-info fr-hd'), a = at(door('gl-x', 'Back to members', go(base)), 'back'); a.append(K.ic('chevron-left', 'sm')); h.append(a, el('span', '', title)); return h; };
    const NEED = { invite: ['members', 'stations'], admit: ['members', 'waiting', 'stations'], invited: ['invites', 'waiting'], ranks: ['cmd'], rank: [] };
    function form(o) {
      const want = NEED[mode].filter(n => !r.data[n].v && !r.data[n].err), k = [mode, want.length, r.data.over.at && 1, mode === 'invite' ? '' : NEED[mode].map(n => r.data[n].at).join()].join('|'); if (k === sig.side) return; sig.side = k;
      const box = el('div', 'gl-form'); side.replaceChildren(back({ invite: 'INVITE', admit: 'AT THE DOOR', invited: 'INVITED', ranks: 'RANKS', rank: 'BUY A RANK' }[mode]), box);
      if (want.length) return box.append(C.missing(r, want, paint));
      const d = { g: o, roster: r.data.members.v, membership: settled(r, 'waiting'), cmd: settled(r, 'cmd'), stations: { v: r.data.stations.v && { substations: r.data.stations.v.stations }, e: null }, invites: settled(r, 'invites'), nm: A.names(r.data.members.v) };
      if (mode === 'invited') return invited(box, o, d);
      C.embed(ctx, box, c => ({ invite: A.invite, admit: A.admit, ranks: A.ranks, rank: A.buyRank }[mode])(c, R, d), reload);
    }
    function invited(box, o, d) {
      const list_ = (d.invites.v && d.invites.v.invites) || [], told = new Set(list_.map(v => v.to)), bare = ((d.membership.v && d.membership.v.invites) || []).filter(v => !told.has(v.player_id)), pull = A.can(o, 'invite_revoke');
      if (d.invites.e) box.append(K.failed(d.invites.e, reload));
      for (const v of list_) {
        const w = el('div', 'gl-inv'), b = el('div', 'eg-acts'); w.append(cut(K.L(up(Shell.named(v.to_name, v.to)))), small('Rank ' + v.rank + (v.state === 'offered' ? ', ' + I.span(Number(v.ends_ms) - Date.now()).toLowerCase() + ' left' : v.state === 'accepted' ? ', joining now' : ''), v.state === 'accepted' ? 'warning' : 'hint'));
        if ((v.rights || []).length) w.append(small(low(I.mayWords(v.rights)), 'primary')); if (v.state === 'stuck') { w.append(small(v.error || 'Not let in', 'destructive')); b.append(button('RETRY', 'primary', () => { S.inviteAdmit(o.guild_id, { id: v.id }).then(reload, e => { if (ctx.alive()) w.append(small(X.err(e), 'destructive')); }); })); }
        b.append(button('WITHDRAW', 'secondary', () => A.confirm(ctx, { title: 'Withdraw invitation', verb: 'WITHDRAW', tone: 'destructive', rows: [['GUILD', A.guildLine(o.guild_id)], ['PLAYER', I.withId(v.to, v.to_name)], ['RANK', String(v.rank)]], sign: async () => { await S.inviteWithdraw(v.id); return { message: 'WITHDRAWN' }; } }))); w.append(b); box.append(w);
      }
      for (const v of bare) { const w = el('div', 'gl-inv'), slot = K.col(), b = button('WITHDRAW', 'secondary', () => A.guildAct(ctx, slot, { g: o, action: 'invite_revoke', args: { player: v.player_id }, who: v.name, title: 'Withdraw invitation', verb: 'WITHDRAW', tone: 'destructive' })); if (!pull.ok) { K.disable(b, true); b.title = low(pull.why); } w.append(cut(K.L(up(Shell.named(v.name, v.player_id)))), small('Invited on chain', 'hint'), b, slot); box.append(w); }
      if (!list_.length && !bare.length && !d.invites.e) box.append(K.empty('NONE OPEN'), button('INVITE', 'primary', go(base + '/invite')));
    }
    /* The picked: what one rank would give or take, then one ticket for all of them. */
    function picks(o) {
      const p = everybody().filter(m => st.picked.has(m.player_id)), k = 'p' + [...st.picked].sort().join() + st.to; if (k === sig.side) return; sig.side = k;
      const mine = num(o.me && o.me.rank), floor = A.ownsIt(o) ? 1 : Math.max(1, (mine || 0) + 1), entry = num(o.entry_rank) || 101; st.to = Math.max(floor, Math.min(101, st.to || entry)); const kick = A.can(o, 'kick'), rank = A.can(o, 'set_rank');
      const x = at(door('gl-x', 'Clear the picks', () => { st.picked.clear(); sig = {}; paint(); }), 'clear'); x.append(K.ic('close', 'sm')); const h = el('div', 'sui-screen-info fr-hd'); h.append(x, el('span', '', n0(p.length) + ' PICKED'));
      const who_ = el('div', 'gl-picks'); for (const m of p.slice(0, 6)) who_.append(who(m)); if (p.length > 6) who_.append(small('and ' + n0(p.length - 6) + ' more', 'hint'));
      const says = el('div', 'gl-says'), said = () => { const rights = n => new Set((o.rank_grants || []).filter(z => Number(z.rank) >= n).flatMap(z => z.labels || [])), now = rights(st.to), had = p.map(m => rights(num(m.rank) || 101)), gain = [...now].filter(z => had.some(s => !s.has(z))), lose = [...new Set(had.flatMap(s => [...s]))].filter(z => !now.has(z)); says.replaceChildren(...[gain.length ? small('Gain: ' + low(A.permWords(gain.join(' + '))), 'primary') : null, lose.length ? small('Lose: ' + low(A.permWords(lose.join(' + '))), 'destructive') : null, !gain.length && !lose.length ? small('No right changes', 'hint') : null].filter(Boolean)); };
      const set = at(button('SET RANK', 'primary', () => A.bulkAct(ctx, o, p, 'set_rank', st.to)), 'setrank'), out = at(button('REMOVE ' + n0(p.length), 'destructive', () => A.bulkAct(ctx, o, p, 'kick')), 'remove'); if (!rank.ok) { K.disable(set, true); set.title = low(rank.why); } if (!kick.ok) { K.disable(out, true); out.title = low(kick.why); }
      const step = K.step(st.to, 'Rank to set', v => { st.to = Number(v) || st.to; sig.side = 'p' + [...st.picked].sort().join() + st.to; said(); }, floor, 101), acts = el('div', 'gl-form'), line = el('div', 'gl-row'); line.append(small('To rank'), K.sp(), step); said();
      acts.append(line, says, set, ...(p.length === 1 ? [at(button('RIGHTS BY NAME', 'secondary', () => { const id = p[0].player_id; st.picked.clear(); Shell.go(base + '/invite/' + id); }), 'byname')] : []), out, ...[rank.ok ? null : small('Set rank: ' + low(rank.why), 'warning'), kick.ok ? null : small('Remove: ' + low(kick.why), 'warning')].filter(Boolean)); side.replaceChildren(h, who_, acts);
    }
    function paint() {
      if (!ctx.alive()) return;
      const o = g(), m = roster(), k = [r.data.over.at, r.data.members.at, lap()].join('|');
      if (k !== sig.top) { sig.top = k; if (o) { const all = m ? m.members : null, c = f => n0(all.filter(f).length); top.replaceChildren(...[(() => { const l = el('div', 'gl-line'); l.append(C.switcher(R, o), ...(all ? [facts([[n0(all.length), 'members'], [all.some(z => z.online === true || z.online === false) ? c(z => z.online === true) : '—', 'have power'], all.some(z => z.under_attack) ? [c(z => z.under_attack), 'raided now', 'destructive'] : null, all.some(dated) ? [c(z => dated(z) && idle(z) < 86400), 'here today'] : null])] : [])); return l; })()]); } else top.replaceChildren(small(C.guildless(r) ? 'No guild' : r.data.over.err || 'Reading', 'hint')); }
      right.hidden = C.guildless(r); dark(); list(); if (!right.hidden) aside();
    }
    r.follow(ctx, ['over', 'members', 'waiting', 'invites', 'stations', ...(mode === 'ranks' ? ['cmd'] : [])], paint);
  };
})();
