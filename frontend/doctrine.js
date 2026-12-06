// Doctrine: rules, the fight, the fix (r24 Phase 6D; board T1 frames 1–4, 4w).
//
// Military's seventh tab. Four views in one pane:
//   rules     (T1:1) a behaviour's rules under the Order that runs each, with
//             its Setting (the knob, in game words), what it did over the
//             window (Fired / Waited, from the decision log, D2) and How Raid
//             picks (its gates, the score floor and weights, read-only order).
//             Beside it: the doctrine in force, the behaviours, your planet,
//             Never picked / Picked first, and the doors.
//   review    (T1:2) a fight on your planet replayed against the doctrine in
//             force then (SimRaid plan 'recorded', D4): the lanes, the moment,
//             Protect my own planet and fleet (state, its door to Settings, and
//             what it would have done: as lived · Protect alone · Protect +
//             rule), and what each of your rules did.
//   rule      (T1:3) + Rule from this moment: a local-write Ticket built on
//             the record at the pinned block, tested by replay, saved as a
//             doctrine version (Signs · none now).
//   versions  (T1:4, 4w) every version with who saved it (YOU · AGENT · GUILD),
//             what changed and the record lived under it; By us · replayed
//             (each version re-picks the sends we really made, from what each
//             scan saw, and Replay all runs every pick, D5 B6a); On us ·
//             replayed (each version's rules over the raids on us the record
//             holds, D5); Restore (a local write with Undo).
//
// Reads: mcp_doctrine, mcp_doctrine_versions, mcp_doctrine_fights,
// mcp_doctrine_replay, mcp_doctrine_by_us, mcp_doctrine_pick_replay,
// mcp_erasures (6A), mcp_roster, mcp_profiles_get.
// Writes: mcp_doctrine_save / _restore / _undo; knobs via mcp_config_set
// {domain:'loop', loop:'raid'} (a result line with Undo; the Orders log makes
// the change a version). Protect is Settings' (Y1): Doctrine shows its state
// and opens Settings; it never writes it.
//
//   window.Doctrine = { render(host, ctx), unmount(host), pin({planet, height}),
//                       show(view), state, simRules(version), outcome(run) }
//
// Doctrine and its replays are private (said once, on the rules view). Every
// name here is another player's word: built with textContent/setAttribute.
(function () {
  'use strict';
  if (window.Doctrine) return;

  var doc = document;
  var NB = ' ';
  var SEP = NB + '· ';
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var LADDER = [0, 1, 2, 3, 5, 8];          // ChargeCalculator (raidview.js chargeLevelOf)
  var WINDOWS = [['24h', '24h'], ['7d', '7d'], ['14d', '14d'], ['since', 'since v']];
  var PROTECT = 'Protect my own planet and fleet';

  // The Raider's rules, by the Order that runs each (T1:1). `n` is its place
  // in the behaviour's list; `rule` its id in the decision log (telemetry.rs
  // rule::*). Sentences are the board's; settings read the live config.
  var RAIDER = [
    { n: 1, order: 'raid', rule: 'raid.veto', law: true, when: 'Always', then: 'Never pick our own guilds, an Ally, a Partner or a Protected player', noun: ['pick vetoed', 'picks vetoed'] },
    { n: 2, order: 'raid', rule: 'raid.rest', law: true, when: 'Always', then: 'Leave anyone who raided or was raided in the last 24 h', sub: 'Patrol may lift this for the guild it hunts', noun: ['pick rested', 'picks rested'] },
    { n: 3, order: 'raid', rule: 'raid.open_window', struct: 'Command Ship', when: function (c) { return 'When a window is open' + SEP + 'and the pile is ' + commas(c.min_ore) + ' ore or more'; }, then: 'Raid with an idle raider: siege kit first, then least ore at risk', knob: 'min_ore', noun: ['raid', 'raids'] },
    { n: 4, order: 'raid', rule: 'raid.siege', struct: 'Mobile Artillery', when: 'When the window is shut', then: 'Siege: its Command Ship, a same-ambit blocker first, then prove', fixed: 'Command Ship (blocker first)', noun: ['raid', 'raids'] },
    { n: 5, order: 'raid', rule: 'raid.rivals_first', struct: 'Command Ship', when: "When a Rival's planet is raidable", then: 'Rank it first', knob: 'rivals_first', noun: ['raid', 'raids'] },
    { n: 6, order: 'raid', rule: 'raid.give_up', struct: 'Frigate', when: function (c) { return 'When a raid has run ' + c.give_up_after_mins + ' min'; }, then: 'Call it off', knob: 'give_up_after_mins', noun: ['call-off', 'call-offs'] },
    { n: 7, order: 'raid', rule: 'raid.cooldown', when: 'After any raid on a planet', then: function (c) { return 'Leave it ' + c.target_cooldown_mins + ' min, doubled per failure, up to 16×'; }, knob: 'target_cooldown_mins', noun: ['planet left', 'planets left'] },
    { n: 8, order: 'raid', rule: 'raid.shield_grind', struct: 'Mobile Artillery', when: 'While a raid proves', then: 'Shoot what feeds their shield, biggest first', fixed: 'fixed', noun: ['shield hull shot', 'shield hulls shot'] },
    { n: 9, order: 'raid', rule: 'raid.cmd_move', struct: 'Command Ship', when: 'When nothing of ours reaches their Command Ship' + SEP + 'and ours survives the exchange', then: "Move it into that ambit · the move spends all its owner's charge (it needs 3) · up to 4 moves a raid", fixed: 'fixed', noun: ['move', 'moves'] },
    { n: 10, order: 'patrol', rule: 'patrol.hunt', struct: 'Mobile Artillery', when: function (c, held) { return 'When Patrol names a guild' + SEP + huntWords(c, held) + SEP + 'their replicants'; }, then: function (c) { return 'Patrol hunts its Command Ship, then what feeds its shield, then every struct, production included' + (c && c.hunt_only ? SEP + 'Raid sends no other raids' : ''); }, knob: 'hunt', noun: ['hunt', 'hunts'] },
    { n: 11, order: 'defend', rule: 'defend.guard', struct: 'Command Ship', when: 'Always', then: 'Keep a blocker and 3 guards on the Command Ship', fixed: '3 guards', noun: ['guard set', 'guards set'] },
    { n: 12, order: 'response', rule: 'response.reactivate', struct: 'Command Ship', when: 'When a raid on us opens' + SEP + 'and our Command Ship is off', then: 'Reactivate it', fixed: 'step 1 · fixed order', noun: ['reactivated', 'reactivated'] },
    { n: 13, order: 'response', rule: 'response.recall', struct: 'Frigate', when: 'When a raid on us opens' + SEP + 'and our fleet is away', then: 'Bring it home', fixed: 'step 2 · fixed order', noun: ['fleet home', 'fleets home'] },
    { n: 14, order: 'response', rule: 'response.shoot', struct: 'Battleship', when: 'When a raid on us opens', then: "Shoot the raider's Command Ship, its blocker first, with every hull on station · each shot spends all of its owner's charge", fixed: 'step 3 · fixed order', noun: ['raid answered', 'raids answered'] },
  ];
  var ORDER_WORD = { raid: 'Raid', patrol: 'Patrol', defend: 'Defend', response: 'Response' };

  // ── Small parts ──────────────────────────────────────────────────────────
  function el(tag, cls, text) {
    var n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = String(text);
    return n;
  }
  function btn(cls, text) { var b = el('button', cls, text); b.type = 'button'; return b; }
  function put(host, parts) {
    (Array.isArray(parts) ? parts : [parts]).forEach(function (p) {
      if (p == null || p === false) return;
      host.appendChild(typeof p === 'string' || typeof p === 'number' ? doc.createTextNode(String(p)) : p);
    });
    return host;
  }
  function str(v) { return v == null ? '' : String(v); }
  function num(v) { var n = Number(v); return v != null && v !== '' && isFinite(n) ? n : null; }
  function commas(n) { var x = num(n); return x == null ? '' : Math.round(x).toLocaleString('en-US'); }
  function two(n) { return (n < 10 ? '0' : '') + n; }
  function hhmm(t) { var d = new Date(t); return two(d.getHours()) + ':' + two(d.getMinutes()); }
  function dayWord(t) { var d = new Date(t); return MONTHS[d.getMonth()] + ' ' + d.getDate(); }
  function nowMs() { var C = window.StructsClock; return C && C.now ? C.now() : Date.now(); }
  function plural(n, w) { return commas(n) + ' ' + (n === 1 ? w[0] : w[1]); }
  function short(b) { return String(b).slice(-3); }   // a block in a fight: its last three digits (190)
  function door(words, fn, name) {
    var a = el('a', 'door');
    a.href = 'javascript:void(0)';
    put(a, [words, ' ', el('span', 'opn v-dir', '›')]);
    if (name) a.setAttribute('aria-label', name);
    a.addEventListener('click', function (e) { e.preventDefault(); fn(); });
    return a;
  }
  function invoke(cmd, args) {
    var T = window.__TAURI__;
    if (!T || !T.core || typeof T.core.invoke !== 'function') return Promise.reject('no bridge');
    try { return Promise.resolve(T.core.invoke(cmd, args || {})); } catch (e) { return Promise.reject(e); }
  }
  function read0(cmd, args) { return invoke(cmd, args).then(function (v) { return v; }, function () { return null; }); }
  function Cmd() { return window.Command || null; }
  function Tk() { return window.Ticket || null; }
  function SR() { return window.SimRaid || null; }
  function go(room, tab) { var C = Cmd(); if (C && C.go) C.go(room, tab); }
  function settings() { go('system', 'protect'); }
  function levelOf(raw) {
    if (raw == null) return null;
    for (var i = 0; i < LADDER.length; i++) if (Number(raw) <= LADDER[i]) return i;
    return LADDER.length - 1;
  }
  function blocksWords(blocks, secs) {
    var m = Math.round(blocks * secs / 60);
    if (m < 60) return '~' + m + ' min';
    return '~' + Math.floor(m / 60) + ' h ' + (m % 60) + ' m';
  }
  function keycap(k) { var T = Tk(); return T && T.keycaps ? T.keycaps(k) : el('kbd', 'kbd v-key', k === 'esc' ? 'Esc' : 'Enter'); }

  var D = {
    host: null, ctx: null, root: null, view: 'rules', window: '14d', behaviour: 'raider',
    model: null, roster: null, profiles: null, versions: null, fights: null, pin: null,
    review: null, replays: {}, fightData: {}, res: null, gen: 0,
    byUs: null, picks: {}, picking: null,
  };

  // ── Names ────────────────────────────────────────────────────────────────
  function primary() {
    var rows = (D.roster && D.roster.rows) || [];
    return rows.filter(function (r) { return r && (r.role === 'primary' || r.index == null); })[0] || null;
  }
  function primaryName() { var p = primary(); return p ? str(p.name || p.player_id) : 'You'; }
  function nameOf(id, names) {
    id = str(id);
    if (names && names[id]) return str(names[id]);
    var rows = (D.roster && D.roster.rows) || [];
    var r = rows.filter(function (x) { return str(x.player_id) === id; })[0];
    if (r && r.name) return str(r.name);
    var g = (((D.model && D.model.lists && D.model.lists.grudges) || []).filter(function (x) { return x && str(x.player_id) === id; }))[0];
    return g && g.label ? str(g.label) : id;
  }
  /* Patrol's hunt list in words: `Rekt Gang first, then Bad Kids`. While
   * Patrol is held the live list is empty and the hold keeps it. */
  function huntList(c) {
    var held = !!(D.model && D.model.patrol_held);
    var list = held ? ((D.model && D.model.patrol_stash) || (c && c.hunt_guilds) || []) : ((c && c.hunt_guilds) || []);
    return list.map(function (g) { return guildName(g); });
  }
  function huntWords(c) {
    var names = huntList(c);
    if (!names.length) return 'no guild named';
    return names.length === 1 ? names[0] + ' first' : names[0] + ' first, then ' + names.slice(1).join(', then ');
  }
  function guildName(gid) {
    var gn = (D.model && D.model.guild_names) || {};
    if (gn[str(gid)]) return str(gn[str(gid)]);
    var L = (D.model && D.model.lists) || {};
    var hit = (L.rival_guilds || []).filter(function (g) { return g && str(g.guild_id) === str(gid); })[0];
    return hit && hit.label ? str(hit.label) : str(gid);
  }

  // ══════════════════════════════════════════════════════════════════════════
  // The model
  // ══════════════════════════════════════════════════════════════════════════
  function readAll() {
    var gen = ++D.gen;
    return Promise.all([
      read0('mcp_doctrine', { window: D.window }),
      read0('mcp_roster'),
      read0('mcp_profiles_get'),
      read0('mcp_doctrine_versions'),
    ]).then(function (r) {
      if (gen !== D.gen) return false;
      D.model = r[0]; D.roster = r[1]; D.profiles = r[2]; D.versions = r[3];
      return true;
    });
  }
  function raidCfg() { return (D.model && D.model.settings && D.model.settings.raid) || null; }
  function counts(rule) { return (D.model && D.model.counts && D.model.counts[rule]) || null; }
  function currentVersion() { return (D.model && D.model.version) || null; }
  function versionRows() { return (D.versions && D.versions.versions) || []; }
  function protectOn() { var p = D.model && D.model.protect; return p ? p.protect_own === true : null; }

  // ══════════════════════════════════════════════════════════════════════════
  // Frame 1 · the rules
  // ══════════════════════════════════════════════════════════════════════════
  function behaviours() {
    var rows = (D.roster && D.roster.rows) || [];
    var n = { raider: 0, productive: 0, bait: 0 };
    rows.forEach(function (r) { var k = r.role === 'bait' ? 'bait' : r.role; if (n[k] != null) n[k]++; });
    var BUILT = { raider: 1, productive: 1, bait: 1, founder: 1 };
    var custom = ((D.profiles && D.profiles.profiles) || []).filter(function (p) { return p && !p.builtin && !BUILT[p.id]; });
    return { n: n, custom: custom };
  }
  function drawAside(col) {
    var v = currentVersion();
    var head = col.appendChild(el('section', 'pnl dc-doc'));
    head.setAttribute('aria-label', 'Doctrines');
    var b = head.appendChild(el('div', 'pnl-b'));
    var h = b.appendChild(el('div', 'row'));
    h.appendChild(el('span', 'dc-vn', 'Doctrine' + SEP + (v ? 'v' + v.v : 'not read')));
    if (v) b.appendChild(el('span', 'xs hint', hhmm(v.at_ms) + SEP + (v.by || 'as found')));
    b.appendChild(el('p', 's2 dc-private', 'Private' + SEP + 'this doctrine and its replays stay on this machine'));

    var lb = col.appendChild(el('section', 'pnl'));
    var body = lb.appendChild(el('div', 'pnl-b'));
    var list = body.appendChild(el('div', 'seg v dc-beh'));
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', 'Behaviours and your planet');
    var bh = behaviours();
    var opt = function (key, label, sub, kbd) {
      var o = list.appendChild(el('div'));
      o.setAttribute('role', 'option');
      o.setAttribute('data-beh', key);
      o.tabIndex = D.behaviour === key ? 0 : -1;
      o.setAttribute('aria-selected', D.behaviour === key ? 'true' : 'false');
      if (D.behaviour === key) o.classList.add('on');
      put(o, [label]);
      if (kbd) { o.setAttribute('aria-keyshortcuts', 'Meta+' + kbd); }
      if (sub) o.appendChild(el('span', 's2', sub));
      o.addEventListener('click', function () { D.behaviour = key; draw(); });
      return o;
    };
    var c = function (r) { var x = counts(r); return x ? (num(x.fired) || 0) : 0; };
    list.appendChild(el('span', 'lbl-s hint', 'Behaviours'));
    var sends = c('raid.open_window') + c('raid.siege') + c('raid.rivals_first');
    opt('raider', 'Raiders' + SEP + plural(bh.n.raider, ['player', 'players']), RAIDER.length + ' rules' + (D.model ? SEP + windowWord() + ': ' + plural(sends, ['raid', 'raids']) + ' and ' + plural(c('patrol.hunt'), ['hunt', 'hunts']) + ' sent' : ''), 1);
    opt('productive', 'Productive' + SEP + plural(bh.n.productive, ['player', 'players']), null, 2);
    opt('bait', 'Decoy' + SEP + plural(bh.n.bait, ['player', 'players']), null, 3);
    if (bh.custom.length) {
      list.appendChild(el('span', 'lbl-s hint', 'Overrides' + SEP + bh.custom.length));
      bh.custom.forEach(function (p) { opt('p:' + str(p.id), str(p.label || p.id), null); });
    }
    list.appendChild(el('span', 'lbl-s hint', 'Your planet'));
    var mine = simRules(currentVersion());
    opt('planet', primaryName() + SEP + 'your planet', mine.length - 1 + ' rules' + SEP + ((currentVersion() && currentVersion().rules) || []).length + ' yours');

    var L = (D.model && D.model.lists) || {};
    var cn = L.counts || {};
    var lists = body.appendChild(el('dl', 'kv dc-lists'));
    var row = function (k, v) { var d = lists.appendChild(el('div')); d.appendChild(el('dt', null, k)); d.appendChild(el('dd', null, v)); };
    var prot = (L.protected_players || []).length;
    if (cn.allied_words) row('Never picked', str(cn.allied_words) + (prot ? SEP + 'Protected ' + prot : ''));
    if (cn.rival_words) row('Picked first', str(cn.rival_words));
    var doors = body.appendChild(el('div', 'col dc-doors'));
    doors.appendChild(door('Rivals & allies', function () { go('military', 'rivals'); }));
    doors.appendChild(door('Versions', function () { show('versions'); }));
  }
  function windowWord() { return D.window === 'since' ? 'since v' + (currentVersion() ? currentVersion().v : '') : D.window.replace('d', ' d').replace('h', ' h'); }
  function setting(r, c) {
    var cell = el('span', 'dc-set');
    if (r.law) { cell.textContent = 'standing law' + SEP + 'fixed'; return cell; }
    if (!c) { cell.textContent = r.fixed || ''; return cell; }
    var pick = function (label, name, values, cur, write) {
      var s = cell.appendChild(el('select', 'pick'));
      s.setAttribute('aria-label', name);
      values.forEach(function (v) { var o = s.appendChild(el('option', null, v[1])); o.value = String(v[0]); if (String(v[0]) === String(cur)) o.selected = true; });
      s.addEventListener('change', function () { write(s.value); });
      if (label) cell.insertBefore(el('span', 'xs hint', label + ' '), s);
      return s;
    };
    switch (r.knob) {
      case 'min_ore':
        pick('min pile', 'Minimum pile, ' + commas(c.min_ore) + ' ore', [[100, '100 ore'], [500, '500 ore'], [1000, '1,000 ore'], [2000, '2,000 ore'], [5000, '5,000 ore']].concat([[c.min_ore, commas(c.min_ore) + ' ore']]).filter(uniq), c.min_ore, function (v) { knob('min_ore', Number(v), 'min pile ' + commas(c.min_ore) + ' → ' + commas(v) + ' ore'); });
        return cell;
      case 'rivals_first':
        pick(null, 'Rivals first, ' + (c.rivals_first ? 'on' : 'off'), [[true, 'Rivals first · on'], [false, 'Rivals first · off']], c.rivals_first, function (v) { knob('rivals_first', v === 'true', 'Rivals first ' + (v === 'true' ? 'on' : 'off')); });
        return cell;
      case 'give_up_after_mins':
        pick(null, 'Call off after, ' + c.give_up_after_mins + ' minutes', [[30, 'after 30 min'], [45, 'after 45 min'], [60, 'after 60 min'], [90, 'after 90 min'], [c.give_up_after_mins, 'after ' + c.give_up_after_mins + ' min']].filter(uniq), c.give_up_after_mins, function (v) { knob('give_up_after_mins', Number(v), 'call off after ' + c.give_up_after_mins + ' → ' + v + ' min'); });
        return cell;
      case 'target_cooldown_mins':
        pick(null, 'Cooldown, ' + c.target_cooldown_mins + ' minutes', [[60, '60 min'], [120, '120 min'], [240, '240 min'], [c.target_cooldown_mins, c.target_cooldown_mins + ' min']].filter(uniq), c.target_cooldown_mins, function (v) { knob('target_cooldown_mins', Number(v), 'cooldown ' + c.target_cooldown_mins + ' → ' + v + ' min'); });
        return cell;
      case 'hunt':
        var held = !!(D.model && D.model.patrol_held);
        cell.appendChild(el('span', null, held ? 'empty while held' + SEP + 'on Resume: ' + huntWords(c).replace(' first,', ',') : huntWords(c)));
        var sw = cell.appendChild(el('span', 'row dc-sw'));
        // r24 D7: no other raids while Patrol names a guild (auto_raid hunt_only).
        [['hunt_bots_only', 'replicants only'], ['hunt_skips_rest', 'waive 24 h rest'], ['hunt_only', 'no other raids']].forEach(function (k) {
          var lab = sw.appendChild(el('label', 'ck'));
          var cb = lab.appendChild(el('input'));
          cb.type = 'checkbox';
          cb.checked = !!c[k[0]];
          cb.disabled = held;
          lab.appendChild(el('span', null, k[1]));
          cb.addEventListener('change', function () { knob(k[0], cb.checked, k[1] + ' ' + (cb.checked ? 'on' : 'off')); });
        });
        return cell;
    }
    cell.textContent = r.fixed || '';
    return cell;
  }
  function uniq(v, i, a) { return a.findIndex(function (x) { return String(x[0]) === String(v[0]); }) === i; }
  /* A knob: the whole Raid config with one field changed, through the Config
   * write every Order uses; the result line's Undo writes the old value back. */
  function knob(key, value, words) {
    var cfg = raidCfg();
    if (!cfg) return;
    var before = Object.assign({}, cfg);
    var next = Object.assign({}, cfg);
    next[key] = value;
    invoke('mcp_config_set', { domain: 'loop', payload: { loop: 'raid', config: next } }).then(function () {
      var T = Tk();
      if (T && T.localLine && D.res) {
        T.localLine(D.res, { act: 'doctrine', words: [words], undo: function () {
          return invoke('mcp_config_set', { domain: 'loop', payload: { loop: 'raid', config: before } }).then(function () { refresh(); return { words: [words + ' undone'] }; });
        } });
      }
      refresh();
    }, function (e) {
      if (D.res) { D.res.textContent = ''; D.res.appendChild(el('p', 'res warn', words + ' not done' + SEP + str(e && e.message || e))).setAttribute('role', 'alert'); }
    });
  }
  function bar(n, max) {
    var s = el('span', 'vbar');
    s.setAttribute('aria-hidden', 'true');
    s.style.width = (max ? Math.round(48 * n / max) : 0) + 'px';
    return s;
  }
  function drawRules(col) {
    var c = raidCfg();
    var v = currentVersion();
    var sec = col.appendChild(el('section', 'pnl dc-rules'));
    var h = sec.appendChild(el('div', 'pnl-h'));
    var h2 = h.appendChild(el('h2', null, 'Raider' + SEP + 'rules'));
    h2.id = 'dc-rules-h';
    h.appendChild(el('span', 'xs hint', RAIDER.length + (v ? SEP + 'v' + v.v : '')));
    h.appendChild(el('span', 'grow'));
    var seg = h.appendChild(el('div', 'seg sm'));
    seg.setAttribute('role', 'radiogroup');
    seg.setAttribute('aria-label', 'Counts over');
    WINDOWS.forEach(function (w) {
      var b = seg.appendChild(btn(null, w[0] === 'since' ? 'since ' + (v ? 'v' + v.v : 'v') : w[1]));
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', D.window === w[0] ? 'true' : 'false');
      b.setAttribute('data-window', w[0]);
      b.addEventListener('click', function () { D.window = w[0]; refresh(); });
    });
    h.appendChild(door('Review a fight', function () { show('review'); }));
    var body = sec.appendChild(el('div', 'pnl-b'));
    if (!c) { body.appendChild(el('p', 'hint', 'Raid settings not read')); return; }

    // The hulls every Raider flies (the raider profile's loadout).
    var raider = ((D.profiles && D.profiles.profiles) || []).filter(function (p) { return p && p.id === 'raider'; })[0];
    if (raider && raider.loadout && raider.loadout.length) {
      var strip = body.appendChild(el('p', 's2 dc-hulls'));
      var parts = raider.loadout.map(function (l) { return str(l.type_name) + ((l.want || 1) > 1 ? ' ×' + l.want : ''); });
      put(strip, ['every one flies' + SEP, parts.join(SEP)]);
    }

    // How Raid picks, in the app's order (read-only order; the floor and the weights are settings).
    var how = body.appendChild(el('div', 'dc-how'));
    how.setAttribute('role', 'group');
    how.setAttribute('aria-label', 'How Raid picks a target, in order');
    var line = how.appendChild(el('p', 's2'));
    put(line, [el('span', 'lbl-s hint', 'How Raid picks'), ' gates: vetoes, 24 h rest, ' + commas(c.min_ore) + '-ore pile, one raid per planet, ' + c.target_cooldown_mins + ' min cooldown ', el('span', 'to v-dir', '→'), ' then score ≥ ']);
    var ms = line.appendChild(el('select', 'pick'));
    ms.setAttribute('aria-label', 'Minimum score, ' + c.min_score + ', menu');
    [20, 25, 30, 40, 50, 60, c.min_score].filter(function (x, i, a) { return a.indexOf(x) === i; }).sort(function (a, b) { return a - b; }).forEach(function (x) { var o = ms.appendChild(el('option', null, String(x))); o.value = String(x); if (x === c.min_score) o.selected = true; });
    ms.addEventListener('change', function () { knob('min_score', Number(ms.value), 'min score ' + c.min_score + ' → ' + ms.value); });
    put(line, [' ', el('span', 'to v-dir', '→'), ' then Patrol\'s guild' + (D.model.patrol_held ? ' (none while held)' : '') + ' ', el('span', 'to v-dir', '→'), ' then Rivals ', el('span', 'to v-dir', '→'), ' then best score']);
    var wts = how.appendChild(el('p', 's2 dc-wts'));
    wts.appendChild(el('span', 'lbl-s hint', 'weights' + SEP + '0 to 2'));
    [['w_ore', 'ore'], ['w_opening', 'open window'], ['w_weakness', 'weakness'], ['w_grudge', 'grudge']].forEach(function (w) {
      var cur = num(c[w[0]]);
      put(wts, [' ' + w[1] + ' ']);
      var s = wts.appendChild(el('select', 'pick'));
      s.setAttribute('aria-label', 'Weight, ' + w[1] + ', ' + (cur == null ? '' : cur.toFixed(1)) + ' of 2, menu');
      [0, 0.2, 0.4, 0.6, 0.8, 1, 1.2, 1.4, 1.6, 1.8, 2].forEach(function (x) { var o = s.appendChild(el('option', null, x.toFixed(1))); o.value = String(x); if (cur != null && Math.abs(cur - x) < 1e-9) o.selected = true; });
      s.addEventListener('change', function () { knob(w[0], Number(s.value), w[1] + ' ' + (cur == null ? '' : cur.toFixed(1)) + ' → ' + Number(s.value).toFixed(1)); });
    });
    var pk = (D.model && D.model.picks) || {};
    if ((pk.next || []).length) {
      var np = how.appendChild(el('p', 's2 dc-next'));
      np.appendChild(el('span', 'lbl-s hint', 'Next picks '));
      (pk.next || []).forEach(function (x, i) { put(np, [(i ? SEP : '') + (i + 1) + ' ', el('bdi', null, nameOf(x.player, null) === str(x.player) && x.name ? str(x.name) : nameOf(x.player))]); });
    }
    if ((pk.stopped || []).length) {
      var sp = how.appendChild(el('p', 's2 dc-stopped'));
      sp.appendChild(el('span', 'lbl-s hint', 'Stopped '));
      (pk.stopped || []).forEach(function (x, i) { put(sp, [(i ? SEP : ''), el('bdi', null, str(x.name || x.player)), SEP + 'Rival' + SEP + str(x.why)]); });
    }

    // The grid: rules grouped by the Order that runs them.
    var tbl = body.appendChild(el('table', 'tbl dc-grid'));
    tbl.setAttribute('aria-labelledby', h2.id);
    tbl.setAttribute('role', 'grid');
    var hr = tbl.appendChild(el('thead')).appendChild(el('tr'));
    ['Struct', 'Rule', 'Setting', 'Acted' + SEP + windowWord(), 'Waited'].forEach(function (t, i) {
      var th = hr.appendChild(el('th', i >= 3 ? 'r' : null, t));
      th.setAttribute('scope', 'col');
      if (i === 4) th.title = 'It matched, and a gate, the cap or a hold stopped it';
    });
    var max = 0;
    RAIDER.forEach(function (r) { var x = counts(r.rule); if (x) max = Math.max(max, (num(x.fired) || 0) + (r.law ? num(x.held) || 0 : 0)); });
    var tb = tbl.appendChild(el('tbody'));
    var lastOrder = null;
    var orderRows = (D.orders && D.orders.orders) || [];
    RAIDER.forEach(function (r) {
      if (r.order !== lastOrder) {
        lastOrder = r.order;
        var gr = tb.appendChild(el('tr', 'dc-og'));
        var gth = gr.appendChild(el('th', 'rh'));
        gth.colSpan = 5;
        gth.setAttribute('scope', 'rowgroup');
        var o = orderRows.filter(function (x) { return x && x.id === r.order; })[0];
        put(gth, [el('span', 'dc-on', ORDER_WORD[r.order]), o ? ' ' : '', o ? el('span', 'xs ' + (o.state === 'holding' ? 'warn' : 'hint'), str(o.state)) : null]);
        if (r.order === 'response') gth.appendChild(el('span', 'xs hint', SEP + 'these three, in this order'));
      }
      var tr = tb.appendChild(el('tr'));
      tr.setAttribute('data-rule', r.rule);
      tr.appendChild(el('td', 'dc-st', r.struct || 'none'));
      var th = tr.appendChild(el('th', 'rh'));
      th.setAttribute('scope', 'row');
      var when = typeof r.when === 'function' ? r.when(c, !!D.model.patrol_held) : r.when;
      var then = typeof r.then === 'function' ? r.then(c) : r.then;
      put(th, [el('span', 'dc-rn', 'Raider' + SEP + r.n), ' ', el('span', null, when), SEP, el('span', 'dc-then', then)]);
      if (r.sub) th.appendChild(el('span', 's2', r.sub));
      tr.appendChild(el('td')).appendChild(setting(r, c));
      var x = counts(r.rule);
      var fired = x ? (num(x.fired) || 0) : null, held = x ? (num(x.held) || 0) : null;
      var acted = tr.appendChild(el('td', 'r'));
      if (r.law) { if (held != null) put(acted, [bar(held, max), ' ', plural(held, r.noun)]); else acted.textContent = 'no record'; }
      else if (fired != null) put(acted, [bar(fired, max), ' ', plural(fired, r.noun)]);
      else acted.textContent = 'no record';
      var waited = tr.appendChild(el('td', 'r'));
      waited.textContent = r.law ? 'none' : (held ? commas(held) + ' waited' : (x ? 'none' : 'no record'));
    });

    var cap = D.model && D.model.captains;
    if (cap) {
      var cp = body.appendChild(el('p', 's2 dc-cap'));
      var word = { measured: 'steady', human: 'varied', wild: 'wild', off: 'off' }[str(cap.preset)] || str(cap.preset);
      put(cp, [el('span', 'lbl-s hint', 'Captains '), word + SEP + 'they pick the best move most of the time' + SEP + 'temperature ' + (num(cap.temperature) || 0).toFixed(2) + SEP + 'mistakes ' + Math.round((num(cap.mistake_rate) || 0) * 100) + '%']);
    }
    var most = RAIDER.map(function (r) { var x = counts(r.rule); return { r: r, n: x ? num(x.fired) || 0 : 0 }; }).sort(function (a, b) { return b.n - a.n; })[0];
    if (most && most.n) body.appendChild(el('p', 'xs hint', 'Most work: Raider' + SEP + most.r.n + SEP + plural(most.n, most.r.noun)));
  }
  function drawPlanetRules(col) {
    var sec = col.appendChild(el('section', 'pnl dc-rules'));
    var h = sec.appendChild(el('div', 'pnl-h'));
    h.appendChild(el('h2', null, primaryName() + SEP + 'your planet'));
    h.appendChild(el('span', 'grow'));
    h.appendChild(door('Review a fight', function () { show('review'); }));
    var body = sec.appendChild(el('div', 'pnl-b'));
    var list = body.appendChild(el('ol', 'dc-mine'));
    simRules(currentVersion()).forEach(function (r) {
      var li = list.appendChild(el('li'));
      put(li, [el('span', 'dc-rn', ruleLabel(r)), ' ', ruleSentence(r)]);
    });
    protectLine(body);
  }

  // ══════════════════════════════════════════════════════════════════════════
  // Your planet's rules as SimRaid plays them (D4)
  // ══════════════════════════════════════════════════════════════════════════
  /* The doctrine for your own planet as SimRaid's defender rules: Response's
   * built-in steps (grudge, charge held, Reactivate, Bring it home, shoot with
   * your own hulls when the version lets them), a player rule in its place
   * (Guard the Extractor replaces Bring it home when it retires it), the
   * rules of engagement's retreat (advised), and Defend's guard. */
  function simRules(version) {
    var v = version || {};
    var retired = (v.retired || []).map(str);
    var player = (v.rules || []).filter(function (r) { return r && r.loop === 'response' && r.then; });
    var rules = [
      { id: 'p1', act: 'grudge', name: 'grudge' },
      { id: 'p2', act: 'hold_charge', name: 'hold charge' },
      { id: 'p3', act: 'reactivate', needs_protect: true, name: 'Reactivate it' },
    ];
    var g = player.filter(function (r) { return r.then.kind === 'recall_guard' || r.then.kind === 'recall_shoot' || r.then.kind === 'recall'; })[0];
    if (g) {
      rules.push({ id: 'p4', act: g.then.kind, guard: g.then.guard, ward: g.then.ward, needs_protect: g.needs_protect !== false, name: str(g.name), player: true });
      if (retired.indexOf('Bring it home') < 0) rules.push({ id: 'p4b', act: 'recall', needs_protect: true, name: 'Bring it home' });
    } else if (retired.indexOf('Bring it home') < 0) {
      rules.push({ id: 'p4', act: 'recall', needs_protect: true, name: 'Bring it home' });
    }
    rules.push({ id: 'p5', act: 'shoot', own_hulls: v.own_hulls === true, name: 'shoot' });
    rules.push({ id: 'p6', act: 'advise', hp: 3, name: 'retreat' });
    rules.push({ id: 'defend', act: 'defend', needs_protect: true, name: 'Guard your own planet' });
    return rules;
  }
  function ruleLabel(r) {
    if (r.id === 'defend') return 'Defend';
    var i = { p1: 1, p2: 2, p3: 3, p4: 4, p4b: 4, p5: 5, p6: 6 }[r.id];
    return primaryName() + SEP + i + (r.player ? SEP + r.name : '');
  }
  function ruleSentence(r) {
    switch (r.act) {
      case 'grudge': return 'Response' + SEP + 'When a raid on your planet opens' + SEP + 'Mark the raider a Rival';
      case 'hold_charge': return 'Response' + SEP + 'When a raid on your planet opens' + SEP + 'Hold your charge for the fight';
      case 'reactivate': return 'Response' + SEP + 'When a raid on your planet opens' + SEP + 'and your Command Ship is off' + SEP + 'Reactivate it';
      case 'recall': return 'Response' + SEP + 'When a raid on your planet opens' + SEP + 'and your fleet is away' + SEP + 'Bring it home';
      case 'recall_guard': return 'Response' + SEP + 'When a raid on your planet opens' + SEP + 'and your fleet is away' + SEP + 'Bring your fleet home, then Guard your ' + extractorWord(r.ward) + ' with your ' + str(r.guard);
      case 'recall_shoot': return 'Response' + SEP + 'When a raid on your planet opens' + SEP + 'and your fleet is away' + SEP + 'Bring your fleet home, then shoot his Command Ship';
      case 'shoot': return 'Response' + SEP + 'When a raid on your planet opens' + SEP + "Shoot the raider's Command Ship with hulls on station";
      case 'advise': return 'AGENT advises, no act' + SEP + 'When your Command Ship is under 3 HP' + SEP + 'Bring the fleet home';
      case 'defend': return 'Guard your own planet';
    }
    return '';
  }
  function extractorWord(w) { return w === 'Ore Extractor' ? 'Extractor' : w === 'Ore Refinery' ? 'Refinery' : str(w); }
  function protectLine(host) {
    var on = protectOn();
    var g = host.appendChild(el('div', 'row dc-protect'));
    g.setAttribute('role', 'group');
    g.setAttribute('aria-label', PROTECT);
    put(g, [el('span', null, PROTECT), ' ', el('span', 'pill' + (on ? '' : ' warn'), on == null ? 'not read' : on ? 'on' : 'off')]);
    if (on === false) g.appendChild(door('Turn on in Settings', settings, 'Turn on ' + PROTECT + ', in Settings'));
    else g.appendChild(door('Settings', settings, PROTECT + ', in Settings'));
    return g;
  }

  /* A run as words: what fell, what the clock lost, the ore. */
  function outcome(run, secs, names, keptOre) {
    if (!run) return null;
    var ex = (run.destroyed || []).filter(function (d) { return d.side === 'defender' && d.type === 'Ore Extractor'; })[0];
    var er = (run.erased || []).filter(function (e) { return e.type === 'Ore Extractor'; })[0];
    var parts = [];
    if (ex) parts.push('Extractor destroyed ' + short(ex.block));
    if (er) parts.push(blocksWords(er.blocks, secs) + ' erased');
    if (!ex) {
      var hp = run.hp || {};
      var exId = Object.keys(hp).filter(function (id) { return (names && names[id] === 'Ore Extractor'); })[0];
      parts.push('Extractor kept' + (exId != null && hp[exId] > 0 ? ' at HP ' + hp[exId] + ' of 6' : '') + SEP + '0 h erased');
    }
    if (run.result === 'landed') parts.push(commas(run.ore) + ' ore taken');
    else if (keptOre) parts.push(commas(keptOre) + ' ore kept');
    return { ex: ex, er: er, words: parts.join(SEP), landed: run.result === 'landed', kept: !ex };
  }
  function structTypes(snap) {
    var S = window.SimulatorTypes, by = {};
    ((S && S.types) || []).forEach(function (t) { by[t.id] = t.type; });
    var out = {};
    ((snap && snap.structs) || []).forEach(function (s) { out[str(s.id)] = by[num(s.type_id)] || null; });
    return out;
  }
  function replay(data, rules, protect, extra) {
    var S = SR();
    if (!S || !data || !data.snapshot) return null;
    return S.run(data.snapshot, Object.assign({ seed: str(data.planet) + '@' + str(data.height), plan: 'recorded', recorded: data.recorded, defender: { mode: 'auto', rules: rules, protect: protect } }, extra || {}));
  }

  // ══════════════════════════════════════════════════════════════════════════
  // Frame 2 · the review of a fight
  // ══════════════════════════════════════════════════════════════════════════
  /* A door elsewhere (the Log's `where it began`, P1:3) pins the fight at its
   * block: {planet, height}. */
  function pin(p) {
    if (!p || !p.planet) return;
    D.pin = { planet: str(p.planet), height: num(p.height) };
    D.review = null;
    D.view = 'review';
  }
  function loadReview() {
    var want = D.pin && D.pin.height != null ? D.pin : null;
    var onPlanet = D.pin && D.pin.planet;
    var pick = want ? Promise.resolve(want) : read0('mcp_erasures', { window: '14d' }).then(function (e) {
      // The newest fight on your own planet that cost you work (on the pinned
      // planet when a door named one), else none.
      var me = primary() && str(primary().player_id);
      var row = ((e && e.rows) || []).filter(function (r) { var k = r.kv || r; return k && (!me || str(k.owner) === me) && k.cause === 'fire' && (!onPlanet || str(k.planet) === onPlanet); })[0];
      var k = row && (row.kv || row);
      return k ? { planet: str(k.planet), height: num(k.at) } : null;
    });
    return pick.then(function (f) {
      if (!f || !f.planet || f.height == null) return null;
      D.pin = f;
      return Promise.all([
        read0('mcp_doctrine_replay', { planet: f.planet, height: f.height }),
        read0('mcp_erasures', { window: '30d', planet: f.planet }),
      ]).then(function (r) {
        if (!r[0]) return { pin: f, data: null };
        return { pin: f, data: r[0], erasures: (r[1] && r[1].rows) || [] };
      });
    });
  }
  function versionThen(data) { return (data && data.version) || null; }
  function versionWithRule() {
    return versionRows().filter(function (v) { return (v.rules || []).some(function (r) { return r && r.then && r.then.kind === 'recall_guard'; }) && !v.undone_by; })[0] || null;
  }
  function secsOf(data) { return num(data && data.snapshot && data.snapshot.sim && data.snapshot.sim.block_secs) || 5.28; }
  function drawReview(col) {
    col = col.appendChild(el('div', 'dc-rv'));   // the review, and what each rule did beside it (T1:2)
    var sec = col.appendChild(el('section', 'pnl dc-review'));
    var h = sec.appendChild(el('div', 'pnl-h'));
    var h2 = h.appendChild(el('h2', null, 'Review' + SEP + 'against the doctrine'));
    h2.id = 'dc-review-h';
    h.appendChild(el('span', 'grow'));
    h.appendChild(door('Rules', function () { show('rules'); }));
    var body = sec.appendChild(el('div', 'pnl-b'));
    if (!D.review) {
      body.appendChild(el('p', 'hint', 'Reading the fight')).setAttribute('role', 'status');
      loadReview().then(function (r) { D.review = r || { none: true }; if (D.view === 'review') draw(); });
      return;
    }
    if (D.review.none) { body.appendChild(el('p', 'hint', 'No fight on your planet in the record')); return; }
    var data = D.review.data;
    if (!data) { body.appendChild(el('p', 'hint', 'The fight at ' + str(D.review.pin.planet) + ' could not be read')); return; }
    var names = data.names || {};
    var secs = secsOf(data);
    var snap = data.snapshot || {}, rec = data.recorded || {};
    var raiderId = str((rec.raider && rec.raider.id) || snap.raider_id);
    var raider = nameOf(raiderId, names);
    var types = structTypes(snap);
    var then = versionThen(data);
    var v1 = replay(data, simRules(then), then ? then.protect === true : false);
    var lived = v1 && v1.runs[0];
    var o = outcome(lived, secs, types);
    var acts = rec.acts || [];
    var landed = acts.filter(function (a) { return a.kind === 'landed'; })[0];
    var t0 = num(rec.t_ms);
    var endBlock = landed ? landed.block : (acts.length ? acts[acts.length - 1].block : data.height);
    var span = t0 != null ? dayWord(t0) + SEP + hhmm(t0) + '–' + hhmm(t0 + (endBlock - data.height) * secs * 1000) : null;

    var fightRow = body.appendChild(el('div', 'row dc-fight'));
    var fm = fightRow.appendChild(el('span', 'pick'));
    fm.textContent = 'Fight' + SEP + raider + (t0 != null ? SEP + dayWord(t0) : '');
    fm.setAttribute('aria-label', 'Fight, ' + raider + (t0 != null ? ', ' + dayWord(t0) : ''));
    fightRow.appendChild(el('span', 'xs hint', 'raid on ' + str(data.planet)));
    if (then) fightRow.appendChild(el('span', 'pill', 'Doctrine v' + then.v + SEP + 'in force then'));

    // The story line (THEM).
    var er = (D.review.erasures || []).map(function (x) { return x.kv || x; }).filter(function (k) { return lived && (lived.erased || []).some(function (e) { return e.id === str(k.struct_id); }); })[0];
    var story = body.appendChild(el('p', 'dc-story'));
    put(story, [el('span', 'pill them', 'THEM'), ' ', el('bdi', null, raider), ' raided your planet' + (span ? SEP + span : '') + (landed && lived && lived.result === 'landed' ? SEP + 'landed' : '')]);
    if (o) {
      var bits = [];
      if (lived.result === 'landed') bits.push(commas(lived.ore) + ' ore taken');
      if (o.ex) {
        var killer = acts.filter(function (a) { return a.kind === 'attack' && a.block === o.ex.block; })[0];
        bits.push((killer ? 'his ' + str(types[killer.struct] || 'fleet') : 'his fleet') + ' destroyed your Extractor at ' + short(o.ex.block));
      }
      if (o.er) bits.push(blocksWords(o.er.blocks, secs) + ' of mining erased');
      if (er && num(er.short_of_ripe_blocks)) bits.push(blocksWords(num(er.short_of_ripe_blocks), secs) + ' short of ripe');
      story.appendChild(el('span', 's2', bits.join(SEP)));
    }

    // The lanes, as a table (blocks across).
    var blocks = [data.height].concat(acts.filter(function (a) { return a.block > data.height; }).map(function (a) { return a.block; })).filter(function (b, i, a) { return a.indexOf(b) === i; }).sort();
    var lanes = body.appendChild(el('table', 'tbl cmp dc-lanes'));
    lanes.setAttribute('aria-label', raider + "'s raid on " + str(data.planet) + ', block by block');
    var hr = lanes.appendChild(el('thead')).appendChild(el('tr'));
    hr.appendChild(el('th', null, ''));
    blocks.forEach(function (b) { hr.appendChild(el('th', 'r', short(b))).setAttribute('scope', 'col'); });
    var tb = lanes.appendChild(el('tbody'));
    var lane = function (label, cell) {
      var tr = tb.appendChild(el('tr'));
      tr.appendChild(el('th', 'rh', label)).setAttribute('scope', 'row');
      blocks.forEach(function (b) { tr.appendChild(el('td', 'r', cell(b) || '')); });
    };
    lane(raider + "'s fleet", function (b) { return b === data.height ? 'arrived' : acts.some(function (a) { return a.block === b && a.kind === 'attack'; }) ? 'shot' : ''; });
    lane('Your Extractor', function (b) { return o && o.ex && o.ex.block === b ? 'destroyed' : acts.some(function (a) { return a.block === b && a.kind === 'attack' && types[a.target] === 'Ore Extractor'; }) ? 'hit' : ''; });
    lane('Window', function (b) { return b === data.height ? (snap.sim && snap.sim.defender_fleet_away ? 'open: your fleet away' : 'open') : ''; });
    lane('His proof', function (b) { return landed && landed.block === b ? (lived && lived.result === 'landed' ? 'landed · ' + commas(lived.ore) + ' ore' : 'refused') : ''; });
    lane('Doctrine v' + (then ? then.v : '?'), function (b) {
      if (b !== data.height || !lived) return '';
      var acted = Object.keys(lived.rules || {}).filter(function (k) { var x = lived.rules[k]; return x.fired != null && x.act !== 'grudge' && x.act !== 'hold_charge'; }).length;
      return acted ? '' : 'no defence' + SEP + (endBlock - data.height) + ' blocks';
    });

    // The moment.
    var mom = body.appendChild(el('p', 's2 dc-moment'));
    var fired = lived ? Object.keys(lived.rules || {}).filter(function (k) { return lived.rules[k].fired != null; }) : [];
    var firedWords = fired.filter(function (k) { return /^p\d/.test(k); }).map(function (k) { return k.replace('p', ''); });
    var today = currentVersion();
    var todayRun = today ? replay(data, simRules(today), protectOn() === true) : null;
    var same = todayRun && lived && outcome(todayRun.runs[0], secs, types).words === o.words;
    put(mom, [el('span', 'lbl-s hint', 'The moment'), ' ' + commas(data.height) + (t0 != null ? SEP + hhmm(t0) : '') + SEP + 'a raid on your planet opened' + (snap.sim && snap.sim.defender_fleet_away ? SEP + 'your fleet away' : '') +
      (firedWords.length ? SEP + primaryName() + SEP + firedWords.join(' and ') + ' fired' : '') +
      (lived && o && !o.kept ? SEP + 'nothing defended your planet for ' + (endBlock - data.height) + ' blocks (' + short(data.height) + '–' + short(endBlock) + ')' : '') +
      (same && today ? SEP + "under today's v" + today.v + ', with Protect ' + (protectOn() ? 'on' : 'off') + ', it lands the same way' : '')]);

    // Protect: its state, its door, and what it would have done (credited separately).
    var pg = body.appendChild(el('div', 'pnl dc-pcells'));
    var pb = pg.appendChild(el('div', 'pnl-b'));
    protectLine(pb);
    var cells = pb.appendChild(el('div', 'grid3 dc-cells'));
    var cell = function (head, state, words, cls) {
      var c = cells.appendChild(el('div', 'col dc-cell' + (cls ? ' ' + cls : '')));
      put(c, [el('span', 'lbl-s hint', head), ' ', el('span', 'pill' + (state === 'off' ? ' warn' : ''), state), ' ', el('span', 's2', words)]);
      return c;
    };
    var thenV = then ? 'v' + then.v : 'then';
    cell('As lived' + SEP + thenV, then && then.protect ? 'on' : 'off', o ? o.words : 'not replayed');
    var alone = replay(data, simRules(then), true);
    var ao = alone && outcome(alone.runs[0], secs, types);
    if (ao) {
      var shuts = alone.lands_first === 0 ? ['window shuts', (lived && lived.result === 'landed' ? commas(lived.ore) + ' ore kept' : 'ore kept')] : [];
      cell('Protect' + SEP + thenV + (today && then && today.v !== then.v ? '–v' + today.v : ''), 'on', shuts.concat([ao.ex ? 'Extractor destroyed ' + short(ao.ex.block) : 'Extractor kept']).join(SEP));
    }
    var vr = versionWithRule();
    if (vr) {
      var withRule = replay(data, simRules(vr), true);
      var wo = withRule && withRule.runs.every(function (r) { return outcome(r, secs, types).kept; });
      var rname = ((vr.rules || []).filter(function (r) { return r.then && r.then.kind === 'recall_guard'; })[0] || {}).name;
      if (withRule) cell('Protect + rule' + SEP + 'v' + vr.v, 'on', 'with ' + str(rname) + ': ' + (wo ? 'Extractor kept' + SEP + '0 h erased' : 'Extractor kept in ' + withRule.runs.filter(function (r) { return outcome(r, secs, types).kept; }).length + ' of ' + withRule.of + ' runs'), 'you');
    }
    var away = snap.sim && snap.sim.defender_fleet_at;
    if (snap.sim && snap.sim.defender_fleet_away) {
      pb.appendChild(el('p', 'xs hint', 'Cost of Protect: ' + (away ? 'ends your raid on ' + (names[away] ? names[away] + "'s planet" : str(away)) + SEP : '') + 'from then on, a raid on your planet recalls your fleet from any raid of yours'));
    }
    var plans = body.appendChild(el('div', 'btns'));
    var plan = plans.appendChild(btn('btn pri', '+ Rule from this moment' + SEP + commas(data.height) + ' ▸'));
    plan.setAttribute('aria-label', 'Add a rule from this moment, block ' + commas(data.height) + '. Opens Ticket.');
    plan.setAttribute('data-plan', 'rule');
    plan.addEventListener('click', function () { show('rule'); });
    plans.appendChild(door('Open in Simulator' + SEP + 'play it yourself', function () { invoke('simulator_open').catch(function () {}); }));

    // What each of your rules did, in Response's order.
    var aside = col.appendChild(el('section', 'pnl dc-did'));
    var ah = aside.appendChild(el('div', 'pnl-h'));
    ah.appendChild(el('h2', null, primaryName() + "'s rules" + SEP + 'what each did'));
    if (then) ah.appendChild(el('span', 'xs hint', 'v' + then.v));
    var ul = aside.appendChild(el('div', 'pnl-b')).appendChild(el('ul', 'dc-dl'));
    simRules(then).forEach(function (r) {
      var x = lived && lived.rules && lived.rules[r.id];
      var li = ul.appendChild(el('li'));
      li.setAttribute('data-rule', r.id);
      put(li, [el('span', 'dc-rn', ruleLabel(r)), ' ', el('span', 's2', ruleSentence(r)), ' ']);
      var w = didWords(r, x, raider);
      li.appendChild(el('span', 'pill' + (w[0] === 'fired' ? ' you' : w[0] === "didn't fire" ? ' warn' : ''), w[0]));
      if (w[1]) li.appendChild(el('span', 'xs hint', ' ' + w[1]));
      if (w[0] === "didn't fire" && /Protect/.test(w[1] || '')) li.classList.add('sel');
    });
  }
  function didWords(r, x, raider) {
    if (!x) return ['not replayed', ''];
    if (x.fired != null) {
      var b = short(x.fired);
      if (r.act === 'grudge') return ['fired', b + SEP + raider + ', a Rival from here'];
      if (r.act === 'hold_charge') return ['fired', b + SEP + 'charge held'];
      return ['fired', b];
    }
    switch (x.why) {
      case 'protect_off': return ["didn't fire", PROTECT + ' is off'];
      case 'own_hulls_out': return ["didn't fire", 'this version left your own hulls out'];
      case 'nothing_on_station': return ["didn't fire", 'nothing on station: your fleet was away'];
      case 'not_matched': return ['not matched', r.act === 'reactivate' ? 'your Command Ship was online, away with your fleet' : ''];
      case 'no_guard': return ["didn't fire", 'nothing to guard with'];
    }
    return ['not matched', ''];
  }

  // ══════════════════════════════════════════════════════════════════════════
  // Frame 3 · + Rule from this moment (a local-write Ticket)
  // ══════════════════════════════════════════════════════════════════════════
  var THENS = [
    { key: 'recall', label: 'Bring your fleet home', then: { kind: 'recall' }, signs: 'move 1' },
    { key: 'recall_shoot', label: 'Bring your fleet home, then shoot his Command Ship', then: { kind: 'recall_shoot' }, signs: 'move 1 · attack 1' },
    { key: 'guard_sf', label: 'Bring your fleet home, then Guard your Extractor with your Starfighter', then: { kind: 'recall_guard', guard: 'Starfighter', ward: 'Ore Extractor' }, signs: 'move 1 · guard 1' },
    { key: 'guard_cs', label: 'Bring your fleet home, then Guard your Extractor with your Command Ship', then: { kind: 'recall_guard', guard: 'Command Ship', ward: 'Ore Extractor' }, signs: 'move 1 · guard 1' },
    { key: 'guard_only', label: 'Guard your Extractor with your Starfighter', then: null, na: 'your Starfighter was away with your fleet' },
  ];
  function ruleName(t) { return t.then && t.then.kind === 'recall_guard' ? 'Guard the Extractor' : t.then && t.then.kind === 'recall_shoot' ? 'Bring it home and shoot' : 'Bring it home'; }
  function drawRule(col) {
    var T = Tk();
    var R = D.review && D.review.data;
    if (!T || !T.local || !R) { show(R ? 'review' : 'review'); return; }
    var data = R, snap = data.snapshot || {}, secs = secsOf(data), types = structTypes(snap), names = data.names || {};
    var me = primaryName(), meId = primary() ? str(primary().player_id) : str(snap.owner);
    var today = currentVersion();
    var nextV = (versionRows()[0] ? num(versionRows()[0].v) : 0) + 1;
    var st = { then: 'guard_cs', who: 'response', place: 4, retire: true, conds: { raid: true, away: true, space: true, ripe: true, rival: true } };
    var raiderId = str((data.recorded && data.recorded.raider && data.recorded.raider.id) || snap.raider_id);
    var raider = nameOf(raiderId, names);
    var host = col.appendChild(el('div', 'dc-tk'));
    var raw = num(snap.owner_last_action) != null ? data.height + 1 - num(snap.owner_last_action) : null;
    var lvl = levelOf(raw);
    var er = (R.erasures || []).map(function (x) { return x.kv || x; })[0];
    var livedRun = replay(data, simRules(versionThen(data)), versionThen(data) ? versionThen(data).protect === true : false);
    var livedOre = livedRun && livedRun.runs[0].result === 'landed' ? livedRun.runs[0].ore : null;
    function optRun(t, mode) {
      var base = simRules(today);
      var rules = base.filter(function (r) { return r.id !== 'p4' && r.id !== 'p4b'; });
      if (t.then) rules.splice(3, 0, { id: 'p4', act: t.then.kind === 'recall' ? 'recall' : t.then.kind, guard: t.then.guard, ward: t.then.ward, needs_protect: true, name: ruleName(t), player: true });
      var extra = mode === 'human' ? { defender: { mode: 'human', rules: rules, protect: true } } : null;
      return replay(data, rules, true, extra);
    }
    function lockRun(t) {
      var S = SR(); if (!S || !t.then) return null;
      var rules = simRules(today).filter(function (r) { return r.id !== 'p4' && r.id !== 'p4b'; });
      rules.splice(3, 0, { id: 'p4', act: t.then.kind === 'recall' ? 'recall' : t.then.kind, guard: t.then.guard, ward: t.then.ward, needs_protect: true });
      return S.run(snap, { seed: str(data.planet) + '@' + str(data.height) + '/lock', plan: 'lock', defender: { mode: 'auto', rules: rules, protect: true } });
    }
    var cache = {};
    function result(t) {
      if (cache[t.key]) return cache[t.key];
      if (!t.then) return (cache[t.key] = { na: true });
      var run = optRun(t);
      var o = run && outcome(run.runs[0], secs, types, livedOre);
      var keptAll = run && run.runs.every(function (r) { return outcome(r, secs, types).kept; });
      var lk = lockRun(t);
      return (cache[t.key] = { run: run, o: o, keptAll: keptAll, lock: lk, keptLock: lk ? lk.of - lk.lands_first : null });
    }
    function chargeWords(t) {
      if (lvl == null) return '';
      var charged = t.then && t.then.kind !== 'recall';
      return charged ? 'charge ' + me + ' ' + lvl + ' → 0' : 'charge stays ' + lvl + ' of 5';
    }
    T.local(host, {
      act: 'edit',                 // a local write: Enter saves, the result offers Undo
      title: 'Rule from this moment',
      onOpen: function (t) { t.root.setAttribute('data-ticket', 'doctrine_save'); },
      as: { name: me, id: meId },
      grid: true,
      fields: function (box, t) {
        box.appendChild(el('p', 's2', 'When a raid on your planet opens and your fleet is away'));
        box.appendChild(el('p', 'xs hint', str(data.recorded && data.recorded.t_ms ? dayWord(data.recorded.t_ms) : '') + SEP + commas(data.height) + SEP + me + "'s rules"));
        var when = box.appendChild(el('fieldset', 'dc-when'));
        when.appendChild(el('legend', 'lbl-s hint', 'When' + SEP + 'from the record at ' + commas(data.height)));
        var cmd = (snap.structs || []).filter(function (s) { return s.owner === snap.owner && s.is_command; })[0];
        [
          ['raid', 'a raid on your planet opens', 'recorded: ' + raider + "'s fleet arrived" + SEP + commas(data.height)],
          ['away', 'and your fleet is away', 'recorded: away'],
          ['space', 'and your Command Ship stands in ' + (cmd ? cap1(cmd.ambit) : 'Space'), 'recorded: in ' + (cmd ? cap1(cmd.ambit) : 'Space')],
          ['ripe', 'and your Extractor is within 1 h of ripe', er && num(er.short_of_ripe_blocks) != null ? 'recorded: ' + blocksWords(num(er.short_of_ripe_blocks), secs) + ' short' : 'recorded: not read'],
          ['rival', 'and the raider is a Rival', 'recorded: ' + raider + ', a Rival from this raid'],
        ].forEach(function (c) {
          var lab = when.appendChild(el('label', 'ck dc-cond'));
          var cb = lab.appendChild(el('input'));
          cb.type = 'checkbox';
          cb.checked = st.conds[c[0]];
          cb.setAttribute('data-cond', c[0]);
          put(lab, [el('span', null, c[1]), ' ', el('span', 'xs hint', c[2])]);
          cb.addEventListener('change', function () { st.conds[c[0]] = cb.checked; t.update(); });
        });
        box.appendChild(el('span', 'lbl-s hint', 'Then' + SEP + 'pick one'));
        var rg = box.appendChild(el('div', 'seg v dc-then'));
        rg.setAttribute('role', 'radiogroup');
        rg.setAttribute('aria-label', 'Then');
        THENS.forEach(function (o) {
          var b = rg.appendChild(btn(null));
          b.setAttribute('role', 'radio');
          b.setAttribute('data-then', o.key);
          b.setAttribute('aria-checked', st.then === o.key ? 'true' : 'false');
          var r = result(o);
          put(b, [o.label]);
          if (o.na) { b.setAttribute('aria-disabled', 'true'); b.classList.add('na'); b.appendChild(el('span', 's2', 'not possible then' + SEP + o.na)); return; }
          var cost = ['cost: ' + (snap.sim && snap.sim.defender_fleet_at ? 'ends your raid on ' + (names[snap.sim.defender_fleet_at] ? names[snap.sim.defender_fleet_at] + "'s planet" : str(snap.sim.defender_fleet_at)) : 'ends any raid of yours'), chargeWords(o)].filter(Boolean).join(SEP);
          b.appendChild(el('span', 's2', o.signs + SEP + (r.o ? r.o.words : 'not replayed')));
          b.appendChild(el('span', 's2', cost + (r.keptLock != null && o.then.kind === 'recall_guard' ? SEP + 'if he shoots your Command Ship instead: kept in ' + r.keptLock + ' of 20 runs' : '')));
          b.addEventListener('click', function () { st.then = o.key; rg.querySelectorAll('[role="radio"]').forEach(function (x) { x.setAttribute('aria-checked', x === b ? 'true' : 'false'); }); t.update(); drawTest(); });
        });
        box.appendChild(el('span', 'lbl-s hint', 'Who acts'));
        var wg = box.appendChild(el('div', 'seg v dc-who'));
        wg.setAttribute('role', 'radiogroup');
        wg.setAttribute('aria-label', 'Who acts');
        var human = optRun(THENS[3], 'human');
        var keptHuman = human ? human.runs.filter(function (r) { return outcome(r, secs, types).kept; }).length : null;
        [['response', 'Response' + SEP + 'signs as you', 'acts at its next scan' + SEP + 'needs ' + PROTECT + ' on' + (protectOn() ? '' : ' (off now' + SEP + 'set in Settings)')],
          ['you', 'You' + SEP + 'a Needs-you row', 'waits for you' + (keptHuman != null ? SEP + 'kept in ' + keptHuman + ' of 20 runs' : '')]].forEach(function (w) {
          var b = wg.appendChild(btn(null));
          b.setAttribute('role', 'radio');
          b.setAttribute('aria-checked', st.who === w[0] ? 'true' : 'false');
          b.setAttribute('data-who', w[0]);
          put(b, [w[1]]);
          b.appendChild(el('span', 's2', w[2]));
          b.addEventListener('click', function () { st.who = w[0]; wg.querySelectorAll('[role="radio"]').forEach(function (x) { x.setAttribute('aria-checked', x === b ? 'true' : 'false'); }); t.update(); });
        });
        var pl = box.appendChild(el('label', 'fld'));
        pl.appendChild(el('span', 'lbl-s hint', 'Place'));
        var ps = pl.appendChild(el('select', 'pick'));
        ps.setAttribute('aria-label', "Place in Response's steps, " + st.place + ' of 6, after Reactivate it');
        [[4, "Response's steps · 4 of 6 · after Reactivate it"], [5, "Response's steps · 5 of 6 · after Bring it home"], [6, "Response's steps · 6 of 6 · last"]].forEach(function (p) { var o = ps.appendChild(el('option', null, p[1])); o.value = String(p[0]); if (p[0] === st.place) o.selected = true; });
        ps.addEventListener('change', function () { st.place = Number(ps.value); t.update(); });

        // The test: the fight replayed under the proposed version, Protect on.
        var test = box.appendChild(el('section', 'dc-test'));
        test.setAttribute('role', 'region');
        test.setAttribute('aria-label', 'Test');
        function drawTest() {
          test.textContent = '';
          var o = THENS.filter(function (x) { return x.key === st.then; })[0];
          var r = result(o);
          test.appendChild(el('span', 'lbl-s hint', 'Test' + SEP + (data.recorded && data.recorded.t_ms ? dayWord(data.recorded.t_ms) + ' ' : '') + 'replayed' + SEP + 'v' + nextV + SEP + 'Protect on'));
          if (!r.run) { test.appendChild(el('p', 'hint', 'not replayed')); return; }
          test.appendChild(el('p', 's2', 'with this rule: ' + r.o.words + (chargeWords(o) ? SEP + chargeWords(o) : '')));
          test.appendChild(el('p', 'xs hint', r.run.same_every_run ? 'On the record: the same result every time (his shots are the record\'s)' : 'On the record: kept in ' + r.run.runs.filter(function (x) { return outcome(x, secs, types).kept; }).length + ' of ' + r.run.of + ' runs'));
          if (r.lock) {
            var S = SR(), iv = S && S.interval ? S.interval(r.keptLock, r.lock.of) : null;
            test.appendChild(el('p', 'xs hint', 'If he adapts and shoots your Command Ship instead: kept in ' + r.keptLock + ' of ' + r.lock.of + ' runs' + (iv && iv.lo != null ? SEP + 'usually between ' + Math.round(iv.lo * r.lock.of) + ' and ' + Math.round(iv.hi * r.lock.of) : '')));
          }
          var lived = replay(data, simRules(versionThen(data)), versionThen(data) ? versionThen(data).protect === true : false);
          var lo = lived && outcome(lived.runs[0], secs, types);
          if (lo) test.appendChild(el('p', 'xs hint', 'As it happened' + SEP + lo.words));
        }
        drawTest();

        // The diff, v(now) → v(next).
        var dg = box.appendChild(el('div', 'dc-diff'));
        dg.setAttribute('role', 'group');
        dg.setAttribute('aria-label', 'Changes, v' + (today ? today.v : '') + ' to v' + nextV);
        dg.appendChild(el('span', 'lbl-s hint', 'v' + (today ? today.v : '') + ' → v' + nextV));
        dg.appendChild(el('p', 's2', '+' + me + SEP + '4' + SEP + 'Guard the Extractor' + SEP + 'When a raid on your planet opens' + SEP + 'and your fleet is away' + SEP + 'Response'));
        var rl = dg.appendChild(el('label', 'ck'));
        var rc = rl.appendChild(el('input'));
        rc.type = 'checkbox';
        rc.checked = st.retire;
        put(rl, ['−Bring it home (old ' + me + SEP + '4)' + SEP + 'covered by Guard the Extractor', ' ', el('span', 'xs hint', 'Retire it')]);
        rc.addEventListener('change', function () { st.retire = rc.checked; t.update(); });
        var pr = dg.appendChild(el('p', 's2'));
        put(pr, [PROTECT + SEP + (protectOn() ? 'on' : 'off') + (protectOn() ? '' : SEP + 'this rule needs it on') + ' ']);
        pr.appendChild(door('Settings', settings, PROTECT + ', in Settings'));
        dg.appendChild(el('p', 'xs hint', me + SEP + '5–6' + SEP + 'unchanged'));
      },
      preview: function () {
        var o = THENS.filter(function (x) { return x.key === st.then; })[0];
        var added = 1, retired = st.retire ? 1 : 0;
        var n = simRules(today).filter(function (r) { return /^p\d$/.test(r.id); }).length;
        return Promise.resolve({
          effect: [
            { label: 'Effect', value: [me + "'s rules " + n + ' → ' + (n + added - retired) + SEP + added + ' added' + (retired ? ', 1 retired' : '') + SEP + 'needs ' + PROTECT + ' on' + (protectOn() ? '' : ' (off now; it lives in Settings)')] },
            { label: 'Charge', value: ['when it fires' + SEP + (chargeWords(o) || 'not read') + (o.then && o.then.kind !== 'recall' ? ' (the move is free)' : '')] },
            { label: 'Signs as', value: [me + SEP, { id: meId }] },
          ],
          signs: 'none now' + SEP + 'when it fires: ' + o.signs + SEP + o.signs.split(SEP).length + ' signatures',
          plan: 'Save doctrine v' + nextV + SEP + added + ' added' + (retired ? SEP + '1 retired' : ''),
        });
      },
      apply: function () {
        var o = THENS.filter(function (x) { return x.key === st.then; })[0];
        var when = [];
        if (st.conds.raid) when.push({ kind: 'raid_opens' });
        if (st.conds.away) when.push({ kind: 'fleet_away' });
        var cmd = (snap.structs || []).filter(function (s) { return s.owner === snap.owner && s.is_command; })[0];
        if (st.conds.space) when.push({ kind: 'command_in', ambit: cmd ? str(cmd.ambit) : 'space' });
        if (st.conds.ripe) when.push({ kind: 'extractor_near_ripe', minutes: 60 });
        if (st.conds.rival) when.push({ kind: 'raider_rival' });
        var rule = { name: ruleName(o), loop: 'response', when: when, then: o.then, who: st.who, place: st.place, needs_protect: true, from_record: (data.recorded && data.recorded.t_ms ? dayWord(data.recorded.t_ms) + SEP : '') + commas(data.height) };
        return invoke('mcp_doctrine_save', { rule: rule, retire: st.retire ? 'Bring it home' : null }).then(function (v) {
          var words = ['Saved doctrine v' + str(v && v.v) + SEP + rule.name + ' added' + (st.retire ? SEP + 'Bring it home retired' : '') + (protectOn() ? '' : SEP + 'waits for ' + PROTECT + ' (off)')];
          return {
            words: words,
            undo: function () { return invoke('mcp_doctrine_undo', { v: v.v }).then(function (u) { refresh(); return { words: ['Undo v' + str(v.v) + SEP + 'doctrine v' + str(u && u.v)] }; }); },
          };
        });
      },
      slot: function () { D.view = 'versions'; return refresh().then(function () { return D.res; }); },
      onResult: function (line) {
        if (protectOn() === false && line && line.parentNode) line.appendChild(door('Turn on in Settings', settings, 'Turn on ' + PROTECT + ', in Settings'));
        var row = D.root && D.root.querySelector('.dc-vt tbody tr');
        if (row) { try { row.focus(); } catch (e) { /* jsdom */ } }
      },
      onClose: function (why) { if (why === 'cancel') show('review'); },
    });
    col.appendChild(door('Open in Simulator' + SEP + 'play it yourself', function () { invoke('simulator_open').catch(function () {}); }));
  }
  function cap1(s) { s = str(s); return s.charAt(0).toUpperCase() + s.slice(1); }

  // ══════════════════════════════════════════════════════════════════════════
  // Frame 4 · versions, the record under each, On us replayed
  // ══════════════════════════════════════════════════════════════════════════
  function livedCell(l, f) { if (!l || l.heard === false) return 'no record'; return f(l); }
  function drawVersions(col) {
    var rows = versionRows();
    var sec = col.appendChild(el('section', 'pnl dc-versions'));
    var h = sec.appendChild(el('div', 'pnl-h'));
    h.appendChild(el('h2', null, 'Versions' + SEP + rows.length));
    h.appendChild(el('span', 'xs hint', 'the record under each'));
    h.appendChild(el('span', 'grow'));
    h.appendChild(door('Rules', function () { show('rules'); }));
    var body = sec.appendChild(el('div', 'pnl-b'));
    if (!rows.length) { body.appendChild(el('p', 'hint', 'No version read')); return; }
    var tbl = body.appendChild(el('table', 'tbl dc-vt'));
    tbl.setAttribute('aria-label', 'Doctrine versions and their lived record');
    var hr = tbl.appendChild(el('thead')).appendChild(el('tr'));
    ['Version', 'Saved · by', 'What changed', 'Lived', 'By us landed of sent', 'On us repelled', 'Lost to them', 'Hulls lost'].forEach(function (t, i) { hr.appendChild(el('th', i >= 3 ? 'r' : null, t)).setAttribute('scope', 'col'); });
    var tb = tbl.appendChild(el('tbody'));
    var secs = num(D.versions && D.versions.block_secs) || 5.28;
    rows.forEach(function (v, i) {
      var tr = tb.appendChild(el('tr'));
      tr.tabIndex = i === 0 ? 0 : -1;
      tr.setAttribute('data-v', str(v.v));
      if (i === 0) tr.classList.add('sel');
      tr.appendChild(el('td', null, 'v' + v.v));
      var sb = tr.appendChild(el('td'));
      put(sb, [dayWord(v.at_ms) + ' ' + hhmm(v.at_ms), el('br'), v.by ? el('span', 'pill' + (v.by === 'AGENT' ? ' sec' : v.by === 'GUILD' ? ' gold' : ''), v.by) : null]);
      var wc = tr.appendChild(el('th', 'rh'));
      wc.setAttribute('scope', 'row');
      put(wc, [str(v.words)]);
      if (v.via) wc.appendChild(el('span', 's2', SEP + str(v.via)));
      wc.appendChild(el('span', 's2', SEP + 'Protect ' + (v.protect ? 'on' : 'off')));
      var l = v.lived;
      var lived = (num(v.until_ms) || nowMs()) - num(v.at_ms);
      tr.appendChild(el('td', 'r', v.current ? 'now' : spanWords(lived)));
      if (v.current && (!l || l.heard === false)) { var nl = tr.appendChild(el('td', 'r', 'not lived yet')); nl.colSpan = 4; return; }
      tr.appendChild(el('td', 'r', livedCell(l, function (x) { return commas(x.by_landed) + ' of ' + commas(x.by_sent); })));
      tr.appendChild(el('td', 'r', livedCell(l, function (x) { return x.on_total ? commas(x.on_repelled) + ' of ' + commas(x.on_total) + (x.on_left ? SEP + commas(x.on_left) + ' left' : '') : 'none'; })));
      tr.appendChild(el('td', 'r', livedCell(l, function (x) { return x.ore_lost ? commas(x.ore_lost) + ' ore' + (x.erased_on_us_blocks ? SEP + blocksWords(x.erased_on_us_blocks, secs) : '') : '0'; })));
      tr.appendChild(el('td', 'r', livedCell(l, function (x) { return commas(x.hulls_lost); })));
      tr.addEventListener('keydown', function (e) {
        var sib = e.key === 'ArrowDown' ? tr.nextElementSibling : e.key === 'ArrowUp' ? tr.previousElementSibling : null;
        if (sib) { e.preventDefault(); tr.tabIndex = -1; sib.tabIndex = 0; sib.focus(); }
      });
    });
    // What the newest version changed, line by line (T1:4's diff; 4w's adopted settings).
    var top = rows[0];
    if (top && (top.lines || []).length && rows[1]) {
      var dg = body.appendChild(el('div', 'dc-diff'));
      dg.setAttribute('role', 'group');
      dg.setAttribute('aria-label', 'Changes, v' + rows[1].v + ' to v' + top.v);
      dg.appendChild(el('span', 'lbl-s hint', 'v' + rows[1].v + ' → v' + top.v + SEP + plural(top.lines.length, ['setting', 'settings'])));
      top.lines.forEach(function (l) { dg.appendChild(el('p', 's2', '+ ' + str(l))); });
      if (top.by === 'GUILD') dg.appendChild(door(str(top.words).replace(/^adopted /, '').split(SEP)[0] + ' in Guild command', function () { go('galaxy', 'yours'); }));
    }
    drawByUs(col);
    drawOnUs(col);
  }

  // ── D5 · By us, replayed (T1:4, B6a) ─────────────────────────────────────
  // The sends we really made in the window, beside what each version would
  // have sent at the same moments from what each scan saw (raid_scans.rs:
  // the version's own Raid rules and lists, at temperature 0). Replay all
  // runs every pick in SimRaid at its scan's block, flown by the raider that
  // really went; a pick that cannot be read stays out of the sums and is
  // counted. The lived column is the record: how each send ended.
  var Z90 = 1.645;
  function pickKey(p) { return str(p.planet) + '|' + str(p.raider) + '|' + str(p.block); }
  /* The sum of a version's replayed picks: landed (mean and the 90 % range of
   * independent sends), ore, hulls. Pure over D.picks. */
  function pickSum(v) {
    var t = { n: 0, read: 0, mu: 0, v2: 0, ore: 0, hulls: 0 };
    (v.picks || []).forEach(function (p) {
      t.n++;
      var r = D.picks[pickKey(p)];
      if (!r || r.p == null) return;
      t.read++;
      t.mu += r.p;
      t.v2 += r.p * (1 - r.p);
      t.ore += r.ore || 0;
      t.hulls += r.hulls || 0;
    });
    var sd = Math.sqrt(t.v2);
    t.lo = Math.max(0, Math.round(t.mu - Z90 * sd));
    t.hi = Math.min(t.read, Math.round(t.mu + Z90 * sd));
    return t;
  }
  function byUsVersions() {
    var b = D.byUs;
    var rows = ((b && b.versions) || []).filter(function (v) { return v.read && v.picks; });
    return rows.slice(-3);
  }
  function loadByUs() {
    return read0('mcp_doctrine_by_us', { window: '14d' }).then(function (r) { D.byUs = r || { heard: false }; });
  }
  /* Replay every pick of the shown versions, two at a time; each lands in
   * D.picks as {p, ore, hulls} or {p: null, why}. */
  function replayPicks() {
    var S = SR();
    if (D.picking) return D.picking;
    var seen = {}, todo = [];
    byUsVersions().forEach(function (v) { (v.picks || []).forEach(function (p) { var k = pickKey(p); if (!seen[k] && !D.picks[k]) { seen[k] = true; todo.push(p); } }); });
    D.pickTotal = todo.length;
    D.pickDone = 0;
    var one = function (p) {
      var k = pickKey(p);
      if (!S || !p.raider) { D.picks[k] = { p: null, why: !S ? 'no simulator' : 'no raider recorded' }; return Promise.resolve(); }
      return read0('mcp_doctrine_pick_replay', { planet: p.planet, raider: p.raider, height: p.block }).then(function (d) {
        if (!d || !d.snapshot || !d.raider) { D.picks[k] = { p: null, why: 'not read' }; return; }
        var run = null;
        try { run = S.run(d.snapshot, { runs: 20, seed: k, plan: 'lock', seat: 'attacker', raider: d.raider, block_secs: num(d.snapshot.sim && d.snapshot.sim.block_secs) || 5.28 }); } catch (e) { run = null; }
        if (!run || run.lands_first == null || !run.of) { D.picks[k] = { p: null, why: 'no result' }; return; }
        var lost = (run.losses || []).filter(function (l) { return l.side === 'attacker'; }).reduce(function (n, l) { return n + (num(l.count) || 0); }, 0);
        D.picks[k] = { p: run.lands_first / run.of, ore: num(run.expected_ore) || 0, hulls: lost / run.of };
      }).then(function () { D.pickDone++; var st = D.root && D.root.querySelector('[data-byus-status]'); if (st) st.textContent = 'Replaying ' + D.pickDone + ' of ' + D.pickTotal; });
    };
    var i = 0;
    var lane = function () { if (i >= todo.length) return Promise.resolve(); var p = todo[i++]; return one(p).then(lane); };
    D.picking = Promise.all([lane(), lane()]).then(function () { D.picking = null; if (D.view === 'versions') draw(); });
    return D.picking;
  }
  function rangeWords(t) { return t.hi > t.lo ? '(usually ' + t.lo + ' to ' + t.hi + ')' : ''; }
  function drawByUs(col) {
    var sec = col.appendChild(el('section', 'pnl dc-byus'));
    var h = sec.appendChild(el('div', 'pnl-h'));
    h.appendChild(el('h2', null, 'By us' + SEP + 'replayed'));
    h.appendChild(el('span', 'grow'));
    var body = sec.appendChild(el('div', 'pnl-b'));
    if (!D.byUs) {
      body.appendChild(el('p', 'hint', 'Reading the sends')).setAttribute('role', 'status');
      loadByUs().then(function () { if (D.view === 'versions') draw(); });
      return;
    }
    var b = D.byUs, L = b.lived || {};
    if (!b.heard || !num(L.sends)) { body.appendChild(el('p', 'hint', 'no record yet')); return; }
    var vs = byUsVersions();
    var n = num(L.sends);
    var spanMs = (num(b.to_ms) || nowMs()) - (num(b.first_ms) || num(b.from_ms));
    var span = spanMs >= 86400000 ? Math.round(spanMs / 86400000) + ' d' : spanWords(spanMs);
    var sub = 're-picked: each version chooses its own ' + commas(n) + ' sends from the same ' + span;
    var same = ((b.versions || []).filter(function (v) { return v.same_as != null; }).pop());
    if (same) sub += SEP + 'v' + same.v + ' changed no Raider rule (same as v' + same.same_as + ')';
    h.insertBefore(el('span', 'xs hint', sub), h.lastChild);
    var all = vs.every(function (v) { return (v.picks || []).every(function (p) { return D.picks[pickKey(p)]; }); });
    if (vs.length && !all) {
      var rb = h.appendChild(btn('lb', D.picking ? 'Replaying' : 'Replay all ' + commas(n) + ' ›'));
      rb.setAttribute('data-act', 'byus-replay');
      if (D.picking) rb.setAttribute('aria-disabled', 'true');
      rb.addEventListener('click', function () { if (D.picking) return; replayPicks(); draw(); });
    }
    if (D.picking) body.appendChild(el('p', 'xs hint', 'Replaying ' + (D.pickDone || 0) + ' of ' + (D.pickTotal || 0))).setAttribute('data-byus-status', '1');
    var sums = vs.map(pickSum);
    var tbl = body.appendChild(el('table', 'tbl dc-bu'));
    tbl.setAttribute('aria-label', 'By us: lived, and re-picked under ' + vs.map(function (v) { return 'v' + v.v; }).join(', ') + ' Raider rules');
    var hr = tbl.appendChild(el('thead')).appendChild(el('tr'));
    hr.appendChild(el('th', null, 'Measure')).setAttribute('scope', 'col');
    hr.appendChild(el('th', 'r', 'lived')).setAttribute('scope', 'col');
    vs.forEach(function (v) { hr.appendChild(el('th', 'r', 'v' + v.v + SEP + str(v.words))).setAttribute('scope', 'col'); });
    var tb = tbl.appendChild(el('tbody'));
    var line = function (label, lived, f) {
      var tr = tb.appendChild(el('tr'));
      tr.appendChild(el('th', 'rh', label)).setAttribute('scope', 'row');
      tr.appendChild(el('td', 'r', lived));
      vs.forEach(function (v, i) { tr.appendChild(el('td', 'r', f(v, sums[i]))); });
    };
    var sendWords = function (sends, hunts) { return plural(sends - hunts, ['raid', 'raids']) + SEP + plural(hunts, ['hunt', 'hunts']); };
    var done = function (t) { return t.read > 0; };
    var notAll = function (t) { return t.read < t.n ? SEP + (t.n - t.read) + ' not replayed' : ''; };
    line('Sends', sendWords(n, num(L.hunts) || 0), function (v) { return sendWords(num(v.sends) || 0, num(v.hunts) || 0); });
    var ended = num(L.ended) || 0;
    line('Landed, of ' + commas(n), commas(L.landed) + (ended < n ? SEP + (n - ended) + ' still out' : ''), function (v, t) {
      return done(t) ? Math.round(t.mu) + ' ' + rangeWords(t) + notAll(t) : 'not replayed';
    });
    line('Ore taken', L.ore == null ? 'no record' : commas(L.ore) + ' ore', function (v, t) { return done(t) ? commas(t.ore) + ' ore' : 'not replayed'; });
    line('Hulls lost', L.hulls == null ? 'no record' : commas(L.hulls), function (v, t) { return done(t) ? commas(Math.round(t.hulls)) : 'not replayed'; });
    line('Targets not in the lived ' + commas(n), 'none', function (v) { return commas(v.new_targets); });
    // The verdict: the newest version against the one before, when both are replayed.
    if (vs.length >= 2 && done(sums[sums.length - 1]) && done(sums[sums.length - 2])) {
      var a = sums[sums.length - 1], z = sums[sums.length - 2], va = vs[vs.length - 1], vz = vs[vs.length - 2];
      var close = !(a.lo > z.hi || z.lo > a.hi);
      var oreD = Math.round(a.ore - z.ore);
      body.appendChild(el('p', 's2 dc-verdict', 'v' + va.v + (close ? ' lands about as often as v' + vz.v + ' (their usual ranges overlap: too close to call)' : (a.mu > z.mu ? ' lands more often than v' : ' lands less often than v') + vz.v)
        + (oreD ? ', takes ' + commas(Math.abs(oreD)) + ' ore ' + (oreD > 0 ? 'more' : 'less') : '') + '.'));
    }
  }
  function spanWords(ms) {
    var m = Math.round(ms / 60000);
    if (m < 60) return m + ' min';
    var h = Math.floor(m / 60);
    if (h < 24) return h + ' h';
    return Math.floor(h / 24) + ' d ' + (h % 24) + ' h';
  }
  /* D5: each raid on us the record holds, replayed under two versions with
   * Protect on, beside the record as lived. A fight whose record cannot be
   * read is left out (and the count says so). */
  function drawOnUs(col) {
    var rows = versionRows();
    if (rows.length < 1) return;
    var sec = col.appendChild(el('section', 'pnl dc-onus'));
    var h = sec.appendChild(el('div', 'pnl-h'));
    h.appendChild(el('h2', null, 'On us' + SEP + 'replayed'));
    h.appendChild(el('span', 'grow'));
    var from = D.cmpFrom || (rows[1] ? rows[1].v : rows[0].v), to = D.cmpTo || rows[0].v;
    var mk = function (label, cur, set) {
      var s = h.appendChild(el('select', 'pick'));
      s.setAttribute('aria-label', label + ', v' + cur + ', menu');
      rows.forEach(function (v) { var o = s.appendChild(el('option', null, 'v' + v.v)); o.value = String(v.v); if (Number(v.v) === Number(cur)) o.selected = true; });
      s.addEventListener('change', function () { set(Number(s.value)); draw(); });
    };
    mk('Compare from', from, function (v) { D.cmpFrom = v; });
    h.appendChild(el('span', 'xs hint', ' with '));
    mk('Compare to', to, function (v) { D.cmpTo = v; });
    var body = sec.appendChild(el('div', 'pnl-b'));
    var vf = rows.filter(function (v) { return Number(v.v) === Number(from); })[0];
    var vt = rows.filter(function (v) { return Number(v.v) === Number(to); })[0];
    if (!D.fights) {
      body.appendChild(el('p', 'hint', 'Reading the raids on us')).setAttribute('role', 'status');
      loadFights().then(function () { if (D.view === 'versions') draw(); });
      return;
    }
    var fs = D.fights.filter(function (f) { return D.fightData[f.key]; });
    var cols = [
      { head: 'as lived' + SEP + 'Protect ' + (protectOn() ? 'on' : 'off'), run: null },
      { head: 'Protect alone' + SEP + 'v' + from, rules: simRules(vf), protect: true },
      { head: 'v' + to + SEP + 'Protect on (Settings)', rules: simRules(vt), protect: true },
    ];
    // As lived = the record itself: how each raid ended and the ore it took
    // (the fights read), the work our rigs lost to fire (the erasures read).
    // The record names no hull counts per raid, so that cell says so.
    var erasedOf = function (f) {
      var d = D.fightData[f.key], lo = d ? num(d.height) : null, hi = d ? num(d.to) : null;
      return (D.erasures || []).map(function (x) { return x.kv || x; }).filter(function (k) { return k && str(k.planet) === str(f.planet) && k.cause === 'fire' && (lo == null || (num(k.at) >= lo && num(k.at) <= hi)); });
    };
    var tally = cols.map(function (c) {
      var t = { land: 0, ore: 0, erased: 0, hulls: c.rules ? [] : null, differ: [] };
      fs.forEach(function (f) {
        var data = D.fightData[f.key], secs = secsOf(data), when = dayWord(num(f.t_ms) || nowMs());
        var livedLand = f.outcome === 'landed', livedEr = erasedOf(f);
        if (!c.rules) {
          if (livedLand) { t.land++; t.ore += num(f.ore) || 0; }
          livedEr.forEach(function (k) { t.erased += (num(k.blocks) || 0) * ((num(k.block_ms) || secs * 1000) / 1000); });
          return;
        }
        var run = replay(data, c.rules, c.protect);
        var r = run ? run.runs[0] : null;
        if (!r) return;
        var landed = run.lands_first === run.of;
        if (landed) { t.land++; t.ore += r.ore || 0; }
        (r.erased || []).forEach(function (e) { t.erased += e.blocks * secs; });
        (r.destroyed || []).filter(function (d) { return d.side === 'attacker'; }).forEach(function (d) { t.hulls.push(d.type + ' (' + when + ' in this replay)'); });
        if (landed !== livedLand || (r.erased || []).length !== livedEr.length) t.differ.push(when);
      });
      return t;
    });
    body.appendChild(el('p', 'xs hint', 'the ' + fs.length + ' raids on us the record holds' + (D.fights.length > fs.length ? ' (' + (D.fights.length - fs.length) + ' not read)' : '') + SEP + 'his shots are the record\'s'));
    var tbl = body.appendChild(el('table', 'tbl dc-ou'));
    tbl.setAttribute('aria-label', 'On us: as lived, v' + from + ' with Protect on, and v' + to + ' with Protect on, replayed on the raids on us');
    var hr = tbl.appendChild(el('thead')).appendChild(el('tr'));
    hr.appendChild(el('th', null, 'Measure')).setAttribute('scope', 'col');
    cols.forEach(function (c) { hr.appendChild(el('th', 'r', c.head)).setAttribute('scope', 'col'); });
    var tb = tbl.appendChild(el('tbody'));
    var line = function (label, f) { var tr = tb.appendChild(el('tr')); tr.appendChild(el('th', 'rh', label)).setAttribute('scope', 'row'); tally.forEach(function (t, i) { tr.appendChild(el('td', 'r', f(t, i))); }); };
    line('Raids on us that land', function (t) { return t.land + ' of ' + fs.length; });
    line('Ore lost', function (t) { return commas(t.ore); });
    line('Mining hours erased', function (t) { return t.erased ? blocksWords(t.erased / 1, 1) : '0 h'; });
    line('Their hulls destroyed', function (t) { return t.hulls == null ? 'no record' : t.hulls.length ? t.hulls.length + SEP + t.hulls.join(', ') : 'none'; });
    line('Replays that differ', function (t, i) { return i === 0 ? 'none' : (t.differ.length ? t.differ.length + ' of ' + fs.length + SEP + t.differ.join(', ') : 'none'); });
    var dg = body.appendChild(el('div', 'dc-diff'));
    dg.setAttribute('role', 'group');
    dg.setAttribute('aria-label', 'Changes, v' + from + ' to v' + to);
    dg.appendChild(el('span', 'lbl-s hint', 'v' + from + ' → v' + to));
    ((vt && vt.lines) || []).forEach(function (l) { dg.appendChild(el('p', 's2', str(l))); });
    dg.appendChild(el('p', 'xs hint', PROTECT + ': ' + (vf && vt && vf.protect === vt.protect ? (vf.protect ? 'on' : 'off') + ' in both' : 'differs') + '; replayed on'));
    var bs = body.appendChild(el('div', 'btns'));
    if (vf && Number(from) !== Number(rows[0].v)) {
      var rb = bs.appendChild(btn('btn', 'Restore v' + from + ' ▸'));
      rb.setAttribute('aria-label', 'Restore v' + from + '. Opens Ticket.');
      rb.setAttribute('data-restore', String(from));
      rb.addEventListener('click', function () { restoreTicket(vf); });
    }
  }
  function loadFights() {
    var er = read0('mcp_erasures', { window: '14d' }).then(function (e) { D.erasures = (e && e.rows) || []; });
    return er.then(function () { return read0('mcp_doctrine_fights', { window: '14d' }); }).then(function (r) {
      var fs = ((r && r.fights) || []).map(function (f) { return Object.assign({ key: str(f.planet) + '@' + str(f.block) }, f); });
      if (D.pin && !fs.some(function (f) { return f.planet === D.pin.planet; })) fs.push({ key: D.pin.planet + '@' + D.pin.height, planet: D.pin.planet, block: D.pin.height });
      D.fights = fs;
      return Promise.all(fs.map(function (f) {
        if (D.fightData[f.key]) return null;
        return read0('mcp_doctrine_replay', { planet: f.planet, height: f.block }).then(function (d) { if (d) D.fightData[f.key] = d; });
      }));
    });
  }
  function restoreTicket(v) {
    var T = Tk();
    if (!T || !T.local || !D.res) return;
    var host = D.tkslot || D.res;
    T.local(host, {
      act: 'edit',
      title: 'Restore v' + v.v,
      onOpen: function (t) { t.root.setAttribute('data-ticket', 'doctrine_restore'); },
      fields: function (box) {
        box.appendChild(el('p', 's2', 'v' + v.v + SEP + str(v.words)));
        box.appendChild(el('p', 'xs hint', PROTECT + ' stays as it is: it lives in Settings'));
      },
      preview: function () { return Promise.resolve({ effect: [{ label: 'Effect', value: ['the doctrine as v' + v.v + ' saved it, as a new version'] }], signs: 'none', plan: 'Restore v' + v.v }); },
      apply: function () {
        return invoke('mcp_doctrine_restore', { v: v.v }).then(function (n) {
          return { words: ['Restored v' + v.v + SEP + 'doctrine v' + str(n && n.v)], undo: function () { return invoke('mcp_doctrine_undo', { v: n.v }).then(function () { refresh(); return { words: ['Restore v' + v.v + ' undone'] }; }); } };
        });
      },
      slot: function () { return D.res; },
      onResult: function () { refresh(); },
    });
  }

  // ══════════════════════════════════════════════════════════════════════════
  // The room's pane
  // ══════════════════════════════════════════════════════════════════════════
  function show(view) {
    D.view = view;
    return draw();
  }
  function refresh() { return readAll().then(function () { return draw(); }); }
  function draw() {
    var host = D.host;
    if (!host) return Promise.resolve();
    host.textContent = '';
    var root = D.root = host.appendChild(el('div', 'col dc-root'));
    root.setAttribute('data-view', D.view);
    // The result slot outlives a redraw: a result line stays with its Undo.
    if (!D.res) D.res = el('div', 'dc-res');
    root.appendChild(D.res);
    if (!D.tkslot) D.tkslot = el('div', 'dc-tkslot');
    root.appendChild(D.tkslot);
    if (!D.model && !D.versions) { root.appendChild(el('p', 'hint p8', 'Doctrine not read')); return Promise.resolve(); }
    var g = root.appendChild(el('div', 'dc-g'));
    var aside = g.appendChild(el('div', 'col dc-aside'));
    var main = g.appendChild(el('div', 'col dc-main'));
    drawAside(aside);
    if (D.view === 'review') drawReview(main);
    else if (D.view === 'rule') drawRule(main);
    else if (D.view === 'versions') drawVersions(main);
    else if (D.behaviour === 'planet') drawPlanetRules(main);
    else drawRules(main);
    return Promise.resolve();
  }
  function render(host, ctx) {
    D.host = host;
    D.ctx = ctx || {};
    host.setAttribute('data-doctrine', '1');
    return Promise.all([readAll(), read0('mcp_orders_status').then(function (o) { D.orders = o; })]).then(function () { return draw(); });
  }
  function unmount(host) {
    if (host && host !== D.host) return;
    D.host = null; D.root = null;
  }
  doc.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape' || !D.root || !D.root.isConnected) return;
    if (D.view === 'review' || D.view === 'versions') { e.preventDefault(); show('rules'); }
  });

  window.Doctrine = {
    render: render, unmount: unmount, pin: pin, show: show, refresh: refresh,
    simRules: simRules, outcome: outcome, levelOf: levelOf, state: D,
  };
})();
