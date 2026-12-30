/* Structs Desktop — comms commands: what "/" can do from the message box, and what a command's words mean (a player, a
 * planet, someone in this room). Nothing signs from a command alone: every chain act opens its own ticket.
 * → window.CommsCommands(h) = { list(repaint), run(text) }; h is the conversation it speaks for:
 *   { room, target, comp, cards, guild, net, actor, nav, alive(), own(), msgs(), submit(text, kind), note(text), help(),
 *     ping(kind, id, note), shared(result, posted), onRoom(room, why), onSpeakAs(key) } */
(function () {
  'use strict';
  const K = window.Kit, S = window.ConsoleServices, Shell = window.Shell, C = window.Comms;
  const { ANY_ID, COMMANDS, PING_WORD, PLAYER_ID, clean, commandOf, enc, hide, hub, identities, learnAll, memberTicket, memo, mineId, nameOf, personSaid, planetSaid, playerNames, refsFor, roomHash, roomName, say } = window.Comms;

  window.CommsCommands = h => {
    const { guild, net, actor, nav, alive } = h;
    /* ── The line is also the command line ──────────────────────────────────────────────────────────────────────────
       What the palette offers here (COMMANDS `when`): the room's levels, your guild's levers and your rally right are
       read once a minute, the palette painted again when they land. */
    const perm = { at: 0, busy: null, kick: null, ban: null, gid: null, ginvite: false, gkick: false, rally: false, cmd: null };
    function readPerms() {
      const room = h.room;
      if (perm.busy || Date.now() - perm.at < 60000) return perm.busy;
      const r = room;
      perm.busy = Promise.all([
        r && r.joined && r.section !== 'direct' ? memo('roles:' + guild + r.room_id, 30000, () => S.commsRoles(guild, r.room_id)) : null,
        memo('account', 60000, () => S.accountContext()),
      ]).then(([roles, acct]) => {
        if (roles && r) {
          const lv = roles.levels || {}, users = lv.users || {}, base = Number(lv.users_default) || 0;
          const mine = actor && users[actor] != null ? Number(users[actor]) : r.my_power != null ? Number(r.my_power) : base;
          perm.kick = mine >= (lv.kick != null ? Number(lv.kick) : 50); perm.ban = mine >= (lv.ban != null ? Number(lv.ban) : 50);
        }
        const gid = acct && /^0-\d{1,9}$/.test(acct.guild_id || '') ? acct.guild_id : null;
        perm.gid = gid;
        if (!gid) return null;
        return Promise.all([memo('levers:' + gid, 60000, () => S.guildOverview(gid)), memo('cmd:' + gid, 15000, () => S.guildCommand(gid))]).then(([ov, cmd]) => {
          const lev = (ov && ov.levers) || {};
          perm.ginvite = !!(lev.invite && lev.invite.ok === true); perm.gkick = !!(lev.kick && lev.kick.ok === true);
          perm.cmd = cmd || null; perm.rally = !!(cmd && cmd.me && cmd.me.rights && cmd.me.rights.rally === true && cmd.rally_room_id);
        });
      }).catch(() => {}).then(() => { perm.at = Date.now(); perm.busy = null; });
      return perm.busy;
    }
    function commandList(repaint) {
      const room = h.room, joined = !!(room && room.joined);
      if (h.target.unavailable) return [];
      if (repaint) { const p = readPerms(); if (p) p.then(() => { if (alive()) repaint(); }); }
      const here = joined, direct = !!(room && room.section === 'direct'), my = Number(room && room.my_power) || 0;
      /* (A ping is a room's: the head has no PING in a direct conversation, and neither has the palette.) */
      const ok = { leave: here, joined: here, ping: here && !direct, pin: here && room.can_pin_messages === true,
        kick: here && !direct && (perm.kick != null ? perm.kick : my >= 50), ban: here && !direct && (perm.ban != null ? perm.ban : my >= 50),
        guild: !!perm.gid || !!(hub.me && /^0-\d{1,9}$/.test(hub.me.guild_id || '')), rally: perm.rally, ginvite: perm.ginvite, gkick: perm.gkick };
      return COMMANDS.filter(x => !x.when || ok[x.when]);
    }
    /* A player a command names: an id, a name this window has seen, else the directory's exact match. → {id, name} */
    const directPid = () => { const room = h.room, t = h.target; return (room && room.section === 'direct' && PLAYER_ID.test(room.player_id || '') ? room.player_id : PLAYER_ID.test(t.playerId || '') ? t.playerId : null); };
    async function playerArg(word, orHere) {
      const room = h.room;
      const w = String(word || '').replace(/^@/, '').trim();
      if (!w) { const d = orHere && directPid(); if (d) return { id: d, name: personSaid(d) }; throw Error('Name a player.'); }
      if (PLAYER_ID.test(w)) return { id: w, name: playerNames.get(w) || ((hub.refs.get(w) || {}).card || {}).title || w };
      const low = w.toLowerCase();
      for (const [pid, n] of playerNames) if (String(n).toLowerCase() === low) return { id: pid, name: n };
      const seen = hide.byName.get(low);
      if (PLAYER_ID.test(seen || '')) return { id: seen, name: w };
      /* Then the people this window already shows: the direct conversations on the rail, the cards read here (a
         chip's title), this room's members — before the directory, which searches your guild's server only. */
      const dm = hub.rooms.find(r2 => r2 && r2.section === 'direct' && PLAYER_ID.test(r2.player_id || '') && String(r2.name || '').toLowerCase() === low);
      if (dm) return { id: dm.player_id, name: dm.name };
      for (const [id, ref] of hub.refs) if (PLAYER_ID.test(id) && ref && ref.card && String(ref.card.title || '').toLowerCase() === low) return { id, name: ref.card.title };
      if (room && room.joined) {
        const mem = await memo('members:' + guild + room.room_id, 30000, () => S.commsMembers(guild, room.room_id));
        const hit0 = ((mem && mem.members) || []).find(m2 => PLAYER_ID.test(m2.player_id || '') && String(m2.name || '').toLowerCase() === low);
        if (hit0) return { id: hit0.player_id, name: hit0.name };
      }
      const r = await S.people(guild, w), hit = ((r && r.people) || []).find(p => String(p.username || p.name || '').toLowerCase() === low);
      if (!hit) throw Error('No player named ' + w + '.');
      learnAll([hit]);
      return { id: hit.player_id, name: hit.username || hit.name || w };
    }
    /* A planet a command names: an id, a planet named here, a player (their planet); none named: this room's planet or
       the one attached. */
    async function planetArg(word) {
      const w = String(word || '').trim();
      if (!w) { const id = [h.own()].concat(h.comp.attached()).find(x => /^2-\d{1,9}$/.test(x || '')); if (id) return id; throw Error('Name a planet.'); }
      if (/^2-\d{1,9}$/.test(w)) return w;
      const low = w.toLowerCase();
      for (const [id, ref] of hub.refs) if (/^2-\d{1,9}$/.test(id) && ref && ref.card && String(planetSaid(id, ref.card.planet_name) || '').toLowerCase() === low) return id;
      const p = await playerArg(w).catch(() => null);
      if (!p) throw Error('No planet named ' + w + '.');
      await refsFor([p.id]);
      const c = (hub.refs.get(p.id) || {}).card;
      if (c && /^2-\d{1,9}$/.test(c.planet_id || '')) return c.planet_id;
      throw Error(K.up(nameOf(p.name, p.id)) + ' has no planet.');
    }
    /* The one in this room a player is (their Matrix id from the room's members), for /kick and /ban. */
    async function memberOf(p) {
      const room = h.room;
      const mem = await memo('members:' + guild + room.room_id, 30000, () => S.commsMembers(guild, room.room_id));
      const them = ((mem && mem.members) || []).find(m => m.player_id === p.id && !m.is_self);
      if (!them || !them.user_id) throw Error(K.up(nameOf(p.name, p.id)) + ' is not in this channel.');
      return them;
    }
    async function command(text) {
      const room = h.room, comp = h.comp, cards = h.cards;
      const [word, ...rest] = text.split(/\s+/), arg = rest.join(' ').trim(), x = commandOf(word), c = x ? x.c : word.toLowerCase();
      try {
        if (x && x.when) await readPerms();
        if (x && !commandList().includes(x)) throw Error(K.up(x.c) + ' does not work here.');
        if (c === '/help') h.help();
        else if (c === '/me') {
          if (!arg) throw Error('Say what you do.');
          return void h.submit(arg, 'emote');
        } else if (c === '/dm') { const p = await playerArg(rest[0]); nav('#comms/dm/' + enc(p.id)); }
        else if (c === '/join') {
          if (!arg) throw Error('Name a channel.');
          const r = await S.commsBrowse(guild, arg.replace(/^#/, ''), null), q = arg.replace(/^#/, '').toLowerCase();
          const hit = ((r && r.rooms) || []).find(x2 => String(x2.name).toLowerCase() === q || String(x2.canonical_alias || '').toLowerCase().startsWith('#' + q + ':')) || ((r && r.rooms) || [])[0];
          if (!hit) throw Error('No room by that name.');
          hub.browsed.set(hit.room_id, hit); nav(roomHash(hit));
        } else if (c === '/leave') {
          const ok = await Shell.ticket({ title: 'Leave channel', verb: 'LEAVE', tone: 'destructive', rows: [['channel', roomName(room)]], sign: () => S.leaveRoom(guild, room.room_id, actor) });
          if (ok) nav('#comms');
        } else if (c === '/profile') { Shell.dossier(ANY_ID.test(rest[0] || '') ? rest[0] : (await playerArg(rest[0], true)).id); }
        else if (c === '/map') {
          let id = rest[0] || h.own() || '', struct = null;
          if (!ANY_ID.test(id)) id = await planetArg(rest[0]);
          if (/^5-\d{1,9}$/.test(id)) { await refsFor([id]); const sc = (hub.refs.get(id) || {}).card; struct = id; id = (sc && sc.planet_id) || ''; }
          else if (PLAYER_ID.test(id)) { await refsFor([id]); id = ((hub.refs.get(id) || {}).card || {}).planet_id || ''; }
          if (!/^(2|9)-\d{1,9}$/.test(id)) throw Error('That has no place on the map.');
          Shell.map(id, struct || undefined);
        } else if (c === '/search') { if (!arg) throw Error('Say what to search for.'); nav('#comms/search/' + enc(arg)); }
        else if (c === '/as') {
          if (!arg) return void comp.speak();
          const d = await identities(), low = arg.toLowerCase(), r = d.rows.filter(r2 => r2.send || r2.key === hub.key).find(r2 => (r2.pid && (r2.pid === arg || String(r2.name || '').toLowerCase() === low)) || (!r2.pid && ['you', 'me', String(hub.selfName || '').toLowerCase()].includes(low)));
          if (!r) throw Error('No identity named ' + arg + '.');
          if (h.onSpeakAs) h.onSpeakAs(r.key); else nav('#comms/identity');
        } else if (c === '/send') {
          /* /send PLAYER AMOUNT; in a direct conversation the amount alone sends to them. The Send ticket opens filled. */
          const grams = s0 => !!window.StructsUnits && window.StructsUnits.parseGrams(s0) != null;
          const first = rest[0] || '', solo = !!directPid() && (!first || (grams(first) && !PLAYER_ID.test(first)));
          const p = solo ? await playerArg('', true) : await playerArg(rest[0], true), amount = (solo ? rest : rest.slice(1)).join(' ').trim();
          if (p.id === mineId()) throw Error('That is you.');
          await window.CommsActs.send(p.id, p.name, amount || null, null, { alive });
        } else if (c === '/ping') {
          /* /ping raid 2-8812 a note · /ping raid a note (about what is attached, else this room's object) · /ping (pick). */
          const k = PING_WORD[(rest[0] || '').toLowerCase()] || null, from = k ? 1 : 0, typed = ANY_ID.test(rest[from] || '');
          h.ping(k, typed ? rest[from] : '', rest.slice(from + (typed ? 1 : 0)).join(' '));
        } else if (c === '/power') { const mw = window.CommsActs.watts(arg || ''); await window.CommsActs.askPower(mw > 0 ? mw : 0); }
        else if (c === '/rally') {
          const id = await planetArg(arg), gid = perm.gid, cmd = perm.cmd;
          if (!gid || !cmd || !window.ObjPages || typeof window.ObjPages.rallyTicket !== 'function') throw Error('You cannot rally from here.');
          await refsFor([id]);
          const card = (hub.refs.get(id) || {}).card, ownerId = card && card.owner && card.owner.id, shown = K.up(planetSaid(id, card && card.planet_name) || id);
          if ((cmd.rallies || []).some(r => r && !r.closed && r.rally && r.rally.raid && r.rally.raid.planet === id)) throw Error('A rally already covers ' + shown + '.');
          const roster = await memo('roster:' + gid, 30000, () => S.guildMembers(gid)), row = ((roster && roster.members) || []).find(m => m && m.player_id === ownerId);
          if (!row || !row.under_attack) throw Error('No raid on ' + shown + ' to rally to.');
          await window.ObjPages.rallyTicket(null, gid, cmd, Object.assign({}, row, { planet_id: id }), K.up(nameOf(card.owner.name || ownerId, ownerId)));
          perm.at = 0;
        } else if (c === '/challenge') { const p = await playerArg(rest[0], true); if (p.id === mineId()) throw Error('That is you.'); await S.challengePlayer(p.id); }
        else if (c === '/raid') {
          const id = await planetArg(arg);
          if (window.ObjPages && typeof window.ObjPages.raidTicket === 'function') await window.ObjPages.raidTicket(null, id); else Shell.map(id);
        } else if (c === '/report') {
          /* B2: your latest result (or the one naming that planet or player) posted as its card, as SHARE posts it: the
             result and its frame are the cards' (report / reportFor), posted as the ping ticket posts (a STATUS ping that
             lands as the raid's chip). Nothing is signed: it is a message. */
          if (!cards || typeof cards.report !== 'function') throw Error('Nothing to report yet.');
          const res = arg && typeof cards.reportFor === 'function' ? await cards.reportFor(arg) : await cards.report({ latest: true });
          if (!res || !res.frame) throw Error(arg ? 'No result naming ' + arg + '.' : 'Nothing to report yet.');
          const posted = await S.postObjectMessage({ network: net, room, current: alive, ping: res.frame });
          h.shared(res, posted);
        } else if (c === '/compact') { C.setDensity(C.density() === 'compact' ? 'cozy' : 'compact'); }
        else if (c === '/mute') {
          const r = await S.commsMute({ network: net, roomId: room.room_id, before: !!room.muted, muted: !room.muted });
          room.muted = r.muted; h.note(r.muted ? 'Muted.' : 'Unmuted.'); if (h.onRoom) h.onRoom(room, 'mute');
        } else if (c === '/pin') {
          const last = h.msgs().filter(m => !m.local && !m.gone && String(m.event_id).startsWith('$')).pop();
          if (!last) throw Error('Nothing to pin.');
          await S.commsModerate({ action: 'pin', guildId: guild, roomId: room.room_id, userId: actor, eventId: last.event_id, sender: last.sender, current: alive }).then(r => { if (Array.isArray(r.pinned)) room.pinned = r.pinned; if (h.onRoom) h.onRoom(room, 'pins'); });
          h.note('Pinned: ' + clean(last.body).slice(0, 60));
        } else if (c === '/unpin') {
          const id = (room.pinned || [])[(room.pinned || []).length - 1], m = id && h.msgs().find(x2 => x2.event_id === id);
          if (!id) throw Error('Nothing is pinned.');
          await S.commsModerate({ action: 'unpin', guildId: guild, roomId: room.room_id, userId: actor, eventId: id, sender: m ? m.sender : null, current: alive }).then(r => { if (Array.isArray(r.pinned)) room.pinned = r.pinned; if (h.onRoom) h.onRoom(room, 'pins'); });
          h.note('Unpinned' + (m ? ': ' + clean(m.body).slice(0, 60) : '.'));
        } else if (c === '/kick' || c === '/ban') {
          const p = await playerArg(rest[0]), them = await memberOf(p);
          await memberTicket(c.slice(1), guild, room, actor, them, K.up(nameOf(them.name || p.name, p.id)), rest.slice(1).join(' '));
        } else if (c === '/invite') { const p = await playerArg(rest[0], true); await window.CommsActs.invite(p.id, K.up(nameOf(p.name, p.id))); }
        else if (c === '/gkick') { const p = await playerArg(rest[0]); await window.CommsActs.guildKick(p.id, K.up(nameOf(p.name, p.id)), perm.gid); }
        else { if (h.back) h.back(text); throw Error('Unknown command ' + word + '. Try /help.'); }
      } catch (e) { if (alive()) h.note(say(e)); }
    }
    return { list: commandList, run: command };
  };
})();
