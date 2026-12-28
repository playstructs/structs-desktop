/* Structs Desktop — Energy ▸ Stations: every station you run, feed or stand on. Who is lit and who is dark on it, how your
 * power is split between them, and what its owner may change.
 *
 *   #energy/stations[/<4-N>[/cap|close|name|feed]]     one station, an act opened on it once
 *   #energy/stations/guild/<0-N>                       the ones a guild's players stand on
 *   #energy/stations/build[/<source>|/<6-N>]           a new one, on new power or on an allocation that feeds nobody
 */
(function () {
  'use strict';
  const K = window.Kit, S = window.ConsoleServices, Paint = window.ConsolePaint, P = window.ConsoleParts, E = window.EnergyActs, G = window.ConsoleGrid, X = window.ConsoleEnergy;
  const { chunk, scr, panel, door } = P, { R, data, by, all, title, called, brief, whose, swap, head, missing, n0, clamp, small, many, err, low, lap, go, at, button, words, cut, mw, num, facts, foot, after, isId } = X, el = K.el, up = K.up;
  const mem = { id: null, set: null, find: '', draft: new Map(), build: null };
  /* One step of a stepper: a tenth of the figure's own size, so 40 GW moves by one and 900 MW by ten. */
  const stepOf = v => Math.max(1000, Math.pow(10, Math.floor(Math.log10(Math.max(v, 10000)))) / (v / Math.pow(10, Math.floor(Math.log10(Math.max(v, 10000)))) < 5 ? 10 : 5));

  /* A mark a player: lit, dark, and an empty one for each place left. `d` is what a change being tried would do. */
  X.crowd = (x, w, h, s, d) => {
    const n = num(s.connections) || 0, dark = d ? Math.max(0, (s.dark || 0) + ((d.losing || {}).count || 0) - ((d.regaining || {}).count || 0)) : s.dark || 0, room = Math.max(0, E.grid.roomFor(s) || 0), show = Math.min(room, Math.max(24, Math.ceil(n * .35)));
    const total = n + show, fit = z => Math.floor(w / z) * Math.floor((h - 14) / z), size = [24, 18, 14, 11, 9, 7, 5, 4, 3].find(z => fit(z) >= total) || 3, per = Math.max(1, Math.ceil(total / fit(size))), cols = Math.max(1, Math.floor(w / size)), gap = size > 9 ? 3 : 1;
    const q = Math.ceil(n / per), bad = dark ? Math.max(1, Math.round(dark / per)) : 0, free = Math.floor(show / per); x.font = '8px DirectiveZero'; x.textBaseline = 'top';
    for (let j = 0; j < q + free; j++) { const px = (j % cols) * size, py = Math.floor(j / cols) * size; if (j < q) { x.fillStyle = Paint.colour(j >= q - bad ? 'accent-destructive' : s.ours || s.yours ? 'accent-primary' : 'text-hint'); x.fillRect(px, py, size - gap, size - gap); } else { x.fillStyle = Paint.colour('border-subtle'); if (size > 5) { x.fillRect(px, py, size - gap, 1); x.fillRect(px, py + size - gap - 1, size - gap, 1); x.fillRect(px, py, 1, size - gap); x.fillRect(px + size - gap - 1, py, 1, size - gap); } else x.fillRect(px, py, size - gap, size - gap); } }
    const y = Math.min(h - 10, Math.ceil((q + free) / cols) * size + 3); let px = 0;
    for (const [t, c] of [[n0(n - dark) + ' lit', 'text-body'], dark ? [n0(dark) + ' dark', 'accent-destructive'] : null, room ? ['Room for ' + n0(room), 'text-hint'] : null, per > 1 ? ['1 mark is ' + n0(per), 'text-hint'] : null].filter(Boolean)) { const m = x.measureText(t).width; if (px + m > w) break; x.fillStyle = Paint.colour(c); x.fillText(t, px, y); px += m + 14; }
  };

  X.views.stations = function stations(ctx) {
    const [a, b] = ctx.rest, build = a === 'build'; let auto = isId(a, 4) && b ? b : null; if (isId(a, 4)) mem.id = a; if (a === 'guild') mem.set = isId(b, 0) ? b : 'guild';
    const left = chunk('wr-listc eg-sts'), mid = chunk('eg-mainc', true), right = chunk('eg-actc'), L = scr(''), one = scr('eg-one'), gives = scr('eg-gives'), acts = scr(''), root = el('div', 'cm ar eg');
    left.append(L); mid.append(one); if (!build) mid.append(gives); right.append(acts); root.append(build ? panel('ar-main', left, mid) : panel('ar-main', left, mid, right)); ctx.host.append(root);
    let sig = {}, one_ = null, readAt = 0, asked = null, says = null, plan = null, turn = 0;
    const g = () => by(X.grid()), reload = after(ctx, ['over', 'energy', 'mine'], () => { mem.draft.clear(); plan = null; readAt = 0; sig = {}; paint(); });

    /* ── The list ── */
    const lh = el('div', 'sui-screen-info fr-hd'), sets = el('span', 'od-seg'), body = el('div', 'eg-stl jb-body'), fr = el('div', 'eg-find'), add = el('div', 'eg-add'); const q = K.entry('Find a station by name, owner or guild', 'FIND', mem.find, v => { mem.find = v.trim(); sig.list = ''; paintList(); });
    fr.append(q); add.append(at(button('BUILD A STATION', 'secondary', go('#energy/stations/build')), 'build')); L.append(lh, fr, body, ...(build ? [] : [add]));
    const mine = s => s.ours || s.yours > 0 || (data.over.v && s.id === data.over.v.home) || (g().allocations || []).some(z => z.yours && z.destination === s.id);
    const inSet = s => (mem.set === 'dark' ? s.dark > 0 : mem.set === 'all' ? true : isId(mem.set, 0) ? (s.guilds || []).concat(s.entry_of || []).some(z => z.id === mem.set) : mine(s));
    const order = list => list.slice().sort((x, y) => (y.dark || 0) - (x.dark || 0) || !!y.ours - !!x.ours || (y.yours || 0) - (x.yours || 0) || (y.connections || 0) - (x.connections || 0) || Number(x.id.slice(2)) - Number(y.id.slice(2)));
    /* The station the address names, when no reading has it: said so, never another in its place. */
    const lost = () => { const o = g(); return !!o && !build && isId(a, 4) && mem.id === a && !o.by.has(a); };
    const chosen = () => { const o = g(); if (!o || lost()) return null; return o.by.get(mem.id) || order(o.stations.filter(mine))[0] || order(o.stations)[0] || null; };
    function paintList() {
      const o = g(); if (!o) { lh.replaceChildren(el('span', '', 'STATIONS')); return K.put(body, missing(['over'], paint)); }
      const s = chosen(), k = [data.over.at, mem.set, mem.find, s && s.id, lap()].join('|'); if (k === sig.list) return; sig.list = k;
      const cnt = { mine: o.stations.filter(mine).length, all: o.stations.length, dark: o.stations.filter(z => z.dark).length };
      if (isId(mem.set, 0)) { const gu = o.stations.flatMap(z => (z.guilds || []).concat(z.entry_of || [])).find(z => z.id === mem.set); cnt.guild = gu ? up(gu.name || gu.id) : mem.set; }
      sets.replaceChildren(...[['mine', 'YOURS ' + n0(cnt.mine)], cnt.dark ? ['dark', 'DARK ' + n0(cnt.dark)] : null, ['all', 'ALL ' + n0(cnt.all)], cnt.guild ? [mem.set, cnt.guild] : null].filter(Boolean).map(([id, w]) => { const on = (mem.set || 'mine') === id, x = at(door('od-sg' + (on ? ' wr-on' : ''), low(w), () => { mem.set = id; sig.list = ''; paintList(); }), 'set' + id); x.setAttribute('aria-pressed', String(on)); x.append(K.L(w)); return x; }));
      lh.replaceChildren(...(lap() ? [] : [el('span', '', 'STATIONS'), K.sp()]), sets);
      const f = mem.find.toLowerCase(), rows = order(o.stations.filter(z => (f ? [title(z), z.id, z.owner, z.owner_name, ...(z.guilds || []).concat(z.entry_of || []).map(y => y.name)].join(' ').toLowerCase().includes(f) : inSet(z))));
      const nodes = rows.slice(0, 200).map(z => {
        const x = at(door('eg-st' + (!build && s && s.id === z.id ? ' wr-on' : ''), title(z) + ', ' + many(z.connections || 0, 'player') + (z.dark ? ', ' + n0(z.dark) + ' dark' : ''), () => { if (build) return window.Shell.go('#energy/stations/' + z.id); mem.id = z.id; auto = null; plan = null; readAt = 0; try { history.replaceState(history.state, '', '#energy/stations/' + z.id); } catch (e) { /* the address stays */ } sig = {}; paint(); }), z.id), l1 = el('span', 'eg-ol'), l2 = el('span', 'eg-ol'), bar = el('span', 'fr-bar'), i = el('b'), load = num(z.usable_mw) && num(z.drawn_mw) !== null ? z.drawn_mw / z.usable_mw * 100 : 0;
        i.style.width = clamp(load, 0, 100) + '%'; if (load > 97 || z.dark) i.classList.add('fr-red'); else if (!z.ours) i.classList.add('fr-dim'); bar.append(i); l1.append(cut(K.L(title(z))), K.sp(), small(z.closing ? 'Closing' : z.dark ? n0(z.dark) + ' dark' : z.ours ? (lap() && (mem.set || 'mine') === 'mine' ? '' : 'Yours') : z.yours ? n0(z.yours) + ' of yours' : (o.allocations || []).some(y => y.yours && y.destination === z.id) ? 'You feed it' : '', z.closing || z.dark ? 'warning' : 'hint'));
        l2.append(cut(small(many(z.connections || 0, 'player') + ', ' + mw(z.share_mw) + ' each', 'hint')), K.sp(), small(mw(z.capacity_mw), 'hint')); x.append(l1, bar, l2); return x;
      });
      swap(body, ...(nodes.length ? nodes : [K.empty(f ? 'NO MATCH' : 'NO STATION OF YOURS')]));
      if (rows.length > 200) body.append(small('and ' + n0(rows.length - 200) + ' more', 'hint'));
    }

    /* ── One station ── */
    const cv = el('canvas', 'eg-cv'), crowd = el('div', 'eg-crowd'); crowd.append(cv); cv.setAttribute('role', 'img');
    const routes = () => (g().allocations || []).filter(z => z.yours && z.source === g().player_id).sort((x, y) => (x.falls || 0) - (y.falls || 0));
    const shift = id => (plan && plan.effect && (plan.effect.stations || []).find(z => z.id === id)) || null;
    const stage = build ? null : Paint.stage(cv, (x, w, h) => { const s = g() && chosen(); if (s) X.crowd(x, w, h, s, shift(s.id)); });
    function paintOne() {
      const o = g(), s = o && chosen(); if (!o) return swap(one, head('STATION'), missing(['over'], paint)); if (!s) return swap(one, head(lost() ? 'STATION ' + mem.id : 'STATION'), K.empty(lost() ? 'NOT READ' : 'NO STATIONS YET'), ...(lost() ? [at(button('ITS PAGE', 'secondary', () => window.Shell.open(mem.id)), 'page')] : []));
      const d = shift(s.id), k = [data.over.at, s.id, one_ && one_.at, plan && plan.review_key, one.clientWidth, one.clientHeight].join('|'); if (k !== sig.one) {
        sig.one = k; const page = at(door('wr-door', 'Its page', () => window.Shell.open(s.id)), 'page'); page.append(K.L(s.id, 'accent')); const load = num(s.usable_mw) && num(s.drawn_mw) !== null ? Math.round(s.drawn_mw / s.usable_mw * 100) : null, dl = d ? (d.share_after_mw !== d.share_mw ? d.share_after_mw : null) : null;
        swap(one, head(title(s) + (s.closing ? ', CLOSING' : ''), page), facts([[mw(dl !== null ? dl : s.share_mw), dl !== null ? 'Was ' + mw(s.share_mw) : 'Each gets', dl !== null ? (dl < s.share_mw ? 'warning' : 'primary') : ''], s.dark && num(s.dark_need_mw) ? (num(s.dark_give_mw) !== null ? [mw(s.dark_give_mw), 'To light all', 'warning'] : [mw(s.dark_need_mw), 'Each needs', 'warning']) : [num(s.hungriest_mw) ? mw(s.hungriest_mw) : '—', lap() ? 'Needed' : 'Most needed'], [load === null ? '—' : load + '%', 'Used', load > 97 ? 'destructive' : ''], [mw(s.capacity_mw), 'Comes in'], num(s.connection_max_mw) && !lap() ? [mw(s.connection_max_mw), 'Most each'] : null]), crowd);
        cv.setAttribute('aria-label', n0((s.connections || 0) - (s.dark || 0)) + ' lit, ' + n0(s.dark || 0) + ' dark');
      }
      stage.draw();
    }
    /* Everyone you feed, and by how much: tried on as it is changed, signed once as one act. */
    function tryIt() {
      const n = ++turn, ch = [...mem.draft].map(([id, v]) => ({ allocation: id, power_mw: v })); if (!ch.length) { plan = null; says = null; sig.gives = sig.one = ''; return paint(); }
      says = 'CHECKING'; sig.gives = ''; paintGives(); clearTimeout(tryIt.t); tryIt.t = setTimeout(async () => { let r = null, bad = null; try { r = await S.gridPreview('share', { changes: ch, adds: [] }); } catch (e) { bad = err(e); } if (n !== turn || !ctx.alive()) return; plan = r && r.ok === true ? r : null; says = bad || (r && !plan ? (r.problems || []).join('. ') || 'Not possible' : null); sig.gives = sig.one = ''; paint(); }, 250);
    }
    function paintGives() {
      const o = g(); if (!o || build) return; const s = chosen(), rs = routes(), k = [data.over.at, s && s.id, says, plan && plan.review_key, mem.draft.size, [...mem.draft.values()].join(), lap(), root.clientHeight].join('|'); if (k === sig.gives) return; sig.gives = k;
      const src = (o.sources || []).find(z => z.id === o.player_id) || {}, moved = [...mem.draft].reduce((n, [id, v]) => n + v - ((rs.find(z => z.id === id) || {}).power_mw || 0), 0), spare = X.safe(src) - moved, most = Math.max(3, Math.min(6, Math.floor((root.clientHeight * .4) / 36)));
      /* The station on show leads; the rest by size. */
      const show = rs.slice().sort((x, y) => (y.destination === (s && s.id)) - (x.destination === (s && s.id)) || mem.draft.has(y.id) - mem.draft.has(x.id) || y.power_mw - x.power_mw).slice(0, most), max = Math.max(1, ...rs.map(z => mem.draft.get(z.id) || z.power_mw || 0));
      const rows = show.map(z => {
        const st = z.destination ? o.by.get(z.destination) || { id: z.destination } : null, v = mem.draft.has(z.id) ? mem.draft.get(z.id) : z.power_mw || 0, d = st && shift(st.id), x = el('div', 'eg-gr'), bar = el('span', 'fr-bar'), i = el('b'), step = stepOf(v), box = el('span', 'eg-stepper');
        const set = t => { t = Math.max(0, Math.round(t)); if (t === z.power_mw) mem.draft.delete(z.id); else mem.draft.set(z.id, t); tryIt(); };
        const btn = (icon, say, to, shut) => { const y = K.btn('', 'secondary', () => set(to)); y.replaceChildren(K.ic(icon, 'sm')); y.setAttribute('aria-label', say + ' for ' + (st ? title(st) : z.id)); if (shut) K.disable(y, true); return at(y, icon + z.id); };
        const fig = at(door('eg-num', 'Set the power of ' + z.id, () => E.grid.setPowerTicket(ctx, o, z, (num(src.spare_mw) || 0) + (z.power_mw || 0)).then(ok => ok && reload())), 'num' + z.id); fig.append(small(mw(v), mem.draft.has(z.id) ? 'warning' : '')); if (!z.can_power) K.disable(fig, true);
        i.style.width = clamp(v / max * 100, v ? 1 : 0, 100) + '%'; bar.append(i); const eff = d ? ((d.losing || {}).count ? [n0(d.losing.count) + ' would go dark', 'destructive'] : (d.regaining || {}).count ? [n0(d.regaining.count) + ' back on', 'primary'] : [mw(d.share_after_mw) + ' each', '']) : st ? [many(st.connections || 0, 'player') + (st.dark ? ', ' + n0(st.dark) + ' dark' : ''), st.dark ? 'warning' : 'hint'] : ['Feeds nobody', 'warning'];
        box.append(btn('subtract', 'Less', v - step, !z.can_power || v <= 0), fig, btn('add', 'More', v + step, !z.can_power || spare < 1000)); x.append(words(cut(K.L(st ? brief(st) : z.id)), cut(small(...eff))), bar, box); return x;
      });
      const bad = plan && (plan.effect.stations || []).reduce((n, z) => n + ((z.losing || {}).count || 0), 0), f = foot(small(says === 'CHECKING' ? 'Checking' : says ? says : mem.draft.size ? mw(Math.max(0, spare)) + ' spare after' : mw(X.safe(src)) + ' spare', says && says !== 'CHECKING' ? 'destructive' : spare < 0 ? 'destructive' : 'hint'), K.sp());
      if (mem.draft.size) { const go_ = at(button(bad ? 'SAVE, ' + n0(bad) + ' GO DARK' : 'SAVE THE SPLIT', bad ? 'destructive' : 'primary', () => { const ch = [...mem.draft].map(([id, v]) => ({ allocation: id, power_mw: v })); E.grid.ask(ctx, o, 'share', { changes: ch, adds: [] }, p => ({ title: 'Save the split', verb: 'SAVE IT', tone: bad ? 'destructive' : 'primary', done: 'SAVED', rows: [...ch.map(c => { const z = rs.find(y => y.id === c.allocation) || {}, st = z.destination ? o.by.get(z.destination) || { id: z.destination } : null; return [st ? title(st) : c.allocation, K.tight(E.W(z.power_mw), K.L('→', 'hint'), c.power_mw ? E.W(c.power_mw, 'primary') : K.L('STOPPED', 'warning'))]; }), ...((p && p.effect && p.effect.stations) || []).filter(z => (z.losing || {}).count).map(z => ['GO DARK ON ' + title(o.by.get(z.id) || { id: z.id }), n0(z.losing.count), 'destructive'])], after: reload })); }), 'save'); if (!plan) K.disable(go_, true); f.append(at(button('PUT BACK', 'secondary', () => { mem.draft.clear(); tryIt(); }), 'undo'), go_); }
      f.style.padding = '0 var(--spacing-md)'; const more = rs.length - show.length, hd = head('WHO GETS HOW MUCH', more > 0 ? n0(more) + ' MORE' : ''); if (more > 0) { const m = at(door('wr-door', 'All of them', go('#energy/network')), 'more'); m.append(K.L(n0(more) + ' MORE', 'accent')); hd.lastChild.replaceWith(m); }
      swap(gives, hd, ...(rows.length ? rows : [small('You feed no station yet', 'hint')]), f);
    }
    /* What may be done to it, each with what it is now. */
    function paintActs() {
      const o = g(), s = o && chosen(); if (!o || build) return; if (!s) return swap(acts); const d = one_ && one_.id === s.id ? one_.v : null, may = (d && d.may) || {}, acct = (d && d.acct) || {}, k = [data.over.at, s.id, one_ && one_.at, one_ && one_.err].join('|'); if (k === sig.acts) return; sig.acts = k;
      const row = (id, icon, name, now, act, shut, tone) => { const x = at(door('eg-set', name + ', ' + now, act), id), w = words(cut(K.L(name, tone)), cut(small(shut || now, 'hint'))); x.append(K.ic(icon, 'md', tone === 'destructive' ? 'accent-destructive' : 'accent-primary'), w); if (shut) K.disable(x, true); return x; };
      const T = tickets(o, s, acct), spare = (o.sources || []).some(z => z.spare_mw > 0 && z.id !== s.id), entry = s.entry_of || [], isEntry = isId(acct.guild_id, 0) && entry.some(z => z.id === acct.guild_id), closing = s.closing ? 'Closing' : null, sold = data.energy.v && data.energy.v.selling && data.energy.v.selling.substation_id === s.id;
      const page = (tab, w) => () => window.Shell.go('#energy/stations/@' + s.id + '/' + tab);
      const gv = at(button('GIVE IT POWER', 'primary', go('#energy/capacity/give/' + s.id)), 'give'); gv.classList.add('wr-go'); if (!spare || closing) K.disable(gv, true); const top = el('div', 'eg-add'); top.append(gv);
      swap(acts, head(s.ours ? 'RUN IT' : up(whose(s) || 'STATION')), top,
        row('players', 'member', 'WHO IS ON IT', many(s.connections || 0, 'player') + (s.yours ? ', ' + n0(s.yours) + ' yours' : ''), page('players')),
        may.cap ? row('cap', 'stats', 'MOST EACH MAY GET', num(s.connection_max_mw) ? mw(s.connection_max_mw) : 'No limit', T.cap, closing) : null,
        may.players || s.yours ? row('move', 'transfers', 'MOVE PLAYERS', s.yours ? n0(s.yours) + ' yours to move' : 'None of yours', T.move, closing || (s.yours ? null : 'None of yours')) : null,
        may.players ? row('connect', 'add', 'CONNECT PLAYERS', 'By name', T.connect, closing) : null,
        isId(acct.guild_id, 0) && (may.cap || isEntry) ? row('entry', 'guild', 'NEW MEMBERS LAND HERE', isEntry ? 'Yes' : 'No', T.entry, closing || (isEntry ? 'They do now' : null)) : null,
        row('access', 'key', 'WHO MAY DO WHAT', s.ours ? 'By rank or by name' : 'See the rights', page('access')),
        s.ours ? row('sells', 'send-alpha', 'SELL ITS POWER', sold ? 'You have an offer on it' : mw(((o.sources || []).find(z => z.id === s.id) || {}).spare_mw || 0) + ' left', sold ? page('sells') : go('#energy/market/new/' + s.id), closing) : null,
        may.cap ? row('name', 'settings', 'NAME AND PICTURE', called(s), T.name, closing) : null,
        may.close ? row('close', 'close', 'CLOSE IT', d.closing ? n0(d.closing.left) + ' left to move' : s.connections ? 'Its players move off' : 'It is empty', T.close, d.closing ? 'Closing, ' + n0(d.closing.left) + ' left' : closing, 'destructive') : null,
        one_ && one_.err ? small(one_.err, 'warning') : null);
      if (auto && d) { const f = T[{ players: 'connect' }[auto] || auto]; auto = null; if (f) setTimeout(() => { if (ctx.alive()) f(); }, 0); }
    }
    function tickets(o, s, acct) {
      return {
        cap: () => E.grid.capTicket(ctx, o, s), name: () => E.grid.identityTicket(ctx, o, s), entry: () => E.grid.entryTicket(ctx, o, s, acct), close: () => E.grid.closeTicket(ctx, o, s), connect: () => E.grid.connectTicket(ctx, o, s), feed: () => E.grid.feedTicket(ctx, o, s), move: () => moveTicket(ctx, o, s, reload),
      };
    }
    async function readOne(s) {
      if (asked === s.id || (one_ && one_.id === s.id && Date.now() - readAt < 30000)) return; asked = s.id;
      let v = null, bad = null; try { const [d, acct] = await Promise.all([S.gridStation(s.id), E.soft(S.accountContext())]); v = { ...d, acct: acct && !acct.unread ? acct : {} }; } catch (e) { bad = err(e); }
      if (asked === s.id) asked = null; readAt = Date.now(); one_ = { id: s.id, v: v || (one_ && one_.id === s.id ? one_.v : null), err: bad, at: readAt }; if (ctx.alive()) paint();
    }
    function paint() { if (!ctx.alive()) return; paintList(); if (build) { if (g() && !paint.built) { paint.built = true; builder(ctx, one, a === 'build' ? b : null); } else if (!g()) swap(one, head('NEW STATION'), missing(['over'], paint)); return; } paintOne(); paintGives(); paintActs(); const s = g() && chosen(); if (s) readOne(s); }
    R.follow(ctx, ['over', 'energy'], paint); if (stage) ctx.cleanup(() => { stage.stop(); clearTimeout(tryIt.t); });
  };

  /* Yours, off one station and onto another: how many, and the ones who are dark go first. */
  function moveTicket(ctx, g, s, then) {
    let to = null, n = Math.min(100, s.dark && s.yours ? Math.min(s.dark, s.yours) : s.yours || 1);
    return E.grid.gridTicket(ctx, g, { title: 'Move players off ' + called(s), verb: 'MOVE THEM', act: 'move_players', done: 'MOVED', after: then,
      args: () => (to && n > 0 ? { station: to, from: s.id, count: n } : null),
      fields: run => { const f = K.entry('How many', '0', String(n), v => { const c = Number(String(v).replace(/[, ]/g, '')); n = Number.isSafeInteger(c) && c > 0 ? c : 0; run(); }); f.field.inputMode = 'numeric'; return [['HOW MANY', f], ['TO', E.grid.stationSelect(g, null, [s.id], v => { to = v || null; run(true); }, 'Where they go', 'PICK A STATION')]]; },
      extra: p => { const e = p.effect || {}, t = e.station; return [e.picked && e.picked.length !== n ? ['MOVES', n0(e.picked.length) + ' OF ' + n0(n), 'warning'] : null, (e.movers_short || []).length ? ['STILL DARK THERE', n0(e.movers_short.length), 'destructive'] : null, t ? ['ON IT AFTER', n0(t.connections_after)] : null]; } });
  }

  /* A new station: what it is built on, whose it is, and how many it would light. */
  function builder(ctx, box, on) {
    const g = by(X.grid()), idle = (g.allocations || []).filter(z => z.can_move && z.kind !== 'providerAgreement' && (!z.destination || z.id === on)), src0 = (g.sources || []).find(z => z.id === on) || g.sources.find(z => z.primary && G.safe(g, z) > 0) || g.sources.slice().sort((x, y) => (y.spare_mw || 0) - (x.spare_mw || 0))[0];
    if (!src0 && !idle.length) return swap(box, head('NEW STATION'), K.empty('NO POWER TO BUILD ON'));
    const st = { alloc: isId(on, 6) && idle.some(z => z.id === on) ? on : '', src: src0, mw: src0 ? Math.floor(G.safe(g, src0) / 4000) * 1000 : 0, name: '', owner: null, p: null }, guilds = g.sources.filter(z => z.kind === 'guild');
    const signer = () => { if (!st.alloc) return st.src; const z = g.allocations.find(y => y.id === st.alloc); return g.sources.find(y => y.id === z.controller) || g.sources.find(y => y.id === z.source) || st.src; };
    const owners = () => { const s = signer(), me = s && s.signs_as ? s.signs_as : { id: g.player_id }, out = guilds.filter(z => z.signs_as && z.signs_as.id === me.id).map(z => [z.id, up(z.name || z.id)]); out.push([me.id, me.id === g.player_id ? 'YOU' : up(me.label || me.id)]); return out; };
    const args = () => ({ owner: st.owner, name: st.name, ...(st.alloc ? { allocation: st.alloc } : { source: st.src.id, kind: 'dynamic', power_mw: st.mw }) });
    const fs = el('div'), note = el('div', 'eg-note'), go_ = at(button('BUILD IT', 'primary', () => sign()), 'go'); go_.classList.add('wr-go'); let n = 0, timer = 0; ctx.cleanup(() => clearTimeout(timer));
    /* What one of your players needs: the hungriest where most of yours stand. */
    const need = Math.max(0, ...g.stations.filter(z => z.yours).sort((x, y) => y.yours - x.yours).slice(0, 1).map(z => num(z.hungriest_mw) || 0));
    function run(now) { clearTimeout(timer); const k = ++n; K.disable(go_, true); timer = setTimeout(async () => { let r = null, bad = null; try { if (st.owner && (st.alloc || st.mw > 0)) r = await S.gridPreview('build_station', args()); } catch (e) { bad = err(e); } if (k !== n || !ctx.alive()) return; st.p = r && r.ok === true ? r : null; K.disable(go_, !st.p); const b = r && r.effect && r.effect.built;
      K.put(fs, facts([[b ? mw(b.capacity_mw) : '—', 'Comes in'], [b ? mw(b.usable_mw) : '—', 'It can give', 'primary'], [b && need ? n0(Math.floor(b.usable_mw / need)) : '—', need ? 'Players at ' + mw(need) : 'Players it lights'], [b ? mw(Math.floor(b.usable_mw / 100)) : '—', 'Each of 100']])); const w = bad || (r && !st.p && (r.problems || []).join('. ')) || (r && (r.warnings || []).map(z => G.said(g, z)).join('. ')) || (!st.alloc && !(st.mw > 0) ? 'Say how much power' : ''); K.put(note, w ? small(low(w), st.p ? 'warning' : 'destructive') : null); }, now ? 0 : 250); }
    function sign() { const p = st.p; if (!p) return; const o = owners().find(z => z[0] === st.owner); E.grid.signIt(ctx, g, { act: 'build_station', args: args(), p, title: 'New station', verb: 'BUILD IT', done: 'BUILT', rows: [st.name ? ['NAME', K.nm(up(st.name), 'primary')] : null, ['OWNER', o ? o[1] : st.owner], ['BUILT ON', st.alloc || E.grid.sourceWords(g, st.src)], ['COMES IN', E.W(p.effect.built.capacity_mw)], ...E.grid.effectRows(g, p)].filter(Boolean), after: () => { all(['over', 'energy'])(); window.Shell.go('#energy/stations'); } }); }
    const seg = (label, list, on_, act) => { const b = el('span', 'od-seg'); b.setAttribute('role', 'radiogroup'); b.setAttribute('aria-label', label); for (const [v, w] of list) { const x = at(door('od-sg' + (v === on_ ? ' wr-on' : ''), w, () => act(v)), label + v); x.setAttribute('role', 'radio'); x.setAttribute('aria-checked', String(v === on_)); x.append(K.L(w)); b.append(x); } return b; };
    function draw() {
      const os = owners(); if (!os.some(z => z[0] === st.owner)) st.owner = os[0][0];
      const l1 = el('div', 'eg-line'), l2 = el('div', 'eg-line'), l3 = el('div', 'eg-line'), l4 = el('div', 'eg-line');
      l1.append(small('Built on'), seg('Built on', [['', 'NEW POWER'], ...idle.slice(0, 4).map(z => [z.id, z.id + ', ' + up(mw(z.power_mw))])], st.alloc, v => { st.alloc = v; draw(); }));
      if (!st.alloc) { const q = el('select', 'sui-text-label en-pick'); q.setAttribute('aria-label', 'Whose power'); for (const z of g.sources.filter(y => y.spare_mw > 0 || y.id === st.src.id)) { const o = el('option', null, up(E.grid.sourceWords(g, z)) + ' · ' + E.ws(G.safe(g, z))); o.value = z.id; q.append(o); } q.value = st.src.id; q.addEventListener('change', () => { st.src = g.sources.find(z => z.id === q.value); st.mw = Math.min(st.mw, G.safe(g, st.src)); draw(); }); l2.append(small('Power'), G.amount('Power', st.mw, v => { st.mw = v || 0; run(); }), small('from', 'hint'), q); }
      const nm = K.entry('Its name', '3 TO 20 LETTERS', st.name, v => { st.name = v.trim(); run(); }); l3.append(small('Name'), nm); l4.append(small('Whose'), seg('Whose', os, st.owner, v => { st.owner = v; draw(); }));
      swap(box, head('NEW STATION'), l1, ...(l2.childNodes.length ? [l2] : []), l3, l4, fs, foot(note, K.sp(), at(button('BACK', 'secondary', go('#energy/stations')), 'back'), go_)); for (const x of [l1, l2, l3, l4]) x.classList.add('eg-form'); run(true);
    }
    box.classList.add('eg-try'); draw();
  }
  X.moveTicket = moveTicket;
})();
