/* Structs Desktop — who may do what: Guild ▸ Rights, and the rights on one station (Energy's page for it).
 *
 *   #guild/rights[/<0-N>][/<4-N>][/right/<key>]    a guild, or a station it owns: every right against every rank
 *   #guild/rights[/<0-N>]/stations                 one right on every station the guild owns, set at once
 *   #guild/rights[/<0-N>]/names                    everyone who holds a right by name, on any of them
 *
 * A right reaches from rank 1 down to one rank, and to players named beside it. Every figure and refusal is the app's
 * reading of the chain (access.rs); one SAVE signs every change on the page. window.ConsoleAccess is what other pages
 * ask: lines(id) for a few lines of it, station(ctx, id) for a station's own page.
 */
(function () {
  'use strict';
  const K = window.Kit, S = window.ConsoleServices, Shell = window.Shell;
  const GID = /^0-\d{1,9}$/, ALL = 'all';
  const settle = p => Promise.resolve(p).then(v => ({ v }), e => ({ e }));
  const words = e => String((e && e.message) || e || 'Unavailable');
  const G2 = 'minmax(0, 1fr) minmax(0, 1fr)';

  /* Each right by the words a player would use, and what it lets them do. Keys are access.rs's. */
  const GUILD = [
    ['members', 'ADMIT AND REMOVE', ['INVITE AND ADMIT PLAYERS', 'DECLINE REQUESTS', 'REMOVE MEMBERS OF A WORSE RANK']],
    ['names', "FIX MEMBERS' NAMES", ['RENAME MEMBERS AND THEIR PLANETS', 'CHANGE THEIR PICTURES', "RENAME THE GUILD'S STATIONS"]], null,
    ['spend', 'SPEND THE TREASURY', ['SEND FROM THE TREASURY', 'RENT POWER WITH IT', 'PART OF MAKING TOKENS']],
    ['stake', 'STAKE THE TREASURY', ['PUT ITS ALPHA IN REACTORS']],
    ['unstake', 'TAKE STAKE BACK', ['TAKE ITS ALPHA OUT OF REACTORS', 'MOVE IT BETWEEN REACTORS']],
    ['mint', 'MAKE TOKENS', ["MAKE TOKENS FOR THE TREASURY'S ALPHA"]],
    ['seize', 'SEIZE TOKENS', ["TAKE AND BURN A HOLDER'S TOKENS"]], null,
    ['power', 'GIVE ITS POWER', ['ALLOCATE ITS POWER', 'SELL POWER FOR THE GUILD']],
    ['build', 'BUILD STATIONS', ['BUILD SUBSTATIONS IT OWNS']], null,
    ['join_rules', 'JOIN RULES', ['THE LEAST TO JOIN WITH', 'WHO MAY INVITE AND ADMIT']],
    ['entry', 'ENTRY STATION', ['WHERE NEW MEMBERS LAND']],
    ['profile', 'NAME AND PICTURE', ["THE GUILD'S NAME", "THE GUILD'S PICTURE"]],
    ['file', 'GUILD SERVER', ["THE GUILD SERVER'S ADDRESS"]],
  ];
  const STATION = [['connect', 'CONNECT PLAYERS'], ['give', 'GIVE ITS POWER ON'], ['cap', 'CAP AND NAME'], ['close', 'CLOSE IT'], ['cut', 'CUT WHAT FEEDS IT']];
  const DEPOT = [['trade', 'SET PRICES AND IMPORT'], ['feed', 'CHOOSE ITS STATION']];
  const LADDER = [['rally', 'POST A RALLY'], ['direct', 'DIRECT THE CLUSTER'], ['publish', 'PUBLISH A PLAN']];
  const G_RIGHTS = GUILD.filter(Boolean), WORD = new Map([...G_RIGHTS, ...STATION, ...DEPOT, ...LADDER].map(r => [r[0], r[1]])), KEYS = new Set(G_RIGHTS.map(r => r[0]));
  WORD.set('admin', 'ADMIN');

  /* What is moved and not signed, by guild: 'object|right' → a rank, 0 or ALL. */
  const DRAFTS = new Map();
  const draftsOf = gid => { if (!DRAFTS.has(gid)) DRAFTS.set(gid, new Map()); return DRAFTS.get(gid); };

  const person = (id, name) => { const n = Shell.named(name, id); return K.up(n && n !== id ? n : id || '—'); };
  const who = (id, name, to) => { const n = person(id, name); return K.link(n === K.up(id) ? n : n + ' ' + id, to || (() => Shell.dossier(id))); };
  const talk = (id, name) => K.door('', null, () => Shell.talk(id, id), 'Message ' + person(id, name));
  const few = (n, one) => K.num(n) + ' ' + one + (n === 1 ? '' : 'S');

  /* ── Ranks ──────────────────────────────────────────────────────────────── */
  /* The worst rank anybody has or comes in at: a rule down to it is everyone. */
  function scale(v, reaches) {
    const ranks = Array.isArray(v.ranks) ? v.ranks : null, entry = Number(v.entry_rank) || 101, worst = Math.max(entry, ...(ranks || []).map(r => r.rank));
    const at = new Set([1]);
    for (const r of reaches) if (r > 1 && r < worst) at.add(r);
    /* With no rule between the best and everyone, the two usual steps stand ready to be used. */
    for (const n of [5, 50]) if (at.size < 3 && n < worst) at.add(n);
    let cuts = [...at].sort((a, b) => a - b);
    /* Five bands are read at a glance: the widest crowd of rules keeps its place, the rest are still exact in words. */
    while (cuts.length > 4) { let drop = 1, gap = Infinity; for (let i = 1; i < cuts.length; i++) if (cuts[i] - cuts[i - 1] < gap) { gap = cuts[i] - cuts[i - 1]; drop = i; } cuts.splice(drop, 1); }
    cuts.push(worst);
    const bands = cuts.map((to, i) => { const from = i ? cuts[i - 1] + 1 : 1; return { from, to, last: i === cuts.length - 1, count: ranks ? ranks.filter(r => r.rank >= from && r.rank <= to).reduce((n, r) => n + r.count, 0) : null }; });
    return { worst, bands, ranks };
  }
  const full = (r, s) => r === ALL || r >= s.worst;
  const reachWord = (r, s) => (full(r, s) ? 'EVERYONE' : !r ? 'NOBODY' : r === 1 ? '1' : '1–' + r);
  const rankWord = (r, s) => (full(r, s) || !r ? reachWord(r, s) : 'RANK ' + reachWord(r, s));
  const same = (a, b, s) => (full(a, s) ? full(b, s) : !full(b, s) && Number(a) === Number(b));
  /* How many members a rule reaches (null: the roster is still loading). */
  const reaches = (r, s) => (s.ranks ? s.ranks.filter(x => r === ALL || x.rank <= r).reduce((n, x) => n + x.count, 0) : null);

  function line(...c) { const d = K.el('div', 'ac-line'); d.append(...c.map(x => x || K.el('span'))); return d; }
  function bandsHead(s) {
    const b = K.el('span', 'ac-bands');
    b.style.gridTemplateColumns = 'repeat(' + s.bands.length + ', minmax(0, 1fr))';
    for (const x of s.bands) { const c = K.col(K.L(x.from === x.to ? String(x.to) : x.from + '–' + x.to, 'hint'), K.L(x.count == null ? '—' : K.num(x.count))); c.classList.add('ac-head'); b.append(c); }
    const l = line(K.col(K.L('RANK', 'hint'), K.L('PLAYERS', 'hint')), b, K.L('REACHES', 'hint'), K.L('NAMED', 'hint')); l.classList.add('ac-top');
    return l;
  }
  /* One right: its name, the bar, how far it reaches, and how many hold it by name. `move(rank)` makes it a control. */
  function bar({ name, tone, href, now, next, limited, named, namedTo, s, move, key }) {
    const was = now, is = next === undefined ? now : next, moved = next !== undefined && !same(was, is, s), b = K.el('span', 'ac-bands');
    b.style.gridTemplateColumns = 'repeat(' + s.bands.length + ', minmax(0, 1fr))'; b.setAttribute('role', move ? 'group' : 'img'); b.setAttribute('aria-label', name + ': ' + rankWord(is, s).toLowerCase());
    const covers = (r, x) => full(r, s) || r >= x.to, lastOn = s.bands.filter(x => covers(is, x)).at(-1);
    s.bands.forEach((x, i) => {
      const on = covers(is, x), had = covers(was, x), c = K.el(move ? 'a' : 'span', 'ac-band' + (on ? ' ac-on' : '') + (moved && on && !had ? ' ac-new' : moved && !on && had ? ' ac-gone' : ''));
      if (move) {
        /* Pressing the last rank it reaches draws it back by one; any other moves it there. */
        const back = x === lastOn, to = back ? (i ? s.bands[i - 1].to : 0) : x.last ? ALL : x.to;
        c.href = '#'; c.setAttribute('role', 'button'); c.setAttribute('aria-label', name + ': ' + rankWord(to, s).toLowerCase()); c.dataset.to = String(to);
        c.addEventListener('click', e => { e.preventDefault(); move(to); });
      }
      b.append(c);
    });
    const word = K.L(reachWord(is, s), moved ? 'accent' : limited ? 'warning' : !is ? 'hint' : null);
    if (limited) word.title = 'Limited by another right it needs';
    const n = named == null ? K.L('—', 'hint') : named ? (namedTo ? K.link(String(named), namedTo) : K.L(String(named), 'accent')) : K.L('0', 'hint');
    const l = line(href ? K.link(name, href, tone || 'accent') : K.L(name, tone), b, word, n);
    l.dataset.right = key;
    return l;
  }

  /* ── What you may do yourself ───────────────────────────────────────────── */
  function held(v, key) {
    const me = v.me || {}, r = (v.rights || {})[key] || {}, mine = (v.names || []).find(n => n.player === me.player);
    if (me.owner) return 'OWNER';
    /* An admin may hand rights out; the chain gives them none of the others for it. */
    if (mine && mine.rights.includes(key)) return 'BY NAME';
    if (me.member && me.rank > 0 && r.reach >= me.rank) return 'RANK';
    return null;
  }
  const maySet = v => !!(v.setter && v.setter.held);
  const signer = v => (v.setter && v.setter.held ? (v.setter.id === (v.me || {}).player ? 'YOU' : K.up(v.setter.label || v.setter.id)) : null);
  const namedWith = (v, key) => (v.names || []).filter(n => !n.owner && n.rights.includes(key));
  const admins = v => (v.names || []).filter(n => n.admin && !n.owner);

  /* ── The ticket ─────────────────────────────────────────────────────────── */
  const placeOf = (v, id) => (id === v.guild_id ? null : v.depot && id === v.depot.id ? { id, name: 'Fleet Depot' } : (v.stations || []).find(x => x.id === id) || (v.id === id ? v : { id }));
  const placeWord = (v, id) => { const p = placeOf(v, id); return p ? K.up(p.name ? p.name : id) : ''; };
  async function review(ctx, v, s, changes, o) {
    o = o || {};
    const lad = o.ladder || null, p = changes.length ? await S.accessPreview(changes) : null;
    if (p && (!Array.isArray(p.effects) || typeof p.review_key !== 'string')) throw Error('The change could not be read.');
    if (p && !p.ok && !(p.problems || []).length && !lad) throw Error('It is so already.');
    const refused = p && (p.problems || []).length ? p.problems.join('; ') : null, rows = [];
    const all = p ? p.effects : [];
    for (const e of all.slice(0, 9)) {
      const at = placeWord(v, e.object || e.guild), right = WORD.get(e.right) || K.up(e.right || '');
      if (e.kind === 'rule') rows.push([right + (at ? ' · ' + at : ''), reachWord(e.from, s) + ' → ' + reachWord(e.to, s), e.to > e.from ? 'primary' : 'warning']);
      else if (e.kind === 'name') rows.push([person(e.player, e.name && e.name !== e.player ? e.name : o.who) + (at ? ' · ' + at : ''), (e.on ? 'GETS ' : 'LOSES ') + right, e.on ? 'primary' : 'warning']);
      else rows.push([person(e.player, e.name), 'RANK ' + (e.from || '—') + ' → ' + e.to, 'primary']);
    }
    if (all.length > 9) rows.push(['AND', (all.length - 9) + ' MORE CHANGES']);
    for (const [key, text] of LADDER) if (lad && lad.next[key] !== lad.before[key]) rows.push([text, reachWord(lad.before[key], s) + ' → ' + reachWord(lad.next[key], s), 'primary']);
    /* Who it is, by name: the rule that moves the most people speaks for the rest, whose people are among them. */
    const crowd = side => all.filter(e => e.kind === 'rule').map(e => e[side]).reduce((a, b) => (b && b.count > (a ? a.count : 0) ? b : a), null);
    const people = c => c.players.slice(0, 3).map(x => person(x.id, x.name)).join(', ') + (c.count > 3 ? ' +' + K.num(c.count - 3) : '');
    const g = crowd('gains'), l = crowd('loses');
    if (g) rows.push([K.num(g.count) + ' MORE MAY', people(g), 'primary']);
    if (l) rows.push([K.num(l.count) + ' NO LONGER', people(l), 'warning']);
    if (all.some(e => e.kind === 'rule' && !e.read)) rows.push(['MEMBERS', 'NOT READ YET', 'warning']);
    const signs = p ? (p.signers || []).map(x => (x.id === (v.me || {}).player ? 'YOU' : K.up(x.label || x.id)) + ' · ONCE') : [];
    if (lad) signs.push('YOU · THE GUILD’S OWN RULES');
    if (signs.length) rows.push(['SIGNS', K.el('span', 'sui-text-label en-sign', signs.join(', '))]);
    let half = null;
    if (reading) K.put(reading);
    const ok = await Shell.ticket({
      title: o.title || 'Change access', verb: o.verb || 'SET', tone: o.tone || 'primary', w: 380, refused, rows,
      note: p && p.warnings.length ? p.warnings.map(x => x.charAt(0).toUpperCase() + x.slice(1) + '.').join(' ') : null,
      sign: async () => {
        if (half) throw Error(half);
        if (p) {
          const r = await S.accessSet(changes, p.review_key);
          if (!r || r.ok !== true) { if (r && r.signed) half = 'Part of it is signed. Close this and look again. ' + (r.error || ''); throw Error(half || (r && r.error) || 'Not confirmed.'); }
          if (o.landed) o.landed();
        }
        if (lad) { try { await S.guildPermissionsUpdate({ guildId: v.guild_id, operator: v.me.player, before: lad.before, next: lad.next }); } catch (e) { half = p ? 'The rest is set. ' + words(e) : null; throw half ? Error(half) : e; } }
        return { message: o.done || 'SET' };
      },
    });
    if ((ok || half) && ctx.alive()) { if (o.after && ok) o.after(); else ctx.refresh(); }
    return ok;
  }
  /* Any act from a page: read in the page's own slot, which is clear again once the ticket is up; a refusal is said there. */
  let reading = null;
  const guarded = (ctx, slot, run) => async () => {
    reading = slot; K.put(slot, K.loading('READING'));
    try { await run(); } catch (e) { if (ctx.alive()) K.put(slot, K.alert(K.up(words(e)), 'warning')); } finally { reading = null; }
  };


  /* ── A station's own ────────────────────────────────────────────────────── */
  function station(ctx, id) {
    let gid = null, draft = new Map();
    const host = K.col(); host.classList.add('sx-gap'); host.style.alignSelf = 'stretch';
    async function read() { const v = await S.accessStation(id, gid); if (!v || v.ok !== true || v.id !== id) throw Error('Access was not returned.'); return v; }
    ctx.load(read, v => { show(v); return host; }, 'READING ' + id);
    async function other(g) {
      gid = g; draft = new Map(); K.put(host, K.loading('READING'));
      try { const v = await read(); if (ctx.alive()) show(v); } catch (e) { if (ctx.alive()) K.put(host, K.failed(e, () => ctx.refresh())); }
    }
    function show(v) {
      const s0 = Object.values(v.rights).flatMap(r => [r.set, r.reach]), slot = K.col(), set = maySet(v), title = window.ConsoleGrid ? window.ConsoleGrid.stationTitle(v) : v.name;
      function draw() {
        const s = scale(v, [...s0, ...[...draft.values()].filter(n => n !== ALL)]), changes = [...draft].map(([right, rank]) => ({ kind: 'rule', object: id, guild: v.guild_id, right, rank }));
        const grid = K.col(bandsHead(s), ...STATION.map(([key, name]) => { const x = v.rights[key]; return bar({ key, name, tone: set ? null : held(v, key) ? 'primary' : 'hint', now: x.set, next: draft.get(key), named: namedWith(v, key).length, s, move: set && v.guild_id ? n => { if (same(x.set, n, s)) draft.delete(key); else draft.set(key, n); draw(); } : null }); }));
        grid.classList.add('ac-grid');
        const pickG = K.el('select', 'sui-text-label ac-guild'), known = [{ id: v.guild_id, name: v.guild_name }, ...(v.also || [])].filter(g => GID.test(g.id || ''));
        for (const g of known) { const o = K.el('option', null, K.up((g.name ? g.name + ' ' : '') + g.id)); o.value = g.id; pickG.append(o); }
        pickG.setAttribute('aria-label', 'Whose ranks'); pickG.addEventListener('change', () => other(pickG.value));
        const open = K.link('ANOTHER GUILD', async () => {
          const r = await settle(S.gridStations()), by = new Map();
          for (const x of (r.v && r.v.stations) || []) for (const g of [...(x.entry_of || []), ...(x.guilds || [])]) if (GID.test(g.id || '') && g.id !== v.guild_id && !by.has(g.id)) by.set(g.id, g);
          if (!ctx.alive() || !window.ConsoleGrid) return;
          window.ConsoleGrid.panel({ title: 'WHOSE RANKS', placeholder: 'FIND A GUILD', anchor: open, current: v.guild_id, filters: [], pick: other, rows: [...by.values()].map(g => ({ id: g.id, icon: 'guild', name: K.up(g.name || g.id), sub: [g.id], find: (g.name || '') + ' ' + g.id, right: [] })) });
        });
        const by = (v.names || []).filter(n => !n.owner), acts = draft.size ? [K.L(few(draft.size, 'CHANGE'), 'accent'), K.btn('DISCARD', 'secondary', () => { draft.clear(); draw(); }), K.btn('REVIEW', 'primary', guarded(ctx, slot, () => review(ctx, v, s, changes, {})))] : [];
        const backOf = n => [...(n.admin ? ['admin'] : []), ...n.rights].map(right => ({ kind: 'name', object: id, player: n.player, right, on: false }));
        const nameRow = n => { const txt = [...(n.admin ? ['ADMIN'] : []), ...n.rights.map(k => WORD.get(k))].join(', '), l = K.L(txt || 'NOTHING THAT COUNTS', 'hint'); l.classList.add('sx-whole');
          const c = K.col(K.tight(who(n.player, n.name), K.sp(), n.rank == null && !n.rank_unread ? K.B('NOT A MEMBER', 'destructive') : n.rank ? K.L('RANK ' + n.rank, 'hint') : null, set && backOf(n).length ? K.name(K.link('TAKE BACK', guarded(ctx, slot, () => review(ctx, v, s, backOf(n), { title: 'Take back rights', verb: 'TAKE BACK', tone: 'destructive', done: 'TAKEN BACK' })), 'destructive'), 'Take back from ' + person(n.player, n.name)) : null), l); c.style.alignSelf = 'stretch'; return c; };
        const answers = v.answers || v.owner;
        K.put(host, K.row(K.back('STATIONS', '#energy/stations/' + id), title ? K.L(K.up(title)) : null, K.L(id, title ? 'hint' : null), K.L('ACCESS'), K.sp(), ...acts),
          K.row(K.L('RANKS OF', 'hint'), known.length ? pickG : K.L('NO GUILD'), K.sp(), set ? open : null), slot, v.ranks || !v.guild_id ? null : K.alert('MEMBERS ARE STILL LOADING', 'warning'), v.guild_id ? grid : K.empty('ITS OWNER IS IN NO GUILD'),
          set ? null : mine(v, s),
          K.grid('minmax(0, 1fr) 240px', K.sec('BY NAME · ' + by.length, ...by.slice(0, 12).map(nameRow), by.length ? null : K.empty('NOBODY')),
            K.sec('WHOSE IT IS', K.kv('OWNER', K.up(v.owner_name || v.owner)), v.guild_owned ? K.tight(K.L('RUN BY', 'hint'), K.sp(), who(answers, v.answers_name)) : null, signer(v) ? K.kv('SIGNS', signer(v)) : null, K.L('THE OWNER MAY DO ALL OF IT', 'hint'), v.guild_owned ? K.tight(K.link("ALL THE GUILD'S STATIONS", v.owner === v.guild_id || GID.test(v.owner || '') ? '#guild/rights/' + v.owner + '/stations' : '#energy/stations')) : null)));
      }
      draw();
    }
    function mine(v, s) {
      const me = v.me, yes = STATION.filter(([k]) => held(v, k)), no = STATION.filter(([k]) => !held(v, k));
      const need = k => { const r = v.rights[k].reach; return !r ? 'NOT BY RANK' : me.member ? 'NEEDS RANK ' + r : rankWord(r, s) + ' OF ' + K.up(v.guild_name || v.guild_id); };
      const owner = v.answers || v.owner;
      return K.grid(G2, K.stack(K.sec('YOU MAY', ...(yes.length ? yes.map(([k, n]) => K.kv(n, held(v, k) === 'RANK' ? rankWord(v.rights[k].reach, s) : held(v, k), 'primary')) : [K.empty('NOTHING YET')])), no.length ? K.sec('YOU MAY NOT', ...no.map(([k, n]) => K.kv(n, need(k), 'warning'))) : null),
        K.sec('WHO CAN GIVE IT', K.tight(who(owner, v.answers_name || v.owner_name), K.sp(), K.L('OWNER', 'hint'), talk(owner, v.answers_name)), ...admins(v).slice(0, 4).map(n => K.tight(who(n.player, n.name), K.sp(), K.L('ADMIN', 'hint'), talk(n.player, n.name)))));
    }
  }

  /* ── Guild ▸ Rights ──────────────────────────────────────────────────────────────────────────────────────── */
  const P = window.ConsoleParts, X = window.ConsoleEnergy, C = window.ConsoleGuild, { chunk, scr, panel, door } = P, { n0, small, many, low, lap, go, at, button, cut } = X, el = K.el;
  const GROUPS = [['Members', ['members', 'names']], ['Treasury', ['spend', 'stake', 'unstake', 'mint', 'seize']], ['Power', ['power', 'build']], ['The guild', ['join_rules', 'entry', 'profile', 'file']]];
  const DOES = new Map([...G_RIGHTS.map(r => [r[0], r[2]]), ['spend', [...G_RIGHTS.find(r => r[0] === 'spend')[2], "MOVE THE DEPOT'S MONEY"]], ['trade', ['SET WHAT SHIPS SELL AND BUY FOR', "IMPORT SHIPS WITH THE DEPOT'S MONEY"]], ['feed', ['MOVE THE DEPOT TO A STATION', 'NEEDS CONNECT ON THAT STATION TOO']]]), RISKY = new Set(['spend', 'unstake', 'mint', 'seize', 'admin', 'close', 'cut', 'members', 'trade']);
  /* The most one signature may change (access.rs). */
  const MOST = 60, called = n => person(n.player, n.name && n.name !== n.player ? n.name : P.nameOf(n.player)), gone = n => (n.rank === null || n.rank === undefined) && !n.rank_unread, once = l => { const seen = new Set(); return l.filter(n => !seen.has(n.player) && seen.add(n.player)); };
  const pick = { right: 'members' }, stations = new Map();
  const oneStation = id => { let r = stations.get(id); if (!r) { r = P.reader({ v: [async () => { const v = await S.accessStation(id, null); if (!v || v.ok !== true || v.id !== id) throw Error('Rights were not returned.'); return v; }, 60000] }); stations.set(id, r); } return r; };
  C.views.rights = function rights(ctx, rest0) {
    const { gid, rest } = C.about(rest0), r = C.of(gid), sid = /^4-\d{1,9}$/.test(rest[0] || '') ? rest[0] : null, did = /^12-\d{1,9}$/.test(rest[0] || '') ? rest[0] : null, mode = ['stations', 'names'].includes(rest[0]) ? rest[0] : null, k = rest[sid || did || mode ? 2 : 1]; if (k && WORD.has(k)) pick.right = k;
    const base = '#guild/rights' + (gid ? '/' + gid : ''), R = { sub: 'access', gid, rest, page: 'rights' };
    const left = chunk('wr-listc eg-sts gl-objs'), mid = chunk('eg-mainc', true), right = chunk('eg-actc gl-acts'), L = scr(''), M = scr('gl-list gl-grow'), F = scr('gl-foot'), T = scr(''), root = el('div', 'cm ar eg gl');
    left.append(L); mid.append(M, F); right.append(T); root.append(panel('ar-main', left, mid, right)); ctx.host.append(root);
    const src = sid ? oneStation(sid) : null, slot = K.col(); let sig = '', find = { q: '', hits: null, seq: 0 }, sure = false, only = false, wide = null;
    ctx.refresh = X.after(ctx, [], () => { r.get('access', true); r.get('over', true); if (src) src.get('v', true); sig = ''; });
    // The depot's rights come with the guild's; its ranks and who you are are the guild's own.
    const depot = () => { const a = r.data.access.v, d = a && a.depot; return d && d.id === did && d.rights ? Object.assign({}, a, d, { name: 'Fleet Depot' }) : null; };
    /* Every station the guild owns, as one: the ones you may change, or all of them when you may change none. */
    const owned = () => { const a = r.data.access.v, l = ((a && a.stations) || []).filter(z => z.guild_owned && !z.error), may = l.filter(maySet); return may.length ? may : l; };
    const together = () => { const a = r.data.access.v, l = owned(); return a && l.length ? Object.assign({}, a, { name: 'All stations', setter: l[0].setter, rights: l[0].rights, names: l.flatMap(z => (z.names || []).map(n => Object.assign({}, n, { at: z }))) }) : null; };
    const v = () => (sid ? src.data.v.v : did ? depot() : mode === 'stations' ? together() : r.data.access.v), object = () => sid || did || (v() && v().guild_id);
    /* What a press changes: the one thing on show, or every station at once. */
    const things = () => (mode === 'stations' ? owned() : v() ? [{ id: object(), rights: v().rights }] : []);
    const nowAt = (t, key) => (t.rights[key] || {}).set, nextAt = (t, key) => { const d = draftsOf(t.id).get(key); return d === undefined ? nowAt(t, key) : d; };
    /* The rank a right reaches when every one of them says the same, or null. */
    const agreed = (key, s, f) => { const l = things().map(t => (f || nextAt)(t, key)); return l.every(n => same(n, l[0], s)) ? l[0] : null; };
    const nowOf = c => nowAt(things().find(t => t.id === c.object), c.right), dropAll = () => { for (const t of things()) draftsOf(t.id).clear(); };
    const changes = () => things().flatMap(t => [...draftsOf(t.id)].map(([right, rank]) => ({ kind: 'rule', object: t.id, guild: v().guild_id, right, rank })));
    function put_(key, rank, s) { for (const t of things()) if (same(nowAt(t, key), rank, s)) draftsOf(t.id).delete(key); else draftsOf(t.id).set(key, rank); sure = false; sig = ''; paint(); }
    function objects() {
      const o = r.data.over.v, a = r.data.access.v, body = el('div', 'eg-stl jb-body'); if (!o) return L.replaceChildren(C.guildless(r) ? C.homeless() : C.missing(r, ['over'], paint));
      const row = (id, icon, title, sub, on, h) => { const n = draftsOf(id).size, x = C.way('o' + id, icon, title, n ? many(n, 'change') + ' not saved' : sub, go(h), false, n ? 'warning' : null); if (on) { x.classList.add('wr-on'); x.setAttribute('aria-current', 'true'); } return x; };
      body.append(row(o.guild_id, 'guild', 'THE GUILD', 'Members and bank', !sid && !did && !mode, base));
      if (a) { const l = byName(), left_ = new Set(l.filter(gone).map(n => n.player)).size, x = C.way('onames', 'member', 'EVERYONE BY NAME', left_ ? n0(left_) + ' left the guild' : l.length ? many(new Set(l.map(n => n.player)).size, 'person', 'people') : 'Nobody', go(base + '/names'), false, left_ ? 'warning' : null); if (mode === 'names') { x.classList.add('wr-on'); x.setAttribute('aria-current', 'true'); } body.append(x); }
      if (a && a.depot) body.append(row(a.depot.id, 'fleet-tile', 'FLEET DEPOT', a.depot.error ? 'Not read' : 'Prices and power', did === a.depot.id, base + '/' + a.depot.id));
      if (owned().length > 1) { const x = C.way('oall', 'cmd-post', 'ALL ITS STATIONS', 'Set ' + n0(owned().length) + ' at once', go(base + '/stations')); if (mode === 'stations') { x.classList.add('wr-on'); x.setAttribute('aria-current', 'true'); } body.append(x); }
      for (const s of (a && a.stations) || []) body.append(row(s.id, 'cmd-post', K.up(s.name || s.id), s.error ? 'Not read' : s.entry ? 'Entry station' : s.guild_owned ? 'The guild’s station' : 'Owned by ' + (s.owner_name || 'a member'), sid === s.id, base + '/' + s.id));
      if (r.data.access.err) body.append(small(r.data.access.err, 'warning'));
      const sw = el('div', 'gl-swbox'); sw.append(C.switcher(R, o)); L.replaceChildren(sw, C.headline('RIGHTS ON'), body);
    }
    function matrix(x) {
      const every = things(), rows = sid || mode ? [['', STATION.map(q => q[0])]] : did ? [['', DEPOT.map(q => q[0])]] : GROUPS, seen = every.flatMap(t => Object.values(t.rights).flatMap(q => [q.set, q.reach]).concat([...draftsOf(t.id).values()].filter(q => q !== ALL))), s = scale(x, seen), set = maySet(x), body = el('div', 'jb-body gl-body gl-mx'), cols = (lap() ? '112px ' : '168px ') + s.bands.map(() => 'minmax(0,1fr)').join(' ') + (lap() ? ' 38px 64px' : ' 52px 76px');
      const hd = el('div', 'gl-tr gl-th'); hd.style.gridTemplateColumns = cols; hd.append(small('Rank', 'hint'), ...s.bands.map(b => { const c = el('span', 'gl-band'); c.append(small(b.last ? 'All' : b.from === b.to ? String(b.to) : b.from + '-' + b.to), small(b.count === null ? '—' : n0(b.count), 'hint')); return c; }), small(lap() ? 'Who' : 'People', 'hint'), small(lap() ? 'Named' : 'By name', 'hint')); body.append(hd);
      for (const [title, keys] of rows) {
        if (title) body.append((() => { const q = small(title, 'hint'); q.classList.add('gl-grp'); return q; })());
        for (const key of keys) {
          const q = x.rights[key]; if (!q) continue; const next = agreed(key, s), covers = (n, b) => full(n, s) || n >= b.to, all_ = b => every.every(t => covers(nextAt(t, key), b)), moved_ = every.some(t => draftsOf(t.id).has(key)), line_ = el('div', 'gl-tr gl-right' + (pick.right === key ? ' wr-on' : '')), n = at(door('gl-rn', WORD.get(key), () => { pick.right = key; find = { q: '', hits: null, seq: 0 }; sig = ''; paint(); }), 'n' + key); line_.style.gridTemplateColumns = cols; n.title = low(WORD.get(key)); n.append(cut(lap() ? small(WORD.get(key).charAt(0) + WORD.get(key).slice(1).toLowerCase(), moved_ ? 'warning' : null) : K.L(WORD.get(key), moved_ ? 'warning' : null))); line_.append(n);
          s.bands.forEach((b, i) => {
            const on = all_(b), part = !on && every.some(t => nextAt(t, key) >= b.from || full(nextAt(t, key), s)), was = every.every(t => covers(nowAt(t, key), b)), target = b.last ? ALL : b.to, edge = on && (i === s.bands.length - 1 || !all_(s.bands[i + 1])), cell = set ? at(door('gl-cell', WORD.get(key) + ', ' + (b.last ? 'everyone' : 'down to rank ' + b.to), () => { pick.right = key; put_(key, edge ? (i ? s.bands[i - 1].to : 0) : target, s); }), key + i) : el('span', 'gl-cell');
            cell.classList.toggle('gl-on', on); cell.classList.toggle('gl-part', part); cell.classList.toggle('gl-new', on !== was); if (set) cell.setAttribute('aria-pressed', String(on)); cell.append(el('b')); line_.append(cell);
          });
          const c = next === null ? null : reaches(next, s), nm = once(namedWith(x, key)), f = at(door('gl-faces', 'By name: ' + (nm.length ? nm.map(z => z.name || z.player).join(', ') : 'nobody'), () => { pick.right = key; sig = ''; paint(); }), 'b' + key); for (const z of nm.slice(0, 2)) f.append(C.pface(z.player, 20)); if (nm.length > 2) f.append(small('+' + (nm.length - 2), 'hint')); if (!nm.length) f.append(small('Nobody', 'hint'));
          line_.append(small(next === null ? 'Mixed' : !next ? (lap() ? '—' : 'Nobody') : c === null ? low(reachWord(next, s)) : n0(c), next ? null : 'hint'), f); body.append(line_);
        }
      }
      X.swap(M, C.headline(mode ? 'ALL ' + n0(every.length) + ' STATIONS' : sid || did ? K.up(x.name || sid) : C.gname(x.guild_id), set ? small('Press a rank to move a right to it', 'hint') : small('Only its owner may change these', 'warning')), body);
      return s;
    }
    function foot(x, s) {
      const list = changes(), lose = list.filter(c => !full(c.rank, s) && (full(nowOf(c), s) || c.rank < nowOf(c))), rightsOf = l => [...new Set(l.map(c => c.right))], told = mode ? rightsOf(list).map(k1 => { const l = list.filter(c => c.right === k1); return low(WORD.get(k1)) + ' on ' + many(l.length, 'station') + ': ' + low(rankWord(l[0].rank, s)); }) : list.map(c => low(WORD.get(c.right)) + ': ' + low(rankWord(nowOf(c), s)) + ' to ' + low(rankWord(c.rank, s))), wide = list.filter(c => RISKY.has(c.right) && !lose.includes(c)), save = at(button(sure ? 'YES, REVIEW IT' : list.length ? 'SAVE ' + n0(list.length) : 'SAVE', 'primary', () => {
        if (wide.length && !sure) { sure = true; sig = ''; return paint(); }
        sure = false; guarded(ctx, slot, () => review(ctx, x, s, list, { landed: dropAll }))();
      }), 'save'), undo = at(button('DISCARD', 'secondary', () => { dropAll(); sure = false; sig = ''; paint(); }), 'discard'); if (!list.length) { K.disable(save, true); K.disable(undo, true); }
      const w = el('span', 'fr-words'); w.append(small(!list.length ? 'Nothing changed' : told.slice(0, 2).join('. ') + (told.length > 2 ? ', and ' + (told.length - 2) + ' more' : ''), list.length ? null : 'hint'));
      if (list.length) w.append(small(sure ? 'More people could ' + rightsOf(wide).map(k1 => low(WORD.get(k1)).toLowerCase()).join(', ') : lose.length ? 'Somebody loses ' + many(lose.length, 'right') : 'Nobody loses a right', sure || lose.length ? 'destructive' : 'primary'));
      F.replaceChildren(w, K.sp(), undo, save); F.append(slot);
    }
    /* One right: what it lets a player do, its exact rank, and who holds it by name. */
    function detail(x, s) {
      const key = x.rights[pick.right] ? pick.right : Object.keys(x.rights)[0], set = maySet(x), nm = namedWith(x, key), next = agreed(key, s), box = el('div', 'gl-form'), kids = [C.headline(WORD.get(key))], where = z => (z.at ? z.at.id : object());
      for (const d of DOES.get(key) || []) box.append(small(low(d)));
      const mine = held(x, key); box.append(small(mine ? 'You may: ' + { OWNER: 'you own it', 'BY NAME': 'by name', RANK: 'by your rank' }[mine] : 'You may not', mine ? 'primary' : 'hint'));
      if (set) { const row = el('div', 'gl-row'); row.classList.add('gl-wrap'); row.append(small(next === null ? 'Mixed. Set all to' : full(next, s) ? 'Everyone' : next ? 'Down to rank' : 'Nobody by rank'), K.sp(), K.step(full(next, s) ? s.worst : next || 0, WORD.get(key) + ': worst rank that may', q => { const z = Number(q); clearTimeout(slot.t); slot.t = setTimeout(() => { if (ctx.alive()) put_(key, z >= s.worst ? ALL : z, s); }, 350); }, 0, s.worst)); box.append(row); }
      if (mode) { box.append(...things().map(t => { const row = el('div', 'gl-row'), n = nextAt(t, key), w = at(door('gl-who', 'Rights on ' + (t.name || t.id), go(base + '/' + t.id)), 'st' + t.id); w.append(cut(K.L(K.up(t.name || t.id)))); row.append(w, K.sp(), small(low(rankWord(n, s)), draftsOf(t.id).has(key) ? 'warning' : n ? null : 'hint')); return row; })); }
      kids.push(box, C.headline('BY NAME', nm.length ? n0(nm.length) : null)); const list = el('div', 'gl-form');
      for (const z of nm) { const row = el('div', 'gl-row'), p = at(door('gl-who', z.name || z.player, () => Shell.open(z.player, 'guild')), 'w' + z.player); p.append(C.pface(z.player, 24), z.at ? (() => { const q = el('span', 'fr-words'); q.append(cut(K.L(called(z))), cut(small(z.at.name || z.at.id, 'hint'))); return q; })() : cut(K.L(called(z)))); row.append(p, K.sp(), ...(set ? [K.name((lap() ? K.link : (t, f) => button(t, 'secondary', f))('TAKE BACK', guarded(ctx, slot, () => review(ctx, x, s, [{ kind: 'name', object: where(z), player: z.player, right: key, on: false }], { title: 'Take back a right', verb: 'TAKE BACK', tone: 'destructive', done: 'TAKEN BACK' }))), 'Take back from ' + person(z.player, z.name))] : [])); list.append(row); }
      if (!nm.length) list.append(small('Nobody', 'hint'));
      for (const z of once(admins(x)).slice(0, 3)) list.append(small((z.player === (x.me || {}).player ? 'You are' : low(person(z.player, z.name)) + ' is') + ' an admin and may do all of it', 'hint'));
      if (set) {
        const out = el('div', 'gl-form'), hits = () => { out.replaceChildren(...(find.hits === null ? [] : find.hits === 'wait' ? [small('Looking', 'hint')] : find.hits.length ? find.hits.slice(0, 4).map(z => { const row = el('div', 'gl-row'), w = el('span', 'gl-who'), need = things().filter(t => !nm.some(y => y.player === z.id && where(y) === t.id)), has = !need.length; w.append(C.pface(z.id, 24), cut(K.L(person(z.id, z.name)))); row.append(w, K.sp(), has ? small('Has it', 'hint') : at(button('GIVE', 'primary', guarded(ctx, slot, () => review(ctx, x, s, need.map(t => ({ kind: 'name', object: t.id, player: z.id, right: key, on: true })), { who: z.name, title: 'Give a right', verb: 'GIVE', done: 'GIVEN' }))), 'give' + z.id)); return row; }) : [small('Nobody found', 'warning')])); };
        const f = K.entry('Give it to a player by name or id', 'NAME OR ID', find.q, q => { find.q = q.trim(); const n = ++find.seq; clearTimeout(slot.f); if (find.q.length < 2) { find.hits = null; return hits(); } find.hits = 'wait'; hits(); slot.f = setTimeout(() => S.sendLookup(find.q).then(z => (z && z.hits) || [], () => []).then(z => { if (n !== find.seq || !ctx.alive()) return; find.hits = z.filter(y => y.kind === 'player'); P.learn(find.hits.map(y => y.id), hits); hits(); }), 250); }); hits(); list.append(small(mode ? 'Give it by name on every station' : 'Give it by name', 'hint'), f, out);
      }
      kids.push(list); X.swap(T, ...kids); P.learn(nm.map(z => z.player), () => { if (ctx.alive()) { sig = ''; paint(); } });
    }
    /* ── Everyone by name ── */
    function byName() {
      const a = r.data.access.v; if (!a) return []; const d = a.depot && !a.depot.error ? [Object.assign({ depot: true }, a.depot)] : [];
      return [Object.assign({ id: a.guild_id, guild: true }, { names: a.names, rights: a.rights, setter: a.setter }), ...d, ...(a.stations || []).filter(z => !z.error)].flatMap(z => (z.names || []).filter(n => !n.owner && (n.rights.length || n.admin)).map(n => Object.assign({}, n, { at: z })));
    }
    const takes = n => [...(n.admin ? ['admin'] : []), ...n.rights].map(right => ({ kind: 'name', object: n.at.id, player: n.player, right, on: false }));
    function people(a) {
      const all_ = byName(), left_ = all_.filter(gone), l = (only && left_.length ? left_ : all_).slice().sort((p, q) => gone(q) - gone(p) || q.admin - p.admin || (p.rank || 1e9) - (q.rank || 1e9) || Number(p.player.slice(2)) - Number(q.player.slice(2))), s = scale(a, []), body = el('div', 'jb-body gl-body');
      const back = (list, title) => guarded(ctx, slot, () => review(ctx, a, s, list.slice(0, MOST), { title: list.length > MOST ? 'Take back the first ' + MOST + ' of ' + n0(list.length) : title, verb: 'TAKE BACK', tone: 'destructive', done: 'TAKEN BACK', landed: () => { r.get('access', true); } }));
      const on = n => (n.at.guild ? 'The guild' : n.at.depot ? 'Fleet Depot' : n.at.name || n.at.id), may = n => [...(n.admin ? ['Admin'] : []), ...n.rights.map(z => low(WORD.get(z)))].join(', '), brief = n => [...(n.admin ? ['Admin'] : []), ...(n.rights.length > 1 && n.rights.length === Object.keys(n.at.rights || {}).length ? ['every right'] : n.rights.length > (lap() ? 1 : 3) ? [many(n.rights.length, 'right')] : n.rights.map(z => low(WORD.get(z))))].join(', ');
      /* One line for a person, whatever they hold rights on. */
      const byWho = new Map(); for (const n of l) { if (!byWho.has(n.player)) byWho.set(n.player, []); byWho.get(n.player).push(n); } const folk = [...byWho.values()];
      const cols = lap() ? [['Who', 'minmax(0,1.2fr)'], ['May', 'minmax(0,1fr)'], ['', '88px', true]] : [['Who', 'minmax(0,1.2fr)'], ['Rank', '64px'], ['On', 'minmax(0,.9fr)'], ['May', 'minmax(0,1.7fr)'], ['', '84px', true]];
      body.append(...(l.length ? C.table(cols, folk.slice(0, 200).flatMap(all1 => {
        const n = all1[0], where = all1.map(on).join(', '), mine1 = all1.filter(z => maySet(z.at)), each = all1.map(z => (all1.length > 1 ? on(z) + ': ' : '') + may(z)).join('. '), short_ = all1.length > 1 ? many(all1.reduce((k, z) => k + takes(z).length, 0), 'right') : brief(n);
        const w = el('span', 'gl-who'); w.append(C.pface(n.player, 20)); if (lap()) { const y = el('span', 'fr-words'); y.append(cut(K.L(called(n))), cut(small((gone(n) ? 'Left, ' : '') + where, gone(n) ? 'destructive' : 'hint'))); w.append(y); } else w.append(cut(K.L(called(n))));
        const open = all1.length > 1 && wide === n.player, takeOne = z => (maySet(z.at) ? K.name(K.link('TAKE BACK', e => { if (e) { e.preventDefault(); e.stopPropagation(); } back(takes(z), 'Take back rights')(); }, 'destructive'), 'Take back from ' + called(n) + ' on ' + on(z)) : small(''));
        /* On several places: pick which, or all of them. */
        const t = mine1.length && all1.length > 1 && !open ? K.name(K.link('CHOOSE', e => { if (e) { e.preventDefault(); e.stopPropagation(); } wide = n.player; sig = ''; paint(); }), 'Choose which rights of ' + called(n) + ' to take back') : mine1.length ? K.name(K.link(all1.length > 1 ? 'TAKE ALL' : 'TAKE BACK', e => { if (e) { e.preventDefault(); e.stopPropagation(); } back(mine1.flatMap(takes), 'Take back rights')(); }, 'destructive'), 'Take back from ' + called(n) + ' on ' + mine1.map(on).join(', ')) : small('');
        const rank = gone(n) ? small('Left', 'destructive') : small(n.rank ? String(n.rank) : '—', 'hint');
        return [{ key: 'n' + n.player, label: called(n) + ', ' + (gone(n) ? 'left the guild, ' : '') + where + ', ' + each, act: () => Shell.open(n.player, 'guild'), cells: [w, ...(lap() ? [] : [rank, (y => { y.title = where; return y; })(cut(small(where)))]), (() => { const y = cut(small(low(short_))); y.title = each; return y; })(), t] }].concat(open ? all1.map(z => ({ key: 'n' + n.player + z.at.id, label: called(n) + ', ' + on(z) + ', ' + may(z), cells: [lap() ? cut(small(on(z))) : small(''), ...(lap() ? [] : [small(''), cut(small(on(z)))]), (() => { const y = cut(small(may(z))); y.title = may(z); return y; })(), takeOne(z)] })) : []);
      })) : [K.empty('NOBODY HOLDS ONE BY NAME')]));
      if (folk.length > 200) body.append(small('and ' + n0(folk.length - 200) + ' more', 'hint'));
      X.swap(M, C.headline('BY NAME', left_.length ? C.seg([['all', 'All ' + n0(once(all_).length)], ['left', 'Left ' + n0(once(left_).length)]], only ? 'left' : 'all', z => { only = z === 'left'; sig = ''; paint(); }) : all_.length ? many(once(all_).length, 'person', 'people') : null), body);
      F.replaceChildren(slot);
      /* What is worth tidying: rights that outlived a membership, and rights a rank already gives. */
      const mine_ = left_.filter(n => maySet(n.at)), outs = once(mine_), twice = all_.filter(n => maySet(n.at) && !n.admin && n.rank > 0 && n.rights.every(z => n.at.rights[z] && (full(n.at.rights[z].reach, s) || n.at.rights[z].reach >= n.rank))), box = el('div', 'gl-form');
      for (const n of outs.slice(0, 6)) { const list = mine_.filter(z => z.player === n.player), c = list.flatMap(takes), row = el('div', 'gl-row gl-wrap gl-tidy'), w = el('span', 'fr-words'); w.append(cut(K.L(called(n))), small('Left with ' + many(c.length, 'right'), 'warning')); row.append(w, K.sp(), at(button('TAKE BACK', 'secondary', back(c, 'Take back rights')), 't' + n.player)); box.append(row); }
      if (outs.length > 1) { const c = mine_.flatMap(takes); box.append(at(button(c.length > MOST ? 'TAKE BACK THE FIRST ' + MOST : 'TAKE BACK ALL ' + n0(c.length), 'destructive', back(c, 'Take back from everyone who left')), 'tall')); }
      if (twice.length) { const row = el('div', 'gl-row gl-wrap gl-tidy'), w = el('span', 'fr-words'); w.append(K.L('RANK GIVES IT TOO'), cut(small(many(once(twice).length, 'person', 'people'), 'hint'))); row.append(w, K.sp(), at(button('LEAVE IT TO RANK', 'secondary', back(twice.flatMap(takes), 'Leave it to rank')), 'twice')); box.append(row); }
      if (!box.childNodes.length) box.append(small(all_.length ? 'Everyone here is a member' : 'Nobody', 'hint'));
      X.swap(T, C.headline('WORTH DOING'), box); P.learn(l.slice(0, 40).map(n => n.player), () => { if (ctx.alive()) { sig = ''; paint(); } });
    }
    function paint() {
      if (!ctx.alive()) return; const x = v(), e = sid ? src.data.v : r.data.access, k_ = [r.data.over.at, r.data.access.at, e.at, pick.right, JSON.stringify(things().map(t => [...draftsOf(t.id)])), sure, only, lap()].join('|'); if (k_ === sig) return; sig = k_;
      objects(); F.hidden = right.hidden = !x; mid.hidden = C.guildless(r); if (!x && mode && r.data.access.v) return M.replaceChildren(C.headline('ALL STATIONS'), K.empty('THE GUILD OWNS NO STATION')); if (!x && did && r.data.access.v) return M.replaceChildren(C.headline('FLEET DEPOT'), small((r.data.access.v.depot || {}).error || 'Its rights were not returned.', 'warning')); if (!x) return M.replaceChildren(C.missing(sid ? src : r, [sid ? 'v' : 'access'], paint)); if (mode === 'names') return people(x); const s = matrix(x); foot(x, s); detail(x, s);
    }
    r.follow(ctx, ['over', 'access'], paint); if (src) src.follow(ctx, ['v'], paint); ctx.cleanup(() => { clearTimeout(slot.t); clearTimeout(slot.f); });
  };

  window.ConsoleAccess = { station, KEYS, scale, reachWord };
})();
