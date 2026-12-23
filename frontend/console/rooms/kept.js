/* Structs Desktop — what Armada keeps in its first drawing until it is redesigned (saved versions of the Orders, their
 * history, the doctrine, who guards whom, standing down), and the ways out of a fight that War and the object pages use.
 *
 *   #armada/orders/revisions[/<order id>] · orders/doctrine[/versions] · orders/guards · orders/standdown
 *
 * window.ArmadaRaid: power off, power on, guard, explore, call home. window.ConsoleArmada: the one word for an Order's
 * state and for a behaviour, wherever the Console says one. The rooms themselves are rooms/armada.js, orders.js, behaviours.js.
 */
(function () {
  'use strict';
  const K = window.Kit, S = window.ConsoleServices, Shell = window.Shell;
  const PLAYER = /^1-\d{1,9}$/, PLANET = /^2-\d{1,9}$/, FLEET = /^9-\d{1,9}$/;
  const AMBITS = ['space', 'air', 'land', 'water'];
  const DONE = ['attackerDefeated', 'attackerRetreated', 'raidSuccessful', 'demilitarized'];
  const mem = { revs: 'all' };
  const val = r => (r.status === 'fulfilled' ? r.value : null);
  const say = e => String((e && e.message) || e || 'Unavailable');
  /* Alpha arrives in μAlpha; it is written one way, by the kit. */
  const alpha = (ualpha, t) => K.alpha(ualpha == null || ualpha === '' || !Number.isFinite(Number(ualpha)) ? null : Number(ualpha) / 1e6, t);
  const operator = () => S.accountContext().then(a => (a && PLAYER.test(a.player_id || '') ? a.player_id : null), () => null);
  function when(ms) {
    if (!Number.isFinite(ms) || !ms) return '—';
    const d = new Date(ms), now = new Date();
    const hm = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    if (d.toDateString() === now.toDateString()) return hm;
    return K.up(d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })) + ' ' + hm;
  }
  function show(v) {
    if (v == null) return '—';
    if (typeof v === 'boolean') return v ? 'ON' : 'OFF';
    if (Array.isArray(v)) return v.length ? v.join(', ') : 'NONE';
    if (typeof v === 'object') return JSON.stringify(v);
    return String(v);
  }
  const chip = (text, on, act, mod) => K.name(K.chip(text, on, act, mod), String(text).trim()), put = K.put, LN = K.LN;
  const power = mw => LN(K.watts(mw));
  const head = (label, hash, title, ...rest) => K.row(K.back(label, hash), title && title.nodeType ? title : K.L(title), ...rest);
  const cut = (s, n) => { s = String(s == null ? '' : s); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
  /* A name may be cut, and then carries all of itself as its title. */
  function named(text, n, t) { const full = K.up(text), l = K.L(cut(full, n), t); if (full.length > n) l.title = full; return l; }
  /* The backend's sentences in this window's voice: capitals, an identifier in plain words, DECOY for the role
     the registry still files under its first name, no quotes, no arrows. */
  const voice = s => K.up(plain(s));
  function plain(s, arrows) {
    /* A planet the backend names by id is said by its name (kit.js K.places); an unnamed planet stays its id. */
    return (K.places.words(s).replace(/^·\s*/, '')
      .replace(/\bmin_score\b/gi, 'minimum score').replace(/\bmin_ore\b/gi, 'minimum ore')
      .replace(/\b[a-z]+(?:_[a-z]+)+\b/g, m => m.replace(/_/g, ' '))
      .replace(/\bbait\b/gi, 'decoy').replace(/\((s)\)/g, '$1')
      .replace(/(^|[\s(])['"]([^'"]+)['"](?=[\s,.)]|$)/g, '$1$2')
      .replace(/\s*→\s*/g, arrows ? ' → ' : ' to ').replace(/\s+—\s+/g, ' · '));
  }
  /* A reading that is read whole: it wraps to as many lines as it needs, in a row or in a ticket. */
  function whole(text, t) { const l = K.L(text == null || text === '' ? '—' : text, t); l.classList.add('ar-val'); return l; }
  /* A reading under or beside its label in a narrow box: the label is never cut or broken, the reading goes onto a
     line of its own (and wraps there) when the two do not fit side by side. `v` is words or a node. */
  function fact(k, v, t) {
    const r = K.tight(K.L(k, 'hint')), val = K.el('span', 'ar-v sui-text-label' + (t ? ' sui-text-' + t : ''));
    r.classList.add('ar-kv'); r.firstChild.classList.add('ar-k');
    K.add(val, [v == null || v === '' ? '—' : v]);
    r.append(val);
    return r;
  }
  /* A planet by its name, whole: the name wraps instead of ending in an ellipsis; its id beside it where `room`.
     `own` is a planet of one of ours shown beside that replicant: an unnamed one is its id there (the row already
     says whose it is; "<CALLSIGN>'S PLANET" is on the title). */
  function planet(ctx, id, room, own) {
    if (!id) return '—';
    if (!PLANET.test(id)) return mapLink(ctx, id);
    if (own && !K.places.name(id)) {
      const by = K.places.by(id), a = K.link(id, () => Shell.open(id));
      a.classList.add('sx-place', 'ar-place'); a.dataset.planet = id; a.dataset.named = '';
      a.title = by ? K.up(by) + ' · ' + id : id; a.setAttribute('aria-label', 'Open ' + (by ? by + ', planet ' : '') + id);
      return a;
    }
    const n = K.place(id, null, { link: () => Shell.open(id), says: 'Open ', room: !!room });
    n.classList.add('ar-place');
    return n;
  }
  /* Names. One of ours from the roster (every read of it is kept), anyone else from their card (learn), a planet's
     owner from the planet names the kit holds; '' when nothing knows. */
  const MINE = new Map();
  const fleet = fresh => S.armada(fresh).then(a => { for (const r of [a.primary, ...a.rows]) if (r && r.player_id) MINE.set(r.player_id, r.role === 'primary' ? 'YOU' : r.name || ''); return a; });
  function nameFor(id, hint, planetId) {
    if (hint && hint !== id) return hint;
    if (MINE.get(id)) return MINE.get(id);
    const n = known(id); if (n) return n.name;
    const o = planetId && K.places.owner ? K.places.owner(planetId) : null;
    return o && o.id === id && o.name ? o.name : '';
  }
  /* A log line the way Intel ▸ History writes it (room-intel.js said, idWord, sentence: a local copy, those are not
     exported): the backend's internal words in the Console's, every id by who or what is behind it (the names the
     feed sends with its lines first, then the roster, the cards, the planets), every Alpha amount by the kit. The
     label face, whole: it wraps, nothing is cut. The line as the backend wrote it is the title. */
  /* (The backend's own words for a replicant and for the Cluster are spelt in two pieces here: this file holds
     neither word whole.) */
  const SAY = [[/ → cleared[;,]? \(?falls back to its role(?:'s built-in)?\)?/gi, ' → its role'], [new RegExp('\\bvir' + 'tual player(s?)\\b', 'gi'), 'Replicant$1'], [/\bprofile\b/gi, 'behaviour'], [/\btx\b/gi, 'signing'], [new RegExp('\\bcr' + 'ew\\b', 'gi'), 'Cluster'], [/\bpherals?\b/gi, 'Cluster member'], [/\bweb dashboard\b/gi, 'web board'],
    [/\bmine\/refine tasks?\b/gi, m => (/s$/i.test(m) ? 'mines and refines' : 'mine or refine')]];
  const said = text => SAY.reduce((t, [re, to]) => t.replace(re, to), String(text == null ? '' : text));
  function idWord(id, names) {
    const n = (names && names[id]) || {}, kind = String(id).split('-')[0];
    const own = n.owner ? K.up(Shell.named(n.owner_name || nameFor(n.owner) || n.owner, n.owner)) : '';
    /* (A player the lines name only as the owner of something else is named from there.) */
    if (kind === '1') { const via = n.name ? null : Object.values(names || {}).find(x => x && x.owner === id && x.owner_name), nm = n.name || nameFor(id) || (via ? via.owner_name : ''); return nm ? K.up(Shell.named(nm, id)) : id; }
    if (kind === '0') { const g = n.name || (known(id) || {}).name; return g ? K.up(g) : id; }
    if (kind === '2') { const pn = K.placeText(id, n.name); return pn !== id ? K.up(pn) : own ? own + "'S PLANET" : id; }
    if (kind === '9') return own ? own + ' · FLEET ' + id : id;
    if (kind === '5') return (n.type ? K.structName(n.type) + ' ' : '') + id;
    return id;
  }
  /* An Alpha amount is grams ("25g", "1.20kg"; an older line's "25α" is read as grams first), or an id. */
  const WORD_IN = /(\d[\d,]*(?:\.\d+)?)\s?(\u00b5g|\u03bcg|mg|kg|Mg|Gg|Tg|Pg|g)(?![A-Za-z\u00b5\u03bc])|(?<![\w.-])(\d{1,2}-\d{1,9})(?![\w-])/g;
  function read(text, t, names, arrows) {
    const src = said(plain(text == null || text === '' ? '—' : K.gramsIn(text), arrows)), out = whole('', t);
    let at = 0, m;
    out.textContent = '';
    WORD_IN.lastIndex = 0;
    while ((m = WORD_IN.exec(src))) {
      out.append(src.slice(at, m.index));
      if (m[3]) {
        /* An id whose name the line already says stays an id ("TANK 5-12": never "TANK TANK 5-12"); a name that is
           only there as part of a planet's ("TRENDY'S PLANET") has not been said. */
        const w = idWord(m[3], names), lead = w.split(' · ')[0], esc = lead.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const there = m[3].startsWith('5-') ? src.toUpperCase().includes(w.slice(0, -m[3].length).trim() || lead) : new RegExp('(^|[^\\w-])' + esc + "(?!'S PLANET|[\\w-])", 'i').test(src);
        out.append(w !== m[3] && !/^\d/.test(lead) && there ? m[3] : w);
      }
      else out.append(K.alphaText(m[1] + m[2], t));
      at = m.index + m[0].length;
    }
    out.append(src.slice(at));
    out.dataset.log = '1';
    out.title = K.places.tip(text) || String(text == null ? '' : text).replace(/^·\s*/, '');
    return out;
  }
  /* The first failure of an action lands at the top of the room, in the backend's words. */
  function flash(ctx, e) {
    if (!ctx.alive()) return;
    const old = ctx.host.querySelector('[data-flash]'); if (old) old.remove();
    const a = K.failed(e); a.dataset.flash = '1';
    ctx.host.insertBefore(a, ctx.host.children[1] || null);
  }
  /* A planet or a fleet by name opens its ONE page here (Shell.open); the map is the door beside it. */
  function mapLink(ctx, id, room) {
    if (!id) return '—';
    /* A planet by its name (K.place; the id on its title, beside it where `room`); a fleet by its id. */
    if (PLANET.test(id)) return K.place(id, null, { link: () => Shell.open(id), says: 'Open ', room: !!room, cut: 22 });
    const a = K.link(id, () => Shell.open(id));
    a.setAttribute('aria-label', 'Open ' + id);
    return a;
  }
  /* One of ours by callsign: its page, here. */
  function ownLink(id, name, n, t) {
    const a = K.link(n ? cut(K.up(name || id), n) : K.up(name || id), () => Shell.open(id), t);
    a.firstChild.classList.add('ar-val');
    a.setAttribute('aria-label', 'Open ' + (name || id));
    if (name && name !== id) a.title = K.up(name) + ' · ' + id;
    return a;
  }
  function who(id, name, full) {
    /* Another player's name gives way to their id while names are hidden (M-22). */
    const shown = Shell.named(name || id, id);
    const a = K.link(full ? K.up(shown) : cut(K.up(shown), 22), () => Shell.dossier(id));
    if (full) a.firstChild.classList.add('ar-val');
    a.setAttribute('aria-label', 'Open ' + shown);
    if (shown !== id) a.title = K.up(shown) + ' · ' + id;
    return a;
  }
  /* A ticket for this area: the shell wraps every value; the screen is read again once it is signed. */
  function ticket(ctx, opts) {
    const rows = (opts.rows || []).filter(Boolean).map(r => [r[0], r[1] == null || r[1] === '' ? '—' : r[1], r[2]]);
    return Shell.ticket({ ...opts, rows }).then(ok => { if (ok && ctx.alive()) ctx.refresh(); return ok; });
  }
  function pager(page, size, total, turn) {
    const from = total ? page * size + 1 : 0, to = Math.min(total, (page + 1) * size);
    const r = K.tight(K.L(K.num(from) + '–' + K.num(to) + ' OF ' + K.num(total), 'hint'), K.sp());
    if (page > 0) r.append(K.link('PREVIOUS', () => turn(page - 1)));
    if (to < total) r.append(K.link('NEXT', () => turn(page + 1)));
    return r;
  }


  /* Names for the ids a list shows (M1): the same cards the map and Messages read, eight to a call, each id asked once.
     A player's card carries its guild's tag; a guild's card its name. An id the cards do not know stays an id. */
  const NAMES = new Map(), GUILD = /^0-\d{1,9}$/;
  const known = id => { const n = NAMES.get(id); return n && n.name ? n : null; };
  function learn(ctx, ids, then) {
    const want = [...new Set(ids)].filter(id => (PLAYER.test(id || '') || GUILD.test(id || '')) && !NAMES.has(id));
    if (!want.length || !S.objectSummaries) return;
    for (const id of want) NAMES.set(id, { name: '', tag: '' });
    for (let i = 0; i < want.length; i += 8) {
      Promise.resolve(S.objectSummaries(want.slice(i, i + 8))).then(v => {
        let got = 0;
        for (const c of (v && v.refs) || []) {
          if (!c || !NAMES.has(c.id) || typeof c.title !== 'string' || !c.title.trim() || c.title.trim() === c.id) continue;
          const tag = /^\[([^\]]+)\]/.exec(String(c.subtitle || ''));
          NAMES.set(c.id, { name: c.title.trim(), tag: tag ? tag[1] : '' }); got++;
        }
        if (got && ctx.alive()) then();
      }, () => {});
    }
  }

  /* A block that clears by itself (the loop says it is waiting for something that is on its way) is a wait. */
  const selfClears = o => o.state === 'blocked' && /\bwaiting for\b/i.test(o.blocked_detail || '');
  /* ONE state word per Order: its row, its card and its opened screen all read this. */
  function orderState(o) {
    if (o.state === 'blocked') return selfClears(o) ? ['WAITING', 'default'] : ['BLOCKED', 'destructive'];
    /* The order book files a held Order and a switched-off one under one state; they are two things: HELD has a
       hold on it and resumes, OFF has its switch off. */
    if (o.state === 'holding') return o.hold ? ['HELD', 'warning'] : ['OFF', 'warning'];
    return ['RUNNING', 'default'];
  }
  /* How many Orders stand in each state, by that same word; and the one line that says it
     (`9 RUNNING · 4 OFF · 1 BLOCKED`: running first, then only what is not running; every figure carries its
     word, the same line needs-you writes). */
  function orderTally(orders) {
    const t = { running: 0, waiting: 0, held: 0, off: 0, blocked: 0 };
    for (const o of orders || []) if (o && o.id) t[orderState(o)[0].toLowerCase()]++;
    return t;
  }
  function orderWords(orders) {
    const t = orderTally(orders);
    return [K.num(t.running + t.waiting) + ' RUNNING', t.held ? K.num(t.held) + ' HELD' : '', t.off ? K.num(t.off) + ' OFF' : '', t.blocked ? K.num(t.blocked) + ' BLOCKED' : ''].filter(Boolean).join(' · ');
  }
  const blockedWords = o => K.up(o.name) + ' · ' + voice(o.blocked_detail || ('BLOCKED BY ' + (o.blocked_by || 'UNKNOWN')));
  /* What an Order covers. A ceiling of 0 is no ceiling. */
  function scopeWords(o) {
    const s = String(o.scope || ''), m = /^(\d+) of 0 ceiling$/i.exec(s);
    /* T3: a count of four figures or more carries its comma, as every other count on the screen does. */
    return K.up(m ? m[1] + ' · no ceiling' : s || '—').replace(/(?<![\d-])\d{4,}(?![\d-])/g, n => K.num(Number(n)));
  }
  /* An alert that says all of it: the words wrap to as many lines as they need. */
  function wrapAlert(text, mod, icon) { const a = K.alert(text, mod, icon); a.classList.add('ar-wrap'); return a; }
  function budgetWords(o) {
    const b = o.budget;
    if (!b) return ['—', '—'];
    const unit = K.up(b.unit || 'ACTS/H');
    return [b.limit == null ? 'NO LIMIT' : b.limit + ' ' + unit, (b.used == null ? '—' : b.used) + ' ' + unit.replace(/\/H$/, '')];
  }
  const standDownSet = st => st.orders.filter(o => o.spends_charge && o.state !== 'holding');
  function stopRows(list, verbWord) {
    return [['stops', list.length + (list.length === 1 ? ' ORDER' : ' ORDERS')], ...list.map(o => [o.name, verbWord + ' · ' + scopeWords(o), 'warning'])];
  }
  /* Short labels for the settings each Order carries. */
  const FIELD = {
    enabled: 'ON', refine: 'REFINE', include_primary: 'INCLUDE ME', auto_explore: 'EXPLORE WHEN DRAINED', dry_run: 'PLAN ONLY', include_bait: 'INCLUDE DECOYS',
    include_raiders: 'INCLUDE RAIDERS', include_primary_shooters: 'I MAY FIRE', rivals_first: 'RIVALS FIRST', hunt_only: 'HUNT ONLY', hunt_bots_only: 'REPLICANTS ONLY', hunt_skips_rest: 'SKIP REST',
    difficulty_threshold: 'START AT DIFFICULTY', complete_difficulty: 'FINISH AT DIFFICULTY', interval_secs: 'SCAN EVERY · S', max_shots_per_hour: 'SHOTS PER HOUR', min_score: 'MINIMUM SCORE', posture: 'POSTURE',
    min_send_alpha: 'SEND AT LEAST · ALPHA', keep_reserve_alpha: 'KEEP ON EACH · ALPHA', min_charge: 'CHARGE AT LEAST', max_sends_per_scan: 'SENDS PER SCAN', max_grants_per_scan: 'GRANTS PER SCAN',
    max_concurrent_raids: 'RAIDS AT ONCE', min_ore: 'ORE AT LEAST', give_up_after_mins: 'RECALL AFTER · MIN',
  };
  /* Sweep now: the plan is read first, the ticket signs exactly that plan. */
  async function sweepNow(ctx, op, status) {
    put(status, K.loading('READING THE SWEEP'));
    try {
      const cfg = await S.orderSettings('sweep');
      const args = { keep_reserve: cfg.keep_reserve_alpha, min_send: cfg.min_send_alpha, min_charge: cfg.min_charge, include_bait: cfg.include_bait };
      const plan = await S.sweepPreview(undefined, args);
      if (!ctx.alive()) return;
      if (!plan || plan.to_owner_id !== op || !Array.isArray(plan.entries) || !Array.isArray(plan.skipped)) throw Error('Sweep destination or roster changed.');
      if (!plan.entries.length) { put(status, K.alert('NOTHING TO SWEEP · ' + plan.skipped.length + ' SKIPPED', 'default', 'info')); return; }
      status.replaceChildren();
      const total = plan.entries.reduce((n, r) => n + Number(r.amount_ualpha || 0), 0);
      await ticket(ctx, {
        title: 'Sweep', rows: [['to', op], ['from', plan.entries.length + ' REPLICANTS'], ['sends', alpha(total, 'primary')], ['skipped', String(plan.skipped.length)], ['each keeps', K.alpha(cfg.keep_reserve_alpha)], ['charge', 'RESETS ON ' + plan.entries.length + ' SENDERS', 'warning'], ['power', 'NO CHANGE']],
        verb: 'SWEEP NOW',
        sign: async () => {
          const r = await S.sweepNow(undefined, args, plan.entries);
          if (!r || !r.job_id || !Number.isInteger(r.accepted)) throw Error('Sweep acknowledgement unavailable.');
          return { message: 'SWEEP ACCEPTED · ' + r.accepted + ' SENDS' };
        },
      });
    } catch (e) { if (ctx.alive()) put(status, K.failed(e)); }
  }

  function standDown(ctx) {
    ctx.load(() => Promise.all([S.orders(), operator()]), ([st, op]) => {
      if (!st || !Array.isArray(st.orders)) throw Error('Orders were not returned.');
      const stops = standDownSet(st), keeps = st.orders.filter(o => !stops.includes(o));
      const line = (o, word, mod) => K.bxrow(K.L(K.up(o.name)), K.sp(), K.B(word, mod));
      const queued = st.signing && st.signing.queued != null ? [['queued acts dropped', String(st.signing.queued)]] : [];
      return [head('ORDERS', '#armada/orders', 'STAND DOWN'),
        K.grid(2, K.sec('STOPS · ' + stops.length, stops.length ? stops.map(o => line(o, 'STOPS', 'warning')) : K.empty('NOTHING TO STOP')),
          K.sec('KEEPS ITS STATE · ' + keeps.length, keeps.map(o => line(o, o.state === 'holding' ? orderState(o)[0] : 'STAYS', o.state === 'holding' ? 'warning' : 'default')))),
        K.row(K.L(st.signing && st.signing.queued != null ? st.signing.queued + ' ACTS QUEUED TO SIGN' : '', 'hint'), K.sp(), K.btn('CANCEL', 'secondary', '#armada/orders'),
          K.disable(K.btn('STAND DOWN', 'destructive', () => ticket(ctx, {
            title: 'Stand down', rows: [...stopRows(stops, 'STOPS'), ...queued], verb: 'STAND DOWN', tone: 'destructive',
            sign: async () => { const r = await S.standDown(); if (!r || !Array.isArray(r.held)) throw Error('Stand down acknowledgement unavailable.'); return { message: r.held.length + ' STOOD DOWN · ' + (r.dropped_writes || 0) + ' QUEUED ACTS DROPPED' }; },
          })), !op || !stops.length))];
    }, 'READING ORDERS');
  }

  /* Undo or redo one revision, through the ticket: every change whole, what the Order covers and may spend.
     No reading prices a revision in Alpha or power: those two rows say so with a dash. */
  /* (The limit on what an Order may sign in an hour has one name: the LIMITS card's.) */
  const LEAF = { max_tx_per_hour: 'signing limit · per hour' };
  const leaf = c => { const k = String(c.path).split('.').pop(); return LEAF[k] || k.replace(/_/g, ' '); };
  function reviseTicket(ctx, op, rev, action, o) {
    return ticket(ctx, {
      title: (action === 'undo' ? 'Restore ' : 'Redo ') + (rev.order || rev.order_id),
      rows: [['revision', String(rev.rev)], ['order', rev.order || rev.order_id],
        ...(rev.changes || []).map(c => [leaf(c), action === 'undo' ? show(c.to) + ' → ' + show(c.from) : show(c.from) + ' → ' + show(c.to), 'primary']),
        ['covers', o ? scopeWords(o) : '—'], ['limit', o ? budgetWords(o)[0] : '—'], ['spends charge', o ? (o.spends_charge ? 'YES' : 'NO') : '—'], ['alpha', '—'], ['power', '—']],
      verb: action === 'undo' ? 'RESTORE' : 'REDO',
      sign: async () => { const r = await S.reviseOrder({ operator: op, order: rev.order_id, action, revision: rev }); return { message: 'REVISION ' + r.rev + ' WRITTEN' }; },
    });
  }
  function revisions(ctx, only) {
    ctx.load(() => Promise.all([S.orderHistory(only || undefined), operator(), S.orders().catch(() => null)]), ([h, op, st]) => {
      if (!h || !Array.isArray(h.revisions)) throw Error('Revisions unavailable.');
      const box = K.stack(), orderOf = id => (st && Array.isArray(st.orders) ? st.orders.find(o => o.id === id) : null);
      let on = 0, page = 0;
      const kind = r => (r.actor === 'YOU' ? 'mine' : r.actor === 'AGENT' ? 'agent' : 'automatic');
      function paint() {
        const rows = h.revisions.filter(r => mem.revs === 'all' || kind(r) === mem.revs), view = rows.slice(page * 8, page * 8 + 8), sel = view[on];
        const top = head('ORDERS', only ? '#armada/settings/' + only : '#armada/settings', 'REVISIONS' + (only ? ' · ' + K.up(only) : ''), K.sp(),
          ...[['all', 'ALL'], ['mine', 'MINE'], ['agent', 'AGENT'], ['automatic', 'AUTOMATIC']].map(([id, label]) => chip(label, mem.revs === id, () => { mem.revs = id; on = 0; page = 0; paint(); })));
        if (!rows.length) { put(box, top, K.empty('NO REVISIONS YET')); return; }
        const table = K.table([['WHEN', 20], ['ORDER', 22], ['CHANGE', 42], ['BY', 16]], view.map(r => [when(r.at_ms), K.up(r.order || r.order_id), read(r.words, '', h.names, true), K.up(r.actor)]), { on, onRow: i => { on = i; paint(); } });
        const side = K.sec(when(sel.at_ms) + ' · ' + K.up(sel.order || sel.order_id),
          (sel.changes || []).map(c => fact(K.up(leaf(c)), K.up(show(c.from) + ' → ' + show(c.to)))),
          fact('BY', K.up(sel.actor)), sel.undone_by != null ? fact('UNDONE BY', 'REV ' + sel.undone_by, 'warning') : null);
        for (const action of ['undo', 'redo']) {
          if (!sel[action]) continue;
          const b = K.btn(action === 'undo' ? 'RESTORE' : 'REDO', 'secondary', () => reviseTicket(ctx, op, sel, action, orderOf(sel.order_id)));
          b.style.alignSelf = 'stretch';
          side.lastChild.append(K.disable(b, !op));
        }
        put(box, top, K.grid('minmax(0, 1fr) 200px', K.col(table, pager(page, 8, rows.length, p => { page = p; on = 0; paint(); })), side));
      }
      paint();
      return box;
    }, 'READING REVISIONS');
  }

  /* ── Struct acts from Armada: guard, stop guarding, power off several, power on ──────────────────────────
     A planet's own reading (mcp_raid_state) says who guards whom (`protects`), what each struct draws (its type's
     build draw, in watts) and what each act costs (the type's charges). Every act signs as the struct's owner
     through the map's own door (mcp_struct_act), or the chain-act preview where one exists (power off several). */
  const invoke = (command, args) => {
    const core = window.__TAURI__ && window.__TAURI__.core;
    return core ? core.invoke(command, args || {}) : Promise.reject(new Error('Desktop connection unavailable.'));
  };
  /* The façade answers in prose; a refusal that came back as text is a refusal (players.rs act_text_is_failure). */
  async function structAct(owner, action, args) {
    if (!PLAYER.test(String(owner || ''))) throw Error('An exact player ID is required.');
    const r = await invoke('mcp_struct_act', { player: owner, exactPlayer: true, action, args });
    const t = String(r == null ? '' : r).trim();
    if (/^error:|^blocked:/i.test(t) || / failed|refused|rejected/i.test(t)) throw Error(t);
    return { message: t.split('\n')[0] || 'SENT' };
  }
  const typeOf = (s, u) => ((s && s.struct_types) || {})[String(u && u.type_id)] || {};
  const unitName = (s, u) => (u ? K.structName(u.type_name || typeOf(s, u).class_name || typeOf(s, u).type_name || u.id) : '—');
  /* Charge as the chain spends it: any charged act empties the battery. Enough is judged on the battery's levels. */
  function chargeRow(need, have) {
    if (!need) return ['CHARGE', 'NONE', 'primary'];
    const short = have != null && K.charge(have) < K.charge(need);
    return ['CHARGE', need + ' · HAVE ' + (have == null ? '—' : have) + ' · EMPTIES', short ? 'destructive' : ''];
  }
  /* The owner's power as the HUD writes it ("141M/166M": load over capacity, in watts): what is spare, signed. */
  function netPower(s) {
    const m = /^\s*([\d.,]+)\s*([kKMGT]?)W?\s*\/\s*([\d.,]+)\s*([kKMGT]?)W?\s*$/.exec(String(s && s.owner_energy != null ? s.owner_energy : ''));
    if (!m) return null;
    const mul = { '': 1, k: 1e3, K: 1e3, M: 1e6, G: 1e9, T: 1e12 }, n = t => Number(String(t).replace(/,/g, ''));
    const net = n(m[3]) * mul[m[4]] - n(m[1]) * mul[m[2]];
    return Number.isFinite(net) ? net : null;
  }
  /* Watts (the snapshot's unit) said the kit's way (K.watts takes milliwatts). */
  /* Watts (the snapshot's unit) in words, for a ticket row or a sentence. */
  const W_ = w => { const n = Number(w), a = Math.abs(n); if (!Number.isFinite(n)) return '—'; return a >= 1e6 ? (n / 1e6).toFixed(2) + ' MW' : a >= 1e3 ? (n / 1e3).toFixed(2) + ' KW' : Math.round(n) + ' W'; };
  const drawOf = (s, u) => Number(typeOf(s, u).build_draw) || 0;
  const live = u => u && !u.destroyed && u.built !== false;
  const guardedBy = (s, u) => s.structs.filter(x => live(x) && x.protects === u.id);
  /* What goes off first when the owner must give power back: online structs by draw, the Command Ship never. */
  function shedPlan(s) {
    const cmd = s.structs.find(u => u.is_command && u.owner === s.owner), net = netPower(s);
    const need = net == null ? null : Math.max(0, (cmd && live(cmd) && cmd.online === false ? drawOf(s, cmd) : 0) - net);
    const can = s.structs.filter(u => u.owner === s.owner && live(u) && u.online !== false && !u.is_command && drawOf(s, u) > 0).sort((a, b) => drawOf(s, b) - drawOf(s, a));
    const pick = [];
    let freed = 0;
    if (need) for (const u of can) { if (freed >= need) break; pick.push(u); freed += drawOf(s, u); }
    return { cmd, net, need, can, pick, freed };
  }
  /* Powers off what the plan picks: the app's preview, then its sign, in one click (powering on undoes it, and it costs no charge). */
  async function shedNow(ctx, s, plan, status, again, b) {
    if (b) K.disable(b, true);
    put(status, K.loading('SENDING'));
    try {
      const p = await S.structsPowerOffPreview(plan.pick.map(u => u.id));
      if (!ctx.alive()) return;
      if (!p || !p.ok) throw Error((p && p.problems && p.problems[0]) || 'Power off refused.');
      await p.sign();
      if (!ctx.alive()) return;
      const note = 'POWERED OFF · ' + plan.pick.length;
      put(status, K.alert(note, 'default', 'success'));
      if (again) again(note);
    } catch (e) { if (ctx.alive()) { put(status, K.failed(e)); if (b) K.disable(b, false); } }
  }
  function powerOnTicket(ctx, s, u) {
    const t = typeOf(s, u), net = netPower(s), raid = s.raid_status && !DONE.includes(s.raid_status);
    return ticket(ctx, {
      title: 'Power on · ' + unitName(s, u),
      rows: [['YOU', net == null ? '—' : net >= 0 ? 'ONLINE · ' + W_(net) + ' SPARE' : W_(-net) + ' OVER', net != null && net < drawOf(s, u) ? 'warning' : 'primary'], ['IT DRAWS', W_(drawOf(s, u))],
        u.is_command && raid ? ['THE RAID', 'CAN\'T WIN WHILE ONLINE', 'primary'] : null, u.is_command ? ['YOUR FLEET', 'CAN MOVE AGAIN', 'primary'] : null, chargeRow(t.activate_charge, s.owner_charge)],
      verb: 'POWER ON',
      sign: () => S.structSwitch(s.owner, u.id, true).then(r => ({ message: typeof r === 'string' ? r.split('\n')[0] : 'POWERED ON' })),
    });
  }
  /* GUARD: whom the guard protects is fixed; which of the owner's ships guards is picked here. */
  function guardTicket(ctx, s, target) {
    const can = s.structs.filter(u => u.owner === target.owner && u.category === 'fleet' && live(u) && u.online !== false && u.id !== target.id);
    if (!can.length) return ticket(ctx, { title: 'Guard · ' + unitName(s, target), rows: [['PROTECTS', unitName(s, target) + ' · ' + K.up(target.ambit || '—')]], refused: 'NO SHIP OF THEIRS CAN GUARD IT', verb: 'GUARD' });
    can.sort((a, b) => (a.ambit === target.ambit ? 0 : 1) - (b.ambit === target.ambit ? 0 : 1) || (a.protects ? 1 : 0) - (b.protects ? 1 : 0));
    let g = can[0];
    const pick = K.el('select', 'sui-text-label ar-lead');
    pick.setAttribute('aria-label', 'Guard');
    for (const u of can) { const o = K.el('option', null, unitName(s, u) + ' · ' + K.up(u.ambit || '—')); o.value = u.id; pick.append(o); }
    const cell = () => { const l = K.L('—'); l.classList.add('ar-val'); return l; }, now = cell(), blocks = cell(), counters = cell(), charge = cell();
    const fill = () => {
      const t = typeOf(s, g), was = g.protects ? s.structs.find(x => x.id === g.protects) : null, same = g.ambit === target.ambit, c = chargeRow(t.defend_change_charge, s.owner_charge);
      now.textContent = was ? unitName(s, was) : 'NOTHING';
      blocks.textContent = same ? 'YES · BOTH IN ' + K.up(target.ambit || '') : 'NO · NOT IN ' + K.up(target.ambit || '—');
      blocks.className = 'sui-text-label ar-val' + (same ? ' sui-text-primary' : ' sui-text-warning');
      counters.textContent = Number(t.counter_attack) > 0 || Number(t.counter_attack_same_ambit) > 0 ? 'YES · ' + (Number(t.counter_attack) || Number(t.counter_attack_same_ambit)) + ' A SHOT' : 'NO';
      charge.textContent = c[1]; charge.className = 'sui-text-label ar-val' + (c[2] ? ' sui-text-' + c[2] : '');
    };
    pick.addEventListener('change', () => { g = can.find(u => u.id === pick.value) || g; fill(); });
    fill();
    return ticket(ctx, {
      title: 'Guard · ' + unitName(s, target),
      rows: [['WHOSE', K.up(nameFor(target.owner, target.owner === s.owner ? s.owner_name : '', s.planet_id) || target.owner)], ['GUARD', pick, 'accent'], ['PROTECTS', unitName(s, target) + ' · ' + K.up(target.ambit || '—')],
        ['NOW GUARDS', now], ['BLOCKS', blocks], ['COUNTERS', counters], ['YOU', s.owner_overloaded ? 'OVERLOADED' : 'ONLINE', s.owner_overloaded ? 'destructive' : 'primary'], ['CHARGE', charge]],
      verb: 'GUARD',
      sign: () => structAct(target.owner, 'defend', { defender_id: g.id, protected_id: target.id }),
    });
  }
  function stopTicket(ctx, s, guard) {
    const t = typeOf(s, guard), ward = s.structs.find(x => x.id === guard.protects), rest = ward ? guardedBy(s, ward).filter(x => x.id !== guard.id) : [];
    return ticket(ctx, {
      title: 'Stop guarding · ' + unitName(s, guard),
      rows: [['STOPS GUARDING', ward ? unitName(s, ward) : guard.protects || '—'], ward ? [unitName(s, ward) + ' THEN', rest.length ? rest.length + ' GUARD' + (rest.length > 1 ? 'S' : '') + ' LEFT' : 'NO GUARD IN ' + K.up(ward.ambit || '—'), rest.length ? '' : 'warning'] : null,
        ['YOU', s.owner_overloaded ? 'OVERLOADED' : 'ONLINE', s.owner_overloaded ? 'destructive' : 'primary'], chargeRow(t.defend_change_charge, s.owner_charge)],
      verb: 'STOP GUARDING', tone: 'destructive',
      sign: () => structAct(guard.owner, 'defense_clear', { defender_id: guard.id }),
    });
  }
  /* A hull by its name, whole, the way to its page. */
  function hull(s, u) {
    const a = K.link(unitName(s, u), () => Shell.open(u.id));
    a.firstChild.classList.add('ar-val'); a.setAttribute('aria-label', 'Open ' + unitName(s, u) + ' ' + u.id); a.title = unitName(s, u) + ' · ' + u.id;
    return a;
  }
  /* A hull's health as the kit's battery, a chunk a point (ten at most); short of full, the reading before it, toned by
     state: warning, a third or less destructive. Unread: nothing. */
  function hbat(u) {
    const now = Number(u && u.health), mx = Number(u && u.max_health);
    if (!Number.isFinite(now) || !(mx > 0)) return null;
    const n = Math.min(10, mx), filled = Math.round(Math.max(0, Math.min(now, mx)) * n / mx);
    const b = K.el('span', 'sui-battery ar-hbat');
    for (let i = 0; i < n; i++) b.append(K.el('span', 'sui-battery-chunk' + (i < filled ? ' sui-mod-filled' : '')));
    const box = K.tight(now < mx ? K.L(now + '/' + mx, now * 3 <= mx ? 'destructive' : 'warning') : null, b);
    box.classList.add('ar-health'); box.setAttribute('role', 'img'); box.setAttribute('aria-label', 'Health ' + now + ' of ' + mx);
    return box;
  }
  /* Defend, opened: who guards whom across your planets and your replicants' (a page of planets at a time), BLOCK
     when guard and ward share an ambit, else COUNTER; what is left unguarded, by ambit; your own gaps with GUARD. */
  function guardTable(ctx, web) {
    const body = K.col(K.loading('READING THE GUARDS')), card = K.sec('GUARD TABLE', body), PAGE = 4, reads = new Map(), status = K.col();
    let roster = null;
    if (web) web.then(v => { if (v && ctx.alive()) { roster = v; if (places.length) load(); } });
    card.dataset.card = 'guards';
    let places = [], page = 0;
    const AMB = ['space', 'air', 'land', 'water'];
    function paint(view, snaps) {
      const rows = [], gaps = { space: 0, air: 0, land: 0, water: 0 }, mine = [];
      let block = 0;
      view.forEach((p, i) => {
        const s = snaps[i];
        if (!s || !Array.isArray(s.structs)) return;
        for (const u of s.structs) {
          if (!live(u) || u.owner !== p.owner) continue;
          if (u.protects) {
            const ward = s.structs.find(x => x.id === u.protects), same = !!ward && ward.ambit === u.ambit;
            if (same) block++;
            /* #18: every hull by its name, in the accent of a way to its page; the guard's health as the battery at the
               end of its cell, its reading only when short of full, so the warning sits on the health, never the name. */
            const gcell = K.tight(hull(s, u), K.sp(), hbat(u));
            gcell.classList.add('ar-guard');
            rows.push([p.primary ? K.L('YOU') : ownLink(p.owner, p.name, 16), gcell, ward ? hull(s, ward) : whole(u.protects), K.L(same ? 'BLOCK' : 'COUNTER', same ? 'primary' : ''),
              K.link('STOP', () => stopTicket(ctx, s, u), 'destructive')]);
          } else if (!guardedBy(s, u).length && !u.defended) {
            if (AMB.includes(u.ambit)) gaps[u.ambit]++;
            if (p.primary) mine.push([s, u]);
          }
        }
      });
      /* A page of planets at a time; its own words, apart from the log's pager under it. */
      const total = places.length, from = page * PAGE;
      const line = total > PAGE ? K.tight(K.L('PLANETS ' + (from + 1) + '–' + Math.min(total, from + PAGE) + ' OF ' + total, 'hint'), K.sp(),
        page > 0 ? K.link('EARLIER PLANETS', () => { page--; load(); }) : null, from + PAGE < total ? K.link('MORE PLANETS', () => { page++; load(); }) : null) : null;
      /* Across the roster when the guard web is read (R4), else what the planets of this page hold. */
      const t = roster && roster.totals;
      if (t) for (const a of AMB) gaps[a] = Number((t.unguarded_by_ambit || {})[a]) || 0;
      const gapsN = t ? Number(t.unguarded) || 0 : AMB.reduce((n, a) => n + gaps[a], 0), guardsN = t ? Number(t.guards) || 0 : rows.length;
      const tag = card.querySelector('.sui-section-tag');
      if (tag) tag.textContent = t ? 'GUARD TABLE · ' + rows.length + ' OF ' + K.num(guardsN) : 'GUARD TABLE';
      put(body, K.tight(K.L('GUARDS ' + K.num(guardsN), 'hint'), K.L(K.num(t ? t.block : block) + ' BLOCK', 'hint'), K.L('UNGUARDED ' + K.num(gapsN), gapsN ? 'warning' : 'hint'), t ? K.L('ACROSS ' + K.num(roster.players) + ' PLAYERS', 'hint') : null),
        rows.length ? K.table([['OWNER', 21], ['GUARD · HEALTH', 34], ['PROTECTS', 19], ['ROLE', 16], ['', 10]], rows) : K.empty('NO GUARD STANDS'),
        K.sec('UNGUARDED · BY AMBIT', K.grid(4, ...AMB.map(a => K.col(K.tight(K.sic(a), K.L(K.up(a), 'hint')), K.L(String(gaps[a]), gaps[a] ? 'warning' : ''))))),
        mine.length ? K.sec('YOURS', ...mine.slice(0, 6).map(([s, u]) => K.tight(whole(unitName(s, u)), K.L(K.up(u.ambit || ''), 'hint'), K.sp(), K.link('GUARD', () => guardTicket(ctx, s, u))))) : null,
        line, status);
    }
    function load() {
      const view = places.slice(page * PAGE, page * PAGE + PAGE);
      put(body, K.loading('READING THE GUARDS'));
      Promise.all(view.map(p => (reads.has(p.planet) ? reads.get(p.planet) : Promise.resolve(S.raidState(p.planet)).then(v => (v && v.snapshot) || null, () => null).then(v => { reads.set(p.planet, v); return v; }))))
        .then(snaps => { if (ctx.alive()) paint(view, snaps); });
    }
    fleet().then(a => {
      if (!ctx.alive()) return;
      places = [a.primary, ...a.rows].filter(r => r && r.planet_id && !r.err).map(r => ({ owner: r.player_id, name: r.role === 'primary' ? 'YOU' : r.name || r.player_id, planet: r.planet_id, primary: r.role === 'primary' }));
      if (!places.length) { put(body, K.empty('NO PLANET OF YOURS')); return; }
      load();
    }).catch(e => { if (ctx.alive()) put(body, K.failed(e)); });
    return card;
  }
  /* The ways out of a fight, for War: what goes off first, the Command Ship back on, a guard, a new planet, the call home. */
  window.ArmadaRaid = { shedPlan, powerOff: shedNow, powerOn: powerOnTicket, guard: guardTicket, explore: exploreTicket, callOff: async (ctx, raid, status) => callOff(ctx, raid, await operator(), status) };

  function doctrine(ctx, versions) {
    if (versions) return doctrineVersions(ctx);
    ctx.load(() => Promise.allSettled([S.doctrine('14d'), S.raidSettings(), S.protection(), S.warTargets('all', 0, 500), operator()]), rs => {
      const [d, rc, pr, t, op] = rs.map(val);
      if (!rc) throw Error(say(rs[1].reason));
      const cfg = rc.config, ver = d && d.version, status = K.col();
      const draft = { posture: cfg.posture, rivals_first: cfg.rivals_first, hunt_only: cfg.hunt_only, hunt_bots_only: cfg.hunt_bots_only, protect: pr ? pr.protect_own : null };
      const top = head('ORDERS', '#armada/settings/raid', 'DOCTRINE', ver ? K.B('VERSION ' + ver.v) : null, K.sp(), K.link('OLDER VERSIONS', '#armada/orders/doctrine/versions'), K.link('TEST IN SIM', '#sim'));
      /* Reach, from Raid's scan: where the targets' Command Ships sit and how many raiders have a shot into that ambit. */
      const left = K.stack();
      if (t && Array.isArray(t.rows)) {
        const by = AMBITS.map(a => { const rows = t.rows.filter(r => r.reach && r.reach.ambit === a); return { a, targets: rows.length, raiders: rows.length ? rows[0].reach.raiders : null, of: rows.length ? rows[0].reach.of : null }; });
        left.append(K.sec('REACH', K.table([['', 10], ['AMBIT', 24], ['REACH', 26], ['TARGETS', 20], ['EDGE', 20]], by.map(x => [K.sic(x.a), K.up(x.a),
          x.raiders == null ? '—' : x.raiders + ' OF ' + x.of, String(x.targets), !x.targets ? K.B('NONE') : x.raiders ? K.B('REACH') : K.B('BLIND', 'destructive')]))));
        for (const x of by) if (x.targets && x.raiders === 0) left.append(K.alert('NO RAIDER REACHES ' + K.up(x.a), 'warning', 'info'));
      } else left.append(K.sec('REACH', K.empty('NO SCAN TO READ')));
      if (ver) left.append(K.sec('IN FORCE', K.kv('VERSION', String(ver.v)), K.kv('SINCE', when(ver.at_ms)), K.kv('BY', K.up(ver.by || '—')), read(ver.words || '—', 'hint', null, true)));
      const right = K.stack(
        K.sec('POSTURE', K.radios('ar-doc-posture', rc.postures.map(p => [p.posture, K.up(p.posture)]), draft.posture, v => { draft.posture = v; })),
        K.sec('RULES', pr ? K.chk('PROTECT MY OWN', draft.protect, on => { draft.protect = on; }) : null, K.chk('RIVALS FIRST', draft.rivals_first, on => { draft.rivals_first = on; }),
          K.chk('HUNT ONLY', draft.hunt_only, on => { draft.hunt_only = on; }), K.chk('REPLICANTS ONLY', draft.hunt_bots_only, on => { draft.hunt_bots_only = on; })));
      const save = K.btn(ver ? 'SAVE VERSION ' + (ver.v + 1) : 'SAVE', 'primary', () => {
        const rows = [];
        if (pr && draft.protect !== pr.protect_own) rows.push(['protect my own', show(draft.protect)]);
        for (const k of ['posture', 'rivals_first', 'hunt_only', 'hunt_bots_only']) if (draft[k] !== cfg[k]) rows.push([FIELD[k] || k, show(cfg[k]) + ' → ' + show(draft[k])]);
        if (!rows.length) { put(status, K.alert('NOTHING CHANGED', 'default', 'info')); return; }
        status.replaceChildren();
        ticket(ctx, {
          title: 'Doctrine', rows, verb: 'SAVE',
          sign: async () => {
            if (pr && draft.protect !== pr.protect_own) await S.saveProtection(pr, draft.protect, ctx.alive);
            if (['posture', 'rivals_first', 'hunt_only'].some(k => draft[k] !== cfg[k])) {
              const next = { ...cfg, posture: draft.posture, rivals_first: draft.rivals_first, hunt_only: draft.hunt_only };
              const preset = draft.posture !== cfg.posture && rc.postures.find(p => p.posture === draft.posture);
              if (preset) for (const k of ['min_ore', 'min_score', 'give_up_after_mins']) if (Number.isFinite(preset[k])) next[k] = preset[k];
              await S.saveRaidSettings('raid', op, cfg, next, ctx.alive);
            }
            if (draft.hunt_bots_only !== cfg.hunt_bots_only) await S.saveRaidSettings('patrol', op, cfg, { ...cfg, hunt_bots_only: draft.hunt_bots_only }, ctx.alive);
            return { message: 'DOCTRINE SAVED' };
          },
        });
      });
      return [top, K.grid('minmax(0, 1fr) 236px', left, right), status, K.row(K.sp(), K.btn('REVERT', 'secondary', ctx.refresh), K.disable(save, !op))];
    }, 'READING DOCTRINE');
  }
  function doctrineVersions(ctx) {
    ctx.load(() => Promise.all([S.doctrineVersions(), operator()]), ([d, op]) => {
      if (!d || !Array.isArray(d.versions)) throw Error('Doctrine versions unavailable.');
      const top = head('DOCTRINE', '#armada/orders/doctrine', 'VERSIONS');
      if (!d.versions.length) return [top, K.empty('NO VERSIONS YET')];
      const box = K.stack();
      let on = 0;
      function paint() {
        const sel = d.versions[on];
        const b = K.btn('RESTORE VERSION ' + sel.v, 'secondary', () => ticket(ctx, {
          title: 'Restore doctrine', rows: [['version', String(sel.v)], ['from', when(sel.at_ms)], ['by', sel.by || '—']], verb: 'RESTORE',
          sign: async () => { const r = await S.doctrineRestore(sel.v); return { message: 'VERSION ' + (r && r.v != null ? r.v : '') + ' IN FORCE' }; },
        }));
        put(box, top, K.table([['VERSION', 14], ['WHEN', 22], ['BY', 14], ['WHAT', 50]], d.versions.map(v => [K.L(String(v.v), v.current ? 'primary' : ''), when(v.at_ms), K.up(v.by || '—'), read(v.words || '—', '', null, true)]), { on, onRow: i => { on = i; paint(); } }),
          (sel.lines || []).map(l => read(l, 'hint', null, true)), K.row(K.sp(), sel.current ? K.B('IN FORCE', 'solid') : K.disable(b, !op)));
      }
      paint();
      return box;
    }, 'READING VERSIONS');
  }

  const beh = r => r.behaviour || r.profile || r.role || '';
  /* A behaviour is called by its profile's own display name; the built-in the registry files as "bait" is the Decoy. */
  function labelOf(profiles, id) {
    const p = profiles.find(x => x.id === id);
    return K.up(p ? String(p.label || p.id).split(' — ')[0] : id === 'bait' ? 'decoy' : id || '—');
  }
  /* A replicant with no planet explores one (PlanetExplore, signed by its held key): through the ticket. */
  async function exploreTicket(ctx, r) {
    let can = false;
    try { can = await S.canExplore(r.player_id); } catch (e) { can = false; }
    if (!ctx.alive()) return false;
    const rows = [['REPLICANT', K.up(r.name || r.player_id)], ['NEW PLANET', 'FULL OF ORE', 'primary'], ['CHARGE', 'NONE', 'primary']];
    if (!can) return Shell.ticket({ title: 'Explore', rows, refused: 'THIS REPLICANT CANNOT EXPLORE NOW' });
    return ticket(ctx, { title: 'Explore', rows, verb: 'EXPLORE', sign: async () => { const v = await S.explorePlayer(r.player_id), t = typeof v === 'string' ? v : v && (v.message || v.summary); return { message: t && String(t).trim() ? String(t).split('\n')[0] : 'EXPLORING' }; } });
  }
  /* ── Raids ────────────────────────────────────────────────────────────── */
  async function callOff(ctx, raid, op, status) {
    put(status, K.loading('READING THE RAID'));
    try {
      const pv = await S.previewRaidReturn(raid.fleet_id);
      if (!ctx.alive()) return;
      if (!pv || pv.act !== 'raid_call_off') throw Error('Return preview unavailable.');
      if (pv.refusal) { put(status, wrapAlert(K.up(pv.refusal.words || 'NO RAID TO CALL OFF'))); return; }
      if (pv.fleet !== raid.fleet_id || pv.planet !== raid.planet_id || !Array.isArray(pv.effect)) throw Error('The raid changed. Read Raids again.');
      status.replaceChildren();
      await ticket(ctx, {
        title: 'Call off raid', rows: [['fleet', raid.fleet_id], ['leaves', K.placeText(raid.planet_id, null, true)], ...pv.effect.map(e => [e.label, String(e.value), e.warn ? 'warning' : '']), ['signs', pv.signs_words || '—']], verb: 'CALL OFF', tone: 'destructive',
        sign: async () => {
          const r = await S.returnRaidFleet({ fleet: raid.fleet_id, planet: raid.planet_id, operator: op, preview: pv }, ctx.alive);
          if (!r || r.ok !== true) throw Error((r && r.refusal && r.refusal.words) || 'Return outcome unavailable. Check the fleet before trying again.');
          return { message: (r.result && r.result.words) || 'FLEET RETURNING' };
        },
      });
    } catch (e) { if (ctx.alive()) put(status, K.failed(e)); }
  }
  /* The pages kept as they were. */
  function guards(ctx) {
    ctx.host.append(head('DEFEND', '#armada/settings/defend', 'WHO GUARDS WHOM'), guardTable(ctx, S.guardWeb ? Promise.resolve(S.guardWeb()).then(v => (v && v.totals ? v : null), () => null) : null));
  }
  const PAGES = { revisions: (ctx, rest) => revisions(ctx, rest[0]), standdown: standDown, doctrine: (ctx, rest) => doctrine(ctx, rest[0] === 'versions'), guards };
  Shell.orderState = orderState; Shell.orderWords = orderWords;
  window.ConsoleArmada = { orderState, orderTally, orderWords, behaviourOf: r => beh(r), behaviourLabel: (profiles, id) => labelOf(profiles || [], id),
    PAGES, sweepNow, reviseTicket, plain, say: read, when, blockedWords, FIELD, operator };
})();
