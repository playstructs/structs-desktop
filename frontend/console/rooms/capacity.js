/* Structs Desktop — Energy ▸ Capacity: more power, or what to do with the power you have. Rent it, infuse Alpha, ask your
 * guild, give it to a station or sell it; each is tried on against the chain's own preview before anything is signed.
 * Under it, what the next day does to what you have spare.
 */
(function () {
  'use strict';
  const K = window.Kit, S = window.ConsoleServices, Paint = window.ConsolePaint, P = window.ConsoleParts, E = window.EnergyActs, M = window.ReactorMath, EM = window.EnergyMath, G = window.ConsoleGrid, X = window.ConsoleEnergy;
  const { figure, chunk, scr, panel, door } = P, { R, data, by, title, called, brief, swap, head, missing, pic, n0, clamp, small, many, err, low, lap, go, at, button, words, cut, mw, watts, grams, wait, clock, secs, num, facts, foot, after } = X, el = K.el, up = K.up, isId = E.isId;
  const mem = { opt: null, offer: null, alpha: null, into: null, to: null, give: null, from: null, kind: 'dynamic', sell: null, day: null };
  const DAY = 86400;

  /* What there is to rent, cheapest first: open to you, somebody else's, and with power left to give. */
  const most = p => { const t = p.provider || {}, l = num(t.station_available_mw), m = num(t.capacity_max) || 0; return l === null ? m : Math.min(m, l); };
  const price = p => num((p.provider || {}).alpha_per_kw_day);
  function offers() {
    const m = data.market.v, me = data.energy.v && data.energy.v.player_id; if (!m || !Array.isArray(m.providers)) return [];
    return m.providers.filter(p => E.rentable(p) && (p.owner || {}).id !== me && price(p) !== null && most(p) >= Math.max(1, num(p.provider.capacity_min) || 1)).sort((a, b) => price(a) - price(b));
  }
  const seller = p => { const o = p.owner || {}; return o.id ? G.nameWords(o.id, o.name && o.name !== o.id ? o.name : null) : up(o.name || p.id); };
  /* A price: what a kW costs a day, to three figures. */
  const priceWord = v => (num(v) === null ? '—' : v === 0 ? 'Free' : grams(Number(Number(v * 1e6).toPrecision(3))));

  X.offers = { list: offers, most, price, seller, priceWord };
  X.views.capacity = function capacity(ctx) {
    if (ctx.rest[0]) { mem.opt = ctx.rest[0]; const v = ctx.rest[1]; if (mem.opt === 'infuse' && /^\d{1,12}$/.test(v || '')) mem.alpha = Number(v); if (mem.opt === 'give' && isId(v, 4)) { mem.to = v; const q = E.askOf(ctx); mem.give = q.give || q.need || mem.give; mem.who = q.who; mem.need = q.need; } if (mem.opt === 'give' && isId((ctx.query || {}).from)) mem.from = ctx.query.from; if (mem.opt === 'rent' && isId(v, 10)) mem.offer = v; if (mem.opt === 'day') mem.day = v || null; }
    const side = chunk('wr-listc eg-chc'), main = chunk('eg-mainc', true), list = scr('eg-chs'), top = scr('eg-try'), day = scr('eg-day'), root = el('div', 'cm ar eg');
    side.append(list); main.append(top, day); root.append(panel('ar-main', side, main)); ctx.host.append(root);
    const dh = el('div', 'sui-screen-info fr-hd'), cv = el('canvas', 'eg-hours'), dn = el('div', 'cm-note'), db = el('div', 'eg-dayb'); cv.setAttribute('role', 'img'); dn.hidden = true; db.append(cv, dn); day.append(dh, db);
    let sig = {}, stage = null, turn = 0, day_ = null;
    const g = () => by(X.grid()), me = () => (g() ? g().player_id : null), src = id => (g() ? (g().sources || []).find(s => s.id === (id || me())) : null), safe = s => G.safe(g(), s),
      /* What you truly have over (below nothing: short), and what of it can be given. */
      over = () => { const s = src(), h = num(e().headroom_mw); return h === null ? (s ? num(s.spare_mw) || 0 : 0) : h; }, spare = () => { const s = src(); return s ? safe(s) : 0; };
    const e = () => data.energy.v || {}, home = () => { const o = data.over.v, s = o && o.home && g().by.get(o.home); return s || null; };
    const have = () => { const d = data.infusions.v, c = d && (d.candidates || []).find(x => x.player_id === d.player_id); return c ? Math.floor(c.alpha_ualpha / 1e6) : num(e().wallet_g) === null ? null : Math.floor(e().wallet_g); };
    const keep = () => { const a = data.infusions.v && data.infusions.v.auto_infuse; return a && num(a.keep_grams) ? a.keep_grams : 0; };
    const gens = () => ((data.infusions.v && data.infusions.v.infusions) || []).filter(h => h.player_id === data.infusions.v.player_id && h.destination_type !== 'reactor' && !h.destroyed && isId(h.destination_id, 5)).filter((h, i, L) => L.findIndex(q => q.destination_id === h.destination_id) === i);
    /* What to try first: a tenth of what you have, never more than the reactor it goes into has room for. */
    const first = () => {
      const base = Math.max(0, Math.min((have() || 0) - keep(), Math.max(100, Math.floor((have() || 0) / 10)))), d = data.infusions.v; if (!d || !base || isId(mem.into, 5)) return base;
      const of = x => (x === null ? Infinity : Math.floor(x / 1e6)), r = isId(mem.into, 3) ? (d.reactors || []).find(x => x.id === mem.into) : null; if (r) { const n = of(M.room(r)); return n > 0 ? Math.min(base, n) : base; }
      const L = M.choice(d, Math.round(base * 1e6)); if (L.some(x => x.state === 'ok')) return base; const n = Math.max(0, ...L.filter(x => x.state === 'over').map(x => of(x.room_u))); return n > 0 ? Math.min(base, n) : base;
    };
    const alpha = () => (mem.alpha !== null ? (mem.alpha > 0 ? mem.alpha : 0) : first());
    /* Reactors worth offering: the one that adds most, your guild's, and the next ones after it. */
    const places = () => { const d = data.infusions.v; if (!d) return []; const L = M.choice(d, Math.round(alpha() * 1e6)).filter(x => x.state === 'ok' || x.state === 'over').sort((a, b) => (a.state === 'over') - (b.state === 'over') || (num(b.adds_mw) || 0) - (num(a.adds_mw) || 0)); return L; };
    const into = () => { const L = places(), gg = gens(); return isId(mem.into, 5) && gg.some(h => h.destination_id === mem.into) ? mem.into : isId(mem.into, 3) && data.infusions.v && (data.infusions.v.reactors || []).some(r => r.id === mem.into) ? mem.into : (L[0] && L[0].r.id) || (gg[0] && gg[0].destination_id) || null; };
    /* Stations worth giving to: where the dark are, then yours, then the ones you already feed. */
    const stations = () => { const o = g(); if (!o) return []; const lit = s => (s.dark || 0) > 0 && num(s.dark_give_mw) !== null && num(s.dark_give_mw) <= spare(); /* first those you can light */ const fed = new Set((o.allocations || []).filter(a => a.source === me()).map(a => a.destination)); return (o.stations || []).filter(s => !s.closing && (s.ours || s.yours || fed.has(s.id) || s.id === data.over.v.home || s.id === mem.to)).sort((a, b) => (b.id === mem.to && !!mem.who) - (a.id === mem.to && !!mem.who) || lit(b) - lit(a) || (b.dark || 0) - (a.dark || 0) || (b.yours || 0) - (a.yours || 0) || (b.connections || 0) - (a.connections || 0)); };
    const target = () => { const o = g(); return o && ((mem.to && o.by.get(mem.to)) || stations()[0]) || null; };
    const givers = () => ((g() && g().sources) || []).filter(s => (safe(s) > 0 || (s.id === mem.from && s.spare_mw > 0)) && s.id !== (target() || {}).id), giver = () => givers().find(s => s.id === mem.from) || givers().find(s => s.id === me()) || givers()[0] || null;
    /* Its cap holds each player's share under what the dark ones need: no gift lights them. */
    const held = t => !!t && (t.dark || 0) > 0 && 'dark_give_mw' in t && num(t.dark_give_mw) === null;
    const amount = () => { const s = giver(), t = target(), cap = s ? safe(s) : 0; if (mem.kind === 'automated') return s ? num(s.capacity_mw) || 0 : 0; if (mem.give !== null) return mem.give; const need = t && 'dark_give_mw' in t ? Math.ceil((num(t.dark_give_mw) || 0) / 1000) * 1000 : t && t.dark_need_mw && t.connections ? Math.ceil((t.dark_need_mw - (t.share_mw || 0)) * t.connections / 0.9 / 1000) * 1000 : 0; return held(t) || need > cap ? 0 : Math.floor((need > 0 ? need : cap / 4) / 1000) * 1000; };
    const sellers = () => ((g() && g().sources) || []).filter(s => s.kind === 'substation' && s.spare_mw > 0).sort((a, b) => b.spare_mw - a.spare_mw);
    const inGuild = () => !!(data.infusions.v && isId(data.infusions.v.guild_id, 0));
    const choice = () => { const ok = ['rent', 'infuse', 'ask', 'give', 'sell']; if (ok.includes(mem.opt)) return mem.opt; const short = (num(e().headroom_mw) || 0) < 0; return short ? ((have() || 0) >= 1 ? 'infuse' : inGuild() ? 'ask' : 'rent') : spare() > 0 ? 'give' : 'infuse'; };
    const set = q => { Object.assign(mem, q); sig.top = ''; paint(); };
    after(ctx, ['over', 'mine', 'energy', 'infusions', 'market', 'outlook'], () => { sig.top = ''; paint(); });

    /* Your own offers: how many, and how many anybody can rent from. */
    const offered = () => { const L = ((data.market.v && data.market.v.providers) || []).filter(p => (p.owner || {}).id === me()), n = L.filter(E.rentable).length; return !L.length ? '' : many(L.length, 'offer') + (n === L.length ? ' open' : n ? ', ' + n0(n) + ' open' : ', none open'); };
    function paintList() {
      const c = choice(), o = offers(), d = data.infusions.v, t = target(), rows = [];
      const row = (id, icon, name, big, sub, res, tone) => { const x = at(door('eg-ch' + (c === id ? ' wr-on' : ''), low(name) + ', ' + big + ', ' + sub, () => { set({ opt: id }); try { history.replaceState(history.state, '', '#energy/capacity/' + id); } catch (er) { /* the address stays */ } }), id), w = words(cut(K.L(name)), figure(el('span', 'cm-big'), big), cut(small(sub, 'hint'))); if (res) w.append(cut(small(res, tone))); x.setAttribute('aria-pressed', String(c === id)); x.append(pic(icon, lap() ? 32 : 48), w); rows.push(x); };
      const best = o[0], top_ = places()[0], a = alpha(), adds = into() && isId(into(), 5) ? a * 1e6 * (num((gens().find(h => h.destination_id === into()) || {}).ratio) || 0) : (places().find(x => x.r.id === into()) || top_ || {}).adds_mw;
      row('rent', 'rental', 'RENT POWER', best ? mw(Math.max(...o.map(most))) : '—', best ? 'Most in one offer' : data.market.err ? 'Not read' : data.market.v ? 'Nothing for rent' : 'Reading', best ? 'From ' + priceWord(price(best)) + ' a kW, a day' : '', 'hint');
      row('infuse', 'reactor', 'INFUSE', d && a > 0 && num(adds) !== null ? '+' + mw(adds) : '—', d ? (a > 0 ? 'For ' + grams(a * 1e6) : 'No Alpha to spare') : data.infusions.err ? 'Not read' : 'Reading', d && have() !== null ? 'You have ' + grams(have() * 1e6) : '', 'hint');
      if (inGuild()) row('ask', 'guild', 'ASK YOUR GUILD', 'Free', (num(e().headroom_mw) || 0) < 0 ? 'You are ' + mw(-e().headroom_mw) + ' short' : 'An officer decides', '', 'hint');
      row('give', 'share', 'GIVE TO A STATION', mw(spare()), 'Yours to give', t && t.dark ? n0(t.dark) + ' dark on ' + called(t) : '', 'warning');
      const s = sellers(), sum = s.reduce((n, q) => n + q.spare_mw, 0); row('sell', 'more', 'SELL POWER', s.length ? mw(sum) : '—', s.length ? 'Left on ' + many(s.length, 'station') : 'No station of yours to sell from', offered(), 'hint');
      swap(list, ...rows);
    }

    /* The picture over a choice: where it comes from, what flows, and what you have before and after. */
    function flowPic(o) {
      const box = el('div', 'eg-pic'), c = el('canvas', 'eg-pipe'), t = el('div', 'eg-tank'), b = el('b'), i = el('i'), say = el('span', 'eg-spare'), top_ = Math.max(o.now, o.after === null ? 0 : o.after, 1);
      b.style.height = clamp(o.now / top_ * 100, 0, 100) + '%'; if (o.after !== null) { i.style.height = clamp(o.after / top_ * 100, 0, 100) + '%'; i.hidden = false; } else i.hidden = true; t.append(b, i);
      say.append(small(o.word || 'Spare now', 'hint'), watts(o.now, null, 'cm-big'), small(o.after === null ? '' : mw(o.after) + ' after', o.after < o.now ? 'warning' : 'primary'));
      box.append(...(o.out ? [say, t, c, o.art] : [o.art, c, say, t])); if (stage) { stage.stop(); stage.on = false; }
      stage = Paint.stage(c, (x, w, h, tm) => { const tall = o.flow ? clamp(Math.round(4 + 26 * Math.sqrt(o.flow / Math.max(top_, o.flow))), 4, 30) : 2, y = Math.round((h - tall) / 2); x.fillStyle = Paint.colour(o.flow ? 'surface-player-highlight' : 'border-subtle'); x.fillRect(0, y, w, tall); x.fillStyle = Paint.colour('accent-primary'); if (o.flow) for (let j = 0; j < Math.ceil(tall / 9); j++) for (let p = (tm * 60 + j * 17) % 30; p < w; p += 30) x.fillRect(Math.round(p), y + Math.round((j + .5) * tall / Math.ceil(tall / 9)) - 1, 4, 2); });
      stage.moving(!!o.flow); return box;
    }
    const cards = (L, on, act) => { const b = el('div', 'wr-picks eg-picks'); b.append(...L.map(q => { const x = at(door('wr-pick' + (q.id === on ? ' wr-on' : ''), q.says || q.name, () => act(q.id)), 'pick' + q.id), l1 = el('span', 'wr-pt'), l2 = el('span', 'wr-pt'); x.setAttribute('aria-pressed', String(q.id === on)); l1.append(cut(K.L(q.name))); l2.append(small(q.a, q.at), K.sp(), small(q.b || '', q.bt || 'hint')); x.append(l1, l2); if (q.c) x.append(cut(small(q.c, q.ct || 'hint'))); return x; })); return b; };
    const shown = (L, on) => { const n = lap() ? 3 : 4, a = L.slice(0, n); if (on && !a.some(x => x.id === on)) { const x = L.find(q => q.id === on); if (x) a[a.length - 1] = x; } return a; };

    function rent() {
      const L = offers(), p = L.find(x => x.id === mem.offer) || L[0]; if (!p) return [head('RENT POWER'), data.market.v ? K.empty('NOTHING FOR RENT') : missing(['market'], paint)];
      const t = p.provider, h = home(), art = K.pp((p.owner || {}).pfp_attrs, lap() ? 48 : 64), go_ = at(button('RENT FROM ' + seller(p), 'primary', () => E.rentTicket(ctx, p, e())), 'go'); go_.classList.add('wr-go');
      return [head('RENT FROM ' + seller(p), h ? 'LANDS ON ' + title(h) : ''), flowPic({ art, flow: most(p), now: spare(), after: null, word: 'You spare now' }),
        cards(shown(L.map(q => ({ id: q.id, name: seller(q), a: priceWord(price(q)) + ' a kW', at: q === L[0] ? 'primary' : '', b: mw(most(q)), c: wait((q.provider.duration_min || 0) * secs()) + ' to ' + wait((q.provider.duration_max || 0) * secs()) })), p.id), p.id, id => set({ offer: id })),
        facts([[priceWord(price(p)), 'A kW, a day'], [mw(EM.least(num(t.capacity_min) || 1, t.rate_capacity)), 'Least you can rent'], [mw(most(p)), 'Most'], h && h.connections ? [n0(h.connections), 'Share it on ' + called(h)] : null]), foot((d => { d.append(K.L('WHOLE MARKET', 'accent')); return d; })(door('wr-door', 'The whole market', go('#energy/market'))), K.sp(), go_)];
    }

    /* A form that asks the chain as it is changed: the last answer wins. */
    function follow(read, draw) { const mine = ++turn; let timer = 0, n = 0; ctx.cleanup(() => clearTimeout(timer)); return now => { clearTimeout(timer); const k = ++n; draw(null, true); timer = setTimeout(async () => { let r = null, bad = null; try { r = await read(); } catch (er) { bad = err(er); } if (mine === turn && k === n && ctx.alive()) draw(r, false, bad); }, now ? 0 : 250); }; }
    const typed = (label, v, step, change) => { const f = K.entry(label, '0', v ? String(v) : '', q => { const c = String(q).trim() ? Number(String(q).replace(/[, ]/g, '')) : NaN; change(Number.isFinite(c) && c > 0 ? Number(c.toFixed(6)) : 0); }); f.field.inputMode = 'decimal'; return f; };
    const quicks = (L, act) => { const b = el('span', 'od-seg'); for (const [t, v] of L) { const x = at(door('od-sg', t, () => act(v)), 'q' + t); x.append(K.L(t)); b.append(x); } return b; };

    function infuse() {
      const d = data.infusions.v; if (!d) return [head('INFUSE'), missing(['infusions'], paint)];
      const L = places(), gg = gens(), id = into(), gen = isId(id, 5), h = gen ? gg.find(x => x.destination_id === id) : null, r = gen ? null : (d.reactors || []).find(x => x.id === id), hv = have() || 0, room = r ? M.room(r) : null, top_ = Math.max(0, Math.min(hv - keep(), room === null ? Infinity : Math.floor(room / 1e6)));
      if (!id) return [head('INFUSE'), K.empty('NO REACTOR TO INFUSE')];
      const name = gen ? 'FIELD GENERATOR' : r.moniker ? up(r.moniker) : 'REACTOR ' + r.id, pics = el('div'), fs = el('div'), note = el('div', 'eg-note'), go_ = at(button('INFUSE', gen ? 'destructive' : 'primary', () => sign()), 'go'); go_.classList.add('wr-go');
      let p = null; const box = typed('Alpha to infuse, in grams', alpha() || '', 1, v => { mem.alpha = v; run(); paintList(); });
      const plan = () => ({ op: 'infuse', operator: d.player_id, holder: d.player_id, address: d.address, reactor: id, target: null, amount: Math.round(alpha() * 1e6) });
      const draw = (q, busy, bad) => {
        const f = (q && q.facts) || {}, gained = gen ? alpha() * 1e6 * (num(h.ratio) || 0) : num(f.net_mw); p = q && (gen ? !q.refusal && alpha() > 0 : q.ok === true) ? q : null;
        K.put(pics, flowPic({ art: pic(gen ? 'generator' : 'reactor', lap() ? 48 : 64), flow: gained || 1, now: Math.max(0, over()), after: gained === null || busy ? null : Math.max(0, over() + gained), word: over() < 0 ? 'You are ' + mw(-over()) + ' short' : 'Your spare' }));
        const back = num(d.unbonding_secs), sa = f.spread_after, sb = f.spread_before;
        K.put(fs, facts([[gained === null || (busy && !gen) ? '—' : '+' + mw(gained), 'Power to you', 'primary'], gen ? ['NEVER', 'Comes back', 'warning'] : [back === null ? '—' : wait(back), 'To take it back'], gen ? ['GONE', 'If it is shot', 'warning'] : sa ? ['+' + (sa.pct * 100).toFixed(1) + '%', 'Spread bonus', sb && sa.pct < sb.pct ? 'warning' : ''] : ['0%', 'Spread bonus'], [grams((hv - alpha()) * 1e6), 'Alpha left']]));
        const say = bad || (q && (q.refusal && (q.refusal.words || q.refusal))) || (q && (q.warnings || []).join('. ')) || (!(alpha() > 0) ? 'Say how much Alpha' : alpha() > hv ? 'You have ' + grams(hv * 1e6) : ''); K.put(note, say ? small(String(say), p ? 'warning' : 'destructive') : null);
        go_.textContent = !(alpha() > 0) ? (gen ? 'BURN' : 'INFUSE') : (gen ? 'BURN ' : 'INFUSE ') + grams(alpha() * 1e6); K.disable(go_, !p);
      };
      const run = follow(() => (alpha() > 0 ? (gen ? S.generatorInfusePreview(id, alpha()) : S.previewInfusion(plan())) : null), draw);
      const sign = () => {
        const f = (p && p.facts) || {}, a = alpha();
        return E.settled(ctx, gen ? { title: 'Burn into ' + low(name) + ' ' + id, verb: 'BURN', tone: 'destructive', note: (p.plan && p.plan.label) || null,
          rows: [['ALPHA', K.tight(E.G(a), K.L('· BURNED FOR GOOD', 'warning'))], ...(p.effect || []).map(x => [String(x.label), String(x.value), x.warn ? 'warning' : null]), h.generator_disabled ? ['GENERATOR', 'OFF', 'destructive'] : null, ['IF DESTROYED', 'ITS ALPHA IS LOST', 'warning'], ['COMES BACK', 'NEVER', 'destructive'], p.signs_words ? ['SIGNS', p.signs_words] : null].filter(Boolean),
          sign: async () => { const q = await S.generatorInfuse(id, a, p.signs_as && p.signs_as.id); if (!q || q.ok !== true) throw Error((q && q.refusal && q.refusal.words) || 'Not confirmed.'); return { message: (q.result && q.result.words) || 'BURNED' }; } }
          : { title: 'INFUSE', verb: 'INFUSE', tone: 'primary', note: (p.warnings || []).join(' ') || null,
            rows: [['ALPHA', E.G(a)], ['INTO', E.rshort(r)], ['POWER TO YOU', K.tight(K.L('+', 'hint'), E.W(f.net_mw, 'primary'))], f.spread_after ? ['SPREAD BONUS', E.spreadOf(f.spread_after)] : null, ['HEADROOM AFTER', E.W(f.headroom_after_mw), f.headroom_after_mw < 0 ? 'destructive' : 'primary'], ['ALPHA AFTER', E.A(f.balance_after_ualpha)]].filter(Boolean),
            sign: async () => { const q = await S.changeInfusion({ ...plan(), preview: p }); return { message: 'INFUSE SENT' + (q && q.tx && q.tx !== '(pending)' ? '' : ' · PENDING') }; } });
      };
      const opts = [...L.map(x => ({ id: x.r.id, name: x.r.moniker ? up(x.r.moniker) : 'REACTOR ' + x.r.id, a: '+' + mw(x.adds_mw), at: x === L[0] ? 'primary' : '', b: x.state === 'over' ? 'Over its cap' : x.r.is_our_guild ? 'Your guild' : '', bt: x.state === 'over' ? 'warning' : 'hint', c: x.room_u === null ? 'No cap yet' : 'Room for ' + grams(x.room_u) }))], gopt = gg.map(x => ({ id: x.destination_id, name: 'GENERATOR ' + x.destination_id, a: '+' + mw(alpha() * 1e6 * (num(x.ratio) || 0)), b: x.generator_disabled ? 'Off' : 'Burned', bt: 'warning', c: 'Can be shot' }));
      const n = lap() ? 3 : 4, gs = gopt.slice(0, 1), base = opts.slice(0, n - gs.length).concat(gs); if (!base.some(q => q.id === id)) { const q = opts.concat(gopt).find(z => z.id === id); if (q) base[Math.max(0, n - gs.length - 1)] = q; }
      const line = el('div', 'eg-line'), setA = v => { mem.alpha = v; sig.top = ''; paint(); }; line.append(small('Alpha'), box, small('g', 'hint'), quicks([['10%', Math.floor(hv * .1)], ['HALF', Math.floor(hv / 2)], ['MOST', top_]], setA), K.sp(), small(keep() ? 'Keeps ' + grams(keep() * 1e6) : '', 'hint'));
      run(true); return [head('INFUSE ' + name, id), pics, cards(base, id, v => set({ into: v })), line, fs, foot(note, K.sp(), go_)];
    }

    function ask() {
      const h = num(e().headroom_mw), b = at(button('ASK YOUR GUILD', 'primary', () => E.askGuild(ctx, h !== null && h < 0 ? Math.ceil(-h / 1e6) * 1e6 : null)), 'go'); b.classList.add('wr-go');
      const st = home(); return [head('ASK YOUR GUILD'), flowPic({ art: pic('guild', lap() ? 48 : 64), flow: 1, now: spare(), after: null, word: 'Your spare' }), facts([[h === null ? '—' : mw(Math.abs(h)), h !== null && h < 0 ? 'You are short' : 'You have over', h !== null && h < 0 ? 'destructive' : ''], [mw(e().shared_mw), st ? 'From ' + called(st) : 'From your station'], [mw(e().draw_mw), 'You draw'], [E.askWords(null) || 'FREE', 'It costs']]), foot(K.sp(), b)];
    }

    function give() {
      const t = target(), s = giver(), L = stations(); if (!t) return [head('GIVE TO A STATION'), g() ? K.empty('NO STATION TO GIVE TO') : missing(['over'], paint)];
      if (!s) return [head('GIVE TO ' + title(t), t.id), flowPic({ art: pic('share', 48), flow: 0, now: 0, after: null, out: true }), small('You have none to spare', 'warning'), foot(K.sp(), at(button('INFUSE', 'primary', () => set({ opt: 'infuse' })), 'go'))];
      const pics = el('div'), fs = el('div'), note = el('div', 'eg-note'), go_ = at(button('GIVE', 'primary', () => sign()), 'go'); go_.classList.add('wr-go'); let p = null;
      const args = () => ({ source: s.id, kind: mem.kind, to: t.id, ...(mem.kind === 'automated' ? {} : { power_mw: amount() }) });
      const box = G.amount('Power to give', amount(), v => { mem.give = v || 0; run(); });
      const names = q => ((q && q.players) || []).slice(0, 2).map(x => low(x.name || x.id)).join(', ');
      const draw = (q, busy, bad) => {
        p = q && q.ok === true ? q : null; const x = q && q.effect && q.effect.station, sp = safe(s), v = amount(), capped = x && x.capped && x.share_after_mw <= x.share_mw && !t.dark, lit = x && x.regaining ? num(x.regaining.count) || 0 : 0, room = x && num(t.hungriest_mw) ? Math.max(0, Math.floor(x.share_after_mw * Math.max(1, x.connections) / t.hungriest_mw) - (x.connections || 0)) : null;
        K.put(pics, flowPic({ art: pic('share', lap() ? 48 : 64), flow: v, now: sp, after: Math.max(0, sp - v), out: true, word: s.id === me() ? 'Your spare' : low(E.grid.sourceName(g(), s)) + ' can spare' }));
        K.put(fs, facts([[x ? mw(x.share_after_mw) : '—', capped ? 'Each gets, its cap' : 'Each player gets', x && x.share_after_mw > x.share_mw ? 'primary' : capped ? 'warning' : ''], [x ? mw(x.share_mw) : mw(t.share_mw), 'Now'], lit ? [n0(lit), 'Back on: ' + names(x.regaining), 'primary'] : t.dark ? [n0(t.dark), held(t) ? 'Dark: its cap is too low' : 'Still dark', 'warning'] : room !== null ? ['+' + n0(room), 'More would fit'] : null, [n0(t.connections || 0), 'On it']]));
        const say = bad || (!(v > 0) ? 'Say how much power' : '') || (q && (q.problems || []).join('. ')) || (q && (q.warnings || []).map(z => G.said(g(), z)).join('. ')) || (capped ? 'It is at its cap: nobody there gets more' : '') || (q && q.effect && q.effect.grows ? 'Adds to ' + q.effect.grows.id : ''); K.put(note, say ? small(low(say), p && !(q.warnings || []).length && !capped ? 'hint' : p ? 'warning' : 'destructive') : null);
        go_.textContent = v > 0 ? 'GIVE ' + mw(v) : 'GIVE'; K.disable(go_, !p); void busy;
      };
      const run = follow(() => (amount() > 0 ? S.gridPreview('allocate', args()) : null), draw);
      const sign = () => { const a = args(); return E.grid.ask(ctx, g(), 'allocate', a, q => ({ title: 'Give to ' + called(t), verb: 'GIVE ' + E.ws(amount()), done: 'POWER GIVEN', rows: [['FROM', s.id === me() ? 'YOU' : up(E.grid.sourceName(g(), s) || s.id)], ['TO', G.station(t)], ['POWER', E.W(amount(), 'primary')], ['KIND', E.grid.kindWord(mem.kind)], ...E.grid.effectRows(g(), q)], after: () => { mem.give = mem.who = mem.need = null; ctx.refresh(); } })); };
      const line = el('div', 'eg-line'), from = givers(), pct = f => () => { mem.give = Math.floor(safe(s) * f / 1000) * 1000; set({}); };
      line.classList.add('eg-wrap'); line.append(small('Power'), ...(mem.kind === 'automated' ? [small('All it makes, as it changes', 'primary')] : [box, quicks([['10%', .1], ['HALF', .5], ['ALL', 1]], f => pct(f)())]), K.sp());
      if (from.length > 1) { const q = K.el('select', 'sui-text-label en-pick'); q.setAttribute('aria-label', 'Whose power'); for (const x of from) { const o = K.el('option', null, (x.id === me() ? 'YOURS' : up(E.grid.sourceName(g(), x) || x.id)) + ' · ' + E.ws(safe(x))); o.value = x.id; q.append(o); } q.value = s.id; q.addEventListener('change', () => set({ from: q.value, give: null })); const w = K.el('span', 'eg-from'); w.append(small('From', 'hint'), q); line.append(w); }
      const k = el('div', 'eg-line'); k.append(small('It can be'), (b => { b.setAttribute('role', 'radiogroup'); for (const [v, w, says] of [['dynamic', 'CHANGED', 'Changed or stopped later'], ['static', 'FIXED', 'Never changed'], ...(s.allocations ? [] : [['automated', 'ALL OF IT', 'All of it, as it grows']])]) { const x = at(door('od-sg' + (mem.kind === v ? ' wr-on' : ''), says, () => set({ kind: v })), 'k' + v); x.setAttribute('role', 'radio'); x.setAttribute('aria-checked', String(mem.kind === v)); x.append(K.L(w)); b.append(x); } return b; })(el('span', 'od-seg')), K.sp(), E.grid.stationSelect(g(), t.id, [s.id], v => { if (v) set({ to: v, give: null }); }, 'Any other station'));
      run(true); return [head('GIVE TO ' + title(t), t.id), pics, document.documentElement.dataset.tall === 'short' ? null : cards(shown(L.map(q => ({ id: q.id, name: brief(q), a: q.dark ? n0(q.dark) + ' dark' : n0(q.connections || 0) + ' lit', at: q.dark ? 'warning' : '', b: mw(q.share_mw) + ' each', c: q.ours ? 'Yours' : X.whose(q) })), t.id), t.id, id => set({ to: id, give: null })), line, k, fs, foot(note, K.sp(), go_)];
    }

    function sell() {
      const L = sellers(), s = L.find(x => x.id === mem.sell) || L[0], o = offers(), best = o[0], b = at(button('OPEN AN OFFER', 'primary', go('#energy/market/new' + (s ? '/' + s.id : ''))), 'go'); b.classList.add('wr-go');
      const mine = e().selling && e().selling.provider_id, yours = door('wr-door', 'Your offers', go('#energy/market/yours')); yours.append(K.L('YOUR OFFERS', 'accent'));
      if (!s) return [head('SELL POWER'), small('Power is sold from a station of yours. You have none with any left.', 'hint'), foot(mine ? yours : null, K.sp(), at(button('BUILD A STATION', 'primary', go('#energy/stations/build')), 'go'))];
      const st = g().by.get(s.id) || { id: s.id, name: s.name };
      return [head('SELL FROM ' + title(st), s.id), flowPic({ art: pic('rental', lap() ? 48 : 64), flow: s.spare_mw, now: s.spare_mw, after: null, out: true, word: 'Left to sell' }),
        cards(shown(L.map(q => { const z = g().by.get(q.id) || { id: q.id }; return { id: q.id, name: brief(z), a: mw(q.spare_mw), b: many(z.connections || 0, 'player'), c: z.dark ? n0(z.dark) + ' dark' : 'All lit', ct: z.dark ? 'warning' : 'hint' }; }), s.id), s.id, id => set({ sell: id })),
        facts([best ? [priceWord(price(best)), 'Cheapest a kW, a day'] : ['NONE', 'Others selling'], [n0(o.length), o.length === 1 ? 'Offer open' : 'Offers open'], best && price(best) * s.spare_mw / 1e6 < 1e9 ? [grams(Number((price(best) * s.spare_mw).toPrecision(3))), 'A day at that price', 'primary'] : null]), foot(mine ? yours : null, K.sp(), b)];
    }

    const FORMS = { rent, infuse, ask, give, sell };
    function paintTop() {
      if (!data.over.v || !data.energy.v) return swap(top, head('CAPACITY'), missing(['over', 'energy'], paint));
      const c = choice(); let kids; try { kids = FORMS[c](); } catch (er) { kids = [head('CAPACITY'), K.failed(er)]; } swap(top, ...kids);
    }

    /* ── The next day ── */
    const WHAT = { rental_in: 'Rental ends', rental_out: 'Your sale ends', build: 'Build finishes' };
    const line_ = Paint.stage(cv, (x, w, h) => {
      const d = day_, s = d && d.subject; if (!s) return; const C = Paint.colour, X0 = 0, base = h - 14, topY = 12, ev = (s.events || []).filter(v => v.in_secs <= DAY), v0 = num(s.headroom_mw) || 0, vals = [0, v0, ...ev.map(v => v.after_mw)], hi = Math.max(...vals) * 1.1 || 1, lo = Math.min(0, ...vals) * 1.15, Y = v => Math.round(topY + (hi - v) / ((hi - lo) || 1) * (base - topY)), Z = t => Math.round(X0 + clamp(t / DAY, 0, 1) * (w - X0));
      x.font = '8px DirectiveZero'; x.textBaseline = 'top';
      for (let q = 0; q < 24; q++) { const t = new Date(Date.now() + q * 3600000); if (t.getHours() % 6 === 0) { t.setMinutes(0, 0, 0); const px = Z((t - Date.now()) / 1000); if (px > 2 && px < w - 28) { x.fillStyle = C('border-subtle'); x.fillRect(px, topY, 1, base - topY); x.fillStyle = C('text-hint'); x.fillText(clock(t), px + 3, base + 4); } } }
      const pts = [[0, v0], ...ev.map(v => [v.in_secs, v.after_mw])];
      pts.forEach(([t, v], i) => { const a = Z(t), b = i + 1 < pts.length ? Z(pts[i + 1][0]) : w, y0 = Y(0), y1 = Y(v), bad = v < 0; x.globalAlpha = .28; x.fillStyle = C(bad ? 'accent-destructive' : 'accent-primary'); x.fillRect(a, Math.min(y0, y1), Math.max(1, b - a), Math.abs(y1 - y0)); x.globalAlpha = 1; x.fillRect(a, y1, Math.max(1, b - a), 2); });
      x.fillStyle = C('border'); x.fillRect(X0, Y(0), w - X0, 1); x.fillStyle = C(v0 < 0 ? 'accent-destructive' : 'accent-primary'); const say0 = !ev[0] || Z(ev[0].in_secs) > 80;
      /* Its words stand on the panel's own ground, whatever is filled in behind them. */
      const word = (t, px, py, right) => { const n = x.measureText(t).width, c = x.fillStyle; x.fillStyle = C('surface-player-body'); x.fillRect(right ? px - n - 2 : px - 2, py - 1, n + 4, 10); x.fillStyle = c; x.fillText(t, px, py); };
      if (say0) { x.fillStyle = C(v0 < 0 ? 'accent-destructive' : 'accent-primary'); word(mw(v0) + (v0 < 0 ? ' short' : ' over'), 4, clamp(Y(v0) + 5, topY, base - 12)); }
      let last = -99; ev.slice(0, 8).forEach(v => { const px = Z(v.in_secs), right = px > w - 130; x.fillStyle = C(v.after_mw < 0 ? 'accent-destructive' : 'text-warning'); x.fillRect(px, topY, 1, base - topY); if (px - last > 110) { x.textAlign = right ? 'right' : 'left'; word(clock(Date.now() + v.in_secs * 1000) + ' ' + (WHAT[v.what] || low(v.what)) + (v.count > 1 ? ' ×' + v.count : ''), px + (right ? -4 : 4), topY, right); word(mw(v.after_mw) + (v.after_mw < 0 ? ' short' : ''), px + (right ? -4 : 4), topY + 11, right); x.textAlign = 'left'; last = px; } });
    });
    function paintDay() {
      const d = day_ || data.outlook.v; day_ = d; dn.hidden = !!d; if (!d) { K.put(dn, missing(['outlook'], paint)); dh.replaceChildren(el('span', '', 'NEXT 24 HOURS')); return line_.draw(); }
      const s = d.subject, L = (d.subjects || []).filter(q => q.kind !== 'guild' || (q.events || []).length || q.id === (s && s.id)), nm = q => (q.id === me() ? 'YOU' : q.kind === 'substation' ? title(g() && g().by.get(q.id) || { id: q.id, name: q.name }) : up(q.name || q.id)), sel = K.el('select', 'sui-text-label en-pick'); sel.setAttribute('aria-label', 'Whose next day');
      for (const q of L.slice(0, 60)) { const o = K.el('option', null, nm(q) + (q.short_in_secs !== null && q.short_in_secs !== undefined ? q.short_in_secs > 0 ? ' · SHORT IN ' + up(wait(q.short_in_secs)) : ' · SHORT NOW' : '')); o.value = q.id; sel.append(o); } if (s) sel.value = s.id;
      sel.addEventListener('change', async () => { mem.day = sel.value; try { const v = await S.powerOutlook(sel.value); if (ctx.alive()) { day_ = v; paintDay(); } } catch (er) { if (ctx.alive()) K.put(dh, el('span', '', 'NEXT 24 HOURS'), K.sp(), small(err(er), 'warning')); } });
      const short = s && s.short_in_secs, state = !s ? '' : short === null || short === undefined ? ((s.events || []).length ? 'HOLDS ALL DAY' : 'NOTHING CHANGES') : short > 0 ? 'SHORT IN ' + up(wait(short)) : 'SHORT NOW', q = el('span', short === null || short === undefined ? '' : 'sui-text-destructive', state);
      dh.replaceChildren(el('span', '', s && s.kind === 'substation' ? 'EACH PLAYER, NEXT 24 HOURS' : 'NEXT 24 HOURS'), K.sp(), q, ...(L.length > 1 ? [sel] : [])); cv.setAttribute('aria-label', s ? nm(s) + ', ' + low(state) : 'Nothing to look ahead for'); line_.draw();
    }
    /* Nothing runs short: the day shown is yours. */
    let mineAsked = false; const own = v => { const s = v && v.subject; if (mem.day || mineAsked || !s || s.id === me() || num(s.short_in_secs) !== null || !(v.subjects || []).some(q => q.id === me())) return false; mineAsked = true; const other = () => { if (ctx.alive() && !mem.day && !day_) { day_ = v; paintDay(); } }; S.powerOutlook(me()).then(q => { if (!q) return other(); if (ctx.alive() && !mem.day) { day_ = q; paintDay(); } }, other); return true; };
    function paint() {
      if (!ctx.alive()) return;
      const k = [data.over.at, data.energy.at, data.infusions.at, data.market.at, lap(), choice(), JSON.stringify(mem)].join('|'), typing = top.contains(document.activeElement) && /INPUT|SELECT/.test(document.activeElement.tagName);
      if (k !== sig.list) { sig.list = k; paintList(); }
      /* A new reading never takes the form from under the hand that is typing in it. */
      const f = [data.over.at > 0, data.energy.at > 0, !!data.over.v && data.over.at, data.infusions.at, data.market.at, lap(), choice()].join('|'); if (sig.top === '' || (f !== sig.top && !typing)) { sig.top = f; paintTop(); }
      const y = [data.outlook.at, data.over.at, root.clientWidth, root.clientHeight].join('|'); if (y !== sig.day) { if (sig.outAt !== data.outlook.at && !mem.day) { mineAsked = false; if (!own(data.outlook.v)) day_ = data.outlook.v; } sig.outAt = data.outlook.at; sig.day = y; if (day_ || !mineAsked) paintDay(); }
    }
    if (mem.day) S.powerOutlook(mem.day).then(v => { if (ctx.alive()) { day_ = v; paintDay(); } }, () => { mem.day = null; });
    R.follow(ctx, ['over', 'energy', 'infusions', 'market', 'outlook'], paint);
    ctx.cleanup(() => { line_.stop(); if (stage) { stage.stop(); stage.on = false; } });
  };
})();
