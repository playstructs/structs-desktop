/* Structs Desktop — energy: power, grid, market, offers, vault.
 *
 * Routes (all under #energy):
 *   power                       production and load; the offline view when power is short
 *   power/margins               every held player's supply against load
 *   power/infuse[/<alpha>]      infuse Alpha into a reactor
 *   power/defuse/3-N[/1-N]      take Alpha back; power/move/3-N[/1-N] moves it
 *   grid                        substations and allocations
 *   grid/4-N                    a substation, opened; grid/4-N/cap caps it
 *   grid/allocate[/4-N]         give power to a substation
 *   grid/guild[/0-N]            a guild's substations
 *   market[/10-N|/shortfall]    rent
 *   offers                      what you sell, and every agreement
 *   offers/new                  offer terms; offers/10-N an offer; offers/11-N an agreement
 *   vault                       what you hold, sweep, send
 *
 * Power is milliwatts everywhere. A rate is base units per milliwatt per block, which for a
 * micro-denominated coin (Alpha, guild tokens) is the same number in whole coins per KW per block:
 * that is how it is labelled.
 * Every act that signs goes through Shell.ticket with the backend's own preview.
 */
(function () {
  'use strict';
  const K = window.Kit, S = window.ConsoleServices, Shell = window.Shell;
  const SUBS = [['power', 'POWER'], ['grid', 'GRID'], ['market', 'MARKET'], ['offers', 'OFFERS'], ['vault', 'VAULT']];
  const G2 = 2, G3 = 3, G4 = 4;
  const isId = (x, kind) => new RegExp('^' + (kind == null ? '\\d{1,2}' : kind) + '-\\d{1,9}$').test(String(x || ''));
  const known = v => v != null && v !== '' && Number.isFinite(Number(v));
  const soft = p => Promise.resolve(p).catch(e => ({ unread: e }));
  const say = e => String((e && e.message) || e || 'Unavailable');

  /* ── Readings ─────────────────────────────────────────────────────────── */
  /* W: a power reading as a label (rows, tables, tickets); P: bare, for a stat's display face. */
  const P = mw => K.watts(mw);
  const W = (mw, t) => K.LN(K.watts(mw), t);
  const ws = mw => K.up(W(mw).textContent);
  function dec(n) {
    const a = Math.abs(n);
    if (a >= 1e5) return K.num(n);
    return n.toLocaleString('en-US', { maximumFractionDigits: a >= 100 ? 0 : a >= 1 ? 2 : 6 });
  }
  /* Alpha arrives in ualpha. */
  const alpha = u => (known(u) ? dec(Number(u) / 1e6) : '—');
  function denomName(denom, label) {
    if (denom === 'ualpha' || label === 'ualpha') return 'ALPHA';
    if (label && label !== '—') return K.up(label);
    const g = /^uguild\.(0-\d{1,9})$/.exec(denom || '');
    return g ? 'TOKEN ' + g[1] : K.up(denom || '—');
  }
  /* A coin in base units. Alpha and guild tokens are micro-units unless the registry says otherwise. */
  function coin(amount, denom, label, exponent) {
    if (!known(amount)) return '—';
    const exp = Number.isInteger(exponent) && exponent > 0 ? exponent : /^u/.test(denom || '') ? 6 : 0;
    return dec(Number(amount) / Math.pow(10, exp)) + ' ' + denomName(denom, label);
  }
  function span(seconds) {
    if (!known(seconds)) return '—';
    const s = Math.max(0, Number(seconds));
    if (s < 90) return Math.round(s) + ' SEC';
    if (s < 5400) return Math.round(s / 60) + ' MIN';
    if (s < 172800) return Math.round(s / 3600) + ' H';
    return Math.round(s / 86400) + ' D';
  }
  const pct = f => (known(f) ? (Number(f) * 100).toFixed(1).replace(/\.0$/, '') + '%' : '—');
  const blocks = n => (known(n) ? Number(n).toLocaleString('en-US') : '—');

  /* ── Pieces ───────────────────────────────────────────────────────────── */
  function act(text, fn, t) {
    const a = K.el('a', 'el');
    a.href = '#';
    a.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); fn(); });
    a.append(K.L(text, t));
    return a;
  }
  const who = (id, name, t) => (id ? act(K.up(name && name !== id ? name + ' ' + id : id), () => Shell.dossier(id), t) : K.L('—'));
  const door = (what, owner) => K.door('', null, () => Shell.talk(what, owner), 'Messages about ' + what);
  const head = (backText, backHash, title, ...more) => K.row(K.back(backText, backHash), K.L(K.up(title)), ...more);
  function opt(title, sub, verb, fn, t) {
    const b = K.bxrow(K.col(K.L(K.up(title)), K.L(K.up(sub), 'hint')), K.sp(), K.link(verb, fn, t));
    b.firstChild.classList.add('sx-flush');
    return b;
  }
  const field = K.field;
  /* A label that gives way with an ellipsis at a width. */
  const clip = (l, px) => { l.classList.add('el'); l.style.display = 'block'; l.style.maxWidth = px + 'px'; return l; };
  const flush = sec => { sec.classList.add('sx-flush'); return sec; };
  const bad = sec => { sec.classList.add('sx-bad'); return sec; };
  function pick(options, value, change) {
    const row = K.tight();
    const paint = () => {
      row.replaceChildren(...options.map(([id, label]) => K.chip(K.up(label), id === value, () => { value = id; paint(); change(id); })));
    };
    paint();
    return row;
  }
  /* A preview that follows a form: the last answer wins, a stale one is dropped. */
  function follower(ctx, slot, read, draw) {
    let seq = 0, timer = null;
    ctx.cleanup(() => { seq = -1; clearTimeout(timer); });
    return function run(now) {
      if (seq < 0) return;
      const mine = ++seq;
      clearTimeout(timer);
      slot.replaceChildren(K.loading('CHECKING'));
      draw(null);
      timer = setTimeout(async () => {
        try {
          const r = await read();
          if (mine !== seq || !ctx.alive()) return;
          slot.replaceChildren();
          K.add(slot, [draw(r)]);
        } catch (e) {
          if (mine !== seq || !ctx.alive()) return;
          draw(null);
          slot.replaceChildren(K.failed(e));
        }
      }, now ? 0 : 220);
    };
  }
  /* Sign through the ticket, then read again. */
  async function sign(ctx, ticket, after) {
    const ok = await Shell.ticket(ticket);
    if (ok && ctx.alive()) { if (after) after(); else ctx.refresh(); }
    return ok;
  }
  const unreadNote = (r, what) => (r && r.unread ? K.failed(say(r.unread)) : K.empty(what));

  /* ── Power ────────────────────────────────────────────────────────────── */
  function power(ctx) {
    ctx.load(async () => {
      const [e, wall, orders] = await Promise.all([S.energy(), soft(S.stations()), soft(S.orders())]);
      return { e, wall, orders };
    }, d => drawPower(ctx, d), 'READING POWER');
  }
  function drawPower(ctx, { e, wall, orders }) {
    const cells = Array.isArray(wall.cells) ? wall.cells : null;
    const dark = cells ? cells.filter(c => c.dark) : [];
    const short = known(e.headroom_mw) && e.headroom_mw < 0;
    const out = [];
    if (short || dark.length) {
      out.push(K.alert(short && !dark.length ? 'POWER SHORT' : 'POWER DROPPED · ' + dark.length + ' OFFLINE'));
      out.push(K.grid(G4, K.stat('LOAD', P(e.draw_mw)), K.stat('USABLE', P(e.supply_mw), null, short ? 'destructive' : null),
        short ? K.stat('SHORT BY', P(-e.headroom_mw), null, 'destructive') : K.stat('HEADROOM', P(e.headroom_mw), null, e.state === 'thin' ? 'warning' : null),
        K.stat('OFFLINE', cells ? String(dark.length) : '—', cells ? 'OF ' + cells.length : null, 'warning')));
    } else {
      out.push(K.grid(G4, K.stat('LOAD', P(e.draw_mw), known(e.supply_mw) ? 'OF ' + ws(e.supply_mw) : null), K.stat('USABLE', P(e.supply_mw)),
        K.stat('HEADROOM', P(e.headroom_mw), null, e.state === 'thin' ? 'warning' : null),
        K.stat('ONLINE', cells ? String(cells.length) : '—', cells ? 'OF ' + cells.length : null, 'primary')));
    }

    const sources = [[e.reactor && e.reactor.id ? act('REACTOR ' + e.reactor.id, () => Shell.dossier(e.reactor.id)) : 'YOUR OWN', W(e.own_mw), K.B(e.reactor && e.reactor.ready === false ? 'NOT READY' : 'ACTIVE', e.reactor && e.reactor.ready === false ? 'warning' : 'default')]];
    if (e.substation && e.substation.id) sources.push([K.link('SUBSTATION ' + e.substation.id, '#energy/grid/' + e.substation.id, 'primary'), W(e.shared_mw), K.B('SHARED')]);
    const rentals = Array.isArray(e.rentals) ? e.rentals : [];
    const soonest = rentals.reduce((m, r) => (known(r.blocks_remaining) && (m == null || r.blocks_remaining < m.blocks_remaining) ? r : m), null);
    if (rentals.length || e.rented_mw > 0) sources.push([K.link('RENTED · ' + rentals.length, '#energy/offers', 'primary'), W(e.rented_mw), soonest ? K.B(blocks(soonest.blocks_remaining) + ' BLOCKS', soonest.blocks_remaining * (e.block_secs || 0) < 3600 ? 'warning' : 'default') : K.B('RENTED')]);

    const load = [['YOU', W(e.draw_mw), K.B(short ? 'SHORT' : 'ONLINE', short ? 'destructive' : 'default')]];
    if (cells) {
      const groups = new Map();
      for (const c of cells) {
        if (c.id === e.player_id) continue;
        const g = groups.get(c.group || 'other') || { n: 0, draw: null, dark: 0 };
        g.n++; if (known(c.draw_mw)) g.draw = (g.draw || 0) + c.draw_mw; if (c.dark) g.dark++;
        groups.set(c.group || 'other', g);
      }
      for (const [name, g] of groups) load.push([g.n + ' ' + K.up(name), W(g.draw), K.B(g.dark ? g.dark + ' OFFLINE' : 'ONLINE', g.dark ? 'destructive' : 'default')]);
    }
    const left = K.stack(flush(K.sec('SOURCES', K.table([['SOURCE', 50], ['USABLE', 22], ['STATE', 28]], sources))),
      flush(K.sec('LOAD', K.table([['WHERE', 50], ['DRAW', 22], ['STATE', 28]], load), wall.unread ? K.failed(say(wall.unread)) : null)),
      K.tight(K.sp(), K.link('MARGINS', '#energy/power/margins')));

    const plan = e.online_plan || {}, auto = e.infuse || {};
    const infuseSec = K.sec('INFUSE', K.kv('ALPHA READY', known(e.wallet_g) ? dec(e.wallet_g) : '—'),
      plan.infuse_g > 0 ? K.kv('TO STAY ONLINE', dec(plan.infuse_g), 'warning') : null,
      K.kv('COMMISSION', e.reactor ? pct(e.reactor.commission) : '—'),
      K.kv('BY ITSELF', auto.enabled ? 'ON' : 'OFF', auto.enabled ? 'primary' : null),
      K.kv('KEEP BACK', known(auto.keep_grams) ? dec(auto.keep_grams) : '—'),
      known(e.room) ? K.kv('ROOM', K.num(e.room) + ' ' + K.up(e.unit || 'struct') + (e.room === 1 ? '' : 'S'), e.room < 1 ? 'warning' : null) : null);
    let right = infuseSec;
    if (short || dark.length) {
      const fix = [];
      if (short) fix.push(opt('RENT ' + ws(-e.headroom_mw), 'MARKET', 'RENT', '#energy/market/shortfall', 'primary'));
      if (plan.infuse_g > 0) fix.push(opt('INFUSE ' + dec(plan.infuse_g), 'ALPHA', 'INFUSE', '#energy/power/infuse/' + Math.ceil(plan.infuse_g)));
      for (const p of (plan.pause || []).slice(0, 3)) fix.push(opt(p.name || p.id, 'FREES ' + ws(p.draw_mw), 'OPEN', () => Shell.dossier(p.id)));
      fix.push(opt('ASK THE GUILD', 'NEED POWER', 'MESSAGE', () => Shell.talk()));
      right = K.stack(K.sec('FIX', ...fix), infuseSec);
      if (dark.length) {
        left.prepend(flush(bad(K.sec('OFFLINE NOW', K.table([['WHO', 50], ['DRAW', 22], ['SHORT BY', 28]],
          dark.slice(0, 8).map(c => [who(c.id, c.name), W(c.draw_mw), known(c.headroom_mw) && c.headroom_mw < 0 ? K.L(ws(-c.headroom_mw), 'warning') : '—'])),
          dark.length > 8 ? K.L((dark.length - 8) + ' MORE', 'hint') : null))));
      }
    }
    /* 224: the widest reading in the box is ROOM · "5,440 REPLICANTS", 20 characters and the gap. */
    out.push(K.grid('minmax(0, 1fr) 224px', left, right));

    const order = !orders.unread && Array.isArray(orders.orders) ? orders.orders.find(o => o.id === 'infuse') : null;
    const foot = K.row(soonest ? K.L('RENTAL ENDS IN ' + span(soonest.blocks_remaining * (e.block_secs || 0)), 'warning') : null, K.sp());
    if (order) {
      const holding = order.state === 'holding';
      foot.append(K.btn(holding ? 'RESUME INFUSE' : 'HOLD INFUSE', 'secondary', () => sign(ctx, {
        title: holding ? 'Resume infuse' : 'Hold infuse', rows: [['ORDER', 'INFUSE'], ['NOW', K.up(order.state)]], verb: holding ? 'RESUME' : 'HOLD',
        sign: async () => { await S.changeOrder({ action: holding ? 'resume' : 'hold', order, operator: e.player_id }); return { message: holding ? 'RESUMED' : 'HELD' }; },
      })));
    }
    foot.append(K.btn('INFUSE', 'primary', '#energy/power/infuse'));
    out.push(foot);
    return out;
  }

  function margins(ctx) {
    ctx.host.append(head('POWER', '#energy/power', 'MARGINS'));
    ctx.load(() => S.powerMargins(), d => {
      const rank = { short: 0, limit: 1, thin: 2, unread: 3, clear: 4, idle: 5 };
      const badge = { short: ['SHORT', 'destructive'], limit: ['AT LIMIT', 'warning'], thin: ['THIN', 'warning'], unread: ['UNREAD', 'default'], clear: ['OK', 'default'], idle: ['IDLE', 'default'] };
      const rows = d.players.slice().sort((a, b) => rank[a.state] - rank[b.state] || (a.balance_mw || 0) - (b.balance_mw || 0));
      if (!rows.length) return K.empty('NO PLAYERS READ');
      const n = s => rows.filter(r => r.state === s).length;
      return [K.grid(G4, K.stat('PLAYERS', String(rows.length)), K.stat('SHORT', String(n('short')), null, n('short') ? 'destructive' : null), K.stat('THIN', String(n('thin') + n('limit')), null, 'warning'), K.stat('UNREAD', String(n('unread')))),
        K.table([['PLAYER', 28], ['STATION', 14], ['SUPPLY', 15], ['LOAD', 15], ['SPARE', 14], ['STATE', 14]], rows.slice(0, 60).map(r => [who(r.player_id, r.name),
          r.station ? K.link(r.station, '#energy/grid/' + r.station, 'primary') : '—', W(r.supply_mw), W(r.load_mw),
          known(r.balance_mw) ? K.L(ws(r.balance_mw), r.balance_mw < 0 ? 'destructive' : null) : '—', K.B(badge[r.state][0], badge[r.state][1])])),
        rows.length > 60 ? K.L('60 OF ' + rows.length, 'hint') : null];
    }, 'READING MARGINS');
  }

  /* Infuse, take back, move: one form, the backend's estimate beside it. */
  function infuse(ctx, op, args) {
    const title = { infuse: 'INFUSE', defuse: 'TAKE BACK', migrate: 'MOVE' }[op];
    ctx.host.append(op === 'infuse' ? head('POWER', '#energy/power', title) : head('INFUSE', '#energy/power/infuse', title));
    ctx.load(() => S.infusions(), d => {
      const reactors = Array.isArray(d.reactors) ? d.reactors : [], holdings = Array.isArray(d.infusions) ? d.infusions : [];
      const me = (d.candidates || []).find(c => c.player_id === d.player_id);
      const keep = d.auto_infuse && known(d.auto_infuse.keep_grams) ? d.auto_infuse.keep_grams : 0;
      const rname = r => 'REACTOR ' + r.id + (r.moniker ? ' · ' + K.up(r.moniker) : '');
      let held = null, reactor, target = null, amount;
      if (op === 'infuse') {
        if (!reactors.length) return K.empty('NO REACTORS');
        reactor = (reactors.find(r => r.is_our_guild && !r.jailed) || reactors[0]).id;
        const have = me ? Math.floor(me.alpha_ualpha / 1e6) : 0;
        amount = /^\d{1,12}$/.test(args[0] || '') ? Number(args[0]) : Math.max(0, have - keep);
      } else {
        held = holdings.find(h => h.destination_id === args[0] && h.player_id === (args[1] || d.player_id) && h.reversible);
        if (!held) return K.empty('NOTHING INFUSED THERE');
        reactor = held.destination_id;
        amount = Math.floor((held.fuel_ualpha - (held.defusing_ualpha || 0)) / 1e6);
        if (op === 'migrate') { const t = reactors.find(r => r.id !== reactor); if (!t) return K.empty('NO OTHER REACTOR'); target = t.id; }
      }
      const plan = () => ({ op, operator: d.player_id, holder: held ? held.player_id : d.player_id, address: held ? held.address : d.address, reactor, target, amount: Math.round(amount * 1e6) });
      const status = K.col(), after = K.col(), go = K.btn(title, 'primary', submit);
      let preview = null;
      const run = follower(ctx, status, () => S.previewInfusion(plan()), p => {
        preview = p && p.ok === true ? p : null;
        go.textContent = title + ' ' + dec(amount);
        K.disable(go, !preview);
        after.replaceChildren();
        if (!p) return null;
        const f = p.facts || {};
        const rows = [['USABLE', W(f.capacity_mw), K.L(ws(f.capacity_after_mw), 'primary')],
          ['HEADROOM', known(f.capacity_mw) && known(f.load_mw) ? W(f.capacity_mw - f.load_mw) : '—', K.L(ws(f.headroom_after_mw), f.headroom_after_mw < 0 ? 'destructive' : 'primary')]];
        if (op === 'infuse') rows.push(['ALPHA', alpha(f.balance_ualpha), alpha(f.balance_after_ualpha)], ['GAINED', '—', K.L(ws(f.net_mw), 'primary')], ['COMMISSION', '—', pct(f.commission)]);
        else if (op === 'defuse') rows.push(['INFUSED', alpha(f.staked_ualpha), alpha(f.staked_ualpha - p.amount_ualpha)], ['LOST', '—', K.L(ws(f.capacity_lost_mw), 'warning')]);
        else rows.push(['COMMISSION', pct(f.from_commission), pct(f.to_commission)], ['CHANGE', '—', K.L(ws(f.net_mw), f.net_mw < 0 ? 'warning' : 'primary')]);
        K.add(after, [flush(K.sec('AFTER', K.table([['', 40], ['NOW', 30], ['AFTER', 30]], rows)))]);
        if (known(f.cooldown_secs)) after.append(K.sec('IT TAKES', K.kv('WAIT', span(f.cooldown_secs))));
        return [p.ok === true ? null : K.alert(K.up(p.refusal || 'REFUSED')), ...(p.warnings || []).map(w => K.alert(K.up(w), 'warning'))];
      });
      function submit() {
        const p = preview, pl = { ...plan(), preview: p }, f = p.facts || {};
        sign(ctx, {
          title, verb: title, tone: op === 'defuse' ? 'destructive' : 'primary', note: (p.warnings || []).join(' '),
          rows: [['ALPHA', dec(amount)], [op === 'infuse' ? 'INTO' : 'FROM', 'REACTOR ' + reactor], op === 'migrate' ? ['TO', 'REACTOR ' + target] : null,
            ['USABLE AFTER', W(f.capacity_after_mw)], ['HEADROOM AFTER', W(f.headroom_after_mw), f.headroom_after_mw < 0 ? 'destructive' : 'primary'],
            op === 'infuse' ? ['ALPHA AFTER', alpha(f.balance_after_ualpha)] : ['WAIT', span(f.cooldown_secs)]].filter(Boolean),
          sign: async () => { const r = await S.changeInfusion(pl); return { message: title + ' SENT' + (r && r.tx && r.tx !== '(pending)' ? '' : ' · PENDING') }; },
        });
      }
      const amountSec = K.sec('ALPHA', field('Alpha', amount, v => { amount = v; run(); }),
        op === 'infuse' ? K.kv('YOU HAVE', me ? alpha(me.alpha_ualpha) : '—') : K.kv('INFUSED', alpha(held.fuel_ualpha)),
        op === 'infuse' ? K.kv('KEEP BACK', dec(keep)) : K.kv('HELD BY', who(held.player_id, held.player_name)));
      const choose = (label, name, list, value, set) => flush(K.sec(label, ...K.radios(name, list.map(r => [r.id, rname(r) + ' · ' + pct(r.commission) + (r.jailed ? ' · JAILED' : '')]), value, id => { set(id); run(); })));
      const left = K.stack(amountSec,
        op === 'infuse' ? choose('INTO', 'sx-into', reactors, reactor, id => { reactor = id; }) : K.sec('FROM', K.kv('REACTOR', reactor), K.kv('COMMISSION', pct(held.commission))),
        op === 'migrate' ? choose('TO', 'sx-to', reactors.filter(r => r.id !== reactor), target, id => { target = id; }) : null);
      const takeBack = op === 'infuse' && known(d.unbonding_secs) && d.unbonding_secs > 0 ? K.sec('TO TAKE IT BACK', K.kv('WAIT', span(d.unbonding_secs))) : null;
      const out = [K.grid(G2, left, K.stack(after, takeBack)), status,
        K.row(op === 'infuse' && d.auto_infuse ? K.L('INFUSE BY ITSELF IS ' + (d.auto_infuse.enabled ? 'ON' : 'OFF'), 'hint') : null, K.sp(), K.btn('CANCEL', 'secondary', op === 'infuse' ? '#energy/power' : '#energy/power/infuse'), go)];
      if (op === 'infuse') out.push(...infused(ctx, d));
      run(true);
      return out;
    }, 'READING INFUSIONS');
  }
  function infused(ctx, d) {
    const out = [], holdings = d.infusions || [], pending = d.pending || [];
    out.push(flush(K.sec('INFUSED · ' + holdings.length, holdings.length ? K.table([['INTO', 26], ['BY', 20], ['ALPHA', 12], ['POWER', 12], ['STATE', 12], ['', 18]], holdings.slice(0, 30).map(h => {
      const tail = h.destination_id + '/' + h.player_id;
      return [act(K.up(h.destination_label || h.destination_id), () => Shell.dossier(h.destination_id)), who(h.player_id, h.player_name), alpha(h.fuel_ualpha), W(h.capacity_mw),
        K.B(h.dead || h.ratio === 0 ? 'DEAD' : h.validator_jailed ? 'JAILED' : 'ACTIVE', h.dead || h.ratio === 0 ? 'destructive' : h.validator_jailed ? 'warning' : 'default'),
        h.reversible ? K.tight(K.link('TAKE BACK', '#energy/power/defuse/' + tail), K.link('MOVE', '#energy/power/move/' + tail)) : '—'];
    })) : K.empty('NOTHING INFUSED'))));
    if (pending.length) out.push(flush(K.sec('COMING BACK · ' + pending.length, K.table([['FROM', 30], ['BY', 24], ['ALPHA', 16], ['IN', 14], ['', 16]], pending.map(p => [p.reactor_id ? 'REACTOR ' + p.reactor_id : '—', who(p.player_id, p.player_name), alpha(p.amount_ualpha), span(p.eta_secs),
      K.link('KEEP IT IN', () => sign(ctx, { title: 'Keep it infused', verb: 'KEEP IN', rows: [['ALPHA', alpha(p.amount_ualpha)], ['REACTOR', p.reactor_id || '—']],
        sign: async () => { await S.cancelDefusion({ operator: d.player_id, row: p, amount: p.amount_ualpha }); return { message: 'KEPT IN' }; } }))])))));
    for (const r of (d.reactors || []).filter(r => r.jailed && r.is_our_guild)) {
      out.push(K.row(K.L('REACTOR ' + r.id + ' JAILED', 'warning'), K.sp(), K.link('RESTART', () => sign(ctx, { title: 'Restart reactor', verb: 'RESTART', rows: [['REACTOR', r.id], ['STATE', 'JAILED', 'warning']],
        sign: async () => { await S.restartReactor({ operator: d.player_id, reactor: r.id, validator: r.validator }); return { message: 'RESTART SENT' }; } }))));
    }
    return out;
  }

  /* ── Grid ─────────────────────────────────────────────────────────────── */
  function stationRows(subs, wall, e) {
    const byId = new Map();
    for (const s of (subs && subs.substations) || []) byId.set(s.id, { ...s, connections: s.connection_count, mine: s.owner === (e && e.player_id) });
    for (const s of (wall && wall.substations) || []) {
      const have = byId.get(s.id) || { id: s.id, capacity_mw: s.capacity_mw, load_mw: s.load_mw, connections: s.connections, share_mw: s.share_mw, connection_max_mw: null };
      if (have.dark == null) have.dark = s.dark;
      have.members = s.members_in_scope;
      byId.set(s.id, have);
    }
    if (e && e.substation && e.substation.id && !byId.has(e.substation.id)) byId.set(e.substation.id, { id: e.substation.id, connections: e.substation.connections });
    return [...byId.values()];
  }
  const stationName = s => K.up(s.name ? s.name + ' ' + s.id : s.id);
  function stationState(s) {
    if (s.closing) return K.B('CLOSING', 'destructive');
    if (s.dark > 0) return K.B(s.dark + ' OFF', 'destructive');
    if (known(s.capacity_mw) && s.capacity_mw > 0 && known(s.load_mw) && s.load_mw / s.capacity_mw > 0.9) return K.B('FULL', 'warning');
    return K.B(known(s.capacity_mw) ? 'OK' : 'UNREAD');
  }
  function loadBar(s) {
    if (!known(s.capacity_mw) || !known(s.load_mw) || !(s.capacity_mw > 0)) return '—';
    const p = (s.load_mw / s.capacity_mw) * 100, w = K.el('div');
    w.style.width = '40px';
    w.append(K.bar(p, p > 90 ? 'text-warning' : null));
    return w;
  }
  const capText = s => (!known(s.connection_max_mw) ? '—' : Number(s.connection_max_mw) === 0 ? 'NONE' : ws(s.connection_max_mw));

  function grid(ctx) {
    ctx.load(async () => {
      const [e, subs, wall] = await Promise.all([S.energy(), soft(S.energySubstations()), soft(S.stations())]);
      return { e, subs, wall };
    }, ({ e, subs, wall }) => {
      const rows = stationRows(subs, wall, e), mineId = e.substation && e.substation.id;
      const table = rows.length ? K.table([['SUBSTATION', 32], ['KIND', 13], ['LOAD', 13], ['CAP', 13], ['CONN', 13], ['STATE', 16]],
        rows.map(s => [clip(K.L(stationName(s), s.id === mineId ? 'primary' : null), 118), s.guild_owned ? 'GUILD' : s.mine ? 'OWN' : s.id === mineId ? 'JOINED' : '—', loadBar(s), capText(s), known(s.connections) ? K.num(s.connections) : '—', stationState(s)]),
        { onRow: i => Shell.go('#energy/grid/' + rows[i].id), doors: (r, i) => door(rows[i].id, rows[i].owner) }) : (subs.unread ? K.failed(say(subs.unread)) : K.empty('NO SUBSTATIONS'));
      const alloc = [];
      for (const dst of e.destinations || []) if (dst.sharing) alloc.push(['YOU', K.link(dst.id, '#energy/grid/' + dst.id, 'primary'), W(dst.sharing.power_mw), 'SHARED']);
      for (const r of e.rentals || []) alloc.push([who(r.counterparty) , mineId ? K.link(mineId, '#energy/grid/' + mineId, 'primary') : '—', W(r.capacity), K.link('RENTED', '#energy/offers/' + r.id)]);
      if (e.selling) alloc.push(['YOU', e.selling.substation_id ? K.link(e.selling.substation_id, '#energy/grid/' + e.selling.substation_id, 'primary') : '—', W(e.selling.offered_mw), K.link('SELLING', '#energy/offers/' + e.selling.provider_id)]);
      const left = K.stack(flush(K.sec('SUBSTATIONS', table, subs.unread && rows.length ? K.failed(say(subs.unread)) : null)),
        flush(K.sec('ALLOCATIONS', alloc.length ? K.table([['FROM', 34], ['TO', 30], ['POWER', 18], ['KIND', 18]], alloc) : K.empty('NO ALLOCATIONS'))));
      const mine = rows.find(s => s.id === mineId);
      const right = K.stack(mine ? K.sec(stationName(mine), K.kv('CAP EACH', capText(mine)), K.kv('CONNECTED', known(mine.connections) ? K.num(mine.connections) : '—'), K.kv('YOUR SHARE', W(e.shared_mw), 'primary'),
        K.tight(mine.can_update ? K.link('SET CAP', '#energy/grid/' + mine.id + '/cap') : null, K.sp(), K.link('ADD POWER', '#energy/grid/allocate/' + mine.id)))
        : K.sec('YOUR SUBSTATION', K.empty('NOT CONNECTED')),
      K.sec('YOU', K.kv('USABLE', W(e.supply_mw)), K.kv('GIVEN OUT', W(e.load_mw)), K.kv('SPARE', W(e.spare_mw), 'primary')));
      return [K.grid('minmax(0, 1fr) 210px', left, right), K.row(K.link('GUILD GRID', '#energy/grid/guild'), K.sp(), K.btn('NEW ALLOCATION', 'primary', '#energy/grid/allocate'))];
    }, 'READING THE GRID');
  }

  function station(ctx, id) {
    ctx.load(async () => {
      const [wall, subs, e] = await Promise.all([S.stations(id), soft(S.energySubstations()), soft(S.energy())]);
      return { wall, subs, e };
    }, ({ wall, subs, e }) => {
      const s = stationRows(subs, wall, e.unread ? null : e).find(x => x.id === id) || { id };
      const cells = (wall.cells || []).filter(c => c.substation === id);
      const mineId = !e.unread && e.substation && e.substation.id;
      const members = cells.length ? K.table([['PLAYER', 34], ['DRAW', 16], ['SHARE', 16], ['SPARE', 16], ['STATE', 18]], cells.slice(0, 12).map(c => [who(c.id, c.name), W(c.draw_mw), W(c.share_mw),
        known(c.headroom_mw) ? K.L(ws(c.headroom_mw), c.headroom_mw < 0 ? 'destructive' : null) : '—',
        K.B(c.dark ? 'OFFLINE' : !known(c.draw_mw) ? 'UNREAD' : known(s.connection_max_mw) && s.connection_max_mw > 0 && c.share_mw >= s.connection_max_mw ? 'AT CAP' : 'ONLINE', c.dark ? 'destructive' : 'default')])) : K.empty('NONE OF YOURS HERE');
      const giving = !e.unread ? (e.destinations || []).find(d => d.id === id && d.sharing) : null;
      const rented = !e.unread && mineId === id ? e.rentals || [] : [];
      const fed = [giving ? K.kv('YOU', W(giving.sharing.power_mw), 'primary') : null, ...rented.map(r => K.kv(K.up(r.counterparty || r.provider_id), W(r.capacity), 'warning'))].filter(Boolean);
      const doSec = K.sec('DO', s.can_update ? K.link('SET CAP', '#energy/grid/' + id + '/cap') : null, K.link('ADD POWER', '#energy/grid/allocate/' + id),
        s.owner ? act('OWNER ' + s.owner, () => Shell.dossier(s.owner), 'accent') : null, K.link('DOSSIER', () => Shell.dossier(id)));
      return [head('GRID', '#energy/grid', stationName(s), s.mine ? K.B('YOURS', 'solid') : s.guild_owned ? K.B('GUILD') : mineId === id ? K.B('JOINED') : null, s.closing ? K.B('CLOSING', 'destructive') : null, K.sp(), door(id, s.owner)),
        K.grid(G4, K.stat('CAPACITY', P(s.capacity_mw)), K.stat('DRAWN', P(s.load_mw)), K.stat('CAP EACH', known(s.connection_max_mw) && Number(s.connection_max_mw) > 0 ? P(s.connection_max_mw) : capText(s)), K.stat('CONNECTED', known(s.connections) ? K.num(s.connections) : '—')),
        K.grid('minmax(0, 1fr) 204px', K.stack(members, cells.length > 12 ? K.L('1–12 OF ' + cells.length, 'hint') : null),
          K.stack(K.sec('FED BY', ...(fed.length ? fed : [K.empty('NOTHING OF YOURS')])), doSec, s.standing ? K.kv('STANDING', K.up(s.standing)) : null))];
    }, 'READING ' + id);
  }

  function setCap(ctx, id) {
    ctx.load(() => S.energySubstations(), subs => {
      const s = (subs.substations || []).find(x => x.id === id);
      if (!s) return [head('GRID', '#energy/grid', id), K.empty('NOT YOURS TO CAP')];
      let watts = Math.round((Number(s.connection_max_mw) || Number(s.share_mw) || 0) / 1000), preview = null;
      const status = K.col(), effect = K.col(), go = K.btn('CAP', 'primary', submit);
      const run = follower(ctx, status, () => S.previewSubstation({ station: id, value: String(watts * 1000) }), p => {
        preview = p && p.ok === true ? p : null;
        go.textContent = watts ? 'CAP AT ' + ws(watts * 1000) : 'REMOVE THE CAP';
        K.disable(go, !preview);
        effect.replaceChildren();
        if (!p) return null;
        const off = p.knocked_offline || [], imp = p.power_impact;
        effect.append(K.sec('EFFECT', K.kv('SHARE EACH', K.tight(W(p.share_mw), K.L('→', 'hint'), K.L(ws(p.share_after_mw), 'primary'))),
          K.kv('LOSE POWER', p.offline_checked ? off.length + ' PLAYERS' : '—', off.length ? 'destructive' : null),
          imp ? K.kv('STILL SHORT', String((imp.still_short || []).length), (imp.still_short || []).length ? 'warning' : null) : null,
          imp ? K.kv('REGAIN', String((imp.regaining || []).length), 'primary') : null));
        if (off.length) effect.append(flush(K.sec('LOSE POWER', K.table([['PLAYER', 100]], off.slice(0, 8).map(x => [who(x)])), off.length > 8 ? K.L((off.length - 8) + ' MORE', 'hint') : null)));
        return [...(p.problems || []).map(x => K.alert(K.up(x))), ...(p.warnings || []).map(x => K.alert(K.up(x), 'warning'))];
      });
      function submit() {
        const p = preview, value = String(watts * 1000);
        sign(ctx, {
          title: 'Cap ' + id, verb: go.textContent, tone: (p.knocked_offline || []).length ? 'destructive' : 'primary', note: (p.warnings || []).join(' '),
          rows: [['SUBSTATION', stationName(s)], ['CAP EACH', watts ? W(watts * 1000) : 'NONE'], ['SHARE AFTER', W(p.share_after_mw)], ['LOSE POWER', p.offline_checked ? String((p.knocked_offline || []).length) : '—', (p.knocked_offline || []).length ? 'destructive' : null], ['SIGNS AS', K.up((p.signed_as && p.signed_as.player_id) || '—')]],
          sign: async () => { const r = await S.changeSubstation({ station: id, value, player: p.signed_as && p.signed_as.player_id, preview: p }, ctx.alive); return { message: r.summary || 'CAP SET' }; },
        }, () => Shell.go('#energy/grid/' + id));
      }
      const left = K.sec('CAP EACH · WATTS', field('Cap per connection in watts', watts, v => { watts = Math.round(v); run(); }), K.kv('NOW', capText(s)), K.kv('SHARE NOW', W(s.share_mw)), K.kv('WITHOUT A CAP', W(s.uncapped_share_mw)), K.kv('CONNECTED', K.num(s.connection_count)));
      run(true);
      return [head(stationName(s), '#energy/grid/' + id, 'SET CAP'), s.can_update ? null : K.alert(K.up(s.standing || 'NOT YOURS TO CAP'), 'warning'),
        K.grid('220px minmax(0, 1fr)', left, effect), status, K.row(K.sp(), K.btn('CANCEL', 'secondary', '#energy/grid/' + id), go)];
    }, 'READING ' + id);
  }

  function allocate(ctx, want) {
    ctx.host.append(head('GRID', '#energy/grid', 'NEW ALLOCATION'));
    ctx.load(async () => {
      const acct = await S.accountContext();
      return { operator: acct.player_id, sources: await S.contributionSources(acct.player_id) };
    }, ({ operator, sources }) => {
      const players = sources.players || [];
      let from = operator, src = null, to = want || null, watts = 0, estimate = null;
      const toSec = K.col(), afterSec = K.col(), status = K.col(), go = K.btn('ALLOCATE', 'primary', submit);
      const dest = () => (src ? (src.destinations || []).find(d => d.id === to) : null);
      const run = follower(ctx, status, async () => (to && watts > 0 ? S.contributionEstimate(to, watts * 1000) : null), est => {
        estimate = est;
        const d = dest();
        go.textContent = watts > 0 ? 'ALLOCATE ' + ws(watts * 1000) : 'ALLOCATE';
        K.disable(go, !(src && d && est && watts > 0));
        afterSec.replaceChildren();
        if (!src) return null;
        afterSec.append(K.sec('AFTER', K.grid(G4, K.col(K.L('SPARE NOW', 'hint'), K.L(ws(src.headroom_mw))), K.col(K.L('SPARE AFTER', 'hint'), K.L(ws(src.headroom_mw - watts * 1000), src.headroom_mw - watts * 1000 < 0 ? 'destructive' : null)),
          K.col(K.L('EACH NOW', 'hint'), K.L(est ? ws(est.current_mw) : '—')), K.col(K.L('EACH AFTER', 'hint'), K.L(est ? ws(est.projected_mw) : '—', 'primary')))));
        return null;
      });
      async function loadSource() {
        src = null;
        toSec.replaceChildren(K.loading('READING'));
        run(true);
        try {
          const r = await S.contributionSource(operator, from, want && isId(want, 4) ? want : undefined);
          if (!ctx.alive() || r.player_id !== from) return;
          src = r;
          const ds = r.destinations || [];
          if (!ds.some(d => d.id === to)) to = ds.length ? ds[0].id : null;
          toSec.replaceChildren();
          K.add(toSec, [ds.length ? K.radios('sx-at', ds.map(d => [d.id, d.id + (d.id === (r.substation && r.substation.id) ? ' · JOINED' : '')]), to, id => { to = id; run(); }) : K.empty('NO SUBSTATION TO GIVE TO'),
            K.kv('SPARE', W(r.headroom_mw), 'primary')]);
          const d = dest();
          if (d && d.sharing) toSec.append(K.tight(K.L('GIVING ' + ws(d.sharing.power_mw), 'hint'), K.sp(), K.link('STOP', () => stop(d), 'destructive')));
          run(true);
        } catch (e) { if (ctx.alive()) toSec.replaceChildren(K.failed(e)); }
      }
      const planFor = (d, additional) => ({ operator, player: from, destination: d.id, additional, sharing: d.sharing || null });
      const send = async pl => { const r = await S.distributeEnergy(pl); if (!r || r.ok !== true) throw Error((r && r.error) || 'Not confirmed.'); return r; };
      function stop(d) {
        sign(ctx, { title: 'Stop giving power', verb: 'STOP', tone: 'destructive', rows: [['FROM', from], ['TO', d.id], ['POWER', W(d.sharing.power_mw)]],
          sign: async () => { await send(planFor(d, 0)); return { message: 'STOPPED' }; } });
      }
      function submit() {
        const d = dest(), mw = watts * 1000;
        sign(ctx, {
          title: 'New allocation', verb: go.textContent,
          rows: [['FROM', from], ['TO', d.id], ['ADDS', W(mw)], d.sharing ? ['TOTAL THERE', W(d.sharing.power_mw + mw)] : null, ['SPARE AFTER', W(src.headroom_mw - mw), src.headroom_mw - mw < 0 ? 'destructive' : null], ['EACH AFTER', estimate ? W(estimate.projected_mw) : '—', 'primary']].filter(Boolean),
          sign: async () => { const r = await send(planFor(d, mw)); return { message: 'GIVING ' + ws(r.power_mw == null ? mw : r.power_mw) }; },
        });
      }
      const shown = players.slice(0, 5);
      const other = players.length > 5 ? K.input('Player id', 'ANOTHER · 1-N', '', v => { const id = v.trim(); if (players.some(p => p.id === id)) { from = id; loadSource(); } }) : null;
      const c1 = flush(K.sec('FROM', ...K.radios('sx-af', shown.map(p => [p.id, K.up(p.id === operator ? 'YOU' : p.name || p.id) + ' ' + p.id]), from, id => { from = id; loadSource(); }), other));
      const c2 = K.sec('TO', toSec);
      const c3 = K.sec('POWER · WATTS', field('Power in watts', watts, v => { watts = Math.max(0, Math.round(v)); run(); }));
      loadSource();
      return [K.grid('minmax(0, 1fr) minmax(0, 1fr) 224px', c1, c2, c3), afterSec, status, K.row(K.sp(), K.btn('CANCEL', 'secondary', '#energy/grid'), go)];
    }, 'READING SOURCES');
  }

  function guildGrid(ctx, id) {
    ctx.load(async () => {
      const guild = id || (await S.accountContext()).guild_id;
      if (!isId(guild, 0)) return { none: true };
      return { guild, wall: await S.guildDistribution(guild) };
    }, d => {
      if (d.none) return [head('GRID', '#energy/grid', 'GUILD GRID'), K.empty('NOT IN A GUILD')];
      const subs = d.wall.substations || [], cells = d.wall.cells || [], darkN = cells.filter(c => c.dark).length;
      return [head('GRID', '#energy/grid', 'GUILD GRID'), K.row(who(d.guild, d.wall.scope_word, 'primary'), K.sp(), door(d.guild)),
        K.grid(G4, K.stat('SUBSTATIONS', String(subs.length)), K.stat('MEMBERS', K.num(cells.length)), K.stat('OFFLINE', String(darkN), null, darkN ? 'destructive' : null), K.stat('READ', K.ago(Date.now() - (d.wall.age_ms || 0)), 'AGO')),
        subs.length ? K.table([['SUBSTATION', 24], ['MEMBERS', 14], ['OFFLINE', 14], ['SHARE EACH', 16], ['CAPACITY', 16], ['NEEDS', 16]], subs.map(s => [s.id, K.num(s.members_in_scope), s.dark ? K.L(String(s.dark), 'destructive') : '0', W(s.share_mw), W(s.capacity_mw), s.largest_need_mw && s.dark ? K.L(ws(s.largest_need_mw), 'warning') : '—']),
          { onRow: i => Shell.go('#energy/grid/' + subs[i].id), doors: (r, i) => door(subs[i].id, subs[i].owner) }) : K.empty('NO SUBSTATIONS')];
    }, 'READING THE GUILD GRID');
  }

  /* ── Market ───────────────────────────────────────────────────────────── */
  const rentable = p => p && p.policy === 'openMarket' && p.provider && Number.isSafeInteger(p.provider.rate_amount) && p.provider.rate_amount >= 0 && !!p.provider.rate_denom &&
    ['capacity_min', 'capacity_max', 'duration_min', 'duration_max'].every(k => Number.isSafeInteger(p.provider[k])) && p.provider.capacity_min <= p.provider.capacity_max && p.provider.duration_min <= p.provider.duration_max;
  const ownerName = p => K.up((p.owner && (p.owner.name || p.owner.id)) || p.id);
  /* Alpha per KW per day runs from thousandths to tens of thousands: two figures under one, whole numbers above. */
  const perDay = v => (!known(v) ? '—' : Number(v) > 0 && Number(v) < 1 ? String(Number(Number(v).toPrecision(2))) : dec(Number(v)));
  function market(ctx, rest) {
    ctx.load(async () => {
      const e = await S.energy();
      const [m, ag] = await Promise.all([S.energyMarket(), soft(S.energyAgreements(e.player_id))]);
      return { e, m, ag };
    }, ({ e, m, ag }) => {
      const all = Array.isArray(m.providers) ? m.providers : [];
      const need = known(e.headroom_mw) && e.headroom_mw < 0 ? -e.headroom_mw : 0;
      let sort = 'cheap', chosen = isId(rest[0], 10) ? rest[0] : null, refusal = null;
      const body = K.col(); body.classList.add('sx-gap');
      /* What can be rented leads; offers closed to this player follow; the player's own come last, marked, and
         open under OFFERS: nobody rents from themselves. */
      const yours = p => !!(p.owner && p.owner.id && p.owner.id === e.player_id);
      const rank = p => (yours(p) ? 2 : rentable(p) ? 0 : 1);
      const sorted = () => {
        const rows = all.slice();
        if (sort === 'long') rows.sort((a, b) => (b.provider.duration_max || 0) - (a.provider.duration_max || 0));
        if (sort === 'big') rows.sort((a, b) => (b.provider.capacity_max || 0) - (a.provider.capacity_max || 0));
        return rows.map((p, i) => [p, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(x => x[0]);
      };
      function paint() {
        const rows = sorted().slice(0, 40), theirs = rows.filter(p => !yours(p));
        const sel = theirs.find(p => p.id === chosen) || theirs.find(rentable) || theirs[0] || null;
        const table = rows.length ? K.table([['PROVIDER', 30], ['RATE', 20], ['UP TO', 14], ['TERM', 18], ['PER DAY', 18]], rows.map(p => {
          const t = p.provider || {}, own = yours(p), tone = own || !rentable(p) ? 'hint' : null;
          const name = own ? K.tight(K.L('YOURS', 'hint'), K.link(p.id, '#energy/offers/' + p.id)) : K.L(ownerName(p).slice(0, 14), sel && p.id === sel.id ? 'primary' : tone);
          return [name, K.L(known(t.rate_amount) ? t.rate_amount + ' ' + denomName(t.rate_denom, t.denom_label) : '—', tone), W(t.capacity_max, tone), K.L(K.up((t.duration_min_text || '—') + '–' + (t.duration_max_text || '—')), tone),
            known(t.alpha_per_kw_day) ? K.L(perDay(t.alpha_per_kw_day), tone) : p.policy === 'openMarket' ? '—' : K.L(p.policy === 'guildMarket' ? 'GUILD' : 'CLOSED', 'hint')];
        }), { on: sel ? rows.indexOf(sel) : -1, onRow: i => { if (yours(rows[i])) return Shell.go('#energy/offers/' + rows[i].id); chosen = rows[i].id; refusal = null; paint(); }, doors: (r, i) => door(rows[i].id, rows[i].owner && rows[i].owner.id) }) : K.empty('NO OFFERS');
        const bought = ag.unread ? null : ag.bought || [];
        const rent = bought && bought.length ? K.table([['FROM', 34], ['POWER', 20], ['LEFT', 22], ['STATE', 24]], bought.map(a => [who(a.counterparty), W(a.capacity), K.L(blocks(a.blocks_remaining), a.active && a.blocks_remaining * (e.block_secs || 0) < 3600 ? 'warning' : null), agreementState(a, ag.height, e.block_secs)]),
          { onRow: i => Shell.go('#energy/offers/' + bought[i].id) }) : unreadNote(ag, 'NOTHING RENTED');
        /* YOU RENT is a box the width of the table above it: flush only when it holds a table of its own. */
        const renting = K.sec('YOU RENT', rent);
        if (bought && bought.length) flush(renting);
        const left = K.stack(K.row(pick([['cheap', 'CHEAPEST'], ['long', 'LONG TERM'], ['big', 'BIGGEST']], sort, v => { sort = v; paint(); }), K.sp(), K.L(theirs.length + ' OF ' + all.filter(p => !yours(p)).length, 'hint')), table, renting);
        body.replaceChildren(need ? K.alert('SHORT BY ' + ws(need), 'warning') : '', K.grid('minmax(0, 1fr) 224px', left, sel ? quote(sel) : K.sec('QUOTE', K.empty('NO OFFERS'))));
      }
      function quote(p) {
        const t = p.provider || {}, ok = rentable(p), mine = e.substation && e.substation.id, conns = Math.max(1, (e.substation && e.substation.connections) || 1);
        let watts = Math.ceil(Math.max(t.capacity_min || 0, Math.min(need || 0, t.capacity_max || 0)) / 1000), dur = t.duration_min || 0;
        const facts = K.col(), go = K.btn('RENT', 'primary', submit);
        go.style.alignSelf = 'stretch';
        const fit = () => ok && watts * 1000 >= t.capacity_min && watts * 1000 <= t.capacity_max && Number.isSafeInteger(dur) && dur >= t.duration_min && dur <= t.duration_max;
        const total = () => BigInt(watts * 1000) * BigInt(dur) * BigInt(t.rate_amount);
        function show() {
          const good = fit(), cost = good ? total() : null, shortOf = good && t.rate_denom === 'ualpha' && known(e.wallet_g) && Number(cost) > e.wallet_g * 1e6;
          facts.replaceChildren(K.kv('TO', mine ? K.link(mine, '#energy/grid/' + mine, 'primary') : K.L('NOT CONNECTED', 'destructive')),
            K.kv('POWER', K.up(ws(t.capacity_min) + '–' + ws(t.capacity_max)), watts * 1000 < t.capacity_min || watts * 1000 > t.capacity_max ? 'destructive' : 'hint'),
            K.kv('BLOCKS', blocks(t.duration_min) + '–' + blocks(t.duration_max), dur < t.duration_min || dur > t.duration_max ? 'destructive' : 'hint'),
            K.kv('PER KW · BLOCK', known(t.rate_amount) ? t.rate_amount + ' ' + denomName(t.rate_denom, t.denom_label) : '—'), K.kv('ALPHA · KW · DAY', perDay(t.alpha_per_kw_day)), K.kv('LASTS', span(dur * (e.block_secs || 0))), K.kv('YOUR SHARE', good ? W(Math.floor(watts * 1000 / conns)) : '—'),
            K.kv('TOTAL', good ? coin(cost.toString(), t.rate_denom, t.denom_label) : '—', 'primary'),
            ...(t.rate_denom === 'ualpha' ? [K.kv('YOU HAVE', known(e.wallet_g) ? dec(e.wallet_g) + ' ALPHA' : '—', shortOf ? 'destructive' : null)] : []));
          go.textContent = 'RENT ' + ws(watts * 1000);
          K.disable(go, !good || !mine);
        }
        function submit() {
          const cost = total(), capacity = watts * 1000, duration = dur;
          Shell.ticket({
            title: 'Rent · ' + ownerName(p), verb: 'RENT',
            rows: [['PROVIDER', ownerName(p) + ' ' + p.id], ['POWER', W(capacity)], ['BLOCKS', blocks(duration)], ['LASTS', span(duration * (e.block_secs || 0))], ['LANDS ON', mine], ['YOUR SHARE', W(Math.floor(capacity / conns))], ['TOTAL', coin(cost.toString(), t.rate_denom, t.denom_label), 'primary']],
            sign: async () => {
              try {
                const r = await S.rentEnergy({ player: e.player_id, substation: mine, provider: p.id, capacity, duration, terms: { ...t } }, ctx.alive);
                return { message: r.note || 'RENTED' + (r.agreement_id ? ' · ' + r.agreement_id : '') };
              } catch (err) { refusal = { id: p.id, words: say(err), capacity, duration, cost: coin(cost.toString(), t.rate_denom, t.denom_label) }; throw err; }
            },
          }).then(done => { if (!ctx.alive()) return; if (done) ctx.refresh(); else if (refusal) paint(); });
        }
        show();
        const sec = K.sec('QUOTE · ' + ownerName(p), ok ? null : K.alert(p.policy === 'openMarket' ? 'TERMS UNREADABLE' : p.policy === 'guildMarket' ? 'GUILD ONLY' : 'CLOSED', 'warning'),
          K.L('CAPACITY · W', 'hint'), field('Capacity in watts', watts, v => { watts = Math.round(v); show(); }), K.L('BLOCKS', 'hint'), field('Duration in blocks', dur, v => { dur = Math.round(v); show(); }), facts, go,
          K.tight(p.owner && p.owner.id ? who(p.owner.id, null, 'accent') : null, K.sp(), door(p.id, p.owner && p.owner.id)));
        if (refusal && refusal.id === p.id) {
          return K.stack(bad(K.sec('RENT REFUSED', K.T(refusal.words), K.kv('POWER', W(refusal.capacity)), K.kv('BLOCKS', blocks(refusal.duration)), K.kv('TOTAL', refusal.cost), K.L('NOTHING WAS SPENT', 'hint'),
            opt('SWEEP ALPHA FIRST', 'VAULT', 'SWEEP', '#energy/vault'), opt('ASK THE GUILD', 'NEED POWER', 'MESSAGE', () => Shell.talk()))), sec);
        }
        return sec;
      }
      paint();
      return body;
    }, 'READING THE MARKET');
  }
  function agreementState(a, height, blockSecs) {
    if (a.active) return a.blocks_remaining * (blockSecs || 0) < 3600 ? K.B('ENDING', 'warning') : K.B('ACTIVE');
    if (known(height) && height > 0 && a.start_block > height) return K.B('SCHEDULED');
    if (known(height) && height > 0 && a.end_block < height) return K.B('ENDED', 'destructive');
    return K.B('UNREAD');
  }

  /* ── Offers ───────────────────────────────────────────────────────────── */
  const ACCESS = { openMarket: ['OPEN', 'default'], guildMarket: ['GUILD', 'default'], closedMarket: ['CLOSED', 'warning'] };
  const coins = list => (Array.isArray(list) && list.length ? list.map(c => coin(c.amount, c.denom)).join(' · ') : '0');
  /* A stat holds one short number: the coin's name goes under it. */
  function coinStat(label, list) {
    if (!Array.isArray(list)) return K.stat(label, '—');
    if (list.length !== 1) return K.stat(label, String(list.length), list.length ? 'COINS' : null);
    const [amount, ...name] = coin(list[0].amount, list[0].denom).split(' ');
    return K.stat(label, amount, name.join(' '), 'primary');
  }
  function offers(ctx) {
    ctx.load(async () => {
      const e = await S.energy();
      const [pv, ag, hist] = await Promise.all([soft(S.energyProviders()), soft(S.energyAgreements(e.player_id)), soft(S.rentalHistory(e.player_id))]);
      return { e, pv, ag, hist };
    }, ({ e, pv, ag, hist }) => {
      const mine = pv.unread ? [] : pv.providers || [];
      const cards = mine.map(p => {
        const a = ACCESS[p.access] || ['UNREAD', 'default'], rate = p.rate || {};
        const b = K.bx(K.row(K.link('OFFER ' + p.id, '#energy/offers/' + p.id, 'primary'), K.sp(), K.B(p.substation_closing ? 'CLOSING' : a[0], p.substation_closing ? 'destructive' : a[1]), door(p.id)),
          K.bar(known(p.sold_mw) && p.capacity_max > 0 ? (p.sold_mw / p.capacity_max) * 100 : 0), K.kv('SOLD', K.tight(W(p.sold_mw), K.L('OF', 'hint'), W(p.capacity_max))),
          K.kv('RATE', known(rate.amount) ? rate.amount + ' ' + denomName(rate.denom) : '—'), K.kv('EARNED', coins(p.earnings), 'primary'),
          p.agreements_error ? K.L(K.up(p.agreements_error), 'warning') : null,
          K.tight(K.link('TERMS', '#energy/offers/' + p.id), K.sp(), K.link('COLLECT', () => providerAct(ctx, e.player_id, p, 'withdraw', {}))));
        b.firstChild.style.minHeight = '20px';
        return b;
      });
      const rows = ag.unread ? [] : [...(ag.bought || []).map(a => ({ ...a, way: 'IN' })), ...(ag.sold || []).map(a => ({ ...a, way: 'OUT' }))];
      const table = rows.length ? K.table([['WITH', 30], ['WAY', 12], ['POWER', 18], ['LEFT', 18], ['STATE', 22]], rows.map(a => [who(a.counterparty), a.way, W(a.capacity), blocks(a.blocks_remaining), agreementState(a, ag.height, e.block_secs)]),
        { onRow: i => Shell.go('#energy/offers/' + rows[i].id), doors: (r, i) => door(rows[i].id, rows[i].counterparty) }) : unreadNote(ag, 'NO AGREEMENTS');
      const ended = hist.unread ? null : hist.rentals || [];
      const soon = rows.filter(a => a.way === 'IN' && a.active).sort((a, b) => a.blocks_remaining - b.blocks_remaining)[0];
      return [K.grid('220px minmax(0, 1fr)', K.stack(K.L('YOUR OFFERS', 'hint'), ...(cards.length ? cards : [unreadNote(pv, 'NOTHING OFFERED')])),
        K.stack(flush(K.sec('AGREEMENTS · ' + rows.length, table)),
          flush(K.sec('ENDED', ended && ended.length ? K.table([['RENTAL', 24], ['OFFER', 24], ['POWER', 22], ['ENDED', 30]], ended.slice(0, 8).map(r => [r.id, r.provider || '—', W(r.capacity), blocks(r.end)]), { onRow: i => Shell.go('#energy/offers/' + ended[i].id) }) : unreadNote(hist, 'NO ENDED RENTALS'))))),
      K.row(K.L('SPARE TO SELL', 'hint'), K.L(ws(e.spare_mw)), e.selling && known(e.selling.income_g_day) ? K.L('EARNING ' + dec(e.selling.income_g_day) + ' A DAY', 'hint') : null, K.sp(),
        soon ? K.btn('RENEW ' + K.up(soon.counterparty || soon.id), 'secondary', '#energy/offers/' + soon.id) : null, K.btn(e.selling ? 'OFFER MORE' : 'NEW OFFER', 'primary', '#energy/offers/new'))];
    }, 'READING OFFERS');
  }
  /* One provider act: the backend's preview first, then the ticket. */
  async function providerAct(ctx, player, p, action, args, slot) {
    const plan = { player, provider: p.id, action, args };
    let preview;
    try { preview = await S.previewProvider(plan); } catch (e) { preview = { ok: false, problems: [say(e)] }; }
    if (!ctx.alive()) return;
    if (preview.ok !== true) {
      const words = K.up((preview.problems || []).join(' · ') || 'REFUSED');
      if (slot) slot.replaceChildren(K.alert(words)); else Shell.float({ w: 300, h: 120, scrim: true, render: (fit, close) => fit.append(K.alert(words), K.sp(), K.row(K.sp(), K.btn('CLOSE', 'secondary', close))) });
      return 'refused';
    }
    if (slot) slot.replaceChildren();
    return sign(ctx, {
      title: 'Offer ' + p.id, verb: { withdraw: 'COLLECT', delete: 'DELETE', access: 'SET' }[action] || 'SET', tone: action === 'delete' ? 'destructive' : 'primary',
      note: [preview.summary, ...(preview.warnings || [])].filter(Boolean).join(' '),
      rows: [['OFFER', p.id], action === 'withdraw' ? ['COLLECTS', coins(preview.earnings), 'primary'] : null, action === 'delete' ? ['RETURNS', coins(preview.collateral)] : null,
        ['OPEN AGREEMENTS', known(preview.open_agreements) ? String(preview.open_agreements) : '—', action === 'delete' && preview.open_agreements ? 'destructive' : null], ['SIGNS AS', K.up((preview.signed_as && preview.signed_as.player_id) || '—')]].filter(Boolean),
      sign: async () => { const r = await S.changeProvider({ ...plan, preview }, ctx.alive); return { message: r.summary || 'DONE' }; },
    }, action === 'delete' ? () => Shell.go('#energy/offers') : null);
  }
  function offer(ctx, id) {
    ctx.load(async () => {
      const [pv, e] = await Promise.all([S.energyProviders(), soft(S.energy())]);
      return { pv, e };
    }, ({ pv, e }) => {
      const p = (pv.providers || []).find(x => x.id === id);
      if (!p) return [head('OFFERS', '#energy/offers', 'OFFER ' + id), K.empty('NOT YOUR OFFER'), K.row(K.link('DOSSIER', () => Shell.dossier(id)), K.sp(), K.link('RENT FROM IT', '#energy/market/' + id))];
      const a = ACCESS[p.access] || ['UNREAD', 'default'], rate = p.rate || {}, status = K.col(), ags = p.agreements || [];
      const run = (action, args) => providerAct(ctx, pv.owner, p, action, args, status);
      const limit = (label, key, value, unit) => {
        let v = Math.round(value / unit);
        return K.col(K.L(label, 'hint'), K.tight(field(label, v, n => { v = Math.round(n); }), K.link('SET', () => run(key, { value: v * unit }))));
      };
      return [head('OFFERS', '#energy/offers', 'OFFER ' + id, K.B(p.substation_closing ? 'CLOSING' : a[0], p.substation_closing ? 'destructive' : a[1]), p.guild_owned ? K.B('GUILD') : null, K.sp(), door(id)),
        K.grid(G4, K.stat('SOLD', P(p.sold_mw), 'OF ' + ws(p.capacity_max)), K.stat('RATE', known(rate.amount) ? String(rate.amount) : '—', denomName(rate.denom) + ' KW·BLOCK'),
          coinStat('EARNED', p.earnings), K.stat('AGREEMENTS', p.agreements ? String(ags.length) : '—')),
        K.grid(G2, K.sec('POWER · WATTS', limit('SMALLEST', 'capacity_min', p.capacity_min, 1000), limit('LARGEST', 'capacity_max', p.capacity_max, 1000)),
          K.sec('TERM · BLOCKS', limit('SHORTEST', 'duration_min', p.duration_min, 1), limit('LONGEST', 'duration_max', p.duration_max, 1))),
        flush(K.sec('WHO CAN RENT', K.row(...K.radios('sx-ow', [['open', 'ANYONE'], ['guild', 'MY GUILD'], ['closed', 'NOBODY NEW']], { openMarket: 'open', guildMarket: 'guild', closedMarket: 'closed' }[p.access], policy => run('access', { policy }).then(r => { if (r === false && ctx.alive()) ctx.refresh(); }))))),
        status,
        flush(K.sec('AGREEMENTS', ags.length ? K.table([['WITH', 34], ['POWER', 22], ['LEFT', 22], ['ENDS', 22]], ags.map(g => [who(g.owner), W(g.capacity_mw), blocks(g.blocks_left), blocks(g.end_block)]), { onRow: i => Shell.go('#energy/offers/' + ags[i].id) })
          : p.agreements_error ? K.failed(p.agreements_error) : K.empty('NOBODY RENTS YET'))),
        K.row(K.L('FROM', 'hint'), p.substation_id ? K.link(p.substation_id, '#energy/grid/' + p.substation_id, 'primary') : K.L('—'), K.L('HELD', 'hint'), K.L(coins(p.collateral)), K.sp(),
          K.btn('DELETE', 'destructive', () => run('delete', {})), K.btn('COLLECT', 'primary', () => run('withdraw', {})))];
    }, 'READING ' + id);
  }
  function newOffer(ctx) {
    ctx.load(() => S.energy(), e => {
      const sell = e.selling, perDay = 86400 / (e.block_secs || 5.3);
      let watts = Math.max(1000, Math.floor((e.spare_mw || 0) / 1000)), rate = 1, days = 7;
      const facts = K.row(), go = K.btn('OPEN OFFER', 'primary', submit);
      function show() {
        const mw = watts * 1000, good = Number.isSafeInteger(mw) && mw >= 1e6 && (sell || (Number.isSafeInteger(rate) && rate >= 1 && Number.isSafeInteger(days) && days >= 1));
        facts.replaceChildren(K.L('SPARE', 'hint'), K.L(ws(e.spare_mw), mw > e.spare_mw ? 'warning' : null), sell ? '' : K.L('EARNS UP TO ' + alpha(mw * rate * perDay) + ' A DAY', 'hint'),
          mw < 1e6 ? K.L('AT LEAST 1 KW', 'destructive') : '', K.sp(), K.btn('CANCEL', 'secondary', '#energy/offers'), go);
        go.textContent = sell ? 'OFFER ' + ws(mw) + ' MORE' : 'OPEN OFFER';
        K.disable(go, !good);
      }
      function submit() {
        const mw = watts * 1000;
        sign(ctx, {
          title: sell ? 'Offer more' : 'New offer', verb: sell ? 'OFFER' : 'OPEN',
          rows: [['POWER', W(mw)], sell ? ['THROUGH', sell.provider_id] : ['PER KW · BLOCK', rate + ' ALPHA'], sell ? ['OFFERED NOW', W(sell.offered_mw)] : ['LONGEST', days + ' DAYS'],
            sell ? null : ['KW · DAY', K.num(rate * perDay) + ' ALPHA'], ['SPARE AFTER', W(e.spare_mw - mw), e.spare_mw - mw < 0 ? 'destructive' : null]].filter(Boolean),
          sign: async () => {
            const r = await S.sellEnergy({ player: e.player_id, powerMw: mw, rate: sell ? 1 : rate, maxDays: sell ? 1 : days, provider: (sell && sell.provider_id) || null, substation: (sell && sell.substation_id) || null, offered: sell ? sell.offered_mw : null }, ctx.alive);
            return { message: r.grew ? 'OFFERING ' + ws(r.grew.power_mw) : 'OFFER OPEN' + (r.substation_id ? ' · ' + r.substation_id : '') };
          },
        }, () => Shell.go('#energy/offers'));
      }
      const c1 = K.sec('POWER · WATTS', field('Watts offered', watts, v => { watts = Math.round(v); show(); }), sell ? K.kv('THROUGH', K.link(sell.provider_id, '#energy/offers/' + sell.provider_id, 'primary')) : null, sell ? K.kv('OFFERED NOW', W(sell.offered_mw)) : null, sell ? K.kv('SOLD', W(sell.sold_mw)) : null);
      const c2 = sell ? null : K.sec('PRICE · TERM', K.L('ALPHA PER KW · BLOCK', 'hint'), field('Rate', rate, v => { rate = Math.round(v); show(); }, 1),
        K.L('LONGEST · DAYS', 'hint'), field('Longest term in days', days, v => { days = Math.round(v); show(); }, 1), K.kv('WHO CAN RENT', 'ANYONE'));
      show();
      return [head('OFFERS', '#energy/offers', sell ? 'OFFER MORE' : 'NEW OFFER'), K.grid(G2, c1, c2), facts];
    }, 'READING POWER');
  }
  function agreement(ctx, id) {
    ctx.load(async () => {
      const e = await S.energy();
      const [ag, hist] = await Promise.all([S.energyAgreements(e.player_id, true), soft(S.rentalHistory(e.player_id))]);
      return { e, ag, hist };
    }, ({ e, ag, hist }) => {
      const inn = (ag.bought || []).find(a => a.id === id), a = inn || (ag.sold || []).find(x => x.id === id);
      if (!a) {
        const old = hist.unread ? null : (hist.rentals || []).find(r => r.id === id);
        return [head('OFFERS', '#energy/offers', 'AGREEMENT ' + id, old ? K.B('ENDED', 'destructive') : null),
          old ? K.sec('TERMS', K.kv('PROVIDER', old.provider || '—'), K.kv('POWER', W(old.capacity)), K.kv('STARTED', blocks(old.start)), K.kv('ENDED', blocks(old.end))) : K.empty('AGREEMENT NOT FOUND')];
      }
      const secs = e.block_secs || 0, len = a.end_block - a.start_block, done = len > 0 ? Math.max(0, Math.min(100, ((len - a.blocks_remaining) / len) * 100)) : 0;
      const ending = a.active && a.blocks_remaining * secs < 3600, from = inn ? a.counterparty : e.player_id, to = inn ? e.player_id : a.counterparty;
      const only = inn && (e.rentals || []).length === 1 && e.rentals[0].id === id;
      const status = K.col();
      let add = Math.max(1, len > 0 ? len : 1000), busy = false;
      const go = K.btn('RENEW', 'primary', renew);
      const label = () => { go.textContent = 'RENEW ' + blocks(add) + ' BLOCKS'; };
      async function renew() {
        if (busy || !(add > 0)) return;
        busy = true; K.disable(go, true); status.replaceChildren(K.loading('READING TERMS'));
        let terms;
        try { terms = await S.agreementTerms(id); } catch (err) { if (ctx.alive()) { status.replaceChildren(K.failed(err)); K.disable(go, false); } busy = false; return; }
        busy = false;
        if (!ctx.alive()) return;
        status.replaceChildren(); K.disable(go, false);
        const cost = BigInt(terms.capacity) * BigInt(terms.rate) * BigInt(add), end = (BigInt(terms.end_block) + BigInt(add)).toString();
        sign(ctx, {
          title: 'Renew ' + id, verb: 'RENEW',
          rows: [['POWER', W(Number(terms.capacity))], ['PER KW · BLOCK', terms.rate + ' ' + denomName(terms.denom)], ['ENDS NOW', blocks(terms.end_block)], ['ENDS AFTER', blocks(end), 'primary'], ['ADDS', span(add * secs)], ['COSTS', coin(cost.toString(), terms.denom), 'primary']],
          sign: async () => { const r = await S.extendAgreement(terms, end, ctx.alive); return { message: r && r.state === 'unconfirmed' ? 'UNCONFIRMED · ' + (r.reason || '') : 'RENEWED' }; },
        });
      }
      label();
      const out = [head('OFFERS', '#energy/offers', K.up(from) + ' → ' + K.up(to), agreementState(a, ag.height, secs), K.sp(), door(id, a.counterparty)),
        K.grid(G4, K.stat('POWER', P(a.capacity)), K.stat('LEFT', blocks(a.blocks_remaining), 'BLOCKS · ' + span(a.blocks_remaining * secs), ending ? 'warning' : null),
          K.stat('PER BLOCK', known(a.per_block) ? dec(a.per_block / 1e6) : '—', denomName(null, a.denom_label)), K.stat('WAY', inn ? 'IN' : 'OUT', inn ? 'RENTED' : 'SOLD')),
        K.bar(done, ending ? 'text-warning' : null),
        K.grid(G2, K.sec('TERMS', K.kv('FROM', who(from)), K.kv('TO', who(to)), K.kv('OFFER', K.link(a.provider_id, inn ? '#energy/market/' + a.provider_id : '#energy/offers/' + a.provider_id, 'primary')),
          K.kv('PER KW · BLOCK', known(a.rate_amount) ? a.rate_amount + ' ' + denomName(null, a.denom_label) : '—'), K.kv('STARTED', blocks(a.start_block)), K.kv('ENDS', blocks(a.end_block)), K.kv('ALLOCATION', a.allocation_id || '—')),
        K.sec('WHEN IT ENDS', only ? K.kv('YOU LOSE', W(e.rented_mw), 'warning') : K.kv(inn ? 'YOU LOSE UP TO' : 'YOU GET BACK', W(a.capacity), inn ? 'warning' : 'primary'),
          only ? K.kv('HEADROOM AFTER', W(e.headroom_mw - e.rented_mw), e.headroom_mw - e.rented_mw < 0 ? 'destructive' : 'primary') : null, K.kv('IN', span(a.blocks_remaining * secs)))), status];
      if (inn && a.owner === e.player_id) out.push(K.row(K.L('BLOCKS', 'hint'), field('Blocks to add', add, v => { add = Math.round(v); label(); }, 1), K.sp(), go));
      return out;
    }, 'READING ' + id);
  }

  /* ── Vault ────────────────────────────────────────────────────────────── */
  function baseUnits(text, exponent) {
    const m = /^(\d+)(?:\.(\d+))?$/.exec(String(text).trim().replace(/,/g, ''));
    if (!m || (m[2] || '').length > exponent) return null;
    const n = BigInt(m[1]) * 10n ** BigInt(exponent) + BigInt((m[2] || '').padEnd(exponent, '0') || '0');
    return n > 0n && n <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(n) : null;
  }
  const assetExp = a => (a.denom === 'ualpha' ? 6 : Number.isInteger(a.exponent) ? a.exponent : 0);
  const assetName = a => (a.denom === 'ualpha' ? 'ALPHA' : K.up(a.display_name || (a.guild_tag ? a.guild_tag : denomName(a.denom))));
  const assetAmount = a => (known(a.amount) ? dec(Number(a.amount) / Math.pow(10, assetExp(a))) : '—');
  function vault(ctx) {
    ctx.load(async () => {
      const acct = await S.accountContext(), me = acct.player_id;
      const [inv, settings, latest] = await Promise.all([S.transferInventory(me), soft(S.orderSettings('sweep')), soft(S.latestSweep(me))]);
      const args = settings.unread ? null : { to_owner_id: me, keep_reserve: settings.keep_reserve_alpha, min_send: settings.min_send_alpha, min_charge: settings.min_charge, include_bait: settings.include_bait === true };
      const dry = args ? await soft(S.sweepPreview(null, args)) : { unread: settings.unread };
      return { me, inv, settings, latest, args, dry };
    }, d => drawVault(ctx, d), 'READING THE VAULT');
    let off = null, gone = false;
    ctx.cleanup(() => { gone = true; if (off) off(); });
    Promise.resolve(S.sweepEvents(name => { if (name === 'board-mass-done' && ctx.alive()) ctx.refresh(); })).then(f => { if (gone) f(); else off = f; }).catch(() => {});
  }
  function drawVault(ctx, { me, inv, settings, latest, args, dry }) {
    const assets = Array.isArray(inv.assets) ? inv.assets : [];
    const own = assets.find(a => a.denom === 'ualpha' && !a.retained), kept = assets.filter(a => a.retained), team = inv.team || {};
    const others = known(team.alpha_ualpha) && own && known(own.amount) ? Math.max(0, team.alpha_ualpha - Number(own.amount)) : null;
    const sendable = assets.filter(a => a.sendable && !a.retained);
    let denom = sendable.length ? sendable[0].denom : null, setDenom = () => {};
    const held = assets.length ? K.table([['HELD', 40], ['AMOUNT', 34], ['', 26]], assets.map(a => [assetName(a) + (a.retained ? ' · HELD BACK' : a.guild_id ? ' · ' + a.guild_id : ''), assetAmount(a),
      a.retained ? K.link('COLLECT', collect) : a.sendable ? K.link('SEND', () => setDenom(a.denom)) : K.L('STAYS', 'hint')])) : K.empty('NOTHING HELD');
    function collect() {
      const status = heldStatus;
      status.replaceChildren(K.loading('CHECKING'));
      S.retainedPreview(me).then(p => {
        if (!ctx.alive()) return;
        if (p.ok !== true) return void status.replaceChildren(K.alert(K.up((p.problems || []).join(' · ') || 'REFUSED')));
        status.replaceChildren();
        sign(ctx, { title: 'Collect', verb: 'COLLECT', rows: [...(p.coins || []).map(c => ['COLLECTS', coin(c.amount, c.denom), 'primary']), ['INTO', 'YOUR VAULT']],
          sign: async () => { await S.collectRetained({ operator: me, player: me, preview: p }, ctx.alive); return { message: 'COLLECTED' }; } });
      }, e => { if (ctx.alive()) status.replaceChildren(K.failed(e)); });
    }
    const heldStatus = K.col();
    const left = K.stack(K.grid(G3, K.stat('ALPHA', own ? assetAmount(own) : '—'), K.stat('ON REPLICANTS', others == null ? '—' : alpha(others), known(team.players) ? Math.max(0, team.players - 1) + ' OF THEM' : null),
      kept.length === 1 ? K.stat('TO COLLECT', assetAmount(kept[0]), assetName(kept[0]), 'primary') : K.stat('TO COLLECT', String(kept.length), kept.length ? 'COINS' : null, kept.length ? 'primary' : null)),
    inv.bank_error ? K.failed(inv.bank_error) : null, held, heldStatus, lastSweep(latest));

    /* Sweep */
    const entries = dry.unread ? [] : dry.entries || [], skipped = dry.unread ? [] : dry.skipped || [];
    const auto = K.chk('SWEEP BY ITSELF', !settings.unread && settings.enabled, on => {
      const box = auto.querySelector('input'), note = sweepStatus;
      box.disabled = true;
      S.saveOrderSettings('sweep', me, settings, { ...settings, enabled: on }, ctx.alive).then(() => { if (ctx.alive()) ctx.refresh(); }, e => { if (!ctx.alive()) return; box.disabled = false; box.checked = !on; note.replaceChildren(K.failed(e)); });
    });
    if (settings.unread) auto.querySelector('input').disabled = true;
    const sweepStatus = K.col();
    const sweepGo = K.btn('SWEEP NOW', 'primary', () => sign(ctx, {
      title: 'Sweep', verb: 'SWEEP',
      rows: [['READY', dec(dry.total_alpha) + ' ALPHA', 'primary'], ['FROM', entries.length + ' REPLICANTS'], ['KEEPS BACK', dec(args.keep_reserve) + ' EACH'], ['TO', 'YOU ' + me], ['SENDER CHARGE', 'RESETS', 'warning']],
      sign: async () => { const r = await S.sweepNow(null, args, entries); return { message: 'SWEEPING ' + (r.accepted == null ? entries.length : r.accepted) + (r.skipped_stale ? ' · ' + r.skipped_stale + ' STALE' : '') }; },
    }));
    sweepGo.style.alignSelf = 'stretch';
    K.disable(sweepGo, !entries.length);
    const sweepSec = K.sec('SWEEP', dry.unread ? K.failed(say(dry.unread)) : [K.kv('READY', dec(dry.total_alpha) + ' ALPHA', entries.length ? 'primary' : null), K.kv('FROM', entries.length + ' OF ' + (entries.length + skipped.length)), K.kv('KEEPS BACK', dec(args.keep_reserve) + ' EACH')],
      auto, sweepStatus, sweepGo);

    /* Send */
    /* #energy/vault/to/1-N: Send with the recipient already named (a player card's Send in Comms). */
    let to = ctx.rest[0] === 'to' && isId(ctx.rest[1], 1) ? ctx.rest[1] : '', amount = '', preview = null, sendArgs = null;
    const toField = K.entry('To', 'NAME, ID OR ADDRESS', to, v => { to = v.trim(); stale(); }), amtField = K.entry('Amount', 'AMOUNT', '', v => { amount = v; stale(); });
    const picks = K.col(), leaves = K.col(), sendStatus = K.col(), sendGo = K.btn('SEND', 'primary', send);
    sendGo.style.alignSelf = 'stretch';
    const asset = () => sendable.find(a => a.denom === denom);
    function stale() { preview = null; leaves.replaceChildren(); sendStatus.replaceChildren(); const a = asset(); sendGo.textContent = a && amount ? 'SEND ' + K.up(amount) + ' ' + assetName(a) : 'SEND'; K.disable(sendGo, !a || !to || !amount); }
    function paintPicks() { picks.replaceChildren(sendable.length ? pick(sendable.map(a => [a.denom, assetName(a)]), denom, v => { denom = v; stale(); }) : K.empty('NOTHING TO SEND')); }
    setDenom = v => { denom = v; paintPicks(); stale(); toField.field.focus(); };
    async function resolve() {
      if (isId(to)) return to;
      const r = await S.sendLookup(to), hits = (r && r.hits) || [];
      if (hits.length === 1) return hits[0].to;
      if (!hits.length) throw Error((r && r.why) || 'Nobody found.');
      sendStatus.replaceChildren(...hits.slice(0, 5).map(h => K.tight(act(K.up((h.name || h.kind) + ' ' + (h.id || h.address || '')), () => { toField.field.value = to = h.to; stale(); }, 'accent'))));
      return null;
    }
    async function send() {
      const a = asset(), base = a ? baseUnits(amount, assetExp(a)) : null;
      if (!a || base == null) return void sendStatus.replaceChildren(K.alert('ENTER AN AMOUNT'));
      K.disable(sendGo, true); sendStatus.replaceChildren(K.loading('CHECKING'));
      try {
        const target = await resolve();
        if (!ctx.alive() || !target) { K.disable(sendGo, false); return; }
        sendArgs = { from: me, denom: a.denom, to: [{ player: target, amount: base }] };
        preview = await S.previewTransfer('send', sendArgs);
        if (!ctx.alive()) return;
        K.disable(sendGo, false);
        if (preview.refusal || preview.none_held) return void sendStatus.replaceChildren(K.alert(K.up((preview.refusal && preview.refusal.words) || 'NO HELD KEY CAN SIGN THIS')));
        sendStatus.replaceChildren();
        const effect = preview.effect || [];
        if (effect[0]) leaves.replaceChildren(K.kv('LEAVES', K.up(String(effect[0].value).split('→').pop().trim())));
        const pv = preview, sa = sendArgs;
        sign(ctx, {
          title: (pv.plan && pv.plan.label) || 'Send', verb: 'SEND',
          rows: [...effect.map(x => [x.label, x.value, x.warn ? 'warning' : null]), ['SIGNS', pv.signs_words || '—'], ['SIGNS AS', (pv.signs_as && pv.signs_as.words) || me]],
          sign: async () => { const r = await S.sendTransfer({ act: 'send', args: sa, preview: pv, operator: me }, ctx.alive); if (!r || r.ok !== true) throw Error((r && r.refusal && r.refusal.words) || 'Not confirmed.'); return { message: (r.result && r.result.words) || 'SENT' }; },
        });
      } catch (e) { if (ctx.alive()) { K.disable(sendGo, false); sendStatus.replaceChildren(K.failed(e)); } }
    }
    paintPicks(); stale();
    const sendSec = K.sec('SEND', toField, amtField, picks, leaves, sendStatus, sendGo);
    return K.grid('minmax(0, 1fr) 216px', left, K.stack(sweepSec, sendSec));
  }
  function lastSweep(latest) {
    if (!latest || latest.unread) return latest && latest.unread ? K.sec('LAST SWEEP', K.failed(say(latest.unread))) : null;
    const failed = latest.failed_players || [];
    return flush(K.sec('LAST SWEEP', K.kv('WHEN', K.ago(latest.started_ms) + ' AGO'), K.kv('SWEPT', dec(latest.swept_alpha) + ' ALPHA', 'primary'), K.kv('SENT', latest.ok + ' OF ' + latest.total, latest.finished ? null : 'warning'),
      failed.length ? K.table([['FAILED', 36], ['WHY', 64]], failed.slice(0, 5).map(f => [who(f.player_id, f.name), clip(K.L(K.up(f.reason || f.stage || '—')), 230)])) : null));
  }

  /* ── Routes ───────────────────────────────────────────────────────────── */
  /* The doors other windows already open: each lands on the nearest screen. */
  function legacy() {
    const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent), a = parts[1], b = parts[2], c = parts[3];
    if (a === 'market') {
      if (b === 'agreements' || b === 'providers') return 'offers';
      if (b === 'sell') return 'offers/new';
      if (b === 'extend') return isId(c, 11) ? 'offers/' + c : 'offers';
      if (b === 'compare') return 'market';
      return null;
    }
    if (!a || SUBS.some(s => s[0] === a)) return null;
    switch (a) {
      case 'margins': return 'power/margins';
      case 'infusions': return 'power/infuse';
      case 'transfers': return 'vault';
      case 'substations': case 'station': return isId(b, 4) ? 'grid/' + b : 'grid';
      case 'distribution': return isId(b, 4) ? 'grid/allocate/' + b : 'grid/allocate';
      case 'guild': return isId(b, 0) ? 'grid/guild/' + b : 'grid/guild';
      case 'providers': return 'offers';
      default: return 'power';
    }
  }
  function render(ctx) {
    const to = legacy();
    if (to) { history.replaceState(null, '', '#energy/' + to); return ctx.refresh(); }
    const [a, b, c] = ctx.rest;
    if (ctx.sub === 'grid') {
      if (a === 'allocate') return allocate(ctx, isId(b, 4) ? b : null);
      if (a === 'guild') return guildGrid(ctx, isId(b, 0) ? b : null);
      if (isId(a, 4)) return b === 'cap' ? setCap(ctx, a) : station(ctx, a);
      return grid(ctx);
    }
    if (ctx.sub === 'market') return market(ctx, ctx.rest);
    if (ctx.sub === 'offers') {
      if (a === 'new') return newOffer(ctx);
      if (isId(a, 10)) return offer(ctx, a);
      if (isId(a, 11)) return agreement(ctx, a);
      return offers(ctx);
    }
    if (ctx.sub === 'vault') return vault(ctx);
    if (a === 'margins') return margins(ctx);
    if (a === 'infuse') return infuse(ctx, 'infuse', [b]);
    if (a === 'defuse' && isId(b, 3)) return infuse(ctx, 'defuse', [b, isId(c, 1) ? c : null]);
    if (a === 'move' && isId(b, 3)) return infuse(ctx, 'migrate', [b, isId(c, 1) ? c : null]);
    return power(ctx);
  }
  Shell.register('energy', { about: 'Power, grid, market, offers, vault', subs: SUBS, render });
})();
