/* Structs Desktop — Armada: Orders, Roster, Targets, Replicate, Behaviours, Raids.
 *
 * Routes (all under #armada):
 *   orders · orders/<order id> · orders/revisions[/<order id>] · orders/standdown · orders/doctrine[/versions]
 *   targets · raid/<planet>/<raider> (the raid ticket over Targets) · orders/targets (alias of targets)
 *   roster · roster/by/<behaviour> · roster/<primary id>/<behaviour>/<sort> · roster/retune[/<replicant id>]
 *   roster/<replicant id> (old address: the player's page, ORDERS tab, in place)
 *   replicate · replicate/ceiling · replication[/queue|/create] (alias)
 *   behaviours[/<id>[/copy]] · behaviour/<id> (alias)
 *   raids · raids/planet/<id> · raids/fleet/<id> (#spectator… arrives here)
 * A name (player, planet, fleet, struct) opens its ONE page here (Shell.open); every act signs through Shell.ticket.
 * window.ArmadaRaid.ticket(planet, {lead}) is THE raid ticket, for any room (Sim's RAID FOR REAL).
 */
(function () {
  'use strict';
  const K = window.Kit, S = window.ConsoleServices, Shell = window.Shell;
  const SUBS = [['orders', 'ORDERS'], ['roster', 'ROSTER'], ['targets', 'TARGETS'], ['replicate', 'REPLICATE'], ['behaviours', 'BEHAVIOURS'], ['raids', 'RAIDS']];
  const OWNS = { behaviour: 'behaviours', replication: 'replicate', raid: 'orders', sweep: 'orders', station: 'roster', trace: 'roster', production: 'roster', appearance: 'roster' };
  const PLAYER = /^1-\d{1,9}$/, PLANET = /^2-\d{1,9}$/, FLEET = /^9-\d{1,9}$/;
  const AMBITS = ['space', 'air', 'land', 'water'];
  const DONE = ['attackerDefeated', 'attackerRetreated', 'raidSuccessful', 'demilitarized'];
  /* What survives a route inside the room: the roster's selection and view. */
  const mem = { picked: null, sel: new Set(), become: null, roster: { q: '', group: '', page: 0, sort: '', desc: false, size: 0, all: false }, targets: { filter: 'picked', page: 0, chosen: false, trim: 0, fitted: '', plot: false }, revs: 'all' };

  const val = r => (r.status === 'fulfilled' ? r.value : null);
  const say = e => String((e && e.message) || e || 'Unavailable');
  const uuid = () => (window.crypto && window.crypto.randomUUID ? window.crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16)));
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
  const wkv = (k, v, t) => K.kv(k, v && v.nodeType ? v : whole(v, t), t);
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
  /* Lines for a log, newest first: nested ones too; the same words within a minute and a half are one event printed
     twice (History's rule), and only the first is kept. */
  const idsIn = lines => [...new Set(lines.flatMap(l => String(l.words || '').match(/(?<![\w.-])[01]-\d{1,9}(?![\w-])/g) || []))];
  function logLines(lines) {
    const flat = [];
    (function visit(list) { for (const l of list || []) { if (l && l.words) flat.push(l); if (l && Array.isArray(l.lines)) visit(l.lines); } })(lines);
    flat.sort((a, b) => (b.t_ms || 0) - (a.t_ms || 0));
    return flat.filter((l, i) => !(i && flat[i - 1].words === l.words && Math.abs((flat[i - 1].t_ms || 0) - (l.t_ms || 0)) < 90000));
  }
  /* The first failure of an action lands at the top of the room, in the backend's words. */
  function flash(ctx, e) {
    if (!ctx.alive()) return;
    const old = ctx.host.querySelector('[data-flash]'); if (old) old.remove();
    const a = K.failed(e); a.dataset.flash = '1';
    ctx.host.insertBefore(a, ctx.host.children[1] || null);
  }
  /* The map window of a planet or fleet: WATCH ON THE MAP and the row's map door. */
  function openMap(ctx, id) { try { Promise.resolve(Shell.map(id)).catch(e => flash(ctx, e)); } catch (e) { flash(ctx, e); } }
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
  const door = (id, name) => K.door('', null, () => Shell.talk(id), 'Messages · ' + (name || K.placeText(id, null, true)));
  /* A ticket for this area: the shell wraps every value; the screen is read again once it is signed. */
  function ticket(ctx, opts) {
    const rows = (opts.rows || []).filter(Boolean).map(r => [r[0], r[1] == null || r[1] === '' ? '—' : r[1], r[2]]);
    return Shell.ticket({ ...opts, rows }).then(ok => { if (ok && ctx.alive()) ctx.refresh(); return ok; });
  }
  /* An inline write: the button is off while it is in flight; then the room re-reads. */
  function saver(ctx, button, status, write) {
    return async () => {
      K.disable(button, true);
      put(status, K.loading('SAVING'));
      try { await write(); if (ctx.alive()) ctx.refresh(); }
      catch (e) { if (ctx.alive()) { put(status, K.failed(e)); K.disable(button, false); } }
    };
  }
  /* The battery mirrors the game's ChargeCalculator: thresholds 0 1 2 3 5 8. */
  const level = K.charge;
  function pager(page, size, total, turn) {
    const from = total ? page * size + 1 : 0, to = Math.min(total, (page + 1) * size);
    const r = K.tight(K.L(K.num(from) + '–' + K.num(to) + ' OF ' + K.num(total), 'hint'), K.sp());
    if (page > 0) r.append(K.link('PREVIOUS', () => turn(page - 1)));
    if (to < total) r.append(K.link('NEXT', () => turn(page + 1)));
    return r;
  }

  /* As many 21px rows as the room shows without scrolling, under and over `used` px of everything else on the screen. */
  function fitRows(ctx, used, least) {
    const body = ctx.host.closest ? ctx.host.closest('.sx-body') || ctx.host : ctx.host, h = body.clientHeight || 0;
    return h ? Math.max(least || 6, Math.min(60, Math.floor((h - used) / 21))) : 15;
  }
  /* A table whose rows are picked with the pointer keeps its rows as rows (their cells keep their headings for
     assistive tech): the row's own control is in its first cell (pickCell), the pointer may press anywhere on it. */
  function pickRows(table, pick, on) {
    table.classList.add('ar-list');
    table.querySelectorAll('tbody tr').forEach((tr, i) => {
      tr.classList.add('ar-pickable');
      if (i === on) { tr.classList.add('sx-on'); tr.setAttribute('aria-current', 'true'); }
      tr.addEventListener('click', e => { if (!e.target.closest('a,button,input,label')) pick(i); });
    });
    return table;
  }
  function pickCell(node, label, on, pick) {
    const a = K.el('a', 'ar-pickcell'); a.href = '#'; a.setAttribute('role', 'button'); a.setAttribute('aria-pressed', String(!!on)); a.setAttribute('aria-label', label);
    a.addEventListener('click', e => { e.preventDefault(); pick(); });
    K.add(a, [node]);
    return a;
  }

  /* A day and a time, always both: a list that spans days never mixes a bare time with dated rows. */
  function stamp(ms) {
    if (!Number.isFinite(ms) || !ms) return '—';
    const d = new Date(ms);
    return K.up(d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })) + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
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
  /* A guild by its name, the id on its title. */
  function guildLink(id) {
    if (!id) return '—';
    const n = known(id), a = K.link(n ? cut(K.up(n.name), 16) : id, () => Shell.dossier(id));
    a.title = n ? K.up(n.name) + ' · ' + id : id;
    a.setAttribute('aria-label', 'Open ' + (n ? n.name : id));
    return a;
  }

  /* ── Orders ───────────────────────────────────────────────────────────── */
  const ROOMS = [['industry', 'INDUSTRY'], ['military', 'MILITARY'], ['system', 'SYSTEM']];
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
  /* #12: an Order's state as it is drawn: RUNNING is the quiet state, hint text; a badge only on what needs a look
     (HELD, OFF, WAITING, BLOCKED). → [node, the class list it goes back to]. */
  function stateMark(o) {
    const [word, mod] = orderState(o);
    const n = word === 'RUNNING' ? K.L(word, 'hint') : K.B(word, mod);
    return [n, n.className];
  }
  const blockedWords = o => K.up(o.name) + ' · ' + voice(o.blocked_detail || ('BLOCKED BY ' + (o.blocked_by || 'UNKNOWN')));
  const blockedAlert = o => (selfClears(o) ? wrapAlert(blockedWords(o), 'default', 'info') : wrapAlert(blockedWords(o)));
  /* What an Order covers. A ceiling of 0 is no ceiling. */
  function scopeWords(o) {
    const s = String(o.scope || ''), m = /^(\d+) of 0 ceiling$/i.exec(s);
    /* T3: a count of four figures or more carries its comma, as every other count on the screen does. */
    return K.up(m ? m[1] + ' · no ceiling' : s || '—').replace(/(?<![\d-])\d{4,}(?![\d-])/g, n => K.num(Number(n)));
  }
  /* An alert that says all of it: the words wrap to as many lines as they need. */
  function wrapAlert(text, mod, icon) { const a = K.alert(text, mod, icon); a.classList.add('ar-wrap'); return a; }
  /* T4: an Order has one name on every screen; in the three-across list a long one takes a second line. */
  const rowName = o => K.up(o.name);
  function budgetWords(o) {
    const b = o.budget;
    if (!b) return ['—', '—'];
    const unit = K.up(b.unit || 'ACTS/H');
    return [b.limit == null ? 'NO LIMIT' : b.limit + ' ' + unit, (b.used == null ? '—' : b.used) + ' ' + unit.replace(/\/H$/, '')];
  }
  function lastAct(o) {
    const a = o.last_act;
    if (!a) return '—';
    return a.t_ms ? K.ago(a.t_ms) + ' AGO' : voice(a.words);
  }
  /* Hold or resume one Order, through the ticket. */
  function holdOrder(ctx, op, o) {
    const action = o.state === 'holding' ? 'resume' : 'hold';
    return ticket(ctx, {
      title: (action === 'hold' ? 'Hold ' : 'Resume ') + o.name,
      rows: [['order', o.name], ['now', orderState(o)[0]], ['covers', scopeWords(o)], ...(action === 'hold' ? [['spends charge', o.spends_charge ? 'YES' : 'NO']] : [])],
      verb: action === 'hold' ? 'HOLD' : 'RESUME', tone: action === 'hold' ? 'destructive' : '',
      sign: async () => {
        const r = await S.changeOrder({ operator: op, order: JSON.parse(JSON.stringify(o)), action });
        return { message: action === 'hold' ? 'HELD · ' + (r.dropped_writes == null ? '—' : r.dropped_writes) + ' QUEUED ACTS DROPPED' : 'RESUMED' };
      },
    });
  }
  function holdButton(ctx, op, o, short) {
    if (o.state === 'holding' && !o.hold) return null;
    const b = K.btn((o.state === 'holding' ? 'RESUME' : 'HOLD') + (short ? '' : ' ' + K.up(o.name)), 'secondary', () => holdOrder(ctx, op, o));
    return K.disable(b, !op);
  }

  /* An Order's own switch as one button (owner 2026-12-19: the overview said OFF and nothing turned it on). It saves
     exactly what the settings card's ON box saves (the same re-read, the same checks), flipping only `enabled`. A held
     Order resumes instead (holdButton); an Order with no switch of its own here (Patrol, or one set on another page)
     gets none. */
  function switchButton(ctx, op, o, status) {
    const spec = SETTINGS[o.id], on = o.state !== 'holding', combat = o.id === 'raid';
    if (o.state === 'holding' && o.hold) return null;
    /* An Order switched on another page (Infuse, Replicate, the Cluster's two) gets the door to that switch, said as the act. */
    if (!spec && ELSEWHERE[o.id]) {
      const d = K.btn((on ? 'TURN OFF IN ' : 'TURN ON IN ') + ELSEWHERE[o.id][0], on ? 'secondary' : 'primary', ELSEWHERE[o.id][1]);
      d.dataset.switch = o.id;
      return d;
    }
    if (!spec || !spec[0].includes('enabled')) return null;
    const b = K.btn(on ? 'TURN OFF' : 'TURN ON', on ? 'secondary' : 'primary', () => saver(ctx, b, status, async () => {
      const before = combat ? (await S.raidSettings()).config : await S.orderSettings(o.id);
      const draft = { ...JSON.parse(JSON.stringify(before)), enabled: !on };
      return combat ? S.saveRaidSettings(o.id, op, before, draft, ctx.alive) : S.saveOrderSettings(o.id, op, before, draft, ctx.alive);
    })());
    b.dataset.switch = o.id;
    b.setAttribute('aria-label', (on ? 'Turn off ' : 'Turn on ') + o.name);
    return K.disable(b, !op);
  }

  /* What an act on many Orders stops: counted on its button, and shown on the rows while the button is under the pointer or the focus. */
  const standDownSet = st => st.orders.filter(o => o.spends_charge && o.state !== 'holding');
  const holdAllSet = st => st.orders.filter(o => o.state !== 'holding');
  function stopRows(list, verbWord) {
    return [['stops', list.length + (list.length === 1 ? ' ORDER' : ' ORDERS')], ...list.map(o => [o.name, verbWord + ' · ' + scopeWords(o), 'warning'])];
  }
  function ordersMain(ctx) {
    ctx.load(() => Promise.all([S.orders(), operator()]), ([st, op]) => {
      if (!st || !Array.isArray(st.orders)) throw Error('Orders were not returned.');
      if (!st.orders.length) return K.empty('NO ORDERS YET');
      const box = K.stack();
      function paint() {
        const sel = st.orders.find(o => o.id === mem.picked) || st.orders[0], badges = new Map();
        const groups = ROOMS.map(([room, label]) => {
          const rows = st.orders.filter(o => (o.room || 'system') === room);
          if (!rows.length) return null;
          const count = orderWords(rows);
          const top = K.tight(K.L(label, 'primary'), K.sp(), whole(count, 'hint'));
          top.dataset.group = room;
          return K.col(top, rows.map(o => {
            const [word] = orderState(o), [badge, cls] = stateMark(o), r = K.bxrow(K.L(rowName(o), o === sel ? 'primary' : ''), K.sp(), badge);
            r.classList.add('ar-order-row');
            badges.set(o.id, [badge, word, cls]);
            if (o === sel) r.classList.add('sx-on');
            r.setAttribute('aria-label', o.name + ', ' + word);
            r.tabIndex = 0; r.setAttribute('role', 'button'); r.dataset.order = o.id;
            const pick = () => { mem.picked = o.id; paint(); };
            r.addEventListener('click', pick);
            r.addEventListener('keydown', e => { if (e.key === 'Enter') pick(); });
            return r;
          }));
        });
        const [limit, used] = budgetWords(sel);
        const cell = (k, v) => K.col(K.L(k, 'hint'), v && v.nodeType ? v : whole(v));
        const said = (sel.last_act && sel.last_act.words) || sel.waits || '';
        const turned = K.col(), turn = switchButton(ctx, op, sel, turned) || (sel.state === 'holding' && sel.hold ? holdButton(ctx, op, sel, true) : null);
        const detail = K.sec(K.up(sel.name),
          K.grid(4, cell('COVERS', scopeWords(sel)), cell('LIMIT', limit), cell('THIS HOUR', used), cell('LAST ACT', lastAct(sel))),
          K.tight(stateMark(sel)[0], said ? read(said, 'hint') : null, K.sp(),
            K.link('REVISIONS', '#armada/orders/revisions/' + sel.id), K.link('OPEN', '#armada/orders/' + encodeURIComponent(sel.id)), turn, turned));
        detail.dataset.card = sel.id;
        /* What the picked Order did last, under it: the room below the list is its log. */
        const lines = fitRows(ctx, 400, 1), log = lines >= 4 ? K.sec(K.up(sel.name) + ' · ACTS', activity(ctx, sel, lines)) : null;
        if (log) log.dataset.log = sel.id;
        const alerts = st.orders.filter(o => o.state === 'blocked').map(blockedAlert);
        /* The ambient preview: the rows a button would stop say STOPS while it is pointed at. */
        const ambient = (b, list) => {
          const on = () => { for (const o of list) { const x = badges.get(o.id); if (x) { x[0].textContent = 'STOPS'; x[0].className = 'sui-badge sui-mod-warning'; } } };
          const off = () => { for (const [x, w, cls] of badges.values()) { x.textContent = w; x.className = cls; } };
          /* Once pressed, the focus a closed ticket hands back is not a preview: the rows say their own states again
             until the button is pointed at or focused anew. */
          let pressed = false;
          b.addEventListener('click', () => { pressed = true; off(); });
          b.addEventListener('mouseenter', on);
          b.addEventListener('focus', () => { if (!pressed) on(); });
          b.addEventListener('mouseleave', off);
          b.addEventListener('blur', () => { pressed = false; off(); });
          b.title = list.map(o => K.up(o.name)).join(' · ');
          return b;
        };
        const down = standDownSet(st), all = holdAllSet(st), queued = st.signing && st.signing.queued != null ? [['queued acts dropped', String(st.signing.queued)]] : [];
        const foot = K.row(K.sp(), holdButton(ctx, op, sel),
          st.orders.some(o => o.hold) ? K.disable(K.btn('RESUME ALL', 'secondary', () => ticket(ctx, {
            title: 'Resume all', rows: [['held', st.orders.filter(o => o.hold).length + ' ORDERS'], ...st.orders.filter(o => o.hold).map(o => [o.name, 'RESUMES · ' + scopeWords(o)])], verb: 'RESUME ALL',
            sign: async () => { const r = await S.resumeAll(); if (!r || !Array.isArray(r.resumed)) throw Error('Resume acknowledgement unavailable.'); return { message: r.resumed.length + ' RESUMED' }; },
          })), !op) : null,
          ambient(K.btn('STAND DOWN · STOPS ' + down.length, 'secondary', '#armada/orders/standdown'), down),
          ambient(K.disable(K.btn('HOLD ALL · STOPS ' + all.length, 'destructive', () => ticket(ctx, {
            title: 'Hold all orders', rows: [...stopRows(all, 'HOLDS'), ...queued], verb: 'HOLD ALL', tone: 'destructive',
            sign: async () => { const r = await S.holdAll(); if (!r || !Array.isArray(r.held)) throw Error('Hold acknowledgement unavailable.'); return { message: r.held.length + ' HELD · ' + (r.dropped_writes || 0) + ' QUEUED ACTS DROPPED' }; },
          })), !op || !all.length), all));
        put(box, K.grid(3, ...groups), detail, ...alerts, foot, log);
      }
      paint();
      return box;
    }, 'READING ORDERS');
    /* The desktop app names a change; the room re-reads. */
    const ev = window.__TAURI__ && window.__TAURI__.event;
    if (ev && ev.listen) {
      let stop = null, gone = false;
      Promise.resolve(ev.listen('orders-changed', () => { if (ctx.alive() && !document.querySelector('.sx-float')) ctx.refresh(); })).then(f => { if (gone) f(); else stop = f; }, () => {});
      ctx.cleanup(() => { gone = true; if (stop) stop(); });
    }
  }

  /* Short labels for the settings each Order carries. */
  const FIELD = {
    enabled: 'ON', refine: 'REFINE', include_primary: 'INCLUDE ME', auto_explore: 'EXPLORE WHEN DRAINED', dry_run: 'PLAN ONLY', include_bait: 'INCLUDE DECOYS',
    include_raiders: 'INCLUDE RAIDERS', include_primary_shooters: 'I MAY FIRE', rivals_first: 'RIVALS FIRST', hunt_only: 'HUNT ONLY', hunt_bots_only: 'REPLICANTS ONLY', hunt_skips_rest: 'SKIP REST',
    difficulty_threshold: 'START AT DIFFICULTY', complete_difficulty: 'FINISH AT DIFFICULTY', interval_secs: 'SCAN EVERY · S', max_shots_per_hour: 'SHOTS PER HOUR', min_score: 'MINIMUM SCORE', posture: 'POSTURE',
    min_send_alpha: 'SEND AT LEAST · ALPHA', keep_reserve_alpha: 'KEEP ON EACH · ALPHA', min_charge: 'CHARGE AT LEAST', max_sends_per_scan: 'SENDS PER SCAN', max_grants_per_scan: 'GRANTS PER SCAN',
    max_concurrent_raids: 'RAIDS AT ONCE', min_ore: 'ORE AT LEAST', give_up_after_mins: 'RECALL AFTER · MIN',
  };
  const SETTINGS = {
    harvest: [['enabled', 'refine', 'include_primary', 'auto_explore'], ['difficulty_threshold', 'interval_secs']],
    build: [['enabled', 'include_primary'], ['complete_difficulty', 'interval_secs']],
    defend: [['enabled', 'include_bait', 'include_raiders'], ['interval_secs']],
    response: [['enabled', 'include_primary_shooters'], ['max_shots_per_hour', 'interval_secs']],
    sweep: [['enabled', 'dry_run', 'include_bait'], ['keep_reserve_alpha', 'min_send_alpha', 'min_charge', 'max_sends_per_scan', 'interval_secs']],
    delegation: [['enabled', 'dry_run'], ['max_grants_per_scan', 'interval_secs']],
    raid: [['enabled', 'rivals_first', 'hunt_only'], ['max_concurrent_raids', 'min_ore', 'give_up_after_mins']],
    patrol: [['hunt_bots_only', 'hunt_skips_rest'], []],
  };
  const ELSEWHERE = { replicate: ['REPLICATE', '#armada/replicate'], infuse: ['ENERGY', '#energy'], cluster_work: ['WORK', '#cluster/cluster'], cluster_sign: ['WORK', '#cluster/cluster'] };

  /* The settings card of an opened Order: reads its own, saves, re-reads. */
  function settingsCard(ctx, o, op) {
    const spec = SETTINGS[o.id], combat = o.id === 'raid' || o.id === 'patrol';
    const body = K.col(K.loading('READING SETTINGS')), card = K.sec('SETTINGS', body);
    (async () => {
      let before, postures = [];
      try {
        if (combat) { const r = await S.raidSettings(); before = r.config; postures = r.postures; } else before = await S.orderSettings(o.id);
      } catch (e) { if (ctx.alive()) put(body, K.failed(e)); return; }
      if (!ctx.alive()) return;
      const draft = JSON.parse(JSON.stringify(before)), status = K.col();
      const paint = () => {
        const kids = [];
        for (const k of spec[0]) kids.push(K.chk(FIELD[k], draft[k] === true, on => { draft[k] = on; }));
        if (o.id === 'response' || o.id === 'raid') kids.push(K.L('MODE', 'hint'), K.radios('ar-mode', [['advise', 'ADVISE'], ['auto', 'BY ITSELF']], draft.autonomy, v => { draft.autonomy = v; }));
        if (o.id === 'raid') kids.push(K.L('POSTURE', 'hint'), K.radios('ar-posture', postures.map(p => [p.posture, K.up(p.posture)]), draft.posture, v => {
          draft.posture = v;
          const preset = postures.find(p => p.posture === v);
          for (const k of ['min_ore', 'min_score', 'give_up_after_mins']) if (preset && Number.isFinite(preset[k])) draft[k] = preset[k];
          paint();
        }));
        for (const k of spec[1]) kids.push(K.L(FIELD[k], 'hint'), K.step(draft[k], FIELD[k], v => { draft[k] = v; }, 0));
        if (o.id === 'patrol') {
          const f = K.input('Hunted guilds', 'GUILD IDS', (draft.hunt_guilds || []).join(' '), v => { draft.hunt_guilds = v.split(/[\s,]+/).filter(Boolean); });
          kids.push(K.L('HUNT GUILDS', 'hint'), f);
        }
        const save = K.btn('SAVE', 'secondary', () => saver(ctx, save, status, () => (combat
          ? S.saveRaidSettings(o.id, op, before, draft, ctx.alive)
          : S.saveOrderSettings(o.id, op, before, draft, ctx.alive)))());
        save.style.alignSelf = 'stretch';
        /* W6: SAVE is the first thing in the card, so it is on the screen with the settings' first line. */
        put(body, K.disable(save, !op), status, ...kids.flat());
      };
      paint();
    })();
    return card;
  }
  function limitCard(ctx, o, op) {
    const body = K.col(K.loading('READING LIMIT')), card = K.sec('LIMITS', body);
    S.orderLimits().then(rows => {
      if (!ctx.alive()) return;
      const before = rows.find(r => r.id === o.id);
      if (!before) { put(body, K.empty('NO LIMIT OF ITS OWN')); return; }
      let none = before.limit === null;
      const status = K.col(), step = K.step(before.limit == null ? 0 : before.limit, 'Signing limit, acts per hour', null, 0, 4294967295);
      const save = K.btn('SAVE LIMIT', 'secondary', () => saver(ctx, save, status, () => S.saveOrderLimit(o.id, op, before.limit, none ? null : Math.round(Number(step.field.value) || 0), ctx.alive))());
      save.style.alignSelf = 'stretch';
      /* D14: an Order may carry a cap of its own (Response's shots, Co-sign's signs: the figure at the top of the
         page) beside the limit on what it may sign in an hour, which is the one set here. Each is named. */
      const own = o.budget && o.budget.limit != null && o.budget.limit !== before.limit ? fact('ITS OWN LIMIT', budgetWords(o)[0]) : null;
      if (own) own.dataset.own = '1';
      put(body, K.disable(save, !op), status, own, K.L('SIGNING LIMIT · PER HOUR', 'hint'), step, K.chk('NO LIMIT', none, on => { none = on; }), fact('SIGNED THIS HOUR', String(before.used)));
    }, e => { if (ctx.alive()) put(body, K.failed(e)); });
    return card;
  }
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

  /* SWEEP NOW on the Sweep order: shut until the plan is read, and shut with nothing over the line (the rule
     Assets ▸ Sweep keeps: a shut button says NOTHING TO SWEEP, never SWEEP NOW). */
  function sweepButton(ctx, op, status) {
    const go = K.btn('SWEEP NOW', 'primary', () => sweepNow(ctx, op, status), true);
    go.classList.add('ar-sweep-now');
    if (!op) return go;
    S.orderSettings('sweep').then(cfg => S.sweepPreview(undefined, { keep_reserve: cfg.keep_reserve_alpha, min_send: cfg.min_send_alpha, min_charge: cfg.min_charge, include_bait: cfg.include_bait })).then(plan => {
      if (!ctx.alive() || !plan || !Array.isArray(plan.entries)) return;
      if (plan.entries.length) K.disable(go, false); else go.textContent = 'NOTHING TO SWEEP';
    }, () => {});
    return go;
  }

  function orderOpened(ctx, id) {
    ctx.load(() => Promise.all([S.orders(), operator()]), ([st, op]) => {
      if (!st || !Array.isArray(st.orders)) throw Error('Orders were not returned.');
      const o = st.orders.find(r => r.id === id);
      if (!o) return [head('ORDERS', '#armada/orders', K.up(id)), K.empty('NO SUCH ORDER')];
      mem.picked = o.id;
      const [limit, used] = budgetWords(o), status = K.col();
      const top = head('ORDERS', '#armada/orders', K.up(o.name), stateMark(o)[0], K.sp());
      /* #17: a blocked Raid says DOCTRINE once, as the button beside its alert; the header keeps TARGETS. */
      if (o.id === 'raid' || o.id === 'patrol') K.add(top, [K.link('TARGETS', '#armada/targets'), o.state === 'blocked' && o.id === 'raid' ? null : K.link('DOCTRINE', '#armada/orders/doctrine')]);
      top.append(K.link('REVISIONS', '#armada/orders/revisions/' + o.id));
      { const sw = switchButton(ctx, op, o, status); if (sw) top.append(sw); }
      if (o.id === 'sweep') top.append(sweepButton(ctx, op, status));
      const hb = holdButton(ctx, op, o, true); if (hb) top.append(hb);
      const hour = st.last_hour && Array.isArray(st.last_hour.rows) ? st.last_hour.rows.find(r => r.id === o.id) : null;
      /* R4: Defend reads who guards whom across the whole roster once (mcp_guard_web): GUARDS and UNGUARDED stand in the
         stats, and the guard table counts from it. */
      const web = o.id === 'defend' && S.guardWeb ? Promise.resolve(S.guardWeb()).then(v => (v && v.totals ? v : null), () => null) : null;
      const stats = K.grid(4, K.stat('COVERS', scopeWords(o)), K.stat('THIS HOUR', used, limit === 'NO LIMIT' ? limit : 'OF ' + limit),
        K.stat('LAST ACT', lastAct(o)), K.stat('SET BY', K.up((o.set_by && o.set_by.actor) || '—'), o.set_by && o.set_by.at_ms ? when(o.set_by.at_ms) : ''));
      if (web) web.then(v => {
        if (!v || !ctx.alive()) return;
        const t = v.totals, by = t.unguarded_by_ambit || {}, worst = AMBITS.filter(a => by[a] > 0).sort((a, b) => by[b] - by[a])[0];
        const g = K.stat('GUARDS', K.num(t.guards), K.num(t.block) + ' BLOCK'), u = K.stat('UNGUARDED', K.num(t.unguarded), worst ? K.num(by[worst]) + ' IN ' + K.up(worst) : '');
        g.dataset.stat = 'guards'; u.dataset.stat = 'unguarded';
        stats.children[2].replaceWith(g); stats.children[3].replaceWith(u);
      });
      const left = K.stack(), right = K.stack(), set = K.stack();
      /* #17: the block is said once, in its alert, and the way out stands beside it: DOCTRINE (MIN ORE, MIN SCORE). */
      if (o.state === 'blocked') {
        const a = blockedAlert(o);
        if (o.id === 'raid') { const line = K.row(a, K.btn('DOCTRINE', 'secondary', '#armada/orders/doctrine')); line.classList.add('ar-block'); line.dataset.block = o.id; left.append(line); }
        else left.append(a);
      } else if (o.hold) left.append(K.alert('HELD BY ' + K.up(o.hold.by || '—') + ' · ' + when(o.hold.at_ms), 'warning', 'info'));
      if (o.waits) left.append(wrapAlert('WAITS · ' + voice(o.waits), 'default', 'info'));
      if (o.id === 'harvest') left.append(harvestTable(ctx));
      if (o.id === 'defend') left.append(guardTable(ctx, web));
      if (o.id === 'raid') right.append(...raidFacts(ctx, o));
      if (o.id === 'defend') right.append(defendCover(ctx, o, st));
      left.append(activity(ctx, o));
      right.append(lastChange(ctx, o, op, st));
      /* W6: the settings and the limit have a column of their own, so SAVE is never under the facts. */
      if (SETTINGS[o.id]) set.append(settingsCard(ctx, o, op));
      else if (ELSEWHERE[o.id]) set.append(K.sec('SETTINGS', K.link('OPEN ' + ELSEWHERE[o.id][0], ELSEWHERE[o.id][1])));
      if (S.orderLimits) set.append(limitCard(ctx, o, op));
      if (hour) right.append(K.sec('LAST HOUR', fact('SIGNED', String(hour.signed)), fact('REFUSED', String(hour.refused), hour.refused ? 'warning' : ''),
        hour.won ? fact('WON', voice(hour.won.words), 'primary') : null, hour.lost ? fact('LOST', voice(hour.lost.words), 'destructive') : null));
      /* Defend's guard table needs the room (canvas Armada-Defend): its facts go under its settings, in one column. */
      if (o.id === 'defend') set.append(...right.childNodes);
      const cols = o.id === 'defend' ? K.grid('minmax(0, 1fr) 204px', left, set) : K.grid('minmax(0, 1fr) 216px 216px', left, right, set);
      cols.classList.add('ar-order'); right.classList.add('ar-order-facts'); set.classList.add('ar-order-set');
      if (o.id === 'defend') cols.classList.add('ar-order-defend');
      return [top, status, stats, cols];
    }, 'READING ORDER');
  }
  /* An Order's acts from the feed: who and what by name (T1), in the Console's words (T2), a page at a time, and the
     hundred before these when this hundred is read through (W6). */
  function activity(ctx, o, size) {
    const body = K.col(K.loading('READING ACTS')), PAGE = 100, st = { until: null, page: 0 };
    const block = o.state === 'blocked' && o.blocked_detail ? voice(o.blocked_detail) : '', restates = l => !!block && voice(l.words).includes(block);
    body.classList.add('ar-fill');
    size = size || 10;
    function load() {
      put(body, K.loading('READING ACTS'));
      Promise.resolve(st.until == null ? S.orderActivity(o.name) : S.feed({ actor: 'ORDER ' + o.name, limit: PAGE, until_ms: st.until })).then(r => {
        if (!ctx.alive()) return;
        if (!r || !Array.isArray(r.lines) || r.error) throw Error((r && r.error) || 'Activity unavailable.');
        const flat = logLines(r.lines), names = r.names || {}, full = r.lines.length >= PAGE - 10, oldest = flat.reduce((m, l) => Math.min(m, Number(l.t_ms) || m), Infinity);
        const newest = st.until != null ? K.link('NEWEST', () => { st.until = null; st.page = 0; load(); }) : null;
        if (!flat.length) { put(body, K.empty(st.until != null ? 'NOTHING OLDER' : 'NO ACTS YET'), newest ? K.tight(K.sp(), newest) : null); return; }
        function paint() {
          const view = flat.slice(st.page * size, st.page * size + size), line = pager(st.page, size, flat.length, p => { st.page = p; paint(); });
          /* Past this hundred: the hundred before it. */
          if ((st.page + 1) * size >= flat.length && full && Number.isFinite(oldest)) line.append(K.link('OLDER', () => { st.until = oldest - 1; st.page = 0; load(); }));
          if (newest) line.append(newest);
          /* #17: the line that says the block the alert already says is not said in warning a second time. */
          const t = K.table([['WHEN', 18], ['ACT', 82]], view.map(l => [when(l.t_ms), read(l.words, l.severity === 'important' && !restates(l) ? 'warning' : '', names)]));
          put(body, t, line);
          learn(ctx, idsIn(view).filter(id => !names[id] && !nameFor(id)), paint);
        }
        paint();
      }).catch(e => { if (ctx.alive()) put(body, K.failed(e)); });
    }
    load();
    return body;
  }
  /* What `mine_eta_s` / `refine_eta_s` say (roster_cache.rs cycle_eta): a mine or refine cycle is OPEN on the chain,
     and how long until it is cheap enough to finish (0 = now). It says nothing of a proof being worked: with
     Harvest off the cycles stay open and ready and nothing finishes them. So the word is the cycle's, never
     MINING. → [word, seconds until ready] or null with no cycle. */
  function cycle(r) {
    const m = r.mine_eta_s, f = r.refine_eta_s;
    if (m == null && f == null) return null;
    const mine = m != null && (f == null || m <= f), eta = mine ? m : f;
    return [(mine ? 'MINE' : 'REFINE') + (eta > 0 ? ' OPEN' : ' READY'), eta];
  }
  /* #16: a cycle that can be finished now (READY) wears the solid badge; one still open, the default. */
  const cycleMod = r => { const c = cycle(r); return c && c[1] <= 0 ? 'solid' : 'default'; };
  /* Harvest runs on the roster: whose mine or refine cycle is open, and when each can be finished. */
  function harvestTable(ctx) {
    const body = K.col(K.loading('READING THE ROSTER'));
    body.classList.add('ar-fill');
    fleet().then(a => {
      if (!ctx.alive()) return;
      const rows = a.rows.filter(r => !r.err && cycle(r));
      if (!rows.length) { put(body, K.empty('NO CYCLE OPEN')); return; }
      const next = r => (cycle(r) ? cycle(r)[1] : Infinity);
      rows.sort((x, y) => next(x) - next(y));
      const size = 8;
      let page = 0;
      function paint() {
        const line = pager(page, size, rows.length, p => { page = p; paint(); });
        line.insertBefore(K.L('WITH A CYCLE OPEN', 'hint'), line.children[1]);
        line.append(K.link('ROSTER', '#armada/roster'));
        put(body, K.table([['REPLICANT', 34], ['PLANET', 20], ['CYCLE', 20], ['ORE', 10], ['READY', 16]], rows.slice(page * size, page * size + size).map(r => [
          ownLink(r.player_id, r.name), planet(ctx, r.planet_id, false, true),
          r.err ? K.B('UNREAD', 'destructive') : K.B(cycle(r)[0], cycleMod(r)),
          K.num(r.ore), K.L(r.err ? '—' : next(r) === 0 ? 'NOW' : 'IN ' + K.span(next(r)), 'hint')])), line);
      }
      paint();
    }).catch(e => { if (ctx.alive()) put(body, K.failed(e)); });
    return body;
  }
  /* M6: whether Defend covers the player's own Command Ship. It does through PROTECT MY OWN alone, and then guards
     the Command Ship only (auto_defend.rs web_seat, own_protect); a Defend that is off or held covers nothing. */
  function defendCover(ctx, o, st) {
    const body = K.col(K.loading()), card = K.sec('YOURS', body);
    card.dataset.card = 'defend-own';
    Promise.allSettled([S.protection(), fleet()]).then(rs => {
      if (!ctx.alive()) return;
      const [pr, arm] = rs.map(val), me = arm && arm.primary, acting = o.state !== 'holding';
      if (!pr || typeof pr.protect_own !== 'boolean') { put(body, fact('COMMAND SHIP', '—'), fact('PLANET', me ? planet(ctx, me.planet_id, true) : '—')); return; }
      const on = pr.protect_own && acting;
      put(body, fact('PROTECT MY OWN', pr.protect_own ? 'ON' : 'OFF', pr.protect_own ? 'primary' : 'warning'),
        fact('COMMAND SHIP', on ? 'COVERED' : 'NOT COVERED' + (pr.protect_own ? ' · DEFEND ' + orderState(o)[0] : ''), on ? 'primary' : 'warning'),
        fact('PLANET STRUCTS', 'NOT COVERED', 'hint'), me && me.planet_id ? fact('PLANET', planet(ctx, me.planet_id, true)) : null,
        K.tight(K.link('DOCTRINE', '#armada/orders/doctrine')));
    });
    return card;
  }
  /* What Raid runs under, and the last raid we finished. Each reading is its own; a miss is a dash. */
  function raidFacts(ctx, o) {
    const runs = K.sec('WHEN IT RUNS', K.loading()), last = K.sec('LAST RAID', K.loading());
    Promise.allSettled([S.warTargets('picked', 0, 1), S.raidSettings(), S.protection(), S.raids(), fleet()]).then(rs => {
      if (!ctx.alive()) return;
      const [t, rc, pr, raids, arm] = rs.map(val), cfg = rc && rc.config;
      const [limit] = budgetWords(o), body = runs.lastChild, lb = last.lastChild;
      /* A posture is its three thresholds: one whose thresholds were then set by hand says so (PANEL C: "aggressive"
         over numbers that are not the aggressive preset). */
      const preset = cfg && rc && Array.isArray(rc.postures) ? rc.postures.find(p => p.posture === cfg.posture) : null;
      const own = !!preset && ['min_ore', 'min_score', 'give_up_after_mins'].some(k => Number.isFinite(preset[k]) && preset[k] !== cfg[k]);
      put(body, fact('TARGETS', t && t.counts ? t.counts.picked + ' PICKED' : '—'), fact('POSTURE', cfg ? K.up(cfg.posture) + (own ? ' · OWN THRESHOLDS' : '') : '—', own ? 'warning' : ''),
        fact('HUNT', cfg ? (cfg.hunt_guilds && cfg.hunt_guilds.length ? cfg.hunt_guilds.length + ' GUILDS' : 'OFF') : '—'),
        fact('PROTECT MY OWN', pr ? (pr.protect_own ? 'ON' : 'OFF') : '—', pr && pr.protect_own ? 'primary' : ''), fact('LIMIT', limit));
      const done = raids && Array.isArray(raids.raids) ? raids.raids.filter(r => (r.our_side === 'attacker' || r.our_side === 'both') && DONE.includes(r.status)).sort((a, b) => b.updated_ms - a.updated_ms)[0] : null;
      if (!done) put(lb, K.empty(raids ? 'NO RAID FINISHED YET' : '—'));
      else {
        const paintLast = () => {
          const n = known(done.defender), mine = arm && [arm.primary, ...arm.rows].find(r => r && r.player_id === done.attacker);
          put(lb, fact('PLANET', planet(ctx, done.planet_id, true)), mine ? fact('BY', ownLink(mine.player_id, mine.name)) : null,
            done.defender ? fact('AGAINST', who(done.defender, nameFor(done.defender, '', done.planet_id), true)) : null, n && n.tag ? fact('GUILD', n.tag) : null,
            fact('RESULT', outcome(done.status, done.our_side)), fact('ORE TAKEN', K.num(done.seized_ore)), fact('WHEN', when(done.updated_ms)),
            K.tight(K.link('AFTER ACTION', '#lab/history/raid/' + done.planet_id), K.sp(), K.link('RAIDS', '#armada/raids')));
        };
        paintLast();
        learn(ctx, [done.defender], paintLast);
      }
      /* Raiders with no Command Ship standing cannot open a raid: name how many. */
      const raiders = arm ? arm.rows.filter(r => (r.behaviour || r.role) === 'raider').map(r => r.player_id) : [];
      if (raiders.length) S.commandShips(raiders, 'destroyed', 0).then(c => {
        if (!ctx.alive() || !c || !c.conditions) return;
        if (c.conditions.destroyed > 0) body.append(fact('NO COMMAND SHIP', K.link(c.conditions.destroyed + ' · REBUILD LOSSES', '#armada/orders/rebuild_losses', 'destructive')));
      }, () => {});
    });
    return [runs, last];
  }
  /* #14 #21: a finished raid as it went for US: the badge says WON or LOST (solid or red), our side in it beside it in
     hint (RAIDING or DEFENDING), so the words and the colour agree. A raid with no winner (the raider withdrew, the
     raid was voided) says that, plain. `side` is our_side ('attacker' | 'defender' | 'both'). */
  function outcome(status, side) {
    const raiding = side === 'attacker' || side === 'both', won = K.raidEnd(status).won;
    const word = status === 'attackerRetreated' ? ['WITHDREW', 'default'] : status === 'demilitarized' ? ['VOID', 'default']
      : !won ? [K.raidEnd(status).result, 'default'] : (won === 'raider') === raiding ? ['WON', 'solid'] : ['LOST', 'destructive'];
    const slot = K.el('span', 'ar-outcome-slot'); slot.append(K.B(word[0], word[1]));
    const n = K.tight(slot, K.L(raiding ? 'RAIDING' : 'DEFENDING', 'hint'));
    n.classList.add('ar-outcome'); n.dataset.outcome = word[0];
    return n;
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
  /* The newest change to this Order, with its undo beside it. */
  function lastChange(ctx, o, op) {
    const body = K.col(K.loading('READING CHANGES')), card = K.sec('LAST CHANGE', body);
    S.orderHistory(o.id).then(h => {
      if (!ctx.alive()) return;
      if (!h || !Array.isArray(h.revisions)) throw Error('Revisions unavailable.');
      const r = h.revisions[0];
      if (!r) { put(body, K.empty('NO CHANGE YET')); return; }
      const kids = [K.tight(K.L(when(r.at_ms), 'hint'), K.sp(), K.L(K.up(r.actor))), read(r.words, '', h.names)];
      for (const action of ['undo', 'redo']) {
        if (!r[action]) continue;
        const b = K.btn(action === 'undo' ? 'UNDO' : 'REDO', 'secondary', () => reviseTicket(ctx, op, r, action, o));
        b.style.alignSelf = 'stretch';
        kids.push(K.disable(b, !op));
      }
      put(body, ...kids);
    }).catch(e => { if (ctx.alive()) put(body, K.failed(e, null, true)); });
    return card;
  }

  function revisions(ctx, only) {
    ctx.load(() => Promise.all([S.orderHistory(only || undefined), operator(), S.orders().catch(() => null)]), ([h, op, st]) => {
      if (!h || !Array.isArray(h.revisions)) throw Error('Revisions unavailable.');
      const box = K.stack(), orderOf = id => (st && Array.isArray(st.orders) ? st.orders.find(o => o.id === id) : null);
      let on = 0, page = 0;
      const kind = r => (r.actor === 'YOU' ? 'mine' : r.actor === 'AGENT' ? 'agent' : 'automatic');
      function paint() {
        const rows = h.revisions.filter(r => mem.revs === 'all' || kind(r) === mem.revs), view = rows.slice(page * 8, page * 8 + 8), sel = view[on];
        const top = head('ORDERS', only ? '#armada/orders/' + only : '#armada/orders', 'REVISIONS' + (only ? ' · ' + K.up(only) : ''), K.sp(),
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
  /* R4: seconds as the canvas says a range: "40–90 S", "2–5 MIN". */
  function raceRange(lohi) {
    if (!Array.isArray(lohi) || lohi.length !== 2 || lohi.some(x => !Number.isFinite(Number(x)))) return '';
    const [lo, hi] = lohi.map(Number);
    if (hi < 120) return Math.round(lo) + '–' + Math.round(hi) + ' S';
    if (lo >= 60 && Math.round(lo / 60) === Math.round(hi / 60)) return K.span(hi);
    return lo < 60 ? Math.round(lo) + ' S–' + K.span(hi) : Math.round(lo / 60) + '–' + K.span(hi);
  }
  /* R4: the RACE strip (b_armada.py race()): the raider's proof window as a bar against your answer, seconds on one scale. */
  function raceStrip(who, lohi, youSecs, ourRate) {
    const [lo, hi] = lohi.map(Number), top = Math.max(hi, youSecs || 0, 1);
    const bar = (a, b, tone) => {
      const box = K.el('span', 'ar-race-bar'), fill = K.el('span', 'ar-race-fill');
      box.style.cssText = 'position: relative; flex: 1 1 0; min-width: 0; height: 5px; background: var(--surface-default); outline: 1px solid var(--border-subtle)';
      fill.style.cssText = 'position: absolute; top: 0; bottom: 0; background: var(--' + tone + ')';
      fill.style.left = (100 * a / top).toFixed(1) + '%'; fill.style.width = Math.max(b > a ? 1 : 0, 100 * (b - a) / top).toFixed(1) + '%';
      box.append(fill); return box;
    };
    const line = (label, b, sub) => { const n = K.L(label, 'hint'); n.classList.add('el'); n.style.cssText = 'flex: none; width: 72px'; const r = K.tight(n, b, K.L(sub, 'hint')); r.dataset.raceLine = '1'; return r; };
    return K.col(K.tight(K.L('RACE · S', 'hint'), K.sp(), ourRate ? K.L('AT OUR RATE', 'hint') : null, K.L('0–' + Math.round(top), 'hint')),
      line(who, bar(lo, hi, 'accent-destructive'), raceRange([lo, hi])),
      line('YOU', bar(0, youSecs || 0, 'accent-primary'), youSecs == null ? '—' : youSecs + ' S'));
  }
  /* RESPOND to a raid on one of our planets: (1) power off several so the Command Ship can come back, (2) power the
     Command Ship on, (3) guard it. Beside it the race: the raid's clock against the charge the power-on needs.
     #15 (canvas side_card): the step the card stands at is ITS button, without a number; the ones done say DONE and the
     ones after it are links under their numbers. Powering off is undone by powering on and costs no charge, so step 1
     signs here in one click (the backend's preview, then its sign), its plan under its button, and the race stays in
     sight; steps 2 and 3 spend charge and open their tickets. `again(note)` reads the planet anew. */
  const SHED = new Set();
  function respond(ctx, s, status, again) {
    const plan = shedPlan(s), cmd = plan.cmd, t = cmd ? typeOf(s, cmd) : {}, have = s.owner_charge, need = Number(t.activate_charge) || 0;
    const cmdWord = !cmd ? ['AWAY', 'warning'] : cmd.destroyed ? ['DESTROYED', 'destructive'] : cmd.online === false ? ['OFFLINE', 'warning'] : ['ONLINE', 'primary'];
    const battery = have == null ? '—' : K.tight(K.bat(level(have)), K.L(String(have)));
    if (battery.nodeType) battery.setAttribute('aria-label', 'Charge ' + have);
    const box = K.sec('RESPOND', fact('AT STAKE', K.num(s.stored_ore) + ' ORE', 'warning'), fact('COMMAND SHIP', cmdWord[0], cmdWord[1]),
      plan.net != null ? fact('POWER', plan.net < 0 ? W_(-plan.net) + ' OVER' : W_(plan.net) + ' SPARE', plan.net < 0 ? 'warning' : 'primary') : null,
      fact('CHARGE', battery));
    box.dataset.respond = '1';
    const age = Number(s.block_start_raid) > 0 && Number(s.height) >= Number(s.block_start_raid) ? Number(s.height) - Number(s.block_start_raid) : null;
    const wait = need && have != null ? Math.max(0, need - Number(have)) : 0;
    const race = K.col(K.tight(K.L('RACE', 'hint')), K.tight(K.L('RAID', 'destructive'), K.sp(), K.L(age == null ? '—' : K.num(age) + ' BLOCKS IN', 'destructive')),
      K.tight(K.L('YOU', 'primary'), K.sp(), K.L(cmd && cmd.online === false && !cmd.destroyed ? (wait ? 'CHARGE IN ' + wait + ' BLOCKS' : 'CHARGE READY') : '—', 'primary')));
    race.dataset.race = '1';
    /* R4: the race in seconds once read (mcp_raid_race): the raider's proof (their rate when knowable, else ours) against
       your three signs landing, one a block, the power-on waiting for its charge. Unread, it stays in blocks. */
    {
      const offNow = cmd && !cmd.destroyed && cmd.online === false, g0 = cmd ? guardedBy(s, cmd).length : 0, gt = Number(typeOf(s, cmd || {}).defend_change_charge) || 0;
      const youBlocks = (plan.pick.length ? 1 : 0) + (offNow ? Math.max(1, wait) : 0) + (cmd && !cmd.destroyed && !g0 ? Math.max(1, gt) : 0);
      Promise.resolve(S.raidRace ? S.raidRace(s.planet_id) : null).then(r => {
        if (!ctx.alive() || !r || r.planet_id !== s.planet_id) return;
        const their = r.est_range_at_their_rate || r.est_range_at_our_rate;
        if (!their) return;
        const spb = Number(r.secs_per_block) || 5.28, you = youBlocks ? Math.round(youBlocks * spb) : null;
        race.replaceChildren(...raceStrip(K.up(nameFor(r.raider && r.raider.player_id) || 'RAIDER'), their, you, r.answer_basis === 'our_rate').childNodes);
      }, () => {});
    }
    const off = cmd && !cmd.destroyed && cmd.online === false, alive = cmd && !cmd.destroyed;
    const guarded = alive ? guardedBy(s, cmd).length : 0, gcharge = Number(t.defend_change_charge) || 0;
    /* What each step needs, and so the one the card stands at: the first that still needs doing. */
    const needs = [plan.pick.length > 0, !!off, !!alive && !guarded];
    const at = needs.indexOf(true);
    const shed = plan.pick, stops = shed.filter(u => /extractor|refinery/i.test(u.type_name || ''));
    const after = plan.net == null ? null : plan.net + plan.freed;
    const LABEL = [plan.pick.length ? 'POWER OFF ' + plan.pick.length : 'POWER OFF', 'POWER ON CMD', 'GUARD IT'];
    const doneWord = [SHED.has(s.planet_id) ? 'DONE' : plan.need === 0 ? 'NOT NEEDED' : plan.need == null ? '—' : 'NOTHING TO GIVE', off ? '—' : cmdWord[0] === 'ONLINE' ? 'DONE' : cmdWord[0], guarded ? guarded + ' GUARDING' : '—'];
    async function powerOff(b) {
      K.disable(b, true); put(status, K.loading('SENDING'));
      try {
        const p = await S.structsPowerOffPreview(plan.pick.map(u => u.id));
        if (!ctx.alive()) return;
        if (!p || !p.ok) throw Error((p && p.problems && p.problems[0]) || 'Power off refused.');
        await p.sign();
        if (!ctx.alive()) return;
        SHED.add(s.planet_id);
        const note = 'POWERED OFF · ' + plan.pick.length;
        if (again) again(note); else put(status, K.alert(note, 'default', 'success'));
      } catch (e) { if (ctx.alive()) { put(status, K.failed(e)); K.disable(b, false); } }
    }
    const steps = [];
    for (let i = 0; i < 3; i++) {
      const n = String(i + 1);
      if (i === at) {
        const b = K.btn(LABEL[i], 'primary', i === 0 ? () => powerOff(b) : i === 1 ? () => powerOnTicket(ctx, s, cmd) : () => guardTicket(ctx, s, cmd));
        b.classList.add('ar-step-btn'); b.dataset.step = n;
        steps.push(b);
        if (i === 0) steps.push(fact('FREES', W_(plan.freed), 'primary'), after != null ? fact('AFTER', after >= 0 ? W_(after) + ' SPARE' : W_(-after) + ' OVER', after >= 0 ? 'primary' : 'warning') : null,
          stops.length ? fact('STOPS', [...new Set(stops.map(u => (/refinery/i.test(u.type_name) ? 'REFINE' : 'MINE')))].join(' · '), 'warning') : null);
        if (i === 1) steps.push(fact('CHARGE', need ? need + ' · HAVE ' + (have == null ? '—' : have) : 'NONE', need && have != null && K.charge(have) < K.charge(need) ? 'destructive' : ''));
        if (i === 2) steps.push(fact('CHARGE', gcharge ? gcharge + ' · HAVE ' + (have == null ? '—' : have) : 'NONE', gcharge && have != null && K.charge(have) < K.charge(gcharge) ? 'destructive' : ''));
      } else if (at >= 0 && i > at) {
        const can = i === 1 ? !!off : !!alive, r = K.tight(K.L(n, 'hint'), can ? K.link(LABEL[i], i === 1 ? () => powerOnTicket(ctx, s, cmd) : () => guardTicket(ctx, s, cmd)) : K.L(LABEL[i], 'hint'));
        r.dataset.step = n; steps.push(r);
      } else {
        const done = doneWord[i] === 'DONE' || /GUARDING$/.test(doneWord[i]), r = K.tight(K.L(n, 'hint'), K.L(LABEL[i], 'hint'), K.sp(), K.L(doneWord[i], done ? 'primary' : 'hint'));
        r.dataset.step = n; steps.push(r);
      }
    }
    box.lastChild.append(race);
    K.add(box.lastChild, steps);
    return box;
  }

  /* ── THE raid ticket (the one RAID everywhere: Targets, the raid address, Sim's RAID FOR REAL) ──────────
     RAID <PLANET> · LEAD (picker) · FROM · TARGET (owner · guild, rival or yours) · ORE TO WIN · SHIELD · THEIR
     COMMAND SHIP · WHILE AWAY (home exposed) · MOVE CHARGE · PROOF ON ARRIVAL, then what the backend's preview adds
     (first shot, odds, the Order's cap). Signs FleetMove for the lead (no charge); the expedition signs the rest.
     A lead the preview refuses keeps the ticket open with the refusal in its words: another lead may be picked. */
  const canRaid = r => !!r && (beh(r) === 'raider' || (Array.isArray(r.__profiles) && r.__profiles.some(p => p.id === beh(r) && p.capabilities && p.capabilities.raids)));
  /* Their Command Ship as the window's kind says it (war.rs window_of). */
  const THEIRS = { destroyed: ['DESTROYED', 'primary'], cmd_offline: ['OFFLINE', 'primary'], fleet_away: ['AWAY', 'primary'], absent: ['NONE', 'primary'], siege: ['ONLINE · A SIEGE', 'warning'] };
  /* OPEN BECAUSE, short (a table cell): the window's kind, and for an offline Command Ship how long. */
  function openBecause(r) {
    const w = r.window || {}, k = w.kind;
    if (!w.open) return ['SHUT · CMD HOME', 'hint'];
    if (k === 'cmd_offline') return ['CMD OFF' + (Number(w.open_ms) > 0 ? ' · ' + K.ago(w.open_ms) : ''), 'warning'];
    if (k === 'destroyed') return ['CMD DESTROYED', 'warning'];
    if (k === 'fleet_away') return ['FLEET AWAY', 'warning'];
    if (k === 'absent') return ['NO CMD SHIP', 'warning'];
    return [voice(w.words || 'OPEN'), 'warning'];
  }
  /* The proof's time once there, from the preview's Proof line ("… done ~3–9 blocks after the send · 20–60 s · shield 80"). */
  function proofWords(v) {
    const parts = String(v || '').split(' · ').map(x => x.trim()).filter(Boolean);
    const span = parts.find(x => /\b\d+\s*(?:–|-)\s*\d+\s*(s|min|h)\b/i.test(x) && !/blocks/.test(x));
    if (span) return '≈ ' + K.up(span);
    const from = parts.find(x => /window opens/i.test(x));
    return from ? K.up(from) : parts.length ? voice(parts.filter(x => !/^shield /i.test(x)).join(' · ') || '—') : '—';
  }
  async function raidTicket(planetId, opts) {
    opts = opts || {};
    const [arm, acct, scan] = await Promise.all([fleet().catch(() => null), S.accountContext().catch(() => null),
      opts.row ? Promise.resolve(null) : Promise.resolve(S.warTargets({ q: planetId }, 0, 20)).catch(() => null)]);
    const row = opts.row || ((scan && scan.rows) || []).find(r => r.planet === planetId) || null;
    const op = acct && PLAYER.test(acct.player_id || '') ? acct.player_id : null, myGuild = acct && GUILD.test(acct.guild_id || '') ? acct.guild_id : '';
    const all = arm ? arm.rows.filter(r => r && PLAYER.test(r.player_id)) : [];
    for (const r of all) r.__profiles = arm.profiles;
    let leads = all.filter(r => canRaid(r) && r.planet_id && !r.err);
    const asked = opts.lead ? all.find(r => r.player_id === opts.lead || String(r.name || '').toLowerCase() === String(opts.lead).toLowerCase()) : null;
    if (asked && !leads.includes(asked)) leads = [asked].concat(leads);
    if (!leads.length) leads = all.filter(r => r.planet_id);
    if (!leads.length) throw Error('No replicant of yours can lead a raid.');
    leads.sort((a, b) => (b === asked) - (a === asked) || Number(b.charge || 0) - Number(a.charge || 0));
    let lead = leads[0], pv = null, turn = 0;
    /* The rows that change with the lead: each a label the ticket keeps, filled in place. */
    const cell = () => { const l = K.L('—'); l.classList.add('ar-val'); return l; };
    const set = (n, text, tone) => { n.textContent = text == null || text === '' ? '—' : text; n.className = 'sui-text-label ar-val' + (tone ? ' sui-text-' + tone : ''); };
    const from = cell(), away = cell(), proof = cell(), answer = cell(), signs = cell(), extra = K.col(), refusal = cell();
    extra.classList.add('ar-raid-extra');
    const pick = K.el('select', 'sui-text-label ar-lead');
    pick.setAttribute('aria-label', 'Lead');
    for (const r of leads) { const o = K.el('option', null, K.up(r.name || r.player_id) + ' · CHARGE ' + (r.charge == null ? '—' : K.charge(r.charge) + ' OF 5')); o.value = r.player_id; pick.append(o); }
    const name = id => { const r = all.find(x => x.player_id === id); return r ? r.name || id : nameFor(id) || id; };
    async function preview() {
      const mine = ++turn, who = lead;
      set(from, who.planet_id ? K.up(K.placeText(who.planet_id)) : '—');
      set(away, '…', 'hint'); set(proof, '…', 'hint'); set(answer, '…', 'hint'); set(signs, '…', 'hint'); set(refusal, '…', 'hint');
      /* R4: the proof from arrival for this lead, and how long the defenders then have (mcp_raid_race). */
      const race = Promise.resolve(S.raidRace ? S.raidRace(planetId, who.player_id) : null).catch(() => null);
      try {
        const p = await S.previewRaid(planetId, who.player_id);
        if (mine !== turn) return;
        if (!p || p.act !== 'raid' || p.planet !== planetId || p.raider !== who.player_id || !Array.isArray(p.effect)) throw Error('Raid preview does not match this target.');
        pv = p;
        /* F11: the fleet moves from wherever it is (FleetMove needs no home start); the preview says where. */
        if (/^2-\d{1,9}$/.test(p.from || '')) set(from, K.up(K.placeText(p.from)) + (p.at_home === false ? ' · NOT HOME' : ''), p.at_home === false ? 'warning' : null);
        const eff = label => (p.effect.find(e => String(e.label).toLowerCase() === label) || null);
        const home = eff('home'), pr = eff('proof');
        const ore = who.err || who.ore == null ? null : who.ore;
        set(away, who.planet_id ? K.up(K.placeText(who.planet_id)) + ' EXPOSED' + (ore != null ? ' ' + K.num(ore) + ' ORE' : '') : home ? voice(home.value) : '—', 'warning');
        const r = await race;
        if (mine !== turn) return;
        const eta = r && r.planet_id === planetId ? raceRange(r.est_range_at_their_rate || r.est_range_at_our_rate) : '';
        set(proof, eta ? '≈ ' + eta : pr ? proofWords(pr.value) : '—');
        set(answer, r && r.planet_id === planetId && r.answer_window_seconds != null ? '≈ ' + K.span(r.answer_window_seconds) : '—', 'warning');
        set(signs, p.signs_words ? K.up(p.signs_words) : '—');
        extra.replaceChildren(...p.effect.filter(e => !['lead', 'window', 'home', 'proof'].includes(String(e.label).toLowerCase()))
          .map(e => K.kv(K.up(e.label), voice(e.value), e.warn ? 'warning' : '')));
        set(refusal, p.refusal ? K.up(p.refusal.words || 'RAID REFUSED') : 'READY TO SEND', p.refusal ? 'destructive' : 'primary');
      } catch (e) { if (mine === turn) { pv = null; set(refusal, K.up(say(e)), 'destructive'); set(away, '—'); set(proof, '—'); set(answer, '—'); set(signs, '—'); } }
    }
    pick.addEventListener('change', () => { lead = leads.find(r => r.player_id === pick.value) || lead; preview(); });
    const g = row && row.guild ? known(row.guild) : null, ownGuild = !!(row && myGuild && row.guild === myGuild);
    const owner = row && row.player ? K.up(Shell.named(nameFor(row.player, row.name, planetId) || row.player, row.player)) : K.places.by(planetId) ? K.up(K.places.by(planetId)) : '—';
    const guild = row && row.guild ? (ownGuild ? 'YOUR GUILD' : K.up(g ? g.name : row.guild) + (row.standing === 'rival' ? ' (RIVAL)' : '')) : '';
    const theirs = row && row.window ? THEIRS[row.window.kind] || [voice(row.window.words || '—'), ''] : ['—', ''];
    const rows = [['LEAD', pick, 'accent'], ['FROM', from], ['TARGET', owner + (guild ? ' · ' + guild : ''), ownGuild ? 'warning' : row && row.standing === 'rival' ? 'destructive' : ''],
      ['ORE TO WIN', row && row.stored_ore != null ? K.num(row.stored_ore) : '—', 'primary'], ['SHIELD', row && row.shield != null ? K.num(row.shield) : '—'],
      ['THEIR COMMAND SHIP', theirs[0], theirs[1]], ['WHILE AWAY', away], ['MOVE CHARGE', 'NONE', 'primary'], ['PROOF ON ARRIVAL', proof], ['THEY CAN ANSWER FOR', answer],
      row && !row.loose && row.gate && !row.gate.picked ? ['RAID ORDER', 'NOT PICKED · ' + voice(row.gate.blocked_by || 'not picked'), 'warning'] : null,
      ['ALSO', extra], ['SIGNS', signs], ['NOW', refusal]];
    if (opts.foot) rows.push(['', opts.foot]);
    preview();
    const ok = await Shell.ticket({
      title: 'Raid ' + K.placeText(planetId), rows, verb: raidVerb(row && row.stored_ore), w: 400,
      sign: async () => {
        if (!pv) throw Error('Reading the raid. Try again in a moment.');
        if (pv.refusal) throw Error(pv.refusal.words || 'Raid refused.');
        if (pv.raider !== lead.player_id) throw Error('The lead changed. Review again.');
        const r = await S.submitRaid({ planet: planetId, raider: lead.player_id, operator: op, preview: pv }, () => true);
        if (!r || r.ok !== true) throw Error((r && r.refusal && r.refusal.words) || 'Raid outcome unavailable. Check Raids before trying again.');
        return { message: (r.result && r.result.words) || 'RAID SENT · ' + K.up(name(lead.player_id)) };
      },
    });
    return ok;
  }
  window.ArmadaRaid = { ticket: (planet, opts) => raidTicket(planet, opts) };

  /* ── AS: THE siege (canvas round 8: b_armada SIEGE_ROWS, d_armada Armada-Targets-Shut / -Siege) ──────────
     A shut planet (their Command Ship home, online and on station) opens only once that Command Ship dies. The plan
     (mcp_siege_plan): who soaks each shot in order (the first ready guard in the target's ambit, by id), what only
     counters, our lead's hull and its shots at the charge each costs, their answer, their rebuild, our proof and what
     home stands open meanwhile. The SIEGE ticket signs FleetMove now; the expedition signs the shots and the proof as
     they come (the raid act). window.ArmadaRaid.siege(planet, {lead, foot}) is THE siege ticket for any room;
     window.ArmadaRaid.siegeWords(plan) the words every siege box is written in. */
  const ORDINAL = ['', 'FIRST', 'SECOND', 'THIRD', 'FOURTH', 'FIFTH'];
  const ordinal = n => ORDINAL[n] || n + 'TH';
  const shipShort = t => { const s = K.structName(t || '', true); return !s || s === '—' ? K.up(t || '—') : s; };
  const hpOf = u => (u && u.health != null ? u.health + '/' + (u.max_health == null ? '—' : u.max_health) : '—');
  const counted = (n, word) => n + ' ' + word + (n === 1 ? '' : 'S');
  function siegeWords(p) {
    if (!p || typeof p !== 'object') return null;
    const c = p.their_cmd, sh = p.shooter, lead = p.lead || {}, a = p.their_answer, e = p.exposed;
    const guards = Array.isArray(p.guards) ? p.guards : [];
    const blockers = guards.filter(g => g.blocks).sort((x, y) => (x.order || 0) - (y.order || 0));
    const counterOnly = guards.filter(g => !g.blocks && g.online && g.why_not !== 'away' && (g.counter_reaches || []).length);
    const kinds = list => { const m = new Map(); for (const g of list) { const t = shipShort(g.type_name); m.set(t, (m.get(t) || 0) + 1); } return [...m].map(([t, n]) => (n > 1 ? n + ' ' + t + 'S' : t)).join(' · '); };
    const reach = list => [...new Set(list.flatMap(g => g.counter_reaches || []))].map(x => K.up(x)).join(' ');
    const groups = [];
    for (const s of Array.isArray(p.shots) ? p.shots : []) { const g = groups[groups.length - 1]; if (g && g.hit === s.hit) g.n++; else groups.push({ hit: s.hit, n: 1, cmd: !!c && s.hit === c.struct_id }); }
    const amb = c ? K.up(c.ambit) : '—';
    const killSpan = p.kill_seconds != null ? ' ≈ ' + K.span(p.kill_seconds) : '';
    return {
      blockers, counterOnly, groups,
      cmd: c ? [amb, hpOf(c), c.online ? 'ONLINE' : 'OFFLINE'].join(' · ') : '—',
      cmdTicket: c ? [c.home ? 'HOME' : 'AWAY', c.online ? 'ONLINE' : 'OFFLINE', amb, (c.health == null ? '—' : c.health) + ' OF ' + (c.max_health == null ? '—' : c.max_health)].join(' · ') : '—',
      soaks: blockers.length ? blockers.map(g => shipShort(g.type_name) + ' ' + g.struct_id + ' (' + hpOf(g) + ')').join(' → ') : 'NOTHING BLOCKS',
      counters: counterOnly.map(g => shipShort(g.type_name) + ' (' + K.up(g.ambit) + ') ONLY COUNTERS').join(' · '),
      guards: [blockers.length ? kinds(blockers) + ' BLOCK' : 'NOTHING BLOCKS', counterOnly.length ? kinds(counterOnly) + ' COUNTERS ' + reach(counterOnly) : null].filter(Boolean).join(' · '),
      first: sh && groups.length ? shipShort(sh.type_name) + ': ' + groups.map(g => (g.cmd ? 'CMD' : g.hit) + ' ×' + g.n).join(' → ') : '—',
      kill: sh && p.shots_total != null ? counted(p.shots_total, 'SHOT') + ' FROM ' + K.up(sh.ambit) + killSpan + ' · ' + (p.counters_total == null ? '—' : p.counters_total) + ' COUNTERS' : 'NOTHING OF YOURS REACHES ' + amb,
      killShort: sh && p.shots_total != null ? counted(p.shots_total, 'SHOT') + ' × ' + sh.charge + killSpan : '—',
      lead: sh ? shipShort(sh.type_name) + ' FROM ' + K.up(sh.ambit) + ' · ' + (p.counters_first_shot == null ? '—' : p.counters_first_shot) + ' COUNTERS · ' + (p.shots_total == null ? '—' : counted(p.shots_total, 'SHOT')) + ' × ' + sh.charge + killSpan : 'NOTHING REACHES ' + amb,
      dies: p.attacker_dies_at_shot != null ? 'YOUR ' + (sh ? shipShort(sh.type_name) : 'LEAD') + ' DIES ON SHOT ' + p.attacker_dies_at_shot : '',
      charge: sh ? sh.charge + ' A SHOT · HAVE ' + (lead.charge == null ? '—' : lead.charge) + ' · EMPTIES' : '—',
      answer: a ? shipShort(a.type_name) + ' ON OUR CMD' + (a.dies_at_shot != null && a.dies_at_shot <= (a.shots || 0) ? ' · DIES ON ITS ' + ordinal(a.dies_at_shot) + ' SHOT' : ' · ' + counted(a.shots, 'SHOT') + ' × ' + a.charge + (a.kill_seconds != null ? ' ≈ ' + K.span(a.kill_seconds) : ''))
        : lead.cmd && c && c.home ? 'NOTHING OF THEIRS REACHES OUR CMD' : '—',
      window: 'OPENS WHEN THEIR CMD DIES' + (p.proof && p.proof.seconds_range ? ' · PROOF ≈ ' + raceRange(p.proof.seconds_range) : ''),
      proof: p.proof && p.proof.seconds_range ? raceRange(p.proof.seconds_range) : '—',
      rebuild: p.rebuild && p.rebuild.seconds_range ? '≈ ' + raceRange(p.rebuild.seconds_range) : '—',
      away: e && e.planet ? K.up(K.placeText(e.planet)) + ' EXPOSED' + (e.ore != null ? ' ' + K.num(e.ore) + ' ORE' : '') + (e.seconds_range ? ' · ≈ ' + K.span(e.seconds_range[1]) : '') : '—',
    };
  }
  /* The plan on the commit: SIEGE · 610 ORE, RAID · 124 ORE · NO CHARGE (a FleetMove is not charged). */
  const siegeVerb = ore => 'SIEGE' + (ore != null && Number.isFinite(Number(ore)) ? ' · ' + K.num(ore) + ' ORE' : '');
  const raidVerb = ore => 'RAID' + (ore != null && Number.isFinite(Number(ore)) ? ' · ' + K.num(ore) + ' ORE' : '') + ' · NO CHARGE';
  async function siegeTicket(planetId, opts) {
    opts = opts || {};
    const [arm, acct, scan] = await Promise.all([fleet().catch(() => null), S.accountContext().catch(() => null),
      opts.row ? Promise.resolve(null) : Promise.resolve(S.warTargets({ q: planetId }, 0, 20)).catch(() => null)]);
    const row = opts.row || ((scan && scan.rows) || []).find(r => r.planet === planetId) || null;
    const op = acct && PLAYER.test(acct.player_id || '') ? acct.player_id : null, myGuild = acct && GUILD.test(acct.guild_id || '') ? acct.guild_id : '';
    const all = arm ? arm.rows.filter(r => r && PLAYER.test(r.player_id)) : [];
    for (const r of all) r.__profiles = arm.profiles;
    let leads = all.filter(r => canRaid(r) && r.planet_id && !r.err);
    const asked = opts.lead ? all.find(r => r.player_id === opts.lead || String(r.name || '').toLowerCase() === String(opts.lead).toLowerCase()) : null;
    if (asked && !leads.includes(asked)) leads = [asked].concat(leads);
    if (!leads.length) leads = all.filter(r => r.planet_id);
    if (!leads.length) throw Error('No replicant of yours can lead a siege.');
    leads.sort((a, b) => (b === asked) - (a === asked) || Number(b.charge || 0) - Number(a.charge || 0));
    let lead = leads[0], pv = null, plan = null, turn = 0;
    const cell = () => { const l = K.L('—'); l.classList.add('ar-val'); return l; };
    const set = (n, text, tone) => { n.textContent = text == null || text === '' ? '—' : text; n.className = 'sui-text-label ar-val' + (tone ? ' sui-text-' + tone : ''); };
    const C = {}; for (const k of ['from', 'target', 'ore', 'shield', 'cmd', 'guards', 'first', 'kill', 'charge', 'answer', 'win', 'rebuild', 'away', 'now']) C[k] = cell();
    const pick = K.el('select', 'sui-text-label ar-lead');
    pick.setAttribute('aria-label', 'Lead');
    for (const r of leads) { const o = K.el('option', null, K.up(r.name || r.player_id) + ' · CHARGE ' + (r.charge == null ? '—' : K.charge(r.charge) + ' OF 5')); o.value = r.player_id; pick.append(o); }
    const name = id => { const r = all.find(x => x.player_id === id); return r ? r.name || id : nameFor(id) || id; };
    const g = row && row.guild ? known(row.guild) : null, ownGuild = !!(row && myGuild && row.guild === myGuild);
    const guildWords = row && row.guild ? (ownGuild ? 'YOUR GUILD' : K.up(g ? g.name : row.guild) + (row.standing === 'rival' ? ' (RIVAL)' : '')) : '';
    const ownerWords = owner => (owner ? K.up(Shell.named(nameFor(owner, row && row.player === owner ? row.name : '', planetId) || owner, owner)) : K.places.by(planetId) ? K.up(K.places.by(planetId)) : '—');
    set(C.target, ownerWords(row && row.player) + (guildWords ? ' · ' + guildWords : ''), ownGuild ? 'warning' : row && row.standing === 'rival' ? 'destructive' : '');
    async function preview() {
      const mine = ++turn, who = lead;
      set(C.from, who.planet_id ? K.up(K.placeText(who.planet_id)) : '—');
      for (const k of ['cmd', 'guards', 'first', 'kill', 'charge', 'answer', 'win', 'rebuild', 'away', 'now']) set(C[k], '…', 'hint');
      const [a, b] = await Promise.allSettled([S.siegePlan(planetId, who.player_id), S.previewRaid(planetId, who.player_id)]);
      if (mine !== turn) return;
      plan = a.status === 'fulfilled' && a.value && a.value.planet_id === planetId ? a.value : null;
      const p = b.status === 'fulfilled' ? b.value : null;
      pv = p && p.act === 'raid' && p.planet === planetId && p.raider === who.player_id && Array.isArray(p.effect) ? p : null;
      const w = siegeWords(plan);
      if (!w) { for (const k of ['cmd', 'guards', 'first', 'kill', 'charge', 'answer', 'win', 'rebuild', 'away']) set(C[k], '—'); }
      else {
        if (!row || !row.player) set(C.target, ownerWords(plan.owner) + (guildWords ? ' · ' + guildWords : ''), C.target.className.includes('destructive') ? 'destructive' : '');
        set(C.cmd, w.cmdTicket, plan.their_cmd && plan.their_cmd.online ? '' : 'primary'); set(C.guards, w.guards, w.blockers.length ? 'warning' : 'primary');
        set(C.first, w.first); set(C.kill, w.kill + (w.dies ? ' · ' + w.dies : ''), plan.reaches === false || w.dies ? 'destructive' : '');
        set(C.charge, w.charge); set(C.answer, w.answer, plan.their_answer ? 'warning' : ''); set(C.win, w.window.replace(/^OPENS /, ''), 'primary');
        set(C.rebuild, w.rebuild === '—' ? '—' : w.rebuild + ' · SHUTS IT AGAIN', 'warning'); set(C.away, w.away, 'warning');
      }
      const ore = row && row.stored_ore != null ? row.stored_ore : plan && plan.ore;
      set(C.ore, ore == null ? '—' : K.num(ore), 'primary');
      const shield = row && row.shield != null ? row.shield : plan && plan.shield;
      set(C.shield, shield == null ? '—' : K.num(shield));
      const why = a.status === 'rejected' ? K.up(say(a.reason)) : !plan ? 'SIEGE PLAN UNAVAILABLE'
        : plan.reaches === false ? 'NOTHING OF ' + K.up(name(who.player_id)) + ' REACHES THEIR COMMAND SHIP' : '';
      const refused = b.status === 'rejected' ? K.up(say(b.reason)) : !pv ? 'RAID PREVIEW DOES NOT MATCH THIS TARGET' : pv.refusal ? K.up(pv.refusal.words || 'RAID REFUSED') : '';
      set(C.now, why || refused || (plan.open ? 'OPEN NOW · READY TO SEND' : 'READY TO SEND'), why || refused ? 'destructive' : 'primary');
    }
    pick.addEventListener('change', () => { lead = leads.find(r => r.player_id === pick.value) || lead; preview(); });
    /* #20 (canvas siege_ticket): the target under the title, then PLAN · RACE · COST in their own tagged cards, so the
       numbers that decide (ORE TO WIN, TO KILL IT) stand out of sixteen even rows; the plan on the commit. */
    const groups = [['PLAN', [['LEAD', pick, 'accent'], ['FROM', C.from], ['FIRST SHOTS', C.first], ['TO KILL IT', C.kill], ['THEN', 'SHOTS AND PROOF SIGN THEMSELVES']]],
      ['RACE', [['THEIR ANSWER', C.answer], ['WINDOW OPENS', C.win], ['THEIR REBUILD', C.rebuild]]],
      ['COST', [['CHARGE', C.charge], ['MOVE CHARGE', 'NONE', 'primary'], ['WHILE AWAY', C.away]]]];
    const rows = [['TARGET', C.target], ['ORE TO WIN', C.ore], ['SHIELD', C.shield], ['THEIR COMMAND SHIP', C.cmd], ['GUARDS', C.guards], ['NOW', C.now]];
    if (opts.foot) rows.push(opts.foot);
    const ore0 = row && row.stored_ore != null ? row.stored_ore : null, verb0 = siegeVerb(ore0);
    /* The ore to win known only once the plan is read goes onto the commit then. */
    const reverb = ore => { const f = C.now.closest('.sx-float'), b = f && [...f.querySelectorAll('.sui-screen-btn')].find(x => x.textContent === verb0); if (b && ore0 == null && ore != null) b.textContent = siegeVerb(ore); };
    preview().then(() => reverb(plan && plan.ore != null ? plan.ore : null), () => {});
    return Shell.ticket({
      title: 'Raid ' + K.placeText(planetId) + ' · Siege', rows, groups, verb: verb0, w: 560,
      sign: async () => {
        if (!pv || !plan) throw Error('Reading the siege. Try again in a moment.');
        if (plan.reaches === false) throw Error('Nothing of ' + name(lead.player_id) + ' reaches their Command Ship.');
        if (pv.refusal) throw Error(pv.refusal.words || 'Raid refused.');
        if (pv.raider !== lead.player_id || (plan.lead && plan.lead.player_id !== lead.player_id)) throw Error('The lead changed. Review again.');
        const r = await S.submitRaid({ planet: planetId, raider: lead.player_id, operator: op, preview: pv }, () => true);
        if (!r || r.ok !== true) throw Error((r && r.refusal && r.refusal.words) || 'Siege outcome unavailable. Check Raids before trying again.');
        return { message: (r.result && r.result.words) || 'SIEGE SENT · ' + K.up(name(lead.player_id)) };
      },
    });
  }
  window.ArmadaRaid.siege = (planet, opts) => siegeTicket(planet, opts);
  window.ArmadaRaid.siegeWords = siegeWords;

  /* R4: every target of the list on one plane: stored ore across, score up, the picked ones in the primary colour. A dot
     is the way to its row (or, past this page, to its raid ticket). The whole list is read (500 at most). */
  function plot(ctx, shown, pageRows, pick) {
    const box = K.col(K.loading('READING TARGETS'));
    box.dataset.plot = '1';
    Promise.resolve(S.warTargets(shown, 0, 500)).then(all => {
      if (!ctx.alive()) return;
      const rows = ((all && Array.isArray(all.rows)) ? all.rows : pageRows).filter(r => r && r.stored_ore != null && r.score != null);
      if (!rows.length) { put(box, K.empty('NOTHING TO PLOT')); return; }
      const maxOre = Math.max(1, ...rows.map(r => Number(r.stored_ore) || 0));
      const plane = K.el('div', 'ar-plot');
      plane.style.cssText = 'position: relative; height: 220px; margin-inline-start: var(--spacing-md); border-left: 1px solid var(--border-subtle); border-bottom: 1px solid var(--border-subtle)';
      for (const r of rows) {
        const dot = K.el('a', 'ar-dot'), picked = !!(r.gate && r.gate.picked), open = !!(r.window && r.window.open);
        dot.href = '#'; dot.setAttribute('role', 'button');
        dot.setAttribute('aria-label', K.placeText(r.planet, null, true) + ' · ore ' + K.num(r.stored_ore) + ' · score ' + K.num(r.score));
        dot.title = dot.getAttribute('aria-label');
        dot.style.cssText = 'position: absolute; width: 6px; height: 6px; margin: -3px 0 0 -3px; background: var(--' + (picked ? 'accent-primary' : open ? 'text-warning' : 'border-strong') + ')';
        dot.style.left = (100 * (Number(r.stored_ore) || 0) / maxOre).toFixed(1) + '%';
        dot.style.top = (100 - Math.max(0, Math.min(100, Number(r.score) || 0))).toFixed(1) + '%';
        dot.dataset.planet = r.planet;
        dot.addEventListener('click', e => { e.preventDefault(); pick(r); });
        plane.append(dot);
      }
      put(box, K.tight(K.L('SCORE ↑ · ORE →', 'hint'), K.sp(), K.L(K.num(rows.length) + ' TARGETS', 'hint'), K.L('PICKED', 'primary'), K.L('OPEN', 'warning')), plane,
        K.tight(K.L('0', 'hint'), K.sp(), K.L(K.num(maxOre) + ' ORE', 'hint')));
    }, e => { if (ctx.alive()) put(box, K.failed(e)); });
    return box;
  }

  /* Raid targets: Raid's own scan, best first: why each window is open, what of theirs guards it, TEST IN SIM and
     RAID (THE raid ticket, here). The screen opens on what Raid picked; when it picked nothing it opens on the open
     windows (or, with none, on every target) and says NONE PICKED, so the list is never an empty page. */
  function targets(ctx, want) {
    const T = mem.targets;
    ctx.load(async () => {
      /* W5: a page is what the pane shows (as the roster's FIT), not a fixed ten. */
      const size = Math.max(4, fitRows(ctx, 150, 6) - T.trim);
      let shown = T.filter, t = await S.warTargets(shown, T.page, size);
      const c = (t && t.counts) || {};
      if (t && Array.isArray(t.rows) && shown === 'picked' && !T.chosen && c.picked === 0 && (c.window_open > 0 || c.raidable > 0)) {
        shown = c.window_open > 0 ? 'open' : 'all';
        t = await S.warTargets(shown, 0, size);
      }
      const [arm, acct] = await Promise.all([fleet().catch(() => null), S.accountContext().catch(() => null)]);
      return [t, arm, acct, shown];
    }, ([t, arm, acct, shown]) => {
      if (!t || !Array.isArray(t.rows)) throw Error('Targets unavailable.');
      const box = K.stack(), status = K.col(), c = t.counts || {};
      const op = acct && PLAYER.test(acct.player_id || '') ? acct.player_id : null, myGuild = acct && GUILD.test(acct.guild_id || '') ? acct.guild_id : '';
      const leads = arm ? arm.rows.filter(r => r && PLAYER.test(r.player_id)) : [];
      for (const r of leads) r.__profiles = arm.profiles;
      const best = leads.filter(r => canRaid(r) && r.planet_id && !r.err).sort((a, b) => Number(b.charge || 0) - Number(a.charge || 0))[0] || null;
      const lead = (want && want.raider && leads.find(r => r.player_id === want.raider)) || best;
      let on = Math.max(0, t.rows.findIndex(r => want && r.planet === want.planet));
      const turn = (filter, page) => { if (filter !== T.filter) T.trim = 0; T.filter = filter; T.page = page; T.chosen = true; ctx.refresh(); };
      const picked = r => !!(r.gate && r.gate.picked), own = r => !!(myGuild && r.guild === myGuild), none = c.picked === 0;
      const gateWords = r => voice((r.gate && r.gate.blocked_by) || 'not picked');
      async function raid(row) {
        status.replaceChildren();
        try { const ok = await raidTicket(row.planet, { row, lead: lead && lead.player_id }); if (ok && ctx.alive()) ctx.refresh(); }
        catch (e) { if (ctx.alive()) put(status, K.failed(e)); }
      }
      /* AS: a shut row tests a siege (#sim/siege/…) and opens THE siege ticket. */
      const shut = r => !(r.window && r.window.open);
      const test = (r, label) => K.link(label || 'TEST', '#sim/' + (shut(r) ? 'siege/' : 'raid/') + r.planet + (lead ? '/' + lead.player_id : ''));
      async function siege(row) {
        status.replaceChildren();
        try { const ok = await siegeTicket(row.planet, { row, lead: lead && lead.player_id }); if (ok && ctx.alive()) ctx.refresh(); }
        catch (e) { if (ctx.alive()) put(status, K.failed(e)); }
      }
      /* AS: the picked SHUT row's path (Armada-Targets-Shut): their Command Ship, who soaks in order, our lead's reach and
         shots, their rebuild, charge now, home exposed (mcp_siege_plan for the page's lead, read once a row). */
      const plans = new Map();
      function siegePath(r) {
        const key = r.planet + '|' + (lead ? lead.player_id : ''), got = plans.get(key);
        const box = K.col(); box.dataset.siege = r.planet; box.classList.add('bx');
        if (!got) {
          plans.set(key, { reading: true });
          Promise.resolve(S.siegePlan(r.planet, lead && lead.player_id)).then(p => { plans.set(key, { p }); if (ctx.alive() && !T.plot) paint(); },
            e => { plans.set(key, { e }); if (ctx.alive() && !T.plot) paint(); });
        }
        if (!got || got.reading) return K.add(box, [K.loading('READING THE SIEGE', { quiet: true })]);
        if (got.e) return K.add(box, [K.failed(got.e, () => { plans.delete(key); paint(); })]);
        const p = got.p, w = siegeWords(p), owner = K.up(Shell.named(nameFor(r.player, r.name, r.planet) || p.owner || '—', r.player || p.owner));
        const nm = K.up(K.placeText(r.planet));
        if (p.open) return K.add(box, [K.tight(K.L(nm + ' · OPEN NOW', 'warning'), K.sp(), K.link('RAID ' + nm, () => raid(r)))]);
        const ore = p.exposed && p.exposed.ore;
        K.add(box, [K.tight(K.L(nm + ' · SHUT', 'warning'), K.L('KILL ' + owner + "'S COMMAND SHIP TO OPEN IT", 'hint')),
          fact('THEIR CMD SHIP', w.cmd + (w.rebuild !== '—' ? ' · THEIR REBUILD ' + w.rebuild : '')),
          fact('SOAKS IN ORDER', w.soaks + (w.counters ? ' · ' + w.counters : ''), w.blockers.length ? 'warning' : null),
          fact('OUR LEAD', w.lead + (w.dies ? ' · ' + w.dies : ''), p.reaches === false || w.dies ? 'destructive' : 'primary'),
          K.tight(K.L('CHARGE NOW ' + (p.lead && p.lead.charge != null ? p.lead.charge : '—'), 'hint'),
            p.exposed && p.exposed.planet ? K.L(K.up(K.placeText(p.exposed.planet)) + ' EXPOSED' + (ore != null ? ' ' + K.num(ore) : '') + (p.exposed.seconds_range ? ' · ≈ ' + K.span(p.exposed.seconds_range[1]) : ''), 'warning') : null,
            K.sp(), test(r, 'TEST IN SIM'), K.disable(K.btn('SIEGE ' + nm, 'primary', () => siege(r)), p.reaches === false))]);
        return box;
      }
      /* The owner by name, their guild's tag beside it; a member of our own guild says so in our colour. */
      function ownerCell(r) {
        if (!r.player) return '—';
        const g = r.guild ? known(r.guild) : null, tag = own(r) ? K.L('YOURS', 'primary') : g && g.tag ? K.L(g.tag, 'hint') : null;
        return K.tight(who(r.player, nameFor(r.player, r.name, r.planet), true), tag);
      }
      /* R4: what of theirs hits us: the owner's online weapons that reach an ambit our lead's fleet stands in, read for
         the page at once (mcp_hits_us); the ambit hit most and how many; their planet's cannon when nothing else. */
      const hits = new Map();
      function hitsUs(r) {
        const h = hits.get(r.planet);
        if (!h || h.hits == null) return K.L('—', 'hint');
        const cannons = Number(h.cannons) || 0;
        if (!h.hits) return cannons ? K.L('PDC ' + cannons, 'warning') : K.L('NONE', 'primary');
        const by = h.by_ambit || {}, amb = AMBITS.filter(a => by[a] > 0).sort((a, b) => by[b] - by[a])[0];
        const cellN = K.tight(amb ? K.sic(amb) : null, K.L((amb ? K.up(amb) + ' ' : '') + (amb ? by[amb] : h.hits), 'warning'));
        cellN.title = (h.by_type || []).map(x => x.n + ' ' + x.type).join(', ');
        cellN.dataset.hits = String(h.hits);
        return cellN;
      }
      if (lead && S.hitsUs && t.rows.length) Promise.resolve(S.hitsUs(lead.player_id, t.rows.map(r => r.planet))).then(v => {
        if (!ctx.alive() || !v || !Array.isArray(v.rows)) return;
        for (const h of v.rows) if (h && h.planet) hits.set(h.planet, h);
        if (!T.plot) paint();
      }, () => {});
      function notPicked(r) {
        if (picked(r)) return K.B(r.patrol ? 'HUNT' : 'PICKED', 'solid');
        if (r.reach && r.reach.raiders === 0 && r.reach.ambit) return K.L(K.up(r.reach.ambit) + ': NO REACH', 'destructive');
        return whole(gateWords(r), 'warning');
      }
      function paint() {
        const top = K.row(chip('PICKED ' + (c.picked == null ? '' : c.picked), shown === 'picked', () => turn('picked', 0)),
          chip('OPEN ' + (c.window_open == null ? '' : c.window_open), shown === 'open', () => turn('open', 0)), chip('ALL ' + (c.raidable == null ? '' : c.raidable), shown === 'all', () => turn('all', 0)),
          chip('ORE × SCORE', T.plot, () => { T.plot = !T.plot; paint(); }), K.sp(),
          K.link('RAID ORDER', '#armada/orders/raid'));
        const gates = K.tight(none ? K.L('NONE PICKED', 'warning') : null, K.L('MIN SCORE ' + (t.min_score == null ? '—' : K.num(t.min_score)), none ? 'warning' : 'hint'), K.L('MIN ORE ' + (t.min_ore == null ? '—' : K.num(t.min_ore)), 'hint'),
          t.scanned_at_ms ? K.L('SCANNED ' + K.ago(t.scanned_at_ms) + ' AGO', 'hint') : null, K.sp(), K.link('DOCTRINE', '#armada/orders/doctrine'));
        gates.dataset.gates = '1';
        if (!t.rows.length) {
          const scan = (t.gaps || []).find(g => g && g.key === 'targets' && g.why);
          put(box, top, gates, scan ? whole(K.up(scan.why), 'hint') : K.empty(shown === 'picked' ? 'NONE PICKED' : shown === 'open' ? 'NO OPEN WINDOW' : 'NO TARGETS'), status);
          return;
        }
        const sel = t.rows[on] || t.rows[0], whyCol = none || t.rows.some(r => !picked(r) && r.window && r.window.open);
        const cols = [['PLANET', 20], ['OWNER', 18], ['ORE', 7], ['SCORE', 7], ['OPEN BECAUSE', 16], whyCol && none ? ['NOT PICKED', 18] : ['HITS US', 12], ['', 12]];
        const place = (r, i) => { const n = K.place(r.planet, null, { link: false, tone: 'accent' }); n.classList.add('ar-place'); return pickCell(n, 'Target ' + K.placeText(r.planet, null, true), i === on, () => { on = i; paint(); }); };
        const table = pickRows(K.table(cols, t.rows.map((r, i) => {
          const ob = openBecause(r), open = !!(r.window && r.window.open);
          return [place(r, i), ownerCell(r), K.num(r.stored_ore), r.score == null ? '—' : K.num(r.score), K.L(ob[0], ob[1]), whyCol && none ? notPicked(r) : hitsUs(r),
            K.tight(test(r), open ? K.link('RAID', () => raid(r)) : shut(r) ? K.link('SIEGE', () => siege(r)) : picked(r) ? K.link('RAID', () => raid(r)) : null)];
        }), { doors: (r, i) => [K.planetDoor(t.rows[i].planet), door(t.rows[i].planet)] }), i => { on = i; paint(); }, on);
        table.classList.add('ar-targets');
        table.querySelectorAll('tbody tr').forEach((tr, i) => { if (own(t.rows[i])) tr.dataset.own = '1'; if (!picked(t.rows[i])) tr.dataset.unpicked = '1'; });
        const why = !picked(sel) ? (sel.gate && sel.gate.blocked_by) || '' : '';
        const exposed = lead && !lead.err && lead.ore != null ? lead.ore : null;
        const foot = K.row(K.L('LEAD', 'hint'), lead ? ownLink(lead.player_id, lead.name, 20) : K.L('NONE', 'warning'),
          lead ? K.L('CHARGE ' + K.charge(lead.charge) + ' OF 5', 'hint') : null, exposed != null ? K.L('HOME EXPOSED ' + K.num(exposed), 'warning') : null, K.sp(),
          why ? whole(voice(why), 'warning') : null,
          shut(sel) ? K.disable(K.btn('SIEGE ' + K.up(K.placeText(sel.planet)), 'primary', () => siege(sel)), !op)
            : K.disable(K.btn('RAID ' + K.up(K.placeText(sel.planet)), picked(sel) ? 'primary' : 'secondary', () => raid(sel)), !op));
        foot.dataset.foot = 'targets';
        if (T.plot) { put(box, top, gates, plot(ctx, shown, t.rows, r => { const i = t.rows.findIndex(x => x.planet === r.planet); if (i >= 0) { on = i; T.plot = false; paint(); } else raid(r); }), status, foot); return; }
        put(box, top, gates, table, pager(t.page, t.page_size || 10, t.total == null ? t.rows.length : t.total, p => turn(shown, p)), shut(sel) ? siegePath(sel) : null, status, foot);
        learn(ctx, [...t.rows.map(r => r.guild), ...t.rows.filter(r => r.player && !nameFor(r.player, r.name, r.planet)).map(r => r.player)], paint);
      }
      paint();
      /* The raid address (#armada/orders/raid/<planet>/<raider>) opens THE ticket over the list, once: the address is
         Targets' own by then, so a redraw does not open it again. */
      if (want && want.open) { const r = t.rows.find(x => x.planet === want.planet); setTimeout(() => { if (ctx.alive()) raid(r || { planet: want.planet, loose: true }); }, 0); }
      return box;
    }, 'READING TARGETS');
  }

  function doctrine(ctx, versions) {
    if (versions) return doctrineVersions(ctx);
    ctx.load(() => Promise.allSettled([S.doctrine('14d'), S.raidSettings(), S.protection(), S.warTargets('all', 0, 500), operator()]), rs => {
      const [d, rc, pr, t, op] = rs.map(val);
      if (!rc) throw Error(say(rs[1].reason));
      const cfg = rc.config, ver = d && d.version, status = K.col();
      const draft = { posture: cfg.posture, rivals_first: cfg.rivals_first, hunt_only: cfg.hunt_only, hunt_bots_only: cfg.hunt_bots_only, protect: pr ? pr.protect_own : null };
      const top = head('ORDERS', '#armada/orders/raid', 'DOCTRINE', ver ? K.B('VERSION ' + ver.v) : null, K.sp(), K.link('OLDER VERSIONS', '#armada/orders/doctrine/versions'), K.link('TEST IN SIM', '#sim'));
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

  /* ── Roster ───────────────────────────────────────────────────────────── */
  const beh = r => r.behaviour || r.profile || r.role || '';
  /* A behaviour is called by its profile's own display name; the built-in the registry files as "bait" is the Decoy. */
  function labelOf(profiles, id) {
    const p = profiles.find(x => x.id === id);
    return K.up(p ? String(p.label || p.id).split(' — ')[0] : id === 'bait' ? 'decoy' : id || '—');
  }
  function rowState(r) {
    if (r.err) return ['UNREAD', 'destructive'];
    if (!r.planet_id) return beh(r) === 'founder' ? ['FOUNDER', 'default'] : ['NO PLANET', 'warning'];
    /* The chain's cycle, not a proof at work (cycle, above): MINE READY · MINE OPEN · REFINE READY · REFINE OPEN. */
    const c = cycle(r);
    return c ? [c[0], c[1] > 0 ? 'default' : 'solid', c[1] > 0 ? 'READY IN ' + K.span(c[1]) : ''] : ['IDLE', 'default'];
  }
  /* What is wrong with a replicant, worst first: not read, structs lost, structs damaged, nowhere to work. 0 = nothing.
     (The header's count is acts waiting on the player; this is the roster's own word for a replicant in trouble.) */
  function trouble(r, t) {
    if (r.err) return 4;
    if (t && t.destroyed > 0) return 3;
    if (t && t.damaged > 0) return 2;
    if (!r.planet_id && beh(r) !== 'founder') return 1;
    return 0;
  }
  /* M13: why, in words, worst first. A replicant can be in trouble for more than one thing. */
  function troubleWords(r, t) {
    const out = [];
    if (r.err) out.push('NOT READ');
    if (t && t.destroyed > 0) out.push(t.destroyed + ' LOST');
    if (t && t.damaged > 0) out.push(t.damaged + ' DAMAGED');
    if (!r.planet_id && beh(r) !== 'founder') out.push('NO PLANET');
    return out;
  }
  /* #13: the act that answers a replicant's worst trouble, at the end of its row, so the trouble list is also the
     to-do list. NOT READ → READ AGAIN (the roster read fresh), LOST → REBUILD (the Order that rebuilds losses),
     NO PLANET → EXPLORE (its ticket). A damaged hull has no act: nothing on the chain repairs a struct. */
  function troubleAct(ctx, r, t) {
    const worst = trouble(r, t), name = K.up(r.name || r.player_id);
    if (worst === 4) return K.name(K.link('READ AGAIN', () => { fleet(true).then(() => { if (ctx.alive()) ctx.refresh(); }, e => flash(ctx, e)); }), 'Read ' + name + ' again');
    if (worst === 3) return K.name(K.link('REBUILD', '#armada/orders/rebuild_losses'), 'Rebuild ' + name + '\'s losses');
    if (worst === 1) return K.name(K.link('EXPLORE', () => exploreTicket(ctx, r)), 'Explore with ' + name);
    return null;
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
  const draw = r => Number(r.load || 0) + Number(r.structs_load || 0);
  const idNum = id => { const m = /-(\d+)$/.exec(String(id || '')); return m ? Number(m[1]) : null; };
  /* The roster's columns: [heading, width %, sort key, reading for the sort (null sorts last), most-first on the first press]. */
  const COLS = [
    ['CALLSIGN', 28, 'name', r => String(r.name || r.player_id).toLowerCase(), false],
    ['BEHAVIOUR', 13, 'behaviour', r => beh(r), false],
    ['PLANET', 11, 'planet', r => idNum(r.planet_id), false],
    ['ALPHA', 8, 'alpha', r => (r.err ? null : Number(r.alpha_ualpha || 0)), true],
    ['ORE', 6, 'ore', r => (r.err ? null : Number(r.ore || 0)), true],
    /* Structs: how many, and their health. It sorts by health, the worst hurt first. */
    ['STRUCTS', 11, 'health', (r, t) => (t && t.structs ? (t.hp_max > 0 ? t.hp / t.hp_max : 0) - t.destroyed : null), false],
    ['POWER', 8, 'power', r => (r.err ? null : draw(r)), true],
    ['CHARGE', 7, 'charge', r => Number(r.charge || 0), true],
    ['STATE', 11, 'state', r => rowState(r)[0], false],
  ];
  /* In a window too narrow for all of them, columns leave in this order (each is still on the replicant's own screen). */
  const GIVE = ['planet', 'power', 'charge', 'ore'];
  const SORTS = { stale: r => Number(r.fetched_at_ms || 0) };
  for (const c of COLS) SORTS[c[2]] = c[3];
  const SIZES = [[0, 'FIT'], [50, '50'], [100, '100'], [250, '250']];

  /* As many 21px rows as the room shows without scrolling: under the filters, over the totals and the pager. */
  function pageSize(ctx) {
    const body = ctx.host.closest ? ctx.host.closest('.sx-body') || ctx.host : ctx.host, h = body.clientHeight || 0;
    return h ? Math.max(8, Math.min(60, Math.floor((h - 100) / 21))) : 15;
  }
  /* Structs and health per replicant: one answer for the whole roster. A desktop app that does not serve it leaves the columns as dashes. */
  function structTotals(ids) {
    const core = window.__TAURI__ && window.__TAURI__.core;
    if (!core || !core.invoke) return Promise.resolve(null);
    return Promise.resolve(core.invoke('mcp_armada_structs', { filter: { hull_group: { owners: ids, condition: 'all', view: 'owners' } }, page: 0, page_size: 1 }))
      .then(v => (v && Array.isArray(v.owners) ? new Map(v.owners.map(o => [o.owner, o])) : null), () => null);
  }
  function roster(ctx) {
    const R = mem.roster, rest = ctx.rest;
    /* A route opens the roster on a behaviour, sorted: roster/<primary>/<behaviour>/<sort>. */
    if (PLAYER.test(rest[0] || '') && rest[1]) { R.group = rest[1] === 'all' ? '' : rest[1]; R.sort = SORTS[rest[2]] ? rest[2] : ''; R.desc = R.sort !== 'stale'; R.page = 0; R.q = ''; }
    /* W11: the filter is in the address (roster/by/<behaviour>, roster/by/trouble), so Back and a copied address keep it. */
    if (rest[0] === 'by' && rest[1]) { const g = rest[1] === 'trouble' ? ':trouble' : rest[1] === 'all' ? '' : rest[1]; if (g !== R.group) { R.group = g; R.page = 0; } }
    const address = () => { try { history.replaceState(history.state, '', '#armada/roster' + (R.group ? '/by/' + encodeURIComponent(R.group === ':trouble' ? 'trouble' : R.group) : '')); } catch (e) { /* the filter still shows */ } };
    ctx.load(() => fleet(), a => {
      if (!a.rows.length) return [K.empty('NO REPLICANTS YET'), K.row(K.sp(), K.btn('REPLICATE', 'primary', '#armada/replicate'))];
      const known = new Set(a.rows.map(r => r.player_id));
      for (const id of [...mem.sel]) if (!known.has(id)) mem.sel.delete(id);
      const box = K.stack(), groups = [...new Set(a.rows.map(beh))].sort((x, y) => a.rows.filter(r => beh(r) === y).length - a.rows.filter(r => beh(r) === x).length);
      let totals = null, trim = 0, passes = 0, gone = 0;
      const tot = r => (totals ? totals.get(r.player_id) || { structs: 0, damaged: 0, destroyed: 0, hp: 0, hp_max: 0 } : null);
      const bad = r => trouble(r, tot(r));
      function paint() {
        const q = R.q.trim().toLowerCase();
        let rows = a.rows.filter(r => (R.group === ':trouble' ? bad(r) > 0 : !R.group || beh(r) === R.group) && (!q || [r.name, r.player_id, r.planet_id, K.places.name(r.planet_id), r.chain_name].some(v => String(v || '').toLowerCase().includes(q))));
        const key = SORTS[R.sort];
        if (key) {
          const dir = R.desc ? -1 : 1;
          rows = rows.map(r => [key(r, tot(r)), r]).sort((x, y) => (x[0] == null ? (y[0] == null ? 0 : 1) : y[0] == null ? -1 : x[0] < y[0] ? -dir : x[0] > y[0] ? dir : 0)).map(x => x[1]);
        } else if (R.group === ':trouble') rows = rows.slice().sort((x, y) => bad(y) - bad(x));
        const size = R.size || Math.max(5, pageSize(ctx) - trim), pages = Math.max(1, Math.ceil(rows.length / size));
        if (R.page >= pages) R.page = pages - 1;
        const view = rows.slice(R.page * size, R.page * size + size), set = g => { R.group = g; R.page = 0; address(); paint(); };
        const find = K.input('Find a replicant', 'FIND', R.q, v => { R.q = v; R.page = 0; paint(); const f = box.querySelector('input[aria-label="Find a replicant"]'); if (f) { f.focus(); f.setSelectionRange(v.length, v.length); } });
        find.style.width = '120px';
        const wrong = a.rows.filter(r => bad(r) > 0).length;
        /* D5: a chip for every behaviour the roster holds (yours too), whole: the chips sum to ALL. */
        const top = K.row(chip('ALL ' + K.num(a.rows.length), !R.group, () => set('')), groups.map(g => chip(labelOf(a.profiles, g) + ' ' + K.num(a.rows.filter(r => beh(r) === g).length), R.group === g, () => set(g))),
          wrong ? chip('IN TROUBLE ' + K.num(wrong), R.group === ':trouble', () => set(':trouble'), 'destructive') : null, K.sp(), find);
        top.dataset.chips = '1';
        /* Only this page's rows are ever built: the roster may hold thousands. */
        /* In trouble: the last column says why (the state a troubled replicant is in is on its own screen). */
        const WHY = ['WHY', 11, 'state', (r, t) => trouble(r, t), true];
        const hidden = R.all ? [] : GIVE.slice(0, gone);
        const cols = COLS.filter(c => !hidden.includes(c[2])).map(c => (c[2] === 'state' && R.group === ':trouble' ? WHY : c)).concat(R.group === ':trouble' ? [['', 11, 'fix', null, false]] : []), keys = cols.map(c => c[2]), only = cells => keys.map(k => cells[k]);
        const table = view.length ? K.table(cols.map(c => [c[0], c[1]]), view.map(r => {
          const [word, mod, tip] = rowState(r), name = r.name || r.player_id, t = tot(r);
          const c = K.chk('', mem.sel.has(r.player_id), on => {
            if (on) mem.sel.add(r.player_id); else mem.sel.delete(r.player_id);
            const tr = c.closest('tr'); if (tr) tr.classList.toggle('sx-on', on);
            paintFoot();
          });
          c.classList.add('ar-pick');
          const tick = c.querySelector('input');
          tick.dataset.id = r.player_id; tick.setAttribute('aria-label', 'Select ' + name);
          const cell = K.tight(c, K.pp(r.pfp_attrs || null, 18), named(name, 20));
          cell.classList.add('ar-who');
          let structs = '—';
          if (t) {
            /* Health is the kit's: the bar by state with its number beside it (never the number on a title alone). */
            let hp = null;
            if (t.destroyed > 0) hp = K.L(t.destroyed + ' LOST', 'destructive');
            else if (t.hp_max > 0) { hp = health(t.hp, t.hp_max, { width: 28 }); if (t.damaged) hp.title += ' · ' + t.damaged + ' DAMAGED'; }
            structs = K.tight(K.L(String(t.structs)), t.structs ? hp : null);
          }
          const stateBadge = K.B(word, mod); if (tip) stateBadge.title = tip;
          return only({ name: cell, behaviour: named(labelOf(a.profiles, beh(r)), 14), planet: planet(ctx, r.planet_id, false, true), alpha: r.err ? '—' : alpha(r.alpha_ualpha), ore: r.err ? '—' : K.num(r.ore), health: structs,
            power: r.err ? '—' : K.watts(draw(r)), charge: K.bat(level(r.charge)),
            state: R.group === ':trouble' ? named(troubleWords(r, t).join(' · ') || word, 22, trouble(r, t) >= 3 ? 'destructive' : 'warning') : stateBadge, fix: R.group === ':trouble' ? troubleAct(ctx, r, t) : null });
        }), { onRow: i => Shell.open(view[i].player_id), doors: (r, i) => K.personDoors(view[i].player_id, view[i].planet_id, view[i].name) }) : K.empty('NO REPLICANT MATCHES');
        if (view.length) {
          table.classList.add('ar-roster');
          table.classList.toggle('ar-all', R.all);
          table.querySelectorAll('tbody tr').forEach((tr, i) => tr.classList.toggle('sx-on', mem.sel.has(view[i].player_id)));
          /* A heading sorts by its column; again turns it round. */
          table.querySelectorAll('thead th').forEach((th, i) => {
            const c = cols[i]; if (!c || !c[3]) return;
            const on = R.sort === c[2], go = () => { if (on) R.desc = !R.desc; else { R.sort = c[2]; R.desc = c[4]; } R.page = 0; paint(); };
            th.tabIndex = 0; th.setAttribute('role', 'button'); th.classList.add('ar-sort');
            th.setAttribute('aria-sort', on ? (R.desc ? 'descending' : 'ascending') : 'none'); th.dataset.sort = c[2];
            if (on) { th.classList.add('sui-text-primary'); th.append(K.ic(R.desc ? 'caret-down' : 'caret-up')); }
            th.addEventListener('click', go);
            th.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
          });
          /* The totals of everything that matches, not of the page. */
          const sum = f => rows.reduce((n, r) => n + (r.err ? 0 : Number(f(r)) || 0), 0), tfoot = K.el('tfoot'), tr = K.el('tr', 'ar-total');
          const hurt = totals ? rows.filter(r => { const t = tot(r); return t.damaged > 0 || t.destroyed > 0; }).length : null;
          [...only({ name: K.L('TOTAL · ' + K.num(rows.length), 'hint'), behaviour: '', planet: '', alpha: alpha(sum(r => r.alpha_ualpha)), ore: K.num(sum(r => r.ore)),
            health: totals ? K.tight(K.L(K.num(rows.reduce((n, r) => n + tot(r).structs, 0))), K.L(hurt + ' HURT', hurt ? 'warning' : 'hint')) : '—', power: K.watts(sum(draw)), charge: '', state: '' }), '']
            .forEach((v, i) => { const td = K.el(i ? 'td' : 'th', 'sui-text-label'); K.add(td, [v]); tr.append(td); });
          tfoot.append(tr); table.querySelector('table').append(tfoot);
        }
        const foot = K.col();
        foot.classList.add('ar-foot');
        function paintFoot() {
          const n = mem.sel.size, line = pager(R.page, size, rows.length, p => { R.page = p; paint(); });
          K.add(line, [K.L('ROWS', 'hint'), SIZES.map(([v, label]) => chip(label, R.size === v, () => { R.size = v; R.page = 0; trim = 0; passes = Math.min(passes, 4); paint(); })),
            rows.every(r => mem.sel.has(r.player_id)) ? null : K.link('SELECT ALL ' + K.num(rows.length), () => { for (const r of rows) mem.sel.add(r.player_id); paint(); })]);
          /* W11: what is ticked, the way to untick it, and the act on it, together and first on the line: the act is
             a button, never a link in the corner. A tick on another page is never a surprise. */
          const aim = mem.become && a.profiles.some(x => x.id === mem.become) ? mem.become : null;
          const picked = n || aim ? K.tight(n ? chip(K.num(n) + ' SELECTED · CLEAR', true, () => { mem.sel.clear(); paint(); }) : null,
            aim ? chip('TO ' + labelOf(a.profiles, aim) + ' · CANCEL', true, () => { mem.become = null; paint(); }) : null,
            n ? K.btn('SET BEHAVIOUR · ' + K.num(n), 'primary', '#armada/roster/retune') : K.L('TICK REPLICANTS', 'hint')) : null;
          if (picked) picked.dataset.selection = '1';
          /* L3: a column that left a narrow window is named, with the way to have every column back (the table then
             scrolls sideways). */
          const names = hidden.map(k => COLS.find(c => c[2] === k)[0]);
          const colsLine = names.length ? K.tight(K.L('NOT SHOWN · ' + names.join(' · '), 'warning'), K.sp(), K.link('SHOW ALL COLUMNS', () => { R.all = true; paint(); }))
            : R.all ? K.tight(K.L('ALL COLUMNS', 'hint'), K.sp(), K.link('FIT THE WINDOW', () => { R.all = false; gone = 0; passes = 0; paint(); })) : null;
          if (colsLine) colsLine.dataset.cols = names.length ? 'hidden' : 'all';
          put(foot, picked, colsLine, line);
        }
        paintFoot();
        put(box, top, table, foot);
        /* Once it is on the screen: a table wider than the room gives a column up (never a clipped last column); a row of
           filters that wrapped pushed the pager under the edge, so the page gives rows back until it shows. */
        if (passes < 8) setTimeout(() => {
          if (!ctx.alive() || !box.isConnected) return;
          const body = ctx.host.closest ? ctx.host.closest('.sx-body') : null, over = body && !R.size ? body.scrollHeight - body.clientHeight : 0;
          /* (The PLANET column goes first and the map door at the row's end stays; a table still too wide after every
             column it can give drops the map door itself: K.table.) */
          if (view.length && !R.all && table.scrollWidth > table.clientWidth + 1 && gone < GIVE.length) { passes++; gone++; paint(); }
          else if (over > 0 && size > 5) { passes++; trim += Math.ceil(over / 21); paint(); }
        }, 0);
      }
      paint();
      structTotals(a.rows.map(r => r.player_id)).then(m => { if (m && ctx.alive()) { totals = m; paint(); } });
      /* A window that changed size starts the fit again with every column. */
      const again = () => { if (ctx.alive() && box.isConnected) { gone = 0; trim = 0; passes = 0; paint(); } };
      window.addEventListener('resize', again);
      ctx.cleanup(() => window.removeEventListener('resize', again));
      return box;
    }, 'READING THE ROSTER');
  }

  /* Health is the kit's (K.health: the bar by state, "2 OF 3" beside it). Its bar sits in a flex box that gives it no
     width of its own (kit.css has no rule for `.sx-health-bar > .sui-progress-bar`), so it drew 0px wide: the bar is
     told to fill its box here until the kit says so itself. */
  function health(now, max, opts) {
    const h = K.health(now, max, opts), bar = h.querySelector('.sx-health-bar > .sui-progress-bar');
    if (bar) bar.style.flex = '1 1 auto';
    return h;
  }
  /* (The replicant's own screen is gone: its readings and acts are the player's page, ORDERS tab — dossier.js.) */

  /* Set behaviour: for the roster's ticks, or (retune/<id>) for one replicant, which leaves the ticks alone.
     D13: nothing is picked on arrival (unless the player came from a behaviour's ASSIGN: that one is their choice),
     and the act is shut until a pick that changes at least one of them. T4: the act has one name, SET BEHAVIOUR. */
  function retune(ctx, one) {
    ctx.load(() => Promise.all([fleet(), S.profiles().catch(() => null)]), ([a, reg]) => {
      const back = '#armada/roster', top = head('ROSTER', back, 'SET BEHAVIOUR');
      const rows = a.rows.filter(r => (one ? r.player_id === one : mem.sel.has(r.player_id)) && r.role !== 'founder');
      if (!rows.length) return [top, K.empty('NO REPLICANTS SELECTED'), K.row(K.link('CHOOSE IN THE ROSTER', '#armada/roster'))];
      const op = a.primary && a.primary.player_id, counts = new Map();
      for (const r of rows) counts.set(beh(r), (counts.get(beh(r)) || 0) + 1);
      let target = !one && mem.become && a.profiles.some(p => p.id === mem.become) ? mem.become : null, turn = 0, effect = [];
      const moves = () => (target ? rows.filter(r => beh(r) !== target).length : 0);
      /* The knock-on the readings can price: what these replicants draw now (the roster's own DRAW: the player and
         its structs), what the new behaviour's whole build would draw on the same footing (the catalogue's draw per
         struct, and each player's own load), the Alpha sitting on them. No reading prices the change in Alpha. */
      const cat = new Map((reg && Array.isArray(reg.catalog) ? reg.catalog : []).map(c => [c.name, Number(c.draw)]));
      const own = rows.reduce((n, r) => n + (r.err ? 0 : Number(r.load || 0)), 0);
      const buildDraw = id => {
        const p = a.profiles.find(x => x.id === id), l = p && Array.isArray(p.loadout) ? p.loadout : null;
        return l && l.length && l.every(b => Number.isFinite(cat.get(b.type_name))) ? l.reduce((n, b) => n + cat.get(b.type_name) * (Number(b.want) || 0), 0) * rows.length + own : null;
      };
      const drawNow = rows.reduce((n, r) => n + (r.err ? 0 : draw(r)), 0), held = rows.reduce((n, r) => n + (r.err ? 0 : Number(r.alpha_ualpha || 0)), 0);
      const cost = () => { const full = target ? buildDraw(target) : null; return [['draw now', power(drawNow)], ['whole build', full == null ? '—' : LN(K.watts(full), full > drawNow ? 'warning' : '')], ['alpha on them', alpha(held)], ['alpha cost', '—']]; };
      const changes = K.sec('WHAT CHANGES', K.empty('NO BEHAVIOUR PICKED')), status = K.col();
      const verb = () => 'SET BEHAVIOUR · ' + K.num(moves() || rows.length);
      const go = K.btn(verb(), 'primary', () => ticket(ctx, {
        title: 'Set behaviour', rows: [['replicants', K.num(moves())], ['become', labelOf(a.profiles, target), 'primary'], ...[...counts].filter(([b]) => b !== target).map(([b, n]) => ['from ' + labelOf(a.profiles, b), K.num(n)]),
          counts.get(target) ? ['already ' + labelOf(a.profiles, target), K.num(counts.get(target)) + ' · UNCHANGED'] : null,
          ...effect.map(e => [e.label, voice(e.value), e.warn ? 'warning' : '']), ...cost()],
        verb: verb(),
        sign: async () => {
          const report = await S.assign({ operator: op, target, rows: rows.filter(r => beh(r) !== target).map(r => ({ id: r.player_id, before: r.profile || r.behaviour || r.role })) }, () => {});
          const done = report.rows.filter(r => r.state === 'Confirmed').length, bad = report.rows.find(r => r.state !== 'Confirmed');
          if (bad) throw Error(done + ' of ' + report.rows.length + ' confirmed. ' + (bad.error || 'The rest were not attempted.'));
          if (!one) mem.sel.clear();
          mem.become = null;
          return { message: K.num(done) + ' SET TO ' + labelOf(a.profiles, target) };
        },
      }), true);
      go.dataset.act = 'set-behaviour';
      async function preview() {
        const mine = ++turn;
        go.textContent = verb();
        K.disable(go, true);
        if (!target) { put(changes.lastChild, K.empty('NO BEHAVIOUR PICKED')); return; }
        if (!moves()) { effect = []; put(changes.lastChild, K.empty('BEHAVIOURS UNCHANGED'), ...cost().map(([k, v, t]) => fact(K.up(k), v, t))); return; }
        put(changes.lastChild, K.loading('READING WHAT CHANGES'));
        try {
          const p = await S.preview(rows.filter(r => beh(r) !== target).map(r => r.player_id), target);
          if (!ctx.alive() || mine !== turn) return;
          effect = Array.isArray(p && p.effect) ? p.effect : [];
          put(changes.lastChild, ...(effect.length ? effect.map(e => fact(K.up(e.label), voice(e.value), e.warn ? 'warning' : '')) : [K.empty('NOTHING ELSE CHANGES')]),
            fact('REPLICANTS', K.num(p && p.players != null ? p.players : moves())), ...cost().map(([k, v, t]) => fact(K.up(k), v, t)));
          K.disable(go, !op);
        } catch (e) { if (ctx.alive() && mine === turn) put(changes.lastChild, K.failed(e)); }
      }
      preview();
      const cols = K.grid('minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1.4fr)',
        K.sec(one ? K.up(rows[0].name || one) : K.num(rows.length) + ' SELECTED', [...counts].map(([b, n]) => fact(labelOf(a.profiles, b), K.num(n))), one ? null : K.link('CHANGE SELECTION', '#armada/roster')),
        K.sec('BECOME', K.radios('ar-become', a.profiles.map(p => [p.id, labelOf(a.profiles, p.id)]), target, v => { target = v; preview(); })), changes);
      cols.classList.add('ar-three');
      return [top, cols, status, K.row(K.sp(), K.btn('CANCEL', 'secondary', back), go)];
    }, 'READING THE ROSTER');
  }

  /* ── Replicate ────────────────────────────────────────────────────────── */
  /* Each behaviour's share of the roster in whole percents that sum to 100 (largest remainder), what it holds now,
     and where that stands against the share: over, under, or at quota. */
  function quotas(c) {
    const snaps = Array.isArray(c.snapshots) ? c.snapshots : [], w = snaps.reduce((n, s) => n + (s.weight > 0 ? s.weight : 0), 0), total = snaps.reduce((n, s) => n + (s.n || 0), 0);
    const raw = snaps.map(s => (w > 0 && s.weight > 0 ? (s.weight / w) * 100 : 0)), pct = raw.map(Math.floor);
    let left = w > 0 ? 100 - pct.reduce((n, v) => n + v, 0) : 0;
    for (const i of raw.map((v, i) => i).sort((x, y) => (raw[y] - pct[y]) - (raw[x] - pct[x]))) { if (left <= 0) break; if (raw[i] > 0) { pct[i]++; left--; } }
    return snaps.map((s, i) => {
      const n = s.n || 0, off = !(w > 0 && s.weight > 0);
      return { id: s.id, n, off, share: pct[i], now: total ? Math.round((n / total) * 100) : 0, diff: off ? 0 : n - Math.round((raw[i] / 100) * total) };
    });
  }
  const shareWords = x => (x.off ? 'OFF' : x.share + '%');
  const standing = x => (x.off ? K.L('—', 'hint') : x.diff > 0 ? K.L('OVER ' + K.num(x.diff), 'warning') : x.diff < 0 ? K.L('UNDER ' + K.num(-x.diff), 'primary') : K.L('AT QUOTA', 'hint'));
  /* What bounds a round, in the words the limits carry on this screen. */
  const BOUND = { energy: 'POWER FOR', chain: 'POWER FOR', ceiling: 'CEILING', hashing: 'HASHING', bridge: 'SIGNER' };
  const boundWord = c => (c.room_reason ? BOUND[c.room_reason] || K.up(c.room_reason) : 'THIS ROUND');
  /* Whether births can happen now, gate by gate: by itself, the queue, the ceiling, power, hashing. Each is
     [name, reading, whether it stops births, where it is shown]: the ceiling and the power limit are tiles at the top
     (W9: every figure is on the screen once); the rest are the state strip. */
  function gates(c) {
    const cfg = c.config || {}, e = c.energy, h = c.hashing, queue = Number(c.queue || 0), reps = Number(c.replicants || 0);
    const out = [
      ['BY ITSELF', cfg.enabled ? 'ON' : 'OFF', !cfg.enabled && !queue, 'strip'],
      ['QUEUED', c.queue == null ? '—' : String(queue), !cfg.enabled && !queue, 'strip'],
      ['CEILING', cfg.ceiling > 0 ? K.num(reps) + ' OF ' + K.num(cfg.ceiling) : 'NONE', cfg.ceiling > 0 && reps >= cfg.ceiling, 'tile'],
      ['POWER FOR', e && e.supportable_more != null ? K.num(e.supportable_more) + ' MORE' : '—', (e && e.supportable_more === 0) || (c.room_now === 0 && (c.room_reason === 'energy' || c.room_reason === 'chain')), 'tile'],
      ['HASHING', h ? (h.saturated ? 'FULL' : (h.running || 0) + ' OF ' + (h.max_concurrent == null ? '—' : h.max_concurrent) + ' BUSY') : '—', !!(h && h.saturated) || (c.room_now === 0 && c.room_reason === 'hashing'), 'strip'],
    ];
    if (c.order_held) out.unshift(['ORDER', 'HELD', true, 'strip']);
    if (c.room_now === 0 && c.room_reason === 'bridge') out.push(['SIGNER', 'DOWN', true, 'strip']);
    return out;
  }
  function replicate(ctx) {
    const seen = { mark: null, busy: false };
    ctx.load(() => Promise.all([S.capacity(), operator(), S.orders().catch(() => null), fleet().catch(() => null)]), ([c, op, st, arm]) => {
      if (!c || !c.config) throw Error('Replication readings unavailable.');
      const profiles = arm ? arm.profiles : [], order = st && Array.isArray(st.orders) ? st.orders.find(o => o.id === 'replicate') : null, e = c.energy;
      const room = Number.isFinite(c.room_now) ? c.room_now : null, status = K.col(), bound = boundWord(c), fits = e && e.supportable_more != null ? e.supportable_more : null;
      const q = quotas(c), inc = Array.isArray(c.incubating) ? c.incubating : [], g = gates(c), stopped = g.filter(x => x[2]), stops = k => g.some(x => x[0] === k && x[2]);
      const none = !(c.config.ceiling > 0), station = e && e.substation_id ? e.substation_id : '';
      /* What this drawing shows of the queue: the watch below reads the page again the moment it is no longer so. */
      const queued = Math.max(0, Number(c.queue) || 0), waiting = Math.max(0, queued - inc.length);
      seen.mark = [queued, c.replicants, inc.length].join('/'); seen.busy = queued > 0 || inc.length > 0;
      /* The limits, each once. POWER FOR is the entry station's figure: how many more connections it holds before
         its equal share falls under what the heaviest of your online replicants needs (auto_replicate.rs real_floor;
         the configured floor when that is the larger). It is named by its station, so it is never read as the
         player's own headroom on Energy (D8); POWER EACH says the share now and the need it is sized at. */
      const floorWords = !e ? '' : e.floor_basis === 'heaviest' && Number.isFinite(e.floor_mw) ? 'HEAVIEST NEEDS ' + K.watts(e.floor_mw).textContent : e.min_share_mw != null ? 'FLOOR ' + K.watts(e.min_share_mw).textContent : '';
      const stats = K.grid(4,
        K.stat('REPLICANTS', K.num(c.replicants), none ? 'NO CEILING' : 'OF ' + K.num(c.config.ceiling) + ' CEILING', stops('CEILING') ? 'warning' : ''),
        K.stat('THIS ROUND', room == null ? '—' : room + ' MORE', room == null ? '' : bound === 'THIS ROUND' ? 'ROUND LIMIT' : 'BOUND BY ' + (bound === 'POWER FOR' ? 'POWER' : bound), room ? 'primary' : 'warning'),
        K.stat('POWER FOR', fits == null ? '—' : K.num(fits) + ' MORE', station ? 'ON STATION ' + station : '', stops('POWER FOR') ? 'warning' : bound === 'POWER FOR' ? 'primary' : ''),
        K.stat('POWER EACH', e ? K.watts(e.connection_capacity_mw) : '—', floorWords));
      stats.dataset.limits = '1';
      const strip = g.filter(x => x[3] === 'strip');
      const state = K.sec(stopped.length ? 'NOT REPLICATING' : inc.length || Number(c.queue || 0) ? 'REPLICATING' : 'READY',
        K.grid(strip.length, ...strip.map(([k, v, stop]) => K.col(K.L(k, 'hint'), K.L(v, stop ? 'warning' : '')))));
      state.dataset.state = stopped.length ? 'stopped' : 'open';
      state.dataset.why = stopped.map(x => x[0]).join(',');
      state.lastChild.firstChild.classList.add('sx-kvs');
      /* D5: the split accounts for every replicant. Founders hold no behaviour Replicate fills, so they are a row
         of their own with no share (the roster's count); the rows then sum to REPLICANTS. */
      const founders = arm ? arm.rows.filter(r => beh(r) === 'founder').length : 0, split = q.reduce((n, x) => n + x.n, 0) + founders;
      const qrows = q.map(x => [K.link(labelOf(profiles, x.id), '#armada/behaviours/' + encodeURIComponent(x.id), ''), K.num(x.n) + ' · ' + x.now + '%', shareWords(x), standing(x)]);
      if (founders) qrows.push([K.link('FOUNDER', '#armada/roster/by/founder', ''), K.num(founders), 'NOT REPLICATED', K.L('—', 'hint')]);
      const sum = K.tight(K.L('TOTAL', 'hint'), K.sp(), K.L(K.num(split), split === Number(c.replicants) ? '' : 'warning'), split === Number(c.replicants) ? null : K.L('OF ' + K.num(c.replicants), 'warning'));
      sum.dataset.split = String(split);
      const left = K.stack(
        K.sec('QUOTAS', qrows.length ? [K.table([['BEHAVIOUR', 34], ['NOW', 24], ['SHARE', 16], ['QUOTA', 26]], qrows), sum] : K.empty('NO BEHAVIOUR HAS A SHARE')));
      const right = K.sec('IN PROGRESS · ' + inc.length, inc.length ? inc.slice(0, 6).map(j => K.tight(named(j.name + ' · ' + labelOf(profiles, j.snapshot), 26), K.sp(), K.L(K.ago(j.started_ms), 'hint'))) : K.empty(waiting ? 'NOT STARTED YET' : 'NO ONE INCUBATING'),
        c.held && c.held.n ? K.kv('WAITING', c.held.n + ' · ' + K.up(c.held.reason === 'energy' ? 'power' : c.held.reason || '—'), 'warning') : null,
        e && e.after_queue_mw != null ? K.kv('EACH AFTER QUEUE', LN(K.watts(e.after_queue_mw), 'warning')) : null,
        K.kv('NEXT ROUND', c.next_round_ms == null ? '—' : K.span(c.next_round_ms / 1000)), K.kv('BORN · 24 H', String(c.births_24h == null ? '—' : c.births_24h)),
        /* Births asked for by hand are not the Order's (it may be off): the last press, when the app holds one. */
        c.last_request && Number.isFinite(Number(c.last_request.count)) ? fact('LAST PRESS', K.num(c.last_request.count) + ' · BY HAND', 'hint') : null);
      let count = Math.max(1, Math.min(50, room || 1));
      const words = () => 'REPLICATE ' + count + (room == null ? '' : ' · ' + bound + ' ' + K.num(room));
      const step = K.step(count, 'How many to replicate', v => { count = v; go.textContent = words(); }, 1, 50);
      const go = K.btn(words(), 'primary', () => ticket(ctx, {
        title: 'Replicate', rows: [['births', String(count), 'primary'], [bound, room == null ? '—' : String(room), room != null && count > room ? 'warning' : ''], ['already queued', String(c.queue || 0)], ['power each', e ? power(e.connection_capacity_mw) : '—'],
          ['each after queue', e && e.after_queue_mw != null ? power(e.after_queue_mw) : '—'], ['power for', fits == null ? '—' : K.num(fits) + ' MORE', fits != null && count > fits ? 'warning' : ''], ['alpha', '—']],
        verb: 'REPLICATE ' + count,
        sign: async () => { const r = await S.queueBirths({ request_id: uuid(), operator: op, count, dry_run: c.config.dry_run === true }); if (!r || !r.accepted) throw Error('Replication acknowledgement unavailable.'); return { message: r.accepted.count + ' QUEUED' }; },
      }));
      go.dataset.act = 'replicate';
      const held = c.order_held === true;
      /* M12: Replicate's own switch, here. A held Order is resumed (its switch comes back with it); one that is not
         held is turned on or off through the ticket. */
      const on = c.config.enabled === true;
      const flip = held || !S.setReplicateSwitch ? null : K.btn(on ? 'TURN OFF' : 'TURN ON', on ? 'secondary' : 'primary', () => ticket(ctx, {
        title: on ? 'Turn Replicate off' : 'Turn Replicate on',
        rows: [['by itself', (on ? 'ON' : 'OFF') + ' → ' + (on ? 'OFF' : 'ON'), 'primary'], ['replicants', K.num(c.replicants)], ['ceiling', none ? 'NONE' : K.num(c.config.ceiling), !on && none ? 'warning' : ''],
          ['each round', c.config.max_per_round == null ? '—' : 'UP TO ' + c.config.max_per_round], ['a round every', c.config.interval_secs ? K.span(c.config.interval_secs) : '—'],
          ['power for', fits == null ? '—' : K.num(fits) + ' MORE' + (station ? ' · STATION ' + station : '')], ['queued', String(c.queue || 0)], ['alpha', '—']],
        verb: on ? 'TURN OFF' : 'TURN ON', tone: on ? 'destructive' : '',
        sign: async () => { await S.setReplicateSwitch(op, on, !on, ctx.alive); return { message: 'REPLICATE BY ITSELF ' + (on ? 'OFF' : 'ON') }; },
      }));
      if (flip) flip.dataset.act = 'switch';
      return [stats, held ? K.alert('REPLICATE IS HELD', 'warning', 'info') : null, state, K.grid('minmax(0, 1fr) 236px', left, right), status,
        K.row(K.sp(), K.btn(none ? 'SET CEILING' : 'CHANGE CEILING', 'secondary', '#armada/replicate/ceiling'), flip ? K.disable(flip, !op) : null, order ? holdButton(ctx, op, order, true) : null, step, K.disable(go, !op || held))];
    }, 'READING REPLICATION');
    const ev = window.__TAURI__ && window.__TAURI__.event;
    if (S.watchReplication && ev && ev.listen) {
      let stop = null, gone = false;
      /* Read again whenever the app says the queue is not what this page drew (the first word counts too). */
      Promise.resolve(S.watchReplication(v => {
        const mark = v && [Math.max(0, Number(v.queue) || 0), v.replicants, (v.incubating || []).length].join('/');
        if (seen.mark !== null && mark && mark !== seen.mark && ctx.alive() && !document.querySelector('.sx-float')) ctx.refresh();
      })).then(f => { if (typeof f !== 'function') return; if (gone) f(); else stop = f; }, () => {});
      ctx.cleanup(() => { gone = true; if (stop) stop(); });
    }
    /* While births are queued or incubating the page also asks for itself, in case a word from the app is missed. */
    const beat = setInterval(() => { if (seen.busy && ctx.alive() && !document.hidden && !document.querySelector('.sx-float')) ctx.refresh(); }, 5000);
    ctx.cleanup(() => clearInterval(beat));
  }
  function ceiling(ctx) {
    ctx.load(() => Promise.all([S.capacity(), operator(), fleet().catch(() => null)]), ([c, op, arm]) => {
      if (!c || !c.config) throw Error('Replication readings unavailable.');
      const cfg = c.config, e = c.energy, profiles = arm ? arm.profiles : [], q = quotas(c);
      const before = { ceiling: cfg.ceiling, max_per_round: cfg.max_per_round, interval_secs: cfg.interval_secs, min_share_mw: cfg.min_share_mw }, none = v => (v ? String(v) : 'NONE');
      const draft = { ...before, ceiling: Math.max(cfg.ceiling, c.replicants || 0) }, takes = K.sec('IT TAKES', K.loading()), warn = K.col();
      const go = K.btn('', 'primary', () => ticket(ctx, {
        title: 'Replicant ceiling', rows: [['ceiling', none(before.ceiling) + ' → ' + none(draft.ceiling), 'primary'], ['each round', before.max_per_round + ' → ' + draft.max_per_round], ['replicants', K.num(c.replicants)],
          ['more replicants', draft.ceiling ? String(Math.max(0, draft.ceiling - (c.replicants || 0))) : 'NO CEILING'], ['power for', e && Number.isFinite(e.supportable_more) ? K.num(e.supportable_more) + ' MORE' : '—'], ['floor each', e ? power(e.min_share_mw) : '—'], ['alpha', '—']], verb: 'SET ' + draft.ceiling,
        sign: async () => { await S.saveReplicationLimits(op, before, { ...draft }, ctx.alive); return { message: 'CEILING ' + draft.ceiling }; },
      }));
      function paint() {
        const more = Math.max(0, draft.ceiling - (c.replicants || 0)), fits = e && Number.isFinite(e.supportable_more) ? e.supportable_more : null;
        put(takes.lastChild, K.kv('MORE REPLICANTS', String(more), more ? 'primary' : ''), K.kv('POWER EACH', e ? power(e.connection_capacity_mw) : '—'), K.kv(e && e.floor_basis === 'heaviest' ? 'HEAVIEST NEEDS' : 'FLOOR EACH', e ? power(e.floor_basis === 'heaviest' && Number.isFinite(e.floor_mw) ? e.floor_mw : e.min_share_mw) : '—'),
          K.kv('POWER FOR', fits == null ? '—' : fits + ' MORE', fits != null && more > fits ? 'warning' : ''), K.kv('ROUNDS', draft.max_per_round ? String(Math.ceil(more / draft.max_per_round)) : '—'),
          K.kv('EACH ROUND', K.span(cfg.interval_secs)));
        warn.replaceChildren();
        if (fits != null && more > fits) warn.append(K.alert('POWER RUNS OUT AT ' + ((c.replicants || 0) + fits), 'warning', 'info'));
        go.textContent = !draft.ceiling ? 'NO CEILING' : !before.ceiling ? 'SET CEILING ' + draft.ceiling : (draft.ceiling >= before.ceiling ? 'RAISE TO ' : 'LOWER TO ') + draft.ceiling;
        K.disable(go, !op || (draft.ceiling === before.ceiling && draft.max_per_round === before.max_per_round));
      }
      paint();
      const left = K.stack(K.sec('NEW CEILING', K.step(draft.ceiling, 'New ceiling', v => { draft.ceiling = v; paint(); }, 0), K.kv('NOW', none(before.ceiling)), K.kv('REPLICANTS', K.num(c.replicants)),
        K.L('EACH ROUND', 'hint'), K.step(draft.max_per_round, 'Replicants each round', v => { draft.max_per_round = v; paint(); }, 0)),
        K.sec('FILL WITH', q.length ? K.table([['BEHAVIOUR', 46], ['NOW', 24], ['SHARE', 30]], q.map(x => [whole(labelOf(profiles, x.id)), K.num(x.n), shareWords(x)])) : K.empty('NO BEHAVIOUR HAS A SHARE'), K.link('EDIT IN BEHAVIOURS', '#armada/behaviours')));
      return [head('REPLICATE', '#armada/replicate', before.ceiling ? 'CEILING' : 'SET CEILING'), K.grid(2, left, K.stack(takes, warn)), K.row(K.sp(), K.btn('CANCEL', 'secondary', '#armada/replicate'), go)];
    }, 'READING REPLICATION');
  }

  /* ── Behaviours ───────────────────────────────────────────────────────── */
  const CAPS = [['raids', 'RAID'], ['refines', 'REFINE'], ['sweeps_alpha', 'SWEEP'], ['auto_defends', 'DEFEND'], ['explore_when_drained_only', 'EXPLORE WHEN DRAINED']];
  const TARGETS = [['fleet', 'FLEET'], ['planet', 'PLANET']];
  const TEMPER = [['temperature', 'VARIATION', 1], ['mistake_rate', 'MISTAKES %', 100], ['hesitate_min_ms', 'PAUSE FROM MS', 1], ['hesitate_max_ms', 'PAUSE TO MS', 1]];
  const GUARDS = [['guards_on_primary', 'GUARDS · FIRST'], ['guards_on_blocker', 'GUARDS · BLOCKER']];
  /* A behaviour's id is made from its name: letters, digits and dashes, and never one that is taken. */
  function slugFor(name, taken) {
    const base = String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 56);
    if (!base) return '';
    let id = base, i = 2;
    while (taken.includes(id)) id = base + '-' + (i++);
    return id;
  }
  function behaviours(ctx, want, copy) {
    ctx.load(() => fleet(), a => {
      if (!a.profiles.length) return K.empty('NO BEHAVIOURS YET');
      const op = a.primary && a.primary.player_id, count = id => a.rows.filter(r => beh(r) === id).length;
      const p = a.profiles.find(x => x.id === want) || (want ? null : a.profiles[0]);
      const at = id => '#armada/behaviours/' + encodeURIComponent(id);
      const entry = x => {
        const r = K.bxrow(K.L(labelOf(a.profiles, x.id), x === p ? 'primary' : ''), K.sp(), K.L(K.num(count(x.id)), 'hint'));
        r.classList.add('ar-order-row');
        if (x === p) r.classList.add('sx-on');
        const link = K.el('a'); link.href = at(x.id); link.append(r);
        if (x === p) link.setAttribute('aria-current', 'page');
        return link;
      };
      const mine = a.profiles.filter(x => !x.builtin), given = a.profiles.filter(x => x.builtin);
      /* D5: every replicant is in this list. Founders hold no behaviour of these (they found guilds; Replicate never
         fills them): they are a line of their own that opens them in the roster, so the counts sum to the roster. */
      const founders = count('founder'), other = a.rows.length - founders - a.profiles.reduce((n, x) => n + count(x.id), 0);
      const outside = (label, n, hash) => { const r = K.bxrow(K.L(label), K.sp(), K.L(K.num(n), 'hint')), link = K.el('a'); r.classList.add('ar-order-row'); link.href = hash; link.append(r); link.dataset.outside = label; return link; };
      const total = K.tight(K.L('ALL', 'hint'), K.sp(), K.L(K.num(a.rows.length), 'hint'));
      total.dataset.total = String(a.rows.length);
      const list = K.col(mine.length ? [K.L('YOURS', 'hint'), mine.map(entry)] : null, given.length ? [K.L('BUILT-IN', 'hint'), given.map(entry)] : null,
        founders || other > 0 ? [K.L('NO BEHAVIOUR', 'hint'), founders ? outside('FOUNDER', founders, '#armada/roster/by/founder') : null, other > 0 ? outside('OTHER', other, '#armada/roster') : null] : null, total);
      list.dataset.list = 'behaviours';
      list.classList.add('ar-beh-list');
      const COLS = '168px minmax(0, 1fr)';
      const page = (...kids) => { const g = K.grid(COLS, ...kids); g.classList.add('ar-beh'); return g; };
      if (!p) return page(list, K.empty('NO SUCH BEHAVIOUR'));
      if (!p.document) return page(list, K.alert('THIS BEHAVIOUR CANNOT BE READ IN FULL'));

      /* A built-in is read, never written: it is changed by taking a copy. A copy, or one of your own, is edited. */
      const edit = !!copy || !p.builtin;
      const doc = p.document, draft = JSON.parse(JSON.stringify(doc)), n = count(p.id), limits = doc.limits || {}, status = K.col();
      draft.capabilities = draft.capabilities || {}; draft.temperament = draft.temperament || {}; draft.defence = draft.defence || {};
      draft.loadout = Array.isArray(draft.loadout) ? draft.loadout : [];
      const was = Array.isArray(doc.loadout) ? doc.loadout : [], slots = Number(a.slots) || 4, catalog = Array.isArray(a.catalog) ? a.catalog : [];
      const base = String(doc.label || doc.id).split(' — ')[0], about = String(doc.label || '').split(' — ')[1] || '';
      let weight = Number(p.replication_weight) || 0, name = copy ? '' : base;
      const pct = v => Math.round((Number(v) || 0) * 100);
      const key = b => b.target + '|' + b.ambit + '|' + b.type_name;
      const used = (target, ambit) => draft.loadout.filter(b => b.target === target && b.ambit === ambit).reduce((s, b) => s + (Number(b.want) || 0), 0);
      const single = type => (catalog.find(c => c.name === type) || {}).one_per_player === true;
      function diff() {
        const out = [];
        if (!copy && edit && name !== base) out.push(['NAME', K.up(base) + ' → ' + K.up(name || '—')]);
        for (const [k, label] of CAPS) if (!!draft.capabilities[k] !== !!(doc.capabilities || {})[k]) out.push([label, show(!!(doc.capabilities || {})[k]) + ' → ' + show(!!draft.capabilities[k])]);
        for (const [k, label, scale] of TEMPER) {
          const x = (doc.temperament || {})[k], y = draft.temperament[k];
          if (x !== y) out.push([label, (x == null ? '—' : Math.round(x * scale * 100) / 100) + ' → ' + (y == null ? '—' : Math.round(y * scale * 100) / 100)]);
        }
        for (const [k, label] of GUARDS) if ((doc.defence || {})[k] !== draft.defence[k]) out.push([label, show((doc.defence || {})[k]) + ' → ' + show(draft.defence[k])]);
        const before = new Map(was.map(b => [key(b), b])), after = new Map(draft.loadout.map(b => [key(b), b]));
        for (const k of new Set([...before.keys(), ...after.keys()])) {
          const x = before.get(k), y = after.get(k);
          if ((x && x.want) !== (y && y.want)) out.push([K.up((x || y).type_name) + ' · ' + K.up((x || y).ambit), (x ? '×' + x.want : '—') + ' → ' + (y ? '×' + y.want : '—')]);
        }
        /* The order the builds are in is theirs too: the same builds in another order is a change. */
        const kept = l => l.map(key).filter(k => before.has(k) && after.has(k)).join('>');
        if (kept(was) !== kept(draft.loadout)) out.push(['BUILD ORDER', draft.loadout.map((b, i) => (i + 1) + ' ' + K.structName(b.type_name, true)).join(' · ')]);
        return out;
      }
      const wChanged = () => !copy && weight !== (Number(p.replication_weight) || 0);
      const changed = K.L('', 'warning');
      /* T6: what the button saves is in its words. A change to the behaviour reaches the replicants that hold it
         (SAVE TO n); the Replicate weight alone changes only who is born next (SAVE WEIGHT). */
      const saveWords = () => (copy ? 'SAVE AS NEW' : !diff().length && wChanged() ? 'SAVE WEIGHT' : 'SAVE TO ' + K.num(n));
      const save = K.btn('', 'primary', () => {
        const d = diff(), w = wChanged(), ids = a.profiles.map(x => x.id), newId = copy ? slugFor(name, ids) : '';
        if (copy && !newId) { put(status, K.alert('A NEW BEHAVIOUR NEEDS A NAME')); return; }
        if (edit && !copy && !name) { put(status, K.alert('A BEHAVIOUR NEEDS A NAME')); return; }
        if (edit && !draft.loadout.length) { put(status, K.alert('A BEHAVIOUR BUILDS AT LEAST ONE STRUCT')); return; }
        status.replaceChildren();
        ticket(ctx, {
          title: copy ? 'New behaviour' : d.length ? 'Save behaviour' : 'Replicate weight',
          rows: [['behaviour', copy ? K.up(name) : labelOf(a.profiles, p.id)], copy ? ['copy of', labelOf(a.profiles, p.id)] : null, d.length || copy ? ['replicants', copy ? '0' : K.num(n)] : ['replicants now', K.num(n) + ' · UNCHANGED'], ...d, ...(w ? [['REPLICATE WEIGHT', (Number(p.replication_weight) || 0) + ' → ' + weight]] : [])],
          verb: copy ? 'SAVE COPY' : saveWords(),
          sign: async () => {
            if (edit && (d.length || copy)) {
              const next = JSON.parse(JSON.stringify(draft));
              if (copy) { next.id = newId; next.label = name; }
              else if (name !== base) next.label = name + (about ? ' — ' + about : '');
              await S.saveProfile(p, next, op);
            }
            if (w) {
              const report = await S.saveReplicationMix({ operator: op, before: a.profiles.map(x => ({ id: x.id, weight: x.replication_weight })), rows: [{ id: p.id, weight }] }, () => {});
              const bad = report.rows.find(r => r.state !== 'Confirmed');
              if (bad) throw Error(bad.error || 'Replicate weight was not confirmed.');
            }
            if (copy) location.hash = at(newId);
            return { message: d.length || copy ? 'BEHAVIOUR SAVED' : 'WEIGHT SAVED' };
          },
        });
      });
      function mark() {
        const c = diff().length + (wChanged() ? 1 : 0);
        changed.textContent = c && !copy ? 'CHANGED · ' + c : '';
        save.textContent = saveWords();
        K.disable(save, !op || (!copy && !c));
        /* A built-in has one thing to save, its replicate weight: the button is there once that has changed. */
        save.hidden = !edit && !c;
      }

      /* Heading: the behaviour by its name, what it is under it, and its acts on the same line. */
      const title = K.el('div', 'sui-text-display', copy ? 'NEW BEHAVIOUR' : labelOf(a.profiles, p.id));
      const kind = K.el('div', 'sui-text-display sui-text-accent', copy ? 'COPY OF ' + labelOf(a.profiles, p.id) : (p.builtin ? 'BUILT-IN' : 'YOURS') + ' · ' + K.num(n) + (n === 1 ? ' REPLICANT' : ' REPLICANTS'));
      const nameField = edit ? K.input(copy ? 'New behaviour name' : 'Behaviour name', 'NAME', copy ? '' : base, v => { name = v.trim(); mark(); }) : null;
      if (nameField) nameField.style.width = '150px';
      /* M6: delete one of your own. The app deletes a behaviour whoever holds it (profile.rs remove), so the Console
         refuses while any replicant does: they are moved first, from the roster. */
      const del = !copy && !p.builtin && S.deleteProfile ? K.btn('DELETE', 'destructive', () => ticket(ctx, {
        title: 'Delete behaviour', rows: [['behaviour', labelOf(a.profiles, p.id)], ['replicants', '0'], ['replicate weight', String(Number(p.replication_weight) || 0) + ' → GONE'], ['builds', String(was.reduce((x, b) => x + (Number(b.want) || 0), 0))], ['comes back', 'NO', 'warning']],
        verb: 'DELETE ' + labelOf(a.profiles, p.id), tone: 'destructive',
        sign: async () => { await S.deleteProfile(p, op); location.hash = '#armada/behaviours'; return { message: 'BEHAVIOUR DELETED' }; },
      })) : null;
      if (del) { del.dataset.act = 'delete'; if (n > 0) { K.disable(del, true); del.title = K.num(n) + (n === 1 ? ' REPLICANT HOLDS IT' : ' REPLICANTS HOLD IT'); } else K.disable(del, !op); }
      /* M6: assign from here. The roster opens on who holds it; replicants ticked there are set to this behaviour. */
      const assign = copy ? null : K.link('ASSIGN REPLICANTS', () => { mem.become = p.id; mem.roster.group = ''; mem.roster.page = 0; ctx.go('#armada/roster'); });
      const holders = copy || !n ? null : K.link(del && n > 0 ? 'HELD BY ' + K.num(n) + ' · MOVE THEM' : 'IN THE ROSTER', '#armada/roster/by/' + encodeURIComponent(p.id), del && n > 0 ? 'warning' : 'accent');
      /* One of your own is copied from the list's NEW BEHAVIOUR; a built-in says here that a copy is how it is changed. */
      const acts = K.row(K.col(title, kind), K.sp(), changed, nameField,
        copy ? K.btn('CANCEL', 'secondary', at(p.id)) : p.builtin ? K.btn('COPY TO EDIT', 'secondary', at(p.id) + '/copy') : null,
        !copy && edit ? K.btn('REVERT', 'secondary', ctx.refresh) : null, del, save);
      acts.dataset.acts = 'behaviour';
      acts.classList.add('ar-beh-head');
      const doors = copy ? null : K.tight(assign, holders);
      if (doors) { doors.dataset.doors = 'behaviour'; doors.classList.add('ar-beh-doors'); }

      /* A reading and its value: the reading is never cut or broken; a value too long to sit beside it goes under it, whole. */
      const pair = (label, value, tone) => fact(label, value, tone);
      /* A control under its reading: the columns are too narrow to hold the two side by side. */
      const field = (label, control) => { const c = K.col(K.L(label, 'hint'), control); c.classList.add('ar-beh-field'); return c; };
      /* A row of a build list: the name (it wraps, whole) and, at the end of its own first line, what is done to it. */
      const line = (name, ...ctl) => { const r = K.el('div', 'ar-beh-build'), c = K.el('span', 'ar-beh-ctl'); K.add(c, ctl); r.append(name, c); return r; };
      const does = K.sec('DOES', edit
        ? CAPS.map(([k, label]) => K.chk(label, draft.capabilities[k] === true, on => { draft.capabilities[k] = on; mark(); }))
        : CAPS.map(([k, label]) => pair(label, show(draft.capabilities[k] === true), draft.capabilities[k] === true ? 'primary' : 'hint')));
      /* A small count is set one at a time, on its own line (the same MORE and LESS a build has). */
      const guard = (k, label, aria) => {
        const box = K.col(), most = slots * 4;
        const paint = () => {
          const v = Number(draft.defence[k]) || 0;
          const act = (text, d, off) => { const x = K.link(text, () => { if (off) return; draft.defence[k] = v + d; paint(); mark(); }, off ? 'hint' : 'accent'); x.setAttribute('aria-label', (d > 0 ? 'One more, ' : 'One fewer, ') + aria); if (off) K.disable(x, true); return x; };
          put(box, edit ? line(K.L(label, 'hint'), K.L(String(v)), act('MORE', 1, v >= most), act('LESS', -1, v <= 0)) : pair(label, String(v)));
        };
        paint();
        box.dataset.guard = k;
        return box;
      };
      const protect = Array.isArray(draft.defence.protect) ? draft.defence.protect.map(e => typeof e === 'string' ? e : e && e.type_name).filter(Boolean) : [];
      const defence = K.sec('DEFENCE', guard('guards_on_primary', 'GUARDS · FIRST', 'Guards on the first defender'), guard('guards_on_blocker', 'GUARDS · BLOCKER', 'Guards on the blocker'),
        protect.length ? [K.L('PROTECTS, IN ORDER', 'hint'), protect.map((t, i) => K.tight(K.L(String(i + 1), 'hint'), whole(K.structName(t))))] : null);

      /* Builds: what it puts in the fleet and on the planet, ambit by ambit, and (when it is yours) what can be added. */
      const buildsBox = K.col(), addBox = K.col();
      let adding = false;
      function paintBuilds() {
        const total = draft.loadout.reduce((s, b) => s + (Number(b.want) || 0), 0), kids = [];
        for (const [target, label] of TARGETS) {
          const rows = draft.loadout.filter(b => b.target === target);
          if (!rows.length && !edit) continue;
          const slotsLine = K.flow(AMBITS.map(am => { const u = used(target, am), s = K.tight(K.sic(am), K.L(u + '/' + slots, u >= slots ? 'warning' : 'hint')); s.title = K.up(am) + ' · ' + u + ' OF ' + slots; s.classList.add('ar-beh-slot'); return s; }));
          const head = K.col(K.L(label, 'hint'), slotsLine);
          head.dataset.slots = target;
          kids.push(head, rows.length ? rows.map((b, at) => {
            const i = draft.loadout.indexOf(b), nm = K.structName(b.type_name);
            /* One more or one fewer of it; the last one taken away removes the build. */
            const act = (text, aria, fn, off) => { const x = K.link(text, () => { if (off) return; fn(); paintBuilds(); mark(); }, off ? 'hint' : 'accent'); x.setAttribute('aria-label', aria + ' ' + nm + ', ' + b.ambit); if (off) K.disable(x, true); return x; };
            /* M6: its place in the order: one step earlier (the first of its list has nowhere to go). */
            const up = () => { const prev = draft.loadout.indexOf(rows[at - 1]); draft.loadout.splice(i, 1); draft.loadout.splice(prev, 0, b); };
            const first = K.tight(K.sic(b.ambit), whole(nm));
            const r = edit
              ? line(first, K.L('×' + b.want), act('MORE', 'One more', () => { b.want += 1; }, single(b.type_name) || used(b.target, b.ambit) >= slots),
                b.want > 1 ? act('LESS', 'One fewer', () => { b.want -= 1; }) : act('REMOVE', 'Remove', () => { draft.loadout.splice(i, 1); }),
                rows.length > 1 ? (x => { x.replaceChildren(K.ic('caret-up')); x.classList.add('ar-beh-up'); x.title = 'EARLIER'; return x; })(act('UP', 'Build earlier,', up, at === 0)) : null)
              : line(first, K.L('×' + b.want, 'hint'));
            r.dataset.build = key(b);
            return r;
          }) : K.L('NOTHING', 'hint'));
        }
        put(buildsBox, kids);
        buildsTag.textContent = 'BUILDS · ' + total;
        paintAdd();
      }
      function paintAdd() {
        if (!edit) return;
        if (!catalog.length) { put(addBox, K.L('STRUCT TYPES NOT READ YET', 'hint')); return; }
        const toggle = K.link(adding ? 'DONE ADDING' : 'ADD A STRUCT', () => { adding = !adding; paintAdd(); });
        if (!adding) { put(addBox, K.tight(toggle)); return; }
        /* Fix first 1: every struct type there is (twenty-two on the live chain) is listed in a box of its own
           height that scrolls inside itself: the page does not grow, so NAME, CANCEL and SAVE stay where they are. */
        const types = K.col();
        types.classList.add('ar-beh-types', 'sx-scroll-y'); types.tabIndex = 0; types.setAttribute('role', 'group'); types.setAttribute('aria-label', 'Struct types to add');
        for (const [target, label] of TARGETS) {
          const of = catalog.filter(c => c.target === target).sort((x, y) => String(x.name).localeCompare(String(y.name)));
          if (!of.length) continue;
          K.add(types, [K.L(label, 'hint'), of.map(c => line(whole(K.structName(c.name)), (c.ambits || []).map(am => {
            const have = draft.loadout.find(b => b.target === target && b.ambit === am && b.type_name === c.name);
            const full = used(target, am) >= slots || (c.one_per_player && draft.loadout.some(b => b.type_name === c.name));
            const x = K.el('a', 'ar-beh-add'); x.setAttribute('role', 'button'); x.setAttribute('aria-label', 'Add ' + K.structName(c.name) + ', ' + am); x.title = K.up(am);
            x.append(K.sic(am));
            if (full) K.disable(x, true);
            else { x.href = '#'; x.addEventListener('click', e => { e.preventDefault(); const keep = types.scrollTop; if (have) have.want += 1; else draft.loadout.push({ target, ambit: am, type_name: c.name, want: 1 }); paintBuilds(); mark(); const now = addBox.querySelector('.ar-beh-types'); if (now) now.scrollTop = keep; }); }
            return x;
          })))]);
        }
        put(addBox, K.tight(toggle, K.sp(), K.L(K.num(catalog.length) + ' TYPES', 'hint')), types);
      }
      const pv = p.preview || {}, verdict = String(pv.verdict || '');
      const blind = Array.isArray(pv.blind) ? pv.blind.filter(Boolean) : [];
      /* READINESS over its reading, which wraps: "BLIND · NO ANSWER IN WATER, LAND, AIR, SPACE" is read whole. */
      const ready = !copy && verdict && !/^unknown/i.test(verdict) ? K.col(K.L('READINESS', 'hint'), whole(K.up(verdict.replace(/_/g, ' ')) + (blind.length ? ' · NO ANSWER IN ' + K.up(blind.join(', ')) : ''), /^(ready|ok)$/i.test(verdict) ? 'primary' : 'warning')) : null;
      if (ready) ready.dataset.reading = 'readiness';
      const builds = K.sec('BUILDS', buildsBox, addBox, ready);
      const buildsTag = builds.querySelector('.sui-section-tag');
      paintBuilds();

      /* Variance: each reading on its own line, its scale under it. */
      const t = draft.temperament, tmax = Number(limits.temperature_max) || 5, mmax = Number(limits.mistake_rate_max) || 1;
      const vbar = K.col(), mbar = K.col();
      const paintBars = () => {
        put(vbar, K.bar(((Number(t.temperature) || 0) / tmax) * 100, 'accent-secondary'));
        put(mbar, K.bar(((Number(t.mistake_rate) || 0) / mmax) * 100, 'accent-secondary'));
      };
      paintBars();
      const scale = most => { const l = K.tight(K.L('0', 'hint'), K.sp(), K.L('MOST ' + most, 'hint')); l.dataset.scale = '1'; return l; };
      const word = p.temperament_label ? ' · ' + K.up(p.temperament_label) : '';
      let vline, mline, variance;
      if (edit) {
        const tf = K.input('Variation', '0–' + tmax, t.temperature == null ? '' : String(t.temperature), v => { const x = Number(v); if (v !== '' && Number.isFinite(x) && x >= 0 && x <= tmax) { t.temperature = x; paintBars(); mark(); } });
        tf.style.width = '64px';
        vline = field('VARIATION' + word, tf);
        mline = field('MISTAKES · %', K.step(pct(t.mistake_rate), 'Mistakes, percent', v => { t.mistake_rate = v / 100; paintBars(); mark(); }, 0, Math.round(mmax * 100)));
        variance = K.sec('VARIANCE', K.col(vline, vbar, scale(tmax)), K.col(mline, mbar, scale(Math.round(mmax * 100))),
          field('PAUSE FROM · MS', K.step(t.hesitate_min_ms || 0, 'Shortest pause, milliseconds', v => { t.hesitate_min_ms = v; mark(); }, 0)),
          field('PAUSE TO · MS', K.step(t.hesitate_max_ms || 0, 'Longest pause, milliseconds', v => { t.hesitate_max_ms = v; mark(); }, 0)));
      } else {
        vline = pair('VARIATION' + word, String(t.temperature == null ? 0 : t.temperature));
        mline = pair('MISTAKES', pct(t.mistake_rate) + '%');
        variance = K.sec('VARIANCE', K.col(vline, vbar, scale(tmax)), K.col(mline, mbar, scale(Math.round(mmax * 100))),
          pair('PAUSE', K.num(t.hesitate_min_ms || 0) + '–' + K.num(t.hesitate_max_ms || 0) + ' MS'));
      }
      vline.dataset.reading = 'variation';
      /* The one thing of a built-in that is yours to set: how often Replicate picks it. */
      const replicate = copy ? null : K.sec('REPLICATE', field('WEIGHT', K.step(weight, 'Replicate weight', v => { weight = v; mark(); }, 0, 100)));
      mark();
      const fresh = K.btn('NEW BEHAVIOUR', 'secondary', at(p.id) + '/copy');
      fresh.style.alignSelf = 'stretch';
      if (!copy) list.append(fresh);
      const body = K.grid('minmax(0, 0.9fr) minmax(0, 1.8fr) minmax(212px, 1fr)', K.stack(does, defence), builds, K.stack(variance, replicate));
      body.classList.add('ar-beh-body');
      /* A new behaviour is written with the whole room: the list comes back with CANCEL or once it is saved. */
      return copy ? K.stack(acts, status, body) : page(list, K.stack(acts, doors, status, body));
    }, 'READING BEHAVIOURS');
  }

  /* ── Raids ────────────────────────────────────────────────────────────── */
  /* The war as data: fourteen days of bars, ours up from the middle line and theirs down (the middle line is zero). */
  function diverge(up, down, label) {
    const NS = 'http://www.w3.org/2000/svg', w = 140, h = 28, n = up.length, bw = w / n, mx = Math.max(1, ...up, ...down);
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'sx-chart ar-diverge'); svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h); svg.setAttribute('height', h); svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('shape-rendering', 'crispEdges'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', label);
    const rect = (x, y, hh, c) => { const r = document.createElementNS(NS, 'rect'); r.setAttribute('x', (x + 1).toFixed(1)); r.setAttribute('y', y.toFixed(1)); r.setAttribute('width', Math.max(1, bw - 2).toFixed(1)); r.setAttribute('height', Math.max(0, hh).toFixed(1)); r.setAttribute('fill', 'var(--' + c + ')'); svg.append(r); };
    up.forEach((u, i) => { const hh = u / mx * (h / 2 - 1); rect(i * bw, h / 2 - hh, hh, 'accent-primary'); });
    down.forEach((d, i) => rect(i * bw, h / 2, d / mx * (h / 2 - 1), 'accent-destructive'));
    const mid = document.createElementNS(NS, 'line'); mid.setAttribute('x1', '0'); mid.setAttribute('x2', String(w)); mid.setAttribute('y1', String(h / 2)); mid.setAttribute('y2', String(h / 2));
    mid.setAttribute('stroke', 'var(--border)'); mid.setAttribute('stroke-width', '1'); svg.append(mid);
    svg.style.width = '100%';
    return svg;
  }
  /* Raids by us and on us, ore taken and lost, a day a bar for fourteen days, from the finished raids read. */
  function warChart(fin, attacking) {
    const DAY = 864e5, end = new Date(); end.setHours(24, 0, 0, 0);
    const day = r => Math.floor((end.getTime() - Number(r.updated_ms)) / DAY), z = () => new Array(14).fill(0);
    const by = z(), on = z(), taken = z(), lost = z();
    for (const r of fin) {
      const d = day(r); if (!(d >= 0 && d < 14)) continue;
      const i = 13 - d;
      if (attacking(r)) { by[i]++; if (r.status === 'raidSuccessful') taken[i] += Number(r.seized_ore) || 0; }
      else { on[i]++; if (r.status === 'raidSuccessful') lost[i] += Number(r.seized_ore) || 0; }
    }
    const first = new Date(end.getTime() - 14 * DAY), start = K.up(first.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }));
    const chart = (title, up, down) => K.col(K.L(title, 'hint'), diverge(up, down, title), K.tight(K.L(start, 'hint'), K.sp(), K.L('PEAK ' + K.num(Math.max(0, ...up, ...down)), 'hint'), K.sp(), K.L('TODAY', 'hint')));
    const sec = K.sec('14 DAYS · YOU AND YOUR REPLICANTS', K.grid(2, chart('RAIDS · BY US ↑ ON US ↓', by, on), chart('ORE · TAKEN ↑ LOST ↓', taken, lost)));
    sec.dataset.war = '1';
    return sec;
  }
  function raids(ctx) {
    const rest = ctx.rest, want = (rest[0] === 'planet' && PLANET.test(rest[1] || '')) ? { planet: rest[1] } : (rest[0] === 'fleet' && FLEET.test(rest[1] || '')) ? { fleet: rest[1] } : null;
    ctx.load(() => Promise.all([S.raids(), fleet().catch(() => null), S.combatRelationships().catch(() => null), operator()]), ([d, arm, war, op]) => {
      if (!d || !Array.isArray(d.raids)) throw Error('Raids unavailable.');
      /* A side by its name (T1): one of ours from the roster, anyone else from their card, the owner of the raided
         planet from the planet's own record; the id only when none of them knows. */
      const mine = arm ? [arm.primary, ...arm.rows].filter(Boolean) : [], ours = id => mine.find(x => x.player_id === id);
      const nameOf = (id, r) => { const o = ours(id); if (o) return o.name || id; return nameFor(id, '', r && r.defender === id ? r.planet_id : '') || id; };
      const tagOf = id => { const n = !ours(id) && known(id); return n && n.tag ? n.tag : ''; };
      /* The other side, named whole, with their guild's tag beside the name. */
      const rival = (id, r) => (id ? (tagOf(id) ? K.tight(who(id, nameOf(id, r), true), K.L(tagOf(id), 'hint')) : who(id, nameOf(id, r), true)) : '—');
      /* Our side: the replicant (or you) that raided or was raided. */
      const own = id => { const r = ours(id); return r ? (r.role === 'primary' ? K.L('YOU') : ownLink(id, r.name)) : '—'; };
      const live = d.raids.filter(r => !DONE.includes(r.status)), onUs = live.filter(r => r.our_side === 'defender' || r.our_side === 'both'), byUs = live.filter(r => r.our_side === 'attacker' || r.our_side === 'both');
      const exp = war && Array.isArray(war.expeditions) ? war.expeditions : [];
      const sided = s => r => r.our_side === s || r.our_side === 'both';
      /* Our finished raids, newest first. */
      const fin = d.raids.filter(r => DONE.includes(r.status) && r.our_side && r.our_side !== 'none').sort((x, y) => y.updated_ms - x.updated_ms);
      const attacking = r => r.our_side === 'attacker' || r.our_side === 'both';
      const other = r => (attacking(r) ? r.defender : r.attacker), ownSide = r => (attacking(r) ? r.attacker : r.defender);
      /* D3: what the finished list counts and how far back it reaches. The answer names the sides of the galaxy's
         newest raids only, so ours are found among those: that many, back to the oldest of them. */
      const named = d.raids.filter(r => r.attacker || r.defender), oldest = named.reduce((m, r) => (Number.isFinite(r.updated_ms) && r.updated_ms > 0 && r.updated_ms < m ? r.updated_ms : m), Infinity);
      const since = Number.isFinite(oldest) ? stamp(oldest).split(' ').slice(0, 2).join(' ') : '';
      const scope = 'YOU AND YOUR REPLICANTS · AMONG THE GALAXY\'S NEWEST ' + K.num(named.length) + ' RAIDS' + (since ? ' · SINCE ' + since : '');
      /* W5: the headline is the shortest window that holds a finished raid of ours: the day, else the week, else
         everything read. It is never four zeros while a longer window has raids. */
      const within = ms => fin.filter(r => Date.now() - r.updated_ms < ms);
      const windows = [['24 HOURS', within(864e5), 864e5], ['7 DAYS', within(7 * 864e5), 7 * 864e5], [since ? 'SINCE ' + since : 'ALL READ', fin, Infinity]];
      const [span, inSpan, spanMs] = windows.find(x => x[1].length) || windows[0];
      /* The answer names the sides of its newest raids only. One it left unnamed counts here when it ended inside the window, since the tally cannot place it. */
      const unread = d.unidentified ? d.raids.filter(r => DONE.includes(r.status) && Date.now() - r.updated_ms < spanMs && !r.attacker && !r.defender).length : 0;
      const tally = { won: inSpan.filter(sided('attacker')).filter(r => r.status === 'raidSuccessful'), lost: inSpan.filter(sided('attacker')).filter(r => r.status === 'attackerDefeated'), taken: inSpan.filter(sided('defender')).filter(r => r.status === 'raidSuccessful') };
      /* M-13: one line that says who raided whom and how it ended. */
      const headline = r => (r.attacker && r.defender ? K.up(Shell.named(nameOf(r.attacker, r), r.attacker)) + (DONE.includes(r.status) ? ' RAIDED ' : ' RAIDS ') + K.up(Shell.named(nameOf(r.defender, r), r.defender)) + (DONE.includes(r.status) ? ' · ' + K.raidEnd(r.status).result : '') : '');
      /* W3: the side panel is for a raid that is running (its planet now, WATCH, CALL OFF) or a planet asked for by
         address. A finished raid is not restated there: its row opens the after-action report (Intel ▸ History). */
      const wanted = want ? (want.planet ? live.find(r => r.planet_id === want.planet) || fin.find(r => r.planet_id === want.planet) || { planet_id: want.planet, loose: true } : live.find(r => r.fleet_id === want.fleet) || { fleet_id: want.fleet, loose: true }) : null;
      let sel = wanted && !DONE.includes(wanted.status) ? wanted : want ? null : onUs[0] || byUs[0] || null;
      const box = K.stack(), side = K.stack();
      /* W5: a page of finished raids is what the pane holds under everything above it. */
      const liveRows = (onUs.length || byUs.length) ? 110 + 21 * (onUs.length + byUs.length) : 24;
      let size = fitRows(ctx, 200 + liveRows, 6), passes = 0;
      let fpage = wanted && DONE.includes(wanted.status) ? Math.floor(Math.max(0, fin.indexOf(wanted)) / size) : 0;
      const stateOf = r => (r.stale ? K.B('STALE', 'warning') : K.B(K.raidEnd(r.status).result, r.our_side === 'defender' ? 'destructive' : 'solid'));
      /* A live raid's row: its planet is its control (the side panel), the map and messages are its doors. */
      function liveTable(rows, cols, cells) {
        const pick = i => { sel = rows[i]; paint(); };
        return pickRows(K.table(cols, rows.map((r, i) => { const c = cells(r); c[0] = pickCell(c[0], 'Raid on ' + K.placeText(r.planet_id, null, true), r === sel, () => pick(i)); return c; }),
          { doors: (r, i) => [K.planetDoor(rows[i].planet_id), door(rows[i].planet_id || rows[i].fleet_id)] }), pick, rows.indexOf(sel));
      }
      const placeName = id => { if (!id) return K.L('—'); const n = K.place(id, null, { link: false, tone: 'accent' }); n.classList.add('ar-place'); return n; };
      function paintSide(note) {
        if (!sel) { side.replaceChildren(); return; }
        const title = sel.planet_id ? K.up(K.placeText(sel.planet_id, null, true)) : sel.fleet_id, body = K.col(K.loading('READING THE PLANET')), status = K.col(note ? K.alert(note, 'default', 'success') : null), card = K.sec(title, body), turn = sel;
        /* A close of its own: the list has the room again. */
        const shut = K.link('CLOSE', () => { sel = null; paint(); });
        shut.setAttribute('aria-label', 'Close ' + title);
        const watch = K.btn('WATCH ON THE MAP', 'primary', () => openMap(ctx, sel.planet_id || sel.fleet_id));
        watch.style.alignSelf = 'stretch';
        const line = headline(sel), said = line ? whole(line, attacking(sel) ? 'primary' : sel.our_side === 'defender' ? 'destructive' : '') : null;
        if (said) said.dataset.headline = '1';
        card.dataset.side = '1';
        put(side, K.tight(K.sp(), shut), card, status);
        (sel.planet_id ? S.raidState(sel.planet_id) : S.fleetState(sel.fleet_id)).then(v => {
          if (!ctx.alive() || turn !== sel) return;
          const s = v && v.snapshot;
          if (!s) { put(body, said, whole(K.up((v && v.reason) || 'NO READING'), 'hint'), watch, sel.planet_id ? K.tight(K.link('AFTER ACTION', '#lab/history/raid/' + sel.planet_id)) : null); return; }
          const structs = Array.isArray(s.structs) ? s.structs : [], def = structs.filter(x => x.side === 'defender' && !x.destroyed), att = structs.filter(x => x.side === 'attacker' && !x.destroyed);
          /* A raid on a planet of ours: the defender's three acts, here (RESPOND). */
          const answer = (sel.our_side === 'defender' || sel.our_side === 'both') && ours(s.owner) && !DONE.includes(s.raid_status || sel.status) ? respond(ctx, s, status, again => paintSide(again)) : null;
          put(body, said, fact('PLANET', planet(ctx, s.planet_id, true)), fact('OWNER', s.owner ? who(s.owner, nameFor(s.owner, s.owner_name, s.planet_id), true) : '—'), sel.attacker ? fact('BY', ours(sel.attacker) ? own(sel.attacker) : rival(sel.attacker, sel)) : null,
            fact('STATE', K.raidEnd(s.raid_status || sel.status).result), fact('SHIELD', K.num(s.planetary_shield)), answer ? null : fact('ORE', K.num(s.stored_ore)), fact('DEFENDERS', String(def.length)), att.length ? fact('ATTACKERS', String(att.length), 'destructive') : null, answer, watch);
          /* R4: a raid of ours, live: the proof's difficulty now and when it lands at our rate (mcp_raid_race). */
          if (!answer && attacking(sel) && sel.planet_id && !DONE.includes(s.raid_status || sel.status) && S.raidRace) {
            Promise.resolve(S.raidRace(sel.planet_id)).then(r => {
              if (!ctx.alive() || turn !== sel || !r || r.planet_id !== sel.planet_id) return;
              const eta = raceRange(r.est_range_at_their_rate || r.est_range_at_our_rate);
              const f = fact('PROOF', (r.difficulty_now != null ? 'DIFFICULTY ' + r.difficulty_now : 'FROM THE WINDOW') + (eta ? ' · IN ' + eta : ''), 'primary');
              f.dataset.proof = '1';
              if (watch.parentNode === body) body.insertBefore(f, watch); else body.append(f);
            }, () => {});
          }
          if (sel.fleet_id && sel.planet_id && attacking(sel) && !sel.loose) {
            const off = K.btn('CALL OFF', 'secondary', () => callOff(ctx, sel, op, status));
            off.style.alignSelf = 'stretch';
            body.append(K.disable(off, !op));
          }
        }).catch(e => { if (ctx.alive() && turn === sel) put(body, said, K.failed(e), watch); });
      }
      function paint() {
        /* Nothing live is one line, not two empty boxes. */
        const quiet = !onUs.length && !byUs.length;
        const fview = fin.slice(fpage * size, fpage * size + size);
        /* The after-action report is the planet's newest raid (viz.rs newest_raid): the newest finished row of a
           planet carries the way to it, an older raid on the same planet does not. */
        const newest = r => fin.find(x => x.planet_id === r.planet_id) === r;
        const ended = r => { const l = K.L(stamp(r.updated_ms), newest(r) ? 'accent' : Date.now() - r.updated_ms < 864e5 ? '' : 'hint'); if (!newest(r)) return l; const a = K.el('a'); a.href = '#lab/history/raid/' + r.planet_id; a.setAttribute('aria-label', 'After action, ' + K.placeText(r.planet_id, null, true) + ', ' + stamp(r.updated_ms)); a.append(l); return a; };
        const finTable = fin.length ? K.table([['ENDED', 13], ['RESULT', 25], ['PLANET', 17], ['OURS', 15], ['AGAINST', 19], ['ORE TAKEN', 11]], fview.map(r => [ended(r), outcome(r.status, r.our_side), placeName(r.planet_id),
          own(ownSide(r)), rival(other(r), r), K.num(r.seized_ore)]), { doors: (r, i) => (other(fview[i]) ? K.personDoors(other(fview[i]), fview[i].planet_id, nameOf(other(fview[i]), fview[i])) : K.planetDoor(fview[i].planet_id)) }) : null;
        if (finTable) { finTable.classList.add('ar-list'); finTable.querySelectorAll('tbody tr').forEach((tr, i) => { if (wanted && fview[i] === wanted) { tr.classList.add('sx-on'); tr.setAttribute('aria-current', 'true'); } }); }
        const left = K.stack(
          quiet ? K.tight(K.L('NO ONE IS RAIDING US · NO RAID OUT', 'hint'), K.sp(), K.link('TARGETS', '#armada/targets')) : null,
          quiet ? null : K.sec('ON US · ' + onUs.length, onUs.length ? liveTable(onUs, [['PLANET', 26], ['RAIDER', 26], ['SHIELD', 12], ['SINCE', 12], ['STATE', 24]], r => [placeName(r.planet_id), rival(r.attacker, r),
            r.shield ? K.L(K.num(r.shield.planetary_shield), r.shield.defenses_secure === false ? 'warning' : '') : '—', K.L(K.ago(r.updated_ms), 'destructive'), stateOf(r)]) : K.empty('NO ONE IS RAIDING US')),
          quiet ? null : K.sec('BY US · ' + byUs.length, byUs.length ? liveTable(byUs, [['TARGET', 26], ['FLEET', 26], ['PROOF', 12], ['SINCE', 12], ['STATE', 24]], r => {
            const x = exp.find(e => e.fleet_id === r.fleet_id);
            return [placeName(r.planet_id), r.attacker ? own(r.attacker) : mapLink(ctx, r.fleet_id), x ? (x.hashing ? 'WORKING' : x.returning ? 'DONE' : 'WAITING') : '—', K.ago(r.updated_ms),
              x && x.returning ? K.B('RETURNING', 'warning') : stateOf(r)];
          }) : K.tight(K.L('NO RAID OUT', 'hint'), K.sp(), K.link('TARGETS', '#armada/targets'))),
          warChart(fin, attacking),
          (sec => { sec.dataset.tally = span; return sec; })(K.sec(span + ' · YOU AND YOUR REPLICANTS', K.grid(4, K.col(K.L('WON', 'hint'), K.L(String(tally.won.length), 'primary')), K.col(K.L('LOST', 'hint'), K.L(String(tally.lost.length), tally.lost.length ? 'destructive' : '')),
            K.col(K.L('ORE TAKEN', 'hint'), K.L(K.num(tally.won.reduce((n, r) => n + (r.seized_ore || 0), 0)))), K.col(K.L('ORE LOST', 'hint'), K.L(K.num(tally.taken.reduce((n, r) => n + (r.seized_ore || 0), 0))))),
            unread ? K.tight(K.L(unread + ' NOT READ', 'warning'), K.sp(), K.link('HISTORY', '#lab/history')) : null)),
          fin.length ? K.sec('FINISHED · ' + fin.length, whole(scope, 'hint'), finTable, fin.length > size ? pager(fpage, size, fin.length, p => { fpage = p; paint(); }) : null) : null);
        put(box, sel ? K.grid('minmax(0, 1fr) 216px', left, side) : left);
        paintSide();
        /* The names of everyone on the screen: the live raids' sides and this page's opponents. */
        learn(ctx, [...onUs, ...byUs, ...fview, ...(sel && !sel.loose ? [sel] : [])].flatMap(r => [r.attacker, r.defender]).filter(id => id && !ours(id) && !nameFor(id)), paint);
        /* W5: rows whose names take a second line are taller than the page was sized for: once it is on the screen,
           the page gives back the rows that fell under the fold. */
        if (passes < 3 && finTable) setTimeout(() => {
          if (!ctx.alive() || !box.isConnected) return;
          const body = ctx.host.closest ? ctx.host.closest('.sx-body') : null, over = body ? body.scrollHeight - body.clientHeight : 0, n = fview.length;
          if (over > 0 && size > 6 && n > 6) { const tb = finTable.querySelector('tbody'), each = tb ? tb.getBoundingClientRect().height / n : 0; passes++; const first = fpage * size; size = Math.max(6, size - Math.ceil(over / Math.max(21, each || 21))); fpage = Math.floor(first / size); paint(); }
        }, 0);
      }
      paint();
      return box;
    }, 'READING RAIDS');
    const t = setInterval(() => { if (ctx.alive() && !document.querySelector('.sx-float') && document.visibilityState !== 'hidden') ctx.refresh(); }, 60000);
    ctx.cleanup(() => clearInterval(t));
  }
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

  /* ── The room ─────────────────────────────────────────────────────────── */
  function render(ctx) {
    let rest = ctx.rest.slice();
    /* An old address is said once in its new words (the address bar keeps the new one; Back does not return to it). */
    const moved = hash => { try { history.replaceState(history.state, '', hash); } catch (e) { /* the screen still shows */ } };
    /* Targets is a sub-tab of its own: its old address under Orders lands there with TARGETS lit. */
    const toTargets = () => { moved('#armada/targets'); ctx.host.append(K.loading('OPENING')); setTimeout(() => Shell.go('#armada/targets'), 0); };
    if (ctx.sub === 'orders') {
      if (rest[0] === 'raid' && PLANET.test(rest[1] || '')) { mem.targets.filter = 'all'; mem.targets.chosen = true; mem.raidWant = { planet: rest[1], raider: PLAYER.test(rest[2] || '') ? rest[2] : '', open: true }; return toTargets(); }
      if (!rest[0]) return ordersMain(ctx);
      if (rest[0] === 'revisions') return revisions(ctx, rest[1]);
      if (rest[0] === 'standdown') return standDown(ctx);
      if (rest[0] === 'targets') return toTargets();
      if (rest[0] === 'doctrine') return doctrine(ctx, rest[1] === 'versions');
      return orderOpened(ctx, rest[0]);
    }
    if (ctx.sub === 'targets') { const want = mem.raidWant; mem.raidWant = null; return targets(ctx, want); }
    if (ctx.sub === 'roster') {
      if (rest[0] === 'retune') return retune(ctx, PLAYER.test(rest[1] || '') ? rest[1] : null);
      /* A replicant's old screen: its page, ORDERS tab, over the roster. */
      const one = PLAYER.test(rest[0] || '') && !rest[1] ? rest[0] : rest[0] === 'trace' && PLAYER.test(rest[1] || '') ? rest[1] : null;
      if (one) { moved('#armada/roster'); ctx.host.append(K.loading('OPENING')); setTimeout(() => Shell.open(one, 'orders', { replace: true }), 0); return; }
      return roster(ctx);
    }
    if (ctx.sub === 'replicate') {
      if (rest[0] === 'replication') rest = rest.slice(1);
      return rest[0] === 'ceiling' ? ceiling(ctx) : replicate(ctx);
    }
    if (ctx.sub === 'behaviours') {
      if (rest[0] === 'behaviour') rest = rest.slice(1);
      return behaviours(ctx, rest[0], rest[1] === 'copy');
    }
    return raids(ctx);
  }
  /* What other parts of the Console read from here, so one thing has one word everywhere:
       orderState(order) → [word, tone]   RUNNING · WAITING · HELD · OFF · BLOCKED (W2: needs-you uses these)
       orderTally(orders) → {running, waiting, held, off, blocked}
       orderWords(orders) → "9 RUNNING · 4 OFF · 1 BLOCKED"
       behaviourOf(row) → the behaviour a roster row counts under (D14: Power's groups use the roster's)
       behaviourLabel(profiles, id) → its display name. */
  /* needs-you asks the shell for the word (Shell.orderState); it is the same function. */
  Shell.orderState = orderState; Shell.orderWords = orderWords;
  /* W11: what is ticked in the roster (and a behaviour being assigned) is let go when the player leaves Armada: it is
     never found still ticked ten screens later. */
  window.addEventListener('hashchange', () => {
    const part = decodeURIComponent(location.hash.replace(/^#/, '').split('/')[0] || 'armada');
    if (part !== 'armada' && !OWNS[part] && !SUBS.some(x => x[0] === part)) { mem.sel.clear(); mem.become = null; }
  });
  window.ConsoleArmada = { orderState, orderTally, orderWords, behaviourOf: r => beh(r), behaviourLabel: (profiles, id) => labelOf(profiles || [], id) };
  Shell.register('armada', { about: 'Orders, roster, targets, replicate, behaviours, raids', subs: SUBS, owns: part => OWNS[part] || null, render });
})();
