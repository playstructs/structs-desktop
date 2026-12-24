/* Structs Desktop — what Energy signs, and the sums under it: every power ticket, the chain's own rules for a station's
 * share, a rental's price and a reactor's spread. Screens are elsewhere (rooms/energy.js, stations.js, market.js,
 * energy-pages.js); nothing here draws one.
 *
 * window.ConsoleGrid
 *   nameOf(id, paint) / named(node, id, fmt) / nameWords(id)   a player's or guild's name for an id a read sent alone (B2)
 *   stationTitle(s) / station(s, tone)   a station by name: its own, else what it is ("TIDEWRIGHT ENTRY", "MARROW'S STATION")
 *   guildCell(s)                         the guild it is the ENTRY of, else the one most of its players are in
 *   ofGuild(rows, guild)                 the stations a guild lives on, its entry first
 *   amount(label, mw, change)            a figure typed with its unit (W KW MW GW; "2.5 kw" sets the unit)
 *   make(h) → acts                       the grid's tickets, on the helpers below
 * window.EnergyMath    a station's usable power and equal shares, what a rental costs, where one may land
 * window.ReactorMath   the spread bonus, a reactor's room under its cap, which reactor adds most
 * window.EnergyActs    the tickets for offers, rentals, reactors and the ask to your guild
 *
 * Power is milliwatts everywhere. A rate is base units for each `rate_capacity` milliwatts a block. Every act is previewed
 * by the backend and signed through Shell.ticket against that preview's key. Names are other players' own text: text nodes only.
 */
