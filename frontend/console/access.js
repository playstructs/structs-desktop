/* Structs Desktop — Access: who may do what on a guild and on its substations.
 *
 *   #guild/access[/0-N]                 one bar for each right, reaching down the ranks as far as it goes
 *   …/stations                          the same rights on every station of the guild, and one set put on all of them
 *   …/names                             who holds a right by name, and who still does after leaving
 *   …/right/<key>                       one right: exactly who it reaches, and how
 *   …/give[/1-N]                        giving one by name (…/player/1-N: the player's page, GUILD tab — room-guild.js)
 *   #energy/stations/4-N/access         a station's own
 *
 * A bar is moved by pressing a rank; what is moved waits, across the first two pages, until it is reviewed, and goes out
 * under one signature. Every figure and refusal is the app's reading of the chain (access.rs). POST A RALLY, DIRECT THE
 * CLUSTER and PUBLISH A PLAN are the guild's own thresholds (guild_command.rs), kept apart and sent after it.
 * Names are other players' text: text nodes only.
 */
(function () {
  'use strict';
  const K = window.Kit, S = window.ConsoleServices, Shell = window.Shell;
  const PID = /^1-\d{1,9}$/, GID = /^0-\d{1,9}$/, ALL = 'all';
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
  const LADDER = [['rally', 'POST A RALLY'], ['direct', 'DIRECT THE CLUSTER'], ['publish', 'PUBLISH A PLAN']];
  const G_RIGHTS = GUILD.filter(Boolean), WORD = new Map([...G_RIGHTS, ...STATION, ...LADDER].map(r => [r[0], r[1]])), KEYS = new Set(G_RIGHTS.map(r => r[0]));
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
    if (mine && mine.rights.includes(key)) return 'BY NAME';
    if (me.member && me.rank > 0 && r.reach >= me.rank) return 'RANK';
    return null;
  }
  const maySet = v => !!(v.setter && v.setter.held);
  const signer = v => (v.setter && v.setter.held ? (v.setter.id === (v.me || {}).player ? 'YOU' : K.up(v.setter.label || v.setter.id)) : null);
  const namedWith = (v, key) => (v.names || []).filter(n => !n.owner && n.rights.includes(key));
  const admins = v => (v.names || []).filter(n => n.admin && !n.owner);

  /* ── The ticket ─────────────────────────────────────────────────────────── */
  const placeOf = (v, id) => (id === v.guild_id ? null : (v.stations || []).find(x => x.id === id) || (v.id === id ? v : { id }));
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
      else if (e.kind === 'name') rows.push([person(e.player, e.name) + (at ? ' · ' + at : ''), (e.on ? 'GETS ' : 'LOSES ') + right, e.on ? 'primary' : 'warning']);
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

  /* ── Guild ▸ Access ─────────────────────────────────────────────────────── */
  function make(h) {
    const { readGuild, guildSwitch, scope } = h;

    function guild(ctx, R) {
      const page = ['stations', 'names', 'give', 'right'].includes(R.rest[0]) ? R.rest[0] : 'guild', arg = R.rest[1];
      ctx.load(async () => {
        const g = await readGuild(R.gid);
        const roster = page === 'right' || page === 'give' ? settle(S.guildMembers(g.guild_id)) : { v: null };
        const [v, cmd, m, one] = await Promise.all([S.access(g.guild_id), page === 'guild' ? settle(S.guildCommand(g.guild_id)) : { v: null }, roster, page === 'give' && PID.test(arg || '') ? settle(S.accessPlayer(g.guild_id, arg)) : { v: null }]);
        if (!v || v.ok !== true || v.guild_id !== g.guild_id) throw Error('Access was not returned.');
        return { g, v, ladder: ladderOf(cmd.v, v), m: m.v && Array.isArray(m.v.members) ? m.v.members : null, one };
      }, d => ({ guild: bars, stations, names, give, right })[page](ctx, R, d, arg), 'READING ACCESS');
    }
    /* The guild's own thresholds; its owner's to set. */
    function ladderOf(cmd, v) {
      const l = cmd && cmd.ladder;
      if (!l || LADDER.some(([k]) => !Number.isInteger(l[k]))) return null;
      return { now: l, mine: !!(cmd.me && cmd.me.rights && cmd.me.rights.set_ladder === true && cmd.owner === v.me.player) };
    }
    const to = (R, ...rest) => scope('access', R, ...rest);
    /* C3: a player is opened on their ONE page, GUILD tab, in place (their rank and rights are edited there). */
    const theirPage = id => () => Shell.open(id, 'guild');
    function scaleOf(d) {
      const at = [];
      for (const x of [d.v, ...(d.v.stations || [])]) for (const r of Object.values(x.rights || {})) at.push(r.set, r.reach);
      if (d.ladder) for (const [k] of LADDER) at.push(d.ladder.now[k]);
      for (const n of draftsOf(d.v.guild_id).values()) if (n !== ALL) at.push(Number(n));
      return scale(d.v, at);
    }
    const draftList = (v, all) => [...all].filter(([k]) => !k.startsWith('ladder|')).map(([k, rank]) => { const [object, right] = k.split('|'); return { kind: 'rule', object, guild: v.guild_id, right, rank }; });
    function ladderDraft(d, all) {
      const next = { rally: 0, direct: 0, publish: 0 }; let any = false;
      if (!d.ladder) return null;
      for (const [k] of LADDER) { const n = all.get('ladder|' + k); next[k] = n === undefined ? d.ladder.now[k] : n; any = any || next[k] !== d.ladder.now[k]; }
      return any ? { before: d.ladder.now, next } : null;
    }
    /* The head of every page here: the guild, and what is moved but not signed. */
    function headOf(ctx, R, d, s, slot, on, redraw) {
      const all = draftsOf(d.v.guild_id), n = all.size;
      const acts = n ? [K.sp(), K.L(few(n, 'CHANGE'), 'accent'), K.btn('DISCARD', 'secondary', () => { all.clear(); redraw(); }), K.btn('REVIEW', 'primary', guarded(ctx, slot, () => review(ctx, d.v, s, draftList(d.v, all), { ladder: ladderDraft(d, all), landed: () => { for (const k of [...all.keys()]) if (!k.startsWith('ladder|')) all.delete(k); }, after: () => { all.clear(); ctx.refresh(); } })))] : [];
      const badge = d.v.me.owner || (d.g.founder && d.g.owner === d.g.founder.id) ? K.B('OWNER', 'solid') : maySet(d.v) ? K.B('ADMIN', 'solid') : d.v.me.rank ? K.B('RANK ' + d.v.me.rank) : null;
      const people = new Set(named(d.v).map(x => x.player)).size, st = d.v.stations.length;
      const by = signer(d.v), gate = by ? null : K.L('SET BY ' + person(d.v.owner, d.v.owner_name) + (admins(d.v).length ? ' AND ' + few(admins(d.v).length, 'ADMIN') : ''), 'hint');
      return [guildSwitch(R, d.g, [], badge, ...acts),
        K.row(K.chip('THE GUILD', on === 'guild', to(R)), K.chip('STATIONS ' + st, on === 'stations', to(R, 'stations')), K.chip('BY NAME ' + people, on === 'names', to(R, 'names')), K.sp(), gate || (on === 'names' ? K.link('GIVE A RIGHT', to(R, 'give'), 'primary') : K.link(few(admins(d.v).length, 'ADMIN'), to(R, 'names'))))];
    }
    const bump = (d, s, key, now, n, redraw) => { const all = draftsOf(d.v.guild_id); if (same(now, n, s)) all.delete(key); else all.set(key, n); redraw(); };

    function bars(ctx, R, d) {
      const box = K.col(), slot = K.col(), v = d.v; box.classList.add('sx-gap'); box.style.alignSelf = 'stretch';
      function draw() {
        const s = scaleOf(d), all = draftsOf(v.guild_id), set = maySet(v), rows = [];
        for (const r of GUILD) {
          if (!r) { rows.push(K.el('div', 'ac-rule')); continue; }
          const [key, name] = r, x = v.rights[key], k = v.guild_id + '|' + key, draft = all.get(k), mine = held(v, key);
          rows.push(bar({ key, name, tone: set ? null : mine ? 'primary' : 'hint', href: to(R, 'right', key), now: draft === undefined ? x.reach : x.set, next: draft, limited: draft === undefined && x.reach !== x.set, named: namedWith(v, key).length, namedTo: to(R, 'right', key), s, move: set ? n => bump(d, s, k, x.set, n, draw) : null }));
        }
        if (d.ladder) {
          rows.push(K.el('div', 'ac-rule'));
          for (const [key, name] of LADDER) {
            const k = 'ladder|' + key, now = d.ladder.now[key], draft = all.get(k);
            /* These run from 1 to 101 and are never nobody. */
            rows.push(bar({ key, name, now, next: draft, named: null, s, move: d.ladder.mine ? n => bump(d, s, k, now, Math.max(1, Math.min(101, n === ALL ? s.worst : n)), draw) : null }));
          }
        }
        const grid = K.col(bandsHead(s), ...rows); grid.classList.add('ac-grid');
        K.put(box, ...headOf(ctx, R, d, s, slot, 'guild', draw), slot, v.ranks ? null : K.alert('MEMBERS ARE STILL LOADING', 'warning'), grid,
          set ? null : youMay(v, GUILD.filter(Boolean)));
      }
      draw();
      return box;
    }
    /* For somebody who cannot change it: what they may do here, and who could give them the rest. */
    function youMay(v, list) {
      const has = list.filter(r => held(v, r[0])), how = r => { const x = held(v, r[0]); return x === 'RANK' ? rankWord(v.rights[r[0]].reach, scale(v, [])) : x; };
      return K.grid(G2, K.sec('YOU MAY · ' + has.length, ...(has.length ? has.map(r => K.kv(r[1], how(r), 'primary')) : [K.empty(v.me.member ? 'NOTHING HERE YET' : 'NOT YOUR GUILD')])), giver(v));
    }
    function giver(v) {
      const owner = v.answers || v.owner, oname = v.answers_name || v.owner_name;
      return K.sec('WHO CAN GIVE IT', K.tight(who(owner, oname), K.sp(), K.L('OWNER', 'hint'), talk(owner, oname)), ...admins(v).slice(0, 4).map(n => K.tight(who(n.player, n.name), K.sp(), K.L('ADMIN', 'hint'), talk(n.player, n.name))));
    }

    function stations(ctx, R, d) {
      const box = K.col(), slot = K.col(), v = d.v; box.classList.add('sx-gap'); box.style.alignSelf = 'stretch';
      function draw() {
        const s = scaleOf(d), all = draftsOf(v.guild_id), own = v.stations.filter(x => x.guild_owned && maySet(x) && !x.error);
        const cell = (x, key) => { if (x.error) return K.L('—', 'hint'); const k = x.id + '|' + key, draft = all.get(k), r = x.rights[key].reach; return draft === undefined ? K.L(reachWord(r, s), !r ? 'hint' : full(r, s) ? 'warning' : null) : K.L(reachWord(draft, s), 'accent'); };
        const table = v.stations.length ? K.table([['STATION', 30], ['OWNER', 16], ['CONNECT', 13], ['GIVE', 11], ['CAP', 11], ['CLOSE', 11], ['NAMED', 8]], v.stations.map(x => [
          K.tight(K.L(K.up(x.name || x.id), 'accent'), x.name ? K.L(x.id, 'hint') : null, x.entry ? K.B('ENTRY', 'solid') : null), x.guild_owned ? 'GUILD' : K.L(K.up(x.owner_name || x.owner), 'hint'),
          cell(x, 'connect'), cell(x, 'give'), cell(x, 'cap'), cell(x, 'close'), x.error ? '—' : String(x.names.filter(n => !n.owner).length)]),
          { onRow: i => Shell.go('#energy/stations/' + v.stations[i].id + '/access'), label: 'Who may do what on each station' }) : K.empty('THE GUILD HAS NO STATIONS');
        const steps = [0, ...s.bands.slice(0, -1).map(b => b.to), ALL];
        const pick = ([key, name]) => {
          /* Lit when every one of them says the same, as it stands or as it is moved. */
          const now = own.map(x => { const n = all.get(x.id + '|' + key); return n === undefined ? x.rights[key].set : n; });
          const row = K.row(K.L(name), K.sp(), ...steps.map(n => K.name(K.chip(reachWord(n, s), now.every(x => same(x, n, s)), () => { for (const x of own) { const k = x.id + '|' + key; if (same(x.rights[key].set, n, s)) all.delete(k); else all.set(k, n); } draw(); }), name + ': ' + rankWord(n, s).toLowerCase() + ' on every station')));
          row.classList.add('ac-set'); row.dataset.right = key;
          return row;
        };
        K.put(box, ...headOf(ctx, R, d, s, slot, 'stations', draw), slot, ...v.stations.filter(x => x.error).slice(0, 1).map(x => K.alert(K.up(x.id + ' could not be read'), 'warning')), table,
          own.length ? K.sec(own.length === 1 ? "SET ON THE GUILD'S STATION" : "SET ON ALL " + own.length + " OF THE GUILD'S", ...STATION.slice(0, 4).map(pick)) : null);
      }
      draw();
      return box;
    }

    /* Everyone who holds something by name, on the guild and on each of its stations. */
    const places = v => [Object.assign({ id: v.guild_id, guild: true }, { names: v.names, rights: v.rights, setter: v.setter }), ...v.stations.filter(x => !x.error)];
    const named = v => places(v).flatMap(x => (x.names || []).filter(n => !n.owner).map(n => Object.assign({ at: x }, n)));
    const gone = n => n.rank == null && !n.rank_unread;
    const byRank = n => n.rank > 0 && !n.admin && n.rights.length > 0 && n.rights.every(k => n.at.rights[k] && n.at.rights[k].reach >= n.rank);
    const takeBack = (n, only) => (only || [...(n.admin ? ['admin'] : []), ...n.rights]).map(right => ({ kind: 'name', object: n.at.id, player: n.player, right, on: false }));
    const atWord = n => (n.at.guild ? 'GUILD' : K.up(n.at.name || n.at.id));
    const mayText = n => [...(n.admin ? ['ADMIN'] : []), ...n.rights.map(k => WORD.get(k))].join(', ');

    function names(ctx, R, d) {
      const v = d.v, s = scaleOf(d), slot = K.col(), rows = named(v).sort((a, b) => (gone(b) - gone(a)) || (b.admin - a.admin));
      const left = rows.filter(n => gone(n) && maySet(n.at) && (n.rights.length || n.admin)), twice = rows.filter(n => byRank(n) && maySet(n.at));
      const act = (list, title) => guarded(ctx, slot, () => review(ctx, v, s, list, { title, verb: 'TAKE BACK', tone: 'destructive', done: 'TAKEN BACK' }));
      const table = rows.length ? K.table([['PLAYER', 25], ['RANK', 8], ['ON', 17], ['MAY', 33], ['', 17]], rows.map(n => [
        who(n.player, n.name, theirPage(n.player)), n.rank == null ? '—' : String(n.rank), K.L(atWord(n)),
        (l => { l.classList.add('sx-whole'); return l; })(K.L(mayText(n) || 'NOTHING THAT COUNTS', mayText(n) ? null : 'hint')),
        K.tight(gone(n) ? K.B('NOT A MEMBER', 'destructive') : byRank(n) ? K.B('BY RANK TOO') : null)]), { label: 'Rights held by name', onRow: i => Shell.open(rows[i].player, 'guild') }) : K.empty('NOBODY HOLDS ONE BY NAME');
      table.classList.add('ac-names');
      const tidy = (n, text, run) => K.row(K.ic('alert', 'sm', 'text-warning'), K.L(text), K.sp(), K.link('TAKE BACK', run, 'destructive'));
      const outs = [...new Set(left.map(n => n.player))];
      return [...headOf(ctx, R, d, s, slot, 'names', () => ctx.refresh()), slot, table,
        outs.length || twice.length ? K.sec('WORTH DOING', ...outs.slice(0, 4).map(id => { const mine = left.filter(n => n.player === id); return tidy(id, person(id, mine[0].name) + ' IS NOT A MEMBER AND HAS ' + few(mine.reduce((n, x) => n + x.rights.length + (x.admin ? 1 : 0), 0), 'RIGHT'), act(mine.flatMap(n => takeBack(n)), 'Take back rights')); }),
          twice.length ? tidy(null, few(twice.length, 'PLAYER') + (twice.length === 1 ? ' HAS' : ' HAVE') + ' BY NAME WHAT THEIR RANK GIVES', act(twice.flatMap(n => takeBack(n)), 'Leave it to rank')) : null) : null];
    }

    /* One right: who it reaches, how far down, and by name. */
    function right(ctx, R, d, key) {
      const v = d.v, def = G_RIGHTS.find(r => r[0] === key);
      if (!def) return K.empty('NO SUCH RIGHT');
      const x = v.rights[key], slot = K.col(), set = maySet(v), s = scaleOf(d), list = K.col(), side = K.col();
      let rank = full(x.set, s) ? ALL : x.set;
      const go = K.btn('REVIEW', 'primary', guarded(ctx, slot, () => review(ctx, v, s, [{ kind: 'rule', object: v.guild_id, guild: v.guild_id, right: key, rank }], { after: () => Shell.go(to(R)) })), true);
      function draw() {
        const n = reaches(rank, s), on = (d.m || []).filter(m => m.rank > 0 && (rank === ALL || m.rank <= rank)).sort((a, b) => a.rank - b.rank || Number(a.player_id.slice(2)) - Number(b.player_id.slice(2)));
        const chips = K.chips(...[0, ...s.bands.slice(0, -1).map(b => b.to), ALL].map(k => K.chip(reachWord(k, s), same(rank, k, s), set ? () => { rank = k; draw(); } : null)));
        const stepper = set && rank !== ALL ? K.row(K.L('1 TO'), K.step(rank, 'Worst rank that holds it', k => { rank = k; paint(); }, 0, s.worst), K.sp(), K.L(n == null ? '—' : few(n, 'PLAYER'), 'primary')) : K.kv('REACHES', rankWord(rank, s) + (n == null ? '' : ' · ' + few(n, 'PLAYER')), 'primary');
        K.put(list, K.sec('BY RANK', stepper, chips, ...on.slice(0, 7).map(m => K.tight(who(m.player_id, m.name, theirPage(m.player_id)), K.sp(), K.L('RANK ' + m.rank + (m.player_id === v.me.player ? ' · YOU' : ''), 'hint'))), on.length > 7 ? K.L(few(on.length - 7, 'OTHER'), 'hint') : null, d.m ? null : K.L('MEMBERS NOT READ', 'warning')));
        paint();
      }
      function paint() { K.disable(go, same(rank, x.set, s)); go.textContent = same(rank, x.set, s) ? 'REVIEW' : 'SET ' + reachWord(rank, s); }
      const by = namedWith(v, key), sold = Number(v.sold_to) || 0;
      const forSale = !sold ? ['NOBODY CAN BUY THIS', 'hint'] : x.reach >= sold ? ['RANK ' + sold + ' IS SOLD, AND HAS THIS', 'warning'] : ['THE RANKS SOLD DO NOT HAVE IT', 'hint'];
      K.put(side, K.sec('WHAT IT LETS THEM DO', ...def[2].map(t => K.whole(t)), key === 'mint' ? K.whole('NEEDS SPEND THE TREASURY TOO', x.reach !== x.set ? 'warning' : 'hint') : key === 'entry' ? K.whole('NEEDS CONNECT ON THAT STATION TOO', 'hint') : null,
        key === 'members' && v.invites === 'member' ? K.whole('ANY MEMBER MAY INVITE ALREADY', 'warning') : null, key === 'members' && v.requests === 'member' ? K.whole('ANY MEMBER MAY ADMIT ALREADY', 'warning') : null), K.sec('RANKS FOR SALE', K.whole(forSale[0], forSale[1])));
      draw();
      return [K.row(K.back('ACCESS', to(R)), K.L(def[1])), K.grid('minmax(0, 1fr) 250px', K.stack(list, K.sec('BY NAME · ' + by.length, ...by.slice(0, 8).map(n => K.tight(who(n.player, n.name, theirPage(n.player)), K.sp(), K.L(gone(n) ? 'NOT A MEMBER' : n.rank ? 'RANK ' + n.rank : '', gone(n) ? 'destructive' : 'hint'),
        set ? K.name(K.link('TAKE BACK', guarded(ctx, slot, () => review(ctx, v, s, [{ kind: 'name', object: v.guild_id, player: n.player, right: key, on: false }], { title: 'Take back a right', verb: 'TAKE BACK', tone: 'destructive', done: 'TAKEN BACK' })), 'destructive'), 'Take back from ' + person(n.player, n.name)) : null)),
        set ? K.tight(K.link('GIVE IT TO A PLAYER', to(R, 'give'))) : by.length ? null : K.empty('NOBODY'))), side), slot, set ? K.row(K.sp(), K.btn('CANCEL', 'secondary', to(R)), go) : giver(v)];
    }

    /* Giving one by name, with how far the ranks already take it beside it. */
    function give(ctx, R, d, id) {
      const v = d.v, s = scaleOf(d), slot = K.col(), list = places(v).filter(maySet);
      if (!list.length) return [K.row(K.back('BY NAME', to(R, 'names')), K.L('GIVE A RIGHT')), giver(v)];
      const first = d.one && d.one.v;
      let to_ = first ? { player: first.player, name: first.name, rank: first.rank } : null, at = list[0];
      const ticks = new Set(), whom = K.col(), may = K.col(), ranked = K.col(), hits = K.col(), go = K.btn('REVIEW', 'primary', guarded(ctx, slot, () => review(ctx, v, s, [...ticks].map(r => ({ kind: 'name', object: at.id, player: to_.player, right: r, on: true })), { title: 'Give a right', verb: 'GIVE', done: 'GIVEN', after: () => Shell.go(to(R, 'names')) })), true);
      const sure = () => K.disable(go, !to_ || !ticks.size);
      const take = m => { to_ = m; draw(); };
      function find(q) {
        const t = q.trim().toLowerCase(), m = t ? (d.m || []).filter(x => (String(Shell.named(x.name, x.player_id) || '') + ' ' + x.player_id).toLowerCase().includes(t)).slice(0, 5) : [];
        K.put(hits, ...m.map(x => K.tight(K.link(person(x.player_id, x.name), () => take({ player: x.player_id, name: x.name, rank: x.rank })), K.L(x.player_id + ' · RANK ' + x.rank, 'hint'))),
          PID.test(t) && !m.some(x => x.player_id === t) ? K.tight(K.link(K.up(t), () => S.accessPlayer(v.guild_id, t).then(x => take(x), e => K.put(hits, K.alert(K.up(words(e)), 'warning')))), K.L('NOT A MEMBER', 'warning')) : null);
      }
      function draw() {
        K.put(whom, to_ ? K.sec('TO', K.tight(who(to_.player, to_.name), K.sp(), K.L(to_.rank ? 'RANK ' + to_.rank : 'NOT A MEMBER', to_.rank ? 'hint' : 'warning'), K.link('CHANGE', () => take(null)))) : K.sec('TO', K.entry('Find a member', 'NAME OR ID', '', find), hits));
        const defs = at.guild ? G_RIGHTS : STATION, has = to_ ? (at.names || []).find(n => n.player === to_.player) : null, sel = K.el('select', 'sui-text-label en-pick');
        for (const x of list) { const o = K.el('option', null, x.guild ? 'THE GUILD' : K.up((x.name ? x.name + ' ' : '') + x.id)); o.value = x.id; sel.append(o); }
        sel.value = at.id; sel.setAttribute('aria-label', 'On what'); sel.addEventListener('change', () => { at = list.find(x => x.id === sel.value); ticks.clear(); draw(); });
        const one = ([key, name]) => { const got = has && (key === 'admin' ? has.admin : has.rights.includes(key)), c = K.chk(name, got || ticks.has(key), on => { if (on) ticks.add(key); else ticks.delete(key); sure(); warn(); }); if (got) c.querySelector('input').disabled = true; c.dataset.right = key; return c; };
        const note = K.col(), warn = () => K.put(note, ticks.has('admin') ? K.alert(at.guild ? 'AN ADMIN CAN CHANGE THE OWNER' : 'AN ADMIN CAN GIVE THESE TO OTHERS', 'warning') : null);
        K.put(may, K.sec('ON', sel), K.sec('THEY MAY', K.grid(2, ...defs.map(one), one(['admin', 'ADMIN'])), note));
        K.put(ranked, K.sec('BY RANK ALREADY', ...defs.filter(r => at.rights[r[0]].reach).slice(0, 6).map(r => K.kv(r[1], rankWord(at.rights[r[0]].reach, s), to_ && to_.rank && at.rights[r[0]].reach >= to_.rank ? 'primary' : null)),
          defs.some(r => at.rights[r[0]].reach) ? null : K.empty('NOTHING'), K.tight(K.sp(), K.link('SET BY RANK', at.guild ? to(R) : '#energy/stations/' + at.id + '/access'))));
        sure();
      }
      draw();
      return [K.row(K.back('BY NAME', to(R, 'names')), K.L('GIVE A RIGHT')), K.grid('260px minmax(0, 1fr)', K.stack(whom, ranked, slot, K.row(K.sp(), K.btn('CANCEL', 'secondary', to(R, 'names')), go)), may)];
    }

    return { guild };
  }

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
            K.sec('WHOSE IT IS', K.kv('OWNER', K.up(v.owner_name || v.owner)), v.guild_owned ? K.tight(K.L('RUN BY', 'hint'), K.sp(), who(answers, v.answers_name)) : null, signer(v) ? K.kv('SIGNS', signer(v)) : null, K.L('THE OWNER MAY DO ALL OF IT', 'hint'), v.guild_owned ? K.tight(K.link("ALL THE GUILD'S STATIONS", '#guild/access/' + v.owner + '/stations')) : null)));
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

  /* ── For a dossier: a few lines, and the way in ─────────────────────────── */
  /* Filled when read: the page never waits for it. */
  function lines(id) {
    const g = GID.test(id), box = K.col(); box.classList.add('ac-dossier');
    const href = g ? '#guild/access/' + id : '#energy/stations/' + id + '/access';
    K.put(box, K.loading('READING'));
    (g ? S.access(id) : S.accessStation(id)).then(v => {
      const defs = g ? G_RIGHTS : STATION.slice(0, 4), s = scale(v, []), mine = defs.filter(r => held(v, r[0]));
      const top = g ? ['members', 'spend', 'power'] : ['connect', 'give', 'cap'];
      K.put(box, ...top.map(k => K.kv(k === 'spend' ? 'SPEND TREASURY' : k === 'give' ? 'GIVE ITS POWER' : k === 'connect' ? 'CONNECT' : WORD.get(k), rankWord(v.rights[k].reach, s), full(v.rights[k].reach, s) ? 'warning' : v.rights[k].reach ? null : 'hint')), K.kv('BY NAME', String((v.names || []).filter(n => !n.owner).length)),
        K.kv('YOU MAY', v.me.owner ? 'ALL OF IT' : mine.length ? mine.length + ' OF ' + defs.length : 'NOTHING', v.me.owner || mine.length ? 'primary' : 'hint'), K.tight(K.sp(), K.link('ACCESS', href)));
    }, () => K.put(box, K.L('NOT READ', 'warning'), K.tight(K.sp(), K.link('ACCESS', href))));
    return box;
  }

  window.ConsoleAccess = { make, station, lines, KEYS, scale, reachWord };
})();
