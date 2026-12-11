// Raid view — the planet room as the raid's crowd (r24 6C; board S2 frames
// 2–4, CANON r13 "The crowd is the planet room's joined members").
//
//   · `32 in the room`: the room's joined players (mcp_raid_room `in_room`).
//     No "watching" number: the app cannot see link viewers. Not read → no
//     count at all, never 0.
//   · Reactions per beat: the room carries the raid's REGISTRY beats as
//     notices (one per beat), and each beat's reactions are counted over the
//     room's members (Rust `tally`). Beats past the current block are not
//     drawn (a spectator sees no next beat).
//   · The crowd keys are text, with their meaning as their name: `GG, good
//     game` · `o7, salute` · `plus one`. Any other key shows as itself.
//   · Beats to this room: the per-room opt-in (mcp_raid_room_beats_set).
//
// Pure model + one DOM builder, so chatreactions.test.mjs can drive it with
// no window boot:
//
//   window.RaidCrowd = { model(room, upTo), render(doc, room, opts) → node,
//                        inRoomWords(room), toWords(beat), MEANING }
//
// Every word from the room (beat words name players) reaches the page as text.
(function () {
  'use strict';
  if (window.RaidCrowd) return;

  var SEP = ' · ';
  var MEANING = { GG: 'GG, good game', o7: 'o7, salute', '+1': 'plus one' };

  function num(v) { if (v == null || v === '') return null; var n = Number(v); return isFinite(n) ? n : null; }
  function commas(n) { return Math.round(Number(n)).toLocaleString('en-US'); }
  function str(v) { return v == null ? '' : String(v); }
  /** `2591376` → `376`: the board's beat label (the block's last three digits). */
  function shortBlock(b) { var s = String(b); return s.length > 3 ? s.slice(-3) : s; }

  /* The room as the crowd panel reads it. `upTo` (the chain head this window
   * last heard) hides any beat past it. */
  function model(room, upTo) {
    room = room || {};
    var head = num(upTo);
    var beats = (Array.isArray(room.beats) ? room.beats : []).filter(function (b) {
      return b && num(b.block) != null && (head == null || num(b.block) <= head);
    }).map(function (b) {
      return {
        block: num(b.block), words: str(b.words), eventId: str(b.event_id), total: num(b.total),
        keys: (Array.isArray(b.keys) ? b.keys : []).filter(function (k) { return k && str(k.key) && num(k.count) > 0; })
          .map(function (k) { return { key: str(k.key), count: num(k.count) }; }),
      };
    }).sort(function (a, b) { return a.block - b.block; });
    var counted = beats.filter(function (b) { return b.total != null; });
    var latest = counted.filter(function (b) { return b.total > 0; }).slice(-1)[0] || null;
    var max = counted.reduce(function (m, b) { return Math.max(m, b.total); }, 0);
    return { inRoom: num(room.in_room), beatsOn: room.beats_on === true, connected: room.connected === true,
      roomId: room.room_id || null, beats: beats, counted: counted.length > 0, latest: latest, max: max };
  }

  function inRoomWords(room) {
    var n = num(room && room.in_room);
    return n == null ? null : commas(n) + ' in the room';
  }
  /* What a beat is, in the crowd's words: the kill, the landing, else its block. */
  function toWords(b) {
    var w = str(b && b.words);
    if (/^landed\b/.test(w)) return 'the landing';
    if (/destroyed .*Command Ship$/.test(w)) return 'the kill';
    return 'block ' + shortBlock(b.block);
  }

  function el(doc, tag, cls, text) {
    var n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = String(text);
    return n;
  }

  function chip(doc, k) {
    var li = el(doc, 'li', 'rv-chip');
    li.setAttribute('data-key', k.key);
    li.appendChild(el(doc, 'span', 'k', k.key));
    li.appendChild(doc.createTextNode(' '));
    li.appendChild(el(doc, 'span', 'n', commas(k.count)));
    var meaning = MEANING[k.key] || k.key;
    li.setAttribute('title', meaning);
    li.setAttribute('aria-label', meaning + ', ' + commas(k.count));
    return li;
  }

  /* The crowd panel. `opts.upTo` (head), `opts.onBeats(on)` (the opt-in);
   * a room with no beats and no opt-in to offer draws nothing. */
  function render(doc, room, opts) {
    opts = opts || {};
    var m = model(room, opts.upTo);
    var box = el(doc, 'section', 'rv-crowd');
    box.setAttribute('aria-label', 'Crowd');
    var head = box.appendChild(el(doc, 'p', 'rv-crowd-h sui-text-label', 'Crowd'));
    head.setAttribute('role', 'heading');
    head.setAttribute('aria-level', '3');

    if (m.counted) {
      // Reactions · per block: one bar per beat, its height the beat's count.
      box.appendChild(el(doc, 'p', 'rv-crowd-s sui-text-tiny', 'Reactions' + SEP + 'per block'));
      var bars = box.appendChild(el(doc, 'div', 'rv-crowd-bars'));
      bars.setAttribute('role', 'img');
      var first = m.beats[0], last = m.beats[m.beats.length - 1];
      bars.setAttribute('aria-label', 'Reactions per block, ' + shortBlock(first.block) + ' to ' + shortBlock(last.block) + ': '
        + m.beats.map(function (b) { return shortBlock(b.block) + ' ' + (b.total == null ? 'no record' : b.total); }).join(', '));
      m.beats.forEach(function (b) {
        var bar = bars.appendChild(el(doc, 'span', 'rv-crowd-bar'));
        bar.setAttribute('data-block', String(b.block));
        bar.setAttribute('aria-hidden', 'true');
        bar.style.setProperty('--rv-bar', String(m.max ? (b.total || 0) / m.max : 0));
      });
      var ends = box.appendChild(el(doc, 'p', 'rv-crowd-ends sui-text-tiny'));
      ends.setAttribute('aria-hidden', 'true');
      ends.appendChild(el(doc, 'span', null, shortBlock(first.block)));
      ends.appendChild(el(doc, 'span', null, shortBlock(last.block)));
    }

    if (m.beats.length) {
      var list = box.appendChild(el(doc, 'ol', 'rv-beats sui-text-tiny'));
      list.setAttribute('aria-label', 'Beats, ' + m.beats.length);
      m.beats.forEach(function (b) {
        var li = list.appendChild(el(doc, 'li', 'rv-beat'));
        li.setAttribute('data-block', String(b.block));
        li.appendChild(el(doc, 'span', 'b', shortBlock(b.block)));
        li.appendChild(doc.createTextNode(' '));
        var words = el(doc, 'a', 'w', b.words);
        if (b.eventId && opts.linkBeat) opts.linkBeat(words, b);
        words.dataset.event = b.eventId;
        li.appendChild(words.hasAttribute('href') ? words : el(doc, 'span', 'w', b.words));
        if (b.total != null) {
          li.appendChild(doc.createTextNode(' '));
          var n = li.appendChild(el(doc, 'span', 'n', commas(b.total)));
          n.setAttribute('aria-label', commas(b.total) + (b.total === 1 ? ' reaction' : ' reactions'));
        }
      });
    }

    if (m.latest) {
      box.appendChild(el(doc, 'p', 'rv-crowd-to sui-text-paragraph', 'Reactions to ' + toWords(m.latest) + SEP + commas(m.latest.total)));
      var chips = box.appendChild(el(doc, 'ul', 'rv-chips'));
      chips.setAttribute('aria-label', 'Reactions to ' + toWords(m.latest) + ', ' + commas(m.latest.total));
      m.latest.keys.forEach(function (k) { chips.appendChild(chip(doc, k)); });
    }

    // The opt-in: this room hears the raid's beats from this install.
    if (m.connected && opts.onBeats) {
      var b = box.appendChild(el(doc, 'button', 'sui-screen-btn rv-crowd-opt', 'Beats to this room'));
      b.type = 'button';
      b.setAttribute('aria-pressed', m.beatsOn ? 'true' : 'false');
      b.addEventListener('click', function () { opts.onBeats(b.getAttribute('aria-pressed') !== 'true'); });
    }
    if (!m.beats.length && !(m.connected && opts.onBeats)) return null;
    return box;
  }

  window.RaidCrowd = { model: model, render: render, inRoomWords: inRoomWords, toWords: toWords, shortBlock: shortBlock, MEANING: MEANING };
})();
