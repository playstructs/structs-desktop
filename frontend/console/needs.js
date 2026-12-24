/* Structs Desktop — what needs you, from the triangle.
 *
 * The shell opens the floating panel and hands over the last `mcp_needs_you`
 * answer; this draws it at once, reads it again, and keeps it current while
 * the panel is open. Under the rows: what is running, what just happened, and
 * the one switch that holds every Order.
 *
 * A row has ONE act: the ticket that answers it, opened in place (E), or the
 * screen that fixes it where the answer is a form or the map. Each line under
 * RUNNING is its own read; a read that fails hides its line and nothing else.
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
    /* E: the needs a loss or a deadline raises. */
    rent_ending: ['transfers', 'text-warning', 'RENEW'],
    over_power: ['unpowered', 'text-warning', 'INFUSE'],
    went_off: ['alert', 'text-warning', 'POWER ON'],
    cmd_ship_down: ['cmd-post', 'accent-destructive', 'ACTIVATE'],
    structs_lost: ['wreckage', 'text-warning', 'REBUILD'],
    drained: ['planet', 'text-warning', 'EXPLORE'],
    reactor_jailed: ['unpowered', 'accent-destructive', 'MOVE'],
    chain_invite: ['guild', 'text-warning', 'ACCEPT'],
    power_ask: ['unpowered', 'text-warning', 'ADD POWER'],
  };
  const ROOM = { military: '#armada', industry: '#energy', galaxy: '#guild', system: '#settings', now: '#armada' };
  /* Where a status line's door leads in this window. */
  function doorHash(door) {
    const id = said(door && door.id), kind = said(door && door.kind);
    if (kind === 'map') return null;
    if (kind === 'section') {
      const root = id.split('/')[0];
      if (root === 'power') return '#energy/network';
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
    /* E: the row's answer as its ticket, in place. */
    const t = ticketOf(row);
    if (t) return [k ? k[0] : 'attention', k ? k[1] : 'text-warning', t[0], async () => { await t[1](); after(); }];
    if (row.kind === 'cmd_ship_down' && k) return [k[0], k[1], 'BUILD', open];
    /* FEED is said only where the row opens the station that is fed; a row that opens the player says OPEN. */
    if (row.kind === 'dark' && !route.startsWith('energy/')) return [k[0], k[1], 'OPEN', open];
    if (row.kind === 'dark' && /^energy\/(allocations\/new|capacity\/give)/.test(route)) return [k[0], k[1], 'ADD POWER', open];
    /* REVIEW an invitation; one of yours that could not be carried out says RETRY (the backend's own word). */
    if (row.kind === 'invite') return [k[0], k[1], K.up(said(row.plan && row.plan.label) || k[2]), open];
    if (k) return [k[0], k[1], route.startsWith('map/') && !['structs_lost', 'cmd_ship_down'].includes(row.kind) ? 'MAP' : k[2], open];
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
  /* An urgent need (#86): its act is a real button inside the row (the row is a box then, not a link, so no button
     sits inside a link), URGENT and the age under it; `btn` is that button's mod (the panel's first urgent act is its
     one primary button). */
  function item(icon, color, title, sub, verb, act, onFail, since, ids, btn) {
    /* A planet the backend's words name by id is said by its name; the id stays on the row's title and in its accessible name. */
    const tip = [ids, K.places.tip([title, sub].filter(Boolean).join(' '))].filter(Boolean).join(', ');
    title = K.places.words(title); sub = sub ? K.places.words(sub) : sub;
    const why = sub ? K.L(K.up(sub), 'hint') : null;
    if (why) { why.style.whiteSpace = 'normal'; why.style.overflowWrap = 'anywhere'; }
    const head = K.L(K.up(title)); head.style.whiteSpace = 'normal'; head.style.overflowWrap = 'anywhere';
    const text = K.col(head, why);
    text.style.flex = '1'; text.style.minWidth = '0'; text.style.gap = '0';
    const age = Number(since) > 0 ? K.L(K.ago(Number(since)), 'hint') : null;
    const spoken = [URGENT.has(color) ? 'Urgent' : '', title, sub, tip, age ? 'waiting ' + age.textContent : '', verb].filter(Boolean).join(', ');
    const run = () => Promise.resolve().then(act).catch(err => { if (onFail) onFail(err); });
    if (btn && URGENT.has(color)) {
      const b = K.btn(verb, btn, run);
      b.setAttribute('aria-label', spoken); b.dataset.verb = verb;
      const under = K.tight(K.B('URGENT', 'destructive'), age); under.style.gap = 'var(--spacing-sm)';
      const side = K.col(b, under); side.style.flex = 'none'; side.style.gap = '2px'; side.style.alignItems = 'flex-end';
      const r = K.el('div', 'bx sx-row sx-bad sx-urgent');
      r.dataset.verb = verb;
      if (tip) r.title = tip;
      K.add(r, [K.ibox(icon, color), text, side]);
      r.style.minHeight = '30px'; r.style.height = 'auto'; r.style.padding = '2px var(--spacing-sm)';
      return r;
    }
    const side = K.col(K.L(verb, 'accent'), age); side.style.flex = 'none'; side.style.gap = '0'; side.style.alignItems = 'flex-end';
    const r = K.el('a', 'bx sx-row ' + (URGENT.has(color) ? 'sx-bad' : 'sx-warn'));
    r.href = '#'; r.setAttribute('role', 'button'); r.dataset.verb = verb;
    r.setAttribute('aria-label', spoken);
    if (tip) r.title = tip;
    K.add(r, [K.ibox(icon, color), text, URGENT.has(color) ? K.B('URGENT', 'destructive') : null, side]);
    r.addEventListener('click', e => { e.preventDefault(); run(); });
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

  /* ── E: each need's answer as its ticket, in place ─────────────────────────────────────────────────────────────
     A row opens the ticket that answers it, prefilled from the row's own plan, over the panel (Shell.ticket): the
     counter shot, the guard, the approve (DENY beside it), the power that brings a player back, the renewal, the
     after-loss picker, the accept. A row whose answer is a form or a map still opens that screen. */
  const invoke = (command, args) => {
    const core = window.__TAURI__ && window.__TAURI__.core;
    return core ? core.invoke(command, args || {}) : Promise.reject(new Error('Desktop connection unavailable.'));
  };
  const isId = (v, kind) => new RegExp('^' + kind + '-\\d{1,9}$').test(String(v || ''));
  const argsOf = row => (row && row.plan && row.plan.args) || {};
  const told = (r, fallback) => { const t = typeof r === 'string' ? r : r && (r.message || r.summary || r.words); return t && String(t).trim() ? String(t).split('\n')[0].slice(0, 90) : fallback; };
  const errText = e => String((e && e.message) || e || 'Refused.');
  async function meId() { const a = await S.accountContext(); if (!a || !isId(a.player_id, '1')) throw Error('Account unavailable.'); return a.player_id; }
  /* The mirror's word on a struct act before it is signed: its charge, or its refusal. */
  async function mirror(act, args) { try { return await S.previewTransfer(act, args); } catch (e) { return null; } }
  function chargeRow(pv, plan) {
    const c = pv && pv.charge, need = c && Number.isFinite(Number(c.need)) ? Number(c.need) : null, has = c && Number.isFinite(Number(c.has)) ? Number(c.has) : plan && plan.charge ? Number(plan.charge.from) : null;
    return ['CHARGE', (need != null ? need + ' · ' : '') + 'HAVE ' + (has == null ? '—' : has) + ' · EMPTIES', need != null && has != null && has < need ? 'warning' : null];
  }
  const after = () => { if (Shell.refreshCounts) Shell.refreshCounts(); };
  /* A struct act through the map's own door, the struct's owner signing. */
  const structAct = (player, action, args) => invoke('mcp_struct_act', { player, exactPlayer: true, action, args: Object.assign({ player }, args) });

  /* FIRE: the counter shot Response worked out (attacker, target, weapon) — StructAttack. */
  async function fireTicket(row) {
    const a = argsOf(row), player = a.player && a.player !== 'primary' ? a.player : await meId();
    const args = { attacker_id: a.attacker_id, target_id: a.target_id, weapon: a.weapon || 'primary' };
    const pv = await mirror('attack', Object.assign({ player }, args));
    const hp = /HP (\d+) → (\d+)/.exec(said(row.plan.label)), target = said(row.title).split(' · ')[0] || a.target_id;
    const rows = [['SHOOTER', a.attacker_id], ['TARGET', K.places.words(target) + (target.includes(a.target_id) ? '' : ' ' + a.target_id), 'destructive'], ['WEAPON', K.up(args.weapon)],
      hp ? ['ITS HEALTH', hp[1] + ' → ' + hp[2]] : null, chargeRow(pv, row.plan)];
    if (pv && pv.refusal) return Shell.ticket({ title: 'FIRE ON ' + K.places.words(target), rows, refused: said(pv.refusal.words) || String(pv.refusal) });
    return Shell.ticket({ title: 'FIRE ON ' + K.places.words(target), rows, verb: 'FIRE', tone: 'destructive',
      sign: async () => ({ message: told(await structAct(player, 'attack', args), 'FIRED') }) });
  }
  /* GUARD: a hull of yours set to guard the Command Ship (powered on first when it is off) — StructDefenseSet. */
  async function guardTicket(row) {
    const a = argsOf(row), player = a.player && a.player !== 'primary' ? a.player : await meId();
    const args = { defender_id: a.defender_id, protected_id: a.protected_id };
    const pv = await mirror('defend', Object.assign({ player }, args));
    const rows = [['GUARD', a.defender_id], ['PROTECTS', 'COMMAND SHIP ' + a.protected_id, 'primary'], ['WAS GUARDING', 'NOTHING'],
      a.activate ? ['FIRST', 'POWER ON ' + a.defender_id, 'warning'] : null, chargeRow(pv, row.plan)];
    if (pv && pv.refusal) return Shell.ticket({ title: 'GUARD COMMAND SHIP ' + a.protected_id, rows, refused: said(pv.refusal.words) || String(pv.refusal) });
    return Shell.ticket({ title: 'GUARD COMMAND SHIP ' + a.protected_id, rows, verb: 'GUARD',
      sign: async () => {
        if (a.activate) await S.structSwitch(player, a.defender_id, true);
        return { message: told(await structAct(player, 'defend', args), 'GUARDING') };
      } });
  }
  /* POWER ON one struct (a Command Ship that is off: its planet is open) — StructActivate. */
  async function activateTicket(row) {
    const a = argsOf(row), player = a.player || await meId();
    const pv = await mirror('activate', { player, struct_id: a.struct_id });
    const rows = [['POWER ON', 'COMMAND SHIP ' + a.struct_id], a.planet_id ? ['WHERE', K.places.words(a.planet_id)] : null, ['THEN', 'THE PLANET IS NO LONGER OPEN', 'primary'], chargeRow(pv, null)];
    if (pv && pv.refusal) return Shell.ticket({ title: 'ACTIVATE COMMAND SHIP', rows, refused: said(pv.refusal.words) || String(pv.refusal) });
    return Shell.ticket({ title: 'ACTIVATE COMMAND SHIP', rows, verb: 'POWER ON', sign: async () => ({ message: told(await S.structSwitch(player, a.struct_id, true), 'POWERED ON') }) });
  }
  /* The after-loss picker: what went off, ticked; POWER ON what you pick, one after another — StructActivate each. */
  function powerOnTicket(row) {
    const a = argsOf(row), ids = (Array.isArray(a.struct_ids) ? a.struct_ids : []).filter(id => isId(id, '5')).slice(0, 12);
    const pick = new Set(ids), count = K.L('');
    const paint = () => { count.textContent = pick.size + ' OF ' + ids.length; };
    paint();
    const list = K.col(...ids.map(id => K.chk(K.up(id), true, on => { if (on) pick.add(id); else pick.delete(id); paint(); })));
    return Shell.ticket({
      title: 'POWER ON · ' + K.places.words(a.planet_id || ''), w: 320,
      rows: [['PICKED', count, 'primary'], ['STRUCTS', list], ['CHARGE', 'EACH EMPTIES IT', 'warning'], ['ORDER', 'ONE AFTER ANOTHER · STOPS AT THE FIRST REFUSAL']],
      verb: 'POWER ON',
      sign: async () => {
        const player = a.player || await meId(), chosen = ids.filter(id => pick.has(id));
        if (!chosen.length) throw Error('Pick a struct.');
        let done = 0;
        for (const id of chosen) {
          try { await S.structSwitch(player, id, true); done++; } catch (e) { throw Error((done ? done + ' powered on, then: ' : '') + errText(e)); }
        }
        return { message: done + ' POWERED ON' };
      },
    });
  }
  /* APPROVE or DENY who asks to join, as the identity that holds Admit there — GuildMembershipRequestApprove / Deny. */
  async function admitTicket(row, action) {
    const a = argsOf(row), guild = said(a.guild) || said(a.guild_id), ids = (Array.isArray(a.player_ids) ? a.player_ids : []).filter(id => isId(id, '1'));
    if (!isId(guild, '0') || !ids.length) return Shell.ticket({ title: 'LET IN', rows: [], refused: 'The request could not be read.' });
    const me = await meId(), signer = isId(a.held_by, '1') && a.held_by !== me ? a.held_by : null;
    const args = id => Object.assign({ player: id }, action === 'approve' && isId(a.substation_id, '4') ? { substation: a.substation_id } : {});
    let pv;
    try { pv = await S.guildPreview(guild, action, args(ids[0]), signer); } catch (e) { return Shell.ticket({ title: action === 'approve' ? 'LET IN' : 'TURN AWAY', rows: [], refused: errText(e) }); }
    const who = personOf(row), im = (pv && pv.impact) || {}, as = (pv && pv.signed_as) || {};
    const w = v => K.watts(v).textContent;
    const rows = [['WHO', ids.length === 1 ? (who && said(who.label) ? who.label + ' · ' : '') + ids[0] : ids.length + ' PLAYERS'], ['JOINS', K.up(said(row.reason).replace(/^asks? to join\s*/i, '') || guild)],
      action === 'approve' && (im.substation || a.substation_id) ? ['LANDS ON', im.substation || a.substation_id] : null,
      action === 'approve' && Number.isFinite(im.share_now_mw) && Number.isFinite(im.share_after_mw) ? ['EACH THERE', w(im.share_now_mw) + ' → ' + w(im.share_after_mw)] : null,
      ['COSTS', 'NOTHING'], ['AS', as.founder ? K.up(as.as || 'FOUNDER') + ' ' + (as.player_id || '') : as.player_id || me]];
    const title = action === 'approve' ? (ids.length === 1 && who && said(who.label) ? 'LET ' + who.label + ' IN' : 'LET ' + ids.length + ' IN') : 'TURN AWAY';
    if (!pv || pv.ok !== true) return Shell.ticket({ title, rows, refused: ((pv && pv.problems) || []).join('; ') || 'Refused.' });
    return Shell.ticket({ title, rows, verb: action === 'approve' ? 'APPROVE' : 'DENY', tone: action === 'approve' ? null : 'destructive', note: (pv.warnings || []).join(' · ') || null,
      sign: async () => {
        let done = 0;
        for (const id of ids) {
          const p = id === ids[0] ? pv : await S.guildPreview(guild, action, args(id), signer);
          try { await S.guildApply({ guildId: guild, operator: me, action, args: args(id), preview: p, signer }); done++; } catch (e) { throw Error((done ? done + ' done, then: ' : '') + errText(e)); }
        }
        return { message: (action === 'approve' ? 'LET IN · ' : 'TURNED AWAY · ') + done };
      } });
  }
  /* ACCEPT (or DECLINE) an invitation: the one accept ticket — what you leave, where you land, the share swap; no fee. */
  async function acceptTicket(row, action) {
    const a = argsOf(row), guild = said(a.guild_id);
    const title = action === 'accept_invite' ? 'JOIN ' + K.up(said(row.subject && row.subject.label) || guild) : 'DECLINE INVITATION';
    if (!isId(guild, '0')) return Shell.ticket({ title, rows: [], refused: 'The invitation could not be read.' });
    let pv, me;
    try { me = await meId(); pv = await S.guildPreview(guild, action, {}); } catch (e) { return Shell.ticket({ title, rows: [], refused: errText(e) }); }
    const im = (pv && pv.impact) || {}, w = v => K.watts(v).textContent;
    const rows = [['GUILD', K.up(said(row.subject && row.subject.label) || guild)], a.proposer ? ['INVITED BY', a.proposer] : null];
    if (action === 'accept_invite') {
      if (im.substation_after || a.substation_id) rows.push(['STATION', im.substation_after || a.substation_id]);
      if (Number.isFinite(im.share_now_mw) && Number.isFinite(im.share_after_mw)) rows.push(['SHARE', w(im.share_now_mw) + ' → ' + w(im.share_after_mw)]);
      if (im.online_after === false) rows.push(['AFTER', 'SHORT OF POWER', 'destructive']);
      rows.push(['FEE', 'NONE'], ['WHO MOVES', 'ONLY YOU']);
    }
    if (!pv || pv.ok !== true) return Shell.ticket({ title, rows, refused: ((pv && pv.problems) || []).join('; ') || 'Refused.' });
    return Shell.ticket({ title, rows, verb: action === 'accept_invite' ? 'JOIN' : 'DECLINE', tone: action === 'accept_invite' ? null : 'destructive', note: (pv.warnings || []).join(' · ') || null,
      sign: async () => { await S.guildApply({ guildId: guild, operator: me, action, args: {}, preview: pv }); return { message: action === 'accept_invite' ? 'JOINED' : 'DECLINED' }; } });
  }
  /* Power typed with its unit (21.6 KW, 9 W, 2 MW); a bare number is watts. Power on the chain is milliwatts. */
  function parseWatts(text) {
    const m = /^\s*([\d.,]+)\s*(gw|mw|kw|w)?\s*$/i.exec(String(text || '')), n = m ? Number(m[1].replace(/,/g, '')) : NaN;
    if (!(n > 0)) return 0;
    return Math.round(n * ({ gw: 1e12, mw: 1e9, kw: 1e6, w: 1e3 }[(m[2] || 'w').toLowerCase()]));
  }
  /* ADD POWER: a new allocation from your spare to the station the player is on, sized on what brings them back — AllocationCreate + Connect. */
  async function addPowerTicket(row) {
    const a = argsOf(row), dark = darkOf(row), who = personOf(row), sid = said(a.substation_id);
    if (!isId(sid, '4')) return Shell.ticket({ title: 'ADD POWER', rows: [], refused: 'ON NO STATION' });
    let me;
    try { me = await meId(); } catch (e) { return Shell.ticket({ title: 'ADD POWER', rows: [], refused: errText(e) }); }
    const start = Number(a.add_mw) > 0 ? Number(a.add_mw) : Number(a.need_mw) > 0 ? Number(a.need_mw) : 0;
    let mw = start, pv = null, turn = 0;
    const lines = K.col(), field = K.input('Power', 'POWER · 21.6 KW', start ? K.watts(start).textContent : '', v => { mw = parseWatts(v); read(); });
    async function read() {
      const mine = ++turn;
      if (!(mw > 0)) { pv = null; return void lines.replaceChildren(); }
      let r = null, err = null;
      try { r = await S.gridPreview('allocate', { source: me, to: sid, power_mw: mw }); } catch (e) { err = e; }
      if (mine !== turn) return;
      pv = r;
      const e = (r && r.effect) || {}, out = [];
      if (e.station) out.push(K.kv('EACH THERE', K.tight(K.LN(K.watts(e.station.share_mw)), K.L('→', 'hint'), K.LN(K.watts(e.station.share_after_mw), 'primary'))));
      if (e.source) out.push(K.kv('YOUR SPARE', K.tight(K.LN(K.watts(e.source.spare_mw)), K.L('→', 'hint'), K.LN(K.watts(e.source.spare_after_mw)))));
      for (const x of (r && r.problems) || []) out.push(K.alert(K.up(x)));
      if (err) out.push(K.alert(K.up(errText(err))));
      lines.replaceChildren(...out);
    }
    read();
    const name = who && said(who.label) ? who.label : dark.length === 1 ? dark[0].id : '';
    return Shell.ticket({
      title: 'ADD POWER' + (name ? ' FOR ' + name : ''), verb: 'ALLOCATE', w: 330,
      rows: [
        /* G1: an ask from ASK THE GUILD says when it was asked and what for. */
        row.kind === 'power_ask' ? ['ASKED', 'ASK THE GUILD · ' + (row.since_ms ? K.ago(row.since_ms) + ' AGO' : '—')] : null,
        row.kind === 'power_ask' && Number(a.need_mw) > 0 ? ['NEEDS', K.watts(Number(a.need_mw)).textContent + (Number(a.short_mw) > 0 ? ' · SHORT ' + K.watts(Number(a.short_mw)).textContent : ''), Number(a.short_mw) > 0 ? 'warning' : null] : null,
        ['FROM', 'YOU · YOUR SPARE'], ['TO', 'STATION ' + sid], Number(a.need_share_mw) > 0 ? ['BRINGS BACK AT', 'EACH ' + K.watts(Number(a.need_share_mw)).textContent] : null, ['POWER', field], ['THEN', lines], ['SIGNS', 'TWICE: NEW, CONNECT']],
      sign: async () => {
        if (!pv || pv.ok !== true) throw Error(((pv && pv.problems) || ['Name the power to add.']).join('. '));
        const r = await S.gridAct('allocate', { source: me, to: sid, power_mw: mw }, pv.review_key);
        if (!r || r.ok !== true) throw Error((r && r.error) || 'Not confirmed.');
        /* G1: answered — the ask closes for everyone who saw it (a follow-up in the guild room). The power is added
           whether or not that message goes. */
        if (row.kind === 'power_ask' && said(a.ask_event) && S.powerAskDone) {
          try { await S.powerAskDone(said(a.ask_event)); } catch (e) { return { message: 'POWER ADDED · ASK STILL OPEN: ' + errText(e) }; }
        }
        return { message: 'POWER ADDED' };
      },
    });
  }
  /* FEED: the backend's sized Feed (the cheaper fix: sources it chose, what each gives) — AllocationCreate + Connect. */
  async function feedTicket(row) {
    let pv;
    try { pv = await S.previewTransfer('feed', argsOf(row)); } catch (e) { return Shell.ticket({ title: 'FEED', rows: [], refused: errText(e) }); }
    const rows = ((pv && pv.effect) || []).slice(0, 8).filter(e => e && said(e.label)).map(e => [K.up(e.label), K.up(String(e.value == null ? '—' : e.value)), e.warn ? 'warning' : null]);
    if (pv && pv.signs_words) rows.push(['SIGNS', K.up(pv.signs_words)]);
    const title = K.up(said(row.plan.label) || 'FEED');
    if (pv && pv.refusal) return Shell.ticket({ title, rows, refused: said(pv.refusal.words) || 'Refused.' });
    return Shell.ticket({ title, rows, verb: 'FEED', sign: async () => ({ message: told(await invoke('mcp_ticket_sign', { act: 'feed', args: argsOf(row) }), 'FED') }) });
  }
  /* RENEW a rental before it ends (expiry takes its allocation, and the power it feeds) — AgreementDurationIncrease. */
  async function renewTicket(row) {
    const a = argsOf(row), id = said(a.agreement_id);
    let terms;
    try { terms = await S.agreementTerms(id); } catch (e) { return Shell.ticket({ title: 'RENEW ' + id, rows: [], refused: errText(e) }); }
    let add = 1000;
    const cost = K.L(''), ends = K.L('');
    const secs = window.StructsUnits.blockSecs();
    const paint = () => {
      const ok = Number.isSafeInteger(add) && add > 0;
      let c = null;
      try { c = ok ? (window.EnergyMath ? BigInt(window.EnergyMath.cost(terms.capacity, add, terms.rate, terms.rate_capacity)) : BigInt(String(terms.capacity)) * BigInt(add) * BigInt(String(terms.rate)) / BigInt(terms.rate_capacity || 1)) : null; } catch (e) { c = null; }
      cost.textContent = c == null ? '—' : /ualpha/.test(String(terms.denom || 'ualpha')) ? K.gramsWord(c) : c.toString() + ' ' + K.up(String(terms.denom || ''));
      ends.textContent = ok ? 'BLOCK ' + (Number(terms.end_block) + add).toLocaleString('en-US') + ' · ABOUT ' + K.span(add * secs) : '—';
    };
    const field = K.input('Blocks to add', 'BLOCKS', String(add), v => { add = Math.round(Number(String(v).replace(/,/g, ''))); paint(); });
    paint();
    return Shell.ticket({
      title: 'RENEW ' + K.up(said(row.title).replace(/ ends$/i, '') || id), verb: 'RENEW', w: 320,
      rows: [['RENTAL', id + ' · ' + K.watts(Number(terms.capacity)).textContent], ['ENDS NOW', 'BLOCK ' + Number(terms.end_block).toLocaleString('en-US'), 'warning'], ['ADD BLOCKS', field], ['ENDS AFTER', ends, 'primary'], ['COSTS', cost], ['FROM', 'YOU']],
      sign: async () => {
        if (!(add > 0)) throw Error('Name the blocks to add.');
        const r = await S.extendAgreement(terms, (BigInt(String(terms.end_block)) + BigInt(add)).toString(), () => true);
        return { message: r && r.state === 'unconfirmed' ? 'UNCONFIRMED · ' + (r.reason || '') : 'RENEWED' };
      },
    });
  }
  /* EXPLORE away from a mined-out planet — PlanetExplore. */
  async function exploreTicket(row) {
    const a = argsOf(row), player = a.player || await meId();
    return Shell.ticket({ title: 'EXPLORE', rows: [['FROM', K.places.words(a.planet_id || '')], ['THERE', K.up(said(row.reason))], ['TO', 'A NEW PLANET']], verb: 'EXPLORE',
      sign: async () => ({ message: told(await structAct(player, 'explore', {}), 'EXPLORED') }) });
  }
  /* The ticket a row opens in place, or null when its answer is a screen (a form, the map). */
  function ticketOf(row) {
    const a = argsOf(row), act = row.plan && row.plan.act;
    if ((row.kind === 'response' || row.kind === 'raid_on_us') && act === 'attack' && isId(a.attacker_id, '5') && isId(a.target_id, '5')) return ['FIRE', () => fireTicket(row)];
    if (row.kind === 'unguarded' && act === 'defend' && isId(a.defender_id, '5') && isId(a.protected_id, '5')) return ['GUARD', () => guardTicket(row)];
    if (row.kind === 'join' && act === 'approve') return ['APPROVE', () => admitTicket(row, 'approve')];
    if (row.kind === 'dark' && row.plan.key === 'cmd-enter' && Array.isArray(a.sources) && a.sources.length) return ['FEED', () => feedTicket(row)];
    if (row.kind === 'dark' && darkOf(row).length === 1 && !darkOf(row)[0].ours && isId(a.substation_id, '4')) return ['ADD POWER', () => addPowerTicket(row)];
    if (row.kind === 'power_ask' && isId(a.substation_id, '4')) return ['ADD POWER', () => addPowerTicket(row)];
    if (row.kind === 'rent_ending' && isId(a.agreement_id, '11')) return ['RENEW', () => renewTicket(row)];
    if (row.kind === 'went_off' && Array.isArray(a.struct_ids) && a.struct_ids.length) return ['POWER ON', () => powerOnTicket(row)];
    if (row.kind === 'cmd_ship_down' && act === 'activate' && isId(a.struct_id, '5')) return ['ACTIVATE', () => activateTicket(row)];
    if (row.kind === 'drained' && act === 'explore') return ['EXPLORE', () => exploreTicket(row)];
    if (row.kind === 'chain_invite' && isId(a.guild_id, '0')) return ['ACCEPT', () => acceptTicket(row, 'accept_invite')];
    return null;
  }
  /* A second answer beside the row: DENY beside APPROVE, DECLINE beside ACCEPT. */
  function besideOf(row) {
    if (row.kind === 'join' && row.plan && row.plan.act === 'approve') return ['DENY', () => admitTicket(row, 'deny')];
    if (row.kind === 'chain_invite' && isId(argsOf(row).guild_id, '0')) return ['DECLINE', () => acceptTicket(row, 'decline_invite')];
    return null;
  }
  /* ── end E ── */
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
      let urgent = 0;
      const out = rows.map(r => {
        const [icon, color, verb, act] = rowAct(r), who = personOf(r);
        const dark = darkTitle(r), btn = URGENT.has(color) ? (urgent++ ? 'secondary' : 'primary') : null;
        const row = dark ? item(icon, color, dark, darkState(r), verb, act, fail, r.since_ms, darkOf(r).map(d => (darkName(d) ? darkName(d) + ' · ' : '') + d.id).join(', '), btn) : item(icon, color, shown(r.title || r.kind || 'NEEDS YOU', r), shown(reasonOf(r), r), verb, act, fail, r.since_ms, null, btn);
        /* E: a second answer beside the row (DENY beside APPROVE, DECLINE beside ACCEPT). */
        const two = besideOf(r), other = two ? K.btn(two[0], 'destructive', () => Promise.resolve().then(two[1]).then(after).catch(fail)) : null;
        if (other) other.dataset.beside = two[0];
        if (!who && !other) return row;
        /* A need that names a person: the row is still the way in, and it ends with that person's doors. */
        const doors = who ? K.add(K.el('span', 'sx-doors'), [K.personDoors(who.id, r.planet_id || (r.plan && r.plan.args && r.plan.args.planet_id), who.label)]) : null;
        row.style.flex = '1'; row.style.minWidth = '0';
        return K.tight(row, other, doors);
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
      /* #89: what holds, each Order by name in body text, two columns under its count (no column of identical
         HOLDS); then what keeps its state and what still runs, each under its own tag. The verb carries the count. */
      const holds = K.grid(2, ...names.map(n => { const l = K.L(n); l.classList.add('sx-whole'); return l; }));
      holds.classList.add('sx-hold-names'); holds.dataset.lines = String(Math.ceil(names.length / 2));
      const words = t => { const l = K.L(t); l.classList.add('sx-whole'); return l; };
      await Shell.ticket({
        title: 'HOLDS · ' + K.num(orders.length), label: 'Hold all Orders', w: 340,
        rows: [holds],
        groups: [idle.length ? ['KEEPS ITS STATE · ' + K.num(idle.length), [words(idle.map(o => K.up(o.name || o.id)).join(' · '))]] : null,
          ['STILL RUNS', [words('ACTS YOU PRESS · AGENT ACTS')]]].filter(Boolean),
        verb: 'HOLD ALL · STOPS ' + K.num(orders.length), tone: 'destructive',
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
  /* One need read for another screen (Command ▸ Now, the bar at the foot): the same mark, verb, act and words as here. */
  /* An act that first asks for its preview opens its ticket a moment later: until then the same need is not acted on again. */
  const acting = new Set();
  const once = (key, act) => () => {
    if (acting.has(key)) return;
    acting.add(key);
    const least = new Promise(done => setTimeout(done, 600));
    Promise.allSettled([Promise.resolve().then(act), least]).then(([did]) => { acting.delete(key); if (did.status === 'rejected') Shell.say(String((did.reason && did.reason.message) || did.reason || 'That did not work')); });
  };
  Shell.needRead = r => {
    const [icon, tone, verb, does] = rowAct(r), dark = darkTitle(r), act = once(r.key, does);
    return { key: r.key, kind: r.kind, icon, tone, verb, act, urgent: URGENT.has(tone), since: Number(r.since_ms) || null,
      title: K.places.words(dark || shown(r.title || r.kind || '', r)), reason: K.places.words(dark ? darkState(r) : shown(reasonOf(r), r)).replace(/\b(HAVE NO POWER|HAS NO POWER|NO POWER|NEEDS|SHARE|FROM STATION|STATION)\b/g, w => w.toLowerCase()) };
  };
  window.NeedsView = view;
  /* G1: the same ADD POWER ticket, opened from an ask's card in Messages (a row shaped as Needs you carries it). */
  view.addPower = row => addPowerTicket(row);
})();
