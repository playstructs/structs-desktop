/* Battle Simulator — the people around a battle.
 *
 * A battle can come from somewhere: a challenge card's Play in Comms (a room
 * and a thread, with a ladder), a player's "Challenge to a battle" (a person
 * to send it to), or a live invite. Rust hands that over as a CONTEXT
 * (simulator.rs, `sim_take_context`); this file holds it, runs the live
 * match's protocol, and answers what the window draws for it — nodes built
 * with the desktop kit (console/kit.js) that simulator.js lays into its
 * panels:
 *
 *   setup    the Challenge panel in the Round's place — the battle's
 *            settings, who played and how, the last of the thread; both
 *            fleets fixed, because results only compare on the same battle.
 *            Live: the lobby — the two seats — and the match's talk.
 *   battle   the talk beside the map (and, popped out, the Map Viewer's own
 *            rail: `talk`); a live battle's facts; a draw offered and answered
 *   debrief  your run posts ITSELF into the thread when it is your best (the
 *            rule the player chose), said in the Result; any other run stays
 *            here. Live: the head-to-head.
 *
 * and, for any battle, "Post to…": a room or a DM from Comms; and "Play
 * live": the same rooms, to play a person instead of the computer. Nothing
 * here writes text into a room: Rust builds every message from the battle and
 * result codes (matrix_sim_post, matrix_sim_live_open); the only words that
 * leave are the ones a player types to the match.
 */
