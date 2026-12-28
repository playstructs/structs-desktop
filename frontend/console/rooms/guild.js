/* Structs Desktop — Guild: the fight with other guilds, the people in yours, who may do what, its bank, its Fleet Depot,
 * the guilds you run, and joining one.
 *
 *   #guild/rivalry[/<0-N>]                      us against one guild, day by day, and the rallies to answer
 *   #guild/members[/<0-N>][/invite|admit|ranks|rank|station/<4-N>]     rooms/members.js
 *   #guild/rights[/<0-N>][/<object>]            rooms/rights.js
 *   #guild/bank[/<0-N>][/<act>]                 rooms/bank.js
 *   #guild/depot[/<0-N>][/<act>]                rooms/depot.js
 *   #guild/run[/<0-N>/<panel>|/found]           rooms/run.js
 *   #guild/join[/<0-N>|/code]                   rooms/run.js
 *   #guild/command/rally|plan|priority|hangar · #guild/diplomacy   rooms/guild-kept.js
 *
 * window.ConsoleGuild is what the seven share. Everything that signs is rooms/guild-acts.js.
 */
(function () {
  'use strict';
  const K = window.Kit, S = window.ConsoleServices, Shell = window.Shell, Paint = window.ConsolePaint, P = window.ConsoleParts, X = window.ConsoleEnergy, A = window.GuildActs;
  const { chunk, scr, panel, door, figure } = P, { n0, clamp, small, face, many, low, lap, go, at, button, cut, num, facts } = X, el = K.el, up = K.up;
  const ore = v => (num(v) === null ? '—' : window.StructsUnits.fmtScale(v, 'ore'));
  const GID = /^0-\d{1,9}$/, PID = /^1-\d{1,9}$/, DAY = 86400000;

  /* ── One guild's readings, kept while its rooms are open. null: the guild you serve in. ── */
  const held = new Map();
  function of(gid) {
    const key = gid || 'mine'; let r = held.get(key); if (r) return r;
    const id = async () => { if (!r.data.over.v) await r.get('over'); if (!r.data.over.v) throw Error(r.data.over.err || 'Guild not read.'); return r.data.over.v.guild_id; };
    r = P.reader({
      over: [() => A.readGuild(gid || null), 60000],
      members: [async () => { const g = await id(), v = await S.guildMembers(g); if (!v || v.guild_id !== g || !Array.isArray(v.members)) throw Error('Guild roster could not be verified.'); A.owners(v); return v; }, 60000],
      cmd: [async () => S.guildCommand(await id()), 20000],
      waiting: [async () => S.guildMembership(await id()), 60000],
      stations: [() => S.gridStations(), 60000],
      stores: [() => S.transferStores(), 60000],
      banks: [async () => { const v = await S.guildBanks(); for (const b of (v && v.banks) || []) A.learn(b.guild_id, b.name, true); return v; }, 60000],
      history: [async () => S.guildBankHistory(await id()), 120000],
      holders: [async () => S.tokenHolders(await id()), 120000],
      inventory: [async () => { await id(); return S.transferInventory(r.data.over.v.operator || A.meOf(r.data.over.v)); }, 60000],
      fund: [async () => S.previewTransfer('fund', { guild: await id(), ualpha: 0 }), 60000],
      access: [async () => S.access(await id()), 60000],
      invites: [async () => S.invites(await id()), 60000],
    });
    held.set(key, r); return r;
  }
  window.addEventListener('sx-guilds-changed', () => held.clear());
  /* Readings that belong to no one guild. */
  const all = P.reader({
    war: [() => S.guildDiplomacy(undefined, '14d'), 60000],
    held: [() => S.heldGuilds(), 60000],
    banks: [async () => { const v = await S.guildBanks(); for (const b of (v && v.banks) || []) A.learn(b.guild_id, b.name, true); return v; }, 60000],
    stores: [() => S.transferStores(), 60000],
    people: [() => S.guildPeople(), 600000],
  });

  const missing = (r, names, paint) => {
    const bad = names.map(n => r.data[n].err).find(Boolean), x = el('div', 'eg-none'); x.append(K.L(bad ? 'NOT READ' : 'READING', bad ? 'warning' : 'hint'));
    if (bad) x.append(small(bad, 'hint'), button('TRY AGAIN', 'secondary', () => { for (const n of names) r.get(n, true); paint(); })); return x;
  };
  const guildless = r => /not in a guild|no guild/i.test(String(r.data.over.err || ''));
  /* Nobody's guild: every one of these rooms says the same thing and has the same two ways on. */
  const homeless = () => { const x = el('div', 'eg-none'); x.append(K.L('NO GUILD'), small('You are not in a guild', 'hint'), button('JOIN A GUILD', 'primary', go('#guild/join')), button('FOUND ONE', 'secondary', go('#guild/run/found'))); return x; };
  const gname = id => up(A.gname(id) || id);
  const title = id => A.gname(id) || id;
  function badge(id, size) { const b = el('span', 'gl-mark'); if (size) b.style.width = b.style.height = size + 'px'; b.append(K.ic('guild', size > 30 ? 'md' : 'sm', 'text-hint')); setTimeout(() => A.mark(id, b), 0); return b; }
  const pface = (id, size) => { const m = K.pp(P.faceOf(id), size || 28); m.classList.add('gl-face'); return m; };

  /* ── The guild on show, and the way to another of yours ── */
  function switcher(R, g) {
    const many_ = g.held && g.held.size, n = up(A.gname(g.guild_id) || g.guild_id), box = many_ ? at(door('gl-switch', 'Guild: ' + n + '. Switch guild', () => A.guildPanel(R, g, box)), 'switch') : el('span', 'gl-switch');
    if (many_) { box.setAttribute('aria-haspopup', 'dialog'); box.setAttribute('aria-expanded', 'false'); }
    const role = A.ownsIt(g) ? 'You own it' : g.me && g.me.member ? 'Rank ' + (g.me.rank === null || g.me.rank === undefined ? '—' : g.me.rank) : 'Not a member', waits = many_ ? [...A.waiting()].filter(([id]) => id !== g.guild_id && g.held.has(id)).length : 0;
    const w = el('span', 'fr-words'); w.append(cut(K.L(n)), cut(small(g.founder ? 'Signs as ' + (g.founder.label || g.founder.id) : role, 'hint')));
    box.append(badge(g.guild_id, 28), w); if (waits) box.append(K.B(n0(waits), 'warning')); if (many_) box.append(K.ic('chevron-down', 'sm', 'text-hint'));
    return box;
  }
  /* A form of the acts file, drawn into a box of this room. `again` is what an act that landed reads anew. */
  function embed(ctx, box, draw, again) {
    const c = Object.assign({}, ctx, { host: box, load: ctx.loadInto(box), refresh: again || (() => ctx.refresh()) });
    box.replaceChildren(); box.classList.add('ga-in');
    const out = draw(c); if (out && out.nodeType) box.append(out);
    return c;
  }
  /* A table of rows that open: cols [[word, width, end?]], each row { key, cells, act, on, label, cls }. */
  function table(cols, rows, o) {
    const t = cols.map(c => c[1]).join(' '), out = [], h = el('div', 'gl-tr gl-th'); h.style.gridTemplateColumns = t;
    for (const [w, , end] of cols) h.append(small(w, 'hint', end)); [...h.children].forEach((c, i) => { if (cols[i][2]) c.classList.add('gl-end'); });
    if (!(o && o.bare)) out.push(h);
    for (const r of rows) {
      const x = r.act ? door('gl-tr' + (r.on ? ' wr-on' : '') + (r.cls ? ' ' + r.cls : ''), r.label || null, r.act) : el('div', 'gl-tr' + (r.on ? ' wr-on' : '') + (r.cls ? ' ' + r.cls : ''));
      x.style.gridTemplateColumns = t; if (r.key) x.dataset.at = r.key;
      r.cells.forEach((c, i) => { const n = c && c.nodeType ? c : small(c === null || c === undefined || c === '' ? '—' : String(c)); if (cols[i][2]) n.classList.add('gl-end'); x.append(n); });
      out.push(x);
    }
    return out;
  }
  const seg = (list, on, pick, key) => { const s = el('span', 'od-seg'); for (const [id, w] of list) { const y = id === on, x = at(door('od-sg' + (y ? ' wr-on' : ''), w, () => pick(id)), (key || 'seg') + id); x.setAttribute('aria-pressed', String(y)); x.append(small(w)); s.append(x); } return s; };
  const headline = (text, end) => { const h = el('div', 'sui-screen-info fr-hd'); h.append(cut(el('span', '', text)), K.sp(), ...(end ? [end.nodeType ? end : small(end, 'hint')] : [])); return h; };
  /* One way on: an icon, what it is, and how it stands. */
  function way(key, icon, title, state, act, off, tone) {
    const a = at(door('eg-set', title + (state ? ', ' + state : ''), act), key), w = el('span', 'fr-words'); w.append(K.L(title), ...(state ? [cut(small(state, tone || 'hint'))] : [])); a.append(K.ic(icon, 'md', off ? 'text-hint' : 'accent-primary'), w);
    if (off) { K.disable(a, true); a.title = state || ''; } return a;
  }

  /* ── Rivalry ───────────────────────────────────────────────────────────────────────────────────────────────── */
  const riv = { id: null, one: new Map() };
  const rival = id => { let r = riv.one.get(id); if (!r) { r = P.reader({ days: [() => S.guildDiplomacy(id, '14d'), 60000] }); riv.one.set(id, r); } return r; };
  /* Fourteen days between us and one guild: ore each way, ships each way, hours of building each way. */
  function daysOf(v) {
    const from = num(v && v.from_ms), g = v && v.guilds && v.guilds[0], s = (g && g.series) || {}, out = Array.from({ length: 14 }, (_, i) => ({ t: from + i * DAY, up: 0, dn: 0, k: 0, l: 0 }));
    (v && v.bins ? v.bins : []).forEach((b, i) => { const d = out[Math.floor((b - from) / DAY)]; if (!d) return; for (const [k, n] of [['up', 'ore_taken'], ['dn', 'ore_lost'], ['k', 'hulls_killed'], ['l', 'hulls_lost']]) d[k] += num((s[n] || [])[i]) || 0; });
    return out;
  }
  /* Who did it, on each side, from the record's own marks. */
  function sides(g, me) {
    const us = new Map(), them = new Map(), of_ = (m, id, name) => { if (!id) return {}; let x = m.get(id); if (!x) m.set(id, x = { id, name: name || id, won: 0, lost: 0, ships: 0, off: 0 }); return x; };
    for (const m of (g && g.marks) || []) {
      const o = of_(us, m.ours, m.ours_name), t = of_(them, m.theirs, m.theirs_name), n = m.count || 1;
      /* A raid is won by who landed it or beat it off; `destroyed` and `lost` are ships, theirs and ours. */
      if ((m.kind === 'landed' && m.side !== 'on') || m.kind === 'repelled') { o.won += n; t.lost += n; } else if (m.kind === 'landed' || m.kind === 'defeated') { o.lost += n; t.won += n; } else if (m.kind === 'lost') { t.ships += n; o.off += n; } else if (m.kind === 'destroyed') { if (m.side === 'by') { o.ships += n; t.off += n; } else { t.ships += n; o.off += n; } }
    }
    const rank = m => [...m.values()].sort((a, b) => (b.id === me) - (a.id === me) || b.won - a.won || b.ships - a.ships || b.lost - a.lost);
    return { us: rank(us), them: rank(them) };
  }
  function drawDays(x, w, h, days, us, them) {
    const top = Math.max(1, ...days.map(d => Math.max(d.up, d.dn))), mid = Math.round((h - 16) / 2), step = w / days.length, bw = Math.max(6, Math.min(34, Math.floor(step * .56))), z = v => (v ? Math.max(2, Math.round(v / top * (mid - 16))) : 0);
    x.font = '8px DirectiveZero'; x.textBaseline = 'top'; x.fillStyle = Paint.colour('border-strong'); x.fillRect(0, mid, w, 1);
    days.forEach((d, i) => {
      const px = Math.round(i * step + (step - bw) / 2), a = z(d.up), b = z(d.dn);
      x.fillStyle = Paint.colour('accent-primary'); x.fillRect(px, mid - a, bw, a); x.fillStyle = Paint.colour('accent-destructive'); x.fillRect(px, mid + 1, bw, b);
      const lab = (v, y) => { const t = ore(v), m = x.measureText(t).width; if (m <= step + 6) x.fillText(t, Math.round(px + bw / 2 - m / 2), y); };
      x.fillStyle = Paint.colour('text-body'); if (d.up) lab(d.up, mid - a - 11); if (d.dn) lab(d.dn, mid + b + 4);
      if (i % 2 === 1 || step > 60) { const t = new Date(d.t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); x.fillStyle = Paint.colour('text-hint'); const m = x.measureText(t).width; x.fillText(t, clamp(Math.round(px + bw / 2 - m / 2), 0, w - m), h - 9); }
    });
    /* The days before the record began say so once. */
    const none = days.filter(d => d.none).length;
    if (none) { x.fillStyle = Paint.colour('text-hint'); const m = x.measureText('Not kept').width; x.fillText('Not kept', Math.max(0, Math.round(none * step / 2 - m / 2)), mid - 12); }
    if (!days.some(d => d.up || d.dn)) { x.fillStyle = Paint.colour('text-hint'); const t = 'No ore has moved between us in 14 days'; x.fillText(t, Math.round((w - x.measureText(t).width) / 2), mid - 14); }
  }
  function rivalry(ctx, rest) {
    if (GID.test(rest[0] || '')) riv.id = rest[0];
    const r = of(null), left = chunk('eg-mainc', true), right = chunk('gl-side'), top = scr('gl-vs'), chart = scr('gl-days'), tabs = el('div', 'gl-two'), U = scr('gl-list'), T = scr('gl-list'), calls = scr('gl-calls'), others = scr('gl-list'), root = el('div', 'cm ar eg gl');
    tabs.append(U, T); left.append(top, chart, tabs); right.append(calls, others); root.append(panel('ar-main', left, right)); ctx.host.append(root);
    const cv = el('canvas', 'gl-cv'); chart.append(headline('ORE EACH DAY', small('Up: we took. Down: they took', 'hint')), cv); cv.setAttribute('role', 'img');
    let days = [], sig = {};
    const stage = Paint.stage(cv, (x, w, h) => { if (days.length) drawDays(x, w, h, days); });
    ctx.refresh = X.after(ctx, [], () => { r.get('cmd', true); r.get('members', true); all.get('war', true); });
    const rows = () => { const w = all.data.war.v ? A.warRows(all.data.war.v) : null; if (!w) return null; const me = r.data.over.v && r.data.over.v.guild_id; w.list = w.rows.filter(x => x.id !== me).sort((a, b) => (b.st === 'rival') - (a.st === 'rival') || A.oreOf(b) - A.oreOf(a) || b.last - a.last); return w; };
    function paint() {
      if (!ctx.alive()) return;
      const g = r.data.over.v, w = rows();
      if (!g || !w) { const x = guildless(r) ? homeless() : missing(!g ? r : all, [!g ? 'over' : 'war'], paint); if (sig.none !== x.textContent) { sig = { none: x.textContent }; top.replaceChildren(x); for (const n of [chart, tabs, right]) n.hidden = true; } return; }
      if (sig.none) { sig = {}; for (const n of [chart, tabs, right]) n.hidden = false; }
      const id = w.rows.some(x => x.id === riv.id) ? riv.id : (w.list[0] || {}).id || null, foe = w.rows.find(x => x.id === id) || null, one = id ? rival(id) : null, v = one && one.data.days.v, t = foe && foe.t;
      if (one && !v && !one.data.days.err) one.get('days').then(paint);
      const k = [all.data.war.at, r.data.over.at, id, v && one.data.days.at, one && one.data.days.err, lap()].join('|');
      if (k !== sig.top) {
        sig.top = k; const took = t ? num(t.ore_taken_g) || 0 : 0, lost = t ? num(t.ore_lost_g) || 0 : 0, net = took - lost, hrs = b => A.hoursOf(b, all.data.war.v.block_ms), e = (t && t.erased_blocks) || {};
        const mine = el('div', 'gl-us'), his = foe ? at(door('gl-them', gname(id) + ', its page', () => ctx.obj ? ctx.obj.open(id) : Shell.open(id)), 'foe') : el('div', 'gl-them'), side = (gid, sub, tone) => { const x = el('span', 'fr-words'); const n = face(gname(gid), tone, !lap() && gname(gid).length > 12 ? 'fr-n' : 'cm-mid'); n.title = gname(gid); x.append(lap() || gname(gid).length > 12 ? n : cut(n), lap() ? '' : small(sub, 'hint')); return x; };
        mine.append(badge(g.guild_id, 48), side(g.guild_id, g.member_count === null || g.member_count === undefined ? 'Your guild' : many(g.member_count, 'member'), 'primary'));
        if (foe) his.append(side(id, { rival: 'Rival', ally: 'Ally', partner: 'Partner', none: 'Neutral' }[foe.st] || 'Neutral', 'destructive'), badge(id, 48)); else his.append(small('Nobody has fought us in 14 days', 'hint'));
        const m = el('div', 'gl-net'), bar = el('span', 'gl-split'), b = el('b'); if (took + lost) b.style.width = Math.round(100 * took / (took + lost)) + '%'; else bar.classList.add('gl-even'); bar.append(b);
        m.append(figure(el('span', 'cm-big ' + (net < 0 ? 'sui-text-destructive' : 'sui-text-primary')), (net > 0 ? '+' : net < 0 ? '−' : '') + ore(Math.abs(net))), small('ore in 14 days', 'hint'), bar);
        const f = facts([[ore(took), 'we took', took ? 'primary' : null], [n0((t && t.hulls_killed) || 0), 'their ships destroyed'], [n0(hrs(e.dealt) || 0) + ' h', 'of building we undid'], [ore(lost), 'they took', lost ? 'destructive' : null], [n0((t && t.hulls_lost) || 0), 'our ships destroyed'], [n0(hrs(e.by_fire) || 0) + ' h', 'of building they undid']]);
        const line = el('div', 'gl-line'); line.append(mine, m, his); top.replaceChildren(line, f);
        days = v ? daysOf(v) : []; const since = v && num(v.record_from_ms); for (const d of days) d.none = since !== null && d.t + DAY <= since; stage.draw(); cv.setAttribute('aria-label', days.filter(d => d.up || d.dn).map(d => new Date(d.t).toDateString() + ': took ' + ore(d.up) + ', lost ' + ore(d.dn)).join('. ') || 'No ore has moved');
        const q = v ? sides(v.guilds && v.guilds[0], A.meOf(g)) : null, wait = one && one.data.days.err ? K.failed(one.data.days.err) : K.empty(id ? 'READING' : 'NOBODY YET');
        const list = (box, title, people, words) => { box.replaceChildren(headline(title, people ? n0(people.length) : null)); const body = el('div', 'jb-body gl-body'); if (!people) body.append(wait); else if (!people.length) body.append(K.empty('NOBODY NAMED IN 14 DAYS')); else body.append(...table([['Player', 'minmax(0,1fr)'], ...words.map(x => [x[0], '30px', 1])], people.slice(0, 60).map(p => { const n = el('span', 'gl-who'); n.append(pface(p.id, 24), cut(K.L(up(Shell.named(p.name, p.id)), p.id === A.meOf(g) ? 'primary' : null))); return { key: 'p' + p.id, label: p.name, act: () => (ctx.obj ? ctx.obj.open(p.id) : Shell.open(p.id)), cls: p.id === A.meOf(g) ? 'gl-you' : '', cells: [n, ...words.map(x => (p[x[1]] ? small(n0(p[x[1]]), x[2]) : small('0', 'hint')))] }; }))); box.append(body); };
        list(U, gname(g.guild_id), q && q.us, [['Won', 'won', 'primary'], ['Lost', 'lost', 'destructive'], ['Kills', 'ships']]);
        list(T, id ? gname(id) : 'THEM', q && q.them, [['Won', 'won', 'destructive'], ['Lost', 'lost', 'primary'], ['Kills', 'ships']]);
        if (q) P.learn([...q.us, ...q.them].slice(0, 40).map(p => p.id), () => { sig.top = ''; if (ctx.alive()) paint(); });
        others.replaceChildren(headline('OTHER GUILDS', n0(w.list.length)));
        const body = el('div', 'jb-body gl-body'), big = Math.max(1, ...w.list.map(A.oreOf));
        body.append(...(w.list.length ? w.list.map(x => { const n = (num(x.t && x.t.ore_taken_g) || 0) - (num(x.t && x.t.ore_lost_g) || 0), a = at(door('gl-guild' + (x.id === id ? ' wr-on' : ''), gname(x.id), () => { riv.id = x.id; try { history.replaceState(history.state, '', '#guild/rivalry/' + x.id); } catch (e) { /* the address stays */ } sig.top = ''; paint(); }), 'g' + x.id), br = el('span', 'fr-bar'), i = el('b'), l = el('span', 'gl-row');
          i.style.width = Math.round(100 * A.oreOf(x) / big) + '%'; if (n < 0) i.classList.add('fr-red'); br.append(i); l.append(cut(K.L(gname(x.id))), K.sp(), small({ rival: 'Rival', ally: 'Ally', partner: 'Partner' }[x.st] || '', x.st === 'rival' ? 'destructive' : 'primary'), small((n > 0 ? '+' : n < 0 ? '−' : '') + ore(Math.abs(n)), n < 0 ? 'destructive' : n > 0 ? 'primary' : 'hint')); a.append(l, br); return a; }) : [K.empty('NOBODY HAS FOUGHT US')]));
        const f2 = el('div', 'eg-add gl-adds'); f2.append(...(foe ? [at(button({ none: 'NAME A RIVAL', rival: 'CHANGE STANCE' }[foe.st] || 'CHANGE STANCE', 'secondary', () => stance(foe)), 'stance')] : []), at(button('COMPARE ALL', 'secondary', go('#guild/diplomacy')), 'compare')); others.append(body, f2);
      }
      const c = r.data.cmd.v, mem = r.data.members.v, k2 = [r.data.cmd.at, r.data.members.at, lap()].join('|');
      if (k2 !== sig.calls) { sig.calls = k2; X.swap(calls, ...rallies(ctx, g, c, mem, r, paint)); }
    }
    const stance = foe => A.stanceTicket(ctx, { id: foe.id, stance: foe.st }, gname(foe.id));
    r.follow(ctx, ['over', 'cmd', 'members'], paint); all.follow(ctx, ['war'], paint); ctx.cleanup(() => stage.stop());
  }
  /* What the guild is asked for now: calls to answer, members raided with nobody called yet, and the two standing plans. */
  function rallies(ctx, g, c, mem, r, paint) {
    const out = [], body = el('div', 'jb-body gl-body'), d = { g, cmd: c, roster: mem, nm: A.names(mem) };
    const open = c ? (c.rallies || []).filter(x => !x.closed) : [], hit = mem && c ? A.attacked(d).filter(m => !A.coveredBy(d, m)) : [];
    out.push(headline('RALLIES', open.length ? n0(open.length) + ' open' : null));
    if (!c) body.append(missing(r, ['cmd'], paint));
    for (const x of open) {
      const raid = (x.rally && x.rally.raid) || {}, n = ((x.tally && x.tally.keys) || []).find(k => k.key === ':contributing:'), a = at(door('gl-rally', 'Rally by ' + x.poster_name + ', opened', go('#guild/command/rally/' + encodeURIComponent(x.event_id))), 'r' + x.event_id), w = el('span', 'fr-words'), mine = (x.my_answers || []).includes(':contributing:') || x.mine === ':contributing:';
      w.append(cut(K.L(K.placeText(raid.planet, null, true))), cut(small('Called by ' + (x.poster_name || x.poster) + (n && n.count ? ', ' + n0(n.count) + ' coming' : ', nobody yet'), 'hint'))); a.append(pface(x.poster, 32), w);
      const row = el('div', 'gl-call'); row.append(a, at(button(mine ? 'GOING' : 'I’M IN', mine ? 'secondary' : 'primary', () => A.answerRally(ctx, d, x, { action: 'answer', answer: ':contributing:', on: !mine })), 'in' + x.event_id)); body.append(row);
    }
    for (const m of hit.slice(0, 6)) {
      const u = m.under_attack || {}, a = at(door('gl-rally', m.name + ' is raided', () => (ctx.obj ? ctx.obj.open(m.player_id) : Shell.open(m.player_id))), 'h' + m.player_id), w = el('span', 'fr-words'), may = c.me && c.me.rights && c.me.rights.rally === true && c.rally_room_id;
      w.append(cut(K.L(up(Shell.named(m.name, m.player_id)))), cut(small('Raided by ' + (u.by_name || u.by || 'someone'), 'destructive'))); a.append(pface(m.player_id, 32), w);
      const row = el('div', 'gl-call gl-hit'), b = at(button('CALL RALLY', 'primary', () => A.rallyTicket(ctx, null, d, m)), 'call' + m.player_id); if (!may) { K.disable(b, true); b.title = c.rally_room_id ? low((c.ladder_words && c.ladder_words.rally) || 'Your rank may not rally') : 'Open Messages first'; } row.append(a, b); body.append(row);
    }
    if (c && !open.length && !hit.length) body.append(K.empty('NO MEMBER IS RAIDED'));
    out.push(body);
    const plan = c && (c.plans || []).reduce((a, p) => (!a || p.version > a.version ? p : a), null), pr = c && c.priority && (c.priority.items || []).length;
    out.push(way('plan', 'cmd-post', 'WAR PLAN', !c ? null : plan ? 'Version ' + plan.version + (plan.my_response ? ', ' + plan.my_response : ', not answered') : 'None published', go('#guild/command/plan'), !c, plan && !plan.my_response ? 'warning' : null),
      way('priority', 'computer', 'CLUSTER PRIORITY', !c ? null : pr ? many(pr, 'proof') + ' first' : 'Nothing put first', go('#guild/command/priority'), !c));
    return out;
  }

  /* ── The room ──────────────────────────────────────────────────────────────────────────────────────────────── */
  const SUBS = [['rivalry', 'RIVALRY'], ['members', 'MEMBERS'], ['rights', 'RIGHTS'], ['bank', 'BANK'], ['depot', 'DEPOT'], ['run', 'RUN'], ['join', 'JOIN']], IDS = SUBS.map(s => s[0]);
  const OLD = { command: 'rivalry', diplomacy: 'rivalry', targets: 'rivalry', defence: 'rivalry', services: 'rivalry', settings: 'run', founders: 'run', access: 'rights', administrators: 'rights', permissions: 'rights', token: 'bank', treasury: 'bank', inbox: 'join', conversations: 'rivalry' };
  const KEPT = ['rally', 'plan', 'priority'];
  /* Every address Guild ever had, and where it stands now. null: it is one of today's, or a page that is kept. */
  function moved(parts) {
    const [a, b, c] = parts, j = (...x) => x.filter(Boolean).join('/');
    if (IDS.includes(a) && a !== 'members') return null;
    if (a === 'members') return GID.test(b || '') && c === 'player' ? { player: parts[3], gid: b } : b === 'player' ? { player: c, gid: null } : null;
    if (!a) return null;
    const R = A.resolve(parts), v = R.rest[0], g = R.gid;
    if (R.comms) return '#comms';
    if (R.sub === 'command') {
      if (KEPT.includes(v)) return null;
      if (v === 'found') return 'run/found'; if (v === 'founders') return 'run'; if (v === 'hangar') return j('depot', g);
      if (v === 'settings') return R.rest[1] === 'grants' ? j('rights', g) : j('run', g || 'mine', R.rest[1] || 'identity');
      return g ? { guild: g } : 'rivalry';
    }
    if (R.sub === 'access') return v === 'player' ? { player: R.rest[1], gid: g } : j('rights', g, ['stations', 'names'].includes(v) ? v : '');
    if (R.sub === 'token') return j('bank', g, { send: 'send', bank: 'redeem', buy: 'buy' }[v]);
    if (R.sub === 'inbox') return v === 'code' ? 'join/code' : j('join', g);
    if (R.sub === 'members') return j('members', g, ...R.rest);
    return null;
  }
  const parts = () => location.hash.replace(/^#\/?/, '').split('?')[0].split('/').filter(Boolean).slice(1).map(x => { try { return decodeURIComponent(x); } catch (e) { return x; } });
  const own = async () => { const r = of(null); if (!r.data.over.v) await r.get('over'); return (r.data.over.v || {}).guild_id || null; };
  function render(ctx) {
    const p = parts().filter((x, i, l) => !l.slice(0, i + 1).some(y => y[0] === '@')), to = moved(p);
    const swapTo = h => { history.replaceState(history.state, '', h); };
    if (typeof to === 'string') { const h = to[0] === '#' ? to : '#guild/' + to; swapTo(h); return to[0] === '#' ? Shell.go(h) : ctx.refresh(); }
    if (to && to.player) { ctx.host.append(K.loading('OPENING')); return A.openMember({ sub: 'members', gid: to.gid, rest: [] }, to.player, true); }
    /* A guild by its id alone: yours and the ones you run open their rooms, any other its own page. */
    if (to && to.guild) {
      ctx.host.append(K.loading('OPENING'));
      Promise.all([own(), A.heldFounders()]).then(([me, h]) => { if (!ctx.alive()) return; const n = to.guild === me ? '#guild/rivalry' : h.has(to.guild) ? '#guild/run/' + to.guild : '#guild/rivalry/@' + to.guild; swapTo(n); Shell.go(n); if (location.hash === n) ctx.refresh(); }, e => { if (ctx.alive()) ctx.host.replaceChildren(K.failed(e, ctx.refresh)); });
      return;
    }
    const sub = IDS.includes(p[0]) ? p[0] : null;
    if (!sub && p[0]) {
      const root = el('div', 'cm ar eg gl'), mid = chunk('eg-mainc', true), M = scr('gl-list gl-grow'), box = el('div', 'gl-kept'); M.append(box); mid.append(M); root.append(panel('ar-main', mid)); ctx.host.append(root); const R = A.resolve(p), c = Object.assign({}, ctx, { host: box, load: ctx.loadInto(box) });
      return R.sub === 'diplomacy' ? window.GuildKept.diplomacy(c, R) : window.GuildKept.desk(c, R);
    }
    window.ConsoleGuild.views[sub || 'rivalry'](ctx, p.slice(1));
  }
  /* The rest of an address after the guild it names, with the guild: yours when it names none, the one on show otherwise. */
  function about(rest) { const g = GID.test(rest[0] || '') ? rest[0] : null; A.keep(g); return { gid: g, rest: g ? rest.slice(1) : rest }; }
  const tab = id => { const g = A.shown(); return '#guild/' + id + (g && !['rivalry', 'join'].includes(id) ? '/' + g : ''); };

  window.ConsoleGuild = { ore, title, of, all, missing, guildless, homeless, gname, badge, pface, switcher, embed, table, seg, headline, way, about, GID, PID, moved, daysOf, sides, views: { rivalry } };
  Shell.register('guild', { title: 'Guild', about: 'Rivalry, members, rights, bank, depot, run, join', bare: true, subs: SUBS, owns: p => OLD[p] || (GID.test(p || '') ? 'rivalry' : null), tab, render });
  window.ConsoleGuildRoute = A.resolve;
})();
