/* Structs Desktop — Armada ▸ Orders and Armada ▸ Settings.
 *
 * Orders: a group on the left, the Orders it is under on the right. Four presets, each with what it would come to for
 * that group, and ten keys filled as far as the group is under them. A key acts on the group picked and on nobody else.
 * Settings: one Order at a time; its last day, how it is set, what it does next and whom it leaves out.
 *
 * Nothing here signs: an Order is a standing instruction, so a press takes effect at once and UNDO takes it back. One
 * that would cost a good part of the account's Alpha, or leave a lot of ore unguarded, says so and asks again first.
 */
(function () {
  'use strict';
  const K = window.Kit, S = window.ConsoleServices, Live = window.ConsoleLive, F = window.ConsoleFrame, A = window.ConsoleArmadaRoom, P = window.ConsoleParts;
  const { chunk, scr, panel, door, figure } = P;
  const el = K.el, num = Live.pure.num, { s: small, face, n0 } = F, { PER, ICON, NAME, wait, many, ore, low, err, gpd } = A;
  const SETS = {
    economy: { label: 'Economy', icon: 'mine', art: ['Ore Extractor', 'Ore Refinery'], on: ['harvest', 'build', 'sweep', 'defend', 'rebuild_losses'] },
    turtle: { label: 'Turtle', icon: 'defend', art: ['Orbital Shield Generator', 'Tank'], on: ['harvest', 'build', 'defend', 'response', 'rebuild_losses'] },
    warfighter: { label: 'Warfighter', icon: 'raid', art: ['Battleship', 'Starfighter'], on: PER },
    hold: { label: 'Hold', icon: 'blocked', art: ['Command Ship'], on: ['defend', 'response', 'rebuild_losses'] },
  };
  /* What HOLD stops, account-wide Orders among them when it is for everyone. */
  const HOLDS = ['harvest', 'build', 'sweep', 'raid', 'patrol'], HOLDS_ALL = ['harvest', 'build', 'infuse', 'sweep', 'replicate', 'raid', 'patrol'];
  const WAR = ['raid', 'patrol'], READ_MS = 500, ARM_MS = 8000;
  const me = async () => { const c = await S.accountContext(); if (!c || !c.player_id) throw Error('No account.'); return c.player_id; };
  const button = (text, tone, act, cls) => { const b = K.btn(text, tone, act); b.classList.add('fr-btn'); if (cls) b.classList.add(cls); return b; };

  /* ── Changing Orders ───────────────────────────────────────────────────────────────────────────────────────── */
  /* One change at a time, asked twice when it costs. `asked` holds the one waiting for its second press; `last` what was
     done and how to take it back. Both outlive a repaint, not the room. */
  const T = { asked: null, busy: '', last: null, told: null, whom: '' };
  /* Whom a change was for: what it says, and its UNDO, show with them picked and with nobody else. */
  const whom = () => { const p = A.pick(); return !p ? '*' : p.group || [...p.ids].sort().join(); };
  /* Settings somebody was in the middle of, by Order: still there on the way back. */
  const kept = new Map();
  const hm = t => new Date(t).toTimeString().slice(0, 5);
  let timer = 0;
  const drop = () => { T.asked = null; clearTimeout(timer); };
  async function change(key, cost, act, repaint) {
    if (T.busy) return;
    if (cost && !(T.asked && T.asked.key === key)) { T.asked = { key, cost, at: Date.now() }; T.told = null; clearTimeout(timer); timer = setTimeout(() => { drop(); repaint(); }, ARM_MS); return repaint(); }
    if (T.asked && T.asked.key === key && Date.now() - T.asked.at < READ_MS) return;
    drop(); T.busy = key; T.told = null; T.last = null; T.whom = whom(); repaint();
    try { const r = await act(); T.last = { words: r.words, undo: r.undo || null, at: Date.now() }; } catch (e) { T.told = err(e); }
    await Promise.all([A.read('players', true), A.read('config', true), Promise.resolve(Live.poke('orders'))]);
    T.busy = ''; repaint();
  }
  /* What a change costs, worth asking about: runs it would end, more than a tenth of the account's Alpha, or ore left open
     that was not. */
  function cost(rows, on) {
    const all = A.effect(A.rows()), was = A.effect(rows), will = A.effect(rows, on), out = [];
    /* Harvest off past midnight ends every run not proven yet today: that comes first. */
    const y = Live.day(), broken = will.broken - was.broken;
    if (y && broken > 0) out.push('END ' + many(broken, 'run').toUpperCase());
    if (was.alpha !== null && was.alpha - will.alpha > Math.max(.2, all.alpha * .1)) out.push('LOSE ' + gpd(was.alpha - will.alpha));
    const more = will.open - was.open;
    if (more >= 100) out.push('LEAVE ' + ore(more) + ' ORE OPEN');
    return out.length ? 'YES, ' + out[0] : '';
  }
  const undoOf = r => (r && r.undo !== null && r.undo !== undefined ? () => S.undoOrderPlayers(r.undo) : null);
  async function setFor(rows, what, words) { const r = await S.setOrderPlayers(rows.map(x => x.player_id), what); return { words: (r && r.words) || words, undo: undoOf(r) }; }
  /* The switch of an Order that acts for the whole account, wherever it is kept. */
  async function turnOn(id) {
    const o = A.order(id), op = await me(), alive = () => true;
    if (o && o.hold) return S.resumeOrders([id]);
    if (id === 'replicate') return S.setReplicateSwitch(op, false, true, alive);
    if (id === 'infuse') { const c = await S.autoInfusion(); return S.saveAutoInfusion(op, c, { ...c, enabled: true }, alive); }
    if (id === 'rebuild_losses' || id === 'damage_control') { const p = await S.automationPolicies(); return S.saveRecoveryOrder(id, op, p[id === 'rebuild_losses' ? 'auto_rebuild_losses' : 'watchdog_remediate'], true, alive); }
    if (id === 'raid') { const c = (await S.raidSettings()).config; return S.saveRaidSettings('raid', op, c, { ...c, enabled: true }, alive); }
    const c = await S.orderSettings(id); return S.saveOrderSettings(id, op, c, { ...c, enabled: true }, alive);
  }
  const held = r => ({ words: r.words, undo: () => S.resumeOrders(r.ids) });

  /* ── A group's Orders ──────────────────────────────────────────────────────────────────────────────────────── */
  /* Which preset each replicant is on: the Orders it is under, among those its behaviour can do. */
  const RANKED = ['warfighter', 'economy', 'turtle', 'hold'];
  const setsOf = r => A.memo('set' + r.player_id, () => {
    if (A.heldOne(r)) return ['hold'];
    const may = PER.filter(o => A.can(o, r) !== false), on = may.filter(o => A.under(o, r));
    const same = s => { const w = may.filter(o => SETS[s].on.includes(o)); return w.length === on.length && w.every(o => on.includes(o)); };
    return RANKED.filter(same);
  });
  const setOf = r => setsOf(r)[0] || 'own';
  /* One that cannot raid is on Turtle and on all its Orders at once, so a group is on whatever fits every one of them. */
  const fitsAll = rows => (rows.length ? RANKED.filter(s => rows.every(r => setsOf(r).includes(s))) : []);
  const mixOf = rows => { const f = fitsAll(rows)[0], m = new Map(); if (f) return m.set(f, rows.length); for (const r of rows) { const s = setOf(r); m.set(s, (m.get(s) || 0) + 1); } return m; };
  /* Everything a behaviour can do is all its Orders; only one that raids is a warfighter for it. */
  const WORD = { own: 'Your own mix', warfighter: 'All Orders', economy: 'Economy', turtle: 'Turtle', hold: 'Held' };
  /* Why an Order is stuck, without its own name in front. */
  /* Raid with nothing worth raiding is waiting for work; it is not stuck. */
  const idle = o => o.state === 'blocked' && o.blocked_by === 'targets';
  /* What it is holding out for: the least score it goes for, where that is what stopped it. */
  /* What an Order signed this hour: what its limit counts, or all of it where there is none. */
  const didOf = l => (l.limit === null && num(l.signed) !== null ? num(l.signed) : num(l.used) || 0);
  const waits = o => {
    /* The largest of its reasons: "341 too little ore". */
    const most = String(o.blocked_detail || '').split(' · ').map(p => /^([\d,]+) (too little ore|under score \d+)$/.exec(p.trim())).filter(Boolean).sort((a, b) => Number(b[1].replace(/,/g, '')) - Number(a[1].replace(/,/g, '')))[0];
    return most ? most[1] + ' ' + most[2] : 'Nothing worth raiding';
  };
  const stuck = o => low(String(window.ConsoleArmada.blockedWords(o)).replace(/^[^·]*· /, ''));
  const setWord = m => { const k = [...m.keys()]; return !k.length ? 'Nobody' : k.length > 1 ? 'Mixed' : WORD[k[0]]; };

  function keyImage(id, share, on) {
    const x = el('span', 'od-key'), back = el('i', 'od-key-b'), fill = el('i', 'od-key-f' + (WAR.includes(id) ? ' od-war' : ''));
    if (share > 0) { fill.style.clipPath = 'inset(' + Math.round((1 - Math.max(.4, share)) * 100) + '% 0 0 0)'; x.append(back, fill); } else x.append(back);
    const i = K.ic(ICON[id], 'md'); if (share > 0) i.classList.add('od-lit'); x.append(i); x.classList.toggle('od-on', !!on);
    return x;
  }
  /* What an account-wide Order says for itself. */
  function wide(id) {
    const c = A.data.config.v && A.data.config.v.loops, o = A.order(id);
    if (!o) return ['—', 'hint'];
    if (o.hold) return ['Held', 'warning'];
    if (o.state === 'holding') return ['Off', 'hint'];
    if (id === 'infuse' && c && c.infuse) return ['Keeps ' + n0(num(c.infuse.keep_grams) || 0) + ' g', 'accent'];
    if (id === 'replicate' && c && c.replicate) return [num(c.replicate.ceiling) ? 'Stops at ' + n0(c.replicate.ceiling) : 'No ceiling', 'accent'];
    return ['On', 'accent'];
  }

  function orders(ctx) {
    const root = el('div', 'cm ar od'), a = chunk('od-listc'), b = chunk('od-mainc', true), list = scr('od-list'), top = scr('od-top'), keys = el('div', 'od-keys');
    a.append(list); b.append(top, keys); root.append(panel('ar-main', a, b)); ctx.host.append(root);
    let last = '', peek = null;
    const all = () => !A.pick();
    /* What the latest HOLD stopped, in one go: an Order held on its own before it stays held. */
    const together = () => { const h = HOLDS_ALL.map(o => [o, A.order(o) && A.order(o).hold]).filter(x => x[1]), t = Math.max(0, ...h.filter(x => HOLDS.includes(x[0])).map(x => num(x[1].at_ms) || 0)); return h.filter(x => Math.abs((num(x[1].at_ms) || 0) - t) < 1000).map(x => x[0]); };
    ctx.cleanup(() => { drop(); T.last = null; T.told = null; });

    const press = (id, rows) => {
      const everyone = all(), able = rows.filter(r => A.can(id, r) !== false), on = able.filter(r => A.under(id, r)), full = on.length === able.length && able.length > 0;
      const off = (o, r) => (o === id ? !full : A.under(o, r));
      const act = async () => {
        if (!PER.includes(id)) { if (A.running(id)) { await S.holdOrders([id]); return held({ words: NAME[id] + ' held', ids: [id] }); } await turnOn(id); return { words: NAME[id] + ' on', undo: () => S.holdOrders([id]) }; }
        if (everyone && full) { await S.holdOrders([id]); return held({ words: NAME[id] + ' held for everyone', ids: [id] }); }
        if (everyone && A.order(id) && A.order(id).hold) { await S.resumeOrders([id]); return { words: NAME[id] + ' on again', undo: () => S.holdOrders([id]) }; }
        return setFor(rows, { orders: [id], on: !full }, NAME[id] + (full ? ' off for ' : ' on for ') + n0(rows.length));
      };
      return change('key-' + id, PER.includes(id) ? cost(rows, off) : '', act, paint);
    };
    const preset = (id, rows, release) => {
      const everyone = all(), on = id === 'hold' ? (o, r) => !HOLDS.includes(o) && A.under(o, r) : o => SETS[id].on.includes(o);
      const act = async () => {
        if (id !== 'hold') return setFor(rows, { set: id }, SETS[id].label + ' for ' + n0(rows.length));
        /* Held for everyone: they alone are let go, and it stays held for the rest. */
        if (!everyone) return setFor(rows, { hold: !release }, (release ? 'Released ' : 'Held ') + n0(rows.length));
        if (release) { const ids = together(); if (ids.length) { await S.resumeOrders(ids); return { words: 'Released ' + many(ids.length, 'Order'), undo: () => S.holdOrders(ids) }; } return setFor(rows, { hold: false }, 'Released'); }
        const ids = HOLDS_ALL.filter(o => A.running(o)); await S.holdOrders(ids); return held({ words: 'Held ' + many(ids.length, 'Order'), ids });
      };
      return change('set-' + id, release ? '' : cost(rows, on), act, paint);
    };

    function paintList() {
      const gs = F.groups().filter(Boolean), p = A.pick(), rows = A.rows(), other = p && !p.group;
      const line = (label, L, on, act, art, blind) => {
        const x = door('od-g' + (on ? ' wr-on' : ''), label + ', ' + many(L.length, 'replicant'), act), w = el('span', 'fr-words'), m = mixOf(L);
        const bad = L.filter(r => A.stateOf(r)[0] === 'raided').length, dark = L.filter(r => r.dark === true && !r.err).length;
        const nm = K.L(K.up(label)); nm.title = label; w.append(nm, small(blind || (Live.rows() && !A.data.players.v && A.data.players.err) ? 'Not read' : Live.rows() && A.data.players.v ? setWord(m) : Live.state.roster.err ? 'Not read' : 'Reading', 'hint'), ...(bad ? [small(bad + ' under raid', 'destructive')] : dark ? [small(n0(dark) + ' dark', 'warning')] : []));
        for (const k of w.children) k.classList.add('el');
        x.setAttribute('aria-pressed', String(!!on)); x.append(art, w, figure(el('span', 'fr-n'), Live.rows() && !blind ? n0(L.length) : '—')); return x;
      };
      const artOf = g => {
        const L = g.rows, r = L.length ? A.beh(L[0]) : '', pf = A.docs().get(r), ship = pf && Array.isArray(pf.loadout) && pf.loadout.find(q => q.type_name !== 'Command Ship');
        return A.ship(ship ? ship.type_name : 'Command Ship', 48);
      };
      const mine = Live.sum() && Live.sum().me, you = mine ? K.pp(mine.pfp_attrs, 48) : A.ship('Command Ship', 48);
      list.replaceChildren(line('Everyone', rows, !p, () => { F.drop(); A.choose(null); }, you),
        ...(other ? [line(p.label, A.picked(), true, () => {}, A.ship('Command Ship', 48))] : []),
        ...gs.map(g => line(g.label, g.rows, p && p.group === g.id, () => A.choose({ group: g.id, label: g.label }), artOf(g), A.unsure(g.id))));
    }

    function paintTop() {
      const p = A.pick(), rows = A.picked(), now = A.effect(rows), mix = mixOf(rows), kids = [], now0 = !!A.data.players.v, mine = T.whom === whom(), onHold = now0 && rows.length > 0 && (all() ? ['harvest', 'raid'].every(o => A.running(o) === false) || mix.get('hold') === rows.length : mix.get('hold') === rows.length);
      const hd = el('div', 'od-hd'), nm = el('span', 'cm-mid el', K.up(p ? p.label : 'Everyone')); nm.title = p ? p.label : 'Everyone';
      hd.append(nm, small(p && A.unsure(p.group) ? 'Not read' : Live.rows() ? many(rows.length, 'replicant') : Live.state.roster.err ? 'The roster did not answer' : 'Reading the roster', Live.rows() || !Live.state.roster.err ? 'hint' : 'warning'), K.sp());
      if (Live.rows() && !(p && A.unsure(p.group))) hd.children[1].classList.add('od-cnt');
      if (T.busy) hd.append(small('Changing', 'hint'));
      else if (T.told && mine) { const x = face(T.told, 'destructive'); x.classList.add('el'); x.title = T.told; hd.append(x); }
      else if (T.last && mine) { const x = face(low(T.last.words), 'accent'); x.classList.add('el'); hd.append(x); if (T.last.undo) { const u = T.last.undo; hd.append(button('UNDO', 'secondary', () => change('undo', '', async () => { await u(); return { words: 'Undone' }; }, paint))); } }
      else if (now0) for (const [k, n] of [...mix].sort((x, y) => y[1] - x[1]).slice(0, 3)) { const x = el('span', 'od-mix'); x.append(figure(el('span', 'fr-n'), n0(n)), small(WORD[k], 'hint')); hd.append(x); }
      kids.push(hd);
      const cards = el('div', 'od-cards'), fit = fitsAll(rows);
      for (const [id, d] of Object.entries(SETS)) {
        const release = id === 'hold' && onHold, on = id === 'hold' ? (o, r) => !HOLDS.includes(o) && A.under(o, r) : o => d.on.includes(o), will = release ? null : A.effect(rows, on), is = now0 && !release && fit.includes(id);
        const ask = T.asked && T.asked.key === 'set-' + id, x = door('od-card' + (is || release ? ' wr-on' : '') + (ask ? ' od-ask' : ''), (release ? 'Release' : d.label) + ' for ' + (p ? p.label : 'everyone'), () => preset(id, rows, release));
        if (!rows.length || is || !A.data.players.v || T.busy) K.disable(x, true);
        const h = el('div', 'od-ch'), art = el('div', 'od-art'); h.append(K.ic(release ? 'success' : d.icon, 'md', id === 'hold' ? 'warning' : ''), K.L(K.up(release ? 'Release' : d.label), id === 'hold' ? 'warning' : ''));
        for (const t of d.art) art.append(A.ship(t, 48));
        const figs = el('div', 'od-cf'), cell = (v, k, t) => { const c = el('span'); c.append(K.L(v, t), small(k, 'hint')); figs.append(c); };
        const worse = (v, w, n) => (w !== null && v !== null && v < w - Math.max(.01, w * .1) ? 'warning' : n ? '' : '');
        if (will) { cell(will.alpha === null ? '—' : gpd(will.alpha).replace(' g/day', ''), 'g/day', worse(will.alpha, now.alpha)); cell(Live.rows() ? ore(will.open) : '—', 'Ore open', will.open > now.open + 99 ? 'warning' : ''); cell(Live.rows() ? n0(will.raiders) : '—', will.raiders === 1 ? 'Raider' : 'Raiders', worse(will.raiders, now.raiders)); }
        else if (all() && together().length) cell(n0(together().length), together().length === 1 ? 'Order starts again' : 'Orders start again'); else cell(n0(rows.length), rows.length === 1 ? 'Starts again' : 'Start again');
        const ics = el('div', 'od-ci'); for (const o of release ? (all() ? together() : HOLDS) : d.on) { const i = K.ic(ICON[o], 'sm', 'hint'); i.title = NAME[o]; ics.append(i); }
        if (ask) { const y = K.L(T.asked.cost, 'destructive'); y.classList.add('od-sure'); x.append(h, y); } else x.append(h, art, figs, ics);
        x.addEventListener('mouseenter', () => { peek = release ? null : id; figures(); }); x.addEventListener('mouseleave', () => { peek = null; figures(); });
        cards.append(x);
      }
      const fig = el('div', 'od-figs');
      function figures() {
        const lim = A.data.config.v && A.data.config.v.order_limits, st = Live.state.orders.v, used = lim ? lim.reduce((n, o) => n + didOf(o), 0) : null;
        const cap = lim ? lim.filter(o => A.running(o.id)).reduce((n, o) => (n === null || o.limit === null ? null : n + num(o.limit)), 0) : null, q = st && st.signing && num(st.signing.queued);
        const will = peek ? A.effect(rows, peek === 'hold' ? (o, r) => !HOLDS.includes(o) && A.under(o, r) : o => SETS[peek].on.includes(o)) : null;
        const cell = (k, v, sub, t, part) => { const c = el('span', 'od-fig'), bar = el('span', 'fr-bar'); c.append(small(k, 'hint'), figure(el('span', 'fr-n' + (t ? ' sui-text-' + t : '')), v)); if (sub) c.append(small(sub, 'hint')); if (part !== null) { const i = el('b'); i.style.width = Math.round(Math.min(1, part) * 100) + '%'; bar.append(i); c.append(bar); } return c; };
        const most = A.effect(rows, () => true), drop1 = will && will.alpha !== null && will.alpha < now.alpha - .01;
        fig.replaceChildren(cell('Alpha', gpd(will ? will.alpha : now.alpha), will ? (will.broken > now.broken ? 'Ends ' + many(will.broken - now.broken, 'run') + ' at ' + hm(Live.day().ends) : 'Now ' + gpd(now.alpha)) : '', drop1 ? 'warning' : '', now.alpha === null || !most.alpha ? null : (will ? will.alpha : now.alpha) / most.alpha),
          cell('Raids, 24 h', now.raids === null ? '—' : n0(now.raids), Live.rows() ? many(will ? will.raiders : now.raiders, 'raider') : '', '', null), cell('Command Ships rebuilt, 24 h', now.rebuilds === null ? '—' : n0(now.rebuilds), '', '', null),
          cell('Signatures, all Orders', used === null ? '—' : n0(used), (cap === null ? 'Last hour' : 'of ' + n0(cap) + ' an hour') + (q ? ', ' + n0(q) + ' waiting' : ''), cap && used > cap * .9 ? 'warning' : '', cap ? used / cap : null));
      }
      figures(); kids.push(cards, fig);
      if (A.data.players.err && !A.data.players.v) kids.push(K.alert('ORDERS FOR A GROUP WERE NOT READ', 'warning', 'info'));
      top.replaceChildren(...kids);
    }

    function paintKeys() {
      const rows = A.picked(), st = Live.state.orders.v, hour = new Map(((A.data.config.v && A.data.config.v.order_limits) || []).map(o => [o.id, o])), kids = [];
      for (const id of ['harvest', 'defend', 'build', 'response', 'infuse', 'raid', 'sweep', 'patrol', 'replicate', 'rebuild_losses']) {
        const per = PER.includes(id), o = A.order(id), able = per ? rows.filter(r => A.can(id, r) !== false) : rows, on = !st ? 0 : per ? able.filter(r => A.under(id, r)).length : A.running(id) ? 1 : 0, share = !st ? 0 : per ? (rows.length ? on / rows.length : all() && A.running(id) ? 1 : 0) : on;
        let words, tone = 'hint';
        if (!st) words = Live.state.orders.err ? 'Not read' : 'Reading';
        else if (!per) [words, tone] = wide(id);
        else if (!able.length && rows.length) words = 'Not in their behaviour';
        else if (o && o.hold) { words = 'Held'; tone = 'warning'; }
        else if (o && o.state === 'holding') words = 'Off';
        else if (!rows.length) { words = !Live.rows() ? 'Not read' : all() ? 'On' : 'Nobody'; tone = all() ? 'accent' : 'hint'; }
        else if (on && o && o.state === 'blocked') { words = idle(o) ? 'On, ' + low(waits(o)).replace(/^./, c => c.toLowerCase()) : stuck(o); tone = idle(o) ? 'hint' : 'warning'; }
        else if (on === rows.length && on) { words = 'On'; tone = 'accent'; } else words = on ? n0(on) + ' of ' + n0(rows.length) : 'Off';
        const ask = T.asked && T.asked.key === 'key-' + id, busy = T.busy === 'key-' + id, shut = !st || (per && (!able.length || !A.data.players.v)) || (!per && !all()) || (T.busy && !busy);
        const row = el('div', 'od-row'), k = door('od-kb', NAME[id] + ', ' + words + (shut ? '' : ', press to turn ' + (per ? (on && on === able.length ? 'off' : 'on') : on ? 'off' : 'on')), () => press(id, rows));
        k.append(keyImage(id, share, on)); k.setAttribute('aria-pressed', per && on && on < able.length ? 'mixed' : String(!!on)); if (shut) K.disable(k, true);
        const box = scr('od-kw'), w = door('fr-words od-name', NAME[id] + ' settings', () => window.Shell.go('#armada/settings/' + id)), nm = K.L(K.up(NAME[id]), on ? '' : 'hint'), sub = small(!per && !all() ? 'For the whole account' : words, !per && !all() ? 'hint' : tone);
        nm.classList.add('el'); sub.classList.add('el'); sub.title = o && idle(o) && o.blocked_detail ? low(o.blocked_detail) : words; w.append(nm, sub); box.append(w, K.sp());
        if (ask) { const y = button(T.asked.cost, 'destructive', () => press(id, rows), 'od-yes'); y.setAttribute('aria-label', NAME[id] + ', ' + T.asked.cost); box.replaceChildren(y); }
        else if (busy) box.append(small('Changing', 'hint'));
        else { const u = all() ? hour.get(id) : null; if (u) { const v = el('span', 'od-h'); v.append(figure(el('span', 'fr-n' + (didOf(u) ? '' : ' sui-text-hint')), n0(didOf(u))), small('/h', 'hint')); v.title = 'Signed in the last hour' + (u.limit === null ? '' : ', ' + n0(u.limit) + ' at most'); box.append(v); } }
        row.append(k, box); kids.push(row);
      }
      keys.replaceChildren(...kids);
    }
    function paint() {
      if (!ctx.alive()) return;
      const p = A.pick(), rows = A.picked(), now = A.effect(rows);
      const sig = JSON.stringify([p && [p.label, p.group], !!Live.rows(), !!Live.state.roster.err, rows.length, now, [...mixOf(rows)], F.groups().map(g => g && [g.label, g.rows.length]), T.asked, T.busy, T.told, T.whom, T.last && T.last.at, A.data.players.err, !!A.data.players.v, !!A.data.profiles.v, Live.state.orders.err,
        ((Live.state.orders.v && Live.state.orders.v.orders) || []).map(o => [o.id, o.state, !!o.hold, o.blocked_by]), A.data.config.v && [A.data.config.v.order_limits, (A.data.config.v.loops || {}).infuse, (A.data.config.v.loops || {}).replicate], A.rows().filter(r => ['raided', 'dark'].includes(A.stateOf(r)[0])).length]);
      if (sig === last) return; last = sig;
      const at = document.activeElement, was = root.contains(at) ? at.getAttribute('aria-label') : null;
      paintList(); paintTop(); paintKeys();
      if (was) { const n = [...root.querySelectorAll('a[aria-label]')].find(x => x.getAttribute('aria-label') === was || x.getAttribute('aria-label').split(',')[0] === was.split(',')[0]); if (n) n.focus({ preventScroll: true }); }
    }
    A.follow(ctx, ['players', 'profiles', 'pace', 'config'], paint);
  }

  /* ── Settings ──────────────────────────────────────────────────────────────────────────────────────────────── */
  const ALL = ['harvest', 'build', 'infuse', 'sweep', 'replicate', 'defend', 'response', 'raid', 'patrol', 'rebuild_losses', 'cluster_work', 'cluster_sign', 'delegation', 'damage_control'];
  /* [key, kind, words, least, most, unit]; kinds: on · step · pick. The app's own names stay in the code. */
  const FORM = {
    harvest: [['refine', 'on', 'Refines what it mines'], ['auto_explore', 'on', 'Explores when a planet is mined out'], ['include_primary', 'on', 'Runs my own rigs too'], ['ore_buffer', 'step', 'Stops mining with ore in hand', 0], ['interval_secs', 'step', 'Looks every', 60, null, 's']],
    build: [['include_primary', 'on', 'Builds mine too'], ['complete_difficulty', 'step', 'Finishes a build at difficulty', 1, 64], ['interval_secs', 'step', 'Looks every', 60, null, 's']],
    infuse: [['keep_grams', 'step', 'Keeps in hand', 0, null, 'g'], ['target_builds', 'step', 'Power for builds ahead', 0], ['interval_secs', 'step', 'Looks every', 60, null, 's']],
    sweep: [['keep_reserve_alpha', 'step', 'Leaves on each', 0, null, 'g'], ['min_send_alpha', 'step', 'Sends at least', 0, null, 'g'], ['min_charge', 'step', 'Charge it waits for', 0], ['max_sends_per_scan', 'step', 'Sends each look', 0], ['include_bait', 'on', 'From decoys too'], ['dry_run', 'on', 'Plans only, sends nothing'], ['interval_secs', 'step', 'Looks every', 0, null, 's']],
    replicate: [['ceiling', 'step', 'Stops at, 0 for no ceiling', 0], ['max_per_round', 'step', 'Most in a round', 0], ['interval_secs', 'step', 'A round every', 0, null, 's']],
    defend: [['include_raiders', 'on', 'Guards raiders'], ['include_bait', 'on', 'Guards decoys'], ['interval_secs', 'step', 'Looks every', 60, null, 's']],
    response: [['autonomy', 'pick', 'When we are attacked', [['advise', 'ADVISE ME'], ['auto', 'ACT BY ITSELF']]], ['include_primary_shooters', 'on', 'My own structs may fire'], ['max_shots_per_hour', 'step', 'Shots an hour', 0], ['interval_secs', 'step', 'Looks every', 5, null, 's']],
    raid: [['autonomy', 'pick', 'When a target passes', [['advise', 'ADVISE ME'], ['auto', 'ACT BY ITSELF']]], ['posture', 'posture', 'Posture'], ['rivals_first', 'on', 'Rivals first'], ['hunt_only', 'on', 'Only the guilds I hunt'], ['max_concurrent_raids', 'step', 'Raids at once', 0], ['min_ore', 'step', 'Ore at least', 0], ['min_score', 'step', 'Score at least', 0, 100], ['give_up_after_mins', 'step', 'Calls home after', 0, null, 'min']],
    patrol: [['hunt_guilds', 'guilds', 'Hunts'], ['hunt_bots_only', 'on', 'Replicants only'], ['hunt_skips_rest', 'on', 'Goes again without a rest']],
    delegation: [['dry_run', 'on', 'Plans only, signs nothing'], ['max_grants_per_scan', 'step', 'Grants each look', 0], ['interval_secs', 'step', 'Looks every', 0, null, 's']],
  };
  const LOOP = { patrol: 'raid' }, WHERE = { cluster_work: '#cluster/cluster', cluster_sign: '#cluster/cluster' };
  const WHY = { off: 'Switched off for them', behaviour: 'Not in their behaviour', dark: 'Dark', no_command: 'No Command Ship', under_raid: 'Under raid', away: 'Away', no_rig: 'No rig', rig_off: 'Rig switched off', mined_out: 'Mined out', no_power: 'Too little power', low_charge: 'Waiting for charge', little: 'Too little Alpha', unread: 'Not read' };
  const DOES = { mine: 'Mine', refine: 'Refine', build: 'Build', sweep: 'Send', raid: 'Raid', rebuild: 'Rebuild' };
  const mem = { id: 'raid', side: 'next' };

  function settings(ctx, want) {
    if (want) mem.id = want;
    const id = mem.id, root = el('div', 'cm ar od'), a = chunk('od-listc od-slim'), b = chunk('od-mainc', true), c = chunk('od-nextc'), list = scr('od-list'), top = scr('od-top od-day'), form = scr('od-form'), log = scr('od-log'), side = scr('od-next');
    a.append(list); b.append(top, form, log); c.append(side); root.append(panel('ar-main', a, b, c)); ctx.host.append(root);
    const key = LOOP[id] || id, spec = FORM[id] || [];
    let before = null, limit0 = null, draft = null, limit = null, saving = false, told = null, ahead = { v: null, err: null, at: 0 }, done = { v: null, err: null }, sig = {};
    const loops = () => (A.data.config.v && A.data.config.v.loops) || null, limits = () => ((A.data.config.v && A.data.config.v.order_limits) || []).find(o => o.id === id) || null;
    const dirty = () => (draft ? spec.filter(([k]) => JSON.stringify(draft[k]) !== JSON.stringify(before[k])).length : 0) + (limits() && limit !== limit0 ? 1 : 0);
    ctx.cleanup(() => { drop(); T.last = null; T.told = null; });

    /* What Raid would send at but for its score: the richest first, so the score can be judged by what it leaves out. */
    let missed = [];
    const readMissed = async () => { if (id !== 'raid' || !S.warTargets) return; try { const v = await S.warTargets('all', 0, 25, 'ore'); missed = (v && v.rows || []).filter(r => r && r.gate && !r.gate.picked && /^score /.test(r.gate.blocked_by || '')).slice(0, 4); } catch (e) { missed = []; } if (ctx.alive()) { sig.side = ''; paintSide(); if (missed.length && Odds) Odds.want(missed.map(r => r.planet)); } };
    /* A score is not the odds: both stand on the line, as Targets has them. */
    const Odds = window.ConsoleOdds, oddsOf = p => { const o = Odds && Odds.of(p), a = o && o.all && o.all[0]; return a && a.odds != null ? ', ' + 'odds ' + Math.round(a.odds * 100) + '%' : ''; };
    if (id === 'raid' && Odds) { const unwatch = Odds.watch(() => { if (ctx.alive() && missed.length) { sig.side = ''; paintSide(); } }); ctx.cleanup(() => { unwatch(); Odds.stop(); }); }
    const readNext = async () => { readMissed(); if (!S.orderOutlook) return; try { ahead = { v: await S.orderOutlook(id), err: null, at: Date.now() }; } catch (e) { ahead = { v: ahead.v, err: err(e), at: Date.now() }; } if (ctx.alive()) paint(); };
    const readDone = async () => { try { const r = await S.orderActivity(NAME[id]); if (!r || !Array.isArray(r.lines)) throw Error('Not read.'); done = { v: r, err: null }; } catch (e) { done = { v: null, err: err(e) }; } if (ctx.alive()) { sig.side = ''; paint(); } };
    readNext(); readDone();
    const beat = setInterval(() => { if (!document.hidden && ctx.alive()) readNext(); }, 20000); ctx.cleanup(() => clearInterval(beat));

    function take() {
      const l = loops(); if (!l || dirty()) return;
      before = l[key] ? JSON.parse(JSON.stringify(l[key])) : {}; draft = JSON.parse(JSON.stringify(before)); const x = limits(); limit0 = limit = x ? x.limit : null;
      const h = kept.get(id); if (h && x) { kept.delete(id); if (h.before === JSON.stringify([before, limit0])) { draft = h.draft; limit = h.limit; } }
    }
    ctx.cleanup(() => { if (dirty() && !saving) kept.set(id, { before: JSON.stringify([before, limit0]), draft, limit }); else kept.delete(id); });
    /* No ceiling lets replicants be made without end: asked about, like a loss. */
    let sure = 0;
    const risky = () => {
      if (id === 'replicate') return num(before.ceiling) && !num(draft.ceiling) ? 'YES, NO CEILING' : '';
      if (id !== 'harvest' || before.refine === false || draft.refine !== false || !Live.day()) return '';
      const n = A.effect(A.rows(), null, null, false).broken - A.effect(A.rows()).broken; return n > 0 ? 'YES, END ' + many(n, 'run').toUpperCase() : '';
    };
    async function save() {
      if (saving || !dirty()) return;
      if (risky()) { const t = Date.now() - sure; if (!sure || t > ARM_MS) { sure = Date.now(); return foot(); } if (t < READ_MS) return; }
      sure = 0; saving = true; told = null; paintForm();
      try {
        const op = await me(), changed = spec.some(([k]) => JSON.stringify(draft[k]) !== JSON.stringify(before[k])), ok = ctx.alive;
        if (changed) {
          if (id === 'raid' || id === 'patrol') await S.saveRaidSettings(id, op, before, draft, ok);
          else if (id === 'infuse') await S.saveAutoInfusion(op, before, draft, ok);
          else if (id === 'replicate') { const pickOf = o => ({ ceiling: o.ceiling, max_per_round: o.max_per_round, interval_secs: o.interval_secs, min_share_mw: o.min_share_mw }); await S.saveReplicationLimits(op, pickOf(before), pickOf(draft), ok); }
          else await S.saveOrderSettings(id, op, before, draft, ok);
          before = JSON.parse(JSON.stringify(draft));
        }
        if (limit !== limit0) { await S.saveOrderLimit(id, op, limit0, limit, ok); limit0 = limit; }
        await A.read('config', true); Live.poke('orders'); readNext(); readDone(); told = ['Saved', 'accent'];
      } catch (e) { told = [err(e), 'destructive']; }
      saving = false; if (ctx.alive()) { sig.form = ''; paint(); }
    }

    function paintList() {
      const lim = new Map(((A.data.config.v && A.data.config.v.order_limits) || []).map(o => [o.id, o])), used = [...lim.values()].reduce((n, o) => n + didOf(o), 0), on = [...lim.values()].filter(o => A.running(o.id)), cap = on.some(o => o.limit === null) ? null : on.reduce((n, o) => n + num(o.limit), 0);
      const k = JSON.stringify([[...lim.values()], ALL.map(o => { const x = A.order(o); return x && [x.state, !!x.hold]; }), Live.state.orders.err]); if (k === sig.list) return; sig.list = k;
      const hd = el('div', 'od-sum'), w = el('span', 'od-mix'), bar = el('span', 'fr-bar'), i = el('b'); w.append(figure(el('span', 'fr-n'), lim.size ? n0(used) : '—'), small(cap ? 'of ' + n0(cap) + ' signed an hour' : 'signed in 1 h', 'hint')); hd.append(w); if (cap) { i.style.width = Math.min(100, used / cap * 100) + '%'; bar.append(i); hd.append(bar); }
      list.replaceChildren(hd, ...ALL.map(o => {
        const x = A.order(o), run = A.running(o), l = lim.get(o), r = door('od-o' + (o === id ? ' wr-on' : ''), NAME[o] + ' settings', () => window.Shell.go('#armada/settings/' + o)); if (o === id) r.setAttribute('aria-current', 'page');
        const [t, tone] = !x ? [Live.state.orders.err ? '—' : 'Reading', 'hint'] : x.hold ? ['Held', 'warning'] : !run ? ['Off', 'hint'] : idle(x) ? ['No target', 'hint'] : x.state === 'blocked' ? ['Blocked', 'warning'] : [l ? n0(didOf(l)) + (l.limit === null ? '' : ' of ' + n0(l.limit)) : 'On', 'hint'], left = kept.has(o) && o !== id;
        r.append(K.ic(ICON[o], 'md', run ? (WAR.includes(o) ? 'destructive' : 'accent') : 'hint'), K.L(K.up(NAME[o]), run ? '' : 'hint'), K.sp(), left ? small('Unsaved', 'accent') : small(t, tone)); r.children[1].classList.add('el'); return r;
      }));
    }

    function paintTop() {
      const o = A.order(id), run = A.running(id), rows = A.rows(), per = PER.includes(id), able = per ? rows.filter(r => A.can(id, r) !== false) : [], on = per ? able.filter(r => A.under(id, r)) : [], h = A.data.hours.v && A.data.hours.v.orders && A.data.hours.v.orders[id], x = limits();
      const k = JSON.stringify([o && [o.state, !!o.hold, o.blocked_by, o.blocked_detail, o.waits], on.length, rows.length, h, x, T.busy, T.asked, T.told, T.last && T.last.at, A.data.hours.err, !!A.data.hours.v, Live.state.orders.err]); if (k === sig.top) return; sig.top = k;
      const hd = el('div', 'od-hd'), w = el('span', 'fr-words'), nm = el('span', 'cm-mid el', K.up(NAME[id]));
      const words = !o ? (Live.state.orders.err ? 'Not read' : 'Reading') : o.hold ? 'Held by ' + low(o.hold.by || 'you') + (o.hold.at_ms ? ' ' + K.ago(o.hold.at_ms).toLowerCase() + ' ago' : '') : !run ? 'Off' : o.state === 'blocked' ? stuck(o) : per ? 'On for ' + n0(on.length) + ' of ' + n0(rows.length) : 'On for the whole account';
      const sub = face(words, o && (o.hold || (o.state === 'blocked' && !idle(o))) ? 'warning' : 'hint'); sub.classList.add('wr-two'); sub.title = words; w.append(nm, sub); hd.append(keyImage(id, run ? (per && rows.length ? on.length / rows.length : 1) : 0, run), w, K.sp());
      if (T.told) { const y = face(T.told, 'destructive'); y.classList.add('el'); y.title = T.told; hd.append(y); }
      if (WHERE[id]) hd.append(button('OPEN CLUSTER', 'secondary', () => window.Shell.go(WHERE[id])));
      const ask = T.asked && T.asked.key === 'switch', turn = () => change('switch', run ? cost(rows, (q, r) => q !== id && A.under(q, r)) : '', async () => { if (run) { await S.holdOrders([id]); return held({ words: 'Held', ids: [id] }); } await turnOn(id); return { words: 'On' }; }, () => { sig.top = ''; paint(); });
      if (o && !(WHERE[id] && !run && !o.hold)) { const y = button(T.busy ? 'CHANGING' : ask ? T.asked.cost : run ? 'HOLD' : o.hold ? 'RESUME' : 'TURN ON', ask ? 'destructive' : run ? 'secondary' : 'primary', turn); if (T.busy) K.disable(y, true); hd.append(y); }
      const day = el('div', 'od-bars'), foot = el('div', 'od-axis');
      if (h && Array.isArray(h.tried)) {
        const cap = x && x.limit, most = Math.max(1, ...h.tried, cap && cap < Math.max(1, ...h.tried) * 4 ? cap : 0), total = h.signed.reduce((n, v) => n + v, 0), bad = h.tried.reduce((n, v) => n + v, 0) - total;
        h.tried.forEach((v, i) => { const q = el('i'), g = el('b'), f = el('u'); g.style.height = Math.round(h.signed[i] / most * 100) + '%'; f.style.height = Math.round((v - h.signed[i]) / most * 100) + '%'; if (h.signed[i]) q.append(g); if (v > h.signed[i]) q.append(f); q.title = (i === 23 ? 'This hour' : (23 - i) + ' h ago') + ': ' + n0(h.signed[i]) + ' signed' + (v > h.signed[i] ? ', ' + n0(v - h.signed[i]) + ' failed' : ''); day.append(q); });
        if (cap && cap <= most) { const l = el('s'); l.style.bottom = (cap / most * 100) + '%'; l.title = 'Limit ' + n0(cap) + ' an hour'; day.append(l); }
        day.setAttribute('role', 'img'); day.setAttribute('aria-label', n0(total) + ' signed in 24 hours');
        foot.append(small('24 h ago', 'hint'), K.sp(), small(n0(total) + ' signed' + (cap && cap > most ? ', never near the limit' : '')), ...(bad ? [small(n0(bad) + ' failed', 'warning')] : []), K.sp(), small('Now', 'hint'));
      } else foot.append(small(A.data.hours.v ? 'Nothing signed in 24 hours' : A.data.hours.err ? 'Its last day was not read' : 'Reading its last day', 'hint'));
      top.replaceChildren(hd, day, foot);
    }

    function paintForm() {
      if (form.contains(document.activeElement) && document.activeElement.tagName === 'INPUT' && document.activeElement.type !== 'checkbox' && !saving && sig.form) return foot();
      const k = JSON.stringify([before, limit0, saving, told, A.data.config.err, !!loops()]); if (k === sig.form) return foot(); sig.form = k;
      if (!loops()) { form.replaceChildren(A.data.config.err ? A.failed('config') : K.loading('READING SETTINGS')); return; }
      const kids = [], row = (words, ctl, unit) => { const r = el('div', 'od-set'); r.append(face(words), K.sp(), ...[].concat(ctl), ...(unit ? [small(unit, 'hint')] : [])); kids.push(r); return r; };
      const seg = (opts, v, set) => { const g = el('span', 'od-seg'); g.setAttribute('role', 'radiogroup'); for (const [val, t] of opts) { const y = door('od-sg' + (val === v ? ' wr-on' : ''), t, () => set(val)); y.setAttribute('role', 'radio'); y.setAttribute('aria-checked', String(val === v)); y.append(K.L(t)); g.append(y); } return g; };
      const redraw = () => { sig.form = ''; told = null; paintForm(); };
      for (const [f, kind, words, least, most, unit] of spec) {
        if (kind === 'on') { const c = K.chk('', draft[f] === true, v => { draft[f] = v; foot(); }); c.querySelector('input').setAttribute('aria-label', words); row(words, c); }
        else if (kind === 'step') row(words, K.step(draft[f], words, v => { draft[f] = v; foot(); }, least, most === null ? undefined : most), unit);
        else if (kind === 'pick') row(words, seg(least, draft[f], v => { draft[f] = v; redraw(); }));
        else if (kind === 'posture') row(words, seg((A.data.config.v.raid_postures || []).map(p => [p.posture, K.up(p.posture)]), draft[f], v => { draft[f] = v; const p = A.data.config.v.raid_postures.find(q => q.posture === v); for (const q of ['min_ore', 'min_score', 'give_up_after_mins']) if (p && Number.isFinite(p[q])) draft[q] = p[q]; redraw(); }));
        else if (kind === 'guilds') {
          const ids = Array.isArray(draft[f]) ? draft[f] : [], g = el('span', 'od-guilds'), box = K.input('Guild id to hunt', '0-5', '', () => {}), field = box.querySelector('input'); P.learn(ids, () => { if (ctx.alive()) { sig.form = ''; paintForm(); } });
          for (const gid of ids) { const y = door('od-gd', 'Stop hunting ' + P.nameOf(gid), () => { draft[f] = ids.filter(q => q !== gid); redraw(); }); y.append(small(P.nameOf(gid)), K.ic('close', 'sm', 'hint')); g.append(y); }
          const add = button('ADD', 'secondary', () => { const v = field.value.trim(); if (!/^0-\d{1,9}$/.test(v)) { told = ['A guild id looks like 0-5', 'warning']; return foot(); } if (!ids.includes(v)) draft[f] = ids.concat(v); redraw(); });
          field.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); add.click(); } }); row(words, [g, box, add]);
        }
      }
      if (limits()) {
        const none = limit === null, n = button('NO LIMIT', none ? 'primary' : 'secondary', () => { limit = none ? (limit0 === null ? 60 : limit0) : null; redraw(); }); n.setAttribute('aria-pressed', String(none));
        row('Signatures an hour', none ? [n] : [n, K.step(limit, 'Signatures an hour', v => { limit = v; foot(); }, 0, 4294967295)]);
      }
      if (id === 'rebuild_losses' || id === 'damage_control' || WHERE[id]) kids.push(el('span'));
      const doors = el('div', 'od-doors'), dr = (t, h) => { const y = door('wr-door', low(t), () => window.Shell.go(h)); y.append(K.L(t, 'accent')); doors.append(y); };
      if (['raid', 'patrol', 'defend', 'response'].includes(id)) dr('DOCTRINE', '#armada/orders/doctrine'); if (id === 'defend') dr('WHO GUARDS WHOM', '#armada/orders/guards'); if (WAR.includes(id)) dr('TARGETS', '#war/targets'); if (id === 'replicate') dr('SHARES', '#armada/behaviours/more'); if (id === 'infuse') dr('ENERGY', '#energy');
      if (PER.includes(id)) { const y = door('wr-door', 'Show who has it', () => { A.choose({ ids: new Set(A.rows().filter(r => A.can(id, r) !== false && A.under(id, r)).map(r => r.player_id)), label: NAME[id] + ' Order' }); window.Shell.go('#armada/field'); }); y.append(K.L('WHO HAS IT', 'accent')); doors.append(y); }
      if (id === 'sweep') { const s = K.col(), y = door('wr-door', 'Sweep now', async () => { window.ConsoleArmada.sweepNow(ctx, await me(), s); }); y.append(K.L('SWEEP NOW', 'accent')); doors.append(y, s); }
      const f = el('div', 'od-foot'); f.append(doors, K.sp()); f.dataset.foot = '1'; kids.push(K.sp(), f);
      const at = form.scrollTop; form.replaceChildren(...kids); form.scrollTop = at; foot();
    }
    function foot() {
      const f = form.querySelector('[data-foot]'); if (!f) return;
      while (f.children.length > 2) f.lastChild.remove();
      const n = dirty(); if (n && told && told[1] === 'accent') told = null;
      if (told) { const x = face(told[0], told[1]); x.classList.add('el'); x.title = told[0]; f.append(x); }
      if (n) { f.append(button('CLEAR', 'secondary', () => { draft = JSON.parse(JSON.stringify(before)); limit = limit0; told = null; sig.form = ''; paintForm(); }), button(saving ? 'SAVING' : sure && risky() ? risky() : 'SAVE ' + many(n, 'CHANGE').toUpperCase(), sure && risky() ? 'destructive' : 'primary', save)); if (saving) for (const x of [...f.children].slice(2)) if (x.tagName === 'A') K.disable(x, true); }
    }

    /* What it did, latest first: under its settings where there is room, else a tab at the side. */
    const roomy = () => document.documentElement.dataset.tall === 'full' && spec.length < 7;
    function did(n) {
      const lines = done.v ? done.v.lines.flatMap(l => (l.lines || [l])).slice(0, n) : [];
      if (!lines.length) { const x = small(done.v ? 'Nothing yet' : done.err ? 'Not read' : 'Reading', 'hint'), p = el('div', 'od-line'); p.append(x); return [p]; }
      return lines.map(l => { const r = el('div', 'od-line'), w = window.ConsoleArmada.say(l.words, l.severity === 'important' ? 'warning' : '', (done.v && done.v.names) || {}); w.classList.add('wr-two'); r.append(w, small(l.t_ms ? K.ago(l.t_ms).toLowerCase() : '', 'hint')); return r; });
    }
    function paintSide() {
      const v = ahead.v, tip = v && num(v.height), per = window.StructsUnits.blockSecs(), k = JSON.stringify([mem.side, A.rows().length > 0, roomy(), v, ahead.err, done.err, done.v && done.v.lines.length, Math.floor(Date.now() / 20000)]); if (k === sig.side) return; sig.side = k;
      const nav = el('div', 'wr-nav'), tab = (i, t) => { const x = door('wr-f' + (mem.side === i ? ' wr-on' : ''), low(t), () => { mem.side = i; sig.side = ''; paintSide(); }); x.setAttribute('aria-pressed', String(mem.side === i)); x.append(K.L(t)); return x; }; nav.append(tab('next', 'NEXT'), ...(roomy() ? [] : [tab('done', 'DONE')]));
      const ch = door('wr-f', 'Changes to ' + NAME[id], () => window.Shell.go('#armada/orders/revisions/' + id)); ch.append(K.L('CHANGES')); nav.append(ch);
      const kids = [nav], body = el('div', 'od-side'); kids.push(body);
      log.hidden = !roomy(); if (roomy()) { const h = el('div', 'od-out'); h.append(K.L('DONE', 'hint')); log.replaceChildren(h, ...did(12)); }
      if (mem.side === 'done' && !roomy()) body.append(...did(14));
      else if (!v) body.append(small(ahead.err ? 'What comes next was not read' : 'Reading', 'hint'));
      else {
        const n = v.next, big = el('span', 'cm-mid'), hd = el('div', 'od-sum'), quiet = !n;
        if (!v.on) hd.append(K.L('NOTHING WHILE IT IS OFF', 'hint'));
        else if (quiet) hd.append(K.L(['defend', 'response'].includes(id) ? 'ACTS WHEN WE ARE ATTACKED' : 'NOTHING LISTED', 'hint'));
        else { figure(big, n0(id === 'harvest' || n.in_hour === undefined ? n.n : n.in_hour)); const w3 = small(id === 'harvest' ? (n.n === 1 ? 'step' : 'steps') + ' left today' + (num(n.now) ? ', ' + n0(n.now) + ' under way' : '') + (num(n.in_hour) ? n.in_hour >= n.n ? ', all in the next hour' : ', about ' + n0(n.in_hour) + ' in the next hour' : '') : n.in_hour !== undefined ? 'proofs ripen in the hour, ' + n0(n.now) + ' ready now' : id === 'raid' || id === 'patrol' ? 'targets pass now' : id === 'sweep' ? 'have Alpha to send' : id === 'rebuild_losses' ? 'Command Ships to rebuild' : 'waiting', 'hint'); w3.classList.add('wr-two'); hd.append(big, w3); }
        if (v.on && v.next_look_ms) { const s = (v.next_look_ms - Date.now()) / 1000; hd.append(small(s > 5 ? 'Looks again in ' + wait(s) : 'Looking now', 'hint')); }
        body.append(hd);
        const rows = v.on && n ? (n.rows || []).slice(0, 6) : [], mine = new Map(A.rows().map(r => [r.player_id, r]));
        P.learn(rows.map(r => r.target).filter(Boolean), () => { if (ctx.alive()) { sig.side = ''; paintSide(); } });
        for (const r of rows) {
          const who = r.target || r.who, x = door('od-nx', NAME[id] + ', ' + P.nameOf(who), () => (r.planet && WAR.includes(id) ? window.Shell.go('#war/targets/' + r.planet) : window.Shell.open(who))), w = el('span', 'fr-words'), nm = K.L(K.up(r.name || (mine.get(who) || {}).name || P.nameOf(who))); nm.classList.add('el');
          const s = r.height && tip ? (r.height - tip) * per - (Date.now() - ahead.at) / 1000 : null, turn = id === 'harvest' ? (z => (z && z.at !== null ? ', step ' + (z.at + 1) + ' of ' + z.of : ''))(Live.pure.run(mine.get(who), r.what)) : '', w2 = face(r.what === 'raid' ? K.places.name(r.planet) || 'Unnamed planet' : (DOES[r.what] || low(r.what)) + turn, 'hint'); w2.classList.add('el'); w.append(nm, w2);
          x.append(K.pp(P.faceOf(who), 32), w, K.sp(), small(r.what === 'raid' ? ore(num(r.ore)) + ' ore' : r.what === 'sweep' ? K.alpha ? K.alpha((num(r.ualpha) || 0) / 1e6).textContent : '' : turn || s === null ? '' : wait(s), s !== null && s <= 0 ? 'accent' : '')); body.append(x);
        }
        if (v.on && missed.length) {
          const h3 = el('div', 'od-out'); h3.append(K.L('SCORE TOO LOW', 'hint')); body.append(h3); P.learn(missed.map(r => r.player), () => { if (ctx.alive()) { sig.side = ''; paintSide(); } });
          for (const r of missed) { const x = door('od-nx', 'Open ' + (r.name || r.player) + ' in Targets', () => window.Shell.go('#war/targets/' + r.planet)), w = el('span', 'fr-words'), nm = K.L(K.up(r.name || P.nameOf(r.player))); nm.classList.add('el'); w.append(nm, face(ore(num(r.stored_ore)) + ', scores ' + r.score + oddsOf(r.planet), 'hint')); x.append(K.pp(P.faceOf(r.player), 32), w); body.append(x); }
        }
        if (Array.isArray(v.out)) {
          /* No rig is only a fault where the behaviour builds one. */
          const by = new Map(A.rows().map(r => [r.player_id, r])), never = w => by.has(w) && A.digs(by.get(w)) === false, sorted = [], put = (key, who) => { if (!who.length) return; const h = sorted.find(o => o.key === key); if (h) { h.who = h.who.concat(who); h.n = h.who.length; } else sorted.push({ key, who, n: who.length }); };
          for (const o of v.out) { if (o.key !== 'no_rig' || !Array.isArray(o.who)) put(o.key, o.who || []); else { put('no_rig', o.who.filter(w => !never(w))); put('behaviour', o.who.filter(never)); } }
          const O = sorted.sort((x, y) => ['behaviour', 'off'].includes(x.key) - ['behaviour', 'off'].includes(y.key) || y.n - x.n), total = O.reduce((q, o) => q + o.n, 0); const h2 = el('div', 'od-out'); h2.append(K.L('LEFT OUT', 'hint'), K.sp(), small(n0(total) + ' of ' + n0(v.players), 'hint')); body.append(h2);
          for (const o of O.slice(0, 5)) { const x = door('od-why', WHY[o.key] + ', ' + n0(o.n), () => { A.choose({ ids: new Set(o.who || []), label: WHY[o.key] || low(o.key) }); window.Shell.go('#armada/field'); }); x.append(face(WHY[o.key] || low(o.key), o.key === 'behaviour' || o.key === 'off' ? 'hint' : ''), K.sp(), K.L(n0(o.n), o.key === 'behaviour' || o.key === 'off' ? 'hint' : 'warning')); body.append(x); }
          if (!O.length) body.append(small('Nobody', 'hint'));
        }
        if (ahead.err) body.append(small('Last read ' + K.ago(ahead.at).toLowerCase() + ' ago', 'warning'));
      }
      side.replaceChildren(...kids);
    }
    function paint() { if (!ctx.alive()) return; take(); paintList(); paintTop(); paintForm(); paintSide(); }
    A.follow(ctx, ['players', 'profiles', 'hours', 'config', 'pace'], paint);
  }

  A.orders = orders; A.settings = settings; A.sets = SETS; A.setOf = setOf; A.cost = cost; A.me = me; A.button = button;
})();
