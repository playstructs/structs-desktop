/* Structs Desktop — Armada: Orders, Roster, Replicate, Behaviours, Raids.
 *
 * Routes (all under #armada):
 *   orders · orders/<order id> · orders/revisions[/<order id>] · orders/standdown
 *   orders/targets · orders/doctrine[/versions] · raid/<planet>/<raider> (a raid review)
 *   roster · roster/<replicant id> · roster/<primary id>/<behaviour>/<sort> · roster/retune
 *   replicate · replicate/ceiling · replication[/queue|/create] (alias)
 *   behaviours[/<id>] · behaviour/<id> (alias)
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
  const mem = { picked: null, sel: new Set(), roster: { q: '', group: '', page: 0, sort: '' }, targets: { filter: 'picked', page: 0 }, revs: 'all' };

  const val = r => (r.status === 'fulfilled' ? r.value : null);
  const say = e => String((e && e.message) || e || 'Unavailable');
  const uuid = () => (window.crypto && window.crypto.randomUUID ? window.crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16)));
  const alpha = ualpha => (ualpha == null || !Number.isFinite(Number(ualpha)) ? '—' : window.StructsUnits ? window.StructsUnits.fmtAlpha(Number(ualpha)) : K.num(Number(ualpha) / 1e6));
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
  const head = (label, hash, title, ...rest) => K.row(K.back(label, hash), K.L(title), ...rest);
  const cut = (s, n) => { s = String(s == null ? '' : s); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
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
    const a = K.link(cut(K.up(name || id), 22), () => Shell.dossier(id));
    a.setAttribute('aria-label', 'Dossier of ' + (name || id));
    return a;
  }
  const door = (id, name) => K.door('', null, () => Shell.talk(id), 'Messages · ' + (name || id));
  function ticket(ctx, opts) {
    return Shell.ticket(opts).then(ok => { if (ok && ctx.alive()) ctx.refresh(); return ok; });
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
  function orderState(o) {
    if (o.state === 'blocked') return ['BLOCKED', 'destructive'];
    if (o.state === 'holding') return o.hold ? ['HOLDING', 'warning'] : ['OFF', 'warning'];
    return ['RUNNING', 'default'];
  }
  const blockedWords = o => K.up(o.name) + ' · ' + K.up(o.blocked_detail || ('BLOCKED BY ' + (o.blocked_by || 'UNKNOWN')));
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
    return a.t_ms ? K.ago(a.t_ms) + ' AGO' : cut(K.up(a.words), 20);
  }
  /* Hold or resume one Order, through the ticket. */
  function holdOrder(ctx, op, o) {
    const action = o.state === 'holding' ? 'resume' : 'hold';
    return ticket(ctx, {
      title: (action === 'hold' ? 'Hold ' : 'Resume ') + o.name,
      rows: [['order', o.name], ['now', orderState(o)[0]], ['on', o.scope || '—']],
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

  function ordersMain(ctx) {
    ctx.load(() => Promise.all([S.orders(), operator()]), ([st, op]) => {
      if (!st || !Array.isArray(st.orders)) throw Error('Orders were not returned.');
      if (!st.orders.length) return K.empty('NO ORDERS YET');
      const box = K.stack();
      function paint() {
        const sel = st.orders.find(o => o.id === mem.picked) || st.orders[0];
        const groups = ROOMS.map(([room, label]) => {
          const rows = st.orders.filter(o => (o.room || 'system') === room);
          if (!rows.length) return null;
          const n = s => rows.filter(o => o.state === s).length;
          const count = [n('running'), n('holding'), n('blocked')].filter((c, i) => c || !i).join(' · ');
          return K.col(K.tight(K.L(label, 'primary'), K.sp(), K.L(count, 'hint')), rows.map(o => {
            const [word, mod] = orderState(o), r = K.bxrow(K.L(rowName(o), o === sel ? 'primary' : ''), K.sp(), K.B(word, mod));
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
        const cell = (k, v) => K.col(K.L(k, 'hint'), K.L(v));
        const detail = K.sec(K.up(sel.name),
          K.grid(4, cell('ON', cut(K.up(sel.scope || '—'), 16)), cell('LIMIT', limit), cell('THIS HOUR', used), cell('LAST ACT', lastAct(sel))),
          K.tight(K.L(cut(K.up((sel.last_act && sel.last_act.words) || sel.waits || ''), 44), 'hint'), K.sp(),
            K.link('REVISIONS', '#armada/orders/revisions/' + sel.id), K.link('OPEN', '#armada/orders/' + encodeURIComponent(sel.id))));
        const alerts = st.orders.filter(o => o.state === 'blocked').map(o => wrapAlert(blockedWords(o)));
        const foot = K.row(K.sp(), holdButton(ctx, op, sel),
          st.orders.some(o => o.hold) ? K.disable(K.btn('RESUME ALL', 'secondary', () => ticket(ctx, {
            title: 'Resume all', rows: [['held', st.orders.filter(o => o.hold).length + ' ORDERS']], verb: 'RESUME ALL',
            sign: async () => { const r = await S.resumeAll(); if (!r || !Array.isArray(r.resumed)) throw Error('Resume acknowledgement unavailable.'); return { message: r.resumed.length + ' RESUMED' }; },
          })), !op) : null,
          K.btn('STAND DOWN', 'secondary', '#armada/orders/standdown'),
          K.disable(K.btn('HOLD ALL', 'destructive', () => ticket(ctx, {
            title: 'Hold all orders', rows: [['orders', String(st.orders.length)], ['running', String(st.orders.filter(o => o.state === 'running').length)]], verb: 'HOLD ALL', tone: 'destructive',
            sign: async () => { const r = await S.holdAll(); if (!r || !Array.isArray(r.held)) throw Error('Hold acknowledgement unavailable.'); return { message: r.held.length + ' HELD · ' + (r.dropped_writes || 0) + ' QUEUED ACTS DROPPED' }; },
          })), !op));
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
    enabled: 'ON', refine: 'REFINE', include_primary: 'INCLUDE ME', auto_explore: 'EXPLORE WHEN DRAINED', dry_run: 'PLAN ONLY', include_bait: 'INCLUDE BAIT',
    include_raiders: 'INCLUDE RAIDERS', include_primary_shooters: 'I MAY FIRE', rivals_first: 'RIVALS FIRST', hunt_only: 'HUNT ONLY', hunt_bots_only: 'REPLICANTS ONLY', hunt_skips_rest: 'SKIP REST',
    difficulty_threshold: 'START AT DIFFICULTY', complete_difficulty: 'FINISH AT DIFFICULTY', interval_secs: 'SCAN EVERY · S', max_shots_per_hour: 'SHOTS PER HOUR',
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
        title: 'Sweep', rows: [['to', op], ['from', plan.entries.length + ' REPLICANTS'], ['alpha', alpha(total), 'primary'], ['skipped', String(plan.skipped.length)], ['each keeps', cfg.keep_reserve_alpha + ' ALPHA']],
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
      const stats = K.grid(4, K.stat('RUNS ON', K.up(o.scope || '—')), K.stat('THIS HOUR', used, limit === 'NO LIMIT' ? limit : 'OF ' + limit),
        K.stat('LAST ACT', lastAct(o), o.last_act ? cut(K.up(o.last_act.words), 18) : ''), K.stat('SET BY', K.up((o.set_by && o.set_by.actor) || '—'), o.set_by && o.set_by.at_ms ? when(o.set_by.at_ms) : ''));
      const left = K.stack(), right = K.stack();
      if (o.state === 'blocked') left.append(wrapAlert(blockedWords(o)));
      else if (o.hold) left.append(K.alert('HELD BY ' + K.up(o.hold.by || '—') + ' · ' + when(o.hold.at_ms), 'warning', 'info'));
      if (o.waits) left.append(wrapAlert('WAITS · ' + K.up(o.waits), 'default', 'info'));
      if (o.id === 'harvest') left.append(harvestTable(ctx));
      if (o.id === 'raid') right.append(...raidFacts(ctx, o));
      left.append(activity(ctx, o));
      if (S.orderLimits) right.append(limitCard(ctx, o, op));
      if (SETTINGS[o.id]) right.append(settingsCard(ctx, o, op));
      else if (ELSEWHERE[o.id]) right.append(K.sec('SETTINGS', K.link('OPEN ' + ELSEWHERE[o.id][0], ELSEWHERE[o.id][1])));
      if (hour) right.append(K.sec('LAST HOUR', K.kv('SIGNED', String(hour.signed)), K.kv('REFUSED', String(hour.refused), hour.refused ? 'warning' : ''),
        hour.won ? K.kv('WON', cut(K.up(hour.won.words), 20), 'primary') : null, hour.lost ? K.kv('LOST', cut(K.up(hour.lost.words), 20), 'destructive') : null));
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
      put(body, K.table([['WHEN', 18], ['ACT', 82]], flat.slice(0, 10).map(l => [when(l.t_ms), K.L(cut(K.up(String(l.words).replace(/^·\s*/, '')), 56), l.severity === 'important' ? 'warning' : '')])),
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
        K.link(cut(K.up(r.name), 20), '#armada/roster/' + r.player_id), mapLink(ctx, r.planet_id),
        r.err ? K.B('UNREAD', 'destructive') : K.B(r.mine_eta_s != null && (r.refine_eta_s == null || r.mine_eta_s <= r.refine_eta_s) ? 'MINING' : 'REFINING'),
        K.num(r.ore), K.L(next(r) === 0 ? 'NOW' : K.clock(next(r)), 'hint')])),
        K.tight(K.L('1–' + Math.min(8, rows.length) + ' OF ' + rows.length, 'hint'), K.sp(), K.link('ROSTER', '#armada/roster')));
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
      else put(lb, K.kv('PLANET', mapLink(ctx, done.planet_id)), K.kv('RESULT', ...result(done)), K.kv('ORE', K.num(done.seized_ore)), K.kv('WHEN', when(done.updated_ms)));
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
      const stops = st.orders.filter(o => o.spends_charge && o.state !== 'holding'), keeps = st.orders.filter(o => !stops.includes(o));
      const line = (o, word, mod) => K.bxrow(K.L(K.up(o.name)), K.sp(), K.B(word, mod));
      return [head('ORDERS', '#armada/orders', 'STAND DOWN'),
        K.grid(2, K.sec('STOPS · ' + stops.length, stops.length ? stops.map(o => line(o, 'STOPS', 'warning')) : K.empty('NOTHING TO STOP')),
          K.sec('KEEPS ITS STATE · ' + keeps.length, keeps.map(o => line(o, o.state === 'holding' ? orderState(o)[0] : 'STAYS', o.state === 'holding' ? 'warning' : 'default')))),
        K.row(K.L(st.signing && st.signing.queued != null ? st.signing.queued + ' ACTS QUEUED TO SIGN' : '', 'hint'), K.sp(), K.btn('CANCEL', 'secondary', '#armada/orders'),
          K.disable(K.btn('STAND DOWN', 'destructive', () => ticket(ctx, {
            title: 'Stand down', rows: [['stops', stops.length + ' ORDERS'], ...stops.slice(0, 6).map(o => [o.name, 'STOPS', 'warning'])], verb: 'STAND DOWN', tone: 'destructive',
            sign: async () => { const r = await S.standDown(); if (!r || !Array.isArray(r.held)) throw Error('Stand down acknowledgement unavailable.'); return { message: r.held.length + ' STOOD DOWN · ' + (r.dropped_writes || 0) + ' QUEUED ACTS DROPPED' }; },
          })), !op || !stops.length))];
    }, 'READING ORDERS');
  }

  function revisions(ctx, only) {
    ctx.load(() => Promise.all([S.orderHistory(only || undefined), operator()]), ([h, op]) => {
      if (!h || !Array.isArray(h.revisions)) throw Error('Revisions unavailable.');
      const box = K.stack();
      let on = 0, page = 0;
      const kind = r => (r.actor === 'YOU' ? 'mine' : r.actor === 'AGENT' ? 'agent' : 'automatic');
      function paint() {
        const rows = h.revisions.filter(r => mem.revs === 'all' || kind(r) === mem.revs), view = rows.slice(page * 8, page * 8 + 8), sel = view[on];
        const top = head('ORDERS', only ? '#armada/orders/' + only : '#armada/orders', 'REVISIONS' + (only ? ' · ' + K.up(only) : ''), K.sp(),
          ...[['all', 'ALL'], ['mine', 'MINE'], ['agent', 'AGENT'], ['automatic', 'AUTOMATIC']].map(([id, label]) => chip(label, mem.revs === id, () => { mem.revs = id; on = 0; page = 0; paint(); })));
        if (!rows.length) { put(box, top, K.empty('NO REVISIONS YET')); return; }
        const table = K.table([['WHEN', 22], ['ORDER', 22], ['CHANGE', 38], ['BY', 18]], view.map(r => [when(r.at_ms), cut(K.up(r.order || r.order_id), 14), cut(K.up(r.words), 30), K.up(r.actor)]), { on, onRow: i => { on = i; paint(); } });
        const side = K.sec(when(sel.at_ms) + ' · ' + cut(K.up(sel.order || sel.order_id), 12),
          (sel.changes || []).slice(0, 6).map(c => K.kv(cut(K.up(String(c.path).split('.').pop().replace(/_/g, ' ')), 14), cut(K.up(show(c.from) + ' → ' + show(c.to)), 16))),
          K.kv('BY', K.up(sel.actor)), sel.undone_by != null ? K.kv('UNDONE BY', 'REV ' + sel.undone_by, 'warning') : null);
        for (const action of ['undo', 'redo']) {
          if (!sel[action]) continue;
          const b = K.btn(action === 'undo' ? 'RESTORE' : 'REDO', 'secondary', () => ticket(ctx, {
            title: (action === 'undo' ? 'Restore ' : 'Redo ') + (sel.order || sel.order_id),
            rows: [['revision', String(sel.rev)], ['order', sel.order || sel.order_id], ...(sel.changes || []).slice(0, 5).map(c => [String(c.path).split('.').pop().replace(/_/g, ' '), action === 'undo' ? show(c.to) + ' → ' + show(c.from) : show(c.from) + ' → ' + show(c.to)])],
            verb: action === 'undo' ? 'RESTORE' : 'REDO',
            sign: async () => { const r = await S.reviseOrder({ operator: op, order: sel.order_id, action, revision: sel }); return { message: 'REVISION ' + r.rev + ' WRITTEN' }; },
          }));
          b.style.alignSelf = 'stretch';
          side.lastChild.append(K.disable(b, !op));
        }
        put(box, top, K.grid('minmax(0, 1fr) 200px', K.col(table, pager(page, 8, rows.length, p => { page = p; on = 0; paint(); })), side));
      }
      paint();
      return box;
    }, 'READING REVISIONS');
  }

  /* Raid targets: Raid's own scan, best ore first. A raid goes out through the ticket. */
  function targets(ctx, want) {
    const T = mem.targets;
    ctx.load(() => Promise.all([S.warTargets(T.filter, T.page, 10), S.armada().catch(() => null), operator()]), ([t, arm, op]) => {
      if (!t || !Array.isArray(t.rows)) throw Error('Targets unavailable.');
      const box = K.stack(), status = K.col(), c = t.counts || {};
      const leads = arm ? [arm.primary, ...arm.rows].filter(r => r && PLAYER.test(r.player_id)) : [];
      const best = leads.find(r => (r.behaviour || r.role) === 'raider' && r.planet_id && !r.err) || leads[0];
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
          if (pv.refusal) { put(status, K.alert(cut(K.up(pv.refusal.words || 'RAID REFUSED'), 90))); return; }
          status.replaceChildren();
          await ticket(ctx, {
            title: 'Raid ' + row.planet,
            rows: [['target', row.planet], ['lead', who.name || who.player_id], ['fleet', pv.fleet || '—'], ...pv.effect.slice(0, 6).map(e => [e.label, String(e.value), e.warn ? 'warning' : '']), ['signs', pv.signs_words || '—']],
            verb: 'RAID ' + row.planet,
            sign: async () => {
              const r = await S.submitRaid({ planet: row.planet, raider: who.player_id, operator: op, preview: pv }, ctx.alive);
              if (!r || r.ok !== true) throw Error((r && r.refusal && r.refusal.words) || 'Raid outcome unavailable. Check Raids before trying again.');
              return { message: (r.result && r.result.words) || 'RAID SENT' };
            },
          });
        } catch (e) { if (ctx.alive()) put(status, K.failed(e)); }
      }
      function paint() {
        const top = head('ORDERS', '#armada/orders/raid', 'TARGETS', K.sp(), chip('PICKED ' + (c.picked == null ? '' : c.picked), T.filter === 'picked', () => turn('picked', 0)),
          chip('OPEN ' + (c.window_open == null ? '' : c.window_open), T.filter === 'open', () => turn('open', 0)), chip('ALL ' + (c.raidable == null ? '' : c.raidable), T.filter === 'all', () => turn('all', 0)));
        if (!t.rows.length) { put(box, top, K.empty(K.up(cut((t.gaps && t.gaps[0] && t.gaps[0].why) || 'NO TARGETS', 70))), status); return; }
        const sel = t.rows[on] || t.rows[0];
        const table = K.table([['PLANET', 13], ['OWNER', 22], ['GUILD', 9], ['ORE', 9], ['SHIELD', 9], ['WINDOW', 14], ['REACH', 10], ['STATE', 14]], t.rows.map(r => [
          mapLink(ctx, r.planet), r.player ? who(r.player, r.name) : '—', r.guild ? K.link(r.guild, () => Shell.dossier(r.guild)) : '—', K.num(r.stored_ore), K.num(r.shield),
          K.B(r.window && r.window.open ? 'OPEN' : cut(K.up(String((r.window && r.window.kind) || 'SHUT').replace(/_/g, ' ')), 11), r.window && r.window.open ? 'warning' : 'default'),
          r.reach && r.reach.raiders != null ? K.L(r.reach.raiders + ' OF ' + r.reach.of, r.reach.raiders ? '' : 'destructive') : '—',
          r.loose ? K.B('NOT SCANNED', 'warning') : r.gate && r.gate.picked ? K.B(r.patrol ? 'HUNT' : 'PICKED', 'solid') : K.B('SKIP', 'destructive')]),
          { on, onRow: i => { on = i; paint(); }, doors: (r, i) => door(t.rows[i].player || t.rows[i].planet, t.rows[i].name) });
        const field = K.input('Lead replicant', 'LEAD', lead, v => { lead = v; });
        field.style.width = '130px';
        put(box, top, table, pager(t.page, t.page_size || 10, t.total == null ? t.rows.length : t.total, p => turn(T.filter, p)), status,
          K.row(K.L(cut(K.up((sel.gate && sel.gate.blocked_by) || (sel.window && sel.window.words) || 'BEST ORE FIRST'), 34), sel.gate && sel.gate.blocked_by ? 'warning' : 'hint'), K.sp(), field,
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
      if (ver) left.append(K.sec('IN FORCE', K.kv('VERSION', String(ver.v)), K.kv('SINCE', when(ver.at_ms)), K.kv('BY', K.up(ver.by || '—')), K.T(cut(ver.words || '', 90))));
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
        put(box, top, K.table([['VERSION', 14], ['WHEN', 22], ['BY', 14], ['WHAT', 50]], d.versions.map(v => [K.L(String(v.v), v.current ? 'primary' : ''), when(v.at_ms), K.up(v.by || '—'), cut(K.up(v.words), 40)]), { on, onRow: i => { on = i; paint(); } }),
          (sel.lines || []).slice(0, 5).map(l => K.T(cut(l, 110))), K.row(K.sp(), sel.current ? K.B('IN FORCE', 'solid') : K.disable(b, !op)));
      }
      paint();
      return box;
    }, 'READING VERSIONS');
  }

  /* ── Roster ───────────────────────────────────────────────────────────── */
  const beh = r => r.behaviour || r.profile || r.role || '';
  function labelOf(profiles, id) {
    const p = profiles.find(x => x.id === id);
    return K.up(p ? String(p.label || p.id).split(' — ')[0] : id || '—');
  }
  function rowState(r) {
    if (r.err) return ['UNREAD', 'destructive'];
    if (!r.planet_id) return ['NO PLANET', 'warning'];
    if (r.mine_eta_s != null && (r.refine_eta_s == null || r.mine_eta_s <= r.refine_eta_s)) return ['MINING', 'default'];
    if (r.refine_eta_s != null) return ['REFINING', 'default'];
    return ['IDLE', 'default'];
  }
  const needs = r => !!r.err || !r.planet_id;
  const SORTS = { alpha: r => -Number(r.alpha_ualpha || 0), ore: r => -Number(r.ore || 0), charge: r => -Number(r.charge || 0), stale: r => Number(r.fetched_at_ms || 0) };

  /* As many 21px rows as the room shows without scrolling: under the filters, over the pager. */
  function pageSize(ctx) {
    const body = ctx.host.closest ? ctx.host.closest('.sx-body') || ctx.host : ctx.host, h = body.clientHeight || 0;
    return h ? Math.max(8, Math.min(60, Math.floor((h - 100) / 21))) : 15;
  }
  function roster(ctx) {
    const R = mem.roster, rest = ctx.rest;
    /* A route opens the roster on a behaviour, sorted: roster/<primary>/<behaviour>/<sort>. */
    if (PLAYER.test(rest[0] || '') && rest[1]) { R.group = rest[1] === 'all' ? '' : rest[1]; R.sort = SORTS[rest[2]] ? rest[2] : ''; R.page = 0; R.q = ''; }
    ctx.load(() => S.armada(), a => {
      if (!a.rows.length) return [K.empty('NO REPLICANTS YET'), K.row(K.sp(), K.btn('REPLICATE', 'primary', '#armada/replicate'))];
      const known = new Set(a.rows.map(r => r.player_id));
      for (const id of [...mem.sel]) if (!known.has(id)) mem.sel.delete(id);
      const box = K.stack(), groups = [...new Set(a.rows.map(beh))].sort((x, y) => a.rows.filter(r => beh(r) === y).length - a.rows.filter(r => beh(r) === x).length);
      function paint() {
        const q = R.q.trim().toLowerCase();
        let rows = a.rows.filter(r => (R.group === ':needs' ? needs(r) : !R.group || beh(r) === R.group) && (!q || [r.name, r.player_id, r.planet_id, r.chain_name].some(v => String(v || '').toLowerCase().includes(q))));
        if (SORTS[R.sort]) rows = rows.slice().sort((x, y) => SORTS[R.sort](x) - SORTS[R.sort](y));
        const size = pageSize(ctx), pages = Math.max(1, Math.ceil(rows.length / size));
        if (R.page >= pages) R.page = pages - 1;
        const view = rows.slice(R.page * size, R.page * size + size), set = g => { R.group = g; R.page = 0; paint(); };
        const find = K.input('Find a replicant', 'FIND', R.q, v => { R.q = v; R.page = 0; paint(); const f = box.querySelector('input[aria-label="Find a replicant"]'); if (f) { f.focus(); f.setSelectionRange(v.length, v.length); } });
        find.style.width = '150px';
        const top = K.row(chip('ALL ' + a.rows.length, !R.group, () => set('')), groups.slice(0, 4).map(g => chip(cut(labelOf(a.profiles, g), 12) + ' ' + a.rows.filter(r => beh(r) === g).length, R.group === g, () => set(g))),
          a.rows.some(needs) ? chip('NEEDS YOU ' + a.rows.filter(needs).length, R.group === ':needs', () => set(':needs'), 'destructive') : null, K.sp(), find);
        /* Only this page's rows are ever built: the roster may hold thousands. */
        const table = view.length ? K.table([['CALLSIGN', 36], ['BEHAVIOUR', 15], ['PLANET', 13], ['ALPHA', 9], ['POWER', 8], ['CHARGE', 7], ['STATE', 12]], view.map(r => {
          const [word, mod] = rowState(r), name = r.name || r.player_id;
          const c = K.chk('', mem.sel.has(r.player_id), on => {
            if (on) mem.sel.add(r.player_id); else mem.sel.delete(r.player_id);
            const tr = c.closest('tr'); if (tr) tr.classList.toggle('sx-on', on);
            paintFoot();
          });
          c.classList.add('ar-pick');
          const tick = c.querySelector('input');
          tick.dataset.id = r.player_id; tick.setAttribute('aria-label', 'Select ' + name);
          const cell = K.tight(c, K.pp(r.pfp_attrs || null, 18), K.L(cut(K.up(name), 22)));
          cell.classList.add('ar-who');
          return [cell, cut(labelOf(a.profiles, beh(r)), 12), mapLink(ctx, r.planet_id), r.err ? '—' : alpha(r.alpha_ualpha), r.err ? '—' : K.watts(Number(r.load || 0) + Number(r.structs_load || 0)), K.bat(level(r.charge)), K.B(word, mod)];
        }), { onRow: i => ctx.go('#armada/roster/' + view[i].player_id), doors: (r, i) => door(view[i].player_id, view[i].name) }) : K.empty('NO REPLICANT MATCHES');
        if (view.length) { table.classList.add('ar-roster'); table.querySelectorAll('tbody tr').forEach((tr, i) => tr.classList.toggle('sx-on', mem.sel.has(view[i].player_id))); }
        const foot = K.col();
        function paintFoot() {
          const n = mem.sel.size, line = pager(R.page, size, rows.length, p => { R.page = p; paint(); });
          line.append(K.link(rows.length && rows.every(r => mem.sel.has(r.player_id)) ? 'CLEAR ' + n : 'SELECT ALL ' + rows.length, () => {
            if (rows.every(r => mem.sel.has(r.player_id))) mem.sel.clear(); else for (const r of rows) mem.sel.add(r.player_id);
            paint();
          }));
          if (n) line.append(K.link('SET BEHAVIOUR · ' + n, '#armada/roster/retune'));
          if (n === 1) line.append(K.link('DOSSIER', () => Shell.dossier([...mem.sel][0])));
          put(foot, line);
        }
        paintFoot();
        put(box, top, table, foot);
      }
      paint();
      return box;
    }, 'READING THE ROSTER');
  }

  function replicant(ctx, id) {
    ctx.load(() => S.armada(), a => {
      const i = a.rows.findIndex(r => r.player_id === id), r = a.rows[i];
      if (!r) return [head('ROSTER', '#armada/roster', K.up(id)), K.empty('NOT ONE OF YOUR REPLICANTS'), K.row(K.link('DOSSIER', () => Shell.dossier(id)))];
      const [word, mod] = rowState(r), status = K.col(), name = r.name || r.player_id;
      const top = head('ROSTER', '#armada/roster', cut(K.up(name), 20), needs(r) ? K.B('NEEDS YOU', 'destructive') : K.B(word, mod), K.sp(),
        i > 0 ? K.link('PREVIOUS', '#armada/roster/' + a.rows[i - 1].player_id) : null, i < a.rows.length - 1 ? K.link('NEXT', '#armada/roster/' + a.rows[i + 1].player_id) : null, door(r.player_id, name));
      let attrs = null;
      try { attrs = r.pfp_attrs ? JSON.parse(r.pfp_attrs) : null; } catch (e) { attrs = null; }
      const cap = Number(r.capacity || 0), used = Number(r.load || 0) + Number(r.structs_load || 0);
      const charge = K.tight(K.L('CHARGE', 'hint'), K.sp(), K.bat(level(r.charge)));
      const left = K.stack(K.row(K.pp(attrs, 48), K.col(K.L(cut(K.up(name), 14)), K.L(cut(labelOf(a.profiles, beh(r)), 14), 'hint'), K.L(r.player_id, 'hint'))),
        K.sec('NOW', K.kv('PLANET', mapLink(ctx, r.planet_id)), K.kv('FLEET', mapLink(ctx, r.fleet_id)), K.kv('POWER', r.err ? '—' : power(used)), K.kv('OF', r.err ? '—' : power(cap)), charge,
          K.kv('ALPHA', r.err ? '—' : alpha(r.alpha_ualpha)), K.kv('ORE', r.err ? '—' : K.num(r.ore)), K.kv('READ', r.fetched_at_ms ? K.ago(r.fetched_at_ms) + ' AGO' : '—')),
        K.sec('DO', K.link('SET BEHAVIOUR', () => { mem.sel = new Set([r.player_id]); ctx.go('#armada/roster/retune'); }), K.link('RECALL FLEET', () => recall(ctx, r, status)), K.link('DOSSIER', () => Shell.dossier(r.player_id)),
          r.planet_id ? K.link('OPEN THE MAP', () => openMap(ctx, r.planet_id)) : null));
      const right = K.stack(status);
      if (r.err) right.append(K.alert('NOT READ · ' + cut(K.up(r.err), 60)));
      else if (!r.planet_id) right.append(K.alert('NO PLANET · CANNOT WORK', 'warning'));
      const hulls = K.col(K.loading('READING STRUCTS')), acts = K.sec('LAST ACTS', K.loading());
      right.append(hulls, acts);
      S.hullReadiness([r.player_id], 'all', 0).then(h => {
        if (!ctx.alive()) return;
        if (!h || !Array.isArray(h.rows)) throw Error('Structs unavailable.');
        if (!h.rows.length) { put(hulls, K.empty('NO STRUCTS')); return; }
        put(hulls, K.table([['STRUCT', 40], ['AMBIT', 16], ['HEALTH', 18], ['STATE', 26]], h.rows.slice(0, 10).map(s => {
          const hp = K.el('div'); hp.style.width = '56px';
          if (s.hp_observed === false || !s.hp_max) hp.append(K.L('—', 'hint')); else hp.append(K.bar((s.hp / s.hp_max) * 100, 'struct-health-bar-health'));
          return [cut(K.up(s.type_name || s.id), 22), K.tight(K.sic(s.ambit), K.L(K.up(s.ambit))), hp, K.B(K.up(s.state || '—'), s.state === 'destroyed' ? 'destructive' : s.state === 'online' ? 'default' : 'warning')];
        })), h.total > 10 ? K.tight(K.L('1–10 OF ' + h.total, 'hint')) : null);
      }).catch(e => { if (ctx.alive()) put(hulls, K.failed(e)); });
      S.activity(r.player_id).then(f => {
        if (!ctx.alive()) return;
        if (!f || !Array.isArray(f.lines) || f.error) throw Error((f && f.error) || 'Activity unavailable.');
        const body = acts.lastChild;
        if (!f.lines.length) put(body, K.empty('NO ACTS YET')); else put(body, ...f.lines.slice(0, 5).map(l => K.T(when(l.t_ms) + ' · ' + cut(String(l.words || '').replace(/^·\s*/, ''), 90))));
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

  function retune(ctx) {
    ctx.load(() => S.armada(), a => {
      const rows = a.rows.filter(r => mem.sel.has(r.player_id) && r.role !== 'founder'), top = head('ROSTER', '#armada/roster', 'SET BEHAVIOUR');
      if (!rows.length) return [top, K.empty('NO REPLICANTS SELECTED'), K.row(K.link('CHOOSE IN THE ROSTER', '#armada/roster'))];
      const op = a.primary && a.primary.player_id, counts = new Map();
      for (const r of rows) counts.set(beh(r), (counts.get(beh(r)) || 0) + 1);
      let target = (a.profiles.find(p => !counts.has(p.id)) || a.profiles[0] || {}).id, turn = 0;
      const changes = K.sec('WHAT CHANGES', K.loading()), status = K.col();
      const go = K.btn('RETUNE ' + rows.length, 'primary', () => ticket(ctx, {
        title: 'Set behaviour', rows: [['replicants', String(rows.length)], ['become', labelOf(a.profiles, target), 'primary'], ...[...counts].slice(0, 4).map(([b, n]) => ['from ' + labelOf(a.profiles, b), String(n)])],
        verb: 'RETUNE ' + rows.length,
        sign: async () => {
          const report = await S.assign({ operator: op, target, rows: rows.map(r => ({ id: r.player_id, before: r.profile || r.behaviour || r.role })) }, () => {});
          const done = report.rows.filter(r => r.state === 'Confirmed').length, bad = report.rows.find(r => r.state !== 'Confirmed');
          if (bad) throw Error(done + ' of ' + report.rows.length + ' confirmed. ' + (bad.error || 'The rest were not attempted.'));
          mem.sel.clear();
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
          const effect = Array.isArray(p && p.effect) ? p.effect : [];
          put(changes.lastChild, ...(effect.length ? effect.slice(0, 8).map(e => K.kv(cut(K.up(e.label), 16), cut(K.up(e.value), 18), e.warn ? 'warning' : '')) : [K.empty('NOTHING ELSE CHANGES')]),
            K.kv('REPLICANTS', String(p && p.players != null ? p.players : rows.length)));
          K.disable(go, !op);
        } catch (e) { if (ctx.alive() && mine === turn) put(changes.lastChild, K.failed(e)); }
      }
      preview();
      return [top, K.grid(3,
        K.sec(rows.length + ' SELECTED', [...counts].map(([b, n]) => K.kv(cut(labelOf(a.profiles, b), 16), String(n))), K.link('CHANGE SELECTION', '#armada/roster')),
        K.sec('BECOME', K.radios('ar-become', a.profiles.map(p => [p.id, cut(labelOf(a.profiles, p.id), 18)]), target, v => { target = v; preview(); })), changes),
      status, K.row(K.sp(), K.btn('CANCEL', 'secondary', '#armada/roster'), go)];
    }, 'READING THE ROSTER');
  }

  /* ── Replicate ────────────────────────────────────────────────────────── */
  function quotas(c) {
    const snaps = Array.isArray(c.snapshots) ? c.snapshots : [], w = snaps.reduce((n, s) => n + (s.weight > 0 ? s.weight : 0), 0), total = snaps.reduce((n, s) => n + (s.n || 0), 0);
    return snaps.map(s => {
      const quota = w > 0 && s.weight > 0 ? Math.floor((s.weight / w) * total) : 0;
      return { id: s.id, n: s.n || 0, share: w > 0 && s.weight > 0 ? Math.round((s.weight / w) * 100) + '%' : 'OFF', under: Math.max(0, quota - (s.n || 0)) };
    });
  }
  function replicate(ctx) {
    ctx.load(() => Promise.all([S.capacity(), operator(), S.orders().catch(() => null), S.armada().catch(() => null)]), ([c, op, st, arm]) => {
      if (!c || !c.config) throw Error('Replication readings unavailable.');
      const profiles = arm ? arm.profiles : [], order = st && Array.isArray(st.orders) ? st.orders.find(o => o.id === 'replicate') : null, e = c.energy;
      const room = Number.isFinite(c.room_now) ? c.room_now : null, status = K.col();
      const stats = K.grid(4, K.stat('REPLICANTS', K.num(c.replicants)), K.stat('CEILING', c.config.ceiling ? K.num(c.config.ceiling) : 'NONE'),
        K.stat('THIS ROUND', room == null ? '—' : room + ' MORE', c.room_reason ? 'BOUND BY ' + K.up(c.room_reason) : room != null && room === c.config.max_per_round ? 'ROUND LIMIT' : '', room ? 'primary' : 'warning'), K.stat('POWER EACH', e ? K.watts(e.connection_capacity_mw) : '—'));
      const q = quotas(c);
      const left = K.stack(
        K.sec('QUOTAS', q.length ? K.table([['BEHAVIOUR', 34], ['NOW', 18], ['SHARE', 18], ['NEXT', 30]], q.map(x => [K.link(cut(labelOf(profiles, x.id), 16), '#armada/behaviours/' + encodeURIComponent(x.id), ''), String(x.n), x.share, x.under ? K.L('+' + x.under, 'primary') : K.L(x.share === 'OFF' ? '—' : 'AT QUOTA', 'hint')])) : K.empty('NO BEHAVIOUR HAS A SHARE')),
        e ? K.sec('POWER', K.grid(4, K.col(K.L('EACH NOW', 'hint'), power(e.connection_capacity_mw)), K.col(K.L('AFTER QUEUE', 'hint'), e.after_queue_mw == null ? K.L('—') : LN(K.watts(e.after_queue_mw), 'warning')),
          K.col(K.L('FLOOR', 'hint'), power(e.min_share_mw)), K.col(K.L('POWER FOR', 'hint'), K.L(e.supportable_more == null ? '—' : K.num(e.supportable_more) + ' MORE')))) : null);
      const inc = Array.isArray(c.incubating) ? c.incubating : [];
      const right = K.sec('IN PROGRESS · ' + inc.length, inc.length ? inc.slice(0, 6).map(j => K.tight(K.L(cut(K.up(j.name) + ' · ' + labelOf(profiles, j.snapshot), 22)), K.sp(), K.L(K.ago(j.started_ms), 'hint'))) : K.empty('NO ONE INCUBATING'),
        K.kv('QUEUED', String(c.queue == null ? '—' : c.queue)), c.held && c.held.n ? K.kv('WAITING', c.held.n + ' · ' + K.up(c.held.reason || '—'), 'warning') : null,
        K.kv('NEXT ROUND', c.next_round_ms == null ? '—' : K.clock(c.next_round_ms / 1000)), K.kv('BORN · 24H', String(c.births_24h == null ? '—' : c.births_24h)), K.kv('BY ITSELF', c.config.enabled ? 'ON' : 'OFF', c.config.enabled ? 'primary' : ''));
      let count = Math.max(1, Math.min(50, room || 1));
      const step = K.step(count, 'How many to replicate', v => { count = v; go.textContent = 'REPLICATE ' + v; }, 1, 50);
      const go = K.btn('REPLICATE ' + count, 'primary', () => ticket(ctx, {
        title: 'Replicate', rows: [['births', String(count), 'primary'], ['this round', room == null ? '—' : String(room), room != null && count > room ? 'warning' : ''], ['queued', String(c.queue || 0)], ['power each', e ? power(e.connection_capacity_mw) : '—']],
        verb: 'REPLICATE ' + count,
        sign: async () => { const r = await S.queueBirths({ request_id: uuid(), operator: op, count, dry_run: c.config.dry_run === true }); if (!r || !r.accepted) throw Error('Replication acknowledgement unavailable.'); return { message: r.accepted.count + ' QUEUED' }; },
      }));
      const held = c.order_held === true;
      return [stats, held ? K.alert('REPLICATE IS HELD', 'warning', 'info') : null, K.grid('minmax(0, 1fr) 284px', left, right), status,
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
      const before = { ceiling: cfg.ceiling, max_per_round: cfg.max_per_round, interval_secs: cfg.interval_secs, min_share_mw: cfg.min_share_mw };
      const draft = { ...before, ceiling: Math.max(cfg.ceiling, c.replicants || 0) }, takes = K.sec('IT TAKES', K.loading()), warn = K.col();
      const go = K.btn('', 'primary', () => ticket(ctx, {
        title: 'Replicant ceiling', rows: [['ceiling', before.ceiling + ' → ' + draft.ceiling, 'primary'], ['each round', before.max_per_round + ' → ' + draft.max_per_round], ['replicants', K.num(c.replicants)]], verb: 'SET ' + draft.ceiling,
        sign: async () => { await S.saveReplicationLimits(op, before, { ...draft }, ctx.alive); return { message: 'CEILING ' + draft.ceiling }; },
      }));
      function paint() {
        const more = Math.max(0, draft.ceiling - (c.replicants || 0)), fits = e && Number.isFinite(e.supportable_more) ? e.supportable_more : null;
        put(takes.lastChild, K.kv('MORE REPLICANTS', String(more), more ? 'primary' : ''), K.kv('POWER EACH', e ? power(e.connection_capacity_mw) : '—'), K.kv('FLOOR EACH', e ? power(e.min_share_mw) : '—'),
          K.kv('POWER FOR', fits == null ? '—' : fits + ' MORE', fits != null && more > fits ? 'warning' : ''), K.kv('ROUNDS', draft.max_per_round ? String(Math.ceil(more / draft.max_per_round)) : '—'),
          K.kv('EACH ROUND', K.clock(cfg.interval_secs)));
        warn.replaceChildren();
        if (fits != null && more > fits) warn.append(K.alert('POWER RUNS OUT AT ' + ((c.replicants || 0) + fits), 'warning', 'info'));
        go.textContent = (draft.ceiling >= before.ceiling ? 'RAISE TO ' : 'LOWER TO ') + draft.ceiling;
        K.disable(go, !op || (draft.ceiling === before.ceiling && draft.max_per_round === before.max_per_round));
      }
      paint();
      const left = K.stack(K.sec('NEW CEILING', K.step(draft.ceiling, 'New ceiling', v => { draft.ceiling = v; paint(); }, 0), K.kv('NOW', String(before.ceiling)), K.kv('REPLICANTS', K.num(c.replicants)),
        K.L('EACH ROUND', 'hint'), K.step(draft.max_per_round, 'Replicants each round', v => { draft.max_per_round = v; paint(); }, 0)),
        K.sec('FILL WITH', q.length ? K.table([['BEHAVIOUR', 46], ['NOW', 24], ['SHARE', 30]], q.map(x => [cut(labelOf(profiles, x.id), 18), String(x.n), x.share])) : K.empty('NO BEHAVIOUR HAS A SHARE'), K.link('EDIT IN BEHAVIOURS', '#armada/behaviours')));
      return [head('REPLICATE', '#armada/replicate', 'RAISE CEILING'), K.grid(2, left, K.stack(takes, warn)), K.row(K.sp(), K.btn('CANCEL', 'secondary', '#armada/replicate'), go)];
    }, 'READING REPLICATION');
  }

  /* ── Behaviours ───────────────────────────────────────────────────────── */
  const CAPS = [['raids', 'RAID'], ['refines', 'REFINE'], ['sweeps_alpha', 'SWEEP'], ['auto_defends', 'DEFEND'], ['explore_when_drained_only', 'EXPLORE WHEN DRAINED']];
  function behaviours(ctx, want) {
    ctx.load(() => S.armada(), a => {
      if (!a.profiles.length) return K.empty('NO BEHAVIOURS YET');
      const op = a.primary && a.primary.player_id, count = id => a.rows.filter(r => beh(r) === id).length;
      const p = a.profiles.find(x => x.id === want) || (want ? null : a.profiles[0]);
      const list = K.col(K.L('PROFILES', 'hint'), a.profiles.map(x => {
        const r = K.bxrow(K.L(cut(labelOf(a.profiles, x.id), 13), x === p ? 'primary' : ''), K.sp(), K.L(String(count(x.id)), 'hint'));
        if (x === p) r.classList.add('sx-on');
        const link = K.el('a'); link.href = '#armada/behaviours/' + encodeURIComponent(x.id); link.append(r);
        return link;
      }));
      if (!p) return K.grid('152px minmax(0, 1fr)', list, K.empty('NO SUCH BEHAVIOUR'));
      if (!p.document) return K.grid('152px minmax(0, 1fr)', list, K.alert('THIS BEHAVIOUR CANNOT BE READ IN FULL'));
      const doc = p.document, draft = JSON.parse(JSON.stringify(doc)), n = count(p.id), limits = doc.limits || {}, status = K.col();
      draft.capabilities = draft.capabilities || {}; draft.temperament = draft.temperament || {}; draft.defence = draft.defence || {};
      let weight = Number(p.replication_weight) || 0, newId = '';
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
      const changed = K.L('', 'warning'), idField = p.builtin ? K.input('New behaviour id', 'NEW ID', '', v => { newId = v.trim(); mark(); }) : null;
      if (idField) idField.style.width = '110px';
      const save = K.btn('', 'primary', () => {
        const d = diff(), wChanged = weight !== (Number(p.replication_weight) || 0);
        if (p.builtin && d.length && !/^[A-Za-z0-9_-]{1,64}$/.test(newId)) { put(status, K.alert('A BUILT-IN SAVES AS A COPY · NAME ITS ID')); return; }
        status.replaceChildren();
        ticket(ctx, {
          title: p.builtin && d.length ? 'New behaviour' : 'Save behaviour',
          rows: [['behaviour', p.builtin && d.length ? newId : labelOf(a.profiles, p.id)], ['replicants', p.builtin && d.length ? '0' : String(n)], ...d.slice(0, 7), ...(wChanged ? [['REPLICATE WEIGHT', (Number(p.replication_weight) || 0) + ' → ' + weight]] : [])],
          verb: p.builtin && d.length ? 'SAVE COPY' : 'SAVE TO ' + n,
          sign: async () => {
            if (d.length) {
              const next = JSON.parse(JSON.stringify(draft));
              if (p.builtin) { next.id = newId; next.label = String(doc.label || doc.id).split(' — ')[0] + ' copy'; }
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
        const c = diff().length + (weight !== (Number(p.replication_weight) || 0) ? 1 : 0);
        changed.textContent = c ? 'CHANGED · ' + c : '';
        save.textContent = p.builtin && diff().length ? 'SAVE AS COPY' : 'SAVE TO ' + n;
        K.disable(save, !op || !c);
      }
      const caps = K.grid(2, ...CAPS.map(([k, label]) => K.chk(label, draft.capabilities[k] === true, on => { draft.capabilities[k] = on; mark(); })));
      caps.classList.add('sx-close');
      if (CAPS.length % 2) caps.lastChild.style.gridColumn = '1 / -1';
      const builds = Array.isArray(doc.loadout) ? doc.loadout : [];
      const mid = K.sec(cut(labelOf(a.profiles, p.id), 18) + ' · ' + n, caps,
        K.L('GUARDS ON THE FIRST DEFENDER', 'hint'), K.step(draft.defence.guards_on_primary == null ? 0 : draft.defence.guards_on_primary, 'Guards on the first defender', v => { draft.defence.guards_on_primary = v; mark(); }, 0, 16),
        K.L('REPLICATE WEIGHT', 'hint'), K.step(weight, 'Replicate weight', v => { weight = v; mark(); }, 0, 100),
        K.L('BUILDS · ' + builds.length, 'hint'), builds.length ? builds.slice(0, 6).map(b => K.tight(K.sic(b.ambit), K.L(cut(K.up(b.type_name), 20)), K.sp(), K.L('×' + b.want, 'hint'))) : K.empty('NOTHING TO BUILD'));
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
      const right = K.sec('VARIANCE',
        K.col(K.tight(K.L('VARIATION · 0–' + tmax, 'hint'), K.sp(), tf), vbar),
        K.col(K.tight(K.L('MISTAKES · %', 'hint'), K.sp(), K.step(pct(t.mistake_rate), 'Mistakes, percent', v => { t.mistake_rate = v / 100; paintBars(); mark(); }, 0, Math.round(mmax * 100))), mbar),
        K.L('WAIT FROM · MS', 'hint'), K.step(t.hesitate_min_ms || 0, 'Shortest wait, milliseconds', v => { t.hesitate_min_ms = v; mark(); }, 0),
        K.L('WAIT TO · MS', 'hint'), K.step(t.hesitate_max_ms || 0, 'Longest wait, milliseconds', v => { t.hesitate_max_ms = v; mark(); }, 0),
        p.temperament_label ? K.tight(K.L(cut(K.up(p.temperament_label), 24), 'hint')) : null);
      mark();
      return [K.grid('152px minmax(0, 1fr) 190px', list, mid, right), status,
        K.row(changed, p.builtin ? K.B('BUILT-IN') : null, K.sp(), idField, K.btn('REVERT', 'secondary', ctx.refresh), save)];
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
      let sel = want ? (want.planet ? live.find(r => r.planet_id === want.planet) || { planet_id: want.planet, loose: true } : live.find(r => r.fleet_id === want.fleet) || { fleet_id: want.fleet, loose: true }) : onUs[0] || byUs[0] || null;
      const box = K.stack(), side = K.stack();
      const stateOf = r => (r.stale ? K.B('STALE', 'warning') : K.B(cut(K.up(r.status), 12), r.our_side === 'defender' ? 'destructive' : 'solid'));
      function table(rows, cols, cells) {
        return K.table(cols, rows.map(cells), { on: rows.indexOf(sel), onRow: i => { sel = rows[i]; paint(); }, doors: (r, i) => door(rows[i].planet_id || rows[i].fleet_id) });
      }
      function paintSide() {
        if (!sel) { put(side, K.sec('NO RAID', K.empty('NOTHING TO WATCH'))); return; }
        const title = sel.planet_id || sel.fleet_id, body = K.col(K.loading('READING THE PLANET')), status = K.col(), card = K.sec(title, body), turn = sel;
        const watch = K.btn('WATCH ON THE MAP', 'primary', () => openMap(ctx, sel.planet_id || sel.fleet_id));
        watch.style.alignSelf = 'stretch';
        put(side, card, status);
        (sel.planet_id ? S.raidState(sel.planet_id) : S.fleetState(sel.fleet_id)).then(v => {
          if (!ctx.alive() || turn !== sel) return;
          const s = v && v.snapshot;
          if (!s) { put(body, K.empty(cut(K.up((v && v.reason) || 'NO READING'), 40)), watch); return; }
          const structs = Array.isArray(s.structs) ? s.structs : [], def = structs.filter(x => x.side === 'defender' && !x.destroyed), att = structs.filter(x => x.side === 'attacker' && !x.destroyed);
          put(body, K.kv('PLANET', mapLink(ctx, s.planet_id)), K.kv('OWNER', s.owner ? who(s.owner, s.owner_name) : '—'), sel.attacker ? K.kv('BY', who(sel.attacker, nameOf(sel.attacker))) : null,
            K.kv('STATE', cut(K.up(s.raid_status || sel.status || '—'), 16)), K.kv('SHIELD', K.num(s.planetary_shield)), K.kv('ORE', K.num(s.stored_ore)), K.kv('DEFENDERS', String(def.length)), att.length ? K.kv('ATTACKERS', String(att.length), 'destructive') : null, watch);
          if (sel.fleet_id && sel.planet_id && (sel.our_side === 'attacker' || sel.our_side === 'both')) {
            const off = K.btn('CALL OFF', 'secondary', () => callOff(ctx, sel, op, status));
            off.style.alignSelf = 'stretch';
            body.append(K.disable(off, !op));
          }
        }).catch(e => { if (ctx.alive() && turn === sel) put(body, K.failed(e), watch); });
      }
      function paint() {
        const left = K.stack(
          K.sec('ON US · ' + onUs.length, onUs.length ? table(onUs, [['PLANET', 22], ['RAIDER', 26], ['SHIELD', 14], ['SINCE', 14], ['STATE', 24]], r => [mapLink(ctx, r.planet_id), r.attacker ? who(r.attacker, nameOf(r.attacker)) : '—',
            r.shield ? K.L(K.num(r.shield.planetary_shield), r.shield.defenses_secure === false ? 'warning' : '') : '—', K.L(K.ago(r.updated_ms), 'destructive'), stateOf(r)]) : K.empty('NO ONE IS RAIDING US')),
          K.sec('BY US · ' + byUs.length, byUs.length ? table(byUs, [['TARGET', 22], ['FLEET', 26], ['PROOF', 14], ['SINCE', 14], ['STATE', 24]], r => {
            const x = exp.find(e => e.fleet_id === r.fleet_id);
            return [mapLink(ctx, r.planet_id), r.attacker ? K.link(cut(K.up(nameOf(r.attacker)), 16), '#armada/roster/' + r.attacker) : mapLink(ctx, r.fleet_id), x ? (x.hashing ? 'WORKING' : x.returning ? 'DONE' : 'WAITING') : '—', K.ago(r.updated_ms),
              x && x.returning ? K.B('RETURNING', 'warning') : stateOf(r)];
          }) : K.empty('NO RAID OUT')),
          K.sec('24 HOURS', K.grid(4, K.col(K.L('WON', 'hint'), K.L(String(tally.won.length), 'primary')), K.col(K.L('LOST', 'hint'), K.L(String(tally.lost.length), tally.lost.length ? 'destructive' : '')),
            K.col(K.L('ORE TAKEN', 'hint'), K.L(K.num(tally.won.reduce((n, r) => n + (r.seized_ore || 0), 0)))), K.col(K.L('ORE LOST', 'hint'), K.L(K.num(tally.taken.reduce((n, r) => n + (r.seized_ore || 0), 0))))),
            unread ? K.tight(K.L(unread + ' NOT READ', 'warning'), K.sp(), K.link('HISTORY', '#lab/history')) : null));
        put(box, K.grid('minmax(0, 1fr) 216px', left, side));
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
      if (pv.refusal) { put(status, K.alert(cut(K.up(pv.refusal.words || 'NO RAID TO CALL OFF'), 90))); return; }
      if (pv.fleet !== raid.fleet_id || pv.planet !== raid.planet_id || !Array.isArray(pv.effect)) throw Error('The raid changed. Read Raids again.');
      status.replaceChildren();
      await ticket(ctx, {
        title: 'Call off raid', rows: [['fleet', raid.fleet_id], ['leaves', raid.planet_id], ...pv.effect.slice(0, 5).map(e => [e.label, String(e.value), e.warn ? 'warning' : '']), ['signs', pv.signs_words || '—']], verb: 'CALL OFF', tone: 'destructive',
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
      if (rest[0] === 'retune') return retune(ctx);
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
      return behaviours(ctx, rest[0]);
    }
    return raids(ctx);
  }
  Shell.register('armada', { about: 'Orders, roster, replicate, behaviours, raids', subs: SUBS, owns: part => OWNS[part] || null, render });
})();
