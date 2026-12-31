/* Structs Desktop — Energy: where your power is made and where it goes, and four ways to change that.
 *
 *   #energy/network[/if/<id>]              the flow: what makes it, what it feeds, and who goes dark if one of them goes
 *   #energy/network/players[/dark|thin]    the power each of your players has, draws and has left (rooms/spare.js)
 *   #energy/capacity[/rent|infuse[/<alpha>]|give[/<4-N>]|sell]   rent, infuse, give or sell, each tried on before it is signed
 *   #energy/stations[/<4-N>[/give|build]]  rooms/stations.js
 *   #energy/market[/yours|rented|new|<10-N>]  rooms/market.js
 *   #energy/<sub>/@<id>[/<tab>]            one station, allocation, offer, rental or reactor (rooms/energy-pages.js)
 *
 * Power is milliwatts. What a loss takes down, and in what order, is the app's own playing-out of the chain's cascade
 * (power_outlook.rs): nothing here works it out again. Tickets and sums are rooms/energy-acts.js.
 */
(function () {
  'use strict';
  const K = window.Kit, S = window.ConsoleServices, Live = window.ConsoleLive, Paint = window.ConsolePaint, P = window.ConsoleParts, E = window.EnergyActs, G = window.ConsoleGrid;
  const { figure, chunk, scr, panel, door } = P, el = K.el, num = Live.pure.num, isId = E.isId, up = K.up;
  const n0 = v => Number(v).toLocaleString('en-US', { maximumFractionDigits: 0 }), clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const face = (text, t, cls) => el('span', (cls || 'fr-s') + (t ? ' sui-text-' + t : ''), text), small = (text, t) => face(text, t);
  const many = (n, one, more) => n0(n) + ' ' + (n === 1 ? one : more || one + 's'), err = e => String((e && e.message) || e || 'Unavailable'), low = K.low;
  const lap = () => document.documentElement.dataset.frame === 'lap', go = h => () => window.Shell.go(h), at = (x, key) => { x.dataset.at = key; return x; };
  const button = (text, tone, act, cls) => { const b = K.btn(text, tone, act); b.classList.add('fr-btn'); if (cls) b.classList.add(cls); return b; };
  const words = (...kids) => { const w = el('span', 'fr-words'); w.append(...kids.filter(Boolean)); return w; };
  const cut = node => { node.classList.add('el'); node.title = node.textContent; return node; };
  /* 189.2MW, three figures of it: "189 MW". Below a watt it is what it is. */
  const mw = v => (num(v) === null ? '—' : window.StructsUnits.fmtWatts(Math.abs(v) >= 1000 ? Number(Number(v).toPrecision(3)) : Math.round(v))), watts = (v, t, cls) => figure(el('span', (cls || 'fr-n') + (t ? ' sui-text-' + t : '')), mw(v));
  const grams = v => (num(v) === null ? '—' : window.StructsUnits.fmtGrams(v)), wait = s => (s === null || !Number.isFinite(s) ? '—' : s < 5400 ? Math.max(1, Math.round(s / 60)) + ' min' : s < 172800 ? (s / 3600).toFixed(1).replace(/\.0$/, '') + ' h' : (s / 86400).toFixed(1).replace(/\.0$/, '') + ' days');
  const clock = t => new Date(t).toTimeString().slice(0, 5), secs = () => window.StructsUnits.blockSecs();

  const R = P.reader({
    over: [() => S.powerOverview(), 45000],
    mine: [() => S.powerLosses(null, null), 60000],
    energy: [() => S.energy(), 30000],
    infusions: [() => S.infusions(), 60000],
    market: [() => S.energyMarket(), 60000],
    outlook: [() => S.powerOutlook(null), 60000],
    room: [() => S.capacity(), 60000],
  });
  const data = R.data, grid = () => (data.over.v ? data.over.v.grid : null);
  /* The reading every ticket works on: the grid with its stations by id. */
  const by = g => { if (g && !g.by) g.by = new Map((g.stations || []).map(s => [s.id, s])); if (g && data.energy.v && num(data.energy.v.headroom_mw) !== null) g.headroom_mw = num(data.energy.v.headroom_mw); return g; };
  /* What a source can give before anybody it runs goes dark. */
  const safe = s => G.safe(by(grid()), s);
  const all = names => () => { for (const n of names) R.get(n, true); };
  const title = s => up(G.stationTitle(s) || s.id);
  /* The same, inside a line: a guild's name keeps its capitals. */
  const called = s => { const t = G.stationTitle(s) || s.id; return t.charAt(0).toUpperCase() + t.slice(1); };
  /* Where the figure already says it is a station, a guild's entry goes by the guild. */
  const brief = s => (!s.name && ((s.entry_of || [])[0] || {}).name ? up(s.entry_of[0].name) : title(s));
  const whose = (s, g) => (s.ours ? 'Yours' : s.owner ? G.nameWords(s.owner, s.owner_name) : (g, ''));

  /* New contents in a box, with the reader left where they were: how far they had scrolled, and what they stood on. */
  function swap(box, ...kids) {
    const act = document.activeElement, on = act && box.contains(act) ? act.dataset.at || act.getAttribute('aria-label') : null, y = (box.querySelector('.jb-body') || {}).scrollTop || 0;
    box.replaceChildren(...kids.filter(Boolean));
    const b = box.querySelector('.jb-body'); if (b && y) b.scrollTop = y;
    if (on) { const x = [...box.querySelectorAll('a,button,input')].find(q => (q.dataset.at || q.getAttribute('aria-label')) === on); if (x) x.focus({ preventScroll: true }); }
  }
  const head = (text, end) => { const h = el('div', 'sui-screen-info fr-hd'); h.append(cut(el('span', '', text)), K.sp(), ...(end ? [end.nodeType ? end : el('span', '', end)] : [])); return h; };
  /* A reading that is not here: on its way, or it failed and can be asked for again. */
  const missing = (names, paint) => { const bad = names.map(n => data[n].err).find(Boolean), x = el('div', 'eg-none'); x.append(K.L(bad ? 'NOT READ' : 'READING', bad ? 'warning' : 'hint')); if (bad) x.append(small(bad, 'hint'), button('TRY AGAIN', 'secondary', () => { for (const n of names) R.get(n, true); paint(); })); return x; };

  const facts = L => { const f = el('div', 'eg-facts'); f.append(...L.filter(Boolean).map(([v, w, t]) => { const x = el('span', 'od-fig'); x.append(figure(el('span', 'fr-n' + (t ? ' sui-text-' + t : '')), v), small(w, 'hint')); return x; })); return f; };
  const foot = (...kids) => { const f = el('div', 'eg-goes'); f.append(...kids.filter(Boolean)); return f; };
  /* After an act: everything it could have changed is read again, now and once the chain has had a block or two. */
  function after(ctx, names, then) { let t = 0; const f = () => { all(names)(); clearTimeout(t); t = setTimeout(() => { if (ctx.alive()) all(names)(); }, 5000); if (then) then(); }; ctx.cleanup(() => clearTimeout(t)); ctx.refresh = f; return f; }

  /* ── What makes it: art at three sizes ── */
  const pic = (kind, size) => {
    const box = el('span', 'eg-art'); box.style.width = box.style.height = size + 'px';
    if (kind === 'generator') { const a = window.ConsoleAwards && window.ConsoleAwards.art && window.ConsoleAwards.art('generator', size); box.append(a || K.ic('computer', 'lg')); }
    else if (kind === 'reactor') { const i = el('img'); i.src = '../img/reactor-64x92.png'; i.alt = ''; i.style.height = size + 'px'; box.append(i); }
    else box.append(K.ic({ share: 'incoming', rental: 'transfers', guild: 'guild', player: 'member', more: 'menu' }[kind] || 'transfers', size > 24 ? 'lg' : 'md', 'text-hint'));
    return box;
  };
  const lossName = l => (l.kind === 'share' ? 'YOUR STATION' : up((l.name && !(lap() && l.kind === 'generator' && /^field generator$/i.test(String(l.name).trim())) && String(l.name).trim()) || (l.kind === 'generator' ? (lap() ? 'Generator' : 'Field Generator') : l.kind === 'reactor' ? 'Reactor' : l.id)));

  /* One generator can hold several infusions: it is lost once, with all of them. */
  let heldOf = null, held = [];
  const losses_ = () => {
    const m = data.mine.v; if (m === heldOf) return held; heldOf = m; const at_ = new Map();
    for (const l of (m && m.losses) || []) { const q = at_.get(l.id); if (!q) at_.set(l.id, { ...l }); else { const w = (l.dark || 0) > (q.dark || 0) ? l : q; at_.set(l.id, { ...w, power_mw: (q.power_mw || 0) + (l.power_mw || 0) }); } }
    return (held = [...at_.values()].sort((a, b) => (b.dark || 0) - (a.dark || 0) || (b.power_mw || 0) - (a.power_mw || 0)));
  };

  /* ── Network ───────────────────────────────────────────────────────────────────────────────────────────────── */
  const net = { sel: null };
  /* Your makers and routes as the picture holds them. In: what goes through you. Straight: what lands on a station from
     somebody else (a rental, a guild's treasury). Out: every route in the order the chain lets them fall. */
  function flow(rowsIn, rowsOut) {
    const o = data.over.v, g = by(o.grid), me = g.player_id, losses = losses_(), e = data.energy.v || {};
    const makers = losses.filter(l => ['generator', 'reactor', 'share'].includes(l.kind)).map(l => ({ id: l.id, kind: l.kind, name: lossName(l), mw: l.power_mw, loss: l, act: () => pick(l.id) })).sort((a, b) => b.mw - a.mw);
    const rents = (e.rentals || []).filter(r => r.active !== false).map(r => { const a = (g.allocations || []).find(x => x.id === r.allocation_id), left = num(r.blocks_remaining); return { id: r.id, kind: 'rental', name: 'RENTED POWER', mw: num(r.capacity) || 0, to: a && a.destination, ends: left === null ? null : left * secs(), who: r.counterparty, act: () => window.Shell.open(r.id) }; });
    const others = (g.sources || []).filter(s => s.id !== me && s.kind !== 'substation' && (s.capacity_mw > 0 || s.allocations)).map(s => ({ id: s.id, kind: s.kind === 'guild' ? 'guild' : 'player', name: up(E.grid.sourceName(g, s) || s.id), mw: s.capacity_mw, routes: (g.allocations || []).filter(a => a.source === s.id && a.destination), act: () => window.Shell.open(s.id) }));
    const outs = (g.allocations || []).filter(a => a.source === me).sort((a, b) => (a.falls || 0) - (b.falls || 0)).map(a => ({ id: a.id, a, mw: a.power_mw || 0, st: a.destination ? g.by.get(a.destination) || { id: a.destination } : null, falls: a.falls, act: () => pick(a.id) }));
    /* Too many to draw: the smallest go in one row. */
    const direct = [...rents, ...others], room = Math.max(1, rowsIn - (direct.length ? 1 : 0)), ins = makers.length > room ? [...makers.slice(0, room - 1), fold(makers.slice(room - 1), 'more', 'MORE')] : makers.slice(), free = rowsIn - ins.length;
    if (direct.length && direct.length <= free) ins.push(...direct.map(d => ({ ...d, straight: true })));
    else if (direct.length) { const guilds = direct.filter(d => d.kind === 'guild').length, rest = direct.length - guilds; ins.push({ ...fold(direct, guilds === direct.length ? 'guild' : 'more', guilds === direct.length ? 'GUILD TREASURIES' : 'OTHERS'), straight: true, routes: direct.flatMap(d => d.routes || (d.to ? [{ destination: d.to, power_mw: d.mw }] : [])), sub: rest && guilds ? many(guilds, 'guild') + ', ' + many(rest, 'other') : 'Straight to their stations', act: () => pick('rest') }); if (ins.length) ins[ins.length - 1].id = 'rest'; }
    const straight = new Map(); for (const i of ins) if (i.straight) for (const r of i.routes || (i.to ? [{ destination: i.to, power_mw: i.mw }] : [])) if (r.destination) straight.set(r.destination, (straight.get(r.destination) || 0) + (num(r.power_mw) || 0));
    const fed = new Set(outs.map(x => x.st && x.st.id)), alone = [...straight.keys()].filter(id => !fed.has(id)).map(id => ({ id, st: g.by.get(id) || { id }, mw: straight.get(id), straight: true, act: go('#energy/stations/' + id) })).sort((a, b) => b.mw - a.mw);
    const list = outs.concat(alone), keep = list.length > rowsOut ? new Set(list.slice().sort((a, b) => b.mw - a.mw).slice(0, rowsOut - 1)) : null, show = keep ? list.filter(x => keep.has(x)) : list, left = keep ? list.filter(x => !keep.has(x)) : [];
    if (left.length) show.push({ id: 'more', n: left.length, all: left, mw: left.filter(x => !x.straight).reduce((a, x) => a + x.mw, 0), direct: left.filter(x => x.straight).reduce((a, x) => a + x.mw, 0), act: go('#energy/stations') });
    const total = makers.reduce((a, x) => a + x.mw, 0), spare = Math.max(0, G.safe(g, (g.sources || []).find(s => s.id === me)));
    return { ins, outs: show, total, spare, own: num(o.structs_mw) || 0, g, me, straight };
  }
  const fold = (list, kind, word) => ({ id: 'rest-' + kind, kind, name: n0(list.length) + ' ' + word, mw: list.reduce((a, x) => a + x.mw, 0), sub: null, folded: list, act: () => pick(list.find(x => x.loss) ? list.find(x => x.loss).id : null) });
  let pick = () => {};
  const each = () => { const x = at(door('wr-door', 'The power of each player', go('#energy/network/players')), 'each'); x.append(K.L('EACH PLAYER', 'accent')); return x; };

  const X_ = () => window.ConsoleEnergy;
  function network(ctx) {
    if (ctx.rest[0] === 'players') return X_().players(ctx);
    if (ctx.rest[0] === 'if') net.sel = ctx.rest[1] || null; else if (net.sel && !net.kept) net.sel = null;
    const main = chunk('eg-mainc', true), top = scr('eg-flow'), low_ = el('div', 'eg-low'), root = el('div', 'cm ar eg');
    const box = el('div', 'eg-net'), cv = el('canvas', 'eg-cv'), L = el('div', 'eg-ins'), Rr = el('div', 'eg-outs'), note = el('div', 'cm-note'), hd = el('div', 'sui-screen-info fr-hd');
    cv.setAttribute('role', 'img'); note.hidden = true; box.append(cv, L, Rr, note); top.append(hd, box);
    const list = scr('eg-lose'), tell = scr('eg-tell'); low_.append(list, tell); main.append(top, low_); root.append(panel('ar-main', main)); ctx.host.append(root);
    let F0 = null, sig = {}, since = 0, before = 0;
    const loss = () => { return losses_().find(x => x.id === net.sel) || null; };
    const rest = () => (net.sel === 'rest' && F0 ? F0.ins.find(i => i.id === 'rest') || null : null);
    const route = () => (isId(net.sel, 6) && F0 ? (F0.g.allocations || []).find(a => a.id === net.sel) || null : null);
    pick = id => { net.sel = net.sel === id ? null : id; since = Date.now(); try { history.replaceState(history.state, '', '#energy/network' + (net.sel ? '/if/' + net.sel : '')); } catch (e) { /* the address stays */ } paint(); };
    const slot = (n, h) => Math.max(1, Math.min(n, Math.floor(h / (lap() ? 40 : 54))));

    /* The picture: bands as thick as what they carry, in the order they fall, and a mark for every so many players. */
    const stage = Paint.stage(cv, (x, w, h, t) => {
      if (!F0) return;
      const f = F0, C = Paint.colour, x0 = L.offsetLeft + L.offsetWidth + 6, x1 = Rr.offsetLeft - 8, bus = Math.round(x0 + (x1 - x0) * .42), bw = 12, l = loss(), gone = i => l && i >= 0 && Date.now() - since > 300 + i * 420;
      const fallen = l ? (l.steps || []).map(s => s.id) : [], rowIn = [...L.children], rowOut = [...Rr.children], mid = n => n.offsetTop + n.offsetHeight / 2;
      const through = f.ins.filter(i => !i.straight), routes = f.outs.filter(o => !o.straight), top0 = 22, avail = h - top0 - 14 - 2 * Math.max(through.length, routes.length + 1);
      const T = Math.max(f.total, 1), k = Math.max(0, avail * .78) / T, thick = v => (v > 0 ? Math.max(2, Math.round(v * k)) : 0);
      const ease = q => q * q * (3 - 2 * q), lerp = (a, b, q) => a + (b - a) * q;
      const band = (a0, b0, a1, b1, tall, col) => { x.fillStyle = C(col); for (let X = a0; X < a1; X += 2) x.fillRect(X, Math.round(lerp(b0, b1, ease((X - a0) / (a1 - a0)))), 2, tall); };
      const dots = (a0, b0, a1, b1, tall, seed) => { const n = clamp(Math.ceil(tall / 9), 1, 10), len = a1 - a0; x.fillStyle = C('accent-primary'); for (let j = 0; j < n; j++) { const o = Math.round((j + .5) * tall / n) - (tall > 3 ? 1 : 0); for (let p = ((t * 60 + j * 17 + seed * 9) % 30); p < len - 3; p += 30) x.fillRect(Math.round(a0 + p), Math.round(lerp(b0, b1, ease(p / len))) + o, tall > 4 ? 4 : 3, tall > 3 ? 2 : 1); } };
      /* What lands on a station without passing through you goes under everything else. */
      f.ins.forEach((i, n) => { if (!i.straight || !rowIn[n]) return; const ys = mid(rowIn[n]); f.outs.forEach((o, m) => { const hit = (i.routes || (i.to ? [{ destination: i.to }] : [])).some(r => (o.all ? o.all.some(q => q.st && q.st.id === r.destination) : o.st && o.st.id === r.destination)); if (hit && rowOut[m]) { band(x0, ys, x1, mid(rowOut[m]) + 5, 1, 'border'); dots(x0, ys, x1, mid(rowOut[m]) + 5, 1, n + 11); } }); });
      let y = top0; const high = through.reduce((a, i) => a + thick(i.mw) + 1, 0);
      f.ins.forEach((i, n) => { if (i.straight || !rowIn[n]) return; const tall = thick(i.mw), off = l && (i.id === l.id || (i.folded && i.folded.some(q => q.id === l.id))), ys = Math.round(clamp(mid(rowIn[n]) - tall / 2, 0, h - tall)); x.globalAlpha = off ? .35 : 1; band(x0, ys, bus, y, tall, off ? 'border-subtle' : 'surface-player-highlight'); if (!off) dots(x0, ys, bus, y, tall, n); x.globalAlpha = 1; y += tall + 1; });
      const kept = l ? Math.max(0, f.total - l.power_mw) / T : 1, busH = Math.max(6, high);
      x.fillStyle = C('border-subtle'); x.fillRect(bus, top0 - 2, bw, busH + 4); x.fillStyle = C(l ? 'accent-destructive' : 'accent-primary'); x.fillRect(bus, top0 - 2 + Math.round((1 - kept) * busH), bw, Math.max(2, Math.round(kept * busH) + 4));
      x.fillStyle = C('surface-player-body'); x.fillRect(bus + 2, top0 + Math.round((1 - kept) * busH), bw - 4, Math.max(0, Math.round(kept * busH)));
      const used = Math.round((f.total - f.spare) / T * busH), able = Math.round(kept * busH); x.fillStyle = C('accent-disabled'); x.fillRect(bus + 3, top0 + busH - Math.min(used, able), bw - 6, Math.min(used, able));
      x.font = '8px DirectiveZero'; x.textBaseline = 'top'; x.fillStyle = C(l ? 'accent-destructive' : 'text-body'); x.textAlign = 'center'; x.fillText(mw(f.total - (l ? l.power_mw : 0)), bus + bw / 2, 6); x.textAlign = 'left';
      y = top0;
      f.outs.forEach((o, n) => {
        if (o.straight || !rowOut[n]) return; const tall = thick(o.mw); if (!tall) return;
        const fell = o.all ? -1 : fallen.indexOf(o.id), dead = gone(fell), yd = Math.round(clamp(mid(rowOut[n]) - tall / 2, 0, h - tall));
        x.globalAlpha = dead ? .4 : 1; band(bus + bw, y, x1, yd, tall, dead ? 'border-subtle' : o.st && o.st.ours ? 'surface-player-highlight' : 'border'); if (!dead) dots(bus + bw, y, x1, yd, tall, n + 3); x.globalAlpha = 1; y += tall + 1;
      });
      if (f.spare > 0 && !l) { const tall = Math.min(thick(f.spare), Math.max(2, h - y)); x.fillStyle = C('accent-primary'); x.fillRect(bus + bw, y, 14, tall); const ty = Math.round(clamp(y + tall / 2 - 4, 0, h - 10)), said = mw(f.spare) + ' spare', text = bus + bw + 19 + x.measureText(said).width > x1 - 4 ? mw(f.spare) : said, tw = x.measureText(text).width; x.fillStyle = C('surface-player-body'); x.fillRect(bus + bw + 17, ty - 2, tw + 5, 13); x.fillStyle = C('accent-primary'); x.fillText(text, bus + bw + 19, ty); }
      /* Everyone on each station. */
      const d0 = Rr.offsetLeft + Rr.offsetWidth + 10, dw = w - d0 - 2; if (dw < 24) return;
      const crowd = o => (o.all ? o.all.reduce((a, q) => a + ((q.st && q.st.connections) || 0), 0) : (o.st && o.st.connections) || 0), rowH = rowOut[0] ? rowOut[0].offsetHeight - 8 : 40, most = Math.max(1, ...f.outs.map(crowd)), fits = s => Math.floor(dw / s) * Math.floor(rowH / s), size = [12, 9, 7, 5, 4, 3].find(s => fits(s) >= most) || 3, per = Math.max(1, Math.ceil(most / fits(size)));
      f.per = per;
      f.outs.forEach((o, n) => {
        const node = rowOut[n], c = crowd(o); if (!node || !c) return; const cols = Math.floor(dw / size), q = Math.max(1, Math.round(c / per)), rows = Math.ceil(q / cols), ys = Math.round(mid(node) - rows * size / 2), step = l && !o.all ? (l.steps || []).findIndex(s => s.id === o.id) : -1, dk = o.all ? o.all.reduce((a, z) => a + ((z.st && z.st.dark) || 0), 0) : (o.st && o.st.dark) || 0;
        const lost = step >= 0 && gone(step) ? Math.min(c, (l.steps[step].dark || 0) + dk) : dk, bad = lost ? Math.max(1, Math.round(lost / per)) : 0, mine = o.all || (o.st && (o.st.ours || o.st.yours));
        for (let j = 0; j < q; j++) { x.fillStyle = C(j >= q - bad ? 'accent-destructive' : mine ? 'text-hint' : 'accent-secondary'); x.fillRect(d0 + (j % cols) * size, ys + Math.floor(j / cols) * size, size - 1, size - 1); }
      });
    });

    function paintRows() {
      const f = F0, l = loss(), cutAt = id => (l ? (l.steps || []).findIndex(s => s.id === id) : -1);
      swap(L, ...f.ins.map(i => {
        const x = at(door('eg-in' + (net.sel === i.id ? ' wr-on' : ''), i.name + ', ' + mw(i.mw), i.act), 'in' + i.id), short = i.ends !== undefined && i.ends !== null && i.ends < 86400, h = i.loss, sub = i.sub || (i.kind === 'rental' ? (i.ends === null ? 'Rented' : 'Ends in ' + wait(i.ends)) : i.kind === 'generator' ? 'Can be shot' : i.kind === 'share' ? 'Its share for you' : i.kind === 'reactor' ? "Can't be shot" : i.straight ? 'Straight to its station' : '');
        if (h && l && h.id === l.id) x.classList.add('eg-gone');
        x.append(pic(i.kind, lap() ? 32 : f.ins.length > 5 ? 32 : 48), words(cut(K.L(i.name)), watts(i.mw), small(sub, short ? 'warning' : 'hint'))); return x;
      }));
      swap(Rr, ...f.outs.map(o => {
        const s = o.st, x = at(door('eg-out' + (net.sel === o.id ? ' wr-on' : ''), o.all ? n0(o.n) + ' more' : s ? title(s) : 'Feeds nobody', o.act), 'out' + o.id), t = el('span', 'eg-ol'), b = el('span', 'eg-ol'), step = cutAt(o.id);
        if (o.all) { const ppl = o.all.reduce((a, q) => a + ((q.st && q.st.connections) || 0), 0); t.append(K.L(n0(o.n) + ' MORE'), K.sp(), small(mw(o.mw + o.direct), 'hint')); b.append(small(many(ppl, 'player'), 'hint')); x.append(t, b); return x; }
        if (!s) { t.append(K.L(o.id), K.sp(), small('Feeds nobody', 'warning')); b.append(small(mw(o.mw), 'hint')); x.append(t, b); return x; }
        const load = loadOf(s), bar = el('span', 'fr-bar'), i = el('b'), full = E.grid.roomFor(s), dead = step >= 0; i.style.width = clamp(load || 0, 0, 100) + '%'; if (load > 97) i.classList.add('fr-red'); else if (!s.ours) i.classList.add('fr-dim'); if (dead) { i.style.width = '100%'; i.classList.add('fr-red'); } bar.append(i);
        t.append(cut(K.L(brief(s))), K.sp(), dead ? small('Goes dark ' + ['1st', '2nd', '3rd'][step] || (step + 1) + 'th', 'destructive') : small(mw(o.mw), 'hint'));
        const n = num(s.connections); b.append(cut(small(n === null ? 'Not read' : many(n, 'player') + (s.dark ? ', ' + n0(s.dark) + ' dark' : ''), s.dark ? 'warning' : 'hint')), K.sp(), small(n && num(s.share_mw) !== null ? mw(s.share_mw) + ' each' : full !== null && !n ? 'Empty' : whose(s), 'hint')); x.append(t, bar, b);
        if (num(s.hungriest_mw)) x.title = title(s) + ' ' + s.id + ', ' + whose(s) + '. The hungriest needs ' + mw(s.hungriest_mw) + (full !== null ? ', room for ' + n0(Math.max(0, full)) + ' more' : '');
        return x;
      }));
      const dark = (f.g.stations || []).filter(s => s.dark && (s.ours || s.yours || f.outs.some(o => o.st && o.st.id === s.id))), n = dark.reduce((a, s) => a + s.dark, 0), worst = dark.sort((a, b) => b.dark - a.dark)[0], r = route();
      const right = l ? at(door('wr-door', 'Show it as it is', () => pick(net.sel)), 'back') : n ? at(door('wr-door', n0(n) + ' in the dark now', go('#energy/stations/' + worst.id)), 'dark') : null; if (right) right.append(K.L(l ? 'BACK' : n0(n) + ' DARK NOW', l ? 'accent' : 'warning'));
      hd.replaceChildren(el('span', '', l ? 'IF ' + lossName(l) + ' GOES, ' + (l.dark ? many(l.dark, 'PLAYER').toUpperCase() + (l.dark === 1 ? ' GOES' : ' GO') + ' DARK' : 'NOBODY GOES DARK') : 'MADE BY'), (() => { const x = el('span', 'eg-goto', l ? '' : 'GOES TO'); x.style.left = Rr.offsetLeft + 'px'; return x; })(), K.sp(), ...(right ? [right] : []), each()); hd.classList.toggle('eg-if', !!(l && l.dark));
      cv.setAttribute('aria-label', mw(f.total) + ' made, ' + mw(f.spare) + ' spare, ' + many(f.outs.length, 'route'));
    }
    const loadOf = s => (num(s.usable_mw) && num(s.drawn_mw) !== null ? s.drawn_mw / s.usable_mw * 100 : null);

    function paintLoss() {
      const m = data.mine.v, rows = losses_(), max = Math.max(1, ...rows.map(l => l.dark)), body = el('div', 'jb-body');
      for (const l of rows.slice(0, 12)) {
        const x = at(door('eg-lr' + (net.sel === l.id ? ' wr-on' : ''), 'If ' + lossName(l) + ' goes, ' + many(l.dark, 'player') + ' dark', () => pick(l.id)), 'loss' + l.id), bar = el('span', 'fr-bar'), i = el('b', l.dark ? 'fr-red' : 'fr-dim'), nm = words(cut(K.L(lossName(l) + (rows.filter(q => lossName(q) === lossName(l)).length > 1 ? ' ' + l.id : '')))); i.style.width = l.dark ? Math.max(1, l.dark / max * 100) + '%' : '0'; bar.append(i);
        x.append(nm, bar, face(l.dark ? n0(l.dark) : '0', l.dark ? '' : 'hint', 'fr-n'), small(l.falls ? n0(l.falls) + ' of ' + n0(l.routes) + (lap() ? '' : ' routes') : 'Holds', l.falls ? 'warning' : 'hint')); body.append(x);
      }
      if (!rows.length) body.append(m ? K.empty('NOTHING MAKES YOU POWER') : missing(['mine'], paint));
      const h = el('div', 'sui-screen-info fr-hd eg-lh'); h.append(el('span', '', 'IF YOU LOSE'), el('span', '', 'PLAYERS DARK'), el('span', ''), el('span', '', 'FALLS')); swap(list, h, body);
    }
    const act = (a, args, build) => E.grid.ask(ctx, by(grid()), a, args, build);
    const again = after(ctx, ['over', 'mine', 'energy', 'outlook'], () => { net.fix = null; });
    function paintTell() {
      const l = loss(), r = route(), o = data.over.v, m = data.mine.v, g = F0.g, kids = [], q_ = rest();
      if (q_) {
        /* Power that never passes through you: each source, what it brings, and its own page. */
        const body = el('div', 'jb-body eg-stl'); for (const s of q_.folded.slice().sort((a, b) => b.mw - a.mw)) { const to = (s.routes || (s.to ? [{ destination: s.to }] : [])).map(z => z.destination).filter((z, i, L_) => z && L_.indexOf(z) === i), x = at(door('eg-tr eg-src', s.name + ', ' + mw(s.mw), s.act), 'src' + s.id); x.append(words(cut(K.L(s.name)), cut(small(s.kind === 'rental' && s.ends !== null ? 'Ends in ' + wait(s.ends) : to.length === 1 ? 'To ' + called(g.by.get(to[0]) || { id: to[0] }) : to.length ? 'To ' + many(to.length, 'station') : 'Feeds nobody', 'hint'))), K.sp(), small(mw(s.mw))); body.append(x); }
        return swap(tell, head(q_.name, mw(q_.mw)), body);
      }
      if (r) {
        const s = r.destination ? g.by.get(r.destination) || { id: r.destination } : null, src = (g.sources || []).find(q => q.id === r.source) || {}, top_ = (num(src.spare_mw) || 0) + (r.power_mw || 0), acts = el('div', 'eg-acts'), done = () => { again(); };
        kids.push(head(s ? title(s) : r.id, (d => { d.append(K.L(r.id, 'accent')); return d; })(at(door('wr-door', 'Its page', () => window.Shell.open(r.id)), 'route'))), (b => { b.append(watts(r.power_mw, null, 'cm-big'), small(s ? many(num(s.connections) || 0, 'player') + (num(s.share_mw) !== null ? ', ' + mw(s.share_mw) + ' each' : '') : 'Feeds nobody', s ? 'hint' : 'warning')); return b; })(el('div', 'eg-say')));
        if (r.can_power) acts.append(at(button('SET POWER', 'primary', () => E.grid.setPowerTicket(ctx, g, r, top_).then(ok => ok && done())), 'set'));
        if (r.can_move) acts.append(at(button(s ? 'MOVE' : 'CONNECT', 'secondary', () => E.grid.moveTicket(ctx, g, r).then(ok => ok && done())), 'move'));
        if (r.can_power && s) for (const n of document.documentElement.dataset.tall === 'short' ? [2] : [2, 4]) acts.append(at(button('SPLIT IN ' + n, 'secondary', () => act('split', { allocation: r.id, parts: n }, q => ({ title: 'Split ' + r.id, verb: 'SPLIT IN ' + n, done: 'SPLIT', rows: [['FEEDS', title(s)], ['NOW', E.W(r.power_mw)], q && q.effect && q.effect.parts ? ['EACH PART', E.W(q.effect.parts.each_mw, 'primary')] : null, ['IF YOU RUN SHORT', 'ONE PART FALLS, NOT ALL']].filter(Boolean), after: done }))), 'split' + n));
        if (r.can_stop) acts.append(at(button('STOP IT', 'destructive', () => act('stop', { allocation: r.id }, q => ({ title: 'Stop ' + r.id, verb: 'STOP IT', tone: 'destructive', done: 'STOPPED', rows: [['POWER', E.W(r.power_mw)], ...E.grid.effectRows(g, q), E.grid.undone], after: () => { net.sel = null; done(); } }))), 'stop'));
        if (s) acts.append(at(button('STATION', 'secondary', go('#energy/stations/' + s.id)), 'open'));
        kids.push(acts); return swap(tell, ...kids);
      }
      if (o.gone && o.gone.length && !l) {
        const src = (g.sources || []).find(q => q.id === o.gone[0].source) || { spare_mw: 0 }; let left = G.safe(g, src); const items = [];
        for (const x of o.gone.slice().sort((a, b) => a.power_mw - b.power_mw)) { const n = Math.floor(Math.min(x.power_mw, left) / 1000) * 1000; left -= n; if (n > 0 && items.length < 8) items.push({ source: x.source, to: x.destination, power_mw: n }); }
        const b = el('div', 'eg-say'); b.append(face(n0(o.gone.length) + ' FELL', 'destructive', 'cm-big'), cut(small(o.gone.slice(0, 3).map(x => title(g.by.get(x.destination) || { id: x.destination })).join(', '), 'hint')));
        const put = at(button(items.length > 1 ? 'PUT THEM BACK' : 'PUT IT BACK', 'primary', () => act('restore', { items }, q => ({ title: 'Put it back', verb: 'PUT BACK', done: 'PUT BACK', rows: ((q && q.effect && q.effect.restored) || []).map(x => ['TO', K.tight(G.station(g.by.get(x.id) || { id: x.id }), E.W(x.power_mw, 'primary'))]), after: again }))), 'put'); if (!items.length) K.disable(put, true);
        return swap(tell, head('LOST ROUTES'), b, small(items.length ? mw(items.reduce((a, x) => a + x.power_mw, 0)) + ' to put back' : mw(o.gone.reduce((a, x) => a + x.power_mw, 0)) + '. ' + (o.gone.every(x => x.source === g.player_id) ? 'You have' : 'Its source has') + ' none to spare', items.length ? 'hint' : 'warning'), el('div', 'eg-acts')), void tell.lastChild.append(put);
      }
      const w = l || losses_()[0]; if (!w) return swap(tell, head('WORST LOSS'), m ? K.empty('NOTHING TO LOSE') : missing(['mine'], paint));
      const say = el('div', 'eg-say'); say.append(face(w.dark ? n0(w.dark) : 'NOBODY', w.dark ? 'destructive' : 'primary', 'cm-big'), small((w.dark ? 'dark, if ' : 'goes dark if ') + low(lossName(w)) + ' goes', 'hint')); kids.push(head(l ? 'IF YOU LOSE IT' : 'WORST LOSS', w.id), say);
      const steps = el('div', 'eg-steps'); for (const [i, s] of (w.steps || []).slice(0, 4).entries()) { const x = el('div', 'eg-step'); x.append(small(String(i + 1), 'hint'), cut(small(title(g.by.get(s.destination) || { id: s.destination || s.id }))), K.sp(), small(s.dark ? n0(s.dark) + ' dark' : 'Nobody', s.dark ? 'destructive' : 'hint')); steps.append(x); } if (w.steps && w.steps.length > 4) steps.append(small('and ' + n0(w.steps.length - 4) + ' more', 'hint')); { const n = (w.dark || 0) - (w.steps || []).reduce((a, s) => a + (s.dark || 0), 0); if (n > 0) { const x = el('div', 'eg-step'); x.append(small('', 'hint'), cut(small(n === 1 ? 'You' : 'You and ' + many(n - 1, 'other'))), K.sp(), small(n0(n) + ' dark', 'destructive')); steps.append(x); } } if (steps.childNodes.length) kids.push(steps);
      const fixes = net.fix && net.fix.id === w.id ? net.fix.list : null, acts = el('div', 'eg-acts');
      for (const f of (fixes || []).slice(0, 2)) { const st = title(g.by.get(f.destination) || { id: f.destination }), after = f.dark_after ? n0(f.dark_after) + ' dark after' : 'Nobody dark after';
        const b = f.act === 'split' ? button('SPLIT ' + f.allocation + ' IN ' + f.parts, 'secondary', () => act('split', { allocation: f.allocation, parts: f.parts }, q => ({ title: 'Split ' + f.allocation, verb: 'SPLIT IN ' + f.parts, done: 'SPLIT', rows: [['FEEDS', st], q && q.effect && q.effect.parts ? ['EACH PART', E.W(q.effect.parts.each_mw, 'primary')] : null, ['IF YOU LOSE IT', n0(w.dark) + ' → ' + n0(f.dark_after) + ' DARK', 'primary']].filter(Boolean), after: again })))
          : button('GIVE IT ' + mw(f.less_mw) + ' LESS', 'secondary', () => act('set_power', { allocation: f.allocation, power_mw: f.power_mw }, q => ({ title: 'Lower ' + f.allocation, verb: 'SET ' + E.ws(f.power_mw), done: 'POWER SET', rows: [['FEEDS', st], ...E.grid.effectRows(g, q), ['IF YOU LOSE IT', n0(w.dark) + ' → ' + n0(f.dark_after) + ' DARK', 'primary']], after: again })));
        b.title = st + ', ' + after; const row = el('div', 'eg-fix'); row.append(at(b, 'fix' + f.act), small(after, f.dark_after ? 'warning' : 'primary')); acts.append(row); }
      if (w.kind === 'generator' && w.dark) acts.append(at(button('DEFEND IT', fixes && fixes.length ? 'secondary' : 'primary', go('#armada/settings/defend')), 'defend'));
      if (w.dark && fixes && !fixes.length) { const why = w.kind === 'generator' ? 'Too big a share to split away' : 'Nothing free would help'; if (acts.childNodes.length && document.documentElement.dataset.tall === 'short') acts.lastChild.title = why; else kids.push(small(why, 'hint')); }
      if (acts.childNodes.length) kids.push(acts); swap(tell, ...kids);
      if (w.dark && (!net.fix || net.fix.id !== w.id) && !net.asking) { net.asking = w.id; S.powerLosses(null, w.id).then(d => { net.fix = { id: w.id, list: (d && d.chosen === w.id && d.remedies) || [] }; }, () => { net.fix = { id: w.id, list: null }; }).then(() => { net.asking = null; sig.tell = ''; if (ctx.alive()) paint(); }); }
    }
    let timer = 0;
    function paint() {
      if (!ctx.alive()) return;
      const o = data.over.v; note.hidden = !!(o && data.mine.v); L.hidden = Rr.hidden = !note.hidden;
      if (!o || !data.mine.v) { K.put(note, missing(['over', 'mine'], paint)); hd.replaceChildren(el('span', '', 'MADE BY')); swap(list, head('IF YOU LOSE')); swap(tell, head('WORST LOSS')); return; }
      const h = box.clientHeight || 260, k = [o === before, data.mine.at, data.energy.at, h, box.clientWidth, net.sel, lap()].join('|');
      if (k !== sig.rows || !F0) { F0 = flow(slot(9, h), slot(9, h)); L.classList.toggle('eg-tight', h / Math.max(1, F0.ins.length) < 58); before = o; sig.rows = [true, data.mine.at, data.energy.at, h, box.clientWidth, net.sel, lap()].join('|'); if (net.sel && isId(net.sel, 6) && !route()) net.sel = null; paintRows(); paintLoss(); sig.tell = ''; }
      const t = [data.over.at, data.mine.at, net.sel, net.fix && net.fix.id, !!net.asking].join('|'); if (t !== sig.tell) { sig.tell = t; paintTell(); }
      stage.draw(); clearTimeout(timer);
    }
    R.follow(ctx, ['over', 'mine', 'energy'], paint); stage.moving(true); ctx.cleanup(() => { stage.stop(); stage.on = false; clearTimeout(timer); });
    const esc = ev => { if (ev.key === 'Escape' && net.sel) { ev.stopPropagation(); ev.preventDefault(); pick(net.sel); } }; root.addEventListener('keydown', esc);
  }

  window.ConsoleEnergy = { R, data, by, safe, grid, all, title, called, brief, whose, swap, head, missing, pic, n0, clamp, face, small, many, err, low, lap, go, at, button, words, cut, mw, watts, grams, wait, clock, secs, num, facts, foot, after, isId, views: { network } };

  /* ── The room ─────────────────────────────────────────────────────────────────────────────────────────────── */
  const SUBS = [['network', 'NETWORK'], ['capacity', 'CAPACITY'], ['stations', 'STATIONS'], ['market', 'MARKET']];
  /* Which tab an address from before this room stands under: an object's page keeps the one it was opened over. */
  const OLD = { power: 'network', allocations: 'network', outlook: 'capacity', offers: 'market', grid: 'stations', margins: 'network', infusions: 'capacity', substations: 'stations', station: 'stations', distribution: 'capacity', guild: 'stations', providers: 'market', production: 'network', vault: 'network', transfers: 'network' };
  /* Every address Energy ever had, and where it stands now. null: it is one of today's. */
  function moved(parts, q) {
    const [a, b, c, d] = parts, any = x => isId(x, 0) || isId(x, 1) || isId(x, 4), page = (sub, id, tab) => sub + '/@' + id + (tab ? '/' + tab : '');
    switch (a) {
      case 'vault': return '#you/' + (b === 'to' && isId(c, 1) ? 'send/to/' + c : b === 'sweep' ? 'balances/sweep' : b === 'send' ? 'send' : 'balances');
      case 'transfers': return '#you/balances';
      case 'power': return b === 'infuse' ? 'capacity/infuse' + (/^\d{1,12}$/.test(c || '') ? '/' + c : '') : b === 'spare' ? 'capacity/give' : ['defuse', 'move'].includes(b) && isId(c, 3) ? page('network', c, b) : b === 'route' && isId(c, 6) ? 'network/if/' + c : 'network';
      case 'infusions': return 'capacity/infuse';
      case 'allocations': return b === 'new' ? 'capacity/give' + (isId(c, 4) ? '/' + c : '') + (c === 'from' && any(d) ? '?from=' + d : q ? '?' + q : '') : isId(b, 6) ? page('network', b) : 'network';
      case 'distribution': return 'capacity/give' + (isId(b, 4) ? '/' + b : '');
      case 'outlook': return b === 'lose' ? 'network' + (/^\d{1,2}-\d+/.test(d || '') ? '/if/' + d : '') : 'capacity' + (any(b) ? '/day/' + b : '');
      case 'margins': return 'network/players'; case 'production': return 'network';
      case 'grid': return b === 'allocate' ? 'capacity/give' + (isId(c, 4) ? '/' + c + (q ? '?' + q : '') : '') : b === 'guild' ? 'stations' + (isId(c, 0) ? '/guild/' + c : '') : 'stations' + (isId(b, 4) ? '/' + b + (c === 'cap' ? '/cap' : '') : '');
      case 'substations': case 'station': return 'stations' + (isId(b, 4) ? '/' + b : '');
      case 'guild': return 'stations' + (isId(b, 0) ? '/guild/' + b : '');
      case 'providers': return 'market/yours';
      case 'offers': return b === 'new' ? 'market/new' : isId(b, 10) ? page('market', b) : isId(b, 11) ? page('market', b, c === 'extend' ? c : '') : 'market/yours';
      case 'stations': return b === 'new' ? 'stations/build' + (any(d) || isId(d, 6) ? '/' + d : '') : isId(b, 4) && ['players', 'access', 'sells', 'fit'].includes(c) ? page('stations', b, c === 'fit' ? '' : c) : null;
      case 'market': return b === 'sell' ? 'market/new' : b === 'shortfall' ? 'capacity/rent' : b === 'compare' ? 'market' : b === 'agreements' ? 'market/rented' : b === 'providers' ? 'market/yours' : b === 'extend' ? (isId(c, 11) ? page('market', c, 'extend') : 'market/rented') : null;
      default: return a && !SUBS.some(s => s[0] === a) ? 'network' : null;
    }
  }
  function render(ctx) {
    const [path, q] = location.hash.replace(/^#\/?/, '').split('?'), parts = path.split('/').filter(Boolean).slice(1).map(x => { try { return decodeURIComponent(x); } catch (e) { return x; } }), to = moved(parts, q);
    if (to) { const h = to[0] === '#' ? to : '#energy/' + to; history.replaceState(history.state, '', h); return to[0] === '#' ? window.Shell.go(h) : ctx.refresh(); }
    ctx.rest = ctx.rest.map(x => String(x === null || x === undefined ? '' : x).split('?')[0]);
    window.ConsoleEnergy.views[ctx.sub](ctx);
  }
  window.Shell.register('energy', { title: 'Energy', about: 'Network, capacity, stations, market', bare: true, subs: SUBS, owns: p => OLD[p] || null, render });
  window.ConsoleEnergy.moved = moved;
})();
