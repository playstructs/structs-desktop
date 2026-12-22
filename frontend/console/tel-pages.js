/* Structs.Tel — the window's pages, drawn on the conversation's screen: signing in, a channel you were invited to, a
 * channel's people and settings, a new message, finding a channel, the directory, search, who you speak as and the link
 * itself. Whatever cannot be undone goes through its ticket. → Tel.pages(win): each page(host, …) */
(function () {
  'use strict';
  const K = window.Kit, S = window.ConsoleServices, Shell = window.Shell, C = window.Comms, T = window.Tel;
  const { PLAYER_ID, clean, hub, identities, learnAll, listed, nameOf, phaseOf, presenceOf, roomHash, roomName, say, setHide, sideOf, watch, when, whoOf } = window.Comms;
  const { el, put, fill, box, verb, key, icon, face, meta, fig, name, words } = T;
  const enc = encodeURIComponent, card = id => (hub.refs.get(id) || {}).card || null;
  const roomUp = r => roomName(r).replace(/^#\s*/, '');
  const fact = (label, v, tone) => put(el('div', 'trow'), meta(label), v && v.nodeType ? v : fig(String(v), tone));
  const back = (text, go) => verb(text, go, { act: 'back' });
  const fail = (e, again) => T.trouble(say(e), again);
  const phase = (p, signed) => { const w = phaseOf(p, signed); return [w[0].toLowerCase(), { primary: 'you', warning: 'trouble', destructive: 'trouble' }[w[1]] || '']; };

  /* Two players may share a name: the id tells them apart, on hover. */
  const idHint = p => { const n = K.up(nameOf(p.username || p.player_id, p.player_id)); return C.hidden() || n === p.player_id ? n : n + ' \u00b7 ' + p.player_id; };

  T.pages = function (win) {
    const alive = () => win.ctx().alive(), refresh = () => win.ctx().refresh();
    /* A page: its tab, its main column and, where it has one, a second column beside it. */
    function page(host, text, acts, aside) {
      const main = el('div', 'main'), side = aside ? el('div', 'aside') : null;
      fill(host, put(el('header', 'tel-tab'), T.title(text), el('span', 'topic'), put(el('span', 'acts'), ...[].concat(acts || []))), put(el('div', 'tel-page' + (aside ? ' two' : '')), main, side));
      return { main, side };
    }
    /* A key whose act runs once at a time, its refusal said beside it. */
    function doing(text, tone, act, opts) {
      const status = el('span', 'tel-status'), k = key(text, tone, async () => {
        T.off(k.key); fill(status, T.loading((opts && opts.busy) || 'Working'));
        try { const done = await act(); if (status.isConnected) fill(status, typeof done === 'string' ? done : null); } catch (e) { if (status.isConnected) fill(status, el('span', 'trouble', say(e))); }
        T.off(k.key, false);
      }, opts);
      return { key: k, status };
    }
    const toggle = (text, on, act) => { const status = el('span', 'tel-status'), t = T.press(put(el('div', 'tel-check' + (on ? ' on' : '')), el('i'), words(text)), text, async () => { T.off(t); try { await act(!on); } catch (e) { fill(status, el('span', 'trouble', say(e))); T.off(t, false); } }); t.setAttribute('role', 'checkbox'); t.setAttribute('aria-checked', String(!!on)); return put(el('div'), t, status); };

    /* Nothing is said until the guild's chat service has signed you in. → true when it drew the page. */
    function gate(host) {
      const net = hub.net;
      if (net && net.logged_in) return false;
      const { main } = page(host, 'MESSAGES');
      if (!net) { put(main, T.empty('NO LINK', 'Your guild runs no chat service.')); return true; }
      const busy = net.state === 'connecting', go = doing('SIGN IN', 'you', async () => { await S.commsConnectionChange({ network: net, operator: hub.me && hub.me.player_id, action: 'connect' }); refresh(); }, { act: 'sign-in', busy: 'Establishing link' });
      const why = net.reason || (hub.status && hub.status.error) || '';
      put(main, busy ? put(el('div', 'tel-empty'), T.loading()) : T.empty(net.state === 'expired' ? 'LINK EXPIRED' : 'OFF THE LINE', why || 'Sign in to your guild\'s chat.', put(el('div', 'acts'), go.key, verb('CONNECTION', () => win.go('#comms/identity/connection')))), go.status);
      return true;
    }
    /* An invitation stands over the channel it is to. */
    function invitation(room) {
      const act = (action, text, busy, tone) => doing(text, tone, async () => { await S.commsRoomMembership({ network: hub.net, room, action }); if (!alive()) return; win.go(action === 'join' ? roomHash(room) : '#comms'); if (action === 'join') refresh(); }, { act: action, busy });
      const join = act('join', 'JOIN ' + roomUp(room), 'Joining', 'you'), no = act('decline', 'DECLINE', 'Declining', ''), n = put(el('div', 'tel-card you tel-invited'), put(el('div', 'body'), words(room.invited_by ? T.kw(T.cased(nameOf(room.invited_by)), '') : 'Someone', ' invited you to ', T.kw(T.cased(roomUp(room), true)), room.members ? '. ' + K.num(room.members) + (Number(room.members) === 1 ? ' member.' : ' members.') : '.'), put(el('div', 'foot'), join.key, verb('DECLINE', () => no.key.key.click(), { act: 'decline' })), join.status, no.status));
      n.dataset.invited = room.room_id; return n;
    }

    /* ── A channel: its people, and what you set for yourself ── */
    async function manage(host, room) {
      const guild = hub.key, net = hub.net, { main, side } = page(host, roomUp(room), [back('BACK TO THE CHANNEL', () => win.go(roomHash(room)))], true);
      fill(main, T.loading('Reading the channel'));
      let d; try { const [m, roles] = await Promise.all([S.commsMembers(guild, room.room_id), S.commsRoles(guild, room.room_id)]); d = { list: (m && m.members) || [], roles: roles || {} }; learnAll(d.list); } catch (e) { if (alive()) fill(main, fail(e, () => manage(host, room))); return; }
      if (!alive() || !main.isConnected) return;
      const lv = d.roles.levels || {}, users = lv.users || {}, base = Number(lv.users_default) || 0, power = m => (users[m.user_id] != null ? Number(users[m.user_id]) : base), mine = Number(room.my_power) || 0, can = (k, n) => mine >= (lv[k] != null ? Number(lv[k]) : n);
      const role = m => (power(m) >= 100 ? 'owner' : power(m) >= 50 ? 'moderator' : 'member'), on = m => !!m.presence && m.presence.state === 'online';
      const again = ok => { if (ok && alive()) manage(host, room); };
      const setRole = (m, level) => Shell.ticket({ title: level ? 'Promote' : 'Demote', verb: level ? 'PROMOTE' : 'DEMOTE', rows: [['who', nameOf(m.name, m.player_id)], ['channel', roomName(room)], ['becomes', level ? 'MODERATOR' : 'MEMBER', 'primary']], sign: () => S.commsRoleSet({ guildId: guild, roomId: room.room_id, userId: m.user_id, level, snapshot: { levels: lv, actor: d.roles.actor } }) }).then(again);
      const member = (m, action) => Shell.ticket({ title: action === 'kick' ? 'Remove from channel' : 'Ban from channel', verb: action === 'kick' ? 'REMOVE' : 'BAN', tone: 'destructive', rows: [['who', nameOf(m.name, m.player_id)], ['channel', roomName(room)]], sign: () => S.commsMembership({ guildId: guild, roomId: room.room_id, userId: m.user_id, action, actor: net.user_id }) }).then(again);
      const people = d.list.slice().sort((a, b) => power(b) - power(a) || (on(b) - on(a)) || String(a.name).localeCompare(String(b.name)));
      fill(main, T.sec('People', people.length), ...people.map(m => {
        const acts = [mine >= 100 && !m.is_self && power(m) < 100 ? verb(power(m) >= 50 ? 'DEMOTE' : 'PROMOTE', () => setRole(m, power(m) >= 50 ? 0 : 50), { label: (power(m) >= 50 ? 'Demote ' : 'Promote ') + nameOf(m.name, m.player_id) }) : null, can('kick', 50) && !m.is_self && power(m) < mine ? verb('REMOVE', () => member(m, 'kick'), { tone: 'trouble', label: 'Remove ' + nameOf(m.name, m.player_id) }) : null, can('ban', 50) && !m.is_self && power(m) < mine ? verb('BAN', () => member(m, 'ban'), { tone: 'trouble', label: 'Ban ' + nameOf(m.name, m.player_id) }) : null].filter(Boolean);
        const r = T.personRow(m.player_id, m.name, m.pfp_attrs, m.is_self ? 'you \u00b7 ' + role(m) : role(m) + (on(m) ? ' \u00b7 on the line' : ''), { self: m.is_self, away: hub.known && !on(m) && !m.is_self, room: () => room });
        r.dataset.member = m.user_id; return acts.length ? put(el('div', 'tel-line2'), r, ...acts) : r;
      }));
      const set = () => {
        const inv = T.field('Invite a player', '', () => {}, 'Player id, like 1-61'), go = doing('INVITE', 'you', async () => { const p = inv.field.value.trim(); if (!PLAYER_ID.test(p)) throw Error('Use an id like 1-61.'); await S.commsMembership({ guildId: guild, roomId: room.room_id, userId: '@' + p + ':' + String(net.user_id || '').split(':').slice(1).join(':'), action: 'invite', actor: net.user_id }); inv.field.value = ''; return 'Invited ' + p; }, { act: 'invite', busy: 'Inviting' });
        fill(side, can('invite', 0) ? [T.sec('Invite'), box('pad', inv, put(el('div', 'acts'), go.status, go.key))] : null, T.sec('For you'),
          box('pad', toggle('Muted', !!room.muted, async v => { const r = await S.commsMute({ network: net, roomId: room.room_id, before: !v, muted: v }); room.muted = r.muted; if (alive()) { set(); win.changed(); } }),
            toggle('Kept at the top', room.home_rank != null, async v => { const r = await S.commsRoomPin({ network: net, roomId: room.room_id, action: 'pin', pinned: v }); hub.rooms = r.rooms; room = hub.rooms.find(q => q.room_id === room.room_id) || room; if (alive()) { set(); win.changed(); } })),
          put(el('div', 'pad'), verb('LEAVE THE CHANNEL', () => Shell.ticket({ title: 'Leave channel', verb: 'LEAVE', tone: 'destructive', rows: [['channel', roomName(room)], ['people', K.num(d.list.length)]], sign: () => S.leaveRoom(guild, room.room_id, net.user_id) }).then(ok => { if (ok && alive()) win.go('#comms'); }), { tone: 'trouble', act: 'leave' })));
      };
      set();
    }

    /* ── A new message: to one player, or several (a group) ── */
    function create(host) {
      const guild = hub.key, net = hub.net, to = [], { main, side } = page(host, 'NEW MESSAGE', [back('BACK', () => win.go('#comms'))], true);
      const list = el('div'), find = T.field('To', '', v => search(v.trim()), 'Player or id'); let seq = 0, people = [];
      put(main, box('pad', find), list);
      function show() {
        fill(list, ...(people.length ? people.slice(0, 40).map(p => { const has = to.some(q => q.player_id === p.player_id), n = K.up(nameOf(p.username || p.player_id, p.player_id)), r = T.press(put(el('div', 'tel-row' + (has ? ' on' : '')), face(p.player_id, p.pfp_attrs, 24), T.cutName(n, T.personTone(p.player_id)), meta(has ? 'added' : C.hidden() ? '' : p.tag || '')), (has ? 'Remove ' : 'Add ') + n, () => { if (has) to.splice(to.findIndex(q => q.player_id === p.player_id), 1); else to.push(p); show(); draft(); }); r.title = idHint(p); r.setAttribute('aria-pressed', String(has)); r.dataset.pid = p.player_id; return r; }) : [T.empty('', 'Nobody by that name.')]));
      }
      function search(q) {
        const n = ++seq; if (!people.length) fill(list, T.loading('Finding players'));
        setTimeout(async () => { if (n !== seq || !alive()) return; try { const r = await S.people(guild, q); if (n !== seq || !alive()) return; people = ((r && r.people) || []).filter(p => q || p.replicant !== true); learnAll(people); show(); } catch (e) { if (n === seq && alive()) fill(list, fail(e, () => search(q))); } }, q ? 160 : 0);
      }
      let first = '', group = '';
      function draft() {
        if (!to.length) return fill(side, T.empty('', 'Pick who it goes to.'));
        const names = to.map(p => K.up(nameOf(p.username || p.player_id, p.player_id))), msg = T.field('Message', first, v => { first = v; }, 'Say something'), gn = T.field('Group name', group, v => { group = v; }, 'Group name');
        const go = doing(to.length > 1 ? 'SEND TO ' + to.length + ' PLAYERS' : 'SEND TO ' + names[0], 'you', async () => {
          const body = first.trim(); if (!body) throw Error('Write a message first.');
          let id; if (to.length === 1) id = (await S.commsDirect({ network: net, player: to[0].player_id }, alive)).room_id; else { const r = await S.group(guild, to.map(p => p.player_id), group.trim()); id = r && r.room_id; if (!id) throw Error('The group could not be confirmed.'); }
          await S.commsSend({ guildId: guild, roomId: id, userId: net.user_id, body }); if (alive()) win.go('#comms/' + enc(guild) + '/' + enc(id));
        }, { act: 'send', busy: 'Transmitting' });
        msg.field.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); go.key.key.click(); } });
        fill(side, T.sec('To', to.length), ...to.map((p, i) => put(el('div', 'tel-here'), face(p.player_id, p.pfp_attrs, 24), T.cutName(names[i], T.personTone(p.player_id)), T.menuMark('Remove ' + names[i], () => { to.splice(i, 1); show(); draft(); }, '\u2715'))), box('pad', to.length > 1 ? gn : null, msg, put(el('div', 'acts'), go.status, go.key)));
      }
      draft(); search(''); find.field.focus();
    }

    /* ── Finding a channel; opening one does not join it ── */
    function browse(host) {
      const guild = hub.key, { main, side } = page(host, 'FIND A CHANNEL', [back('BACK', () => win.go('#comms'))], true), tabs = el('div', 'tel-tabs'), out = el('div'); let server = null, query = '', servers = [], seq = 0;
      const find = T.field('Find a channel', '', v => { query = v.trim(); read(160); }, 'Channel name');
      put(main, box('pad', find, tabs), out);
      const chips = () => fill(tabs, ...servers.slice().sort((a, b) => !!b.mine - !!a.mine).map(s => verb(s.mine ? 'YOUR GUILD' : K.up(s.tag || s.name), () => { server = s.mine ? null : s.server; chips(); read(0); }, { on: s.mine ? !server : server === s.server })));
      function read(wait, since, had) {
        const n = ++seq; if (!since) fill(out, T.loading('Finding channels'));
        setTimeout(async () => {
          if (n !== seq || !alive()) return;
          try {
            const p = (await S.commsBrowse(guild, query, server, since || null)) || {}; if (n !== seq || !alive()) return;
            const rooms = (had || []).concat(p.rooms || []); if (p.directory_available === false) return fill(out, T.empty('', 'This server lists no channels.'));
            for (const r of p.rooms || []) hub.browsed.set(r.room_id, r);
            fill(out, ...(rooms.length ? rooms.map(r => { const live = hub.rooms.find(q => q.room_id === r.room_id) || r, st = live.joined ? 'joined' : live.invited ? 'invited' : '', row = T.press(put(el('div', 'tel-row'), T.mark(), T.cutName(roomUp(r)), meta([st, K.num(r.members) + (Number(r.members) === 1 ? ' member' : ' members')].filter(Boolean).join(' \u00b7 '))), roomUp(r) + ', ' + K.num(r.members) + ' members' + (st ? ', ' + st : ''), () => win.go(roomHash(r))); row.dataset.browse = r.room_id; return row; }) : [T.empty('', query ? 'No channel by that name.' : 'No channels listed.')]), p.next_batch ? box('pad', verb('MORE', () => read(0, p.next_batch, rooms))) : null);
          } catch (e) { if (n === seq && alive()) fill(out, fail(e, () => read(0))); }
        }, wait);
      }
      const inv = hub.rooms.filter(r => r.invited && !r.joined && listed(r));
      fill(side, T.sec('Invited', inv.length), ...(inv.length ? inv.map(invitation) : [box('pad', words('No invitations.'))]));
      S.commsServers().then(r => { if (alive()) { servers = (r && r.servers) || []; if (servers.length > 1) chips(); } }).catch(() => {});
      read(0); find.field.focus();
    }

    /* ── The directory: on the line first, then guild-mates, then everyone ── */
    function people(host, shown) {
      const guild = hub.key, { main, side } = page(host, 'DIRECTORY', [back('BACK', () => win.go('#comms'))], !!shown), tabs = el('div', 'tel-tabs'), out = el('div'); let query = '', only = 'all', bots = false, all = [], total = null, seq = 0, n = 60, again = null;
      const mine = () => (hub.me && hub.me.guild_id) || String(guild || '').split('#')[0], order = p => [p.replicant === true, presenceOf(p.player_id) === 'here' ? 0 : presenceOf(p.player_id) === 'away' ? 1 : 2, p.guild_id !== mine(), !p.username].map(Number);
      const find = T.field('Find a player', '', v => { query = v.trim(); n = 60; read(160); }, 'Player or id'); put(main, box('pad', find, tabs), out);
      function show() {
        fill(tabs, ...[['all', 'EVERYONE'], ['guild', 'YOUR GUILD']].concat(hub.known ? [['here', 'ON THE LINE']] : []).map(([k, t]) => verb(t, () => { only = k; n = 60; show(); }, { on: only === k })), all.some(p => typeof p.replicant === 'boolean') ? verb('REPLICANTS', () => { bots = !bots; show(); }, { on: bots }) : null);
        const list = all.map((p, i) => [p, order(p), i]).filter(([p]) => (bots || query || p.replicant !== true) && (only === 'all' || (only === 'guild' ? p.guild_id === mine() : presenceOf(p.player_id) === 'here'))).sort((a, b) => { for (let k = 0; k < 4; k++) if (a[1][k] !== b[1][k]) return a[1][k] - b[1][k]; return a[2] - b[2]; }).map(q => q[0]);
        const of = !query && only === 'all' && total > all.length ? K.num(list.length) + ' of ' + K.num(total) : K.num(list.length);
        fill(out, T.sec(query ? 'Found' : 'Players', of), ...(list.length ? list.slice(0, n).map(p => { const r = T.personRow(p.player_id, p.username || p.player_id, p.pfp_attrs, [C.hidden() ? '' : p.tag || '', p.replicant === true ? 'replicant' : '', T.seenText(p.player_id)].filter(Boolean).join(' \u00b7 '), {}); r.dataset.pid = p.player_id; r.title = idHint(p); return r; }) : [T.empty('', query ? 'Nobody by that name.' : only === 'here' ? 'Nobody on the line.' : 'Nobody listed.')]), list.length > n ? box('pad', verb('MORE', () => { n += 60; show(); })) : null);
      }
      function read(wait) { const q = ++seq; if (!all.length) fill(out, T.loading('Finding players')); setTimeout(async () => { if (q !== seq || !alive()) return; try { const r = await S.people(guild, query); if (q !== seq || !alive()) return; all = (r && r.people) || []; total = r && Number.isFinite(Number(r.total)) ? Number(r.total) : 0; learnAll(all); show(); if (again) again(); } catch (e) { if (q === seq && alive()) fill(out, fail(e, () => read(0))); } }, wait); }
      /* A player named in the address stands beside the list. */
      if (shown) again = T.profile(side, shown, '', null, () => put(el('div', 'acts'), verb('MESSAGE', () => win.go('#comms/dm/' + enc(shown)), { act: 'message', label: 'Message ' + T.knownName(shown) })), alive);
      win.ctx().cleanup(watch(k => { if (k === 'hub::presence' && all.length) show(); }, alive));
      read(0); find.field.focus();
    }

    /* ── Search ── */
    function search(host, given) {
      const guild = hub.key, { main } = page(host, 'SEARCH MESSAGES', [back('BACK', () => win.go('#comms'))]), out = el('div'); let query = given || '', hits = [], next = null, busy = false;
      const find = T.field('Search messages', query, () => {}, 'Words to find, then Enter'); find.field.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); query = find.field.value.trim(); hits = []; next = null; run(); } });
      put(main, box('pad', find), out);
      const where = h => { const r = hub.rooms.find(q => q.room_id === h.room_id); return r ? roomUp(r) : C.hidden() ? 'CHANNEL' : K.up(h.room_name || ''); };
      const marked = t => { const s = el('p'), low = t.toLowerCase(), q = query.toLowerCase(); let at = 0, i; while (q && (i = low.indexOf(q, at)) >= 0) { put(s, t.slice(at, i), el('mark', '', t.slice(i, i + q.length))); at = i + q.length; } return put(s, t.slice(at)); };
      function show(bad) {
        if (!query) return fill(out);
        fill(out, ...hits.map(h => { const m = h.message, said = m.sim ? ['Battle', m.sim.name, m.sim.difficulty].filter(Boolean).join(' \u00b7 ') : clean(m.body), n = T.press(put(el('div', 'tel-msg hit' + (m.self ? ' mine' : sideOf(m.player_id) === 'rival' ? ' rivalm' : '')), face(m.player_id, m.pfp_attrs, 40), put(el('div', 'said'), put(el('div', 'who'), name(K.up(whoOf(m))), meta(where(h) + ' \u00b7 ' + when(m.ts).toLowerCase())), marked(said.slice(0, 320)))), K.up(whoOf(m)) + ' in ' + where(h), () => win.go('#comms/' + enc(guild) + '/' + enc(h.room_id) + '/event/' + enc(m.event_id))); n.dataset.hit = m.event_id; return n; }),
          busy ? T.loading('Searching') : bad ? fail(bad, run) : !hits.length ? T.empty('', 'Nothing found.') : box('pad', meta(K.num(hits.length) + ' found'), next ? verb('MORE', run) : null));
      }
      async function run() { if (!query || busy) return; busy = true; show(); let bad = null; try { const p = (await S.commsSearch(guild, null, query, next, hub.net.user_id)) || {}; if (!alive()) return; hits = hits.concat(p.hits || []); next = p.next_batch || null; learnAll(hits.map(h => h.message)); } catch (e) { bad = e; } if (!alive()) return; busy = false; show(bad); }
      if (query) run(); find.field.focus();
    }

    /* ── Who you speak as ── */
    async function identity(host) {
      const net = hub.net, me = (hub.me && hub.me.player_id) || '', { main, side } = page(host, 'IDENTITY', [back('BACK', () => win.go('#comms'))], true), status = el('div', 'tel-status');
      fill(main, T.loading('Reading identities'));
      let d; try { d = await identities(); } catch (e) { if (alive()) fill(main, fail(e, () => identity(host))); return; } if (!alive() || !main.isConnected) return;
      const own = async pid => { fill(status, T.loading('Opening')); try { await S.openReplicantChat(pid); fill(status); } catch (e) { fill(status, el('span', 'trouble', say(e))); } }, add = T.field('Replicant id', '', () => {}, 'Replicant id');
      fill(main, T.sec('Speak as', d.rows.filter(r => r.send).length + (d.total ? ' of ' + K.num(d.total) : '') + ' signed in'), ...d.rows.map(r => {
        const on = r.key === hub.key, p = phase(r.phase, !!r.user || r.send), n = put(el('div', 'tel-line2'), put(el('div', 'tel-here'), face(r.pid || me, null, 24), T.cutName(K.up(r.pid ? r.name : (hub.me && hub.me.name) || 'YOU'), on ? 'you' : ''), meta((r.pid ? 'replicant' : 'you') + ' \u00b7 ' + (on && r.send ? 'speaking' : p[0]), on && r.send ? '' : p[1])), on ? null : r.send ? verb('SPEAK AS', () => win.speakAs(r.key)) : r.pid ? verb('OPEN', () => own(r.pid)) : verb('CONNECTION', () => win.go('#comms/identity/connection')));
        n.dataset.identity = r.key; return n;
      }), box('pad', add, put(el('div', 'acts'), verb('OPEN IN ITS OWN WINDOW', () => own(add.field.value.trim()))), status));
      const muted = hub.rooms.filter(r => r.muted && r.joined && listed(r)), p = phase(net.state, !!net.user_id), again = () => identity(host);
      fill(side, T.sec('Link'), box('pad', fact('State', p[0], p[1]), fact('Guild', K.up(net.guild_name || '\u2014')), fact('Channels', K.num(hub.rooms.filter(r => r.joined && listed(r)).length)), put(el('div', 'acts'), verb('CONNECTION', () => win.go('#comms/identity/connection')))),
        T.sec('Shown'), box('pad', hub.sharing == null ? null : toggle('Show I am on the line', !!hub.sharing, async v => { const r = await S.statusSharing(hub.key, v); hub.sharing = !!(r && r.enabled); if (alive()) again(); }), toggle('Hide names', C.hidden(), async v => { setHide(v); })),
        T.sec('Muted', muted.length), ...muted.map(r => put(el('div', 'tel-line2'), put(el('div', 'tel-here'), T.cutName(roomUp(r))), verb('UNMUTE', async () => { try { await S.commsMute({ network: net, roomId: r.room_id, before: true, muted: false }); r.muted = false; if (alive()) { again(); win.changed(); } } catch (e) { fill(status, el('span', 'trouble', say(e))); } }))));
    }
    /* ── The link to the chat service ── */
    function connection(host) {
      const net = hub.net, p = phase(net.state, !!net.user_id), { main, side } = page(host, 'CONNECTION', [back('IDENTITY', () => win.go('#comms/identity'))], true), steps = el('div'), table = el('div');
      const go = doing(net.logged_in ? 'RECONNECT' : 'SIGN IN', 'you', async () => { await S.commsConnectionChange({ network: net, operator: hub.me && hub.me.player_id, action: 'connect' }); if (alive()) refresh(); }, { act: 'connect', busy: 'Establishing link' }); if (net.state === 'connecting') T.off(go.key.key);
      const paint = () => { const s = hub.steps; fill(steps, ...(s && s.steps && s.steps.length ? [T.sec(s.connecting ? 'Signing in' : 'Last sign-in'), ...s.steps.map(q => box('pad', fact(q.label || q.key, { done: 'done', active: 'now', failed: 'refused', todo: 'waiting' }[q.state] || String(q.state), q.state === 'failed' || q.state === 'active' ? 'trouble' : ''))), s.error ? box('pad', el('span', 'trouble', s.error)) : null] : [])); };
      const why = net.reason || (hub.status && hub.status.error);
      put(main, T.sec('Link'), box('pad', fact('State', p[0], p[1]), fact('Since', net.since_ms ? K.ago(net.since_ms).toLowerCase() + ' ago' : '\u2014'), fact('In step', hub.health.ok === false ? 'stalled' : net.logged_in ? 'yes' : 'no', hub.health.ok === false ? 'trouble' : ''), net.next_try_ms ? fact('Next try', K.clock(Math.max(0, (net.next_try_ms - Date.now()) / 1000))) : null, why ? el('div', 'trouble', why) : null, put(el('div', 'acts'), go.status, go.key)), steps, table);
      fill(side, T.sec('Account'), box('pad', fact('Id', net.user_id || '\u2014'), fact('Guild', K.up(net.guild_name || '\u2014')), fact('Server', String(net.homeserver || '\u2014').replace(/^https?:\/\//, '').replace(/\/$/, ''))),
        net.logged_in ? box('pad', verb('SIGN OUT', () => Shell.ticket({ title: 'Sign out of messages', verb: 'SIGN OUT', tone: 'destructive', rows: [['account', net.user_id || '\u2014'], ['home', net.guild_name || '\u2014']], sign: () => S.commsConnectionChange({ network: net, operator: hub.me && hub.me.player_id, action: 'disconnect' }) }).then(ok => { if (ok && alive()) refresh(); }), { tone: 'trouble', act: 'sign-out' })) : null);
      paint(); identities().then(d => { if (alive()) fill(table, T.sec('Identities', d.rows.length), box('pad', ...d.rows.map(r => { const q = phase(r.phase, !!r.user || r.send); return fact(r.pid ? r.name : 'You', q[0] + (r.since ? ' \u00b7 ' + K.ago(r.since).toLowerCase() : ''), q[1]); }))); }).catch(() => {});
      win.ctx().cleanup(watch(k => { if (k === 'matrix::status') paint(); }, alive));
    }
    return { gate, invitation, manage, create, browse, people, search, identity, connection };
  };
})();
