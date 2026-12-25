/* Structs Desktop — what Guild keeps in its first drawing until it is redesigned: the war plan, posting and answering a
 * rally, what the Cluster works on first, comparing guilds and their raid targets, a guild's settings, and founding.
 *
 * window.GuildKept.desk(ctx, R) and .diplomacy(ctx, R) draw them; rooms/guild.js opens them.
 */
(function () {
  'use strict';
  const K = window.Kit, Shell = window.Shell, S = window.ConsoleServices;
  const {
    answerRally, ANSWERS, ASKS, attacked, chip, chosenAsks, confirm, coveredBy, door, EV, fill, fleetOf, FLT, found, founderCmd, GID,
    gname, guildLine, guildLink, guildRoom, guildWords, head, heldFounders, icon, input, kvw, label, learn, meOf, mine, mismatched,
    nameFor, nameNode, names, over, owners, PID, place, PLN, put, raiderName, rallyCalls, readGuild, scope, settings, settle,
    span, stanceBadge, state, stretch, tagged, TASK, WAR_SCOPE, warRows, warScope, who, words,
  } = window.GuildActs;
  const grams_ = v => (v == null || !Number.isFinite(Number(v)) ? '—' : window.StructsUnits.fmtScale(Number(v), 'ore'));

  /* ═══ COMMAND ══════════════════════════════════════════════════════════ */
  function command(ctx, R) {
    const v = R.rest[0];
    if (v === 'found') return found(ctx, R);
    if (v === 'settings') return settings(ctx, R);
    if (v === 'unknown') { ctx.host.append(K.empty('NO SUCH SCREEN'), K.link('GUILD', '#guild')); return; }
    const event = v === 'rally' || v === 'plan' ? R.rest[1] : null;
    ctx.load(async () => {
      let g;
      try { g = await readGuild(R.gid); } catch (e) { if (!R.gid && /not in a guild/i.test(words(e))) return { none: true }; throw e; }
      /* A guild a founder of yours owns is run from here: the same page as the guild you serve in (C, round 5), which
         no rally or war plan reaches. */
      /* Z2: one rally of a founder's guild opens its own page, answered and claimed as that founder (mcp_guild_command
         reads the guild as the account; its session_key is the Comms session it speaks through). */
      if (g.founder && v === 'rally' && EV.test(event || '')) {
        const [cmd, roster] = await Promise.all([S.guildCommand(g.guild_id, event), settle(S.guildMembers(g.guild_id))]);
        if (!founderCmd(g, cmd)) throw Error('Guild command could not be verified.');
        const d = { g, cmd, roster: roster.v && roster.v.guild_id === g.guild_id && Array.isArray(roster.v.members) ? roster.v : null, rosterError: roster.e || null, nm: names(roster.v) };
        owners(d.roster);
        return d;
      }
      if (g.founder) return { runs: true, g };
      /* A guild you do not serve in has ONE page, opened in place under Diplomacy. */
      if (!(g.me && g.me.member === true)) return { visitor: true, g };
      if (!v) return { home: true, g };
      const [cmd, roster] = await Promise.all([S.guildCommand(g.guild_id, v === 'rally' && EV.test(event || '') ? event : undefined), settle(S.guildMembers(g.guild_id))]);
      if (!cmd || cmd.guild !== g.guild_id || !cmd.me || cmd.me.player !== meOf(g) || !Array.isArray(cmd.rallies) || !Array.isArray(cmd.plans)) throw Error('Guild command could not be verified.');
      const d = { g, cmd, roster: roster.v && roster.v.guild_id === g.guild_id && Array.isArray(roster.v.members) ? roster.v : null, rosterError: roster.e || null, nm: names(roster.v) };
      owners(d.roster);
      if (v === 'plan' && event !== 'publish') {
        d.plan = EV.test(event || '') ? cmd.plans.find(p => p.event_id === event) : cmd.plans.reduce((a, p) => (!a || p.version > a.version ? p : a), null);
        d.reader = R.rest[2] === 'reader' && PID.test(R.rest[3] || '') ? R.rest[3] : null;
        if (d.plan && (!d.reader || d.reader === meOf(g))) d.preview = await settle(S.guildPlanPreview(d.plan.version));
        /* With no plan published the page holds what a plan would answer: the war as it stands. */
        if (!d.plan) d.war = await settle(S.guildDiplomacy(undefined, '14d'));
      }
      return d;
    }, d => {
      if (d.none) return K.stack(K.empty('NO GUILD'), K.row(K.link('YOUR INVITATIONS', '#guild/inbox'), K.link('FOUND A GUILD', '#guild/command/found')));
      /* What has no page of its own here is another room's: a guild you run, your guild, any other guild's page. */
      if (d.runs || d.home || d.visitor) { const to = d.home ? '#guild/rivalry' : d.runs ? '#guild/run/' + d.g.guild_id : '#guild/rivalry/@' + d.g.guild_id; try { history.replaceState(history.state, '', to); } catch (e) { /* the address moves on */ } setTimeout(() => Shell.go(to), 0); return K.loading('READING'); }
      if (v === 'rally') return EV.test(event || '') ? rallyOpened(ctx, R, d, event) : rallyPost(ctx, R, d);
      if (v === 'plan') return event === 'publish' ? planPublish(ctx, R, d) : planOpened(ctx, R, d);
      if (v === 'priority') return priority(ctx, R, d);
      return K.stack(K.empty('NO SUCH SCREEN'), K.link('GUILD', '#guild'));
    }, 'READING GUILD');
  }

  /* The war on Command (W5): where the guild stands, what the record cost each side, the last blow and who it was
     against, and the guilds fought as a front line: rivals first, then by ore that changed hands. The box runs the
     width of the room's main column, so its tiles and its four columns hold at 1280 and beside the Messages dock. */
  const WAR_ROWS = 12;

  function warStory(d) {
    if (!d.war || d.war.e) return K.sec('WAR · ' + WAR_SCOPE, K.failed(d.war ? d.war.e : 'Diplomacy unavailable.'));
    const scopeWords = warScope(d.war.v);
    const w = warRows(d.war.v), lists = w.lists, n = k => ((lists.counts || {})[k] == null ? null : Number(lists.counts[k]));
    const rivals = n('rival_guilds') != null ? n('rival_guilds') : (lists.rival_guilds || []).length, allies = (lists.allied || []).filter(a => a.kind !== 'partner').length, partners = (lists.allied || []).filter(a => a.kind === 'partner').length;
    const loose = w.fought.filter(mismatched).length;
    const stances = K.tight(K.B('RIVALS ' + rivals, rivals ? 'destructive' : 'default'), K.B('ALLIES ' + allies, allies ? 'solid' : 'default'), K.B('PARTNERS ' + partners), loose ? K.B('UNDECLARED ' + loose, 'warning') : null, K.sp(), K.link('DIPLOMACY', '#guild/diplomacy'));
    stances.style.flexWrap = 'wrap'; stances.style.gap = 'var(--spacing-xs)';
    const box = (...kids) => { const s = K.sec('WAR · ' + scopeWords, ...kids); s.classList.add('gd-war'); s.dataset.scope = scopeWords; return s; };
    if (!w.fought.length) return box(stances, state('NO RAIDS EITHER WAY'));
    let blow = null;
    for (const x of w.rows) for (const m of x.marks) if (m && m.t_ms && (!blow || m.t_ms > blow.t_ms)) blow = Object.assign({ guild: x.id }, m);
    const took = w.sum(t => t.ore_taken_g), lostOre = w.sum(t => t.ore_lost_g);
    const tiles = K.grid(4, K.stat('OUR RAIDS', K.num(w.sum(t => t.raids_by && t.raids_by.total))), K.stat('THEIR RAIDS', K.num(w.sum(t => t.raids_on && t.raids_on.total))),
      K.stat('ORE TAKEN', K.num(took), null, 'primary'), K.stat('ORE LOST', K.num(lostOre), null, lostOre > took ? 'destructive' : null));
    tiles.classList.add('gd-tiles');
    const order = w.fought.slice().sort((a, b) => (b.st === 'rival' ? 1 : 0) - (a.st === 'rival' ? 1 : 0) || (Number(b.t.ore_lost_g) || 0) + (Number(b.t.ore_taken_g) || 0) - (Number(a.t.ore_lost_g) || 0) - (Number(a.t.ore_taken_g) || 0)).slice(0, WAR_ROWS);
    /* A row's name opens that guild; its name is read whole (it wraps), so the four columns stay in the box. */
    const against = x => { const a = guildLink(x.id, '#guild/' + x.id, x.st === 'rival' ? 'destructive' : null), c = K.el('span', 'gd-against'); a.setAttribute('aria-label', 'Guild ' + guildWords(x.id)); c.append(a); if (gname(x.id)) c.append(K.L(x.id, 'hint')); return c; };
    const table = K.table([['AGAINST', 40], ['STANCE', 24], ['ORE LOST', 18], ['ORE TAKEN', 18]], order.map(x => [against(x), stanceBadge(x.st, x.t), grams_(x.t.ore_lost_g), grams_(x.t.ore_taken_g)]), { label: 'Guilds fought, ' + scopeWords });
    table.classList.add('gd-wartable');
    return box(stances, tiles,
      blow ? K.flow(K.L('LAST RAID', 'hint'), K.L(K.ago(blow.t_ms) + ' AGO'), K.L(blow.side === 'on' ? 'ON US BY' : 'BY US ON', 'hint'), guildLink(blow.guild, '#guild/' + blow.guild, blow.side === 'on' ? 'destructive' : null), K.sp(),
        PLN.test(blow.planet || '') ? K.link('AFTER ACTION', '#lab/history/raid/' + blow.planet) : null) : null,
      table, w.fought.length > order.length ? K.tight(K.link('ALL ' + w.fought.length + ' GUILDS FOUGHT', '#guild/diplomacy')) : null);
  }

  function rallyPost(ctx, R, d) {
    const cmd = d.cmd, rights = cmd.me.rights || {}, back = scope('command', R);
    const top = head('COMMAND', back, 'POST A RALLY');
    if (rights.rally !== true) return K.stack(top, K.alert(K.up((cmd.ladder_words && cmd.ladder_words.rally) || 'Rally permission is unavailable'), 'warning'));
    if (!cmd.rally_room_id) return K.stack(top, K.alert('GUILD ROOM NOT JOINED', 'warning'), K.tight(K.link('OPEN MESSAGES', () => Shell.talk())));
    if (d.rosterError) return K.stack(top, K.failed(d.rosterError, ctx.refresh));
    const raids = attacked(d).filter(m => !coveredBy(d, m));
    if (!raids.length) return K.stack(top, K.empty('NO RAID UNANSWERED'));
    const want = R.rest[1] === 'for' ? R.rest[2] : null;
    let member = raids.find(m => m.player_id === want) || raids[0], direct = false, note = '';
    const asks = { raid: false, contribute: false, watch: true }, calls = rallyCalls(asks);
    const facts = fill();
    function describe() {
      const raid = member.under_attack || {};
      put(facts, K.kv('PLANET', place(member.planet_id)), K.kv('RAIDED BY', K.link(K.up(raid.by_name || raid.by || '—'), () => raid.by && Shell.dossier(raid.by), 'destructive')), K.kv('THEIR HOME', PLN.test(raid.home || '') ? place(raid.home) : '—'));
      calls.home(raid.home);
    }
    describe();
    const c1 = K.sec('ABOUT', K.radios('gr-about', raids.slice(0, 8).map(m => [m.player_id, label(m.planet_id, m.name)]), member.player_id, id => { member = raids.find(m => m.player_id === id); describe(); }), facts);
    c1.classList.add('sx-flush');
    const c2 = K.sec('CALL FOR', ...calls.boxes);
    c2.classList.add('sx-flush');
    const hears = K.sec('WHO HEARS', K.radios('gr-hears', [['room', 'GUILD ROOM'], ['direct', 'ROOM AND MEMBER']], 'room', id => { direct = id === 'direct'; }));
    hears.classList.add('sx-flush');
    const au = cmd.audience || {};
    const reach = K.sec('REACH', K.kv('MEMBERS', au.members == null ? '—' : K.num(au.members)), K.kv('IN NEEDS YOU', au.needs_you == null ? '—' : K.num(au.needs_you), 'primary'), K.kv('ROOM ONLY', au.room_only == null ? '—' : K.num(au.room_only)));
    const field = input('Note', 'NOTE', '', v => { note = v; }); field.style.flex = '1'; field.field.maxLength = 280;
    const slot = K.col();
    const post = K.btn('POST RALLY', 'primary', () => {
      const raid = member.under_attack || {}, chosen = chosenAsks(asks);
      if (!chosen.length) { put(slot, K.alert('CHOOSE WHAT THE RALLY CALLS FOR', 'warning')); return; }
      put(slot);
      const plan = { guildId: d.g.guild_id, operator: cmd.me.player, member: member.player_id, planet: member.planet_id, attacker: raid.by, fleet: raid.fleet, home: raid.home, observedRaid: raid, asks: chosen, note: note.trim(), direct };
      confirm(ctx, {
        title: 'Post rally', verb: 'POST RALLY',
        rows: [['PLANET', K.placeText(plan.planet, null, true)], ['MEMBER', label(member.player_id, member.name)], ['RAIDED BY', plan.attacker ? label(plan.attacker, raid.by_name) : '—', 'destructive'], ['CALLS FOR', chosen.map(k => K.up(k)).join(' · ')], ['HEARD BY', direct ? 'ROOM AND MEMBER' : 'GUILD ROOM'], ['AS', plan.operator]],
        note: plan.note || null,
        sign: async () => {
          const r = await S.postRally(plan);
          if (!r || !Array.isArray(r.posted) || !r.posted.length) throw Error('Posting acknowledgement incomplete.');
          return { message: r.unconfirmed_direct ? 'POSTED · MEMBER COPY UNCONFIRMED' : 'RALLY POSTED' };
        },
      }).then(ok => { if (ok) Shell.go(back); });
    });
    return K.stack(top, K.grid(3, c1, c2, K.stack(hears, reach)), slot, K.row(field, K.btn('CANCEL', 'secondary', back), post));
  }

  function rallyOpened(ctx, R, d, event) {
    const cmd = d.cmd, back = scope('command', R), rally = cmd.rallies.find(r => r.event_id === event);
    let record = cmd.rally_outcome && cmd.rally_outcome.event_id === event ? cmd.rally_outcome : null;
    if (!record) for (const l of cmd.log || []) if (l && l.kind === 'payoff' && l.payoff && l.payoff.event_id === event) { record = l.payoff; break; }
    if (!rally && !record) return K.stack(head('COMMAND', back, 'RALLY'), K.empty('RALLY NOT FOUND'));
    const f = (rally && rally.rally) || {}, raid = f.raid || record || {}, planet = raid.planet, closed = !rally || rally.closed;
    const top = head('COMMAND', back, 'RALLY · ' + (planet ? K.up(K.placeText(planet, null, true)) : '—'), K.B(closed ? 'CLOSED' : 'OPEN', closed ? 'default' : 'destructive'), K.sp(), door('Rally messages', rally && rally.tally && rally.tally.total ? String(rally.tally.total) : '', guildRoom(d)));
    const about = K.sec('RAID',
      kvw('PLANET', place(planet)), kvw('MEMBER', who(raid.member, d.nm.get(raid.member))), kvw('RAIDED BY', who(raid.attacker, raiderName(d, raid.attacker), 'destructive')),
      kvw('FLEET', FLT.test(raid.fleet || '') ? (raiderName(d, raid.attacker) ? fleetOf({ name: raiderName(d, raid.attacker), player_id: raid.attacker, fleet_id: raid.fleet }) : place(raid.fleet)) : '—'), kvw('THEIR HOME', PLN.test(f.home || '') ? place(f.home) : '—'),
      rally ? [kvw('POSTED BY', K.up(rally.poster_name || rally.poster || '—')), K.kv('POSTED', K.ago(rally.at_ms) + ' AGO'),
        (f.asks || []).length ? (() => { const r = K.tight(...f.asks.map(a => K.B(ASKS[a] || K.up(a)))); r.style.flexWrap = 'wrap'; r.style.gap = 'var(--spacing-xs)'; return r; })() : null, f.note ? K.T(f.note) : null] : null);
    const keys = (rally && rally.tally && rally.tally.keys) || (record && record.answers ? Object.entries(record.answers).filter(e => e[1] > 0).map(([k, n]) => ({ key: ':' + k + ':', count: n })) : []);
    const answers = K.sec('ANSWERS' + (rally && rally.tally ? ' · ' + rally.tally.total : record && record.answered != null ? ' · ' + record.answered : ''),
      keys.length ? K.table([['ANSWER', 40], ['N', 12], ['WHO', 48]], keys.map(k => [ANSWERS[k.key] || K.up(k.key), String(k.count), K.whole(K.up((k.names || []).join(', ')) || '—')]), { label: 'Answers to the rally' }) : K.empty('NO ANSWERS YET'));
    const right = K.stack();
    if (rally && !closed) {
      const act = (key) => { const on = mine(rally, key); return stretch(K.btn((on ? 'REMOVE ' : '') + ANSWERS[key], on ? 'secondary' : key === ':cant:' ? 'secondary' : 'primary', () => answerRally(ctx, d, rally, { action: 'answer', answer: key, on: !on }))); };
      right.append(K.sec('YOUR ANSWER', act(':contributing:'), act(':cant:'), PLN.test(planet || '') ? K.tight(K.link('WATCH THE RAID', () => Shell.map(planet))) : null));
      if ((f.asks || []).includes('raid') && f.home) {
        const me = cmd.me.player, held = rally.claim && rally.claim.player === me;
        right.append(tagged(K.sec('TARGET · ' + K.up(K.placeText(f.home, null, true)),
          K.kv('TAKEN BY', rally.claim ? K.up(rally.claim.name || rally.claim.player) : 'NO ONE', rally.claim ? 'primary' : 'warning'),
          held ? stretch(K.btn('RELEASE', 'secondary', () => answerRally(ctx, d, rally, { action: 'claim', release: true })))
            : rally.claim ? null : stretch(K.btn('CLAIM TARGET', 'primary', () => answerRally(ctx, d, rally, { action: 'claim', release: false }))),
          held ? K.tight(K.link('OPEN THE TARGET', () => Shell.map(f.home))) : null)));
      }
    }
    if (record) {
      const o = record.outcome || {};
      right.append(K.sec('OUTCOME', K.kv('RESULT', o.word ? K.up(o.word) : 'NOT READ', o.word === 'repelled' ? 'primary' : o.word === 'landed' ? 'destructive' : null),
        K.kv('ORE KEPT', o.kept_ore == null ? '—' : K.num(o.kept_ore)), K.kv('TAKEN BY', o.taker ? K.up(o.taker) : '—'), K.kv('ANSWERED', record.answered == null ? '—' : String(record.answered))));
    }
    const out = K.stack(top, K.grid('minmax(0, 1fr) minmax(0, 1fr) 200px', about, answers, right));
    if (record && PLN.test(record.planet || '') && record.from_ms > 0 && record.to_ms >= record.from_ms) {
      const acts = fill(K.loading('READING THE RAID'));
      out.append(K.sec('WHAT HAPPENED', acts));
      S.rallyActivity(record.planet, record.from_ms, record.to_ms).then(a => {
        if (!ctx.alive()) return;
        const rows = (a && a.rows) || [];
        put(acts, rows.length ? K.table([['WHEN', 16], ['WHO', 18], ['WHAT', 66]], rows.slice(0, 8).map(r => [r.time || '—', r.actor ? who(r.actor, d.nm.get(r.actor) || raiderName(d, r.actor)) : '—', K.whole(K.up(K.places.words(r.detail || r.category || '')))]), { label: 'What happened in the raid' }) : K.empty('NOTHING RECORDED'));
      }, e => { if (ctx.alive()) put(acts, K.failed(e)); });
    }
    return out;
  }

  const APPLIES = { change: ['CHANGES YOURS', 'warning'], already: ['ALREADY YOURS', 'solid'], not_yours: ['NOT YOURS', 'default'] };
  function planOpened(ctx, R, d) {
    const cmd = d.cmd, back = scope('command', R), plan = d.plan, rights = cmd.me.rights || {};
    const publish = rights.publish ? K.link('PUBLISH A PLAN', scope('command', R, 'plan', 'publish')) : null;
    if (!plan) {
      const ladder = cmd.ladder, none = !cmd.plans.length;
      const box = K.sec('WAR PLAN', state(none ? 'NOT PUBLISHED' : 'PLAN NOT FOUND', 'default', publish),
        ladder && Number.isInteger(ladder.publish) ? K.kv('PUBLISHES', span(ladder.publish)) : null,
        K.kv('YOU', rights.publish ? 'MAY PUBLISH' : 'MAY NOT PUBLISH', rights.publish ? 'primary' : null),
        K.tight(K.link('YOUR ORDERS', '#armada/orders'), K.sp(), K.link('RANKS', scope('members', R, 'ranks'))));
      box.dataset.empty = 'plan';
      const story = K.col(d.war ? warStory(d) : null); story.classList.add('gd-main');
      const g = K.grid('minmax(0, 1fr) 216px', story, box);
      g.classList.add('gd-two');
      return K.stack(head('COMMAND', back, 'WAR PLAN'), g);
    }
    const me = cmd.me.player, reach = plan.reach || {};
    const top = head('COMMAND', back, 'WAR PLAN', K.B('V' + plan.version, 'solid'), K.sp(), door('Plan messages', '', guildRoom(d)));
    const stats = K.grid(4, K.stat('SETTINGS', String((plan.lines || []).length)), K.stat('ADOPTED', reach.adopted == null ? '—' : String(reach.adopted), null, 'primary'),
      K.stat('DECLINED', reach.declined == null ? '—' : String(reach.declined)), K.stat('YOU', plan.my_response ? K.up(plan.my_response) : 'OPEN', null, plan.my_response ? 'primary' : 'warning'));
    const others = cmd.plans.filter(p => p.version !== plan.version && EV.test(p.event_id || '')).sort((a, b) => b.version - a.version);
    const info = K.sec('PLAN', K.kv('SET BY', K.up(plan.by_name || plan.by || '—')), K.kv('PUBLISHED', K.ago(plan.at_ms) + ' AGO'),
      others.slice(0, 4).map(p => K.tight(K.link('V' + p.version, scope('command', R, 'plan', p.event_id)), K.sp(), K.L(K.ago(p.at_ms) + ' AGO', 'hint'))), publish ? K.tight(publish) : null);
    if (d.reader && d.reader !== me) {
      return K.stack(top, stats, K.grid('minmax(0, 1fr) 210px', K.sec('SETTINGS', ...(plan.lines || []).map(l => K.bx(K.L(K.up(l.loop || 'ORDERS'), 'hint'), K.T(l.words || '—')))), K.stack(K.sec('READ AS', K.kv('PLAYER', who(d.reader)), K.kv('ORDERS BELONG TO', me)), info)));
    }
    if (d.preview.e) return K.stack(top, stats, K.failed(d.preview.e, ctx.refresh));
    const pv = d.preview.v;
    if (!pv || !pv.plan || pv.plan.version !== plan.version || pv.plan.event_id !== plan.event_id || !pv.adopt || !Array.isArray(pv.adopt.lines)) return K.stack(top, stats, K.failed('Published plan changed. Open it again.', ctx.refresh));
    const picked = new Set(pv.adopt.lines.filter(l => l.applies && l.applies.state === 'change').map(l => l.index));
    const adopt = stretch(K.btn('ADOPT', 'primary', () => {
      const lines = [...picked].sort((a, b) => a - b);
      confirm(ctx, {
        title: 'Adopt war plan', verb: 'ADOPT ' + lines.length,
        rows: [['PLAN', 'V' + plan.version], ['SET BY', K.up(pv.by_name || plan.by || '—')], ['SETTINGS', String(lines.length), 'primary'], ['AS', me]],
        note: pv.adopt.lines.filter(l => picked.has(l.index)).map(l => (l.applies && l.applies.words) || l.words).join(' · '),
        sign: async () => { const r = await S.guildPlanAdopt({ guildId: d.g.guild_id, operator: me, version: plan.version, preview: pv, lines }); return { message: r.changed + (r.changed === 1 ? ' SETTING CHANGED' : ' SETTINGS CHANGED') + (r.response_confirmed === true ? '' : ' · GUILD NOT TOLD') }; },
      });
    }));
    const paint = () => { adopt.textContent = 'ADOPT ' + picked.size; K.disable(adopt, !picked.size); };
    paint();
    const list = K.col(...pv.adopt.lines.map(l => {
      const state = (l.applies && l.applies.state) || 'not_yours', tag = APPLIES[state] || APPLIES.not_yours;
      const box = K.chk(K.up(l.loop || 'ORDERS'), picked.has(l.index), on => { if (on) picked.add(l.index); else picked.delete(l.index); paint(); });
      box.querySelector('input').disabled = state !== 'change';
      const b = K.bx(K.tight(box, K.sp(), K.B(tag[0], tag[1])), K.T(l.words || '—'), l.applies && l.applies.words ? K.T(l.applies.words, 'hint') : null);
      if (state !== 'change') b.classList.add('sx-quiet');
      return b;
    }));
    const answer = pv.review && pv.review.answer;
    const act = K.sec('YOUR ORDERS', K.kv('WOULD CHANGE', String(pv.adopt.changes), pv.adopt.changes ? 'warning' : null), K.kv('ALREADY YOURS', String((pv.adopt.applies || 0) - (pv.adopt.changes || 0))),
      K.kv('YOUR ANSWER', answer ? K.up(answer) : 'NONE', answer ? 'primary' : null), adopt,
      stretch(K.btn('DECLINE', 'destructive', () => confirm(ctx, {
        title: 'Decline war plan', verb: 'DECLINE', tone: 'destructive', rows: [['PLAN', 'V' + plan.version], ['YOUR ORDERS', 'UNCHANGED'], ['AS', me]],
        sign: async () => { const r = await S.guildPlanDecline({ guildId: d.g.guild_id, operator: me, version: plan.version, preview: pv }); return { message: 'DECLINED' + (r.response_confirmed === true ? '' : ' · GUILD NOT TOLD') }; },
      }))));
    return K.stack(top, stats, K.grid('minmax(0, 1fr) 210px', list, K.stack(act, info)));
  }

  function planPublish(ctx, R, d) {
    const cmd = d.cmd, back = scope('command', R, 'plan'), rights = cmd.me.rights || {}, top = head('WAR PLAN', back, 'PUBLISH A PLAN');
    if (!rights.publish) return K.stack(top, K.alert(K.up((cmd.ladder_words && cmd.ladder_words.publish) || 'Publishing is unavailable'), 'warning'));
    if (!cmd.rally_room_id || !cmd.rally_user_id) return K.stack(top, K.alert('GUILD ROOM NOT JOINED', 'warning'), K.tight(K.link('OPEN MESSAGES', () => Shell.talk())));
    const draft = Array.isArray(cmd.draft) ? cmd.draft : [];
    if (!draft.length) return K.stack(top, K.empty('NO ORDERS TO PUBLISH'), K.tight(K.link('YOUR ORDERS', '#armada/orders')));
    const picked = new Set(), slot = K.col();
    const go = K.btn('PUBLISH', 'primary', () => {
      const chosen = [...picked].sort((a, b) => a - b).map(i => draft[i]);
      confirm(ctx, {
        title: 'Publish war plan', verb: 'PUBLISH', rows: [['GUILD', guildLine(d.g.guild_id)], ['SETTINGS', String(chosen.length), 'primary'], ['AS', cmd.me.player]],
        note: chosen.map(c => c.words).join(' · '),
        sign: async () => { const r = await S.guildPlanPublish({ guildId: d.g.guild_id, operator: cmd.me.player, original: cmd, lines: chosen.map(c => c.line) }); return { message: 'PLAN V' + r.version + ' PUBLISHED' }; },
      }).then(ok => { if (ok) Shell.go(scope('command', R, 'plan')); });
    });
    const paint = () => { go.textContent = 'PUBLISH ' + picked.size; K.disable(go, !picked.size); };
    paint();
    const list = K.grid(2, ...draft.map((item, i) => {
      const box = K.chk(K.up(item.loop || 'ORDERS'), false, on => {
        if (on && picked.size >= 16) { box.querySelector('input').checked = false; put(slot, K.alert('A PLAN HOLDS 16 SETTINGS', 'warning')); return; }
        put(slot); if (on) picked.add(i); else picked.delete(i); paint();
      });
      return K.bx(K.tight(box, K.sp(), item.new ? K.B('NEW', 'warning') : K.B('IN THE LAST PLAN')), K.T(item.words || '—'));
    }));
    return K.stack(top, cmd.standings ? K.L(K.up(cmd.standings), 'hint') : null, list, slot, K.row(K.L('AS ' + cmd.me.player, 'hint'), K.sp(), K.btn('CANCEL', 'secondary', back), go));
  }

  function priority(ctx, R, d) {
    const cmd = d.cmd, back = scope('command', R), rights = cmd.me.rights || {}, me = cmd.me.player, top = head('COMMAND', back, 'CLUSTER PRIORITY');
    const items = (cmd.priority && cmd.priority.items) || [], asked = (cmd.priority && cmd.priority.asked) || [];
    const nameOf = id => K.up(d.nm.get(id) || id);
    const update = (change, o) => confirm(ctx, Object.assign({
      sign: async () => { await S.guildPriorityUpdate(Object.assign({ guildId: d.g.guild_id, operator: me, before: cmd.priority || null }, change)); return { message: 'PRIORITY PUBLISHED' }; },
    }, o));
    let order = items.map((_, i) => i);
    const list = K.col(); list.style.gap = 'var(--spacing-sm)';
    const save = K.btn('SAVE', 'primary', () => update({ action: 'reorder', positions: order.slice() }, {
      title: 'Cluster priority', verb: 'SAVE', rows: order.map((o, i) => [String(i + 1), (TASK[items[o].task] || K.up(items[o].task)) + ' · ' + nameOf(items[o].player), o !== i ? 'primary' : null]).concat([['AS', me]]) }));
    const revert = K.btn('REVERT', 'secondary', () => { order = items.map((_, i) => i); draw(); });
    function draw() {
      const moved = order.some((o, i) => o !== i);
      K.disable(save, !moved); K.disable(revert, !moved);
      put(list, ...order.map((o, rank) => {
        const it = items[o], what = (TASK[it.task] || K.up(it.task)) + ' · ' + nameOf(it.player);
        const move = (dir, name) => { const a = icon(name, 'Move ' + what + (dir < 0 ? ' up' : ' down'), () => { const t = rank + dir; [order[rank], order[t]] = [order[t], order[rank]]; draw(); }); if (rank + dir < 0 || rank + dir >= order.length) { a.setAttribute('aria-disabled', 'true'); a.style.opacity = '0.3'; } return a; };
        return K.bxrow(K.B(String(rank + 1)), K.L(what), it.object ? K.L(it.object, 'hint') : null, K.sp(),
          K.L(it.until_ms ? (it.until_ms <= Date.now() ? 'ENDED' : 'ENDS ' + new Date(it.until_ms).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false })) : 'UNTIL REMOVED', 'hint'),
          rights.direct ? [move(-1, 'caret-up'), move(1, 'caret-down'), icon('close', 'Remove ' + what, () => update({ action: 'remove', index: o, item: it }, {
            title: 'Remove priority', verb: 'REMOVE', tone: 'destructive', rows: [['WORK', TASK[it.task] || K.up(it.task)], ['MEMBER', nameOf(it.player)], ['AS', me]] }))] : null);
      }));
      if (!items.length) list.append(K.empty('NO PRIORITY'));
    }
    draw();
    const left = K.sec('CLUSTER WORKS ON', list);
    const right = K.stack();
    if (rights.direct) {
      let task = 'refine', mins = 120, query = '', pick = null;
      const found = K.col(), slot = K.col(), members = (d.roster && d.roster.members) || [];
      const find = input('Find a member', 'FIND A MEMBER', '', v => { query = v.trim().toLowerCase(); match(); });
      function match() {
        const hits = !query ? [] : members.filter(m => (PID.test(query) ? m.player_id === query : ((m.name || '') + ' ' + m.player_id).toLowerCase().includes(query))).slice(0, 4);
        if (!hits.some(h => h.player_id === pick)) pick = hits.length === 1 ? hits[0].player_id : null;
        put(found, ...(hits.length ? K.radios('gp-who', hits.map(m => [m.player_id, label(m.player_id, m.name)]), pick, id => { pick = id; }) : query ? [K.empty('NO MEMBER MATCHES')] : []));
      }
      const form = K.sec('PUT FIRST', find, found, K.radios('gp-task', [['refine', 'REFINE'], ['mine', 'MINE']], task, id => { task = id; }),
        K.radios('gp-for', [['30', '30 MIN'], ['120', '2 H'], ['1440', '24 H'], ['0', 'UNTIL REMOVED']], '120', id => { mins = Number(id); }), slot,
        stretch(K.btn('PUT FIRST', 'primary', () => {
          if (!pick) { put(slot, K.alert('PICK A MEMBER', 'warning')); return; }
          put(slot);
          update({ action: 'promote', item: { player: pick, task }, until: mins ? Date.now() + mins * 60000 : null }, {
            title: 'Put work first', verb: 'PUBLISH', rows: [['WORK', TASK[task]], ['MEMBER', nameOf(pick)], ['FOR', mins ? K.span(mins * 60) : 'UNTIL REMOVED'], ['AS', me]] });
        })));
      right.append(form);
    } else right.append(K.alert(K.up((cmd.ladder_words && cmd.ladder_words.direct) || 'Set by officers'), 'default', 'info'));
    if (asked.length) right.append(K.sec('ASKED · ' + asked.length, ...asked.slice(0, 5).map(a => K.kv(TASK[a.task] || K.up(a.task), nameOf(a.player)))));
    if (d.rosterError && rights.direct) right.append(K.failed(d.rosterError));
    return K.stack(top, K.grid('minmax(0, 1fr) 240px', left, right),
      /* An empty list says so once (NO PRIORITY), not again at the foot. */
      cmd.priority && cmd.priority.by || (rights.direct && items.length > 1) ? K.row(cmd.priority && cmd.priority.by ? K.L('SET BY ' + nameOf(cmd.priority.by), 'hint') : null, K.sp(), rights.direct && items.length > 1 ? [revert, save] : null) : null);
  }

  /* ═══ DIPLOMACY ════════════════════════════════════════════════════════ */
  const dipState = { q: '', f: 'all' };
  function diplomacy(ctx, R) {
    if (R.rest[0] === 'targets') return R.gid ? targets(ctx, R) : Shell.go('#guild/diplomacy');
    /* A guild opened from Diplomacy is its ONE page, in place (C, round 5): the old address lands there once. */
    if (R.gid) { const to = '#guild/diplomacy/@' + R.gid; try { history.replaceState(history.state, '', to); } catch (e) { /* the address moves on */ } setTimeout(() => Shell.go(to), 0); ctx.host.append(K.loading('READING')); return; }
    ctx.load(async () => {
      const [all, banks, one] = await Promise.all([S.guildDiplomacy(undefined, '14d'), settle(S.guildBanks()), R.gid ? settle(S.guildDiplomacy(R.gid, '14d')) : { v: null }]);
      if (!all || !Array.isArray(all.guilds) || !all.lists) throw Error('Diplomacy response unavailable.');
      const known = ((banks.v && banks.v.banks) || []).filter(b => GID.test(b.guild_id || ''));
      for (const b of known) learn(b.guild_id, b.name, true);
      /* Every guild on chain. The banks alone left out each guild that has no token yet. */
      const every = (Array.isArray(all.directory) ? all.directory : []).filter(g => g && GID.test(g.guild_id || ''));
      for (const g of every) learn(g.guild_id, g.name);
      /* A guild a founder of yours holds is yours, not a guild to take a stance on. */
      const held = await heldFounders();
      return { all, one, known: known.concat(every).map(b => b.guild_id).filter(id => !held.has(id)) };
    }, d => {
      const lists = d.all.lists, sel = R.gid;
      for (const r of lists.rival_guilds || []) if (!gname(r.guild_id)) learn(r.guild_id, r.label);
      const stance = id => { try { return S.guildStanding({ lists }, id); } catch (e) { return 'none'; } };
      const byId = new Map(d.all.guilds.filter(x => GID.test(x.guild_id || '')).map(x => [x.guild_id, x]));
      /* Every guild the directory knows can be found and given a stance, fought or not. */
      for (const id of [].concat((lists.rival_guilds || []).map(r => r.guild_id), (lists.allied || []).map(r => r.guild_id), d.known, sel ? [sel] : [])) if (GID.test(id || '') && !byId.has(id) && !(lists.yours || []).includes(id)) byId.set(id, { guild_id: id, totals: null, marks: [] });
      const all = [...byId.values()].map(x => ({ id: x.guild_id, name: gname(x.guild_id), st: stance(x.guild_id), t: x.totals, last: (x.marks || []).reduce((a, m) => Math.max(a, m.t_ms || 0), 0) }))
        .sort((a, b) => (b.t ? 1 : 0) - (a.t ? 1 : 0) || b.last - a.last);
      const F = [['all', 'ALL', () => true], ['rival', 'RIVALS', x => x.st === 'rival'], ['ally', 'ALLIES', x => x.st === 'ally'], ['partner', 'PARTNERS', x => x.st === 'partner']];
      /* What the figures cover: the record's own start when it is inside the fourteen days (D19). */
      const scopeWords = warScope(d.all);
      const chips = K.tight(), body = K.col(), bar = K.row();
      const find = input('Find a guild', 'FIND A GUILD', dipState.q, q => { dipState.q = q; draw(); }); find.style.width = '170px'; chips.style.alignSelf = 'auto'; bar.append(chips, K.sp(), find);
      function draw() {
        const term = dipState.q.trim().toLowerCase();
        const pool = all.filter(x => !term || (GID.test(term) ? x.id === term : ((x.name || '') + ' ' + x.id).toLowerCase().includes(term)));
        put(chips, ...F.map(([id, text, test]) => chip(text + ' ' + pool.filter(test).length, dipState.f === id, () => { dipState.f = id; draw(); })));
        const rows = pool.filter(F.find(f => f[0] === dipState.f)[2]);
        const table = rows.length ? K.table([['GUILD', 38], ['STANCE', 18], ['ORE LOST', 14], ['ORE TAKEN', 14], ['LAST RAID', 16]], rows.map(x => [
          guildLine(x.id, x.st === 'rival' ? 'destructive' : null), stanceBadge(x.st, x.t), x.t ? grams_(x.t.ore_lost_g) : '—', x.t ? grams_(x.t.ore_taken_g) : '—', K.L(x.last ? K.ago(x.last) + ' AGO' : '—', 'hint')]),
          { on: rows.findIndex(x => x.id === sel), onRow: i => Shell.open(rows[i].id), doors: (r, i) => door('Message ' + (rows[i].name || rows[i].id), '', rows[i].id, rows[i].owner), label: 'Guilds, ' + scopeWords })
          : null;
        /* The same measure as Command's war table: a guild's name is read whole (it wraps), the other columns keep their width. */
        if (table) table.classList.add('gd-wartable');
        put(body, table || K.empty(all.length ? 'NO GUILDS MATCH' : 'NO GUILDS'));
      }
      draw();
      /* With no guild opened: where you stand with all of them, and the fourteen days in sum. */
      const count = st => all.filter(x => x.st === st).length, fought = all.filter(x => x.t);
      /* Whose raids these are: every member of the guilds your players stand in, not yours alone (D3). */
      const ours = () => { const ids = (lists.yours || []).filter(id => GID.test(id || '')); if (!ids.length) return K.whole('YOUR GUILDS'); const name = gname(ids[0]), n = name ? nameNode(name) : K.L(ids[0]); if (ids.length > 1) { const c = K.el('span', 'sx-whole'); c.append(n, K.L(' +' + (ids.length - 1))); c.title = ids.map(guildWords).join(', '); return c; } n.title = ids.map(guildWords).join(', '); return n; };

      const sum = f => fought.reduce((a, x) => a + (Number(f(x.t)) || 0), 0);
      const right = K.stack(
        K.sec('YOUR STANCES', K.kv('RIVALS', String(count('rival')), count('rival') ? 'destructive' : null), K.kv('ALLIES', String(count('ally'))), K.kv('PARTNERS', String(count('partner'))), K.kv('NEUTRAL', String(count('none')))),
        K.sec(scopeWords, over('OUR SIDE', ours()), K.kv('AGAINST', fought.length + (fought.length === 1 ? ' GUILD' : ' GUILDS')), K.kv('OUR RAIDS', fought.length ? K.num(sum(t => t.raids_by && t.raids_by.total)) : '—'), K.kv('THEIR RAIDS', fought.length ? K.num(sum(t => t.raids_on && t.raids_on.total)) : '—'),
          K.kv('ORE TAKEN', fought.length ? grams_(sum(t => t.ore_taken_g)) : '—', 'primary'), K.kv('ORE LOST', fought.length ? grams_(sum(t => t.ore_lost_g)) : '—', 'destructive'),
          K.tight(K.link('WAR PLAN', '#guild/command/plan'))));
      const out = K.grid('minmax(0, 1fr) 210px', body, right);
      out.classList.add('gd-two');
      return K.stack(bar, out);
    }, 'READING DIPLOMACY');
  }

  const targetState = { page: 0, sort: 'ore', gid: null };
  function targets(ctx, R) {
    const gid = R.gid;
    if (targetState.gid !== gid) { targetState.gid = gid; targetState.page = 0; }
    ctx.load(async () => {
      const [data] = await Promise.all([S.guildTargets(gid, targetState.page, targetState.sort), nameFor(gid)]);
      if (!data || !Array.isArray(data.rows) || !data.rows.every(r => r.guild === gid && PLN.test(r.planet || '')) || !Number.isInteger(data.page) || !Number.isInteger(data.pages)) throw Error('Guild target response could not be verified.');
      return data;
    }, data => {
      const rows = data.rows, all = data.counts || {};
      /* The backend's counts are of every target it scanned, whoever owns them; TARGETS is this guild's alone. On one
         page the two tiles are counted from this guild's rows; over more pages they keep the scan's and say so. */
      const one = data.pages <= 1 && rows.length === data.total, wide = one ? null : 'EVERY GUILD';
      const c = one ? { window_open: rows.filter(r => r.window && r.window.open).length, picked: rows.filter(r => r.gate && r.gate.picked === true).length } : all;
      const sort = id => chip(id === 'ore' ? 'BY ORE' : 'BY SCORE', targetState.sort === id, () => { targetState.sort = id; targetState.page = 0; ctx.refresh(); });
      return K.stack(head('DIPLOMACY', '#guild/diplomacy/' + gid, 'TARGETS', guildLine(gid), K.sp(), sort('ore'), sort('score')),
        K.grid(4, K.stat('TARGETS', K.num(data.total)), K.stat('OPEN NOW', c.window_open == null ? '—' : K.num(c.window_open), wide, 'primary'), K.stat('PICKED', c.picked == null ? '—' : K.num(c.picked), wide), K.stat('SCANNED', data.scanned_at_ms ? K.ago(data.scanned_at_ms) : '—', data.scanned_at_ms ? 'AGO' : null)),
        rows.length ? K.table([['TARGET', 30], ['ORE', 10], ['SHIELD', 10], ['IN REACH', 12], ['WINDOW', 20], ['STATE', 18]], rows.map(r => [
          K.add(K.el('span', 'ln sx-tight'), [who(r.player, r.name), place(r.planet)]), K.num(r.stored_ore), r.shield == null ? '—' : String(r.shield),
          r.reach && r.reach.raiders != null ? r.reach.raiders + ' / ' + r.reach.of : '—',
          K.B(r.window && r.window.open ? 'OPEN' : 'SHUT', r.window && r.window.open ? 'warning' : 'default'),
          r.gate && r.gate.blocked_by ? K.el('span', 'el sui-text-label sui-text-hint', K.up(r.gate.blocked_by)) : r.gate && r.gate.picked === true ? K.B('PICKED', 'solid') : K.L('NOT PICKED', 'hint')]),
          { doors: (r, i) => door('Messages about ' + K.placeText(rows[i].planet, null, true), '', rows[i].planet) }) : K.empty('NO TARGETS'),
        K.tight(K.L('PAGE ' + (data.page + 1) + ' OF ' + Math.max(1, data.pages), 'hint'), K.sp(), data.page > 0 ? K.link('PREV', () => { targetState.page--; ctx.refresh(); }) : null, data.page + 1 < data.pages ? K.link('NEXT', () => { targetState.page++; ctx.refresh(); }) : null));
    }, 'READING TARGETS');
  }

  window.GuildKept = { desk: command, diplomacy, targets};
})();
