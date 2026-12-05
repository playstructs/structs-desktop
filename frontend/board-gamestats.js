// GAME STATS — the whole-universe dashboard (pop-out only).
//
// Team Ops answers "how is OUR fleet doing"; this page answers "what does the
// galaxy look like": player and guild leaderboards plus game-wide totals and
// per-block trends. It is registered as a hidden Command section so the router
// can resolve the solo view (`board.html?view=gamestats`), but it never shows
// a nav entry — the door is the Game Stats button on the game's Debug tab.
//
// Data contract (Rust `mcp::game_stats`):
//  - pull:  `mcp_game_stats_snapshot` → the full cache, always the first paint
//  - push:  `game-stats-update` — {tier:'block', height, point} every game
//           block, {tier:'fast'|'heavy', snapshot} after sweeps, and
//           {tier:'sweeping'|'idle'} around them
//  - belt-and-braces: the raw `grass-event` block tick also bumps the height,
//           so the header stays live even if a stats push is dropped.
(function () {
  'use strict';
  var Board = window.Board;
  var H = Board.helpers;

  var state = {
    booted: false,
    snap: null,
    metric: { key: 'alpha', dir: -1 }, // sortControl contract
    renderTimer: null,
    lastRender: 0,
  };

  var SERIES_CAP = 720; // mirror of the Rust ring

  // Alpha is the default board (wealth is the game's headline score). Values
  // come from /api/leaderboard/player (alpha_value = balance + infused, the
  // server's denom-correct ranking) with the bank module as fallback — never
  // the roster/search "alpha" columns, which sum every denom and let
  // guild-token holders masquerade as alpha whales.
  var METRICS = [
    { key: 'alpha', label: 'alpha', icon: 'sui-icon-alpha-matter', fmt: function (v) { return H.fmtAlpha(v); } },
    { key: 'structs_load', label: 'structs load', icon: 'sui-icon-deployed-structs', fmt: function (v) { return H.fmtWatts(v); } },
    { key: 'ore', label: 'ore', icon: 'sui-icon-alpha-ore', fmt: function (v) { return H.fmtOre(v); } },
  ];
  function metricDef(key) {
    for (var i = 0; i < METRICS.length; i++) if (METRICS[i].key === key) return METRICS[i];
    return METRICS[0];
  }

  // ── Charts ────────────────────────────────────────────────────────────────
  // Every chart here is drawn with the pixel chart kit (pixelkit.js, r24 V1):
  // a stepped line per series on the 2 px grid, filled <rect>s only, every
  // colour a fill class (pixelkit.css maps them to SUI's tokens on this page).
  // What it draws is fixed by the dataviz method: a zero floor for counts (a
  // chart that autoscales 4→5 to its full height turns noise into a swing),
  // the min/max/last figures at the edges, time ticks along the baseline,
  // gaps broken rather than bridged, and the readout row under the axis — a
  // cursor finds the X, one row lists every series at that X. Text lives in
  // DOM beside the plot, never in the svg; only the marks carry the colour.
  /* How long a hover readout survives a motionless pointer. Long enough to
   * read three series, short enough that a chart left alone goes back to now. */
  var TIP_IDLE_MS = 2500;
  var CHART_H = 56;
  var PX = 2;                 // a chart pixel is 2 CSS px
  var DEFAULT_W = 160;        // chart px until the plot's own width is known
  var FIT = {};               // the width a chart of this shape last fitted, so a repaint lands at it
  var roSeq = 0;

  function Kit() { return window.PixelKit || null; }
  function finite(v) { return typeof v === 'number' && isFinite(v); }
  function fmtDefault(v) { return H.fmtNum ? H.fmtNum(v) : String(v); }

  /* A series' colour is a kit fill class (`cls`); teal when it names none. */
  function clsOf(sr) { return (sr && sr.cls) || 'v-fy'; }
  // A legend mark: the series' line, 2 chart px thick, in its class.
  function swatchOf(cls) {
    var K = Kit();
    if (!K) return H.el('span');
    return K.swatch(document, function (s) { s.rect(0, 3, 8, 2, cls); });
  }

  /* Minutes-ago captions for a per-block window: three ticks, the last one
   * "now". Blocks run 5.30 s, so 720 of them are the last hour. */
  /* One ladder for every "how long ago" on this page: units.js's, reached
   * through a block count. `zero: 'now'` is the current block. */
  function blocksAgo(blocks, secs) {
    var t = window.StructsUnits.fmtDuration(blocks * (secs || 5.3), { zero: 'now' });
    return t === 'now' ? t : '−' + t;
  }
  function blockTicks(n) {
    if (n < 2) return [];
    var secs = 5.3;
    function ago(i) { return blocksAgo(n - 1 - i, secs); }
    return [{ at: 0, text: ago(0) }, { at: 0.5, text: ago(Math.floor((n - 1) / 2)) }, { at: 1, text: 'now' }];
  }

  /* spec: { series: [{ values, cls, label }], zero, least, fmt, ticks: [{at 0..1, text}],
   *         mode: line|area|bars, log, refs: [{value, cls, label}], height (CSS px),
   *         noLegend, xLabel(i), heights }
   * Returns a .gs-chart element. `zero` pins the floor at 0 for counts. */
  function chart(spec) {
    var K = Kit();
    var series = (spec.series || []).filter(function (sr) { return sr && sr.values; });
    var fmt = spec.fmt || fmtDefault;
    var box = H.el('div', 'gs-chart v-sui');
    var n = 0;
    series.forEach(function (sr) { n = Math.max(n, sr.values.length); });
    var nums = [];
    series.forEach(function (sr) { sr.values.forEach(function (v) { if (finite(v)) nums.push(v); }); });
    function collecting() {
      box.innerHTML = '';
      box.appendChild(H.el('div', 'gs-chart-empty fstat-l', 'collecting…'));
      return box;
    }
    if (!K || nums.length < 2) return collecting();
    /* Reference lines (`refs`: {value, cls, label}) — an alert threshold,
     * a rate you would pay — are part of the band: a line the plot cannot
     * show is a threshold the reader cannot judge the distance to. */
    var refs = (spec.refs || []).filter(function (r) { return r && finite(r.value) && (!spec.log || r.value > 0); });
    refs.forEach(function (r) { nums.push(r.value); });
    var min = Math.min.apply(null, nums), max = Math.max.apply(null, nums);
    if (spec.zero && min > 0) min = 0;
    /* A count series gets a floor on its CEILING too (`least`): one raid in
     * an hour is a single block at 1, and on a band of 0..1 that is a spike
     * the full height of the plot. On 0..2 it is half, which is what one
     * event looks like beside a busy hour. A flat line still needs a band. */
    var least = spec.least != null ? spec.least : (spec.zero ? 2 : 0);
    if (max < min + least) max = min + least;
    /* A flat series still needs a band. Ten percent of its own size, not a
     * fixed unit: a rate steady at 0.0055 on a band of 0.0055..1.0055 is a
     * line on the floor under an axis that says nothing about it. */
    if (max === min) max = min + (min === 0 ? 1 : Math.abs(min) * 0.1);

    /* A log scale draws log10 of every positive value and labels the axis
     * with the real numbers; zero and below cannot be drawn on it and break
     * the line like a gap. */
    var log = !!spec.log;
    var tx = log ? function (v) { return v > 0 ? Math.log10(v) : NaN; } : function (v) { return v; };
    if (log) {
      nums = nums.map(tx).filter(finite);
      if (nums.length < 2) return collecting();
      min = Math.min.apply(null, nums); max = Math.max.apply(null, nums);
      if (max === min) max = min + 0.1;   // a tenth of a decade on the log axis
    }
    var untx = log ? function (y) { return Math.pow(10, y); } : function (y) { return y; };
    // What each series draws: its value on the scale, or null for no reading.
    var drawn = series.map(function (sr) {
      var out = [];
      for (var i = 0; i < n; i++) { var v = sr.values[i]; out.push(finite(v) && finite(tx(v)) ? tx(v) : null); }
      return out;
    });
    var mode = spec.mode || 'line';
    // Bars take two series at most: beyond two the picture is noise, so a
    // third series and on are lines. The readout still reads every series.
    var barN = mode === 'bars' ? Math.min(2, series.length) : 0;
    /* Something must be drawable. A line needs two readings side by side —
     * a lone sample between gaps is a point, not a line, and an empty plot
     * with no caption reads as broken rather than as early. */
    var drawable = drawn.some(function (vals, si) {
      if (si < barN) return vals.some(function (v) { return v != null; });
      for (var i = 1; i < vals.length; i++) if (vals[i] != null && vals[i - 1] != null) return true;
      return false;
    });
    if (!drawable) return collecting();

    // Legend for ≥ 2 series: identity never rides on colour alone. A caller
    // that draws its own legend (the chart card's, with last values and a
    // remove control) says so.
    if (series.length > 1 && !spec.noLegend) {
      var legend = H.el('div', 'gs-legend');
      series.forEach(function (sr) {
        var item = H.el('span', 'gs-legend-item');
        item.appendChild(swatchOf(clsOf(sr)));
        item.appendChild(H.el('span', 'fstat-l', sr.label || ''));
        legend.appendChild(item);
      });
      box.appendChild(legend);
    }

    var plot = H.el('div', 'gs-plot');
    // A grid: gutters and the plot area on the first row, the time ticks on
    // the second under the plot only — so the floor figure sits on the
    // baseline, not under the tick row.
    var gutterL = H.el('div', 'gs-gutter');
    var area = H.el('div', 'gs-area');
    area.style.overflow = 'hidden';
    var gutterR = H.el('div', 'gs-gutter gs-gutter-r');
    var ticks = H.el('div', 'gs-ticks');
    plot.appendChild(gutterL); plot.appendChild(area); plot.appendChild(gutterR); plot.appendChild(ticks);
    box.appendChild(plot);
    // The readout row, under the axis: what the cursor is on, or now.
    var ro = K.readout(document, { id: 'gs-ro-' + (++roSeq) });
    ro.classList.add('gs-readout');
    box.appendChild(ro);

    // Axis figures live in the gutters beside the plot, in DOM, so the pixel
    // face stays crisp and never sits on top of the line.
    gutterL.appendChild(H.el('div', 'gs-axis gs-axis-top fstat-l', fmt(untx(max))));
    gutterL.appendChild(H.el('div', 'gs-axis gs-axis-bot fstat-l', fmt(untx(min))));
    // The last reading of the first series, at the right edge.
    var lastVal = null;
    for (var li = series[0].values.length - 1; li >= 0; li--) { if (finite(series[0].values[li])) { lastVal = series[0].values[li]; break; } }
    var lastEl = H.el('div', 'gs-axis gs-axis-last ops-val', lastVal == null ? '' : fmt(lastVal));
    gutterR.appendChild(lastEl);
    (spec.ticks || blockTicks(n)).forEach(function (t) {
      var tk = H.el('span', 'gs-tick fstat-l', t.text);
      tk.style.left = (t.at * 100) + '%';
      ticks.appendChild(tk);
    });

    var cssH = spec.height || CHART_H;
    var hh = Math.max(8, Math.round(cssH / PX));
    var top = 1, bot = hh - 2;
    var yOf = function (v) { return bot - Math.round((Math.max(min, Math.min(max, v)) - min) / (max - min) * (bot - top)); };
    var aria = series.map(function (sr) { return sr.label || ''; }).filter(Boolean).join(', ');
    var key = series.map(function (sr) { return clsOf(sr) + (sr.label || ''); }).join('|') + '|' + cssH + '|' + (spec.fitKey || '');
    var cur = { w: 0, ch: null, ax: null, cursor: null, at: null };

    /* Draw the plot at `w` chart px wide. Called once at a remembered width,
     * then again when the plot's real width is known or changes. */
    function draw(w) {
      cur.w = w;
      if (cur.ch && cur.ch.el.parentNode) cur.ch.el.parentNode.removeChild(cur.ch.el);
      var ch = K.chart(document, { w: w, h: hh, label: aria || null });
      var s = ch.svg;
      var ax = K.axis({ start: 0, bin: 1, n: n, x0: 0, col: w / Math.max(1, n) });
      ax.x = function (i) { return Math.round(i * w / Math.max(1, n)); };
      ax.width = w;
      cur.ch = ch; cur.ax = ax; cur.cursor = null;
      // Recessive hairlines: the top of the band dotted, the baseline solid.
      K.drawGrid(s, ax, { rows: [0, hh - 1] });
      // Bins no series has a reading for are `no frames`, across the plot.
      // A gap is never drawn as zero and never bridged.
      var g0 = null;
      for (var i = 0; i <= n; i++) {
        var none = i < n && drawn.every(function (vals) { return vals[i] == null; });
        if (none && g0 == null) g0 = i;
        if (!none && g0 != null) {
          var gr = s.rect(ax.x(g0), top, ax.x(i) - ax.x(g0), bot - top + 1, K.NO_FRAMES);
          if (gr) gr.setAttribute('data-gap', g0 + '-' + (i - 1));
          g0 = null;
        }
      }
      drawn.forEach(function (vals, si) {
        var cls = clsOf(series[si]);
        if (si < barN) {
          /* Bars: one per slot, anchored to the floor, a one-pixel gap
           * between neighbours where the slot has room. Two series share
           * the slot side by side. */
          vals.forEach(function (v, j) {
            if (v == null) return;
            var x0 = ax.x(j), sw = ax.x(j + 1) - x0;
            var gap = sw > 2 ? 1 : 0;
            var bw = Math.max(1, Math.floor((sw - gap) / barN));
            var y = yOf(v);
            s.rect(x0 + si * bw, y, bw, bot + 1 - y, cls);
          });
          return;
        }
        if (mode === 'area') {
          // The fill under the line, run by run: 1 pixel in 4 of the
          // series' own class, so a gap stays a gap in the fill too.
          var j = 0;
          while (j < n) {
            if (vals[j] == null) { j++; continue; }
            var k = j;
            while (k + 1 < n && vals[k + 1] === vals[j]) k++;
            var ya = yOf(vals[j]);
            if (ya < bot) {
              var ar = s.rect(ax.x(j), ya + 1, ax.x(k + 1) - ax.x(j), bot - ya, ['dots', cls, 2, 2]);
              if (ar) ar.setAttribute('data-fill', 'area');
            }
            j = k + 1;
          }
        }
        K.drawStep(s, ax, { top: top, bottom: bot, min: min, max: max, values: vals, cls: cls, gaps: false });
      });
      // Reference lines: dashed, in the colour of the series they belong to,
      // over the data so a threshold stays visible.
      refs.forEach(function (r) {
        var rr = s.rect(0, yOf(tx(r.value)), w, 1, ['dots', clsOf(r), 3, 1]);
        if (rr) { rr.setAttribute('data-ref', String(r.value)); if (r.label) rr.setAttribute('aria-label', String(r.label)); }
      });
      area.appendChild(ch.el);
      /* The last figure where the line ENDS, not the top corner: a "0"
       * floating at the top of a chart whose line sits on the floor reads as
       * the wrong number. Kept off the floor and the ceiling though — the
       * label is centred on its own position, so a series ending at its
       * minimum put half of it into the time-tick row. */
      if (lastVal != null && finite(tx(lastVal))) {
        lastEl.style.top = Math.max(7, Math.min(cssH - 8, yOf(tx(lastVal)) * PX + 1)).toFixed(0) + 'px';
      }
      if (cur.at != null) cursorAt(cur.at);
    }
    function cursorAt(i) {
      if (!cur.ch) return;
      if (cur.cursor && cur.cursor.parentNode) cur.cursor.parentNode.removeChild(cur.cursor);
      var x = Math.min(cur.w - 1, cur.ax.x(i) + Math.floor((cur.ax.x(i + 1) - cur.ax.x(i)) / 2));
      cur.cursor = cur.ch.svg.rect(x, 0, 1, hh, ['dots', 'v-fh', 1, 2]);
      if (cur.cursor) cur.cursor.setAttribute('data-cursor', String(i));
    }
    function xLabel(i) {
      return spec.xLabel ? spec.xLabel(i) : ('block ' + (spec.heights && spec.heights[i] != null ? H.fmtInt(spec.heights[i]) : blocksAgo(n - 1 - i)));
    }
    function say(i) {
      var vals = [H.el('span', 'sui-text-hint', xLabel(i))];
      series.forEach(function (sr) {
        var row = H.el('span', 'gs-tip-row');
        row.appendChild(swatchOf(clsOf(sr)));
        row.appendChild(H.el('span', 'ops-val', finite(sr.values[i]) ? fmt(sr.values[i]) : '—'));
        if (sr.label) row.appendChild(H.el('span', 'sui-text-hint', sr.label));
        vals.push(row);
      });
      ro.set({ values: vals });
      ro.setAttribute('data-at', String(i));
    }
    function showAt(i) {
      i = Math.max(0, Math.min(n - 1, i));
      cur.at = i;
      cursorAt(i);
      ro.setAttribute('data-cursor', '');
      say(i);
    }
    // No cursor: the cursor rule goes and the readout reads now.
    function hide() {
      cur.at = null;
      if (cur.cursor && cur.cursor.parentNode) cur.cursor.parentNode.removeChild(cur.cursor);
      cur.cursor = null;
      ro.removeAttribute('data-cursor');
      say(n - 1);
      if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
    }
    draw(FIT[key] || DEFAULT_W);
    say(n - 1);

    // The plot's own width, once it is on the page, and whenever it changes.
    function fit() {
      if (!area.isConnected) { if (obs) obs.disconnect(); return; }
      var cw = area.clientWidth;
      if (!(cw > 0)) return;
      var want = Math.max(24, Math.floor(cw / PX));
      if (want !== cur.w) { FIT[key] = want; draw(want); }
    }
    var obs = typeof ResizeObserver === 'function' ? new ResizeObserver(fit) : null;
    if (obs) obs.observe(area);
    (window.requestAnimationFrame || setTimeout)(fit);

    function indexAt(clientX) {
      var r = (cur.ch ? cur.ch.el : area).getBoundingClientRect();
      if (!r.width) return n - 1;
      var f = Math.min(1, Math.max(0, (clientX - r.left) / r.width));
      return Math.min(n - 1, Math.floor(f * n));
    }

    /* The readout must not outlive the pointer.
     *
     * `pointerleave` covers the pointer crossing the plot's edge and is the
     * ordinary case — but it does NOT fire reliably when the pointer leaves
     * the WINDOW entirely (to another app, to another Structs window), and
     * the readout then sat on a live chart indefinitely, still showing the
     * reading from wherever the mouse happened to be. Reported 2026-09-11.
     *
     * So it also expires on its own. The timer is armed by pointer movement
     * ONLY, and restarts on each move: a hand still on the mouse keeps the
     * readout up, a hand that has gone loses it a moment later. Keyboard
     * focus deliberately arms nothing — that readout is dismissed by blur,
     * and a readout that went back to now while you were still tabbed into
     * the chart would be a different bug.
     */
    var idleTimer = null;
    function armIdle() {
      if (idleTimer) clearTimeout(idleTimer);
      var ms = Number(Board._gamestats && Board._gamestats.tipIdleMs);
      idleTimer = setTimeout(hide, ms > 0 ? ms : TIP_IDLE_MS);
    }
    plot.addEventListener('pointermove', function (e) { showAt(indexAt(e.clientX)); armIdle(); });
    plot.addEventListener('pointerleave', hide);
    // The kit's one key map for a time axis: ← → a bin, Esc leaves.
    K.keys(plot, { n: n, readout: ro, onMove: function (i) { showAt(i); }, onLeave: hide });
    plot.addEventListener('focus', function () { showAt(cur.at != null ? cur.at : n - 1); });
    plot.addEventListener('blur', hide);
    box._chart = { showAt: showAt, hide: hide, min: min, max: max, n: n, width: function () { return cur.w; } };
    return box;
  }

  /* One series, the old name: the test hooks and the block-tick path use it. */
  function sparkline(values, cls, opts) {
    var o = opts || {};
    return chart({ series: [{ values: values, cls: cls }], zero: o.zero, fmt: o.fmt, ticks: o.ticks });
  }

  /* A single ratio against a limit: a meter, filled from the same ramp. */
  function meter(label, part, whole, fmt) {
    var box = H.el('div', 'gs-meter');
    var cap = H.el('div', 'gs-meter-cap');
    cap.appendChild(H.el('span', 'fstat-l', label));
    var f = fmt || H.fmtInt;
    cap.appendChild(H.el('span', 'ops-val', (part == null || whole == null) ? '—' : f(part) + ' / ' + f(whole)));
    box.appendChild(cap);
    var track = H.el('div', 'gs-meter-track');
    var fill = H.el('div', 'gs-meter-fill');
    var pct = (part != null && whole > 0) ? Math.max(0, Math.min(100, part / whole * 100)) : 0;
    fill.style.width = pct.toFixed(1) + '%';
    fill.title = pct.toFixed(0) + '%';
    track.appendChild(fill);
    box.appendChild(track);
    return box;
  }

  /* Columns for a small ordered distribution (the battery levels), in kit
   * marks: each column's bar is as tall as its share of the largest (20
   * chart px at most), its value on the cap. A zero is a one-pixel floor in
   * the column's class; no reading is a one-pixel `no frames` floor, never a
   * bar. */
  var COL_W = 10, COL_H = 20;
  function columns(values, labels, cls) {
    var K = Kit();
    var fill = cls || 'v-fy';
    var box = H.el('div', 'gs-cols v-sui');
    var max = Math.max.apply(null, values.map(function (v) { return finite(v) ? v : 0; }).concat([1]));
    values.forEach(function (v, i) {
      var col = H.el('div', 'gs-col');
      col.appendChild(H.el('div', 'gs-col-v', finite(v) ? H.fmtInt(v) : '—'));
      if (K) {
        var bh = finite(v) ? Math.max(1, Math.round(v / max * COL_H)) : 1;
        var s = K.svg(document, COL_W, bh, { cls: 'gs-col-bar' });
        s.rect(0, 0, COL_W, bh, finite(v) ? fill : K.NO_FRAMES);
        col.appendChild(s.el);
      }
      col.appendChild(H.el('div', 'gs-col-l sui-text-hint', labels[i]));
      col.title = labels[i] + ': ' + (finite(v) ? H.fmtInt(v) : '—');
      box.appendChild(col);
    });
    return box;
  }

  /* Samples for one series, with NULL for "not known at that block".
   *
   * Was `Number(p[key]) || 0`, which turned every unknown into a hard zero —
   * and, incidentally, every genuine zero into one too, so the two were
   * indistinguishable. The producer now sends null for a total it has not
   * swept yet (see `opt_num` in game_stats.rs); this keeps the distinction
   * instead of collapsing it, and the sparkline breaks its line across it.
   */
  function seriesValues(key) {
    var s = (state.snap && state.snap.series) || [];
    return s.map(function (p) {
      if (p == null || p[key] == null) return null;
      var n = Number(p[key]);
      return isFinite(n) ? n : null;
    });
  }

  // ── Renderers ─────────────────────────────────────────────────────────────
  function num(v) { var n = Number(v); return isFinite(n) ? n : null; }

  // The whole header lives in one titled card, mirroring Diagnostics'
  // SYSTEM HEALTH container — a bare tile strip floating over the page read
  // as unfinished next to the carded sections below it.
  function universeCard(t) {
    var body = H.el('div');
    var strip = H.el('div', 'hstrip');
    strip.appendChild(H.statTile('Block', H.fmtInt(state.snap.block_height), null, 'ok'));
    strip.appendChild(H.statTile('Players', H.fmtInt(num(t.players)), 'sui-icon-players'));
    strip.appendChild(H.statTile('Guilds', H.fmtInt(num(t.guilds))));
    strip.appendChild(H.statTile(['Planets', 'complete / found'],
      H.fmtInt(num(t.planets_complete)) + ' / ' + H.fmtInt(num(t.planets_total))));
    strip.appendChild(H.statTile('Structs', H.fmtInt(num(t.structs_total)), 'sui-icon-deployed-structs'));
    // A bounded recent-window count: the all-time figure (96k and counting)
    // is history, not news.
    strip.appendChild(H.statTile(['Destroyed', 'last 24h'], H.fmtInt(num(t.destroyed_24h)), null,
      num(t.destroyed_24h) > 0 ? 'live' : 'muted'));
    strip.appendChild(H.statTile(['Fleets', 'away / total'],
      H.fmtInt(num(t.fleets_away)) + ' / ' + H.fmtInt(num(t.fleets_total))));
    strip.appendChild(H.statTile('Live Raids', H.fmtInt(num(t.raids_active)), 'icon-raid',
      num(t.raids_active) > 0 ? 'live' : null));
    strip.appendChild(H.statTile('Work Queue', H.fmtInt(num(t.work_queue)), 'icon-in-progress'));
    strip.appendChild(H.statTile(['Alpha Infused', 'all reactors'],
      H.fmtAlpha(num(t.total_alpha)), 'sui-icon-alpha-matter'));
    // Same grid-rollup numbers as the ENERGY GRID card — one source of truth,
    // and the same vocabulary: draw vs delivered, never draw+routed (which
    // double-counts the re-export leg and reads as an over-capacity grid).
    var gridCap = num(t.player_capacity);
    strip.appendChild(H.statTile(['Grid', 'draw / delivered'],
      gridCap == null ? '—'
        : H.fmtWatts(num(t.structs_draw) || 0) + ' / ' + H.fmtWatts(gridCap),
      'sui-icon-energy'));
    strip.appendChild(H.statTile(['Stored Ore', 'stealable'], H.fmtOre(num(t.stored_ore)), 'sui-icon-alpha-ore'));
    strip.appendChild(H.statTile(['Ore In Ground', 'unmined'], H.fmtOre(num(t.ground_ore)), null, 'muted'));
    body.appendChild(strip);
    // No sweep/refresh chatter up here — "sweeping"/"swept Xm ago" is engine
    // vocabulary, and a player reads it as something being wrong. Sections
    // that have no data yet say Loading…; a hit table cap gets one quiet
    // hint because an undercount presented as a total would be a lie.
    if (state.snap.truncated) {
      var hint = H.el('div', 'sui-text-hint', 'counts are still catching up to the full galaxy');
      hint.style.marginTop = '6px';
      body.appendChild(hint);
    }
    var c = H.card('UNIVERSE', body);
    c.id = 'gs-universe';
    c.style.marginBottom = '10px';
    return c;
  }

  function playersCard() {
    var body = H.el('div');
    var def = metricDef(state.metric.key);
    var toolbar = H.el('div');
    toolbar.style.cssText =
      'display:flex;justify-content:flex-end;margin-bottom:var(--spacing-md);';
    toolbar.appendChild(H.sortControl(
      METRICS.map(function (m) { return { key: m.key, label: m.label }; }),
      state.metric,
      renderNow
    ));
    body.appendChild(toolbar);
    var rows = (state.snap.players_top && state.snap.players_top[def.key]) || [];
    if (!rows.length) {
      body.appendChild(H.stateBlock('info', 'Loading…'));
    } else {
      var table = H.resultTable();
      // dir contract from sortControl: -1 = descending (rank 1 first).
      var ordered = state.metric.dir < 0 ? rows : rows.slice().reverse();
      ordered.forEach(function (r) {
        // A leaderboard is a list of PEOPLE. Who is actually around, and a
        // way to reach them, is what turns a table of rivals into something
        // you can act on — the same two affordances the roster carries, on
        // the same players. One shared card draws both (playercard.js).
        var attrs = r.pfp_attrs;
        if (attrs && typeof attrs !== 'string') attrs = JSON.stringify(attrs);
        table.appendChild(window.StructsPlayerCard.row({
          id: r.player_id,
          prefix: '#' + r.rank,
          name: r.username || r.player_id,
          presence: Board.presenceDot && Board.presenceDot(r.player_id),
          pfp: attrs,
          // The guild on its own line: tag first (short, what people say),
          // then the name, so neither crowds the id.
          guild: ((r.tag ? '[' + r.tag + '] ' : '') + (r.guild_name || '')).trim() || null,
          readings: [{ value: def.fmt(num(r.value)), icon: def.icon, title: def.label }],
        }, {
          // Watch their planet / follow their fleet when the row carries the
          // ids, then the two ways to reach them.
          actions: (Board.watchActions ? Board.watchActions(r) : [])
            .concat(Board.reachActions ? Board.reachActions(r) : []),
        }));
      });
      body.appendChild(table);
    }
    return H.card('BEST PLAYERS', body);
  }

  function guildsCard() {
    var body = H.el('div');
    var rows = state.snap.guilds || [];
    // Power figures join in from the heavy tier's grid rollup — the guild
    // rows themselves are fast-tier and deliberately carry none.
    var energyByGuild = {};
    (state.snap.guild_energy || []).forEach(function (e) { energyByGuild[e.guild_id] = e; });
    if (!rows.length) {
      body.appendChild(H.stateBlock('info', 'Loading…'));
    } else {
      // Guild ROWS (guildcard.js) — the same aligned line the player
      // leaderboard uses, rank first, in the same result-table container.
      var table = H.resultTable();
      rows.forEach(function (g, i) {
        var e = energyByGuild[g.guild_id];
        table.appendChild(window.StructsGuildCard.row({
          id: g.guild_id,
          prefix: '#' + (i + 1),
          name: g.name || null,
          tag: g.tag || null,
          logo: g.logo || null,
          readings: [
            { value: H.fmtInt(num(g.members)), icon: 'sui-icon-players', title: 'Members' },
            { value: H.fmtAlpha(num(g.alpha)), icon: 'sui-icon-alpha-matter', title: 'Alpha infused' },
            { value: e ? H.fmtWatts(num(e.capacity)) : '—', icon: 'sui-icon-energy', title: 'Capacity' },
            { value: H.fmtInt(num(g.planets_complete)), icon: 'sui-icon-md icon-planet', title: 'Planets' },
          ],
        }, {
          actions: Board.guildActions ? Board.guildActions(g) : [],
        }));
      });
      body.appendChild(table);
    }
    return H.card('BEST GUILDS', body);
  }

  /* Each trend is a chart spec over the per-block ring. `keys` names one
   * series per entry (a legend appears for two or more); `zero` pins the
   * floor for counts. The colours are the kit's fill classes (SUI's own
   * semantic tokens on this page), assigned in a fixed order and never
   * cycled: teal, lavender, amber, then red for danger. */
  var TEAL = 'v-fy', LAVENDER = 'v-fsc', AMBER = 'v-fw', RED = 'v-ft', HINT = 'v-fh';
  var TRENDS = [
    // Real transactions, from the block itself (null while nobody is looking).
    { label: 'chain transactions / block', zero: true, least: 4, keys: [{ key: 'chain_tx', cls: TEAL }] },
    { label: 'our transactions / block', zero: true, least: 4,
      keys: [{ key: 'our_tx', cls: TEAL, label: 'signed' }, { key: 'gate_cap', cls: HINT, label: 'gate cap' }] },
    { label: 'grass frames / block', zero: true, least: 4,
      keys: [{ key: 'frames_planet', cls: TEAL, label: 'planet' }, { key: 'frames_grid', cls: LAVENDER, label: 'grid' }, { key: 'frames_inventory', cls: AMBER, label: 'inventory' }] },
    { label: 'combat / block', zero: true, keys: [{ key: 'combat', cls: RED }] },
    { label: 'live raids', zero: true, keys: [{ key: 'raids', cls: AMBER }] },
    { label: 'alpha transfers / block', zero: true, keys: [{ key: 'transfers', cls: LAVENDER }] },
    // Steps between heavy sweeps rather than moving per block — still the
    // right place to see the galaxy powering up over an hour.
    { label: 'structs draw', keys: [{ key: 'draw', cls: LAVENDER }], fmt: function (v) { return H.fmtWatts(v); } },
  ];
  function trendChart(t) {
    return chart({
      series: t.keys.map(function (k) { return { values: seriesValues(k.key), cls: k.cls, label: k.label }; }),
      zero: t.zero, fmt: t.fmt, least: t.least,
      heights: ((state.snap && state.snap.series) || []).map(function (p) { return p && p.height; }),
    });
  }

  // ── The headline: is the galaxy alive? ──────────────────────────────────
  // One hero figure — players who acted in the last hour — read straight off
  // the perception snapshot's lastAction store, with the day, the roster and
  // the newcomers beside it, and the week's shape beneath.
  function livenessCard(t) {
    var body = H.el('div');
    var hero = H.el('div', 'gs-hero');
    var big = H.el('div', 'gs-hero-v', t.live_1h == null ? '—' : H.fmtInt(num(t.live_1h)));
    hero.appendChild(big);
    hero.appendChild(H.el('div', 'gs-hero-l', 'players acted in the last hour'));
    body.appendChild(hero);
    var ring = (state.snap && state.snap.liveness) || [];
    /* The players themselves, newest action first — the same inline person
     * line Comms draws for a player it names (playercard.js), so a face here
     * is the face everywhere. Each says how long ago it acted; a click goes
     * where the leaderboard's would: their planet, or a way to reach them. */
    var people = Array.isArray(t.live_players) ? t.live_players : [];
    if (people.length) body.appendChild(livePeople(people));
    /* The counts, in one quiet line under the people. Newcomers are the
     * highest player id now against the highest id back then, so they need a
     * sample from back then; until the hourly ring is a day deep the line
     * shows the same difference over the span it HAS — "last 3h". */
    var fresh = newcomers(t, ring);
    var counts = [
      H.fmtInt(num(t.live_24h)) + ' active today',
      H.fmtInt(num(t.players_known)) + ' known',
      (fresh.count == null ? '—' : H.fmtInt(fresh.count)) + ' new ' + fresh.span,
      (t.new_players_7d == null ? '—' : H.fmtInt(num(t.new_players_7d))) + ' new last 7 days',
    ];
    var line = H.el('div', 'gs-counts fstat-l', counts.join(' · '));
    line.id = 'gs-live-counts';
    body.appendChild(line);
    var line = H.el('div', 'gs-line');
    var cap = H.el('div', 'gs-cap');
    cap.appendChild(H.el('span', 'fstat-l', 'players active per hour — 7 days'));
    line.appendChild(cap);
    var ticks = [{ at: 0, text: '−7d' }, { at: 0.5, text: '−3.5d' }, { at: 1, text: 'now' }];
    if (ring.length < LIVENESS_MIN) {
      line.appendChild(chart({ series: [{ values: [] }] }));
    } else {
      // One axis: the per-day count is five times the per-hour one and would
      // squash it to a flat line; the tile above carries the day.
      line.appendChild(chart({
        series: [{ values: ring.map(function (r) { return num(r.live_1h); }), cls: TEAL }],
        zero: true, ticks: ticks, height: HERO_CHART_H,
        xLabel: function (i) { var r = ring[i]; return r && r.ts_ms ? new Date(r.ts_ms).toLocaleString() : ''; },
      }));
    }
    body.appendChild(line);
    var c = H.card('GALAXY LIVENESS', body);
    c.id = 'gs-liveness';
    c.style.marginBottom = 'var(--spacing-lg)';
    return c;
  }
  var LIVENESS_MIN = 2;
  var HERO_CHART_H = 88;
  function livePeople(people) {
    var box = H.el('div', 'gs-people');
    box.id = 'gs-live-people';
    people.forEach(function (r) {
      var attrs = r.pfp_attrs;
      if (attrs && typeof attrs !== 'string') attrs = JSON.stringify(attrs);
      var acts = (Board.watchActions ? Board.watchActions(r) : []).concat(Board.reachActions ? Board.reachActions(r) : []);
      var ago = window.StructsUnits.fmtDuration(num(r.ago_blocks) * 5.3, { zero: 'now' });
      var wrap = H.el('span', 'gs-person');
      wrap.appendChild(window.StructsPlayerCard.parts.personLine(
        { id: r.player_id, name: r.username || null, tag: r.tag || null, pfp: attrs },
        { title: (r.username || r.player_id) + (r.guild_name ? ' · ' + r.guild_name : '') + '\nacted ' + (ago === 'now' ? 'this block' : ago + ' ago'),
          onClick: acts.length ? function (ev) { acts[0].onClick(ev); } : null }));
      wrap.appendChild(H.el('span', 'gs-person-ago', ago === 'now' ? 'now' : ago));
      box.appendChild(wrap);
    });
    return box;
  }
  function newcomers(t, ring) {
    if (t.new_players_24h != null) return { count: num(t.new_players_24h), span: 'last 24h' };
    var first = ring.length ? ring[0] : null;
    var now = num(t.max_player_index), then = first ? num(first.max_index) : null;
    if (now == null || then == null || !first.ts_ms) return { count: null, span: 'last 24h' };
    var age = (Date.now() - num(first.ts_ms)) / 1000;
    if (age < 60) return { count: null, span: 'last 24h' };
    return { count: Math.max(0, now - then), span: 'last ' + window.StructsUnits.fmtDuration(age) };
  }

  function trendLine(label, node) {
    var line = H.el('div', 'gs-line');
    var cap = H.el('div', 'gs-cap');
    cap.appendChild(H.el('span', 'fstat-l', label));
    line.appendChild(cap);
    line.appendChild(node);
    return line;
  }
  var GRID_CSS = 'display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:0 var(--spacing-xl);align-items:start;';

  // ── Our engine: what this app is doing with the chain ──────────────────
  function engineCard(t) {
    var body = H.el('div');
    var grid = H.el('div'); grid.style.cssText = GRID_CSS;
    grid.appendChild(trendLine('proofs solved / block', chart({ series: [{ values: seriesValues('proofs'), cls: TEAL }], zero: true })));
    grid.appendChild(trendLine('proofs waiting for ripeness', chart({ series: [{ values: seriesValues('pool_pending'), cls: LAVENDER }], zero: true })));
    grid.appendChild(trendLine('proofs grinding', chart({ series: [{ values: seriesValues('pool_running'), cls: TEAL }], zero: true })));
    grid.appendChild(trendLine('signing queue depth', chart({ series: [{ values: seriesValues('gate_queued'), cls: AMBER, label: 'queued' }, { values: seriesValues('gate_in_flight'), cls: TEAL, label: 'in flight' }], zero: true })));
    body.appendChild(grid);
    // The roster's batteries: how many of OUR players sit at each of the
    // HUD's five charge levels (0 = spent this block).
    var levels = Array.isArray(t.charge_levels) ? t.charge_levels.map(num) : null;
    var bat = H.el('div', 'gs-line');
    var cap = H.el('div', 'gs-cap');
    cap.appendChild(H.el('span', 'fstat-l', 'our players by battery level'));
    bat.appendChild(cap);
    bat.appendChild(levels ? columns(levels, ['0', '1', '2', '3', '4', '5'], TEAL) : H.el('div', 'gs-chart-empty fstat-l', 'collecting…'));
    body.appendChild(bat);
    var c = H.card('OUR ENGINE', body);
    c.id = 'gs-engine';
    return c;
  }

  // ── Ore economy ────────────────────────────────────────────────────────
  function oreCard(t) {
    var body = H.el('div');
    var withOre = num(t.planets_with_ore), exhausted = num(t.planets_exhausted);
    body.appendChild(meter('planets with ore left', withOre, withOre != null && exhausted != null ? withOre + exhausted : null));
    var strip = H.el('div', 'hstrip gs-strip');
    strip.appendChild(H.statTile(['Rigs', 'mining'], H.fmtInt(num(t.rigs_mining)), 'icon-mine'));
    strip.appendChild(H.statTile(['Rigs', 'refining'], H.fmtInt(num(t.rigs_refining)), 'icon-refine'));
    strip.appendChild(H.statTile(['Stored Ore', 'stealable'], H.fmtOre(num(t.stored_ore)), 'sui-icon-alpha-ore'));
    body.appendChild(strip);
    body.appendChild(trendLine('ore cycles completing / block', chart({
      series: [{ values: seriesValues('mine_starts'), cls: TEAL, label: 'mine' }, { values: seriesValues('refine_starts'), cls: LAVENDER, label: 'refine' }],
      zero: true,
    })));
    var c = H.card('ORE ECONOMY', body);
    c.id = 'gs-ore';
    return c;
  }

  // ── Raid pressure ──────────────────────────────────────────────────────
  function raidCard(t) {
    var body = H.el('div');
    var strip = H.el('div', 'hstrip gs-strip');
    strip.appendChild(H.statTile(['Fleets', 'away'], H.fmtInt(num(t.fleets_away_now)), 'sui-icon-md icon-fleet-tile', num(t.fleets_away_now) > 0 ? 'live' : null));
    strip.appendChild(H.statTile(['Fleets', 'on station'], H.fmtInt(num(t.fleets_on_station))));
    strip.appendChild(H.statTile('Live Raids', H.fmtInt(num(t.raids_active)), 'icon-raid', num(t.raids_active) > 0 ? 'live' : null));
    var f = t.raid_funnel && typeof t.raid_funnel === 'object' ? t.raid_funnel : null;
    strip.appendChild(H.statTile(['Our funnel', 'scored → eligible'],
      f ? H.fmtInt(num(f.scored)) + ' → ' + H.fmtInt(num(f.eligible)) : '—', null, f && f.dispatching ? 'live' : 'muted'));
    if (f && f.top_gate && f.top_gate.gate) {
      strip.appendChild(H.statTile(['Top gate', String(f.top_gate.gate)], H.fmtInt(num(f.top_gate.count)), null, 'muted'));
    }
    body.appendChild(strip);
    body.appendChild(trendLine('raids armed / block', chart({ series: [{ values: seriesValues('raid_starts'), cls: RED }], zero: true })));
    var c = H.card('RAID PRESSURE', body);
    c.id = 'gs-raids';
    return c;
  }
  // 7-day hourly galaxy totals from the server's LOCF aggregate — history
  // that survives app restarts, unlike the per-block ring. Older guild APIs
  // don't serve it; the section simply doesn't render then.
  var HISTORY_SERIES = [
    { key: 'ore', label: 'stored ore — 7 days', cls: TEAL, fmt: function (v) { return H.fmtOre(v); } },
    { key: 'structs_load', label: 'structs draw — 7 days', cls: LAVENDER, fmt: function (v) { return H.fmtWatts(v); } },
  ];
  function historyValues(key) {
    var h = state.snap && state.snap.history;
    var rows = h && h[key];
    if (!rows || !rows.length) return [];
    // Rows are {bucket, sum, avg, population, samples}; sum is null before
    // the first observation — skip leading nulls, keep the line honest.
    var out = [];
    rows.forEach(function (r) {
      var v = num(r.sum);
      if (v == null && !out.length) return;   // before first observation
      out.push(v == null ? (out.length ? out[out.length - 1] : 0) : v);
    });
    return out;
  }
  function buildHistory(body) {
    HISTORY_SERIES.forEach(function (t) {
      var vals = historyValues(t.key);
      if (vals.length < 2) return;
      var ticks = [{ at: 0, text: '−7d' }, { at: 0.5, text: '−3.5d' }, { at: 1, text: 'now' }];
      body.appendChild(trendLine(t.label, chart({ series: [{ values: vals, cls: t.cls }], fmt: t.fmt, ticks: ticks })));
    });
  }
  function trendsCard() {
    var body = H.el('div', null);
    body.id = 'gs-trends';
    buildTrends(body);
    return H.card('TRENDS — LAST HOUR OF BLOCKS' +
      (state.snap && state.snap.history ? ' · LAST 7 DAYS' : ''), body);
  }
  function buildTrends(body) {
    body.innerHTML = '';
    /* Two columns where there is room.
     *
     * Five stacked charts at 56px each plus their captions came to 420px —
     * most of a short window, before a single leaderboard row. They are
     * ambient context, not the headline, so they share the width instead of
     * owning the height.
     */
    body.style.cssText = 'display:grid;'
      + 'grid-template-columns:repeat(auto-fit,minmax(320px,1fr));'
      + 'gap:0 var(--spacing-xl);align-items:start;';
    TRENDS.forEach(function (t) {
      body.appendChild(trendLine(t.label, trendChart(t)));
    });
    // The 7-day server aggregates render after the per-block hour: freshest
    // context first, the week's shape beneath it.
    buildHistory(body);
  }

  function render() {
    state.lastRender = Date.now();
    return H.renderInto('gamestats-body', function (host) {
      if (!state.snap) {
        host.appendChild(H.stateBlock('info', 'Contacting the stats engine…'));
        return;
      }
      if (state.snap.auth_ok === false) {
        host.appendChild(H.stateBlock('error',
          'The Guild API needs your game session — log in to Structs first, then this window recovers on its own.'));
        return;
      }
      var totals = state.snap.totals || {};
      host.appendChild(livenessCard(totals));
      host.appendChild(universeCard(totals));

      // Trends stretch the full row — the sparklines are the best thing on
      // the page and cramped in a half column. They also sit above the
      // leaderboards so the scroll path never threads through the boards'
      // inner scrollbars.
      host.appendChild(trendsCard());
      var ops = H.el('div');
      ops.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fit,minmax(420px,1fr));gap:var(--spacing-lg);align-items:start;margin-bottom:var(--spacing-lg);';
      ops.appendChild(engineCard(totals));
      // Ore and raids stack in the second column: three cards in two columns
      // otherwise leave the third alone under a tall engine card, beside a
      // hole the height of it.
      var side = H.el('div');
      side.style.cssText = 'display:flex;flex-direction:column;gap:var(--spacing-lg);min-width:0;';
      side.appendChild(oreCard(totals));
      side.appendChild(raidCard(totals));
      ops.appendChild(side);
      host.appendChild(ops);

      var cols = H.el('div');
        /* 560px, not 420. A leaderboard row is a portrait, a name and four stat
         tiles; at 420 the grid made two 470px columns and five guild rows
         wrapped their stats onto a second line (96px tall against 58). The
         breakpoint has to be the width a ROW needs, not a round number — this
         is measured, and it has no token because a column breakpoint is not
         spacing. */
    cols.style.cssText = 'display:grid;'
      + 'grid-template-columns:repeat(auto-fit,minmax(560px,1fr));'
      + 'gap:var(--spacing-lg);align-items:start;';
      cols.appendChild(playersCard());
      cols.appendChild(guildsCard());
      host.appendChild(cols);
    });
  }

  // Full repaints are throttled: block ticks land every ~5s and sweeps push on
  // top of them; one render per second is plenty for numbers this size.
  function renderSoon() {
    if (state.renderTimer) return;
    var wait = Math.max(0, 1000 - (Date.now() - state.lastRender));
    state.renderTimer = setTimeout(function () {
      state.renderTimer = null;
      render();
    }, wait);
  }
  function renderNow() {
    if (state.renderTimer) { clearTimeout(state.renderTimer); state.renderTimer = null; }
    render();
  }

  // Cheap in-place updates for the per-block tick — no full repaint.
  function bumpBlock(height) {
    if (!state.snap) return;
    if (height) state.snap.block_height = height;
    var host = document.getElementById('gamestats-body');
    if (!host) return;
    // The Block tile is the first tile of the UNIVERSE strip.
    var universe = host.querySelector('#gs-universe .fstat');
    if (universe) {
      var v = universe.querySelector('.fstat-v');
      if (v) v.textContent = H.fmtInt(state.snap.block_height);
    }
  }

  function pull() {
    // Who is around, alongside the snapshot rather than before it. The
    // leaderboard must render whether or not Comms is signed in, so presence
    // can only ever add a dot to a row that already exists.
    if (Board.ensurePresence) Board.ensurePresence(function () { renderSoon(); });
    return Board.T.core.invoke('mcp_game_stats_snapshot').then(function (snap) {
      state.snap = snap;
    }).catch(function () {});
  }

  // Listeners + first pull are deferred to the first onEnter: onBoot fires in
  // EVERY board-family window, and Team Ops should not pay for a page it only
  // reaches through a hand-typed hash.
  function ensureBoot() {
    // The boot is ONE promise, shared: a second caller (the Terminal mounts
    // several stats cards at once) waits for the same first pull instead of
    // resolving at once with no snapshot and drawing "contacting…".
    if (state.booting) return state.booting;
    state.booted = true;
    state.booting = bootOnce();
    return state.booting;
  }
  function bootOnce() {
    window.StructsEvents.listen('game-stats-update', function (e) {
      var p = e && e.payload;
      if (!p || !state.snap) return;
      if (p.tier === 'block') {
        if (p.point) {
          state.snap.series = state.snap.series || [];
          state.snap.series.push(p.point);
          if (state.snap.series.length > SERIES_CAP) state.snap.series.shift();
          var trends = document.getElementById('gs-trends');
          if (trends) buildTrends(trends);
        }
        bumpBlock(p.height);
        return;
      }
      if (p.tier === 'fast' || p.tier === 'slow' || p.tier === 'heavy') {
        if (p.snapshot) state.snap = p.snapshot;
        renderSoon();
        return;
      }
      if (p.tier === 'sweeping' || p.tier === 'idle') {
        state.snap.sweeping = p.tier === 'sweeping';
        // Auth recovering (or breaking) mid-session repaints; the sweep state
        // itself is deliberately not surfaced — engine vocabulary.
        if (p.tier === 'idle' && typeof p.auth_ok === 'boolean' && p.auth_ok !== state.snap.auth_ok) {
          state.snap.auth_ok = p.auth_ok;
          renderSoon();
        }
      }
    });
    // Height liveness even if a stats push is ever dropped: the raw block
    // tick travels the same relay this window already receives.
    window.StructsEvents.listen('grass-event', function (e) {
      var ev = e && e.payload;
      if (!ev || ev.category !== 'block') return;
      var h = ev.detail && Number(ev.detail.height);
      if (h) bumpBlock(h);
    });
    return pull();
  }

  function enter() {
    return ensureBoot().then(renderNow);
  }

  // Test hooks. The two functions that turn samples into a picture are where
  // a chart can lie without erroring, so they are asserted directly on inputs
  // the fixture cannot produce — an all-gap series, a lone island sample.
  Board._gamestats = { sparkline: sparkline, chart: chart, meter: meter, columns: columns, seriesValues: seriesValues, state: state,
    // Overridable so a test does not have to wait out the real delay.
    tipIdleMs: TIP_IDLE_MS,
    // The Terminal places these one at a time; each returns a finished card.
    ensureBoot: ensureBoot,
    cards: { liveness: livenessCard, universe: universeCard, trends: function () { return trendsCard(); }, engine: engineCard,
             ore: oreCard, raids: raidCard, players: function () { return playersCard(); }, guilds: function () { return guildsCard(); } },
  };

  Board.registerPage('gamestats', {
    onEnter: enter,
    // Safety-net convergence: re-pull the (local, cheap) snapshot in case a
    // push was missed. The real drive is the event stream above.
    refresh: function () { return state.booted ? pull().then(renderSoon) : Promise.resolve(); },
    cadenceMs: 30000,
  });

  // Late-registration self-heal. board.js defers init() with a 0ms timer and
  // trusts that it lands after every page script has parsed — but while the
  // parser is stalled FETCHING a later classic script, the event loop runs
  // timers, so route() can fire between board-pages.js and this file. When
  // that race is lost the page is already current with no renderer attached;
  // enter() is idempotent, so just run it now.
  if (Board.current === 'gamestats' && Board.T) enter();
})();
