/* Structs Desktop — assets: everything the player holds, and every way it moves.
 *
 * Routes (all under #assets):
 *   holdings                              every coin by holder (you, replicants, founders' treasuries), and the other things held
 *   ore                                   ore on replicants and in the ground; ore moves only by being refined
 *   send[/to/<id>][/from/<id>][/asset/<denom>]   send: who to (found, echoed), what, how much, from which held key
 *   sweep                                 collect Alpha from replicants
 *   history[/1-N][/p/<page>]              the record of coins in and out
 *
 * Amounts arrive in base units (1 Alpha = 1,000,000 ualpha; guild tokens carry their own exponent) and are
 * shown to the last digit. Every act that signs goes through Shell.ticket with the backend's own preview.
 */
(function () {
  'use strict';
  const K = window.Kit, S = window.ConsoleServices, Shell = window.Shell;
  const SUBS = [['holdings', 'HOLDINGS'], ['ore', 'ORE'], ['send', 'SEND'], ['sweep', 'SWEEP'], ['history', 'HISTORY']];
  const isId = (x, kind) => new RegExp('^' + (kind == null ? '\\d{1,2}' : kind) + '-\\d{1,9}$').test(String(x || ''));
  const known = v => v != null && v !== '' && Number.isFinite(Number(v));
  const soft = p => Promise.resolve(p).catch(e => ({ unread: e }));
  const say = e => String((e && e.message) || e || 'Unavailable');
  /* A section's tables are named by its tag (aria-labelledby), the ones drawn later too. */
  let tagSeq = 0;
  function tie(sec) {
    const tag = sec.firstElementChild;
    if (!tag || !tag.classList.contains('sui-section-tag')) return sec;
    if (!tag.id) tag.id = 'as-tag-' + (++tagSeq);
    const label = root => { for (const t of root.querySelectorAll ? root.querySelectorAll('table.t') : []) if (!t.hasAttribute('aria-label')) t.setAttribute('aria-labelledby', tag.id); };
    label(sec);
    if (typeof MutationObserver === 'function') new MutationObserver(list => { for (const m of list) for (const n of m.addedNodes) if (n.nodeType === 1) { if (n.matches('table.t') && !n.hasAttribute('aria-label')) n.setAttribute('aria-labelledby', tag.id); label(n); } }).observe(sec, { childList: true, subtree: true });
    return sec;
  }
  const flush = sec => { sec.classList.add('sx-flush'); return tie(sec); };
  /* The label face draws ASCII only: a name in any other letters (Hangul "우주상사", the Á of "Burocracia Galáctica")
     is set whole in the reading face, in its own case, the way Guild draws one (written here; the kit has no such builder). */
  const PIXEL = /^[\u0020-\u007E\u2010-\u2027]*$/;
  function anyName(name, tone) {
    const text = String(name == null ? '' : name);
    if (PIXEL.test(text)) return K.L(K.up(text), tone);
    const n = K.T(text, tone); n.classList.add('as-name'); n.title = text;
    return n;
  }
  /* A time of day on a date, one way: "DEC 12 04:41" (this year), "2025 DEC 12 04:41" (another). */
  const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  function clockAt(ms) {
    const d = new Date(ms), two = n => String(n).padStart(2, '0');
    if (!Number.isFinite(d.getTime())) return '—';
    return (d.getFullYear() === new Date().getFullYear() ? '' : d.getFullYear() + ' ') + MONTHS[d.getMonth()] + ' ' + d.getDate() + ' ' + two(d.getHours()) + ':' + two(d.getMinutes());
  }
  /* A line the backend wrote as a sentence, in the label face (capitals come from the face), whole: an optional
     plural it left open ("7 player(s)") is closed by its number, the rule History uses (written here: that helper
     is History's own). */
  const plural = text => String(text == null ? '' : text).replace(/(\d[\d,.]*)(\s*[α]?\s+)((?:[A-Za-z/:'-]+ ){0,2}?)([A-Za-z]+)\((s|es)\)/g, (m, n, gap, mid, word, tail) => n + gap + mid + word + (Number(n.replace(/,/g, '')) === 1 ? '' : tail)).replace(/\((s|es)\)/g, '$1');
  function logLine(words) {
    const l = K.whole('');
    K.places.say(l, plural(words), true);
    return l;
  }
  /* A row of tiles inside a box takes the box's whole width. */
  const wide = g => { g.style.alignSelf = 'stretch'; return g; };

  /* ── Amounts ──────────────────────────────────────────────────────────── */
  /* Base units as a figure, every digit kept: units('535160', 6) → '0.53516'. */
  function units(base, exp) {
    let t = typeof base === 'string' ? base.trim() : known(base) ? String(Math.round(Number(base))) : '';
    if (!/^-?\d+$/.test(t)) return '—';
    const neg = t[0] === '-';
    if (neg) t = t.slice(1);
    t = t.padStart(exp + 1, '0');
    const whole = t.slice(0, t.length - exp).replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+(?!\d))/g, ','), frac = exp ? t.slice(-exp).replace(/0+$/, '') : '';
    return (neg ? '-' : '') + whole + (frac ? '.' + frac : '');
  }
  /* What was typed, in base units (a string, exact), or null. */
  function baseOf(text, exp) {
    const m = /^(\d+)(?:\.(\d+))?$/.exec(String(text).trim().replace(/,/g, ''));
    if (!m || (m[2] || '').length > exp) return null;
    const n = BigInt(m[1]) * 10n ** BigInt(exp) + BigInt((m[2] || '').padEnd(exp, '0') || '0');
    return n > 0n && n <= BigInt(Number.MAX_SAFE_INTEGER) ? n : null;
  }
  const big = v => { try { return BigInt(typeof v === 'string' ? v : Math.round(Number(v))); } catch (e) { return null; } };
  const expOf = a => (a.denom === 'ualpha' ? 6 : Number.isInteger(a.exponent) ? a.exponent : /^u/.test(a.denom || '') ? 6 : 0);
  const tokenOf = denom => { const g = /^uguild\.(0-\d{1,9})$/.exec(denom || ''); return g ? 'TOKEN ' + g[1] : K.up(denom || '—'); };
  const nameOf = a => (a.denom === 'ualpha' ? 'ALPHA' : K.up(a.display_name || a.guild_tag || tokenOf(a.denom)));
  /* Alpha (in Alpha), exact, through K.alpha. */
  const alpha = (v, tone) => K.alpha(v, tone, { exact: true });
  /* The same figure for a stat's display face: no label face of its own. */
  const face = node => { node.className = node.classList.contains('sx-alpha') ? 'sx-alpha' : ''; return node; };
  /* Alpha on a tile's display face: every digit while it fits the face (12 characters), else the short figure with
     the exact one on its title. The rows under a tile always carry the exact amounts. */
  function tile(v) {
    const exact = alpha(v), fits = exact.firstChild.textContent.length <= 12;
    if (fits) return face(exact);
    /* Too long for the face: whole Alpha with every digit of it ("327,418α"), never a rounded "327Kα"; what is
       held is cut down, not rounded up. The exact figure is on the title. */
    const whole = alpha(Math.trunc(Number(v))), node = face(whole.firstChild.textContent.length <= 12 ? whole : K.alpha(v));
    node.title = exact.firstChild.textContent + ' Alpha';
    return node;
  }
  /* An amount with its unit beside it: Alpha through K.alpha, a token with its name. */
  function amount(base, a, tone) {
    if (a.denom === 'ualpha') return known(base) ? alpha(Number(base) / 1e6, tone) : K.L('—');
    const u = units(base, expOf(a));
    return K.L(u === '—' ? u : u + ' ' + nameOf(a), tone);
  }
  /* A token amount at its guild bank's ratio (Alpha held per token minted). */
  function inAlpha(base, denom, banks) {
    if (denom === 'ualpha' || !known(base) || !banks || banks.unread) return '—';
    const bank = (banks.banks || []).find(b => b.denom === denom);
    if (!bank || !known(bank.ratio)) return '—';
    return alpha(Math.round(Number(base) * Number(bank.ratio)) / 1e6, 'hint');
  }

  /* ── Pieces ───────────────────────────────────────────────────────────── */
  function act(text, fn, t) {
    const a = K.el('a', 'el');
    a.href = '#';
    a.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); fn(); });
    a.append(K.L(text, t || 'accent'));
    return a;
  }
  /* A name and its id. Rows here are your own replicants; anyone else (own === false: a recipient, a member, a
     counterparty) is their id alone while names are hidden (M-22). */
  const named = (id, name, own) => { const n = own === false && /^1-\d{1,9}$/.test(String(id || '')) ? Shell.named(name, id) : name; return K.up(n && n !== id ? n + ' ' + id : id || '—'); };
  const who = (id, name, t) => (id ? act(named(id, name), () => Shell.dossier(id), t) : K.L('—'));
  /* A table whose rows are PEOPLE: the row opens that person; it ends with the map of their planet (when the row names
     one) and the message door. */
  const peopleRows = list => ({ onRow: i => Shell.dossier(list[i].player_id), doors: (r, i) => K.personDoors(list[i].player_id, list[i].planet_id, list[i].name) });
  const stamp = ms => (ms ? K.L('READ ' + K.ago(ms) + ' AGO', 'hint') : null);
  function pick(options, value, change) {
    const row = K.chips();
    const paint = () => row.replaceChildren(...options.map(([id, label]) => K.chip(K.up(label), id === value, () => { value = id; paint(); change(id); })));
    paint();
    row.set = id => { value = id; paint(); };
    return row;
  }
  async function sign(ctx, ticket, after) {
    const ok = await Shell.ticket(ticket);
    if (ok && ctx.alive()) { if (after) after(); else ctx.refresh(); }
    return ok;
  }
  const mine = (roster, me) => (roster && !roster.unread && Array.isArray(roster.rows) ? roster.rows.filter(r => r.player_id && r.player_id !== me) : null);
  const sum = (rows, k) => rows.reduce((n, r) => n + (Number(r[k]) || 0), 0);

  /* ── Holdings ─────────────────────────────────────────────────────────── */
  function holdings(ctx) {
    ctx.load(async () => {
      const acct = await S.accountContext(), me = acct.player_id;
      const [inv, stores, banks, roster, subs, offers, allocs, ags, structs, inf] = await Promise.all([S.transferInventory(me), soft(S.transferStores()), soft(S.guildBanks()), soft(S.rosterNow()),
        soft(S.energySubstations()), soft(S.energyProviders()), soft(S.allocations()), soft(S.energyAgreements(me)), soft(S.armadaStructCount()), soft(S.infusions())]);
      return { acct, me, inv, stores, banks, roster, subs, offers, allocs, ags, structs, inf };
    }, d => drawHoldings(ctx, d), 'READING HOLDINGS');
  }
  /* Alpha that is infused, and Alpha on its way back: held, but not in any vault. One row per infusion of the
     player's own; the replicants' are one row. A generator's Alpha does not come back; a reactor's can be taken back. */
  function infusedSec(me, inv, inf) {
    if (!inf) return null;
    if (inf.unread) return K.sec('INFUSED', K.failed(say(inf.unread)));
    const all = Array.isArray(inf.infusions) ? inf.infusions.filter(h => Number(h.fuel_ualpha) > 0) : [], pending = Array.isArray(inf.pending) ? inf.pending : [];
    if (!all.length && !pending.length) return null;
    const own = all.filter(h => h.player_id === me).sort((a, b) => Number(b.fuel_ualpha) - Number(a.fuel_ualpha)), others = all.filter(h => h.player_id !== me);
    const state = h => (h.destroyed ? K.B('DESTROYED', 'destructive') : h.dead || h.ratio === 0 ? K.B('DEAD', 'destructive') : h.validator_jailed ? K.B('JAILED', 'warning') : K.B('ACTIVE'));
    /* What it is first (a generator by its struct type, a reactor by its name), the id beside it in the hint tone. */
    const into = h => {
      const m = /^(\d{1,2}-\d{1,9}) · (.+)$/.exec(String(h.destination_label || '')), raw = m ? m[2] : '', reactor = h.destination_type === 'reactor';
      const words = reactor ? 'REACTOR' + (raw ? ' ' + K.up(raw) : '') : K.structName(raw || 'struct'), a = act(words, () => Shell.dossier(h.destination_id));
      a.title = words + ' · ' + h.destination_id;
      return K.tight(a, K.L(h.destination_id, 'hint'));
    };
    const rows = own.map(h => [into(h), alpha(Number(h.fuel_ualpha) / 1e6), K.LN(K.watts(h.capacity_mw)), state(h),
      h.reversible ? K.name(K.link('TAKE BACK', '#energy/power/defuse/' + h.destination_id + '/' + h.player_id), 'Take back from ' + (h.destination_label || h.destination_id)) : K.L('SPENT', 'hint')]);
    if (others.length) rows.push([K.L('REPLICANTS · ' + K.num(new Set(others.map(h => h.player_id)).size)), alpha(sum(others, 'fuel_ualpha') / 1e6), K.LN(K.watts(sum(others, 'capacity_mw'))), K.L(K.num(others.length) + (others.length === 1 ? ' INFUSION' : ' INFUSIONS'), 'hint'), '—']);
    const back = sum(pending, 'amount_ualpha'), soonest = pending.reduce((m, p) => (known(p.eta_secs) && (m == null || p.eta_secs < m) ? Number(p.eta_secs) : m), null);
    /* D1: three different things, never one sum. What sits in a reactor can be taken back; what went into a
       generator was burned there (keeper msg_server_struct_generator_infuse.go: BurnCoins) and is spent. */
    const inReactors = sum(all.filter(h => h.reversible), 'fuel_ualpha'), spent = sum(all.filter(h => !h.reversible), 'fuel_ualpha');
    const sec = flush(K.sec('INFUSED · ' + all.length,
      wide(K.grid(3, K.stat('IN REACTORS', tile(inReactors / 1e6), 'CAN BE TAKEN BACK', 'primary'), K.stat('IN GENERATORS', tile(spent / 1e6), 'SPENT · STAYS'),
        K.stat('COMING BACK', tile(back / 1e6), pending.length ? pending.length + (soonest != null ? ' · FIRST IN ' + K.span(soonest) : '') : null))),
      rows.length ? K.table([['INTO', 34], ['ALPHA', 22], ['POWER', 14], ['STATE', 14], ['COMES BACK', 16]], rows) : null,
      K.tight(K.sp(), K.link('INFUSE', '#energy/power/infuse'))));
    return sec;
  }
  function drawHoldings(ctx, { acct, me, inv, stores, banks, roster, subs, offers, allocs, ags, structs, inf }) {
    const assets = Array.isArray(inv.assets) ? inv.assets : [], status = K.col();
    function collect() {
      status.replaceChildren(K.loading('CHECKING'));
      S.retainedPreview(me).then(p => {
        if (!ctx.alive()) return;
        if (p.ok !== true) return void status.replaceChildren(K.alert(K.up((p.problems || []).join(' · ') || 'REFUSED')));
        status.replaceChildren();
        sign(ctx, { title: 'Collect', verb: 'COLLECT', rows: [...(p.coins || []).map(c => ['COLLECTS', amount(c.amount, c), 'primary']), ['INTO', 'YOUR VAULT']],
          sign: async () => { await S.collectRetained({ operator: me, player: me, preview: p }, ctx.alive); return { message: 'COLLECTED' }; } });
      }, e => { if (ctx.alive()) status.replaceChildren(K.failed(e)); });
    }
    /* One rule for what sends: the row's own word from the backend. */
    /* §6: a link whose face is a short verb is named by what it acts on ("Send bleep"). */
    const moves = a => (a.retained ? K.name(K.link('COLLECT', collect), 'Collect ' + nameOf(a).toLowerCase() + ' at your key') : a.denom === 'ore' ? K.link('REFINE TO MOVE', '#assets/ore', 'hint')
      : a.sendable ? K.name(K.link('SEND', '#assets/send/asset/' + encodeURIComponent(a.denom)), 'Send ' + nameOf(a).toLowerCase()) : K.L('STAYS', 'hint'));
    /* A guild's token says whose it is by the guild's NAME (the id on the title), in whatever letters it is written. */
    const assetCell = a => {
      if (a.retained || !a.guild_id) return nameOf(a) + (a.retained ? ' · AT YOUR KEY' : '');
      const gname = ((inv.denoms || {})[a.denom] || {}).guild_name, line = K.tight(K.L(nameOf(a)), K.L('·', 'hint'), anyName(gname && gname !== 'chain' ? gname : a.guild_id, 'hint'));
      line.title = nameOf(a) + ' · ' + (gname ? gname + ' · ' : '') + a.guild_id;
      return line;
    };
    const yours = assets.length ? K.table([['ASSET', 28], ['AMOUNT', 32], ['IN ALPHA', 18], ['MOVES', 22]], assets.map(a => [
      assetCell(a), amount(a.amount, a, a.denom === 'ualpha' && !a.retained ? 'primary' : null), inAlpha(a.amount, a.denom, banks), moves(a)]))
      : K.empty('NOTHING HELD');
    /* §4: the page is long (five sections). What is held leads it in one row of tiles, and each section is one press
       away: nothing that matters is only below the fold.
       D1: LIQUID is what can be spent now; what is in reactors comes back; what went into generators is spent. */
    const liquid = assets.find(a => a.denom === 'ualpha' && !a.retained);
    const ownInf = inf && !inf.unread && Array.isArray(inf.infusions) ? inf.infusions.filter(h => h.player_id === me && Number(h.fuel_ualpha) > 0) : null;
    const repsTop = mine(roster, me);
    const anchors = [];
    const jump = (label, sec) => { if (sec) anchors.push([label, sec]); return sec; };
    const youSec = jump('YOU', flush(K.sec('YOU · ' + named(me, acct.name), yours)));
    const top = wide(K.grid(4, K.stat('LIQUID', liquid ? tile(Number(liquid.amount) / 1e6) : '—', 'IN YOUR VAULT', 'primary'),
      K.stat('IN REACTORS', ownInf ? tile(sum(ownInf.filter(h => h.reversible), 'fuel_ualpha') / 1e6) : '—', 'CAN BE TAKEN BACK'),
      K.stat('IN GENERATORS', ownInf ? tile(sum(ownInf.filter(h => !h.reversible), 'fuel_ualpha') / 1e6) : '—', 'SPENT · STAYS'),
      K.stat('ON REPLICANTS', repsTop ? tile(sum(repsTop, 'alpha_ualpha') / 1e6) : '—', repsTop ? K.num(repsTop.filter(r => Number(r.alpha_ualpha) > 0).length) + ' WITH ALPHA' : null)));
    top.classList.add('as-top');
    const jumps = K.chips(K.L('GO TO', 'hint'));
    jumps.classList.add('as-jumps');
    const out = [top, jumps, youSec, inv.bank_error ? K.failed(inv.bank_error) : null, status];

    const reps = mine(roster, me);
    if (reps) {
      const top = reps.filter(r => Number(r.alpha_ualpha) > 0).sort((a, b) => b.alpha_ualpha - a.alpha_ualpha).slice(0, 8);
      out.push(jump('REPLICANTS', flush(K.sec('REPLICANTS · ' + K.num(reps.length),
        /* Three tiles: a label over its own figure, a box each, so no value sits against the next label. */
        wide(K.grid(3, K.stat('ALPHA', tile(sum(reps, 'alpha_ualpha') / 1e6), null, 'primary'), K.stat('ORE', sum(reps, 'ore').toLocaleString('en-US')), K.stat('HOLDERS', K.num(reps.filter(r => Number(r.alpha_ualpha) > 0).length), 'WITH ALPHA'))),
        top.length ? K.table([['MOST ALPHA', 40], ['ALPHA', 26], ['ORE', 14], ['', 20]], top.map(r => [who(r.player_id, r.name), alpha(r.alpha_ualpha / 1e6), Number(r.ore || 0).toLocaleString('en-US'),
          K.name(K.link('SEND FROM', '#assets/send/from/' + r.player_id), 'Send from ' + (r.name || r.player_id))]), peopleRows(top)) : K.empty('NO ALPHA ON REPLICANTS'),
        K.tight(stamp(roster.refreshed_at_ms), K.sp(), K.link('ORE', '#assets/ore'), K.link('SWEEP', '#assets/sweep'))))));
    } else if (roster && roster.unread) out.push(K.sec('REPLICANTS', K.failed(say(roster.unread))));

    const guilds = stores.unread ? null : (stores.guilds || []).filter(g => (g.assets || []).length || Number(g.vault_ualpha) > 0);
    if (guilds && guilds.length) {
      const rows = [];
      for (const g of guilds) {
        const held = !!(g.signs_as && g.signs_as.held);
        /* A guild by its name, in whatever letters it is written (its id on the title). */
        const guildCell = () => { const a = K.el('a', 'el as-guild'); a.href = '#guild/' + g.guild_id; a.title = (g.name ? g.name + ' · ' : '') + g.guild_id; a.append(anyName(g.name || g.guild_id, 'primary')); return a; };
        const line = (a, base) => rows.push([guildCell(), amount(base, a), inAlpha(base, a.denom, banks), held ? who(g.signs_as.id, g.signs_as.label) : K.L('NO KEY HERE', 'warning'),
          held && a.sendable !== false ? K.name(K.link('SEND', '#assets/send/from/' + g.guild_id + '/asset/' + encodeURIComponent(a.denom)), 'Send ' + nameOf(a).toLowerCase() + ' from the ' + (g.name || g.guild_id) + ' treasury') : K.L('STAYS', 'hint')]);
        if (Number(g.vault_ualpha) > 0) line({ denom: 'ualpha' }, Math.round(Number(g.vault_ualpha)));
        for (const a of g.assets || []) line(a, a.amount);
      }
      out.push(jump('TREASURIES', flush(K.sec('TREASURIES · ' + guilds.length, K.table([['GUILD', 26], ['HOLDS', 26], ['IN ALPHA', 14], ['SIGNS', 22], ['', 12]], rows)))));
    } else if (stores.unread) out.push(K.sec('TREASURIES', K.failed(say(stores.unread))));

    out.push(jump('INFUSED', infusedSec(me, inv, inf)));

    /* The things that are not coins: how many, where each is run, and whether the chain lets one change hands. */
    const count = (r, list) => (r && !r.unread && Array.isArray(r[list]) ? r[list] : null);
    const n = v => (v == null ? '—' : K.num(v));
    const stations = count(subs, 'substations'), provs = count(offers, 'providers'), als = count(allocs, 'allocations'), bought = count(ags, 'bought');
    const all = roster && !roster.unread && Array.isArray(roster.rows) ? roster.rows : null;
    /* What each is, how many, and where it is run. (None of them changes hands: that was a column saying STAYS
       seven times, and is said by there being no SEND on the row.) */
    const run = (label, hash, what) => K.name(K.link(label, hash), what);
    out.push(jump('ALSO HELD', flush(K.sec('ALSO HELD', K.table([['WHAT', 34], ['HELD', 32], ['RUN IT', 34]], [
      ['STRUCTS', structs && !structs.unread ? n(structs.total) : '—', run('ROSTER', '#armada/roster', 'Structs: open the roster')],
      ['PLANETS', all ? n(all.filter(r => r.planet_id).length) : '—', K.name(K.link('MAP', () => Shell.map(acct.planet_id || me)), 'Planets: open the map')],
      ['FLEETS', all ? n(all.filter(r => r.fleet_id).length) : '—', run('ROSTER', '#armada/roster', 'Fleets: open the roster')],
      ['SUBSTATIONS', stations ? n(stations.filter(s => s.owner === me).length) : '—', run('STATIONS', '#energy/stations', 'Substations: open them')],
      ['OFFERS', provs ? n(provs.length) : '—', run('OFFERS', '#energy/offers', 'Offers: open your offers')],
      ['ALLOCATIONS', als ? K.tight(K.L(n(als.length)), K.LN(K.watts(sum(als, 'power_mw')), 'hint')) : '—', run('OPEN', '#energy/allocations', 'Allocations: open them')],
      ['RENTALS', bought ? n(bought.length) : '—', run('OFFERS', '#energy/offers', 'Rentals: open your agreements')],
    ])))));
    /* Each section is one press from the top of the page. */
    for (const [label, sec] of anchors) jumps.append(K.chip(label, false, () => { if (sec.scrollIntoView) sec.scrollIntoView({ block: 'start' }); const tag = sec.firstElementChild; if (tag) { tag.tabIndex = -1; if (tag.focus) tag.focus({ preventScroll: true }); } }));
    /* The page's own acts sit under the tiles, in reach without scrolling. */
    jumps.append(K.sp(), K.link('HISTORY', '#assets/history'), K.btn('SEND', 'primary', '#assets/send'));
    return out;
  }

  /* ── Ore ──────────────────────────────────────────────────────────────── */
  function ore(ctx) {
    ctx.load(async () => {
      const acct = await S.accountContext(), me = acct.player_id;
      const [inv, roster] = await Promise.all([soft(S.transferInventory(me)), S.rosterNow()]);
      return { me, inv, roster };
    }, ({ me, inv, roster }) => {
      const reps = mine(roster, me) || [], own = inv.unread ? null : (inv.assets || []).find(a => a.denom === 'ore');
      const fig = v => Number(v || 0).toLocaleString('en-US');
      /* One count per meaning, and the list is headed by the count it shows: who HOLDS ore (the tile's figure), who
         has ore still in the ground, or both. */
      const holds = reps.filter(r => Number(r.ore) > 0), ground = reps.filter(r => Number(r.planet_ore) > 0), either = reps.filter(r => Number(r.ore) > 0 || Number(r.planet_ore) > 0);
      const SETS = { holds: ['HOLD ORE', holds], ground: ['IN THE GROUND', ground], either: ['EITHER', either] };
      const SORTS = { ore: ['MOST ORE', (a, b) => (b.ore || 0) - (a.ore || 0) || (b.planet_ore || 0) - (a.planet_ore || 0)], ground: ['MOST IN THE GROUND', (a, b) => (b.planet_ore || 0) - (a.planet_ore || 0) || (b.ore || 0) - (a.ore || 0)],
        soon: ['REFINES SOONEST', (a, b) => (Number(a.refine_eta_s) > 0 ? a.refine_eta_s : Infinity) - (Number(b.refine_eta_s) > 0 ? b.refine_eta_s : Infinity) || (b.ore || 0) - (a.ore || 0)],
        name: ['NAME', (a, b) => String(a.name || a.player_id).localeCompare(String(b.name || b.player_id))] };
      const PER = 25;
      let set = holds.length || !ground.length ? 'holds' : 'ground', sort = 'ore', q = '', page = 0;
      const list = K.col(); list.classList.add('sx-gap'); list.style.minWidth = '0'; list.style.alignSelf = 'stretch';
      const head = K.L('', 'hint');
      function paint() {
        const rows = SETS[set][1].filter(r => !q || String(r.name || '').toLowerCase().includes(q) || r.player_id === q).sort(SORTS[sort][1]);
        const pages = Math.max(1, Math.ceil(rows.length / PER));
        page = Math.min(page, pages - 1);
        const shown = rows.slice(page * PER, page * PER + PER);
        /* The chip under it already says which set and how many: the line beside the find field speaks only when a
           search has narrowed it ("12 OF 2,062"). */
        head.textContent = q ? K.num(rows.length) + ' OF ' + K.num(SETS[set][1].length) : '';
        /* REFINES IN is a column only when some row in the set has a time to say (with Harvest off none does). Ore
           moves only by being refined: that is said once, on the YOUR ORE tile, not on every row. */
        const timed = rows.some(r => Number(r.refine_eta_s) > 0);
        const cols = timed ? [['REPLICANT', 40], ['ORE', 18], ['IN THE GROUND', 22], ['REFINES IN', 20]] : [['REPLICANT', 46], ['ORE', 24], ['IN THE GROUND', 30]];
        K.put(list, shown.length ? K.table(cols, shown.map(r => [who(r.player_id, r.name), K.L(fig(r.ore), Number(r.ore) > 0 ? 'primary' : null), fig(r.planet_ore),
          ...(timed ? [Number(r.refine_eta_s) > 0 ? K.span(r.refine_eta_s) : '—'] : [])]), { ...peopleRows(shown), label: 'Ore by replicant' }) : K.empty(q ? 'NO REPLICANT' : 'NO ORE HELD'),
        rows.length > PER ? K.row(K.L(K.num(page * PER + 1) + '–' + K.num(page * PER + shown.length) + ' OF ' + K.num(rows.length), 'hint'), K.sp(),
          page > 0 ? K.link('PREVIOUS', () => { page--; paint(); }) : null, page < pages - 1 ? K.link('NEXT', () => { page++; paint(); }) : null) : null);
      }
      paint();
      const sec = flush(K.sec('ORE', K.row(head, K.sp(), K.entry('Find a replicant', 'NAME OR ID', '', v => { q = v.trim().toLowerCase(); page = 0; paint(); })),
        K.chips(K.L('SHOW', 'hint'), ...pick(Object.entries(SETS).map(([id, [label, rows]]) => [id, label + ' · ' + K.num(rows.length)]), set, v => { set = v; page = 0; paint(); }).childNodes),
        K.chips(K.L('ORDER', 'hint'), ...pick(Object.entries(SORTS).map(([id, [label]]) => [id, label]), sort, v => { sort = v; page = 0; paint(); }).childNodes), list));
      return [K.grid(3, K.stat('YOUR ORE', own ? fig(own.amount) : '—', 'REFINE TO MOVE'), K.stat('ON REPLICANTS', fig(sum(reps, 'ore')), K.num(holds.length) + ' HOLD ORE', 'primary'),
        K.stat('IN THE GROUND', fig(sum(reps, 'planet_ore')), K.num(ground.length) + ' PLANETS')), sec,
      K.row(stamp(roster.refreshed_at_ms), K.sp(), K.btn('HARVEST ORDER', 'secondary', '#armada/orders/harvest'), K.btn('SWEEP ALPHA', 'primary', '#assets/sweep'))];
    }, 'READING ORE');
  }

  /* ── Sweep ────────────────────────────────────────────────────────────── */
  function sweep(ctx) {
    ctx.load(async () => {
      const acct = await S.accountContext(), me = acct.player_id;
      const [settings, latest, lines] = await Promise.all([soft(S.orderSettings('sweep')), soft(S.latestSweep(me)), soft(S.orderActivity('Sweep'))]);
      const args = settings.unread ? null : { to_owner_id: me, keep_reserve: settings.keep_reserve_alpha, min_send: settings.min_send_alpha, min_charge: settings.min_charge, include_bait: settings.include_bait === true };
      const dry = args ? await soft(S.sweepPreview(null, args)) : { unread: settings.unread };
      return { me, settings, latest, lines, args, dry };
    }, d => drawSweep(ctx, d), 'READING THE SWEEP');
    let off = null, gone = false;
    ctx.cleanup(() => { gone = true; if (off) off(); });
    Promise.resolve(S.sweepEvents(name => { if (name === 'board-mass-done' && ctx.alive()) ctx.refresh(); })).then(f => { if (gone) f(); else off = f; }).catch(() => {});
  }
  function drawSweep(ctx, { me, settings, latest, lines, args, dry }) {
    const entries = dry.unread ? [] : dry.entries || [], skipped = dry.unread ? [] : dry.skipped || [], status = K.col();
    const auto = K.chk('SWEEP BY ITSELF', !settings.unread && settings.enabled, on => {
      const box = auto.querySelector('input');
      box.disabled = true;
      S.saveOrderSettings('sweep', me, settings, { ...settings, enabled: on }, ctx.alive).then(() => { if (ctx.alive()) ctx.refresh(); }, e => { if (!ctx.alive()) return; box.disabled = false; box.checked = !on; status.replaceChildren(K.failed(e)); });
    });
    if (settings.unread) auto.querySelector('input').disabled = true;
    /* With nothing over the line the act is shut, and its face says so: a shut button that still read SWEEP NOW looked live. */
    const go = K.btn(!dry.unread && !entries.length ? 'NOTHING TO SWEEP' : 'SWEEP NOW', 'primary', () => sign(ctx, {
      title: 'Sweep', verb: 'SWEEP',
      rows: [['READY', alpha(dry.total_alpha, 'primary')], ['FROM', K.num(entries.length) + (entries.length === 1 ? ' REPLICANT' : ' REPLICANTS')], ['KEEPS BACK', K.tight(K.alpha(args.keep_reserve), K.L('EACH', 'hint'))], ['TO', 'YOU ' + me]],
      sign: async () => { const r = await S.sweepNow(null, args, entries); return { message: 'SWEEPING ' + (r.accepted == null ? entries.length : r.accepted) + (r.skipped_stale ? ' · ' + r.skipped_stale + ' STALE' : '') }; },
    }), !entries.length);
    const ready = K.sec('READY', dry.unread ? K.failed(say(dry.unread)) : [K.kv('ALPHA', alpha(dry.total_alpha, entries.length ? 'primary' : null)), K.kv('FROM', K.num(entries.length) + ' OF ' + K.num(entries.length + skipped.length)),
      K.kv('KEEPS BACK', K.tight(K.alpha(args.keep_reserve), K.L('EACH', 'hint'))), K.kv('SMALLEST SEND', K.alpha(args.min_send)), known(dry.roster_age_ms) ? K.kv('BALANCES READ', K.span(dry.roster_age_ms / 1000) + ' AGO') : null],
    auto, status, K.row(K.link('SWEEP ORDER', '#armada/orders/sweep'), K.sp(), go));
    const biggest = entries.slice().sort((a, b) => Number(b.amount_ualpha) - Number(a.amount_ualpha)).slice(0, 8);
    const from = flush(K.sec('FROM · ' + entries.length, biggest.length ? K.table([['REPLICANT', 50], ['SENDS', 50]], biggest.map(e => [who(e.player_id, e.name), alpha(Number(e.amount_ualpha) / 1e6)]), peopleRows(biggest)) : K.empty('NOTHING OVER THE LINE'),
      entries.length > 8 ? K.L('8 OF ' + K.num(entries.length), 'hint') : null));
    const past = lines.unread ? null : (lines.lines || []).filter(l => /swept/i.test(l.words || '')).slice(0, 6);
    return [K.grid(2, ready, from), lastSweep(latest),
      flush(K.sec('SWEPT BY THE ORDER', past && past.length ? past.map(l => K.tight(K.L(K.ago(l.t_ms) + ' AGO', 'hint'), logLine(l.words))) : lines.unread ? K.failed(say(lines.unread)) : K.empty('NO SWEEPS RECORDED')))];
  }
  function lastSweep(latest) {
    if (!latest || latest.unread) return latest && latest.unread ? K.sec('LAST SWEEP BY HAND', K.failed(say(latest.unread))) : null;
    const failed = latest.failed_players || [];
    return flush(K.sec('LAST SWEEP BY HAND', K.kv('WHEN', K.ago(latest.started_ms) + ' AGO'), K.kv('SWEPT', alpha(latest.swept_alpha, 'primary')), K.kv('SENT', latest.ok + ' OF ' + latest.total, latest.finished ? null : 'warning'),
      failed.length ? K.table([['FAILED', 36], ['WHY', 64]], failed.slice(0, 5).map(f => [who(f.player_id, f.name), K.whole(K.up(f.reason || f.stage || '—'))])) : null));
  }

  /* ── Send ─────────────────────────────────────────────────────────────── */
  function send(ctx) {
    const arg = k => { const i = ctx.rest.indexOf(k); return i >= 0 ? ctx.rest[i + 1] || null : null; };
    ctx.load(async () => {
      const acct = await S.accountContext(), me = acct.player_id;
      const [inv, stores, roster] = await Promise.all([S.transferInventory(me), soft(S.transferStores()), soft(S.rosterNow())]);
      return { acct, me, inv, stores, roster };
      /* The route names a recipient by id alone (a player or a guild): never a name or an address a link could carry. */
    }, d => drawSend(ctx, d, { to: isId(arg('to'), 1) || isId(arg('to'), 0) ? arg('to') : null, from: arg('from'), asset: arg('asset') }), 'READING WHAT YOU HOLD');
  }
  const sendable = list => (list || []).filter(a => a.sendable && !a.retained && (big(a.amount) || 0n) > 0n);
  function drawSend(ctx, { acct, me, inv, stores, roster }, want) {
    const reps = mine(roster, me) || [];
    const you = { kind: 'you', id: me, label: 'YOU ' + me, assets: sendable(inv.assets) };
    const vaults = stores.unread ? [] : (stores.guilds || []).filter(g => g.signs_as && g.signs_as.held).map(g => ({ kind: 'treasury', id: g.guild_id, name: g.name || g.guild_id, label: K.up(g.name || g.guild_id) + ' TREASURY', signs: g.signs_as,
      assets: sendable([...(Number(g.vault_ualpha) > 0 ? [{ denom: 'ualpha', amount: String(Math.round(Number(g.vault_ualpha))), sendable: true }] : []), ...(g.assets || []).map(a => ({ ...a, sendable: a.sendable !== false }))]) })).filter(h => h.assets.length);
    const repHolder = r => ({ kind: 'replicant', id: r.player_id, label: named(r.player_id, r.name), assets: null });
    let from = you, denom = null, text = '', to = null, preview = null, plan = null;
    /* Each part of the form takes the width of its box. */
    const part = () => { const c = K.col(); c.style.alignSelf = 'stretch'; c.style.minWidth = '0'; return c; };
    const heldSec = part(), fromBody = part(), toEcho = part(), toBody = part(), facts = part(), status = part(), assetRow = part();
    const go = K.btn('SEND', 'primary', submit, true);
    go.style.alignSelf = 'stretch';
    const amt = K.entry('Amount', 'AMOUNT', '', v => { text = v; changed(); });
    const asset = () => (from.assets || []).find(a => a.denom === denom) || null;
    /* (A send spends no charge on this chain: neither send handler discharges, and a send is not one of the ante's
       charge messages. The form and the ticket say nothing about charge.) */

    /* The preview follows the form: the last answer wins. */
    let seq = 0, timer = null;
    ctx.cleanup(() => { seq = -1; clearTimeout(timer); });
    function changed() {
      if (seq < 0) return;
      const mineSeq = ++seq, a = asset(), base = a ? baseOf(text, expOf(a)) : null;
      clearTimeout(timer);
      preview = null; plan = null;
      K.disable(go, true);
      status.replaceChildren();
      const left = a && base != null ? (big(a.amount) || 0n) - base : null;
      K.put(facts, a ? K.kv('HELD', amount(a.amount, a)) : null, left != null ? K.kv('AFTER', amount(left.toString(), a, left < 0n ? 'destructive' : 'primary')) : null);
      K.put(go, 'SEND');
      if (a && base != null && to) K.put(go, 'SEND ', bare(amount(base.toString(), a)), ' TO ' + K.up(to.name || to.id || 'ADDRESS'));
      if (!a || base == null || !to || left < 0n) { if (left != null && left < 0n) status.replaceChildren(K.alert('MORE THAN IS HELD')); return; }
      const row = [{ player: to.to, amount: Number(base) }];
      const mk = from.kind === 'treasury' ? { act: 'guild_send', args: { guild: from.id, denom: a.denom, to: row } } : { act: 'send', args: { from: from.id, denom: a.denom, to: row } };
      status.replaceChildren(K.loading('CHECKING'));
      timer = setTimeout(async () => {
        try {
          const p = await S.previewTransfer(mk.act, mk.args);
          if (mineSeq !== seq || !ctx.alive()) return;
          if (p.refusal || p.none_held) return void status.replaceChildren(K.alert(K.up((p.refusal && p.refusal.words) || 'NO HELD KEY CAN SIGN THIS')));
          preview = p; plan = mk;
          K.put(status, K.kv('SIGNS', K.up(p.signs_words || '—')), K.kv('SIGNS AS', K.up((p.signs_as && p.signs_as.words) || from.label)));
          K.disable(go, false);
        } catch (e) { if (mineSeq === seq && ctx.alive()) status.replaceChildren(K.failed(e)); }
      }, 220);
    }
    /* A label's children without the label's own face (a button already has one). */
    const bare = node => { node.className = node.classList.contains('sx-alpha') ? 'sx-alpha' : ''; return node; };
    function submit() {
      const p = preview, mk = plan, a = asset(), base = baseOf(text, expOf(a)), left = (big(a.amount) || 0n) - base;
      if (!p || !mk) return;
      sign(ctx, {
        title: (p.plan && p.plan.label) || 'Send', verb: 'SEND',
        rows: [['TO', named(to.id, to.name) === '—' ? K.up(to.address || to.to) : named(to.id, to.name), 'primary'], to.guild_name ? ['GUILD', anyName(to.guild_name)] : null, to.address || to.vault ? ['ADDRESS', clipMid(to.address || to.vault)] : null,
          ['FROM', from.label], ['AMOUNT', amount(base.toString(), a, 'primary')], ['LEAVES', amount(left.toString(), a)],
          ['SIGNS', p.signs_words || '—'], ['SIGNS AS', (p.signs_as && p.signs_as.words) || from.label]].filter(Boolean),
        sign: async () => { const r = await S.sendTransfer({ act: mk.act, args: mk.args, preview: p, operator: me }, ctx.alive); if (!r || r.ok !== true) throw Error((r && r.refusal && r.refusal.words) || 'Not confirmed.'); return { message: (r.result && r.result.words) || 'SENT' }; },
      });
    }
    const clipMid = s => (String(s).length > 22 ? String(s).slice(0, 12) + '…' + String(s).slice(-6) : String(s));

    /* What the chosen holder can send. */
    function paintAssets() {
      const list = from.assets;
      if (!list) return void K.put(assetRow, K.loading('READING'));
      if (!list.some(a => a.denom === denom)) denom = list.length ? list[0].denom : null;
      K.put(assetRow, list.length ? pick(list.map(a => [a.denom, nameOf(a)]), denom, v => { denom = v; changed(); }) : K.empty('NOTHING TO SEND'));
      changed();
    }
    async function setFrom(h) {
      from = h;
      paintFrom();
      paintAssets();
      if (h.assets) return;
      try {
        const got = await S.transferInventory(h.id);
        if (!ctx.alive() || from !== h) return;
        h.assets = sendable(got.assets);
      } catch (e) { if (ctx.alive() && from === h) { h.assets = []; K.put(assetRow, K.failed(e)); } return; }
      paintAssets();
    }
    let fromTab = 'you';
    const fromTabs = pick([['you', 'YOU'], ['replicant', 'REPLICANT · ' + K.num(reps.length)], ['treasury', 'TREASURY · ' + vaults.length]], fromTab, v => { fromTab = v; if (v === 'you') setFrom(you); else paintFrom(); });
    function paintFrom() {
      /* A treasury by its guild's name, in whatever letters it is written. */
      const tname = (h, tone) => K.tight(anyName(h.name, tone), K.L('TREASURY', tone));
      const head = K.kv('FROM', from.kind === 'treasury' ? tname(from, 'primary') : from.label, 'primary');
      if (fromTab === 'treasury') return void K.put(fromBody, head, vaults.length ? vaults.map(h => { const a = act('', () => setFrom(h)); a.replaceChildren(tname(h, from === h ? 'primary' : 'accent')); a.title = h.name + ' treasury · ' + h.id; return K.tight(a, K.sp(), K.L(K.up(h.signs.label || h.signs.id), 'hint')); }) : K.empty('NO TREASURY KEY HELD'));
      if (fromTab === 'replicant') {
        /* Everyone who holds Alpha is on the list (it scrolls inside its box), richest first; the field finds any
           replicant by name or id, with or without Alpha. */
        const holders = reps.filter(r => Number(r.alpha_ualpha) > 0).sort((a, b) => (b.alpha_ualpha || 0) - (a.alpha_ualpha || 0));
        const list = K.col(), count = K.L('', 'hint'), show = q => {
          const hits = q ? reps.filter(r => (r.name || '').toLowerCase().includes(q) || r.player_id === q).sort((a, b) => (b.alpha_ualpha || 0) - (a.alpha_ualpha || 0)) : holders;
          count.textContent = q ? K.num(hits.length) + ' OF ' + K.num(reps.length) : K.num(holders.length) + ' WITH ALPHA · OF ' + K.num(reps.length);
          K.put(list, hits.length ? hits.slice(0, 60).map(r => K.tight(act(named(r.player_id, r.name), () => setFrom(repHolder(r)), from.id === r.player_id ? 'primary' : 'accent'), K.sp(), alpha((r.alpha_ualpha || 0) / 1e6, 'hint'))) : K.empty(q ? 'NO REPLICANT' : 'NO ALPHA ON REPLICANTS'),
            hits.length > 60 ? K.L(K.num(hits.length - 60) + ' MORE · FIND BY NAME', 'hint') : null);
        };
        list.classList.add('as-list');
        show('');
        return void K.put(fromBody, head, K.entry('Find a replicant', 'FIND · NAME OR ID', '', v => show(v.trim().toLowerCase())), count, list);
      }
      K.put(fromBody, head);
    }

    /* Who it goes to: found as it is typed, picked from a list, and echoed back in full. */
    function choose(hit) {
      to = hit;
      K.put(toEcho, K.kv('TO', act(named(hit.id, hit.name) === '—' ? 'OUTSIDE ADDRESS' : named(hit.id, hit.name, yours(hit.id)), () => hit.id && Shell.dossier(hit.id), 'primary')),
        hit.guild_name || hit.guild_id ? K.kv('GUILD', anyName(hit.guild_name || hit.guild_id)) : null, hit.kind ? K.kv('KIND', K.up(hit.kind)) : null,
        hit.address || hit.vault ? K.kv(hit.address ? 'ADDRESS' : 'VAULT', (() => { const l = K.L(clipMid(hit.address || hit.vault)); l.title = hit.address || hit.vault; return l; })()) : null,
        K.tight(K.sp(), K.link('CHANGE', () => { to = null; toEcho.replaceChildren(K.empty('NOBODY CHOSEN')); changed(); })));
      changed();
    }
    const yours = id => reps.some(r => r.player_id === id);
    const hitRow = h => K.tight(act(named(h.id, h.name) === '—' ? K.up(h.address || h.to) : named(h.id, h.name, yours(h.id)), () => choose(h)), K.sp(), anyName(h.guild_name || h.guild_id || h.kind || '', 'hint'),
      /* A person in a picker: the name picks them; the row still ends with their doors. */
      h.kind === 'player' && isId(h.id, 1) && h.id !== me ? K.add(K.el('span', 'sx-doors'), [K.personDoors(h.id, h.planet_id, h.name)]) : null);
    const playerHit = (id, name, guild, planet) => ({ kind: 'player', id, name, planet_id: planet || null, guild_id: guild || null, guild_name: guild && guild === acct.guild_id ? acct.guild_name || null : null, to: id });
    let lookSeq = 0, lookTimer = null;
    ctx.cleanup(() => clearTimeout(lookTimer));
    const tabs = {
      find() {
        const list = K.col();
        const look = q => {
          const my = ++lookSeq;
          clearTimeout(lookTimer);
          if (!q) return void list.replaceChildren();
          list.replaceChildren(K.loading('LOOKING'));
          lookTimer = setTimeout(async () => {
            try {
              const r = await S.sendLookup(q), hits = (r && r.hits) || [];
              if (my !== lookSeq || !ctx.alive()) return;
              if (!hits.length) return void list.replaceChildren(K.L(K.up((r && r.why) || 'NOBODY FOUND'), 'warning'));
              K.put(list, hits.slice(0, 6).map(hitRow), hits.length > 6 ? K.L((hits.length - 6) + ' MORE', 'hint') : null);
              if (hits.length === 1) choose(hits[0]);
            } catch (e) { if (my === lookSeq && ctx.alive()) list.replaceChildren(K.failed(e)); }
          }, 250);
        };
        const field = K.entry('To', 'NAME, ID OR ADDRESS', '', v => look(v.trim()));
        K.put(toBody, field, list);
        return field;
      },
      replicants() {
        const list = K.col(), show = q => K.put(list, (() => {
          const hits = reps.filter(r => !q || (r.name || '').toLowerCase().includes(q) || r.player_id === q).slice(0, 7);
          return hits.length ? hits.map(r => hitRow(playerHit(r.player_id, r.name, acct.guild_id, r.planet_id))) : K.empty('NO REPLICANT');
        })());
        show('');
        K.put(toBody, K.entry('Find a replicant', 'NAME OR ID', '', v => show(v.trim().toLowerCase())), list);
      },
      guild() {
        if (!isId(acct.guild_id, 0)) return void K.put(toBody, K.empty('NOT IN A GUILD'));
        const list = K.col(K.loading('READING MEMBERS'));
        K.put(toBody, list);
        S.guildMembers(acct.guild_id).then(g => {
          if (!ctx.alive() || tab !== 'guild') return;
          const members = (g.members || []).filter(m => m.player_id !== me), show = q => K.put(list, (() => {
            const hits = members.filter(m => !q || (m.name || '').toLowerCase().includes(q) || m.player_id === q).slice(0, 7);
            return hits.length ? hits.map(m => hitRow(playerHit(m.player_id, m.name, acct.guild_id, m.planet_id))) : K.empty('NO MEMBER');
          })());
          K.put(toBody, K.entry('Find a member', 'NAME OR ID · ' + K.num(members.length), '', v => show(v.trim().toLowerCase())), list);
          show('');
        }, e => { if (ctx.alive() && tab === 'guild') list.replaceChildren(K.failed(e)); });
      },
      recent() {
        const list = K.col(K.loading('READING'));
        K.put(toBody, list);
        S.feed({ limit: 400 }).then(f => {
          if (!ctx.alive() || tab !== 'recent') return;
          const seen = new Map();
          for (const l of f.lines || []) if (/^sent\b/i.test(l.words || '')) for (const r of l.refs || []) if (r.kind === 'player' && isId(r.id, 1) && r.id !== me && !seen.has(r.id)) seen.set(r.id, { ...playerHit(r.id, r.label, null), t: l.t_ms });
          const hits = [...seen.values()].slice(0, 7);
          K.put(list, hits.length ? hits.map(h => K.tight(act(named(h.id, h.name, yours(h.id)), () => choose(h)), K.sp(), K.L(K.ago(h.t) + ' AGO', 'hint'))) : K.empty('NOBODY YET'));
        }, e => { if (ctx.alive() && tab === 'recent') list.replaceChildren(K.failed(e)); });
      },
    };
    let tab = 'find';
    const toTabs = pick([['find', 'FIND'], ['replicants', 'MY REPLICANTS'], ['guild', 'MY GUILD'], ['recent', 'RECENT']], tab, v => { tab = v; tabs[v](); });

    /* The route can name the recipient, the holder and the asset. */
    toEcho.append(K.empty('NOBODY CHOSEN'));
    const field = tabs.find();
    if (want.to) {
      const rep = reps.find(r => r.player_id === want.to);
      if (rep) choose(playerHit(rep.player_id, rep.name, acct.guild_id));
      else {
        toEcho.replaceChildren(K.loading('FINDING ' + K.up(want.to)));
        S.sendLookup(want.to).then(r => {
          if (!ctx.alive() || to) return;
          const hits = (r && r.hits) || [];
          if (hits.length === 1) choose(hits[0]);
          else { toEcho.replaceChildren(K.L(K.up((r && r.why) || (hits.length ? 'MORE THAN ONE MATCH' : 'NOBODY FOUND')), 'warning')); field.field.value = want.to; field.field.dispatchEvent(new Event('input')); }
        }, e => { if (ctx.alive()) toEcho.replaceChildren(K.failed(e)); });
      }
    }
    if (want.asset) denom = want.asset;
    const start = want.from && want.from !== me ? vaults.find(h => h.id === want.from) || (reps.find(r => r.player_id === want.from) ? repHolder(reps.find(r => r.player_id === want.from)) : null) : null;
    if (start) { fromTab = start.kind; fromTabs.set(fromTab); setFrom(start); } else { paintFrom(); paintAssets(); }

    /* CLEAR empties the form (who, what, how much, from whom) and stays on it; nothing was signed, so there is
       nothing to cancel but what was typed. */
    const clear = K.name(K.btn('CLEAR', 'secondary', () => { if (location.hash.replace(/\/$/, '') === '#assets/send') ctx.refresh(); else Shell.go('#assets/send'); }), 'Clear the send form');
    K.put(heldSec, assetRow, K.tight(amt, K.name(K.link('MAX', () => { const a = asset(); if (!a) return; amt.field.value = text = units(String(a.amount), expOf(a)).replace(/,/g, ''); changed(); }), 'Send all that is held')), facts, status, go, clear);
    clear.style.alignSelf = 'stretch';
    return K.grid(2, K.stack(K.sec('TO', toEcho), K.sec('FIND WHO', toTabs, toBody)), K.stack(K.sec('FROM', fromTabs, fromBody), K.sec('SEND', heldSec)));
  }

  /* ── History ──────────────────────────────────────────────────────────── */
  const KINDS = [['all', 'ALL'], ['sent', 'SENT'], ['received', 'RECEIVED'], ['swept', 'SWEPT'], ['mint', 'MINTED · BURNED'], ['power', 'INFUSED'], ['ore', 'ORE']];
  const POWER = ['infused', 'migrated', 'defusion_started', 'defusion_cancelled', 'defusion_completed', 'diversion_started', 'diversion_completed'], ORE = ['mined', 'refined', 'seized', 'forfeited'];
  const when = t => { const ms = Date.parse(String(t || '').replace(' ', 'T').replace(/([+-]\d\d)$/, '$1:00')); return Number.isFinite(ms) ? ms : null; };
  function history(ctx) {
    const player = isId(ctx.rest[0], 1) ? ctx.rest[0] : null, at = ctx.rest.indexOf('p'), page = at >= 0 && /^\d{1,4}$/.test(ctx.rest[at + 1] || '') ? Math.max(1, Number(ctx.rest[at + 1])) : 1;
    const base = '#assets/history' + (player ? '/' + player : '');
    ctx.load(async () => {
      const acct = await S.accountContext(), me = acct.player_id;
      const [h, ags, ended] = await Promise.all([S.inventoryHistory(player, page), player ? null : soft(S.energyAgreements(me)), player ? null : soft(S.rentalHistory(me))]);
      return { me, h, ags, ended };
    }, ({ me, h, ags, ended }) => {
      const rows = Array.isArray(h.rows) ? h.rows : [], addr = h.addresses || {}, denoms = h.denoms || {};
      /* A counterparty this install holds the key of: "Name (1-N)". */
      const ours = a => { const m = /^(.*) \((1-\d{1,9})\)$/.exec(addr[a] || ''); return m ? { name: m[1], id: m[2] } : null; };
      const kindOf = r => (r.action === 'received' && ours(r.counterparty) ? 'swept' : r.action === 'sent' || r.action === 'received' ? r.action : r.action === 'minted' || r.action === 'burned' ? 'mint' : POWER.includes(r.action) ? 'power' : ORE.includes(r.action) ? 'ore' : 'other');
      const word = r => (kindOf(r) === 'swept' ? 'SWEPT' : K.up(String(r.action || '—').replace(/_/g, ' ')));
      let kind = 'all';
      const body = K.col(); body.classList.add('sx-gap'); body.style.minWidth = '0'; body.style.alignSelf = 'stretch';
      function paint() {
        const shown = rows.filter(r => kind === 'all' || kindOf(r) === kind);
        /* D8: WHEN is the time it happened ("DEC 12 04:41"); a hundred rows that all read "1 D AGO" told nothing
           apart. How long ago, and the block, are on the cell's title. */
        const whenCell = (t, r) => { const l = K.L(t ? clockAt(t) : '—'); l.title = [t ? K.ago(t) + ' ago' : null, known(r.block_height) ? 'block ' + Number(r.block_height).toLocaleString('en-US') : null].filter(Boolean).join(' · '); return l; };
        const table = shown.length ? K.table([['WHEN', 20], ['WHAT', 20], ['AMOUNT', 30], ['WITH', 30]], shown.map(r => {
          const info = denoms[r.denom] || {}, a = { denom: r.denom, exponent: info.exponent, display_name: info.display_name }, out = r.direction === 'debit', mate = ours(r.counterparty), t = when(r.time);
          const fig = r.denom === 'ore' ? K.L(Number(r.amount_base || 0).toLocaleString('en-US') + ' ORE') : amount(r.precise === false ? Math.round(Number(r.amount_base) || 0) : r.amount_p != null ? String(r.amount_p).split('.')[0] : Math.round(Number(r.amount_base) || 0), a, out ? null : 'primary');
          const withWho = mate ? who(mate.id, mate.name) : r.counterparty ? (() => { const l = K.L(K.up(String(r.counterparty).slice(0, 10) + '…' + String(r.counterparty).slice(-4)), 'hint'); l.title = r.counterparty; return l; })() : '—';
          return [whenCell(t, r), word(r), K.tight(K.L(out ? '−' : '+', out ? 'hint' : 'primary'), fig, r.precise === false ? K.L('ABOUT', 'hint') : null), withWho];
        }), { label: 'Record of coins in and out, page ' + page }) : K.empty(rows.length ? 'NONE ON THIS PAGE' : 'NOTHING RECORDED');
        /* D8: a chip is a filter over the rows on this page; it carries no count, because the page is not the record
           (a count of the hundred rows loaded read as "INFUSED · 0" beside 85,134 Alpha infused). The foot says what
           is on the page: every row of it is shown. */
        K.put(body, K.row(pick(KINDS, kind, v => { kind = v; paint(); })),
          table,
          K.row(K.L('PAGE ' + page, 'hint'), K.L(kind === 'all' ? K.num(rows.length) + (rows.length === 1 ? ' ROW' : ' ROWS') + ' ON THIS PAGE' : K.num(shown.length) + ' OF ' + K.num(rows.length) + ' ON THIS PAGE', 'hint'), K.sp(), page > 1 ? K.link('NEWER', base + (page > 2 ? '/p/' + (page - 1) : '')) : null, h.has_more ? K.link('OLDER', base + '/p/' + (page + 1)) : null));
      }
      paint();
      const out = [K.row(K.L('RECORD OF', 'hint'), who(h.player && h.player.player_id, h.player && h.player.name, 'primary'), K.sp(), player ? K.link('YOURS', '#assets/history') : null), body];
      if (!player) {
        const perBlock = v => (known(v) ? K.tight(alpha(Number(v) / 1e6), K.L('A BLOCK', 'hint')) : K.L('—'));
        out.push(K.sec('RENT', ags && !ags.unread ? [K.kv('PAYING', perBlock(ags.spend_per_block)), K.kv('EARNING', perBlock(ags.income_per_block))] : K.failed(say(ags && ags.unread)),
          K.kv('ENDED RENTALS', ended && !ended.unread ? K.link(String((ended.rentals || []).length), '#energy/offers') : '—')));
      }
      return out;
    }, 'READING THE RECORD');
  }

  /* ── Routes ───────────────────────────────────────────────────────────── */
  function render(ctx) {
    if (ctx.sub === 'ore') return ore(ctx);
    if (ctx.sub === 'send') return send(ctx);
    if (ctx.sub === 'sweep') return sweep(ctx);
    if (ctx.sub === 'history') return history(ctx);
    return holdings(ctx);
  }
  Shell.register('assets', { about: 'Holdings, ore, send, sweep, history', subs: SUBS, render });
  /* Energy's old Vault routes come here only when this area is loaded. */
  Shell.assets = true;
})();
