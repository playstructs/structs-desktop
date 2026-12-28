/* Structs Desktop — Guild ▸ Bank: a guild's token, the Alpha behind it, and everybody who holds it.
 *
 *   #guild/bank[/<0-N>][/mint|send|fund|seize|fees|sale|buy|redeem|convert]
 *
 * The middle is what the token is worth and why it moved; the left is what the guild may do with its treasury and what
 * you may do with your own tokens. The forms are rooms/guild-acts.js's own, stood in the right column.
 */
(function () {
  'use strict';
  const K = window.Kit, Shell = window.Shell, Paint = window.ConsolePaint, P = window.ConsoleParts, X = window.ConsoleEnergy, A = window.GuildActs, C = window.ConsoleGuild;
  const { chunk, scr, panel } = P, { small, many, low, lap, cut, num, grams, clamp } = X, el = K.el, DAY = 86400000;
  const TITLE = { mint: 'MINT', send: 'SEND', fund: 'PUT ALPHA IN', seize: 'SEIZE AND BURN', fees: 'FEES AND RANK SALES', buy: 'BUY', redeem: 'REDEEM', convert: 'CONVERT' }, ACTS = Object.keys(TITLE);
  const day = t => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }), settled = (r, k) => ({ v: r.data[k].v, e: r.data[k].err ? Error(r.data[k].err) : null });

  /* What one token redeems for, or how many tokens one Alpha buys when a token is worth almost nothing. */
  const flipOf = list => { const v = list.map(p => num(p.ratio)).filter(x => x > 0); return v.length ? Math.max(...v) < .01 : false; };
  const worth = (ratio, flip) => (!(ratio > 0) ? '—' : flip ? K.num(1 / ratio) : grams(ratio * 1e6));
  /* The price as a stair, and under it each day's tokens made (up) and burned (down). */
  function drawPrice(x, w, h, series, days, flip) {
    const pts = series.map(p => ({ t: num(p.ts_ms), v: num(p.ratio) > 0 ? (flip ? 1 / p.ratio : p.ratio) : null })).filter(p => p.t !== null && p.v !== null), low_ = days.length ? Math.round(h * .3) : 14, H = h - low_ - 8;
    x.font = '8px DirectiveZero'; x.textBaseline = 'top'; if (pts.length < 2) { x.fillStyle = Paint.colour('text-hint'); return x.fillText('No price history yet', 4, 4); }
    const t0 = pts[0].t, t1 = Math.max(Date.now(), pts[pts.length - 1].t), lo = Math.min(...pts.map(p => p.v)), hi = Math.max(...pts.map(p => p.v)), pad = Math.max((hi - lo) * .12, hi * .02) || 1, X_ = t => (t - t0) / (t1 - t0 || 1) * w, Y = v => 12 + (hi + pad - v) / (hi - lo + 2 * pad) * (H - 16);
    x.beginPath(); x.moveTo(0, H); pts.forEach((p, i) => { x.lineTo(Math.round(X_(p.t)), Math.round(Y(pts[Math.max(0, i - 1)].v))); x.lineTo(Math.round(X_(p.t)), Math.round(Y(p.v))); }); x.lineTo(w, Math.round(Y(pts[pts.length - 1].v))); x.lineTo(w, H); x.closePath(); x.globalAlpha = .18; x.fillStyle = Paint.colour('accent-primary'); x.fill(); x.globalAlpha = 1;
    x.strokeStyle = Paint.colour('accent-primary'); x.lineWidth = 2; x.beginPath(); pts.forEach((p, i) => { const a = Math.round(X_(p.t)), b = Math.round(Y(p.v)); if (!i) x.moveTo(a, b); else { x.lineTo(a, Math.round(Y(pts[i - 1].v))); x.lineTo(a, b); } }); x.lineTo(w, Math.round(Y(pts[pts.length - 1].v))); x.stroke();
    const say = v => (flip ? K.num(v) : grams(v * 1e6)); x.fillStyle = Paint.colour('text-hint'); if (hi !== lo && say(hi) !== say(lo)) { x.fillText(say(hi), 4, clamp(Math.round(Y(hi)) - 10, 0, H)); x.fillText(say(lo), 4, clamp(Math.round(Y(lo)) + 4, 0, H - 8)); }
    if (days.length) { const base = H + Math.round((h - 14 - H) / 2), top = Math.max(1, ...days.map(d => Math.max(d.made, d.gone))), bh = (h - 14 - H) / 2 - 2; x.fillStyle = Paint.colour('border-subtle'); x.fillRect(0, base, w, 1); for (const d of days) { if (d.t < t0) continue; const a = Math.round(X_(d.t)), z = v => (v ? Math.max(2, Math.round(v / top * bh)) : 0), bw = clamp(Math.round(DAY / (t1 - t0 || 1) * w) - 2, 2, 22); x.fillStyle = Paint.colour('accent-primary'); x.fillRect(a, base - z(d.made), bw, z(d.made)); x.fillStyle = Paint.colour('text-warning'); x.fillRect(a, base + 1, bw, z(d.gone)); } }
    x.fillStyle = Paint.colour('text-hint'); x.fillText(day(t0), 0, h - 9); const m = x.measureText('Now').width; x.fillText('Now', w - m, h - 9);
  }

  function bank(ctx, rest0) {
    const { gid, rest } = C.about(rest0), r = C.of(gid), R = { page: 'bank', sub: 'token', gid, rest: [] }, base = '#guild/bank' + (gid ? '/' + gid : '');
    const mem = { act: ACTS.includes(rest[0]) ? rest[0] : rest[0] === 'sale' ? 'fees' : null, who: rest[0] === 'seize' && /^[01]-\d{1,9}$/.test(rest[1] || '') ? rest[1] : null, q: '' }, sig = {}, mode = () => mem.act;
    const root = el('div', 'cm ar eg gl'), left = chunk('wr-listc eg-sts gl-objs'), mid = chunk('eg-mainc', true), right = chunk('eg-actc gl-acts'), L = scr(''), top = scr('gl-top'), M = scr('gl-days gl-price'), H = scr('gl-list gl-grow'), T = scr(''), form = el('div', 'gl-form'), cv = el('canvas', 'gl-cv');
    left.append(L); mid.append(top, M, H); right.append(T); root.append(panel('ar-main', left, mid, right)); ctx.host.append(root); let plot = null;
    ctx.refresh = X.after(ctx, [], () => { for (const n of ['over', 'banks', 'stores', 'history', 'holders', 'inventory', 'fund']) r.get(n, true); for (const k of Object.keys(sig)) delete sig[k]; });
    const d = () => {
      const g = r.data.over.v; if (!g) return null; const banks = settled(r, 'banks'), stores = settled(r, 'stores'), id = g.guild_id;
      return { g, me: g.operator || A.meOf(g), banks, stores, bank: ((banks.v && banks.v.banks) || []).find(b => b.guild_id === id) || null, store: ((stores.v && stores.v.guilds) || []).find(b => b.guild_id === id) || null, history: settled(r, 'history'), inventory: settled(r, 'inventory'), fund: settled(r, 'fund'), holders: settled(r, 'holders'), series: ((banks.v && banks.v.history) || {})[id] || [] };
    };
    const show = (act, who) => { mem.act = act; mem.who = who || null; sig.form = ''; history.replaceState(history.state, '', base + (act ? '/' + act + (act === 'seize' && /^[01]-/.test(mem.who || '') ? '/' + mem.who : '') : '')); paint(); };
    const mineOf = x => { const a = ((x.inventory.v && x.inventory.v.assets) || []).find(a_ => a_.denom === 'uguild.' + x.g.guild_id && !a_.retained); return a ? A.exact(a, 'amount') : x.inventory.v ? '0' : null; };
    function acts(x) {
      const coin = A.tokenWord(x), body = el('div', 'eg-stl jb-body'), on = mode(), own = mineOf(x), row = (k, icon, state, off, tone) => { const a = C.way(k, icon, TITLE[k], state, () => show(k), off, tone); if (on === k) { a.classList.add('wr-on'); a.setAttribute('aria-current', 'true'); } return a; };
      const may = (k, icon, act, state) => { const c = A.can(x.g, act); return row(k, icon, c.ok ? state : low(c.why || 'Not yours to do'), !c.ok); };
      const treasury = x.store ? null : 'You may not spend from it';
      body.append(C.headline(lap() ? 'GUILD' : 'THE GUILD', x.store && x.store.vault_ualpha != null ? 'Treasury ' + grams(x.store.vault_ualpha) : null), may('mint', 'add', 'mint', 'Tokens for Alpha from the treasury'), row('send', 'send-alpha', treasury || 'From the treasury', !!treasury), row('fund', 'ore-ready', 'Anybody may'), may('seize', 'blocked', 'confiscate', 'Take tokens from a holder'), row('fees', 'settings', 'In ' + A.pct(x.g.convert_in_fee) + ', out ' + A.pct(x.g.convert_out_fee)),
        C.headline('YOU', own === null ? null : A.units(own) + ' ' + low(coin)), row('buy', 'incoming', 'With Alpha'), row('redeem', 'outgoing', own && own !== '0' ? 'Tokens into Alpha' : 'You hold none', !own || own === '0'), row('convert', 'transfers', 'From another token'));
      const sw = el('div', 'gl-swbox'); sw.append(C.switcher(R, x.g)); L.replaceChildren(sw, body);
    }
    function head(x) {
      const b = x.bank, flip = flipOf(x.series.concat(b ? [b] : [])), coin = low(A.tokenWord(x)), first = x.series.find(p => num(p.ratio) > 0), chg = b && first && b.ratio > 0 ? b.ratio / first.ratio - 1 : null;
      const f = X.facts([[b ? worth(b.ratio, flip) : '—', flip ? coin + ' to one gram' : 'each ' + coin, 'primary'], lap() ? null : [chg === null ? '—' : (chg >= 0 ? '+' : '−') + (Math.abs(chg) * 100).toFixed(Math.abs(chg) < .1 ? 1 : 0) + '%', first ? 'since ' + day(first.ts_ms) : 'since', chg === null ? 'hint' : chg < 0 ? 'destructive' : null], [b ? grams(b.collateral_exact || b.collateral) : '—', 'behind it'], [b ? A.brief(A.exact(b, 'supply')) : '—', 'minted']]);
      const w = el('div', 'gl-line'); w.append(f); top.replaceChildren(w);
      const days = ((x.history.v && x.history.v.series) || []).map(q => ({ t: Date.parse(q.bucket), made: num(q.minted) || 0, gone: Math.abs(num(q.burned) || 0) })).filter(q => q.t);
      M.replaceChildren(C.headline(flip ? (document.documentElement.dataset.tall === 'short' ? 'TOKENS A GRAM' : 'TOKENS TO ONE GRAM OF ALPHA') : 'WHAT ONE IS WORTH', days.length ? 'Under it: minted up, burned down' : null), cv); if (plot) plot.set({ s: x.series, days, flip }); else plot = stage({ s: x.series, days, flip });
    }
    const stage = first => { let now = first; const s = Paint.stage(cv, (c, w, h) => drawPrice(c, w, h, now.s, now.days, now.flip)); ctx.cleanup(() => { if (s && s.stop) s.stop(); }); return { set: v => { now = v; if (s && s.draw) s.draw(); } }; };
    function holders(x) {
      const v = x.holders.v, list = (v && v.holders) || null, can = A.can(x.g, 'confiscate').ok, kids = [C.headline('WHO HOLDS IT', list ? many(list.length, 'holder') + (v.truncated ? ', the largest' : '') : null)];
      if (!list) { kids.push(C.missing(r, ['holders'], paint)); return H.replaceChildren(...kids); }
      const body = el('div', 'gl-body jb-body'), cols = [['Holder', 'minmax(0,2fr)'], ['Guild', 'minmax(0,1.3fr)'], ['Holds', '72px', 1], ['Share', '46px', 1], ['', can ? '62px' : '0px', 1]], share = q => (num(q.share) === null ? '—' : (q.share * 100 >= 10 ? Math.round(q.share * 100) : (q.share * 100).toFixed(1)) + '%');
      const nameOf = q => (q.kind === 'address' ? (q.known === false ? 'Not read' : 'Outside the game') : q.treasury ? 'THE TREASURY' : q.kind === 'guild' ? C.gname(q.id) : K.up(q.name || P.nameOf(q.id) || q.id));
      const keep = lap() ? [0, 2, 3, 4] : [0, 1, 2, 3, 4]; body.append(...C.table(keep.map(i => cols[i]), list.slice(0, 60).map(q => {
        const n = el('span', 'gl-who'); n.append(q.kind === 'player' ? C.pface(q.id, 20) : K.ic(q.kind === 'guild' ? 'guild' : 'link-out', 'sm', 'text-hint'), cut(K.L(nameOf(q), q.id === x.me ? 'primary' : q.kind === 'address' ? 'hint' : null)));
        const from = q.kind === 'address' ? q.address : q.id, seize = can && !q.treasury && q.id !== x.me ? K.name(K.link('SEIZE', e => { if (e) { e.preventDefault(); e.stopPropagation(); } show('seize', from); }, 'destructive'), 'Seize from ' + nameOf(q)) : small('');
        return { key: 'h' + (q.id || ''), label: nameOf(q), act: q.kind === 'address' || q.treasury ? null : () => Shell.open(q.id), cells: [n, q.treasury ? small('The guild', 'hint') : cut(small(q.guild_id ? (q.member === false ? 'Left for ' : '') + (q.guild_name || C.title(q.guild_id)) : '—', q.stance === 'rival' ? 'destructive' : 'hint')), A.units(q.amount), share(q), seize].filter((_, i) => keep.includes(i)) };
      }))); if (!list.length) body.append(small('Nobody holds it', 'hint')); if (v.unresolved) body.append(small(many(v.unresolved, 'holder') + ' could not be named', 'hint')); kids.push(body); X.swap(H, ...kids);
      P.learn(list.filter(q => q.kind === 'player').slice(0, 60).map(q => q.id), () => { if (ctx.alive()) { sig.hold = ''; paint(); } });
    }
    function lately(x) {
      const rows = ((x.history.v && x.history.v.series) || []).slice().reverse().filter(q => num(q.minted) || num(q.burned) || num(q.infused)), body = el('div', 'gl-form');
      for (const q of rows.slice(0, 12)) { const w = el('div', 'gl-row'), t = []; if (num(q.minted)) t.push(small('+' + A.units(q.minted_exact || q.minted), 'primary')); if (num(q.burned)) t.push(small('−' + A.units(String(q.burned_exact || q.burned).replace(/^-/, '')), 'warning')); if (num(q.infused)) t.push(small(grams(q.infused_exact || q.infused) + ' in', 'hint')); w.append(small(day(Date.parse(q.bucket)), 'hint'), K.sp(), ...t); body.append(w); }
      if (x.history.e) body.append(small('Not read', 'warning')); else if (!rows.length) body.append(small(x.history.v ? 'Nothing in 30 days' : 'Reading', 'hint')); return [C.headline(lap() ? 'MINTED' : 'MINTED AND BURNED', '30 days'), body];
    }
    const NEEDS = { mint: ['banks', 'stores'], send: ['stores'], fund: ['banks', 'stores', 'inventory', 'fund'], seize: ['banks'], fees: [], buy: ['banks', 'inventory'], redeem: ['banks', 'inventory'], convert: ['banks', 'inventory'] };
    function side(x) {
      const m = mode(); if (!m) return X.swap(T, ...lately(x)); if (sig.form === m + (mem.who || '')) return;
      const lack = NEEDS[m].filter(n => !r.data[n].v && !r.data[n].err), back = K.name(K.link('BACK', () => show(null)), 'Back to minted and burned'); if (lack.length) return T.replaceChildren(C.headline(TITLE[m], back), C.missing(r, lack, paint));
      sig.form = m + (mem.who || ''); T.replaceChildren(C.headline(TITLE[m], back), form);
      C.embed(ctx, form, c => (m === 'mint' ? A.mintForm(c, R, x) : m === 'seize' ? A.seizeForm(c, R, x, mem.who) : m === 'send' ? A.tokenSend(c, R, x) : m === 'fund' ? A.tokenBank(c, R, x, 'fund') : m === 'redeem' ? A.tokenBank(c, R, x, 'redeem') : m === 'fees' ? A.settings(c, Object.assign({}, R, { sub: 'command', rest: ['settings', 'money'] })) : A.tokenBuy(c, R, x, m === 'convert' ? 'convert' : true)));
    }
    function paint() {
      if (!ctx.alive()) return; const x = d(), k = (...n) => n.map(q => r.data[q].at + String(r.data[q].err || '')).join('|') + lap(); mid.hidden = right.hidden = !x;
      if (!x) return L.replaceChildren(C.guildless(r) ? C.homeless() : C.missing(r, ['over'], paint));
      const a = k('over', 'stores', 'inventory', 'banks') + mode(), b = k('over', 'banks', 'stores', 'history'), c = k('over', 'holders') + sig.hold; if (sig.acts !== a) { sig.acts = a; acts(x); } if (sig.head !== b) { sig.head = b; head(x); } if (sig.holders !== c) { sig.holders = c; holders(x); } side(x);
    }
    r.follow(ctx, ['over', 'banks', 'stores', 'history', 'holders', 'inventory', ...(mode() === 'fund' ? ['fund'] : [])], paint);
    r.get('fund').then(paint, () => {});
  }
  C.views.bank = bank;
})();
