/* Structs Desktop — You: everything you hold, sending it, and where it came from.
 *
 *   #you/balances[/sweep]                                 all your Alpha by where it is, your guild tokens, what is infused
 *   #you/send[/to/<id>][/from/<id>][/asset/<denom>]       who needs it, and one signature for all of them
 *   #you/history[/1-N][/p/<page>]                         every coin in and out, by day; SEND AGAIN and SEND BACK
 *
 * Opened by the portrait at the top of the rail. What signs is in rooms/you-acts.js and rooms/energy-acts.js.
 */
(function () {
  'use strict';
  const K = window.Kit, S = window.ConsoleServices, Shell = window.Shell, Paint = window.ConsolePaint, P = window.ConsoleParts, X = window.ConsoleEnergy, C = window.ConsoleGuild, E = window.EnergyActs, Y = window.YouActs;
  const { chunk, scr, panel, door } = P, { n0, small, many, low, lap, go, at, button, cut, num, facts, grams, mw } = X, el = K.el, { isId, DAY_MS } = Y;
  const SUBS = [['balances', 'BALANCES'], ['send', 'SEND'], ['history', 'HISTORY']];
  const r = P.reader({
    acct: [() => S.accountContext(), 60000],
    inv: [async () => S.transferInventory((await S.accountContext()).player_id), 30000],
    inf: [() => S.infusions(), 60000], roster: [() => S.rosterNow(), 60000], stores: [() => S.transferStores(), 60000], banks: [() => S.guildBanks(), 60000],
    days: [async () => S.alphaDays((await S.accountContext()).player_id, 14), 120000], page: [() => S.inventoryHistory(null, 1), 60000], devices: [() => S.devices(), 60000],
    sent: [() => S.feed({ limit: 400 }), 60000],
  });
  const v = n => r.data[n].v, settled = n => v(n) || { unread: Error(r.data[n].err || 'Not read') };
  const big = (value, word, tone) => { const x = el('span', 'od-fig'); x.append(P.figure(el('span', 'cm-big' + (tone ? ' sui-text-' + tone : '')), value), small(word, 'hint')); return x; };
  const base = q => (q.amount_p !== null && q.amount_p !== undefined ? String(q.amount_p).split('.')[0] : String(Math.round(Number(q.amount_base) || 0)));
  const clock = t => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }), date = t => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const tokenGuild = d => { const m = /^uguild\.(0-\d{1,9})$/.exec(d || ''); return m ? m[1] : null; };

  /* ── One line of the record, in words ── */
  const WORD = { mined: 'Mined', refined: 'Refined', minted: 'Minted', burned: 'Redeemed', infused: 'Infused', migrated: 'Moved to another reactor', defusion_started: 'Taken out of a reactor', defusion_cancelled: 'Kept in the reactor', defusion_completed: 'Back from a reactor', diversion_started: 'Moving between reactors', diversion_completed: 'Moved between reactors', seized: 'Ore taken in a raid', forfeited: 'Ore lost in a raid' };
  const ours = (names, a) => { const m = /^(.*) \((1-\d{1,9})\)$/.exec((names || {})[a] || ''); return m ? { kind: 'player', id: m[2], name: m[1], ours: true } : null; };
  function amountOf(q, denoms) {
    const out = q.direction === 'debit', info = (denoms || {})[q.denom] || {}, sign = out ? '−' : '+';
    if (q.denom === 'ualpha') return sign + grams(Math.abs(Number(base(q))));
    if (q.denom === 'ore') return sign + C.ore(Math.abs(Number(q.amount_base) || 0)) + ' ore';
    const a = { denom: q.denom, exponent: info.exponent, display_name: info.display_name }; return sign + Y.units(base(q).replace(/^-/, ''), Y.expOf(a)) + ' ' + low(Y.nameOf(a));
  }
  /* What happened and with whom. The other side is an address in the record: its owner is looked up, and one whose
     owner is not found says so, never written out. */
  function wordsOf(q, names, alive, then) {
    const n = el('span', 'yo-what'), say = (text, who) => { n.replaceChildren(small(text)); if (who) n.append(at(K.link(K.up(who.name || who.id), () => Shell.open(who.id)), 'who')); if (then) then(who || null); };
    const verb = o => (q.action === 'sent' ? 'Sent to' : q.action === 'received' ? (o && o.ours ? 'Swept from' : 'Sent by') : q.action === 'seized' ? 'Ore taken from' : q.action === 'forfeited' ? 'Ore lost to' : WORD[q.action] || low(String(q.action || '—').replace(/_/g, ' ')));
    const mate = ours(names, q.counterparty); if (mate) { say(verb(mate), mate); return n; }
    say(WORD[q.action] || (q.action === 'sent' ? 'Sent' : q.action === 'received' ? 'Received' : verb()));
    if (q.counterparty && ['sent', 'received', 'seized', 'forfeited'].includes(q.action)) Y.ownerOf(String(q.counterparty)).then(o => { if (!alive()) return; if (o && o.outside) say(q.action === 'sent' ? 'Sent, owner not found' : q.action === 'received' ? 'Received, sender not found' : WORD[q.action] || (q.action === 'seized' ? 'Ore taken' : 'Ore lost')); else if (o && o.id) say(verb(o), o); });
    return n;
  }
  function again(ctx, to, q, denoms, label) {
    const me = v('acct') && v('acct').player_id, a = { denom: q.denom, exponent: ((denoms || {})[q.denom] || {}).exponent, display_name: ((denoms || {})[q.denom] || {}).display_name }, n = Number(base(q)), args = { from: me, denom: q.denom, to: [{ player: to.id, amount: n }] };
    return S.previewTransfer('send', args).then(p => {
      const rows = [['TO', Y.named(to.id, to.name, false), 'primary'], ['AMOUNT', Y.amount(String(n), a, 'primary')], ['FROM', 'YOU ' + me], ['SIGNS AS', (p.signs_as && p.signs_as.words) || 'YOU']];
      if (p.refusal || p.none_held) return Shell.ticket({ title: label, rows, refused: (p.refusal && p.refusal.words) || 'No held key can sign this' });
      return Y.sign(ctx, { title: label, verb: 'SEND', rows, sign: async () => { const t = await S.sendTransfer({ act: 'send', args, preview: p, operator: me }, ctx.alive); if (!t || t.ok !== true) throw Error((t && t.refusal && t.refusal.words) || 'Not confirmed.'); return { message: 'SENT' }; } });
    }, e => Shell.ticket({ title: label, rows: [['TO', Y.named(to.id, to.name, false)]], refused: Y.say(e) }));
  }
  function line(ctx, q, names, denoms, o) {
    const t = Y.when(q.time), x = el('div', 'yo-line'), amt = P.figure(el('span', 'yo-amt' + (q.direction === 'debit' ? (q.action === 'forfeited' ? ' sui-text-destructive' : '') : ' sui-text-primary')), amountOf(q, denoms)), end = el('span', 'yo-end');
    const when = small(t === null ? '—' : o && o.dated ? date(t) + ' ' + clock(t) : clock(t), 'hint'); when.title = t === null ? '' : K.ago(t) + ' ago' + (num(q.block_height) === null ? '' : ', block ' + n0(Number(q.block_height)));
    x.append(when, amt, wordsOf(q, names, ctx.alive, who => { end.replaceChildren(); if (o && o.acts && who && who.kind === 'player' && !who.ours && (q.denom === 'ualpha' || tokenGuild(q.denom)) && ['sent', 'received'].includes(q.action)) { const w = q.action === 'sent' ? 'SEND AGAIN' : 'SEND BACK'; end.append(K.name(button(w, 'secondary', () => again(ctx, who, q, denoms, w)), w + ' to ' + (who.name || who.id))); } }), end);
    if (q.by) x.children[2].append(small('proof by ' + (q.by.name || q.by.helper), 'hint')); return x;
  }

  /* ── Balances ── */
  function balances(ctx) {
    const mem = { act: ctx.rest[0] === 'sweep' ? 'sweep' : null };
    const root = el('div', 'cm ar eg gl'), left = chunk('eg-mainc', true), right = chunk('eg-actc gl-acts'), top = scr('yo-top'), tokens = scr('gl-list yo-tokens'), today = scr('gl-list gl-grow'), T = scr('');
    left.append(top, tokens, today); right.append(T); root.append(panel('ar-main', left, right)); ctx.host.append(root);
    const read = ['acct', 'inv', 'inf', 'roster', 'stores', 'banks', 'days', 'page'], sig = {};
    ctx.refresh = X.after(ctx, [], () => { for (const k of Object.keys(sig)) delete sig[k]; for (const n of read) r.get(n, true); });
    const me = () => v('acct') && v('acct').player_id, assets = () => (v('inv') && v('inv').assets) || [];
    const reps = () => Y.mine(v('roster'), me());
    function split() {
      const hand = assets().find(a => a.denom === 'ualpha' && !a.retained), inf = v('inf'), list = inf ? (inf.infusions || []).filter(h => h.reversible && !h.destroyed) : null, rr = reps();
      return [['In hand', v('inv') ? Number(hand ? hand.amount : 0) : null, 'a'], ['In reactors', list ? list.reduce((n, h) => n + Math.max(0, Number(h.fuel_ualpha) - (Number(h.defusing_ualpha) || 0)), 0) : null, 'b'],
        ['On your replicants', rr ? Y.sum(rr, 'alpha_ualpha') : null, 'c'], ['Coming back', inf ? Y.sum(inf.pending || [], 'amount_ualpha') : null, 'd']];
    }
    function head() {
      const parts = split(), read_ = parts.filter(p => p[1] !== null), all = read_.reduce((n, p) => n + p[1], 0), days = v('days') && v('days').rows, now = days && days[days.length - 1], since = now && num(now.start_ms) !== null ? 'since ' + (t => String(t.getHours()).padStart(2, '0') + ':' + String(t.getMinutes()).padStart(2, '0'))(new Date(now.start_ms)) : 'today', bar = el('div', 'yo-bar'), row = el('div', 'yo-parts'), first = el('div', 'gl-line');
      if (!read_.length) return top.replaceChildren(C.missing(r, ['inv', 'inf'], paint));
      first.append(big(grams(all), read_.length === parts.length ? 'Alpha, all of it' : 'Alpha read so far'), el('span', 'sp'), facts([[now && num(now.in_ualpha) !== null ? '+' + grams(now.in_ualpha) : '—', 'came in ' + since, 'primary'], [now && num(now.out_ualpha) !== null ? (num(now.out_ualpha) ? '−' : '') + grams(now.out_ualpha) : '—', 'went out ' + since]]));
      const soon = ((v('inf') && v('inf').pending) || []).map(p => num(p.eta_secs)).filter(x => x !== null).sort((a, b) => a - b)[0];
      for (const [w, n, c] of parts) {
        if (n > 0) { const s = el('span', 'yo-' + c); s.style.flexGrow = String(n / all); s.title = w + ' ' + grams(n); bar.append(s); }
        const x = el('div', 'yo-part'), h = el('span', 'yo-key'); h.append(el('i', 'yo-' + c), small(w, 'hint')); x.append(h, P.figure(el('span', 'fr-n'), n === null ? '—' : grams(n)));
        x.append(c === 'a' ? at(button('SEND', 'secondary', '#you/send'), 'send') : c === 'b' ? at(button('INFUSE', 'secondary', '#energy/capacity/infuse'), 'infuse') : c === 'c' ? at(button('SWEEP', 'secondary', () => show('sweep')), 'sweep') : small(n > 0 && soon !== undefined ? 'First in ' + low(K.span(soon)) : 'Nothing on its way', 'hint')); row.append(x);
      }
      top.replaceChildren(first, bar, row);
    }
    function coins() {
      const list = assets().filter(a => tokenGuild(a.denom) && Number(a.amount) > 0), banks = (v('banks') && v('banks').banks) || [], kids = [C.headline('GUILD TOKENS', list.length ? many(list.length, 'token') : null)];
      if (!v('inv')) kids.push(C.missing(r, ['inv'], paint)); else if (!list.length) { const n = el('div', 'gl-call'); n.append(small('You hold no guild tokens', 'hint'), el('span', 'sp'), at(button('BUY SOME', 'secondary', '#guild/bank/buy'), 'buy')); kids.push(n); }
      else {
        const cols = [['Token', 'minmax(0,1.6fr)'], ['Held', 'minmax(0,1fr)', 1], ['Worth', 'minmax(0,.8fr)', 1], ['', lap() ? '150px' : '176px', 1]], b = el('div', 'jb-body gl-body');
        b.append(...C.table(cols, list.map(a => {
          const g = tokenGuild(a.denom), bank = banks.find(z => z.denom === a.denom), n = el('span', 'gl-who'), w = el('span', 'fr-words'), acts = el('span', 'eg-acts'); w.append(cut(K.L(Y.nameOf(a))), cut(small(C.title(g), 'hint'))); n.append(C.badge(g, 24), w);
          acts.append(at(K.name(button('SEND', 'secondary', '#you/send/asset/' + encodeURIComponent(a.denom)), 'Send ' + low(Y.nameOf(a))), 'send' + g), at(K.name(button('REDEEM', 'secondary', '#guild/bank/' + g + '/redeem'), 'Redeem ' + low(Y.nameOf(a))), 'redeem' + g));
          return { key: a.denom, cells: [n, Y.units(String(a.amount), Y.expOf(a)), bank && num(bank.ratio) !== null ? grams(Number(a.amount) * Number(bank.ratio)) : '—', acts] };
        }))); kids.push(b);
      }
      tokens.replaceChildren(...kids);
    }
    function recent() {
      const h = v('page'), hd = C.headline('LATELY'), all = K.link('ALL OF IT', '#you/history'); hd.append(all); if (!h) return today.replaceChildren(hd, C.missing(r, ['page'], paint));
      const b = el('div', 'jb-body gl-body'), rows = (h.rows || []).slice(0, 12); b.append(...(rows.length ? rows.map(q => line(ctx, q, h.addresses, h.denoms, { dated: true })) : [K.L('NOTHING RECORDED', 'hint')])); today.replaceChildren(hd, b);
    }
    const show = act => { mem.act = act; sig.side = ''; history.replaceState(history.state, '', '#you/balances' + (act ? '/' + act : '')); paint(); };
    function side() {
      if (mem.act === 'sweep') {
        const hd = C.headline('SWEEP'), box = el('div', 'jb-body'); hd.append(K.link('BACK', () => show(null))); T.replaceChildren(hd, box);
        C.embed(ctx, box, c => { c.load(async () => {
          const id = (await S.accountContext()).player_id, [settings, latest, lines] = await Promise.all([Y.soft(S.orderSettings('sweep')), Y.soft(S.latestSweep(id)), Y.soft(S.orderActivity('Sweep'))]);
          const args = settings.unread ? null : { to_owner_id: id, keep_reserve: settings.keep_reserve_alpha, min_send: settings.min_send_alpha, min_charge: settings.min_charge, include_bait: settings.include_bait === true };
          return { me: id, settings, latest, lines, args, dry: args ? await Y.soft(S.sweepPreview(null, args)) : { unread: settings.unread } };
        }, d => Y.drawSweep(c, d), 'READING THE SWEEP'); }, () => { ctx.refresh(); show('sweep'); }); return;
      }
      const inf = v('inf'), b = el('div', 'eg-stl jb-body'), kept = assets().filter(a => a.retained && Number(a.amount) > 0), kids = [];
      if (kept.length) { const w = el('div', 'gl-call'); w.append(small(kept.map(a => (a.denom === 'ualpha' ? grams(Number(a.amount)) : Y.units(String(a.amount), Y.expOf(a)) + ' ' + low(Y.nameOf(a)))).join(', ') + ' is on this device'), el('span', 'sp'), at(button('COLLECT', 'primary', collect), 'collect')); kids.push(C.headline('NOT IN YOUR VAULT'), w); }
      kids.push(C.headline('IN REACTORS', inf ? null : 'Not read'));
      const own = inf ? (inf.infusions || []).filter(h => h.player_id === me() && Number(h.fuel_ualpha) > 0) : [], pend = inf ? inf.pending || [] : [], rOf = id => (inf.reactors || []).find(q => q.id === id) || { id, moniker: null };
      const nameIn = h => { const m = /^\d{1,2}-\d{1,9} · (.+)$/.exec(String(h.destination_label || '')); return m ? m[1] : h.destination_id; };
      if (!inf) kids.push(C.missing(r, ['inf'], paint)); else if (!own.some(h => h.reversible)) kids.push(Object.assign(el('div', 'gl-call'), {}));
      const last = kids[kids.length - 1]; if (inf && !own.some(h => h.reversible)) last.append(small('You have no Alpha in a reactor', 'hint'));
      for (const h of own.filter(q => q.reversible)) {
        const left_ = Number(h.fuel_ualpha) - (Number(h.defusing_ualpha) || 0), x = el('div', 'yo-inf'), a = at(door('yo-infn', 'Open ' + nameIn(h), () => Shell.open(h.destination_id)), h.destination_id), w = el('span', 'fr-words'), acts = el('span', 'eg-acts'); w.append(cut(K.L(K.up(nameIn(h)))), small(grams(left_) + ', ' + (h.validator_jailed ? 'jailed, gives nothing' : mw(h.capacity_mw)), h.validator_jailed ? 'warning' : 'hint')); a.append(K.ic('refine', 'md', 'accent-primary'), w);
        if (left_ >= 1e6) acts.append(at(button('MOVE', 'secondary', () => E.reactorTicket(ctx, inf, rOf(h.destination_id), 'migrate', h)), 'move' + h.destination_id), at(button('TAKE BACK', 'secondary', () => E.reactorTicket(ctx, inf, rOf(h.destination_id), 'defuse', h)), 'back' + h.destination_id)); x.append(a, acts); kids.push(x);
      }
      if (pend.length) kids.push(C.headline('COMING BACK'), ...pend.map(p => { const x = el('div', 'gl-call'), w = el('span', 'fr-words'); w.append(K.L(K.up(p.moniker || p.reactor_id)), small(grams(p.amount_ualpha) + (num(p.eta_secs) === null ? '' : ' in ' + low(K.span(p.eta_secs))), 'hint')); x.append(w, el('span', 'sp'), at(button('LEAVE IT IN', 'secondary', () => E.keepInTicket(ctx, inf, rOf(p.reactor_id), p)), 'keep' + p.reactor_id)); return x; }));
      const gens = own.filter(h => !h.reversible); if (gens.length) kids.push(C.headline(lap() ? 'GENERATORS' : 'SPENT IN GENERATORS', lap() ? 'Spent' : 'Never comes back'), ...gens.map(h => { const a = at(door('eg-set', 'Open ' + h.destination_id, () => Shell.open(h.destination_id)), h.destination_id), w = el('span', 'fr-words'); w.append(cut(K.L(K.structName(nameIn(h)))), small(grams(h.fuel_ualpha) + (h.destroyed ? ', destroyed' : ', ' + mw(h.capacity_mw)), h.destroyed ? 'destructive' : 'hint')); a.append(K.ic('refine', 'md', 'text-hint'), w); return a; }));
      const guilds = ((v('stores') && v('stores').guilds) || []).filter(g => g.signs_as && g.signs_as.held);
      if (guilds.length) kids.push(C.headline(lap() ? 'TREASURIES' : 'TREASURIES YOU SPEND FROM'), ...guilds.map(g => C.way('store' + g.guild_id, 'guild', K.up(g.name || g.guild_id), num(g.vault_ualpha) === null ? 'Not read' : grams(g.vault_ualpha), go('#guild/bank/' + g.guild_id))));
      b.append(...kids); T.replaceChildren(b);
    }
    function collect() {
      return S.retainedPreview(me()).then(p => Shell.ticket(p.ok !== true ? { title: 'Collect', rows: [['INTO', 'YOUR VAULT']], refused: (p.problems || []).join(' · ') || 'Refused' }
        : { title: 'Collect', verb: 'COLLECT', rows: [...(p.coins || []).map(c => ['COLLECTS', Y.amount(c.amount, c), 'primary']), ['INTO', 'YOUR VAULT']], sign: async () => { await S.collectRetained({ operator: me(), player: me(), preview: p }, ctx.alive); return { message: 'COLLECTED' }; } }), e => Shell.ticket({ title: 'Collect', rows: [['INTO', 'YOUR VAULT']], refused: Y.say(e) })).then(ok => { if (ok && ctx.alive()) ctx.refresh(); });
    }
    function paint() {
      if (!ctx.alive()) return;
      const once = (k, names, f, extra) => { const s = JSON.stringify([extra || '', names.map(n => [r.data[n].at, r.data[n].err])]); if (sig[k] !== s) { sig[k] = s; f(); } };
      once('head', ['inv', 'inf', 'roster', 'days'], head); once('coins', ['inv', 'banks'], coins); once('today', ['page'], recent); once('side', mem.act ? [] : ['inv', 'inf', 'stores', 'acct'], side, mem.act);
    }
    r.follow(ctx, read, paint); paint();
  }

  /* ── Send ── */
  const VIEWS = [['guild', 'YOUR GUILD'], ['reps', 'YOUR REPLICANTS'], ['before', 'SENT BEFORE']], PAGE = 60, st = { view: 'guild' };
  function send(ctx) {
    const arg = k => { const i = ctx.rest.indexOf(k); return i >= 0 ? ctx.rest[i + 1] || null : null; }, want = { to: isId(arg('to'), 1) || isId(arg('to'), 0) ? arg('to') : null, from: arg('from'), asset: arg('asset') };
    const root = el('div', 'cm ar eg gl'), left = chunk('eg-mainc', true), right = chunk('eg-actc gl-acts yo-form'), main = scr('gl-list gl-grow'), T = scr(''), form = el('div', 'jb-body'), body = el('div', 'jb-body gl-body'), tabs = el('div', 'gl-seg');
    let q = '', look = null, turn = 0, timer = null, f = null, page = 0; ctx.cleanup(() => clearTimeout(timer));
    const find = K.entry('Find anybody by name, id or address', 'NAME, ID OR ADDRESS', '', x => { q = x.trim(); page = 0; look = null; const mine = ++turn; clearTimeout(timer); if (q.length > 1) timer = setTimeout(() => S.sendLookup(q).then(a => { if (mine === turn && ctx.alive()) { look = a || { hits: [] }; list(); } }, e => { if (mine === turn && ctx.alive()) { look = { hits: [], why: Y.say(e) }; list(); } }), 250); list(); });
    find.classList.add('gl-find'); const hd = el('div', 'sui-screen-info fr-hd'), foot = el('div', 'gl-pager'); hd.append(find, el('span', 'sp'), tabs); main.append(hd, body, foot); T.append(form); left.append(main); right.append(T); root.append(panel('ar-main', left, right)); ctx.host.append(root);
    const members = C.of(null), me = () => v('acct') && v('acct').player_id;
    ctx.refresh = X.after(ctx, [], () => { for (const n of ['inv', 'roster', 'stores', 'sent']) r.get(n, true); f = null; members.get('members', true); paint(); });
    const before = () => { const out = new Map(); for (const l of ((v('sent') && v('sent').lines) || [])) if (/^sent\b/i.test(l.words || '')) for (const x of l.refs || []) if (x.kind === 'player' && isId(x.id, 1) && x.id !== me() && !out.has(x.id)) out.set(x.id, { id: x.id, name: x.label, t: l.t_ms }); return out; };
    function rows() {
      const gid = v('acct') && v('acct').guild_id, sent = before(), rr = Y.mine(v('roster'), me()) || [], mem = ((members.data.members.v && members.data.members.v.members) || []).filter(m => m.player_id !== me()), rid = new Set(rr.map(x => x.player_id));
      const person = m => ({ hit: () => f.playerHit(m.player_id, m.name, gid, m.planet_id), id: m.player_id, name: m.name, sub: m.online === false ? 'In the dark' : num(m.headroom_mw) !== null ? mw(m.headroom_mw) + ' spare' : 'Rank ' + (m.rank ?? '—'), tone: m.online === false ? 'destructive' : 'hint', ore: num(m.ore), alpha: null, dark: m.online === false ? 0 : 1, spare: num(m.headroom_mw) });
      const rep = m => ({ hit: () => f.playerHit(m.player_id, m.name, gid, m.planet_id), id: m.player_id, name: m.name, sub: 'Your replicant', tone: 'hint', ore: num(m.ore), alpha: num(m.alpha_ualpha), dark: 1, spare: null });
      if (st.view === 'before') return [...sent.values()].map(x => { const m = mem.find(z => z.player_id === x.id), p = m ? person(m) : { hit: () => f.playerHit(x.id, x.name, null), id: x.id, name: x.name, ore: null, alpha: null, dark: 1 }; return Object.assign(p, { sub: 'Sent ' + low(K.ago(x.t)) + ' ago', tone: 'hint' }); });
      if (st.view === 'reps') return rr.map(rep).sort((a, b) => (b.alpha || 0) - (a.alpha || 0));
      return mem.filter(m => !rid.has(m.player_id)).map(person).sort((a, b) => a.dark - b.dark || (a.spare === null ? 1e18 : a.spare) - (b.spare === null ? 1e18 : b.spare));
    }
    function list() {
      tabs.replaceChildren(...VIEWS.map(([k, w]) => { const c = K.chip(w, st.view === k && !q, () => { st.view = k; page = 0; list(); }); c.dataset.at = 'v' + k; return c; }));
      if (!f) return body.replaceChildren(C.missing(r, ['acct', 'inv'], paint));
      const on = new Set(f.chosen()), lq = q.toLowerCase(), local = rows().filter(x => !q || String(x.name || '').toLowerCase().includes(lq) || x.id === q), seen = new Set(local.map(x => x.id)), found = q && look ? (look.hits || []).filter(h => !seen.has(h.id)).map(h => ({ hit: () => h, id: h.id || 'address', name: h.kind === 'address' ? 'An address outside the game' : h.name || h.id, sub: h.kind === 'address' ? 'No player holds it' : (h.kind === 'guild' ? 'A guild’s treasury' : h.guild_name || h.guild_id || 'No guild'), tone: h.kind === 'address' ? 'warning' : 'hint', out: h.kind === 'address', guild: h.kind === 'guild', ore: null, alpha: null })) : [];
      const all = found.concat(local), shown = all.slice(page * PAGE, page * PAGE + PAGE), reps = st.view === 'reps' && !q, ores = shown.some(x => x.ore !== null && x.ore !== undefined), cols = [['Who', 'minmax(0,2.4fr)'], ...(ores ? [['Ore', 'minmax(0,.6fr)', 1]] : []), ...(reps ? [['Alpha', 'minmax(0,.7fr)', 1]] : []), ['', '40px', 1]];
      const e = st.view === 'guild' ? ['members'] : [], bad = st.view === 'guild' && members.data.members.err;
      X.swap(body, ...(shown.length ? C.table(cols, shown.map(x => { const n = el('span', 'gl-who'), w = el('span', 'fr-words'); w.append(cut(K.L(K.up(x.name || x.id))), cut(small(x.sub, x.tone))); n.append(x.out ? K.ic('link-out', 'md', 'text-hint') : x.guild ? C.badge(x.id, 24) : C.pface(x.id, 28), w); const h = on.has(x.id); return { key: 'p' + x.id, on: h, label: 'Send to ' + (x.name || x.id), act: () => { f.choose(x.hit()); list(); }, cells: [n, ...(ores ? [x.ore === null || x.ore === undefined ? '—' : C.ore(x.ore)] : []), ...(reps ? [x.alpha === null ? '—' : grams(x.alpha)] : []), K.ic(h ? 'okay' : 'chevron-right', 'md', 'accent-secondary')] }; }))
        : [(() => { const n = el('div', 'eg-none'); n.append(K.L(q && !look && q.length > 1 ? 'LOOKING' : bad ? 'NOT READ' : !q && e.length && !members.data.members.v ? 'READING' : 'NOBODY', bad ? 'warning' : 'hint'), ...(q && look && look.why ? [small(look.why, 'hint')] : bad ? [small(bad, 'hint')] : [])); return n; })()]));
      foot.hidden = all.length <= PAGE; const step = (w, d, off) => { const b = button(w, 'secondary', () => { page += d; body.scrollTop = 0; list(); }); if (off) K.disable(b, true); return at(b, w); }; foot.replaceChildren(small(n0(page * PAGE + 1) + ' to ' + n0(page * PAGE + shown.length) + ' of ' + n0(all.length), 'hint'), el('span', 'sp'), step('BACK', -1, !page), step('MORE', 1, (page + 1) * PAGE >= all.length));
      P.learn(shown.filter(x => isId(x.id, 1)).slice(0, 40).map(x => x.id), () => { if (ctx.alive()) for (const n of body.querySelectorAll('[data-at^="p1-"] .gl-face')) { const id = n.closest('[data-at]').dataset.at.slice(1); n.replaceWith(C.pface(id, 28)); } });
    }
    let dip = null, waited = false;
    function build() {
      const acct = v('acct'); if (f || !acct || !v('inv') || !(v('roster') || r.data.roster.err) || !(v('stores') || r.data.stores.err) || !(v('devices') || r.data.devices.err) || !waited) return;
      C.embed(ctx, form, c => { f = Y.drawSend(c, { acct, me: acct.player_id, inv: v('inv'), stores: settled('stores'), roster: settled('roster'), dip, dev: settled('devices') }, want); return f.node; }, () => ctx.refresh()); list();
    }
    /* Whose friend or rival each one is comes from your guild's lists; the form waits for it only briefly. */
    r.get('acct').then(() => { const g = v('acct') && v('acct').guild_id; return isId(g, 0) ? Y.quick(S.guildDiplomacy(g), 3000) : null; }).then(d => { dip = d; waited = true; if (ctx.alive()) paint(); });
    let was = ''; function paint() { if (!ctx.alive()) return; if (!f) build(); const s = JSON.stringify(['acct', 'inv', 'sent'].map(n => [r.data[n].at, r.data[n].err]).concat([[members.data.members.at, members.data.members.err, !!f]])); if (s !== was) { was = s; if (!f) form.replaceChildren(C.missing(r, ['acct', 'inv'], paint)); list(); } }
    r.follow(ctx, ['acct', 'inv', 'roster', 'stores', 'devices', 'sent'], paint); members.follow(ctx, ['members'], paint); paint();
  }

  /* ── History ── */
  const KINDS = [['all', 'ALL', () => true], ['in', 'CAME IN', q => q.direction !== 'debit'], ['out', 'WENT OUT', q => q.direction === 'debit'], ['sent', 'SENT', q => q.action === 'sent'], ['raids', 'RAIDS', q => !!Y.RAIDS[q.action]], ['ore', 'ORE', q => ['mined', 'refined'].includes(q.action)], ['reactors', 'REACTORS', q => Y.POWER.includes(q.action)], ['tokens', 'GUILD TOKENS', q => !!tokenGuild(q.denom)]];
  const DONE = { mine: ['mined', 'ore'], refine: ['refined', 'ualpha'], raid: ['seized', 'ore'] }, utc = t => Math.floor(t / DAY_MS) * DAY_MS;
  function drawDays(x, w, h, rows, on) {
    const heard = rows.filter(d => d.in !== null || d.out !== null), top = Math.max(1, ...heard.map(d => Math.max(d.in || 0, d.out || 0))), mid = Math.round((h - 14) / 2), slot = w / rows.length, bw = Math.max(6, Math.round(slot * .62)); x.font = '8px DirectiveZero'; x.textBaseline = 'top'; x.textAlign = 'center';
    x.fillStyle = Paint.colour('border-subtle'); x.fillRect(0, mid, w, 1);
    rows.forEach((d, i) => {
      const cx = Math.round(slot * i + slot / 2), dim = on !== null && on !== d.t; x.globalAlpha = dim ? .35 : 1;
      if (d.in === null && d.out === null) { x.fillStyle = Paint.colour('text-hint'); x.fillText('Not kept', cx, mid - 12); }
      const bar = (n, up, c) => { const H = n ? Math.max(2, Math.round(n / top * (mid - 14))) : 0; if (!H) return; x.fillStyle = Paint.colour(c); x.fillRect(cx - bw / 2, up ? mid - H : mid + 1, bw, H); x.fillStyle = Paint.colour('text-body'); if (slot > 44) x.fillText(grams(n), cx, up ? mid - H - 10 : mid + H + 3); };
      bar(d.in, true, 'accent-primary'); bar(d.out, false, 'accent-secondary'); x.fillStyle = Paint.colour('text-hint'); if (slot > 44 || i % 2 === rows.length % 2 - 1 || i % 2 === 0) x.fillText(new Date(d.t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }), cx, h - 9); x.globalAlpha = 1;
    });
    x.textAlign = 'left';
  }
  function past(ctx) {
    const who = isId(ctx.rest[0], 1) ? ctx.rest[0] : null, i = ctx.rest.indexOf('p'), page = i >= 0 && /^\d{1,4}$/.test(ctx.rest[i + 1] || '') ? Math.max(1, Number(ctx.rest[i + 1])) : 1, base_ = '#you/history' + (who ? '/' + who : '');
    const root = el('div', 'cm ar eg gl'), left = chunk('eg-mainc', true), top = scr('yo-days'), main = scr('gl-list gl-grow'), tabs = el('div', 'gl-seg'), hd = el('div', 'sui-screen-info fr-hd'), body = el('div', 'jb-body gl-body'), foot = el('div', 'gl-pager'), cv = el('canvas', 'yo-cv'), info = el('div', 'gl-line');
    let kind = 'all', day = null, plot = null, days = []; hd.append(tabs); main.append(hd, body, foot); top.append(info, cv); left.append(top, main); root.append(panel('ar-main', left)); ctx.host.append(root);
    const h = P.reader({ rows: [() => S.inventoryHistory(who, page), 60000], days: [async () => S.alphaDays(who || (await S.accountContext()).player_id, 14), 120000], done: [async () => (who ? null : Y.quick(S.workDoneForYou())), 120000] });
    ctx.refresh = X.after(ctx, [], () => { h.get('rows', true); h.get('days', true); r.get('page', true); });
    function chart() {
      const d = h.data.days.v; days = ((d && d.rows) || []).map(q => ({ t: num(q.start_ms), in: num(q.in_ualpha), out: num(q.out_ualpha) })); const heard = days.filter(q => q.in !== null || q.out !== null), hand = !who && ((v('inv') && v('inv').assets) || []).find(a => a.denom === 'ualpha' && !a.retained), pl = h.data.rows.v && h.data.rows.v.player;
      info.replaceChildren(...(who ? [big(K.up((pl && pl.name) || who), 'The record of ' + who), at(K.link('YOURS', '#you/history'), 'yours')] : [big(hand ? grams(Number(hand.amount)) : '—', 'in hand now')]), el('span', 'sp'), facts([[heard.length ? '+' + grams(heard.reduce((n, q) => n + (q.in || 0), 0)) : '—', 'came in, ' + many(heard.length, 'day'), 'primary'], [heard.length ? '−' + grams(heard.reduce((n, q) => n + (q.out || 0), 0)) : '—', 'went out']]));
      cv.hidden = !days.length; if (days.length && !plot) { plot = Paint.stage(cv, (x, w, H) => drawDays(x, w, H, days, day)); ctx.cleanup(() => { if (plot && plot.stop) plot.stop(); }); } if (days.length) plot.draw();
    }
    cv.addEventListener('click', e => { if (!days.length || !cv.clientWidth) return; const b = cv.getBoundingClientRect(), d = days[Math.min(days.length - 1, Math.floor((e.clientX - b.left) / b.width * days.length))]; day = day === d.t ? null : d.t; if (plot && plot.draw) plot.draw(); list(); });
    cv.setAttribute('role', 'img'); cv.setAttribute('aria-label', 'Alpha in and out each day');
    function list() {
      const x = h.data.rows.v; tabs.replaceChildren(...KINDS.filter(([k]) => !lap() || !['ore', 'reactors'].includes(k)).map(([k, w]) => { const c = K.chip(w, kind === k, () => { kind = k; list(); }); c.dataset.at = 'k' + k; return c; }));
      if (!x) return body.replaceChildren(C.missing(h, ['rows'], list)); const rows = x.rows || [], taken = new Set();
      /* A proof somebody else hashed for you belongs to the row it made: the nearest one of its kind just before it was heard of. */
      for (const c of ((h.data.done.v && h.data.done.v.credits) || [])) { const w = DONE[low(c && c.category)], ts = Number(c && c.ts_ms); if (!w || !isId(c.helper_player, 1)) continue; const m = rows.filter(q => !taken.has(q) && q.action === w[0] && q.denom === w[1] && Y.when(q.time) !== null && Math.abs(ts - Y.when(q.time)) < 15 * 60000).sort((a, b) => Math.abs(ts - Y.when(a.time)) - Math.abs(ts - Y.when(b.time)))[0]; if (m) { taken.add(m); m.by = { helper: c.helper_player, name: P.nameOf(c.helper_player) }; } }
      const test = KINDS.find(k => k[0] === kind)[2], shown = rows.filter(q => test(q) && (day === null || utc(Y.when(q.time) || 0) === day));
      X.swap(body, ...(shown.length ? shown.map(q => line(ctx, q, x.addresses, x.denoms, { dated: true, acts: !who })) : [(() => { const n = el('div', 'eg-none'); n.append(K.L(rows.length ? 'NONE ON THIS PAGE' : 'NOTHING RECORDED', 'hint')); return n; })()]));
      const go_ = (w, to, off) => { const b = button(w, 'secondary', base_ + (to > 1 ? '/p/' + to : '')); if (off) K.disable(b, true); return at(b, w); };
      foot.replaceChildren(small('Page ' + page + (shown.length !== rows.length ? ', ' + n0(shown.length) + ' of its ' + n0(rows.length) + ' lines' : ', ' + many(rows.length, 'line')) + (day === null ? '' : ', ' + date(day + DAY_MS / 2) + ' only'), 'hint'), el('span', 'sp'), go_('NEWER', page - 1, page < 2), go_('OLDER', page + 1, !x.has_more));
    }
    h.follow(ctx, ['rows', 'days', 'done'], () => { if (ctx.alive()) { chart(); list(); } }); r.follow(ctx, ['inv', 'acct'], () => { if (ctx.alive()) chart(); }); chart(); list();
  }

  const render = ctx => (ctx.sub === 'send' ? send(ctx) : ctx.sub === 'history' ? past(ctx) : balances(ctx));
  Shell.register('you', { title: 'You', about: 'Balances, send, history', bare: true, subs: SUBS, render });
  window.ConsoleYou = { reader: r };
})();
