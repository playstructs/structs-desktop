/* One HTML escaper for this whole file.
 *
 * This patch builds a lot of its panels as innerHTML strings, and it had an
 * escaper buried inside the agent-UI section where the debug page's own row
 * builder could not reach it. So `row()` interpolated raw — see its comment.
 * File scope, so there is one and only one.
 */
var STRUCTS_ESC = function (s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
};

/* Remote images, through Rust.
 *
 * The app's CSP is `img-src 'self' data: blob:` — no `http:`, no `https:` —
 * so every image the webapp points at a remote host renders as a blank box.
 * The guild directory is where it shows: a guild's logo comes from
 * `guild_meta.logo`, published in that guild's own `guild.json`, and it is not
 * required to live near that guild's API —
 *
 *   SN Corp        https://beta.playstructs.com/img/logo-snc.gif
 *   Orbital Hydro  https://oh.energy/images/logo.svg   (not crew.oh.energy)
 *
 * Guilds WITHOUT a logo were fine, because the webapp draws `icon-unknown` for
 * those — which is why the list read as "some guilds have no picture" rather
 * than as a broken window.
 *
 * The CSP is not the bug. Those URLs are chosen by other players, and loading
 * them directly would tell an arbitrary host who is browsing the guild
 * directory and when. So the bytes come through `remote_image` instead — the
 * same answer the Comms window already uses for posted pictures, and the
 * reason the policy can stay shut.
 *
 * Generic on purpose: it adopts any remote `<img>` the game renders, not just
 * the guild directory, so the next screen that shows one is already handled.
 */
(function () {
  try {
    if (!window.__TAURI__ || window.__structsImgProxy) return;
    window.__structsImgProxy = true;

    var pending = {};    // url -> true while in flight
    var resolved = {};   // url -> data URI, so a re-render is free

    function adopt(img) {
      var url = img.getAttribute('src') || '';
      if (url.slice(0, 8) !== 'https://') return;
      img.dataset.remoteSrc = url;
      // Drop the blocked src NOW: leaving it set is what paints the empty box.
      img.removeAttribute('src');
      if (resolved[url]) { img.src = resolved[url]; return; }
      if (pending[url]) return;
      pending[url] = true;
      window.__TAURI__.core.invoke('remote_image', { url: url }).then(function (r) {
        delete pending[url];
        if (!r || !r.data_url) return;
        resolved[url] = r.data_url;
        // Every element waiting on this URL, not just the one that asked —
        // the directory re-renders and the same logo appears more than once.
        var all = document.querySelectorAll('img[data-remote-src]');
        for (var i = 0; i < all.length; i++) {
          if (all[i].dataset.remoteSrc === url) all[i].src = r.data_url;
        }
      }).catch(function (e) {
        delete pending[url];
        // A refusal is a fact about that guild's URL, not a window error.
        // Left as the webapp's own empty frame rather than invented artwork.
        console.info('[Structs] image not loaded: ' + url + ' — ' + e);
      });
    }

    function sweep(root) {
      if (!root || !root.querySelectorAll) return;
      if (root.tagName === 'IMG') adopt(root);
      var imgs = root.querySelectorAll('img[src^="https://"]');
      for (var i = 0; i < imgs.length; i++) adopt(imgs[i]);
    }

    sweep(document);
    // The game re-renders whole panels, so a one-shot sweep would only ever
    // fix whatever happened to be on screen at load.
    new MutationObserver(function (muts) {
      for (var i = 0; i < muts.length; i++) {
        var added = muts[i].addedNodes;
        for (var j = 0; j < added.length; j++) sweep(added[j]);
        // `src` set after insertion — the directory builds rows this way.
        if (muts[i].type === 'attributes') sweep(muts[i].target);
      }
    }).observe(document.documentElement, {
      childList: true, subtree: true, attributes: true, attributeFilter: ['src'],
    });
  } catch (e) {
    console.warn('[Structs] image proxy unavailable', e);
  }
})();

// [structs-universe DIAGNOSTIC — remove later] Identify the "dark square"
// render artifact. Hover the square and press Ctrl+Shift+D (or Cmd+Shift+D):
// logs the element stack under the cursor (id/class/rect/bg/visibility/
// content-visibility/canvas buffer) to Rust stderr (make launch-debug) and the
// console. Also flags any visible map-pip and any large dark-background element.
(function () {
  try {
    var lastX = 0, lastY = 0;
    window.addEventListener('mousemove', function (e) { lastX = e.clientX; lastY = e.clientY; }, true);
    function desc(el) {
      var cls = (el.className && el.className.baseVal !== undefined) ? el.className.baseVal : el.className;
      return el.tagName + (el.id ? '#' + el.id : '') + (cls ? '.' + String(cls).trim().replace(/\s+/g, '.').slice(0, 50) : '');
    }
    function line(el) {
      var r = el.getBoundingClientRect(), cs = getComputedStyle(el);
      var extra = el.tagName === 'CANVAS' ? (' buf=' + el.width + 'x' + el.height) : '';
      return '  ' + desc(el) + ' @' + Math.round(r.left) + ',' + Math.round(r.top) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height) +
             ' bg=' + cs.backgroundColor + ' vis=' + cs.visibility + ' op=' + cs.opacity + ' cv=' + cs.contentVisibility + ' z=' + cs.zIndex + extra;
    }
    function log(msg) { try { console.log(msg); if (window.__TAURI__) window.__TAURI__.core.invoke('conn_log', { msg: msg }).catch(function () {}); } catch (e) {} }
    window.addEventListener('keydown', function (e) {
      if (!((e.metaKey || e.ctrlKey) && e.shiftKey && (e.key === 'd' || e.key === 'D'))) return;
      try {
        var out = ['[PROBE] cursor (' + lastX + ',' + lastY + '):'];
        (document.elementsFromPoint(lastX, lastY) || []).slice(0, 7).forEach(function (el) { out.push(line(el)); });
        // Any PiP bubble currently on-screen?
        document.querySelectorAll('.map-pip').forEach(function (p) {
          var r = p.getBoundingClientRect();
          if (r.width > 0 && r.height > 0 && getComputedStyle(p).visibility !== 'hidden') out.push('  [pip-visible] ' + line(p));
        });
        log(out.join('\n'));
      } catch (e2) {}
    }, true);
  } catch (e) {}
})();

// [structs-universe] Fix invisible planetary-struct idle (active-loop) animations.
// The webapp renders these struct animations with Lottie's CANVAS renderer. A
// canvas Lottie initialized while its map container is display:none gets a 0x0
// drawing buffer and never recovers, because the canvas renderer sizes its
// buffer once from the container and does NOT auto-resize when the container
// later gains size. All maps (alpha-base, raid, preview) are built at load but
// only one is shown, so every animation on an initially-hidden map is stuck at
// 0x0 — most visibly, the DEFENDING planet's structs when you open a raid.
// Fix: when a map container becomes visible, ask Lottie to resize its 0-size
// canvas animations so the buffer grows to the container. SVG animations are
// unaffected (they scale via the DOM), so this is a no-op for them.
(function () {
  try {
    // Disable image smoothing so Lottie's canvas renderer draws the struct
    // sprites crisp (pixel art) instead of bilinear-blurred. Lottie leaves the
    // context default (smoothing ON) for these, so — like the victory/defeat
    // banner patch does — we force it off. Set the prefixed variants too for
    // older WebKit. Cheap and idempotent; safe to re-apply on every resize.
    function crispCanvas(cv) {
      try {
        var ctx = cv.getContext && cv.getContext('2d');
        if (!ctx) return;
        ctx.imageSmoothingEnabled = false;
        ctx.webkitImageSmoothingEnabled = false;
        ctx.mozImageSmoothingEnabled = false;
        ctx.msImageSmoothingEnabled = false;
      } catch (e) {}
    }
    function resizeZeroCanvasAnimations(rootEl) {
      var L = window.lottie;
      if (!L || !L.getRegisteredAnimations) return 0;
      var fixed = 0;
      L.getRegisteredAnimations().forEach(function (a) {
        try {
          var w = a && a.wrapper;
          if (!w || (rootEl && !rootEl.contains(w))) return;
          var cv = w.querySelector && w.querySelector('canvas');
          if (!cv) return;
          if ((cv.width === 0 || cv.height === 0) && w.offsetWidth > 0) {
            a.resize();
            if (cv.width > 0 && cv.height > 0) fixed++;
          }
          // Crisp-ify every canvas animation on the shown map, not just the
          // ones we resized — the already-sized ones render blurry too.
          if (cv.width > 0 && cv.height > 0) crispCanvas(cv);
        } catch (e) {}
      });
      return fixed;
    }
    // Resize a few times to catch animations that finish loading right around
    // the moment their map is shown (Lottie load is async).
    function scheduleResize(rootEl) {
      requestAnimationFrame(function () { resizeZeroCanvasAnimations(rootEl); });
      setTimeout(function () { resizeZeroCanvasAnimations(rootEl); }, 300);
      setTimeout(function () { resizeZeroCanvasAnimations(rootEl); }, 1200);
    }
    function isVisible(el) {
      return !el.classList.contains('hidden') && el.offsetWidth > 0;
    }
    function watch() {
      var maps = document.querySelectorAll('.map-container');
      if (!maps.length) { setTimeout(watch, 500); return; }
      maps.forEach(function (m) {
        var wasVisible = isVisible(m);
        var obs = new MutationObserver(function () {
          var vis = isVisible(m);
          if (vis && !wasVisible) scheduleResize(m);
          wasVisible = vis;
        });
        obs.observe(m, { attributes: true, attributeFilter: ['class', 'style'] });
        if (wasVisible) scheduleResize(m);
      });
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch);
    else watch();
  } catch (e) {}
})();

