/* Structs Desktop — Energy ▸ Market: everybody's offers as one picture and one list, what you rent, what you sell, and a
 * new offer drawn against the rest before it is opened.
 *
 *   #energy/market[/<10-N>]     on the market, one offer in hand
 *   #energy/market/rented       what you rent, and what has ended
 *   #energy/market/yours        your offers and who rents from them
 *   #energy/market/new[/<4-N>]  a new offer, from this station
 */
(function () {
  'use strict';
  const K = window.Kit, S = window.ConsoleServices, Paint = window.ConsolePaint, P = window.ConsoleParts, E = window.EnergyActs, EM = window.EnergyMath, G = window.ConsoleGrid, X = window.ConsoleEnergy;
  const { figure, chunk, scr, panel, door } = P, { R, data, by, title, called, swap, head, missing, n0, clamp, small, many, err, low, lap, go, at, button, words, cut, mw, grams, wait, secs, num, foot, after, isId } = X, { list: open_, most, price, seller, priceWord } = X.offers, el = K.el, up = K.up;
  const mem = { id: null, sort: 'cheap', mw: null, days: null, form: null };
  const me = () => (data.energy.v ? data.energy.v.player_id : null);
  const Q = P.reader({
    own: [() => S.energyProviders(), 60000],
    deals: [async () => { await R.get('energy'); return S.energyAgreements(me()); }, 45000],
    past: [async () => { await R.get('energy'); return S.rentalHistory(me()); }, 120000],
    banks: [() => S.guildBanks(), 300000],
    rented: [() => S.powerRented(), 300000],
  });
  const span = t => wait((num(t.duration_min) || 0) * secs()) + ' to ' + wait((num(t.duration_max) || 0) * secs());
  const pct = f => (f === null || f === undefined ? '—' : (f * 100).toFixed(1).replace(/\.0$/, '') + '%');
  /* What ending early holds back is in an offer's own chain record: read once, when one is looked at. */
  const PEN = new Map();
  const TABS = [['market', 'ON THE MARKET'], ['rented', 'YOU RENT'], ['yours', 'YOU SELL'], ['new', 'NEW OFFER']];

  /* Every offer a block: as wide as what it can still give, as high as it costs (ten times the price or more fills it,
     so prices close together look close together). `mine` is drawn among them. */
  function blocks(cv, list, state) {
    let spots = [];
    const stage = Paint.stage(cv, (x, w, h) => {
      const L = list(), st = state(); spots = []; if (!L.length) return; const C = Paint.colour, base = h - 15, top = 14, total = L.reduce((a, o) => a + o.mw, 0) || 1, root = L.some(o => o.mw / total > .9) || L.length > 6, W = L.map(o => (root ? Math.sqrt(o.mw) : o.mw)), sum = W.reduce((a, b) => a + b, 0) || 1;
      const gap = 3, free = w - gap * (L.length - 1), min = Math.min(20, free / L.length), logs = L.map(o => Math.log10(Math.max(o.price, 1e-9))), lo = Math.min(...logs), hi = Math.max(...logs), wide = W.map(v => Math.max(min, v / sum * free)), over = wide.reduce((a, b) => a + b, 0), fit = wide.map(v => v / over * free);
      x.font = '8px DirectiveZero'; x.textBaseline = 'top'; let px = 0;
      L.forEach((o, i) => { const bw = Math.max(4, Math.floor(fit[i])), bh = Math.max(8, Math.round((.61 + .78 * (logs[i] - (hi + lo) / 2) / Math.max(1, hi - lo)) * (base - top))), y = base - bh, on = o.id === st.id, mine = o.mine;
        x.fillStyle = C(mine ? 'accent-primary' : on ? 'surface-player-highlight' : 'border-subtle'); x.fillRect(px, y, bw, bh); if (on && !mine) { x.fillStyle = C('accent-primary'); const f = clamp((st.mw || 0) / Math.max(o.mw, 1), 0, 1); x.globalAlpha = .6; x.fillRect(px, y + Math.round(bh * (1 - f)), bw, Math.round(bh * f)); x.globalAlpha = 1; x.fillRect(px, y, bw, 2); }
        const say = t => { let s = t; while (s.length > 2 && x.measureText(s).width > bw - 6) s = s.slice(0, -1); return s === t ? t : s.length > 4 ? s.slice(0, -1) + '…' : ''; };
        const a = say(priceWord(o.price)); x.fillStyle = C(mine ? 'accent-primary' : 'text-body'); if (a) x.fillText(a, px + 1, Math.max(0, y - 11)); if (bh > 26) { x.fillStyle = C(mine ? 'surface-player-body' : 'text-body'); x.fillText(say(o.name), px + 4, y + 5); } if (bh > 38) { x.fillStyle = C(mine ? 'surface-player-body' : 'text-hint'); x.fillText((x.measureText(mw(o.mw)).width <= bw - 6 ? mw(o.mw) : ''), px + 4, y + 16); }
        spots.push([px, bw, o.id]); px += bw + gap; });
      x.fillStyle = C('border'); x.fillRect(0, base, w, 1); x.fillStyle = C('text-hint'); x.fillText('Cheapest', 0, base + 5); x.textAlign = 'right'; x.fillText('Wider is more power, higher is dearer', w, base + 5); x.textAlign = 'left';
    });
    stage.at = ev => { const r = cv.getBoundingClientRect(), px = (ev.clientX - r.left) * cv.clientWidth / r.width, s = spots.find(([a, b]) => px >= a && px <= a + b); return s ? s[2] : null; };
    return stage;
  }
  const blockOf = p => ({ id: p.id, name: low(seller(p)), mw: most(p), price: price(p) });

  Object.assign(X, { blocks, blockOf });

  X.views.market = function market(ctx) {
    const [a, b] = ctx.rest, tab = TABS.some(t => t[0] === a) ? a : 'market'; if (isId(a, 10)) mem.id = a;
    const main = chunk('eg-mainc', true), side = chunk('eg-rentc'), root = el('div', 'cm ar eg'), two = tab === 'market' || tab === 'new'; root.append(two ? panel('ar-main', main, side) : panel('ar-main', main)); if (tab === 'new') root.classList.add('eg-new'); ctx.host.append(root);
    let sig = {}; const reload = after(ctx, ['energy', 'market', 'over'], () => { for (const n of ['own', 'deals', 'past']) Q.get(n, true); sig = {}; paint(); });
    const tabs = () => { const d = Q.data.deals.v, o = Q.data.own.v, n = { rented: d ? (d.bought || []).length : null, yours: o ? (o.providers || []).length : null }, s = el('span', 'od-seg'); for (const [id, w] of TABS) { const x = at(door('od-sg' + (id === tab ? ' wr-on' : ''), low(w), go('#energy/market' + (id === 'market' ? '' : '/' + id))), 'tab' + id); if (id === tab) x.setAttribute('aria-current', 'page'); x.append(K.L(w + (n[id] ? ' ' + n0(n[id]) : ''))); s.append(x); } return s; };
    const hd = el('div', 'sui-screen-info fr-hd'), top = extra => { hd.replaceChildren(tabs(), K.sp(), ...(extra ? [extra.nodeType ? extra : el('span', '', extra)] : [])); return hd; };
    let paint = () => {};

    function buying() {
      const pic = scr('eg-mk'), list = scr('eg-tab'), form = scr(''), box = el('div', 'eg-mkb'), cv = el('canvas', 'eg-cv'), note = el('div', 'cm-note'); cv.setAttribute('role', 'img'); note.hidden = true; box.append(cv, note); pic.append(hd, box); main.append(pic, list); side.append(form);
      const sorted = () => { const L = open_(); return mem.sort === 'big' ? L.sort((x, y) => most(y) - most(x)) : mem.sort === 'long' ? L.sort((x, y) => (y.provider.duration_max || 0) - (x.provider.duration_max || 0)) : L; };
      const cur = () => { const all_ = (data.market.v && data.market.v.providers) || []; return all_.find(p => p.id === mem.id && (p.owner || {}).id !== me()) || open_()[0] || null; };
      const stage = blocks(cv, () => open_().filter(p => price(p) > 0).map(blockOf), () => ({ id: (cur() || {}).id, mw: ask(cur()).mw })); ctx.cleanup(() => stage.stop()); cv.addEventListener('click', ev => { const id = stage.at(ev); if (id) take(id); });
      const take = id => { mem.id = id; mem.mw = mem.days = null; try { history.replaceState(history.state, '', '#energy/market/' + id); } catch (e) { /* the address stays */ } sig = {}; paint(); };
      /* What you hold of what it is paid in; null while that is not read. */
      let coins = null, asked_ = false; const purse = t => { if (E.isAlpha(t.rate_denom, t.denom_label)) { const w = num((data.energy.v || {}).wallet_g); return w === null ? null : w * 1e6; } if (!asked_ && me()) { asked_ = true; E.soft(S.transferInventory(me())).then(r => { coins = r && !r.unread ? r.assets || [] : null; if (ctx.alive()) { sig = {}; paint(); } }); } return coins ? coins.filter(z => z && z.denom === t.rate_denom && !z.retained).reduce((n, z) => n + Number(z.amount_exact || z.amount || 0), 0) : null; };
      /* Why this much cannot be rented, in the offer's own figures; null when it can. */
      const whyNot = (p, q) => { const t = p.provider; if (!(q.mw > 0)) return 'Say how much power'; if (q.mw < q.lo) return 'Its least is ' + mw(q.lo); if (q.mw > Math.max(q.lo, q.hi)) return 'It has ' + mw(q.hi) + ' at most'; if (!EM.fitsStep(q.mw, t.rate_capacity)) return 'It is sold in steps of ' + mw(EM.stepW(t.rate_capacity)); const h = purse(t); return h !== null && Number(EM.cost(q.mw, q.blocks, t.rate_amount, t.rate_capacity)) > h ? 'You do not have that much' : null; };
      /* What is asked for: as typed, else what you are short of or a quarter of it, kept inside what this offer sells: whole steps, and no more than its station has. */
      const ask = p => { if (!p) return { mw: 0, blocks: 0 }; const t = p.provider, short = Math.max(0, -(num((data.energy.v || {}).headroom_mw) || 0)), lo = EM.least(num(t.capacity_min) || 1, t.rate_capacity), hi = EM.most(most(p), t.rate_capacity), want = short || Math.min(hi, Math.max(lo, hi / 4)), blk = mem.days !== null ? Math.round(mem.days * 86400 / secs()) : Math.round(86400 / secs()); return { mw: mem.mw !== null ? mem.mw : clamp(EM.least(want, t.rate_capacity), lo, Math.max(lo, hi)), blocks: clamp(blk, num(t.duration_min) || 0, num(t.duration_max) || blk), lo, hi }; };
      /* The least it can be rented for is more than you hold of its coin. */
      const poor = p => { const q = ask(p), h = purse(p.provider || {}); return h !== null && Number(EM.cost(q.lo, num(p.provider.duration_min) || 0, p.provider.rate_amount, p.provider.rate_capacity)) > h; };
      /* A price as its seller asks it: in their own coin, with what that is in Alpha under it. */
      const coinPrice = p => { const t = p.provider || {}; return E.isAlpha(t.rate_denom, t.denom_label) || !(num(t.rate_amount) > 0) ? null : E.coin(Number(Number(EM.cost(1e6, Math.round(86400 / secs()), t.rate_amount, t.rate_capacity)).toPrecision(3)), t.rate_denom, t.denom_label, null, t.denom_display).textContent; };
      const asked = (p, tone) => { const c = coinPrice(p); if (!c) return small(priceWord(price(p)), tone); return words(cut(small(c, tone)), cut(small('Worth ' + priceWord(price(p)), 'hint'))); };
      const state = p => { const t = p.provider || {}; return (p.owner || {}).id === me() ? ['Yours', 'primary'] : E.rentable(p) ? (most(p) < (num(t.capacity_min) || 1) ? ['No power left', 'warning'] : poor(p) ? ['Cannot pay', 'warning'] : ['Anyone', 'hint']) : [low(E.shut(p)), 'warning']; };
      function paintForm() {
        /* An address that names an offer of yours is that offer's page: it is never something to rent, and never another's quote. */
        const named = isId(a, 10) && ((data.market.v || {}).providers || []).find(z => z.id === a); if (named && me() && (named.owner || {}).id === me()) { mem.id = null; return void setTimeout(() => { if (ctx.alive()) window.location.replace('#energy/market/@' + a); }, 0); }
        const p = cur(); if (!p) return swap(form, head('RENT'), data.market.v ? K.empty('NOTHING FOR RENT') : missing(['market'], paint));
        const t = p.provider, L = open_(), ok = L.some(x => x.id === p.id), out = el('div'), rent = at(button('RENT', 'primary', () => { const q = ask(p); E.rentTicket(ctx, p, data.energy.v || {}, { mw: q.mw, blocks: q.blocks }); }), 'rent'); rent.classList.add('wr-go');
        const tell = () => { const q = ask(p), cost = EM.cost(q.mw, q.blocks, t.rate_amount, t.rate_capacity), wallet = purse(t), short = wallet !== null && Number(cost) > wallet, bad = whyNot(p, q), pen = PEN.get(p.id); const c = el('span', 'cm-big' + (short ? ' sui-text-destructive' : '')), word = E.isAlpha(t.rate_denom, t.denom_label) ? grams(Number(cost)) : E.coin(cost, t.rate_denom, t.denom_label, null, t.denom_display).textContent; figure(c, word); if (word.length > 9) c.className = c.className.replace('cm-big', 'fr-n');
          const kv = (k, v, tone) => { const x = el('div', 'eg-kv'); x.append(small(k, 'hint'), v.nodeType ? v : small(v, tone)); return x; };
          K.put(out, el('div', 'eg-say'), kv('Lasts', wait(q.blocks * secs())), wallet !== null ? kv('You have', E.isAlpha(t.rate_denom, t.denom_label) ? grams(wallet) : E.coin(Math.floor(wallet), t.rate_denom, t.denom_label, null, t.denom_display).textContent, short ? 'destructive' : '') : null, kv('If you end it early', pen === undefined ? '—' : pen ? 'Lose ' + pct(pen) + ' of the rest' : 'The rest comes back', pen ? 'warning' : ''), kv('Its least and most', mw(q.lo) + ' to ' + mw(q.hi)), kv('Its terms', span(t)), ok && bad ? small(bad, 'warning') : null); out.firstChild.append(c, small('in all', 'hint')); K.disable(rent, !ok || !!bad); rent.textContent = bad ? 'RENT' : 'RENT ' + mw(q.mw); stage.draw(); };
        if (!PEN.has(p.id)) E.soft(E.providerRecord(p.id)).then(r => { if (r && !r.unread) { PEN.set(p.id, E.frac(r.consumerCancellationPenalty) || 0); if (ctx.alive() && cur() === p) tell(); } });
        const q = ask(p), amt = G.amount('Power to rent', q.mw, v => { mem.mw = v || 0; tell(); }), id = el('div', 'eg-who'), page = at(door('wr-door', 'Its page', () => window.Shell.open(p.id)), 'page'); page.append(K.L(p.id, 'accent'));
        const D = v => () => { mem.days = v; sig.form = ''; paint(); }, dmin = (num(t.duration_min) || 0) * secs() / 86400, dmax = (num(t.duration_max) || 0) * secs() / 86400, days = el('span', 'od-seg'), now = q.blocks * secs() / 86400, opt = [['SHORTEST', dmin], ...[1, 7, 30].filter(v => v > dmin && v < dmax).map(v => [v + (v === 1 ? ' DAY' : ' DAYS'), v]), ['LONGEST', dmax]]; for (const [w, v] of opt.slice(0, 5)) { const x = at(door('od-sg' + (Math.abs(now - v) < 1e-3 ? ' wr-on' : ''), w, D(v)), 'd' + w); x.append(K.L(w)); days.append(x); } days.style.flexWrap = 'wrap';
        id.append(K.pp((p.owner || {}).pfp_attrs, 48), words(cut(K.L(seller(p))), figure(el('span', 'fr-n eg-ask'), coinPrice(p) || priceWord(price(p))), small('a kW, a day' + (coinPrice(p) ? ', worth ' + priceWord(price(p)) : ''), 'hint')));
        const s = state(p); swap(form, head('RENT FROM ' + seller(p), page), id, ok ? null : small(s[0], s[1]), small('Power'), amt, small('For how long'), days, out, foot(K.sp(), rent)); tell();
      }
      paint = () => {
        if (!ctx.alive()) return; const m = data.market.v, L = sorted(), p = cur(), k = [data.market.at, data.energy.at, Q.data.own.at, Q.data.deals.at, mem.sort, p && p.id, lap()].join('|');
        const mw_ = L.reduce((n, x) => n + most(x), 0); note.hidden = L.some(x => price(x) > 0); if (!note.hidden) K.put(note, m ? K.L('NOTHING FOR RENT', 'hint') : missing(['market'], paint));
        if (k !== sig.list) { sig.list = k; top(L.length ? lap() ? n0(L.length) + ' FOR RENT' : n0(L.length) + ' FOR RENT, ' + up(mw(mw_)) : ''); const rest = ((m && m.providers) || []).filter(x => !L.includes(x) && (x.owner || {}).id !== me()), own = ((m && m.providers) || []).filter(x => (x.owner || {}).id === me()).length, row = x => { const t = x.provider || {}, mine = (x.owner || {}).id === me(), z = at(door('eg-tr' + (p && x.id === p.id ? ' wr-on' : ''), seller(x) + ', ' + priceWord(price(x)) + ' a kW a day, ' + mw(most(x)), () => (mine ? window.Shell.open(x.id) : take(x.id))), x.id), w = el('span', 'eg-who'), s = state(x), dim = L.includes(x) ? '' : 'hint'; w.append(K.pp((x.owner || {}).pfp_attrs, 24), cut(K.L(mine ? 'YOU' : seller(x), dim))); z.append(w, asked(x, dim || (x === open_()[0] ? 'primary' : '')), small(mw(most(x)), dim), small(span(t), 'hint'), small(...s)); return z; };
          const th = el('div', 'sui-screen-info eg-tr eg-th'); for (const [w, id] of [['SELLER'], [lap() ? 'PRICE' : 'A KW, A DAY', 'cheap'], [lap() ? 'LEFT' : 'HAS LEFT', 'big'], ['TERM', 'long'], [lap() ? 'WHO' : 'WHO MAY RENT']]) { if (!id) th.append(el('span', '', w)); else { const z = at(door('wr-door', 'Sort by ' + low(w), () => { mem.sort = id; paint(); }), 'sort' + id); z.append(K.L(w, mem.sort === id ? null : 'accent')); th.append(z); } }
          const body = el('div', 'jb-body eg-stl'); body.append(...L.map(row), ...rest.map(row)); if (own) { const y = at(door('wr-door', 'Your offers', go('#energy/market/yours')), 'ownoffers'); y.append(K.L(up(many(own, 'offer')) + ' OF YOURS', 'accent')); y.style.padding = 'var(--spacing-sm) var(--spacing-md)'; body.append(y); } if (!body.childNodes.length) body.append(m ? K.empty('NOTHING FOR RENT') : missing(['market'], paint)); swap(list, th, body); }
        const f = [data.market.at, data.energy.at > 0, p && p.id].join('|'), typing = form.contains(document.activeElement) && /INPUT|SELECT/.test(document.activeElement.tagName); if (f !== sig.form && !(sig.form && typing)) { sig.form = f; paintForm(); }
        cv.setAttribute('aria-label', many(L.length, 'offer') + ', cheapest first'); stage.draw();
      };
    }

    function renting() {
      const box = scr('eg-tab'), old = scr('eg-tab'); main.append(box, old);
      paint = () => {
        if (!ctx.alive()) return; const d = Q.data.deals.v, h = Q.data.past.v, g = by(X.grid()), k = [Q.data.deals.at, Q.data.past.at, Q.data.own.at, data.over.at, lap()].join('|'); if (k === sig.k) return; sig.k = k;
        const rows = ((d && d.bought) || []).slice().sort((x, y) => x.blocks_remaining - y.blocks_remaining), sum = rows.reduce((n, x) => n + (num(x.capacity) || 0), 0), body = el('div', 'jb-body eg-stl'); top(rows.length ? up(mw(sum)) + ' RENTED' : '');
        for (const r of rows) { const left = r.blocks_remaining * secs(), al = g && (g.allocations || []).find(z => z.id === r.allocation_id), st = al && al.destination ? g.by.get(al.destination) || { id: al.destination } : null, x = el('div', 'eg-card'), c = el('span', 'eg-soldc'), bar = el('span', 'fr-bar'), i = el('b'), len = Math.max(1, r.end_block - r.start_block); i.style.width = clamp(r.blocks_remaining / len * 100, 0, 100) + '%'; if (left < 86400) i.classList.add('fr-red'); bar.append(i); c.append(small(left > 0 ? 'Ends in ' + wait(left) : 'Ended', left < 86400 ? 'warning' : ''), bar);
          x.append(words(cut(K.L('FROM ' + G.nameWords(r.counterparty))), small(st ? 'Lands on ' + called(st) : 'Lands nowhere', st ? 'hint' : 'warning')), figure(el('span', 'fr-n'), mw(r.capacity)), c, at(button('EXTEND', left < 86400 ? 'primary' : 'secondary', () => window.Shell.open(r.id, 'extend')), 'x' + r.id), at(button('OPEN', 'secondary', () => window.Shell.open(r.id)), 'o' + r.id)); body.append(x); }
        if (!rows.length) body.append(d ? K.empty('YOU RENT NOTHING') : wait_('deals')); const f = foot(K.sp(), at(button('RENT POWER', 'primary', go('#energy/market')), 'rent')); f.style.padding = '0 var(--spacing-md) var(--spacing-md)'; swap(box, hd, body, f);
        const past = (h && h.rentals) || [], pb = el('div', 'jb-body eg-stl'); for (const r of past.slice(0, 40)) { const x = at(door('eg-tr', 'Rental ' + r.id, () => window.Shell.open(r.id)), r.id); x.append(K.L(r.id), small('Offer ' + (r.provider || '—'), 'hint'), small(mw(r.capacity)), el('span'), small(low(E.endedAgo(r.end, h.height, secs()).textContent), 'hint')); pb.append(x); } if (!past.length) pb.append(h ? K.empty('NONE HAS ENDED') : wait_('past')); swap(old, head('ENDED'), pb);
      };
    }
    const wait_ = n => { const bad = Q.data[n].err, x = el('div', 'eg-none'); x.append(K.L(bad ? 'NOT READ' : 'READING', bad ? 'warning' : 'hint')); if (bad) x.append(small(bad, 'hint'), button('TRY AGAIN', 'secondary', () => Q.get(n, true))); return x; };

    function selling() {
      const box = scr('eg-tab'), who = scr('eg-tab'); main.append(box, who);
      paint = () => {
        if (!ctx.alive()) return; const o = Q.data.own.v, d = Q.data.deals.v, g = by(X.grid()), k = [Q.data.own.at, Q.data.deals.at, data.over.at, data.market.at, lap()].join('|'); if (k === sig.k) return; sig.k = k;
        const rows = ((o && o.providers) || []).slice().sort((x, y) => (y.access === 'openMarket') - (x.access === 'openMarket') || (y.sold_mw || 0) - (x.sold_mw || 0)), body = el('div', 'jb-body eg-stl'), stations = (g && g.stations) || [], inc = data.energy.v && data.energy.v.selling && num(data.energy.v.selling.income_g_day); top(inc ? small(grams(inc * 1e6) + ' a day', 'primary') : '');
        for (const p of rows) { const st = E.offerState(p, stations), s = g && g.by.get(p.substation_id), card = ((data.market.v && data.market.v.providers) || []).find(z => z.id === p.id), x = el('div', 'eg-card'), c = el('span', 'eg-soldc'), bar = el('span', 'fr-bar'), i = el('b'), cash = (p.earnings || []).filter(z => Number(z.amount) > 0); i.style.width = clamp((p.sold_mw || 0) / Math.max(1, p.capacity_max || 1) * 100, 0, 100) + '%'; bar.append(i); c.append(cut(small(p.sold_mw ? mw(p.sold_mw) + ' of ' + mw(p.capacity_max) : 'None of ' + mw(p.capacity_max))), bar);
          const tone = st[1] === 'default' ? 'hint' : st[1], earned = words(small('Earned', 'hint'), cash.length ? small(cash.slice(0, 1).map(z => (E.isAlpha(z.denom) ? grams(Number(z.amount)) : E.coin(z.amount, z.denom).textContent)).join(), 'primary') : small('Nothing yet', 'hint')); earned.style.flex = '0 1 130px';
          x.append(words(cut(K.L(s ? title(s) : p.substation_id || p.id)), cut(small('Offer ' + p.id + ', ' + low(st[0]), tone))), words(small('A kW, a day', 'hint'), figure(el('span', 'fr-n'), card ? priceWord(price(card)) : '—')), c, earned, ...(cash.length ? [at(button('COLLECT', 'primary', () => E.providerAct(ctx, me(), p, 'withdraw', {})), 'c' + p.id)] : []), at(button('OPEN', 'secondary', () => window.Shell.open(p.id)), 'o' + p.id)); body.append(x); }
        if (!rows.length) body.append(o ? K.empty('YOU SELL NOTHING') : wait_('own')); const f = foot(K.sp(), at(button('NEW OFFER', 'primary', go('#energy/market/new')), 'new')); f.style.padding = '0 var(--spacing-md) var(--spacing-md)'; swap(box, hd, body, f);
        const sold = ((d && d.sold) || []).slice().sort((x, y) => x.blocks_remaining - y.blocks_remaining), rb = el('div', 'jb-body eg-stl'); for (const r of sold) { const x = at(door('eg-tr', 'Rental ' + r.id, () => window.Shell.open(r.id)), r.id), left = r.blocks_remaining * secs(); x.append(cut(K.L(G.nameWords(r.counterparty))), small('Offer ' + r.provider_id, 'hint'), small(mw(r.capacity)), small('Ends in ' + wait(left), left < 86400 ? 'warning' : 'hint'), small(r.id, 'hint')); rb.append(x); } if (!sold.length) rb.append(d ? K.empty('NOBODY RENTS FROM YOU') : wait_('deals')); who.classList.toggle('eg-few', !sold.length); swap(who, head('WHO RENTS FROM YOU', sold.length ? up(mw(sold.reduce((n, z) => n + (num(z.capacity) || 0), 0))) : ''), rb);
      };
    }

    /* A new offer, against everybody else's as it is written. */
    function offering() {
      const pic = scr('eg-mk'), form = scr('eg-tab'), tell = scr(''), box = el('div', 'eg-mkb'), cv = el('canvas', 'eg-cv'); cv.setAttribute('role', 'img'); cv.setAttribute('aria-label', 'Your offer among the others, cheapest first'); box.append(cv); pic.append(hd, box); main.append(pic, form); side.append(tell);
      let F = null, seen = null, n = 0, timer = 0, g = null; ctx.cleanup(() => clearTimeout(timer));
      const mine = () => ({ id: 'you', name: 'You', mw: F ? F.st.max : 0, price: F ? F.price() : 0, mine: true }), stage = blocks(cv, () => { const L = open_().filter(p => price(p) > 0).map(blockOf); if (F && F.price() > 0) L.push(mine()); return L.sort((x, y) => x.price - y.price); }, () => ({ id: 'you' })); ctx.cleanup(() => stage.stop()); cv.style.cursor = 'default';
      const go_ = at(button('OPEN THE OFFER', 'primary', () => E.grid.gridTicket(ctx, g, { title: 'Open an offer', verb: 'OPEN THE OFFER', act: 'offer', done: 'OFFER OPEN', w: 400, rows: F.summary(), args: F.args, extra: F.extra, after: () => { reload(); window.Shell.go('#energy/market/yours'); } })), 'go'); go_.classList.add('wr-go');
      function run(now) { clearTimeout(timer); const k = ++n; stage.draw(); say(true); timer = setTimeout(async () => { const q = F.args(); let r = null, bad = null; try { r = q ? await S.gridPreview('offer', q) : null; } catch (e) { bad = err(e); } if (k !== n || !ctx.alive()) return; seen = { r, bad, none: !q }; say(false); }, now === true ? 0 : 250); }
      function say(busy) {
        const L = open_().filter(p => price(p) > 0), pr = F.price(), line = L.filter(p => price(p) < pr).length + 1, r = !busy && seen && seen.r, day = pr * (F.st.max / 1e6), kv = (k, v, tone) => { const x = el('div', 'eg-kv'); x.append(small(k, 'hint'), v.nodeType ? v : small(v, tone)); return x; }, big = figure(el('span', 'cm-big sui-text-primary'), grams(Number((day * 1e6).toPrecision(3)))), sayB = el('div', 'eg-say'); sayB.append(big, small('a day, all of it rented', 'hint'));
        const bad = seen && !busy ? seen.bad || (r && r.ok !== true ? (r.problems || []).join('. ') || 'Not possible' : seen.none ? F.why() || 'Its terms do not add up' : null) : null, rows = r ? [...E.grid.effectRows(g, r), ...F.extra(r)].filter(z => z && z[1]) : []; K.disable(go_, !r || r.ok !== true);
        const st = el('div', 'eg-steps jb-body'); for (const [k, v, t] of rows) st.append(kv(low(k), v.nodeType ? v : low(String(v)), t)); swap(tell, head('YOUR OFFER'), sayB, kv('Among the others', L.length ? ['Cheapest', '2nd cheapest', '3rd cheapest'][line - 1] || line + 'th cheapest' : 'The only one', line === 1 ? 'primary' : ''), L[0] ? kv('The cheapest asks', priceWord(price(L[0]))) : null, kv('Before any go dark', mw(F.over()), F.st.max > F.over() ? 'warning' : ''), st, bad ? (x => { x.classList.add('eg-why'); return x; })(small(low(bad), 'destructive')) : null, foot(K.sp(), go_));
      }
      paint = () => {
        if (!ctx.alive()) return; g = by(X.grid()); top(''); if (!g || !data.energy.v || !(Q.data.banks.v || Q.data.banks.err)) { if (!F) { swap(form, missing(['over', 'energy'], paint)); swap(tell, head('YOUR OFFER')); } return; } if (F) return stage.draw();
        F = E.offerForm(g, { banks: Q.data.banks.v, e: data.energy.v, station: isId(b, 4) ? b : null }); if (!F.st.src) { F = null; swap(form, K.empty('NO STATION OF YOURS HAS POWER TO SELL'), foot(K.sp(), at(button('BUILD A STATION', 'primary', go('#energy/stations/build')), 'build'))); return swap(tell, head('YOUR OFFER')); }
        /* Opened at the cheapest price there is: what anyone would check first. */
        const L = open_().filter(p => price(p) > 0); if (L[0]) F.open(Number(Number(price(L[0])).toPrecision(3)));
        const grid = el('div', 'eg-nof'); for (const [k, v] of F.fields(run)) { const x = el('div', 'eg-nf' + (/WHO|STATION/.test(k) ? ' eg-wide' : '')); x.append(small(low(k).replace('kw', 'kW'), 'hint'), v); grid.append(x); } swap(form, head('ITS TERMS'), grid); run(true);
      };
    }

    ({ market: buying, rented: renting, yours: selling, new: offering })[tab]();
    R.follow(ctx, ['market', 'energy', 'over'], () => paint()); Q.follow(ctx, tab === 'new' ? ['banks', 'own', 'deals'] : ['own', 'deals', ...(tab === 'rented' ? ['past'] : [])], () => paint());
  };
})();
