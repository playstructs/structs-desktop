// Raid view — what people have said about this planet, beside what HAPPENED
// to it. The battle log is the chain's account; this is the guild's.
// Together they are the whole story of a raid.
//
// The rail IS the object's own room: read directly once joined, reached by
// speaking (a room the player never said anything in is not a room they
// wanted), and searched-for by id until then.
//
// Extracted from raidview.js (2026-09-06). Collaborators arrive as a context
// so scripts/harness-tests/raidcomms.test.mjs can drive it with a stub
// `__TAURI__` and a stub StructsChatRow:
//
//   window.RaidComms({ el, target, paintPfp, paintBattery, whoLine, fmtNum })
//     → { chatState, objectTitle, defaultTopic, objectWord, mentionsObject, wireChat,
//         loadMyPfp, resolveRoom, paintComposerIdentity, inRoom, loadChat, loadRoomChat,
//         renderChat, syncComposer, sendChat, reachableRoom, wireComposer, onCommsState }
//
// In the Battle Simulator (`sim=1`) there is no planet to talk about: the
// simulator hands the rail a room of its own instead (`sim_comms_room` —
// a live battle's DM or match room, or a challenge's thread), answers the
// rail's reads and sends for that room alone, and the rail shows only while
// it has one (`data-sim-talk`). Everything else here is unchanged.
//
// Whether Comms is up is NOT decided here. `window.StructsComms` (comms-state.js)
// holds the one answer every window reads; this rail only says what IT tried
// and whether that worked. Before this the rail set `connected: false` on any
// failed read, and a search that timed out was reported as "not signed in"
// while the Comms window sat beside it, signed in.
(function () {
  'use strict';
  window.RaidComms = function (ctx) {
    var el = ctx.el, target = ctx.target, paintPfp = ctx.paintPfp, paintBattery = ctx.paintBattery;
    var whoLine = ctx.whoLine, fmtNum = ctx.fmtNum;

    // Beside what HAPPENED to it. The battle log is the chain's account; this
    // is the guild's. Together they are the whole story of a raid.
    var chatState = { rows: [], open: false, loading: false, connected: false,
                      fresh: false,
                      // Why the last READ failed, when it did. Distinct from
                      // `connected`: a session that is up and a room that
                      // could not be read are different facts, and the panel
                      // says which.
                      readError: null,
                      sending: false, guildId: null,
                      // The built composer (node/input/send), kept so a repaint
                      // does not throw away the caret mid-sentence.
                      composer: null,
                      // The player's own portrait and name, for the composer's
                      // well and the tooltip that says who you are speaking as.
                      myPfp: null,
                      myName: null,
                      myId: null,
                      // The viewer's own charge, off the snapshot. Not derived
                      // here: `GAME_STATE.get_charge()` already computes it the
                      // way the game does, and a second opinion would disagree.
                      myCharge: null,
                      // The object's OWN room, once looked up: `{alias, room_id,
                      // can_create, joined}`. Null means not looked up yet or no
                      // such room, and both leave the panel on the search path.
                      room: null,
                      // The simulator's room, when it gave one: {room_id, guild_id, topic, empty}.
                      given: null };

    /* "planet" or "fleet" — whichever this window is actually about.
     *
     * Written out three separate times before this, in the empty line and in
     * both composer placeholders, so a fleet window said "planet" wherever one
     * of them was missed. One definition, and the kind can only be wrong
     * everywhere at once.
     */
    // "Planet 2-16116" — the channel's name, and the one the room is created
    // with, so the header does not change under the player when it appears.
    function objectTitle() {
      if (chatState.given) return chatState.given.topic || 'Comms';
      if (!target() || !target().id) return 'Comms';
      return objectWord().charAt(0).toUpperCase() + objectWord().slice(1)
        + ' ' + target().id;
    }

    // Matches the topic `matrix_object_room_create` sets on the real room.
    function defaultTopic() {
      if (chatState.given) return chatState.given.topic || '';
      if (!target() || !target().id) return '';
      return 'Everything said about ' + objectWord() + ' ' + target().id + '.';
    }

    function objectWord(kind) {
      var k = kind || (target() && target().kind);
      return k === 'fleet' ? 'fleet' : 'planet';
    }

    // Does this text name THIS object, and not one whose id merely starts the
    // same way?
    //
    // `2-1` is a prefix of `2-15361`. Substring-matching chain ids has caused
    // real misattribution in this codebase before — a whole class of bug — so
    // the id must be bounded by something that cannot continue it: not a digit,
    // not a hyphen, not a letter.
    function mentionsObject(body, id) {
      var text = String(body || '');
      var at = -1;
      for (;;) {
        at = text.indexOf(id, at + 1);
        if (at === -1) return false;
        var before = at === 0 ? '' : text.charAt(at - 1);
        var after = text.charAt(at + id.length);
        var boundedLeft = !before || !/[0-9A-Za-z-]/.test(before);
        var boundedRight = !after || !/[0-9A-Za-z-]/.test(after);
        if (boundedLeft && boundedRight) return true;
      }
    }

    /* The one session this rail speaks as: the primary's. Passed on every
     * call so Rust does not fall back to whichever network the Comms window
     * last SELECTED — a view preference of a different window. Undefined
     * until the state is known, and Rust then answers for the primary. */
    function sessionKey() {
      var C = window.StructsComms;
      var id = C && C.primary();
      return id ? id.key : undefined;
    }

    /* Comms' state changed. Up from down: read the room now — the first
     * attempt was refused, and nothing else would ever retry it. Down from
     * up, or one kind of down to another: say so. */
    function onCommsState() {
      var C = window.StructsComms;
      if (!C) return;
      var up = C.signedIn();
      if (up && !chatState.connected) {
        chatState.connected = true;
        chatState.readError = null;
        resolveRoom().then(loadChat);
        return;
      }
      if (!up) chatState.connected = false;
      syncComposer();
      renderChat();
    }

    function wireChat() {
      // The rail is always open, so there is nothing to toggle and nothing to
      // defer: read the conversation as soon as the window has a target. The
      // room lookup comes first because it decides WHICH read happens.
      chatState.open = true;
      loadMyPfp();
      if (window.StructsComms) {
        chatState.connected = window.StructsComms.signedIn();
        window.StructsComms.onChange(onCommsState);
      }
      resolveRoom().then(loadChat);

      // Live, because a raid is live. The panel used to load once on open and
      // then go stale during exactly the event it exists for.
      //
      // Only messages that name THIS object: a raid window is one planet, and
      // repainting it for every message in the guild would be a busy panel
      // saying nothing.
      if (window.__TAURI__ && window.__TAURI__.event) {
        window.StructsEvents.listen('matrix::timeline', function (e) {
          var p = (e && e.payload) || {};
          if (!target() || !p.messages) return;
          var guild = (inRoom() && chatState.room.guild_id) || chatState.guildId || sessionKey();
          if (p.guild_id && guild && p.guild_id !== guild) return;
          var hit = inRoom() ? p.room_id === chatState.room.room_id && p.messages.length > 0
            : p.messages.some(function (m) { return m && mentionsObject(m.body, target().id); });
          if (!hit) return;
          loadChat();
        });
      }
    }

    /* Does this object have a room of its own, and may we speak in it?
     *
     * Asked once per window. Three answers matter and each changes the panel:
     * a room we have JOINED is read directly and needs no id in the message; a
     * room that exists but we have not joined, or does not exist and is ours to
     * make, is reachable — sending gets us in; anything else leaves the panel on
     * the search it has always used.
     */
    /* The player's own face, for the composer's portrait well.
     *
     * Comms reads it from its Matrix profile; this window has no Matrix session
     * of its own, so it asks the game for the same on-chain attributes. Absent
     * is fine — the composer draws the placeholder, which is what the action bar
     * does too.
     */
    function loadMyPfp() {
      if (!window.__TAURI__) return Promise.resolve();
      return window.__TAURI__.core.invoke('mcp_inventory', { player: 'primary' })
        .then(function (d) {
          var p = d && d.player;
          chatState.myPfp = p && p.pfp_attrs;
          chatState.myName = p && p.name;
          chatState.myId = p && p.player_id;
          // The composer may already be on screen with a placeholder in it.
          paintComposerIdentity();
        })
        .catch(function () {});
    }

    function isSim() { return document.documentElement.hasAttribute('data-sim'); }
    function resolveRoom() {
      if (!target() || !window.__TAURI__) return Promise.resolve();
      // The simulator's room, as the simulator gives it: already ours to read
      // and speak in, so it is a JOINED room from the first paint.
      if (isSim()) {
        return window.__TAURI__.core.invoke('sim_comms_room', {})
          .then(function (r) {
            chatState.given = r && r.room_id ? r : null;
            chatState.room = chatState.given ? { room_id: r.room_id, guild_id: r.guild_id, joined: true } : null;
            if (chatState.given) chatState.guildId = r.guild_id;
            document.documentElement.toggleAttribute('data-sim-talk', !!chatState.given);
          })
          .catch(function () { chatState.given = null; chatState.room = null; document.documentElement.removeAttribute('data-sim-talk'); });
      }
      return window.__TAURI__.core.invoke('matrix_object_room', { objectId: target().id, guildId: sessionKey() })
        .then(function (res) { chatState.room = res || null; })
        // A lookup failure is not a panel failure: the search path still works.
        .catch(function () { chatState.room = null; });
    }

    /* Paint the composer's portrait with the player it will speak as.
     *
     * Separate from building the composer because the two RACE: `loadMyPfp` and
     * the room lookup that leads to the first paint are fired together in
     * `wireChat`, so the composer is routinely built before the profile lands.
     * `pfpAttrs` was read once at construction, which meant the well drew the
     * placeholder and kept it — the portrait was very often nobody. Whichever
     * of the two finishes second calls this, so the face arrives either way.
     *
     * Absent stays absent: the well's own placeholder is what the action bar
     * does too, and a tooltip claiming a name we do not have is worse than one
     * that admits it.
     */
    function paintComposerIdentity() {
      var speaker = document.getElementById('rv-chat-speaker');
      if (speaker && !isSim()) {
        speaker.hidden = false;
        speaker.textContent = 'Speaking as ' + (chatState.myId
          ? whoLine(chatState.myName, chatState.myId) : 'your primary player');
      }
      var portrait = chatState.composer && chatState.composer.portrait;
      if (!portrait) return;
      paintPfp(portrait.querySelector('.sui-screen-portrait-image'), chatState.myPfp);
      paintBattery(chatState.composer.battery, chatState.myCharge);
      portrait.setAttribute('data-sui-mod-placement', 'top');
      portrait.setAttribute('data-sui-tooltip',
        'Speaking as\n' + whoLine(chatState.myName, chatState.myId, 'your primary')
        + (chatState.myCharge == null ? '' : '\nCharge ' + fmtNum(chatState.myCharge)));
    }

    // True when the rail is reading the object's OWN room rather than searching
    // every room for its id.
    function inRoom() {
      return !!(chatState.room && chatState.room.room_id && chatState.room.joined);
    }

    var readAgain = false;
    function loadChat() {
      if (!target()) return;
      var comms = window.StructsComms;
      if (comms && comms.known() && !comms.signedIn()) {
        chatState.connected = false;
        chatState.readError = null;
        syncComposer();
        renderChat();
        return;
      }
      if (chatState.loading) {
        readAgain = true;
        return;
      }
      var room = inRoom() ? chatState.room : null;
      if (isSim() && !room) return;
      var objectId = target().id, key = sessionKey();
      var guild = room ? room.guild_id || chatState.guildId || key : key;
      function stillReading() {
        return target() && target().id === objectId && sessionKey() === key &&
          !(comms && comms.known() && !comms.signedIn()) &&
          (room ? inRoom() && chatState.room.room_id === room.room_id &&
            (chatState.room.guild_id || chatState.guildId || key) === guild : !inRoom());
      }

      chatState.loading = true;
      var read = room
        ? window.__TAURI__.core.invoke('matrix_timeline', { guildId: guild, roomId: room.room_id, limit: 40 })
        : window.__TAURI__.core.invoke('matrix_object_chatter', { objectId: objectId, guildId: guild });
      return read.then(function (res) {
        if (!stillReading()) { readAgain = true; return; }
        if (room) {
          var name = (res && res.room && res.room.name) || '';
          chatState.roomName = name;
          chatState.roomTopic = (res && res.room && res.room.topic) || '';
          chatState.rows = ((res && res.messages) || []).map(function (message) {
            return { message: message, room_id: room.room_id, room_name: name };
          });
          chatState.guildId = guild;
          chatState.connected = true;
        } else {
          chatState.roomName = '';
          chatState.roomTopic = '';
          chatState.guildId = (res && res.guild_id) || null;
          chatState.connected = !!(res && res.connected);
          chatState.rows = (res && res.hits) || [];
        }
        chatState.readError = null;
        syncComposer();
        renderChat();
      }).catch(function (error) {
        if (!stillReading()) { readAgain = true; return; }
        if (room && !isSim()) {
          // A lost membership falls back to mentions from joined rooms.
          chatState.room = null;
          readAgain = true;
        } else {
          chatState.rows = [];
          chatState.readError = String(error.message || error);
          renderChat();
        }
      }).finally(function () {
        chatState.loading = false;
        if (readAgain) { readAgain = false; return loadChat(); }
      });
    }

    function roomLink(link, guild, room, event, label, connected = chatState.connected) {
      if (!link) return;
      link.onclick = null;
      ['href', 'aria-label', 'title', 'target', 'rel'].forEach(function (attr) { link.removeAttribute(attr); });
      if (isSim() || !connected || !/^[!-~]{1,1024}$/.test(guild || '') ||
          !/^![!-~]{1,1023}$/.test(room || '')) return;
      var route = 'comms/' + encodeURIComponent(guild) + '/' + encodeURIComponent(room);
      if (event) {
        if (!/^\$[!-~]{1,254}$/.test(event)) return;
        route += '/event/' + encodeURIComponent(event);
      }
      link.href = 'console/index.html#' + route;
      link.target = '_blank';
      link.rel = 'noopener';
      link.title = label;
      link.setAttribute('aria-label', label);
      if (window.__BOARD_WEB__) return;
      link.onclick = function (e) {
        e.preventDefault();
        var feedback = document.getElementById('rv-chat-link-status');
        if (feedback) feedback.textContent = '';
        window.__TAURI__.core.invoke('open_console_workspace', { route: route }).catch(function (error) {
          if (feedback) feedback.textContent = 'Could not open Comms. ' + String(error.message || error);
        });
      };
    }

    function renderChat() {
      var R = window.StructsChatRow;
      var body = document.getElementById('rv-chat-body');
      var count = document.getElementById('rv-chat-count');
      var head = document.getElementById('rv-chat-head');
      if (!body) return;

      /* Say which of the two panels this is.
       *
       * Reading the object's own room and searching every room for its id look
       * identical but are not: one shows everything said in a place, the other
       * shows only what happened to name the object, and only one appends an id
       * to what you type. A player who cannot tell them apart cannot tell why
       * their message did or did not appear.
       */
      /* The channel is named after the OBJECT, always.
       *
       * It used to fall back to the word "Comms" until a room had been resolved
       * and joined — so a raid window opened on a planet nobody had spoken about
       * showed a channel called "Comms", with no topic and no composer. That is
       * every raid window, the first time. This panel has never been in doubt
       * about which planet it is, so it says so from the first paint.
       */
      /* The header carries the TOPIC, not the room's name.
       *
       * The name was "Planet 2-16116" and the map beside this panel already says
       * that, in a banner across the top of it — so the rail was repeating it and
       * spending a second line on the topic underneath. One line, and it is the
       * line that says something the map does not.
       *
       * Defaulted rather than blank before the room exists: the topic a room GETS
       * on creation is this exact sentence, so showing it early is the same text
       * one hop sooner, and nothing reshapes when somebody finally speaks.
       */
      var title = head && head.querySelector('.rv-chat-title');
      if (title) title.textContent = chatState.roomTopic || defaultTopic();
      var joined = inRoom();
      roomLink(document.getElementById('rv-chat-title-btn'), joined && (chatState.room.guild_id || chatState.guildId),
        joined && chatState.room.room_id, null, 'Open ' + objectTitle() + ' in Comms');
      var following = body.scrollHeight - body.scrollTop - body.clientHeight <= 4;
      var top = body.getBoundingClientRect().top;
      var anchor = !following && Array.from(body.children).find(function (row) {
        return row.dataset.message && row.getBoundingClientRect().bottom > top;
      });
      var offset = anchor && anchor.getBoundingClientRect().top - top;
      var previousScroll = body.scrollTop;
      var focused = body.contains(document.activeElement) && document.activeElement.getAttribute('href');
      body.textContent = '';
      if (count) {
        count.textContent = chatState.rows.length ? String(chatState.rows.length) : '';
      }

      // Comms' own notice block, not a bare line of hint text. This is the state
      // a channel is most often seen in, so it is the one that most has to look
      // like the real thing.
      if (!chatState.connected) {
        // A raid window opens whether or not Comms is signed in, and must say
        // which of "nobody spoke" and "we did not look" is true — in the
        // words every window uses for that state, from the one place that
        // knows it. Signing in, signing in again and signed out are three
        // different things to a player waiting for the panel to fill.
        var C = window.StructsComms;
        var said = (C && C.describe(C.primary()))
          || { title: 'Not connected', detail: 'Comms is not signed in, so nothing here can be read.' };
        body.appendChild(R.notice(said.title, said.detail));
        return;
      }
      if (chatState.readError) {
        // Signed in, and still nothing: the read itself failed. Named as
        // such, so "the server timed out" is never dressed as "not signed in".
        body.appendChild(R.notice('Could not read this channel', chatState.readError));
        return;
      }
      if (!chatState.rows.length) {
        // A fleet is not a planet. The rail opens on both.
        body.appendChild(R.notice('Quiet', chatState.given
          ? (chatState.given.empty || 'Nothing has been said yet.')
          : 'Nothing has been said about this ' + objectWord() + ' yet.'));
        return;
      }
      /* The Comms window's own row, not a lookalike.
       *
       * This panel used to build its own `.rv-chat-*` markup that approximated
       * one — a different sender treatment, no clock, no run-collapsing, and
       * room events rendered as if somebody had said "joined". `chatrow.js` is
       * the component both windows draw, so a stripped-down channel is exactly
       * that: the same rows with nothing bolted on.
       *
       * No `controls` and no `onSender`: react, reply, pin and edit belong to a
       * full timeline. A rail beside a live raid is for reading and saying one
       * thing.
       */
      /* The "new messages" rule, the rail's one piece of reading state.
       *
       * The rail repaints whole on every message, so what arrived while you
       * were watching the map was indistinguishable from what was there when
       * you opened it. The line you had read up to is remembered from the
       * last paint that happened while this window was the one you were in;
       * everything after it is new. */
      var ids = chatState.rows.map(function (h) { return (h.message || {}).event_id; });
      var seenAt = chatState.seenLast ? ids.indexOf(chatState.seenLast) : -1;
      var newFrom = seenAt >= 0 && seenAt < ids.length - 1 ? ids[seenAt + 1] : null;
      if (document.hasFocus() || !chatState.seenLast) chatState.seenLast = ids[ids.length - 1] || chatState.seenLast;
      var prev = null;
      chatState.rows.forEach(function (h) {
        var m = h.message || {};
        if (newFrom && m.event_id === newFrom) {
          var rule = el('div', 'chat-new');
          rule.setAttribute('role', 'separator');
          rule.appendChild(el('span', null, 'new messages'));
          body.appendChild(rule);
        }
        var node = R.render(m, !joined && h.room_id ? null : prev, {});
        if (m.event_id) node.dataset.message = JSON.stringify([h.room_id, m.event_id]);
        // Which room a line came from only tells you something when the lines
        // come from DIFFERENT rooms. In the object's own room every row would
        // repeat the same name; the panel title says it once instead. On the
        // search path it rides the sender line, where the clock would be.
        if (!joined && (h.room_name || h.room_id)) {
          var meta = node.querySelector('.chat-msg-meta') || node;
          var source = el('a', 'rv-chat-room', h.room_name || h.room_id);
          roomLink(source, chatState.guildId, h.room_id, m.event_id,
            'Open ' + (m.event_id ? 'message in ' : '') + (h.room_name || h.room_id) + ' in Comms');
          meta.insertBefore(source, meta.firstChild);
        }
        body.appendChild(node);
        if ((m.kind || 'text') !== 'event') prev = m;
        /* The BODY, from the shared row rather than hand-built here. This was
         * a bare `chat-msg-body` div, which is why the rail showed nothing for
         * a reply's quote line and drew reactions as unstyled spans — both of
         * which chatrow.js knows how to draw, and now does for all three
         * windows. Read-only: the rail carries no reply or react controls. */
        var b = R.body(m, { fill: function (n, text) {
          var feedback;
          function openObject(id) {
            var planet = id.indexOf('2-') === 0, fleet = id.indexOf('9-') === 0;
            var request = planet || fleet
              ? window.__TAURI__.core.invoke('mcp_raid_view_open', planet ? { planetId: id } : { fleetId: id })
              : window.__TAURI__.core.invoke('open_console_window', { route: 'lab/lookup/object/' + id });
            if (feedback) feedback.textContent = '';
            request.catch(function (error) {
              if (!feedback) {
                feedback = el('span', 'sui-text-warning');
                feedback.setAttribute('role', 'status');
                n.after(feedback);
              }
              feedback.textContent = 'Could not open ' + id + '. ' + String(error.message || error);
            });
          }
          n.appendChild(R.idChips(text, window.__BOARD_WEB__ ? null : openObject, function (id) {
            if (!/^(?:[0-6]|9|10|11)-/.test(id)) return null;
            var route = id.indexOf('2-') === 0 ? 'spectator/planet/' :
              id.indexOf('9-') === 0 ? 'spectator/fleet/' : 'lab/lookup/object/';
            return 'console/index.html#' + route + id;
          }));
        } });
        if (b) node.appendChild(b);
      });
      if (focused) {
        var replacement = Array.from(body.querySelectorAll('a[href]')).find(function (a) {
          return a.getAttribute('href') === focused;
        });
        if (replacement) replacement.focus({ preventScroll: true });
      }
      var sameRow = anchor && Array.from(body.children).find(function (row) {
        return row.dataset.message === anchor.dataset.message;
      });
      if (following) body.scrollTop = body.scrollHeight;
      else if (sameRow) body.scrollTop += sameRow.getBoundingClientRect().top - top - offset;
      else body.scrollTop = previousScroll;
    }

    // Which room a message from here goes to.
    //
    /* The composer: the game's own, and pointed at ONE room.
     *
     * There is no room picker any more. This rail is the planet's channel —
     * offering a list of other channels to send into was never what "discuss
     * this planet" meant, and it invited putting the conversation somewhere it
     * did not belong. If the object's room cannot be reached, the panel says so
     * rather than proposing a substitute.
     *
     * Built once and kept: rebuilding it on every repaint would throw away the
     * caret mid-sentence.
     */
    function syncComposer() {
      var box = document.getElementById('rv-chat-compose');
      var host = document.getElementById('rv-chat-entry');
      if (!box || !host) return;

      // A composer that cannot send is worse than no composer: it invites a
      // message the player will lose.
      // …and only when the service says this identity may send: a stalled
      // session may, a sign-in in flight may not, whatever the room says.
      var C = window.StructsComms;
      var usable = chatState.connected && reachableRoom() && (!C || C.can('send'));
      box.classList.toggle('hidden', !usable);
      if (!usable) return;

      if (!chatState.composer) {
        chatState.composer = window.StructsChatRow.composer({
          inputId: 'rv-chat-input',
          sendId: 'rv-chat-send',
          pfpAttrs: chatState.myPfp,
          battery: true,
          maxLength: 900,
        });
        host.appendChild(chatState.composer.node);
        /* Who you are speaking as, in this window's own idiom.
         *
         * The two portraits above this one are the defender and the raider, and
         * each says who it is on hover (`renderSide`). The third portrait is
         * you, and it said nothing — so the rail was the one place in the app
         * you speak from with no name on screen at all. Same attribute, same
         * placement, same shape of text. */
        paintComposerIdentity();
        chatState.composer.send.addEventListener('click', sendChat);
        chatState.composer.input.addEventListener('keydown', function (e) {
          if (e.isComposing || e.keyCode === 229) return;
          if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendChat(); }
        });
      }
      // Just "Message", as Comms says. The longer form ("— this opens the planet
      // room") did not fit the rail and truncated to "Message —", which reads as
      // a bug; and the topic above already says what this channel is.
      chatState.composer.input.placeholder = 'Message';
    }

    function sendChat() {
      var input = chatState.composer && chatState.composer.input;
      var err = document.getElementById('rv-chat-error');
      if (!input || chatState.sending) return;
      var draft = input.value, text = draft.trim();
      var comms = window.StructsComms;
      if (!text || !chatState.connected || !reachableRoom() || (comms && !comms.can('send'))) return;
      var room = chatState.room;
      var guild = room.guild_id || chatState.guildId || sessionKey();

      /* A leading slash means the same things it means in Comms.
       *
       * Not because this rail has commands — it has none — but because the rail
       * must not turn a typed command into a message posted to the guild. Comms
       * answers `/foo` with "unknown command"; a rail that simply sent it would
       * publish the mistake.
       *
       * The two rules that DO carry over are Comms' own, in its order: `//`
       * escapes to a literal slash, and `/me` is an emote. The escape has to be
       * checked first — it exists so that someone who wants to say "/me waves"
       * literally can, and a rail that read `//me` as an emote would defeat the
       * very thing they reached for.
       *
       * Deliberately NOT pushed down into `matrix_send`, which is where the
       * mention fallback went: Comms strips `/me` itself and sends the remainder,
       * so a server-side re-parse would turn an escaped `//me waves` — which
       * arrives as the plain body `/me waves` — back into the emote the player
       * escaped to avoid.
       */
      var msgtype = null;
      if (text.indexOf('//') === 0) {
        text = text.slice(1);
      } else if (text.charAt(0) === '/') {
        var m = /^\/me\s+([\s\S]+)$/.exec(text);
        if (m) {
          text = m[1];
          msgtype = 'm.emote';
        } else {
          if (err) err.textContent = 'Commands live in Comms — this sends messages.';
          return;
        }
      }

      /* No id is appended, because there is nowhere else for the message to go.
       *
       * The rail used to tag outgoing text with the object id: it read by
       * SEARCHING every room, so a message that did not name the planet was sent
       * successfully and then never appeared in the panel that sent it. With one
       * destination that whole problem is gone — the message belongs by virtue
       * of where it was sent, and an appended id would be noise nobody typed.
       *
       * The tagging branch is not merely unused, it is unreachable: `sendChat`
       * returns above when there is no room to reach.
       */
      chatState.sending = true;
      if (err) err.textContent = '';

      // Speaking is what joins you. A room the player never said anything in is
      // not a room they wanted, so the membership is bought at the moment they
      // show they want it — not when the window happened to open.
      var ready = inRoom() ? Promise.resolve(room.room_id)
        : window.__TAURI__.core.invoke('matrix_object_room_create', { objectId: target().id, guildId: guild })
            .then(function (res) {
              if (!res || !res.room_id) throw new Error('Could not open the conversation.');
              if (room.room_id && room.room_id !== res.room_id) throw new Error('Conversation changed. Review your message.');
              if (chatState.room === room) chatState.room = Object.assign({}, room, res, { joined: true });
              return res.room_id;
            });

      ready.then(function (roomId) {
        if (!roomId) throw new Error('No room to send to.');
        return window.__TAURI__.core.invoke('matrix_send', {
          guildId: guild, roomId: roomId, body: text, msgtype: msgtype,
        });
      }).then(function () {
        chatState.sending = false;
        if (input.value === draft) input.value = '';
        if (inRoom()) {
          // A real room echoes the message straight back through sync, so there
          // is nothing to wait for.
          syncComposer();
          loadChat();
        } else {
          // The search path is different: a just-sent message is not indexed the
          // instant it lands, so re-reading now would show nothing new and read
          // as a failed send. Deferred one beat.
          setTimeout(loadChat, 1200);
        }
      }).catch(function (e) {
        chatState.sending = false;
        if (err) err.textContent = String(e).slice(0, 120);
      });
    }

    // A room we could be speaking in after one join — either it exists and we
    // have not joined, or it does not exist and it is ours to create.
    function reachableRoom() {
      var r = chatState.room;
      return !!(r && (r.joined || r.room_id || r.can_create));
    }

    // The composer builds and wires itself in `syncComposer`, once it has a room
    // to send to. All that is left here is the one thing that is about THIS
    // window rather than about a composer: the map reads arrow keys and letters
    // as controls, so a composer that steers the board while you type is
    // unusable. Keys stop at the rail.
    function wireComposer() {
      var host = document.getElementById('rv-chat-entry');
      if (host) host.addEventListener('keydown', function (e) { e.stopPropagation(); });
    }

    return {
      chatState: chatState, objectTitle: objectTitle, defaultTopic: defaultTopic, objectWord: objectWord,
      mentionsObject: mentionsObject, wireChat: wireChat, loadMyPfp: loadMyPfp, resolveRoom: resolveRoom,
      paintComposerIdentity: paintComposerIdentity, inRoom: inRoom, loadChat: loadChat, loadRoomChat: loadChat,
      renderChat: renderChat, syncComposer: syncComposer, sendChat: sendChat, reachableRoom: reachableRoom,
      roomLink: roomLink, wireComposer: wireComposer, onCommsState: onCommsState,
    };
  };
})();
