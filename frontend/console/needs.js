/* Structs Desktop — what needs you, from the triangle.
 *
 * The shell opens the floating panel and hands over the last `mcp_needs_you`
 * answer; this draws it at once, reads it again, and keeps it current while
 * the panel is open. Under the rows: what is running, what just happened, and
 * the one switch that holds every Order.
 *
 * A row has ONE act: the screen that fixes it. Each line under RUNNING is its
 * own read; a read that fails hides its line and nothing else.
 */
(function () {
  'use strict';
  const K = window.Kit, S = window.ConsoleServices, Shell = window.Shell;
  const said = v => (typeof v === 'string' && v.trim() ? v.trim() : '');
  const el = (text, t) => { const l = K.L(K.up(text), t); l.classList.add('el'); return l; };

  const toMap = async id => Shell.map(id);
  /* What a row is → its mark and its verb. The screen that fixes it is the menu's table (ConsoleMenu.needRoute). */
  const KIND = {
    raid_on_us: ['raid', 'accent-destructive', 'RESPOND'],
    response: ['counter', 'accent-destructive', 'RESPOND'],
    unguarded: ['defend', 'text-warning', 'GUARD'],
    raid_advise: ['raid', 'text-warning', 'RAID'],
    agent: ['computer', 'text-warning', 'ANSWER'],
    join: ['member', 'text-warning', 'REVIEW'],
    dark: ['unpowered', 'text-warning', 'FEED'],
    rally: ['beacon', 'accent-destructive', 'ANSWER'],
    war_plan: ['guild', 'text-warning', 'OPEN'],
  };
  const ROOM = { military: '#armada', industry: '#energy', galaxy: '#guild', system: '#settings', now: '#armada' };
  /* Where a status line's door leads in this window. */
  function doorHash(door) {
    const id = said(door && door.id), kind = said(door && door.kind);
    if (kind === 'map') return null;
    if (kind === 'section') {
      const root = id.split('/')[0];
      if (root === 'power') return '#energy/power';
      if (root === 'system') return '#settings/status';
      if (root === 'armada') return '#' + id;
      if (root === 'orders') return '#armada/orders';
      return '#settings/status';
    }
    return null;
  }
  function rowAct(row) {
    const k = KIND[row.kind], route = window.ConsoleMenu.needRoute(row);
    const open = route.startsWith('map/') ? () => toMap(route.slice(4)) : () => Shell.go('#' + route);
    if (said(row.route)) return ['attention', 'text-warning', 'FIX', open];
    if (row.kind === 'agent' && asking(row)) return [k[0], k[1], k[2], () => answer(row)];
    if (k) return [k[0], k[1], route.startsWith('map/') ? 'MAP' : k[2], open];
    return ['attention', 'text-warning', 'OPEN', open];
  }
  /* A question an agent or a policy is waiting on: the whole message and every choice, answered here. */
  const asking = row => { const a = (row.plan && row.plan.act === 'answer' && row.plan.args) || null; return a && said(a.directive_id) ? a : null; };
  function answer(row) {
    const a = asking(row), choices = Array.isArray(a.choices) && a.choices.length ? a.choices : [{ label: 'OK', value: 'ok' }];
    Shell.float({
      w: 300, h: 260, scrim: true,
      render(fit, close) {
        const status = K.col(), body = K.T(said(a.message) || said(row.reason)); body.classList.add('sx-body-text');
        const send = async (value, cancelled, btn) => {
          if (btn) K.disable(btn, true);
          status.replaceChildren(K.loading('SENDING'));
          try { await S.answerAgent(a.directive_id, value, cancelled); close(); if (Shell.refreshCounts) Shell.refreshCounts(); }
          catch (e) { status.replaceChildren(K.failed(e)); if (btn) K.disable(btn, false); }
        };
        const picks = choices.slice(0, 6).map((c, i) => { const b = K.btn(K.up(said(c && c.label) || String(c)), i ? 'secondary' : 'primary', () => send(c && c.value !== undefined ? c.value : c, false, b)); return b; });
        fit.append(K.sec(K.up(said(a.title) || said(row.title) || 'AGENT ASKS'), body), status, K.sp(), K.row(K.link('DISMISS', () => send(null, true)), K.sp(), ...picks));
        if (picks[0]) picks[0].focus();
      },
    });
  }
  function item(icon, color, title, sub, verb, act, onFail) {
    const text = K.col(el(title), sub ? el(sub, 'hint') : null);
    text.style.flex = '1'; text.style.minWidth = '0'; text.style.gap = '0';
    const r = K.bxrow(K.ibox(icon, color), text, K.link(verb, () => Promise.resolve().then(act).catch(e => { if (onFail) onFail(e); })));
    r.style.minHeight = '30px';
    return r;
  }
  const rowsOf = d => (Array.isArray(d) ? d : (d && (d.rows || d.items)) || []).filter(r => r && typeof r === 'object');
  const stamp = ms => { const d = new Date(ms); return Number.isFinite(ms) && ms > 0 ? String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0') : '—'; };
  function sentence(line) {
    const actor = said(line.actor), who = actor === 'ORDER' ? said(line.order) || 'Order' : actor === 'YOU' ? 'You' : actor ? actor[0] + actor.slice(1).toLowerCase() : '';
    return stamp(Number(line.t_ms)) + ' · ' + [who, said(line.words)].filter(Boolean).join(' ');
  }

  function view(fit, given) {
    const head = K.L('NEEDS YOU', 'warning'), list = K.stack(), running = K.col(), recent = K.col(), status = K.col(), hold = K.el('span');
    list.style.gap = 'var(--spacing-xs)';
    fit.append(head, list, running, recent, status, K.sp(), K.row(K.link('ALL EVENTS', () => Shell.go('#lab/history')), K.sp(), hold));
    const alive = () => fit.isConnected;
    let guildRaids = 0, unlisten = null, token = 0;
    const fail = e => { if (alive()) status.replaceChildren(K.failed(e)); };

    function drawNeeds(data) {
      const rows = rowsOf(data), lines = Array.isArray(data && data.status) ? data.status : [];
      const n = typeof (data && data.count) === 'number' ? data.count : rows.length;
      head.textContent = 'NEEDS YOU · ' + n;
      guildRaids = rows.filter(r => r.kind === 'rally').length;
      const out = rows.map(r => { const [icon, color, verb, act] = rowAct(r); return item(icon, color, r.title || r.kind || 'NEEDS YOU', r.reason || r.detail || '', verb, act, fail); });
      for (const s of lines) {
        const hash = doorHash(s && s.door);
        const act = s && s.door && s.door.kind === 'map' ? () => toMap(s.door.id) : () => Shell.go(hash || ROOM[s.room] || '#armada');
        out.push(item(s.room === 'industry' ? 'unpowered' : 'info', 'text-warning', s.title || 'STATUS', s.words || '', K.up(said(s.door && s.door.label) || 'OPEN'), act, fail));
      }
      list.replaceChildren(...(out.length ? out : [K.empty('NOTHING NEEDS YOU')]));
      if (Shell.state && Shell.state.counts && Shell.state.counts.needs !== n && Shell.refreshCounts) Shell.refreshCounts();
    }
    async function readNeeds(first) {
      const mine = ++token;
      if (first && given == null) list.replaceChildren(K.loading('READING'));
      try {
        const data = await S.needsYou();
        if (!alive() || mine !== token) return;
        drawNeeds(data);
      } catch (e) {
        if (!alive() || mine !== token) return;
        if (given == null || !first) list.replaceChildren(K.failed(e, () => readNeeds(true)));
      }
    }

    /* RUNNING: three reads, each its own line. */
    const line = { orders: null, proofs: null, raids: null };
    function drawRunning() {
      const kids = [line.orders, line.proofs, line.raids].filter(Boolean);
      running.replaceChildren(...(kids.length ? [K.L('RUNNING', 'hint'), ...kids] : []));
    }
    let live = [];
    async function readOrders() {
      try {
        const d = await S.orders();
        if (!alive()) return;
        const orders = Array.isArray(d && d.orders) ? d.orders : [];
        const count = s => orders.filter(o => o.state === s).length;
        const c = d && d.counts && typeof d.counts.running === 'number' ? d.counts : { running: count('running'), holding: count('holding'), blocked: count('blocked') };
        live = orders.filter(o => o && o.id && o.state !== 'holding');
        line.orders = K.kv('ORDERS', K.num(c.running) + (c.holding ? ' · ' + K.num(c.holding) + ' HELD' : '') + (c.blocked ? ' · ' + K.num(c.blocked) + ' BLOCKED' : ''), c.blocked ? 'warning' : null);
      } catch (e) { if (!alive()) return; line.orders = null; live = []; }
      hold.replaceChildren(...(live.length ? [K.link('HOLD ALL ORDERS', holdAll, 'destructive')] : []));
      drawRunning();
    }
    async function readProofs() {
      try {
        const d = await S.proofTasks();
        if (!alive()) return;
        const tasks = Array.isArray(d && d.tasks) ? d.tasks : [];
        const c = d && d.counts && typeof d.counts.running === 'number' ? d.counts : { running: tasks.filter(t => t.status === 'running').length, waiting: tasks.filter(t => ['waiting', 'starting'].includes(t.status)).length };
        line.proofs = K.kv('PROOFS', K.num(c.running) + ' · ' + K.num(c.waiting) + ' WAITING');
      } catch (e) { if (!alive()) return; line.proofs = null; }
      drawRunning();
    }
    async function readRaids() {
      try {
        const d = await S.raids();
        if (!alive()) return;
        const raids = Array.isArray(d && d.raids) ? d.raids.filter(r => r && r.live) : [];
        const out = raids.filter(r => r.our_side === 'attacker' || r.our_side === 'both').length, on = raids.filter(r => r.our_side === 'defender' || r.our_side === 'both').length;
        line.raids = K.kv('RAIDS', K.num(out) + ' OUT · ' + K.num(on) + ' ON US' + (guildRaids ? ' · ' + K.num(guildRaids) + ' ON THE GUILD' : ''), on || guildRaids ? 'destructive' : null);
      } catch (e) { if (!alive()) return; line.raids = null; }
      drawRunning();
    }
    async function readRecent() {
      try {
        const d = await S.recentActivity(12);
        if (!alive()) return;
        const lines = (Array.isArray(d && d.lines) ? d.lines : []).filter(l => l && said(l.words)).sort((a, b) => (Number(b.t_ms) || 0) - (Number(a.t_ms) || 0)).slice(0, 3);
        recent.replaceChildren(...(lines.length ? [K.L('JUST NOW', 'hint'), ...lines.map(l => K.T(sentence(l)))] : []));
      } catch (e) { if (!alive()) return; recent.replaceChildren(); }
    }

    /* Hold every Order that is not already holding: one ticket, one hold each, in turn. */
    async function holdAll() {
      const orders = live.slice();
      if (!orders.length) return;
      status.replaceChildren();
      const names = orders.map(o => K.up(o.name || o.id));
      await Shell.ticket({
        title: 'HOLD ALL ORDERS',
        rows: [['ORDERS', String(orders.length), 'warning'], ...names.slice(0, 6).map((n, i) => [String(i + 1), n]), ...(names.length > 6 ? [['AND', (names.length - 6) + ' MORE']] : [])],
        verb: 'HOLD ALL', tone: 'destructive',
        async sign() {
          const account = await S.accountContext(), operator = account && account.player_id;
          if (!operator) throw Error('Account unavailable.');
          let held = 0;
          for (const order of orders) {
            try { await S.changeOrder({ action: 'hold', order, operator }); held++; }
            catch (e) { throw Error((held ? held + ' held, then: ' : '') + String((e && e.message) || e)); }
          }
          return { message: held + (held === 1 ? ' ORDER HELD' : ' ORDERS HELD') };
        },
      });
      /* The ticket is a float of its own; re-read whether or not it signed. */
      if (alive()) { readOrders(); readRecent(); }
    }

    if (given != null) { try { drawNeeds(given); } catch (e) { list.replaceChildren(K.loading('READING')); } }
    readNeeds(true).then(() => { if (alive()) readRaids(); });
    readOrders(); readProofs(); readRecent();

    /* The backend says when the rows change; the listener ends with the panel. */
    try {
      const ev = window.__TAURI__ && window.__TAURI__.event;
      if (ev && ev.listen) {
        Promise.resolve(ev.listen('needs-you-changed', () => {
          if (!alive()) { if (unlisten) { unlisten(); unlisten = null; } return; }
          readNeeds(false);
        })).then(u => { unlisten = u; if (!alive() && unlisten) { unlisten(); unlisten = null; } }).catch(() => null);
      }
    } catch (e) { /* no event bridge: the panel still reads on open */ }
  }

  /* A question an agent or a policy is waiting on arrives as a directive as well as a row: this window
     shows what needs you at once. Once per question; the app repeats the event while a new window loads. */
  const asked = new Set();
  function onDirective(e) {
    const d = e && e.payload;
    if (!d || d.mode !== 'prompt' || !said(d.directive_id) || asked.has(d.directive_id) || !Shell) return;
    asked.add(d.directive_id);
    Promise.resolve(Shell.refreshCounts && Shell.refreshCounts()).catch(() => null).then(() => {
      const icon = document.getElementById('sx-alerts');
      if (icon && !icon.classList.contains('sx-on')) Shell.needs();
    });
  }
  try {
    const ev = window.__TAURI__ && window.__TAURI__.event;
    if (Shell && ev && ev.listen) Promise.resolve(ev.listen('mcp_ui_directive', onDirective)).catch(() => null);
  } catch (e) { /* no event bridge: the row is still in the panel */ }

  if (Shell) Shell.needsView = view;
  window.NeedsView = view;
})();
