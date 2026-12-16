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
    invite: ['guild', 'text-warning', 'REVIEW'],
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
    /* FEED is said only where the row opens the station that is fed; a row that opens the player says OPEN. */
    if (row.kind === 'dark' && !route.startsWith('energy/')) return [k[0], k[1], 'OPEN', open];
    if (row.kind === 'dark' && route.startsWith('energy/allocations/new')) return [k[0], k[1], 'ADD POWER', open];
    /* REVIEW an invitation; one of yours that could not be carried out says RETRY (the backend's own word). */
    if (row.kind === 'invite') return [k[0], k[1], K.up(said(row.plan && row.plan.label) || k[2]), open];
    if (k) return [k[0], k[1], route.startsWith('map/') ? 'MAP' : k[2], open];
    return ['attention', 'text-warning', 'OPEN', open];
  }
  /* A question an agent or a policy is waiting on: the whole message and every choice, answered here. */
  const asking = row => { const a = (row.plan && row.plan.act === 'answer' && row.plan.args) || null; return a && said(a.directive_id) ? a : null; };
  function answer(row) {
    const a = asking(row), choices = Array.isArray(a.choices) && a.choices.length ? a.choices : [{ label: 'OK', value: 'ok' }];
    Shell.float({
      w: 300, h: 260, scrim: true, label: said(a.title) || said(row.title) || 'A question for you',
      render(fit, close) {
        const status = K.col(), body = K.P(said(a.message) || said(row.reason));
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
  /* One need: the whole row is the way in. Its mark and edge say how bad, the line under the title says why
     in plain words, and at the right how long it has waited and what pressing it does. */
  const URGENT = new Set(['accent-destructive']);
  function item(icon, color, title, sub, verb, act, onFail, since, ids) {
    /* A planet the backend's words name by id is said by its name; the id stays on the row's title and in its accessible name. */
    const tip = [ids, K.places.tip([title, sub].filter(Boolean).join(' '))].filter(Boolean).join(', ');
    title = K.places.words(title); sub = sub ? K.places.words(sub) : sub;
    const why = sub ? K.L(K.up(sub), 'hint') : null;
    if (why) { why.style.whiteSpace = 'normal'; why.style.overflowWrap = 'anywhere'; }
    const head = K.L(K.up(title)); head.style.whiteSpace = 'normal'; head.style.overflowWrap = 'anywhere';
    const text = K.col(head, why);
    text.style.flex = '1'; text.style.minWidth = '0'; text.style.gap = '0';
    const age = Number(since) > 0 ? K.L(K.ago(Number(since)), 'hint') : null;
    const side = K.col(K.L(verb, 'accent'), age); side.style.flex = 'none'; side.style.gap = '0'; side.style.alignItems = 'flex-end';
    const r = K.el('a', 'bx sx-row ' + (URGENT.has(color) ? 'sx-bad' : 'sx-warn'));
    r.href = '#'; r.setAttribute('role', 'button'); r.dataset.verb = verb;
    r.setAttribute('aria-label', [URGENT.has(color) ? 'Urgent' : '', title, sub, tip, age ? 'waiting ' + age.textContent : '', verb].filter(Boolean).join(', '));
    if (tip) r.title = tip;
    K.add(r, [K.ibox(icon, color), text, URGENT.has(color) ? K.B('URGENT', 'destructive') : null, side]);
    r.addEventListener('click', e => { e.preventDefault(); Promise.resolve().then(act).catch(err => { if (onFail) onFail(err); }); });
    r.style.minHeight = '30px'; r.style.height = 'auto'; r.style.padding = '2px var(--spacing-sm)';
    return r;
  }
  /* Why, in the player's words. The backend now says it plainly ("1-4384 has no power · station 4-1 · share 7.38KW");
     an older answer ("share 7.38KW · 1-4384 dark") is put the same way here. */
  function reasonOf(row) {
    const raw = said(row.reason) || said(row.detail);
    if (row.kind !== 'dark') return raw;
    const station = said(row.plan && row.plan.args && row.plan.args.substation_id) || said(row.subject && row.subject.id);
    const m = /^share\s+(\S+)\s+·\s+(.+?)\s+dark$/i.exec(raw);
    if (!m) return raw;
    const many = /[,+]|\b\d+ replicants\b|\bmore\b/i.test(m[2]);
    return m[2] + (many ? ' HAVE NO POWER' : ' HAS NO POWER') + (station ? ' · STATION ' + station : '') + ' · SHARE ' + m[1];
  }
  /* A player with no power, by NAME. The row carries who is dark (plan.args.dark: [{id, name?, ours}]); a name the
     row does not carry is looked up once through the cards the dossier and the map use, and kept. The id stays
     beside the name. */
  const NAMES = new Map();
  const darkOf = r => (r && r.kind === 'dark' && r.plan && r.plan.args && Array.isArray(r.plan.args.dark) ? r.plan.args.dark.filter(d => d && /^1-\d{1,9}$/.test(String(d.id || ''))) : []);
  const darkName = d => said(d.name) || NAMES.get(d.id) || '';
  function darkTitle(r) {
    const list = darkOf(r);
    if (!list.length) return null;
    const first = list[0], name = darkName(first), who = first.ours || !name ? name : Shell.named(name, first.id);
    /* By NAME (the id is on the row's title and in its spoken name); the id alone only while no name is known. */
    return (who && who !== first.id ? who : (list.length === 1 && !first.ours ? 'PLAYER ' : '') + first.id) + (list.length > 1 ? ' + ' + (list.length - 1) + ' MORE' : '');
  }
  /* What is wrong, as state: NO POWER · NEEDS 7.9KW · SHARE 7.4KW FROM STATION 4-1 (the share is what that
     station gives each player on it). */
  function darkState(r) {
    const a = r.plan.args, station = said(a.substation_id), share = Number(a.share_mw), need = Number(a.need_share_mw);
    const w = v => K.watts(v).textContent;
    return ['NO POWER', need > 0 && share >= 0 && need > share ? 'NEEDS ' + w(need) : '', Number.isFinite(share) && station ? 'SHARE ' + w(share) + ' FROM STATION ' + station : station ? 'STATION ' + station : ''].filter(Boolean).join(' · ');
  }
  async function learnNames(rows, redraw) {
    const want = [...new Set(rows.flatMap(darkOf).filter(d => !darkName(d)).map(d => d.id))].slice(0, 12);
    if (!want.length || !S.objectSummaries) return;
    try {
      const cards = await S.objectSummaries(want);
      let got = 0;
      for (const c of (cards && cards.refs) || []) if (c && want.includes(c.id) && said(c.title) && !said(c.title).includes(c.id) && !/^player\b/i.test(said(c.title))) { NAMES.set(c.id, said(c.title)); got++; }
      /* A card that says no name ("PLAYER 1-4384"): the player's own record does (the rail reads its name the same way). */
      if (S.playerProfile) await Promise.all(want.filter(id => !NAMES.get(id)).map(async id => {
        try { const p = await S.playerProfile(id), pl = p && ((p.entity && p.entity.Player) || p.player || p), n = said(pl && (pl.name || pl.username || pl.callsign)); if (n && n !== id) { NAMES.set(id, n); got++; } } catch (e) { /* the id stands in */ }
      }));
      for (const id of want) if (!NAMES.has(id)) NAMES.set(id, '');   /* asked once */
      if (got) redraw();
    } catch (e) { /* the id stands in */ }
  }
  /* The person a need names (its subject is a player), if any. */
  function personOf(r) {
    /* One player with no power: the need is about that player. */
    const dark = darkOf(r);
    if (dark.length === 1) return { kind: 'player', id: dark[0].id, label: darkName(dark[0]) };
    if (r && r.subject && r.subject.kind === 'player' && /^1-\d{1,9}$/.test(String(r.subject.id || ''))) return r.subject;
    /* One player asking to join: named in the plan and in the title ("Mira · 1-55"). */
    const ids = r && r.kind === 'join' && r.plan && r.plan.args && Array.isArray(r.plan.args.player_ids) ? r.plan.args.player_ids : [];
    if (ids.length !== 1 || !/^1-\d{1,9}$/.test(String(ids[0]))) return null;
    const t = said(r.title), cut = t.lastIndexOf(' · ' + ids[0]);
    return { kind: 'player', id: String(ids[0]), label: cut > 0 ? t.slice(0, cut) : '' };
  }
  /* A need's words as they may be shown: while names are hidden, another player's name gives way to their id
     (your own players, on a power row, keep theirs). */
  function shown(text, r) {
    const who = personOf(r), name = who && said(who.label);
    if (!text || !name || r.kind === 'power' || !(Shell && Shell.hideNames && Shell.hideNames())) return text;
    const as = Shell.named(name, who.id);
    return String(text).split(name).join(as).split(as + ' · ' + as).join(as);
  }
  /* An Order's one state word. Armada owns the rule (it exports it as Shell.orderState once its file has loaded);
     the same rule stands here for a window that has not loaded Armada: a hold on it is HELD, its switch off is OFF. */
  function orderWord(o) {
    try { const f = Shell && Shell.orderState; if (typeof f === 'function') { const w = f(o); return K.up(Array.isArray(w) ? w[0] : w); } } catch (e) { /* the local rule */ }
    if (o.state === 'blocked') return /\bwaiting for\b/i.test(o.blocked_detail || '') ? 'WAITING' : 'BLOCKED';
    if (o.state === 'holding') return o.hold ? 'HELD' : 'OFF';
    return 'RUNNING';
  }
  const rowsOf = d => (Array.isArray(d) ? d : (d && (d.rows || d.items)) || []).filter(r => r && typeof r === 'object');
  const stamp = ms => { const d = new Date(ms); return Number.isFinite(ms) && ms > 0 ? String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0') : '—'; };
  function sentence(line) {
    const actor = said(line.actor), who = actor === 'ORDER' ? said(line.order) || 'Order' : actor === 'YOU' ? 'You' : actor ? actor[0] + actor.slice(1).toLowerCase() : '';
    return stamp(Number(line.t_ms)) + ' · ' + [who, said(line.words)].filter(Boolean).join(' ');
  }

  function view(fit, given, want) {
    let focusHold = !!(want && want.focus === 'hold');
    const head = K.heading(K.L('NEEDS YOU', 'warning'), 2), list = K.stack(), running = K.col(), recent = K.col(), status = K.col(), hold = K.row();
    list.style.gap = 'var(--spacing-xs)';
    /* ALL EVENTS reads on with what just happened; HOLD ALL ORDERS is the one act here that stops things, and
       stands alone under a rule at the foot. */
    const events = () => K.link('ALL EVENTS', () => Shell.go('#lab/history'));
    recent.append(K.tight(K.L('JUST NOW', 'hint'), K.sp(), events()));
    hold.classList.add('sx-set-apart'); hold.hidden = true;
    fit.append(head, list, running, recent, status, K.sp(), hold);
    const alive = () => fit.isConnected;
    let guildRaids = 0, unlisten = null, token = 0;
    const fail = e => { if (alive()) status.replaceChildren(K.failed(e)); };

    function drawNeeds(data, again) {
      const rows = rowsOf(data), lines = Array.isArray(data && data.status) ? data.status : [];
      if (!again) learnNames(rows, () => { if (alive()) drawNeeds(data, true); });
      const n = typeof (data && data.count) === 'number' ? data.count : rows.length;
      head.textContent = 'NEEDS YOU · ' + n;
      guildRaids = rows.filter(r => r.kind === 'rally').length;
      const out = rows.map(r => {
        const [icon, color, verb, act] = rowAct(r), who = personOf(r);
        const dark = darkTitle(r);
        const row = dark ? item(icon, color, dark, darkState(r), verb, act, fail, r.since_ms, darkOf(r).map(d => (darkName(d) ? darkName(d) + ' · ' : '') + d.id).join(', ')) : item(icon, color, shown(r.title || r.kind || 'NEEDS YOU', r), shown(reasonOf(r), r), verb, act, fail, r.since_ms);
        if (!who) return row;
        /* A need that names a person: the row is still the way in, and it ends with that person's doors. */
        const doors = K.add(K.el('span', 'sx-doors'), [K.personDoors(who.id, r.planet_id || (r.plan && r.plan.args && r.plan.args.planet_id), who.label)]);
        row.style.flex = '1'; row.style.minWidth = '0';
        return K.tight(row, doors);
      });
      /* A status line is not a need: it is counted and tagged on its own (the badge counts needs alone), and it is
         drawn quiet, so two kinds of card are never taken for two needs. */
      const notes = lines.filter(s => s && typeof s === 'object').map(s => {
        const hash = doorHash(s && s.door);
        const act = s && s.door && s.door.kind === 'map' ? () => toMap(s.door.id) : () => Shell.go(hash || ROOM[s.room] || '#armada');
        const r = item(s.room === 'industry' ? 'unpowered' : 'info', 'text-hint', s.title || 'STATUS', s.words || '', K.up(said(s.door && s.door.label) || 'OPEN'), act, fail);
        r.classList.remove('sx-warn'); r.classList.add('sx-quiet'); r.dataset.status = '1';
        r.setAttribute('aria-label', 'Status, ' + r.getAttribute('aria-label'));
        return r;
      });
      const tag = notes.length ? K.heading(K.L('STATUS · ' + notes.length, 'hint'), 3) : null;
      if (tag) tag.dataset.statusTag = '1';
      list.replaceChildren(...(out.length ? out : [K.empty('NOTHING NEEDS YOU')]), ...(tag ? [tag, ...notes] : []));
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
    let live = [], idle = [];
    async function readOrders() {
      try {
        const d = await S.orders();
        if (!alive()) return;
        const orders = Array.isArray(d && d.orders) ? d.orders : [];
        /* ONE word per Order, the same word Armada ▸ Orders shows on its row; every figure says what it counts. */
        const t = { RUNNING: 0, WAITING: 0, HELD: 0, OFF: 0, BLOCKED: 0 };
        for (const o of orders) if (o && o.id) { const w = orderWord(o); t[w] = (t[w] || 0) + 1; }
        live = orders.filter(o => o && o.id && o.state !== 'holding');
        idle = orders.filter(o => o && o.id && o.state === 'holding');
        const words = orders.length ? [K.num(t.RUNNING + t.WAITING) + ' RUNNING', ...Object.keys(t).filter(k => k !== 'RUNNING' && k !== 'WAITING' && t[k]).map(k => K.num(t[k]) + ' ' + k)].join(' · ')
          : (() => { const c = (d && d.counts) || {}; return typeof c.running === 'number' ? K.num(c.running) + ' RUNNING' + (c.holding ? ' · ' + K.num(c.holding) + ' NOT RUNNING' : '') + (c.blocked ? ' · ' + K.num(c.blocked) + ' BLOCKED' : '') : '—'; })();
        line.orders = K.kv('ORDERS', words, t.BLOCKED ? 'warning' : null);
        /* The label keeps its word; the tally beside it wraps. */
        line.orders.lastChild.classList.add('sx-whole'); line.orders.firstChild.classList.remove('el'); line.orders.firstChild.style.flex = 'none'; line.orders.style.alignItems = 'flex-start';
      } catch (e) { if (!alive()) return; line.orders = null; live = []; idle = []; }
      /* The same words as the button on Armada ▸ Orders: what it does and how many it stops. */
      hold.replaceChildren(...(live.length ? [K.sp(), K.btn('HOLD ALL · STOPS ' + K.num(live.length), 'destructive', holdAll)] : []));
      hold.hidden = !live.length;
      /* Asked for by name (the menu's "Hold all Orders"): the keys go to the act, and it is brought into view. */
      if (focusHold && live.length) { focusHold = false; const b = hold.lastChild; setTimeout(() => { if (b.isConnected) { if (b.scrollIntoView) b.scrollIntoView({ block: 'nearest' }); b.focus(); } }, 0); }
      drawRunning();
    }
    async function readProofs() {
      try {
        const d = await S.proofTasks();
        if (!alive()) return;
        const tasks = Array.isArray(d && d.tasks) ? d.tasks : [];
        const c = d && d.counts && typeof d.counts.running === 'number' ? d.counts : { running: tasks.filter(t => t.status === 'running').length, waiting: tasks.filter(t => ['waiting', 'starting'].includes(t.status)).length };
        line.proofs = K.kv('PROOFS', K.num(c.running) + ' RUNNING · ' + K.num(c.waiting) + ' WAITING');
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
        /* JUST NOW is said only of the last two minutes; older lines are the LATEST, each with its time. Every id in a
           line is said by name (K.sentence, the wording Intel ▸ History uses), in the label face. */
        const newest = Number(lines[0] && lines[0].t_ms) || 0, fresh = newest > 0 && Date.now() - newest < 120000;
        recent.replaceChildren(K.tight(K.L(fresh ? 'JUST NOW' : 'LATEST' + (newest ? ' · ' + K.ago(newest) + ' AGO' : ''), 'hint'), K.sp(), events()), ...lines.map(l => {
          const row = K.sentence(K.places.words(sentence(l)), null, (d && d.names) || {});
          row.dataset.recent = '1';
          return row;
        }));
      } catch (e) { if (!alive()) return; recent.replaceChildren(K.tight(K.sp(), events())); }
    }

    /* Hold every Order that is not already holding: one ticket, one hold each, in turn. */
    async function holdAll() {
      const orders = live.slice();
      if (!orders.length) return;
      status.replaceChildren();
      const names = orders.map(o => K.up(o.name || o.id));
      await Shell.ticket({
        title: 'HOLD ALL ORDERS',
        /* What stops, each by name (every one: the rows scroll), then what the hold leaves as it is. */
        rows: [['STOPS', orders.length + (orders.length === 1 ? ' ORDER' : ' ORDERS'), 'warning'], ...names.map(n => [n, 'HOLDS', 'warning']),
          idle.length ? ['KEEPS ITS STATE', idle.length + (idle.length === 1 ? ' ORDER · ' : ' ORDERS · ') + idle.map(o => K.up(o.name || o.id)).join(' · ')] : null,
          ['STILL RUNS', 'ACTS YOU PRESS · AGENT ACTS']],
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
