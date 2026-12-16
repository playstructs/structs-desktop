/* Structs Desktop — energy: the graphs, and the acts on them.
 *
 * Every graph answers one question and carries the act its answer calls for:
 *   power      where is my power going?     a flow; each band is pressed to change, move, split or stop it
 *   outlook    when do I run short?         headroom, the last day as recorded and the next as already scheduled
 *   lose       what does one loss take?     each source taken away, played out by the chain's own cascade
 *   market     at what price?               the whole market cheapest first, price against power
 *   fit        how many more fit?           what each player gets as more join, against what the hungriest needs
 *
 * window.ConsolePower.make(h, grid) → those screens, on the Energy area's helpers (room-energy.js) and the grid's own
 * acts (energy-grid.js tools). Figures are the backend's (power_outlook.rs); nothing here guesses. Charts are SVG built
 * node by node, their words laid over them in the page's own type; names are other players' text: text nodes only.
 */
(function () {
  'use strict';
  const K = window.Kit, NS = 'http://www.w3.org/2000/svg';
  const isId = (x, kind) => new RegExp('^' + (kind == null ? '\\d{1,2}' : kind) + '-\\d{1,9}$').test(String(x || ''));
  const known = v => v != null && v !== '' && Number.isFinite(Number(v));
  const W = (mw, t) => K.LN(K.watts(mw), t);
  const ws = mw => K.up(W(mw).textContent);
  const few = (n, one, many) => K.num(n) + ' ' + (n === 1 ? one : many || one + 'S');
  const ON = 'var(--accent-primary)', SIDE = 'var(--accent-secondary)', HOT = 'var(--accent-destructive)', WARN = 'var(--text-warning)', LINE = 'var(--border-subtle)', AXIS = 'var(--text-hint)', DARK = 'var(--surface-default)';

  /* ── Drawing ────────────────────────────────────────────────────────────── */
  function svg(tag, attrs, title) {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs || {})) if (v != null) n.setAttribute(k, String(v));
    if (title) { const t = document.createElementNS(NS, 'title'); t.textContent = title; n.append(t); }
    return n;
  }
  /* A chart as wide as its room: draw(w) → {h, marks: [svg], labels: [node]}; drawn again when the room changes.
     `name` is what it shows, in words: everything in it is also said by the rows beside it. */
  function chart(name, draw, opts) {
    const box = K.el('div', 'en-chart'); box.setAttribute('role', opts && opts.group ? 'group' : 'img'); box.setAttribute('aria-label', name);
    let last = 0;
    box.draw = () => {
      const w = Math.max((opts && opts.least) || 300, Math.floor(box.clientWidth || last || 640)); last = w;
      const d = draw(w), s = svg('svg', { width: w, height: d.h, viewBox: '0 0 ' + w + ' ' + d.h, 'shape-rendering': 'crispEdges' });
      s.append(...d.marks); box.style.height = d.h + 'px';
      box.replaceChildren(s, ...d.labels.filter(Boolean));
    };
    box.draw();
    if (typeof ResizeObserver === 'function') { try { new ResizeObserver(() => { if (box.isConnected && Math.abs(box.clientWidth - last) > 1) box.draw(); }).observe(box); } catch (e) { /* drawn at its first width */ } }
    return box;
  }
  /* Words on a chart, placed by pixel. x from the left, or from the right with `end`; `mid` centres them on x. */
  function at(x, y, node, o) {
    const n = K.el('div', 'en-at'); o = o || {};
    n.style.top = Math.round(y) + 'px'; n.style[o.end ? 'right' : 'left'] = Math.round(x) + 'px';
    if (o.mid) n.style.transform = 'translateX(-50%)';
    if (o.w) n.style.maxWidth = Math.round(o.w) + 'px';
    n.append(typeof node === 'string' ? K.L(node, o.t || 'hint') : node);
    return n;
  }
  const hline = (y, x0, x1, c) => svg('path', { d: 'M' + x0 + ' ' + Math.round(y) + 'H' + x1, stroke: c || LINE, 'stroke-width': 1 });
  /* Round steps for an axis that holds [lo, hi]. */
  function ticks(lo, hi, n) {
    const span = hi - lo || 1, raw = span / (n || 4), mag = Math.pow(10, Math.floor(Math.log10(raw))), step = [1, 2, 5, 10].map(m => m * mag).find(s => s >= raw) || 10 * mag, out = [];
    for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-6; v += step) out.push(Math.abs(v) < step * 1e-6 ? 0 : v);
    return out;
  }
  const sig = v => (v >= 100 ? Math.round(v) : Number(v.toPrecision(3)));
  const when = secs => (secs < 60 ? 'NOW' : K.span(secs));

  function make(h, grid) {
    const S = window.ConsoleServices, Shell = window.Shell, G = window.ConsoleGrid;
    const { head, two, flush, bad, kvw, follower, who, holder, soft, say, opt } = h;
    const { signIt, ask, problems, names, to2, worse, sourceName, sourceWords, signsWords, pickStation, quick, ROUTE } = grid.tools;
    const G4 = 4;
    const R = { route: id => '#energy/power/route/' + id, spare: '#energy/power/spare', outlook: id => '#energy/outlook' + (id ? '/' + id : ''), lose: (id, loss) => '#energy/outlook/lose' + (id ? '/' + id : '') + (loss ? '/' + loss : ''),
      give: (id, mw) => ROUTE.into(id) + '?give=' + Math.ceil(mw / 1000) };
    const alphaFor = (mw, commission) => Math.ceil((mw / 1e6 / (1 - (commission || 0))) * 10) / 10;

    const stationOf = (by, id) => by.get(id) || { id };
    const placeName = (by, x) => (x.kind === 'substation' ? G.stationTitle(stationOf(by, x.id)) || x.id : x.kind === 'player' ? 'You' : x.name || x.id);
    const placeNode = (by, x, tone) => (x.kind === 'substation' ? G.station(stationOf(by, x.id), tone, ROUTE.station(x.id)) : x.kind === 'player' ? K.L('YOU', tone) : G.guild({ id: x.id, name: x.name }, tone));
    const byOf = rows => new Map((rows || []).map(s => [s.id, s]));
    /* A question, its answer, and the page that shows why: a tile that is a door. */
    function askTile(q, value, sub, href, tone) {
      const t = K.stat(q, value, sub, tone), a = K.el('a', 'en-ask');
      a.href = href; a.setAttribute('aria-label', q + ': ' + t.textContent.slice(q.length) + '. Open');
      a.append(t);
      return a;
    }
    /* One thing worth doing: what, why, and the press that does it. */
    function move(icon, what, why, verb, to, tone) {
      const r = K.row(K.ic(icon, 'sm', tone === 'warning' ? 'text-warning' : 'accent-secondary'), what && what.nodeType ? what : K.L(what), why ? K.L(why, 'hint') : null, K.sp(), K.link(verb, to, tone === 'warning' ? 'primary' : 'accent'));
      r.classList.add('en-move');
      return r;
    }

    /* ── Power: the flow ─────────────────────────────────────────────────── */
    /* ins/outs: {key, name, words, mw, tone, act: node, pick, lost, spare}. Bands are as thick as their power; one too
       thin to see is drawn 3px, and its figure is beside it. */
    function flow({ ins, outs, total, title, pick, onPick }) {
      return chart('Where your power goes: ' + ins.map(x => x.name + ' ' + ws(x.mw)).join(', ') + ' in; ' + outs.map(x => x.name + (x.lost ? ' lost' : ' ' + ws(x.mw))).join(', ') + ' out', w => {
        const narrow = w < 560, XL = narrow ? 132 : 186, XR = w - (narrow ? 176 : 228), mid = (XL + XR) / 2, X1 = Math.round(mid - 48), X2 = X1 + 96, top = Math.max(1, ins.reduce((n, x) => n + x.mw, 0), outs.reduce((n, x) => n + (x.lost ? 0 : x.mw), 0)), px = v => Math.max(3, Math.round((v / top) * 132));
        const place = list => { let y = 4; return list.map(x => { const t = x.lost ? 8 : px(x.mw), tall = t >= 40, room = Math.max(t, tall ? 48 : 18), o = { x, t, y: y + (room - t) / 2, c: y + room / 2, tall }; y += room + (narrow ? 2 : 3); return o; }); };
        const L_ = place(ins), R_ = place(outs), H = Math.max(120, (L_.length ? L_.at(-1).c + Math.max(L_.at(-1).t / 2, 9) : 0), (R_.length ? R_.at(-1).c + Math.max(R_.at(-1).t / 2, 9) : 0)) + 4;
        const inner = list => list.reduce((n, o) => n + (o.x.lost ? 2 : o.t), 0), nodeH = Math.max(64, inner(L_), inner(R_)), ny = Math.max(2, (H - nodeH) / 2), marks = [], labels = [];
        const band = (x0, y0, x1, y1, t, o) => {
          const a = x0 + 18, b = x1 - 18, on = o.key === pick, lost = o.lost, p = svg('path', { d: 'M' + x0 + ' ' + y0 + 'H' + a + 'L' + b + ' ' + y1 + 'H' + x1 + 'V' + (y1 + t) + 'H' + b + 'L' + a + ' ' + (y0 + t) + 'H' + x0 + 'Z', 'shape-rendering': 'auto',
            fill: lost ? 'none' : on || o.spare ? ON : SIDE, 'fill-opacity': on ? 0.7 : o.spare ? 0.3 : 0.42, stroke: lost ? HOT : on || o.spare ? ON : null, 'stroke-dasharray': lost ? '4 3' : null }, o.name + (lost ? ', lost' : ', ' + ws(o.mw)));
          if (o.pick && onPick) { p.classList.add('en-band'); p.addEventListener('click', () => onPick(o)); }
          marks.push(p);
        };
        let y = ny;
        for (const o of L_) { band(XL, Math.round(o.y), X1, Math.round(y), o.t, o.x); y += o.x.lost ? 2 : o.t; }
        y = ny;
        for (const o of R_) { band(X2, Math.round(y), XR, Math.round(o.y), o.t, o.x); y += o.x.lost ? 2 : o.t; }
        marks.push(svg('rect', { x: X1, y: Math.round(ny), width: 96, height: Math.round(nodeH), fill: DARK, stroke: ON }));
        const num = K.add(K.D(''), [K.watts(total)]); num.style.lineHeight = '22px';
        const centre = K.col(title, num); centre.classList.add('en-centre');
        labels.push(at(X1 + 48, ny + nodeH / 2 - 20, centre, { mid: true }));
        const words = (o, tone) => { const n = K.nm(K.up(o.x.name), o.x.lost ? 'destructive' : o.x.key === pick ? 'primary' : tone), v = o.x.lost ? null : W(o.x.mw, o.x.spare ? 'primary' : 'hint'); n.title = o.x.name; return o.tall ? K.col(n, v, o.x.sub ? K.L(o.x.sub, o.x.subTone || 'hint') : null) : K.tight(n, v); };
        for (const o of L_) { const n = words(o); n.classList.add('en-in'); labels.push(at(w - XL + 6, o.c - (o.tall ? (o.x.sub ? 24 : 16) : 8), n, { end: true, w: XL - 8 })); }
        for (const o of R_) { const a = o.x.act ? K.tight(...[].concat(o.x.act)) : null, n = words(o); n.classList.add('en-out'); labels.push(at(XR + 8, o.c - (o.tall ? (o.x.sub ? 24 : 16) : 8), n, { w: w - XR - 8 - (a ? (o.x.acts || 66) : 0) })); if (a) labels.push(at(0, o.c - 8, a, { end: true })); }
        return { h: Math.round(H), marks, labels };
      }, { group: true });
    }

    const MOST = 5;
    const more = (rows, name, href) => { if (rows.length <= MOST) return rows; const rest = rows.slice(MOST - 1); return [...rows.slice(0, MOST - 1), { key: 'rest', name: few(rest.length, 'other'), mw: rest.reduce((n, x) => n + x.mw, 0), act: href ? K.link('ALL', href) : null }]; };
    function sourcesOf(e, inf, share, g, src) {
      if (src.id !== g.player_id) return [{ key: 'stake', name: 'Its stake', mw: src.capacity_mw }];
      const rows = (inf && !inf.unread && Array.isArray(inf.infusions) ? inf.infusions : []).filter(x => x.player_id === g.player_id && Number(x.capacity_mw) > 0 && !x.dead && !x.destroyed).map(x => {
        const n = (String(x.destination_label || '').split(' · ')[1] || x.destination_id), struct = x.destination_type !== 'reactor';
        return { key: x.destination_id, name: struct ? K.structName(n) : 'Reactor ' + n, mw: Number(x.capacity_mw), sub: struct ? 'CAN BE DESTROYED' : null, subTone: struct ? 'warning' : null };
      }).sort((a, b) => b.mw - a.mw);
      const rest = Math.max(0, src.capacity_mw - rows.reduce((n, x) => n + x.mw, 0));
      const out = more(rows, 'SOURCES', '#energy/power/infuse');
      if (rest >= 1000) out.push({ key: 'own', name: rows.length ? 'Reactor bonus' : 'Your own', mw: rest });
      if (share > 0) out.push({ key: 'share', name: 'Station share', mw: share });
      return out;
    }

    /* The flow and its acts, read on their own so the rest of the page never waits for them. `unread` is what stands
       in its place when it cannot be read. */
    function power(ctx, { route, spare, e, inf, rep, unread }) {
      const box = holder(); K.put(box, K.loading('READING THE GRID'));
      (async () => {
        try {
          const [o, m, rented] = await Promise.all([S.powerOverview(), soft(S.energyMarket()), soft(S.powerRented())]);
          if (!o || o.ok !== true || !o.grid) throw Error('Your grid was not returned.');
          if (ctx.alive()) K.put(box, draw(ctx, { o, e, inf, m, rented, rep }, { route, spare }));
        } catch (err) { if (ctx.alive()) K.put(box, K.failed(say(err), () => ctx.refresh()), ...(unread ? unread() : [])); }
      })();
      return box;
    }
    function draw(ctx, { o, e, inf, m, rented, rep }, { route, spare }) {
      const g = { ...o.grid, by: byOf(o.grid.stations) }, me = g.player_id, picked = route && g.allocations.find(a => a.id === route);
      const sources = g.sources.filter(s => s.primary || (s.kind === 'guild' && s.capacity_mw > 0));
      let src = sources.find(s => picked && s.id === picked.source) || sources.find(s => s.primary) || sources[0];
      if (!src) return K.stack(K.empty('NO POWER OF YOUR OWN YET'), K.row(K.sp(), K.btn('INFUSE', 'primary', '#energy/power/infuse')));
      const low = lowest(m, me), soon = o.soonest, worst = o.worst;
      const body = holder();
      /* What can really be given: from you, no more than leaves your own structs on. */
      const canGive = s => (s.primary ? Math.max(0, Math.min(s.spare_mw, e.headroom_mw)) : s.spare_mw), spareAll = canGive(src);

      /* The four questions, each a door to its page. */
      const tiles = K.grid(G4,
        askTile('HEADROOM', K.watts(e.headroom_mw), 'OF ' + ws(e.supply_mw), R.outlook(me), e.headroom_mw < 0 ? 'destructive' : null),
        soon ? askTile('RUNS SHORT', soon.short_in_secs > 0 ? when(soon.short_in_secs) : 'NOW', K.up(placeName(g.by, soon)), R.outlook(soon.id), soon.short_in_secs > 0 ? 'warning' : 'destructive') : askTile('RUNS SHORT', 'NOT TODAY', 'NOTHING SCHEDULED TO', R.outlook()),
        worst ? askTile('ONE LOSS TAKES', K.num(worst.dark), worst.dark === 1 ? 'PLAYER DOWN' : 'PLAYERS DOWN', R.lose(worst.subject.id, worst.id), 'destructive') : o.sources_unread ? askTile('ONE LOSS TAKES', '—', 'SOURCES UNREAD', R.lose(), 'warning') : askTile('ONE LOSS TAKES', 'NOBODY', 'DOWN WITH IT', R.lose()),
        low ? askTile('SELLS FROM', priceWord(low.price) + 'α', 'A KW, A DAY', '#energy/market/sell', 'primary') : askTile('SELLS FROM', '—', 'NO OFFERS TO MATCH', '#energy/market/sell'));

      function outsOf(s) {
        const mine = g.allocations.filter(a => a.source === s.id).sort((a, b) => b.power_mw - a.power_mw), gone = (o.gone || []).filter(x => x.source === s.id);
        const rows = mine.map(a => { const st = a.destination ? stationOf(g.by, a.destination) : null; return { key: a.id, name: st ? G.stationTitle(st) || st.id : 'Not connected', mw: a.power_mw || 0, pick: true, alloc: a, sub: st && known(st.players_read) ? few(st.players_read, 'PLAYER') : null,
          act: K.name(K.link(a.can_power || a.can_move ? 'CHANGE' : 'OPEN', a.can_power ? R.route(a.id) : ROUTE.one(a.id)), 'Change ' + a.id) }; });
        const out = [...gone.map(x => ({ key: x.id, name: G.stationTitle(stationOf(g.by, x.destination)) || x.destination, mw: x.power_mw, lost: true, act: K.link('PUT BACK', R.give(x.destination, Math.min(x.power_mw, canGive(s) || x.power_mw)), 'primary'), acts: 84 })), ...more(rows, 'ROUTES', ROUTE.all)];
        if (s.primary && o.structs_mw > 0) out.push({ key: 'own', name: 'Your structs', mw: o.structs_mw, act: K.link('OPEN', '#armada/roster/' + me) });
        if (canGive(s) > 0) out.push({ key: 'spare', name: 'Spare', mw: canGive(s), spare: true, pick: true, acts: 92, act: [K.link('SELL', '#energy/market/sell'), K.link('GIVE', ROUTE.from(s.id))] });
        return out;
      }
      const onPick = x => Shell.go(x.key === 'spare' ? R.spare : R.route(x.key));
      const picture = () => flow({ ins: sourcesOf(e, inf, src.primary ? o.share_mw : 0, g, src), outs: outsOf(src), total: src.capacity_mw + (src.primary ? o.share_mw : 0), title: src.primary ? K.L('YOU') : K.nm(K.up(src.name || src.id)), pick: picked ? picked.id : spare ? 'spare' : null, onPick });
      const subjects = () => (sources.length > 1 ? K.chips(...sources.slice(0, 6).map(s => K.chip(K.up(s.primary ? 'You' : s.name || s.id), s.id === src.id, () => { src = s; paint(); }))) : null);
      function paint() {
        const gone = (o.gone || []).filter(x => x.source === src.id);
        K.put(body, picked || spare ? null : tiles, subjects(), picture(),
          picked ? routePanel(ctx, g, picked, { ...src, can_mw: canGive(src) }) : spare ? sparePanel() : K.stack(
            K.row(K.link('+ INFUSE', '#energy/power/infuse'), K.link('+ RENT', '#energy/market'), K.sp(), K.link('+ NEW SUBSTATION', '#energy/stations/new')),
            gone.length ? putBack(ctx, g, { ...src, spare_mw: canGive(src) }, gone) : null, worth()));
      }
      /* What is worth doing, the most pressing first: only what the figures above bear out. */
      function worth() {
        const rows = [], yours = s => s.ours || s.id === o.home;
        if (soon && soon.kind === 'substation' && soon.fix_mw > 0) rows.push(move('alert', K.L('GIVE ' + K.up(placeName(g.by, soon)) + ' ' + ws(soon.fix_mw)), 'SHORT ' + (soon.short_in_secs > 0 ? 'IN ' + when(soon.short_in_secs) : 'NOW') + ' · ' + few(soon.players, 'PLAYER'), 'GIVE', R.give(soon.id, soon.fix_mw), 'warning'));
        else if (soon) rows.push(move('alert', K.up(placeName(g.by, soon)) + ' RUN' + (soon.kind === 'player' ? '' : 'S') + ' SHORT', soon.short_in_secs > 0 ? 'IN ' + when(soon.short_in_secs) : 'NOW', 'SEE WHY', R.outlook(soon.id), 'warning'));
        if (o.fix) rows.push(move('alert', 'TAKE ' + ws(o.fix.remedy.less_mw) + ' OFF ' + K.up(G.stationTitle(stationOf(g.by, o.fix.remedy.destination)) || o.fix.remedy.destination), 'SO ONE LOSS TAKES ' + (o.fix.remedy.dark_after ? K.num(o.fix.remedy.dark_after) : 'NOBODY') + ', NOT ' + K.num(o.fix.loss.dark), 'LOWER', R.route(o.fix.remedy.allocation), 'warning'));
        for (const s of g.stations.filter(s => yours(s) && s.dark > 0 && !(soon && soon.id === s.id)).sort((a, b) => b.dark - a.dark).slice(0, 2)) rows.push(move('alert', K.L(K.up(G.stationTitle(s) || s.id) + ' HAS ' + K.num(s.dark) + ' OFF'), 'THEY NEED ' + ws(s.dark_need_mw) + ' EACH', 'ADD POWER', ROUTE.into(s.id) + '?need=' + Math.ceil(Number(s.dark_need_mw) / 1000), 'warning'));
        const idle = g.allocations.filter(a => a.yours && !a.destination);
        if (idle.length) rows.push(move('transfers', 'CONNECT ' + (idle.length === 1 ? idle[0].id : few(idle.length, 'ALLOCATION')), ws(idle.reduce((n, a) => n + (a.power_mw || 0), 0)) + ' FEEDS NOBODY', 'CONNECT', idle.length === 1 ? ROUTE.one(idle[0].id) : ROUTE.all));
        const days = rented && !rented.unread && Array.isArray(rented.days) ? rented.days : null, lately = days ? days.slice(-7).reduce((n, v) => n + v, 0) / 7 : 0;
        if (low && lately > 1000 && spareAll > 1e6) rows.push(move('transfers', 'SELL SOME OF YOUR SPARE', ws(lately) + ' A DAY WAS RENTED THIS WEEK', 'SELL', '#energy/market/sell'));
        return K.sec('WORTH DOING', ...(rows.length ? rows.slice(0, 5) : [K.empty('NOTHING NEEDS DOING')]));
      }
      /* What the spare could do, side by side in what each takes and gives back. */
      function sparePanel() {
        const rows = [], row = (use, takes, gets, tone, verb, to) => rows.push([use, takes, K.L(gets, tone), K.link(verb, to, tone === 'primary' ? 'primary' : 'accent')]);
        if (soon && soon.kind === 'substation' && soon.fix_mw > 0) row('KEEP ' + K.up(placeName(g.by, soon)) + ' ON', W(soon.fix_mw), few(soon.players, 'PLAYER') + ' PAST TODAY', 'primary', 'GIVE', R.give(soon.id, soon.fix_mw));
        for (const s of g.stations.filter(x => (x.ours || x.id === o.home) && x.dark > 0).sort((a, b) => b.dark - a.dark).slice(0, 2)) row('BRING BACK ' + K.up(G.stationTitle(s) || s.id), '—', few(s.dark, 'PLAYER') + ' OFF NOW', null, 'GIVE', ROUTE.into(s.id) + '?need=' + Math.ceil(Number(s.dark_need_mw) / 1000));
        row('SELL IT', 'ANY', low ? 'FROM ' + low.price.toLocaleString('en-US', { maximumSignificantDigits: 3 }) + ' ALPHA A KW, A DAY' : 'NO PRICE TO MATCH', null, 'SELL', '#energy/market/sell');
        const en = rep && !rep.unread ? rep.energy : null;
        if (en && known(en.supportable_more)) row('MORE REPLICANTS', '—', K.num(en.supportable_more) + ' FIT ALREADY', null, 'REPLICATE', '#armada/replicate');
        if (worst && worst.left_mw < 0 && worst.subject.id === src.id) { const all = worst.power_mw; row('COVER LOSING ' + K.up(worst.name || worst.kind), W(all), few(worst.dark, 'PLAYER') + ' STAY ON' + (spareAll < all ? ' · ' + ws(all - spareAll) + ' SHORT' : ''), spareAll < all ? 'warning' : 'primary', 'SEE WHY', R.lose(worst.subject.id, worst.id)); }
        return K.stack(flush(K.sec('WHAT ' + ws(spareAll) + ' COULD DO', K.table([['USE', 34], ['TAKES', 15], ['WHAT YOU GET', 36], ['', 15]], rows, { label: 'Uses for your spare power' }))), K.row(K.sp(), K.link('CLOSE', '#energy/power')));
      }
      paint();
      return body;
    }

    /* A route in hand: its power, what that does there and to you, and what it does to your risk. */
    function routePanel(ctx, g, a, src) {
      const s = a.destination ? stationOf(g.by, a.destination) : null, max = (src.can_mw || 0) + (a.power_mw || 0), status = K.col(), then = holder(), risk = holder();
      let mw = a.power_mw, p = null, seq = 0, base = null;
      const go = K.btn('SET POWER', 'primary', () => p && signIt(ctx, g, { act: 'set_power', args: { allocation: a.id, power_mw: mw }, p, title: 'Change ' + a.id, verb: 'SET ' + ws(mw), done: 'POWER SET', rows: grid.tools.effectRows(g, p), after: () => Shell.go('#energy/power') }), true);
      const run = follower(ctx, status, async () => (mw > 0 && mw !== a.power_mw ? S.gridPreview('set_power', { allocation: a.id, power_mw: mw }) : null), r => {
        p = r && r.ok === true ? r : null; K.disable(go, !p); go.textContent = p ? 'SET ' + ws(mw) : 'SET POWER';
        const e = (r && r.effect) || {}, x = e.station;
        K.put(then, K.sec('THEN', K.kv('SPARE', p ? to2(max - a.power_mw, Math.max(0, max - mw)) : W(max - a.power_mw)), s ? K.kv('EACH', x ? to2(x.share_mw, x.share_after_mw, worse(x.share_mw, x.share_after_mw)) : W(s.share_mw)) : null,
          K.kv('LOSE POWER', x ? names(x.losing) || 'NOBODY' : 'NOBODY', x && names(x.losing) ? 'destructive' : null), x && names(x.regaining) ? K.kv('BACK ON', names(x.regaining), 'primary') : null, s && known(s.drawn_mw) ? K.kv('USED THERE', W(s.drawn_mw)) : null));
        weigh();
        return r ? problems(r) : null;
      });
      const lossName = l => K.up(l.kind === 'share' ? 'Station share' : (l.kind === 'reactor' ? 'Reactor ' : '') + (l.name || l.id));
      async function weigh() {
        const turn = ++seq;
        try {
          if (!base) base = await S.powerLosses(src.id);
          const now = mw > 0 && mw !== a.power_mw ? await S.powerLosses(src.id, null, { id: a.id, power_mw: mw }) : base;
          if (turn !== seq || !ctx.alive()) return;
          const then_ = new Map(now.losses.map(l => [l.id, l])), rows = base.losses.filter(l => l.dark || (then_.get(l.id) || {}).dark).slice(0, 3);
          K.put(risk, K.sec('IF YOU LOSE', ...(rows.length ? rows.map(l => { const n = then_.get(l.id) || l; return kvw(lossName(l), n.dark === l.dark ? K.L(K.num(l.dark) + ' OFF', 'destructive') : K.tight(K.L(K.num(l.dark)), K.L('→', 'hint'), K.L(K.num(n.dark) + ' OFF', n.dark ? 'warning' : 'primary'))); }) : [K.empty('ANY ONE THING, NOBODY')]), K.tight(K.sp(), K.link('SEE WHY', R.lose(src.id)))));
        } catch (err) { if (turn === seq && ctx.alive()) K.put(risk, K.sec('IF YOU LOSE', K.failed(err, null, true))); }
      }
      K.put(risk, K.sec('IF YOU LOSE', K.loading('READING')));
      const amt = a.can_power ? G.amount('Power', a.power_mw, v => { mw = v; run(); }) : null;
      const split = n => ask(ctx, g, 'split', { allocation: a.id, parts: n }, q => ({ title: 'Split ' + a.id, verb: 'SPLIT IN ' + n, done: 'SPLIT', rows: [['FEEDS', s ? G.station(s) : '—'], ['NOW', W(a.power_mw)], q && q.effect && q.effect.parts ? ['EACH PART', W(q.effect.parts.each_mw, 'primary')] : null, ['IF YOU RUN SHORT', 'ONE PART FALLS, NOT ALL']].filter(Boolean), after: () => Shell.go('#energy/power') }));
      const moveTo = anchor => pickStation(g, anchor, a.destination, to => { if (to) ask(ctx, g, 'connect', { allocation: a.id, to }, q => ({ title: 'Move ' + a.id, verb: 'MOVE', done: 'MOVED', rows: [['TO', G.station(stationOf(g.by, to), 'primary')], ['POWER', W(a.power_mw)], ...grid.tools.effectRows(g, q)], after: () => Shell.go('#energy/power') })); }, { skip: [a.source] });
      const left = K.sec((s ? K.up(G.stationTitle(s) || s.id) + ' · ' : '') + a.id, amt || K.kv('POWER', W(a.power_mw)), amt ? quick(amt, max) : null,
        a.can_move ? kvw('MOVE TO', (() => { const l = K.link('CHOOSE', () => moveTo(l)); return l; })()) : null, a.can_power && s ? kvw('SPLIT IN', K.tight(...[2, 4, 8].map(n => K.name(K.link(String(n), () => split(n)), 'Split in ' + n)))) : null);
      run(true);
      return K.stack(two(K.grid(3, left, then, risk)), status, K.row(K.link('OPEN ' + a.id, ROUTE.one(a.id)), a.can_stop ? K.link('STOP IT', () => ask(ctx, g, 'stop', { allocation: a.id }, q => ({ title: 'Stop ' + a.id, verb: 'STOP', tone: 'destructive', done: 'STOPPED', rows: [['POWER', W(a.power_mw)], ...grid.tools.effectRows(g, q)], after: () => Shell.go('#energy/power') })), 'destructive') : null,
        K.sp(), K.btn('CANCEL', 'secondary', '#energy/power'), amt ? go : null));
    }

    /* What a loss took down, put back at what its source can give now: the smaller ones whole, the biggest as much as is left. */
    function putBack(ctx, g, src, gone) {
      let left = Math.max(0, src.spare_mw);
      const give = new Map();
      for (const x of gone.slice().sort((a, b) => a.power_mw - b.power_mw)) { const n = Math.floor(Math.min(x.power_mw, left) / 1000) * 1000; give.set(x.id, n); left -= n; }
      const items = gone.filter(x => give.get(x.id) > 0).slice(0, 8).map(x => ({ source: x.source, to: x.destination, power_mw: give.get(x.id) }));
      const table = K.table([['WHAT IT FED', 36], ['LOST', 18], ['IT WAS', 18], ['GIVE NOW', 18], ['', 10]], gone.map(x => [G.station(stationOf(g.by, x.destination), null, ROUTE.station(x.destination)), K.agoWords(x.at_ms), W(x.power_mw), give.get(x.id) > 0 ? W(give.get(x.id), 'primary') : K.L('NONE LEFT', 'warning'), give.get(x.id) > 0 ? K.link('GIVE', R.give(x.destination, give.get(x.id))) : '—']));
      return K.stack(bad(flush(K.sec('LOST · ' + gone.length, table))), items.length ? K.row(K.sp(), K.btn(items.length > 1 ? 'PUT THEM BACK' : 'PUT IT BACK', 'primary', () => ask(ctx, g, 'restore', { items }, q => ({ title: 'Put it back', verb: 'PUT BACK', done: 'PUT BACK', rows: (q && q.effect && q.effect.restored || []).map(x => ['TO', K.tight(G.station(stationOf(g.by, x.id)), W(x.power_mw, 'primary'))]) })))) : null);
    }

    /* ── Outlook: the day behind and the day ahead ───────────────────────── */
    const views = (on, id) => K.chips(...[['day', 'NEXT DAY', R.outlook(id)], ['lose', 'IF YOU LOSE', R.lose(id)]].map(([k, w, to]) => K.chip(w, k === on, to)));
    function subjectChips(by, list, id, to) {
      const show = list.slice(0, 5); if (id && !show.some(s => s.id === id)) { const x = list.find(s => s.id === id); if (x) show[show.length - 1] = x; }
      return K.chips(...show.map(s => K.chip(K.up(placeName(by, s)) + (s.short_in_secs == null ? '' : s.short_in_secs > 0 ? ' ' + when(s.short_in_secs) : ' SHORT'), s.id === id, to(s.id), s.short_in_secs === 0 ? 'destructive' : s.short_in_secs != null ? 'warning' : null)), list.length > show.length ? K.L('+' + (list.length - show.length), 'hint') : null);
    }
    const WHAT = { rental_in: 'RENT ENDS', rental_out: 'YOUR SALE ENDS', build: 'FINISHES' };
    const eventWords = v => (v.what === 'build' ? (v.count > 1 ? few(v.count, 'BUILD') + ' FINISH' : K.up(v.name || 'BUILD') + ' FINISHES') : (v.name ? K.up(v.name) + ' · ' : '') + WHAT[v.what]);
    /* Headroom over two days: past [[ms, mw]], then the events as steps. `fix` is the same day with that much more in it. */
    function dayChart(s, past, now, lift) {
      return chart(placeName(new Map(), s) + ' headroom, the last day and the next. Now ' + ws(s.headroom_mw) + (s.short_in_secs != null ? ', under nothing in ' + when(s.short_in_secs) : ', never under nothing'), w => {
        const X0 = 62, X1 = w - 4, HGT = 186, top = 10, bot = 160, x = secs => X0 + ((secs + 86400) / 172800) * (X1 - X0);
        const before = (past || []).map(([ms, v]) => [Math.max(-86400, (ms - now) / 1000), v]).filter(p => p[0] <= 0), after = [[0, s.headroom_mw], ...s.events.map(v => [v.in_secs, v.after_mw])];
        const fixed = lift ? after.map(([t, v]) => [t, v + lift]) : [];
        const all = [0, s.headroom_mw, ...before.map(p => p[1]), ...after.map(p => p[1]), ...fixed.slice(1).map(p => p[1])];
        let lo = Math.min(...all), hi = Math.max(...all); const pad = (hi - lo || Math.abs(hi) || 1) * 0.12; hi += pad; if (lo < 0) lo -= pad;
        const y = v => Math.round(top + ((hi - v) / (hi - lo)) * (bot - top)), marks = [], labels = [], end = Math.round(X1);
        for (const v of ticks(lo, hi, 4)) { marks.push(hline(y(v), X0, end, v === 0 ? AXIS : LINE)); labels.push(at(w - X0 + 6, y(v) - 8, v === 0 ? '0' : (v < 0 ? '-' : '') + ws(Math.abs(v)), { end: true })); }
        const line = (pts, tail) => { let d = 'M' + Math.round(x(pts[0][0])) + ' ' + y(pts[0][1]); for (const p of pts.slice(1)) d += 'H' + Math.round(x(p[0])) + 'V' + y(p[1]); return d + 'H' + Math.round(x(tail)); };
        for (let i = 0; i < after.length; i++) { const [t, v] = after[i], to = i + 1 < after.length ? after[i + 1][0] : 86400; if (v < 0) marks.push(svg('rect', { x: Math.round(x(t)), y: y(0), width: Math.round(x(to) - x(t)), height: y(v) - y(0), fill: HOT, 'fill-opacity': 0.22 })); }
        marks.push(svg('path', { d: 'M' + Math.round(x(0)) + ' ' + top + 'V' + bot, stroke: 'var(--border)' }));
        if (before.length) marks.push(svg('path', { d: line(before, 0), fill: 'none', stroke: ON, 'stroke-width': 2 }));
        if (fixed.length) marks.push(svg('path', { d: line(fixed, 86400), fill: 'none', stroke: SIDE, 'stroke-width': 2, 'stroke-dasharray': '6 4' }));
        marks.push(svg('path', { d: line(after, 86400), fill: 'none', stroke: ON, 'stroke-width': 2 }));
        s.events.slice(0, 9).forEach((v, i) => { const cx = Math.round(x(v.in_secs)), cy = y(v.after_mw); marks.push(svg('rect', { x: cx - 8, y: cy - 8, width: 16, height: 16, fill: DARK, stroke: v.after_mw < 0 ? HOT : WARN }, eventWords(v))); labels.push(at(cx, cy - 8, K.L(String(i + 1)), { mid: true })); });
        labels.push(at(x(0), bot + 6, K.L('NOW'), { mid: true }), at(X0, bot + 6, '24 H AGO'), at(0, bot + 6, '+24 H', { end: true }), at(x(43200), bot + 6, '+12 H', { mid: true }));
        if (lift) labels.push(at(4, Math.max(0, y(fixed.at(-1)[1]) - 18), K.L('WITH ' + ws(s.fix_mw) + ' MORE', 'accent'), { end: true }));
        return { h: HGT, marks, labels };
      });
    }
    function outlook(ctx, id) {
      ctx.load(async () => { const [d, e] = await Promise.all([S.powerOutlook(id), soft(S.energy())]); if (!d || d.ok !== true) throw Error('The outlook was not returned.'); return { d, e: e && !e.unread ? e : {} }; }, ({ d, e }) => {
        const by = byOf(d.stations), s = d.subject;
        if (!s) return [K.empty('NOTHING TO LOOK AHEAD FOR')];
        const station = s.kind === 'substation', yours = new Map((e.rentals || []).map(r => [r.allocation_id, r])), short = s.short_in_secs;
        /* On a station the fix is spread over everyone there: what each would gain. */
        const st = by.get(s.id), lift = s.fix_mw > 0 ? (station ? (st && window.EnergyMath ? (window.EnergyMath.gain({ capacity_mw: st.capacity_mw, load_mw: st.load_mw, connections: st.connections, connection_max_mw: st.connection_max_mw }, s.fix_mw) || {}).gain || 0 : 0) : s.fix_mw) : 0;
        const state = short == null ? K.L('NOT SHORT TODAY', 'primary') : short > 0 ? K.L('SHORT IN ' + when(short), 'destructive') : K.L('SHORT NOW', 'destructive');
        const lead = K.row(K.L(station ? 'EACH PLAYER, OVER WHAT ONE NEEDS' : 'HEADROOM', 'hint'), W(s.headroom_mw), state, K.sp(), station ? K.L(few(s.players, 'PLAYER') + ' ON IT' + (s.dark ? ' · ' + K.num(s.dark) + ' OFF' : ''), 'hint') : null);
        const pic = K.sec(K.up(placeName(by, s)) + (station ? ' ' + s.id : '') + ' · LAST DAY AND NEXT', lead, dayChart(s, d.past, d.now_ms, lift), d.past_error ? K.L('THE LAST DAY COULD NOT BE READ', 'warning') : null);
        const coming = flush(K.sec('COMING UP', s.events.length ? K.table([['', 8], ['IN', 20], ['WHAT', 50], ['THEN', 22]], s.events.slice(0, 9).map((v, i) => [String(i + 1), when(v.in_secs), yours.has(v.object) ? K.link(eventWords(v), '#energy/offers/' + yours.get(v.object).id) : K.nm(eventWords(v)), W(v.after_mw, v.after_mw < 0 ? 'destructive' : null)])) : K.empty('NOTHING SCHEDULED IN THE NEXT DAY')));
        coming.classList.add('en-safe');
        const rows = [], top = d.sources.filter(x => x.id !== s.id).sort((a, b) => b.spare_mw - a.spare_mw)[0], comm = e.reactor && e.reactor.commission;
        if (s.fix_mw > 0) {
          if (station) { if (top) rows.push(opt('GIVE ' + ws(s.fix_mw), top.spare_mw >= s.fix_mw ? K.up(top.primary ? 'You' : top.name || top.id) + ' SPARE' + (top.primary ? ' ' : 'S ') + ws(top.spare_mw) : 'MORE THAN YOU CAN SPARE', 'GIVE', R.give(s.id, s.fix_mw), top.spare_mw >= s.fix_mw ? 'primary' : null)); }
          else rows.push(opt(K.tight(K.L('INFUSE'), K.alpha(alphaFor(s.fix_mw, comm))), 'ONCE', 'INFUSE', '#energy/power/infuse/' + Math.ceil(alphaFor(s.fix_mw, comm)), 'primary'), opt('RENT ' + ws(s.fix_mw), null, 'RENT', '#energy/market'));
        }
        const renew = s.events.find(v => v.what === 'rental_in' && yours.has(v.object));
        if (renew) rows.push(opt('RENEW ' + K.up(renew.name || 'THE RENTAL'), 'ENDS IN ' + when(renew.in_secs), 'RENEW', '#energy/offers/' + yours.get(renew.object).id));
        if (s.events.some(v => v.what === 'build' && v.change_mw < 0)) rows.push(opt('HOLD THE BUILDS', ws(-s.events.filter(v => v.what === 'build').reduce((n, v) => n + v.change_mw, 0)), 'QUEUE', '#work/queue'));
        if (station) rows.push(opt('HOW MANY MORE FIT', null, 'SEE', ROUTE.station(s.id) + '/fit'));
        rows.push(opt('WHAT ONE LOSS WOULD DO', null, 'SEE', R.lose(s.id)));
        return [K.row(views('day', s.id), K.sp(), subjectChips(by, d.subjects, s.id, R.outlook)), pic, two(K.grid('minmax(0, 1fr) minmax(0, 1fr)', coming, K.sec(s.fix_mw > 0 ? 'KEEP IT ON' : 'WHILE YOU ARE HERE', ...rows)))];
      }, 'READING THE OUTLOOK');
    }

    /* ── If you lose: each thing one place stands on, taken away ─────────── */
    const LOSS = { generator: 'GENERATOR', reactor: 'REACTOR', share: 'STATION SHARE', allocation: 'ALLOCATION', rental: 'RENTAL', stake: 'ITS STAKE' };
    function lossBar(v, lo, hi) {
      return chart('Headroom left ' + (v < 0 ? 'minus ' : '') + ws(Math.abs(v)), w => {
        const z = Math.round(((0 - lo) / (hi - lo)) * (w - 2)) + 1, px = Math.max(2, Math.round((Math.abs(v) / (hi - lo)) * (w - 2)));
        return { h: 18, marks: [svg('rect', { x: v >= 0 ? z : z - px, y: 4, width: px, height: 10, fill: v >= 0 ? ON : HOT }), svg('path', { d: 'M' + z + ' 0V18', stroke: AXIS })], labels: [] };
      }, { least: 40 });
    }
    function lose(ctx, id, loss) {
      ctx.load(async () => { const d = await S.powerLosses(id, loss); if (!d || d.ok !== true) throw Error('The losses were not returned.'); return d; }, d => {
        const by = byOf(d.stations), s = d.subject, station = s.kind === 'substation', sel = d.losses.find(l => l.id === d.chosen);
        const subject = [...d.subjects].sort((a, b) => (b.id === s.id) - (a.id === s.id) || (a.kind === 'substation') - (b.kind === 'substation'));
        const lead = K.row(views('lose', s.id), K.sp(), subjectChips(by, subject, s.id, R.lose));
        if (!d.losses.length) return [lead, K.empty('NOTHING HERE STANDS ON ONE THING')];
        const vals = [s.headroom_mw, ...d.losses.map(l => l.left_mw), 0], lo = Math.min(...vals), hi = Math.max(...vals);
        const name = l => { const w = l.kind === 'share' ? 'STATION SHARE' : l.kind === 'reactor' && l.name ? 'REACTOR ' + K.up(l.name) : l.name ? K.up(l.name) : l.from && isId(l.from, 4) ? K.up(G.stationTitle(stationOf(by, l.from)) || l.from) : LOSS[l.kind]; const n = K.tight(K.nm(w, sel && l.id === sel.id ? 'primary' : null), K.L(l.id, 'hint')); return n; };
        const rows = [...d.losses.map(l => [name(l), lossBar(l.left_mw, lo, hi), W(l.left_mw, l.left_mw < 0 ? 'destructive' : null), l.routes ? (l.falls ? K.L(l.falls + ' OF ' + l.routes, 'warning') : K.L('NOTHING', 'hint')) : '—', l.dark ? K.L(K.num(l.dark), 'destructive') : '0']),
          [K.L('NOTHING, AS NOW', 'hint'), lossBar(s.headroom_mw, lo, hi), W(s.headroom_mw), K.L('NOTHING', 'hint'), '0']];
        const table = K.table([['IF YOU LOSE', 33], [station ? 'LEFT FOR EACH, OVER WHAT ONE NEEDS' : 'HEADROOM LEFT', 31], ['', 14], ['FALLS', 12], ['OFF', 10]], rows, { on: d.losses.indexOf(sel), label: 'Each loss and what it leaves', onRow: i => { if (d.losses[i]) Shell.go(R.lose(s.id, d.losses[i].id)); } });
        table.classList.add('en-lose');
        const out = [lead, d.sources_unread && s.kind === 'player' ? K.alert('YOUR REACTORS AND GENERATORS COULD NOT BE READ', 'warning') : null, table].filter(Boolean);
        if (sel) {
          const box = (n, what, sub, tone) => { const b = K.bx(K.tight(K.L(String(n), 'hint'), K.nm(what, tone)), K.L(sub, 'hint')); b.classList.add('en-step'); if (tone) b.classList.add('sx-hot'); return b; };
          const steps = sel.steps.slice(0, 7), over = sel.left_mw < 0 && !station;
          out.push(K.sec('THEN, IN THIS ORDER', K.add(K.el('div', 'en-steps'), [box(1, (sel.name ? (sel.kind === 'reactor' ? 'REACTOR ' : '') + K.up(sel.name) : LOSS[sel.kind]) + ' GONE', over ? ws(-sel.left_mw) + ' SHORT' : ws(sel.power_mw) + ' LESS'),
            ...steps.map((x, i) => box(i + 2, x.id + ' FALLS', (x.destination ? K.up(G.stationTitle(stationOf(by, x.destination)) || x.destination) + ' · ' : '') + (x.dark ? K.num(x.dark) + ' OFF' : 'NOBODY OFF') + (x.still_over_mw > 0 ? ' · STILL OVER' : ''), 'destructive')),
            sel.steps.length > 7 ? box('+', few(sel.steps.length - 7, 'MORE FALLS', 'MORE FALL'), '') : null, !sel.steps.length ? box(2, 'NOTHING FALLS', sel.dark ? K.num(sel.dark) + ' OFF' : 'NOBODY OFF', sel.dark ? 'destructive' : null) : null])));
          const fixes = d.remedies.map(r => { const st = stationOf(by, r.destination), change = K.tight(K.L(K.num(sel.dark)), K.L('→', 'hint'), K.L(K.num(r.dark_after), r.dark_after ? 'warning' : 'primary')); return r.act === 'set_power'
            ? ['TAKE ' + ws(r.less_mw) + ' OFF ' + K.up(G.stationTitle(st) || st.id), r.dark_now ? K.L(K.num(r.dark_now) + ' OFF NOW', 'destructive') : '-' + ws(r.each_before_mw - r.each_after_mw) + ' EACH', change, K.link('LOWER', R.route(r.allocation), 'primary')]
            : ['SPLIT ' + K.up(G.stationTitle(st) || st.id) + ' IN ' + r.parts, r.signatures + ' SIGNATURES', change, K.link('SPLIT', R.route(r.allocation))]; });
          if (!station && sel.dark) fixes.push([K.tight(K.L('INFUSE'), K.alpha(alphaFor(Math.max(0, -sel.left_mw) || sel.power_mw, 0.04))), 'COMES BACK', '—', K.link('INFUSE', '#energy/power/infuse')]);
          if (station && sel.dark) fixes.push(['FEED IT FROM ELSEWHERE TOO', ws(sel.power_mw), '—', K.link('GIVE', R.give(s.id, sel.power_mw))]);
          const safe = flush(K.sec('MAKE IT SAFE', fixes.length ? K.table([['', 40], ['COSTS', 27], ['THEN OFF', 18], ['', 15]], fixes) : K.empty(sel.dark ? 'NOTHING FREE WOULD HELP' : 'IT IS SAFE ALREADY')));
          const what = sel.kind === 'generator' ? K.sec('THE GENERATOR', kvw('STRUCT', K.link(sel.id, () => Shell.dossier(sel.id))), K.kv('GIVES', W(sel.power_mw)), K.whole('IF DESTROYED, ITS ALPHA IS GONE', 'warning'), K.tight(K.link('DEFEND IT', '#armada/orders/defend')))
            : sel.kind === 'reactor' ? K.sec('THE REACTOR', kvw('REACTOR', K.link(sel.id, () => Shell.dossier(sel.id))), K.kv('GIVES', W(sel.power_mw)), K.whole('IF JAILED, IT GIVES NO POWER', 'hint'))
            : K.sec(LOSS[sel.kind], isId(sel.id, 6) ? kvw('ALLOCATION', K.link(sel.id, () => Shell.dossier(sel.id))) : null, isId(sel.from, 1) ? kvw('FROM', who(sel.from, sel.name)) : isId(sel.from, 0) ? kvw('FROM', G.guild({ id: sel.from, name: sel.name })) : isId(sel.from, 4) ? kvw('FROM', G.station(stationOf(by, sel.from), 'accent', ROUTE.station(sel.from))) : null, K.kv('GIVES', W(sel.power_mw)));
          safe.classList.add('en-safe');
          out.push(two(K.grid('minmax(0, 1fr) 200px', safe, what)));
        }
        return out;
      }, 'PLAYING IT OUT');
    }

    /* ── The market, cheapest first ──────────────────────────────────────── */
    const mostOf = p => { const t = p.provider || {}, l = known(t.station_available_mw) ? Number(t.station_available_mw) : null, max = Number(t.capacity_max) || 0; return l == null ? max : Math.min(max, l); };
    const buyable = (m, me) => (m && !m.unread && Array.isArray(m.providers) ? m.providers : []).filter(p => p.policy === 'openMarket' && p.provider && p.provider.open !== false && known(p.provider.alpha_per_kw_day) && Number(p.provider.alpha_per_kw_day) > 0 && (p.owner || {}).id !== me && mostOf(p) >= (Number(p.provider.capacity_min) || 1));
    const offersOf = (m, me) => buyable(m, me).map(p => ({ id: p.id, name: Shell.named((p.owner || {}).name || '', (p.owner || {}).id) || p.id, mw: mostOf(p), price: Number(p.provider.alpha_per_kw_day), p })).sort((a, b) => a.price - b.price);
    const lowest = (m, me) => offersOf(m, me)[0] || null;
    const priceWord = v => (v >= 1e6 ? v / 1e6 + 'M' : v >= 1e3 ? v / 1e3 + 'K' : String(Number(v.toPrecision(3))));
    /* Each offer a block: as wide as the power it gives, as high as its price, on a scale of tens (the dearest can be
       thousands of times the cheapest). `take` fills what is asked of one offer; `mine` is your own block among them. Widths are
       by square root once one offer would hide the rest: the figures are on the rows. */
    function depth(offers, { take, mine, onPick } = {}) {
      const list = [...offers, ...(mine && mine.mw > 0 && mine.price > 0 ? [{ ...mine, name: 'YOU', you: true }] : [])].sort((a, b) => a.price - b.price || (b.you ? 1 : 0) - (a.you ? 1 : 0));
      return chart('Offers, cheapest first: ' + (list.length ? list.slice(0, 8).map(o => o.name + ' ' + ws(o.mw) + ' at ' + priceWord(o.price)).join(', ') : 'none'), w => {
        if (!list.length) return { h: 40, marks: [], labels: [at(0, 10, 'NOTHING FOR RENT')] };
        const H = 138, X0 = 50, bot = H - 20, lo = Math.floor(Math.log10(Math.min(...list.map(o => o.price)) * 0.999)), hi = Math.max(lo + 1, Math.ceil(Math.log10(Math.max(...list.map(o => o.price))))), y = p => Math.round(10 + ((hi - Math.log10(p)) / (hi - lo)) * (bot - 10));
        const biggest = Math.max(...list.map(o => o.mw)), total = list.reduce((n, o) => n + o.mw, 0), even = list.length > 1 && biggest > total * 0.9, size = v => (even ? Math.sqrt(v) : v), sum = list.reduce((n, o) => n + size(o.mw), 0), sx = (w - X0 - 2) / sum, marks = [], labels = [];
        const gap = Math.max(1, Math.ceil((hi - lo) / 4));
        for (let e = lo; e <= hi; e += gap) { marks.push(hline(y(Math.pow(10, e)), X0, w)); labels.push(at(w - X0 + 6, y(Math.pow(10, e)) - 8, priceWord(Math.pow(10, e)), { end: true })); }
        let run = 0;
        list.forEach((o, i) => {
          const a = Math.round(X0 + run * sx), wide = Math.max(3, Math.round(size(o.mw) * sx) - 2), top = y(o.price), c = o.you ? ON : SIDE;
          const b = svg('rect', { x: a + 1, y: top, width: wide, height: bot - top, fill: c, 'fill-opacity': o.you ? 0.5 : 0.25 }, o.name + ', up to ' + ws(o.mw) + ', ' + priceWord(o.price) + ' Alpha a KW a day');
          if (onPick && !o.you) { b.classList.add('en-band'); b.addEventListener('click', () => onPick(o)); }
          marks.push(b, svg('rect', { x: a + 1, y: top, width: wide, height: 2, fill: c }));
          if (take && take.mw > 0 && take.id === o.id) marks.push(svg('rect', { x: a + 1, y: top, width: Math.max(2, Math.round(wide * (size(Math.min(take.mw, o.mw)) / size(o.mw)))), height: bot - top, fill: ON, 'fill-opacity': 0.6, 'pointer-events': 'none' }));
          const text = K.up(o.name);
          if (wide > 16 + text.length * 8 || o.you) labels.push(i === list.length - 1 && !o.you ? at(2, top - 17, K.nm(text), { end: true }) : at(a + 1 + wide / 2, top - 17, K.nm(text, o.you || (take && take.id === o.id) ? 'primary' : null), { mid: true }));
          run += size(o.mw);
        });
        marks.push(hline(bot, X0, w, AXIS));
        labels.push(at(X0, bot + 3, even ? 'WIDER IS MORE POWER' : '0'), at(0, bot + 3, even ? ws(total) + ' IN ALL' : ws(total), { end: true }));
        return { h: H, marks, labels };
      }, { group: !!onPick });
    }
    /* A month of one figure, as a stepped line (values: null before the first reading). */
    function month(values, words, name) {
      const v = values.filter(known).map(Number);
      if (v.length < 2) return K.empty('NOT RECORDED YET');
      return chart(name + '. Lowest ' + words(Math.min(...v)) + ', highest ' + words(Math.max(...v)) + ', now ' + words(v.at(-1)), w => {
        const H = 60, X0 = 62, bot = H - 17, lo = 0, hi = Math.max(...v) * 1.08 || 1, n = values.length, x = i => Math.round(X0 + (i / n) * (w - X0)), y = p => Math.round(bot - ((p - lo) / (hi - lo)) * (bot - 6)); let d = '', on = false;
        values.forEach((p, i) => { if (!known(p)) { on = false; return; } d += on ? 'V' + y(p) : 'M' + x(i) + ' ' + y(p); d += 'H' + x(i + 1); on = true; });
        return { h: H, marks: [hline(y(Math.max(...v)), X0, w), hline(bot, X0, w, AXIS), svg('path', { d, fill: 'none', stroke: ON, 'stroke-width': 2 })], labels: [at(w - X0 + 6, y(Math.max(...v)) - 8, words(Math.max(...v)), { end: true }), at(w - X0 + 6, bot - 9, '0', { end: true }), at(X0, bot + 2, '30 D AGO'), at(0, bot + 2, K.L('NOW ' + words(v.at(-1))), { end: true })] };
      });
    }
    function bars(values, words, name) {
      const top = Math.max(...values, 0);
      if (!(top > 0)) return K.empty('NOTHING WAS RENTED');
      return chart(name + '. Most ' + words(top) + ', now ' + words(values.at(-1)), w => {
        const H = 60, X0 = 62, bot = H - 17, step = (w - X0) / values.length;
        return { h: H, marks: [hline(6, X0, w), ...values.map((v, i) => (v > 0 ? svg('rect', { x: Math.round(X0 + i * step), y: Math.round(bot - (v / top) * (bot - 6)), width: Math.max(1, Math.round(step) - 2), height: Math.max(1, Math.round((v / top) * (bot - 6))), fill: SIDE, 'fill-opacity': 0.7 }, words(v)) : null)).filter(Boolean), hline(bot, X0, w, AXIS)],
          labels: [at(w - X0 + 6, -2, words(top), { end: true }), at(w - X0 + 6, bot - 9, '0', { end: true }), at(X0, bot + 2, '30 D AGO'), at(0, bot + 2, K.L('NOW ' + words(values.at(-1))), { end: true })] };
      });
    }
    const marketViews = (on, n) => K.row(K.chips(...[['buy', 'BUY', '#energy/market'], ['sell', 'SELL', '#energy/market/sell'], ['yours', 'YOURS' + (known(n) ? ' ' + n : ''), '#energy/offers']].map(([k, w, to]) => K.chip(w, k === on, to))), K.sp(), on === 'yours' ? null : K.L('ALPHA, A KW, A DAY', 'hint'));
    /* The price the market has asked, as the app has sampled it: filled in when it has been read. */
    function priceMonth() {
      const box = holder(); K.put(box, K.loading('READING PRICES'));
      S.chartSeries([{ source: 'market', metric: 'best' }], 2592000).then(r => { const s = ((r && r.series) || [])[0]; K.put(box, s && !s.error ? month(s.values || [], v => priceWord(v) + 'α', 'The lowest price asked, thirty days') : K.empty('PRICES COULD NOT BE READ')); }, () => K.put(box, K.empty('PRICES COULD NOT BE READ')));
      return K.sec('LOWEST PRICE ASKED · 30 D', box);
    }
    /* The same power, every way there is to get it. */
    function ways(mw, offers, e) {
      const kw = mw / 1e6, comm = (e.reactor && e.reactor.commission) || 0, a = alphaFor(mw, comm), cheap = offers.find(o => o.mw >= mw) || null, rows = [];
      rows.push([K.L('INFUSE', 'primary'), K.tight(K.alpha(a), K.L('ONCE', 'hint')), K.link('OPEN', '#energy/power/infuse/' + Math.max(1, Math.ceil(a)), 'primary')]);
      rows.push([cheap ? K.nm('RENT ' + K.up(cheap.name)) : 'RENT', cheap ? K.tight(K.alpha(Number((cheap.price * kw).toPrecision(3))), K.L('A DAY', 'hint')) : K.L('NO OFFER THAT BIG', 'hint'), cheap ? K.link('RENT', '#energy/market/' + cheap.id) : '—']);
      rows.push(['ASK THE GUILD', '—', K.link('ASK', () => Shell.talk())]);
      const s = flush(K.sec(ws(mw) + ', EVERY WAY', K.table([['', 40], ['COSTS', 40], ['', 20]], rows), K.L('REACTOR ALPHA COMES BACK', 'hint')));
      return s;
    }

    /* ── Selling: your offer as a block among the others ─────────────────── */
    function sell(ctx) {
      ctx.load(async () => {
        const [o, m, e, rented, banks] = await Promise.all([S.grid(), S.energyMarket(), S.energy(), soft(S.powerRented()), soft(S.guildBanks())]);
        return { g: { ...o, by: byOf(o.stations) }, m, e, rented, banks };
      }, ({ g, m, e, rented, banks }) => {
        const me = g.player_id, offers = offersOf(m, me), from = g.sources.filter(s => s.kind === 'substation' && s.spare_mw > 0).sort((a, b) => b.spare_mw - a.spare_mw);
        if (!from.length) return [marketViews('sell'), K.sec('NO STATION TO SELL FROM', K.L('POWER IS SOLD FROM A SUBSTATION OF YOURS', 'hint'), K.row(K.link('SELL THROUGH A NEW ONE', '#energy/offers/new'), K.sp(), K.btn('NEW SUBSTATION', 'primary', '#energy/stations/new')))];
        /* Coins it can be priced in, each with what one is worth in Alpha: the guild bank's own ratio. */
        const coins = [{ denom: 'ualpha', name: 'ALPHA', worth: 1 }, ...((banks && !banks.unread && banks.banks) || []).filter(b => b && b.denom && Number(b.ratio) > 0).map(b => ({ denom: b.denom, name: K.up(b.token_name || b.tag || b.denom), worth: Number(b.ratio) }))];
        const perDay = 86400 / (e.block_secs || 5.28), st = { src: from[0], mw: Math.min(from[0].spare_mw, 1e6), coin: coins[0], rate: 1, open: true, p: null };
        const price = () => st.rate * st.coin.worth * perDay, blocks = d => Math.max(1, Math.round((d * 86400) / (e.block_secs || 5.28)));
        const picture = holder(), side = holder(), status = K.col(), go = K.btn('SELL', 'primary', submit, true), figures = holder();
        const args = () => ({ station: st.src.id, power_mw: st.mw, min_mw: Math.min(st.mw, 1000), rate: st.rate, denom: st.coin.denom, access: 'openMarket', min_blocks: 100, max_blocks: blocks(30) });
        const run = follower(ctx, status, async () => (st.mw > 0 && st.rate > 0 ? S.gridPreview('offer', args()) : null), p => {
          st.p = p && p.ok === true ? p : null; K.disable(go, !st.p); go.textContent = st.mw > 0 ? 'SELL ' + ws(st.mw) : 'SELL';
          const x = p && p.effect && p.effect.station, kw = (st.mw || 0) / 1e6, line = offers.filter(o => o.price < price()).length + 1;
          K.put(figures, K.sec('IF IT SELLS', K.kv('ALL OF IT', K.alpha(sig(price() * kw)), 'primary'), K.kv('HALF', K.alpha(sig((price() * kw) / 2))), K.L('WORTH A DAY, PAID IN ' + st.coin.name, 'hint'), K.kv('IN LINE', grid.tools.nth(line) + ' OF ' + (offers.length + 1), line === 1 ? 'primary' : null), x ? K.kv('EACH THERE', to2(x.share_mw, x.share_after_mw, worse(x.share_mw, x.share_after_mw))) : null, x && names(x.losing) ? K.kv('LOSE POWER', names(x.losing), 'destructive') : null));
          return p ? problems(p) : null;
        });
        const show = () => { K.put(picture, depth(offers, { mine: { id: 'you', mw: st.mw || 0, price: price() } })); run(); };
        function form() {
          const amt = G.amount('Power', st.mw, v => { st.mw = v; show(); }), rate = K.entry('Price, whole coins', '1', String(st.rate), v => { st.rate = /^\d{1,9}$/.test(v.trim()) ? Number(v.trim()) : 0; show(); }), coin = K.el('select', 'sui-text-label');
          for (const c of coins) { const o = K.el('option', null, c.name); o.value = c.denom; coin.append(o); } coin.value = st.coin.denom; coin.setAttribute('aria-label', 'Paid in');
          coin.addEventListener('change', () => { st.coin = coins.find(c => c.denom === coin.value) || coins[0]; show(); tell(); });
          const line = K.row(rate, coin); line.classList.add('en-amount', 'en-coin');
          const match = o => { const t = o.p.provider, c = coins.find(x => x.denom === t.rate_denom); if (!c) return; st.coin = c; st.rate = Number(t.rate_amount) || 1; form(); show(); };
          const that = K.col(), tell = () => K.put(that, K.kv('THAT IS', K.tight(K.alpha(sig(price())), K.L('KW · DAY', 'hint'))));
          rate.field.addEventListener('input', tell); tell();
          K.put(side, K.sec('YOUR OFFER', G.pickField(K.up(G.stationWords(stationOf(g.by, st.src.id))), 'Which station it sells from', a => G.panel({ title: 'SELL FROM', placeholder: 'FIND A STATION', anchor: a, current: st.src.id, filters: [], pick: id => { st.src = from.find(x => x.id === id); st.mw = Math.min(st.mw || 1e6, st.src.spare_mw); form(); show(); },
            rows: from.map(x => ({ id: x.id, icon: 'transfers', name: K.up(G.stationWords(stationOf(g.by, x.id))), sub: [grid.tools.signerWord(g, x.signs_as) + ' SIGNS'], find: G.stationWords(stationOf(g.by, x.id)), right: [['CAN SELL', 'hint'], [W(x.spare_mw, 'primary')]] })) })),
          amt, quick(amt, st.src.spare_mw), K.kv('CAN SELL', W(st.src.spare_mw)), K.L('PRICE · A KW, A BLOCK', 'hint'), line, offers.length ? K.chips(...offers.slice(0, 2).map(o => K.chip('MATCH ' + K.up(o.name), false, () => match(o)))) : null, that, K.row(K.sp(), go)), figures);
        }
        function submit() {
          if (!st.p) return;
          signIt(ctx, g, { act: 'offer', args: args(), p: st.p, title: 'Sell power', verb: go.textContent, done: 'OFFERED', rows: [['FROM', G.station(stationOf(g.by, st.src.id), 'primary')], ['UP TO', W(st.mw)], ['PRICE', K.num(st.rate) + ' ' + st.coin.name + ' A KW, A BLOCK'], ['THAT IS', K.tight(K.alpha(sig(price())), K.L('A KW, A DAY', 'hint'))], ['WHO CAN RENT', 'ANYONE'], ['FOR UP TO', '30 D'], ['CANCELLING COSTS', 'NOTHING']], after: () => Shell.go('#energy/offers') });
        }
        form(); show();
        const days = rented && !rented.unread && Array.isArray(rented.days) ? rented.days : null;
        return [marketViews('sell'), two(K.grid('minmax(0, 1fr) 248px', K.stack(picture, K.sec('RENTED ACROSS THE MARKET · 30 D', days ? bars(days, ws, 'Power on rent across the whole market at the end of each day, thirty days') : K.empty('COULD NOT BE READ')), priceMonth()), side)), status, K.tight(K.link('MORE TERMS, OR ONLY YOUR GUILD', '#energy/offers/new'))];
      }, 'READING THE MARKET');
    }

    /* ── Fit: how many more fit on a station ────────────────────────────── */
    function fit(ctx, id) {
      ctx.load(() => S.grid(), o => {
        const g = { ...o, by: byOf(o.stations) }, s = g.by.get(id), title = s && G.stationTitle(s);
        const top = head('STATIONS', ROUTE.station(id), '', title ? K.nm(K.up(title)) : null, K.L(id, title ? 'hint' : null), K.L('WHO FITS'));
        if (!s || !known(s.usable_mw)) return [top, K.empty('NOT READ')];
        const need = Number(s.hungriest_mw) || 0, n = s.connections || 0, usable = Number(s.usable_mw), cap = Number(s.connection_max_mw) || 0, fits = (u, per) => (per > 0 ? Math.floor(u / per) : null), holds = fits(usable, need);
        const views_ = K.chips(K.chip('NOW', false, ROUTE.station(id)), K.chip('OUTLOOK', false, R.outlook(id)), K.chip('WHO FITS', true, ROUTE.station(id) + '/fit'), K.chip('IF YOU LOSE', false, R.lose(id)));
        if (!need || holds == null) return [top, views_, K.sec('FITS', K.kv('ON IT', K.num(n)), K.kv('EACH GETS', W(s.share_mw)), K.L('NOBODY ON IT TAKES FROM THE SHARE YET', 'hint'))];
        let add = 0;
        const body = holder(), answer = holder();
        const curve = () => { const after = usable + add * 0.9, holds2 = fits(after, need), far = Math.max(10, Math.ceil(Math.max(n, holds, holds2) * 1.5)), hi = Math.max(need * 2.6, Math.min(Number(s.share_mw) * 1.5, need * 6));
          const c = chart('What each player gets as more join: ' + K.num(n) + ' now get ' + ws(s.share_mw) + ', the hungriest needs ' + ws(need) + ', so ' + K.num(holds) + ' fit' + (add ? ', or ' + K.num(holds2) + ' with ' + ws(add) + ' more' : ''), w => {
            const H = 190, X0 = 62, bot = 166, x = p => X0 + (p / far) * (w - X0 - 2), y = v => Math.round(8 + ((hi - Math.min(hi, v)) / hi) * (bot - 8)), marks = [], labels = [];
            for (const v of ticks(0, hi, 3)) { marks.push(hline(y(v), X0, w, v === 0 ? AXIS : LINE)); labels.push(at(w - X0 + 6, y(v) - 8, v ? ws(v) : '0', { end: true })); }
            if (x(holds) < w) marks.push(svg('rect', { x: Math.round(x(holds)), y: 8, width: Math.round(w - x(holds)), height: bot - 8, fill: HOT, 'fill-opacity': 0.1 }));
            marks.push(svg('path', { d: 'M' + X0 + ' ' + y(need) + 'H' + w, stroke: WARN, 'stroke-width': 1.5, 'stroke-dasharray': '6 4' }));
            const line = u => { let d = ''; for (let i = 0; i <= 80; i++) { const p = Math.max(1, (far * (i + 1)) / 81), v = cap ? Math.min(cap, u / p) : u / p; if (v > hi * 1.02 && !d) continue; d += (d ? 'L' : 'M') + x(p).toFixed(1) + ' ' + y(v); } return d; };
            if (add) marks.push(svg('path', { d: line(after), fill: 'none', stroke: SIDE, 'stroke-width': 2, 'stroke-dasharray': '6 4', 'shape-rendering': 'auto' }));
            marks.push(svg('path', { d: line(usable), fill: 'none', stroke: ON, 'stroke-width': 2, 'shape-rendering': 'auto' }), svg('rect', { x: Math.round(x(n)) - 5, y: y(Number(s.share_mw)) - 5, width: 10, height: 10, fill: ON, stroke: 'var(--surface-player-body)', 'stroke-width': 2 }));
            labels.push(at(Math.max(X0, x(n) - 4), y(Number(s.share_mw)) - 24, K.L('NOW ' + K.num(n))), at(X0 + 4, y(need) + 2, K.L('ONE NEEDS ' + ws(need), 'warning')), at(X0, bot + 4, '0'), at(0, bot + 4, K.num(far) + ' PLAYERS', { end: true }));
            if (x(holds) < w - 60) labels.push(at(x(holds), bot + 4, K.L('FULL AT ' + K.num(holds)), { mid: true }));
            return { h: H, marks, labels };
          });
          K.put(body, K.L('WHAT EACH PLAYER GETS AS MORE JOIN', 'hint'), c); };
        const left = holds - n, tell = () => { const h2 = fits(usable + add * 0.9, need); K.put(answer, K.kv('FITS', K.tight(K.L(K.num(holds)), K.L('→', 'hint'), K.L(K.num(h2), add ? 'primary' : null))), K.row(K.sp(), K.btn(add ? 'GIVE ' + ws(add) : 'GIVE', 'primary', add ? R.give(id, add) : ROUTE.into(id), !add))); };
        const amt = G.amount('Power to add', 0, v => { add = v || 0; curve(); tell(); }), forMore = k => Math.ceil(((Math.max(0, n + k - holds) * need) / 0.9) / 1000) * 1000;
        curve(); tell();
        return [top, views_, two(K.grid('minmax(0, 1fr) 248px', K.stack(body, K.sec('OR', ...[g.sources.some(x => x.id === id) ? move('alert', 'CAP EACH PLAYER', 'FITS NO MORE', 'CAP', ROUTE.station(id) + '/cap') : null, move('member', 'SEE WHO IS ON IT', null, 'OPEN', ROUTE.station(id)), move('alert', 'WHAT ONE LOSS WOULD DO', null, 'SEE', R.lose(id))].filter(Boolean))),
          K.stack(K.sec('FITS', left > 0 ? K.D(K.num(left) + ' MORE', left < 5 ? 'warning' : null) : K.D('FULL', 'destructive'), K.kv('EACH GETS', W(s.share_mw)), K.kv('HUNGRIEST TAKES', W(need)), K.kv('ON IT', K.num(n)), s.dark ? K.kv('OFF ALREADY', K.num(s.dark), 'destructive') : null),
            K.sec('FIT MORE', amt, K.chips(...[10, 100, 1000].map(k => K.chip('+' + K.num(k), false, () => amt.set(Math.max(1000, forMore(k)))))), answer)))) ];
      }, 'READING ' + id);
    }

    return { power, outlook, lose, sell, fit, market: { offersOf, depth, ways, views: marketViews, priceMonth } };
  }
  window.ConsolePower = { make };
})();
