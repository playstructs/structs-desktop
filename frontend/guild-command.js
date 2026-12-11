// Guild command: the guild you serve in (r24 Phase 6E; board C1 frames 1–5).
//
//   Members   (C1:1) the whole guild, one cell per member (V1's wall, rank 1
//             first), the legend counting the cells it draws, the totals as
//             text; the table (Member · Rank · Now · Armada · Cluster) in its
//             groups — Needs the guild, Officers, the rest folded by rank —
//             and the member's Dossier with Rally ▸.
//   Rally ▸   (C1:2) one Ticket: Ask for (Raid his home · Contribute · Watch),
//             Post in = the guild room (members only, always) and Direct to the
//             raided member; the planet's room is never offered (it is public;
//             the raider reads it). Signs · none; Enter posts (matrix_rally_post).
//   Cluster   (C1:3) the guild's Priority (members' own mine and refine only),
//             the Synchronized members, the machine's split; Direct ▸ (3t)
//             puts a task first from the next rendezvous.
//   War plan  (C1:4) the draft (your own standings, Rivals, ore floor and
//             Cluster cap as lines), its versions and reach, Publish (rank-gated).
//             Adopt (4a) is a member's: each line with what it changes of theirs;
//             `Adopt 4 settings` writes them as one doctrine version.
//   Ranks     (C1:5) rights in player words, one column per rank: the ladder
//             (posts) and the chain's own rights.
//   Log       the guild's acts newest first; a closed rally's payoff in the pane.
//
// The rally reaches every member as a Needs-you row (needs_you.rs, kind
// `rally`): GuildCommand.rowDoors draws its doors (Raid ▸ = a claim · Contribute
// · Watch · Can't) and a War plan row's (Adopt n settings ▸ · Decline).
//
// Reads: mcp_guild_command (guild_command.rs), terminal_guild_members (the
// roster, G7), crew_links (the Cluster), terminal_guild_admin_overview (chain
// rights), matrix_refs (names). Names are other players' words: every node is
// built with textContent / setAttribute.
(function () {
  'use strict';
  if (window.GuildCommand) return;

  var doc = document;
  var NB = ' ';
  var SEP = ' · ';
  var TABS = [['overview', 'Overview'], ['members', 'Members'], ['cluster', 'Cluster'], ['warplan', 'War plan'], ['ranks', 'Ranks'], ['log', 'Log']];
  var KEYS = { defending: ':defending:', raiding: ':raiding:', contributing: ':contributing:', cant: ':cant:' };
  var ANSWERS = [['defending', 'Defending', 'img/sui/icon/icon-defending.png'], ['raiding', 'Raiding', 'img/journal/fleet.png'],
    ['contributing', 'Contributing', 'img/journal/extractor-icon.png'], ['cant', 'Can’t', 'img/sui/icon/icon-energy-deactivated.png']];
  var STATES = [['sync', 'in sync'], ['online', 'online only'], ['attack', 'under attack'], ['dark', 'dark'], ['offline', 'offline']];
  var DAY_BLOCKS = 14600;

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
      if (p == null || p === false || p === '') return;
      if (Array.isArray(p)) { put(host, p); return; }
      host.appendChild(typeof p === 'string' || typeof p === 'number' ? doc.createTextNode(String(p)) : p);
    });
    return host;
  }
  function str(v) { return v == null ? '' : String(v); }
  function num(v) { var n = Number(v); return v != null && v !== '' && isFinite(n) ? n : null; }
  function commas(n) { var x = num(n); return x == null ? '' : Math.round(x).toLocaleString('en-US'); }
  function idSpan(id) { return el('span', 'id', str(id)); }
  function two(n) { return (n < 10 ? '0' : '') + n; }
  function hhmm(ms) { if (!ms) return ''; var d = new Date(Number(ms)); return two(d.getHours()) + ':' + two(d.getMinutes()); }
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function dayWord(ms) { var d = new Date(Number(ms)); return MONTHS[d.getMonth()] + ' ' + d.getDate(); }
  function when(ms) {
    if (!ms) return '';
    var now = window.StructsClock ? window.StructsClock.now() : Date.now();
    return now - ms < 20 * 3600e3 ? hhmm(ms) : dayWord(ms) + ' ' + hhmm(ms);
  }
  function invoke(cmd, args) {
    var T = window.__TAURI__;
    if (!T || !T.core || typeof T.core.invoke !== 'function') return Promise.reject('no bridge');
    try { return Promise.resolve(T.core.invoke(cmd, args || {})); } catch (e) { return Promise.reject(e); }
  }
  function read0(cmd, args) { return invoke(cmd, args).then(function (v) { return v; }, function () { return null; }); }
  function errWords(e) { return str(e && e.message || e).replace(/^Error:\s*/, ''); }
  function nav(kind, id) { var C = window.Command; if (C && C.openDossier) C.openDossier(kind, id); }
  function watch(planet) { return invoke('mcp_raid_view_open', { planetId: planet }).catch(function () { return null; }); }
  function message(player) { return invoke('matrix_open', { subject: player, draft: null }).catch(function () { return null; }); }
  function T() { return window.Ticket || null; }
  function PK() { return window.PixelKit || null; }

  var S = { gid: null, tab: 'members', box: null, model: null, roster: null, links: null, admin: null, names: {}, sel: null, fold: false, adopt: null };

  // ── Reads ────────────────────────────────────────────────────────────────
  function load(gid) {
    return Promise.all([
      read0('mcp_guild_command', { guild: gid }),
      read0('terminal_guild_members', { guildId: gid }),
      read0('crew_links'),
      read0('terminal_guild_admin_overview', { guildId: gid }),
    ]).then(function (r) {
      S.model = r[0]; S.roster = r[1]; S.links = r[2]; S.admin = r[3];
      var subs = {};
      ((r[1] && r[1].members) || []).forEach(function (m) {
        if (m && m.player_id && m.name) S.names[str(m.player_id)] = str(m.name);
        if (m && m.substation_id && !S.names[str(m.substation_id)]) subs[str(m.substation_id)] = 1;
      });
      var ids = Object.keys(subs);
      if (!ids.length) return r;
      // Substations by name (`dark North Ring`), as the chain names them.
      return read0('matrix_refs', { ids: ids }).then(function (x) {
        ((x && x.refs) || []).forEach(function (c) { if (c && c.id && c.title) S.names[str(c.id)] = str(c.title); });
        return r;
      });
    });
  }
  function nameOf(id) { return S.names[str(id)] || str(id); }
  function rights() { return (S.model && S.model.me && S.model.me.rights) || {}; }
  function myRank() { return S.model && S.model.me ? S.model.me.rank : null; }
  function meName() { var me = S.model && S.model.me; return me ? nameOf(me.player) : ''; }
  function ladderWords(k) { return (S.model && S.model.ladder_words && S.model.ladder_words[k]) || ''; }
  function audience() { return (S.model && S.model.audience) || {}; }
  function inSync() {
    var set = {};
    ((S.links && S.links.pherals) || []).forEach(function (p) { if (p && p.player) set[str(p.player)] = p; });
    return set;
  }

  // ── Member states (C1:1) ─────────────────────────────────────────────────
  function syncOf(m, sync) { return m.in_sync === true || !!sync[str(m.player_id)]; }
  function stateOf(m, sync) {
    if (m.under_attack) return 'attack';
    if (m.online === false) return 'dark';
    var quiet = num(m.quiet_blocks);
    if (m.online === true && (quiet == null || quiet < DAY_BLOCKS)) return syncOf(m, sync) ? 'sync' : 'online';
    return 'offline';
  }
  function members() {
    var list = ((S.roster && S.roster.members) || []).slice();
    list.sort(function (a, b) { return (num(a.rank) || 999) - (num(b.rank) || 999) || str(a.name).localeCompare(str(b.name)); });
    return list;
  }

  // ── The page: a guild you serve (owner question 13: it opens on Guild command) ──
  function page(box, gid, o) {
    o = o || {};
    if (S.gid !== gid) { S.memberQuery = ''; S.memberState = ''; S.memberRank = ''; S.sel = null; }
    S.gid = gid;
    S.box = box;
    S.o = o;
    if (o.tab) S.tab = o.tab;
    box.textContent = '';
    box.setAttribute('data-guild-command', gid);
    var head = box.appendChild(el('div', 'gc-head'));
    var h = head.appendChild(el('h2', 'h2 gc-name'));
    put(h, [(o.model && o.model.name) || nameOf(gid), NB, idSpan(gid)]);
    var tabs = head.appendChild(el('div', 'tabs gc-tabs'));
    tabs.setAttribute('role', 'tablist');
    tabs.setAttribute('aria-label', str((o.model && o.model.name) || gid));
    TABS.forEach(function (t) {
      var b = tabs.appendChild(btn(S.tab === t[0] ? 'on' : null, t[1]));
      b.setAttribute('role', 'tab');
      b.setAttribute('data-gctab', t[0]);
      b.setAttribute('aria-selected', S.tab === t[0] ? 'true' : 'false');
      b.tabIndex = S.tab === t[0] ? 0 : -1;
      b.addEventListener('click', function () { S.tab = t[0]; S.adopt = null; page(box, gid, o); });
      b.addEventListener('keydown', function (e) {
        var i = TABS.indexOf(t), j = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : -1;
        if (j < 0 || j >= TABS.length) return;
        e.preventDefault();
        S.tab = TABS[j][0];
        page(box, gid, o);
        var nb = box.querySelector('[data-gctab="' + S.tab + '"]');
        if (nb) nb.focus();
      });
    });
    var body = box.appendChild(el('div', 'gc-body'));
    body.setAttribute('data-tab', S.tab);
    if (S.tab === 'overview') return Promise.resolve(o.overview ? o.overview(body) : null);
    return load(gid).then(function () {
      if (S.box !== box || body.parentNode !== box) return null;
      var grid = body.appendChild(el('div', 'gc-grid'));
      var main = grid.appendChild(el('div', 'col gc-main'));
      var pane = grid.appendChild(el('aside', 'pnl gc-pane'));
      S.main = main; S.pane = pane;
      S.tk = main.appendChild(el('div', 'gc-tk'));
      S.tk.setAttribute('data-ticket-host', '');
      S.res = main.appendChild(el('div', 'gc-res'));
      S.view = main.appendChild(el('div', 'col gc-view'));
      var v = { members: membersView, cluster: clusterView, warplan: warPlanView, ranks: ranksView, log: logView }[S.tab];
      return v ? v(S.view, pane) : null;
    });
  }
  function place() {
    return { host: S.tk, slot: S.res, onOpen: function () { if (S.view) S.view.classList.add('hidden'); }, onClose: function () { if (S.view) S.view.classList.remove('hidden'); } };
  }
  function redraw() { if (S.box) return page(S.box, S.gid, S.o); return null; }

  function sectionHead(host, title, sub) {
    var hd = host.appendChild(el('div', 'pnl-h'));
    hd.appendChild(el('h2', 't', title));
    if (sub) hd.appendChild(el('span', 'xs hint', sub));
    return hd;
  }

  // ── Members (C1:1) ───────────────────────────────────────────────────────
  function membersView(host, pane) {
    var list = members();
    var sync = inSync();
    var total = num(S.roster && S.roster.count) != null ? num(S.roster.count) : list.length;
    var pnl = host.appendChild(el('section', 'pnl gc-members'));
    var hid = 'gc-members-h';
    pnl.setAttribute('aria-labelledby', hid);
    var hd = sectionHead(pnl, 'Members' + NB + '· ' + commas(total));
    hd.querySelector('h2').id = hid;
    var b = pnl.appendChild(el('div', 'pnl-b'));
    var counts = { sync: 0, online: 0, attack: 0, dark: 0, offline: 0 };
    var states = list.map(function (m) { var s = stateOf(m, sync); counts[s] += 1; return s; });
    var online = counts.sync + counts.online + counts.attack;
    var synced = list.filter(function (m) { return syncOf(m, sync); }).length;
    var attacked = list.filter(function (m) { return m.under_attack; });
    // The legend counts the cells the wall draws, and says so.
    var lg = b.appendChild(el('ul', 'gc-legend'));
    lg.setAttribute('aria-label', 'Members by state');
    STATES.forEach(function (st) {
      var li = lg.appendChild(el('li'));
      li.setAttribute('data-state', st[0]);
      li.appendChild(swatch(st[0]));
      put(li, [' ', el('span', 'num', counts[st[0]]), ' ' + st[1]]);
    });
    var row = b.appendChild(el('div', 'gc-wallrow'));
    var label = commas(list.length) + ' members: ' + online + ' online, of whom ' + synced + ' in sync; ' + counts.dark + ' dark; ' + counts.offline + ' offline; ' +
      counts.attack + ' under attack' + (attacked.length ? ', ' + attacked.map(function (m) { return str(m.name); }).join(', ') : '');
    row.appendChild(wall(list, states, label));
    row.appendChild(el('span', 'gc-totals', online + ' online' + SEP + synced + ' in sync'));
    b.appendChild(rankScale(list));
    var desktop = !!doc.querySelector('.command-desktop');
    var filters, query, state, rank, count;
    if (desktop) {
      filters = b.appendChild(el('div', 'gc-filters'));
      var qLabel = filters.appendChild(el('label', '', 'Find members'));
      query = qLabel.appendChild(el('input')); query.type = 'search'; query.placeholder = 'Name or player ID'; query.value = S.memberQuery || '';
      function choice(label, options, value) {
        var l = filters.appendChild(el('label', '', label)), select = l.appendChild(el('select'));
        options.forEach(function (x) { var o = select.appendChild(el('option', '', x[1])); o.value = x[0]; }); select.value = value || ''; return select;
      }
      state = choice('State', [['', 'All states']].concat(STATES), S.memberState);
      var ranks = Array.from(new Set(list.map(function (m) { return m.rank == null ? 'unknown' : str(m.rank); }))).sort(function (a,b) { return Number(a)-Number(b); });
      rank = choice('Rank', [['', 'All ranks']].concat(ranks.map(function (r) { return [r, r === 'unknown' ? 'Unranked' : 'Rank ' + r]; })), S.memberRank);
      count = filters.appendChild(el('p', 'gc-filter-count')); count.setAttribute('role', 'status');
    }
    // The table: Needs the guild · Officers · the rest folded by rank.
    var tableWrap = b.appendChild(el('div', 'energy-table-wrap'));
    tableWrap.tabIndex = 0; tableWrap.setAttribute('role', 'region'); tableWrap.setAttribute('aria-label', 'Guild members');
    var tbl = tableWrap.appendChild(el('table', 'tbl gc-tbl'));
    var cg = tbl.appendChild(el('colgroup'));
    ['gc-c-m', 'gc-c-r', 'gc-c-n', 'gc-c-a', 'gc-c-c'].forEach(function (c) { cg.appendChild(el('col', c)); });
    var th = tbl.appendChild(el('thead')).appendChild(el('tr'));
    ['Member', 'Rank', 'Now', 'Armada', 'Cluster'].forEach(function (w) { var c = th.appendChild(el('th', null, w)); c.setAttribute('scope', 'col'); });
    var needs = [], officers = [], rest = [];
    list.forEach(function (m, i) {
      var st = states[i];
      if (st === 'attack' || st === 'dark') needs.push(m);
      else if (num(m.rank) != null && num(m.rank) <= 3) officers.push(m);
      else rest.push(m);
    });
    var rows = [];
    function group(title, ms) {
      if (!ms.length) return;
      var tb = tbl.appendChild(el('tbody'));
      var gr = tb.appendChild(el('tr', 'gc-grp'));
      var gh = gr.appendChild(el('th', null, title + NB + '· ' + ms.length));
      gh.setAttribute('colspan', '5');
      gh.setAttribute('scope', 'rowgroup');
      tb.setAttribute('data-group', title);
      ms.forEach(function (m) { var row = memberRow(tb, m, sync); row.setAttribute('data-search', [m.name, m.player_id].map(str).join(' ').toLowerCase()); row.setAttribute('data-rank', m.rank == null ? 'unknown' : str(m.rank)); rows.push(row); });
    }
    // Under attack leads its group (C1:1: Mirelle, then the dark).
    needs.sort(function (a, x) { return (a.under_attack ? 0 : 1) - (x.under_attack ? 0 : 1); });
    group('Needs the guild', needs);
    group('Officers', officers);
    if (rest.length) {
      // The fold names each rank it holds by the whole rank's count (C1:1:
      // `Members · 31 at rank 5 · Recruits · 4 at rank 101`).
      var byRank = {};
      rest.forEach(function (m) { var k = num(m.rank) == null ? 'unranked' : String(m.rank); byRank[k] = byRank[k] || []; });
      list.forEach(function (m) { var k = num(m.rank) == null ? 'unranked' : String(m.rank); if (byRank[k]) byRank[k].push(m); });
      var words = Object.keys(byRank).sort(function (a, x) { return (num(a) || 999) - (num(x) || 999); }).map(function (k) {
        var n = byRank[k].length;
        return (k === '101' ? 'Recruits' : 'Members') + NB + '· ' + n + ' at rank ' + k;
      }).join(SEP);
      var fold = b.appendChild(btn('lb gc-fold', words + (S.fold ? ' ‹' : ' ›')));
      fold.setAttribute('aria-expanded', S.fold ? 'true' : 'false');
      fold.addEventListener('click', function () { S.fold = !S.fold; redraw(); });
      if (S.fold || desktop) group('Members', rest);
    }
    rows.forEach(function (tr, i) {
      tr.tabIndex = i === 0 ? 0 : -1;
      tr.addEventListener('keydown', function (e) {
        var visible = rows.filter(function (r) { return !r.hidden; }), at = visible.indexOf(tr);
        var j = e.key === 'ArrowDown' ? at + 1 : e.key === 'ArrowUp' ? at - 1 : -1;
        if (e.key === 'Enter') { e.preventDefault(); tr.click(); return; }
        if (j < 0 || j >= visible.length) return;
        e.preventDefault();
        rows.forEach(function (x) { x.tabIndex = -1; });
        visible[j].tabIndex = 0;
        visible[j].focus();
      });
    });
    var sel = S.sel && list.filter(function (m) { return str(m.player_id) === S.sel; })[0];
    if (!sel) sel = attacked[0] || null;
    memberPane(pane, sel, sel ? stateOf(sel, sync) : null);
    if (desktop) {
      function applyFilters() {
        S.memberQuery = query.value; S.memberState = state.value; S.memberRank = rank.value;
        var q = query.value.trim().toLowerCase(), filtering = !!(q || state.value || rank.value), matched = 0, first = null, selectedHidden = false;
        rows.forEach(function (r) {
          var match = (!q || r.getAttribute('data-search').indexOf(q) >= 0) && (!state.value || r.getAttribute('data-state') === state.value) && (!rank.value || r.getAttribute('data-rank') === rank.value);
          if (match) matched++;
          r.hidden = !match || (!filtering && !S.fold && r.parentNode.getAttribute('data-group') === 'Members');
          r.tabIndex = -1;
          if (!r.hidden && !first) first = r;
          if (sel && r.getAttribute('data-player') === str(sel.player_id) && !match) selectedHidden = true;
        });
        if (first) first.tabIndex = 0;
        Array.prototype.forEach.call(tbl.tBodies, function (body) { var visible = body.querySelectorAll('tr[data-player]:not([hidden])').length; body.hidden = !visible; body.querySelector('.gc-grp th').textContent = body.getAttribute('data-group') + NB + '· ' + visible; });
        var fold = b.querySelector('.gc-fold'); if (fold) fold.hidden = filtering;
        count.textContent = matched + ' matching of ' + list.length + ' loaded members' + (selectedHidden ? ' · Selected member is outside these filters' : '');
      }
      query.addEventListener('input', applyFilters); state.addEventListener('change', applyFilters); rank.addEventListener('change', applyFilters); applyFilters();
    }
    tbl.querySelectorAll('tr[data-player]').forEach(function (tr) { if (sel && tr.getAttribute('data-player') === str(sel.player_id)) tr.classList.add('sel'); });
  }
  function swatch(state) {
    var K = PK();
    var cls = { sync: 'v-fy', online: 'v-fyl', attack: 'v-fw', offline: 'v-fs2' }[state];
    if (K && state === 'dark' && K.darkSwatch) return K.darkSwatch(doc);
    if (K && K.swatch) return K.swatch(doc, function (s) { s.rect(0, 0, 8, 8, cls); });
    return el('span', 'gc-sw gc-' + state);
  }
  function wall(list, states, label) {
    var K = PK();
    var cols = 20, c = 8, g = 2;
    if (!K || !K.svg) { var f = el('span', 'gc-wall', label); f.setAttribute('role', 'img'); f.setAttribute('aria-label', label); return f; }
    var rowsN = Math.max(1, Math.ceil(list.length / cols));
    var s = K.svg(doc, cols * (c + g) + 1, rowsN * (c + g) + 1, { label: label });
    states.forEach(function (st, i) {
      var x = 1 + (i % cols) * (c + g), y = 1 + Math.floor(i / cols) * (c + g);
      if (st === 'dark') { s.rect(x, y, c, c, 'v-fw'); s.rect(x + 1, y + 1, c - 2, c - 2, 'v-fwb'); for (var d = 1; d < c - 1; d++) s.rect(x + d, y + d, 1, 1, 'v-fw'); }
      else s.rect(x, y, c, c, { sync: 'v-fy', online: 'v-fyl', attack: 'v-fw', offline: 'v-fs2' }[st]);
    });
    s.el.setAttribute('role', 'img');
    s.el.setAttribute('aria-label', label);
    s.el.classList.add('gc-wall');
    return s.el;
  }
  function rankScale(list) {
    var by = {};
    list.forEach(function (m) { var k = num(m.rank); if (k != null) by[k] = (by[k] || 0) + 1; });
    var p = el('p', 'xs hint gc-ranks');
    put(p, ['rank ']);
    Object.keys(by).sort(function (a, b) { return a - b; }).forEach(function (k, i) {
      if (i) p.appendChild(doc.createTextNode('  '));
      p.appendChild(el('span', 'num', k));
      if (by[k] > 3) p.appendChild(doc.createTextNode(NB + '· ' + by[k]));
    });
    return p;
  }
  function nowCell(m, st) {
    var td = el('td');
    if (st === 'attack') {
      put(td, [el('span', 'warn', 'under attack')]);
      var ua = m.under_attack || {};
      if (ua.by_name) put(td, [' ', el('span', 'them', '▸'), ' ', ua.by_name]);
    } else if (st === 'dark') {
      put(td, [el('span', 'warn', 'dark')]);
      if (m.substation_id) put(td, [' ', nameOf(m.substation_id)]);
    } else put(td, [st === 'offline' ? el('span', 'off', 'offline') : 'online']);
    return td;
  }
  function memberRow(tb, m, sync) {
    var st = stateOf(m, sync);
    var tr = tb.appendChild(el('tr'));
    tr.setAttribute('data-player', str(m.player_id));
    tr.setAttribute('data-state', st);
    var a = tr.appendChild(el('td'));
    // The member's own on-chain face (pfp.js validates it; it is their data).
    if (m.pfp != null && window.StructsPfp && window.StructsPfp.fillPortrait) {
      var f = a.appendChild(el('span', 'pfp gc-pfp'));
      try { window.StructsPfp.fillPortrait(f, m.pfp); } catch (e) { a.removeChild(f); }
      a.appendChild(doc.createTextNode(' '));
    }
    put(a, [str(m.name || m.player_id), NB + '· ', idSpan(m.player_id)]);
    tr.appendChild(el('td', 'num', num(m.rank) == null ? '' : m.rank));
    tr.appendChild(nowCell(m, st));
    var arm = tr.appendChild(el('td', 'num'));
    if (num(m.armada) != null) put(arm, [commas(m.armada), num(m.raiders_ready) != null ? NB + '· ' + commas(m.raiders_ready) + ' ready' : '']);
    var cl = tr.appendChild(el('td'));
    if (m.cluster === 'own work') cl.textContent = 'own work';
    else if (m.cluster && num(m.cluster.guild) != null) cl.textContent = 'guild' + NB + '· ' + commas(m.cluster.guild);
    tr.addEventListener('click', function () { S.sel = str(m.player_id); redraw(); });
    return tr;
  }
  function memberPane(pane, m, st) {
    pane.textContent = '';
    if (!m) { pane.classList.add('hidden'); return; }
    pane.classList.remove('hidden');
    pane.setAttribute('aria-label', 'Dossier: ' + str(m.name || m.player_id) + ' ' + str(m.player_id));
    var hd = pane.appendChild(el('div', 'pnl-h'));
    hd.appendChild(el('h2', 'lbl', str(m.name || m.player_id)));
    var b = pane.appendChild(el('div', 'pnl-b'));
    var sub = b.appendChild(el('p', 'xs hint'));
    put(sub, ['player' + SEP, idSpan(m.player_id), num(m.rank) != null ? SEP + 'rank ' + m.rank : '']);
    b.appendChild(el('p', st === 'attack' || st === 'dark' ? 'warn gc-st' : 'gc-st', { attack: 'Under attack', dark: 'Dark', sync: 'In sync', online: 'Online', offline: 'Offline' }[st] || ''));
    var dl = b.appendChild(el('dl', 'kv'));
    function kv(k, v) { if (v == null || v === '') return; dl.appendChild(el('dt', null, k)); put(dl.appendChild(el('dd')), v); }
    if (num(m.armada) != null) kv('Armada', commas(m.armada));
    if (m.substation_id) kv('Substation', [nameOf(m.substation_id), NB, idSpan(m.substation_id)]);
    var ua = m.under_attack;
    if (ua) {
      var raid = b.appendChild(el('p', 'gc-raid'));
      put(raid, [ua.by_name ? el('span', 'them', ua.by_name) : 'A raider', ua.by ? NB + '· ' : '', ua.by ? idSpan(ua.by) : '', ' raiding ', idSpan(ua.planet || m.planet_id)]);
      if (ua.home) put(b.appendChild(el('p', 'xs hint')), [(ua.by_name || 'His') + '’s home ', idSpan(ua.home)]);
    }
    var acts = b.appendChild(el('div', 'btns'));
    if (ua) {
      var can = !!rights().rally;
      var r = acts.appendChild(btn('btn' + (can ? ' pri' : ' na'), 'Rally ▸'));
      r.setAttribute('data-act', 'rally');
      if (!can) { r.setAttribute('aria-disabled', 'true'); r.title = ladderWords('rally'); b.appendChild(el('p', 'xs hint', ladderWords('rally'))); }
      r.addEventListener('click', function () { if (can) rally(m); });
      var w = acts.appendChild(btn('btn', 'Watch ›'));
      w.addEventListener('click', function () { watch(ua.planet || m.planet_id); });
    }
    var msg = acts.appendChild(btn('btn', 'Message'));
    msg.addEventListener('click', function () { message(str(m.player_id)); });
  }

  // ── Rally ▸ (C1:2): one Ticket; the guild room always, the member directly ──
  function rally(m, o) {
    var Tk = T();
    if (!Tk || !Tk.local) return Promise.resolve(null);
    o = o || place();
    var ua = m.under_attack || {};
    var planet = str(ua.planet || m.planet_id);
    var who = str(m.name || m.player_id);
    var att = str(ua.by_name || '');
    var gname = (S.o && S.o.model && S.o.model.name) || nameOf(S.gid);
    var st = { raid: !!ua.home, contribute: true, watch: true, direct: true, note: '' };
    var aud = audience();
    function asks() { return ['raid', 'contribute', 'watch'].filter(function (k) { return st[k] && (k !== 'raid' || ua.home); }); }
    return Tk.local(o.host, {
      act: 'edit',
      title: 'Rally' + NB + '· ' + who + '’s ' + planet,
      as: S.model && S.model.me ? { name: meName(), id: S.model.me.player } : null,
      slot: o.slot,
      onOpen: o.onOpen,
      onClose: o.onClose,
      focus: '.gc-ask input',
      fields: function (box, t) {
        t.root.setAttribute('data-ticket', 'rally');
        var rd = box.appendChild(el('div', 'fld gc-raidrow'));
        rd.appendChild(el('span', 'lbl', 'Raid'));
        put(rd.appendChild(el('span')), [att ? el('span', 'them', att) : 'a raider', ua.by ? NB + '· ' : '', ua.by ? idSpan(ua.by) : '', ' on ', idSpan(planet)]);
        var fs = box.appendChild(el('fieldset', 'fld gc-ask'));
        fs.appendChild(el('legend', null, 'Ask for'));
        function check(key, words, desc, disabled) {
          var lab = fs.appendChild(el('label', 'ckl gc-ck'));
          var cb = lab.appendChild(el('input'));
          cb.type = 'checkbox';
          cb.checked = !!st[key] && !disabled;
          cb.disabled = !!disabled;
          cb.setAttribute('data-ask', key);
          var did = 'gc-d-' + key + '-' + Math.random().toString(36).slice(2, 7);
          put(lab, [' '].concat(words));
          var d = lab.appendChild(el('span', 'xs hint', SEP + desc));
          d.id = did;
          cb.setAttribute('aria-describedby', did);
          cb.addEventListener('change', function () { st[key] = cb.checked; t.update(); });
        }
        if (ua.home) check('raid', [(att || 'His') + '’s home' + SEP, idSpan(ua.home)], 'adds a Raid button: a claim on its one slot');
        check('contribute', 'Contribute', 'adds a Contribute button');
        check('watch', 'Watch', 'adds a Watch link to the Map');
        var pin = box.appendChild(el('fieldset', 'fld gc-postin'));
        pin.appendChild(el('legend', null, 'Post in'));
        put(pin.appendChild(el('p', 'gc-fixed')), [gname + SEP + 'members only' + SEP, el('span', 'hint', 'always')]);
        var dl = pin.appendChild(el('label', 'ckl gc-ck'));
        var dc = dl.appendChild(el('input'));
        dc.type = 'checkbox';
        dc.checked = true;
        dc.setAttribute('data-direct', '');
        put(dl, [' Direct' + SEP + who]);
        var dd = dl.appendChild(el('span', 'xs hint', SEP + 'also sends it to ' + who + ' directly'));
        dd.id = 'gc-dd-' + Math.random().toString(36).slice(2, 7);
        dc.setAttribute('aria-describedby', dd.id);
        dc.addEventListener('change', function () { st.direct = dc.checked; t.update(); });
        pin.appendChild(el('p', 'xs hint gc-never', 'not the planet’s room: public' + (att ? ', ' + att + ' is in it' : '')));
        var nf = box.appendChild(el('div', 'fld'));
        var nl = nf.appendChild(el('label', null, 'Note'));
        var note = nf.appendChild(el('input', 'inp gc-note'));
        note.type = 'text';
        note.id = 'gc-note-' + Math.random().toString(36).slice(2, 7);
        note.setAttribute('maxlength', '280');
        note.setAttribute('autocomplete', 'off');
        nl.htmlFor = note.id;
        note.addEventListener('input', function () { st.note = note.value; });
      },
      preview: function () {
        var a = asks();
        var eff = [];
        var reach = aud.needs_you != null ? aud.needs_you + ' members get it as Needs you, rank 101 included, each with what they can do' : 'every member gets it as Needs you, rank 101 included, each with what they can do';
        if (aud.room_only != null) reach += SEP + aud.room_only + ' read it in the room';
        eff.push({ label: 'Effect', value: reach });
        if (a.indexOf('raid') >= 0) eff.push({ label: 'Raid ▸', value: 'a claim: the first armada with a fleet ready takes ' + ua.home + '’s one visitor slot' });
        if (a.indexOf('contribute') >= 0) eff.push({ label: 'Contribute ▸', value: 'members in sync take it by themselves, once the raid is claimed' });
        if (a.indexOf('watch') >= 0) eff.push({ label: 'Watch ›', value: 'everyone' });
        eff.push({ label: 'Answers', value: 'Defending' + SEP + 'Raiding' + SEP + 'Contributing' + SEP + 'Can’t' + SEP + 'it closes with its result, kept in the Log' });
        eff.push({ label: 'Signs as', value: 'none' + SEP + 'posts as ' + meName() + (myRank() != null ? SEP + 'rank ' + myRank() : '') + SEP + ladderWords('rally') });
        var posts = st.direct ? 2 : 1;
        return { effect: eff, signs: posts + ' post' + (posts === 1 ? '' : 's') + SEP + '0 signatures', plan: 'Rally guild room' + (st.direct ? ', ' + who : ''), plain: false };
      },
      apply: function () {
        return invoke('matrix_rally_post', {
          guild_id: null, planet: planet, member: str(m.player_id), attacker: ua.by || null, fleet: ua.fleet || null, home: ua.home || null,
          asks: asks(), direct: st.direct, words: str(st.note).trim(),
        }).then(function (res) {
          var posted = (res && res.posted) || [];
          var partial = st.direct && res && res.unconfirmed_direct && posted.length === 1;
          if (!Array.isArray(posted) || posted.length !== (st.direct && !partial ? 2 : 1)
              || posted.some(function (p) { return !p || !p.room_id || !p.event_id; })) {
            throw new Error('Rally receipt unavailable. Check guild Comms before posting again.');
          }
          return {
            words: 'Rallied in ' + gname + (partial ? '. Direct delivery to ' + who + ' is unconfirmed.' : st.direct ? ' and ' + who + ' directly' : '') + SEP + hhmm(Date.now()),
            undo: function () {
              return Promise.all(posted.map(function (p) { return invoke('matrix_ping_redact', { guild_id: res.guild_id || null, room: p.room_id, event_id: p.event_id }); }))
                .then(function () { return { words: partial ? 'Guild rally removed. Check the direct conversation for a copy.' : 'Rally removed for everyone' }; });
            },
            undoLabel: partial ? 'Remove guild rally' : 'Undo (Remove for everyone)',
          };
        });
      },
    });
  }

  // ── Cluster (C1:3) and Direct ▸ (3t) ─────────────────────────────────────
  function taskWords(it) {
    var t = str(it.task) === 'mine' ? 'Mine' : 'Refine';
    return t + SEP + nameOf(it.player) + (num(it.ore) != null ? SEP + commas(it.ore) + ' ore' : '');
  }
  function clusterView(host, pane) {
    var pr = (S.model && S.model.priority) || null;
    var items = (pr && pr.items) || [], asked = (pr && pr.asked) || [];
    var pnl = host.appendChild(el('section', 'pnl gc-priority'));
    sectionHead(pnl, 'Priority' + NB + '· ' + items.length + (asked.length ? SEP + asked.length + ' asked' : ''), 'members’ own mine and refine');
    var b = pnl.appendChild(el('div', 'pnl-b'));
    var ol = b.appendChild(el('ol', 'gc-prio'));
    if (!items.length && !asked.length) b.appendChild(el('p', 'hint', 'no priority set'));
    items.forEach(function (it, i) {
      var li = ol.appendChild(el('li'));
      li.setAttribute('data-prio', String(i + 1));
      put(li, [el('span', 'num', i + 1), ' ', taskWords(it), SEP + 'their own' + (it.set_by ? SEP + 'set by ' + nameOf(it.set_by) + (it.at_ms ? SEP + hhmm(it.at_ms) : '') : '')]);
    });
    asked.forEach(function (it) {
      var li = ol.appendChild(el('li', 'gc-asked'));
      put(li, [taskWords(it), SEP + 'asked']);
      if (rights().direct) {
        var d = li.appendChild(btn('btn pri', 'Direct ' + nameOf(it.player) + '’s ' + str(it.task) + ' first ▸'));
        d.setAttribute('data-act', 'direct');
        d.addEventListener('click', function () { direct(it); });
      }
    });
    if (!rights().direct) b.appendChild(el('p', 'xs hint', ladderWords('direct')));
    else if (items.length > 1 && !asked.length) {
      var re = b.appendChild(btn('btn', 'Direct ▸'));
      re.setAttribute('data-act', 'direct');
      re.addEventListener('click', function () { direct(items[items.length - 1]); });
    }
    var sync = (S.links && S.links.pherals) || [];
    var sp = host.appendChild(el('section', 'pnl gc-sync'));
    sectionHead(sp, 'Synchronized' + NB + '· ' + sync.length, 'proofs sent' + SEP + 'where shared');
    var tb = sp.appendChild(el('div', 'pnl-b')).appendChild(el('table', 'tbl'));
    var hr = tb.appendChild(el('thead')).appendChild(el('tr'));
    ['Member', 'Rank', 'Proofs'].forEach(function (w) { hr.appendChild(el('th', null, w)).setAttribute('scope', 'col'); });
    var body = tb.appendChild(el('tbody'));
    var rankOf = {};
    ((S.roster && S.roster.members) || []).forEach(function (m) { rankOf[str(m.player_id)] = m.rank; });
    sync.forEach(function (p) {
      var tr = body.appendChild(el('tr'));
      put(tr.appendChild(el('td')), [str(p.name || nameOf(p.player)), NB + '· ', idSpan(p.player)]);
      tr.appendChild(el('td', 'num', rankOf[str(p.player)] == null ? '' : rankOf[str(p.player)]));
      tr.appendChild(el('td', 'num', num(p.sent) == null ? '' : commas(p.sent)));
    });
    replicantWork(host);
    clusterPane(pane);
  }

  // ── r24 G11 · your replicants' work for the guild (C1 item 10) ─────────
  // The replicants holding ore, most first, and whether each is open to the
  // guild's Cluster (one chain grant each, signed by that replicant). Opened,
  // a helper may grind and submit their mine and refine like your own.
  function ensureVerb() {
    var V = window.StructsVerbs;
    // Signs a grant per replicant; Close undoes it, so the key is Enter (§5c Keys).
    if (V && V.VERBS && !V.VERBS.replicant_work) V.VERBS.replicant_work = { key: 'replicant_work', label: 'Open', group: 'act', writes: 'sign', inverse: { label: 'Close' } };
  }
  function replicantWork(host) {
    var pnl = host.appendChild(el('section', 'pnl gc-repwork'));
    var R = S.repWork;
    sectionHead(pnl, 'Your replicants’ work' + (R && R.rows ? NB + '· ' + commas(R.holding) : ''), R && R.rows ? commas(R.ore) + ' ore waiting to refine' : 'ore waiting to refine');
    var b = pnl.appendChild(el('div', 'pnl-b'));
    if (R === undefined || R === null) {
      b.appendChild(el('p', 'hint', 'Reading your replicants')).setAttribute('role', 'status');
      if (R === undefined) {
        S.repWork = null;
        read0('mcp_replicant_work', { guildId: S.gid }).then(function (r) { S.repWork = r || false; repaintRepWork(); });
      }
      return;
    }
    if (R === false) { b.appendChild(el('p', 'hint', 'Replicants’ work not read')); return; }
    var rows = R.rows || [];
    if (!rows.length) { b.appendChild(el('p', 'hint', 'no replicant holds ore')); return; }
    var tb = b.appendChild(el('table', 'tbl'));
    tb.setAttribute('aria-label', 'Your replicants holding ore, most first');
    var hr = tb.appendChild(el('thead')).appendChild(el('tr'));
    ['Replicant', 'Ore', 'Cluster'].forEach(function (w) { hr.appendChild(el('th', null, w)).setAttribute('scope', 'col'); });
    var body = tb.appendChild(el('tbody'));
    rows.forEach(function (r) {
      var tr = body.appendChild(el('tr'));
      tr.setAttribute('data-rep', str(r.player));
      put(tr.appendChild(el('td')), [str(r.name || r.player), NB + '· ', idSpan(r.player)]);
      tr.appendChild(el('td', 'num', commas(r.ore)));
      tr.appendChild(el('td', r.open === true ? 'you' : null, r.open === true ? 'open to the guild' : r.open === false ? 'own work' : 'not read'));
    });
    if (num(R.holding) > rows.length) b.appendChild(el('p', 'xs hint', 'the ' + rows.length + ' holding most' + SEP + commas(R.holding - rows.length) + ' more hold less'));
    var shut = rows.filter(function (r) { return r.open === false; }), opened = rows.filter(function (r) { return r.open === true; });
    var bs = b.appendChild(el('div', 'btns'));
    if (shut.length) {
      var ob = bs.appendChild(btn('btn pri', 'Open ' + shut.length + ' to the guild ▸'));
      ob.setAttribute('data-act', 'repwork-open');
      ob.setAttribute('aria-label', 'Open ' + shut.length + ' replicants’ work to the guild. Opens Ticket.');
      ob.addEventListener('click', function () { repWorkTicket(shut, true); });
    }
    if (opened.length) {
      var cb = bs.appendChild(btn('btn', 'Close ' + opened.length + ' ▸'));
      cb.setAttribute('data-act', 'repwork-close');
      cb.setAttribute('aria-label', 'Close ' + opened.length + ' replicants’ work to the guild. Opens Ticket.');
      cb.addEventListener('click', function () { repWorkTicket(opened, false); });
    }
  }
  /* The panel alone, in place: a whole redraw would take the Ticket's result
   * line with it. */
  function repaintRepWork() {
    var old = S.box && S.box.querySelector('.gc-repwork');
    if (!old || !old.parentNode) { redraw(); return; }
    var holder = el('div');
    replicantWork(holder);
    old.parentNode.replaceChild(holder.firstChild, old);
  }
  function repWorkTicket(list, open, o) {
    var Tk = T();
    if (!Tk || !Tk.local) return Promise.resolve(null);
    ensureVerb();
    o = o || place();
    var n = list.length;
    var ids = list.map(function (r) { return str(r.player); });
    var names = list.map(function (r) { return str(r.name || r.player); });
    var ore = list.reduce(function (t, r) { return t + (num(r.ore) || 0); }, 0);
    var run = function (opening, who) {
      var call = opening ? invoke('mcp_replicant_work_open', { players: who }) : invoke('mcp_replicant_work_close', { players: who });
      return call.then(function (res) {
        var k = num(res && (opening ? res.opened : res.closed)) || 0;
        S.repWork = undefined;
        repaintRepWork();
        return k;
      });
    };
    return Tk.local(o.host, {
      act: 'replicant_work',
      title: (open ? 'Open' : 'Close') + ' replicants’ work',
      slot: o.slot, onOpen: o.onOpen, onClose: o.onClose,
      fields: function (box, t) { t.root.setAttribute('data-ticket', 'replicant_work'); },
      preview: function () {
        return {
          effect: [
            { label: 'Effect', value: open ? 'helpers in ' + nameOf(S.gid) + ' may grind and submit these replicants’ mine and refine' + SEP + commas(ore) + ' ore waiting' : 'their work is theirs again' + SEP + 'helpers stop taking it' },
            { label: 'Replicants', value: names.join(', ') },
            open ? { label: 'Billed', value: 'a helper’s proof on them is billed to you, on your Cluster terms' } : null,
            { label: 'Signs as', value: 'each replicant, for itself' },
          ].filter(Boolean),
          signs: n + ' grant' + (n === 1 ? '' : 's') + SEP + n + ' signature' + (n === 1 ? '' : 's'),
          plan: (open ? 'Open ' : 'Close ') + n + ' replicant' + (n === 1 ? '’s' : 's’') + ' work', plain: false,
        };
      },
      apply: function () {
        return run(open, ids).then(function (k) {
          return {
            words: (open ? 'Opened ' : 'Closed ') + k + ' of ' + n + ' replicant' + (n === 1 ? '’s' : 's’') + ' work' + (open ? ' to ' + nameOf(S.gid) : ''),
            undo: k ? function () { return run(!open, ids).then(function (j) { return { words: (open ? 'Closed ' : 'Opened ') + j + ' again' }; }); } : null,
          };
        });
      },
    });
  }
  function clusterPane(pane) {
    pane.textContent = '';
    pane.setAttribute('aria-label', 'Dossier: Cluster, ' + nameOf(S.gid));
    pane.appendChild(el('div', 'pnl-h')).appendChild(el('h2', 'lbl', 'Cluster'));
    var b = pane.appendChild(el('div', 'pnl-b'));
    var L = S.links || {};
    var c = L.cluster || {};
    b.appendChild(el('p', L.helping ? 'you gc-st' : 'gc-st', L.helping ? 'In sync' : 'Own work only'));
    var dl = b.appendChild(el('dl', 'kv'));
    function kv(k, v) { if (v == null || v === '') return; dl.appendChild(el('dt', null, k)); put(dl.appendChild(el('dd')), v); }
    if (num(c.own_mhs) != null || num(c.cluster_mhs) != null) kv('Machine', 'own work ' + str(c.own_mhs != null ? c.own_mhs : '') + SEP + 'guild ' + str(c.cluster_mhs != null ? c.cluster_mhs : '') + ' MH/s');
    var open = (L.links || []).filter(function (x) { return x && x.open_to_guild != null; })[0];
    if (open) kv('Your work', 'open to ' + (Number(open.open_to_guild) >= 101 || open.open_to_guild === true ? 'any rank' : 'rank ' + open.open_to_guild + ' and better'));
    if (num(L.helped) != null) kv('Proofs for the guild', commas(L.helped));
  }
  function direct(item, o) {
    var Tk = T();
    if (!Tk || !Tk.local) return Promise.resolve(null);
    o = o || place();
    var pr = (S.model && S.model.priority) || {};
    var all = (pr.asked || []).concat(pr.items || []);
    var st = { pick: item, until: 'day' };
    var UNTIL = [['hour', '1 h', 3600e3], ['day', 'until ' + dayWord(Date.now() + 86400e3), 86400e3], ['changed', 'until I change it', null]];
    return Tk.local(o.host, {
      act: 'edit',
      title: 'Direct the Cluster',
      slot: o.slot, onOpen: o.onOpen, onClose: o.onClose,
      focus: '.gc-put',
      fields: function (box, t) {
        t.root.setAttribute('data-ticket', 'direct');
        var f = box.appendChild(el('div', 'fld'));
        var lab = f.appendChild(el('label', null, 'Put first'));
        var sel = f.appendChild(el('select', 'inp gc-put'));
        sel.id = 'gc-put-' + Math.random().toString(36).slice(2, 7);
        lab.htmlFor = sel.id;
        all.forEach(function (it, i) {
          var op = sel.appendChild(el('option', null, taskWords(it) + ((pr.asked || []).indexOf(it) >= 0 ? SEP + 'asked' : SEP + 'now #' + ((pr.items || []).indexOf(it) + 1))));
          op.value = String(i);
          if (it === item) op.selected = true;
        });
        sel.addEventListener('change', function () { st.pick = all[Number(sel.value)]; t.update(); });
        var u = box.appendChild(el('div', 'seg v gc-until'));
        u.setAttribute('role', 'radiogroup');
        u.setAttribute('aria-label', 'Until');
        UNTIL.forEach(function (x) {
          var r = u.appendChild(btn(st.until === x[0] ? 'on' : null, x[1]));
          r.setAttribute('role', 'radio');
          r.setAttribute('aria-checked', st.until === x[0] ? 'true' : 'false');
          r.tabIndex = st.until === x[0] ? 0 : -1;
          r.addEventListener('click', function () {
            st.until = x[0];
            [].forEach.call(u.children, function (c) { var on = c === r; c.classList.toggle('on', on); c.setAttribute('aria-checked', on ? 'true' : 'false'); c.tabIndex = on ? 0 : -1; });
            t.update();
          });
          r.addEventListener('keydown', function (e) {
            if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
            e.preventDefault();
            var i = UNTIL.indexOf(x) + (e.key === 'ArrowDown' ? 1 : -1);
            var n = u.children[(i + UNTIL.length) % UNTIL.length];
            n.click(); n.focus();
          });
        });
      },
      preview: function () {
        var p = st.pick || {};
        var tip = num(S.model && S.model.tip);
        var next = tip != null ? Math.ceil((tip + 1) / 60) * 60 : null;
        var order = [p].concat((pr.items || []).filter(function (x) { return x !== p && !(x.player === p.player && x.task === p.task); }));
        var from = next != null ? 'from the next round (' + (next - tip) + ' blocks): ' : 'from the next round: ';
        return {
          effect: [
            { label: 'Effect', value: from + nameOf(p.player) + '’s ' + str(p.task) + ' leads the order' + SEP + 'one machine in sync takes it first, more as others finish their slots' + SEP + 'own work still comes first' },
            { label: 'Order after', value: order.map(function (x, i) { return (i + 1) + ' ' + taskWords(x); }).join(SEP) },
            { label: 'Signs as', value: 'none' + SEP + 'posts as ' + meName() + (myRank() != null ? SEP + 'rank ' + myRank() : '') + SEP + ladderWords('direct') },
          ],
          signs: '1 post' + SEP + '0 signatures',
          plan: 'Direct ' + nameOf(p.player) + '’s ' + str(p.task) + ' first', plain: false,
        };
      },
      apply: function () {
        var p = st.pick;
        var u = UNTIL.filter(function (x) { return x[0] === st.until; })[0];
        var before = (pr.items || []).slice();
        return invoke('mcp_guild_priority_set', { item: { task: p.task, player: p.player, object: p.object || null, ore: p.ore != null ? p.ore : null }, untilMs: u[2] ? Date.now() + u[2] : null }).then(function () {
          return {
            words: 'Directed the Cluster' + SEP + nameOf(p.player) + '’s ' + str(p.task) + ' first',
            undo: function () { return invoke('mcp_guild_priority_set', { item: { items: before }, undo: true }).then(function () { return { words: 'The Cluster’s order restored' }; }); },
          };
        });
      },
    });
  }

  // ── War plan (C1:4) and Adopt (4a) ───────────────────────────────────────
  function planLine(li, l, newTag) {
    li.appendChild(el('span', 'lbl gc-loop', str(l.loop)));
    li.appendChild(doc.createTextNode(' '));
    li.appendChild(el('bdi', 'gc-words', str(l.words)));
    if (newTag) { li.appendChild(doc.createTextNode(' ')); li.appendChild(el('span', 'pill you', newTag)); }
  }
  function warPlanView(host, pane) {
    var M = S.model || {};
    var plans = M.plans || [];
    var last = plans[plans.length - 1] || null;
    var next = last ? last.version + 1 : 1;
    if (S.adopt != null) return adoptInto(host, pane, S.adopt);
    var draft = M.draft || [];
    var pnl = host.appendChild(el('section', 'pnl gc-plan'));
    sectionHead(pnl, 'War plan' + NB + '· v' + next + ' draft', plans.slice().reverse().map(function (p) { return 'v' + p.version + ' by ' + str(p.by_name || nameOf(p.by)) + SEP + when(p.at_ms); }).join(SEP));
    var b = pnl.appendChild(el('div', 'pnl-b'));
    var ul = b.appendChild(el('ul', 'gc-lines'));
    ul.setAttribute('aria-label', 'War plan v' + next + ' draft, ' + draft.length + ' settings');
    var keep = draft.map(function () { return true; });
    draft.forEach(function (l, i) {
      var li = ul.appendChild(el('li', l['new'] && last ? 'gc-new' : null));
      planLine(li, l, l['new'] && last ? 'new in v' + next : null);
    });
    if (M.standings) b.appendChild(el('p', 'xs gc-stand', 'your standings now: ' + M.standings));
    if (last && last.reach) {
      var r = last.reach;
      var w = 'v' + last.version + ': ' + commas(r.adopted) + ' posted “adopted v' + last.version + '” in the guild room' + SEP + commas(r.declined) + ' declined';
      var aud = audience();
      if (aud.needs_you != null) w += SEP + Math.max(0, aud.needs_you - (r.adopted || 0) - (r.declined || 0)) + ' no answer' + SEP + 'of ' + aud.needs_you;
      if (aud.room_only != null) w += SEP + aud.room_only + ' read it in the room';
      b.appendChild(el('p', 'xs hint gc-reach', w));
    }
    var mine = last && last.adopt && last.adopt.changes > 0 && M.answered && M.answered[last.version] == null && last.by !== (M.me && M.me.player);
    if (mine) {
      var ad = b.appendChild(btn('btn', last.adopt.label + ' ▸'));
      ad.setAttribute('data-act', 'adopt');
      ad.addEventListener('click', function () { S.adopt = last.version; redraw(); });
    }
    publishPane(pane, draft, last, next, keep);
  }
  function publishPane(pane, draft, last, next, keep) {
    pane.textContent = '';
    if (!rights().publish) {
      pane.appendChild(el('div', 'pnl-h')).appendChild(el('h2', 'lbl', 'Publish War plan v' + next));
      pane.appendChild(el('div', 'pnl-b')).appendChild(el('p', 'xs hint', ladderWords('publish')));
      return;
    }
    var Tk = T();
    if (!Tk || !Tk.local) return;
    var gname = (S.o && S.o.model && S.o.model.name) || nameOf(S.gid);
    var aud = audience();
    Tk.local(pane, {
      act: 'edit',
      title: 'Publish War plan v' + next,
      slot: S.res,
      focus: '.btns > .btn',
      fields: function (box, t) { t.root.setAttribute('data-ticket', 'publish'); },
      preview: function () {
        var changes = draft.filter(function (l, i) { return keep[i] && l['new']; }).map(function (l) { return '+ ' + str(l.words); });
        var reach = (aud.needs_you != null ? aud.needs_you + ' members get v' + next + ' as Needs you' : 'every member gets v' + next + ' as Needs you') + (aud.room_only != null ? SEP + aud.room_only + ' read it in the room' : '');
        return {
          effect: [
            { label: 'Changes', value: last ? (changes.join(SEP) || 'none') : 'the first War plan' },
            { label: 'To', value: gname + SEP + 'guild room' + SEP + 'members only' },
            { label: 'Effect', value: reach + SEP + 'nothing changes in an armada until its owner adopts' + SEP + 'each sees the settings that apply to them' },
            { label: 'Signs as', value: 'none' + SEP + 'posts as ' + meName() + (myRank() != null ? SEP + 'rank ' + myRank() : '') + SEP + ladderWords('publish') },
          ],
          signs: '1 post' + SEP + '0 signatures', plan: 'Publish v' + next + SEP + 'guild room', plain: false, na: !draft.length,
        };
      },
      apply: function () {
        var lines = draft.filter(function (l, i) { return keep[i]; }).map(function (l) { return l.line; });
        return invoke('mcp_war_plan_publish', { lines: lines }).then(function (r) {
          setTimeout(redraw, 0);
          return { words: 'Published War plan v' + (r && r.version != null ? r.version : next) + ' in ' + gname };
        });
      },
    });
  }
  // 4a: a member adopts (or declines) the guild's plan into their own Doctrine.
  function adoptInto(host, pane, version, o) {
    o = o || {};
    return read0('mcp_war_plan_preview', { version: version }).then(function (pv) {
      if (!pv || !pv.adopt) { host.appendChild(el('p', 'hint', 'War plan v' + version + ' not read')); return null; }
      var Tk = T();
      if (!Tk || !Tk.local) return null;
      var ap = pv.adopt;
      var lines = ap.lines || [];
      var chosen = {};
      lines.forEach(function (l) { if (l.applies && l.applies.state === 'change') chosen[l.index] = true; });
      var count = function () { return Object.keys(chosen).filter(function (k) { return chosen[k]; }).length; };
      var gname = (S.o && S.o.model && S.o.model.name) || nameOf(S.gid);
      var by = str(pv.by_name || nameOf(pv.plan && pv.plan.by));
      return Tk.local(o.host || host, {
        act: 'edit',
        title: 'War plan v' + version + NB + '· ' + gname,
        slot: o.slot || S.res,
        onClose: function () { S.adopt = null; if (o.onClose) o.onClose(); else redraw(); },
        focus: '.gc-adopt input:not([disabled])',
        fields: function (box, t) {
          t.root.setAttribute('data-ticket', 'adopt');
          box.appendChild(el('p', 'xs hint', 'from ' + by + (pv.plan && pv.plan.at_ms ? SEP + when(pv.plan.at_ms) : '')));
          var ul = box.appendChild(el('ul', 'gc-adopt'));
          ul.setAttribute('aria-label', 'War plan v' + version + ', ' + lines.length + ' settings');
          lines.forEach(function (l) {
            var a = l.applies || {};
            if (a.state === 'not_yours') return;
            var li = ul.appendChild(el('li', a.state === 'already' ? 'na' : null));
            var lab = li.appendChild(el('label', 'ckl gc-ck'));
            var cb = lab.appendChild(el('input'));
            cb.type = 'checkbox';
            cb.checked = a.state === 'change';
            cb.disabled = a.state !== 'change';
            cb.setAttribute('data-line', String(l.index));
            planLine(lab, l);
            var d = li.appendChild(el('span', 'xs gc-does', str(a.words)));
            d.id = 'gc-a-' + l.index + '-' + Math.random().toString(36).slice(2, 6);
            cb.setAttribute('aria-describedby', d.id);
            cb.addEventListener('change', function () { chosen[l.index] = cb.checked; t.update(); });
          });
          var dec = box.appendChild(btn('btn', 'Decline'));
          dec.setAttribute('data-act', 'decline');
          dec.addEventListener('click', function () {
            invoke('mcp_war_plan_decline', { version: version }).then(function () { t.close('cancel'); }, function () { return null; });
          });
        },
        preview: function () {
          var n = count();
          return {
            effect: [{ label: 'Effect', value: 'changes ' + n + ' setting' + (n === 1 ? '' : 's') + ' from War plan v' + version }],
            signs: 'none' + SEP + 'your own settings',
            plan: 'Adopt ' + n + ' setting' + (n === 1 ? '' : 's'), plain: false, na: !n,
          };
        },
        apply: function () {
          var pick = Object.keys(chosen).filter(function (k) { return chosen[k]; }).map(Number);
          return invoke('mcp_war_plan_adopt', { version: version, lines: pick }).then(function (r) {
            S.adopt = null;
            return { words: 'Adopted War plan v' + version + SEP + (r && r.changed != null ? r.changed : pick.length) + ' settings' };
          });
        },
      });
    });
  }

  // ── Ranks (C1:5) ─────────────────────────────────────────────────────────
  function ranksView(host, pane) {
    var M = S.model || {};
    var L = M.ladder || {};
    var list = members();
    var A = S.admin || {};
    var ranks = [];
    list.forEach(function (m) { var k = num(m.rank); if (k != null && ranks.indexOf(k) < 0) ranks.push(k); });
    [1, num(L.rally), num(L.direct), num(L.publish)].forEach(function (k) { if (k != null && ranks.indexOf(k) < 0) ranks.push(k); });
    ranks.sort(function (a, b) { return a - b; });
    var pnl = host.appendChild(el('section', 'pnl gc-rights'));
    var sale = A.rank_sale && (A.rank_sale.join_enabled === true || Number(A.rank_sale.base_price) > 0) ? 'buy rank on' : 'buy rank off';
    sectionHead(pnl, 'Ranks and what they can do', 'rank 1 leads' + SEP + '101 is new' + SEP + sale);
    var b = pnl.appendChild(el('div', 'pnl-b'));
    var tableHost = b;
    if (doc.querySelector('.command-desktop')) {
      tableHost = b.appendChild(el('div', 'gc-rights-scroll'));
      tableHost.tabIndex = 0; tableHost.setAttribute('role', 'region');
      tableHost.setAttribute('aria-label', 'Guild rank permissions');
    }
    var tbl = tableHost.appendChild(el('table', 'tbl gc-rtbl'));
    var hr = tbl.appendChild(el('thead')).appendChild(el('tr'));
    hr.appendChild(el('th', null, 'Right')).setAttribute('scope', 'col');
    var me = myRank();
    ranks.forEach(function (k) {
      var holders = list.filter(function (m) { return num(m.rank) === k; });
      var th = hr.appendChild(el('th', me === k ? 'you' : null));
      th.setAttribute('scope', 'col');
      th.setAttribute('abbr', 'Rank ' + k);
      put(th, [String(k)]);
      var who = holders.length <= 3 ? holders.map(function (m) { return str(m.name); }).join(', ') : holders.length + ' members';
      if (who) put(th, [el('br'), el('span', 'xs hint', (me === k ? 'you ' : '') + who)]);
    });
    var owner = M.owner;
    var ownerRank = owner ? num((list.filter(function (m) { return str(m.player_id) === str(owner); })[0] || {}).rank) : 1;
    var grants = (A.rank_grants || []).map(function (g) { return { rank: num(g.rank), labels: g.labels || [] }; });
    function chain(label) { return function (k) { return k === ownerRank || grants.some(function (g) { return g.rank != null && k <= g.rank && g.labels.indexOf(label) >= 0; }); }; }
    var GROUPS = [
      ['The guild’s ladder' + SEP + 'who may post', [
        ['Set the ladder', function (k) { return k === ownerRank; }],
        ['Post a rally', function (k) { return k <= num(L.rally); }],
        ['Direct the Cluster', function (k) { return k <= num(L.direct); }],
        ['Publish the War plan', function (k) { return k <= num(L.publish); }],
      ]],
      ['On chain', [
        ['Send from the treasury', chain('token transfer')],
        ['Admit members', chain('membership')],
        ['Mint', function (k) { return k === ownerRank; }],
        ['Set ranks', function (k) { return k === ownerRank; }],
        ['Allocate the guild’s power', function (k) { return k === ownerRank; }],
      ]],
    ];
    GROUPS.forEach(function (g) {
      var tb = tbl.appendChild(el('tbody'));
      var gh = tb.appendChild(el('tr', 'gc-grp')).appendChild(el('th', null, g[0]));
      gh.setAttribute('colspan', String(ranks.length + 1));
      gh.setAttribute('scope', 'rowgroup');
      g[1].forEach(function (r) {
        var tr = tb.appendChild(el('tr'));
        tr.appendChild(el('th', null, r[0])).setAttribute('scope', 'row');
        ranks.forEach(function (k) { var y = !!r[1](k); tr.appendChild(el('td', y ? 'you' : 'hint', y ? 'yes' : 'no')); });
      });
    });
    pane.textContent = '';
    var o = owner && list.filter(function (m) { return str(m.player_id) === str(owner); })[0];
    if (!o) { pane.classList.add('hidden'); return; }
    pane.setAttribute('aria-label', 'Dossier: ' + str(o.name) + ' ' + str(o.player_id));
    pane.appendChild(el('div', 'pnl-h')).appendChild(el('h2', 'lbl', str(o.name)));
    var pb = pane.appendChild(el('div', 'pnl-b'));
    put(pb.appendChild(el('p', 'xs hint')), ['player' + SEP, idSpan(o.player_id), SEP + 'owner of ' + nameOf(S.gid)]);
    pb.appendChild(el('p', 'xs', 'Only ' + str(o.name) + ': sets the ladder' + SEP + 'sets ranks' + SEP + 'mints' + SEP + 'allocates the guild’s power'));
    var ping = pb.appendChild(el('div', 'btns')).appendChild(btn('btn', 'Message'));
    ping.addEventListener('click', function () { message(str(o.player_id)); });
  }

  // ── Log (C1:2p) ──────────────────────────────────────────────────────────
  function logView(host, pane) {
    var M = S.model || {};
    var log = M.log || [];
    var pnl = host.appendChild(el('section', 'pnl gc-log'));
    sectionHead(pnl, 'Log' + NB + '· ' + nameOf(S.gid), 'the guild’s acts' + SEP + 'newest first');
    var b = pnl.appendChild(el('div', 'pnl-b'));
    var ol = b.appendChild(el('ol', 'gc-loglist'));
    ol.setAttribute('role', 'log');
    ol.tabIndex = 0;
    ol.setAttribute('aria-label', 'Log, ' + nameOf(S.gid));
    if (!log.length) b.appendChild(el('p', 'hint', 'no record yet'));
    log.forEach(function (r) {
      var li = ol.appendChild(el('li', r.kind === 'payoff' ? 'gc-payoff' : null));
      li.appendChild(el('span', 'tm', when(r.at_ms)));
      li.appendChild(doc.createTextNode(' '));
      if (r.kind === 'payoff') li.appendChild(el('span', 'lbl', 'Rally closed '));
      li.appendChild(el('span', null, str(r.words)));
    });
    var H = window.StructsHistory;
    if (H && H.chronicle) {
      var ch = host.appendChild(el('section', 'col gc-chron'));
      try { H.chronicle(ch, S.gid, { nav: nav }); } catch (e) { /* no chronicle */ }
    }
    var paid = log.filter(function (r) { return r.kind === 'payoff' && r.payoff; })[0];
    payoffPane(pane, paid && paid.payoff);
  }
  function payoffPane(pane, p) {
    pane.textContent = '';
    if (!p) { pane.classList.add('hidden'); return; }
    pane.setAttribute('aria-label', 'Rally, closed');
    pane.appendChild(el('div', 'pnl-h')).appendChild(el('h2', 'lbl', 'Rally' + NB + '· closed'));
    var b = pane.appendChild(el('div', 'pnl-b'));
    put(b.appendChild(el('p', 'xs hint')), [idSpan(p.planet), SEP + hhmm(p.from_ms) + '–' + hhmm(p.to_ms)]);
    var o = p.outcome || {};
    var kept = num(o.kept_ore), taken = num(o.taken_ore);
    if (kept != null || taken != null) {
      var K = PK();
      var mx = Math.max(kept || 0, taken || 0) || 1;
      var label = 'Ore: ' + (kept != null ? commas(kept) + ' kept' : '') + (kept != null && taken != null ? ', ' : '') + (taken != null ? commas(taken) + ' taken' : '');
      if (K && K.svg) {
        var s = K.svg(doc, 120, 22, { label: label });
        if (kept != null) s.rect(0, 0, Math.max(1, Math.round(kept / mx * 120)), 8, 'v-fy');
        if (taken != null) s.rect(0, 12, Math.max(1, Math.round(taken / mx * 120)), 8, 'v-fy');
        s.el.setAttribute('role', 'img');
        s.el.setAttribute('aria-label', label);
        b.appendChild(s.el);
      }
    }
    var A = p.answers || {};
    var ul = b.appendChild(el('ul', 'gc-answers'));
    ANSWERS.forEach(function (a) {
      var li = ul.appendChild(el('li'));
      var im = li.appendChild(el('img'));
      im.src = a[2]; im.alt = '';
      put(li, [' ' + a[1] + ' ', el('span', 'num', num(A[a[0]]) == null ? '' : A[a[0]])]);
    });
    var dl = b.appendChild(el('dl', 'kv'));
    function kv(k, v) { if (v == null || v === '') return; dl.appendChild(el('dt', null, k)); put(dl.appendChild(el('dd')), v); }
    if (o.word) kv('Outcome', o.word);
    if (kept != null) kv('Kept', commas(kept) + ' ore');
    if (taken != null) kv('Taken', commas(taken) + ' ore' + (o.taker ? SEP + o.taker + '’s counter-raid' : ''));
    if (num(o.hulls_lost) != null) kv('Hulls', o.hulls_lost + ' lost');
    kv('Answered', num(p.answered) == null ? '' : p.answered + (num(A.cant) ? SEP + 'Can’t ' + A.cant : ''));
    (p.named || []).forEach(function (n) {
      var a = ANSWERS.filter(function (x) { return KEYS[x[0]] === n.key; })[0];
      if (a) kv(a[1], (n.names || []).join(', '));
    });
  }

  // ── Needs-you rows: a rally and a War plan (C1:2m, 2h) ──────────────────
  function rowDoors(row, pg, opts, ctx) {
    var kind = str(row && row.kind);
    if (kind !== 'rally' && kind !== 'war_plan') return false;
    var plan = row.plan || {};
    var a = plan.args || {};
    var sel = !!(opts && opts.selected);
    var main = pg.appendChild(btn('btn wrap' + (sel || kind === 'rally' ? ' pri' : '')));
    main.setAttribute('data-plan', str(row.key));
    put(main.appendChild(el('span', 'pl')), [(kind === 'war_plan' ? 'Review plan' : str(plan.label)) + ' ', el('span', 'opn', '▸')]);
    var status = pg.appendChild(el('span', 'xs gc-said'));
    status.setAttribute('role', 'status');
    main.addEventListener('click', function (e) { e.stopPropagation(); press(row, { status: status, button: main }); });
    if (kind === 'war_plan') return true;
    (a.doors || []).forEach(function (d) {
      var b = pg.appendChild(btn(d.act === 'map' ? 'lb' : 'btn', str(d.label) + (d.act === 'map' ? ' ›' : '')));
      b.setAttribute('data-door', str(d.answer || d.act));
      if (d.dim) {
        b.classList.add('na');
        b.setAttribute('aria-disabled', 'true');
        var why = pg.appendChild(el('span', 'xs hint', str(d.dim)));
        why.id = 'gc-why-' + Math.random().toString(36).slice(2, 7);
        b.setAttribute('aria-describedby', why.id);
        return;
      }
      if (d.answer) b.setAttribute('aria-pressed', d.pressed || a.mine === d.answer ? 'true' : 'false');
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        if (d.act === 'map') { watch(d.planet || a.planet); return; }
        var on = b.getAttribute('aria-pressed') !== 'true';
        invoke('mcp_rally_answer', { eventId: a.event_id, answer: d.answer, on: on }).then(function () {
          b.setAttribute('aria-pressed', on ? 'true' : 'false');
          status.textContent = on ? 'Answered ' + str(d.label) + ' on the rally' : '';
        }, function (x) { status.textContent = errWords(x); });
      });
    });
    return true;
  }
  /* A row's plan: Raid ▸ claims the slot (first claim wins), then opens the
   * claimer's own Raid Ticket; Contribute answers; Adopt opens 4a. */
  function press(row, o) {
    var kind = str(row && row.kind);
    if (kind !== 'rally' && kind !== 'war_plan') return false;
    o = o || {};
    var plan = row.plan || {};
    var a = plan.args || {};
    var say = function (w) { if (o.status) o.status.textContent = w; };
    if (plan.act === 'rally_claim') {
      invoke('mcp_rally_claim', { eventId: a.event_id }).then(function () {
        say('Claimed' + SEP + 'answered Raiding on the rally');
        var W = window.War;
        if (W && W.raid) W.raid({ planet: a.home });
      }, function (x) {
        say(errWords(x));
        if (o.button) { o.button.classList.add('na'); o.button.setAttribute('aria-disabled', 'true'); }
      });
      return true;
    }
    if (plan.act === 'rally_answer') {
      invoke('mcp_rally_answer', { eventId: a.event_id, answer: a.answer, on: true }).then(function () { say('Answered Contributing on the rally'); }, function (x) { say(errWords(x)); });
      return true;
    }
    if (plan.act === 'map') { watch(a.planet_id); return true; }
    if (plan.act === 'war_plan_adopt') {
      if (!/^0-\d{1,9}$/.test(a.guild)) { say('Guild unavailable.'); return true; }
      var route = 'guild/' + a.guild + '/defence';
      if (/^\$[!-~]{1,254}$/.test(a.event_id)) route += '/plan/' + encodeURIComponent(a.event_id);
      if (window.__BOARD_WEB__) {
        window.location.assign('console/index.html#' + route);
      } else {
        invoke('open_console_window', { route: route }).catch(function (error) { say(errWords(error)); });
      }
      return true;
    }
    return false;
  }
  /* Open the guild you serve on a tab (Guilds & Galaxy › Your guilds › it). */
  function open(gid, tab, o) {
    o = o || {};
    S.tab = tab || 'members';
    S.adopt = o.adopt != null ? o.adopt : null;
    var C = window.Command;
    var RG = window.RoomGuilds;
    if (C && C.go) C.go('galaxy', 'yours');
    if (RG && RG.open && gid) RG.open(gid);
    else if (S.box) redraw();
  }
  // `#/guild/command/<tab>` (command.js moves it to Your guilds) opens
  // the served guild on that tab; read before Command rewrites the hash.
  function route() {
    var m = /^#\/guild\/command(?:\/([a-z]+))?/.exec(location.hash || '');
    if (!m) return;
    var t = m[1];
    if (t && TABS.some(function (x) { return x[0] === t; })) S.tab = t;
    else S.tab = 'members';
  }
  route();
  window.addEventListener('hashchange', route);

  window.GuildCommand = {
    TABS: TABS.map(function (t) { return t[0]; }),
    KEYS: KEYS,
    page: page,
    rally: rally,
    direct: direct,
    adopt: function (host, version, o) { return adoptInto(host, null, version, o); },
    rowDoors: rowDoors,
    press: press,
    open: open,
    stateOf: stateOf,
    state: S,
    reset: function () { S.tab = 'members'; S.sel = null; S.fold = false; S.memberQuery = ''; S.memberState = ''; S.memberRank = ''; S.adopt = null; S.box = null; },
  };
})();
