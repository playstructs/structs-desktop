/* One chat message, drawn one way.
 *
 * Two windows show a conversation: the Comms window, and the raid viewer's
 * rail beside the map. The rail had its own `.rv-chat-*` markup that
 * approximated the real rows and drifted from them — a different sender
 * treatment, no clock, no run-collapsing, no event lines. Asked for twice as
 * "why is this styled in a unique way", which is the right question.
 *
 * So the row lives here, with `chat-rows.css`, and both windows render the
 * SAME component. Both files sit at the TOP LEVEL of `frontend/`, which is
 * repo-owned: `frontend/css/` is deleted and re-copied from the webapp
 * submodule by `scripts/sync.sh`, so a stylesheet placed there does not
 * survive a release build. It did not, once. What differs between them is not the row: it is what the
 * row can DO. A full timeline carries react, reply, pin, edit and delete; a
 * rail carries none of that. Those arrive through `opts.controls`, so the
 * embedded version is the same thing with less bolted on rather than a
 * lookalike written separately.
 */
(function (root) {
  'use strict';

  // A run from one sender collapses its header, but never across a gap long
  // enough that "when" stopped being obvious.
  var RUN_GAP_MS = 5 * 60 * 1000;

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;   // textContent, never innerHTML:
    return n;                                 // every body here is somebody
  }                                           // else's text.

  function fmtTime(ts) {
    if (!ts) return '';
    var d = new Date(Number(ts));
    if (isNaN(d.getTime())) return '';
    return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
  }

  function kindOf(m) { return (m && m.kind) || 'text'; }

  /* Should this message hide its sender header?
   *
   * Pure, and exported, because it is the rule most likely to be re-derived
   * slightly differently by a second caller — which is exactly what happened
   * to the rest of this row.
   */
  function continues(m, prev) {
    return !!(prev && m && prev.sender === m.sender && !prev.failed && !m.failed
      && kindOf(m) !== 'emote' && kindOf(prev) !== 'emote'
      && Math.abs(Number(m.ts) - Number(prev.ts)) < RUN_GAP_MS);
  }

  /* Render `m`, given the message before it.
   *
   * opts (all optional):
   *   controls(m, meta) — append interactive controls to the meta cluster
   *   onSender(m)       — makes the name clickable; omit and it is inert
   *   mentionsMe(body)  — fallback for clients that do not send `m.mentions`
   *   gapNode()         — what a break in the record looks like to this window
   */
  function render(m, prev, opts) {
    opts = opts || {};
    var kind = kindOf(m);

    // A break in the record is not something anyone said, so it is not a
    // message. A history that reads as continuous and is not is the one kind
    // of wrong a log must never be.
    if (kind === 'gap') {
      return opts.gapNode ? opts.gapNode() : el('div', 'chat-event', 'some messages are missing');
    }

    // A room event — joined, left, renamed — is not conversation. One dim
    // line naming who did what, and no sender header.
    if (kind === 'event') {
      var ev = el('div', 'chat-event');
      ev.appendChild(el('span', 'chat-event-who', m.sender_name || m.sender));
      ev.appendChild(el('span', 'chat-event-what', m.body || ''));
      ev.appendChild(el('span', 'chat-event-time', fmtTime(m.ts)));
      return ev;
    }

    var wrap = el('div', 'chat-msg');
    if (m.event_id) wrap.setAttribute('data-event', m.event_id);
    if (m.pending) wrap.classList.add('chat-msg-pending');
    if (m.failed) wrap.classList.add('chat-msg-failed');

    // An emote is one line, IRC's way: "* Netlag waves". A header above it
    // would say the name twice.
    if (kind === 'emote') {
      var line = el('div', 'chat-msg-body chat-mod-emote');
      line.appendChild(el('span', null,
        '* ' + (m.sender_name || m.sender) + ' ' + (m.body || '')));
      wrap.appendChild(line);
      wrap.appendChild(el('div', 'chat-msg-time', fmtTime(m.ts)));
      wrap.classList.add('chat-mod-oneline');
      return wrap;
    }

    if (continues(m, prev)) wrap.classList.add('chat-mod-cont');
    // `mentions_me` is the sender saying so via `m.mentions` — exact. The
    // word-boundary guess is only for clients that do not send it.
    if (!m.self && (m.mentions_me || (opts.mentionsMe && opts.mentionsMe(m.body)))) {
      wrap.classList.add('chat-mod-mention');
    }

    var head = el('div', 'chat-msg-head');
    var who = el('div', 'chat-msg-sender' + (m.self ? ' chat-mod-self' : ''));
    // No portrait on the message line, deliberately. The game's portrait is a
    // fixed 72px composition cropped to head-and-shoulders; at name height it
    // is a sliver of scalp. Portraits go where they have room.
    if (m.sender_tag) who.appendChild(el('span', 'chat-msg-tag', '[' + m.sender_tag + ']'));
    who.appendChild(el('span', null, m.sender_name || m.sender));
    if (m.player_id && !m.self && opts.onSender) {
      who.classList.add('chat-mod-addressable');
      who.title = 'Message ' + (m.sender_name || m.player_id);
      who.addEventListener('click', function () { opts.onSender(m); });
    }
    head.appendChild(who);

    var meta = el('div', 'chat-msg-meta');
    if (m.admin) meta.appendChild(el('div', 'sui-badge sui-mod-warning', 'Admin'));
    // Shown, never hidden: a message that quietly becomes different text is
    // how a conversation gets rewritten under the people reading it.
    if (m.edited) meta.appendChild(el('span', 'chat-msg-edited', 'edited'));
    if (opts.controls) opts.controls(m, meta);
    // The clock last, so it sits at the end of the row whatever precedes it.
    meta.appendChild(el('div', 'chat-msg-time', fmtTime(m.ts)));
    head.appendChild(meta);
    wrap.appendChild(head);
    return wrap;
  }

  /* The composer, as the COMMS WINDOW builds it.
   *
   * This function used to be a second opinion about that window rather than
   * the same code: Comms hand-built its panel and never called here, so the
   * two drifted and the rail was the one that looked wrong. The differences
   * were not cosmetic —
   *
   *   - a `.sui-panel-chunk-spacer-indicator` under the portrait. In the
   *     game's `#notification-dialogue` that 48px image fills the height the
   *     action bar's BATTERY occupies beside it. With nothing beside it, it
   *     draws a lone horizontal bar under the face that reads as a broken
   *     progress meter. Comms has never had one.
   *   - the send button in `.sui-dialogue-btn-chunk-col` under a
   *     `.sui-panel-chunk-spacer-btn-a`, where Comms uses the
   *     `.sui-action-bar-btn-group` every HUD action button is built from.
   *   - `sui-mod-shrink` missing from the message chunk, so it could not give
   *     ground in a narrow rail.
   *
   * Comms is the reference now, and Comms calls this. One implementation, so
   * "make it look like the chat window" is not a thing that can drift again.
   *
   * Returns `{ node, input, send, portrait, battery }` so each window wires
   * its own behaviour around the same shape. `battery` is null unless the
   * host asked for one with `battery: true`.
   */
  function composer(opts) {
    opts = opts || {};
    var panel = el('div', 'sui-panel sui-theme-player chat-composer-panel');
    panel.appendChild(el('div', 'sui-panel-edge-left'));

    // ── Portrait chunk: the player, in the game's own portrait well.
    var pChunk = el('div', 'sui-panel-chunk chat-composer-portrait');
    var pScreen = el('div', 'sui-screen');
    var portrait = el('div', 'sui-screen-portrait');
    if (opts.portraitId) portrait.id = opts.portraitId;
    // `.sui-screen-portrait-image` is the action bar's own frame, with its own
    // crop. Nesting the roster frame inside it crops the portrait twice.
    var well = el('div', 'sui-screen-portrait-image');
    if (root.StructsPfp) root.StructsPfp.fillPortrait(well, opts.pfpAttrs);
    portrait.appendChild(well);
    pScreen.appendChild(portrait);
    pChunk.appendChild(pScreen);

    /* Optionally, the charge battery under it — the second `.sui-screen` the
     * HUD's action bars carry, same five chunks. Opt-in because it answers
     * "can I act right now", which is the raid rail's question and not every
     * host's. Nothing stands in for it when absent: Comms simply has the
     * portrait, and that is the arrangement that looks right. */
    var battery = null;
    if (opts.battery) {
      var bScreen = el('div', 'sui-screen');
      battery = el('div', 'sui-screen-battery');
      for (var bi = 0; bi < 5; bi++) battery.appendChild(el('div', 'sui-battery-chunk'));
      bScreen.appendChild(battery);
      pChunk.appendChild(bScreen);
    }
    panel.appendChild(pChunk);

    panel.appendChild(el('div', 'sui-panel-connector chat-composer-portrait-join'));

    // ── Message chunk: the panel's inset screen. `shrink` as well as `grow` —
    //    a 240px rail needs this one to give ground.
    var iChunk = el('div', 'sui-panel-chunk sui-mod-grow sui-mod-shrink');
    var iScreen = el('div', 'sui-screen sui-screen-full-width');
    var field = el('div', 'sui-screen-dialogue sui-theme-neutral');
    /* A TEXTAREA, two lines tall.
     *
     * The portrait and the battery stack to about 92px while a single-line
     * field used ~26 of it, so the panel was mostly empty either side of the
     * message — the one thing in it people actually look at. Two lines also
     * make a paste or a long sentence readable before you send it.
     *
     * Enter still sends; Shift+Enter takes the newline, which every host here
     * already implements by preventing the default on a bare Enter. The
     * history recall in Comms guards on caret-at-start / caret-at-end, so it
     * keeps working and now yields to line movement in between, which is what
     * a two-line field should do. */
    var input = document.createElement('textarea');
    input.rows = 2;
    if (opts.inputId) { input.id = opts.inputId; input.name = opts.inputId; }
    input.placeholder = opts.placeholder || 'Message';
    input.title = 'Enter to send · Shift+Enter for a new line';
    input.autocomplete = 'off';
    input.maxLength = opts.maxLength || 4000;
    field.appendChild(input);
    iScreen.appendChild(field);
    iChunk.appendChild(iScreen);
    panel.appendChild(iChunk);

    panel.appendChild(el('div', 'sui-panel-connector sui-panel-style-medium-to-default'));

    // ── Button chunk: a `.sui-panel-btn` in a `.sui-action-bar-btn-group`,
    //    the same pair every action button in the HUD is built from.
    var bChunk = el('div', 'sui-panel-chunk sui-theme-player');
    var group = el('div', 'sui-action-bar-btn-group');
    var send = el('a', 'sui-panel-btn sui-mod-default');
    if (opts.sendId) send.id = opts.sendId;
    send.href = 'javascript:void(0)';
    send.setAttribute('aria-label', 'Send message');
    send.appendChild(el('i', 'sui-icon-md icon-arrow'));
    group.appendChild(send);
    bChunk.appendChild(group);
    panel.appendChild(bChunk);

    panel.appendChild(el('div', 'sui-panel-edge-right'));

    var wrap = el('div', 'sui-panel-wrapper-fit-content');
    wrap.appendChild(panel);
    return { node: wrap, input: input, send: send, portrait: portrait,
             battery: battery };
  }

  /* Everything UNDER the head: what this answers, what was said, and who
   * reacted to it.
   *
   * `render()` deliberately stops at the head, because the three windows that
   * draw a message disagree about what goes beneath it — and so all three grew
   * their own `chat-msg-body`. The raid rail's was one line; the Terminal's
   * would have been a fourth. The parts they AGREE on live here now, and what
   * a window adds arrives through hooks:
   *
   *   fill(node, text)   how this window renders text (linkified, ref-aware).
   *                      Default: textContent — never innerHTML, because every
   *                      body here is somebody else's text.
   *   onJump(eventId)    make the reply quote a pointer you can follow.
   *   onReact(key)       make the reactions clickable.
   *   mediaUrl(mxc)      resolve an image; without it the filename stands in.
   *
   * Returns null for the kinds `render()` already drew whole (gap, event,
   * emote) so a caller can append unconditionally.
   */
  function body(m, opts) {
    opts = opts || {};
    var kind = kindOf(m);
    if (kind === 'gap' || kind === 'event' || kind === 'emote') return null;
    var frag = document.createDocumentFragment();

    /* What this answers: one line, a POINTER back rather than a copy. The full
     * text is already up there in the room, and Matrix's compatibility
     * fallback quote is the sender's words rearranged by their client. */
    if (m.reply_to) {
      var q = el('a', 'chat-reply-quote');
      q.href = 'javascript:void(0)';
      q.appendChild(el('span', 'chat-reply-who', m.reply_sender || 'a message'));
      q.appendChild(el('span', 'chat-reply-text', m.reply_excerpt || '…'));
      if (opts.onJump) {
        q.title = 'Go to the message this answers';
        q.addEventListener('click', function () { opts.onJump(m.reply_to); });
      }
      frag.appendChild(q);
    }
    /* A thread is a grouping none of these windows draw. Saying so is honest;
     * showing the attached quote would put words in the sender's mouth. */
    else if (m.thread_root) {
      frag.appendChild(el('div', 'chat-reply-quote chat-mod-thread', 'In a thread'));
    }

    /* A picture is shown, not described — in the box `chat-rows.css` already
     * defines, so the three windows frame it identically. An `mxc://` needs an
     * authenticated fetch to become a URL, so a window that has not wired one
     * says the filename rather than drawing a broken image. */
    if (kind === 'image' && m.mxc) {
      var box = el('div', 'chat-image');
      if (opts.mediaUrl) {
        var img = el('img', 'chat-image-img');
        img.alt = m.body || 'image';
        img.title = m.body || '';
        img.src = opts.mediaUrl(m.mxc);
        box.appendChild(img);
      } else {
        box.appendChild(el('div', 'chat-image-loading', m.body || 'image'));
      }
      frag.appendChild(box);
    } else {
      var b = el('div', 'chat-msg-body'
        + (kind === 'notice' ? ' chat-mod-notice' : kind === 'unknown' ? ' chat-mod-unknown' : ''));
      var said = window.StructsChatText ? window.StructsChatText.flat(m.body) : m.body || '';
      if (opts.fill) opts.fill(b, said);
      else b.textContent = said;
      frag.appendChild(b);
    }

    var rx = reactions(m, opts.onReact);
    if (rx) frag.appendChild(rx);
    return frag;
  }

  /* Who reacted, and with what. `mine` is why the row is a control and not a
   * readout: clicking the key you already sent takes it back. */
  function reactions(m, onReact) {
    var list = (m && m.reactions) || [];
    if (!list.length) return null;
    var row = el('div', 'chat-reactions');
    list.forEach(function (r) {
      // `sui-badge chat-reaction` — the same chip the Comms window builds, so
      // one stylesheet dresses all three windows.
      var chip = el(onReact ? 'a' : 'span', 'sui-badge chat-reaction' + (r.mine ? ' chat-mod-mine' : ''));
      if (onReact) { chip.href = 'javascript:void(0)'; chip.addEventListener('click', function () { onReact(r.key, r.mine); }); }
      chip.appendChild(el('span', 'chat-reaction-key', r.key));
      chip.appendChild(el('span', 'chat-reaction-count', String(r.count)));
      // "Who agreed to the plan" is the whole point in a guild room.
      if (r.who && r.who.length) chip.title = r.who.join(', ');
      row.appendChild(chip);
    });
    return row;
  }

  /* What a timeline shows instead of messages.
   *
   * A title and a sentence, not a bare line of hint text. This is the state a
   * channel is MOST often seen in — a raid window opens on a planet nobody has
   * discussed yet — so it is the one that has to look like the real thing.
   */
  function notice(title, detail, isError) {
    var box = el('div', 'chat-notice' + (isError ? ' chat-mod-error' : ''));
    box.appendChild(el('div', 'chat-notice-title', title));
    if (detail) box.appendChild(el('div', 'sui-text-paragraph', detail));
    return box;
  }


  /* Ids in a message, as LINKS, in the sentence.
   *
   * Moved here from the Terminal (2026-09-09) for the reason the row and the
   * body were: three surfaces draw a message, and only one of them turned
   * `2-15361` into something you could open. The link is the same everywhere;
   * what OPENING one does belongs to the host, through `onOpen(id)` — the
   * Terminal opens a card window, the raid rail opens a raid view, and a host
   * that can do neither gets the id as text, which is not a door.
   */
  var ID_IN_TEXT = /(\d{1,2}-\d{1,9})/g;
  /* A LINK, and nothing more. The chip — icon, border, badge — was decoration
   * on top of the one thing that matters, which is that the id can be
   * opened. It dresses like every other link in the game. */
  function idChip(id, onOpen, href) {
    var link = el(onOpen || href ? 'a' : 'span', 'cm-id', id);
    if (onOpen || href) {
      link.href = href || 'javascript:void(0)';
      link.title = 'Open ' + id;
      if (onOpen) link.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); onOpen(id); });
      else { link.target = '_blank'; link.rel = 'noopener'; }
    }
    return link;
  }
  function idChips(text, onOpen, hrefFor) {
    var frag = document.createDocumentFragment();
    var src = String(text || '');
    var at = 0, m;
    ID_IN_TEXT.lastIndex = 0;
    while ((m = ID_IN_TEXT.exec(src))) {
      /* A boundary on BOTH sides. Without it `5-260550` matches inside a
       * longer run of digits and `2026-09-09` reads as a fleet — the same
       * id-prefix trap as everywhere else in this codebase, in a sentence. */
      var before = m.index ? src.charAt(m.index - 1) : '';
      var after = src.charAt(m.index + m[0].length);
      if (/[0-9A-Za-z_-]/.test(before) || /[0-9-]/.test(after)) continue;
      if (m.index > at) frag.appendChild(document.createTextNode(src.slice(at, m.index)));
      var href = hrefFor && hrefFor(m[1]);
      frag.appendChild(idChip(m[1], hrefFor && !href ? null : onOpen, href));
      at = m.index + m[0].length;
    }
    if (at < src.length) frag.appendChild(document.createTextNode(src.slice(at)));
    return frag;
  }

  /* ── A room, as the channel list draws it ──────────────────────────────
   *
   * The portrait and the sub-line of a room row, shared so any list of rooms
   * (the Channels page, the simulator's Post to…) draws a room one way.
   * `h` carries the window's own helpers ({ pfpPortrait, icon, fmtCount });
   * each falls back to a plain one here.
   */
  function countText(n) {
    n = Number(n) || 0;
    if (n >= 1e6) { var m = n / 1e6; return (m >= 10 ? Math.round(m) : Math.round(m * 10) / 10) + 'M'; }
    if (n >= 1000) { var k = n / 1000; return (k >= 10 ? Math.round(k) : Math.round(k * 10) / 10) + 'K'; }
    return String(n);
  }
  /* Whether this is a PERSON is the server's classification (`section`), not
   * something to infer from having a player id: a DM with a bot has none. */
  function roomIsDm(r) { return !!(r && (r.section === 'direct' || r.pfp_attrs || r.player_id)); }

  /* What fills `.sui-result-row-portrait`: a direct message's portrait, SN
   * Corp's own mark on the Structs-wide channels, or the room's glyph. */
  function roomMark(r, h) {
    h = h || {};
    if (roomIsDm(r)) {
      // A direct message IS a person — the same portrait the roster shows.
      if (h.pfpPortrait) return h.pfpPortrait(r.pfp_attrs);
      var frame = el('div', 'sui-result-row-portrait-image pfp-frame');
      if (root.StructsPfp) root.StructsPfp.fillPortrait(frame, r.pfp_attrs);
      return frame;
    }
    if (r.home_rank != null && r.default_pin) {
      /* The Structs-wide channels are SN Corp's, on its homeserver, for every
       * player: its own mark, straight into the portrait as the webapp's Guild
       * Directory draws a guild logo (`.sui-result-row-portrait img` fills
       * it). A room the PLAYER pinned keeps its own glyph. */
      var mark = document.createElement('img');
      mark.className = 'chat-room-mark';
      mark.src = 'img/logo-snc.gif';
      mark.alt = '';
      return mark;
    }
    var well = el('div', 'sui-result-row-portrait-icon chat-room-icon');
    var name = r.system ? 'icon-computer' : (r.icon || 'icon-beacon');
    well.appendChild(h.icon ? h.icon(name, 'sui-icon-md') : el('i', 'sui-icon sui-icon-md ' + name));
    return well;
  }

  /* A room row's sub-line: who a DM is with, how many a channel holds. An
   * invitation says who asked. A count the server has not given is no line
   * at all — absence is not zero. Answers '' when there is nothing to say. */
  function roomSub(r, h) {
    var fmt = (h && h.fmtCount) || countText;
    if (r.player_id) return (r.tag ? '[' + r.tag + '] ' : '') + 'PID #' + r.player_id;
    if (r.invited) return r.invited_by ? 'Invited by ' + r.invited_by : 'You have been invited';
    // "2 Players" under a direct message counts a conversation, which is not
    // a fact anybody wants.
    if (r.section === 'direct') return '';
    return Number(r.members) > 0 ? fmt(r.members) + (Number(r.members) === 1 ? ' Player' : ' Players') : '';
  }

  root.StructsChatRow = {
    roomMark: roomMark,
    roomSub: roomSub,
    notice: notice,
    idChips: idChips,
    body: body,
    reactions: reactions,
    composer: composer,
    render: render,
    continues: continues,
    fmtTime: fmtTime,
    RUN_GAP_MS: RUN_GAP_MS,
  };
})(typeof window !== 'undefined' ? window : globalThis);
