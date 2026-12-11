// Comms — one message in the timeline: the shared row from chatrow.js plus
// what only a full timeline has (react, reply, pin, edit, delete), the body
// with the ids and links inside it marked, the quote line, the rows for
// whatever it named, pictures, and the labelled rules between messages.
//
// The body is textContent for every character: it is split on span
// boundaries and each piece is set as text, so no markup from a federated
// homeserver is ever parsed. The only nodes added are ones this file creates.
//
// Extracted from chat.js (2026-09-06). Collaborators arrive as a context so
// scripts/harness-tests/chatmessage.test.mjs can drive it with a stub
// `invoke` and a stub StructsChatRow:
//
//   window.ChatMessage({ el, invoke, render, mentionsMe, startDm, refCards, refCard, refUnfurl, wantRefs,
//                        ID_RE, REF_KINDS, loadHistory, retrySend, workCard, serverIdOf,
//                        reactButton, reactionRow, editButton, deleteButton, replyButton,
//                        pinToggle, isPinned, jumpTo, replyWho, S, Chat })
//     → { messageNode, trimUrl, refIdsIn, spansIn, fillBody, linkChip, idChip,
//         historyButton, imageNode, ruleNode, URL_RE, unfurlPlan }
(function () {
  'use strict';
  window.ChatMessage = function (ctx) {
    var el = ctx.el, invoke = ctx.invoke, render = ctx.render, mentionsMe = ctx.mentionsMe, startDm = ctx.startDm;
    var refCards = ctx.refCards, refCard = ctx.refCard, refUnfurl = ctx.refUnfurl, wantRefs = ctx.wantRefs, ID_RE = ctx.ID_RE, REF_KINDS = ctx.REF_KINDS;
    var loadHistory = ctx.loadHistory, retrySend = ctx.retrySend, workCard = ctx.workCard, serverIdOf = ctx.serverIdOf;
    var reactButton = ctx.reactButton, editButton = ctx.editButton, deleteButton = ctx.deleteButton;
    var replyButton = ctx.replyButton, pinToggle = ctx.pinToggle, isPinned = ctx.isPinned, jumpTo = ctx.jumpTo, replyWho = ctx.replyWho;
    var S = ctx.S, Chat = ctx.Chat || {};

    function messageNode(m, prev, source) {
      const simulator = source?.sim || ctx;
      const reactions = source?.reactions || ctx;
      // A run that took first place on a challenge: the one line its thread
      // puts in the room (chat-sim.js).
      if (!m.redacted && m.sim && m.thread_root && simulator.simLine) {
        var sl = simulator.simLine(m);
        if (sl) return sl;
      }
      /* The shared row from `chatrow.js`, plus what only a full timeline has.
       *
       * The presentation — event lines, emotes, run-collapsing, the mention
       * rail, the clock — moved there so the raid viewer's rail could draw the
       * SAME rows instead of a lookalike that had already drifted from these.
       * What stays here is what the rail does not have: react, reply, pin, edit
       * and delete, handed over as a `controls` hook.
       */
      var wrap = window.StructsChatRow.render(m, prev, {
        gapNode: function () { return ruleNode('some messages are missing', true); },
        mentionsMe: mentionsMe,
        // Any player is directly addressable, so their name is the affordance.
        onSender: function (msg) { startDm(msg.player_id); },
        controls: function (msg, meta) {
          // Pinning lives on the message, revealed on hover — always visible it
          // would be a column of beacons down a conversation nobody is pinning.
          // The id the SERVER knows this by: a message you just sent still
          // carries its local echo id, but the send already came back with the
          // real one — and without this, the message you most want to take back
          // is the one message with no controls at all.
          var serverId = serverIdOf(msg);
          if (msg.pending || !serverId || msg.redacted) return;
          if (source) { meta.appendChild(reactions.reactButton(msg,serverId)); return; }
          if (S.view !== 'room') return;
          meta.appendChild(reactButton(msg, serverId));
          meta.appendChild(replyButton(msg, serverId));
          // Use the observed state-event capability, including room-specific thresholds.
          if (S.room && S.room.can_pin_messages === true) {
            meta.appendChild(pinToggle(msg, isPinned(serverId), serverId));
          }
          // Editing remains own-only; removing others requires an observed room capability.
          if (msg.self && msg.kind !== 'notice' && !msg.guild_plan) {
            meta.appendChild(editButton(msg, serverId));
          }
          if (msg.kind !== 'notice' && (msg.self || (S.room && S.room.can_redact_others === true))) {
            meta.appendChild(deleteButton(msg, serverId));
          }
        },
      });
      // Events and emotes are complete rows on their own — the rest of this
      // function is the body, the quote line and the attachments beneath a head.
      var kind = m.kind || 'text';
      if (kind === 'gap' || kind === 'event' || kind === 'emote') return wrap;
      if (m.redacted) { wrap.appendChild(el('div','chat-msg-body','Message removed.')); return wrap; }

      // Part of a thread, which this window does not group. Saying so is honest;
      // showing the quote Matrix attaches for compatibility would put words in
      // the sender's mouth they never chose — see `render_event`.
      const quotedId=m.reply_to || m.thread_root;
      if (quotedId) {
        const title=m.reply_to?'Go to the message this answers':'Go to what this thread is about';
        const link=source ? source.link(wrap,quotedId,title) : ctx.roomMessageLink?.(wrap,quotedId,title);
        const quote=link || (!source && el('button'));
        if (quote) {
          if (!link) {
            quote.type='button';
            quote.addEventListener('click',()=>jumpTo(quotedId));
          }
          quote.className='chat-reply-quote'+(m.reply_to?'':' chat-mod-thread');
          quote.title=title;
          quote.replaceChildren(el('span','chat-reply-who',m.reply_to?replyWho(m):'In a thread'));
          if (m.reply_to) quote.appendChild(el('span','chat-reply-text',m.reply_excerpt || '…'));
          wrap.insertBefore(quote,wrap.firstChild);
          wrap.classList.add('chat-mod-reply');
        }
      }

      var kind = m.kind || 'text';

      // A picture is shown, not described. The filename stays as the alt text
      // and the tooltip, so it is still knowable.
      if (kind === 'image' && m.mxc) {
        wrap.appendChild(imageNode(m));
        var imgReacts = reactions.reactionRow(m);
        if (imgReacts) wrap.appendChild(imgReacts);
        return wrap;
      }

      var body = el('div', 'chat-msg-body');
      if (kind === 'emote') body.classList.add('chat-mod-emote');
      else if (kind === 'notice') body.classList.add('chat-mod-notice');
      else if (kind === 'unknown') body.classList.add('chat-mod-unknown');
      var plan = unfurlPlan(m);
      fillBody(body, m.body || '', m.local, plan.auto);
      wrap.appendChild(body);

      // What the message named, under it, as rows that open to cards. Local
      // lines get them too — /whois is exactly "show me this card".
      if (plan.ids.length) {
        // Only what will be drawn is looked up: a repeat that stays a link
        // costs no chain read until somebody opens it.
        var wanted = plan.ids.filter(function (id) {
          return plan.auto[id] || S.openRefs[id] || plan.held.indexOf(id) !== -1;
        });
        if (wanted.length) wantRefs(wanted);
        var key = msgKey(m);
        var rows = el('div', 'chat-refs');
        var drawn = 0;
        plan.ids.forEach(function (id) {
          if (!plan.auto[id] && !S.openRefs[id]) return;
          var card = refCards[id];
          if (!card) return;
          rows.appendChild(refUnfurl
            ? refUnfurl(card, key + '|' + id, plan.bare && !!m.local)
            : refCard(card));
          drawn++;
        });
        // Named, new to the conversation, and past the cap: counted, not drawn.
        var held = plan.held.filter(function (id) { return refCards[id] && !S.openRefs[id]; });
        if (held.length) {
          var more = el('a', 'chat-ref-more');
          more.appendChild(el('span', 'sui-text-label-block', '+' + held.length + ' more'));
          more.href = 'javascript:void(0)';
          more.title = 'Show ' + held.join(', ');
          more.addEventListener('click', function (ev) {
            ev.stopPropagation();
            held.forEach(function (id) { S.openRefs[id] = 1; });
            render();
          });
          rows.appendChild(more);
        }
        if (rows.childNodes.length) wrap.appendChild(rows);
        // A message that is ONLY an id said nothing the row does not: the row
        // stands in for it. Until the row exists the id stays, as text.
        if (plan.bare && drawn) body.classList.add('hidden', 'chat-mod-bare');
      }

      // Why it did not send, and a way to send it again. The text itself is
      // untouched, so retrying needs no un-mangling and copying it copies only
      // what was written.
      if (m.failed && m.retry) {
        var fail = el('div', 'chat-send-failed');
        fail.appendChild(el('span', 'chat-send-failed-why', 'Not sent — ' + (m.error || '')));
        var again = el('a', 'chat-ref-action');
        again.href = 'javascript:void(0)';
        again.appendChild(el('span', null, 'Try again'));
        again.addEventListener('click', function () { retrySend(m); });
        fail.appendChild(again);
        wrap.appendChild(fail);
      }

      // A battle: the challenge row, and the body it stands in for.
      if (m.sim && simulator.simNode) {
        var sim = simulator.simNode(m);
        if (sim) {
          // In the unfurl column, like every other card.
          var col = el('div', 'chat-refs');
          col.appendChild(sim);
          wrap.appendChild(col);
          if (simulator.hidesBody && simulator.hidesBody(m)) body.classList.add('hidden', 'chat-mod-bare');
        }
      }

      // P6-C: a ping — its card stands in for the body (kind, live refs, the Note).
      if (m.ping && ctx.pingNode) {
        var pg = ctx.pingNode(m,source);
        if (pg) {
          var pcol = el('div', 'chat-refs');
          pcol.appendChild(pg);
          wrap.appendChild(pcol);
          if (window.StructsPing?.hasFallback(m)) body.classList.add('hidden', 'chat-mod-bare');
        }
      }

      if (m.guild_plan && window.StructsGuildPlanPost) {
        const network = source?.guildId || S.guildId;
        const post = window.StructsGuildPlanPost({message:m, network, open:route=>{
          if ((source && !source.current()) || S.guildId !== network) throw Error('Network changed.');
          if (window.__BOARD_WEB__) location.assign('console/index.html#'+route);
          else return invoke('open_console_window', {route});
        }});
        if (post) { wrap.appendChild(post); body.classList.add('hidden', 'chat-mod-bare'); }
      }

      var work = source ? source.work.workCard(m) : workCard(m);
      if (work) wrap.appendChild(work);

      // Last, under everything: reactions are about the message, so they belong
      // below all of it rather than between the text and its cards.
      var reacts = reactions.reactionRow(m);
      if (reacts) wrap.appendChild(reacts);
      return wrap;
    }

    /* Which of the ids a message names unfurl on their own.
     *
     * Every NEW object does, up to MAX_ROWS. An object somebody named in the
     * last few messages does not: a room arguing about one raid names it in
     * every other line, and the row is already on screen. Its id stays a link
     * that opens the row here. A message that is only an id always shows it —
     * the row is all that message says.
     *
     * A pure function of the timeline, so every repaint agrees with the last.
     */
    var MAX_ROWS = 3;
    var NEAR_MESSAGES = 8;
    var NEAR_MS = 15 * 60 * 1000;

    function msgKey(m) {
      return String(serverIdOf(m) || m.event_id || m.local_id || ('t' + (m.ts || 0)));
    }
    function namedJustAbove(m, id) {
      var list = S.messages || [];
      var at = list.indexOf(m);
      if (at <= 0) return false;
      var looked = 0;
      for (var i = at - 1; i >= 0 && looked < NEAR_MESSAGES; i--) {
        var p = list[i];
        var k = p.kind || 'text';
        if (k === 'gap' || k === 'event' || !p.body) continue;
        if (m.ts && p.ts && Number(m.ts) - Number(p.ts) > NEAR_MS) return false;
        looked++;
        if (refIdsIn(p.body).indexOf(id) !== -1) return true;
      }
      return false;
    }
    function unfurlPlan(m) {
      var plan = { ids: [], auto: {}, held: [], bare: false };
      if (!m || !m.body) return plan;
      plan.ids = refIdsIn(m.body);
      if (!plan.ids.length) return plan;
      // A work frame (offer, result, done) is a machine's line and draws its
      // own card. Its ids stay links: a busy work room named 54 structs in 54
      // lines, and unfurling them cost a row each and a minute of chain reads
      // before anything a person had written got its turn.
      if (m.work) return plan;
      // A battle this app posted is its own card; its body is generated.
      if (m.sim && !m.sim.pasted) return plan;
      // P6-C: a ping draws its own refs, live; its ids stay links.
      if (m.ping) return plan;
      plan.bare = plan.ids.length === 1 && String(m.body).trim() === plan.ids[0];
      var shown = 0;
      plan.ids.forEach(function (id) {
        if (!plan.bare && namedJustAbove(m, id)) return;
        if (shown >= MAX_ROWS) { plan.held.push(id); return; }
        plan.auto[id] = 1;
        shown++;
      });
      return plan;
    }
    Chat.unfurlPlan = unfurlPlan;

    // Links. Only http/https are even looked for — Rust refuses anything else,
    // but not offering it in the first place is the better half of that.
    var URL_RE = /https?:\/\/[^\s<>"'`]+/g;
    // Trailing punctuation is almost always the sentence, not the link:
    // "see https://example.com." should not open ".com."
    function trimUrl(u) {
      return u.replace(/[.,;:!?)\]}'"]+$/, '');
    }

    // Everything in a body worth marking, in the order it appears.
    // The ids a message REFERENCES — spans of kind 'id', deduped in order.
    // Not `idsIn`: that one does not know about links, and an id inside a URL is
    // part of the URL. Using different answers for "mark it" and "card it" made
    // a linked planet id produce a card it had no visible chip for.
    function refIdsIn(body) {
      var out = [];
      spansIn(body).forEach(function (sp) {
        if (sp.kind === 'id' && out.indexOf(sp.text) === -1) out.push(sp.text);
      });
      return out;
    }
    Chat.refIdsIn = refIdsIn;

    function spansIn(body) {
      var out = [];
      var m;
      URL_RE.lastIndex = 0;
      while ((m = URL_RE.exec(body)) !== null) {
        var url = trimUrl(m[0]);
        if (url) out.push({ at: m.index, len: url.length, kind: 'url', text: url });
      }
      ID_RE.lastIndex = 0;
      while ((m = ID_RE.exec(body)) !== null) {
        var id = m[2];
        var at = m.index + m[1].length;
        if (!REF_KINDS[parseInt(id.split('-')[0], 10)]) continue;
        // An id inside a URL is part of the URL, not a reference.
        var inUrl = out.some(function (s) {
          return s.kind === 'url' && at >= s.at && at < s.at + s.len;
        });
        if (!inUrl) out.push({ at: at, len: id.length, kind: 'id', text: id });
      }
      out.sort(function (a, b) { return a.at - b.at; });
      return out;
    }
    Chat.spansIn = spansIn;

    // Write a message body, marking the ids and links inside it.
    //
    // Still textContent for every character: the body is split on span
    // boundaries and each piece is set as text, so no markup from a federated
    // homeserver is ever parsed. The only nodes added are ones this function
    // creates.
    // `auto` is the plan's map of ids that unfurl on their own; without one
    // (a caller with no timeline) the first id is the one that does.
    function fillBody(node, body, isLocal, auto) {
      if (isLocal) { node.textContent = body; return; }
      var spans = spansIn(body);
      if (!spans.length) { node.textContent = body; return; }

      var ids = refIdsIn(body);
      var at = 0;
      spans.forEach(function (sp) {
        if (sp.at < at) return;                    // overlapped by an earlier span
        if (sp.at > at) node.appendChild(document.createTextNode(body.slice(at, sp.at)));
        node.appendChild(sp.kind === 'url'
          ? linkChip(sp.text)
          // Built in a helper so each chip's handler closes over ITS id: `var`
          // in a loop is function-scoped, and inline closures would every one of
          // them capture the last id in the message.
          : idChip(sp.text, auto ? !!auto[sp.text] : ids[0] === sp.text));
        at = sp.at + sp.len;
      });
      if (at < body.length) node.appendChild(document.createTextNode(body.slice(at)));
    }

    // A link opens in the SYSTEM browser, never in the app. The full target is
    // the tooltip, because the text of a link in a chat message is written by a
    // stranger and the destination is the only thing worth trusting.
    function linkChip(url) {
      var a = el('a', 'chat-link', url);
      a.href = 'javascript:void(0)';
      a.title = url;
      a.addEventListener('click', function (ev) {
        ev.stopPropagation();
        invoke('matrix_open_url', { url: url }).catch(function (e) {
          a.classList.add('chat-mod-refused');
          a.title = String(e);
        });
      });
      return a;
    }

    // An id whose row is already under the message is just the id. One whose
    // row is not — named above, or past the cap — opens it here.
    function idChip(id, unfurled) {
      var chip = el('span', 'chat-id', id);
      if (unfurled) { chip.title = id; return chip; }
      chip.classList.add('chat-mod-openable');
      chip.title = (S.openRefs[id] ? 'Hide ' : 'Show ') + id;
      chip.addEventListener('click', function (ev) {
        ev.stopPropagation();
        if (S.openRefs[id]) delete S.openRefs[id]; else S.openRefs[id] = 1;
        render();
      });
      return chip;
    }

    // Scrolling up loads history on its own; this is for anyone who would rather
    // ask, and it doubles as the marker saying more exists.
    function historyButton(failed) {
      var wrap = el('div', 'chat-history');
      var btn = el('button', 'sui-screen-btn sui-mod-secondary', failed ? 'Retry loading earlier messages' : 'Load earlier');
      btn.id = 'chat-load-earlier';
      btn.addEventListener('click', loadHistory);
      wrap.appendChild(btn);
      return wrap;
    }

    // ── Pictures ──────────────────────────────────────────────────────────────
    // Media is authenticated on a modern homeserver, so the bytes come through
    // Rust (which holds the token) as a data URI. The element is laid out from
    // the event's own dimensions BEFORE they arrive, so the timeline does not
    // jump when each picture lands.
    var mediaCache = {};

    function imageNode(m) {
      var box = el('div', 'chat-image');
      var img = el('img', 'chat-image-img');
      img.alt = m.body || 'image';
      img.title = m.body || '';
      // Reserve the space the picture will take, scaled into the column.
      var w = Number(m.width) || 0;
      var h = Number(m.height) || 0;
      if (w > 0 && h > 0) {
        var shown = Math.min(w, 320);
        box.style.width = shown + 'px';
        box.style.aspectRatio = w + ' / ' + h;
      }

      var have = mediaCache[m.mxc];
      if (have && have.data_url) {
        img.src = have.data_url;
        box.appendChild(img);
      } else if (have && have.error) {
        box.appendChild(el('div', 'chat-image-failed', have.error));
      } else {
        box.appendChild(el('div', 'chat-image-loading', m.body || 'image'));
        if (!have) {
          mediaCache[m.mxc] = { pending: true };
          invoke('matrix_media', { guildId: S.guildId, mxc: m.mxc, size: 320 })
            .then(function (res) { mediaCache[m.mxc] = res; render(); })
            .catch(function (e) {
              // Refused (an SVG, something oversized) or simply unreachable:
              // say so in place rather than leaving an empty frame.
              mediaCache[m.mxc] = { error: String(e) };
              render();
            });
        }
      }
      return box;
    }

    // A labelled hairline across the timeline. `alert` makes it the unread
    // divider rather than a date.
    function ruleNode(label, alert) {
      var rule = el('div', 'chat-rule' + (alert ? ' chat-mod-alert' : ''));
      rule.appendChild(el('span', 'chat-rule-line'));
      rule.appendChild(el('span', 'chat-rule-label', label));
      rule.appendChild(el('span', 'chat-rule-line'));
      return rule;
    }

    return {
      messageNode: messageNode, trimUrl: trimUrl, refIdsIn: refIdsIn, spansIn: spansIn, fillBody: fillBody,
      linkChip: linkChip, idChip: idChip, historyButton: historyButton, imageNode: imageNode, ruleNode: ruleNode,
      URL_RE: URL_RE, unfurlPlan: unfurlPlan,
    };
  };
})();
