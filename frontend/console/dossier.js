/* Structs Desktop — the dossier beside any room.
 *
 * A floating panel at the right, over whatever room is open, for ANY object
 * id: who or what it is, what is between you, what it owns, and the few acts
 * that fit its kind. Every reading is optional except the one that names the
 * object: a part that cannot be read is left out, it never blanks the panel.
 *
 *   Shell.dossier('1-88')   Dossier.open('2-4410')
 *
 * A player's name, a guild's name and everything else written on the chain is
 * a stranger's text: it only ever reaches the page through textContent.
 */
(function () {
  'use strict';
  const K = window.Kit, S = window.ConsoleServices, Shell = window.Shell;
  const KINDS = { 0: 'guild', 1: 'player', 2: 'planet', 3: 'reactor', 4: 'substation', 5: 'struct', 6: 'allocation', 9: 'fleet', 10: 'provider', 11: 'agreement' };
  const ICON = { guild: 'guild', player: 'member', planet: 'planet', reactor: 'in-progress', substation: 'unpowered', struct: 'deploy', allocation: 'transfers', fleet: 'fleet-tile', provider: 'transfers', agreement: 'transfers' };
  let open = null, seq = 0;

  const kindOf = id => { const m = /^(\d{1,2})-\d{1,9}$/.exec(String(id || '')); return m ? KINDS[Number(m[1])] || null : null; };
  const isId = (id, prefix) => typeof id === 'string' && new RegExp('^' + prefix + '-\\d{1,9}$').test(id);
  const num = v => { const n = Number(v); return v == null || v === '' || !Number.isFinite(n) ? null : n; };
  const said = v => (typeof v === 'string' && v.trim() ? v.trim() : '');
  const quiet = p => Promise.resolve().then(p).catch(() => null);
  const times = n => K.num(n) + (n === 1 ? ' TIME' : ' TIMES');
  const el = (text, t) => { const l = K.L(K.up(text), t); l.classList.add('el'); return l; };
  const alpha = ualpha => { const n = num(ualpha); return n == null ? K.L('—') : K.alpha(n / 1e6); };
  /* Where Send lives: the Assets area once it is there, the old Vault tab until then. Either way it carries who to. */
  const sendTo = id => ((Shell.has && Shell.has('assets')) || (Shell.areas && Shell.areas().includes('assets')) ? '#assets/send/to/' : '#energy/vault/to/') + encodeURIComponent(id);

  /* A portrait from pfp attributes (StructsPfp draws the layers); the member glyph without them. */
  function face(attrs, size) {
    const P = window.StructsPfp, json = typeof attrs === 'string' ? attrs : attrs ? JSON.stringify(attrs) : '';
    if (json && P && typeof P.fillPortrait === 'function') {
      const s = K.el('span', 'pp');
      s.style.width = s.style.height = (size || 24) + 'px';
      try {
        P.fillPortrait(s, json, () => { const img = document.createElement('img'); img.alt = ''; img.onerror = () => s.replaceChildren(K.ic('member')); return img; }, '../');
        if (s.childNodes.length) return s;
      } catch (e) { /* fall through to the glyph */ }
    }
    return K.pp(null, size);
  }
  /* One object as a row: its mark, a name, one line under it, one act. */
  function ref(icon, name, sub, verb, act, subTone, onFail) {
    /* The line under the name is read whole: it wraps, it is never cut. */
    const under = sub ? K.L(K.up(sub), subTone || 'hint') : null;
    if (under) { under.style.whiteSpace = 'normal'; under.style.overflowWrap = 'anywhere'; }
    const text = K.col(el(name), under);
    text.style.flex = '1'; text.style.minWidth = '0'; text.style.gap = '0';
    const r = K.bxrow(icon && icon.nodeType ? icon : K.ibox(icon, 'accent-secondary'), text, verb ? K.link(verb, () => Promise.resolve().then(act).catch(e => { if (onFail) onFail(e); })) : null);
    r.classList.add('sx-quiet'); r.style.height = 'auto'; r.style.padding = '2px var(--spacing-sm)';
    if (verb && r.lastChild.setAttribute) r.lastChild.setAttribute('aria-label', K.up(verb) + ' ' + name);
    return r;
  }
  /* The act list at the foot. items: [label, act(row), tone]; a null item is skipped. */
  function menu(items, status) {
    const list = K.col(); list.style.gap = '0';
    const rows = [];
    for (const it of items) {
      if (!it) continue;
      const a = K.el('a', 'ln');
      a.href = '#'; a.setAttribute('role', 'button');
      a.style.minHeight = '20px'; a.style.padding = '0 var(--spacing-sm)'; a.style.borderTop = '1px solid var(--border-subtle)';
      a.append(K.L(it[0], it[2]), K.sp(), K.ic('chevron-right', 'sm', 'accent-secondary'));
      a.addEventListener('click', async e => {
        e.preventDefault();
        if (a.hasAttribute('aria-disabled')) return;
        rows.forEach(r => K.disable(r, true));
        status.replaceChildren();
        try { await it[1](); }
        catch (error) { if (status.isConnected) status.replaceChildren(K.failed(error)); }
        rows.forEach(r => K.disable(r, false));
      });
      rows.push(a); list.append(a);
    }
    return list;
  }
  /* The shell owns both doors: the Map room and the conversation beside the room. */
  const toMap = async id => Shell.map(id);
  const message = (id, owner) => Shell.talk(id, owner);
  /* Other people's names give way to their ids while names are hidden (Messages ▸ Identity ▸ HIDE NAMES). */
  const hidden = () => !!(Shell.hideNames && Shell.hideNames());
  const ownerRow = (label, id, name) => {
    if (!id) return K.kv(label, '—');
    if (hidden()) name = '';
    const a = K.link(K.up((name ? name + ' ' : '') + id), () => Dossier.open(id));
    return K.kv(label, a);
  };

  /* ── The frame every kind shares ─────────────────────────────────────── */
  function show(id) {
    id = String(id || '').trim();
    const kind = kindOf(id);
    if (open) open.close();
    const mine = ++seq;
    const handle = Shell.float({
      /* Under the window's own icons (needs-you, messages, close), never over them. */
      x: -4, y: 40, w: 300, h: 470, label: 'Dossier ' + id,
      onClose: () => { if (open === handle) open = null; },
      render(fit, close) {
        const alive = () => mine === seq && fit.isConnected;
        const x = K.el('a'); x.href = '#'; x.setAttribute('role', 'button'); x.setAttribute('aria-label', 'Close the dossier');
        x.append(K.ic('close', 'sm', 'accent-secondary'));
        x.addEventListener('click', e => { e.preventDefault(); close(); });
        const mark = K.el('span'), title = K.col(K.heading(el(kind ? kind + ' ' + id : id), 2), el(kind ? '' : 'UNKNOWN', 'hint'));
        title.style.flex = '1'; title.style.minWidth = '0'; title.style.gap = '0';
        mark.append(kind === 'player' ? K.pp(null, 36) : K.ibox(ICON[kind] || 'unknown', 'accent-secondary', 36));
        const head = K.row(mark, title, x); head.style.minHeight = '40px';
        const badges = K.row(); badges.style.minHeight = '16px'; badges.hidden = true;
        const body = K.stack(), status = K.col(), acts = K.col();
        /* The acts follow what is read: no gap is left between them. */
        fit.append(head, badges, body, status, acts);
        x.focus();
        const ui = {
          id, kind, alive, close, body, status,
          name(text, sub) { const under = K.L(K.up(sub || ''), 'hint'); under.style.whiteSpace = 'normal'; title.replaceChildren(K.heading(el(text), 2), under); },
          mark(node) { mark.replaceChildren(node); },
          badges(list) { badges.replaceChildren(...list.filter(Boolean)); badges.hidden = !badges.childNodes.length; },
          acts(items) { acts.replaceChildren(menu(items, status)); },
          reload() { draw(ui); },
        };
        draw(ui);
      },
    });
    open = handle;
    return handle;
  }
  async function draw(ui) {
    ui.body.replaceChildren(K.loading('READING ' + ui.id));
    ui.status.replaceChildren();
    if (!ui.kind) { ui.body.replaceChildren(K.empty('NOT AN OBJECT ID')); return; }
    try {
      await ({ player, planet, guild }[ui.kind] || object)(ui);
    } catch (e) {
      if (ui.alive()) ui.body.replaceChildren(K.failed(e, () => draw(ui)));
    }
  }

  /* ── A player ────────────────────────────────────────────────────────── */
  async function player(ui) {
    const id = ui.id;
    const [profile, war, me, detail, record] = await Promise.all([
      S.playerProfile(id), quiet(() => S.combatRelationships()), quiet(() => S.accountContext()), quiet(() => S.playerDetail(id)), quiet(() => S.playerAchievements(id)),
    ]);
    if (!ui.alive()) return;
    const p = profile && profile.entity && profile.entity.Player;
    if (!p || p.id !== id) throw Error('Player reading unavailable.');
    const grid = profile.entity.gridAttributes || {}, guildId = isId(p.guildId, '0') ? p.guildId : '';
    const guildName = said(profile.guild && profile.guild.name) || guildId;
    const planetId = isId(p.planetId, '2') ? p.planetId : '', fleetId = isId(p.fleetId, '9') ? p.fleetId : '';
    const self = !!me && me.player_id === id;
    const stationId = isId(p.substationId, '4') ? p.substationId : '';
    const [cards, presence, station] = await Promise.all([
      planetId || fleetId ? quiet(() => S.objectSummaries([planetId, fleetId].filter(Boolean))) : null,
      me && me.guild_id && !self ? quiet(() => S.commsPresence(me.guild_id)) : null,
      /* The share a player draws on is its SUBSTATION's reading (connectionCapacity); a player's own row never carries it. */
      stationId ? quiet(() => S.objectRecords([stationId])) : null,
    ]);
    if (!ui.alive()) return;
    const card = oid => ((cards && cards.refs) || []).find(c => c && c.id === oid) || null;
    const lists = war && war.lists, grudge = lists && Array.isArray(lists.grudges) ? lists.grudges.find(g => g && g.player_id === id) || null : null;
    const isProtected = lists && Array.isArray(lists.protected_players) ? lists.protected_players.includes(id) : null;
    const atWar = !!(guildId && lists && Array.isArray(lists.rival_guilds) && lists.rival_guilds.some(g => g && g.guild_id === guildId));
    const allied = guildId && lists && Array.isArray(lists.allied) ? lists.allied.find(g => g && g.guild_id === guildId) : null;
    const rank = num(p.guildRank);

    ui.mark(face(p.pfpClientRenderAttributes, 36));
    if (hidden() && !self) p.name = '';
    ui.name((said(p.name) || 'PLAYER') + ' ' + id, [guildName, rank != null && guildId ? 'RANK ' + rank : ''].filter(Boolean).join(' · ') || 'NO GUILD');
    const here = presence && presence.presence && presence.presence[id];
    /* The chain's online rule: own capacity + the connected substation's share − load − structs' load ≥ 0.
       With a substation that could not be read the answer is not known: it is said so, never guessed. */
    const load = num(grid.load) || 0, sload = num(grid.structsLoad) || 0, cap = num(grid.capacity) || 0;
    const srec = station && Array.isArray(station.records) ? station.records.find(r => r && r.id === stationId) : null;
    const share = srec && srec.record && !srec.error ? num((srec.record.gridAttributes || {}).connectionCapacity) : null;
    const gridRead = Object.keys(grid).length > 0;
    const headroom = !gridRead ? null : stationId ? (share == null ? null : cap + share - load - sload) : cap - load - sload;
    const power = headroom == null ? (gridRead && load + sload === 0 ? null : 'unread') : headroom >= 0 ? 'on' : 'short';
    ui.badges([
      self ? K.B('YOU', 'solid') : null,
      !self && detail && detail.index != null ? K.B('YOUR REPLICANT', 'solid') : null,
      atWar ? K.B('AT WAR', 'destructive') : null,
      allied ? K.B(allied.kind === 'partner' ? 'PARTNER' : 'ALLY') : null,
      grudge && !grudge.expired ? K.B(grudge.muted ? 'RIVAL · MUTED' : 'RIVAL', 'warning') : null,
      isProtected ? K.B('NEVER RAIDED') : null,
      here && here.state === 'online' ? K.B('HERE NOW') : null,
      power === 'on' ? K.B('POWERED') : power === 'short' ? K.B('SHORT OF POWER', 'warning') : power === 'unread' ? K.B('NOT READ') : null,
    ]);

    const parts = [];
    if (grudge && !self) {
      parts.push(K.sec('BETWEEN YOU',
        K.kv('HIT YOU', num(grudge.attacks) == null ? '—' : times(grudge.attacks), grudge.attacks ? 'destructive' : null),
        num(grudge.structs_lost) ? K.kv('STRUCTS YOU LOST', K.num(grudge.structs_lost), 'destructive') : null,
        K.kv('ORE TAKEN FROM YOU', num(grudge.ore_lost) == null ? '—' : K.num(grudge.ore_lost), grudge.ore_lost ? 'destructive' : null),
        K.kv('LAST', grudge.last_seen_ms ? K.ago(grudge.last_seen_ms) + ' AGO' : '—'),
        said(grudge.note) ? K.T(grudge.note) : null));
    }
    const owns = [], fail = e => { if (ui.alive()) ui.status.replaceChildren(K.failed(e)); };
    if (planetId) {
      const c = card(planetId);
      const sub = c ? [num(c.shield) != null ? 'SHIELD ' + K.num(c.shield) : '', said(c.ore_text) ? 'ORE ' + c.ore_text : '', c.raided ? 'RAIDED' : ''].filter(Boolean).join(' · ') : '';
      owns.push(ref('planet', 'PLANET ' + planetId, sub, 'MAP', () => toMap(planetId), c && c.raided ? 'destructive' : 'hint', fail));
    }
    if (fleetId) {
      const c = card(fleetId);
      const sub = c ? (c.away ? 'AWAY' + (said(c.location) ? ' · ' + c.location : '') : 'HOME') + (said(c.structs_text) ? ' · ' + c.structs_text + ' STRUCTS' : '') : '';
      owns.push(ref('fleet-tile', 'FLEET ' + fleetId, sub, 'MAP', () => toMap(fleetId), c && c.away ? 'warning' : 'hint', fail));
    }
    const held = K.grid(3,
      K.col(K.L('ORE', 'hint'), K.L(num(grid.ore) == null ? '—' : K.num(grid.ore))),
      K.col(K.L('ALPHA', 'hint'), alpha(profile.entity.playerInventory && profile.entity.playerInventory.rocks && profile.entity.playerInventory.rocks.amount)),
      K.col(K.L('STRUCTS', 'hint'), K.L(detail && num(detail.struct_count) != null ? K.num(detail.struct_count) : '—')));
    const s = K.sec('OWNS', ...owns, owns.length ? null : K.empty('NO PLANET OR FLEET'), held);
    parts.push(s);

    const c = (record && record.counters) || {}, act = profile.activity || {};
    const one = (label, v, t) => K.col(K.L(label, 'hint'), K.L(num(v) == null ? '—' : K.num(v), t));
    const won = num(c.raids_won), launched = num(c.raids_launched) != null ? num(c.raids_launched) : num(profile.raids_launched && profile.raids_launched.count);
    parts.push(K.sec('RECORD', K.grid(3,
      K.col(K.L('RAIDS WON', 'hint'), K.L(won == null && launched == null ? '—' : (won == null ? '—' : K.num(won)) + ' OF ' + (launched == null ? '—' : K.num(launched)))),
      one('ORE TAKEN', num(c.ore_seized) != null ? c.ore_seized : profile.ore_stats && profile.ore_stats.seized),
      one('ORE MINED', num(c.ore_mined) != null ? c.ore_mined : profile.ore_stats && profile.ore_stats.mined),
      one('KILLS', c.kills), one('STRUCTS LOST', c.structs_lost), one('HIT · 30D', act.attacks_taken))));
    ui.body.replaceChildren(...parts);

    const current = () => ui.alive();
    const signed = ok => { if (ok && ui.alive()) ui.reload(); };
    ui.acts(self ? [
      ['SERVICE RECORD', () => Shell.go('#lab/record')],
      guildId ? ['GUILD ' + guildId, () => Dossier.open(guildId)] : null,
    ] : [
      ['MESSAGE', () => message(id)],
      ['CHALLENGE TO A BATTLE', () => S.challengePlayer(id)],
      ['SEND', () => Shell.go(sendTo(id))],
      guildId ? ['GUILD ' + K.up(guildName), () => Dossier.open(guildId)] : null,
      !lists ? null : grudge
        ? ['TAKE OFF THE WAR PLAN', async () => signed(await Shell.ticket({ title: 'TAKE OFF THE WAR PLAN', rows: [['PLAYER', (said(p.name) || '') + ' ' + id], ['HIT YOU', times(grudge.attacks || 0)]], verb: 'REMOVE', tone: 'destructive', sign: () => S.changeRival(grudge, 'remove', current).then(() => ({ message: 'REMOVED' })) }))]
        : ['ADD TO THE WAR PLAN', async () => signed(await Shell.ticket({ title: 'ADD TO THE WAR PLAN', rows: [['PLAYER', (said(p.name) || '') + ' ' + id], ['AS', 'RIVAL', 'warning']], verb: 'ADD', sign: () => addRival(id, said(p.name), guildId) }))],
      isProtected == null ? null : isProtected
        ? ['ALLOW RAIDS ON THEM', async () => signed(await Shell.ticket({ title: 'ALLOW RAIDS ON THEM', rows: [['PLAYER', (said(p.name) || '') + ' ' + id], ['NOW', 'NEVER RAIDED']], verb: 'ALLOW', tone: 'destructive', sign: () => S.saveTargetRule({ kind: 'player', id, expected: true, next: null }, current).then(() => ({ message: 'RAIDS ALLOWED' })) }))]
        : ['NEVER RAID THEM', async () => signed(await Shell.ticket({ title: 'NEVER RAID THEM', rows: [['PLAYER', (said(p.name) || '') + ' ' + id], ['RAID AND PATROL', 'SKIP THEM', 'primary']], verb: 'PROTECT', sign: () => S.saveTargetRule({ kind: 'player', id, expected: false, next: true }, current).then(() => ({ message: 'PROTECTED' })) }))],
      grudge && !grudge.expired ? [grudge.muted ? 'UNMUTE THE RIVALRY' : 'MUTE THE RIVALRY', async () => signed(await Shell.ticket({ title: grudge.muted ? 'UNMUTE THE RIVALRY' : 'MUTE THE RIVALRY', rows: [['PLAYER', (said(p.name) || '') + ' ' + id]], verb: grudge.muted ? 'UNMUTE' : 'MUTE', tone: grudge.muted ? null : 'destructive', sign: () => S.changeRival(grudge, grudge.muted ? 'unmute' : 'mute', current).then(() => ({ message: grudge.muted ? 'UNMUTED' : 'MUTED' })) })), grudge.muted ? null : 'destructive'] : null,
    ]);
  }
  /* A rival is added by hand: the lists answer with themselves, and the row must be in them. */
  async function addRival(id, name, guildId) {
    await S.addRival(id, name, guildId);
    return { message: 'ON THE WAR PLAN' };
  }

  /* ── A planet ────────────────────────────────────────────────────────── */
  async function planet(ui) {
    const id = ui.id, state = await S.raidState(id);
    if (!ui.alive()) return;
    const s = state && state.snapshot;
    if (!s) throw Error((state && state.reason) || 'Planet reading unavailable.');
    const owner = isId(s.owner, '1') ? s.owner : '';
    if (hidden()) { s.owner_name = ''; s.raider_name = ''; }
    ui.name('PLANET ' + id, owner ? (said(s.owner_name) || 'OWNER') + ' ' + owner : 'UNCLAIMED');
    const raid = said(s.raid_status), live = ['initiated', 'ongoing', 'shieldsVulnerable'].includes(raid);
    ui.badges([
      live ? K.B('UNDER RAID', 'destructive') : null,
      s.owner_defenses_secure === false ? K.B('OPEN', 'warning') : s.owner_defenses_secure === true ? K.B('SECURE') : null,
      s.owner_overloaded ? K.B('OWNER OFFLINE', 'warning') : null,
    ]);
    /* The planet's own structs fill its slots; a fleet standing here is counted apart. */
    const standing = Array.isArray(s.structs) ? s.structs.filter(x => x && !x.destroyed) : null;
    const structs = standing ? standing.filter(x => x.category !== 'fleet') : null, visiting = standing ? standing.filter(x => x.category === 'fleet') : [];
    const slots = s.slots ? ['space', 'air', 'land', 'water'].reduce((n, a) => n + (num(s.slots[a]) || 0), 0) : null;
    const parts = [K.sec('PLANET',
      ownerRow('OWNER', owner, said(s.owner_name)),
      K.kv('SHIELD', num(s.planetary_shield) == null ? '—' : K.num(s.planetary_shield)),
      K.kv('ORE', num(s.stored_ore) == null ? '—' : K.num(s.stored_ore)),
      K.kv('STRUCTS', structs ? K.num(structs.length) + (slots ? ' OF ' + K.num(slots) : '') : '—'),
      K.kv('FLEETS HERE', Array.isArray(s.fleets) ? K.num(s.fleets.length) + (visiting.length ? ' · ' + K.num(visiting.length) + ' STRUCTS' : '') : '—'))];
    if (raid) {
      parts.push(K.sec('RAID',
        K.kv('STATE', K.up(raid.replace(/([a-z])([A-Z])/g, '$1 $2')), live ? 'destructive' : null),
        isId(s.raider_id, '1') ? ownerRow('BY', s.raider_id, said(s.raider_name)) : null,
        isId(s.raiding_fleet, '9') ? K.kv('FLEET', K.link(s.raiding_fleet, () => Dossier.open(s.raiding_fleet))) : null));
    }
    if (said(s.warning)) parts.push(K.alert(K.up(s.warning).slice(0, 80), 'warning'));
    /* Raids on this planet, newest first, from its own activity. A read that fails leaves the section out. */
    const history = K.col();
    parts.push(history);
    ui.body.replaceChildren(...parts);
    quiet(() => S.raidLog(id)).then(log => {
      if (!ui.alive() || !log || !Array.isArray(log.rows)) return;
      /* Only raids that ended: a raid's opening and its "under way" rows are the same raid as its end. */
      const people = log.players || {}, ends = log.rows.filter(r => r && r.category === 'raid_status' && /^raid (raidSuccessful|attackerDefeated|attackerRetreated|demilitarized)\b/.test(String(r.detail || '')));
      if (!ends.length) return;
      const lines = ends.slice(0, 4).map(r => {
        const status = (/^raid (\w+)/.exec(String(r.detail || '')) || [])[1] || '', end = K.raidEnd(status), ore = (/seized ([\d.,]+) ore/.exec(String(r.detail || '')) || [])[1];
        const by = isId(r.actor, '1') ? (!hidden() && said(people[r.actor] && people[r.actor].name)) || r.actor : '';
        const what = K.L(end.result + (ore ? ' · ' + ore + ' ORE' : ''), end.won === 'raider' ? 'destructive' : null); what.style.whiteSpace = 'normal';
        const line = K.tight(K.L(K.up(String(r.date || '').slice(5) || '—'), 'hint'), what, K.sp(),
          by ? K.link(K.up(by), () => Dossier.open(r.actor)) : null);
        line.firstChild.style.flex = 'none';
        return line;
      });
      history.replaceChildren(K.sec('RAIDS HERE · ' + ends.length + (log.partial ? '+' : ''), ...lines, K.tight(K.link('AFTER ACTION', () => Shell.go('#lab/history/raid/' + encodeURIComponent(id))))));
    });
    ui.acts([
      ['MAP', () => toMap(id)],
      owner ? ['OWNER', () => Dossier.open(owner)] : null,
      ['TEST A RAID IN THE SIMULATOR', () => S.analyzeRaid(id)],
      ['MESSAGES', () => message(id)],
    ]);
  }

  /* ── A guild ─────────────────────────────────────────────────────────── */
  async function guild(ui) {
    const id = ui.id;
    const [cards, over, war, me, dip] = await Promise.all([
      quiet(() => S.objectSummaries([id])), quiet(() => S.guildOverview(id)), quiet(() => S.combatRelationships()), quiet(() => S.accountContext()), quiet(() => S.guildDiplomacy(id)),
    ]);
    if (!ui.alive()) return;
    const card = ((cards && cards.refs) || []).find(c => c && c.id === id) || null;
    if (!card && !(over && over.guild_id === id)) throw Error('Guild reading unavailable.');
    const name = said(card && card.title) || said(over && over.name) || 'GUILD';
    const yours = !!me && me.guild_id === id, lists = (dip && dip.lists) || (war && war.lists);
    let standing = null;
    try { if (lists) standing = S.guildStanding({ lists: { yours: [], allied: [], rival_guilds: [], ...lists } }, id); } catch (e) { standing = null; }
    if (yours) standing = 'yours';
    ui.name(name + ' ' + id, [said(card && card.tag), yours ? 'YOUR GUILD' : ''].filter(Boolean).join(' · ') || 'GUILD');
    ui.badges([
      standing === 'yours' ? K.B('YOURS', 'solid') : standing === 'rival' ? K.B('AT WAR', 'destructive') : standing === 'partner' ? K.B('PARTNER') : standing === 'ally' ? K.B('ALLY') : null,
      over && over.me && over.me.member && !yours ? K.B('MEMBER') : null,
    ]);
    const stats = (card && card.stats) || {}, owner = (card && card.owner && card.owner.id) || (over && over.owner) || '';
    const parts = [K.sec('GUILD',
      K.kv('MEMBERS', over && num(over.member_count) != null ? K.num(over.member_count) : said(stats.members_text) || '—'),
      K.kv('PLANETS', said(stats.planets_text) || '—'),
      K.kv('ALPHA', said(stats.alpha_text) ? K.alphaText(stats.alpha_text) : '—'),
      said(stats.capacity_text) ? K.kv('POWER', K.up(stats.capacity_text)) : null,
      ownerRow('OWNER', isId(owner, '1') ? owner : '', said(card && card.owner && card.owner.name)),
      over && Array.isArray(over.officers) ? K.kv('OFFICERS', K.num(over.officers.length)) : null)];
    const row = dip && Array.isArray(dip.guilds) ? dip.guilds.find(g => g && g.guild_id === id) : null, t = row && row.totals;
    if (t && !yours) {
      const by = t.raids_by || {}, on = t.raids_on || {};
      parts.push(K.sec('BETWEEN YOU · ' + K.up(dip.window || ''),
        K.kv('RAIDED YOU', num(on.total) == null ? '—' : times(on.total), on.total ? 'destructive' : null),
        K.kv('YOU RAIDED', num(by.total) == null ? '—' : times(by.total)),
        K.kv('ORE TAKEN FROM YOU', num(t.ore_lost_g) == null ? '—' : K.num(t.ore_lost_g), t.ore_lost_g ? 'destructive' : null),
        K.kv('ORE YOU TOOK', num(t.ore_taken_g) == null ? '—' : K.num(t.ore_taken_g), t.ore_taken_g ? 'primary' : null),
        K.kv('HULLS', (num(t.hulls_killed) == null ? '—' : K.num(t.hulls_killed)) + ' – ' + (num(t.hulls_lost) == null ? '—' : K.num(t.hulls_lost)))));
    }
    ui.body.replaceChildren(...parts);
    ui.acts(yours ? [
      ['MEMBERS', () => Shell.go('#guild/members')],
      ['COMMAND', () => Shell.go('#guild/command')],
      ['MESSAGES', () => message()],
    ] : [
      ['DIPLOMACY', () => Shell.go('#guild/diplomacy/' + encodeURIComponent(id))],
      isId(owner, '1') ? ['OWNER', () => Dossier.open(owner)] : null,
      ['MESSAGES', () => message(id, owner)],
    ]);
  }

  /* ── Everything else: a substation, struct, fleet, provider, reactor, agreement ── */
  async function object(ui) {
    const id = ui.id, kind = ui.kind;
    const cards = await quiet(() => S.objectSummaries([id]));
    if (!ui.alive()) return;
    const card = ((cards && cards.refs) || []).find(c => c && c.id === id) || null;
    if (card) return carded(ui, card);
    const answer = await S.objectRecords([id]);
    if (!ui.alive()) return;
    const rec = ((answer && answer.records) || []).find(r => r && r.id === id);
    if (!rec || rec.absent) { ui.body.replaceChildren(K.empty('NOT ON THE CHAIN')); ui.acts([]); return; }
    if (rec.error || !rec.record) throw Error(rec.error || 'Object reading unavailable.');
    const key = kind[0].toUpperCase() + kind.slice(1), e = rec.record[key] || rec.record[kind] || {}, grid = rec.record.gridAttributes || {};
    if (e.id && e.id !== id) throw Error('Object reading unavailable.');
    ui.name(kind + ' ' + id, rec.height ? 'BLOCK ' + Number(rec.height).toLocaleString('en-US') : '');
    const rows = [], acts = [];
    const person = (label, pid) => { if (isId(pid, '1')) { rows.push(ownerRow(label, pid)); acts.push([label, () => Dossier.open(pid)]); } };
    if (kind === 'reactor') {
      person('OWNER', e.owner);
      rows.push(K.kv('POWER', num(e.power) == null && num(grid.power) == null ? '—' : K.watts(num(e.power) != null ? e.power : grid.power)));
      if (isId(e.guildId, '0')) rows.push(K.kv('GUILD', K.link(e.guildId, () => Dossier.open(e.guildId))));
      acts.push(['POWER', () => Shell.go('#energy/power')]);
    } else if (kind === 'agreement') {
      if (isId(e.providerId, '10')) rows.push(K.kv('PROVIDER', K.link(e.providerId, () => Dossier.open(e.providerId))));
      person('OWNER', e.owner);
      rows.push(K.kv('POWER', num(e.capacity) == null ? '—' : K.watts(e.capacity)));
      const end = num(e.endBlock), left = end != null && rec.height ? end - rec.height : null;
      rows.push(K.kv('ENDS AT BLOCK', end == null ? '—' : Number(end).toLocaleString('en-US')));
      if (left != null) rows.push(K.kv('BLOCKS LEFT', left > 0 ? K.num(left) : 'ENDED', left > 0 ? null : 'warning'));
      acts.push(['OFFERS', () => Shell.go('#energy/offers')]);
    } else if (kind === 'allocation') {
      for (const [label, v] of [['FROM', e.sourceObjectId], ['TO', e.destinationId]]) if (kindOf(v)) rows.push(K.kv(label, K.link(v, () => Dossier.open(v))));
      person('CONTROLLER', e.controller);
      rows.push(K.kv('POWER', num(grid.power) == null ? '—' : K.watts(grid.power)));
      acts.push(['GRID', () => Shell.go('#energy/grid')]);
    } else {
      person('OWNER', e.owner);
    }
    ui.body.replaceChildren(K.sec(K.up(kind), ...rows, rows.length ? null : K.empty('NO READINGS')));
    ui.acts(acts);
  }
  function carded(ui, c) {
    const id = ui.id, kind = ui.kind;
    const o = c.owner_ref || (c.owner && typeof c.owner === 'object' ? c.owner : null), ownerId = o && isId(o.id, '1') ? o.id : isId(c.owner, '1') ? c.owner : '';
    ui.name((said(c.title) || kind) + (said(c.title).includes(id) ? '' : ' ' + id), said(c.subtitle) || kind);
    const rows = [], acts = [], badges = [];
    if (kind === 'struct') {
      const planetId = isId(c.planet_id, '2') ? c.planet_id : '', fleetId = isId(c.planet_id, '9') ? c.planet_id : '';
      badges.push(c.destroyed ? K.B('DESTROYED', 'destructive') : c.online ? K.B('ONLINE') : c.built ? K.B('OFFLINE', 'warning') : K.B('BUILDING', 'warning'));
      if (said(c.work_task)) badges.push(K.B(K.up(c.work_task), 'solid'));
      rows.push(K.kv('TYPE', K.structName(c.type_name)), K.kv('AMBIT', K.up(c.ambit || '—')), K.kv('HEALTH', num(c.health) == null ? '—' : K.num(c.health)));
      if (said(c.work_text)) rows.push(K.kv('WORK', K.up(c.work_text)));
      if (planetId || fleetId) { rows.push(K.kv('AT', K.link(planetId || fleetId, () => Dossier.open(planetId || fleetId)))); acts.push(['MAP', () => toMap(planetId || fleetId)]); }
    } else if (kind === 'fleet') {
      badges.push(c.away ? K.B('AWAY', 'warning') : K.B('HOME'));
      const at = said(c.location);
      rows.push(K.kv('AT', kindOf(at) ? K.link(at, () => Dossier.open(at)) : K.up(at || '—')), K.kv('STRUCTS', said(c.structs_text) || '—'));
      acts.push(['MAP', () => toMap(id)]);
    } else if (kind === 'substation') {
      const cap = num(c.capacity_mw), load = num(c.load_mw);
      rows.push(K.kv('POWER', cap == null ? '—' : K.watts(cap)), K.kv('IN USE', load == null ? '—' : K.watts(load)), K.kv('CONNECTIONS', num(c.connections) == null ? '—' : K.num(c.connections)));
      if (cap && load != null) rows.push(K.bar(load / cap * 100, load / cap >= 0.9 ? 'text-warning' : null));
      acts.push(['GRID', () => Shell.go('#energy/grid/' + encodeURIComponent(id))]);
    } else if (kind === 'provider') {
      const p = c.provider || {};
      badges.push(p.open ? K.B('OPEN') : K.B('CLOSED', 'warning'));
      rows.push(K.kv('RATE', num(p.rate_amount) == null ? '—' : K.num(p.rate_amount) + ' ' + K.up(p.denom_label || p.rate_denom || '')),
        K.kv('POWER', K.up([p.capacity_min_text, p.capacity_max_text].filter(said).join(' – ') || '—')),
        K.kv('FOR', K.up([p.duration_min_text, p.duration_max_text].filter(said).join(' – ') || '—')),
        said(c.policy) ? K.kv('ACCESS', K.up(c.policy)) : null);
      acts.push(['MARKET', () => Shell.go('#energy/market')]);
    } else {
      for (const r of Array.isArray(c.rows) ? c.rows.slice(0, 6) : []) if (r && said(r.label)) rows.push(K.kv(K.up(r.label), K.up(r.value)));
    }
    if (ownerId) { rows.unshift(ownerRow('OWNER', ownerId, said(o && o.name))); acts.push(['OWNER', () => Dossier.open(ownerId)]); }
    if (o && said(o.pfp_attrs) && !hidden()) ui.mark(face(o.pfp_attrs, 36));
    ui.badges(badges);
    ui.body.replaceChildren(K.sec(K.up(kind), ...rows, rows.length ? null : K.empty('NO READINGS')));
    ui.acts(acts);
  }

  const Dossier = { open: show, close() { if (open) open.close(); }, kindOf };
  window.Dossier = Dossier;
  if (Shell) Shell.dossier = id => Dossier.open(id);
})();
