/* Structs Desktop — comms acts: what a conversation lets you sign, each through its own ticket (Shell.ticket).
 * A send, a rental's EXTEND / SET POWER / END, letting someone rent, inviting, asking for power and adding it, buying a
 * rank. The Console opens the same send ticket over any page: window.ConsoleSendTicket(to, name, ctx). */
(function () {
  'use strict';
  const K = window.Kit, S = window.ConsoleServices, Shell = window.Shell;
  const { PLAYER_ID, css, el1, gUnit, hub, idText, inp, menuMemo, nameOf, pp, say, sideTone } = window.Comms;
  /* A length of time a renter can add up: minutes under an hour, hours and minutes under a day (1 H 28 MIN), then
     K.span. Rentals are counted at the chain's measured block time, so a card and its ticket agree. */
  function span(secs) {
    const t = Math.max(0, Math.round(Number(secs) || 0));
    if (t < 60) return t + ' S';
    if (t < 3600) return Math.round(t / 60) + ' MIN';
    if (t < 86400) { const h = Math.floor(t / 3600), m = Math.round((t % 3600) / 60); return m === 60 ? (h + 1) + ' H' : m ? h + ' H ' + m + ' MIN' : h + ' H'; }
    return K.span(t);
  }
  const lasts = (blocks, secs) => (Number(blocks) > 0 ? span(Number(blocks) * (secs || blockSecs())) : '—');

  /* ── E: what a message lets you sign, in place ─────────────────────────────────────────────────────────────────
     A rental after RENT (renew, set power, end), the seller's LET <NAME> RENT on a guild-only offer, a person's
     ADD POWER / SEND / INVITE, a rank bought from a guild card. Every act signs through Shell.ticket over the
     conversation; nothing here navigates away. */
  const ES = {};
  const blockSecs = () => window.StructsUnits.blockSecs();
  /* One length of time for a rental, the cards' (hours and minutes), so a card and its ticket add up. */
  ES.lasts = (blocks, secs) => lasts(blocks, secs || blockSecs());
  ES.blockSecs = blockSecs;
  /* An agreement's cost: capacity (mW) ÷ the mW one rate buys × blocks × rate, exact. */
  ES.cost = (terms, blocks) => { try { return window.EnergyMath ? BigInt(window.EnergyMath.cost(terms.capacity, blocks, terms.rate, terms.rate_capacity)) : BigInt(String(terms.capacity)) * BigInt(blocks) * BigInt(String(terms.rate)) / BigInt(terms.rate_capacity || 1); } catch (e) { return null; } };
  ES.coin = (base, denom) => (base == null ? '—' : /^ualpha$/.test(String(denom || 'ualpha')) ? K.gramsWord(base) : String(base) + ' ' + K.up(String(denom || '')));
  ES.watts = text => { const m = /^\s*([\d.,]+)\s*(gw|mw|kw|w)?\s*$/i.exec(String(text || '')), n = m ? Number(m[1].replace(/,/g, '')) : NaN; return n > 0 ? Math.round(n * ({ gw: 1e12, mw: 1e9, kw: 1e6, w: 1e3 }[(m[2] || 'w').toLowerCase()])) : 0; };
  const unconfirmed = (r, done) => ({ message: r && r.state === 'unconfirmed' ? 'UNCONFIRMED · ' + (r.reason || '') : done });
  async function termsOr(title, id) { try { return await S.agreementTerms(id); } catch (e) { Shell.ticket({ title, rows: [], refused: say(e) }); return null; } }
  /* EXTEND: blocks added at the offer's rate, the new end — AgreementDurationIncrease. */
  ES.renew = async (id, a, max) => {
    const terms = await termsOr('EXTEND RENTAL ' + id, id); if (!terms) return false;
    let add = 1000;
    const ends = K.L(''), cost = K.L(''), limit = K.L('');
    const paint = () => {
      const ok = Number.isSafeInteger(add) && add > 0, len = ok && a ? Number(a.end_block) - Number(a.start_block) + add : null;
      ends.textContent = ok ? 'IN ' + ES.lasts((Number(a && a.blocks_remaining) || 0) + add) : '—';
      cost.textContent = ok ? ES.coin(ES.cost(terms, add), terms.denom) : '—';
      limit.textContent = max && len != null ? (len <= max ? max.toLocaleString('en-US') + ' BLOCKS · FITS' : max.toLocaleString('en-US') + ' BLOCKS · TOO LONG') : '—';
    };
    const field = K.input('Blocks to add', 'BLOCKS', String(add), v => { add = Math.round(Number(String(v).replace(/,/g, ''))); paint(); });
    paint();
    return Shell.ticket({ title: 'EXTEND RENTAL ' + id, verb: 'EXTEND', w: 320,
      rows: [['RENTAL', id + ' · ' + K.watts(Number(terms.capacity)).textContent], ['ENDS NOW', 'IN ' + ES.lasts(a && a.blocks_remaining), 'warning'], ['ADD BLOCKS', field], ['ENDS AFTER', ends, 'primary'], ['COSTS', cost], max ? ['TERM LIMIT', limit] : null],
      sign: async () => {
        if (!(add > 0)) throw Error('Name the blocks to add.');
        return unconfirmed(await S.extendAgreement(terms, (BigInt(String(terms.end_block)) + BigInt(add)).toString(), () => true), 'EXTENDED');
      } });
  };
  /* SET POWER: less runs longer at no cost, more runs shorter; more is shut when the term would fall under the
     offer's minimum — AgreementCapacityDecrease / Increase. */
  ES.setPower = async (id, a, min) => {
    const terms = await termsOr('SET POWER · RENTAL ' + id, id); if (!terms) return false;
    const now = Number(terms.capacity), left = Number(a && a.blocks_remaining) || 0;
    let mw = Math.max(1000, Math.round(now / 2000) * 1000);
    const ends = K.L(''), why = K.L('');
    const leftAfter = () => (mw > 0 ? Math.floor((left * now) / mw) : 0);
    const shut = () => (mw > now && min && leftAfter() < min ? 'THE TERM WOULD FALL UNDER THE OFFER\'S ' + min.toLocaleString('en-US') + ' BLOCKS' : '');
    const paint = () => { ends.textContent = mw > 0 ? 'IN ' + ES.lasts(leftAfter()) : '—'; why.textContent = shut() || (mw > now ? 'RUNS SHORTER' : 'RUNS LONGER'); };
    const field = K.input('Power', 'POWER · 250 W', K.watts(mw).textContent, v => { mw = ES.watts(v); paint(); });
    paint();
    return Shell.ticket({ title: 'SET POWER · RENTAL ' + id, verb: 'SET POWER', w: 320,
      rows: [['NOW', K.watts(now).textContent + ' · ENDS IN ' + ES.lasts(left)], ['SET TO', field], ['ENDS AFTER', ends, 'primary'], ['COSTS', 'NOTHING MORE'], ['SO', why]],
      sign: async () => {
        if (!(mw > 0) || mw === now) throw Error('Name a different power.');
        if (shut()) throw Error(shut());
        return unconfirmed(await S.changeAgreement(terms, 'capacity', String(mw), () => true), mw > now ? 'MORE POWER' : 'LESS POWER');
      } });
  };
  /* END: the power goes now, and the allocation with it — AgreementClose. */
  ES.end = async (id, a) => {
    const terms = await termsOr('END RENTAL ' + id, id); if (!terms) return false;
    return Shell.ticket({ title: 'END RENTAL ' + id, verb: 'END RENTAL', tone: 'destructive',
      rows: [['POWER', K.watts(Number(terms.capacity)).textContent], ['TIME LEFT UNUSED', ES.lasts(a && a.blocks_remaining)], ['YOU LOSE', K.watts(Number(terms.capacity)).textContent, 'warning'], a && a.allocation_id ? ['ENDS WITH IT', 'ALLOCATION ' + a.allocation_id] : null],
      sign: async () => unconfirmed(await S.changeAgreement(terms, 'close', null, () => true), 'ENDED') });
  };
  /* LET <NAME> RENT: that player may rent this guild-only offer; everyone else stays shut — PermissionGrantOnObject
     (the offer's rent right, by name, ADDED to whatever else they hold on it). */
  ES.letRent = async (provider, pid, name) => {
    const title = 'LET ' + K.up(name || pid) + ' RENT';
    let p;
    try { p = await S.objectGrantPreview(provider, pid, 262144); } catch (e) { return Shell.ticket({ title, rows: [], refused: say(e) }); }
    const rows = [['OFFER', provider], ['WHO', K.up(name || pid) + (name && name !== pid ? ' · ' + pid : '')], ['MAY', 'RENT FROM THIS OFFER'], ['EVERYONE ELSE', 'STILL GUILD ONLY'], ['COSTS', 'NOTHING']]
      .concat(((p && p.rows) || []).filter(r => Array.isArray(r) && r[0] != null).slice(0, 4).map(r => [r[0], r[1] == null ? '—' : String(r[1]), r[2] || null]));
    if (!p || !p.ok) return Shell.ticket({ title, rows, refused: K.up(String(((p && p.problems) || [])[0] || 'Not possible.')) });
    return Shell.ticket({ title, rows, verb: title, note: (p.warnings || [])[0] || null, sign: async () => { const r = await p.sign(); return { message: r && r.tx ? 'LET IN · ' + String(r.tx).slice(0, 10) : 'LET IN' }; } });
  };
  /* ── SEND: the one ticket for a send to one player, here and in the Console (window.ConsoleSendTicket) ──────
     From you (PlayerSend) or a treasury you may spend (VaultSend), each with what it holds (mcp_inventory,
     mcp_alpha_stores); the coin (Alpha, or another the source holds); the amount with its unit and quick amounts;
     what it leaves; who signs (the backend's preview); the plan on the commit, shut with its reason until the chain
     would take it. A send cannot be taken back: it keeps its ticket. */
  const SEND = { seq: 0 };
  const coinExp = c => (c.denom === 'ualpha' ? 6 : Number.isInteger(c.exponent) ? c.exponent : /^u/.test(c.denom || '') ? 6 : 0);
  /* Alpha is typed and said in grams: its unit after the field is "g"; its name in a title is ALPHA. */
  const coinUnit = c => (c.denom === 'ualpha' ? 'g' : K.up(c.display_name || c.guild_tag || c.denom || '—'));
  const coinName = c => (c.denom === 'ualpha' ? 'ALPHA' : coinUnit(c));
  const bigOf = v => { try { return v == null || v === '' ? null : BigInt(String(v).replace(/\.\d*$/, '')); } catch (e) { return null; } };
  /* "25" → 25000000n in a coin of exponent 6; null for anything that is not a plain positive amount of it. Alpha is
     typed in grams and may carry its unit ("1.5kg", "250mg"): read exactly by StructsUnits.parseGrams. */
  /* The unit a player typed, read without regard to case where that is unambiguous (G, KG, UG are g, kg, µg); only
     mg (milligram) and Mg (megagram) differ by case alone, so "MG" is asked about, never guessed. */
  const TYPED_UNIT = { g: 'g', kg: 'kg', ug: '\u00b5g', '\u00b5g': '\u00b5g', '\u03bcg': '\u00b5g', gg: 'Gg', tg: 'Tg', pg: 'Pg' };
  function typedGrams(text) {
    const m = /^([\d,]*\.?\d*)\s*([A-Za-z\u00b5\u03bc]+)$/.exec(String(text || '').trim());
    if (!m) return null;
    const u = m[2], unit = u === 'mg' || u === 'Mg' ? u : u.toLowerCase() === 'mg' ? '' : TYPED_UNIT[u.toLowerCase()];
    if (unit === '') return { why: 'MG IS mg (MILLIGRAMS) OR Mg (MEGAGRAMS): TYPE WHICH' }; /* (= MG_WHY, drawn by whyNode) */
    return unit ? { text: m[1] + unit } : { why: 'NOT AN AMOUNT' };
  }
  function baseOf(text, exp, c) {
    if (c && c.denom === 'ualpha' && window.StructsUnits && /[a-z\u00b5\u03bc]\s*$/i.test(String(text || '').trim())) { const t = typedGrams(text); if (!t || t.why) return null; const u = window.StructsUnits.parseGrams(t.text); return u != null && u > 0 ? BigInt(u) : null; }
    const m = /^(\d+)(?:\.(\d*))?$/.exec(String(text == null ? '' : text).trim().replace(/,/g, ''));
    if (!m || (m[2] || '').length > exp) return null;
    const n = BigInt(m[1]) * 10n ** BigInt(exp) + BigInt((m[2] || '').padEnd(exp, '0') || '0');
    return n > 0n && n <= BigInt(Number.MAX_SAFE_INTEGER) ? n : null;
  }
  /* Base units in whole coins, every digit kept: 25000000n → "25" (grouped: "2,418.5"). */
  function wholeOf(n, c, grouped) {
    const exp = coinExp(c), d = 10n ** BigInt(exp), frac = exp ? (n % d).toString().padStart(exp, '0').replace(/0+$/, '') : '';
    return (grouped ? (n / d).toLocaleString('en-US') : (n / d).toString()) + (frac ? '.' + frac : '');
  }
  /* A balance as a reading, not every digit: "1.25K TIDE" (Alpha's reading is K.grams'). */
  function coinRead(n, c) {
    const v = Number(n) / 10 ** coinExp(c), big = Math.abs(v) >= 1e6 ? [1e6, 'M'] : Math.abs(v) >= 1e3 ? [1e3, 'K'] : [1, ''];
    const t = Math.trunc((v / big[0]) * 100) / 100;
    return t.toLocaleString('en-US', { maximumFractionDigits: 2 }) + big[1] + ' ' + coinUnit(c);
  }
  /* "2,418.5g", "250mg", "2 TIDE": Alpha exactly, in grams. */
  const coinSaid = (n, c) => (c.denom === 'ualpha' ? K.gramsWord(n, { exact: true }) : wholeOf(n, c, true) + ' ' + coinUnit(c));
  /* What can be sent from: you, and every treasury one of your identities signs for. A read that failed leaves the
     balance unknown (—), never 0; the preview's own balance stands in for it once there is an amount. */
  async function sendSources(me, guild) {
    const [inv, stores] = await Promise.all([Promise.resolve().then(() => S.transferInventory(me)).catch(() => null), Promise.resolve().then(() => (S.transferStores ? S.transferStores() : null)).catch(() => null)]);
    const coin = a => ({ denom: a.denom, exponent: a.exponent, display_name: a.display_name, guild_tag: a.guild_tag, held: bigOf(a.amount_exact != null ? a.amount_exact : a.amount) });
    const alphaFirst = (list, alpha) => { const a = list.filter(c => c.denom === 'ualpha'), rest = list.filter(c => c.denom !== 'ualpha' && (c.held || 0n) > 0n); return (a.length ? a.slice(0, 1) : [{ denom: 'ualpha', held: alpha }]).concat(rest); };
    const assets = inv && Array.isArray(inv.assets) ? inv.assets.filter(a => a && a.denom && a.sendable && !a.retained) : null;
    const you = { key: 'you', act: 'send', label: 'YOU', coins: assets ? alphaFirst(assets.map(coin), 0n) : [{ denom: 'ualpha', held: null }] };
    const rows = stores && Array.isArray(stores.guilds) ? stores.guilds : null;
    const treasuries = rows
      ? rows.filter(g => g && /^0-\d{1,9}$/.test(g.guild_id || '') && g.signs_as).map(g => ({ key: g.guild_id, guild: g.guild_id, act: 'guild_send', own: g.guild_id === guild,
        label: K.up(g.name && g.name !== g.guild_id ? g.name : g.guild_id) + ' TREASURY', coins: alphaFirst(Array.isArray(g.assets) ? g.assets.filter(a => a && a.denom).map(coin) : [], bigOf(g.vault_ualpha)) }))
      : guild ? [{ key: guild, guild, act: 'guild_send', own: true, label: 'TREASURY', coins: [{ denom: 'ualpha', held: null }] }] : [];
    return [you].concat(treasuries.sort((a, b) => (b.own ? 1 : 0) - (a.own ? 1 : 0)));
  }
  ES.send = async (pid, name, given, from0, ctx) => {
    const alive = () => !ctx || typeof ctx.alive !== 'function' || ctx.alive();
    /* What opened it gets the keys back however the ticket closes (CANCEL, Escape, DONE), even when that control was
       drawn again meanwhile: found again by its place. */
    const opener = document.activeElement, openerAct = opener && opener.closest && opener.closest('[data-do]') && opener.dataset ? opener.dataset.act : '';
    const shown = K.up(nameOf([name, ((hub.refs.get(pid) || {}).card || {}).title].find(n => n && n !== pid) || pid, pid));
    /* TO in the window's colour for who they are: a rival red, a guild-mate teal, anyone else plain. */
    const stance = () => sideTone(pid);
    const toNode = () => { const t = css(K.tight(el1(shown, stance()), idText(pid) && shown !== pid ? K.L(pid, 'hint') : null), { gap: 'var(--spacing-sm)', justifyContent: 'flex-end' }); t.classList.add('ms-send-to'); t.dataset.stance = stance() || 'none'; return t; };
    let me, sources;
    try {
      const acct = await S.accountContext(); me = acct && acct.player_id;
      if (!PLAYER_ID.test(me || '')) throw Error('Account unavailable.');
      sources = await sendSources(me, /^0-\d{1,9}$/.test(acct.guild_id || '') ? acct.guild_id : null);
    } catch (e) { return alive() ? Shell.ticket({ title: 'SEND TO ' + shown, rows: [['TO', toNode()]], refused: say(e) }) : false; }
    if (!alive()) return false;
    let src = (from0 === 'treasury' && (sources.find(s => s.own) || sources[1])) || sources[0], coin = src.coins[0];
    let text = given == null ? '' : String(given).trim(), pv = null, pvKey = '', pvBalance = null, refusal = '', checking = false, turn = 0, timer = null;
    const n0 = ++SEND.seq;
    /* AMOUNT: the field, its unit after it (a chip each when the source holds more than one coin), the quick amounts. */
    /* (No placeholder: the pixel face draws a lone "0" like an icon box.) */
    const field = inp('Amount to send', '', text, v => { text = v; changed(); });
    field.classList.add('ms-send-field');
    /* What is typed is drawn as typed, in the reading face (1mg and 1Mg must not look alike). */
    field.field.classList.remove('sui-text-label'); field.field.classList.add('sui-text-tiny', 'ms-send-typed');
    /* The unit sits inside the field, at its end on the field's own rule: one framed field reads "25 … g". */
    const unit = K.el('span', 'ms-send-unit'), quick = K.chips(), line0 = K.tight(field);
    field.append(unit);
    line0.classList.add('ms-send-line'); quick.classList.add('ms-send-quick');
    const coins = K.el('span', 'ms-send-coins'), amountHead = K.tight(K.L('AMOUNT', 'hint'), K.sp(), coins); amountHead.classList.add('ms-send-amounthead');
    const amount = K.col(amountHead, line0, quick); amount.classList.add('ms-send-amount'); amount.dataset.lines = '4';
    const from = K.col(); from.classList.add('ms-send-from');
    /* M8 (real-app r1): FROM lists what can send — you, and each treasury holding something. The rest (founder contexts
       holding 0g: fourteen of them ran off the ticket) wait behind one "N EMPTY" line; a balance nobody could read
       (—) is not called empty. */
    const holds = s => s.key === 'you' || s.coins.some(c => c.held == null || c.held > 0n);
    let showEmpty = false;
    const shownSources = () => sources.filter(s => showEmpty || holds(s) || s === src);
    const fromBox = K.col(K.L('FROM', 'hint'), from); fromBox.classList.add('ms-send-frombox'); fromBox.dataset.lines = String(1 + 2 * shownSources().length + (shownSources().length < sources.length ? 1 : 0));
    /* CANNOT BE TAKEN BACK is one piece: it moves to the next line whole, never leaving BACK alone. */
    const arrives = K.L('AT ONCE, ', 'warning'); arrives.append(K.el('span', 'ms-nowrap', 'CANNOT BE TAKEN BACK'));
    const leaves = K.L('—'), signs = K.L('—', 'hint'), check = K.col(); check.classList.add('ms-send-check'); check.dataset.lines = '2';
    const heldOf = (s, c) => { const x = s.coins.find(k => k.denom === c.denom); return x ? { c: x, held: x.held } : { c, held: null, none: true }; };
    const mk = n => { const to = [{ player: pid, amount: Number(n) }]; return src.act === 'guild_send' ? { act: 'guild_send', args: { guild: src.guild, denom: coin.denom, to } } : { act: 'send', args: { from: me, denom: coin.denom, to } }; };
    const keyOf = m => m.act + ':' + (m.args.guild || m.args.from) + ':' + m.args.denom + ':' + m.args.to[0].amount;
    const heldNow = () => (coin.held != null ? coin.held : pvBalance);
    function state() {
      if (!text.trim()) return { n: null, why: 'NAME AN AMOUNT', quiet: true };
      const n = baseOf(text, coinExp(coin), coin), t = coin.denom === 'ualpha' && /[a-z\u00b5\u03bc]\s*$/i.test(text.trim()) ? typedGrams(text) : null;
      if (n == null) return { n: null, why: (t && t.why) || 'NOT AN AMOUNT' };
      const held = heldNow();
      if (held != null && n > held) return { n, why: src.key === 'you' ? 'MORE THAN YOU HOLD' : 'MORE THAN THE TREASURY HOLDS' };
      return { n, why: '' };
    }
    /* Why the commit is shut, in words; mg and Mg in the unit's own type, their case kept (the label face capitalises). */
    const MG_WHY = 'MG IS mg (MILLIGRAMS) OR Mg (MEGAGRAMS): TYPE WHICH';
    function whyNode(s) {
      if (s.why !== MG_WHY) return K.L(s.why, s.quiet ? 'hint' : 'warning');
      const u = t => K.el('small', 'sui-unit sx-g', t), l = K.L('', 'warning');
      l.append('MG IS ', u('mg'), ' (MILLIGRAMS) OR ', u('Mg'), ' (MEGAGRAMS): TYPE WHICH'); l.dataset.mg = '1';
      return l;
    }
    const plan = () => { const s = state(); if (s.why || s.n == null) return 'SEND'; const p = 'SEND ' + coinSaid(s.n, coin) + ' TO ' + shown; return p.length <= 28 ? p : 'SEND ' + coinSaid(s.n, coin); };
    const commit = () => { const t = field.closest ? field.closest('.sx-ticket') : null; return t ? [...t.querySelectorAll('a.sui-screen-btn.sui-mod-primary')].pop() || null : null; };
    function setText(v) { text = v; field.field.value = v; field.field.dispatchEvent(new Event('input', { bubbles: true })); try { field.field.focus({ preventScroll: true }); } catch (e) { field.field.focus(); } }
    function paintFrom() {
      const name = 'ms-send-from-' + n0;
      const list = shownSources(), hidden = sources.length - list.length;
      from.replaceChildren(...list.map(s => {
        /* What each source holds of the coin picked, as a reading ("211.76kg"; the exact figure is the amount field's and
           LEAVES'); one that holds none of it is shut and says NONE. */
        const h = heldOf(s, coin), w = K.radios(name, [[s.key, s.label, h.none ? { disabled: true } : null]], src.key, () => { src = s; coin = heldOf(s, coin).c; changed(true); })[0], lab = w.querySelector('label');
        const bal = h.none ? K.L('NONE', 'hint') : h.held == null ? K.L('—', 'hint') : h.c.denom === 'ualpha' ? K.grams(h.held, null) : K.L(coinRead(h.held, h.c));
        bal.classList.add('ms-send-bal');
        lab.replaceChildren(K.el('span', 'ms-send-src', s.label), bal);
        lab.setAttribute('aria-label', s.label + ', holds ' + (h.none ? 'none of it' : h.held == null ? 'unknown' : coinSaid(h.held, h.c)));
        if (!h.none && h.held != null) lab.title = s.label + ' · ' + coinSaid(h.held, h.c);
        w.dataset.from = s.key;
        return w;
      }), ...(hidden > 0 ? [(l => { l.dataset.empty = String(hidden); l.classList.add('ms-send-empty'); return l; })(K.link(hidden + ' EMPTY', () => { showEmpty = true; paintFrom(); fitTicket(); }))] : []));
    }
    function paint() {
      const s = state(), held = heldNow();
      /* The unit: the coin's mark, or a chip for each coin the source holds. */
      /* The unit after the field (g, or the coin's own name); the coins the source holds as named chips over it
         (ALPHA · TIDE): a pick keeps the figure typed and checks it again in that coin. */
      unit.replaceChildren(coin.denom === 'ualpha' ? gUnit('primary') : (l => { l.classList.add('ms-send-coinunit'); return l; })(K.L(coinUnit(coin), 'primary')));
      /* A typed amount that carries its own unit ("1.5kg") is not followed by a second one. */
      unit.hidden = coin.denom === 'ualpha' && /[a-z\u00b5\u03bc]\s*$/i.test(text.trim());
      coins.replaceChildren(...(src.coins.length > 1 ? [K.chips(...src.coins.map(c => { const k = K.chip(coinName(c), c.denom === coin.denom, () => { if (c.denom === coin.denom) return; coin = c; /* the figure typed stays: checked again in the new coin */ changed(true); /* the keys stay on the chip picked */ const again = coins.querySelector('[data-coin="' + c.denom + '"]'); if (again) again.focus(); }); k.dataset.coin = c.denom; return k; }))] : []));
      const one = 10n ** BigInt(coinExp(coin)), qs = (coin.denom === 'ualpha' ? [[10n * one, '10g'], [100n * one, '100g'], [1000n * one, '1kg']] : [[10n * one, '10'], [100n * one, '100'], [1000n * one, '1K']]).filter(([q]) => held == null || q <= held);
      if (held != null && held > 0n) qs.push([held, 'MAX']);
      quick.replaceChildren(...qs.map(([q, l]) => { const c = K.chip(l, s.n != null && s.n === q, () => setText(wholeOf(q, coin, true))); c.dataset.quick = l; c.setAttribute('aria-label', l === 'MAX' ? 'All of it, ' + coinSaid(q, coin) : coinSaid(q, coin)); return c; }));
      quick.hidden = !qs.length;
      const rows = field.closest ? field.closest('.sx-ticket-rows') : null, tag = rows && rows.querySelector('.sui-section-tag');
      if (tag) { tag.replaceChildren(pp(pid, null, 16), K.el('span', null, 'SEND ' + coinName(coin) + ' TO ' + shown)); tag.classList.add('ms-send-tag'); }
      /* LEAVES: what the source holds once this is sent. */
      const after = held != null && s.n != null && !s.why ? held - s.n : null;
      /* Emptying the source is our own trouble (yellow), as is a figure over what it holds. */
      const empty = after != null && after === 0n;
      leaves.classList.toggle('sui-text-warning', !!(s.why && s.n != null) || empty); leaves.classList.toggle('sui-text-primary', !(s.why && s.n != null) && after != null && !empty);
      leaves.replaceChildren(s.why && s.n != null ? s.why : held == null ? '—' : coinSaid(after != null ? after : held, coin));
      const go = commit();
      if (go) { go.classList.add('ms-send-go'); K.disable(go, !!s.why || !pv || !!refusal); const p = plan(); if (go.textContent !== p) go.replaceChildren(K.el('span', 'ms-send-plan', p)); }
      /* (A figure over what the source holds is said once, on LEAVES.) */
      check.replaceChildren(...(refusal ? [K.alert(K.up(refusal), 'destructive')] : s.why ? (s.n != null ? [] : [whyNode(s)]) : []));
      /* SIGNS AS keeps its own row from the start (the ticket is sized once): who signs once checked, — until then. */
      signs.textContent = pv ? K.up((pv.signs_as && pv.signs_as.words) || 'YOU') : checking ? 'CHECKING' : '—';
      signs.classList.toggle('sui-text-hint', !pv);
      /* (Its row always stands, so nothing under it moves when the signer answers: — until there is an amount.) */
      if (signs.parentElement) signs.parentElement.style.display = '';
      if (!pv && !s.why) signs.textContent = 'CHECKING';
      fitTicket();
    }
    /* The ticket holds every row without a scroll of its own: when a row grows (who signs, a refusal), the ticket
       grows with it, up to the window (Shell.ticket sizes it once, from its rows as first drawn). */
    function fitTicket() {
      setTimeout(() => {
        const rows = field.closest ? field.closest('.sx-ticket-rows') : null, body = rows && rows.querySelector(':scope > .sui-data-card-body'), wrap = rows && rows.closest('.sx-float'), root = document.getElementById('sx-root');
        if (!body || !wrap || !root) return;
        const short = body.scrollHeight - body.clientHeight;
        if (!(short > 0)) return;
        const rootH = root.clientHeight || 525, h = Math.min(rootH - 8, (parseFloat(wrap.style.height) || wrap.offsetHeight) + short + 2);
        wrap.style.height = h + 'px'; wrap.style.top = Math.max(4, (rootH - h) / 2) + 'px';
      }, 0);
    }
    async function preview() {
      clearTimeout(timer);
      const s = state();
      if (s.why || s.n == null) { checking = false; return void paint(); }
      const m = mk(s.n), mine = ++turn;
      checking = true; paint();
      let p = null, err = null;
      try { p = await S.previewTransfer(m.act, m.args); } catch (e) { err = e; }
      if (mine !== turn) return;
      checking = false;
      if (p && Number.isFinite(Number(p.balance)) && p.balance !== null) pvBalance = bigOf(Math.round(Number(p.balance)));
      if (err || !p) refusal = say(err || 'Not checked.');
      else if (p.refusal || p.none_held) refusal = (p.refusal && p.refusal.words) || (p.none_held && p.none_held.words) || 'NO HELD KEY CAN SIGN THIS';
      else { pv = p; pvKey = keyOf(m); }
      paint();
    }
    /* While the new figure is checked, the last answer stands (who signs, the commit open): no flicker per keystroke.
       A new source or coin starts over; sign() checks the figure again whenever it is not the one checked. */
    function changed(now) {
      clearTimeout(timer); if (now) pv = null; refusal = ''; turn++; checking = false;
      if (now) paintFrom();
      paint();
      if (!state().why) timer = setTimeout(preview, now ? 0 : 200);
    }
    paintFrom(); paint();
    if (text) setTimeout(preview, 0);
    setTimeout(paint, 0);
    const signed = await Shell.ticket({
      title: 'SEND ' + coinName(coin) + ' TO ' + shown, verb: 'SEND', w: 360, label: 'Send to ' + shown,
      rows: [amount, fromBox, ['LEAVES', leaves], ['TO', toNode()], ['SIGNS\u00a0AS', signs], ['ARRIVES', arrives, 'warning'], check],
      sign: async () => {
        clearTimeout(timer);
        const s = state();
        if (s.why || s.n == null) throw Error(s.why || 'Name the amount to send.');
        const m = mk(s.n);
        if (!pv || pvKey !== keyOf(m)) await preview();
        if (!pv || pvKey !== keyOf(m)) throw Error(refusal || 'The send was not checked.');
        const r = await S.sendTransfer({ act: m.act, args: m.args, preview: pv, operator: me }, alive);
        if (!r || r.ok !== true) throw Error((r && r.refusal && r.refusal.words) || 'Not confirmed.');
        return { message: (r.result && r.result.words) || 'SENT ' + coinSaid(s.n, coin) };
      },
    });
    clearTimeout(timer); turn = -1;
    if (openerAct) setTimeout(() => { const b = document.querySelector('[data-do="' + pid + '"] [data-act="' + openerAct + '"]'); if (b && b.focus) { try { b.focus({ preventScroll: true }); } catch (e) { b.focus(); } } }, 0);
    if (signed && ctx && typeof ctx.refresh === 'function' && alive()) ctx.refresh();
    return signed;
  };
  /* Any page opens the same ticket over itself (a player's page, a member's row, ⌘K Send): ConsoleSendTicket('1-61', 'Tern'). */
  window.ConsoleSendTicket = (to, name, ctx) => (PLAYER_ID.test(String(to || '')) ? ES.send(String(to), name || null, null, null, ctx || null) : Promise.resolve(false));
  /* INVITE a player to your guild: the rank and station they land on, that it costs them nothing — GuildMembershipInvite. */
  ES.invite = async (pid, name) => {
    let ctx, pv;
    const title = 'INVITE ' + K.up(name || pid);
    try { ctx = await S.accountContext(); if (!ctx || !/^0-\d{1,9}$/.test(ctx.guild_id || '')) throw Error('You are in no guild.'); pv = await S.guildPreview(ctx.guild_id, 'invite', { player: pid }); } catch (e) { return Shell.ticket({ title, rows: [], refused: say(e) }); }
    const im = (pv && pv.impact) || {}, as = (pv && pv.signed_as) || {};
    const rows = [['WHO', K.up(name || pid) + (name && name !== pid ? ' · ' + pid : '')], ['TO', K.up((hub.me && hub.me.guild_name) || ctx.guild_name || ctx.guild_id)], im.substation ? ['LANDS ON', im.substation] : null,
      Number.isFinite(im.share_now_mw) && Number.isFinite(im.share_after_mw) ? ['EACH THERE', K.watts(im.share_now_mw).textContent + ' → ' + K.watts(im.share_after_mw).textContent] : null,
      ['THEY PAY', 'NOTHING'], ['AS', as.player_id || ctx.player_id]];
    if (!pv || pv.ok !== true) return Shell.ticket({ title, rows, refused: ((pv && pv.problems) || []).join('; ') || 'Refused.' });
    return Shell.ticket({ title, rows, verb: 'INVITE', note: (pv.warnings || []).join(' · ') || null,
      sign: async () => { await S.guildApply({ guildId: ctx.guild_id, operator: ctx.player_id, action: 'invite', args: { player: pid }, preview: pv }); return { message: 'INVITED' }; } });
  };
  /* ASK THE GUILD FOR POWER (/power): the Energy room's ask ticket (rooms/energy-acts.js askGuild), on the same reads —
     mcp_power_ask_preview, then mcp_power_ask_send. A message to the guild's room, not a chain act. mw: what was typed. */
  ES.askPower = async mw0 => {
    let pv;
    try { pv = await S.powerAskPreview(); } catch (e) { return Shell.ticket({ title: 'ASK THE GUILD FOR POWER', rows: [], refused: say(e) }); }
    const guild = K.up(pv.guild_name || pv.guild_id || 'THE GUILD'), name = K.up(pv.name || pv.player_id || '—'), known = v => v != null && Number.isFinite(Number(v));
    const ws = v => K.watts(Number(v)).textContent;
    const start = mw0 > 0 ? mw0 : known(pv.short_mw) && pv.short_mw > 0 ? pv.short_mw : 10e6;
    let mw = Math.max(1000, Math.ceil(start / 1000) * 1000);
    const asks = K.L(''), lands = K.L('', 'primary');
    const show = () => { asks.textContent = ws(mw); lands.textContent = 'ADD POWER · ' + name + ' ' + ws(mw); };
    const f = inp('Power asked for, in watts', '', String(Math.round(mw / 1000)), v => { mw = Math.max(0, Math.round(Number(String(v).replace(/,/g, '')) || 0)) * 1000; show(); });
    css(f, { width: '84px', flex: 'none' });
    show();
    const open = pv.open || null;
    return Shell.ticket({
      title: 'ASK ' + guild + ' FOR POWER', verb: open ? 'ASK AGAIN' : 'SEND', w: 400,
      rows: [['FROM', name + (known(pv.rank) ? ' · RANK ' + pv.rank : '')], ['ASKS · WATTS', K.tight(f, asks)],
        ['YOU ARE ON', pv.substation_id ? 'STATION ' + pv.substation_id + (known(pv.share_mw) ? ' · ' + ws(pv.share_mw) + ' EACH' : '') : '—', Number(pv.short_mw) > 0 ? 'warning' : null],
        Number(pv.short_mw) > 0 ? ['SHORT BY', ws(pv.short_mw), 'warning'] : null, ['LANDS AS', lands, 'primary'],
        ['POSTS IN', K.up(pv.room_name || pv.room_id || '—')], open ? ['ASKED', K.ago(open.at_ms) + ' AGO · ' + ws(open.need_mw), 'warning'] : null, ['COSTS YOU', 'NOTHING · NOT A CHAIN ACT']].filter(Boolean),
      sign: async () => {
        if (!(mw >= 1000)) throw Error('Name the power to ask for.');
        const r = await S.powerAsk(mw);
        if (!r || r.ok !== true) throw Error((r && r.error) || 'Not sent.');
        return { message: 'ASKED ' + guild + ' · ' + ws(mw) };
      },
    });
  };
  /* KICK a member from your guild (M10): the guild's own remove act, previewed then signed — GuildMembershipKick, the
     same terminal_guild_admin act the Guild room's roster signs. */
  ES.guildKick = async (pid, name, gid) => {
    let ctx, pv;
    const title = 'REMOVE ' + K.up(name || pid) + ' FROM THE GUILD';
    try { ctx = await S.accountContext(); if (!ctx || ctx.guild_id !== gid) throw Error('You are no longer in that guild.'); pv = await S.guildPreview(gid, 'kick', { player: pid }); } catch (e) { return Shell.ticket({ title, rows: [], refused: say(e) }); }
    const as = (pv && pv.signed_as) || {};
    const rows = [['WHO', K.up(name || pid) + (name && name !== pid ? ' · ' + pid : '')], ['FROM', K.up((hub.me && hub.me.guild_name) || ctx.guild_name || gid)], ['PLANETS', 'STAY THEIRS'], ['AS', as.player_id || ctx.player_id], ['COST', 'NONE']];
    if (!pv || pv.ok !== true) return Shell.ticket({ title, rows, refused: ((pv && pv.problems) || []).join('; ') || 'Refused.' });
    return Shell.ticket({ title, rows, verb: 'REMOVE', tone: 'destructive', note: (pv.warnings || []).join(' · ') || null,
      sign: async () => { const r = await S.guildApply({ guildId: gid, operator: ctx.player_id, action: 'kick', args: { player: pid }, preview: pv }); menuMemo.delete('roster:' + gid); return { message: r && r.tx && r.tx !== '(pending)' ? 'REMOVED · ' + String(r.tx).slice(0, 12) : 'REMOVED' }; } });
  };
  /* ADD POWER for a person short of it: an allocation from your spare to the station they are on — AllocationCreate + Connect. */
  ES.addPower = async (pid, name) => {
    const title = 'ADD POWER FOR ' + K.up(name || pid);
    let me, sid;
    try {
      const [ctx, prof] = await Promise.all([S.accountContext(), S.playerProfile(pid)]);
      me = ctx && ctx.player_id;
      const p = (prof && ((prof.entity && prof.entity.Player) || prof.player)) || {};
      sid = /^4-\d{1,9}$/.test(p.substationId || '') ? p.substationId : '';
      if (!PLAYER_ID.test(me || '')) throw Error('Account unavailable.');
    } catch (e) { return Shell.ticket({ title, rows: [], refused: say(e) }); }
    if (!sid) return Shell.ticket({ title, rows: [], refused: 'ON NO STATION' });
    let mw = 0, pv = null, turn = 0;
    const lines = K.col();
    async function read() {
      const mine = ++turn;
      if (!(mw > 0)) { pv = null; return void lines.replaceChildren(); }
      let r = null, err = null;
      try { r = await S.gridPreview('allocate', { source: me, to: sid, power_mw: mw }); } catch (e) { err = e; }
      if (mine !== turn) return;
      pv = r;
      const e = (r && r.effect) || {};
      lines.replaceChildren(...[e.station ? K.kv('EACH THERE', K.watts(e.station.share_mw).textContent + ' → ' + K.watts(e.station.share_after_mw).textContent, 'primary') : null,
        e.source ? K.kv('YOUR SPARE', K.watts(e.source.spare_mw).textContent + ' → ' + K.watts(e.source.spare_after_mw).textContent) : null,
        ...((r && r.problems) || []).map(x => K.alert(K.up(x))), err ? K.alert(K.up(say(err))) : null].filter(Boolean));
    }
    const field = K.input('Power', 'POWER · 21.6 KW', '', v => { mw = ES.watts(v); read(); });
    return Shell.ticket({ title, verb: 'ALLOCATE', w: 330,
      rows: [['FROM', 'YOU · YOUR SPARE'], ['TO', 'STATION ' + sid], ['POWER', field], ['THEN', lines], ['SIGNS', 'TWICE: NEW, CONNECT']],
      sign: async () => {
        if (!pv || pv.ok !== true) throw Error(((pv && pv.problems) || ['Name the power to add.']).join('. '));
        const r = await S.gridAct('allocate', { source: me, to: sid, power_mw: mw }, pv.review_key);
        if (!r || r.ok !== true) throw Error((r && r.error) || 'Not confirmed.');
        return { message: 'POWER ADDED' };
      } });
  };
  /* BUY RANK on a guild that sells one (BUY IN from outside it): the best rank on sale, at most the price quoted —
     GuildRankPurchase / GuildMembershipJoinByRankPurchase. */
  ES.buyRank = async (gid, label) => {
    const title = 'BUY RANK · ' + K.up(label || gid);
    let me, q;
    try {
      const ctx = await S.accountContext(); me = ctx && ctx.player_id;
      const first = await S.guildRankQuote(gid, 101), best = Number(first && first.minimum_rank) || 0;
      if (!(best > 0)) throw Error('This guild sells no rank.');
      q = best === 101 ? first : await S.guildRankQuote(gid, best);
    } catch (e) { return Shell.ticket({ title, rows: [], refused: say(e) }); }
    const token = K.up((q.denom_info && q.denom_info.display_name) || 'TOKENS'), units = v => (v == null ? '—' : (Number(v) / 1e6).toLocaleString('en-US', { maximumFractionDigits: 6 }));
    const rows = [['GUILD', K.up(label || gid)], ['RANK', (q.current_rank == null ? '—' : q.current_rank) + ' → ' + q.target_rank, 'primary'], ['PRICE', units(q.price) + ' ' + token], ['AT MOST', units(q.price) + ' ' + token], ['YOU HOLD', units(q.balance) + ' ' + token],
      !q.member && q.current_guild_id ? ['YOU LEAVE', q.current_guild_id, 'warning'] : null];
    if (q.ok !== true) return Shell.ticket({ title, rows, refused: q.refusal || 'Refused.' });
    return Shell.ticket({ title, rows, verb: q.member ? 'BUY RANK' : 'BUY IN',
      sign: async () => { const r = await S.guildRankPurchase({ guildId: gid, operator: me, quote: q }); return { message: r && r.tx && r.tx !== '(pending)' ? 'SENT · ' + String(r.tx).slice(0, 12) : 'SENT' }; } });
  };
  ES.span = span;
  window.CommsActs = ES;
})();
