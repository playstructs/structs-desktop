/* Structs Desktop — assets: everything the player holds, and every way it moves.
 *
 * Routes (all under #assets):
 *   holdings                              every coin by holder (you, replicants, founders' treasuries), and the other things held
 *   ore                                   ore on replicants and in the ground; ore moves only by being refined
 *   send[/to/<id>][/from/<id>][/asset/<denom>]   send: to several in one signature, with stance; every coin; outside the game
 *   sweep                                 collect Alpha from replicants
 *   history[/1-N][/p/<page>]              the record of coins in and out: names, raids by name and planet, work done for you, the in/out chart, SEND AGAIN / BACK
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
  /* The label face draws ASCII only: an accented letter is written plain ("Burocracia Galáctica" → BUROCRACIA
     GALACTICA); a name in any other letters (Hangul "우주상사") is set whole in the reading face, in its own case, the way Guild draws one (written here; the kit has no such builder). */
  const PIXEL = /^[\u0020-\u007E\u2010-\u2027]*$/;
  function anyName(name, tone) {
    const text = String(name == null ? '' : name), plain = K.fold(text);
    /* An accent has a plain letter (K.fold: "Galáctica" → "GALACTICA"): only other scripts leave the pixel face. */
    if (PIXEL.test(plain)) return K.L(K.up(plain), tone);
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
  const plural = text => String(text == null ? '' : text).replace(/(\d[\d,.]*)(\s*(?:\u00b5g|mg|kg|Mg|g)?\s+)((?:[A-Za-z/:'-]+ ){0,2}?)([A-Za-z]+)\((s|es)\)/g, (m, n, gap, mid, word, tail) => n + gap + mid + word + (Number(n.replace(/,/g, '')) === 1 ? '' : tail)).replace(/\((s|es)\)/g, '$1');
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
  function baseOf(text, exp, a) {
    /* Alpha is typed in grams and may carry its unit ("1.5kg", "250mg"): read exactly by StructsUnits.parseGrams. */
    if (a && a.denom === 'ualpha' && window.StructsUnits && /[a-z\u00b5\u03bc]\s*$/i.test(String(text || '').trim())) { const u = window.StructsUnits.parseGrams(text); return u != null && u > 0 ? BigInt(u) : null; }
    const m = /^(\d+)(?:\.(\d+))?$/.exec(String(text).trim().replace(/,/g, ''));
    if (!m || (m[2] || '').length > exp) return null;
    const n = BigInt(m[1]) * 10n ** BigInt(exp) + BigInt((m[2] || '').padEnd(exp, '0') || '0');
    return n > 0n && n <= BigInt(Number.MAX_SAFE_INTEGER) ? n : null;
  }
  const big = v => { try { return BigInt(typeof v === 'string' ? v : Math.round(Number(v))); } catch (e) { return null; } };
  const expOf = a => (a.denom === 'ualpha' ? 6 : Number.isInteger(a.exponent) ? a.exponent : /^u/.test(a.denom || '') ? 6 : 0);
  const tokenOf = denom => { const g = /^uguild\.(0-\d{1,9})$/.exec(denom || ''); return g ? 'TOKEN ' + g[1] : K.up(denom || '—'); };
  const nameOf = a => (a.denom === 'ualpha' ? 'ALPHA' : K.up(a.display_name || a.guild_tag || tokenOf(a.denom)));
  /* Alpha (in Alpha) through K.alpha. A tile, a table cell, a line on the page is a reading ("211.76kg": two decimals,
     truncated, the exact figure on its title); a ticket's amounts and its LEAVES line are exact (exactA). */
  const alpha = (v, tone) => K.alpha(v, tone);
  const exactA = (v, tone) => K.alpha(v, tone, { exact: true });
  /* The same figure for a stat's display face: no label face of its own. */
  const face = node => { node.className = node.classList.contains('sx-alpha') ? 'sx-alpha' : ''; return node; };
  /* Alpha on a tile's display face: always the reading, like its siblings ("92.92kg", never "92,923g"); the exact
     figure is on its title. */
  const tile = v => face(alpha(v));
  /* An amount with its unit beside it, exact (a ticket's rows): Alpha through K.grams, a token with its name. */
  function amount(base, a, tone) {
    if (a.denom === 'ualpha') return known(base) ? K.grams(base, tone, { exact: true }) : K.L('—');
    const u = units(base, expOf(a));
    return K.L(u === '—' ? u : u + ' ' + nameOf(a), tone);
  }
  /* The same in a table cell: Alpha is a reading (the exact figure on its title); a token keeps its figure. */
  function readingOf(base, a, tone) {
    return a.denom === 'ualpha' ? (known(base) ? K.grams(base, tone) : K.L('—')) : amount(base, a, tone);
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
  /* What an infusion went into: a generator by its struct type, a reactor by its name. */
  const intoWords = h => {
    const m = /^(\d{1,2}-\d{1,9}) · (.+)$/.exec(String(h.destination_label || '')), raw = m ? m[2] : '';
    return h.destination_type === 'reactor' ? 'REACTOR' + (raw ? ' ' + K.up(raw) : '') : K.structName(raw || 'struct');
  };
  /* ── D2: TAKE BACK and INFUSE in place, over Assets (ReactorDefuse, ReactorInfuse, StructGeneratorInfuse) ──────────
     The backend's own estimate follows the amount (mcp_infusion_preview; a generator's from the ticket preview), and
     what signs is exactly what was estimated (S.changeInfusion re-reads it and refuses a changed one). */
  const wattsOf = (mw, t) => (known(mw) ? K.LN(K.watts(mw), t) : K.L('—'));
  const signedWatts = (mw, t) => (known(mw) ? K.tight(K.L(Number(mw) < 0 ? '−' : '+', 'hint'), K.LN(K.watts(Math.abs(Number(mw))), t)) : K.L('—'));
  const share = v => (known(v) ? (Number(v) * 100).toFixed(1).replace(/\.0$/, '') + '%' : '—');
  /* A preview that follows an amount: asked a moment after the last change, only the newest answer drawn. */
  function follow(read, draw) {
    let turn = 0, timer = null;
    return now => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        const mine = ++turn;
        let x = null, err = null;
        try { x = await read(); } catch (e) { err = e; }
        if (mine === turn) draw(x, err);
      }, now ? 0 : 220);
    };
  }
  function defuseTicket(ctx, me, d, h) {
    const held = Math.max(0, Number(h.fuel_ualpha) - (Number(h.defusing_ualpha) || 0)), most = Math.floor(held / 1e6), name = intoWords(h);
    let amount = most, p = null;
    const live = K.col(), status = K.col();
    const plan = () => ({ op: 'defuse', operator: me, holder: h.player_id, address: h.address, reactor: h.destination_id, target: null, amount: Math.round(amount * 1e6) });
    const run = follow(() => { p = null; if (!(amount > 0)) return null; K.put(status, K.loading('CHECKING')); return S.previewInfusion(plan()); }, (x, err) => {
      if (err) { K.put(live); return void K.put(status, K.failed(err)); }
      if (!x) { K.put(live); return void K.put(status); }
      p = x.ok === true ? x : null;
      const f = x.facts || {};
      K.put(live, K.kv('POWER', K.tight(wattsOf(f.capacity_mw), K.L('→', 'hint'), wattsOf(f.capacity_after_mw, 'warning'))), K.kv('HEADROOM', wattsOf(f.headroom_after_mw, Number(f.headroom_after_mw) < 0 ? 'destructive' : 'primary')),
        K.kv('BACK IN', known(f.cooldown_secs) ? K.span(f.cooldown_secs) : known(d.unbonding_secs) ? K.span(d.unbonding_secs) : '—'), K.kv('MEANWHILE', 'GIVES NOTHING'), K.kv('UNTIL THEN', 'CAN KEEP IT IN'));
      K.put(status, x.ok !== true ? K.alert(K.up(x.refusal || 'REFUSED')) : null, ...(x.warnings || []).map(w => K.alert(K.up(w), 'warning')));
    });
    const f = K.field('Alpha to take back', amount, v => { amount = Math.max(0, Math.round(v)); run(); }, 0, most);
    const setA = n => { f.field.value = n; f.field.dispatchEvent(new Event('input')); };
    run(true);
    return sign(ctx, { title: 'DEFUSE FROM ' + name, verb: 'DEFUSE', tone: 'destructive', w: 380,
      rows: [['TAKE BACK', K.col(f, K.chips(K.chip('ALL OF IT · ' + K.num(most), false, () => setA(most)), K.chip('HALF', false, () => setA(Math.floor(most / 2)))))], ['FROM', name + ' · ' + h.destination_id], ['', live], ['', status]],
      sign: async () => {
        if (!p) throw Error('Nothing to sign yet.');
        const res = await S.changeInfusion({ ...plan(), preview: p });
        return { message: 'DEFUSE SENT' + (res && res.tx && res.tx !== '(pending)' ? '' : ' · PENDING') };
      } });
  }
  /* INFUSE over Assets, the same choice as Energy's (window.ReactorMath over mcp_infusions): your generators first (they
     burn the Alpha), then your guild's reactor, the ones that take Alpha, those at their cap, out of the set, jailed. Each
     says what this much adds there, its spread bonus after and the room under its cap; the words follow the amount. */
  function infuseTicket(ctx, me, d) {
    const M = window.ReactorMath, rnum = r => Number(String(r.id).split('-')[1]) || 0;
    const full = r => { const x = M.room(r); return x != null && x < 1e6; };
    const rank = r => (r.jailed ? 4 : !M.producing(r) ? 3 : full(r) ? 2 : r.is_our_guild ? 0 : 1);
    const reactors = (Array.isArray(d.reactors) ? d.reactors : []).slice().sort((a, b) => rank(a) - rank(b) || rnum(a) - rnum(b)).slice(0, 8);
    const gens = (Array.isArray(d.infusions) ? d.infusions : []).filter(h => h.player_id === me && h.destination_type !== 'reactor' && !h.destroyed && isId(h.destination_id, 5));
    const status = K.col(), live = K.col();
    if (!reactors.length && !gens.length) return Shell.ticket({ title: 'INFUSE', rows: [['INTO', 'NO REACTOR READ']], refused: 'No reactor or generator to infuse' });
    const cand = (Array.isArray(d.candidates) ? d.candidates : []).find(c => c.player_id === me), keep = d.auto_infuse && known(d.auto_infuse.keep_grams) ? Number(d.auto_infuse.keep_grams) : 0;
    const have = cand && known(cand.alpha_ualpha) ? Math.floor(Number(cand.alpha_ualpha) / 1e6) : null, most = have == null ? 0 : Math.max(0, have - keep);
    let into = (reactors.find(r => r.is_our_guild && M.producing(r) && !full(r)) || reactors.find(r => M.producing(r) && !full(r)) || reactors[0] || { id: gens[0].destination_id }).id, amount = most, p = null;
    const isGen = () => isId(into, 5);
    const rname = r => (r.moniker ? K.up(r.moniker) + ' ' : 'REACTOR ') + r.id;
    const label = id => { const g = gens.find(h => h.destination_id === id); if (g) return intoWords(g) + ' ' + id; const r = reactors.find(x => x.id === id); return r ? rname(r) : id; };
    const pct1 = f => (known(f) ? (Number(f) < 0 ? '−' : '+') + (Math.abs(Number(f)) * 100).toFixed(1).replace(/\.0$/, '') + '%' : '—');
    const spreadWords = s => (s ? pct1(s.pct) + ' · ' + (s.reactors > 1 && Math.abs(s.even - s.reactors) < 0.05 ? K.num(s.reactors) + ' EVEN' : K.num(s.reactors) + (s.reactors === 1 ? ' REACTOR' : ' REACTORS')) : '—');
    const room = u => K.up(exactA(Math.floor(Number(u) / 1e6)).textContent);
    const primary = r => { const g = Array.isArray(r.primary_of) ? r.primary_of.filter(x => /^0-\d{1,9}$/.test(String(x || ''))) : []; return g.length ? ' · PRIMARY OF ' + window.ConsoleGrid.nameWords(g[0]) : ''; };
    /* What each choice says for this much Alpha. */
    function words() {
      const u = Math.round(amount * 1e6), rows = M.choice(d, u), top = M.best(rows), by = new Map(rows.map(x => [x.r.id, x]));
      return [...gens.map(h => intoWords(h) + ' ' + h.destination_id + ' · BURNS IT' + (h.generator_disabled ? ' · OFF' : u > 0 ? ' · +' + K.up(K.watts(u * (Number(h.ratio) || 0)).textContent) : '')),
        ...reactors.map(r => {
          const x = by.get(r.id), head = rname(r) + primary(r);
          if (x.state === 'jailed') return head + ' · JAILED · GIVES NOTHING';
          if (x.state === 'out') return head + ' · OUT OF SET · GIVES NOTHING';
          if (x.state === 'cap') return head + ' · AT ITS CAP · REFUSED';
          const adds = u > 0 ? ' · +' + K.up(K.watts(known(x.adds_mw) ? x.adds_mw : x.gained_mw).textContent) : '';
          if (x.state === 'over') return head + ' · OVER ITS CAP · ROOM ' + room(x.room_u);
          return head + adds + (u > 0 && x === top && known(x.pct) && x.pct > 0 ? ' · BONUS ' + pct1(x.pct) : x.room_u != null ? ' · ROOM ' + room(x.room_u) : '');
        })];
    }
    const picks = K.radios('as-into', words().map((w, i) => [i < gens.length ? gens[i].destination_id : reactors[i - gens.length].id, w]), into, id => { into = id; run(true); });
    const relabel = () => words().forEach((w, i) => { const lab = picks[i] && picks[i].querySelector('label'); if (lab) lab.textContent = w; });
    const plan = () => ({ op: 'infuse', operator: me, holder: me, address: d.address, reactor: into, target: null, amount: Math.round(amount * 1e6) });
    const run = follow(() => { p = null; relabel(); if (!(amount > 0)) return null; K.put(status, K.loading('CHECKING')); return isGen() ? S.generatorInfusePreview(into, amount) : S.previewInfusion(plan()); }, (x, err) => {
      if (err) { K.put(live); return void K.put(status, K.failed(err)); }
      if (!x) { K.put(live); return void K.put(status); }
      if (isGen()) {
        p = !x.refusal && !x.none_held ? x : null;
        K.put(live, ...(x.effect || []).map(e => K.kv(K.up(String(e.label)), K.up(String(e.value)), e.warn ? 'warning' : null)), known(x.gain_mw) ? K.kv('POWER TO YOU', signedWatts(x.gain_mw, 'primary')) : null,
          K.kv('ALPHA', 'BURNED FOR GOOD', 'warning'), K.kv('SPREAD BONUS', 'NOT COUNTED'), K.kv('IF DESTROYED', 'ITS ALPHA IS LOST', 'warning'), K.kv('COMES BACK', 'NEVER', 'destructive'));
        return void K.put(status, x.refusal ? K.alert(K.up(x.refusal.words || 'REFUSED')) : null, x.none_held ? K.alert(K.up(x.none_held.words || 'NOBODY HELD CAN SIGN')) : null);
      }
      p = x.ok === true ? x : null;
      const f = x.facts || {}, u = Math.round(amount * 1e6), cap = known(f.stake_cap_headroom_ualpha) ? Number(f.stake_cap_headroom_ualpha) : null, sb = f.spread_before, sa = f.spread_after;
      const to = (a, b, t) => K.tight(a.nodeType ? a : K.L(a), K.L('→', 'hint'), b.nodeType ? b : K.L(b, t));
      K.put(live, K.kv('ALPHA', to(known(f.balance_ualpha) ? exactA(Number(f.balance_ualpha) / 1e6) : K.L('—'), known(f.balance_after_ualpha) ? exactA(Number(f.balance_after_ualpha) / 1e6, 'primary') : K.L('—'))),
        K.kv('POWER TO YOU', signedWatts(f.net_mw, 'primary')), K.kv('COMMISSION · ' + share(f.commission), known(f.commission_mw) ? K.tight(wattsOf(f.commission_mw), K.L('TO THE REACTOR', 'hint')) : '—'),
        sb || sa ? K.kv('SPREAD BONUS', to(pct1(sb && sb.pct), spreadWords(sa))) : null,
        cap != null ? K.kv('ROOM UNDER ITS CAP', to(room(cap), cap - u >= 1e6 ? room(cap - u) : cap - u > -1e6 ? '0 · FULL' : 'OVER BY ' + room(u - cap), cap - u >= 1e6 ? null : cap - u > -1e6 ? 'warning' : 'destructive')) : null,
        K.kv('COMES BACK', known(d.unbonding_secs) ? K.span(d.unbonding_secs) + ' AFTER YOU ASK' : '—'));
      K.put(status, x.ok !== true ? K.alert(K.up(x.refusal || 'REFUSED')) : null, ...(x.warnings || []).map(w => K.alert(K.up(w), 'warning')));
    });
    const f = K.field('Alpha to infuse', amount, v => { amount = Math.max(0, Math.round(v)); run(); }, 0);
    const setA = n => { f.field.value = n; f.field.dispatchEvent(new Event('input')); };
    const c = M.commission(d);
    run(true);
    return sign(ctx, { title: 'INFUSE', verb: 'INFUSE', w: 440,
      rows: [['INTO' + (c != null ? ' · EVERY REACTOR ' + share(c) : ''), K.col(...picks)],
        ['ALPHA', K.col(f, K.chips(K.chip(keep ? 'KEEP ' + K.num(keep) + ' BACK' : 'ALL OF IT', false, () => setA(most)), K.chip('HALF', false, () => setA(Math.floor(most / 2)))))],
        ['', live], ['', status]],
      sign: async () => {
        if (!p) throw Error('Nothing to sign yet.');
        if (isGen()) {
          const r = await S.generatorInfuse(into, amount, p.signs_as && p.signs_as.id);
          if (!r || r.ok !== true) throw Error((r && r.refusal && r.refusal.words) || 'Not confirmed.');
          return { message: (r.result && r.result.words) || 'BURNED INTO ' + label(into) };
        }
        const res = await S.changeInfusion({ ...plan(), preview: p });
        return { message: 'INFUSE SENT' + (res && res.tx && res.tx !== '(pending)' ? '' : ' · PENDING') };
      } });
  }
  function infusedSec(ctx, me, inv, inf) {
    if (!inf) return null;
    if (inf.unread) return K.sec('INFUSED', K.failed(say(inf.unread)));
    const all = Array.isArray(inf.infusions) ? inf.infusions.filter(h => Number(h.fuel_ualpha) > 0) : [], pending = Array.isArray(inf.pending) ? inf.pending : [];
    if (!all.length && !pending.length) return null;
    const own = all.filter(h => h.player_id === me).sort((a, b) => Number(b.fuel_ualpha) - Number(a.fuel_ualpha)), others = all.filter(h => h.player_id !== me);
    const state = h => (h.destroyed ? K.B('DESTROYED', 'destructive') : h.dead || h.ratio === 0 ? K.B('DEAD', 'destructive') : h.validator_jailed ? K.B('JAILED', 'warning') : K.B('ACTIVE'));
    /* What it is first (a generator by its struct type, a reactor by its name), the id beside it in the hint tone. */
    const into = h => {
      const words = intoWords(h), a = act(words, () => Shell.dossier(h.destination_id));
      a.title = words + ' · ' + h.destination_id;
      return K.tight(a, K.L(h.destination_id, 'hint'));
    };
    /* D2: what can be taken back is taken back here, in a ticket over Assets (never a jump to Energy). */
    const canTake = h => h.reversible && Number(h.fuel_ualpha) - (Number(h.defusing_ualpha) || 0) >= 1e6;
    const rows = own.map(h => [into(h), alpha(Number(h.fuel_ualpha) / 1e6), K.LN(K.watts(h.capacity_mw)), state(h),
      canTake(h) ? K.name(K.link('TAKE BACK', () => defuseTicket(ctx, me, inf, h)), 'Take back from ' + intoWords(h).toLowerCase() + ' ' + h.destination_id) : (h.reversible ? K.L('COMING BACK', 'hint') : K.L(h.destroyed ? 'LOST' : 'NEVER', h.destroyed ? 'destructive' : 'warning'))]);
    if (others.length) rows.push([K.L('REPLICANTS · ' + K.num(new Set(others.map(h => h.player_id)).size)), alpha(sum(others, 'fuel_ualpha') / 1e6), K.LN(K.watts(sum(others, 'capacity_mw'))), K.L(K.num(others.length) + (others.length === 1 ? ' INFUSION' : ' INFUSIONS'), 'hint'), '—']);
    /* The tiles are YOURS, the same quantities the Holdings tiles above name the same way (counting the replicants'
       here made IN REACTORS read 3.32kg under a 3.31kg one); the replicants' are their own row in the table. */
    const ownPending = pending.filter(p => !p.player_id || p.player_id === me);
    const back = sum(ownPending, 'amount_ualpha'), soonest = ownPending.reduce((m, p) => (known(p.eta_secs) && (m == null || p.eta_secs < m) ? Number(p.eta_secs) : m), null);
    /* D1: three different things, never one sum. What sits in a reactor can be taken back; what went into a
       generator was burned there (keeper msg_server_struct_generator_infuse.go: BurnCoins): it never comes back, and
       when the generator is destroyed its power goes with it (struct_cache.go DestroyAndCommit). */
    const inReactors = sum(own.filter(h => h.reversible), 'fuel_ualpha'), spent = sum(own.filter(h => !h.reversible), 'fuel_ualpha');
    const sec = flush(K.sec('INFUSED · ' + all.length,
      wide(K.grid(3, K.stat('IN REACTORS', tile(inReactors / 1e6), 'CAN BE TAKEN BACK', 'primary'), K.stat('IN GENERATORS', tile(spent / 1e6), 'LOST IF DESTROYED'),
        K.stat('COMING BACK', tile(back / 1e6), ownPending.length ? ownPending.length + (soonest != null ? ' · FIRST IN ' + K.span(soonest) : '') : null))),
      rows.length ? K.table([['INTO', 34], ['ALPHA', 22], ['POWER', 14], ['STATE', 14], ['COMES BACK', 16]], rows) : null,
      K.tight(K.sp(), K.name(K.link('INFUSE', () => infuseTicket(ctx, me, inf)), 'Infuse Alpha'))));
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
    const moves = a => (a.retained ? K.name(K.link('COLLECT', collect), 'Collect ' + nameOf(a).toLowerCase() + ' on this device') : a.denom === 'ore' ? K.link('REFINE TO MOVE', '#assets/ore', 'hint')
      : a.sendable ? K.name(K.link('SEND', '#assets/send/asset/' + encodeURIComponent(a.denom)), 'Send ' + nameOf(a).toLowerCase()) : K.L('STAYS', 'hint'));
    /* A guild's token says whose it is by the guild's NAME (the id on the title), in whatever letters it is written. */
    const assetCell = a => {
      if (a.retained || !a.guild_id) return nameOf(a) + (a.retained ? ' · ON THIS DEVICE' : '');
      const gname = ((inv.denoms || {})[a.denom] || {}).guild_name, line = K.tight(K.L(nameOf(a)), K.L('·', 'hint'), anyName(gname && gname !== 'chain' ? gname : a.guild_id, 'hint'));
      line.title = nameOf(a) + ' · ' + (gname ? gname + ' · ' : '') + a.guild_id;
      return line;
    };
    const yours = assets.length ? K.table([['ASSET', 28], ['AMOUNT', 32], ['IN ALPHA', 18], ['MOVES', 22]], assets.map(a => [
      assetCell(a), readingOf(a.amount, a, a.denom === 'ualpha' && !a.retained ? 'primary' : null), inAlpha(a.amount, a.denom, banks), moves(a)]))
      : K.empty('NOTHING HELD');
    /* §4: the page is long (five sections). What is held leads it in one row of tiles, and each section is one press
       away: nothing that matters is only below the fold.
       D1: LIQUID is what can be spent now; what is in reactors comes back; what went into generators is lost if they are destroyed. */
    const liquid = assets.find(a => a.denom === 'ualpha' && !a.retained);
    const ownInf = inf && !inf.unread && Array.isArray(inf.infusions) ? inf.infusions.filter(h => h.player_id === me && Number(h.fuel_ualpha) > 0) : null;
    const repsTop = mine(roster, me);
    const anchors = [];
    const jump = (label, sec) => { if (sec) anchors.push([label, sec]); return sec; };
    const youSec = jump('YOU', flush(K.sec('YOU · ' + named(me, acct.name), yours)));
    const top = wide(K.grid(4, K.stat('LIQUID', liquid ? tile(Number(liquid.amount) / 1e6) : '—', 'IN YOUR VAULT', 'primary'),
      K.stat('IN REACTORS', ownInf ? tile(sum(ownInf.filter(h => h.reversible), 'fuel_ualpha') / 1e6) : '—', 'CAN BE TAKEN BACK'),
      K.stat('IN GENERATORS', ownInf ? tile(sum(ownInf.filter(h => !h.reversible), 'fuel_ualpha') / 1e6) : '—', 'LOST IF DESTROYED'),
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
        const line = (a, base) => rows.push([guildCell(), readingOf(base, a), inAlpha(base, a.denom, banks), held ? who(g.signs_as.id, g.signs_as.label) : K.L('NO KEY HERE', 'warning'),
          held && a.sendable !== false ? K.name(K.link('SEND', '#assets/send/from/' + g.guild_id + '/asset/' + encodeURIComponent(a.denom)), 'Send ' + nameOf(a).toLowerCase() + ' from the ' + (g.name || g.guild_id) + ' treasury') : K.L('STAYS', 'hint')]);
        if (Number(g.vault_ualpha) > 0) line({ denom: 'ualpha' }, Math.round(Number(g.vault_ualpha)));
        for (const a of g.assets || []) line(a, a.amount);
      }
      out.push(jump('TREASURIES', flush(K.sec('TREASURIES · ' + guilds.length, K.table([['GUILD', 24], ['HOLDS', 18], ['IN ALPHA', 12], ['SIGNS', 34], ['', 12]], rows)))));
    } else if (stores.unread) out.push(K.sec('TREASURIES', K.failed(say(stores.unread))));

    out.push(jump('INFUSED', infusedSec(ctx, me, inv, inf)));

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
      /* The daily steps an ore still needs, for a replicant that is refining one. */
      const refineRun = r => (r.day && Array.isArray(r.day.refine) && r.day.refine[0] > 0 ? r.day.refine : null), refineLeft = r => { const x = refineRun(r); return x ? x[1] - x[0] : Infinity; };
      const SORTS = { ore: ['MOST ORE', (a, b) => (b.ore || 0) - (a.ore || 0) || (b.planet_ore || 0) - (a.planet_ore || 0)], ground: ['MOST IN THE GROUND', (a, b) => (b.planet_ore || 0) - (a.planet_ore || 0) || (b.ore || 0) - (a.ore || 0)],
        soon: ['REFINES SOONEST', (a, b) => refineLeft(a) - refineLeft(b) || (b.ore || 0) - (a.ore || 0)],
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
        /* REFINING is a column only when some row in the set is part-way through one. Ore
           moves only by being refined: that is said once, on the YOUR ORE tile, not on every row. */
        const timed = rows.some(r => refineLeft(r) < Infinity);
        const cols = timed ? [['REPLICANT', 40], ['ORE', 18], ['IN THE GROUND', 22], ['REFINING', 20]] : [['REPLICANT', 46], ['ORE', 24], ['IN THE GROUND', 30]];
        K.put(list, shown.length ? K.table(cols, shown.map(r => [who(r.player_id, r.name), K.L(fig(r.ore), Number(r.ore) > 0 ? 'primary' : null), fig(r.planet_ore),
          ...(timed ? [refineRun(r) ? refineRun(r)[0] + ' OF ' + refineRun(r)[1] + ' DAYS' : '—'] : [])]), { ...peopleRows(shown), label: 'Ore by replicant' }) : K.empty(q ? 'NO REPLICANT' : 'NO ORE HELD'),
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
      rows: [['READY', exactA(dry.total_alpha, 'primary')], ['FROM', K.num(entries.length) + (entries.length === 1 ? ' REPLICANT' : ' REPLICANTS')], ['KEEPS BACK', K.tight(exactA(args.keep_reserve), K.L('EACH', 'hint'))], ['TO', 'YOU ' + me]],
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
  /* D (app round 5): several recipients in one signature (the backend's send_many: one transaction, all or none), each
     by name with their stance to your guild (a rival is loud); every coin the pocket holds; an address outside the game
     checked and never drawn, where guild tokens cannot go (the chain pays them only to a player, a guild or a vault); and
     whether this device may send at all, said before the button. */
  function send(ctx) {
    const arg = k => { const i = ctx.rest.indexOf(k); return i >= 0 ? ctx.rest[i + 1] || null : null; };
    ctx.load(async () => {
      const acct = await S.accountContext(), me = acct.player_id;
      const [inv, stores, roster, dip, dev] = await Promise.all([S.transferInventory(me), soft(S.transferStores()), soft(S.rosterNow()),
        isId(acct.guild_id, 0) ? soft(S.guildDiplomacy(acct.guild_id)) : null, soft(S.devices())]);
      return { acct, me, inv, stores, roster, dip, dev };
      /* The route names a recipient by id alone (a player or a guild): never a name or an address a link could carry. */
    }, d => drawSend(ctx, d, { to: isId(arg('to'), 1) || isId(arg('to'), 0) ? arg('to') : null, from: arg('from'), asset: arg('asset') }), 'READING WHAT YOU HOLD');
  }
  const sendable = list => (list || []).filter(a => a.sendable && !a.retained && (big(a.amount) || 0n) > 0n);
  const OUTSIDE = 'AN ADDRESS OUTSIDE THE GAME';
  const isGuildCoin = d => /^uguild\./.test(d || '');
  function drawSend(ctx, { acct, me, inv, stores, roster, dip, dev }, want) {
    const reps = mine(roster, me) || [];
    const you = { kind: 'you', id: me, label: 'YOU ' + me, assets: sendable(inv.assets) };
    const vaults = stores.unread ? [] : (stores.guilds || []).filter(g => g.signs_as && g.signs_as.held).map(g => ({ kind: 'treasury', id: g.guild_id, name: g.name || g.guild_id, label: K.up(g.name || g.guild_id) + ' TREASURY', signs: g.signs_as,
      assets: sendable([...(Number(g.vault_ualpha) > 0 ? [{ denom: 'ualpha', amount: String(Math.round(Number(g.vault_ualpha))), sendable: true }] : []), ...(g.assets || []).map(a => ({ ...a, sendable: a.sendable !== false }))]) })).filter(h => h.assets.length);
    const repHolder = r => ({ kind: 'replicant', id: r.player_id, label: named(r.player_id, r.name), assets: null });
    /* `to` is the recipient being chosen; `list` the ones already added, each with its own amount (one signature for all). */
    let from = you, denom = null, text = '', to = null, preview = null, plan = null;
    const list = [];
    /* Each part of the form takes the width of its box. */
    const part = () => { const c = K.col(); c.style.alignSelf = 'stretch'; c.style.minWidth = '0'; return c; };
    const heldSec = part(), fromBody = part(), toEcho = part(), toBody = part(), facts = part(), status = part(), assetRow = part(), listBox = part();
    const go = K.btn('SEND', 'primary', submit, true);
    go.style.alignSelf = 'stretch';
    const amt = K.entry('Amount', 'AMOUNT', '', v => { text = v; changed(); });
    const asset = () => (from.assets || []).find(a => a.denom === denom) || null;
    /* Stance, from your guild's lists (Guild ▸ Diplomacy): your guild, an ally, a rival, or neither. */
    const stanceOf = hit => {
      const g = hit && (hit.kind === 'guild' ? hit.id : hit.guild_id);
      if (!isId(g, 0) || !dip || dip.unread) return null;
      try { const s = S.guildStanding(dip, g); return s === 'yours' ? ['GUILD', 'default'] : s === 'rival' ? ['RIVAL', 'destructive'] : s === 'ally' || s === 'partner' ? ['ALLY', 'solid'] : ['NEUTRAL', 'default']; } catch (e) { return null; }
    };
    const outside = hit => !!hit && hit.kind === 'address';
    const anyOutside = () => outside(to) || list.some(r => outside(r.hit));
    /* Whether the key this install signs with may move coins (TRANSFER ASSETS): only your own vault signs with it. */
    const myKey = dev && !dev.unread && Array.isArray(dev.addresses) ? dev.addresses.find(a => a.this_install) : null;
    const deviceSends = myKey ? (Number(myKey.permissions) & 16) === 16 : null;
    const whoOf = hit => (outside(hit) ? OUTSIDE : named(hit.id, hit.name, yours(hit.id)));
    const shortOf = hit => (outside(hit) ? 'OUT OF THE GAME' : K.up(hit.name || hit.id || '—'));
    /* A label's children without the label's own face (a button already has one). */
    const bare = node => { node.className = node.classList.contains('sx-alpha') ? 'sx-alpha' : ''; return node; };

    /* The preview follows the form: the last answer wins. */
    let seq = 0, timer = null;
    ctx.cleanup(() => { seq = -1; clearTimeout(timer); });
    function changed() {
      if (seq < 0) return;
      const mineSeq = ++seq, a = asset(), base = a ? baseOf(text, expOf(a), a) : null;
      clearTimeout(timer);
      preview = null; plan = null;
      K.disable(go, true);
      status.replaceChildren();
      paintList();
      const rows = [...list, ...(to && base != null ? [{ hit: to, base }] : [])], total = rows.reduce((n, r) => n + r.base, 0n);
      const left = a && rows.length ? (big(a.amount) || 0n) - total : a && base != null ? (big(a.amount) || 0n) - base : null;
      K.put(facts, a ? K.kv('HELD', amount(a.amount, a)) : null, list.length && rows.length ? K.kv('SEND TO ' + rows.length, amount(total.toString(), a, 'primary')) : null,
        left != null ? K.kv('AFTER', amount(left.toString(), a, left < 0n ? 'destructive' : 'primary')) : null,
        from.kind === 'you' && deviceSends != null ? K.kv('THIS DEVICE', deviceSends ? 'MAY SEND' : "CAN'T SEND · USE ANOTHER", deviceSends ? '' : 'warning') : null);
      K.put(go, 'SEND');
      if (a && rows.length) K.put(go, 'SEND ', bare(amount(total.toString(), a)), rows.length > 1 ? ' TO ' + rows.length : outside(rows[0].hit) ? ' OUT OF THE GAME' : ' TO ' + shortOf(rows[0].hit));
      const pending = to && base == null;
      if (!a || !rows.length || pending || left < 0n) { if (left != null && left < 0n) status.replaceChildren(K.alert('MORE THAN IS HELD')); return; }
      if (from.kind === 'you' && deviceSends === false) return void status.replaceChildren(K.alert("THIS DEVICE CAN'T SEND · USE ANOTHER", 'warning'));
      const row = rows.map(r => ({ player: r.hit.to, amount: Number(r.base) }));
      const mk = from.kind === 'treasury' ? { act: 'guild_send', args: { guild: from.id, denom: a.denom, to: row } } : { act: 'send', args: { from: from.id, denom: a.denom, to: row } };
      status.replaceChildren(K.loading('CHECKING'));
      timer = setTimeout(async () => {
        try {
          const p = await S.previewTransfer(mk.act, mk.args);
          if (mineSeq !== seq || !ctx.alive()) return;
          if (p.refusal || p.none_held) return void status.replaceChildren(K.alert(K.up((p.refusal && p.refusal.words) || 'NO HELD KEY CAN SIGN THIS')));
          preview = p; plan = { ...mk, rows, total };
          K.put(status, K.kv('SIGNS', K.up(p.signs_words || '—')), K.kv('SIGNS AS', K.up((p.signs_as && p.signs_as.words) || from.label)));
          K.disable(go, false);
        } catch (e) { if (mineSeq === seq && ctx.alive()) status.replaceChildren(K.failed(e)); }
      }, 220);
    }
    function submit() {
      const p = preview, mk = plan, a = asset();
      if (!p || !mk || !a) return;
      const left = (big(a.amount) || 0n) - mk.total, one = mk.rows.length === 1 ? mk.rows[0].hit : null, st = one ? stanceOf(one) : null;
      const rival = mk.rows.some(r => (stanceOf(r.hit) || [])[0] === 'RIVAL'), away = mk.rows.some(r => outside(r.hit));
      /* R4 #43: a Send cannot be undone, so it keeps its ticket; the ticket's commit carries the plan the form's button
         showed (SEND 75g TO 3), not a bare SEND. R4 #44: to an address outside the game the one fact that matters is
         that it comes back only if they send it, said in the warning colour. */
      sign(ctx, {
        title: String((p.plan && p.plan.label) || 'Send').replace(/\bstructs1[0-9a-z]{8,}\b/gi, 'outside the game'), verb: K.up(go.textContent.replace(/\s+/g, ' ').trim()) || 'SEND', tone: rival ? 'destructive' : null,
        rows: [...(one ? [['TO', whoOf(one), 'primary'], one.guild_name ? ['GUILD', anyName(one.guild_name)] : null, st ? ['STANCE', st[0], st[0] === 'RIVAL' ? 'destructive' : ''] : null]
          : mk.rows.map(r => { const s = stanceOf(r.hit); return [whoOf(r.hit) + (s && s[0] === 'RIVAL' ? ' · RIVAL' : ''), amount(r.base.toString(), a, s && s[0] === 'RIVAL' ? 'destructive' : 'primary')]; })),
          ['FROM', from.label], [one ? 'AMOUNT' : 'TOTAL', amount(mk.total.toString(), a, 'primary')], ['LEAVES', amount(left.toString(), a)], away ? ['BACK', 'ONLY IF THEY SEND IT', 'warning'] : null,
          ['SIGNS', p.signs_words || '—'], ['SIGNS AS', (p.signs_as && p.signs_as.words) || from.label]].filter(Boolean),
        sign: async () => { const r = await S.sendTransfer({ act: mk.act, args: mk.args, preview: p, operator: me }, ctx.alive); if (!r || r.ok !== true) throw Error((r && r.refusal && r.refusal.words) || 'Not confirmed.'); return { message: (r.result && r.result.words) || 'SENT' }; },
      });
    }

    /* What the chosen holder can send: every coin it holds. Outside the game, guild tokens are shut, with why. */
    function paintAssets() {
      const all = from.assets;
      if (!all) return void K.put(assetRow, K.loading('READING'));
      const shut = anyOutside(), open = shut ? all.filter(a => !isGuildCoin(a.denom)) : all;
      if (!open.some(a => a.denom === denom)) denom = open.length ? open[0].denom : null;
      K.put(assetRow, all.length ? K.chips(...pick(open.map(a => [a.denom, nameOf(a)]), denom, v => { denom = v; changed(); }).childNodes, ...(shut ? all.filter(a => isGuildCoin(a.denom)).map(a => K.L(nameOf(a), 'hint')) : [])) : K.empty('NOTHING TO SEND'),
        shut && all.some(a => isGuildCoin(a.denom)) ? K.L("GUILD TOKENS CAN'T GO THERE", 'warning') : null);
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
        const box = K.col(), count = K.L('', 'hint'), show = q => {
          const hits = q ? reps.filter(r => (r.name || '').toLowerCase().includes(q) || r.player_id === q).sort((a, b) => (b.alpha_ualpha || 0) - (a.alpha_ualpha || 0)) : holders;
          count.textContent = q ? K.num(hits.length) + ' OF ' + K.num(reps.length) : K.num(holders.length) + ' WITH ALPHA · OF ' + K.num(reps.length);
          K.put(box, hits.length ? hits.slice(0, 60).map(r => K.tight(act(named(r.player_id, r.name), () => setFrom(repHolder(r)), from.id === r.player_id ? 'primary' : 'accent'), K.sp(), alpha((r.alpha_ualpha || 0) / 1e6, 'hint'))) : K.empty(q ? 'NO REPLICANT' : 'NO ALPHA ON REPLICANTS'),
            hits.length > 60 ? K.L(K.num(hits.length - 60) + ' MORE · FIND BY NAME', 'hint') : null);
        };
        box.classList.add('as-list');
        show('');
        return void K.put(fromBody, head, K.entry('Find a replicant', 'FIND · NAME OR ID', '', v => show(v.trim().toLowerCase())), count, box);
      }
      K.put(fromBody, head);
    }

    /* The recipients already added: each by name, its stance, its amount, and a way to take it off. */
    function paintList() {
      const a = asset();
      if (!list.length) return void listBox.replaceChildren();
      K.put(listBox, ...list.map((r, i) => {
        const s = stanceOf(r.hit), line = K.tight(K.L(whoOf(r.hit), s && s[0] === 'RIVAL' ? 'destructive' : ''), s ? K.B(s[0], s[1]) : null, K.sp(), a ? amount(r.base.toString(), a) : K.L(r.text),
          K.name(K.link('TAKE OFF', () => { list.splice(i, 1); paintAssets(); }, 'hint'), 'Take ' + whoOf(r.hit) + ' off'));
        line.dataset.recipient = r.hit.id || 'address';
        return line;
      }));
    }
    /* Who it goes to: found as it is typed, picked from a list, and echoed back in full (an outside address never as text). */
    function choose(hit) {
      to = hit;
      const st = stanceOf(hit), a = asset(), base = () => (a ? baseOf(text, expOf(a), a) : null);
      const add = K.link('ADD ANOTHER RECIPIENT', () => {
        const b = base();
        if (!to || b == null) return void status.replaceChildren(K.alert('AN AMOUNT FOR ' + whoOf(to) + ' FIRST', 'warning'));
        if (list.some(r => r.hit.to === to.to)) return void status.replaceChildren(K.alert(whoOf(to) + ' IS ON THE LIST', 'warning'));
        list.push({ hit: to, base: b, text });
        to = null; text = ''; amt.field.value = '';
        toEcho.replaceChildren(K.empty('NOBODY CHOSEN'));
        paintAssets();
      });
      const copy = K.link('COPY', async () => { try { await navigator.clipboard.writeText(hit.address); status.replaceChildren(K.L('COPIED', 'primary')); } catch (e) { status.replaceChildren(K.L('COULD NOT COPY', 'destructive')); } });
      K.put(toEcho, K.kv('TO', act(whoOf(hit), () => hit.id && Shell.open(hit.id), 'primary')),
        outside(hit) ? K.kv('CHECKED', 'NO PLAYER', 'hint') : null,
        hit.guild_name || hit.guild_id ? K.kv('GUILD', anyName(hit.guild_name || hit.guild_id)) : null, st ? K.kv('STANCE', K.B(st[0], st[1])) : null, hit.kind && !outside(hit) ? K.kv('KIND', K.up(hit.kind)) : null,
        K.tight(add, K.sp(), outside(hit) ? copy : null, K.link('CHANGE', () => { to = null; toEcho.replaceChildren(K.empty('NOBODY CHOSEN')); paintAssets(); })));
      paintAssets();
    }
    const yours = id => reps.some(r => r.player_id === id);
    const hitRow = h => K.tight(act(outside(h) ? OUTSIDE : named(h.id, h.name, yours(h.id)), () => choose(h)), K.sp(), anyName(h.guild_name || h.guild_id || (outside(h) ? '' : h.kind) || '', 'hint'),
      /* A person in a picker: the name picks them; the row still ends with their doors. */
      h.kind === 'player' && isId(h.id, 1) && h.id !== me ? K.add(K.el('span', 'sx-doors'), [K.personDoors(h.id, h.planet_id, h.name)]) : null);
    const playerHit = (id, name, guild, planet) => ({ kind: 'player', id, name, planet_id: planet || null, guild_id: guild || null, guild_name: guild && guild === acct.guild_id ? acct.guild_name || null : null, to: id });
    let lookSeq = 0, lookTimer = null;
    ctx.cleanup(() => clearTimeout(lookTimer));
    const lookup = (field, list2, onlyOutside) => q => {
      const my = ++lookSeq;
      clearTimeout(lookTimer);
      if (!q) return void list2.replaceChildren();
      list2.replaceChildren(K.loading(onlyOutside ? 'CHECKING' : 'LOOKING'));
      lookTimer = setTimeout(async () => {
        try {
          const r = await S.sendLookup(q), hits = (r && r.hits) || [];
          if (my !== lookSeq || !ctx.alive()) return;
          if (onlyOutside && hits.length && !/^structs1/.test(q)) return void list2.replaceChildren(K.L('PASTE AN ADDRESS', 'warning'));
          if (!hits.length) return void list2.replaceChildren(K.L(K.up((r && r.why) || 'NOBODY FOUND'), 'warning'));
          K.put(list2, hits.slice(0, 6).map(hitRow), hits.length > 6 ? K.L((hits.length - 6) + ' MORE', 'hint') : null);
          if (hits.length === 1) choose(hits[0]);
        } catch (e) { if (my === lookSeq && ctx.alive()) list2.replaceChildren(K.failed(e)); }
      }, 250);
    };
    const tabs = {
      find() {
        const found = K.col(), field = K.entry('To', 'NAME, ID OR ADDRESS', '', v => look(v.trim())), look = lookup(field, found, false);
        K.put(toBody, field, found);
        return field;
      },
      outside() {
        const found = K.col(), field = K.entry('Address outside the game', 'PASTE AN ADDRESS', '', v => look(v.trim())), look = lookup(field, found, true);
        K.put(toBody, field, found);
      },
      replicants() {
        const found = K.col(), show = q => K.put(found, (() => {
          const hits = reps.filter(r => !q || (r.name || '').toLowerCase().includes(q) || r.player_id === q).slice(0, 7);
          return hits.length ? hits.map(r => hitRow(playerHit(r.player_id, r.name, acct.guild_id, r.planet_id))) : K.empty('NO REPLICANT');
        })());
        show('');
        K.put(toBody, K.entry('Find a replicant', 'NAME OR ID', '', v => show(v.trim().toLowerCase())), found);
      },
      guild() {
        if (!isId(acct.guild_id, 0)) return void K.put(toBody, K.empty('NOT IN A GUILD'));
        const found = K.col(K.loading('READING MEMBERS'));
        K.put(toBody, found);
        S.guildMembers(acct.guild_id).then(g => {
          if (!ctx.alive() || tab !== 'guild') return;
          const members = (g.members || []).filter(m => m.player_id !== me), show = q => K.put(found, (() => {
            const hits = members.filter(m => !q || (m.name || '').toLowerCase().includes(q) || m.player_id === q).slice(0, 7);
            return hits.length ? hits.map(m => hitRow(playerHit(m.player_id, m.name, acct.guild_id, m.planet_id))) : K.empty('NO MEMBER');
          })());
          K.put(toBody, K.entry('Find a member', 'NAME OR ID · ' + K.num(members.length), '', v => show(v.trim().toLowerCase())), found);
          show('');
        }, e => { if (ctx.alive() && tab === 'guild') found.replaceChildren(K.failed(e)); });
      },
      recent() {
        const found = K.col(K.loading('READING'));
        K.put(toBody, found);
        S.feed({ limit: 400 }).then(f => {
          if (!ctx.alive() || tab !== 'recent') return;
          const seen = new Map();
          for (const l of f.lines || []) if (/^sent\b/i.test(l.words || '')) for (const r of l.refs || []) if (r.kind === 'player' && isId(r.id, 1) && r.id !== me && !seen.has(r.id)) seen.set(r.id, { ...playerHit(r.id, r.label, null), t: l.t_ms });
          const hits = [...seen.values()].slice(0, 7);
          K.put(found, hits.length ? hits.map(h => K.tight(act(named(h.id, h.name, yours(h.id)), () => choose(h)), K.sp(), K.L(K.ago(h.t) + ' AGO', 'hint'))) : K.empty('NOBODY YET'));
        }, e => { if (ctx.alive() && tab === 'recent') found.replaceChildren(K.failed(e)); });
      },
    };
    let tab = 'find';
    const toTabs = pick([['find', 'FIND'], ['replicants', 'MY REPLICANTS'], ['guild', 'MY GUILD'], ['recent', 'RECENT'], ['outside', 'OUTSIDE THE GAME']], tab, v => { tab = v; tabs[v](); });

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

    /* CLEAR empties the form (who, what and how much, from whom) and stays on it; nothing was signed, so there is
       nothing to cancel but what was typed. */
    const clear = K.name(K.btn('CLEAR', 'secondary', () => { if (location.hash.replace(/\/$/, '') === '#assets/send') ctx.refresh(); else Shell.go('#assets/send'); }), 'Clear the send form');
    K.put(heldSec, assetRow, K.tight(amt, K.name(K.link('MAX', () => { const a = asset(); if (!a) return; amt.field.value = text = units(String(a.amount), expOf(a)).replace(/,/g, ''); changed(); }), 'Send all that is held')), facts, status, go, clear);
    clear.style.alignSelf = 'stretch';
    return K.grid(2, K.stack(K.sec('TO', listBox, toEcho), K.sec('FIND WHO', toTabs, toBody)), K.stack(K.sec('FROM', fromTabs, fromBody), K.sec('SEND', heldSec)));
  }

  /* ── History ──────────────────────────────────────────────────────────── */
  /* D (app round 5): every counterparty by name (an address is looked up: a registered key or a vault names its owner;
     else it is OUTSIDE THE GAME, never the address), raids both ways (ORE SEIZED / ORE TAKEN, chip RAIDS), the in/out
     chart of Alpha a day (a bar pressed keeps that day), and SEND AGAIN / SEND BACK as tickets in place. */
  const KINDS = [['all', 'ALL'], ['sent', 'SENT'], ['received', 'RECEIVED'], ['swept', 'SWEPT'], ['raids', 'RAIDS'], ['mint', 'MINTED · BURNED'], ['power', 'INFUSED'], ['ore', 'ORE']];
  const POWER = ['infused', 'migrated', 'defusion_started', 'defusion_cancelled', 'defusion_completed', 'diversion_started', 'diversion_completed'], ORE = ['mined', 'refined'], RAIDS = { seized: 'ORE SEIZED', forfeited: 'ORE TAKEN' };
  const when = t => { const ms = Date.parse(String(t || '').replace(' ', 'T').replace(/([+-]\d\d)$/, '$1:00')); return Number.isFinite(ms) ? ms : null; };
  /* A row's time: the record's own, or (a proof done for you that is no row of the record) when the Cluster heard of it. */
  const tOf = r => (r.__ms != null ? r.__ms : when(r.time));
  /* Who an address belongs to, asked once a session (mcp_send_lookup: a registered key or a vault names its owner). */
  const OWNERS = new Map();
  const ownerOf = address => {
    if (!OWNERS.has(address)) OWNERS.set(address, Promise.resolve().then(() => S.sendLookup(address)).then(r => { const h = ((r && r.hits) || [])[0]; return h && (h.kind === 'player' || h.kind === 'guild') && h.id ? { id: h.id, name: h.name || null, kind: h.kind } : { outside: true }; }, () => { OWNERS.delete(address); return null; }));
    return OWNERS.get(address);
  };
  /* D2: whose planet a player holds (a raid's other side), asked once a session (the chain's record, S.planetsOf). */
  const HOMES = new Map();
  const homeOf = id => {
    if (!HOMES.has(id)) HOMES.set(id, Promise.resolve().then(() => S.planetsOf([id])).then(m => (m && m[id]) || null, () => { HOMES.delete(id); return null; }));
    return HOMES.get(id);
  };
  /* A read the record draws without: its answer, or null when it fails or has not answered in a few seconds. */
  const quick = (p, ms) => Promise.race([Promise.resolve(p).then(v => (v && v.unread ? null : v), () => null), new Promise(ok => setTimeout(() => ok(null), ms || 4000))]);
  /* D2: work other players did for you, by its kind of proof: what the record calls the row it made. */
  const DONE_WORD = { mine: 'MINED', refine: 'REFINED', build: 'BUILT', raid: 'ORE SEIZED' }, DONE_ROW = { mine: ['mined', 'ore'], refine: ['refined', 'ualpha'], raid: ['seized', 'ore'] };
  const DAY_MS = 86400000;
  const dayOf = ms => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };
  /* Alpha in and out a day, as bars either side of a line. R2: from the app's own days (mcp_alpha_days: the rollup and the
     record, UTC days, fourteen) where it keeps them; a day it never heard is drawn empty and said as not heard, never as
     zero. Else, over the days the page's rows span (seven at most, local days). Returns {node, key} — `key` maps a
     row's time to the day the chart keys it by, so a bar pressed filters the rows by the same day. */
  const utcDay = ms => Math.floor(ms / DAY_MS) * DAY_MS;
  function seriesSpan(series) {
    const rows = series && Array.isArray(series.rows) ? series.rows.filter(r => Number.isFinite(Number(r.start_ms))) : null;
    if (!rows || !rows.length || !rows.some(r => r.in_ualpha != null || r.out_ualpha != null)) return null;
    return rows.map(r => [Number(r.start_ms), r.in_ualpha == null && r.out_ualpha == null ? null : { in: (Number(r.in_ualpha) || 0) / 1e6, out: (Number(r.out_ualpha) || 0) / 1e6, partial: !!r.partial }]);
  }
  function rowsSpan(rows) {
    const days = new Map();
    for (const r of rows) {
      const t = when(r.time);
      if (r.denom !== 'ualpha' || t == null) continue;
      const v = Number(r.amount_p != null ? String(r.amount_p).split('.')[0] : r.amount_base) / 1e6;
      if (!Number.isFinite(v) || !v) continue;
      const d = dayOf(t), x = days.get(d) || { in: 0, out: 0 };
      if (r.direction === 'debit') x.out += v; else x.in += v;
      days.set(d, x);
    }
    if (!days.size) return null;
    const last = Math.max(...days.keys()), first = Math.max(Math.min(...days.keys()), last - 6 * DAY_MS), span = [];
    for (let d = first; d <= last; d += DAY_MS) span.push([dayOf(d), days.get(dayOf(d)) || { in: 0, out: 0 }]);
    return span;
  }
  function inOut(rows, on, pickDay, series) {
    const fromSeries = seriesSpan(series), span = fromSeries || rowsSpan(rows);
    const key = fromSeries ? utcDay : dayOf;
    if (!span) return { node: null, key };
    const heard = span.filter(([, x]) => x), size = x => Math.max(x.in, x.out);
    const peak = Math.max(...heard.map(([, x]) => size(x)), 1e-9), tin = heard.reduce((n, [, x]) => n + x.in, 0), tout = heard.reduce((n, [, x]) => n + x.out, 0);
    const pk = heard.length ? heard.reduce((b, s) => (size(s[1]) > size(b[1]) ? s : b), heard[0]) : null;
    const NS = 'http://www.w3.org/2000/svg', w = 300, h = 56, mid = h / 2, bw = Math.floor(w / span.length), svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'sx-chart'); svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h); svg.setAttribute('height', h); svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('shape-rendering', 'crispEdges');
    const gaps = span.length - heard.length;
    svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'Alpha in and out a day, ' + span.length + ' days: in ' + tin.toFixed(2) + ', out ' + tout.toFixed(2) + (gaps ? ', ' + gaps + (gaps === 1 ? ' day' : ' days') + ' not heard' : ''));
    const day = fromSeries ? ms => { const d = new Date(ms); return MONTHS[d.getUTCMonth()] + ' ' + d.getUTCDate(); } : ms => { const d = new Date(ms); return MONTHS[d.getMonth()] + ' ' + d.getDate(); };
    span.forEach(([d, x], i) => {
      if (!x) {
        /* Not heard: a dashed tick on the line, no bar. */
        const gap = document.createElementNS(NS, 'path'); gap.setAttribute('d', 'M' + (i * bw + 2) + ' ' + mid + 'H' + (i * bw + Math.max(2, bw - 2))); gap.setAttribute('stroke', 'var(--text-hint)'); gap.setAttribute('stroke-width', '3'); gap.setAttribute('stroke-dasharray', '2 2');
        gap.dataset.day = String(d); gap.dataset.unheard = '1'; svg.append(gap);
        return;
      }
      for (const [v, up, color] of [[x.in, true, 'accent-primary'], [x.out, false, 'text-warning']]) {
        const bh = Math.round((v / peak) * (mid - 2)), rect = document.createElementNS(NS, 'rect');
        rect.setAttribute('x', i * bw + 2); rect.setAttribute('width', Math.max(2, bw - 4)); rect.setAttribute('y', up ? mid - bh : mid); rect.setAttribute('height', Math.max(bh, v ? 1 : 0));
        rect.setAttribute('fill', 'var(--' + color + ')'); if (on != null && on !== d) rect.setAttribute('opacity', '0.35');
        rect.dataset.day = String(d); rect.style.cursor = 'pointer';
        rect.addEventListener('click', () => pickDay(on === d ? null : d));
        svg.append(rect);
      }
    });
    const axis = document.createElementNS(NS, 'path'); axis.setAttribute('d', 'M0 ' + mid + 'H' + w); axis.setAttribute('stroke', 'var(--border-subtle)'); axis.setAttribute('stroke-width', '1'); svg.append(axis);
    const first = span[0][0], last = span[span.length - 1][0];
    const wrap = K.col(K.tight(K.L('IN AND OUT · ALPHA A DAY', 'hint'), K.sp(), K.L('IN', 'hint'), alpha(Math.round(tin * 1e6) / 1e6, 'primary'), K.L('OUT', 'hint'), alpha(Math.round(tout * 1e6) / 1e6),
      pk ? [K.L('PEAK', 'hint'), alpha(Math.round(size(pk[1]) * 1e6) / 1e6), K.L((pk[1].out > pk[1].in ? 'OUT' : 'IN') + ' · ' + day(pk[0]), 'hint')] : null),
      svg, K.tight(K.L(day(first), 'hint'), K.sp(), K.L(span.length + (span.length === 1 ? ' DAY' : ' DAYS') + (gaps ? ' · ' + gaps + ' NOT HEARD' : '') + (on != null ? ' · ' + day(on) + ' KEPT' : ''), on != null ? 'accent' : 'hint'), K.sp(), K.L(day(last), 'hint')));
    wrap.style.alignSelf = 'stretch'; wrap.dataset.chart = 'in-out'; wrap.dataset.source = fromSeries ? 'days' : 'page';
    return { node: wrap, key };
  }
  function history(ctx) {
    const player = isId(ctx.rest[0], 1) ? ctx.rest[0] : null, at = ctx.rest.indexOf('p'), page = at >= 0 && /^\d{1,4}$/.test(ctx.rest[at + 1] || '') ? Math.max(1, Number(ctx.rest[at + 1])) : 1;
    const base = '#assets/history' + (player ? '/' + player : '');
    ctx.load(async () => {
      const acct = await S.accountContext(), me = acct.player_id;
      const [h, ags, ended, days, done] = await Promise.all([S.inventoryHistory(player, page), player ? null : soft(S.energyAgreements(me)), player ? null : soft(S.rentalHistory(me)), soft(S.alphaDays(player || me, 14)),
        /* D2: proofs other players finished for you (the Cluster's record, each checked against the chain's receipt). */
        player ? null : quick(S.workDoneForYou())]);
      const credits = done && Array.isArray(done.credits) ? done.credits.filter(c => c && isId(c.helper_player, 1) && isId(c.object_id) && Number.isFinite(Number(c.ts_ms))) : [];
      /* Where each was done and whose it was (the struct's record), who did it by name, and the planet this record's player holds. */
      const [facts, cards, home] = await Promise.all([credits.length ? quick(S.placesOf(credits.map(c => c.object_id))) : null,
        credits.length && S.objectSummaries ? quick(S.objectSummaries([...new Set(credits.map(c => c.helper_player))].slice(0, 8))) : null,
        player ? quick(S.planetsOf([player])).then(m => (m && m[player]) || null) : Promise.resolve(acct.planet_id || null)]);
      const helperNames = new Map(((cards && cards.refs) || []).filter(c => c && c.kind === 'player' && typeof c.title === 'string' && c.title !== c.id).map(c => [c.id, c.title]));
      return { me, h, ags, ended, days, credits, facts: facts || {}, helperNames, home };
    }, ({ me, h, ags, ended, days, credits, facts, helperNames, home }) => {
      const owner = (h.player && h.player.player_id) || me, addr = h.addresses || {}, denoms = h.denoms || {};
      /* D2: each proof done for you lands on the record's own row for it (the mined ore, the refined Alpha, the ore seized)
         when that row is on this page: the nearest one of its kind before the Cluster heard of it. One that matches no row
         here is a row of its own, on the first page, for a struct of this player's. */
      const ledgerRows = Array.isArray(h.rows) ? h.rows : [], taken = new Set(), loose = [];
      for (const c of credits.slice().sort((a, b) => b.ts_ms - a.ts_ms)) {
        const want = DONE_ROW[String(c.category || '').toLowerCase()], ts = Number(c.ts_ms);
        let best = null;
        if (want) for (const r of ledgerRows) {
          const t = when(r.time);
          if (taken.has(r) || r.action !== want[0] || r.denom !== want[1] || r.direction !== 'credit' || t == null || t > ts + 60000 || t < ts - 15 * 60000) continue;
          if (!best || Math.abs(ts - t) < Math.abs(ts - when(best.time))) best = r;
        }
        const f = facts[c.object_id] || {}, by = { helper: c.helper_player, name: helperNames.get(c.helper_player) || null, planet: f.planet || null };
        if (best) { taken.add(best); best.__by = by; continue; }
        const oldest = ledgerRows.length ? Math.min(...ledgerRows.map(r => when(r.time)).filter(t => t != null)) : -Infinity;
        if (page === 1 && f.owner === owner && (!h.has_more || ts >= oldest)) loose.push({ __credit: c, __ms: ts, __by: by, action: String(c.category || '').toLowerCase() });
      }
      const rows = [...ledgerRows, ...loose].sort((a, b) => (tOf(b) || 0) - (tOf(a) || 0));
      const forYou = rows.some(r => r.__by);
      /* A counterparty this install holds the key of: "Name (1-N)". */
      const ours = a => { const m = /^(.*) \((1-\d{1,9})\)$/.exec(addr[a] || ''); return m ? { name: m[1], id: m[2] } : null; };
      const kindOf = r => (r.__credit ? 'foryou' : r.action === 'received' && ours(r.counterparty) ? 'swept' : r.action === 'sent' || r.action === 'received' ? r.action : r.action === 'minted' || r.action === 'burned' ? 'mint' : RAIDS[r.action] ? 'raids' : POWER.includes(r.action) ? 'power' : ORE.includes(r.action) ? 'ore' : 'other');
      const word = r => (r.__credit ? DONE_WORD[r.action] || K.up(r.action || 'PROOF') : kindOf(r) === 'swept' ? 'SWEPT' : RAIDS[r.action] || K.up(String(r.action || '—').replace(/_/g, ' ')));
      let kind = 'all', day = null, dayKey = dayOf;
      const series = days && !days.unread && Array.isArray(days.rows) ? days : null;
      const body = K.col(); body.classList.add('sx-gap'); body.style.minWidth = '0'; body.style.alignSelf = 'stretch';
      const note = K.col();
      /* SEND AGAIN / SEND BACK: the same amount of the same coin, to them, from you: previewed, then signed in place. */
      const again = async (to, r, a, label) => {
        note.replaceChildren(K.loading('CHECKING'));
        const amountBase = Number(r.amount_p != null ? String(r.amount_p).split('.')[0] : Math.round(Number(r.amount_base) || 0));
        const args = { from: me, denom: r.denom, to: [{ player: to.id, amount: amountBase }] };
        let p;
        try { p = await S.previewTransfer('send', args); } catch (e) { if (ctx.alive()) note.replaceChildren(K.failed(e)); return; }
        if (!ctx.alive()) return;
        note.replaceChildren();
        const rowsT = [['TO', named(to.id, to.name, false), 'primary'], ['AMOUNT', amount(String(amountBase), a, 'primary')], ['FROM', 'YOU ' + me], ['SIGNS', p.signs_words || '—'], ['SIGNS AS', (p.signs_as && p.signs_as.words) || 'YOU']];
        if (p.refusal || p.none_held) return void Shell.ticket({ title: label, rows: rowsT, refused: (p.refusal && p.refusal.words) || 'No held key can sign this' });
        sign(ctx, { title: label, verb: 'SEND', rows: rowsT, sign: async () => { const res = await S.sendTransfer({ act: 'send', args, preview: p, operator: me }, ctx.alive); if (!res || res.ok !== true) throw Error((res && res.refusal && res.refusal.words) || 'Not confirmed.'); return { message: (res.result && res.result.words) || 'SENT' }; } });
      };
      /* D2: who did a proof for you, and where: "BY TERN · DOCKSIDE". */
      const byCell = b => K.tight(K.L('BY', 'hint'), who(b.helper, b.name), b.planet ? K.place(b.planet) : null);
      /* D2: a raid's other side by name, and the planet it happened on: ORE TAKEN "MARROW RAIDED DOCKSIDE" (the planet this
         record's player holds), ORE SEIZED "MARROW AT BRACKEN" (the planet they hold). */
      const raidCell = (r, o) => {
        const cell = K.tight(who(o.id, o.name));
        const at = planet => { if (planet && ctx.alive()) cell.append(K.L(r.action === 'forfeited' ? 'RAIDED' : 'AT', 'hint'), K.place(planet)); };
        if (r.action === 'forfeited') at(home); else homeOf(o.id).then(at);
        return cell;
      };
      const withCell = (r, a) => {
        if (r.__credit) return byCell(r.__by);
        const mate = ours(r.counterparty);
        if (mate) return who(mate.id, mate.name);
        if (!r.counterparty) return r.__by ? byCell(r.__by) : '—';
        const cell = K.tight(K.L('…', 'hint'));
        ownerOf(String(r.counterparty)).then(o => {
          if (!ctx.alive()) return;
          if (!o) return void cell.replaceChildren(K.L('—', 'hint'));
          if (o.outside) return void cell.replaceChildren(K.L('OUTSIDE THE GAME', 'hint'));
          if (RAIDS[r.action] && o.kind === 'player') return void cell.replaceChildren(raidCell(r, o), r.__by ? K.L('· DONE BY', 'hint') : null, r.__by ? who(r.__by.helper, r.__by.name) : null);
          const k = kindOf(r), canSend = owner === me && (r.denom === 'ualpha' || /^uguild\./.test(r.denom || '')) && (k === 'sent' || k === 'received');
          cell.replaceChildren(who(o.id, o.name), canSend ? K.name(K.link(k === 'sent' ? 'SEND AGAIN' : 'SEND BACK', () => again(o, r, a, k === 'sent' ? 'Send again' : 'Send back')), (k === 'sent' ? 'Send again to ' : 'Send back to ') + (o.name || o.id)) : null);
        });
        return cell;
      };
      function paint() {
        const chartOf = inOut(rows, day, d => { day = d; paint(); }, series);
        dayKey = chartOf.key;
        const shown = rows.filter(r => (kind === 'all' || (kind === 'foryou' ? !!r.__by : kindOf(r) === kind)) && (day == null || (tOf(r) != null && dayKey(tOf(r)) === day)));
        /* D8: WHEN is the time it happened ("DEC 12 04:41"); a hundred rows that all read "1 D AGO" told nothing
           apart. How long ago, and the block, are on the cell's title. */
        const whenCell = (t, r) => { const l = K.L(t ? clockAt(t) : '—'); l.title = [t ? K.ago(t) + ' ago' : null, known(r.block_height) ? 'block ' + Number(r.block_height).toLocaleString('en-US') : null].filter(Boolean).join(' · '); return l; };
        const table = shown.length ? K.table([['WHEN', 20], ['WHAT', 20], ['AMOUNT', 26], ['WITH', 34]], shown.map(r => {
          if (r.__credit) return [whenCell(r.__ms, r), K.L(word(r)), K.L('A PROOF', 'hint'), withCell(r)];
          const info = denoms[r.denom] || {}, a = { denom: r.denom, exponent: info.exponent, display_name: info.display_name }, out = r.direction === 'debit', t = when(r.time);
          const fig = r.denom === 'ore' ? K.L(Number(r.amount_base || 0).toLocaleString('en-US') + ' ORE') : readingOf(r.precise === false ? Math.round(Number(r.amount_base) || 0) : r.amount_p != null ? String(r.amount_p).split('.')[0] : Math.round(Number(r.amount_base) || 0), a, out ? null : 'primary');
          return [whenCell(t, r), K.L(word(r), RAIDS[r.action] && out ? 'destructive' : null), K.tight(K.L(out ? '−' : '+', out ? 'hint' : 'primary'), fig, r.precise === false ? K.L('ABOUT', 'hint') : null), withCell(r, a)];
        }), { label: 'Record of coins in and out, page ' + page }) : K.empty(rows.length ? 'NONE ON THIS PAGE' : 'NOTHING RECORDED');
        /* D8: a chip is a filter over the rows on this page; it carries no count, because the page is not the record
           (a count of the hundred rows loaded read as "INFUSED · 0" beside 85,134 Alpha infused). The foot says what
           is on the page: every row of it is shown. */
        const chart = chartOf.node;
        K.put(body, chart, K.row(pick(forYou ? [...KINDS, ['foryou', 'DONE FOR YOU']] : KINDS, kind, v => { kind = v; paint(); })),
          table, note,
          K.row(K.L('PAGE ' + page, 'hint'), K.L(kind === 'all' && day == null ? K.num(rows.length) + (rows.length === 1 ? ' ROW' : ' ROWS') + ' ON THIS PAGE' : K.num(shown.length) + ' OF ' + K.num(rows.length) + ' ON THIS PAGE', 'hint'), K.sp(), page > 1 ? K.link('NEWER', base + (page > 2 ? '/p/' + (page - 1) : '')) : null, h.has_more ? K.link('OLDER', base + '/p/' + (page + 1)) : null));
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