(function () {
  'use strict';
  const K = window.Kit;
  const isId = (x, kind) => new RegExp('^' + (kind == null ? '\\d{1,2}' : kind) + '-\\d{1,9}$').test(String(x || ''));
  const known = v => v != null && v !== '' && Number.isFinite(Number(v));
  const W = (mw, t) => K.LN(K.watts(mw), t);
  const ws = mw => K.up(W(mw).textContent);
  const few = (n, one, many) => K.num(n) + ' ' + (n === 1 ? one : many || one + 'S');

  /* ── A station, and whose it is ─────────────────────────────────────────── */
  /* A player by name; with names hidden (M-22) another player is their id alone. */
  const person = (id, name) => { const n = id && window.Shell && window.Shell.named ? window.Shell.named(name || '', id) : name; return n && n !== id ? String(n) : ''; };
  /* B2: names for the player and guild ids the Energy screens draw, where a read sends the id alone (rentals,
     renters, sellers, a reactor's guild): the same cards the map and Messages read (matrix_refs, eight to a call), a
     player's own record behind a card that has no name. Each id is asked once; whatever was drawn for it before the name
     came is renamed in place (`nameOf(id, paint)` calls paint(name) when it arrives). An id nobody names stays an id. */
  const NAMES = new Map(), PAINT = new Map(), ASK = new Set();
  let asking = null;
  const nameable = id => /^[01]-\d{1,9}$/.test(String(id || ''));
  const cardName = (c, id) => { const t = c && typeof c.title === 'string' ? c.title.trim() : ''; return t && t !== id && !t.includes(id) && !/^(player|guild)\b/i.test(t) ? t : ''; };
  async function askNames() {
    asking = null;
    const S = window.ConsoleServices, want = [...ASK];
    ASK.clear();
    if (!S) return;
    const got = new Map();
    for (let i = 0; i < want.length; i += 8) {
      const part = want.slice(i, i + 8);
      try { const v = S.objectSummaries ? await S.objectSummaries(part) : null; for (const c of (v && v.refs) || []) if (c && part.includes(c.id) && cardName(c, c.id)) got.set(c.id, cardName(c, c.id)); } catch (e) { /* the ids stand in */ }
    }
    await Promise.all(want.filter(id => !got.has(id) && isId(id, 1) && S.playerProfile).map(async id => {
      try { const p = await S.playerProfile(id), pl = p && ((p.entity && p.entity.Player) || p.player || p), n = pl && [pl.name, pl.username, pl.callsign].find(x => typeof x === 'string' && x.trim()); if (n && n.trim() !== id) got.set(id, n.trim()); } catch (e) { /* the id stands in */ }
    }));
    for (const id of want) {
      const n = got.get(id) || '', fns = PAINT.get(id) || [];
      NAMES.set(id, n); PAINT.delete(id);
      if (n) for (const f of fns) { try { f(n); } catch (e) { /* a node gone */ } }
    }
  }
  function nameOf(id, paint) {
    if (!nameable(id)) return '';
    if (NAMES.has(id)) return NAMES.get(id);
    if (paint) (PAINT.get(id) || PAINT.set(id, []).get(id)).push(paint);
    if (!ASK.has(id)) { ASK.add(id); if (!asking) asking = setTimeout(askNames, 0); }
    return '';
  }
  /* What a name or id may show: while names are hidden (M-22) another player is their id alone. */
  const shown = (id, n, own) => { const s = n && isId(id, 1) && window.Shell && window.Shell.named ? window.Shell.named(n, id, own) : n; return s && s !== id ? String(s) : ''; };
  /* A node whose text is fmt(the name, or '' while none is known), renamed in place when it arrives. */
  function named(node, id, fmt, given, own) {
    const set = n => { const s = shown(id, n, own); node.textContent = fmt(s); if (s) node.title = s + ' · ' + id; };
    set(given || nameOf(id, set));
    return node;
  }
  /* A name as words now (for a ticket's rows, built when it opens): the name, else the id. */
  /* What a source can give and nobody of its own goes dark. The chain lets a player give away the power their own structs run
     on (it counts only what is already given, `spare_mw`); what is truly over is their headroom, when the reading has it. */
  const safe = (g, s) => { const v = Math.max(0, Number(s && s.spare_mw) || 0); return g && s && s.id === g.player_id && known(g.headroom_mw) ? Math.max(0, Math.min(v, Number(g.headroom_mw))) : v; };
  /* What a station can sell before anybody on it goes dark. Its players share alike, so what counts is the one who needs the
     most: every one of them has to be left that much (`hungriest_mw`, of those lit now). Null while that is not read. */
  const sellable = v => { const u = v && known(v.usable_mw) ? Number(v.usable_mw) : null; return u === null ? null : !(Number(v.connections) > 0) ? Math.max(0, u) : !known(v.hungriest_mw) ? null : Math.max(0, u - Number(v.hungriest_mw) * (Number(v.connections) || 0)); };
  /* The backend names a player by id; about you, it says you. */
  const said = (g, x) => { const t = String(x || ''); return g && g.player_id && t.startsWith(g.player_id + ' goes offline: its own') ? t.replace(g.player_id + ' goes offline: its own', 'you go dark: your own') : t; };
  const nameWords = (id, given, own) => (id ? K.up(shown(id, given || nameOf(id), own) || id) : '—');
  const ownerName = s => (isId(s.owner, 0) ? s.owner_name || '' : person(s.owner, s.owner_name));
  function stationTitle(s) {
    if (!s) return '';
    if (s.name) return s.name;
    const e = (s.entry_of || []).find(g => g && g.name);
    if (e) return e.name + ' entry';
    const o = ownerName(s);
    return o ? (/^you$/i.test(o) ? 'Your station' : o + '’s station') : '';
  }
  const stationWords = s => [stationTitle(s), s.id].filter(Boolean).join(' ');
  function stationNode(s, tone, act) {
    const t = stationTitle(s), a = K.el(act ? 'a' : 'span', 'en-st');
    if (act) { a.href = '#'; a.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); if (typeof act === 'string') window.Shell.go(act); else act(); }); }
    a.title = stationWords(s);
    if (t) a.append(K.nm(K.up(t), tone));
    a.append(K.L(s.id, t ? 'hint' : tone));
    return a;
  }
  function guild(g, tone) {
    const a = K.el('a', 'en-guild');
    a.href = '#'; a.title = g.name ? g.name + ' · ' + g.id : g.id;
    a.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); window.Shell.dossier(g.id); });
    if (g.name) a.append(K.nm(K.up(g.name), tone || 'accent'));
    else a.append(named(K.L(g.id, tone || 'accent'), g.id, n => (n ? K.up(n) : g.id)));
    return a;
  }
  const guildsOn = s => (s.guilds || []).filter(g => g && g.id);
  function guildCell(s) {
    const box = K.el('span', 'en-st'), entry = s.entry_of || [], on = guildsOn(s);
    if (entry.length) box.append(K.L('ENTRY', 'primary'), guild(entry[0]), ...(entry.length > 1 ? [K.L('+' + (entry.length - 1), 'hint')] : []));
    else if (on.length) box.append(guild(on[0]), ...((s.guild_count || on.length) > 1 ? [K.L('+' + ((s.guild_count || on.length) - 1), 'hint')] : []));
    else return '—';
    return box;
  }
  function ownerNode(s, me) {
    if (!s.owner) return K.L('—', 'hint');
    if (s.owner === me) return K.L('YOU');
    return isId(s.owner, 0) ? guild({ id: s.owner, name: s.owner_name }) : K.link(K.up(ownerName(s) || s.owner), () => window.Shell.dossier(s.owner));
  }
  /* What a station carries against what it can hand out (90% of what comes in). An unread one is never drawn as empty. */
  function loadPct(s) {
    if (!known(s.usable_total_mw) || !Number(s.usable_total_mw)) return null;
    if (!known(s.drawn_mw) || (known(s.players_read) && s.players_read < s.connections)) return null;
    return Math.min(100, ((Number(s.drawn_mw) + (Number(s.load_mw) || 0)) / Number(s.usable_total_mw)) * 100);
  }
  const pctNode = p => (p == null ? '—' : K.L(Math.round(p) + '%', p > 90 ? 'warning' : null));
  function stationState(s) {
    if (s.closing) return K.B('CLOSING', 'destructive');
    if (!known(s.capacity_mw)) return K.B('UNREAD');
    if (s.dark > 0) return K.B(s.dark >= s.connections ? 'OFF' : K.num(s.dark) + ' OFF', 'destructive');
    const p = loadPct(s);
    return p != null && p > 90 ? K.B('FULL', 'warning') : K.B('OK');
  }
  /* Where a guild lives: its entry, the stations it owns, and any other its members are on (the most of them first). */
  function ofGuild(rows, gid) {
    return (rows || []).map(s => {
      const on = (s.guilds || []).find(g => g.id === gid), entry = (s.entry_of || []).some(g => g.id === gid), owns = s.owner === gid;
      return entry || owns || on ? { s, entry, owns, members: on ? on.members : 0, dark: on ? on.dark : 0 } : null;
    }).filter(Boolean).sort((a, b) => b.entry - a.entry || b.members - a.members || b.owns - a.owns);
  }

  /* ── A figure with its unit ─────────────────────────────────────────────── */
  const UNITS = [['W', 1e3], ['KW', 1e6], ['MW', 1e9], ['GW', 1e12]];
  const unitOf = mw => (UNITS.filter(u => mw >= u[1]).pop() || UNITS[0]);
  const inUnit = (mw, f) => String(Number((mw / f).toFixed(9)));
  /* "2.5", "2.5 kw", "1,200 w" → {mw, unit}; null when it is not a figure. Never milliwatts: their mark reads as megawatts. */
  function parsePower(text, unit) {
    const m = /^\s*(\d[\d,]*\.?\d*|\.\d+)\s*(w|kw|mw|gw|k|m|g)?\s*$/i.exec(String(text || ''));
    if (!m) return null;
    const said = m[2] ? m[2].toUpperCase().replace(/^([KMG])$/, '$1W') : null, u = UNITS.find(x => x[0] === (said || unit));
    const mw = Math.round(Number(m[1].replace(/,/g, '')) * u[1]);
    return Number.isSafeInteger(mw) ? { mw, unit: said } : null;
  }
  function amount(label, mw, change) {
    const row = K.row(), f = K.entry(label, '0', '', () => read(true)), sel = K.el('select', 'sui-text-label');
    for (const [u] of UNITS) { const o = K.el('option', null, u); o.value = u; sel.append(o); }
    sel.setAttribute('aria-label', label + ', unit');
    let now = null;
    function show(v) { const u = v > 0 ? unitOf(v) : ['MW']; sel.value = u[0]; f.field.value = v > 0 ? inUnit(v, u[1]) : ''; now = v > 0 ? v : null; }
    function read(tell) {
      const p = parsePower(f.field.value, sel.value);
      if (p && p.unit) sel.value = p.unit;
      now = p ? p.mw : null;
      f.field.toggleAttribute('aria-invalid', !p && !!f.field.value.trim());
      if (tell) change(now);
    }
    f.field.inputMode = 'decimal';
    /* Once typed, a unit said in the field is the select's: the figure stands alone. */
    f.field.addEventListener('change', () => { const p = parsePower(f.field.value, sel.value); if (p && p.unit) f.field.value = f.field.value.replace(/\s*[a-z]+\s*$/i, ''); });
    sel.addEventListener('change', () => { f.field.value = f.field.value.replace(/\s*[a-z]+\s*$/i, ''); read(true); });
    row.classList.add('en-amount');
    row.append(f, sel);
    show(mw);
    row.field = f.field; row.unit = sel;
    row.get = () => now;
    row.set = v => { show(v); change(now); };
    return row;
  }

  /* ── SUI's select field and its side panel ──────────────────────────────── */
  let panelOn = null;
  /* A choice from a long list: the field shows what is chosen and opens the list beside the page. */
  function pickField(words, label, open) {
    const sel = K.el('select', 'sui-text-label en-pick'), o = K.el('option', null, words);
    sel.append(o); sel.title = words;
    sel.setAttribute('aria-label', label + ': ' + words); sel.setAttribute('aria-haspopup', 'dialog'); sel.setAttribute('aria-expanded', 'false');
    const go = e => { e.preventDefault(); sel.focus(); open(sel); };
    sel.addEventListener('mousedown', go);
    sel.addEventListener('keydown', e => { if (['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(e.key)) go(e); });
    return sel;
  }
  /* rows: {id, icon, name: node|text, words, sub: [text|node], right: [[text, tone]], why, find, first}. `first` rows stand above every search. */
  function panel({ title, placeholder, filters, rows, current, pick, anchor }) {
    if (panelOn) { panelOn.close(); return; }
    anchor.setAttribute('aria-expanded', 'true');
    const MOST = 60;
    panelOn = window.Shell.float({ x: -4, y: 4, w: 372, h: 4000, outside: true, anchor, label: title, title, onClose: () => { panelOn = null; anchor.setAttribute('aria-expanded', 'false'); },
      render(fit) {
        fit.classList.add('gd-guilds');
        const list = K.el('div', 'sui-result-rows sui-result-table'), head = K.el('div', 'gd-guilds-find'), q = K.entry(placeholder, placeholder, '', draw), chips = K.el('div');
        let on = filters && filters.length ? filters[0][0] : null;
        head.append(q, chips); fit.append(head, list);
        function bar() {
          if (filters && filters.length > 1) chips.replaceChildren(K.chips(...filters.map(([id, words]) => K.chip(words, id === on, () => { on = id; bar(); draw(); }))));
        }
        function draw() {
          const t = q.field.value.trim().toLowerCase(), f = filters && filters.find(x => x[0] === on);
          const all = rows.filter(r => r.first ? !t : (!f || !f[2] || f[2](r)) && (!t || String(r.find || '').toLowerCase().includes(t))), show = all.slice(0, MOST);
          list.replaceChildren(...(show.length ? show.map(line) : [K.empty('NO MATCH')]), ...(all.length > MOST ? [K.tight(K.L(K.num(all.length - MOST) + ' MORE · FIND BY NAME OR ID', 'hint'))] : []));
        }
        function line(r) {
          const a = K.el('a', 'sui-result-row'), left = K.el('div', 'sui-result-row-left-section'), pic = K.el('div', 'sui-result-row-portrait'), glyph = K.el('div', 'sui-result-row-portrait-icon'), info = K.el('div', 'sui-result-row-player-info'), right = K.el('div', 'en-right');
          a.href = '#'; a.dataset.id = r.id; a.setAttribute('role', 'button');
          if (r.id === current) a.setAttribute('aria-current', 'true');
          if (r.why) a.setAttribute('aria-disabled', 'true');
          a.addEventListener('click', e => { e.preventDefault(); if (r.why) return; const p = panelOn; if (p) p.close(); pick(r.id); });
          glyph.append(K.ic(r.icon, 'md')); pic.append(glyph);
          info.append(r.name.nodeType ? r.name : K.nm(K.up(r.name), r.id === current ? 'primary' : null));
          for (const s of [].concat(r.sub || [])) if (s) info.append(s.nodeType ? s : K.nm(K.up(s), 'hint'));
          if (r.why) info.append(K.L(K.up(r.why), 'warning'));
          for (const [words, tone] of r.right || []) right.append(words && words.nodeType ? words : K.L(words, tone));
          left.append(pic, info); if (right.childNodes.length) left.append(right);
          a.append(left);
          return a;
        }
        bar(); draw();
        setTimeout(() => { if (fit.isConnected) q.field.focus(); }, 0);
      } });
  }

  window.ConsoleGrid = { safe, sellable, said, nameOf, named, nameWords, stationTitle, stationWords, station: stationNode, guild, guildCell, ownerNode, stationState, loadPct, pctNode, ofGuild, amount, parsePower, pickField, panel, make };

  /* ── The Energy area's screens ──────────────────────────────────────────── */
  function make(h) {
    const S = window.ConsoleServices, Shell = window.Shell;
    const { head, two, flush, bad, kvw, follower, sign, who, door, holder, pages, soft, say, hasOffer } = h;
    const KIND = { dynamic: 'DYNAMIC', static: 'STATIC', automated: 'AUTOMATED', providerAgreement: 'AGREEMENT' };
    const kindWord = k => KIND[k] || K.up(k || '—');
    const to2 = (a, b, t) => K.tight(W(a), K.L('→', 'hint'), W(b, t));
    const worse = (a, b) => (ws(a) === ws(b) ? null : b < a ? 'warning' : b > a ? 'primary' : null);
    const nth = n => (n == null ? '—' : n + (n % 100 > 10 && n % 100 < 14 ? 'TH' : ['TH', 'ST', 'ND', 'RD'][n % 10] || 'TH'));
    /* R4 #39/#42: what cannot be undone is said once, in red, as its own row: above who signs, or right above the verb. */
    const undone = ['', 'CANNOT BE UNDONE', 'destructive'];

    /* Rows drawn after the ticket is: in its own two columns, never inside one value's. */
    const rowsIn = () => { const c = K.col(); c.classList.add('sx-ticket-full'); return c; };

    /* ── One reading, for every screen here ── */
    async function read(extra) {
      const [g, ...rest] = await Promise.all([S.grid(), ...(extra || [])]);
      if (!g || g.ok !== true) throw Error('The grid was not returned.');
      const by = new Map((g.stations || []).map(s => [s.id, s]));
      return { ...g, by, rest };
    }
    const sourceName = (g, s) => (s.id === g.player_id ? 'You' : s.kind === 'substation' ? stationTitle(g.by.get(s.id) || { id: s.id, name: s.name }) : s.kind === 'guild' ? s.name || (s.guild && s.guild.name) || '' : person(s.id, s.name) || s.name || '');
    const sourceWords = (g, s) => [K.up(sourceName(g, s)), s.id].filter(Boolean).join(' ');
    const signerWord = (g, x) => (!x ? '—' : x.id === g.player_id ? 'YOU' : K.up(x.label || x.id));

    /* ── What an act signs and what it changes, for a form and for its ticket ── */
    const signers = p => { const out = []; for (const s of p.steps || []) if (s.signs_as && !out.some(x => x.id === s.signs_as.id)) out.push(s.signs_as); return out; };
    const times = n => (n === 1 ? 'ONCE' : n === 2 ? 'TWICE' : n + ' TIMES');
    const signsWords = (g, p) => signers(p).map(x => signerWord(g, x)).join(', ') + ' · ' + times((p.steps || []).length);
    const names = l => (!l || !l.count ? null : l.count === 1 && l.players[0] ? K.up(person(l.players[0].id, l.players[0].name) || l.players[0].id) : few(l.count, 'PLAYER'));
    function effectRows(g, p) {
      const e = p.effect || {}, out = [], st = x => stationNode(g.by.get(x.id) || { id: x.id });
      if (e.power) out.push(['POWER', to2(e.power.power_mw, e.power.power_after_mw, 'primary')]);
      if (e.grows) out.push(['ADDS TO', K.tight(K.L(e.grows.id), to2(e.grows.power_mw, e.grows.power_after_mw, 'primary'))]);
      if (e.source) out.push([(e.source.id === g.player_id ? 'YOUR' : e.source.id) + ' SPARE', to2(e.source.spare_mw, e.source.spare_after_mw)]);
      for (const x of [e.station, e.left, ...(Array.isArray(e.from) ? e.from : []), ...(Array.isArray(e.stations) ? e.stations : [])].filter(z => z && z.id)) {
        const both = K.col(st(x), to2(x.share_mw, x.share_after_mw, worse(x.share_mw, x.share_after_mw))); both.classList.add('en-both');
        out.push(['EACH ON', both]);
        if (names(x.regaining)) out.push(['BACK ON', names(x.regaining), 'primary']);
        if (names(x.losing)) out.push(['LOSE POWER', names(x.losing), 'destructive']);
        if (x.checked === false) out.push(['PLAYERS READ', 'NOT ALL', 'warning']);
      }
      return out;
    }
    /* A key is spent once something of it landed: pressing the verb again would make a second one. */
    function signIt(ctx, g, { act, args, p, title, verb, tone, rows, done, after }) {
      let half = null;
      const steps = p.steps || [];
      return sign(ctx, { title: title || p.title, verb, tone, w: 360, note: (p.warnings || []).map(x => said(g, x)).map(x => x.charAt(0).toUpperCase() + x.slice(1) + '.').join(' ') || null,
        rows: [...(rows || []), ['SIGNS', K.el('span', 'sui-text-label en-sign', signsWords(g, p))], ...(steps.length > 1 ? steps.map((s, i) => ['STEP ' + (i + 1), K.up(s.words)]) : [])].filter(Boolean),
        sign: async () => {
          if (half) throw Error(half);
          const r = await S.gridAct(act, args, p.review_key);
          if (!r || r.ok !== true) {
            const m = (r && r.made) || {}, made = m.provider || m.station || m.allocation;
            if (r && r.steps) half = (made ? made + ' is made, but ' : '') + 'step ' + (r.steps + 1) + ' of ' + (r.of || steps.length) + ' did not go through: ' + (r.error || 'not confirmed') + '. ' + (made ? 'Finish it on its own page.' : 'Open it to finish.');
            throw Error(half || (r && r.error) || 'Not confirmed.');
          }
          return { message: done || 'DONE', r };
        } }, after).then(ok => { if (!ok && half && ctx.alive()) ctx.refresh(); return ok; });
    }
    /* An act from a button: previewed first; a refusal is the ticket's own words and nothing signs. */
    async function ask(ctx, g, act, args, build) {
      let p;
      try { p = await S.gridPreview(act, args); } catch (e) { return Shell.ticket({ title: 'Not possible', rows: [], refused: say(e) }); }
      if (!ctx.alive()) return null;
      const o = build(p);
      if (!p || p.ok !== true) return Shell.ticket({ title: o.title || (p && p.title) || 'Not possible', rows: o.rows || [], refused: ((p && p.problems) || ['not possible']).join('. ') });
      return signIt(ctx, g, { act, args, p, ...o });
    }
    const problems = (p, g) => [...(p.problems || []).map(x => K.alert(K.up(x))), ...(p.warnings || []).map(x => K.alert(K.up(said(g, x)), 'warning'))];

    /* Yours first, then where your power goes, then the rest by how many are on them. */
    const near = (g, s) => (s.ours ? 0 : g.allocations.some(a => a.yours && a.destination === s.id) ? 1 : s.yours ? 2 : 3);
    const sorted = (g, rows) => rows.slice().sort((a, b) => near(g, a) - near(g, b) || (b.connections || 0) - (a.connections || 0));

    function feeds(g, a) {
      if (!a.destination) return K.L('NOT CONNECTED', 'warning');
      const s = g.by.get(a.destination) || { id: a.destination }, line = K.flow(stationNode(s, 'primary', '#energy/stations/@' + s.id));
      if (s.owner === g.player_id) line.append(K.L('YOURS', 'hint'));
      else if ((s.entry_of || []).length) { if (stationTitle(s) !== s.entry_of[0].name + ' entry') line.append(guild(s.entry_of[0])); } else if (guildsOn(s)[0]) line.append(guild(guildsOn(s)[0]));
      line.classList.add('en-wrap');
      return line;
    }

    function quick(amt, can, extra) {
      const at = f => Math.floor(can * f);
      return K.chips(...(extra || []), ...(can > 0 ? [['1/4', 0.25], ['1/2', 0.5], ['MAX', 1]].map(([w, f]) => K.chip(w, false, () => amt.set(at(f)))) : []));
    }

    /* ── Acts on an object's page: a ticket over the page, never another screen ──────────────────────────── */
    /* A ticket with fields, read again by the backend as they change. What signs is the last preview, against its key.
       o: {title, verb, tone, w, rows, fields(run) → rows, act, args() → args | null, extra(preview) → rows, done, after} */
    function gridTicket(ctx, g, o) {
      const effect = rowsIn(), status = rowsIn();
      let p = null, args = null, turn = 0, timer = null, half = null, said = null;
      function run(now) {
        clearTimeout(timer);
        timer = setTimeout(async () => {
          const mine = ++turn, a = o.args();
          p = null; args = a; said = null;
          if (!a) { K.put(effect); K.put(status); return; }
          K.put(status, K.loading('CHECKING'));
          let r = null;
          try { r = await S.gridPreview(o.act, a); } catch (e) { if (mine === turn) { said = say(e); K.put(effect); K.put(status, K.failed(e)); } return; }
          if (mine !== turn) return;
          p = r && r.ok === true ? r : null;
          said = p ? null : ((r && r.problems) || []).join('. ') || 'Not possible.';
          const rows = r ? [...effectRows(g, r), ...(o.extra ? o.extra(r) : []), (r.steps || []).length ? ['SIGNS', K.el('span', 'sui-text-label en-sign', signsWords(g, r))] : null].filter(Boolean) : [];
          K.put(effect, ...rows.map(x => K.kv(x[0], x[1], x[2])));
          K.put(status, ...(r ? problems(r, g) : []));
        }, now ? 0 : 220);
      }
      const fields = o.fields ? o.fields(run) : [];
      run(true);
      return Shell.ticket({ title: o.title, verb: o.verb, tone: o.tone, w: o.w || 360,
        rows: [...(o.rows || []), ...fields, ['', effect], ['', status], o.undone ? undone : null].filter(Boolean),
        why: () => (p ? null : args || said ? true : o.none || true),
        sign: async () => {
          if (half) throw Error(half);
          if (!p) throw Error(said || 'Nothing to sign yet.');
          const r = await S.gridAct(o.act, args, p.review_key);
          if (!r || r.ok !== true) {
            const m = (r && r.made) || {}, made = m.station || m.allocation;
            if (r && r.steps) half = (made ? made + ' is made, but ' : '') + 'step ' + (r.steps + 1) + ' of ' + (r.of || (p.steps || []).length) + ' did not go through: ' + (r.error || 'not confirmed') + '.';
            throw Error(half || (r && r.error) || 'Not confirmed.');
          }
          return { message: o.done || 'DONE' };
        } }).then(ok => { if (ctx.alive() && (ok || half)) { if (ok && o.after) o.after(); else ctx.refresh(); } return ok; });
    }
    /* A chain act (mcp_chain_act_preview): the backend's own rows, its refusal in its own words, signed as previewed. */
    async function chainAct(ctx, read_, o) {
      o = o || {};
      let p;
      try { p = await read_(); } catch (e) { return Shell.ticket({ title: o.title || 'Not possible', rows: o.rows || [], refused: say(e) }); }
      if (!ctx.alive()) return false;
      const rows = [...(o.rows || []), ...((p && p.rows) || []).map(r => [r[0], r[1], r[2] || null]), p && p.signs_as && p.signs_as.words ? ['SIGNS', p.signs_as.words] : null].filter(Boolean);
      if (!p || p.ok !== true) return Shell.ticket({ title: o.title || (p && p.title) || 'Not possible', rows, refused: ((p && p.problems) || ['not possible']).join('; ') });
      const ok = await Shell.ticket({ title: o.title || p.title, rows, verb: o.verb || p.verb, tone: o.tone || (p.tone === 'destructive' ? 'destructive' : null), w: o.w || 340,
        note: (p.warnings || []).join(' ') || null,
        sign: async () => { const r = await p.sign(); if (!r || r.ok !== true) throw Error((r && r.error) || 'Not confirmed.'); return { message: o.done || 'DONE' }; } });
      if (ok && ctx.alive()) (o.after || ctx.refresh)();
      return ok;
    }
    /* CHAIN RECORD, shut: one quiet line at the foot; SHOW reads the record and lists its own fields. */
    /* R3: an object's history, drawn in place once read (charts.rs `energy`, the stat store): a stepline or bars over
       o.span, labelled with the span and its peak. Before the first reading there is nothing to draw: the chart starts
       there (SINCE …); nothing recorded at all says so, never a flat zero. o: {metric, windowS, points, bars, fmt, color, label} */
    function history(title, id, o) {
      const body = K.col(), sec = K.sec(title, body);
      body.classList.add('sx-gap'); body.setAttribute('aria-busy', 'true');
      K.put(body, K.loading('READING', { quiet: true }));
      const fmt = o.fmt || (v => ws(v));
      S.energySeries(o.metric || 'power', id, o.windowS, o.points).then(r => {
        body.removeAttribute('aria-busy');
        const vals = r.values || [], start = vals.findIndex(v => v != null);
        if (start < 0) return K.put(body, K.empty('NOT RECORDED'));
        let held = null;
        const shown = vals.slice(start).map(v => (v == null ? (o.bars ? 0 : held) : (held = v)));
        const since = start > 0 && r.step_ms ? K.L('SINCE ' + K.span(((vals.length - start) * r.step_ms) / 1000) + ' AGO', 'hint') : K.L(o.span + ' AGO', 'hint');
        const label = (o.label || title) + ', peak ' + fmt(r.peak);
        K.put(body, o.bars ? K.bars(shown, o.h || 30, o.color, label) : K.stepline(shown, o.h || 30, o.color, label),
          K.row(since, K.sp(), o.bars ? K.L('NOW ' + fmt(r.last), 'hint') : null, K.L('PEAK ' + fmt(r.peak), 'hint')));
      }, err => { body.removeAttribute('aria-busy'); K.put(body, K.failed(err)); });
      return sec;
    }
    function chainRecord(id) {
      const box = K.col();
      let open = false, rec = null, err = null;
      box.classList.add('en-chain');
      const fields = r => {
        const out = [], put = (k, v) => { if (v == null || v === '' || typeof v === 'object') return; out.push([k, String(v)]); };
        const walk = (o, pre) => { for (const k of Object.keys(o || {})) { const v = o[k]; if (v && typeof v === 'object' && !Array.isArray(v)) walk(v, pre && !/^[A-Z]/.test(k) ? pre + '.' + k : /^[A-Z]/.test(k) ? '' : k); else if (Array.isArray(v)) { const l = v.filter(x => x != null && typeof x !== 'object'); if (l.length) out.push([pre ? pre + '.' + k : k, l.join(', ')]); } else put(pre ? pre + '.' + k : k, v); } };
        walk((r && r.record) || {}, '');
        return out;
      };
      const paint = () => {
        const shown = K.link(open ? 'HIDE' : 'SHOW', flip);
        shown.setAttribute('aria-expanded', String(open));
        const line = K.row(K.ic('caret-right', 'sm', 'accent-secondary'), K.L('CHAIN RECORD', 'hint'), rec ? K.L(fields(rec).length + ' FIELDS', 'hint') : null, K.sp(), shown);
        const body = !open ? null : err ? K.failed(err) : !rec ? K.loading('READING THE CHAIN RECORD') : K.add(K.el('div', 'col en-chain-fields'), fields(rec).map(([k, v]) => K.kv(k, v)));
        K.put(box, line, body);
      };
      async function flip() {
        open = !open; paint();
        if (!open || rec) return;
        try { const a = await S.objectRecords([id]); rec = ((a && a.records) || []).find(r => r && r.id === id) || null; if (!rec) throw Error('No record returned.'); if (rec.error) throw Error(rec.error); err = null; } catch (e) { err = e; rec = null; }
        paint();
      }
      paint();
      return box;
    }
    const foot = (...kids) => K.add(K.el('div', 'col sx-obj-foot'), kids);
    /* A station picked inside a ticket: every one on the chain that is not closing, yours and where your power goes first. */
    function stationSelect(g, current, skip, change, label, none) {
      const sel = K.el('select', 'sui-text-label en-pick');
      sel.setAttribute('aria-label', label || 'Which station');
      const blank = K.el('option', null, none || 'CHOOSE A STATION'); blank.value = ''; sel.append(blank);
      for (const s of sorted(g, (g.stations || []).filter(x => !x.closing && !(skip || []).includes(x.id))).slice(0, 300)) {
        const o = K.el('option', null, K.up(stationWords(s)) + (known(s.share_mw) ? ' · ' + ws(s.share_mw) + ' EACH' : '') + ' · ' + K.num(s.connections || 0) + ' ON IT');
        o.value = s.id; sel.append(o);
      }
      sel.value = current || '';
      sel.addEventListener('change', () => change(sel.value));
      return sel;
    }
    const roomFor = s => (Number(s.hungriest_mw) > 0 && known(s.usable_mw) ? Math.max(0, Math.floor(Number(s.usable_mw) / Number(s.hungriest_mw)) - (s.connections || 0)) : null);

    function setPowerTicket(ctx, g, a, up) {
      let mw = Number(a.power_mw) || 0;
      const now = mw, lit = up != null && a.source === g.player_id && known(g.headroom_mw) ? Math.max(0, Math.min(up, now + Number(g.headroom_mw))) : up;
      return gridTicket(ctx, g, { title: 'SET POWER · ' + a.id, verb: 'SET POWER', act: 'set_power', done: 'POWER SET', none: 'Set another power',
        args: () => (mw > 0 && mw !== a.power_mw ? { allocation: a.id, power_mw: mw } : null),
        rows: [['NOW', W(a.power_mw)], up != null && ws(lit) !== ws(up) ? ['BEFORE YOU GO DARK', W(lit)] : null, up != null ? ['UP TO', W(up)] : null, ['KIND', kindWord(a.kind) + ' · MAY CHANGE']],
        fields: run => { const amt = amount('Power', a.power_mw, v => { mw = v || 0; run(); }); return [['POWER', K.col(amt, up != null ? quick(amt, lit) : null)]]; } });
    }
    function moveTicket(ctx, g, a) {
      let to = '';
      const from = a.destination ? g.by.get(a.destination) || { id: a.destination } : null;
      return gridTicket(ctx, g, { title: (from ? 'MOVE ' : 'CONNECT ') + a.id, verb: from ? 'MOVE IT' : 'CONNECT', act: 'connect', done: 'CONNECTED', none: 'Choose a station',
        args: () => (to ? { allocation: a.id, to } : null),
        rows: [['FROM', from ? stationNode(from) : 'NOWHERE'], ['POWER', W(a.power_mw)]],
        extra: () => [['NEEDS FROM ITS OWNER', 'NOTHING']],
        fields: run => [['TO', stationSelect(g, '', [a.source, a.destination].filter(Boolean), v => { to = v; run(true); }, 'To which station')]] });
    }
    function handOverTicket(ctx, g, a, acct, s) {
      let to = '', again = () => {};
      const f = K.entry('Player or guild id', 'PLAYER OR GUILD ID', '', v => { to = v.trim(); again(); });
      const picks = [isId(acct.guild_id, 0) && acct.guild_id !== a.controller ? [acct.guild_id, 'YOUR GUILD'] : null, s && s.owner && s.owner !== g.player_id && s.owner !== a.controller ? [s.owner, 'ITS STATION’S OWNER'] : null].filter(Boolean);
      return gridTicket(ctx, g, { title: 'HAND OVER ' + a.id, verb: 'HAND IT OVER', tone: 'destructive', act: 'transfer', done: 'HANDED OVER',
        args: () => (isId(to, 1) || isId(to, 0) ? { allocation: a.id, to } : null),
        rows: [['THEY GET', 'MOVE IT · DISCONNECT IT'], ['YOU KEEP', a.can_power || a.can_stop ? [a.can_power ? 'SET POWER' : null, a.can_stop ? 'STOP IT' : null].filter(Boolean).join(' · ') : 'NOTHING'],
          ['STILL YOUR LOAD', W(a.power_mw), 'warning'], ['LANDS ON', s ? K.up(stationTitle(s) || s.id) + ' · UNCHANGED' : 'NOWHERE'], ['COSTS', 'NOTHING']],
        extra: r => { const t = (r.effect || {}).to; return t ? [['TO', K.nm(K.up([t.name, t.id].filter(Boolean).join(' ')), 'primary')]] : []; },
        fields: run => { again = run; return [['TO WHOM', K.col(f, picks.length ? K.chips(...picks.map(([gid, w]) => K.chip(w, false, () => { f.field.value = gid; to = gid; run(true); }))) : null)]]; } });
    }

    /* ADD POWER: from a source of yours to this station, made and connected (AllocationCreate, SubstationAllocationConnect). */
    function feedTicket(ctx, g, s) {
      const title = 'ADD POWER · ' + K.up(stationTitle(s) || s.id), from = g.sources.filter(x => x.spare_mw > 0 && x.id !== s.id);
      if (!from.length) return Shell.ticket({ title, rows: [], refused: 'Nothing of yours can spare power.' });
      let src = from.find(x => x.primary) || from[0], mw = 0;
      const sel = K.el('select', 'sui-text-label en-pick');
      sel.setAttribute('aria-label', 'Give from');
      for (const x of from) { const o = K.el('option', null, sourceWords(g, x) + ' · SPARE ' + ws(safe(g, x))); o.value = x.id; sel.append(o); }
      sel.value = src.id;
      return gridTicket(ctx, g, { title, verb: 'ADD POWER', act: 'allocate', done: 'POWER ADDED', none: 'Say how much power',
        args: () => (mw > 0 ? { source: src.id, kind: 'dynamic', to: s.id, power_mw: mw } : null),
        rows: [['TO', stationNode(s, 'primary')], ['KIND', 'DYNAMIC']],
        fields: run => {
          const amt = amount('Power', 0, v => { mw = v || 0; run(); });
          sel.addEventListener('change', () => { src = from.find(x => x.id === sel.value) || src; run(true); });
          /* Opened on a station with players off: the figure that brings them back is one press, the backend's own arithmetic. */
          const back = s.dark > 0 && known(s.dark_need_mw) ? K.chip('FOR WHO IS OFF', false, async () => { try { const r = await S.contributionEstimate(s.id, 0, String(Math.round(Number(s.dark_need_mw)))); if (r && known(r.additional_mw)) amt.set(Math.ceil(Number(r.additional_mw) / 1000) * 1000); } catch (e) { /* the field stands */ } }) : null;
          return [['FROM', sel], ['POWER', K.col(amt, K.chips(...[back].filter(Boolean), ...quick(amt, safe(g, src)).childNodes))]];
        } });
    }
    /* SET CAP: what each player keeps, who loses power by name; a cap adds no room (SubstationUpdateConnectionCapacityMaximum). */
    function capTicket(ctx, g, s) {
      let mw = Number(s.connection_max_mw) || 0, p = null, turn = 0, said = null;
      const effect = rowsIn(), status = rowsIn();
      async function run() {
        const mine = ++turn;
        p = null; said = null; K.put(status, K.loading('CHECKING'));
        let r;
        try { r = await S.previewSubstation({ station: s.id, value: String(mw) }); } catch (e) { if (mine === turn) { said = say(e); K.put(effect); K.put(status, K.failed(e)); } return; }
        if (mine !== turn) return;
        p = r && r.ok === true ? r : null;
        said = p ? null : ((r && r.problems) || []).join('. ') || 'Not possible.';
        const off = (r && r.knocked_offline) || [], nm = x => K.up(person(x && x.id ? x.id : x, x && x.name) || (x && x.id) || x);
        K.put(effect, K.kv('EACH GETS', to2(r.share_mw, r.share_after_mw, worse(r.share_mw, r.share_after_mw))), K.kv('ROOM IT ADDS', 'NONE'),
          K.kv('LOSE POWER', r.offline_checked ? (off.length ? off.slice(0, 3).map(nm).join(' · ') + (off.length > 3 ? ' +' + (off.length - 3) : '') : 'NOBODY') : '—', off.length ? 'destructive' : null),
          r.power_impact && (r.power_impact.still_short || []).length ? K.kv('STILL SHORT', String(r.power_impact.still_short.length), 'warning') : null,
          r.signed_as ? K.kv('SIGNS', r.signed_as.player_id === g.player_id ? 'YOU' : K.up(r.signed_as.player_id || '—')) : null);
        K.put(status, ...(r.problems || []).map(x => K.alert(K.up(x))), ...(r.warnings || []).map(x => K.alert(K.up(x), 'warning')));
      }
      /* No cap is chosen, never typed: an empty field is not a cap of nothing. */
      let none = !(mw > 0);
      const amt = amount('Cap for each player', mw, v => { mw = v || 0; none = false; run(); }), lift = () => { amt.set(0); none = true; run(); };
      run();
      return Shell.ticket({ title: 'CAP EACH ON ' + K.up(stationTitle(s) || s.id), verb: 'SET CAP', w: 360,
        rows: [['NOW', Number(s.connection_max_mw) > 0 ? W(s.connection_max_mw) : 'NO CAP'], ['NEW CAP', K.col(amt, K.chips(K.chip('NO CAP', false, lift), K.chip('AS NOW', false, () => amt.set(Number(s.share_mw) || 0))))], ['', effect], ['', status]],
        why: () => (!(mw > 0) && !none ? 'Say the most each may have' : p ? null : true),
        sign: async () => {
          if (!p) throw Error(said || 'Nothing to sign yet.');
          const r = await S.changeSubstation({ station: s.id, value: String(mw), player: p.signed_as && p.signed_as.player_id, preview: p }, ctx.alive);
          return { message: (r && r.summary) || 'CAP SET' };
        } }).then(ok => { if (ok && ctx.alive()) ctx.refresh(); return ok; });
    }
    /* NAME · PICTURE: one act for each field changed (SubstationUpdateName, SubstationUpdatePfp). */
    function identityTicket(ctx, g, s) {
      /* R3: the picture as set opens in the field; unchanged = nothing signed for it. */
      const was = typeof s.pfp === 'string' ? s.pfp : '';
      let name = s.name || '', pfp = '', pn = null, pp = null, tn = 0, tp = 0;
      const nameSay = K.col(), pfpSay = K.col();
      async function readName() {
        const mine = ++tn; pn = null;
        if (!name || name === (s.name || '')) return K.put(nameSay);
        try { const r = await S.gridPreview('name_station', { station: s.id, name }); if (mine !== tn) return; pn = r && r.ok === true ? r : null; K.put(nameSay, ...(r ? problems(r) : [])); } catch (e) { if (mine === tn) K.put(nameSay, K.failed(e)); }
      }
      async function readPfp() {
        const mine = ++tp; pp = null;
        if (!pfp || pfp === was) { pfp = pfp === was ? '' : pfp; return K.put(pfpSay); }
        try { const r = await S.stationPfpPreview(s.id, pfp); if (mine !== tp) return; pp = r && r.ok === true ? r : null; K.put(pfpSay, ...((r && r.problems) || []).map(x => K.alert(K.up(x)))); } catch (e) { if (mine === tp) K.put(pfpSay, K.failed(e)); }
      }
      const nf = K.entry('Substation name', '3–20 LETTERS', name, v => { name = v.trim(); readName(); });
      const pf = K.entry('Substation picture', 'IMAGE ADDRESS', was, v => { pfp = v.trim(); readPfp(); });
      return Shell.ticket({ title: 'NAME AND PICTURE · ' + s.id, verb: 'SAVE', w: 360,
        rows: [['NAME NOW', s.name ? K.nm(K.up(s.name)) : 'NO NAME'], ['NAME', K.col(nf, nameSay)], ['PICTURE NOW', was ? 'SET' : 'NONE'], ['PICTURE', K.col(pf, pfpSay)], ['WHO SEES IT', 'EVERY PLAYER, EVERY MAP']],
        sign: async () => {
          const newName = name && name !== (s.name || '');
          if (!newName && !pfp) throw Error('Nothing changed.');
          if (newName && !pn) throw Error('The name is not accepted yet.');
          if (pfp && !pp) throw Error('The picture is not accepted yet.');
          const done = [];
          if (pn) { const r = await S.gridAct('name_station', { station: s.id, name }, pn.review_key); if (!r || r.ok !== true) throw Error((r && r.error) || 'Not confirmed.'); pn = null; s = { ...s, name }; done.push('NAMED'); }
          if (pp) { const r = await pp.sign(); if (!r || r.ok !== true) throw Error((r && r.error) || 'Not confirmed.'); pp = null; pfp = ''; done.push('PICTURE SET'); }
          return { message: done.join(' · ') };
        } }).then(ok => { if (ok && ctx.alive()) ctx.refresh(); return ok; });
    }
    /* MAKE GUILD ENTRY: where new members land now and after (GuildUpdateEntrySubstationId, through the guild's own preview). */
    async function entryTicket(ctx, g, s, acct) {
      const gid = acct.guild_id, gname = K.up(acct.guild_name || gid);
      let pv;
      const stay = S.entryStayed ? Promise.resolve(S.entryStayed(gid)).catch(() => null) : Promise.resolve(null);
      try { pv = await S.guildPreview(gid, 'entry_substation', { substation: s.id }); } catch (e) { return Shell.ticket({ title: 'MAKE IT THE ENTRY', rows: [], refused: say(e) }); }
      const stayed = await stay;
      if (!ctx.alive()) return false;
      const now = (g.stations || []).find(x => x.id !== s.id && (x.entry_of || []).some(y => y.id === gid));
      const pctW = x => { const p = loadPct(x); return p == null ? '' : ' · ' + Math.round(p) + '%'; };
      const room = roomFor(s), as = pv && pv.signed_as;
      const ok = await Shell.ticket({ title: 'MAKE IT THE ENTRY', verb: 'MAKE IT THE ENTRY', w: 380,
        rows: [['MAKE', K.up(stationTitle(s) || s.id) + ' THE ENTRY OF ' + gname], ['ENTRY NOW', now ? K.up(stationWords(now)) + pctW(now) : 'NONE'], ['ENTRY AFTER', K.up(stationWords(s)) + pctW(s)],
          room != null ? ['ROOM FOR', K.num(room) + ' MORE', room ? null : 'warning'] : null, ['EACH NEW MEMBER GETS', W(s.share_mw)], stayRow(stayed, s.id), now ? ['MEMBERS ON ' + now.id, 'STAY'] : null,
          as ? ['SIGNS', as.player_id === g.player_id ? 'YOU' : K.up(as.as || as.player_id || '—')] : null].filter(Boolean),
        refused: !pv || pv.ok !== true ? (((pv && pv.problems) || []).join('; ') || 'Refused.') : null, note: ((pv && pv.warnings) || []).join(' ') || null,
        sign: async () => { await S.guildApply({ guildId: gid, operator: acct.player_id, action: 'entry_substation', args: { substation: s.id }, preview: pv, signer: null }, ctx.alive); return { message: 'NEW MEMBERS LAND HERE' }; } });
      if (ok && ctx.alive()) ctx.refresh();
      return ok;
    }
    /* B2: who joined the guild onto this station in the last 7 days and is still in it and active (mcp_entry_stayed, the
       app's own join record). A week not yet recorded says since when; a station nobody joined onto reads —. */
    function stayRow(r, id) {
      if (!r || !Array.isArray(r.stations)) return ['STAYED HERE · 7 D', 'NOT READ', 'hint'];
      if (!r.covered || !r.covered.d7) { const d = new Date(Number(r.from_ms || r.since_ms)); return ['STAYED HERE · 7 D', 'NOT YET RECORDED' + (Number(r.from_ms || r.since_ms) > 0 ? ' · SINCE ' + d.getDate() + ' ' + K.up(d.toLocaleDateString('en-US', { month: 'short' })) : ''), 'hint']; }
      const t = (r.stations.find(x => x && x.station === id) || {}).d7;
      if (!t || t.pct == null || !Number.isFinite(Number(t.pct))) return ['STAYED HERE · 7 D', '—'];
      return ['STAYED HERE · 7 D', Math.round(Number(t.pct)) + '% · ' + K.num(t.stayed) + ' OF ' + K.num(t.joined - (t.unread || 0)), Number(t.pct) < 50 ? 'warning' : null];
    }
    /* CLOSE: where its players go, what ends, what is only detached (SubstationDelete). */
    function closeTicket(ctx, g, s) {
      let to = '';
      return gridTicket(ctx, g, { title: 'CLOSE ' + K.up(stationTitle(s) || s.id), verb: 'CLOSE IT', tone: 'destructive', act: 'close_station', done: 'CLOSING', w: 380, undone: true,
        args: () => ({ station: s.id, to }),
        rows: [['ON IT', K.num(s.connections || 0)]],
        extra: r => {
          const e = r.effect || {}, all = e.ends || [], fed = all.filter(y => !y.gives && !y.only_disconnects), rented = all.filter(y => y.only_disconnects), sold = all.filter(y => y.gives);
          /* F11: each rental it sold ends, and its renter is paid the offer's penalty (blocks served × rate × power ×
             the offer's penalty) plus their unused collateral, from the offer's pool (PrematureCloseByAllocation). */
          const rentals = Array.isArray(e.sold_rentals) ? e.sold_rentals : [], totals = Array.isArray(e.sold_totals) ? e.sold_totals : [];
          const money = (amt, denom, t) => (!known(amt) ? K.L('—') : denom === 'ualpha' || !denom ? K.grams(amt, t, { exact: true })
            : K.L(K.num(Number(amt) / (/^u/.test(denom) ? 1e6 : 1)) + ' ' + (/^uguild\.(0-\d{1,9})$/.test(denom) ? 'TOKEN ' + denom.slice(7) : K.up(denom)), t));
          const sum = (k, t) => (totals.length ? K.tight(...totals.map(x => money(x[k], x.denom, t))) : K.L('0'));
          const plain = sold.length - rentals.length;
          return [['PLAYERS GO TO', to ? stationNode(g.by.get(to) || { id: to }) : 'NO STATION', to ? null : 'warning'], ['PLAYERS MOVED', K.num(e.players || 0)], e.movers_short_count ? ['NOT ENOUGH FOR', few(e.movers_short_count, 'PLAYER'), 'destructive'] : null,
            fed.length ? ['FEEDS IT · ENDS', fed.map(y => y.id + ' · ' + (known(y.power_mw) ? ws(y.power_mw) : '—') + ' BACK TO ' + (y.source === g.player_id ? 'YOU' : K.up(y.source_name || y.source || '—'))).join(', ')] : null,
            rented.length ? ['RENTED IN · STILL BILLED', rented.map(y => y.id).join(', '), 'warning'] : null,
            plain > 0 ? ['SOLD FROM IT · ENDED', few(plain, 'ALLOCATION'), 'warning'] : null,
            ...rentals.map(x => [K.up(x.owner_name || x.owner || '—') + ' · ' + x.agreement_id, x.unread ? K.L('NOT READ', 'warning') : K.tight(W(x.capacity_mw, 'warning'), K.L('ENDS', 'warning'))]),
            rentals.length ? ['PENALTY TO RENTERS', sum('penalty', 'destructive'), 'destructive'] : null, rentals.length ? ['RENTERS GET BACK', sum('unused_back')] : null,
            rentals.length ? ['PAID FROM', [...new Set(rentals.map(x => x.provider_id).filter(Boolean))].map(id => 'OFFER ' + id).join(', ') || '—'] : null].filter(Boolean);
        },
        fields: run => [['MOVE PLAYERS TO', stationSelect(g, '', [s.id], v => { to = v; run(true); }, 'Where its players go', 'NO STATION')]] });
    }
    /* CONNECT PLAYERS: yours, several in one act (SubstationPlayerMigrate). */
    async function connectTicket(ctx, g, s) {
      const title = 'CONNECT TO ' + K.up(stationTitle(s) || s.id);
      let wall;
      try { wall = await S.stations(); } catch (e) { return Shell.ticket({ title, rows: [], refused: say(e) }); }
      if (!ctx.alive()) return false;
      const cells = ((wall && wall.cells) || []).filter(c => c.substation !== s.id && isId(c.id, 1)).sort((a, b) => (!!b.dark - !!a.dark) || (!isId(b.substation, 4) - !isId(a.substation, 4)));
      if (!cells.length) return Shell.ticket({ title, rows: [], refused: 'Nobody of yours is elsewhere.' });
      const picked = new Set();
      let find = '';
      return gridTicket(ctx, g, { title, verb: 'CONNECT', act: 'move_players', done: 'CONNECTED', w: 400, none: 'Choose who moves',
        args: () => (picked.size ? { station: s.id, players: [...picked] } : null),
        extra: r => { const e = r.effect || {}, short = e.movers_short || [], x = e.station; return [x ? ['ON IT', K.num(x.connections) + ' → ' + K.num(x.connections_after)] : null, short.length ? ['NOT ENOUGH FOR', few(short.length, 'PLAYER'), 'destructive'] : null].filter(Boolean); },
        fields: run => {
          const list = K.col(); list.classList.add('en-list');
          const where = c => (isId(c.substation, 4) ? 'ON ' + K.up(stationTitle(g.by.get(c.substation) || { id: c.substation }) || c.substation) : 'ON NO STATION');
          const paint = () => K.put(list, ...cells.filter(c => !find || (String(c.name || '') + ' ' + c.id).toLowerCase().includes(find)).slice(0, 12)
            .map(c => K.chk(K.up((c.name || c.id) + ' ' + c.id + ' · ' + where(c)), picked.has(c.id), v => { if (v && picked.size < 100) picked.add(c.id); else picked.delete(c.id); run(); })));
          paint();
          return [['YOURS', K.col(K.entry('Find a player', 'NAME OR ID', '', v => { find = v.trim().toLowerCase(); paint(); }), list)]];
        } });
    }

    return { undone, read, signIt, ask, gridTicket, chainAct, chainRecord, history, stationSelect, foot, roomFor, effectRows, problems, names, to2, worse, nth, sourceName, sourceWords,
      signerWord, signsWords, quick, feeds, kindWord, sorted, near, setPowerTicket, moveTicket, handOverTicket, feedTicket, capTicket, identityTicket, entryTicket, closeTicket, connectTicket, stationNode, ownerNode };
  }
})();

/* ── AE (app round 8): choosing a reactor ─────────────────────────────────────────────────────────────────────────
 * window.ReactorMath, over mcp_infusions' own readings: `spread` (the owner's portfolio of post-commission reactor
 * power with the chain's bonus parameters) and each reactor's `stake` (its share of the pool and the room under the
 * stake cap, keeper/query_reactor_stake_share.go). Generators are never in the portfolio (their power is not counted).
 *   bonus(list, maxBps, target)      the spread bonus on per-reactor base power (types/reactor_diversity.go)
 *   spread(d, deltas)                {pct, reactors, even, bonus_mw, base_mw} after [[reactorId, mw], …]; null unread
 *   commission(d)                    the one commission every reactor charges (the chain makes them all 4%), else null
 *   room(r, moved)                   ualpha under its cap for new Alpha (moved: for Alpha moved in); null = no cap/unread
 *   choice(d, amountU, opts)         one row per reactor: {r, state ok|over|cap|jailed|out, gained_mw, adds_mw, pct, room_u}
 *                                    opts.moved (a move in), opts.from (the reactor it leaves, for a move)
 *   best(rows, notId)                the row that adds most and takes the amount
 */
(function () {
  'use strict';
  const known = v => v != null && v !== '' && Number.isFinite(Number(v));
  function bonus(list, maxBps, target) {
    const live = list.filter(p => p > 0), s = live.reduce((n, p) => n + p, 0), q = live.reduce((n, p) => n + p * p, 0);
    if (!(s > 0) || !(q > 0) || !(target > 0)) return 0;
    return Math.floor(s * (maxBps / 10000) * Math.min(1, Math.max(0, (s * s / q - 1) / target)));
  }
  function spread(d, deltas) {
    const sp = d && d.spread;
    if (!sp || !sp.portfolio || typeof sp.portfolio !== 'object') return null;
    const pf = Object.assign({}, sp.portfolio);
    for (const [id, mw] of deltas || []) pf[id] = Math.max(0, (Number(pf[id]) || 0) + mw);
    const live = Object.values(pf).map(Number).filter(p => p > 0), s = live.reduce((n, p) => n + p, 0), q = live.reduce((n, p) => n + p * p, 0);
    const b = bonus(live, Number(sp.max_bps) || 5000, Number(sp.target_extra) || 9);
    return { base_mw: s, bonus_mw: b, pct: s > 0 ? b / s : 0, reactors: live.length, even: q > 0 ? s * s / q : 0 };
  }
  function commission(d) {
    const all = ((d && d.reactors) || []).map(r => Number(r.commission)).filter(Number.isFinite);
    return all.length && all.every(c => c === all[0]) ? all[0] : null;
  }
  const producing = r => !!r && !r.jailed && r.status === 'BOND_STATUS_BONDED';
  function room(r, moved) {
    const s = r && r.stake;
    if (!s || !s.cap_active) return null;
    const v = moved ? s.room_moved_ualpha : s.room_new_ualpha;
    return known(v) ? Number(v) : null;
  }
  function choice(d, amountU, opts) {
    opts = opts || {};
    const amt = Math.max(0, Number(amountU) || 0), sp0 = spread(d, []);
    const leave = opts.from ? [[opts.from.id, -(opts.fromMw || 0)]] : [];
    return ((d && d.reactors) || []).filter(r => !opts.from || r.id !== opts.from.id).map(r => {
      const gained = producing(r) ? Math.floor(amt * (1 - (Number(r.commission) || 0))) : 0;
      const after = spread(d, [...leave, [r.id, gained]]), base = opts.from ? spread(d, leave) : sp0;
      const rm = room(r, opts.moved);
      const state = r.jailed ? 'jailed' : !producing(r) ? 'out' : rm != null && rm < 1e6 ? 'cap' : rm != null && amt > rm ? 'over' : 'ok';
      return { r, state, gained_mw: gained, adds_mw: after && base ? gained + after.bonus_mw - base.bonus_mw : null, pct: after ? after.pct : null, reactors: after ? after.reactors : null, even: after ? after.even : null, room_u: rm };
    });
  }
  function best(rows, notId) {
    return rows.filter(x => x.state === 'ok' && x.r.id !== notId && known(x.adds_mw)).sort((a, b) => b.adds_mw - a.adds_mw)[0] || null;
  }
  window.ReactorMath = { bonus, spread, commission, room, choice, best, producing };
})();

(function () {
  'use strict';
  const K = window.Kit, S = window.ConsoleServices, Shell = window.Shell;
  const isId = (x, kind) => new RegExp('^' + (kind == null ? '\\d{1,2}' : kind) + '-\\d{1,9}$').test(String(x || ''));
  const known = v => v != null && v !== '' && Number.isFinite(Number(v));
  const soft = p => Promise.resolve(p).catch(e => ({ unread: e }));
  const say = e => String((e && e.message) || e || 'Unavailable');
  const few = (n, one, many) => K.num(n) + ' ' + (n === 1 ? one : many || one + 'S');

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
  /* A column that holds a table gives way to its box, so the table scrolls inside itself and never widens the page. */
  const holder = () => { const c = K.col(); c.classList.add('sx-gap'); c.style.minWidth = '0'; c.style.alignSelf = 'stretch'; return c; };
  /* A number field wide enough for the figure it holds (the stepper's own width shows five digits). */
  function field(label, value, change, min, max) {
    const f = K.field(label, value, change, min, max), fit = () => { f.field.style.width = Math.max(48, String(f.field.value).length * 8 + 14) + 'px'; };
    f.field.addEventListener('input', fit);
    f.field.addEventListener('change', fit);
    fit();
    /* Emptied is nothing asked for, never the figure that was there. */
    f.field.addEventListener('input', () => { if (f.field.value === '') change(0); });
    return f;
  }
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
  const live = h => !(h.destroyed || h.dead || h.ratio === 0);
  const topGen = d => (d.infusions || []).filter(h => h.player_id === d.player_id && h.destination_type !== 'reactor' && live(h)).sort((a, b) => (Number(b.capacity_mw) || 0) - (Number(a.capacity_mw) || 0))[0] || null;
  const shareOf = (part, all) => (Number(all) > 0 ? Math.min(100, Math.round((Number(part) / Number(all)) * 100)) + '%' : '—');
  /* What a reactor row of a picker says: what it adds and its bonus, or why it takes nothing. */
  function choiceWords(x, opts) {
    opts = opts || {};
    if (x.state === 'jailed') return 'JAILED · GIVES NOTHING';
    if (x.state === 'out') return 'OUT OF SET · GIVES NOTHING';
    if (x.state === 'cap') return 'AT ITS CAP · REFUSED';
    /* How much room it has stands in a row of its own: this face draws g as G. */
    if (x.state === 'over') return 'OVER ITS CAP';
    return (opts.adds && known(x.adds_mw) ? '+' + ws(x.adds_mw) + ' · ' : '') + (known(x.pct) ? (opts.adds ? 'BONUS ' : '') + sign1(x.pct) : '');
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

  /* ── Market ───────────────────────────────────────────────────────────── */
  /* Rentable: open to anyone, and its terms read whole. An offer its owner closed, or keeps to a guild, is listed apart. */
  const rentable = p => p && p.policy === 'openMarket' && p.provider && p.provider.open !== false && Number.isSafeInteger(p.provider.rate_amount) && p.provider.rate_amount >= 0 && !!p.provider.rate_denom &&
    ['capacity_min', 'capacity_max', 'duration_min', 'duration_max'].every(k => Number.isSafeInteger(p.provider[k])) && p.provider.capacity_min <= p.provider.capacity_max && p.provider.duration_min <= p.provider.duration_max;
  /* Who sells: the name, or for a player with no name the guild tag and the id. */
  const ownerName = p => { const o = p.owner || {}; if (!o.id) return K.up(o.name || p.id); const n = nameWords(o.id, o.name); return n !== K.up(o.id) ? n : (o.tag ? '[' + o.tag + '] ' : '') + o.id; };
  /* Alpha per KW per day runs from thousandths to tens of thousands: three figures, each with its mark. */
  const perDay = (v, t) => (!known(v) ? K.L('—') : G(Number(v) < 100 ? Number(Number(v).toPrecision(3)) : Math.round(Number(v)), t, false));
  /* R10E: a rental never lands on the station that sells it (the chain refuses, source_destination_match, after
     the rent is paid). With nowhere else to land, RENT is shut and the fix is to connect elsewhere. */
  const NOT_SELLERS = ' · NOT THE SELLER\'S';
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
  /* One provider act: the backend's preview first, then the ticket. */
  const UNDONE = ['', 'CANNOT BE UNDONE', 'destructive'], lines = () => { const c = K.col(); c.classList.add('sx-ticket-full'); return c; };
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
    const settleRows = st ? [...(st.renters || []).map(r => [nameWords(r.owner) + ' · ' + r.agreement_id, K.tight(W(r.capacity_mw, 'warning'), K.L('ENDS', 'warning'))]),
      (st.renters || []).length ? ['UNUSED, BACK TO THEM', cs(st.unused_back)] : null, (st.renters || []).length ? ['PENALTY YOU PAY', cs(st.penalty, Number(st.penalty) > 0 ? 'destructive' : null)] : null,
      [(st.renters || []).length ? 'LEFT TO YOU ≈' : 'YOU GET', cs(st.keeps, 'primary')]].filter(Boolean) : null;
    return sign(ctx, {
      title: ({ withdraw: 'Collect from ', delete: 'End ' }[action] || '') + 'Offer ' + p.id, verb: { withdraw: 'COLLECT', delete: 'END IT', access: 'SET' }[action] || 'SET', tone: action === 'delete' ? 'destructive' : 'primary', w: action === 'delete' ? 380 : 300,
      /* What ending it does is in the rows, by name and to the gram: the backend's one line would only say it again. */
      note: (action === 'delete' && st ? [] : [preview.summary, ...(preview.warnings || [])]).filter(Boolean).join('. ') || null,
      rows: [action === 'withdraw' ? ['COLLECTS', coins(preview.earnings, 'primary')] : null,
        action === 'access' ? ['WHO CAN RENT', POLICY_WORDS[args.policy] || K.up(args.policy)] : null,
        action === 'delete' && st && (st.renters || []).length ? null : [action === 'delete' ? 'RENTALS THAT END' : 'RENTALS OPEN', known(preview.open_agreements) ? String(preview.open_agreements) : '—', action === 'delete' && preview.open_agreements ? 'destructive' : null],
        ...(settleRows || (extra || []).map(r => [r[0], r[1], 'warning'])), action === 'delete' && !st ? ['LEFT TO YOU', 'UNREAD'] : null,
        ['SIGNS', preview.signed_as && preview.signed_as.player_id === player ? 'YOU' : K.up((preview.signed_as && preview.signed_as.player_id) || '—')], action === 'delete' ? UNDONE : null].filter(Boolean),
      sign: async () => { const r = await S.changeProvider({ ...plan, preview }, ctx.alive); return { message: r.summary || 'DONE' }; },
    }, action === 'delete' ? after || (() => Shell.go('#energy/market/yours')) : null);
  }
  /* A chain fraction as the LCD writes it ("0.100000000000000000"), as a share; null when it is not one. */
  const frac = v => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
  const providerRecord = async id => { const a = await S.objectRecords([id]), r = ((a && a.records) || []).find(x => x && x.id === id); return (r && r.record && (r.record.Provider || r.record.provider)) || null; };
  /* A ticket whose rows hold fields and readings that follow them; sign() decides on what is there when pressed. */
  async function settled(ctx, ticket) { const ok = await Shell.ticket(ticket); if (ok && ctx.alive()) ctx.refresh(); return ok; }

  /* SIZES · TERM: one signed act for each limit changed (ProviderUpdateCapacity/DurationMinimum/Maximum). */
  function limitsTicket(ctx, me, p, left, secs) {
    const want = { capacity_min: p.capacity_min, capacity_max: p.capacity_max, duration_min: p.duration_min, duration_max: p.duration_max };
    const status = lines(), span = n => (secs > 0 && known(n) ? K.span(n * secs) : blocks(n) + ' BLOCKS');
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
    const blocks_ = (label, k) => { const words = K.L(span(want[k]), 'hint'), f = field(label, want[k], v => { want[k] = Math.round(v); words.textContent = span(want[k]); run(); }, 1); return K.col(f, words); };
    return settled(ctx, { title: 'SIZES AND TERM · OFFER ' + p.id, verb: 'SAVE', w: 440,
      rows: [['SMALLEST RENTAL', K.col(watts_('Smallest rental', 'capacity_min'))], ['LARGEST RENTAL', K.col(watts_('Largest rental', 'capacity_max'))], ['SHORTEST · BLOCKS', blocks_('Shortest term in blocks', 'duration_min')], ['LONGEST · BLOCKS', blocks_('Longest term in blocks', 'duration_max')],
        ['STATION CAN GIVE', W(left)], ['RENTALS NOW', 'KEEP THEIR TERMS'], ['PRICE, PENALTIES', 'FIXED · END THE OFFER TO CHANGE'], ['', status]],
      why: () => { const z = Object.keys(want).find(k => !(want[k] > 0)); return z ? 'Every one of them needs a figure' : want.capacity_min > want.capacity_max ? 'The smallest is over the largest' : want.duration_min > want.duration_max ? 'The shortest is over the longest' : changed().length ? null : 'Nothing changed'; },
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
    const status = lines();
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
    const pick = K.col(...K.radios('en-who-rents', [['open', 'ANYONE'], ['guild', 'MY GUILD'], ['closed', 'NOBODY NEW']], policy, v => { policy = v; run(); }));
    run();
    return settled(ctx, { title: 'WHO MAY RENT · OFFER ' + p.id, verb: 'SAVE', w: 360,
      rows: [['NOW', POLICY_WORDS[POLICY[p.access]] || '—', p.access === 'guildMarket' && p.guild_reach === 0 ? 'destructive' : null], p.access === 'guildMarket' && p.guild_reach === 0 ? ['THE GUILD', 'NOT LET IN', 'destructive'] : null, ['AFTER', pick], ['RENTALS NOW', 'RUN TO THEIR END'], ['', status]].filter(Boolean), why: () => (pv ? null : true),
      sign: async () => {
        if (!pv) throw Error('Nothing changed.');
        const r = await S.changeProvider({ player: me, provider: p.id, action: 'access', args: { policy }, preview: pv }, ctx.alive);
        return { message: (r && r.summary) || 'SAVED' };
      } });
  }
  /* RENT from another's offer: power, term, total, where it lands and what everyone there gets (AgreementOpen, then the landing). */
  async function rentTicket(ctx, card, e, want) {
    const t = card.provider || {}, secs = e.block_secs || 0, joined = e.substation && e.substation.id;
    let lands = [];
    const seller = t.substation_id || null;
    let onSeller = false;
    try { lands = await EnergyMath.landing(seller); onSeller = !!seller && joined === seller; } catch (err) { lands = []; }
    /* R3: FOR YOU, or FOR the guild you may spend for (AgreementOpen ownerId; its vault pays and it holds the rental). */
    const acct = await soft(S.accountContext()), gid = acct && !acct.unread && /^0-\d{1,9}$/.test(acct.guild_id || '') ? acct.guild_id : null;
    let owner = e.player_id;
    if (!ctx.alive()) return false;
    /* A guild's token is money too: what you hold of it, before you owe it. */
    const alpha = isAlpha(t.rate_denom, t.denom_label), inv = alpha ? null : await soft(S.transferInventory(e.player_id)), coin_ = inv && !inv.unread ? (inv.assets || []).filter(x => x && x.denom === t.rate_denom && !x.retained) : null;
    const purse = alpha ? (known(e.wallet_g) ? BigInt(Math.floor(e.wallet_g * 1e6)) : null) : coin_ ? coin_.reduce((n, x) => n + BigInt(String(x.amount_exact || x.amount || 0).split('.')[0]), 0n) : null;
    if (!ctx.alive()) return false;
    const left = known(t.station_available_mw) ? Number(t.station_available_mw) : null, max = left == null ? Number(t.capacity_max) || 0 : Math.min(Number(t.capacity_max) || 0, left);
    const per = t.rate_capacity;
    /* Opened on what a page already asked for: `want` {mw, blocks}. */
    let watts = (want && want.mw ? want.mw : EnergyMath.least(Number(t.capacity_min) || 1000, per)) / 1000, dur = (want && want.blocks) || Number(t.duration_min) || 0, land = (lands[0] && lands[0].id) || null;
    const live = lines(), have_ = () => (owner === e.player_id ? purse : null);
    /* Why what is typed cannot be rented, in the offer's own figures; null when it can. */
    const why = () => {
      const m = watts * 1000, c = v => K.up(coin(v, t.rate_denom, t.denom_label, null, t.denom_display).textContent);
      if (!(m > 0)) return 'Say how much power';
      if (m < t.capacity_min) return 'Its least is ' + ws(t.capacity_min);
      if (m > max) return 'It has ' + ws(max) + ' at most';
      if (!EnergyMath.fitsStep(m, per)) return 'It is sold in steps of ' + ws(EnergyMath.stepW(per));
      if (!(dur > 0) || dur < t.duration_min) return 'Its shortest is ' + blocks(t.duration_min) + ' blocks';
      if (dur > t.duration_max) return 'Its longest is ' + blocks(t.duration_max) + ' blocks';
      if (!land) return onSeller ? true : 'You are on no station to land it on';
      if (land === seller) return 'It cannot land on the seller\'s station';
      const cost = EnergyMath.cost(m, dur, t.rate_amount, t.rate_capacity), h = have_();
      return h != null && BigInt(cost) > h ? 'It costs ' + c(cost) + ', you have ' + c(h.toString()) : null;
    };
    const fit = () => watts * 1000 >= t.capacity_min && watts * 1000 <= max && EnergyMath.fitsStep(watts * 1000, per) && Number.isSafeInteger(dur) && dur >= t.duration_min && dur <= t.duration_max;
    function show() {
      const good = fit(), cost = good ? EnergyMath.cost(watts * 1000, dur, t.rate_amount, t.rate_capacity) : null, have = have_(), short_ = good && have != null && BigInt(cost) > have;
      const s = lands.find(x => x.id === land) || null, g = good ? EnergyMath.gain(s, watts * 1000) : null;
      K.put(live, K.kv('TOTAL', good ? coin(cost, t.rate_denom, t.denom_label, short_ ? 'destructive' : 'primary', t.denom_display) : K.L('OUTSIDE ITS TERMS', 'destructive')), have != null ? K.kv('YOU HAVE', coin(have.toString(), t.rate_denom, t.denom_label, short_ ? 'destructive' : null, t.denom_display)) : null,
        K.kv('LASTS', lasts(dur, secs)), g ? K.kv(land === joined ? 'YOUR SHARE' : 'EACH THERE', g.gain > 0 ? K.tight(K.L('+', 'hint'), W(g.gain, 'primary'), g.capped ? K.L('THEN AT ITS CAP', 'warning') : null) : K.L(g.capped ? 'NO MORE · AT ITS CAP' : 'NO MORE', 'warning')) : null,
        s ? K.kv('SHARED BY', K.num(s.connections || 0)) : null);
    }
    const sel = K.el('select', 'sui-text-label en-pick');
    sel.setAttribute('aria-label', 'Where it lands');
    for (const s of lands.slice(0, 12)) { const o = K.el('option', null, s.id + ' · ' + role(s)); o.value = s.id; sel.append(o); }
    sel.addEventListener('change', () => { land = sel.value; show(); });
    const wf = field('Capacity in watts', watts, v => { watts = Math.round(v); show(); }), bf = field('Duration in blocks', dur, v => { dur = Math.round(v); show(); });
    const setB = n => { bf.field.value = n; bf.field.dispatchEvent(new Event('input')); };
    const hour = secs > 0 ? Math.round(3600 / secs) : null;
    const forWho = gid ? K.col(K.chips(...K.radios('en-rent-for', [[e.player_id, 'YOU'], [gid, K.up(acct.guild_name || gid)]], owner, v => { owner = v; show(); }))) : null;
    show();
    /* R10E: on the seller's own station with nowhere else to land: refused here, before anything is paid. */
    const refused = !lands.length && onSeller ? 'Cannot land on ' + seller + ', the seller\'s station (source_destination_match) · connect to another station first · nothing was paid' : null;
    return settled(ctx, { title: 'RENT FROM ' + ownerName(card) + ' · OFFER ' + card.id, verb: 'RENT', w: 460, why, ...(refused ? { refused } : {}),
      rows: [forWho ? ['FOR', forWho] : null, card.policy === 'guildMarket' ? ['WHO MAY RENT', 'CHOSEN'] : null, ['POWER · W', K.col(wf, K.L(K.up(ws(t.capacity_min) + '–' + ws(max)) + stepWords(per), 'hint'))], ['BLOCKS', K.col(bf, K.chips(K.chip('SHORTEST', false, () => setB(t.duration_min)), hour && hour >= t.duration_min && hour <= t.duration_max ? K.chip('1 H', false, () => setB(hour)) : null, K.chip('LONGEST', false, () => setB(t.duration_max))))],
        ['LANDS ON', lands.length ? K.col(sel, seller ? K.L(NOT_SELLERS.slice(3), 'hint') : null) : onSeller ? K.col(K.L('NOWHERE BUT ' + seller, 'destructive'), K.link('CONNECT TO ANOTHER STATION', '#energy/stations', 'primary')) : K.L('NOT CONNECTED', 'destructive')], ['', live], ['IF YOU END IT EARLY', 'BACK: UNUSED LESS ITS PENALTY'], ['SIGNS', 'YOU · TWICE (RENT, LAND IT)']].filter(Boolean),
      verbOf: () => (watts > 0 ? 'RENT ' + ws(watts * 1000) : 'RENT'),
      sign: async () => {
        if (!fit()) throw Error('Outside the offer\'s terms.');
        if (!land) throw Error(onSeller ? 'Cannot land on ' + seller + ', the seller\'s station (source_destination_match). Connect to another station first.' : 'No station to land it on.');
        if (land === seller) throw Error('Cannot land on ' + seller + ', the seller\'s station (source_destination_match). Pick another station.');
        const r = await S.rentEnergy({ player: e.player_id, substation: land, provider: card.id, capacity: watts * 1000, duration: dur, terms: { ...t }, ...(land !== joined ? { landing: land } : {}), ...(owner !== e.player_id ? { owner } : {}) }, ctx.alive);
        return { message: (r && r.note) || 'RENTED' + (r && r.agreement_id ? ' · ' + r.agreement_id : '') };
      } });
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
      const have = isAlpha(terms.denom) && known(e.wallet_g) ? BigInt(Math.floor(e.wallet_g * 1e6)) : null, one = BigInt(EnergyMath.cost(terms.capacity, 1000, terms.rate, terms.rate_capacity)), can = have != null && one > 0n ? Number(have * 1000n / one) : Infinity;
      /* It already runs as long as its offer lets a rental run: the way on is another one. */
      if (most === 0 && !terms.shut) return Shell.ticket({ title: 'EXTEND RENTAL ' + a.id, w: 360, refused: 'It already runs as long as its offer allows', rows: [['LONGEST', lasts(Number(t.duration_max), secs)], ['LEFT', lasts(a.blocks_remaining, secs)], ['INSTEAD', K.link('RENT FROM IT AGAIN', '#energy/market/' + a.provider_id)]] });
      let add = Math.max(1, Math.min(most != null ? most : Infinity, len > 0 ? len : 1000, can >= 1 ? can : Infinity));
      const live = lines();
      const why = () => { if (!(add > 0)) return 'Say how many blocks'; if (most != null && add > most) return 'Its offer allows ' + K.num(most) + ' more blocks'; const c = EnergyMath.cost(terms.capacity, add, terms.rate, terms.rate_capacity); return have != null && BigInt(c) > have ? 'It costs ' + A(c).textContent + ', you have ' + A(have.toString()).textContent : null; };
      const show = () => {
        const cost = add > 0 ? EnergyMath.cost(terms.capacity, add, terms.rate, terms.rate_capacity) : null, over = most != null && add > most, short_ = cost != null && have != null && BigInt(cost) > have;
        K.put(live, K.kv('COSTS', cost != null ? coin(cost, terms.denom, null, short_ ? 'destructive' : 'primary') : '—'), have != null ? K.kv('YOU HAVE', A(have.toString(), short_ ? 'destructive' : null)) : null,
          most != null ? K.kv('UP TO', K.num(most) + ' MORE BLOCKS', over ? 'destructive' : null) : null, K.kv('ENDS', K.tight(K.L(lasts(a.blocks_remaining, secs)), K.L('→', 'hint'), K.L(lasts(a.blocks_remaining + Math.max(0, add), secs), 'primary'))));
      };
      const f = field('Blocks to add', add, v => { add = Math.round(v); show(); }, 1), setA = n => { f.field.value = n; f.field.dispatchEvent(new Event('input')); };
      const hour = secs > 0 ? Math.round(3600 / secs) : null;
      show();
      return settled(ctx, { title: 'EXTEND RENTAL ' + a.id, verb: 'EXTEND', w: 360, why, ...(terms.shut ? { refused: 'It cannot be extended: ' + terms.shut } : {}),
        rows: [['POWER', W(Number(terms.capacity))], ['PER KW · BLOCK', rateOf(terms.rate, terms.denom, terms.rate_capacity)], ['ADD · BLOCKS', K.col(f, K.chips(hour && !(most != null && hour > most) ? K.chip('+1 H', false, () => setA(hour)) : null, most != null && most < 1000 ? null : K.chip('+1,000', false, () => setA(1000)), most ? K.chip('MAX', false, () => setA(most)) : null))], ['', live], ['PAID FROM', 'YOUR ACCOUNT']],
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
      const live = lines(), inIt = known(terms.rate) ? EnergyMath.cost(now, left, terms.rate, terms.rate_capacity) : null;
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
      return settled(ctx, { title: 'SET POWER · RENTAL ' + a.id, verb: 'SET POWER', w: 440, why: () => { const j = judge(); return j.why ? (j.mw === now || !(j.mw > 0) ? 'Set another power' : true) : null; }, rows: [['POWER · W', K.col(f, chips)], ['', live]],
        sign: async () => { const j = judge(); if (j.why) throw Error(j.why); return told_(await S.changeAgreement(terms, 'capacity', String(j.mw), ctx.alive), j.mw > now ? 'GROWN' : 'SHRUNK'); } });
    });
  }
  /* CLOSE: what comes back (the unused collateral less the renter's penalty) and the power it takes from everyone there (AgreementClose). */
  async function rentalCloseTicket(ctx, a, e, land, each, joined, n, after) {
    /* Who it takes down, by name: what the station does without this much (the grid's own reading of everyone on it). */
    const [rec, gone] = await Promise.all([soft(providerRecord(a.provider_id)), land && a.allocation_id ? soft(S.gridPreview('disconnect', { allocation: a.allocation_id })) : null]);
    const off = gone && !gone.unread && gone.effect && gone.effect.left && gone.effect.left.losing ? gone.effect.left : null, off_ = off ? off.losing : null;
    if (!ctx.alive()) return false;
    return withTerms(ctx, a.id, async terms => {
      const unused = BigInt(EnergyMath.cost(terms.capacity, a.blocks_remaining, terms.rate, terms.rate_capacity)), pen = rec && !rec.unread ? (rec.closing ? 0 : frac(rec.consumerCancellationPenalty)) : null;
      const cut = pen == null ? null : penaltyOf(unused, pen), back = cut == null ? null : unused - cut, secs = e.block_secs || 0;
      const ok = await Shell.ticket({ title: 'END RENTAL ' + a.id, verb: 'END IT', tone: 'destructive', w: 380,
        rows: [['UNUSED', K.tight(coin(unused.toString(), terms.denom), K.L('· ' + blocks(a.blocks_remaining) + ' BLOCKS', 'hint'))], ['RENTER PENALTY', pen == null ? '—' : K.tight(K.L((pen * 100).toFixed(1).replace(/\.0$/, '') + '% ·', 'hint'), coin('-' + cut.toString(), terms.denom, null, 'warning'))],
          ['BACK TO YOU', back == null ? '—' : coin(back.toString(), terms.denom, null, 'primary')], land ? [K.up(window.ConsoleGrid.stationTitle(land) || land.id) + ' LOSES', ws(Number(terms.capacity)) + ' THIS BLOCK', 'warning'] : null,
          each != null ? [joined ? 'YOU' : 'EACH THERE', '−' + ws(each), 'warning'] : null, each != null && joined && n > 1 ? ['THE OTHER ' + K.num(n - 1), '−' + ws(each) + ' EACH', 'warning'] : null,
          off_ ? ['GO DARK', off_.count ? (off_.count <= 3 && (off_.players || []).length >= off_.count ? off_.players.map(x => (x.id === e.player_id ? 'YOU' : nameWords(x.id, x.name))).join(', ') : few(off_.count, 'PLAYER')) : off.checked === false ? 'NOT ALL READ' : 'NOBODY', off_.count ? 'destructive' : off.checked === false ? 'warning' : 'primary'] : land ? ['GO DARK', 'NOT READ', 'warning'] : null,
          ['TIME LEFT UNUSED', lasts(a.blocks_remaining, secs)], UNDONE].filter(Boolean),
        sign: async () => told_(await S.changeAgreement(terms, 'close', null, ctx.alive), 'CLOSED') });
      if (ok && ctx.alive()) after();
      return ok;
    });
  }

  /* X3: the guilds a reactor is the primary reactor of (mcp_infusions `primary_of`, from the guild records). */
  const primaryOf = r => (r && Array.isArray(r.primary_of) ? r.primary_of.filter(g => /^0-\d{1,9}$/.test(String(g || ''))) : []);

  /* INFUSE, DEFUSE, MOVE in place: the backend's estimate follows the amount (ReactorInfuse, ReactorDefuse,
     ReactorBeginMigration). Each says the spread bonus now → after and the room under the cap where Alpha goes in. */
  function reactorTicket(ctx, d, r, op, held) {
    const M = RM(), me = (d.candidates || []).find(c => c.player_id === d.player_id), keep = d.auto_infuse && known(d.auto_infuse.keep_grams) ? d.auto_infuse.keep_grams : 0;
    const all = op === 'infuse' ? 0 : Math.floor((Number(held.fuel_ualpha) - (Number(held.defusing_ualpha) || 0)) / 1e6);
    const capNew = M.room(r), most = op === 'infuse' ? Math.max(0, Math.min(me ? Math.floor(me.alpha_ualpha / 1e6) - keep : 0, capNew != null ? Math.floor(capNew / 1e6) : Infinity)) : all;
    /* Infusing opens where Capacity does: a tenth of what you have. Taking back opens on nothing: how much is yours to say. */
    let amount = op === 'infuse' ? Math.min(most, Math.max(100, Math.floor((me ? me.alpha_ualpha : 0) / 1e7))) : op === 'migrate' ? Math.floor(all / 2) || all : 0, p = null, turn = 0, timer = null;
    /* What leaves the source per ualpha moved is what the position credits now (its own power over its fuel).
       Where a move can go: what it adds there (the bonus with it) and the room for Alpha moved in; at its cap, jailed or
       out of the set it is said so. Best first; the one picked always shows. */
    const lostPer = held && Number(held.fuel_ualpha) > 0 && !(held.dead || held.ratio === 0) ? (Number(held.capacity_mw) || 0) / Number(held.fuel_ualpha) : 0;
    const dests = () => M.choice(d, Math.round(amount * 1e6), { moved: true, from: r, fromMw: Math.round(amount * 1e6) * lostPer });
    const order = { ok: 0, over: 1, cap: 2, out: 3, jailed: 4 };
    const ranked = () => dests().sort((a, b) => order[a.state] - order[b.state] || (Number(b.adds_mw) || 0) - (Number(a.adds_mw) || 0));
    let target = op === 'migrate' ? ((M.best(dests()) || ranked()[0] || {}).r || {}).id || null : null;
    const live = lines(), status = lines();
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
          K.put(live, K.kv('POWER', arrow(W(f.capacity_mw), W(f.capacity_after_mw, 'warning'))), spreadRow, K.kv('YOUR SPARE', arrow(known(f.capacity_mw) && known(f.load_mw) ? W(f.capacity_mw - f.load_mw) : '—', K.L(f.headroom_after_mw < 0 ? '0' : ws(f.headroom_after_mw), f.headroom_after_mw < 0 ? 'destructive' : 'warning'))), f.headroom_after_mw < 0 ? K.kv('YOU GO DARK', K.L(ws(-f.headroom_after_mw) + ' SHORT', 'destructive')) : null,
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
    return settled(ctx, { title, verb: { infuse: 'INFUSE', defuse: 'DEFUSE', migrate: 'MOVE IT' }[op], tone: op === 'defuse' ? 'destructive' : null, w: op === 'migrate' ? 440 : 400, why: () => (p ? null : amount > 0 ? true : 'Say how much'),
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
    const title = 'KEEP ' + K.num(a) + 'g IN · REACTOR ' + name, coming = ['COMING BACK', K.tight(A(p.amount_ualpha), K.L('· IN ' + K.span(p.eta_secs), 'hint'))];
    let x;
    try { x = await S.previewInfusion({ op: 'cancel', address: p.address, reactor: p.reactor_id, target: null, amount: p.amount_ualpha }); } catch (e) { return Shell.ticket({ title, rows: [coming], refused: say(e) }); }
    if (!ctx.alive()) return false;
    const f = (x && x.facts) || {}, room = known(f.stake_cap_headroom_ualpha) ? Number(f.stake_cap_headroom_ualpha) : null, jailed = f.jailed === true || !!(r && r.jailed);
    const jailRow = ['REACTOR', jailed ? 'JAILED' : 'NOT JAILED', jailed ? 'destructive' : 'primary'];
    if (!x || x.ok !== true) {
      const alt = M.best(M.choice(d, p.amount_ualpha), p.reactor_id), over = known(f.over_cap_ualpha) ? Number(f.over_cap_ualpha) : null;
      return Shell.ticket({ title, verb: 'KEEP IT IN', w: 420, refused: (x && x.refusal) || 'Refused',
        rows: [coming, room != null ? ['ROOM UNDER ITS CAP', room < 1e6 ? '0' : wholeA(room), 'destructive'] : null, over != null ? ['KEEP ' + K.num(a) + 'g IN', 'REFUSED · OVER BY ' + A(Math.ceil(over / 1e6) * 1e6).textContent, 'destructive'] : null, jailRow,
          ['IN ' + K.span(p.eta_secs), 'IT LANDS IN YOUR VAULT'], alt && known(alt.adds_mw) ? ['THEN INTO ' + rshort(alt.r), K.L('+' + ws(alt.adds_mw) + ' · ' + sign1(alt.pct), 'primary')] : null, ['SIGNS', 'NOTHING', 'hint']].filter(Boolean) });
    }
    const sb = f.spread_before, sa = f.spread_after;
    return settled(ctx, { title, verb: 'KEEP IT IN', w: 400, note: (x.warnings || []).join(' ') || null,
      rows: [coming, ['STOPS COMING BACK', A(p.amount_ualpha), 'primary'], known(f.net_mw) ? ['POWER', K.tight(K.L(Number(f.net_mw) < 0 ? '−' : '+', 'hint'), W(Math.abs(Number(f.net_mw)), Number(f.net_mw) < 0 ? 'warning' : 'primary'), K.L('THIS BLOCK', 'hint'))] : null,
        sb || sa ? ['SPREAD BONUS', arrow(sign1(sb && sb.pct), sign1(sa && sa.pct))] : null, room != null ? ['ROOM UNDER ITS CAP', arrow(wholeA(room), roomAfter(room, p.amount_ualpha))] : null,
        jailRow, ['REFUSED', 'WHILE JAILED · OR OVER ITS CAP', 'hint'], ['SIGNS', 'YOU · ONCE']].filter(Boolean),
      sign: async () => { await S.cancelDefusion({ operator: d.player_id, row: p, amount: p.amount_ualpha }); return { message: 'KEPT IN' }; } });
  }

  /* ── The ONE new-offer form: every field the offer takes (MsgProviderCreate) ──────────────────────────────
     Market ▸ SELL draws its fields on the page; a station's SELLS opens them in a ticket. */
  function offerForm(g, { banks, e, from, station }) {
    const secs = (e && e.block_secs) || window.StructsUnits.blockSecs(), perDay_ = secs > 0 ? 86400 / secs : null, hour = Math.round(3600 / secs), day = Math.round(86400 / secs);
    const coinsOf = [{ denom: 'ualpha', name: 'ALPHA', worth: 1 }, ...((banks && !banks.unread && banks.banks) || []).filter(b => b && /^uguild\.0-\d{1,9}$/.test(b.denom || '') && Number(b.ratio) > 0).map(b => ({ denom: b.denom, name: K.up(b.token_name || b.tag || b.denom), worth: Number(b.ratio) }))];
    const list = from || (g.sources || []).filter(s => s.kind === 'substation' && s.spare_mw > 0).sort((a, b) => b.spare_mw - a.spare_mw);
    const first = list.find(x => x.id === station) || list[0] || null;
    /* R3: both penalties (whole percents, 0–100) and CHOSEN renters: a rank bar of your guild ('all' = every member) and players by name. */
    /* What its players leave over: rented out past this, some of them go dark. */
    const over = s => { const v = s && g.by.get(s.id), left = Math.max(0, Number(s && s.spare_mw) || 0), most = window.ConsoleGrid.sellable(v); return most === null ? left : Math.min(left, most); };
    /* Opened on all of that, in steps it holds a whole number of; a rental may be as small as one step. */
    const stepOf = s => (over(s) < 1e6 ? 1e5 : 1e6), allOf = (s, step) => Math.max(step, EnergyMath.most(over(s) || Number(s && s.spare_mw) || 0, step)), step0 = stepOf(first);
    const st = { src: first, coin: coinsOf[0], step: step0, day: 1, rate: 0, min: step0, max: first ? allOf(first, step0) : 1e6, short: hour, long: 7 * day, access: 'openMarket', penR: 0, penO: 0, rank: 'all', players: [] };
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
      st, price: () => dayCoins() * st.coin.worth, over: () => over(st.src),
      why: () => (!(st.day > 0) ? 'Say what a kW costs a day' : !(st.rate > 0) ? 'Too low a price for steps of ' + ws(st.step) + ': sell in bigger steps' : !(st.min > 0) || !(st.max > 0) ? 'Say how much one rental may be'
        : st.max < st.min ? 'The smallest rental is over the largest' : EnergyMath.most(st.max, st.step) < EnergyMath.least(st.min, st.step) ? 'No rental that size is a whole number of ' + ws(st.step) + ' steps' : !(st.short > 0) || !(st.long > 0) ? 'Say how long it can be rented for' : st.long < st.short ? 'The shortest term is over the longest' : null),
      args: () => (st.src && st.rate > 0 && st.min > 0 && st.max >= st.min && st.short > 0 && st.long >= st.short ? {
        station: st.src.id, power_mw: st.max, min_mw: st.min, rate: st.rate, rate_capacity: st.step, denom: st.coin.denom, access: st.access, min_blocks: st.short, max_blocks: st.long,
        provider_penalty: String(st.penO / 100), consumer_penalty: String(st.penR / 100),
        ...(st.access === 'guildMarket' ? { ...(st.rank ? { rank: st.rank } : {}), players: st.players.map(x => x.id) } : {}) } : null),
      fields(run) {
        const sel = K.el('select', 'sui-text-label en-pick');
        sel.setAttribute('aria-label', 'Which station it sells from');
        for (const x of list) { const o = K.el('option', null, K.up(window.ConsoleGrid.stationWords(g.by.get(x.id) || { id: x.id, name: x.name })) + ' · CAN SELL ' + ws(x.spare_mw)); o.value = x.id; sel.append(o); }
        if (st.src) sel.value = st.src.id;
        sel.addEventListener('change', () => { st.src = list.find(x => x.id === sel.value) || st.src; maxA.set(allOf(st.src, st.step)); run(true); });
        const coin_ = K.el('select', 'sui-text-label');
        for (const c of coinsOf) { const o = K.el('option', null, c.name); o.value = c.denom; coin_.append(o); }
        coin_.value = st.coin.denom; coin_.setAttribute('aria-label', 'Paid in');
        const day_ = K.col(), tell = () => { setRate(); K.put(day_, st.rate > 0 ? priceSaid() : K.L(st.day > 0 ? 'TOO LOW FOR STEPS OF ' + stepW_() : 'A PRICE ABOVE 0', 'destructive'), st.rate > 0 && Math.abs(dayCoins() / st.day - 1) > 0.02 ? K.L('COMES TO ' + inCoin(Number(dayCoins().toPrecision(3))) + ' A KW, A DAY', 'warning') : null); };
        /* Another coin is another number for the same price. */
        coin_.addEventListener('change', () => { const was = st.coin; st.coin = coinsOf.find(c => c.denom === coin_.value) || coinsOf[0]; st.day = Number((st.day * was.worth / st.coin.worth).toPrecision(3)); price.field.value = String(st.day < 1e-6 ? 0 : Number(st.day.toFixed(6))); st.day = Number(price.field.value); tell(); run(true); });
        const price = K.entry('Price of a KW a day', '1', String(st.day), v => { st.day = /^\d{0,9}(\.\d{1,6})?$/.test(v.trim()) ? Number(v.trim()) || 0 : 0; tell(); run(); });
        const steps_ = K.chips(...K.radios('en-offer-step', [[1e3, '1W'], [1e5, '100W'], [1e6, '1KW'], [1e7, '10KW']], st.step, v => { const was = st.step; st.step = v; if (st.min > 0) minA.set(st.min === was ? v : EnergyMath.least(st.min, v)); if (EnergyMath.most(st.max, v) > 0) maxA.set(EnergyMath.most(st.max, v)); tell(); run(true); }));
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

  /* Why an offer cannot be rented, in one word. */
  const shut = p => (p.provider && p.provider.shut ? (/closing/.test(p.provider.shut) ? 'CLOSING' : 'ON HOLD') : p.policy === 'guildMarket' ? 'GUILD ONLY' : p.policy === 'closedMarket' || (p.provider && p.provider.open === false) ? 'CLOSED' : 'TERMS UNREAD');

  /* The acts on the grid, on the helpers above. */
  let grid_ = null;
  const Grid = () => (grid_ = grid_ || window.ConsoleGrid.make({ head, two, flush, bad, kvw, follower, sign, who, door, holder, pages, soft, say,
    /* The offer you sell this station's power under, if you do. */
    hasOffer: (e, id) => (e && e.selling && e.selling.substation_id === id ? e.selling.provider_id : null) }));

  window.EnergyActs = { get grid() { return Grid(); }, ws, W, A, G, coin, coins, rateOf, stepWords, evenRate, denomName, isAlpha, lasts, blocks, say, soft, known, few, isId, dec, plain,
    who, nameWords, follower, field, settled, stationLeft, stationRows, role, askOf, rentable, ownerName, perDay, shut, agreementState, ACCESS, POLICY, POLICY_WORDS, endedAgo, offerLeft, offerState,
    providerAct, limitsTicket, accessTicket, rentTicket, withTerms, extendTicket, rentalPowerTicket, rentalCloseTicket, reactorTicket, keepInTicket, offerForm, askGuild, askWords, askOf_, sweepTicket,
    reactorsNow, choiceWords, spreadOf, topGen, rshort, primaryOf, providerRecord, frac };
})();