(function () {
  'use strict';
  window.SimSocial = function (api) {
    var cap = api.cap;
    var Code = window.StructsSimCode;

    function tauri() { return window.__TAURI__ && window.__TAURI__.core ? window.__TAURI__ : null; }
    function invoke(cmd, args) {
      var T = tauri();
      if (!T) return Promise.reject(new Error('Comms is not reachable from here'));
      return T.core.invoke(cmd, args || {});
    }
    function errText(e) { return String(e && e.message || e).replace(/^Error:\s*/, ''); }

    var ctx = null;          // { kind: 'challenge', guild_id, room_id, event_id, battle } | { kind: 'addressed', player_id, name, pfp_attrs }
    var view = null;         // matrix_sim_thread
    var viewError = null;
    var left = false;        // the fleets were opened for editing
    var lastAsk = 0;
    var post = null;         // the debrief's: { state: 'posting'|'posted'|'kept'|'undone'|'failed'|'edited'|'sending'|'sent', … }
    var lastRun = null;      // { config, result } of the debriefed run, for Try again / Send

    // ── what the battle is ───────────────────────────────────────────────
    function codeOf(config) { try { return Code.encode(api.shareConfig(config)); } catch (e) { return null; } }
    function isChallenge() { return !!(ctx && ctx.kind === 'challenge'); }
    function isLive() { return !!(ctx && ctx.kind === 'live'); }
    function locked() { return (isChallenge() && !left) || isLive(); }
    function matches(config) { return isChallenge() && !!config && codeOf(config) === ctx.battle; }
    function addressed() { return ctx && ctx.kind === 'addressed' ? ctx : null; }
    function battleName() {
      var f = view && view.frame;
      if (f && f.name) return f.name;
      var c = ctx && ctx.battle && Code.decode(ctx.battle);
      return c && c.seed ? cap(c.seed) : 'Battle';
    }

    // ── the context ──────────────────────────────────────────────────────
    function take() {
      return invoke('sim_take_context').then(function (c) { if (c) adopt(c); }).catch(function () {});
    }
    function adopt(c) {
      // What arrives takes the board: a live battle on it is left the way
      // Leave leaves one, and an open picker would name the old battle.
      quitLive();
      closePlay(); closePost();
      if (c.kind === 'challenge') {
        var cfg = Code.decode(c.battle);
        if (!cfg) { api.message('That challenge does not hold a battle.'); return; }
        ctx = c; left = false; view = null; viewError = null; post = null;
        api.loadChallenge(cfg);
        refresh(true);
      } else if (c.kind === 'addressed') {
        ctx = c; left = false; view = null; post = null;
        api.renderAll();
      } else if (c.kind === 'live') {
        adoptLive(c);
      }
    }
    /* Leaving keeps the battle on the board; it just stops being the challenge. */
    function leave() {
      quitLive();
      ctx = null; view = null; left = false; post = null; live = null; api.renderAll();
    }
    /* The other side hears a live battle end here — a forfeit mid-battle, a
     * lobby's invite withdrawn; after the battle too, so their debrief stops
     * saying Connected — and its match room closes. */
    function quitLive() {
      if (isLive() && live) sendFrame({ v: 1, kind: 'leave', forfeit: live.phase === 'battle' });
      if (isLive() && ctx.role === 'host' && live && live.phase === 'lobby') sendStatus({ state: 'cancelled' });
      closeMatch();
      stopDirect();
    }
    /* Done with a live battle that had a room of its own: leave it and
     * forget it, so it never sits in anyone's room list. A battle in a DM
     * played where the conversation already was, and stays. Rust refuses any
     * room that is not a match room; a window that closes without saying
     * goodbye is swept at the next sign-in. */
    function closeMatch() {
      if (!isLive() || !ctx.match_room || ctx.match_room === ctx.room_id) return;
      invoke('matrix_sim_live_close', { guildId: ctx.guild_id, roomId: ctx.match_room }).catch(function () {});
    }
    function unlock() { left = true; api.renderAll(); }
    function relock() {
      var cfg = ctx && Code.decode(ctx.battle);
      if (!cfg) return;
      left = false;
      api.loadChallenge(cfg);
    }

    function refresh(force) {
      if (!isChallenge()) return;
      if (!force && Date.now() - lastAsk < 10000) return;
      lastAsk = Date.now();
      var asked = ctx;
      invoke('matrix_sim_thread', { guildId: ctx.guild_id, roomId: ctx.room_id, eventId: ctx.event_id })
        .then(function (v) { if (ctx !== asked) return; view = v; viewError = null; renderPanels(); api.renderReady(); })
        .catch(function (e) { if (ctx !== asked) return; viewError = errText(e); renderPanels(); });
    }
    // The thread moves while you play: a reply, somebody else's best.
    (function listen() {
      var T = tauri();
      if (!T || !T.event || !T.event.listen) return;
      T.event.listen('matrix::timeline', function (e) {
        var p = e && e.payload;
        if (isChallenge() && p && p.room_id === ctx.room_id) { refresh(true); api.talkChanged(threadRoomId(), p.messages); }
        if (isLive() && p && p.room_id === ctx.match_room) { onMatchChat(p.messages || []); api.talkChanged(ctx.match_room, p.messages); }
      });
      T.event.listen('matrix::sim', function (e) {
        var p = e && e.payload;
        if (isLive() && p && p.room_id === ctx.match_room) onFrame(p);
      });
    })();
    setInterval(function () { if (isChallenge() && !document.hidden) refresh(false); }, 30000);

    // ── live ─────────────────────────────────────────────────────────────
    // A head-to-head battle in a match room (simulator-live.js, matrix sim.rs
    // Live). The host's simulator runs it; the guest's and every watcher's
    // replay its ticks. ctx: { kind: 'live', role: 'host'|'guest'|'watch',
    // guild_id, room_id (where the invite is), invite_event, match_room,
    // battle, block_ms, host, host_name, host_pfp, me }.
    var live = null;   // { phase: 'lobby'|'battle'|'over', guest, ready, lastGuest, link, remote, chat, expectUser }
    var GUEST_GONE_MS = 30000, PING_MS = 10000;
    // The battle as its code holds it. The match's block time rides apart,
    // in liveOpts: a 4 s config could never be shared or rematched again.
    function liveCfg() { return Code.decode(ctx.battle); }
    /* A frame to the other side: over the direct line when it is open
     * (simulator-rtc.js), through the room when it is not — and through the
     * room as well when someone else needs it. Each frame carries this
     * window's session id and a sequence number, so one that arrives both
     * ways is used once. */
    var SID = Math.random().toString(36).slice(2, 10);
    var seqOut = 0;
    function sendFrame(frame) {
      if (!isLive()) return Promise.resolve();
      frame.sid = SID; frame.seq = ++seqOut;
      var direct = !!(live && live.rtc && live.rtc.send(frame));
      if (direct && !mustRelay(frame)) return Promise.resolve();
      return relay(frame);
    }
    function relay(frame) {
      return invoke('matrix_sim_live_send', { guildId: ctx.guild_id, roomId: ctx.match_room, frame: frame })
        .catch(function (e) { api.message('Not sent — ' + errText(e)); });
    }
    function mustRelay(f) {
      // A battle's end is said both ways: it must not ride a line that may be
      // the very thing that is failing.
      if (f.kind === 'end' || f.kind === 'leave') return true;
      // Watchers follow a room battle through the room; a DM has none.
      return ctx.role === 'host' && ctx.match_room !== ctx.room_id && (f.kind === 'tick' || f.kind === 'start');
    }
    /* The direct line: the host offers once its guest is known, the guest
     * answers. Until it opens, and if it never does, the room carries it all. */
    function peer() { return ctx.role === 'host' ? (live.guest && live.guest.user) : ctx.host; }
    function startDirect() {
      if (!window.SimRTC || ctx.role === 'watch' || (live.rtc && live.rtc.state() !== 'closed')) return;
      var asked = ctx;
      live.rtc = window.SimRTC({
        iceServers: function () { return invoke('matrix_sim_ice', { guildId: ctx.guild_id }).then(function (r) { return (r && r.servers) || []; }); },
        signal: function (f) { if (ctx === asked) relay(f); },
        onFrame: function (f) { if (ctx === asked && live) onFrame({ frame: f, sender: peer() }); },
        onState: function () { if (ctx === asked) api.renderAll(); },
      });
      if (!live.rtc.supported()) { live.rtc = null; return; }
      if (ctx.role === 'host') live.rtc.start();
    }
    function stopDirect() { if (live && live.rtc) { live.rtc.close(); live.rtc = null; } }
    function sendStatus(frame) {
      if (!isLive() || !ctx.invite_event) return;
      frame.v = 1; frame.kind = 'status';
      invoke('matrix_sim_live_status', { guildId: ctx.guild_id, roomId: ctx.room_id, inviteEvent: ctx.invite_event, frame: frame }).catch(function () {});
    }
    function person(user) {
      return invoke('matrix_person', { userId: user }).catch(function () { return { user_id: user, name: user }; });
    }
    function adoptLive(c) {
      var cfg = Code.decode(c.battle);
      if (!cfg) { api.message('That live battle does not hold a battle.'); return; }
      ctx = c; left = false; view = null; viewError = null; post = null;
      if (chat) chat.input.value = '';
      live = { phase: 'lobby', guest: null, ready: { host: false, guest: false }, lastGuest: Date.now(), chat: [], seen: {}, rtc: null, expectUser: c.expect ? c.expect.user_id : null };
      if (c.role === 'guest') live.guest = { user: c.me, name: 'You' };
      // Your own seat wears your own face, as the other one does.
      if (c.role !== 'watch' && c.me) {
        var mine = live;
        person(c.me).then(function (pp) {
          if (live !== mine || !pp || !pp.player_id) return;
          live.me = { player_id: pp.player_id, pfp_attrs: pp.pfp_attrs || null };
          renderPanels();
        });
      }
      // The match's block time is the match's, not the layout's: it rides
      // in at the start (liveOpts) and never touches the setup board, whose
      // settings only know the battle code's own 2 s and 6 s.
      if (c.role === 'watch') {
        live.phase = 'battle';
        api.startLive(liveCfg(), liveOpts('watch'));
      } else {
        // A guest flies the other fleet: drawn on the left, as in the battle.
        api.loadChallenge(c.role === 'guest' ? api.swapped(cfg) : cfg);
      }
      if (c.role === 'guest') { startDirect(); sendFrame({ v: 1, kind: 'hello' }); }
      loadMatchChat();
      api.renderAll();
    }
    /* Host: open the battle to a player (their DM) or to a room (anyone
     * there). Answers whether it opened; a failure is said here. */
    var LIVE_MS = 4000;
    function openLive(target) {
      var code = codeOf(api.currentConfig());
      if (!code) { api.message('This battle cannot be played live.'); return Promise.resolve(false); }
      api.message('Opening a live battle…');
      return invoke('matrix_sim_live_open', { guildId: target.guildId || null, roomId: target.roomId || null, toPlayer: target.toPlayer || null, battle: code, blockMs: LIVE_MS })
        .then(function (r) {
          adopt({ kind: 'live', role: 'host', guild_id: r.guild_id, room_id: r.room_id, invite_event: r.invite_event, match_room: r.match_room,
            battle: code, block_ms: r.block_ms, host: r.me, me: r.me, host_name: 'You', expect: r.guest || null, target: target });
          api.message(r.guest ? 'Invited ' + r.guest.name + '.' : 'Posted. The first to accept plays.');
          return true;
        })
        .catch(function (e) { api.message('Not opened — ' + errText(e)); return false; });
    }
    function liveOpts(role) {
      return {
        role: role,
        blockMs: ctx.block_ms || LIVE_MS,
        host: { name: ctx.role === 'host' ? 'You' : ctx.host_name, pfp: ctx.host_pfp || null },
        guest: live.guest ? { name: live.guest.name, pfp: live.guest.pfp_attrs || null } : { name: 'Guest', pfp: null },
        send: sendFrame,
        attach: function (h) { live.link = window.SimLive.HostLink(h, sendFrame); },
        remote: function (r) { live.remote = r; },
      };
    }
    function opponentName() {
      if (!isLive()) return null;
      // Before they arrive, the one it was opened for (a DM invite) has a name.
      if (ctx.role === 'host') return live.guest ? live.guest.name : (ctx.expect && ctx.expect.name) || 'Guest';
      if (ctx.role === 'guest') return ctx.host_name;
      return null;
    }
    /* The header's button in a live lobby: Ready, and back. */
    function onStart() {
      if (!isLive()) return false;
      if (live.phase !== 'lobby' || ctx.role === 'watch') return true;
      var mine = ctx.role === 'host' ? 'host' : 'guest';
      live.ready[mine] = !live.ready[mine];
      sendFrame({ v: 1, kind: 'ready', ready: live.ready[mine] });
      maybeBegin();
      api.renderAll();
      return true;
    }
    function maybeBegin() {
      if (ctx.role !== 'host' || live.phase !== 'lobby' || !live.guest || !live.ready.host || !live.ready.guest) return;
      live.phase = 'battle';
      sendFrame({ v: 1, kind: 'start', battle: ctx.battle, block_ms: ctx.block_ms });
      sendStatus({ state: 'live', guest: live.guest.user });
      api.startLive(liveCfg(), liveOpts('host'));
    }
    function onFrame(p) {
      var f = p.frame || {}, from = p.sender;
      if (!from || from === ctx.me) return;   // our own, echoed back by sync
      // The same frame by both paths: the first one counts. Only an exact
      // repeat is dropped — while the line opens, a room frame can arrive
      // after a newer direct one and still be news (a move, a ready). A tick
      // older than one already shown is the exception: replaying it would
      // wind the board back.
      if (typeof f.sid === 'string' && typeof f.seq === 'number') {
        var key = from + ' ' + f.sid;
        var seen = live.seen[key] || (live.seen[key] = { ids: {}, tick: 0 });
        if (seen.ids[f.seq]) return;
        seen.ids[f.seq] = 1;
        if (f.kind === 'tick') { if (f.seq < seen.tick) return; seen.tick = f.seq; }
      }
      // The direct line's handshake, from the one person it is with.
      if (f.kind === 'rtc') { if (live.rtc && from === peer()) live.rtc.signal(f); return; }
      var now = Date.now();
      if (from === peer()) live.lastPeer = now;
      if (ctx.role === 'host') {
        if (f.kind === 'hello') {
          if (live.phase !== 'lobby' || (live.guest && live.guest.user !== from) || (live.expectUser && from !== live.expectUser)) return;
          live.guest = { user: from, name: '…' };
          live.lastGuest = now;
          person(from).then(function (pp) {
            if (!live || !live.guest || live.guest.user !== from) return;
            live.guest.name = pp.name || from; live.guest.pfp_attrs = pp.pfp_attrs || null; live.guest.player_id = pp.player_id || null;
            api.renderAll();
          });
          sendStatus({ state: 'lobby', guest: from });
          // A guest that says hello again is a fresh window: a fresh line.
          stopDirect();
          startDirect();
          // Late joiner: tell them where we stand.
          if (live.ready.host) sendFrame({ v: 1, kind: 'ready', ready: true });
          api.renderAll();
          return;
        }
        if (!live.guest || from !== live.guest.user) return;   // a watcher has no say
        live.lastGuest = now;
        if (f.kind === 'ready') { live.ready.guest = f.ready !== false; maybeBegin(); api.renderAll(); }
        else if (f.kind === 'draw') onDraw(f);
        else if (f.kind === 'move' && live.link) live.link.move(f);
        else if (f.kind === 'leave') guestLeft(f);
        return;
      }
      if (from !== ctx.host) return;   // only the host runs the battle
      if (f.kind === 'draw') { if (ctx.role === 'guest') onDraw(f); return; }
      if (f.kind === 'ready') { live.ready.host = f.ready !== false; api.renderAll(); }
      else if (f.kind === 'start' && ctx.role === 'guest' && live.phase === 'lobby') { live.phase = 'battle'; api.startLive(liveCfg(), liveOpts('guest')); }
      else if (f.kind === 'tick') {
        if (!live.remote && ctx.role === 'guest' && live.phase === 'lobby') { live.phase = 'battle'; api.startLive(liveCfg(), liveOpts('guest')); }
        if (live.remote) live.remote.tick(f);
      }
      else if (f.kind === 'end') { if (live.remote) live.remote.end(f); live.phase = 'over'; api.renderAll(); }
      else if (f.kind === 'leave') {
        if (live.phase === 'lobby') { api.message(ctx.host_name + ' left.'); live.phase = 'over'; api.renderAll(); }
        else if (live.remote && !live.remote.finished) live.remote.end({ winner: ctx.role === 'guest' ? 'guest' : 'draw', gone: true });
        else if (live.phase === 'over') { live.peerGone = true; api.renderReady(); }
      }
    }
    function guestLeft(f) {
      if (live.phase === 'lobby') {
        live.guest = null; live.ready.guest = false;
        stopDirect();
        sendStatus({ state: 'lobby' });
        api.renderAll();
        return;
      }
      if (live.phase === 'battle') api.concede(!!f.gone);
      else if (live.phase === 'over') { live.peerGone = true; api.renderReady(); }
    }
    // The guest says it is still there; the host notices when it is not.
    // After the battle both sides say so, while the debrief offers a rematch.
    setInterval(function () {
      if (!isLive() || !live) return;
      if (live.phase === 'over' && ctx.role !== 'watch' && !live.peerGone) { sendFrame({ v: 1, kind: 'ping' }); api.renderReady(); return; }
      if (live.phase !== 'battle') return;
      if (ctx.role === 'guest') sendFrame({ v: 1, kind: 'ping' });
      if (ctx.role === 'host' && Date.now() - live.lastGuest > GUEST_GONE_MS) guestLeft({ gone: true });
    }, PING_MS / 2);
    /* How the other side is doing, for the battle bar. */
    function connection() {
      if (!isLive() || !live) return null;
      // The debrief: connected while the other side still answers.
      if (live.phase === 'over') {
        if (ctx.role === 'watch' || live.peerGone || !live.lastPeer) return null;
        return Date.now() - live.lastPeer <= PING_MS * 1.5 ? { state: 'ok', text: linkText() } : null;
      }
      if (live.phase !== 'battle') return null;
      // Over is over: a host that stopped ticking after the end is not lagging.
      if (live.remote && live.remote.finished) return null;
      var blockMs = ctx.block_ms || 4000;
      if (ctx.role === 'host') {
        var quiet = Date.now() - live.lastGuest;
        return quiet > GUEST_GONE_MS * 0.5 ? { state: 'bad', text: 'Gone · forfeits in ' + Math.max(0, Math.ceil((GUEST_GONE_MS - quiet) / 1000)) + ' s' }
          : quiet > PING_MS * 1.5 ? { state: 'warn', text: 'Lagging' } : { state: 'ok', text: linkText() };
      }
      var lag = live.remote ? live.remote.lag(blockMs) : 0;
      return lag >= 5 ? { state: 'bad', text: 'Host not answering' } : lag >= 2 ? { state: 'warn', text: 'Lagging · ' + lag + ' blocks' } : { state: 'ok', text: linkText() };
    }
    function linkText() { return live.rtc && live.rtc.state() === 'open' ? 'Direct' : 'Connected';
    }
    // The match room's own talk. Players hear each other; a watcher's lines
    // reach the players after the battle, so nobody is coached mid-fight.
    function loadMatchChat() {
      if (!isLive()) return;
      var asked = ctx;
      invoke('matrix_timeline', { guildId: ctx.guild_id, roomId: ctx.match_room, limit: 40 })
        .then(function (t) { if (ctx !== asked) return; live.chat = []; onMatchChat((t && t.messages) || []); })
        .catch(function () {});
    }
    function onMatchChat(list) {
      list.forEach(function (m) {
        if (!m || m.sim || (m.kind !== 'text' && m.kind !== 'emote')) return;
        if (live.chat.some(function (x) { return x.event_id === m.event_id; })) return;
        live.chat.push({ event_id: m.event_id, sender: m.sender, name: m.sender_name, body: m.body, ts: m.ts, self: !!m.self });
      });
      live.chat = live.chat.slice(-60);
      renderPanels();
    }
    function players() { return [ctx.host, live.guest && live.guest.user].filter(Boolean); }
    function audible(m) {
      if (ctx.role === 'watch' || live.phase !== 'battle') return true;
      return players().indexOf(m.sender) !== -1 || m.self;
    }

    // ── the panel ────────────────────────────────────────────────────────
    function me() { return view && view.me; }
    function myEntry() { var m = me(); return ((view && view.ladder) || []).filter(function (e) { return e.sender === m; })[0] || null; }
    function myId() { return (ctx && ctx.me) || (view && view.me) || null; }
    function runs(n) { return n + (n === 1 ? ' run' : ' runs'); }
    /* A message's clock, as the Comms rows give it: hours and minutes. */
    function clock(ts) {
      if (!ts) return null;
      var d = new Date(Number(ts));
      if (isNaN(d.getTime())) return null;
      return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    }

    /* The conversation the Map Viewer's own Comms rail shows beside the
     * battle (raidview-comms.js, sim mode; simulator.js answers its calls):
     * a live battle's room — the DM it was played in, or its match room — or
     * the challenge's thread. Null when the battle has nobody to talk to. */
    function threadRoomId() { return 'sim-thread:' + (ctx && ctx.event_id); }
    function talkable(m) { return !!m && !m.sim && (m.kind === 'text' || m.kind === 'emote'); }
    function talk() {
      if (isLive()) {
        var who = opponentName();
        var topic = battleName() + (who ? ' · with ' + who : ' · live');
        return {
          room: { room_id: ctx.match_room, guild_id: ctx.guild_id, topic: topic, empty: 'Nothing has been said yet.' },
          timeline: function () {
            return invoke('matrix_timeline', { guildId: ctx.guild_id, roomId: ctx.match_room, limit: 40 }).then(function (t) {
              var r = (t && t.room) || {};
              return { room: { name: r.name || '', topic: topic }, messages: ((t && t.messages) || []).filter(function (m) { return talkable(m) && audible(m); }) };
            });
          },
          send: function (body, msgtype) { return invoke('matrix_send', { guildId: ctx.guild_id, roomId: ctx.match_room, body: body, msgtype: msgtype }); },
        };
      }
      // The challenge's own battle: locked to it, and — once one has run —
      // the run is that battle.
      if (isChallenge() && !left && (!api.initial() || matches(api.initial()))) {
        var asked = ctx;
        var title = battleName() + ' · thread';
        return {
          room: { room_id: threadRoomId(), guild_id: ctx.guild_id, topic: title, empty: 'Nobody has replied yet.' },
          timeline: function () {
            return invoke('matrix_sim_thread', { guildId: asked.guild_id, roomId: asked.room_id, eventId: asked.event_id }).then(function (v) {
              if (ctx === asked) { view = v; renderPanels(); }
              return { room: { name: (v && v.room_name) || '', topic: title }, messages: ((v && v.replies) || []).map(function (r) {
                return { kind: 'text', event_id: r.event_id, sender: r.sender, sender_name: r.name, sender_tag: r.tag || null,
                  player_id: r.player_id || null, body: String(r.body || ''), ts: r.ts, self: !!r.self };
              }) };
            });
          },
          // Plain text into the thread; the rail has already turned `/me` into
          // an emote, which a thread reply does not carry.
          send: function (body) {
            return invoke('matrix_sim_reply', { guildId: asked.guild_id, roomId: asked.room_id, eventId: asked.event_id, body: body });
          },
        };
      }
      return null;
    }

    // ── drawing (console/kit.js) ─────────────────────────────────────────
    // Nothing here holds a place in the page: each builder answers the nodes
    // for what the round is NOW, and simulator.js lays them into its panels.
    var K = window.Kit, up = K.up;
    function renderPanels() { api.renderAll(); }
    function renderPost() { api.renderAll(); }
    var LEVEL_WORD = { easy: 'EASY', difficult: 'DIFFICULT', hard: 'HARD' };
    function named(text, tone) { var n = K.L(up(text), tone); n.classList.add('el'); n.title = String(text); return n; }

    /* Who played it, best first. Your own run reads You. */
    function ladderRows(max, fresh) {
      var lad = (view && view.ladder) || [], m = me();
      var rows = lad.slice(0, max).map(function (e) {
        var o = e.outcome || {}, mine = e.sender === m;
        var tone = o.winner === 'player' ? 'primary' : o.winner === 'draw' ? 'warning' : 'destructive';
        var r = K.tight(K.L(String(e.rank), 'hint'), named(mine ? 'You' : e.name || e.sender || '', mine ? 'primary' : ''), K.sp(), K.L(up(o.verdict || ''), tone), K.L(o.time || '—', tone));
        r.classList.add('sim-run');
        if (mine) { r.classList.add('sx-on'); r.title = String(e.name || ''); }
        if (mine && fresh) r.dataset.fresh = '1';
        return r;
      });
      if (lad.length > max) rows.push(K.L('+' + (lad.length - max) + ' MORE', 'hint'));
      return rows;
    }
    function ladderBox(max, fresh) {
      var lad = (view && view.ladder) || [];
      var s = K.sec('LADDER · ' + up(runs(lad.length)),
        !view ? (viewError ? K.failed(viewError, function () { refresh(true); }, true) : K.loading('READING THE LADDER'))
          : lad.length ? ladderRows(max, fresh) : K.empty('NOBODY HAS PLAYED IT YET'));
      s.classList.add('sim-ladder');
      return s;
    }
    function msgNode(m) {
      var self = !!m.self || (!!m.sender && m.sender === myId());
      var foe = !self && isLive() && players().indexOf(m.sender) !== -1;
      var row = K.el('div', 'ln sim-msg');
      var who = self && isLive() ? 'You' : String(m.name || m.sender_name || m.sender || '');
      row.append(api.portrait(m.pfp_attrs || null, 20), K.col(K.tight(named(who, self ? 'primary' : foe ? 'destructive' : ''), K.L(clock(m.ts) || '', 'hint')), K.T(window.StructsChatText.flat(m.body))));
      return row;
    }
    function threadNodes(list, empty) {
      return list.length ? list.map(msgNode) : [K.empty(empty)];
    }

    /* The top of the window says what the round is. */
    function mode() {
      if (isLive() && ctx.role === 'watch') return { text: 'Watching', tone: 'live' };
      if (isLive()) return { text: 'Live · ' + (opponentName() || 'Guest'), tone: 'live' };
      if (isChallenge() && !left) return { text: 'Challenge', tone: 'challenge' };
      return { text: 'Simulator', tone: 'solo' };
    }

    /* Setup's left panel while the fleets are fixed: a challenge (the battle,
     * who set it and where, its settings, the ladder, the last of the thread)
     * or a live battle's lobby (the match, the two seats). */
    var PHASE = { lobby: ['LOBBY', 'warning'], battle: ['LIVE', 'destructive'], over: ['ENDED', 'default'] };
    function setupPanel() {
      if (!(isLive() || (isChallenge() && !left))) return null;
      var c = ctx && Code.decode(ctx.battle), out = [];
      var flip = isLive() && ctx.role === 'guest';
      var a = !isLive() && view && view.author;
      var head = K.tight(K.ibox('raid', isLive() ? 'accent-destructive' : 'text-warning'),
        K.col(named(battleName()), named(isLive() ? (ctx.role === 'watch' ? 'Watching' : 'Live battle')
          : a ? 'By ' + String(a.name || '') + (view.room_name ? ' · ' + view.room_name : '') : 'Challenge', 'hint')));
      head.id = 'challenge-head';
      head.lastChild.style.flex = '1';
      out.push(head);
      var facts = [];
      if (c) {
        if (!isLive()) facts.push(K.kv('OPPONENT', LEVEL_WORD[c.difficulty] || up(c.difficulty)));
        facts.push(K.kv('BLOCK TIME', ((isLive() ? (ctx.block_ms || 4000) : c.blockMs) / 1000) + ' S'));
        if (c.charge) facts.push(K.kv('CHARGE', flip ? c.charge.computer + ' · ' + c.charge.player : c.charge.player + ' · ' + c.charge.computer));
      }
      var ph = isLive() ? PHASE[live.phase] || PHASE.lobby : null;
      facts.push(K.tight(ph ? K.B(ph[0], ph[1]) : null, K.sp(), !isLive() || live.phase === 'lobby' ? K.B('FLEETS FIXED', 'warning') : null));
      var box = K.sec(isLive() ? 'MATCH' : 'BATTLE', facts);
      box.id = 'challenge';
      out.push(box);
      if (isLive()) {
        var fin = live.phase === 'over' ? (api.summary().finished || {}) : null;
        // 'you' in a summary is this window's own side; a watcher sees the host's.
        var hostWon = !!fin && (ctx.role === 'guest' ? fin.winner === 'cpu' : fin.winner === 'you');
        var guestWon = !!fin && (ctx.role === 'guest' ? fin.winner === 'you' : fin.winner === 'cpu');
        var seat = function (p, mine, ready, won) {
          var r = K.tight(api.portrait(p.pfp || null, 20), named(p.name || '', mine ? 'primary' : ''), K.sp(),
            live.phase === 'lobby' ? K.B(ready ? 'READY' : 'NOT READY', ready ? 'solid' : 'warning') : won ? K.B('WON', 'solid') : null);
          r.classList.add('sim-seat');
          return r;
        };
        var mine = live.me || {}, hostMine = ctx.role === 'host', guestMine = ctx.role === 'guest';
        var rows = [seat(hostMine ? { name: 'You', pfp: mine.pfp_attrs } : { name: ctx.host_name, pfp: ctx.host_pfp }, hostMine, live.ready.host, hostWon)];
        if (live.guest) rows.push(seat(guestMine ? { name: 'You', pfp: mine.pfp_attrs } : { name: live.guest.name, pfp: live.guest.pfp_attrs }, guestMine, live.ready.guest, guestWon));
        else rows.push(K.empty(up(ctx.expect ? 'Waiting for ' + ctx.expect.name : 'Waiting for someone to accept')));
        var seats = K.sec('PLAYERS · ' + (live.guest ? 2 : 1) + ' OF 2', rows);
        seats.id = 'seats';
        out.push(seats);
        out.push(K.sp(), K.tight(linkAs('leave', 'LEAVE', leave, 'destructive')));
      } else {
        if (viewError && view) out.push(K.L(up(viewError), 'destructive'));
        out.push(ladderBox(3, false));
        var replies = ((view && view.replies) || []).slice(-2);
        var th = K.sec('THREAD · ' + ((view && view.reply_count) || 0), threadNodes(replies, 'NOBODY HAS REPLIED YET'));
        th.classList.add('sim-thread');
        out.push(th);
        out.push(K.sp(), K.tight(linkAs('unlock', 'EDIT FLEETS', unlock), K.sp(), linkAs('leave', 'LEAVE', leave, 'destructive')));
      }
      return out;
    }
    function linkAs(id, text, act, tone) { var a = K.link(text, act, tone); a.id = id; return a; }

    /* The launch key in a live lobby: Ready, and back. */
    function startState() {
      if (!isLive()) return null;
      var mine = ctx.role === 'host' ? live.ready.host : live.ready.guest;
      return { label: live.phase !== 'lobby' ? 'STARTED' : mine ? 'READY · WAITING' : 'READY', disabled: live.phase !== 'lobby' || ctx.role === 'watch' };
    }

    /* The conversation beside the map: a live battle's match room, or the
     * challenge's thread. The composer is built once, so a re-render never
     * takes the half-typed line or its caret. */
    var chat = null;
    function composer() {
      if (!chat) {
        var field = K.entry('Message', 'Say something', '');
        field.classList.add('sx-said');
        field.field.id = 'match-say'; field.field.maxLength = 500; field.field.autocomplete = 'off'; field.field.spellcheck = false;
        var send = K.btn('SEND', 'primary', say);
        send.id = 'match-send';
        var rowNode = K.tight(field, send);
        rowNode.id = 'match-composer';
        chat = { root: rowNode, input: field.field, send: send, busy: false };
        field.field.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); say(); } });
      }
      return chat.root;
    }
    function say() {
      var t = talk(), body = chat.input.value.trim();
      if (!t || !body || chat.busy) return;
      chat.busy = true; K.disable(chat.send, true);
      Promise.resolve().then(function () { return t.send(body, null); })
        .then(function () { chat.input.value = ''; if (isLive()) loadMatchChat(); else refresh(true); })
        .catch(function (e) { api.message('Not sent — ' + errText(e)); })
        .then(function () { chat.busy = false; K.disable(chat.send, false); });
    }
    function talkNodes() {
      if (isLive()) {
        var said = live.chat.filter(audible).slice(-40);
        var who = ctx.role === 'watch' ? 'MATCH' : up(opponentName() || 'MATCH');
        return { label: who, key: said.length + ':' + (said.length ? said[said.length - 1].event_id : ''), thread: threadNodes(said, 'NOTHING HAS BEEN SAID YET'), composer: ctx.role === 'watch' ? null : composer() };
      }
      if (isChallenge() && !left && (!api.initial() || matches(api.initial()) || api.screen() === 'setup')) {
        var replies = (view && view.replies) || [];
        return { label: 'THREAD', key: replies.length + ':' + ((view && view.reply_count) || 0), thread: threadNodes(replies, 'NOBODY HAS REPLIED YET'), composer: composer() };
      }
      return null;
    }
    /* A live battle's facts, for the panel beside it. */
    function facts() {
      if (!isLive()) return [];
      var c = connection(), sc = series[opponentKey()] || { you: 0, them: 0 };
      var who = ctx.role === 'watch' ? ctx.host_name + ' · ' + ((live.guest && live.guest.name) || 'Guest') : opponentName() || 'Guest';
      return [
        ['AGAINST', up(who)],
        ['LINE', c ? up(c.text === 'Direct' ? 'Direct' : c.text === 'Connected' ? 'Relayed' : c.text) : '—', c ? (c.state === 'bad' ? 'destructive' : c.state === 'warn' ? 'warning' : 'primary') : null],
        ['RULES', up(battleName()) + ' · ' + ((ctx.block_ms || 4000) / 1000) + ' S'],
        /* A score, not a range: the pixel face has no dash between figures (it read as an id), and "TO" would misread it. */
        ['RECORD', sc.you + ' : ' + sc.them],
      ];
    }

    /* A draw, by agreement: either player offers, the other answers, and the
     * host — the chain — calls it. An offer nobody answers is nothing. */
    function offerDraw() {
      if (!isLive() || !live || live.phase !== 'battle' || ctx.role === 'watch' || live.draw) return;
      live.draw = 'sent';
      sendFrame({ v: 1, kind: 'draw', offer: true });
      api.renderAll();
    }
    function answerDraw(yes) {
      if (!isLive() || !live || live.draw !== 'theirs') return;
      live.draw = null;
      if (yes) {
        live.drawAgreed = true;
        if (ctx.role === 'host') api.agreeDraw(); else sendFrame({ v: 1, kind: 'draw', accept: true });
      } else sendFrame({ v: 1, kind: 'draw', accept: false });
      api.renderAll();
    }
    function onDraw(f) {
      if (live.phase !== 'battle') return;
      if (f.offer === true) { if (live.draw === 'sent') { live.draw = null; live.drawAgreed = true; if (ctx.role === 'host') api.agreeDraw(); } else live.draw = 'theirs'; }
      else if (f.accept === true && live.draw === 'sent') { live.draw = null; live.drawAgreed = true; if (ctx.role === 'host') api.agreeDraw(); }
      else if (f.accept === false && live.draw === 'sent') { live.draw = null; api.message((opponentName() || 'They') + ' declined the draw'); }
      api.renderAll();
    }

    // ── debrief ──────────────────────────────────────────────────────────
    /* Head-to-head, this window's session: rematches in the same window add
     * up. Keyed by the other player; nothing is kept past the window. */
    var series = {};
    function opponentKey() {
      if (!isLive()) return null;
      if (ctx.role === 'host') return live.guest ? (live.guest.player_id || live.guest.user) : null;
      return ctx.host_player_id || ctx.host;
    }
    function opponentPfp() { return ctx.role === 'host' ? (live.guest && live.guest.pfp_attrs) || null : ctx.host_pfp || null; }

    /* After a run: into the thread if it is your best on this challenge, to
     * the person if the battle is addressed, otherwise nothing — Share is
     * there for that. */
    function debrief(config, result) {
      lastRun = { config: config, result: result };
      post = null;
      if (isLive()) {
        live.phase = 'over';
        // A draw the two agreed, or one still on offer when the battle ended.
        if (live.draw === 'sent' && (api.summary().finished || {}).winner === 'draw') live.drawAgreed = true;
        live.draw = null;
        var f = api.summary().finished || {};
        if (ctx.role === 'host') {
          var winner = f.winner === 'you' ? 'host' : f.winner === 'cpu' ? 'guest' : 'draw';
          var end = { v: 1, kind: 'end', winner: winner, forfeit: !!f.forfeit, stalemate: f.stalemate || null, gone: !!f.gone, summary: api.summary() };
          if (live.link) live.link.after(end); else sendFrame(end);
          sendStatus({ state: 'ended', guest: live.guest && live.guest.user, winner: winner === 'host' ? ctx.host : winner === 'guest' ? live.guest && live.guest.user : null });
        }
        var key = ctx.role !== 'watch' && opponentKey();
        if (key) {
          var sc = series[key] || (series[key] = { you: 0, them: 0 });
          if (f.winner === 'you') sc.you++; else if (f.winner === 'cpu') sc.them++;
        }
        post = { state: 'live' };
        renderPanels();
        return;
      }
      if (matches(config)) {
        // Your standing before this run: the new best says what it beat.
        var was = myEntry();
        var prevBest = was && was.outcome ? was.outcome.time : null;
        post = { state: 'posting' };
        renderPost();
        invoke('matrix_sim_post', { guildId: ctx.guild_id, roomId: ctx.room_id, battle: ctx.battle, result: result, thread: ctx.event_id })
          .then(function (r) {
            post = r && r.posted ? { state: 'posted', event_id: r.event_id, top: r.top, beat: r.beat, prevBest: prevBest } : { state: 'kept' };
            refresh(true);
            renderPanels();
          })
          .catch(function (e) { post = { state: 'failed', error: errText(e) }; renderPost(); });
      } else if (isChallenge()) {
        post = { state: 'edited' };
      } else if (addressed()) {
        post = { state: 'send' };
      }
      renderPanels();
    }

    /* What became of the run, in the debrief: said once, its action beside
     * it. A live battle between two is the head-to-head. */
    function band(tone, head, detail, sub, actions) {
      var a = K.alert(up(head), tone === 'bad' ? 'destructive' : 'default', tone === 'good' ? 'success' : tone === 'bad' ? 'alert' : 'info');
      a.dataset.tone = tone;
      return [a, detail ? named(detail, 'hint') : null, sub ? named(sub, 'hint') : null, actions && actions.length ? K.tight(K.sp(), actions) : null];
    }
    function headToHead(fin, other, name) {
      var sc = series[opponentKey()] || { you: 0, them: 0 };
      var line = fin.winner === 'you' ? 'You beat ' + other : fin.winner === 'cpu' ? other + ' beat you' : 'A draw with ' + other;
      var why = fin.gone ? (fin.winner === 'you' ? other + ' left' : 'the connection dropped') : fin.forfeit ? 'forfeit' : live.drawAgreed && fin.winner === 'draw' ? 'agreed' : null;
      var said = K.L(up([name, line, why].filter(Boolean).join(' · ')), 'hint');
      said.classList.add('sim-wrap');
      var s = K.sec('HEAD TO HEAD',
        K.tight(api.portrait((live.me && live.me.pfp_attrs) || null, 22), K.L('YOU', 'primary'), K.sp(), K.D(String(sc.you), 'primary')),
        K.tight(api.portrait(opponentPfp(), 22), named(other, 'destructive'), K.sp(), K.D(String(sc.them), 'destructive')),
        said);
      s.id = 'h2h';
      return [s];
    }
    function postNodes() {
      var nodes = drawPost() || [];
      return { key: JSON.stringify([post, view && view.room_name, ((view && view.ladder) || []).length, isLive() && series[opponentKey()]]), nodes: nodes.filter(Boolean) };
    }
    function drawPost() {
      if (!post || api.screen() !== 'debrief') return null;
      var name = battleName();
      var mine = myEntry();
      var lad = (view && view.ladder) || [];
      var where = view && view.room_name ? view.room_name + ' · thread' : 'the thread';
      if (post.state === 'live') {
        var fin = api.summary().finished || {};
        var other = opponentName() || (ctx.role === 'watch' ? 'the guest' : '');
        if (ctx.role === 'watch') {
          return band('quiet', fin.winner === 'draw' ? 'A draw' : (fin.winner === 'you' ? ctx.host_name : (live.guest && live.guest.name) || 'The guest') + ' won', 'live · ' + name);
        }
        return headToHead(fin, other, name);
      }
      if (post.state === 'posting') return band('quiet', 'Posting your best', where);
      if (post.state === 'posted') {
        var undo = linkAs('db-undo', 'UNDO', function () {
          K.disable(undo, true);
          invoke('matrix_redact', { guildId: ctx.guild_id, roomId: ctx.room_id, eventId: post.event_id })
            .then(function () { post = { state: 'undone' }; refresh(true); renderPanels(); })
            .catch(function (e) { K.disable(undo, false); api.message('Not undone — ' + errText(e)); });
        });
        var place = (mine ? ordinal(mine.rank) + ' of ' + lad.length + ' on ' + name : 'on ' + name) + (post.prevBest ? ' · was ' + post.prevBest : '');
        return band('good', post.top ? 'New best · posted' : 'Your best · posted', place, view && view.room_name ? 'to ' + view.room_name : null, [undo]);
      }
      if (post.state === 'kept') {
        return band('quiet', mine ? 'Your best stays ' + mine.outcome.time : 'Not posted',
          mine ? ordinal(mine.rank) + ' of ' + lad.length + ' on ' + name + ' · this run stays here' : 'this run stays here');
      }
      if (post.state === 'undone') return band('quiet', 'Taken back', 'this run stays here');
      if (post.state === 'edited') return band('quiet', 'Your own battle', 'edited fleets · not on the ' + name + ' ladder');
      if (post.state === 'failed') {
        return band('bad', 'Not posted', post.error, null, [linkAs('db-retry', 'TRY AGAIN', function () { if (lastRun) debrief(lastRun.config, lastRun.result); })]);
      }
      var to = addressed();
      if (to && (post.state === 'send' || post.state === 'sending')) {
        var go = K.btn('SEND TO ' + up(to.name), 'secondary', function () {
          post = { state: 'sending' }; renderPost();
          invoke('matrix_sim_post', { toPlayer: to.player_id, battle: codeOf(lastRun.config), result: lastRun.result })
            .then(function () { post = { state: 'sent' }; renderPost(); })
            .catch(function (e) { post = { state: 'send' }; renderPost(); api.message('Not sent — ' + errText(e)); });
        }, post.state === 'sending');
        go.id = 'db-send';
        return band('quiet', 'For ' + to.name, 'your run is the time to beat', null, [go]);
      }
      if (to && post.state === 'sent') return band('good', 'Sent to ' + to.name, 'in Direct');
      return null;
    }
    /* The debrief's ladder: a challenge's, whole. */
    function ladderSec() {
      if (!isChallenge()) return null;
      var lad = (view && view.ladder) || [];
      return { key: JSON.stringify([lad.map(function (e) { return [e.rank, e.sender, e.outcome && e.outcome.time]; }), !!view, viewError, post && post.state]), node: ladderBox(50, !!post && post.state === 'posted') };
    }
    function ordinal(n) {
      n = Number(n) || 0;
      var s = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th';
      return n + s;
    }
    // ── Send to (setup) ──────────────────────────────────────────────────
    function sendNow(button) {
      var to = addressed();
      if (!to) return;
      var code = codeOf(api.currentConfig());
      if (!code) { api.message('This battle cannot be shared'); return; }
      if (button) K.disable(button, true);
      invoke('matrix_sim_post', { toPlayer: to.player_id, battle: code })
        .then(function () { api.message('Sent to ' + to.name); })
        .catch(function (e) { api.message('Not sent — ' + errText(e)); })
        .then(function () { if (button) K.disable(button, false); });
    }

    // ── Rooms, as Post to… and Play live list them ───────────────────────
    /* A find field and the rooms it narrows, each a radio row. Nothing is
     * picked for you: one press must never post to whoever is first. */
    function findField(id) {
      var f = K.entry('Find a player or room', 'FIND A PLAYER OR ROOM', '');
      f.field.id = id; f.field.autocomplete = 'off'; f.field.spellcheck = false;
      return f;
    }
    function roomsBox(id, label) {
      var box = K.col();
      box.id = id; box.classList.add('sim-rooms');
      box.setAttribute('role', 'radiogroup'); box.setAttribute('aria-label', label);
      return box;
    }
    /* By name, or by a DM's player id whole — never part of one: 1-19 is
     * inside 1-195. */
    function found(r, q) {
      return !q || String(r.name || '').toLowerCase().indexOf(q) !== -1 || String(r.player_id || '').toLowerCase() === q;
    }
    function isDm(r) { return r.section === 'direct' || !!r.player_id; }
    function roomRow(r, group, picked, onPick) {
      var nm = String(r.name || r.player_id || r.room_id);
      var row = K.chk(up(nm) + (isDm(r) ? ' · DIRECT' : ''), picked === r.room_id, function (on) { if (on) onPick(r.room_id); }, 'radio', group);
      row.classList.add('sim-room');
      row.querySelector('input').value = r.room_id;
      row.title = nm;
      return row;
    }
    function label(button, text, off) { button.textContent = up(text); button.title = text; K.disable(button, !!off); }

    // ── Post to… ─────────────────────────────────────────────────────────
    /* A dialog, built when it opens and gone when it closes: what is being
     * shared, a find field, the rooms, Copy link and Post. */
    var postTo = { rooms: [], guild: null, pick: null, config: null, result: null, line: '', modal: null, shown: [] };
    var postFind = null, postRooms = null, postSendBtn = null;

    function openPost(config, result, line) {
      closePost();
      postTo.config = config; postTo.result = result || null; postTo.line = line || '';
      postTo.shown = []; postTo.pick = null; postTo.rooms = [];
      var c = config;
      var what = named(line || ((c.seed ? cap(c.seed) : 'Battle') + ' · ' + cap(c.difficulty)), 'hint');
      what.id = 'post-what';
      var find = findField('post-find');
      postFind = find.field;
      postRooms = roomsBox('post-rooms', 'Post to');
      postRooms.append(K.loading('READING YOUR ROOMS'));
      postSendBtn = K.btn('POST', 'primary', function () { sendPost(); }, true);
      postSendBtn.id = 'post-send';
      var copy = K.btn('COPY LINK', 'secondary', function () {
        var cfg = postTo.config, r = postTo.result, l = postTo.line;
        closePost();
        api.copyFor(cfg, r, l);
      });
      copy.id = 'post-copy';
      postFind.addEventListener('input', roomList);
      var m = api.dialog(result ? 'Share result' : 'Share battle', function (fit) {
        K.add(fit, [what, find, postRooms, K.row(copy, K.sp(), postSendBtn)]);
      }, function () { if (postTo.modal === m) postTo.modal = null; });
      postTo.modal = m;
      invoke('matrix_sim_rooms').then(function (r) {
        if (postTo.modal !== m) return;
        postTo.rooms = (r && r.rooms) || []; postTo.guild = r && r.guild_id;
        var to = addressed();
        postTo.pick = null;
        if (to) postTo.pick = (postTo.rooms.filter(function (x) { return x.player_id === to.player_id; })[0] || {}).room_id || null;
        roomList();
      }).catch(function (e) {
        if (postTo.modal === m) K.put(postRooms, K.failed(errText(e), null, true));
      });
    }
    function closePost() {
      var m = postTo.modal;
      postTo.modal = null;
      if (m) m.close();
    }
    function roomList() {
      if (!postTo.modal) return;
      var q = postFind.value.trim().toLowerCase();
      var list = postTo.rooms.filter(function (r) { return found(r, q); });
      K.put(postRooms, list.length ? list.map(function (r) { return roomRow(r, 'post-room', postTo.pick, pickRoom); }) : K.empty(postTo.rooms.length ? 'NO ROOM BY THAT NAME' : 'NO ROOMS YET'));
      postTo.shown = list;
      pickRoom(postTo.pick);
    }
    /* Post waits for a pick the list shows, and names where it posts. */
    function pickRoom(id) {
      postTo.pick = id;
      var picked = (postTo.shown || []).filter(function (r) { return r.room_id === postTo.pick; })[0];
      label(postSendBtn, picked ? 'Post to ' + (picked.name || 'the room') : 'Post', !picked);
    }
    function sendPost() {
      var code = codeOf(postTo.config);
      if (!code || !postTo.pick || !postTo.modal) return;
      var m = postTo.modal, b = postSendBtn;
      K.disable(b, true);
      invoke('matrix_sim_post', { guildId: postTo.guild, roomId: postTo.pick, battle: code, result: postTo.result })
        .then(function () {
          var picked = postTo.rooms.filter(function (r) { return r.room_id === postTo.pick; })[0];
          if (postTo.modal === m) closePost();
          api.message('Posted to ' + (picked ? picked.name : 'the room'));
        })
        .catch(function (e) { if (postTo.modal === m) K.disable(b, false); api.message('Not posted — ' + errText(e)); });
    }

    // ── Play live ────────────────────────────────────────────────────────
    /* This battle against a person. A dialog built like Post to…: what will
     * be played, a find field, and the same radio rows — your DMs (the invite
     * is for the one person there), then the rooms (anyone there may take
     * it). A battle that came from somewhere has its own row on top, picked
     * for you: its player — their DM, or a row of their own while there is
     * none — or, while the fleets are still the challenge's, the challenge's
     * room. A player id typed into the field with no DM yet is a row of its
     * own as well. */
    // One invite opens at a time, whichever dialog asked: `busy` outlives a
    // closed picker, and only the reply that set it clears it.
    var playTo = { rooms: [], guild: null, loaded: false, items: [], pick: null, busy: false, modal: null };
    var playFind = null, playRooms = null, playSendBtn = null;

    function openPlay() {
      closePlay();
      var c = api.currentConfig();
      var name = isChallenge() && !left ? battleName() : c.seed ? cap(c.seed) : 'Battle';
      var n = function (side) { return (c.units || []).filter(function (u) { return u.side === side; }).length; };
      // A person, not the computer: the fleets, never the computer's level.
      var what = named([name, n('player') + ' v ' + n('computer'), (LIVE_MS / 1000) + ' s blocks'].join(' · '), 'hint');
      what.id = 'live-what';
      var find = findField('live-find');
      playFind = find.field;
      playRooms = roomsBox('live-rooms', 'Invite');
      playRooms.append(K.loading('READING YOUR ROOMS'));
      playSendBtn = K.btn('INVITE', 'primary', function () { sendPlay(); }, true);
      playSendBtn.id = 'live-send';
      playTo.rooms = []; playTo.guild = null; playTo.loaded = false; playTo.items = []; playTo.pick = null;
      playFind.addEventListener('input', function () { if (playTo.loaded) playList(); });
      var m = api.dialog('Play live', function (fit) {
        K.add(fit, [what, find, playRooms, K.row(K.sp(), playSendBtn)]);
      }, function () { if (playTo.modal === m) playTo.modal = null; });
      playTo.modal = m;
      invoke('matrix_sim_rooms').then(function (r) {
        if (playTo.modal !== m) return;
        playTo.rooms = (r && r.rooms) || []; playTo.guild = (r && r.guild_id) || null; playTo.loaded = true;
        var own = playOwn();
        playTo.pick = own ? own.room.room_id : null;
        playList();
      }).catch(function (e) {
        if (playTo.modal === m) K.put(playRooms, K.failed(errText(e), null, true));
      });
    }
    function closePlay() {
      var m = playTo.modal;
      playTo.modal = null;
      if (m) m.close();
    }
    function dmWith(pid) { return playTo.rooms.filter(function (r) { return isDm(r) && r.player_id === pid; })[0] || null; }
    /* Each row says what Invite will do there: invite the one person, or
     * open it to a room. */
    function roomItem(r) {
      var nm = String(r.name || r.player_id || 'the room');
      var target = { guildId: playTo.guild || r.guild_id || null, roomId: r.room_id };
      return isDm(r) ? { room: r, label: 'Invite ' + nm, target: target }
        : { room: r, label: 'Open in ' + nm, title: 'Anyone in ' + nm + ' may take it', target: target };
    }
    function personItem(pid, room) { return { room: room, label: 'Invite ' + room.name, target: { guildId: playTo.guild, toPlayer: pid } }; }
    /* The battle's own row. A challenge's room opens as the Comms that
     * posted it (an identity's window posts as that identity), which the
     * primary's list may not even hold. */
    function playOwn() {
      var to = addressed();
      if (to) {
        var dm = dmWith(to.player_id), nm = String(to.name || to.player_id);
        return dm ? roomItem(dm) : personItem(to.player_id, { room_id: 'player:' + to.player_id, name: nm, player_id: to.player_id, pfp_attrs: to.pfp_attrs || null });
      }
      if (!isChallenge() || left) return null;
      var r = playTo.rooms.filter(function (x) { return x.room_id === ctx.room_id; })[0] || { room_id: ctx.room_id, name: (view && view.room_name) || 'Challenge room' };
      var it = roomItem(r);
      it.target.guildId = ctx.guild_id;
      return it;
    }
    function playList() {
      if (!playTo.modal) return;
      var q = playFind.value.trim().toLowerCase();
      var items = [];
      function add(it) {
        if (it && found(it.room, q) && !items.some(function (x) { return x.room.room_id === it.room.room_id; })) items.push(it);
      }
      add(playOwn());
      if (/^1-\d+$/.test(q) && !dmWith(q)) add(personItem(q, { room_id: 'player:' + q, name: 'Player ' + q, player_id: q }));
      playTo.rooms.filter(isDm).concat(playTo.rooms.filter(function (r) { return !isDm(r); })).forEach(function (r) { add(roomItem(r)); });
      playTo.items = items;
      K.put(playRooms, items.length ? items.map(function (it) { return roomRow(it.room, 'live-pick', playTo.pick, pickPlay); }) : K.empty(playTo.rooms.length ? 'NO PLAYER OR ROOM BY THAT NAME' : 'NO ROOMS YET'));
      pickPlay(playTo.pick);
    }
    function playItem() { return playTo.items.filter(function (it) { return it.room.room_id === playTo.pick; })[0] || null; }
    /* Invite waits for a pick the list shows, and says what it will do. */
    function pickPlay(key) {
      playTo.pick = key;
      if (!playSendBtn) return;
      var it = playItem();
      label(playSendBtn, it ? it.label : 'Invite', !it || playTo.busy);
      if (it && it.title) playSendBtn.title = it.title;
    }
    /* Opened: the lobby takes the board, and adopt closes whichever picker
     * is up. Not opened: the reason is said (openLive) and Invite wakes. */
    function sendPlay() {
      var it = playItem();
      if (!it || !playTo.modal || playTo.busy) return;
      playTo.busy = true;
      pickPlay(playTo.pick);
      openLive(it.target).then(function (ok) {
        playTo.busy = false;
        if (!ok && playTo.modal) pickPlay(playTo.pick);
      });
    }

    return {
      take: take, adopt: adopt, isChallenge: isChallenge, locked: locked, matches: matches, addressed: addressed,
      debrief: debrief, openPost: openPost, closePost: closePost, openPlay: openPlay, closePlay: closePlay, leave: leave, battleName: battleName,
      context: function () { return ctx; }, view: function () { return view; },
      talk: talk, isLive: isLive, liveRole: function () { return isLive() ? ctx.role : null; }, onStart: onStart, openLive: openLive,
      opponentName: opponentName, connection: connection, swapped: function (c) { return api.swapped(c); },
      // What the window draws for the round as it stands (simulator.js lays these out).
      mode: mode, setupPanel: setupPanel, startState: startState, talkNodes: talkNodes, facts: facts, postNodes: postNodes, ladderSec: ladderSec,
      sendNow: sendNow, unlock: unlock, relock: relock, canRelock: function () { return isChallenge() && left; },
      offerDraw: offerDraw, answerDraw: answerDraw,
      drawOffer: function () { return isLive() && live && live.phase === 'battle' ? live.draw || null : null; },
      drawAgreed: function () { return !!(isLive() && live && live.drawAgreed); },
      /* A live battle's lobby, for the readiness: who has readied. */
      lobby: function () {
        if (!isLive() || !live || live.phase !== 'lobby') return null;
        var host = ctx.role === 'host';
        return { role: ctx.role, mine: !!(host ? live.ready.host : live.ready.guest), theirs: !!(host ? live.ready.guest : live.ready.host),
          other: host ? (live.guest ? live.guest.name : null) : ctx.host_name };
      },
      rematch: function () {
        if (!isLive() || ctx.role !== 'host') return false;
        var g = live.guest, t = ctx.target || {};
        openLive(g && g.player_id ? { toPlayer: g.player_id } : t);
        return true;
      },
    };
  };
})();
