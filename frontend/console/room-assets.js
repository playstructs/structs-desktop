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
  const flush = sec => { sec.classList.add('sx-flush'); return sec; };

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
  /* An amount with its unit beside it: Alpha through K.alpha, a token with its name. */
  function amount(base, a, tone) {
    if (a.denom === 'ualpha') return known(base) ? K.alpha(Number(base) / 1e6, tone, { exact: true }) : K.L('—');
    const u = units(base, expOf(a));
    return K.L(u === '—' ? u : u + ' ' + nameOf(a), tone);
  }
  /* A token amount at its guild bank's ratio (Alpha held per token minted). */
  function inAlpha(base, denom, banks) {
    if (denom === 'ualpha' || !known(base) || !banks || banks.unread) return '—';
    const bank = (banks.banks || []).find(b => b.denom === denom);
    if (!bank || !known(bank.ratio)) return '—';
    return K.alpha(Math.round(Number(base) * Number(bank.ratio)) / 1e6, 'hint', { exact: true });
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
      const [inv, stores, banks, roster, subs, offers, allocs, ags, structs] = await Promise.all([S.transferInventory(me), soft(S.transferStores()), soft(S.guildBanks()), soft(S.rosterNow()),
        soft(S.energySubstations()), soft(S.energyProviders()), soft(S.allocations()), soft(S.energyAgreements(me)), soft(S.armadaStructCount())]);
      return { acct, me, inv, stores, banks, roster, subs, offers, allocs, ags, structs };
    }, d => drawHoldings(ctx, d), 'READING HOLDINGS');
  }
  function drawHoldings(ctx, { acct, me, inv, stores, banks, roster, subs, offers, allocs, ags, structs }) {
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
    const moves = a => (a.retained ? K.link('COLLECT', collect) : a.denom === 'ore' ? K.link('REFINE TO MOVE', '#assets/ore', 'hint')
      : a.sendable ? K.link('SEND', '#assets/send/asset/' + encodeURIComponent(a.denom)) : K.L('STAYS', 'hint'));
    const yours = assets.length ? K.table([['ASSET', 28], ['AMOUNT', 32], ['IN ALPHA', 18], ['MOVES', 22]], assets.map(a => [
      nameOf(a) + (a.retained ? ' · AT YOUR KEY' : a.guild_id ? ' · ' + a.guild_id : ''), amount(a.amount, a, a.denom === 'ualpha' && !a.retained ? 'primary' : null), inAlpha(a.amount, a.denom, banks), moves(a)]))
      : K.empty('NOTHING HELD');
    const out = [flush(K.sec('YOU · ' + named(me, acct.name), yours)), inv.bank_error ? K.failed(inv.bank_error) : null, status];

    const reps = mine(roster, me);
    if (reps) {
      const top = reps.filter(r => Number(r.alpha_ualpha) > 0).sort((a, b) => b.alpha_ualpha - a.alpha_ualpha).slice(0, 8);
      out.push(flush(K.sec('REPLICANTS · ' + K.num(reps.length),
        K.grid(3, K.kv('ALPHA', K.alpha(sum(reps, 'alpha_ualpha') / 1e6, 'primary', { exact: true })), K.kv('ORE', K.link(sum(reps, 'ore').toLocaleString('en-US'), '#assets/ore')), K.kv('HOLD ALPHA', K.num(reps.filter(r => Number(r.alpha_ualpha) > 0).length))),
        top.length ? K.table([['MOST ALPHA', 40], ['ALPHA', 26], ['ORE', 14], ['', 20]], top.map(r => [who(r.player_id, r.name), K.alpha(r.alpha_ualpha / 1e6, null, { exact: true }), Number(r.ore || 0).toLocaleString('en-US'),
          K.link('SEND FROM', '#assets/send/from/' + r.player_id)]), peopleRows(top)) : K.empty('NO ALPHA ON REPLICANTS'),
        K.tight(stamp(roster.refreshed_at_ms), K.sp(), K.link('SWEEP', '#assets/sweep')))));
      out[out.length - 1].querySelector('.sx-grid').classList.add('sx-kvs');
    } else if (roster && roster.unread) out.push(K.sec('REPLICANTS', K.failed(say(roster.unread))));

    const guilds = stores.unread ? null : (stores.guilds || []).filter(g => (g.assets || []).length || Number(g.vault_ualpha) > 0);
    if (guilds && guilds.length) {
      const rows = [];
      for (const g of guilds) {
        const held = !!(g.signs_as && g.signs_as.held);
        const line = (a, base) => rows.push([act(K.up(g.name || g.guild_id), () => Shell.go('#guild/' + g.guild_id), 'primary'), amount(base, a), inAlpha(base, a.denom, banks), held ? who(g.signs_as.id, g.signs_as.label) : K.L('NO KEY HERE', 'warning'),
          held && a.sendable !== false ? K.link('SEND', '#assets/send/from/' + g.guild_id + '/asset/' + encodeURIComponent(a.denom)) : K.L('STAYS', 'hint')]);
        if (Number(g.vault_ualpha) > 0) line({ denom: 'ualpha' }, Math.round(Number(g.vault_ualpha)));
        for (const a of g.assets || []) line(a, a.amount);
      }
      out.push(flush(K.sec('TREASURIES · ' + guilds.length, K.table([['GUILD', 26], ['HOLDS', 26], ['IN ALPHA', 14], ['SIGNS', 22], ['', 12]], rows))));
    } else if (stores.unread) out.push(K.sec('TREASURIES', K.failed(say(stores.unread))));

    /* The things that are not coins: how many, where each is run, and whether the chain lets one change hands. */
    const count = (r, list) => (r && !r.unread && Array.isArray(r[list]) ? r[list] : null);
    const n = v => (v == null ? '—' : K.num(v));
    const stations = count(subs, 'substations'), provs = count(offers, 'providers'), als = count(allocs, 'allocations'), bought = count(ags, 'bought');
    const all = roster && !roster.unread && Array.isArray(roster.rows) ? roster.rows : null;
    const stays = () => K.L('STAYS', 'hint');
    out.push(flush(K.sec('ALSO HELD', K.table([['WHAT', 24], ['HELD', 18], ['CHANGES HANDS', 30], ['RUN IT', 28]], [
      ['STRUCTS', structs && !structs.unread ? n(structs.total) : '—', stays(), K.link('ROSTER', '#armada/roster')],
      ['PLANETS', all ? n(all.filter(r => r.planet_id).length) : '—', stays(), K.link('MAP', () => Shell.map(acct.planet_id || me))],
      ['FLEETS', all ? n(all.filter(r => r.fleet_id).length) : '—', stays(), K.link('ROSTER', '#armada/roster')],
      ['SUBSTATIONS', stations ? n(stations.filter(s => s.owner === me).length) : '—', stays(), K.link('GRID', '#energy/grid')],
      ['OFFERS', provs ? n(provs.length) : '—', stays(), K.link('OFFERS', '#energy/offers')],
      ['ALLOCATIONS', als ? K.tight(K.L(n(als.length)), K.LN(K.watts(sum(als, 'power_mw')), 'hint')) : '—', K.L('BY CHAIN · NO CONTROL HERE', 'hint'), K.link('GRID', '#energy/grid')],
      ['RENTALS', bought ? n(bought.length) : '—', stays(), K.link('OFFERS', '#energy/offers')],
    ]))));
    out.push(K.row(K.link('HISTORY', '#assets/history'), K.sp(), K.btn('SEND', 'primary', '#assets/send')));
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
      const holders = reps.filter(r => Number(r.ore) > 0 || Number(r.planet_ore) > 0).sort((a, b) => (b.ore || 0) - (a.ore || 0) || (b.planet_ore || 0) - (a.planet_ore || 0));
      const fig = v => Number(v || 0).toLocaleString('en-US');
      return [K.grid(3, K.stat('YOUR ORE', own ? fig(own.amount) : '—', 'REFINE TO MOVE'), K.stat('ON REPLICANTS', fig(sum(reps, 'ore')), reps.filter(r => Number(r.ore) > 0).length + ' HOLD ORE', 'primary'),
        K.stat('IN THE GROUND', fig(sum(reps, 'planet_ore')), 'THEIR PLANETS')),
      flush(K.sec('ORE · ' + holders.length, holders.length ? K.table([['REPLICANT', 32], ['ORE', 16], ['IN THE GROUND', 20], ['REFINES IN', 16], ['MOVES', 16]], holders.slice(0, 12).map(r => [who(r.player_id, r.name), K.L(fig(r.ore), Number(r.ore) > 0 ? 'primary' : null), fig(r.planet_ore),
        Number(r.refine_eta_s) > 0 ? K.span(r.refine_eta_s) : '—', K.L('REFINE TO MOVE', 'hint')]), peopleRows(holders.slice(0, 12))) : K.empty('NO ORE HELD'), holders.length > 12 ? K.L('12 OF ' + K.num(holders.length), 'hint') : null)),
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
    const go = K.btn('SWEEP NOW', 'primary', () => sign(ctx, {
      title: 'Sweep', verb: 'SWEEP',
      rows: [['READY', K.alpha(dry.total_alpha, 'primary', { exact: true })], ['FROM', entries.length + ' REPLICANTS'], ['KEEPS BACK', K.tight(K.alpha(args.keep_reserve), K.L('EACH', 'hint'))], ['TO', 'YOU ' + me], ['SENDER CHARGE', 'RESETS', 'warning']],
      sign: async () => { const r = await S.sweepNow(null, args, entries); return { message: 'SWEEPING ' + (r.accepted == null ? entries.length : r.accepted) + (r.skipped_stale ? ' · ' + r.skipped_stale + ' STALE' : '') }; },
    }), !entries.length);
    const ready = K.sec('READY', dry.unread ? K.failed(say(dry.unread)) : [K.kv('ALPHA', K.alpha(dry.total_alpha, entries.length ? 'primary' : null, { exact: true })), K.kv('FROM', entries.length + ' OF ' + (entries.length + skipped.length)),
      K.kv('KEEPS BACK', K.tight(K.alpha(args.keep_reserve), K.L('EACH', 'hint'))), K.kv('SMALLEST SEND', K.alpha(args.min_send)), known(dry.roster_age_ms) ? K.kv('BALANCES READ', K.span(dry.roster_age_ms / 1000) + ' AGO') : null],
    auto, status, K.row(K.link('SWEEP ORDER', '#armada/orders/sweep'), K.sp(), go));
    const biggest = entries.slice().sort((a, b) => Number(b.amount_ualpha) - Number(a.amount_ualpha)).slice(0, 8);
    const from = flush(K.sec('FROM · ' + entries.length, biggest.length ? K.table([['REPLICANT', 50], ['SENDS', 50]], biggest.map(e => [who(e.player_id, e.name), K.alpha(Number(e.amount_ualpha) / 1e6, null, { exact: true })]), peopleRows(biggest)) : K.empty('NOTHING OVER THE LINE'),
      entries.length > 8 ? K.L('8 OF ' + K.num(entries.length), 'hint') : null));
    const past = lines.unread ? null : (lines.lines || []).filter(l => /swept/i.test(l.words || '')).slice(0, 6);
    return [K.grid(2, ready, from), lastSweep(latest),
      flush(K.sec('SWEPT BY THE ORDER', past && past.length ? past.map(l => K.tight(K.L(K.ago(l.t_ms) + ' AGO', 'hint'), K.T(l.words))) : lines.unread ? K.failed(say(lines.unread)) : K.empty('NO SWEEPS RECORDED')))];
  }
  function lastSweep(latest) {
    if (!latest || latest.unread) return latest && latest.unread ? K.sec('LAST SWEEP BY HAND', K.failed(say(latest.unread))) : null;
    const failed = latest.failed_players || [];
    return flush(K.sec('LAST SWEEP BY HAND', K.kv('WHEN', K.ago(latest.started_ms) + ' AGO'), K.kv('SWEPT', K.alpha(latest.swept_alpha, 'primary', { exact: true })), K.kv('SENT', latest.ok + ' OF ' + latest.total, latest.finished ? null : 'warning'),
      failed.length ? K.table([['FAILED', 36], ['WHY', 64]], failed.slice(0, 5).map(f => [who(f.player_id, f.name), K.T(f.reason || f.stage || '—')])) : null));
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
    const vaults = stores.unread ? [] : (stores.guilds || []).filter(g => g.signs_as && g.signs_as.held).map(g => ({ kind: 'treasury', id: g.guild_id, label: K.up(g.name || g.guild_id) + ' TREASURY', signs: g.signs_as,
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
      K.put(facts, a ? K.kv('HELD', amount(a.amount, a)) : null, left != null ? K.kv('AFTER', amount(left.toString(), a, left < 0n ? 'destructive' : 'primary')) : null,
        a && from.kind !== 'treasury' ? K.kv('SENDER CHARGE', 'RESETS', 'warning') : null);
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
        rows: [['TO', named(to.id, to.name) === '—' ? K.up(to.address || to.to) : named(to.id, to.name), 'primary'], to.guild_name ? ['GUILD', to.guild_name] : null, to.address || to.vault ? ['ADDRESS', clipMid(to.address || to.vault)] : null,
          ['FROM', from.label], ['AMOUNT', amount(base.toString(), a, 'primary')], ['LEAVES', amount(left.toString(), a)], from.kind !== 'treasury' ? ['SENDER CHARGE', 'RESETS', 'warning'] : null,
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
      const head = K.kv('FROM', from.label, 'primary');
      if (fromTab === 'treasury') return void K.put(fromBody, head, vaults.length ? vaults.map(h => K.tight(act(h.label, () => setFrom(h), from === h ? 'primary' : 'accent'), K.sp(), K.L(K.up(h.signs.label || h.signs.id), 'hint'))) : K.empty('NO TREASURY KEY HELD'));
      if (fromTab === 'replicant') {
        const list = K.col(), show = q => {
          const hits = reps.filter(r => !q || (r.name || '').toLowerCase().includes(q) || r.player_id === q).sort((a, b) => (b.alpha_ualpha || 0) - (a.alpha_ualpha || 0)).slice(0, 6);
          K.put(list, hits.length ? hits.map(r => K.tight(act(named(r.player_id, r.name), () => setFrom(repHolder(r)), from.id === r.player_id ? 'primary' : 'accent'), K.sp(), K.alpha((r.alpha_ualpha || 0) / 1e6, 'hint', { exact: true }))) : K.empty('NO REPLICANT'));
        };
        show('');
        return void K.put(fromBody, head, K.entry('Find a replicant', 'NAME OR ID', '', v => show(v.trim().toLowerCase())), list);
      }
      K.put(fromBody, head);
    }

    /* Who it goes to: found as it is typed, picked from a list, and echoed back in full. */
    function choose(hit) {
      to = hit;
      K.put(toEcho, K.kv('TO', act(named(hit.id, hit.name) === '—' ? 'OUTSIDE ADDRESS' : named(hit.id, hit.name, yours(hit.id)), () => hit.id && Shell.dossier(hit.id), 'primary')),
        hit.guild_name || hit.guild_id ? K.kv('GUILD', K.up(hit.guild_name || hit.guild_id)) : null, hit.kind ? K.kv('KIND', K.up(hit.kind)) : null,
        hit.address || hit.vault ? K.kv(hit.address ? 'ADDRESS' : 'VAULT', (() => { const l = K.L(clipMid(hit.address || hit.vault)); l.title = hit.address || hit.vault; return l; })()) : null,
        K.tight(K.sp(), K.link('CHANGE', () => { to = null; toEcho.replaceChildren(K.empty('NOBODY CHOSEN')); changed(); })));
      changed();
    }
    const yours = id => reps.some(r => r.player_id === id);
    const hitRow = h => K.tight(act(named(h.id, h.name) === '—' ? K.up(h.address || h.to) : named(h.id, h.name, yours(h.id)), () => choose(h)), K.sp(), K.L(K.up(h.guild_name || h.guild_id || h.kind || ''), 'hint'),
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

    K.put(heldSec, assetRow, K.tight(amt, K.link('MAX', () => { const a = asset(); if (!a) return; amt.field.value = text = units(String(a.amount), expOf(a)).replace(/,/g, ''); changed(); })), facts, status, go);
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
        const table = shown.length ? K.table([['WHEN', 16], ['WHAT', 18], ['AMOUNT', 26], ['WITH', 26], ['BLOCK', 14]], shown.slice(0, 40).map(r => {
          const info = denoms[r.denom] || {}, a = { denom: r.denom, exponent: info.exponent, display_name: info.display_name }, out = r.direction === 'debit', mate = ours(r.counterparty), t = when(r.time);
          const fig = r.denom === 'ore' ? K.L(Number(r.amount_base || 0).toLocaleString('en-US') + ' ORE') : amount(r.precise === false ? Math.round(Number(r.amount_base) || 0) : r.amount_p != null ? String(r.amount_p).split('.')[0] : Math.round(Number(r.amount_base) || 0), a, out ? null : 'primary');
          const withWho = mate ? who(mate.id, mate.name) : r.counterparty ? (() => { const l = K.L(K.up(String(r.counterparty).slice(0, 10) + '…' + String(r.counterparty).slice(-4)), 'hint'); l.title = r.counterparty; return l; })() : '—';
          return [t ? K.ago(t) + ' AGO' : '—', word(r), K.tight(K.L(out ? '−' : '+', out ? 'hint' : 'primary'), fig, r.precise === false ? K.L('ABOUT', 'hint') : null), withWho, known(r.block_height) ? Number(r.block_height).toLocaleString('en-US') : '—'];
        })) : K.empty(rows.length ? 'NONE ON THIS PAGE' : 'NOTHING RECORDED');
        K.put(body, K.row(pick(KINDS.map(([id, label]) => [id, label + (id === 'all' ? '' : ' · ' + rows.filter(r => kindOf(r) === id).length)]), kind, v => { kind = v; paint(); })),
          table, shown.length > 40 ? K.L('40 OF ' + shown.length + ' ON THIS PAGE', 'hint') : null,
          K.row(K.L('PAGE ' + page, 'hint'), K.L(rows.length + ' ROWS', 'hint'), K.sp(), page > 1 ? K.link('NEWER', base + (page > 2 ? '/p/' + (page - 1) : '')) : null, h.has_more ? K.link('OLDER', base + '/p/' + (page + 1)) : null));
      }
      paint();
      const out = [K.row(K.L('RECORD OF', 'hint'), who(h.player && h.player.player_id, h.player && h.player.name, 'primary'), K.sp(), player ? K.link('YOURS', '#assets/history') : null), body];
      if (!player) {
        const perBlock = v => (known(v) ? K.tight(K.alpha(Number(v) / 1e6, null, { exact: true }), K.L('A BLOCK', 'hint')) : K.L('—'));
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
