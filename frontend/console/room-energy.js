/* Structs Desktop — energy: power, grid, market, offers.
 *
 * Routes (all under #energy):
 *   power                       production and load; the offline view when power is short
 *   power/margins               every held player's supply against load
 *   power/infuse[/<alpha>]      infuse Alpha into a reactor
 *   power/defuse/3-N[/1-N]      take Alpha back; power/move/3-N[/1-N] moves it
 *   grid                        substations (load, share, cap) and every allocation
 *   grid/4-N                    a substation, opened; grid/4-N/cap caps it
 *   grid/allocate[/4-N]         give power to a substation
 *   grid/guild[/0-N]            a guild's substations
 *   market[/10-N|/shortfall]    rent
 *   offers                      what you sell, and every agreement
 *   offers/new                  offer terms; offers/10-N an offer; offers/11-N an agreement
 *   vault[/to/<id>]             moved to Assets: these open #assets (and #assets/send/to/<id>)
 *
 * Power is milliwatts everywhere. A rate is base units per milliwatt per block, which for a
 * micro-denominated coin (Alpha, guild tokens) is the same number in whole coins per KW per block:
 * that is how it is labelled.
 * A substation hands out 90% of what comes in (less what it allocates on), in equal shares, each held at the
 * station's cap: window.EnergyMath is that rule, for this room and for the offer card in Messages.
 * Every act that signs goes through Shell.ticket with the backend's own preview.
 */
