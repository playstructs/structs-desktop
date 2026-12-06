/* The pixel chart kit (frontend/pixelkit.js + pixelkit.css): r24 build items K1, K4, K6, K8.
 *
 * V1 (proposals/command-layer/boards/V1Viz.dc.html) is the spec, verbatim: every chart in
 * every room is built from these marks on one 2 px grid, in tokens, with its words in DOM.
 *
 * - A chart pixel is 2 CSS px. Marks are filled <rect>s only (an SVG with
 *   shape-rendering crispEdges): nothing smooth, nothing translucent, no second y-axis.
 *   A lighter tone is a 2 × 2 dither of two tokens. A wall or raster past 5,000 cells
 *   draws to a canvas with filled rectangles only (owner question 8's default).
 * - Every colour is a class from pixelkit.css (`.v-fy` → --you, `.v-ft` → --them, …), so
 *   `.hc` and forced-colors restyle a chart without a redraw. The canvas reads the same
 *   tokens with getComputedStyle at draw time.
 * - Text is DOM (`.v-lab` beside the plot, the readout row under the axis). A readout
 *   never floats over a plot.
 * - The layout and tick maths are written here; no third-party chart code (owner
 *   question 10's default).
 *
 * The API, in the order V1 introduces the parts:
 *   PixelKit.LADDER, bins(key, nowMs, tz)          the window ladder 1h · 8h · 24h · 7d · 30d, bins on the clock
 *   PixelKit.RAMPS, level(ramp, v)                 one ramp per metric (proofs, headroom)
 *   PixelKit.head(doc, o) / ladder(doc, o)         the chart card's head: title, age, scope word, ladder, Table, ⋯
 *   PixelKit.ladderTable(doc, o) / noRecord(doc)   rungs with their bins; a rung without data reads `no record yet`
 *   PixelKit.chart(doc, o)                         a `.v-ch`: the svg plus positioned DOM labels
 *   PixelKit.axis(o) / ticks(axis, o)              the time axis (bins, forecast, hour gutters) and thinned ticks
 *   drawStep · drawArea · drawRaster · drawLane · drawSpan · drawShot · drawGlyph · drawBars · drawGauge ·
 *   drawWall · drawBand · drawPost · drawLeak · drawGrid · drawNow · drawLeader   (the eight marks and their furniture)
 *   PixelKit.spark(doc, o)                         the one sparkline
 *   PixelKit.wallCanvas(doc, o)                    the wall past 5,000 cells
 *   PixelKit.readout(doc, o)                       the readout row under the axis (role=status, two lines reserved)
 *   PixelKit.legend(doc, o) / legendRamp / swatch  legend rows
 *   PixelKit.table(doc, o) / tableToggle(btn, …)   the Table toggle
 *   PixelKit.keys(el, o)                           the one key map for a time axis
 *   PixelKit.contest(root, on)                     [data-ctx=contest] parts: present only while a contest runs
 *   PixelKit.contrast(root, win)                   prefers-contrast / forced-colors → `.hc`
 *   PixelKit.reduced(win) / wipe(el) / blink(el)   motion, none under reduced motion
 */
