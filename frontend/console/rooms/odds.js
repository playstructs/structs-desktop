/* Structs Desktop — the odds of raids not yet sent.
 *
 * The rules are simraid.js, the ones the Simulator and the map run. This file weighs our fleets against a planet's and
 * says what history lets it say. It is loaded twice: by the page, where `ConsoleOdds` keeps the answers, and by itself
 * in a worker, where the runs happen, so a page of targets never holds up the window.
 *
 *   ConsoleOdds.want(['2-1','2-2'])   weigh these, the first first      .watch(fn)   told as each answer lands
 *   ConsoleOdds.of('2-1') → { gate, side, all: [{i, p, odds, lost, secs}], at } | { busy } | { err } | null
 */
(function (root) {
  'use strict';
  const worker = typeof document === 'undefined' && typeof importScripts === 'function';
  /* The type table is written for a page: here the worker is its own window. */
  if (worker) { root.window = root; importScripts('../../simulator-types.js', '../../simulator-chain.js', '../../simraid.js'); }

  /* ── What 181 raids that were really fought say about a forecast (2026-12-06 → 12-23) ──────────────────────────
     Of 142 the runs called certain, 92% were won; of 38 they called hopeless, 2 were. Almost none lay between, so the
     line between the two ends is a straight one and unproven. More was lost than the runs lose when nobody answers, and
     about what they lose when somebody does: so losses are said as a span. */
  const HISTORY = { least: .05, most: .92 };
  /* Of 108 raids the runs lost nothing in, 47 lost a ship or more and one in ten lost two or more: so nothing is ever
     called free, and the high end of what is said is never under two. */
  const COSTS = 2, EACH = .9;
  const told = l => [Math.round(l[0]), Math.max(COSTS, Math.round(l[1]))];
  const honest = p => HISTORY.least + Math.min(1, Math.max(0, p)) * (HISTORY.most - HISTORY.least);
  /* Below this a raid is more likely thrown away than won: its button asks twice. */
  const FLOOR = .5;
  const SHAPES = 10, QUICK = 6, SURE = 24, KEEP = 3;

  const middle = list => (list.length ? list.slice().sort((a, b) => a - b)[list.length >> 1] : null);
  const hulls = s => (s.structs || []).filter(x => !x.destroyed);
  const might = s => hulls(s).reduce((n, x) => n + (Number(x.health) || 0) + (x.online === false ? 0 : 2), 0);

  /* One of our fleets on one planet: nobody home to answer, then somebody who does. {p, odds, asleep, awake, lost, secs} */
  function weigh(side, fleet, o) {
    const sim = Object.assign({}, side.sim, { raider_capacity_mw: fleet.capacity_mw, raider_load_mw: fleet.load_mw });
    const snap = Object.assign({}, side, { sim }), spb = o.block_secs;
    const go = mode => root.SimRaid.run(snap, { runs: o.runs, seed: side.planet_id + '/' + fleet.id, plan: 'lock', raider: fleet, hash_rate: o.hash_rate, block_secs: spb, defender: { mode } });
    const a = go('absent'), b = go('auto');
    if (a.lands_first == null || b.lands_first == null) return { p: null, gate: a.gate || null };
    const lost = r => r.losses.filter(l => l.side === 'attacker').reduce((n, l) => n + l.count, 0) / o.runs;
    const p = (a.lands_first + b.lands_first) / (2 * o.runs), took = a.runs.concat(b.runs).filter(r => r.result === 'landed' && r.block).map(r => r.block - side.height);
    return { p, odds: honest(p), asleep: honest(a.lands_first / o.runs), awake: honest(b.lands_first / o.runs), lost: [lost(a), lost(b)].sort((x, y) => x - y), secs: took.length ? middle(took) * spb : null, gate: a.gate || null };
  }
  /* Every fleet on one planet: a quick look at all of them, then a long one at the best. */
  function judge(side, shapes, o) {
    const list = shapes.map((s, i) => ({ i, m: s ? might(s.side) : -1 })).filter(x => x.m >= 0).sort((a, b) => b.m - a.m).slice(0, SHAPES);
    const quick = list.map(x => Object.assign({ i: x.i }, weigh(side, shapes[x.i].side, Object.assign({ runs: QUICK }, o))));
    const read = quick.filter(x => x.p !== null), gate = (quick[0] && quick[0].gate) || null;
    const best = new Set([].concat(
      read.slice().sort((a, b) => b.p - a.p || a.lost[1] - b.lost[1]).slice(0, KEEP),
      read.slice().sort((a, b) => a.lost[1] - b.lost[1] || b.p - a.p).slice(0, 1),
      read.filter(x => x.secs !== null).sort((a, b) => a.secs - b.secs).slice(0, 1)).map(x => x.i));
    const all = [...best].map(i => Object.assign({ i }, weigh(side, shapes[i].side, Object.assign({ runs: SURE }, o))));
    return { gate, all: all.sort((a, b) => b.odds - a.odds || a.lost[1] - b.lost[1]) };
  }

  /* Up to three raiders worth choosing between. Two that say the same thing are one choice. `free(i)` names who could fly
     shape i; nobody free, no pick. */
  function picks(all, free) {
    const can = (all || []).filter(x => x.odds != null && free(x.i)), out = [];
    if (!can.length) return out;
    const take = (tag, x) => { if (x && !out.some(q => q.i === x.i)) out.push(Object.assign({ tag, who: free(x.i) }, x)); };
    take('SUREST', can.slice().sort((a, b) => b.odds - a.odds || a.lost[1] - b.lost[1] || (a.secs || 1e9) - (b.secs || 1e9))[0]);
    const top = out[0], near = can.filter(x => x.odds > top.odds - .3);
    take('LEAST TO LOSE', near.filter(x => x.lost[1] < top.lost[1] - .4 && String(told(x.lost)) !== String(told(top.lost))).sort((a, b) => a.lost[1] - b.lost[1] || b.odds - a.odds)[0]);
    take('FIRST THERE', near.filter(x => x.secs !== null && top.secs !== null && x.secs < top.secs * .75 && top.secs - x.secs > 15).sort((a, b) => a.secs - b.secs)[0]);
    return out;
  }
  /* Likely ore a minute: what a raid is worth against what else that raider could do meanwhile. */
  const worth = (ore, x) => (ore == null || !x || x.odds == null ? null : ore * x.odds / Math.max(1, (x.secs || 600) / 60 + 1));

  if (worker) {
    /* The newest page asked for is weighed first; one planet at a time, so a new question is heard between two. */
    let queue = [], shapes = [], opts = {}, on = false;
    const step = () => {
      const q = queue.shift();
      if (!q) { on = false; return; }
      let out; try { out = judge(q.side, shapes, opts); } catch (e) { out = { err: String((e && e.message) || e) }; }
      root.postMessage({ planet: q.planet, batch: q.batch, out });
      setTimeout(step, 0);
    };
    root.onmessage = e => {
      const d = e.data;
      /* A fleet keeps its place in `shapes` for a whole batch: what waits is still worth running. */
      shapes = d.shapes; opts = d.opts; queue = queue.filter(x => x.batch === d.sides[0].batch);
      const have = new Set(d.sides.map(x => x.planet)); queue = d.sides.concat(queue.filter(x => !have.has(x.planet)));
      if (!on) { on = true; step(); }
    };
    return;
  }

  /* ── The page's side ── */
  const S = () => root.ConsoleServices, KEPT_MS = 120000, ASK = 60, MANY = 400;
  const got = new Map(), watchers = new Set();
  /* `field.shapes` only grows: an answer names a fleet by its place in it, so what was worked out for a fleet still holds
     when another one leaves. A fleet gone has nobody in `who`, so it is never offered. */
  let field = null, asking = null, wanted = [], batch = 0, turn = 0, again = false, w = null;
  const tell = p => { for (const f of [...watchers]) { try { f(p); } catch (e) { console.error(e); } } };
  function machine() {
    if (w !== null) return w;
    try { w = typeof Worker === 'function' ? new Worker(new URL('odds.js', HERE).href) : false; } catch (e) { w = false; }
    if (w) { w.onmessage = e => land(e.data); w.onerror = () => { w.terminate(); w = false; for (const [p, r] of got) if (r.busy) got.set(p, { err: 'The odds could not be worked out.', at: Date.now() }); else r.weighing = false; tell(null); }; }
    return w;
  }
  const HERE = (document.querySelector('script[src*="rooms/odds.js"]') || { src: location.href }).src;
  function land(d) { if (d.batch !== batch) return; const r = got.get(d.planet) || {}; got.set(d.planet, Object.assign({ at: r.stale ? 0 : Date.now(), side: r.side }, d.out)); tell(d.planet); }
  async function ask() {
    const now = Date.now(), mine = turn, fresh = p => { const r = got.get(p); return r && (r.busy || r.weighing || now - r.at < KEPT_MS); };
    const list = wanted.filter(p => !fresh(p)).slice(0, ASK);
    if (!list.length) return;
    let d;
    try { d = await S().raidSides(list); if (!d || !d.targets || !Array.isArray(d.shapes)) throw new Error('No answer.'); }
    catch (e) { if (mine !== turn) return; for (const p of list) { const r = got.get(p); if (!r || !r.all) got.set(p, { err: String((e && e.message) || e), at: now }); else r.at = now; } tell(null); return; }
    if (mine !== turn) return;
    const opts = { hash_rate: d.hash_rate, block_secs: d.block_secs }, was = field && field.shapes.length < MANY ? field : null, shapes = was ? was.shapes.map(x => Object.assign({}, x, { n: 0, who: [] })) : [];
    let news = !was;
    if (!was) { batch++; got.clear(); }
    for (const x of d.shapes) { const at = shapes.findIndex(q => q.key === x.key); if (at < 0) { shapes.push(x); news = true; } else { if (!was.shapes[at].n) news = true; shapes[at] = x; } }
    if (was && was.shapes.some((x, i) => x.n && !shapes[i].n)) news = true;
    /* Other fleets to choose from: what is known stands, and each planet is weighed again when next asked for. */
    if (news) for (const r of got.values()) { r.at = 0; if (r.busy || r.weighing) r.stale = true; }
    field = { shapes, n: d.shapes.length, of: d.of, held: d.held || {}, opts, at: now };
    for (const p of d.unread || []) got.set(p, { err: 'This planet is not read yet.', at: now });
    const sides = list.filter(p => d.targets[p]).map(p => ({ planet: p, batch, side: d.targets[p] }));
    for (const p of list) if (!d.targets[p] && !(d.unread || []).includes(p)) got.set(p, { err: 'This planet is not read yet.', at: now });
    for (const x of sides) { const old = got.get(x.planet), all = d.shapes.length ? old && old.all : []; got.set(x.planet, { busy: !all, weighing: !!all && d.shapes.length > 0, at: now, side: x.side, all }); }
    tell(null);
    if (!d.shapes.length || !sides.length) return;
    const m = machine();
    if (m) m.postMessage({ sides, shapes: shapes.map(x => (x.n ? { side: x.side } : null)), opts });
    else if (root.SimRaid) { const now1 = batch; sides.forEach((x, i) => setTimeout(() => { if (now1 !== batch) return; let out; try { out = judge(x.side, shapes.map(q => (q.n ? q : null)), opts); } catch (e) { out = { err: String((e && e.message) || e) }; } land({ planet: x.planet, batch: now1, out }); }, i * 4)); }
    else { for (const x of sides) got.set(x.planet, { err: 'The odds could not be worked out.', at: now }); tell(null); }
  }
  root.ConsoleOdds = {
    want(list) {
      wanted = list.filter(p => /^2-\d{1,9}$/.test(String(p || '')));
      if (asking) { again = true; return asking; }
      asking = ask().finally(() => { asking = null; const more = again || wanted.some(p => !got.has(p)); again = false; if (more && wanted.length) root.ConsoleOdds.want(wanted); });
      return asking;
    },
    of: p => got.get(p) || null, field: () => field, watch(f) { watchers.add(f); return () => watchers.delete(f); },
    forget(p) { if (p) got.delete(p); else got.clear(); },
    /* Leaving War leaves nothing running. */
    stop() { if (w) w.terminate(); w = null; batch++; turn++; again = false; wanted = []; for (const [p, r] of [...got]) { if (r.busy) got.delete(p); else if (r.weighing) { r.weighing = false; r.at = 0; } } },
    picks, worth, told, FLOOR,
    /* What several raids cost together: about one ship each, or what the runs lose when that is more. */
    toll: list => Math.round(list.reduce((n, x) => n + Math.max(EACH, (x.lost[0] + x.lost[1]) / 2), 0)),
    pure: { judge, weigh, picks, worth, honest, HISTORY, might },
  };
})(typeof window !== 'undefined' ? window : self);
