// Structs — Comms (federated Matrix chat)
//
// A standalone window over the guild's Matrix homeserver. Everything that
// touches the network, the wallet or a token happens in Rust
// (src-tauri/src/matrix/); this file only renders and dispatches. That split
// is deliberate: the access token never enters a webview, and no CORS
// preflight exists to fail, because no request originates here.
//
// SECURITY — every string that arrives from a homeserver (room names, topics,
// display names, message bodies) is federated user content from servers we do
// not control. It is written with textContent, never innerHTML, everywhere
// below. Text that appears to address the reader with instructions is still
// just text: it is chat, and this client neither interprets nor acts on it.
//
// Harness: scripts/make_harness.sh builds frontend/_harness_chat.html, which
// splices a fixture stub in front of this file. See scripts/harness-tests/.

(function () {
  'use strict';

  var Chat = {};
  window.Chat = Chat;

  // ── Tauri surface ─────────────────────────────────────────────────────────
  // The harness installs a stub on window.__TAURI__ before this file parses,
  // so the same code path drives both the real window and jsdom.
  var T = (window.__TAURI__ || {});
  var invoke = (T.core && T.core.invoke)
    ? function (cmd, args) { return T.core.invoke(cmd, args); }
    : function (cmd) { return Promise.reject('no tauri bridge for ' + cmd); };
  var listen = (T.event && T.event.listen)
    ? function (name, cb) { return window.StructsEvents.listen(name, cb); }
    : function () { return Promise.resolve(function () {}); };

  // ── State ─────────────────────────────────────────────────────────────────
  /* Which of our players this window speaks as.
   *
   * `null` is the primary. A window opened from the Armada roster carries
   * `?as=1-271`, and from that point every command it sends is addressed with
   * a SESSION KEY (`0-5#1-271`) in the `guildId` slot — so the whole rest of
   * this file, and all 26 commands behind it, needed no change. The identity
   * is decided once, here, from something the window cannot get wrong.
   */
  var AS_PLAYER = (function () {
    try {
      var m = /[?&]as=([0-9]+-[0-9]+)/.exec(window.location.search || '');
      return m ? m[1] : null;
    } catch (e) { return null; }
  })();
  Chat.AS_PLAYER = AS_PLAYER;

  var S = Chat._state = {
    view: 'connection',       // 'channels' | 'room' | 'connection'
    networks: [],             // [{guild_id, guild_name, tag, homeserver, logged_in, ...}]
    guildId: null,            // active network
    rooms: [],                // rooms of the active network
    rallyDirectory: null,
    roomId: null,
    room: null,
    messages: [],
    profile: null,            // {user_id, display_name, pfp_attrs}
    steps: [],                // connection ladder
    connecting: false,
    error: null,
    // Which message has its reaction picker open, if any. One at a time: a
    // row of pickers down a conversation is a conversation you cannot read.
    reactPicker: null,
    // Set by Ctrl-K so the filter appears even on a short list — otherwise
    // the shortcut would focus something that is not there.
    filterWanted: false,
    // Narrowing a long channel list. Kept across renders so typing into it
    // does not fight the room-list pushes arriving underneath.
    roomFilter: '',
    // Who is here right now, by player id. `presenceKnown` false means the
    // homeserver has never mentioned anyone's — most likely it runs with
    // presence off — and then NOTHING is shown, because a wall of grey dots
    // implying an empty guild is worse than no dots at all.
    presence: {},
    presenceKnown: false,
    // Whether messages are still arriving. Rust says so only once a dropped
    // long-poll has stopped looking like a blip — see `start_sync`.
    syncStalled: null,
    // Whether WE are publishing a line about ourselves, and what it says.
    sharingStatus: false,
    myStatus: null,
    // Who has seen your latest message here: {event_id, names}. Null until
    // somebody has.
    seen: null,
    // The message currently being rewritten, if any.
    editing: null,
    // A delete waiting for its second click. One at a time, and cleared by
    // moving away — an armed control left behind is a trap.
    deleteArmed: null,
    // Whether the picker is showing the struct art as well as the intents.
    reactStructs: false,
    // The message being answered, while one is. Cleared on send, on Escape,
    // and on leaving the room — a reply target that outlives the room it was
    // in would attach to the wrong conversation.
    replyTo: null,
    // The room's own shortlist. `pinsOpen` is per-room: a strip that reopens
    // itself every time you switch rooms is a strip you close constantly.
    pins: [],
    pinsLoading: false,
    pinsOpen: {},
    // The player's own objects, for completing an id. Asked once per session:
    // your planet does not change while you are typing.
    myIds: [],
    // Finding something that was said. `searchRoom` is null for everywhere,
    // or a room id to stay inside one conversation.
    searchQuery: '',
    searchRoom: null,
    searchHits: [],
    searchLoading: false,
    searchRan: false,
    // Text handed over from the game, waiting for a room to put it in.
    draft: null,
    loading: true,
    // False until the FIRST matrix_status answers. Distinguishes "we have not
    // asked yet" from "we asked and there is nothing" — without it the window
    // opens by announcing a failure it has no evidence for.
    started: false,
    resources: null,          // pre-formatted {energy, overloaded, alpha}
    members: [],
    membersLoading: false,
    people: [],
    peopleQuery: '',
    peopleLoading: false,
    // Conversations you have open, in the order you opened them. A tab is a
    // view, not a membership — see openTab/closeTab.
    tabs: [],
    browse: [],
    browseQuery: '',
    browseLoading: false,
    // Captured when a room is opened, so the divider stays put while you read
    // instead of sliding down as you look at it.
    dividerTs: 0,
    // Who is typing in the room being watched. Ephemeral: replaced wholesale
    // by each m.typing, never accumulated.
    typing: [],
    // Object ids whose row the reader has opened by hand: ones a message
    // named but did not unfurl (already on screen above, or past the cap).
    openRefs: {},
    // Which rows are open as cards, and which menu is up (chat-refs.js).
    refUi: { cards: {}, menu: null, more: {} },
    // Scrollback: whether the room has more history, and whether a page is
    // already in flight.
    roomVisit: 0,
    unseenEvents: new Set(),
    moreHistory: true,
    loadingHistory: false,
    // What you have sent, newest last — recalled with Up, as every IRC client
    // and every shell has done forever.
    sent: [],
    sentAt: -1,
  };
  // `?embed=1` — inside a Terminal card. The page's own nav bar hides (the
  // frame is the header) and the tab strip shows only when there is more
  // than one room to switch between.
  S.embed = /[?&]embed=1(&|$)/.test(String(location.search || ''));
  if (S.embed) document.documentElement.setAttribute('data-embed', '');
  S.embedCard = (function () { var m = /[?&]card=([A-Za-z0-9_-]{1,40})(&|$)/.exec(String(location.search || '')); return m ? m[1] : null; })();
  /* `?list=direct` or `?list=rooms` — one list instead of both.
   *
   * Rooms and people are two different questions ("what is being discussed"
   * and "who am I talking to"), and a card that answers one of them is a
   * card you can keep open. Unset shows both, which is the window's default.
   */
  S.listOnly = (function () { var m = /[?&]list=(direct|rooms)(&|$)/.exec(String(location.search || '')); return m ? m[1] : null; })();
  // Ask the Terminal that embeds us to act on our card. Same origin only.
  function tellCard(act) {
    if (!S.embed || !S.embedCard || !window.parent) return;
    var origin = String(location.origin || '');
    window.parent.postMessage({ structs: 'card', card: S.embedCard, act: act }, origin === 'null' || !origin ? '*' : origin);
  }
  Chat.tellCard = tellCard;
  Chat._refreshStatus = function () { return refreshStatus(); };

  // ── Tiny DOM helpers ──────────────────────────────────────────────────────
  // Same idiom as board.js, kept local so this window loads no board code.
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function icon(name, size) {
    // PNG sui-icon-* glyphs need the `sui-icon` base plus a size; structicon
    // `icon-*` glyphs are self-contained font glyphs.
    var cls = name && name.indexOf('sui-icon-') === 0
      ? 'sui-icon ' + name + ' ' + (size || 'sui-icon-sm')
      : (size || 'sui-icon-sm') + ' ' + name;
    return el('i', cls);
  }
  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }
  function byId(id) { return document.getElementById(id); }

  // The game's five-layer portrait, composed exactly as the webapp's
  // PfpViewerComponent does. Asset paths are the contract; do not invent art.
  //
  // The LAYERS are separate from the FRAME on purpose. Each layer is a fixed
  // 72px image positioned by main.css and cropped to a head-and-shoulders by
  // whatever frame contains it — and the game has two frames with different
  // crops: `.sui-result-row-portrait-image` (44px, rosters) and
  // `.sui-screen-portrait-image` (the action bar, cropped 4px higher). Putting
  // one inside the other, or inside a box of my own with `overflow: hidden`,
  // clips the clip: that is what mangled both portraits.

  /* How many variants each portrait layer actually has.
   *
   * From the webapp's own `js/constants/PfpConstants.js` — the same numbers its
   * `PfpViewerComponent` generates against — and verified against the art that
   * ships in `img/pfp/`, which is the thing that would actually 404. Indices
   * are 1-BASED: the webapp generates `floor(random * count) + 1`.
   */
  var PFP_PART_COUNTS = window.StructsPfp.PFP_PART_COUNTS;
  Chat.PFP_PART_COUNTS = PFP_PART_COUNTS;
  var isLayer = window.StructsPfp.isLayer;

  function fillPfp(frame, attrsJson) {
    return window.StructsPfp.fillPortrait(frame, attrsJson);
  }

  Chat._fillPfp = fillPfp;

  // The roster frame: a 44px head-and-shoulders, as every list in the game
  // draws a player.
  function pfpPortrait(attrsJson) {
    return fillPfp(el('div', 'sui-result-row-portrait-image pfp-frame'), attrsJson);
  }

  // ── Who am I ──────────────────────────────────────────────────────────────
  // A mention is the single most important event in a chat client — it is the
  // difference between a room you skim and a message meant for you. Matched on
  // the on-chain username and the player id, both at word boundaries so
  // "Mark" does not light up on "Marklifer".
  function myNames() {
    var out = [];
    var p = S.profile;
    if (!p) return out;
    if (p.display_name) out.push(p.display_name);
    var pid = p.user_id && /^@([^:]+):/.exec(p.user_id);
    if (pid) out.push(pid[1]);
    return out.filter(function (n) { return n && n.length >= 2; });
  }

  function mentionsMe(body) {
    if (!body) return false;
    var names = myNames();
    for (var i = 0; i < names.length; i++) {
      // Word-boundary match that also treats punctuation as a boundary, which
      // \b alone does not for ids like "1-194".
      var re = new RegExp('(^|[^A-Za-z0-9_-])' +
        names[i].replace(/[.*+?^${}()|[\]\\]/g, '\\$&') +
        '($|[^A-Za-z0-9_-])', 'i');
      if (re.test(body)) return true;
    }
    return false;
  }
  Chat.mentionsMe = mentionsMe;

  // ── Mentions ──────────────────────────────────────────────────────────────
  // Everyone this window can address by name: whoever has spoken in the room,
  // plus its member list once loaded. Exact — each name maps to the Matrix id
  // the message will actually notify.
  function addressBook() {
    var by = {};
    S.messages.forEach(function (m) {
      if (m.local || !m.sender_name || !m.sender) return;
      by[m.sender_name.toLowerCase()] = { name: m.sender_name, user_id: m.sender };
    });
    (S.members || []).forEach(function (p) {
      if (p.name && p.user_id) by[p.name.toLowerCase()] = { name: p.name, user_id: p.user_id };
    });
    return by;
  }

  // The `@Name` runs in a body that resolve to real people. Longest name
  // first, so "@T.Xue" is not matched as "@T".
  function mentionsIn(body) {
    var book = addressBook();
    var names = Object.keys(book).sort(function (a, b) { return b.length - a.length; });
    var out = [];
    var lower = String(body || '').toLowerCase();
    names.forEach(function (key) {
      var at = lower.indexOf('@' + key);
      if (at === -1) return;
      // A boundary after the name, so "@Net" does not match inside "@Netlag".
      var after = lower.charAt(at + key.length + 1);
      if (after && /[a-z0-9_.-]/.test(after)) return;
      var who = book[key];
      if (!out.some(function (m) { return m.user_id === who.user_id; })) out.push(who);
    });
    return out;
  }
  Chat.mentionsIn = mentionsIn;

  // ── Presence, seen, silence ───────────────────────────────────────────────
  // Lives in chat-presence.js. Wired before anything that passes
  // `presenceDot` by name. `moveCaretToEnd` and `render` come later: thunks.
  var presenceModule = window.ChatPresence({
    el: el, icon: icon, invoke: invoke, byId: byId, render: function () { render(); },
    moveCaretToEnd: function (input) { moveCaretToEnd(input); }, showError: showError, S: S, Chat: Chat,
  });
  var seenLine = presenceModule.seenLine, onSeen = presenceModule.onSeen, presenceDot = presenceModule.presenceDot;
  var onSyncHealth = presenceModule.onSyncHealth, stalledBanner = presenceModule.stalledBanner;
  var onPresence = presenceModule.onPresence, loadPresence = presenceModule.loadPresence;
  var replyButton = presenceModule.replyButton, setMuted = presenceModule.setMuted;
  var setPinned = presenceModule.setPinned;

  // ── Object references ─────────────────────────────────────────────────────
  // Lives in chat-refs.js; wired here with the collaborators it needs. Every
  // collaborator is a function declaration (hoisted), except `render`, which
  // is passed as a thunk out of caution.
  var refs = window.ChatRefs({
    el: el, icon: icon, invoke: invoke, fmtCount: fmtCount, go: go, pfpPortrait: pfpPortrait,
    presenceDot: presenceDot, render: function () { render(); }, rentForm: function (card, box) { return rentForm(card, box); },
    startDm: function (who, body) { return startDm(who, body); },
    ping: function (card) { return openPing({ kind: card.kind, id: card.id, name: card.title || null }); },   // P6-C
    S: S, Chat: Chat,
  });
  var ID_RE = refs.ID_RE, REF_KINDS = refs.REF_KINDS, refCards = refs.cards;
  var refCard = refs.refCard, refUnfurl = refs.refUnfurl, wantRefs = refs.wantRefs, cardNote = refs.cardNote;

  // ── Renting capacity ──────────────────────────────────────────────────────
  // Lives in chat-rent.js. `cardNote` is the refs module's, assigned just
  // above; `fmtCount` is a declaration.
  var rent = window.ChatRent({
    el: el, invoke: invoke, fmtCount: fmtCount, cardNote: function (box, text, bad) { return cardNote(box, text, bad); },
  });
  var rentForm = rent.rentForm, numberField = rent.numberField;

  // ── Time ──────────────────────────────────────────────────────────────────
  // 24-hour, zero-padded: this is a HUD, not prose, and a stable width keeps
  // the right edge of the timeline straight.
  function fmtTime(ts) {
    if (!ts) return '';
    var d = new Date(Number(ts));
    if (isNaN(d.getTime())) return '';
    return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
  }

  function dayKey(ts) {
    var d = new Date(Number(ts) || 0);
    if (isNaN(d.getTime())) return '';
    return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
  }

  function dayLabel(ts) {
    var d = new Date(Number(ts) || 0);
    if (isNaN(d.getTime())) return '';
    var today = new Date();
    var yday = new Date(today.getTime() - 86400000);
    if (dayKey(d.getTime()) === dayKey(today.getTime())) return 'Today';
    if (dayKey(d.getTime()) === dayKey(yday.getTime())) return 'Yesterday';
    var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
                  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear();
  }

  function fmtCount(n) {
    n = Number(n) || 0;
    // Agreement lengths run to a million blocks; "1000K" is not a number
    // anyone says, "1M" is.
    if (n >= 1e6) {
      var m = n / 1e6;
      return (m >= 10 ? Math.round(m) : Math.round(m * 10) / 10) + 'M';
    }
    if (n >= 1000) {
      var k = n / 1000;
      return (k >= 10 ? Math.round(k) : Math.round(k * 10) / 10) + 'K';
    }
    return String(n);
  }

  // ── Nav + tabs ─────────────────────────────────────────────────────────────
  // Lives in chat-tabs.js: the conversations you have open, in the slot the
  // game uses for its menu sections. `openRoom`, `go` and `activeNetwork`
  // are declarations (hoisted); `render` a thunk.
  var tabs = window.ChatTabs({
    el: el, icon: icon, byId: byId, clear: clear, render: function () { render(); },
    openRoom: openRoom, go: go, activeNetwork: activeNetwork, S: S, Chat: Chat,
  });
  var openTab = tabs.openTab, closeTab = tabs.closeTab, tabLabel = tabs.tabLabel;
  var unreadFor = tabs.unreadFor, renderNav = tabs.renderNav;

  // ── Page header ───────────────────────────────────────────────────────────
  // `label` sits in the game's .sui-nav-btn slot; `back` adds the chevron the
  // mockup shows on the room view.
  function pageHeader(label, back, rightNode) {
    var head = el('div', 'sui-page-header');
    var a = el('a', 'sui-nav-btn');
    a.href = 'javascript:void(0)';
    if (back) {
      a.appendChild(icon('icon-chevron-left sui-text-secondary'));
      a.addEventListener('click', back);
    }
    a.appendChild(el('span', null, label));
    head.appendChild(a);
    if (rightNode) head.appendChild(rightNode);
    return head;
  }

  // The game's own header resources: energy usage then alpha owned.
  //
  // The STRINGS come from Rust, already run through the game's unit ladders
  // (format_power / format_alpha_whole). Nothing here divides or abbreviates:
  // load is in milliwatts and alpha is in whole grams, each with its own
  // ladder, and re-deriving that here is what produced "128007K/133641K"
  // where the game says "128.01KW".
  function headerResources() {
    if (!S.resources) return null;
    var box = el('div', 'sui-page-header-resources');
    var r = S.resources;
    if (r.energy) {
      var e = el('div', 'sui-resource');
      var num = el('span', r.overloaded ? 'sui-text-warning' : null, r.energy);
      e.appendChild(num);
      // Same glyph swap the HUD's EnergyUsageComponent does when overloaded.
      e.appendChild(icon(r.overloaded ? 'sui-icon-energy-insufficient' : 'sui-icon-energy'));
      box.appendChild(e);
    }
    if (r.alpha) {
      var al = el('div', 'sui-resource');
      // Grams, as the HUD writes them: the figure, then its unit in small type ("7.54<small>kg</small>").
      var gm = /^(.*?\d)(\u00b5g|mg|kg|Mg|Gg|Tg|Pg|g)$/.exec(String(r.alpha));
      var av = el('span', null, gm ? gm[1] : r.alpha);
      if (gm) { var gu = el('small', 'sui-unit', gm[2]); gu.style.textTransform = 'none'; av.appendChild(gu); }
      al.appendChild(av);
      al.appendChild(icon('sui-icon-alpha-matter'));
      box.appendChild(al);
    }
    return box.childNodes.length ? box : null;
  }

  // ── Channels view ─────────────────────────────────────────────────────────
  // Lives in chat-channels.js: the sections, the room row, the order a list
  // is read in and the Channels page itself. Collaborators that are function
  // declarations are passed as they are (hoisted); `render` as a thunk.
  var channels = window.ChatChannels({
    el: el, icon: icon, invoke: invoke, fmtCount: fmtCount, go: go, pfpPortrait: pfpPortrait,
    presenceDot: presenceDot, render: function () { render(); }, refreshRooms: refreshRooms,
    showError: showError, openRoom: openRoom, headerResources: headerResources, pageHeader: pageHeader,
    byId: byId, moveCaretToEnd: function (input) { moveCaretToEnd(input); }, noticeBlock: noticeBlock,
    S: S, Chat: Chat,
  });
  var SECTIONS = channels.SECTIONS, serverOf = channels.serverOf, foreignServerLabel = channels.foreignServerLabel;
  var roomRow = channels.roomRow, roomOrder = channels.roomOrder, filteredRooms = channels.filteredRooms;
  var matchesFilter = channels.matchesFilter, renderChannels = channels.renderChannels;

  // ── People ────────────────────────────────────────────────────────────────
  // Lives in chat-people.js: who is in the room, the channel directory, the
  // player directory and starting a direct message. Declarations are passed
  // as they are (hoisted); anything defined later in this file as a thunk.
  var people = window.ChatPeople({
    el: el, icon: icon, invoke: invoke, go: go, pageHeader: pageHeader, noticeBlock: noticeBlock,
    render: function () { render(); }, showError: showError, pfpPortrait: pfpPortrait, presenceDot: presenceDot,
    roomRow: roomRow, refreshRooms: refreshRooms, openRoom: openRoom,
    sendMessage: function (body) { return sendMessage(body); }, say: function (text, alert) { say(text, alert); },
    S: S, Chat: Chat,
  });
  var renderMembers = people.renderMembers, loadMembers = people.loadMembers;
  var renderBrowse = people.renderBrowse;
  var renderPeople = people.renderPeople, loadPeople = people.loadPeople, startDm = people.startDm;

  // ── Search ────────────────────────────────────────────────────────────────
  // Lives in chat-search.js. `messageNode` is a declaration (hoisted).
  var searchModule = window.ChatSearch({
    el: el, icon: icon, invoke: invoke, go: go, pageHeader: pageHeader, noticeBlock: noticeBlock,
    unreadFor: unreadFor, messageNode: function (m, prev, source) { return messageNode(m, prev, source); }, openRoom: openRoom,
    resultControls: function(source,state) {
      const local = {el,icon,S:state,serverIdOf,
        render:()=>{ if(source.current())render(); },
        showError:error=>{ if(source.current())showError(error); },
        invoke:(cmd,args)=>source.current()?invoke(cmd,args):Promise.reject(Error('Search account or conversation changed.')),
        jumpTo:source.jumpTo
      };
      const reactions = window.ChatReactions(local), sim = window.ChatSim(local);
      return {reactions,sim,work:window.ChatWork(local)};
    },
    render: function () { render(); }, showError: showError, S: S, Chat: Chat,
  });
  var renderSearch = searchModule.renderSearch, runSearch = searchModule.runSearch, openSearch = searchModule.openSearch;

  // ── Room view: the message ─────────────────────────────────────────────────
  // Lives in chat-message.js: the timeline row with its controls, the body
  // with ids and links marked, pictures, rules. Every collaborator that is a
  // module value assigned further down (reactions, pins, work, commands) is a
  // thunk; declarations and the refs wiring above are passed as they are.
  function roomMessageLink(parent,eventId,label) {
    return searchModule.linkToMessage(parent,S.roomId,{event_id:eventId},label,pinsModule.revealMessage);
  }
  var message = window.ChatMessage({
    roomMessageLink,
    el: el, invoke: invoke, render: function () { render(); }, mentionsMe: mentionsMe,
    startDm: function (who, body) { return startDm(who, body); },
    refCards: refCards, refCard: refCard, refUnfurl: refUnfurl, wantRefs: wantRefs, ID_RE: ID_RE, REF_KINDS: REF_KINDS,
    loadHistory: function () { return loadHistory(); }, retrySend: function (m) { return retrySend(m); },
    workCard: function (m) { return workCard(m); }, serverIdOf: function (m) { return serverIdOf(m); },
    reactButton: function (m, id) { return reactButton(m, id); }, reactionRow: function (m) { return reactionRow(m); },
    editButton: function (m, id) { return editButton(m, id); }, deleteButton: function (m, id) { return deleteButton(m, id); },
    replyButton: function (m, id) { return replyButton(m, id); }, pinToggle: function (m, p, id) { return pinToggle(m, p, id); },
    isPinned: function (id) { return isPinned(id); }, jumpTo: function (id) { return jumpTo(id); },
    replyWho: function (m) { return replyWho(m); },
    simNode: function (m) { return simModule.simNode(m); }, simLine: function (m) { return simModule.simLine(m); },
    hidesBody: function (m) { return simModule.hidesBody(m); },
    pingNode: function (m, source) { return pingNode(m, source); },   // P6-C
    S: S, Chat: Chat,
  });
  var messageNode = message.messageNode, trimUrl = message.trimUrl, refIdsIn = message.refIdsIn, spansIn = message.spansIn;
  var fillBody = message.fillBody, linkChip = message.linkChip, idChip = message.idChip, historyButton = message.historyButton;
  var imageNode = message.imageNode, ruleNode = message.ruleNode;

  // ── Pinned ────────────────────────────────────────────────────────────────
  // Lives in chat-pins.js: the strip, pin/unpin, and the small message
  // helpers (excerpt, who was answered, jump-to). `serverIdOf` is assigned by
  // the reactions wiring below, so it is a thunk; the rest are declarations.
  var pinsModule = window.ChatPins({
    roomMessageLink,
    el: el, icon: icon, invoke: invoke, render: function () { render(); }, showError: showError,
    messageNode: function (m, prev) { return messageNode(m, prev); }, unreadFor: unreadFor,
    say: function (text, alert) { say(text, alert); },
    serverIdOf: function (m) { return serverIdOf(m); }, S: S, Chat: Chat,
  });
  var pinnedStrip = pinsModule.pinnedStrip, pinsOf = pinsModule.pinsOf, replyWho = pinsModule.replyWho;
  var excerpt = pinsModule.excerpt, jumpTo = pinsModule.jumpTo, cssEscape = pinsModule.cssEscape;
  var pinCount = pinsModule.pinCount, isPinned = pinsModule.isPinned, pinToggle = pinsModule.pinToggle;
  var setPin = pinsModule.setPin, loadPins = pinsModule.loadPins;

  // ── Reactions, edits, removals ────────────────────────────────────────────
  // Live in chat-reactions.js. `moveCaretToEnd` and `render` are declared or
  // assigned further down, so they are handed over as thunks.
  var reactions = window.ChatReactions({
    el: el, icon: icon, byId: byId, invoke: invoke, excerpt: excerpt,
    moveCaretToEnd: function (input) { moveCaretToEnd(input); },
    render: function () { render(); }, showError: showError, S: S, Chat: Chat,
  });
  var reactionRow = reactions.reactionRow, reactButton = reactions.reactButton, react = reactions.react;
  var onReactions = reactions.onReactions, editButton = reactions.editButton, editChip = reactions.editChip;
  var cancelEdit = reactions.cancelEdit, commitEdit = reactions.commitEdit, onEdited = reactions.onEdited;
  var serverIdOf = reactions.serverIdOf, deleteButton = reactions.deleteButton, onRedacted = reactions.onRedacted;

  // ── Shared proof-of-work ──────────────────────────────────────────────────
  // Lives in chat-work.js; wired here with the collaborators it needs. `render`
  // is passed as a thunk because it is declared further down this closure.
  var work = window.ChatWork({
    el: el, icon: icon, invoke: invoke, serverIdOf: serverIdOf, showError: showError,
    render: function () { render(); }, S: S, Chat: Chat,
  });
  var workCard = work.workCard;

  // ── Simulator challenges ──────────────────────────────────────────────────
  // Lives in chat-sim.js: the challenge row/card under a battle, its thread
  // folded into it, and the one line a new best puts in the room.
  var simModule = window.ChatSim({
    el: el, icon: icon, invoke: invoke, serverIdOf: serverIdOf,
    render: function () { render(); }, jumpTo: function (id) { return jumpTo(id); }, S: S, Chat: Chat,
  });

  // ── Room page + composer ───────────────────────────────────────────────────
  // Lives in chat-room.js. Every module value assigned further down
  // (completion, commands, scroll) is a thunk; the rest are declarations or
  // module values already assigned above.
  var roomPage = window.ChatRoom({
    linkToMessage: searchModule.linkToMessage,
    el: el, icon: icon, byId: byId, clear: clear, invoke: invoke, go: go, S: S, Chat: Chat,
    jumpTo: function (id) { return pinsModule.jumpTo(id); },
    render: function () { render(); }, pageHeader: pageHeader, noticeBlock: noticeBlock, dayKey: dayKey, dayLabel: dayLabel,
    refreshRooms: refreshRooms, openRoom: openRoom, typingLine: typingLine,
    setMuted: function (m) { return setMuted(m); }, openSearch: function (x) { return openSearch(x); },
    setPinned: function (m) { return setPinned(m); },
    pinnedStrip: function () { return pinnedStrip(); }, seenLine: function () { return seenLine(); },
    ruleNode: function (l, a) { return ruleNode(l, a); }, historyButton: function (failed) { return historyButton(failed); },
    messageNode: function (m, prev) { return messageNode(m, prev); }, excerpt: function (t) { return excerpt(t); },
    editChip: function () { return editChip(); }, cancelEdit: function () { return cancelEdit(); },
    maybeLoadHistory: function () { return maybeLoadHistory(); }, noteTyping: function (v) { return noteTyping(v); },
    submit: function () { return submit(); }, complete: function (i, back) { return complete(i, back); },
    recall: function (i, d) { return recall(i, d); }, resetCompletion: function () { return resetCompletion(); },
    clearCompletionHint: function () { return clearCompletionHint(); },
  });
  var renderRoom = roomPage.renderRoom, composer = roomPage.composer, replyChip = roomPage.replyChip;

  // ── Tab completion + input history ────────────────────────────────────────
  // Live in chat-complete.js. `COMMANDS` is declared further down, so it is
  // handed over as a thunk; everything else is a hoisted declaration or a
  // value that already exists here.
  var completion = window.ChatComplete({
    el: el, byId: byId, refIdsIn: refIdsIn, wantRefs: wantRefs, refCards: refCards,
    commands: function () { return COMMANDS; }, S: S, Chat: Chat,
  });
  var complete = completion.complete, resetCompletion = completion.resetCompletion;
  var applyCompletion = completion.applyCompletion, clearCompletionHint = completion.clearCompletionHint;
  var recall = completion.recall, rememberSent = completion.rememberSent, moveCaretToEnd = completion.moveCaretToEnd;

  // ── Typing + scroll anchoring ──────────────────────────────────────────────
  // Lives in chat-scroll.js: what the READER is doing — announcing that we
  // are typing, following the conversation only while at it, loading history
  // on the way up.
  var scrolling = window.ChatScroll({
    actor: () => activeNetwork()?.user_id,
    byId: byId, invoke: invoke, render: render, S: S, Chat: Chat,
  });
  var noteTyping = scrolling.noteTyping, stopTyping = scrolling.stopTyping, atBottom = scrolling.atBottom;
  var scrollToEnd = scrolling.scrollToEnd, maybeLoadHistory = scrolling.maybeLoadHistory, loadHistory = scrolling.loadHistory;
  var noteScrollPosition = scrolling.noteScrollPosition, keepPlace = scrolling.keepPlace;

  // ── Commands ──────────────────────────────────────────────────────────────
  // Live in chat-commands.js. Every collaborator is handed over as a thunk,
  // so declaration order in this closure does not matter; `atBottom` is the
  // one write the section makes into this closure's state.
  var commands = window.ChatCommands({
    actor: () => activeNetwork()?.user_id,
    byId: byId, invoke: invoke, refCards: refCards, S: S, Chat: Chat,
    excerpt: function (t) { return excerpt(t); },
    go: function (v) { return go(v); },
    openSearch: function (x) { return openSearch(x); },
    refreshRooms: function () { return refreshRooms(); },
    startDm: function (who, body) { return startDm(who, body); },
    commitEdit: function (t) { return commitEdit(t); },
    rememberSent: function (t) { return rememberSent(t); },
    resetCompletion: function () { return resetCompletion(); },
    render: function () { render(); },
    scrollToEnd: function () { return scrollToEnd(); },
    stopTyping: function () { return stopTyping(); },
    mentionsIn: function (t) { return mentionsIn(t); },
    atBottom: function () { scrolling.following(true); },
  });
  var SHORTCUTS = commands.SHORTCUTS, COMMANDS = commands.COMMANDS;
  var submit = commands.submit, say = commands.say, sendMessage = commands.sendMessage, retrySend = commands.retrySend;

  // ── Connection view ───────────────────────────────────────────────────────
  // Lives in chat-connection.js: the sign-in ladder, identity, sharing.
  // The shared one — the raid rail shows the same block, and its styles moved
  // to chat-rows.css with the rest of the timeline's.
  function noticeBlock(title, detail, isError) {
    return window.StructsChatRow.notice(title, detail, isError);
  }

  var connection = window.ChatConnection({
    el: el, icon: icon, invoke: invoke, go: go, pageHeader: pageHeader, headerResources: headerResources,
    noticeBlock: noticeBlock, render: function () { render(); }, showError: showError,
    activeNetwork: function () { return activeNetwork(); }, connect: function () { return connect(); },
    reconnect: function () { return reconnect(); }, S: S, Chat: Chat,
  });
  var renderConnection = connection.renderConnection, setStatusSharing = connection.setStatusSharing;

  // ── Render ────────────────────────────────────────────────────────────────
  // Rendering replaces the whole page, composer included — so a message
  // arriving while you are mid-sentence would otherwise delete what you had
  // typed and take the cursor with it. A chat window that eats your draft
  // whenever someone else speaks is unusable, so the draft is carried across.
  var DRAFT_FIELDS = ['chat-input', 'chat-people-query', 'chat-browse-query',
    'chat-room-filter-q', 'chat-search-query'];

  // Drafts belong to a specific identity, network and room; storage failure
  // leaves the in-memory draft available for this session.
  var roomDrafts = Object.create(null), renderedComposerKey = null;
  function composerKey() {
    var me = myIdent();
    return S.roomId ? JSON.stringify([me && me.id || '', S.guildId || '', S.roomId]) : null;
  }
  var draftPrefix = 'structs.comms.draft.v1:';
  function storedDraft(key) {
    if (!key) return null;
    if (roomDrafts[key]) return roomDrafts[key];
    try {
      var saved = JSON.parse(window.localStorage.getItem(draftPrefix + key) || 'null');
      if (!saved || !saved.field || typeof saved.field.value !== 'string') return null;
      saved.field.id = 'chat-input'; saved.field.focused = false;
      return roomDrafts[key] = saved;
    } catch (e) { return null; }
  }
  function saveRoomDraft() {
    var value = draftOf('chat-input');
    if (!value || !renderedComposerKey) return;
    var saved = { field: value, reply: S.replyTo, editing: S.editing };
    roomDrafts[renderedComposerKey] = saved;
    try {
      if (!value.value) window.localStorage.removeItem(draftPrefix + renderedComposerKey);
      else window.localStorage.setItem(draftPrefix + renderedComposerKey, JSON.stringify(saved));
    } catch (e) { /* Keep the session draft if disk storage is unavailable. */ }

  }
  document.addEventListener('input', function (e) { if (e.target && e.target.id === 'chat-input') saveRoomDraft(); });
  window.addEventListener('pagehide', saveRoomDraft);
  function draftOf(id) {
    var node = byId(id);
    if (!node) return null;
    return {
      id: id,
      value: node.value,
      start: node.selectionStart,
      end: node.selectionEnd,
      focused: document.activeElement === node,
    };
  }

  function restoreDraft(d) {
    if (!d) return;
    var node = byId(d.id);
    if (!node) return;
    node.value = d.value;
    if (d.focused) {
      node.focus();
      try { node.setSelectionRange(d.start, d.end); } catch (e) {}
    }
  }

  // ── The dock signal ───────────────────────────────────────────────────────
  // The window knows what is actually being read; Rust owns the title bar. A
  // count in the title is the oldest unread signal there is and still the one
  // you can see without switching to the app.
  var badgeShown = '';
  function updateBadge() {
    var count = 0;
    var mention = false;
    S.rooms.forEach(function (r) {
      count += Number(r.unread) || 0;
      if (r.mention) mention = true;
    });
    var key = count + ':' + mention;
    if (key === badgeShown) return;      // the title bar is not a hot path
    badgeShown = key;
    invoke('matrix_badge', { count: count, mention: mention }).catch(function () {});
  }

  // Only remember a row ID and its position. Room contents are read afresh on return.
  var roomPlaces = new Map(), renderedOpening = false, renderedHistorical = false;
  function render(returnPlace) {
    syncPingHost(); drawActing();   // P6-C
    updateBadge();
    var host = byId('menu-page-body-content');
    if (!host) return;
    // Every text field the window has; only one exists at a time. A field
    // missing here loses its caret on every repaint — the channel filter
    // repaints per keystroke, so it took one letter and dropped the focus.
    var searchAccountChanged = searchModule.syncAccount();
    var directoryFocused = document.activeElement?.id === 'chat-browse-server';
    var jumpFocused = document.activeElement?.id === 'chat-jump-latest';
    var earlierFocused = document.activeElement?.id === 'chat-load-earlier';
    var timelineFocused = document.activeElement?.id === 'chat-timeline';
    var newerFocused = document.activeElement?.id === 'chat-load-newer';
    var mountedInput = byId('chat-input');
    var draft = null;
    for (var di = 0; di < DRAFT_FIELDS.length && !draft; di++) draft = draftOf(DRAFT_FIELDS[di]);
    var timeline = byId('chat-timeline');
    var prevTop = timeline ? timeline.scrollTop : 0;
    var leavingPlace = noteScrollPosition(renderedHistorical);
    /* The page's own scroller, for every view that is not a room. The
     * timeline has always carried its place across a repaint (`keepPlace`);
     * the channel list did not, and render() runs on every presence, room and
     * state push — so a player who had scrolled down the list was put back at
     * the top a second later, every second. Held only when the same page is
     * repainted: moving to another view, or another room, starts at the top
     * as a fresh page should. */
    var pageScroll = host.querySelector('.chat-scroll');
    var pageTop = pageScroll ? pageScroll.scrollTop : 0;
    var replyContext = host.querySelector('.comms-reply-context');
    var contextTop = replyContext ? replyContext.scrollTop : 0;
    var nextPage = pageKey(), samePage = S.renderedPage === nextPage;
    if (!samePage && timeline && !renderedOpening) {
      roomPlaces.delete(S.renderedPage);
      if (leavingPlace?.event.startsWith('$')) roomPlaces.set(S.renderedPage, leavingPlace);
      if (roomPlaces.size > 32) roomPlaces.delete(roomPlaces.keys().next().value);
    }
    if (!samePage && S.view === 'room' && !S.openingRead) returnPlace = roomPlaces.get(nextPage);
    var expandedComparisons = new Map();
    var reactionPanels = new Map();
    function panelKey(panel) {
      var region = panel.closest('.chat-pins,.comms-reply-context,#chat-timeline');
      return JSON.stringify([region?.id || region?.className, panel.dataset.messageId]);
    }
    if (samePage && S.view === 'room') {
      host.querySelectorAll('.chat-reaction-people').forEach(function (panel) {
        var focused = document.activeElement === panel.firstElementChild;
        if (panel.open || focused) reactionPanels.set(panelKey(panel), {open: panel.open, focused});
      });
      host.querySelectorAll('.shared-attempt-comparison[open]').forEach(function (panel) {
        var technical = panel.querySelector('.attempt-comparison-details');
        expandedComparisons.set(panelKey(panel), {
          technical: technical?.open,
          focus: document.activeElement === panel.firstElementChild ? 'outer' :
            document.activeElement === technical?.firstElementChild ? 'technical' : null
        });
      });
    }
    clear(host);
    var node;
    if (S.view === 'room') node = renderRoom();
    else if (S.view === 'connection') node = renderConnection();
    else if (S.view === 'people') node = renderPeople();
    else if (S.view === 'browse') node = renderBrowse();
    else if (S.view === 'members') node = renderMembers();
    else if (S.view === 'search') node = renderSearch();
    else node = renderChannels();
    // Above whatever the player is looking at. A stall is not about one
    // conversation, and the view they happen to be on is not where it stops
    // mattering.
    // At the top of the PAGE, not beside it: the host is a flex ROW, so a
    // sibling banner sat next to the page and squeezed the conversation into
    // half the window. Every view returns a `.chat-page`, and that is a
    // column.
    var stalled = stalledBanner();
    if (stalled) node.insertBefore(stalled, node.firstChild);
    host.appendChild(node);
    if (reactionPanels.size) {
      node.querySelectorAll('.chat-reaction-people').forEach(function (panel) {
        var saved = reactionPanels.get(panelKey(panel));
        if (!saved) return;
        panel.open = saved.open;
        if (saved.focused) panel.firstElementChild.focus({preventScroll:true});
      });
    }
    if (expandedComparisons.size) {
      node.querySelectorAll('.shared-attempt-comparison').forEach(function (panel) {
        var saved = expandedComparisons.get(panelKey(panel));
        if (!saved) return;
        panel.open = true;
        var technical = panel.querySelector('.attempt-comparison-details');
        technical.open = saved.technical;
        if (saved.focus) (saved.focus === 'outer' ? panel : technical).firstElementChild.focus({preventScroll:true});
      });
    }
    // Every view except a room is composer-less; the host is emptied here so
    // no stale action bar survives a view change.
    if (S.view !== 'room') {
      var bar = byId('chat-composer-host');
      if (bar) clear(bar);
    }
    var nextComposerKey = S.view === 'room' ? composerKey() : null;
    if (searchAccountChanged && draft?.id === 'chat-search-query') draft = null;
    if (draft && draft.id === 'chat-input' && renderedComposerKey !== nextComposerKey) draft = null;
    if (!draft && nextComposerKey && roomDrafts[nextComposerKey]) draft = roomDrafts[nextComposerKey].field;
    if (!mountedInput || mountedInput !== byId('chat-input') || draft?.id !== 'chat-input') restoreDraft(draft);
    if (directoryFocused && samePage) byId('chat-browse-server')?.focus({preventScroll:true});
    renderedComposerKey = nextComposerKey;
    saveRoomDraft();
    Chat.fitDraft(byId('chat-input'), false);
    keepPlace(prevTop, samePage, returnPlace);
    var jump = byId('chat-jump-latest');
    if ((earlierFocused || timelineFocused) && samePage) {
      var historyFocus = S.historyError && byId('chat-load-earlier') || byId('chat-timeline');
      historyFocus?.focus({preventScroll:true});
    }
    if (newerFocused && samePage) (byId('chat-load-newer') || jump)?.focus({preventScroll:true});
    if (jumpFocused && samePage && jump && !jump.hidden && !jump.disabled) jump.focus({preventScroll:true});
    if (samePage && pageTop && !timeline) {
      var again = node.querySelector('.chat-scroll');
      if (again) again.scrollTop = pageTop;
    }
    var nextContext = node.querySelector('.comms-reply-context');
    if (samePage && nextContext) nextContext.scrollTop = contextTop;
    timeline = node.querySelector('#chat-timeline');
    var guildId = S.guildId, roomId = S.roomId, actor = activeNetwork()?.user_id;
    window.StructsViewedRoom?.(guildId, roomId, (S.historyPaused || S.openingRead?.place) ? null : timeline, null, function () {
      if (timeline?.isConnected && !S.historyPaused && !S.openingRead?.place && guildId === S.guildId && roomId === S.roomId && actor === activeNetwork()?.user_id) {
        markVisibleRead(guildId, actor, roomId, timeline.latestServerMessage);
      }
    });
    renderedHistorical = !!S.historyPaused;
    renderedOpening = !!S.openingRead;
    S.renderedPage = nextPage;
    renderNav();
    if (window.CommsWorkspace) window.CommsWorkspace.render(S, Chat);
  }
  Chat.render = render;

  // Which page a render draws: the view, and for a room which one.
  function pageKey() {
    if (S.view === 'search') return JSON.stringify(['search', S.guildId, activeNetwork()?.user_id]);
    if (S.view === 'room') return JSON.stringify(['room', S.guildId, activeNetwork()?.user_id, S.roomId]);
    return S.view;
  }

  // Each receiving identity advances its read position in order. If another
  // message arrives during a request, recheck the visible timeline on success.
  var receipts = new Map();
  function markVisibleRead(guildId, actor, roomId, message) {
    if (!actor || !message) return;
    var key = JSON.stringify([guildId, actor, roomId]);
    var receipt = receipts.get(key);
    if (!receipt) {
      receipt = { busy: false, eventId: null, retryAfter: 0 };
      receipts.set(key, receipt);
    }
    if (receipt.busy || receipt.eventId === message.event_id || Date.now() < receipt.retryAfter) return;
    receipt.busy = true;
    invoke('matrix_mark_read', { guildId: guildId, expectedActor: actor, roomId: roomId, eventId: message.event_id })
      .then(function (result) {
        if (!result || result.ok !== true) throw Error('Read marker was declined.');
        receipt.eventId = message.event_id;
        receipt.timestamp = Number(message.ts) || 0;
        window.StructsRefreshViewedRoom?.();
      })
      .catch(function () { receipt.retryAfter = Date.now() + 5000; })
      .finally(function () { receipt.busy = false; });
  }

  function go(view) {
    saveRoomDraft();
    if (view !== 'channels') S.filterWanted = false;
    S.view = view;
    if (view === 'channels') {
      S.openingRead = S.readingWindow = null;
      stopTyping();
      S.roomId = null; S.room = null; S.messages = [];
    }
    /* Entering the directory paints it BEFORE the request below is made,
     * and an empty list that has not been asked for read as "the directory
     * is empty" for the first moment of every visit. Loading is the truth
     * until the answer lands. */
    if (view === 'people' && !S.people.length) S.peopleLoading = true;
    render();
    if (view === 'channels') refreshRooms();
    if (view === 'people') loadPeople();
    if (view === 'browse') people.openBrowse();
    if (view === 'members') loadMembers();
    if (view === 'search') {
      var q = byId('chat-search-query');
      if (q) { q.focus(); moveCaretToEnd(q); }
    }
  }
  Chat.go = go;

  function showError(msg) {
    S.error = msg;
    S.view = 'connection';
    render();
  }

  function activeNetwork() {
    for (var i = 0; i < S.networks.length; i++) {
      if (S.networks[i].guild_id === S.guildId) return S.networks[i];
    }
    return null;
  }
  Chat.activeNetwork = activeNetwork;

  // ── Data ──────────────────────────────────────────────────────────────────
  // Status arrives two ways: as a full snapshot from matrix_status, and as
  // PARTIAL pushes while connecting ({connecting, steps}) or when a session is
  // rejected ({error}). Every field is therefore merged, never replaced —
  // assigning `st.networks || []` here once blanked the nav mid-connect and
  // took activeNetwork() with it.
  function applyStatus(st) {
    if (!st) return;
    var previousReader = activeNetwork()?.user_id, previousGuild = S.guildId;
    if (st.networks) S.networks = st.networks;
    S.resources = st.resources || S.resources;
    if (st.steps) S.steps = st.steps;
    if (typeof st.connecting === 'boolean') S.connecting = st.connecting;
    if (st.error !== undefined) S.error = st.error;
    /* The network's STATE, when the snapshot carries one (Rust's per-identity
     * machine, see session.rs). A stall is read from here as well as from the
     * `sync_health` push, so a window opened AFTER the stall began still says
     * so — before this, that fact existed only in an event that had already
     * fired, and such a window booted into a clean channel list. */
    if (st.networks) {
      var mine = null;
      st.networks.forEach(function (n) { if (n.guild_id === S.guildId) mine = n; });
      if (mine && mine.state) {
        S.syncStalled = mine.state === 'stalled' ? (mine.reason || 'not reachable') : null;
        if (mine.state === 'connecting') S.connecting = true;
      }
    }
    if (!S.guildId || !activeNetwork()) {
      var active = null;
      S.networks.forEach(function (n) {
        if (n.active && !active) active = n;
      });
      S.guildId = (active || S.networks[0] || {}).guild_id || null;
    }
    if (S.roomId && (previousGuild !== S.guildId || previousReader !== activeNetwork()?.user_id)) {
      // An outstanding read and its transcript belong to the departing Matrix account.
      ++S.roomVisit;
      S.openingRead = S.latestLoading = S.readingWindow = null;
      S.historyPaused = S.loadingHistory = false;
      resetHistoryEdge();
      S.roomId = S.room = S.replyTo = S.editing = null;
      S.rooms = []; S.messages = []; S.pins = []; S.members = []; S.typing = []; S.tabs = [];
      S.view = activeNetwork()?.logged_in ? 'channels' : 'connection';
      if (S.view === 'channels') refreshRooms();
    }
    if (st.profile) S.profile = st.profile;
  }

  function refreshStatus() {
    return invoke('matrix_status', { asPlayer: AS_PLAYER })
      .then(function (st) {
        S.started = true;
        S.statusError = null;
        applyStatus(st);
        return st;
      })
      .catch(function (e) {
        // Even a failed ask is an answer: we asked, and now we can say so —
        // and say WHAT failed: an unreachable app is not "no server".
        S.started = true;
        S.statusError = String(e && e.message || e);
        render();
        throw e;
      });
  }

  // Unread comes from the HOMESERVER, which maintains it against the read
  // receipts this app sends. That is what makes it survive this window
  // closing, survive a restart, and agree with the same account open in
  // Element on a phone — none of which a count kept in here could do.
  //
  function adoptRooms(rooms) {
    S.rooms = rooms || [];
    /* A tab for a room the list does not have is a tab for a room we have
     * left (or were shown by mistake) — it can only ever show a raw id and
     * a timeline that ends in "left". Pruned once the list is in hand; the
     * room on screen stays, because a room just made or just joined is
     * listed by the NEXT sync, not this one. */
    if (S.rooms.length && S.tabs && S.tabs.length) {
      S.tabs = S.tabs.filter(function (id) {
        return id === S.roomId || S.rooms.some(function (r) { return r.room_id === id; });
      });
    }
  }

  function refreshRooms() {
    var net = activeNetwork();
    if (!net || !net.logged_in) { S.loading = false; return Promise.resolve(); }
    var account=S.guildId;
    function currentAccount() { return S.guildId === account && activeNetwork()?.user_id === net.user_id; }
    return invoke('matrix_rooms', { guildId: account })
      .then(function (res) {
        if (!currentAccount()) return;
        S.rallyDirectory=res && res.guild_id===account ? {account:account,room:res.rally_room_id} : null;
        adoptRooms(res && res.rooms);
        S.loading = false;
        if (S.view === 'channels') render();
      })
      .catch(function (e) {
        if (!currentAccount()) return;
        S.loading = false;
        showError(String(e));
      });
  }
  Chat.refreshRooms = refreshRooms;

  function resetHistoryEdge() {
    if (S.historyRead) S.loadingHistory = false;
    S.historyRead = null;
    S.historyCursor = null;
    S.historyError = false;
    S.moreHistory = true;
  }

  function openRoom(roomId) {
    var reopening = S.view === 'room' && S.roomId === roomId && S.renderedPage === pageKey();
    var currentPlace = reopening && (S.openingRead?.place || noteScrollPosition(S.historyPaused));
    saveRoomDraft();
    S.roomId = roomId;
    S.unseenEvents.clear();
    S.historyPaused = S.latestFailed = false;
    S.latestLoading = S.readingWindow = null;
    var saved = storedDraft(composerKey());
    S.replyTo = saved ? saved.reply : null;
    S.replyContextHidden = null;
    S.editing = saved ? saved.editing : null;
    S.pins = []; S.filterWanted = false; S.deleteArmed = null;
    S.room = null;
    S.messages = [];
    S.view = 'room';
    // Frozen at open: the divider marks where this visit STARTED reading, so
    // it must not slide down as messages below it are read.
    S.dividerTs = receipts.get(JSON.stringify([S.guildId, activeNetwork()?.user_id, roomId]))?.timestamp || 0;
    openTab(roomId);
    // Whatever we were mid-sentence in, we are not any more.
    stopTyping();
    S.typing = [];
    S.members = [];
    resetHistoryEdge();
    S.loadingHistory = true;
    for (var i = 0; i < S.rooms.length; i++) {
      if (S.rooms[i].room_id === roomId) { S.room = S.rooms[i]; break; }
    }
    var initialRoom = S.room, guildId = S.guildId, actor = activeNetwork()?.user_id, visit = ++S.roomVisit;
    var key = pageKey(), place = actor && (reopening ? currentPlace : roomPlaces.get(key));
    var opening = S.openingRead = { place, changes: new Map() };
    function currentVisit() { return S.guildId === guildId && S.roomId === roomId && S.roomVisit === visit && activeNetwork()?.user_id === actor; }
    render();
    return invoke('matrix_timeline', { guildId: S.guildId, roomId: roomId, limit: 60 })
      .then(async function (res) {
        if (!currentVisit()) return;
        if (!Array.isArray(res?.messages) || (res.room && res.room.room_id !== roomId)) throw Error('Invalid room history');
        if (S.room === initialRoom && res.room) S.room = res.room;
        var page = res.messages, historical = false, unavailable = false;
        if (place && !page.some(m => m.event_id === place.event) && !S.messages.some(m => m.event_id === place.event)) {
          try {
            var context = await invoke('matrix_message_context', {
              guildId, roomId, eventId:place.event, expectedActor:actor
            });
            if (!currentVisit()) return;
            if (context?.actor !== actor || context.room_id !== roomId || context.event_id !== place.event ||
                !Array.isArray(context.messages) || !context.messages.some(m => m.event_id === place.event)) throw Error('Invalid reading position');
            page = context.messages;
            historical = true;
            if (typeof context.later === 'string' && context.later) {
              S.readingWindow = {event:place.event, cursor:context.later, changes:null, failed:false};
            }
            S.historyCursor = context.earlier || null;
            S.moreHistory = !!S.historyCursor;
          } catch (_) {
            if (!currentVisit()) return;
            unavailable = true;
            roomPlaces.delete(key);
          }
        }
        var follow = !place && atBottom();
        S.loadingHistory = false;
        S.historyPaused = historical;
        S.messages = historical ? page : mergePage(page, S.messages);
        applyPendingChanges(S.messages, opening.changes);
        S.openingRead = null;
        S.seen = res.seen || null;
        render(place);
        if (follow) scrollToEnd();
        if (unavailable && S.view === 'room') Chat.say('Your previous reading position is unavailable. Showing recent messages.');
        // Something was shared while no room was open; this is the room it
        // was waiting for.
        if (S.draft) putDraft(S.draft);
        if (S.pinsOpen[roomId] && pinCount()) loadPins();
      })
      .catch(function (e) {
        if (!currentVisit()) return;
        S.loadingHistory = false;
        S.openingRead = null;
        render();
        showError(String(e));
      });
  }
  Chat.openRoom = openRoom;

  function selectNetwork(guildId) {
    if (guildId === S.guildId) return;
    saveRoomDraft();
    S.replyTo = null; S.editing = null;
    S.openingRead = S.readingWindow = null;
    S.guildId = guildId;
    S.rooms = [];
    S.roomId = null;
    S.room = null;
    S.messages = [];
    S.loading = true;
    S.error = null;
    var net = activeNetwork();
    S.view = (net && net.logged_in) ? 'channels' : 'connection';
    render();
    // Nothing to tell Rust: which network this window looks at is this
    // window's business, and every call it makes carries the key itself.
    if (net && net.logged_in) refreshRooms();
  }
  Chat.selectNetwork = selectNetwork;

  // Open what the rest of the app asked for. Also polled once at boot, because
  // the request usually arrives while this window is still starting up and
  // there is nothing listening yet.
  function showRequestedRoom(target) {
    if (!target || !target.room_id) return;
    /* A guild we do not know YET is not a different guild.
     *
     * `S.guildId` is filled by `refreshStatus()`, and the listeners above are
     * registered before that call returns — so a request arriving during boot
     * met `S.guildId === null`, failed this comparison, and was dropped in
     * silence. That is exactly when these requests arrive: the usual case is
     * a Message click that OPENS this window, and Team Ops emits as soon as
     * the DM resolves, which can beat our first status round-trip.
     *
     * Only a guild we actually know and that actually differs is a reason to
     * ignore one.
     */
    if (target.guild_id && S.guildId && target.guild_id !== S.guildId) return;
    /* A request that arrives while the window is still BOOTING is held, not
     * acted on. The Message door opens this window and resolves the DM in
     * the same breath, so its `show_room` routinely lands before the first
     * status answer: `refreshRooms` then had no network to ask, `openRoom`
     * ran with an empty list (a tab named by a raw room id), and the boot
     * chain — still in flight — painted the Channels page over the room a
     * moment later. That was "the Message button opens a channel". Held
     * here, it is opened by the boot itself once the rooms are in hand. */
    if (!S.booted) { S.requested = target; return; }
    refreshRooms().then(function () { openRoom(target.room_id); });
  }
  /* The end of a boot or a sign-in: rooms are in hand, so whatever was asked
   * for while we were not ready is opened now, and later requests act at
   * once. */
  function booted() {
    S.booted = true;
    var t = S.requested;
    S.requested = null;
    if (t) showRequestedRoom(t);
  }
  Chat.booted = booted;

  // The player's own objects, for completing an id. Asked once: your planet
  // does not change while you are typing.
  function loadMyIds() {
    return invoke('matrix_id_suggestions')
      .then(function (res) { S.myIds = (res && res.ids) || []; })
      .catch(function () {});
  }

  function claimPendingRoom() {
    return invoke('matrix_take_pending_room')
      .then(showRequestedRoom)
      .catch(function () {});
  }

  // ── Shared from the game ──────────────────────────────────────────────────
  // An object handed over from a raid window or Team Ops. It lands as a draft:
  // the player chooses the room and presses send. A share is one click from a
  // game window, and one click must never put a message in front of other
  // people.
  function acceptDraft(payload) {
    var text = payload && payload.text;
    if (!text) return;
    S.draft = text;
    if (S.view === 'room') {
      putDraft(text);
    } else {
      // No room open yet — say what is waiting, and hold it until one is.
      S.view = 'channels';
      render();
    }
  }
  Chat.acceptDraft = acceptDraft;

  function putDraft(text) {
    render();
    var input = byId('chat-input');
    if (!input) return;
    // Append rather than replace: a draft already being written is the
    // player's, and sharing into the middle of it must not destroy it.
    var head = input.value ? input.value.replace(/\s*$/, '') + ' ' : '';
    input.value = head + text + ' ';
    input.focus();
    moveCaretToEnd(input);
    S.draft = null;
    render();
  }

  function claimPendingDraft() {
    return invoke('matrix_take_pending_draft')
      .then(acceptDraft)
      .catch(function () {});
  }

  /* Signed in — by this window's ask, by the boot finding a session, or by
   * Rust signing in again on its own: the rooms are loaded and whatever was
   * asked for while we were not ready is opened. One path, guarded, because
   * two of those can happen within the same second and each used to load
   * the rooms for itself. */
  function afterSignedIn() {
    if (S.booted || S.bootingRooms) return Promise.resolve();
    S.bootingRooms = true;
    S.error = null;
    S.loading = true;
    S.view = 'channels';
    render();
    loadMyIds();
    loadPresence();
    return refreshRooms().then(claimPendingRoom).then(claimPendingDraft).then(booted)
      .then(function () { S.bootingRooms = false; }, function (e) { S.bootingRooms = false; throw e; });
  }

  function connect() {
    S.connecting = true;
    S.error = null;
    S.steps = [];
    render();
    return invoke('matrix_connect', { guildId: S.guildId })
      .then(function (res) {
        S.connecting = false;
        if (res && res.steps) S.steps = res.steps;
        return refreshStatus();
      })
      .then(function () {
        var net = activeNetwork();
        if (net && net.logged_in) return afterSignedIn();
        render();
      })
      .catch(function (e) {
        S.connecting = false;
        S.error = String(e);
        render();
      });
  }
  Chat.connect = connect;

  function disconnect() {
    return invoke('matrix_disconnect', { guildId: S.guildId })
      .then(refreshStatus)
      .then(function () {
        S.rooms = [];
        S.messages = [];
        S.roomId = null;
        S.steps = [];
        render();
      })
      .catch(function (e) { showError(String(e)); });
  }
  Chat.disconnect = disconnect;

  // Drop this session and take another, without ever passing through a
  // signed-out state the player has to get themselves out of.
  function reconnect() {
    S.connecting = true;
    render();
    return disconnect()
      .then(connect)
      .catch(function (e) {
        S.connecting = false;
        S.error = String(e);
        render();
      });
  }
  Chat.reconnect = reconnect;

  // ── Live updates ──────────────────────────────────────────────────────────
  // Rust runs the /sync loop and pushes. The window never polls.
  //
  // Event names are namespaced per window label the way the raid windows are:
  // a plain listen() registers for target Any and would otherwise also receive
  // emissions aimed at other windows.
  // Keep the server's order across overlapping syncs. Redactions are final.
  function appendArrivals(messages, arrivals) {
    var incoming = new Set(arrivals.map(m => m.event_id));
    var positions = new Map(), ordered = [];
    messages.concat(arrivals).forEach(function (message) {
      if (!message.local && message.echo_of && incoming.has(message.echo_of)) return;
      if (!message.local && message.event_id) {
        if (positions.has(message.event_id)) {
          var index = positions.get(message.event_id), earlier = ordered[index];
          if (!earlier.redacted && (message.redacted || (message.edited && !earlier.edited))) ordered[index] = message;
          return;
        }
        positions.set(message.event_id, ordered.length);
      }
      ordered.push(message);
    });
    return ordered;
  }

  function mergePage(page, arrivals) {
    var live = new Map(arrivals.filter(m => m.event_id).map(m => [m.event_id, m]));
    var ordered = page.map(function (message) {
      var newer = live.get(message.event_id);
      if (!newer || message.redacted || (message.edited && !newer.edited && !newer.redacted)) return message;
      return newer;
    });
    var confirmed = new Set(ordered.map(m => m.event_id));
    return appendArrivals(ordered, arrivals.filter(m => !m.echo_of || !confirmed.has(m.echo_of)));
  }

  function applyPendingChanges(messages, changes) {
    messages.forEach(function (message) {
      var change = changes.get(message.event_id);
      if (change && (!message.redacted || change.redacted)) Object.assign(message, change);
    });
  }

  Chat.loadNewer = async function () {
    var excerpt = S.readingWindow;
    if (!excerpt || excerpt.changes || !excerpt.cursor) return;
    var actor = activeNetwork()?.user_id, guild = S.guildId, room = S.roomId;
    function current() {
      return S.readingWindow === excerpt && S.roomId === room && S.guildId === guild && activeNetwork()?.user_id === actor;
    }
    var cursor = excerpt.cursor;
    var changes = excerpt.changes = new Map();
    excerpt.failed = false;
    render();
    try {
      var page = await invoke('matrix_message_context', {
        guildId:guild, roomId:room, eventId:excerpt.event, direction:'later', cursor, expectedActor:actor
      });
      if (!current()) return;
      if (!actor || page?.actor !== actor || page.room_id !== room || page.event_id !== excerpt.event ||
          page.direction !== 'later' || page.cursor !== cursor || !Array.isArray(page.messages) ||
          (page.next != null && (typeof page.next !== 'string' || !page.next || page.next === cursor))) throw Error('Invalid newer page');
      applyPendingChanges(page.messages, changes);
      S.messages = appendArrivals(S.messages, page.messages);
      excerpt.cursor = page.next || null;
    } catch (_) {
      if (current()) excerpt.failed = true;
    } finally {
      if (current()) {
        excerpt.changes = null;
        render();
      }
    }
  };

  function focusLiveEnd() {
    scrollToEnd();
    var writer = byId('chat-input'), target = writer && !writer.disabled ? writer : byId('chat-timeline');
    if (target) {
      if (target !== writer) target.tabIndex = -1;
      target.focus({preventScroll:true});
    }
  }

  // A full scrollback stays on screen until its reader decides to catch up.
  // While the replacement is in flight, retain only the newest live tail.
  Chat.jumpLatest = async function () {
    if (!S.historyPaused) { focusLiveEnd(); return; }
    if (S.latestLoading) return;
    var visit = S.roomVisit, guild = S.guildId, room = S.roomId, actor = activeNetwork()?.user_id;
    var pending = S.latestLoading = {arrivals:[],changes:new Map()};
    function current() {
      return S.view === 'room' && S.guildId === guild && S.roomId === room &&
        activeNetwork()?.user_id === actor && S.roomVisit === visit && S.latestLoading === pending;
    }
    Chat.updateJump();
    try {
      var page = await invoke('matrix_timeline', {guildId:guild, roomId:room, limit:60});
      if (!current()) return;
      if (!Array.isArray(page?.messages) || (page.room && page.room.room_id !== room)) throw Error('Invalid room history');
      var next = mergePage(page.messages, pending.arrivals).slice(-500);
      if (!next.length) throw Error('Latest messages unavailable');
      applyPendingChanges(next, pending.changes);
      S.messages = next;
      S.readingWindow = null;
      resetHistoryEdge();
      ++S.roomVisit; // Discard older pages from the transcript being replaced.
      S.loadingHistory = S.historyError = false;
      S.historyPaused = S.latestFailed = false;
      render();
      focusLiveEnd();
    } catch (_) {
      if (current()) S.latestFailed = true;
    } finally {
      if (S.latestLoading === pending) { S.latestLoading = null; Chat.updateJump(); }
    }
  };

  function onTimeline(payload) {
    if (!payload) return;
    if (payload.guild_id && payload.guild_id !== S.guildId) return;
    // A room we are not looking at only needs a repaint.
    if (payload.room_id !== S.roomId) {
      // No counting here. The same sync that delivered these messages also
      // carried the homeserver's own unread figures, and they arrive as a
      // room-list push a moment later. Adding to them as well double-counted
      // every message.
      //
      // The channel list is not the only place unread shows any more — the tab
      // strip is visible from inside a room, so traffic in a background tab
      // has to light it up while you are reading another one.
      if (S.view === 'channels' || S.view === 'room') render();
      return;
    }
    var incoming = payload.messages || [];
    if (!incoming.length) return;
    simModule.onIncoming(incoming);
    var following = atBottom();
    if (!following || S.historyPaused) {
      // Count distinct conversation posts, excluding receipts, our own echoes and replayed events.
      if (S.unseenEvents.size < 100) {
        var visibleIds = new Set(S.messages.map(function (m) { return m.event_id; }));
        var actor = activeNetwork()?.user_id;
        incoming.forEach(function (m) {
          if (S.unseenEvents.size < 100 && m.event_id?.startsWith('$') && !m.self && (!actor || m.sender !== actor) &&
              !m.local && !m.pending && !m.redacted && m.kind !== 'event' && m.kind !== 'gap' &&
              !visibleIds.has(m.event_id)) S.unseenEvents.add(m.event_id);
        });
      }
    }
    var merged = S.historyPaused ? null : appendArrivals(S.messages, incoming);
    if (S.historyPaused || (!following && merged.length > 500 && merged.length > S.messages.length)) {
      if (!S.historyPaused) {
        S.historyPaused = true;
        window.StructsViewedRoom?.(null);
      }
      if (S.latestLoading) {
        S.latestLoading.arrivals = appendArrivals(S.latestLoading.arrivals, incoming).slice(-500);
      }
      Chat.updateJump();
      return;
    }
    if (merged.length === S.messages.length && merged.every((m, i) => m === S.messages[i])) {
      Chat.updateJump();
      return;
    }
    if (following && merged.length > 500) {
      resetHistoryEdge();
      merged = merged.slice(-500);
    }
    S.messages = merged;
    render();
    // Only follow if they were already following. Otherwise the new messages
    // wait below, which is what the unread divider is for.
    if (following) scrollToEnd();
  }
  Chat.onTimeline = onTimeline;

  // MSN's contribution to chat: knowing someone is answering. Matrix carries
  // it as an ephemeral EDU in every sync, so it costs nothing extra.
  function onTyping(payload) {
    if (!payload) return;
    if (payload.guild_id && payload.guild_id !== S.guildId) return;
    if (payload.room_id !== S.roomId) return;
    var names = payload.names || [];
    // Only repaint when the set actually changed — sync reports it constantly.
    if (names.join('\u0000') === S.typing.join('\u0000')) return;
    S.typing = names;
    if (S.view === 'room') render();
  }
  Chat.onTyping = onTyping;

  // "Ada is typing…", "Ada and Bo are typing…", "3 people are typing…".
  // Naming everyone stops being useful past two, and a long list pushes the
  // composer around.
  function typingLine(names) {
    if (!names || !names.length) return '';
    if (names.length === 1) return names[0] + ' is typing…';
    if (names.length === 2) return names[0] + ' and ' + names[1] + ' are typing…';
    return names.length + ' people are typing…';
  }
  Chat.typingLine = typingLine;

  function onRooms(payload) {
    if (!payload) return;
    if (payload.guild_id && payload.guild_id !== S.guildId) return;
    var previousPins = S.room && S.room.pinned || [];
    adoptRooms(payload.rooms);
    var updated = S.rooms.find(function (room) { return room.room_id === S.roomId; });
    if (updated) {
      S.room = updated;
      var pins = updated.pinned || [];
      if (S.view === 'room' && S.pinsOpen[S.roomId] && pins.length &&
          (pins.length !== previousPins.length || pins.some(function (id, i) { return id !== previousPins[i]; }))) loadPins();
    }
    S.loading = false;
    // Both views, not just the channel list: unread now ARRIVES on this push
    // rather than being counted when a message lands, and the tab strip is
    // visible from inside a room. Repainting only the channel list left every
    // background tab dark for as long as you stayed in the room you were
    // reading — which is exactly when you want to see one light up.
    if (S.view === 'channels' || S.view === 'room') render();
  }
  Chat.onRooms = onRooms;

  function onStatus(payload) {
    /* Somebody else's status is not ours.
     *
     * These are BROADCASTS — a plain `listen()` targets Any, so every chat
     * window receives every one. With two identities signed in, an unfiltered
     * handler would let the primary's window adopt the roster player's
     * connection state, and show a sign-in ladder for a sign-in it is not
     * doing. Payloads name whose they are; a payload for a different identity
     * is dropped.
     *
     * A payload naming NO identity is accepted: that is the sync loop's
     * error-only push, which predates identities and belongs to whoever reads
     * it.
     */
    if (payload && payload.as_player !== undefined
        && (payload.as_player || null) !== AS_PLAYER) {
      return;
    }
    applyStatus(payload);
    render();
    // A push that only carries an error is the sync loop telling us the
    // homeserver dropped the session. It cannot include the network list, so
    // ask for the real state rather than leaving stale "logged in" rows.
    if (payload && payload.error && !payload.networks) {
      refreshStatus().then(function () { render(); }).catch(function () {});
    }
  }
  Chat.onStatus = onStatus;

  // ── Boot ──────────────────────────────────────────────────────────────────
  function boot() {
    var close = byId('menu-page-nav-close');
    if (close && S.embed) {
      // Inside a Terminal card, close removes the card — the window stays.
      close.title = 'Remove this card';
      close.addEventListener('click', function () { stopTyping(); tellCard('remove'); });
    } else if (close) {
      close.addEventListener('click', function () {
        stopTyping();
        // Rust closes it, for the same reason Rust opened it. The JS window
        // API is a trap here: `getCurrent()` is the Tauri v1 spelling and is
        // simply absent on v2, so the button would silently do nothing.
        invoke('close_chat_window').catch(function () {
          try { window.close(); } catch (e) { /* nothing else to try */ }
        });
      });
    }
    document.addEventListener('keydown', function (e) {
      if (e.isComposing || e.keyCode === 229) return;
      // The window-wide keys come from SHORTCUTS, which is the same table
      // /help prints. A shortcut nobody can find is a shortcut nobody uses,
      // and two lists — one that works and one that describes — drift.
      for (var si = 0; si < SHORTCUTS.length; si++) {
        var sc = SHORTCUTS[si];
        if (!sc.run || !sc.match(e)) continue;
        e.preventDefault();
        sc.run();
        return;
      }
      // Escape backs out one level, from anywhere. The one key every window in
      // every OS agrees on.
      if (e.key !== 'Escape') return;
      if (S.view === 'channels') return;         // already at the top level
      // The search field handles its own Escape — back to the conversation it
      // was searching, not all the way out to the channel list.
      if (S.view === 'search' && document.activeElement
          && document.activeElement.id === 'chat-search-query') return;
      e.preventDefault();
      go('channels');
    });

    var comms = byId('chat-nav-comms');
    if (comms) comms.addEventListener('click', function () { go('channels'); });
    var settings = byId('chat-nav-settings');
    if (settings) settings.addEventListener('click', function () { go('connection'); });
    // Embedded in a Terminal card (`?embed=1&card=<id>`): this bar is the
    // card's header. Pop-out asks the Terminal to open the card as a window.
    var popout = byId('chat-nav-popout');
    if (popout) popout.addEventListener('click', function () { tellCard('popout'); });

    listen('matrix::timeline', function (e) { onTimeline(e && e.payload); });
    // A live battle's status, under its invite (chat-sim.js).
    listen('matrix::sim', function (e) { simModule.onLive(e && e.payload); searchModule.receiveRoomUpdate('sim',e?.payload); });
    listen('matrix::typing', function (e) { onTyping(e && e.payload); });
    // Somewhere else in the app asked for a conversation — a message icon in
    // Team Ops, a raid window, anywhere a player is listed.
    listen('matrix::show_room', function (e) { showRequestedRoom(e && e.payload); });
    // Something in the game was shared into chat.
    listen('matrix::compose', function (e) { acceptDraft(e && e.payload); });
    listen('matrix::reactions', function (e) { onReactions(e && e.payload); searchModule.receiveRoomUpdate('reactions',e?.payload); });
    listen('matrix::redacted', function (e) { onRedacted(e && e.payload); searchModule.receiveRoomUpdate('redacted',e?.payload); });
    listen('matrix::edited', function (e) { onEdited(e && e.payload); searchModule.receiveRoomUpdate('edited',e?.payload); });
    listen('matrix::seen', function (e) { onSeen(e && e.payload); });
    listen('matrix::presence', function (e) { onPresence(e && e.payload); });
    listen('matrix::acting_as', function (e) { onActingAs(e && e.payload); });   // P6-C
    listen('matrix::sync_health', function (e) { onSyncHealth(e && e.payload); });
    listen('matrix::rooms', function (e) { onRooms(e && e.payload); });
    listen('matrix::status', function (e) { onStatus(e && e.payload); });
    /* The connection picture moved (session.rs). Re-read the status rather
     * than apply the push: the status carries this window's own network row
     * with `logged_in` derived from that same state. A session Rust just
     * signed in again becomes usable here without a click; one that expired
     * shows as such rather than as a quiet, empty, "signed in" list. */
    listen('matrix::state', function () {
      refreshStatus().then(function () {
        var net = activeNetwork();
        if (net && net.logged_in && !S.booted && !S.connecting) return afterSignedIn();
        render();
      }).catch(function () {});
    });

    render();

    refreshStatus()
      .then(function () {
        var net = activeNetwork();
        if (net && net.logged_in) return afterSignedIn();
        S.loading = false;
        if (!net) {
          // Nothing to connect to; the connection page says so.
          S.view = 'connection';
          render();
          return;
        }
        /* Rust is already signing this identity in (or about to, after a
         * short delay): show the ladder and wait for it, rather than start a
         * second sign-in that would queue behind the first. */
        if (net.state === 'connecting' || net.state === 'expired') {
          S.view = 'connection';
          S.connecting = net.state === 'connecting';
          render();
          return;
        }
        // Sign in without being asked. The credential is the key the player is
        // already using, so a Connect button would be a prompt with exactly one
        // answer. The ladder is shown while it runs, so a slow or broken hop is
        // still visible rather than hidden behind a spinner.
        S.view = 'connection';
        render();
        return connect();
      })
      .catch(function (e) {
        S.loading = false;
        S.error = String(e);
        S.view = 'connection';
        render();
      });
  }

  // ── P6-C: Ping, ACTING AS, ⌘K (DESIGN §7, §4; B12:1–6) ─────────────────────
  // The Ping Ticket opens above the composer (the composer itself is untouched);
  // a landed ping draws as its live card; ACTING AS is this window's one
  // identity control and the band offers what Command switched to; ⌘K is the
  // Command palette with rooms first (chat-palette.js).
  function myIdent() {
    var m = /^@(\d{1,2}-\d{1,9}):/.exec((S.profile && S.profile.user_id) || '');
    var id = m ? m[1] : (AS_PLAYER || null);
    return id ? { id: id, name: String((S.profile && S.profile.display_name) || id) } : null;
  }
  function openDossierWindow(kind, id, name) {
    var args = { kind: kind, id: id };
    if (name) args.name = String(name);
    return invoke('mcp_dossier_window', args).catch(function (e) { showError(String(e)); });
  }
  function pingHost() {
    var h = byId('chat-ping-host');
    if (h) return h;
    var comp = byId('chat-composer-host');
    if (!comp || !comp.parentNode) return null;
    h = document.createElement('div');
    h.id = 'chat-ping-host';
    comp.parentNode.insertBefore(h, comp);
    return h;
  }
  // A Ticket or result line belongs to the room it was opened in.
  function syncPingHost() {
    var h = byId('chat-ping-host');
    if (h && h.getAttribute('data-room') !== String(S.view === 'room' ? S.roomId : '')) h.textContent = '';
  }
  function openPing(subject, kind) {
    var P = window.StructsPing, host = pingHost();
    if (!P || !host || S.view !== 'room' || !S.roomId) return Promise.resolve(null);
    host.textContent = '';
    host.setAttribute('data-room', String(S.roomId));
    var box = host.appendChild(document.createElement('div'));
    var room = S.room || {};
    var threadRoot = !subject && !kind && S.replyTo?.thread_root;
    var thread = null;
    if (threadRoot) {
      var guild = S.guildId, roomId = S.roomId;
      var actor = () => (S.networks || []).find(n => n.guild_id === guild)?.user_id;
      var sender = actor();
      if (!sender) { showError('Reconnect to Comms before posting to the thread.'); return Promise.resolve(null); }
      var original = S.messages.find(m => m.event_id === threadRoot) || (S.replyTo.event_id === threadRoot ? S.replyTo : null);
      thread = { root:threadRoot, actor:sender, excerpt:original && !original.redacted ? String(original.body || '').trim().slice(0,120) : '', current:() => S.view === 'room' && S.guildId === guild &&
        S.roomId === roomId && S.replyTo?.thread_root === threadRoot && actor() === sender };
    }
    return P.open({
      host: box, thread: thread, from: 'comms', subject: subject && subject.id ? subject : null, kind: kind || null,
      room: S.roomId, roomLabel: room.name || S.roomId, roomAudience: room.members ? room.members + ' members' : '',
      roomObject: window.StructsRoomMapId(room), guildId: S.guildId, as: myIdent(),
      onClose: function (why) { if (why !== 'result' && box.parentNode) box.parentNode.removeChild(box); },
    }).catch(function (e) { if (box.parentNode) box.parentNode.removeChild(box); showError(String(e)); });
  }
  Chat.openPing = openPing;
  Chat.canPing = function () {
    var P = window.StructsPing, T = window.Ticket;
    return !!(P && P.open && T && T.local && S.view === 'room' && S.roomId);
  };
  function pingNode(m, source) {
    var P = window.StructsPing;
    if (!P || !m || !m.ping) return null;
    const guildId=source?source.guildId:S.guildId, roomId=source?source.roomId:S.roomId;
    const actor=source?source.actor:activeNetwork()?.user_id;
    return P.card(m, {
      refUnfurl: refUnfurl, render: function () { render(); },
      roomId, guildId, actor, openDossier: openDossierWindow,
      directRoom: (source ? S.rooms.find(room=>room.room_id===source.roomId) : S.room)?.section==='direct',
      reactInSource: (key,on)=>(source?source.reactions:reactions).react(m,key,on),
      current: source?.current || (()=>S.guildId===guildId&&S.roomId===roomId&&activeNetwork()?.user_id===actor),
      rallyRoom: S.rallyDirectory && S.rallyDirectory.account===S.guildId ? S.rallyDirectory.room : null,
      showError: showError,
    });
  }

  // ACTING AS: the window's one identity control (`Acting as ‹name› · ‹id› ▾`).
  var actingRoster = null;
  function drawActing() {
    var nav = byId('chat-nav-actions');
    if (!nav) return;
    var me = myIdent();
    var a = byId('chat-acting');
    if (!me) { if (a) a.parentNode.removeChild(a); return; }
    if (!a) {
      a = document.createElement('a');
      a.id = 'chat-acting';
      a.href = 'javascript:void(0)';
      a.setAttribute('aria-haspopup', 'menu');
      a.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); toggleActingMenu(); });
      nav.insertBefore(a, nav.firstChild);
    }
    a.textContent = '';
    a.appendChild(el('span', 'sui-text-hint', 'Acting as'));
    a.appendChild(document.createTextNode(' '));
    a.appendChild(el('span', 'sui-text-label-block', me.name + ' · ' + me.id + ' ▾'));
    a.setAttribute('aria-label', 'Acting as ' + me.name + ', ' + me.id + ', menu');
  }
  function switchTo(who, alt) {
    var me = myIdent();
    if (!who || (me && who.id === me.id)) return;
    if (alt) { invoke('matrix_open_as', { playerId: who.id }).catch(function (e) { showError(String(e)); }); return; }
    var P = window.StructsPing;
    var go2 = function () {
      try {
        var q = String(location.search || '').replace(/([?&])as=[^&]*&?/, '$1').replace(/[?&]$/, '');
        var primary = who.primary;
        location.search = primary ? q : (q ? q + '&' : '?') + 'as=' + encodeURIComponent(who.id);
      } catch (e) { /* no navigation here */ }
    };
    Promise.resolve(P ? P.acting.announce('comms', who) : null).then(go2, go2);
  }
  Chat.switchIdentity = switchTo;
  function toggleActingMenu() {
    var old = byId('chat-acting-menu');
    if (old) { old.parentNode.removeChild(old); return; }
    var a = byId('chat-acting');
    if (!a) return;
    var menu = el('div', 'chat-ref-menu chat-acting-menu');
    menu.id = 'chat-acting-menu';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', 'Acting as');
    a.parentNode.insertBefore(menu, a.nextSibling);
    var fill = function (rows) {
      menu.textContent = '';
      var me = myIdent();
      // The one primary (a stale second primary row is not an identity).
      var one = window.StructsRef.primary(rows);
      var prim = one ? [one] : [];
      var reps = rows.filter(function (r) { return r.role !== 'primary'; });
      var nameOf = function (r) { return window.StructsRef.playerName(r) || String(r.player_id); };
      var item = function (r, isPrimary) {
        var it = el('a', 'chat-ref-menu-item');
        it.href = 'javascript:void(0)';
        it.setAttribute('role', 'menuitemradio');
        var on = me && String(r.player_id) === me.id;
        it.setAttribute('aria-checked', on ? 'true' : 'false');
        it.setAttribute('data-player', String(r.player_id));
        it.appendChild(el('span', 'sui-text-label-block', nameOf(r) + ' · ' + String(r.player_id) + (on ? ' ✓' : '')));
        it.addEventListener('click', function (e) {
          e.preventDefault(); e.stopPropagation();
          if (menu.parentNode) menu.parentNode.removeChild(menu);
          switchTo({ id: String(r.player_id), name: nameOf(r), primary: isPrimary }, e.altKey);
        });
        return it;
      };
      // A group with nothing in it is not drawn.
      if (prim.length) { menu.appendChild(el('div', 'sui-text-hint chat-acting-group', 'Primary')); prim.forEach(function (r) { menu.appendChild(item(r, true)); }); }
      if (reps.length) {
        menu.appendChild(el('div', 'sui-text-hint chat-acting-group', 'Replicants · ' + reps.length));
        var lab = el('label', 'sui-input-text chat-acting-find');
        lab.appendChild(el('span', null, 'Find'));
        var q = lab.appendChild(document.createElement('input'));
        q.type = 'text';
        q.setAttribute('autocomplete', 'off');
        menu.appendChild(lab);
        var box = menu.appendChild(el('div', 'chat-acting-list'));
        var paint = function () {
          box.textContent = '';
          var w = String(q.value || '').trim().toLowerCase();
          reps.filter(function (r) { return !w || (String(r.name || '') + ' ' + r.player_id).toLowerCase().indexOf(w) !== -1; })
            .slice(0, 8).forEach(function (r) { box.appendChild(item(r, false)); });
        };
        q.addEventListener('input', paint);
        q.addEventListener('click', function (e) { e.stopPropagation(); });
        paint();
      }
    };
    var rowsP = actingRoster ? Promise.resolve(actingRoster) : invoke('mcp_roster').then(function (r) { actingRoster = (r && r.rows) || []; return actingRoster; }, function () { return []; });
    rowsP.then(fill);
  }
  function onActingAs(p) {
    var P = window.StructsPing, me = myIdent();
    if (!p || p.from !== 'command' || !P || !me || String(p.player_id) === me.id) return;
    var host = byId('menu-page-panel-chunk');
    if (!host) return;
    P.acting.band(host, { other: 'Command', who: { id: String(p.player_id), name: String(p.name || p.player_id) }, current: me, kit: false,
      before: byId('menu-page-nav') ? byId('menu-page-nav').nextSibling : null,
      onAct: function (who) { switchTo(who, false); } });
  }

  // ⌘K: the Command palette, rooms first.
  var palette = window.ChatPalette ? window.ChatPalette({
    el: el, invoke: invoke, S: S, Chat: Chat,
    openRoom: function (id) { return openRoom(id); },
    openPing: function (subject) { return openPing(subject); },
    openDossier: openDossierWindow,
    roleOf: function (card) { return refs.viewerRole ? refs.viewerRole(card) : null; },
  }) : null;
  Chat.palette = palette;
  // ── end P6-C ──────────────────────────────────────────────────────────────

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
