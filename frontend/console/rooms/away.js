/* Structs Desktop — Command ▸ Since You Left: what happened while nobody was looking.
 *
 * Away is the last gap of an hour or more in which no Console was on show (the app keeps the moment you left,
 * mcp_feed_mark_seen). With no such gap the page tells the last day. Raids come from the chain's own rows; ore, Alpha and
 * hulls from the record the app writes every six hours, so the newest of those hours is not in it yet and is not drawn as none.
 */
(function () {
  'use strict';
  const K = window.Kit, S = window.ConsoleServices, Live = window.ConsoleLive, Paint = window.ConsolePaint, F = window.ConsoleFrame, Field = window.ConsoleField;
  const { chunk, scr, panel, go, door, learn, nameOf, faceOf, figure } = window.ConsoleParts;
  const el = K.el, C = Paint.colour, num = Live.pure.num, { s: small, face, n0, grams, brief } = F;
  const HOUR = 36e5, SLOT = 6 * HOUR, KEY = 'sx-away', WINDOWS = [86400, 604800, 2592000];
  const ore = v => (v === null ? '—' : window.StructsUnits ? window.StructsUnits.fmtScale(v, 'ore') : n0(v)), label = id => K.places.label(id);
  /* Three figures are enough to read across a tile: 74.5 kg. */
  const three = t => String(t).replace(/^(\d+)\.(\d+)/, (m, a, b) => (a.length > 2 ? a : a + '.' + b.slice(0, 3 - a.length))), share = (n, of) => n0(n) + ' of ' + n0(of);
  const btn = (text, tone, act) => { const b = K.btn(text, tone || 'secondary', act); b.classList.add('fr-btn'); return b; };
  const row = (cls, ...kids) => { const r = el('div', cls); K.add(r, kids); return r; };
  const hm = t => new Date(t).toTimeString().slice(0, 5), day = t => new Date(t).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' });
  const when = t => (Date.now() - t < 20 * HOUR ? hm(t) : day(t) + ', ' + hm(t));

  /* ── When you were away ── */
  let gap = null, ready = null;
  const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(gap)); } catch (e) { /* this window alone knows */ } };
  async function presence() {
    try { const g = JSON.parse(localStorage.getItem(KEY)); if (g && g.from > 0 && g.to > g.from) gap = g; } catch (e) { /* none kept */ }
    let left = null;
    try { left = num((await S.feed({ limit: 1 })).left_at_ms); } catch (e) { return; }
    seen(left);
    const beat = () => { if (!document.hidden) seen(last); };
    setInterval(beat, 300000); document.addEventListener('visibilitychange', beat);
  }
  let last = null;
  function seen(before) {
    const now = Date.now();
    if (before !== null && now - before >= HOUR) { gap = { from: before, to: now }; keep(); }
    last = now;
    if (S.feedSeen) Promise.resolve(S.feedSeen(now)).catch(() => { /* the next beat says it again */ });
  }
  ready = presence();
  const spell = () => { const now = Date.now(); return gap && now - gap.to < 24 * HOUR ? { from: gap.from, to: gap.to, gone: true } : { from: now - 24 * HOUR, to: now, gone: false }; };

  /* The record, slot by slot: {step, from, m: {metric: [value|null]}}, m from the moment you left; `all` and `cut` hold the
     two days or more it stands beside, so a night can be told from a poor one. */
  const BESIDE = 8;
  const METRICS = ['ore_seized_in', 'ore_mined', 'ore_seized_out', 'alpha_refined', 'hulls_lost', 'hulls_killed'];
  async function record(from) {
    const need = Math.max((Date.now() - from) / 1000, BESIDE * 21600) + 21600, w = WINDOWS.find(x => x >= need) || WINDOWS[2], n = w / 21600;
    const d = await S.chartSeries(METRICS.map(metric => ({ source: 'ledger', metric, subject: 'armada' })), w, n);
    if (!d || !Array.isArray(d.series)) throw Error('The record was not read.');
    const m = {}; for (const s of d.series) if (s && Array.isArray(s.values)) m[s.metric] = s.values.map(num);
    /* The steps run back from now; those that ended before you left are cut. */
    const start = num(d.start_ms), step = num(d.step_ms), cut = Math.max(0, Math.floor((from - start) / step));
    const all = Object.assign({}, m), len = (m.ore_mined || []).length, first = Math.max(0, Math.min(cut, len - BESIDE));
    for (const k of Object.keys(m)) m[k] = m[k].slice(cut);
    return { from: start + cut * step, step, m, all, start, first, cut };
  }
  const sum = a => (a && a.some(v => v !== null) ? a.reduce((n, v) => n + (v || 0), 0) : null);

  /* What there is to do about it: one line and one button each, what was lost first. */
  function events(raids, from, to, hulls, homes) {
    const out = [], since = raids.filter(r => r.updated_ms >= from && r.updated_ms <= to + 5 * HOUR);
    const by = new Map(), put = (k, r) => { const x = by.get(k) || { rows: [], ore: 0 }; x.rows.push(r); x.ore += num(r.seized_ore) || 0; by.set(k, x); };
    for (const r of since) { const us = r.our_side === 'defender'; put([us ? (r.status === 'raidSuccessful' ? 'lost' : 'held') : (r.status === 'raidSuccessful' ? 'won' : 'failed'), us ? r.attacker : r.defender].join('|'), r); }
    /* A guild that sends a raider at a time is one story, not twenty. */
    const wave = [...by].filter(([k]) => k.startsWith('held|')), many = wave.length > 2;
    if (many) {
      const rows = wave.flatMap(([, x]) => x.rows).sort((a, b) => b.updated_ms - a.updated_ms), tags = new Set(rows.map(r => window.ConsoleParts.tagOf(r.attacker) || '')), one = tags.size === 1 && [...tags][0], who = rows[0].attacker, home = homes(who);
      out.push({ rank: 2, who, t: rows[0].updated_ms, tone: '', title: n0(rows.length) + ' RAIDS HELD', sub: (one ? 'All from ' + one : n0(wave.length) + ' raiders') + ', last ' + nameOf(who), act: home ? 'HIT BACK' : 'LOOK', run: home ? go('#war/targets/' + home) : () => window.Shell.open(who) });
    }
    for (const [k, x] of by) {
      if (many && k.startsWith('held|')) continue;
      const [kind, who] = k.split('|'), n = x.rows.length, t = x.rows[0].updated_ms, name = nameOf(who), home = homes(who);
      const back = home ? go('#war/targets/' + home) : () => window.Shell.open(who);
      if (kind === 'lost') out.push({ rank: 0, who, t, tone: 'destructive', title: 'LOST TO ' + name, sub: ore(x.ore) + ' ore from ' + label(x.rows[0].planet_id) + (n > 1 ? ' and ' + (n - 1) + ' more' : ''), act: home ? 'HIT BACK' : 'LOOK', run: back });
      if (kind === 'held') out.push({ rank: 2, who, t, tone: '', title: name + ' FAILED', sub: label(x.rows[0].planet_id) + ' held' + (n > 1 ? ', ' + n + ' raids' : ''), act: home ? 'HIT BACK' : 'LOOK', run: back });
      if (kind === 'won') out.push({ rank: 3, who, t, tone: '', title: 'BEAT ' + name, sub: ore(x.ore) + ' ore, by ' + nameOf(x.rows[0].attacker) + (n > 1 ? ' and others' : ''), act: home ? 'GO AGAIN' : 'LOOK', run: back });
      if (kind === 'failed') out.push({ rank: 1, who, t, tone: 'warning', title: name + ' HELD', sub: (n => n + (x.rows[0].status === 'attackerDefeated' ? (n === 'You' ? ' lost your Command Ship' : ' lost its Command Ship') : ' came home'))(nameOf(x.rows[0].attacker)), act: home ? 'SCOUT' : 'LOOK', run: back });
    }
    out.sort((a, b) => a.rank - b.rank || b.t - a.t);
    const more = [];
    if (hulls) more.push({ rank: 1, icon: 'fleet-tile', t: null, tone: 'warning', title: n0(hulls) + (hulls === 1 ? ' SHIP LOST' : ' SHIPS LOST'), sub: 'The rebuild Order puts them back', act: 'REBUILD', run: go('#armada/orders/rebuild_losses') });
    /* Days closed since: the runs that ended because a step was missed, and what they had. */
    const y = Live.day(), days = y ? y.before.filter(d => (num(d.day) + 1) * 864e5 > from) : [], runs = days.reduce((n, d) => n + (num(d.runs_lost) || 0), 0), had = days.reduce((n, d) => n + (num(d.steps_lost) || 0), 0);
    if (runs) more.push({ rank: 1, icon: 'mine', t: null, tone: 'warning', title: n0(runs) + (runs === 1 ? ' RUN LOST' : ' RUNS LOST'), sub: 'A day missed, ' + n0(had) + (had === 1 ? ' step' : ' steps') + ' gone with ' + (runs === 1 ? 'it' : 'them'), act: 'PROOFS', run: go('#cluster/proofs') });
    if (y && y.stuck) more.push({ rank: 1, icon: 'mine', t: null, tone: 'warning', title: n0(y.stuck) + (y.stuck === 1 ? ' RUN HELD UP' : ' RUNS HELD UP'), sub: 'Ends at ' + hm(y.ends) + ' without a step today', act: 'FIELD', run: go('#armada/field') });
    const done = y && (num(y.today.mine_steps) || 0) + (num(y.today.refine_steps) || 0), got = y ? [num(y.today.ore) ? '+' + ore(num(y.today.ore)) + ' ore' : '', num(y.today.alpha) ? '+' + F.grams(num(y.today.alpha) * 1e6) : ''].filter(Boolean).join(', ') : '';
    if (done) more.push({ rank: 4, icon: 'mine', t: null, tone: '', title: n0(done) + (done === 1 ? ' STEP TODAY' : ' STEPS TODAY'), sub: got || 'Of the runs under way', act: 'PROOFS', run: go('#cluster/proofs') });
    const p = Live.spare(); if (p && p.soon) more.push({ rank: 0, icon: 'transfers', t: null, tone: 'destructive', title: p.soon.short_in_secs > 0 ? 'SHORT IN ' + K.span(p.soon.short_in_secs) : 'POWER IS SHORT', sub: p.dark ? n0(p.dark) + ' dark now' : 'Nobody is dark yet', act: 'ENERGY', run: go('#energy') });
    const sm = Live.sum(); if (sm && sm.dry) more.push({ rank: 4, icon: 'planet', t: null, tone: '', title: n0(sm.dry) + ' MINED OUT', sub: 'Planets, which move once their ore is refined', act: 'ROSTER', run: go('#armada/roster') });
    const nd = Live.state.needs.v && Live.state.needs.v.rows; if (nd && nd.length) more.push({ rank: 5, icon: 'info', t: null, tone: '', title: n0(nd.length) + (nd.length === 1 ? ' NEEDS YOU' : ' NEED YOU'), sub: 'The most urgent first', act: 'NOW', run: go('#command/now') });
    return out.slice(0, 40).concat(more).sort((a, b) => a.rank - b.rank || (b.t || 0) - (a.t || 0));
  }

  function away(ctx) {
    const root = el('div', 'cm wr'), a = chunk('aw-mainc', true), b = chunk('wr-sidec');
    const hero = scr('wr-stage aw-hero'), cv = el('canvas', 'wr-cv'), note = el('div', 'cm-note'), told = scr('aw-told'), gain = scr('aw-gain'), hd = row('sui-screen-info fr-hd'), chart = el('canvas', 'aw-chart'), tip = el('div', 'cm-tip'), tiles = scr('aw-tiles'), list = scr('wr-others');
    cv.setAttribute('role', 'img'); chart.setAttribute('role', 'img'); tip.hidden = true; hero.append(cv, note); const box = el('div', 'aw-plot'); box.append(chart, tip); gain.append(hd, box); a.append(hero, told, gain); b.append(tiles, list);
    root.append(panel('wr-main', a, b)); ctx.host.append(root);
    const board = Field.board(cv, {}), W = window.ConsoleWar; let sp = spell(), rec = null, recErr = null, keys = {}, best, play = null, playing = false, homeId = new Map(), raw = new Set();
    const homes = id => { if (!/^1-\d+$/.test(id || '')) return null; if (homeId.has(id)) return homeId.get(id); if (raw.size < 24 && !raw.has(id)) { raw.add(id); Promise.resolve(S.objectSummaries([id])).then(d => { const r = ((d && d.refs) || []).find(x => x && x.id === id); homeId.set(id, (r && /^2-\d+$/.test(r.planet_id || '') && r.planet_id) || null); soon(); }).catch(() => {}); } return null; };
    const mine = () => W.finished().filter(r => r.updated_ms >= sp.from);

    function paintHero() {
      if (!Live.state.raids.v) { const k = 'w' + (Live.state.raids.err || ''); if (keys.hero !== k) { keys.hero = k; note.replaceChildren(K.L(Live.state.raids.err ? 'RAIDS NOT READ' : 'READING THE RAIDS', 'hint'), ...(Live.state.raids.err ? [btn('TRY AGAIN', '', () => Live.poke('raids'))] : [])); note.hidden = false; told.replaceChildren(); } return; }
      if (best === undefined) {
        /* The raid worth telling: the most ore you took; else what was taken from you; else the last one you held. */
        const all = mine(), by = f => all.filter(f).sort((p, q) => (num(q.seized_ore) || 0) - (num(p.seized_ore) || 0) || q.updated_ms - p.updated_ms)[0];
        best = by(r => r.our_side !== 'defender' && r.status === 'raidSuccessful') || by(r => r.our_side === 'defender' && r.status === 'raidSuccessful') || by(() => true) || null;
        if (best) { playing = true; note.replaceChildren(K.L('READING THE RAID', 'hint')); W.playback(board, best, ctx.alive, on => { playing = on; keys.hero = ''; paintHero(); }).then(p => { if (!p) return; note.hidden = true; play = p; if (p.shots.length) p.run(); else { playing = false; keys.hero = ''; paintHero(); quiet(); } }).catch(() => { if (ctx.alive()) { playing = false; unread(); keys.hero = ''; paintHero(); quiet(); } }); }
        else { note.hidden = true; quiet(); }
      }
      const r = best, foe = r && (r.our_side === 'defender' ? r.attacker : r.defender), us = r && (r.our_side === 'defender' ? r.defender : r.attacker); if (r) learn([foe, us], () => { keys = {}; soon(); });
      const home = r && homes(foe), mined = sum(rec && rec.m.ore_mined), key = JSON.stringify([r && r.updated_ms, r && [nameOf(foe), nameOf(us), !!faceOf(foe), !!faceOf(us), label(r.planet_id)], home, playing, !!play, r ? 0 : mined]);
      if (key === keys.hero) return; keys.hero = key;
      const w = el('span', 'fr-words'), big = el('span', 'cm-big'), why = el('span', 'cm-why'); big.classList.add('el');
      if (!r) { figure(big, mined === null ? 'NO RAIDS' : ore(mined) + ' ORE MINED'); why.textContent = mined === null ? '\u00a0' : 'No raids, on you or by you.'; w.append(big, why); told.replaceChildren(w, btn('FIND A TARGET', 'secondary', go('#war/targets'))); return; }
      const took = num(r.seized_ore), won = r.status === 'raidSuccessful', def = r.our_side === 'defender';
      figure(big, won ? ore(took) + (def ? ' ORE LOST' : ' ORE WON') : def ? 'YOU HELD' : W.endOf(r)[0]); if (def && won) big.classList.add('sui-text-destructive');
      why.textContent = K.places.words((def ? nameOf(foe) + (won ? ' took it from ' : ' came for ') : nameOf(us) + (won ? ' took it at ' : ' fought at ')) + label(r.planet_id) + ', ' + when(r.updated_ms) + '.'); w.append(big, why);
      const f1 = door('aw-face', 'Open ' + nameOf(us), () => window.Shell.open(us)), f2 = door('aw-face', 'Open ' + nameOf(foe), () => window.Shell.open(foe)); f1.append(K.pp(faceOf(us), 48)); f2.append(K.pp(faceOf(foe), 48));
      const again = btn(playing ? 'PLAYING' : 'PLAY AGAIN', '', () => play && play.run()); K.disable(again, playing || !play || !play.shots.length);
      told.replaceChildren(w, f1, f2, ...(home ? [btn(def ? 'HIT BACK' : 'GO AGAIN', 'primary', go('#war/targets/' + home))] : []), again);
    }
    /* Its shots could not be read: said on the ground they were fired over, which still shows who stands there now. */
    const unread = () => { note.replaceChildren(face('Its shots were not read', 'hint')); note.dataset.said = ''; note.hidden = false; };
    /* Nobody fired: the ground, with your own ships on it. */
    async function quiet() { const me = Live.sum() && Live.sum().me, p = best ? best.planet_id : me && me.planet_id; if (!p) return; try { const v = await S.raidState(p); if (ctx.alive() && v && v.snapshot) board.set(best && best.our_side !== 'defender' ? { right: Field.units(v.snapshot.structs, 'defender') } : { left: Field.units(v.snapshot.structs, 'defender') }); } catch (e) { /* the ground alone */ } }

    /* ── Ore gained: won over mined, a bar for every six hours ── */
    const bars = () => { const m = rec && rec.all.ore_mined, w = rec && rec.all.ore_seized_in; if (!m || !m.length) return null; return m.map((v, i) => ({ t: rec.start + i * rec.step, mined: v, won: w ? w[i] : null, before: i < rec.cut })).slice(rec.first); };
    const plot = Paint.stage(chart, (x, w, h) => {
      const bs = bars(); if (!bs) return; const base = h - 16, max = Math.max(1, ...bs.map(q => (q.mined || 0) + (q.won || 0))), bw = w / bs.length, g = bw > 14 ? 3 : 1;
      x.fillStyle = C('border-subtle'); x.fillRect(0, base, w, 1);
      bs.forEach((q, i) => {
        const X = Math.round(i * bw), W1 = Math.max(1, Math.round((i + 1) * bw) - X - g);
        if (q.mined === null) { x.fillStyle = C('border-subtle'); for (let y = base - 4; y > base - 20; y -= 6) x.fillRect(X, y, W1, 1); return; }
        x.globalAlpha = q.before ? .4 : 1;
        const hm1 = Math.round((q.mined || 0) / max * (base - 8)), hw = Math.round((q.won || 0) / max * (base - 8)); x.fillStyle = C('border-strong'); x.fillRect(X, base - hm1, W1, hm1); x.fillStyle = C('accent-primary'); x.fillRect(X, base - hm1 - hw - (hw ? 1 : 0), W1, hw); x.globalAlpha = 1;
      });
      x.font = "500 8px DirectiveZero"; x.fillStyle = C('text-hint'); x.textAlign = 'left'; const every = Math.max(1, Math.ceil(56 / bw)); bs.forEach((q, i) => { if (i % every === 0 && (i * bw) < w - 40) x.fillText(bs.length > 12 ? day(q.t) : hm(q.t), Math.round(i * bw), h - 4); });
    });
    chart.addEventListener('mousemove', e => { const bs = bars(), r = chart.getBoundingClientRect(); if (!bs) return; const i = Math.min(bs.length - 1, Math.max(0, Math.floor((e.clientX - r.left) / r.width * bs.length))), q = bs[i]; tip.hidden = false; tip.replaceChildren(row('fr-words', K.L(when(q.t) + ' TO ' + hm(q.t + rec.step)), face(q.mined === null ? 'Not written yet' : ore(q.mined) + ' mined' + (q.won ? ', ' + ore(q.won) + ' won' : ''), 'hint'))); tip.style.top = '4px'; tip.style.left = Math.min(chart.clientWidth - 160, Math.max(0, (i + .5) / bs.length * chart.clientWidth - 80)) + 'px'; });
    chart.addEventListener('mouseleave', () => { tip.hidden = true; });
    function paintGain() {
      const m = rec && rec.m, key = JSON.stringify([m && [sum(m.ore_mined), sum(m.ore_seized_in)], recErr]); if (key === keys.gain) return; keys.gain = key;
      const sw = (cls, t) => { const x = el('span', 'aw-key'); x.append(el('b', cls), document.createTextNode(t)); return x; }, sp1 = el('span', 'sp');
      hd.replaceChildren(el('span', '', recErr ? 'ORE GAINED, NOT READ' : !rec ? 'READING THE RECORD' : 'ORE GAINED EVERY 6 H'), sp1, ...(m && sum(rec.all.ore_seized_in) ? [sw('aw-won', 'WON')] : []), sw('aw-mined', 'MINED')); chart.setAttribute('aria-label', m ? 'Ore mined ' + ore(sum(m.ore_mined)) + ', won ' + ore(sum(m.ore_seized_in)) : 'Not read'); plot.draw();
    }
    function paintTiles() {
      const m = rec && rec.m, rs = Live.state.raids.v ? mine() : null, atk = rs && rs.filter(r => r.our_side !== 'defender'), def = rs && rs.filter(r => r.our_side === 'defender'), won = atk && atk.filter(r => r.status === 'raidSuccessful'), held = def && def.filter(r => r.status !== 'raidSuccessful');
      const add = l => l.reduce((n, r) => n + (num(r.seized_ore) || 0), 0), al = m ? sum(m.alpha_refined) : null;
      const wait = !rec && !recErr ? '…' : '—', list1 = [[al === null ? wait : brief(grams(al)), 'Alpha made'], [m ? ore(sum(m.ore_mined)) : wait, 'Ore mined'], [won ? ore(add(won)) : '—', 'Ore won'], [def ? ore(add(def.filter(r => r.status === 'raidSuccessful'))) : '—', 'Ore lost', def && def.some(r => r.status === 'raidSuccessful')], atk && atk.length && won.length === atk.length ? [n0(atk.length), 'Raids, all won'] : [atk ? share(won.length, atk.length) : '—', 'Raids won'], def && def.length && held.length === def.length ? [n0(def.length), 'Raids, all held'] : [def ? share(held.length, def.length) : '—', 'Raids held']];
      const span = (sp.to - sp.from) / 1000, head = sp.gone ? 'AWAY ' + K.span(span) : 'THE LAST 24 HOURS', key = JSON.stringify([list1, head]); if (key === keys.tiles) return; keys.tiles = key;
      const g = el('div', 'aw-grid'); for (const [v, k, bad] of list1) { const x = el('span', 'fr-words'), big = figure(el('span', 'fr-n' + (bad ? ' sui-text-destructive' : '')), three(v)); x.append(big, small(k, 'hint')); g.append(x); }
      tiles.replaceChildren(row('sui-screen-info fr-hd', el('span', '', head)), g);
    }
    function paintList() {
      if (!Live.state.raids.v && !Live.state.raids.err) return;
      const room = Math.max(3, Math.floor((list.clientHeight || 340) / 56)), ev = events(W.finished(), sp.from, sp.to, sum(rec && rec.m.hulls_lost), homes).slice(0, room); learn(ev.flatMap(x => (x.who ? [x.who] : [])).concat(mine().slice(0, 30).map(r => r.attacker)), () => { keys.list = ''; soon(); });
      const key = JSON.stringify([ev.map(x => [x.title, x.sub, x.act, x.t, x.who && !!faceOf(x.who)]), room, !Live.state.raids.v]); if (key === keys.list) return; keys.list = key;
      list.replaceChildren(...ev.map(x => { const w = el('span', 'fr-words'), t = K.L(K.up(x.title), x.tone), s1 = face(x.sub + (x.t ? ', ' + when(x.t) : ''), 'hint'); t.classList.add('el'); t.title = t.textContent; s1.classList.add('el'); w.append(t, s1); const pic = x.who ? K.pp(faceOf(x.who), 32) : (() => { const i = el('span', 'aw-ic'); i.append(K.ic(x.icon, 'md')); return i; })(); return row('aw-ev', pic, w, btn(x.act, '', x.run)); }));
      const no = !Live.state.raids.v; if (no && ev.length) list.append(row('aw-ev', K.L('RAIDS NOT READ', 'warning')));
      if (!ev.length) list.replaceChildren(no ? row('wr-none', K.L('RAIDS NOT READ', 'warning'), btn('TRY AGAIN', 'primary', () => Live.poke('raids'))) : row('wr-none', K.L('NOTHING TO ANSWER', 'hint')));
    }
    function all() { if (!ctx.alive()) return; paintHero(); paintGain(); paintTiles(); paintList(); }
    let timer = null; function soon() { if (!timer) timer = setTimeout(() => { timer = null; all(); }, 40); }
    const read = () => record(sp.from).then(r => { rec = r; recErr = null; }, e => { recErr = String((e && e.message) || e); }).then(soon), off = Live.watch(soon), size = () => { keys = {}; soon(); plot.draw(); }, again = setInterval(() => { if (!document.hidden) read(); }, 600000);
    window.addEventListener('fr-size', size); if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (ctx.alive()) size(); });
    ctx.cleanup(() => { off(); clearInterval(again); clearTimeout(timer); window.removeEventListener('fr-size', size); board.stop(); plot.stop(); });
    note.replaceChildren(); ready.then(() => { if (!ctx.alive()) return; sp = spell(); all(); read(); });
  }
  window.ConsoleAway = { render: away, spell, events, record };
})();
