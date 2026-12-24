/* Structs Desktop — Work: the proof queue, the Cluster, the hash engine.
 *
 * Routes (the root is `cluster`, the rail calls it WORK):
 *   #cluster                         the first tab, the proof queue (what the rail's WORK opens)
 *   #cluster/queue                   proof queue
 *   #cluster/cluster                 the Cluster
 *   #cluster/queue/proof/<id>        one proof, its whole life (HASHING ▸ SOLVED ▸ SUBMITTED ▸ ACCEPTED/REFUSED), SUBMIT NOW
 *                                    (#cluster/queue/task/<id> is the same page)
 *   #cluster/queue/finished          held proofs (why, SUBMIT NOW, SUBMIT ALL), refusals, the solve record
 *   #cluster/queue/solved/<n>        one solved proof from the record, on the same page
 *   #cluster/cluster/grants          who may send proofs for whom: the four hash rights by name or by rank (also #cluster/grants)
 *   #cluster/cluster/links[/<room>]  contributions, and what one would take now
 *   #cluster/cluster/bounty[/<room>] bounty terms, what is owed, settle
 *   #cluster/engine                  hash engine
 *
 * A difficulty has two units and the backend names both: the leading-zero bar
 * (`current_difficulty`, drawn as ZEROS) and the decay range in blocks
 * (`range`, drawn as RANGE; a build or a raid eases over it). A mine or a refine
 * step has no range: its bar is the same all day. They are never mixed here.
 */
