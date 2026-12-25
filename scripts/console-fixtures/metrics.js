/* Sample answers for the Metrics room (onboarding/metrics.rs). Everybody here is made up: a seeded roll of 420 people over
   sixteen weeks, so a figure on a sample screen is the same on every load of a day. */
(function () {
  'use strict';
  const DAY = 86400000, NOW = Date.now(), today = Math.floor(NOW / DAY);
  let seed = 7; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; }, one = L => L[Math.floor(rnd() * L.length)], chance = p => rnd() < p;
  const B = { mined: 1, refined: 2, raid: 4, mine_step: 8, refine_step: 16, build: 32, attack: 64, defend: 128, fleet: 256, move: 512, raided: 1024, attacked: 2048, played: 4096 };
  const SIGN = ['connecting', 'connected', 'incoming_call', 'hr_greeting', 'orientation_brief', 'profile', 'profile_confirmed', 'recovery_key_intro', 'recovery_key_create', 'recovery_key_confirm', 'submit', 'employee_record'].map(x => 'signup.' + x);
  const TRAIN = ['orientation.tutorial_offer', 'tutorial.loading', 'tutorial.intro.welcome', 'tutorial.intro.alpha_ore', 'tutorial.intro.refinery', 'tutorial.raid.raiders_attack', 'tutorial.raid.cmd_ship_strike', 'tutorial.raid.cmd_ship_destroyed', 'tutorial.rebuild.open_deploy', 'tutorial.rebuild.deploy_cmd_ship', 'tutorial.defend.select_tank', 'tutorial.defend.press_defend', 'tutorial.first_attack.choose_target', 'tutorial.first_attack.combat', 'tutorial.bomber.choose_weapon', 'tutorial.bomber.success', 'tutorial.free_play.destroy_cmd_ship', 'tutorial.new_cmd_ship.arrival', 'tutorial.end.completed', 'tutorial.end.ftl_jump'];
  const HEAD = ['Wren', 'Ilex', 'Corsair', 'Marlow', 'Teal', 'Osprey', 'Quill', 'Brine', 'Sable', 'Anvil', 'Juniper', 'Rook', 'Lumen', 'Cinder', 'Harrow', 'Petrel', 'Vesper', 'Flint', 'Mica', 'Alder'], TAIL = ['', '', ' Voss', ' Ade', '-9', ' Rao', ' Kestrelson', '_x', ' Tam', ' of Low Orbit'];
  const GUILDS = [['0-1', 'Orbital Hydro', 'OH', 'hydro.structs.test'], ['0-16', 'North Ring', 'NR', 'hydro.structs.test'], ['0-7', 'Tidewright', 'TW', 'tide.structs.test'], ['0-9', 'Dockside', 'DK', null], ['0-12', 'Cinder Works', 'CW', 'cinder.structs.test']];
  const people = [], opened = {};
  function make(i) {
    const jd = today - Math.floor(Math.pow(i / 420, 1.15) * 112), t0 = jd * DAY + Math.floor(rnd() * 0.8 * DAY), g = one([0, 0, 0, 0, 1, 1, 2, 2, 3, 4]), late = jd > today - 45, rec = GUILDS[g][3] && GUILDS[g][3] !== 'cinder.structs.test' && chance(0.86), v24 = jd >= 20811;
    const training = !rec ? 'none' : one(late ? ['finished', 'finished', 'finished', 'quit', 'skipped'] : ['finished', 'finished', 'quit', 'quit', 'skipped']), days = new Map(), add = (d, b) => { if (d <= today) days.set(d, (days.get(d) || 0) | b); };
    const keen = (training === 'finished' ? 0.72 : training === 'skipped' ? 0.55 : training === 'quit' ? 0.3 : 0.45) + (late ? 0.06 : 0); let last = null, fm = null, fr = null, fraid = null; const log = [];
    if (chance(keen)) {
      const life = chance(0.3) ? 1 : chance(0.45) ? 2 + Math.floor(rnd() * 12) : 14 + Math.floor(rnd() * 90), often = 0.35 + rnd() * 0.6, fights = chance(0.55), mines = chance(0.82);
      for (let k = 0; k < life && jd + k <= today; k++) {
        if (k && !chance(often)) continue; const d = jd + k; last = d; add(d, B.played | (chance(0.4) ? B.build : 0) | (chance(0.3) ? B.defend : 0) | (chance(0.25) ? B.move : 0));
        if (mines && k >= (v24 ? 0 : 0)) add(d, B.mine_step); if (mines && k >= (d >= 20811 ? 3 : 1)) { add(d, B.mined); fm = fm || d; } if (fm && k >= (d >= 20811 ? 8 : 3) && chance(0.7)) { add(d, B.refined | B.refine_step); fr = fr || d; }
        if (fights && k > 1 && chance(0.35)) { add(d, B.raid | B.fleet | B.attack); fraid = fraid || d; log.push([d * DAY + 36e6, true, 'initiated'], [d * DAY + 362e5, true, chance(0.6) ? 'raidSuccessful' : 'attackerDefeated']); }
        if (fm && chance(0.08)) { add(d, B.raided | B.attacked); const lost = chance(0.6); log.push([d * DAY + 5e7, false, 'initiated'], [d * DAY + 502e5, false, lost ? 'raidSuccessful' : 'attackerDefeated']); if (lost && chance(0.45)) break; }
      }
    }
    let steps = null; if (rec) { let t = t0 - 5 * 6e4; steps = []; SIGN.forEach((k, n) => { t += [9, 4, 14, 20, 26, 48, 12, 22, 31, 44, 8, 6][n] * 1000 * (0.6 + rnd()); steps.push([k, Math.round(t), false]); }); const stop = training === 'finished' ? TRAIN.length : training === 'quit' ? 1 + one([1, 1, 3, 5, 5, 6, 6, 7, 9, 12, 14]) : 0; if (training === 'skipped') steps.push([TRAIN[0], t, true]); TRAIN.slice(0, stop).forEach(k => { t += 15000 * (0.5 + rnd() * 1.4); steps.push([k, Math.round(t), false]); }); }
    const id = '1-' + (9900 - i); if (GUILDS[g][3]) { const o = opened[GUILDS[g][3]] = opened[GUILDS[g][3]] || {}; o[jd] = (o[jd] || 0) + 1; }
    return { id, name: i % 23 === 5 ? '' : one(HEAD) + one(TAIL), guild: GUILDS[g][0], host: GUILDS[g][3], joined: i > 405 ? null : t0, exact: true, app: rec ? one(['structs-desktop', 'structs-webapp', 'structs-webapp']) : null, version: rec ? 'tutorial-4' : null, steps, training, runs: training === 'finished' ? (chance(0.1) ? 2 : 1) : training === 'quit' ? 1 : 0,
      last: last === null ? null : last * DAY + 4e7, mined_g: 0, refined_g: 0, first_mined: fm && fm * DAY + 3e7, first_refined: fr && fr * DAY + 3e7, first_raid: fraid && fraid * DAY + 36e6, raids: log.filter(x => x[1] && x[2] === 'initiated').length, raids_won: 0, days: [...days].sort((a, b) => a[0] - b[0]), feed_ms: NOW - 36e5, log,
      now: chance(0.05) ? null : { lit: last === null ? null : !chance(last < today - 7 ? 0.3 : 0.05), ship: last === null ? false : !chance(0.2), explored: last !== null, unbuilt: chance(0.1) ? 1 : 0 }, test: false };
  }
  for (let i = 0; i < 420; i++) people.push(make(i));
  const TESTS = Array.from({ length: 34 }, (_, i) => ({ id: '1-' + (9960 - i), name: 'probe-2612' + (20 + i % 5) + '10' + (10 + i), guild: i % 3 ? '0-1' : '0-7' }));
  /* What the servers count: everyone who made a player there, and as many again who opened the page and stopped. */
  const KEEP = [1, 0.985, 0.97, 0.9, 0.88, 0.84, 0.72, 0.7, 0.55, 0.51, 0.47, 0.46], byDay = (h, d) => { const o = opened[h] || {}; let n = 0; for (const k of Object.keys(o)) if (Number(k) <= d) n += o[k]; return n; };
  const stepsOn = (h, d) => { const done = byDay(h, d), all = done / 0.46, o = {}; SIGN.forEach((k, i) => { o[k] = Math.round(all * KEEP[i]); }); return o; };
  const HOSTS = ['hydro.structs.test', 'tide.structs.test'], servers = HOSTS.map(h => { const s = stepsOn(h, today); return { host: h, api: 'https://' + h, guilds: GUILDS.filter(g => g[3] === h).map(g => g[0]), error: null, records: true, started: s[SIGN[0]], signed_up: s[SIGN[11]], steps: s, runs: 80 }; });
  servers.push({ host: 'cinder.structs.test', api: 'https://cinder.structs.test', guilds: ['0-12'], error: 'HTTP 404', records: false, started: null, signed_up: null, steps: {}, runs: null });
  const days = []; for (let d = today - 63; d < today; d++) { const s = {}, st = {}; for (const h of HOSTS) { const x = stepsOn(h, d); s[h] = [x[SIGN[0]], x[SIGN[11]]]; st[h] = d > today - 34 ? x : {}; } days.push({ day: new Date(d * DAY).toISOString().slice(0, 10), version: 'tutorial-4', partial: d === today - 40, servers: s, steps: st }); }
  const rel = []; [['v0.1.499', 49], ['v0.2.0', 41], ['v0.2.4', 37], ['v0.3.0', 24], ['v0.3.12', 15], ['v0.3.36', 5], ['v0.3.40', 1]].reverse().forEach(([tag, ago]) => rel.push({ tag, ms: NOW - ago * DAY }));
  const Y = window.__MT__ = {
    now: NOW, people, bits: B, guilds: GUILDS.map(([id, name, tag, host]) => ({ id, name, tag, host, error: null })), servers, days,
    steps: SIGN.map((k, i) => ({ phase: 'signup', key: k, after: SIGN[i - 1] || null })).concat([{ phase: 'signup', key: 'signup.recovery_key_faq', after: null }], TRAIN.map((k, i) => ({ phase: 'tutorial', key: k, after: TRAIN[i - 1] || null }))),
    version: 'tutorial-4', versions: ['tutorial-4'], releases: rel, releases_ok: true, chain: [{ tag: 'v0.23.0', ms: Date.UTC(2026, 10, 17, 15) }, { tag: 'v0.24.0', ms: Date.UTC(2026, 11, 24, 15) }], exact_from: Date.UTC(2026, 8, 24),
    left_out: { replicants: 6120, tests: TESTS, tests_in: false }, read: { running: false, finished: NOW - 24e5, people: NOW - 24e5, replicants: NOW - 24e5, errors: [], todo: 0 },
  };
  const clone = v => JSON.parse(JSON.stringify(v));
  Object.assign(window.__FIX__, {
    metrics_people: q => { const v = clone(Y); if (q.tests) { v.left_out.tests_in = true; v.people = TESTS.map(t => Object.assign(clone(Y.people[0]), t, { test: true, days: [], log: [], last: null, first_mined: null, first_refined: null, first_raid: null, training: 'none', steps: null, app: null })).concat(v.people); } return v; },
    metrics_person: q => { const p = people.find(x => x.id === q.id), out = []; if (!p) return { id: q.id, events: [], whole: true }; for (const [d, b] of [...p.days].reverse().slice(0, 12)) { const at = (h, kind, role) => out.push({ t: d * DAY + h * 36e5, kind, role, planet: '2-223', status: null, struct: '5-812' }); if (b & B.attacked) at(14, 'struct_attack', 'target'); if (b & B.attack) at(10, 'struct_attack', 'attacker'); if (b & B.build) at(9, 'struct_block_build_start', 'owner'); if (b & B.mine_step) at(8, 'struct_block_ore_mine_start', 'owner'); } return { id: q.id, events: out, whole: true }; },
  });
})();
