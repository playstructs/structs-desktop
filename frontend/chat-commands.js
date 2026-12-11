// Comms — the command line and the send path.
//
// IRC's best idea: the composer is also the command line. `submit` decides
// what a line is (an edit, an escaped slash, a command, a message);
// `runCommand` runs the table; `sendMessage` shows the optimistic echo and
// keeps a failed one on screen with a retry. `say` is the window talking to
// you: local only, never sent.
//
// Extracted from chat.js (2026-09-05). Every collaborator arrives as a
// context function, so this file never reaches into the chat closure:
//
//   window.ChatCommands({ byId, invoke, excerpt, go, openSearch, refreshRooms,
//                         startDm, commitEdit, rememberSent, resetCompletion,
//                         render, scrollToEnd, stopTyping, mentionsIn,
//                         atBottom, refCards, S, Chat })
//     → { SHORTCUTS, COMMANDS, submit, say, runCommand, sendMessage, retrySend }
(function () {
  'use strict';
  window.ChatCommands = function (ctx) {
    var byId = ctx.byId, invoke = ctx.invoke, excerpt = ctx.excerpt, go = ctx.go;
    var openSearch = ctx.openSearch, refreshRooms = ctx.refreshRooms, startDm = ctx.startDm;
    var commitEdit = ctx.commitEdit, rememberSent = ctx.rememberSent, resetCompletion = ctx.resetCompletion;
    var render = ctx.render, scrollToEnd = ctx.scrollToEnd, stopTyping = ctx.stopTyping, mentionsIn = ctx.mentionsIn;
    var atBottom = ctx.atBottom, refCards = ctx.refCards, S = ctx.S, Chat = ctx.Chat || {};

    // IRC's best idea: the composer is also the command line. No new UI, no menu
    // to hunt through, and everything the window can do has a name you can type.
    //
    // A leading "//" escapes, so a message that genuinely starts with a slash is
    // still sendable — the same escape ircII shipped in 1990.
    // Every key this window answers to, in one place — the handler runs from
    // this table and /help prints it, so a shortcut cannot exist without being
    // documented or be documented without existing.
    //
    // Entries with no `run` are handled where their context lives (inside the
    // composer, inside a field) and appear here only so the list is complete.
    var SHORTCUTS = [
      // P6-C: ⌘K is the Command palette here too, rooms first (chat-palette.js, B12:3).
      { keys: 'Ctrl/Cmd-K', help: 'Search rooms, then anything by its id',
        match: function (e) { return (e.metaKey || e.ctrlKey) && /^k$/i.test(e.key); },
        run: function () {
          if (Chat.palette) { Chat.palette.toggle(); return; }
          S.roomFilter = '';
          S.filterWanted = true;
          go('channels');
        } },
      { keys: 'Ctrl/Cmd-F', help: 'Search what was said',
        match: function (e) { return (e.metaKey || e.ctrlKey) && /^f$/i.test(e.key); },
        run: function () { openSearch(S.view === 'room'); } },
      { keys: 'Tab', help: 'Complete a name, an id or a command' },
      { keys: 'Up / Down', help: 'Walk back through what you have sent' },
      { keys: 'Shift+Enter', help: 'Add a new line to a message' },
      { keys: 'Enter', help: 'Send — or open the top match when filtering' },
      { keys: 'Escape', help: 'Back out one step: reply, edit, filter, then room' },
    ];
    Chat.SHORTCUTS = SHORTCUTS;

    var COMMANDS = [
      { name: 'me', args: '<action>', help: 'Send an action: * you wave' },
      { name: 'msg', args: '<player> [message]', help: 'Open a direct message' },
      { name: 'group', args: '<player> <player> …', help: 'Start a group with these players' },
      { name: 'join', args: '<room>', help: 'Join a room by name or alias' },
      { name: 'leave', args: '', help: 'Leave the room you are in' },
      { name: 'ping', args: '', help: 'Prepare a Ping for this room' },
      { name: 'topic', args: '', help: 'Show what this room is about' },
      { name: 'who', args: '', help: 'Who has spoken here' },
      { name: 'whois', args: '<player>', help: 'Look a player up' },
      { name: 'help', args: '', help: 'This list' },
    ];

    function submit() {
      var input = byId('chat-input');
      if (!input) return;
      var raw = String(input.value || '');
      var text = raw.trim();
      if (!text) return;
      // Validate the outgoing text before clearing the action bar. Local commands
      // such as /help have no thread body to validate.
      if (!S.editing) {
        var outgoing = text;
        if (text.startsWith('//')) outgoing = text.slice(1);
        else if (text.startsWith('/')) outgoing = /^\/me (.*)$/is.exec(text)?.[1]?.trim();
        if (outgoing && !actor()) {
          say('Select a connected Comms account before sending.', true);
          return;
        }
        if (outgoing && S.replyTo?.thread_root) {
          var excess = Array.from(outgoing).length - 2000;
          if (excess > 0) {
            say('Shorten this thread reply by ' + excess + (excess === 1 ? ' character.' : ' characters.'), true);
            return;
          }
        }
      }
      input.value = '';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      resetCompletion();

      rememberSent(text);

      // "//foo" → send the literal "/foo".
      // Editing takes the line before anything else does. A slash command typed
      // while editing would otherwise run instead of correcting the message,
      // which is a surprising way to lose a correction.
      if (S.editing) { commitEdit(text); return; }
      if (text.indexOf('//') === 0) { sendMessage(text.slice(1)); return; }
      if (text.charAt(0) === '/') { runCommand(text.slice(1)); return; }
      sendMessage(text);
    }

    // A line the window says to you: command output, errors, confirmations.
    // Local only — never sent, never leaves the client, dropped on room change.
    var localSeq = 0;
    function say(body, isError) {
      S.messages.push({
        event_id: 'local-' + (++localSeq),
        sender: 'system', sender_name: 'Comms', kind: 'notice',
        local: true, failed: !!isError, body: body, ts: Date.now(),
      });
      if (S.messages.length > 500) S.messages = S.messages.slice(-500);
      atBottom();                  // an answer to something you typed
      render();
      scrollToEnd();
    }
    Chat.say = say;

    /* A player id stands as it is; a name is asked of the directory and
     * must match exactly, or be the only player it finds. Null otherwise. */
    function resolvePlayer(tok) {
      var isId = /^\d+-\d+$/.test(tok);
      return invoke('matrix_people', { guildId: S.guildId, query: tok }).then(function (res) {
        var people = (res && res.people) || [];
        var hit = isId
          ? people.filter(function (p) { return p.player_id === tok; })[0]
          : people.filter(function (p) { return String(p.username || '').toLowerCase() === tok.toLowerCase(); })[0]
            || (people.length === 1 ? people[0] : null);
        /* The name is kept beside the id so the group is named after PEOPLE
         * — "Beverly-Mwangi, miner-2" — not after "1-271, 1-272". An id the
         * directory has not met still stands as itself. */
        var id = (hit && hit.player_id) || (isId ? tok : null);
        if (id && hit && hit.username) { S.groupNames = S.groupNames || {}; S.groupNames[id] = hit.username; }
        return id;
      }).catch(function () { return isId ? tok : null; });
    }

    function runCommand(line) {
      var sp = line.indexOf(' ');
      var name = (sp === -1 ? line : line.slice(0, sp)).toLowerCase();
      var rest = sp === -1 ? '' : line.slice(sp + 1).trim();

      switch (name) {
        case 'help':
          say('Commands:\n' + COMMANDS.map(function (c) {
            return '  /' + c.name + (c.args ? ' ' + c.args : '') + '  —  ' + c.help;
          }).join('\n') +
            '\nStart a message with // to send a literal slash.' +
            '\n\nKeys:\n' + SHORTCUTS.map(function (k) {
              return '  ' + k.keys + '  —  ' + k.help;
            }).join('\n'));
          return;

        case 'ping':
          if (rest) { say('Use /ping to choose the object and write a note.', true); return; }
          if (Chat.canPing && Chat.canPing()) Chat.openPing();
          else say('Ping is unavailable in this room.', true);
          return;

        case 'me':
          if (!rest) { say('/me needs something to do.', true); return; }
          sendMessage(rest, 'm.emote');
          return;

        case 'msg': {
          if (!rest) { say('/msg needs a player id or name.', true); return; }
          var m = /^(\S+)\s*([\s\S]*)$/.exec(rest);
          var who = m[1].replace(/^[@#]/, '');
          var body = m[2];
          startDm(who, body || null);
          return;
        }

        case 'group': {
          /* `/group 1-61 phoniffer beezhan` — ids as they are, names looked
           * up in the directory. One private room, everyone invited, opened
           * when the server answers; the same door the New Message page's
           * Add buttons use, so the two cannot drift. */
          var toks = rest.split(/\s+/).map(function (t) { return t.replace(/^[@#]/, ''); }).filter(Boolean);
          if (toks.length < 2) { say('/group needs two or more players.', true); return; }
          Promise.all(toks.map(resolvePlayer)).then(function (ids) {
            var missing = toks.filter(function (t, i) { return !ids[i]; });
            if (missing.length) { say('No player called ' + missing.join(', ') + '.', true); return; }
            S.groupPick = ids;
            S.groupName = '';
            if (typeof Chat.createGroup === 'function') return Chat.createGroup();
          }).catch(function (e) { say(String(e), true); });
          return;
        }

        case 'join':
          if (!rest) { say('/join needs a room.', true); return; }
          invoke('matrix_join', { guildId: S.guildId, roomId: rest })
            .then(function () { say('Joined ' + rest + '.'); return refreshRooms(); })
            .catch(function (e) { say(String(e), true); });
          return;

        case 'leave': {
          if (!S.roomId) { say('/leave only works inside a room.', true); return; }
          var leaving = S.roomId;
          invoke('matrix_leave', { guildId: S.guildId, roomId: leaving })
            .then(function () { go('channels'); })
            .catch(function (e) { say(String(e), true); });
          return;
        }

        case 'topic':
          say((S.room && S.room.topic) || 'This room has no topic.');
          return;

        case 'whois': {
          if (!rest) { say('/whois needs a player id.', true); return; }
          var pid = rest.split(/\s+/)[0].replace(/^[@#]/, '');
          // Reuses the reference machinery: the card /whois wants is exactly the
          // card an id in a message already produces.
          invoke('matrix_refs', { ids: [pid] })
            .then(function (res) {
              var card = (res && res.refs || [])[0];
              if (!card) { say('No ' + pid + ' on the chain.', true); return; }
              refCards[card.id] = card;
              S.openRefs[card.id] = 1;
              say(pid);
            })
            .catch(function (e) { say(String(e), true); });
          return;
        }

        case 'who': {
          var seen = {};
          S.messages.forEach(function (msg) {
            if (msg.local || !msg.sender_name) return;
            seen[msg.sender_name] = msg.sender_tag || '';
          });
          var names = Object.keys(seen).sort();
          say(names.length
            ? 'Heard from ' + names.length + ': ' + names.map(function (n) {
                return (seen[n] ? '[' + seen[n] + '] ' : '') + n;
              }).join(', ')
            : 'Nobody has spoken here yet.');
          return;
        }

        default:
          // Never send an unrecognised command as chat — the classic IRC
          // embarrassment is "/qui" arriving in the channel as a message.
          say('No command /' + name + '. Try /help.', true);
      }
    }
    Chat.runCommand = runCommand;

    // Optimistic echo: the message shows immediately, dimmed, and is replaced
    // when the homeserver echoes it back through sync. A send that fails stays
    // on screen in the error colour rather than disappearing with the text.
    var pendingSeq = 0;
    function actor() {
      return ctx.actor ? ctx.actor() : S.profile?.user_id;
    }
    function sendMessage(text, msgtype, retry) {
      var localId = 'pending-' + (++pendingSeq);
      var answering = retry ? retry.replyTo : S.replyTo;
      var sender = actor();
      if (!sender) { say('Select a connected Comms account before sending.', true); return; }
      var args = retry ? retry.args : {
        guildId: S.guildId, roomId: S.roomId, expectedActor: sender,
        body: text, msgtype: msgtype || null, mentions: mentionsIn(text),
        replyTo: answering ? { eventId: answering.event_id, sender: answering.sender, body: answering.body } : null,
      };
      if (!retry) {
        if (answering?.thread_root) args.eventId = answering.thread_root;
        S.replyTo = null;
      }
      var profile = S.profile?.user_id === sender ? S.profile : null;
      var msg = {
        event_id: localId,
        sender: sender,
        sender_name: profile?.display_name || sender,
        sender_tag: profile?.tag || null,
        body: text,
        kind: msgtype === 'm.emote' ? 'emote' : 'text',
        self: true, pending: true,
        ts: Date.now(),
        // The echo shows the quote too, so a reply looks like a reply the
        // instant it is written rather than when sync catches up.
        thread_root: args.eventId,
        reply_to: answering ? answering.event_id : undefined,
        reply_sender: answering ? answering.sender : undefined,
        reply_excerpt: answering ? excerpt(answering.body) : undefined,
      };
      S.messages.push(msg);
      stopTyping();
      // Your own message always wins the scroll — you just wrote it.
      atBottom();
      render();
      scrollToEnd();

      invoke(args.eventId ? 'matrix_thread_reply' : 'matrix_send', args)
        .then(function (res) {
          // Keep the local echo until sync delivers the real event; just stop
          // dimming it. dropEcho() removes it when the echo arrives.
          msg.pending = false;
          if (res && res.event_id) msg.echo_of = res.event_id;
          render();
        })
        .catch(function (e) {
          msg.pending = false;
          msg.failed = true;
          // The error goes BESIDE the message, never into it. Appending it to
          // the body entangled the player's own words with a diagnostic — so
          // copying the text to send again copied "— not sent (…)" with it, and
          // nothing could offer a retry without first un-mangling the string.
          msg.error = String(e);
          msg.retry = { text: text, msgtype: msgtype, replyTo: answering, args: args };
          render();
        });
    }

    // Send it again, exactly as it was written.
    //
    // The failed echo is dropped first: leaving it would put the same words on
    // screen twice, and the one that stays should be the attempt that is
    // actually in flight.
    function retrySend(m) {
      var again = m.retry;
      if (!again || !S.messages.includes(m)) return;
      if (again.args.guildId !== S.guildId || again.args.roomId !== S.roomId || again.args.expectedActor !== actor()) {
        say('Reopen the original conversation as the same player to retry this message.', true);
        return;
      }
      S.messages = S.messages.filter(function (x) { return x !== m; });
      sendMessage(again.text, again.msgtype, again);
    }
    Chat.retrySend = retrySend;


    return {
      SHORTCUTS: SHORTCUTS, COMMANDS: COMMANDS, submit: submit, say: say,
      runCommand: runCommand, sendMessage: sendMessage, retrySend: retrySend,
    };
  };
})();