(function (root) {
  'use strict';
  if (root.PixelKit) return;
  var SVGNS = 'http://www.w3.org/2000/svg';
  var PX = 2;
  var MIN = 60000, HOUR = 3600000, DAY = 86400000;
  var CANVAS_PAST = 5000;
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  // ── the window ladder (V1 frame 1 note 1) ────────────────────────────────
  var LADDER = [
    { key: '1h', ms: HOUR, bin: MIN, words: '1-minute bins' },
    { key: '8h', ms: 8 * HOUR, bin: 5 * MIN, words: '5-minute bins' },
    { key: '24h', ms: DAY, bin: 10 * MIN, words: '10-minute bins' },
    { key: '7d', ms: 7 * DAY, bin: HOUR, words: '1-hour bins' },
    { key: '30d', ms: 30 * DAY, bin: 6 * HOUR, words: '6-hour bins' },
  ];
  function rung(key) { for (var i = 0; i < LADDER.length; i++) if (LADDER[i].key === key) return LADDER[i]; return null; }
  function tzOf(t, tz) { return tz != null ? tz : new Date(t).getTimezoneOffset(); }
  /* Bins sit on the clock, so a window touches one bin more than its length ÷ the bin:
   * 24 h is 145 ten-minute bins, the first and the last partial. `tz` is minutes behind
   * UTC (Date#getTimezoneOffset); omitted, the machine's own. */
  function bins(key, nowMs, tz) {
    var r = rung(key);
    if (!r) return null;
    var off = tzOf(nowMs, tz) * MIN;
    var local = nowMs - off;
    var first = Math.floor((local - r.ms) / r.bin);
    var last = Math.floor(local / r.bin);
    return { key: r.key, bin: r.bin, start: first * r.bin + off, n: last - first + 1, now: nowMs, tz: tzOf(nowMs, tz) };
  }

  // ── ramps (V1 frame 1 note 4): one ramp table per metric, printed from one source ──
  var RAMPS = {
    proofs: { label: 'Proofs per 10 minutes', words: ['0', '1–4', '5–9', '10–19', '20+'], edges: [1, 5, 10, 20] },
    headroom: { label: 'Headroom per connection', words: ['dark', 'under 0.25KW', '0.25–0.5KW', '0.5–1KW', '1KW and up'], edges: [0, 0.25, 0.5, 1.0] },
  };
  // A count ramp in one hue: empty slot, dither, solid line-teal, dither, solid teal.
  var LEVEL_FILL = ['v-fs2', ['dither', 'v-fs2', 'v-fyl'], 'v-fyl', ['dither', 'v-fyl', 'v-fy'], 'v-fy'];
  // High contrast drops tone for height: 0, 3, 5, 8 or 10 of 10 pixels.
  var HC_HEIGHT = [0, 3, 5, 8, 10];
  /* level('proofs', n) → 0..4; level('headroom', kW) → 1..4 (dark is the cell's own flag).
   * An absent value is null, never level 0: absence draws as `no frames`. */
  function level(ramp, v) {
    if (v == null || typeof v !== 'number' || isNaN(v)) return null;
    var e = (RAMPS[ramp] || RAMPS.proofs).edges;
    if (ramp === 'headroom') return v < e[1] ? 1 : v < e[2] ? 2 : v < e[3] ? 3 : 4;
    return v < e[0] ? 0 : v < e[1] ? 1 : v < e[2] ? 2 : v < e[3] ? 3 : 4;
  }

  // ── DOM helpers ──────────────────────────────────────────────────────────
  function el(doc, tag, cls, text) {
    var n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = String(text);
    return n;
  }
  function put(n, parts) {
    (Array.isArray(parts) ? parts : [parts]).forEach(function (p) {
      if (p == null || p === false) return;
      n.appendChild(typeof p === 'object' && p.nodeType ? p : n.ownerDocument.createTextNode(String(p)));
    });
    return n;
  }

  // ── the svg: rects and the patterns they fill with ───────────────────────
  var patSeq = 0;
  function Svg(doc, w, h, o) {
    o = o || {};
    this.doc = doc;
    this.w = w; this.h = h;
    var s = doc.createElementNS(SVGNS, 'svg');
    s.setAttribute('class', 'v-svg' + (o.cls ? ' ' + o.cls : ''));
    s.setAttribute('width', String(w * PX));
    s.setAttribute('height', String(h * PX));
    s.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
    s.setAttribute('shape-rendering', 'crispEdges');
    if (o.label) { s.setAttribute('role', 'img'); s.setAttribute('aria-label', String(o.label)); }
    else { s.setAttribute('aria-hidden', 'true'); s.setAttribute('focusable', 'false'); }
    this.el = s;
    this.defs = null;
    this.pats = {};
    this.n = 0;
  }
  Svg.prototype._rect = function (parent, x, y, w, h, fill) {
    var r = this.doc.createElementNS(SVGNS, 'rect');
    r.setAttribute('x', String(x)); r.setAttribute('y', String(y));
    r.setAttribute('width', String(w)); r.setAttribute('height', String(h));
    if (/^url\(/.test(fill)) r.setAttribute('fill', fill); else r.setAttribute('class', fill);
    parent.appendChild(r);
    return r;
  };
  /* rect(x, y, w, h, fill): fill is a fill class ('v-fy') or a pattern spec
   * (['dither', a, b], ['hatch'], ['dots', cls, w, h, bg?], ['stripe', cls, bg]). */
  Svg.prototype.rect = function (x, y, w, h, fill) {
    if (!(w > 0) || !(h > 0)) return null;
    this.n++;
    return this._rect(this.el, x, y, w, h, this.fill(fill));
  };
  Svg.prototype.fill = function (spec) {
    if (typeof spec === 'string') return spec;
    var key = spec.join('|');
    if (this.pats[key]) return this.pats[key];
    if (!this.defs) { this.defs = this.doc.createElementNS(SVGNS, 'defs'); this.el.insertBefore(this.defs, this.el.firstChild); }
    var id = 'vk' + (++patSeq);
    var p = this.doc.createElementNS(SVGNS, 'pattern');
    p.setAttribute('id', id);
    p.setAttribute('patternUnits', 'userSpaceOnUse');
    var self = this, add = function (x, y, w, h, c) { self._rect(p, x, y, w, h, c); };
    var kind = spec[0], pw = 2, ph = 2;
    if (kind === 'dither') { add(0, 0, 2, 2, spec[1]); add(0, 0, 1, 1, spec[2]); add(1, 1, 1, 1, spec[2]); }
    else if (kind === 'hatch') { pw = 4; ph = 4; add(0, 0, 4, 4, 'v-fdp'); for (var i = 0; i < 4; i++) add(3 - i, i, 1, 1, 'v-fy'); }
    else if (kind === 'dots') { pw = spec[2]; ph = spec[3]; if (spec[4]) add(0, 0, pw, ph, spec[4]); add(0, 0, 1, 1, spec[1]); }
    else if (kind === 'stripe') { pw = 1; ph = 2; add(0, 0, 1, 2, spec[2] || 'v-fdp'); add(0, 0, 1, 1, spec[1]); }
    p.setAttribute('width', String(pw));
    p.setAttribute('height', String(ph));
    this.defs.appendChild(p);
    return (this.pats[key] = 'url(#' + id + ')');
  };
  function svg(doc, w, h, o) { return new Svg(doc, w, h, o); }
  function levelFill(lv, hc) { return lv == null ? NO_FRAMES : (hc ? (lv ? 'v-fy' : 'v-fdp') : LEVEL_FILL[lv]); }
  var NO_FRAMES = ['dither', 'v-fsf', 'v-fl2'];
  var FORECAST = ['hatch'];

  // ── a chart: the svg plus its DOM words, positioned in chart px ──────────
  /* chart(doc, {w, h, label}) → {el, svg, lab(content, x, y, cls)}. x, y are chart px;
   * cls carries the anchor (`r`, `c`, `m`, `rm`, `b`, `cb`) and the face (`xs hint`). */
  function chart(doc, o) {
    var box = el(doc, 'div', 'v-ch');
    box.style.width = (o.w * PX) + 'px';
    box.style.height = (o.h * PX) + 'px';
    var s = svg(doc, o.w, o.h, { label: o.label });
    box.appendChild(s.el);
    return {
      el: box, svg: s,
      lab: function (content, x, y, cls) {
        var l = el(doc, 'span', 'v-lab' + (cls ? ' ' + cls : ''));
        l.style.left = (x * PX) + 'px';
        l.style.top = (y * PX) + 'px';
        put(l, content);
        box.appendChild(l);
        return l;
      },
      node: function (n, x, y) { n.style.left = (x * PX) + 'px'; n.style.top = (y * PX) + 'px'; box.appendChild(n); return n; },
    };
  }
  function brk(doc, child) { var b = el(doc, 'div', 'v-brk'); b.appendChild(child); return b; }

  // ── the time axis ────────────────────────────────────────────────────────
  /* axis({start, bin, n, forecast, x0, col, gutter, tz}): `col` chart px per bin; with
   * `gutter` a 1-pixel gap opens before every bin that starts an hour (the raster). */
  function axis(o) {
    var a = {
      start: o.start, bin: o.bin, n: o.n, forecast: o.forecast || 0, x0: o.x0 || 0, col: o.col || 1,
      gutter: !!o.gutter, tz: o.tz, now: o.now,
    };
    a.tzMs = tzOf(o.start, o.tz) * MIN;
    a.perHour = Math.max(1, Math.round(HOUR / a.bin));
    a.onHour = function (i) { return ((a.start + i * a.bin - a.tzMs) % HOUR + HOUR) % HOUR === 0; };
    a.gaps = function (i) {
      if (!a.gutter) return 0;
      var g = 0;
      for (var k = 1; k <= i; k++) if (a.onHour(k)) g++;
      return g;
    };
    a.x = function (i) { return a.x0 + i * a.col + a.gaps(i); };
    a.total = a.n + a.forecast;
    a.width = a.x(a.total) - a.x0;
    a.binOf = function (t) { return Math.floor((t - a.start) / a.bin); };
    // A mark sits at its own minute, always.
    a.at = function (t) {
      var f = (t - a.start) / a.bin;
      var i = Math.floor(f);
      return Math.round(a.x(Math.max(0, i)) + (f - i) * a.col);
    };
    return a;
  }
  function two(n) { return (n < 10 ? '0' : '') + n; }
  function local(t, tz) { return new Date(t - tzOf(t, tz) * MIN); }
  function hhmm(t, tz) { var d = local(t, tz); return two(d.getUTCHours()) + ':' + two(d.getUTCMinutes()); }
  function dayWord(t, tz) { var d = local(t, tz); return MONTHS[d.getUTCMonth()] + ' ' + d.getUTCDate(); }
  /* Ticks thin by width (V1 frame 1 note 5): the step is the first of 1h · 3h · 6h · 12h
   * whose spacing is at least one label width + 8 px; no tick sits within a label of the
   * now label; a date rides on a tick only where the next tick is a full label away.
   * Returns [{x (chart px), text, t}] plus `.step` (hours) and `.now`. */
  function ticks(a, o) {
    o = o || {};
    var label = o.label || 44;
    var pxHour = (a.perHour * a.col + (a.gutter ? 1 : 0)) * PX;
    var steps = o.steps || [1, 3, 6, 12];
    var step = steps[steps.length - 1];
    for (var i = 0; i < steps.length; i++) if (steps[i] * pxHour >= label + 8) { step = steps[i]; break; }
    var out = [];
    var end = a.start + a.total * a.bin;
    var t0 = Math.ceil((a.start - a.tzMs) / (step * HOUR)) * step * HOUR + a.tzMs;
    var nowX = a.now != null ? a.at(a.now) : null;
    var dated = step * pxHour >= 2 * label + 8;
    for (var t = t0; t <= end; t += step * HOUR) {
      var x = a.at(t);
      if (x < a.x0 || x > a.x0 + a.width) continue;
      if (nowX != null && Math.abs(x - nowX) * PX < label + 8) continue;
      var txt = hhmm(t, a.tz);
      if (txt === '00:00' && dated) txt += ' ' + dayWord(t, a.tz);
      out.push({ x: x, t: t, text: txt });
    }
    out.step = step;
    out.now = nowX == null ? null : { x: nowX, text: hhmm(a.now, a.tz) };
    out.edge = dayWord(a.start, a.tz);
    return out;
  }

  // ── furniture: grid, now rule, leaders ───────────────────────────────────
  // Gutter rules: dotted horizontals at each value, a solid baseline, dotted verticals at ticks.
  function drawGrid(s, a, o) {
    var n = 0;
    (o.rows || []).forEach(function (y, k, all) {
      if (s.rect(a.x0, y, a.width, 1, k === all.length - 1 && o.base !== false ? 'v-fl2' : ['dots', 'v-fl2', 2, 1])) n++;
    });
    (o.ticks || []).forEach(function (t) { if (s.rect(t.x, o.top, 1, o.bottom - o.top + 1, ['dots', 'v-fl2', 1, 2])) n++; });
    return n;
  }
  // Now is a text-colour rule, 1 chart px (2 CSS px).
  function drawNow(s, x, y0, y1) { return s.rect(x, y0, 1, y1 - y0, 'v-ftx') ? 1 : 0; }
  // The cursor: a dotted hint rule at the bin the readout row holds (its words go there, never here).
  function drawCursor(s, x, y0, y1) { return s.rect(x, y0, 1, y1 - y0, ['dots', 'v-fh', 1, 2]) ? 1 : 0; }
  // A line end carries its value on a dotted leader (no legend hunt).
  function drawLeader(s, x0, x1, y) { return s.rect(x0, y, x1 - x0, 1, ['dots', 'v-fl', 2, 1]) ? 1 : 0; }

  // ── 1 · the stepped line ─────────────────────────────────────────────────
  /* drawStep(svg, axis, {top, bottom, min, max, values, cls, fill, dashed}): a 1-pixel run
   * per bin, a 1-pixel riser where the value changes. A null bin is a gap: the line
   * breaks and the bin is dithered across the pane; it never carries a value across.
   * fill 'sparse' lays ore's 1-in-4 fill down to zero. gaps:false breaks the line without
   * the dither, for a pane of several series that dithers only where none has a reading.
   * Returns {gaps, end, n}. */
  function drawStep(s, a, o) {
    var vals = o.values || [];
    var lo = o.min || 0, hi = o.max != null ? o.max : Math.max.apply(null, vals.filter(function (v) { return v != null; }).concat([1]));
    var top = o.top, bot = o.bottom;
    var cls = o.cls || 'v-fy';
    var y = function (v) { return bot - Math.round((Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo || 1) * (bot - top)); };
    var n0 = s.n, gaps = [], end = null;
    // gaps first, under the line
    var g0 = null;
    for (var i = 0; i <= vals.length; i++) {
      var miss = i < vals.length && vals[i] == null;
      if (miss && g0 == null) g0 = i;
      if (!miss && g0 != null) { if (o.gaps !== false) s.rect(a.x(g0), top, a.x(i) - a.x(g0), bot - top + 2, NO_FRAMES); gaps.push({ i0: g0, i1: i - 1 }); g0 = null; }
    }
    // sparse fill, one rect per run
    if (o.fill === 'sparse') {
      runs(vals, function (i0, i1, v) {
        var yy = y(v);
        if (yy < bot) s.rect(a.x(i0), yy + 1, a.x(i1 + 1) - a.x(i0), bot - yy, ['dots', 'v-fyl', 2, 2, 'v-fsf']);
      });
    }
    var prev = null;
    runs(vals, function (i0, i1, v, afterGap) {
      var yy = y(v), x0 = a.x(i0), x1 = a.x(i1 + 1);
      if (prev != null && !afterGap && prev !== yy) s.rect(x0, Math.min(prev, yy), 1, Math.abs(prev - yy) + 1, cls);
      if (o.dashed) { for (var x = x0; x < x1; x += 3) s.rect(x, yy, Math.min(2, x1 - x), 1, cls); }
      else s.rect(x0, yy, x1 - x0, 1, cls);
      prev = yy;
      end = { x: x1, y: yy, v: v };
    });
    return { gaps: gaps, end: end, n: s.n - n0, y: y };
  }
  // Runs of equal non-null values: fn(i0, i1, v, afterGap).
  function runs(vals, fn) {
    var i = 0, afterGap = false;
    while (i < vals.length) {
      if (vals[i] == null) { afterGap = true; i++; continue; }
      var j = i;
      while (j + 1 < vals.length && vals[j + 1] === vals[i]) j++;
      fn(i, j, vals[i], afterGap);
      afterGap = false;
      i = j + 1;
    }
  }

  // ── 2 · the stacked stepped area ─────────────────────────────────────────
  /* drawArea(svg, axis, {top, bottom, max, layers:[{values, fill}], line}): layers of one
   * side stay one hue and part by texture; the settled store sits at the bottom; the top
   * of the stack is a 1-pixel stepped line. */
  function drawArea(s, a, o) {
    var n0 = s.n, top = o.top, bot = o.bottom, hi = o.max || 1;
    var h = function (v) { return Math.round(v / hi * (bot - top)); };
    var len = 0;
    o.layers.forEach(function (L) { len = Math.max(len, L.values.length); });
    var base = [];
    for (var i = 0; i < len; i++) base.push(0);
    o.layers.forEach(function (L) {
      var tops = [];
      for (var k = 0; k < len; k++) {
        var v = L.values[k];
        tops.push(v == null ? null : base[k] + v);
      }
      var spans = [];
      for (var k2 = 0; k2 < len; k2++) spans.push(tops[k2] == null ? null : base[k2] + '|' + tops[k2]);
      runs(spans, function (i0, i1, key) {
        var p = key.split('|'), b = h(+p[0]), t = h(+p[1]);
        if (t > b) s.rect(a.x(i0), bot - t + 1, a.x(i1 + 1) - a.x(i0), t - b, L.fill);
      });
      for (var k3 = 0; k3 < len; k3++) if (tops[k3] != null) base[k3] = tops[k3];
    });
    if (o.line !== false) drawStep(s, a, { top: top, bottom: bot, min: 0, max: hi, values: base.map(function (v, k) { return o.layers.some(function (L) { return L.values[k] != null; }) ? v : null; }), cls: o.line || 'v-fy' });
    return s.n - n0;
  }

  // ── 3 · the raster (time × task, five levels) ────────────────────────────
  /* drawRaster(svg, axis, {top, rowH, rowGap, rows:[{counts}], ramp, forecast:[{row, i0, i1}], hc}):
   * one rect per run of equal level inside an hour (the axis's gutters part the hours).
   * Past bins draw their level (a null count is `no frames`); forecast bins are dark
   * slots, with the next wave hatched (striped in high contrast). Returns rects drawn. */
  function drawRaster(s, a, o) {
    var n0 = s.n, rowH = o.rowH || 10, gap = o.rowGap == null ? 2 : o.rowGap, hc = !!o.hc;
    var ramp = o.ramp || 'proofs';
    o.rows.forEach(function (row, r) {
      var y = o.top + r * (rowH + gap);
      var keys = [];
      for (var i = 0; i < a.total; i++) {
        if (i >= a.n) keys.push('F');
        else { var lv = level(ramp, row.counts[i]); keys.push(lv == null ? 'G' : String(lv)); }
      }
      // runs, broken at the hour gutters
      var i0 = 0;
      for (var k = 1; k <= keys.length; k++) {
        if (k === keys.length || keys[k] !== keys[i0] || (a.gutter && a.onHour(k))) {
          var x0 = a.x(i0), w = a.x(k) - (a.gutter && k < keys.length && a.onHour(k) ? 1 : 0) - x0;
          var key = keys[i0];
          if (key === 'F') s.rect(x0, y, w, rowH, 'v-fdp');
          else if (key === 'G') s.rect(x0, y, w, rowH, NO_FRAMES);
          else if (hc) {
            var lv2 = +key, hh = Math.round(HC_HEIGHT[lv2] / 10 * rowH);
            s.rect(x0, y, w, rowH, 'v-fdp');
            if (hh) s.rect(x0, y + rowH - hh, w, hh, 'v-fy');
          } else s.rect(x0, y, w, rowH, LEVEL_FILL[+key]);
          i0 = k;
        }
      }
    });
    (o.forecast || []).forEach(function (f) {
      var y = o.top + f.row * (rowH + gap);
      s.rect(a.x(f.i0), y, a.x(f.i1 + 1) - a.x(f.i0), rowH, hc ? ['stripe', 'v-fy', 'v-fdp'] : FORECAST);
    });
    return s.n - n0;
  }

  // ── 4 · markers (20 px marks on 24 px lanes, stacking, never shrinking) ──
  var MARK = 10;   // chart px: 20 CSS px
  var LANE = 12;   // chart px: 24 CSS px
  /* layoutLane(axis, marks) → placed [{mark, x, row}] and rows. One event is one mark;
   * marks of two events that would touch stack: the later one takes its lane's next row,
   * same minute, same size. Nothing shrinks, merges across events or slides. */
  function layoutLane(a, marks) {
    var placed = [], rows = 1;
    marks.slice().sort(function (p, q) { return p.t - q.t; }).forEach(function (m) {
      var x = a.at(m.t) - MARK / 2;
      var row = 0;
      for (;;) {
        var clash = placed.some(function (p) { return p.row === row && x < p.x + MARK + 1 && p.x < x + MARK + 1; });
        if (!clash) break;
        row++;
      }
      rows = Math.max(rows, row + 1);
      placed.push({ mark: m, x: x, row: row });
    });
    return { placed: placed, rows: rows };
  }
  function drawGlyph(s, name, x, y, scale) {
    var G = root.StructsGlyphs, k = scale || 2, n = 0;
    if (!G || !G.get(name)) return 0;
    var fill = G.get(name).fill;
    G.cells(name).forEach(function (c) { if (s.rect(x + c[0] * k, y + c[1] * k, c[2] * k, c[3] * k, fill)) n++; });
    return n;
  }
  /* drawLane(svg, axis, {top, marks:[{t, glyph}], line}) → {rows, height, placed:[{mark, x, y, row}]}. */
  function drawLane(s, a, o) {
    var L = layoutLane(a, o.marks || []);
    var out = [];
    L.placed.forEach(function (p) {
      var y = o.top + p.row * LANE + 1;
      drawGlyph(s, p.mark.glyph, p.x, y, 2);
      out.push({ mark: p.mark, x: p.x, y: y, row: p.row });
    });
    var height = L.rows * LANE;
    if (o.line !== false) s.rect(a.x0, o.top + height, a.width, 1, ['dots', 'v-fl2', 4, 1]);
    return { rows: L.rows, height: height, placed: out };
  }
  /* drawSpan(svg, axis, {top, t0, t1, kind, h}): a 4-pixel bar along the lane for as long as
   * it lasts (trouble · erased_on_us · erased_by_us · rule_off, StructsGlyphs.span). */
  function drawSpan(s, a, o) {
    var G = root.StructsGlyphs, sp = G && G.span(o.kind);
    if (!sp) return 0;
    var h = o.h || 4, x0 = o.x0 != null ? o.x0 : a.at(o.t0), x1 = o.x1 != null ? o.x1 : a.at(o.t1);
    var y = o.top + Math.round(((o.laneH || LANE) - h) / 2);
    return sp.draw(function (x, yy, w, hh, f) { s.rect(x, yy, w, hh, f); }, x0, y, Math.max(1, x1 - x0), h);
  }
  /* drawShot(svg, {x, top, h, ours, len, cls}): a swimlane tick. Ours rise from the floor,
   * theirs hang from the ceiling, so a duel reads as teeth. */
  function drawShot(s, o) {
    var len = o.len || Math.round(o.h / 2);
    return s.rect(o.x, o.ours ? o.top + o.h - len : o.top, 2, len, o.cls || (o.ours ? 'v-fy' : 'v-ft')) ? 1 : 0;
  }

  // ── 5 · paired bars, the gauge and the wall ──────────────────────────────
  /* drawBars(svg, {x, y, h, unit, segs:[{v, fill}]}) → the end x. One kW scale for in and
   * out: usable solid, kept by the substation a grey dither, unused a teal dither. */
  var BAR_FILL = { usable: 'v-fyl', share: 'v-fy', kept: ['dither', 'v-fsf', 'v-fl2'], unused: ['dither', 'v-fs2', 'v-fy'] };
  function drawBars(s, o) {
    var x = o.x;
    o.segs.forEach(function (g) {
      // Anything there gets at least one pixel: a small substation on a big one's scale still shows.
      var w = g.v > 0 ? Math.max(1, Math.round(g.v * o.unit)) : 0;
      s.rect(x, o.y, w, o.h || 6, BAR_FILL[g.fill] || g.fill);
      x += w;
    });
    return x;
  }
  function drawScale(s, o) {
    var n = 0;
    for (var v = 0; v <= o.max + 1e-9; v += o.step) if (s.rect(o.x + Math.round(v * o.unit), o.y, 1, 2, 'v-fl')) n++;
    return n;
  }
  // The per-connection gauge: share solid against the cap tick; a dark member's need in amber.
  function drawGauge(s, o) {
    var n0 = s.n, h = o.h || 6;
    s.rect(o.x, o.y, Math.round(o.max * o.unit), h, 'v-fs2');
    var capX = o.x + Math.round(o.cap * o.unit);
    var shareW = Math.round(Math.min(o.share, o.cap) * o.unit);
    s.rect(o.x, o.y, shareW, h, 'v-fy');
    if (o.share > o.cap) s.rect(capX, o.y, Math.round((o.share - o.cap) * o.unit), h, BAR_FILL.unused);
    if (o.need != null) s.rect(o.x + Math.round(o.need * o.unit), o.y - 2, 1, h + 4, 'v-fw');
    s.rect(capX, o.y - 3, 1, h + 6, 'v-ftx');
    return s.n - n0;
  }
  /* drawWall(svg, {x, y, cols, cell, gap, cells:[{level, dark, me, cursor}], hc}): one cell
   * per connection in connection order, so a cell never moves. Dark is amber: an amber
   * ring, a warm core and a diagonal through it, so it reads without hue. */
  function drawWall(s, o) {
    var n0 = s.n, c = o.cell || 6, g = o.gap == null ? 1 : o.gap, cols = o.cols || 12, hc = !!o.hc;
    o.cells.forEach(function (cell, i) {
      var x = o.x + (i % cols) * (c + g), y = o.y + Math.floor(i / cols) * (c + g);
      if (cell.dark) {
        s.rect(x, y, c, c, 'v-fw');
        if (c > 2) s.rect(x + 1, y + 1, c - 2, c - 2, 'v-fwb');
        for (var d = 1; d < c - 1; d++) s.rect(x + d, y + d, 1, 1, 'v-fw');
      } else if (hc) {
        var hh = Math.round(HC_HEIGHT[cell.level || 0] / 10 * c);
        s.rect(x, y, c, c, 'v-fdp');
        if (hh) s.rect(x, y + c - hh, c, hh, 'v-fy');
      } else s.rect(x, y, c, c, levelFill(cell.level == null ? null : cell.level));
      if (cell.me) s.rect(x, y + c, c, 1, 'v-ftx');
      if (cell.cursor) {
        s.rect(x - 1, y - 1, c + 2, 1, 'v-ftx'); s.rect(x - 1, y + c, c + 2, 1, 'v-ftx');
        s.rect(x - 1, y, 1, c, 'v-ftx'); s.rect(x + c, y, 1, c, 'v-ftx');
      }
    });
    return s.n - n0;
  }

  // ── 6 · flow bands ───────────────────────────────────────────────────────
  /* drawBand(svg, {x0, x1, xs, xe, y0, y1, w, fill}): a band runs flat at y0, crosses on a
   * straight pixel staircase between xs and xe (2-pixel steps), runs flat at y1. Stepped
   * rects, never a curve. */
  function drawBand(s, o) {
    var n0 = s.n, w = o.w;
    if (!(w > 0)) return 0;
    if (o.y0 === o.y1) { s.rect(o.x0, o.y0, o.x1 - o.x0, w, o.fill); return s.n - n0; }
    var xs = o.xs == null ? o.x0 : o.xs, xe = o.xe == null ? o.x1 : o.xe;
    s.rect(o.x0, o.y0, xs - o.x0, w, o.fill);
    var cols = Math.max(0, Math.floor((xe - xs) / 2));
    for (var k = 0; k < cols; k++) {
      var y = o.y0 + Math.round((o.y1 - o.y0) * (k + 1) / (cols + 1));
      s.rect(xs + k * 2, y, 2, w, o.fill);
    }
    s.rect(xs + cols * 2, o.y1, o.x1 - (xs + cols * 2), w, o.fill);
    return s.n - n0;
  }
  // The break post: two 1-pixel text-colour bars where the scale changes.
  function drawPost(s, o) { var n = 0; if (s.rect(o.x, o.y, 1, o.h, 'v-ftx')) n++; if (s.rect(o.x + 2, o.y, 1, o.h, 'v-ftx')) n++; return n; }
  // A leak is a red band only when it carries something: 0 lost draws nothing (its words go in hint).
  function drawLeak(s, o) {
    if (!(o.amount > 0) || !(o.w > 0)) return 0;
    return drawBand(s, { x0: o.x0, x1: o.x1, xs: o.xs, xe: o.xe, y0: o.y0, y1: o.y1, w: o.w, fill: 'v-ft' });
  }

  // ── the spark ────────────────────────────────────────────────────────────
  function spark(doc, o) {
    var w = o.w || 148, h = o.h || 22;
    var s = svg(doc, w, h, { label: o.label });
    var vals = o.values || [];
    var a = axis({ start: 0, bin: 1, n: vals.length, x0: 0, col: w / Math.max(1, vals.length) });
    a.x = function (i) { return Math.round(i * w / Math.max(1, vals.length)); };
    var fin = vals.filter(function (v) { return v != null; });
    var lo = o.min != null ? o.min : Math.min.apply(null, fin.concat([0]));
    var hi = o.max != null ? o.max : Math.max.apply(null, fin.concat([1]));
    if (o.zero !== false && lo < 0 && hi > 0) s.rect(0, h - 2 - Math.round((0 - lo) / (hi - lo) * (h - 4)), w, 1, ['dots', 'v-fl2', 2, 1]);
    drawStep(s, a, { top: 1, bottom: h - 2, min: lo, max: hi, values: vals, cls: o.cls || 'v-fy' });
    return s.el;
  }

  // ── the wall past 5,000 cells: a canvas, filled rectangles only ──────────
  var TOKEN = {
    'v-fy': '--you', 'v-fyh': '--you-hi', 'v-fyl': '--you-line', 'v-fyb': '--you-body', 'v-ft': '--them', 'v-ftb': '--them-body',
    'v-fw': '--warn', 'v-fwb': '--warn-body', 'v-ftx': '--text', 'v-fh': '--hint', 'v-fo': '--off', 'v-fl': '--line',
    'v-fl2': '--line2', 'v-fs2': '--surf2', 'v-fsf': '--surf', 'v-fdp': '--deep', 'v-fsc': '--sec',
  };
  /* wallCanvas(doc, {cells, cols, cell, gap, host}): the same cells as drawWall, on a canvas
   * whose backing is CSS size ÷ 2, upscaled pixelated. Colours are the tokens, read from
   * `host` (or the document element) with getComputedStyle when it draws. */
  function wallCanvas(doc, o) {
    var c = o.cell || 4, g = o.gap == null ? 1 : o.gap, cols = o.cols || 64;
    var rowsN = Math.ceil(o.cells.length / cols);
    var w = cols * (c + g), h = rowsN * (c + g);
    var cv = el(doc, 'canvas', 'v-cnv');
    cv.width = w; cv.height = h;
    cv.style.width = (w * PX) + 'px'; cv.style.height = (h * PX) + 'px';
    cv.setAttribute('role', 'img');
    if (o.label) cv.setAttribute('aria-label', String(o.label));
    var ctx = cv.getContext ? (function () { try { return cv.getContext('2d'); } catch (e) { return null; } })() : null;
    if (!ctx) return cv;
    var win = doc.defaultView, host = o.host || doc.documentElement;
    var cs = win && win.getComputedStyle ? win.getComputedStyle(host) : null;
    var colour = function (cls) { return cs ? String(cs.getPropertyValue(TOKEN[cls] || '--text')).trim() : ''; };
    var paint = function (x, y, ww, hh, fill) {
      if (typeof fill === 'string') { ctx.fillStyle = colour(fill); ctx.fillRect(x, y, ww, hh); return; }
      // a dither, pixel by pixel: background, then the diagonal
      ctx.fillStyle = colour(fill[1]); ctx.fillRect(x, y, ww, hh);
      ctx.fillStyle = colour(fill[2]);
      for (var yy = 0; yy < hh; yy++) for (var xx = (yy % 2); xx < ww; xx += 2) ctx.fillRect(x + xx, y + yy, 1, 1);
    };
    o.cells.forEach(function (cell, i) {
      var x = (i % cols) * (c + g), y = Math.floor(i / cols) * (c + g);
      if (cell.dark) {
        paint(x, y, c, c, 'v-fw');
        if (c > 2) paint(x + 1, y + 1, c - 2, c - 2, 'v-fwb');
        for (var d = 1; d < c - 1; d++) paint(x + d, y + d, 1, 1, 'v-fw');
      } else paint(x, y, c, c, levelFill(cell.level == null ? null : cell.level));
    });
    return cv;
  }
  // The wall in whichever medium its size calls for.
  function wall(doc, o) {
    if (o.cells.length > CANVAS_PAST) return wallCanvas(doc, o);
    var c = o.cell || 6, g = o.gap == null ? 1 : o.gap, cols = o.cols || 12;
    var rowsN = Math.ceil(o.cells.length / cols);
    var s = svg(doc, cols * (c + g) + 1, rowsN * (c + g) + 1, { label: o.label });
    drawWall(s, { x: 1, y: 1, cols: cols, cell: c, gap: g, cells: o.cells, hc: o.hc });
    return s.el;
  }

  // ── the head, the ladder, the scope word ─────────────────────────────────
  /* ladder(doc, {on, missing, onPick}): every chart offers the whole ladder; a rung
   * without data stays, its state in player words (`no record yet`). */
  function ladder(doc, o) {
    o = o || {};
    var miss = o.missing || [];
    var seg = el(doc, 'div', 'seg sm');
    seg.setAttribute('role', 'radiogroup');
    seg.setAttribute('aria-label', 'Window');
    var btns = LADDER.map(function (r) {
      var b = el(doc, 'button', r.key === (o.on || '24h') ? 'on' : null, r.key);
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', r.key === (o.on || '24h') ? 'true' : 'false');
      b.setAttribute('data-rung', r.key);
      if (miss.indexOf(r.key) >= 0) { b.setAttribute('data-norecord', ''); b.setAttribute('aria-label', r.key + ', no record yet'); }
      b.addEventListener('click', function () { pick(r.key); });
      seg.appendChild(b);
      return b;
    });
    function pick(key) {
      btns.forEach(function (b) {
        var on = b.getAttribute('data-rung') === key;
        b.classList.toggle('on', on);
        b.setAttribute('aria-checked', on ? 'true' : 'false');
        b.tabIndex = on ? 0 : -1;
      });
      if (o.onPick) o.onPick(key, miss.indexOf(key) >= 0);
    }
    seg.addEventListener('keydown', function (e) {
      var k = e.key, i = btns.findIndex(function (b) { return b.classList.contains('on'); });
      var step = k === 'ArrowRight' || k === 'ArrowDown' ? 1 : k === 'ArrowLeft' || k === 'ArrowUp' ? -1 : 0;
      if (!step) return;
      e.preventDefault();
      var j = (i + step + btns.length) % btns.length;
      pick(btns[j].getAttribute('data-rung'));
      btns[j].focus();
    });
    btns.forEach(function (b) { b.tabIndex = b.classList.contains('on') ? 0 : -1; });
    seg.pick = pick;
    return seg;
  }
  // The ladder's rungs in words: bins and their count; a rung without data says so.
  function ladderTable(doc, o) {
    o = o || {};
    var dl = el(doc, 'dl', 'kv v-kv');
    var notes = o.notes || {};
    LADDER.forEach(function (r) {
      var n = Math.floor(r.ms / r.bin) + 1;
      dl.appendChild(el(doc, 'dt', null, r.key));
      var dd = el(doc, 'dd', null, r.words + ' · ' + n + (notes[r.key] ? ' · ' + notes[r.key] : ''));
      if ((o.missing || []).indexOf(r.key) >= 0) put(dd, [' · ', noRecord(doc)]);
      dl.appendChild(dd);
    });
    return dl;
  }
  function noRecord(doc, since) { return el(doc, 'span', 'hint', since ? 'no record before ' + since : 'no record yet'); }
  /* head(doc, {title, age, scope, ladder:{on, missing, onPick}|false, table, more}): every
   * chart card's head. The scope is the strip's one SCOPE ▾ read as a word, never a
   * control on the card. */
  function head(doc, o) {
    var h = el(doc, 'div', 'pnl-h');
    var t = put(el(doc, 'h2', 't'), o.title);
    h.appendChild(t);
    if (o.age != null) h.appendChild(el(doc, 'span', 'xs hint', o.age));
    if (o.scope) { var sw = el(doc, 'span', 'v-scw xs'); sw.appendChild(el(doc, 'span', 'hint', 'Scope')); put(sw, ' ' + o.scope); h.appendChild(sw); }
    h.appendChild(el(doc, 'span', 'grow'));
    if (o.ladder) h.appendChild(ladder(doc, o.ladder));
    if (o.table !== false) { var tb = el(doc, 'button', 'lb', 'Table'); tb.type = 'button'; tb.setAttribute('aria-pressed', 'false'); h.appendChild(tb); }
    if (o.more !== false) {
      var m = el(doc, 'button', 'door more', '⋯');
      m.type = 'button';
      m.setAttribute('aria-haspopup', 'menu');
      m.setAttribute('aria-label', (t.textContent || '') + ', more');
      h.appendChild(m);
    }
    return h;
  }

  // ── the readout row under the axis ───────────────────────────────────────
  /* readout(doc, {id, w}) → the row: role=status, polite, two lines reserved so nothing
   * moves. .set({line, values}) puts a marker's feed line (a node) and the values at the
   * cursor; with no cursor the caller sets now. */
  function readout(doc, o) {
    o = o || {};
    var r = el(doc, 'div', 'v-tip st');
    r.setAttribute('role', 'status');
    r.setAttribute('aria-live', 'polite');
    if (o.id) r.id = o.id;
    if (o.w) r.style.width = (o.w * PX) + 'px';
    var vals = el(doc, 'div', 'v-tipv xs');
    r.appendChild(vals);
    r.set = function (x) {
      x = x || {};
      var old = r.querySelector(':scope > .fl');
      if (old) r.removeChild(old);
      if (x.line) r.insertBefore(x.line, vals);
      vals.textContent = '';
      (x.values || []).forEach(function (v) { vals.appendChild(typeof v === 'object' && v.nodeType ? v : put(el(doc, 'span'), v)); });
      return r;
    };
    if (o.values || o.line) r.set(o);
    return r;
  }
  // `label <b class="v-n">value</b>` for a readout value.
  function kv(doc, label, value, tail) {
    var s = el(doc, 'span');
    // A ladder unit sits tight on its number ("1.8KW"); any other tail keeps its space.
    var tight = tail && root.StructsUnits && root.StructsUnits.isLadderUnit(tail);
    put(s, [label ? label + ' ' : '', el(doc, 'b', 'v-n', value), tail ? (tight ? '' : ' ') + tail : '']);
    return s;
  }

  // ── legends ──────────────────────────────────────────────────────────────
  /* swatch(doc, draw, wide): a 16 px legend mark (24 px wide); draw(svg) fills its 8 × 8
   * (12 × 8) chart px. */
  function swatch(doc, draw, wide) {
    var w = wide ? 12 : 8;
    var s = svg(doc, w, 8, { cls: 'v-sw' + (wide ? ' w' : '') });
    draw(s);
    return s.el;
  }
  function levelSwatch(doc, lv, hc) {
    return swatch(doc, function (s) {
      if (hc) { s.rect(0, 0, 8, 8, 'v-fdp'); var hh = [0, 2, 4, 6, 8][lv]; if (hh) s.rect(0, 8 - hh, 8, hh, 'v-fy'); }
      else s.rect(0, 0, 8, 8, LEVEL_FILL[lv]);
    });
  }
  function darkSwatch(doc) {
    return swatch(doc, function (s) { s.rect(0, 0, 8, 8, 'v-fw'); s.rect(1, 1, 6, 6, 'v-fwb'); for (var d = 1; d < 7; d++) s.rect(d, d, 1, 1, 'v-fw'); });
  }
  /* legend(doc, {label, aria, items:[{mark, word}]}): a mark, then its words. */
  function legend(doc, o) {
    var lg = el(doc, 'div', 'v-lg');
    lg.setAttribute('role', 'list');
    if (o.aria || o.label) lg.setAttribute('aria-label', o.aria || o.label);
    if (o.label) lg.appendChild(el(doc, 'span', 'xs hint', o.label));
    (o.items || []).forEach(function (it) {
      if (it.head) { lg.appendChild(el(doc, 'span', 'xs hint', it.head)); return; }
      var li = el(doc, 'span');
      li.setAttribute('role', 'listitem');
      if (it.mark) li.appendChild(it.mark);
      put(li, it.word);
      lg.appendChild(li);
    });
    return lg;
  }
  /* legendRamp(doc, 'proofs'|'headroom', {hc, extra}) → the ramp's five steps, one source. */
  function legendRamp(doc, ramp, o) {
    o = o || {};
    var R = RAMPS[ramp];
    var items = R.words.map(function (w, i) {
      if (ramp === 'headroom' && i === 0) return { mark: darkSwatch(doc), word: o.darkWord || w };
      return { mark: levelSwatch(doc, i, o.hc), word: w };
    });
    if (o.hc && ramp === 'proofs') items.push({ mark: darkSwatch(doc), word: 'dark' });
    return legend(doc, { label: o.label || (o.hc ? 'High contrast: height, not tone' : R.label), aria: o.aria || R.label, items: items.concat(o.extra || []) });
  }

  // ── the Table toggle ─────────────────────────────────────────────────────
  function table(doc, o) {
    var t = el(doc, 'table', 'tbl v-table');
    if (o.caption) t.appendChild(el(doc, 'caption', null, o.caption));
    var hr = t.appendChild(el(doc, 'thead')).appendChild(el(doc, 'tr'));
    o.cols.forEach(function (c) { var th = el(doc, 'th', null, c); th.setAttribute('scope', 'col'); hr.appendChild(th); });
    var tb = t.appendChild(el(doc, 'tbody'));
    o.rows.forEach(function (row) {
      var tr = tb.appendChild(el(doc, 'tr'));
      row.forEach(function (v) { tr.appendChild(el(doc, 'td', null, v == null ? '' : v)); });
    });
    return t;
  }
  // The head's Table button swaps the chart for its table (aria-pressed).
  function tableToggle(btn, chartEl, tableEl) {
    tableEl.hidden = true;
    btn.addEventListener('click', function () {
      var on = btn.getAttribute('aria-pressed') !== 'true';
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      chartEl.hidden = on;
      tableEl.hidden = !on;
    });
  }

  // ── the one key map for a time axis (V1 frame 1 note 8) ──────────────────
  /* keys(el, {n, perHour, lanes, readout, onMove(i, lane), onPin(on), onOpen(i, lane), onLeave}):
   * ← → one bin (⇧ one hour), ↑ ↓ lane, Enter pins the readout, ⇧Enter opens the object
   * under the cursor, Esc unpins, then leaves the chart. On a mirrored axis ← moves forward. */
  function keys(node, o) {
    var st = { i: o.i == null ? o.n - 1 : o.i, lane: 0, pinned: false };
    node.tabIndex = 0;
    node.setAttribute('role', 'group');
    if (o.readout && o.readout.id) node.setAttribute('aria-describedby', o.readout.id);
    node.addEventListener('keydown', function (e) {
      var rtl = node.closest && node.closest('[dir="rtl"]');
      var k = e.key, d = 0;
      if (k === 'ArrowRight') d = 1; else if (k === 'ArrowLeft') d = -1;
      if (d) {
        if (rtl) d = -d;
        st.i = Math.max(0, Math.min(o.n - 1, st.i + d * (e.shiftKey ? (o.perHour || 6) : 1)));
        e.preventDefault();
        if (o.onMove) o.onMove(st.i, st.lane);
        return;
      }
      if (k === 'ArrowUp' || k === 'ArrowDown') {
        st.lane = Math.max(0, Math.min((o.lanes || 1) - 1, st.lane + (k === 'ArrowDown' ? 1 : -1)));
        e.preventDefault();
        if (o.onMove) o.onMove(st.i, st.lane);
        return;
      }
      if (k === 'Enter') {
        e.preventDefault();
        if (e.shiftKey) { if (o.onOpen) o.onOpen(st.i, st.lane); return; }
        st.pinned = true;
        if (o.onPin) o.onPin(true);
        return;
      }
      if (k === 'Escape') {
        if (st.pinned) { st.pinned = false; if (o.onPin) o.onPin(false); e.preventDefault(); return; }
        if (o.onLeave) o.onLeave();
        if (node.blur) node.blur();
      }
    });
    return st;
  }

  // ── contest parts: present only while a contest runs (K4) ────────────────
  /* contest(root, on): `[data-ctx="contest"]` parts leave the DOM when no contest runs and
   * come back where they were when one does; a grid declared with data-v-tracks (a JSON
   * list of {size, ctx}) drops its contest tracks, so the layout closes up with no empty
   * column and no placeholder. */
  function contest(rootEl, on) {
    var doc = rootEl.ownerDocument;
    rootEl.classList.toggle('no-contest', !on);
    if (!on) {
      Array.prototype.slice.call(rootEl.querySelectorAll('[data-ctx="contest"]')).forEach(function (n) {
        var mark = doc.createComment('ctx:contest');
        mark.__vctx = n;
        n.parentNode.replaceChild(mark, n);
      });
    } else {
      var walker = doc.createTreeWalker(rootEl, 128 /* NodeFilter.SHOW_COMMENT */);
      var marks = [];
      while (walker.nextNode()) if (walker.currentNode.__vctx) marks.push(walker.currentNode);
      marks.forEach(function (m) { m.parentNode.replaceChild(m.__vctx, m); });
    }
    var grids = Array.prototype.slice.call(rootEl.querySelectorAll('[data-v-tracks]'));
    if (rootEl.hasAttribute && rootEl.hasAttribute('data-v-tracks')) grids.unshift(rootEl);
    grids.forEach(function (g) {
      var tracks = [];
      try { tracks = JSON.parse(g.getAttribute('data-v-tracks')) || []; } catch (e) { tracks = []; }
      g.style.gridTemplateColumns = tracks.filter(function (t) { return on || t.ctx !== 'contest'; }).map(function (t) { return t.size; }).join(' ');
    });
    return rootEl;
  }

  // ── accessibility modes (K8) ─────────────────────────────────────────────
  function mq(win, q) { return !!(win && win.matchMedia && win.matchMedia(q).matches); }
  /* contrast(root, win): Increase contrast (prefers-contrast: more) or forced colours puts
   * the `.hc` tokens on the root, and follows the setting while the window lives. */
  function contrast(rootEl, win) {
    win = win || rootEl.ownerDocument.defaultView;
    var apply = function () { rootEl.classList.toggle('hc', mq(win, '(prefers-contrast: more)') || mq(win, '(forced-colors: active)')); };
    apply();
    ['(prefers-contrast: more)', '(forced-colors: active)'].forEach(function (q) {
      var m = win && win.matchMedia ? win.matchMedia(q) : null;
      if (m && m.addEventListener) m.addEventListener('change', apply);
    });
    return rootEl.classList.contains('hc');
  }
  function reduced(win) { return mq(win || root, '(prefers-reduced-motion: reduce)'); }
  // Data wipes in column by column; a hovered series blinks twice. Neither under reduced motion.
  function wipe(node) { if (!reduced(node.ownerDocument.defaultView)) node.classList.add('v-wipe'); return node; }
  function blink(node) {
    if (reduced(node.ownerDocument.defaultView)) return node;
    node.classList.remove('v-blink');
    void node.offsetWidth;
    node.classList.add('v-blink');
    return node;
  }

  root.PixelKit = {
    PX: PX, MARK: MARK, LANE: LANE, CANVAS_PAST: CANVAS_PAST,
    LADDER: LADDER, RAMPS: RAMPS, LEVEL_FILL: LEVEL_FILL, HC_HEIGHT: HC_HEIGHT, NO_FRAMES: NO_FRAMES, FORECAST: FORECAST, TOKEN: TOKEN,
    rung: rung, bins: bins, level: level, levelFill: levelFill,
    svg: svg, chart: chart, brk: brk, axis: axis, ticks: ticks, hhmm: hhmm, dayWord: dayWord,
    drawGrid: drawGrid, drawNow: drawNow, drawCursor: drawCursor, drawLeader: drawLeader,
    drawStep: drawStep, drawArea: drawArea, drawRaster: drawRaster,
    layoutLane: layoutLane, drawLane: drawLane, drawGlyph: drawGlyph, drawSpan: drawSpan, drawShot: drawShot,
    drawBars: drawBars, drawScale: drawScale, drawGauge: drawGauge, drawWall: drawWall,
    drawBand: drawBand, drawPost: drawPost, drawLeak: drawLeak,
    spark: spark, wall: wall, wallCanvas: wallCanvas,
    head: head, ladder: ladder, ladderTable: ladderTable, noRecord: noRecord,
    readout: readout, kv: kv, legend: legend, legendRamp: legendRamp, swatch: swatch, levelSwatch: levelSwatch, darkSwatch: darkSwatch,
    table: table, tableToggle: tableToggle, keys: keys,
    contest: contest, contrast: contrast, reduced: reduced, wipe: wipe, blink: blink,
  };
})(typeof window !== 'undefined' ? window : this);
