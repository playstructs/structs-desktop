/* Structs Desktop — the awards catalogue, shared by the dossier page and the menu.
 *
 *   const A = window.ConsoleAwards;
 *   A.FAMILIES            six families (24 awards). The FIRST row of a family is its defining counter: it alone
 *                         sets the family's tier (the standing, the title).
 *   A.FROM                Gunnery's four ambit awards (drawn as ONE tile) · A.FEATS  five feats · A.LOSSES  three
 *                         plain figures that are not awards. A.AWARDS = all 33; A.TOTAL = 33.
 *   A.LADDERS             the rungs of each ladder (THE tuning surface: change a number here and every pip follows)
 *   A.tierOf(value, row)  {tier, next, floor, frac, unknown, rungs}
 *   A.read(counters, key) the figure, or null when the record never observed it (absent is not zero)
 *   A.standing(counters)  one reading per family: the tier of its defining counter; unknown when that was not read
 *   A.title(counters)     "RAIDER IV": the family with the highest tier (the earlier family when level); '' when none
 *   A.top(counters, n)    the n best awards, one a family
 *   A.versus(a, b)        the six defining counters like for like, and who leads how many
 *   A.words(counters)     "RAIDER IV · DESTRUCTION III · GUNNERY III"
 *   A.strip(counters)     the standing row (six emblems), a node
 *   A.remember(id, ach) · A.cached(id)   the records already read in this window (the menu never reads one)
 *
 * `key` is a counter of terminal_achievements (src-tauri/src/mcp/achievements.rs). A ladder is in the units the
 * Console DISPLAYS: ore as its plain count (the counter's own unit), Alpha in α (the counter is μAlpha: `scale`).
 * A feat has one rung. `short` is what fits on a tile; `name` is the whole name.
 */
