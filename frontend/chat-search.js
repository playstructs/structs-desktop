// Comms — search: the homeserver does the searching; this page asks it on
// Enter, scoped to one conversation or everywhere, and shows each hit as the
// message it is under the room it was in.
//
// Extracted from chat.js (2026-09-06). Collaborators arrive as a context so
// scripts/harness-tests/chatsearch.test.mjs can drive it with a stub `invoke`
// and no window boot:
//
//   window.ChatSearch({ el, icon, invoke, go, pageHeader, noticeBlock, unreadFor,
//                       messageNode, openRoom, render, showError, S, Chat })
//     → { renderSearch, runSearch, openSearch, roomNameOf, searchHit, searchScopeToggle }
(function () {
  'use strict';
  window.ChatSearch = function (ctx) {
    var el = ctx.el, icon = ctx.icon, invoke = ctx.invoke, go = ctx.go;
    var pageHeader = ctx.pageHeader, noticeBlock = ctx.noticeBlock, unreadFor = ctx.unreadFor;
    var messageNode = ctx.messageNode, openRoom = ctx.openRoom, render = ctx.render;
    var S = ctx.S, Chat = ctx.Chat || {};
    var requestId = 0;
    var contexts = new Map();
    var resultRooms = new Map();
    var pagination = null;
    function actor() {
      return S.networks?.find(network => network.guild_id === S.guildId)?.user_id || null;
    }
    var guildAtLastRender = S.guildId, actorAtLastRender = actor();
    function syncAccount() {
      const next = actor();
      if (guildAtLastRender === S.guildId && actorAtLastRender === next) return false;
      guildAtLastRender = S.guildId;
      actorAtLastRender = next;
      requestId++;
      pagination = null;
      contexts.clear();
      resultRooms.clear();
      Object.assign(S, {searchQuery:'', searchRoom:null, searchHits:[], searchRan:false, searchLoading:false, searchError:null});
      return true;
    }
    function checkSearchPage(result, page) {
      if (!result || result.actor !== page.actor || result.query !== page.query.trim() || !Array.isArray(result.hits))
        throw Error('Search results did not match this account and query. Run the search again.');
      if (page.room && result.hits.some(hit => hit.room_id !== page.room))
        throw Error('Search returned a different conversation. Run the search again.');
    }

    // The homeserver does the searching. This window keeps a few hundred
    // messages of one room, and the thing worth finding is almost never in that
    // window — see `client::search`.
    function renderSearch() {
      syncAccount();
      var page = el('div', 'chat-page chat-search-page');
      var scope = S.searchRoom ? roomNameOf(S.searchRoom) : 'Everywhere';
      page.appendChild(pageHeader('Search · ' + scope, function () {
        if (S.roomId) { S.view = 'room'; render(); } else { go('channels'); }
      }, searchScopeToggle()));

      var box = el('div');
      box.id = 'chat-search-box';
      var label = el('label', 'sui-input-text');
      label.setAttribute('for', 'chat-search-query');
      var input = el('input');
      input.type = 'text';
      input.id = 'chat-search-query';
      input.name = 'chat-search-query';
      input.placeholder = 'What was said';
      input.autocomplete = 'off';
      input.value = S.searchQuery || '';
      // On Enter, not on every keystroke. A search is a round trip to the
      // homeserver over the whole history of every room — typing "raid" would
      // fire four of them, and the first three answer a question nobody asked.
      input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); runSearch(input.value); }
        if (e.key === 'Escape') {
          e.preventDefault();
          if (S.roomId) { S.view = 'room'; render(); } else { go('channels'); }
        }
      });
      label.appendChild(el('span', 'chat-search-label', 'Message text'));
      label.appendChild(input);
      box.appendChild(label);
      var submit = box.appendChild(el('button', 'chat-search-submit', 'Search'));
      submit.type = 'button';
      submit.addEventListener('click', function () { runSearch(input.value); });
      page.appendChild(box);

      var scroll = el('div', 'chat-scroll');
      scroll.setAttribute('aria-live', 'polite');
      if (S.searchError) {
        scroll.appendChild(noticeBlock('Search unavailable', S.searchError, true));
        var retry = scroll.appendChild(el('button', 'chat-search-retry', 'Retry search'));
        retry.type = 'button';
        retry.addEventListener('click', function () { runSearch(S.searchQuery); });
      } else if (S.searchLoading) {
        scroll.appendChild(noticeBlock('Searching', 'Asking the homeserver.'));
      } else if (!S.searchRan) {
        scroll.appendChild(noticeBlock('Search',
          S.searchRoom
            ? 'Looking in this conversation. Press Enter to search.'
            : 'Looking everywhere you are joined. Press Enter to search.'));
      } else if (!S.searchHits.length && !(pagination && pagination.cursor)) {
        scroll.appendChild(noticeBlock('Nothing found',
          'No message matching ' + JSON.stringify(S.searchQuery) + '.'));
      } else {
        scroll.appendChild(el('p', 'chat-search-summary', S.searchHits.length + (S.searchHits.length === 1 ? ' returned match' : ' returned matches') + ' · newest first'));
        S.searchHits.forEach(function (h) { scroll.appendChild(searchHit(h)); });
      }
      if (pagination && pagination.guild === S.guildId && pagination.room === S.searchRoom &&
          S.searchRan && !S.searchLoading && !S.searchError) {
        if (pagination.error) scroll.appendChild(noticeBlock('More results unavailable', pagination.error, true));
        if (pagination.cursor) {
          var more = scroll.appendChild(el('button', 'chat-search-more', pagination.loading ? 'Loading more…' : (pagination.error ? 'Retry more results' : 'Load more results')));
          more.type = 'button';
          more.setAttribute('aria-disabled', String(pagination.loading));
          more.addEventListener('click', loadMore);
        } else if (S.searchHits.length && !pagination.error) {
          scroll.appendChild(el('p', 'chat-search-summary chat-search-end', 'No further results returned by the server.'));
        }
      }
      page.appendChild(scroll);
      return page;
    }

    // Two scopes, one control: this conversation, or everywhere. Only offered
    // when there IS a conversation to be narrower than.
    function searchScopeToggle() {
      if (!S.roomId) return null;
      var wrap = el('div', 'chat-header-actions');
      var a = el('button', 'sui-nav-btn chat-search-scope');
      a.type = 'button';
      a.title = S.searchRoom ? 'Search everywhere instead' : 'Search only this conversation';
      a.textContent = S.searchRoom ? 'Search all joined rooms' : 'Search this room';
      a.addEventListener('click', function () {
        S.searchRoom = S.searchRoom ? null : S.roomId;
        // What the field says now, which a repaint keeps — not the last query
        // sent, which may be a few keystrokes behind it.
        var live = document.getElementById('chat-search-query');
        var query = live ? live.value : S.searchQuery;
        runSearch(query || '');
      });
      wrap.appendChild(a);
      return wrap;
    }

    function roomNameOf(roomId) {
      var r = unreadFor(roomId);
      return (r && (r.name || r.canonical_alias)) || roomId;
    }

    // A hit reads as the message it is, with the room it was in above it — the
    // room is the part you cannot infer, and it is what makes a hit worth
    // clicking.
    function eventRoute(guild,room,event) {
      if (guild && room && /^\$[!-~]{1,254}$/.test(event))
        return 'comms/'+[guild,room].map(encodeURIComponent).join('/')+'/event/'+encodeURIComponent(event);
      return null;
    }
    function controlsFor(roomId) {
      if (resultRooms.has(roomId)) return resultRooms.get(roomId);
      const guild = S.guildId, reader = actor(), generation = requestId;
      const source = {
        guildId:guild, roomId, actor:reader,
        current:()=>S.view==='search' && S.guildId===guild && actor()===reader && requestId===generation,
        link:(parent,eventId,label)=>linkToMessage(parent, roomId, {event_id:eventId}, label),
        jumpTo(eventId) {
          const route=eventRoute(guild,roomId,eventId);
          if (!route || !source.current()) return;
          if (window.__BOARD_WEB__) location.assign('console/index.html#'+route);
          else invoke('open_console_window',{route}).catch(error=>{ if(source.current())ctx.showError(String(error)); });
        },
      };
      const state = {guildId:guild, roomId, view:'search', profile:{user_id:reader}, pins:[],
        get messages(){ return source.current()?S.searchHits.filter(hit=>hit.room_id===roomId).map(hit=>hit.message):[]; }};
      if (ctx.resultControls) Object.assign(source,ctx.resultControls(source,state));
      resultRooms.set(roomId,source);
      return source;
    }

    function receiveRoomUpdate(kind,payload) {
      if (!payload || payload.guild_id!==S.guildId || S.view!=='search') return;
      const source=resultRooms.get(payload.room_id);
      if (!source?.current() || (kind!=='sim' && payload.actor!==source.actor)) return;
      if (kind==='reactions') source.reactions.onReactions(payload);
      if (kind==='edited') source.reactions.onEdited(payload);
      if (kind==='redacted') source.reactions.onRedacted(payload);
      if (kind==='sim') source.sim.onLive(payload);
    }

    function searchHit(h) {
      var wrap = el('div', 'chat-search-hit');
      var guild = S.guildId, reader = actor();
      var origin = wrap.appendChild(el('div', 'chat-search-origin'));
      var head = el('a', 'chat-search-hit-room');
      head.href = 'javascript:void(0)';
      head.setAttribute('aria-label', 'Open conversation: ' + (h.room_name || h.room_id));
      // No icon. The room name is already the whole of what this line says, and
      // the guild glyph at this size is a mark the eye has to decode for nothing.
      head.appendChild(el('span', null, h.room_name || h.room_id));
      head.addEventListener('click', function () { if (guild === S.guildId && reader === actor()) openRoom(h.room_id); });
      origin.appendChild(head);
      var timestamp = h.message && h.message.ts;
      if (timestamp && !isNaN(new Date(Number(timestamp)).getTime())) {
        var date = new Date(Number(timestamp));
        var time = origin.appendChild(el('time', 'chat-search-date', date.toLocaleString()));
        wrap.classList.add('chat-search-dated');
        time.dateTime = date.toISOString();
      }
      var row = wrap.appendChild(messageNode(h.message,null,controlsFor(h.room_id)));
      highlightBody(row, S.searchQuery);
      if (h.message && h.message.event_id) contextControl(wrap, h);
      return wrap;
    }

    function highlightBody(row, query) {
      const text = (query || '').trim();
      if (!text) return;
      const pattern = new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu');
      for (const body of row.querySelectorAll('.chat-msg-body, .chat-event-what')) {
        const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
        const nodes = [];
        while (walker.nextNode()) nodes.push(walker.currentNode);
        for (const node of nodes) {
          const value = node.data;
          let offset = 0;
          const fragment = document.createDocumentFragment();
          for (const match of value.matchAll(pattern)) {
            fragment.append(value.slice(offset, match.index), el('mark', 'chat-search-match', match[0]));
            offset = match.index + match[0].length;
          }
          if (offset) {
            fragment.append(value.slice(offset));
            node.replaceWith(fragment);
          }
        }
      }
    }

    function linkToMessage(row,roomId,message,label,reveal) {
      var guild=S.guildId, reader=actor();
      var route=eventRoute(guild,roomId,message.event_id);
      if(!reader||!route)return;
      function available(){
        return guild===S.guildId && reader===actor() && (!reveal || roomId===S.roomId);
      }
      if(window.__BOARD_WEB__){
        var link=row.appendChild(el('a','chat-ref-action',label));
        link.href='console/index.html#'+route;
        link.addEventListener('click',function(event){
          if(!available() || (!event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey && reveal?.(message.event_id)))event.preventDefault();
        });
        return link;
      }else{
        var open=row.appendChild(el('button','chat-ref-action',label));open.type='button';
        open.addEventListener('click',function(){
          if(open.disabled||!available()||reveal?.(message.event_id))return;
          open.disabled=true;
          invoke('open_console_window',{route:route}).catch(function(error){if(available())ctx.showError(String(error));})
            .finally(function(){open.disabled=false;});
        });
        return open;
      }
    }

    function contextControl(wrap, hit) {
      var reader = actor(), guild = S.guildId;
      var key = JSON.stringify([guild, reader, hit.room_id, hit.message.event_id]);
      var actions = wrap.appendChild(el('div', 'chat-search-result-actions'));
      var state = contexts.get(key);
      var button = actions.appendChild(el('button', 'chat-search-context-toggle', state && state.open ? 'Hide context' : 'Show context'));
      button.type = 'button';
      linkToMessage(actions,hit.room_id,hit.message,'Read from this message');
      button.dataset.contextKey = key;
      button.setAttribute('aria-expanded', String(!!(state && state.open)));
      button.addEventListener('click', function () {
        if (guild !== S.guildId || reader !== actor()) return;
        if (state && state.open) { state.open = false; renderContextFocus(key); return; }
        if (state && state.messages) { state.open = true; renderContextFocus(key); return; }
        loadContext(hit, key);
      });
      if (!state || !state.open) return;
      var pane = wrap.appendChild(el('section', 'chat-search-context'));
      pane.tabIndex = 0;
      pane.setAttribute('aria-label', 'Surrounding conversation');
      pane.setAttribute('aria-live', 'polite');
      if (state.loading) { pane.appendChild(el('p', null, 'Loading surrounding messages…')); return; }
      if (state.error) {
        pane.appendChild(el('p', null, 'Could not load context: ' + state.error));
        var retry = pane.appendChild(el('button', null, 'Retry context'));
        retry.type = 'button';
        retry.addEventListener('click', function () { loadContext(hit, key); });
        return;
      }
      state.messages.forEach(function (message) {
        var match = message.event_id === hit.message.event_id;
        var row = pane.appendChild(el('article', 'chat-context-entry' + (match ? ' chat-context-match' : '')));
        if (match) row.appendChild(el('strong', null, 'Matching message'));
        row.appendChild(el('h3', null, message.sender_name || message.sender || 'Message'));
        if (message.ts && !isNaN(new Date(Number(message.ts)).getTime())) {
          var date = new Date(Number(message.ts));
          var time = row.appendChild(el('time', null, date.toLocaleString()));
          time.dateTime = date.toISOString();
        }
        row.appendChild(el('p', null, message.redacted?'Message removed.':message.body || 'No text content'));
        if(!match && !message.redacted && (message.ping||message.work||message.sim||message.kind==='image'))
          linkToMessage(row,hit.room_id,message,'Open message in Comms');
      });
    }

    function renderContextFocus(key) {
      render();
      var buttons = document.querySelectorAll('.chat-search-context-toggle');
      Array.prototype.forEach.call(buttons, function (button) {
        if (button.dataset.contextKey === key) button.focus();
      });
    }

    function loadContext(hit, key) {
      var previous = contexts.get(key);
      if (previous && previous.loading) { previous.open = true; render(); return; }
      var state = {open:true, loading:true}, id = requestId, guild = S.guildId;
      var scope = S.searchRoom, reader = actor();
      contexts.set(key, state);
      renderContextFocus(key);
      function current() {
        return requestId === id && S.guildId === guild && actor() === reader && S.searchRoom === scope && S.view === 'search';
      }
      return invoke('matrix_message_context', {guildId:guild, roomId:hit.room_id, eventId:hit.message.event_id, expectedActor:reader})
        .then(function (res) {
          if (!current()) return;
          if (!reader || res?.actor !== reader || res.room_id !== hit.room_id || res.event_id !== hit.message.event_id ||
              !Array.isArray(res.messages) || !res.messages.some(function (m) { return m.event_id === hit.message.event_id; })) {
            throw new Error('The requested message was not returned.');
          }
          state.messages = res.messages;
          state.loading = false;
          if (document.activeElement && document.activeElement.dataset.contextKey === key) renderContextFocus(key); else render();
        }).catch(function (error) {
          if (!current()) return;
          state.loading = false;
          state.error = String(error);
          if (document.activeElement && document.activeElement.dataset.contextKey === key) renderContextFocus(key); else render();
        });
    }

    function runSearch(query) {
      syncAccount();
      var id = ++requestId, guild = S.guildId, room = S.searchRoom, reader = actor();
      contexts.clear();
      resultRooms.clear();
      pagination = {guild:guild, actor:reader, room:room, query:query, cursor:null, loading:false, error:null, seen:new Set()};
      S.searchQuery = query;
      var live = document.getElementById('chat-search-query');
      if (live) live.value = query || '';
      S.searchError = null;
      S.searchLoading = false;
      if (!String(query || '').trim()) { S.searchRan = false; S.searchHits = []; render(); return; }
      if (!reader) {
        S.searchError = 'Select a connected Comms account to search.';
        S.searchHits = []; render(); return;
      }
      S.searchLoading = true;
      S.searchRan = true;
      render();
      var args = { guildId: guild, expectedActor: reader, query: query };
      if (room) args.roomId = room;
      function current() {
        return id === requestId && S.guildId === guild && reader === actor() && S.searchRoom === room && S.view === 'search';
      }
      return invoke('matrix_search', args)
        .then(function (res) {
          if (!current()) return;
          checkSearchPage(res, pagination);
          S.searchHits = res.hits;
          pagination.cursor = res && typeof res.next_batch === 'string' && res.next_batch || null;
          S.searchLoading = false;
          render();
        })
        .catch(function (e) {
          if (!current()) return;
          S.searchLoading = false;
          S.searchHits = [];
          S.searchError = String(e);
          render();
        });
    }
    function renderPagination() {
      var focused = document.activeElement && document.activeElement.classList.contains('chat-search-more');
      render();
      if (focused) {
        var target = document.querySelector('.chat-search-more') || document.querySelector('.chat-search-end') || document.getElementById('chat-search-query');
        if (target) { if (target.tagName === 'P') target.tabIndex = -1; target.focus(); }
      }
    }

    function loadMore() {
      var page = pagination, id = requestId;
      if (!page || page.loading || !page.cursor || page.guild !== S.guildId || page.actor !== actor() || page.room !== S.searchRoom) return;
      var cursor = page.cursor;
      page.loading = true; page.error = null;
      renderPagination();
      var args = {guildId:page.guild, expectedActor:page.actor, query:page.query, nextBatch:cursor};
      if (page.room) args.roomId = page.room;
      function current() {
        return pagination === page && requestId === id && S.guildId === page.guild && actor() === page.actor && S.searchRoom === page.room && S.view === 'search';
      }
      return invoke('matrix_search', args).then(function (res) {
        if (!current()) return;
        checkSearchPage(res, page);
        var seen = new Set(S.searchHits.map(function (hit) { return JSON.stringify([hit.room_id, hit.message.event_id]); }));
        ((res && res.hits) || []).forEach(function (hit) {
          var key = JSON.stringify([hit.room_id, hit.message.event_id]);
          if (!seen.has(key)) { seen.add(key); S.searchHits.push(hit); }
        });
        page.seen.add(cursor);
        var next = res && typeof res.next_batch === 'string' && res.next_batch || null;
        if (next && page.seen.has(next)) {
          page.error = 'The server repeated a results page. Run the search again to continue.';
          next = null;
        }
        page.cursor = next; page.loading = false;
        renderPagination();
      }).catch(function (error) {
        if (!current()) return;
        page.loading = false; page.error = String(error);
        renderPagination();
      });
    }
    Chat.runSearch = runSearch;

    // Open search, scoped to wherever the player is standing.
    function openSearch(scoped) {
      syncAccount();
      requestId++;
      contexts.clear();
      resultRooms.clear();
      pagination = null;
      S.searchLoading = false;
      S.searchError = null;
      S.searchRoom = scoped && S.roomId ? S.roomId : null;
      S.searchRan = false;
      S.searchHits = [];
      go('search');
    }
    Chat.openSearch = openSearch;

    return {
      receiveRoomUpdate:receiveRoomUpdate, syncAccount: syncAccount, renderSearch: renderSearch, runSearch: runSearch, openSearch: openSearch,
      linkToMessage: linkToMessage, roomNameOf: roomNameOf, searchHit: searchHit, searchScopeToggle: searchScopeToggle,
    };
  };
})();
