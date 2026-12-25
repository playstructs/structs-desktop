/* Structs Desktop — Guild ▸ Run and Guild ▸ Join.
 *
 *   #guild/run[/<0-N>[/joining|money|identity|owner]]   every guild you run, side by side, and one of them to change
 *   #guild/run/found                                    a new guild: the ticket, then its plan step by step
 *   #guild/join[/<0-N>|/code]                           every other guild, how each takes you in, and what you would leave
 *
 * Every form and every ticket is rooms/guild-acts.js's own.
 */
(function () {
  'use strict';
  const K = window.Kit, S = window.ConsoleServices, Shell = window.Shell, P = window.ConsoleParts, X = window.ConsoleEnergy, A = window.GuildActs, C = window.ConsoleGuild;
  const { chunk, scr, panel, door } = P, { n0, small, many, low, lap, go, at, button, cut, num, grams, err } = X, el = K.el, up = K.up;
  const PANELS = [['joining', 'Joining'], ['money', 'Money'], ['identity', 'Name'], ['owner', 'Owner']];

  /* ── Run ───────────────────────────────────────────────────────────────────────────────────────────────────── */
  function run(ctx, rest0) {
    if (rest0[0] === 'found') return found(ctx);
    const mineWord = rest0[0] === 'mine', { gid, rest } = C.about(mineWord ? rest0.slice(1) : rest0), r = C.of(gid), mem = { panel: PANELS.some(p => p[0] === rest[0]) ? rest[0] : 'joining' };
    const root = el('div', 'cm ar eg gl'), mid = chunk('eg-mainc', true), right = chunk('eg-actc gl-acts'), M = scr('gl-list gl-grow'), D = scr('gl-list gl-doorsec'), T = scr(''), form = el('div', 'gl-form'), sig = {};
    mid.append(M, D); right.append(T); root.append(panel('ar-main', mid, right)); ctx.host.append(root); let founders = null, stations = null;
    const again = () => { sig.form = sig.cards = sig.door = ''; for (const n of ['over', 'waiting', 'members']) r.get(n, true); for (const n of ['held', 'stores']) C.all.get(n, true); };
    ctx.refresh = X.after(ctx, [], again);
    const pick = p => { mem.panel = p; sig.form = ''; history.replaceState(history.state, '', '#guild/run/' + (gid || 'mine') + '/' + p); paint(); };
    A.heldFounders().then(m => { founders = m; paint(); }); S.gridStations().then(v => { stations = (v && v.stations) || []; paint(); }, () => { stations = []; paint(); });
    const home = C.of(null); if (gid && !home.data.over.v) home.get('over').then(paint, paint);
    /* Yours: the one you serve in when it is yours to run, and every one an account of yours owns. */
    function guilds() {
      const o = home.data.over.v, list = new Map(), h = C.all.data.held.v;
      for (const g of (h && h.guilds) || []) list.set(g.guild_id, { id: g.guild_id, members: num(g.members), as: g.signs_as || {} });
      if (o && !list.has(o.guild_id)) list.set(o.guild_id, { id: o.guild_id, members: num(o.member_count), as: { kind: 'you' }, serves: true });
      return [...list.values()].sort((a, b) => (b.as.kind !== 'founder') - (a.as.kind !== 'founder') || (b.members || 0) - (a.members || 0));
    }
    function cards(o) {
      const list = guilds(), asks = A.waiting(), stores = C.all.data.stores.v, box = el('div', 'gl-cards jb-body');
      for (const g of list) {
        const st = (stations || []).filter(s => (s.guilds || []).some(q => q.id === g.id)), dark = st.reduce((n, s) => n + (((s.guilds || []).find(q => q.id === g.id) || {}).dark || 0), 0), store = ((stores && stores.guilds) || []).find(q => q.guild_id === g.id), on = o && o.guild_id === g.id, own = on && r.data.waiting.v, wait = own && own.requests ? own.requests.length : asks.get(g.id) || 0, size = g.members === null && on ? num(o.member_count) : g.members, unseen = stations !== null && !st.length && g.as.kind === 'founder';
        const c = at(door('gl-card' + (on ? ' wr-on' : ''), C.gname(g.id), go('#guild/run/' + (g.serves ? '' : g.id))), 'g' + g.id), top = el('span', 'gl-row'), w = el('span', 'fr-words'), f = el('span', 'eg-facts'), fig = (v, t, tone) => { const s = el('span', 'jb-fig'); s.append(K.L(v, tone), small(t, 'hint')); f.append(s); };
        if (on) c.setAttribute('aria-current', 'true'); w.append(cut(K.L(C.gname(g.id))), cut(small(g.as.kind === 'founder' ? 'Signs as ' + (g.as.label || g.as.id) : 'Signs as you', 'hint'))); top.append(C.badge(g.id, 34), w);
        fig(size === null ? '—' : n0(size), 'members'); fig(store && store.vault_ualpha != null ? grams(store.vault_ualpha) : '—', 'treasury'); fig(stations === null || unseen ? '—' : n0(st.length), st.length === 1 ? 'station' : 'stations');
        const say = wait ? [many(wait, 'person', 'people') + ' asking to join', 'warning'] : dark ? [n0(dark) + ' dark on ' + (st.length === 1 ? 'its station' : 'its stations'), 'destructive'] : g.members && stations !== null && !st.length ? ['No station of its own', 'warning'] : stations === null ? ['Reading', 'hint'] : size === null ? ['Not read', 'hint'] : ['Nothing waiting', 'hint']; c.append(top, f, small(say[0], say[1])); box.append(c);
      }
      const add = at(door('gl-card gl-newg', 'Found a guild', go('#guild/run/found')), 'found'); add.append(K.ic('add', 'md', 'accent-primary'), K.L('FOUND A GUILD'), small('By a new account, or you', 'hint')); box.append(add);
      if (C.all.data.held.err) box.append(small(C.all.data.held.err, 'warning')); X.swap(M, C.headline('YOUR GUILDS', list.length ? n0(list.length) : null), box);
    }
    function doorstep(o) {
      const w = r.data.waiting.v, reqs = (w && w.requests) || [], canIn = A.can(o, 'approve'), canNo = A.can(o, 'deny'), body = el('div', 'gl-body jb-body'), slot = K.col(), act = (q, a, title, verb, tone) => A.guildAct(ctx, slot, { g: o, action: a, args: { player: q.player_id }, who: q.name, title, verb, tone }), to = s => '#guild/' + s + (gid ? '/' + gid : '');
      const doors = el('div', 'eg-acts gl-ways'); for (const [s, t] of [['members', 'MEMBERS'], ['rights', 'RIGHTS'], ['bank', 'BANK'], ['depot', 'DEPOT']]) doors.append(at(button(t, 'secondary', go(to(s))), 'to' + s));
      for (const q of reqs.slice(0, 20)) {
        const x = el('div', 'gl-call'), n = at(door('gl-dark', q.name || q.player_id, () => Shell.open(q.player_id)), 'p' + q.player_id), t = el('span', 'fr-words'), yes = at(button('LET IN', 'primary', () => act(q, 'approve', 'Let ' + (q.name || q.player_id) + ' in', 'LET IN')), 'in' + q.player_id), no = at(button('TURN DOWN', 'secondary', () => act(q, 'deny', 'Turn ' + (q.name || q.player_id) + ' down', 'TURN DOWN', 'destructive')), 'no' + q.player_id);
        if (!canIn.ok) { K.disable(yes, true); yes.title = low(canIn.why); } if (!canNo.ok) { K.disable(no, true); no.title = low(canNo.why); } t.append(cut(K.L(up(q.name || P.nameOf(q.player_id) || q.player_id))), cut(small(q.since ? 'Asked ' + low(A.since(q.since)) : 'Asking to join', 'hint'))); n.append(C.pface(q.player_id, 28), t); x.append(n, no, yes); body.append(x);
      }
      if (!w) body.append(small(r.data.waiting.err || 'Reading', r.data.waiting.err ? 'warning' : 'hint')); else if (!reqs.length) { const none = el('div', 'gl-form'); none.append(small('Nobody is asking to join ' + C.title(o.guild_id), 'hint')); body.append(none); }
      X.swap(D, C.headline('AT THE DOOR OF ' + C.gname(o.guild_id), reqs.length ? n0(reqs.length) : null), body, slot, doors); P.learn(reqs.map(q => q.player_id), () => { if (ctx.alive()) { sig.door = ''; paint(); } });
    }
    function side(o) {
      if (sig.form === mem.panel + o.guild_id) return; sig.form = mem.panel + o.guild_id; const s = el('div', 'gl-segrow'); s.append(C.seg(PANELS, mem.panel, pick, 'panel')); T.replaceChildren(C.headline(C.gname(o.guild_id), o.founder ? 'Signs as ' + (o.founder.label || o.founder.id) : A.ownsIt(o) ? 'You own it' : 'Rank ' + ((o.me && o.me.rank) || '—')), s, form);
      C.embed(ctx, form, c => A.settings(c, { sub: 'command', gid, rest: ['settings', mem.panel], page: 'run', keep: '/' + mem.panel }), again);
    }
    function paint() {
      if (!ctx.alive()) return; const o = r.data.over.v; if (!o && !C.guildless(r)) { D.hidden = right.hidden = true; return M.replaceChildren(C.missing(r, ['over'], paint)); }
      const a = [r.data.over.at, r.data.waiting.at, home.data.over.at, C.all.data.held.at, C.all.data.stores.at, !!founders, stations && stations.length, [...A.waiting()].join(), lap()].join('|'); if (a !== sig.cards) { sig.cards = a; cards(o); } D.hidden = right.hidden = !o; if (!o) return;
      const b = [r.data.over.at, r.data.waiting.at, r.data.waiting.err, sig.door === '' ? 1 : 0].join('|'); if (b !== sig.door) { sig.door = b; doorstep(o); } side(o);
    }
    r.follow(ctx, ['over', 'waiting'], paint); C.all.follow(ctx, ['held', 'stores'], paint);
  }

  /* ── A new guild ── */
  function found(ctx) {
    const root = el('div', 'cm ar eg gl'), mid = chunk('eg-mainc', true), M = scr('gl-list gl-grow'), box = el('div', 'gl-kept'); M.append(C.headline('A NEW GUILD', K.link('YOUR GUILDS', '#guild/run')), box); mid.append(M); root.append(panel('ar-main', mid)); ctx.host.append(root);
    const c = Object.assign({}, ctx, { host: box, load: ctx.loadInto(box) }); A.found(c, { sub: 'command', gid: null, rest: ['found'], page: 'run' });
  }

  /* ── Join ──────────────────────────────────────────────────────────────────────────────────────────────────── */
  const doors = new Map(), others = new Map();
  let inbox = null;
  const readInbox = () => (inbox = inbox || P.reader({ v: [() => S.guildInbox(), 30000], offers: [() => S.invites(), 30000] }));
  const other = id => { let r = others.get(id); if (!r) { r = P.reader({ d: [() => A.readOther(id), 60000] }); others.set(id, r); } return r; };
  function join(ctx, rest) {
    const box = readInbox(), mem = { id: C.GID.test(rest[0] || '') ? rest[0] : null, code: rest[0] === 'code', q: '' }, sig = {}, root = el('div', 'cm ar eg gl'), mid = chunk('eg-mainc', true), right = chunk('eg-actc gl-acts gl-joinc'), W = scr('gl-list gl-need'), M = scr('gl-list gl-grow'), T = scr(''), slot = K.col(), form = el('div', 'gl-form');
    mid.append(W, M); right.append(T); root.append(panel('ar-main', mid, right)); ctx.host.append(root); let ids = [];
    const again = () => { doors.clear(); if (mem.id) other(mem.id).get('d', true); box.get('v', true); box.get('offers', true); C.of(null).get('over', true); for (const k of Object.keys(sig)) delete sig[k]; asked(); };
    ctx.refresh = X.after(ctx, [], again);
    const show = id => { mem.id = id; mem.code = false; sig.side = ''; history.replaceState(history.state, '', '#guild/join' + (id ? '/' + id : '')); if (id) other(id).follow(ctx, ['d'], paint); paint(); };
    const mine = () => { const o = C.of(null).data.over.v; return o ? o.guild_id : null; };
    /* Every guild's own way in is its own read: four at a time, kept a few minutes. */
    async function asked() { const todo = ids.filter(id => !doors.has(id) || Date.now() - doors.get(id).at > 300000); await Promise.all([0, 1, 2, 3].map(async () => { while (todo.length && ctx.alive()) { const id = todo.shift(); let v = null, e = null; try { v = await S.guildEntry(id); } catch (x) { e = err(x); } doors.set(id, { v, e, at: Date.now() }); sig.list = ''; paint(); } })); }
    function wayIn(id) {
      const b = box.data.v.v || {}, offer = (((box.data.offers.v || {}).invites) || []).find(v => v.guild === id && v.state === 'offered'); if (offer || (b.invites || []).some(v => v.guild_id === id)) return ['Invited you', 'primary', 0]; if ((b.requests || []).some(v => v.guild_id === id)) return ['You asked', 'warning', 1];
      const d = doors.get(id); if (!d) return ['Reading', 'hint', 5]; if (!d.v) return ['Not read', 'warning', 6]; const has = a => (d.v.doors || []).some(x => x.action === a && x.enabled === true); return has('join') ? ['Open to join', null, 2] : has('request') ? ['Ask to join', null, 3] : has('rank') ? ['Buy your way in', null, 4] : ['Invitation only', 'hint', 5];
    }
    function list() {
      const banks = C.all.data.banks.v, ppl = new Map((((C.all.data.people.v || {}).guilds) || []).map(g => [g.id, g])), me = mine(); ids = [...new Set([...((banks && banks.directory) || []), ...((banks && banks.banks) || [])].map(b => b.guild_id))].filter(id => C.GID.test(id) && id !== me);
      if (!banks) return M.replaceChildren(C.missing(C.all, ['banks'], paint)); if (!sig.asked && ids.length) { sig.asked = true; asked(); }
      const q = mem.q.toLowerCase(), rows = ids.filter(id => !q || (A.gname(id) + ' ' + id).toLowerCase().includes(q)).map(id => ({ id, w: wayIn(id), p: num((ppl.get(id) || {}).players), d: (doors.get(id) || {}).v })).sort((a, b) => a.w[2] - b.w[2] || (b.p || 0) - (a.p || 0));
      const cols = [['Guild', 'minmax(0,1.7fr)'], ['Players', '80px', 1], ['Way in', 'minmax(0,1.1fr)'], ['You start at', '96px', 1], ['Your power there', '124px', 1]], small_ = lap() ? [0, 2, 3, 4] : [0, 1, 2, 3, 4], body = el('div', 'gl-body jb-body');
      body.append(...C.table(small_.map(i => (lap() && i === 4 ? ['Power there', '92px', 1] : cols[i])), rows.map(x => { const n = el('span', 'gl-who'), im = (x.d && x.d.impact) || {}, pol = (x.d && x.d.policy) || {}; n.append(C.badge(x.id, 24), cut(K.L(C.gname(x.id)))); const cells = [n, x.p === null ? '—' : n0(x.p), small(x.w[0], x.w[1]), pol.entry_rank ? 'Rank ' + pol.entry_rank : '—', num(im.share_after_mw) === null ? '—' : small(X.mw(im.share_after_mw), im.online_after === false ? 'destructive' : null)]; return { key: x.id, label: C.gname(x.id), on: mem.id === x.id, act: () => show(x.id), cells: small_.map(i => cells[i]) }; })));
      if (!rows.length) body.append(small(q ? 'No guild by that name' : 'No other guilds', 'hint'));
      const find = K.entry('Find a guild', 'FIND', mem.q, v => { mem.q = v.trim(); sig.list = ''; paint(); }); find.classList.add('gl-find'); find.dataset.at = 'find'; const h = el('div', 'sui-screen-info fr-hd'); h.append(el('span', '', 'GUILDS YOU COULD JOIN'), K.sp(), find, at(button('HAVE A CODE', 'secondary', () => { mem.code = true; mem.id = null; sig.side = ''; history.replaceState(history.state, '', '#guild/join/code'); paint(); }), 'code')); X.swap(M, h, body);
    }
    /* Invitations to you, and what you asked for: first, and only when there are any. */
    function waits() {
      const b = box.data.v.v || {}, o = ((box.data.offers.v || {}).invites || []).filter(v => v.state === 'offered' && C.GID.test(v.guild || '')), rows = [...o.map(v => ({ id: v.guild, t: 'Rank ' + v.rank + (v.from_name ? ', from ' + v.from_name : ''), inv: 1 })), ...(b.invites || []).filter(v => !o.some(q => q.guild === v.guild_id)).map(v => ({ id: v.guild_id, t: 'Invited on chain', inv: 1 })), ...(b.requests || []).map(v => ({ id: v.guild_id, t: 'You asked ' + low(A.since(v.since)) }))];
      W.hidden = !rows.length; if (!rows.length) return; const x = el('div', 'gl-darks'); for (const q of rows.slice(0, lap() ? 2 : 3)) { const c = el('div', 'gl-call'), n = at(door('gl-dark', C.gname(q.id), () => show(q.id)), 'w' + q.id), t = el('span', 'fr-words'); t.append(cut(K.L(C.gname(q.id))), cut(small(q.t, q.inv ? 'primary' : 'warning'))); n.append(C.badge(q.id, 28), t); c.append(n, button(q.inv ? 'ANSWER' : 'OPEN', q.inv ? 'primary' : 'secondary', () => show(q.id))); x.append(c); }
      W.replaceChildren(C.headline(!rows.some(q => q.inv) ? 'WAITING FOR AN ANSWER' : rows.every(q => q.inv) ? 'INVITED' : 'INVITED, AND ASKED', n0(rows.length)), x); if (!mem.id && !mem.code && !sig.first) { sig.first = true; show(rows[0].id); }
    }
    function side() {
      if (mem.code) { if (sig.side === 'code') return; sig.side = 'code'; T.replaceChildren(C.headline('JOIN BY CODE'), form); return void C.embed(ctx, form, c => A.byCode(c), again); }
      const o = C.of(null).data.over.v; if (!mem.id) { if (sig.side === 'none' + !!o) return; sig.side = 'none' + !!o; const f = el('div', 'gl-form'); f.append(o ? small('You are in ' + C.title(o.guild_id) + ' at rank ' + ((o.me && o.me.rank) || '—')) : small('You are in no guild', 'warning'), small('Pick a guild to see what would change', 'hint'), button('FOUND A GUILD', 'secondary', go('#guild/run/found'))); return T.replaceChildren(C.headline('IF YOU MOVE'), f); }
      const r = other(mem.id), d = r.data.d.v, k = mem.id + r.data.d.at + r.data.d.err; if (sig.side === k) return; sig.side = k; const name = C.gname(mem.id), top = C.headline(name, K.link('OPEN', () => Shell.open(mem.id))); if (!d) return T.replaceChildren(top, C.missing(r, ['d'], paint));
      const im = (d.entry && d.entry.impact) || null; T.replaceChildren(top, form); K.put(slot); form.classList.add('ga-in');
      form.replaceChildren(...[A.wayCards(ctx, d, slot, A.gname(mem.id) || mem.id), A.ifYouJoin(ctx, d, im), slot, A.otherActs(ctx, d, slot, A.gname(mem.id) || mem.id, true)].filter(Boolean));
    }
    function paint() {
      if (!ctx.alive()) return; const o = C.of(null).data.over, a = [box.data.v.at, box.data.offers.at].join('|'), b = [C.all.data.banks.at, C.all.data.people.at, o.at, a, mem.id, lap()].join('|'); if (a !== sig.wait) { sig.wait = a; waits(); } if (b !== sig.list) { sig.list = b; list(); } side();
    }
    box.follow(ctx, ['v', 'offers'], paint); C.all.follow(ctx, ['banks', 'people'], paint); C.of(null).follow(ctx, ['over'], paint); if (mem.id) other(mem.id).follow(ctx, ['d'], paint);
  }
  C.views.run = run; C.views.join = join;
})();
