/* Structs Desktop — Armada: Orders, Roster, Replicate, Behaviours, Raids.
 *
 * Routes (all under #armada):
 *   orders · orders/<order id> · orders/revisions[/<order id>] · orders/standdown
 *   orders/targets · orders/doctrine[/versions] · raid/<planet>/<raider> (a raid review)
 *   roster · roster/<replicant id> · roster/<primary id>/<behaviour>/<sort> · roster/retune[/<replicant id>]
 *   replicate · replicate/ceiling · replication[/queue|/create] (alias)
 *   behaviours[/<id>[/copy]] · behaviour/<id> (alias)
 *   raids · raids/planet/<id> · raids/fleet/<id> (#spectator… arrives here)
 */
(function () {
  'use strict';
  const K = window.Kit, S = window.ConsoleServices, Shell = window.Shell;
  const SUBS = [['orders', 'ORDERS'], ['roster', 'ROSTER'], ['replicate', 'REPLICATE'], ['behaviours', 'BEHAVIOURS'], ['raids', 'RAIDS']];
  const OWNS = { behaviour: 'behaviours', replication: 'replicate', raid: 'orders', sweep: 'orders', station: 'roster', trace: 'roster', production: 'roster', appearance: 'roster' };
  const PLAYER = /^1-\d{1,9}$/, PLANET = /^2-\d{1,9}$/, FLEET = /^9-\d{1,9}$/;
  const AMBITS = ['space', 'air', 'land', 'water'];
  const DONE = ['attackerDefeated', 'attackerRetreated', 'raidSuccessful', 'demilitarized'];
  /* What survives a route inside the room: the roster's selection and view. */
  const mem = { picked: null, sel: new Set(), roster: { q: '', group: '', page: 0, sort: '', desc: false, size: 0, all: false }, targets: { filter: 'picked', page: 0, chosen: false }, revs: 'all' };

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
  const chip = K.chip, put = K.put, LN = K.LN;
  const power = mw => LN(K.watts(mw));
  const head = (label, hash, title, ...rest) => K.row(K.back(label, hash), title && title.nodeType ? title : K.L(title), ...rest);
  const cut = (s, n) => { s = String(s == null ? '' : s); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
  /* A name may be cut, and then carries all of itself as its title. */
  function named(text, n, t) { const full = K.up(text), l = K.L(cut(full, n), t); if (full.length > n) l.title = full; return l; }
  /* The backend's sentences in this window's voice: capitals, an identifier in plain words, DECOY for the role
     the registry still files under its first name, no quotes, no arrows. */
  const voice = s => K.up(plain(s));
  function plain(s) {
    /* A planet the backend names by id is said by its name (kit.js K.places); an unnamed planet stays its id. */
    return (K.places.words(s).replace(/^·\s*/, '')
      .replace(/\bmin_score\b/gi, 'minimum score').replace(/\bmin_ore\b/gi, 'minimum ore')
      .replace(/\b[a-z]+(?:_[a-z]+)+\b/g, m => m.replace(/_/g, ' '))
      .replace(/\bbait\b/gi, 'decoy').replace(/\((s)\)/g, '$1')
      .replace(/(^|[\s(])['"]([^'"]+)['"](?=[\s,.)]|$)/g, '$1$2')
      .replace(/\s*→\s*/g, ' to ').replace(/\s+—\s+/g, ' · '));
  }
  /* A sentence to read (a reason, what an act did, what a revision changed): the reading face, in its own case (L-05). */
  const read = (text, t) => { const n = K.P(plain(text == null || text === '' ? '—' : text), t), tip = K.places.tip(text); if (tip) n.title = tip; return n; };
  /* A reading that is read whole: it wraps to as many lines as it needs, in a row or in a ticket. */
  function whole(text, t) { const l = K.L(text == null || text === '' ? '—' : text, t); l.classList.add('ar-val'); return l; }
  const wkv = (k, v, t) => K.kv(k, v && v.nodeType ? v : whole(v, t), t);
  /* The first failure of an action lands at the top of the room, in the backend's words. */
  function flash(ctx, e) {
    if (!ctx.alive()) return;
    const old = ctx.host.querySelector('[data-flash]'); if (old) old.remove();
    const a = K.failed(e); a.dataset.flash = '1';
    ctx.host.insertBefore(a, ctx.host.children[1] || null);
  }
  /* Every planet and fleet opens in the Map room. */
  function openMap(ctx, id) { try { Promise.resolve(Shell.map(id)).catch(e => flash(ctx, e)); } catch (e) { flash(ctx, e); } }
  function mapLink(ctx, id, room) {
    if (!id) return '—';
    /* A planet by its name (K.place; the id on its title, beside it where `room`); a fleet by its id. */
    if (PLANET.test(id)) return K.place(id, null, { link: () => openMap(ctx, id), room: !!room, cut: 22 });
    const a = K.link(id, () => openMap(ctx, id));
    a.setAttribute('aria-label', 'Map of ' + id);
    return a;
  }
  function who(id, name) {
    /* Another player's name gives way to their id while names are hidden (M-22). */
    const shown = Shell.named(name, id);
    const a = K.link(cut(K.up(shown), 22), () => Shell.dossier(id));
    a.setAttribute('aria-label', 'Dossier of ' + shown);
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
    const r = K.tight(K.L(from + '–' + to + ' OF ' + total, 'hint'), K.sp());
    if (page > 0) r.append(K.link('PREVIOUS', () => turn(page - 1)));
    if (to < total) r.append(K.link('NEXT', () => turn(page + 1)));
    return r;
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
    a.setAttribute('aria-label', 'Dossier of ' + (n ? n.name : id));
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
  const blockedWords = o => K.up(o.name) + ' · ' + voice(o.blocked_detail || ('BLOCKED BY ' + (o.blocked_by || 'UNKNOWN')));
  const blockedAlert = o => (selfClears(o) ? wrapAlert(blockedWords(o), 'default', 'info') : wrapAlert(blockedWords(o)));
  /* What an Order covers. A ceiling of 0 is no ceiling. */
  function scopeWords(o) {
    const s = String(o.scope || ''), m = /^(\d+) of 0 ceiling$/i.exec(s);
    return K.up(m ? m[1] + ' · no ceiling' : s || '—');
  }
  /* An alert that says all of it: the words wrap to as many lines as they need. */
  function wrapAlert(text, mod, icon) { const a = K.alert(text, mod, icon); a.classList.add('ar-wrap'); return a; }
  /* A row in the three-across list holds eleven characters beside its state; the opened Order carries the full name. */
  const SHORT = { damage_control: 'DAMAGE CTRL', rebuild_losses: 'REBUILD' };
  const rowName = o => SHORT[o.id] || K.up(o.name);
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
          return K.col(K.tight(K.L(label, 'primary'), K.sp(), K.L(count, 'hint')), rows.map(o => {
            const [word, mod] = orderState(o), badge = K.B(word, mod), r = K.bxrow(K.L(rowName(o), o === sel ? 'primary' : ''), K.sp(), badge);
            r.firstChild.title = K.up(o.name || o.id); /* the name gives way in a narrow room; its words stay on its title */
            badges.set(o.id, [badge, word, mod]);
            if (o === sel) r.classList.add('sx-on');
            r.setAttribute('aria-label', o.name + ', ' + word);
            r.tabIndex = 0; r.setAttribute('role', 'button'); r.dataset.order = o.id;
            const pick = () => { mem.picked = o.id; paint(); };
            r.addEventListener('click', pick);
            r.addEventListener('keydown', e => { if (e.key === 'Enter') pick(); });
            return r;
          }));
        });
        const [limit, used] = budgetWords(sel), [word, mod] = orderState(sel);
        const cell = (k, v) => K.col(K.L(k, 'hint'), v && v.nodeType ? v : whole(v));
        const said = (sel.last_act && sel.last_act.words) || sel.waits || '';
        const detail = K.sec(K.up(sel.name),
          K.grid(4, cell('COVERS', scopeWords(sel)), cell('LIMIT', limit), cell('THIS HOUR', used), cell('LAST ACT', lastAct(sel))),
          K.tight(K.B(word, mod), said ? read(said, 'hint') : null, K.sp(),
            K.link('REVISIONS', '#armada/orders/revisions/' + sel.id), K.link('OPEN', '#armada/orders/' + encodeURIComponent(sel.id))));
        detail.dataset.card = sel.id;
        const alerts = st.orders.filter(o => o.state === 'blocked').map(blockedAlert);
        /* The ambient preview: the rows a button would stop say STOPS while it is pointed at. */
        const ambient = (b, list) => {
          const on = () => { for (const o of list) { const x = badges.get(o.id); if (x) { x[0].textContent = 'STOPS'; x[0].className = 'sui-badge sui-mod-warning'; } } };
          const off = () => { for (const [x, w, m] of badges.values()) { x.textContent = w; x.className = 'sui-badge sui-mod-' + m; } };
          for (const e of ['mouseenter', 'focus']) b.addEventListener(e, on);
          for (const e of ['mouseleave', 'blur']) b.addEventListener(e, off);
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
        put(box, K.grid(3, ...groups), detail, ...alerts, foot);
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
        put(body, ...kids.flat(), status, K.disable(save, !op));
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
      const status = K.col(), step = K.step(before.limit == null ? 0 : before.limit, 'Acts per hour', null, 0, 4294967295);
      const save = K.btn('SAVE LIMIT', 'secondary', () => saver(ctx, save, status, () => S.saveOrderLimit(o.id, op, before.limit, none ? null : Math.round(Number(step.field.value) || 0), ctx.alive))());
      save.style.alignSelf = 'stretch';
      put(body, K.L('ACTS PER HOUR', 'hint'), step, K.chk('NO LIMIT', none, on => { none = on; }), K.kv('THIS HOUR', String(before.used)), status, K.disable(save, !op));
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
      const [word, mod] = orderState(o), [limit, used] = budgetWords(o), status = K.col();
      const top = head('ORDERS', '#armada/orders', K.up(o.name), K.B(word, mod), K.sp());
      if (o.id === 'raid' || o.id === 'patrol') top.append(K.link('TARGETS', '#armada/orders/targets'), K.link('DOCTRINE', '#armada/orders/doctrine'));
      top.append(K.link('REVISIONS', '#armada/orders/revisions/' + o.id));
      if (o.id === 'sweep') top.append(sweepButton(ctx, op, status));
      const hb = holdButton(ctx, op, o, true); if (hb) top.append(hb);
      const hour = st.last_hour && Array.isArray(st.last_hour.rows) ? st.last_hour.rows.find(r => r.id === o.id) : null;
      const stats = K.grid(4, K.stat('COVERS', scopeWords(o)), K.stat('THIS HOUR', used, limit === 'NO LIMIT' ? limit : 'OF ' + limit),
        K.stat('LAST ACT', lastAct(o)), K.stat('SET BY', K.up((o.set_by && o.set_by.actor) || '—'), o.set_by && o.set_by.at_ms ? when(o.set_by.at_ms) : ''));
      const left = K.stack(), right = K.stack();
      if (o.state === 'blocked') left.append(blockedAlert(o));
      else if (o.hold) left.append(K.alert('HELD BY ' + K.up(o.hold.by || '—') + ' · ' + when(o.hold.at_ms), 'warning', 'info'));
      if (o.waits) left.append(wrapAlert('WAITS · ' + voice(o.waits), 'default', 'info'));
      if (o.id === 'harvest') left.append(harvestTable(ctx));
      if (o.id === 'raid') right.append(...raidFacts(ctx, o));
      if (o.id === 'defend') right.append(defendCover(ctx, o, st));
      left.append(activity(ctx, o));
      right.append(lastChange(ctx, o, op, st));
      if (S.orderLimits) right.append(limitCard(ctx, o, op));
      if (SETTINGS[o.id]) right.append(settingsCard(ctx, o, op));
      else if (ELSEWHERE[o.id]) right.append(K.sec('SETTINGS', K.link('OPEN ' + ELSEWHERE[o.id][0], ELSEWHERE[o.id][1])));
      if (hour) right.append(K.sec('LAST HOUR', K.kv('SIGNED', String(hour.signed)), K.kv('REFUSED', String(hour.refused), hour.refused ? 'warning' : ''),
        hour.won ? wkv('WON', voice(hour.won.words), 'primary') : null, hour.lost ? wkv('LOST', voice(hour.lost.words), 'destructive') : null));
      return [top, status, stats, K.grid('minmax(0, 1fr) 216px', left, right)];
    }, 'READING ORDER');
  }
  function activity(ctx, o) {
    const body = K.col(K.loading('READING ACTS'));
    S.orderActivity(o.name).then(r => {
      if (!ctx.alive()) return;
      if (!r || !Array.isArray(r.lines) || r.error) throw Error((r && r.error) || 'Activity unavailable.');
      const flat = [];
      (function visit(list) { for (const l of list) { if (l && l.words) flat.push(l); if (l && Array.isArray(l.lines)) visit(l.lines); } })(r.lines);
      flat.sort((a, b) => (b.t_ms || 0) - (a.t_ms || 0));
      if (!flat.length) { put(body, K.empty('NO ACTS YET')); return; }
      put(body, K.table([['WHEN', 18], ['ACT', 82]], flat.slice(0, 10).map(l => [when(l.t_ms), read(l.words, l.severity === 'important' ? 'warning' : '')])),
        K.tight(K.L('1–' + Math.min(10, flat.length) + ' OF ' + flat.length, 'hint')));
    }).catch(e => { if (ctx.alive()) put(body, K.failed(e)); });
    return body;
  }
  /* Harvest runs on the roster: who is mining, who is refining, when each is next ripe. */
  function harvestTable(ctx) {
    const body = K.col(K.loading('READING THE ROSTER'));
    S.armada().then(a => {
      if (!ctx.alive()) return;
      const rows = a.rows.filter(r => r.mine_eta_s != null || r.refine_eta_s != null);
      if (!rows.length) { put(body, K.empty('NO ONE IS MINING')); return; }
      const next = r => Math.min(r.mine_eta_s == null ? Infinity : r.mine_eta_s, r.refine_eta_s == null ? Infinity : r.refine_eta_s);
      rows.sort((x, y) => next(x) - next(y));
      put(body, K.table([['REPLICANT', 28], ['PLANET', 18], ['STEP', 24], ['ORE', 14], ['NEXT', 16]], rows.slice(0, 8).map(r => [
        K.link(cut(K.up(r.name || r.player_id), 22), '#armada/roster/' + r.player_id), mapLink(ctx, r.planet_id),
        r.err ? K.B('UNREAD', 'destructive') : K.B(r.mine_eta_s != null && (r.refine_eta_s == null || r.mine_eta_s <= r.refine_eta_s) ? 'MINING' : 'REFINING'),
        K.num(r.ore), K.L(next(r) === 0 ? 'NOW' : K.span(next(r)), 'hint')])),
        K.tight(K.L('1–' + Math.min(8, rows.length) + ' OF ' + rows.length + ' AT WORK', 'hint'), K.sp(), K.link('ROSTER', '#armada/roster')));
    }).catch(e => { if (ctx.alive()) put(body, K.failed(e)); });
    return body;
  }
  /* M6: whether Defend covers the player's own Command Ship. It does through PROTECT MY OWN alone, and then guards
     the Command Ship only (auto_defend.rs web_seat, own_protect); a Defend that is off or held covers nothing. */
  function defendCover(ctx, o, st) {
    const body = K.col(K.loading()), card = K.sec('YOURS', body);
    card.dataset.card = 'defend-own';
    Promise.allSettled([S.protection(), S.armada()]).then(rs => {
      if (!ctx.alive()) return;
      const [pr, arm] = rs.map(val), me = arm && arm.primary, acting = o.state !== 'holding';
      if (!pr || typeof pr.protect_own !== 'boolean') { put(body, K.kv('COMMAND SHIP', '—'), K.kv('PLANET', me ? mapLink(ctx, me.planet_id, true) : '—')); return; }
      const on = pr.protect_own && acting;
      put(body, K.kv('PROTECT MY OWN', pr.protect_own ? 'ON' : 'OFF', pr.protect_own ? 'primary' : 'warning'),
        K.kv('COMMAND SHIP', on ? 'COVERED' : 'NOT COVERED' + (pr.protect_own ? ' · DEFEND ' + orderState(o)[0] : ''), on ? 'primary' : 'warning'),
        K.kv('PLANET STRUCTS', 'NOT COVERED', 'hint'), me && me.planet_id ? K.kv('PLANET', mapLink(ctx, me.planet_id, true)) : null,
        K.tight(K.sp(), K.link('DOCTRINE', '#armada/orders/doctrine')));
    });
    return card;
  }
  /* What Raid runs under, and the last raid we finished. Each reading is its own; a miss is a dash. */
  function raidFacts(ctx, o) {
    const runs = K.sec('WHEN IT RUNS', K.loading()), last = K.sec('LAST RAID', K.loading());
    Promise.allSettled([S.warTargets('picked', 0, 1), S.raidSettings(), S.protection(), S.raids(), S.armada()]).then(rs => {
      if (!ctx.alive()) return;
      const [t, rc, pr, raids, arm] = rs.map(val), cfg = rc && rc.config;
      const [limit] = budgetWords(o), body = runs.lastChild, lb = last.lastChild;
      put(body, K.kv('TARGETS', t && t.counts ? t.counts.picked + ' PICKED' : '—'), K.kv('POSTURE', cfg ? K.up(cfg.posture) : '—'),
        K.kv('HUNT', cfg ? (cfg.hunt_guilds && cfg.hunt_guilds.length ? cfg.hunt_guilds.length + ' GUILDS' : 'OFF') : '—'),
        K.kv('PROTECT MY OWN', pr ? (pr.protect_own ? 'ON' : 'OFF') : '—', pr && pr.protect_own ? 'primary' : ''), K.kv('LIMIT', limit));
      const done = raids && Array.isArray(raids.raids) ? raids.raids.filter(r => (r.our_side === 'attacker' || r.our_side === 'both') && DONE.includes(r.status)).sort((a, b) => b.updated_ms - a.updated_ms)[0] : null;
      if (!done) put(lb, K.empty(raids ? 'NO RAID FINISHED YET' : '—'));
      else {
        const paintLast = () => {
          const n = known(done.defender), mine = arm && [arm.primary, ...arm.rows].find(r => r && r.player_id === done.attacker);
          put(lb, K.kv('PLANET', mapLink(ctx, done.planet_id, true)), mine ? K.kv('BY', K.link(cut(K.up(mine.name || mine.player_id), 18), '#armada/roster/' + mine.player_id)) : null,
            done.defender ? K.kv('AGAINST', who(done.defender, n ? n.name : '')) : null, n && n.tag ? K.kv('GUILD', n.tag) : null,
            K.kv('RESULT', ...result(done)), K.kv('ORE TAKEN', K.num(done.seized_ore)), K.kv('WHEN', when(done.updated_ms)),
            K.tight(K.sp(), K.link('RAIDS', '#armada/raids/planet/' + done.planet_id)));
        };
        paintLast();
        learn(ctx, [done.defender], paintLast);
      }
      /* Raiders with no Command Ship standing cannot open a raid: name how many. */
      const raiders = arm ? arm.rows.filter(r => (r.behaviour || r.role) === 'raider').map(r => r.player_id) : [];
      if (raiders.length) S.commandShips(raiders, 'destroyed', 0).then(c => {
        if (!ctx.alive() || !c || !c.conditions) return;
        if (c.conditions.destroyed > 0) body.append(K.kv('NO CMD SHIP', K.link(c.conditions.destroyed + ' · REBUILD', '#armada/orders/rebuild_losses', 'destructive')));
      }, () => {});
    });
    return [runs, last];
  }
  function result(r) {
    if (r.status === 'raidSuccessful') return ['WON', 'primary'];
    if (r.status === 'attackerDefeated') return ['LOST', 'destructive'];
    if (r.status === 'attackerRetreated') return ['RETREATED', 'warning'];
    if (r.status === 'demilitarized') return ['VOIDED', 'warning'];
    return [K.up(r.status), ''];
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
  const leaf = c => String(c.path).split('.').pop().replace(/_/g, ' ');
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
      const kids = [K.tight(K.L(when(r.at_ms), 'hint'), K.sp(), K.L(K.up(r.actor))), read(r.words)];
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
        const table = K.table([['WHEN', 20], ['ORDER', 22], ['CHANGE', 42], ['BY', 16]], view.map(r => [when(r.at_ms), K.up(r.order || r.order_id), K.P(K.places.words(r.words || '—')), K.up(r.actor)]), { on, onRow: i => { on = i; paint(); } });
        const side = K.sec(when(sel.at_ms) + ' · ' + K.up(sel.order || sel.order_id),
          (sel.changes || []).map(c => wkv(K.up(leaf(c)), K.up(show(c.from) + ' → ' + show(c.to)))),
          K.kv('BY', K.up(sel.actor)), sel.undone_by != null ? K.kv('UNDONE BY', 'REV ' + sel.undone_by, 'warning') : null);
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

  /* Raid targets: Raid's own scan, best first. A raid goes out through the ticket.
     The screen opens on what Raid picked; when it picked nothing it opens on the open windows (or, with none, on
     every target) and says NONE PICKED, so the list is never an empty page. A filter the player presses stays. */
  function targets(ctx, want) {
    const T = mem.targets;
    ctx.load(async () => {
      let shown = T.filter, t = await S.warTargets(shown, T.page, 10);
      const c = (t && t.counts) || {};
      if (t && Array.isArray(t.rows) && shown === 'picked' && !T.chosen && c.picked === 0 && (c.window_open > 0 || c.raidable > 0)) {
        shown = c.window_open > 0 ? 'open' : 'all';
        t = await S.warTargets(shown, 0, 10);
      }
      const [arm, acct, top1] = await Promise.all([S.armada().catch(() => null), S.accountContext().catch(() => null), S.warTargets('picked', 0, 1, 'net').catch(() => null)]);
      return [t, arm, acct, top1, shown];
    }, ([t, arm, acct, top1, shown]) => {
      if (!t || !Array.isArray(t.rows)) throw Error('Targets unavailable.');
      const box = K.stack(), status = K.col(), c = t.counts || {};
      const op = acct && PLAYER.test(acct.player_id || '') ? acct.player_id : null, myGuild = acct && GUILD.test(acct.guild_id || '') ? acct.guild_id : '';
      const leads = arm ? [arm.primary, ...arm.rows].filter(r => r && PLAYER.test(r.player_id)) : [];
      const best = leads.find(r => beh(r) === 'raider' && r.planet_id && !r.err) || leads[0];
      const pick = top1 && Array.isArray(top1.rows) ? top1.rows.find(r => r.gate && r.gate.picked) || null : null;
      if (want && !t.rows.some(r => r.planet === want.planet)) t.rows.unshift({ planet: want.planet, player: '', name: '', loose: true });
      let on = Math.max(0, t.rows.findIndex(r => want && r.planet === want.planet));
      let lead = (want && want.raider) || (best ? best.name || best.player_id : '');
      const turn = (filter, page) => { T.filter = filter; T.page = page; T.chosen = true; ctx.refresh(); };
      const picked = r => !!(r.gate && r.gate.picked), own = r => !!(myGuild && r.guild === myGuild);
      /* Why Raid did not pick a row, in the scan's own words. */
      const gateWords = r => voice((r.gate && r.gate.blocked_by) || 'not picked');
      async function raid(row) {
        const text = lead.trim().toLowerCase(), who = leads.find(r => r.player_id.toLowerCase() === text) || leads.find(r => String(r.name || '').toLowerCase() === text);
        if (!who) { put(status, K.alert('NO REPLICANT OF YOURS IS CALLED THAT')); return; }
        put(status, K.loading('READING THE RAID'));
        try {
          const pv = await S.previewRaid(row.planet, who.player_id);
          if (!ctx.alive()) return;
          if (!pv || pv.act !== 'raid' || pv.planet !== row.planet || pv.raider !== who.player_id || !Array.isArray(pv.effect)) throw Error('Raid preview does not match this target.');
          if (pv.refusal) { put(status, wrapAlert(K.up(pv.refusal.words || 'RAID REFUSED'))); return; }
          status.replaceChildren();
          const g = known(row.guild);
          await ticket(ctx, {
            title: 'Raid ' + K.placeText(row.planet),
            rows: [['target', K.placeText(row.planet, null, true)], row.player ? ['owner', Shell.named(row.name, row.player) + (Shell.named(row.name, row.player) === row.player ? '' : ' · ' + row.player)] : null,
              row.guild ? ['guild', own(row) ? 'YOUR GUILD · ' + (g ? g.name : row.guild) : g ? g.name + ' · ' + row.guild : row.guild, own(row) ? 'warning' : ''] : null,
              ['lead', who.name || who.player_id], ['fleet', pv.fleet || '—'], row.stored_ore != null ? ['ore there', K.num(row.stored_ore)] : null,
              /* F7: a target Raid itself would not send at says so on the ticket, in the scan's words. */
              !row.loose && !picked(row) ? ['raid order', 'NOT PICKED · ' + gateWords(row), 'warning'] : null,
              row.net_alpha != null ? ['net', K.alpha(row.net_alpha, 'primary')] : null, ...pv.effect.map(e => [e.label, String(e.value), e.warn ? 'warning' : '']), ['signs', pv.signs_words || '—']],
            verb: 'RAID ' + K.up(K.placeText(row.planet)),
            sign: async () => {
              const r = await S.submitRaid({ planet: row.planet, raider: who.player_id, operator: op, preview: pv }, ctx.alive);
              if (!r || r.ok !== true) throw Error((r && r.refusal && r.refusal.words) || 'Raid outcome unavailable. Check Raids before trying again.');
              return { message: (r.result && r.result.words) || 'RAID SENT' };
            },
          });
        } catch (e) { if (ctx.alive()) put(status, K.failed(e)); }
      }
      /* Why a row is not picked, in the scan's own words (never a bare SKIP). */
      const stateOf = r => (r.loose ? K.B('NOT SCANNED', 'warning') : picked(r) ? K.B(r.patrol ? 'HUNT' : 'PICKED', 'solid') : K.L(gateWords(r), 'warning'));
      /* A member of the player's own guild is said to be one, in the colour of what is ours: never read as an enemy row. */
      function guildCell(r) {
        if (!r.guild) return '—';
        if (!own(r)) return guildLink(r.guild);
        const a = K.link('YOUR GUILD', () => Shell.dossier(r.guild), 'primary'), g = known(r.guild);
        a.title = (g ? K.up(g.name) + ' · ' : '') + r.guild;
        return a;
      }
      function paint() {
        const top = head('ORDERS', '#armada/orders/raid', 'TARGETS', K.sp(), chip('PICKED ' + (c.picked == null ? '' : c.picked), shown === 'picked', () => turn('picked', 0)),
          chip('OPEN ' + (c.window_open == null ? '' : c.window_open), shown === 'open', () => turn('open', 0)), chip('ALL ' + (c.raidable == null ? '' : c.raidable), shown === 'all', () => turn('all', 0)));
        /* The gates every row was scored against: the state behind a scan with nothing picked. */
        const gates = K.tight(c.picked === 0 ? K.L('NONE PICKED', 'warning') : null, K.L('MINIMUM SCORE ' + (t.min_score == null ? '—' : K.num(t.min_score)), c.picked === 0 ? 'warning' : 'hint'), K.L('MINIMUM ORE ' + (t.min_ore == null ? '—' : K.num(t.min_ore)), 'hint'),
          t.scanned_at_ms ? K.L('SCANNED ' + K.ago(t.scanned_at_ms) + ' AGO', 'hint') : null, K.sp(), K.link('DOCTRINE', '#armada/orders/doctrine'));
        gates.dataset.gates = '1';
        if (!t.rows.length) {
          /* Only the scan's own state is said here (no scan yet, Raid off). Notes the answer carries for a caller that
             runs simulations are not the player's to read. */
          const scan = (t.gaps || []).find(g => g && g.key === 'targets' && g.why);
          put(box, top, gates, scan ? whole(K.up(scan.why), 'hint') : K.empty(shown === 'picked' ? 'NONE PICKED' : shown === 'open' ? 'NO OPEN WINDOW' : 'NO TARGETS'), status);
          return;
        }
        const sel = t.rows[on] || t.rows[0], net = t.rows.some(r => r.net_alpha != null);
        const cols = [['PLANET', 12], ['OWNER', 20], ['GUILD', 12], ['ORE', 7], ['SCORE', 7], ...(net ? [['NET', 9]] : []), ['SHIELD', 7], ['WINDOW', 11], ['REACH', 9], ['STATE', 15]];
        const table = K.table(cols, t.rows.map(r => [
          mapLink(ctx, r.planet), r.player ? who(r.player, r.name) : '—', guildCell(r), K.num(r.stored_ore), r.score == null ? '—' : K.num(r.score),
          ...(net ? [r.net_alpha == null ? '—' : K.alpha(r.net_alpha)] : []), K.num(r.shield),
          K.B(r.window && r.window.open ? 'OPEN' : K.up(String((r.window && r.window.kind) || 'SHUT').replace(/_/g, ' ')), r.window && r.window.open ? 'warning' : 'default'),
          r.reach && r.reach.raiders != null ? K.L(r.reach.raiders + ' OF ' + r.reach.of, r.reach.raiders ? '' : 'destructive') : '—', stateOf(r)]),
          { on, onRow: i => { on = i; paint(); }, doors: (r, i) => (t.rows[i].player ? K.personDoors(t.rows[i].player, t.rows[i].planet, t.rows[i].name) : [K.planetDoor(t.rows[i].planet), door(t.rows[i].planet)]) });
        table.querySelectorAll('tbody tr').forEach((tr, i) => { if (own(t.rows[i])) tr.dataset.own = '1'; });
        const field = K.input('Lead replicant', 'LEAD', lead, v => { lead = v; });
        field.style.width = '130px';
        const why = (sel.gate && sel.gate.blocked_by) || (sel.window && sel.window.words) || '';
        /* F7: the lit button is the raid Raid itself would send. The selected row is lit only when Raid picked it (or
           it was never scanned); Raid's best pick has its own button only when it is another planet. */
        const lit = sel.loose || picked(sel), bestElse = pick && pick.planet !== sel.planet;
        put(box, top, gates, table, pager(t.page, t.page_size || 10, t.total == null ? t.rows.length : t.total, p => turn(shown, p)), status,
          K.row(why ? read(why, sel.gate && sel.gate.blocked_by ? 'warning' : 'hint') : null, K.sp(), field,
            bestElse ? K.disable(K.btn('RAID BEST · ' + K.up(K.placeText(pick.planet)), lit ? 'secondary' : 'primary', () => raid(pick)), !op) : null,
            K.disable(K.btn('RAID ' + K.up(K.placeText(sel.planet)), lit ? 'primary' : 'secondary', () => raid(sel)), !op)));
        learn(ctx, t.rows.map(r => r.guild), paint);
      }
      paint();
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
      if (ver) left.append(K.sec('IN FORCE', K.kv('VERSION', String(ver.v)), K.kv('SINCE', when(ver.at_ms)), K.kv('BY', K.up(ver.by || '—')), K.P(ver.words || '—', 'hint')));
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
        put(box, top, K.table([['VERSION', 14], ['WHEN', 22], ['BY', 14], ['WHAT', 50]], d.versions.map(v => [K.L(String(v.v), v.current ? 'primary' : ''), when(v.at_ms), K.up(v.by || '—'), K.P(v.words || '—')]), { on, onRow: i => { on = i; paint(); } }),
          (sel.lines || []).map(l => K.P(l, 'hint')), K.row(K.sp(), sel.current ? K.B('IN FORCE', 'solid') : K.disable(b, !op)));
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
    if (r.mine_eta_s != null && (r.refine_eta_s == null || r.mine_eta_s <= r.refine_eta_s)) return ['MINING', 'default'];
    if (r.refine_eta_s != null) return ['REFINING', 'default'];
    return ['IDLE', 'default'];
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
    ctx.load(() => S.armada(), a => {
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
        const view = rows.slice(R.page * size, R.page * size + size), set = g => { R.group = g; R.page = 0; paint(); };
        const find = K.input('Find a replicant', 'FIND', R.q, v => { R.q = v; R.page = 0; paint(); const f = box.querySelector('input[aria-label="Find a replicant"]'); if (f) { f.focus(); f.setSelectionRange(v.length, v.length); } });
        find.style.width = '120px';
        const wrong = a.rows.filter(r => bad(r) > 0).length;
        const top = K.row(chip('ALL ' + a.rows.length, !R.group, () => set('')), groups.slice(0, 4).map(g => chip(cut(labelOf(a.profiles, g), 12) + ' ' + a.rows.filter(r => beh(r) === g).length, R.group === g, () => set(g))),
          wrong ? chip('IN TROUBLE ' + wrong, R.group === ':trouble', () => set(':trouble'), 'destructive') : null, K.sp(), find);
        /* Only this page's rows are ever built: the roster may hold thousands. */
        /* In trouble: the last column says why (the state a troubled replicant is in is on its own screen). */
        const WHY = ['WHY', 11, 'state', (r, t) => trouble(r, t), true];
        const hidden = R.all ? [] : GIVE.slice(0, gone);
        const cols = COLS.filter(c => !hidden.includes(c[2])).map(c => (c[2] === 'state' && R.group === ':trouble' ? WHY : c)), keys = cols.map(c => c[2]), only = cells => keys.map(k => cells[k]);
        const table = view.length ? K.table(cols.map(c => [c[0], c[1]]), view.map(r => {
          const [word, mod] = rowState(r), name = r.name || r.player_id, t = tot(r);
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
          return only({ name: cell, behaviour: named(labelOf(a.profiles, beh(r)), 12), planet: mapLink(ctx, r.planet_id), alpha: r.err ? '—' : alpha(r.alpha_ualpha), ore: r.err ? '—' : K.num(r.ore), health: structs,
            power: r.err ? '—' : K.watts(draw(r)), charge: K.bat(level(r.charge)),
            state: R.group === ':trouble' ? named(troubleWords(r, t).join(' · ') || word, 22, trouble(r, t) >= 3 ? 'destructive' : 'warning') : K.B(word, mod) });
        }), { onRow: i => ctx.go('#armada/roster/' + view[i].player_id), doors: (r, i) => K.personDoors(view[i].player_id, view[i].planet_id, view[i].name) }) : K.empty('NO REPLICANT MATCHES');
        if (view.length) {
          table.classList.add('ar-roster');
          table.classList.toggle('ar-all', R.all);
          table.querySelectorAll('tbody tr').forEach((tr, i) => tr.classList.toggle('sx-on', mem.sel.has(view[i].player_id)));
          /* A heading sorts by its column; again turns it round. */
          table.querySelectorAll('thead th').forEach((th, i) => {
            const c = cols[i]; if (!c) return;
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
          [...only({ name: K.L('TOTAL · ' + rows.length, 'hint'), behaviour: '', planet: '', alpha: alpha(sum(r => r.alpha_ualpha)), ore: K.num(sum(r => r.ore)),
            health: totals ? K.tight(K.L(K.num(rows.reduce((n, r) => n + tot(r).structs, 0))), K.L(hurt + ' HURT', hurt ? 'warning' : 'hint')) : '—', power: K.watts(sum(draw)), charge: '', state: '' }), '']
            .forEach((v, i) => { const td = K.el(i ? 'td' : 'th', 'sui-text-label'); K.add(td, [v]); tr.append(td); });
          tfoot.append(tr); table.querySelector('table').append(tfoot);
        }
        const foot = K.col();
        foot.classList.add('ar-foot');
        function paintFoot() {
          const n = mem.sel.size, line = pager(R.page, size, rows.length, p => { R.page = p; paint(); });
          K.add(line, [K.L('ROWS', 'hint'), SIZES.map(([v, label]) => chip(label, R.size === v, () => { R.size = v; R.page = 0; trim = 0; passes = Math.min(passes, 4); paint(); })),
            rows.every(r => mem.sel.has(r.player_id)) ? null : K.link('SELECT ALL ' + rows.length, () => { for (const r of rows) mem.sel.add(r.player_id); paint(); }),
            /* What is ticked is always in view, with the way to untick all of it: a tick on another page is never a surprise. */
            n ? [chip(n + ' SELECTED · CLEAR', true, () => { mem.sel.clear(); paint(); }), K.link('SET BEHAVIOUR · ' + n, '#armada/roster/retune')] : null]);
          /* L3: a column that left a narrow window is named, with the way to have every column back (the table then
             scrolls sideways). */
          const names = hidden.map(k => COLS.find(c => c[2] === k)[0]);
          const colsLine = names.length ? K.tight(K.L('NOT SHOWN · ' + names.join(' · '), 'warning'), K.sp(), K.link('SHOW ALL COLUMNS', () => { R.all = true; paint(); }))
            : R.all ? K.tight(K.L('ALL COLUMNS', 'hint'), K.sp(), K.link('FIT THE WINDOW', () => { R.all = false; gone = 0; passes = 0; paint(); })) : null;
          if (colsLine) colsLine.dataset.cols = names.length ? 'hidden' : 'all';
          put(foot, colsLine, line);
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
  /* Where a replicant's power comes from. It is online while its draw is no more than its own capacity plus its
     station's share, so the draw is always read against both: OWN (when it holds any), the STATION and its SHARE,
     and their sum. A replicant with capacity of its own used to read "DRAW 7.9KW OF 1.9KW" (its share left out). */
  function powerRows(ctx, r, into) {
    /* (Readings go to K.kv bare, so the row's tone reaches them.) */
    const cap = Number(r.capacity || 0), own = cap > 0 ? K.kv('OWN', K.watts(cap)) : null;
    if (r.err) { put(into, K.kv('DRAW', '—')); return; }
    put(into, K.kv('DRAW', K.watts(draw(r))), own, K.kv('STATION', K.loading()));
    Promise.allSettled([S.playerDetail(r.player_id), S.capacity()]).then(rs => {
      if (!ctx.alive()) return;
      const [d, c] = rs.map(val), station = d && d.entity && d.entity.Player && d.entity.Player.substationId, e = c && c.energy;
      const share = station && e && e.substation_id === station && Number.isFinite(e.connection_capacity_mw) ? e.connection_capacity_mw : null;
      /* No station: own capacity is all there is. A station whose share was not read: no total, nothing flagged. */
      const supply = share != null ? cap + share : station ? null : cap, over = supply != null && draw(r) > supply;
      put(into, K.kv('DRAW', K.watts(draw(r)), over ? 'warning' : ''), cap > 0 ? K.kv('OWN', K.watts(cap)) : null,
        K.kv('STATION', station ? K.link(station, '#energy/grid/' + station) : '—'), K.kv('SHARE', share == null ? '—' : K.watts(share)),
        cap > 0 && share != null ? K.kv('OWN + SHARE', K.watts(supply), over ? 'warning' : '') : null);
    });
  }
  function replicant(ctx, id) {
    ctx.load(() => S.armada(), a => {
      const i = a.rows.findIndex(r => r.player_id === id), r = a.rows[i];
      if (!r) return [head('ROSTER', '#armada/roster', K.up(id)), K.empty('NOT ONE OF YOUR REPLICANTS'), K.row(K.link('DOSSIER', () => Shell.dossier(id)))];
      const [word, mod] = rowState(r), status = K.col(), name = r.name || r.player_id;
      const top = head('ROSTER', '#armada/roster', named(name, 24), K.B(word, mod), K.sp(),
        i > 0 ? K.link('PREVIOUS', '#armada/roster/' + a.rows[i - 1].player_id) : null, i < a.rows.length - 1 ? K.link('NEXT', '#armada/roster/' + a.rows[i + 1].player_id) : null, door(r.player_id, name));
      let attrs = null;
      try { attrs = r.pfp_attrs ? JSON.parse(r.pfp_attrs) : null; } catch (e) { attrs = null; }
      const charge = K.tight(K.L('CHARGE', 'hint'), K.sp(), K.bat(level(r.charge))), pw = K.col();
      pw.style.alignSelf = 'stretch';
      powerRows(ctx, r, pw);
      /* Opening a replicant never selects it: its own behaviour is set from here, apart from the roster's ticks. */
      const left = K.stack(K.row(K.pp(attrs, 48), K.col(named(name, 14), K.L(labelOf(a.profiles, beh(r)), 'hint'), K.L(r.player_id, 'hint'))),
        K.sec('NOW', K.kv('PLANET', mapLink(ctx, r.planet_id, true)), K.kv('FLEET', mapLink(ctx, r.fleet_id)), pw, charge,
          K.kv('ALPHA', r.err ? '—' : alpha(r.alpha_ualpha)), K.kv('ORE', r.err ? '—' : K.num(r.ore)), K.kv('READ', r.fetched_at_ms ? K.ago(r.fetched_at_ms) + ' AGO' : '—')),
        K.sec('DO', K.link('SET BEHAVIOUR', '#armada/roster/retune/' + r.player_id), K.link('RECALL FLEET', () => recall(ctx, r, status)), !r.planet_id && !r.err && beh(r) !== 'founder' ? K.link('EXPLORE', () => explore(ctx, r)) : null, K.link('DOSSIER', () => Shell.dossier(r.player_id)), K.link('AWARDS', '#lab/dossier/' + r.player_id + '/awards'),
          r.planet_id ? K.link('OPEN THE MAP', () => openMap(ctx, r.planet_id)) : null));
      const right = K.stack(status);
      if (r.err) right.append(wrapAlert('NOT READ · ' + K.up(r.err)));
      else if (!r.planet_id && beh(r) !== 'founder') right.append(K.alert('NO PLANET · CANNOT WORK', 'warning'));
      const hulls = K.col(K.loading('READING STRUCTS')), acts = K.sec('LAST ACTS', K.loading());
      right.append(hulls, acts);
      /* Every struct, a page at a time: the answer's own page size, its own total. */
      const structsPage = page => {
        put(hulls, K.loading('READING STRUCTS'));
        S.hullReadiness([r.player_id], 'all', page).then(h => {
          if (!ctx.alive()) return;
          if (!h || !Array.isArray(h.rows)) throw Error('Structs unavailable.');
          if (!h.rows.length && !page) { put(hulls, K.empty('NO STRUCTS')); return; }
          const total = Number.isFinite(h.total) ? h.total : h.rows.length, size = h.page_size || h.rows.length || 25, at = Number.isFinite(h.page) ? h.page : page;
          put(hulls, K.table([['STRUCT', 40], ['AMBIT', 16], ['HEALTH', 18], ['STATE', 26]], h.rows.map(s => {
            const hp = s.hp_observed === false ? health(null) : health(s.hp, s.hp_max);
            return [s.type_name || s.type ? K.structName(s.type_name || s.type) : K.up(s.id), K.tight(K.sic(s.ambit), K.L(K.up(s.ambit))), hp, K.B(K.up(s.state || '—'), s.state === 'destroyed' ? 'destructive' : s.state === 'online' ? 'default' : 'warning')];
          })), total > h.rows.length ? pager(at, size, total, structsPage) : null);
        }).catch(e => { if (ctx.alive()) put(hulls, K.failed(e)); });
      };
      structsPage(0);
      S.activity(r.player_id).then(f => {
        if (!ctx.alive()) return;
        if (!f || !Array.isArray(f.lines) || f.error) throw Error((f && f.error) || 'Activity unavailable.');
        const body = acts.lastChild;
        /* In this window's voice: capitals, the callsign for the id, the time first. */
        const mine = new RegExp('(^|[^\\d-])' + r.player_id + '(?!\\d)', 'g'), said = l => voice(String(l.words || '').replace(mine, (m, pre) => pre + name));
        if (!f.lines.length) put(body, K.empty('NO ACTS YET'));
        else put(body, K.table([['WHEN', 22], ['ACT', 78]], f.lines.slice(0, 5).map(l => [when(l.t_ms), (n => { const tip = K.places.tip(l.words); if (tip) n.title = tip; return n; })(K.P(said(l), l.severity === 'important' ? 'warning' : ''))])));
      }).catch(e => { if (ctx.alive()) put(acts.lastChild, K.failed(e)); });
      return [top, K.grid('190px minmax(0, 1fr)', left, right)];
    }, 'READING THE REPLICANT');
  }
  /* Bring a fleet home: read where it is, then the ticket signs the move. */
  async function recall(ctx, r, status) {
    put(status, K.loading('READING THE FLEET'));
    try {
      const pos = await S.fleetPosition(r.player_id);
      if (!ctx.alive()) return;
      if (!pos || !FLEET.test(pos.fleet_id || '')) throw Error('Fleet position unavailable.');
      if (!pos.home) throw Error('This replicant has no home planet.');
      if (pos.at === pos.home) { put(status, K.alert('FLEET IS HOME · ' + pos.home, 'default', 'info')); return; }
      status.replaceChildren();
      await ticket(ctx, {
        title: 'Recall fleet', rows: [['fleet', pos.fleet_id], ['at', pos.at || '—'], ['home', pos.home, 'primary']], verb: 'RECALL',
        sign: async () => { const m = await S.moveFleet({ player: r.player_id, before: pos, destination: pos.home }, ctx.alive); return { message: (m && (m.words || m.message)) || 'FLEET RECALLED' }; },
      });
    } catch (e) { if (ctx.alive()) put(status, K.failed(e)); }
  }

  /* Explore by hand: a player with no planet takes its first one. The backend refuses one that already has a planet. */
  function explore(ctx, r) {
    return ticket(ctx, {
      title: 'Explore', rows: [['player', (r.name || r.player_id) + ' · ' + r.player_id], ['planet now', 'NONE', 'warning'], ['becomes', 'A NEW PLANET', 'primary'], ['fleet', r.fleet_id || '—']], verb: 'EXPLORE',
      sign: async () => ({ message: await S.explorePlayer(r.player_id) }),
    });
  }

  /* Set behaviour: for the roster's ticks, or (retune/<id>) for one replicant, which leaves the ticks alone. */
  function retune(ctx, one) {
    ctx.load(() => Promise.all([S.armada(), S.profiles().catch(() => null)]), ([a, reg]) => {
      const back = one ? '#armada/roster/' + one : '#armada/roster', top = head('ROSTER', back, 'SET BEHAVIOUR');
      const rows = a.rows.filter(r => (one ? r.player_id === one : mem.sel.has(r.player_id)) && r.role !== 'founder');
      if (!rows.length) return [top, K.empty('NO REPLICANTS SELECTED'), K.row(K.link('CHOOSE IN THE ROSTER', '#armada/roster'))];
      const op = a.primary && a.primary.player_id, counts = new Map();
      for (const r of rows) counts.set(beh(r), (counts.get(beh(r)) || 0) + 1);
      let target = (a.profiles.find(p => !counts.has(p.id)) || a.profiles[0] || {}).id, turn = 0, effect = [];
      /* The knock-on the readings can price: what these replicants draw now, what the new behaviour's whole build
         draws (the catalogue's draw per struct), the Alpha sitting on them. No reading prices the change in Alpha. */
      const cat = new Map((reg && Array.isArray(reg.catalog) ? reg.catalog : []).map(c => [c.name, Number(c.draw)]));
      const buildDraw = id => {
        const p = a.profiles.find(x => x.id === id), l = p && Array.isArray(p.loadout) ? p.loadout : null;
        return l && l.length && l.every(b => Number.isFinite(cat.get(b.type_name))) ? l.reduce((n, b) => n + cat.get(b.type_name) * (Number(b.want) || 0), 0) * rows.length : null;
      };
      const drawNow = rows.reduce((n, r) => n + (r.err ? 0 : Number(r.structs_load || 0)), 0), held = rows.reduce((n, r) => n + (r.err ? 0 : Number(r.alpha_ualpha || 0)), 0);
      const cost = () => { const full = buildDraw(target); return [['draw now', power(drawNow)], ['whole build', full == null ? '—' : LN(K.watts(full), full > drawNow ? 'warning' : '')], ['alpha on them', alpha(held)], ['alpha cost', '—']]; };
      const changes = K.sec('WHAT CHANGES', K.loading()), status = K.col();
      const go = K.btn('RETUNE ' + rows.length, 'primary', () => ticket(ctx, {
        title: 'Set behaviour', rows: [['replicants', String(rows.length)], ['become', labelOf(a.profiles, target), 'primary'], ...[...counts].map(([b, n]) => ['from ' + labelOf(a.profiles, b), String(n)]),
          ...effect.map(e => [e.label, voice(e.value), e.warn ? 'warning' : '']), ...cost()],
        verb: 'RETUNE ' + rows.length,
        sign: async () => {
          const report = await S.assign({ operator: op, target, rows: rows.map(r => ({ id: r.player_id, before: r.profile || r.behaviour || r.role })) }, () => {});
          const done = report.rows.filter(r => r.state === 'Confirmed').length, bad = report.rows.find(r => r.state !== 'Confirmed');
          if (bad) throw Error(done + ' of ' + report.rows.length + ' confirmed. ' + (bad.error || 'The rest were not attempted.'));
          if (!one) mem.sel.clear();
          return { message: done + ' RETUNED' };
        },
      }));
      async function preview() {
        const mine = ++turn;
        put(changes.lastChild, K.loading('READING WHAT CHANGES'));
        K.disable(go, true);
        try {
          const p = await S.preview(rows.map(r => r.player_id), target);
          if (!ctx.alive() || mine !== turn) return;
          effect = Array.isArray(p && p.effect) ? p.effect : [];
          put(changes.lastChild, ...(effect.length ? effect.map(e => wkv(K.up(e.label), voice(e.value), e.warn ? 'warning' : '')) : [K.empty('NOTHING ELSE CHANGES')]),
            K.kv('REPLICANTS', String(p && p.players != null ? p.players : rows.length)), ...cost().map(([k, v, t]) => K.kv(K.up(k), v, t)));
          K.disable(go, !op);
        } catch (e) { if (ctx.alive() && mine === turn) put(changes.lastChild, K.failed(e)); }
      }
      preview();
      return [top, K.grid('minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1.4fr)',
        K.sec(one ? named(rows[0].name || one, 20).textContent : rows.length + ' SELECTED', [...counts].map(([b, n]) => K.kv(labelOf(a.profiles, b), String(n))), one ? null : K.link('CHANGE SELECTION', '#armada/roster')),
        K.sec('BECOME', K.radios('ar-become', a.profiles.map(p => [p.id, labelOf(a.profiles, p.id)]), target, v => { target = v; preview(); })), changes),
      status, K.row(K.sp(), K.btn('CANCEL', 'secondary', back), go)];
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
    ctx.load(() => Promise.all([S.capacity(), operator(), S.orders().catch(() => null), S.armada().catch(() => null)]), ([c, op, st, arm]) => {
      if (!c || !c.config) throw Error('Replication readings unavailable.');
      const profiles = arm ? arm.profiles : [], order = st && Array.isArray(st.orders) ? st.orders.find(o => o.id === 'replicate') : null, e = c.energy;
      const room = Number.isFinite(c.room_now) ? c.room_now : null, status = K.col(), bound = boundWord(c), fits = e && e.supportable_more != null ? e.supportable_more : null;
      const q = quotas(c), inc = Array.isArray(c.incubating) ? c.incubating : [], g = gates(c), stopped = g.filter(x => x[2]), stops = k => g.some(x => x[0] === k && x[2]);
      const none = !(c.config.ceiling > 0), station = e && e.substation_id ? e.substation_id : '';
      /* What this drawing shows of the queue: the watch below reads the page again the moment it is no longer so. */
      const queued = Math.max(0, Number(c.queue) || 0), waiting = Math.max(0, queued - inc.length);
      seen.mark = [queued, c.replicants, inc.length].join('/'); seen.busy = queued > 0 || inc.length > 0;
      /* The limits, each once. POWER FOR is the entry station's figure (how many more connections it holds at the
         floor): it is named by its station, so it is never read as the player's own headroom on Energy (D8). */
      const stats = K.grid(4,
        K.stat('REPLICANTS', K.num(c.replicants), none ? 'NO CEILING' : 'OF ' + K.num(c.config.ceiling) + ' CEILING', stops('CEILING') ? 'warning' : ''),
        K.stat('THIS ROUND', room == null ? '—' : room + ' MORE', room == null ? '' : bound === 'THIS ROUND' ? 'ROUND LIMIT' : 'BOUND BY ' + (bound === 'POWER FOR' ? 'POWER' : bound), room ? 'primary' : 'warning'),
        K.stat('POWER FOR', fits == null ? '—' : K.num(fits) + ' MORE', station ? 'ON STATION ' + station : '', stops('POWER FOR') ? 'warning' : bound === 'POWER FOR' ? 'primary' : ''),
        K.stat('POWER EACH', e ? K.watts(e.connection_capacity_mw) : '—', e && e.min_share_mw != null ? 'FLOOR ' + K.watts(e.min_share_mw).textContent : ''));
      stats.dataset.limits = '1';
      const strip = g.filter(x => x[3] === 'strip');
      const state = K.sec(stopped.length ? 'NOT REPLICATING' : inc.length || Number(c.queue || 0) ? 'REPLICATING' : 'READY',
        K.grid(strip.length, ...strip.map(([k, v, stop]) => K.col(K.L(k, 'hint'), K.L(v, stop ? 'warning' : '')))));
      state.dataset.state = stopped.length ? 'stopped' : 'open';
      state.dataset.why = stopped.map(x => x[0]).join(',');
      state.lastChild.firstChild.classList.add('sx-kvs');
      const left = K.stack(
        K.sec('QUOTAS', q.length ? K.table([['BEHAVIOUR', 34], ['NOW', 24], ['SHARE', 16], ['QUOTA', 26]], q.map(x => [K.link(labelOf(profiles, x.id), '#armada/behaviours/' + encodeURIComponent(x.id), ''), K.num(x.n) + ' · ' + x.now + '%', shareWords(x), standing(x)])) : K.empty('NO BEHAVIOUR HAS A SHARE')));
      const right = K.sec('IN PROGRESS · ' + inc.length, inc.length ? inc.slice(0, 6).map(j => K.tight(named(j.name + ' · ' + labelOf(profiles, j.snapshot), 26), K.sp(), K.L(K.ago(j.started_ms), 'hint'))) : K.empty(waiting ? 'NOT STARTED YET' : 'NO ONE INCUBATING'),
        c.held && c.held.n ? K.kv('WAITING', c.held.n + ' · ' + K.up(c.held.reason === 'energy' ? 'power' : c.held.reason || '—'), 'warning') : null,
        e && e.after_queue_mw != null ? K.kv('EACH AFTER QUEUE', LN(K.watts(e.after_queue_mw), 'warning')) : null,
        K.kv('NEXT ROUND', c.next_round_ms == null ? '—' : K.span(c.next_round_ms / 1000)), K.kv('BORN · 24 H', String(c.births_24h == null ? '—' : c.births_24h)));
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
    ctx.load(() => Promise.all([S.capacity(), operator(), S.armada().catch(() => null)]), ([c, op, arm]) => {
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
        put(takes.lastChild, K.kv('MORE REPLICANTS', String(more), more ? 'primary' : ''), K.kv('POWER EACH', e ? power(e.connection_capacity_mw) : '—'), K.kv('FLOOR EACH', e ? power(e.min_share_mw) : '—'),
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
        K.sec('FILL WITH', q.length ? K.table([['BEHAVIOUR', 46], ['NOW', 24], ['SHARE', 30]], q.map(x => [labelOf(profiles, x.id), K.num(x.n), shareWords(x)])) : K.empty('NO BEHAVIOUR HAS A SHARE'), K.link('EDIT IN BEHAVIOURS', '#armada/behaviours')));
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
    ctx.load(() => S.armada(), a => {
      if (!a.profiles.length) return K.empty('NO BEHAVIOURS YET');
      const op = a.primary && a.primary.player_id, count = id => a.rows.filter(r => beh(r) === id).length;
      const p = a.profiles.find(x => x.id === want) || (want ? null : a.profiles[0]);
      const at = id => '#armada/behaviours/' + encodeURIComponent(id);
      const entry = x => {
        const r = K.bxrow(K.L(labelOf(a.profiles, x.id), x === p ? 'primary' : ''), K.sp(), K.L(K.num(count(x.id)), 'hint'));
        r.firstChild.title = labelOf(a.profiles, x.id);
        if (x === p) r.classList.add('sx-on');
        const link = K.el('a'); link.href = at(x.id); link.append(r);
        if (x === p) link.setAttribute('aria-current', 'page');
        return link;
      };
      const mine = a.profiles.filter(x => !x.builtin), given = a.profiles.filter(x => x.builtin);
      const list = K.col(mine.length ? [K.L('YOURS', 'hint'), mine.map(entry)] : null, given.length ? [K.L('BUILT-IN', 'hint'), given.map(entry)] : null);
      list.dataset.list = 'behaviours';
      const COLS = '168px minmax(0, 1fr)';
      if (!p) return K.grid(COLS, list, K.empty('NO SUCH BEHAVIOUR'));
      if (!p.document) return K.grid(COLS, list, K.alert('THIS BEHAVIOUR CANNOT BE READ IN FULL'));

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
        return out;
      }
      const wChanged = () => !copy && weight !== (Number(p.replication_weight) || 0);
      const changed = K.L('', 'warning');
      const save = K.btn('', 'primary', () => {
        const d = diff(), w = wChanged(), ids = a.profiles.map(x => x.id), newId = copy ? slugFor(name, ids) : '';
        if (copy && !newId) { put(status, K.alert('A NEW BEHAVIOUR NEEDS A NAME')); return; }
        if (edit && !copy && !name) { put(status, K.alert('A BEHAVIOUR NEEDS A NAME')); return; }
        if (edit && !draft.loadout.length) { put(status, K.alert('A BEHAVIOUR BUILDS AT LEAST ONE STRUCT')); return; }
        status.replaceChildren();
        ticket(ctx, {
          title: copy ? 'New behaviour' : 'Save behaviour',
          rows: [['behaviour', copy ? K.up(name) : labelOf(a.profiles, p.id)], copy ? ['copy of', labelOf(a.profiles, p.id)] : null, ['replicants', copy ? '0' : K.num(n)], ...d, ...(w ? [['REPLICATE WEIGHT', (Number(p.replication_weight) || 0) + ' → ' + weight]] : [])],
          verb: copy ? 'SAVE COPY' : 'SAVE TO ' + n,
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
            return { message: 'BEHAVIOUR SAVED' };
          },
        });
      });
      function mark() {
        const c = diff().length + (wChanged() ? 1 : 0);
        changed.textContent = c && !copy ? 'CHANGED · ' + c : '';
        save.textContent = copy ? 'SAVE AS NEW' : 'SAVE TO ' + n;
        K.disable(save, !op || (!copy && !c));
        /* A built-in has one thing to save, its replicate weight: the button is there once that has changed. */
        save.hidden = !edit && !c;
      }

      /* Heading: the behaviour by its name, what it is under it, and its acts on the same line. */
      const title = K.el('div', 'sui-text-display', copy ? 'NEW BEHAVIOUR' : labelOf(a.profiles, p.id));
      const kind = K.el('div', 'sui-text-display sui-text-accent', copy ? 'COPY OF ' + labelOf(a.profiles, p.id) : (p.builtin ? 'BUILT-IN' : 'YOURS') + ' · ' + K.num(n) + (n === 1 ? ' REPLICANT' : ' REPLICANTS'));
      const nameField = edit ? K.input(copy ? 'New behaviour name' : 'Behaviour name', 'NAME', copy ? '' : base, v => { name = v.trim(); mark(); }) : null;
      if (nameField) nameField.style.width = '150px';
      /* One of your own is copied from the list's NEW BEHAVIOUR; a built-in says here that a copy is how it is changed. */
      const acts = K.row(K.col(title, kind), K.sp(), changed, nameField,
        copy ? K.btn('CANCEL', 'secondary', at(p.id)) : p.builtin ? K.btn('COPY TO EDIT', 'secondary', at(p.id) + '/copy') : null,
        !copy && edit ? K.btn('REVERT', 'secondary', ctx.refresh) : null, save);
      acts.dataset.acts = 'behaviour';
      acts.classList.add('ar-beh-head');

      /* A reading and its value on one line, the reading never cut. */
      const read = (label, value, tone) => K.tight(whole(label, 'hint'), K.sp(), K.L(value, tone));
      /* A control under its reading: the columns are too narrow to hold the two side by side. */
      const field = (label, control) => { const c = K.col(K.L(label, 'hint'), control); c.classList.add('ar-beh-field'); return c; };
      const does = K.sec('DOES', edit
        ? CAPS.map(([k, label]) => K.chk(label, draft.capabilities[k] === true, on => { draft.capabilities[k] = on; mark(); }))
        : CAPS.map(([k, label]) => read(label, show(draft.capabilities[k] === true), draft.capabilities[k] === true ? 'primary' : 'hint')));
      /* A small count is set one at a time, on its own line (the same MORE and LESS a build has). */
      const guard = (k, label, aria) => {
        const line = K.col(), most = slots * 4;
        const paint = () => {
          const v = Number(draft.defence[k]) || 0;
          const act = (text, d, off) => { const x = K.link(text, () => { if (off) return; draft.defence[k] = v + d; paint(); mark(); }, off ? 'hint' : 'accent'); x.setAttribute('aria-label', (d > 0 ? 'One more, ' : 'One fewer, ') + aria); if (off) K.disable(x, true); return x; };
          put(line, K.tight(whole(label, 'hint'), K.sp(), K.L(String(v)), edit ? [act('MORE', 1, v >= most), act('LESS', -1, v <= 0)] : null));
        };
        paint();
        line.dataset.guard = k;
        return line;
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
          const head = K.col(K.L(label, 'hint'), K.tight(AMBITS.map(am => { const u = used(target, am), s = K.tight(K.sic(am), K.L(u + '/' + slots, u >= slots ? 'warning' : 'hint')); s.title = K.up(am) + ' · ' + u + ' OF ' + slots; s.classList.add('ar-beh-slot'); return s; })));
          head.dataset.slots = target;
          kids.push(head, rows.length ? rows.map(b => {
            const i = draft.loadout.indexOf(b), nm = K.structName(b.type_name);
            /* One more or one fewer of it; the last one taken away removes the build. */
            const act = (text, aria, fn, off) => { const x = K.link(text, () => { if (off) return; fn(); paintBuilds(); mark(); }, off ? 'hint' : 'accent'); x.setAttribute('aria-label', aria + ' ' + nm + ', ' + b.ambit); if (off) K.disable(x, true); return x; };
            const r = K.tight(K.sic(b.ambit), whole(nm), K.sp(), K.L('×' + b.want, edit ? '' : 'hint'), edit
              ? [act('MORE', 'One more', () => { b.want += 1; }, single(b.type_name) || used(b.target, b.ambit) >= slots),
                b.want > 1 ? act('LESS', 'One fewer', () => { b.want -= 1; }) : act('REMOVE', 'Remove', () => { draft.loadout.splice(i, 1); })]
              : null);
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
        const kids = [K.tight(toggle)];
        for (const [target, label] of TARGETS) {
          const types = catalog.filter(c => c.target === target).sort((x, y) => String(x.name).localeCompare(String(y.name)));
          if (!types.length) continue;
          kids.push(K.L(label, 'hint'), types.map(c => K.tight(whole(K.structName(c.name)), K.sp(), (c.ambits || []).map(am => {
            const have = draft.loadout.find(b => b.target === target && b.ambit === am && b.type_name === c.name);
            const full = used(target, am) >= slots || (c.one_per_player && draft.loadout.some(b => b.type_name === c.name));
            const x = K.el('a', 'ar-beh-add'); x.setAttribute('role', 'button'); x.setAttribute('aria-label', 'Add ' + K.structName(c.name) + ', ' + am); x.title = K.up(am);
            x.append(K.sic(am));
            if (full) K.disable(x, true);
            else { x.href = '#'; x.addEventListener('click', e => { e.preventDefault(); if (have) have.want += 1; else draft.loadout.push({ target, ambit: am, type_name: c.name, want: 1 }); paintBuilds(); mark(); }); }
            return x;
          }))));
        }
        put(addBox, kids);
      }
      const pv = p.preview || {}, verdict = String(pv.verdict || '');
      const blind = Array.isArray(pv.blind) ? pv.blind.filter(Boolean) : [];
      const ready = !copy && verdict && !/^unknown/i.test(verdict) ? read('READINESS', K.up(verdict.replace(/_/g, ' ')) + (blind.length ? ' · NO ANSWER IN ' + K.up(blind.join(', ')) : ''), /^ready$/i.test(verdict) ? 'primary' : 'warning') : null;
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
        vline = read('VARIATION' + word, String(t.temperature == null ? 0 : t.temperature));
        mline = read('MISTAKES', pct(t.mistake_rate) + '%');
        variance = K.sec('VARIANCE', K.col(vline, vbar, scale(tmax)), K.col(mline, mbar, scale(Math.round(mmax * 100))),
          read('PAUSE', K.num(t.hesitate_min_ms || 0) + '–' + K.num(t.hesitate_max_ms || 0) + ' MS'));
      }
      vline.dataset.reading = 'variation';
      /* The one thing of a built-in that is yours to set: how often Replicate picks it. */
      const replicate = copy ? null : K.sec('REPLICATE', field('WEIGHT', K.step(weight, 'Replicate weight', v => { weight = v; mark(); }, 0, 100)));
      mark();
      const fresh = K.btn('NEW BEHAVIOUR', 'secondary', at(p.id) + '/copy');
      fresh.style.alignSelf = 'stretch';
      if (!copy) list.append(fresh);
      const body = K.grid('minmax(0, 1fr) minmax(0, 1.5fr) minmax(0, 1fr)', K.stack(does, defence), builds, K.stack(variance, replicate));
      /* A new behaviour is written with the whole room: the list comes back with CANCEL or once it is saved. */
      return copy ? K.stack(acts, status, body) : K.grid(COLS, list, K.stack(acts, status, body));
    }, 'READING BEHAVIOURS');
  }

  /* ── Raids ────────────────────────────────────────────────────────────── */
  function raids(ctx) {
    const rest = ctx.rest, want = (rest[0] === 'planet' && PLANET.test(rest[1] || '')) ? { planet: rest[1] } : (rest[0] === 'fleet' && FLEET.test(rest[1] || '')) ? { fleet: rest[1] } : null;
    ctx.load(() => Promise.all([S.raids(), S.armada().catch(() => null), S.combatRelationships().catch(() => null), operator()]), ([d, arm, war, op]) => {
      if (!d || !Array.isArray(d.raids)) throw Error('Raids unavailable.');
      /* A side by its name: one of ours from the roster, anyone else from their card (M1); the id only when neither knows. */
      const mine = arm ? [arm.primary, ...arm.rows].filter(Boolean) : [], ours = id => mine.find(x => x.player_id === id);
      const nameOf = id => { const r = ours(id); if (r) return r.name || id; const n = known(id); return n ? n.name : id; };
      const tagOf = id => { const n = !ours(id) && known(id); return n && n.tag ? n.tag : ''; };
      /* The other side, named, with their guild's tag beside the name. */
      const rival = id => (id ? (tagOf(id) ? K.tight(who(id, nameOf(id)), K.L(tagOf(id), 'hint')) : who(id, nameOf(id))) : '—');
      /* Our side: the replicant (or you) that raided or was raided. */
      const own = id => { const r = ours(id); return r ? (r.role === 'primary' ? K.L('YOU') : K.link(cut(K.up(r.name || id), 18), '#armada/roster/' + id)) : '—'; };
      const live = d.raids.filter(r => !DONE.includes(r.status)), onUs = live.filter(r => r.our_side === 'defender' || r.our_side === 'both'), byUs = live.filter(r => r.our_side === 'attacker' || r.our_side === 'both');
      const exp = war && Array.isArray(war.expeditions) ? war.expeditions : [];
      const day = d.raids.filter(r => DONE.includes(r.status) && Date.now() - r.updated_ms < 864e5);
      /* The answer names the sides of its newest raids only. One it left unnamed counts here when it ended inside the day, since the tally cannot place it. */
      const unread = d.unidentified ? day.filter(r => !r.attacker && !r.defender).length : 0;
      const sided = s => r => r.our_side === s || r.our_side === 'both';
      const tally = { won: day.filter(sided('attacker')).filter(r => r.status === 'raidSuccessful'), lost: day.filter(sided('attacker')).filter(r => r.status === 'attackerDefeated'), taken: day.filter(sided('defender')).filter(r => r.status === 'raidSuccessful') };
      /* Our finished raids, newest first: each names who it was against and opens on the map. */
      const fin = d.raids.filter(r => DONE.includes(r.status) && r.our_side && r.our_side !== 'none').sort((x, y) => y.updated_ms - x.updated_ms);
      const attacking = r => r.our_side === 'attacker' || r.our_side === 'both';
      /* A raid on us that took nothing is DEFENDED (HELD is an Order's word); one that took ore is RAIDED. */
      const outcome = r => (attacking(r) ? result(r) : r.status === 'raidSuccessful' ? ['RAIDED', 'destructive'] : r.status === 'demilitarized' ? ['VOIDED', 'warning'] : ['DEFENDED', 'primary']);
      const other = r => (attacking(r) ? r.defender : r.attacker), ownSide = r => (attacking(r) ? r.attacker : r.defender);
      /* M-13: one line that says who raided whom and how it ended. */
      const ENDED = { raidSuccessful: 'RAIDER WON', attackerDefeated: 'RAIDER DEFEATED', attackerRetreated: 'RAIDER WITHDREW', demilitarized: 'VOIDED' };
      const headline = r => (r.attacker && r.defender ? K.up(Shell.named(nameOf(r.attacker), r.attacker)) + (DONE.includes(r.status) ? ' RAIDED ' : ' RAIDS ') + K.up(Shell.named(nameOf(r.defender), r.defender)) + (ENDED[r.status] ? ' · ' + ENDED[r.status] : '') : '');
      /* D3: what the finished list counts and how far back it reaches. The answer names the sides of the galaxy's
         newest raids only, so ours are found among those: that many, back to the oldest of them. */
      const read = d.raids.filter(r => r.attacker || r.defender), oldest = read.reduce((m, r) => (Number.isFinite(r.updated_ms) && r.updated_ms > 0 && r.updated_ms < m ? r.updated_ms : m), Infinity);
      const scope = 'YOU AND YOUR REPLICANTS · AMONG THE GALAXY\'S NEWEST ' + K.num(read.length) + ' RAIDS' + (Number.isFinite(oldest) ? ' · SINCE ' + stamp(oldest).split(' ').slice(0, 2).join(' ') : '');
      let sel = want ? (want.planet ? live.find(r => r.planet_id === want.planet) || fin.find(r => r.planet_id === want.planet) || { planet_id: want.planet, loose: true } : live.find(r => r.fleet_id === want.fleet) || { fleet_id: want.fleet, loose: true }) : onUs[0] || byUs[0] || null;
      const box = K.stack(), side = K.stack();
      let fpage = 0;
      const stateOf = r => (r.stale ? K.B('STALE', 'warning') : K.B(K.up(r.status), r.our_side === 'defender' ? 'destructive' : 'solid'));
      function table(rows, cols, cells, doors) {
        return K.table(cols, rows.map(cells), { on: rows.indexOf(sel), onRow: i => { sel = rows[i]; paint(); }, doors: (r, i) => (doors === false ? (other(rows[i]) ? K.personDoors(other(rows[i]), rows[i].planet_id, nameOf(other(rows[i]))) : K.planetDoor(rows[i].planet_id)) : [K.planetDoor(rows[i].planet_id), door(rows[i].planet_id || rows[i].fleet_id)]) });
      }
      function paintSide() {
        if (!sel) { side.replaceChildren(); return; }
        const title = sel.planet_id ? K.up(K.placeText(sel.planet_id, null, true)) : sel.fleet_id, body = K.col(K.loading('READING THE PLANET')), status = K.col(), card = K.sec(title, body), turn = sel, over = DONE.includes(sel.status);
        const watch = K.btn(over ? 'OPEN THE MAP' : 'WATCH ON THE MAP', 'primary', () => openMap(ctx, sel.planet_id || sel.fleet_id));
        watch.style.alignSelf = 'stretch';
        /* A finished raid carries its own record over the planet's reading: how it ended, against whom, what was taken. */
        const line = headline(sel), said = line ? whole(line, attacking(sel) ? 'primary' : sel.our_side === 'defender' ? 'destructive' : '') : null;
        if (said) said.dataset.headline = '1';
        const record = over ? [said, K.kv('RESULT', ...outcome(sel)), ours(ownSide(sel)) ? K.kv(attacking(sel) ? 'RAIDER' : 'RAIDED', own(ownSide(sel))) : null, other(sel) ? K.kv(attacking(sel) ? 'AGAINST' : 'BY', rival(other(sel))) : null,
          K.kv('ORE TAKEN', K.num(sel.seized_ore)), K.kv('ENDED', stamp(sel.updated_ms))] : [said];
        put(side, card, status);
        (sel.planet_id ? S.raidState(sel.planet_id) : S.fleetState(sel.fleet_id)).then(v => {
          if (!ctx.alive() || turn !== sel) return;
          const s = v && v.snapshot;
          if (!s) { put(body, ...record, whole(K.up((v && v.reason) || 'NO READING'), 'hint'), watch, over ? K.tight(K.sp(), K.link('HISTORY', '#lab/history')) : null); return; }
          const structs = Array.isArray(s.structs) ? s.structs : [], def = structs.filter(x => x.side === 'defender' && !x.destroyed), att = structs.filter(x => x.side === 'attacker' && !x.destroyed);
          put(body, ...record, K.kv('PLANET', mapLink(ctx, s.planet_id, true)), K.kv('OWNER', s.owner ? who(s.owner, s.owner_name || nameOf(s.owner)) : '—'), !over && sel.attacker ? K.kv('BY', ours(sel.attacker) ? own(sel.attacker) : rival(sel.attacker)) : null,
            over ? null : K.kv('STATE', K.up(s.raid_status || sel.status || '—')), K.kv('SHIELD', K.num(s.planetary_shield)), K.kv(over ? 'ORE NOW' : 'ORE', K.num(s.stored_ore)), K.kv('DEFENDERS', String(def.length)), att.length ? K.kv('ATTACKERS', String(att.length), 'destructive') : null, watch,
            over ? K.tight(K.sp(), K.link('HISTORY', '#lab/history')) : null);
          if (!over && sel.fleet_id && sel.planet_id && attacking(sel)) {
            const off = K.btn('CALL OFF', 'secondary', () => callOff(ctx, sel, op, status));
            off.style.alignSelf = 'stretch';
            body.append(K.disable(off, !op));
          }
        }).catch(e => { if (ctx.alive() && turn === sel) put(body, ...record, K.failed(e), watch); });
      }
      function paint() {
        /* Nothing live is one line, not two empty boxes. */
        const quiet = !onUs.length && !byUs.length;
        const fview = fin.slice(fpage * 6, fpage * 6 + 6);
        const left = K.stack(
          quiet ? K.tight(K.L('NO ONE IS RAIDING US · NO RAID OUT', 'hint'), K.sp(), K.link('TARGETS', '#armada/orders/targets')) : null,
          quiet ? null : K.sec('ON US · ' + onUs.length, onUs.length ? table(onUs, [['PLANET', 22], ['RAIDER', 26], ['SHIELD', 14], ['SINCE', 14], ['STATE', 24]], r => [mapLink(ctx, r.planet_id), rival(r.attacker),
            r.shield ? K.L(K.num(r.shield.planetary_shield), r.shield.defenses_secure === false ? 'warning' : '') : '—', K.L(K.ago(r.updated_ms), 'destructive'), stateOf(r)]) : K.empty('NO ONE IS RAIDING US')),
          quiet ? null : K.sec('BY US · ' + byUs.length, byUs.length ? table(byUs, [['TARGET', 22], ['FLEET', 26], ['PROOF', 14], ['SINCE', 14], ['STATE', 24]], r => {
            const x = exp.find(e => e.fleet_id === r.fleet_id);
            return [mapLink(ctx, r.planet_id), r.attacker ? K.link(cut(K.up(nameOf(r.attacker)), 22), '#armada/roster/' + r.attacker) : mapLink(ctx, r.fleet_id), x ? (x.hashing ? 'WORKING' : x.returning ? 'DONE' : 'WAITING') : '—', K.ago(r.updated_ms),
              x && x.returning ? K.B('RETURNING', 'warning') : stateOf(r)];
          }) : K.tight(K.L('NO RAID OUT', 'hint'), K.sp(), K.link('TARGETS', '#armada/orders/targets'))),
          K.sec('24 HOURS · YOU AND YOUR REPLICANTS', K.grid(4, K.col(K.L('WON', 'hint'), K.L(String(tally.won.length), 'primary')), K.col(K.L('LOST', 'hint'), K.L(String(tally.lost.length), tally.lost.length ? 'destructive' : '')),
            K.col(K.L('ORE TAKEN', 'hint'), K.L(K.num(tally.won.reduce((n, r) => n + (r.seized_ore || 0), 0)))), K.col(K.L('ORE LOST', 'hint'), K.L(K.num(tally.taken.reduce((n, r) => n + (r.seized_ore || 0), 0))))),
            unread ? K.tight(K.L(unread + ' NOT READ', 'warning'), K.sp(), K.link('HISTORY', '#lab/history')) : null),
          fin.length ? K.sec('FINISHED · ' + fin.length, K.L(scope, 'hint'), table(fview, [['ENDED', 16], ['RESULT', 14], ['PLANET', 13], ['OURS', 19], ['AGAINST', 25], ['ORE TAKEN', 13]], r => [K.L(stamp(r.updated_ms), Date.now() - r.updated_ms < 864e5 ? '' : 'hint'), K.B(outcome(r)[0], { primary: 'solid', '': 'default' }[outcome(r)[1]] || outcome(r)[1]), mapLink(ctx, r.planet_id),
            own(ownSide(r)), rival(other(r)), K.num(r.seized_ore)], false), fin.length > 6 ? pager(fpage, 6, fin.length, p => { fpage = p; paint(); }) : null) : null);
        put(box, sel ? K.grid('minmax(0, 1fr) 216px', left, side) : left);
        paintSide();
        /* The names of everyone on the screen: the live raids' sides and this page's opponents. */
        learn(ctx, [...onUs, ...byUs, ...fview, ...(sel && !sel.loose ? [sel] : [])].flatMap(r => [r.attacker, r.defender]).filter(id => id && !ours(id)), paint);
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
    if (ctx.sub === 'orders') {
      if (rest[0] === 'raid' && PLANET.test(rest[1] || '')) { mem.targets.filter = 'all'; mem.targets.chosen = true; return targets(ctx, { planet: rest[1], raider: PLAYER.test(rest[2] || '') ? rest[2] : '' }); }
      if (!rest[0]) return ordersMain(ctx);
      if (rest[0] === 'revisions') return revisions(ctx, rest[1]);
      if (rest[0] === 'standdown') return standDown(ctx);
      if (rest[0] === 'targets') return targets(ctx, null);
      if (rest[0] === 'doctrine') return doctrine(ctx, rest[1] === 'versions');
      return orderOpened(ctx, rest[0]);
    }
    if (ctx.sub === 'roster') {
      if (rest[0] === 'retune') return retune(ctx, PLAYER.test(rest[1] || '') ? rest[1] : null);
      if (PLAYER.test(rest[0] || '') && !rest[1]) return replicant(ctx, rest[0]);
      if (rest[0] === 'trace' && PLAYER.test(rest[1] || '')) return replicant(ctx, rest[1]);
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
  window.ConsoleArmada = { orderState, orderTally, orderWords, behaviourOf: r => beh(r), behaviourLabel: (profiles, id) => labelOf(profiles || [], id) };
  Shell.register('armada', { about: 'Orders, roster, replicate, behaviours, raids', subs: SUBS, owns: part => OWNS[part] || null, render });
})();