(function () {
  'use strict';
  const K = window.Kit;

  const LADDERS = {
    'default': [1, 10, 50, 250, 1000, 5000],
    'rare': [1, 3, 10, 25, 50, 100],
    'damage': [10, 100, 500, 2000, 10000, 50000],
    'ore': [100, 1000, 5000, 25000, 100000, 500000],
    'alpha': [1, 10, 100, 1000, 10000, 100000],
    'feat': [1],
  };
  const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI'];

  const FAMILIES = [
    { key: 'raid', label: 'Raiding', title: 'Raider', icon: 'icon-raid', rows: [
      { key: 'raids_won', name: 'Raids won', short: 'Won', icon: 'sui-icon-attacker' },
      { key: 'raids_launched', name: 'Raids launched', short: 'Launched', icon: 'icon-raid', untopped: true },
      { key: 'ore_seized', name: 'Ore seized', short: 'Seized', icon: 'sui-icon-alpha-ore', fmt: 'ore', ladder: 'ore' },
    ] },
    { key: 'war', label: 'Destruction', title: 'Destroyer', icon: 'icon-wreckage', rows: [
      { key: 'kills', name: 'Structs destroyed', short: 'Kills', icon: 'sui-icon-destroyed' },
      { key: 'cmd_kills', name: 'Command Ships destroyed', short: 'CMD kills', icon: 'icon-cmd-post', ladder: 'rare' },
      { key: 'fleet_kills', name: 'Fleet structs destroyed', short: 'Fleet kills', icon: 'icon-fleet-tile' },
      { key: 'ground_kills', name: 'Planetary structs destroyed', short: 'Planetary', icon: 'icon-planet' },
      { key: 'counter_kills', name: 'Kills by counter-attack', short: 'Counters', icon: 'icon-counter', ladder: 'rare' },
      { key: 'defender_kills', name: 'Kills by the planet\'s cannon', short: 'Cannon', icon: 'sui-icon-defender-counter', ladder: 'rare' },
    ] },
    { key: 'gun', label: 'Gunnery', title: 'Gunner', icon: 'icon-dmg', rows: [
      { key: 'damage_dealt', name: 'Damage dealt', short: 'Dealt', icon: 'icon-dmg', ladder: 'damage' },
      { key: 'shots_fired', name: 'Shots fired', short: 'Shots', icon: 'icon-dmg', ladder: 'damage', untopped: true },
      { key: 'smart_damage', name: 'Damage with smart weapons', short: 'Smart', icon: 'icon-smart-weapon', ladder: 'damage' },
      { key: 'ballistic_damage', name: 'Damage with ballistic weapons', short: 'Ballistic', icon: 'icon-ballistic-weapon', ladder: 'damage' },
    ] },
    { key: 'def', label: 'Defense', title: 'Defender', icon: 'icon-defend', rows: [
      { key: 'raids_repelled', name: 'Raids repelled', short: 'Repelled', icon: 'sui-icon-defended' },
      { key: 'damage_blocked', name: 'Damage blocked by defenders', short: 'Blocked', icon: 'sui-icon-defender-block', ladder: 'damage' },
      { key: 'damage_absorbed', name: 'Damage absorbed by armour', short: 'Absorbed', icon: 'sui-icon-armour', ladder: 'damage' },
      { key: 'evaded_jam', name: 'Damage evaded by signal jamming', short: 'Jammed', icon: 'icon-signal-jam', ladder: 'damage' },
      { key: 'evaded_stealth', name: 'Damage evaded by stealth', short: 'Unseen', icon: 'icon-stealth', ladder: 'damage' },
      { key: 'evaded_other', name: 'Damage evaded otherwise', short: 'Evaded', icon: 'sui-icon-deflector-shield', ladder: 'damage' },
    ] },
    { key: 'econ', label: 'Industry', title: 'Industrialist', icon: 'icon-refine', rows: [
      { key: 'alpha_refined', name: 'Alpha refined', short: 'Refined', icon: 'icon-refine', fmt: 'alpha', ladder: 'alpha', scale: 1e6 },
      { key: 'ore_mined', name: 'Ore extracted', short: 'Extracted', icon: 'icon-mine', fmt: 'ore', ladder: 'ore' },
      { key: 'alpha_infused', name: 'Alpha infused', short: 'Infused', icon: 'sui-icon-alpha-matter', fmt: 'alpha', ladder: 'alpha', scale: 1e6 },
      { key: 'planets_drained', name: 'Planets drained dry', short: 'Drained', icon: 'icon-mine', ladder: 'rare' },
    ] },
    { key: 'build', label: 'Construction', title: 'Builder', icon: 'icon-deploy', rows: [
      { key: 'structs_built', name: 'Structs built', short: 'Built', icon: 'sui-icon-deployed-structs' },
    ] },
  ];
  /* Gunnery's four ambit counters are four awards drawn as ONE tile. */
  const FROM = [
    { key: 'damage_from_space', name: 'Damage from space', short: 'Space', icon: 'sui-icon-space', ladder: 'damage' },
    { key: 'damage_from_air', name: 'Damage from air', short: 'Air', icon: 'sui-icon-air', ladder: 'damage' },
    { key: 'damage_from_land', name: 'Damage from land', short: 'Land', icon: 'sui-icon-land', ladder: 'damage' },
    { key: 'damage_from_water', name: 'Damage from water', short: 'Water', icon: 'sui-icon-water', ladder: 'damage' },
  ];
  /* Feats are counters: a feat that can be done again (`times`) says how many times. */
  const FEATS = [
    { key: 'feat_breach_kill', name: 'Killed a raider mid-breach', short: 'Breach kill', icon: 'icon-planetary-shield', ladder: 'feat', times: true },
    { key: 'feat_dry_well', name: 'Won a raid that took nothing', short: 'Dry well', icon: 'icon-undiscovered-ore', ladder: 'feat', times: true },
    { key: 'feat_double_tap', name: 'Killed a Command Ship twice on one planet', short: 'Double tap', icon: 'icon-cmd-post', ladder: 'feat', times: true },
    { key: 'feat_payback', name: 'Beat a player who beat you', short: 'Payback', icon: 'sui-icon-enemy-indicator', ladder: 'feat', times: true },
    { key: 'armour_piercer', name: 'Pierced ablative armour', short: 'Piercer', icon: 'sui-icon-armour', ladder: 'feat' },
  ];
  /* Losses are what was done TO the player. They are not awards: no tier, no pips, not counted. */
  const LOSSES = [
    { key: 'ore_forfeited', name: 'Ore forfeited', fmt: 'ore' },
    { key: 'structs_lost', name: 'Structs lost' },
    { key: 'damage_taken', name: 'Damage taken' },
  ];
  const BY_KEY = {}, AWARDS = [];
  FAMILIES.forEach((f, i) => f.rows.forEach((r, j) => { r.family = f.key; r.order = i; r.defining = j === 0; AWARDS.push(r); }));
  for (const r of FROM) { r.family = 'gun'; r.from = true; AWARDS.push(r); }
  for (const r of FEATS) { r.family = 'feat'; r.feat = true; AWARDS.push(r); }
  for (const r of AWARDS) BY_KEY[r.key] = r;
  const TOTAL = AWARDS.length;

  const ladderOf = row => LADDERS[(row && row.ladder) || 'default'] || LADDERS['default'];
  const fin = v => v != null && v !== '' && typeof v !== 'boolean' && Number.isFinite(Number(v));
  /* The figure, or null when the record did not observe it. `in`, not truthiness: 0 is an answer. */
  function read(counters, key) {
    const c = counters && counters.counters ? counters.counters : counters;
    return c && Object.prototype.hasOwnProperty.call(c, key) && fin(c[key]) ? Number(c[key]) : null;
  }
  /* Which rung a figure stands on, and how far up the next it is. tier 0 = not started; next null = the top rung.
     `value`, `next` and `floor` are in the counter's own unit; the ladder is in the unit shown (row.scale between). */
  function tierOf(value, row) {
    const scale = (row && row.scale) || 1, ladder = ladderOf(row).map(x => x * scale);
    if (value == null) return { tier: 0, next: ladder[0], floor: 0, frac: 0, unknown: true, rungs: ladder.length };
    let t = 0;
    for (let i = 0; i < ladder.length; i++) if (value >= ladder[i]) t = i + 1;
    const floor = t ? ladder[t - 1] : 0, next = t < ladder.length ? ladder[t] : null;
    return { tier: t, next, floor, frac: next == null ? 1 : Math.max(0, Math.min(1, (value - floor) / (next - floor))), unknown: false, rungs: ladder.length };
  }
  const entry = (counters, row) => { const value = read(counters, row.key); return Object.assign({ row, value, feat: !!row.feat }, tierOf(value, row)); };
  /* Every award (33) with its figure and its rung. */
  const all = counters => AWARDS.map(row => entry(counters, row));
  const earned = counters => all(counters).filter(x => x.tier > 0).length;
  /* One reading per family: the tier of its ONE defining counter. `unknown` = that counter was not read. */
  function standing(counters) {
    return FAMILIES.map(f => {
      const e = entry(counters, f.rows[0]);
      return { key: f.key, label: f.label, title: f.title, icon: f.icon, counter: f.rows[0], value: e.value, tier: e.tier, rungs: 6, unknown: e.unknown, roman: e.unknown ? '—' : e.tier ? ROMAN[e.tier] : '0' };
    });
  }
  /* The families that hold a tier, best first (the earlier family when level). */
  const ranked = counters => standing(counters).filter(s => s.tier > 0).sort((a, b) => b.tier - a.tier);
  function title(counters) {
    const best = ranked(counters)[0];
    return best ? best.title.toUpperCase() + ' ' + best.roman : '';
  }
  /* Highest tier first, the rare ladder before the others, a family's defining counter before its others, then the
     family order; one award a family. Never a feat, a loss, an ambit figure, RAIDS LAUNCHED or SHOTS FIRED. */
  function top(counters, n) {
    const seen = new Set(), out = [];
    const rows = FAMILIES.flatMap(f => f.rows).filter(r => !r.untopped).map(r => entry(counters, r)).filter(e => e.tier > 0)
      .sort((a, b) => b.tier - a.tier || (b.row.ladder === 'rare') - (a.row.ladder === 'rare') || b.row.defining - a.row.defining || a.row.order - b.row.order);
    for (const e of rows) { if (seen.has(e.row.family) || out.length >= (n == null ? 3 : n)) continue; seen.add(e.row.family); out.push(e); }
    return out;
  }
  /* The title, then the next families by tier: "RAIDER IV · DESTRUCTION III · GUNNERY III". */
  const words = (counters, n) => { const got = ranked(counters); return got.length ? [title(counters)].concat(got.slice(1, n == null ? 3 : n).map(s => s.label.toUpperCase() + ' ' + s.roman)).join(' · ') : ''; };
  /* Two records like for like: the six defining counters, the leader of each the larger figure. A counter one side
     never read has no leader (it is not even: it is not known). */
  function versus(a, b) {
    const l = standing(a), r = standing(b), lead = { a: 0, b: 0, even: 0, unknown: 0 };
    const rows = l.map((s, i) => {
      const o = r[i], who = s.unknown || o.unknown ? 'unknown' : s.value === o.value ? 'even' : s.value > o.value ? 'a' : 'b';
      lead[who]++;
      return { family: s, a: s, b: o, leader: who };
    });
    return { rows, lead };
  }

  /* The records read in this window, by player: what the menu says of a player without reading anything. */
  const seen = new Map();
  function remember(id, ach) { if (id && ach && ach.counters && typeof ach.counters === 'object') seen.set(String(id), ach); return ach; }
  const cached = id => seen.get(String(id)) || null;

  /* ── Drawing ─────────────────────────────────────────────────────────── */
  /* A figure as the Console writes it: Alpha by K.alpha (μAlpha in), ore and counts as numbers; — when unread. */
  function figure(value, row, t) {
    if (value == null) return K.L('—', t || 'hint');
    if (row && row.fmt === 'alpha') return K.alpha(Number(value) / (row.scale || 1e6), t);
    return K.L(Math.round(Number(value)).toLocaleString('en-US'), t);
  }
  /* Struct art lives beside the stylesheet's own images (../img from kit.css), wherever this page is served from. */
  let artBase = null;
  function base() {
    if (artBase != null) return artBase;
    const link = [...document.querySelectorAll('link[rel="stylesheet"]')].find(l => /(^|\/)kit\.css(\?|$)/.test(l.getAttribute('href') || ''));
    artBase = link ? (link.getAttribute('href') || '').replace(/kit\.css.*$/, '') + '../img/structs/' : '../img/structs/';
    return artBase;
  }
  /* The struct types whose art folder is not their name in kebab case. Two have no art: they keep a glyph. */
  const ART_DIRS = { 'command ship': 'cmd-ship', 'high altitude interceptor': 'interceptor', 'ore extractor': 'extractor', 'ore refinery': 'refinery',
    'orbital shield generator': 'orb-shield', 'jamming satellite': 'jamming-sat', 'planetary defense cannon': 'pdc', 'field generator': 'generator' };
  const NO_ART = new Set(['continental power plant', 'world engine']);
  function artSlug(type) {
    const k = String(type || '').toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (!k || NO_ART.has(k)) return '';
    return ART_DIRS[k] || k.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  }
  /* A struct sprite in a box of `size` px; the glyph when there is no art (or it does not load). */
  function art(slug, size) {
    const s = K.el('span', 'sx-award-art');
    s.style.width = s.style.height = (size || 24) + 'px';
    const glyph = () => { s.replaceChildren(K.ic('deploy')); s.classList.add('sx-award-glyph'); };
    if (!slug) { glyph(); return s; }
    const img = document.createElement('img');
    img.alt = ''; img.onerror = glyph; img.src = base() + slug + '/' + slug + '-struct-base.png';
    s.append(img);
    return s;
  }
  /* An award's own mark: its struct sprite, else its icon (the font's `icon-…` or the sprite sheet's `sui-icon-…`). */
  function mark(row, size) {
    if (row.art) return art(row.art, size || 24);
    const s = K.el('span', 'sx-award-art sx-award-glyph'), name = String(row.icon || 'icon-unknown');
    s.style.width = s.style.height = (size || 24) + 'px';
    s.append(name.startsWith('sui-icon-') ? K.sic(name.slice(9)) : K.ic(name.replace(/^icon-/, ''), 'md'));
    return s;
  }
  function pips(tier, rungs) {
    const w = K.el('span', 'sx-award-pips');
    w.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < rungs; i++) w.append(K.el('i', i < tier ? 'sx-on' : null));
    return w;
  }
  /* The standing: six family emblems, each a filled plate (a reading, not a door), the family's name, the tier of
     its defining counter as a numeral in the display face, and six pips. A family that was not read is dim with a
     dash; one read at zero is a quiet 0. */
  function strip(counters) {
    const w = K.el('div', 'sx-standing');
    w.setAttribute('role', 'group'); w.setAttribute('aria-label', 'Standing');
    for (const s of standing(counters)) {
      const e = K.el('span', 'sx-standing-fam'), held = s.tier > 0;
      e.dataset.family = s.key; e.dataset.tier = s.unknown ? '' : String(s.tier);
      e.dataset.state = s.unknown ? 'unknown' : held ? 'held' : 'none';
      e.title = s.label.toUpperCase() + ' ' + s.roman;
      e.setAttribute('role', 'img'); e.setAttribute('aria-label', s.label + (s.unknown ? ', not recorded' : held ? ', tier ' + s.tier + ' of ' + s.rungs : ', no tier'));
      const plate = K.el('span', 'sx-standing-plate'); plate.append(K.ic(s.icon.replace(/^icon-/, ''), 'md'));
      const name = K.el('span', 'sui-text-tiny sx-standing-name', s.label.toUpperCase());
      const num = K.D(s.roman, held ? 'primary' : 'hint'); num.classList.add('sx-standing-num');
      const line = K.el('span', 'sx-standing-line'); line.append(num, pips(s.unknown ? 0 : s.tier, s.rungs));
      const text = K.el('span', 'sx-standing-text'); text.append(name, line);
      e.append(plate, text);
      w.append(e);
    }
    return w;
  }

  window.ConsoleAwards = { FAMILIES, FROM, FEATS, LOSSES, AWARDS, LADDERS, ROMAN, BY_KEY, TOTAL, tierOf, read, entry, all, earned, standing, title, top, words, versus, remember, cached, figure, artSlug, art, artBase: base, mark, pips, strip };
})();
