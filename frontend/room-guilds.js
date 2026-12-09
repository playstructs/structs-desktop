// The Guilds & Galaxy room (r24 Phase 5G; board G1 frames 1–6, plus Telemetry).
//
//   Your guilds   every guild you serve in or own, in one table that is also the
//                 switcher (owner · member · rank 3 · Treasury, Admit · buy rank off),
//                 the money split by whose it is, and ONE requests inbox across every
//                 guild (Needs you's join rows). Enter on a guild sets SCOPE ▾ to it and
//                 opens it here: a guild you own on its page (treasury, people, power;
//                 G1:2, guild.js), the guild you serve on its section view until Guild
//                 command lands (C1, Phase 6; owner question 13's default). The Your
//                 guilds tab, Scope Armada or Esc goes back.
//   Diplomacy     the guilds around you (D1): diplomacy.js (r24 6B) draws it.
//   Galaxy        while a contest runs (contest.rs, `mcp_contest`): the race, standings
//                 by sectors led then points, and the sectors; with none, standings by
//                 members and the guild tokens only, the layout closed up (K4).
//   Telemetry     the Telemetry card (board-terminal-onboarding.js), moved here (§1.5).
//
// The room is command.js's ROOMS entry `galaxy` (its tabs, both sections' routes,
// the retired deck tabs moved onto Your guilds and Galaxy); this file draws it as
// `CommandRoom.galaxy`.
//
// Accounts stay out of the way (MODEL §4): the opening view names no founder or
// replicant account; a Ticket's Signs as row does. Names are other players' words:
// everything is built with textContent / setAttribute.
(function () {
  'use strict';
  if (window.RoomGuilds) return;

  var doc = document;
  var NB = ' ';
  var SEP = NB + '· ';
  var TABS = [{ key: 'yours', label: 'Your guilds' }, { key: 'diplomacy', label: 'Diplomacy' }, { key: 'galaxy', label: 'Galaxy' }, { key: 'telemetry', label: 'Telemetry' }];
  var TAB_KEYS = TABS.map(function (t) { return t.key; });
  var TELEMETRY_WS = 'cmd-system-telemetry';
  var BLOCK_S = 5.9;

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
  function fmt(n) { var x = num(n); return x == null ? str(n) : (Math.round(x * 100) / 100).toLocaleString('en-US', { maximumFractionDigits: 2 }); }
  function idSpan(id) { return el('span', 'id', str(id)); }
  function alpha(a) { return fmt(a) + ' α'; }
  function invoke(cmd, args) {
    var T = window.__TAURI__;
    if (!T || !T.core || typeof T.core.invoke !== 'function') return Promise.reject('no bridge');
    try { return Promise.resolve(T.core.invoke(cmd, args || {})); } catch (e) { return Promise.reject(e); }
  }
  function read0(cmd, args) { return invoke(cmd, args).then(function (v) { return v; }, function () { return null; }); }
  function GS() { return window.GuildSection || null; }
  function Sc() { return window.StructsScope || null; }
  function nav(kind, id) { var C = window.Command; if (C && C.openDossier) C.openDossier(kind, id); }

  var R = { host: null, tab: 'yours', body: null, models: null, readAt: 0, reading: null, contest: undefined, frame: null, gal: { by: 'guilds' } };

  // ── The room's tab row (Command draws it from ROOMS `galaxy`) ────────────
  function tabOf(sectionTab, section) {
    if (TAB_KEYS.indexOf(sectionTab) >= 0) return sectionTab;
    return section === 'galaxy' ? 'galaxy' : 'yours';
  }
  /* Your guilds pressed while a guild is open goes back; its badge counts the inbox. */
  function chrome() {
    var bar = doc.getElementById('cmd-tabs');
    if (!bar) return;
    var yb = bar.querySelector('[data-tab="yours"]');
    if (yb && !yb.__rg) {
      yb.__rg = true;
      // Your guilds pressed while a guild is open goes back to the table.
      yb.addEventListener('click', function () { if (openGuild()) back(); });
    }
    paintBadge();
  }
  /* Your guilds' badge counts its inbox (Saltglass and Wren: 2). */
  function paintBadge() {
    var t = doc.querySelector('#cmd-tabs [data-tab="yours"]');
    if (!t) return;
    var old = t.querySelector('.badge');
    if (old) t.removeChild(old);
    var G = GS();
    var n = G ? G.inbox(R.models).length : 0;
    if (n) {
      t.appendChild(el('span', 'badge', n)).setAttribute('aria-hidden', 'true');
      t.setAttribute('aria-label', 'Your guilds, ' + n + ' waiting');
    } else t.removeAttribute('aria-label');
  }

  // ── Models ──────────────────────────────────────────────────────────────
  function models(fresh) {
    var G = GS();
    if (!G) return Promise.resolve([]);
    if (!fresh && R.models && Date.now() - R.readAt < 30000) return Promise.resolve(R.models);
    if (R.reading) return R.reading;
    R.reading = G.yours().then(function (ms) { R.models = ms; R.readAt = Date.now(); R.reading = null; return ms; }, function () { R.reading = null; return R.models || []; });
    return R.reading;
  }
  function byId(gid) { return (R.models || []).filter(function (m) { return m.id === gid; })[0] || null; }
  /* The guild open here: SCOPE ▾'s guild when it is one of yours. */
  function openGuild() {
    var S = Sc();
    var k = S ? S.get() : R.local;
    var m = /^guild:(\d+-\d+)$/.exec(str(k));
    return m && byId(m[1]) ? m[1] : null;
  }
  function open(gid) {
    var S = Sc();
    if (S) S.set('guild:' + gid); else { R.local = 'guild:' + gid; draw(); }
  }
  function back() {
    var S = Sc();
    if (S) S.set('armada'); else { R.local = null; draw(); }
  }

  // ── Your guilds (G1:1) ──────────────────────────────────────────────────
  function card(title, o) {
    o = o || {};
    var p = el('section', 'pnl');
    p.setAttribute('data-card', o.key || '');
    var hd = p.appendChild(el('div', 'pnl-h'));
    var h2 = put(hd.appendChild(el('h2', 't')), title);
    h2.id = 'rg-' + (o.key || 'c') + '-h';
    p.setAttribute('aria-labelledby', h2.id);
    if (o.hint) hd.appendChild(el('span', 'xs hint', o.hint));
    hd.appendChild(el('span', 'grow'));
    return p;
  }
  function pill(m) {
    var GC = window.StructsGuildCard;
    var rel = GC && GC.relation ? GC.relation(m.role) : (m.role === 'owner' ? { text: 'Yours' } : { text: 'Guild' });
    if (!rel) return null;
    var x = el('span', 'pill', rel.text);
    x.setAttribute('data-rel', m.role);
    return x;
  }
  /* You: `owner`, or `member · rank 3` with the rights held and the rank sale. */
  function youCell(m) {
    var td = el('td');
    if (m.role === 'owner') { td.appendChild(el('span', null, 'owner')); return td; }
    td.appendChild(el('span', null, 'member' + (m.rank != null ? SEP + 'rank ' + m.rank : '')));
    var s2 = [];
    if (m.rights.length) s2.push(m.rights.join(SEP));
    if (m.sale) s2.push(m.sale.on ? 'buy rank' + (m.sale.min != null ? ' ' + m.sale.min + (m.sale.entry != null ? '–' + m.sale.entry : '') : '') : 'buy rank off');
    if (s2.length) td.appendChild(el('div', 's2', s2.join(SEP)));
    return td;
  }
  function spendCell(m, place) {
    var td = el('td', 'spend');
    var bs = td.appendChild(el('span', 'btns'));
    var G = GS();
    var empty = m.alpha != null && m.alpha <= 0;
    var reasons = [];
    function door(word, fn) {
      var b = bs.appendChild(btn('btn sm'));
      put(b, [word + ' ', el('span', 'opn', '▸')]);
      b.setAttribute('data-spend', word.toLowerCase());
      b.setAttribute('aria-label', word + ' from ' + m.name + '. Opens Ticket.');
      b.addEventListener('click', function (e) { e.stopPropagation(); fn(); });
      b.addEventListener('keydown', function (e) { if (e.key === 'Enter') e.stopPropagation(); });
    }
    var canSend = m.rights.indexOf('Treasury') >= 0;
    if (empty) {
      if (m.role === 'owner') door('Fund', function () { G.fund(m.id, place(m.id)); });
      reasons.push(['Send, Mint' + SEP + '0 α in it']);
    } else {
      if (canSend) door('Send', function () { G.send(m.id, place(m.id)); });
      if (m.mints) door('Mint', function () { G.mint(m.id, place(m.id)); });
      else if (!m.rankMints) {
        var who = m.owner_name || 'its owner';
        var r = [('Mint' + SEP + who + ' only')];
        if (m.owner) {
          var ping = el('button', 'lb xs', 'Ping');
          ping.type = 'button';
          ping.setAttribute('aria-label', 'Ping ' + who + ' about Mint');
          ping.addEventListener('click', function (e) {
            e.stopPropagation();
            var P = window.StructsPing;
            if (P && P.open) P.open({ from: 'guilds', subject: { kind: 'player', id: m.owner, name: who } });
          });
          r.push(SEP, ping);
        }
        reasons.push(r);
      }
    }
    reasons.forEach(function (r) { put(td.appendChild(el('div', 's2 xs hint')), r); });
    return td;
  }
  /* A name and its id, the id once when the object has no name of its own ("0-1 · 0-1" read as a stutter). */
  function named(name, id) {
    var n = String(name == null ? '' : name).trim();
    return n && n !== String(id) ? [n + SEP, idSpan(id)] : [idSpan(id)];
  }
  function yoursView(body) {
    var G = GS();
    var ms = R.models || [];
    var place = function () { return { host: R.tk, slot: R.res, onOpen: hideBody, onClose: showBody }; };
    body.appendChild(el('h1', 'workspace-title', 'Guild'));
    var g = body.appendChild(el('div', 'col rg-yours guild-workspace'));
    var p = g.appendChild(card('Your guilds' + SEP + ms.length, { key: 'yours' }));
    var hd = p.querySelector('.pnl-h');
    var found = hd.appendChild(btn('btn sm'));
    put(found, ['Found ', el('span', 'opn', '▸')]);
    found.setAttribute('data-rg', 'found');
    found.setAttribute('aria-label', 'Found a guild. Opens Ticket.');
    var feedback = p.appendChild(el('p', 'hint guild-feedback'));
    feedback.setAttribute('role', 'status');
    found.addEventListener('click', function () {
      feedback.textContent = ''; found.disabled = true;
      invoke('open_terminal_card_new', { kind: 'found', params: {} }).catch(function () { feedback.textContent = 'Could not open guild creation. Try again.'; }).finally(function () { found.disabled = false; });
    });
    var filters = p.appendChild(el('div', 'guild-filters'));
    var searchLabel = filters.appendChild(el('label', '', 'Find guild'));
    var search = searchLabel.appendChild(el('input'));
    search.type = 'search'; search.placeholder = 'Name or ID';
    var roleLabel = filters.appendChild(el('label', '', 'Relationship'));
    var relation = roleLabel.appendChild(el('select'));
    [['all', 'All'], ['owner', 'Owned'], ['member', 'Member']].forEach(function (pair) {
      var option = relation.appendChild(el('option', '', pair[1])); option.value = pair[0];
    });
    var count = filters.appendChild(el('span', 'hint')); count.setAttribute('role', 'status');
    var wrap = p.appendChild(el('div', 'energy-table-wrap'));
    wrap.tabIndex = 0; wrap.setAttribute('role', 'region'); wrap.setAttribute('aria-label', 'Your guilds');
    var tb = wrap.appendChild(el('table', 'tbl rg-tbl workspace-table'));
    tb.setAttribute('aria-labelledby', 'rg-yours-h');
    var tr0 = tb.appendChild(el('thead')).appendChild(el('tr'));
    ['Guild', 'You', 'Members', 'Treasury', 'Spend'].forEach(function (h) { tr0.appendChild(el('th', null, h)).setAttribute('scope', 'col'); });
    var tbody = tb.appendChild(el('tbody'));
    ms.forEach(function (m, i) {
      var tr = tbody.appendChild(el('tr', 'rg-row'));
      tr.setAttribute('data-guild', m.id);
      tr.tabIndex = i === 0 ? 0 : -1;
      var c1 = tr.appendChild(el('td'));
      var t = c1.appendChild(el('a', 'ref t'));
      t.href = 'javascript:void(0)';
      put(t, named(m.name, m.id));
      t.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); open(m.id); });
      if (m.role === 'member' && m.owner) put(c1.appendChild(el('div', 's2')), ['owner '].concat(named(m.owner_name, m.owner)));
      var pl = pill(m);
      if (pl) c1.appendChild(pl);
      tr.appendChild(youCell(m));
      var c3 = tr.appendChild(el('td', 'num', m.members != null ? fmt(m.members) : 'Unavailable'));
      if (m.requests.length) c3.appendChild(el('div', 's2', m.requests.length === 1 ? '1 request' : m.requests.length + ' requests'));
      var c4 = tr.appendChild(el('td', 'num'));
      if (m.alpha != null) put(c4, [fmt(m.alpha) + ' ', el('span', 'cur', 'α')]);
      else c4.appendChild(doc.createTextNode('Unavailable'));
      if (m.tokens != null) c4.appendChild(el('div', 's2', fmt(m.tokens) + (m.tokens === 1 ? ' token' : ' tokens')));
      tr.appendChild(spendCell(m, place));
      tr.setAttribute('aria-label', rowSaid(m));
      tr.addEventListener('click', function () { open(m.id); });
      tr.addEventListener('keydown', function (e) {
        if (e.target !== tr) return;
        if (e.key === 'Enter' && e.shiftKey) { e.preventDefault(); nav('guild', m.id); return; }
        if (e.key === 'Enter') { e.preventDefault(); open(m.id); return; }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          var rows = [].slice.call(tbody.querySelectorAll('tr')).filter(function (row) { return !row.hidden && row.hasAttribute('data-guild'); });
          var j = rows.indexOf(tr) + (e.key === 'ArrowDown' ? 1 : -1);
          if (rows[j]) { rows.forEach(function (x) { x.tabIndex = -1; }); rows[j].tabIndex = 0; rows[j].focus(); }
        }
      });
    });
    var empty = wrap.appendChild(el('p', 'hint', ms.length ? 'No guilds match these filters.' : 'No guilds available for this account.'));
    function filterGuilds() {
      var term = search.value.trim().toLocaleLowerCase(), visible = 0;
      Array.prototype.forEach.call(tbody.querySelectorAll('[data-guild]'), function (row) {
        var m = ms.find(function (item) { return item.id === row.getAttribute('data-guild'); });
        row.hidden = !(m && (relation.value === 'all' || m.role === relation.value) && (m.name + ' ' + m.id).toLocaleLowerCase().indexOf(term) >= 0);
        row.tabIndex = !row.hidden && visible === 0 ? 0 : -1;
        if (!row.hidden) visible++;
      });
      empty.hidden = visible > 0;
      count.textContent = visible + ' of ' + ms.length + ' guilds';
    }
    search.addEventListener('input', filterGuilds);
    relation.addEventListener('change', filterGuilds);
    filterGuilds();
    // Money split by whose it is: what your guilds hold; a guild you serve,
    // by the right that reaches its treasury, never added to it.
    var owned = ms.filter(function (m) { return m.role === 'owner' && m.alpha != null; });
    var money = [];
    if (owned.length) money.push('Your guilds hold ' + alpha(owned.reduce(function (t, m) { return t + m.alpha; }, 0)));
    ms.filter(function (m) { return m.role === 'member' && m.alpha != null && m.rights.indexOf('Treasury') >= 0; }).forEach(function (m) {
      money.push(m.name + ' treasury ' + alpha(m.alpha) + SEP + 'Treasury right');
    });
    if (money.length) p.appendChild(el('p', 'xs hint rg-money', money.join(SEP)));
    // One inbox across every guild (Needs you's rows; Wren once).
    var asks = G ? G.inbox(ms) : [];
    // Nothing waiting: the table takes the whole width instead of half beside an empty column.
    if (!asks.length) g.classList.add('guild-no-requests');
    if (asks.length) {
      var q = g.appendChild(card('Requests' + SEP + asks.length, { key: 'requests', hint: 'All your guilds' }));
      var list = q.appendChild(el('div'));
      list.setAttribute('role', 'list');
      list.setAttribute('aria-label', 'Requests');
      asks.forEach(function (it, i) { list.appendChild(G.askRow(it, i, { place: place })); });
    }
  }
  function rowSaid(m) {
    var w = [m.name + ' ' + m.id];
    w.push(m.role === 'owner' ? 'Owner' : 'Member' + (m.rank != null ? ', rank ' + m.rank : '') + (m.rights.length ? ': ' + m.rights.join(', ') : ''));
    if (m.members != null) w.push(fmt(m.members) + ' members' + (m.requests.length ? ', ' + m.requests.length + ' join request' + (m.requests.length === 1 ? '' : 's') : ''));
    if (m.alpha != null) w.push('Treasury ' + fmt(m.alpha) + ' alpha' + (m.tokens != null ? ', ' + fmt(m.tokens) + ' tokens' : ''));
    return w.join('. ') + '.';
  }
  function hideBody() { if (R.body) R.body.classList.add('hidden'); }
  function showBody() { if (R.body) R.body.classList.remove('hidden'); }

  // ── A guild open (G1:2; a guild you serve: its section view) ────────────
  function guildView(body, gid) {
    var G = GS();
    var m = byId(gid);
    body.classList.add('guild-workspace');
    var controls = body.appendChild(el('div', 'guild-context-actions'));
    var all = controls.appendChild(btn('btn', 'All guilds'));
    all.addEventListener('click', back);
    var energy = controls.appendChild(btn('btn', 'Guild energy'));
    energy.addEventListener('click', function () {
      var scope = Sc(); if (scope) scope.set('guild:' + gid);
      if (window.Command) window.Command.go('power', 'overview');
    });
    var comms = controls.appendChild(btn('btn', 'Open guild Comms'));
    var status = controls.appendChild(el('span', 'hint')); status.setAttribute('role', 'status');
    comms.addEventListener('click', function () {
      comms.disabled = true; status.textContent = '';
      invoke('matrix_open', { subject: gid, draft: null }).catch(function () { status.textContent = 'Guild Comms could not open. Try again.'; }).finally(function () { comms.disabled = false; });
    });
    var box = body.appendChild(el('div', 'col rg-guild'));
    box.setAttribute('data-open', gid);
    box.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      var T = window.Ticket;
      if (T && T.current) return;
      e.preventDefault();
      back();
    });
    // Owner question 13's default: the guild you serve opens on Guild command
    // (C1, r24 6E: guild-command.js); a guild you own on its page (G1:2).
    var overview = function (h) { return m && m.role === 'owner' ? G.page(h, gid) : G.render(h, 'members', { command: window.Command }); };
    var GC = window.GuildCommand;
    if (m && m.role !== 'owner' && GC && GC.page) return GC.page(box, gid, { overview: overview, nav: nav, model: m });
    // r24 6A (H1:4): a guild's page carries Overview · Chronicle (history.js).
    var H = window.StructsHistory;
    return H && H.guildPage ? H.guildPage(box, gid, overview, { nav: nav }) : overview(box);
  }

  // ── Diplomacy (D1, r24 6B: diplomacy.js draws it) ───────────────────────
  function diplomacyView(body) {
    var Dp = window.Diplomacy;
    if (Dp && Dp.render) return Dp.render(body, { tk: R.tk, res: R.res });
    body.appendChild(el('p', 'hint', 'Diplomacy not read'));
    return Promise.resolve(null);
  }

  // ── Galaxy (G1:6, 6n) ───────────────────────────────────────────────────
  function influence(path, query) { return read0('terminal_influence', { path: path, query: query || null }); }
  function contestOn() {
    if (R.contest !== undefined) return Promise.resolve(R.contest);
    return read0('mcp_contest').then(function (c) { R.contest = c ? (c.running || null) : undefined; return R.contest; });
  }
  function savedCharts(host) {
    var box = host.appendChild(el('section', 'analytics-saved'));
    box.setAttribute('aria-label', 'Saved charts');
    var head = box.appendChild(el('div', 'analytics-saved-head'));
    head.appendChild(el('h2', null, 'Saved charts'));
    var label = head.appendChild(el('label', null, 'Find chart'));
    var search = label.appendChild(el('input')); search.type = 'search'; search.placeholder = 'Name or Command-K word';
    var refresh = head.appendChild(el('button', 'btn', 'Refresh')); refresh.type = 'button';
    var status = box.appendChild(el('p', 'hint')); status.setAttribute('role', 'status');
    var list = box.appendChild(el('div', 'analytics-saved-list'));
    var charts = [];
    function paint() {
      list.textContent = '';
      var term = search.value.trim().toLowerCase();
      var shown = charts.filter(function (c) { return (str(c.name) + ' ' + str(c.word)).toLowerCase().indexOf(term) >= 0; });
      status.textContent = charts.length ? shown.length + ' of ' + charts.length + ' saved charts' : 'No saved charts yet. Save a custom chart to find it here.';
      shown.forEach(function (c) {
        var row = list.appendChild(el('div', 'analytics-saved-row'));
        var name = row.appendChild(el('span', null, c.name));
        if (c.word) name.appendChild(el('small', 'hint', 'Command-K · ' + c.word));
        var open = row.appendChild(el('button', 'btn', 'Open')); open.type = 'button'; open.setAttribute('aria-label', 'Open chart ' + c.name);
        open.addEventListener('click', function () {
          open.disabled = true;
          invoke('open_terminal_card_new', { kind:'chart', params:Object.assign({}, c.params || {}, {name:c.name, word:c.word || undefined}) }).then(function () { open.disabled = false; }, function (e) {
            open.disabled = false; status.textContent = 'Chart could not open. ' + str(e && e.message || e);
          });
        });
      });
    }
    function read() {
      refresh.disabled = true; status.textContent = 'Reading saved charts…';
      return invoke('terminal_charts').then(function (value) {
        if (!Array.isArray(value)) throw new Error('Saved charts were not returned.');
        charts = value.filter(function (c) { return c && typeof c.name === 'string'; });
        refresh.disabled = false; paint();
      }).catch(function (e) { refresh.disabled = false; status.textContent = 'Saved charts could not be read. ' + str(e && e.message || e); });
    }
    search.addEventListener('input', paint); refresh.addEventListener('click', read); read();
  }

  var recordDraft = {player:'', family:''};
  function playerRecords(host) {
    var box = host.appendChild(el('section', 'analytics-records'));
    box.setAttribute('aria-label','Player records');
    box.appendChild(el('h2',null,'Player records'));
    box.appendChild(el('p','hint','Achievements and hull history by player.'));
    var form = box.appendChild(el('form','analytics-record-form'));
    var playerLabel = form.appendChild(el('label',null,'Player ID'));
    var player = playerLabel.appendChild(el('input')); player.placeholder='1-194'; player.value=recordDraft.player;
    player.required=true; player.pattern='1-[0-9]+'; player.autocomplete='off';
    var familyLabel = form.appendChild(el('label',null,'Achievement family'));
    var family = familyLabel.appendChild(el('select'));
    [['','All families'],['raid','Raiding'],['war','Destruction'],['gun','Gunnery'],['def','Defence'],['econ','Industry'],['build','Construction']].forEach(function (item) {
      var option=family.appendChild(el('option',null,item[1]));option.value=item[0];
    });
    family.value=recordDraft.family;
    player.addEventListener('input',function(){recordDraft.player=player.value;});
    family.addEventListener('change',function(){recordDraft.family=family.value;});
    var record=form.appendChild(el('button','btn','Open achievements'));record.type='submit';
    var tally=form.appendChild(el('button','btn','Open hull tally'));tally.type='button';
    var status=box.appendChild(el('p','hint'));status.setAttribute('role','status');
    var pending=false;
    function open(kind) {
      if(pending) return;
      var id=player.value.trim();
      if(!/^1-[0-9]+$/.test(id)){status.textContent='Enter a player ID such as 1-194.';player.focus();return;}
      var params={id:id};if(kind==='record' && family.value) params.family=family.value;
      pending=true;record.disabled=true;tally.disabled=true;
      status.textContent='Opening '+(kind==='record'?'achievements':'hull tally')+' for '+id+'…';
      invoke('open_terminal_card_new',{kind:kind,params:params}).then(function(){
        status.textContent='Opened '+(kind==='record'?'achievements':'hull tally')+' for '+id+'.';
      },function(e){status.textContent='Could not open the record for '+id+'. '+str(e && e.message || e);})
        .finally(function(){pending=false;record.disabled=false;tally.disabled=false;});
    }
    form.addEventListener('submit',function(e){e.preventDefault();open('record');});
    tally.addEventListener('click',function(){open('tally');});
  }

  function galaxyView(body) {
    var X = window.StructsContest;
    var ms = R.models || [];
    var mine = {};
    ms.forEach(function (m) { mine[m.id] = m.role; });
    var wrap = body.appendChild(el('div', 'col rg-galaxy'));
    if (doc.querySelector('.command-desktop')) {
      var tools = wrap.appendChild(el('div', 'analytics-tools'));
      var title = tools.appendChild(el('div'));
      title.appendChild(el('h1', null, 'Analytics'));
      title.appendChild(el('p', 'hint', 'Galaxy standings, sector scores and guild holdings'));
      var chart = tools.appendChild(el('button', 'btn', 'Custom chart'));
      chart.type = 'button';
      var error = tools.appendChild(el('p', 'analytics-error')); error.hidden = true; error.setAttribute('role', 'alert');
      chart.addEventListener('click', function () {
        chart.disabled = true; error.hidden = true;
        invoke('open_terminal_card_new', { kind: 'chart', params: {} }).then(function () { chart.disabled = false; }, function (e) {
          chart.disabled = false; error.hidden = false; error.textContent = 'Chart could not open. ' + str(e && e.message || e);
        });
      });
      playerRecords(wrap);
      savedCharts(wrap);
    }

    return Promise.all([contestOn(), read0('mcp_game_stats_snapshot'), read0('terminal_guild_banks'), read0('mcp_inventory')]).then(function (r) {
      var running = r[0] || null;
      var gs = r[1] || {}, banks = r[2] || {}, inv = r[3] || {};
      var names = {};
      (gs.guilds || []).forEach(function (g) { if (g && g.guild_id) names[str(g.guild_id)] = str(g.name || g.guild_id); });
      ms.forEach(function (m) { names[m.id] = m.name; });
      var pending = running && X ? contestData(X, running) : Promise.resolve(null);
      return pending.then(function (cd) {
        if (cd) Object.keys(cd.names).forEach(function (k) { if (!names[k]) names[k] = cd.names[k]; });
        if (cd) wrap.appendChild(raceCard(cd, names, mine));
        var row = wrap.appendChild(el('div', 'grid2 rg-gal-row'));
        row.appendChild(standingsCard(cd, gs, names, mine));
        if (cd) row.appendChild(sectorsCard(cd, names, mine));
        var tk = tokensCard(banks, inv, names, mine);
        if (tk) row.appendChild(tk);
        var K = window.PixelKit;
        if (K && K.contest) K.contest(wrap, !!running);
      });
    });
  }
  function contestData(X, running) {
    var cid = str(running.contest_id);
    var tip = num(running.height) || (window.Ticket && window.Ticket.clock ? window.Ticket.clock.block() : null) || num(running.end_height);
    var end = Math.min(num(running.end_height) || tip, tip || num(running.end_height));
    var span = Math.round(24 * 3600 / BLOCK_S);
    var start = Math.max(num(running.start_height) || 0, end - span);
    var bucket = X.bucketFor ? X.bucketFor(end - start + 1, 48) : 300;
    return Promise.all([
      influence('contests/' + cid + '/standings'),
      influence('contests/' + cid + '/guilds', { limit: 1000, scored_only: 0 }),
      influence('contests/' + cid + '/history', { start_height: start, end_height: end, bucket_blocks: bucket, group_by: 'guild', sector: null }),
    ]).then(function (r) {
      var rows = (r[0] && r[0].data) || [];
      var sectors = X.scoringSectors(running);
      var mx = X.matrix(rows, sectors);
      var names = {};
      ((r[1] && r[1].data) || []).forEach(function (g) { var pr = g.profile || {}; if (g.guild_id) names[str(g.guild_id)] = str(pr.name || g.guild_id); });
      return { contest: running, mx: mx, sectors: sectors, ranked: X.bySectors(mx, sectors), hist: r[2], start: start, end: end, bucket: bucket, names: names,
        series: X.seriesOf(r[2], function (x) { return str(x.guild_id); }, start) };
    });
  }
  function relOf(id, mine) { return mine[id] === 'owner' ? 'owner' : mine[id] === 'member' ? 'member' : null; }
  function relPill(id, mine) {
    var role = relOf(id, mine);
    if (!role) return null;
    return pill({ role: role });
  }
  /* The contest race (contest part): V1's stepped lines over the last 24 h,
   * one per guild that scored, yours solid, the guild you serve dashed. */
  function raceCard(cd, names, mine) {
    var K = window.PixelKit;
    var p = card('Contest race' + SEP + 'Sector Blitz', { key: 'race', hint: '24h' });
    p.setAttribute('data-ctx', 'contest');
    var keys = Object.keys(cd.series).filter(function (k) { var s = cd.series[k]; return s.length && s[s.length - 1].v > 0; });
    var ends = keys.map(function (k) { var s = cd.series[k]; return { id: k, v: s[s.length - 1].v }; }).sort(function (a, b) { return b.v - a.v; });
    var n = Math.max(2, Math.ceil((cd.end - cd.start + 1) / cd.bucket));
    var at = function (s, h) { var v = null; for (var i = 0; i < s.length && s[i].h <= h; i++) v = s[i].v; return v; };
    var b = p.appendChild(el('div', 'pnl-b'));
    var hi = ends.length ? ends[0].v : 1;
    if (K && K.chart && K.axis && K.drawStep) {
      var desktop = !!doc.querySelector('.command-desktop');
      var w = desktop ? 760 : 320, h = desktop ? 180 : 64;
      var ch = K.chart(doc, { w: w, h: h, label: 'Contest race: ' + ends.map(function (e) { return (names[e.id] || e.id) + ' ' + fmt(e.v); }).join(', ') });
      var ax = K.axis({ start: 0, bin: 1, n: n, x0: 0, col: w / n });
      ax.x = function (i) { return Math.round(i * w / n); };
      ends.forEach(function (e, i) {
        var s = cd.series[e.id];
        var vals = [];
        for (var j = 0; j < n; j++) vals.push(at(s, cd.start + j * cd.bucket));
        var role = relOf(e.id, mine);
        K.drawStep(ch.svg, ax, { top: 2, bottom: h - 2, min: 0, max: hi, values: vals, cls: role ? 'v-fy' : (i === 0 ? 'v-ft' : 'v-ftx'), dashed: role === 'member' });
      });
      if (desktop) {
        ch.el.style.width = '100%'; ch.el.style.height = '220px';
        ch.svg.el.style.width = '100%'; ch.svg.el.style.height = '100%';
        ch.svg.el.setAttribute('preserveAspectRatio', 'none');
        var axis = b.appendChild(el('div', 'analytics-axis'));
        axis.appendChild(el('span', null, 'Score · 0–' + fmt(hi)));
        axis.appendChild(el('span', null, 'Blocks ' + cd.start + '–' + cd.end));
      }
      b.appendChild(ch.el);
      if (desktop) {
        var legend = b.appendChild(el('ul', 'analytics-legend'));
        legend.setAttribute('aria-label', 'Contest series');
        ends.forEach(function (e, i) {
          var item = legend.appendChild(el('li'));
          var role = relOf(e.id, mine), cls = role ? 'v-fy' : (i === 0 ? 'v-ft' : 'v-ftx');
          if (K.swatch) { var mark = K.swatch(doc, function (s) { s.rect(0, 3, 8, 2, cls); }); mark.setAttribute('aria-hidden', 'true'); item.appendChild(mark); }
          item.appendChild(el('span', null, (names[e.id] || e.id) + ' · ' + fmt(e.v) + (role === 'member' ? ' · dashed' : '')));
        });
      }
    }
    var said = el('p', 'xs rg-readout');
    said.setAttribute('role', 'status');
    var day = dayOf(cd.contest, cd.end);
    said.appendChild(el('span', 'hint', (day ? 'day ' + day + ' of the contest' + SEP : '') + 'now'));
    ends.forEach(function (e) { said.appendChild(doc.createTextNode(SEP)); said.appendChild(el('span', null, (names[e.id] || e.id) + ' ' + fmt(e.v))); });
    b.appendChild(said);
    return p;
  }
  function dayOf(c, tip) {
    var s = num(c && c.start_height);
    if (s == null || tip == null || tip < s) return null;
    return Math.floor((tip - s) * BLOCK_S / 86400) + 1;
  }
  /* Standings: by sectors led, then points, while a contest runs (Guilds ·
   * Members); with none, guilds by members, the one standing that is not a
   * contest, as the panel's sub-head. */
  function standingsCard(cd, gs, names, mine) {
    var by = cd ? R.gal.by : 'members';
    var p = card('Standings', { key: 'standings', hint: cd ? null : 'by members' });
    var hd = p.querySelector('.pnl-h');
    if (cd) {
      var seg = hd.appendChild(el('div', 'seg sm'));
      seg.setAttribute('role', 'radiogroup');
      seg.setAttribute('aria-label', 'Standings');
      [['guilds', 'Guilds', true], ['members', 'Members', false]].forEach(function (o) {
        var on = by === o[0];
        var b = seg.appendChild(btn(on ? 'on' : null, o[1]));
        b.setAttribute('role', 'radio');
        b.setAttribute('aria-checked', on ? 'true' : 'false');
        b.setAttribute('data-by', o[0]);
        b.tabIndex = on ? 0 : -1;
        if (o[2]) b.setAttribute('data-ctx', 'contest');
        b.addEventListener('click', function () { R.gal.by = o[0]; draw(); });
      });
    }
    var tb = p.appendChild(el('table', 'tbl'));
    var tr0 = tb.appendChild(el('thead')).appendChild(el('tr'));
    var heads = by === 'guilds' ? ['Rank', 'Guild', 'Sectors led', 'Points'] : ['Rank', 'Guild', 'Members'];
    heads.forEach(function (h) { tr0.appendChild(el('th', null, h)).setAttribute('scope', 'col'); });
    var tbody = tb.appendChild(el('tbody'));
    function guildCell(id) {
      var td = el('td');
      var a = td.appendChild(el('a', 'ref'));
      a.href = 'javascript:void(0)';
      a.textContent = names[id] || id;
      a.title = id;
      a.setAttribute('aria-label', (names[id] || id) + ' ' + id);
      a.addEventListener('click', function (e) { e.preventDefault(); nav('guild', id); });
      var pl = relPill(id, mine);
      if (pl) td.appendChild(pl);
      return td;
    }
    if (by === 'guilds') {
      cd.ranked.forEach(function (g) {
        var tr = tbody.appendChild(el('tr'));
        tr.setAttribute('data-guild', g.guild_id);
        tr.appendChild(el('td', 'num', g.rank));
        tr.appendChild(guildCell(g.guild_id));
        tr.appendChild(el('td', 'num', g.led.length ? g.led.length + SEP + g.led.join(', ') : '0'));
        tr.appendChild(el('td', 'num', fmt(g.points)));
      });
    } else {
      var rows = (gs.guilds || []).filter(function (g) { return g && g.guild_id && num(g.members) != null; })
        .sort(function (a, b) { return num(b.members) - num(a.members); }).slice(0, 25);
      var rank = 0, prev = null;
      rows.forEach(function (g, i) {
        if (num(g.members) !== prev) { rank = i + 1; prev = num(g.members); }
        var tr = tbody.appendChild(el('tr'));
        tr.setAttribute('data-guild', str(g.guild_id));
        tr.appendChild(el('td', 'num', rank));
        tr.appendChild(guildCell(str(g.guild_id)));
        tr.appendChild(el('td', 'num', fmt(g.members)));
      });
    }
    return p;
  }
  /* Sectors (contest part): each scoring sector's leader in words, then its
   * cells, one cell a hundred points, one mark per guild. */
  function sectorsCard(cd, names, mine) {
    var p = card('Sectors', { key: 'sectors' });
    p.setAttribute('data-ctx', 'contest');
    var b = p.appendChild(el('div', 'pnl-b'));
    var order = cd.ranked.map(function (g) { return g.guild_id; });
    cd.sectors.forEach(function (s) {
      var lead = cd.mx.leaders[s] || [];
      if (!lead.length) return;
      var row = b.appendChild(el('div', 'row rg-sector'));
      row.setAttribute('data-sector', s);
      var words = s + ' ' + lead.map(function (g) { return names[g] || g; }).join(', ') + ' ' + fmt(cd.mx.top[s]);
      var who = row.appendChild(el('span', 'who'));
      who.appendChild(el('span', 't', words));
      var cells = row.appendChild(el('span', 'chips rg-cells'));
      var said = [];
      order.forEach(function (g, gi) {
        var c = cd.mx.byGuild[g] && cd.mx.byGuild[g].cells[s];
        if (!c || !(c.points > 0)) return;
        said.push((names[g] || g) + ' ' + fmt(c.points));
        var role = relOf(g, mine);
        var K = window.PixelKit;
        for (var k = 0; k < Math.floor(c.points / 100); k++) {
          // One mark per guild: yours solid teal, the guild you serve teal inside a
          // line-teal edge, the leader red, others the text colour (V1, G1:6 note 3).
          var cell = K && K.swatch ? K.swatch(doc, function (s) {
            if (role === 'member') { s.rect(0, 0, 8, 8, 'v-fyl'); s.rect(1, 1, 6, 6, 'v-fy'); }
            else s.rect(0, 0, 8, 8, role === 'owner' ? 'v-fy' : gi === 0 ? 'v-ft' : 'v-ftx');
          }) : el('i', 'rg-cell');
          cell.setAttribute('class', (cell.getAttribute('class') || '') + ' rg-cell');
          cells.appendChild(cell);
        }
      });
      cells.setAttribute('role', 'img');
      cells.setAttribute('aria-label', 'Sector ' + s + ': ' + said.join(', ') + '. ' + (names[lead[0]] || lead[0]) + ' leads.');
    });
    b.appendChild(el('p', 'xs hint', 'cell = 100 points'));
    return p;
  }
  /* Guild tokens: the price of each guild token you hold or whose guild you
   * hold, and what yours are worth at it. */
  function tokensCard(banks, inv, names, mine) {
    var rows = (banks.banks || []).filter(function (bk) { return bk && bk.guild_id && num(bk.ratio) != null; });
    var held = {};
    ((inv && inv.assets) || []).forEach(function (a) { var m = /^uguild\.(\d+-\d+)$/.exec(str(a.denom)); if (m && num(a.amount)) held[m[1]] = num(a.amount) / 1e6; });
    rows = rows.filter(function (bk) { var id = str(bk.guild_id); return mine[id] || held[id]; });
    if (!rows.length) return null;
    var p = card('Guild tokens', { key: 'tokens' });
    var list = p.appendChild(el('div'));
    list.setAttribute('role', 'list');
    rows.forEach(function (bk) {
      var id = str(bk.guild_id);
      var r = list.appendChild(el('div', 'row'));
      r.setAttribute('role', 'listitem');
      r.setAttribute('data-guild', id);
      var who = r.appendChild(el('span', 'who'));
      who.appendChild(el('span', 't', str(names[id] || bk.name || id)));
      var w = [Number(bk.ratio).toFixed(2) + ' α per token'];
      if (held[id]) w.push('you hold ' + fmt(held[id]) + SEP + alpha(held[id] * Number(bk.ratio)));
      who.appendChild(el('span', 's2', w.join(SEP)));
      var a = r.appendChild(el('a', 'door'));
      a.href = 'javascript:void(0)';
      put(a, ['Open ', el('span', 'opn', '›')]);
      a.setAttribute('aria-label', 'Open ' + (names[id] || id));
      a.addEventListener('click', function (e) { e.preventDefault(); nav('guild', id); });
    });
    return p;
  }

  // ── Telemetry (moved here; the Terminal card in a frame) ────────────────
  /* The card's frame asks this window for what it reads, as a section deck's
   * frame asks Command (bridge.js); Command.route answers the deck's layout. */
  function answer(ev) {
    var f = R.frame;
    if (!f || !f.contentWindow || ev.source !== f.contentWindow) return;
    var m = ev.data;
    if (!m || typeof m !== 'object') return;
    var mine = String(location.origin || '');
    var to = mine === 'null' || !mine ? '*' : mine;
    var src = ev.source;
    if (m.structs === 'bridge' && m.kind === 'invoke') {
      var C = window.Command;
      var go = C && C.route ? function () { return C.route(String(m.cmd), m.args || {}); } : function () { return invoke(String(m.cmd), m.args || {}); };
      Promise.resolve().then(go).then(function (v) {
        try { src.postMessage({ structs: 'bridge', kind: 'result', id: m.id, ok: true, value: v === undefined ? null : v }, to); } catch (e) { /* gone */ }
      }, function (e) {
        try { src.postMessage({ structs: 'bridge', kind: 'result', id: m.id, ok: false, error: String((e && e.message) || e) }, to); } catch (x) { /* gone */ }
      });
    } else if (m.structs === 'bridge' && m.kind === 'listen' && window.StructsEvents) {
      var name = String(m.name);
      R.heard = R.heard || {};
      if (R.heard[name]) return;
      R.heard[name] = true;
      window.StructsEvents.listen(name, function (e) {
        if (!R.frame || !R.frame.contentWindow) return;
        try { R.frame.contentWindow.postMessage({ structs: 'bridge', kind: 'event', name: name, payload: e && e.payload }, to); } catch (x) { /* gone */ }
      });
    } else if (m.structs === 'command' && m.act === 'dossier') nav(m.kind || null, m.id);
  }
  function telemetryView(body) {
    if (doc.querySelector('.command-desktop')) {
      var tools = body.appendChild(el('section', 'lab-tools'));
      tools.setAttribute('aria-label', 'Lab tools');
      var heading = tools.appendChild(el('div', 'lab-heading'));
      heading.appendChild(el('h1', '', 'Lab'));
      heading.appendChild(el('p', '', 'Growth telemetry · Acquisition, Activation, Retention, Referral, Revenue'));
      var actions = tools.appendChild(el('div', 'lab-actions'));
      var error = tools.appendChild(el('p', 'warn')); error.setAttribute('role', 'alert'); error.hidden = true;
      var sound = actions.appendChild(el('button', 'btn', 'Sound editor')); sound.type = 'button';
      sound.addEventListener('click', function () {
        sound.disabled = true; error.hidden = true;
        invoke('open_terminal_card_new', { kind: 'sounds', params: {} }).then(function () { sound.disabled = false; }, function (e) { sound.disabled = false; error.hidden = false; error.textContent = 'Sound editor could not open. ' + str(e && e.message || e); });
      });
      (window.Command && window.Command.state.section === 'lab' ? [] : [['Signing diagnostics', 'lab', 'signing'], ['System health', 'lab', 'health'], ['Order & agent activity', 'lab', 'activity']]).forEach(function (x) {
        var b = actions.appendChild(el('button', 'btn', x[0])); b.type = 'button';
        b.addEventListener('click', function () { if (window.Command) window.Command.go(x[1], x[2]); });
      });
      var lookup = actions.appendChild(el('form', 'lab-lookup'));
      var label = lookup.appendChild(el('label', '', 'Object ID'));
      var input = label.appendChild(el('input')); input.placeholder = 'Player, Struct, guild…'; input.required = true;
      var submit = lookup.appendChild(el('button', 'btn', 'Inspect')); submit.type = 'submit';
      lookup.addEventListener('submit', function (e) { e.preventDefault(); var id = input.value.trim(); if (id) nav(null, id); });
    }

    if (!R.frame) {
      R.frame = el('iframe', 'cmd-deck rg-telemetry');
      R.frame.setAttribute('allowtransparency', 'true');
      R.frame.title = 'Growth telemetry — AARRR';
      var page = doc.documentElement.getAttribute('data-deck-page') || 'board.html';
      R.frame.src = page + '?view=terminal&host=command&ws=' + encodeURIComponent(TELEMETRY_WS) + (doc.querySelector('.command-desktop') ? '&skin=console' : '');
      window.addEventListener('message', answer);
    }
    body.appendChild(R.frame);
  }

  // ── Drawing ─────────────────────────────────────────────────────────────
  function draw() {
    var host = R.host;
    if (!host) return Promise.resolve(null);
    var gen = R.gen = (R.gen || 0) + 1;
    var keep = R.frame && R.frame.parentNode ? R.frame : null;
    if (keep) keep.parentNode.removeChild(keep);
    host.textContent = '';
    host.setAttribute('data-room', 'galaxy');
    host.setAttribute('data-tab', R.tab);
    var col = host.appendChild(el('div', 'col rg-body'));
    R.tk = col.appendChild(el('div', 'gld-tk'));
    R.tk.setAttribute('data-ticket-host', '');
    R.res = col.appendChild(el('div', 'gld-res'));
    var body = R.body = col.appendChild(el('div', 'col rg-cards'));
    chrome();
    if (R.tab === 'telemetry') { telemetryView(body); return Promise.resolve(true); }
    if (R.tab === 'diplomacy') return diplomacyView(body);
    return models().then(function () {
      if (gen !== R.gen) return null;
      paintBadge();
      if (R.tab === 'galaxy') return galaxyView(body);
      var gid = openGuild();
      host.setAttribute('data-open', gid || '');
      if (gid) return guildView(body, gid);
      yoursView(body);
      return true;
    });
  }
  // Command draws the room through this (command.js ROOMS `galaxy`, both of its sections).
  var native = {
    ready: function () { return Promise.resolve(!!GS()); },
    tabs: function () { return TABS.slice(); },
    render: function (host, tab) {
      var C = window.Command;
      var sec = C && C.state ? C.state.section : 'guild';
      R.host = host;
      R.tab = tabOf(tab, sec);
      return draw();
    },
    unmount: function (host) { if (host === R.host) { R.host = null; R.body = null; } },
  };
  (window.CommandRoom = window.CommandRoom || {}).galaxy = native;

  var N0 = window.StructsNeeds;
  if (N0 && N0.on) { try { N0.on(function () { if (R.host && R.tab === 'yours') { paintBadge(); if (!openGuild() && !(window.Ticket && window.Ticket.current)) draw(); } }); } catch (e) { /* no source */ } }
  if (window.StructsEvents && window.StructsEvents.listen) {
    window.StructsEvents.listen('contest-changed', function (e) {
      var p = e && e.payload;
      R.contest = p ? (p.running || null) : undefined;
      if (R.host && R.tab === 'galaxy') draw();
    });
  }
  if (GS() && GS().onReload) GS().onReload(function (ms) { R.models = ms; R.readAt = Date.now(); if (R.host && !(window.Ticket && window.Ticket.current)) draw(); });

  window.RoomGuilds = {
    TABS: TAB_KEYS,
    state: R,
    draw: draw,
    open: open,
    back: back,
    openGuild: openGuild,
    answer: answer,
    TELEMETRY_WS: TELEMETRY_WS,
  };
})();
