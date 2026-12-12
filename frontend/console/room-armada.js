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
  const mem = { picked: null, sel: new Set(), roster: { q: '', group: '', page: 0, sort: '', desc: false, size: 0 }, targets: { filter: 'picked', page: 0 }, revs: 'all' };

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
    return (String(s == null ? '' : s).replace(/^·\s*/, '')
      .replace(/\bmin_score\b/gi, 'minimum score').replace(/\bmin_ore\b/gi, 'minimum ore')
      .replace(/\b[a-z]+(?:_[a-z]+)+\b/g, m => m.replace(/_/g, ' '))
      .replace(/\bbait\b/gi, 'decoy').replace(/\((s)\)/g, '$1')
      .replace(/(^|[\s(])['"]([^'"]+)['"](?=[\s,.)]|$)/g, '$1$2')
      .replace(/\s*→\s*/g, ' to ').replace(/\s+—\s+/g, ' · '));
  }
  /* A sentence to read (a reason, what an act did, what a revision changed): the reading face, in its own case (L-05). */
  const read = (text, t) => K.P(plain(text == null || text === '' ? '—' : text), t);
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
  function mapLink(ctx, id) {
    if (!id) return '—';
    const a = K.link(id, () => openMap(ctx, id));
    a.setAttribute('aria-label', 'Map of ' + id);
    return a;
  }
  function who(id, name) {
    /* Another player's name gives way to their id while names are hidden (M-22). */
    const shown = Shell.named(name, id);
    const a = K.link(cut(K.up(shown), 22), () => Shell.dossier(id));
    a.setAttribute('aria-label', 'Dossier of ' + shown);
    return a;
  }
  const door = (id, name) => K.door('', null, () => Shell.talk(id), 'Messages · ' + (name || id));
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

  /* ── Orders ───────────────────────────────────────────────────────────── */
  const ROOMS = [['industry', 'INDUSTRY'], ['military', 'MILITARY'], ['system', 'SYSTEM']];
  /* A block that clears by itself (the loop says it is waiting for something that is on its way) is a wait. */
  const selfClears = o => o.state === 'blocked' && /\bwaiting for\b/i.test(o.blocked_detail || '');
  /* ONE state word per Order: its row, its card and its opened screen all read this. */
  function orderState(o) {
    if (o.state === 'blocked') return selfClears(o) ? ['WAITING', 'default'] : ['BLOCKED', 'destructive'];
    if (o.state === 'holding') return o.hold ? ['HOLDING', 'warning'] : ['OFF', 'warning'];
    return ['RUNNING', 'default'];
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
          const n = s => rows.filter(o => o.state === s).length;
          const count = [n('running'), n('holding'), n('blocked')].filter((c, i) => c || !i).join(' · ');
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
      if (o.id === 'sweep') top.append(K.disable(K.btn('SWEEP NOW', 'primary', () => sweepNow(ctx, op, status)), !op));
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
      else put(lb, K.kv('PLANET', mapLink(ctx, done.planet_id)), done.defender ? K.kv('AGAINST', who(done.defender)) : null, K.kv('RESULT', ...result(done)), K.kv('ORE', K.num(done.seized_ore)), K.kv('WHEN', when(done.updated_ms)),
        K.tight(K.sp(), K.link('RAIDS', '#armada/raids/planet/' + done.planet_id)));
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
        const table = K.table([['WHEN', 20], ['ORDER', 22], ['CHANGE', 42], ['BY', 16]], view.map(r => [when(r.at_ms), K.up(r.order || r.order_id), K.P(r.words || '—'), K.up(r.actor)]), { on, onRow: i => { on = i; paint(); } });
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

  /* Raid targets: Raid's own scan, best first. A raid goes out through the ticket. */
  function targets(ctx, want) {
    const T = mem.targets;
    ctx.load(() => Promise.all([S.warTargets(T.filter, T.page, 10), S.armada().catch(() => null), operator(), S.warTargets('picked', 0, 1, 'net').catch(() => null)]), ([t, arm, op, top1]) => {
      if (!t || !Array.isArray(t.rows)) throw Error('Targets unavailable.');
      const box = K.stack(), status = K.col(), c = t.counts || {};
      const leads = arm ? [arm.primary, ...arm.rows].filter(r => r && PLAYER.test(r.player_id)) : [];
      const best = leads.find(r => beh(r) === 'raider' && r.planet_id && !r.err) || leads[0];
      const pick = top1 && Array.isArray(top1.rows) ? top1.rows.find(r => r.gate && r.gate.picked) || null : null;
      if (want && !t.rows.some(r => r.planet === want.planet)) t.rows.unshift({ planet: want.planet, player: '', name: '', loose: true });
      let on = Math.max(0, t.rows.findIndex(r => want && r.planet === want.planet));
      let lead = (want && want.raider) || (best ? best.name || best.player_id : '');
      const turn = (filter, page) => { T.filter = filter; T.page = page; ctx.refresh(); };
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
          await ticket(ctx, {
            title: 'Raid ' + row.planet,
            rows: [['target', row.planet], ['lead', who.name || who.player_id], ['fleet', pv.fleet || '—'], row.stored_ore != null ? ['ore there', K.num(row.stored_ore)] : null,
              row.net_alpha != null ? ['net', K.alpha(row.net_alpha, 'primary')] : null, ...pv.effect.map(e => [e.label, String(e.value), e.warn ? 'warning' : '']), ['signs', pv.signs_words || '—']],
            verb: 'RAID ' + row.planet,
            sign: async () => {
              const r = await S.submitRaid({ planet: row.planet, raider: who.player_id, operator: op, preview: pv }, ctx.alive);
              if (!r || r.ok !== true) throw Error((r && r.refusal && r.refusal.words) || 'Raid outcome unavailable. Check Raids before trying again.');
              return { message: (r.result && r.result.words) || 'RAID SENT' };
            },
          });
        } catch (e) { if (ctx.alive()) put(status, K.failed(e)); }
      }
      /* Why a row is not picked, in the scan's own words (never a bare SKIP). */
      const stateOf = r => (r.loose ? K.B('NOT SCANNED', 'warning') : r.gate && r.gate.picked ? K.B(r.patrol ? 'HUNT' : 'PICKED', 'solid') : K.L(voice((r.gate && r.gate.blocked_by) || 'not picked'), 'warning'));
      function paint() {
        const top = head('ORDERS', '#armada/orders/raid', 'TARGETS', K.sp(), chip('PICKED ' + (c.picked == null ? '' : c.picked), T.filter === 'picked', () => turn('picked', 0)),
          chip('OPEN ' + (c.window_open == null ? '' : c.window_open), T.filter === 'open', () => turn('open', 0)), chip('ALL ' + (c.raidable == null ? '' : c.raidable), T.filter === 'all', () => turn('all', 0)));
        /* The gates every row was scored against: the state behind a scan with nothing picked. */
        const gates = K.tight(K.L('MINIMUM SCORE ' + (t.min_score == null ? '—' : K.num(t.min_score)), c.picked === 0 ? 'warning' : 'hint'), K.L('MINIMUM ORE ' + (t.min_ore == null ? '—' : K.num(t.min_ore)), 'hint'),
          t.scanned_at_ms ? K.L('SCANNED ' + K.ago(t.scanned_at_ms) + ' AGO', 'hint') : null, K.sp(), K.link('DOCTRINE', '#armada/orders/doctrine'));
        if (!t.rows.length) { put(box, top, gates, whole(K.up((t.gaps && t.gaps[0] && t.gaps[0].why) || 'NO TARGETS'), 'hint'), status); return; }
        const sel = t.rows[on] || t.rows[0], net = t.rows.some(r => r.net_alpha != null);
        const cols = [['PLANET', 12], ['OWNER', 20], ['GUILD', 8], ['ORE', 8], ['SCORE', 8], ...(net ? [['NET', 9]] : []), ['SHIELD', 8], ['WINDOW', 12], ['REACH', 9], ['STATE', 15]];
        const table = K.table(cols, t.rows.map(r => [
          mapLink(ctx, r.planet), r.player ? who(r.player, r.name) : '—', r.guild ? K.link(r.guild, () => Shell.dossier(r.guild)) : '—', K.num(r.stored_ore), r.score == null ? '—' : K.num(r.score),
          ...(net ? [r.net_alpha == null ? '—' : K.alpha(r.net_alpha)] : []), K.num(r.shield),
          K.B(r.window && r.window.open ? 'OPEN' : K.up(String((r.window && r.window.kind) || 'SHUT').replace(/_/g, ' ')), r.window && r.window.open ? 'warning' : 'default'),
          r.reach && r.reach.raiders != null ? K.L(r.reach.raiders + ' OF ' + r.reach.of, r.reach.raiders ? '' : 'destructive') : '—', stateOf(r)]),
          { on, onRow: i => { on = i; paint(); }, doors: (r, i) => (t.rows[i].player ? K.personDoors(t.rows[i].player, t.rows[i].planet, t.rows[i].name) : [K.planetDoor(t.rows[i].planet), door(t.rows[i].planet)]) });
        const field = K.input('Lead replicant', 'LEAD', lead, v => { lead = v; });
        field.style.width = '130px';
        const why = (sel.gate && sel.gate.blocked_by) || (sel.window && sel.window.words) || '';
        put(box, top, gates, table, pager(t.page, t.page_size || 10, t.total == null ? t.rows.length : t.total, p => turn(T.filter, p)), status,
          K.row(why ? read(why, sel.gate && sel.gate.blocked_by ? 'warning' : 'hint') : null, K.sp(), field,
            K.disable(K.btn(pick ? 'RAID BEST · ' + pick.planet : 'RAID BEST · NONE PICKED', 'secondary', () => raid(pick)), !op || !pick),
            K.disable(K.btn('RAID ' + sel.planet, 'primary', () => raid(sel)), !op)));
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
        let rows = a.rows.filter(r => (R.group === ':trouble' ? bad(r) > 0 : !R.group || beh(r) === R.group) && (!q || [r.name, r.player_id, r.planet_id, r.chain_name].some(v => String(v || '').toLowerCase().includes(q))));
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
        const cols = COLS.filter(c => !GIVE.slice(0, gone).includes(c[2])), keys = cols.map(c => c[2]), only = cells => keys.map(k => cells[k]);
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
            const hp = K.el('div', 'ar-hp');
            if (t.destroyed > 0) hp.append(K.L(t.destroyed + ' LOST', 'destructive'));
            else if (t.hp_max > 0) hp.append(K.bar((t.hp / t.hp_max) * 100, 'struct-health-bar-health'));
            hp.title = t.hp_max > 0 ? t.hp + ' OF ' + t.hp_max + (t.damaged ? ' · ' + t.damaged + ' DAMAGED' : '') : '';
            structs = K.tight(K.L(String(t.structs)), t.structs ? hp : null);
          }
          return only({ name: cell, behaviour: named(labelOf(a.profiles, beh(r)), 12), planet: mapLink(ctx, r.planet_id), alpha: r.err ? '—' : alpha(r.alpha_ualpha), ore: r.err ? '—' : K.num(r.ore), health: structs,
            power: r.err ? '—' : K.watts(draw(r)), charge: K.bat(level(r.charge)), state: K.B(word, mod) });
        }), { onRow: i => ctx.go('#armada/roster/' + view[i].player_id), doors: (r, i) => K.personDoors(view[i].player_id, view[i].planet_id, view[i].name) }) : K.empty('NO REPLICANT MATCHES');
        if (view.length) {
          table.classList.add('ar-roster');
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
          put(foot, line);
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
          if (view.length && table.scrollWidth > table.clientWidth + 1 && gone < GIVE.length) { passes++; gone++; paint(); }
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

  /* Where a replicant's power comes from. One that holds no capacity of its own draws on its station's share. */
  function powerRows(ctx, r, into) {
    const cap = Number(r.capacity || 0);
    if (r.err) { put(into, K.kv('DRAW', '—')); return; }
    put(into, K.kv('DRAW', power(draw(r))), cap > 0 ? K.kv('OF', power(cap)) : K.kv('STATION', K.loading()));
    if (cap > 0) return;
    Promise.allSettled([S.playerDetail(r.player_id), S.capacity()]).then(rs => {
      if (!ctx.alive()) return;
      const [d, c] = rs.map(val), station = d && d.entity && d.entity.Player && d.entity.Player.substationId, e = c && c.energy;
      const share = station && e && e.substation_id === station && Number.isFinite(e.connection_capacity_mw) ? e.connection_capacity_mw : null;
      put(into, K.kv('DRAW', power(draw(r)), share != null && draw(r) > share ? 'warning' : ''), K.kv('STATION', station ? K.link(station, '#energy/grid/' + station) : '—'), K.kv('SHARE', share == null ? '—' : power(share)));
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
        K.sec('NOW', K.kv('PLANET', mapLink(ctx, r.planet_id)), K.kv('FLEET', mapLink(ctx, r.fleet_id)), pw, charge,
          K.kv('ALPHA', r.err ? '—' : alpha(r.alpha_ualpha)), K.kv('ORE', r.err ? '—' : K.num(r.ore)), K.kv('READ', r.fetched_at_ms ? K.ago(r.fetched_at_ms) + ' AGO' : '—')),
        K.sec('DO', K.link('SET BEHAVIOUR', '#armada/roster/retune/' + r.player_id), K.link('RECALL FLEET', () => recall(ctx, r, status)), !r.planet_id && !r.err && beh(r) !== 'founder' ? K.link('EXPLORE', () => explore(ctx, r)) : null, K.link('DOSSIER', () => Shell.dossier(r.player_id)),
          r.planet_id ? K.link('OPEN THE MAP', () => openMap(ctx, r.planet_id)) : null));
      const right = K.stack(status);
      if (r.err) right.append(wrapAlert('NOT READ · ' + K.up(r.err)));
      else if (!r.planet_id && beh(r) !== 'founder') right.append(K.alert('NO PLANET · CANNOT WORK', 'warning'));
      const hulls = K.col(K.loading('READING STRUCTS')), acts = K.sec('LAST ACTS', K.loading());
      right.append(hulls, acts);
      S.hullReadiness([r.player_id], 'all', 0).then(h => {
        if (!ctx.alive()) return;
        if (!h || !Array.isArray(h.rows)) throw Error('Structs unavailable.');
        if (!h.rows.length) { put(hulls, K.empty('NO STRUCTS')); return; }
        put(hulls, K.table([['STRUCT', 40], ['AMBIT', 16], ['HEALTH', 18], ['STATE', 26]], h.rows.slice(0, 10).map(s => {
          const hp = K.el('div', 'ar-hp');
          if (s.hp_observed === false || !s.hp_max) hp.append(K.L('—', 'hint')); else { hp.append(K.bar((s.hp / s.hp_max) * 100, 'struct-health-bar-health')); hp.title = s.hp + ' OF ' + s.hp_max; }
          return [s.type_name || s.type ? K.structName(s.type_name || s.type) : K.up(s.id), K.tight(K.sic(s.ambit), K.L(K.up(s.ambit))), hp, K.B(K.up(s.state || '—'), s.state === 'destroyed' ? 'destructive' : s.state === 'online' ? 'default' : 'warning')];
        })), h.total > 10 ? K.tight(K.L('1–10 OF ' + h.total, 'hint')) : null);
      }).catch(e => { if (ctx.alive()) put(hulls, K.failed(e)); });
      S.activity(r.player_id).then(f => {
        if (!ctx.alive()) return;
        if (!f || !Array.isArray(f.lines) || f.error) throw Error((f && f.error) || 'Activity unavailable.');
        const body = acts.lastChild;
        /* In this window's voice: capitals, the callsign for the id, the time first. */
        const mine = new RegExp('(^|[^\\d-])' + r.player_id + '(?!\\d)', 'g'), said = l => voice(String(l.words || '').replace(mine, (m, pre) => pre + name));
        if (!f.lines.length) put(body, K.empty('NO ACTS YET'));
        else put(body, K.table([['WHEN', 22], ['ACT', 78]], f.lines.slice(0, 5).map(l => [when(l.t_ms), K.P(said(l), l.severity === 'important' ? 'warning' : '')])));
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
  /* Whether births can happen now, gate by gate: by itself, the queue, the ceiling, power, hashing. A gate that stops them is toned. */
  function gates(c) {
    const cfg = c.config || {}, e = c.energy, h = c.hashing, queue = Number(c.queue || 0), reps = Number(c.replicants || 0);
    const out = [
      ['BY ITSELF', cfg.enabled ? 'ON' : 'OFF', !cfg.enabled && !queue],
      ['QUEUED', c.queue == null ? '—' : String(queue), !cfg.enabled && !queue],
      ['CEILING', cfg.ceiling > 0 ? K.num(reps) + ' OF ' + K.num(cfg.ceiling) : 'NONE', cfg.ceiling > 0 && reps >= cfg.ceiling],
      ['POWER FOR', e && e.supportable_more != null ? K.num(e.supportable_more) + ' MORE' : '—', (e && e.supportable_more === 0) || (c.room_now === 0 && (c.room_reason === 'energy' || c.room_reason === 'chain'))],
      ['HASHING', h ? (h.saturated ? 'FULL' : (h.running || 0) + ' OF ' + (h.max_concurrent == null ? '—' : h.max_concurrent) + ' BUSY') : '—', !!(h && h.saturated) || (c.room_now === 0 && c.room_reason === 'hashing')],
    ];
    if (c.order_held) out.unshift(['ORDER', 'HELD', true]);
    if (c.room_now === 0 && c.room_reason === 'bridge') out.push(['SIGNER', 'DOWN', true]);
    return out;
  }
  function replicate(ctx) {
    ctx.load(() => Promise.all([S.capacity(), operator(), S.orders().catch(() => null), S.armada().catch(() => null)]), ([c, op, st, arm]) => {
      if (!c || !c.config) throw Error('Replication readings unavailable.');
      const profiles = arm ? arm.profiles : [], order = st && Array.isArray(st.orders) ? st.orders.find(o => o.id === 'replicate') : null, e = c.energy;
      const room = Number.isFinite(c.room_now) ? c.room_now : null, status = K.col(), bound = boundWord(c), fits = e && e.supportable_more != null ? e.supportable_more : null;
      /* Two limits; the one that binds this round is lit, and is the one the button carries. */
      const stats = K.grid(4, K.stat('REPLICANTS', K.num(c.replicants)), K.stat('CEILING', c.config.ceiling ? K.num(c.config.ceiling) : 'NONE'),
        K.stat('THIS ROUND', room == null ? '—' : room + ' MORE', room == null ? '' : bound === 'THIS ROUND' ? 'ROUND LIMIT' : 'BOUND BY ' + (bound === 'POWER FOR' ? 'POWER' : bound), room ? 'primary' : 'warning'), K.stat('POWER EACH', e ? K.watts(e.connection_capacity_mw) : '—'));
      const q = quotas(c), inc = Array.isArray(c.incubating) ? c.incubating : [], g = gates(c), stopped = g.filter(x => x[2]);
      const state = K.sec(stopped.length ? 'NOT REPLICATING' : inc.length || Number(c.queue || 0) ? 'REPLICATING' : 'READY',
        K.grid(g.length, ...g.map(([k, v, stop]) => K.col(K.L(k, 'hint'), K.L(v, stop ? 'warning' : '')))));
      state.dataset.state = stopped.length ? 'stopped' : 'open';
      state.lastChild.firstChild.classList.add('sx-kvs');
      const left = K.stack(
        K.sec('QUOTAS', q.length ? K.table([['BEHAVIOUR', 34], ['NOW', 24], ['SHARE', 16], ['QUOTA', 26]], q.map(x => [K.link(labelOf(profiles, x.id), '#armada/behaviours/' + encodeURIComponent(x.id), ''), K.num(x.n) + ' · ' + x.now + '%', shareWords(x), standing(x)])) : K.empty('NO BEHAVIOUR HAS A SHARE')),
        e ? K.sec('POWER', K.grid(4, K.col(K.L('EACH NOW', 'hint'), power(e.connection_capacity_mw)), K.col(K.L('AFTER QUEUE', 'hint'), e.after_queue_mw == null ? K.L('—') : LN(K.watts(e.after_queue_mw), 'warning')),
          K.col(K.L('FLOOR', 'hint'), power(e.min_share_mw)), K.col(K.L('POWER FOR', 'hint'), K.L(fits == null ? '—' : K.num(fits) + ' MORE', bound === 'POWER FOR' ? 'primary' : '')))) : null);
      const right = K.sec('IN PROGRESS · ' + inc.length, inc.length ? inc.slice(0, 6).map(j => K.tight(named(j.name + ' · ' + labelOf(profiles, j.snapshot), 26), K.sp(), K.L(K.ago(j.started_ms), 'hint'))) : K.empty('NO ONE INCUBATING'),
        K.kv('QUEUED', String(c.queue == null ? '—' : c.queue)), c.held && c.held.n ? K.kv('WAITING', c.held.n + ' · ' + K.up(c.held.reason === 'energy' ? 'power' : c.held.reason || '—'), 'warning') : null,
        K.kv('NEXT ROUND', c.next_round_ms == null ? '—' : K.span(c.next_round_ms / 1000)), K.kv('BORN · 24 H', String(c.births_24h == null ? '—' : c.births_24h)), K.kv('BY ITSELF', c.config.enabled ? 'ON' : 'OFF', c.config.enabled ? 'primary' : ''));
      let count = Math.max(1, Math.min(50, room || 1));
      const words = () => 'REPLICATE ' + count + (room == null ? '' : ' · ' + bound + ' ' + K.num(room));
      const step = K.step(count, 'How many to replicate', v => { count = v; go.textContent = words(); }, 1, 50);
      const go = K.btn(words(), 'primary', () => ticket(ctx, {
        title: 'Replicate', rows: [['births', String(count), 'primary'], [bound, room == null ? '—' : String(room), room != null && count > room ? 'warning' : ''], ['queued', String(c.queue || 0)], ['power each', e ? power(e.connection_capacity_mw) : '—'],
          ['each after queue', e && e.after_queue_mw != null ? power(e.after_queue_mw) : '—'], ['power for', fits == null ? '—' : K.num(fits) + ' MORE', fits != null && count > fits ? 'warning' : ''], ['alpha', '—']],
        verb: 'REPLICATE ' + count,
        sign: async () => { const r = await S.queueBirths({ request_id: uuid(), operator: op, count, dry_run: c.config.dry_run === true }); if (!r || !r.accepted) throw Error('Replication acknowledgement unavailable.'); return { message: r.accepted.count + ' QUEUED' }; },
      }));
      go.dataset.act = 'replicate';
      const held = c.order_held === true;
      return [stats, held ? K.alert('REPLICATE IS HELD', 'warning', 'info') : null, state, K.grid('minmax(0, 1fr) 236px', left, right), status,
        K.row(K.sp(), K.btn('RAISE CEILING', 'secondary', '#armada/replicate/ceiling'), order ? holdButton(ctx, op, order, true) : null, step, K.disable(go, !op || held))];
    }, 'READING REPLICATION');
    const ev = window.__TAURI__ && window.__TAURI__.event;
    if (S.watchReplication && ev && ev.listen) {
      let stop = null, gone = false, last = null;
      Promise.resolve(S.watchReplication(v => {
        const mark = v && [v.queue, v.replicants, (v.incubating || []).length].join('/');
        if (last !== null && mark !== last && ctx.alive() && !document.querySelector('.sx-float')) ctx.refresh();
        last = mark;
      })).then(f => { if (typeof f !== 'function') return; if (gone) f(); else stop = f; }, () => {});
      ctx.cleanup(() => { gone = true; if (stop) stop(); });
    }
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
      return [head('REPLICATE', '#armada/replicate', 'RAISE CEILING'), K.grid(2, left, K.stack(takes, warn)), K.row(K.sp(), K.btn('CANCEL', 'secondary', '#armada/replicate'), go)];
    }, 'READING REPLICATION');
  }

  /* ── Behaviours ───────────────────────────────────────────────────────── */
  const CAPS = [['raids', 'RAID'], ['refines', 'REFINE'], ['sweeps_alpha', 'SWEEP'], ['auto_defends', 'DEFEND'], ['explore_when_drained_only', 'EXPLORE WHEN DRAINED']];
  function behaviours(ctx, want, copy) {
    ctx.load(() => S.armada(), a => {
      if (!a.profiles.length) return K.empty('NO BEHAVIOURS YET');
      const op = a.primary && a.primary.player_id, count = id => a.rows.filter(r => beh(r) === id).length;
      const p = a.profiles.find(x => x.id === want) || (want ? null : a.profiles[0]);
      const list = K.col(K.L('PROFILES', 'hint'), a.profiles.map(x => {
        const r = K.bxrow(K.L(labelOf(a.profiles, x.id), x === p ? 'primary' : ''), K.sp(), K.L(String(count(x.id)), 'hint'));
        r.firstChild.title = labelOf(a.profiles, x.id);
        if (x === p) r.classList.add('sx-on');
        const link = K.el('a'); link.href = '#armada/behaviours/' + encodeURIComponent(x.id); link.append(r);
        return link;
      }));
      if (!p) return K.grid('152px minmax(0, 1fr)', list, K.empty('NO SUCH BEHAVIOUR'));
      if (!p.document) return K.grid('152px minmax(0, 1fr)', list, K.alert('THIS BEHAVIOUR CANNOT BE READ IN FULL'));
      /* A behaviour is a document its player writes: a new one starts as a copy of the one that is open. */
      const fresh = K.btn(copy ? 'CANCEL NEW' : 'NEW BEHAVIOUR', 'secondary', '#armada/behaviours/' + encodeURIComponent(p.id) + (copy ? '' : '/copy'));
      fresh.style.alignSelf = 'stretch';
      list.append(fresh);
      const doc = p.document, draft = JSON.parse(JSON.stringify(doc)), n = count(p.id), limits = doc.limits || {}, status = K.col();
      draft.capabilities = draft.capabilities || {}; draft.temperament = draft.temperament || {}; draft.defence = draft.defence || {};
      let weight = Number(p.replication_weight) || 0, newId = '', newName = '';
      const base = String(doc.label || doc.id).split(' — ')[0], asCopy = () => !!copy || (p.builtin && diff().length > 0);
      const pct = v => Math.round((Number(v) || 0) * 100);
      function diff() {
        const out = [];
        for (const [k, label] of CAPS) if (!!draft.capabilities[k] !== !!(doc.capabilities || {})[k]) out.push([label, show(!!(doc.capabilities || {})[k]) + ' → ' + show(!!draft.capabilities[k])]);
        for (const [k, label, scale] of [['temperature', 'VARIATION', 1], ['mistake_rate', 'MISTAKES %', 100], ['hesitate_min_ms', 'WAIT MIN MS', 1], ['hesitate_max_ms', 'WAIT MAX MS', 1]]) {
          const x = (doc.temperament || {})[k], y = draft.temperament[k];
          if (x !== y) out.push([label, (x == null ? '—' : Math.round(x * scale * 100) / 100) + ' → ' + (y == null ? '—' : Math.round(y * scale * 100) / 100)]);
        }
        for (const [k, label] of [['guards_on_primary', 'GUARDS · FIRST'], ['guards_on_blocker', 'GUARDS · BLOCKER']]) if ((doc.defence || {})[k] !== draft.defence[k]) out.push([label, show((doc.defence || {})[k]) + ' → ' + show(draft.defence[k])]);
        return out;
      }
      const changed = K.L('', 'warning'), idField = p.builtin || copy ? K.input('New behaviour id', 'NEW ID', '', v => { newId = v.trim(); mark(); }) : null;
      const nameField = copy ? K.input('New behaviour name', 'NAME', '', v => { newName = v.trim(); }) : null;
      if (idField) idField.style.width = '110px';
      if (nameField) nameField.style.width = '110px';
      const save = K.btn('', 'primary', () => {
        const d = diff(), wChanged = !copy && weight !== (Number(p.replication_weight) || 0), as = asCopy();
        if (as && !/^[A-Za-z0-9_-]{1,64}$/.test(newId)) { put(status, K.alert(copy ? 'A NEW BEHAVIOUR NEEDS AN ID' : 'A BUILT-IN SAVES AS A COPY · NAME ITS ID')); return; }
        status.replaceChildren();
        ticket(ctx, {
          title: as ? 'New behaviour' : 'Save behaviour',
          rows: [['behaviour', as ? newId : labelOf(a.profiles, p.id)], as ? ['copy of', labelOf(a.profiles, p.id)] : null, ['replicants', as ? '0' : String(n)], ...d, ...(wChanged ? [['REPLICATE WEIGHT', (Number(p.replication_weight) || 0) + ' → ' + weight]] : [])],
          verb: as ? 'SAVE COPY' : 'SAVE TO ' + n,
          sign: async () => {
            if (d.length || copy) {
              const next = JSON.parse(JSON.stringify(draft));
              if (as) { next.id = newId; next.label = newName || base + ' copy'; }
              await S.saveProfile(p, next, op);
            }
            if (wChanged) {
              const report = await S.saveReplicationMix({ operator: op, before: a.profiles.map(x => ({ id: x.id, weight: x.replication_weight })), rows: [{ id: p.id, weight }] }, () => {});
              const bad = report.rows.find(r => r.state !== 'Confirmed');
              if (bad) throw Error(bad.error || 'Replicate weight was not confirmed.');
            }
            return { message: 'BEHAVIOUR SAVED' };
          },
        });
      });
      function mark() {
        const c = diff().length + (!copy && weight !== (Number(p.replication_weight) || 0) ? 1 : 0);
        changed.textContent = c ? 'CHANGED · ' + c : '';
        save.textContent = copy ? 'SAVE AS NEW' : asCopy() ? 'SAVE AS COPY' : 'SAVE TO ' + n;
        K.disable(save, !op || (!copy && !c));
      }
      const caps = K.grid(2, ...CAPS.map(([k, label]) => K.chk(label, draft.capabilities[k] === true, on => { draft.capabilities[k] = on; mark(); })));
      caps.classList.add('sx-close');
      if (CAPS.length % 2) caps.lastChild.style.gridColumn = '1 / -1';
      const builds = Array.isArray(doc.loadout) ? doc.loadout : [];
      const mid = K.sec(copy ? 'NEW · COPY OF ' + labelOf(a.profiles, p.id) : labelOf(a.profiles, p.id) + ' · ' + n, caps,
        K.L('GUARDS ON THE FIRST DEFENDER', 'hint'), K.step(draft.defence.guards_on_primary == null ? 0 : draft.defence.guards_on_primary, 'Guards on the first defender', v => { draft.defence.guards_on_primary = v; mark(); }, 0, 16),
        copy ? null : [K.L('REPLICATE WEIGHT', 'hint'), K.step(weight, 'Replicate weight', v => { weight = v; mark(); }, 0, 100)],
        /* Every build, by its whole name. */
        K.L('BUILDS · ' + builds.length, 'hint'), builds.length ? builds.map(b => K.tight(K.sic(b.ambit), whole(K.structName(b.type_name)), K.sp(), K.L('×' + b.want, 'hint'))) : K.empty('NOTHING TO BUILD'));
      const t = draft.temperament, tmax = Number(limits.temperature_max) || 5, mmax = Number(limits.mistake_rate_max) || 1;
      /* Each reading once: its field on the label's line, its bar under it. */
      const vbar = K.col(), mbar = K.col();
      const paintBars = () => {
        put(vbar, K.bar(((Number(t.temperature) || 0) / tmax) * 100, 'accent-secondary'));
        put(mbar, K.bar(((Number(t.mistake_rate) || 0) / mmax) * 100, 'accent-secondary'));
      };
      paintBars();
      const tf = K.input('Variation', '0–' + tmax, t.temperature == null ? '' : String(t.temperature), v => { const x = Number(v); if (v !== '' && Number.isFinite(x) && x >= 0 && x <= tmax) { t.temperature = x; paintBars(); mark(); } });
      tf.field.style.width = '48px';
      /* Each field sits under its label: the column never has to hold a label and a stepper side by side. */
      const right = K.sec('VARIANCE',
        K.col(K.L('VARIATION · 0–' + tmax, 'hint'), tf, vbar),
        K.col(K.L('MISTAKES · %', 'hint'), K.step(pct(t.mistake_rate), 'Mistakes, percent', v => { t.mistake_rate = v / 100; paintBars(); mark(); }, 0, Math.round(mmax * 100)), mbar),
        K.L('WAIT FROM · MS', 'hint'), K.step(t.hesitate_min_ms || 0, 'Shortest wait, milliseconds', v => { t.hesitate_min_ms = v; mark(); }, 0),
        K.L('WAIT TO · MS', 'hint'), K.step(t.hesitate_max_ms || 0, 'Longest wait, milliseconds', v => { t.hesitate_max_ms = v; mark(); }, 0),
        p.temperament_label ? whole(K.up(p.temperament_label), 'hint') : null);
      mark();
      return [K.grid('152px minmax(0, 1fr) minmax(0, 190px)', list, mid, right), status,
        K.row(changed, p.builtin ? K.B('BUILT-IN') : null, K.sp(), idField, nameField, K.btn('REVERT', 'secondary', ctx.refresh), save)];
    }, 'READING BEHAVIOURS');
  }

  /* ── Raids ────────────────────────────────────────────────────────────── */
  function raids(ctx) {
    const rest = ctx.rest, want = (rest[0] === 'planet' && PLANET.test(rest[1] || '')) ? { planet: rest[1] } : (rest[0] === 'fleet' && FLEET.test(rest[1] || '')) ? { fleet: rest[1] } : null;
    ctx.load(() => Promise.all([S.raids(), S.armada().catch(() => null), S.combatRelationships().catch(() => null), operator()]), ([d, arm, war, op]) => {
      if (!d || !Array.isArray(d.raids)) throw Error('Raids unavailable.');
      const mine = arm ? [arm.primary, ...arm.rows].filter(Boolean) : [], nameOf = id => { const r = mine.find(x => x.player_id === id); return r ? r.name || id : id; };
      const live = d.raids.filter(r => !DONE.includes(r.status)), onUs = live.filter(r => r.our_side === 'defender' || r.our_side === 'both'), byUs = live.filter(r => r.our_side === 'attacker' || r.our_side === 'both');
      const exp = war && Array.isArray(war.expeditions) ? war.expeditions : [];
      const day = d.raids.filter(r => DONE.includes(r.status) && Date.now() - r.updated_ms < 864e5);
      /* The answer names the sides of its newest raids only. One it left unnamed counts here when it ended inside the day, since the tally cannot place it. */
      const unread = d.unidentified ? day.filter(r => !r.attacker && !r.defender).length : 0;
      const ours = s => r => r.our_side === s || r.our_side === 'both';
      const tally = { won: day.filter(ours('attacker')).filter(r => r.status === 'raidSuccessful'), lost: day.filter(ours('attacker')).filter(r => r.status === 'attackerDefeated'), taken: day.filter(ours('defender')).filter(r => r.status === 'raidSuccessful') };
      /* Our finished raids, newest first: each names who it was against and opens on the map. */
      const fin = d.raids.filter(r => DONE.includes(r.status) && r.our_side && r.our_side !== 'none').sort((x, y) => y.updated_ms - x.updated_ms);
      const attacking = r => r.our_side === 'attacker' || r.our_side === 'both';
      const outcome = r => (attacking(r) ? result(r) : r.status === 'raidSuccessful' ? ['RAIDED', 'destructive'] : r.status === 'demilitarized' ? ['VOIDED', 'warning'] : ['HELD', 'primary']);
      const other = r => (attacking(r) ? r.defender : r.attacker);
      let sel = want ? (want.planet ? live.find(r => r.planet_id === want.planet) || fin.find(r => r.planet_id === want.planet) || { planet_id: want.planet, loose: true } : live.find(r => r.fleet_id === want.fleet) || { fleet_id: want.fleet, loose: true }) : onUs[0] || byUs[0] || null;
      const box = K.stack(), side = K.stack();
      let fpage = 0;
      const stateOf = r => (r.stale ? K.B('STALE', 'warning') : K.B(K.up(r.status), r.our_side === 'defender' ? 'destructive' : 'solid'));
      function table(rows, cols, cells, doors) {
        return K.table(cols, rows.map(cells), { on: rows.indexOf(sel), onRow: i => { sel = rows[i]; paint(); }, doors: (r, i) => (doors === false ? (other(rows[i]) ? K.personDoors(other(rows[i]), rows[i].planet_id, nameOf(other(rows[i]))) : K.planetDoor(rows[i].planet_id)) : [K.planetDoor(rows[i].planet_id), door(rows[i].planet_id || rows[i].fleet_id)]) });
      }
      function paintSide() {
        if (!sel) { side.replaceChildren(); return; }
        const title = sel.planet_id || sel.fleet_id, body = K.col(K.loading('READING THE PLANET')), status = K.col(), card = K.sec(title, body), turn = sel, over = DONE.includes(sel.status);
        const watch = K.btn(over ? 'OPEN THE MAP' : 'WATCH ON THE MAP', 'primary', () => openMap(ctx, sel.planet_id || sel.fleet_id));
        watch.style.alignSelf = 'stretch';
        /* A finished raid carries its own record over the planet's reading: how it ended, against whom, what was taken. */
        const record = over ? [K.kv('RESULT', ...outcome(sel)), other(sel) ? K.kv(attacking(sel) ? 'AGAINST' : 'BY', who(other(sel), nameOf(other(sel)))) : null, K.kv('ORE TAKEN', K.num(sel.seized_ore)), K.kv('ENDED', when(sel.updated_ms))] : [];
        put(side, card, status);
        (sel.planet_id ? S.raidState(sel.planet_id) : S.fleetState(sel.fleet_id)).then(v => {
          if (!ctx.alive() || turn !== sel) return;
          const s = v && v.snapshot;
          if (!s) { put(body, ...record, whole(K.up((v && v.reason) || 'NO READING'), 'hint'), watch, over ? K.tight(K.sp(), K.link('HISTORY', '#lab/history')) : null); return; }
          const structs = Array.isArray(s.structs) ? s.structs : [], def = structs.filter(x => x.side === 'defender' && !x.destroyed), att = structs.filter(x => x.side === 'attacker' && !x.destroyed);
          put(body, ...record, K.kv('PLANET', mapLink(ctx, s.planet_id)), K.kv('OWNER', s.owner ? who(s.owner, s.owner_name) : '—'), !over && sel.attacker ? K.kv('BY', who(sel.attacker, nameOf(sel.attacker))) : null,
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
          quiet ? null : K.sec('ON US · ' + onUs.length, onUs.length ? table(onUs, [['PLANET', 22], ['RAIDER', 26], ['SHIELD', 14], ['SINCE', 14], ['STATE', 24]], r => [mapLink(ctx, r.planet_id), r.attacker ? who(r.attacker, nameOf(r.attacker)) : '—',
            r.shield ? K.L(K.num(r.shield.planetary_shield), r.shield.defenses_secure === false ? 'warning' : '') : '—', K.L(K.ago(r.updated_ms), 'destructive'), stateOf(r)]) : K.empty('NO ONE IS RAIDING US')),
          quiet ? null : K.sec('BY US · ' + byUs.length, byUs.length ? table(byUs, [['TARGET', 22], ['FLEET', 26], ['PROOF', 14], ['SINCE', 14], ['STATE', 24]], r => {
            const x = exp.find(e => e.fleet_id === r.fleet_id);
            return [mapLink(ctx, r.planet_id), r.attacker ? K.link(cut(K.up(nameOf(r.attacker)), 22), '#armada/roster/' + r.attacker) : mapLink(ctx, r.fleet_id), x ? (x.hashing ? 'WORKING' : x.returning ? 'DONE' : 'WAITING') : '—', K.ago(r.updated_ms),
              x && x.returning ? K.B('RETURNING', 'warning') : stateOf(r)];
          }) : K.tight(K.L('NO RAID OUT', 'hint'), K.sp(), K.link('TARGETS', '#armada/orders/targets'))),
          K.sec('24 HOURS · WHOLE ARMADA', K.grid(4, K.col(K.L('WON', 'hint'), K.L(String(tally.won.length), 'primary')), K.col(K.L('LOST', 'hint'), K.L(String(tally.lost.length), tally.lost.length ? 'destructive' : '')),
            K.col(K.L('ORE TAKEN', 'hint'), K.L(K.num(tally.won.reduce((n, r) => n + (r.seized_ore || 0), 0)))), K.col(K.L('ORE LOST', 'hint'), K.L(K.num(tally.taken.reduce((n, r) => n + (r.seized_ore || 0), 0))))),
            unread ? K.tight(K.L(unread + ' NOT READ', 'warning'), K.sp(), K.link('HISTORY', '#lab/history')) : null),
          fin.length ? K.sec('FINISHED · ' + fin.length, table(fview, [['ENDED', 18], ['RESULT', 16], ['PLANET', 18], ['AGAINST', 32], ['ORE', 16]], r => [K.L(when(r.updated_ms), Date.now() - r.updated_ms < 864e5 ? '' : 'hint'), K.B(outcome(r)[0], { primary: 'solid', '': 'default' }[outcome(r)[1]] || outcome(r)[1]), mapLink(ctx, r.planet_id),
            other(r) ? who(other(r), nameOf(other(r))) : '—', K.num(r.seized_ore)], false), fin.length > 6 ? pager(fpage, 6, fin.length, p => { fpage = p; paint(); }) : null) : null);
        put(box, sel ? K.grid('minmax(0, 1fr) 216px', left, side) : left);
        paintSide();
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
        title: 'Call off raid', rows: [['fleet', raid.fleet_id], ['leaves', raid.planet_id], ...pv.effect.map(e => [e.label, String(e.value), e.warn ? 'warning' : '']), ['signs', pv.signs_words || '—']], verb: 'CALL OFF', tone: 'destructive',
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
      if (rest[0] === 'raid' && PLANET.test(rest[1] || '')) { mem.targets.filter = 'all'; return targets(ctx, { planet: rest[1], raider: PLAYER.test(rest[2] || '') ? rest[2] : '' }); }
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
  Shell.register('armada', { about: 'Orders, roster, replicate, behaviours, raids', subs: SUBS, owns: part => OWNS[part] || null, render });
})();
