/* Structs Desktop — War: where ore can be taken and who to send, and every fight we are in.
 *
 *   #war/targets[/<planet>[/<raider>]]   ranked by likely ore a minute, both fleets, up to three raiders worth choosing between
 *   #war/fights[/<planet>]               the fight, its clock, its blows and the ways out; with none on, the last ones played back
 *
 * Targets come from the Raid Order's own scan (mcp_war_targets), both fleets and the odds from rooms/odds.js. A raid is
 * signed from its button: the plan the app wrote for it stands beside the button first, and one more likely lost than won,
 * or one that costs something else, is asked twice.
 */
(function () {
  'use strict';
  const K = window.Kit, S = window.ConsoleServices, Live = window.ConsoleLive, Paint = window.ConsolePaint, F = window.ConsoleFrame, Field = window.ConsoleField, Odds = window.ConsoleOdds;
  const { chunk, scr, panel, go, door, learn, nameOf, faceOf, tagOf, own, figure } = window.ConsoleParts;
  const el = K.el, C = Paint.colour, num = Live.pure.num, clamp = (v, a, b) => Math.min(b, Math.max(a, v)), { s: small, face, n0 } = F;
  const U = () => window.StructsUnits, ore = v => (v === null || v === undefined ? '—' : U() ? U().fmtScale(v, 'ore') : n0(v)), secs = () => (U() && U().blockSecs ? U().blockSecs() : 1.5);
  const PLANET = /^2-\d{1,9}$/, PLAYER = /^1-\d{1,9}$/, ENDED = ['raidSuccessful', 'attackerDefeated', 'attackerRetreated', 'demilitarized'];
  const low = t => { t = String(t || ''); return t ? t[0].toUpperCase() + t.slice(1) : ''; }, err = e => String((e && e.message) || e || 'Refused.');
  const mins = s => (s === null || s === undefined ? '—' : s < 90 ? Math.round(s) + ' s' : s < 5400 ? Math.round(s / 60) + ' min' : Math.round(s / 3600) + ' h');
  const pct = p => (p === null || p === undefined ? '—' : Math.round(p * 100) + '%');
  /* Ships lost, as far as past raids let it be said. */
  const span = l => { if (!l) return '—'; const [a, b] = Odds.told(l); return a === b ? String(a) : a + ' to ' + b; };
  const lower = t => (/^Command/.test(t) ? t : t.replace(/^./, m => m.toLowerCase()));
  const label = (id, name) => K.places.label(id, name);
  const btn = (text, tone, act, cls) => { const b = K.btn(text, tone || 'secondary', act); b.classList.add('fr-btn'); if (cls) b.classList.add(cls); return b; };
  const set = (node, text) => { if (node.textContent !== text) node.textContent = text; };
  /* A name at full size, or a size down when it would be cut there (frame.css). */
  const bigName = t => { const x = el('span', 'wr-name' + (t.length > 9 ? ' wr-longer' : t.length > 6 ? ' wr-long' : ''), t); x.title = t; return x; };
  const row = (cls, ...kids) => { const r = el('div', cls); K.add(r, kids); return r; };
  /* A player refines one ore every six days, whoever's it was. */
  const melt = v => { const d = Math.round((v || 0) * 6); return !d ? '' : (d < 60 ? n0(d) + ' days' : d < 730 ? n0(Math.round(d / 30.4)) + ' months' : (d / 365).toFixed(1) + ' years') + ' to refine'; };
  const quietFor = blocks => (blocks === null ? null : blocks * secs());
  const OPEN = { destroyed: 'No Command Ship', cmd_offline: 'Command Ship off', fleet_away: 'Fleet away', absent: 'No Command Ship' };
  async function me() { const a = await S.accountContext(); if (!a || !PLAYER.test(a.player_id || '')) throw Error('Account unavailable.'); return a.player_id; }
  /* The address follows what is picked without the room being drawn again. */
  const say = hash => { try { history.replaceState(history.state, '', hash); } catch (e) { /* the pick still stands */ } };

  /* ── Targets ───────────────────────────────────────────────────────────────────────────────────────────────── */
  const LOOK_MS = 300000, FIRST = 60, WEIGH = 150;
  const HITS = new Map();
  const T = { rows: null, by: new Map(), counts: {}, at: 0, err: null, order: [], ranked: false, filter: 'all', sort: 'best', off: 0, sel: null, own: false, pick: null, best: 3, going: new Map(), sent: new Map(), looking: false, turn: 0 };
  const FILTERS = [['all', 'ALL', () => true], ['open', 'OPEN', r => r.window && r.window.open], ['rivals', 'RIVALS', r => r.standing === 'rival'], ['picked', 'ORDER', r => r.gate && r.gate.picked]];
  /* The least ore worth looking at: kept on this machine, 0 for any. */
  const LEAST = [0, 5, 10, 25, 50, 100], leastKey = 'structs.war.least_ore';
  let least = 0; try { least = LEAST.includes(Number(localStorage.getItem(leastKey))) ? Number(localStorage.getItem(leastKey)) : 0; } catch (e) { /* any */ }
  const enoughOre = r => !least || (oreOf(r) || 0) >= least;
  /* What is being signed (`going`) and what has left (`sent`), by planet and for the whole room: whatever the list or the
     pick does meanwhile, no planet and no raider goes out twice. A raid that left is let go once it was seen and is over,
     or after ten minutes unseen. */
  const left = new Map();
  const mark = (planet, raider) => { T.sent.set(planet, raider); left.set(planet, { at: Date.now(), seen: false }); };
  function tidy() { for (const p of [...T.sent.keys()]) { const l = left.get(p) || { at: 0 }; if (there(p)) l.seen = true; else if (l.seen || Date.now() - l.at > 6e5) { T.sent.delete(p); left.delete(p); } } }
  /* A yes counts once the question could have been read: the second click of a double click is not an answer. */
  const READ_MS = 500;
  /* Somebody else's raid on it: one raid holds a planet at a time. */
  const taken = planet => { const o = Odds.of(planet), id = o && o.side && o.side.raider_id; return PLAYER.test(id || '') && !own(id) ? id : null; };
  const WAIT = 'Someone is raiding it now. Yours waits its turn';
  /* A raider already spoken for is not offered twice. */
  const away = () => new Set([...T.going.values(), ...T.sent.values(), ...Live.fights().filter(f => !f.us && f.state !== 'home').map(f => f.mine)]);
  const freeOf = used => i => { const f = Odds.field(), s = f && f.shapes[i]; if (!s) return null; const w = s.who.find(x => !used.has(x.id)); return w || null; };
  function choices(planet, used) {
    const o = Odds.of(planet);
    if (!o || !o.all) return [];
    return Odds.picks(o.all, freeOf(used || away()));
  }
  /* A planet one of ours is already at is watched, not picked again. */
  const there = planet => Live.fights().find(f => !f.us && f.state !== 'home' && f.planet === planet) || null;
  const top = planet => { const o = Odds.of(planet); return o && o.all && o.all.length ? o.all[0] : null; };
  const oreOf = r => { const o = Odds.of(r.planet), v = o && o.side ? num(o.side.stored_ore) : null; return v === null ? num(r.stored_ore) : v; };
  function ranking() {
    const f = FILTERS.find(x => x[0] === T.filter)[2], rows = (T.rows || []).filter(r => f(r) && enoughOre(r)), best = r => top(r.planet), k = {
      best: r => { if (T.going.has(r.planet) || T.sent.has(r.planet) || there(r.planet)) return -2; if (taken(r.planet)) return -1.5; const b = best(r), o = Odds.of(r.planet); if (b && b.odds < Odds.FLOOR) return -1.2 + .1 * b.odds; if (!b && o && !o.busy) return -1.1; const w = Odds.worth(oreOf(r), b); return w === null ? -1 / (1 + (oreOf(r) || 0)) : w; },
      ore: r => oreOf(r) || 0, odds: r => (best(r) ? best(r).odds : -1), time: r => (best(r) && best(r).secs !== null ? -best(r).secs : -1e9) }[T.sort];
    return rows.map(r => [k(r), r]).sort((a, b) => b[0] - a[0] || (oreOf(b[1]) || 0) - (oreOf(a[1]) || 0) || (a[1].planet < b[1].planet ? -1 : 1)).map(x => x[1].planet);
  }
  /* The order is worked out once the first page is weighed and then stands: a list that moves under the pointer is a trap.
     A new reading keeps every planet where it was, drops what is gone and puts what is new at the end. */
  function settle(force) {
    const next = ranking();
    if (force || !T.order.length) { T.order = next; return; }
    const on = new Set(next), had = new Set(T.order);
    T.order = T.order.filter(p => on.has(p)).concat(next.filter(p => !had.has(p)));
  }
  async function readTargets() {
    const turn = ++T.turn;
    try {
      const d = await S.warTargets('all', 0, 500, 'ore');
      if (turn !== T.turn) return;
      if (!d || !Array.isArray(d.rows)) throw Error('Targets unavailable.');
      T.rows = d.rows.filter(r => r && PLANET.test(r.planet || '')); T.by = new Map(T.rows.map(r => [r.planet, r])); T.counts = d.counts || {}; T.total = num(d.total); T.at = num(d.scanned_at_ms) || 0; T.err = null;
      for (const r of T.rows) if (r.player && !K.places.name(r.planet)) K.places.setOwner(r.planet, r.player, r.name);
      settle(!T.ranked);
    } catch (e) { if (turn === T.turn) T.err = err(e); }
  }

  /* One raid signed from its own button: the plan the app writes for this pair, asked for once the pick has stood a moment,
     then the signature. What is likely lost, or costs something else, is asked twice. */
  function signer(alive, changed) {
    let key = '', timer = null, armedAt = 0; const told = new Map();
    const D = {
      plan: null, armed: null,
      busy: planet => T.going.has(planet), told: planet => told.get(planet) || null,
      want(planet, raider) {
        const k = planet + '|' + raider; if (k === key) return;
        key = k; D.plan = null; D.armed = null; clearTimeout(timer);
        if (!planet || !raider) return;
        timer = setTimeout(async () => { let p; try { p = { key: k, planet, raider, v: await S.previewRaid(planet, raider) }; if (!p.v || p.v.act !== 'raid') throw Error('No plan for this raid.'); } catch (e) { p = { key: k, planet, raider, err: err(e) }; } if (alive() && key === k) { D.plan = p; changed('plan'); } }, 250);
      },
      refused: () => D.plan && (D.plan.err || (D.plan.v.refusal && D.plan.v.refusal.words)) || null,
      costs: () => (((D.plan && D.plan.v && D.plan.v.effect) || []).filter(x => x && x.warn)).map(x => x.label + ' ' + K.places.words(String(x.value))),
      clear(planet) { D.armed = null; if (planet) told.delete(planet); },
      /* Pressed, it goes: looking at another planet meanwhile neither stops it nor takes its answer. */
      async send(twice) {
        const p = D.plan;
        if (!p || !p.v || p.v.refusal || T.going.has(p.planet) || T.sent.has(p.planet) || away().has(p.raider)) return;
        if (twice && D.armed !== p.key) { D.armed = p.key; armedAt = Date.now(); changed('plan'); setTimeout(() => { if (D.armed === p.key && alive()) { D.armed = null; changed('plan'); } }, 8000); return; }
        if (twice && Date.now() - armedAt < READ_MS) return;
        T.going.set(p.planet, p.raider); D.armed = null; told.delete(p.planet); changed('plan');
        try {
          const r = await S.submitRaid({ planet: p.planet, raider: p.raider, operator: await me(), preview: p.v }, () => true);
          if (!r || r.ok === false) throw Error((r && r.refusal && r.refusal.words) || 'Not sent.');
          mark(p.planet, p.raider); Live.poke('war'); Live.poke('raids');
        } catch (e) { told.set(p.planet, { words: K.places.words(err(e)), tone: 'destructive' }); if (key === p.key) key = ''; }
        T.going.delete(p.planet); if (alive()) changed('sent');
      },
      stop() { clearTimeout(timer); },
    };
    return D;
  }
  function targets(ctx) {
    const root = el('div', 'cm wr'), a = chunk('wr-listc'), b = chunk('wr-fieldc', true);
    const list = scr('wr-list sui-theme-enemy'), nav = el('div', 'wr-nav'), heads = el('div', 'wr-heads'), body = el('div', 'wr-rows'), foot = el('div', 'wr-foot'), send = scr('wr-send');
    body.setAttribute('role', 'listbox'); body.setAttribute('aria-label', 'Targets'); body.tabIndex = 0;
    list.append(nav, heads, body, foot); a.append(list, send);
    const head = scr('wr-head'), stageBox = scr('wr-stage'), cv = el('canvas', 'wr-cv'), tip = el('div', 'cm-tip wr-tip'), note = el('div', 'cm-note'), deal = scr('wr-deal'), pickRow = el('div', 'wr-picks'), say1 = el('div', 'wr-say');
    cv.setAttribute('role', 'img'); tip.hidden = true; stageBox.append(cv, tip, note); deal.append(pickRow, say1); b.append(head, stageBox, deal);
    root.append(panel('wr-main', a, b)); ctx.host.append(root);
    const board = Field.board(cv, {});
    const D = signer(() => ctx.alive(), what => { if (what === 'plan') paintDeal(); else all(); });
    let bulk = null, keys = {};

    if (PLANET.test(ctx.rest[0] || '')) { T.sel = ctx.rest[0]; T.pick = PLAYER.test(ctx.rest[1] || '') ? ctx.rest[1] : null; }
    const fits = () => Math.max(3, Math.floor((body.clientHeight || 396) / (document.documentElement.dataset.tall === 'short' ? 40 : 44)));
    const rowOf = p => T.by.get(p) || (() => { const o = Odds.of(p), x = o && o.side; return x ? { planet: p, player: x.owner || (x.sim && x.sim.owner) || '', name: x.owner_name || '', stored_ore: num(x.stored_ore), shield: num(x.planetary_shield), window: {}, gate: {}, loose: true } : null; })();
    const picksOf = p => { const l = choices(p); return l; };
    const chosen = p => { const l = picksOf(p); return l.find(x => x.who.id === T.pick) || l[0] || null; };

    function choose(p, keep) {
      if (!p) return;
      T.own = true; if (p !== T.sel) { T.sel = p; if (!keep) T.pick = null; D.clear(); }
      const i = T.order.indexOf(p), n = fits(); if (i >= 0) { if (i < T.off) T.off = i; if (i >= T.off + n) T.off = i - n + 1; }
      say('#war/targets/' + p); all();
    }

    /* ── The list ── */
    /* Depots short of power, which anybody may take ships out of: said once, above the planets, while there are any. */
    const loose = door('wr-depot', 'Depots open to attack', () => { const d = window.ConsoleDepot && window.ConsoleDepot.openTo(); if (d && d.length) window.ConsoleDepot.open(d[0].guild_id); }); loose.hidden = true; list.insertBefore(loose, nav.nextSibling);
    if (window.ConsoleDepot) window.ConsoleDepot.all.follow(ctx, ['v'], () => {
      const d = window.ConsoleDepot.openTo(), n = d.reduce((k, x) => k + x.exposed_, 0); loose.hidden = !d.length; if (!d.length) return;
      const w = face(d[0].name_, null, 'fr-n'); w.classList.add('el'); const b = el('span', 'fr-words'); b.append(w, face(n0(n) + (n === 1 ? ' ship' : ' ships') + ' in its depot could be destroyed' + (d.length > 1 ? ', and ' + (d.length - 1) + ' more depots' : ''), 'destructive')); loose.replaceChildren(K.ic('wreckage', 'md', 'accent-destructive'), b, K.ic('chevron-right'));
    });
    /* The least ore worth looking at, beside the pages. */
    function leastOre() {
      const pick = el('select', 'sui-text-label en-pick wr-least'); pick.setAttribute('aria-label', 'Least ore'); for (const n of LEAST) { const o = el('option', null, n ? K.up(ore(n)) + ' ORE UP' : 'ANY ORE'); o.value = String(n); pick.append(o); } pick.value = String(least);
      pick.addEventListener('change', () => { least = Number(pick.value) || 0; try { localStorage.setItem(leastKey, String(least)); } catch (e) { /* for now only */ } T.off = 0; settle(true); if (!T.order.includes(T.sel)) choose(T.order[0]); all(); }); return pick;
    }
    const leastPick = leastOre();
    function paintNav() {
      const c = T.counts, count = { all: num(c.raidable), open: num(c.window_open), rivals: num(c.rivals), picked: num(c.picked) }; if (least && T.rows) for (const [id, , f] of FILTERS) count[id] = T.rows.filter(r => f(r) && enoughOre(r)).length; const key = JSON.stringify([count, T.filter, T.sort, !!T.rows, least]);
      if (key === keys.nav) return; keys.nav = key;
      nav.replaceChildren(...FILTERS.map(([id, word]) => { const x = door('wr-f' + (T.filter === id ? ' wr-on' : ''), low(id === 'picked' ? 'the Raid Order would send' : id) + ', ' + n0(count[id]), () => { T.filter = id; T.off = 0; settle(true); if (!T.order.includes(T.sel)) choose(T.order[0]); all(); }); x.setAttribute('aria-pressed', String(T.filter === id)); x.append(K.L(word), K.L(n0(count[id]), 'hint')); return x; }));
      const h = (id, word, wide) => { const x = door('wr-h ' + wide + (T.sort === id ? ' wr-on' : ''), 'Sort by ' + { best: 'likely ore a minute', ore: 'ore', odds: 'odds', time: 'time' }[id], () => { T.sort = id; T.off = 0; settle(true); all(); }); x.setAttribute('aria-pressed', String(T.sort === id)); x.append(small(word)); return x; };
      heads.replaceChildren(h('best', 'Best', 'wr-c0'), h('ore', 'Ore', 'wr-c1'), h('odds', 'Odds', 'wr-c2'), h('time', 'Time', 'wr-c3'));
    }
    function why(r) {
      const w = r.window || {};
      if (T.going.has(r.planet)) return ['Signing', 'primary'];
      if (there(r.planet)) return ['Raid on', 'primary'];
      if (T.sent.has(r.planet)) return [nameOf(T.sent.get(r.planet)) + ' sent', 'primary'];
      if (taken(r.planet)) return ['Being raided', 'warning'];
      if (w.open) return [OPEN[w.kind] || 'Open', 'body'];
      return [(r.standing === 'rival' ? 'Rival, shield ' : 'Shield ') + n0(num(r.shield)), 'hint'];
    }
    /* What stands in its way, and how many of theirs can shoot at the one who would go. */
    function hitBack(r, x) { const [t, tone] = why(r), h = tone === 'hint' || tone === 'body' ? hitOf(r.planet, x && x.who && x.who.id) : null; if (!h) return [t, tone]; const rival = /^Rival, s/.test(t), w = rival ? t.slice(7) : t; /* (the word the head says again goes last, where a narrow list cuts) */ return [(rival ? w[0].toUpperCase() + w.slice(1) : w) + ', ' + (num(h.hits) ? n0(num(h.hits)) + ' hit back' : 'none hit back') + (rival ? ', rival' : ''), tone]; }
    /* The several raids asked about stand in the list by themselves, each with who goes, until they are sent or let go. */
    const reviewing = () => !!(bulk && bulk.list && bulk.state !== 'read'), paged = () => (reviewing() ? bulk : T), listed = () => (reviewing() ? bulk.list.map(x => x.planet) : T.order);
    function paintRows() {
      const n = fits(), g = paged(), all1 = listed(), plan = reviewing() ? new Map(bulk.list.map(x => [x.planet, x])) : null; g.off = clamp(g.off || 0, 0, Math.max(0, all1.length - n));
      const view = all1.slice(g.off, g.off + n).map(p => T.by.get(p)).filter(Boolean);
      learnHits(view.map(r => [r.planet, ((plan && plan.get(r.planet) || {}).raider) || ((chosen(r.planet) || top(r.planet) || {}).who || {}).id]));
      learn(view.map(r => r.player), () => { if (ctx.alive()) { keys.rows = ''; paintRows(); keys.head = ''; paintHead(); } });
      const cells = view.map(r => { const o = Odds.of(r.planet), q = plan && plan.get(r.planet), x = q ? q.c : chosen(r.planet) || top(r.planet), wait = !q && o && o.busy; return [r, r.planet, label(r.planet, r.planet_name), nameOf(r.player), ...(q ? [nameOf(q.raider) + ' goes', 'primary'] : hitBack(r, x)), ore(oreOf(r)), wait ? '' : x ? pct(x.odds) : '—', wait ? '' : x ? mins(x.secs) : '—', x && x.odds < Odds.FLOOR, r.planet === T.sel, faceOf(r.player)]; });
      const key = JSON.stringify([cells.map(c => c.slice(1)), n, g.off, T.err, all1.length, !!T.rows, T.filter, plan && [bulk.state, bulk.home]]);
      if (key === keys.rows) return; keys.rows = key;
      const had = body.contains(document.activeElement) && document.activeElement !== body;
      body.replaceChildren(...cells.map(c => {
        const [r, p, name, who, reason, tone, o, od, tm, weak, on, pfp] = c, x = door('wr-row' + (on ? ' wr-on' : '') + (weak ? ' wr-weak' : ''), name + ', ' + o + ' ore, odds ' + (od || 'being worked out') + ', ' + (tm || '') + ', ' + reason, () => choose(p));
        x.setAttribute('role', 'option'); x.setAttribute('aria-selected', String(on)); x.dataset.planet = p; x.tabIndex = on ? 0 : -1;
        const words = el('span', 'fr-words'), t = K.L(K.up(K.places.name(p) || who || name)), s1 = face((plan ? '' : K.places.name(p) ? who + ', ' : '') + (plan ? reason : lower(reason)), tone === 'body' ? null : tone); if (!K.places.name(p)) s1.textContent = low(reason); s1.title = s1.textContent; /* (a rival is the last word: the tab, the head and the title keep it) */ s1.textContent = s1.textContent.replace(/( hit back), rival$/, '$1'); t.classList.add('el'); if (t.textContent.length > 16) t.classList.add('wr-slim'); s1.classList.add('el'); words.append(t, s1);
        const big = figure(el('span', 'fr-n wr-c1'), o), od1 = K.L(od, weak ? 'hint' : ''), tm1 = small(tm, 'hint'); od1.classList.add('wr-c2'); tm1.classList.add('wr-c3'); if (!od) od1.classList.add('wr-wait');
        x.append(K.pp(pfp, 32), words, big, od1, tm1); return x;
      }));
      if (!cells.length) body.replaceChildren(T.rows ? row('wr-none', K.L(T.filter === 'picked' ? 'THE RAID ORDER PICKS NONE' : least ? 'NONE HOLDS ' + K.up(ore(least)) : 'NO TARGET', 'hint')) : T.err ? row('wr-none', K.L('TARGETS NOT READ', 'warning'), face(T.err, 'hint'), btn('TRY AGAIN', '', refresh)) : row('wr-none', K.L('READING TARGETS', 'hint')));
      if (had) { const x = body.querySelector('.wr-on'); if (x) x.focus({ preventScroll: true }); }
      foot.classList.toggle('wr-review', !!plan);
      const m = all1.length, more = !plan && num(T.counts[{ all: 'raidable', open: 'window_open', rivals: 'rivals', picked: 'picked' }[T.filter]]) > m || (!!least && (T.rows || []).length >= 500), old = T.at ? Date.now() - T.at : null, from = face(m ? n0(g.off + 1) + ' to ' + n0(Math.min(m, g.off + n)) + ' of ' + (more ? 'the ' + n0(m) + ' richest' : n0(m)) : '', 'hint');
      const page = (word, d, off) => { const x = door('wr-pg', word, () => { g.off = clamp(g.off + d * n, 0, Math.max(0, m - n)); all(); }); x.append(K.ic(d < 0 ? 'chevron-left' : 'chevron-right')); if (off) x.classList.add('wr-off'); return x; };
      if (plan) { const no = door('wr-look', 'Send none of these', () => { bulk = null; all(); }), w = face(bulk.home || '\u00a0', bulk.home ? 'warning' : 'hint'); no.append(K.L('CANCEL', 'accent')); w.classList.add('wr-two'); w.title = w.textContent; foot.replaceChildren(...(m > n ? [page('Earlier', -1, g.off <= 0), page('More', 1, g.off + n >= m)] : []), w, K.sp(), ...(bulk.state === 'sure' ? [no] : [])); return; }
      /* (the picker stays where it is: taken out and put back, its open list would shut) */
      const kept = foot.contains(leastPick) && (m || least), parts = [page('Earlier targets', -1, T.off <= 0), from, page('More targets', 1, T.off + n >= m), K.sp()], tail = [...(T.looking ? [small('Looking', 'hint')] : old !== null && old > LOOK_MS ? [face('Seen ' + K.ago(T.at).toLowerCase() + ' ago', 'warning'), (() => { const x = door('wr-look', 'Look for targets again', look); x.append(K.L('LOOK AGAIN', 'accent')); return x; })()] : [])];
      if (kept) { for (const n of [...foot.childNodes]) if (n !== leastPick) n.remove(); leastPick.before(...parts); leastPick.after(...tail); } else foot.replaceChildren(...parts, ...(m || least ? [leastPick] : []), ...tail);
    }
    body.addEventListener('wheel', e => { e.preventDefault(); const d = Math.sign(e.deltaY); if (!d || Math.abs(e.deltaY) < 3) return; const t = Date.now(); if (t - (body._w || 0) < 45) return; body._w = t; const g = paged(); g.off = clamp((g.off || 0) + d, 0, Math.max(0, listed().length - fits())); paintRows(); ask(); }, { passive: false });
    body.addEventListener('keydown', e => { const d = { ArrowDown: 1, ArrowUp: -1, PageDown: fits(), PageUp: -fits() }[e.key]; if (!d) return; e.preventDefault(); e.stopPropagation(); choose(T.order[clamp(T.order.indexOf(T.sel) + d, 0, T.order.length - 1)]); const x = body.querySelector('.wr-on'); if (x) x.focus({ preventScroll: true }); });

    /* ── Several at once: the targets worth most, a raider each, whatever the list is sorted by ── */
    function many() {
      if (bulk && bulk.list) return bulk.list;
      const used = away(), out = [], worth = T.order.map(p => [Odds.worth(oreOf(T.by.get(p) || { planet: p }), top(p)), p]).filter(x => x[0] !== null).sort((a, b) => b[0] - a[0] || (a[1] < b[1] ? -1 : 1));
      for (const [, p] of worth) { if (out.length >= T.best) break; if (T.going.has(p) || T.sent.has(p) || there(p) || taken(p)) continue; const c = choices(p, used)[0]; if (!c || c.odds < Odds.FLOOR) continue; used.add(c.who.id); out.push({ planet: p, raider: c.who.id, c, ore: oreOf(T.by.get(p)) || 0 }); }
      return out;
    }
    /* The richest page still being weighed: what is best is only best so far. */
    const weighing = () => (T.rows || []).slice(0, 30).some(r => { const o = Odds.of(r.planet); return !o || o.busy; });
    function paintSend() {
      const list = many(), n = list.length, st = bulk && bulk.state, likely = list.reduce((k, x) => k + x.ore * x.c.odds, 0), toll = n ? Odds.toll(list.map(x => x.c)) : 0, busy = weighing(), f = Odds.field();
      const none = !T.rows ? (T.err ? ['NOT READ', 'warning', ''] : ['READING', 'hint', '']) : busy ? ['WEIGHING', 'hint', ''] : !f ? ['NO ODDS', 'warning', ''] : ['NONE LIKELY', 'hint', f.n ? '' : 'Nobody free to send'];
      const key = JSON.stringify([T.best, list.map(x => x.planet + x.raider), Math.round(likely), toll, busy, n ? 0 : none, bulk && [st, bulk.words]]); if (key === keys.send) return; keys.send = key;
      const step = (word, d, off) => { const x = door('wr-pg' + (off || st === 'busy' || st === 'read' ? ' wr-off' : ''), word, () => { if (bulk && (bulk.state === 'busy' || bulk.state === 'read')) return; T.best = clamp(T.best + d, 2, 9); bulk = null; all(); }); x.append(K.ic(d < 0 ? 'chevron-left' : 'chevron-right')); return x; };
      const words = el('span', 'fr-words'), l1 = K.L(n ? ore(Math.round(likely)) + ' ORE' : none[0], n ? '' : none[1]); l1.classList.add('el');
      const l2 = bulk && bulk.words ? face(bulk.words, st === 'bad' ? 'destructive' : 'warning') : face(n ? 'About ' + n0(toll) + (toll === 1 ? ' ship' : ' ships') + (busy ? ', so far' : '') : none[2], 'hint'); l2.classList.add(st === 'bad' ? 'wr-two' : 'el'); l2.title = n && !(bulk && bulk.words) ? 'Likely ore, and the ships it may cost' : l2.textContent; words.append(l1, l2);
      const b1 = btn(st === 'sure' ? 'YES, SEND ' + n : st === 'busy' ? 'SIGNING' : n ? 'SEND ' + n : 'SEND', st === 'sure' ? 'primary' : '', sendMany); K.disable(b1, !n || st === 'busy' || st === 'read');
      send.replaceChildren(row('wr-step', step('Fewer', -1, T.best <= 2), K.L('BEST ' + T.best), step('More', 1, T.best >= 9)), words, b1);
    }
    async function sendMany() {
      const was = bulk;
      if (was && (was.state === 'busy' || was.state === 'read')) return;
      if (!was || was.state !== 'sure') {
        bulk = null; const list = many(); if (!list.length) return;
        const mine = bulk = { list, state: 'read', words: 'Reading the plan', off: 0 }; all();
        try {
          const preview = await S.previewBulkRaid(list.map(x => ({ planet: x.planet, raider: x.raider }))); if (bulk !== mine) return;
          if (!preview || preview.refusal) throw Error((preview && preview.refusal && preview.refusal.words) || 'No plan for these.');
          const says = k => { const e = (preview.effect || []).find(x => x && x.label === k); return e ? String(e.value).split(' · ') : []; }, h = says('Home');
          bulk = { list, state: 'sure', off: 0, at: Date.now(), preview, home: h.length ? K.places.words([h[0], ...h.slice(1).filter(x => /at risk/.test(x))].join(', ')) : '', words: num(preview.signatures) ? n0(num(preview.signatures)) + (num(preview.signatures) === 1 ? ' signature' : ' signatures') : n0(list.length) + ' raids' };
        } catch (e) { if (bulk !== mine) return; bulk = { state: 'bad', words: K.places.words(err(e)) }; }
        if (ctx.alive()) all(); return;
      }
      if (Date.now() - was.at < READ_MS) return;
      const pairs = was.list.map(x => ({ planet: x.planet, raider: x.raider })); let left1 = 0;
      for (const x of pairs) T.going.set(x.planet, x.raider);
      bulk = Object.assign({}, was, { state: 'busy', words: 'Signing' }); all();
      try {
        const r = await S.submitBulkRaid({ pairs, operator: await me(), preview: was.preview }, () => true);
        /* One that stopped part-way still sent the ones before it, in the order asked. */
        left1 = r && r.ok !== false ? pairs.length : r && Array.isArray(r.fleets) ? r.fleets.length : 0;
        if (!r || r.ok === false) throw Error((r && r.refusal && r.refusal.words) || 'Not sent.');
        bulk = null;
      } catch (e) { bulk = { state: 'bad', words: K.places.words(err(e)) }; }
      pairs.forEach((x, i) => { T.going.delete(x.planet); if (i < left1) mark(x.planet, x.raider); });
      if (left1) { Live.poke('war'); Live.poke('raids'); }
      if (ctx.alive()) all();
    }

    /* ── The one picked ── */
    function paintHead() {
      const r = T.sel && rowOf(T.sel), c = r && chosen(T.sel), o = r && Odds.of(T.sel);
      const at = r && there(T.sel), out = r && (T.going.get(T.sel) || T.sent.get(T.sel)), goes = at ? at.mine : out || (c && c.who.id);
      const f = Odds.field(), sh = c && f && !at && !out ? f.shapes[c.i] : null, ships = sh ? (sh.side.structs || []).filter(s => !s.destroyed).length : 0;
      const key = JSON.stringify([T.sel, r && [oreOf(r), r.name, r.guild, r.player && faceOf(r.player), nameOf(r.player), tagOf(r.player)], !!at, out, goes && [goes, nameOf(goes), !!faceOf(goes)], ships, r && label(r.planet, r.planet_name), r && K.places.name(r.planet)]);
      if (key === keys.head) return; keys.head = key;
      if (!r) { head.replaceChildren(row('wr-vs')); return; }
      if (goes) learn([goes], () => { keys.head = ''; if (ctx.alive()) paintHead(); });
      const mineW = el('span', 'fr-words'), m1 = bigName(goes ? K.up(nameOf(goes)) : !o || o.busy || o.err ? '' : 'NOBODY'), m2 = face(at ? 'Is there now' : out ? (T.going.has(T.sel) ? 'Signing' : 'On the way') : c ? ships + (ships === 1 ? ' ship, ' : ' ships, ') + ore(num(c.who.ore)) + ' home'   : !o || o.busy ? 'Weighing your raiders' : o.err ? 'Your raiders were not weighed' : 'No raider can go', at || out ? 'primary' : 'hint'); m1.classList.add('el'); m2.classList.add('el'); mineW.append(m1, m2);
      const mid = el('span', 'wr-prize'); mid.append(figure(el('span', 'cm-big'), ore(oreOf(r))), small('Ore to take' + (melt(oreOf(r)) && document.documentElement.dataset.tall !== 'short' ? ', ' + melt(oreOf(r)) : ''), 'hint'));
      const themW = el('span', 'fr-words wr-end'), t1 = bigName(K.up(K.places.name(r.planet) || nameOf(r.player))), t2 = el('span', 'wr-line'); t1.classList.add('el'); if (K.places.name(r.planet)) { const q = face(nameOf(r.player), 'destructive'); q.classList.add('el'); q.title = q.textContent; t2.append(q); } const tag = tagOf(r.player); if (tag) t2.append(face(tag, 'hint')); if (r.standing === 'rival') t2.append(face('Rival', 'destructive')); themW.append(t1, t2);
      const them = door('wr-who', 'Open ' + nameOf(r.player), () => window.Shell.open(r.player)); them.append(themW, K.pp(faceOf(r.player), 48));
      const mine = goes ? door('wr-who', 'Open ' + nameOf(goes), () => window.Shell.open(goes)) : el('span', 'wr-who'); mine.append(K.pp(goes && faceOf(goes), 48), mineW);
      head.replaceChildren(row('wr-vs', mine, mid, them));
    }
    function paintStage() {
      const r = T.sel && rowOf(T.sel), o = r && Odds.of(T.sel), c = r && chosen(T.sel), f = Odds.field(), side = o && o.side, sh = c && f ? f.shapes[c.i] : null;
      const key = JSON.stringify([T.sel, c && c.i, side && side.height, !!side, o && o.err, !r && [!!T.rows, T.rows && T.rows.length, T.looking]]); if (key === keys.stage) return; keys.stage = key;
      board.set({ left: sh ? Field.units(sh.side.structs, 'attacker').filter(u => !u.dead) : [], right: side ? Field.units(side.structs, 'defender').filter(u => !u.dead || u.cmd) : [] });
      cv.setAttribute('aria-label', side ? 'Your fleet at the left, theirs at the right' : 'Not read yet');
      note.replaceChildren(...(!r ? (T.rows && !T.rows.length && !T.looking ? [K.L('NOBODY TO RAID NOW'), btn('LOOK AGAIN', '', look)] : []) : o && o.err ? [K.L('THE FLEETS WERE NOT READ', 'warning'), face(o.err, 'hint'), btn('TRY AGAIN', '', () => { Odds.forget(T.sel); ask(); all(); })] : !side ? [K.L('READING THE FLEETS')] : [])); note.hidden = !note.childNodes.length;
    }
    cv.addEventListener('mousemove', e => { const u = board.under(e); tip.hidden = !u; if (!u) return; tip.replaceChildren(row('fr-words', K.L(K.up(u.name)), face([u.dead ? 'Destroyed' : u.off ? 'Off' : u.health !== null ? u.health + ' health' : '', u.hidden ? 'hidden' : ''].filter(Boolean).join(', ') || '\u00a0', u.dead || u.off ? 'warning' : 'hint'))); const p = board.at(u.id); tip.style.left = clamp(p.x + (p.right ? -110 : p.sz + 6), 4, Math.max(4, cv.clientWidth - 150)) + 'px'; tip.style.top = clamp(p.y + 8, 4, cv.clientHeight - 44) + 'px'; });
    cv.addEventListener('mouseleave', () => { tip.hidden = true; });

    function paintDeal() {
      const p = T.sel, r = p && rowOf(p), o = r && Odds.of(p), on = r && there(p), busy = T.going.get(p), sent = busy || T.sent.get(p), other = r && taken(p), told = D.told(p), asking = !!(bulk && bulk.list), list = r && !on && !sent ? picksOf(p) : [], c = list.length ? chosen(p) : null;
      if (!on && c && !sent) { D.want(p, c.who.id); learnHits([[p, c.who.id]]); } else D.want('', '');
      const v = D.plan && D.plan.v, refused = D.refused(), w = r && r.window, bg = Live.state.war.v && (Live.state.war.v.targets || []).find(x => x && x.planet_id === p), quiet = bg ? quietFor(num(bg.blocks_since_action)) : null;
      const key = JSON.stringify([p, list.map(x => [x.tag, x.who.id, nameOf(x.who.id), !!faceOf(x.who.id), pct(x.odds), span(x.lost), mins(x.secs)]), c && c.who.id, !!on, sent, !!busy, other, asking, D.armed, told, refused, v && v.effect, o && [o.busy, o.err], w && w.words, quiet && Math.round(quiet / 600), list.length, hitWords(c && hitOf(p, c.who.id))]); if (key === keys.deal) return; keys.deal = key;
      pickRow.replaceChildren(...list.map(x => {
        const is = c && x.who.id === c.who.id, n = door('wr-pick' + (is ? ' wr-on' : ''), low(x.tag.toLowerCase()) + ', ' + nameOf(x.who.id) + ', odds ' + pct(x.odds) + ', ships lost ' + span(x.lost) + ', ' + mins(x.secs), () => { T.pick = x.who.id; D.clear(p); say('#war/targets/' + p + '/' + x.who.id); all(); }); n.setAttribute('aria-pressed', String(!!is));
        const words = el('span', 'fr-words'), nm = face(nameOf(x.who.id), 'hint'); nm.classList.add('el'); words.append(K.L(x.tag), nm);
        const fig = (big, sub) => { const q = el('span', 'wr-fig'); q.append(el('span', 'fr-n', big), small(sub, 'hint')); return q; };
        n.append(row('wr-pt', K.pp(faceOf(x.who.id), 32), words), row('wr-figs', fig(pct(x.odds), 'Odds'), fig(span(x.lost), 'Ships lost'), fig(mins(x.secs), 'To land'))); return n;
      }));
      if (on || sent) pickRow.replaceChildren(row('wr-none', K.L(K.up(nameOf(on ? on.mine : sent)) + (on ? ' IS THERE NOW' : busy ? ', SIGNING' : ' IS ON THE WAY'), 'primary')));
      else if (r && !list.length) pickRow.replaceChildren(row('wr-none', o && o.busy ? K.L('WEIGHING YOUR RAIDERS', 'hint') : o && o.all ? K.L(Odds.field() && Odds.field().n ? 'EVERY RAIDER IS OUT' : 'NO RAIDER CAN GO', 'warning') : K.L(o && o.err ? 'NO ODDS' : 'READING', 'hint'), ...(o && o.all && !Odds.field().n ? [face(Object.entries(Odds.field().held).map(([k, n]) => n0(n) + ' ' + k).join(', '), 'hint')] : [])));
      if (!r) { say1.replaceChildren(); return; }
      const open = w && w.open, l1 = el('span', 'cm-why', open ? 'Open: ' + lower(OPEN[w.kind] || 'Shield down') + '.' : 'Shield ' + n0(num(r.shield)) + '.' + (document.documentElement.dataset.frame === 'lap' && c && hitOf(p, c.who.id) ? '' : ' Their Command Ship falls first.')); const hw = c ? hitWords(hitOf(p, c.who.id)) : '', l3 = hw ? face(hw) : null; if (l3) { l3.classList.add('wr-two'); l3.title = hw; }
      const cost = D.costs(), l2 = told ? face(told.words, told.tone) : on || sent ? face('\u00a0') : refused ? face(K.places.words(refused), 'warning') : other || cost.length ? face([other ? WAIT : null, ...cost.map(low)].filter(Boolean).join('. '), 'warning') : face([quiet !== null && quiet > 3600 ? 'Quiet ' + K.span(quiet).toLowerCase() : null, (/\d[\d,]* signatures?/.exec(String((v && v.signs_words) || '')) || [])[0]].filter(Boolean).join('. ') || '\u00a0', 'hint'); l2.classList.add('wr-two'); l2.title = l2.textContent;
      const weak = c && c.odds < Odds.FLOOR, ask2 = weak || cost.length > 0 || !!other;
      const doors = row('wr-doors', ...[['planet', 'Map', () => window.Shell.map(p)], ['raid', 'Test it', go('#sim/' + (open ? 'raid/' : 'siege/') + p + (c ? '/' + c.who.id : ''))], ['phone', 'Message', () => window.Shell.talk(r.player)]].map(([i, t, f1]) => { const x = door('wr-door', t, f1); x.append(K.ic(i), small(t)); return x; }));
      const b1 = busy ? btn('SIGNING', '', () => {}, 'wr-go') : on || sent ? btn('WATCH', 'primary', go('#war/fights/' + p), 'wr-go') : btn(D.armed ? 'YES, SEND ANYWAY' : c ? 'SEND ' + K.up(nameOf(c.who.id)) : 'SEND', D.armed ? 'destructive' : weak || other ? 'secondary' : 'primary', () => D.send(ask2), 'wr-go');
      K.disable(b1, !!busy || (!(on || sent) && (!c || !v || !!refused || asking))); b1.title = b1.textContent;
      say1.replaceChildren(row('fr-words', l1, ...(l3 ? [l3] : []), l2), doors, b1);
    }
    /* ── What can hit the raider who would go: by raider and planet, kept two minutes ── */
    const hitKey = (p, who) => p + '|' + who, hitOf = (p, who) => { const h = who && HITS.get(hitKey(p, who)); return h && h.v; };
    function learnHits(pairs) {
      const now = Date.now(), by = new Map();
      for (const [p, who] of pairs) { if (!who) continue; const h = HITS.get(hitKey(p, who)); if (h && now - h.at < 120000) continue; HITS.set(hitKey(p, who), { v: h ? h.v : null, at: now }); if (!by.has(who)) by.set(who, []); by.get(who).push(p); }
      for (const [who, list] of by) Promise.resolve(S.hitsUs(who, list)).then(d => { for (const h of (d && d.rows) || []) if (h && h.planet && num(h.hits) !== null) HITS.set(hitKey(h.planet, who), { v: h, at: Date.now() }); soon(); }, () => { for (const p of list) if (!hitOf(p, who)) HITS.delete(hitKey(p, who)); });
    }
    /* "3 can hit your ships, 2 in the air, and 1 cannon." */
    function hitWords(h) {
      if (!h) return ''; const n = num(h.hits), g = num(h.cannons) || 0, top_ = Object.entries(h.by_ambit || {}).sort((a, b) => b[1] - a[1])[0], place = { space: 'in space', air: 'in the air', land: 'on land', water: 'on water' };
      const guns = g ? n0(g) + (g === 1 ? ' cannon' : ' cannons') : '';
      if (!n) return guns ? 'Only ' + guns + ' can hit your ships.' : 'None of theirs can hit your ships.';
      return n0(n) + ' can hit your ships' + (top_ && place[top_[0]] ? ', ' + (top_[1] < n ? n0(top_[1]) + ' ' : n > 1 ? 'all ' : '') + place[top_[0]] : '') + (guns ? ', and ' + guns : '') + '.';
    }
    /* ── Reading ── */
    function ask() {
      if (!T.rows && !T.sel) return;
      const n = fits(), byOre = (T.rows || []).slice(0, FIRST).map(r => r.planet), seen = T.order.slice(T.off, T.off + n);
      Odds.want([...new Set([T.sel, ...seen, ...byOre].filter(Boolean))]);
    }
    function odds() {
      if (!ctx.alive()) return;
      /* Until the page on show is weighed the likely raids rise and the unlikely sink as each answer comes, unless the
         pointer or the keys are on the list. After that the order stands. Where the richest are all unlikely, what rises
         in their place is not weighed yet: it is asked for too, up to WEIGH planets. */
      if (!T.ranked && T.rows && T.rows.length) {
        const known = p => { const o = Odds.of(p); return !!o && !o.busy; }, next = ranking().slice(0, fits()), n = T.rows.reduce((k, r) => k + (known(r.planet) ? 1 : 0), 0);
        const done = T.rows.slice(0, 30).every(r => known(r.planet)) && (next.every(known) || n >= WEIGH), weak = p => { const b = top(p); return !!b && b.odds < Odds.FLOOR; };
        if (done || !(body.matches(':hover') || body.contains(document.activeElement))) {
          const own_ = !T.own && !PLANET.test(ctx.rest[0] || ''); settle(true); if (done) { T.ranked = true; T.off = 0; }
          if (own_ && T.order.length && (done || !T.sel || weak(T.sel))) T.sel = T.order[0];
        }
        if (!done && next.some(p => !Odds.of(p))) Odds.want(next);
      }
      soon();
    }
    let timer = null; const soon = () => { if (!timer) timer = setTimeout(() => { timer = null; all(); }, 40); };
    function all() { if (!ctx.alive()) return; tidy(); if (!T.sel && T.order.length) T.sel = T.order[0]; paintNav(); paintRows(); paintHead(); paintStage(); paintDeal(); paintSend(); }
    async function refresh() { await readTargets(); if (!ctx.alive()) return; ask(); all(); }
    async function look() { if (T.looking) return; T.looking = true; keys.rows = ''; all(); try { await S.warLook(); T.ranked = false; } catch (e) { /* what the last look found still stands, with its age */ } T.looking = false; keys.rows = ''; if (ctx.alive()) await refresh(); }
    const offs = [Odds.watch(odds), Live.watch(soon)], again = setInterval(() => { if (!document.hidden) refresh(); }, 60000), size = () => { keys = {}; soon(); };
    window.addEventListener('fr-size', size); if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (ctx.alive()) size(); });
    ctx.cleanup(() => { offs.forEach(f => f()); clearInterval(again); clearTimeout(timer); D.stop(); window.removeEventListener('fr-size', size); board.stop(); Odds.stop(); });
    all(); refresh().then(() => { if (ctx.alive() && T.at && Date.now() - T.at > LOOK_MS) look(); });
  }

  /* ── Fights ────────────────────────────────────────────────────────────────────────────────────────────────── */
  const END = { mine: { raidSuccessful: ['ORE WON', 'primary'], attackerDefeated: ['COMMAND SHIP LOST', 'destructive'], attackerRetreated: ['CALLED HOME', 'warning'], demilitarized: ['RAID VOIDED', 'warning'] }, us: { raidSuccessful: ['THEY TOOK THE ORE', 'destructive'], attackerDefeated: ['HELD', 'primary'], attackerRetreated: ['THEY LEFT', 'primary'], demilitarized: ['RAID VOIDED', 'primary'] } };
  const finished = () => ((Live.state.raids.v && Live.state.raids.v.raids) || []).filter(r => r && ENDED.includes(r.status) && ['attacker', 'defender', 'both'].includes(r.our_side)).sort((a, b) => b.updated_ms - a.updated_ms);
  const endOf = r => END[r.our_side === 'attacker' || r.our_side === 'both' ? 'mine' : 'us'][r.status] || ['ENDED', 'hint'];
  const homes = new Map();
  /* Where a player lives now: whom you hit back, and where. They move, so it is asked again after two minutes. */
  function homeOf(id, then) { if (!PLAYER.test(id || '')) return null; const h = homes.get(id); if (h && Date.now() - h.at < 120000) return h.v; homes.set(id, { v: h ? h.v : null, at: Date.now() }); Promise.resolve(S.objectSummaries([id])).then(d => { const r = ((d && d.refs) || []).find(x => x && x.id === id); homes.set(id, { v: (r && PLANET.test(r.planet_id || '') && r.planet_id) || null, at: Date.now() }); then(); }).catch(() => homes.delete(id)); return h ? h.v : null; }

  /* What is being switched off, by planet: one press, one signature. */
  const cutting = new Map();

  /* One finished raid played on a board: its own shots with its own ships, or the planet it left when nobody fired. */
  async function playback(board, r, alive, say) {
    const us = r.our_side === 'attacker' || r.our_side === 'both', d = await S.raidReplay(r.planet_id, r.updated_ms), shots = (d && d.attacks) || [];
    if (!alive()) return null;
    const side = Field.cast(shots, new Set([r.attacker]));
    board.halt(); board.set(us ? { left: side.attackers, right: side.defenders } : { left: side.defenders, right: side.attackers });
    const run = () => { if (!alive()) return; if (say) say(true); board.halt(); board.set(us ? { left: side.attackers, right: side.defenders } : { left: side.defenders, right: side.attackers }); board.shots(shots, { gap: 120, each: 720, done: () => { if (alive() && say) say(false); } }); };
    return { shots, run, side, d };
  }

  function fights(ctx) {
    const root = el('div', 'cm wr'), a = chunk('wr-fightc', true), b = chunk('wr-sidec');
    const head = scr('wr-head'), stageBox = scr('wr-stage'), cv = el('canvas', 'wr-cv'), band = el('div', 'wr-band'), note = el('div', 'cm-note'), low1 = scr('wr-low'), race = el('div', 'wr-race'), blow = el('canvas', 'wr-blows'), acts = el('div', 'wr-acts'), stat = el('div', 'wr-stat');
    cv.setAttribute('role', 'img'); blow.setAttribute('role', 'img'); stageBox.append(cv, band, note); low1.append(race, blow, acts, stat); a.append(head, stageBox, low1);
    const foe = scr('wr-foe'), others = scr('wr-others'); b.append(foe, others);
    root.append(panel('wr-main', a, b)); ctx.host.append(root);
    let sel = PLANET.test(ctx.rest[0] || '') ? ctx.rest[0] : null, f = null, snap = null, blows = [], stop = null, turn = 0, keys = {}, ended = null, replay = null, playing = false, readAt = 0, was = null;
    const board = Field.board(cv, { pips: true, onHit: () => { keys.race = ''; paintRace(); } });
    const structs = side => ((snap && snap.structs) || []).filter(x => x && x.built !== false && x.side === side), mineSide = () => (f && f.us ? 'defender' : 'attacker'), alive = turnNow => () => ctx.alive() && turnNow === turn;
    const cmdOf = side => structs(side).find(x => x.is_command) || null;

    function pick(planet) {
      const next = Live.fights().find(x => x.planet === planet) || null;
      turn++; if (stop) { stop(); stop = null; }
      sel = planet; f = next; was = next; snap = null; blows = []; ended = null; replay = null; playing = false; keys = {}; stat.replaceChildren(); board.halt(); board.set({});
      if (f) { say('#war/fights/' + planet); follow(planet, turn); }
      all();
    }
    async function read(planet, my) {
      try { const v = await S.raidState(planet); if (my !== turn || !ctx.alive()) return; take(v && v.snapshot ? v.snapshot : null, (v && v.reason) || ''); } catch (e) { if (my === turn && ctx.alive() && !snap) { note.replaceChildren(K.L('THE FIGHT WAS NOT READ', 'warning'), face(err(e), 'hint'), btn('TRY AGAIN', '', () => read(planet, my))); note.hidden = false; } }
    }
    function take(s, why) {
      if (!s || !Array.isArray(s.structs)) { if (!snap && why) { note.replaceChildren(K.L('NOTHING TO SEE YET', 'hint'), face(low(K.places.words(why)), 'hint')); note.hidden = false; } return; }
      snap = s; readAt = Date.now(); note.hidden = true;
      board.set({ left: Field.units(s.structs, mineSide()), right: Field.units(s.structs, f && f.us ? 'attacker' : 'defender') });
      if (ENDED.includes(s.raid_status) && f) finish(s.raid_status, null);
      all();
    }
    async function follow(planet, my) {
      note.replaceChildren(K.L('READING THE FIGHT', 'hint')); note.hidden = false;
      read(planet, my);
      /* What was fired before this was opened, from the planet's own record. */
      Promise.resolve(S.raidLog(planet)).then(d => { if (my !== turn || !ctx.alive()) return; const from = (f && f.since) || Date.now() - 36e5; const old = ((d && d.rows) || []).filter(r => r && r.category === 'struct_attack').map(r => ({ t: Date.parse(r.date + 'T' + r.time + 'Z'), ours: !!own(r.actor), kill: /DESTROYED/.test(r.detail || ''), dmg: num((/, (\d+) dmg/.exec(r.detail || '') || [])[1]) || 0 })).filter(x => x.t >= from - 60000 && !blows.some(q => Math.abs(q.t - x.t) < 900)); blows = old.concat(blows).sort((p, q) => p.t - q.t); blowStage.draw(); }).catch(() => { /* the blows start from now */ });
      try {
        const off = await S.watchRaid(planet, (kind, p) => {
          if (my !== turn || !ctx.alive()) return;
          if (kind === 'raid-snapshot') take(p && p.snapshot ? p.snapshot : p, '');
          else if (kind === 'raid-attacks') { const list = (p && p.attacks) || []; for (const x of list) { const ours = !!own(x.attacker_player) || structs(mineSide()).some(u => u.id === x.attacker_id); blows.push({ t: num(x.at_ms) || Date.now(), ours, kill: (x.shots || []).some(s => s.targetDestroyed || s.blockerDestroyed), dmg: (x.shots || []).reduce((n, s) => n + (num(s.damageDealt) || 0), 0) }); } board.shots(list, { gap: 200, each: 900 }); blowStage.draw(); }
          else if (kind === 'raid-delta') { if (Date.now() - readAt > 1500) read(planet, my); }
          else if (kind === 'raid-detached') { if (stop) { stop = null; } }
        });
        if (my !== turn || !ctx.alive()) off(); else stop = () => { try { Promise.resolve(off()).catch(() => {}); } catch (e) { /* already gone */ } };
      } catch (e) { /* no live line: the timer below still reads it */ }
    }
    /* A fight that is over stays on show, saying how, until something else is picked. */
    function finish(st, oreTaken) { if (ended && ended.status === st) return; const w = f || was; ended = { f: w, status: st, ore: oreTaken === null && w ? w.ore : oreTaken }; if (stop) { stop(); stop = null; } Live.poke('raids'); Live.poke('war'); keys = {}; }

    /* ── The head: who against whom, and the one clock ── */
    const shown = () => (f || (ended && ended.f)) || null;
    /* The planet's own reading of its ore, once there is one: the lists read it less often. */
    const oreNow = g => (f && g === f && snap && num(snap.stored_ore) !== null ? num(snap.stored_ore) : g.ore);
    const FEEDS = ['needs', 'war', 'raids'], unread = () => FEEDS.some(k => Live.state[k].err), unsaid = () => FEEDS.some(k => !Live.state[k].v), again1 = () => FEEDS.forEach(k => Live.poke(k));
    function paintHead() {
      const g = shown(), r = replay && replay.r, mineId = g ? g.mine : r ? (r.our_side === 'defender' ? r.defender : r.attacker) : null, foeId = g ? g.theirs || (snap && (g.us ? snap.raider_id : snap.owner)) : r ? (r.our_side === 'defender' ? r.attacker : r.defender) : null, planet = g ? g.planet : r && r.planet_id;
      if (!planet) { const no = unread(); head.replaceChildren(row('wr-vs', el('span', 'wr-name' + (no ? ' sui-text-warning' : ''), no ? 'FIGHTS NOT READ' : unsaid() ? 'READING THE FIGHTS' : 'NO FIGHT ON'))); keys.head = ''; return; }
      learn([mineId, foeId].filter(Boolean), () => { if (ctx.alive()) { keys = {}; all(); } });
      const n = side => { const l = structs(side).filter(x => x.category !== 'planet'); return l.length ? l.filter(x => !x.destroyed).length + ' of ' + l.length + ' ships' : ''; };
      const word = ended ? '' : g ? { raid: g.us ? 'RAID' : 'RAIDING', proof: 'PROOF', siege: 'SIEGE', going: 'ON THE WAY', home: 'COMING HOME' }[g.state] : K.ago(r.updated_ms).toUpperCase() + ' AGO';
      const key = JSON.stringify([planet, mineId, foeId, nameOf(mineId), nameOf(foeId), !!faceOf(mineId), !!faceOf(foeId), g && !r ? [n('attacker'), n('defender')] : 0, word, label(planet), g ? oreNow(g) : r.seized_ore, g && !ended && F.clockWords(g) === null, tagOf(foeId), !!ended]);
      if (key === keys.head) return tick(); keys.head = key;
      const who = (id, end, sub, tone) => { const x = door('wr-who', 'Open ' + nameOf(id), () => id && window.Shell.open(id)), w = el('span', 'fr-words' + (end ? ' wr-end' : '')), t = bigName(K.up(nameOf(id) || 'NOT KNOWN')); t.classList.add('el'); w.append(t, face(sub || '\u00a0', tone || 'hint')); if (end) x.append(w, K.pp(faceOf(id), 48)); else x.append(K.pp(faceOf(id), 48), w); return x; };
      const mid = el('span', 'wr-prize'), clock = g && !ended ? F.clockWords(g) : null, big = el('span', (clock ? 'cm-big' : 'fr-n') + (g && g.us && !ended ? ' sui-text-destructive' : ''), clock ? K.up(clock) : ended ? K.up(label(planet)) : word); big.dataset.clock = '1';
      const got = g ? oreNow(g) : num(r.seized_ore), sub1 = face([ended ? '' : label(planet), g || got ? ore(got) + ' ore' + (g ? '' : ' taken') : ''].filter(Boolean).join(', '), 'hint'); mid.append(big, sub1);
      head.replaceChildren(row('wr-vs', who(mineId, false, g ? n(mineSide()) : 'Yours'), mid, who(foeId, true, [tagOf(foeId), g ? n(g.us ? 'attacker' : 'defender') : ''].filter(Boolean).join(', '), 'destructive')));
    }
    function tick() { const g = f; if (!g || ended) return; const x = head.querySelector('[data-clock]'), c = F.clockWords(g); if (!x) return; if ((c === null) === x.classList.contains('cm-big')) { keys.head = ''; paintHead(); return; } if (c !== null) set(x, K.up(c)); paintRace(); }

    /* ── What decides it: two bars, each named for what runs out ── */
    function bar(name, share, words, tone) { const r = el('div', 'wr-bar'), t = el('span', 'fr-bar'), i = el('b', tone === 'destructive' ? 'fr-red' : tone === 'warning' ? 'fr-dim' : ''); i.style.width = Math.round(clamp(share, 0, 1) * 100) + '%'; t.append(i); r.append(small(name, 'hint'), t, small(words, tone)); return r; }
    function paintRace() {
      if (!f || ended) { if (keys.race !== 'none') { keys.race = 'none'; race.replaceChildren(); race.hidden = true; } return; }
      race.hidden = false;
      const r = Live.state.races.get(f.planet), v = r && r.v, c = Live.clock(f), cmd = cmdOf('defender'), lead = cmdOf('attacker'), hp = u => (u && !u.destroyed && u.online !== false ? (num(u.health) || 0) / Math.max(1, num(u.max_health) || 6) : 0), hw = u => (!u ? 'Not seen' : u.destroyed ? 'Destroyed' : u.online === false ? 'Off' : (num(u.health) || 0) + ' of ' + (num(u.max_health) || 6));
      const list = f.us
        ? [['Their proof', c && c.share !== null ? c.share : 0, c ? (c.over ? 'Any moment' : 'Lands in ' + K.clock(c.left)) : v && v.status !== 'armed' ? 'Shield holds' : 'Not read', c ? 'destructive' : ''], ['Your Command Ship', hp(cmd), hw(cmd), cmd && (cmd.destroyed || cmd.online === false) ? 'warning' : ''], ['Their Command Ship', hp(lead), hw(lead), 'destructive']]
        : [['Their Command Ship', hp(cmd), hw(cmd), 'destructive'], ['Your proof', c && c.share !== null ? c.share : 0, c ? (c.over ? 'Any moment' : 'Lands in ' + K.clock(c.left)) : v && v.status !== 'armed' ? 'Waits for the shield' : 'Not read', ''], ['Your Command Ship', hp(lead), hw(lead), '']];
      /* No step can land while a raider is on the planet: a run not proven yet today ends at midnight if it stays. */
      const runs = f.us ? [['Mining run', Live.pure.run(own(f.mine), 'mine')], ['Refining run', Live.pure.run(own(f.mine), 'refine')]].filter(x => x[1] && x[1].risk).sort((p, q) => q[1].at - p[1].at) : [], y = Live.day();
      if (runs.length && y) list.push([runs[0][0], runs[0][1].at / Math.max(1, runs[0][1].of), runs[0][1].at + ' of ' + runs[0][1].of + ', ends ' + new Date(y.ends).toTimeString().slice(0, 5), 'warning']);
      const key = JSON.stringify(list.map(x => [x[0], Math.round(x[1] * 100), x[2]])); if (key === keys.race) return; keys.race = key;
      race.replaceChildren(...list.map(x => bar(...x)));
    }
    /* Every blow since it began: ours up, theirs down, a kill taller. */
    const blowStage = Paint.stage(blow, (x, w, h) => {
      const list = replay ? replay.blows : blows, m = Math.round(h / 2); blow.style.visibility = list && list.length ? '' : 'hidden'; x.fillStyle = C('border-subtle'); x.fillRect(0, m, w, 1);
      if (!list || !list.length) return;
      const t0 = Math.min(list[0].t, (f && f.since) || Infinity), t1 = replay ? Math.max(list[list.length - 1].t, t0 + 1000) : Date.now(), X = t => Math.round(4 + (t - t0) / Math.max(1, t1 - t0) * (w - 12));
      for (const q of list) { const k = Math.min(m - 3, 5 + q.dmg * 3 + (q.kill ? 5 : 0)); x.fillStyle = C(q.ours ? 'accent-primary' : 'accent-destructive'); x.fillRect(X(q.t), q.ours ? m - k : m + 1, 3, k); if (q.kill) x.fillRect(X(q.t) - 2, q.ours ? m - k - 1 : m + k, 7, 2); }
    });

    /* ── The ways out: each says what it costs before it is pressed ── */
    /* A ship the raided player could buy this minute, read once a fight; nothing until it is read. */
    const sales = new Map();
    function shipFor(id) {
      if (!window.ConsoleDepot) return null; const was = sales.get(id); if (was && Date.now() - was.at < 60000) return was.x;
      sales.set(id, { at: Date.now(), x: was ? was.x : null }); window.ConsoleDepot.offers(null, id).then(l => { sales.set(id, { at: Date.now(), x: l[0] || null }); if (ctx.alive()) { keys.acts = ''; paintActs(); } }, () => {}); return was ? was.x : null;
    }
    function ways() {
      const out = [], A = window.ArmadaRaid || {}, fake = { alive: alive(turn) }, planet = f.planet, need = f.need && window.Shell.needRead ? (() => { try { return window.Shell.needRead(f.need); } catch (e) { return null; } })() : null;
      if (f.us && own(f.mine)) {
        const cmd = snap && cmdOf('defender'), plan = snap && A.shedPlan ? A.shedPlan(snap) : null, guard = cmd && structs('defender').some(u => u.protects === cmd.id && !u.destroyed && u.online !== false);
        if (cmd && !cmd.destroyed && cmd.online === false && plan && plan.pick.length && plan.need > 0) {
          const names = new Map(); for (const u of plan.pick) { const k = u.type_name || 'Struct'; names.set(k, (names.get(k) || 0) + 1); }
          const what = [...names].map(([k, c]) => (c > 1 ? c + ' ' + k + 's' : k)).join(', '), short = plan.freed < plan.need, ids = plan.pick.map(u => u.id), sent = cutting.get(planet), same = sent && ids.some(id => sent.ids.has(id));
          const stops = [/extractor/i.test(what) ? 'mining' : '', /refinery/i.test(what) ? 'refining' : ''].filter(Boolean).join(' and '), sure = cut && cut.key === planet + ids.join();
          out.push(same ? [sent.done ? 'SENT' : 'SIGNING', what + ' off', '', null, ids.join()] : [(sure ? 'YES, TURN OFF ' : 'POWER OFF ') + ids.length, sure ? (stops ? 'Stops ' + stops + ' there until they are back on' : 'They stay off until you turn them on') : what + (short ? '. Not yet enough for your Command Ship' : ' off, then your Command Ship can come back'), sure ? 'destructive' : short ? '' : 'primary', () => {
            if (cut && cut.key === planet + ids.join()) { if (Date.now() - cut.at < 400) return; cut = null; return powerOff(planet, ids); }
            const c = cut = { key: planet + ids.join(), at: Date.now() }; keys.acts = ''; paintActs(); setTimeout(() => { if (cut === c) { cut = null; if (ctx.alive()) { keys.acts = ''; paintActs(); } } }, 6000);
          }, ids.join() + (sure ? '!' : '')]);
        }
        else if (cmd && !cmd.destroyed && cmd.online === false) out.push(['COMMAND SHIP ON', 'Shuts the planet again', 'primary', () => A.powerOn(fake, snap, cmd)]);
        else if (cmd && !cmd.destroyed && !guard && A.guard) out.push(['GUARD IT', 'A ship takes the next hits', 'primary', () => A.guard(fake, snap, cmd)]);
        else if (cmd && cmd.destroyed) out.push(null, 'Your Command Ship is gone. The Build Order puts up another.');
        if (need && need.act && !/RESPOND|MAP/i.test(need.verb || '')) out.push([K.up(need.verb), low(String(need.reason || '').split(' · ')[0]) || 'Their raider', out.length ? '' : 'primary', need.act]);
        const sale = shipFor(f.mine); if (sale) out.push(['BUY A SHIP', sale.fit.name + ' for ' + window.ConsoleDepot.price(sale.depot, sale.listing.ask_exact || sale.listing.ask), '', () => window.ConsoleDepot.buy({ alive: fake.alive, refresh: again }, sale, f.mine), sale.depot.id + sale.fit.type_id]);
        const row1 = own(f.mine);
        if (row1 && num(row1.planet_ore) === 0 && A.explore) out.push(['LEAVE', 'Takes your ' + ore(num(row1.ore)) + ' ore along, gives up the planet', '', () => A.explore(fake, row1)]);
      } else if (!f.us && own(f.mine) && f.state !== 'home' && A.callOff) {
        const row1 = own(f.mine), w = Live.state.war.v && (Live.state.war.v.expeditions || []).find(x => x && x.target_planet === planet), fleet = (w && w.fleet_id) || (row1 && row1.fleet_id);
        if (/^9-\d+$/.test(fleet || '')) out.push(['CALL HOME', f.ore ? 'Gives up ' + ore(f.ore) + ' ore' : 'Ends the raid', '', () => A.callOff(fake, { fleet_id: fleet, planet_id: planet }, stat).then(again)]);
      }
      return out;
    }
    /* Several structs off in one act: once pressed it goes, once, whichever fight is on show when it lands. What was
       switched off is held until the planet's reading has had time to say so. */
    let cut = null;
    async function powerOff(planet, ids) {
      if (cutting.has(planet)) return;
      const mine = turn, c = { ids: new Set(ids), done: false }, tell = node => { if (ctx.alive() && mine === turn) stat.replaceChildren(node); };
      cutting.set(planet, c); keys.acts = ''; paintActs(); let keep = 0;
      try {
        const p = await S.structsPowerOffPreview(ids); if (!p || !p.ok) throw Error((p && p.problems && p.problems[0]) || 'Power off refused.');
        await p.sign(); c.done = true; keep = 12000; tell(K.alert('POWERED OFF · ' + ids.length, 'default', 'success')); again();
      } catch (e) { tell(K.failed(e)); }
      setTimeout(() => { cutting.delete(planet); if (ctx.alive()) { keys.acts = ''; paintActs(); } }, keep);
      if (ctx.alive()) { keys.acts = ''; paintActs(); }
    }
    const again = () => { if (f) read(f.planet, turn); Live.poke('war'); Live.poke('needs'); };
    function paintActs() {
      const planet = (f && f.planet) || (ended && ended.f && ended.f.planet) || (replay && replay.r.planet_id), list = f && !ended ? ways() : [], line = typeof list[list.length - 1] === 'string' && list.includes(null) ? list.find(x => typeof x === 'string') : null, real = list.filter(Array.isArray);
      const foeId = ended && ended.f ? ended.f.theirs : replay ? (replay.r.our_side === 'defender' ? replay.r.attacker : null) : null, back = (ended && ended.f && ended.f.us) || (replay && replay.r.our_side === 'defender') ? homeOf(foeId, () => { if (ctx.alive()) { keys.acts = ''; paintActs(); } }) : null;
      const key = JSON.stringify([planet, real.map(x => [x[0], x[1], x[2], x[4]]), line, !!ended, back, !!replay, playing, replay && [replay.shots, replay.unread]]); if (key === keys.acts) return; keys.acts = key;
      const act = ([t, cost, tone, f1]) => { const x = el('div', 'wr-act'), c1 = face(cost, 'hint'); c1.classList.add('wr-two'); c1.title = cost; const b1 = btn(t, tone, f1 || (() => {})); if (!f1) K.disable(b1, true); x.append(b1, c1); return x; };
      const out = real.map(act);
      if (line) out.push(row('wr-act wr-word', face(line, 'warning')));
      if (back) out.push(act(['HIT BACK', 'At ' + label(back), 'primary', go('#war/targets/' + back)]));
      if (ended) out.push(act(['NEXT', Live.fights().length ? 'Another fight' : 'The last raids', back ? '' : 'primary', () => pick((Live.fights()[0] || {}).planet || null)]));
      if (replay && !ended) out.push(act([playing ? 'PLAYING' : 'PLAY AGAIN', replay.shots ? n0(replay.shots) + (replay.shots === 1 ? ' volley' : ' volleys') : playing ? 'Reading' : replay.unread ? 'Its shots were not read' : 'Nobody fired', '', () => replay.run && replay.run()]));
      if (planet) out.push(act(['MAP', replay || ended ? 'As it stands now' : 'Every ship by hand', '', () => window.Shell.map(planet)]));
      acts.replaceChildren(...out);
      const pl = [...acts.querySelectorAll('a')].find(x => x.textContent === 'PLAYING'); if (pl) K.disable(pl, true); const nf = replay && !replay.shots && [...acts.querySelectorAll('a')].find(x => x.textContent === 'PLAY AGAIN'); if (nf) K.disable(nf, true);
    }
    function paintBand() {
      const w = ended ? (ended.f && ended.f.us ? END.us : END.mine)[ended.status] || ['OVER', 'hint'] : replay && !playing ? endOf(replay.r) : null, o = ended ? (ended.status === 'raidSuccessful' ? ended.ore : null) : replay ? num(replay.r.seized_ore) : null;
      const key = JSON.stringify([w, o]); if (key === keys.band) return; keys.band = key; band.hidden = !w; if (!w) return;
      band.replaceChildren(el('span', 'cm-big sui-text-' + w[1], w[0]), ...(o ? [figure(el('span', 'fr-n'), ore(o) + ' ORE')] : []));
    }

    /* ── The other side, the other fights, and where to go next ── */
    function paintSide() {
      const g = shown(), r = replay && replay.r, foeId = g ? g.theirs || (snap && (g.us ? snap.raider_id : snap.owner)) : r ? (r.our_side === 'defender' ? r.attacker : r.defender) : null, planet = g ? g.planet : r && r.planet_id;
      const list = Live.fights(), done = finished(), them = foeId ? done.filter(x => x.attacker === foeId || x.defender === foeId) : [], won = them.filter(x => endOf(x)[1] === 'primary').length, best = list.length > 5 ? [] : T.order.map(p => T.by.get(p)).filter(Boolean).slice(0, 3);
      learn([foeId, ...list.map(x => x.theirs), ...done.slice(0, 12).flatMap(x => [x.attacker, x.defender]), ...best.map(x => x.player)].filter(Boolean), () => { if (ctx.alive()) { keys = {}; all(); } });
      const k1 = JSON.stringify([foeId, nameOf(foeId), !!faceOf(foeId), tagOf(foeId), them.length, won, g && g.us, planet]);
      if (k1 !== keys.foe) {
        keys.foe = k1; foe.hidden = !foeId;
        if (foeId) {
          const w = el('span', 'fr-words'), t = bigName(K.up(nameOf(foeId))); t.classList.add('el'); w.append(t, face(tagOf(foeId) || (g ? (g.us ? 'Raids you' : 'You raid them') : r.our_side === 'defender' ? 'Raided you' : 'You raided them'), 'destructive'), face(them.length ? 'You won ' + won + ' of ' + them.length : 'First time', 'hint'));
          const dr = [['member', 'Open', () => window.Shell.open(foeId)], ['phone', 'Message', () => window.Shell.talk(foeId)], ['planet', 'Planet talk', () => window.Shell.talk(planet)]].map(([i, n, f1]) => { const x = door('wr-door', n, f1); x.append(K.ic(i), small(n)); return x; });
          foe.replaceChildren(row('wr-card', K.pp(faceOf(foeId), 96), w), row('wr-doors', ...dr));
        }
      }
      const room = Math.max(3, Math.floor(((others.clientHeight || 360) - 20) / 42)), rest = list.filter(x => x.planet !== (f && f.planet)), old = done.slice(0, Math.max(0, room - rest.length - (rest.length ? 1 : 0)));
      const showOld = !rest.length || old.length > 1 ? old : [], k2 = JSON.stringify([rest.map(x => [x.planet, label(x.planet), nameOf(x.theirs), !!faceOf(x.theirs), x.ore, x.state, x.us]), showOld.map(x => [x.planet_id, x.updated_ms, label(x.planet_id), nameOf(x.our_side === 'defender' ? x.attacker : x.defender), !!faceOf(x.our_side === 'defender' ? x.attacker : x.defender)]), replay && replay.r.updated_ms, room, Math.floor(Date.now() / 60000), !!Live.state.raids.v, unread()]);
      if (k2 === keys.side) return; keys.side = k2;
      const line = (id, title, sub, right, tone, on, f1, said) => { const x = door('wr-row' + (on ? ' wr-on' : ''), said, f1), w = el('span', 'fr-words'), t = K.L(K.up(title)), s1 = face(sub, 'hint'); t.classList.add('el'); s1.classList.add('el'); w.append(t, s1); const e = K.L(right[0], tone); if (right[2]) e.dataset.fight = right[2]; if (right[1] === '\u00a0') { const u = el('span', 'wr-under'); u.append(s1, K.sp(), e); w.append(u); x.append(K.pp(faceOf(id), 32), w); return x; } /* (nothing under it: the name has the whole line) */ const w2 = el('span', 'fr-words wr-end wr-tail'); w2.append(e, face(right[1], 'hint')); x.append(K.pp(faceOf(id), 32), w, w2); return x; };
      const kids = [];
      if (rest.length) { kids.push(row('sui-screen-info fr-hd', el('span', '', 'OTHER FIGHTS'))); for (const x of rest.slice(0, room)) kids.push(line(x.theirs, label(x.planet), (x.us ? 'Raids you, ' : '') + (nameOf(x.theirs) || 'raider not known'), [K.up(F.clockWords(x) || { raid: 'Raid', proof: 'Proof', siege: 'Siege', going: 'On the way', home: 'Coming home' }[x.state]), ore(x.ore) + ' ore', x.planet], x.us ? 'destructive' : 'primary', false, () => pick(x.planet), 'Fight at ' + label(x.planet))); }
      if (showOld.length) { kids.push(row('sui-screen-info fr-hd', el('span', '', 'LAST RAIDS'))); for (const x of showOld) { const e = endOf(x), id = x.our_side === 'defender' ? x.attacker : x.defender; kids.push(line(id, nameOf(id) || label(x.planet_id), (x.our_side === 'defender' ? 'Raided you' : 'You raided') + ', ' + K.ago(x.updated_ms).toLowerCase() + ' ago', [e[0] === 'ORE WON' ? 'WON' : e[0] === 'THEY TOOK THE ORE' ? 'LOST' : e[0] === 'COMMAND SHIP LOST' ? 'BEATEN' : e[0], num(x.seized_ore) ? ore(num(x.seized_ore)) + ' ore' : '\u00a0'], e[1], !!(replay && replay.r.updated_ms === x.updated_ms && replay.r.planet_id === x.planet_id), () => { f = null; ended = null; show(x); }, 'Play back the raid at ' + label(x.planet_id))); } }
      if (!kids.length) kids.push(row('wr-none', ...(unread() ? [K.L('RAIDS NOT READ', 'warning'), btn('TRY AGAIN', 'primary', again1)] : !Live.state.raids.v ? [K.L('READING', 'hint')] : [K.L('NO RAID YET', 'hint'), btn('FIND A TARGET', 'primary', go('#war/targets'))])));
      others.replaceChildren(...kids);
    }
    /* With no fight on: the last raids, played on the same ground. */
    async function show(r) {
      const my = ++turn; if (stop) { stop(); stop = null; } sel = null; f = null; snap = null; blows = []; keys = {}; board.halt(); board.set({});
      replay = { r, shots: 0, blows: [], run: null }; playing = true; say('#war/fights'); note.replaceChildren(K.L('READING THE RAID', 'hint')); note.hidden = false; all();
      try {
        const p = await playback(board, r, alive(my), on => { playing = on; keys.band = keys.acts = ''; all(); }); if (!p || my !== turn) return;
        note.hidden = true; const us = r.our_side !== 'defender', mineIds = new Set((us ? p.side.attackers : p.side.defenders).map(u => u.id));
        replay.shots = p.shots.length; replay.run = p.run; replay.blows = p.shots.map(x => ({ t: num(x.at_ms) || 0, ours: mineIds.has(x.attacker_id), kill: (x.shots || []).some(s => s.targetDestroyed || s.blockerDestroyed), dmg: (x.shots || []).reduce((n, s) => n + (num(s.damageDealt) || 0), 0) }));
        if (p.shots.length) p.run(); else { playing = false; note.replaceChildren(); after(r, my); }
      } catch (e) { if (my !== turn || !ctx.alive()) return; playing = false; replay.unread = true; note.hidden = true; after(r, my); }
      keys = {}; all(); blowStage.draw();
    }
    /* Nobody fired, or the record could not be read: the planet as it stands. */
    async function after(r, my) { try { const v = await S.raidState(r.planet_id); if (my !== turn || !ctx.alive() || !v || !v.snapshot) return; board.set(r.our_side === 'defender' ? { left: Field.units(v.snapshot.structs, 'defender') } : { right: Field.units(v.snapshot.structs, 'defender') }); } catch (e) { /* the ground alone */ } }

    function all() { if (!ctx.alive()) return; paintHead(); paintRace(); paintActs(); paintBand(); paintSide(); }
    function live() {
      if (!ctx.alive()) return;
      const list = Live.fights();
      if (f) { const now = list.find(x => x.planet === f.planet); if (now) { f = was = now; } else if (!ended) { const r = finished().find(x => x.planet_id === f.planet && x.updated_ms > ((was && was.since) || 0)); finish(r ? r.status : (snap && ENDED.includes(snap.raid_status) ? snap.raid_status : 'over'), r ? num(r.seized_ore) : null); } }
      if (ended && ended.f) { const r = finished().find(x => x.planet_id === ended.f.planet && x.updated_ms > ((ended.f.since) || 0)); if (r && r.status !== ended.status) { ended.status = r.status; ended.ore = num(r.seized_ore); keys = {}; } }
      if (!f && !ended) { const want = sel && list.find(x => x.planet === sel); if (want) return pick(want.planet); if (!replay && list.length) return pick(list[0].planet); if (!replay && !list.length && Live.state.war.v && finished().length) return void show(finished()[0]); }
      all();
    }
    let timer = null; const soon = () => { if (!timer) timer = setTimeout(() => { timer = null; live(); }, 40); }, off = Live.watch(soon), size = () => { keys = {}; soon(); blowStage.draw(); };
    const sec = setInterval(() => { if (document.hidden) return; tick(); for (const x of others.querySelectorAll('[data-fight]')) { const g = Live.fights().find(q => q.planet === x.dataset.fight), c = g && F.clockWords(g); if (c) set(x, K.up(c)); } if (f && !ended && Date.now() - readAt > (stop ? 15000 : 6000) && !board.busy()) { readAt = Date.now(); read(f.planet, turn); } if (f) blowStage.draw(); }, 1000);
    window.addEventListener('fr-size', size); if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (ctx.alive()) size(); });
    ctx.cleanup(() => { turn++; if (stop) stop(); off(); clearTimeout(timer); clearInterval(sec); window.removeEventListener('fr-size', size); board.stop(); blowStage.stop(); });
    band.hidden = true; note.hidden = true; live();
  }

  window.Shell.register('war', { title: 'War', about: 'Targets and fights', bare: true, subs: [['targets', 'TARGETS'], ['fights', 'FIGHTS']], render(ctx) { (ctx.sub === 'fights' ? fights : targets)(ctx); } });
  window.ConsoleWar = { signer, choices, there, taken, WAIT, sent: planet => { tidy(); return T.going.get(planet) || T.sent.get(planet) || null; }, playback, finished, endOf, ranking, pure: { span, mins } };
})();
