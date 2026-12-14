// Comms — the room page: header actions, the topic, the upgrade and
// encryption notices, the pinned strip, the timeline with its rules and
// dividers, the typing and seen lines, and the composer mounted at the foot
// of the panel.
//
// Extracted from chat.js (2026-09-06). Collaborators arrive as a context so
// scripts/harness-tests/chatroom.test.mjs can drive it with a stub `invoke`
// and a stub StructsChatRow:
//
//   window.ChatRoom({ el, icon, byId, clear, invoke, go, S, Chat, render, pageHeader, noticeBlock,
//                     dayKey, dayLabel, refreshRooms, openRoom, typingLine, setMuted, setPinned,
//                     openSearch, pinnedStrip, seenLine, ruleNode, historyButton, messageNode,
//                     excerpt, editChip, cancelEdit, maybeLoadHistory, noteTyping, submit,
//                     complete, recall, resetCompletion, clearCompletionHint })
//     → { renderRoom, composer, replyChip }
(function () {
  'use strict';
  window.ChatRoom = function (ctx) {
    var el = ctx.el, icon = ctx.icon, byId = ctx.byId, clear = ctx.clear, invoke = ctx.invoke, go = ctx.go;
    var S = ctx.S, Chat = ctx.Chat || {}, render = ctx.render, pageHeader = ctx.pageHeader, noticeBlock = ctx.noticeBlock;
    var dayKey = ctx.dayKey, dayLabel = ctx.dayLabel, refreshRooms = ctx.refreshRooms, openRoom = ctx.openRoom;
    var typingLine = ctx.typingLine, setMuted = ctx.setMuted, openSearch = ctx.openSearch;
    var setPinned = ctx.setPinned || function () {};
    var pinnedStrip = ctx.pinnedStrip, seenLine = ctx.seenLine, ruleNode = ctx.ruleNode, historyButton = ctx.historyButton;
    var messageNode = ctx.messageNode, excerpt = ctx.excerpt, editChip = ctx.editChip, cancelEdit = ctx.cancelEdit;
    var maybeLoadHistory = ctx.maybeLoadHistory, noteTyping = ctx.noteTyping, submit = ctx.submit, complete = ctx.complete;
    var recall = ctx.recall, resetCompletion = ctx.resetCompletion, clearCompletionHint = ctx.clearCompletionHint;

    // WebKit versions used by the desktop app do not all size textareas to their content.
    var draftSizes = new WeakMap();
    function fitDraft(input, preservePlace = true) {
      if (!input || !document.documentElement.classList.contains('comms-desktop')) return;
      var width = input.clientWidth;
      if (!width) return;
      var previous = draftSizes.get(input);
      if (previous && previous.width === width && previous.value === input.value) return;
      var log = preservePlace && byId('chat-timeline');
      var follow = log && !S.historyPaused && log.scrollHeight - log.clientHeight - log.scrollTop <= 1;
      var writerTop = input.scrollTop;
      input.style.height = 'auto';
      input.style.height = (input.scrollHeight + input.offsetHeight - input.clientHeight) + 'px';
      input.scrollTop = writerTop;
      draftSizes.set(input, {width: width, value: input.value});
      if (follow) log.scrollTop = log.scrollHeight;
      if (log) Chat.updateJump?.();
    }
    Chat.fitDraft = fitDraft;
    window.addEventListener('resize', function () { fitDraft(byId('chat-input')); });

    // Your own player id, off your Matrix id (`@1-194:server`).
    function myPlayerId() {
      var m = S.profile && S.profile.user_id && /^@(\d+-\d+):/.exec(S.profile.user_id);
      return m ? m[1] : null;
    }

    // The width at which comms-desktop.css stacks the reply context above the
    // conversation (its `@media(max-width:1150px)`); one number, read twice.
    var STACK_WIDTH = 1150;
    var stackedContext = window.matchMedia?.('(max-width:' + STACK_WIDTH + 'px)');
    function contextHidden() { return S.replyContextHidden ?? (stackedContext?.matches || false); }
    stackedContext?.addEventListener('change', function () {
      if (S.view === 'room' && S.replyTo && S.replyContextHidden == null) render();
    });

    var thread = null;
    function threadKey() { return JSON.stringify([S.guildId, roomSpeaker().id, S.profile && S.profile.user_id, S.roomId, S.replyTo && (S.replyTo.thread_root || S.replyTo.event_id)]); }
    function loadThread(page) {
      if (page.loading || thread !== page || page.key !== threadKey()) return;
      page.loading = true; page.error = null;
      render();
      var actor = roomSpeaker().id, roomId = S.roomId, root = S.replyTo.thread_root || S.replyTo.event_id;
      if (!actor) {
        page.loading = false; page.error = 'Select a connected Comms account to read this thread.'; render(); return;
      }
      invoke('matrix_thread_page', { guildId: S.guildId, roomId: roomId, eventId: root, from: page.next || null, expectedActor: actor }).then(function (result) {
        if (thread !== page || page.key !== threadKey()) return;
        if (!result || result.actor !== actor || result.room_id !== roomId || result.event_id !== root)
          throw new Error('Thread history did not match this account and conversation. Reopen the thread.');
        if (!Array.isArray(result.messages)) throw new Error('Thread response unavailable');
        if (result.next_batch && (result.next_batch === page.next || page.cursors.indexOf(result.next_batch) >= 0)) throw new Error('Thread history did not advance. Try again.');
        var merged = new Map(page.messages.map(function (m) { return [m.event_id, m]; }));
        result.messages.forEach(function (m) { if (m && m.event_id) merged.set(m.event_id, m); });
        page.messages = Array.from(merged.values());
        page.next = result.next_batch || null;
        if (page.next) page.cursors.push(page.next);
        page.loaded = true;
      }).catch(function (error) {
        if (thread === page && page.key === threadKey()) page.error = String(error && error.message || error);
      }).finally(function () {
        page.loading = false;
        if (thread === page && page.key === threadKey()) render();
      });
    }

    // Context only: actions stay on the canonical timeline message. Do not
    // duplicate messageNode(), whose embeds and controls carry event IDs.
    function replyContext() {
      if (!S.replyTo || contextHidden() || !document.documentElement.classList.contains('comms-desktop')) return null;
      if (!thread || thread.key !== threadKey()) thread = { key: threadKey(), messages: [], cursors: [], next: null, loaded: false, loading: false, error: null };
      var page = thread;
      var target = S.replyTo, rootId = target.thread_root || target.event_id;
      var root = S.messages.find(function (m) { return m.event_id === rootId || m.echo_of === rootId; }) || (target.event_id === rootId ? target : null);
      var pane = el('aside', 'comms-reply-context');
      pane.setAttribute('aria-label', 'Reply context');
      var heading = pane.appendChild(el('div', 'comms-context-heading'));
      heading.appendChild(el('h2', null, target.thread_root ? 'Thread' : 'Reply context'));
      var close = heading.appendChild(el('button', null, 'Stop replying'));
      close.type = 'button';
      close.addEventListener('click', function () {
        S.replyTo = null; render();
        var input = byId('chat-input'); if (input) input.focus();
      });
      function entry(m, original) {
        var item = pane.appendChild(el('article', 'comms-context-message'));
        item.appendChild(el('h3', null, m.sender_name || m.sender || 'Message'));
        if (m.ts) {
          var time = item.appendChild(el('time', null, new Date(Number(m.ts)).toLocaleString()));
          if (!isNaN(new Date(Number(m.ts)).getTime())) time.dateTime = new Date(Number(m.ts)).toISOString();
        }
        item.appendChild(el('p', null, m.redacted ? 'Message removed' : (m.body || 'Open the message to inspect its content.')));
        if (ctx.linkToMessage && !S.messages.some(function (item) { return item.event_id === m.event_id; })) {
          ctx.linkToMessage(item, S.roomId, m, 'Read in context');
        } else if (ctx.jumpTo && m.event_id) {
          var jump = item.appendChild(el('button', null, original ? 'Show original message' : 'Show reply'));
          jump.type = 'button';
          jump.addEventListener('click', function () { ctx.jumpTo(m.event_id); });
        }
      }
      if (root) entry(root, true);
      else if (ctx.linkToMessage) ctx.linkToMessage(pane, S.roomId, {event_id:rootId}, 'Read original message');
      var merged = new Map(page.messages.map(function (m) { return [m.event_id, m]; }));
      if (target.event_id !== rootId) merged.set(target.event_id, target);
      S.messages.forEach(function (m) {
        var id = m.echo_of || m.event_id;
        if (id) merged.set(id, m);
      });
      var replies = Array.from(merged.values()).filter(function (m) {
        return (m.echo_of || m.event_id) !== rootId &&
          (m.thread_root === rootId || (!target.thread_root && m.reply_to === rootId));
      });
      replies.sort(function (a, b) { return (a.ts || 0) - (b.ts || 0); });
      pane.appendChild(el('h3', 'comms-context-count', replies.length + (replies.length === 1 ? ' loaded reply' : ' loaded replies')));
      if (page.error) { var error = pane.appendChild(el('p', 'comms-thread-error', page.error)); error.setAttribute('role', 'status'); }
      if (!page.loaded || page.next || page.error) {
        var more = pane.appendChild(el('button', 'comms-thread-more', page.loading ? 'Loading thread…' : (page.error ? 'Retry thread history' : (page.loaded ? 'Load older thread replies' : 'Load thread history'))));
        more.type = 'button'; more.disabled = page.loading;
        more.addEventListener('click', function () { loadThread(page); });
      }
      replies.forEach(function (m) { entry(m, false); });
      return pane;
    }

    var optionsRoom = null;
    var lastComposerState = null;
    function roomSpeaker() {
      var network = (S.networks || []).find(function (n) { return n.guild_id === S.guildId; });
      var id = network && network.user_id;
      return {id: id, profile: id && S.profile && S.profile.user_id === id ? S.profile : null};
    }
    function mountComposer(host) {
      var speaker = roomSpeaker(), profile = speaker.profile;
      var reply = S.replyTo, edit = S.editing;
      // A Matrix push repaints the timeline. Keep the editor mounted so WebKit
      // retains marked text, undo history, selection direction and field scroll.
      var state = JSON.stringify([S.guildId, S.roomId, speaker.id, S.profile && S.profile.user_id,
        document.documentElement.classList.contains('comms-desktop'),
        profile && [profile.display_name, profile.pfp_attrs, profile.avatar_published],
        reply && [reply.event_id, reply.thread_root, reply.sender_name, reply.sender, reply.body, contextHidden()],
        edit && [edit.event_id, edit.body]]);
      if (host.firstChild && state === lastComposerState) return;
      clear(host); host.appendChild(composer(speaker));
      lastComposerState = state;
    }
    function renderRoom() {
      var page = el('div', 'chat-page');
      var name = (S.room && (S.room.name || S.room.canonical_alias)) || S.roomId || '';

      var right = el('div', 'chat-header-actions');
      var roomKey = JSON.stringify([S.guildId, S.profile && S.profile.user_id, S.roomId]);
      var options = el('div', 'chat-room-options');
      options.id = 'chat-room-options';
      var toggle = el('button', 'sui-nav-btn', 'Room options');
      toggle.type = 'button';
      toggle.setAttribute('aria-controls', options.id);
      function showOptions(open) {
        optionsRoom = open ? roomKey : null;
        options.hidden = !open;
        toggle.setAttribute('aria-expanded', String(open));
      }
      showOptions(optionsRoom === roomKey);
      toggle.addEventListener('click', function () { showOptions(options.hidden); });
      options.addEventListener('keydown', function (event) {
        if (event.key === 'Escape') {
          event.preventDefault(); event.stopPropagation();
          showOptions(false); toggle.focus();
        }
      });

      var mapId = window.StructsRoomMapId && window.StructsRoomMapId(S.room);
      if (mapId) window.StructsChatMapAction(options, mapId, invoke);

      // A DM is with one player, and a battle is the other thing you do with
      // them: the simulator, opened addressed to them. First, because no other
      // room's header has it. A failure lands in this timeline.
      var peer = S.room && S.room.section === 'direct' && S.room.player_id;
      if (peer && peer !== myPlayerId()) {
        var fight = el('a', 'sui-nav-btn');
        fight.id = 'chat-room-challenge';
        fight.href = 'javascript:void(0)';
        fight.title = 'Challenge to a battle';
        fight.appendChild(icon('icon-raid sui-text-secondary'));
        fight.addEventListener('click', function () {
          invoke('sim_address_open', { playerId: peer })
            .catch(function (e) { if (Chat.say) Chat.say(String(e), true); });
        });
        right.appendChild(fight);
      }

      var who = el('a', 'sui-nav-btn');
      who.id = 'chat-room-people';
      who.href = 'javascript:void(0)';
      who.title = 'Who is here';
      who.appendChild(icon('icon-member sui-text-secondary'));
      who.addEventListener('click', function () { go('members'); });
      right.appendChild(who);

      var muted = !!(S.room && S.room.muted);
      var quiet = el('a', 'sui-nav-btn');
      quiet.id = 'chat-room-mute';
      quiet.href = 'javascript:void(0)';
      quiet.title = muted ? 'This room is silenced — let it speak again'
                          : 'Silence this room';
      quiet.appendChild(icon((muted ? 'icon-disabled sui-text-warning'
                                    : 'icon-alert sui-text-secondary')));
      quiet.addEventListener('click', function () { setMuted(!muted); });
      quiet.appendChild(el('span', '', muted ? 'Unmute room' : 'Mute room'));
      options.appendChild(quiet);

      // Pinned above every section, or not. The guild's own channels arrive
      // pinned; this is the same switch for those and for anything else. The
      // beacon is the mark the message pins already use.
      var isPinned = !!(S.room && S.room.home_rank != null);
      var pin = el('a', 'sui-nav-btn');
      pin.id = 'chat-room-pin';
      pin.href = 'javascript:void(0)';
      pin.title = isPinned ? 'Pinned above the list \u2014 unpin' : 'Pin this room above the list';
      pin.appendChild(icon(isPinned ? 'icon-beacon sui-text-primary' : 'icon-beacon sui-text-secondary'));
      pin.addEventListener('click', function () { setPinned(!isPinned); });
      pin.appendChild(el('span', '', isPinned ? 'Unpin room' : 'Pin room'));
      options.appendChild(pin);

      var find = el('a', 'sui-nav-btn');
      find.id = 'chat-room-search';
      find.href = 'javascript:void(0)';
      find.title = 'Search this conversation';
      find.appendChild(icon('icon-guild-directory sui-text-secondary'));
      find.addEventListener('click', function () { openSearch(true); });
      right.appendChild(find);

      var gear = el('a', 'sui-nav-btn');
      gear.href = 'javascript:void(0)';
      gear.title = 'Connection';
      gear.appendChild(icon('icon-menu sui-text-secondary'));
      gear.addEventListener('click', function () { go('connection'); });
      gear.appendChild(el('span', '', 'Connection'));
      options.appendChild(gear);
      if (Chat.canPing && Chat.canPing()) {
        var ping = el('button', 'sui-nav-btn', S.replyTo?.thread_root ? 'Share game objects in thread' : 'Prepare Ping');
        ping.type = 'button';
        ping.addEventListener('click', function () { showOptions(false); Chat.openPing(); });
        options.appendChild(ping);
      }
      right.appendChild(toggle);

      page.appendChild(pageHeader(name, function () { go('channels'); }, right));
      page.appendChild(options);

      // IRC has shown the topic since the beginning: it is the room's own
      // statement of what it is for, and hiding it behind a command wastes it.
      if (S.room && S.room.topic) {
        page.appendChild(el('div', 'chat-topic', S.room.topic));
      }

      // The room has been upgraded and the conversation is somewhere else. The
      // old room stays joinable and stays in the list, so nothing else would
      // tell a player they are talking to an empty room.
      if (S.room && S.room.replaced_by) {
        var moved = el('div', 'chat-encrypted chat-mod-moved');
        moved.appendChild(icon('icon-link-out sui-text-warning', 'sui-icon-md'));
        moved.appendChild(el('span', null,
          'This room has been replaced. The conversation continues in a new one.'));
        // NOT `go` — `var` hoists to the whole function, and a local of that
        // name shadows the module's `go()` navigator for every other handler in
        // this render, including the member-list button that has nothing to do
        // with upgrades.
        var goThere = el('a', 'chat-ref-action');
        goThere.href = 'javascript:void(0)';
        goThere.appendChild(el('span', null, 'Go there'));
        goThere.addEventListener('click', function () {
          var target = S.room.replaced_by;
          // Joining first: an upgraded room is usually one this account has
          // never been in, and opening it without joining shows an empty
          // screen that looks like the upgrade lost the history.
          invoke('matrix_join', { guildId: S.guildId, roomId: target })
            .catch(function () {})            // already in it is not a failure
            .then(function () { return refreshRooms(); })
            .then(function () { openRoom(target); });
        });
        moved.appendChild(goThere);
        page.appendChild(moved);
      }

      // Said once, at the top, because the alternative is a player scrolling a
      // wall of "encrypted message" wondering what is broken. Element makes
      // direct messages encrypted by default, so this is not a rare corner.
      if (S.room && S.room.encrypted) {
        var enc = el('div', 'chat-encrypted');
        enc.appendChild(icon('icon-key sui-text-warning', 'sui-icon-md'));
        enc.appendChild(el('span', null,
          'This conversation is end-to-end encrypted. Structs cannot read it \u2014 '
          + 'use a Matrix client with encryption to follow it.'));
        page.appendChild(enc);
      }

      var pins = pinnedStrip();
      if (pins) page.appendChild(pins);

      var scroll = el('div', 'chat-scroll');
      scroll.id = 'chat-timeline';
      scroll.tabIndex = 0;
      scroll.setAttribute('aria-label','Room messages');
      scroll.addEventListener('scroll', function () { Chat.updateJump(); maybeLoadHistory(); });
      // The top of the log says what is above it: more to come, or the beginning
      // of the room. Shown even when the visible log is EMPTY — a room whose
      // recent window happens to be quiet may still have history, and offering
      // no way to reach it is indistinguishable from having none.
      if (S.messages.length || S.moreHistory || S.loadingHistory) {
        scroll.appendChild(S.loadingHistory
          ? ruleNode('Loading')
          : (S.moreHistory ? historyButton(S.historyError) : ruleNode('Beginning')));
      }
      if (!S.messages.length) {
        if (!S.loadingHistory) scroll.appendChild(noticeBlock('Quiet', 'Nothing has been said here yet.'));
      } else {
        var dividerDone = false;
        // A challenge's thread folds into its card (chat-sim.js).
        var shown = Chat.simFolded ? S.messages.filter(function (m) { return !Chat.simFolded(m); }) : S.messages;
        shown.forEach(function (m, i) {
          var prev = i > 0 ? shown[i - 1] : null;

          // Day separator: a timeline with no dates is a timeline you cannot
          // date. Only between days, never above the first message.
          // An event line carries its own time, so a date rule between two of
          // them is noise on noise.
          // A gap has no time — it is a hole, not a moment — so it must not
          // drag a date rule in with it. Its `ts` of 0 dated it to the epoch
          // and printed "31 Dec 1969" above every break in the record.
          var timeless = m.kind === 'gap' || (prev && prev.kind === 'gap');
          if (prev && !timeless && dayKey(m.ts) !== dayKey(prev.ts)
              && !((m.kind === 'event') && (prev.kind === 'event'))) {
            scroll.appendChild(ruleNode(dayLabel(m.ts)));
          }

          // Unread divider: where you stopped reading, held still while you
          // read on. IRC has drawn this line since ircII and it is still the
          // fastest way to answer "what did I miss".
          if (!dividerDone && S.dividerTs && prev && Number(m.ts) > S.dividerTs
              && Number(prev.ts) <= S.dividerTs) {
            scroll.appendChild(ruleNode('New', true));
            dividerDone = true;
          }

          scroll.appendChild(messageNode(m, prev));
          if (!m.pending && typeof m.event_id === 'string' && m.event_id.startsWith('$')) {
            scroll.latestServerMessage = m;
          }
        });
      }
      var excerpt = S.readingWindow;
      if (excerpt?.cursor) {
        var newer = scroll.appendChild(el('div', 'chat-history')).appendChild(el('button', 'sui-screen-btn sui-mod-secondary',
          excerpt.changes ? 'Reading newer messages…' : excerpt.failed ? 'Retry newer messages' : 'Load newer messages'));
        newer.id = 'chat-load-newer';
        newer.type = 'button';
        newer.setAttribute('aria-disabled', String(!!excerpt.changes));
        newer.addEventListener('click', Chat.loadNewer);
      }
      var context = replyContext();
      if (context) {
        var workspace = page.appendChild(el('div', 'comms-conversation'));
        workspace.appendChild(scroll); workspace.appendChild(context);
      } else page.appendChild(scroll);

      var jump = el('button', 'sui-screen-btn sui-mod-secondary chat-jump-latest', 'Jump to latest');
      jump.id = 'chat-jump-latest';
      jump.type = 'button';
      jump.hidden = true;
      jump.addEventListener('click', function () { Chat.jumpLatest(); });
      page.appendChild(jump);

      // Between the log and the composer, where MSN put it: the one line that
      // tells you an answer is already being written.
      var typing = el('div', 'chat-typing');
      typing.id = 'chat-typing';
      typing.textContent = typingLine(S.typing);
      if (!S.typing.length) typing.classList.add('hidden');
      page.appendChild(typing);

      // Below it: who has seen what you last said. Both lines are about what
      // other people are doing right now, and neither is part of the
      // conversation — so neither belongs in the log itself.
      var seen = seenLine();
      if (seen) page.appendChild(seen);

      // The composer is mounted OUTSIDE the page, in its own host at the foot of
      // the panel — see chat.html. Rendering it into the page would put it back
      // inside the screen's border.
      var host = byId('chat-composer-host');
      if (host) mountComposer(host);
      return page;
    }

    // ── Composer ────────────────────────────────────────────────────────────
    // The game's ACTION BAR, not a form: a .sui-panel of chunks between two
    // panel edges — portrait chunk, connector, screen chunk, connector, button
    // chunk — exactly as ActionBarComponent assembles the HUD's bottom bars.
    // The metal frame, the inset screen and the button face are all the panel's
    // own art; nothing here draws a control of its own.
    // A chip above the bar naming what is being answered, with a way out. A
    // reply target you cannot see is one you forget you set, and the next
    // message goes somewhere surprising.
    function changeReplyTarget(next) {
      var previous = byId('chat-input');
      var selection = previous && [previous.selectionStart, previous.selectionEnd, previous.selectionDirection];
      S.replyTo = next;
      render();
      var editor = byId('chat-input');
      if (editor) {
        editor.focus({preventScroll:true});
        if (selection) editor.setSelectionRange(...selection);
      }
    }

    function replyChip() {
      if (!S.replyTo) return null;
      var m = S.replyTo;
      var chip = el('div', 'chat-reply-chip');
      chip.id = 'chat-reply-chip';
      chip.appendChild(icon('icon-incoming sui-text-secondary', 'sui-icon-sm'));
      var address = (m.thread_root ? 'Thread · ' : '') + (m.sender_name || m.sender);
      var who = chip.appendChild(el('span', 'chat-reply-who', address));
      who.title = address;
      chip.appendChild(el('span', 'chat-reply-text', excerpt(m.body)));
      if (document.documentElement.classList.contains('comms-desktop')) {
        if (/^\$[!-~]{1,254}$/.test(m.event_id) && (!m.thread_root || m.thread_root === m.event_id)) {
          var destination = el('select', 'comms-reply-destination');
          destination.setAttribute('aria-label', 'Reply destination');
          for (var choice of [['room', 'Room reply'], ['thread', 'Thread reply']]) {
            var option = el('option', null, choice[1]); option.value = choice[0]; destination.appendChild(option);
          }
          destination.value = m.thread_root ? 'thread' : 'room';
          destination.onchange = function () {
            if (S.replyTo !== m) return;
            changeReplyTarget(Object.assign({}, m, {thread_root: destination.value === 'thread' ? m.event_id : null}));
          };
          chip.insertBefore(destination, who);
          who.textContent = m.sender_name || m.sender;
        }
        var context = chip.appendChild(el('button', 'comms-context-toggle', contextHidden() ? 'Show context' : 'Hide context'));
        context.type = 'button'; context.setAttribute('aria-expanded', String(!contextHidden()));
        context.addEventListener('click', function () {
          S.replyContextHidden = !contextHidden(); render();
          var toggle = document.querySelector('.comms-context-toggle'); if (toggle) toggle.focus();
        });
      }

      var x = el('button', 'chat-reply-cancel');
      x.type = 'button';
      x.setAttribute('aria-label', 'Stop replying');
      x.title = 'Stop replying';
      x.appendChild(icon('icon-close sui-text-secondary', 'sui-icon-sm'));
      x.addEventListener('click', function () { if (S.replyTo === m) changeReplyTarget(null); });
      chip.appendChild(x);
      return chip;
    }

    function composer(speakerInfo) {
      var wrap = el('div', 'sui-panel-wrapper-fit-content');
      wrap.id = 'chat-composer';
      var chip = editChip() || replyChip();
      if (chip) wrap.appendChild(chip);
      // Filled in by `applyCompletion` while Tab is cycling. Written to
      // directly rather than through render(), which would rebuild the field
      // and throw away the caret mid-completion.
      var hint = el('div', 'chat-complete-hint');
      hint.id = 'chat-complete-hint';
      wrap.appendChild(hint);
      /* The shared composer in `chatrow.js`, which is this window's own panel.
       *
       * It was built inline here while `StructsChatRow.composer()` built a
       * near-copy for the raid rail — so the two drifted, and the rail grew a
       * `.sui-panel-chunk-spacer-indicator` bar under the face and a different
       * send-button wrapper. Same code now; the differences cannot come back. */
      speakerInfo = speakerInfo || roomSpeaker();
      var speakerId = speakerInfo.id, profile = speakerInfo.profile;
      if (document.documentElement.classList.contains('comms-desktop')) {
        var playerMatch = /^@(1-\d+):/.exec(speakerId || '');
        var identity = playerMatch ? playerMatch[1] : speakerId;
        var speaker = profile && profile.display_name && identity !== profile.display_name
          ? profile.display_name + ' · ' + identity : identity;
        var caption = el('div', 'chat-speaking-as', speakerId ? 'Speaking as ' + speaker : 'Sender unavailable');
        caption.id = 'chat-speaking-as';
        caption.title = caption.textContent;
        wrap.appendChild(caption);
      }
      var made = window.StructsChatRow.composer({
        inputId: 'chat-input',
        sendId: 'chat-send',
        portraitId: 'chat-composer-portrait',
        placeholder: S.replyTo?.thread_root ? 'Reply in thread' : 'Message, or /help',
        pfpAttrs: profile && profile.pfp_attrs,
      });
      var panel = made.node.firstChild;
      var input = made.input;
      if (caption) input.setAttribute('aria-describedby', caption.id);
      var send = made.send;
      var portrait = made.portrait;

      // Your face always renders in HERE. Whether anyone else can see it is a
      // different question — other clients read the homeserver's avatar, which
      // the app publishes for you. Say which state you are in, on the one
      // element that is already the subject.
      portrait.setAttribute('data-sui-mod-placement', 'top');
      portrait.setAttribute('data-sui-tooltip',
        !profile ? 'Sender portrait unavailable' : profile.avatar_published
          ? 'Your portrait is published — other clients see this face'
          : 'Your portrait is not published yet; it will be shortly');

      var cycling = false;
      function endCompletion() {
        cycling = false; resetCompletion(); clearCompletionHint();
      }
      input.addEventListener('blur', endCompletion);
      input.addEventListener('input', function () {
        endCompletion();
        fitDraft(input);
        noteTyping(input.value);
      });
      // The shared builder returns its own fit-content wrapper; this window
      // already has one (it carries the reply chip and the completion hint), so
      // only the panel moves across.
      wrap.appendChild(panel);

      input.addEventListener('keydown', function (e) {
        if (e.isComposing || e.keyCode === 229) return;
        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); return; }
        // Escape drops the reply first. Only once there is none does Escape
        // mean "leave the room" — the usual innermost-thing-first rule.
        if (e.key === 'Escape' && cycling) {
          e.preventDefault(); e.stopPropagation(); endCompletion(); return;
        }
        if (e.key === 'Escape' && S.editing) {
          e.preventDefault(); e.stopPropagation();
          cancelEdit();
          return;
        }
        if (e.key === 'Escape' && S.replyTo) {
          e.preventDefault(); e.stopPropagation();
          changeReplyTarget(null);
          return;
        }
        // An empty line has nothing to complete, so Tab moves focus on to the
        // Send button instead of being a dead key.
        if (e.key === 'Tab' && !input.value) return;
        if (e.key === 'Tab') {
          var matches = complete(input, e.shiftKey);
          fitDraft(input);
          if (matches) e.preventDefault();
          cycling = matches > 1;
          if (!cycling) resetCompletion();
          return;
        }
        // Up/Down walk what you have already sent — every IRC client and every
        // shell does this, and it is the fastest way to fix a typo or repeat a
        // command. Only from the ends of the line, so it never fights editing.
        if (e.key === 'ArrowUp' && input.selectionStart === 0) {
          e.preventDefault(); recall(input, -1); fitDraft(input); return;
        }
        if (e.key === 'ArrowDown' && input.selectionStart === input.value.length) {
          e.preventDefault(); recall(input, 1); fitDraft(input);
        }
      });
      send.addEventListener('click', submit);
      return wrap;
    }

    return { renderRoom: renderRoom, composer: composer, replyChip: replyChip };
  };
})();
