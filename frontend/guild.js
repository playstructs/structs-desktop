// Guild — Command's Guild section (DESIGN §2 "Power loss" / Offline members, §3a
// Needs-you rows 3 and 4, §5c Approve, §8 Members, §8a substation arithmetic, §8b
// "Approve carries the substation"; boards B11:1–4r; P4-G).
//
//   Requests  the join requests as `.ck` rows (Select all in the card header), one
//             Approve Ticket for every checked request (`Approve 2 · Saltglass,
//             Lumen · Dockside · 4-9 ⌘↵`), opened in the guild's Dossier pane while
//             main shows where they would draw (`Where Saltglass and Lumen draw`);
//             Needs you · Guild (North Ring's Feed, plain), the guild and its
//             substations (share against the cap).
//   Members   Show All · Offline · Officers, Group by ▾, Offline members (each its
//             Room ›; the shared cause once: `North Ring · 4-7 ›` + `share 1.5 kW ·
//             6 dark`), Guild activity.
//   Power     the substations and the guild's Feed rows; `Change amount ▸` opens the
//             Feed Ticket in main (power.js Power.feed, P4-P).
//   Ranks · Treasury   the Terminal deck (command.js: a native section may own only
//             some of its tabs).
//
// ── API ────────────────────────────────────────────────────────────────────
//   GuildSection.read()                 → Promise<model>
//   GuildSection.render(host, tab, {command}) · unmount(host)   (CommandNative.guild)
//   GuildSection.approve(requests, opts) the Approve Ticket: requests = [player ids]
//       (default: the checked rows), opts {substation, host, slot, pane:false}
//   GuildSection.where(requests, sub)   → the substations' share after approving
//   GuildSection.state                  the section's live state (tests read it)
//   Ticket.openers.approve              a Needs-you row's `Approve · Dockside ▸` lands here
//   r24 5G: GuildSection.yours · inbox · page · mint · fund · send (see "every guild
//   you hold" below); room-guilds.js draws the Guilds & Galaxy room from them.
//
// SOURCES (the app's commands; every field below is read when present):
//   terminal_guild_membership({guildId:null}) → {guild_id, me:{rank, can_answer},
//       requests:[{player_id, name, pfp, draw_mw, since, substation_id}], power, name?,
//       members?, online?, token?:{alpha_per_token}, treasury?:{alpha, holder}}
//   terminal_substations → {substations:[{id, name?, connection_count, share_mw,
//       uncapped_share_mw, connection_max_mw, usable_mw, capacity_mw, dark?, dark_need_mw?}]}
//   terminal_guild_members({guildId}) → {members:[{player_id, name, pfp, rank?,
//       online?, substation_id?, offline_since_ms?, planet_id?, officer?}]}
//   mcp_feed_lines({subject:{kind:'guild', id}}) (Guild activity), StructsNeeds (rows)
// WRITES (P4-R): mcp_ticket_preview / mcp_ticket_sign {act:'approve', args:{requests,
//   substation}} (one message per member, each carrying the substation); a removed
//   member is `guild_kick` (▲ under the result's ⋯).
//
// SECURITY. Names are other players' words: everything is built with
// textContent / setAttribute; nothing read reaches innerHTML.
(function () {
  'use strict';
  if (window.GuildSection) return;

  var doc = document;
  var NB = ' ';
  var SEP = NB + '· ';
  var OWN = { members: 1, requests: 1, power: 1 };
  var TABS = [['members', 'Members'], ['requests', 'Requests'], ['power', 'Power'], ['ranks', 'Ranks'], ['treasury', 'Treasury']];
  var ICON = 'img/sui/icon/';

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
  function num(v) { var n = Number(v); return isFinite(n) ? n : null; }
  function kw(mw) { var x = (num(mw) || 0) / 1e6; return (Math.round(x * 100) / 100).toString().replace(/^(\d+)$/, '$1.0'); }
  function kw1(mw) { return ((num(mw) || 0) / 1e6).toFixed(1); }
  function cur(u) { return el('span', 'cur', u); }
  function kwVal(mw) { return put(el('span', 'val'), [kw1(mw) + ' ', cur('kW')]); }
  function idSpan(id) { return el('span', 'id', str(id)); }
  function fmt(n) { var x = num(n); return x == null ? str(n) : Math.round(x).toLocaleString('en-US'); }
  function hhmm(ms) { if (!ms) return ''; var d = new Date(Number(ms)); return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); }
  function msOf(v) { if (v == null) return null; var n = num(v); if (n != null) return n; var t = Date.parse(v); return isFinite(t) ? t : null; }
  function age(ms) {
    var s = Math.max(0, Math.round((Date.now() - (ms || Date.now())) / 1000));
    return s < 5 ? 'now' : (s < 60 ? s + ' s' : Math.round(s / 60) + ' min');
  }
  function invoke(cmd, args) {
    var T = window.__TAURI__;
    if (!T || !T.core || typeof T.core.invoke !== 'function') return Promise.reject('no bridge');
    try { return Promise.resolve(T.core.invoke(cmd, args || {})); } catch (e) { return Promise.reject(e); }
  }
  function read0(cmd, args) { return invoke(cmd, args).then(function (v) { return v; }, function () { return null; }); }
  function Tk() { return window.Ticket || null; }
  function nav(kind, id) { var C = window.Command; if (C && C.openDossier) C.openDossier(kind, id); else invoke('mcp_dossier_window', { kind: kind, id: id }).catch(function () { return null; }); }
  function names(list) { return list.map(function (r) { return str(r.name || r.player_id); }); }
  function joinWords(a) { return a.length <= 2 ? a.join(', ') : a.slice(0, 2).join(', ') + ' + ' + (a.length - 2); }
  function portrait(pfp) {
    var lead = el('span', 'lead');
    if (pfp != null && window.StructsPfp && window.StructsPfp.fillPortrait) {
      var f = lead.appendChild(el('span', 'pfp'));
      window.StructsPfp.fillPortrait(f, pfp);
    } else {
      var im = lead.appendChild(el('img'));
      im.src = ICON + 'icon-players.png';
      im.alt = '';
    }
    return lead;
  }
  function ref(label, kind, id, cls) {
    var a = el('a', cls || 'ref');
    a.href = 'javascript:void(0)';
    put(a, label);
    a.addEventListener('click', function (e) { e.preventDefault(); nav(kind, id); });
    return a;
  }
  function door(words, fn) {
    var a = el('a', 'door');
    a.href = 'javascript:void(0)';
    put(a, [words + ' ', el('span', 'opn', '›')]);
    a.addEventListener('click', function (e) { e.preventDefault(); fn(); });
    return a;
  }

  var G = { model: null, host: null, tab: 'members', checked: null, show: 'all', group: 'none', approving: null, tk: null, res: null, body: null };

  // ── The model ───────────────────────────────────────────────────────────
  function subOf(s) {
    var cap = num(s.connection_max_mw) || 0;
    var usable = num(s.usable_mw) != null ? num(s.usable_mw) : (num(s.capacity_mw) || 0) * 0.9;
    return {
      id: str(s.id), name: str(s.name || ''), connections: num(s.connection_count) || 0,
      share_mw: num(s.share_mw) || 0, cap_mw: cap, usable_mw: usable, out_mw: num(s.out_mw) || 0,
      in_mw: num(s.capacity_mw) || 0, dark: num(s.dark), dark_need_mw: num(s.dark_need_mw),
    };
  }
  function read() {
    return read0('terminal_guild_membership', { guildId: null }).then(function (mb) {
      mb = mb || {};
      var gid = str(mb.guild_id);
      return Promise.all([
        read0('terminal_substations'),
        gid ? read0('terminal_guild_members', { guildId: gid }) : Promise.resolve(null),
        gid ? read0('mcp_feed_lines', { subject: { kind: 'guild', id: gid }, limit: 20 }) : Promise.resolve(null),
        gid ? read0('matrix_refs', { ids: [gid] }) : Promise.resolve(null),
      ]).then(function (r) {
        var subs = ((r[0] && r[0].substations) || []).filter(function (s) { return !s.guild_id || !gid || str(s.owner) === gid || s.guild_owned; }).map(subOf);
        var members = ((r[1] && r[1].members) || []).map(function (x) {
          return { player_id: str(x.player_id), name: str(x.name || x.player_id), pfp: x.pfp || null, rank: num(x.rank), online: x.online === false ? false : (x.online === true ? true : null),
            substation_id: x.substation_id ? str(x.substation_id) : null, offline_since_ms: msOf(x.offline_since_ms || x.offline_since), planet_id: x.planet_id ? str(x.planet_id) : null,
            officer: x.officer != null ? !!x.officer : (num(x.rank) != null && num(x.rank) <= 3) };
        });
        var refRow = r[3] && (Array.isArray(r[3]) ? r[3][0] : (r[3].refs ? r[3].refs[0] : r[3][gid]));
        var m = {
          guild_id: gid,
          name: str(mb.name || (refRow && refRow.title) || gid),
          me: mb.me || {},
          requests: (mb.requests || []).map(function (q) {
            return { player_id: str(q.player_id), name: str(q.name || q.player_id), pfp: q.pfp || null, draw_mw: num(q.draw_mw) || 0,
              since_ms: msOf(q.since), substation_id: q.substation_id ? str(q.substation_id) : '' };
          }),
          entry: str((mb.policy && (mb.policy.entry_substation || mb.policy.substation)) || ''),
          entry_rank: mb.policy && num(mb.policy.entry_rank) ? num(mb.policy.entry_rank) : null,   // Follow-up: the Rank field's default
          subs: subs,
          members: members,
          count: num(mb.members) != null ? num(mb.members) : (r[1] && num(r[1].count)) || members.length,
          online: num(mb.online),
          token: mb.token || null,
          treasury: mb.treasury || null,
          lines: (r[2] && Array.isArray(r[2].lines)) ? r[2].lines : [],
          read_at_ms: Date.now(),
        };
        if (m.online == null && members.some(function (x) { return x.online != null; })) m.online = members.filter(function (x) { return x.online !== false; }).length;
        G.model = m;
        if (!G.checked) G.checked = {};
        m.requests.forEach(function (q) { if (G.checked[q.player_id] == null) G.checked[q.player_id] = true; });
        return m;
      });
    });
  }
  function subName(s) { return s ? (s.name || 'Substation') : ''; }
  function subWords(s) { return [subName(s) + SEP, idSpan(s.id)]; }
  function needs() { var N = window.StructsNeeds; return N && N.rows ? N.rows() : []; }
  function guildNeeds() {
    var N = window.StructsNeeds;
    return needs().filter(function (r) { return N.section ? N.section(r) === 'guild' : r.section === 'guild'; });
  }
  function darkOf(s) {
    if (s.dark != null) return s.dark;
    var row = needs().filter(function (r) { return r.plan && r.plan.act === 'feed' && str((r.plan.args || {}).substation_id || (r.subject || {}).id) === s.id; })[0];
    if (!row) return 0;
    var m = /(\d+)\s+replicants?/.exec(str(row.reason));
    var named = str(row.reason).replace(/^.*?kW\s*·\s*/, '').replace(/\s+dark.*$/, '').split(/,|\+/).filter(function (x) { return x.trim() && !/replicant/.test(x); }).length;
    return named + (m ? Number(m[1]) : 0);
  }

  // ── §8a arithmetic: who draws where after an approve ────────────────────
  /* share = min((usable − out) ÷ connections, cap); n joiners add n connections. */
  function shareAfter(s, n) {
    var c = s.connections + n;
    if (!c) return s.cap_mw;
    var raw = (s.usable_mw - s.out_mw) / c;
    return s.cap_mw ? Math.min(raw, s.cap_mw) : raw;
  }
  function where(reqs, chosen) {
    var m = G.model;
    var list = reqs.map(function (id) { return m.requests.filter(function (q) { return q.player_id === id; })[0]; }).filter(Boolean);
    var need = list.reduce(function (t, q) { return Math.max(t, q.draw_mw); }, 0);
    return m.subs.map(function (s) {
      var after = shareAfter(s, list.length);
      var dn = s.dark_need_mw || 0;
      return { sub: s, from: s.share_mw, to: after, need: Math.max(need, dn), ok: after >= need && (!dn || after >= dn), dark: darkOf(s), chosen: chosen === s.id };
    });
  }
  /* Power from defaults to where joins land (the entry), and moves to the first
   * substation with room for every joiner (B11:2 note 2). */
  function defaultSub(reqs) {
    var m = G.model;
    var w = where(reqs, null);
    var entry = w.filter(function (x) { return x.sub.id === m.entry; })[0];
    if (entry && entry.ok) return entry.sub.id;
    var ok = w.filter(function (x) { return x.ok; })[0];
    return ok ? ok.sub.id : (entry ? entry.sub.id : (w[0] && w[0].sub.id));
  }
  function checkedIds() {
    var m = G.model;
    return m ? m.requests.filter(function (q) { return G.checked[q.player_id]; }).map(function (q) { return q.player_id; }) : [];
  }
  function approvePlanParts(reqs, subId, opts) {
    opts = opts || {};
    var m = G.model;
    var s = m.subs.filter(function (x) { return x.id === subId; })[0];
    var list = reqs.map(function (id) { return m.requests.filter(function (q) { return q.player_id === id; })[0]; }).filter(Boolean);
    if (opts.short) return ['Approve' + (list.length > 1 ? ' ' + list.length : '') + SEP + subName(s)];
    // Words only: a plan's phrases are copied for its accessible name.
    return [['Approve ' + list.length], [joinWords(names(list))], [subName(s) + SEP + (s ? s.id : '')]];
  }

  // ── The Approve Ticket (B11:2) ──────────────────────────────────────────
  function approve(reqs, opts) {
    opts = opts || {};
    var T = Tk();
    var m = G.model;
    if (!T || !T.chain || !m) return Promise.resolve(null);
    reqs = (reqs && reqs.length ? reqs : checkedIds()).filter(function (id) { return m.requests.some(function (q) { return q.player_id === id; }); });
    if (!reqs.length) return Promise.resolve(null);
    var S = { reqs: reqs, sub: opts.substation || defaultSub(reqs), rank: null };   // Follow-up: rank null = the entry rank (no rank message)
    G.approving = S;
    if (G.host && G.tab === 'requests') draw();
    var place = opts.host ? Promise.resolve({ host: opts.host, slot: opts.slot || opts.host, onOpen: opts.onOpen, onClose: opts.onClose,
      after: opts.onResult ? function (lineEl) { opts.onResult(lineEl); } : null }) : paneHost(opts);
    return place.then(function (P) {
      var list = function () { return S.reqs.map(function (id) { return m.requests.filter(function (q) { return q.player_id === id; })[0]; }).filter(Boolean); };
      return T.chain(P.host, {
        act: 'approve', key: 'cmd-enter',
        title: ['Approve ' + S.reqs.length],
        as: m.me && m.me.player_id ? { name: str(m.me.name || m.me.player_id), id: m.me.player_id } : null,
        slot: P.slot,
        onOpen: function () { if (P.onOpen) P.onOpen(); },
        onClose: function (why) {
          if (P.onClose) P.onClose(why);
          if (why !== 'result') { G.approving = null; if (G.host && G.tab === 'requests') draw(); }
        },
        focus: '.fld .pick',
        fields: function (box, t) {
          var f = box.appendChild(el('div', 'fld'));
          var lid = 'gld-pf-' + (++uid);
          var lab = f.appendChild(el('label', null, 'Power from'));
          lab.id = lid;
          var wrap = f.appendChild(el('span', 'arm-pk'));
          var pick = wrap.appendChild(btn('pick'));
          pick.setAttribute('aria-haspopup', 'menu');
          pick.setAttribute('data-gld', 'power-from');
          var warn = f.appendChild(el('span', 'xs warn'));
          warn.id = 'gld-pfw-' + uid;
          function paint() {
            var w = where(S.reqs, S.sub);
            var cur0 = w.filter(function (x) { return x.sub.id === S.sub; })[0];
            pick.textContent = '';
            var v = pick.appendChild(el('span'));
            v.id = 'gld-pfv-' + uid;
            if (cur0) put(v, subWords(cur0.sub).concat([SEP + 'share ', kwVal(cur0.to)]));
            pick.appendChild(doc.createTextNode(' ▾'));
            pick.setAttribute('aria-labelledby', lid + ' ' + v.id);
            // The entry substation, when the joins would not land there: why (B11:2 note 2).
            var entry = w.filter(function (x) { return x.sub.id === m.entry && x.sub.id !== S.sub; })[0];
            warn.textContent = '';
            if (entry && !entry.ok) {
              put(warn, subWords(entry.sub).concat([SEP + 'share ', put(el('span', 'val'), [kw(entry.from) + NB + '→' + NB + kw(entry.to) + ' ', cur('kW')])]));
              pick.setAttribute('aria-describedby', warn.id);
            } else pick.removeAttribute('aria-describedby');
          }
          paint();
          pick.addEventListener('click', function () {
            var A = window.Appliance;
            if (!A || !A.menu) return;
            A.menu(pick, where(S.reqs, S.sub).map(function (x) {
              return { parts: subWords(x.sub).concat([SEP + 'share ', put(el('span', 'val'), [kw(x.from) + NB + '→' + NB + kw(x.to) + ' ', cur('kW')])]), press: function () {
                S.sub = x.sub.id; paint(); t.update(); if (G.host && G.tab === 'requests') draw(); pick.focus();
              } };
            }), 'Power from');
          });
          // Follow-up: Rank (B11:2), once the app takes approve's rank. The entry
          // rank signs nothing more; another rank adds one rank message a member.
          if (m.entry_rank != null) rankField(box, t);
        },
        args: function () {
          var a = { guild_id: m.guild_id, requests: S.reqs.slice(), substation: S.sub };
          if (S.rank != null) a.rank = S.rank;   // Follow-up
          return a;
        },
        preview: function (a) {
          var w = where(S.reqs, S.sub).filter(function (x) { return x.sub.id === S.sub; })[0];
          var L = list();
          var eff = [];
          if (w) eff.push({ label: 'Effect', value: subWords(w.sub).concat([SEP + w.sub.connections + NB + '→' + NB + (w.sub.connections + L.length) + ' connections' + SEP + 'share ', kwVal(w.to)]) });
          var mem = [];
          L.forEach(function (q, i) { if (i) mem.push(SEP); mem.push(q.name + ' '); mem.push(kwVal(q.draw_mw)); });
          if (w) mem.push(SEP + (w.ok ? 'online' : 'dark'));
          eff.push({ label: 'Members', value: mem, warn: w && !w.ok });
          var signs = [{ msg: 'approve', count: L.length }];
          if (S.rank != null) signs.push({ msg: 'rank', count: L.length });   // Follow-up
          var plan = approvePlanParts(S.reqs, S.sub);
          if (S.rank != null) plan.push(['rank ' + S.rank]);
          var pv = { effect: eff, signs: signs, plan: plan, total: L.length * signs.length };
          return read0('mcp_ticket_preview', { act: 'approve', args: a }).then(function (p) {
            if (p && p.refusal) pv.refusal = p.refusal;
            if (p && Array.isArray(p.signs) && p.signs.length) pv.signs = p.signs;
            if (p && p.built_at_block) pv.built_at_block = p.built_at_block;
            // r24 A3/C4: who signs, as the app resolved it (Signs as; expect_signer at sign).
            ['signs_as', 'signs_as_list', 'none_held'].forEach(function (k) { if (p && p[k]) pv[k] = p[k]; });
            return pv;
          });
        },
        refusalSubject: function () { return 'Approve ' + joinWords(names(list())); },
        result: function (res, a) {
          var L = list();
          var s = m.subs.filter(function (x) { return x.id === a.substation; })[0];
          var more = [{ sep: true }];
          L.forEach(function (q) {
            more.push({ parts: ['Remove from guild' + SEP + q.name], dz: true, press: function () { kick(q, P.slot); } });
          });
          return { words: ['Approved ' + joinWords(names(L)) + ' on '].concat(subWords(s)), about: 'Approved ' + names(L).join(' and '), more: more.slice(1) };
        },
        onResult: function (lineEl) {
          G.approving = null;
          S.reqs.forEach(function (id) { delete G.checked[id]; });
          var s = m.subs.filter(function (x) { return x.id === S.sub; })[0];
          if (P.after) P.after(lineEl, s, S.reqs.length);
          reload();
        },
      }).then(function (t) { if (t && t.root) t.root.setAttribute('data-approve', S.reqs.join(',')); return t; });
    });
  }
  /* r24 C4: Approve on a guild this section does not show (a Needs-you row
   * for a guild one of your founders answers for). The app's preview draws
   * the plan, the Effect on that guild's substation and Signs as; args.guild
   * makes it sign as that guild's answerer, and the Ticket holds it to the
   * signer it showed (expect_signer). */
  function approveFor(gid, ids, a, o) {
    var T = Tk();
    if (!T || !T.chain || !ids.length) return Promise.resolve(null);
    o = o || {};
    var host = o.host || (T.float ? T.float() : null);
    if (!host) return Promise.resolve(null);
    var sub = str(a.substation_id || a.substation);
    return T.chain(host, {
      act: 'approve', key: 'cmd-enter',
      title: ['Approve ' + ids.length],
      slot: o.slot || host,
      onOpen: function () { if (o.onOpen) o.onOpen(); },
      onClose: function (why) { if (o.onClose) o.onClose(why); },
      args: function () {
        var x = { guild: gid, guild_id: gid, requests: ids.slice() };
        if (sub) x.substation = sub;
        return x;
      },
    });
  }
  /* Follow-up: the Approve Ticket's Rank pick: the entry rank (default) and
   * the ranks the guild's members hold now. Ranks carry numbers only; the
   * app keeps no rank names. */
  function rankField(box, t) {
    var m = G.model, S = G.approving;
    if (!m || !S) return;
    var f = box.appendChild(el('div', 'fld'));
    var lid = 'gld-rk-' + (++uid);
    f.appendChild(el('label', null, 'Rank')).id = lid;
    var wrap = f.appendChild(el('span', 'arm-pk'));
    var pick = wrap.appendChild(btn('pick'));
    pick.setAttribute('aria-haspopup', 'menu');
    pick.setAttribute('data-gld', 'rank');
    var words = function (r) { return r == null ? 'Entry' + SEP + 'rank ' + m.entry_rank : 'rank ' + r; };
    function paint() {
      pick.textContent = '';
      var v = pick.appendChild(el('span', null, words(S.rank)));
      v.id = 'gld-rkv-' + uid;
      pick.appendChild(doc.createTextNode(' ▾'));
      pick.setAttribute('aria-labelledby', lid + ' ' + v.id);
    }
    paint();
    pick.addEventListener('click', function () {
      var A = window.Appliance;
      if (!A || !A.menu) return;
      var held = {};
      m.members.forEach(function (x) { if (x.rank != null && x.rank !== m.entry_rank) held[x.rank] = true; });
      var opts = [null].concat(Object.keys(held).map(Number).sort(function (a, b) { return a - b; }));
      A.menu(pick, opts.map(function (r) {
        return { parts: [words(r)], press: function () { S.rank = r; paint(); t.update(); pick.focus(); } };
      }), 'Rank');
    });
  }
  var uid = 0;
  /* ▲ Remove from guild (a removed person waits under the result's ⋯). */
  function kick(q, slot) {
    var T = Tk();
    if (!T || !T.signAct) return;
    slot = typeof slot === 'function' ? slot() : slot;
    T.signAct('guild_kick', { player: q.player_id }).then(function (res) {
      T.chainLine(slot, res, { words: ['Removed ' + q.name + ' from guild'] });
      reload();
    }, function (e) {
      T.chainRefusal(slot, { act: 'guild_kick', words: 'Remove ' + q.name + ' not sent' + SEP + str((e && e.message) || e).replace(/^Error:\s*/, '') });
    });
  }
  /* The guild's Dossier pane hosts the Approve Ticket (Approve is a Guild verb):
   * header and vitals stay, the tabs and bar step aside until it closes. */
  function paneHost() {
    var Cm = window.Command;
    var pane = doc.getElementById('dossier-pane');
    var gid = G.model.guild_id;
    if (!Cm || !Cm.openDossier || !pane || !gid) return Promise.resolve(local());
    Cm.openDossier('guild', gid);
    return new Promise(function (res) {
      var t0 = Date.now();
      (function wait() {
        var v = pane.getAttribute('data-dossier') === 'ready' && pane.querySelector('.dos-v');
        if (v || Date.now() - t0 > 4000) { res(v ? inPane(pane) : local()); return; }
        setTimeout(wait, 30);
      })();
    });
    function local() { return { host: G.tk, slot: G.res, onOpen: hideBody, onClose: showBody, after: function () { showBody(); } }; }
  }
  function hideBody() { if (G.body) G.body.classList.add('hidden'); }
  function showBody() { if (G.body) G.body.classList.remove('hidden'); }
  function inPane(pane) {
    var keep = function (c) { return c.classList.contains('pnl-h') || c.classList.contains('dos-h') || c.classList.contains('dos-v'); };
    var covered = [].slice.call(pane.children).filter(function (c) { return !keep(c); });
    var box = pane.appendChild(el('div', 'pnl-b tk-host'));
    var slot = el('div', 'tk-res');
    function underVitals() {
      var v = pane.querySelector('.dos-v');
      if (v && v.parentNode) v.parentNode.insertBefore(slot, v.nextSibling); else pane.appendChild(slot);
      return slot;
    }
    return {
      host: box,
      slot: function () { covered.forEach(function (c) { c.classList.remove('hidden'); }); return underVitals(); },
      onOpen: function () { covered.forEach(function (c) { c.classList.add('hidden'); }); },
      onClose: function (why) {
        if (box.parentNode) box.parentNode.removeChild(box);
        if (why !== 'result') covered.forEach(function (c) { c.classList.remove('hidden'); });
      },
      after: function (lineEl, s, n) {
        // What landed is drawn: the Dossier re-reads, the line stays under the vitals
        // with the substation that took them (B11:2r).
        var D = window.Dossier;
        var below = el('p', 'xs gld-took');
        if (s) put(below, subWords(s).concat([SEP + (s.connections + n) + ' connections' + SEP + 'share ', kwVal(shareAfter(s, n))]));
        var go = D && D.render ? D.render(pane, 'guild', G.model.guild_id, Object.assign({}, pane._dosOpts || {}, { tab: null })) : null;
        Promise.resolve(go).then(function () {
          underVitals();
          if (lineEl && lineEl.parentNode !== slot) slot.appendChild(lineEl);
          if (s) slot.appendChild(below);
          if (lineEl && lineEl.focus) lineEl.focus();
        });
      },
    };
  }
  (function register() {
    var T = Tk();
    if (!T || !T.openers || T.openers.approve) return;
    // A Needs-you row's `Approve · Dockside ▸` (needs_you.rs: {guild_id, player_ids,
    // substation_id}) opens the one Approve Ticket.
    T.openers.approve = function (plan, how, o) {
      var a = (plan && plan.args) || {};
      var ids = (a.player_ids || a.requests || (a.player_id ? [a.player_id] : [])).map(str);
      var gid = str(a.guild || a.guild_id);   // r24 C4: whose Approve this is
      var go = function (m) {
        // A guild other than this section's (a founder's): its own Ticket.
        if (gid && (!m || m.guild_id !== gid)) return approveFor(gid, ids, a, o);
        return approve(ids, { substation: a.substation_id || a.substation || null, host: o && o.host, slot: o && o.slot, onOpen: o && o.onOpen, onClose: o && o.onClose });
      };
      return G.model ? go(G.model) : read().then(go, function () { return go(null); });
    };
  })();

  // ── Drawing ─────────────────────────────────────────────────────────────
  function card(title, opts) {
    opts = opts || {};
    var p = el('section', 'pnl' + (opts.cls ? ' ' + opts.cls : ''));
    p.setAttribute('data-card', opts.key || '');
    var hd = p.appendChild(el('div', 'pnl-h'));
    if (opts.lead) hd.appendChild(opts.lead);
    var h2 = put(hd.appendChild(el('h2', 't')), Array.isArray(title) ? title : [title]);
    p.setAttribute('aria-label', h2.textContent);
    put(hd.appendChild(el('span', 'xs hint')), opts.hint || age(G.model && G.model.read_at_ms));
    hd.appendChild(el('span', 'grow'));
    return p;
  }
  function checkbox(on, label, fn) {
    var b = btn('ck');
    b.setAttribute('role', 'checkbox');
    b.setAttribute('aria-checked', on === 'mixed' ? 'mixed' : (on ? 'true' : 'false'));
    b.setAttribute('aria-label', label);
    b.addEventListener('click', fn);
    b.addEventListener('keydown', function (e) { if (e.key === ' ') { e.preventDefault(); fn(); } });
    return b;
  }
  function requestsCard(m) {
    var many = m.requests.length > 1;
    var ids = checkedIds();
    var all = ids.length === m.requests.length ? true : (ids.length ? 'mixed' : false);
    var head = many ? checkbox(all, 'Select all, ' + m.requests.length, function () {
      var to = all !== true;
      m.requests.forEach(function (q) { G.checked[q.player_id] = to; });
      draw();
      focusSel('[data-gld="all"]');
    }) : null;
    if (head) head.setAttribute('data-gld', 'all');
    var p = card(many ? 'Requests' + SEP + m.requests.length : 'Requests', { key: 'requests', lead: head });
    var list = p.appendChild(el('div'));
    list.setAttribute('role', 'list');
    list.setAttribute('aria-label', 'Requests');
    var approving = G.approving;
    m.requests.forEach(function (q, i) {
      var on = !!G.checked[q.player_id];
      var r = list.appendChild(el('div', 'row' + (on && (many || i === 0) ? ' sel' : '') + (many ? '' : ' wrap')));
      r.setAttribute('role', 'listitem');
      r.setAttribute('data-request', q.player_id);
      if (many) {
        var ck = r.appendChild(checkbox(on, 'Select ' + q.name, function () { G.checked[q.player_id] = !G.checked[q.player_id]; draw(); focusSel('[data-request="' + q.player_id + '"] .ck'); }));
        ck.setAttribute('data-gld', 'select');
      }
      r.appendChild(portrait(q.pfp));
      var who = r.appendChild(el('span', 'who'));
      who.appendChild(ref([q.name + SEP, idSpan(q.player_id)], 'player', q.player_id, 't'));
      put(who.appendChild(el('span', 's2')), ['asks to join' + SEP + hhmm(q.since_ms) + SEP + 'needs ', kwVal(q.draw_mw)]);
      if (!many) {
        var pg = r.appendChild(el('span', 'pg'));
        if (!approving) pg.appendChild(approveButton([q.player_id], true));
        pg.appendChild(moreFor(q));
      }
    });
    if (many && !approving && ids.length) {
      var bs = p.appendChild(el('div', 'pnl-b'));
      var row = bs.appendChild(el('div', 'btns'));
      row.appendChild(approveButton(ids, true));
      var N = guildNeeds().filter(function (x) { return x.plan && x.plan.act === 'approve'; })[0];
      if (N) put(bs.appendChild(el('p', 'xs hint')), [str(N.title).replace(/\s*·\s*\d+ ask to join$/, '') + SEP + str(N.reason)]);
    }
    return p;
  }
  /* `Approve · Dockside ▸` (one) · `Approve 2 · Dockside ▸`: Enter opens the Ticket,
   * ⇧↵ the first one's Dossier. */
  function approveButton(ids, filled) {
    var b = btn('btn' + (filled ? ' pri' : ''));
    put(b, approvePlanParts(ids, defaultSub(ids), { short: true }).concat([' ', el('span', 'opn', '▸')]));
    b.setAttribute('data-gld', 'approve');
    b.setAttribute('aria-label', approvePlanParts(ids, defaultSub(ids), { short: true })[0].replace(/ · /g, ', ') + '. Opens Ticket.');
    b.addEventListener('click', function () { approve(ids); });
    b.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && e.shiftKey) { e.preventDefault(); e.stopPropagation(); nav('player', ids[0]); }
    });
    return b;
  }
  function moreFor(q) {
    var wrap = el('span', 'arm-pk');
    var b = wrap.appendChild(btn('door more', '⋯'));
    b.setAttribute('aria-haspopup', 'menu');
    b.setAttribute('aria-expanded', 'false');
    b.setAttribute('aria-label', q.name + ', more');
    b.addEventListener('click', function () {
      var A = window.Appliance;
      if (!A || !A.menu) return;
      A.menu(b, [
        { parts: ['Dossier'], press: function () { nav('player', q.player_id); } },
        { parts: ['Message'], press: function () { invoke('matrix_open', { subject: q.player_id, draft: null }).catch(function () { return null; }); } },
      ], q.name);
    });
    return wrap;
  }
  function whereCard(m) {
    var S = G.approving;
    var list = S.reqs.map(function (id) { return m.requests.filter(function (q) { return q.player_id === id; })[0]; }).filter(Boolean);
    var title = 'Where ' + names(list).join(' and ') + ' draw';
    var cap = m.subs.reduce(function (t, s) { return Math.max(t, s.cap_mw); }, 0);
    var p = card(title, { key: 'where', hint: ['share of cap ' + kw1(cap) + ' ', cur('kW'), SEP + 'now'] });
    var box = p.appendChild(el('div'));
    where(S.reqs, S.sub).forEach(function (x) {
      var r = box.appendChild(el('div', 'row wrap' + (x.chosen ? ' sel' : (x.ok ? '' : ' warn'))));
      r.setAttribute('data-where', x.sub.id);
      var lead = r.appendChild(el('span', 'lead'));
      var im = lead.appendChild(el('img'));
      im.src = ICON + 'icon-energy.png';
      im.alt = '';
      var who = r.appendChild(el('span', 'who'));
      who.appendChild(ref(subWords(x.sub), 'substation', x.sub.id, 't'));
      var need = list.map(function (q, i) { return (i ? q.name + ' ' : q.name + ' needs ') + kw1(q.draw_mw) + ' kW'; }).join(SEP);
      who.appendChild(el('span', 's2', x.sub.connections + NB + '→' + NB + (x.sub.connections + list.length) + ' connections' + SEP + need));
      var mt = r.appendChild(el('div', 'meter grow'));
      var lab = mt.appendChild(el('div', 'lab'));
      var atCap = x.sub.cap_mw && x.to >= x.sub.cap_mw - 1;
      if (atCap) put(lab.appendChild(el('span')), ['share ', put(el('span', 'val'), [kw1(x.to)]), ' kW' + SEP + 'at cap']);
      else lab.appendChild(el('span', null, 'share ' + kw(x.from) + NB + '→' + NB + kw(x.to) + ' kW'));
      lab.appendChild(el('span', x.ok ? null : 'warn', x.ok ? 'above ' + (list.length > 1 ? 'both' : 'the') + ' need' + (list.length > 1 ? 's' : '') : 'need ' + kw1(x.need) + ' kW' + (x.dark ? SEP + x.dark + ' dark' : '')));
      var bar = mt.appendChild(el('div', 'bar'));
      var i = bar.appendChild(el('i', x.ok ? null : 'w'));
      i.style.width = Math.round(Math.min(1, x.to / (x.sub.cap_mw || x.to || 1)) * 100) + '%';
      var tk = bar.appendChild(el('b'));
      tk.style.left = Math.round(Math.min(1, x.need / (x.sub.cap_mw || 1)) * 100) + '%';
      bar.setAttribute('role', 'img');
      bar.setAttribute('aria-label', lab.textContent.replace(/[\s ]+/g, ' '));
    });
    return p;
  }
  function needsCard(m, filter) {
    var rows = guildNeeds().filter(filter || function (r) { return !(r.plan && r.plan.act === 'approve'); });
    if (!rows.length) return null;
    var p = card('Needs you' + SEP + 'Guild' + SEP + rows.length, { key: 'needs' });
    var list = p.appendChild(el('div'));
    list.setAttribute('role', 'list');
    var FL = window.FeedLine;
    rows.forEach(function (row) {
      var r2 = Object.assign({}, row);
      if (row.since_ms && !/since \d\d:\d\d/.test(str(row.reason))) r2.reason = str(row.reason) + SEP + 'since ' + hhmm(row.since_ms);
      var n = FL && FL.need ? FL.need(r2, { from: 'guild', selected: false, onPlan: function (x) { press(x, 'click'); } }) : el('div', 'row', row.title);
      n.classList.add('warn');
      var pg = n.querySelector('.pg');
      if (pg && row.plan && row.plan.act === 'feed') {
        // ▾ the Feed's choices: Change amount ▸ opens its Ticket in main (B11:3, B11:4).
        var alt = btn('lb', '▾');
        alt.setAttribute('aria-haspopup', 'menu');
        alt.setAttribute('aria-expanded', 'false');
        alt.setAttribute('aria-label', str(row.title).split(SEP)[0] + ', alternatives');
        alt.setAttribute('data-gld', 'feed-alts');
        alt.addEventListener('click', function () {
          var A = window.Appliance;
          if (A && A.menu) A.menu(alt, [{ parts: ['Change amount'], opens: true, press: function () { changeAmount(row); } }], str(row.title) + ', alternatives');
        });
        pg.insertBefore(alt, pg.lastChild);
      }
      list.appendChild(n);
    });
    return p;
  }
  function press(row, how) {
    var N = window.StructsNeeds;
    if (N && N.press) N.press(row, { how: how || 'click', host: G.tk, slot: G.res, from: 'guild', onOpen: hideBody, onClose: showBody });
  }
  /* ⋯ Change amount ▸: the Feed Ticket in main, on what the row's plan signs (B11:4). */
  function changeAmount(row) {
    var P = window.Power;
    var a = (row.plan && row.plan.args) || {};
    var sub = str(a.substation_id || a.substation || (row.subject && row.subject.id));
    if (G.tab !== 'power') { G.pendingFeed = row; var Cm = window.Command; if (Cm && Cm.go) { Cm.go('guild', 'power'); return; } }
    if (!P || !P.feed) return;
    P.feed({ substation: sub }, { host: G.tk, slot: G.res, births: true, onOpen: hideBody, onClose: showBody, onResult: function () { showBody(); reload(); } });
  }
  function guildCard(m) {
    var p = card([m.name + SEP, idSpan(m.guild_id)], { key: 'guild' });
    var kv = p.appendChild(el('div', 'pnl-b')).appendChild(el('dl', 'kv'));
    function row(k, v) { kv.appendChild(el('dt', null, k)); put(kv.appendChild(el('dd')), v); }
    row('Members', fmt(m.count) + (m.online != null ? SEP + fmt(m.online) + ' online' : ''));
    var inMw = m.subs.reduce(function (t, s) { return t + s.in_mw; }, 0);
    if (m.subs.length) row('Power', [put(el('span', 'val'), [fmt(inMw / 1e6) + ' ', cur('kW')]), ' in' + SEP + m.subs.length + ' substation' + (m.subs.length === 1 ? '' : 's')]);
    if (m.token && m.token.alpha_per_token != null) row('Token', (Number(m.token.alpha_per_token)).toFixed(2) + ' α per token');
    row('Requests', String(m.requests.length));
    if (m.treasury && m.treasury.alpha != null) row('Treasury', [put(el('span', 'val'), [fmt(m.treasury.alpha) + ' ', cur('α')])].concat(m.treasury.holder ? [SEP + str(m.treasury.holder) + ' holds the right'] : []));
    if (m.me && m.me.rank != null) row('You', (m.me.owner ? 'owner' : (num(m.me.rank) <= 3 ? 'officer' : 'member')) + SEP + 'rank ' + m.me.rank);
    return p;
  }
  function subsCard(m) {
    var p = card('Substations', { key: 'subs' });
    var b = p.appendChild(el('div', 'pnl-b'));
    m.subs.forEach(function (s) {
      var d = darkOf(s);
      var mt = b.appendChild(el('div', 'meter'));
      mt.setAttribute('data-sub', s.id);
      var lab = mt.appendChild(el('div', 'lab'));
      put(lab.appendChild(el('span')), subWords(s));
      var atCap = s.cap_mw && s.share_mw >= s.cap_mw - 1;
      lab.appendChild(el('span', d ? 'warn' : null, 'share ' + kw1(s.share_mw) + ' kW' + (atCap ? SEP + 'at cap' : SEP + 'cap ' + kw1(s.cap_mw) + ' kW') + (d ? SEP + d + ' dark' : '')));
      var bar = mt.appendChild(el('div', 'bar'));
      var i = bar.appendChild(el('i', d ? 'w' : null));
      i.style.width = Math.round(Math.min(1, s.share_mw / (s.cap_mw || s.share_mw || 1)) * 100) + '%';
      var tk = bar.appendChild(el('b'));
      tk.style.left = '100%';
      bar.setAttribute('role', 'img');
      bar.setAttribute('aria-label', lab.textContent.replace(/[\s ]+/g, ' '));
    });
    return p;
  }
  function membersView(m) {
    var frag = doc.createDocumentFragment();
    var off = m.members.filter(function (x) { return x.online === false; });
    var officers = m.members.filter(function (x) { return x.officer; });
    var rx = frag.appendChild(el('div', 'rowx'));
    var sid = 'gld-show-' + (++uid);
    rx.appendChild(el('span', 'lbl-s hint', 'Show')).id = sid;
    var seg = rx.appendChild(el('div', 'seg'));
    seg.setAttribute('role', 'radiogroup');
    seg.setAttribute('aria-labelledby', sid);
    [['all', 'All ' + fmt(m.count)], ['offline', 'Offline ' + off.length], ['officers', 'Officers ' + officers.length]].forEach(function (o) {
      var on = G.show === o[0];
      var b = seg.appendChild(btn(on ? 'on' : null, o[1]));
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', on ? 'true' : 'false');
      b.setAttribute('data-show', o[0]);
      b.tabIndex = on ? 0 : -1;
      b.addEventListener('click', function () { G.show = o[0]; draw(); focusSel('[data-show="' + o[0] + '"]'); });
    });
    seg.addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      e.preventDefault();
      var keys = ['all', 'offline', 'officers'];
      var i = keys.indexOf(G.show);
      G.show = keys[(i + (e.key === 'ArrowRight' ? 1 : -1) + keys.length) % keys.length];
      draw();
      focusSel('[data-show="' + G.show + '"]');
    });
    rx.appendChild(el('span', 'grow'));
    var gw = rx.appendChild(el('span', 'arm-pk'));
    var gp = gw.appendChild(btn('pick'));
    var GW = { none: 'None', substation: 'Substation', rank: 'Rank' };
    put(gp, ['Group by: ' + GW[G.group] + ' ', el('span', 'opn', '▾')]);
    gp.setAttribute('aria-haspopup', 'menu');
    gp.setAttribute('data-gld', 'group');
    gp.addEventListener('click', function () {
      var A = window.Appliance;
      if (!A || !A.menu) return;
      A.menu(gp, Object.keys(GW).map(function (k) { return { parts: [GW[k]], press: function () { G.group = k; draw(); focusSel('[data-gld="group"]'); } }; }), 'Group by');
    });

    var rows = G.show === 'offline' ? off : (G.show === 'officers' ? officers : m.members);
    var title = G.show === 'offline' ? 'Offline members' : (G.show === 'officers' ? 'Officers' : 'Members');
    var p = frag.appendChild(card(title, { key: 'members', cls: G.show === 'offline' && rows.length ? 'warn' : null }));
    var list = p.appendChild(el('div'));
    list.setAttribute('role', 'list');
    list.setAttribute('aria-label', title);
    var groups = [[null, rows]];
    if (G.group === 'substation') groups = groupBy(rows, function (x) { return x.substation_id || ''; }, function (k) { var s = m.subs.filter(function (y) { return y.id === k; })[0]; return s ? subName(s) + ' · ' + s.id : '—'; });
    if (G.group === 'rank') groups = groupBy(rows, function (x) { return x.rank != null ? String(x.rank) : ''; }, function (k) { return k ? 'rank ' + k : '—'; });
    groups.forEach(function (g) {
      if (g[0] != null) list.appendChild(el('h3', 'lbl-s hint', g[0]));
      g[1].forEach(function (x) { list.appendChild(memberRow(m, x)); });
    });
    // The shared cause, stated once (B11:3 note 2): every offline member on one substation.
    if (G.show === 'offline' && off.length) {
      var at = off[0].substation_id;
      var same = at && off.every(function (x) { return x.substation_id === at; });
      var s = same ? m.subs.filter(function (y) { return y.id === at; })[0] : null;
      if (s) {
        var r = list.appendChild(el('div', 'row warn'));
        r.setAttribute('data-gld', 'cause');
        r.appendChild(el('span', 'who')).appendChild(el('span', 't', off.length === 2 ? 'Both on' : 'All ' + off.length + ' on'));
        var ch = r.appendChild(el('span', 'chips'));
        ch.appendChild(door(subName(s) + ' · ' + s.id, function () { nav('substation', s.id); }));
        var d = darkOf(s);
        put(ch.appendChild(el('span', 'pill warn')), ['share ' + kw1(s.share_mw) + ' ', cur('kW')].concat(d ? [SEP + d + ' dark'] : []));
      }
    }
    var act = frag.appendChild(card('Guild activity', { key: 'activity' }));
    var FL = window.FeedLine;
    if (m.lines.length && FL && FL.list) act.appendChild(el('div', 'pnl-b')).appendChild(FL.list(m.lines, { doc: doc, nav: nav, label: 'Guild activity' }));
    return frag;
  }
  function groupBy(rows, keyOf, word) {
    var order = [], by = {};
    rows.forEach(function (x) { var k = keyOf(x); if (!by[k]) { by[k] = []; order.push(k); } by[k].push(x); });
    return order.map(function (k) { return [word(k), by[k]]; });
  }
  function memberRow(m, x) {
    var off = x.online === false;
    var r = el('div', 'row' + (off ? ' warn' : ''));
    r.setAttribute('role', 'listitem');
    r.setAttribute('data-member', x.player_id);
    r.appendChild(portrait(x.pfp));
    var who = r.appendChild(el('span', 'who'));
    who.appendChild(ref([x.name + SEP, idSpan(x.player_id)], 'player', x.player_id, 't'));
    var s2 = [];
    if (x.rank != null) s2.push('rank ' + x.rank);
    var s = x.substation_id ? m.subs.filter(function (y) { return y.id === x.substation_id; })[0] : null;
    if (s) s2.push(subWords(s));
    if (x.planet_id) s2.push(['planet ', idSpan(x.planet_id)]);
    if (off) s2.push('offline' + (x.offline_since_ms ? ' since ' + hhmm(x.offline_since_ms) : ''));
    var sp = who.appendChild(el('span', 's2'));
    s2.forEach(function (p, i) { if (i) sp.appendChild(doc.createTextNode(SEP)); put(sp, p); });
    var ch = r.appendChild(el('span', 'chips'));
    if (off) ch.appendChild(el('span', 'pill warn', 'Offline'));
    ch.appendChild(door('Room', function () { invoke('matrix_open', { subject: x.player_id, draft: null }).catch(function () { return null; }); }));
    return r;
  }
  function focusSel(sel) { var n = G.host && G.host.querySelector(sel); if (n) n.focus(); }

  function draw() {
    var m = G.model, b = G.body;
    if (!G.host || !m || !b) return;
    b.textContent = '';
    G.host.setAttribute('data-tab', G.tab);
    if (G.tab === 'requests') {
      if (m.requests.length) b.appendChild(requestsCard(m));
      if (G.approving) b.appendChild(whereCard(m));
      else {
        var n = needsCard(m);
        if (n) b.appendChild(n);
        var g2 = b.appendChild(el('div', 'grid2'));
        g2.appendChild(guildCard(m));
        g2.appendChild(subsCard(m));
      }
    } else if (G.tab === 'members') {
      b.appendChild(membersView(m));
    } else if (G.tab === 'power') {
      var nf = needsCard(m, function (r) { return r.plan && r.plan.act === 'feed'; });
      if (nf) b.appendChild(nf);
      b.appendChild(subsCard(m));
    }
    paintTabBadge();
  }
  /* Requests' tab badge counts its list's rows (§3a Badges). */
  function paintTabBadge() {
    var t = doc.querySelector('#cmd-tabs [data-tab="requests"]');
    if (!t || !G.model) return;
    var old = t.querySelector('.badge');
    if (old) t.removeChild(old);
    var n = G.model.requests.length;
    if (n) {
      var bd = t.appendChild(el('span', 'badge', n));
      bd.setAttribute('aria-hidden', 'true');
      t.setAttribute('aria-label', 'Requests, ' + n + ' waiting');
    } else t.removeAttribute('aria-label');
  }
  function reload() { return read().then(function () { draw(); }); }
  function render(host, tab, opts) {
    G.host = host;
    G.opts = opts || {};
    G.tab = OWN[tab] ? tab : 'members';
    host.textContent = '';
    var col = host.appendChild(el('div', 'col gld-body'));
    G.tk = col.appendChild(el('div', 'gld-tk'));
    G.tk.setAttribute('data-ticket-host', '');
    G.res = col.appendChild(el('div', 'gld-res'));
    G.body = col.appendChild(el('div', 'col gld-cards'));
    return (G.model ? Promise.resolve(G.model) : read()).then(function () {
      draw();
      if (G.tab === 'power' && G.pendingFeed) { var r = G.pendingFeed; G.pendingFeed = null; changeAmount(r); }
    });
  }

  // ── r24 5G · every guild you hold (G1; MODEL §4, CANON "Accounts stay out
  // of the way") ──────────────────────────────────────────────────────────
  // The room (room-guilds.js) draws Your guilds from these models and opens
  // an owned guild on its page (G1:2): treasury, people and power, with Mint ▸
  // (C2), Send ▸ (C1, send.js) and Fund ▸ (C3). A model names no account:
  // who signs is the Ticket's Signs as (the app's preview, signer_for).
  //
  //   GuildSection.yours()           → Promise<[guild model]>: the guild the primary
  //                                    serves in first, then each guild an identity of
  //                                    yours owns (mcp_held_guilds), in that order
  //   GuildSection.inbox(models)     → [{row, guild, name, who, words}] one request per
  //                                    person across every guild (Needs you's rows)
  //   GuildSection.page(host, gid, o) the owned guild's page (G1:2)
  //   GuildSection.mint(gid, o)      the Mint Ticket (G1:4): act 'mint' {guild, alpha, tokens}
  //   GuildSection.fund(gid, o)      the Fund Ticket (G1:5): act 'fund' {guild, from, alpha}
  //   GuildSection.send(gid, o)      Send ▸: send.js's Send.open, From the treasury
  var RIGHTS = ['Treasury', 'Mint', 'Infuse', 'Admit', 'Grant'];
  var BIT_RIGHT = { 'token transfer': 'Treasury', 'token mint': 'Mint', 'token infuse': 'Infuse', 'membership': 'Admit', 'admin': 'Grant' };
  function rightsOf(labels) {
    var have = {};
    (labels || []).forEach(function (l) { var r = BIT_RIGHT[str(l)]; if (r) have[r] = true; });
    return RIGHTS.filter(function (r) { return have[r]; });
  }
  function alphaOf(ualpha) { var x = num(ualpha); return x == null ? null : x / 1e6; }
  function alphaWords(a) {
    var x = num(a);
    if (x == null) return '';
    var r = Math.round(x * 100) / 100;
    return r.toLocaleString('en-US', { maximumFractionDigits: 2 }) + ' α';
  }
  function plural(n, one, many) { return fmt(n) + ' ' + (n === 1 ? one : (many || one + 's')); }
  var Y = { models: null, by: {}, names: {}, pages: {}, uid: 0 };
  /* One guild, read for the room: the overview (name, owner, ranks, rank
   * sale, members) and the membership board (requests, treasury, token). */
  function readGuild(gid, role, heldName) {
    return Promise.all([
      read0('terminal_guild_admin_overview', { guildId: gid }),
      read0('terminal_guild_membership', { guildId: gid }),
    ]).then(function (r) {
      var ov = r[0] || {}, mb = r[1] || {};
      var me = ov.me || {};
      var owner = role === 'owner' || !!(mb.me && mb.me.owner && mb.me.guild_id === gid);
      var rank = num(me.rank != null ? me.rank : (mb.me && mb.me.guild_id === gid ? mb.me.rank : null));
      var rights = owner ? RIGHTS.slice() : rightsOf((me.rank_bits || []).concat(me.direct_bits || []));
      var sale = ov.rank_sale || null;
      var saleOn = sale ? (sale.join_enabled === true || sale.join_enabled === 'true' || (num(sale.base_price) || 0) > 0) : null;
      var tre = mb.treasury || {};
      // Mint is read, not assumed: a member mints only with Mint and Treasury; with
      // no rank granted Mint, only the owner can (G1:1 note 3).
      var grants = Array.isArray(ov.rank_grants) ? ov.rank_grants : [];
      var rankMints = grants.some(function (g) { return (g.labels || []).indexOf('token mint') >= 0; });
      return {
        id: gid,
        name: str(ov.name || heldName || mb.name || gid),
        role: owner ? 'owner' : 'member',
        rank: owner ? null : rank,
        rights: rights,
        owner: str(ov.owner || mb.owner || ''),
        members: num(ov.member_count != null ? ov.member_count : mb.members),
        online: num(mb.online),
        requests: (mb.requests || []).map(function (q) {
          return { player_id: str(q.player_id), name: str(q.name || q.player_id), draw_mw: num(q.draw_mw), since_ms: msOf(q.since), substation_id: str(q.substation_id || '') };
        }),
        alpha: alphaOf(tre.alpha != null ? tre.alpha * 1e6 : null),
        tokens: num(tre.tokens),
        per_token: mb.token && mb.token.alpha_per_token != null ? num(mb.token.alpha_per_token) : null,
        sale: saleOn == null ? null : { on: saleOn, min: num(sale.minimum_rank), entry: num(ov.entry_rank) },
        mints: owner || rights.indexOf('Mint') >= 0,
        rankMints: rankMints,
        entry: str((mb.policy && (mb.policy.entry_substation || mb.policy.substation)) || ov.entry_substation_id || ''),
        power: mb.power || null,
      };
    });
  }
  function yours() {
    return Promise.all([read0('mcp_held_guilds'), read0('terminal_guild_membership', { guildId: null })]).then(function (r) {
      var list = [];
      var mine = r[1] && r[1].guild_id ? str(r[1].guild_id) : '';
      var held = ((r[0] && r[0].guilds) || []).filter(function (g) { return g && g.guild_id; });
      if (mine && !held.some(function (g) { return str(g.guild_id) === mine; })) list.push([mine, 'member', null]);
      held.forEach(function (g) { list.push([str(g.guild_id), 'owner', g.name]); });
      return Promise.all(list.map(function (x) { return readGuild(x[0], x[1], x[2]); }));
    }).then(function (models) {
      // The owners' names (a member guild's `owner Corvane · 1-1`), one read.
      // …and an owned guild's entry substation (its Power card).
      var ids = models.filter(function (m) { return m.role === 'member' && m.owner; }).map(function (m) { return m.owner; })
        .concat(models.filter(function (m) { return m.role === 'owner' && m.entry; }).map(function (m) { return m.entry; }));
      var named = ids.length ? read0('matrix_refs', { ids: ids }) : Promise.resolve(null);
      return named.then(function (refs) {
        ((refs && refs.refs) || []).forEach(function (x) { if (x && x.id) Y.names[str(x.id)] = str(x.title || x.id); });
        models.forEach(function (m) { m.owner_name = Y.names[m.owner] || null; Y.by[m.id] = m; });
        Y.models = models;
        return models;
      });
    });
  }
  /* One inbox across every guild (G1:1 frame 2): Needs you's join rows, one
   * per person and guild, newest first, in N1's words. */
  function inbox(models) {
    var by = {};
    (models || Y.models || []).forEach(function (m) { by[m.id] = m; });
    var seen = {};
    var out = [];
    needs().forEach(function (row) {
      if (!row.plan || row.plan.act !== 'approve') return;
      var a = row.plan.args || {};
      var gid = str(a.guild || a.guild_id);
      var ids = (a.player_ids || a.requests || []).map(str);
      var key = gid + '|' + ids.join(',');
      if (seen[key]) return;
      seen[key] = true;
      var m = by[gid] || null;
      var who = str((row.subject && row.subject.label) || ids[0] || '');
      var q = m ? m.requests.filter(function (x) { return ids.indexOf(x.player_id) >= 0; })[0] : null;
      var gname = m ? m.name : (/asks to join (.+?) · /.exec(str(row.reason)) || [])[1] || gid;
      var sub = str(row.plan.label).replace(/^Approve(?: \d+)?\s*·\s*/, '');
      out.push({ row: row, guild: gid, name: gname, who: who, ids: ids, req: q, sub: sub, since_ms: q ? q.since_ms : null });
    });
    out.sort(function (x, y) { return (y.since_ms || 0) - (x.since_ms || 0); });
    return out;
  }
  /* `asks to join Ashfall · needs 1.1 kW · 06:51` (N1's string, time last). */
  function askWords(it) {
    if (!it.req) return [str(it.row.reason)];
    var parts = ['asks to join ' + it.name];
    if (it.req.draw_mw != null) parts.push(SEP + 'needs ', kwVal(it.req.draw_mw));
    if (it.req.since_ms) parts.push(SEP + hhmm(it.req.since_ms));
    return parts;
  }
  /* `Approve Wren · Ashfall Yard ▸`: the verb in the button's caps, the person
   * and the substation in the body face (V1's plan voice). */
  function askPlan(it, filled, opts) {
    var b = btn('btn wrap' + (filled ? ' pri' : ''));
    var sg = b.appendChild(el('span', 'segs'));
    sg.appendChild(el('span', 'pl', 'Approve'));
    sg.appendChild(el('span', 'pl ob', it.who + (it.sub ? SEP + it.sub : '')));
    put(b, [' ', el('span', 'opn', '▸')]);
    b.setAttribute('data-gld', 'ask');
    b.setAttribute('data-guild', it.guild);
    b.setAttribute('aria-label', 'Approve ' + it.who + (it.sub ? ', ' + it.sub : '') + '. Opens Ticket.');
    b.addEventListener('click', function () {
      var N = window.StructsNeeds;
      if (N && N.press) N.press(it.row, Object.assign({ how: 'click', from: 'guild' }, opts && opts.place ? opts.place() : {}));
    });
    b.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && e.shiftKey) { e.preventDefault(); e.stopPropagation(); nav('player', it.ids[0]); }
    });
    return b;
  }
  function askRow(it, i, opts) {
    var r = el('div', 'row wrap' + (i === 0 ? ' sel' : ''));
    r.setAttribute('role', 'listitem');
    r.setAttribute('data-ask', it.ids.join(','));
    r.setAttribute('data-guild', it.guild);
    r.appendChild(portrait(it.row.subject && it.row.subject.pfp));
    var who = r.appendChild(el('span', 'who'));
    who.appendChild(ref([it.who + SEP, idSpan(it.ids[0])], 'player', it.ids[0], 't'));
    put(who.appendChild(el('span', 's2')), askWords(it));
    var pg = r.appendChild(el('span', 'pg'));
    pg.appendChild(askPlan(it, i === 0, opts));
    return r;
  }

  // ── The owned guild's page (G1:2) ───────────────────────────────────────
  var LADDER_NO = { '1h': 'sampled hourly, so no 1h' };
  function headWords(m, extra) {
    var w = [m.role === 'owner' ? 'owner' : 'member' + (m.rank != null ? SEP + 'rank ' + m.rank : '')];
    if (m.members != null) w.push(plural(m.members, 'member'));
    if (m.members != null && m.online != null) w.push(m.online >= m.members ? 'all online' : fmt(m.online) + ' online');
    if (extra && extra.in_mw != null) w.push(kw1(extra.in_mw) + ' kW in');
    if (m.requests.length) w.push(plural(m.requests.length, 'request'));
    return w.join(SEP);
  }
  /* The vault series in the window's bins: one value per hour from the bank
   * ring's samples; an hour with no sample is a gap (`no record`), never 0. */
  function vaultSeries(samples, key, nowMs) {
    var hours = key === '30d' ? 720 : key === '24h' ? 24 : key === '8h' ? 8 : 168;
    var start = nowMs - hours * 3600e3;
    var vals = [];
    for (var i = 0; i < hours; i++) vals.push(null);
    (samples || []).forEach(function (s) {
      var t = num(s.ts_ms), v = num(s.vault_ualpha);
      if (t == null || v == null || t < start || t > nowMs) return;
      var k = Math.min(hours - 1, Math.floor((t - start) / 3600e3));
      vals[k] = v / 1e6;
    });
    return vals;
  }
  function page(host, gid, o) {
    o = o || {};
    var m = Y.by[gid];
    var P = Y.pages[gid] || (Y.pages[gid] = { win: '7d' });
    host.textContent = '';
    var col = host.appendChild(el('div', 'col gld-page'));
    col.setAttribute('data-guild-page', gid);
    var tk = col.appendChild(el('div', 'gld-tk'));
    tk.setAttribute('data-ticket-host', '');
    var res = col.appendChild(el('div', 'gld-res'));
    var body = col.appendChild(el('div', 'col gld-cards'));
    P.tk = tk; P.res = res; P.body = body;
    var place = function () {
      return { host: tk, slot: res, onOpen: function () { body.classList.add('hidden'); }, onClose: function () { body.classList.remove('hidden'); } };
    };
    P.place = place;
    if (!m) { body.appendChild(el('p', 'sm hint', gid)); return Promise.resolve(null); }
    return Promise.all([
      read0('terminal_guild_banks'),
      read0('terminal_guild_bank_history', { guildId: gid }),
    ]).then(function (r) {
      var banks = r[0] || {}, hist = r[1] || {};
      var bank = ((banks.banks || []).filter(function (b) { return str(b.guild_id) === gid; })[0]) || null;
      var samples = (banks.history && banks.history[gid]) || [];
      var lastVault = samples.filter(function (s) { return num(s.vault_ualpha) != null; }).slice(-1)[0];
      drawPage(body, m, { bank: bank, samples: samples, hist: hist, place: place, P: P, in_mw: lastVault && null });
      if (o.onDrawn) o.onDrawn();
      return m;
    });
  }
  function drawPage(body, m, d) {
    body.textContent = '';
    var hd = body.appendChild(el('div', 'pnl-h gld-head'));
    put(hd.appendChild(el('h2', 't')), [m.name + SEP, idSpan(m.id)]);
    hd.appendChild(el('span', 'xs hint', headWords(m, d)));
    hd.appendChild(el('span', 'grow'));
    var room = hd.appendChild(btn('door', 'Room'));
    room.addEventListener('click', function () { invoke('matrix_open', { subject: m.id, draft: null }).catch(function () { return null; }); });
    var g2 = body.appendChild(el('div', 'grid2'));
    g2.appendChild(treasuryCard(m, d));
    g2.appendChild(whoCanCard(m));
    var g3 = body.appendChild(el('div', 'grid2'));
    g3.appendChild(membersCard(m, d));
    var pw = powerCard(m);
    if (pw) g3.appendChild(pw);
  }
  function readout(value, words) {
    var r = el('div', 'gld-rd');
    put(r.appendChild(el('span', 'val')), value);
    r.appendChild(doc.createTextNode(' '));
    r.appendChild(el('span', 'xs hint', words));
    return r;
  }
  function treasuryCard(m, d) {
    var p = card('Treasury', { key: 'treasury' });
    var P = d.P;
    var h = p.querySelector('.pnl-h');
    var K = window.PixelKit;
    if (K && K.ladder) {
      var lad = K.ladder(doc, { on: P.win, onPick: function (k) { if (LADDER_NO[k]) return; P.win = k; drawChart(); } });
      Array.prototype.forEach.call(lad.querySelectorAll('[data-rung]'), function (b) {
        var why = LADDER_NO[b.getAttribute('data-rung')];
        if (!why) return;
        b.setAttribute('aria-disabled', 'true');
        b.title = why;
        var did = 'gld-no-' + (++Y.uid);
        var dsc = el('span', 'sr', why);
        dsc.id = did;
        dsc.hidden = true;
        p.appendChild(dsc);
        b.setAttribute('aria-describedby', did);
      });
      h.appendChild(lad);
    }
    var b = p.appendChild(el('div', 'pnl-b'));
    var rd = b.appendChild(el('div', 'gld-rds'));
    rd.setAttribute('role', 'list');
    var bank = d.bank || {};
    var items = [];
    if (m.alpha != null) items.push(readout([fmt(m.alpha) + ' ', cur('α')], 'treasury'));
    if (m.tokens != null) items.push(readout(fmt(m.tokens), plural(m.tokens, 'token').replace(/^[\d,]+ /, '') + ' in it'));
    if (num(bank.collateral) != null) items.push(readout([alphaWords(alphaOf(bank.collateral)).replace(/ α$/, '') + ' ', cur('α')], 'collateral'));
    if (num(bank.supply) != null) items.push(readout(fmt(num(bank.supply) / 1e6), 'supply'));
    var per = m.per_token != null ? m.per_token : num(bank.ratio);
    if (per != null) items.push(readout(Number(per).toFixed(2), 'α per token'));
    items.forEach(function (x) { x.setAttribute('role', 'listitem'); rd.appendChild(x); });
    var chart = b.appendChild(el('div', 'gld-chart'));
    function drawChart() {
      chart.textContent = '';
      if (!K || !K.spark) return;
      var vals = vaultSeries(d.samples, P.win, Date.now());
      var known = vals.filter(function (v) { return v != null; });
      var label = 'Treasury α, ' + P.win + (known.length ? ', now ' + alphaWords(known[known.length - 1]) : ', no record');
      chart.appendChild(K.spark(doc, { w: 220, h: 32, values: vals, label: label, min: 0 }));
      if (!known.length && K.noRecord) chart.appendChild(K.noRecord(doc));
    }
    drawChart();
    // The last act the guild API's 30 days of token movements can name; a send
    // from the vault is not recorded there, so it is never claimed.
    var series = (d.hist && d.hist.series) || [];
    var week = Date.now() - 7 * 864e5;
    var acts = series.filter(function (x) { var t = Date.parse(x.bucket); return (num(x.minted) || num(x.burned)) && (!isFinite(t) || t >= week); });
    var last = acts.slice(-1)[0];
    b.appendChild(el('p', 'xs hint gld-last', last ? 'last ' + ((num(last.minted) ? 'mint' : 'redeem')) + SEP + str(last.bucket).replace('T', ' ') : 'no mint or redeem in 7 d'));
    var bs = b.appendChild(el('div', 'btns'));
    var empty = m.alpha != null && m.alpha <= 0;
    var why = null;
    if (empty) { why = el('span', 'xs hint', 'Send, Mint' + SEP + '0 α in it'); why.id = 'gld-why-' + (++Y.uid); }
    [['Mint', function () { mint(m.id, d.place()); }, empty || !m.mints], ['Send', function () { send(m.id, d.place()); }, empty], ['Fund', function () { fund(m.id, d.place()); }, false]].forEach(function (x) {
      var bt = bs.appendChild(btn('btn'));
      put(bt, [x[0] + ' ', el('span', 'opn', '▸')]);
      bt.setAttribute('data-gld', x[0].toLowerCase());
      bt.setAttribute('aria-label', x[0] + '. Opens Ticket.');
      if (x[2]) { bt.classList.add('na'); bt.setAttribute('aria-disabled', 'true'); if (why) bt.setAttribute('aria-describedby', why.id); }
      else bt.addEventListener('click', x[1]);
    });
    if (why) bs.appendChild(why);
    return p;
  }
  function rightPills(list, host) {
    var ch = host.appendChild(el('span', 'chips'));
    ch.setAttribute('role', 'list');
    list.forEach(function (r) { var x = ch.appendChild(el('span', 'pill', r)); x.setAttribute('role', 'listitem'); });
    return ch;
  }
  function whoCanCard(m) {
    var p = card('Who can', { key: 'who', hint: m.role === 'owner' ? 'yours, as owner' : 'yours, rank ' + m.rank });
    var b = p.appendChild(el('div', 'pnl-b'));
    if (m.rights.length) rightPills(m.rights, b); else b.appendChild(el('p', 'xs hint', 'no rights here'));
    return p;
  }
  function membersCard(m, d) {
    var p = card(m.members != null ? 'Members' + SEP + fmt(m.members) : 'Members', { key: 'members' });
    var list = p.appendChild(el('div'));
    list.setAttribute('role', 'list');
    list.setAttribute('aria-label', 'Requests');
    var asks = inbox().filter(function (it) { return it.guild === m.id; });
    asks.forEach(function (it, i) { list.appendChild(askRow(it, i, { place: d.place })); });
    var w = [];
    if (m.members != null) w.push(plural(m.members, 'member'));
    if (m.members != null && m.online != null) w.push(m.online >= m.members ? 'all online' : fmt(m.online) + ' online');
    if (asks.length === 1) w.push(asks[0].who + ' waiting'); else if (asks.length) w.push(asks.length + ' waiting');
    if (w.length) p.appendChild(el('p', 'xs hint', w.join(SEP)));
    return p;
  }
  function powerCard(m) {
    if (!m.entry) return null;
    var p = card('Power', { key: 'power' });
    var b = p.appendChild(el('div', 'pnl-b'));
    var r = b.appendChild(el('div', 'row'));
    var who = r.appendChild(el('span', 'who'));
    who.appendChild(ref([(Y.names[m.entry] || 'Entry substation') + SEP, idSpan(m.entry)], 'substation', m.entry, 't'));
    var w = m.power || {};
    var bits = ['entry'];
    if (num(w.connections) != null) bits.push(plural(num(w.connections), 'connection'));
    var sp = put(who.appendChild(el('span', 's2')), bits.join(SEP));
    if (num(w.share_now_mw) != null) put(sp, [SEP + 'share ', kwVal(w.share_now_mw)]);
    return p;
  }

  // ── Mint ▸ (C2, G1:4) ───────────────────────────────────────────────────
  function stepper(box, label, s2, get, setv, t, id) {
    var f = box.appendChild(el('div', 'fld'));
    var lab = f.appendChild(el('label', null, label));
    var box2 = f.appendChild(el('span', 'inp stp'));
    var inp = box2.appendChild(el('input', 'num'));
    inp.type = 'text';
    inp.setAttribute('inputmode', 'decimal');
    inp.id = 'gld-' + id + '-' + (++Y.uid);
    lab.setAttribute('for', inp.id);
    inp.setAttribute('data-gld', id);
    inp.value = fmt(get());
    var minus = box2.appendChild(btn('lb', '−'));
    minus.setAttribute('aria-label', label + ', less');
    var plus = box2.appendChild(btn('lb', '+'));
    plus.setAttribute('aria-label', label + ', more');
    var hint = f.appendChild(el('div', 'xs hint s2'));
    hint.id = inp.id + '-d';
    inp.setAttribute('aria-describedby', hint.id);
    function paint() { hint.textContent = ''; put(hint, s2()); }
    function to(v) { setv(Math.max(0, Math.round(v * 100) / 100)); inp.value = fmt(get()); paint(); t.update(); }
    inp.addEventListener('input', function () { var v = Number(String(inp.value).replace(/,/g, '')); if (isFinite(v)) { setv(Math.max(0, v)); paint(); t.update(); } });
    minus.addEventListener('click', function () { to(get() - 1); });
    plus.addEventListener('click', function () { to(get() + 1); });
    paint();
    return { input: inp, paint: paint, set: function (v) { setv(v); inp.value = fmt(get()); paint(); } };
  }
  /* V1's plan voice: the verb in the button's caps, the rest in the body face
   * (`.ob`), so an α is never set in caps (`Mint` · `20 Ashfall tokens` · `20 α
   * from the treasury`). */
  function planOf(label) {
    if (!label) return null;
    var ph = str(label).split(' · ');
    var m = /^(\S+)\s+(.*)$/.exec(ph[0]);
    var out = m ? [[m[1]], [el('span', 'ob', m[2])]] : [[ph[0]]];
    ph.slice(1).forEach(function (x) { out.push([el('span', 'ob', x)]); });
    return out;
  }
  function chainPv(act, a, extra) {
    return read0('mcp_ticket_preview', { act: act, args: a }).then(function (p) {
      p = p || {};
      var pv = { effect: p.effect || [], signs: p.signs, signs_words: p.signs_words, built_at_block: p.built_at_block, refusal: p.refusal,
        plan: planOf(p.plan && p.plan.label) || [act === 'mint' ? 'Mint' : 'Fund'] };
      ['signs_as', 'signs_as_list', 'none_held', 'plain'].forEach(function (k) { if (p[k] != null) pv[k] = p[k]; });
      if (extra) extra(p, pv);
      return pv;
    });
  }
  function mint(gid, o) {
    var T = Tk();
    var m = Y.by[gid];
    if (!T || !T.chain || !m) return Promise.resolve(null);
    o = o || {};
    var per = m.per_token != null && m.per_token > 0 ? m.per_token : 1;
    // Opens on the treasury's own price: Tokens out follows Alpha in at it.
    var S = { alpha: m.alpha != null ? Math.min(20, Math.floor(m.alpha / 2)) : 0, tokens: null, tied: true };
    S.tokens = Math.round(S.alpha / per * 100) / 100;
    var C = window.Command;
    if (C && C.openDossier) C.openDossier('guild', gid);
    var tokF = null;
    return T.chain(o.host, {
      act: 'mint', key: 'cmd-enter',
      title: ['Mint' + SEP + m.name + SEP, idSpan(gid)],
      slot: o.slot, onOpen: o.onOpen, onClose: o.onClose,
      fields: function (box, t) {
        stepper(box, 'Alpha in', function () { return m.alpha != null ? ['of ' + alphaWords(m.alpha) + ' in the ' + m.name + ' treasury'] : []; },
          function () { return S.alpha; }, function (v) { S.alpha = v; if (S.tied && tokF) tokF.set(Math.round(v / per * 100) / 100); }, t, 'alpha');
        tokF = stepper(box, 'Tokens out', function () { return ['at ' + Number(per).toFixed(2) + ' α per token' + SEP + 'to the treasury']; },
          function () { return S.tokens; }, function (v) { S.tokens = v; }, t, 'tokens');
        tokF.input.addEventListener('input', function () { S.tied = false; });
      },
      args: function () { return { guild: gid, alpha: S.alpha, tokens: S.tokens }; },
      preview: function (a) { return chainPv('mint', a); },
      result: function (res) { return { words: [str((res && res.result && res.result.words) || 'Minted')] }; },
      onResult: function () { if (o.onClose) o.onClose('result'); reloadYours(); },
    });
  }

  // ── Fund ▸ (C3, G1:5): which purse pays ─────────────────────────────────
  function purseWords(op) {
    var sa = op.signs_as || null;
    var bal = op.balance_ualpha != null ? alphaWords(alphaOf(op.balance_ualpha)) : null;
    var head, tail = [];
    if (op.kind === 'vault') {
      head = 'Your vault' + SEP + str(op.name) + SEP + str(op.id);
      if (bal) tail.push(bal);
      tail.push('you sign');
    } else {
      head = str(op.name) + ' treasury';
      if (bal) tail.push(bal);
      if (sa && sa.kind === 'founder') tail.push('your founder ' + str(sa.label) + ' signs');
      else if (sa) { tail.push('you sign'); if (sa.right) tail.push(str(sa.right) + ' right'); }
    }
    if (op.none_held) tail.push(str(op.none_held.words || 'nobody you hold signs'));
    return { head: head, tail: tail.join(SEP), warn: op.foreign ? (op.owner_name ? str(op.owner_name) + '\'s guild' : 'another guild') + ' → a guild you own' : null };
  }
  function fund(gid, o) {
    var T = Tk();
    var m = Y.by[gid];
    if (!T || !T.chain || !m) return Promise.resolve(null);
    o = o || {};
    var S = { from: null, alpha: 0, options: [], can: null };
    var C = window.Command;
    if (C && C.openDossier) C.openDossier('guild', gid);
    var radios = null, foot = null, amt = null;
    function paintFrom(t) {
      if (!radios) return;
      radios.textContent = '';
      S.options.forEach(function (op, i) {
        var on = op.id === S.from;
        var w = purseWords(op);
        var b = radios.appendChild(btn('row wrap' + (on ? ' sel' : '') + (op.can_pay ? '' : ' na')));
        b.setAttribute('role', 'radio');
        b.setAttribute('aria-checked', on ? 'true' : 'false');
        b.setAttribute('data-from', str(op.id));
        b.tabIndex = on ? 0 : -1;
        if (!op.can_pay) b.setAttribute('aria-disabled', 'true');
        var who = b.appendChild(el('span', 'who'));
        who.appendChild(el('span', 't', w.head));
        who.appendChild(el('span', 's2', w.tail));
        if (w.warn) who.appendChild(el('span', 's2 warn', w.warn));
        b.addEventListener('click', function () { if (op.can_pay) choose(op.id, true, t); });
      });
      if (foot) foot.textContent = S.can != null ? S.can + ' can pay' : '';
    }
    function choose(id, focus, t) {
      S.from = id;
      paintFrom(t);
      if (focus) { var r = radios.querySelector('[aria-checked="true"]'); if (r) r.focus(); }
      if (amt) amt.paint();
      t.update();
    }
    function balOf(id) { var op = S.options.filter(function (x) { return x.id === id; })[0]; return op && op.balance_ualpha != null ? alphaOf(op.balance_ualpha) : null; }
    return T.chain(o.host, {
      act: 'fund', key: 'cmd-enter',
      title: ['Fund' + SEP + m.name + SEP, idSpan(gid)],
      slot: o.slot, onOpen: o.onOpen, onClose: o.onClose,
      focus: '.fld [role="radio"][aria-checked="true"], .fld input',
      fields: function (box, t) {
        var f = box.appendChild(el('div', 'fld'));
        var lab = f.appendChild(el('label', null, 'From'));
        lab.id = 'gld-from-' + (++Y.uid);
        radios = f.appendChild(el('div', 'col gld-from'));
        radios.setAttribute('role', 'radiogroup');
        radios.setAttribute('aria-labelledby', lab.id);
        foot = f.appendChild(el('span', 'xs hint'));
        foot.id = lab.id + '-n';
        radios.setAttribute('aria-describedby', foot.id);
        radios.addEventListener('keydown', function (e) {
          var keys = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 };
          if (!keys[e.key]) return;
          e.preventDefault(); e.stopPropagation();
          var ok = S.options.filter(function (x) { return x.can_pay; });
          var i = ok.map(function (x) { return x.id; }).indexOf(S.from);
          var nx = ok[(i + keys[e.key] + ok.length) % ok.length];
          if (nx) choose(nx.id, true, t);
        });
        amt = stepper(box, 'Amount', function () { var b = balOf(S.from); return b != null ? ['of ' + alphaWords(b)] : []; },
          function () { return S.alpha; }, function (v) { S.alpha = v; }, t, 'amount');
      },
      args: function () { var a = { guild: gid, alpha: S.alpha }; if (S.from) a.from = S.from; return a; },
      preview: function (a) {
        return chainPv('fund', a, function (p, pv) {
          if (Array.isArray(p.options)) S.options = p.options;
          if (p.can_pay != null) S.can = num(p.can_pay);
          if (!S.from) S.from = str(p.from || (S.options[0] && S.options[0].id) || '');
          // Nothing typed yet: no refusal, a plain plan.
          if (p.refusal && p.refusal.code === 'zero') { delete pv.refusal; pv.plain = true; }
          paintFrom(T.current);
          if (amt) amt.paint();
        });
      },
      result: function (res) { return { words: [str((res && res.result && res.result.words) || 'Funded')] }; },
      onResult: function () { if (o.onClose) o.onClose('result'); reloadYours(); },
    });
  }
  /* Send ▸ (C1): the one Send Ticket (send.js), From the guild's treasury.
   * Until send.js lists guild treasuries in From (track 5I), the door still
   * opens Send, whose From names the purse it signs from. */
  function send(gid, o) {
    var Sd = window.Send;
    var m = Y.by[gid];
    if (!Sd || !Sd.open) return Promise.resolve(null);
    o = o || {};
    var C = window.Command;
    if (C && C.openDossier) C.openDossier('guild', gid);
    return Sd.open(o.host, { from: { kind: 'guild', guild: gid, name: m ? m.name : gid }, to: [], slot: o.slot, onOpen: o.onOpen, onClose: o.onClose });
  }
  var reloaders = [];
  function reloadYours() { return yours().then(function (ms) { reloaders.forEach(function (f) { try { f(ms); } catch (e) { /* a gone host */ } }); return ms; }); }

  var N0 = window.StructsNeeds;
  if (N0 && N0.on) { try { N0.on(function () { if (G.host && !G.approving) draw(); }); } catch (e) { /* no source */ } }

  (window.CommandNative = window.CommandNative || {}).guild = {
    ready: function () { return read().then(function (m) { return !!(m && m.guild_id); }, function () { return false; }); },
    owns: function (tab) { return !!OWN[tab || 'members']; },
    render: function (host, tab, opts) { return render(host, tab, opts); },
    unmount: function (host) { if (host === G.host) { G.host = null; G.body = null; G.tk = null; G.res = null; } },
  };

  window.GuildSection = {
    TABS: TABS.map(function (t) { return t[0]; }),
    read: read,
    render: render,
    approve: approve,
    where: function (reqs, sub) { return where(reqs, sub); },
    state: G,
    // r24 5G (G1): every guild you hold, one inbox, the owned guild's page and its Tickets.
    RIGHTS: RIGHTS,
    yours: yours,
    reload: reloadYours,
    onReload: function (fn) { reloaders.push(fn); return function () { reloaders = reloaders.filter(function (f) { return f !== fn; }); }; },
    model: function (gid) { return Y.by[gid] || null; },
    models: function () { return Y.models ? Y.models.slice() : null; },
    inbox: inbox,
    askRow: askRow,
    askWords: askWords,
    page: page,
    mint: mint,
    fund: fund,
    send: send,
  };
})();
