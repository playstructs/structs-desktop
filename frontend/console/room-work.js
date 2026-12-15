/* Structs Desktop — Work: the proof queue, the Cluster, the hash engine.
 *
 * Routes (the root is `cluster`, the rail calls it WORK):
 *   #cluster                         the first tab, the proof queue (what the rail's WORK opens)
 *   #cluster/queue                   proof queue
 *   #cluster/cluster                 the Cluster
 *   #cluster/queue/task/<id>         one proof, opened
 *   #cluster/queue/finished          solved proofs and the solve record
 *   #cluster/queue/solved/<n>        one solved proof from the record
 *   #cluster/cluster/grants          who may send proofs for whom (also #cluster/grants, links, bounty, share)
 *   #cluster/cluster/links[/<room>]  contributions, and what one would take now
 *   #cluster/cluster/bounty[/<room>] bounty terms, what is owed, settle
 *   #cluster/engine                  hash engine
 *
 * A difficulty has two units and the backend names both: the leading-zero bar
 * (`current_difficulty`, drawn as ZEROS) and the decay range in blocks
 * (`difficulty_target`, drawn as RANGE). They are never mixed here.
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
  function amt(v, denom, t) {
    if (!fin(v)) return K.L('—', t);
    const x = Number(v);
    return denom === 'ualpha' ? K.alpha(x / 1e6, t, { exact: true }) : K.L(x.toLocaleString('en-US', { maximumFractionDigits: 6 }) + ' ' + K.up(denom || ''), t);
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
    return a;
  }
  /* A table whose rows are PEOPLE: the row opens that person and ends with their doors. idOf(row) → a player id. */
  const peopleRows = (list, idOf, nameOf) => ({
    onRow: i => { const id = idOf(list[i]); if (PLAYER.test(id || '')) Shell.dossier(id); },
    doors: (r, i) => { const id = idOf(list[i]); return PLAYER.test(id || '') ? K.personDoors(id, list[i] && list[i].planet_id, nameOf ? nameOf(list[i]) : null) : null; },
  });
  /* A text field that takes the room left in its row instead of its own width. */
  const entry = K.entry;
  const object = id => (OBJ.test(id || '') ? K.link(id, () => Shell.dossier(id)) : K.L(id || '—'));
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
    const [work, links] = await Promise.allSettled([S.operations(), S.cluster()]);
    if (work.status === 'rejected') throw work.reason;
    const data = work.value;
    if (!data || !Array.isArray(data.tasks) || !data.counts) throw new Error('Proof queue unavailable.');
    const shared = new Map();
    const c = val(links);
    for (const p of (c && c.cluster && c.cluster.proofs) || []) shared.set(p.object, p);
    return { data, shared, cluster: c };
  };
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
    if (ctx.rest[0] === 'task' && ctx.rest[1]) return task(ctx, ctx.rest[1]);
    if (ctx.rest[0] === 'finished') return finished(ctx);
    if (ctx.rest[0] === 'solved') return solved(ctx, ctx.rest[1]);
    live(ctx, readQueue, ({ data, shared, cluster }) => {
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
        out.push(K.table([['TASK', 28], ['FOR', 22], ['STAGE', 18], ['ZEROS', 12], ['NEXT', 20]],
          shown.map(t => [taskName(t), taskFor(t, shared), stage(t.status), count(t.current_difficulty), K.L(t.status === 'completed' ? 'DONE' : eta(t.eta), 'hint')]),
          { doors: (r, i) => (shared.has(shown[i].task_id) ? messages() : null), onRow: i => Shell.go(hash('queue', 'task', shown[i].task_id)) }));
        if (list.length > shown.length) out.push(K.row(K.link('MORE', () => { ui.rows += 40; ctx.refresh(); })));
      }
      const foot = K.row(K.link('FINISHED', hash('queue', 'finished')), K.sp());
      if (cfg.enabled !== false) foot.append(K.btn('PAUSE HASHING', 'secondary', () => pauseTicket(ctx, data.counts)));
      out.push(foot);
      return out;
    }, 'READING PROOFS', 5000);
  }

  function task(ctx, id) {
    const back = hash('queue');
    live(ctx, readQueue, ({ data, shared }) => {
      const t = data.tasks.find(x => x.task_id === id);
      if (!t) return [head('QUEUE', back, id), K.empty('THIS PROOF IS NO LONGER QUEUED')];
      const pct = /^\d+(\.\d+)?%$/.test(t.percent_complete || '') ? Number(t.percent_complete.slice(0, -1)) : null;
      const subject = base(t.task_id), sharedRow = shared.get(t.task_id);
      const diff = K.sec('DIFFICULTY', K.kv('NOW', zeros(t.current_difficulty)), K.kv('RANGE', count(t.difficulty_target) + ' BLOCKS'),
        K.kv('AGE', count(t.block_age) + ' BLOCKS'), K.kv('STARTED AT BLOCK', count(t.block_start)), K.kv('BLOCKS LEFT', count(t.blocks_remaining)));
      if (t.target_source) diff.lastChild.append(K.kv('RANGE FROM', K.up(t.target_source), 'warning'), K.kv('STARTED AGAIN', count(t.retunes)));
      const prog = K.sec('PROGRESS', K.tight(K.L(t.status === 'completed' ? 'SOLVED' : pct == null ? '—' : t.percent_complete), K.sp(), K.L(t.status === 'completed' ? 'DONE' : eta(t.eta), 'hint')), K.bar(t.status === 'completed' ? 100 : pct || 0),
        K.kv('IN THIS STAGE', t.state_since_ms > 0 ? K.ago(t.state_since_ms) : '—'));
      if (t.result_exists) prog.lastChild.append(K.kv('SOLVED AT', zeros(t.result_difficulty), 'primary'));
      const acts = K.sec('DO');
      const body = acts.lastChild;
      if (OBJ.test(subject)) body.append(K.link('OPEN ' + subject, () => Shell.dossier(subject)));
      if (OBJ.test(t.target_id || '') && t.target_id !== subject) body.append(K.link('OPEN ' + t.target_id, () => Shell.dossier(t.target_id)));
      if (/^2-\d{1,9}$/.test(t.target_id || '')) body.append(K.link('SHOW ON MAP', () => Shell.map(t.target_id)));
      if (sharedRow) body.append(K.link('CLUSTER MESSAGES', () => Shell.talk()));
      if (active(t) && !t.result_exists && t.run_id) {
        body.append(K.link('CANCEL', () => Shell.ticket({
          title: 'Cancel proof', verb: 'CANCEL PROOF', tone: 'destructive',
          rows: [['task', taskName(t)], ['stage', K.up(t.status)], ['tried', K.num(t.iterations) + ' HASHES']],
          sign: async () => { await S.stopProof(t.task_id, t.run_id); return { message: 'Proof cancelled' }; },
        }).then(ok => { if (ok && ctx.alive()) Shell.go(back); }), 'destructive'));
      }
      return [
        head('QUEUE', back, (t.task_type || 'PROOF') + ' ' + t.task_id, stage(t.status), K.sp(), sharedRow ? messages() : null),
        K.grid(4, K.stat('FOR', sharedRow && sharedRow.for ? K.up(sharedRow.for.name || sharedRow.for.player) : 'OWN'), K.stat('NEEDS', count(t.current_difficulty), Number(t.current_difficulty) === 1 ? 'LEADING ZERO' : 'LEADING ZEROS'),
          K.stat('TRIED', K.num(t.iterations), 'HASHES'), K.stat('RATE', fin(t.hashrate_per_ms) && t.hashrate_per_ms > 0 ? (t.hashrate_per_ms / 1000).toFixed(1) : '—', 'MH/S', 'primary')),
        K.grid('minmax(0, 1fr) 210px', K.stack(diff, prog), acts),
      ];
    }, 'READING PROOF', 5000);
  }

  function finished(ctx) {
    live(ctx, readQueue, ({ data, shared, cluster }) => {
      const done = data.tasks.filter(t => t.status === 'completed'), bus = (cluster && cluster.bus) || null, total = solved24(data);
      /* Four figures, each under its own name (in a row the names were cut at 1280: "SOLVED HERE · 24 H"). */
      const refusedN = bus ? (Number(bus.refused_ceiling) || 0) + (Number(bus.refused_other) || 0) : null;
      const flow = K.grid(4, K.stat('SOLVED HERE', total == null ? '—' : count(total), '24 HOURS'), K.stat('HELD', count(data.counts.completed)),
        K.stat('SENT FOR YOU', bus ? count(bus.accepted_total) : '—', 'THIS SESSION', 'primary'), K.stat('REFUSED', refusedN == null ? '—' : count(refusedN), null, refusedN ? 'destructive' : null));
      const out = [head('QUEUE', hash('queue'), 'FINISHED'), flow];
      out.push(K.sec('SOLVED · HELD HERE', done.length
        ? K.table([['TASK', 34], ['FOR', 26], ['SOLVED AT', 20], ['RESULT', 20]], done.map(t => [taskName(t), taskFor(t, shared), zeros(t.result_difficulty), K.B('SOLVED', 'solid')]),
          { doors: (r, i) => (shared.has(done[i].task_id) ? messages() : null), onRow: i => Shell.go(hash('queue', 'task', done[i].task_id)) })
        : K.empty('NO SOLVED PROOFS HELD')));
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
      return out;
    }, 'READING PROOFS', 15000);
  }

  /* The solve record, newest first: [{id, ts_ms, object_id, task_type, engine, difficulty, difficulty_target,
     duration_ms, iterations, struct_type, planet_id, owner_id}] (telemetry.rs pow_recent). An older backend sends none. */
  const solvedRows = data => (Array.isArray(data && data.pow_recent) ? data.pow_recent.filter(r => r && r.id != null && OBJ.test(r.object_id || '')) : []);
  /* What a solve was for: the work, then the planet by its name or the struct by its type; the id stays on the title. */
  function solvedName(r) {
    const planet = /^2-\d{1,9}$/.test(r.object_id), what = planet ? K.placeText(r.object_id) : r.struct_type ? K.structName(r.struct_type) : r.object_id;
    const l = K.L(K.up((r.task_type || 'PROOF') + ' · ' + what)); l.classList.add('sx-whole'); l.title = K.up(r.task_type || 'proof') + ' ' + r.object_id;
    return l;
  }
  const solvedTable = (rows, names) => K.table([['WHEN', 16], ['SOLVED', 38], ['FOR', 22], ['ZEROS', 10], ['TOOK', 14]],
    rows.map(r => [K.L(K.ago(r.ts_ms) + ' AGO', 'hint'), solvedName(r), PLAYER.test(r.owner_id || '') ? person(r.owner_id, names && names.get(r.owner_id)) : K.L('—', 'hint'), count(r.difficulty), dur(r.duration_ms)]),
    { onRow: i => Shell.go(hash('queue', 'solved', String(rows[i].id))), label: 'Solved proofs, newest first' });
  /* One solved proof, from the record. */
  function solved(ctx, id) {
    const back = hash('queue', 'finished');
    ctx.load(readQueue, ({ data, cluster }) => {
      const r = solvedRows(data).find(x => String(x.id) === String(id));
      if (!r) return [head('FINISHED', back, 'SOLVED PROOF'), K.empty('NOT IN THE RECORD NOW')];
      const names = namesIn(cluster), rate = fin(r.iterations) && fin(r.duration_ms) && Number(r.duration_ms) >= MEASURABLE_MS ? (Number(r.iterations) / Number(r.duration_ms) / 1000).toFixed(1) + ' MH/S' : '—';
      const acts = K.sec('DO', K.link('OPEN ' + (/^2-\d{1,9}$/.test(r.object_id) ? K.up(K.placeText(r.object_id)) : r.object_id), () => Shell.dossier(r.object_id)),
        /^2-\d{1,9}$/.test(r.planet_id || '') ? K.link('SHOW ON MAP', () => Shell.map(r.planet_id)) : null, PLAYER.test(r.owner_id || '') ? K.link('OWNER', () => Shell.dossier(r.owner_id)) : null);
      return [head('FINISHED', back, (r.task_type || 'PROOF') + ' ' + r.object_id, K.B('SOLVED', 'solid')),
        K.grid(4, K.stat('SOLVED', K.ago(r.ts_ms), 'AGO'), K.stat('AT', count(r.difficulty), Number(r.difficulty) === 1 ? 'LEADING ZERO' : 'LEADING ZEROS'), K.stat('TOOK', dur(r.duration_ms), null, 'primary'), K.stat('ON', K.up(r.engine || '—'))),
        K.grid('minmax(0, 1fr) 210px', K.sec('PROOF', K.kv('WORK', K.up(r.task_type || '—')), K.kv('OBJECT', object(r.object_id)), r.struct_type ? K.kv('STRUCT', K.structName(r.struct_type)) : null,
          /^2-\d{1,9}$/.test(r.planet_id || '') ? K.kv('PLANET', K.place(r.planet_id, null, { link: () => Shell.dossier(r.planet_id), says: 'Dossier of ', room: true })) : null,
          K.kv('FOR', PLAYER.test(r.owner_id || '') ? person(r.owner_id, names.get(r.owner_id)) : '—'), K.kv('RANGE', fin(r.difficulty_target) ? count(r.difficulty_target) + ' BLOCKS' : '—'),
          K.kv('TRIED', fin(r.iterations) ? K.num(r.iterations) + ' HASHES' : '—'), K.kv('RATE', rate)), acts)];
    }, 'READING THE RECORD');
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

  /* Who may send proofs for whom. */
  function grants(ctx) {
    ctx.load(async () => {
      const [l, c] = await Promise.all([S.cluster(), S.clusterCrews()]);
      if (!l || !l.player_id || !c || !Array.isArray(c.crews)) throw new Error('Permissions were not returned.');
      return { data: l, crews: c.crews };
    }, ({ data, crews }) => {
      const me = data.player_id, sentBy = new Map((data.pherals || []).map(p => [p.player, p])), linkOf = new Map((data.links || []).filter(l => l.kind === 'player').map(l => [l.subject, l])), known = namesIn(data);
      /* A player by name (T1: "1-271 TO 1-271"): the one a read carries, else the one this install knows them by. */
      const nameOf = (id, ...said) => said.find(n => n && n !== id) || known.get(id) || null, sayWho = id => { const n = nameOf(id); return n ? K.up(Shell.named(n, id)) + ' ' + id : id; };
      const act = (kind, target, title, verb, rows, tone, extra) => signed(ctx, {
        title, verb, tone, rows,
        sign: async () => { await S.clusterContribute({ operator: me, kind, target, ...(extra || {}) }); return { message: title + ' sent' }; },
      });
      const mine = new Map();
      for (const crew of crews) for (const p of crew.granted || []) if (!mine.has(p)) mine.set(p, 'GRANTED');
      for (const l of linkOf.values()) if (l.they_can_help_me && l.they_can_help_me !== 'denied' && !mine.has(l.subject)) mine.set(l.subject, AUTH[l.they_can_help_me] || K.up(l.they_can_help_me));
      const rows = [...mine].map(([p, how]) => {
        const s = sentBy.get(p), l = linkOf.get(p);
        return [person(p, nameOf(p, s && s.name, l && l.name)), how, s ? count(s.sent) : '—', s ? count(s.spent) : '—',
          K.name(K.link('REVOKE', () => act('revoke', p, 'Revoke', 'REVOKE', [['player', sayWho(p)], ['may send your proofs', 'NO', 'destructive']], 'destructive'), 'destructive'), 'Revoke ' + sayWho(p))];
      });
      for (const crew of crews) {
        if (crew.guild_rank_open == null || !crew.guild_id) continue;
        rows.push([guildObj(crew.guild_id), 'RANK ' + crew.guild_rank_open + ' AND UP', '—', '—',
          K.link('CLOSE', () => act('guild_close', crew.guild_id, 'Close to guild', 'CLOSE', [['guild', guildSaid(crew.guild_id, true)], ['may send your proofs', 'NO', 'destructive']], 'destructive'), 'destructive')]);
      }
      const note = K.col();
      const field = entry('Player id', '1-…', '');
      const grant = K.btn('GRANT', 'secondary', () => {
        const id = field.field.value.trim();
        if (!PLAYER.test(id) || id === me) return void note.replaceChildren(K.alert('ENTER ANOTHER PLAYER ID · 1-…', 'warning'));
        note.replaceChildren();
        act('grant', id, 'Grant', 'GRANT', [['player', sayWho(id)], ['may send your proofs', 'YES', 'primary']]);
      });
      const t1 = K.sec('MAY SEND PROOFS FOR YOU', rows.length ? K.table([['WHO', 30], ['HOW', 22], ['SENT', 14], ['USED', 14], ['DO', 20]], rows, { label: 'Who may send proofs for you' }) : K.empty('NOBODY YET'));
      const give = K.sec('GRANT', K.tight(K.L('TO A PLAYER', 'hint'), field, grant), note);
      if (data.guild_id) {
        let every = true, rank = 1;
        const open = K.btn('OPEN', 'secondary', () => act('guild_open', data.guild_id, 'Open to guild', 'OPEN',
          [['guild', guildSaid(data.guild_id, true)], ['ranks', every ? 'EVERY RANK' : 'RANK ' + rank + ' AND UP'], ['may send your proofs', 'YES', 'primary']], 'primary', { rank: every ? null : rank }));
        give.lastChild.append(K.tight(guildMark(K.L('TO GUILD ' + data.guild_id, 'hint'), data.guild_id, 'TO GUILD '), K.chk('EVERY RANK', true, v => { every = v; }), K.step(1, 'Rank', v => { rank = v; }, 1, 99), K.sp(), open));
      }
      const theirs = (data.links || []).filter(l => l.kind === 'player' && l.i_can_help_them && l.i_can_help_them !== 'denied');
      const t2 = K.sec('YOU MAY SEND FOR', theirs.length
        ? K.table([['WHO', 40], ['HOW', 30], ['CONTRIBUTION', 30]], theirs.map(l => [person(l.subject, nameOf(l.subject, l.name)), AUTH[l.i_can_help_them] || K.up(l.i_can_help_them), K.name(K.link('OPEN', hash('cluster', 'links', l.crew_id)), 'Open the contribution to ' + sayWho(l.subject))]), peopleRows(theirs, l => l.subject, l => nameOf(l.subject, l.name)))
        : K.empty('NOBODY YET'));
      const bus = data.bus || {};
      const right = K.stack(K.sec('THIS HOUR', K.kv('SIGNED', count(bus.signed_this_hour) + ' OF ' + count(bus.ceiling))),
        K.sec('THIS SESSION', K.kv('SENT FOR YOU', count(bus.accepted_total), 'primary'), K.kv('REFUSED AT LIMIT', count(bus.refused_ceiling), bus.refused_ceiling ? 'warning' : null),
          K.kv('REFUSED', count(bus.refused_other), bus.refused_other ? 'destructive' : null), K.kv('LAST', bus.last_frame_ms ? K.ago(bus.last_frame_ms) : '—'), K.kv('YOU SENT', count(data.reported))));
      return [head('CLUSTER', hash('cluster'), 'WHO SENDS FOR WHOM'), K.grid('minmax(0, 1fr) 200px', K.stack(t1, t2), right), give];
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
        ? K.table([['OWNER', 22], ['OBJECT', 22], ['TASK', 16], ['STARTED AT', 20], ['RANGE', 20]], p.mine.map(t => [person(t.owner_player, names.get(t.owner_player)), object(t.object_id), K.up(t.task || '—'), count(t.block_start), count(t.difficulty_target)]))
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
      return { data: l, crews: c.crews, crew, ledger };
    }, ({ data, crews, crew, ledger }) => {
      const me = data.player_id, out = [head('CLUSTER', hash('cluster'), 'BOUNTY')], known = namesIn(data);
      if (crews.length > 1) out.push(K.row(...crews.map(x => K.link(K.up(x.name || x.scope || 'CONTRIBUTION'), hash('cluster', 'bounty', x.room_id), crew && x.room_id === crew.room_id ? 'primary' : 'hint'))));
      let left;
      if (!crew) left = K.sec('TERMS', K.empty('NO CONTRIBUTION TO SET A BOUNTY ON'), K.tight(K.link('CONTRIBUTIONS', hash('cluster', 'links'))));
      else {
        const before = { ...crew.pay }, fields = new Map(), note = K.col();
        let auto = before.enabled === true;
        left = K.sec('TERMS · ' + denomName(before.denom));
        for (const [key, label] of TERMS) {
          const f = entry(label, '0', before[key]);
          f.field.inputMode = 'decimal';
          fields.set(key, f.field);
          left.lastChild.append(K.tight(K.L(label, 'hint'), f));
        }
        left.lastChild.append(K.chk('SEND AUTOMATICALLY', auto, v => { auto = v; }), K.kv('THIS ROUND', amt(ledger.spent_this_epoch, before.denom)), note,
          K.tight(K.sp(), K.btn('SAVE TERMS', 'secondary', () => {
            const after = { ...before, enabled: auto }, rows = [['contribution', crew.name || crew.scope || '—']];
            for (const [key, label] of TERMS) {
              const raw = fields.get(key).value.trim(), v = Number(raw);
              if (raw === '' || !Number.isFinite(v) || v < 0 || (key === 'epoch_secs' && (!Number.isInteger(v) || v < 1))) return void note.replaceChildren(K.alert(label + ' · ENTER A NUMBER', 'warning'));
              after[key] = v;
              if (v !== before[key]) rows.push([label, before[key] + ' → ' + v, 'primary']);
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
          title: 'Settle bounty', verb: 'SEND', rows: plan.slice(0, 8).map(p => [known.get(p.helper_player) ? K.up(known.get(p.helper_player)) + ' ' + p.helper_player : p.helper_player, amt(p.amount_base, p.denom), p.capped ? 'warning' : 'primary']).concat(plan.length > 8 ? [['and', (plan.length - 8) + ' MORE']] : []),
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
      const now = K.sec('NOW', K.grid(2, K.kv('RATE', rate > 0 ? mhs(rate / 1000) : '—', 'primary'), K.kv('NEXT PROOF ON', K.up(cfg.effective_engine || '—')),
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
