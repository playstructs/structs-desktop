// Comms — what the reader is doing: announcing that we are typing, following
// the conversation only while AT the conversation, and loading history as
// the reader scrolls up.
//
// Yanking someone to the bottom because a message arrived while they were
// reading scrollback is the single most annoying thing a chat client does.
//
// Extracted from chat.js (2026-09-06). Collaborators arrive as a context so
// scripts/harness-tests/chatscroll.test.mjs can drive it with a stub `invoke`
// and no window boot:
//
//   window.ChatScroll({ byId, invoke, render, S, Chat })
//     → { noteTyping, stopTyping, atBottom, scrollToEnd, maybeLoadHistory, loadHistory,
//         noteScrollPosition, keepPlace, following }
(function () {
  'use strict';
  window.ChatScroll = function (ctx) {
    var byId = ctx.byId, invoke = ctx.invoke, render = ctx.render, S = ctx.S, Chat = ctx.Chat || {};

    // ── Announcing that we are typing ──────────────────────────────────────
    // Throttled hard. The homeserver keeps believing a notice for 20 seconds, so
    // one every 8 is plenty — sending on every keystroke would put a request on
    // the wire per character.
    var typingSentAt = 0;
    var typingStopTimer = null;
    var typingTarget = null;
    var TYPING_REFRESH_MS = 8000;
    var TYPING_IDLE_MS = 5000;

    function noteTyping(value) {
      var actor = ctx.actor();
      if (typingTarget && (typingTarget.guildId !== S.guildId || typingTarget.roomId !== S.roomId || typingTarget.expectedActor !== actor)) stopTyping();
      if (!S.roomId || !actor) return;
      // A slash command is not a message being written to the room, and a
      // cleared box means the thought was abandoned.
      var writing = !!String(value || '').trim() && String(value).charAt(0) !== '/';
      if (typingStopTimer) { clearTimeout(typingStopTimer); typingStopTimer = null; }

      if (!writing) { stopTyping(); return; }
      var now = Date.now();
      if (now - typingSentAt > TYPING_REFRESH_MS) {
        typingSentAt = now;
        typingTarget = { guildId: S.guildId, roomId: S.roomId, expectedActor: actor };
        invoke('matrix_typing', { guildId: typingTarget.guildId, roomId: typingTarget.roomId, expectedActor: typingTarget.expectedActor, typing: true })
          .catch(function () {});
      }
      // Stop claiming to type once the keyboard goes quiet, rather than waiting
      // for the server's timeout to lapse.
      typingStopTimer = setTimeout(stopTyping, TYPING_IDLE_MS);
    }

    function stopTyping() {
      if (typingStopTimer) { clearTimeout(typingStopTimer); typingStopTimer = null; }
      if (!typingTarget) return;
      var target = typingTarget;
      typingSentAt = 0;
      typingTarget = null;
      invoke('matrix_typing', { guildId: target.guildId, roomId: target.roomId, expectedActor: target.expectedActor, typing: false })
        .catch(function () {});
    }
    Chat.noteTyping = noteTyping;
    Chat.stopTyping = stopTyping;

    // ── Scroll anchoring ───────────────────────────────────────────────────
    // Follow the conversation only while the reader is AT the conversation.
    // Yanking someone to the bottom because a message arrived while they were
    // reading scrollback is the single most annoying thing a chat client does.
    var STICK_SLACK_PX = 48;

    function atBottom() {
      var t = byId('chat-timeline');
      if (!t) return true;
      // jsdom has no layout — every measurement is 0, which reads as "at the
      // bottom", which is the right default for a fresh room.
      return t.scrollHeight - t.scrollTop - t.clientHeight <= STICK_SLACK_PX;
    }

    function scrollToEnd() {
      var t = byId('chat-timeline');
      if (t) t.scrollTop = t.scrollHeight;
      updateJump();
    }

    function updateJump() {
      var jump = byId('chat-jump-latest');
      if (!jump) return;
      jump.hidden = !S.historyPaused && atBottom();
      if (jump.hidden) S.unseenEvents?.clear();
      jump.setAttribute('aria-disabled', S.latestLoading ? 'true' : 'false');
      var n = S.unseenEvents?.size || 0;
      var count = n === 100 ? '99+ new messages' : n === 1 ? '1 new message' : n + ' new messages';
      var action = S.latestLoading ? 'Reading latest…' : S.latestFailed ? 'Retry latest messages' : 'Jump to latest';
      var label = n ? count + ' · ' + action : action;
      if (jump.textContent !== label) jump.textContent = label;
    }

    Chat.updateJump = updateJump;


    // Near the top means "show me what came before". 120px of lead-in so the
    // page is already arriving by the time the reader gets there.
    var HISTORY_TRIGGER_PX = 120;

    function maybeLoadHistory() {
      var t = byId('chat-timeline');
      if (!t || S.view !== 'room' || !S.roomId) return;
      if (S.loadingHistory || S.historyError || !S.moreHistory) return;
      if (t.scrollTop > HISTORY_TRIGGER_PX) return;
      loadHistory();
    }

    async function loadHistory() {
      if (S.loadingHistory || !S.moreHistory) return;
      var room = S.roomId, guild = S.guildId, visit = S.roomVisit;
      var actor = ctx.actor(), cursor = S.historyCursor || null;
      var beforeEvent = cursor ? null : S.messages.find(m => m.event_id?.startsWith('$'))?.event_id || null;
      var read = S.historyRead = {};
      function currentVisit() {
        return S.guildId === guild && S.roomId === room && S.roomVisit === visit && S.historyRead === read && ctx.actor() === actor;
      }
      var originalAnchor = firstVisibleEvent();
      S.historyError = false;
      S.loadingHistory = true;
      render(originalAnchor);
      var loadingAnchor = firstVisibleEvent();
      try {
        if (!actor) throw Error('Comms account unavailable');
        const visited = new Set();
        for (let page = 0; page < 4; page++) {
          visited.add(cursor);
          const res = await invoke('matrix_backfill', {
            guildId:guild, roomId:room, limit:40, expectedActor:actor, beforeEvent, cursor
          });
          if (!currentVisit()) return;
          if (res?.actor !== actor || res.room_id !== room || !Array.isArray(res.messages) ||
              typeof res.more !== 'boolean' || (res.more && (typeof res.next !== 'string' || !res.next || visited.has(res.next)))) {
            throw Error('Invalid history page');
          }
          cursor = S.historyCursor = res.next || null;
          beforeEvent = null;
          S.moreHistory = res.more;
          const have = new Set(S.messages.map(m => m.event_id).filter(Boolean));
          const older = res.messages.filter(m => {
            if (!m.event_id) return true;
            if (have.has(m.event_id)) return false;
            have.add(m.event_id);
            return true;
          });
          if (older.length) {
            S.messages = older.concat(S.messages);
            break;
          }
          if (!res.more) break;
        }
        wasAtBottom = false;
      } catch {
        if (currentVisit()) S.historyError = true;
      } finally {
        if (currentVisit()) {
          S.loadingHistory = false;
          S.historyRead = null;
          var latestAnchor = firstVisibleEvent();
          // The loading marker can be shorter than the button at the top.
          // Restore the original offset unless the reader moved during the request.
          var samePlace = latestAnchor && latestAnchor.event === loadingAnchor?.event &&
            Math.abs(latestAnchor.offset - loadingAnchor.offset) < 1;
          render(samePlace ? originalAnchor : latestAnchor);
        }
      }
    }
    Chat.loadHistory = loadHistory;

    // Called before a re-render decides whether to follow.
    var wasAtBottom = true;
    var readingAnchor = null;
    function noteScrollPosition(wasHistorical) {
      wasAtBottom = atBottom();
      readingAnchor = wasAtBottom && !wasHistorical ? null : firstVisibleEvent();
      return readingAnchor;
    }

    function firstVisibleEvent() {
      var log = byId('chat-timeline');
      if (!log) return;
      var edge = log.getBoundingClientRect().top;
      var first = Array.from(log.children).find(function (row) {
        return row.dataset.event && row.getBoundingClientRect().bottom > edge;
      });
      if (first) return {event: first.dataset.event, offset: first.getBoundingClientRect().top - edge};
    }

    function restoreAnchor(t, anchor) {
      if (!anchor?.event) return false;
      var row = Array.from(t.children).find(function (child) { return child.dataset.event === anchor.event; });
      if (!row) return false;
      t.scrollTop += row.getBoundingClientRect().top - t.getBoundingClientRect().top - anchor.offset;
      return true;
    }

    function keepPlace(prevTop, sameRoom, savedAnchor) {
      var t = byId('chat-timeline');
      if (!t) return;
      if (savedAnchor && restoreAnchor(t, savedAnchor)) { updateJump(); return; }
      if ((wasAtBottom && !S.historyPaused) || sameRoom === false) { scrollToEnd(); return; }
      t.scrollTop = prevTop;
      restoreAnchor(t, readingAnchor);
      updateJump();
    }

    // Whether the next render follows the conversation to its end. Opening a
    // room and sending a message both say yes; reading history says no.
    function following(v) {
      if (arguments.length) wasAtBottom = !!v;
      return wasAtBottom;
    }

    return {
      noteTyping: noteTyping, stopTyping: stopTyping, atBottom: atBottom, scrollToEnd: scrollToEnd, updateJump: updateJump,
      maybeLoadHistory: maybeLoadHistory, loadHistory: loadHistory, noteScrollPosition: noteScrollPosition,
      keepPlace: keepPlace, following: following,
    };
  };
})();
