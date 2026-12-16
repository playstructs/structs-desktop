/* Structs Desktop — energy: allocations and stations, the two things that move power.
 *
 * window.ConsoleGrid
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
    a.append(g.name ? K.nm(K.up(g.name), tone || 'accent') : K.L(g.id, tone || 'accent'));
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

  window.ConsoleGrid = { stationTitle, stationWords, station: stationNode, guild, guildCell, ownerNode, stationState, loadPct, pctNode, ofGuild, amount, parsePower, pickField, panel, make };

  /* ── The Energy area's screens ──────────────────────────────────────────── */
  function make(h) {
    const S = window.ConsoleServices, Shell = window.Shell;
    const { head, two, flush, bad, kvw, follower, sign, who, door, holder, pages, soft, say, hasOffer } = h;
    const G2 = 2, G3 = 3, G4 = 4;
    const ROUTE = { all: '#energy/allocations', one: id => '#energy/allocations/' + id, make: '#energy/allocations/new', into: id => '#energy/allocations/new/' + id, from: id => '#energy/allocations/new/from/' + id,
      stations: '#energy/stations', station: id => '#energy/stations/' + id };
    const KIND = { dynamic: 'DYNAMIC', static: 'STATIC', automated: 'AUTOMATED', providerAgreement: 'AGREEMENT' };
    const kindWord = k => KIND[k] || K.up(k || '—');
    const to2 = (a, b, t) => K.tight(W(a), K.L('→', 'hint'), W(b, t));
    const worse = (a, b) => (b < a ? 'warning' : b > a ? 'primary' : null);
    const nth = n => (n == null ? '—' : n + (n % 100 > 10 && n % 100 < 14 ? 'TH' : ['TH', 'ST', 'ND', 'RD'][n % 10] || 'TH'));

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
            const m = (r && r.made) || {}, made = m.station || m.allocation;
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
          for (const s of scope === 'rented' ? [] : g.sources) {
            const rows = given.filter(a => a.source === s.id && (scope !== 'idle' || !a.destination) && hit(a, s)).sort((a, b) => a.falls - b.falls);
            /* A source that gives nothing is on the page while it could: a replicant only once it does. */
            if (!rows.length && (scope !== 'all' || find || !(s.primary || (s.kind !== 'player' && s.spare_mw > 0)))) continue;
            const p = s.capacity_mw > 0 ? (s.load_mw / s.capacity_mw) * 100 : 0, w = K.el('div', 'en-bar'); w.append(K.bar(Math.min(100, p), p > 90 ? 'text-warning' : null));
            const lead = K.flow(K.nm(sourceWords(g, s), 'primary'), K.L('HAS', 'hint'), W(s.capacity_mw), K.L('GIVEN', 'hint'), W(s.load_mw), K.L('SPARE', 'hint'), W(s.spare_mw, s.spare_mw > 0 ? 'primary' : 'warning'), K.sp(), w, s.spare_mw > 0 ? K.link('GIVE', ROUTE.from(s.id)) : null);
            out.push(block(lead, rows.map(row)));
          }
          if (scope !== 'idle') {
            const rows = theirs.filter(a => hit(a));
            if (rows.length) out.push(block(K.flow(K.L('FROM OTHERS', 'primary')), rows.map(a => { const r = row(a), x = ends(a); r[3] = K.col(K.tight(K.L('FROM', 'hint'), isId(a.source, 4) ? stationNode(g.by.get(a.source) || { id: a.source }, 'accent', ROUTE.station(a.source)) : who(a.source, a.source_name, 'accent')), r[3]); if (x) { r[0] = '—'; r[5] = K.link(secs && known(x.blocks_remaining) ? 'ENDS ' + K.span(x.blocks_remaining * secs) : 'AGREEMENT', '#energy/offers/' + x.id, 'warning'); } return r; })));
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
      const name = (k, off) => { const c = K.tight(K.L(KIND[k], k === kind ? 'primary' : off ? 'hint' : null)); if (k === kind) c.append(K.ic('success', 'sm', 'accent-primary')); return c; };
      const rows = [[name('dynamic'), 'WHAT YOU SET', yes(), yes(), yes()], [name('static'), 'WHAT YOU SET, ONCE', K.L('NO', 'destructive'), stop(), yes()],
        [name('automated', busy), busy ? K.L('IT GIVES ' + ws(src.load_mw) + ' ALREADY', 'warning') : 'ALL ITS SOURCE HAS', busy ? '—' : 'FOLLOWS', busy ? '—' : stop(), busy ? '—' : yes()],
        [name('providerAgreement', true), K.link('RENT IN THE MARKET', '#energy/market'), '—', 'BY TERM', yes()]];
      const ids = ['dynamic', 'static', busy ? null : 'automated', null];
      const t = K.table([['KIND', 22], ['POWER', 34], ['CHANGE IT', 15], ['STOP IT', 15], ['MOVE IT', 14]], rows, { on: ids.indexOf(kind), label: 'Kind' });
      [...t.querySelectorAll('tbody tr')].forEach((tr, i) => {
        const k = ids[i]; if (!k) return;
        const cell = tr.cells[0], b = K.rowDoor([...cell.childNodes], () => pick(k), KIND[k] + (k === kind ? ', chosen' : ''));
        b.setAttribute('aria-pressed', String(k === kind)); cell.append(b); tr.classList.add('sx-row-acts');
        tr.addEventListener('click', e => { if (!e.target.closest('a,button')) pick(k); });
      });
      return flush(K.sec('KIND', t));
    }
    const sourceCard = (g, src, mw, open) => K.sec('FROM', pickField(src ? sourceWords(g, src) : 'CHOOSE', 'Where the power comes from', open),
      ...(src ? [bar2(src.capacity_mw > 0 ? (src.load_mw / src.capacity_mw) * 100 : 0, src.capacity_mw > 0 ? ((mw || 0) / src.capacity_mw) * 100 : 0), K.kv('HAS', W(src.capacity_mw)), K.kv('GIVEN OUT', W(src.load_mw)), mw > 0 ? K.kv('THIS', W(mw, 'primary')) : null,
        K.kv(mw > 0 ? 'SPARE AFTER' : 'SPARE', W(Math.max(0, src.spare_mw - (mw || 0)), mw > src.spare_mw ? 'destructive' : 'primary')), src.signs_as && src.signs_as.id !== g.player_id ? kvw('SIGNS', signerWord(g, src.signs_as)) : null] : [K.empty('NOTHING CHOSEN')]));
    function stationCard(g, s, open, { none, label } = {}) {
      const body = !s ? [K.kv('FEEDS', 'NOBODY', 'warning'), K.kv('CONNECT', 'ANY TIME')]
        : [kvw('OWNER', ownerNode(s, g.player_id)), (s.entry_of || []).length ? kvw('ENTRY OF', guild(s.entry_of[0])) : guildsOn(s).length ? kvw('GUILD', guildCell(s)) : null, K.kv('ON IT', K.num(s.connections || 0) + (s.yours ? ' · ' + K.num(s.yours) + ' YOURS' : '')), K.kv('EACH GETS', W(s.share_mw)), s.dark > 0 ? K.kv('NO POWER', few(s.dark, 'PLAYER'), 'destructive') : null];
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
            rows: [['FROM', sourceWords(g, st.src)], ['POWER', st.kind === 'automated' ? 'ALL IT HAS' : W(st.mw, 'primary')], e.grows ? null : ['KIND', KIND[st.kind]], ['TO', s ? stationNode(s, 'primary') : 'NO DESTINATION', s ? null : 'warning'], s ? ['OWNER', ownerNode(s, g.player_id)] : null, ...effectRows(g, p)],
            after: () => Shell.go(ROUTE.all) });
        }
        all(); reach(true);
        return [two(K.grid(G3, c1, c2, c3)), kinds, effect, status, K.row(K.sp(), K.btn('CANCEL', 'secondary', ROUTE.all), go)];
      }, 'READING SOURCES');
    }

    /* One allocation, opened. */
    function allocation(ctx, id) {
      ctx.load(() => read(), g => {
        const a = g.allocations.find(x => x.id === id);
        if (!a) return [head('ALLOCATIONS', ROUTE.all, id), K.empty('NOT ONE YOU RUN'), K.tight(K.link('DOSSIER', () => Shell.dossier(id)))];
        const src = g.sources.find(s => s.id === a.source), s = a.destination ? g.by.get(a.destination) || { id: a.destination } : null, rented = a.kind === 'providerAgreement';
        const out = [head('ALLOCATIONS', ROUTE.all, a.id, K.B(kindWord(a.kind), 'solid'), K.sp(), door(a.id, a.controller))];
        const cards = [];
        if (a.can_power) {
          let mw = a.power_mw, p = null;
          const status = K.col(), eff = K.col(), up = (src.spare_mw || 0) + (a.power_mw || 0), go = K.btn('SET POWER', 'primary', () => p && signIt(ctx, g, { act: 'set_power', args: { allocation: a.id, power_mw: mw }, p, title: 'Change ' + a.id, verb: 'SET ' + ws(mw), done: 'POWER SET', rows: effectRows(g, p) }), true);
          const run = follower(ctx, status, async () => (mw > 0 && mw !== a.power_mw ? S.gridPreview('set_power', { allocation: a.id, power_mw: mw }) : null), r => {
            p = r && r.ok === true ? r : null; K.disable(go, !p); eff.replaceChildren();
            if (r && r.effect && r.effect.station) { const x = r.effect.station; K.put(eff, K.kv('EACH THERE', to2(x.share_mw, x.share_after_mw, worse(x.share_mw, x.share_after_mw))), names(x.losing) ? K.kv('LOSE POWER', names(x.losing), 'destructive') : null, names(x.regaining) ? K.kv('BACK ON', names(x.regaining), 'primary') : null); }
            return r ? problems(r) : null;
          });
          const amt = amount('Power', a.power_mw, v => { mw = v; run(); });
          cards.push(K.sec('POWER', amt, quick(amt, up), K.kv('NOW', W(a.power_mw)), K.kv('UP TO', W(up)), eff, status, K.row(K.sp(), go)));
        } else cards.push(K.sec('POWER', K.add(K.D(''), [known(a.power_mw) ? K.watts(a.power_mw) : '—']), a.kind === 'automated' ? K.kv('FOLLOWS', src ? K.nm(sourceWords(g, src)) : a.source) : null, K.kv('CHANGE IT', rented ? 'ON ITS AGREEMENT' : 'NO')));
        const move = anchor => pickStation(g, anchor, a.destination, to => { if (to === 'new') return Shell.go('#energy/stations/new/on/' + a.id); if (to) ask(ctx, g, 'connect', { allocation: a.id, to }, p => ({ title: (a.destination ? 'Move ' : 'Connect ') + a.id, verb: a.destination ? 'MOVE' : 'CONNECT', done: 'CONNECTED', rows: [['TO', stationNode(g.by.get(to) || { id: to }, 'primary')], ['OWNER', ownerNode(g.by.get(to) || { id: to }, g.player_id)], ['POWER', W(a.power_mw)], ...effectRows(g, p)] })); }, { build: !a.destination, skip: [a.source] });
        const feed = stationCard(g, s, a.can_move ? move : () => {}, { label: 'FEEDS', none: 'NOT CONNECTED' });
        if (!a.can_move) feed.querySelector('select').disabled = true;
        const body = feed.lastElementChild;
        if (s) body.append(K.tight(K.link('OPEN STATION', ROUTE.station(s.id))));
        if (s && a.can_move) body.append(K.row(K.sp(), K.btn('DISCONNECT', 'secondary', () => ask(ctx, g, 'disconnect', { allocation: a.id }, p => ({ title: 'Disconnect ' + a.id, verb: 'DISCONNECT', tone: 'destructive', done: 'DISCONNECTED', rows: [['FROM', stationNode(s)], ['POWER', W(a.power_mw)], ...effectRows(g, p), ['STILL TAKEN FROM', src ? sourceWords(g, src) : a.source, 'warning']] })))));
        cards.push(feed);
        const facts = K.sec('ALLOCATION', kvw('FROM', src ? (src.kind === 'substation' ? stationNode(g.by.get(src.id) || src, 'accent', ROUTE.station(src.id)) : K.link(sourceWords(g, src), () => Shell.dossier(src.id))) : isId(a.source, 4) ? stationNode(g.by.get(a.source) || { id: a.source }, 'accent', ROUTE.station(a.source)) : who(a.source, a.source_name)), K.kv('KIND', kindWord(a.kind)),
          kvw('CONTROLLED BY', a.controller === g.player_id ? 'YOU' : isId(a.controller, 0) ? guild({ id: a.controller, name: a.controller_name }) : who(a.controller, a.controller_name)), a.yours ? K.kv('FALLS', nth(a.falls) + ' OF ' + a.of) : null,
          a.can_move && !rented ? K.tight(K.link('HAND OVER CONTROL', () => handOver(ctx, g, a))) : null,
          a.can_stop ? K.row(K.sp(), K.btn('STOP IT', 'destructive', () => ask(ctx, g, 'stop', { allocation: a.id }, p => ({ title: 'Stop ' + a.id, verb: 'STOP', tone: 'destructive', done: 'STOPPED', rows: [['POWER', W(a.power_mw)], s ? ['FED', stationNode(s)] : null, ...effectRows(g, p)], after: () => Shell.go(ROUTE.all) })))) : K.kv('STOP IT', rented ? 'ON ITS AGREEMENT' : 'NO'));
        cards.push(facts);
        out.push(two(K.grid(G3, ...cards)));
        const line = g.allocations.filter(x => x.source === a.source).sort((x, y) => x.falls - y.falls);
        if (a.yours && line.length > 1) out.push(flush(K.sec('IF ' + (src.primary ? 'YOU RUN' : 'IT RUNS') + ' SHORT', K.table([['FALLS', 14], ['ID', 14], ['FEEDS', 50], ['POWER', 22]], line.map(x => [nth(x.falls), K.L(x.id, x.id === a.id ? 'primary' : null), feeds(g, x), W(x.power_mw)]), { on: line.findIndex(x => x.id === a.id), onRow: i => Shell.go(ROUTE.one(line[i].id)) }))));
        return out;
      }, 'READING ' + id);
    }
    function handOver(ctx, g, a) {
      let to = '';
      Shell.float({ w: 320, h: 210, scrim: true, label: 'Hand over control of ' + a.id, render(fit, close) {
        const f = K.entry('Player or guild id', 'PLAYER OR GUILD ID', '', v => { to = v.trim(); K.disable(go, !isId(to, 1) && !isId(to, 0)); });
        const go = K.btn('REVIEW', 'primary', () => { close(); ask(ctx, g, 'transfer', { allocation: a.id, to }, p => { const t = (p.effect || {}).to || { id: to }; return { title: 'Hand over ' + a.id, verb: 'HAND OVER', tone: 'destructive', done: 'HANDED OVER', rows: [['TO', K.nm(K.up([t.name, t.id].filter(Boolean).join(' ')))], ['POWER', W(a.power_mw)], ['STILL TAKEN FROM', a.source, 'warning']] }; }); }, true);
        fit.append(K.sec('HAND OVER ' + a.id, f), K.sp(), K.row(K.link('CANCEL', close), K.sp(), go));
        f.field.focus();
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

    /* One station, opened: whose it is and which guilds live on it, what feeds it, who is on it and who is short. */
    function station(ctx, id) {
      ctx.load(async () => {
        const [d, e, acct] = await Promise.all([S.gridStation(id), soft(S.energy()), soft(S.accountContext())]);
        return { d, e: e && !e.unread ? e : {}, me: acct && !acct.unread ? acct.player_id : null };
      }, ({ d, e, me }) => {
        const s = d.station, may = d.may || {}, entry = s.entry_of || [], p = loadPct(s), here = e.substation && e.substation.id === id;
        const g = { player_id: me, by: new Map([[id, s]]) };
        const edge = (x, own) => [isId(x.object, 4) ? K.link(x.object, ROUTE.station(x.object)) : x.object ? (isId(x.object, 0) ? guild({ id: x.object, name: x.name }) : x.object === me ? K.L('YOU', 'primary') : who(x.object, x.name, 'accent')) : K.L('NOBODY', 'warning'), x.guild ? guild(x.guild) : '—', known(x.power_mw) ? W(x.power_mw) : '—', kindWord(x.kind), x.yours || own ? K.link(x.id, ROUTE.one(x.id)) : K.L(x.id, 'hint')];
        const sum = l => l.reduce((n, x) => n + (Number(x.power_mw) || 0), 0);
        const inn = flush(K.sec('POWER IN · ' + ws(s.capacity_mw || 0), d.fed_by.length ? pages(d.fed_by, 6, part => K.table([['FROM', 32], ['GUILD', 26], ['POWER', 16], ['KIND', 15], ['ID', 11]], part.map(x => edge(x)))) : K.empty('NOTHING FEEDS IT'), K.tight(K.sp(), K.link('ADD POWER', needRoute(s)))));
        const out = d.gives.length || may.give ? flush(K.sec('GIVEN ON · ' + ws(sum(d.gives)), d.gives.length ? K.table([['TO', 32], ['GUILD', 26], ['POWER', 16], ['KIND', 15], ['ID', 11]], d.gives.map(x => edge(x, !!may.give))) : null, K.tight(d.gives.length ? null : K.L('NOTHING', 'hint'), K.sp(), may.give ? K.link('ALLOCATE FROM HERE', ROUTE.from(id)) : null))) : null;
        const on = s.guilds || [], gs = on.length ? flush(K.sec('GUILDS ON IT · ' + K.num(s.guild_count || 0), pages(on, 6, part => K.table([['GUILD', 40], ['IS', 22], ['MEMBERS', 18], ['NO POWER', 20]], part.map(x => [x.id ? guild(x) : K.L('NO GUILD', 'hint'), entry.some(y => y.id === x.id) ? K.B('ENTRY', 'solid') : s.owner === x.id ? 'OWNER' : '—', K.num(x.members), x.dark ? K.L(K.num(x.dark), 'destructive') : '0'])))) ) : null;

        /* Who is on it, a page at a time from the backend (a station can hold thousands). */
        let view = s.dark > 0 ? 'dark' : 'all', find = '', page = 0, seq = 0, now = null;
        const chips = K.el('div'), list = holder(), q = K.entry('Find a player', 'FIND', '', v => { find = v.trim(); page = 0; clearTimeout(q.t); q.t = setTimeout(turn, 250); });
        const bar = () => chips.replaceChildren(K.chips(...[['all', 'ALL ' + K.num(s.players_read || 0)], s.dark ? ['dark', 'NO POWER ' + K.num(s.dark)] : null, s.yours ? ['yours', 'YOURS ' + K.num(s.yours)] : null].filter(Boolean).map(([v, w]) => K.chip(w, v === view, () => { view = v; page = 0; bar(); turn(); }))));
        function draw(pl) {
          now = pl;
          if (!pl) return K.put(list, K.empty('NOT READ YET'));
          const from = pl.page * pl.per;
          K.put(list, pl.rows.length ? K.table([['PLAYER', 34], s.guild_count > 1 ? ['GUILD', 28] : ['OWN', 16], ['DRAWS', 14], ['TAKES', 14], ['STATE', 16]], pl.rows.map(x => [who(x.id, x.name, 'accent', x.yours), s.guild_count > 1 ? (x.guild ? guild(x.guild) : '—') : W(x.own_mw), W(x.draw_mw), W(x.takes_mw, 'primary'), x.needs_mw != null ? K.B('OFF', 'destructive') : K.B('ONLINE')]), { label: 'Players on ' + id, onRow: i => Shell.dossier(pl.rows[i].id), rowDoor: true }) : K.empty(find ? 'NO MATCH' : 'NOBODY ON IT'),
            K.row(pl.total ? K.L(K.num(from + 1) + '–' + K.num(from + pl.rows.length) + ' OF ' + K.num(pl.total), 'hint') : null, K.sp(), may.players ? K.link('CONNECT PLAYERS', ROUTE.station(id) + '/players') : null, pl.page > 0 ? K.link('PREVIOUS', () => { page = pl.page - 1; turn(); }) : null, from + pl.rows.length < pl.total ? K.link('NEXT', () => { page = pl.page + 1; turn(); }) : null));
        }
        async function turn() {
          const mineTurn = ++seq;
          list.setAttribute('aria-busy', 'true');
          try { const r = await S.gridStation(id, view, find, page); if (mineTurn === seq && ctx.alive()) draw(r.players); } catch (err) { if (mineTurn === seq && ctx.alive()) K.put(list, K.failed(err)); }
          list.removeAttribute('aria-busy');
        }
        bar(); if (view === 'all') draw(d.players); else { K.put(list, K.loading('READING')); turn(); }
        const ppl = flush(K.sec('ON IT · ' + K.num(s.connections || 0), K.row(chips, K.sp(), q), list));
        if (s.dark > 0) bad(ppl);

        const cap = Number(s.connection_max_mw) > 0 ? ws(s.connection_max_mw) : 'NONE';
        const each = K.sec('EACH GETS · ' + ws(s.share_mw || 0), kvw('CAP', may.cap && !s.closing ? K.link(cap === 'NONE' ? 'SET ONE' : cap, ROUTE.station(id) + '/cap') : cap), K.kv('USABLE', W(s.usable_total_mw)), K.kv('OF WHAT COMES IN', '90%'), K.kv('TAKEN', known(s.drawn_mw) ? W(Number(s.drawn_mw) + (Number(s.load_mw) || 0), p > 90 ? 'warning' : null) : '—'), p == null ? null : K.bar(p, p > 90 ? 'text-warning' : null),
          Number(s.hungriest_mw) > 0 ? kvw('FITS', K.link(K.num(Math.max(0, Math.floor(Number(s.usable_mw) / Number(s.hungriest_mw)) - s.connections)) + ' MORE', ROUTE.station(id) + '/fit')) : null, kvw('LATER TODAY', K.link('OUTLOOK', '#energy/outlook/' + id)));
        const is = K.sec('WHAT IT IS', kvw('OWNER', ownerNode(s, me)), ...(entry.length ? entry.slice(0, 3).map(x => kvw('ENTRY OF', guild(x))) : [kvw('ENTRY OF', 'NO GUILD')]), entry.length ? K.kv('NEW MEMBERS', 'LAND HERE') : null, s.yours ? K.kv('YOURS ON IT', K.num(s.yours)) : null);
        const offer = hasOffer(e, id), rename = () => {
          let to = '';
          Shell.float({ w: 320, h: 200, scrim: true, label: 'Name ' + id, render(fit, close) {
            const f = K.entry('Substation name', '3–20 LETTERS', s.name || '', v => { to = v.trim(); K.disable(go, to.length < 3 || to === s.name); });
            const go = K.btn('REVIEW', 'primary', () => { close(); ask(ctx, g, 'name_station', { station: id, name: to }, () => ({ title: 'Name ' + id, verb: 'NAME IT', done: 'NAMED', rows: [['NOW', s.name ? K.nm(K.up(s.name)) : 'NO NAME'], ['NAME', K.nm(K.up(to), 'primary')]] })); }, true);
            fit.append(K.sec('NAME ' + id, f), K.sp(), K.row(K.link('CANCEL', close), K.sp(), go)); f.field.focus();
          } });
        };
        const acts = [may.cap ? K.link(s.name ? 'RENAME' : 'NAME IT', rename) : null, offer ? K.link('OFFER ' + offer, '#energy/offers/' + offer) : may.give && s.owner === me ? K.link('SELL POWER', '#energy/offers/new') : null, may.close ? K.link('CLOSE IT', ROUTE.station(id) + '/close', 'destructive') : null].filter(Boolean);
        const right = K.stack(is, each, K.sec('MANAGE', ...acts.map(x => K.tight(x)), K.tight(K.link('DOSSIER', () => Shell.dossier(id)))));
        const title = stationTitle(s);
        return [head('STATIONS', ROUTE.stations, '', title ? K.nm(K.up(title)) : null, K.L(id, title ? 'hint' : null), s.ours ? K.B('YOURS', 'solid') : null, entry.length ? K.B('ENTRY') : null, entry.length && stationTitle(s) !== entry[0].name + ' entry' ? guild(entry[0]) : null, here ? K.B('JOINED') : null, s.closing ? K.B('CLOSING', 'destructive') : null, K.sp(), door(id, s.owner)),
          two(K.grid('minmax(0, 1fr) 226px', K.stack(s.dark > 0 ? ppl : null, gs, inn, out, s.dark > 0 ? null : ppl), right))];
      }, 'READING ' + id);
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

    /* Your own players onto a station, several in one signature. */
    const MOST = 100;
    function stationPlayers(ctx, id) {
      ctx.load(() => read([S.stations()]), g => {
        const s = g.by.get(id);
        if (!s) return [head('STATIONS', ROUTE.stations, id), K.empty('NO SUCH SUBSTATION')];
        const cells = (g.rest[0].cells || []).filter(c => c.substation !== id && isId(c.id, 1)), none = cells.filter(c => !isId(c.substation, 4)), dark = cells.filter(c => c.dark);
        const picked = new Set(); let scope = none.length ? 'none' : 'all', find = '', p = null;
        const list = holder(), chips = K.el('div'), side = holder(), status = K.col(), count = K.L('NONE PICKED', 'hint'), go = K.btn('CONNECT', 'primary', submit, true);
        const SETS = { all: cells, none, dark };
        const run = follower(ctx, status, async () => (picked.size ? S.gridPreview('move_players', { station: id, players: [...picked] }) : null), r => {
          p = r && r.ok === true ? r : null; K.disable(go, !p);
          go.textContent = picked.size ? 'CONNECT ' + picked.size : 'CONNECT'; count.textContent = picked.size ? picked.size + ' PICKED' : 'NONE PICKED';
          const e = (r && r.effect) || {}, x = e.station, short = e.movers_short || [];
          K.put(side, x ? K.sec('AFTER', K.kv('ON IT', K.tight(K.L(K.num(x.connections)), K.L('→', 'hint'), K.L(K.num(x.connections_after)))), K.kv('EACH', to2(x.share_mw, x.share_after_mw, worse(x.share_mw, x.share_after_mw))), K.kv('LOSE POWER', names(x.losing) || 'NOBODY', names(x.losing) ? 'destructive' : null), short.length ? K.kv('NOT ENOUGH FOR', few(short.length, 'PLAYER'), 'destructive') : null) : K.sec('AFTER', K.empty('PICK WHO MOVES')),
            ...(e.from || []).slice(0, 4).map(y => K.sec('THEY LEAVE', kvw('FROM', stationNode(g.by.get(y.id) || { id: y.id })), K.kv('PLAYERS', K.num(y.leaving)), K.kv('EACH THERE', to2(y.share_mw, y.share_after_mw)))));
          return r ? problems(r) : null;
        });
        function shown() { return SETS[scope].filter(c => !find || (String(c.name || '') + ' ' + c.id).toLowerCase().includes(find)); }
        function paint() {
          chips.replaceChildren(K.chips(...[['all', 'YOURS ' + K.num(cells.length)], none.length ? ['none', 'NO STATION ' + K.num(none.length)] : null, dark.length ? ['dark', 'NO POWER ' + K.num(dark.length)] : null].filter(Boolean).map(([v, w]) => K.chip(w, v === scope, () => { scope = v; paint(); }))));
          const rows = shown();
          K.put(list, rows.length ? pages(rows, 10, part => K.table([['PLAYER', 42], ['ID', 16], ['ON NOW', 24], ['DRAWS', 18]], part.map(c => [K.chk(K.up(c.name || c.id), picked.has(c.id), v => { if (v && picked.size >= MOST) return paint(); if (v) picked.add(c.id); else picked.delete(c.id); run(); }), K.L(c.id, 'hint'), isId(c.substation, 4) ? stationNode(g.by.get(c.substation) || { id: c.substation }) : K.L('NONE', 'warning'), known(c.draw_mw) ? W(c.draw_mw) : '—']), { label: 'Your players' })) : K.empty(find ? 'NO MATCH' : 'NOBODY TO MOVE'));
        }
        function submit() { if (p) signIt(ctx, g, { act: 'move_players', args: { station: id, players: [...picked] }, p, title: 'Connect players', verb: go.textContent, done: 'CONNECTED', rows: [['PLAYERS', K.num(picked.size)], ['TO', stationNode(s, 'primary')], ...effectRows(g, p)], after: () => Shell.go(ROUTE.station(id)) }); }
        paint(); run(true);
        return [head(K.up(stationWords(s)), ROUTE.station(id), 'CONNECT PLAYERS'), K.row(chips, K.sp(), K.entry('Find a player', 'NAME OR ID', '', v => { find = v.trim().toLowerCase(); paint(); })), two(K.grid('minmax(0, 1fr) 226px', list, side)), status,
          K.row(count, K.link('PICK ALL', () => { for (const c of shown()) { if (picked.size >= MOST) break; picked.add(c.id); } paint(); run(); }), K.link('PICK NONE', () => { picked.clear(); paint(); run(); }), K.sp(), K.btn('CANCEL', 'secondary', ROUTE.station(id)), go)];
      }, 'READING YOUR PLAYERS');
    }

    /* Closing one: where its players go, which allocations end, and who gets the power back. */
    function stationClose(ctx, id) {
      ctx.load(() => read(), g => {
        const s = g.by.get(id);
        if (!s) return [head('STATIONS', ROUTE.stations, id), K.empty('NO SUCH SUBSTATION')];
        let to = '', p = null;
        const c1 = holder(), c2 = holder(), status = K.col(), go = K.btn('CLOSE IT', 'destructive', submit, true);
        const run = follower(ctx, status, () => S.gridPreview('close_station', { station: id, to }), r => {
          p = r && r.ok === true ? r : null; K.disable(go, !p);
          const e = (r && r.effect) || {}, x = e.station, ends = e.ends || [];
          K.put(c2, r ? K.sec('AFTER', K.kv('PLAYERS MOVED', K.num(e.players || 0)), x ? K.kv('EACH THERE', to2(x.share_mw, x.share_after_mw, worse(x.share_mw, x.share_after_mw))) : null, e.movers_short_count ? K.kv('NOT ENOUGH FOR', few(e.movers_short_count, 'PLAYER'), 'destructive') : null, x && names(x.losing) ? K.kv('LOSE POWER THERE', names(x.losing), 'destructive') : null) : null,
            ends.length ? flush(K.sec('ENDS · ' + ends.length, pages(ends, 6, part => K.table([['ID', 20], ['POWER', 26], ['BACK TO', 54]], part.map(y => [y.id, known(y.power_mw) ? W(y.power_mw) : '—', y.only_disconnects ? K.L('KEPT, DISCONNECTED', 'hint') : y.gives ? K.L('THIS STATION GAVE IT', 'hint') : y.source === g.player_id ? K.L('YOU', 'primary') : K.nm(K.up([y.source_name, y.source].filter(Boolean).join(' ')))]))))) : null);
          return r ? problems(r) : null;
        });
        const paint = () => K.put(c1, K.sec('ITS PLAYERS GO TO', pickField(to ? K.up(stationWords(g.by.get(to) || { id: to })) : 'NO STATION', 'Where its players go', a => pickStation(g, a, to, v => { to = v; paint(); run(true); }, { none: 'They are left with no power', title: 'MOVE THEM TO', skip: [id] })), K.kv('ON IT', K.num(s.connections || 0)), s.yours ? K.kv('YOURS', K.num(s.yours)) : null));
        function submit() { if (p) signIt(ctx, g, { act: 'close_station', args: { station: id, to }, p, title: 'Close ' + id, verb: 'CLOSE IT', tone: 'destructive', done: 'CLOSING', rows: [['SUBSTATION', stationNode(s)], ['PLAYERS GO TO', to ? stationNode(g.by.get(to) || { id: to }) : 'NO STATION', to ? null : 'warning'], ...effectRows(g, p), (p.effect.ends || []).length ? ['ENDS', few(p.effect.ends.length, 'ALLOCATION'), 'warning'] : null, ['CAN BE UNDONE', 'NO', 'destructive']].filter(Boolean), after: () => Shell.go(ROUTE.stations) }); }
        paint(); run(true);
        return [head(K.up(stationWords(s)), ROUTE.station(id), 'CLOSE'), two(K.grid('270px minmax(0, 1fr)', c1, c2)), status, K.row(K.sp(), K.btn('CANCEL', 'secondary', ROUTE.station(id)), go)];
      }, 'READING ' + id);
    }

    return { allocations, allocNew, allocation, stations, station, stationNew, stationPlayers, stationClose,
      /* For the graphs (energy-power.js): the same acts, the same words. */
      tools: { signIt, ask, effectRows, problems, names, to2, worse, nth, sourceName, sourceWords, signerWord, signsWords, pickStation, quick, ROUTE } };
  }
})();