// Config and fetch proxy are injected by Tauri initialization script before this runs.
// This file handles relative URL resolution for the proxied fetch.
if (window.__STRUCTS_CONFIG__ && window.__TAURI__) {
  const guildApi = window.__STRUCTS_CONFIG__.guildApi;
  if (guildApi) {
    // Strip trailing /api so we get the base origin for relative URL resolution
    const apiBase = guildApi.replace(/\/api\/?$/, '');
    // The webapp is written for a page the guild serves, so it asks for the
    // guild with a bare path: GuildAPI is '/api', and so is the onboarding
    // telemetry. Those — and ONLY those — get the guild origin. Every other
    // absolute path is one of the app's own bundled files and has to stay on
    // tauri://localhost: '/img/focus/target-selected-*.gif', the burst that
    // confirms a picked target (webapp 67f3ce51), is fetched for its BYTES,
    // and sending that to the guild sent it back through proxy_fetch, which
    // then decoded every body as UTF-8 text — so the blob was mangled and the
    // burst never played anywhere in the app, while the same art worked in
    // the Raid View, which asks for it without the leading slash. (proxy_fetch
    // now carries bytes intact, but the app's own files still belong here.)
    const toGuildUrl = (url) => (typeof url === 'string' && url.startsWith('/api')) ? apiBase + url : url;
    const proxiedFetch = window.fetch;
    window.fetch = function(input, init) {
      let url = (typeof input === 'string') ? input : input.url;
      url = toGuildUrl(url);
      var p = (typeof input === 'string')
        ? proxiedFetch.call(this, url, init)
        : proxiedFetch.call(this, new Request(url, input), init);
      // Tap Guild API auth state. A 401/403 means the server session expired;
      // the connection monitor watches this to drive session keepalive/recovery.
      // Cheap (status only — no body read), guild-API requests only.
      if (url.indexOf('/api') !== -1) {
        p.then(function(res) {
          try {
            var s = window.__STRUCTS_CONN__ && window.__STRUCTS_CONN__.guildAuth;
            if (!s) return;
            if (res.status === 401 || res.status === 403) {
              s.failedAt = Date.now();
              s.failCount++;
            } else if (res.status >= 200 && res.status < 300) {
              s.lastOkAt = Date.now();
            }
          } catch (e) {}
        }, function() {});
      }
      return p;
    };

    // navigator.sendBeacon is not that fetch, and nothing resolves its URL: a
    // relative '/api/...' resolves against the page, which in the app is
    // tauri://localhost — and the Beacon API refuses any scheme that is not
    // http(s) by THROWING a TypeError at the caller. The webapp's onboarding
    // telemetry flushes with a beacon from inside TutorialMode.launch(),
    // before the reload that starts Combat Training, so that throw took the
    // whole Launch Tutorial click with it: no session flag, no reload, a dead
    // button (webapp d8dcd64e; the browser never saw this, its page is https).
    // Resolve the URL the way fetch does, and never let a beacon throw: the
    // false answer leaves the events queued for the next fetch flush.
    const nativeBeacon = navigator.sendBeacon && navigator.sendBeacon.bind(navigator);
    if (nativeBeacon) {
      navigator.sendBeacon = function(url, data) {
        try {
          return nativeBeacon(toGuildUrl(url), data);
        } catch (e) {
          return false;
        }
      };
    }
  }
  console.info('Guild config loaded:', window.__STRUCTS_CONFIG__);

  // ── StructsEvents: the one way this window listens (see frontend/events.js) ──
// StructsEvents — the one way a window listens for a Rust event.
//
// Wraps `__TAURI__.event.listen` (or the web board's SSE shim, whichever is
// installed) and, half a second after the last registration, tells Rust which
// names this window listens for (`events_listening`). Rust shows that next to
// its own emit counts in `structs_system status` → `events`, so a listener
// that never registers — the board's were silently dead for lack of a
// capability entry, 2026-07 — is a visible finding instead of a mystery.
//
// Always defined, even without Tauri (the jsdom harness), so a window's boot
// never depends on the runtime being there: without it, listen() is a no-op.
(function () {
  if (window.StructsEvents) return;
  var names = [];
  var timer = null;
  function tauri() { return window.__TAURI__ || null; }
  function announce() {
    timer = null;
    var T = tauri();
    if (!T || !T.core || typeof T.core.invoke !== 'function') return;
    try {
      var p = T.core.invoke('events_listening', { names: names.slice() });
      if (p && typeof p.catch === 'function') p.catch(function () {});
    } catch (e) { /* a window without the command (web board) just isn't counted */ }
  }
  window.StructsEvents = {
    listen: function (name, cb) {
      if (names.indexOf(name) < 0) names.push(name);
      if (timer) clearTimeout(timer);
      timer = setTimeout(announce, 500);
      var T = tauri();
      if (!T || !T.event || typeof T.event.listen !== 'function') {
        return Promise.resolve(function unlisten() {});
      }
      return T.event.listen(name, cb);
    },
    names: function () { return names.slice(); },
    // For tests: flush the pending announcement now.
    announceNow: function () { if (timer) clearTimeout(timer); announce(); }
  };
})();

  // ── Connection-health shared state ──
  // Populated by the WebSocket proxy (grass) and the sync path (signing),
  // consumed by setupConnectionMonitor. Declared early so the proxy below
  // can stamp it on the first grass connection.
  window.__STRUCTS_CONN__ = window.__STRUCTS_CONN__ || {
    grass: { lastMessageAt: 0, lastOpenAt: 0, lastCloseAt: 0, closeCount: 0, readyState: -1, ws: null },
    signing: { present: false, lastSeenAt: 0 },
    // Guild REST session liveness. The webapp's /api/* surface is session-gated;
    // after a long idle (no REST traffic — steady-state data comes over grass)
    // the server session times out and every /api call returns 401, which breaks
    // raid rendering (enemy data can't be fetched). Stamped by the fetch tap below.
    guildAuth: { lastOkAt: 0, failedAt: 0, failCount: 0 },
    lastReloadAt: 0,
    reloadCount: 0
  };

  // ── Desktop Notifications for NATS events ──
  // Intercepts NATS WebSocket messages and fires native desktop notifications
  // for game events relevant to the current player. Uses gameState context to
  // filter out events about other players.
  (function setupStructsNotifications() {

    // ── Player Context ──
    // Returns the current player's IDs from the webapp's global gameState.
    // These are set after login, so early messages (before auth) are ignored.
    function getPlayerContext() {
      try {
        var kp = window.gameState && window.gameState.keyPlayers;
        if (!kp) return null;
        // KeyPlayer keys: 'player', 'raid_enemy', 'planet_raider'
        var me = kp.player || kp['player'];
        if (!me || !me.id) return null;
        return {
          playerId: me.id,                              // e.g. "1-18"
          planetId: me.planet && me.planet.id,          // e.g. "2-156"
          fleetId: me.fleet && me.fleet.id,             // e.g. "9-18"
          structs: me.structs || {}                     // { "5-42": Struct, ... }
        };
      } catch (e) {
        return null;
      }
    }

    // ── Display Name Helpers ──
    // Format: "player_name (id)", "planet_name (id)", "player_name (fleet_id)"
    function playerDisplay(playerId) {
      try {
        var kp = window.gameState && window.gameState.keyPlayers;
        if (kp && kp.player && kp.player.player && kp.player.id === playerId) {
          var name = kp.player.player.name || kp.player.player.username;
          if (name) return name + ' (' + playerId + ')';
        }
      } catch (e) {}
      return playerId || 'unknown';
    }

    function planetDisplay(planetId) {
      try {
        var kp = window.gameState && window.gameState.keyPlayers;
        if (kp && kp.player && kp.player.planet && kp.player.planet.id === planetId) {
          var name = kp.player.planet.name;
          if (name) return name + ' (' + planetId + ')';
        }
      } catch (e) {}
      return planetId || 'unknown';
    }

    function fleetDisplay(fleetId) {
      // Fleet shares index with player: fleet 9-X → player 1-X
      try {
        var playerIndex = fleetId && fleetId.split('-')[1];
        var playerId = '1-' + playerIndex;
        var kp = window.gameState && window.gameState.keyPlayers;
        if (kp && kp.player && kp.player.id === playerId) {
          var name = kp.player.player && (kp.player.player.name || kp.player.player.username);
          if (name) return name + ' (' + fleetId + ')';
        }
      } catch (e) {}
      return fleetId || 'unknown';
    }

    // ── Struct Type Name Lookup ──
    // Looks up the class name (e.g. "Reactor", "Mining Rig") from gameState
    // NATS struct subjects are like "structs.planet.2-156" or struct IDs like "5-1234"
    function structTypeName(structId) {
      try {
        var kp = window.gameState && window.gameState.keyPlayers;
        if (!kp || !kp.player || !kp.player.structs) return null;
        var struct = kp.player.structs[structId];
        if (!struct || !struct.type) return null;
        var structTypes = window.gameState.structTypes;
        if (!structTypes) return null;
        var structType = structTypes.getStructTypeById(struct.type);
        if (!structType) return null;
        return structType.type || structType['class'] || structType.category || null;
      } catch (e) { return null; }
    }

    // Format a struct reference: "Frigate" or just "Struct"
    function structDisplay(structId) {
      var name = structTypeName(structId);
      return name || 'Struct';
    }

    // Every JSON object in a raw NATS-over-WebSocket frame, in order.
    // Pure: shared with the harness test in scripts/harness-tests.
    window.__STRUCTS_GRASS_PARSE__ = function(raw) {
      var out = [];
      if (typeof raw !== 'string') return out;
      var pos = 0;
      while (true) {
        var start = raw.indexOf('{', pos);
        if (start === -1) break;
        var depth = 0, end = -1, inStr = false, esc = false;
        for (var i = start; i < raw.length; i++) {
          var ch = raw[i];
          if (inStr) {
            if (esc) { esc = false; }
            else if (ch === '\\') { esc = true; }
            else if (ch === '"') { inStr = false; }
            continue;
          }
          if (ch === '"') { inStr = true; continue; }
          if (ch === '{') depth++;
          else if (ch === '}') { depth--; if (depth === 0) { end = i + 1; break; } }
        }
        if (end === -1) break; // a payload split across frames: nothing more to read here
        try {
          var obj = JSON.parse(raw.substring(start, end));
          if (obj && typeof obj === 'object') out.push(obj);
        } catch (e) { /* not JSON (protocol noise between MSG lines) */ }
        pos = end;
      }
      return out;
    };

    // Helper: extract planet ID from NATS subject like "structs.planet.2-156"
    function subjectPlanetId(subject) {
      if (!subject) return null;
      var parts = subject.split('.');
      for (var i = 0; i < parts.length; i++) {
        if (parts[i].indexOf('2-') === 0) return parts[i];
      }
      return null;
    }

    /* Does this GRASS subject name `id` as a WHOLE token?
     *
     * Subjects are dot-delimited, e.g.
     *   structs.inventory.ualpha.0-1.1-1957.structs1wvqnnuhcd6g4up37km04vrqm6m9a7vtg5df9tl
     * so testing with indexOf() matches any id that merely CONTAINS ours.
     * Player 1-195 was notified "You sent 1 Alpha Matter" for an event that
     * belonged to 1-1957, because "1-1957".indexOf("1-195") === 0. The entire
     * 1-1950…1-1958 cohort collides with 1-195, and the same trap exists at
     * every ten-fold boundary — 1-19 collides with 1-190…1-199, and so on. It
     * stays invisible until someone registers an id in the colliding range.
     *
     * Splitting on the delimiter and comparing whole tokens is exact: ids never
     * contain a dot, so a token is always a complete id.
     */
    function subjectRefersTo(subject, id) {
      if (!subject || !id) return false;
      var parts = String(subject).split('.');
      for (var i = 0; i < parts.length; i++) {
        if (parts[i] === String(id)) return true;
      }
      return false;
    }

    // Helper: check if a struct ID belongs to us
    function isMyStruct(structId, ctx) {
      return ctx && ctx.structs && ctx.structs.hasOwnProperty(structId);
    }

    // ── Notification Definitions ──
    // Each entry has: title, format(data, ctx), filter(data, ctx) → boolean
    // filter() returns true if this event is relevant to the current player.
    // If filter is omitted, the event always notifies.
    // ── Raid Status Mapping ──
    var RAID_STATUS_MESSAGES = {
      'requested':          { defending: 'A raid has been requested against your Planet', attacking: 'Your raid request has been submitted' },
      'initiated':          { defending: 'Your Planet is under attack!', attacking: 'Your raid has begun!' },
      'ongoing':            { defending: 'Your Planet is under attack!', attacking: 'Your raid is in progress' },
      'attackerDefeated':   { defending: 'Raid repelled! The attacker has been defeated', attacking: 'Your Fleet was defeated in the raid' },
      'attackerRetreated':  { defending: 'The attacker has retreated from your Planet', attacking: 'Your Fleet has retreated' },
      'raidSuccessful':     { defending: 'Raid successful — Ore was seized from your Planet!', attacking: 'Raid successful — Ore has been seized!' },
      'demilitarized':      { defending: 'Your Planet has been demilitarized', attacking: 'The target Planet has been demilitarized' }
    };

    // ── Struct Status Bitflag Decoder ──
    var STRUCT_STATUS_FLAGS = {
      1: 'Materialized', 2: 'Built', 4: 'Online', 8: 'Stored',
      16: 'Hidden', 32: 'Destroyed', 64: 'Locked'
    };

    function decodeStructStatus(statusValue) {
      if (typeof statusValue !== 'number') return statusValue;
      var flags = [];
      for (var bit in STRUCT_STATUS_FLAGS) {
        if (statusValue & parseInt(bit)) flags.push(STRUCT_STATUS_FLAGS[bit]);
      }
      return flags.length > 0 ? flags.join(', ') : 'Unknown';
    }

    // ── Unit Display Formatter ──
    // Mirrors structs.UNIT_DISPLAY_FORMAT from structs-pg
    /* Alpha, ore and power, on the game's own ladders.
     *
     * The tables live in units.js rather than here. This file used to carry a
     * third private copy of them — after board.js's and Rust's — and copies of
     * these tables have already drifted once: the Rust suite still records that
     * ore's Tg divisor was 1e12 in one place and 1e18 in another, a factor of a
     * million on a number a player reads as a holding.
     */
    function formatUnit(amount, denom) {
      if (amount == null || amount === '?') return '?';
      var num = parseFloat(amount);
      if (isNaN(num)) return String(amount);
      var U = window.StructsUnits;
      if (denom === 'ore') return U.fmtOre(num);
      if (denom === 'milliwatt') return U.fmtWatts(num);
      // No denom means Alpha: the debug panel's commonest column.
      if (denom === 'ualpha' || !denom) return U.fmtAlpha(num);
      return String(amount);
    }

    var NOTIFICATION_EVENTS = {

      // ── 🔴 URGENT ──

      'raid_status': {
        priority: 'urgent',
        title: function(d, ctx) {
          var planetId = d.detail && d.detail.planet_id;
          var status = d.detail && d.detail.status;
          if (ctx && planetId === ctx.planetId) {
            if (status === 'initiated' || status === 'ongoing') return 'Your Planet is Under Raid!';
            if (status === 'attackerDefeated' || status === 'attackerRetreated') return 'Raid Repelled!';
            if (status === 'raidSuccessful') return 'Raid Successful!';
            if (status === 'demilitarized') return 'Planet Demilitarized';
            return 'Raid Alert';
          }
          return 'Raid Update';
        },
        format: function(d, ctx) {
          var detail = d.detail || {};
          var status = detail.status || 'unknown';
          var planetId = detail.planet_id || subjectPlanetId(d.subject) || 'unknown';
          var msgs = RAID_STATUS_MESSAGES[status];

          if (ctx && planetId === ctx.planetId) {
            var msg = msgs ? msgs.defending : 'Raid status changed on your Planet';
            if (status === 'raidSuccessful' && detail.seized_ore) {
              msg = formatUnit(detail.seized_ore, 'ore') + ' Ore was seized from your Planet!';
            }
            return msg;
          }
          // Our Fleet raiding someone else
          var attackMsg = msgs ? msgs.attacking : 'Raid status: ' + status;
          if (status === 'raidSuccessful' && detail.seized_ore) {
            attackMsg = 'Raid successful — ' + formatUnit(detail.seized_ore, 'ore') + ' Ore seized!';
          }
          return attackMsg;
        },
        filter: function(d, ctx) {
          if (!ctx) return false;
          var planetId = (d.detail && d.detail.planet_id) || subjectPlanetId(d.subject);
          var fleetId = d.detail && d.detail.fleet_id;
          return planetId === ctx.planetId || fleetId === ctx.fleetId;
        },
        debounce: 2000
      },

      'struct_attack': {
        priority: 'urgent',
        title: function() { return 'Structs Under Attack!'; },
        format: function(d) {
          var shots = (d.detail && d.detail.eventAttackShotDetail) || [];
          // Try to name the target Structs
          var targets = [];
          for (var i = 0; i < shots.length; i++) {
            var tid = shots[i].targetStructId;
            if (tid) {
              var name = structDisplay(tid);
              if (targets.indexOf(name) === -1) targets.push(name);
            }
          }
          if (targets.length > 0) return shots.length + ' shot(s) fired at ' + targets.join(', ');
          return shots.length + ' shot(s) fired at your Structs';
        },
        filter: function(d, ctx) {
          if (!ctx) return false;
          var shots = (d.detail && d.detail.eventAttackShotDetail) || [];
          for (var i = 0; i < shots.length; i++) {
            if (isMyStruct(shots[i].targetStructId, ctx)) return true;
            if (isMyStruct(shots[i].blockedByStructId, ctx)) return true;
          }
          var planetId = subjectPlanetId(d.subject);
          return planetId === ctx.planetId;
        },
        debounce: 2000
      },

      'fleet_arrive': {
        priority: 'urgent',
        title: function(d, ctx) {
          var fleetId = d.detail && d.detail.fleet_id;
          if (ctx && fleetId === ctx.fleetId) return 'Your Fleet Has Arrived';
          return 'Enemy Fleet Incoming!';
        },
        format: function(d, ctx) {
          var fleetId = d.detail && d.detail.fleet_id;
          var planetId = subjectPlanetId(d.subject);
          if (ctx && fleetId === ctx.fleetId) {
            return 'Your Fleet arrived at Planet ' + planetDisplay(planetId);
          }
          return 'Enemy Fleet ' + fleetDisplay(fleetId) + ' has arrived at your Planet';
        },
        filter: function(d, ctx) {
          if (!ctx) return false;
          var fleetId = d.detail && d.detail.fleet_id;
          var planetId = subjectPlanetId(d.subject);
          return fleetId === ctx.fleetId || planetId === ctx.planetId;
        },
        debounce: 3000
      },

      'fleet_depart': {
        priority: 'important',
        title: function(d, ctx) {
          var fleetId = d.detail && d.detail.fleet_id;
          if (ctx && fleetId === ctx.fleetId) return 'Your Fleet Departed';
          return 'Enemy Fleet Left';
        },
        format: function(d, ctx) {
          var fleetId = d.detail && d.detail.fleet_id;
          var planetId = subjectPlanetId(d.subject);
          if (ctx && fleetId === ctx.fleetId) {
            return 'Your Fleet departed from Planet ' + planetDisplay(planetId);
          }
          return 'Enemy Fleet ' + fleetDisplay(fleetId) + ' has left your Planet';
        },
        filter: function(d, ctx) {
          if (!ctx) return false;
          var fleetId = d.detail && d.detail.fleet_id;
          var planetId = subjectPlanetId(d.subject);
          return fleetId === ctx.fleetId || planetId === ctx.planetId;
        },
        debounce: 3000
      },

      // ── 🟡 IMPORTANT ──

      'struct_block_ore_mine_start': {
        priority: 'important',
        title: function() { return 'Mining Started'; },
        format: function(d) {
          var sid = d.detail && d.detail.struct_id;
          var name = sid ? structDisplay(sid) : 'A Mining Rig';
          return name + ' has started mining';
        },
        filter: function(d, ctx) {
          if (!ctx) return false;
          var planetId = subjectPlanetId(d.subject);
          return planetId === ctx.planetId;
        },
        debounce: 5000
      },

      'struct_block_ore_refine_start': {
        priority: 'important',
        title: function() { return 'Refining Started'; },
        format: function(d) {
          var sid = d.detail && d.detail.struct_id;
          var name = sid ? structDisplay(sid) : 'A Refinery';
          return name + ' has started refining';
        },
        filter: function(d, ctx) {
          if (!ctx) return false;
          var planetId = subjectPlanetId(d.subject);
          return planetId === ctx.planetId;
        },
        debounce: 5000
      },

      'struct_block_build_start': {
        priority: 'important',
        title: function(d) {
          var sid = d.detail && d.detail.struct_id;
          var className = sid ? structTypeName(sid) : null;
          return (className || 'Struct') + ' Build Started';
        },
        format: function(d) {
          var sid = d.detail && d.detail.struct_id;
          var name = sid ? structDisplay(sid) : 'A Struct';
          return name + ' has started building on your Planet';
        },
        filter: function(d, ctx) {
          if (!ctx) return false;
          var planetId = subjectPlanetId(d.subject);
          return planetId === ctx.planetId;
        },
        debounce: 5000
      },

      'struct_status': {
        priority: 'important',
        title: function(d) {
          var status = d.detail && d.detail.status;
          var sid = d.detail && d.detail.struct_id;
          var className = (sid ? structTypeName(sid) : null) || 'Struct';
          if (typeof status === 'number') {
            if (status & 32) return className + ' Destroyed';
          }
          return className + ' Status Changed';
        },
        format: function(d) {
          var status = d.detail && d.detail.status;
          var sid = d.detail && d.detail.struct_id;
          var name = sid ? structDisplay(sid) : 'A Struct';
          if (typeof status === 'number') {
            if (status & 32) return name + ' on your Planet has been destroyed';
            return name + ' is now ' + decodeStructStatus(status);
          }
          return name + ' status changed';
        },
        filter: function(d, ctx) {
          if (!ctx) return false;
          var planetId = subjectPlanetId(d.subject);
          return planetId === ctx.planetId;
        },
        debounce: 5000
      },

      // Alpha Matter transfers
      'sent': {
        priority: 'important',
        title: function() { return 'Alpha Matter Sent'; },
        format: function(d) {
          var amount = d.amount || (d.detail && d.detail.amount) || '?';
          return 'You sent ' + formatUnit(amount, 'ualpha') + ' of Alpha Matter';
        },
        filter: function(d, ctx) {
          if (!ctx) return false;
          return subjectRefersTo(d.subject, ctx.playerId);
        },
        debounce: 3000
      },

      'received': {
        priority: 'important',
        title: function() { return 'Alpha Matter Received'; },
        format: function(d) {
          var amount = d.amount || (d.detail && d.detail.amount) || '?';
          var from = d.counterparty || (d.detail && d.detail.counterparty) || 'unknown';
          return 'You received ' + formatUnit(amount, 'ualpha') + ' of Alpha Matter from ' + from;
        },
        filter: function(d, ctx) {
          if (!ctx) return false;
          return subjectRefersTo(d.subject, ctx.playerId);
        },
        debounce: 3000
      },

      // Power overload
      'load': {
        priority: 'urgent',
        title: function() { return 'Power Overload!'; },
        format: function() {
          return 'Your power load exceeds capacity — all Structs halted!';
        },
        filter: function(d, ctx) {
          if (!ctx) return false;
          // Only care about our own player's load changes
          if (!(subjectRefersTo(d.subject, ctx.playerId))) return false;
          // Only notify if this is actually an overload
          // (we'd need capacity info — for now, always notify on load changes to our player)
          return true;
        },
        debounce: 10000
      },

      'capacity': {
        priority: 'important',
        title: function() { return 'Power Capacity Changed'; },
        format: function(d) {
          return 'Your power capacity has changed — check your power balance';
        },
        filter: function(d, ctx) {
          if (!ctx) return false;
          return subjectRefersTo(d.subject, ctx.playerId);
        },
        debounce: 10000
      }
    };

    // ── Debounce ──
    var lastNotification = {};
    var DEFAULT_DEBOUNCE_MS = 5000;

    function shouldNotify(category, debounceMs) {
      var now = Date.now();
      var ms = debounceMs || DEFAULT_DEBOUNCE_MS;
      if (lastNotification[category] && (now - lastNotification[category]) < ms) {
        return false;
      }
      lastNotification[category] = now;
      return true;
    }

    // `channel` is the grass event category, which is also the key the
    // Notifications section switches on (Rust: notifications::CHANNELS). Rust
    // is the gate — passing the category through is the whole wiring, and a
    // category with no switch yet still notifies (is_on fails open).
    // `target` is the planet (or fleet) the alert is about: clicking the
    // notification opens the Map Viewer there. Every grass frame that rates
    // an alert names its planet, in the detail or the subject.
    function sendNotification(title, body, channel, target) {
      if (window.__TAURI__) {
        window.__TAURI__.core.invoke('send_notification',
          { title: title, body: body, channel: channel || null, target: target || null })
          .catch(function(e) { console.warn('[Structs Notify] Failed:', e); });
      }
    }
    function notificationTarget(d) {
      var detail = (d && d.detail) || {};
      return detail.planet_id || subjectPlanetId(d && d.subject) || detail.fleet_id || null;
    }

    // ── Notification Preferences ──
    window.__STRUCTS_NOTIFICATIONS__ = {
      enabled: true,
      categories: Object.keys(NOTIFICATION_EVENTS).reduce(function(acc, k) {
        acc[k] = true;
        return acc;
      }, {}),
      toggle: function(category, on) {
        if (category === 'all') {
          this.enabled = on !== undefined ? on : !this.enabled;
        } else if (this.categories.hasOwnProperty(category)) {
          this.categories[category] = on !== undefined ? on : !this.categories[category];
        }
      }
    };

    // ── WebSocket Proxy ──
    // Intercept WebSocket to tap NATS messages transparently.
    //
    // Tap accounting. Measured 2026-09-04 (production NATS delivers 100% to a
    // raw client on the same machine; the Rust side stores every event it is
    // handed) that ~20% of frames never reach Rust from THIS tap. These
    // counters, logged once a minute through conn_log, say where: frames seen,
    // payloads parsed, invokes that resolved, invokes that rejected (+ why).
    var grassStats = { frames: 0, blobs: 0, msgs: 0, invoked: 0, ok: 0, failed: 0, parseErr: 0, lastErr: '' };
    window.__STRUCTS_GRASS_STATS__ = grassStats;
    setInterval(function () {
      if (!grassStats.frames || !window.__TAURI__) return;
      var line = 'grass tap: frames=' + grassStats.frames + ' blobs=' + grassStats.blobs + ' msgs=' + grassStats.msgs +
        ' invoked=' + grassStats.invoked + ' ok=' + grassStats.ok + ' failed=' + grassStats.failed +
        ' parseErr=' + grassStats.parseErr + (grassStats.lastErr ? ' lastErr=' + grassStats.lastErr : '');
      grassStats.frames = grassStats.blobs = grassStats.msgs = grassStats.invoked = grassStats.ok = grassStats.failed = grassStats.parseErr = 0;
      grassStats.lastErr = '';
      window.__TAURI__.core.invoke('conn_log', { msg: line }).catch(function () {});
    }, 60000);
    var OriginalWebSocket = window.WebSocket;
    window.WebSocket = new Proxy(OriginalWebSocket, {
      construct: function(target, args) {
        var url = args[0] || '';

        // TLS self-heal for grass. A guild that moves its NATS port behind
        // TLS keeps publishing ws:// until its guild.json catches up (live
        // case: oh.energy, 2026-08-28 — grass died and every charge-gated
        // loop idled). If plain-ws grass keeps closing without EVER
        // delivering a message, upgrade the connection attempts to wss://;
        // once an upgrade works the flag keeps later reconnects on wss too.
        if (url.indexOf('ws://') === 0 && url.indexOf('1443') !== -1
            && window.__STRUCTS_CONN__ && window.__STRUCTS_CONN__.grass) {
          var gconn = window.__STRUCTS_CONN__.grass;
          if (gconn.tlsUpgraded || (gconn.closeCount >= 3 && !gconn.lastMessageAt)) {
            url = 'wss://' + url.slice('ws://'.length);
            args = [url].concat([].slice.call(args, 1));
            if (!gconn.tlsUpgraded) {
              gconn.tlsUpgraded = true;
              console.warn('[Structs Notify] grass ws:// fails without ever delivering — retrying as', url);
            }
          }
        }

        var ws = new target(...args);

        // Only hook NATS WebSocket connections (port 1443 / grassNatsWs)
        var grassUrl = (window.__STRUCTS_CONFIG__ && window.__STRUCTS_CONFIG__.grassNatsWs) || ':1443';
        if (url.indexOf('1443') !== -1 || url.indexOf(grassUrl) !== -1) {
          console.info('[Structs Notify] Hooked NATS WebSocket:', url);

          // Connection-health stamps (consumed by setupConnectionMonitor).
          // lastMessageAt is the most reliable liveness signal — grass streams
          // block events continuously, so a long silence = degraded/dead even
          // when readyState lies.
          var conn = window.__STRUCTS_CONN__.grass;
          conn.ws = ws;
          conn.lastOpenAt = Date.now();
          conn.readyState = ws.readyState;
          ws.addEventListener('open', function() {
            conn.lastOpenAt = Date.now();
            conn.readyState = ws.readyState;
          });
          ws.addEventListener('close', function() {
            conn.lastCloseAt = Date.now();
            conn.closeCount++;
            conn.readyState = ws.readyState;
          });
          ws.addEventListener('error', function() {
            conn.readyState = ws.readyState;
          });
          ws.addEventListener('message', function() {
            conn.lastMessageAt = Date.now();
            conn.readyState = ws.readyState;
          });

          ws.addEventListener('message', function(event) {
            try {
              // NB: do NOT gate on __STRUCTS_NOTIFICATIONS__.enabled here. The
              // MCP event buffer + reactivity driver are independent consumers
              // of the grass stream; gating them on the desktop-notification
              // toggle silently kills structs_events (and live UI refresh) when
              // a user turns notifications off. Only the notification DISPATCH
              // below is gated on `enabled`.

              // Handle both string and binary NATS frames
              var raw;
              grassStats.frames++;
              if (typeof event.data === 'string') {
                raw = event.data;
              } else if (event.data instanceof ArrayBuffer) {
                raw = new TextDecoder().decode(event.data);
              } else {
                grassStats.blobs++;
                return; // Blob — skip
              }

              // A NATS WebSocket frame carries as many MSG payloads as the
              // server had ready — every planet_activity row of a block lands
              // in ONE frame (health + status + build_start for a new struct).
              // This used to parse only the first JSON object per frame and
              // silently dropped the rest: measured 2026-09-04 as a flat 25%
              // loss across every category (1,674 status rows emitted in an
              // hour, 1,223 received), which is what left the snapshot
              // believing built structs were still building. Walk them all.
              var messages = window.__STRUCTS_GRASS_PARSE__(raw);
              for (var mi = 0; mi < messages.length; mi++) {
              var data = messages[mi];
              if (!data.category) continue;
              grassStats.msgs++;

              // Push all events to Rust event buffer for MCP access.
              // Fold any TOP-LEVEL grass fields into `detail` first: inventory
              // events (refined/mined/sent/received/burned/infused) carry their
              // `amount` at the top level of the message, NOT inside `detail`, so
              // forwarding only `data.detail` dropped it and the MCP feed could
              // never see inventory amounts. Merge top-level extras first, then
              // let the structured `detail` keys win on any conflict.
              // `block` ticks are forwarded too — Rust relays them to the GRASS
              // page as a liveness heartbeat but keeps them out of the MCP buffer.
              if (window.__TAURI__) {
                var mergedDetail = {};
                for (var __k in data) {
                  if (__k !== 'category' && __k !== 'subject' && __k !== 'detail') {
                    mergedDetail[__k] = data[__k];
                  }
                }
                if (data.detail && typeof data.detail === 'object') {
                  for (var __d in data.detail) mergedDetail[__d] = data.detail[__d];
                }
                grassStats.invoked++;
                window.__TAURI__.core.invoke('push_game_event', {
                  event: {
                    category: data.category,
                    subject: data.subject || '',
                    detail: mergedDetail,
                    timestamp: Date.now()
                  }
                }).then(function () { grassStats.ok++; }, function (e) {
                  grassStats.failed++;
                  grassStats.lastErr = String(e && e.message ? e.message : e).slice(0, 120);
                });
              }

              // Nudge the reactivity driver so the open menu page reflects the change.
              if (window.__STRUCTS_REACTIVITY__) {
                window.__STRUCTS_REACTIVITY__.onGrassFrame(data.category);
              }
              // The sound hooks (setupStructsSound) see every frame here, BEFORE the
              // game's own listener enqueues its animations — that ordering is
              // what lets an EVADE animation learn its cause. Not gated by the
              // notifications switch below.
              if (window.__STRUCTS_SOUND_GRASS__) {
                try { window.__STRUCTS_SOUND_GRASS__(data); } catch (e) { /* a sound hook must never stop the feed */ }
              }

              // Desktop notifications are independently gated (the feed + reactivity above always run).
              if (!window.__STRUCTS_NOTIFICATIONS__.enabled) return;

              var eventDef = NOTIFICATION_EVENTS[data.category];
              if (!eventDef) {
                console.debug('[Structs Notify] Unhandled category:', data.category);
                return;
              }
              if (!window.__STRUCTS_NOTIFICATIONS__.categories[data.category]) return;

              // Get player context for smart filtering
              var ctx = getPlayerContext();

              // Apply relevance filter — skip events about other players
              if (eventDef.filter) {
                if (!eventDef.filter(data, ctx)) {
                  console.debug('[Structs Notify] Filtered out (not relevant):', data.category, data.subject);
                  return;
                }
              }

              if (!shouldNotify(data.category, eventDef.debounce)) return;

              // For struct events where the type isn't loaded yet, delay briefly
              // to let the webapp's refreshStruct populate gameState first
              var structId = data.detail && data.detail.struct_id;
              var needsDelay = structId && !structTypeName(structId) &&
                (data.category === 'struct_block_build_start' ||
                 data.category === 'struct_block_ore_mine_start' ||
                 data.category === 'struct_block_ore_refine_start' ||
                 data.category === 'struct_status');

              function dispatchNotification() {
                var title = typeof eventDef.title === 'function' ? eventDef.title(data, ctx) : eventDef.title;
                var body = eventDef.format(data, ctx);
                console.info('[Structs Notify] Sending notification:', title, '—', body);
                sendNotification(title, body, data.category, notificationTarget(data));
              }

              if (needsDelay) {
                setTimeout(dispatchNotification, 2000);
              } else {
                dispatchNotification();
              }
              } // end for each message in frame
            } catch (e) {
              // Silent fail — don't break the app for notification parsing errors
              grassStats.parseErr++;
              grassStats.lastErr = String(e && e.message ? e.message : e).slice(0, 120);
            }
          });
        }

        return ws;
      }
    });

    console.info('Structs desktop notifications enabled for:', Object.keys(NOTIFICATION_EVENTS).join(', '));
  })();

  // ── Rust Hasher: Worker Shim ──
  // The highest score the chain takes for `rules` in a block at `height`, or 0n
  // while it takes none: the webapp's TaskState.getScoreLimit over its
  // util/WorkDifficulty.js (structsd TimedTarget). BigInt — the powers
  // overflow f64. scripts/harness-tests/hash-worker.test.mjs holds it to the
  // webapp's own source.
  function scoreLimitAt(rules, height) {
    height = BigInt(height);
    if (rules.score_limit != null) {
      return height >= BigInt(rules.first_legal_height || 0) ? BigInt(rules.score_limit) : 0n;
    }
    var start = BigInt(rules.block_start || 0), range = BigInt(rules.work_range || 0);
    var age = height - start, bits = 256;
    if (start === 0n || age < 2n || range < 2n) return 0n;
    if (age >= range) {
      bits = 4;
    } else {
      var ceiling = age ** 252n, low = 0, high = 252;
      while (low + 1 < high) {
        var middle = (low + high) >> 1;
        if (range ** BigInt(middle) <= ceiling) low = middle; else high = middle;
      }
      bits = 256 - low;
    }
    return bits <= 31 ? (2n ** 64n - 1n) / (1n << BigInt(bits)) : 0n;
  }
  // Would the webapp accept this proof at `height`? (TaskState.checkResultProof
  // minus the sha256 re-check, which Rust's own verifier already did.) Unknown
  // inputs answer true: this only ever DELAYS a proof, never withholds one.
  function proofEligibleAt(snap, height) {
    try {
      var hash = String(snap.result_hash || '');
      if (!/^[a-f0-9]{64}$/.test(hash) || height == null) return true;
      var limit = scoreLimitAt(snap, height);
      return limit > 0n && BigInt('0x' + hash.slice(0, 16)) <= limit;
    } catch (e) { return true; }
  }
  window.__STRUCTS_PROOF_ELIGIBLE__ = proofEligibleAt;

  // Intercepts WebWorker creation for TaskWorker.js and routes hashing
  // to the Rust backend via Tauri commands. Uses a Proxy on the Worker
  // constructor to create real Worker instances (satisfying instanceof
  // and setter checks) while intercepting postMessage/terminate.
  (function setupRustHasher() {
    var OriginalWorker = window.Worker;

    // Convert ms epoch timestamps back to Date objects for JS TaskState compatibility
    function convertSnapshotDates(snapshot) {
      var obj = {};
      for (var key in snapshot) {
        if (snapshot.hasOwnProperty(key)) {
          obj[key] = snapshot[key];
        }
      }
      if (typeof obj.process_start_time === 'number') {
        obj.process_start_time = new Date(obj.process_start_time);
      }
      if (typeof obj.last_status_change_time === 'number') {
        obj.last_status_change_time = new Date(obj.last_status_change_time);
      }
      if (typeof obj.process_end_time === 'number') {
        obj.process_end_time = new Date(obj.process_end_time);
      }
      if (typeof obj.block_checkpoint_time === 'number') {
        obj.block_checkpoint_time = new Date(obj.block_checkpoint_time);
      }
      return obj;
    }

    window.Worker = new Proxy(OriginalWorker, {
      construct: function(target, args) {
        var url = args[0] || '';
        // The v0.22 webapp bundles the worker: `new Worker(new URL(...,
        // import.meta.url))` passes a URL object (and a hashed
        // workers/TaskWorker.<hash>.js path), not the old string path.
        var href = typeof url === 'string' ? url : (url && typeof url.href === 'string' ? url.href : '');

        // Not a TaskWorker — create a real Worker
        if (href.indexOf('TaskWorker') === -1) {
          return new target(url, args[1]);
        }

        console.info('[Structs Hasher] Intercepting TaskWorker → Rust backend');

        // Create a real Worker pointing at a no-op blob so instanceof checks pass
        var blob = new Blob([''], { type: 'application/javascript' });
        var blobUrl = URL.createObjectURL(blob);
        var ws = new target(blobUrl);
        URL.revokeObjectURL(blobUrl);

        var _pid = null;
        var _challenge = null;
        var _unlisteners = [];
        var _terminated = false;

        // The worker protocol (TASK.WORKER_VERSION 'work-v024-1'):
        // {version, revision, kind: 'start'|'update', state} / reply
        // {version, revision, state}. TaskProcess drops a reply whose revision
        // is not its latest, and terminates a worker of another version or one
        // that has not replied within TASK.WORKER_HANDSHAKE_TIMEOUT.
        var RULES = ['work_range', 'score_limit', 'first_legal_height', 'deadline', 'submission_blocker', 'rules_height'];
        var _version = null;
        var _revision = 0;
        // The rules as last posted. A reply is stamped with the latest
        // revision, so it must carry that revision's rules: TaskManager takes
        // the reply's state whole.
        var _rules = {};
        function takeRules(state) {
          RULES.concat('block_start').forEach(function(k) { _rules[k] = state[k] === undefined ? null : state[k]; });
        }
        function reply(snapshot) {
          if (!ws.onmessage) return;
          ws.onmessage({ data: { version: _version, revision: _revision, state: Object.assign({}, snapshot, _rules) } });
        }
        // Dates become ms epoch for Rust.
        function forRust(state) {
          var params = {};
          for (var key in state) {
            if (state.hasOwnProperty(key)) {
              params[key] = state[key] instanceof Date ? state[key].getTime() : state[key];
            }
          }
          return params;
        }

        // Override postMessage to route to Rust
        var origPostMessage = ws.postMessage.bind(ws);
        ws.postMessage = function(data) {
          if (_terminated) return;
          if (!data || typeof data !== 'object' || !data.state || typeof data.revision !== 'number') return;
          if (data.revision <= _revision) return;
          var state = data.state;
          if (data.kind === 'update') {
            // Posted every block. Rust follows the height itself, so only rules
            // read since the last ones are news: a moved shield, a raider come
            // or gone, a later limit.
            if (!_pid || state.challenge !== _challenge) return;
            var news = state.rules_height !== _rules.rules_height;
            _revision = data.revision;
            takeRules(state);
            if (news) {
              window.__TAURI__.core.invoke('update_hash_task', { params: forRust(state) })
                .catch(function(e) { console.error('[Structs Hasher] Failed to update task:', _pid, e); });
            }
            return;
          }
          if (data.kind !== 'start' || _pid) return;
          _version = data.version;
          _revision = data.revision;
          _challenge = state.challenge;
          takeRules(state);
          // Acknowledge at once, as the real worker does: a task waiting for
          // its difficulty to decay may not report progress for minutes, and
          // the handshake timeout would otherwise terminate it.
          var ack = Object.assign({}, state, { status: state.status === 'starting' ? 'waiting' : state.status });
          setTimeout(function() { if (!_terminated) reply(ack); }, 0);
          _pid = state.object_id;
          var pid = _pid;
          var params = forRust(state);

          // Register listeners FIRST, then start the task to avoid race conditions
          Promise.all([
            window.StructsEvents.listen('hash_progress', function(event) {
              if (_terminated) return;
              if (event.payload.object_id !== pid) return;
              if (!ws.onmessage) return;
              var snapshot = convertSnapshotDates(event.payload);
              reply(snapshot);
            }),
            window.StructsEvents.listen('hash_complete', function(event) {
              if (_terminated) return;
              if (event.payload.object_id !== pid) return;
              if (!ws.onmessage) return;
              var snapshot = convertSnapshotDates(event.payload);
              // TaskManager re-checks a finished proof at the height IT has
              // observed and RESTARTS the task when the score is over the limit.
              // Rust finishes against an estimated age that can run a block or
              // two ahead, so a good proof would be thrown away and re-hashed.
              // Limits only rise with age: hold it until it is accepted.
              deliverWhenEligible(snapshot);
              // Notify Rust for auto-chain policies (e.g., auto_refine after mine).
              // Arg names MUST be camelCase — Tauri v2 camelCases command args
              // across the bridge, so snake_case keys fail to deserialize and the
              // command never runs. Never swallow the rejection: a silent catch
              // here is what hid this call being dead.
              window.__TAURI__.core.invoke('notify_hash_complete', {
                structId: event.payload.object_id,
                taskType: event.payload.task_type || ''
              }).catch(function(e) {
                console.error('[Structs Hasher] notify_hash_complete failed:', e);
              });
            })
          ]).then(function(unlistenFns) {
            _unlisteners = _unlisteners.concat(unlistenFns);
            // Now start the Rust hasher
            return window.__TAURI__.core.invoke('start_hash_task', { params: params });
          }).then(function() {
            console.info('[Structs Hasher] Task started:', pid);
          }).catch(function(e) {
            console.error('[Structs Hasher] Failed to start task:', pid, e);
          });
        };

        function deliverWhenEligible(snapshot) {
          var started = Date.now();
          (function check() {
            if (_terminated) return;
            var height = window.gameState && window.gameState.currentBlockHeight;
            if (proofEligibleAt(Object.assign({}, snapshot, _rules), height) || Date.now() - started > 120000) { reply(snapshot); return; }
            setTimeout(check, 1000);
          })();
        }

        // Override terminate to stop the Rust task
        var origTerminate = ws.terminate.bind(ws);
        ws.terminate = function() {
          _terminated = true;
          if (_pid) {
            window.__TAURI__.core.invoke('stop_hash_task', { pid: _pid })
              .catch(function() {});
          }
          _unlisteners.forEach(function(fn) { fn(); });
          _unlisteners = [];
          origTerminate();
        };

        return ws;
      }
    });

    console.info('[Structs Hasher] Worker shim installed — hashing will use Rust backend');
  })();

  // ── GameState Sync to Rust ──
  // Periodically push gameState data to Rust so the MCP server can
  // auto-fill parameters like block_start.
  (function setupGameStateSync() {
    function syncGameState() {
      // gameState is set via `global.gameState` in webpack bundle.
      // In browser context global === window, but webpack may wrap it.
      // Also try self.gameState and check if gameState is a property of any scope.
      var gs = window.gameState || self.gameState || (typeof gameState !== 'undefined' ? gameState : null);
      if (!gs || !window.__TAURI__) return;

      try {
        var kp = gs.keyPlayers && gs.keyPlayers.player;

        // Build structs map
        var structs = {};
        if (kp && kp.structs) {
          for (var sid in kp.structs) {
            if (kp.structs.hasOwnProperty(sid)) {
              var s = kp.structs[sid];
              var typeName = null;
              if (gs.structTypes && s.type) {
                var st = gs.structTypes.getStructTypeById(s.type);
                if (st) typeName = st.type;
              }
              structs[sid] = {
                id: s.id,
                struct_type_id: numOrZero(s.type),
                struct_type_name: typeName,
                owner: s.owner || '',
                status: numOrZero(s.status),
                location_type: s.location_type || null,
                location_id: s.location_id || null,
                operating_ambit: s.operating_ambit || null,
                health: num(s.health)
              };
            }
          }
        }

        // Build struct_types map
        var structTypes = {};
        if (gs.structTypes && gs.structTypes.structTypes) {
          var types = gs.structTypes.structTypes;
          for (var i = 0; i < types.length; i++) {
            var t = types[i];
            structTypes[String(t.id)] = {
              id: numOrZero(t.id),
              name: t.type || '',
              category: t.category || null,
              build_difficulty: numOrZero(t.build_difficulty),
              ore_mining_difficulty: numOrZero(t.ore_mining_difficulty),
              ore_refining_difficulty: numOrZero(t.ore_refining_difficulty),
              passive_draw: num(t.passive_draw),
              max_health: num(t.max_health),
              // Per-action charge costs + combat targeting bitmasks. gameState
              // casing varies by source, so read snake_case or camelCase.
              build_charge: pickNum(t, 'build_charge', 'buildCharge'),
              activate_charge: pickNum(t, 'activate_charge', 'activateCharge'),
              move_charge: pickNum(t, 'move_charge', 'moveCharge'),
              defend_change_charge: pickNum(t, 'defend_change_charge', 'defendChangeCharge'),
              stealth_activate_charge: pickNum(t, 'stealth_activate_charge', 'stealthActivateCharge'),
              ore_mining_charge: pickNum(t, 'ore_mining_charge', 'oreMiningCharge'),
              ore_refining_charge: pickNum(t, 'ore_refining_charge', 'oreRefiningCharge'),
              primary_weapon_charge: pickNum(t, 'primary_weapon_charge', 'primaryWeaponCharge'),
              secondary_weapon_charge: pickNum(t, 'secondary_weapon_charge', 'secondaryWeaponCharge'),
              possible_ambit: pickNum(t, 'possible_ambit', 'possibleAmbit'),
              // v0.21.0: only canDefend types may be registered as defenders
              // (fleet true, planetary false). Absent on older chains.
              can_defend: pickBool(t, 'can_defend', 'canDefend'),
              primary_weapon_ambits: pickNum(t, 'primary_weapon_ambits', 'primaryWeaponAmbits'),
              secondary_weapon_ambits: pickNum(t, 'secondary_weapon_ambits', 'secondaryWeaponAmbits'),
              // Combat math fields (ruleset matrix + damage simulator).
              primary_weapon: pickStr(t, 'primary_weapon', 'primaryWeapon'),
              primary_weapon_control: pickStr(t, 'primary_weapon_control', 'primaryWeaponControl'),
              primary_weapon_shots: pickNum(t, 'primary_weapon_shots', 'primaryWeaponShots'),
              primary_weapon_damage: pickNum(t, 'primary_weapon_damage', 'primaryWeaponDamage'),
              primary_weapon_recoil_damage: pickNum(t, 'primary_weapon_recoil_damage', 'primaryWeaponRecoilDamage'),
              // NOTE: the chain field is shot_success_RATE_numerator (snake from
              // proto primaryWeaponShotSuccessRateNumerator). The earlier snake key
              // omitted "rate" so these synced as null → simulate computed 0 damage.
              primary_weapon_shot_success_numerator: pickNum(t, 'primary_weapon_shot_success_rate_numerator', 'primaryWeaponShotSuccessRateNumerator'),
              primary_weapon_shot_success_denominator: pickNum(t, 'primary_weapon_shot_success_rate_denominator', 'primaryWeaponShotSuccessRateDenominator'),
              // No guaranteed-shots field exists in this proto version; success rate governs all shots.
              primary_weapon_guaranteed_shots: pickNum(t, 'primary_weapon_guaranteed_shots', 'primaryWeaponGuaranteedShots'),
              primary_weapon_blockable: pickBool(t, 'primary_weapon_blockable', 'primaryWeaponBlockable'),
              primary_weapon_counterable: pickBool(t, 'primary_weapon_counterable', 'primaryWeaponCounterable'),
              // Struct-level counter immunity (Mobile Artillery's
              // indirectCombatModule). Overrides the per-weapon flags.
              attack_counterable: pickBool(t, 'attack_counterable', 'attackCounterable'),
              secondary_weapon: pickStr(t, 'secondary_weapon', 'secondaryWeapon'),
              secondary_weapon_control: pickStr(t, 'secondary_weapon_control', 'secondaryWeaponControl'),
              secondary_weapon_shots: pickNum(t, 'secondary_weapon_shots', 'secondaryWeaponShots'),
              secondary_weapon_damage: pickNum(t, 'secondary_weapon_damage', 'secondaryWeaponDamage'),
              secondary_weapon_recoil_damage: pickNum(t, 'secondary_weapon_recoil_damage', 'secondaryWeaponRecoilDamage'),
              secondary_weapon_shot_success_numerator: pickNum(t, 'secondary_weapon_shot_success_rate_numerator', 'secondaryWeaponShotSuccessRateNumerator'),
              secondary_weapon_shot_success_denominator: pickNum(t, 'secondary_weapon_shot_success_rate_denominator', 'secondaryWeaponShotSuccessRateDenominator'),
              secondary_weapon_guaranteed_shots: pickNum(t, 'secondary_weapon_guaranteed_shots', 'secondaryWeaponGuaranteedShots'),
              secondary_weapon_blockable: pickBool(t, 'secondary_weapon_blockable', 'secondaryWeaponBlockable'),
              secondary_weapon_counterable: pickBool(t, 'secondary_weapon_counterable', 'secondaryWeaponCounterable'),
              counter_attack: pickNum(t, 'counter_attack', 'counterAttack'),
              counter_attack_same_ambit: pickNum(t, 'counter_attack_same_ambit', 'counterAttackSameAmbit'),
              attack_reduction: pickNum(t, 'attack_reduction', 'attackReduction'),
              post_destruction_damage: pickNum(t, 'post_destruction_damage', 'postDestructionDamage'),
              has_stealth_system: pickBool(t, 'has_stealth_system', 'hasStealthSystem'),
              // Defensive/evasion model. The chain keys evasion on the INCOMING
              // weapon's control: signalJamming is guided 2/3, unguided 0/0.
              unit_defenses: pickStr(t, 'unit_defenses', 'unitDefenses'),
              guided_defensive_success_rate_numerator: pickNum(t, 'guided_defensive_success_rate_numerator', 'guidedDefensiveSuccessRateNumerator'),
              guided_defensive_success_rate_denominator: pickNum(t, 'guided_defensive_success_rate_denominator', 'guidedDefensiveSuccessRateDenominator'),
              unguided_defensive_success_rate_numerator: pickNum(t, 'unguided_defensive_success_rate_numerator', 'unguidedDefensiveSuccessRateNumerator'),
              unguided_defensive_success_rate_denominator: pickNum(t, 'unguided_defensive_success_rate_denominator', 'unguidedDefensiveSuccessRateDenominator'),
              primary_weapon_armour_piercing: pickBool(t, 'primary_weapon_armour_piercing', 'primaryWeaponArmourPiercing'),
              secondary_weapon_armour_piercing: pickBool(t, 'secondary_weapon_armour_piercing', 'secondaryWeaponArmourPiercing'),
              planetary_defenses: pickStr(t, 'planetary_defenses', 'planetaryDefenses'),
              planetary_shield_contribution: pickNum(t, 'planetary_shield_contribution', 'planetaryShieldContribution'),
              trigger_raid_defeat_by_destruction: pickBool(t, 'trigger_raid_defeat_by_destruction', 'triggerRaidDefeatByDestruction'),
              movable: pickBool(t, 'movable', 'movable'),

              // ── Cheatsheet copy ──────────────────────────────────────────
              // Human-written labels and descriptions for every ability. These
              // exist ONLY on the Guild API's /struct/type record, which needs
              // a logged-in session — the raw LCD entity has none of them. This
              // window is the only place in the app that holds that session, so
              // if they do not cross here they cannot be shown anywhere else.
              // The raid viewer's Cheatsheets are built from exactly these.
              class_name: pickStr(t, 'class', 'class'),
              class_abbreviation: pickStr(t, 'class_abbreviation', 'classAbbreviation'),
              default_cosmetic_model_number: pickStr(t, 'default_cosmetic_model_number', 'defaultCosmeticModelNumber'),
              default_cosmetic_name: pickStr(t, 'default_cosmetic_name', 'defaultCosmeticName'),
              // M9: the build draw in the unit its source gives. The Guild API's snake_case
              // `build_draw` is WATTS (beside its raw `build_draw_p`, mW); the chain's camelCase
              // `buildDraw` is MILLIWATTS. Milliwatts cross as `build_draw_mw`, taken as they
              // are; only the watt figure is multiplied (game_state.rs `into_milliwatts`).
              build_draw: buildDrawMw(t) == null ? num(t.build_draw) : null,
              build_draw_mw: buildDrawMw(t),
              generating_rate: pickNum(t, 'generating_rate', 'generatingRate'),
              primary_weapon_label: pickStr(t, 'primary_weapon_label', 'primaryWeaponLabel'),
              primary_weapon_description: pickStr(t, 'primary_weapon_description', 'primaryWeaponDescription'),
              secondary_weapon_label: pickStr(t, 'secondary_weapon_label', 'secondaryWeaponLabel'),
              secondary_weapon_description: pickStr(t, 'secondary_weapon_description', 'secondaryWeaponDescription'),
              passive_weaponry: pickStr(t, 'passive_weaponry', 'passiveWeaponry'),
              passive_weaponry_label: pickStr(t, 'passive_weaponry_label', 'passiveWeaponryLabel'),
              passive_weaponry_description: pickStr(t, 'passive_weaponry_description', 'passiveWeaponryDescription'),
              unit_defenses_label: pickStr(t, 'unit_defenses_label', 'unitDefensesLabel'),
              unit_defenses_description: pickStr(t, 'unit_defenses_description', 'unitDefensesDescription'),
              ore_reserve_defenses: pickStr(t, 'ore_reserve_defenses', 'oreReserveDefenses'),
              ore_reserve_defenses_label: pickStr(t, 'ore_reserve_defenses_label', 'oreReserveDefensesLabel'),
              ore_reserve_defenses_description: pickStr(t, 'ore_reserve_defenses_description', 'oreReserveDefensesDescription'),
              planetary_defenses_label: pickStr(t, 'planetary_defenses_label', 'planetaryDefensesLabel'),
              planetary_defenses_description: pickStr(t, 'planetary_defenses_description', 'planetaryDefensesDescription'),
              planetary_mining: pickStr(t, 'planetary_mining', 'planetaryMining'),
              planetary_refinery: pickStr(t, 'planetary_refinery', 'planetaryRefinery'),
              power_generation: pickStr(t, 'power_generation', 'powerGeneration'),
              drive_label: pickStr(t, 'drive_label', 'driveLabel'),
              drive_description: pickStr(t, 'drive_description', 'driveDescription')
            };
          }
        }

        // Ensure numeric values are actually numbers (some gameState fields may be strings)
        function num(v) { return v != null ? Number(v) : null; }
        function numOrZero(v) { return v != null ? Number(v) : 0; }
        // Read a field that may be snake_case or camelCase, coerced to number or null.
        function pickNum(obj, snake, camel) {
          var v = obj[snake] != null ? obj[snake] : obj[camel];
          return v != null ? Number(v) : null;
        }
        // M9: a struct type's build draw in milliwatts when its source says it in milliwatts
        // (`build_draw_p`, or camelCase `buildDraw` with no snake_case watt figure); else null.
        // A fractional watt figure is brought to whole milliwatts here: Rust holds the watt field
        // as a whole number, and one it cannot read would drop the whole push.
        function buildDrawMw(t) {
          if (t.build_draw_p != null) return Number(t.build_draw_p);
          if (t.build_draw != null) { var w = Number(t.build_draw); return Number.isInteger(w) ? null : Math.round(w * 1000); }
          return t.buildDraw != null ? Number(t.buildDraw) : null;
        }
        // String variant.
        function pickStr(obj, snake, camel) {
          var v = obj[snake] != null ? obj[snake] : obj[camel];
          return v != null ? String(v) : null;
        }
        // Boolean variant (accepts true/false, "true"/"false", 1/0).
        function pickBool(obj, snake, camel) {
          var v = obj[snake] != null ? obj[snake] : obj[camel];
          if (v == null) return null;
          if (typeof v === 'boolean') return v;
          if (typeof v === 'number') return v !== 0;
          return String(v).toLowerCase() === 'true';
        }

        var syncData = {
          current_block_height: numOrZero(gs.currentBlockHeight),
          player_id: kp ? kp.id : null,
          planet_id: kp && kp.planet ? kp.planet.id : null,
          fleet_id: kp && kp.player ? kp.player.fleet_id : null,
          wallet_address: gs.signingAccount ? gs.signingAccount.address : null,
          player_name: kp && kp.player ? (kp.player.username || kp.player.name) : null,
          guild_id: kp && kp.player ? kp.player.guild_id : null,
          // Whole Alpha. v0.22's `alpha` is a floored display string (null
          // while the funds snapshot is stale); `spendable_alpha_p` is the
          // exact vault balance in ualpha, so prefer it when present.
          alpha: kp && kp.player
            ? (kp.player.spendable_alpha_p != null ? num(kp.player.spendable_alpha_p) / 1e6 : num(kp.player.alpha))
            : null,
          ore: kp && kp.player ? num(kp.player.ore) : null,
          stored_ore: kp && kp.player ? num(kp.player.stored_ore || kp.player.storedOre) : null,
          load: kp && kp.player ? num(kp.player.load) : null,
          structs_load: kp && kp.player ? num(kp.player.structs_load || kp.player.structsLoad) : null,
          capacity: kp && kp.player ? num(kp.player.capacity) : null,
          capacity_secondary: kp && kp.player ? num(kp.player.connection_capacity || kp.player.connectionCapacity || kp.player.capacitySecondary) : null,
          last_action_block_height: kp ? numOrZero(kp.lastActionBlockHeight) : null,
          fleet_status: null, // TODO: expose from KeyPlayer when available
          planet_ore: kp && kp.planet ? num(kp.planet.undiscovered_ore || kp.planet.remainingOre) : null,
          structs: structs,
          struct_types: structTypes
        };

        window.__TAURI__.core.invoke('sync_game_state', { state: syncData })
          .catch(function(e) {
            console.warn('[Structs Sync] Failed:', e);
          });
      } catch (e) {
        // Silent fail — don't break the app for sync errors
      }
    }

    // Dynamic sync interval — Rust controls the interval (combat mode = 3s, normal = 10s).
    //
    // Two sync triggers run in parallel:
    //   1. Rust emits a `structs://sync-tick` event at SYNC_INTERVAL_MS cadence
    //      (see src-tauri/src/main.rs setup hook). This is immune to WKWebView
    //      throttling because the scheduler lives in tokio.
    //   2. JS setTimeout fallback at the same cadence, in case the Tauri
    //      event channel hiccups.
    //
    // Both paths funnel through `triggerSync()` which debounces back-to-back
    // calls to < 1s apart, so the double-fire is harmless.
    var _currentSyncInterval = 10000;
    var _lastSyncAt = 0;
    function triggerSync() {
      var now = Date.now();
      if (now - _lastSyncAt < 1000) return;  // debounce
      _lastSyncAt = now;
      syncGameState();
    }
    // Listen for Rust-driven ticks (the reliable path under backgrounding).
    window.addEventListener('structs:sync-tick', triggerSync);

    function scheduleSyncLoop() {
      setTimeout(function() {
        triggerSync();
        // Check if interval changed (combat mode)
        if (window.__TAURI__) {
          window.__TAURI__.core.invoke('get_sync_interval').then(function(ms) {
            if (ms !== _currentSyncInterval) {
              console.info('[Structs Sync] Interval changed:', _currentSyncInterval, '→', ms, 'ms');
              _currentSyncInterval = ms;
            }
          }).catch(function() {});
        }
        scheduleSyncLoop();
      }, _currentSyncInterval);
    }
    // Initial sync quickly, then dynamic loop
    setTimeout(function() {
      syncGameState();
      _lastSyncAt = Date.now();
      // Rapid syncs for the first 10 seconds to get data to Rust ASAP
      setTimeout(syncGameState, 2000);
      setTimeout(syncGameState, 4000);
      scheduleSyncLoop();
    }, 1000);

    console.info('[Structs Sync] GameState sync to Rust enabled (Rust tick + JS fallback)');
  })();

  // ── Web Locks probe ──
  // The v0.22 webapp's durable signing journal serialises on Web Locks
  // (Safari/WebKit 15.4+, secure contexts only); without them it cannot sign.
  // Recorded once at boot so a "never signs" report is a log lookup.
  (function probeWebLocks() {
    var ok = !!(window.isSecureContext && navigator.locks && typeof navigator.locks.request === 'function');
    var line = ok
      ? 'web locks: available'
      : 'web locks: MISSING (secureContext=' + !!window.isSecureContext + ', navigator.locks=' + !!navigator.locks
        + ', ' + (navigator.userAgent || '') + ') — the v0.22 signing journal cannot run in this webview';
    window.__STRUCTS_WEB_LOCKS__ = ok;
    var tries = 0;
    (function send() {
      if (!window.__TAURI__ || !window.__TAURI__.core) {
        if (++tries < 40) setTimeout(send, 250);
        return;
      }
      window.__TAURI__.core.invoke('conn_log', { msg: line }).catch(function () {});
    })();
  })();

  // ── MCP Transaction Bridge ──
  // Listens for transaction requests from the Rust MCP server and
  // routes them through the webapp's SigningClientManager queue.
  (function setupTransactionBridge() {
    // v0.22's queue refuses a new enqueue while an earlier send is still
    // broadcasting/accepted/unknown ("Resolve the existing submission before
    // adding another intent"). That clears within a block or two, so the
    // bridge waits and re-runs the request; it stays under Rust's 30 s
    // bridge timeout. The pinned webapp never raises it.
    var ENQUEUE_RETRY_MS = 2000, ENQUEUE_MAX_ATTEMPTS = 12;
    function isEnqueueDeferral(e) {
      return /Resolve the existing submission before adding another intent/.test(String((e && e.message) || e));
    }
    window.StructsEvents.listen('mcp_transaction_request', function(event) { handleTx(event.payload, 0); });
    function handleTx(req, attempt) {
      var requestId = req.request_id;
      var action = req.action;
      var args = req.args || {};

      console.info('[Structs TX Bridge] Received:', action, requestId);

      // Get the signing client manager from the webapp
      var scm = window.signingClientManager;
      if (!scm) {
        respondTx(requestId, false, null, 'SigningClientManager not available');
        return;
      }

      try {
        var promise;
        switch (action) {
          // ── Planet ──
          case 'planet_explore':
            promise = scm.queueMsgPlanetExplore(args.player_id || (window.gameState && window.gameState.keyPlayers && window.gameState.keyPlayers.player ? window.gameState.keyPlayers.player.id : ''), typeof args.name === 'string' ? args.name : '');
            break;

          // ── Struct Build ──
          case 'struct_build_initiate':
            promise = scm.queueMsgStructBuildInitiate(
              args.player_id, args.struct_type_id, args.operating_ambit, args.slot || 0, args.charge_cost
            );
            break;
          case 'struct_build_cancel':
            promise = scm.queueMsgStructBuildCancel(args.struct_id);
            break;

          // ── Mining & Refining (Complete = submit proof, no separate initiation tx) ──
          case 'struct_ore_miner_complete':
            promise = scm.queueMsgStructOreMinerComplete(args.struct_id, args.proof, args.nonce);
            break;
          case 'struct_ore_refinery_complete':
            promise = scm.queueMsgStructOreRefineryComplete(args.struct_id, args.proof, args.nonce);
            break;

          // ── Struct Actions ──
          case 'struct_activate':
            promise = scm.queueMsgStructActivate(args.struct_id, args.charge_cost);
            break;
          case 'struct_deactivate':
            promise = scm.queueMsgStructDeactivate(args.struct_id, args.charge_cost);
            break;
          case 'struct_attack':
            // targetStructId must be an array; weaponSystem must be 'primaryWeapon' or 'secondaryWeapon'
            var targets = Array.isArray(args.target_struct_id) ? args.target_struct_id : [args.target_struct_id];
            var weapon = args.weapon_system || 'primaryWeapon';
            if (weapon === 'primary') weapon = 'primaryWeapon';
            if (weapon === 'secondary') weapon = 'secondaryWeapon';
            promise = scm.queueMsgStructAttack(args.operating_struct_id, targets, weapon, args.charge_cost);
            break;
          case 'struct_defense_set':
            promise = scm.queueMsgStructDefenseSet(args.defender_struct_id, args.protected_struct_id, args.charge_cost);
            break;
          case 'struct_defense_clear':
            promise = scm.queueMsgStructDefenseClear(args.defender_struct_id, args.charge_cost);
            break;
          case 'struct_move':
            promise = scm.queueMsgStructMove(args.struct_id, args.location_type || 'planet', args.ambit || 'space', args.slot || 0, args.charge_cost);
            break;

          // ── Fleet ──
          case 'fleet_move':
            promise = scm.queueMsgFleetMove(args.fleet_id, args.destination_id);
            break;

          // Economic actions (Alpha sends, generator fuel, allocations,
          // substations, guild settings) are NOT on this bridge: the v0.22
          // queue refuses every non-intent message once the chain is on the
          // new protocol. Rust signs them natively with the device key
          // (tx_retry::sign_as_primary), which works under either webapp.

          default:
            respondTx(requestId, false, null, 'Unknown action: ' + action);
            return;
        }

        // An async queueMsg* refused at enqueue is an ALREADY-rejected promise;
        // its handler runs before this timer, so the ack waits one tick and
        // only acknowledges an enqueue the queue actually accepted.
        var refused = null;
        promise = Promise.resolve(promise);
        promise.catch(function (e) { if (refused === null && isEnqueueDeferral(e)) refused = e; });
        setTimeout(function () {
          if (refused) {
            if (attempt + 1 < ENQUEUE_MAX_ATTEMPTS) {
              setTimeout(function () { handleTx(req, attempt + 1); }, ENQUEUE_RETRY_MS);
            } else {
              respondTx(requestId, false, null, 'signing queue busy: ' + String((refused && refused.message) || refused));
            }
            return;
          }
          acknowledge();
        }, 0);
        function acknowledge() {
        // Respond to the MCP IMMEDIATELY. The new signing queue resolves the
        // queueMsg* promise only on SETTLEMENT (terminal state) — which for a
        // charge-gated message can be minutes away while it waits for charge.
        // Blocking the bridge on that would trip the MCP's 30s timeout, so we
        // ack "queued" now and deliver the real receipt asynchronously below.
        respondTx(requestId, true, 'queued', null);

        // An MCP action just went out: arm the staleness watchdog so that if no
        // grass frame follows shortly, we force a grass resume-check/reconnect.
        if (window.__STRUCTS_REACTIVITY__) {
          window.__STRUCTS_REACTIVITY__.onTxSubmitted();
        }

        // When the tx settles, push the real result into the event buffer as a
        // `tx_settled` event so the agent reads receipts via structs_events.
        function reportSettled(tx) {
          if (window.__STRUCTS_REACTIVITY__) {
            window.__STRUCTS_REACTIVITY__.onTxSettled();
          }
          var resp = (tx && tx.response) || {};
          window.__TAURI__.core.invoke('push_game_event', { event: {
            category: 'tx_settled',
            subject: action + (args.struct_id ? (' ' + args.struct_id) : (args.operating_struct_id ? (' ' + args.operating_struct_id) : '')),
            detail: {
              action: action,
              status: (tx && tx.status) || 'unknown',
              code: (resp.code !== undefined ? resp.code : null),
              transactionHash: resp.transactionHash || null,
              height: resp.height || null,
              error: (tx && tx.error) || null,
              rawLog: resp.rawLog || null
            },
            timestamp: Date.now()
          }}).catch(function() {});
        }
        promise.then(function(tx) {
          console.info('[Structs TX Bridge] Settled:', action, tx && tx.status);
          reportSettled(tx);
        }).catch(function(err) {
          console.error('[Structs TX Bridge] Settle error:', action, err);
          reportSettled({ status: 'dropped', error: String(err), response: {} });
        });
        }

      } catch (e) {
        // v0.22's synchronous enqueue (build initiate) throws the same deferral.
        if (isEnqueueDeferral(e) && attempt + 1 < ENQUEUE_MAX_ATTEMPTS) {
          setTimeout(function () { handleTx(req, attempt + 1); }, ENQUEUE_RETRY_MS);
          return;
        }
        console.error('[Structs TX Bridge] Error:', e);
        respondTx(requestId, false, null, String(e));
      }
    }

    function respondTx(requestId, success, txHash, error) {
      window.__TAURI__.core.invoke('mcp_transaction_response', {
        response: {
          request_id: requestId,
          success: success,
          tx_hash: txHash || null,
          error: error || null
        }
      }).catch(function(e) {
        console.error('[Structs TX Bridge] Failed to send response:', e);
      });
    }

    console.info('[Structs TX Bridge] Transaction bridge installed');
  })();

  // ── Force-resync bridge ──
  // The MCP's structs_action {action:"resync"} emits 'structs:force-resync'.
  // Soft: re-run the sync + grass-resume path (re-fetches state, re-subscribes).
  // Hard: full page reload — the nuclear option for a badly stale map.
  (function setupForceResync() {
    if (!window.__TAURI__ || !window.__TAURI__.event) return;
    window.StructsEvents.listen('structs:force-resync', function(event) {
      var hard = event && event.payload && event.payload.hard;
      console.info('[Structs] force-resync (' + (hard ? 'hard' : 'soft') + ')');
      if (hard) {
        try { window.location.reload(); } catch (e) {}
        return;
      }
      window.dispatchEvent(new CustomEvent('structs:grass-resume-check'));
      window.dispatchEvent(new CustomEvent('structs:sync-tick'));
    });
  })();

  // ── Task-manager overrides bridge ──
  // The MCP's structs_hash {command:"config", max_concurrent} emits
  // 'structs:task-overrides'; stash it where the patched TaskManager reads it.
  (function setupTaskOverrides() {
    if (!window.__TAURI__ || !window.__TAURI__.event) return;
    window.__STRUCTS_TASK_OVERRIDES__ = window.__STRUCTS_TASK_OVERRIDES__ || {};
    window.StructsEvents.listen('structs:task-overrides', function (event) {
      var p = (event && event.payload) || {};
      Object.keys(p).forEach(function (k) { window.__STRUCTS_TASK_OVERRIDES__[k] = p[k]; });
      console.info('[Structs] task overrides updated:', JSON.stringify(window.__STRUCTS_TASK_OVERRIDES__));
    });

    // Master hashing on/off: pause/resume the webapp TaskManager so it stops (or
    // resumes) spawning workers. These are plain window events the manager already
    // listens for — no webapp patch needed. (The Rust gate stops MCP-started tasks.)
    window.StructsEvents.listen('structs:hash-enabled', function (event) {
      var on = !!(event && event.payload && event.payload.enabled === true);
      window.dispatchEvent(new CustomEvent(on ? 'TASK_CMD_MANAGER_RESUME' : 'TASK_CMD_MANAGER_PAUSE'));
      console.info('[Structs] hashing ' + (on ? 'enabled — TaskManager resume' : 'disabled — TaskManager pause'));
    });
  })();

  // ── Virtual-players bridge ──
  // Rust (structs_players / acting "as" a virtual player) emits
  // 'structs:vplayer-request'; dispatch to the webapp's __STRUCTS_VPLAYERS__
  // façade (which holds the keys) and reply via the vplayer_response command.
  (function setupVPlayerBridge() {
    if (!window.__TAURI__ || !window.__TAURI__.event) return;
    window.StructsEvents.listen('structs:vplayer-request', async function (event) {
      var req = event.payload || {};
      var reqId = req.req_id;
      var op = req.op;
      var args = req.args || {};
      function respond(success, data, error) {
        window.__TAURI__.core.invoke('vplayer_response', {
          response: { req_id: reqId, success: success, data: data || {}, error: error || null }
        }).catch(function (e) { console.warn('[VPlayer] response failed', e); });
      }
      try {
        var vp = window.__STRUCTS_VPLAYERS__;
        if (!vp) { respond(false, {}, 'virtual-players façade unavailable (patch not built / not signed in)'); return; }
        var data;
        switch (op) {
          case 'derive': data = await vp.deriveAccount(args.index); break;
          case 'signup': data = await vp.signup(args.index, args.name, args.guild_id, args.owner); break;
          case 'sign':   data = await vp.signAndBroadcast(args.index, args.type_url, args.payload, args.mode); break;
          // Several msgs in ONE tx ([{type_url, payload}]); a façade without it refuses.
          case 'sign_many':
            if (typeof vp.signAndBroadcastMany !== 'function') { respond(false, {}, 'virtual-players façade cannot sign several messages in one transaction (patch not built)'); return; }
            data = await vp.signAndBroadcastMany(args.index, args.msgs, args.mode);
            break;
          case 'list':   data = vp.list(); break;
          case 'render_map': data = await vp.renderMapPng(args.planet_id, args.player_id); break;
          case 'render_map_frames': data = await vp.renderMapFrames(args.planet_id, args.player_id, args.count, args.interval_ms); break;
          // Comms (Matrix chat) rides this same transport — it is the bridge
          // for "Rust needs something only the key-holder can do" — but
          // dispatches to its OWN façade, which can only sign the guild login
          // message and never an arbitrary payload.
          case 'login_signature': {
            var comms = window.__STRUCTS_COMMS__;
            if (!comms) { respond(false, {}, 'comms façade unavailable (patch not built / not signed in)'); return; }
            data = await comms.loginSignature(args.guild_id, args.timestamp, args.index);
            break;
          }
          // The same façade signs a guild API's `chat/room/ensure` request —
          // the message is built there from (kind, id, timestamp), never
          // accepted from here, so this is no more a signing oracle than login.
          case 'chatroom_signature': {
            var commsRoom = window.__STRUCTS_COMMS__;
            if (!commsRoom || typeof commsRoom.chatroomSignature !== 'function') {
              respond(false, {}, 'comms façade cannot sign a chat-room request (patch not built)');
              return;
            }
            data = await commsRoom.chatroomSignature(args.kind, args.id, args.timestamp, args.index);
            break;
          }
          default: respond(false, {}, 'unknown vplayer op: ' + op); return;
        }
        respond(true, data, null);
      } catch (e) {
        respond(false, {}, String((e && e.message) || e));
      }
    });
    console.info('[Structs] virtual-players bridge enabled');
  })();

  // ── Native signer key handoff ──
  // Rust signs virtual players itself when sign_mode is "native"; it needs the
  // mnemonic once. The webapp already keeps it in localStorage (gameState);
  // Rust verifies it against the signed-in device address before accepting and
  // moves it into the OS keychain. Re-offered whenever the mnemonic changes
  // (sign-out / sign-in). Never logged.
  (function setupNativeSignerHandoff() {
    if (!window.__TAURI__ || !window.__TAURI__.core) return;
    var offered = null, attempted = null, failures = 0;
    function tick() {
      try {
        var gs = window.gameState;
        var m = gs && gs.mnemonic;
        var addr = gs && gs.signingAccount && gs.signingAccount.address;
        if (!m || !addr || m === offered) return;
        if (m !== attempted) { attempted = m; failures = 0; }
        if (failures >= 5) return;
        var handing = m;
        window.__TAURI__.core.invoke('native_signer_import', { mnemonic: handing, address: addr })
          .then(function (r) {
            offered = handing;
            console.info('[Structs] native signer key ' + (r && r.changed ? 'stored' : 'confirmed') + ' for ' + addr
              + (r && r.keychain_error ? ' (memory only: ' + r.keychain_error + ')' : ''));
          })
          .catch(function (e) {
            failures++;
            console.warn('[Structs] native signer key handoff failed (' + failures + '/5):', e);
          });
      } catch (e) { /* not signed in yet */ }
    }
    setInterval(tick, 5000);
    tick();
  })();

  // ── Signing-queue bridge (Team Ops TX page) ──
  // Same round-trip shape as the vplayer bridge: Rust emits structs:txq-request,
  // we dispatch to the injected __STRUCTS_TXQ__ façade (snapshot/mutate over the
  // primary's SigningQueueManager) and reply via txq_response.
  (function setupTxqBridge() {
    if (!window.__TAURI__ || !window.__TAURI__.event) return;
    window.StructsEvents.listen('structs:txq-request', function (event) {
      var req = event.payload || {};
      var reqId = req.req_id;
      var op = req.op;
      var args = req.args || {};
      function respond(success, data, error) {
        window.__TAURI__.core.invoke('txq_response', {
          response: { req_id: reqId, success: success, data: data || {}, error: error || null }
        }).catch(function (e) { console.warn('[TXQ] response failed', e); });
      }
      try {
        var txq = window.__STRUCTS_TXQ__;
        if (!txq) { respond(false, {}, 'tx-queue façade unavailable (not signed in / patch not built)'); return; }
        var data;
        switch (op) {
          case 'snapshot': data = txq.snapshot(); break;
          case 'mutate': data = txq.mutate(args.op, args.id, args.new_index); break;
          default: respond(false, {}, 'unknown txq op: ' + op); return;
        }
        // mutate answers a Promise on the v0.22 webapp (async cancel).
        Promise.resolve(data).then(function (d) { respond(true, d, null); },
          function (e) { respond(false, {}, String((e && e.message) || e)); });
      } catch (e) {
        respond(false, {}, String((e && e.message) || e));
      }
    });
    console.info('[Structs] signing-queue bridge enabled');
  })();

  // ── UI Reactivity Driver ──
  // The webapp's HUD + own-planet map already live-update via grass listeners,
  // but OPEN MENU CONTENT pages are static snapshots (rendered once on navigation).
  // This driver re-renders the open menu when relevant state changes — debounced,
  // and suppressed while the human is mid-interaction so it never yanks the view.
  // It also force-reconnects grass if an MCP action lands but no grass frame
  // follows (a sign the NATS stream went stale). Drives window.__STRUCTS_REACTOR__
  // (exposed by an apply-patches.sh patch on the webapp); no-ops if absent.
  (function setupReactivityDriver() {
    // Grass categories that change visible state worth re-rendering the menu for.
    var RELEVANT = {
      struct_health: 1, struct_status: 1, struct_attack: 1, struct_move: 1,
      struct_defense_add: 1, struct_defense_remove: 1,
      struct_block_build_start: 1, struct_block_ore_mine_start: 1, struct_block_ore_refine_start: 1,
      raid_status: 1, fleet_arrive: 1, fleet_depart: 1,
      shield_change: 1, ore: 1, alpha: 1, structsLoad: 1, capacity: 1,
      player_consensus: 1
    };
    var DEBOUNCE_MS = 750;
    var timer = null;
    var dirty = false;

    // Don't refresh out from under an active interaction.
    function interacting() {
      try {
        var ae = document.activeElement;
        if (ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName)) return true;
        if (ae && ae.isContentEditable) return true;
        // `#sui-offcanvas` — an ID, which is how SUI styles and how the game
        // creates it. This was `.sui-offcanvas`, a class nothing in the game
        // carries, so the guard never saw the real drawer: the hotkey fired
        // while the player was reading it. It matched only our own agent-UI
        // surface, which had borrowed the class decoratively.
        var oc = document.getElementById('sui-offcanvas');
        if (oc && oc.offsetParent !== null) return true;
        var dlg = document.getElementById('menu-page-dialogue');
        if (dlg && !dlg.classList.contains('hidden')) return true;
      } catch (e) {}
      return false;
    }

    function doRefresh() {
      timer = null;
      var reactor = window.__STRUCTS_REACTOR__;
      if (!reactor) { dirty = false; return; }
      if (interacting()) {
        // Defer until the user is done, then try again.
        dirty = true;
        setTimeout(function () { if (dirty) doRefresh(); }, 1500);
        return;
      }
      dirty = false;
      try { reactor.refreshMenu(); } catch (e) {}
    }

    // Throttle: at most one refresh per DEBOUNCE_MS window, even under event bursts.
    function schedule() {
      dirty = true;
      if (timer) return;
      timer = setTimeout(doRefresh, DEBOUNCE_MS);
    }

    // Staleness watchdog: after an MCP action, if grass stays silent, reconnect.
    function armWatchdog() {
      function grassAt() {
        return (window.__STRUCTS_CONN__ && window.__STRUCTS_CONN__.grass
          && window.__STRUCTS_CONN__.grass.lastMessageAt) || 0;
      }
      var before = grassAt();
      setTimeout(function () {
        if (grassAt() <= before) {
          console.info('[Structs Reactivity] MCP action with no grass frame — firing resume-check');
          window.dispatchEvent(new CustomEvent('structs:grass-resume-check'));
        }
      }, 5000);
    }

    window.__STRUCTS_REACTIVITY__ = {
      onGrassFrame: function (category) { if (RELEVANT[category]) schedule(); },
      onTxSettled: function () { schedule(); },
      onTxSubmitted: function () { armWatchdog(); }
    };
    console.info('[Structs Reactivity] driver enabled');
  })();

  // ── Connection Health Monitor ──
  // Detects and remedies genuinely-dropped long-running connections that the
  // Phase-1 throttle fix does NOT cover:
  //   • grass/NATS WebSocket — NATS gives up after its reconnect budget and
  //     GrassManager throws from an unhandled async generator (its `nc` handle
  //     is never exposed, so nothing can re-subscribe).
  //   • CosmJS SigningStargateClient WS (SigningClientManager, ws://…:26657) —
  //     can die silently; queued messages are spliced out and lost on broadcast.
  // Remedy ladder ends in a full webview reload, but ONLY when the window is
  // hidden/minimized or the user is idle, behind a cooldown + reload-loop cap.
  (function setupConnectionMonitor() {
    try {
      var GRASS_DEGRADED_MS = 30000;
      var GRASS_DEAD_MS = 90000;
      var WATCHDOG_MS = 10000;          // JS fallback; Rust tick is primary
      var IDLE_MS = 60000;
      var RELOAD_COOLDOWN_MS = 300000;  // 5 min between auto-reloads
      var MAX_RELOADS_PER_SESSION = 3;
      var SIGNING_STALE_TICKS = 3;      // ticks of stale height before signing is suspect
      var KEEPALIVE_MS = 120000;        // ping /api every 2 min to keep the server session warm

      var conn = window.__STRUCTS_CONN__;

      // Rehydrate reload guard across reloads so a loop can't reset its own cap.
      try {
        conn.reloadCount = parseInt(sessionStorage.getItem('structsReloadCount') || '0', 10) || 0;
        conn.lastReloadAt = parseInt(sessionStorage.getItem('structsLastReloadAt') || '0', 10) || 0;
      } catch (e) {}

      // Track last user input for the idle gate.
      var lastUserInputAt = Date.now();
      function markInput() { lastUserInputAt = Date.now(); }
      window.addEventListener('pointermove', markInput, { passive: true });
      window.addEventListener('pointerdown', markInput, { passive: true });
      window.addEventListener('keydown', markInput, { passive: true });

      // Height-staleness tracking for the signing path.
      var lastHeight = 0;
      var lastHeightAt = Date.now();
      var staleHeightTicks = 0;

      function classifyGrass(now) {
        var g = conn.grass;
        if (!g.lastMessageAt && !g.lastOpenAt) return 'unknown';  // never connected yet
        var silentMs = now - Math.max(g.lastMessageAt, g.lastOpenAt);
        if (g.readyState === 3 /* CLOSED */ && (now - g.lastOpenAt) > 5000) return 'dead';
        if (silentMs > GRASS_DEAD_MS) return 'dead';
        if (silentMs > GRASS_DEGRADED_MS) return 'degraded';
        return 'healthy';
      }

      function readHeight() {
        var gs = window.gameState;
        var h = gs && gs.currentBlockHeight != null ? Number(gs.currentBlockHeight) : 0;
        return isFinite(h) ? h : 0;
      }

      // ── Guild REST session keepalive (prevention) ──
      // The /api/* surface is session-gated. In steady state, game data streams
      // over grass (WS), so when the user is away NO REST traffic touches the
      // session and it times out server-side. The next /api call — e.g. the raid
      // handler fetching the enemy planet/structs — then 401s, the unhandled
      // rejection aborts the raid render, and the enemy never appears.
      // A periodic authenticated ping simulates the activity that normally keeps
      // the session warm, so /api stays authorized through a long idle.
      var lastKeepaliveAt = 0;
      function sessionKeepalive(now) {
        if (now - lastKeepaliveAt < KEEPALIVE_MS) return;
        var kp = window.gameState && window.gameState.keyPlayers && window.gameState.keyPlayers.player;
        var pid = kp && kp.id;
        if (!pid) return;  // not authenticated yet — nothing to keep alive
        lastKeepaliveAt = now;
        // Routes through the Tauri fetch proxy → shared reqwest cookie jar →
        // refreshes the PHP session. Throttle-immune: this runs off the same
        // sync-tick/interval clock the monitor uses, which survives minimize.
        try {
          window.fetch('/api/player/' + pid, { method: 'GET', headers: { 'Content-Type': 'application/json' } })
            .then(function(r) { if (!r.ok) logRust('session keepalive non-OK: ' + r.status); })
            .catch(function() {});
        } catch (e) {}
      }

      function canAutoReload(now) {
        var hidden = document.visibilityState === 'hidden';
        var idle = (now - lastUserInputAt) > IDLE_MS;
        if (!hidden && !idle) return false;  // never reload an active foreground user
        if (now - conn.lastReloadAt < RELOAD_COOLDOWN_MS) return false;
        if (conn.reloadCount >= MAX_RELOADS_PER_SESSION) return false;
        return true;
      }

      function logRust(msg) {
        if (window.__TAURI__) {
          window.__TAURI__.core.invoke('conn_log', { msg: msg }).catch(function() {});
        }
      }

      function doGuardedReload(now, why) {
        conn.lastReloadAt = now;
        conn.reloadCount++;
        try {
          sessionStorage.setItem('structsReloadCount', String(conn.reloadCount));
          sessionStorage.setItem('structsLastReloadAt', String(now));
        } catch (e) {}
        console.warn('[Structs Conn] Auto-reloading webview, reason=' + why);
        logRust('auto-reload: ' + why);
        window.location.reload();
      }

      function tick() {
        try {
          var now = Date.now();

          // Keep the Guild REST session warm so /api stays authorized while idle.
          sessionKeepalive(now);

          // Signing-client presence.
          var sc = window.gameState && window.gameState.signingClient;
          conn.signing.present = !!sc;
          if (sc) conn.signing.lastSeenAt = now;

          // Height-staleness: only meaningful alongside grass silence.
          var h = readHeight();
          if (h > lastHeight) {
            lastHeight = h;
            lastHeightAt = now;
            staleHeightTicks = 0;
          } else {
            staleHeightTicks++;
          }

          var grassState = classifyGrass(now);
          // The webapp's SigningClientManager.connect() calls disconnect() first,
          // which nulls gameState.signingClient for the duration of a legitimate
          // rebuild. Sampling mid-rebuild would look identical to a dead client,
          // so don't call it missing while its own connection check is in flight.
          var scmForCheck = window.signingClientManager;
          var scmRebuilding = !!(scmForCheck && scmForCheck.connectionCheck);
          var signingMissing = (scmForCheck && !sc && !scmRebuilding);

          window.dispatchEvent(new CustomEvent('structs:connection-status', {
            detail: {
              grass: grassState,
              signingPresent: conn.signing.present,
              signingMissing: !!signingMissing,
              silentMs: now - Math.max(conn.grass.lastMessageAt, conn.grass.lastOpenAt),
              staleHeightTicks: staleHeightTicks
            }
          }));

          // ── Remedy ladder ──
          if (grassState === 'degraded') {
            // Soft nudge: reuse the existing resume signal main.rs fires on
            // visibilitychange. Re-stamp open so we wait one more cycle.
            window.dispatchEvent(new CustomEvent('structs:grass-resume-check'));
            conn.grass.lastOpenAt = now;
            return;
          }

          var grassDead = (grassState === 'dead');
          // Signing is only "dead" when its height is also stale (chain quiet
          // alone shouldn't trigger a reload).
          var signingDead = signingMissing && staleHeightTicks >= SIGNING_STALE_TICKS;

          // Guild session is "dead" when the most recent /api result was a 401/403
          // and the keepalive couldn't revive it. Only a re-auth fixes it — the
          // app re-authenticates automatically on load, so a guarded reload (which
          // only fires when hidden/idle) restores the session. Active foreground
          // use keeps the session warm, so this should essentially never fire there.
          var ga = conn.guildAuth;
          var guildAuthDead = ga.failedAt > 0 &&
            ga.failedAt > ga.lastOkAt &&
            (now - ga.failedAt) < 60000;

          if (grassDead || signingDead || guildAuthDead) {
            // (a) future-safe: use an exposed reconnect() if one ever exists.
            var reconnected = false;
            try {
              var gm = window.grassManager;
              if (grassDead && gm && typeof gm.reconnect === 'function') {
                gm.reconnect();
                conn.grass.lastOpenAt = now;
                reconnected = true;
                logRust('grass reconnect() invoked');
              }
            } catch (e) {}

            // (a2) signing: the webapp recovers silently-dead signing sockets
            // natively (SigningClientManager.resumeCheck → liveness probe →
            // rebuild) explicitly WITHOUT a page reload. Give that a turn before
            // we escalate; reloading here would abort the rebuild it starts.
            try {
              var scm = window.signingClientManager;
              if (signingDead && scm && typeof scm.resumeCheck === 'function') {
                scm.resumeCheck(true);
                reconnected = true;
                logRust('signing resumeCheck() invoked');
              }
            } catch (e) {}

            // (b) last resort: guarded reload (re-auths the Guild session on load).
            if (!reconnected && canAutoReload(now)) {
              doGuardedReload(now, grassDead ? 'grass-dead' : (signingDead ? 'signing-dead' : 'guild-auth-dead'));
            }
          }
        } catch (e) {
          // Never let the monitor break the app.
        }
      }

      // Primary clock: the Rust sync-tick (throttle-immune). JS interval is a
      // fallback in case the Tauri event channel hiccups.
      window.addEventListener('structs:sync-tick', tick);
      setInterval(tick, WATCHDOG_MS);

      console.info('[Structs Conn] Connection health monitor enabled');
    } catch (e) {
      console.warn('[Structs Conn] Failed to install:', e);
    }
  })();

  // ── System Tab ──
  // Injects a SYSTEM tab into the game's menu navigation: is the desktop app
  // running, who you are, what it is connected to, agent access, and the ways
  // out to the Console and the menu. (It took the place of the DEBUG tab; the
  // hash engine, energy and policy readouts live in the Console now.)
  // MenuPage is inside the webpack bundle and not on window, so the tab is
  // injected by DOM manipulation after the menu renders. Built with DOM
  // builders and textContent only: the player's name and ids are on-chain
  // text written by whoever owns them.
  (function setupSystemTab() {
    var SYSTEM_NAV_ID = 'nav-item-desktop-system';
    var SYSTEM_ROOT_ID = 'structs-system-root';
    var DASH = '—';
    var systemActive = false;

    function invoke(cmd, args) {
      var T = window.__TAURI__;
      if (!T || !T.core) return Promise.reject(new Error('Desktop app only'));
      try { return Promise.resolve(T.core.invoke(cmd, args || {})); } catch (err) { return Promise.reject(err); }
    }
    function said(err) { return String((err && err.message) || err || 'failed'); }

    /* The live-refresh timer, owned OUTSIDE the render.
     *
     * Timers used to be created inside the render, which the sticky re-assert
     * calls every time the webapp wipes the page. Each was written to clear
     * itself once its element disappeared — but the redraw that created the
     * replacement also put that element straight back, so the old timer never
     * met its exit condition and simply kept running beside the new one. Every
     * re-assert therefore ADDED a poller. Holding the id here means a redraw
     * replaces its timer instead of racing it. */
    var liveTickId = null;
    var LIVE_MS = 5000;                   // the game's own state: free to read
    var STATUS_EVERY = 3;                 // the app's verdict: every third tick
    var liveTicks = 0;
    // What the page shows, kept so a re-attached node still has its figures.
    var seen = { status: null, statusError: null, mcp: null, mcpError: null, version: null };
    // The nodes the ticks write to (the page is built once; ticks set text).
    var slots = null;

    // ── Drawing ──
    function el(tag, cls, text) {
      var n = document.createElement(tag);
      if (cls) n.className = cls;
      if (text != null) n.textContent = String(text);
      return n;
    }
    function label(text, tone) { return el('span', 'sui-text-label' + (tone ? ' sui-text-' + tone : ''), text); }
    function badge(text, mod) { return el('span', 'sui-badge sui-mod-' + (mod || 'default'), text); }
    function spacer() { var s = el('span'); s.style.flex = '1'; s.style.minWidth = '0'; return s; }
    function row() {
      var r = el('div');
      r.setAttribute('style', 'display:flex;align-self:stretch;align-items:center;gap:var(--spacing-md);min-height:var(--spacing-xl);white-space:nowrap');
      for (var i = 0; i < arguments.length; i++) if (arguments[i]) r.appendChild(arguments[i]);
      return r;
    }
    function section(tag) {
      var col = el('div');
      col.setAttribute('style', 'display:flex;flex-direction:column;min-width:0');
      col.appendChild(el('span', 'sui-section-tag', tag));
      var body = col.appendChild(el('div', 'sui-data-card-body'));
      body.setAttribute('style', 'padding:var(--spacing-sm) var(--spacing-md);gap:var(--spacing-xs);display:flex;flex-direction:column');
      for (var i = 1; i < arguments.length; i++) if (arguments[i]) body.appendChild(arguments[i]);
      return col;
    }
    function action(text, id, run) {
      var a = el('a', 'sui-text-label sui-text-accent', text);
      a.href = 'javascript:void(0)';
      a.setAttribute('data-system-act', id);
      a.addEventListener('click', function (e) { e.preventDefault(); run(a); });
      return a;
    }
    function button(text, id, mod, run) {
      var b = el('a', 'sui-screen-btn sui-mod-' + mod, text);
      b.href = 'javascript:void(0)';
      b.setAttribute('data-system-act', id);
      b.addEventListener('click', function (e) { e.preventDefault(); run(b); });
      return b;
    }
    // Only touch the DOM when the value actually moved: an unchanged write
    // still invalidates layout for that node.
    function setText(node, text) {
      if (node && node.textContent !== text) node.textContent = text;
    }
    function setBadge(node, text, mod) {
      if (!node) return;
      setText(node, text);
      var cls = 'sui-badge sui-mod-' + (mod || 'default');
      if (node.className !== cls) node.className = cls;
    }
    /* Say what happened ON the control that did it: there is no line beneath
     * a control to report into, and the message belongs to the thing that was
     * pressed. The control's own words come back after a moment. */
    function flash(node, msg, ms) {
      if (!node) return;
      if (node.dataset.restore == null) node.dataset.restore = node.textContent;
      node.textContent = msg;
      clearTimeout(node.__flashTimer);
      node.__flashTimer = setTimeout(function () {
        node.textContent = node.dataset.restore;
        delete node.dataset.restore;
        node.dataset.busy = '0';
      }, ms || 6000);
    }
    function copy(node, text) {
      var done = function (msg) { flash(node, msg, 1500); };
      try {
        navigator.clipboard.writeText(text).then(function () { done('Copied'); }, function () { done('Could not copy'); });
      } catch (err) { done('Could not copy'); }
    }

    // ── Reading the game and the app ──
    function you() {
      var gs = window.gameState || {};
      var kp = (gs.keyPlayers && gs.keyPlayers.player) || null;
      var p = (kp && kp.player) || null;
      var planet = (kp && kp.planet) || null;
      var guild = gs.keyPlayers && gs.keyPlayers.guild;
      var name = p && (p.username || p.name);
      var id = kp && kp.id;
      var guildId = p && p.guild_id;
      var guildName = (guild && (guild.name || (guild.guild && guild.guild.name))) || (p && p.guild_name) || null;
      var block = Number(gs.currentBlockHeight) || 0;
      return {
        player: id ? (name ? name + ' ' + id : String(id)) : DASH,
        address: gs.signingAccount && gs.signingAccount.address ? String(gs.signingAccount.address) : null,
        guild: guildId ? (guildName ? guildName + ' ' + guildId : String(guildId)) : DASH,
        planet: planet && planet.id ? ((planet.name ? planet.name + ' ' : '') + planet.id) : DASH,
        block: block > 0 ? block.toLocaleString('en-US') : DASH
      };
    }
    function short(address) {
      return !address ? DASH : address.length > 16 ? address.slice(0, 10) + '…' + address.slice(-3) : address;
    }
    function part(key) {
      var parts = (seen.status && seen.status.parts) || [];
      for (var i = 0; i < parts.length; i++) if (parts[i] && parts[i].key === key) return parts[i];
      return null;
    }
    var TONE = { ok: 'default', degraded: 'warning', stopped: 'destructive' };
    // A connection's badge: the app's own word for it. `waiting` are the OK
    // words that still mean "not there yet".
    var CONNECTIONS = [
      { key: 'relay2', name: 'Guild service', ok: 'Connected', waiting: {} },
      { key: 'relay1', name: 'Chain node', ok: 'Connected', waiting: { 'no head read': 1 } },
      { key: 'sensor', name: 'Game stream', ok: 'Live', waiting: { connecting: 1, 'no frame yet': 1 } },
      { key: 'comms', name: 'Messages', ok: 'Connected', waiting: { connecting: 1, reconnecting: 1, 'not connected': 1 }, absent: 'Signed out' }
    ];
    function connection(c) {
      if (!seen.status) return { text: seen.statusError ? 'Unavailable' : 'Reading', mod: seen.statusError ? 'warning' : 'default' };
      var p = part(c.key), words = (p && p.words) || [];
      if (!p) return { text: c.absent || 'Unavailable', mod: c.absent ? 'default' : 'warning' };
      if (p.state !== 'ok') return { text: words.join(' · ') || p.word || p.state, mod: TONE[p.state] || 'warning' };
      var first = String(words[0] || '');
      if (c.waiting[first] === 1) return { text: first, mod: first === 'not connected' ? 'default' : 'warning' };
      return { text: c.ok, mod: 'default' };
    }
    function verdict() {
      var st = seen.status;
      if (!st || !st.verdict) return { text: seen.statusError ? 'Status unavailable' : 'Reading', mod: seen.statusError ? 'warning' : 'default' };
      if (st.verdict === 'ok') return { text: 'All running', mod: 'solid' };
      return { text: (st.word || st.verdict) + (st.words ? ' · ' + st.words : ''), mod: TONE[st.verdict] || 'warning' };
    }
    function agentState() {
      if (!seen.mcp) return { text: seen.mcpError ? 'Unavailable' : 'Reading', tone: seen.mcpError ? 'warning' : '' };
      if (!seen.mcp.enabled) return { text: 'Off', tone: '' };
      var a = part('agent'), words = (a && a.words) || [];
      var when = a && a.at_ms ? ' ' + new Date(a.at_ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
      return { text: 'On' + (words[0] ? ' · ' + words[0] + when : ''), tone: 'primary' };
    }
    function setup() {
      var c = seen.mcp || {};
      return JSON.stringify({
        mcpServers: {
          'structs-game': {
            type: 'http',
            url: 'http://127.0.0.1:' + c.port + '/mcp',
            headers: { Authorization: 'Bearer ' + (c.bearer_token || 'TOKEN_NOT_SET') }
          }
        }
      }, null, 2);
    }
    // Connection details and first instructions, in one paste for ANY
    // MCP-capable agent (tool-agnostic by design).
    function firstPrompt() {
      var c = seen.mcp || {};
      return 'Connect to my Structs game via MCP (streamable HTTP):\n' +
        '  URL: http://127.0.0.1:' + c.port + '/mcp\n' +
        '  Header: Authorization: Bearer ' + (c.bearer_token || 'TOKEN_NOT_SET') + '\n' +
        '\n' +
        'MCP client config (JSON):\n' + setup() + '\n' +
        '\n' +
        'Once connected, open the Command window right away by calling ' +
        '`structs_board {open:true}` so I can watch my fleet, power, and work live. ' +
        'Then run the `getting_started` prompt from the structs-game ' +
        'server and guide me through my first session. If I already have an ' +
        'empire, start with `structs_dashboard` and `structs_system {command:"status"}` instead.';
    }

    // ── Entry points ──
    function openConsole(node, route, fallback) {
      if (node.dataset.busy === '1') return;
      invoke('open_console_window', { route: route }).catch(function (err) {
        // A screen this build's Console does not have yet: its nearest parent.
        if (fallback) return invoke('open_console_window', { route: fallback });
        throw err;
      }).catch(function (err) {
        flash(node, 'Could not open: ' + said(err));
      });
    }
    function openMenu() {
      // ⌘K's own handler answers the same keystroke.
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true, cancelable: true }));
    }
    // Support bundle. Writes a zip to Downloads and reveals it in the file
    // manager. Zipping the telemetry DB takes a moment at fleet scale, so the
    // control says so and ignores a second press rather than looking dead.
    function saveLogs(node) {
      if (node.dataset.busy === '1') return;
      node.dataset.busy = '1';
      if (node.dataset.restore == null) node.dataset.restore = node.textContent;
      node.textContent = 'Packaging…';
      invoke('export_log_bundle').then(function (res) {
        flash(node, 'Saved to Downloads · ' + ((res && res.mb) || 0) + ' MB');
      }, function (err) {
        flash(node, 'Not saved: ' + said(err));
      });
    }

    // ── The page ──
    function fill() {
      if (!slots) return;
      var y = you(), v = verdict(), a = agentState();
      // The head badge is the connections' summary too: "All running" only while every connection below is live;
      // otherwise it names what is not (one: its own word, "1 connecting"; more: how many are not live).
      var states = CONNECTIONS.map(function (c) { return connection(c); });
      var off = states.filter(function (s) { return s.mod !== 'default'; });
      if (v.mod === 'solid' && off.length) v = { text: off.length === 1 ? '1 ' + off[0].text : off.length + ' not live', mod: 'warning' };
      setBadge(slots.verdict, v.text, v.mod);
      setText(slots.version, 'Structs Desktop' + (seen.version ? ' ' + seen.version : ''));
      setText(slots.player, y.player);
      setText(slots.address, short(y.address));
      slots.copyAddress.hidden = !y.address;
      setText(slots.guild, y.guild);
      setText(slots.planet, y.planet);
      setText(slots.block, y.block);
      CONNECTIONS.forEach(function (c, i) { var s = states[i]; setBadge(slots.conn[c.key], s.text, s.mod); });
      setText(slots.agent, a.text);
      var cls = 'sui-text-label' + (a.tone ? ' sui-text-' + a.tone : '');
      if (slots.agent.className !== cls) slots.agent.className = cls;
      var ready = !!(seen.mcp && seen.mcp.enabled);
      slots.copySetup.hidden = !ready;
      slots.copyPrompt.hidden = !ready;
    }
    function readStatus() {
      return invoke('mcp_status').then(function (d) {
        if (d && d.verdict) { seen.status = d; seen.statusError = null; } else { seen.statusError = 'no verdict'; }
      }, function (err) { seen.statusError = said(err); }).then(fill);
    }
    function readOnce() {
      invoke('get_mcp_config').then(function (c) { seen.mcp = c || null; seen.mcpError = c ? null : 'no answer'; }, function (err) { seen.mcpError = said(err); }).then(fill);
      if (!seen.version) {
        var app = window.__TAURI__ && window.__TAURI__.app;
        var asked = null;
        try { asked = app && typeof app.getVersion === 'function' ? Promise.resolve(app.getVersion()) : null; } catch (err) { asked = null; }
        if (asked) asked.then(function (v) { if (v) { seen.version = String(v); fill(); } }, function () {});
      }
    }

    function renderSystemPage() {
      systemActive = true;
      slots = { conn: {} };

      var page = el('div');
      /* `box-sizing:border-box`: this wrapper is `width:100%` AND padded, and
       * a content-box at 100% plus its padding is wider than its parent by
       * exactly the padding. The parent clips, so what showed was every
       * card's right border running off the edge of the panel.
       * `text-align:left`: the game's main.css centres inherited text. */
      page.setAttribute('style', 'padding:var(--spacing-md);display:flex;flex-direction:column;gap:var(--spacing-md);width:100%;box-sizing:border-box;text-align:left');

      slots.verdict = badge('Reading', 'default');
      slots.version = label('Structs Desktop', 'hint');
      page.appendChild(row(slots.verdict, spacer(), slots.version));

      var kvRow = function (k, slot) { return row(label(k, 'hint'), spacer(), slot); };
      slots.player = label(DASH);
      slots.address = label(DASH);
      slots.copyAddress = action('Copy', 'copy-address', function (node) { var a = you().address; if (a) copy(node, a); });
      slots.guild = label(DASH);
      slots.planet = label(DASH);
      slots.block = label(DASH);
      page.appendChild(section('You',
        kvRow('Player', slots.player),
        row(label('Address', 'hint'), spacer(), slots.address, slots.copyAddress),
        kvRow('Guild', slots.guild),
        kvRow('Planet', slots.planet),
        kvRow('Block', slots.block)));

      var conns = CONNECTIONS.map(function (c) {
        slots.conn[c.key] = badge('Reading', 'default');
        slots.conn[c.key].setAttribute('data-system-conn', c.key);
        return row(label(c.name), spacer(), slots.conn[c.key]);
      });
      page.appendChild(section.apply(null, ['Connections'].concat(conns)));

      slots.agent = label('Reading');
      slots.copySetup = action('Copy setup', 'copy-setup', function (node) { copy(node, setup()); });
      slots.copyPrompt = action('Copy first prompt', 'copy-prompt', function (node) { copy(node, firstPrompt()); });
      page.appendChild(section('Agent access',
        kvRow('State', slots.agent),
        row(slots.copySetup, spacer(), slots.copyPrompt)));

      page.appendChild(row(
        action('Save a log bundle', 'logs', saveLogs),
        spacer(),
        // The key is never written out from the game window: the Console's
        // accounts screen holds the backup.
        action('Back up identity', 'identity', function (node) { openConsole(node, 'settings/accounts', 'settings'); })));

      page.appendChild(row(
        button('All settings', 'settings', 'secondary', function (node) { openConsole(node, 'settings'); }),
        spacer(),
        button('Open the menu', 'menu', 'primary', openMenu)));

      // ── The Console door ──
      // Deliberately unlabelled: a door for people who already know it is
      // here, not a feature to advertise.
      //
      // ── A DELIBERATE EXCEPTION TO SUI. Do not "fix" this. ──
      //
      // The glyph is π, and it is a joke the owner of this app wants kept. It
      // has been swapped for `icon-cmd-post` once already, on the grounds that
      // a serif font from outside the design system had no business in the
      // game's UI. That reasoning is correct and it is overruled: this one door
      // is allowed to be funny.
      //
      // The font stack is pinned because π is U+03C0 and neither bundled face
      // has any Greek glyph — verified against the .ttf cmaps, 95 and 96
      // codepoints, none Greek. Without a named stack the character falls
      // through to whatever generic the platform picks, which differs per OS.
      //
      // `scripts/harness-tests/sui.test.mjs` knows about this exception by
      // name, so the font audit stays strict everywhere else.
      var door = el('span', '', 'π');
      door.id = 'system-console-door';
      door.title = 'Console';
      door.setAttribute('style', "font-family: Georgia, 'Times New Roman', 'DejaVu Serif', serif;"
        + ' font-size:15px; line-height:1; cursor:pointer; user-select:none;'
        + ' color:var(--text-hint); opacity:.45;'
        + ' padding:var(--spacing-xs) var(--spacing-sm);'
        + ' transition:opacity .15s ease, color .15s ease;');
      door.addEventListener('mouseenter', function () { door.style.opacity = '1'; door.style.color = 'var(--text-player-primary)'; });
      door.addEventListener('mouseleave', function () { door.style.opacity = '.45'; door.style.color = 'var(--text-hint)'; });
      door.addEventListener('click', function () {
        invoke('open_console_window', { route: 'command' }).catch(function (err) {
          // Say so in place rather than failing silently: there is no other
          // affordance here to retry from.
          door.title = 'Could not open the Console: ' + said(err);
          door.style.color = 'var(--text-enemy-primary)';
        });
      });
      page.appendChild(row(spacer(), door));

      /* Build ONCE, then re-attach the same node.
       *
       * The webapp's grass listeners navigate the menu on their own schedule,
       * and every navigation wipes `#menu-page-body-content`. At a busy
       * player's event volume that is about once a second, and the answer
       * used to be to render the whole page again — which is what the flicker
       * was: not a repaint, a full teardown and rebuild, throwing away the
       * loaded values and every wired handler.
       *
       * Re-appending the SAME detached element puts the page back in one
       * move. Nothing is rebuilt, so nothing flashes half-built; the readings
       * and the scroll position survive, and the handlers stay bound because
       * their elements never went away. */
      var root = document.createElement('div');
      root.id = SYSTEM_ROOT_ID;
      /* `#menu-page-body-content` is a FLEX container, so this node is a flex
       * ITEM and defaults to sizing itself to its content: stretch, and let
       * the content column follow the window. `box-sizing:border-box` so its
       * padding is not paid for twice (the horizontal scrollbar, and the
       * vertical one it then makes room for).
       *
       * This node is the page's SCROLLER (`overflow-y:auto`; the flex parent
       * gives it the panel's full height). macOS scrollbars are overlays that
       * take no layout space, so `width:100%` content runs underneath them.
       * The right padding is the gutter: content stops before the scrollbar. */
      root.style.cssText =
        'flex:1 1 auto; min-width:0; width:100%; box-sizing:border-box;'
        + ' overflow-x:hidden; overflow-y:auto; padding-right:var(--spacing-xl);';
      root.appendChild(page);
      systemRoot = root;
      /* Remember where the reader is. The webapp's navigations DETACH this
       * node (see reassertSystemPage), and a scroll container re-inserted
       * into the document comes back at the top. The position is kept here
       * and put back on every re-attach. */
      systemScrollTop = 0;
      root.addEventListener('scroll', function () { systemScrollTop = root.scrollTop; }, { passive: true });
      var contentEl = document.getElementById('menu-page-body-content');
      if (contentEl) {
        contentEl.textContent = '';
        contentEl.appendChild(root);
      }

      fill();
      readOnce();
      readStatus();

      // Live while the tab is up: the block and the game's own state every
      // tick, the app's verdict every third. `systemActive` gates it, so the
      // polling stops when the reader leaves.
      if (liveTickId) clearInterval(liveTickId);
      liveTicks = 0;
      liveTickId = setInterval(function () {
        if (!systemActive || !systemRoot) {
          clearInterval(liveTickId);
          liveTickId = null;
          return;
        }
        if (document.hidden) return;
        liveTicks++;
        if (liveTicks % STATUS_EVERY === 0) readStatus(); else fill();
      }, LIVE_MS);
    }

    // The verdict as it changes, bound ONCE for the life of the window (the
    // page is rebuilt; this listener is not).
    if (window.StructsEvents && window.__TAURI__ && window.__TAURI__.event) {
      window.StructsEvents.listen('status-changed', function (e) {
        var d = e && e.payload;
        if (d && d.verdict) { seen.status = d; seen.statusError = null; if (systemActive) fill(); }
      });
    }

    /* Leaving System is only deliberate if the HUMAN leaves.
     *
     * Any click on another nav item (or the close button) means they chose to
     * go elsewhere, so stop re-asserting. Delegated on the document because the
     * webapp recreates the nav items whenever it re-renders, so listeners bound
     * to the elements themselves would not survive.
     */
    document.addEventListener('click', function (e) {
      if (!e.target || !e.target.closest) return;
      var item = e.target.closest('.sui-screen-nav-item, #menu-page-nav-close');
      if (item && item.id !== SYSTEM_NAV_ID) {
        systemActive = false;
        // A catch-up scheduled before this click would otherwise fire after
        // the user has deliberately left, dragging them back to System.
        if (reassertTimer) { clearTimeout(reassertTimer); reassertTimer = null; }
      }
    }, true);

    var reasserting = false;
    var lastReassert = 0;
    var reassertTimer = null;
    // Grass events arrive in bursts, and each rebuild costs Tauri invokes. One
    // rebuild per second is far faster than a human notices and keeps a storm
    // of events from turning into a storm of renders.
    var REASSERT_MIN_GAP_MS = 1000;
    // The built page, kept so a wipe costs a re-attach, not a rebuild.
    var systemRoot = null;
    var systemScrollTop = 0;

    /* Put the System page back when something else wipes it.
     *
     * The webapp navigates the menu on its OWN schedule: a dozen grass
     * listeners call `MenuPage.router.goto(...)` when an event arrives — a raid
     * status change, a transfer, an alpha infusion — and every navigation
     * rewrites `#menu-page-body-content`, which is the container this page draws
     * into. The tab therefore vanished seconds after being opened and the
     * user landed back on the default page, over and over, with no visible
     * cause. The more of the galaxy you can see, the more often it happens.
     *
     * We cannot change that behaviour (the webapp is a read-only submodule), so
     * treat an explicit visit as sticky: if the user opened it and has not
     * navigated away themselves, put it back. `reasserting` guards the
     * re-entry that our own write would otherwise cause.
     */
    function reassertSystemPage() {
      if (!systemActive || reasserting) return;
      /* Closing the menu counts as leaving. The webapp only toggles `hidden` on
       * the layout, so our markup survives a close; without this the next
       * open — from the HUD, not from a nav click we could see — would snap the
       * user to System instead of the page they asked for. */
      var layout = document.getElementById('menu-page-layout');
      if (!layout || layout.classList.contains('hidden')) {
        systemActive = false;
        // Drop the kept node: a later visit should read again, not re-attach
        // figures from the last session.
        systemRoot = null;
        slots = null;
        systemScrollTop = 0;
        if (reassertTimer) { clearTimeout(reassertTimer); reassertTimer = null; }
        return;
      }
      var content = document.getElementById('menu-page-body-content');
      if (!content) return;
      if (systemRoot && systemRoot.parentNode === content) return; // still ours
      /* Put the SAME node back, without the throttle.
       *
       * Re-attaching is one DOM move and costs nothing, so there is no reason
       * to coalesce it — and coalescing is what made the page visibly absent:
       * the webapp's own panel sat there for up to a second before ours
       * returned. The throttle below still guards the expensive path, a full
       * rebuild, which only happens when there is no node to put back. */
      if (systemRoot) {
        reasserting = true;
        try {
          content.textContent = '';
          content.appendChild(systemRoot);
          markSystemTabActive();
          // Back where the reader was: once now, and once after layout has
          // settled, since a freshly attached scroller may not accept the
          // offset until it has a height.
          var keep = systemRoot;
          var at = systemScrollTop;
          keep.scrollTop = at;
          requestAnimationFrame(function () { if (keep.parentNode === content) keep.scrollTop = at; });
        } finally {
          reasserting = false;
        }
        return;
      }
      /* THROTTLE WITH A TRAILING EDGE — and the trailing edge is the whole
       * point, not a refinement.
       *
       * This used to `return` when a redraw came too soon after the last one.
       * That drops the redraw instead of deferring it, and the only thing that
       * would ever call this function again is another DOM mutation. So a
       * second wipe arriving inside the gap — which is the NORMAL case, because
       * grass events arrive in bursts — left the user on the page the webapp
       * navigated to, and once the burst went quiet nothing was left to put
       * the page back. Stranded, not flickering: the symptom was "it switched
       * panels and stayed there".
       *
       * Coalescing is still worth doing (a burst must not mean a redraw per
       * event), so a throttled call schedules ONE catch-up at the end of the
       * gap instead of being discarded. */
      var now = Date.now();
      var since = now - lastReassert;
      if (since < REASSERT_MIN_GAP_MS) {
        if (!reassertTimer) {
          reassertTimer = setTimeout(function () {
            reassertTimer = null;
            reassertSystemPage();
          }, REASSERT_MIN_GAP_MS - since);
        }
        return;
      }
      if (reassertTimer) { clearTimeout(reassertTimer); reassertTimer = null; }
      lastReassert = now;
      reasserting = true;
      try {
        renderSystemPage();
        markSystemTabActive();
      } finally {
        reasserting = false;
      }
    }

    // Both nav groups: the Settings cog lives in #menu-page-nav-right-items.
    function clearNavActive() {
      document.querySelectorAll('#menu-page-nav-items .sui-screen-nav-item, #menu-page-nav-right-items .sui-screen-nav-item').forEach(function (i) {
        i.classList.remove('sui-mod-active');
      });
    }

    function markSystemTabActive() {
      var tab = document.getElementById(SYSTEM_NAV_ID);
      if (!tab) return;
      clearNavActive();
      tab.classList.add('sui-mod-active');
    }

    // Watch for the nav to render and inject our tab
    function ensureSystemTab() {
      var navItems = document.getElementById('menu-page-nav-items');
      if (!navItems) return;

      // Check if our tab already exists
      if (document.getElementById(SYSTEM_NAV_ID)) return;

      // Wait for the GAME menu, not just any nav: the signup, orientation and
      // tutorial flows call setNavItems with their own short arrays, and this
      // tab does not belong on those pages.
      //
      // Anchored on the webapp's own ids, NOT on a count. This used to require
      // three items, meaning Fleet + Guild + Account. Webapp 247ac06d moved
      // ACCOUNT out to #menu-page-nav-right-items and added JOURNAL in the same
      // release, so the count stayed at 3 and the tab kept working by luck; had
      // JOURNAL not arrived, this guard would have silently stopped injecting
      // and the tab would simply never have appeared again.
      // scripts/harness-tests/debugtab.test.mjs pins these ids to MenuPage.js.
      if (!navItems.querySelector('#nav-item-fleet, #nav-item-guild')) return;

      var systemTab = document.createElement('a');
      systemTab.id = SYSTEM_NAV_ID;
      systemTab.className = 'sui-screen-nav-item';
      systemTab.href = 'javascript:void(0)';
      systemTab.textContent = 'SYSTEM';
      systemTab.addEventListener('click', function() {
        clearNavActive();
        systemTab.classList.add('sui-mod-active');
        renderSystemPage();
      });

      navItems.appendChild(systemTab);
    }

    /* The Messages icon, beside the Settings cog in the game's own menu. It opens the Messages window on its
     * own (the window the menu bar opens), and carries the unread count while there is one. Same guard as the
     * tab: the game menu only, anchored on the webapp's own Settings item. */
    var MESSAGES_NAV_ID = 'structs-nav-messages';
    var messagesUnread = 0, messagesAsked = 0;
    function paintMessagesDoor(a) {
      var n = messagesUnread, badge = a.querySelector('.sui-badge');
      a.setAttribute('aria-label', n > 0 ? 'Messages, ' + n + ' unread' : 'Messages');
      if (n > 0) {
        if (!badge) { badge = document.createElement('span'); badge.className = 'sui-badge sui-mod-solid'; badge.style.lineHeight = '14px'; badge.style.padding = '0 var(--spacing-sm)'; /* 16px with its border, as tall as the icon */ a.appendChild(badge); }
        badge.textContent = n > 99 ? '99+' : String(n);
      } else if (badge) badge.remove();
    }
    function readMessagesUnread() {
      var T = window.__TAURI__;
      if (!T || !T.core || Date.now() - messagesAsked < 15000) return;
      messagesAsked = Date.now();
      Promise.resolve().then(function () { return T.core.invoke('matrix_unread'); }).then(function (r) {
        var n = Number(r && r.count);
        messagesUnread = isFinite(n) && n > 0 ? Math.floor(n) : 0;
        var a = document.getElementById(MESSAGES_NAV_ID);
        if (a) paintMessagesDoor(a);
      }, function () { /* not signed in to chat: the icon stands without a count */ });
    }
    function ensureMessagesDoor() {
      var right = document.getElementById('menu-page-nav-right-items');
      if (!right) return;
      /* The webapp's Settings item (MenuPage.navItemAccountId, 'nav-item-Account'); matched whatever its case. */
      var cog = null;
      for (var k = 0; k < right.children.length; k++) if (String(right.children[k].id).toLowerCase() === 'nav-item-account') cog = right.children[k];
      var have = document.getElementById(MESSAGES_NAV_ID);
      if (!cog) { if (have) have.remove(); return; }
      if (have) { if (have.nextElementSibling !== cog) right.insertBefore(have, cog); readMessagesUnread(); return; }
      var a = document.createElement('a');
      a.id = MESSAGES_NAV_ID;
      a.className = 'sui-screen-nav-item';
      a.href = 'javascript:void(0)';
      a.title = 'Messages';
      var i = document.createElement('i');
      i.className = 'sui-icon-sm icon-phone';   // the cog and the close button are 16px; anything taller stretches the bar
      i.setAttribute('aria-hidden', 'true');
      a.appendChild(i);
      a.addEventListener('click', function (e) {
        e.preventDefault(); e.stopPropagation();
        var T = window.__TAURI__;
        if (T && T.core) Promise.resolve().then(function () { return T.core.invoke('open_chat_window'); }).catch(function (err) { console.warn('[Structs] Messages window:', err); });
      });
      right.insertBefore(a, cog);
      paintMessagesDoor(a);
      readMessagesUnread();
    }

    /* One pass per frame at most, and never a pass that waits on a frame alone.
     *
     * The observer watches `document.body` with `subtree: true`, so it fires
     * for the animating map, the HUD, the grass feed: everything, many times a
     * frame. A pass is cheap (each step returns at once when its work is
     * already done), but dozens per frame to reach the same answer is waste,
     * so mutations are coalesced into one pass.
     *
     * That pass used to be queued on requestAnimationFrame ALONE, behind a
     * flag that only the frame cleared. A window that is hidden, minimised or
     * fully covered gets no frames, so the flag stayed set, every later
     * mutation returned early, and the game's menu stood without the SYSTEM
     * tab and the Messages icon for as long as the window stayed in the
     * background (v0.3.12, driven by automation). So:
     *
     *  - a pass is queued on a frame AND a short timer; whichever comes first
     *    runs it and cancels the other;
     *  - the queued flag is cleared before the work, and a queue older than
     *    PASS_STALE_MS is taken as lost and queued again, so it cannot strand;
     *  - the pass also runs directly when the menu opens or closes (the webapp
     *    only toggles `hidden` on #menu-page-layout, which a childList
     *    observer never sees), when the page becomes visible, at load, and on
     *    a slow heartbeat while either injected item is missing;
     *  - each step is isolated, so one throwing cannot cost the others.
     *
     * Our own writes do not feed it: the records they leave are dropped at the
     * end of the pass, and a write inside the System page or the Messages icon
     * (a tick, the unread count) is skipped by target. */
    var PASS_FALLBACK_MS = 80;
    var PASS_STALE_MS = 1000;
    var PASS_HEARTBEAT_MS = 2000;
    var passQueued = false;
    var passQueuedAt = 0;
    var passFrame = 0;
    var passTimer = null;
    var watchedLayout = null;
    // Read-only marker for checking a build from the web inspector:
    // window.__structsMenuInject. Nothing reads it; no text reaches the page.
    var passStats = { runs: 0, by: {}, last: '', lastAt: 0, tab: false, door: false, errors: 0 };
    try { window.__structsMenuInject = passStats; } catch (e) { /* a frozen window: the marker is optional */ }

    function step(fn) {
      try { fn(); } catch (err) {
        passStats.errors++;
        console.warn('[Structs System] menu injection step failed:', err);
      }
    }
    function cancelQueued() {
      if (passFrame) { try { cancelAnimationFrame(passFrame); } catch (e) { /* no frames here */ } passFrame = 0; }
      if (passTimer) { clearTimeout(passTimer); passTimer = null; }
      passQueued = false;
    }
    function runPass(by) {
      cancelQueued();
      passStats.runs++;
      passStats.by[by] = (passStats.by[by] || 0) + 1;
      passStats.last = by;
      passStats.lastAt = Date.now();
      step(watchLayout);
      // Tab first: a webapp navigation rebuilds `menu-page-nav-items`
      // wholesale, so the tab has to be back before the reassert can mark
      // it active.
      step(ensureSystemTab);
      step(ensureMessagesDoor);
      step(reassertSystemPage);
      var tab = !!document.getElementById(SYSTEM_NAV_ID), door = !!document.getElementById(MESSAGES_NAV_ID);
      if ((tab && !passStats.tab) || (door && !passStats.door)) console.debug('[Structs System] menu items in place via ' + by + ' (tab ' + tab + ', messages ' + door + ')');
      passStats.tab = tab;
      passStats.door = door;
      // What this pass wrote is not news to it.
      try { observer.takeRecords(); if (layoutObserver) layoutObserver.takeRecords(); } catch (e) { /* not observing yet */ }
    }
    function schedulePass() {
      var now = Date.now();
      if (passQueued && now - passQueuedAt < PASS_STALE_MS) return;
      cancelQueued();
      passQueued = true;
      passQueuedAt = now;
      try { passFrame = requestAnimationFrame(function () { passFrame = 0; runPass('frame'); }) || 0; } catch (e) { passFrame = 0; }
      passTimer = setTimeout(function () { passTimer = null; runPass('timer'); }, PASS_FALLBACK_MS);
    }

    var observer = new MutationObserver(function(muts) {
      var ours = muts.length > 0;
      var door = document.getElementById(MESSAGES_NAV_ID);
      for (var i = 0; i < muts.length && ours; i++) {
        var t = muts[i].target;
        ours = !!(t && ((systemRoot && systemRoot.contains(t)) || (door && door.contains(t))));
      }
      if (ours) return;
      schedulePass();
    });

    /* The menu opening and closing. MenuPage.open()/close() only add and
     * remove `hidden` on #menu-page-layout. The element is part of the page
     * template, but it is looked up again on every pass, so a replaced layout
     * is watched too rather than a detached one. */
    var layoutObserver = null;
    function watchLayout() {
      var layout = document.getElementById('menu-page-layout');
      if (layout === watchedLayout) return;
      if (!layoutObserver) layoutObserver = new MutationObserver(function () { runPass('menu'); });
      layoutObserver.disconnect();
      watchedLayout = layout;
      if (layout) layoutObserver.observe(layout, { attributes: true, attributeFilter: ['class'] });
    }

    function startObserving() {
      if (!document.body) return;
      observer.observe(document.body, { childList: true, subtree: true });
      runPass('load');
    }
    if (document.body) startObserving();
    document.addEventListener('DOMContentLoaded', function () {
      // Observing the same node twice with the same options is one observation.
      startObserving();
    });
    window.addEventListener('load', function () { runPass('load'); });
    window.addEventListener('pageshow', function () { runPass('visible'); });
    window.addEventListener('focus', function () { runPass('visible'); });
    document.addEventListener('visibilitychange', function () { if (!document.hidden) runPass('visible'); });

    /* The net under all of the above: while either item is missing, look
     * again every couple of seconds. A chain of timeouts, not an interval, so
     * a slow pass can never stack; three id lookups when there is nothing to
     * do (signup, tutorial, another player's profile). */
    (function heartbeat() {
      setTimeout(function () {
        if (!document.getElementById(SYSTEM_NAV_ID) || !document.getElementById(MESSAGES_NAV_ID)) runPass('heartbeat');
        heartbeat();
      }, PASS_HEARTBEAT_MS);
    })();

    console.info('[Structs System] System tab injection enabled');
  })();
  // ── end System Tab ──

  // ── Agent-driven UI directives (co-op play) ─────────────────────────────
  // Receives 'mcp_ui_directive' events from the MCP/policy engine and renders
  // them on the human's screen, reusing the SUI house style. Interactive
  // ('prompt') surfaces send the human's choice back via 'mcp_ui_response',
  // mirroring the transaction bridge. UI is display/elicitation only — it never
  // signs; any chosen action flows back through the agent + tx bridge.
  (function setupAgentUiDirectives() {
    if (!window.__TAURI__ || !window.__TAURI__.event) return;

    var TAURI = window.__TAURI__;
    var panels = new Map();      // directive_id -> { root, mode }
    var queue = [];              // pending interactive directives (no focus-hijack)
    var activeId = null;         // currently-open interactive surface

    var esc = STRUCTS_ESC;

    function respond(directiveId, value, cancelled) {
      TAURI.core.invoke('mcp_ui_response', {
        response: { directive_id: directiveId, value: value == null ? null : value, cancelled: !!cancelled }
      }).catch(function (e) { console.warn('[Agent UI] response failed:', e); });
    }

    // One-time CSS: the "⚡ Agent" marker + overlay positioning. Visual styling
    // leans on the global SUI classes; this only adds layout + attribution.
    (function injectCss() {
      if (document.getElementById('agent-ui-style')) return;
      /* The agent's own surfaces, and they render INSIDE the game window —
       * inches from the real UI, which is the worst possible place to invent a
       * palette. This block used to: a sky blue (#9ecbff / rgba(120,180,255))
       * and a periwinkle (#5b8def) that appear nowhere in SUI, plus
       * hand-picked amber, red and green. Every colour is now a token, and the
       * sizes are the 8/12/16 type roles and the 2/4/8/12/16 spacing scale.
       *
       * The only rgba left is the scrim and the shadows — a dim over content
       * and a drop shadow have no token, and the game's own CSS does the same.
       */
      var css =
        '.agent-ui-mark{display:inline-block;font-family:ExtremeHazard,sans-serif;font-size:8px;line-height:16px;text-transform:uppercase;margin-left:var(--spacing-md);padding:1px var(--spacing-sm);background:var(--surface-player-highlight);color:var(--text-player-primary);vertical-align:middle}' +
        '.agent-ui-overlay{position:fixed;inset:0;z-index:99999;display:flex;justify-content:flex-end;background:rgba(0,0,0,.35)}' +
        '.agent-ui-overlay.agent-ui-center{align-items:center;justify-content:center}' +
        '.agent-ui-surface{max-width:420px;width:90%;max-height:90vh;overflow:auto;margin:0;box-shadow:0 0 40px rgba(0,0,0,.5)}' +
        '.agent-ui-row{display:flex;justify-content:space-between;gap:var(--spacing-lg);padding:var(--spacing-sm) 0;border-bottom:1px solid var(--border-subtle)}' +
        '.agent-ui-row .k{color:var(--text-hint)}' +
        '.agent-ui-item{display:block;width:100%;text-align:left;margin:var(--spacing-md) 0}' +
        '.agent-ui-item small{display:block;color:var(--text-hint)}' +
        '.agent-ui-toaststack{position:fixed;right:var(--spacing-xl);bottom:var(--spacing-xl);z-index:100000;display:flex;flex-direction:column;gap:var(--spacing-md);max-width:360px}' +
        '.agent-ui-toast{padding:var(--spacing-lg);background:var(--surface-player-body);color:var(--text-body);border-left:4px solid var(--accent-primary);box-shadow:0 4px 16px rgba(0,0,0,.4);font-size:12px}' +
        '.agent-ui-toast.level-warning{border-left-color:var(--text-warning)}' +
        '.agent-ui-toast.level-error{border-left-color:var(--text-enemy-primary)}' +
        '.agent-ui-badge{margin:var(--spacing-xs);padding:var(--spacing-xs) var(--spacing-md);font-size:12px;background:var(--surface-player-highlight);color:var(--text-player-primary);display:inline-flex;gap:var(--spacing-md);align-items:center}' +
        '.agent-ui-badge.theme-enemy{background:var(--surface-enemy-body);color:var(--text-enemy-primary)}' +
        '.agent-ui-badge.theme-player{background:var(--surface-player-highlight);color:var(--text-player-primary)}';
      var st = document.createElement('style');
      st.id = 'agent-ui-style';
      st.textContent = css;
      document.head.appendChild(st);
    })();

    // ── Toasts (notify) ──
    function toastStack() {
      var s = document.getElementById('agent-ui-toaststack');
      if (!s) { s = document.createElement('div'); s.id = 'agent-ui-toaststack'; document.body.appendChild(s); }
      return s;
    }
    function showToast(c) {
      var el = document.createElement('div');
      el.className = 'agent-ui-toast level-' + (c.level || 'info');
      el.innerHTML = '<strong>' + esc(c.title || 'Agent') + '</strong> <span class="agent-ui-mark">⚡ Agent</span><br>' + esc(c.body || '');
      toastStack().appendChild(el);
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 6000);
    }

    // ── HUD badges (notify; keyed by id, updatable, removable) ──
    function hudContainer() { return document.getElementById('hud-container') || document.body; }
    function showHudBadge(c) {
      if (!c.id) return;
      var domId = 'agent-badge-' + c.id;
      var el = document.getElementById(domId);
      if (!el) {
        el = document.createElement('span');
        el.id = domId;
        hudContainer().appendChild(el);
      }
      el.className = 'agent-ui-badge' + (c.theme ? ' theme-' + c.theme : '');
      el.innerHTML = '<span class="agent-ui-mark">⚡</span>' + esc(c.label || '') + ': ' + esc(c.value || '');
    }
    function removeHudBadge(id) {
      var el = document.getElementById('agent-badge-' + id);
      if (el && el.parentNode) el.parentNode.removeChild(el);
    }

    // ── Interactive / panel surfaces (notify or prompt) ──
    function bodyHtml(c, variant) {
      if (variant === 'raw_html') return c.html || '';
      if (variant === 'info') {
        return (c.rows || []).map(function (r) {
          return '<div class="agent-ui-row"><span class="k">' + esc(r.key) + '</span><span>' + esc(r.value) + '</span></div>';
        }).join('');
      }
      if (variant === 'menu') {
        return (c.items || []).map(function (it, i) {
          return '<button class="sui-panel-btn agent-ui-item" data-idx="' + i + '">' + esc(it.label) +
            (it.hint ? '<small>' + esc(it.hint) + '</small>' : '') + '</button>';
        }).join('');
      }
      // generic panel: render the small element vocabulary
      return (c.body || []).map(function (el) {
        switch (el.type) {
          case 'text': return '<p>' + esc(el.text) + '</p>';
          case 'divider': return '<hr>';
          case 'rows': return (el.rows || []).map(function (r) {
            return '<div class="agent-ui-row"><span class="k">' + esc(r.key) + '</span><span>' + esc(r.value) + '</span></div>';
          }).join('');
          case 'list': return '<ul>' + (el.items || []).map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>';
          case 'button': return '<button class="sui-panel-btn agent-ui-item" data-value="' + esc(el.value) + '">' + esc(el.label) + '</button>';
          default: return '';
        }
      }).join('');
    }

    function closePanel(directiveId, value, cancelled) {
      var p = panels.get(directiveId);
      if (!p) return;
      if (p.root && p.root.parentNode) p.root.parentNode.removeChild(p.root);
      panels.delete(directiveId);
      if (p.mode === 'prompt') respond(directiveId, value, cancelled);
      if (activeId === directiveId) {
        activeId = null;
        if (queue.length) renderDirective(queue.shift()); // serialize prompts — no focus-hijack
      }
    }

    function showSurface(d, variant) {
      var c = d.component || {};
      var isPrompt = d.mode === 'prompt';
      var centered = (variant === 'dialogue');

      // No focus-hijack: queue interactive surfaces while one is open.
      if (isPrompt && activeId && activeId !== d.directive_id) { queue.push(d); return; }

      var overlay = document.createElement('div');
      overlay.className = 'agent-ui-overlay' + (centered ? ' agent-ui-center' : '');
      var title = esc(c.title || (variant === 'dialogue' ? 'Agent' : 'Agent'));
      var inner = variant === 'dialogue'
        ? '<p>' + esc(c.message || '') + '</p>' +
          '<div class="agent-ui-btns">' + (c.buttons || []).map(function (b, i) {
            return '<button class="sui-panel-btn agent-ui-item" data-idx="' + i + '">' + esc(b.label) + '</button>';
          }).join('') + '</div>'
        : bodyHtml(c, variant);

      overlay.innerHTML =
        // No `sui-offcanvas` / `sui-offcanvas-header`: SUI styles the drawer by
        // ID and defines neither as a class, so both were inert — decoration
        // that read as structure. `.sui-panel` + the theme is what actually
        // draws this surface, and `.sui-screen-nav-item` the header.
        '<div class="sui-panel sui-theme-' + esc(c.theme || 'neutral') + ' agent-ui-surface">' +
          '<div class="sui-screen-nav-item">' + title + ' <span class="agent-ui-mark">⚡ Agent</span>' +
            '<a class="sui-screen-nav-close agent-ui-close" href="javascript:void(0)" aria-label="Close"><i class="sui-icon sui-icon-sm icon-close" aria-hidden="true"></i></a></div>' +
          '<div class="sui-offcanvas-body">' + inner + '</div>' +
        '</div>';
      document.body.appendChild(overlay);
      panels.set(d.directive_id, { root: overlay, mode: d.mode });
      if (isPrompt) activeId = d.directive_id;

      // Close affordances
      overlay.querySelector('.agent-ui-close').addEventListener('click', function () {
        closePanel(d.directive_id, null, true);
      });
      overlay.addEventListener('click', function (ev) {
        if (ev.target === overlay) closePanel(d.directive_id, null, true);
      });

      // Wire interactive elements → resolve with their value
      if (variant === 'menu') {
        overlay.querySelectorAll('.agent-ui-item').forEach(function (btn) {
          btn.addEventListener('click', function () {
            var it = (c.items || [])[parseInt(btn.getAttribute('data-idx'), 10)];
            closePanel(d.directive_id, it ? it.value : null, false);
          });
        });
      } else if (variant === 'dialogue') {
        overlay.querySelectorAll('.agent-ui-item').forEach(function (btn) {
          btn.addEventListener('click', function () {
            var b = (c.buttons || [])[parseInt(btn.getAttribute('data-idx'), 10)];
            closePanel(d.directive_id, b ? b.value : null, false);
          });
        });
      } else {
        overlay.querySelectorAll('.agent-ui-item[data-value]').forEach(function (btn) {
          btn.addEventListener('click', function () {
            closePanel(d.directive_id, btn.getAttribute('data-value'), false);
          });
        });
      }
    }

    // ── Façade-backed kinds (need webapp module-scoped singletons) ──
    function facade() { return window.__STRUCTS_AGENT_UI__ || null; }
    function facadeKind(d, fnName, arg) {
      var f = facade();
      if (f && typeof f[fnName] === 'function') {
        try { f[fnName](arg); }
        catch (e) { console.warn('[Agent UI] facade.' + fnName + ' failed:', e); }
        if (d.mode === 'prompt') respond(d.directive_id, { ok: true }, false);
      } else {
        console.warn('[Agent UI] ' + d.component.kind + ' requires the webapp façade (window.__STRUCTS_AGENT_UI__).');
        if (d.mode === 'prompt') respond(d.directive_id, null, true);
      }
    }

    function renderDirective(d) {
      var c = (d && d.component) || {};
      // MAIN window only drives façade ACTIONS (open a menu, show a map preview)
      // that deliberately touch the game UI. All informational/agent UI —
      // toasts, dialogues, hud badges, panels — renders in the Team Ops board
      // window (frontend/board.html #agent-ui), never as an overlay on the game
      // view. This guard is defense-in-depth: the Rust bridge already targets
      // the board via emit_to, but should a broadcast ever leak here, the main
      // window silently ignores it instead of drawing over the game.
      if (c.kind !== 'open_menu' && c.kind !== 'map_preview') return;
      switch (c.kind) {
        case 'open_menu': return facadeKind(d, 'openMenu', c);
        case 'map_preview': return facadeKind(d, 'showPreview', c);
      }
    }

    window.StructsEvents.listen('mcp_ui_directive', function (event) {
      var d = event.payload;
      try { renderDirective(d); }
      catch (e) {
        console.error('[Agent UI] render error:', e);
        if (d && d.mode === 'prompt') respond(d.directive_id, null, true);
      }
    });

    console.info('[Agent UI] directive renderer enabled');
  })();

  // ── Update awareness ──
  // On startup, ask Rust whether a newer GitHub release exists (works on every
  // platform, no signed artifact required). If so, show a dismissible banner +
  // a one-time desktop notification. The "Update now" button does an in-app
  // download with progress, then prompts "Restart to update" so a live session
  // is never interrupted under the user. Where the self-updater can't install
  // (Linux .deb), or if no signed artifact is reachable yet, it falls back to
  // opening the releases page in the browser.
  (function () {
    var DISMISS_KEY = 'structs:update-dismissed-version';
    var TAURI = window.__TAURI__;
    if (!TAURI) return;

    function alreadyDismissed(version) {
      try { return window.localStorage.getItem(DISMISS_KEY) === version; }
      catch (e) { return false; }
    }
    function rememberDismissed(version) {
      try { window.localStorage.setItem(DISMISS_KEY, version); } catch (e) {}
    }

    function showBanner(info) {
      if (document.getElementById('structs-update-banner')) return;

      var bar = document.createElement('div');
      bar.id = 'structs-update-banner';
      bar.style.cssText = [
        'position:fixed', 'top:0', 'left:0', 'right:0', 'z-index:2147483647',
        'display:flex', 'align-items:center', 'gap:12px',
        'padding:var(--spacing-md) var(--spacing-xl)', 'box-sizing:border-box',
        // Tokens, not the same colours spelled as hex: #133546 IS
        // --surface-player-body and #43CDB6 IS --accent-primary, so these were
        // the palette already — just pinned, so they would not follow it.
        'background:var(--surface-player-body)', 'color:var(--text-body)',
        // DirectiveZero at a type role. This was a system font stack in a
        // `font:` shorthand — the OS's UI font, over a pixel-art game, on the
        // one bar that appears before anything else on startup.
        'font-family:DirectiveZero,sans-serif', 'font-size:12px', 'line-height:16px',
        'box-shadow:0 2px 8px rgba(0,0,0,0.35)'
      ].join(';');

      var msg = document.createElement('span');
      msg.style.flex = '1';
      msg.textContent = info.publishing
        // The tag exists but this platform's installer is still uploading —
        // offering "Update now" here answers "no update available".
        ? 'Structs ' + info.latest_version + ' is publishing — its ' + (info.target || 'installer')
          + ' build is not up yet. You’re on ' + info.current_version + '.'
        : 'A new version of Structs (' + info.latest_version +
          ') is available. You’re on ' + info.current_version + '.';

      var dl = document.createElement('button');
      dl.textContent = info.publishing ? 'Check again' : 'Update now';
      dl.style.cssText = [
        'cursor:pointer', 'border:none',
        'padding:var(--spacing-md) var(--spacing-lg)',
        'background:var(--accent-primary)', 'color:var(--surface-player-body)'
      ].join(';');

      function openReleasePage() {
        TAURI.core.invoke('open_url', { url: info.url })
          .catch(function (e) { console.warn('[Structs Update] open_url failed:', e); });
      }

      function startInAppUpdate() {
        dl.disabled = true;
        dl.style.cursor = 'default';
        dl.textContent = 'Downloading… 0%';

        var unlistenProgress = window.StructsEvents.listen('structs://update-progress', function (e) {
          var pct = Math.max(0, Math.min(100, Math.round(e.payload || 0)));
          dl.textContent = 'Downloading… ' + pct + '%';
        });

        function cleanup() {
          unlistenProgress.then(function (un) { un(); }).catch(function () {});
        }

        TAURI.core.invoke('download_and_install_update').then(function () {
          cleanup();
          // Staged successfully — let the user choose when to relaunch.
          dl.disabled = false;
          dl.style.cursor = 'pointer';
          dl.textContent = 'Restart to update';
          dl.onclick = function () {
            TAURI.core.invoke('relaunch_app').catch(function (err) {
              console.warn('[Structs Update] relaunch failed:', err);
            });
          };
        }).catch(function (err) {
          cleanup();
          // No signed artifact yet, signature mismatch, unbundled/dev run, or a
          // download failure. Surface the reason instead of silently bouncing to
          // the browser, and offer a manual download as the next step.
          console.error('[Structs Update] in-app update failed:', err);
          msg.textContent = 'Auto-update failed: ' + (err && err.message ? err.message : err);
          dl.disabled = false;
          dl.style.cursor = 'pointer';
          dl.textContent = 'Download from page';
          dl.onclick = openReleasePage;
        });
      }

      dl.addEventListener('click', function handler() {
        // Still publishing: ask again, and only then offer the install. The
        // listener stays bound so "Check again" can be pressed until it is.
        if (info.publishing) {
          dl.disabled = true;
          TAURI.core.invoke('check_for_update').then(function (again) {
            dl.disabled = false;
            if (again && again.available) { bar.remove(); showBanner(again); return; }
            msg.textContent = 'Structs ' + (again && again.latest_version || info.latest_version)
              + ' is still publishing — checked ' + new Date().toLocaleTimeString() + '. You’re on ' + info.current_version + '.';
          }).catch(function () { dl.disabled = false; });
          return;
        }
        // Only the first click drives a flow; subsequent behavior is rebound
        // via dl.onclick above (Restart / open page).
        dl.removeEventListener('click', handler);
        TAURI.core.invoke('updater_supported').then(function (supported) {
          if (supported) startInAppUpdate();
          else openReleasePage(); // Linux .deb etc.
        }).catch(function () { openReleasePage(); });
      });

      var close = document.createElement('button');
      close.innerHTML = '<i class="sui-icon sui-icon-sm icon-close" aria-hidden="true"></i>';
      close.setAttribute('aria-label', 'Dismiss');
      close.style.cssText = [
        'cursor:pointer', 'border:none', 'background:transparent',
        'color:var(--text-body)', 'font-size:16px', 'line-height:16px',
        'padding:var(--spacing-sm) var(--spacing-md)'
      ].join(';');
      close.addEventListener('click', function () {
        rememberDismissed(info.latest_version);
        bar.remove();
      });

      bar.appendChild(msg);
      bar.appendChild(dl);
      bar.appendChild(close);
      (document.body || document.documentElement).appendChild(bar);
    }

    function runCheck() {
      TAURI.core.invoke('check_for_update').then(function (info) {
        if (!info || (!info.available && !info.publishing)) return;
        if (alreadyDismissed(info.latest_version)) return;
        showBanner(info);
        // A release mid-publish comes back on its own: ask again in five
        // minutes, and swap the banner for the real offer when it lands.
        if (info.publishing) {
          setTimeout(function () {
            var old = document.getElementById('structs-update-banner');
            TAURI.core.invoke('check_for_update').then(function (again) {
              if (again && again.available && old) { old.remove(); showBanner(again); }
            }).catch(function () {});
          }, 5 * 60 * 1000);
          return;
        }
        // One desktop notification per launch, reusing the existing command.
        TAURI.core.invoke('send_notification', {
          title: 'Structs update available',
          body: 'Version ' + info.latest_version + ' is ready to download.',
          channel: 'update'
        }).catch(function () {});
      }).catch(function (e) {
        console.warn('[Structs Update] check failed:', e);
      });
    }

    // Defer slightly so the UI and Tauri IPC are settled before we nag.
    if (document.readyState === 'complete' || document.readyState === 'interactive') {
      setTimeout(runCheck, 3000);
    } else {
      document.addEventListener('DOMContentLoaded', function () { setTimeout(runCheck, 3000); });
    }
    // The game stays open for days: a release cut meanwhile must still show.
    setInterval(function () {
      if (!document.getElementById('structs-update-banner')) runCheck();
    }, 60 * 60 * 1000);
  })();

  /* ── [structs-universe] sound hooks ───────────────────────────────────────
   *
   * Where the game's moments become sound CUES. Nothing here plays anything:
   * every hook asks the engine (frontend/sound.js) to cue a candidate list
   * built by the catalogue (frontend/sound-catalogue.js), and the engine plays
   * whichever mount a designer has pointed at a file — or records a miss for
   * the designer's tape.
   *
   * Zero-patch on purpose. The game dispatches its animation queue as window
   * events (ANIMATION / ANIMATION_END / ANIMATION_QUEUE_EMPTY), its selection
   * and charge as window events, and exposes gameState / menuPage on window;
   * the only things WRAPPED are three methods of the action-bar lock (arm /
   * confirm / cancel are not events) and the menu router (screen changes).
   * Every wrap carries a `__structsPatched` sentinel and calls through.
   *
   * The evade CAUSE (kinetic shield vs armour vs jamming) is not on the
   * animation event; it is per shot on the grass `struct_attack` frame, which
   * our socket tap sees BEFORE the game's listener enqueues the animations.
   * So the tap feeds a per-target FIFO of causes that the EVADE animation
   * pops. The FIFO is flushed when the queue empties, so a stale cause can
   * never dress the next fight's evade.
   *
   * This block invokes nothing itself — the engine does — and it must not
   * inherit the notifications' `enabled` gate or their 2 s struct delay: a
   * sound that lands two seconds after its animation is worse than silence.
   */
  (function setupStructsSound() {
    'use strict';
    var Cat = null;
    function cat() { return Cat || (Cat = window.StructsSoundCatalogue || null); }
    function S() { return window.StructsSound || null; }
    function cue(candidates, ctx) {
      var s = S();
      if (!s || !candidates || !candidates.length) return null;
      try { return s.cue(candidates, ctx || {}); } catch (e) { return null; }
    }
    function loop(candidates, key) {
      var s = S();
      if (!s || !candidates || !candidates.length) return null;
      try { return s.loop(candidates, key); } catch (e) { return null; }
    }
    function stop(h) { var s = S(); if (!s || !h) return; try { s.stop(h); } catch (e) { /* already gone */ } }
    function musicSet(id, o) { var s = S(); if (!s) return; try { s.music(id, o); } catch (e) { /* engine absent */ } }

    var lastAt = {};
    function recently(key, ms) {
      var t = Date.now();
      if (lastAt[key] && t - lastAt[key] < ms) return true;
      lastAt[key] = t;
      return false;
    }
    function poll(ready, then, ms) {
      (function again() {
        var v;
        try { v = ready(); } catch (e) { v = null; }
        if (v) { then(v); return; }
        setTimeout(again, ms || 250);
      })();
    }

    // ── Game lookups ──
    function me() {
      try {
        var kp = window.gameState && window.gameState.keyPlayers;
        var p = kp && kp.player;
        if (!p || !p.id) return null;
        return { playerId: p.id, planetId: p.planet && p.planet.id, fleetId: p.fleet && p.fleet.id };
      } catch (e) { return null; }
    }
    function findStruct(id) {
      try {
        var kp = window.gameState && window.gameState.keyPlayers;
        if (!kp || !id) return null;
        var keys = Object.keys(kp);
        for (var i = 0; i < keys.length; i++) {
          var p = kp[keys[i]];
          if (p && p.structs && p.structs[id]) return p.structs[id];
        }
      } catch (e) { /* no game state yet */ }
      return null;
    }
    function typeOf(s) {
      try { return s && window.gameState.structTypes.getStructTypeById(s.type) || null; } catch (e) { return null; }
    }
    function slugOf(s) {
      var t = typeOf(s), C = cat();
      return t && C && t.type ? C.slug(t.type) : null;
    }
    function ambitOf(s) { return s && s.operating_ambit ? String(s.operating_ambit).toLowerCase() : null; }
    function passiveOf(t) { return t && t.passive_weaponry || null; }
    function isOnline(s) { try { return !!(s && s.isOnline()); } catch (e) { return false; } }

    // ── Combat context from the grass frame (tap → FIFO → animation) ──
    var evadeFifo = {};      // targetStructId → [evadedCause, …]
    var lastCause = {};      // targetStructId → the cause the EVADE animation used
    var counterSet = {};     // structId → ts of a counter-fire
    var COUNTER_TTL_MS = 10000;
    function noteAttack(detail) {
      var shots = detail && detail.eventAttackShotDetail;
      if (!shots || !shots.length) return;
      var t = Date.now();
      for (var i = 0; i < shots.length; i++) {
        var shot = shots[i] || {};
        if (shot.evaded && shot.targetStructId) {
          (evadeFifo[shot.targetStructId] = evadeFifo[shot.targetStructId] || []).push(shot.evadedCause || '');
        }
        if (shot.targetCountered && shot.targetStructId) counterSet[shot.targetStructId] = t;
        var counters = shot.eventAttackDefenderCounterDetail || [];
        for (var k = 0; k < counters.length; k++) {
          if (counters[k] && counters[k].counterByStructId) counterSet[counters[k].counterByStructId] = t;
        }
      }
      if (detail.planetaryDefenseCannonDamageToAttacker) {
        var pdc = planetaryStructOfType('planetary_defense_cannon');
        if (pdc) counterSet[pdc.id] = t;
      }
    }
    function planetaryStructOfType(slug) {
      try {
        var kp = window.gameState && window.gameState.keyPlayers;
        var keys = Object.keys(kp || {});
        for (var i = 0; i < keys.length; i++) {
          var structs = kp[keys[i]] && kp[keys[i]].structs;
          var ids = Object.keys(structs || {});
          for (var j = 0; j < ids.length; j++) {
            var s = structs[ids[j]];
            if (s && slugOf(s) === slug && !(s.isDestroyed && s.isDestroyed())) return s;
          }
        }
      } catch (e) { /* no game state */ }
      return null;
    }
    function isCounter(id) {
      var t = counterSet[id];
      if (!t) return false;
      if (Date.now() - t > COUNTER_TTL_MS) { delete counterSet[id]; return false; }
      return true;
    }
    function flushCombat() { evadeFifo = {}; lastCause = {}; counterSet = {}; }

    // ── Animation queue ──
    window.addEventListener('ANIMATION', function (e) {
      var C = cat();
      if (!C || !e) return;
      var names = e.animationNames || [];
      var s = findStruct(e.structId);
      var t = typeOf(s);
      var ctx = { typeSlug: slugOf(s), targetAmbit: ambitOf(s), passiveWeaponry: passiveOf(t), counter: isCounter(e.structId) };
      if (e.options && e.options.healthAfter != null) ctx.healthAfter = e.options.healthAfter;
      if (names.indexOf('EVADE') >= 0) {
        var q = evadeFifo[e.structId];
        ctx.evadedCause = q && q.length ? q.shift() : null;
        lastCause[e.structId] = ctx.evadedCause;
      }
      var cues = C.animationCues(names, ctx);
      for (var i = 0; i < cues.length; i++) cue(cues[i].candidates, cues[i].ctx);
    });
    window.addEventListener('ANIMATION_END', function (e) {
      var C = cat();
      if (!C || !e) return;
      var cues = C.animationEndCues(e.animationName, { evadedCause: lastCause[e.structId] });
      for (var i = 0; i < cues.length; i++) cue(cues[i].candidates, cues[i].ctx);
    });
    window.addEventListener('ANIMATION_QUEUE_EMPTY', flushCombat);

    // ── Grass (fed by the socket tap in setupStructsNotifications) ──
    var raidSeen = {};        // planet_id → last status cued
    var breach = false;       // our shield is down and a raid is on
    var focus = { id: null, slug: null, handle: null };
    function ourRaid(d, ctx) {
      if (!d || !ctx) return null;
      if (d.planet_id && d.planet_id === ctx.planetId) return 'defending';
      if (d.fleet_id && d.fleet_id === ctx.fleetId) return 'attacking';
      return null;
    }
    var TERMINAL = { attackerDefeated: 1, attackerRetreated: 1, raidSuccessful: 1, demilitarized: 1 };
    function onRaidStatus(d) {
      var ctx = me();
      var side = ourRaid(d, ctx);
      if (!side) return;
      var key = (d.planet_id || '') + ':' + (d.fleet_id || '');
      if (raidSeen[key] === d.status) return;
      raidSeen[key] = d.status;
      var st = d.status;
      if (side === 'defending') {
        if (st === 'initiated' || st === 'ongoing') {
          if (!recently('db:raid-base', 2000)) cue(['raid.base_raided.alert'], { raid: st });
          musicSet('raid.base_raided.music', { layer: 'override' });
        } else if (st === 'shieldsVulnerable') {
          breach = true;
          if (!recently('db:raid-breach', 2000)) cue(['raid.shield_breach.alert'], { raid: st });
          musicSet('raid.shield_breach.music', { layer: 'override' });
        } else if (st === 'attackerDefeated' || st === 'attackerRetreated') {
          cue(['banner.victory'], { raid: st });
        } else if (st === 'raidSuccessful') {
          cue(['banner.defeat'], { raid: st });
        }
      } else {
        if (st === 'initiated' || st === 'ongoing') {
          if (!recently('db:raid-initiated', 2000)) cue(['raid.initiated.alert'], { raid: st });
          musicSet('raid.initiated.music', { layer: 'override' });
        } else if (st === 'raidSuccessful') {
          cue(['banner.victory'], { raid: st });
        } else if (st === 'attackerDefeated' || st === 'attackerRetreated') {
          cue(['banner.defeat'], { raid: st });
        }
      }
      if (TERMINAL[st]) {
        musicSet(null, { layer: 'override' });
        if (breach && side === 'defending') { breach = false; cue(['raid.shield_restored.alert'], { raid: st }); }
        delete raidSeen[key];
      }
    }
    function onShieldChange(data, ctx) {
      if (!breach || !ctx) return;
      var subj = String(data.subject || '');
      if (subj.indexOf('structs.planet.' + ctx.planetId + '.') !== 0) return;
      var d = data.detail || {};
      var shield = Number(d.planetary_shield != null ? d.planetary_shield : (d.planetaryShield != null ? d.planetaryShield : data.value));
      if (isFinite(shield) && shield > 0) {
        breach = false;
        cue(['raid.shield_restored.alert'], { shield: shield });
      }
    }
    function ledger(data) {
      var d = data.detail || {};
      var action = d.action || data.action, direction = d.direction || data.direction, denom = d.denom || data.denom, pid = d.player_id || data.player_id;
      return { action: action, direction: direction, denom: denom, playerId: pid };
    }
    function onGrassFrame(data) {
      if (!data || !data.category) return;
      var ctx = me();
      var d = data.detail || {};
      switch (data.category) {
        case 'struct_attack': noteAttack(d); break;
        case 'raid_status': onRaidStatus(d); break;
        case 'shield_change': onShieldChange(data, ctx); break;
        case 'fleet_arrive':
          if (ctx && d.fleet_id === ctx.fleetId) cue(['move.arrive'], { fleet: d.fleet_id });
          break;
        case 'fleet_depart':
          if (ctx && d.fleet_id === ctx.fleetId) cue(['move.depart'], { fleet: d.fleet_id });
          break;
        case 'mined': {
          var m = ledger(data);
          if (ctx && m.playerId === ctx.playerId && m.direction === 'credit' && (!m.denom || m.denom === 'ore') && !recently('db:alert-ore', 3000)) {
            cue(cat().resultChain('ore_extractor', focus.slug === 'ore_extractor'), { amount: d.amount });
          }
          break;
        }
        case 'refined': {
          var r = ledger(data);
          if (ctx && r.playerId === ctx.playerId && r.direction === 'credit' && r.denom === 'ualpha' && !recently('db:alert-refined', 3000)) {
            cue(cat().resultChain('ore_refinery', focus.slug === 'ore_refinery'), { amount: d.amount });
          }
          break;
        }
        case 'received': {
          var subj = String(data.subject || '');
          var mine = ctx && (subj.indexOf('.' + ctx.playerId + '.') >= 0 || subj.slice(-(String(ctx.playerId).length + 1)) === '.' + ctx.playerId);
          if (mine && !recently('db:alert-alpha', 3000)) cue(['alert.alpha_received'], { amount: d.amount || data.amount });
          break;
        }
        default: break;
      }
    }
    window.__STRUCTS_SOUND_GRASS__ = onGrassFrame;

    // ── Multi-stage actions: wrap the action-bar lock ──
    // Arm and cancel are deferred one tick because the game clears and re-arms
    // in the same call (releaseConflictingAction), and ACTIVATE / DEACTIVATE /
    // STEALTH arm and lock back to back — those are one-press commits.
    poll(function () { return window.gameState && window.gameState.actionBarLock; }, function (lock) {
      if (lock.setCurrentAction && lock.setCurrentAction.__structsPatched) return;
      var pending = null;   // { phase, action, timer }
      function schedule(phase, action) {
        clear();
        pending = { phase: phase, action: action, timer: setTimeout(function () {
          pending = null;
          cue(cat().stageChain(phase, action), { action: action, phase: phase });
        }, 0) };
      }
      function clear() { if (pending) { clearTimeout(pending.timer); pending = null; } }
      function wrap(name, fn) {
        var orig = lock[name];
        if (typeof orig !== 'function') return;
        var w = function () {
          try { fn.apply(this, arguments); } catch (e) { /* a hook must not break the lock */ }
          return orig.apply(this, arguments);
        };
        w.__structsPatched = true;
        lock[name] = w;
      }
      wrap('setCurrentAction', function (action) {
        if (!action || this.isLocked()) return;
        schedule('arm', action);
      });
      wrap('lock', function () {
        var action = this.getCurrentAction && this.getCurrentAction();
        clear();
        if (action) cue(cat().stageChain('confirm', action), { action: action, phase: 'confirm' });
      });
      wrap('clear', function () {
        var action = this.getCurrentAction && this.getCurrentAction();
        if (action && !this.isLocked()) schedule('cancel', action);
      });
    });

    // ── The rocker switch, and the confirmed power transition ──
    document.addEventListener('click', function (e) {
      var el = e.target;
      if (!el || typeof el.closest !== 'function') return;
      var img = el.closest('.sui-action-bar-panel-switch-group img[data-state]');
      if (!img) return;
      if (img.getAttribute('data-state') === 'disabled') cue(['ui.denied'], { rocker: true });
      else cue(['ui.rocker.click'], { rocker: img.getAttribute('data-state') });
    }, true);
    window.addEventListener('SHOW_STRUCT_STILL', function (e) {
      var id = e && e.structId;
      if (!id) return;
      var lock = window.gameState && window.gameState.actionBarLock;
      var action = lock && lock.getCurrentAction ? lock.getCurrentAction() : null;
      var s = findStruct(id);
      if (action === 'ACTIVATE') cue(cat().startupChain(slugOf(s) || ''), { struct: id });
      else if (action === 'DEACTIVATE') cue(['ui.rocker.power_down'], { struct: id });
      if (focus.id === id) refocus(s);
    });

    // ── Screen navigation ──
    poll(function () { return window.menuPage && window.menuPage.router; }, function (router) {
      if (typeof router.goto !== 'function' || router.goto.__structsPatched) return;
      var orig = router.goto;
      var lastTriple = null;
      var w = function (controller, page, options) {
        try {
          var triple = String(controller) + '/' + String(page) + '/' + JSON.stringify(options || {});
          var preview = router.mode && String(router.mode).toUpperCase() === 'PREVIEW';
          if (!preview && triple !== lastTriple && !recently('db:screen-nav', 300)) cue(['ui.screen.nav'], { page: String(controller) + '/' + String(page) });
          lastTriple = triple;
        } catch (e) { /* a hook must not stop navigation */ }
        return orig.apply(this, arguments);
      };
      w.__structsPatched = true;
      router.goto = w;
    });

    // ── Focus / selection ──
    function unfocus() {
      if (focus.handle) { stop(focus.handle); focus.handle = null; }
      if (focus.slug === 'ore_bunker') cue(['focus.ore_bunker.close'], { struct: focus.id });
      focus.id = null; focus.slug = null;
    }
    function refocus(s) {
      var C = cat();
      if (!C || !s) return;
      var slug = slugOf(s);
      if (C.INDUSTRY_SLUGS.indexOf(slug) >= 0) {
        if (focus.handle) { stop(focus.handle); focus.handle = null; }
        focus.handle = loop(C.focusChain(slug, isOnline(s)), 'focus');
      }
    }
    window.addEventListener('STRUCT_SELECTION_CHANGED', function (e) {
      var C = cat();
      var id = e && e.structId ? e.structId : null;
      if (!C) return;
      if (id === focus.id) return;
      unfocus();
      if (!id) return;
      var s = findStruct(id);
      var slug = slugOf(s);
      focus.id = id; focus.slug = slug;
      if (!slug) return;
      // Selecting a unit: its own sound or the generic Select Unit, always;
      // then what the type adds — an industry loop, the bunker's doors.
      cue(C.selectChain(slug), { struct: id });
      if (C.INDUSTRY_SLUGS.indexOf(slug) >= 0) focus.handle = loop(C.focusChain(slug, isOnline(s)), 'focus');
      else if (slug === 'ore_bunker') cue(['focus.ore_bunker.open'], { struct: id });
    });

    // ── Battery ──
    var lastLevel = null;
    window.addEventListener('CHARGE_LEVEL_CHANGED', function (e) {
      var ctx = me();
      if (!e || (ctx && e.playerId && e.playerId !== ctx.playerId)) return;
      var level = Number(e.chargeLevel);
      if (!isFinite(level)) return;
      if (lastLevel !== null && level > lastLevel) cue(['ui.battery.slice'], { level: level });
      lastLevel = level;
    });

    // ── HR bot (onboarding) ──
    var hrbotOn = false, hrbotLines = 0;
    function hasBot(node) {
      if (!node || node.nodeType !== 1) return false;
      if (node.id === 'hrbot-talking-large' || node.id === 'hrbot-talking-small') return true;
      return typeof node.querySelector === 'function' && !!node.querySelector('#hrbot-talking-large, #hrbot-talking-small');
    }
    poll(function () { return document.getElementById('menu-page-body-content') && document.getElementById('menu-page-dialogue-screen-content'); }, function () {
      var body = document.getElementById('menu-page-body-content');
      var dialogue = document.getElementById('menu-page-dialogue-screen-content');
      var indicator = document.getElementById('menu-page-dialogue-indicator-content');
      function scan(muts) {
        var added = false, removed = false;
        for (var i = 0; i < muts.length; i++) {
          var m = muts[i];
          for (var a = 0; a < m.addedNodes.length; a++) if (hasBot(m.addedNodes[a])) added = true;
          for (var r = 0; r < m.removedNodes.length; r++) if (hasBot(m.removedNodes[r])) removed = true;
        }
        var present = !!document.querySelector('#hrbot-talking-large, #hrbot-talking-small');
        if ((added || present) && !hrbotOn) { hrbotOn = true; hrbotLines = 0; cue(['hrbot.start']); }
        else if (removed && !present && hrbotOn) { hrbotOn = false; cue(['hrbot.end']); }
      }
      new MutationObserver(scan).observe(body, { childList: true, subtree: true });
      if (indicator) new MutationObserver(scan).observe(indicator, { childList: true, subtree: true });
      new MutationObserver(function () {
        if (!hrbotOn) return;
        hrbotLines++;
        if (hrbotLines > 1) cue(['hrbot.line'], { line: hrbotLines });
      }).observe(dialogue, { childList: true });
    });

    // ── Music: the soundtrack starts with the session ──
    window.addEventListener('LOGIN_COMPLETE', function () {
      lastLevel = null;
      unfocus();
      musicSet('music.ambient', { layer: 'base' });
    });
  })();

  /* ── [structs-universe] ⌘K over the game ──────────────────────────────────
   *
   * The menu, one keystroke from the game: the same list the Console opens on
   * ⌘K (console/menu.js), drawn alone in a borderless window of its own that
   * floats over this one (`mcp_palette_overlay`, console/menu.html). Nothing
   * of it is drawn in this document: the game window shows other players'
   * content, and the menu's window is a separate one that only reads and opens
   * Console screens.
   *
   * This block owns the key and nothing else. If the window cannot be shown,
   * the key opens the Console, where the same menu is.
   */
  (function () {
    // Each block in this file binds its own: there is no file-wide `TAURI`.
    var TAURI = window.__TAURI__;
    if (!TAURI || !TAURI.core) return;

    function ask(cmd, args) {
      try { return Promise.resolve(TAURI.core.invoke(cmd, args || {})); } catch (err) { return Promise.reject(err); }
    }
    var asking = false, out = false;
    function summon() {
      if (asking) return;
      asking = true;
      ask('mcp_palette_overlay', { open: true }).then(function () {
        out = true;
        if (window.StructsSound) window.StructsSound.cue(['ui.palette.open'], { palette: true });
      }, function () {
        return ask('open_console_window', {}).catch(function () { /* nothing to open it with */ });
      }).then(function () { asking = false; });
    }
    window.StructsMenuKey = { summon: summon };
    /* The menu was put away and the keyboard is the game's again. (A pick
     * goes to the Console instead, which makes its own sound.) */
    window.addEventListener('focus', function () {
      if (!out) return;
      out = false;
      if (window.StructsSound) window.StructsSound.cue(['ui.palette.close'], { palette: true });
    });

    /* Capture phase. The webapp binds its own keys on document and window, and
     * a menu that only opens when the game happens not to want ⌘K is a menu
     * you cannot rely on. */
    window.addEventListener('keydown', function (e) {
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
      if (String(e.key).toLowerCase() !== 'k') return;
      e.preventDefault();
      e.stopPropagation();
      summon();
    }, true);
  })();

  // ── P4-P · HUD strip over the game ───────────────────────────────────────
  //
  // The strip over the game: only the readings the player chose, in the order
  // they chose, in the game's own status-bar frame (`.sui-status-bar-panel` of
  // `.sui-resource` items, as StatusBarTopRightComponent draws its corners).
  //
  // OFF by default. The settings live in `localStorage['structs.hud.strip']`
  //   {on:false, top:true, names:false, items:[{id, amberOver?, redOver?, onlyWhen?}]}
  // written by the Console's settings screen (another window of this origin),
  // so the strip redraws on the `storage` event, and on a `structs-hud-strip`
  // CustomEvent for a writer in this window. With `on:false` or no items
  // nothing is drawn at all (⌘K is still the keystroke).
  //
  // A reading opens its GLANCE: a small panel under it (one number, one meter,
  // one or two actions, a link into its room). The glances took the place of
  // the appliance windows. The game window renders other players' content, so
  // Rust refuses its writes (`require_trusted`): a glance's actions open the
  // Console screen where the act is reviewed and signed, they sign nothing.
  //
  // On <body>, never inside the webapp's containers (its re-renders would take
  // it); it takes #hud-container's scale so it grows with the corners at the
  // game's 2× and 4× breakpoints. Reads are polled on ONE timer, only the
  // sources the chosen readings need, never while the document is hidden.
  //   window.StructsHudCatalogue          [{id, label, icon, source, unit, …}]
  //   window.StructsHUD.settings() · view() · paint() · read() · press(id)
  (function () {
    var TAURI = window.__TAURI__;
    if (!TAURI || !TAURI.core) return;

    var KEY = 'structs.hud.strip';
    var HOST_ID = 'structs-hud-strip';
    var POLL_MS = 15000;                  // the cadence the strip has always had
    var DASH = '—';

    function ask(cmd, args) {
      try { return Promise.resolve(TAURI.core.invoke(cmd, args || {})); } catch (err) { return Promise.reject(err); }
    }
    // An absent reading is not zero: null stays null and draws as a dash.
    function fin(x) {
      if (x == null || x === '' || typeof x === 'boolean') return null;
      var n = Number(x);
      return isFinite(n) ? n : null;
    }
    function group(n) { return n == null ? DASH : Math.round(n).toLocaleString('en-US'); }
    function percent(n) { return n == null ? DASH : Math.round(n) + '%'; }
    function trim1(v) { return v.toFixed(1).replace(/\.0$/, ''); }
    function watts(mw) {
      if (mw == null) return DASH;
      var a = Math.abs(mw);
      if (a >= 1e9) return trim1(mw / 1e9) + ' MW';
      if (a >= 1e6) return trim1(mw / 1e6) + ' KW';
      if (a >= 1e3) return trim1(mw / 1e3) + ' W';
      return Math.round(mw) + ' mW';
    }
    function lasts(seconds) {
      if (seconds == null) return DASH;
      if (seconds < 3600) return Math.max(0, Math.round(seconds / 60)) + ' MIN';
      if (seconds < 172800) return Math.round(seconds / 3600) + ' H';
      return Math.round(seconds / 86400) + ' D';
    }
    function clock(ms) {
      if (ms == null) return DASH;
      var s = Math.max(0, Math.round(ms / 1000));
      return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2);
    }

    // ── What the reads hold ──
    // One entry per source; a reading names the source it needs. A failed read
    // keeps the last figures for a minute (a strip that blanks on every hiccup
    // is worse than one a poll stale), then the reading goes back to a dash.
    var D = { repl: null, energy: null, needs: null, orders: null, unread: null, status: null, bank: null, cluster: null };
    var SOURCES = {
      repl: { cmd: 'terminal_replication' },
      energy: { cmd: 'terminal_energy' },
      // Pushed by events (needs-you-changed · orders-changed · status-changed
      // · matrix::unread); the poll is only a once-a-minute backstop.
      needs: { cmd: 'mcp_needs_you', every: 4 },
      orders: { cmd: 'mcp_orders_status', every: 4 },
      unread: { cmd: 'matrix_unread', every: 4 },
      status: { cmd: 'mcp_status', every: 4 },
      // The vault is a chain read: once a minute is plenty for a balance.
      bank: { cmd: 'mcp_inventory', args: { player: 'primary' }, every: 4 },
      cluster: { cmd: 'crew_work_config' }
    };
    var failed = {}, asked = {}, ticks = 0;
    var STALE_AFTER = 4;

    function game() {
      var gs = window.gameState || null;
      var kp = (gs && gs.keyPlayers && gs.keyPlayers.player) || null;
      return { gs: gs, kp: kp, p: (kp && kp.player) || null };
    }
    function part(key) {
      var parts = (D.status && D.status.parts) || [];
      for (var i = 0; i < parts.length; i++) if (parts[i] && parts[i].key === key) return parts[i];
      return null;
    }
    function rate(key) { return fin(D.repl && D.repl.rates && D.repl.rates[key]); }
    function hashing(key) { return fin(D.repl && D.repl.hashing && D.repl.hashing[key]); }
    function used() {
      var e = D.energy, cap = fin(e && e.supply_mw), draw = fin(e && e.draw_mw);
      return cap != null && cap > 0 && draw != null && draw >= 0 ? Math.round(draw / cap * 100) : null;
    }
    function rentalSeconds() {
      var e = D.energy, rows = (e && e.rentals) || [], secs = fin(e && e.block_secs), least = null;
      for (var i = 0; i < rows.length; i++) {
        var left = fin(rows[i] && rows[i].blocks_remaining);
        if (left != null && (least == null || left < least)) least = left;
      }
      return least == null || secs == null ? null : least * secs;
    }
    function guildToken() {
      var mine = game().p, guild = mine && mine.guild_id != null ? String(mine.guild_id) : null;
      var assets = (D.bank && D.bank.assets) || [];
      if (!guild) return null;
      for (var i = 0; i < assets.length; i++) {
        var a = assets[i];
        if (!a || a.retained || String(a.guild_id) !== guild || String(a.denom).indexOf('uguild.') !== 0) continue;
        var amount = fin(a.amount);
        return amount == null ? null : { n: amount / Math.pow(10, fin(a.exponent) || 0), tag: a.guild_tag || a.display_name || null };
      }
      return D.bank ? { n: 0, tag: null } : null;
    }
    var RAID_KINDS = { raid_on_us: 1, unguarded: 1, rally: 1 };

    // ── The catalogue: every reading this file can draw ──
    // id · label · icon (a Structicon glyph `font`, or a SUI sprite `sprite`) ·
    // source (the read it needs; `game` is the game's own state) · from (the
    // command and field, for the settings screen) · unit · route (the Console
    // screen it opens) · room (that screen's name) · glance (the panel it opens)
    // · read() → {n, text}.
    var CATALOGUE = [
      { id: 'replicants', label: 'Replicants', font: 'member', source: 'repl', from: 'terminal_replication · replicants', unit: 'count', route: 'armada/replication', room: 'Armada', glance: 'replicants',
        read: function () { var n = fin(D.repl && D.repl.replicants); return { n: n, text: group(n) }; } },
      { id: 'power_used', label: 'Power used', sprite: 'energy', source: 'energy', from: 'terminal_energy · draw_mw of supply_mw', unit: 'percent', route: 'energy', room: 'Energy', glance: 'power', suggest: { amberOver: 90, redOver: 98 },
        read: function () { var n = used(); return { n: n, text: percent(n) }; } },
      { id: 'alpha', label: 'Alpha', sprite: 'alpha-matter', source: 'game', from: 'the game · your Alpha', unit: 'count', route: 'energy', room: 'Energy',
        read: function () {
          var p = game().p;
          var n = p ? (p.spendable_alpha_p != null ? fin(p.spendable_alpha_p) : null) : null;
          n = n != null ? Math.floor(n / 1e6) : fin(p && p.alpha);
          return { n: n, text: group(n) };
        } },
      { id: 'messages', label: 'Messages', font: 'phone', source: 'unread', from: 'matrix_unread · count', unit: 'count', route: 'comms', room: 'Messages', suggest: { onlyWhen: 'nonzero' },
        read: function () { var n = fin(D.unread && D.unread.count); return { n: n, text: group(n) }; } },
      { id: 'ore_hour', label: 'Ore an hour', sprite: 'alpha-ore', source: 'repl', from: 'terminal_replication · rates.ore_g_h', unit: 'rate', route: 'energy', room: 'Energy',
        read: function () { var n = rate('ore_g_h'); return { n: n, text: n == null ? DASH : group(n) + '/H' }; } },
      { id: 'alpha_hour', label: 'Alpha an hour', sprite: 'alpha-matter', source: 'repl', from: 'terminal_replication · rates.alpha_ualpha_h', unit: 'rate', route: 'energy', room: 'Energy',
        read: function () {
          var u = rate('alpha_ualpha_h'), n = u == null ? null : u / 1e6;
          return { n: n, text: n == null ? DASH : (n < 100 ? trim1(n) : group(n)) + '/H' };
        } },
      { id: 'cpu', label: 'CPU in use', font: 'computer', source: 'repl', from: 'terminal_replication · hashing.cpu_1m', unit: 'percent', route: 'cluster', room: 'Work', glance: 'cluster', suggest: { amberOver: 90, redOver: 98 },
        read: function () { var c = hashing('cpu_1m'), n = c == null ? null : Math.round(c * 100); return { n: n, text: percent(n) }; } },
      { id: 'hash_rate', label: 'Hash rate', font: 'computer', source: 'status', from: 'mcp_status · Work', unit: 'rate', route: 'cluster', room: 'Work', glance: 'cluster',
        read: function () {
          var w = part('work'), words = (w && w.words) || [];
          if (!w || !words.length) return { n: null, text: DASH };
          if (words.length < 2) return { n: 0, text: String(words[0]) };
          var n = fin(String(words[1]).replace(/,/g, '').replace(/[^\d.].*$/, ''));
          return { n: n, text: String(words[1]) };
        } },
      { id: 'proofs', label: 'Proofs', font: 'in-progress', source: 'repl', from: 'terminal_replication · hashing.pending', unit: 'count', route: 'cluster', room: 'Work', glance: 'cluster',
        read: function () { var n = hashing('pending'); return { n: n, text: group(n) }; } },
      { id: 'headroom', label: 'Headroom', sprite: 'energy', source: 'energy', from: 'terminal_energy · headroom_mw', unit: 'power', route: 'energy', room: 'Energy', glance: 'power',
        read: function () { var n = fin(D.energy && D.energy.headroom_mw); return { n: n, text: watts(n) }; } },
      { id: 'rental_ends', label: 'Rent ends', sprite: 'energy', source: 'energy', from: 'terminal_energy · rentals, the soonest', unit: 'minutes', route: 'energy/market', room: 'Energy', glance: 'power',
        read: function () { var s = rentalSeconds(); return { n: s == null ? null : Math.round(s / 60), text: lasts(s) }; } },
      { id: 'orders_blocked', label: 'Orders stuck', font: 'blocked', source: 'orders', from: 'mcp_orders_status · Orders that cannot act', unit: 'count', route: 'armada', room: 'Armada', suggest: { amberOver: 0, onlyWhen: 'nonzero' },
        read: function () { var n = fin(D.orders && D.orders.counts && D.orders.counts.blocked); return { n: n, text: group(n) }; } },
      { id: 'guild_raids', label: 'Guild raids', font: 'raid', source: 'needs', from: 'mcp_needs_you · raid and rally rows', unit: 'count', route: 'armada', room: 'Armada', suggest: { redOver: 0, onlyWhen: 'nonzero' },
        read: function () {
          var rows = D.needs && D.needs.rows;
          if (!Array.isArray(rows)) return { n: null, text: DASH };
          var n = rows.filter(function (r) { return r && RAID_KINDS[r.kind] === 1; }).length;
          return { n: n, text: group(n) };
        } },
      { id: 'needs_you', label: 'Needs you', font: 'attention', source: 'needs', from: 'mcp_needs_you · count', unit: 'count', route: null, room: 'Menu', suggest: { amberOver: 0 },
        read: function () { var n = fin(D.needs && D.needs.count); return { n: n, text: group(n) }; } },
      { id: 'charge', label: 'Charge', font: 'key', source: 'game', from: 'the game · blocks since your last act', unit: 'count', route: 'armada', room: 'Armada',
        read: function () {
          var g = game(), at = fin(g.gs && g.gs.currentBlockHeight), last = fin(g.kp && g.kp.lastActionBlockHeight);
          var n = at != null && at > 0 && last != null ? Math.max(0, at - last) : null;
          return { n: n, text: group(n) };
        } },
      { id: 'ore', label: 'Ore held', sprite: 'alpha-ore', source: 'game', from: 'the game · your ore', unit: 'count', route: 'energy', room: 'Energy',
        read: function () { var n = fin(game().p && game().p.ore); return { n: n, text: group(n) }; } },
      { id: 'block', label: 'Block', font: 'scroll', source: 'game', from: 'the game · block height', unit: 'count', route: 'lab/network', room: 'Network',
        read: function () { var n = fin(game().gs && game().gs.currentBlockHeight); n = n != null && n > 0 ? n : null; return { n: n, text: group(n) }; } },
      { id: 'guild_token', label: 'Guild token', font: 'guild', source: 'bank', from: 'mcp_inventory · your guild’s token', unit: 'count', route: 'energy', room: 'Energy',
        read: function () { var t = guildToken(); return { n: t ? t.n : null, text: t ? group(Math.floor(t.n)) : DASH, label: t && t.tag ? String(t.tag) : null }; } }
    ];
    var BY_ID = Object.create(null);
    CATALOGUE.forEach(function (c) {
      c.icon = c.sprite ? 'sui-icon sui-icon-' + c.sprite : 'sui-icon sui-icon-md icon-' + c.font;
      BY_ID[c.id] = c;
    });
    // What the settings screen lists: the same rows without their readers. Left
    // in localStorage too, because that screen is in another window and does
    // not load this file.
    window.StructsHudCatalogue = CATALOGUE.map(function (c) {
      return { id: c.id, label: c.label, icon: c.icon, source: c.source, from: c.from, unit: c.unit, route: c.route, room: c.room, glance: c.glance || null, suggest: c.suggest || null };
    });
    try { window.localStorage.setItem(KEY + '.catalogue', JSON.stringify(window.StructsHudCatalogue)); } catch (e) { /* the list is still on the window */ }

    // ── Settings ──
    // Other spellings a settings screen may have saved a reading under.
    var ALIAS = { blocked: 'orders_blocked', needs: 'needs_you', ore_held: 'ore' };
    function settings() {
      var raw = null;
      try { raw = JSON.parse(window.localStorage.getItem(KEY) || 'null'); } catch (e) { raw = null; }
      var s = { on: false, top: true, names: false, items: [] };
      if (!raw || typeof raw !== 'object') return s;
      s.on = raw.on === true;
      s.top = raw.top !== false;
      s.names = raw.names === true;
      var seen = Object.create(null);
      (Array.isArray(raw.items) ? raw.items : []).forEach(function (it) {
        var o = it && typeof it === 'object' ? it : { id: it };
        var id = typeof o.id === 'string' ? (ALIAS[o.id] || o.id) : null;
        if (!id || !BY_ID[id] || seen[id]) return;
        seen[id] = 1;
        s.items.push({ id: id, amberOver: fin(o.amberOver), redOver: fin(o.redOver), onlyWhen: o.onlyWhen === 'nonzero' ? 'nonzero' : null });
      });
      return s;
    }
    /* The strip at this moment: a function of the settings and the reads. */
    function view(s) {
      s = s || settings();
      var out = [];
      if (!s.on) return out;
      s.items.forEach(function (it) {
        var c = BY_ID[it.id], r = c.read();
        if (it.onlyWhen === 'nonzero' && r.n === 0) return;
        var tone = r.n == null ? '' : it.redOver != null && r.n > it.redOver ? 'red' : it.amberOver != null && r.n > it.amberOver ? 'amber' : '';
        out.push({ id: c.id, label: r.label || c.label, icon: c.icon, font: !!c.font, text: r.text, n: r.n, tone: tone });
      });
      return out;
    }
    function keycapLabel(n) {
      n = Number(n) || 0;
      return 'Menu, ' + (n === 0 ? 'nothing needs you' : (n === 1 ? '1 needs you' : n + ' need you'));
    }
    // The machine's verdict reaches the game only when work has STOPPED
    // (Degraded never does: its fallback carries the work).
    function stopped() {
      var st = D.status;
      return st && st.verdict === 'stopped' ? String(st.words || '') : null;
    }

    // ── Where it sits ──
    /* The game's HUD scale (1, 2 or 4): main.css scales #hud-container at its
     * breakpoints, and the corners grow with it. Read, never restated. */
    function hudScale() {
      var hud = document.getElementById('hud-container');
      if (!hud) return 1;
      var m = /^(?:matrix|scale)\(\s*([-\d.e]+)/.exec(String(getComputedStyle(hud).transform || ''));
      var k = m ? Number(m[1]) : 1;
      return k > 0 && isFinite(k) ? k : 1;
    }
    /* Layer: one under the game's menu page (sui.css: hud 50 < menu page 1000
     * < banner 1250 < notification dialogue 1500 < popup 2000 < loading screen
     * 10000). It belongs to the map view, like the corners: over the HUD,
     * under the menu and everything that interrupts the player. Named by the
     * game's own token. */
    var STRIP_Z = 'calc(var(--menu-page-z-index) - 1)';
    var host = null, launchError = '';
    var observedCorners = new Set();
    var cornerObserver = window.ResizeObserver ? new ResizeObserver(function () { place(); }) : null;
    /* Centred at the corners' height on its edge; where the window is too
     * narrow for it between them, it moves just past them rather than cover
     * the game's own readouts, and wraps before it runs off the window. */
    function place() {
      if (!host || host.hidden) return;   // off: stays display:none through a resize
      var k = hudScale(), top = settings().top;
      var edge = top ? 'top' : 'bottom';
      var style = function (offset) {
        host.setAttribute('style', ['position:fixed', edge + ':' + offset + 'px', 'left:50%', 'transform:translateX(-50%) scale(' + k + ')',
          'transform-origin:50% ' + (top ? '0' : '100%'), 'z-index:' + STRIP_Z, 'pointer-events:initial', 'white-space:nowrap', 'margin:0', 'box-sizing:border-box'].join(';'));
      };
      style(2 * k);
      var corners = new Set(document.querySelectorAll(top ? '.status-bar-panel-top-left, .status-bar-panel-top-right' : '.status-bar-panel-bottom-left, .status-bar-panel-bottom-right'));
      if (cornerObserver) {
        observedCorners.forEach(function (corner) { if (!corners.has(corner)) cornerObserver.unobserve(corner); });
        corners.forEach(function (corner) { if (!observedCorners.has(corner)) cornerObserver.observe(corner); });
        observedCorners = corners;
      }
      var rect = host.getBoundingClientRect();
      var left = 0, right = window.innerWidth, past = 0;
      corners.forEach(function (corner) {
        var r = corner.getBoundingClientRect();
        if (!r.width || !r.height) return;
        past = Math.max(past, top ? r.bottom : window.innerHeight - r.top);
        if (r.top >= rect.bottom || r.bottom <= rect.top) return;
        if (/-left\b/.test(corner.className)) left = Math.max(left, r.right);
        else right = Math.min(right, r.left);
      });
      if (rect.left < left || rect.right > right) {
        // The corners have different widths: centre in the span that is free.
        if (rect.width + 4 * k <= right - left) {
          host.style.left = (window.innerWidth / 2 + (left + right - rect.left - rect.right) / 2) + 'px';
        } else {
          style(Math.ceil(past) + 2 * k);
        }
      }
      if (host.getBoundingClientRect().width > window.innerWidth - 4 * k) {
        host.style.maxWidth = Math.max(0, (window.innerWidth - 4 * k) / k) + 'px';
        host.style.flexWrap = 'wrap';
        host.style.whiteSpace = 'normal';
      }
      placeGlance();
    }
    function ensure() {
      if (host && host.isConnected) return host;
      host = document.getElementById(HOST_ID);
      if (!host) {
        host = document.createElement('nav');
        host.id = HOST_ID;
        document.body.appendChild(host);
      }
      host.className = 'sui-status-bar-panel sui-theme-player';
      host.setAttribute('aria-label', 'Structs.app');
      return host;
    }
    window.addEventListener('resize', place);
    // SUI's pixel font can finish loading after the strip's first measurement.
    if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', place);

    // ── Drawing (DOM builders and textContent only) ──
    function el(tag, cls, text) {
      var n = document.createElement(tag);
      if (cls) n.className = cls;
      if (text != null) n.textContent = String(text);
      return n;
    }
    function label(text, tone) { return el('span', 'sui-text-label' + (tone ? ' sui-text-' + tone : ''), text); }
    var TONE = { amber: 'warning', red: 'destructive' };
    var COLOUR = { warning: 'var(--text-warning)', destructive: 'var(--accent-destructive)' };
    // A glyph takes its reading's colour; a sprite is the game's own art.
    function iconEl(cls, font, tone) {
      var i = el('i', cls);
      i.setAttribute('aria-hidden', 'true');
      if (font) i.style.color = COLOUR[tone] || 'var(--accent-secondary)';
      return i;
    }
    function item(key, tip, name) {
      var a = el('a', 'sui-resource');
      a.href = 'javascript:void(0)';
      a.setAttribute('data-chip', key);
      a.setAttribute('data-sui-tooltip', tip);
      a.setAttribute('data-sui-mod-placement', settings().top ? 'bottom' : 'top');
      a.setAttribute('aria-label', name);
      a.addEventListener('click', function (e) { e.preventDefault(); press(key); });
      return a;
    }
    function readingEl(v, names) {
      var a = item(v.id, v.label, v.label + ' ' + v.text);
      a.setAttribute('aria-haspopup', 'dialog');
      a.setAttribute('aria-expanded', glance.id === v.id ? 'true' : 'false');
      if (v.tone) a.setAttribute('data-state', v.tone);
      a.appendChild(iconEl(v.icon, v.font, TONE[v.tone]));
      if (names) a.appendChild(label(v.label, 'hint'));
      var value = label(v.text, TONE[v.tone]);
      value.setAttribute('data-hud-value', '');
      a.appendChild(value);
      return a;
    }
    function paint() {
      var n = ensure();
      var s = settings(), rows = view(s);
      var had = document.activeElement;
      var hadKey = had && n.contains(had) && had.getAttribute ? had.getAttribute('data-chip') : null;
      var inGlance = had && glance.root && glance.root.contains(had) ? had.getAttribute('data-glance-act') : null;
      if (glance.id && !rows.some(function (v) { return v.id === glance.id; })) glance.id = null;
      n.textContent = '';
      n.setAttribute('data-strip', rows.length ? 'on' : 'off');
      // Off, nothing is drawn over the game at all: no keycap, no count. ⌘K
      // is still the keystroke (the palette block above answers it).
      n.hidden = !rows.length;
      n.style.display = rows.length ? '' : 'none';
      if (!rows.length) { drawGlance(); return; }
      var why = stopped();
      if (rows.length && why != null) {
        var sys = item('system', 'System', 'System stopped' + (why ? ', ' + why : '') + ', open Network diagnostics');
        sys.setAttribute('data-state', 'amber');
        var mark = el('i', 'sui-icon sui-icon-md icon-attention sui-text-warning');
        mark.setAttribute('aria-hidden', 'true');
        sys.appendChild(mark);
        sys.appendChild(label('System stopped' + (why ? ' · ' + why : ''), 'warning'));
        n.appendChild(sys);
      }
      rows.forEach(function (v) { n.appendChild(readingEl(v, s.names)); });
      var needs = fin(D.needs && D.needs.count) || 0;
      var k = item('palette', 'Menu', keycapLabel(needs) + (why != null ? ', System stopped' + (why ? ', ' + why : '') : ''));
      k.appendChild(label('⌘K', 'hint'));
      if (needs > 0) k.appendChild(el('span', 'sui-badge sui-mod-solid', String(needs)));
      n.appendChild(k);
      if (launchError) {
        var error = label(launchError, 'warning');
        error.setAttribute('role', 'alert');
        n.appendChild(error);
      }
      drawGlance();
      place();                             // measured with its items in it
      if (inGlance && glance.root) {
        var act = glance.root.querySelector('[data-glance-act="' + inGlance + '"]');
        if (act) act.focus();
      } else if (hadKey) {
        var again = n.querySelector('[data-chip="' + hadKey + '"]');
        if (again) again.focus();
      }
    }

    // ── Entry points: the Console's routes ──
    var ROOM = { armada: 'Armada', energy: 'Energy', cluster: 'Work', settings: 'Settings', lab: 'Network', comms: 'Messages' };
    function openRoute(route) {
      var shown = launchError;
      launchError = '';
      return ask('open_console_window', { route: route }).then(function () {
        if (shown) paint();
        return true;
      }, function () {
        launchError = 'Could not open ' + (ROOM[String(route).split('/')[0]] || 'the Console') + '. Select it to retry.';
        paint();
        return false;
      });
    }
    function openMenu() {
      // ⌘K's own handler (the block above) answers the same keystroke.
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true, cancelable: true }));
    }
    function press(key) {
      if (key === 'palette') { closeGlance(false); openMenu(); return; }
      if (key === 'system') { closeGlance(false); openRoute('lab/network'); return; }
      if (!BY_ID[key]) return;
      if (glance.id === key) { closeGlance(true); return; }
      glance.id = key;
      paint();
      read();                              // a glance opens on fresh figures
      var first = glance.root && glance.root.querySelector('[data-glance-act]');
      if (first) first.focus();
    }

    // ── The glance ──
    var glance = { id: null, root: null };
    function row() {
      var r = el('div');
      r.setAttribute('style', 'display:flex;align-items:center;gap:var(--spacing-md);min-height:var(--spacing-xl);white-space:nowrap');
      for (var i = 0; i < arguments.length; i++) if (arguments[i]) r.appendChild(arguments[i]);
      return r;
    }
    function spacer() { var s = el('span'); s.style.flex = '1'; return s; }
    function kv(k, v, tone) { return row(label(k, 'hint'), spacer(), label(v, tone)); }
    function meter(pct, tone) {
      var bar = el('div', 'sui-progress-bar'), fill = el('div', 'sui-progress-bar-fill');
      var at = Math.max(0, Math.min(100, Math.round(pct)));
      bar.style.alignSelf = 'stretch';
      bar.setAttribute('role', 'img');
      bar.setAttribute('aria-label', at + '%');
      fill.style.width = at + '%';
      if (COLOUR[tone]) fill.style.backgroundColor = COLOUR[tone];
      bar.appendChild(fill);
      return bar;
    }
    function act(node, key, run) {
      node.href = 'javascript:void(0)';
      node.setAttribute('data-glance-act', key);
      node.addEventListener('click', function (e) { e.preventDefault(); run(); });
      return node;
    }
    function button(text, key, route) {
      var b = el('a', 'sui-screen-btn sui-mod-primary', text);
      b.style.alignSelf = 'stretch';
      return act(b, key, function () { openRoute(route); });
    }
    function link(text, key, run) {
      var a = el('a', 'sui-text-label sui-text-accent', text);
      return act(a, key, typeof run === 'string' ? function () { openRoute(run); } : run);
    }
    function big(text, tone, beside) {
      var d = el('span', 'sui-text-display' + (tone ? ' sui-text-' + tone : ''), text);
      d.setAttribute('data-glance-big', '');
      return row(d, beside ? label(beside, 'hint') : null);
    }
    function toneOf(id) {
      var rows = view();
      for (var i = 0; i < rows.length; i++) if (rows[i].id === id) return TONE[rows[i].tone] || '';
      return '';
    }
    var GLANCE = {
      replicants: function (box) {
        var r = D.repl || {}, n = fin(r.replicants), cap = fin(r.config && r.config.ceiling);
        var growing = Array.isArray(r.incubating) ? r.incubating.length : fin(r.incubating);
        box.appendChild(label('Replicants', 'hint'));
        box.appendChild(big(group(n), toneOf('replicants'), cap ? 'of ' + group(cap) : null));
        if (n != null && cap) box.appendChild(meter(n / cap * 100));
        box.appendChild(kv('Incubating', group(growing)));
        if (fin(r.queue)) box.appendChild(kv('Waiting', group(fin(r.queue))));
        if (fin(r.next_round_ms) != null) box.appendChild(kv('Next in', clock(fin(r.next_round_ms))));
        if (typeof r.enabled === 'boolean') box.appendChild(kv('By itself', r.enabled ? 'On' : 'Off', r.enabled ? 'primary' : ''));
        box.appendChild(button('Replicate', 'replicate', 'armada/replication/create'));
        box.appendChild(row(link('Open Armada', 'open', 'armada/replication')));
      },
      power: function (box) {
        var e = D.energy || {}, pct = used(), room = fin(e.headroom_mw), ends = rentalSeconds();
        var tone = toneOf('power_used') || (pct != null && pct >= 90 ? 'warning' : '');
        var cap = fin(e.supply_mw), draw = fin(e.draw_mw);
        box.appendChild(label('Power used', 'hint'));
        box.appendChild(big(percent(pct), tone, cap != null && draw != null ? watts(draw) + ' of ' + watts(cap) : null));
        if (pct != null) box.appendChild(meter(pct, tone));
        box.appendChild(kv('Headroom', watts(room), room != null && room < 0 ? 'destructive' : tone));
        box.appendChild(kv('Rent ends', lasts(ends)));
        box.appendChild(row(link('Infuse', 'infuse', 'energy/capacity/infuse'), spacer(), link('Sell spare', 'sell', 'energy/market/new')));
        box.appendChild(button('Rent', 'rent', 'energy/market'));
        box.appendChild(row(link('Open Energy', 'open', 'energy')));
      },
      cluster: function (box) {
        var rateNow = BY_ID.hash_rate.read(), cpu = BY_ID.cpu.read(), waiting = BY_ID.proofs.read();
        var c = part('cluster'), words = (c && c.words) || [];
        var cfg = D.cluster && D.cluster.config, giving = cfg && typeof cfg.enabled === 'boolean' ? cfg.enabled : null;
        var helped = ((D.cluster && D.cluster.tally && D.cluster.tally.helped) || []).reduce(function (sum, h) { return sum + (fin(h && h.proofs) || 0); }, 0);
        box.appendChild(label('Cluster', 'hint'));
        box.appendChild(big(rateNow.text, toneOf('hash_rate')));
        if (cpu.n != null) box.appendChild(meter(cpu.n, toneOf('cpu')));
        box.appendChild(kv('CPU in use', cpu.text, toneOf('cpu')));
        box.appendChild(kv('In sync', !c ? DASH : words[0] === 'in sync' ? 'Yes' : 'No', c && words[0] === 'in sync' ? 'primary' : ''));
        box.appendChild(kv('Proofs waiting', waiting.text));
        if (D.cluster) box.appendChild(kv('Proofs for others', group(helped)));
        box.appendChild(row(label('Contribute', 'hint'), spacer(), label(giving == null ? DASH : giving ? 'On' : 'Off', giving ? 'primary' : ''), link('Change', 'contribute', 'cluster')));
        box.appendChild(row(link('Open Work', 'open', 'cluster')));
      }
    };
    function plainGlance(c, box) {
      var r = c.read();
      box.appendChild(label(r.label || c.label, 'hint'));
      box.appendChild(big(r.text, toneOf(c.id)));
      if (c.unit === 'percent' && r.n != null) box.appendChild(meter(r.n, toneOf(c.id)));
      box.appendChild(row(c.route ? link('Open ' + c.room, 'open', c.route) : link('Open the menu', 'open', function () { closeGlance(false); openMenu(); })));
    }
    function drawGlance() {
      glance.root = null;
      var c = glance.id && BY_ID[glance.id];
      if (!c || !host) return;
      var panel = el('div', 'sui-panel sui-theme-player');
      panel.setAttribute('data-hud-glance', c.glance || c.id);
      panel.setAttribute('role', 'dialog');
      panel.setAttribute('aria-label', c.label);
      panel.appendChild(el('div', 'sui-panel-edge-left'));
      var chunk = panel.appendChild(el('div', 'sui-panel-chunk sui-mod-grow sui-mod-shrink'));
      var screen = chunk.appendChild(el('div', 'sui-screen sui-screen-full-width'));
      var body = screen.appendChild(el('div', 'sui-page-body-screen'));
      var box = body.appendChild(el('div'));
      box.setAttribute('style', 'box-sizing:border-box;padding:var(--spacing-md);display:flex;flex-direction:column;gap:var(--spacing-sm);text-align:left');
      panel.appendChild(el('div', 'sui-panel-edge-right'));
      if (GLANCE[c.glance]) GLANCE[c.glance](box); else plainGlance(c, box);
      host.appendChild(panel);
      glance.root = panel;
    }
    /* Under its reading (over it on a bottom strip), kept inside the window.
     * A child of the strip, so it takes the strip's scale with it. */
    function placeGlance() {
      var panel = glance.root;
      if (!panel || !host) return;
      var k = hudScale(), top = settings().top;
      var chip = host.querySelector('[data-chip="' + glance.id + '"]');
      var at = chip ? chip.offsetLeft : 0;
      panel.setAttribute('style', ['position:absolute', (top ? 'top' : 'bottom') + ':100%', 'left:' + at + 'px', 'width:204px', 'white-space:normal', 'z-index:1'].join(';'));
      var r = panel.getBoundingClientRect();
      if (!r.width) return;
      var over = r.right - (window.innerWidth - 2 * k), under = 2 * k - r.left;
      if (over > 0) panel.style.left = (at - over / k) + 'px';
      else if (under > 0) panel.style.left = (at + under / k) + 'px';
    }
    function closeGlance(refocus) {
      if (!glance.id) return;
      var id = glance.id;
      glance.id = null;
      paint();
      if (refocus && host) { var chip = host.querySelector('[data-chip="' + id + '"]'); if (chip) chip.focus(); }
    }
    document.addEventListener('click', function (e) {
      if (glance.id && host && e.target && !host.contains(e.target)) closeGlance(false);
    }, true);

    // F6 focuses the strip; F6 from the strip gives the keyboard back to the
    // game. Esc closes an open glance back to its reading.
    window.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && glance.id) { e.preventDefault(); e.stopPropagation(); closeGlance(true); return; }
      if (e.key !== 'F6' || e.metaKey || e.ctrlKey || e.altKey) return;
      var n = ensure();
      var inStrip = document.activeElement && n.contains(document.activeElement) ? document.activeElement : null;
      e.preventDefault();
      if (inStrip) { try { inStrip.blur(); window.focus(); } catch (x) {} return; }
      var first = n.querySelector('a');
      if (first) first.focus();
    }, true);

    // ── The reads ──
    function wanted() {
      var s = settings(), need = {};
      if (!view(s).length && !glance.id) return [];          // off: nothing drawn, nothing asked
      need.needs = 1; need.status = 1;                        // the keycap's count and a stop
      if (s.on) s.items.forEach(function (it) { need[BY_ID[it.id].source] = 1; });
      var open = glance.id && BY_ID[glance.id];
      if (open) {
        need[open.source] = 1;
        if (open.glance === 'power') need.energy = 1;
        if (open.glance === 'replicants') need.repl = 1;
        if (open.glance === 'cluster') { need.repl = 1; need.status = 1; need.cluster = 1; }
      }
      delete need.game;                    // the game's own state: nothing to ask
      return Object.keys(need);
    }
    /* how: 'tick' (the timer: each source at its own cadence) · 'missing' (a
     * settings change: only what has never been read) · absent (asked for:
     * everything the strip and the open glance need). */
    function read(how) {
      var tick = how === 'tick' ? ticks++ : 0;
      var jobs = wanted().filter(function (name) {
        if (D[name] == null || !how) return true;
        return how === 'tick' && tick % (SOURCES[name].every || 1) === 0;
      }).map(function (name) {
        var src = SOURCES[name], token = asked[name] = (asked[name] || 0) + 1;
        return ask(src.cmd, src.args || {}).then(function (d) {
          if (token !== asked[name]) return;
          failed[name] = 0;
          if (d != null) D[name] = d;
        }, function () {
          if (token !== asked[name]) return;
          failed[name] = (failed[name] || 0) + 1;
          if (failed[name] >= STALE_AFTER) D[name] = null;
        });
      });
      return Promise.all(jobs).then(paint);
    }
    // One source, now: an event said it changed.
    function readOne(name) {
      if (wanted().indexOf(name) < 0) return;
      var src = SOURCES[name], token = asked[name] = (asked[name] || 0) + 1;
      ask(src.cmd, src.args || {}).then(function (d) {
        if (token !== asked[name]) return;
        failed[name] = 0;
        if (d != null) { D[name] = d; paint(); }
      }, function () {});
    }
    if (window.StructsEvents) {
      window.StructsEvents.listen('needs-you-changed', function () { readOne('needs'); });
      window.StructsEvents.listen('orders-changed', function () { readOne('orders'); });
      window.StructsEvents.listen('status-changed', function (e) { var d = e && e.payload; if (d && d.verdict) { asked.status = (asked.status || 0) + 1; D.status = d; paint(); } });
      window.StructsEvents.listen('matrix::unread', function (e) { var p = e && e.payload; if (p && p.count != null) { asked.unread = (asked.unread || 0) + 1; D.unread = p; paint(); } });
    }
    // The settings screen is in another window: its write arrives as `storage`.
    window.addEventListener('storage', function (e) { if (!e || e.key == null || e.key === KEY) { paint(); read('missing'); } });
    window.addEventListener('structs-hud-strip', function () { paint(); read('missing'); });

    // One timer. Hidden, it asks nothing; shown again, it catches up once.
    var lastRead = 0;
    function due() {
      if (document.hidden) return;
      lastRead = Date.now();
      read('tick');
    }
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden && Date.now() - lastRead >= POLL_MS) due();
    });

    window.StructsHUD = { key: KEY, catalogue: window.StructsHudCatalogue, settings: settings, view: view, keycapLabel: keycapLabel, state: D, paint: paint, read: read, press: press, poll: due };
    var start = function () { paint(); due(); setInterval(due, POLL_MS); };
    if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
  })();
  // ── end P4-P HUD strip ──

  // ── P6-S · a notification row's cue (System / Notifications, B14:3) ──────
  // Rust fires a routing row once per cause (`notify-route`); its Sound column
  // names a sound-catalogue mount, played here, in the game window only, so
  // one firing is one sound however many windows are open.
  (function () {
    if (!window.StructsEvents || !window.__TAURI__) return;
    window.StructsEvents.listen('notify-route', function (e) {
      var p = e && e.payload;
      var cue = p && typeof p.cue === 'string' ? p.cue : null;
      // The table's own cues, or another catalogue mount a row was bound to.
      var CAT = window.StructsSoundCatalogue;
      var NOTIFY_CUES = ['alert.alarm', 'alert.chime', 'alert.hit', 'alert.low'];
      if (cue && NOTIFY_CUES.indexOf(cue) < 0 && !(CAT && CAT.has && CAT.has(cue))) cue = null;
      if (!cue || !window.StructsSound || typeof window.StructsSound.cue !== 'function') return;
      try { window.StructsSound.cue([cue], { row: String(p.row || '') }); } catch (err) { /* a cue never breaks the game */ }
    });
  })();
  // ── end P6-S ──

  // ── Combat Training entry point ─────────────────────────────────────────────
  // The webapp owns the offer. Until webapp 3255fc77 it only ever asked once, on
  // the last page of signup (OrientationEndViewModel) — press Skip there and
  // there was no way back in, and every player who signed up before the tutorial
  // existed was never asked at all. This file used to make up that gap with a
  // re-offer of its own: the player's onboarding history from the guild API, a
  // localStorage record of everything after signup (which telemetry can never
  // see), and a poll that put the webapp's own Launch/Skip page up once the
  // player was settled on the map.
  //
  // TutorialMode.offerIfUndecided() now does that upstream. localStorage
  // `tutorialStarted` / `tutorialSkipped` answer it, and the offer opens from
  // index.js at boot, from device activation and from account recovery. Two
  // offers would race each other for the same menu, so ours is gone;
  // scripts/apply-patches.sh pins offerIfUndecided and its boot call site, so
  // losing the upstream offer fails the build rather than quietly offering
  // nobody. The one thing upstream has no equivalent of is the desktop app's own
  // way in — Help ▸ Combat Training — so that is all that stays here.
  (function () {
    // TutorialMode's session flags and its two hand-offs. The bundle keeps the
    // class module-private, so these are mirrored by value; apply-patches.sh
    // fails the build if TutorialMode stops declaring any of them.
    var ACTIVE_KEY = 'tutorialActive';
    var EXITED_KEY = 'tutorialExited';
    var REPLAY_KEY = 'tutorialReplay';
    var ENERGY_KEY = 'tutorialPlayerEnergy';
    var ENERGY_FIELDS = ['load', 'structs_load', 'capacity', 'connection_capacity'];
    var PFP_KEY = 'tutorialPlayerPfp';
    var PFP_PARTS = ['head', 'neck', 'body', 'arms', 'background'];
    // Upstream's durable record of whether this install has answered the offer.
    // Per install, not per player: localStorage, with no player id in the key.
    var STARTED_KEY = 'tutorialStarted';
    var SKIPPED_KEY = 'tutorialSkipped';

    function log(msg) {
      try {
        if (window.__TAURI__) {
          window.__TAURI__.core.invoke('conn_log', { msg: '[tutorial] ' + msg }).catch(function () {});
        }
      } catch (e) {}
    }

    function playerId() {
      try {
        var kp = window.gameState && window.gameState.keyPlayers && window.gameState.keyPlayers.player;
        return (kp && kp.id) || null;
      } catch (e) { return null; }
    }

    /**
     * The portrait as TutorialMode.rememberPlayerPfp stores it. A player without
     * one is the string 'null', which keeps the placeholder; only a missing key
     * makes the simulation draw a random face (webapp 9368f227).
     */
    function portraitJson(player) {
      var pfp = player.pfp_client_render_attributes;
      if (typeof pfp === 'string') {
        try { pfp = JSON.parse(pfp); } catch (e) { pfp = null; }
      }
      if (!pfp || typeof pfp !== 'object') return 'null';
      var parts = {};
      PFP_PARTS.forEach(function (k) { parts[k] = pfp[k] === undefined ? null : pfp[k]; });
      return JSON.stringify(parts);
    }

    /**
     * Preview mode is the webapp's own idiom for a page that must not become the
     * restored page (HUDViewModel uses it for profiles): goto writes neither
     * `currentMenuPage` nor the router's current page, so a reload comes back to
     * the game instead of to this confirmation. It has to outlive the page,
     * because walking on to the tutorial is another goto — it ends when the
     * player is back on the map.
     */
    function restoreModeOnClose() {
      var layout = document.getElementById('menu-page-layout');
      if (!layout) return;
      var watch = new MutationObserver(function () {
        if (!layout.classList.contains('hidden')) return;
        watch.disconnect();
        try { window.menuPage.router.enableDefaultMode(); } catch (e) {}
      });
      watch.observe(layout, { attributes: true, attributeFilter: ['class'] });
    }

    /** Opens a menu page in preview mode. @return {boolean} */
    function show(controller, page) {
      var mp = window.menuPage;
      if (!mp || !mp.router) return false;
      try {
        mp.router.enablePreviewMode();
        mp.router.goto(controller, page);
        mp.open();
        restoreModeOnClose();
        return true;
      } catch (e) {
        log(controller + '.' + page + ' failed: ' + e);
        return false;
      }
    }

    // Help ▸ Combat Training (menu.rs) and the console reach the tutorial here.
    window.StructsTutorial = {
      /**
       * Opens the webapp's own replay confirmation (Account ▸ Combat Tutorial),
       * so the menu entry and the in-game one are a single path into
       * TutorialMode.launch(true) — which carries the player's energy and
       * portrait into the simulation and marks the run as a replay. This is what the menu calls.
       */
      replay: function () {
        /* Not before a player is signed in. The Help menu is there from the
         * first frame, but since webapp faa99d98 a menu page opened before
         * login has NO close button — there is no game behind it to close to —
         * so this would strand the player on the Account page with no way back
         * to the sign-in screen. There is also nothing to replay yet. The
         * menu's `replay() || launch()` (main.rs) then plays the simulation
         * instead, which wants no account. */
        if (!playerId()) {
          log('Combat Training is for a signed-in player');
          return false;
        }
        return show('Account', 'startTutorial');
      },
      /**
       * Starts the tutorial directly, mirroring TutorialMode.launch(true),
       * both hand-offs included, so the simulation shows the player's own
       * figures and face rather than made-up ones. Prefer replay(); this is the fallback
       * for a window whose game menu is not wired up.
       */
      launch: function () {
        /* The run's telemetry session has to start BEFORE the reload: the
         * simulation that comes back doesn't know the real player, and with no
         * session id in sessionStorage the recorder drops every step of the run
         * (OnboardingTelemetry.record returns early). TutorialMode.launch does
         * this itself; this path has to, in the same order, through the façade
         * apply-patches.sh exposes. Replays are recorded under their own
         * content version, so a run from this menu is not mixed in with signup. */
        try {
          var onb = window.__STRUCTS_ONBOARDING__;
          if (onb) {
            onb.startTutorialRun(playerId(), true);
            onb.flushNow();
          }
        } catch (e) { log('telemetry for this run could not be started: ' + e); }
        try {
          var p = (window.gameState && window.gameState.keyPlayers
            && window.gameState.keyPlayers.player && window.gameState.keyPlayers.player.player) || null;
          if (p) {
            var energy = {};
            ENERGY_FIELDS.forEach(function (f) { energy[f] = parseInt('' + (p[f] || 0), 10) || 0; });
            sessionStorage.setItem(ENERGY_KEY, JSON.stringify(energy));
            sessionStorage.setItem(PFP_KEY, portraitJson(p));
          } else {
            sessionStorage.removeItem(ENERGY_KEY);
            sessionStorage.removeItem(PFP_KEY);
          }
          sessionStorage.setItem(ACTIVE_KEY, '1');
          // Anyone reaching the tutorial from this menu is already in the game,
          // so the run ends by handing them back to it rather than through the
          // FTL jump that bridges a new player in (TutorialController, EXIT_REPLAYED).
          sessionStorage.setItem(REPLAY_KEY, '1');
          sessionStorage.removeItem(EXITED_KEY);
        } catch (e) {}
        log((playerId() || 'player') + ' launched Combat Training from the menu');
        window.location.reload();
      },
      /** Shows the webapp's Launch/Skip page now, whatever this install answered. */
      offer: function () { return show('Auth', 'orientationEnd'); },
      status: function () {
        var started = null, skipped = null, active = null, exited = null, replay = null;
        try {
          started = localStorage.getItem(STARTED_KEY);
          skipped = localStorage.getItem(SKIPPED_KEY);
          active = sessionStorage.getItem(ACTIVE_KEY);
          exited = sessionStorage.getItem(EXITED_KEY);
          replay = sessionStorage.getItem(REPLAY_KEY);
        } catch (e) {}
        return {
          player: playerId(),
          // What the webapp's own offer will do on the next boot.
          decided: !!(started || skipped),
          startedTutorial: started === '1',
          skippedTutorial: skipped === '1',
          inTutorial: active === '1',
          isReplay: replay === '1',
          exitedHow: exited
        };
      },
      /**
       * Clears upstream's decision, so its offer returns on the next boot. The
       * record is per install, so this forgets it for every player on this one.
       */
      forget: function () {
        try {
          localStorage.removeItem(STARTED_KEY);
          localStorage.removeItem(SKIPPED_KEY);
        } catch (e) { return false; }
        log('forgot the Combat Training answer — the offer returns on the next boot');
        return true;
      }
    };
  })();


} else if (!window.__STRUCTS_CONFIG__) {
  console.info('No guild config injected (running outside Tauri)');
}
