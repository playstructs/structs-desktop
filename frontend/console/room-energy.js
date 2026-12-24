/* Structs Desktop — energy: power, allocations, stations, market, offers.
 *
 * Routes (all under #energy):
 *   power                       production and load; the newer player's ways to power; the offline view when short
 *   power/margins               every held player's supply against load
 *   power/infuse[/<alpha>]      infuse Alpha into a reactor or burn it in one of your generators
 *   allocations                 every allocation you run, under the source that pays for it (energy-grid.js)
 *   allocations/new[/4-N | /from/<1-N|0-N|4-N>]   make one; [/4-N]?need=<watts>&for=<1-N> opens it for a short player
 *   stations                    every substation, whose it is and the guilds on it (energy-grid.js)
 *   stations/new[/from/<id>|/on/6-N]     build one
 *   stations/guild[/0-N]        a guild's substations, by its members
 *   market[/10-N|/shortfall]    rent;  market/sell  the ONE new-offer form
 *   offers                      what you sell, and every agreement
 *   outlook[/…]                 when you run short, and what one loss would take (energy-power.js)
 * Object pages (Obj.register, shell.js mounts them over whichever tab you are on, `…/@<id>[/<tab>]`):
 *   4-N substation  OVERVIEW · PLAYERS · ACCESS · SELLS (+ room; one-shot acts cap, close, name, entry, feed, connect, join)
 *   6-N allocation  · 10-N offer · 11-N rental · 3-N reactor — every act a ticket over the page.
 *   The old detail routes (stations/4-N[/cap|players|close|fit|access], allocations/6-N, offers/10-N|11-N, offers/new,
 *   power/defuse|move/3-N) are rewritten once to those pages.
 *   grid[/…]                    the older page: opens the new one it became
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
  const SUBS = [['power', 'POWER'], ['outlook', 'OUTLOOK'], ['allocations', 'ALLOCATIONS'], ['stations', 'STATIONS'], ['market', 'MARKET'], ['offers', 'OFFERS', 'market']];
  const G2 = 2, G4 = 4;
  const isId = (x, kind) => new RegExp('^' + (kind == null ? '\\d{1,2}' : kind) + '-\\d{1,9}$').test(String(x || ''));
  const known = v => v != null && v !== '' && Number.isFinite(Number(v));
  const soft = p => Promise.resolve(p).catch(e => ({ unread: e }));
  const say = e => String((e && e.message) || e || 'Unavailable');
  const few = (n, one, many) => K.num(n) + ' ' + (n === 1 ? one : many || one + 'S');
  /* A command services.js does not carry (named in the build report). */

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
  /* Alpha, always through K.alpha: A takes ualpha, G takes Alpha. Exact unless told otherwise: a ticket's amounts,
     its AFTER and LEAVES lines. A table cell, a tile or a line on the page passes false: a reading ("2.31kg", the exact
     figure on its title). */
  /* A figure that rounds to nothing is 0, never "-0" (K.alpha prints the sign of a negative zero). */
  const A = (u, t, exact) => (known(u) ? K.grams(u, t, exact === false ? null : { exact: true }) : K.L('—'));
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
  /* A rate is said per KW a block: one rate a mW, or `per` mW for one, comes to the same words when it divides whole;
     otherwise the rate and what it buys are both said. Coins and grams are millionths, and a KW is a million mW. */
  const evenRate = (amount, per) => { const v = Number(amount) / EnergyMath.step(per); return known(amount) && Number.isInteger(Number((v * 1e6).toFixed(6))) ? v : null; };
  function rateOf(amount, denom, per, label, display, t) {
    const v = evenRate(amount, per);
    return v != null ? rate(v, denom, label, display, t) : K.tight(rate(Number(amount) / 1e6, denom, label, display, t), K.L('/ ' + K.up(ws(EnergyMath.step(per))), 'hint'));
  }
  const stepWords = per => (EnergyMath.step(per) > 1 ? ' · STEPS OF ' + K.up(ws(EnergyMath.stepW(per))) : '');
  /* The chain's fee on what is unused: rounded up, never more than all of it. */
  const penaltyOf = (unused, pen) => { const p = BigInt(Math.round(pen * 1e9)), c = (unused * p + 999999999n) / 1000000000n; return c > unused ? unused : c; };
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
    /* What an agreement costs: capacity (mW) ÷ the mW one rate buys × blocks × rate, exact, in base units. */
    cost(capacityMw, blockCount, rateAmount, per) { return (whole(capacityMw) * whole(blockCount) * BigInt(String(rateAmount)) / BigInt(this.step(per))).toString(); },
    /* The mW one rate buys for a block (Provider.rateCapacity), 1 when the record gives none; a rental is a whole number of them. */
    step(per) { const n = Number(per); return Number.isSafeInteger(n) && n > 0 ? n : 1; },
    fitsStep(capacityMw, per) { return Number(capacityMw) % this.step(per) === 0; },
    /* The smallest and largest rental an offer can really make, in whole steps of at least a watt. */
    least(minMw, per) { const u = this.stepW(per); return Math.max(1, Math.ceil(Number(minMw || 0) / u)) * u; },
    most(maxMw, per) { const u = this.stepW(per); return Math.floor(Number(maxMw || 0) / u) * u; },
    stepW(per) { let a = this.step(per), b = 1000; const n = a; while (b) [a, b] = [b, a % b]; return n / a * 1000; },
    /* Where rented power can land: the station you are on first, then the ones you run, feed or have replicants on.
       R10E: never the seller's own station. A rental's allocation comes FROM it (keeper msg_server_agreement_open.go)
       and the chain refuses landing it back there (source_destination_match), after the rent is paid. */
    landsOn(rows, seller) { return (rows || []).filter(s => s && s.id && s.id !== seller); },
    async landing(seller) {
      const [e, allocs, subs] = await Promise.all([S.energy(), soft(S.allocations()), soft(S.energySubstations())]);
      const joined = e.substation && e.substation.id;
      return this.landsOn(stationRows(subs, null, e, allocs).filter(s => !s.closing && (s.joined || s.run || s.fed || s.yours)), seller).sort((a, b) => (b.id === joined) - (a.id === joined))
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
  /* A player or guild by name, the id on its title; an id a read sent alone is named when its card arrives (B2,
     ConsoleGrid.named). While names are hidden (M-22) another player is their id alone (own = one of yours). */
  const who = (id, name, t, own) => {
    if (!id) return K.L('—');
    const a = act(String(id), () => Shell.dossier(id), t);
    a.title = String(id);
    window.ConsoleGrid.named(a.firstChild, id, n => (n ? K.up(n) : String(id)), name && name !== id ? name : null, own);
    if (a.firstChild.title) a.title = a.firstChild.title;
    return a;
  };
  /* The same name as words, for a ticket's rows and a button's face (B2). */
  const nameWords = (id, name, own) => window.ConsoleGrid.nameWords(id, name && name !== id ? name : null, own);
  const door = (what, owner) => K.door('', null, () => Shell.talk(what, owner), 'Messages about ' + what);
  const head = (backText, backHash, title, ...more) => K.row(K.back(backText, backHash), K.L(K.up(title)), ...more);
  function opt(title, sub, verb, fn, t) {
    const b = K.bxrow(K.col(title && title.nodeType ? title : K.L(K.up(title)), sub ? K.L(K.up(sub), 'hint') : null), K.sp(), K.link(verb, fn, t));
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
  /* A section's tables are named by its tag (aria-labelledby), the ones drawn later too. */
  let tagSeq = 0;
  function tie(sec) {
    const tag = sec.firstElementChild;
    if (!tag || !tag.classList.contains('sui-section-tag')) return sec;
    if (!tag.id) tag.id = 'en-tag-' + (++tagSeq);
    const label = root => { for (const t of root.querySelectorAll ? root.querySelectorAll('table.t') : []) if (!t.hasAttribute('aria-label')) t.setAttribute('aria-labelledby', tag.id); };
    label(sec);
    if (typeof MutationObserver === 'function') new MutationObserver(list => { for (const m of list) for (const n of m.addedNodes) if (n.nodeType === 1) { if (n.matches('table.t') && !n.hasAttribute('aria-label')) n.setAttribute('aria-labelledby', tag.id); label(n); } }).observe(sec, { childList: true, subtree: true });
    return sec;
  }
  const flush = sec => { sec.classList.add('sx-flush'); return tie(sec); };
  const bad = sec => { sec.classList.add('sx-bad'); return sec; };
  /* A label and its value on one line while both fit; when they do not, the value goes under it. The label is never cut. */
  function kvw(k, v, t) {
    const r = K.tight(K.L(k, 'hint'), K.sp());
    r.classList.add('en-kv');
    r.append(v && v.nodeType ? (v.nodeType === 1 && v.tagName === 'SPAN' && !v.className ? K.LN(v, t) : v) : K.L(v == null ? '—' : v, t));
    return r;
  }
  /* The label face draws ASCII only: a name in any other letters (Hangul, an accent) is set whole in the reading
     face, in its own case, the way Guild draws one (written here; the kit has no such builder). */
  const PIXEL = /^[\u0020-\u007E\u2010-\u2027]*$/;
  function anyName(name, tone) {
    const text = String(name == null ? '' : name), plain = K.fold(text);
    /* An accent has a plain letter (K.fold: "Galáctica" → "GALACTICA"): only other scripts leave the pixel face. */
    if (PIXEL.test(plain)) return K.L(K.up(plain), tone);
    const n = K.T(text, tone); n.classList.add('en-name'); n.title = text;
    return n;
  }
  /* A guild by its name (its id on the title and beside it in the hint tone), opening its dossier. */
  function guildNode(id, name, tone) {
    const a = K.el('a', 'en-guild');
    a.href = '#';
    a.title = name ? name + ' · ' + id : id;
    a.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); Shell.dossier(id); });
    a.append(name ? anyName(name, tone || 'accent') : K.L(id, tone || 'accent'));
    return a;
  }
  /* A long list a page at a time: draw(rows on this page) → the table; the foot says which rows and steps on. */
  function pages(rows, per, draw) {
    const box = holder();
    let page = 0;
    const paint = () => {
      const n = Math.max(1, Math.ceil(rows.length / per));
      page = Math.max(0, Math.min(page, n - 1));
      const from = page * per, part = rows.slice(from, from + per);
      K.put(box, draw(part), rows.length > per ? K.row(K.L(K.num(from + 1) + '–' + K.num(from + part.length) + ' OF ' + K.num(rows.length), 'hint'), K.sp(),
        page > 0 ? K.link('PREVIOUS', () => { page--; paint(); }) : null, page < n - 1 ? K.link('NEXT', () => { page++; paint(); }) : null) : null);
    };
    paint();
    return box;
  }
  /* A grid with a fixed side column gives it up (one column) before the main column is too narrow to read. */
  const two = g => { g.classList.add('en-two'); return g; };
  /* What a station can still give to one more rental: the chain's own figure where the backend sent it, else the
     rule (90% of what comes in, less what it allocates on) from the station's record; null when neither is known. */
  function stationLeft(t, stations) {
    if (known(t.station_available_mw)) return Number(t.station_available_mw);
    const st = t.substation_id ? (stations || []).find(x => x.id === t.substation_id) : null;
    if (st && known(st.usable_mw)) return st.closing ? 0 : Number(st.usable_mw);
    return st && known(st.capacity_mw) && known(st.load_mw) ? (st.closing ? 0 : EnergyMath.usable(st.capacity_mw, st.load_mw)) : null;
  }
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

  /* Fix 8: POWER FOR n MORE · ON STATION <id>, in Replicate's own words and from its own figure
     (terminal_replication energy.supportable_more). Absent when that answer has no figure. */
  function powerFor(rep) {
    const en = rep && !rep.unread ? rep.energy : null;
    if (!en || !known(en.supportable_more)) return null;
    const line = K.flow(K.L('POWER FOR', 'hint'), K.L(K.num(en.supportable_more) + ' MORE', en.supportable_more < 1 ? 'warning' : null),
      isId(en.substation_id, 4) ? K.link('ON STATION ' + en.substation_id, '#energy/stations/@' + en.substation_id) : null, K.sp(), K.link('REPLICATE', '#armada/replicate'));
    line.classList.add('en-for');
    return line;
  }

  /* ── Power ────────────────────────────────────────────────────────────── */
  function power(ctx, pick_) {
    ctx.load(async () => {
      const [e, wall, orders, inf, roster] = await Promise.all([S.energy(), soft(S.stations()), soft(S.orders()), soft(S.infusions()), soft(S.armada())]);
      /* Fix 8: how many more replicants there is power for is ONE figure, Replicate's (the station's room at what
         the heaviest replicant needs): read from the same answer, only where there are replicants to ask it of. */
      const rep = e.unit === 'replicant' && S.capacity ? await soft(S.capacity()) : null;
      /* A newer player's power is only a station's share: the ways to more lead, priced from the market. */
      const m = known(e.own_mw) && Number(e.own_mw) === 0 ? await soft(S.energyMarket()) : null;
      const ask = S.powerAskState ? await soft(S.powerAskState()) : null; // G1
      return { e, wall, orders, inf, roster, rep, m, ask };
    }, d => drawPower(ctx, d, pick_ || {}), 'READING POWER');
  }
  /* The flow leads (energy-power.js); what it cannot show follows: who is offline and the ways out, the replicants' own
     load, and Infuse. With the flow unread, the same figures stand as tiles and tables in its place. */
  function drawPower(ctx, { e, wall, orders, inf, roster, rep, m, ask }, picked) {
    if (picked.route || picked.spare) return Power_().power(ctx, { ...picked, e, inf, rep });
    if (m) return newer(e, m, ctx, ask);
    const cells = Array.isArray(wall.cells) ? wall.cells : null;
    const dark = cells ? cells.filter(c => c.dark) : [];
    const short = known(e.headroom_mw) && e.headroom_mw < 0, secs = e.block_secs || 0;
    const out = [], plain_ = [];
    /* LOAD is what your structs draw and what you give out, together: the part given out is named on the tile. */
    const givenOut = known(e.load_mw) && e.load_mw > 0 ? ws(e.load_mw) + ' GIVEN OUT' : null;
    if (short || dark.length) {
      out.push(K.alert(short && !dark.length ? 'POWER SHORT' : 'POWER DROPPED · ' + dark.length + ' OFFLINE'));
      plain_.push(K.grid(G4, K.stat('LOAD', P(e.draw_mw), givenOut), K.stat('USABLE', P(e.supply_mw), null, short ? 'destructive' : null),
        short ? K.stat('SHORT BY', P(-e.headroom_mw), null, 'destructive') : K.stat('HEADROOM', P(e.headroom_mw), null, e.state === 'thin' ? 'warning' : null),
        K.stat('YOURS OFFLINE', cells ? String(dark.length) : '—', cells ? 'OF ' + cells.length : null, 'warning')));
    } else {
      plain_.push(K.grid(G4, K.stat('LOAD', P(e.draw_mw), [known(e.supply_mw) ? 'OF ' + ws(e.supply_mw) : null, givenOut].filter(Boolean).join(' · ') || null), K.stat('USABLE', P(e.supply_mw)),
        K.stat('HEADROOM', P(e.headroom_mw), null, e.state === 'thin' ? 'warning' : null),
        K.stat('YOURS ONLINE', cells ? String(cells.length) : '—', cells ? 'OF ' + cells.length : null, 'primary')));
    }

    const sources = ownSources(e, inf), risk = exposure(e, inf);
    if (e.substation && e.substation.id) sources.push([K.link('SUBSTATION ' + e.substation.id, '#energy/stations/@' + e.substation.id, 'primary'), W(e.shared_mw), K.B('SHARED')]);
    const rentals = Array.isArray(e.rentals) ? e.rentals : [];
    const soonest = rentals.reduce((m, r) => (known(r.blocks_remaining) && (m == null || r.blocks_remaining < m.blocks_remaining) ? r : m), null);
    if (rentals.length || e.rented_mw > 0) sources.push([K.link('RENTED · ' + rentals.length, '#energy/offers', 'primary'), W(e.rented_mw), soonest ? K.B(lasts(soonest.blocks_remaining, secs) + ' LEFT', soonest.blocks_remaining * secs < 3600 ? 'warning' : 'default') : K.B('RENTED')]);

    /* One load figure: what your structs draw and what you give out add up to the LOAD tile. Replicants draw
       on their own supply, so they are listed apart and are no part of it. */
    const structsMw = known(e.draw_mw) && known(e.load_mw) ? e.draw_mw - e.load_mw : null;
    const load = [['YOUR STRUCTS', W(structsMw), K.B(short ? 'SHORT' : 'ONLINE', short ? 'destructive' : 'default')], [K.link('GIVEN OUT', '#energy/allocations', 'primary'), W(e.load_mw), K.B('ALLOCATED')]];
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
    /* M4: most of the player's own power in one struct that can be destroyed is said as a state, over the rows. */
    plain_.push(two(K.grid(G2, flush(K.sec('SOURCES', risk ? K.alert(risk.pct + '% OF YOUR OWN POWER · ONE DESTRUCTIBLE STRUCT · ' + risk.words, 'warning') : null, K.table([['SOURCE', 46], ['USABLE', 20], ['STATE', 34]], sources))),
      flush(K.sec('YOUR LOAD', K.table([['WHERE', 50], ['DRAW', 22], ['STATE', 28]], load))))));
    out.push(Power_().power(ctx, { e, inf, rep, unread: () => [...plain_, K.row(K.sp(), K.btn('INFUSE', 'primary', '#energy/power/infuse'))] }));
    const left = K.stack(theirs.length || wall.unread ? flush(K.sec('REPLICANTS · THEIR OWN LOAD', theirs.length ? K.table([['BEHAVIOUR', 50], ['DRAW', 22], ['STATE', 28]], theirs) : null, wall.unread ? K.failed(say(wall.unread)) : null, powerFor(rep))) : null,
      K.tight(K.sp(), K.link('MARGINS', '#energy/power/margins')));

    const plan = e.online_plan || {}, auto = e.infuse || {};
    const order = !orders.unread && Array.isArray(orders.orders) ? orders.orders.find(o => o.id === 'infuse') : null;
    /* BY ITSELF is the Infuse order's own state: a held order says HELD, beside the button that resumes it. */
    const itself = order && order.state === 'holding' ? ['HELD', 'warning'] : auto.enabled ? ['ON', 'primary'] : ['OFF', null];
    const infuseSec = K.sec('INFUSE', K.kv('ALPHA READY', known(e.wallet_g) ? G(Math.floor(e.wallet_g * 1e6) / 1e6, null, false) : '—'),
      plan.infuse_g > 0 ? K.kv('TO STAY ONLINE', G(plan.infuse_g, 'warning', false)) : null,
      K.kv('COMMISSION', e.reactor ? pct(e.reactor.commission) : '—'),
      K.kv('BY ITSELF', itself[0], itself[1]),
      K.kv('KEEP BACK', known(auto.keep_grams) ? G(auto.keep_grams, null, false) : '—'),
      /* How many more STRUCTS the player's own headroom carries. A replicant draws nothing from the player: its
         power is its station's share (keeper grid_context.go: usable ÷ connections), so own headroom ÷ a replicant's
         draw answers no question the chain asks. That count is Replicate's (POWER FOR · ON STATION), and only there. */
      known(e.room) && e.unit !== 'replicant' ? fitsRow(K.num(e.room) + ' MORE ' + K.up(e.unit || 'struct') + (e.room === 1 ? '' : 'S'), e.room < 1 ? 'warning' : null) : null);
    let right = infuseSec;
    if (short || dark.length) {
      const fix = [];
      if (short) fix.push(opt('RENT ' + ws(-e.headroom_mw), 'MARKET', 'RENT', '#energy/market/shortfall', 'primary'));
      if (plan.infuse_g > 0) fix.push(opt(K.tight(K.L('INFUSE'), G(plan.infuse_g, null, false)), 'TO STAY ONLINE', 'INFUSE', '#energy/power/infuse/' + Math.ceil(plan.infuse_g)));
      for (const p of (plan.pause || []).slice(0, 3)) fix.push(opt(p.name || p.id, 'FREES ' + ws(p.draw_mw), 'OPEN', () => Shell.dossier(p.id)));
      fix.push(askOpt(ctx, short ? -e.headroom_mw : 0, ask));
      right = K.stack(K.sec('FIX', ...fix), infuseSec);
      if (dark.length) {
        left.prepend(flush(bad(K.sec('OFFLINE NOW', K.table([['WHO', 50], ['DRAW', 22], ['SHORT BY', 28]],
          dark.slice(0, 8).map(c => [who(c.id, c.name), W(c.draw_mw), known(c.headroom_mw) && c.headroom_mw < 0 ? K.L(ws(-c.headroom_mw), 'warning') : '—'])),
          dark.length > 8 ? K.L((dark.length - 8) + ' MORE', 'hint') : null))));
      }
    }
    /* 224: the widest one-line reading in the box is 20 characters and the gap; YOUR POWER FOR takes two lines. */
    out.push(two(K.grid('minmax(0, 1fr) 224px', left, right)));

    const foot = K.row(soonest ? K.L('RENTAL ENDS IN ' + lasts(soonest.blocks_remaining, secs), 'warning') : null, K.sp());
    if (order) {
      const holding = order.state === 'holding';
      foot.append(K.btn(holding ? 'RESUME INFUSE' : 'HOLD INFUSE', 'secondary', () => sign(ctx, {
        title: holding ? 'Resume infuse' : 'Hold infuse', rows: [['ORDER', 'INFUSE'], ['NOW', K.up(order.state)]], verb: holding ? 'RESUME' : 'HOLD',
        sign: async () => { await S.changeOrder({ action: holding ? 'resume' : 'hold', order, operator: e.player_id }); return { message: holding ? 'RESUMED' : 'HELD' }; },
      })));
    }
    if (foot.childNodes.length > 1) out.push(foot);
    return out;
  }

  /* What the player's own capacity is made of: one row per infusion of theirs, a reactor or a generator struct.
     A generator is a struct on a planet: it is marked, because it can be destroyed and its Alpha does not come back.
     What the rows do not add up to is one more row (OTHER), never folded into another.
     With the infusions unread the capacity is one row and names no source. */
  /* A source by what it is: a generator by its struct type, a reactor by its name. The id sits beside it in the
     hint tone (two generators of one type are told apart by it) and on the title. */
  function destOf(h) {
    const m = /^(\d{1,2}-\d{1,9}) · (.+)$/.exec(String(h.destination_label || '')), raw = m ? m[2] : h.destination_label && h.destination_label !== h.destination_id ? String(h.destination_label) : '';
    const struct = h.destination_type !== 'reactor';
    return { id: h.destination_id, struct, words: struct ? K.structName(raw || 'struct') : 'REACTOR' + (raw ? ' ' + K.up(raw) : '') };
  }
  function sourceCell(h) {
    const d = destOf(h), a = act(d.words, () => Shell.dossier(d.id));
    a.title = d.words + ' · ' + d.id;
    return K.tight(a, K.L(d.id, 'hint'));
  }
  const live = h => !(h.destroyed || h.dead || h.ratio === 0);
  const ownRows = (e, inf) => (inf && !inf.unread && Array.isArray(inf.infusions) ? inf.infusions.filter(h => h.player_id === e.player_id && Number(h.fuel_ualpha) > 0) : null);
  /* M4: the one struct that carries half or more of the player's own capacity, when there is one. A struct can be
     destroyed and its Alpha does not come back (generator infuse burns it). */
  function exposure(e, inf) {
    const rows = ownRows(e, inf);
    if (!rows || !(e.own_mw > 0)) return null;
    const top = rows.filter(h => h.destination_type !== 'reactor' && live(h)).sort((a, b) => (Number(b.capacity_mw) || 0) - (Number(a.capacity_mw) || 0))[0];
    const share = top ? (Number(top.capacity_mw) || 0) / e.own_mw : 0;
    return share >= 0.5 ? { id: top.destination_id, pct: Math.min(100, Math.round(share * 100)), words: destOf(top).words + ' ' + top.destination_id } : null;
  }
  function ownSources(e, inf) {
    const rows = ownRows(e, inf);
    if (!rows || !rows.length) return [['YOUR OWN', W(e.own_mw), K.B(rows ? 'ACTIVE' : 'SOURCES UNREAD', rows ? 'default' : 'warning')]];
    const out = rows.slice().sort((a, b) => (Number(b.capacity_mw) || 0) - (Number(a.capacity_mw) || 0)).map(h => {
      const struct = h.destination_type !== 'reactor';
      const state = h.destroyed ? ['DESTROYED', 'destructive'] : h.dead || h.ratio === 0 ? [h.generator_disabled ? 'OFF' : 'DEAD', 'destructive'] : h.validator_jailed ? ['JAILED', 'warning'] : struct ? ['DESTRUCTIBLE', 'warning'] : ['ACTIVE', 'default'];
      return [sourceCell(h), W(h.dead || h.ratio === 0 ? 0 : h.capacity_mw), K.B(state[0], state[1])];
    });
    const listed = rows.reduce((n, h) => n + (h.dead || h.ratio === 0 ? 0 : Number(h.capacity_mw) || 0), 0);
    let rest = known(e.own_mw) ? e.own_mw - listed : 0;
    /* D18: what the rows do not add up to has a name where the chain gives one: the owner's reactor diversity
       bonus (v0.22), which no single infusion carries. Anything beyond it is still its own row. */
    const bonus = known(inf.diversity_bonus_mw) ? Number(inf.diversity_bonus_mw) : 0;
    if (bonus >= 1000 && rest >= bonus - 1000) { out.push(['SPREAD BONUS', W(bonus), K.B('REACTORS')]); rest -= bonus; }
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
      return [K.grid(G4, K.stat('PLAYERS', K.num(rows.length)), K.stat('SHORT', String(n('short')), null, n('short') ? 'destructive' : null), K.stat('THIN', String(n('thin') + n('limit')), null, 'warning'), K.stat('UNREAD', String(n('unread')))),
        pages(rows, 20, part => K.table([['PLAYER', 28], ['STATION', 14], ['SUPPLY', 15], ['LOAD', 15], ['SPARE', 14], ['STATE', 14]], part.map(r => [who(r.player_id, r.name, null, true),
          r.station ? K.link(r.station, '#energy/stations/@' + r.station, 'primary') : '—', W(r.supply_mw), W(r.load_mw),
          known(r.balance_mw) ? K.L(ws(r.balance_mw), r.balance_mw < 0 ? 'destructive' : null) : '—', K.B(badge[r.state][0], badge[r.state][1])]),
          { label: 'Margins', onRow: i => Shell.dossier(part[i].player_id) }))];
    }, 'READING MARGINS');
  }

  /* ── AE (app round 8): the spread bonus and the stake cap, in the player's words ─────────────────────────────────
     Every reactor is made at 4% (reactor_hooks.go) and no act changes it: a commission is only ever the reactor's own
     reading. The spread bonus (+50% at 10 even reactors) and each reactor's room under the 30% stake cap are the
     backend's readings (mcp_infusions `spread`, each reactor's `stake`; a preview's spread_before/after and room). */
  const RM = () => window.ReactorMath;
  const sign1 = f => (known(f) ? (Number(f) < 0 ? '−' : '+') + (Math.abs(Number(f)) * 100).toFixed(1).replace(/\.0$/, '') + '%' : '—');
  const spreadOf = s => (s ? sign1(s.pct) + ' · ' + (s.reactors > 1 && Math.abs(s.even - s.reactors) < 0.05 ? K.num(s.reactors) + ' EVEN' : few(s.reactors, 'REACTOR')) : '—');
  const arrow = (a, b, t) => K.tight(a && a.nodeType ? a : K.L(a == null ? '—' : a), K.L('→', 'hint'), b && b.nodeType ? b : K.L(b == null ? '—' : b, t));
  const wholeA = (u, t) => A(Math.floor(Number(u) / 1e6) * 1e6, t);
  /* Room under a cap after `u` more: what is left; 0 · FULL when that is all of it; how far over when past it. */
  const roomAfter = (room, u) => (room - u >= 1e6 ? wholeA(room - u) : room - u > -1e6 ? K.L('0 · FULL', 'warning') : K.L('−' + A(Math.ceil((u - room) / 1e6) * 1e6).textContent, 'destructive'));
  const rshort = r => (r.moniker ? K.up(r.moniker) + ' ' : 'REACTOR ') + r.id;
  /* Your reactors' power now: what each of your reactor infusions credits, plus the spread bonus on them. */
  function reactorsNow(d) {
    const own = (d.infusions || []).filter(h => h.player_id === d.player_id && h.destination_type === 'reactor' && !(h.dead || h.ratio === 0)).reduce((n, h) => n + (Number(h.capacity_mw) || 0), 0);
    const sp = d.spread || {}, b = known(sp.applied_mw) ? Number(sp.applied_mw) : known(sp.bonus_mw) ? Number(sp.bonus_mw) : known(d.diversity_bonus_mw) ? Number(d.diversity_bonus_mw) : 0;
    return own + b;
  }
  const topGen = d => (d.infusions || []).filter(h => h.player_id === d.player_id && h.destination_type !== 'reactor' && live(h)).sort((a, b) => (Number(b.capacity_mw) || 0) - (Number(a.capacity_mw) || 0))[0] || null;
  const shareOf = (part, all) => (Number(all) > 0 ? Math.min(100, Math.round((Number(part) / Number(all)) * 100)) + '%' : '—');
  /* What a reactor row of a picker says: what it adds and its bonus, or why it takes nothing. */
  function choiceWords(x, opts) {
    opts = opts || {};
    if (x.state === 'jailed') return 'JAILED · GIVES NOTHING';
    if (x.state === 'out') return 'OUT OF SET · GIVES NOTHING';
    if (x.state === 'cap') return 'AT ITS CAP · REFUSED';
    const room = x.room_u != null ? ' · ROOM ' + wholeA(x.room_u).textContent : '';
    if (x.state === 'over') return 'OVER ITS CAP' + room;
    return (opts.adds && known(x.adds_mw) ? '+' + ws(x.adds_mw) + ' · ' : '') + (known(x.pct) ? (opts.adds ? 'BONUS ' : '') + sign1(x.pct) : '') + room;
  }

  /* Infuse: reactors and your generators in one INTO table, what this much Alpha adds in each, the spread bonus after and
     the room under each reactor's cap; the backend's estimate beside the amount. A reactor keeps the Alpha (it comes back
     when asked); a generator burns it for good (ReactorInfuse, StructGeneratorInfuse). Taking back and moving are acts of
     the reactor's own page. */
  function infuse(ctx, wanted) {
    ctx.host.append(head('POWER', '#energy/power', 'INFUSE'));
    ctx.load(() => S.infusions(), d => {
      const M = RM(), rnum = r => Number(String(r.id).split('-')[1]) || 0;
      const holdings = Array.isArray(d.infusions) ? d.infusions : [];
      const gens = holdings.filter(h => h.player_id === d.player_id && h.destination_type !== 'reactor' && !h.destroyed && /^5-\d{1,9}$/.test(h.destination_id || ''));
      /* Your guild's reactor first, then the ones that take Alpha in the order of their numbers (3-2 before 3-10), then
         those at their cap, out of the set, jailed. A jailed reactor still takes Alpha (reactor infuse delegates with no
         jail check) and gives nothing until it is restarted: it stays on the list, marked. */
      const full = r => { const x = M.room(r); return x != null && x < 1e6; };
      const rank = r => (r.jailed ? 4 : !M.producing(r) ? 3 : full(r) ? 2 : r.is_our_guild ? 0 : 1);
      const reactors = (Array.isArray(d.reactors) ? d.reactors : []).slice().sort((a, b) => rank(a) - rank(b) || rnum(a) - rnum(b));
      const me = (d.candidates || []).find(c => c.player_id === d.player_id);
      const keep = d.auto_infuse && known(d.auto_infuse.keep_grams) ? d.auto_infuse.keep_grams : 0;
      const gname = h => destOf(h).words + ' ' + h.destination_id;
      const rlabel = id => { const g = gens.find(h => h.destination_id === id); if (g) return gname(g); const r = reactors.find(x => x.id === id); return r ? 'REACTOR ' + rshort(r) : 'REACTOR ' + id; };
      if (!reactors.length && !gens.length) return K.empty('NO REACTORS');
      let reactor = (reactors.find(r => r.is_our_guild && M.producing(r) && !full(r)) || reactors.find(r => M.producing(r) && !full(r)) || reactors[0] || { id: gens[0].destination_id }).id;
      let prefilled = true, capU = null, opened = false, preview = null, amountField = null;
      const have = me ? Math.floor(me.alpha_ualpha / 1e6) : 0;
      let amount = /^\d{1,12}$/.test(wanted || '') ? Number(wanted) : Math.max(0, have - keep);
      const isGen = () => /^5-/.test(reactor);
      const plan = () => ({ op: 'infuse', operator: d.player_id, holder: d.player_id, address: d.address, reactor, target: null, amount: Math.round(amount * 1e6) });
      const status = K.col(), after = K.col(), into = holder(), go = K.btn('INFUSE', 'primary', submit), haveBox = K.tight(K.L('OF', 'hint'), me ? A(me.alpha_ualpha) : K.L('—'));
      const picks = K.radios('sx-into', [...gens.map(h => [h.destination_id, 'GENERATOR ' + h.destination_id]), ...reactors.map(r => [r.id, rshort(r)])], reactor, id => pick(id, true));
      /* A long name gives way with an ellipsis in its column; the whole of it is on its title. */
      for (const n of picks) { const lab = n.querySelector('label'); if (lab) { lab.classList.add('el'); lab.style.maxWidth = '128px'; lab.title = lab.textContent; } }
      function pick(id, fromRadio) {
        reactor = id; capU = null;
        if (!fromRadio) { const i = [...gens.map(h => h.destination_id), ...reactors.map(r => r.id)].indexOf(id), inp = picks[i] && picks[i].querySelector('input'); if (inp) inp.checked = true; }
        drawInto(); run(true);
      }
      function setAmount(n) { amount = n; prefilled = false; if (amountField) { amountField.field.value = n; amountField.field.dispatchEvent(new Event('change')); } drawInto(); run(true); }
      function addsCell(x, top) {
        if (x.state === 'jailed') return K.L('JAILED', 'destructive');
        if (x.state === 'out') return K.L('OUT OF SET', 'warning');
        if (x.state === 'cap') return K.L('AT CAP', 'destructive');
        if (x.state === 'over') return K.L('OVER CAP', 'destructive');
        return K.tight(K.L('+', 'hint'), W(known(x.adds_mw) ? x.adds_mw : x.gained_mw, top === x ? 'primary' : null));
      }
      function roomCell(x, u) {
        if (x.room_u == null || x.state === 'jailed' || x.state === 'out') return K.L('—', 'hint');
        if (x.state === 'cap') return K.L('0', 'destructive');
        return wholeA(x.room_u, x.state === 'over' ? 'destructive' : u >= x.room_u - 1e6 ? 'warning' : null);
      }
      /* The table follows the amount: what it adds where, the bonus after, the room. Four reactors show, and the one picked. */
      function drawInto() {
        const u = Math.round(amount * 1e6), rows = M.choice(d, u), by = new Map(rows.map(x => [x.r.id, x])), top = M.best(rows);
        const show = opened ? reactors : reactors.filter((r, i) => i < 4 || r.id === reactor);
        const body = [...gens.map((h, i) => [picks[i], h.generator_disabled ? K.L('OFF', 'destructive') : K.tight(K.L('+', 'hint'), W(u * (Number(h.ratio) || 0))), K.L('—', 'hint'), K.L('—', 'hint')]),
          ...show.map(r => { const x = by.get(r.id); return [picks[gens.length + reactors.indexOf(r)], addsCell(x, top), x.state === 'ok' || x.state === 'over' ? K.L(sign1(x.pct), top === x ? 'primary' : null) : K.L('—', 'hint'), roomCell(x, u)]; })];
        if (reactors.length > show.length) body.push([K.link(K.num(reactors.length - show.length) + ' MORE', () => { opened = true; drawInto(); }), '', '', '']);
        K.put(into, K.table([['INTO', 37], ['ADDS', 23], ['BONUS', 17], ['ROOM', 23]], body, { label: 'Where to infuse' }));
      }
      let seq = 0, timer = null;
      ctx.cleanup(() => { seq = -1; clearTimeout(timer); });
      function run(now) {
        if (seq < 0) return;
        const mine = ++seq;
        clearTimeout(timer);
        preview = null; K.disable(go, true);
        K.put(status, K.loading('CHECKING'));
        timer = setTimeout(async () => {
          let p = null, err = null;
          try { p = await (isGen() ? S.generatorInfusePreview(reactor, amount) : S.previewInfusion(plan())); } catch (e) { err = e; }
          if (mine !== seq || !ctx.alive()) return;
          if (err) { K.put(after); return void K.put(status, K.failed(err)); }
          K.put(status);
          if (p) (isGen() ? drawGen : drawReactor)(p);
        }, now ? 0 : 220);
      }
      const dash = () => K.L('—', 'hint');
      const afterTable = (rows, foot) => K.put(after, flush(K.sec('AFTER', K.table([['', 42], ['NOW', 27], ['AFTER', 31]], rows.filter(Boolean), { label: 'Now and after' }), foot)));
      function drawGen(p) {
        /* A generator's estimate is the ticket preview's own reading; its refusal in its own words. The spread bonus
           does not count a generator's power, and its Alpha never comes back. */
        preview = !p.refusal && !p.none_held ? p : null;
        K.put(go, 'BURN ', plain(G(amount)));
        K.disable(go, !preview || !(amount > 0));
        drawInto();
        const h = gens.find(x => x.destination_id === reactor) || {}, u = Math.round(amount * 1e6), gain = known(p.gain_mw) ? Number(p.gain_mw) : u * (Number(h.ratio) || 0);
        const cap = h.holder_grid && known(h.holder_grid.capacity_mw) ? Number(h.holder_grid.capacity_mw) : null, g = topGen(d), s0 = M.spread(d, []);
        afterTable([cap != null ? ['USABLE', W(cap), W(cap + gain, 'primary')] : null, me ? ['ALPHA', A(me.alpha_ualpha), A(Math.max(0, me.alpha_ualpha - u))] : null,
          ['GENERATOR', W(h.capacity_mw), W((Number(h.capacity_mw) || 0) + gain, 'primary')], ['SPREAD BONUS', s0 ? sign1(s0.pct) : '—', K.L('NOT COUNTED', 'hint')],
          ['COMES BACK', '—', K.L('NEVER', 'warning')], g && cap ? ['ONE STRUCT', shareOf(g.capacity_mw, cap), K.L(shareOf((Number(g.capacity_mw) || 0) + (g.destination_id === h.destination_id ? gain : 0), cap + gain), 'warning')] : null]);
        K.put(status, p.refusal ? K.alert(K.up(p.refusal.words || 'REFUSED')) : null, p.none_held ? K.alert(K.up(p.none_held.words || 'NOBODY HELD CAN SIGN')) : null);
      }
      function drawReactor(p) {
        const f = p.facts || {};
        preview = p.ok === true ? p : null;
        capU = known(f.stake_cap_headroom_ualpha) ? Number(f.stake_cap_headroom_ualpha) : null;
        if (known(f.balance_ualpha)) K.put(haveBox, K.L('OF', 'hint'), A(f.balance_ualpha));
        /* The amount the form opened with is held to what the reactor takes and what is held, less what is kept back:
           the form never opens on a figure it would refuse. A figure the player typed is theirs. */
        if (prefilled) {
          prefilled = false;
          const most = Math.max(0, Math.floor(Math.min(capU != null ? capU / 1e6 : Infinity, known(f.balance_ualpha) ? f.balance_ualpha / 1e6 - keep : Infinity)));
          if (Number.isFinite(most) && amount > most) return setAmount(most);
        }
        K.put(go, 'INFUSE ', plain(G(amount)));
        K.disable(go, !preview);
        drawInto();
        const r = reactors.find(x => x.id === reactor), nm = r ? (r.moniker ? K.up(r.moniker) : r.id) : reactor, u = Math.round(amount * 1e6), over = capU != null && u > capU;
        const sb = f.spread_before, sa = f.spread_after, now = reactorsNow(d), g = topGen(d);
        if (over) {
          /* Over its cap there is no AFTER: what is over, and the two ways that fit (as much as it takes, or all of it where it fits). */
          const alt = M.best(M.choice(d, u), reactor);
          afterTable([['USABLE', W(f.capacity_mw), dash()], ['ALPHA', A(f.balance_ualpha), dash()], ['REACTORS', W(now), dash()], ['ROOM IN ' + nm, wholeA(capU), roomAfter(capU, u)],
            ['SPREAD BONUS', sb ? sign1(sb.pct) : '—', dash()], ['SIGNS', '—', K.L('REFUSED', 'destructive')]],
            K.row(K.L('OVER CAP', 'destructive'), K.sp(), capU >= 1e6 ? K.link(K.num(Math.floor(capU / 1e6)) + ' HERE', () => setAmount(Math.floor(capU / 1e6))) : null, alt ? K.link('ALL TO ' + (alt.r.moniker ? K.up(alt.r.moniker) : alt.r.id), () => pick(alt.r.id)) : null));
        } else {
          afterTable([['USABLE', W(f.capacity_mw), W(f.capacity_after_mw, 'primary')], ['ALPHA', A(f.balance_ualpha), A(f.balance_after_ualpha)], ['REACTORS', W(now), W(now + (Number(f.net_mw) || 0), 'primary')],
            sb || sa ? ['SPREAD BONUS', sign1(sb && sb.pct), sign1(sa && sa.pct)] : null, capU != null ? ['ROOM IN ' + nm, wholeA(capU), roomAfter(capU, u)] : null,
            ['COMES BACK', '—', known(d.unbonding_secs) && d.unbonding_secs > 0 ? 'IN ' + K.span(d.unbonding_secs) : '—'],
            g && known(f.capacity_mw) ? ['ONE STRUCT', shareOf(g.capacity_mw, f.capacity_mw), K.L(shareOf(g.capacity_mw, f.capacity_after_mw), 'primary')] : null]);
        }
        K.put(status, p.ok === true ? null : K.alert(K.up(p.refusal || 'REFUSED')), ...(p.warnings || []).map(w => K.alert(K.up(w), 'warning')));
      }
      function submit() {
        const p = preview;
        if (!p) return;
        if (isGen()) {
          const g = gens.find(h => h.destination_id === reactor), alpha = amount, at = reactor;
          return sign(ctx, {
            title: 'Burn into ' + rlabel(at), verb: 'BURN', tone: 'destructive', note: (p.plan && p.plan.label) || null,
            rows: [['ALPHA', K.tight(G(alpha), K.L('· BURNED FOR GOOD', 'warning'))], ['INTO', rlabel(at)], ...(p.effect || []).map(x => [String(x.label), String(x.value), x.warn ? 'warning' : null]),
              g && g.generator_disabled ? ['GENERATOR', 'OFF', 'destructive'] : null, ['SPREAD BONUS', 'NOT COUNTED'], ['IF DESTROYED', 'ITS ALPHA IS LOST', 'warning'], ['COMES BACK', 'NEVER', 'destructive'], p.signs_words ? ['SIGNS', p.signs_words] : null].filter(Boolean),
            sign: async () => {
              const r = await S.generatorInfuse(at, alpha, p.signs_as && p.signs_as.id);
              if (!r || r.ok !== true) throw Error((r && r.refusal && r.refusal.words) || 'Not confirmed.');
              return { message: (r.result && r.result.words) || 'BURNED' };
            },
          });
        }
        const pl = { ...plan(), preview: p }, f = p.facts || {};
        sign(ctx, {
          title: 'INFUSE', verb: 'INFUSE', tone: 'primary', note: (p.warnings || []).join(' '),
          rows: [['ALPHA', G(amount)], ['INTO', rlabel(reactor)], ['POWER TO YOU', K.tight(K.L('+', 'hint'), W(f.net_mw, 'primary'))],
            f.spread_before || f.spread_after ? ['SPREAD BONUS', arrow(sign1(f.spread_before && f.spread_before.pct), spreadOf(f.spread_after))] : null,
            known(f.stake_cap_headroom_ualpha) ? ['ROOM UNDER ITS CAP', arrow(wholeA(f.stake_cap_headroom_ualpha), roomAfter(Number(f.stake_cap_headroom_ualpha), Math.round(amount * 1e6)))] : null,
            ['USABLE AFTER', W(f.capacity_after_mw)], ['HEADROOM AFTER', W(f.headroom_after_mw), f.headroom_after_mw < 0 ? 'destructive' : 'primary'], ['ALPHA AFTER', A(f.balance_after_ualpha)]].filter(Boolean),
          sign: async () => { const r = await S.changeInfusion(pl); return { message: 'INFUSE SENT' + (r && r.tx && r.tx !== '(pending)' ? '' : ' · PENDING') }; },
        });
      }
      amountField = field('Alpha', amount, v => { if (v === amount) return; amount = v; prefilled = false; drawInto(); run(); });
      const c = M.commission(d), sp = d.spread;
      const intoSec = flush(K.sec('INTO' + (c != null ? ' · EVERY REACTOR ' + pct(c) : ''), into,
        sp && known(sp.max_bps) && known(sp.target_extra) ? K.row(K.L('SPREAD BONUS', 'hint'), K.sp(), K.L('+' + (Number(sp.max_bps) / 100) + '% AT ' + K.num(Number(sp.target_extra) + 1) + ' EVEN', 'hint')) : null));
      drawInto();
      /* The acts lead the form, so they are in reach however long the lists under them are. */
      const out = [K.row(K.L('ALPHA', 'hint'), amountField, K.LN(K.el('small', 'sui-unit sx-g', 'g'), 'hint'), haveBox, K.sp(), K.btn('CANCEL', 'secondary', '#energy/power'), go),
        status, two(K.grid('minmax(0, 1.2fr) minmax(0, 1fr)', intoSec, after))];
      out.push(...infused(ctx, d));
      run(true);
      return out;
    }, 'READING INFUSIONS');
  }
  /* What is infused: yours a row each (a generator's Alpha is burned and lost if it is destroyed), the replicants' one
     row, and Alpha coming back with KEEP IT IN. */
  function infused(ctx, d) {
    const out = [], all = (d.infusions || []).filter(h => Number(h.fuel_ualpha) > 0), own = all.filter(h => h.player_id === d.player_id), others = all.filter(h => h.player_id !== d.player_id), pending = d.pending || [];
    const auto = d.auto_infuse, keep = auto && known(auto.keep_grams) ? Number(auto.keep_grams) : 0;
    const title = 'INFUSED · ' + own.length + (pending.length ? ' · COMING BACK ' + pending.length : '') + (auto ? ' · BY ITSELF ' + (auto.enabled ? 'ON' : 'OFF') : '') + (auto && auto.enabled && keep ? ' · KEEPS ' + K.num(keep) + ' BACK' : '');
    const rows = own.map(h => [sourceCell(h), A(h.fuel_ualpha, null, false), W(h.dead || h.ratio === 0 ? 0 : h.capacity_mw),
      h.reversible ? K.tight(h.dead || h.ratio === 0 ? K.B('DEAD', 'destructive') : h.validator_jailed ? K.B('JAILED', 'warning') : null, K.link('TAKE BACK', () => Shell.open(h.destination_id, 'defuse')), K.link('MOVE', () => Shell.open(h.destination_id, 'move')))
        : h.destroyed ? K.L('DESTROYED · ALPHA LOST', 'destructive') : K.L('BURNED · LOST IF DESTROYED', 'hint')]);
    if (others.length) rows.push([K.L('REPLICANTS · ' + K.num(new Set(others.map(h => h.player_id)).size)), A(others.reduce((n, h) => n + (Number(h.fuel_ualpha) || 0), 0), null, false), W(others.reduce((n, h) => n + (Number(h.capacity_mw) || 0), 0)), K.L(few(others.length, 'INFUSION'), 'hint')]);
    for (const p of pending) {
      const r = (d.reactors || []).find(x => x.id === p.reactor_id);
      rows.push([K.L('COMING BACK FROM ' + (p.reactor_id || '—'), 'warning'), A(p.amount_ualpha, null, false), K.L('IN ' + K.span(p.eta_secs), 'warning'), r && r.jailed ? K.L('REFUSED WHILE JAILED', 'hint') : K.link('KEEP IT IN', () => keepInTicket(ctx, d, r, p))]);
    }
    out.push(flush(K.sec(title, rows.length ? K.table([['INTO', 34], ['ALPHA', 16], ['POWER', 14], ['', 36]], rows, { label: 'Infused' }) : K.empty('NOTHING INFUSED'))));
    for (const r of (d.reactors || []).filter(r => r.jailed && r.is_our_guild)) {
      out.push(K.row(K.L('REACTOR ' + r.id + ' JAILED', 'warning'), K.sp(), K.link('RESTART', () => sign(ctx, { title: 'Restart reactor', verb: 'RESTART', rows: [['REACTOR', r.id], ['STATE', 'JAILED', 'warning']],
        sign: async () => { await S.restartReactor({ operator: d.player_id, reactor: r.id, validator: r.validator }); return { message: 'RESTART SENT' }; } }))));
    }
    return out;
  }
  /* ── Stations: what the market and the guild grid read of them ─────────────────────────────────────────────────────────────── */
  /* One row per station, from three reads: every station on the chain with its capacity, load, connections and
     cap (the allocations read); the ones the player runs, with standing and what their connections take
     (substations); the ones the held players sit on (the wall). */
  function stationRows(subs, wall, e, allocs) {
    const byId = new Map(), at = id => { if (!byId.has(id)) byId.set(id, { id }); return byId.get(id); };
    for (const s of (allocs && !allocs.unread && allocs.substations) || []) Object.assign(at(s.id), { name: s.name || null, capacity_mw: s.capacity_mw, load_mw: s.load_mw, connections: s.connection_count, share_mw: s.connection_capacity_mw, connection_max_mw: s.connection_max_mw,
      /* Whose it is and who sits on it, where the backend says (names are other players' own text: text nodes only). */
      ...(s.owner ? { owner: s.owner } : {}), owner_name: s.owner_name || null, guild_id: s.guild_id || null, guild_name: s.guild_name || null, ...(s.closing ? { closing: true } : {}) });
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
  /* What a needs-you row carries to the form on its route: ?need=<watts>&for=<player id> (the shell hands it over
     as ctx.query; the address is read where it does not). Whole figures and exact ids only. */
  function askOf(ctx) {
    let q = ctx.query;
    if (!q || typeof q !== 'object') { q = {}; try { for (const [k, v] of new URLSearchParams(location.hash.split('?')[1] || '')) q[k] = v; } catch (err) { q = {}; } }
    const watts_ = v => (/^\d{1,12}$/.test(String(v || '')) && Number(v) > 0 ? Number(v) * 1000 : null);
    return { need: watts_(q.need), give: watts_(q.give), who: isId(q.for, 1) ? q.for : null };
  }
  function guildGrid(ctx, id) {
    ctx.load(async () => {
      const guild = id || (await S.accountContext()).guild_id;
      if (!isId(guild, 0)) return { none: true };
      return { guild, wall: await S.guildDistribution(guild) };
    }, d => {
      if (d.none) return [head('STATIONS', '#energy/stations', 'GUILD GRID'), K.empty('NOT IN A GUILD')];
      const subs = d.wall.substations || [], cells = d.wall.cells || [], darkN = cells.filter(c => c.dark).length;
      /* D18: MEMBERS is the guild's members; a station row counts the members ON it (ON IT on Stations counts every
         connection, other guilds' too). The members on no station are their own row, so the rows add up to the tiles. */
      const off = cells.filter(c => !c.substation), offDark = off.filter(c => c.dark).length, on = cells.length - off.length;
      const rows = subs.map(s => [s.id, K.num(s.members_in_scope), known(s.connections) ? K.num(s.connections) : '—', s.dark ? K.L(String(s.dark), 'destructive') : '0', W(s.share_mw), W(s.capacity_mw), s.largest_need_mw && s.dark ? K.L(ws(s.largest_need_mw), 'warning') : '—']);
      if (off.length) rows.push([K.L('NO STATION', 'warning'), K.num(off.length), '—', offDark ? K.L(String(offDark), 'destructive') : '0', '—', '—', '—']);
      return [head('STATIONS', '#energy/stations', 'GUILD GRID'), K.row(guildNode(d.guild, d.wall.scope_word, 'primary'), K.L(d.guild, 'hint'), K.sp(), door(d.guild)),
        /* (SUBSTATIONS here is the stations members sit on; the stations the guild OWNS are on Stations.) */
        K.grid(G4, K.stat('SUBSTATIONS', String(subs.length), 'WITH MEMBERS ON'), K.stat('MEMBERS', K.num(cells.length), off.length ? K.num(on) + ' ON A STATION' : null), K.stat('OFFLINE', String(darkN), null, darkN ? 'destructive' : null), K.stat('READ', K.ago(Date.now() - (d.wall.age_ms || 0)), 'AGO')),
        rows.length ? K.table([['SUBSTATION', 20], ['MEMBERS', 13], ['ALL CONN', 13], ['OFFLINE', 13], ['SHARE EACH', 14], ['CAPACITY', 14], ['NEEDS', 13]], rows,
          { label: 'Guild substations', onRow: i => { if (subs[i]) Shell.go('#energy/stations/@' + subs[i].id); }, doors: (r, i) => (subs[i] ? door(subs[i].id, subs[i].owner) : null) }) : K.empty('NO SUBSTATIONS')];
    }, 'READING THE GUILD GRID');
  }

  /* ── Market ───────────────────────────────────────────────────────────── */
  /* Rentable: open to anyone, and its terms read whole. An offer its owner closed, or keeps to a guild, is listed apart. */
  const rentable = p => p && p.policy === 'openMarket' && p.provider && p.provider.open !== false && Number.isSafeInteger(p.provider.rate_amount) && p.provider.rate_amount >= 0 && !!p.provider.rate_denom &&
    ['capacity_min', 'capacity_max', 'duration_min', 'duration_max'].every(k => Number.isSafeInteger(p.provider[k])) && p.provider.capacity_min <= p.provider.capacity_max && p.provider.duration_min <= p.provider.duration_max;
  /* Who sells: the name, or for a player with no name the guild tag and the id. */
  const ownerName = p => { const o = p.owner || {}; if (!o.id) return K.up(o.name || p.id); const n = nameWords(o.id, o.name); return n !== K.up(o.id) ? n : (o.tag ? '[' + o.tag + '] ' : '') + o.id; };
  /* The same as a label, renamed in place when a seller the market sent unnamed is named (B2). */
  const ownerNode = (p, tone) => { const o = p.owner || {}, l = K.L(ownerName(p), tone); if (o.id && !(o.name && o.name !== o.id)) window.ConsoleGrid.named(l, o.id, n => (n ? K.up(n) : ownerName(p))); return l; };
  /* Alpha per KW per day runs from thousandths to tens of thousands: three figures, each with its mark. */
  const perDay = (v, t) => (!known(v) ? K.L('—') : G(Number(v) < 100 ? Number(Number(v).toPrecision(3)) : Math.round(Number(v)), t, false));
  /* What ending a rental early holds back, by offer (read once from its chain record, B2). */
  const PENALTY = new Map();
  /* R10E: a rental never lands on the station that sells it (the chain refuses, source_destination_match, after
     the rent is paid). With nowhere else to land, RENT is shut and the fix is to connect elsewhere. */
  const NOT_SELLERS = ' · NOT THE SELLER\'S';
  const noLanding = seller => K.col(K.alert('CANNOT LAND ON ' + seller + ' · THE SELLER\'S STATION', 'destructive'), K.L('CHAIN: SOURCE DESTINATION MATCH', 'hint'),
    opt('CONNECT TO ANOTHER STATION', 'OR LAND IT ON ONE YOU RUN', 'STATIONS', '#energy/stations'));
  const shut = p => (p.provider && p.provider.shut ? (/closing/.test(p.provider.shut) ? 'CLOSING' : 'ON HOLD') : p.policy === 'guildMarket' ? 'GUILD ONLY' : p.policy === 'closedMarket' || (p.provider && p.provider.open === false) ? 'CLOSED' : 'TERMS UNREAD');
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
      const body = holder(), picture = holder(), elsewhere = holder(), M = Power_().market;
      /* What can be rented leads, in the order asked for; what is closed to this player follows; the player's own
         come last and open under OFFERS: nobody rents from themselves. */
      const yours = p => !!(p.owner && p.owner.id && p.owner.id === e.player_id);
      const sorted = list => {
        const rows = list.slice();
        if (sort === 'long') rows.sort((a, b) => (b.provider.duration_max || 0) - (a.provider.duration_max || 0));
        if (sort === 'big') rows.sort((a, b) => most(b) - most(a));
        return rows;
      };
      /* Fix 7: an offer advertises its own largest contract, but the chain refuses a rental above what the offer's
         station can still give (keeper provider_cache.go AgreementVerify: exceeds_available). UP TO, the quote and
         OPEN POWER are held to that; an offer whose station cannot cover even its smallest contract is not for rent. */
      const leftOf = p => stationLeft(p.provider || {}, stations);
      const most = p => { const l = leftOf(p), max = Number((p.provider || {}).capacity_max) || 0; return l == null ? max : Math.min(max, l); };
      const dry = p => { const l = leftOf(p); return l != null && l < (Number((p.provider || {}).capacity_min) || 1); };
      const forRent = p => rentable(p) && !dry(p);
      const open = all.filter(p => !yours(p) && forRent(p)), closed = all.filter(p => !yours(p) && !forRent(p)), own = all.filter(yours);
      /* The headline prices are the offers this player can rent, each restated in Alpha per KW per day; an offer
         whose coin has no price is left out of them. */
      const prices = open.map(p => p.provider.alpha_per_kw_day).filter(known).map(Number).sort((a, b) => a - b);
      const lowest = prices.length ? prices[0] : null, median = prices.length ? (prices.length % 2 ? prices[(prices.length - 1) / 2] : (prices[prices.length / 2 - 1] + prices[prices.length / 2]) / 2) : null;
      /* Offers that sell from one station share what it has left: each station is counted once. */
      /* The market as one picture: every offer a block, the one in hand filled by what is asked of it. */
      /* Each seller by name: a name that arrives after the picture was drawn draws it again (B2). */
      const blocksNow = () => open.filter(p => Number((p.provider || {}).alpha_per_kw_day) > 0).map(p => ({ id: p.id, name: ownerName(p), mw: most(p), price: Number(p.provider.alpha_per_kw_day), p })).sort((a, b) => a.price - b.price);
      let drawn = [null, 0], again = null;
      const chart = (p, mw) => { drawn = [p, mw]; const blocks_ = blocksNow(); K.put(picture, M.depth(blocks_, { take: { id: p && p.id, mw }, onPick: o => { chosen = o.id; refusal = null; paint(); } })); K.put(elsewhere, mw > 0 ? M.ways(mw, blocks_, e, ctx) : null); };
      for (const p of open) if (p.owner && p.owner.id && !(p.owner.name && p.owner.name !== p.owner.id)) window.ConsoleGrid.nameOf(p.owner.id, () => { clearTimeout(again); again = setTimeout(() => { if (ctx.alive() && picture.isConnected) chart(...drawn); }, 0); });
      const openPower = (() => {
        const by = new Map(); let loose = 0;
        for (const p of open) { const l = leftOf(p), id = p.provider.substation_id, max = Number(p.provider.capacity_max) || 0; if (l == null || !id) loose += l == null ? max : Math.min(max, l); else { const e = by.get(id) || { sum: 0, left: l }; e.sum += max; by.set(id, e); } }
        return loose + [...by.values()].reduce((n, e) => n + Math.min(e.sum, e.left), 0);
      })();
      const shutWhy = p => (rentable(p) && dry(p) ? 'NO POWER LEFT' : shut(p));
      const term = t => (secs > 0 && known(t.duration_min) && known(t.duration_max) ? K.span(t.duration_min * secs) + '–' + K.span(t.duration_max * secs) : blocks(t.duration_min) + '–' + blocks(t.duration_max) + ' BLOCKS');
      const cols = last => (last === 'STATE' ? [['PROVIDER', 22], ['PER BLOCK', 16], ['UP TO', 12], ['TERM', 26], [last, 24]] : [['PROVIDER', 26], ['PER BLOCK', 18], ['UP TO', 14], ['TERM', 24], [last, 18]]);
      function paint() {
        const rows = sorted(open).slice(0, 40), sel = rows.find(p => p.id === chosen) || closed.find(p => p.id === chosen) || rows[0] || null;
        const line = (p, tone, lastCell) => { const t = p.provider || {}; return [clip(ownerNode(p, tone), 92), rateOf(t.rate_amount, t.rate_denom, t.rate_capacity, t.denom_label, t.denom_display, tone), W(most(p), tone), K.L(term(t), tone), lastCell]; };
        const table = rows.length ? K.table(cols('PER DAY'), rows.map(p => line(p, sel && p.id === sel.id ? 'primary' : null, perDay((p.provider || {}).alpha_per_kw_day))),
          { on: sel ? rows.indexOf(sel) : -1, onRow: i => { chosen = rows[i].id; refusal = null; paint(); }, doors: (r, i) => door(rows[i].id, rows[i].owner && rows[i].owner.id) }) : K.empty('NOTHING TO RENT');
        /* Offers closed to this player, and the player's own apart from them: an own offer says the state Offers
           gives it (OPEN, CLOSED, GUILD ONLY), or that nobody can rent it. */
        const notOpen = closed.length ? flush(K.sec('NOT FOR RENT · ' + closed.length, K.table(cols('STATE'), closed.map(p => line(p, 'hint', K.L(shutWhy(p), p.policy === 'guildMarket' ? null : 'warning'))),
          { onRow: i => { chosen = closed[i].id; refusal = null; paint(); } }))) : null;
        const ownState = p => (rentable(p) && dry(p) ? ['CANNOT BE RENTED', 'destructive'] : ACCESS[p.policy] || ['TERMS UNREAD', 'warning']);
        const yoursSec = own.length ? flush(K.sec('YOUR OFFERS · ' + own.length, K.table(cols('STATE'), own.map(p => line(p, 'hint', K.name(K.link(ownState(p)[0], () => Shell.open(p.id), ownState(p)[1] === 'default' ? 'accent' : ownState(p)[1]), 'Offer ' + p.id + ', ' + ownState(p)[0].toLowerCase()))),
          { onRow: i => Shell.open(own[i].id) }))) : null;
        const bought = ag.unread ? null : ag.bought || [];
        const rent = bought && bought.length ? K.table([['FROM', 34], ['POWER', 20], ['LEFT', 22], ['STATE', 24]], bought.map(a => [who(a.counterparty), W(a.capacity), K.L(lasts(a.blocks_remaining, secs), a.active && a.blocks_remaining * secs < 3600 ? 'warning' : null), agreementState(a, ag.height, e.block_secs)]),
          { onRow: i => Shell.open(bought[i].id) }) : unreadNote(ag, 'NOTHING RENTED');
        /* YOU RENT is a box the width of the table above it: flush only when it holds a table of its own. */
        const renting = K.sec('YOU RENT', rent);
        if (bought && bought.length) flush(renting);
        const left = K.stack(K.chips(K.L('ORDER', 'hint'), ...pick([['cheap', 'LOWEST PRICE'], ['long', 'LONGEST TERM'], ['big', 'MOST POWER']], sort, v => { sort = v; paint(); }).childNodes), table,
          K.tight(K.L('PRICES PER KW', 'hint'), K.sp(), K.L(rows.length + ' OF ' + open.length, 'hint')), notOpen, yoursSec, renting, elsewhere, price30);
        if (!sel) chart(null, 0);
        K.put(body, M.views('buy', own.length || null), need ? K.alert('SHORT BY ' + ws(need), 'warning') : null,
          K.grid(G4, K.stat('FOR RENT', String(open.length), 'OF ' + all.length + ' OFFERS'), K.stat('LOWEST', lowest != null ? plain(perDay(lowest)) : '—', 'A KW, A DAY'),
            K.stat('MEDIAN', median != null ? plain(perDay(median)) : '—', 'A KW, A DAY'), K.stat('OPEN POWER', P(openPower), 'FOR RENT')), picture,
          two(K.grid('minmax(0, 1fr) 224px', left, sel ? quote(sel) : K.sec('QUOTE', K.empty('NOTHING TO RENT')))));
      }
      const price30 = M.priceMonth();
      function quote(p) {
        const t = p.provider || {}, ok = forRent(p), left = leftOf(p), max = most(p);
        /* R10E: this offer's landings leave out its own station; a landing there moves to the next one. */
        const seller = t.substation_id || null, here = EnergyMath.landsOn(lands, seller);
        if (!here.some(s => s.id === land)) land = (here[0] && here[0].id) || null;
        /* The form opens inside what can be rented: whole watts, never above what the station has left. */
        const per = t.rate_capacity, low = EnergyMath.least(t.capacity_min, per), high = EnergyMath.most(max, per);
        let watts = Math.max(low, Math.min(EnergyMath.least(need, per), high)) / 1000, dur = t.duration_min || 0;
        const facts = K.col(), price = K.col(), powerHint = K.tight(), blocksHint = K.tight(), go = K.btn('RENT', 'primary', submit);
        go.style.alignSelf = 'stretch';
        const fit = () => ok && watts * 1000 >= t.capacity_min && watts * 1000 <= max && EnergyMath.fitsStep(watts * 1000, per) && Number.isSafeInteger(dur) && dur >= t.duration_min && dur <= t.duration_max;
        /* W2: a price in a guild's coin leads to that guild's token page, where the coin is bought. */
        const tokenGuild = (/^uguild\.(0-\d{1,9})$/.exec(t.rate_denom || '') || [])[1] || null;
        const getCoin = () => (tokenGuild ? K.link('GET ' + denomName(t.rate_denom, t.denom_label, t.denom_display), '#guild/token/' + tokenGuild + '/buy') : isAlpha(t.rate_denom, t.denom_label) ? K.link('SWEEP ALPHA', () => sweepTicket(ctx)) : null);
        const good_ = () => watts > 0;
        const early = K.L(PENALTY.has(p.id) ? PENALTY.get(p.id) : '—');
        if (!PENALTY.has(p.id)) soft(providerRecord(p.id)).then(rec => {
          const f = rec && !rec.unread ? frac(rec.consumerCancellationPenalty) : null;
          if (f == null) return;
          PENALTY.set(p.id, f > 0 ? '−' + (f * 100).toFixed(1).replace(/\.0$/, '') + '% OF UNUSED' : 'UNUSED COMES BACK WHOLE');
          early.textContent = PENALTY.get(p.id);
        });
        const total = () => EnergyMath.cost(watts * 1000, dur, t.rate_amount, t.rate_capacity);
        const station = () => stations.find(s => s.id === land) || null;
        /* What lands is shared by everyone on the station: each connection's gain, by the chain's rule. */
        const each = () => EnergyMath.gain(station(), watts * 1000);
        function show() {
          chart(p, good_() ? watts * 1000 : 0);
          const good = fit(), cost = good ? total() : null, held = heldOf(t.rate_denom), shortOf = good && held != null && BigInt(cost) > held, g = good ? each() : null;
          K.put(price, K.kv('TOTAL', good ? coin(cost, t.rate_denom, t.denom_label, shortOf ? 'destructive' : 'primary', t.denom_display) : '—'),
            held != null ? K.kv('YOU HAVE', coin(held.toString(), t.rate_denom, t.denom_label, shortOf ? 'destructive' : null, t.denom_display)) : null,
            shortOf ? K.kv('SHORT BY', coin((BigInt(cost) - held).toString(), t.rate_denom, t.denom_label, 'destructive', t.denom_display)) : null,
            shortOf ? K.tight(K.sp(), getCoin()) : null);
          /* The limits sit beside the fields they bound (the price per KW is the chosen row's own, in the table). */
          const badW = watts * 1000 < t.capacity_min || watts * 1000 > max || !EnergyMath.fitsStep(watts * 1000, per), badB = dur < t.duration_min || dur > t.duration_max;
          K.put(powerHint, K.L('POWER · W', 'hint'), K.sp(), K.L(K.up(ws(t.capacity_min) + '–' + ws(max)) + stepWords(per), badW ? 'destructive' : 'hint'));
          K.put(blocksHint, K.L('BLOCKS', 'hint'), K.sp(), K.L(blocks(t.duration_min) + '–' + blocks(t.duration_max), badB ? 'destructive' : 'hint'));
          K.put(facts, here.length > 1 ? null : kvw('LANDS ON', land ? K.tight(K.link(land, '#energy/stations/@' + land, 'primary'), seller ? K.L(NOT_SELLERS.slice(3), 'hint') : null) : K.L(seller && lands.length ? 'NOWHERE BUT ' + seller : 'NOT CONNECTED', 'destructive')),
            !land && seller && lands.length ? noLanding(seller) : null,
            /* M3: what the offer's station can still give, beside what the offer advertises when that is more. */
            left != null ? kvw('STATION HAS LEFT', W(left, left < (Number(t.capacity_max) || 0) ? 'warning' : null)) : null,
            left != null && left < (Number(t.capacity_max) || 0) ? kvw('OFFER SAYS UP TO', W(t.capacity_max, 'hint')) : null,
            kvw('LASTS', lasts(dur, secs)),
            kvw(land === mine ? 'YOUR SHARE' : 'EACH THERE', g ? K.tight(K.L('+', 'hint'), W(g.gain, 'primary'), g.capped ? K.L('AT CAP', 'warning') : null, land === mine && good_() ? K.L('OF ' + ws(Math.floor(watts * 1000 * 0.9)), 'hint') : null) : '—'),
            g ? kvw('EACH GETS', K.tight(W(g.now), K.L('→', 'hint'), W(g.after, 'primary'))) : null,
            /* B2: what ending early holds back (the offer's own chain record), and that renting signs twice. */
            kvw('END EARLY', early), kvw('SIGNS', 'TWICE · RENT, LAND IT'));
          go.textContent = 'RENT ' + ws(watts * 1000);
          K.disable(go, !good || !land || shortOf);
        }
        function submit() {
          const cost = total(), capacity = watts * 1000, duration = dur, to = land, g = each();
          Shell.ticket({
            title: 'Rent · ' + ownerName(p), verb: 'RENT',
            rows: [['PROVIDER', ownerName(p) + ' ' + p.id], ['POWER', W(capacity)], ['BLOCKS', blocks(duration)], ['LASTS', lasts(duration, secs)], ['LANDS ON', to + (seller ? NOT_SELLERS : '')],
              g ? [to === mine ? 'YOUR SHARE' : 'EACH THERE', K.tight(W(g.now), K.L('→', 'hint'), W(g.after, 'primary'))] : null, ['TOTAL', coin(cost, t.rate_denom, t.denom_label, 'primary', t.denom_display)]].filter(Boolean),
            sign: async () => {
              if (!to || to === seller) throw Error('Cannot land on ' + seller + ', the seller\'s station (source_destination_match). Pick another station.');
              try {
                const r = await S.rentEnergy({ player: e.player_id, substation: to, provider: p.id, capacity, duration, terms: { ...t }, ...(to !== mine ? { landing: to } : {}) }, ctx.alive);
                return { message: r.note || 'RENTED' + (r.agreement_id ? ' · ' + r.agreement_id : '') };
              } catch (err) { refusal = { id: p.id, words: say(err), capacity, duration, cost: coin(cost, t.rate_denom, t.denom_label, null, t.denom_display) }; throw err; }
            },
          }).then(done => { if (!ctx.alive()) return; if (done) ctx.refresh(); else if (refusal) paint(); });
        }
        show();
        const landing = here.length > 1 ? K.col(K.L('LANDS ON', 'hint'), ...K.radios('sx-land', here.slice(0, 5).map(s => [s.id, s.id + ' · ' + role(s)]), land, id => { land = id; show(); })) : null;
        const sec = K.sec('QUOTE · ' + ownerName(p), ok ? null : K.alert(shutWhy(p), 'warning'),
          powerHint, field('Capacity in watts', watts, v => { watts = Math.round(v); show(); }), blocksHint, field('Duration in blocks', dur, v => { dur = Math.round(v); show(); }), price, go, landing, facts,
          K.tight(p.owner && p.owner.id ? who(p.owner.id, p.owner.name, 'accent') : null, K.sp(), door(p.id, p.owner && p.owner.id)));
        if (refusal && refusal.id === p.id) {
          return K.stack(bad(K.sec('RENT REFUSED', K.T(refusal.words), K.kv('POWER', W(refusal.capacity)), K.kv('BLOCKS', blocks(refusal.duration)), K.kv('TOTAL', refusal.cost), K.L('NOTHING WAS SPENT', 'hint'),
            tokenGuild ? opt('GET ' + denomName(t.rate_denom, t.denom_label, t.denom_display), 'GUILD TOKEN', 'BUY', '#guild/token/' + tokenGuild + '/buy') : opt('SWEEP ALPHA FIRST', 'FROM YOUR REPLICANTS', 'SWEEP', () => sweepTicket(ctx)),
            askOpt(ctx, refusal.capacity, null))), sec);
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
  /* When a past rental ended, as a time where the block time is known; the block itself is on the title. */
  function endedAgo(end, height, secs) {
    if (!known(end)) return '—';
    const gone = known(height) && Number(height) > 0 ? Number(height) - Number(end) : null;
    const l = K.L(gone != null && gone >= 0 && secs > 0 ? K.span(gone * secs) + ' AGO' : 'BLOCK ' + blocks(end));
    l.title = 'Block ' + blocks(end);
    return l;
  }
  /* What an offer's station can still give (see stationLeft), from the offer's own read or the stations the player runs. */
  const offerLeft = (p, stations) => stationLeft({ station_available_mw: p.station_available_mw, substation_id: p.substation_id }, stations);
  /* An offer's state in one word: closing with its station, unrentable when the station cannot cover its smallest
     contract (the chain refuses every rental: provider_cache.go AgreementVerify), else who can rent. */
  function offerState(p, stations) {
    if (p.substation_closing || p.closing) return ['CLOSING', 'destructive'];
    /* The chain put its reserve on hold (reserveSetAside): no new business until its last rental ends. */
    if (p.on_hold) return ['ON HOLD', 'destructive'];
    const left = offerLeft(p, stations);
    if (p.access === 'openMarket' && left != null && left < (Number(p.capacity_min) || 1)) return ['CANNOT BE RENTED', 'destructive'];
    /* Guild only, and the guild was never let in: the policy alone opens it to nobody. */
    if (p.access === 'guildMarket' && p.guild_reach === 0) return ['NOBODY CAN RENT IT', 'destructive'];
    return ACCESS[p.access] || ['UNREAD', 'default'];
  }
  function offers(ctx) {
    ctx.load(async () => {
      const e = await S.energy();
      const [pv, ag, hist, subs] = await Promise.all([soft(S.energyProviders()), soft(S.energyAgreements(e.player_id)), soft(S.rentalHistory(e.player_id)), soft(S.energySubstations())]);
      return { e, pv, ag, hist, subs };
    }, ({ e, pv, ag, hist, subs }) => {
      const stations = subs.unread ? [] : subs.substations || [];
      /* Open offers first: what can be rented leads the column. */
      const mine = (pv.unread ? [] : pv.providers || []).slice().sort((a, b) => (b.access === 'openMarket') - (a.access === 'openMarket')), secs = e.block_secs || 0;
      const cards = mine.map(p => {
        const a = offerState(p, stations), r = p.rate || {}, left = offerLeft(p, stations);
        /* The card's head is one fixed line (the offer and its message icon); its state is the line under it, so
           every card has the same shape whatever its state says. */
        const top = K.tight(K.link('OFFER ' + p.id, '#energy/offers/@' + p.id, 'primary'), K.sp(), door(p.id));
        top.classList.add('en-card-head');
        /* A closed offer nobody rents from is a short card (its state, what it earned, its doors): four offers stay
           in view. Its terms are one press away. */
        const quiet = p.access === 'closedMarket' && !(Number(p.sold_mw) > 0);
        const b = K.bx(top, K.tight(K.B(a[0], a[1])),
          quiet ? null : K.bar(known(p.sold_mw) && p.capacity_max > 0 ? (p.sold_mw / p.capacity_max) * 100 : 0), quiet ? null : kvw('SOLD', K.tight(W(p.sold_mw), K.L('OF', 'hint'), W(p.capacity_max))),
          left != null && left < p.capacity_max && !quiet ? kvw('STATION HAS LEFT', W(left, left < p.capacity_min ? 'destructive' : 'warning')) : null,
          quiet ? null : kvw('PER KW · BLOCK', rateOf(r.amount, r.denom, p.rate_capacity)), kvw('EARNED', coins(p.earnings, 'primary')),
          p.agreements_error ? K.whole(K.up(p.agreements_error), 'warning') : null,
          K.tight(K.link('TERMS', '#energy/offers/@' + p.id), K.sp(), K.name(K.link('COLLECT', () => providerAct(ctx, e.player_id, p, 'withdraw', {})), 'Collect from offer ' + p.id)));
        return b;
      });
      const rows = ag.unread ? [] : [...(ag.bought || []).map(a => ({ ...a, way: 'IN' })), ...(ag.sold || []).map(a => ({ ...a, way: 'OUT' }))];
      const table = rows.length ? K.table([['WITH', 30], ['WAY', 12], ['POWER', 18], ['LEFT', 18], ['STATE', 22]], rows.map(a => [who(a.counterparty), a.way, W(a.capacity), lasts(a.blocks_remaining, secs), agreementState(a, ag.height, e.block_secs)]),
        { onRow: i => Shell.go('#energy/offers/@' + rows[i].id), doors: (r, i) => door(rows[i].id, rows[i].counterparty) }) : unreadNote(ag, 'NO AGREEMENTS');
      const ended = hist.unread ? null : hist.rentals || [];
      const soon = rows.filter(a => a.way === 'IN' && a.active).sort((a, b) => a.blocks_remaining - b.blocks_remaining)[0];
      /* What there is to sell and the page's acts lead it: they stay in view however many offers are listed under them. */
      return [Power_().market.views('yours', mine.length), K.row(K.L('SPARE TO SELL', 'hint'), K.L(ws(e.spare_mw)), e.selling && known(e.selling.income_g_day) ? K.tight(K.L('EARNING', 'hint'), G(e.selling.income_g_day, 'hint', false), K.L('A DAY', 'hint')) : null, K.sp(),
        soon ? window.ConsoleGrid.named(K.btn('RENEW', 'secondary', () => Shell.open(soon.id, 'extend')), soon.counterparty, n => 'RENEW ' + (n ? K.up(n) : K.up(soon.counterparty || soon.id))) : null, K.btn('NEW OFFER', 'primary', '#energy/market/sell')),
      two(K.grid('220px minmax(0, 1fr)', K.stack(K.L('YOUR OFFERS', 'hint'), ...(cards.length ? cards : [unreadNote(pv, 'NOTHING OFFERED')])),
        K.stack(flush(K.sec('AGREEMENTS · ' + rows.length, table)),
          flush(K.sec('ENDED', ended && ended.length ? K.table([['RENTAL', 24], ['OFFER', 24], ['POWER', 22], ['ENDED', 30]], ended.slice(0, 8).map(r => [r.id, r.provider || '—', W(r.capacity), endedAgo(r.end, hist.height, secs)]), { onRow: i => Shell.go('#energy/offers/@' + ended[i].id) }) : unreadNote(hist, 'NO ENDED RENTALS'))))))];
    }, 'READING OFFERS');
  }
  /* One provider act: the backend's preview first, then the ticket. */
  async function providerAct(ctx, player, p, action, args, slot, extra, after) {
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
    /* F11: END OFFER closes every rental first: each renter gets their unused collateral back plus your penalty
       (blocks served × rate × power × your penalty), and only what is left drains to you (provider_cache.go Delete). */
    const st = action === 'delete' && preview.settlement && typeof preview.settlement === 'object' ? preview.settlement : null;
    const cs = (amt, t) => coin(amt, st.denom, null, t);
    const settleRows = st ? [...(st.renters || []).map(r => [nameWords(r.owner) + ' · ' + r.agreement_id,
      K.tight(W(r.capacity_mw), K.L('· UNUSED BACK', 'hint'), cs(r.unused_back), K.L('· PENALTY', 'hint'), cs(r.penalty, 'destructive')), 'warning']),
      (st.renters || []).length ? ['PENALTY TO RENTERS', cs(st.penalty, 'destructive')] : null, (st.renters || []).length ? ['RENTERS GET BACK', cs(st.unused_back)] : null,
      [(st.renters || []).length ? 'LEFT TO YOU ≈' : 'YOU GET', cs(st.keeps, 'primary')]].filter(Boolean) : null;
    return sign(ctx, {
      title: 'Offer ' + p.id, verb: { withdraw: 'COLLECT', delete: 'DELETE', access: 'SET' }[action] || 'SET', tone: action === 'delete' ? 'destructive' : 'primary',
      note: [preview.summary, ...(preview.warnings || [])].filter(Boolean).join(' '),
      rows: [['OFFER', p.id], action === 'withdraw' ? ['COLLECTS', coins(preview.earnings, 'primary')] : null,
        action === 'access' ? ['WHO CAN RENT', POLICY_WORDS[args.policy] || K.up(args.policy)] : null,
        ['OPEN AGREEMENTS', known(preview.open_agreements) ? String(preview.open_agreements) : '—', action === 'delete' && preview.open_agreements ? 'destructive' : null],
        ...(settleRows || (extra || []).map(r => [r[0], r[1], 'warning'])), action === 'delete' && !st ? ['LEFT TO YOU', 'UNREAD'] : null,
        action === 'delete' ? ['A NEW PRICE', 'ONLY BY A NEW OFFER'] : null, ['SIGNS AS', K.up((preview.signed_as && preview.signed_as.player_id) || '—')]].filter(Boolean),
      sign: async () => { const r = await S.changeProvider({ ...plan, preview }, ctx.alive); return { message: r.summary || 'DONE' }; },
    }, action === 'delete' ? after || (() => Shell.go('#energy/offers')) : null);
  }
  /* Who can rent from an offer: each choice is its own signed change. */
  const accessRadios = (ctx, name, p, run) => K.radios(name, [['open', 'ANYONE'], ['guild', 'MY GUILD'], ['closed', 'NOBODY NEW']], POLICY[p.access], policy => run('access', { policy }).then(r => { if (r === false && ctx.alive()) ctx.refresh(); }));
  /* ── Object pages: an offer, a rental, a reactor (a station and an allocation are energy-grid.js's) ──────────────
     Each is the ONE page of its object, opened where you are; every act is a ticket over it. */
  const T_ = () => Grid().tools;
  /* A chain fraction as the LCD writes it ("0.100000000000000000"), as a share; null when it is not one. */
  const frac = v => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
  const providerRecord = async id => { const a = await S.objectRecords([id]), r = ((a && a.records) || []).find(x => x && x.id === id); return (r && r.record && (r.record.Provider || r.record.provider)) || null; };
  const stationLink = (obj, by, id) => (isId(id, 4) ? act(K.up(window.ConsoleGrid.stationTitle(by.get(id) || { id }) || id), () => obj.open(id)) : K.L('—'));
  const markOf = icon => K.ibox(icon, 'accent-secondary', 56);
  /* A ticket whose rows hold fields and readings that follow them; sign() decides on what is there when pressed. */
  async function settled(ctx, ticket) { const ok = await Shell.ticket(ticket); if (ok && ctx.alive()) ctx.refresh(); return ok; }

  /* ── An offer (provider) ── */
  function providerPage(ctx, id) {
    const obj = ctx.obj;
    ctx.load(async () => {
      const e = await soft(S.energy()), me = e && !e.unread ? e.player_id : null;
      const [pv, m, ag, st, rec] = await Promise.all([soft(S.energyProviders()), soft(S.energyMarket()), me ? soft(S.energyAgreements(me)) : null, soft(S.gridStations()), soft(providerRecord(id))]);
      return { e: e && !e.unread ? e : {}, me, pv, m, ag, st, rec };
    }, ({ e, me, pv, m, ag, st, rec }) => {
      const own = pv && !pv.unread ? (pv.providers || []).find(x => x.id === id) : null, card = m && !m.unread ? (m.providers || []).find(x => x.id === id) : null;
      const by = new Map(((st && !st.unread && st.stations) || []).map(x => [x.id, x]));
      obj.name('OFFER ' + id);
      if (!own && !card) return [K.objHead({ art: markOf('transfers'), name: 'OFFER ' + id, kind: 'OFFER', line: [K.L(pv && pv.unread && m && m.unread ? 'COULD NOT BE READ' : 'NOT ON THE MARKET', 'hint')] }), T_().foot(T_().chainRecord(id))];
      const t = (card && card.provider) || {}, secs = e.block_secs || 0, stations = (st && !st.unread && st.stations) || [];
      const station = own ? own.substation_id : t.substation_id, row = by.get(station) || null;
      const rate_ = own ? own.rate || {} : { amount: t.rate_amount, denom: t.rate_denom };
      const L_ = own ? own : t, ownerId = own ? me : (card.owner || {}).id;
      const access = own ? own.access : card.policy, state = own ? offerState(own, stations) : ACCESS[access] || ['UNREAD', 'default'];
      const left = own ? offerLeft(own, stations) : known(t.station_available_mw) ? Number(t.station_available_mw) : null;
      const pens = { renter: frac(own ? own.consumer_penalty : rec && !rec.unread && rec ? rec.consumerCancellationPenalty : null), owner: frac(own ? own.provider_penalty : rec && !rec.unread && rec ? rec.providerCancellationPenalty : null) };
      const ownerWord = own ? 'YOU' : ownerName(card), mine = (ag && !ag.unread ? ag.bought || [] : []).filter(a => a.provider_id === id);
      const term = known(L_.duration_min) && known(L_.duration_max) ? (secs > 0 ? K.span(L_.duration_min * secs) + '–' + K.span(L_.duration_max * secs) : blocks(L_.duration_min) + '–' + blocks(L_.duration_max) + ' BLOCKS') : '—';
      const earned = own ? own.earnings : null;
      const hd = K.objHead({ art: markOf('transfers'), name: 'OFFER ' + id, kind: 'OFFER', line: [K.L('ON', 'hint'), stationLink(obj, by, station), by.get(station) && window.ConsoleGrid.stationTitle(by.get(station)) ? K.L(station, 'hint') : null, K.L('· BY', 'hint'), own ? K.L('YOU') : who(ownerId, (card.owner || {}).name, 'accent'), K.B(state[0], state[1]), own && own.guild_owned ? K.B('GUILD') : null],
        right: own ? K.col(K.L('EARNED, NOT COLLECTED', 'hint'), coins(earned, 'primary')) : K.col(K.L('PER KW · DAY', 'hint'), perDay(t.alpha_per_kw_day)), doors: [door(id, ownerId)] });
      const pct_ = f => (f == null ? '—' : (f * 100).toFixed(1).replace(/\.0$/, '') + '%');
      const terms = K.sec('TERMS', kvw('KW · BLOCK', rateOf(rate_.amount, rate_.denom, own ? own.rate_capacity : t.rate_capacity, t.denom_label, t.denom_display)), card && known(t.alpha_per_kw_day) ? kvw('KW · DAY', perDay(t.alpha_per_kw_day)) : null,
        K.kv('A RENTAL', known(L_.capacity_min) ? K.up(ws(L_.capacity_min) + '–' + ws(L_.capacity_max)) : '—'), K.kv('TERM', term),
        K.kv('RENTER ENDS', pct_(pens.renter)), K.kv(own ? 'YOU END' : ownerWord + ' ENDS', pct_(pens.owner)), K.kv('WHO MAY RENT', POLICY_WORDS[POLICY[access]] || '—'));
      const safe = row && known(row.usable_mw) && known(row.drawn_mw) ? Math.max(0, Number(row.usable_mw) - Number(row.drawn_mw)) : null;
      const give = K.sec('STATION CAN STILL GIVE', kvw('THE CHAIN’S LIMIT', W(left, left != null && left < (Number(L_.capacity_min) || 1) ? 'destructive' : null)), safe != null ? kvw('SAFE', W(safe)) : null,
        row ? K.kv('ON IT', K.num(row.connections || 0)) : null, row ? K.kv('EACH GETS', W(row.share_mw)) : null,
        left != null && left < (Number(L_.capacity_min) || 1) ? K.whole('SMALLEST RENTAL ' + ws(L_.capacity_min) + ' · NOT RENTABLE', 'destructive') : null);
      const ags = own ? own.agreements || [] : [];
      const renters = own ? flush(K.sec('RENTERS · ' + ags.length + ' · ' + ws(ags.reduce((n, g) => n + (Number(g.capacity_mw) || 0), 0)), ags.length ? K.table([['RENTER', 40], ['POWER', 22], ['LEFT', 22], ['ID', 16]],
        ags.map(g => { const l = K.L(lasts(g.blocks_left, secs)); l.title = 'Ends at block ' + blocks(g.end_block); return [who(g.owner), W(g.capacity_mw), l, act(g.id, () => obj.open(g.id))]; }), { label: 'Who rents from it' })
        : own.agreements_error ? K.failed(own.agreements_error) : K.empty('NOBODY RENTS YET'))) : mine.length ? K.sec('YOUR RENTALS ON IT', ...mine.map(a => K.row(act(a.id, () => obj.open(a.id)), W(a.capacity), K.sp(), agreementState(a, ag.height, secs)))) : null;
      /* R3: a guild-only offer rents to those its owner chose; the backend checks the right before anything is signed. */
      const rentShut = !card ? 'NOT ON THE MARKET' : !(rentable(card) || (card.policy === 'guildMarket' && rentable({ ...card, policy: 'openMarket' }))) ? shut(card) : left != null && left < (Number(t.capacity_min) || 1) ? 'NO POWER LEFT' : null;
      const acts = own ? [
        { label: 'COLLECT', act: () => providerAct(ctx, me, own, 'withdraw', {}) },
        { label: 'SIZES · TERM', act: () => limitsTicket(ctx, me, own, left, secs) },
        { label: 'WHO MAY RENT', act: () => accessTicket(ctx, me, own) },
        { label: 'END OFFER', tone: 'destructive', act: () => providerAct(ctx, me, own, 'delete', {}, null, ags.map(g => [nameWords(g.owner) + ' · ' + g.id, ws(g.capacity_mw)]), () => obj.back()) },
      ] : [{ label: 'RENT', act: () => rentTicket(ctx, card, e), shut: rentShut }];
      const auto = ['collect', 'rent', 'end'].find(w => obj.take(w));
      if (auto) setTimeout(() => { if (!ctx.alive()) return; if (auto === 'rent' && !own && !rentShut) rentTicket(ctx, card, e); if (auto === 'collect' && own) providerAct(ctx, me, own, 'withdraw', {}); }, 0);
      /* R3: what it earned each day, from its sold load at its rate (less what its penalty holds back). */
      const earn = own ? T_().history('EARNED A DAY · 14 D', id, { metric: 'earned', span: '14 D', windowS: 14 * 86400, points: 14, bars: true, label: 'What offer ' + id + ' earned each day, 14 days',
        fmt: v => (v == null ? '—' : coin(Math.round(v), rate_.denom, t.denom_label, null, t.denom_display).textContent) }) : null;
      return [hd, two(K.grid(G2, K.stack(terms, renters), K.stack(give, earn))), T_().foot(K.objActs(acts), T_().chainRecord(id))];
    }, 'READING ' + id);
  }
  /* SIZES · TERM: one signed act for each limit changed (ProviderUpdateCapacity/DurationMinimum/Maximum). */
  function limitsTicket(ctx, me, p, left, secs) {
    const want = { capacity_min: p.capacity_min, capacity_max: p.capacity_max, duration_min: p.duration_min, duration_max: p.duration_max };
    const status = K.col(), span = n => (secs > 0 && known(n) ? K.span(n * secs) : blocks(n) + ' BLOCKS');
    let turn = 0;
    const changed = () => Object.keys(want).filter(k => Number.isSafeInteger(want[k]) && want[k] > 0 && want[k] !== p[k]);
    async function run() {
      const mine = ++turn, out = [];
      K.put(status, K.loading('CHECKING'));
      for (const k of changed()) {
        try { const r = await S.previewProvider({ player: me, provider: p.id, action: k, args: { value: want[k] } }); if (r && r.ok !== true) out.push(...(r.problems || ['not possible']).map(x => K.alert(K.up(x)))); } catch (e) { out.push(K.failed(e)); }
      }
      if (mine === turn) K.put(status, ...out, changed().length ? K.L(changed().length + (changed().length === 1 ? ' CHANGE' : ' CHANGES'), 'accent') : null);
    }
    const watts_ = (label, k) => window.ConsoleGrid.amount(label, want[k], v => { want[k] = v || 0; run(); });
    const blocks_ = (label, k) => { const words = K.L(span(want[k]), 'hint'), f = field(label, want[k], v => { want[k] = Math.round(v); words.textContent = span(want[k]); run(); }, 1); return K.tight(f, words); };
    return settled(ctx, { title: 'SIZES AND TERM · OFFER ' + p.id, verb: 'SAVE', w: 380,
      rows: [['SMALLEST RENTAL', watts_('Smallest rental', 'capacity_min')], ['LARGEST RENTAL', watts_('Largest rental', 'capacity_max')], ['SHORTEST · BLOCKS', blocks_('Shortest term in blocks', 'duration_min')], ['LONGEST · BLOCKS', blocks_('Longest term in blocks', 'duration_max')],
        ['STATION CAN GIVE', W(left)], ['RENTALS NOW', 'KEEP THEIR TERMS'], ['PRICE, PENALTIES', 'FIXED · END THE OFFER TO CHANGE'], ['', status]],
      sign: async () => {
        const list = changed();
        if (!list.length) throw Error('Nothing changed.');
        /* A floor raised past the ceiling waits for the ceiling: the order keeps each act valid on its own. */
        const order = k => (k === 'capacity_min' ? (want.capacity_min > p.capacity_max ? 1 : 0) : k === 'capacity_max' ? (want.capacity_min > p.capacity_max ? 0 : 1) : k === 'duration_min' ? (want.duration_min > p.duration_max ? 3 : 2) : (want.duration_min > p.duration_max ? 2 : 3));
        let n = 0;
        for (const k of list.sort((a, b) => order(a) - order(b))) {
          const plan = { player: me, provider: p.id, action: k, args: { value: want[k] } }, r = await S.previewProvider(plan);
          if (!r || r.ok !== true) throw Error((n ? n + ' saved; then ' : '') + ((r && r.problems) || ['not possible']).join('. '));
          await S.changeProvider({ ...plan, preview: r }, ctx.alive);
          n++;
        }
        return { message: n + (n === 1 ? ' CHANGE SAVED' : ' CHANGES SAVED') };
      } });
  }
  /* WHO MAY RENT: anyone, the guild (granted at every rank in the same act), or nobody new (ProviderUpdateAccessPolicy). */
  function accessTicket(ctx, me, p) {
    let policy = POLICY[p.access] || 'open', pv = null, turn = 0;
    const status = K.col();
    async function run() {
      const mine = ++turn; pv = null;
      if (policy === POLICY[p.access] && !(p.access === 'guildMarket' && p.guild_reach === 0)) return K.put(status);
      K.put(status, K.loading('CHECKING'));
      let r;
      try { r = await S.previewProvider({ player: me, provider: p.id, action: 'access', args: { policy } }); } catch (e) { if (mine === turn) K.put(status, K.failed(e)); return; }
      if (mine !== turn) return;
      pv = r && r.ok === true ? r : null;
      K.put(status, ...((r && r.problems) || []).map(x => K.alert(K.up(x))), ...((r && r.warnings) || []).map(x => K.alert(K.up(x), 'warning')), pv && pv.signed_as ? K.kv('SIGNS', pv.signed_as.player_id === me ? 'YOU' : K.up(pv.signed_as.player_id)) : null);
    }
    const pick = K.chips(...K.radios('en-who-rents', [['open', 'ANYONE'], ['guild', 'MY GUILD'], ['closed', 'NOBODY NEW']], policy, v => { policy = v; run(); }));
    run();
    return settled(ctx, { title: 'WHO MAY RENT · OFFER ' + p.id, verb: 'SAVE', w: 360,
      rows: [['NOW', POLICY_WORDS[POLICY[p.access]] || '—', p.access === 'guildMarket' && p.guild_reach === 0 ? 'destructive' : null], p.access === 'guildMarket' && p.guild_reach === 0 ? ['THE GUILD', 'NOT LET IN', 'destructive'] : null, ['AFTER', pick], ['RENTALS NOW', 'RUN TO THEIR END'], ['', status]].filter(Boolean),
      sign: async () => {
        if (!pv) throw Error('Nothing changed.');
        const r = await S.changeProvider({ player: me, provider: p.id, action: 'access', args: { policy }, preview: pv }, ctx.alive);
        return { message: (r && r.summary) || 'SAVED' };
      } });
  }
  /* RENT from another's offer: power, term, total, where it lands and what everyone there gets (AgreementOpen, then the landing). */
  async function rentTicket(ctx, card, e) {
    const t = card.provider || {}, secs = e.block_secs || 0, joined = e.substation && e.substation.id;
    let lands = [];
    const seller = t.substation_id || null;
    let onSeller = false;
    try { lands = await EnergyMath.landing(seller); onSeller = !!seller && joined === seller; } catch (err) { lands = []; }
    /* R3: FOR YOU, or FOR the guild you may spend for (AgreementOpen ownerId; its vault pays and it holds the rental). */
    const acct = await soft(S.accountContext()), gid = acct && !acct.unread && /^0-\d{1,9}$/.test(acct.guild_id || '') ? acct.guild_id : null;
    let owner = e.player_id;
    if (!ctx.alive()) return false;
    const left = known(t.station_available_mw) ? Number(t.station_available_mw) : null, max = left == null ? Number(t.capacity_max) || 0 : Math.min(Number(t.capacity_max) || 0, left);
    const per = t.rate_capacity;
    let watts = EnergyMath.least(Number(t.capacity_min) || 1000, per) / 1000, dur = Number(t.duration_min) || 0, land = (lands[0] && lands[0].id) || null;
    const live = K.col(), alpha = isAlpha(t.rate_denom, t.denom_label);
    const fit = () => watts * 1000 >= t.capacity_min && watts * 1000 <= max && EnergyMath.fitsStep(watts * 1000, per) && Number.isSafeInteger(dur) && dur >= t.duration_min && dur <= t.duration_max;
    function show() {
      const good = fit(), cost = good ? EnergyMath.cost(watts * 1000, dur, t.rate_amount, t.rate_capacity) : null, have = owner === e.player_id && alpha && known(e.wallet_g) ? BigInt(Math.floor(e.wallet_g * 1e6)) : null, short_ = good && have != null && BigInt(cost) > have;
      const s = lands.find(x => x.id === land) || null, g = good ? EnergyMath.gain(s, watts * 1000) : null;
      K.put(live, K.kv('TOTAL', good ? coin(cost, t.rate_denom, t.denom_label, short_ ? 'destructive' : 'primary', t.denom_display) : K.L('OUTSIDE ITS TERMS', 'destructive')), have != null ? K.kv('YOU HAVE', A(have.toString(), short_ ? 'destructive' : null)) : null,
        K.kv('LASTS', lasts(dur, secs)), g ? K.kv(land === joined ? 'YOUR SHARE' : 'EACH THERE', K.tight(K.L('+', 'hint'), W(g.gain, 'primary'), g.capped ? K.L('AT CAP', 'warning') : null)) : null,
        s ? K.kv('SHARED BY', K.num(s.connections || 0)) : null);
    }
    const sel = K.el('select', 'sui-text-label en-pick');
    sel.setAttribute('aria-label', 'Where it lands');
    for (const s of lands.slice(0, 12)) { const o = K.el('option', null, s.id + ' · ' + role(s)); o.value = s.id; sel.append(o); }
    sel.addEventListener('change', () => { land = sel.value; show(); });
    const wf = field('Capacity in watts', watts, v => { watts = Math.round(v); show(); }), bf = field('Duration in blocks', dur, v => { dur = Math.round(v); show(); });
    const setB = n => { bf.field.value = n; bf.field.dispatchEvent(new Event('input')); };
    const hour = secs > 0 ? Math.round(3600 / secs) : null;
    const forWho = gid ? K.chips(...K.radios('en-rent-for', [[e.player_id, 'YOU'], [gid, K.up(acct.guild_name || gid)]], owner, v => { owner = v; show(); })) : null;
    show();
    /* R10E: on the seller's own station with nowhere else to land: refused here, before anything is paid. */
    const refused = !lands.length && onSeller ? 'Cannot land on ' + seller + ', the seller\'s station (source_destination_match) · connect to another station first · nothing was paid' : null;
    return settled(ctx, { title: 'RENT FROM ' + ownerName(card) + ' · OFFER ' + card.id, verb: 'RENT', w: 380, ...(refused ? { refused } : {}),
      rows: [forWho ? ['FOR', forWho] : null, card.policy === 'guildMarket' ? ['WHO MAY RENT', 'CHOSEN'] : null, ['POWER · W', K.col(wf, K.L(K.up(ws(t.capacity_min) + '–' + ws(max)) + stepWords(per), 'hint'))], ['BLOCKS', K.col(bf, K.chips(K.chip('SHORTEST', false, () => setB(t.duration_min)), hour && hour >= t.duration_min && hour <= t.duration_max ? K.chip('1 H', false, () => setB(hour)) : null, K.chip('LONGEST', false, () => setB(t.duration_max))))],
        ['LANDS ON', lands.length ? K.col(sel, seller ? K.L(NOT_SELLERS.slice(3), 'hint') : null) : onSeller ? K.col(K.L('NOWHERE BUT ' + seller, 'destructive'), K.link('CONNECT TO ANOTHER STATION', '#energy/stations', 'primary')) : K.L('NOT CONNECTED', 'destructive')], ['', live], ['IF YOU END IT EARLY', 'BACK: UNUSED LESS ITS PENALTY'], ['SIGNS', 'YOU · TWICE (RENT, LAND IT)']].filter(Boolean),
      sign: async () => {
        if (!fit()) throw Error('Outside the offer\'s terms.');
        if (!land) throw Error(onSeller ? 'Cannot land on ' + seller + ', the seller\'s station (source_destination_match). Connect to another station first.' : 'No station to land it on.');
        if (land === seller) throw Error('Cannot land on ' + seller + ', the seller\'s station (source_destination_match). Pick another station.');
        const r = await S.rentEnergy({ player: e.player_id, substation: land, provider: card.id, capacity: watts * 1000, duration: dur, terms: { ...t }, ...(land !== joined ? { landing: land } : {}), ...(owner !== e.player_id ? { owner } : {}) }, ctx.alive);
        return { message: (r && r.note) || 'RENTED' + (r && r.agreement_id ? ' · ' + r.agreement_id : '') };
      } });
  }

  /* ── A rental (agreement) ── */
  function agreementPage(ctx, id) {
    const obj = ctx.obj;
    ctx.load(async () => {
      const e = await S.energy();
      const [ag, hist, g, m] = await Promise.all([S.energyAgreements(e.player_id, true), soft(S.rentalHistory(e.player_id)), soft(T_().read()), soft(S.energyMarket())]);
      return { e, ag, hist, g: g && !g.unread ? g : null, m };
    }, ({ e, ag, hist, g, m }) => {
      const inn = (ag.bought || []).find(a => a.id === id), a = inn || (ag.sold || []).find(x => x.id === id);
      obj.name('RENTAL ' + id);
      if (!a) {
        const old = hist.unread ? null : (hist.rentals || []).find(r => r.id === id);
        return [K.objHead({ art: markOf('transfers'), name: 'RENTAL ' + id, kind: 'RENTAL', line: [old ? K.B('ENDED', 'destructive') : K.L('AGREEMENT NOT FOUND', 'hint')] }),
          old ? K.sec('TERMS', kvw('OFFER', act(old.provider || '—', () => obj.open(old.provider))), K.kv('POWER', W(old.capacity)), K.kv('START BLOCK', blocks(old.start)), K.kv('END BLOCK', blocks(old.end))) : null, T_().foot(T_().chainRecord(id))];
      }
      const secs = e.block_secs || 0, len = a.end_block - a.start_block, used = len - a.blocks_remaining, done = len > 0 ? Math.max(0, Math.min(100, (used / len) * 100)) : 0;
      const ending = a.active && a.blocks_remaining * secs < 3600, from = inn ? a.counterparty : e.player_id, to = inn ? e.player_id : a.counterparty;
      const card = m && !m.unread ? (m.providers || []).find(p => p.id === a.provider_id) : null, t = (card && card.provider) || null;
      const alloc = g ? g.allocations.find(x => x.id === a.allocation_id) : null, land = alloc && alloc.destination ? g.by.get(alloc.destination) || { id: alloc.destination } : null;
      const n = land ? Number(land.connections) || 0 : 0, joined = e.substation && land && e.substation.id === land.id;
      const loss = land ? EnergyMath.gain({ capacity_mw: land.capacity_mw, load_mw: land.load_mw, connections: n, connection_max_mw: land.connection_max_mw }, -a.capacity) : null;
      const each = loss ? Math.max(0, loss.now - loss.after) : null;
      const person_ = (x, name) => (x === e.player_id ? K.L('YOU', 'accent') : who(x, name, 'accent'));
      const hd = K.objHead({ art: markOf('transfers'), name: 'RENTAL ' + id, kind: 'RENTAL', line: [K.L('FROM', 'hint'), person_(from), K.L('· OFFER', 'hint'), act(a.provider_id, () => obj.open(a.provider_id)), K.L('· TO', 'hint'), person_(to), agreementState(a, ag.height, secs)],
        right: K.col(K.L('LEFT', 'hint'), K.D(lasts(a.blocks_remaining, secs), ending ? 'warning' : null), K.L(blocks(a.blocks_remaining) + ' BLOCKS', 'hint')), doors: [door(id, a.counterparty)] });
      const paid = known(a.rate_amount) ? EnergyMath.cost(a.capacity, Math.max(0, len), a.rate_amount, a.rate_capacity) : null, inIt = known(a.rate_amount) ? EnergyMath.cost(a.capacity, Math.max(0, a.blocks_remaining), a.rate_amount, a.rate_capacity) : null;
      const terms = K.sec('TERMS', K.kv('POWER', W(a.capacity)), isAlpha(null, a.denom_label) ? K.kv('PER BLOCK', known(a.per_block) ? A(a.per_block, null, false) : '—') : K.kv('PER BLOCK', known(a.per_block) ? dec(a.per_block / 1e6) + ' ' + denomName(null, a.denom_label) : '—'),
        K.kv('PAID', paid != null ? coin(paid, null, a.denom_label) : '—'), K.kv('FOR', blocks(len) + ' BLOCKS'), K.kv('LEFT IN IT', inIt != null ? coin(inIt, null, a.denom_label, 'primary') : '—'),
        t ? K.kv('LONGEST', blocks(t.duration_max) + ' BLOCKS') : null);
      const lands = K.sec('LANDS ON', land ? kvw('STATION', act(K.up(window.ConsoleGrid.stationTitle(land) || land.id), () => obj.open(land.id))) : K.kv('STATION', alloc ? 'NOWHERE' : '—', alloc ? 'warning' : null), land ? K.kv('ON IT', K.num(n)) : null,
        a.allocation_id ? kvw('ITS ALLOCATION', act(a.allocation_id, () => obj.open(a.allocation_id))) : null, land ? K.kv('SHARED', '×0.9 ÷ ' + K.num(n)) : null,
        each != null && inn ? K.kv('AT ITS END · ' + (joined ? 'YOU' : 'EACH THERE'), '−' + ws(each), 'warning') : null, each != null && inn && joined && n > 1 ? K.kv('THE OTHER ' + K.num(n - 1), '−' + ws(each * (n - 1)), 'warning') : null,
        inn ? K.kv('YOUR HEADROOM', W(e.headroom_mw)) : null);
      const coll = K.sec('COLLATERAL', K.bar(100 - done, ending ? 'text-warning' : null), K.row(K.L('BLOCK ' + blocks(a.start_block), 'hint'), K.sp(), K.L(inIt != null ? '' : '—', 'hint'), K.L('END ' + blocks(a.end_block), 'hint')));
      const mineToChange = inn && a.owner === e.player_id;
      const T = {
        extend: () => extendTicket(ctx, a, e, t),
        power: () => rentalPowerTicket(ctx, a, e, t, { land, n, joined, owner: card ? ownerName(card) : null, stations: g ? [...g.by.values()] : null }),
        move: () => (g && alloc ? T_().gridTicket(ctx, g, (() => { let to_ = ''; return { title: 'MOVE WHERE ' + id + ' LANDS', verb: 'MOVE IT', act: 'connect', done: 'MOVED', args: () => (to_ ? { allocation: a.allocation_id, to: to_ } : null),
          rows: [['FROM', land ? K.up(window.ConsoleGrid.stationWords(land)) : 'NOWHERE'], ['POWER', W(a.capacity)]], extra: () => [['NEEDS FROM ' + nameWords(from), 'NOTHING · THE RENTAL’S RIGHT IS YOURS']],
          fields: run => [['TO', T_().stationSelect(g, '', [land && land.id].filter(Boolean), v => { to_ = v; run(true); }, 'Where it lands')]] }; })()) : Shell.ticket({ title: 'MOVE WHERE IT LANDS', rows: [], refused: 'Its allocation could not be read.' })),
        close: () => rentalCloseTicket(ctx, a, e, land, each, joined, n, () => obj.back()),
      };
      const acts = mineToChange ? K.objActs([{ label: 'EXTEND', act: T.extend }, { label: 'SET POWER', act: T.power }, { label: 'MOVE WHERE IT LANDS', act: T.move }, { label: 'CLOSE', act: T.close, tone: 'destructive' }]) : null;
      const auto = mineToChange ? ['extend', 'power', 'move', 'close'].find(w => obj.take(w)) : null;
      if (auto) setTimeout(() => { if (ctx.alive()) T[auto](); }, 0);
      return [hd, two(K.grid(G2, K.stack(terms, coll), lands)), T_().foot(acts, T_().chainRecord(id))];
    }, 'READING ' + id);
  }
  /* Every change is priced on the terms as the chain holds them now, read when it is asked for. */
  async function withTerms(ctx, id, then) {
    let terms;
    try { terms = await S.agreementTerms(id); } catch (err) { return Shell.ticket({ title: 'RENTAL ' + id, rows: [], refused: say(err) }); }
    if (!ctx.alive()) return false;
    return then(terms);
  }
  const told_ = (r, done) => ({ message: r && r.state === 'unconfirmed' ? 'UNCONFIRMED · ' + (r.reason || '') : done });
  /* EXTEND: power × blocks × rate, as far as the offer's longest term counts the whole rental (AgreementDurationIncrease). */
  function extendTicket(ctx, a, e, t) {
    return withTerms(ctx, a.id, terms => {
      const secs = e.block_secs || 0, len = a.end_block - a.start_block, most = t && known(t.duration_max) ? Math.max(0, Number(t.duration_max) - len) : null;
      let add = Math.max(1, most != null ? Math.min(most || 1, len > 0 ? len : 1000) : len > 0 ? len : 1000);
      const live = K.col(), have = isAlpha(terms.denom) && known(e.wallet_g) ? BigInt(Math.floor(e.wallet_g * 1e6)) : null;
      const show = () => {
        const cost = add > 0 ? EnergyMath.cost(terms.capacity, add, terms.rate, terms.rate_capacity) : null, over = most != null && add > most, short_ = cost != null && have != null && BigInt(cost) > have;
        K.put(live, K.kv('COSTS', cost != null ? coin(cost, terms.denom, null, short_ ? 'destructive' : 'primary') : '—'), have != null ? K.kv('YOU HAVE', A(have.toString(), short_ ? 'destructive' : null)) : null,
          most != null ? K.kv('UP TO', K.num(most) + ' MORE BLOCKS', over ? 'destructive' : null) : null, K.kv('ENDS', K.tight(K.L(lasts(a.blocks_remaining, secs)), K.L('→', 'hint'), K.L(lasts(a.blocks_remaining + Math.max(0, add), secs), 'primary'))));
      };
      const f = field('Blocks to add', add, v => { add = Math.round(v); show(); }, 1), setA = n => { f.field.value = n; f.field.dispatchEvent(new Event('input')); };
      const hour = secs > 0 ? Math.round(3600 / secs) : null;
      show();
      return settled(ctx, { title: 'EXTEND RENTAL ' + a.id, verb: 'EXTEND', w: 360, ...(terms.shut ? { refused: 'It cannot be extended: ' + terms.shut } : {}),
        rows: [['POWER', W(Number(terms.capacity))], ['PER KW · BLOCK', rateOf(terms.rate, terms.denom, terms.rate_capacity)], ['ADD · BLOCKS', K.col(f, K.chips(hour ? K.chip('+' + K.num(hour), false, () => setA(hour)) : null, K.chip('+1,000', false, () => setA(1000)), most ? K.chip('MAX', false, () => setA(most)) : null))], ['', live], ['PAID FROM', 'YOUR ACCOUNT']],
        sign: async () => {
          if (!(add > 0)) throw Error('Add at least one block.');
          if (most != null && add > most) throw Error('The offer\'s longest term allows ' + most + ' more blocks.');
          const end = (BigInt(terms.end_block) + BigInt(add)).toString();
          return told_(await S.extendAgreement(terms, end, ctx.alive), 'EXTENDED');
        } });
    });
  }
  /* SET POWER: the same collateral over another power, so the time left rescales (left × now ÷ new, AgreementCache
     rescaledDuration) and nothing is paid. MORE (AgreementCapacityIncrease) is allowed when the new power is inside the
     offer's range, the rescaled time left is inside its terms, and the offer's station has the extra free; LESS
     (AgreementCapacityDecrease) on the same range and terms. Either way it re-bases on this block. */
  function rentalPowerTicket(ctx, a, e, t, at) {
    return withTerms(ctx, a.id, terms => {
      const secs = e.block_secs || 0, now = Number(terms.capacity), left = Number(a.blocks_remaining) || 0, whose = at.owner ? at.owner + '’S' : 'ITS';
      const free = t ? stationLeft(t, at.stations) : null;
      /* The most it takes now: inside the range, within the station's free power, and lasting no shorter than its shortest term. */
      const most = t ? Math.floor(Math.min(Number(t.capacity_max), free != null ? now + free : Infinity, Number(t.duration_min) > 0 ? (left * now) / Number(t.duration_min) : Infinity) / EnergyMath.stepW(terms.rate_capacity)) * EnergyMath.stepW(terms.rate_capacity) : null;
      let watts = Math.round(now / 1000);
      const live = K.col(), inIt = known(terms.rate) ? EnergyMath.cost(now, left, terms.rate, terms.rate_capacity) : null;
      const judge = () => {
        const mw = watts * 1000, rest = mw > 0 ? Math.floor((left * now) / mw) : 0;
        const why = !(mw > 0) || mw === now ? 'Set another power.'
          : terms.shut ? 'Its power cannot be changed: ' + terms.shut + '.'
          : !EnergyMath.fitsStep(mw, terms.rate_capacity) ? 'It is sold in steps of ' + ws(EnergyMath.stepW(terms.rate_capacity)) + '.'
          : t && (mw < t.capacity_min || mw > t.capacity_max) ? 'The offer allows ' + ws(t.capacity_min) + '–' + ws(t.capacity_max) + '.'
            : t && rest < t.duration_min ? 'It would last ' + blocks(rest) + ' blocks, under ' + whose + ' shortest (' + blocks(t.duration_min) + ' blocks). Extend first.'
              : t && rest > t.duration_max ? 'It would last ' + blocks(rest) + ' blocks, over ' + whose + ' longest (' + blocks(t.duration_max) + ' blocks).'
                : mw > now && free != null && mw - now > free ? 'Its station has ' + ws(free) + ' free.' : null;
        return { mw, rest, why };
      };
      const show = () => {
        const j = judge(), more = j.mw > now, g = at.land ? EnergyMath.gain({ capacity_mw: at.land.capacity_mw, load_mw: at.land.load_mw, connections: at.n, connection_max_mw: at.land.connection_max_mw }, j.mw - now) : null;
        const sign_ = x => (x < 0 ? '−' : '+') + ws(Math.abs(x));
        K.put(live, K.kv('POWER', arrow(W(now), W(j.mw, 'primary'))), K.kv('LASTS', arrow(blocks(left), K.L(blocks(j.rest) + ' BLOCKS', j.why && t && j.rest < t.duration_min ? 'destructive' : more ? 'warning' : 'primary'))),
          t ? K.kv(whose + ' SHORTEST', blocks(t.duration_min) + ' BLOCKS · ' + (j.rest >= t.duration_min ? blocks(j.rest) + ' CLEARS IT' : 'UNDER IT'), j.rest >= t.duration_min ? null : 'destructive') : null,
          K.kv('ENDS', arrow(lasts(left, secs), lasts(j.rest, secs))), known(terms.rate) && j.mw > 0 ? K.kv('PER BLOCK', arrow(coin(EnergyMath.cost(now, 1, terms.rate, terms.rate_capacity), terms.denom), coin(EnergyMath.cost(j.mw, 1, terms.rate, terms.rate_capacity), terms.denom))) : null,
          K.kv('COSTS', 'NOTHING · SAME ' + (inIt != null ? coin(inIt, terms.denom).textContent + ' ' : '') + 'COLLATERAL'),
          more && most != null ? K.kv('MOST IT TAKES NOW', most > now ? ws(most) + ' · THEN ' + blocks(Math.floor((left * now) / most)) + ' BLOCKS' : 'NO MORE · EXTEND FIRST', most > now ? null : 'warning') : null,
          more && free != null ? K.kv('ITS STATION', ws(free) + ' FREE · NEEDS ' + ws(j.mw - now), j.mw - now > free ? 'destructive' : null) : null,
          t ? K.kv('THE OFFER ALLOWS', K.up(ws(t.capacity_min) + '–' + ws(t.capacity_max) + ' · ' + blocks(t.duration_min) + '–' + blocks(t.duration_max) + ' BLOCKS')) : null,
          g ? K.kv(at.joined ? 'YOUR SHARE' : 'EACH THERE', arrow(W(g.now), W(g.after, more ? 'primary' : 'warning'))) : null,
          g && g.gain && at.joined && at.n > 1 ? K.kv('THE OTHER ' + K.num(at.n - 1), sign_(g.gain * (at.n - 1)), more ? 'primary' : 'warning') : null,
          K.kv('SIGNS', 'YOU · ONCE (' + (more ? 'MORE' : 'LESS') + ' POWER)'), j.why && j.mw !== now ? K.alert(K.up(j.why)) : null);
      };
      const f = field('Power in watts', watts, v => { watts = Math.round(v); show(); }, 1), setW = n => { f.field.value = n; f.field.dispatchEvent(new Event('input')); };
      const lessW = Math.max(EnergyMath.least(t ? t.capacity_min : 0, terms.rate_capacity), EnergyMath.most(now / 2, terms.rate_capacity)) / 1000;
      /* R4 #31: MORE and LESS are one pair of SUI radios on every state; the side that cannot be had is a shut radio that
         says why (MORE · EXTEND FIRST), never a different kind of control. The pair follows the figure typed. */
      const canMore = most != null && most > now, canLess = lessW * 1000 < now;
      const pair = K.radios('en-moreless', [['more', canMore ? 'MORE · ' + ws(most) : 'MORE · EXTEND FIRST'], ['less', canLess ? 'LESS · ' + ws(lessW * 1000) : 'LESS · AT ITS LEAST']], null, v => setW(v === 'more' ? most / 1000 : lessW));
      pair.forEach((r, i) => { const inp = r.querySelector('input'); if (!(i ? canLess : canMore)) { inp.disabled = true; inp.setAttribute('aria-disabled', 'true'); } });
      const side = () => { const mw = watts * 1000; pair[0].querySelector('input').checked = mw > now; pair[1].querySelector('input').checked = mw < now; };
      f.field.addEventListener('input', side); f.field.addEventListener('change', side);
      const chips = K.add(K.el('div', 'ln sx-wrap en-moreless'), pair);
      show();
      return settled(ctx, { title: 'SET POWER · RENTAL ' + a.id, verb: 'SET POWER', w: 400, rows: [['POWER · W', K.col(f, chips)], ['', live]],
        sign: async () => { const j = judge(); if (j.why) throw Error(j.why); return told_(await S.changeAgreement(terms, 'capacity', String(j.mw), ctx.alive), j.mw > now ? 'GROWN' : 'SHRUNK'); } });
    });
  }
  /* CLOSE: what comes back (the unused collateral less the renter's penalty) and the power it takes from everyone there (AgreementClose). */
  async function rentalCloseTicket(ctx, a, e, land, each, joined, n, after) {
    const rec = await soft(providerRecord(a.provider_id));
    if (!ctx.alive()) return false;
    return withTerms(ctx, a.id, async terms => {
      const unused = BigInt(EnergyMath.cost(terms.capacity, a.blocks_remaining, terms.rate, terms.rate_capacity)), pen = rec && !rec.unread ? (rec.closing ? 0 : frac(rec.consumerCancellationPenalty)) : null;
      const cut = pen == null ? null : penaltyOf(unused, pen), back = cut == null ? null : unused - cut, secs = e.block_secs || 0;
      const ok = await Shell.ticket({ title: 'CLOSE RENTAL ' + a.id, verb: 'CLOSE IT', tone: 'destructive', w: 380,
        rows: [['UNUSED', K.tight(coin(unused.toString(), terms.denom), K.L('· ' + blocks(a.blocks_remaining) + ' BLOCKS', 'hint'))], ['RENTER PENALTY', pen == null ? '—' : K.tight(K.L((pen * 100).toFixed(1).replace(/\.0$/, '') + '% ·', 'hint'), coin('-' + cut.toString(), terms.denom, null, 'warning'))],
          ['BACK TO YOU', back == null ? '—' : coin(back.toString(), terms.denom, null, 'primary')], land ? [K.up(window.ConsoleGrid.stationTitle(land) || land.id) + ' LOSES', ws(Number(terms.capacity)) + ' THIS BLOCK', 'warning'] : null,
          each != null ? [joined ? 'YOU' : 'EACH THERE', '−' + ws(each), 'warning'] : null, each != null && joined && n > 1 ? ['THE OTHER ' + K.num(n - 1), '−' + ws(each * (n - 1)), 'warning'] : null, ['TIME LEFT UNUSED', lasts(a.blocks_remaining, secs)]].filter(Boolean),
        sign: async () => told_(await S.changeAgreement(terms, 'close', null, ctx.alive), 'CLOSED') });
      if (ok && ctx.alive()) after();
      return ok;
    });
  }

  /* X3: the guilds a reactor is the primary reactor of (mcp_infusions `primary_of`, from the guild records). */
  const primaryOf = r => (r && Array.isArray(r.primary_of) ? r.primary_of.filter(g => /^0-\d{1,9}$/.test(String(g || ''))) : []);

  /* ── A reactor ── */
  function reactorPage(ctx, id) {
    const obj = ctx.obj;
    ctx.load(async () => {
      const [d, e, recs] = await Promise.all([S.infusions(), soft(S.energy()), soft(S.objectRecords([id]))]);
      const rec = recs && !recs.unread ? ((recs.records || []).find(x => x && x.id === id) || {}).record || null : null;
      return { d, e: e && !e.unread ? e : {}, ga: (rec && (rec.gridAttributes || rec.grid_attributes)) || null };
    }, ({ d, e, ga }) => {
      const M = RM(), r = (d.reactors || []).find(x => x.id === id);
      const mine = (d.infusions || []).filter(h => h.destination_id === id && h.player_id === d.player_id), held = mine.find(h => h.reversible && Number(h.fuel_ualpha) - (Number(h.defusing_ualpha) || 0) > 0) || null;
      const back = (d.pending || []).filter(p => p.reactor_id === id && p.player_id === d.player_id);
      const name = r && r.moniker ? K.up(r.moniker) : id;
      obj.name(name);
      if (!r && !mine.length) return [K.objHead({ art: markOf('refine'), name, kind: 'REACTOR', line: [K.L(id, 'hint'), K.L('NOT ONE OF THE REACTORS READ', 'hint')] }), T_().foot(T_().chainRecord(id))];
      const bonded = r && r.status === 'BOND_STATUS_BONDED', jailed = !!(r && r.jailed), dark = r && !jailed && !bonded;
      const state = jailed ? ['JAILED', 'destructive'] : dark ? ['OUT OF SET · UNJAILED', 'warning'] : ['ACTIVE', 'default'];
      /* AE: its share of the pool against the stake cap, and the room left for new Alpha and for Alpha moved in. */
      const st = r && r.stake ? r.stake : null, roomNew = M.room(r), roomMoved = M.room(r, true), atCap = roomNew != null && roomNew < 1e6;
      const gives = mine.reduce((n, h) => n + (h.dead || h.ratio === 0 ? 0 : Number(h.capacity_mw) || 0), 0), fuel = mine.reduce((n, h) => n + (Number(h.fuel_ualpha) || 0), 0), cut = mine.reduce((n, h) => n + (Number(h.commission_mw) || 0), 0);
      const prim = primaryOf(r), ofItsGuild = !!(r && r.guild_id && prim.includes(r.guild_id));
      const hd = K.objHead({ art: markOf('refine'), name, kind: 'REACTOR', line: [K.L(id, 'hint'), r && r.guild_id ? [K.L('·', 'hint'), window.ConsoleGrid.guild({ id: r.guild_id, name: null })] : null, r && r.is_our_guild ? K.L('· YOUR GUILD', 'hint') : null, ofItsGuild ? K.L('· PRIMARY OF ITS GUILD', 'hint') : null, K.B(state[0], state[1]), atCap ? K.B('AT ITS CAP', 'destructive') : null],
        right: K.col(K.L('GIVES YOU', 'hint'), K.D(jailed || dark ? ws(0) : ws(gives))) });
      /* B2: the ratio is power per Alpha (the chain: fuel × ratio, in milliwatts per ualpha): yours where you hold some,
         else what a first infusion gets (1 into a reactor in the set, 0 into one out of it). */
      const ratio = mine.find(h => known(h.ratio)) ? Number(mine.find(h => known(h.ratio)).ratio) : r ? (jailed || dark ? 0 : 1) : null;
      const s0 = M.spread(d, []);
      const yours = K.sec('YOURS IN IT', K.kv('INFUSED', A(fuel, null, false)), ratio != null ? K.kv('RATIO', K.tight(W(ratio * 1e6, ratio ? null : 'warning'), K.L('AN ALPHA', 'hint'))) : null, K.kv('COMMISSION', r ? pct(r.commission) + (cut ? ' · ' + ws(cut) : '') : '—'),
        /* R4 #33: the bonus is its figure alone; how many reactors make it is its own row. R4 #35: dark or jailed it gives
           you nothing now, said as 0, and what comes back on a restart is a quiet row of its own. */
        s0 ? K.kv('SPREAD BONUS', sign1(s0.pct)) : null, s0 ? K.kv('YOUR REACTORS', K.num(s0.reactors), 'hint') : null,
        jailed || dark ? K.kv('TO YOU', W(0, 'warning')) : K.kv('TO YOU', W(gives, 'primary')), (jailed || dark) && gives > 0 ? K.kv('ON RESTART', W(gives, 'hint'), 'hint') : null,
        K.kv('TAKE BACK', known(d.unbonding_secs) && d.unbonding_secs > 0 ? K.span(d.unbonding_secs) + ' WAIT' : '—'), jailed || dark ? K.kv('YOURS', 'SAFE · IDLE', 'warning') : null);
      const per = r && M.producing(r) ? 1 - (Number(r.commission) || 0) : 0, gave = back.reduce((n, p) => n + (Number(p.amount_ualpha) || 0), 0) * per;
      const coming = back.length ? flush(K.sec('COMING BACK · ' + back.length, K.table([['ALPHA', 30], ['BACK IN', 30], ['', 40]], back.map(p => [A(p.amount_ualpha, null, false), K.L(K.span(p.eta_secs), 'warning'),
        jailed ? K.L('REFUSED WHILE JAILED', 'hint') : K.link('KEEP IT IN', () => keepInTicket(ctx, d, r, p))]), { label: 'Alpha coming back' }), per ? K.row(K.L('POWER IT GAVE', 'hint'), K.sp(), W(gave)) : null)) : null;
      /* ALL INFUSED is the reactor's bonded Alpha (its stake share), else its chain record's fuel; unread, absent. */
      const allFuel = st && known(st.tokens_ualpha) ? Number(st.tokens_ualpha) : ga && known(ga.fuel) ? Number(ga.fuel) : e.reactor && e.reactor.id === id && known(e.reactor.fuel_ualpha) ? Number(e.reactor.fuel_ualpha) : null;
      /* X3: PRIMARY OF — every guild that names this reactor its primary, by name (absent when none does). */
      const primRow = prim.length ? (() => { const row = K.kv('PRIMARY OF', K.tight(...prim.slice(0, 2).map(g => window.ConsoleGrid.guild({ id: g })), prim.length > 2 ? K.L('+' + (prim.length - 2), 'hint') : null)); row.dataset.primary = prim.join(','); return row; })() : null;
      const capPct = st && known(st.cap_bps) && Number(st.cap_bps) > 0 ? Number(st.cap_bps) / 10000 : null;
      const share = st && known(st.share) ? Number(st.share) : null;
      /* R4 #33: its share of all and its cap are two rows, each one figure, so neither runs past the card. */
      const capOn = capPct != null && st.cap_active;
      const shareRow = share != null ? K.kv('OF ALL ALPHA', (share * 100).toFixed(2) + '%', capOn ? (atCap ? 'destructive' : share >= capPct - 0.005 ? 'warning' : null) : null) : null;
      const capRow = share != null && capOn ? K.kv('ITS CAP', (capPct * 100).toFixed(0) + '%') : null;
      const it = r ? K.sec('THE REACTOR', allFuel != null ? K.kv('ALL INFUSED', A(allFuel, null, false)) : null, shareRow, capRow,
        roomNew != null ? K.kv('ROOM · NEW ALPHA', atCap ? '0 · AT ITS CAP' : wholeA(roomNew), atCap ? 'destructive' : null) : null,
        roomMoved != null ? K.kv('ROOM · MOVED IN', roomMoved < 1e6 ? '0' : wholeA(roomMoved), roomMoved < 1e6 ? 'destructive' : null) : null,
        primRow, dark ? K.kv('RESTART', 'ANYONE') : null) : null;
      const others = (d.reactors || []).filter(x => x.id !== id);
      const T = {
        infuse: () => reactorTicket(ctx, d, r, 'infuse', null),
        defuse: () => reactorTicket(ctx, d, r, 'defuse', held),
        move: () => reactorTicket(ctx, d, r, 'migrate', held),
        keep: () => keepInTicket(ctx, d, r, back[0]),
        restart: () => settled(ctx, { title: 'RESTART ' + name, verb: 'RESTART', w: 340, rows: [['STATE', 'UNJAILED · OUT OF THE SET', 'warning'], ['AFTER', 'BACK IN THE ACTIVE SET', 'primary'], ['POWER TO YOU', K.tight(W(0), K.L('→', 'hint'), W(gives, 'primary'))], ['WHO MAY SIGN', 'ANYONE'], ['COSTS', 'THE FEE ONLY']],
          sign: async () => { await S.restartReactor({ operator: d.player_id, reactor: id, validator: r.validator }); return { message: 'RESTART SENT' }; } }),
      };
      const keepAct = back.length ? { label: 'KEEP ' + K.num(Math.floor(back[0].amount_ualpha / 1e6)) + ' IN', act: T.keep, shut: jailed ? 'REFUSED WHILE JAILED' : null } : null;
      /* At its cap nothing more goes in: INFUSE is shut and moving part out leads. */
      const acts = K.objActs(atCap
        ? [r ? { label: 'INFUSE', act: T.infuse, shut: 'AT ITS CAP' } : null, held && others.length ? { label: 'MOVE PART OUT', act: T.move, tone: 'primary' } : null, held ? { label: 'DEFUSE', act: T.defuse } : null, keepAct]
        : [dark ? { label: 'RESTART', act: T.restart } : null, r ? { label: 'INFUSE', act: T.infuse } : null, held ? { label: 'DEFUSE', act: T.defuse } : null, held && others.length ? { label: 'MOVE', act: T.move } : null, keepAct]);
      const auto = ['infuse', 'defuse', 'move', 'keep', 'restart'].find(w => obj.take(w));
      if (auto && (auto !== 'defuse' && auto !== 'move' || held) && (auto !== 'keep' || (back.length && !jailed)) && (auto !== 'infuse' || !atCap)) setTimeout(() => { if (ctx.alive()) T[auto](); }, 0);
      const chart = T_().history('ITS POWER · 30 D', id, { span: '30 D', windowS: 30 * 86400, points: 60, label: 'Power of reactor ' + id + ' over 30 days' });
      return [hd, two(K.grid(G2, K.stack(yours, coming), K.stack(it, chart))), T_().foot(acts, T_().chainRecord(id))];
    }, 'READING ' + id);
  }
  /* INFUSE, DEFUSE, MOVE in place: the backend's estimate follows the amount (ReactorInfuse, ReactorDefuse,
     ReactorBeginMigration). Each says the spread bonus now → after and the room under the cap where Alpha goes in. */
  function reactorTicket(ctx, d, r, op, held) {
    const M = RM(), me = (d.candidates || []).find(c => c.player_id === d.player_id), keep = d.auto_infuse && known(d.auto_infuse.keep_grams) ? d.auto_infuse.keep_grams : 0;
    const all = op === 'infuse' ? 0 : Math.floor((Number(held.fuel_ualpha) - (Number(held.defusing_ualpha) || 0)) / 1e6);
    const capNew = M.room(r), most = op === 'infuse' ? Math.max(0, Math.min(me ? Math.floor(me.alpha_ualpha / 1e6) - keep : 0, capNew != null ? Math.floor(capNew / 1e6) : Infinity)) : all;
    let amount = op === 'infuse' ? most : op === 'migrate' ? Math.floor(all / 2) || all : all, p = null, turn = 0, timer = null;
    /* What leaves the source per ualpha moved is what the position credits now (its own power over its fuel).
       Where a move can go: what it adds there (the bonus with it) and the room for Alpha moved in; at its cap, jailed or
       out of the set it is said so. Best first; the one picked always shows. */
    const lostPer = held && Number(held.fuel_ualpha) > 0 && !(held.dead || held.ratio === 0) ? (Number(held.capacity_mw) || 0) / Number(held.fuel_ualpha) : 0;
    const dests = () => M.choice(d, Math.round(amount * 1e6), { moved: true, from: r, fromMw: Math.round(amount * 1e6) * lostPer });
    const order = { ok: 0, over: 1, cap: 2, out: 3, jailed: 4 };
    const ranked = () => dests().sort((a, b) => order[a.state] - order[b.state] || (Number(b.adds_mw) || 0) - (Number(a.adds_mw) || 0));
    let target = op === 'migrate' ? ((M.best(dests()) || ranked()[0] || {}).r || {}).id || null : null;
    const live = K.col(), status = K.col();
    const plan = () => ({ op, operator: d.player_id, holder: held ? held.player_id : d.player_id, address: held ? held.address : d.address, reactor: r.id, target, amount: Math.round(amount * 1e6) });
    const nm = x => (x.moniker ? K.up(x.moniker) + ' ' : 'REACTOR ') + x.id;
    const g = topGen(d), now = reactorsNow(d);
    function run(now_) {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        const mine = ++turn; p = null;
        relabel();
        if (!(amount > 0) || (op === 'migrate' && !target)) { K.put(live); return K.put(status); }
        K.put(status, K.loading('CHECKING'));
        let x;
        try { x = await S.previewInfusion(plan()); } catch (e) { if (mine === turn) { K.put(live); K.put(status, K.failed(e)); } return; }
        if (mine !== turn) return;
        p = x && x.ok === true ? x : null;
        const f = (x && x.facts) || {}, u = Math.round(amount * 1e6), sb = f.spread_before, sa = f.spread_after;
        const spreadRow = sb || sa ? K.kv('SPREAD BONUS', arrow(sign1(sb && sb.pct), spreadOf(sa), sa && sb && sa.pct > sb.pct ? 'primary' : null)) : null;
        if (op === 'infuse') {
          const room = known(f.stake_cap_headroom_ualpha) ? Number(f.stake_cap_headroom_ualpha) : null, alt = M.best(M.choice(d, u), r.id);
          K.put(live, K.kv('ALPHA', arrow(A(f.balance_ualpha), A(f.balance_after_ualpha, 'primary'))), K.kv('POWER TO YOU', K.tight(K.L('+', 'hint'), W(f.net_mw, 'primary'))),
            K.kv('COMMISSION · ' + pct(f.commission), K.tight(W(f.commission_mw), K.L('TO IT', 'hint'))), spreadRow,
            room != null ? K.kv('ROOM UNDER ITS CAP', arrow(wholeA(room), roomAfter(room, u))) : null,
            alt && known(alt.adds_mw) && alt.adds_mw > (Number(f.net_mw) || 0) ? K.kv(nm(alt.r) + ' INSTEAD', K.L('+' + ws(alt.adds_mw) + ' · ' + sign1(alt.pct), 'primary')) : null,
            K.kv('COMES BACK', known(d.unbonding_secs) ? K.span(d.unbonding_secs) + ' AFTER YOU ASK' : '—'),
            g && known(f.capacity_mw) ? K.kv('ONE STRUCT HOLDS', arrow(shareOf(g.capacity_mw, f.capacity_mw), shareOf(g.capacity_mw, f.capacity_after_mw), 'primary')) : null, K.kv('SIGNS', 'YOU · ONCE'));
        } else if (op === 'defuse') {
          K.put(live, K.kv('POWER', arrow(W(f.capacity_mw), W(f.capacity_after_mw, 'warning'))), spreadRow, K.kv('HEADROOM', arrow(known(f.capacity_mw) && known(f.load_mw) ? W(f.capacity_mw - f.load_mw) : '—', K.L(ws(f.headroom_after_mw), f.headroom_after_mw < 0 ? 'destructive' : 'warning'))),
            K.kv('BACK IN', known(f.cooldown_secs) ? K.span(f.cooldown_secs) : '—'), K.kv('WHILE IT WAITS', 'GIVES NOTHING'), K.kv('CHANGE YOUR MIND', 'KEEP IT IN, ANY TIME BEFORE'), K.kv('SIGNS', 'YOU · ONCE'));
        } else {
          /* The power after is the backend's: what leaves here, what lands there, and the bonus moved with it. All of it,
             where only part is moving, is priced on the same rule from your portfolio. */
          const to = (d.reactors || []).find(x => x.id === target) || { id: target }, room = known(f.stake_cap_headroom_ualpha) ? Number(f.stake_cap_headroom_ualpha) : null;
          const net = Number(f.net_mw) || 0, allU = all * 1e6;
          let whole_ = null;
          if (amount < all && M.producing(to)) {
            const lostAll = Math.floor(allU * lostPer), gainAll = Math.floor(allU * (1 - (Number(to.commission) || 0))), s0 = M.spread(d, []), s1 = M.spread(d, [[r.id, -lostAll], [to.id, gainAll]]);
            if (s0 && s1) whole_ = K.L(ws(now - lostAll + gainAll + s1.bonus_mw - s0.bonus_mw) + ' · ' + spreadOf(s1), 'hint');
          }
          K.put(live, K.kv('MOVES', K.tight(A(u, 'primary'), K.L(amount === all ? '· ALL' : amount === Math.floor(all / 2) ? '· HALF' : '', 'hint'))), K.kv('TO', nm(to), 'primary'), K.kv('WAIT', 'NONE · IT KEEPS GIVING'),
            K.kv('YOUR REACTORS', arrow(W(now), W(now + net, net < 0 ? 'warning' : 'primary'))), spreadRow, K.kv('USABLE', arrow(W(f.capacity_mw), W(f.capacity_after_mw, net < 0 ? 'warning' : 'primary'))),
            room != null ? K.kv('ROOM IN ' + (to.moniker ? K.up(to.moniker) : to.id), arrow(wholeA(room), roomAfter(room, u))) : null, whole_ ? K.kv('ALL OF IT INSTEAD', whole_) : null,
            K.kv('MOVE IT AGAIN', known(f.cooldown_secs) ? 'NOT FROM ' + (to.moniker ? K.up(to.moniker) : to.id) + ' FOR ' + K.span(f.cooldown_secs) : '—'), K.kv('SIGNS', 'YOU · ONCE'));
        }
        K.put(status, x && x.ok !== true ? K.alert(K.up(x.refusal || 'REFUSED')) : null, ...((x && x.warnings) || []).map(w => K.alert(K.up(w), 'warning')));
      }, now_ ? 0 : 220);
    }
    const f = field('Alpha', amount, v => { amount = Math.round(v); run(); }, 0, op === 'infuse' ? undefined : all);
    const setA = n => { f.field.value = n; f.field.dispatchEvent(new Event('input')); };
    /* The destinations: one radio each, its words following the amount. */
    const list = op === 'migrate' ? ranked().slice(0, 8) : [];
    if (op === 'migrate' && target && !list.some(x => x.r.id === target)) list.push(dests().find(x => x.r.id === target));
    const movePicks = op === 'migrate' ? K.radios('en-move-to', list.map(x => [x.r.id, nm(x.r) + ' · ' + choiceWords(x)]), target, v => { target = v; run(true); }) : null;
    /* R4 #34: a reactor at its cap refuses Alpha moved in (its room for moved Alpha is spent): its radio is shut, so its
       label takes SUI's disabled colour, its reason beside its name. Jailed or out of the set it still takes the move and
       gives nothing: open, its reason said. */
    const shut_ = (i, x) => { const inp = movePicks && movePicks[i] && movePicks[i].querySelector('input'); if (!inp) return; const no = x.state === 'cap' && x.r.id !== target; inp.disabled = no; if (no) inp.setAttribute('aria-disabled', 'true'); else inp.removeAttribute('aria-disabled'); };
    function relabel() {
      if (!movePicks) return;
      const by = new Map(dests().map(x => [x.r.id, x]));
      list.forEach((x, i) => { const y = by.get(x.r.id), lab = movePicks[i] && movePicks[i].querySelector('label'); if (y && lab) lab.textContent = nm(y.r) + ' · ' + choiceWords(y); if (y) shut_(i, y); });
    }
    if (movePicks) list.forEach((x, i) => shut_(i, x));
    const c = M.commission(d);
    const toRow = movePicks ? K.col(...movePicks) : null;
    run(true);
    const title = { infuse: 'INFUSE ', defuse: 'DEFUSE FROM ', migrate: 'MOVE FROM ' }[op] + 'REACTOR ' + rshort(r);
    const chips = op === 'infuse' ? K.chips(K.chip('MAX ' + K.num(most), false, () => setA(most)), K.chip('HALF', false, () => setA(Math.floor(most / 2))))
      : op === 'migrate' ? K.chips(K.chip('HALF · ' + K.num(Math.floor(all / 2)), false, () => setA(Math.floor(all / 2))), K.chip('ALL · ' + K.num(all), false, () => setA(all)))
        : K.chips(K.chip('ALL OF IT', false, () => setA(all)), K.chip('HALF', false, () => setA(Math.floor(all / 2))));
    return settled(ctx, { title, verb: { infuse: 'INFUSE', defuse: 'DEFUSE', migrate: 'MOVE IT' }[op], tone: op === 'defuse' ? 'destructive' : null, w: op === 'migrate' ? 440 : 400,
      rows: [[op === 'migrate' ? 'HOW MUCH' : op === 'defuse' ? 'TAKE BACK' : 'ALPHA', K.col(f, chips)],
        op === 'migrate' ? ['WHICH REACTOR' + (c != null ? ' · ALL ' + pct(c) : ''), toRow] : null, ['', live], ['', status]].filter(Boolean),
      sign: async () => {
        if (!p) throw Error('Nothing to sign yet.');
        const res = await S.changeInfusion({ ...plan(), preview: p });
        return { message: { infuse: 'INFUSED', defuse: 'DEFUSE SENT', migrate: 'MOVE SENT' }[op] + (res && res.tx && res.tx !== '(pending)' ? '' : ' · PENDING') };
      } });
  }
  /* KEEP IT IN: a defusion under way goes back in at once (ReactorCancelDefusion). The chain refuses it while the reactor
     is jailed and when it would put the reactor over its stake cap: the backend's preview says which, before anything is
     asked. Refused, it says where the Alpha lands instead and what it adds in the reactor that takes it best. */
  async function keepInTicket(ctx, d, r, p) {
    const M = RM(), a = Math.floor(p.amount_ualpha / 1e6), name = r ? rshort(r) : p.reactor_id;
    const title = 'KEEP ' + K.num(a) + ' IN · REACTOR ' + name, coming = ['COMING BACK', K.tight(A(p.amount_ualpha), K.L('· IN ' + K.span(p.eta_secs), 'hint'))];
    let x;
    try { x = await S.previewInfusion({ op: 'cancel', address: p.address, reactor: p.reactor_id, target: null, amount: p.amount_ualpha }); } catch (e) { return Shell.ticket({ title, rows: [coming], refused: say(e) }); }
    if (!ctx.alive()) return false;
    const f = (x && x.facts) || {}, room = known(f.stake_cap_headroom_ualpha) ? Number(f.stake_cap_headroom_ualpha) : null, jailed = f.jailed === true || !!(r && r.jailed);
    const jailRow = ['REACTOR', jailed ? 'JAILED' : 'NOT JAILED', jailed ? 'destructive' : 'primary'];
    if (!x || x.ok !== true) {
      const alt = M.best(M.choice(d, p.amount_ualpha), p.reactor_id), over = known(f.over_cap_ualpha) ? Number(f.over_cap_ualpha) : null;
      return Shell.ticket({ title, verb: 'KEEP IT IN', w: 420, refused: (x && x.refusal) || 'Refused',
        rows: [coming, room != null ? ['ROOM UNDER ITS CAP', room < 1e6 ? '0' : wholeA(room), 'destructive'] : null, over != null ? ['KEEP ' + K.num(a) + ' IN', 'REFUSED · OVER BY ' + A(Math.ceil(over / 1e6) * 1e6).textContent, 'destructive'] : null, jailRow,
          ['IN ' + K.span(p.eta_secs), 'IT LANDS IN YOUR VAULT'], alt && known(alt.adds_mw) ? ['THEN INTO ' + rshort(alt.r), K.L('+' + ws(alt.adds_mw) + ' · ' + sign1(alt.pct), 'primary')] : null, ['SIGNS', 'NOTHING', 'hint']].filter(Boolean) });
    }
    const sb = f.spread_before, sa = f.spread_after;
    return settled(ctx, { title, verb: 'KEEP IT IN', w: 400, note: (x.warnings || []).join(' ') || null,
      rows: [coming, ['STOPS COMING BACK', A(p.amount_ualpha), 'primary'], known(f.net_mw) ? ['POWER', K.tight(K.L('+', 'hint'), W(f.net_mw, 'primary'), K.L('THIS BLOCK', 'hint'))] : null,
        sb || sa ? ['SPREAD BONUS', arrow(sign1(sb && sb.pct), sign1(sa && sa.pct))] : null, room != null ? ['ROOM UNDER ITS CAP', arrow(wholeA(room), roomAfter(room, p.amount_ualpha))] : null,
        jailRow, ['REFUSED', 'WHILE JAILED · OR OVER ITS CAP', 'hint'], ['SIGNS', 'YOU · ONCE']].filter(Boolean),
      sign: async () => { await S.cancelDefusion({ operator: d.player_id, row: p, amount: p.amount_ualpha }); return { message: 'KEPT IN' }; } });
  }
  /* ── A station's SELLS tab: the offer on it, every rental out, earnings, what it can still sell ── */
  function sellsTab(ctx, s, g, e, me, may) {
    const slot = holder(), obj = ctx.obj, secs = e.block_secs || 0;
    ctx.loadInto(slot)(async () => {
      const [pv, m, ag] = await Promise.all([soft(S.energyProviders()), soft(S.energyMarket()), me ? soft(S.energyAgreements(me)) : null]);
      return { pv, m, ag };
    }, ({ pv, m, ag }) => {
      const own = pv && !pv.unread ? (pv.providers || []).filter(p => p.substation_id === s.id) : [];
      const all = m && !m.unread ? (m.providers || []).filter(p => (p.provider || {}).substation_id === s.id) : [];
      const ids = [...new Set([...own.map(p => p.id), ...all.map(p => p.id)])];
      const offerLine = id => {
        const o = own.find(p => p.id === id), c = all.find(p => p.id === id), t = (c && c.provider) || o || {}, r = o ? o.rate || {} : { amount: t.rate_amount, denom: t.rate_denom };
        const st = o ? offerState(o, [s]) : ACCESS[c && c.policy] || ['UNREAD', 'default'];
        return K.row(act('OFFER ' + id, () => obj.open(id)), K.B(st[0], st[1]), rateOf(r.amount, r.denom, o ? o.rate_capacity : t.rate_capacity, t.denom_label, t.denom_display), K.L('PER KW · BLOCK', 'hint'), K.L('EACH ' + K.up(ws(t.capacity_min) + '–' + ws(t.capacity_max)), 'hint'), K.sp(), o ? null : who((c.owner || {}).id, (c.owner || {}).name, 'accent'));
      };
      const out = ag && !ag.unread ? (ag.sold || []).filter(a => ids.includes(a.provider_id)) : [];
      const rentals = flush(K.sec('RENTALS OUT · ' + out.length, out.length ? K.table([['RENTER', 32], ['ID', 18], ['POWER', 16], ['LEFT', 16], ['STATE', 18]], out.map(a => [who(a.counterparty), act(a.id, () => obj.open(a.id)), W(a.capacity), lasts(a.blocks_remaining, secs), agreementState(a, ag.height, secs)]), { label: 'Rentals out of ' + s.id })
        : ag && ag.unread ? K.failed(say(ag.unread)) : K.empty('NONE')));
      const sold = (g.allocations || []).filter(a => a.source === s.id && a.kind === 'providerAgreement').reduce((n, a) => n + (Number(a.power_mw) || 0), 0);
      const safe = known(s.usable_mw) && known(s.drawn_mw) ? Math.max(0, Number(s.usable_mw) - Number(s.drawn_mw)) : null;
      const earned = own.flatMap(p => (Array.isArray(p.earnings) ? p.earnings : [])), cash = own.find(p => Array.isArray(p.earnings) && p.earnings.length);
      const can = K.sec('IT CAN STILL SELL', kvw('THE CHAIN’S LIMIT', W(s.usable_mw)), safe != null ? kvw('SAFE', W(safe)) : null, safe != null ? K.kv('KEEPS', ws(s.drawn_mw) + ' FOR ' + K.num(s.connections || 0)) : null, K.kv('SOLD', W(sold)), own.length ? kvw('EARNED', coins(earned, 'primary')) : null);
      const acts = K.objActs([may.give || s.ours ? { label: 'NEW OFFER', act: () => offerTicket(ctx, g, e, s.id), shut: s.closing ? 'CLOSING' : null } : null,
        cash ? { label: 'COLLECT', act: () => providerAct(ctx, me, cash, 'withdraw', {}) } : null]);
      return [ids.length ? K.sec('OFFERS ON IT · ' + ids.length, ...ids.map(offerLine)) : K.sec('OFFERS ON IT', K.empty(pv && pv.unread && m && m.unread ? 'COULD NOT BE READ' : 'NOTHING SOLD FROM IT')),
        two(K.grid('minmax(0, 1fr) 200px', rentals, can)), acts ? T_().foot(acts) : null];
    }, 'READING WHAT IT SELLS');
    return slot;
  }

  /* ── The ONE new-offer form: every field the offer takes (MsgProviderCreate) ──────────────────────────────
     Market ▸ SELL draws its fields on the page; a station's SELLS opens them in a ticket. */
  function offerForm(g, { banks, e, from, station }) {
    const secs = (e && e.block_secs) || window.StructsUnits.blockSecs(), perDay_ = secs > 0 ? 86400 / secs : null, hour = Math.round(3600 / secs), day = Math.round(86400 / secs);
    const coinsOf = [{ denom: 'ualpha', name: 'ALPHA', worth: 1 }, ...((banks && !banks.unread && banks.banks) || []).filter(b => b && /^uguild\.0-\d{1,9}$/.test(b.denom || '') && Number(b.ratio) > 0).map(b => ({ denom: b.denom, name: K.up(b.token_name || b.tag || b.denom), worth: Number(b.ratio) }))];
    const list = from || (g.sources || []).filter(s => s.kind === 'substation' && s.spare_mw > 0);
    const first = list.find(x => x.id === station) || list[0] || null;
    /* R3: both penalties (whole percents, 0–100) and CHOSEN renters: a rank bar of your guild ('all' = every member) and players by name. */
    const st = { src: first, coin: coinsOf[0], step: first && Number(first.spare_mw) < 1e6 ? 1e5 : 1e6, day: 1, rate: 0, min: 100000, max: first ? Math.max(100000, Math.min(Number(first.spare_mw) || 0, 1e6)) : 1e6, short: hour, long: 7 * day, access: 'openMarket', penR: 0, penO: 0, rank: 'all', players: [] };
    const span = n => (secs > 0 ? K.span(n * secs) : blocks(n) + ' BLOCKS');
    const name = () => (st.src ? K.up(window.ConsoleGrid.stationWords(g.by.get(st.src.id) || { id: st.src.id, name: st.src.name })) : '—');
    const penWords = (n, of, lead) => (n > 0 ? (lead ? lead + ' ' : '') + n + '% OF ' + of : 'NO PENALTY');
    const whoWords = () => (st.access === 'openMarket' ? 'ANYONE' : st.access === 'closedMarket' ? 'NOBODY YET'
      : ['CHOSEN', st.rank === 'all' ? 'EVERY MEMBER' : st.rank ? 'RANK 1–' + st.rank : null, ...st.players.map(x => K.up(x.name || x.id))].filter(Boolean).join(' · '));
    /* A price is asked for as every price here is said, a KW a day. The chain keeps it as whole micro-coins for each
       `step` mW a block (rate, rateCapacity), so bigger steps say a low price more closely. */
    const setRate = () => { st.rate = st.day > 0 && perDay_ ? Math.round(st.day * 1e6 / perDay_ * st.step / 1e6) : 0; };
    setRate();
    const stepW_ = () => K.up(ws(st.step)), inCoin = v => (st.coin.denom === 'ualpha' ? K.alphaWord(v) : Number(v.toPrecision(4)) + ' ' + st.coin.name);
    const priceSaid = () => K.tight(coin(st.rate, st.coin.denom, null, null, st.coin.denom === 'ualpha' ? null : st.coin.name), K.L('FOR EACH ' + stepW_() + ' A BLOCK', 'hint'));
    const dayCoins = () => st.rate / st.step * (perDay_ || 0);
    const F = {
      st, price: () => dayCoins() * st.coin.worth,
      args: () => (st.src && st.rate > 0 && st.min > 0 && st.max >= st.min && st.short > 0 && st.long >= st.short ? {
        station: st.src.id, power_mw: st.max, min_mw: st.min, rate: st.rate, rate_capacity: st.step, denom: st.coin.denom, access: st.access, min_blocks: st.short, max_blocks: st.long,
        provider_penalty: String(st.penO / 100), consumer_penalty: String(st.penR / 100),
        ...(st.access === 'guildMarket' ? { ...(st.rank ? { rank: st.rank } : {}), players: st.players.map(x => x.id) } : {}) } : null),
      fields(run) {
        const sel = K.el('select', 'sui-text-label en-pick');
        sel.setAttribute('aria-label', 'Which station it sells from');
        for (const x of list) { const o = K.el('option', null, K.up(window.ConsoleGrid.stationWords(g.by.get(x.id) || { id: x.id, name: x.name })) + ' · CAN SELL ' + ws(x.spare_mw)); o.value = x.id; sel.append(o); }
        if (st.src) sel.value = st.src.id;
        sel.addEventListener('change', () => { st.src = list.find(x => x.id === sel.value) || st.src; run(true); });
        const coin_ = K.el('select', 'sui-text-label');
        for (const c of coinsOf) { const o = K.el('option', null, c.name); o.value = c.denom; coin_.append(o); }
        coin_.value = st.coin.denom; coin_.setAttribute('aria-label', 'Paid in');
        const day_ = K.col(), tell = () => { setRate(); K.put(day_, st.rate > 0 ? priceSaid() : K.L(st.day > 0 ? 'TOO LOW FOR STEPS OF ' + stepW_() : 'A PRICE ABOVE 0', 'destructive'), st.rate > 0 && Math.abs(dayCoins() / st.day - 1) > 0.02 ? K.L('COMES TO ' + inCoin(Number(dayCoins().toPrecision(3))) + ' A KW, A DAY', 'warning') : null); };
        coin_.addEventListener('change', () => { st.coin = coinsOf.find(c => c.denom === coin_.value) || coinsOf[0]; tell(); run(true); });
        const price = K.entry('Price of a KW a day', '1', String(st.day), v => { st.day = /^\d{0,9}(\.\d{1,6})?$/.test(v.trim()) ? Number(v.trim()) || 0 : 0; tell(); run(); });
        const steps_ = K.chips(...K.radios('en-offer-step', [[1e3, '1W'], [1e5, '100W'], [1e6, '1KW'], [1e7, '10KW']], st.step, v => { st.step = v; tell(); run(true); }));
        const minA = window.ConsoleGrid.amount('Smallest rental', st.min, v => { st.min = v || 0; run(); }), maxA = window.ConsoleGrid.amount('Largest rental', st.max, v => { st.max = v || 0; run(); });
        const sw = K.L(span(st.short), 'hint'), lw = K.L(span(st.long), 'hint');
        const sf = field('Shortest term in blocks', st.short, v => { st.short = Math.round(v); sw.textContent = span(st.short); run(); }, 1), lf = field('Longest term in blocks', st.long, v => { st.long = Math.round(v); lw.textContent = span(st.long); run(); }, 1);
        const setL = n => { lf.field.value = n; lf.field.dispatchEvent(new Event('input')); };
        const pct = (label, k, of) => K.tight(field(label, st[k], v => { st[k] = Math.max(0, Math.min(100, Math.round(v) || 0)); run(); }, 0, 100), K.L('% OF ' + of, 'hint'));
        /* CHOSEN: RANK 1 TO n (or ALL), and ALSO LET players found by name. */
        const chosen = K.col(), rankChips = K.col(), hits = K.col(), picked = K.col();
        const rankF = field('Lowest rank that may rent', st.rank === 'all' ? 0 : st.rank || 0, v => { st.rank = v >= 1 ? Math.round(v) : null; drawRank(); run(); }, 0);
        const drawRank = () => K.put(rankChips, K.chips(K.chip('ALL', st.rank === 'all', () => { st.rank = 'all'; rankF.field.value = 0; drawRank(); run(); }), K.chip('NO RANK', st.rank == null, () => { st.rank = null; rankF.field.value = 0; drawRank(); run(); })));
        const drawPicked = () => K.put(picked, st.players.length ? K.chips(...st.players.map(x => K.name(K.chip(K.up(x.name || x.id) + ' ×', true, () => { st.players = st.players.filter(y => y.id !== x.id); drawPicked(); run(); }), 'Take ' + (x.name || x.id) + ' off'))) : null);
        let seq = 0, timer = null;
        const find = K.entry('Player who may rent', 'NAME OR 1-ID', '', v => {
          clearTimeout(timer); const q = v.trim(), mine = ++seq;
          if (!q) return K.put(hits);
          timer = setTimeout(async () => {
            let r; try { r = await S.sendLookup(q); } catch (err) { if (mine === seq) K.put(hits, K.failed(err)); return; }
            if (mine !== seq) return;
            const ps = ((r && r.hits) || []).filter(h => h && h.kind === 'player' && /^1-\d{1,9}$/.test(h.id || '') && !st.players.some(x => x.id === h.id)).slice(0, 4);
            K.put(hits, ps.length ? K.chips(...ps.map(h => K.chip(K.up(h.name || h.id) + ' ' + h.id, false, () => { if (st.players.length < 20) st.players.push({ id: h.id, name: h.name || null }); find.field.value = ''; K.put(hits); drawPicked(); run(); }))) : K.empty(K.up((r && r.why) || 'NO ONE FOUND')));
          }, 250);
        });
        const drawChosen = () => K.put(chosen, st.access !== 'guildMarket' ? null : K.col(K.row(K.L('RANK 1 TO', 'hint'), rankF, rankChips), K.row(K.L('ALSO LET', 'hint'), find), hits, picked));
        const who_ = K.chips(...K.radios('en-offer-who', [['openMarket', 'ANYONE'], ['guildMarket', 'CHOSEN'], ['closedMarket', 'NOBODY YET']], st.access, v => { st.access = v; drawChosen(); run(true); }));
        tell(); drawRank(); drawPicked(); drawChosen();
        return [['STATION', list.length ? sel : K.L('NONE OF YOURS CAN SELL', 'destructive')], ['COIN', coin_], ['PRICE · KW · DAY', K.col(price, day_)], ['SOLD IN STEPS OF', steps_], ['SMALLEST RENTAL', minA], ['LARGEST RENTAL', maxA],
          ['SHORTEST · BLOCKS', K.tight(sf, sw)], ['LONGEST · BLOCKS', K.col(K.tight(lf, lw), K.chips(K.chip('8 H', false, () => setL(8 * hour)), K.chip('1 D', false, () => setL(day)), K.chip('7 D', false, () => setL(7 * day))))],
          ['IF A RENTER ENDS IT', pct('Renter penalty, percent of what is unused', 'penR', 'UNUSED')], ['IF YOU END IT', pct('Your penalty, percent of what is used', 'penO', 'USED')], ['WHO MAY RENT', K.col(who_, chosen)]];
      },
      extra: r => {
        const e_ = r.effect || {}, w = e_.renters, pens = e_.penalties;
        const reach = w ? [w.rank != null && w.guild ? K.up(w.guild_name || w.guild) + ' · ' + (w.rank >= 1000000 ? 'EVERY MEMBER' : 'RANK 1–' + w.rank) + (known(w.reached) ? ' · ' + K.num(w.reached) + ' PLAYERS' : '') : null,
          ...(w.players || []).map(x => K.up(x.name || x.id))].filter(Boolean).join(' · ') : null;
        return [e_.left && known(e_.left.left_mw) ? ['IT CAN SELL', W(e_.left.left_mw)] : null, ['PRICE', priceSaid()], ['', K.L('FIXED FOR ITS LIFE', 'hint')],
          pens ? ['PENALTIES', penWords(Math.round(pens.renter * 100), 'UNUSED', 'RENTER') + ' · ' + penWords(Math.round(pens.owner * 100), 'USED', 'YOU')] : null, reach ? ['MAY RENT', reach, 'primary'] : null].filter(Boolean);
      },
      summary: () => [['STATION', name()], ['A KW, A DAY', inCoin(Number(dayCoins().toPrecision(3)))], ['EACH RENTAL', K.up(ws(EnergyMath.least(st.min, st.step)) + '–' + ws(EnergyMath.most(st.max, st.step))) + (st.step > 1000 ? ' IN STEPS OF ' + stepW_() : '')], ['TERM', span(st.short) + '–' + span(st.long)],
        ['IF A RENTER ENDS IT', penWords(st.penR, 'UNUSED', 'THEY LOSE')], ['IF YOU END IT', penWords(st.penO, 'USED', '')], ['WHO MAY RENT', whoWords()]],
    };
    return F;
  }
  /* NEW OFFER from a station's page: the same form, in a ticket over it. */
  async function offerTicket(ctx, g, e, stationId) {
    const banks = await soft(S.guildBanks());
    if (!ctx.alive()) return false;
    const F = offerForm(g, { banks, e, station: stationId });
    if (!F.st.src) return Shell.ticket({ title: 'NEW OFFER', rows: [], refused: 'No station of yours can sell power.' });
    return T_().gridTicket(ctx, g, { title: 'NEW OFFER', verb: 'OPEN OFFER', act: 'offer', done: 'OFFER OPEN', w: 400, args: F.args, extra: F.extra, fields: run => F.fields(run) });
  }

  /* ── The newer player: power that is only a station's share ── */
  /* ── G1: ASK THE GUILD ──
     A request in the guild's room, not a chain act: it lands as ADD POWER in the Needs you of everyone who may add
     power for the guild. Your standing ask reads ASKED · <when>; once answered, who added it. */
  const askOf_ = st => (st && !st.unread && st.mine) || null;
  function askWords(st) {
    const a = askOf_(st);
    if (!a) return null;
    return a.done_by != null ? 'ANSWERED' + (a.done_by_name ? ' BY ' + K.up(a.done_by_name) : '') + ' · ' + K.ago(a.done_at_ms) + ' AGO' : 'ASKED · ' + K.ago(a.at_ms) + ' AGO';
  }
  function askLink(ctx, need, st, label) {
    const a = askOf_(st), words = askWords(st);
    const l = K.link(words || label || 'ASK', () => askGuild(ctx, need), a && a.done_by == null ? 'warning' : 'primary');
    l.dataset.ask = a ? (a.done_by != null ? 'answered' : 'asked') : 'ask';
    return l;
  }
  function askOpt(ctx, need, st) {
    const words = askWords(st), b = opt('ASK THE GUILD', words || 'FREE', words ? 'AGAIN' : 'ASK', () => askGuild(ctx, need), words ? null : 'primary');
    b.dataset.ask = words ? 'asked' : 'ask';
    return b;
  }
  /* B2: SWEEP ALPHA in place, over the market: the Sweep Order's own settings and its dry run (what Assets ▸ Sweep reads),
     the Alpha that comes and from how many replicants, signed here (mcp_mass_action sweep_alpha). */
  function sweepTicket(ctx) {
    const ready = K.col(K.loading('READING THE SWEEP')), from = K.col(), keep = K.col();
    let plan = null;
    (async () => {
      try {
        const acct = await S.accountContext(), set = await S.orderSettings('sweep');
        const args = { to_owner_id: acct.player_id, keep_reserve: set.keep_reserve_alpha, min_send: set.min_send_alpha, min_charge: set.min_charge, include_bait: set.include_bait === true };
        const dry = await S.sweepPreview(null, args), entries = (dry && dry.entries) || [], skipped = (dry && dry.skipped) || [];
        plan = entries.length ? { args, entries } : null;
        K.put(ready, entries.length ? G(dry.total_alpha, 'primary', false) : K.L('NOTHING TO SWEEP', 'warning'));
        K.put(from, K.L(K.num(entries.length) + ' OF ' + K.num(entries.length + skipped.length) + ' REPLICANTS'));
        K.put(keep, K.tight(G(args.keep_reserve, null, false), K.L('EACH', 'hint')));
      } catch (err) { K.put(ready, K.failed(err)); }
    })();
    return settled(ctx, { title: 'SWEEP ALPHA', verb: 'SWEEP', w: 340,
      rows: [['READY', ready], ['FROM', from], ['KEEPS BACK', keep], ['TO', 'YOU']],
      sign: async () => {
        if (!plan) throw Error('Nothing to sweep.');
        const r = await S.sweepNow(null, plan.args, plan.entries);
        return { message: 'SWEEPING ' + (r && r.accepted != null ? r.accepted : plan.entries.length) + (r && r.skipped_stale ? ' · ' + r.skipped_stale + ' STALE' : '') };
      } });
  }
  async function askGuild(ctx, need) {
    let pv;
    try { pv = await S.powerAskPreview(); } catch (err) { return Shell.ticket({ title: 'ASK THE GUILD FOR POWER', rows: [], refused: say(err) }); }
    if (!ctx.alive()) return false;
    const guild = K.up(pv.guild_name || pv.guild_id || 'THE GUILD'), name = K.up(pv.name || pv.player_id || '—');
    const start = known(need) && need > 0 ? need : known(pv.short_mw) && pv.short_mw > 0 ? pv.short_mw : 10e6;
    let mw = Math.max(1000, Math.ceil(start / 1000) * 1000);
    const lands = K.L(''), asks = K.L('');
    const show = () => { asks.textContent = ws(mw); lands.textContent = 'ADD POWER · ' + name + ' ' + ws(mw); };
    const f = field('Power asked for, in watts', Math.round(mw / 1000), v => { mw = Math.max(0, Math.round(Number(v) || 0)) * 1000; show(); }, 1);
    show();
    const st = pv.substation_id ? 'STATION ' + pv.substation_id + (known(pv.share_mw) ? ' · ' + ws(pv.share_mw) + ' EACH' : '') + (Number(pv.connections) > 1 ? ' · ' + K.num(pv.connections) + ' ON IT' : '') : '—';
    const open = pv.open || null;
    const done = await Shell.ticket({
      title: 'ASK ' + guild + ' FOR POWER', verb: open ? 'ASK AGAIN' : 'SEND', w: 400,
      rows: [['FROM', name + (known(pv.rank) ? ' · RANK ' + pv.rank : '')], ['ASKS · WATTS', K.tight(f, asks)], ['YOU ARE ON', st, Number(pv.short_mw) > 0 ? 'warning' : null],
        Number(pv.short_mw) > 0 ? ['SHORT BY', ws(pv.short_mw), 'destructive'] : null, ['LANDS AS', lands, 'primary'], ['IN NEEDS YOU OF', 'WHO MAY ADD POWER IN ' + guild],
        ['POSTS IN', K.up(pv.room_name || pv.room_id || '—')], open ? ['ASKED', K.ago(open.at_ms) + ' AGO · ' + ws(open.need_mw), 'warning'] : null, ['COSTS YOU', 'NOTHING · NOT A CHAIN ACT']].filter(Boolean),
      sign: async () => {
        if (!(mw >= 1000)) throw Error('Name the power to ask for.');
        const r = await S.powerAsk(mw);
        if (!r || r.ok !== true) throw Error((r && r.error) || 'Not sent.');
        return { message: 'ASKED ' + guild + ' · ' + ws(mw) };
      },
    });
    if (done && ctx.alive()) ctx.refresh();
    return done;
  }

  function newer(e, m, ctx, ask) {
    const short = known(e.headroom_mw) && e.headroom_mw < 0, need = short ? Math.max(1e6, Math.ceil(-e.headroom_mw / 1e6) * 1e6) : 10e6;
    const comm = e.reactor && known(e.reactor.commission) ? Number(e.reactor.commission) : 0;
    const alpha = Math.ceil((need / 1e6 / (1 - comm)) * 10) / 10, st = e.substation || {}, n = Number(st.connections) || 0;
    const offers = Power_().market.offersOf(m && !m.unread ? m : null, e.player_id), cheap = offers.find(o => o.mw >= need) || null;
    const share = n > 0 ? Math.floor((need * 0.9) / n) : Math.floor(need * 0.9);
    /* R4 #27: the fact first (offline, by how much), then the two figures that make it. R4 #28: once the ask is answered
       the share row says by whom, and the cards are the same live reading, so the answer and the cards agree; still short
       after it, YOU ARE says how short it was when you asked. */
    const a = askOf_(ask), answered = !!(a && a.done_by != null), was = answered && known(a.short_mw) && Number(a.short_mw) > 0 ? Number(a.short_mw) : null;
    const shortWords = short ? 'SHORT ' + ws(-e.headroom_mw) + (was != null && was > -e.headroom_mw ? ' · WAS ' + ws(was) : '') : answered && was != null ? 'WAS SHORT ' + ws(was) : null;
    const asks = K.grid(G4, K.stat('YOU ARE', short ? 'OFFLINE' : 'ONLINE', shortWords, short ? 'destructive' : 'primary'),
      K.stat('YOUR POWER', P(e.shared_mw), st.id ? 'SHARE OF ' + st.id : 'NO STATION', st.id ? null : 'warning'), K.stat('YOU DRAW', P(e.draw_mw)), K.stat('YOUR OWN', P(0), 'NOTHING INFUSED'));
    const ways = flush(K.sec(ws(need) + ', EVERY WAY', K.table([['', 30], ['COSTS', 28], ['YOU GET', 26], ['', 16]], [
      [K.L('INFUSE', 'primary'), K.tight(G(alpha, null, false), K.L('ONCE', 'hint')), K.L(ws(need) + ' · ALL YOURS', 'primary'), K.link('INFUSE', '#energy/power/infuse/' + Math.max(1, Math.ceil(alpha)), 'primary')],
      ['ASK THE GUILD', K.L('FREE', 'primary'), K.L('AN OFFICER DECIDES', 'hint'), askLink(ctx, need, ask)],
      ['RENT', cheap ? K.tight(G(Number(((cheap.price * need) / 1e6 / 24).toPrecision(3)), null, false), K.L('AN HOUR', 'hint')) : K.L('NO OFFER THAT BIG', 'hint'), cheap ? K.L(ws(share) + (n > 1 ? ' · ' + K.num(n) + ' SHARE IT' : ''), n > 1 ? 'warning' : null) : '—', cheap ? K.link('MARKET', '#energy/market/' + cheap.id) : '—'],
      ['GENERATOR', K.L('NONE OF YOURS', 'hint'), '—', '—']], { label: 'Every way to that power' }), K.row(K.L('YOU HAVE', 'hint'), G(known(e.wallet_g) ? Math.floor(e.wallet_g * 1e6) / 1e6 : null, null, false), K.L('· INFUSED ALPHA COMES BACK', 'hint'))));
    const src = flush(K.sec('WHERE YOUR POWER COMES FROM', K.table([['SOURCE', 40], ['GIVES YOU', 20], ['HOW', 40]], [
      [st.id ? act(st.id + ' SHARE', () => Shell.open(st.id)) : K.L('NO STATION', 'warning'), W(e.shared_mw), answered ? K.L(askWords(ask), 'primary') : n ? K.L('SHARED BY ' + K.num(n), 'hint') : '—'], [K.L('YOUR OWN'), W(0), K.L('NOTHING INFUSED', 'hint')]], { label: 'Your sources' })));
    return [asks, ways, src, K.row(K.link('+ INFUSE', '#energy/power/infuse'), K.link('+ RENT', '#energy/market'), askOf_(ask) ? askLink(ctx, need, ask) : K.link('+ ASK THE GUILD', () => askGuild(ctx, need)))];
  }

  /* Every kind of Energy's own, registered for its one page (dossier.js keeps player, planet, struct and fleet). */
  if (window.Obj) {
    window.Obj.register('4', { tabs: ['OVERVIEW', 'PLAYERS', 'ACCESS', 'SELLS'], render: (ctx, id, tab) => Grid().stationPage(ctx, id, tab, { sells: sellsTab, room: (c, sid) => Power_().fit(c, sid) }) });
    window.Obj.register('6', { render: (ctx, id) => Grid().allocationPage(ctx, id) });
    window.Obj.register('10', { render: (ctx, id) => providerPage(ctx, id) });
    window.Obj.register('11', { render: (ctx, id) => agreementPage(ctx, id) });
    window.Obj.register('3', { render: (ctx, id) => reactorPage(ctx, id) });
  }

  /* Allocations and Stations, on this area's helpers (energy-grid.js). */
  let grid_ = null;
  const Grid = () => (grid_ = grid_ || window.ConsoleGrid.make({ head, two, flush, bad, kvw, follower, sign, who, door, holder, pages, soft, say,
    /* The offer you sell this station's power under, if you do. */
    hasOffer: (e, id) => (e && e.selling && e.selling.substation_id === id ? e.selling.provider_id : null) }));

  /* The graphs and the acts on them (energy-power.js). */
  let power_ = null;
  const Power_ = () => (power_ = power_ || window.ConsolePower.make({ head, two, flush, bad, kvw, follower, who, holder, soft, say, opt, offerForm, askGuild }, Grid()));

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
    const whole_ = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent), query = (whole_.at(-1) || '').split('?')[1], parts = whole_.map(x => x.split('?')[0]), a = parts[1], b = parts[2], c = parts[3];
    /* The Grid page became two: where power goes, and the stations it goes to. What a link carried goes with it. */
    if (a === 'grid') {
      if (b === 'allocate') return isId(c, 4) ? 'allocations/new/' + c + (query ? '?' + query : '') : 'allocations/new';
      if (b === 'guild') return isId(c, 0) ? 'stations/guild/' + c : 'stations/guild';
      return isId(b, 4) ? 'stations/' + b + (c === 'cap' ? '/cap' : '') : 'stations';
    }
    if (a === 'market') {
      if (b === 'agreements' || b === 'providers') return 'offers';
      if (b === 'extend') return isId(c, 11) ? 'offers/' + c + '/extend' : 'offers';
      if (b === 'compare') return 'market';
      return null;
    }
    if (!a || SUBS.some(s => s[0] === a)) return null;
    switch (a) {
      case 'margins': return 'power/margins';
      case 'infusions': return 'power/infuse';
      case 'substations': case 'station': return isId(b, 4) ? 'stations/' + b : 'stations';
      case 'distribution': return isId(b, 4) ? 'allocations/new/' + b : 'allocations/new';
      case 'guild': return isId(b, 0) ? 'stations/guild/' + b : 'stations/guild';
      case 'providers': return 'offers';
      default: return 'power';
    }
  }
  function render(ctx) {
    const assets = Shell.assets ? moved() : null;
    if (assets) { history.replaceState(null, '', '#assets/' + assets); return Shell.go('#assets/' + assets); }
    const to = legacy();
    if (to) { history.replaceState(null, '', '#energy/' + to); return ctx.refresh(); }
    /* A route may carry a query (…/allocate/4-1?need=…): the parts are read without it. */
    const [a, b, c] = ctx.rest.map(x => String(x == null ? '' : x).split('?')[0]);
    /* The old detail addresses are the object's ONE page now, opened over the same tab (the act a route named is opened once). */
    const page = (sub, id, tab) => { history.replaceState(history.state, '', '#energy/' + sub + '/@' + id + (tab ? '/' + tab : '')); return ctx.refresh(); };
    if (ctx.sub === 'allocations' && isId(a, 6)) return page('allocations', a);
    if (ctx.sub === 'stations' && isId(a, 4)) return page('stations', a, ['cap', 'players', 'close', 'fit', 'access', 'sells'].includes(b) ? b : '');
    if (ctx.sub === 'offers' && (isId(a, 10) || isId(a, 11))) return page('offers', a, b === 'extend' && isId(a, 11) ? 'extend' : '');
    if (ctx.sub === 'offers' && a === 'new') { history.replaceState(history.state, '', '#energy/market/sell'); return ctx.refresh(); }
    if (ctx.sub === 'power' && (a === 'defuse' || a === 'move') && isId(b, 3)) return page('power', b, a);
    if (ctx.sub === 'outlook') return a === 'lose' ? Power_().lose(ctx, isId(b, 0) || isId(b, 1) || isId(b, 4) ? b : null, isId(c) ? c : null) : Power_().outlook(ctx, isId(a, 0) || isId(a, 1) || isId(a, 4) ? a : null);
    if (ctx.sub === 'allocations') {
      const ask = askOf(ctx);
      if (a === 'new') return Grid().allocNew(ctx, b === 'from' ? { from: isId(c, 1) || isId(c, 0) || isId(c, 4) ? c : null } : { want: isId(b, 4) ? b : null, need: ask.need, forWho: ask.who, give: ask.give });
      return Grid().allocations(ctx);
    }
    if (ctx.sub === 'stations') {
      if (a === 'new') return Grid().stationNew(ctx, { from: b === 'from' && (isId(c, 1) || isId(c, 0) || isId(c, 4)) ? c : null, on: b === 'on' && isId(c, 6) ? c : null });
      if (a === 'guild') return guildGrid(ctx, isId(b, 0) ? b : null);
      return Grid().stations(ctx);
    }
    if (ctx.sub === 'market') return a === 'sell' ? Power_().sell(ctx) : market(ctx, ctx.rest);
    if (ctx.sub === 'offers') return offers(ctx);
    if (a === 'margins') return margins(ctx);
    if (a === 'infuse') return infuse(ctx, b);
    return power(ctx, { route: a === 'route' && isId(b, 6) ? b : null, spare: a === 'spare' });
  }
  Shell.register('energy', { about: 'Power, outlook, allocations, stations, market, offers', subs: SUBS, render });
})();
