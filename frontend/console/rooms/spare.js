/* Structs Desktop — Energy ▸ Network ▸ Each player: what every player you hold has, draws and has left.
 *
 *   #energy/network/players[/dark|thin|unread]
 *
 * Supply is a player's own power and what their station gives them; who is dark is the chain's rule, answered by the app
 * (viz.rs). A player whose reading is missing says so: it never reads as nothing left.
 */
(function () {
  'use strict';
  const K = window.Kit, S = window.ConsoleServices, P = window.ConsoleParts, X = window.ConsoleEnergy, el = K.el;
  const { chunk, scr, panel, door } = P, { swap, head, n0, clamp, small, low, lap, go, at, cut, mw, num, by, title, called } = X;
  const R = P.reader({ wall: [() => S.playerPower(), 60000] }), D = R.data.wall;
  const mem = { set: 'all', sort: 'spare', find: '', off: 0 }, THIN = .2, STATES = ['dark', 'thin', 'ok', 'idle', 'unread'];
  let from = null, rows = [];

  /* Every player once, with a state: under a fifth of the supply left is thin. */
  function read() {
    if (D.v === from) return rows; from = D.v;
    const missing_ = ((D.v || {}).unread_players || []).map(r => ({ id: r.id, name: r.name || r.id }));
    rows = ((D.v || {}).cells || []).concat(missing_).filter(c => c && /^1-\d{1,9}$/.test(c.id)).map(c => {
      const share = c.substation ? num(c.share_mw) : 0, own = num(c.capacity_mw), draw = num(c.draw_mw), supply = own === null || share === null || share === undefined ? null : own + share, spare = supply === null || draw === null ? null : supply - draw;
      return { id: c.id, name: c.name || c.id, pfp: c.pfp_attrs, station: c.substation || null, own, share, supply, draw, spare, state: spare === null ? 'unread' : c.dark || spare < 0 ? 'dark' : !supply && !draw ? 'idle' : spare < supply * THIN ? 'thin' : 'ok' };
    });
    return rows;
  }
  const SORT = { spare: (a, b) => (a.spare === null) - (b.spare === null) || a.spare - b.spare, draw: (a, b) => (b.draw || 0) - (a.draw || 0), supply: (a, b) => (b.supply || 0) - (a.supply || 0) };

  X.players = function players(ctx) {
    const want = ctx.rest[1]; if (STATES.includes(want)) { mem.set = want; mem.off = 0; }
    const main = chunk('eg-mainc', true), box = scr('eg-flow eg-pw'), root = el('div', 'cm ar eg gl'), hd = el('div', 'sui-screen-info fr-hd'), bar = el('div', 'eg-find'), sets = el('span', 'od-seg'), body = el('div', 'jb-body gl-body eg-stl'), foot = el('div', 'eg-goes');
    bar.append(K.entry('Find a player by name, id or station', 'FIND', mem.find, v => { mem.find = v.trim(); mem.off = 0; sig = ''; paint(); }), sets);
    box.append(hd, bar, body, foot); main.append(box); root.append(panel('ar-main', main)); ctx.host.append(root);
    let sig = '', tall = null; ctx.refresh = () => { R.get('wall', true); };
    const back = at(door('wr-door', 'Back to the network', go('#energy/network')), 'back'); back.append(K.ic('chevron-left', 'sm'), K.L('NETWORK', 'accent'));
    const place = id => { const g = by(X.grid()), s = g && g.by.get(id); return s ? called(s) : id; };
    const fits = () => Math.max(6, Math.floor((body.clientHeight - (tall ? tall[0] : 30)) / (tall ? tall[1] : lap() ? 32 : 36)) || 12);
    function paint() {
      if (!ctx.alive()) return;
      const n = fits(), k = [D.at, D.err, X.data.over.at, mem.set, mem.sort, mem.find, mem.off, n, lap()].join('|'); if (k === sig) return; sig = k;
      const all = read();
      if (!D.v) { hd.replaceChildren(back, K.sp()); bar.hidden = foot.hidden = true; const x = el('div', 'eg-none'); x.append(K.L(D.err ? 'NOT READ' : 'READING', D.err ? 'warning' : 'hint')); if (D.err) x.append(small(D.err, 'hint'), X.button('TRY AGAIN', 'secondary', () => { sig = ''; R.get('wall', true); })); return K.put(body, x); }
      bar.hidden = foot.hidden = false;
      const count = s => all.filter(r => r.state === s).length, cnt = Object.fromEntries(STATES.map(s => [s, count(s)]));
      hd.replaceChildren(back, el('span', '', n0(all.length) + (all.length === 1 ? ' PLAYER' : ' PLAYERS')), K.sp(), small(cnt.dark ? n0(cnt.dark) + ' dark' : 'Nobody dark', cnt.dark ? 'destructive' : 'primary'));
      const opts = [['all', 'ALL ' + n0(all.length)], ['dark', 'DARK ' + n0(cnt.dark)], ['thin', 'UNDER 20% LEFT ' + n0(cnt.thin)], cnt.unread ? ['unread', 'NOT READ ' + n0(cnt.unread)] : null].filter(Boolean);
      if (!opts.some(o => o[0] === mem.set)) mem.set = 'all';
      sets.replaceChildren(...opts.map(([id, w]) => { const on = mem.set === id, x = at(door('od-sg' + (on ? ' wr-on' : ''), low(w), () => { mem.set = id; mem.off = 0; paint(); }), 'set' + id); x.setAttribute('aria-pressed', String(on)); x.append(K.L(w)); return x; }));
      const f = mem.find.toLowerCase(), list = all.filter(r => (f ? [r.name, r.station ? place(r.station) : ''].join(' ').toLowerCase().includes(f) || r.id === f || r.station === f : mem.set === 'all' || r.state === mem.set)).sort((a, b) => SORT[mem.sort](a, b) || Number(a.id.slice(2)) - Number(b.id.slice(2)));
      mem.off = clamp(mem.off, 0, Math.max(0, list.length - 1)); mem.off -= mem.off % n;
      const cols = (lap() ? ['minmax(0,1.3fr)', 'minmax(0,1fr)', '64px', '64px', '92px'] : ['minmax(0,1.4fr)', 'minmax(0,1fr)', '92px', '92px', 'minmax(120px,.8fr)', '96px']).join(' ');
      const th = el('div', 'gl-tr gl-th'); th.style.gridTemplateColumns = cols;
      const by_ = (id, w) => { const x = at(door('wr-h gl-end' + (mem.sort === id ? ' wr-on' : ''), 'Sort by ' + w.toLowerCase(), () => { mem.sort = id; mem.off = 0; paint(); }), 'by' + id); x.setAttribute('aria-pressed', String(mem.sort === id)); x.append(small(w)); return x; };
      th.append(small('Player', 'hint'), small('Station', 'hint'), by_('supply', 'Has'), by_('draw', 'Draws'), ...(lap() ? [] : [small('', 'hint')]), by_('spare', 'Left'));
      const view = list.slice(mem.off, mem.off + n), nodes = view.map(r => {
        const who = el('span', 'gl-who'), nm = window.Shell.named(r.name, r.id), x = at(door('gl-tr', nm + ', ' + (r.state === 'unread' ? 'not read' : 'has ' + mw(r.supply) + ', draws ' + mw(r.draw) + ', ' + (r.spare < 0 ? 'short ' + mw(-r.spare) : mw(r.spare) + ' left')), () => window.Shell.open(r.id)), r.id), fig = (t, tone) => { const y = small(t, tone); y.classList.add('gl-end'); return y; };
        x.style.gridTemplateColumns = cols; who.append(K.pp(r.pfp || P.faceOf(r.id), 20), cut(K.L(K.up(nm))));
        const st = r.station ? cut(small(place(r.station))) : small('No station', 'hint'), has = fig(mw(r.supply)); if (r.own !== null && r.share) has.title = mw(r.own) + ' its own, ' + mw(r.share) + ' from its station';
        const line = el('span', 'fr-bar'), i = el('b'); if (r.supply && r.draw !== null) { i.style.width = clamp(r.draw / r.supply * 100, 0, 100) + '%'; } else if (r.draw) i.style.width = '100%'; if (r.state === 'dark') i.classList.add('fr-red'); line.append(i);
        x.append(who, st, has, fig(mw(r.draw)), ...(lap() ? [] : [line]), fig(r.state === 'unread' ? 'Not read' : r.state === 'idle' ? 'Draws none' : r.spare < 0 ? 'Short ' + mw(-r.spare) : mw(r.spare), { dark: 'destructive', thin: 'warning', unread: 'hint', idle: 'hint' }[r.state] || null)); return x;
      });
      swap(body, th, ...(nodes.length ? nodes : [K.empty(f ? 'NO MATCH' : { dark: 'NOBODY IS DARK', thin: 'NOBODY IS SHORT OF ROOM' }[mem.set] || 'NO PLAYERS READ')]));
      /* How many fit is measured on a drawn row, once a size. */
      const row1 = body.querySelector('a.gl-tr'), m = row1 && row1.offsetHeight ? [th.offsetHeight, row1.offsetHeight] : null; if (m && (!tall || m[1] !== tall[1] || m[0] !== tall[0])) { tall = m; if (fits() !== n) { sig = ''; return paint(); } }
      const page = (w, d, shut) => { const x = at(door('wr-pg' + (shut ? ' wr-off' : ''), w, () => { mem.off = Math.max(0, mem.off + d * n); paint(); }), w); x.append(K.ic(d < 0 ? 'chevron-left' : 'chevron-right')); if (shut) K.disable(x, true); return x; };
      const old = Number((D.v || {}).age_ms) || 0;
      foot.replaceChildren(page('Earlier', -1, !mem.off), page('More', 1, mem.off + n >= list.length), small(list.length ? n0(mem.off + 1) + ' to ' + n0(Math.min(list.length, mem.off + n)) + ' of ' + n0(list.length) : '', 'hint'), K.sp(), old > 600000 ? small('Read ' + K.span(old / 1000).toLowerCase() + ' ago', 'warning') : small(''));
    }
    R.follow(ctx, ['wall'], paint); X.R.follow(ctx, ['over'], paint);
  };
})();
