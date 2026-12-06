// Replicate — the Replicate appliance (DESIGN §6 Replicate + its table, §5c
// Feed sizing, §8a energy room, §8b "Replicate's room is min(5 a round, energy
// room, hashing room, ceiling − replicants), and its Limit names the first that
// binds"; boards B10:1–5, K0 part 8).
//
//   Replicate.read()          → Promise<model>   terminal_replication (+
//                               mcp_replicate_status when the app has it) +
//                               behaviours + the Feed sizing of its substation
//   Replicate.model(raw)      → model            pure: room, waiting, quotas, Limit
//   Replicate.spec(m, handle, ctx) → the appliance spec (appliance.js)
//   Replicate.step(m, id, dir) → {quotas, waiting, feed, words}   a quota knob's
//                               knock-on preview (the quotas keep 100%: a step
//                               takes its 5% from the most-over behaviour, or gives
//                               it to the most-under one)
//
// Reads (P4-R contract, PHASE4_BRIEF Replicate): mcp_replicate_status() →
//   {min_share_mw, limit?:{what:'power'|'rent'|'quota'|'stance', where:{id, name},
//    state}, substation?:{id, name}, waiting?, next?} — read when present; without
//   it the Limit is derived from terminal_replication's room_reason and energy.
// Writes: mcp_config_set {domain:'loop', payload:{loop:'replicate', config}} (the
// switch, Ceiling) · {domain:'profile', payload:{action:'weight', id, weight}}
// (a quota) · mcp_replicate {n} (▾ Replicate +1 / Queue +10) · Feed via power.js.
//
// Everything a player supplied reaches the page as text.
(function (root) {
  'use strict';
  if (root.Replicate) return;
  var doc = root.document;
  var SEP = ' · ';
  var NB = ' ';
  var STEP = 5;                                  // a quota steps 5% (B10:1)
  var BUILTIN = ['productive', 'raider', 'decoy'];

  function str(v) { return v == null ? '' : String(v); }
  function num(v) { var n = Number(v); return isFinite(n) ? n : null; }
  function el(tag, cls, text) { var n = doc.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = String(text); return n; }
  function invoke(cmd, args) {
    var T = root.__TAURI__;
    if (!T || !T.core) return Promise.reject('no bridge');
    try { return Promise.resolve(T.core.invoke(cmd, args || {})); } catch (e) { return Promise.reject(e); }
  }
  function read(cmd, args) { return invoke(cmd, args).then(function (v) { return v; }, function () { return null; }); }
  function grp(n) { return Math.round(n).toLocaleString('en-US'); }
  function V(v, unit, warn) { return { val: v, unit: unit, warn: warn }; }
  function P() { return root.Power || null; }
  function kw(x) { return P() ? P().fmt.kw(x) : (Math.round((num(x) || 0) * 10) / 10).toFixed(1); }
  function alpha(x) { return P() ? P().fmt.alpha(x) : grp(x); }
  // Power and Alpha on the game's ladders, through Power's helpers (one rung table for every window).
  function pw(x) { return P() ? P().fmt.pw(x) : kw(x) + ' kW'; }
  function al(x) { return P() ? P().fmt.al(x) : alpha(x) + ' α'; }
  // A power unit read aloud: "1.8 kW" / "1.8KW" / "41.6MW" → kilowatts, megawatts (the app's own state words arrive written).
  var SPOKEN = { mW: 'milliwatts', W: 'watts', kW: 'kilowatts', KW: 'kilowatts', MW: 'megawatts', TW: 'terawatts' };
  function spoken(t) { return String(t).replace(/(\d)\s*(mW|kW|KW|MW|TW|W)\b/g, function (m, d, u) { return d + ' ' + SPOKEN[u]; }); }
  function said(x) { return P() ? P().fmt.pwSaid(x) : kw(x) + ' kilowatts'; }
  function to(a, b) { return a + NB + '→' + NB + b; }
  function word(id, label) {
    var l = str(label || id);
    var i = l.indexOf(' — ');
    if (i > 0) l = l.slice(0, i);
    l = l.replace(/[-_]/g, ' ');
    return l ? l.charAt(0).toUpperCase() + l.slice(1) : '—';
  }

  // ── The model ────────────────────────────────────────────────────────────
  /* raw = {rep: terminal_replication, status?: mcp_replicate_status, profiles?:
   *        mcp_profiles_get, sizing?: the Feed sizing, needs?, lines?, orders?} */
  function model(raw) {
    var d = raw.rep || {};
    var st = raw.status || {};
    var cfg = st.config || d.config || {};
    var n = num(st.replicants) != null ? num(st.replicants) : (num(d.replicants) || 0);
    var ceiling = num(st.ceiling) != null ? num(st.ceiling) : (num(cfg.ceiling) || 0);
    var names = {};
    ((raw.profiles && raw.profiles.profiles) || []).forEach(function (p) { if (p && p.id) names[p.id] = word(p.id, p.label); });
    var quotas;
    if (Array.isArray(st.quotas) && st.quotas.length) {
      // P4-R's mcp_replicate_status: {id, n, share_pct, quota_pct, under}.
      quotas = st.quotas.filter(function (q) { return q && q.id && q.id !== 'founder'; }).map(function (q) {
        return { id: str(q.id), name: names[q.id] || word(q.id), q: Math.round(num(q.quota_pct) || 0), n: num(q.n) || 0 };
      });
    } else {
      var snaps = (d.snapshots || []).filter(function (s) { return s && s.id && s.id !== 'founder'; });
      var sum = snaps.reduce(function (t, s) { return t + (num(s.weight) || 0); }, 0);
      quotas = snaps.map(function (s) {
        return { id: s.id, name: names[s.id] || word(s.id), q: Math.round(sum > 0 ? 100 * (num(s.weight) || 0) / sum : 0), n: num(s.n) || 0 };
      });
    }
    quotas.sort(function (a, b) {
      var ia = BUILTIN.indexOf(a.id), ib = BUILTIN.indexOf(b.id);
      return (ia < 0 ? 9 : ia) - (ib < 0 ? 9 : ib);
    });
    var queue = num(st.queue) != null ? num(st.queue) : (num(d.queue) || 0);
    var w = waitingOf(quotas, n, queue, st.next && st.next.behaviour);
    var waiting = num(st.waiting) != null ? num(st.waiting) : w.waiting;
    var en = d.energy || {};
    var minShare = num(st.knobs && st.knobs.min_share_kw) || ((num(en.min_share_mw) || num(cfg.min_share_mw) || 0) / 1e6);
    var share = (num(st.substation && st.substation.share_mw) || num(en.connection_capacity_mw) || 0) / 1e6;
    var room = num(st.room) != null ? num(st.room) : Math.max(0, num(d.room_now) != null ? num(d.room_now) : (num(en.supportable_more) || 0));
    var z = raw.sizing || null;
    var subId = str((st.substation && st.substation.id) || (st.limit && st.limit.where) || (z && z.substation && z.substation.id) || en.substation_id || '');
    var subName = z && z.substation && z.substation.id === subId ? str(z.substation.name) : subId;
    var order = raw.orders && raw.orders.orders ? raw.orders.orders.filter(function (o) { return o.id === 'replicate'; })[0] : null;
    var enabled = !!(st.enabled != null ? st.enabled : (cfg.enabled != null ? cfg.enabled : d.enabled));
    var blocked = st.state ? st.state === 'blocked' : (order ? order.state === 'blocked' : (room === 0 && /^(energy|power)$/.test(str(d.room_reason))));
    var limit = null;
    var L = st.limit;
    if (L && L.what) {
      var where = typeof L.where === 'string' ? L.where : str(L.where && L.where.id);
      var label = typeof L.where === 'object' && L.where && L.where.name ? str(L.where.name) : (where && where === subId ? subName : where);
      limit = { what: str(L.what), where: where ? { label: label, kind: 'substation', id: where } : null, state: str(L.state || '') };
    } else if (!st.state && room === 0 && /^(energy|power)$/.test(str(d.room_reason))) {
      limit = { what: 'power', where: subId ? { label: subName, kind: 'substation', id: subId } : null, state: 'share ' + pw(share) + ' of ' + pw(minShare), said: 'share ' + said(share) + ' of ' + said(minShare) };
    }
    if (limit) {
      limit.says = 'Limited by ' + limit.what + (limit.where ? ': ' + limit.where.label : '') + (limit.state ? ', ' + String(limit.said || spoken(limit.state)) : '');
    }
    var next = w.next;
    if (st.next && st.next.behaviour) next = quotas.filter(function (q) { return q.id === st.next.behaviour; })[0] || next;
    return {
      n: n, ceiling: ceiling, queue: queue, room: room, waiting: waiting, next: next, quotas: quotas,
      enabled: enabled, cfg: cfg, perRound: num(st.per_round) || num(d.max_per_round) || 5,
      share_kw: share, min_share_kw: minShare, blocked: blocked, limit: limit, state: str(st.state || ''),
      order: order, sizing: z, substation: subId ? { id: subId, name: subName } : null, needs: raw.needs || [], lines: raw.lines || [], player: str(raw.player || ''),
      playerName: str(raw.playerName || ''),
    };
  }
  /* What waits: the queue, or the quota gap of the behaviour Replicate picks next
   * (the most under; a queued birth counts once, §5c Feed sizing). */
  function waitingOf(quotas, n, queue, prefer) {
    var best = null;
    quotas.forEach(function (q) {
      q.under = Math.max(0, Math.round(q.q * n / 100) - q.n);
      if (q.under > 0 && (!best || q.under > best.under)) best = q;
    });
    // The behaviour Replicate already picks stays next while it still waits.
    var keep = prefer ? quotas.filter(function (q) { return q.id === prefer && q.under > 0; })[0] : null;
    if (keep) best = keep;
    return { waiting: Math.max(queue, best ? best.under : 0), next: best };
  }

  // ── A quota knob's knock-on (B10:1 note 4) ───────────────────────────────
  function step(m, id, dir) {
    var qs = m.quotas.map(function (q) { return { id: q.id, name: q.name, q: q.q, n: q.n }; });
    var me = qs.filter(function (q) { return q.id === id; })[0];
    if (!me) return null;
    if (dir < 0 && me.q < STEP) return null;
    var others = qs.filter(function (q) { return q.id !== id; });
    var share = function (q) { return m.n > 0 ? 100 * q.n / m.n : 0; };
    var other;
    if (dir > 0) {
      // + takes the offset from the most-over behaviour (share above quota).
      other = others.filter(function (q) { return q.q >= STEP; }).sort(function (a, b) { return (share(b) - b.q) - (share(a) - a.q); })[0];
    } else {
      // − gives it to the most-under one.
      other = others.slice().sort(function (a, b) { return (Math.round(b.q * m.n / 100) - b.n) - (Math.round(a.q * m.n / 100) - a.n); })[0];
    }
    if (!other) return null;
    var before = { me: me.q, other: other.q };
    me.q += dir * STEP; other.q -= dir * STEP;
    var w = waitingOf(qs, m.n, m.queue, m.next && m.next.id);
    var out = { quotas: qs, waiting: w.waiting, next: w.next, me: me, other: other, before: before };
    var words = [me.name + ' ' + to(before.me, me.q + '%'), other.name + ' ' + to(before.other, other.q + '%')];
    var under0 = Math.max(0, Math.round(before.me * m.n / 100) - me.n);
    if (me.id !== (w.next && w.next.id) && dir > 0 && under0 > 0 && w.next) {
      words.push(me.name + ' ' + to(Math.max(0, Math.round(before.me * m.n / 100) - me.n), (Math.round(me.q * m.n / 100) - me.n) + ' under') + ', after ' + w.next.name);
    }
    words.push(w.waiting === m.waiting ? 'births waiting ' + m.waiting + ', unchanged' : 'births waiting ' + to(m.waiting, w.waiting));
    if (m.sizing && P()) {
      var a0 = P().feedPlan(m.sizing, { births: true, waiting: m.waiting });
      var a1 = P().feedPlan(m.sizing, { births: true, waiting: w.waiting });
      out.feed = a1;
      if (w.waiting === m.waiting) words.push('Feed +' + pw(a0.kw));
      else words.push('Feed ' + to('+' + pw(a0.kw), '+' + pw(a1.kw)), to(al(a0.alpha), al(a1.alpha)) + ' from you');
    }
    out.words = words.join(SEP);
    return out;
  }
  function applyStep(m, s) {
    if (!s) return Promise.resolve(null);
    return Promise.all([s.me, s.other].map(function (q) {
      return invoke('mcp_config_set', { domain: 'profile', payload: { action: 'weight', id: q.id, weight: q.q } });
    }));
  }

  // ── The read ─────────────────────────────────────────────────────────────
  function readModel() {
    return Promise.all([
      invoke('terminal_replication', {}),
      read('mcp_replicate_status'),
      read('mcp_profiles_get'),
      read('mcp_needs_you'),
      read('mcp_feed_lines', { limit: 60 }),
      read('mcp_orders_status'),
      read('mcp_roster'),
    ]).then(function (r) {
      var rows = (r[6] && r[6].rows) || [];
      var me = window.StructsRef.primary(rows);
      var lines = ((r[4] && r[4].lines) || []).filter(function (l) { return l && (/^replicate$/i.test(str(l.order)) || /\bborn\b|\bReplicate\b|^fed\b/.test(str(l.words))); })
        .sort(function (a, b) { return (b.t_ms || 0) - (a.t_ms || 0); });
      var raw = { rep: r[0], status: r[1], profiles: r[2], needs: (r[3] && r[3].rows) || [], lines: lines, orders: r[5],
        player: me ? me.player_id : '', playerName: me ? window.StructsRef.playerName(me) : '' };
      var st = r[1] || {};
      var subId = str((st.substation && st.substation.id) || (typeof (st.limit && st.limit.where) === 'string' ? st.limit.where : '') || (r[0] && r[0].energy && r[0].energy.substation_id) || '');
      var sized = subId && P() ? P().feedSizing(subId) : Promise.resolve(null);
      return sized.then(function (pv) { raw.sizing = pv && pv.sizing ? pv.sizing : null; return model(raw); });
    });
  }

  // ── The appliance (§6 Replicate; B10:1, 3r, 4) ───────────────────────────
  function spec(m, h, ctx) {
    var after = function () { if (ctx && ctx.refresh) ctx.refresh(); };
    var opts = { host: h.ticketHost, slot: h.slot, player: m.player, as: m.player ? { name: m.playerName, id: m.player } : null,
      onOpen: function () { if (h.body) h.body.classList.add('hidden'); }, onClose: function () { if (h.body) h.body.classList.remove('hidden'); }, onResult: after };
    var running = m.enabled && !m.blocked && m.room > 0;
    var segs = [['room ' + m.room], [m.waiting + ' waiting']];
    if (running) segs.push([m.perRound + ' a round']);
    var scale = Math.max(m.room, m.waiting, 1);
    var nextName = m.next ? m.next.name : '';
    var plan = null, alts = [];
    var feedNow = m.sizing && m.limit && m.limit.what === 'power' && m.waiting > 0 && P();
    if (feedNow) {
      var fp = P().feedPlan(m.sizing, { births: true, waiting: m.waiting, player: m.player });
      plan = { parts: fp.parts, key: 'cmd-enter',
        press: function (how) {
          var X = root.Ticket;
          if (!X) return;
          X.run(P().feedSpec(m.sizing, { births: true, forBirths: true, player: m.player, as: opts.as, slot: h.slot, onResult: after }), how, opts);
        } };
      if (m.sizing.dark && num(m.sizing.dark.kw) > 0) {
        var dp = P().feedPlan(m.sizing, { births: false });
        alts.push({ parts: [P().fmt.PW(dp.dark_kw, '+'), SEP + str(dp.source ? dp.source.name : '') + ' only' + SEP, P().fmt.AV(0), SEP + 'Replicate stays blocked by power'],
          press: function () { var X = root.Ticket; if (X) X.run(P().feedSpec(m.sizing, { births: false, player: m.player, slot: h.slot, onResult: after }), 'click', opts); } });
      }
    } else if (running) {
      plan = { state: ['Auto' + SEP + 'running' + SEP + m.waiting + ' births waiting' + (nextName ? SEP + 'next ' + nextName : '')] };
    } else if (m.next) {
      plan = { parts: ['Replicate +1' + SEP + nextName], key: 'open', plain: true, press: function () { invoke('mcp_replicate', { n: 1 }).then(after, function () { return null; }); } };
    }
    alts.push({ parts: ['Replicate +1' + (nextName ? SEP + nextName : '')], press: function () { invoke('mcp_replicate', { n: 1 }).then(after, function () { return null; }); } });
    alts.push({ parts: ['Queue +10'], press: function () { invoke('mcp_replicate', { n: 10 }).then(after, function () { return null; }); } });
    // Follow-up: Choose behaviour lands on Armada · Behaviours.
    alts.push({ parts: ['Choose behaviour'], opens: true, press: function () { invoke('open_board_window', { section: 'armada/behaviours' }).catch(function () { return null; }); } });
    var more = [];
    if (m.sizing && P()) more.push({ parts: ['Change amount'], opens: true, press: function () { P().feed({ substation: m.sizing.substation.id }, Object.assign({}, opts, { births: true, forBirths: true, key: 'open' })); } });
    more.push({ parts: ['Hold Replicate'], press: function () { invoke('mcp_orders_hold', { scope: { ids: ['replicate'] } }).then(after, function () { return null; }); } });
    var state = m.order ? (m.order.hold ? 'holding' : (m.order.state === 'blocked' ? 'blocked by ' + str(m.order.blocked_by) : str(m.order.state)))
      : (!m.enabled ? 'holding' : (m.blocked ? 'blocked by ' + str(m.limit ? m.limit.what : 'power') : 'running'));
    var sub = ['Auto', state];
    if (m.blocked && m.limit && m.limit.where) sub.push(m.limit.where.label);
    sub.push('set by ' + str(m.order && m.order.set_by && m.order.set_by.actor || 'YOU'));
    var setCfg = function (patch) {
      var next = Object.assign({}, m.cfg, patch);
      return invoke('mcp_config_set', { domain: 'loop', payload: { loop: 'replicate', config: next } }).then(after, function () { return null; });
    };
    var says = 'Replicate. ' + grp(m.n) + ' replicants. Room ' + m.room + ', ' + m.waiting + ' births waiting.' + (m.limit ? ' ' + m.limit.says + '.' : (running ? ' Running.' : ''));
    return {
      title: 'Replicate', key: 'replicate', me: m.player,
      big: { value: grp(m.n), hint: m.ceiling ? ['of ' + grp(m.ceiling) + ' ceiling'] : null, warn: m.blocked },
      meter: { left: segs, warn: m.room === 0, zero: m.room === 0, fill: m.room / scale, tick: m.waiting / scale,
        name: 'Room ' + m.room + ', ' + m.waiting + ' births waiting' + (running ? ', ' + m.perRound + ' a round' : '') },
      limit: m.limit,
      plan: plan, alts: alts, more: more,
      auto: { id: 'replicate', name: 'Replicate', on: m.enabled && !(m.order && m.order.hold), sub: sub,
        toggle: function (on) { setCfg({ enabled: on }); },
        knobs: [{ kind: 'stepper', key: 'ceiling', label: 'Ceiling', value: [V(grp(m.ceiling || 0))],
          down: { name: 'Ceiling down', press: function () { setCfg({ ceiling: Math.max(0, (m.ceiling || 0) - 10) }); } },
          up: { name: 'Ceiling up', press: function () { setCfg({ ceiling: (m.ceiling || 0) + 10 }); } } }] },
      sections: [{ key: 'quotas', label: 'Quotas', render: function (box) { quotaRows(box, m, after); } }],
      lines: m.lines.slice(0, 3),
      says: says,
    };
  }
  function quotaRows(box, m, after) {
    m.quotas.forEach(function (q) {
      var it = box.appendChild(el('div', 'meter'));
      it.setAttribute('role', 'listitem');
      it.setAttribute('data-quota', q.id);
      var share = m.n > 0 ? Math.round(100 * q.n / m.n) : 0;
      var lab = it.appendChild(el('div', 'lab'));
      var words = q.name + SEP + grp(q.n) + SEP + share + '%';
      if (q.under > 0) words += SEP + q.under + ' under';
      if (q.under > 0 && m.next && m.next.id !== q.id) words += SEP + 'next after ' + m.next.name;
      lab.appendChild(el('span', null, words));
      var stp = lab.appendChild(el('span', 'inp stp'));
      stp.appendChild(doc.createTextNode('quota '));
      stp.appendChild(el('span', 'val', q.q + '%'));
      [['down', '−', -1], ['up', '+', 1]].forEach(function (d) {
        var s = step(m, q.id, d[2]);
        var b = stp.appendChild(el('button', 'lb', d[1]));
        b.type = 'button';
        b.setAttribute('aria-label', q.name + ' quota ' + d[0]);
        b.setAttribute('data-step', q.id + ':' + d[0]);
        if (!s) { b.setAttribute('aria-disabled', 'true'); return; }
        var dsc = it.appendChild(el('span', 'sr', s.words));
        dsc.id = 'rp-' + q.id + '-' + d[0];
        b.setAttribute('aria-describedby', dsc.id);
        b.addEventListener('click', function () { applyStep(m, s).then(after, function () { return null; }); });
      });
      stp.addEventListener('keydown', function (e) {
        if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
        e.preventDefault();
        var b = stp.querySelector('[data-step="' + q.id + ':' + (e.key === 'ArrowUp' ? 'up' : 'down') + '"]');
        if (b && b.getAttribute('aria-disabled') !== 'true') b.click();
      });
      var bar = it.appendChild(el('div', 'bar'));
      bar.setAttribute('role', 'img');
      bar.setAttribute('aria-label', words + ', quota ' + q.q + '%');
      if (share > 0) { var i = bar.appendChild(el('i')); i.style.width = Math.min(100, share) + '%'; }
      bar.appendChild(el('b')).style.left = Math.min(100, q.q) + '%';
    });
  }

  var appliance = {
    title: 'Replicate',
    events: ['replication', 'feed-line', 'needs-you-changed', 'orders-changed'],
    every: 15000,
    read: function () { return readModel().then(function (m) { Replicate.last = m; return m; }); },
    spec: function (m, ctx) { return spec(m, ctx.handle, ctx); },
  };
  /* r24 5I: the same appliance inside a room (Industry › Workforce): drawn into
   * `host`, re-read after a result or when asked (handle.refresh). The window's
   * doors are left out: the room is already Command. → Promise<handle|null> */
  function mount(host) {
    var A = root.Appliance;
    if (!A || !host) return Promise.resolve(null);
    var h = A.draw(host, { title: 'Replicate', key: 'replicate' });
    var ctx = { handle: h, kind: 'replicate', needs: 0 };
    ctx.refresh = function () {
      return readModel().then(function (m) {
        Replicate.last = m;
        if (host.isConnected !== false) h.update(spec(m, h, ctx));
        return h;
      }, function () { return h; });
    };
    h.refresh = ctx.refresh;
    return ctx.refresh();
  }
  var Replicate = root.Replicate = { read: readModel, model: model, spec: spec, step: step, appliance: appliance, mount: mount, last: null };
  if (root.Appliance) root.Appliance.register('replicate', appliance);
})(typeof window !== 'undefined' ? window : this);
