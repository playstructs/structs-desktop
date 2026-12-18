/* Structs Desktop — energy: allocations and stations, the two things that move power.
 *
 * window.ConsoleGrid
 *   nameOf(id, paint) / named(node, id, fmt) / nameWords(id)   a player's or guild's name for an id a read sent alone (B2)
 *   stationTitle(s) / station(s, tone)   a station by name: its own, else what it is ("TIDEWRIGHT ENTRY", "MARROW'S STATION")
 *   guildCell(s)                         the guild it is the ENTRY of, else the one most of its players are in
 *   ofGuild(rows, guild)                 the stations a guild lives on, its entry first
 *   amount(label, mw, change)            a figure typed with its unit (W KW MW GW; "2.5 kw" sets the unit)
 *   make(h) → pages                      the Energy area's own screens, on that area's helpers (room-energy.js)
 *
 * Reads: mcp_grid (your sources, every allocation you run, every station), mcp_grid_station (one, opened).
 * Every act is previewed by the backend (mcp_grid_preview) and signed through the ticket against that preview's key.
 * Names are other players' own text: text nodes only.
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

  window.ConsoleGrid = { nameOf, named, nameWords, stationTitle, stationWords, station: stationNode, guild, guildCell, ownerNode, stationState, loadPct, pctNode, ofGuild, amount, parsePower, pickField, panel, make };

  /* ── The Energy area's screens ──────────────────────────────────────────── */
  function make(h) {
    const S = window.ConsoleServices, Shell = window.Shell;
    const { head, two, flush, bad, kvw, follower, sign, who, door, holder, pages, soft, say, hasOffer } = h;
    const G2 = 2, G3 = 3, G4 = 4;
    const ROUTE = { all: '#energy/allocations', one: id => '#energy/allocations/@' + id, make: '#energy/allocations/new', into: id => '#energy/allocations/new/' + id, from: id => '#energy/allocations/new/from/' + id,
      stations: '#energy/stations', station: id => '#energy/stations/@' + id };
    const KIND = { dynamic: 'DYNAMIC', static: 'STATIC', automated: 'AUTOMATED', providerAgreement: 'AGREEMENT' };
    const kindWord = k => KIND[k] || K.up(k || '—');
    const to2 = (a, b, t) => K.tight(W(a), K.L('→', 'hint'), W(b, t));
    const worse = (a, b) => (b < a ? 'warning' : b > a ? 'primary' : null);
    const nth = n => (n == null ? '—' : n + (n % 100 > 10 && n % 100 < 14 ? 'TH' : ['TH', 'ST', 'ND', 'RD'][n % 10] || 'TH'));
    /* R4 #39/#42: what cannot be undone is said once, in red, as its own row: above who signs, or right above the verb. */
    const undone = ['', 'CANNOT BE UNDONE', 'destructive'];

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
    const ICON = { player: 'member', guild: 'guild', substation: 'transfers' };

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
      for (const x of [e.station, e.left, ...(Array.isArray(e.from) ? e.from : [])].filter(Boolean)) {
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
      return sign(ctx, { title: title || p.title, verb, tone, w: 360, note: (p.warnings || []).map(x => x.charAt(0).toUpperCase() + x.slice(1) + '.').join(' ') || null,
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
    const problems = p => [...(p.problems || []).map(x => K.alert(K.up(x))), ...(p.warnings || []).map(x => K.alert(K.up(x), 'warning'))];
    const bar2 = (a, b) => { const w = K.bar(Math.max(0, Math.min(100, a))), one = w.querySelector('.sui-progress-bar-fill') || w.firstElementChild, two_ = one && one.cloneNode(false); if (two_) { one.style.backgroundColor = 'var(--accent-secondary)'; two_.style.width = Math.max(0, Math.min(100 - a, b)) + '%'; two_.style.backgroundColor = 'var(--accent-primary)'; one.parentElement.style.display = 'flex'; one.after(two_); } return w; };

    /* ── Choosing a source, a station ── */
    function pickSource(g, anchor, current, pick) {
      const rows = g.sources.map(s => ({ id: s.id, icon: ICON[s.kind] || 'member', name: sourceWords(g, s), find: [sourceName(g, s), s.id, s.guild && s.guild.name].join(' '), kind: s.kind,
        sub: [s.kind === 'guild' ? 'Treasury · ' + signerWord(g, s.signs_as) + ' signs' : s.kind === 'substation' ? 'Substation · ' + signerWord(g, s.signs_as) + ' signs' : s.primary ? few(s.allocations, 'allocation') : 'Replicant'],
        right: known(s.spare_mw) ? [['SPARE', 'hint'], [W(s.spare_mw, s.spare_mw > 0 ? 'primary' : 'hint')]] : [['NOT READ', 'warning']] }));
      const has = k => rows.some(r => r.kind === k);
      panel({ title: 'GIVE FROM', placeholder: 'FIND BY NAME OR ID', anchor, current, pick, rows,
        filters: [['all', 'ALL'], has('player') && ['player', 'PLAYERS', r => r.kind === 'player'], has('guild') && ['guild', 'GUILDS', r => r.kind === 'guild'], has('substation') && ['substation', 'STATIONS', r => r.kind === 'substation']].filter(Boolean) });
    }
    /* Yours first, then where your power goes, then the rest by how many are on them. */
    const near = (g, s) => (s.ours ? 0 : g.allocations.some(a => a.yours && a.destination === s.id) ? 1 : s.yours ? 2 : 3);
    const sorted = (g, rows) => rows.slice().sort((a, b) => near(g, a) - near(g, b) || (b.connections || 0) - (a.connections || 0));
    function pickStation(g, anchor, current, pick, { none, build, title, skip } = {}) {
      const rows = sorted(g, g.stations.filter(s => !s.closing && !(skip || []).includes(s.id))).map(s => {
        const e = s.entry_of || [], on = guildsOn(s)[0];
        return { id: s.id, icon: 'transfers', name: K.up(stationWords(s)), s, find: [stationWords(s), s.owner, ownerName(s), ...e.map(x => x.name + ' ' + x.id), ...guildsOn(s).slice(0, 6).map(x => x.name + ' ' + x.id)].join(' '),
          sub: ['Owner ' + (s.owner === g.player_id ? 'you' : ownerName(s) || s.owner || '—'), e.length ? 'Entry of ' + (e[0].name || e[0].id) : on ? 'Guild ' + (on.name || on.id) + (s.guild_count > 1 ? ' +' + (s.guild_count - 1) : '') : 'Nobody on it'],
          right: known(s.share_mw) ? [[W(s.share_mw, 'primary')], ['EACH', 'hint'], [K.num(s.connections || 0)], ['ON IT', 'hint']] : [['NOT READ', 'warning']] };
      });
      const top = [none ? { id: '', first: true, icon: 'close', name: 'No destination', sub: [none] } : null, build ? { id: 'new', first: true, icon: 'add', name: 'A new substation', sub: ['Built on this allocation'] } : null].filter(Boolean);
      const n = f => rows.filter(f).length, dark = r => r.s.dark > 0, entry = r => (r.s.entry_of || []).length > 0, ours = r => r.s.ours;
      panel({ title: title || 'FEED', placeholder: 'FIND BY STATION, OWNER OR GUILD', anchor, current, pick, rows: [...top, ...rows],
        filters: [['all', 'ALL ' + rows.length], n(ours) && ['ours', 'YOURS ' + n(ours), ours], n(entry) && ['entry', 'ENTRY ' + n(entry), entry], n(dark) && ['dark', 'OFF ' + n(dark), dark]].filter(Boolean) });
    }

    /* ── Allocations ─────────────────────────────────────────────────────── */
    const COLS = [['FALLS', 8], ['ID', 10], ['POWER', 13], ['FEEDS', 41], ['KIND', 14], ['', 14]];
    function feeds(g, a) {
      if (!a.destination) return K.L('NOT CONNECTED', 'warning');
      const s = g.by.get(a.destination) || { id: a.destination }, line = K.flow(stationNode(s, 'primary', ROUTE.station(s.id)));
      if (s.owner === g.player_id) line.append(K.L('YOURS', 'hint'));
      else if ((s.entry_of || []).length) { if (stationTitle(s) !== s.entry_of[0].name + ' entry') line.append(guild(s.entry_of[0])); } else if (guildsOn(s)[0]) line.append(guild(guildsOn(s)[0]));
      line.classList.add('en-wrap');
      return line;
    }
    function allocations(ctx) {
      ctx.load(() => read([soft(S.energy())]), g => {
        const e = g.rest[0] && !g.rest[0].unread ? g.rest[0] : {}, rentals = Array.isArray(e.rentals) ? e.rentals : [], secs = e.block_secs || 0;
        const given = g.allocations.filter(a => a.yours), idle = given.filter(a => !a.destination), theirs = g.allocations.filter(a => !a.yours);
        const sum = (l, k) => l.reduce((n, a) => n + (Number(a[k]) || 0), 0), giving = g.sources.filter(s => s.spare_mw > 0);
        const ends = a => rentals.find(r => r.allocation_id === a.id);
        const rentedMw = sum(theirs, 'power_mw'), soon = rentals.filter(r => known(r.blocks_remaining)).sort((a, b) => a.blocks_remaining - b.blocks_remaining)[0];
        let scope = 'all', find = '';
        const list = holder(), chips = K.el('div');
        const row = a => [nth(a.yours ? a.falls : null), K.link(a.id, ROUTE.one(a.id)), known(a.power_mw) ? W(a.power_mw) : '—', feeds(g, a), kindWord(a.kind), a.destination ? K.link('OPEN', ROUTE.one(a.id)) : K.link('CONNECT', ROUTE.one(a.id), 'primary')];
        const hit = (a, s) => !find || [a.id, a.source, a.destination, a.kind, a.controller, s && sourceName(g, s), stationTitle(g.by.get(a.destination)), ...((g.by.get(a.destination) || {}).entry_of || []).map(x => x.name)].join(' ').toLowerCase().includes(find);
        function block(lead, rows) {
          const b = K.bx(lead, rows.length ? K.table(COLS, rows, { label: 'Allocations' }) : null);
          b.classList.add('en-block');
          return b;
        }
        function paint() {
          chips.replaceChildren(K.chips(...[['all', 'ALL ' + g.allocations.length], idle.length ? ['idle', 'NOT CONNECTED ' + idle.length] : null, theirs.length ? ['rented', 'FROM OTHERS ' + theirs.length] : null].filter(Boolean).map(([id, w]) => K.chip(w, id === scope, () => { scope = id; paint(); }))));
          const out = [];
          /* R4 #36: what feeds nobody stands above every source, in its own box with its CONNECT (the Stations page's
             NO POWER pattern, in the warning colour: it is our own trouble). It is not repeated in its source's list. */
          const loose = scope === 'rented' ? [] : idle.filter(a => hit(a, g.sources.find(s => s.id === a.source)));
          if (loose.length) {
            const box = K.sec('FEEDS NOBODY · ' + loose.length, ...loose.map(a => {
              const s = g.sources.find(x => x.id === a.source), line = K.flow(K.link(a.id, ROUTE.one(a.id)), known(a.power_mw) ? W(a.power_mw) : K.L('—'), K.L('FROM', 'hint'), K.nm(s ? sourceWords(g, s) : a.source),
                a.falls ? K.L('FALLS ' + nth(a.falls), 'hint') : null, K.L('NOT CONNECTED', 'warning'), K.sp(), K.link('CONNECT', ROUTE.one(a.id), 'primary'));
              line.classList.add('en-loose');
              return line;
            }));
            box.classList.add('en-warn');
            out.push(box);
          }
          for (const s of scope === 'rented' ? [] : g.sources) {
            const rows = scope === 'idle' ? [] : given.filter(a => a.source === s.id && a.destination && hit(a, s)).sort((a, b) => a.falls - b.falls);
            /* A source that gives nothing is on the page while it could: a replicant only once it does. */
            if (!rows.length && (scope !== 'all' || find || !(s.primary || (s.kind !== 'player' && s.spare_mw > 0)))) continue;
            const p = s.capacity_mw > 0 ? (s.load_mw / s.capacity_mw) * 100 : 0, w = K.el('div', 'en-bar'); w.append(K.bar(Math.min(100, p), p > 90 ? 'text-warning' : null));
            const lead = K.flow(K.nm(sourceWords(g, s), 'primary'), K.L('HAS', 'hint'), W(s.capacity_mw), K.L('GIVEN', 'hint'), W(s.load_mw), K.L('SPARE', 'hint'), W(s.spare_mw, s.spare_mw > 0 ? 'primary' : 'warning'), K.sp(), w, s.spare_mw > 0 ? K.link('GIVE', ROUTE.from(s.id)) : null);
            out.push(block(lead, rows.map(row)));
          }
          if (scope !== 'idle') {
            const rows = theirs.filter(a => hit(a));
            if (rows.length) out.push(block(K.flow(K.L('FROM OTHERS', 'primary')), rows.map(a => { const r = row(a), x = ends(a); r[3] = K.col(K.tight(K.L('FROM', 'hint'), isId(a.source, 4) ? stationNode(g.by.get(a.source) || { id: a.source }, 'accent', ROUTE.station(a.source)) : who(a.source, a.source_name, 'accent')), r[3]); if (x) { r[0] = '—'; r[5] = K.link(secs && known(x.blocks_remaining) ? 'ENDS ' + K.span(x.blocks_remaining * secs) : 'AGREEMENT', () => Shell.open(x.id), 'warning'); } return r; })));
          }
          K.put(list, ...(out.length ? out : [K.empty(g.allocations.length ? 'NO MATCH' : 'NO ALLOCATIONS')]));
        }
        const q = K.entry('Find an allocation', 'FIND', '', v => { find = v.trim().toLowerCase(); paint(); });
        paint();
        return [K.grid(G4, K.stat('GIVEN OUT', K.watts(sum(given, 'power_mw')), few(given.length, 'ALLOCATION')), K.stat('SPARE', K.watts(sum(giving, 'spare_mw')), few(giving.length, 'SOURCE'), 'primary'),
          idle.length ? K.stat('FEEDS NOBODY', K.watts(sum(idle, 'power_mw')), few(idle.length, 'ALLOCATION'), 'warning') : K.stat('FEEDS NOBODY', '0', 'ALL CONNECTED'),
          K.stat('FROM OTHERS', K.watts(rentedMw), soon && secs ? K.span(soon.blocks_remaining * secs) + ' LEFT' : theirs.length ? few(theirs.length, 'ALLOCATION') : null)),
        K.row(chips, K.sp(), q, K.btn('NEW ALLOCATION', 'primary', ROUTE.make)), list];
      }, 'READING ALLOCATIONS');
    }

    /* The four kinds, by what you may do with each afterwards. */
    function kindTable(src, kind, pick) {
      const g = src && (src.kind === 'guild' || !!src.guild), yes = () => K.L('YES', 'primary'), stop = () => (g ? K.L('ITS OWNER', 'warning') : K.L('NO', 'destructive')), busy = src && src.load_mw > 0;
      /* R4 #37: the pick is SUI's radio in each row's first cell; one the source cannot have is a shut radio, and an
         agreement (made only by renting) has none, its name in the label's place, quiet. */
      const name = (k, shut) => {
        if (k === 'providerAgreement') { const c = K.tight(K.L(KIND[k], 'hint')); c.classList.add('en-kind-none'); return c; }
        const r = K.chk(KIND[k], k === kind, on => { if (on) pick(k); }, 'radio', 'en-kind');
        r.classList.add('en-kind');
        if (shut) { const i = r.querySelector('input'); i.disabled = true; i.setAttribute('aria-disabled', 'true'); }
        return r;
      };
      const rows = [[name('dynamic'), 'WHAT YOU SET', yes(), yes(), yes()], [name('static'), 'WHAT YOU SET, ONCE', K.L('NO', 'destructive'), stop(), yes()],
        [name('automated', busy), busy ? K.L('IT GIVES ' + ws(src.load_mw) + ' ALREADY', 'warning') : 'ALL ITS SOURCE HAS', busy ? '—' : 'FOLLOWS', busy ? '—' : stop(), busy ? '—' : yes()],
        [name('providerAgreement'), K.link('RENT IN THE MARKET', '#energy/market'), '—', 'BY TERM', yes()]];
      const ids = ['dynamic', 'static', busy ? null : 'automated', null];
      const t = K.table([['KIND', 22], ['POWER', 34], ['CHANGE IT', 15], ['STOP IT', 15], ['MOVE IT', 14]], rows, { on: ids.indexOf(kind), label: 'Kind' });
      [...t.querySelectorAll('tbody tr')].forEach((tr, i) => {
        const k = ids[i]; if (!k) return;
        tr.addEventListener('click', e => { if (!e.target.closest('a,button,input,label')) pick(k); });
      });
      return flush(K.sec('KIND', t));
    }
    const sourceCard = (g, src, mw, open) => K.sec('FROM', pickField(src ? sourceWords(g, src) : 'CHOOSE', 'Where the power comes from', open),
      ...(src ? [bar2(src.capacity_mw > 0 ? (src.load_mw / src.capacity_mw) * 100 : 0, src.capacity_mw > 0 ? ((mw || 0) / src.capacity_mw) * 100 : 0), K.kv('HAS', W(src.capacity_mw)), K.kv('GIVEN OUT', W(src.load_mw)), mw > 0 ? K.kv('THIS', W(mw, 'primary')) : null,
        K.kv(mw > 0 ? 'SPARE AFTER' : 'SPARE', W(Math.max(0, src.spare_mw - (mw || 0)), mw > src.spare_mw ? 'destructive' : 'primary')), src.signs_as && src.signs_as.id !== g.player_id ? kvw('SIGNS', signerWord(g, src.signs_as)) : null] : [K.empty('NOTHING CHOSEN')]));
    /* R4 #38: whose a station is, as ONE pair of rows, so the TO card and the ticket over it name the same owner and guild. */
    const whose = (g, s) => [['OWNER', ownerNode(s, g.player_id)], (s.entry_of || []).length ? ['ENTRY OF', guild(s.entry_of[0])] : guildsOn(s).length ? ['GUILD', guildCell(s)] : null].filter(Boolean);
    function stationCard(g, s, open, { none, label } = {}) {
      const body = !s ? [K.kv('FEEDS', 'NOBODY', 'warning'), K.kv('CONNECT', 'ANY TIME')]
        : [...whose(g, s).map(([k, v]) => kvw(k, v)), K.kv('ON IT', K.num(s.connections || 0) + (s.yours ? ' · ' + K.num(s.yours) + ' YOURS' : '')), K.kv('EACH GETS', W(s.share_mw)), s.dark > 0 ? K.kv('NO POWER', few(s.dark, 'PLAYER'), 'destructive') : null];
      return K.sec(label || 'TO', pickField(s ? K.up(stationWords(s)) : none || 'NO DESTINATION', 'Where the power goes', open), ...body);
    }
    function quick(amt, can, extra) {
      const at = f => Math.floor(can * f);
      return K.chips(...(extra || []), ...(can > 0 ? [['1/4', 0.25], ['1/2', 0.5], ['MAX', 1]].map(([w, f]) => K.chip(w, false, () => amt.set(at(f)))) : []));
    }

    /* New allocation. `want` is the station it opens on, `from` its source, `need` the share each player there must get
       (a member with no power sent you), `forWho` who that is. */
    function allocNew(ctx, { want, from, need, forWho, give }) {
      ctx.host.append(head('ALLOCATIONS', ROUTE.all, 'NEW ALLOCATION'));
      ctx.load(() => read(), g => {
        if (!g.sources.length) return [K.empty('NOTHING TO GIVE FROM')];
        const st = { src: g.sources.find(s => s.id === from) || g.sources.find(s => s.primary) || g.sources[0], to: want && g.by.has(want) ? want : '', kind: 'dynamic', mw: give || null, p: null, reach: null };
        /* Opened on an amount (what keeps a station on): from the first source that can spare it. */
        if (give && !from && !(st.src.spare_mw >= give)) st.src = g.sources.find(x => x.spare_mw >= give && x.id !== st.to) || st.src;
        const c1 = holder(), c2 = holder(), c3 = holder(), kinds = holder(), status = K.col(), effect = K.col(), go = K.btn('ALLOCATE', 'primary', submit);
        const args = () => ({ source: st.src.id, kind: st.kind, to: st.to, ...(st.kind === 'automated' ? {} : { power_mw: st.mw }) });
        const ready = () => st.kind === 'automated' || st.mw > 0;
        const run = follower(ctx, status, async () => (ready() ? S.gridPreview('allocate', args()) : null), p => {
          st.p = p && p.ok === true ? p : null;
          go.textContent = st.kind === 'automated' ? 'ALLOCATE ALL' : st.mw > 0 ? 'ALLOCATE ' + ws(st.mw) : 'ALLOCATE';
          K.disable(go, !st.p);
          const e = (p && p.effect) || {}, cols = [];
          if (e.source) cols.push([st.src.primary ? 'YOUR SPARE' : 'ITS SPARE', to2(e.source.spare_mw, e.source.spare_after_mw)]);
          if (e.station) {
            cols.push(['EACH THERE', to2(e.station.share_mw, e.station.share_after_mw, worse(e.station.share_mw, e.station.share_after_mw))]);
            const back = names(e.station.regaining), off = names(e.station.still_short);
            cols.push(back ? ['BACK ON', K.L(back, 'primary')] : off ? ['STILL NO POWER', K.L(off, 'destructive')] : ['NO POWER', K.L('NOBODY')]);
          } else if (p && !st.to) cols.push(['FEEDS', K.L('NOBODY YET', 'warning')]);
          if (e.grows) cols.push(['ADDS TO', K.link(e.grows.id, ROUTE.one(e.grows.id))]);
          if (p && (p.steps || []).length) cols.push(['SIGNS', K.L(signsWords(g, p))]);
          effect.replaceChildren(...(cols.length ? [K.sec('AFTER', K.grid(cols.length, ...cols.map(([k, v]) => K.col(K.L(k, 'hint'), v))))] : []));
          return p ? problems(p) : null;
        });
        const paintFrom = () => K.put(c1, sourceCard(g, st.src, st.kind === 'automated' ? st.src.spare_mw : st.mw, a => pickSource(g, a, st.src.id, id => { st.src = g.sources.find(s => s.id === id); if (st.src.load_mw > 0 && st.kind === 'automated') st.kind = 'dynamic'; all(); })));
        const paintTo = () => K.put(c3, stationCard(g, st.to ? g.by.get(st.to) || { id: st.to } : null, a => pickStation(g, a, st.to, id => {
          if (id === 'new') return Shell.go('#energy/stations/new/from/' + st.src.id);
          st.to = id; st.reach = null; paintTo(); paintPower(); reach(false); run(true);
        }, { none: 'Connect it later', build: true, skip: [st.src.id] })));
        const paintKinds = () => K.put(kinds, kindTable(st.src, st.kind, k => { if (k === st.kind) return; st.kind = k; all(); }));
        let figures = null;
        function paintPower() {
          if (st.kind === 'automated') { figures = null; return K.put(c2, K.sec('POWER', K.D('ALL IT HAS', 'primary'), K.kv('NOW', W(st.src.capacity_mw, 'primary')), K.kv('FOLLOWS', K.nm(K.up(sourceName(g, st.src) || st.src.id))), K.kv('LEFT FOR OTHERS', 'NONE', 'warning'))); }
          const amt = amount('Power', st.mw || 0, v => { st.mw = v; paintFrom(); told(); run(); }), can = st.src.spare_mw || 0, s = st.to ? g.by.get(st.to) : null, name = forWho ? person(forWho, '') || forWho : '';
          figures = K.kv('OF IT', '—');
          const told = () => { const n = K.kv('OF IT', st.mw > 0 && can > 0 ? (st.mw > can ? 'MORE THAN IT HAS' : st.mw / can < 0.01 ? 'UNDER 1%' : Math.round((st.mw / can) * 100) + '%') : '—', st.mw > can ? 'destructive' : null); figures.replaceWith(n); figures = n; };
          const r = st.reach;
          K.put(c2, K.sec('POWER', amt, quick(amt, can, r && r.mw > 0 ? [K.chip('TO REACH ' + ws(r.need), false, () => amt.set(r.mw))] : []), K.kv('CAN SPARE', W(can)), figures,
            r && forWho ? kvw('FOR', who(forWho, null)) : null, r ? K.kv('NEEDED EACH', W(r.need, 'warning')) : null, r && s ? K.kv('EACH NOW', W(s.share_mw)) : null));
          told();
        }
        /* What lifts every share on the station to what its short player needs: the backend's own arithmetic. */
        async function reach(fill) {
          const s = st.to ? g.by.get(st.to) : null;
          if (!s) return;
          const asked = st.to === want && need ? (need <= Number(s.share_mw) ? Number(s.share_mw) + need : need) : null, must = s.dark > 0 && known(s.dark_need_mw) ? Number(s.dark_need_mw) : asked;
          if (!must) return;
          try {
            const est = await S.contributionEstimate(s.id, 0, String(Math.round(must)));
            if (!ctx.alive() || st.to !== s.id) return;
            st.reach = { need: must, mw: est && known(est.additional_mw) ? Math.ceil(Number(est.additional_mw) / 1000) * 1000 : 0 };
            if (fill && !st.mw && st.reach.mw > 0) {
              st.mw = st.reach.mw;
              /* Opened for a short player with no source named: the first of yours that can cover it. */
              if (!from && !(st.src.spare_mw >= st.mw)) st.src = g.sources.find(x => x.spare_mw >= st.mw && x.id !== s.id) || st.src;
            }
            paintFrom(); paintPower(); paintKinds(); run(true);
          } catch (e) { /* the form stands without the figure */ }
        }
        function all() { paintFrom(); paintPower(); paintTo(); paintKinds(); run(true); }
        function submit() {
          const p = st.p, s = st.to ? g.by.get(st.to) || { id: st.to } : null;
          if (!p) return;
          const e = p.effect || {};
          signIt(ctx, g, { act: 'allocate', args: args(), p, title: 'New allocation', verb: go.textContent, done: 'ALLOCATED',
            rows: [['FROM', sourceWords(g, st.src)], ['POWER', st.kind === 'automated' ? 'ALL IT HAS' : W(st.mw, 'primary')], e.grows ? null : ['KIND', KIND[st.kind]], ['TO', s ? stationNode(s, 'primary') : 'NO DESTINATION', s ? null : 'warning'], ...(s ? whose(g, s) : []), ...effectRows(g, p)],
            after: () => Shell.go(ROUTE.all) });
        }
        all(); reach(true);
        return [two(K.grid(G3, c1, c2, c3)), kinds, effect, status, K.row(K.sp(), K.btn('CANCEL', 'secondary', ROUTE.all), go)];
      }, 'READING SOURCES');
    }

    /* ── Acts on an object's page: a ticket over the page, never another screen ──────────────────────────── */
    /* A ticket with fields, read again by the backend as they change. What signs is the last preview, against its key.
       o: {title, verb, tone, w, rows, fields(run) → rows, act, args() → args | null, extra(preview) → rows, done, after} */
    function gridTicket(ctx, g, o) {
      const effect = K.col(), status = K.col();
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
          K.put(status, ...(r ? problems(r) : []));
        }, now ? 0 : 220);
      }
      const fields = o.fields ? o.fields(run) : [];
      run(true);
      return Shell.ticket({ title: o.title, verb: o.verb, tone: o.tone, w: o.w || 360,
        rows: [...(o.rows || []), ...fields, ['AFTER', effect], ['', status], o.undone ? undone : null].filter(Boolean),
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

    /* ── An allocation: its ONE page ───────────────────────────────────────── */
    function allocationPage(ctx, id) {
      const obj = ctx.obj;
      ctx.load(() => read([soft(S.energy()), soft(S.accountContext())]), g => {
        const e = g.rest[0] && !g.rest[0].unread ? g.rest[0] : {}, acct = g.rest[1] && !g.rest[1].unread ? g.rest[1] : {};
        const a = g.allocations.find(x => x.id === id), art = K.ibox('transfers', 'accent-secondary', 56);
        obj.name(id);
        if (!a) return [K.objHead({ art, name: id, kind: 'ALLOCATION', line: [K.L('NOT ONE YOU RUN', 'hint')] }), foot(chainRecord(id))];
        const src = g.sources.find(s => s.id === a.source), s = a.destination ? g.by.get(a.destination) || { id: a.destination } : null, rented = a.kind === 'providerAgreement';
        const rental = rented ? ((e.rentals || []).find(r => r.allocation_id === id) || { id: '11-' + id.split('-')[1] }).id : null;
        const srcWords = src ? sourceWords(g, src) : K.up(person(a.source, a.source_name) || a.source_name || a.source);
        const stName = x => K.link(K.up(stationTitle(x) || x.id), () => obj.open(x.id));
        const hd = K.objHead({ art, name: id, kind: 'ALLOCATION', line: [K.L(kindWord(a.kind), 'hint'), K.L('·', 'hint'), src && src.primary ? K.L('YOU', 'accent') : K.nm(srcWords, 'accent'), K.L('→', 'hint'), s ? stName(s) : K.L('NOT CONNECTED', 'warning'), s && stationTitle(s) ? K.L(s.id, 'hint') : null],
          right: K.col(K.L('GIVES', 'hint'), K.D(known(a.power_mw) ? ws(a.power_mw) : '—')), doors: [door(a.id, a.controller)] });
        const up = src ? (Number(src.spare_mw) || 0) + (Number(a.power_mw) || 0) : null;
        const power = K.sec('POWER', K.kv('NOW', W(a.power_mw)), a.can_power && up != null ? K.kv('UP TO', W(up)) : K.kv('CHANGE IT', rented ? 'ON ITS RENTAL' : 'NO'), K.kv('KIND', kindWord(a.kind)),
          a.kind === 'automated' ? kvw('FOLLOWS', K.nm(srcWords)) : null, rented ? kvw('RENTAL', K.link(rental, () => obj.open(rental))) : null);
        const lands = K.sec('LANDS ON · HELD BY', s ? kvw('STATION', stName(s)) : K.kv('STATION', 'NOBODY', 'warning'), s ? K.kv('ON IT', K.num(s.connections || 0)) : null, s ? K.kv('EACH THERE', W(s.share_mw)) : null,
          kvw('SOURCE', src && src.primary ? K.L('YOU') : isId(a.source, 4) ? stName(g.by.get(a.source) || { id: a.source }) : who(a.source, a.source_name)),
          kvw('CONTROLLED BY', a.controller === g.player_id ? K.L('YOU') : isId(a.controller, 0) ? guild({ id: a.controller, name: a.controller_name }) : who(a.controller, a.controller_name)),
          K.kv('MAY MOVE IT', a.can_move ? 'YOU' : 'NOT YOU'), a.yours && a.falls ? K.kv('FALLS', nth(a.falls) + ' OF ' + a.of) : null);
        const line = g.allocations.filter(x => x.source === a.source && x.yours).sort((x, y) => x.falls - y.falls);
        const short = a.yours && line.length > 1 ? flush(K.sec('IF ' + (src && src.primary ? 'YOU RUN' : 'IT RUNS') + ' SHORT', K.table([['FALLS', 16], ['ID', 18], ['FEEDS', 44], ['POWER', 22]],
          line.map(x => [nth(x.falls), x.id === id ? K.L(x.id, 'primary') : K.link(x.id, () => obj.open(x.id)), feeds(g, x), W(x.power_mw)]), { on: line.findIndex(x => x.id === id), label: 'The order they fall in' }))) : null;
        const T = {
          'set-power': () => setPowerTicket(ctx, g, a, up),
          move: () => moveTicket(ctx, g, a),
          disconnect: () => ask(ctx, g, 'disconnect', { allocation: a.id }, p => ({ title: 'DISCONNECT ' + a.id, verb: 'DISCONNECT', tone: 'destructive', done: 'DISCONNECTED',
            rows: [['FROM', stationNode(s)], ['ITS POWER', W(a.power_mw)], ...effectRows(g, p), ['STILL TAKEN FROM', src ? sourceWords(g, src) : a.source, 'warning'], ['FEEDS', 'NOBODY UNTIL CONNECTED', 'warning']] })),
          'hand-over': () => handOverTicket(ctx, g, a, acct, s),
          stop: () => ask(ctx, g, 'stop', { allocation: a.id }, p => ({ title: 'STOP ' + a.id, verb: 'STOP IT', tone: 'destructive', done: 'STOPPED',
            rows: [['ENDS', a.id + ' · ' + ws(a.power_mw || 0)], s ? ['FED', stationNode(s)] : null, ...effectRows(g, p), undone], after: () => obj.back() })),
        };
        const acts = K.objActs([
          a.can_power ? { label: 'SET POWER', act: T['set-power'] } : null,
          a.can_move ? { label: a.destination ? 'MOVE' : 'CONNECT', act: T.move } : null,
          a.can_move && a.destination ? { label: 'DISCONNECT', act: T.disconnect } : null,
          a.can_move && !rented ? { label: 'HAND OVER', act: T['hand-over'] } : null,
          a.can_stop ? { label: 'STOP IT', act: T.stop, tone: 'destructive' } : null]);
        const auto = Object.keys(T).find(w => obj.take(w));
        if (auto) setTimeout(() => { if (ctx.alive()) T[auto](); }, 0);
        const chart = history('POWER · 14 D', id, { span: '14 D', windowS: 14 * 86400, points: 56, label: 'Power of ' + id + ' over 14 days' });
        return [hd, two(K.grid(G2, K.stack(power, short), K.stack(lands, chart))), foot(acts, chainRecord(id))];
      }, 'READING ' + id);
    }
    function setPowerTicket(ctx, g, a, up) {
      let mw = Number(a.power_mw) || 0;
      return gridTicket(ctx, g, { title: 'SET POWER · ' + a.id, verb: 'SET POWER', act: 'set_power', done: 'POWER SET',
        args: () => (mw > 0 && mw !== a.power_mw ? { allocation: a.id, power_mw: mw } : null),
        rows: [['NOW', W(a.power_mw)], up != null ? ['UP TO', W(up)] : null, ['KIND', kindWord(a.kind) + ' · MAY CHANGE']],
        fields: run => { const amt = amount('Power', a.power_mw, v => { mw = v || 0; run(); }); return [['POWER', K.col(amt, up != null ? quick(amt, up) : null)]]; } });
    }
    function moveTicket(ctx, g, a) {
      let to = '';
      const from = a.destination ? g.by.get(a.destination) || { id: a.destination } : null;
      return gridTicket(ctx, g, { title: (from ? 'MOVE ' : 'CONNECT ') + a.id, verb: from ? 'MOVE IT' : 'CONNECT', act: 'connect', done: 'CONNECTED',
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

    /* ── A station: its ONE page (OVERVIEW · PLAYERS · ACCESS · SELLS) ─────────────────────── */
    const STATION_TABS = ['OVERVIEW', 'PLAYERS', 'ACCESS', 'SELLS'];
    /* more: {sells(ctx, station, g, energy, me, may) → nodes, room(ctx, id)} from the room. */
    function stationPage(ctx, id, tab, more) {
      const obj = ctx.obj;
      ctx.load(async () => {
        const [d, e, acct, g] = await Promise.all([S.gridStation(id), soft(S.energy()), soft(S.accountContext()), soft(read())]);
        return { d, e: e && !e.unread ? e : {}, acct: acct && !acct.unread ? acct : {}, g: g && !g.unread ? g : null };
      }, ({ d, e, acct, g }) => {
        const s = d.station, may = d.may || {}, entry = s.entry_of || [];
        const G = g || { player_id: acct.player_id || null, by: new Map(), sources: [], allocations: [], stations: [s] };
        if (!G.by.has(id)) G.by.set(id, s);
        const me = G.player_id || acct.player_id, here = !!(e.substation && e.substation.id === id), title = stationTitle(s) || id;
        obj.name(title);
        const auto = ['cap', 'close', 'name', 'entry', 'feed', 'connect', 'join'].find(w => obj.take(w));
        const view = ['players', 'access', 'sells', 'room', 'fit'].includes(tab) ? tab : 'overview';
        const ownerWord = s.owner === me ? 'YOU' : K.up(ownerName(s) || s.owner || 'ITS OWNER');
        const hd = K.objHead({ art: K.ibox('transfers', 'accent-secondary', 56), name: title, kind: 'SUBSTATION',
          line: [K.L(id, 'hint'), s.owner ? [K.L('· OWNER', 'hint'), s.owner === me ? K.L('YOU') : ownerNode(s, me)] : null,
            entry.length ? [K.L('· ENTRY OF', 'hint'), guild(entry[0])] : guildsOn(s)[0] ? [K.L('·', 'hint'), guild(guildsOn(s)[0]), s.guild_count > 1 ? K.L('+' + (s.guild_count - 1), 'hint') : null] : null,
            s.closing ? K.B(d.closing && known(d.closing.left) ? 'CLOSING · ' + K.num(d.closing.left) + ' LEFT' : 'CLOSING', 'destructive') : s.ours ? K.B('YOURS', 'solid') : null, here ? K.B('JOINED') : null],
          right: K.col(K.L('EACH GETS', 'hint'), K.D(known(s.share_mw) ? ws(s.share_mw) : '—')), doors: [door(id, s.owner)] });
        const T = {
          feed: () => feedTicket(ctx, G, s),
          cap: () => capTicket(ctx, G, s),
          name: () => identityTicket(ctx, G, s),
          entry: () => entryTicket(ctx, G, s, acct),
          close: () => closeTicket(ctx, G, s),
          connect: () => connectTicket(ctx, G, s),
          join: () => chainAct(ctx, () => S.stationConnectPreview(id), { rows: [['TO', K.up(title)], ['EACH THERE', W(s.share_mw)]], done: 'CONNECTED' }),
        };
        const closing = !!s.closing, gid = isId(acct.guild_id, 0) ? acct.guild_id : null, isEntry = gid && entry.some(x => x.id === gid);
        const canGive = !g || G.sources.some(x => x.spare_mw > 0 && x.id !== id);
        const shutAll = list => list.filter(Boolean).map(x => (closing ? { ...x, shut: 'CLOSING' } : x));
        const rest = sec => { if (sec && !closing && (!may.cap || !may.close)) sec.querySelector('.sx-objacts').append(K.sp(), K.L('THE REST · ' + ownerWord, 'hint')); return sec; };

        function overview() {
          const sum = l => l.reduce((n, x) => n + (Number(x.power_mw) || 0), 0);
          const end = x => (isId(x.object, 4) ? K.link(K.up(stationTitle(G.by.get(x.object) || { id: x.object }) || x.object), () => obj.open(x.object)) : !x.object ? K.L('NOBODY', 'warning')
            : x.object === me ? K.L('YOU', 'primary') : isId(x.object, 0) ? guild({ id: x.object, name: x.name }) : who(x.object, x.name, 'accent'));
          const edge = (way, x) => [K.L(way, way === 'OUT' ? 'hint' : null), end(x), known(x.power_mw) ? W(x.power_mw) : '—', kindWord(x.kind), K.link(x.id, () => obj.open(x.id), x.yours ? 'accent' : 'hint')];
          const rows = [...d.fed_by.map(x => edge('IN', x)), ...d.gives.map(x => edge('OUT', x))];
          const flow_ = flush(K.sec('POWER · IN ' + ws(sum(d.fed_by)) + ' · OUT ' + ws(sum(d.gives)), rows.length ? pages(rows, 6, part => K.table([['WAY', 10], ['FROM · TO', 36], ['POWER', 18], ['KIND', 20], ['ID', 16]], part, { label: 'What feeds it and what it gives on' })) : K.empty('NOTHING FEEDS IT')));
          const on = s.guilds || [];
          const gs = on.length ? flush(K.sec('GUILDS ON IT · ' + K.num(s.guild_count || on.length), pages(on, 5, part => K.table([['GUILD', 40], ['IS', 22], ['ON IT', 18], ['NO POWER', 20]],
            part.map(x => [x.id ? guild(x) : K.L('NO GUILD', 'hint'), entry.some(y => y.id === x.id) ? K.B('ENTRY', 'solid') : s.owner === x.id ? 'OWNER' : 'MEMBERS', K.num(x.members), x.dark ? K.L(K.num(x.dark), 'destructive') : '0']), { label: 'Guilds on it' })))) : null;
          const p = loadPct(s), fits = roomFor(s), cap = Number(s.connection_max_mw) > 0 ? ws(s.connection_max_mw) : 'NONE';
          const readings = K.sec('ITS POWER', K.kv('USABLE · 90%', W(s.usable_total_mw)), K.kv('GIVEN ON', W(s.load_mw)), K.kv('PLAYERS DRAW', known(s.drawn_mw) ? W(s.drawn_mw) : '—'), p == null ? null : K.bar(p, p > 90 ? 'text-warning' : null),
            K.kv('CAP EACH', cap), K.kv('ON IT', K.num(s.connections || 0)), fits == null ? null : kvw('ROOM FOR', K.link(fits ? K.num(fits) + ' MORE' : 'NOBODY MORE', () => obj.setTab('room'), fits ? 'accent' : 'warning')),
            entry.length ? K.kv('NEW MEMBERS', 'LAND HERE') : null, s.yours ? K.kv('YOURS ON IT', K.num(s.yours)) : null, s.dark ? K.kv('NO POWER', K.num(s.dark), 'destructive') : null);
          const acts = rest(K.objActs(shutAll([{ label: 'ADD POWER', act: T.feed, shut: canGive ? null : 'NOTHING TO GIVE FROM' }, may.cap ? { label: 'SET CAP', act: T.cap } : null, may.cap ? { label: 'NAME · PICTURE', act: T.name } : null,
            gid && !isEntry ? { label: 'MAKE GUILD ENTRY', act: T.entry } : null, may.close ? { label: 'CLOSE', act: T.close, tone: 'destructive' } : null])));
          /* R3: a closing station's progress, in the chain's order (players, then what it gives, then what feeds it). */
          const cl = d.closing, toWord = cl && cl.to ? K.up(stationTitle(G.by.get(cl.to) || { id: cl.to }) || cl.to) : null;
          const STEP = { players: 'PLAYERS MOVE' + (toWord ? '' : ' OFF'), gives: 'WHAT IT GIVES ENDS', fed: 'WHAT FEEDS IT ENDS' }, STATE = { now: ['NOW', 'warning'], waiting: ['WAITING', 'default'], done: ['DONE', 'solid'] };
          const moving = cl ? bad(flush(K.sec('MOVING OFF' + (toWord ? ' · TO ' + toWord : ''), K.table([['STEP', 44], ['LEFT', 20], ['STATE', 36]],
            (cl.steps || []).map(x => [STEP[x.step] || K.up(x.step), K.num(x.left), K.B(...(STATE[x.state] || ['—', 'default']))]), { label: 'What is left of ' + id }),
            K.row(K.L(K.num(cl.left) + ' LEFT', cl.left ? 'warning' : 'hint'), K.sp(), K.L(K.num(cl.per_block) + ' A BLOCK · AT LEAST ' + K.num(cl.blocks_at_least) + (cl.blocks_at_least === 1 ? ' BLOCK' : ' BLOCKS'), 'hint'))))) : null;
          const draw = history('DRAW · 24 H', id, { span: '24 H', windowS: 86400, points: 48, color: p != null && p > 90 ? 'text-warning' : null, label: 'Draw on ' + title + ' over 24 hours' });
          return [two(K.grid('minmax(0, 1fr) 200px', K.stack(moving, flow_, gs), K.stack(draw, readings))), foot(acts, chainRecord(id))];
        }

        function players() {
          let viewP = s.dark > 0 ? 'dark' : 'all', find = '', page = 0, seq = 0;
          const chips = K.el('div'), list = holder(), q = K.entry('Find a player', 'FIND', '', v => { find = v.trim(); page = 0; clearTimeout(q.t); q.t = setTimeout(turn, 250); });
          const bar = () => chips.replaceChildren(K.chips(...[['all', 'ALL ' + K.num(known(s.players_read) ? s.players_read : s.connections || 0)], s.dark ? ['dark', 'NO POWER ' + K.num(s.dark)] : null, s.yours ? ['yours', 'YOURS ' + K.num(s.yours)] : null]
            .filter(Boolean).map(([v, w]) => K.chip(w, v === viewP, () => { viewP = v; page = 0; bar(); turn(); }))));
          const off = x => (!(may.players || x.yours) || x.id === me ? '—' : K.name(K.link('DISCONNECT', () => chainAct(ctx, () => S.stationDisconnectPreview(x.id), {
            rows: [['PLAYER', K.up((Shell.named(x.name, x.id, x.yours) || x.id) + ' ' + x.id)], ['FROM', K.up(title + ' ' + id)], ['THEY DRAW', W(x.draw_mw)], ['THEIR OWN POWER', W(x.own_mw)]], done: 'DISCONNECTED' }), 'destructive'), 'Disconnect ' + (x.name || x.id)));
          /* R4 #40: your own guild's players carry its name in teal, as the DISCONNECT you may press on them sets them apart. */
          function draw(pl) {
            if (!pl) return K.put(list, K.empty('NOT READ YET'));
            const from = pl.page * pl.per;
            K.put(list, pl.rows.length ? K.table([['PLAYER', 32], ['GUILD', 24], ['DRAWS', 13], ['GETS', 13], ['STATE', 18]], pl.rows.map(x => [who(x.id, x.name, 'accent', x.yours), x.yours ? K.L('YOURS', 'hint') : x.guild ? guild(x.guild, gid && x.guild.id === gid ? 'primary' : null) : K.L('NO GUILD', 'hint'), W(x.draw_mw), W(x.takes_mw, 'primary'),
              K.tight(x.needs_mw != null ? K.B('OFF', 'destructive') : K.B('ONLINE'), off(x))]), { label: 'Players on ' + id }) : K.empty(find ? 'NO MATCH' : 'NOBODY ON IT'),
              K.row(pl.total ? K.L(K.num(from + 1) + '–' + K.num(from + pl.rows.length) + ' OF ' + K.num(pl.total), 'hint') : null, K.L('WHO MAY CONNECT', 'hint'), K.link('ACCESS', () => obj.setTab('ACCESS')), K.sp(),
                pl.page > 0 ? K.link('PREVIOUS', () => { page = pl.page - 1; turn(); }) : null, from + pl.rows.length < pl.total ? K.link('NEXT', () => { page = pl.page + 1; turn(); }) : null));
          }
          async function turn() {
            const mine = ++seq;
            list.setAttribute('aria-busy', 'true');
            try { const r = await S.gridStation(id, viewP, find, page); if (mine === seq && ctx.alive()) draw(r.players); } catch (err) { if (mine === seq && ctx.alive()) K.put(list, K.failed(err)); }
            list.removeAttribute('aria-busy');
          }
          bar(); if (viewP === 'all') draw(d.players); else { K.put(list, K.loading('READING')); turn(); }
          const box = flush(K.sec('ON IT · ' + K.num(s.connections || 0), K.row(chips, K.sp(), q), list));
          if (s.dark > 0) bad(box);
          const acts = K.objActs(shutAll([may.players ? { label: 'CONNECT PLAYERS', act: T.connect } : null, !here ? { label: 'CONNECT YOU', act: T.join } : null, may.cap ? { label: 'SET CAP', act: T.cap } : null]));
          return [box, acts ? foot(acts) : null];
        }
        function access() {
          const slot = K.col(); slot.classList.add('sx-gap'); slot.style.alignSelf = 'stretch';
          if (window.ConsoleAccess && window.ConsoleAccess.station) window.ConsoleAccess.station(Object.assign({}, ctx, { host: slot, load: ctx.loadInto ? ctx.loadInto(slot) : ctx.load }), id);
          else slot.append(K.empty('ACCESS COULD NOT BE READ'));
          return slot;
        }
        function room() {
          const slot = K.col(); slot.classList.add('sx-gap'); slot.style.alignSelf = 'stretch';
          if (more && more.room) more.room(Object.assign({}, ctx, { host: slot, load: ctx.loadInto ? ctx.loadInto(slot) : ctx.load }), id);
          return slot;
        }
        const body = view === 'players' ? players() : view === 'access' ? access() : view === 'sells' ? (more && more.sells ? more.sells(ctx, s, G, e, me, may) : null) : view === 'room' || view === 'fit' ? room() : overview();
        if (auto && T[auto]) setTimeout(() => { if (ctx.alive()) T[auto](); }, 0);
        return [hd, obj.tabs(STATION_TABS, null, view === 'room' || view === 'fit' ? 'OVERVIEW' : undefined), body];
      }, 'READING ' + id);
    }
    /* ADD POWER: from a source of yours to this station, made and connected (AllocationCreate, SubstationAllocationConnect). */
    function feedTicket(ctx, g, s) {
      const title = 'ADD POWER · ' + K.up(stationTitle(s) || s.id), from = g.sources.filter(x => x.spare_mw > 0 && x.id !== s.id);
      if (!from.length) return Shell.ticket({ title, rows: [], refused: 'Nothing of yours can spare power.' });
      let src = from.find(x => x.primary) || from[0], mw = 0;
      const sel = K.el('select', 'sui-text-label en-pick');
      sel.setAttribute('aria-label', 'Give from');
      for (const x of from) { const o = K.el('option', null, sourceWords(g, x) + ' · SPARE ' + ws(x.spare_mw)); o.value = x.id; sel.append(o); }
      sel.value = src.id;
      return gridTicket(ctx, g, { title, verb: 'ADD POWER', act: 'allocate', done: 'POWER ADDED',
        args: () => (mw > 0 ? { source: src.id, kind: 'dynamic', to: s.id, power_mw: mw } : null),
        rows: [['TO', stationNode(s, 'primary')], ['KIND', 'DYNAMIC']],
        fields: run => {
          const amt = amount('Power', 0, v => { mw = v || 0; run(); });
          sel.addEventListener('change', () => { src = from.find(x => x.id === sel.value) || src; run(true); });
          /* Opened on a station with players off: the figure that brings them back is one press, the backend's own arithmetic. */
          const back = s.dark > 0 && known(s.dark_need_mw) ? K.chip('FOR WHO IS OFF', false, async () => { try { const r = await S.contributionEstimate(s.id, 0, String(Math.round(Number(s.dark_need_mw)))); if (r && known(r.additional_mw)) amt.set(Math.ceil(Number(r.additional_mw) / 1000) * 1000); } catch (e) { /* the field stands */ } }) : null;
          return [['FROM', sel], ['POWER', K.col(amt, K.chips(...[back].filter(Boolean), ...quick(amt, src.spare_mw).childNodes))]];
        } });
    }
    /* SET CAP: what each player keeps, who loses power by name; a cap adds no room (SubstationUpdateConnectionCapacityMaximum). */
    function capTicket(ctx, g, s) {
      let mw = Number(s.connection_max_mw) || 0, p = null, turn = 0, said = null;
      const effect = K.col(), status = K.col();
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
      const amt = amount('Cap for each player', mw, v => { mw = v || 0; run(); });
      run();
      return Shell.ticket({ title: 'CAP EACH ON ' + K.up(stationTitle(s) || s.id), verb: 'SET CAP', w: 360,
        rows: [['NOW', Number(s.connection_max_mw) > 0 ? W(s.connection_max_mw) : 'NO CAP'], ['NEW CAP', K.col(amt, K.chips(K.chip('NO CAP', false, () => amt.set(0)), K.chip('AS NOW', false, () => amt.set(Number(s.share_mw) || 0))))], ['AFTER', effect], ['', status]],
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
          const money = (amt, denom, t) => (!known(amt) ? K.L('—') : denom === 'ualpha' || !denom ? K.alpha(Number(amt) / 1e6, t, { exact: true })
            : K.L(K.num(Number(amt) / (/^u/.test(denom) ? 1e6 : 1)) + ' ' + (/^uguild\.(0-\d{1,9})$/.test(denom) ? 'TOKEN ' + denom.slice(7) : K.up(denom)), t));
          const sum = (k, t) => (totals.length ? K.tight(...totals.map(x => money(x[k], x.denom, t))) : K.L('0'));
          const plain = sold.length - rentals.length;
          return [['PLAYERS GO TO', to ? stationNode(g.by.get(to) || { id: to }) : 'NO STATION', to ? null : 'warning'], ['PLAYERS MOVED', K.num(e.players || 0)], e.movers_short_count ? ['NOT ENOUGH FOR', few(e.movers_short_count, 'PLAYER'), 'destructive'] : null,
            fed.length ? ['FEEDS IT · ENDS', fed.map(y => y.id + ' · ' + (known(y.power_mw) ? ws(y.power_mw) : '—') + ' BACK TO ' + (y.source === g.player_id ? 'YOU' : K.up(y.source_name || y.source || '—'))).join(', ')] : null,
            rented.length ? ['RENTED IN · DETACHED, STILL BILLED', rented.map(y => y.id).join(', '), 'warning'] : null,
            plain > 0 ? ['SOLD FROM IT · ENDED', few(plain, 'ALLOCATION'), 'warning'] : null,
            ...rentals.map(x => [K.up(x.owner_name || x.owner || '—') + ' · ' + x.agreement_id, x.unread ? K.L('NOT READ', 'warning')
              : K.tight(W(x.capacity_mw), K.L('· ENDS · PENALTY', 'hint'), money(x.penalty, x.denom, 'destructive'), K.L('· UNUSED BACK', 'hint'), money(x.unused_back, x.denom)), 'warning']),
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
      return gridTicket(ctx, g, { title, verb: 'CONNECT', act: 'move_players', done: 'CONNECTED', w: 400,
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

    /* ── Stations ────────────────────────────────────────────────────────── */
    const needRoute = s => ROUTE.into(s.id) + (s.dark > 0 && known(s.dark_need_mw) ? '?need=' + Math.ceil(Number(s.dark_need_mw) / 1000) : '');
    function stations(ctx) {
      ctx.load(() => read([soft(S.energy()), soft(S.accountContext())]), g => {
        const e = g.rest[0] && !g.rest[0].unread ? g.rest[0] : {}, acct = g.rest[1] && !g.rest[1].unread ? g.rest[1] : {}, here = e.substation && e.substation.id;
        const rows = g.stations, run = rows.filter(s => s.ours), fed = rows.filter(s => g.allocations.some(a => a.yours && a.destination === s.id)), entry = rows.filter(s => (s.entry_of || []).length);
        const mine = s => s.ours || s.id === here || s.yours > 0 || (s.entry_of || []).some(x => x.id === acct.guild_id), short = rows.filter(s => mine(s) && s.dark > 0).sort((a, b) => b.dark - a.dark);
        const sum = (l, k) => l.reduce((n, s) => n + (Number(s[k]) || 0), 0), joined = here ? g.by.get(here) : null;
        let scope = 'all', find = '';
        const list = holder(), chips = K.el('div');
        const SETS = { run, fed, entry, all: rows };
        function paint() {
          chips.replaceChildren(K.chips(...[['run', 'YOU RUN ' + run.length], ['fed', 'YOU FEED ' + fed.length], ['entry', 'ENTRY ' + entry.length], ['all', 'ALL ' + rows.length]].filter(([id]) => id === 'all' || SETS[id].length).map(([id, w]) => K.chip(w, id === scope, () => { scope = id; paint(); }))));
          const show = sorted(g, SETS[scope]).sort((a, b) => (b.id === here) - (a.id === here)).filter(s => !find || [stationWords(s), s.owner, ownerName(s), ...(s.entry_of || []).map(x => x.name + ' ' + x.id), ...(s.guilds || []).map(x => x.name + ' ' + x.id)].join(' ').toLowerCase().includes(find));
          K.put(list, show.length ? pages(show, 12, part => K.table([['SUBSTATION', 25], ['OWNER', 14], ['GUILD', 24], ['LOAD', 8], ['EACH', 12], ['ON IT', 8], ['STATE', 9]], part.map(s => [stationNode(s, s.id === here ? 'primary' : null, ROUTE.station(s.id)), ownerNode(s, g.player_id), guildCell(s), pctNode(loadPct(s)), known(s.share_mw) ? W(s.share_mw) : '—', known(s.connections) ? K.num(s.connections) : '—',
            s.id === here && !s.dark && !s.closing ? K.B('YOU', 'solid') : stationState(s)]), { label: 'Substations', doors: (r, i) => door(part[i].id, part[i].owner) })) : K.empty('NO MATCH'));
          list.classList.add('en-stations');
        }
        const q = K.entry('Find a substation by name, owner or guild', 'FIND', '', v => { find = v.trim().toLowerCase(); paint(); });
        paint();
        const fix = short.length ? bad(K.sec('NO POWER', ...short.slice(0, 4).map(s => K.row(stationNode(s, null, ROUTE.station(s.id)), K.L(Number(s.capacity_mw) ? 'NEEDS ' + ws(s.dark_need_mw) + ' EACH, GETS ' + ws(s.share_mw) : 'NOTHING FEEDS IT', 'hint'), K.L(K.num(s.dark) + ' OFF', 'destructive'), K.sp(), K.link('ADD POWER', needRoute(s)))), short.length > 4 ? K.L(few(short.length - 4, 'MORE STATION'), 'hint') : null)) : null;
        const off = sum(short, 'dark');
        return [K.grid(G4, K.stat('YOU RUN', String(run.length), 'OF ' + rows.length), K.stat('ON THEM', K.num(sum(run, 'connections')), 'PLAYERS'), K.stat('NO POWER', K.num(off), off ? few(short.length, 'STATION') : 'ON YOURS', off ? 'destructive' : null),
          K.stat('YOUR SHARE', known(e.shared_mw) ? K.watts(e.shared_mw) : '—', here ? 'FROM ' + K.up(stationTitle(joined) || here) : 'NOT CONNECTED', here ? null : 'warning')),
        fix, K.row(chips, K.sp(), q, K.btn('NEW', 'primary', '#energy/stations/new')), list, K.tight(K.link('GUILD GRID', '#energy/stations/guild'))];
      }, 'READING SUBSTATIONS');
    }

    /* A new station, built on power that is set aside for it. */
    function stationNew(ctx, { from, on }) {
      ctx.host.append(head('STATIONS', ROUTE.stations, 'NEW SUBSTATION'));
      ctx.load(() => read(), g => {
        const idle = g.allocations.filter(a => a.can_move && a.kind !== 'providerAgreement' && (!a.destination || a.id === on));
        if (!g.sources.length && !idle.length) return [K.empty('NO POWER TO BUILD ON')];
        const first = g.sources.find(s => s.id === from) || g.sources.find(s => s.primary) || g.sources[0];
        const st = { alloc: on && idle.some(a => a.id === on) ? on : '', src: first, mw: null, name: '', owner: null, p: null };
        const guilds = g.sources.filter(s => s.kind === 'guild');
        const signer = () => { if (!st.alloc) return st.src; const a = g.allocations.find(x => x.id === st.alloc); return g.sources.find(s => s.id === a.controller) || g.sources.find(s => s.id === a.source); };
        const own = () => { const s = signer(), me = s && s.signs_as ? s.signs_as : { id: g.player_id }, out = guilds.filter(x => x.signs_as.id === me.id).map(x => [x.id, K.up(x.name || x.id)]); out.push([me.id, me.id === g.player_id ? 'YOU' : K.up(me.label || me.id)]); return out; };
        const c1 = holder(), c2 = holder(), c3 = holder(), status = K.col(), go = K.btn('BUILD IT', 'primary', submit, true);
        const args = () => ({ owner: st.owner, name: st.name, ...(st.alloc ? { allocation: st.alloc } : { source: st.src.id, kind: 'dynamic', power_mw: st.mw }) });
        const run = follower(ctx, status, async () => (st.owner && (st.alloc || st.mw > 0) ? S.gridPreview('build_station', args()) : null), p => {
          st.p = p && p.ok === true ? p : null; K.disable(go, !st.p);
          const b = p && p.effect && p.effect.built;
          K.put(c3, K.sec('IT GIVES', ...(b ? [K.kv('COMES IN', W(b.capacity_mw)), K.kv('USABLE', W(b.usable_mw, 'primary')), K.kv('EACH OF 10', W(Math.floor(b.usable_mw / 10))), K.kv('EACH OF 100', W(Math.floor(b.usable_mw / 100))), (p.steps || []).length ? kvw('SIGNS', signsWords(g, p)) : null] : [K.empty('SET ITS POWER')])));
          return p ? problems(p) : null;
        });
        function paint() {
          const opts = own(); if (!opts.some(o => o[0] === st.owner)) st.owner = opts[0][0];
          const from_ = [['', 'NEW POWER'], ...idle.slice(0, 5).map(a => [a.id, a.id + ' · ' + ws(a.power_mw || 0) + (a.destination ? '' : ' · FEEDS NOBODY')])];
          const amt = st.alloc ? null : amount('Power', st.mw || 0, v => { st.mw = v; run(); });
          K.put(c1, K.sec('BUILT ON', ...(idle.length ? K.radios('sx-sn', from_, st.alloc, v => { st.alloc = v; paint(); run(true); }) : []), ...(st.alloc ? [] : [pickField(sourceWords(g, st.src), 'Where the power comes from', a => pickSource(g, a, st.src.id, id => { st.src = g.sources.find(s => s.id === id); paint(); run(true); })), amt, quick(amt, st.src.spare_mw || 0), K.kv('CAN SPARE', W(st.src.spare_mw))])));
          K.put(c2, K.sec('OWNER', ...K.radios('sx-so', opts, st.owner, v => { st.owner = v; run(); })), K.sec('NAME', K.entry('Substation name', '3–20 LETTERS', st.name, v => { st.name = v.trim(); run(); })));
        }
        function submit() {
          const p = st.p; if (!p) return;
          const o = own().find(x => x[0] === st.owner);
          signIt(ctx, g, { act: 'build_station', args: args(), p, title: 'New substation', verb: 'BUILD IT', done: 'BUILT', rows: [st.name ? ['NAME', K.nm(K.up(st.name), 'primary')] : null, ['OWNER', o ? o[1] : st.owner], ['BUILT ON', st.alloc || sourceWords(g, st.src)], ['COMES IN', W(p.effect.built.capacity_mw)], ...effectRows(g, p)], after: () => Shell.go(ROUTE.stations) });
        }
        paint(); run(true);
        return [two(K.grid('minmax(0, 1.4fr) minmax(0, 1fr) minmax(0, 1fr)', c1, K.stack(c2), c3)), status, K.row(K.sp(), K.btn('CANCEL', 'secondary', ROUTE.stations), go)];
      }, 'READING SOURCES');
    }

    return { allocations, allocNew, stations, stationNew, allocationPage, stationPage,
      /* For the graphs (energy-power.js) and the room's own pages: the same acts, the same words. */
      tools: { undone, read, signIt, ask, gridTicket, chainAct, chainRecord, history, stationSelect, foot, roomFor, effectRows, problems, names, to2, worse, nth, sourceName, sourceWords, signerWord, signsWords, pickStation, quick, ROUTE } };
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