(function () {
  'use strict';
  const K = window.Kit, Shell = window.Shell, S = window.ConsoleServices;
  const OBJ = /^\d{1,2}-\d{1,9}$/, PLAYER = /^1-\d{1,9}$/;
  const ui = { scope: 'active', rows: 40, everyone: false, solved: 25 };
  /* Cluster members listed before ALL: five rows leave the room's actions in view at the smallest window. */
  const CREW_ROWS = 5;

  /* ── Small pieces ────────────────────────────────────────────────────── */
  const val = r => (r && r.status === 'fulfilled' ? r.value : null);
  const why = r => String((r && r.reason && (r.reason.message || r.reason)) || 'Unavailable');
  const fin = v => v != null && v !== '' && Number.isFinite(Number(v));
  const count = v => (fin(v) ? Number(v).toLocaleString('en-US') : '—');
  const mhs = v => (fin(v) ? Number(v).toFixed(1) + ' MH/S' : '—');
  /* A bar of leading zeros, with its noun in the right number: "1 ZERO", "7 ZEROS". */
  const zeros = v => (fin(v) ? count(v) + (Number(v) === 1 ? ' ZERO' : ' ZEROS') : '—');
  /* ONE rate for an engine's day of solves, on every screen (D3: the same GPU read 55.7 MH/S on Queue and Finished
     and 20.0 MH/S on Engine). The record carries two figures: the median of each solve's own rate
     (`median_grind_hps`) and all the hashes over all the time (`est_hashrate_hps`). A solve shorter than 100 ms
     cannot measure its own rate (the timer quantises: hasher/tuner.rs MIN_MEASURABLE_MS, where the same figure is
     refused as a reading), so for an engine whose median solve is that short the rate is hashes over time; for
     longer solves it is the median of the solves' own. */
  const MEASURABLE_MS = 100;
  function solveRate(s) {
    const own = s && fin(s.median_grind_hps) && Number(s.median_grind_hps) > 0 ? Number(s.median_grind_hps) : null, sum = s && fin(s.est_hashrate_hps) && Number(s.est_hashrate_hps) > 0 ? Number(s.est_hashrate_hps) : null;
    const measured = s && fin(s.median_duration_ms) && Number(s.median_duration_ms) >= MEASURABLE_MS;
    const v = measured ? (own != null ? own : sum) : sum;
    return v == null ? '—' : (v / 1e6).toFixed(1) + ' MH/S';
  }
  /* A reading whose label is never cut: the label on its own line, the value whole under it. */
  function over(k, v, t) {
    const val = v && v.nodeType ? v : K.whole(v == null ? '—' : v, t), c = K.col(K.L(k, 'hint'), val);
    c.classList.add('wk-over');
    return c;
  }  /* An amount of an asset, as a node: Alpha (which arrives in μAlpha) by K.alpha, any other by its name. */
  const denomName = d => (d === 'ualpha' ? 'MICRO ALPHA' : K.up(String(d || '').replace(/^uguild\./, 'guild token ')));
  /* Alpha is a reading (the exact figure on its title); a ticket's rows pass exact. */
  function amt(v, denom, t, exact) {
    if (!fin(v)) return K.L('—', t);
    const x = Number(v);
    return denom === 'ualpha' ? K.grams(v, t, exact ? { exact: true } : null) : K.L(x.toLocaleString('en-US', { maximumFractionDigits: 6 }) + ' ' + K.up(denom || ''), t);
  }
  /* How long a solve took: under a minute to the tenth of a second, then the one way time is written. */
  function dur(ms) {
    if (!fin(ms)) return '—';
    const n = Number(ms);
    if (n < 1000) return Math.round(n) + ' MS';
    if (n < 60000) return (n / 1000).toFixed(1) + ' S';
    return K.span(n / 1000);
  }
  /* The engine writes how long a proof has left as "12m" or "3h 10m": said the way the Console says time
     (a bare M is millions). Anything else it writes is shown as it came. */
  function eta(text) {
    const m = /^\s*(?:(\d+)\s*d)?\s*(?:(\d+)\s*h)?\s*(?:(\d+)\s*m)?\s*(?:(\d+)\s*s)?\s*$/i.exec(String(text == null ? '' : text));
    if (!m || !m[0].trim()) return K.up(text || '—');
    return K.span((Number(m[1]) || 0) * 86400 + (Number(m[2]) || 0) * 3600 + (Number(m[3]) || 0) * 60 + (Number(m[4]) || 0));
  }
  function person(id, name) {
    if (!id) return K.L('—', 'hint');
    /* While names are hidden (M-22) another player is their id alone. */
    const label = K.up(PLAYER.test(id) ? Shell.named(name && name !== id ? name : id, id) : name && name !== id ? name : id);
    if (!PLAYER.test(id)) return K.L(label);
    const a = K.link(label, () => Shell.dossier(id));
    a.classList.add('el'); a.title = id;
    /* X3: an id no read named ("1-4384" on a solve record) is named by the same card read Energy uses (energy-grid.js
       ConsoleGrid.named: matrix_refs, eight to a call, each id asked once), renamed in place when it arrives. */
    if (!(name && name !== id) && window.ConsoleGrid && window.ConsoleGrid.named) window.ConsoleGrid.named(a, id, n => K.up(n || id));
    return a;
  }
  /* A table whose rows are PEOPLE: the row opens that person and ends with their doors. idOf(row) → a player id. */
  const peopleRows = (list, idOf, nameOf) => ({
    onRow: i => { const id = idOf(list[i]); if (PLAYER.test(id || '')) Shell.dossier(id); },
    doors: (r, i) => { const id = idOf(list[i]); return PLAYER.test(id || '') ? K.personDoors(id, list[i] && list[i].planet_id, nameOf ? nameOf(list[i]) : null) : null; },
  });
  /* A text field that takes the room left in its row instead of its own width. */
  const entry = K.entry;
  /* D2: a proof keyed by a struct is named by the planet the struct stands on ("MINE · DOCKSIDE", never "MINE · 5-31").
     Where a planet comes from: the Cluster's proofs (`planet`), the solve record (`planet_id`), and for the rest the chain's
     record of the struct (S.planetsOf), asked once a session per struct (a struct that read nothing is asked again
     after five minutes). A struct whose planet is not known yet stays its id. */
  const STRUCT = /^5-\d{1,9}$/, PLANET = /^2-\d{1,9}$/;
  const STRUCT_PLANET = new Map(), ASKED = new Map();
  const planetOf = id => STRUCT_PLANET.get(String(id || '')) || null;
  const notePlanet = (id, planet) => { if (STRUCT.test(String(id || '')) && PLANET.test(String(planet || ''))) STRUCT_PLANET.set(String(id), String(planet)); };
  const ASK_AGAIN_MS = 300000, ASK_WAIT_MS = 4000;
  async function placeStructs(ids) {
    const now = Date.now(), want = [...new Set((ids || []).map(String).filter(id => STRUCT.test(id) && !STRUCT_PLANET.has(id) && !(now - (ASKED.get(id) || 0) < ASK_AGAIN_MS)))].slice(0, 24);
    if (!want.length || !S.planetsOf) return;
    for (const id of want) ASKED.set(id, now);
    /* The screen never waits long for names: what has not answered in a few seconds is said by id this time. */
    const ask = Promise.resolve().then(() => S.planetsOf(want)).then(m => { for (const [s, p] of Object.entries(m || {})) notePlanet(s, p); }, () => {});
    await Promise.race([ask, new Promise(ok => setTimeout(ok, ASK_WAIT_MS))]);
  }
  /* A struct said by its planet's name where it is known (the struct id on the title); it opens the struct. */
  const object = id => {
    if (!OBJ.test(id || '')) return K.L(id || '—');
    const planet = planetOf(id), a = K.link(planet ? K.up(K.placeText(planet)) : id, () => Shell.dossier(id));
    if (planet) { a.title = K.placeText(planet) + ' · ' + id; a.dataset.struct = id; }
    return a;
  };
  /* A guild by its name where this install knows one (your own guild, the guilds it is connected to), the id on the
     title; a guild with no known name is its id. Read once; what was drawn before the names arrived is filled in. */
  const GUILDS = new Map();
  let guildsAsked = false;
  function learnGuilds() {
    if (guildsAsked) return;
    guildsAsked = true;
    const take = (id, name) => { if (/^0-\d{1,9}$/.test(String(id || '')) && typeof name === 'string' && name.trim() && name.trim() !== id) GUILDS.set(id, name.trim()); };
    const fill = () => { for (const n of document.querySelectorAll('[data-guild-said]')) { const id = n.dataset.guildSaid, name = GUILDS.get(id); if (name) { (n.firstElementChild || n).textContent = (n.dataset.guildLead || '') + K.up(name); n.title = name + ' · ' + id; } } };
    Promise.resolve().then(() => (S.accountContext ? S.accountContext() : null)).then(a => { if (a) take(a.guild_id, a.guild_name); fill(); }).catch(() => {});
    Promise.resolve().then(() => (S.guildConnections ? S.guildConnections() : [])).then(l => { for (const g of Array.isArray(l) ? l : []) take(g.guild_id, g.name || g.guild_tag); fill(); }).catch(() => {});
  }
  const guildSaid = (id, room) => { learnGuilds(); const n = GUILDS.get(id); return n ? (room ? n + ' · ' + id : n) : id || ''; };
  function guildMark(node, id, lead) { learnGuilds(); node.dataset.guildSaid = id; if (lead) node.dataset.guildLead = lead; const n = GUILDS.get(id); if (n) { (node.firstElementChild || node).textContent = (lead || '') + K.up(n); node.title = n + ' · ' + id; } return node; }
  const guildObj = id => (OBJ.test(id || '') ? guildMark(object(id), id) : object(id));
  const head = (label, hash, title, ...more) => K.row(K.back(label, hash), K.L(K.up(title)), ...more);
  const hash = (...parts) => '#cluster/' + parts.map(encodeURIComponent).join('/');
  const messages = () => K.door('', null, () => Shell.talk(), 'Cluster messages');
  const base = id => String(id || '').split(':')[0];
  const STAGE = { running: ['HASHING', 'default'], waiting: ['WAITING', 'warning'], starting: ['STARTING', 'warning'], completed: ['SOLVED', 'solid'], finished: ['SOLVED', 'solid'] };
  const stage = s => { const m = STAGE[s]; return m ? K.B(m[0], m[1]) : K.B(K.up(s || 'UNKNOWN'), 'destructive'); };
  const active = t => ['running', 'waiting', 'starting'].includes(t.status);
  const ORDER = o => (!o ? ['—'] : o.state === 'blocked' ? ['BLOCKED' + (o.blocked_by ? ' BY ' + K.up(o.blocked_by) : ''), 'warning'] : [K.up(o.state || '—'), o.state === 'running' ? 'primary' : 'hint']);
  const AUTH = { owner: 'OWNER', granted: 'GRANTED', guild_rank: 'GUILD RANK', denied: 'NO' };

  /* Readings side by side across a box's whole width, their rows close. */
  const readings = (n, ...kids) => { const g = K.grid(n, ...kids); g.classList.add('sx-kvs'); return g; };

  /* The Cluster's record arrives as {at_ms, kind, text}: a sentence the backend wrote for its own log, with no
     fields beside it. These are every sentence it writes; each is read back into what happened, to which object,
     and who the other player was. One that matches none is shown as it came, without its transaction hash. */
  const WHO = "(1-\\d{1,9}|a pheral)", THING = '(\\d{1,2}-\\d{1,9})';
  const SAID = [
    [new RegExp('^spent ' + WHO + "'s contribution for " + THING + '(?::|$)'), m => ['RECEIVED', 'default', m[2], 'FROM', m[1]]],
    [new RegExp('^chain refused ' + WHO + "'s proof for " + THING + '(?::\\s*(.*))?$'), m => ['REFUSED', 'destructive', m[2], 'FROM', m[1], m[3]]],
    [new RegExp('^finished (\\S+) ' + THING + ' for ' + WHO + '$'), m => ['SOLVED', 'solid', m[2], 'FOR', m[3]]],
    [new RegExp('^' + WHO + ' spent our contribution for ' + THING + '$'), m => ['USED', 'solid', m[2], 'BY', m[1]]],
    [new RegExp('^sent ' + THING + ' to the cluster\\b'), m => ['SENT', 'default', m[1], 'TO', null]],
    [new RegExp('^' + WHO + ' owed (?:(\\S+) (\\S+) )?for ' + THING), m => ['OWED', 'warning', m[4], 'TO', m[1], fin(m[2]) ? amt(m[2], m[3], 'hint') : null]],
  ];
  function said(f) {
    const text = String((f && f.text) || '');
    for (const [re, read] of SAID) {
      const m = re.exec(text);
      if (m) { const [what, mod, thing, lead, who, more] = read(m); return { what, mod, thing, lead, who: PLAYER.test(who || '') ? who : null, more: more || '' }; }
    }
    return null;
  }
  /* One record row: when · what · which object · for whom. */
  function recordRow(f, names) {
    const when = K.L(K.ago(f.at_ms), 'hint'), r = said(f);
    when.classList.add('sx-when');
    /* A sentence that matches none: as it came, less its transaction hash, with the code's word for a Cluster member put right. */
    if (!r) return K.tight(when, K.B(K.up(f.kind || 'NOTE'), f.kind === 'refused' ? 'destructive' : 'default'), (() => { const t = K.P(String((f && f.text) || '').replace(/:\s*[0-9A-Fa-f]{16,}\S*\s*$/, '').replace(/\ba pheral\b/gi, 'a Cluster member').replace(/\bpherals?\b/gi, 'Cluster member'), 'hint'); t.style.flex = '1'; return t; })());
    const row = K.tight(when, K.B(r.what, r.mod), object(r.thing), K.L(r.lead, 'hint'), r.who ? person(r.who, names && names.get(r.who)) : K.L(r.lead === 'TO' && r.what === 'SENT' ? 'CLUSTER' : '—', 'hint'));
    if (r.more && r.more.nodeType) row.append(r.more);
    else if (r.more) { const more = K.L(K.up(r.more).slice(0, 80), r.mod === 'destructive' ? 'warning' : 'hint'); more.classList.add('el'); more.title = r.more; row.append(more); }
    return row;
  }
  function namesIn(c) {
    const m = new Map();
    for (const p of [...((c && c.pherals) || []), ...((c && c.cluster && c.cluster.pherals_for_you) || [])]) if (p && p.player && p.name) m.set(p.player, p.name);
    for (const p of (c && c.cluster && c.cluster.proofs) || []) if (p.for && p.for.player && p.for.name) m.set(p.for.player, p.for.name);
    for (const r of (c && c.rates) || []) if (r && r.payer && r.name) m.set(r.payer, r.name);
    /* crew_links `names`: every player a contribution or a grant names, by the name this install knows them by. */
    for (const [id, name] of Object.entries((c && c.names) || {})) if (PLAYER.test(id) && typeof name === 'string' && name.trim() && name.trim() !== id && !m.has(id)) m.set(id, name.trim());
    return m;
  }

  /* A read that keeps itself current. `hold()` true skips a re-read (a draft
     is open, or a ticket is on screen); a failed re-read keeps the last good
     reading on screen rather than blanking it. */
  async function live(ctx, read, draw, what, ms, hold, fill) {
    const slot = K.stack(K.loading(what));
    if (fill) slot.classList.add('sx-fill-col');
    ctx.host.append(slot);
    let drawn = false, busy = false;
    const once = async () => {
      if (busy) return;
      busy = true;
      try {
        const data = await read();
        if (!ctx.alive()) return;
        slot.replaceChildren(); K.add(slot, [draw(data)]);
        /* The window's live region said what was being read; once it is on screen it says so, once (A4). */
        if (!drawn && K.say) K.say(String(what || 'READING').replace(/^READING\s*/i, '') + ' READ');
        drawn = true;
      } catch (e) {
        if (ctx.alive() && !drawn) slot.replaceChildren(K.failed(e, ctx.refresh));
      } finally { busy = false; }
    };
    if (ms) {
      const t = setInterval(() => { if (!document.hidden && !Shell.state.floats.size && !(hold && hold())) once(); }, ms);
      ctx.cleanup(() => clearInterval(t));
    }
    await once();
  }
  /* A write that does not sign: disabled in flight, then the room is read again. */
  async function write(ctx, button, status, act) {
    if (button.hasAttribute('aria-disabled')) return;
    K.disable(button, true);
    status.replaceChildren(K.loading('SAVING'));
    try { await act(); if (ctx.alive()) ctx.refresh(); }
    catch (e) { if (ctx.alive()) { status.replaceChildren(K.failed(e)); K.disable(button, false); } }
  }
  const signed = (ctx, opts) => Shell.ticket(opts).then(ok => { if (ok && ctx.alive()) ctx.refresh(); return ok; });

  /* ── QUEUE ───────────────────────────────────────────────────────────── */
  const readQueue = async () => {
    const [work, links, worthR] = await Promise.allSettled([S.operations(), S.cluster(), Promise.resolve().then(() => S.proofWorth())]);
    if (work.status === 'rejected') throw work.reason;
    const data = work.value;
    if (!data || !Array.isArray(data.tasks) || !data.counts) throw new Error('Proof queue unavailable.');
    const shared = new Map();
    const c = val(links);
    for (const p of (c && c.cluster && c.cluster.proofs) || []) shared.set(p.object, p);
    /* R2: what each proof pays and whether its owner is dark (mcp_proof_worth); a failed read leaves WORTH as —. */
    const w = val(worthR), worth = w && w.proofs && typeof w.proofs === 'object' ? w.proofs : {};
    /* D2: every struct this screen names, by its planet. */
    for (const p of (c && c.cluster && c.cluster.proofs) || []) notePlanet(p.object, p.planet);
    for (const r of solvedRows(data)) notePlanet(r.object_id, r.planet_id);
    for (const [id, x] of Object.entries(worth)) notePlanet(id, x && x.planet);
    await placeStructs([...data.tasks.map(t => base(t.task_id)), ...((c && c.feed) || []).map(f => (said(f) || {}).thing), ...solvedRows(data).map(r => r.object_id)]);
    return { data, shared, cluster: c, worth };
  };
  /* R2: WORTH — a mine's ore, a refine's Alpha, a raid's prize (the victim's stored ore), a build's struct. */
  function worthCell(w) {
    const p = w && w.payoff;
    if (!p) return K.L('—', 'hint');
    if (p.no_ore) return K.L('NO ORE', 'warning');
    /* A day's step: how far along the run is, and what the last one pays. */
    if (fin(p.of)) return K.tight(K.L(fin(p.step) ? 'STEP ' + p.step + ' OF ' + p.of + ' TO ' : '1/' + p.of + ' OF ', 'primary'), p.gives === 'ore' ? K.L('1 ORE', 'primary') : K.alpha(1, 'primary'));
    if ('prize_ore' in p) return fin(p.prize_ore) ? K.L(count(p.prize_ore) + ' ORE PRIZE', Number(p.prize_ore) > 0 ? 'primary' : 'hint') : K.L('—', 'hint');
    if (p.struct_type) return K.L(K.up(K.structName(p.struct_type)), 'hint');
    return K.L('—', 'hint');
  }
  /* A proof whose owner draws more than it has: the chain refuses its acts, so the finish waits on power. */
  const dark = w => !!(w && w.owner_dark === true);
  const taskName = t => K.up((t.task_type || 'PROOF') + ' ' + t.task_id);
  const taskFor = (t, shared) => { const p = shared.get(t.task_id); return p && p.for ? person(p.for.player, p.for.name) : K.L('OWN', 'hint'); };
  const solved24 = data => (Array.isArray(data.pow_stats) ? data.pow_stats.reduce((n, r) => n + (Number(r.solves) || 0), 0) : null);

  function pauseTicket(ctx, counts) {
    return signed(ctx, {
      title: 'Pause hashing', verb: 'PAUSE', tone: 'destructive',
      rows: [['running', count(counts.running), 'warning'], ['waiting', count(counts.waiting)], ['proofs', 'CANCELLED', 'destructive']],
      sign: async () => { const before = await S.engineSettings(); await S.saveEngineSettings(before, { ...before, enabled: false }, () => true); return { message: 'Hashing paused' }; },
    });
  }

  function queue(ctx) {
    if ((ctx.rest[0] === 'proof' || ctx.rest[0] === 'task') && ctx.rest[1]) return proof(ctx, ctx.rest[1]);
    if (ctx.rest[0] === 'finished') return finished(ctx);
    if (ctx.rest[0] === 'solved') return proof(ctx, null, ctx.rest[1] == null ? '' : ctx.rest[1]);
    live(ctx, readQueue, ({ data, shared, cluster, worth }) => {
      const cfg = data.hash_config || {}, total = solved24(data);
      const stats = K.grid(4, K.stat('RUNNING', count(data.counts.running), 'PROOFS'), K.stat('WAITING', count(data.counts.waiting)),
        /* Two counts with different reaches, each named (D14): what THIS device's engine solved in a day (its solve
           record), and what this session did for others in the Cluster. What the Cluster sent for you is on the
           Cluster tab, under the same session. */
        K.stat('SOLVED HERE', total == null ? '—' : count(total), '24 HOURS · THIS DEVICE', 'primary'), K.stat('SOLVED FOR OTHERS', cluster ? count(cluster.helped) : '—', 'THIS SESSION'));
      const scopes = [['active', 'ACTIVE'], ['waiting', 'WAITING'], ['all', 'ALL']];
      const list = data.tasks.filter(t => ui.scope === 'all' || (ui.scope === 'waiting' ? ['waiting', 'starting'].includes(t.status) : active(t)));
      const shown = list.slice(0, ui.rows);
      const out = [stats];
      if (cfg.enabled === false) {
        const status = K.col(), resume = K.btn('RESUME', 'primary', () => write(ctx, resume, status, async () => { const before = await S.engineSettings(); await S.saveEngineSettings(before, { ...before, enabled: true }, ctx.alive); }));
        out.push(K.row(K.alert('HASHING PAUSED', 'warning'), K.sp(), resume), status);
      }
      out.push(K.chips(...scopes.map(([id, label]) => K.chip(label, id === ui.scope, () => { ui.scope = id; ui.rows = 40; ctx.refresh(); })), K.sp(), shown.length ? K.L('1–' + shown.length + ' OF ' + list.length, 'hint') : null));
      if (!list.length) {
        /* Nothing queued is not nothing to say: what the engine did in the last day, and the last things it did. */
        out.push(K.empty(data.tasks.length ? 'NO PROOFS IN THIS VIEW' : 'NO PROOFS QUEUED'));
        const stats = Array.isArray(data.pow_stats) ? [...data.pow_stats].sort((a, b) => b.solves - a.solves) : null, top = stats && stats[0];
        out.push(K.sec('ENGINE · 24 HOURS', !stats ? K.failed((data.pow_stats && data.pow_stats.error) || 'Solve record unavailable') : !top ? K.empty('NO SOLVES RECORDED')
          : [readings(4, over('SOLVED AN HOUR', count(Math.round(total / 24)), 'primary'), over('MEDIAN SOLVE', dur(top.median_duration_ms)), over('AT', zeros(top.median_difficulty)), over('RATE', solveRate(top))),
            K.tight(...stats.flatMap(x => [K.L(K.up(x.engine || '—'), 'hint'), K.L(count(x.solves))]), K.sp(), K.link('ENGINE', hash('engine')))]));
        const feed = (cluster && cluster.feed) || [], names = namesIn(cluster);
        /* What was solved last, each a way to its own page (the queue is empty, the record is not). */
        const recent = solvedRows(data);
        if (recent.length) out.push(K.sec('LAST SOLVED', solvedTable(recent.slice(0, 6), names), K.tight(K.link('ALL ' + recent.length, hash('queue', 'finished')))));
        out.push(K.sec('LAST DONE', feed.length ? feed.slice(0, 6).map(f => recordRow(f, names)) : K.empty(cluster ? 'NOTHING THIS SESSION' : 'CLUSTER NOT READ'), cluster && cluster.last_pass ? K.kv('LAST PASS', K.ago(cluster.last_pass.at_ms) + ' AGO') : null));
      } else {
        out.push(K.table([['PROOF', 26], ['FOR', 16], ['STAGE', 16], ['WORTH', 16], ['ZEROS', 10], ['NEXT', 16]],
          shown.map(t => { const w = worth[t.task_id]; return [proofCell(t.task_type, base(t.task_id), t.target_id), taskFor(t, shared), dark(w) ? K.B('OWNER DARK', 'destructive') : stage(t.status), worthCell(w), count(t.current_difficulty), K.L(dark(w) ? '—' : t.status === 'completed' ? 'DONE' : eta(t.eta), 'hint')]; }),
          { doors: (r, i) => (shared.has(shown[i].task_id) ? messages() : null), onRow: i => Shell.go(hash('queue', 'proof', shown[i].task_id)) }));
        if (list.length > shown.length) out.push(K.row(K.link('MORE', () => { ui.rows += 40; ctx.refresh(); })));
        /* Why the slowest waits: the bar it needs now, the bar this engine solves, and when the decay brings them together. */
        const engine = engineSolves(data), slow = list.filter(t => t.status !== 'completed' && fin(t.current_difficulty) && fin(t.range) && Number(t.range) > 1).sort((x, y) => y.current_difficulty - x.current_difficulty)[0];
        if (slow && engine && Number(slow.current_difficulty) > engine.zeros) {
          const n = blocksTo(engine.zeros, Number(slow.block_age), Number(slow.range)), nm = proofName(slow.task_type, base(slow.task_id), slow.target_id);
          out.push(K.sec('WHY ' + nm.replace(/^[A-Z]+ · /, '') + ' WAITS', K.tight(K.L(zeros(slow.current_difficulty) + ' NEEDED NOW', 'warning'), K.L('THIS ENGINE SOLVES ' + zeros(engine.zeros) + ' IN ' + dur(engine.took), 'hint'), K.L(n == null ? '' : n === 0 ? 'THERE NOW' : 'THERE IN ' + K.span(n * window.StructsUnits.blockSecs()), 'primary')),
            decayChart(Number(slow.range), Number(slow.block_age), { now: slow.current_difficulty, engine })));
        }
      }
      const foot = K.row(K.link('FINISHED', hash('queue', 'finished')), K.sp());
      if (cfg.enabled !== false) foot.append(K.btn('PAUSE HASHING', 'secondary', () => pauseTicket(ctx, data.counts)));
      out.push(foot);
      return out;
    }, 'READING PROOFS', 5000);
  }

  function finished(ctx) {
    live(ctx, readProof, ({ data, shared, cluster, tx, worth }) => {
      const done = data.tasks.filter(t => t.status === 'completed'), bus = (cluster && cluster.bus) || null, total = solved24(data), txOk = tx && !tx.unread;
      /* Four figures, each under its own name (in a row the names were cut at 1280: "SOLVED HERE · 24 H"). */
      const refusedN = bus ? (Number(bus.refused_ceiling) || 0) + (Number(bus.refused_other) || 0) : null;
      const flow = K.grid(4, K.stat('SOLVED HERE', total == null ? '—' : count(total), '24 HOURS'), K.stat('HELD', count(data.counts.completed)),
        K.stat('SENT FOR YOU', bus ? count(bus.accepted_total) : '—', 'THIS SESSION', 'primary'), K.stat('REFUSED', refusedN == null ? '—' : count(refusedN), null, refusedN ? 'destructive' : null));
      const out = [K.trail([{ label: 'QUEUE', act: hash('queue') }, { label: 'FINISHED' }], () => Shell.go(hash('queue'))), flow];
      /* Each held proof: why it is held, and SUBMIT NOW where its finish waits behind others in signing. */
      const held = done.map(t => ({ t, name: proofName(t.task_type, base(t.task_id), t.target_id), at: txOk ? inSigning(tx, base(t.task_id)) : null }));
      const forWho = t => { const p = shared.get(t.task_id); return p && p.for ? K.up(Shell.named(p.for.name || p.for.player, p.for.player)) : 'YOU'; };
      const ownerWord = w => K.up(Shell.named(w.owner_name || w.owner, w.owner) || w.owner || 'THE OWNER');
      const whyHeld = h => (h.at ? (h.at.sending ? K.L('SENDING NOW', 'primary') : h.at.ahead ? K.L('SIGNER BUSY · ' + h.at.ahead + ' AHEAD', 'warning') : K.L('NEXT IN LINE', 'primary'))
        : dark(worth[h.t.task_id]) ? K.L(ownerWord(worth[h.t.task_id]) + ' OFFLINE', 'destructive') : K.L(txOk ? 'NOT IN THE SIGNING QUEUE' : 'SIGNING NOT READ', 'warning'));
      const ready = held.filter(h => h.at && !h.at.sending && h.at.ahead);
      out.push(K.sec('SOLVED · HELD HERE', held.length
        ? K.table([['PROOF', 26], ['FOR', 16], ['SOLVED AT', 12], ['WHY HELD', 22], ['WORTH', 12], ['', 12]], held.map(h => [proofCell(h.t.task_type, base(h.t.task_id), h.t.target_id), taskFor(h.t, shared), zeros(h.t.result_difficulty), whyHeld(h), worthCell(worth[h.t.task_id]),
          h.at && !h.at.sending && h.at.ahead ? K.name(K.link('SUBMIT NOW', () => submitTicket(ctx, h.name, forWho(h.t), h.at)), 'Submit ' + h.name + ' now') : K.L(h.at ? '—' : 'WAITS', 'hint')]),
          { doors: (r, i) => (shared.has(held[i].t.task_id) ? messages() : null), onRow: i => Shell.go(hash('queue', 'proof', held[i].t.task_id)) })
        : K.empty('NO SOLVED PROOFS HELD')));
      /* The chain's refusals of finishes, from the signing record, with its reason. */
      const refusals = txOk && Array.isArray(tx.history) ? tx.history.filter(x => x && x.outcome === 'failed' && /Complete$/.test(String(x.action || ''))) : [];
      const workOf = a => { const m = /(OreMiner|OreRefinery|Build|Raid)Complete$/.exec(String(a || '')); return m ? { OreMiner: 'MINE', OreRefinery: 'REFINE', Build: 'BUILD', Raid: 'RAID' }[m[1]] : 'PROOF'; };
      const objOf = x => (OBJ.test(x.player_id || '') && !PLAYER.test(x.player_id) ? x.player_id : String(x.context || '').split(':').pop());
      if (refusals.length) out.push(K.sec('REFUSED · ' + refusals.length, K.table([['PROOF', 34], ['WHY', 46], ['WHEN', 20]], refusals.slice(0, 8).map(x => [proofCell(workOf(x.action), objOf(x)), K.whole(K.up(x.translated || 'BY THE CHAIN'), 'destructive'), K.L(x.ts_ms ? K.ago(x.ts_ms) + ' AGO' : '—', 'hint')]), { label: 'Finishes the chain refused' })));
      const stats = data.pow_stats;
      out.push(K.sec('SOLVES · 24 HOURS', !Array.isArray(stats) ? K.failed((stats && stats.error) || 'Solve record unavailable')
        : !stats.length ? K.empty('NO SOLVES RECORDED')
          : K.table([['ENGINE', 18], ['SOLVES', 16], ['MEDIAN', 18], ['9 IN 10', 18], ['ZEROS', 12], ['RATE', 18]],
            [...stats].sort((a, b) => b.solves - a.solves).map(s => [K.up(s.engine || '—'), count(s.solves), dur(s.median_duration_ms), dur(s.p90_duration_ms), count(s.median_difficulty), solveRate(s)]), { label: 'Solves by engine, 24 hours' })));
      /* The record itself (the backend's `pow_recent`): each solve a row, and a page of its own. */
      const recent = solvedRows(data), names = namesIn(cluster);
      if (recent.length) { const shown = recent.slice(0, ui.solved); out.push(K.sec('SOLVED · LATEST ' + count(recent.length), solvedTable(shown, names), recent.length > shown.length ? K.tight(K.link('MORE', () => { ui.solved += 25; ctx.refresh(); })) : null)); }
      const feed = (cluster && cluster.feed) || [];
      if (feed.length) out.push(K.sec('CLUSTER · LATELY', ...feed.slice(0, 8).map(f => recordRow(f, names))));
      /* SUBMIT ALL: every held finish that waits behind others goes to the front, in its own order. */
      const all = K.btn('SUBMIT ' + ready.length + ' HELD', 'primary', () => signed(ctx, {
        title: 'Submit held proofs', verb: 'SUBMIT ' + ready.length,
        rows: [...ready.slice(0, 6).map(h => [h.name, 'FOR ' + forWho(h.t), 'primary']), ready.length > 6 ? ['and', (ready.length - 6) + ' MORE'] : null,
          held.length > ready.length ? ['left held', String(held.length - ready.length), 'warning'] : null, ['signs as', 'YOU'], ['costs', 'NO CHARGE · NO ALPHA']].filter(Boolean),
        sign: async () => { for (const h of ready.slice().reverse()) await frontOf(h.at.item); return { message: ready.length + ' first in signing' }; },
      }), !ready.length);
      out.push(K.row(K.L('SOLVE RECORD · ' + count(recent.length), 'hint'), K.sp(), all));
      return out;
    }, 'READING PROOFS', 15000);
  }

  /* The solve record, newest first: [{id, ts_ms, object_id, task_type, engine, difficulty, difficulty_target,
     duration_ms, iterations, struct_type, planet_id, owner_id}] (telemetry.rs pow_recent). An older backend sends none. */
  const solvedRows = data => (Array.isArray(data && data.pow_recent) ? data.pow_recent.filter(r => r && r.id != null && OBJ.test(r.object_id || '')) : []);
  /* What a solve was for: the work, then the planet by its name or the struct by its type; the id stays on the title. */
  function solvedName(r) {
    /* A build is said by what it builds; other work by its planet (the record's own, else the struct's). */
    const planet = PLANET.test(r.object_id) ? r.object_id : /^build$/i.test(r.task_type || '') ? null : PLANET.test(r.planet_id || '') ? r.planet_id : planetOf(r.object_id);
    const what = planet ? K.placeText(planet) : r.struct_type ? K.structName(r.struct_type) : r.object_id;
    const l = K.L(K.up((r.task_type || 'PROOF') + ' · ' + what)); l.classList.add('sx-whole'); l.title = K.up(r.task_type || 'proof') + ' ' + r.object_id;
    return l;
  }
  const solvedTable = (rows, names) => K.table([['WHEN', 16], ['SOLVED', 38], ['FOR', 22], ['ZEROS', 10], ['TOOK', 14]],
    rows.map(r => [K.L(K.ago(r.ts_ms) + ' AGO', 'hint'), solvedName(r), PLAYER.test(r.owner_id || '') ? person(r.owner_id, names && names.get(r.owner_id)) : K.L('—', 'hint'), count(r.difficulty), dur(r.duration_ms)]),
    { onRow: i => Shell.go(hash('queue', 'solved', String(rows[i].id))), label: 'Solved proofs, newest first' });
  /* ── D: ONE PROOF (app round 5) ──────────────────────────────────────────
     A proof's whole life on one page: HASHING ▸ SOLVED ▸ SUBMITTED ▸ ACCEPTED / REFUSED, why a solved one is held, the
     difficulty it beat, and SUBMIT NOW. The signing queue (mcp_tx_snapshot) says where a solved proof's finish waits:
     its item names the proof's object in its payload. SUBMIT NOW moves that item to the front (mcp_tx_mutate reorder):
     it signs nothing new. */
  const WORDS = { MINE: 'MINE', REFINE: 'REFINE', BUILD: 'BUILD', RAID: 'RAID' };
  /* What a proof is, the work then the planet by its name (the struct id only when no planet is known for it). */
  function proofName(type, id, target) {
    const planet = /^2-\d{1,9}$/.test(target || '') ? target : /^2-\d{1,9}$/.test(id || '') ? id : planetOf(id);
    return K.up((WORDS[K.up(type || '')] || type || 'PROOF') + ' · ' + (planet ? K.placeText(planet) : id || '—'));
  }
  /* The same name in a table cell, the object's id on its title. */
  const proofCell = (type, id, target) => { const l = K.L(proofName(type, id, target)); l.classList.add('sx-whole'); if (id) l.title = id + (target && target !== id ? ' · ' + target : ''); return l; };
  /* The finish of a proof in the signing queue: an item whose message is a *Complete naming that object exactly. */
  const COMPLETE = /(OreMinerComplete|OreRefineryComplete|BuildComplete|RaidComplete)$/;
  function inSigning(tx, id) {
    const q = tx && tx.queue;
    if (!q || !OBJ.test(id || '')) return null;
    const quoted = '"' + id + '"', imm = Array.isArray(q.immediate_queue) ? q.immediate_queue : [], act = Array.isArray(q.action_queue) ? q.action_queue : [];
    const busy = q.in_flight && q.in_flight.id ? 1 : 0;
    if (q.in_flight && COMPLETE.test(q.in_flight.type_short || '') && String(q.in_flight.payload_preview || '').includes(quoted)) return { item: q.in_flight, sending: true, ahead: 0, index: -1 };
    for (const [list, before] of [[imm, busy], [act, busy + imm.length]]) {
      const i = list.findIndex(t => t && COMPLETE.test(t.type_short || '') && String(t.payload_preview || '').includes(quoted));
      if (i >= 0) return { item: list[i], ahead: before + i, index: i, eta: q.etas && q.etas[list[i].id] };
    }
    return null;
  }
  /* The chain's answer to a finish, from the signing record: accepted, or refused and why. */
  function verdict(tx, id) {
    const hist = tx && Array.isArray(tx.history) ? tx.history : [];
    return hist.find(x => x && /Complete$/.test(String(x.action || '')) && (x.player_id === id || String(x.context || '').split(':').pop() === id)) || null;
  }
  /* Leading zeros a build or a raid needs at an age, over its range (hasher/work.rs): 256 bits less 252 of them eased
     away over the range, four bits to a zero, one zero at the least. */
  function zerosAt(age, range) {
    if (!(range > 1)) return 1;
    if (!(age > 1)) return 64;
    return Math.max(1, Math.floor((256 - Math.min(252, Math.floor((252 * Math.log(age)) / Math.log(range) + 1e-9))) / 4));
  }
  /* Blocks until the bar falls to `z` zeros, from `age`. */
  function blocksTo(z, age, range) {
    if (!(range > 1) || !fin(z)) return null;
    const at = Math.ceil(Math.pow(range, Math.min(252, 253 - 4 * Math.max(1, Math.min(63, Number(z)))) / 252) - 1e-9);
    return Math.max(0, at - (Number(age) || 0));
  }
  /* What this machine's engine solves, read from its day of solves: the median bar and how long it took. */
  function engineSolves(data) {
    const s = Array.isArray(data && data.pow_stats) ? [...data.pow_stats].sort((a, b) => b.solves - a.solves)[0] : null;
    return s && fin(s.median_difficulty) ? { zeros: Number(s.median_difficulty), took: s.median_duration_ms, engine: K.up(s.engine || '') } : null;
  }
  /* The decay strip: zeros needed (falling) across the range, where the proof is now, the bar it was solved at and the
     bar this engine solves. Drawn from the tokens. */
  function decayChart(range, age, o) {
    o = o || {};
    const NS = 'http://www.w3.org/2000/svg', w = 300, h = 64, top = Math.max(12, (fin(o.now) ? Number(o.now) : 0) + 2);
    const x = a => Math.round((Math.min(range, Math.max(0, a)) / range) * w), y = z => Math.round(4 + (1 - Math.min(top, z) / top) * (h - 8));
    const svg = document.createElementNS(NS, 'svg'), line = (d, color, extra) => { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); p.setAttribute('fill', 'none'); p.setAttribute('stroke', 'var(--' + color + ')'); p.setAttribute('stroke-width', '2'); if (extra) p.setAttribute('stroke-dasharray', extra); svg.append(p); };
    svg.setAttribute('class', 'sx-chart'); svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h); svg.setAttribute('height', h); svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('shape-rendering', 'crispEdges');
    let d = '';
    for (let i = 0; i <= 60; i++) { const a = Math.max(2, (range * i) / 60); d += (i ? 'L' : 'M') + x(a) + ' ' + y(zerosAt(a, range)); }
    line(d, 'accent-secondary');
    if (o.engine) line('M0 ' + y(o.engine.zeros) + 'H' + w, 'text-warning', '4 3');
    if (fin(o.solved)) line('M0 ' + y(o.solved) + 'H' + w, 'accent-primary', '2 2');
    if (fin(age)) line('M' + x(age) + ' 0V' + h, 'accent-primary');
    const z = v => count(v) + (Number(v) === 1 ? ' zero' : ' zeros'), said = ['zeros needed over ' + count(range) + ' blocks', fin(age) ? 'now at block ' + count(age) + ', ' + z(o.now) : '', fin(o.solved) ? 'solved at ' + z(o.solved) : '', o.engine ? 'this engine solves ' + z(o.engine.zeros) : ''].filter(Boolean).join('; ');
    svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', said);
    const wrap = K.col(svg, K.tight(K.L('BLOCK 0', 'hint'), K.L('TOP ' + top + ' ZEROS', 'hint'), K.sp(), K.L(count(range), 'hint')));
    wrap.style.alignSelf = 'stretch';
    return wrap;
  }
  /* SUBMIT NOW: the held finish goes to the front of the signing queue. */
  const txReorder = (id, index) => window.__TAURI__.core.invoke('mcp_tx_mutate', { op: 'reorder', id, newIndex: index });
  async function frontOf(item) {
    const r = await txReorder(item.id, 0);
    if (!r || r.ok !== true) throw Error((r && (r.error || r.reason)) || 'The queue refused: it may already be sending');
    return r;
  }
  /* `state`: the live readings the finish rests on (HELD · WHY's own rows: the owner ONLINE, blocks left), repeated as
     state on the ticket; never hypotheticals of what might refuse it (#58). */
  function submitTicket(ctx, name, forWho, at, state) {
    return signed(ctx, {
      title: 'Submit a proof', verb: 'SUBMIT NOW',
      rows: [['proof', name], ['for', forWho], ['jumps', at.ahead + ' AHEAD IN SIGNING', 'primary'], ...(state || []).filter(Boolean), ['signs as', 'YOU'], ['costs', 'NO CHARGE · NO ALPHA']],
      sign: async () => { await frontOf(at.item); return { message: 'First in signing' }; },
    });
  }
  const readProof = async () => {
    const [q, tx] = await Promise.all([readQueue(), Promise.resolve().then(() => S.transactionSnapshot()).catch(e => ({ unread: e }))]);
    /* D2: the structs the chain refused finishes for, by their planets too. */
    if (tx && !tx.unread && Array.isArray(tx.history)) await placeStructs(tx.history.filter(x => x && /Complete$/.test(String(x.action || ''))).map(x => (OBJ.test(x.player_id || '') && !PLAYER.test(x.player_id) ? x.player_id : String(x.context || '').split(':').pop())));
    return { ...q, tx };
  };
  function proof(ctx, id, recId) {
    const back = hash('queue');
    live(ctx, readProof, ({ data, shared, cluster, tx, worth }) => {
      const t = id ? data.tasks.find(x => x.task_id === id) : null, rec = recId != null ? solvedRows(data).find(x => String(x.id) === String(recId)) : null;
      if (!t && !rec) return [K.trail([{ label: 'QUEUE', act: back }, recId != null ? { label: 'FINISHED', act: hash('queue', 'finished') } : null, { label: recId != null ? 'SOLVED PROOF' : id }], () => Shell.go(back)), K.empty(recId != null ? 'NOT IN THE RECORD NOW' : 'THIS PROOF IS NO LONGER QUEUED')];
      const subj = t ? base(t.task_id) : rec.object_id, type = t ? t.task_type : rec.task_type, target = t ? t.target_id : rec.planet_id;
      const name = rec && rec.struct_type && /^build$/i.test(rec.task_type || '') ? K.up('BUILD · ' + K.structName(rec.struct_type)) : proofName(type, subj, target), sharedRow = t ? shared.get(t.task_id) : null, names = namesIn(cluster);
      const forId = sharedRow && sharedRow.for ? sharedRow.for.player : rec && PLAYER.test(rec.owner_id || '') ? rec.owner_id : null;
      const forName = sharedRow && sharedRow.for ? sharedRow.for.name : forId ? names.get(forId) : null;
      const forWho = forId ? K.up(Shell.named(forName || forId, forId)) : 'YOU';
      const solvedNow = t ? t.status === 'completed' || t.result_exists : true, at = tx && !tx.unread ? inSigning(tx, subj) : null, said = tx && !tx.unread ? verdict(tx, subj) : null;
      const accepted = said && said.outcome === 'success', refused = said && said.outcome === 'failed', heldHere = t ? solvedNow && !said : !!at;
      const finished = solvedNow && (rec || t.status === 'completed');
      const trail = K.trail([{ label: 'QUEUE', act: back }, finished ? { label: 'FINISHED', act: hash('queue', 'finished') } : null, { label: name }], () => Shell.go(finished ? hash('queue', 'finished') : back));
      /* The lifecycle strip: the live step lit. */
      const step = (label, value, lit, tone) => { const c = K.col(K.L(label, lit ? 'primary' : 'hint'), K.whole(value, tone || (lit ? '' : 'hint'))); c.classList.add('wk-over'); if (lit) c.classList.add('sx-on'); c.dataset.step = label; return c; };
      const tried = t ? t.iterations : rec.iterations;
      const sub = at ? (at.sending ? 'SENDING' : at.ahead ? 'IN SIGNING · ' + at.ahead + ' AHEAD' : 'IN SIGNING · NEXT') : said ? 'SENT' : heldHere ? 'HELD HERE' : '—';
      const end = accepted ? 'ACCEPTED' + (said.ts_ms ? ' · ' + K.ago(said.ts_ms) + ' AGO' : '') : refused ? 'REFUSED · ' + K.up(said.translated || 'BY THE CHAIN') : '—';
      const lit = accepted || refused ? 3 : solvedNow ? 2 : 0;
      const strip = readings(4, step('HASHING', fin(tried) ? K.num(tried) + ' TRIED' : '—', lit === 0), step('SOLVED', solvedNow ? zeros(t ? t.result_difficulty : rec.difficulty) + (rec ? ' · ' + dur(rec.duration_ms) : '') : '—', solvedNow && !at && !said && lit !== 3),
        step('SUBMITTED', sub, !!at && lit !== 3, at && at.ahead ? 'warning' : ''), step('ACCEPTED / REFUSED', end, lit === 3, refused ? 'destructive' : accepted ? 'primary' : ''));
      const stateWord = refused ? ['REFUSED', 'destructive'] : accepted ? ['ACCEPTED', 'solid'] : at ? ['IN SIGNING', 'warning'] : heldHere ? ['SOLVED · HELD HERE', 'solid'] : solvedNow ? ['SOLVED', 'solid'] : null;
      const title = K.row(K.L(name), stateWord ? K.B(stateWord[0], stateWord[1]) : stage(t.status), K.L(forId ? 'FOR ' + forWho : 'YOURS', 'hint'), K.sp(), sharedRow ? messages() : null);
      const out = [trail, title, strip];
      if (t) {
        out.push(K.grid(4, K.stat('FOR', sharedRow && sharedRow.for ? K.up(sharedRow.for.name || sharedRow.for.player) : 'OWN'), K.stat('NEEDS', count(t.current_difficulty), Number(t.current_difficulty) === 1 ? 'LEADING ZERO' : 'LEADING ZEROS'),
          K.stat('TRIED', K.num(t.iterations), 'HASHES'), K.stat('RATE', fin(t.hashrate_per_ms) && t.hashrate_per_ms > 0 ? (t.hashrate_per_ms / 1000).toFixed(1) : '—', 'MH/S', 'primary')));
      } else {
        const rate = fin(rec.iterations) && fin(rec.duration_ms) && Number(rec.duration_ms) >= MEASURABLE_MS ? (Number(rec.iterations) / Number(rec.duration_ms) / 1000).toFixed(1) + ' MH/S' : '—';
        out.push(K.grid(4, K.stat('SOLVED', K.ago(rec.ts_ms), 'AGO'), K.stat('AT', count(rec.difficulty), Number(rec.difficulty) === 1 ? 'LEADING ZERO' : 'LEADING ZEROS'), K.stat('TOOK', dur(rec.duration_ms), null, 'primary'), K.stat('ON', K.up(rec.engine || '—'))));
        out[out.length - 1].dataset.rate = rate;
      }
      /* Why a solved proof is held here, in the words of what holds it. */
      const held = [];
      if (heldHere) {
        if (at && at.sending) held.push(['SIGNER', 'SENDING IT NOW', 'primary']);
        else if (at) held.push(['SIGNER', at.ahead ? 'BUSY · ' + at.ahead + ' AHEAD' : 'NEXT IN LINE', at.ahead ? 'warning' : 'primary'], at.eta && Number.isFinite(at.eta.blocksRemaining) ? ['IN', at.eta.blocksRemaining + ' BLOCKS'] : null);
        else if (tx && tx.unread) held.push(['SIGNING', 'NOT READ', 'warning']);
        else held.push(['SIGNING', 'NOT IN THE QUEUE', 'warning']);
        if (forId) held.push(['FOR', forWho]);
      }
      /* R2: the owner's power (dark: the chain refuses its acts) and what the proof pays, for a proof in the queue. */
      const w = t ? worth[t.task_id] : null, ownerName = w && w.owner ? K.up(Shell.named(w.owner_name || w.owner, w.owner) || w.owner) : null;
      if (heldHere && w && w.owner_dark != null) held.push([ownerName || 'OWNER', w.owner_dark ? 'OFFLINE' : 'ONLINE', w.owner_dark ? 'destructive' : 'primary']);
      const pay = w && w.payoff && Object.keys(w.payoff).length ? K.sec('PAYOFF', K.kv('PAYS', worthCell(w)),
        w.task_type === 'RAID' && w.victim ? K.kv('SEIZED FROM', person(w.victim, w.victim_name)) : null, w.task_type === 'RAID' && w.owner ? K.kv('TO', person(w.owner, w.owner_name)) : null,
        w.payoff.no_ore ? K.kv('STORED ORE', 'NONE', 'warning') : null, w.owner_dark ? K.kv('OWNER', 'DARK', 'destructive') : null) : null;
      const engine = engineSolves(data), range = t ? Number(t.range) : Number(rec.difficulty_target);
      const diff = K.sec('DIFFICULTY' + (t && t.retunes != null ? ' · RANGE FROM THE LIVE SHIELD' : ''),
        fin(range) && range > 1 ? decayChart(range, t ? Number(t.block_age) : null, { now: t ? t.current_difficulty : null, solved: solvedNow ? (t ? t.result_difficulty : rec.difficulty) : null, engine }) : null,
        engine ? K.kv('THIS ENGINE', 'SOLVES ' + zeros(engine.zeros) + ' IN ' + dur(engine.took)) : null);
      const facts = t ? K.sec('PROOF', K.kv('NOW', zeros(t.current_difficulty)), t.range > 1 ? K.kv('RANGE', count(t.range) + ' BLOCKS') : null, K.kv('AGE', count(t.block_age) + ' BLOCKS'), K.kv('STARTED AT BLOCK', count(t.block_start)),
        K.kv('BLOCKS LEFT', count(t.blocks_remaining)), t.retunes != null ? K.kv('RANGE FROM', 'THE LIVE SHIELD', 'warning') : null, t.retunes != null ? K.kv('STARTED AGAIN', count(t.retunes)) : null,
        t.result_exists ? K.kv('SOLVED AT', zeros(t.result_difficulty), 'primary') : null, K.kv('IN THIS STAGE', t.state_since_ms > 0 ? K.ago(t.state_since_ms) : '—'),
        engine && !solvedNow && fin(t.block_age) && t.range > 1 ? K.kv('CHEAP IN', (n => (n == null ? '—' : n === 0 ? 'NOW' : K.span(n * window.StructsUnits.blockSecs())))(blocksTo(engine.zeros, Number(t.block_age), Number(t.range))), 'hint') : null)
        : K.sec('PROOF', K.kv('WORK', K.up(rec.task_type || '—')), K.kv('OBJECT', object(rec.object_id)), rec.struct_type ? K.kv('STRUCT', K.structName(rec.struct_type)) : null,
          /^2-\d{1,9}$/.test(rec.planet_id || '') ? K.kv('PLANET', K.place(rec.planet_id, null, { link: () => Shell.open(rec.planet_id), says: 'Open ', room: true })) : null,
          K.kv('FOR', PLAYER.test(rec.owner_id || '') ? person(rec.owner_id, names.get(rec.owner_id)) : '—'), rec.difficulty_target > 1 ? K.kv('RANGE', count(rec.difficulty_target) + ' BLOCKS') : null,
          K.kv('TRIED', fin(rec.iterations) ? K.num(rec.iterations) + ' HASHES' : '—'), K.kv('RATE', out[out.length - 1].dataset.rate));
      const side = K.stack(held.length ? K.sec('HELD · WHY', ...held.filter(Boolean).map(x => K.kv(x[0], x[1], x[2]))) : null, refused ? K.sec('REFUSED', K.whole(K.up(said.translated || 'BY THE CHAIN'), 'destructive')) : null, pay, facts);
      out.push(K.grid('minmax(0, 1fr) 230px', diff, side));
      /* ACTIONS: what applies, a shut one with its true reason. */
      const acts = [];
      const live = held.filter(x => x && x[0] !== 'SIGNER' && x[0] !== 'FOR');
      if (heldHere) acts.push(at && !at.sending && at.ahead ? { label: 'SUBMIT NOW', act: () => submitTicket(ctx, name, forWho, at, live) } : { label: 'SUBMIT NOW', shut: at && at.sending ? 'SENDING NOW' : at ? 'FIRST IN LINE' : 'NOT IN THE SIGNING QUEUE' });
      if (at && !at.sending) acts.push({ label: 'DROP', tone: 'destructive', apart: true, act: () => signed(ctx, { title: 'Drop a finish', verb: 'DROP', tone: 'destructive', rows: [['proof', name], ['for', forWho], ['the proof', 'NOT SENT', 'destructive']], sign: async () => { const r = await S.mutateTransaction('cancel', at.item.id); if (!r || r.ok !== true) throw Error((r && (r.error || r.reason)) || 'The queue refused: it may already be sending'); return { message: 'Dropped' }; } }) });
      if (t && active(t) && !t.result_exists && t.run_id) {
        acts.push({ label: 'CANCEL', tone: 'destructive', apart: true, act: () => Shell.ticket({
          title: 'Cancel proof', verb: 'CANCEL PROOF', tone: 'destructive',
          rows: [['task', name], ['stage', K.up(t.status)], ['tried', K.num(t.iterations) + ' HASHES']],
          sign: async () => { await S.stopProof(t.task_id, t.run_id); return { message: 'Proof cancelled' }; },
        }).then(ok => { if (ok && ctx.alive()) Shell.go(back); }) });
      }
      const doors = K.row(OBJ.test(subj) ? K.link('OPEN ' + (/^2-/.test(subj) ? K.up(K.placeText(subj)) : subj), () => Shell.open(subj)) : null,
        OBJ.test(t && t.target_id || '') && t.target_id !== subj ? K.link('OPEN ' + (/^2-/.test(t.target_id) ? K.up(K.placeText(t.target_id)) : t.target_id), () => Shell.open(t.target_id)) : null,
        /^2-\d{1,9}$/.test(target || '') ? K.link('SHOW ON MAP', () => Shell.map(target)) : null, forId ? K.link('OWNER', () => Shell.open(forId)) : null, sharedRow ? K.link('CLUSTER MESSAGES', () => Shell.talk()) : null, K.sp());
      out.push(doors, K.objActs(acts));
      return out;
    }, 'READING PROOF', 5000);
  }

  /* ── CLUSTER ─────────────────────────────────────────────────────────── */
  const owedOf = c => (c.settled_at != null ? 0 : fin(c.amount_base) && fin(c.paid_base) ? Math.max(0, c.amount_base - c.paid_base) : null);
  function owedTotals(credits) {
    const m = new Map();
    for (const c of credits || []) { const o = owedOf(c); if (o) m.set(c.denom, (m.get(c.denom) || 0) + o); }
    return [...m];
  }
  async function readCluster() {
    const [links, config, signing, ledger] = await Promise.allSettled([S.cluster(), S.clusterConfig(), S.clusterSigning(), S.clusterLedger()]);
    if (links.status === 'rejected') throw links.reason;
    if (!links.value || !links.value.player_id) throw new Error('Cluster unavailable. Account not returned.');
    /* D2: the record's structs by their planets. */
    for (const p of (links.value.cluster && links.value.cluster.proofs) || []) notePlanet(p.object, p.planet);
    await placeStructs((links.value.feed || []).slice(0, 8).map(f => (said(f) || {}).thing));
    return { data: links.value, config, signing, ledger };
  }
  function contributeTicket(ctx, operator, original, on, name) {
    return signed(ctx, {
      title: on ? 'Contribute' : 'Work alone', verb: on ? 'CONTRIBUTE' : 'WORK ALONE', tone: on ? 'primary' : 'destructive',
      rows: [['cluster', name || '—'], ['contribute', on ? 'ON' : 'OFF', on ? 'primary' : 'warning'], ['slots', count(original.max_slots)], ['share', count(original.cap_pct) + '%']],
      sign: async () => { await S.saveClusterConfig(operator, original, { ...original, enabled: on }); return { message: on ? 'Contributing' : 'Working alone' }; },
    });
  }

  function cluster(ctx) {
    const r = ctx.rest[0];
    if (r === 'grants') return grants(ctx);
    if (r === 'links') return ctx.rest[1] ? preview(ctx, ctx.rest[1]) : links(ctx);
    if (r === 'bounty') return bounty(ctx, ctx.rest[1]);
    const full = r === 'share';
    let dirty = false;
    live(ctx, readCluster, ({ data, config, signing, ledger }) => {
      dirty = false;
      const c = data.cluster || {}, bus = data.bus || {}, cfg = val(config) && val(config).config, sign = val(signing) && val(signing).config;
      const name = (c.cluster && c.cluster.name) || guildSaid(data.guild_id) || '';
      const behind = bus.node_stalled === true || (c.work && c.work.state === 'blocked');
      const state = data.helping !== true ? ['ALONE', null] : behind ? ['BEHIND', 'warning'] : ['IN SYNC', 'primary'];
      const out = [];
      if (data.helping === true && bus.node_stalled === true) out.push(K.alert('BEHIND THE CLUSTER · NODE ' + (fin(bus.node_lag) ? count(bus.node_lag) + ' BLOCKS BEHIND' : 'STALLED'), 'warning'));
      else if (data.helping === true && c.work && c.work.state === 'blocked') out.push(K.alert('BEHIND THE CLUSTER · ' + K.up(c.work.blocked_detail || c.work.blocked_by || 'BLOCKED'), 'warning'));

      /* Your share: a draft, saved in one press. */
      const share = K.sec('YOUR SHARE');
      const status = K.col();
      if (!cfg || typeof cfg.enabled !== 'boolean') share.lastChild.append(K.failed(config.status === 'rejected' ? why(config) : 'Share settings unavailable'));
      else {
        const draft = { ...cfg }, sdraft = sign ? { ...sign } : null;
        const save = K.btn('SAVE', 'primary', () => write(ctx, save, status, async () => {
          if (Object.keys(cfg).some(k => draft[k] !== cfg[k])) await S.saveClusterConfig(data.player_id, cfg, draft);
          if (sign && Object.keys(sign).some(k => sdraft[k] !== sign[k])) await S.saveClusterSigning(data.player_id, sign, sdraft);
        }));
        const touch = () => { dirty = Object.keys(cfg).some(k => draft[k] !== cfg[k]) || !!(sign && Object.keys(sign).some(k => sdraft[k] !== sign[k])); K.disable(save, !dirty); };
        const stepped = (label, key, obj, min, max) => K.col(K.L(label, 'hint'), K.step(obj[key], label, v => { obj[key] = v; touch(); }, min, max));
        const on = K.chk('CONTRIBUTE', draft.enabled, v => { draft.enabled = v; touch(); });
        const signs = sdraft ? K.chk('SIGN FOR CLUSTER', sdraft.enabled, v => { sdraft.enabled = v; touch(); }) : K.kv('SIGN FOR CLUSTER', '—');
        if (full) {
          share.lastChild.append(K.grid(3, K.col(on, signs, K.chk('BOUNTIES FIRST', draft.prefer_paying, v => { draft.prefer_paying = v; touch(); })),
            K.col(stepped('WORK LIMIT · SLOTS', 'max_slots', draft, 0, 64), stepped('SHARE OF SLOTS · %', 'cap_pct', draft, 0, 100)),
            K.col(stepped('HARDEST · ZEROS', 'difficulty_threshold', draft, 1, 64), sdraft ? stepped('SIGNS · HOUR', 'max_per_hour', sdraft, 0, 100000) : null)),
            K.tight(K.link('DISCARD', () => ctx.refresh(), 'hint'), K.sp(), save), status);
        /* On the Cluster's own screen contributing is one act, at the foot (CONTRIBUTE or WORK ALONE, through a ticket):
           it is a reading here, not a second control of the same name. */
        } else share.lastChild.append(K.kv('CONTRIBUTING', cfg.enabled ? 'YES' : 'NO', cfg.enabled ? 'primary' : null), signs, stepped('WORK LIMIT · SLOTS', 'max_slots', draft, 0, 64), K.tight(K.link('MORE', hash('cluster', 'share')), K.sp(), save), status);
        touch();
      }
      /* An Order's state can be long ("BLOCKED BY …"): the label stands over it, so neither is cut in the side column. */
      share.lastChild.append(over('WORK ORDER', ...ORDER(c.work)), over('SIGN ORDER', ...ORDER(c.sign)));
      if (full) {
        const tune = cfg ? K.sec('NOW', K.grid(2, K.kv('CHECKS EVERY', count(cfg.interval_secs) + ' S'), K.kv('YOUR OWN FROM', zeros(data.own_threshold)), K.kv('SIGNED THIS HOUR', count(bus.signed_this_hour) + ' OF ' + count(bus.ceiling)))) : null;
        return [head('CLUSTER', hash('cluster'), 'YOUR SHARE', K.B(state[0], state[1] === 'warning' ? 'warning' : 'default')), ...out, share, tune];
      }

      const led = val(ledger), totals = led ? owedTotals(led.credits) : null;
      /* Bounty in one line: the terms and what is owed are a screen of their own (the foot's BOUNTY). */
      const owed = !led ? over('OWED', '—') : !totals.length ? over('OWED', '0') : over('OWED', K.flow(amt(totals[0][1], totals[0][0], 'warning'), totals.length > 1 ? K.L('+' + (totals.length - 1) + ' MORE', 'warning') : null));
      /* Two counts, each said for whose it is: the contributions YOU pay a bounty on, and the bounties OTHERS offer
         (crew_pay.rs terms_on_bus leaves your own out; the Bounty screen lists those under the same words). */
      const money = K.sec('BOUNTY', readings(3, over('YOU OFFER', count((data.links || []).filter(l => l.pay_enabled).length)), over('OTHERS OFFER', count((data.rates || []).length)), owed));

      /* Everyone this machine works with: what we hash for them, what they sent us. */
      const people = new Map();
      const P = (id, nm) => { let p = people.get(id); if (!p) { p = { id, name: '', now: 0, done: null, sent: null, last: 0, hashing: false, shared: false }; people.set(id, p); } if (nm) p.name = nm; return p; };
      for (const p of c.proofs || []) if (p.for && p.for.player) { const x = P(p.for.player, p.for.name); x.shared = true; if (p.state !== 'finished') x.now++; }
      for (const h of (val(config) && val(config).tally && val(config).tally.helped) || []) if (h.player_id) P(h.player_id).done = h.proofs;
      for (const p of c.pherals_for_you || []) if (p.player) { const x = P(p.player, p.name); x.sent = p.sent; x.last = p.last_ms; x.hashing = p.hashing === true; }
      const everyone = [...people.values()], rows = ui.everyone ? everyone : everyone.slice(0, CREW_ROWS);
      /* The players this device shared work with this session. Being IN SYNC is contributing to the Cluster; this
         table is who the work went between, and is empty until some has (it read "NOBODY IN SYNC YET" under IN SYNC). */
      const crew = K.sec('WORK SHARED · ' + everyone.length, everyone.length
        ? K.table([['WHO', 32], ['YOU HASH', 18], ['DONE', 14], ['SENT YOU', 16], ['LAST', 20]],
          rows.map(p => [person(p.id, p.name), p.now ? p.now + ' NOW' : '—', p.done == null ? '—' : count(p.done), p.sent == null ? '—' : count(p.sent), p.hashing ? K.L('HASHING', 'primary') : K.L(p.last ? K.ago(p.last) : '—', 'hint')]),
          peopleRows(rows, p => p.id, p => p.name))
        : K.empty('NO WORK SHARED YET'));
      if (everyone.length > CREW_ROWS) crew.lastChild.append(K.tight(K.link(ui.everyone ? 'FEWER' : 'ALL ' + everyone.length, () => { ui.everyone = !ui.everyone; ctx.refresh(); })));

      /* This session: what this machine did for others, what others did for it, and the last three records. */
      const pass = data.last_pass, refused = (Number(bus.refused_ceiling) || 0) + (Number(bus.refused_other) || 0), names = namesIn(data);
      const session = K.sec('THIS SESSION', readings(3, over('SOLVED FOR OTHERS', count(data.helped), 'primary'), over('SENT FOR YOU', count(bus.accepted_total), 'primary'),
        over('HASHING', count(data.taking)), over('LAST PASS', pass ? K.ago(pass.at_ms) + ' AGO' : '—'), refused ? over('REFUSED', count(refused), 'warning') : null),
        ...(data.feed || []).slice(0, 3).map(f => recordRow(f, names)));

      /* The same words System ▸ Status says for the Cluster part: IN SYNC (with whom), or ALONE. */
      const banner = K.col(K.D(state[0], state[1]), K.L(!name ? '—' : data.helping === true ? 'WITH ' + K.up(name) : 'NOT CONTRIBUTING TO ' + K.up(name), 'hint'));
      banner.classList.add('sx-flush');
      out.push(K.grid('244px minmax(0, 1fr)', K.stack(banner, share), K.stack(crew, session, money)));
      /* The actions stay on the room's bottom edge: the screen above is sized to leave them in view. */
      const foot = K.row(K.link('WHO SENDS FOR WHOM', hash('cluster', 'grants')), K.link('CONTRIBUTIONS · ' + (data.links || []).length, hash('cluster', 'links')), K.link('BOUNTY', hash('cluster', 'bounty')), K.sp());
      foot.classList.add('sx-end');
      if (cfg && typeof cfg.enabled === 'boolean') {
        /* The one act that applies: WORK ALONE while contributing, CONTRIBUTE while not (never a shut twin of the other). */
        foot.append(cfg.enabled ? K.btn('WORK ALONE', 'secondary', () => contributeTicket(ctx, data.player_id, cfg, false, name)) : K.btn('CONTRIBUTE', 'primary', () => contributeTicket(ctx, data.player_id, cfg, true, name)));
      }
      out.push(foot);
      return out;
    }, 'READING THE CLUSTER', 10000, () => dirty, true);
    return undefined;
  }

  /* Who may send proofs for whom (D, app round 5): the chain grants build, mine, refine and raid apart. Each helper you
     granted BY NAME carries four rights, each on or off through its own ticket (PermissionSetOnObject on your player,
     with that one hash right changed); a helper BY RANK has them through your guild's rank rule, closed on the guild row.
     Whether their device can use a right is read from their devices (the right must be on the signing key too). */
  const HASH = [['BUILD', 1048576], ['MINE', 2097152], ['REFINE', 4194304], ['RAID', 8388608]];
  const HASH_ALL = 15728640;
  /* The chain's rights words (`rights_words`, mcp/chain_acts.rs) back into bits: what a preview says a player holds now. */
  const RIGHT_BITS = { play: 1, admin: 2, update: 4, delete: 8, 'token transfer': 16, 'token infuse': 32, 'token migrate': 64, 'token defuse': 128, 'source allocation': 256, membership: 512, 'substation connection': 1024,
    'allocation connection': 2048, 'token burn': 4096, 'token mint': 8192, endpoint: 16384, 'join rules': 32768, 'entry substation': 65536, 'provider withdraw': 131072, 'provider open': 262144, 'guild create': 524288,
    'hash build': 1048576, 'hash mine': 2097152, 'hash refine': 4194304, 'hash raid': 8388608, 'names and pictures': 16777216 };
  const bitsOfWords = w => { const t = String(w || '').trim().toLowerCase(); if (t === 'all') return 33554431; if (!t || t === 'none') return 0; return t.split(' · ').reduce((n, x) => n | (RIGHT_BITS[x.trim()] || 0), 0); };
  /* What a helper holds on your player now, read through the rights preview's NOW (nothing is signed). */
  async function heldOn(me, helper) {
    const p = await S.objectRightsPreview(me, helper, 0);
    const now = (Array.isArray(p && p.rows) ? p.rows : []).find(r => String(r[0]).toUpperCase() === 'NOW');
    if (!now) throw Error('Rights not read');
    return bitsOfWords(now[1]);
  }
  /* Which hash rights any of a player's devices carries. */
  async function deviceHashes(player) {
    const d = await S.devices(player);
    return (d && Array.isArray(d.addresses) ? d.addresses : []).reduce((n, a) => n | (Number(a.permissions) || 0), 0) & HASH_ALL;
  }
  const workWords = bits => HASH.filter(h => bits & h[1]).map(h => h[0]).join(' · ') || 'NONE';
  /* A rights change from the backend's preview, signed in place. */
  async function rightsAct(ctx, note, read, o) {
    note.replaceChildren(K.loading('CHECKING'));
    let p;
    try { p = await read(); } catch (e) { if (ctx.alive()) note.replaceChildren(K.failed(e)); return false; }
    if (!ctx.alive()) return false;
    note.replaceChildren();
    const rows = [...o.rows, p.signs_as ? ['signs as', K.up(p.signs_as.index === 0 ? 'YOU' : p.signs_as.words || p.signs_as.label || '—')] : null, ['costs', 'NO CHARGE']].filter(Boolean);
    if (p.ok !== true) { await Shell.ticket({ title: o.title, rows, refused: (p.problems || []).join(' · ') || 'REFUSED' }); return false; }
    return signed(ctx, { title: o.title, verb: o.verb, tone: o.tone, note: (p.warnings || [])[0], rows, sign: async () => { const r = await p.sign(); if (!r || r.ok !== true) throw Error('Not confirmed.'); return { message: o.done || 'Signed' }; } });
  }
  function grants(ctx) {
    ctx.load(async () => {
      const [l, c] = await Promise.all([S.cluster(), S.clusterCrews()]);
      if (!l || !l.player_id || !c || !Array.isArray(c.crews)) throw new Error('Permissions were not returned.');
      return { data: l, crews: c.crews };
    }, ({ data, crews }) => {
      const me = data.player_id, sentBy = new Map((data.pherals || []).map(p => [p.player, p])), linkOf = new Map((data.links || []).filter(l => l.kind === 'player').map(l => [l.subject, l])), known = namesIn(data);
      /* A player by name (T1: "1-271 TO 1-271"): the one a read carries, else the one this install knows them by. */
      const nameOf = (id, ...said) => said.find(n => n && n !== id) || known.get(id) || null, sayWho = id => { const n = nameOf(id); return n ? K.up(Shell.named(n, id)) + ' ' + id : id; };
      const guildName = data.guild_id ? K.up(guildSaid(data.guild_id)) : '';
      const act = (kind, target, title, verb, rows, tone, extra) => signed(ctx, {
        title, verb, tone, rows,
        sign: async () => { await S.clusterContribute({ operator: me, kind, target, ...(extra || {}) }); return { message: title + ' sent' }; },
      });
      const note = K.col();
      /* Everyone who may send your proofs: by name (granted) or by rank (your guild's rule). */
      const mine = new Map();
      for (const crew of crews) for (const p of crew.granted || []) if (!mine.has(p)) mine.set(p, 'name');
      for (const l of linkOf.values()) if (l.they_can_help_me && l.they_can_help_me !== 'denied' && !mine.has(l.subject)) mine.set(l.subject, l.they_can_help_me === 'guild_rank' ? 'rank' : l.they_can_help_me === 'owner' ? 'owner' : 'name');
      const people = [...mine];
      const cells = new Map();
      const rows = people.map(([p, by]) => {
        const s = sentBy.get(p), l = linkOf.get(p);
        const chips = HASH.map(h => { const c = K.col(K.L('…', 'hint')); c.dataset.right = h[0]; return c; });
        const dev = K.col(K.L('…', 'hint'));
        cells.set(p, { chips, dev, by });
        return [person(p, nameOf(p, s && s.name, l && l.name)), ...chips, K.L(by === 'rank' ? 'RANK' : by === 'owner' ? 'OWNER' : 'NAME', 'hint'), dev, s ? count(s.spent) + '/' + count(s.sent) : '—',
          by === 'name' ? K.name(K.link('REVOKE', () => act('revoke', p, 'Revoke', 'REVOKE', [['player', sayWho(p)], ['takes', 'BUILD · MINE · REFINE · RAID', 'destructive'], ['may send your proofs', 'NO', 'destructive']], 'destructive'), 'destructive'), 'Revoke ' + sayWho(p)) : K.L('—', 'hint')];
      });
      for (const crew of crews) {
        if (crew.guild_rank_open == null || !crew.guild_id) continue;
        rows.push([guildObj(crew.guild_id), ...HASH.map(h => K.tick(true, h[0] + ' · GUILD ' + crew.guild_id + ' · on by rank')), K.L('RANK ' + crew.guild_rank_open + ' AND UP', 'hint'), '—', '—',
          K.link('CLOSE', () => act('guild_close', crew.guild_id, 'Close to guild', 'CLOSE', [['guild', guildSaid(crew.guild_id, true)], ['may send your proofs', 'NO', 'destructive']], 'destructive'), 'destructive')]);
      }
      /* Each by-name helper's four rights and their device, read once each (a handful at most). */
      const toggle = (p, h, cur) => {
        const give = !(cur & h[1]), next = give ? cur | h[1] : cur & ~h[1], who = sayWho(p);
        return rightsAct(ctx, note, () => S.objectRightsPreview(me, p, next), {
          title: give ? 'Grant' : 'Take a grant', verb: give ? 'GRANT' : 'TAKE', tone: give ? 'primary' : 'destructive', done: give ? 'Granted' : 'Taken',
          rows: [[give ? 'let' : 'stop', who + (give ? ' SEND YOUR ' : ' SENDING ') + h[0] + ' PROOFS', give ? 'primary' : 'destructive'], [give ? 'gives' : 'takes', h[0], give ? 'warning' : 'destructive'], ['keeps', workWords(next & ~h[1] & HASH_ALL)],
            ['by', 'NAME · LASTS IF THEY LEAVE' + (guildName ? ' ' + guildName : '')], ['output', 'LANDS WITH YOU']],
        });
      };
      Promise.resolve().then(async () => {
        for (const [p, c] of [...cells].slice(0, 8)) {
          const [held, dev] = await Promise.allSettled([c.by === 'name' ? heldOn(me, p) : Promise.resolve(HASH_ALL), deviceHashes(p)]);
          if (!ctx.alive()) return;
          const cur = held.status === 'fulfilled' ? held.value : null;
          c.chips.forEach((node, i) => {
            const h = HASH[i];
            if (cur == null) return void node.replaceChildren(K.L('—', 'hint'));
            const on = !!(cur & h[1]);
            /* #59: the same control the grant ticket uses (a checkbox), never a badge; a press opens that one right's
               ticket and the box keeps the chain's state until the re-read. By rank or owner: read only. */
            const box = K.tick(on, h[0] + ' · ' + sayWho(p) + ' · ' + (on ? 'on' : 'off'), c.by === 'name' ? () => toggle(p, h, cur) : null, true);
            box.dataset.on = String(on);
            node.replaceChildren(box);
          });
          const need = cur == null ? HASH_ALL : cur & HASH_ALL;
          c.dev.replaceChildren(dev.status !== 'fulfilled' ? K.L('—', 'hint') : (dev.value & need) === need && need ? K.L('CAN HASH', 'primary') : K.L("CAN'T HASH", 'warning'));
        }
      });
      const t1 = K.sec('MAY SEND YOUR PROOFS', rows.length ? K.table([['WHO', 20], ['BUILD', 8], ['MINE', 8], ['REFINE', 8], ['RAID', 8], ['BY', 12], ['THEIR DEVICE', 14], ['USED', 10], ['', 12]], rows, { label: 'Who may send proofs for you' }) : K.empty('NOBODY YET'), note);
      /* Grant by name: found by name (the Send picker's lookup), the four kinds chosen, one ticket. */
      const gnote = K.col(), picked = { id: null, name: null, bits: HASH_ALL }, found = K.col(), chosen = K.col();
      const pick = h => {
        if (!PLAYER.test(h.id || '') || h.id === me) return void gnote.replaceChildren(K.alert('ENTER ANOTHER PLAYER', 'warning'));
        gnote.replaceChildren(); found.replaceChildren();
        Object.assign(picked, { id: h.id, name: h.name || null });
        chosen.replaceChildren(K.tight(K.L(sayWho(h.id)), K.L(h.guild_name ? K.up(h.guild_name) : '', 'hint')));
      };
      let seq = 0;
      const field = entry('Find a player', 'NAME OR ID', '', v => {
        const q = v.trim(), my = ++seq;
        picked.id = null; chosen.replaceChildren();
        if (!q) return void found.replaceChildren();
        if (PLAYER.test(q)) return void pick({ id: q, name: known.get(q) });
        found.replaceChildren(K.loading('LOOKING'));
        Promise.resolve().then(() => S.sendLookup(q)).then(r => {
          if (my !== seq || !ctx.alive()) return;
          const hits = ((r && r.hits) || []).filter(h => h.kind === 'player' && h.id !== me);
          found.replaceChildren(...(hits.length ? hits.slice(0, 5).map(h => K.tight(K.link(K.up(Shell.named(h.name || h.id, h.id)), () => pick(h)), K.sp(), K.L(K.up(h.guild_name || ''), 'hint'))) : [K.L(K.up((r && r.why) || 'NOBODY FOUND'), 'warning')]));
        }, e => { if (my === seq && ctx.alive()) found.replaceChildren(K.failed(e)); });
      });
      const boxes = HASH.map(h => K.chk(h[0], true, v => { picked.bits = v ? picked.bits | h[1] : picked.bits & ~h[1]; }));
      const grant = K.btn('GRANT', 'secondary', async () => {
        const id = picked.id;
        if (!PLAYER.test(id || '') || id === me) { const typed = field.field.value.trim(); return void gnote.replaceChildren(K.alert(typed && typed !== me ? 'PICK A PLAYER FROM THE LIST' : 'ENTER ANOTHER PLAYER', 'warning')); }
        if (!(picked.bits & HASH_ALL)) return void gnote.replaceChildren(K.alert('CHOOSE THE WORK', 'warning'));
        gnote.replaceChildren();
        const rowsFor = bits => [['let', sayWho(id) + ' SEND YOUR PROOFS', 'primary'], ['gives', workWords(bits), 'warning'], ['by', 'NAME · LASTS IF THEY LEAVE' + (guildName ? ' ' + guildName : '')], ['output', 'LANDS WITH YOU']];
        /* All four: the Cluster's own grant (it keeps the grant on its list); fewer: that set of hash rights on your player. */
        if ((picked.bits & HASH_ALL) === HASH_ALL) return act('grant', id, 'Grant', 'GRANT', rowsFor(HASH_ALL));
        let cur;
        try { cur = await heldOn(me, id); } catch (e) { if (ctx.alive()) gnote.replaceChildren(K.failed(e)); return; }
        if (!ctx.alive()) return;
        rightsAct(ctx, gnote, () => S.objectRightsPreview(me, id, (cur & ~HASH_ALL) | (picked.bits & HASH_ALL)), { title: 'Grant', verb: 'GRANT', rows: rowsFor(picked.bits), done: 'Granted' });
      });
      const give = K.sec('GRANT', K.tight(K.L('BY NAME', 'hint'), field, grant), found, chosen, K.tight(...boxes), gnote);
      if (data.guild_id) {
        let every = true, rank = 1;
        const open = K.btn('OPEN', 'secondary', () => act('guild_open', data.guild_id, 'Open to guild', 'OPEN',
          [['guild', guildSaid(data.guild_id, true)], ['ranks', every ? 'EVERY RANK' : 'RANK ' + rank + ' AND UP'], ['gives', 'BUILD · MINE · REFINE · RAID', 'warning'], ['may send your proofs', 'YES', 'primary']], 'primary', { rank: every ? null : rank }));
        give.lastChild.append(K.tight(guildMark(K.L('BY RANK ' + data.guild_id, 'hint'), data.guild_id, 'BY RANK '), K.chk('EVERY RANK', true, v => { every = v; }), K.step(1, 'Rank', v => { rank = v; }, 1, 99), K.sp(), open));
      }
      /* Who you may send for, and whether THIS device can hash for them. */
      const theirs = (data.links || []).filter(l => l.kind === 'player' && l.i_can_help_them && l.i_can_help_them !== 'denied');
      const myDev = K.L('…', 'hint');
      Promise.resolve().then(() => S.devices()).then(d => {
        if (!ctx.alive()) return;
        const mineKey = (d && Array.isArray(d.addresses) ? d.addresses : []).find(a => a.this_install), bits = mineKey ? (Number(mineKey.permissions) || 0) & HASH_ALL : 0;
        myDev.textContent = bits === HASH_ALL ? 'CAN HASH' : bits ? workWords(bits) : "CAN'T HASH";
        myDev.className = 'sui-text-label sui-text-' + (bits === HASH_ALL ? 'primary' : 'warning');
      }, () => { myDev.textContent = '—'; });
      const t2 = K.sec('YOU MAY SEND FOR', theirs.length
        ? K.table([['WHO', 34], ['BY', 22], ['CONTRIBUTION', 22], ['', 22]], theirs.map(l => [person(l.subject, nameOf(l.subject, l.name)), AUTH[l.i_can_help_them] || K.up(l.i_can_help_them), K.name(K.link('OPEN', hash('cluster', 'links', l.crew_id)), 'Open the contribution to ' + sayWho(l.subject)), '']), peopleRows(theirs, l => l.subject, l => nameOf(l.subject, l.name)))
        : K.empty('NOBODY YET'), theirs.length ? K.kv('THIS DEVICE', myDev) : null);
      const bus = data.bus || {};
      const line = K.tight(K.L('THIS HOUR ' + count(bus.signed_this_hour) + ' OF ' + count(bus.ceiling) + ' SIGNED', 'hint'), K.L('SENT FOR YOU ' + count(bus.accepted_total), 'hint'),
        K.L('REFUSED ' + count((Number(bus.refused_ceiling) || 0) + (Number(bus.refused_other) || 0)), bus.refused_other || bus.refused_ceiling ? 'warning' : 'hint'), K.L('YOU SENT ' + count(data.reported), 'hint'));
      line.classList.add('sx-wrap');
      return [K.trail([{ label: 'CLUSTER', act: hash('cluster') }, { label: 'WHO SENDS FOR WHOM' }], () => Shell.go(hash('cluster'))), line, t1, t2, give];
    }, 'READING PERMISSIONS');
  }

  /* Contributions: every link, and what each would take. */
  function links(ctx) {
    ctx.load(async () => {
      const [l, c] = await Promise.all([S.cluster(), S.clusterCrews()]);
      if (!l || !l.player_id || !Array.isArray(l.links) || !c || !Array.isArray(c.crews)) throw new Error('Contributions were not returned.');
      return { data: l, crews: c.crews };
    }, ({ data, crews }) => {
      const me = data.player_id, known = namesIn(data);
      /* A contribution to a player is named for the player (its stored name is often their id: "1-271 TO 1-271"). */
      const whoName = l => (l.kind === 'player' ? known.get(l.subject) || (l.name && l.name !== l.subject ? l.name : null) : null);
      const title = l => (l.kind === 'player' ? (l.name && l.name !== l.subject && !PLAYER.test(l.name) ? K.up(l.name) : 'PLAYER') : l.kind === 'guild' ? (l.name && !/^0-\d{1,9}$/.test(l.name) ? K.up(l.name) : 'GUILD') : K.up(l.name || l.kind));
      const stop = link => {
        const before = crews.find(x => x.room_id === link.crew_id);
        if (!before) return void ctx.refresh();
        const rows = [['contribution', link.kind === 'player' && whoName(link) ? K.up(whoName(link)) + ' ' + link.subject : link.kind === 'guild' && link.subject ? guildSaid(link.subject, true) : link.name || link.subject || link.kind]];
        if (before.guild_rank_open != null && before.guild_id) rows.push(['closes', guildSaid(before.guild_id, true), 'destructive']);
        if ((before.granted || []).length) rows.push(['revokes', before.granted.length + ' PLAYERS', 'destructive']);
        signed(ctx, { title: 'Stop contributing', verb: 'STOP', tone: 'destructive', rows, sign: async () => { await S.stopClusterContribution(me, before, () => true); return { message: 'Contribution stopped' }; } });
      };
      const to = l => (l.kind === 'anyone' ? K.L('ANYONE') : l.kind === 'guild' ? guildObj(l.subject) : person(l.subject, whoName(l)));
      const table = data.links.length
        ? K.table([['CONTRIBUTION', 20], ['TO', 28], ['WORK', 12], ['BOUNTY', 18], ['DO', 22]], data.links.map(l => [title(l), to(l), l.working === true ? K.L('ON', 'primary') : l.working === false ? K.L('OFF', 'hint') : '—',
          l.pay_enabled ? amt(l.rate, l.denom) : K.L('—', 'hint'),
          K.tight(K.link('LOOK', hash('cluster', 'links', l.crew_id)), K.link('BOUNTY', hash('cluster', 'bounty', l.crew_id)), K.link('STOP', () => stop(l), 'destructive'))]),
        { doors: () => messages(), label: 'Contributions' })
        : K.empty('NO CONTRIBUTIONS YET');
      const note = K.col(), field = entry('Player id', '1-…', '');
      const start = (kind, target) => signed(ctx, {
        title: 'Contribute', verb: 'CONTRIBUTE', rows: [['to', kind === 'guild' ? guildSaid(target, true) : known.get(target) ? K.up(known.get(target)) + ' ' + target : target], ['signs for them', 'NO'], ['hashes for them', 'YES', 'primary']],
        sign: async () => { await S.clusterContribute({ operator: me, kind, target }); return { message: 'Contributing' }; },
      });
      const add = K.sec('CONTRIBUTE', K.tight(K.L('TO A PLAYER', 'hint'), field, K.btn('CONTRIBUTE', 'secondary', () => {
        const id = field.field.value.trim();
        if (!PLAYER.test(id) || id === me) return void note.replaceChildren(K.alert('ENTER ANOTHER PLAYER ID · 1-…', 'warning'));
        note.replaceChildren(); start('player', id);
      })), note);
      if (data.guild_id) add.lastChild.append(K.tight(K.L('TO YOUR GUILD', 'hint'), guildObj(data.guild_id), K.sp(), K.btn('CONTRIBUTE', 'secondary', () => start('guild', data.guild_id))));
      return [head('CLUSTER', hash('cluster'), 'CONTRIBUTIONS'), table, add];
    }, 'READING CONTRIBUTIONS');
  }

  function preview(ctx, room) {
    ctx.load(async () => {
      const l = await S.cluster();
      if (!l || !l.player_id) throw new Error('Account not returned.');
      const link = (l.links || []).find(x => x.crew_id === room);
      if (!link) throw new Error('This contribution no longer exists.');
      return { link, names: namesIn(l), p: await S.clusterPreview(l.player_id, room) };
    }, ({ link, names, p }) => [
      head('CONTRIBUTIONS', hash('cluster', 'links'), link.kind === 'player' && names.get(link.subject) ? names.get(link.subject) : link.name || link.subject || link.kind, K.sp(), messages()),
      K.grid(4, K.stat('READY', count(p.ripe), 'PROOFS'), K.stat('YOURS', count(p.mine.length), 'NEXT PASS', 'primary'), K.stat('MEMBERS', count(p.members.length)), K.stat('BLOCK', count(p.block), 'EPOCH ' + count(p.epoch))),
      p.mine.length
        ? K.table([['OWNER', 28], ['OBJECT', 28], ['TASK', 20], ['STARTED AT', 24]], p.mine.map(t => [person(t.owner_player, names.get(t.owner_player)), object(t.object_id), K.up(t.task || '—'), Number(t.block_start) > 0 ? count(t.block_start) : '—']))
        : K.empty('NOTHING TO TAKE RIGHT NOW'),
      K.sec('MEMBERS · ' + p.members.length, p.members.length ? K.table([['WHO', 60], ['TURN', 40]], p.members.map((m, i) => [person(m, names.get(m)), i === p.slot ? K.L('YOU', 'primary') : String(i)]), peopleRows(p.members, m => m, m => names.get(m))) : K.empty('NO MEMBERS')),
    ], 'READING WORK');
  }

  /* Bounty: the terms on one contribution, what is owed, settling it. */
  const TERMS = [['rate_per_difficulty', 'PER DIFFICULTY'], ['per_helper_cap', 'LIMIT EACH'], ['epoch_cap', 'LIMIT PER ROUND'], ['min_payout', 'SMALLEST SEND'], ['epoch_secs', 'ROUND · SECONDS']];
  function bounty(ctx, room) {
    ctx.load(async () => {
      const [l, c] = await Promise.all([S.cluster(), S.clusterCrews()]);
      if (!l || !l.player_id || !c || !Array.isArray(c.crews)) throw new Error('Bounty records were not returned.');
      const crew = room ? c.crews.find(x => x.room_id === room) : c.crews[0];
      if (room && !crew) throw new Error('This contribution no longer exists.');
      const ledger = await S.clusterLedger(crew ? crew.room_id : undefined);
      if (!ledger || !Array.isArray(ledger.credits) || !Array.isArray(ledger.unconfirmed)) throw new Error('Bounty records were not returned.');
      await placeStructs(ledger.credits.slice(0, 30).map(x => x.object_id));
      return { data: l, crews: c.crews, crew, ledger };
    }, ({ data, crews, crew, ledger }) => {
      const me = data.player_id, out = [head('CLUSTER', hash('cluster'), 'BOUNTY')], known = namesIn(data);
      if (crews.length > 1) out.push(K.row(...crews.map(x => K.link(K.up(x.name || x.scope || 'CONTRIBUTION'), hash('cluster', 'bounty', x.room_id), crew && x.room_id === crew.room_id ? 'primary' : 'hint'))));
      let left;
      if (!crew) left = K.sec('TERMS', K.empty('NO CONTRIBUTION TO SET A BOUNTY ON'), K.tight(K.link('CONTRIBUTIONS', hash('cluster', 'links'))));
      else {
        const before = { ...crew.pay }, fields = new Map(), note = K.col();
        let auto = before.enabled === true;
        /* #60: Alpha terms are typed in grams, the unit OTHERS OFFER is written in (the chain keeps micro-Alpha: converted
           on save). A guild token's terms stay in its own base unit, named on the tag. ROUND · SECONDS is a plain number. */
        const inAlpha = before.denom === 'ualpha', shown = key => inAlpha && key !== 'epoch_secs';
        const toField = (key, v) => (shown(key) && fin(v) ? String(Number((Number(v) / 1e6).toFixed(6))) : v);
        const toBase = (key, v) => (shown(key) ? Math.round(v * 1e6) : v);
        left = K.sec(inAlpha ? 'TERMS' : 'TERMS · ' + denomName(before.denom));
        for (const [key, label] of TERMS) {
          const f = entry(label, '0', toField(key, before[key]));
          f.field.inputMode = 'decimal';
          fields.set(key, f.field);
          let mark = null;
          if (shown(key)) { mark = K.LN(K.el('small', 'sui-unit sx-g', 'g'), 'hint'); mark.setAttribute('aria-label', 'grams'); }
          left.lastChild.append(K.tight(K.L(label, 'hint'), f, mark));
        }
        left.lastChild.append(K.chk('SEND AUTOMATICALLY', auto, v => { auto = v; }), K.kv('THIS ROUND', amt(ledger.spent_this_epoch, before.denom)), note,
          K.tight(K.sp(), K.btn('SAVE TERMS', 'secondary', () => {
            const after = { ...before, enabled: auto }, rows = [['contribution', crew.name || crew.scope || '—']];
            for (const [key, label] of TERMS) {
              const raw = fields.get(key).value.trim(), typed = Number(raw);
              if (raw === '' || !Number.isFinite(typed) || typed < 0 || (key === 'epoch_secs' && (!Number.isInteger(typed) || typed < 1))) return void note.replaceChildren(K.alert(label + ' · ENTER A NUMBER', 'warning'));
              /* A field left as it was drawn keeps the stored figure exactly (no rounding through grams). */
              const v = raw === String(toField(key, before[key])) ? before[key] : toBase(key, typed);
              after[key] = v;
              if (v !== before[key]) rows.push([label, shown(key) ? K.tight(amt(before[key], before.denom, null, true), K.L('→'), amt(v, before.denom, 'primary', true)) : before[key] + ' → ' + v, 'primary']);
            }
            if (after.enabled !== before.enabled) rows.push(['send automatically', after.enabled ? 'ON' : 'OFF', after.enabled ? 'warning' : null]);
            if (rows.length === 1) return void note.replaceChildren(K.alert('NOTHING CHANGED', 'default', 'info'));
            note.replaceChildren();
            signed(ctx, { title: 'Bounty terms', verb: 'SAVE TERMS', rows, sign: async () => {
              const r = await S.saveRewardTerms({ operator: me, room: crew.room_id, before, after });
              if (!r || r.room !== crew.room_id || Object.keys(after).some(k => !r.pay || r.pay[k] !== after[k])) throw new Error('Saved terms differ from the review.');
              return { message: 'Terms saved' };
            } });
          })));
      }
      const credits = ledger.credits.filter(c => owedOf(c) !== 0), plan = Array.isArray(ledger.plan) ? ledger.plan : [];
      const owed = K.sec('OWED · ' + credits.length, credits.length
        ? K.table([['TO', 26], ['WORK', 34], ['EARNED', 20], ['OWED', 20]], credits.slice(0, 30).map(c => [person(c.helper_player, known.get(c.helper_player)), K.tight(K.L(K.up(c.category || 'WORK'), 'hint'), object(c.object_id)), amt(c.amount_base, c.denom), amt(owedOf(c), c.denom, 'warning')]))
        : K.empty('NOTHING OWED'));
      if (ledger.unconfirmed.length) owed.lastChild.append(K.kv('SENT · NOT CONFIRMED', count(ledger.unconfirmed.length), 'warning'));
      const foot = K.tight(...owedTotals(ledger.credits).flatMap(([denom, v]) => [K.L('OWED', 'hint'), amt(v, denom, 'warning')]), K.sp());
      if (crew) {
        foot.append(K.disable(K.btn('SETTLE ' + plan.length, 'primary', () => signed(ctx, {
          title: 'Settle bounty', verb: 'SEND', rows: plan.slice(0, 8).map(p => [known.get(p.helper_player) ? K.up(known.get(p.helper_player)) + ' ' + p.helper_player : p.helper_player, amt(p.amount_base, p.denom, null, true), p.capped ? 'warning' : 'primary']).concat(plan.length > 8 ? [['and', (plan.length - 8) + ' MORE']] : []),
          sign: async () => { const r = await S.settleCluster(me, crew.room_id, ledger.plan); return { message: r.paid.length + ' sent' }; },
        })), !plan.length));
      }
      owed.lastChild.append(foot);
      const rates = data.rates || [];
      /* Your own offer is the TERMS box beside this; the list is everyone else's (the Cluster tab counts them as OTHERS OFFER). */
      const market = K.sec('OTHERS OFFER · ' + rates.length, rates.length
        ? K.table([['BY', 40], ['PER DIFFICULTY', 30], ['LIMIT EACH', 30]], rates.map(r => [person(r.payer, r.name), amt(r.rate, r.denom), r.per_helper_cap ? amt(r.per_helper_cap, r.denom) : '—']), peopleRows(rates, r => r.payer, r => r.name))
        : K.empty('NO BOUNTY FROM OTHERS'));
      out.push(K.grid('240px minmax(0, 1fr)', left, K.stack(owed, market)));
      return out;
    }, 'READING BOUNTY');
  }

  /* ── ENGINE ──────────────────────────────────────────────────────────── */
  const ENGINE_KEYS = ['enabled', 'engine_pref', 'difficulty_start', 'max_concurrent', 'auto_tune'];
  function engine(ctx) {
    let dirty = false;
    live(ctx, async () => {
      const [cfg, list, work] = await Promise.allSettled([S.engineSettings(), S.hashEngine(), S.operations()]);
      if (cfg.status === 'rejected') throw cfg.reason;
      return { cfg: cfg.value, list, work };
    }, ({ cfg, list, work }) => {
      dirty = false;
      const before = cfg, draft = { ...cfg }, machine = val(list), ops = val(work), status = K.col();
      const tasks = (machine && machine.tasks) || [], running = tasks.filter(t => t.status === 'running'), waiting = tasks.filter(t => t.status === 'waiting' || t.status === 'starting');
      const changed = () => ENGINE_KEYS.filter(k => draft[k] !== before[k]);
      const save = K.btn('SAVE', 'primary', () => {
        const put = () => S.saveEngineSettings(before, { ...draft }, ctx.alive);
        if (before.enabled && !draft.enabled) {
          return signed(ctx, { title: 'Stop hashing', verb: 'STOP HASHING', tone: 'destructive',
            rows: [['running', count(running.length), 'warning'], ['waiting', count(waiting.length)], ['proofs', 'CANCELLED', 'destructive']],
            sign: async () => { await put(); return { message: 'Hashing stopped' }; } });
        }
        write(ctx, save, status, put);
      });
      const touch = () => { dirty = changed().length > 0; K.disable(save, !dirty); };
      const stepRow = (label, key) => K.col(K.L(label, 'hint'), K.step(draft[key], label, v => { draft[key] = v; touch(); }, 1, 64));
      const slots = K.sec('SLOTS', K.chk('HASHING', draft.enabled, v => { draft.enabled = v; touch(); }), stepRow('PROOFS AT ONCE', 'max_concurrent'), stepRow('START AT · ZEROS', 'difficulty_start'),
        K.chk('AUTO TUNE', draft.auto_tune, v => { draft.auto_tune = v; touch(); }));
      const pick = K.sec('ENGINE', ...K.radios('sx-engine', [['auto', 'AUTO'], ['gpu', 'GPU'], ['cpu', 'CPU']], draft.engine_pref, v => { draft.engine_pref = v; touch(); }));
      pick.classList.add('sx-flush');
      touch();

      const out = [];
      const gpu = machine ? machine.gpu_available === true : cfg.gpu_available === true, onCpu = cfg.effective_engine === 'cpu';
      if (cfg.gpu_available === false && cfg.engine_pref !== 'cpu') out.push(K.alert('GPU NOT READY · HASHING ON CPU'));
      if (cfg.enabled === false) out.push(K.alert('HASHING PAUSED', 'warning'));
      const load = Math.min(100, (running.length / Math.max(1, cfg.max_concurrent)) * 100);
      const dev = (name, what, pct, badge, mod) => { const n = K.L(name); n.classList.add('el'); return K.col(K.tight(n, K.L(what, 'hint'), K.sp(), K.B(badge, mod)), K.bar(pct)); };
      const devices = K.sec('DEVICES');
      if (!machine) devices.lastChild.append(K.failed(why(list)));
      else {
        const info = machine.gpu_info || {};
        if (gpu) devices.lastChild.append(dev(K.up(info.name || 'GPU'), K.up(info.backend || ''), onCpu ? 0 : load, cfg.enabled === false ? 'OFF' : onCpu ? 'NOT USED' : running.length ? 'RUNNING' : 'IDLE', cfg.enabled === false || onCpu ? 'warning' : 'default'));
        else devices.lastChild.append(dev('GPU', 'NOT READY', 0, 'OFF', 'destructive'));
        if (!gpu || onCpu) devices.lastChild.append(dev(fin(machine.cpu_threads) ? 'CPU × ' + machine.cpu_threads : 'CPU', running.length + ' TASKS', load, cfg.enabled === false ? 'OFF' : running.length ? 'RUNNING' : 'IDLE', 'warning'));
      }
      const rate = running.reduce((n, t) => n + (Number(t.hashrate) > 0 ? Number(t.hashrate) : 0), 0);
      /* #61: the rate on CPU is the fallback's (a fraction of the GPU's): warning while on CPU, as WAITING is. */
      const now = K.sec('NOW', K.grid(2, K.kv('RATE', rate > 0 ? mhs(rate / 1000) : '—', onCpu ? 'warning' : 'primary'), K.kv('NEXT PROOF ON', K.up(cfg.effective_engine || '—')),
        K.kv('RUNNING', machine ? count(running.length) + ' OF ' + count(cfg.max_concurrent) : '—'), K.kv('START AT', zeros(cfg.difficulty_start)),
        K.kv('WAITING', machine ? count(waiting.length) : '—', waiting.length ? 'warning' : null)));
      const stats = ops && ops.pow_stats;
      const solves = K.sec('SOLVES · 24 HOURS', !ops ? K.failed(why(work)) : !Array.isArray(stats) ? K.failed((stats && stats.error) || 'Solve record unavailable')
        : !stats.length ? K.empty('NO SOLVES RECORDED')
          : K.table([['ENGINE', 22], ['SOLVES', 20], ['MEDIAN', 22], ['ZEROS', 14], ['RATE', 22]], [...stats].sort((a, b) => b.solves - a.solves).map(s => [K.up(s.engine || '—'), count(s.solves), dur(s.median_duration_ms), count(s.median_difficulty), solveRate(s)]), { label: 'Solves by engine, 24 hours' }));
      out.push(K.grid('236px minmax(0, 1fr)', K.stack(slots, pick, K.tight(K.link('DISCARD', () => ctx.refresh(), 'hint'), K.sp(), save), status), K.stack(devices, now, solves)));
      out.push(K.row(K.link('PROOF QUEUE', hash('queue')), K.sp()));
      return out;
    }, 'READING ENGINE', 5000, () => dirty);
  }

  const CLUSTER_SCREENS = ['grants', 'links', 'bounty', 'share'];
  Shell.register('cluster', {
    title: 'Work', about: 'Proofs, the Cluster, the hash engine',
    subs: [['queue', 'QUEUE'], ['cluster', 'CLUSTER'], ['engine', 'ENGINE']],
    /* #cluster alone opens the first tab, as every room does (the rail's WORK lands on the queue). An opened
       Cluster screen named without its tab is still the Cluster; a link that means the Cluster says #cluster/cluster. */
    owns: part => (CLUSTER_SCREENS.includes(part) ? 'cluster' : null),
    render(ctx) { (ctx.sub === 'queue' ? queue : ctx.sub === 'engine' ? engine : cluster)(ctx); },
  });
})();
