// Comms — object references: the cards drawn for every `<type>-<index>` id
// a message names.
//
// Every noun in Structs is an id and players already talk in them. Finding
// those in a message and showing a small summary is the single biggest
// thing chat can do for a game whose whole vocabulary is ids. The boundary
// is strict on BOTH sides: `1-194` and `1-1945` are different objects, and
// a loose match attributes one to the other.
//
// Extracted from chat.js (2026-09-05). Collaborators arrive as a context so
// scripts/harness-tests/chatrefs.test.mjs can drive it with a stub `invoke`
// and no window boot:
//
//   window.ChatRefs({ el, icon, invoke, fmtCount, go, pfpPortrait, presenceDot,
//                     render, rentForm, startDm, S, Chat })
//     → { ID_RE, REF_KINDS, refCard, refUnfurl, wantRefs, flushRefs, cardNote, cards,
//         menuItems, primaryOf }
(function () {
  'use strict';
  window.ChatRefs = function (ctx) {
    var el = ctx.el, icon = ctx.icon, invoke = ctx.invoke, fmtCount = ctx.fmtCount, go = ctx.go;
    var pfpPortrait = ctx.pfpPortrait, presenceDot = ctx.presenceDot, render = ctx.render;
    var rentForm = ctx.rentForm, startDm = ctx.startDm, S = ctx.S, Chat = ctx.Chat || {};

    // Every noun in Structs is a `<type>-<index>` id and players already talk in
    // them. Finding those in a message and showing a small summary is the single
    // biggest thing chat can do for a game whose whole vocabulary is ids.
    //
    // The boundary is strict on BOTH sides: `1-194` and `1-1945` are different
    // objects, and a loose match attributes one to the other.
    var ID_RE = /(^|[^0-9A-Za-z_-])(\d{1,2}-\d{1,9})(?![0-9-])/g;
    // Only types a reader cares about. MIRRORS refs.rs::is_referenceable and
    // must be changed with it — allocations and infusions are plumbing, and a
    // card that says nothing is worse than plain text. A provider (10) earns one
    // because it is an offer you can act on.
    //
    // Exposed so the tests can hold both copies to the same list.
    var REF_KINDS = { 0: 1, 1: 1, 2: 1, 4: 1, 5: 1, 9: 1, 10: 1 };
    Chat.REF_KINDS = REF_KINDS;
    Chat.ID_RE = ID_RE;

    // id → card, or `false` while a lookup is in flight, or null when the chain
    // had nothing. Shared across the whole timeline: a room arguing about one
    // raid names it in every other line.
    var refCards = {};
    var refQueue = [];
    var refTimer = null;
    // Bounded like the Rust cache it mirrors. A long session in busy rooms names
    // a great many objects, and none of this is worth keeping forever.
    var REF_CACHE_MAX = 400;

    function trimRefCache() {
      var keys = Object.keys(refCards);
      if (keys.length <= REF_CACHE_MAX) return;
      // Oldest-first by insertion, which is the order Object.keys gives for
      // string keys that are not array indices. Anything currently open by hand
      // is kept: it is on screen.
      keys.slice(0, keys.length - REF_CACHE_MAX).forEach(function (k) {
        if (!S.openRefs[k]) delete refCards[k];
      });
    }

    function wantRefs(ids) {
      var fresh = ids.filter(function (id) {
        return !Object.prototype.hasOwnProperty.call(refCards, id);
      });
      if (!fresh.length) return;
      fresh.forEach(function (id) { refCards[id] = false; refQueue.push(id); });
      // Batched: one message with six ids should be one round trip, not six.
      if (refTimer) return;
      refTimer = setTimeout(flushRefs, 30);
    }

    function flushRefs() {
      refTimer = null;
      // Newest first. A timeline is painted top to bottom, so the queue ends
      // with what is on screen — and the reader is at the bottom.
      var batch = refQueue.splice(-8);
      if (!batch.length) return;
      invoke('matrix_refs', { ids: batch })
        .then(function (res) {
          (res && res.refs || []).forEach(function (card) { refCards[card.id] = card; });
          // Anything the chain did not know stays null so it is never retried
          // in a loop; it simply renders as plain text.
          batch.forEach(function (id) { if (!refCards[id]) refCards[id] = null; });
          trimRefCache();
          if (refQueue.length) refTimer = setTimeout(flushRefs, 30);
          render();
        })
        .catch(function (e) {
          // A lookup that failed leaves plain text. A RENDER that failed is a
          // bug, and one that used to vanish here: the page had been cleared
          // for the repaint, the throw was swallowed, and the room sat blank.
          // Say so, then repaint without the cards that caused it.
          if (e && e.stack) console.error('card render failed', e.stack);
          batch.forEach(function (id) { refCards[id] = null; });
          if (e && e.stack) render();
        });
    }

    /* The card itself. NOT `.sui-data-card`, and deliberately so.
     *
     * This comment used to claim it was built from that component; it never has
     * been, and the claim invited exactly the wrong fix. Rendered side by side at
     * the window's real scale, a `.sui-data-card` in a chat transcript is nearly
     * three times taller and carries a filled header bar that shouts: two of
     * these cards occupy the height of one, and a single message can name several
     * objects at once. It reads as a dashboard panel dropped into a conversation.
     *
     * What this is instead: one surface, a coloured LEFT EDGE that encodes the
     * object type (planet teal, struct amber, player periwinkle — see
     * `.chat-kind-*`), and the same label/value rows. Same information, same type
     * channel, a third of the height, and it reads as an aside — which is what an
     * embed in a conversation should be.
     *
     * `.sui-data-card` IS used in this window, in the connection view, where the
     * context is a full panel and it fits. Right component, right place. */
    // Actions a card carries from Rust, plus the ones only the window can
    // decide. Asking for help is one of those: it depends on being in a room.
    function cardActions(card) {
      var actions = (card.actions || []).map(function (a) {
        // P6-C: `Pay` is Send (§5b); an older build still sends the old word.
        return a && a.key === 'send_alpha' && a.label === 'Pay' ? Object.assign({}, a, { label: 'Send' }) : a;
      });
      if (card.kind === 'struct' && card.work_task && S.roomId) {
        actions.push({ key: 'ask_help', label: 'Ask for help', icon: 'icon-computer' });
      }
      return actions;
    }

    /* A PLAYER named in chat is the same card the roster shows.
     *
     * One component (playercard.js) draws every player in the app; the chat
     * embed only supplies what the chain said and what a click should do. The
     * readings Rust sends are label/value pairs; the labels map to the game's
     * own glyphs, and a label with no glyph is shown as a small hint so nothing
     * is dropped on the floor when a new row arrives.
     */
    var READING_ICONS = { Alpha: 'sui-icon-alpha-matter', Energy: 'sui-icon-energy', Ore: 'sui-icon-alpha-ore' };

    function playerRefCard(card) {
      var box = el('div', 'chat-ref chat-kind-player chat-mod-card');
      var tag = /^\[([^\]]+)\]/.exec(card.subtitle || '');
      var acts = cardActions(card).map(function (a) {
        return { icon: a.icon || 'icon-info', title: a.label, key: a.key,
                 onClick: function () { runCardAction(card, a.key, box); } };
      });
      var pc = window.StructsPlayerCard.card({
        id: card.id,
        name: card.title || card.id,
        pfp: card.pfp_attrs || null,
        // RAW charge from Rust; the card draws the game's 5-chunk battery.
        charge: card.charge == null ? null : card.charge,
        sub: tag ? '[' + tag[1] + ']' : null,
        presence: presenceDot(card.id),
        readings: (card.rows || []).map(function (r) {
          return { value: r.value, icon: READING_ICONS[r.label] || null, title: r.label };
        }),
      }, {
        actions: acts,
        // The portrait is the shortest path to "look at this player's world".
        onPortrait: card.planet_id ? function () { runCardAction(card, 'watch_planet', box); } : null,
      });
      box.appendChild(pc);
      return box;
    }

    /* A GUILD named in chat is the shared guild card (guildcard.js), the
     * player card's sibling. Rust sends label/value rows (Owner, Comms); they
     * become readings that say what they are as a hint, since neither has a
     * glyph of its own. */
    function guildRefCard(card) {
      var box = el('div', 'chat-ref chat-kind-guild chat-mod-card');
      var tag = card.tag || (/^\[([^\]]+)\]/.exec(card.subtitle || '') || [])[1] || null;
      var st = card.stats || null;
      // The leaderboard's figures, the same four Best Guilds shows. Nothing
      // else: an owner line and a "Comms: yes" were tried and said less than
      // the numbers do. Until the fast tier has run there are no figures, and
      // the card is the name, the mark and the door.
      var readings = st ? [
        { value: st.members_text, icon: 'sui-icon-players', title: 'Members' },
        { value: st.alpha_text, icon: 'sui-icon-alpha-matter', title: 'Alpha infused' },
        st.capacity_text ? { value: st.capacity_text, icon: 'sui-icon-energy', title: 'Capacity' } : null,
        { value: st.planets_text, icon: 'sui-icon-md icon-planet', title: 'Planets' },
      ] : [];
      var acts = cardActions(card).map(function (a) {
        return { icon: a.icon || 'icon-info', title: a.label,
                 onClick: function () { runCardAction(card, a.key, box); } };
      });
      // This guild's channels, when it is the network you are on.
      if (card.id === S.guildId) {
        acts.push({ icon: 'icon-guild-directory', title: 'Browse channels', onClick: function () { go('browse'); } });
      }
      box.appendChild(window.StructsGuildCard.card({
        id: card.id,
        name: card.title || null,
        tag: tag,
        logo: card.logo || null,
        readings: readings,
      }, { actions: acts }));
      return box;
    }

    /* A PROVIDER named in chat is the shared provider card (providercard.js):
     * price, capacity and duration as readings, the access policy as the
     * badge, the owner as a small player line. Rust sends both the numbers
     * (for the rent form) and the printed readings; an older Rust without the
     * printed ones still gets a card from the numbers it does send. */
    function providerRefCard(card) {
      var box = el('div', 'chat-ref chat-kind-provider chat-mod-card');
      var p = card.provider || {};
      var isAlpha = p.rate_denom === 'ualpha';
      var acts = cardActions(card).map(function (a) {
        return { icon: a.icon || 'icon-info', title: a.label,
                 onClick: function () { runCardAction(card, a.key, box); } };
      });
      if (card.owner && card.owner.id) {
        acts.push({ icon: 'icon-phone', title: 'Message ' + (card.owner.name || card.owner.id),
                    onClick: function () { startDm(card.owner.id); } });
      }
      box.appendChild(window.StructsProviderCard.card({
        id: card.id,
        substation: card.substation_id || null,
        policy: card.policy || (p.open ? 'openMarket' : null),
        rate: p.rate_amount != null ? {
          value: fmtCount(p.rate_amount),
          denomLabel: isAlpha ? null : (p.denom_label || p.rate_denom || null),
          denomIcon: isAlpha ? 'sui-icon-alpha-matter' : null,
        } : null,
        capacity: p.capacity_min != null ? {
          min: p.capacity_min_text || fmtCount(p.capacity_min) + 'W',
          max: p.capacity_max_text || fmtCount(p.capacity_max) + 'W',
        } : null,
        duration: p.duration_min != null ? {
          min: p.duration_min_text || fmtCount(p.duration_min),
          max: p.duration_max_text || fmtCount(p.duration_max),
          blocks: fmtCount(p.duration_min) + ' \u2013 ' + fmtCount(p.duration_max) + ' blocks',
        } : null,
        owner: card.owner && card.owner.id ? {
          id: card.owner.id, name: card.owner.name, tag: card.owner.tag, pfp: card.owner.pfp_attrs,
        } : null,
      }, { actions: acts }));
      return box;
    }

    // Planet, fleet, struct and substation references draw with the Terminal
    // card catalogue (structs-cards.js), so a thing looks the same in a room
    // as it does on the board. Rust ships the structured fields beside the
    // legacy rows; a card without them falls through to the generic frame.
    function ownerOf(o) {
      return o && o.id ? { id: o.id, name: o.name, tag: o.tag, pfp: o.pfp_attrs } : null;
    }
    function catalogueRefCard(card) {
      var C = window.StructsCards;
      var box = el('div', 'chat-ref chat-mod-card chat-kind-' + card.kind);
      var acts = cardActions(card).map(function (a) {
        return { icon: a.icon || 'icon-info', title: a.label,
                 onClick: function () { runCardAction(card, a.key, box); } };
      });
      // A planet is not messaged through its owner (§5b): its door is the Map,
      // and Room / Ping under ⋯. The owner's own row still offers Message.
      if (card.kind !== 'planet' && card.owner && card.owner.id && card.owner.id !== S.playerId) {
        // `icon-phone`: the icon font has no `icon-chat`, and the door it
        // named drew as an empty 32px hole on four kinds of card.
        acts.push({ icon: 'icon-phone', title: 'Message the owner', onClick: function () { startDm(card.owner.id); } });
      }
      var opts = { doors: acts };
      var node;
      if (card.kind === 'planet') {
        opts.onEmblem = card.planet_id ? function () { runCardAction(card, 'watch_planet', box); } : null;
        // refs.rs titles a planet "Planet <id>"; the card prints the id itself.
        node = C.planet.card({
          id: card.id, name: /^Planet \d/.test(String(card.title || '')) ? null : card.title, shield: card.shield, ore: card.ore_text, structs: card.structs_text,
          raided: !!card.raided, owner: ownerOf(card.owner),
        }, opts);
      } else if (card.kind === 'fleet') {
        opts.onEmblem = card.fleet_id ? function () { runCardAction(card, 'watch_fleet', box); } : null;
        node = C.fleet.card({
          id: card.id, at: card.location || null, away: !!card.away, structs: card.structs_text, owner: ownerOf(card.owner),
        }, opts);
      } else if (card.kind === 'struct') {
        opts.onEmblem = card.planet_id ? function () { runCardAction(card, 'watch_planet', box); } : null;
        node = C.struct.card({
          id: card.id, type: card.type_name, ambit: card.ambit || null, location: card.planet_id || null,
          health: card.health, maxHealth: card.max_health != null ? card.max_health : null,
          online: !!card.online, built: !!card.built, destroyed: !!card.destroyed,
          work: card.work_text ? { icon: 'icon-in-progress', text: card.work_text, title: 'Work' } : null,
          owner: ownerOf(card.owner_ref),
        }, opts);
      } else {
        node = C.substation.card({
          id: card.id, load: card.load_mw, capacity: card.capacity_mw, connections: card.connections,
          fmt: function (v) { return v === card.load_mw ? card.load_text : card.capacity_text; },
          owner: ownerOf(card.owner),
        }, opts);
      }
      box.appendChild(node);
      return box;
    }

    function refCard(card) {
      if (card.kind === 'provider' && window.StructsProviderCard) return providerRefCard(card);
      if (window.StructsCards && ((card.kind === 'planet' && card.planet_id) || (card.kind === 'fleet' && card.fleet_id) ||
          (card.kind === 'struct' && card.type_name) || (card.kind === 'substation' && card.capacity_text))) return catalogueRefCard(card);
      if (card.kind === 'guild' && window.StructsGuildCard) return guildRefCard(card);
      // Every player, portrait or not: a player who never set one gets the
      // placeholder portrait the roster shows, not the generic thing-card
      // (which is what 1-195 was drawn as until 2026-09-06).
      if (card.kind === 'player' && window.StructsPlayerCard) return playerRefCard(card);
      // ONE frame, not three. The card used to nest a bordered header, a
      // bordered body and bordered buttons inside a bordered card — four
      // competing rectangles for one summary. Now: a single surface with a
      // coloured left edge, which is both the "this is an embed" signal and the
      // type at a glance, the way a quote or attachment reads everywhere else.
      var box = el('div', 'chat-ref chat-kind-' + (card.kind || 'thing'));

      var head = el('div', 'chat-ref-head');
      // The portrait uses the ROSTER's frame at its natural 44px — it is a
      // fixed-size crop of fixed-size art and cannot be squeezed.
      if (card.pfp_attrs) {
        var portrait = el('div', 'sui-result-row-portrait chat-ref-portrait');
        portrait.appendChild(pfpPortrait(card.pfp_attrs));
        head.appendChild(portrait);
      } else {
        var well = el('div', 'chat-ref-glyph');
        well.appendChild(icon(card.icon || 'icon-info', 'sui-icon-md'));
        head.appendChild(well);
      }
      var names = el('div', 'chat-ref-names');
      names.appendChild(el('div', 'chat-ref-title', card.title || card.id));
      if (card.subtitle) names.appendChild(el('div', 'chat-ref-sub', card.subtitle));
      head.appendChild(names);
      box.appendChild(head);

      // Facts as a two-column grid rather than a bordered table: the label and
      // the value line up down the card without a box around them.
      var body = el('div', 'chat-ref-facts');
      (card.rows || []).forEach(function (r) {
        body.appendChild(el('div', 'chat-ref-label', r.label));
        body.appendChild(el('div', 'chat-ref-value', r.value));
      });
      box.appendChild(body);

      // ── Actions ──
      // What makes a card more than a lookup. Watch the planet someone named,
      // message its owner, rent the capacity a provider advertised — without
      // leaving the conversation that mentioned it.
      var acts = cardActions(card);
      if (acts.length) {
        var bar = el('div', 'chat-ref-actions');
        acts.forEach(function (a) {
          // Affordances, not content: small, quiet, and on one line. Full-size
          // buttons wrapped onto two rows and dominated the summary they belong
          // to.
          var b = el('button', 'chat-ref-action');
          b.appendChild(icon(a.icon || 'icon-info', 'sui-icon-md'));
          b.appendChild(el('span', null, a.label));
          b.addEventListener('click', function (ev) {
            ev.stopPropagation();
            runCardAction(card, a.key, box);
          });
          bar.appendChild(b);
        });
        box.appendChild(bar);
      }
      // The portrait is the shortest path to "look at this player's world".
      var portraitEl = box.querySelector('.chat-ref-portrait');
      if (portraitEl && card.planet_id) {
        portraitEl.classList.add('chat-mod-clickable');
        portraitEl.title = 'Watch ' + card.planet_id;
        portraitEl.addEventListener('click', function (ev) {
          ev.stopPropagation();
          runCardAction(card, 'watch_planet', box);
        });
      }
      return box;
    }

    /* ── The unfurl: a ROW, which opens to the card ───────────────────────
     *
     * What a conversation shows for an object someone named. The card above
     * is ~190px: two of them fill the window, which is why only the first id
     * in a message ever opened. A row is the same object on one line, so a
     * message can show everything it named, and the card is one click away.
     *
     * A row carries ONE verb — the thing you most likely came to do — and a
     * menu holding every other. New abilities go in the menu (`menuItems`),
     * never onto the row.
     *
     * Open/closed and menu state live in `S.refUi`, keyed by message and id,
     * so a repaint of the timeline draws what the reader left. Toggling swaps
     * the node in place rather than repainting: the scroll position holds and
     * an open rent form in another row survives.
     */
    function ui() {
      if (!S.refUi) S.refUi = { cards: {}, menu: null, more: {} };
      return S.refUi;
    }
    // The reader's own player id, from the Matrix id the profile carries.
    function myId() {
      var m = /^@(\d{1,2}-\d{1,9}):/.exec((S.profile && S.profile.user_id) || '');
      return m ? m[1] : (S.playerId || null);
    }
    function ownerOfCard(card) {
      if (card.kind === 'player' || card.kind === 'guild') return null;
      var o = card.owner_ref || card.owner;
      return o && typeof o === 'object' && o.id ? o : null;
    }
    // "[VX] Korrin", or "yours" — who holds it, as the id line says it.
    function ownerLabel(card) {
      var o = ownerOfCard(card);
      if (!o) return null;
      if (o.id === myId()) return 'yours';
      return (o.tag ? '[' + o.tag + '] ' : '') + (o.name || o.id);
    }

    function menuLabel(card, a) {
      if (a.key === 'watch_planet' && card.planet_id) return 'Watch planet ' + card.planet_id;
      if (a.key === 'watch_fleet' && card.fleet_id) return 'Follow fleet ' + card.fleet_id;
      if (a.key === 'send_alpha') return 'Send';   // P6-C: Pay → Send (§5b)
      if (a.key === 'message') return 'Message ' + (card.title || card.id);
      return a.label;
    }
    /* ── P6-C: the ref's menu is the subject's §5b verbs for the viewer ────────
     * (StructsVerbs, the one verb table the Dossier bar and ⌘K read). Comms
     * cannot spend (this window renders strangers' words): a verb that signs
     * opens the subject's Dossier popped out beside the room, where its
     * Ticket signs. Look and talk verbs act here; Ping ▸ opens the Ping
     * Ticket in this room. What a card could already do that the table does
     * not name (ask for help, a guild's channels and site, a battle) follows
     * the verbs, then Copy id. `Pay` is Send (§5b). */
    var VERB_KINDS = { player: 1, guild: 1, planet: 1, fleet: 1, struct: 1, substation: 1, provider: 1 };
    function viewerRole(card) {
      var V = window.StructsVerbs;
      if (!V || !V.roleOf) return null;
      var o = ownerOfCard(card);
      var myGuild = S.guildId ? String(S.guildId).split('#')[0] : null;
      var facts = { me: myId(), id: card.id, owner: o ? o.id : null, myGuild: myGuild, guild: card.guild_id || null };
      if (card.kind === 'guild') facts.member = !!myGuild && myGuild === card.id;
      if (card.kind === 'player' && !facts.guild) {
        var tag = /^\[([^\]]+)\]/.exec(card.subtitle || '');
        var mine = S.profile && S.profile.tag;
        if (tag && mine && tag[1] === mine) facts.guild = myGuild;
      }
      return V.roleOf(card.kind, facts);
    }
    function verbItems(card) {
      var V = window.StructsVerbs;
      if (!V || !V.forKind || !VERB_KINDS[card.kind]) return null;
      var acts = cardActions(card);
      var has = function (k) { return acts.some(function (a) { return a.key === k; }); };
      var out = [];
      V.forKind(card.kind, { role: viewerRole(card), readOnly: false }).forEach(function (v) {
        var label = v.label + (v.mark ? ' ' + v.mark : '');
        if (v.key === 'map') {
          if (card.planet_id && card.kind !== 'fleet') { out.push({ key: 'watch_planet', icon: 'icon-planet', title: 'Map', label: 'Map' }); return; }
          if (card.fleet_id) { out.push({ key: 'watch_fleet', icon: 'icon-fleet-tile', title: 'Map', label: 'Map' }); return; }
        }
        if (v.key === 'message') { out.push({ key: card.kind === 'player' ? 'message' : 'message_owner', icon: 'icon-phone', title: 'Message', label: 'Message' }); return; }
        if (v.key === 'send' && card.kind === 'player' && has('send_alpha')) { out.push({ key: 'send_alpha', icon: 'icon-send-alpha', title: 'Send', label: 'Send' }); return; }
        if (v.key === 'rent' && card.kind === 'provider' && has('agreement')) { out.push({ key: 'agreement', icon: 'icon-beacon', title: 'Rent', label: 'Rent' }); return; }
        if (v.key === 'room') { out.push({ key: 'room', icon: 'icon-phone', title: 'Room', label: 'Room' }); return; }
        if (v.key === 'ping') { out.push({ key: 'ping', icon: 'icon-alert', title: 'Ping', label: label }); return; }
        if (v.key === 'simulate') { out.push({ key: 'simulate', icon: 'icon-raid', title: 'Simulate', label: 'Simulate' }); return; }
        out.push({ key: 'verb:' + v.key, icon: v.dz ? 'icon-close' : 'icon-link-out', title: v.label, label: (v.dz ? '\u25b2 ' : '') + label, dz: !!v.dz });
      });
      // ▲ waits last, under everything (§5b: ▲ only under ⋯).
      return out.filter(function (it) { return !it.dz; }).concat(out.filter(function (it) { return it.dz; }));
    }
    // Every verb a card has, labelled, in the order the menu lists them.
    function menuItems(card) {
      var verbs = verbItems(card);
      if (verbs) {
        var extra = [];
        cardActions(card).forEach(function (a) {
          if (a.key === 'ask_help' || a.key === 'site') extra.push({ key: a.key, icon: a.icon || 'icon-info', title: a.label, label: a.label });
        });
        if (card.kind === 'guild' && card.id === S.guildId) extra.push({ key: 'channels', icon: 'icon-guild-directory', title: 'Browse channels' });
        if (card.kind === 'player' && card.id !== myId()) extra.push({ key: 'challenge', icon: 'icon-raid', title: 'Challenge to a battle' });
        var tail = verbs.filter(function (it) { return it.dz; });
        return verbs.filter(function (it) { return !it.dz; }).concat(extra, [{ key: 'copy', icon: 'icon-copy', title: 'Copy ' + card.id }], tail);
      }
      return legacyMenuItems(card);
    }
    // ── end P6-C ──
    // Before the verb table loads (a window without verbs.js): what the card carries.
    function legacyMenuItems(card) {
      // `title` is the door's tooltip, a word; `label` is the menu's line,
      // which has room to say what and where.
      var list = cardActions(card).map(function (a) {
        return { key: a.key, icon: a.icon || 'icon-info', title: a.label, label: menuLabel(card, a) };
      });
      if (card.kind === 'guild' && card.id === S.guildId) {
        list.push({ key: 'channels', icon: 'icon-guild-directory', title: 'Browse channels' });
      }
      // A battle for them: the simulator opens addressed to this player, and
      // what you send lands in your DM with them (simulator.rs).
      if (card.kind === 'player' && card.id !== myId()) {
        list.unshift({ key: 'challenge', icon: 'icon-raid', title: 'Challenge to a battle' });
      }
      var o = ownerOfCard(card);
      if (o && o.id !== myId() && card.kind !== 'planet') {
        list.push({ key: 'message_owner', icon: 'icon-phone', title: 'Message ' + (o.name || o.id) });
      }
      list.push({ key: 'copy', icon: 'icon-copy', title: 'Copy ' + card.id });
      return list;
    }
    // The row's one verb, by kind; the first of these the card can do.
    var PRIMARY = {
      player: ['message'], guild: ['channels', 'site'], planet: ['watch_planet'], fleet: ['watch_fleet'],
      struct: ['ask_help', 'watch_planet'], substation: ['message_owner', 'verb:feed', 'ping'], provider: ['agreement', 'message_owner'],   // P6-C: + the verb table's keys
    };
    function primaryOf(card, items) {
      var want = PRIMARY[card.kind] || [];
      // Messaging yourself is not a verb; your own card leads with your planet.
      if (card.kind === 'player' && card.id === myId()) want = ['watch_planet', 'watch_fleet'];
      for (var i = 0; i < want.length; i++) {
        for (var j = 0; j < items.length; j++) if (items[j].key === want[i]) return items[j];
      }
      return null;
    }

    // The row itself, from the same components the rest of the app draws.
    function rowNode(card, doors, onOpen) {
      var C = window.StructsCards;
      var who = ownerLabel(card);
      var d;
      if (card.kind === 'player' && window.StructsPlayerCard) {
        var tag = /^\[([^\]]+)\]/.exec(card.subtitle || '');
        var alpha = (card.rows || []).filter(function (r) { return r.label === 'Alpha'; })[0];
        return window.StructsPlayerCard.row({
          id: card.id, name: card.title || card.id, pfp: card.pfp_attrs || null,
          charge: card.charge == null ? null : card.charge,
          sub: card.id === myId() ? 'you' : (tag ? '[' + tag[1] + ']' : null),
          presence: presenceDot(card.id),
          readings: alpha ? [{ value: alpha.value, icon: READING_ICONS.Alpha, title: 'Alpha' }] : [],
        }, { actions: doors, onClick: onOpen });
      }
      if (card.kind === 'guild' && window.StructsGuildCard) {
        var st = card.stats || null;
        return window.StructsGuildCard.row({
          id: card.id, name: card.title || null, logo: card.logo || null,
          tag: card.tag || (/^\[([^\]]+)\]/.exec(card.subtitle || '') || [])[1] || null,
          readings: st ? [
            { value: st.members_text, icon: 'sui-icon-players', title: 'Members' },
            st.capacity_text ? { value: st.capacity_text, icon: 'sui-icon-energy', title: 'Capacity' }
              : { value: st.alpha_text, icon: 'sui-icon-alpha-matter', title: 'Alpha infused' },
          ] : [],
        }, { actions: doors, onClick: onOpen });
      }
      if (card.kind === 'provider' && window.StructsProviderCard && window.StructsProviderCard.row) {
        var p = card.provider || {};
        var isAlpha = p.rate_denom === 'ualpha';
        return window.StructsProviderCard.row({
          id: card.id, sub: who, policy: card.policy || (p.open ? 'openMarket' : null),
          rate: p.rate_amount != null ? {
            value: fmtCount(p.rate_amount),
            denomLabel: isAlpha ? null : (p.denom_label || p.rate_denom || null),
            denomIcon: isAlpha ? 'sui-icon-alpha-matter' : null,
          } : null,
          capacity: p.capacity_min != null ? {
            min: p.capacity_min_text || fmtCount(p.capacity_min) + 'W',
            max: p.capacity_max_text || fmtCount(p.capacity_max) + 'W',
          } : null,
        }, { actions: doors, onClick: onOpen });
      }
      if (!C) return null;
      var opts = { doors: doors, onClick: onOpen };
      if (card.kind === 'planet' && card.planet_id) {
        var raided = !!card.raided;
        d = C.planet.describe({
          id: card.id, name: /^Planet \d/.test(String(card.title || '')) ? null : card.title,
          shield: card.shield, raided: raided,
          // At stake while it is raided; how built-up it is otherwise.
          ore: raided ? card.ore_text : null, structs: raided ? null : card.structs_text,
        });
        d.title = d.title === 'Planet ' + card.id ? 'Planet' : d.title;
        d.sub = who; d.foot = null;
        d.emblem = C.emblem.glyph('icon-planet', 'sm', raided ? 'enemy' : 'player');
        return C.row(d, opts);
      }
      if (card.kind === 'fleet' && card.fleet_id) {
        d = C.fleet.describe({ id: card.id, away: !!card.away, structs: card.structs_text });
        d.sub = [card.location ? 'at ' + card.location : null, who].filter(Boolean).join(' · ') || null;
        d.foot = null;
        d.emblem = C.emblem.art('Command Ship', 'sm');
        return C.row(d, opts);
      }
      if (card.kind === 'struct' && card.type_name) {
        var s = {
          id: card.id, type: card.type_name, health: card.health,
          maxHealth: card.max_health != null ? card.max_health : null,
          online: !!card.online, built: !!card.built, destroyed: !!card.destroyed,
        };
        d = C.struct.describe(s);
        d.sub = [card.ambit || null, who].filter(Boolean).join(' · ') || null;
        d.foot = null; d.marks = null;
        // What it is doing is the reading; a struct named in chat is nearly
        // always a question about its work. Health is the card's — and ONLINE
        // is the ordinary case, so only the other states earn the badge.
        if (card.work_text && !card.destroyed) {
          d.readings = [{ value: card.work_text, icon: 'sui-icon-md icon-in-progress', title: 'Work' }];
        }
        if (s.online && s.built && !s.destroyed) d.badge = null;
        d.emblem = C.struct.emblemOf(s, 'sm');
        return C.row(d, opts);
      }
      if (card.kind === 'substation' && card.capacity_text) {
        d = C.substation.describe({
          id: card.id, load: card.load_mw, capacity: card.capacity_mw,
          fmt: function (v) { return v === card.load_mw ? card.load_text : card.capacity_text; },
        });
        d.sub = who; d.foot = null;
        d.emblem = C.emblem.glyph('icon-beacon', 'sm', 'secondary');
        return C.row(d, opts);
      }
      return null;
    }

    /* `key` names this unfurl (message + id). `openByDefault` is for a line
     * that IS a request for the card, like /whois. */
    function refUnfurl(card, key, openByDefault) {
      var state = ui();
      var open = state.cards[key] != null ? !!state.cards[key] : !!openByDefault;
      var box;
      var items = menuItems(card);

      function swap() {
        var next = refUnfurl(card, key, openByDefault);
        if (box.parentNode) box.parentNode.replaceChild(next, box);
      }
      function setOpen(on) {
        state.cards[key] = on ? 1 : 0;
        if (state.menu === key) state.menu = null;
        swap();
      }
      function closeMenu() {
        state.menu = null;
        var old = box.querySelector('.chat-ref-menu');
        if (old) old.parentNode.removeChild(old);
        var door = box.querySelector('.chat-ref-more-door');
        if (door) door.classList.remove('sc-on');
      }
      function openMenu(list) {
        closeMenu();
        state.menu = key;
        var menu = el('div', 'chat-ref-menu');
        list.forEach(function (it) {
          var a = el('a', 'chat-ref-menu-item');
          a.href = 'javascript:void(0)';
          a.setAttribute('data-key', it.key);
          a.appendChild(icon(it.icon, 'sui-icon-sm'));
          // The type class sits on the span: the window's own `a` rule sets a
          // face, and it outranks a class on the anchor itself.
          a.appendChild(el('span', 'sui-text-label-block', it.label || it.title));
          a.addEventListener('click', function (ev) {
            ev.stopPropagation();
            closeMenu();
            if (it.run) it.run(); else runCardAction(card, it.key, box);
          });
          menu.appendChild(a);
        });
        menu.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') { ev.stopPropagation(); closeMenu(); } });
        // Under the row it belongs to, before any note or form beneath it.
        box.insertBefore(menu, box.children[1] || null);
        var door = box.querySelector('.chat-ref-more-door');
        if (door) door.classList.add('sc-on');
      }

      if (open) {
        box = refCard(card);
        box.classList.add('chat-mod-open');
        var acts = box.querySelector('.pc-actions');
        if (!acts) {
          var body = box.querySelector('.sui-planet-card-body');
          if (body) {
            var foot = body.querySelector('.pc-foot');
            if (!foot) { foot = el('div', 'pc-foot'); body.appendChild(foot); }
            acts = el('div', 'pc-actions'); foot.appendChild(acts);
          }
        }
        if (acts) {
          [{ icon: 'icon-copy', title: 'Copy ' + card.id, cls: 'chat-ref-copy', run: function () { runCardAction(card, 'copy', box); } },
           { icon: 'icon-chevron-up', title: 'Close', cls: 'chat-ref-close', run: function () { setOpen(false); } }].forEach(function (it) {
            var a = el('a', 'pc-act ' + it.cls);
            a.href = 'javascript:void(0)';
            a.title = it.title;
            a.appendChild(icon(it.icon, 'sui-icon-md'));
            a.addEventListener('click', function (ev) { ev.stopPropagation(); it.run(); });
            acts.appendChild(a);
          });
        }
      } else {
        var first = primaryOf(card, items);
        var rest = items.filter(function (it) { return it !== first; });
        rest.unshift({ key: 'open', icon: 'icon-chevron-down', title: 'Open the card', run: function () { setOpen(true); } });
        var doors = [];
        if (first) doors.push({ icon: first.icon, title: first.title, onClick: function () { runCardAction(card, first.key, box); } });
        doors.push({ icon: 'icon-menu', title: 'More', onClick: function (ev, node) {
          if (node) node.classList.add('chat-ref-more-door');
          if (box.querySelector('.chat-ref-menu')) closeMenu(); else openMenu(rest);
        } });
        var row = rowNode(card, doors, function () { setOpen(true); });
        if (!row) {
          // A kind with no row shape (an older Rust, a missing component)
          // keeps the card it always had.
          box = refCard(card);
        } else {
          row.title = 'Open the card';
          box = el('div', 'chat-ref chat-mod-card chat-mod-row chat-kind-' + (card.kind || 'thing'));
          box.appendChild(row);
          var more = row.querySelectorAll('.pc-act');
          if (more.length) more[more.length - 1].classList.add('chat-ref-more-door');
          if (state.menu === key) openMenu(rest);
        }
      }
      box.setAttribute('data-id', card.id);
      box.setAttribute('data-ref-key', key);
      return box;
    }

    // A card reports its own outcome, in place. A toast would land in another
    // window and a dialogue would cover the conversation the card belongs to.
    function cardNote(box, text, isError) {
      var old = box.querySelector('.chat-ref-note');
      if (old) old.parentNode.removeChild(old);
      var note = el('div', 'chat-ref-note' + (isError ? ' chat-mod-error' : ''), text);
      box.appendChild(note);
      return note;
    }

    function runCardAction(card, key, box) {
      // ── P6-C: the verb table's keys (verbItems) ──
      if (key === 'room') { invoke('matrix_open', { subject: card.id, draft: null }).catch(function (e) { cardNote(box, String(e), true); }); return; }
      if (key === 'ping') { if (ctx.ping) ctx.ping(card, box); else cardNote(box, 'Ping opens in Comms', true); return; }
      if (key === 'simulate') { invoke('simulator_open', {}).catch(function (e) { cardNote(box, String(e), true); }); return; }
      if (String(key).indexOf('verb:') === 0) {
        // A verb that signs: the subject's Dossier, popped out beside the room, where its Ticket signs.
        var dargs = { kind: card.kind, id: card.id };
        if (card.title) dargs.name = String(card.title);
        invoke('mcp_dossier_window', dargs).catch(function (e) { cardNote(box, String(e), true); });
        return;
      }
      if (key === 'message') { startDm(card.id); return; }
      if (key === 'message_owner') {
        var o = ownerOfCard(card);
        if (o) startDm(o.id); else cardNote(box, 'no owner to message', true);
        return;
      }
      if (key === 'channels') { go('browse'); return; }
      if (key === 'copy') {
        // The id and nothing else: it is what every command and search takes.
        var clip = typeof navigator !== 'undefined' && navigator.clipboard;
        if (!clip || !clip.writeText) { cardNote(box, 'clipboard unavailable', true); return; }
        clip.writeText(String(card.id))
          .then(function () { cardNote(box, 'copied ' + card.id); })
          .catch(function (e) { cardNote(box, String(e), true); });
        return;
      }
      if (key === 'watch_planet' || key === 'watch_fleet') {
        var isPlanet = key === 'watch_planet';
        var target = isPlanet ? card.planet_id : card.fleet_id;
        if (!target) { cardNote(box, 'nothing to watch', true); return; }
        // The same spectator window Team Ops opens — one map viewer, reached
        // from wherever the thing was named.
        invoke('mcp_raid_view_open', {
          planetId: isPlanet ? target : null,
          fleetId: isPlanet ? null : target,
        }).catch(function (e) { cardNote(box, String(e), true); });
        return;
      }
      if (key === 'send_alpha') { sendAlpha(card, box); return; }
      if (key === 'site') {
        // The guild's own website, opened by the OS — the same guarded opener
        // every link in the timeline goes through.
        if (!card.site) { cardNote(box, 'no site published', true); return; }
        invoke('matrix_open_url', { url: card.site }).catch(function (e) { cardNote(box, String(e), true); });
        return;
      }
      if (key === 'challenge') {
        invoke('sim_address_open', { playerId: card.id }).catch(function (e) { cardNote(box, String(e), true); });
        return;
      }
      if (key === 'agreement') { rentForm(card, box); return; }
      if (key === 'ask_help') { askForHelp(card, box); return; }
    }

    // Ask the room to grind the cycle this struct is running.
    //
    // The anchor comes from the CHAIN, never from the card: it is what the
    // proof is verified against, and an offer carrying a guessed one would have
    // every solver grinding a string that can never be accepted.
    function askForHelp(card, box) {
      cardNote(box, 'reading the cycle\u2026');
      return invoke('matrix_work_params', { objectId: card.id, task: card.work_task })
        .then(function (p) {
          return invoke('matrix_work_offer', {
            guildId: S.guildId, roomId: S.roomId,
            objectId: p.object, task: p.task,
            blockStart: p.block_start, difficulty: p.difficulty, targetId: null,
          });
        })
        .then(function () { cardNote(box, 'asked'); })
        .catch(function (e) { cardNote(box, String(e), true); });
    }

    // Hand Team Ops a pre-filled transfer for this player.
    //
    // Comms deliberately cannot spend. `mcp_transfer_execute` is board-only and
    // re-runs its own preview server-side, and this window renders text written
    // by federated strangers — it is the last place that should hold a wallet.
    // So the button asks, and the money is still committed in Team Ops, in front
    // of a preview naming the recipient.
    //
    // Only the player ID crosses over. The address is resolved from the chain on
    // the other side, so a crafted card cannot name where the funds go.
    function sendAlpha(card, box) {
      cardNote(box, 'opening Team Ops\u2026');
      return invoke('matrix_open_transfer', { playerId: card.id })
        .then(function () { cardNote(box, 'ready in Command — confirm it there'); })
        .catch(function (e) { cardNote(box, String(e), true); });
    }


    return {
      ID_RE: ID_RE, REF_KINDS: REF_KINDS, refCard: refCard, refUnfurl: refUnfurl, wantRefs: wantRefs, flushRefs: flushRefs,
      cardNote: cardNote, cards: refCards, menuItems: menuItems, primaryOf: primaryOf,
      viewerRole: viewerRole,   // P6-C: ⌘K's subject rows read the same role
    };
  };
})();
