/* Structs Desktop — Guild ▸ Depot: the ships a guild buys from players and sells to them, in its own token.
 *
 *   #guild/depot[/<0-N>][/type/<n>][/import|money|station]
 *
 * Every guild has one. A stored ship draws power, and a depot short of it trades with nobody and loses ships to anybody
 * who comes for them. All of it is read and signed by mcp/depots.rs: `preview` says what an act does and `act` signs
 * exactly that. window.ConsoleDepot is what a player's page and a fight ask for a ship to buy.
 */
(function () {
  'use strict';
  const K = window.Kit, S = window.ConsoleServices, Shell = window.Shell, P = window.ConsoleParts, X = window.ConsoleEnergy, A = window.GuildActs, C = window.ConsoleGuild;
  const { chunk, scr, panel, door } = P, { n0, small, many, low, lap, go, at, button, cut, num, mw, err, facts, clamp } = X, el = K.el, up = K.up;
  const roomy = () => document.documentElement.dataset.frame === 'wide';
  const ART = { 2: 'battleship', 3: 'starfighter', 4: 'frigate', 5: 'pursuit-fighter', 6: 'stealth-bomber', 7: 'interceptor', 8: 'mobile-artillery', 9: 'tank', 10: 'sam-launcher', 11: 'cruiser', 12: 'destroyer', 13: 'submersible' };
  const BY = [['Space', [2, 3, 4]], ['Air', [5, 6, 7]], ['Land', [8, 9, 10]], ['Water', [11, 12, 13]]];
  const art = type => { const x = el('span', 'gl-art'); if (window.ConsoleAwards && window.ConsoleAwards.art) x.append(window.ConsoleAwards.art(ART[type], 40)); return x; };

  const every = P.reader({ v: [() => S.depots(), 30000] }), ones = new Map();
  const one = (id, player) => { const k = id + '|' + (player || ''); let r = ones.get(k); if (!r) { r = P.reader({ v: [() => S.depot(id, player), 20000] }); ones.set(k, r); } return r; };
  const list = () => (every.data.v.v && every.data.v.v.depots) || null, tok = d => low(d.token || 'tokens'), price = (d, v) => A.units(String(v)) + ' ' + tok(d);
  const base = v => String(A.toBase(String(v || '0').trim() || '0'));

  /* ── One act: what it does, then its signature. ── */
  async function act(ctx, op, args, o) {
    let p; try { p = await S.depotPreview(op, args); } catch (e) { return Shell.ticket({ title: o.title, rows: [], refused: err(e) }); } if (!ctx.alive()) return null;
    const rows = (p.lines || []).map(l => [up(l.k), String(l.v)]); if (p.signer && p.signer.id) rows.push(['SIGNS', String(p.signer.label || p.signer.id)]);
    /* The chain's own preview already says what the treasury or the depot keeps. */
    const said = rows.some(q => /TREASURY AFTER|DEPOT AFTER/.test(q[0])); for (const q of o.rows || []) if (q && !(said && q[0] === 'IT KEEPS')) rows.push(q); if (p.ok !== false && ['buy', 'sell', 'sabotage', 'import'].includes(op)) rows.push(['CANNOT BE UNDONE', '', 'warning']);
    const a = p.after || {}; if (p.ok !== false && num(a.draw_mw) !== null && num(a.supply_mw) !== null) rows.push(['DEPOT POWER', mw(a.draw_mw) + ' of ' + mw(a.supply_mw), a.draw_mw > a.supply_mw ? 'destructive' : null]);
    const done = await Shell.ticket({ title: o.title, verb: o.verb, tone: o.tone || null, w: 360, rows, refused: p.ok === false ? p.why || 'Not possible.' : null, note: (p.warnings || []).join(' ') || null, sign: async () => { const r = await S.depotAct(op, args, p.key); if (!r || r.ok === false) throw Error((r && r.why) || 'Not confirmed.'); return { message: r.said || 'DONE' }; } });
    if (done) { every.get('v', true); for (const r of ones.values()) r.get('v', true); if (o.then) o.then(); if (ctx.alive()) ctx.refresh(); } return done;
  }

  /* ── What a depot is, in one glance ── */
  const stateOf = d => (!d.station ? ['No station: nothing trades', 'hint'] : d.short_mw > 0 ? ['Short of ' + mw(d.short_mw) + ': closed, and open to attack', 'destructive'] : !(d.listings || []).some(l => num(l.ask) || num(l.bid)) ? ['No prices set', 'hint'] : (d.listings || []).some(l => l.can_buy) ? [many((d.listings || []).filter(l => l.can_buy).length, 'ship type') + ' for sale', 'primary'] : ['Buying only', null]);

  function depot(ctx, rest0) {
    const { gid, rest } = C.about(rest0), r = C.of(gid), R = { page: 'depot', sub: 'command', gid, rest: [] }, mem = { type: rest[0] === 'type' ? Number(rest[1]) || null : null, desk: ['import', 'money', 'station'].includes(rest[0]) ? rest[0] : null, who: null, f: {} };
    const root = el('div', 'cm ar eg gl'), left = chunk('wr-listc eg-sts gl-objs'), mid = chunk('eg-mainc', true), right = chunk('eg-actc gl-acts'), L = scr(''), top = scr('gl-top'), M = scr('gl-list gl-grow'), T = scr(''); left.append(L); mid.append(top, M); right.append(T); root.append(panel('ar-main', left, mid, right)); ctx.host.append(root);
    let id = null, src = null, sig = '';
    ctx.refresh = X.after(ctx, [], () => { every.get('v', true); if (src) src.get('v', true); sig = ''; });
    const home = () => '#guild/depot' + (gid ? '/' + gid : ''), set = (type, desk) => { mem.type = type; mem.desk = desk || null; mem.f = {}; sig = ''; history.replaceState(history.state, '', home() + (type ? '/type/' + type : desk ? '/' + desk : '')); paint(); };
    const follow = () => { if (!id) return; src = one(id, mem.who); src.follow(ctx, ['v'], paint); };

    function others(all, d) {
      const o = r.data.over.v, body = el('div', 'eg-stl jb-body'), mine = new Set([o && o.guild_id, ...(o && o.held ? [...o.held.keys()] : [])]), rank = x => (mine.has(x.guild_id) ? 0 : 1) * 10 + ((x.listings || []).some(l => l.can_buy) ? 0 : x.short_mw > 0 ? 1 : x.station ? 2 : 3);
      for (const x of all.slice().sort((a, b) => rank(a) - rank(b) || Number(a.guild_id.slice(2)) - Number(b.guild_id.slice(2)))) { const s = stateOf(x), a = C.way('d' + x.id, 'guild', C.gname(x.guild_id), s[0], go('#guild/depot/' + x.guild_id), false, s[1]); if (x.id === d.id) { a.classList.add('wr-on'); a.setAttribute('aria-current', 'true'); } body.append(a); }
      const sw = el('div', 'gl-swbox'); if (o) sw.append(C.switcher(R, o)); L.replaceChildren(...(o ? [sw] : []), C.headline('EVERY DEPOT', n0(all.length)), body);
    }
    function head(d) {
      const w = el('div', 'gl-line'), t = el('span', 'fr-words'), s = stateOf(d), ships = (d.listings || []).reduce((n, l) => n + (num(l.stock) || 0), 0), bar = el('span', 'gl-split'); t.append(cut(K.L(C.gname(d.guild_id) + (roomy() ? ' DEPOT' : ''))), cut(small(s[0], s[1]))); const b = el('b'); b.style.width = d.supply_mw ? clamp(d.draw_mw / d.supply_mw * 100, 0, 100) + '%' : '0%'; if (d.short_mw > 0) b.classList.add('gl-over'); bar.classList.add('gl-pow'); bar.append(b);
      w.append(t, facts([[n0(ships), ships === 1 ? 'ship held' : 'ships held'], [A.units(d.balance_exact), tok(d) + (roomy() ? ' to pay with' : '')], [mw(d.draw_mw), 'of ' + mw(d.supply_mw), d.short_mw > 0 ? 'destructive' : null]]));
      const may = d.may || {}, acts = el('div', 'gl-row gl-tools'), b_ = (k, t_, m) => { const x = at(button(t_, 'secondary', () => set(null, k)), k); if (!m || !m.ok) { K.disable(x, true); x.title = (m && m.why) || 'Not read'; } acts.append(x); }; const st = d.station ? at(K.link(up(d.station_name || d.station), () => Shell.open(d.station)), 'st') : small('Not on a station', 'hint'); acts.append(...(d.station || roomy() ? [K.ic('cmd-post', 'sm', 'text-hint'), cut(st)] : []), K.sp()); b_('money', 'MONEY', may.fund); b_('station', 'STATION', may.connect); b_('import', roomy() ? 'BUY FROM A DEPOT' : 'IMPORT', may.list); top.replaceChildren(w, bar, acts);
    }
    function wares(d, v) {
      const body = el('div', 'gl-wares jb-body'), fits = new Map(((v && v.fits) || []).map(f => [f.type_id, f])), mine = (v && v.ships) || [];
      for (const [amb, ids] of BY) for (const t of ids) {
        const l = (d.listings || []).find(q => q.type_id === t); if (!l) continue; const f = fits.get(t), own = mine.filter(s => s.type_id === t).length, x = at(door('gl-ware' + (mem.type === t ? ' wr-on' : ''), l.name, () => set(t)), 't' + t), w = el('span', 'fr-words'), n = el('span', 'od-fig');
        if (mem.type === t) x.setAttribute('aria-current', 'true'); const pay = el('span', 'gl-pays'), side = (v_, on, w_) => { const q = el('span', 'od-fig'); q.append(K.L(num(v_) ? A.units(String(v_)) : '—', on ? null : 'hint'), small(w_, 'hint')); return q; }; w.append(cut(K.L(K.structName(l.name, true))), cut(small(amb + (own && roomy() ? ', you have ' + own : ''), 'hint')));
        n.append(K.L(n0(l.stock) + (num(l.maximum) ? '/' + n0(l.maximum) : ''), l.exposed ? 'destructive' : l.stock ? null : 'hint'), small(l.exposed ? 'at risk' : f && f.can ? 'fits you' : 'held', l.exposed ? 'destructive' : f && f.can ? 'primary' : 'hint')); pay.append(n, side(l.ask_exact || l.ask, l.can_buy, 'sells at'), side(l.bid_exact || l.bid, l.can_sell, 'pays'));
        if (!l.stock && !num(l.ask) && !num(l.bid)) x.classList.add('gl-shut'); x.append(art(t), w, pay); body.append(x);
      }
      X.swap(M, C.headline('SHIPS', 'Prices in ' + tok(d)), body);
    }
    /* A field that keeps what is typed while the page reads on. */
    const field = (k, label, hint, start) => { if (mem.f[k] === undefined) mem.f[k] = start || ''; const x = K.entry(label, hint, mem.f[k], q => { mem.f[k] = q.trim(); }); x.dataset.at = 'f-' + k; const w = el('div', 'gl-fld'); w.append(small(label, 'hint'), x); return w; };
    const sum = k => { try { return base(mem.f[k]); } catch (e) { K.say && K.say(err(e)); return null; } };
    const form = (...kids) => { const f = el('div', 'gl-form'); f.append(...kids.filter(Boolean)); return f; }, shut = (b, why) => { if (why) { K.disable(b, true); b.title = why; } return b; }, back = t => C.headline(t, at(K.link('BACK', () => set(null)), 'back'));
    function player(v) {
      const own = v && v.me, row = el('div', 'gl-row'); if (!own) return null; row.append(C.pface(own.player, 28)); const w = el('span', 'fr-words'); w.append(cut(K.L(own.player === Shell.state.me ? 'YOU' : up(own.name || own.player))), small(own.token_exact === null ? 'Tokens not read' : 'Has ' + price(v.depot, own.token_exact), 'hint'));
      const pick = at(K.link('ANOTHER', () => { mem.pickWho = !mem.pickWho; sig = ''; paint(); }), 'who'); row.append(w, K.sp(), pick); const out = el('div', 'gl-says'); out.append(row);
      if (mem.pickWho) { const f = K.entry('One of your players by id', 'ID OF ONE OF YOURS', '', q => { const z = q.trim(); if (/^1-\d{1,9}$/.test(z)) { clearTimeout(mem.t); mem.t = setTimeout(() => { mem.who = z; mem.pickWho = false; sig = ''; follow(); paint(); }, 500); } }); out.append(f); if (mem.who) out.append(K.link('BACK TO YOU', () => { mem.who = null; mem.pickWho = false; sig = ''; follow(); paint(); })); } return out;
    }
    function ware(d, v) {
      const l = d.listings.find(q => q.type_id === mem.type); if (!l) return set(null); const f = ((v && v.fits) || []).find(q => q.type_id === l.type_id), mine = ((v && v.ships) || []).filter(q => q.type_id === l.type_id), kids = [back(up(l.name))], hero = el('div', 'gl-hero'), slots = (f && f.slots) || [];
      hero.append(art(l.type_id), facts([[n0(l.stock), 'held'], [mw(l.unit_mw), 'stored draw'], [f ? mw(f.power_mw) : '—', 'fleet draw']])); kids.push(hero, C.headline('BUY ONE', num(l.ask) ? price(d, l.ask_exact || l.ask) : 'Not selling'));
      if (!v) kids.push(form(small(src && src.data.v.err ? src.data.v.err : 'Reading', src && src.data.v.err ? 'warning' : 'hint')));
      else {
        if (mem.f.slot === undefined || !slots.includes(mem.f.slot)) mem.f.slot = slots[0]; const buy = at(button('BUY', 'primary', () => act(ctx, 'buy', { depot: d.id, type_id: l.type_id, player: v.me.player, ambit: f.ambit, slot: mem.f.slot, max_total: String(l.ask_exact || l.ask) }, { title: 'Buy a ' + l.name, verb: 'BUY' })), 'buy');
        const places = slots.length > 1 ? (() => { const w = el('div', 'gl-row'); w.append(small('Place', 'hint'), K.sp(), C.seg(slots.map(s => [s, String(s + 1)]), mem.f.slot, s => { mem.f.slot = s; sig = ''; paint(); }, 'slot')); return w; })() : null;
        kids.push(form(player(v), places, f && !f.can ? small(f.why || 'It does not fit', 'warning') : null, shut(buy, f && f.can ? null : (f && f.why) || 'Not read')));
        kids.push(C.headline('SELL YOURS', num(l.bid) ? price(d, l.bid_exact || l.bid) : 'Not buying')); kids.push(form(...(mine.length ? mine.map(s => { const w = el('div', 'gl-row'), b = shut(at(button('SELL', 'secondary', () => act(ctx, 'sell', { depot: d.id, struct: s.id, player: v.me.player, min_total: String(l.bid_exact || l.bid) }, { title: 'Sell a ' + l.name, verb: 'SELL' })), 'sell' + s.id), s.can ? null : s.why), t = el('span', 'fr-words'); t.append(small('Place ' + (Number(s.slot) + 1)), (why => { why.classList.add('wr-two'); return why; })(small(s.can ? 'Its proof is hashed first' : s.why, 'hint'))); w.append(t, b); return w; }) : [small('You have none in your fleet', 'hint')])));
      }
      if (l.exposed) kids.push(C.headline('IT IS SHORT OF POWER'), form(small(many(l.exposed, 'ship') + ' could be destroyed now, by anybody', 'destructive'), at(button('DESTROY ' + n0(l.exposed), 'destructive', () => act(ctx, 'sabotage', { depot: d.id, type_id: l.type_id, player: (v && v.me && v.me.player) || Shell.state.me }, { title: 'Destroy stored ships', verb: 'DESTROY', tone: 'destructive' })), 'sabotage')));
      const may = (d.may || {}).list; if (may && may.ok) { const s0 = x => (num(x) ? A.unitsExact(String(x)).replace(/,/g, '') : ''); kids.push(C.headline('ITS PRICES', 'In ' + tok(d)), form(field('ask', 'It sells one for', 'NOT SELLING', s0(l.ask_exact || l.ask)), field('bid', 'It pays for one', 'NOT BUYING', s0(l.bid_exact || l.bid)), field('max', 'Most it will hold', '0', String(l.maximum || 0)), at(button('SET', 'primary', () => { const ask = sum('ask'), bid = sum('bid'), max = Number(mem.f.max || 0); if (ask === null || bid === null) return; if (!Number.isInteger(max) || max < 0) return K.say && K.say('Enter a whole number of ships'); act(ctx, 'list', { depot: d.id, type_id: l.type_id, ask, bid, maximum: max }, { title: l.name + ' prices', verb: 'SET', then: () => { mem.f = {}; } }); }), 'set'))); }
      X.swap(T, ...kids);
    }
    function money(d) { const f = (op, title, verb, hint) => at(button(verb, op === 'fund' ? 'primary' : 'secondary', () => { const a = sum('amount'); if (a === null) return; const src_ = op === 'fund' ? d.treasury_exact : d.balance_exact, left_ = src_ === null || src_ === undefined ? null : BigInt(src_) - BigInt(a), from = op === 'fund' ? 'THE TREASURY' : 'THE DEPOT'; if (left_ !== null && left_ < 0n) return void Shell.ticket({ title, rows: [['FROM', from], ['IT HOLDS', price(d, src_)]], refused: 'More than ' + from.toLowerCase() + ' holds.' }); act(ctx, op, { depot: d.id, amount: a }, { title, verb, rows: [['FROM', from], left_ === null ? null : ['IT KEEPS', price(d, String(left_))]], then: () => { mem.f = {}; } }); }), op); X.swap(T, back('MONEY'), form(facts([[A.units(d.balance_exact), 'in the depot'], [d.treasury_exact === null ? '—' : A.units(d.treasury_exact), 'in the treasury']]), field('amount', 'How many ' + tok(d), 'AMOUNT'), f('fund', 'Put tokens in the depot', 'PUT IN'), f('withdraw', 'Take tokens out of the depot', 'TAKE OUT'))); }
    function station(d) {
      const st = r.data.stations.v, body = el('div', 'gl-form'), all = ((st && st.stations) || []).filter(s => s.ours || s.owner === d.guild_id || (s.entry_of || []).some(g => g.id === d.guild_id)); if (!st) body.append(small(r.data.stations.err || 'Reading', 'hint')); else if (!all.length) body.append(small('The guild has no station', 'warning'), button('STATIONS', 'secondary', go('#energy/stations')));
      for (const s of all.slice(0, 12)) { const w = el('div', 'gl-row'), t = el('span', 'fr-words'), on = s.id === d.station; t.append(cut(K.L(up(s.name || s.id))), small('One share is ' + mw(s.share_mw) + (s.closing ? ', closing' : ''), s.closing ? 'warning' : 'hint')); w.append(t, K.sp(), on ? small('Here now', 'primary') : shut(at(button(d.station ? 'MOVE' : 'CONNECT', 'primary', () => act(ctx, 'connect', { depot: d.id, station: s.id }, { title: 'Connect the depot', verb: d.station ? 'MOVE' : 'CONNECT' })), 'c' + s.id), s.closing ? 'It is closing' : null)); body.append(w); }
      if (d.station) body.append(at(button('DISCONNECT', 'destructive', () => act(ctx, 'disconnect', { depot: d.id }, { title: 'Disconnect the depot', verb: 'DISCONNECT', tone: 'destructive' })), 'off')); X.swap(T, back('STATION'), body);
    }
    function imports(d, v) {
      const list_ = (v && v.imports) || [], body = el('div', 'gl-form'); if (!v) body.append(small('Reading', 'hint')); else if (!list_.length) body.append(small('No other depot is selling', 'hint'));
      for (const q of list_.slice(0, 20)) { const o = (list() || []).find(z => z.id === q.depot) || { token: 'tokens' }, l = d.listings.find(z => z.type_id === q.type_id) || {}, w = el('div', 'gl-row'), t = el('span', 'fr-words'), k = 'n' + q.depot + q.type_id; if (mem.f[k] === undefined) mem.f[k] = 1; t.append(cut(K.L(up(l.name || ''))), cut(small(C.title(q.guild_id) + ', ' + price(o, q.ask_exact || q.ask) + ' each', 'hint')), small('Your depot has ' + price(o, q.held_exact || '0'), 'hint')); w.append(t, K.sp(), K.step(mem.f[k], 'How many', z => { mem.f[k] = Number(z) || 1; }, 1, Math.max(1, q.stock)), at(button('BUY', 'primary', () => act(ctx, 'import', { depot: d.id, from: q.depot, type_id: q.type_id, quantity: mem.f[k], max_total: String(BigInt(q.ask_exact || q.ask) * BigInt(mem.f[k])) }, { title: 'Buy for the depot', verb: 'BUY' })), k)); w.classList.add('gl-wrap'); body.append(w); } X.swap(T, back('BUY FROM A DEPOT'), body);
    }
    /* Nothing picked: what you could do here now, the most useful first. */
    function idle(d, v) {
      const kids = [C.headline('YOU')], f = form(player(v), v && v.me && !v.me.home ? small(v.me.why_not || 'Your fleet cannot trade now', 'warning') : null), can = ((v && v.fits) || []).filter(q => q.can), sell = ((v && v.ships) || []).filter(q => q.can); kids.push(f);
      if (v) { kids.push(C.headline('YOU COULD BUY', can.length ? n0(can.length) : null)); const a = el('div', 'eg-stl'); for (const q of can) { const l = d.listings.find(z => z.type_id === q.type_id); a.append(C.way('b' + q.type_id, 'incoming', up(q.name), price(d, l.ask_exact || l.ask), () => set(q.type_id))); } if (!can.length) a.append(form(small('Nothing here fits you now', 'hint'))); kids.push(a, C.headline('YOU COULD SELL', sell.length ? n0(sell.length) : null)); const b = el('div', 'eg-stl'); for (const q of sell.slice(0, 6)) b.append(C.way('s' + q.id, 'outgoing', up(q.name), price(d, q.bid_exact || q.bid), () => set(q.type_id))); if (!sell.length) b.append(form(small('It wants none of your ships now', 'hint'))); kids.push(b); }
      const bad = d.listings.filter(l => l.exposed); if (bad.length) { kids.push(C.headline('OPEN TO ATTACK')); const c = el('div', 'eg-stl'); for (const l of bad) c.append(C.way('x' + l.type_id, 'blocked', up(l.name), many(l.exposed, 'ship') + ' could be destroyed', () => set(l.type_id), false, 'destructive')); kids.push(c); } X.swap(T, ...kids);
    }
    function paint() {
      if (!ctx.alive()) return; const all = list(), o = r.data.over.v; left.classList.toggle('gl-alone', !all); const want = gid || (o && o.guild_id) || (all && all.length && C.guildless(r) ? all[0].guild_id : null); mid.hidden = right.hidden = !all || !want;
      if (!all) return L.replaceChildren(C.missing(every, ['v'], paint)); if (!want) return L.replaceChildren(C.missing(r, ['over'], paint)); const row = all.find(x => x.guild_id === want); if (!row) { id = null; sig = ''; right.hidden = true; const n = el('div', 'eg-none'), again = button('READ AGAIN', 'secondary', () => every.get('v', true).then(paint, paint)); n.append(K.L('NOT READ', 'warning'), small('No depot of ' + C.title(want) + ' came with the reading', 'hint'), again); X.swap(top, C.headline(up(C.gname(want) || want))); X.swap(M, n); return others(all, { id: null }); }
      if (id !== row.id) { id = row.id; follow(); } const v = src && src.data.v.v && src.data.v.v.depot && src.data.v.v.depot.id === id ? src.data.v.v : null, d = v ? v.depot : row, k = [every.data.v.at, src && src.data.v.at, src && src.data.v.err, r.data.over.at, mem.type, mem.desk, mem.who, mem.desk === 'station' && r.data.stations.at, lap()].join('|'); if (k === sig) return; sig = k;
      if (mem.desk === 'station' && !r.data.stations.v) r.get('stations').then(paint, paint); others(all, d); head(d); wares(d, v); if (mem.type) ware(d, v); else if (mem.desk === 'money') money(d); else if (mem.desk === 'station') station(d); else if (mem.desk === 'import') imports(d, v); else idle(d, v);
    }
    every.follow(ctx, ['v'], paint); r.follow(ctx, ['over'], paint);
    /* The guilds' names, when no other Guild screen has read them yet. */
    A.nameFor().then(() => { if (ctx.alive()) { sig = ''; paint(); } }); ctx.cleanup(() => clearTimeout(mem.t));
  }
  C.views.depot = depot;

  /* For a player's page and a fight: a way to buy one ship at the first depot that would sell it to that player. */
  async function offers(type, player) { const v = await every.get('v'); const all = ((v && v.depots) || list() || []).filter(d => (d.listings || []).some(l => l.can_buy && (!type || l.type_id === type))); const got = await Promise.all(all.slice(0, 4).map(d => S.depot(d.id, player).catch(() => null))); return got.filter(Boolean).flatMap(g => g.fits.filter(f => f.can && (!type || f.type_id === type)).map(f => ({ depot: g.depot, fit: f, listing: g.depot.listings.find(l => l.type_id === f.type_id) }))); }
  const buy = (ctx, x, player) => act(ctx, 'buy', { depot: x.depot.id, type_id: x.fit.type_id, player, ambit: x.fit.ambit, slot: x.fit.slots[0], max_total: String(x.listing.ask_exact || x.listing.ask) }, { title: 'Buy a ' + x.fit.name, verb: 'BUY' });
  /* Other guilds' depots anybody may take ships out of now: theirs, short of power, with ships in them. */
  const openTo = () => { const o = C.of(null).data.over.v, mine = o && o.guild_id; return (list() || []).filter(d => d.guild_id !== mine).map(d => Object.assign({}, d, { exposed_: (d.listings || []).reduce((n, l) => n + (num(l.exposed) || 0), 0), name_: up(d.guild_name || C.gname(d.guild_id)) })).filter(d => d.exposed_ > 0).sort((a, b) => b.exposed_ - a.exposed_); };
  window.ConsoleDepot = { all: every, offers, buy, price, openTo, open: gid => Shell.go('#guild/depot/' + gid) };
})();