(function () {
  'use strict';
  const K = window.Kit, S = window.ConsoleServices, Shell = window.Shell;
  const SUBS = [['power', 'POWER'], ['grid', 'GRID'], ['market', 'MARKET'], ['offers', 'OFFERS']];
  const G2 = 2, G4 = 4;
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
  /* Alpha, always through K.alpha: A takes ualpha, G takes Alpha. Exact unless told otherwise. */
  /* A figure that rounds to nothing is 0, never "-0" (K.alpha prints the sign of a negative zero). */
  const A = (u, t, exact) => (known(u) ? K.alpha(Number(u) / 1e6, t, exact === false ? null : { exact: true }) : K.L('—'));
  const G = (g, t, exact) => (known(g) ? K.alpha(g, t, exact === false ? null : { exact: true }) : K.L('—'));
  /* The same figure for a button or a stat's display face: no label face of its own. */
  const plain = node => { node.className = node.classList.contains('sx-alpha') ? 'sx-alpha' : ''; return node; };
  const isAlpha = (denom, label) => denom === 'ualpha' || (!denom && /alpha/i.test(label || ''));
  function denomName(denom, label, display) {
    if (isAlpha(denom, label)) return 'ALPHA';
    if (display) return K.up(display);
    const g = /^uguild\.(0-\d{1,9})$/.exec(denom || '');
    if (g) return 'TOKEN ' + g[1];
    return K.up(label && label !== '—' ? label : denom || '—');
  }
  /* A coin in base units, its unit beside it. Alpha and guild tokens are micro-units. */
  function coin(amount, denom, label, t, display) {
    if (!known(amount)) return K.L('—');
    if (isAlpha(denom, label)) return A(amount, t);
    return K.L(dec(Number(amount) / (/^u/.test(denom || '') || !denom ? 1e6 : 1)) + ' ' + denomName(denom, label, display), t);
  }
  /* A rate: whole coins per KW per block. */
  function rate(amount, denom, label, display, t) {
    if (!known(amount)) return K.L('—');
    return isAlpha(denom, label) ? G(amount, t) : K.L(amount + ' ' + denomName(denom, label, display), t);
  }
  const pct = f => (known(f) ? (Number(f) * 100).toFixed(1).replace(/\.0$/, '') + '%' : '—');
  const blocks = n => (known(n) ? Number(n).toLocaleString('en-US') : '—');
  /* A count of blocks as a length of time, where the backend gives the block time; else the blocks in full. */
  const lasts = (n, secs) => (!known(n) ? '—' : secs > 0 ? K.span(Number(n) * secs) : blocks(n) + ' BLOCKS');

  /* The chain's substation rule (keeper grid_context.go, v0.23), in whole milliwatts. */
  const whole = v => { try { return BigInt(Math.max(0, Math.round(Number(v) || 0))); } catch (e) { return 0n; } };
  const EnergyMath = {
    /* What a station can hand out: 90% of what comes in, less what it allocates on. */
    usable(capacityMw, loadMw) { const u = whole(capacityMw) * 9n / 10n - whole(loadMw); return u > 0n ? Number(u) : 0; },
    /* What each connection gets: an equal share of that, never more than the station's cap (0 = no cap). */
    share(capacityMw, loadMw, connections, capMw) {
      const s = Math.floor(this.usable(capacityMw, loadMw) / Math.max(1, Math.round(Number(connections) || 0)));
      return Number(capMw) > 0 ? Math.min(s, Number(capMw)) : s;
    },
    /* One connection's share before and after `addMw` more arrives at a station (negative takes it away).
       station: {capacity_mw, load_mw, connections, connection_max_mw}. null when the station is unread. */
    gain(station, addMw) {
      if (!station || !known(station.capacity_mw) || !known(station.connections)) return null;
      const now = this.share(station.capacity_mw, station.load_mw, station.connections, station.connection_max_mw);
      const after = this.share(Number(station.capacity_mw) + Number(addMw || 0), station.load_mw, station.connections, station.connection_max_mw);
      return { now, after, gain: after - now, capped: Number(station.connection_max_mw) > 0 && after >= Number(station.connection_max_mw) };
    },
    /* What an agreement costs: capacity (mW) × blocks × rate (base units per mW per block), exact, in base units. */
    cost(capacityMw, blockCount, rateAmount) { return (whole(capacityMw) * whole(blockCount) * BigInt(String(rateAmount))).toString(); },
    /* Where rented power can land: the station you are on first, then the ones you run, feed or have replicants on. */
    async landing() {
      const [e, allocs, subs] = await Promise.all([S.energy(), soft(S.allocations()), soft(S.energySubstations())]);
      const joined = e.substation && e.substation.id;
      return stationRows(subs, null, e, allocs).filter(s => !s.closing && (s.joined || s.run || s.fed || s.yours)).sort((a, b) => (b.id === joined) - (a.id === joined))
        .map(s => ({ id: s.id, name: s.name || null, role: role(s), joined: s.id === joined, capacity_mw: s.capacity_mw, load_mw: s.load_mw, connections: s.connections, share_mw: s.share_mw, connection_max_mw: s.connection_max_mw }));
    },
  };
  window.EnergyMath = EnergyMath;

  /* ── Pieces ───────────────────────────────────────────────────────────── */
  function act(text, fn, t) {
    const a = K.el('a', 'el');
    a.href = '#';
    a.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); fn(); });
    a.append(K.L(text, t));
    return a;
  }
  /* A name and its id; while names are hidden (M-22) another player is their id alone (own = one of yours). */
  const who = (id, name, t, own) => { const n = /^1-\d{1,9}$/.test(String(id || '')) ? Shell.named(name, id, own) : name; return id ? act(K.up(n && n !== id ? n + ' ' + id : id), () => Shell.dossier(id), t) : K.L('—'); };
  const door = (what, owner) => K.door('', null, () => Shell.talk(what, owner), 'Messages about ' + what);
  const head = (backText, backHash, title, ...more) => K.row(K.back(backText, backHash), K.L(K.up(title)), ...more);
  function opt(title, sub, verb, fn, t) {
    const b = K.bxrow(K.col(title && title.nodeType ? title : K.L(K.up(title)), K.L(K.up(sub), 'hint')), K.sp(), K.link(verb, fn, t));
    b.firstChild.classList.add('sx-flush');
    return b;
  }
  /* A column that holds a table gives way to its box, so the table scrolls inside itself and never widens the page. */
  const holder = () => { const c = K.col(); c.classList.add('sx-gap'); c.style.minWidth = '0'; c.style.alignSelf = 'stretch'; return c; };
  /* A number field wide enough for the figure it holds (the stepper's own width shows five digits). */
  function field(label, value, change, min, max) {
    const f = K.field(label, value, change, min, max), fit = () => { f.field.style.width = Math.max(48, String(f.field.value).length * 8 + 14) + 'px'; };
    f.field.addEventListener('input', fit);
    f.field.addEventListener('change', fit);
    fit();
    return f;
  }
  /* A label that gives way with an ellipsis at a width. */
  const clip = (l, px) => { l.classList.add('el'); l.style.display = 'block'; l.style.maxWidth = px + 'px'; l.title = l.textContent; return l; };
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

  /* YOUR POWER FOR over its reading ("5,440 MORE REPLICANTS"), whole on its own line. */
  function fitsRow(words, tone) {
    const r = K.col(K.L('YOUR POWER FOR', 'hint'), K.tight(K.sp(), K.L(words, tone)));
    r.classList.add('en-fits');
    return r;
  }

  /* ── Power ────────────────────────────────────────────────────────────── */
  function power(ctx) {
    ctx.load(async () => {
      const [e, wall, orders, inf, roster] = await Promise.all([S.energy(), soft(S.stations()), soft(S.orders()), soft(S.infusions()), soft(S.armada())]);
      return { e, wall, orders, inf, roster };
    }, d => drawPower(ctx, d), 'READING POWER');
  }
  function drawPower(ctx, { e, wall, orders, inf, roster }) {
    const cells = Array.isArray(wall.cells) ? wall.cells : null;
    const dark = cells ? cells.filter(c => c.dark) : [];
    const short = known(e.headroom_mw) && e.headroom_mw < 0, secs = e.block_secs || 0;
    const out = [];
    /* LOAD is what your structs draw and what you give out, together: the part given out is named on the tile. */
    const givenOut = known(e.load_mw) && e.load_mw > 0 ? ws(e.load_mw) + ' GIVEN OUT' : null;
    if (short || dark.length) {
      out.push(K.alert(short && !dark.length ? 'POWER SHORT' : 'POWER DROPPED · ' + dark.length + ' OFFLINE'));
      out.push(K.grid(G4, K.stat('LOAD', P(e.draw_mw), givenOut), K.stat('USABLE', P(e.supply_mw), null, short ? 'destructive' : null),
        short ? K.stat('SHORT BY', P(-e.headroom_mw), null, 'destructive') : K.stat('HEADROOM', P(e.headroom_mw), null, e.state === 'thin' ? 'warning' : null),
        K.stat('YOURS OFFLINE', cells ? String(dark.length) : '—', cells ? 'OF ' + cells.length : null, 'warning')));
    } else {
      out.push(K.grid(G4, K.stat('LOAD', P(e.draw_mw), [known(e.supply_mw) ? 'OF ' + ws(e.supply_mw) : null, givenOut].filter(Boolean).join(' · ') || null), K.stat('USABLE', P(e.supply_mw)),
        K.stat('HEADROOM', P(e.headroom_mw), null, e.state === 'thin' ? 'warning' : null),
        K.stat('YOURS ONLINE', cells ? String(cells.length) : '—', cells ? 'OF ' + cells.length : null, 'primary')));
    }

    const sources = ownSources(e, inf);
    if (e.substation && e.substation.id) sources.push([K.link('SUBSTATION ' + e.substation.id, '#energy/grid/' + e.substation.id, 'primary'), W(e.shared_mw), K.B('SHARED')]);
    const rentals = Array.isArray(e.rentals) ? e.rentals : [];
    const soonest = rentals.reduce((m, r) => (known(r.blocks_remaining) && (m == null || r.blocks_remaining < m.blocks_remaining) ? r : m), null);
    if (rentals.length || e.rented_mw > 0) sources.push([K.link('RENTED · ' + rentals.length, '#energy/offers', 'primary'), W(e.rented_mw), soonest ? K.B(lasts(soonest.blocks_remaining, secs) + ' LEFT', soonest.blocks_remaining * secs < 3600 ? 'warning' : 'default') : K.B('RENTED')]);

    /* One load figure: what your structs draw and what you give out add up to the LOAD tile. Replicants draw
       on their own supply, so they are listed apart and are no part of it. */
    const structsMw = known(e.draw_mw) && known(e.load_mw) ? e.draw_mw - e.load_mw : null;
    const load = [['YOUR STRUCTS', W(structsMw), K.B(short ? 'SHORT' : 'ONLINE', short ? 'destructive' : 'default')], [K.link('GIVEN OUT', '#energy/grid', 'primary'), W(e.load_mw), K.B('ALLOCATED')]];
    const theirs = [];
    if (cells) {
      /* D14: a replicant counts under the behaviour the Roster counts it under (Armada's own rule and names, when
         its file is loaded and the roster was read), so Power and Roster cannot differ; else the wall's own group. */
      const A = window.ConsoleArmada, rows = A && A.behaviourOf && roster && !roster.unread && Array.isArray(roster.rows) ? new Map(roster.rows.map(r => [r.player_id, r])) : null;
      const groupOf = c => (rows && rows.has(c.id) && A.behaviourOf(rows.get(c.id))) || c.group || 'other';
      const label = name => (rows && A.behaviourLabel && name !== 'other' ? A.behaviourLabel(roster.profiles, name) : K.up(name));
      const groups = new Map();
      for (const c of cells) {
        if (c.id === e.player_id) continue;
        const k = groupOf(c), g = groups.get(k) || { n: 0, draw: null, dark: 0 };
        g.n++; if (known(c.draw_mw)) g.draw = (g.draw || 0) + c.draw_mw; if (c.dark) g.dark++;
        groups.set(k, g);
      }
      for (const [name, g] of groups) theirs.push([K.num(g.n) + ' ' + label(name), W(g.draw), K.B(g.dark ? g.dark + ' OFFLINE' : 'ONLINE', g.dark ? 'destructive' : 'default')]);
    }
    const left = K.stack(flush(K.sec('SOURCES', K.table([['SOURCE', 50], ['USABLE', 22], ['STATE', 28]], sources))),
      flush(K.sec('YOUR LOAD', K.table([['WHERE', 50], ['DRAW', 22], ['STATE', 28]], load))),
      theirs.length || wall.unread ? flush(K.sec('REPLICANTS · THEIR OWN LOAD', theirs.length ? K.table([['BEHAVIOUR', 50], ['DRAW', 22], ['STATE', 28]], theirs) : null, wall.unread ? K.failed(say(wall.unread)) : null)) : null,
      K.tight(K.sp(), K.link('MARGINS', '#energy/power/margins')));

    const plan = e.online_plan || {}, auto = e.infuse || {};
    const infuseSec = K.sec('INFUSE', K.kv('ALPHA READY', known(e.wallet_g) ? G(Math.floor(e.wallet_g)) : '—'),
      plan.infuse_g > 0 ? K.kv('TO STAY ONLINE', G(plan.infuse_g, 'warning')) : null,
      K.kv('COMMISSION', e.reactor ? pct(e.reactor.commission) : '—'),
      K.kv('BY ITSELF', auto.enabled ? 'ON' : 'OFF', auto.enabled ? 'primary' : null),
      K.kv('KEEP BACK', known(auto.keep_grams) ? G(auto.keep_grams) : '—'),
      /* How many more of the unit the player's OWN headroom carries (not the station's figure Replicate shows as
         POWER FOR · ON STATION): the label says whose, and the reading goes under it when the box is narrow. */
      known(e.room) ? fitsRow(K.num(e.room) + ' MORE ' + K.up(e.unit || 'struct') + (e.room === 1 ? '' : 'S'), e.room < 1 ? 'warning' : null) : null);
    let right = infuseSec;
    if (short || dark.length) {
      const fix = [];
      if (short) fix.push(opt('RENT ' + ws(-e.headroom_mw), 'MARKET', 'RENT', '#energy/market/shortfall', 'primary'));
      if (plan.infuse_g > 0) fix.push(opt(K.tight(K.L('INFUSE'), G(plan.infuse_g)), 'TO STAY ONLINE', 'INFUSE', '#energy/power/infuse/' + Math.ceil(plan.infuse_g)));
      for (const p of (plan.pause || []).slice(0, 3)) fix.push(opt(p.name || p.id, 'FREES ' + ws(p.draw_mw), 'OPEN', () => Shell.dossier(p.id)));
      fix.push(opt('ASK THE GUILD', 'NEED POWER', 'MESSAGE', () => Shell.talk()));
      right = K.stack(K.sec('FIX', ...fix), infuseSec);
      if (dark.length) {
        left.prepend(flush(bad(K.sec('OFFLINE NOW', K.table([['WHO', 50], ['DRAW', 22], ['SHORT BY', 28]],
          dark.slice(0, 8).map(c => [who(c.id, c.name), W(c.draw_mw), known(c.headroom_mw) && c.headroom_mw < 0 ? K.L(ws(-c.headroom_mw), 'warning') : '—'])),
          dark.length > 8 ? K.L((dark.length - 8) + ' MORE', 'hint') : null))));
      }
    }
    /* 224: the widest one-line reading in the box is 20 characters and the gap; YOUR POWER FOR takes two lines. */
    out.push(K.grid('minmax(0, 1fr) 224px', left, right));

    const order = !orders.unread && Array.isArray(orders.orders) ? orders.orders.find(o => o.id === 'infuse') : null;
    const foot = K.row(soonest ? K.L('RENTAL ENDS IN ' + lasts(soonest.blocks_remaining, secs), 'warning') : null, K.sp());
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

  /* What the player's own capacity is made of: one row per infusion of theirs, a reactor or a generator struct.
     A generator is a struct on a planet: it is marked, because it can be destroyed and its Alpha does not come back.
     What the rows do not add up to is one more row (OTHER), never folded into another.
     With the infusions unread the capacity is one row and names no source. */
  function ownSources(e, inf) {
    const rows = inf && !inf.unread && Array.isArray(inf.infusions) ? inf.infusions.filter(h => h.player_id === e.player_id && Number(h.fuel_ualpha) > 0) : null;
    if (!rows || !rows.length) return [['YOUR OWN', W(e.own_mw), K.B(rows ? 'ACTIVE' : 'SOURCES UNREAD', rows ? 'default' : 'warning')]];
    const out = rows.slice().sort((a, b) => (Number(b.capacity_mw) || 0) - (Number(a.capacity_mw) || 0)).map(h => {
      const struct = h.destination_type !== 'reactor';
      const state = h.destroyed ? ['DESTROYED', 'destructive'] : h.dead || h.ratio === 0 ? [h.generator_disabled ? 'OFF' : 'DEAD', 'destructive'] : h.validator_jailed ? ['JAILED', 'warning'] : struct ? ['DESTRUCTIBLE', 'warning'] : ['ACTIVE', 'default'];
      return [act(K.up((struct ? '' : 'REACTOR ') + (h.destination_label || h.destination_id)), () => Shell.dossier(h.destination_id)), W(h.dead || h.ratio === 0 ? 0 : h.capacity_mw), K.B(state[0], state[1])];
    });
    const listed = rows.reduce((n, h) => n + (h.dead || h.ratio === 0 ? 0 : Number(h.capacity_mw) || 0), 0), rest = known(e.own_mw) ? e.own_mw - listed : 0;
    if (Math.abs(rest) >= 1000) out.push(['OTHER', W(rest), K.B('NOT LISTED')]);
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
      let held = null, reactor, target = null, amount, prefilled = false, capU = null;
      if (op === 'infuse') {
        if (!reactors.length) return K.empty('NO REACTORS');
        reactor = (reactors.find(r => r.is_our_guild && !r.jailed) || reactors[0]).id;
        const have = me ? Math.floor(me.alpha_ualpha / 1e6) : 0;
        amount = /^\d{1,12}$/.test(args[0] || '') ? Number(args[0]) : Math.max(0, have - keep);
        prefilled = true;
      } else {
        held = holdings.find(h => h.destination_id === args[0] && h.player_id === (args[1] || d.player_id) && h.reversible);
        if (!held) return K.empty('NOTHING INFUSED THERE');
        reactor = held.destination_id;
        amount = Math.floor((held.fuel_ualpha - (held.defusing_ualpha || 0)) / 1e6);
        if (op === 'migrate') { const t = reactors.find(r => r.id !== reactor); if (!t) return K.empty('NO OTHER REACTOR'); target = t.id; }
      }
      const plan = () => ({ op, operator: d.player_id, holder: held ? held.player_id : d.player_id, address: held ? held.address : d.address, reactor, target, amount: Math.round(amount * 1e6) });
      const status = K.col(), after = K.col(), go = K.btn(title, 'primary', submit);
      /* What the player holds and what the reactor still takes are the preview's own reads: the form shows those
         figures, the same ones AFTER is worked from. */
      const haveRow = K.col(), capRow = K.col();
      if (op === 'infuse') K.put(haveRow, K.kv('YOU HAVE', me ? A(me.alpha_ualpha) : '—'));
      let preview = null, amountField = null;
      const over = () => capU != null && Math.round(amount * 1e6) > capU;
      const run = follower(ctx, status, () => S.previewInfusion(plan()), p => {
        preview = p && p.ok === true ? p : null;
        K.put(go, title + ' ', plain(G(amount)));
        K.disable(go, !preview);
        after.replaceChildren();
        if (!p) return null;
        const f = p.facts || {};
        if (op === 'infuse') {
          capU = known(f.stake_cap_headroom_ualpha) ? Number(f.stake_cap_headroom_ualpha) : null;
          if (known(f.balance_ualpha)) K.put(haveRow, K.kv('YOU HAVE', A(f.balance_ualpha)));
          K.put(capRow, capU != null ? K.kv('REACTOR TAKES', A(capU), over() ? 'destructive' : null) : null);
          /* The amount the form opened with is held to what the reactor takes and what is held, less what is kept
             back: the form never opens on a figure it would refuse. A figure the player typed is theirs. */
          if (prefilled) {
            prefilled = false;
            const most = Math.max(0, Math.floor(Math.min(capU != null ? capU / 1e6 : Infinity, known(f.balance_ualpha) ? f.balance_ualpha / 1e6 - keep : Infinity)));
            if (Number.isFinite(most) && amount > most) {
              amount = most;
              if (amountField) { amountField.field.value = most; amountField.field.dispatchEvent(new Event('change')); }
              run(true);
              return null;
            }
          }
          /* Over what the reactor takes there is no AFTER: the backend's refusal stands alone. */
          if (over()) return [K.alert(K.up(p.refusal || 'REFUSED')), ...(p.warnings || []).map(w => K.alert(K.up(w), 'warning'))];
        }
        const rows = [['USABLE', W(f.capacity_mw), K.L(ws(f.capacity_after_mw), 'primary')],
          ['HEADROOM', known(f.capacity_mw) && known(f.load_mw) ? W(f.capacity_mw - f.load_mw) : '—', K.L(ws(f.headroom_after_mw), f.headroom_after_mw < 0 ? 'destructive' : 'primary')]];
        if (op === 'infuse') rows.push(['ALPHA', A(f.balance_ualpha), A(f.balance_after_ualpha)], ['GAINED', '—', K.L(ws(f.net_mw), 'primary')], ['COMMISSION', '—', pct(f.commission)]);
        else if (op === 'defuse') rows.push(['INFUSED', A(f.staked_ualpha), A(f.staked_ualpha - p.amount_ualpha)], ['LOST', '—', K.L(ws(f.capacity_lost_mw), 'warning')]);
        else rows.push(['COMMISSION', pct(f.from_commission), pct(f.to_commission)], ['CHANGE', '—', K.L(ws(f.net_mw), f.net_mw < 0 ? 'warning' : 'primary')]);
        K.add(after, [flush(K.sec('AFTER', K.table([['', 40], ['NOW', 30], ['AFTER', 30]], rows)))]);
        if (known(f.cooldown_secs)) after.append(K.sec('IT TAKES', K.kv('WAIT', K.span(f.cooldown_secs))));
        return [p.ok === true ? null : K.alert(K.up(p.refusal || 'REFUSED')), ...(p.warnings || []).map(w => K.alert(K.up(w), 'warning'))];
      });
      function submit() {
        const p = preview, pl = { ...plan(), preview: p }, f = p.facts || {};
        sign(ctx, {
          title, verb: title, tone: op === 'defuse' ? 'destructive' : 'primary', note: (p.warnings || []).join(' '),
          rows: [['ALPHA', G(amount)], [op === 'infuse' ? 'INTO' : 'FROM', 'REACTOR ' + reactor], op === 'migrate' ? ['TO', 'REACTOR ' + target] : null,
            ['USABLE AFTER', W(f.capacity_after_mw)], ['HEADROOM AFTER', W(f.headroom_after_mw), f.headroom_after_mw < 0 ? 'destructive' : 'primary'],
            op === 'infuse' ? ['ALPHA AFTER', A(f.balance_after_ualpha)] : ['WAIT', K.span(f.cooldown_secs)]].filter(Boolean),
          sign: async () => { const r = await S.changeInfusion(pl); return { message: title + ' SENT' + (r && r.tx && r.tx !== '(pending)' ? '' : ' · PENDING') }; },
        });
      }
      amountField = field('Alpha', amount, v => { if (v === amount) return; amount = v; prefilled = false; run(); });
      const amountSec = K.sec('ALPHA', amountField,
        op === 'infuse' ? haveRow : K.kv('INFUSED', A(held.fuel_ualpha)), op === 'infuse' ? capRow : null,
        op === 'infuse' ? K.kv('KEEP BACK', G(keep)) : K.kv('HELD BY', who(held.player_id, held.player_name)));
      const choose = (label, name, list, value, set) => flush(K.sec(label, ...K.radios(name, list.map(r => [r.id, rname(r) + ' · ' + pct(r.commission) + (r.jailed ? ' · JAILED' : '')]), value, id => { set(id); run(); })));
      const left = K.stack(amountSec,
        op === 'infuse' ? choose('INTO', 'sx-into', reactors, reactor, id => { reactor = id; }) : K.sec('FROM', K.kv('REACTOR', reactor), K.kv('COMMISSION', pct(held.commission))),
        op === 'migrate' ? choose('TO', 'sx-to', reactors.filter(r => r.id !== reactor), target, id => { target = id; }) : null);
      const takeBack = op === 'infuse' && known(d.unbonding_secs) && d.unbonding_secs > 0 ? K.sec('TO TAKE IT BACK', K.kv('WAIT', K.span(d.unbonding_secs))) : null;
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
      return [act(K.up(h.destination_label || h.destination_id), () => Shell.dossier(h.destination_id)), who(h.player_id, h.player_name), A(h.fuel_ualpha), W(h.capacity_mw),
        K.B(h.dead || h.ratio === 0 ? 'DEAD' : h.validator_jailed ? 'JAILED' : 'ACTIVE', h.dead || h.ratio === 0 ? 'destructive' : h.validator_jailed ? 'warning' : 'default'),
        h.reversible ? K.tight(K.link('TAKE BACK', '#energy/power/defuse/' + tail), K.link('MOVE', '#energy/power/move/' + tail)) : '—'];
    })) : K.empty('NOTHING INFUSED'))));
    if (pending.length) out.push(flush(K.sec('COMING BACK · ' + pending.length, K.table([['FROM', 30], ['BY', 24], ['ALPHA', 16], ['IN', 14], ['', 16]], pending.map(p => [p.reactor_id ? 'REACTOR ' + p.reactor_id : '—', who(p.player_id, p.player_name), A(p.amount_ualpha), K.span(p.eta_secs),
      K.link('KEEP IT IN', () => sign(ctx, { title: 'Keep it infused', verb: 'KEEP IN', rows: [['ALPHA', A(p.amount_ualpha)], ['REACTOR', p.reactor_id || '—']],
        sign: async () => { await S.cancelDefusion({ operator: d.player_id, row: p, amount: p.amount_ualpha }); return { message: 'KEPT IN' }; } }))])))));
    for (const r of (d.reactors || []).filter(r => r.jailed && r.is_our_guild)) {
      out.push(K.row(K.L('REACTOR ' + r.id + ' JAILED', 'warning'), K.sp(), K.link('RESTART', () => sign(ctx, { title: 'Restart reactor', verb: 'RESTART', rows: [['REACTOR', r.id], ['STATE', 'JAILED', 'warning']],
        sign: async () => { await S.restartReactor({ operator: d.player_id, reactor: r.id, validator: r.validator }); return { message: 'RESTART SENT' }; } }))));
    }
    return out;
  }

  /* ── Grid ─────────────────────────────────────────────────────────────── */
  /* One row per station, from three reads: every station on the chain with its capacity, load, connections and
     cap (the allocations read); the ones the player runs, with standing and what their connections take
     (substations); the ones the held players sit on (the wall). */
  function stationRows(subs, wall, e, allocs) {
    const byId = new Map(), at = id => { if (!byId.has(id)) byId.set(id, { id }); return byId.get(id); };
    for (const s of (allocs && !allocs.unread && allocs.substations) || []) Object.assign(at(s.id), { name: s.name || null, capacity_mw: s.capacity_mw, load_mw: s.load_mw, connections: s.connection_count, share_mw: s.connection_capacity_mw, connection_max_mw: s.connection_max_mw });
    for (const s of (subs && !subs.unread && subs.substations) || []) {
      const { joined, name, ...rest } = s, row = at(s.id);
      Object.assign(row, rest, { name: name || row.name || null, connections: s.connection_count, mine: s.owner === (e && e.player_id), run: !!s.standing || s.owner === (e && e.player_id) || !!s.guild_owned, yours: joined });
    }
    for (const s of (wall && !wall.unread && wall.substations) || []) {
      const row = at(s.id);
      for (const k of ['capacity_mw', 'load_mw', 'share_mw']) if (row[k] == null) row[k] = s[k];
      if (row.connections == null) row.connections = s.connections;
      /* A station the player runs counts everyone on it with no power (the galaxy snapshot, the rule Guild ▸ Members
         uses); any other station is known only by the player's own replicants there, and says so. */
      if (row.dark == null) { row.dark = s.dark; row.darkYours = true; }
      if (row.yours == null) row.yours = s.members_in_scope;
      row.need_mw = s.largest_need_mw;
    }
    const mineId = e && e.substation && e.substation.id;
    if (mineId) { const row = at(mineId); row.joined = true; if (row.connections == null) row.connections = e.substation.connections; }
    for (const d of (e && e.destinations) || []) if (d.key === 'guild') at(d.id).entry = true;
    for (const a of (allocs && !allocs.unread && allocs.allocations) || []) if (a.destination_id && a.source_object_id === (e && e.player_id)) { const row = at(a.destination_id); row.fed = (row.fed || 0) + (Number(a.power_mw) || 0); }
    if (e && e.selling && e.selling.substation_id) at(e.selling.substation_id).sells = e.selling.provider_id;
    return [...byId.values()];
  }
  /* A station has a name only when its owner gave it one: its id, and what it is to the player, stand in. */
  const stationName = s => K.up(s.name ? s.name + ' ' + s.id : s.id);
  function role(s) {
    const w = [];
    if (s.joined) w.push('JOINED');
    if (s.entry) w.push('ENTRY');
    if (s.mine) w.push('OWN'); else if (s.guild_owned) w.push('GUILD');
    if (s.sells) w.push('SELLS');
    if (!w.length && s.fed) w.push('FED');
    if (!w.length && s.yours) w.push('REPLICANTS');
    return w.slice(0, 2).join(' · ') || '—';
  }
  /* A station's load against what it can hand out (90% of what comes in): what it allocates on plus what its
     connections take through it. An unread draw leaves the load unknown; it is never drawn as empty. */
  function stationLoad(s, cells) {
    const total = known(s.capacity_mw) ? EnergyMath.usable(s.capacity_mw, 0) : 0, out = Number(s.load_mw) || 0;
    if (!total) return null;
    let drawn = known(s.drawn_mw) ? Number(s.drawn_mw) : null;
    if (drawn == null && Number(s.connections) === 0) drawn = 0;
    if (drawn == null && cells && known(s.share_mw)) {
      const on = cells.filter(c => c.substation === s.id);
      if (on.length && on.length >= Number(s.connections) && on.every(c => known(c.draw_mw) && known(c.capacity_mw))) drawn = on.reduce((n, c) => n + Math.min(s.share_mw, Math.max(0, c.draw_mw - c.capacity_mw)), 0);
    }
    return { total, out, drawn, pct: drawn == null ? null : Math.min(100, ((drawn + out) / total) * 100) };
  }
  function loadCell(l) {
    if (!l || l.pct == null) return '—';
    const w = K.el('div');
    w.style.width = '36px';
    w.append(K.bar(l.pct, l.pct > 90 ? 'text-warning' : null));
    return K.tight(w, K.L(Math.round(l.pct) + '%', l.pct > 90 ? 'warning' : null));
  }
  function stationState(s, l) {
    if (s.closing) return K.B('CLOSING', 'destructive');
    if (s.dark > 0) return K.B(s.dark + (s.darkYours ? ' YOURS OFF' : ' OFF'), 'destructive');
    if (l && l.pct != null && l.pct > 90) return K.B('FULL', 'warning');
    return K.B(known(s.capacity_mw) ? 'OK' : 'UNREAD');
  }
  const capText = s => (!known(s.connection_max_mw) ? '—' : Number(s.connection_max_mw) === 0 ? 'NO CAP' : ws(s.connection_max_mw));
  const mineOf = (allocs, me) => (allocs && !allocs.unread && Array.isArray(allocs.allocations) ? allocs.allocations : null);

  function grid(ctx) {
    ctx.load(async () => {
      const [e, subs, wall, allocs] = await Promise.all([S.energy(), soft(S.energySubstations()), soft(S.stations()), soft(S.allocations())]);
      return { e, subs, wall, allocs };
    }, ({ e, subs, wall, allocs }) => {
      const me = e.player_id, all = stationRows(subs, wall, e, allocs), cells = wall.unread ? null : wall.cells || [], mineId = e.substation && e.substation.id;
      const rank = s => (s.joined ? 0 : s.mine ? 1 : s.run ? 2 : s.fed ? 3 : s.yours ? 4 : 5);
      const order = (a, b) => rank(a) - rank(b) || (b.connections || 0) - (a.connections || 0);
      const yours = all.filter(s => rank(s) < 5).sort(order);
      let scope = 'yours';
      const list = holder();
      function paint() {
        const rows = scope === 'all' ? all.slice().sort(order) : yours;
        const table = rows.length ? K.table([['SUBSTATION', 22], ['IS', 16], ['LOAD', 18], ['EACH GETS', 13], ['CAP', 11], ['CONN', 8], ['STATE', 12]], rows.map(s => {
          const l = stationLoad(s, cells);
          return [clip(K.L(stationName(s), s.joined ? 'primary' : null), 110), role(s), loadCell(l), W(s.share_mw), capText(s), known(s.connections) ? K.num(s.connections) : '—', stationState(s, l)];
        }), { onRow: i => Shell.go('#energy/grid/' + rows[i].id), doors: (r, i) => door(rows[i].id, rows[i].owner) }) : (subs.unread ? K.failed(say(subs.unread)) : K.empty('NO SUBSTATIONS'));
        K.put(list, K.row(pick([['yours', 'YOURS · ' + yours.length], ['all', 'ALL · ' + all.length]], scope, v => { scope = v; paint(); })), table, subs.unread && rows.length ? K.failed(say(subs.unread)) : null);
      }
      paint();

      /* Every allocation, so GIVEN OUT is their sum. */
      const als = mineOf(allocs), out = als ? als.filter(a => a.source_object_id === me) : null;
      const given = out ? out.reduce((n, a) => n + (Number(a.power_mw) || 0), 0) : e.load_mw;
      const byStation = new Map(all.map(s => [s.id, s]));
      function stop(a) {
        const st = byStation.get(a.destination_id), g = EnergyMath.gain(st, -Number(a.power_mw));
        sign(ctx, { title: 'Stop giving power', verb: 'STOP', tone: 'destructive',
          rows: [['ALLOCATION', a.id], ['TO', a.destination_id], ['POWER', W(a.power_mw)], g ? ['EACH THERE', K.tight(W(g.now), K.L('→', 'hint'), W(g.after, g.after < g.now ? 'warning' : null))] : null, ['YOU GET BACK', W(a.power_mw), 'primary']].filter(Boolean),
          sign: async () => { const r = await S.distributeEnergy({ operator: me, player: me, destination: a.destination_id, additional: 0, sharing: { allocation_id: a.id, power_mw: Math.round(Number(a.power_mw)) } }); if (!r || r.ok !== true) throw Error((r && r.error) || 'Not confirmed.'); return { message: 'STOPPED' }; } });
      }
      const kind = a => (e.selling && a.destination_id === e.selling.substation_id ? K.link('SELLING', '#energy/offers/' + e.selling.provider_id) : K.up(a.type || '—'));
      const allocTable = als ? (als.length ? K.table([['ALLOCATION', 16], ['FROM', 16], ['TO', 20], ['POWER', 16], ['KIND', 14], ['', 18]], als.map(a => {
        const own = a.source_object_id === me, live = own && a.type === 'dynamic' && isId(a.destination_id, 4);
        return [a.id, own ? 'YOU' : who(a.source_object_id), a.destination_id ? K.link(a.destination_id, '#energy/grid/' + a.destination_id, 'primary') : K.L('NOT CONNECTED', 'warning'), W(a.power_mw), kind(a),
          live ? K.tight(K.link('CHANGE', '#energy/grid/allocate/' + a.destination_id), K.link('STOP', () => stop(a), 'destructive')) : '—'];
      })) : K.empty('NO ALLOCATIONS')) : K.failed(say(allocs.unread));
      const rented = (e.rentals || []).length ? K.table([['RENTED FROM', 34], ['LANDS ON', 30], ['POWER', 18], ['', 18]], e.rentals.map(r => [who(r.counterparty), mineId ? K.link(mineId, '#energy/grid/' + mineId, 'primary') : '—', W(r.capacity), K.link('AGREEMENT', '#energy/offers/' + r.id)])) : null;
      return [K.grid(G4, K.stat('USABLE', P(e.supply_mw)), K.stat('GIVEN OUT', P(given), out ? out.length + ' ALLOCATIONS' : null), K.stat('SPARE', P(e.spare_mw), null, 'primary'),
        K.stat('YOUR SHARE', P(e.shared_mw), mineId ? 'FROM ' + mineId : 'NOT CONNECTED', mineId ? null : 'warning')),
      flush(K.sec('SUBSTATIONS', list)), flush(K.sec('ALLOCATIONS' + (als ? ' · ' + als.length : ''), allocTable, rented)),
      K.row(K.link('GUILD GRID', '#energy/grid/guild'), K.sp(), K.btn('NEW ALLOCATION', 'primary', '#energy/grid/allocate'))];
    }, 'READING THE GRID');
  }

  function station(ctx, id) {
    ctx.load(async () => {
      const [wall, subs, e, allocs] = await Promise.all([S.stations(id), soft(S.energySubstations()), soft(S.energy()), soft(S.allocations())]);
      return { wall, subs, e, allocs };
    }, ({ wall, subs, e, allocs }) => {
      const en = e.unread ? null : e, s = stationRows(subs, wall, en, allocs).find(x => x.id === id) || { id };
      const cells = (wall.cells || []).filter(c => c.substation === id), l = stationLoad(s, cells);
      const through = c => (known(c.draw_mw) && known(c.capacity_mw) && known(c.share_mw) ? Math.min(c.share_mw, Math.max(0, c.draw_mw - c.capacity_mw)) : null);
      const members = cells.length ? K.table([['PLAYER', 34], ['OWN', 15], ['DRAWS', 15], ['FROM HERE', 18], ['STATE', 18]], cells.slice(0, 12).map(c => [who(c.id, c.name, null, true), W(c.capacity_mw), W(c.draw_mw), W(through(c), 'primary'),
        K.B(c.dark ? 'OFFLINE' : !known(c.draw_mw) ? 'UNREAD' : known(s.connection_max_mw) && s.connection_max_mw > 0 && c.share_mw >= s.connection_max_mw ? 'AT CAP' : 'ONLINE', c.dark ? 'destructive' : 'default')]),
        { onRow: i => Shell.dossier(cells[i].id), doors: (r, i) => K.personDoors(cells[i].id, cells[i].planet_id || cells[i].planet, cells[i].name) }) : K.empty('NONE OF YOURS HERE');
      const als = mineOf(allocs) || [], feeding = als.filter(a => a.destination_id === id);
      const rented = en && s.joined ? en.rentals || [] : [];
      const fed = [...feeding.map(a => K.kv(a.source_object_id === (en && en.player_id) ? 'YOU · ' + a.id : K.up(a.source_object_id || a.id), W(a.power_mw), 'primary')), ...rented.map(r => K.kv(K.up(r.counterparty || r.provider_id), W(r.capacity), 'warning'))];
      const doSec = K.sec('DO', s.can_update ? K.link('SET CAP', '#energy/grid/' + id + '/cap') : null, K.link('ADD POWER', '#energy/grid/allocate/' + id),
        s.sells ? K.link('OFFER ' + s.sells, '#energy/offers/' + s.sells) : null, s.owner ? act('OWNER ' + s.owner, () => Shell.dossier(s.owner), 'accent') : null, K.link('DOSSIER', () => Shell.dossier(id)));
      const usable = known(s.capacity_mw) ? EnergyMath.usable(s.capacity_mw, 0) : null;
      const loadSec = K.sec('LOAD', l && l.pct != null ? K.bar(l.pct, l.pct > 90 ? 'text-warning' : null) : null,
        K.kv('TAKEN THROUGH', l && l.drawn != null ? W(l.drawn) : '—'), K.kv('ALLOCATED ON', W(s.load_mw)), K.kv('OF USABLE', l && l.pct != null ? Math.round(l.pct) + '%' : '—', l && l.pct > 90 ? 'warning' : null),
        known(s.members_read) && known(s.connections) && s.members_read < s.connections ? K.kv('READ', K.num(s.members_read) + ' OF ' + K.num(s.connections)) : null);
      return [head('GRID', '#energy/grid', stationName(s), role(s) !== '—' ? K.B(role(s), s.mine ? 'solid' : 'default') : null, s.closing ? K.B('CLOSING', 'destructive') : null, K.sp(), door(id, s.owner)),
        K.grid(G4, K.stat('COMES IN', P(s.capacity_mw)), K.stat('USABLE', P(usable), '90%'), K.stat('EACH GETS', P(s.share_mw), known(s.connection_max_mw) ? (Number(s.connection_max_mw) > 0 ? 'CAP ' + ws(s.connection_max_mw) : 'NO CAP') : null),
          K.stat('CONNECTED', known(s.connections) ? K.num(s.connections) : '—', known(s.yours) && s.yours > 0 ? K.num(s.yours) + ' YOURS' : null)),
        K.grid('minmax(0, 1fr) 204px', K.stack(flush(K.sec('YOURS HERE · ' + cells.length, members)), cells.length > 12 ? K.L('1–12 OF ' + K.num(cells.length), 'hint') : null),
          K.stack(loadSec, K.sec('FED BY', ...(fed.length ? fed : [K.empty('NOTHING OF YOURS')])), doSec, s.standing ? K.kv('STANDING', K.up(s.standing)) : null))];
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
          rows: [['SUBSTATION', stationName(s)], ['CAP EACH', watts ? W(watts * 1000) : 'NO CAP'], ['SHARE AFTER', W(p.share_after_mw)], ['LOSE POWER', p.offline_checked ? String((p.knocked_offline || []).length) : '—', (p.knocked_offline || []).length ? 'destructive' : null], ['SIGNS AS', K.up((p.signed_as && p.signed_as.player_id) || '—')]],
          sign: async () => { const r = await S.changeSubstation({ station: id, value, player: p.signed_as && p.signed_as.player_id, preview: p }, ctx.alive); return { message: r.summary || 'CAP SET' }; },
        }, () => Shell.go('#energy/grid/' + id));
      }
      const left = K.sec('CAP EACH · W', field('Cap per connection in watts', watts, v => { watts = Math.round(v); run(); }), K.kv('NOW', capText(s)), K.kv('SHARE NOW', W(s.share_mw)), K.kv('WITHOUT A CAP', W(s.uncapped_share_mw)), K.kv('CONNECTED', K.num(s.connection_count)));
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
      const c3 = K.sec('POWER · W', field('Power in watts', watts, v => { watts = Math.max(0, Math.round(v)); run(); }));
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
  /* Rentable: open to anyone, and its terms read whole. An offer its owner closed, or keeps to a guild, is listed apart. */
  const rentable = p => p && p.policy === 'openMarket' && p.provider && p.provider.open !== false && Number.isSafeInteger(p.provider.rate_amount) && p.provider.rate_amount >= 0 && !!p.provider.rate_denom &&
    ['capacity_min', 'capacity_max', 'duration_min', 'duration_max'].every(k => Number.isSafeInteger(p.provider[k])) && p.provider.capacity_min <= p.provider.capacity_max && p.provider.duration_min <= p.provider.duration_max;
  /* Who sells: the name, or for a player with no name the guild tag and the id. */
  const ownerName = p => { const o = p.owner || {}, n = o.id ? Shell.named(o.name, o.id) : o.name; return K.up(n && n !== o.id ? n : (o.id ? (o.tag ? '[' + o.tag + '] ' : '') + o.id : p.id)); };
  /* Alpha per KW per day runs from thousandths to tens of thousands: three figures, each with its mark. */
  const perDay = (v, t) => (!known(v) ? K.L('—') : G(Number(v) < 100 ? Number(Number(v).toPrecision(3)) : Math.round(Number(v)), t));
  const shut = p => (p.policy === 'guildMarket' ? 'GUILD ONLY' : p.policy === 'closedMarket' || (p.provider && p.provider.open === false) ? 'CLOSED' : 'TERMS UNREAD');
  function market(ctx, rest) {
    ctx.load(async () => {
      const e = await S.energy();
      const [m, ag, allocs, subs, inv] = await Promise.all([S.energyMarket(), soft(S.energyAgreements(e.player_id)), soft(S.allocations()), soft(S.energySubstations()), soft(S.transferInventory(e.player_id))]);
      return { e, m, ag, allocs, subs, inv };
    }, ({ e, m, ag, allocs, subs, inv }) => {
      /* What the player holds of the coin an offer is priced in, in base units (the chain takes the whole cost from
         the renter's vault when the agreement opens). null when the holdings could not be read: then nothing is said. */
      const heldOf = denom => {
        if (inv && !inv.unread && Array.isArray(inv.assets) && !inv.bank_error) {
          const a = inv.assets.find(x => x.denom === denom && !x.retained);
          try { return a ? BigInt(String(a.amount).split('.')[0]) : 0n; } catch (err) { return null; }
        }
        return denom === 'ualpha' && known(e.wallet_g) ? BigInt(Math.floor(e.wallet_g * 1e6)) : null;
      };
      const all = Array.isArray(m.providers) ? m.providers : [], secs = e.block_secs || 0;
      const need = known(e.headroom_mw) && e.headroom_mw < 0 ? -e.headroom_mw : 0;
      const stations = stationRows(subs, null, e, allocs), mine = e.substation && e.substation.id;
      const lands = stations.filter(s => !s.closing && (s.joined || s.run || s.fed || s.yours)).sort((a, b) => (b.id === mine) - (a.id === mine));
      let sort = 'cheap', chosen = isId(rest[0], 10) ? rest[0] : null, refusal = null, land = mine || (lands[0] && lands[0].id) || null;
      const body = holder();
      /* What can be rented leads, in the order asked for; what is closed to this player follows; the player's own
         come last and open under OFFERS: nobody rents from themselves. */
      const yours = p => !!(p.owner && p.owner.id && p.owner.id === e.player_id);
      const sorted = list => {
        const rows = list.slice();
        if (sort === 'long') rows.sort((a, b) => (b.provider.duration_max || 0) - (a.provider.duration_max || 0));
        if (sort === 'big') rows.sort((a, b) => (b.provider.capacity_max || 0) - (a.provider.capacity_max || 0));
        return rows;
      };
      const open = all.filter(p => !yours(p) && rentable(p)), closed = all.filter(p => !yours(p) && !rentable(p)), own = all.filter(yours);
      /* The headline prices are the offers this player can rent, each restated in Alpha per KW per day; an offer
         whose coin has no price is left out of them. */
      const prices = open.map(p => p.provider.alpha_per_kw_day).filter(known).map(Number).sort((a, b) => a - b);
      const lowest = prices.length ? prices[0] : null, median = prices.length ? (prices.length % 2 ? prices[(prices.length - 1) / 2] : (prices[prices.length / 2 - 1] + prices[prices.length / 2]) / 2) : null;
      const openPower = open.reduce((n, p) => n + (Number(p.provider.capacity_max) || 0), 0);
      const term = t => (secs > 0 && known(t.duration_min) && known(t.duration_max) ? K.span(t.duration_min * secs) + '–' + K.span(t.duration_max * secs) : blocks(t.duration_min) + '–' + blocks(t.duration_max) + ' BLOCKS');
      const cols = last => (last === 'STATE' ? [['PROVIDER', 22], ['PER BLOCK', 16], ['UP TO', 12], ['TERM', 26], [last, 24]] : [['PROVIDER', 26], ['PER BLOCK', 18], ['UP TO', 14], ['TERM', 24], [last, 18]]);
      function paint() {
        const rows = sorted(open).slice(0, 40), sel = rows.find(p => p.id === chosen) || closed.find(p => p.id === chosen) || rows[0] || null;
        const line = (p, tone, lastCell) => { const t = p.provider || {}; return [clip(K.L(ownerName(p), tone), 92), rate(t.rate_amount, t.rate_denom, t.denom_label, t.denom_display, tone), W(t.capacity_max, tone), K.L(term(t), tone), lastCell]; };
        const table = rows.length ? K.table(cols('PER DAY'), rows.map(p => line(p, sel && p.id === sel.id ? 'primary' : null, perDay((p.provider || {}).alpha_per_kw_day))),
          { on: sel ? rows.indexOf(sel) : -1, onRow: i => { chosen = rows[i].id; refusal = null; paint(); }, doors: (r, i) => door(rows[i].id, rows[i].owner && rows[i].owner.id) }) : K.empty('NOTHING TO RENT');
        const others = [...closed, ...own];
        const notOpen = others.length ? flush(K.sec('NOT FOR RENT · ' + others.length, K.table(cols('STATE'), others.map(p => line(p, 'hint', yours(p) ? K.link('YOURS', '#energy/offers/' + p.id) : K.L(shut(p), p.policy === 'guildMarket' ? null : 'warning'))),
          { onRow: i => { if (yours(others[i])) return Shell.go('#energy/offers/' + others[i].id); chosen = others[i].id; refusal = null; paint(); } }))) : null;
        const bought = ag.unread ? null : ag.bought || [];
        const rent = bought && bought.length ? K.table([['FROM', 34], ['POWER', 20], ['LEFT', 22], ['STATE', 24]], bought.map(a => [who(a.counterparty), W(a.capacity), K.L(lasts(a.blocks_remaining, secs), a.active && a.blocks_remaining * secs < 3600 ? 'warning' : null), agreementState(a, ag.height, e.block_secs)]),
          { onRow: i => Shell.go('#energy/offers/' + bought[i].id) }) : unreadNote(ag, 'NOTHING RENTED');
        /* YOU RENT is a box the width of the table above it: flush only when it holds a table of its own. */
        const renting = K.sec('YOU RENT', rent);
        if (bought && bought.length) flush(renting);
        const left = K.stack(K.chips(K.L('ORDER', 'hint'), ...pick([['cheap', 'LOWEST PRICE'], ['long', 'LONGEST TERM'], ['big', 'MOST POWER']], sort, v => { sort = v; paint(); }).childNodes), table,
          K.tight(K.L('PRICES PER KW', 'hint'), K.sp(), K.L(rows.length + ' OF ' + open.length, 'hint')), notOpen, renting);
        K.put(body, need ? K.alert('SHORT BY ' + ws(need), 'warning') : null,
          K.grid(G4, K.stat('FOR RENT', String(open.length), 'OF ' + all.length + ' OFFERS'), K.stat('LOWEST', lowest != null ? plain(perDay(lowest)) : '—', 'KW · DAY · FOR RENT'),
            K.stat('MEDIAN', median != null ? plain(perDay(median)) : '—', 'KW · DAY · FOR RENT'), K.stat('OPEN POWER', P(openPower), 'FOR RENT')),
          K.grid('minmax(0, 1fr) 224px', left, sel ? quote(sel) : K.sec('QUOTE', K.empty('NOTHING TO RENT'))));
      }
      function quote(p) {
        const t = p.provider || {}, ok = rentable(p);
        let watts = Math.ceil(Math.max(t.capacity_min || 0, Math.min(need || 0, t.capacity_max || 0)) / 1000), dur = t.duration_min || 0;
        const facts = K.col(), price = K.col(), go = K.btn('RENT', 'primary', submit);
        go.style.alignSelf = 'stretch';
        const fit = () => ok && watts * 1000 >= t.capacity_min && watts * 1000 <= t.capacity_max && Number.isSafeInteger(dur) && dur >= t.duration_min && dur <= t.duration_max;
        const total = () => EnergyMath.cost(watts * 1000, dur, t.rate_amount);
        const station = () => stations.find(s => s.id === land) || null;
        /* What lands is shared by everyone on the station: each connection's gain, by the chain's rule. */
        const each = () => EnergyMath.gain(station(), watts * 1000);
        function show() {
          const good = fit(), cost = good ? total() : null, held = heldOf(t.rate_denom), shortOf = good && held != null && BigInt(cost) > held, g = good ? each() : null;
          K.put(price, K.kv('TOTAL', good ? coin(cost, t.rate_denom, t.denom_label, shortOf ? 'destructive' : 'primary', t.denom_display) : '—'),
            held != null ? K.kv('YOU HAVE', coin(held.toString(), t.rate_denom, t.denom_label, shortOf ? 'destructive' : null, t.denom_display)) : null,
            shortOf ? K.kv('SHORT BY', coin((BigInt(cost) - held).toString(), t.rate_denom, t.denom_label, 'destructive', t.denom_display)) : null);
          K.put(facts, lands.length > 1 ? null : K.kv('LANDS ON', land ? K.link(land, '#energy/grid/' + land, 'primary') : K.L('NOT CONNECTED', 'destructive')),
            K.kv('POWER', K.up(ws(t.capacity_min) + '–' + ws(t.capacity_max)), watts * 1000 < t.capacity_min || watts * 1000 > t.capacity_max ? 'destructive' : 'hint'),
            K.kv('BLOCKS', blocks(t.duration_min) + '–' + blocks(t.duration_max), dur < t.duration_min || dur > t.duration_max ? 'destructive' : 'hint'),
            K.kv('PER KW · BLOCK', rate(t.rate_amount, t.rate_denom, t.denom_label, t.denom_display)), K.kv('PER KW · DAY', perDay(t.alpha_per_kw_day)), K.kv('LASTS', lasts(dur, secs)),
            K.kv(land === mine ? 'YOUR SHARE' : 'EACH THERE', g ? K.tight(K.L('+', 'hint'), W(g.gain, 'primary'), g.capped ? K.L('AT CAP', 'warning') : null) : '—'),
            g ? K.kv('EACH GETS', K.tight(W(g.now), K.L('→', 'hint'), W(g.after, 'primary'))) : null);
          go.textContent = 'RENT ' + ws(watts * 1000);
          K.disable(go, !good || !land || shortOf);
        }
        function submit() {
          const cost = total(), capacity = watts * 1000, duration = dur, to = land, g = each();
          Shell.ticket({
            title: 'Rent · ' + ownerName(p), verb: 'RENT',
            rows: [['PROVIDER', ownerName(p) + ' ' + p.id], ['POWER', W(capacity)], ['BLOCKS', blocks(duration)], ['LASTS', lasts(duration, secs)], ['LANDS ON', to],
              g ? [to === mine ? 'YOUR SHARE' : 'EACH THERE', K.tight(W(g.now), K.L('→', 'hint'), W(g.after, 'primary'))] : null, ['TOTAL', coin(cost, t.rate_denom, t.denom_label, 'primary', t.denom_display)]].filter(Boolean),
            sign: async () => {
              try {
                const r = await S.rentEnergy({ player: e.player_id, substation: to, provider: p.id, capacity, duration, terms: { ...t }, ...(to !== mine ? { landing: to } : {}) }, ctx.alive);
                return { message: r.note || 'RENTED' + (r.agreement_id ? ' · ' + r.agreement_id : '') };
              } catch (err) { refusal = { id: p.id, words: say(err), capacity, duration, cost: coin(cost, t.rate_denom, t.denom_label, null, t.denom_display) }; throw err; }
            },
          }).then(done => { if (!ctx.alive()) return; if (done) ctx.refresh(); else if (refusal) paint(); });
        }
        show();
        const landing = lands.length > 1 ? K.col(K.L('LANDS ON', 'hint'), ...K.radios('sx-land', lands.slice(0, 5).map(s => [s.id, s.id + ' · ' + role(s)]), land, id => { land = id; show(); })) : null;
        const sec = K.sec('QUOTE · ' + ownerName(p), ok ? null : K.alert(shut(p), 'warning'),
          K.L('POWER · W', 'hint'), field('Capacity in watts', watts, v => { watts = Math.round(v); show(); }), K.L('BLOCKS', 'hint'), field('Duration in blocks', dur, v => { dur = Math.round(v); show(); }), price, go, landing, facts,
          K.tight(p.owner && p.owner.id ? who(p.owner.id, null, 'accent') : null, K.sp(), door(p.id, p.owner && p.owner.id)));
        if (refusal && refusal.id === p.id) {
          return K.stack(bad(K.sec('RENT REFUSED', K.T(refusal.words), K.kv('POWER', W(refusal.capacity)), K.kv('BLOCKS', blocks(refusal.duration)), K.kv('TOTAL', refusal.cost), K.L('NOTHING WAS SPENT', 'hint'),
            opt('SWEEP ALPHA FIRST', 'ASSETS', 'SWEEP', '#assets/sweep'), opt('ASK THE GUILD', 'NEED POWER', 'MESSAGE', () => Shell.talk()))), sec);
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
  const ACCESS = { openMarket: ['OPEN', 'default'], guildMarket: ['GUILD ONLY', 'default'], closedMarket: ['CLOSED', 'warning'] };
  const POLICY = { openMarket: 'open', guildMarket: 'guild', closedMarket: 'closed' }, POLICY_WORDS = { open: 'ANYONE', guild: 'MY GUILD', closed: 'NOBODY NEW' };
  /* Coins, each with its unit; nothing held is "0". */
  const coins = (list, t) => (Array.isArray(list) && list.length ? K.tight(...list.map(c => coin(c.amount, c.denom, null, t))) : K.L(Array.isArray(list) ? '0' : '—'));
  /* A stat holds one short figure: Alpha keeps its mark, a token's name goes under it. */
  function coinStat(label, list) {
    if (!Array.isArray(list)) return K.stat(label, '—');
    if (list.length !== 1) return K.stat(label, String(list.length), list.length ? 'COINS' : null);
    const c = list[0];
    if (isAlpha(c.denom)) return K.stat(label, plain(A(c.amount, null, false)), null, 'primary');
    return K.stat(label, dec(Number(c.amount) / 1e6), denomName(c.denom), 'primary');
  }
  function offers(ctx) {
    ctx.load(async () => {
      const e = await S.energy();
      const [pv, ag, hist] = await Promise.all([soft(S.energyProviders()), soft(S.energyAgreements(e.player_id)), soft(S.rentalHistory(e.player_id))]);
      return { e, pv, ag, hist };
    }, ({ e, pv, ag, hist }) => {
      const mine = pv.unread ? [] : pv.providers || [], secs = e.block_secs || 0;
      const cards = mine.map(p => {
        const a = ACCESS[p.access] || ['UNREAD', 'default'], r = p.rate || {};
        const b = K.bx(K.row(K.link('OFFER ' + p.id, '#energy/offers/' + p.id, 'primary'), K.sp(), K.B(p.substation_closing ? 'CLOSING' : a[0], p.substation_closing ? 'destructive' : a[1]), door(p.id)),
          K.bar(known(p.sold_mw) && p.capacity_max > 0 ? (p.sold_mw / p.capacity_max) * 100 : 0), K.kv('SOLD', K.tight(W(p.sold_mw), K.L('OF', 'hint'), W(p.capacity_max))),
          K.kv('PER KW · BLOCK', rate(r.amount, r.denom)), K.kv('EARNED', coins(p.earnings, 'primary')),
          p.agreements_error ? K.L(K.up(p.agreements_error), 'warning') : null,
          K.tight(K.link('TERMS', '#energy/offers/' + p.id), K.sp(), K.link('COLLECT', () => providerAct(ctx, e.player_id, p, 'withdraw', {}))));
        b.firstChild.style.minHeight = '20px';
        return b;
      });
      const rows = ag.unread ? [] : [...(ag.bought || []).map(a => ({ ...a, way: 'IN' })), ...(ag.sold || []).map(a => ({ ...a, way: 'OUT' }))];
      const table = rows.length ? K.table([['WITH', 30], ['WAY', 12], ['POWER', 18], ['LEFT', 18], ['STATE', 22]], rows.map(a => [who(a.counterparty), a.way, W(a.capacity), lasts(a.blocks_remaining, secs), agreementState(a, ag.height, e.block_secs)]),
        { onRow: i => Shell.go('#energy/offers/' + rows[i].id), doors: (r, i) => door(rows[i].id, rows[i].counterparty) }) : unreadNote(ag, 'NO AGREEMENTS');
      const ended = hist.unread ? null : hist.rentals || [];
      const soon = rows.filter(a => a.way === 'IN' && a.active).sort((a, b) => a.blocks_remaining - b.blocks_remaining)[0];
      /* What there is to sell and the page's acts lead it: they stay in view however many offers are listed under them. */
      return [K.row(K.L('SPARE TO SELL', 'hint'), K.L(ws(e.spare_mw)), e.selling && known(e.selling.income_g_day) ? K.tight(K.L('EARNING', 'hint'), G(e.selling.income_g_day, 'hint'), K.L('A DAY', 'hint')) : null, K.sp(),
        soon ? K.btn('RENEW ' + K.up(soon.counterparty || soon.id), 'secondary', '#energy/offers/' + soon.id) : null, K.btn(e.selling ? 'OFFER MORE' : 'NEW OFFER', 'primary', '#energy/offers/new')),
      K.grid('220px minmax(0, 1fr)', K.stack(K.L('YOUR OFFERS', 'hint'), ...(cards.length ? cards : [unreadNote(pv, 'NOTHING OFFERED')])),
        K.stack(flush(K.sec('AGREEMENTS · ' + rows.length, table)),
          flush(K.sec('ENDED', ended && ended.length ? K.table([['RENTAL', 24], ['OFFER', 24], ['POWER', 22], ['END BLOCK', 30]], ended.slice(0, 8).map(r => [r.id, r.provider || '—', W(r.capacity), blocks(r.end)]), { onRow: i => Shell.go('#energy/offers/' + ended[i].id) }) : unreadNote(hist, 'NO ENDED RENTALS')))))];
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
      rows: [['OFFER', p.id], action === 'withdraw' ? ['COLLECTS', coins(preview.earnings, 'primary')] : null, action === 'delete' ? ['RETURNS', coins(preview.collateral)] : null,
        action === 'access' ? ['WHO CAN RENT', POLICY_WORDS[args.policy] || K.up(args.policy)] : null,
        ['OPEN AGREEMENTS', known(preview.open_agreements) ? String(preview.open_agreements) : '—', action === 'delete' && preview.open_agreements ? 'destructive' : null], ['SIGNS AS', K.up((preview.signed_as && preview.signed_as.player_id) || '—')]].filter(Boolean),
      sign: async () => { const r = await S.changeProvider({ ...plan, preview }, ctx.alive); return { message: r.summary || 'DONE' }; },
    }, action === 'delete' ? () => Shell.go('#energy/offers') : null);
  }
  /* Who can rent from an offer: each choice is its own signed change. */
  const accessRadios = (ctx, name, p, run) => K.radios(name, [['open', 'ANYONE'], ['guild', 'MY GUILD'], ['closed', 'NOBODY NEW']], POLICY[p.access], policy => run('access', { policy }).then(r => { if (r === false && ctx.alive()) ctx.refresh(); }));
  function offer(ctx, id) {
    ctx.load(async () => {
      const [pv, e] = await Promise.all([S.energyProviders(), soft(S.energy())]);
      return { pv, e };
    }, ({ pv, e }) => {
      const p = (pv.providers || []).find(x => x.id === id);
      if (!p) return [head('OFFERS', '#energy/offers', 'OFFER ' + id), K.empty('NOT YOUR OFFER'), K.row(K.link('DOSSIER', () => Shell.dossier(id)), K.sp(), K.link('RENT FROM IT', '#energy/market/' + id))];
      const a = ACCESS[p.access] || ['UNREAD', 'default'], r = p.rate || {}, status = K.col(), ags = p.agreements || [], secs = e.unread ? 0 : e.block_secs || 0;
      const run = (action, args) => providerAct(ctx, pv.owner, p, action, args, status);
      const limit = (label, key, value, unit) => {
        let v = Math.round(value / unit);
        return K.col(K.L(label, 'hint'), K.tight(field(label, v, n => { v = Math.round(n); }), K.link('SET', () => run(key, { value: v * unit }))));
      };
      /* Limits two across, then who can rent: the page holds at 768 wide because nothing here needs a fixed width. */
      return [head('OFFERS', '#energy/offers', 'OFFER ' + id, K.B(p.substation_closing ? 'CLOSING' : a[0], p.substation_closing ? 'destructive' : a[1]), p.guild_owned ? K.B('GUILD') : null, K.sp(), door(id)),
        K.grid(G4, K.stat('SOLD', P(p.sold_mw), 'OF ' + ws(p.capacity_max)), isAlpha(r.denom) ? K.stat('RATE', plain(G(r.amount)), 'KW · BLOCK') : K.stat('RATE', known(r.amount) ? String(r.amount) : '—', denomName(r.denom) + ' · KW · BLOCK'),
          coinStat('EARNED', p.earnings), K.stat('AGREEMENTS', p.agreements ? String(ags.length) : '—')),
        K.grid(G2, K.sec('POWER · W', limit('SMALLEST', 'capacity_min', p.capacity_min, 1000), limit('LARGEST', 'capacity_max', p.capacity_max, 1000)),
          K.sec('TERM · BLOCKS', limit('SHORTEST', 'duration_min', p.duration_min, 1), limit('LONGEST', 'duration_max', p.duration_max, 1),
            secs ? K.kv('NOW', K.span(p.duration_min * secs) + '–' + K.span(p.duration_max * secs)) : null)),
        flush(K.sec('WHO CAN RENT', K.chips(...accessRadios(ctx, 'sx-ow', p, run)))),
        status,
        flush(K.sec('AGREEMENTS', ags.length ? K.table([['WITH', 34], ['POWER', 22], ['LEFT', 22], ['END BLOCK', 22]], ags.map(g => [who(g.owner), W(g.capacity_mw), lasts(g.blocks_left, secs), blocks(g.end_block)]), { onRow: i => Shell.go('#energy/offers/' + ags[i].id) })
          : p.agreements_error ? K.failed(p.agreements_error) : K.empty('NOBODY RENTS YET'))),
        K.row(K.L('FROM', 'hint'), p.substation_id ? K.link(p.substation_id, '#energy/grid/' + p.substation_id, 'primary') : K.L('—'), K.L('HELD', 'hint'), coins(p.collateral), K.sp(),
          K.btn('DELETE', 'destructive', () => run('delete', {})), K.btn('COLLECT', 'primary', () => run('withdraw', {})))];
    }, 'READING ' + id);
  }
  function newOffer(ctx) {
    ctx.load(async () => {
      const e = await S.energy();
      return { e, pv: e.selling ? await soft(S.energyProviders()) : null };
    }, ({ e, pv }) => {
      const sell = e.selling, perDay = 86400 / (e.block_secs || 5.3);
      const prov = sell && pv && !pv.unread ? (pv.providers || []).find(p => p.id === sell.provider_id) || null : null;
      /* Power is typed in watts, and the field grows to show every digit of it. */
      let watts = Math.max(1000, Math.floor((e.spare_mw || 0) / 1000)), price = 1, days = 7, access = 'open';
      const facts = K.row(), status = K.col(), earns = K.col(), go = K.btn('OPEN OFFER', 'primary', submit);
      /* More power goes out through the offer already open, on ITS terms: what one rental can take, for how long, at
         what price. They are shown beside the amount and on the ticket, with the door to change them. */
      const pr = (prov && prov.rate) || {}, secs = e.block_secs || 0;
      const perRental = prov ? K.up(ws(prov.capacity_min) + '–' + ws(prov.capacity_max)) : '—';
      const termOf = prov ? (secs > 0 ? K.span(prov.duration_min * secs) + '–' + K.span(prov.duration_max * secs) : blocks(prov.duration_min) + '–' + blocks(prov.duration_max) + ' BLOCKS') : '—';
      const dayRate = () => (isAlpha(pr.denom) ? G(Math.round(Number(pr.amount) * perDay)) : K.L(dec(Math.round(Number(pr.amount) * perDay)) + ' ' + denomName(pr.denom)));
      function show() {
        const mw = watts * 1000, good = Number.isSafeInteger(mw) && mw >= 1e6 && (sell || (Number.isSafeInteger(price) && price >= 1 && Number.isSafeInteger(days) && days >= 1));
        if (sell) K.put(earns, K.kv('EARNS UP TO', prov && known(pr.amount) ? K.tight(coin(Math.round(((sell.offered_mw || 0) + mw) * Number(pr.amount) * perDay), pr.denom, null, 'primary'), K.L('A DAY', 'hint')) : '—'));
        K.put(facts, K.L('SPARE', 'hint'), K.L(ws(e.spare_mw), mw > e.spare_mw ? 'warning' : null), sell ? null : K.tight(K.L('EARNS UP TO', 'hint'), A(mw * price * perDay, 'hint', false), K.L('A DAY', 'hint')),
          mw < 1e6 ? K.L('AT LEAST 1 KW', 'destructive') : null, K.sp(), K.btn('CANCEL', 'secondary', '#energy/offers'), go);
        go.textContent = sell ? 'OFFER ' + ws(mw) + ' MORE' : 'OPEN OFFER';
        K.disable(go, !good);
      }
      function submit() {
        const mw = watts * 1000;
        sign(ctx, {
          title: sell ? 'Offer more' : 'New offer', verb: sell ? 'OFFER' : 'OPEN',
          rows: [['POWER', W(mw)], sell ? ['THROUGH', sell.provider_id] : ['PER KW · BLOCK', G(price)], sell ? ['OFFERED NOW', W(sell.offered_mw)] : ['LONGEST', days + ' D'],
            sell && prov ? ['EACH RENTAL', perRental] : null, sell && prov ? ['TERM', termOf] : null, sell && prov ? ['PER KW · BLOCK', rate(pr.amount, pr.denom)] : null,
            sell ? null : ['PER KW · DAY', G(Math.round(price * perDay))], sell ? null : ['WHO CAN RENT', POLICY_WORDS[access]], ['SPARE AFTER', W(e.spare_mw - mw), e.spare_mw - mw < 0 ? 'destructive' : null]].filter(Boolean),
          sign: async () => {
            const r = await S.sellEnergy({ player: e.player_id, powerMw: mw, rate: sell ? 1 : price, maxDays: sell ? 1 : days, provider: (sell && sell.provider_id) || null, substation: (sell && sell.substation_id) || null, offered: sell ? sell.offered_mw : null,
              ...(!sell && access === 'guild' ? { access: 'guild' } : {}) }, ctx.alive);
            return { message: r.grew ? 'OFFERING ' + ws(r.grew.power_mw) : 'OFFER OPEN' + (r.substation_id ? ' · ' + r.substation_id : '') };
          },
        }, () => Shell.go('#energy/offers'));
      }
      const c1 = K.sec('POWER · W', field('Watts offered', watts, v => { watts = Math.round(v); show(); }, 1), sell ? K.kv('THROUGH', K.link(sell.provider_id, '#energy/offers/' + sell.provider_id, 'primary')) : null, sell ? K.kv('OFFERED NOW', W(sell.offered_mw)) : null, sell ? K.kv('SOLD', W(sell.sold_mw)) : null);
      /* Who can rent is chosen here too: for a new offer it opens that way; for one already open it is its own signed change. */
      const whoSec = sell ? flush(K.sec('WHO CAN RENT', prov ? K.chips(...accessRadios(ctx, 'sx-nw', prov, (action, args) => providerAct(ctx, e.player_id, prov, action, args, status))) : pv && pv.unread ? K.failed(say(pv.unread)) : K.link('OFFER ' + sell.provider_id, '#energy/offers/' + sell.provider_id)))
        : flush(K.sec('WHO CAN RENT', K.chips(...K.radios('sx-nw', [['open', 'ANYONE'], ['guild', 'MY GUILD']], access, v => { access = v; }))));
      const terms = sell ? K.sec('ITS TERMS', prov ? [K.kv('EACH RENTAL', perRental), K.kv('TERM', termOf), K.kv('BLOCKS', blocks(prov.duration_min) + '–' + blocks(prov.duration_max)),
        K.kv('PER KW · BLOCK', rate(pr.amount, pr.denom)), K.kv('PER KW · DAY', known(pr.amount) ? dayRate() : '—'), earns,
        K.tight(K.sp(), K.link('CHANGE TERMS', '#energy/offers/' + sell.provider_id))] : pv && pv.unread ? K.failed(say(pv.unread)) : K.empty('TERMS UNREAD')) : null;
      const c2 = sell ? terms : K.sec('PRICE · TERM', K.L('ALPHA PER KW · BLOCK', 'hint'), field('Rate', price, v => { price = Math.round(v); show(); }, 1),
        K.L('LONGEST · DAYS', 'hint'), field('Longest term in days', days, v => { days = Math.round(v); show(); }, 1));
      show();
      return [head('OFFERS', '#energy/offers', sell ? 'OFFER MORE' : 'NEW OFFER'), K.grid(G2, c1, c2), whoSec, status, facts];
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
          old ? K.sec('TERMS', K.kv('PROVIDER', old.provider || '—'), K.kv('POWER', W(old.capacity)), K.kv('START BLOCK', blocks(old.start)), K.kv('END BLOCK', blocks(old.end))) : K.empty('AGREEMENT NOT FOUND')];
      }
      const secs = e.block_secs || 0, len = a.end_block - a.start_block, done = len > 0 ? Math.max(0, Math.min(100, ((len - a.blocks_remaining) / len) * 100)) : 0;
      const ending = a.active && a.blocks_remaining * secs < 3600, from = inn ? a.counterparty : e.player_id, to = inn ? e.player_id : a.counterparty;
      const only = inn && (e.rentals || []).length === 1 && e.rentals[0].id === id;
      const status = K.col();
      let add = Math.max(1, len > 0 ? len : 1000), watts = Math.round(a.capacity / 1000), busy = false;
      const go = K.btn('RENEW', 'primary', () => reviewed(renew)), resize = K.btn('SET POWER', 'secondary', () => reviewed(setPower)), close = K.btn('CLOSE', 'destructive', () => reviewed(closeIt));
      const label = () => { go.textContent = 'RENEW ' + blocks(add) + ' BLOCKS'; const mw = watts * 1000; resize.textContent = mw > a.capacity ? 'GROW TO ' + ws(mw) : mw < a.capacity ? 'SHRINK TO ' + ws(mw) : 'SET POWER'; K.disable(resize, !(mw > 0) || mw === a.capacity); };
      /* Every change is priced on the terms as the chain holds them now, read at the moment it is asked for. */
      async function reviewed(then) {
        if (busy) return;
        busy = true; status.replaceChildren(K.loading('READING TERMS'));
        let terms;
        try { terms = await S.agreementTerms(id); } catch (err) { if (ctx.alive()) status.replaceChildren(K.failed(err)); busy = false; return; }
        busy = false;
        if (!ctx.alive()) return;
        status.replaceChildren();
        then(terms);
      }
      const said = (r, done) => ({ message: r && r.state === 'unconfirmed' ? 'UNCONFIRMED · ' + (r.reason || '') : done });
      function renew(terms) {
        if (!(add > 0)) return;
        const cost = EnergyMath.cost(terms.capacity, add, terms.rate), end = (BigInt(terms.end_block) + BigInt(add)).toString();
        sign(ctx, {
          title: 'Renew ' + id, verb: 'RENEW',
          rows: [['POWER', W(Number(terms.capacity))], ['PER KW · BLOCK', rate(terms.rate, terms.denom)], ['END BLOCK', blocks(terms.end_block)], ['END BLOCK AFTER', blocks(end), 'primary'], ['ADDS', lasts(add, secs)], ['COSTS', coin(cost, terms.denom, null, 'primary')]],
          sign: async () => said(await S.extendAgreement(terms, end, ctx.alive), 'RENEWED'),
        });
      }
      /* The chain keeps what was paid and rescales the time left: left × power ÷ new power. */
      function setPower(terms) {
        const now = Number(terms.capacity), mw = watts * 1000, left = Math.floor((a.blocks_remaining * now) / mw), grow = mw > now;
        sign(ctx, {
          title: (grow ? 'Grow ' : 'Shrink ') + id, verb: grow ? 'GROW' : 'SHRINK',
          rows: [['POWER', K.tight(W(now), K.L('→', 'hint'), W(mw, 'primary'))], ['LEFT', K.tight(K.L(lasts(a.blocks_remaining, secs)), K.L('→', 'hint'), K.L(lasts(left, secs), grow ? 'warning' : 'primary'))], ['BLOCKS LEFT AFTER', blocks(left)],
            ['COSTS', 'NOTHING MORE']],
          sign: async () => said(await S.changeAgreement(terms, 'capacity', String(mw), ctx.alive), grow ? 'GROWN' : 'SHRUNK'),
        });
      }
      function closeIt(terms) {
        sign(ctx, {
          title: 'Close ' + id, verb: 'CLOSE', tone: 'destructive',
          rows: [['POWER', W(Number(terms.capacity))], only ? ['YOU LOSE', W(e.rented_mw), 'warning'] : ['YOU LOSE UP TO', W(Number(terms.capacity)), 'warning'],
            only ? ['HEADROOM AFTER', W(e.headroom_mw - e.rented_mw), e.headroom_mw - e.rented_mw < 0 ? 'destructive' : 'primary'] : null, ['TIME LEFT UNUSED', lasts(a.blocks_remaining, secs)]].filter(Boolean),
          sign: async () => said(await S.changeAgreement(terms, 'close', null, ctx.alive), 'CLOSED'),
        }, () => Shell.go('#energy/offers'));
      }
      label();
      const out = [head('OFFERS', '#energy/offers', K.up(from) + ' → ' + K.up(to), agreementState(a, ag.height, secs), K.sp(), door(id, a.counterparty)),
        K.grid(G4, K.stat('POWER', P(a.capacity)), K.stat('LEFT', lasts(a.blocks_remaining, secs), blocks(a.blocks_remaining) + ' BLOCKS', ending ? 'warning' : null),
          isAlpha(null, a.denom_label) ? K.stat('PER BLOCK', known(a.per_block) ? plain(A(a.per_block)) : '—') : K.stat('PER BLOCK', known(a.per_block) ? dec(a.per_block / 1e6) : '—', denomName(null, a.denom_label)), K.stat('WAY', inn ? 'IN' : 'OUT', inn ? 'RENTED' : 'SOLD')),
        K.bar(done, ending ? 'text-warning' : null),
        K.grid(G2, K.sec('TERMS', K.kv('FROM', who(from)), K.kv('TO', who(to)), K.kv('OFFER', K.link(a.provider_id, inn ? '#energy/market/' + a.provider_id : '#energy/offers/' + a.provider_id, 'primary')),
          K.kv('PER KW · BLOCK', rate(a.rate_amount, null, a.denom_label)), K.kv('START BLOCK', blocks(a.start_block)), K.kv('END BLOCK', blocks(a.end_block)), K.kv('ALLOCATION', a.allocation_id || '—')),
        K.sec('WHEN IT ENDS', only ? K.kv('YOU LOSE', W(e.rented_mw), 'warning') : K.kv(inn ? 'YOU LOSE UP TO' : 'YOU GET BACK', W(a.capacity), inn ? 'warning' : 'primary'),
          only ? K.kv('HEADROOM AFTER', W(e.headroom_mw - e.rented_mw), e.headroom_mw - e.rented_mw < 0 ? 'destructive' : 'primary') : null, K.kv('IN', lasts(a.blocks_remaining, secs)))), status];
      /* Only the player who rents it can renew, resize or close it. */
      if (inn && a.owner === e.player_id) {
        out.push(K.row(K.L('ADD BLOCKS', 'hint'), field('Blocks to add', add, v => { add = Math.round(v); label(); }, 1), K.sp(), go),
          K.row(K.L('POWER · W', 'hint'), field('Power in watts', watts, v => { watts = Math.round(v); label(); }, 1), K.sp(), close, resize));
      }
      return out;
    }, 'READING ' + id);
  }

  /* ── Routes ───────────────────────────────────────────────────────────── */
  /* Holdings, Send and Sweep moved to Assets: the Vault's routes open there with whatever they carried. */
  function moved() {
    const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent), a = parts[1], b = parts[2], c = parts[3];
    if (a === 'vault') return b === 'to' && isId(c, 1) ? 'send/to/' + c : b === 'sweep' ? 'sweep' : b === 'send' ? 'send' : 'holdings';
    if (a === 'transfers') return 'holdings';
    return null;
  }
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
      case 'substations': case 'station': return isId(b, 4) ? 'grid/' + b : 'grid';
      case 'distribution': return isId(b, 4) ? 'grid/allocate/' + b : 'grid/allocate';
      case 'guild': return isId(b, 0) ? 'grid/guild/' + b : 'grid/guild';
      case 'providers': return 'offers';
      default: return 'power';
    }
  }
  function render(ctx) {
    const assets = Shell.assets ? moved() : null;
    if (assets) { history.replaceState(null, '', '#assets/' + assets); return Shell.go('#assets/' + assets); }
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
    if (a === 'margins') return margins(ctx);
    if (a === 'infuse') return infuse(ctx, 'infuse', [b]);
    if (a === 'defuse' && isId(b, 3)) return infuse(ctx, 'defuse', [b, isId(c, 1) ? c : null]);
    if (a === 'move' && isId(b, 3)) return infuse(ctx, 'migrate', [b, isId(c, 1) ? c : null]);
    return power(ctx);
  }
  Shell.register('energy', { about: 'Power, grid, market, offers', subs: SUBS, render });
})();
