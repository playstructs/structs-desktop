/* The glyph table (frontend/glyphs.js): r24 build item K2, V1 frame 1 note 4 and frame 2.
 *
 * One 5 × 5 glyph per outcome, the same glyph in every lane and every room. Shape says
 * kind and outcome; hue says side: teal ours, red theirs or a loss, grey (--off) when
 * nobody took anything (voided, left). The chain's attackerRetreated is ONE glyph, the
 * open square in grey, worded `left` for our fleet and `attacker left` for theirs. The
 * chain never emits a cancel, so there is no "called off" glyph.
 *
 * Spans are the bars along a time lane (V1 frame 1 note 12): no act · trouble (amber),
 * hours erased on us (solid red) and by us (a teal checker on the empty slot), and a
 * rule that was off (--off blinds).
 *
 * A glyph is data: five rows of five cells and a fill class from pixelkit.css (`.v-fy`
 * teal, `.v-ft` red, `.v-fo` grey, `.v-fh` hint, `.v-ftx` text). Every colour is the
 * class's token; nothing here names a colour.
 *
 *   StructsGlyphs.get(name)              {name, rows, fill, word}
 *   StructsGlyphs.cells(name)            [[x, y, w, h], …] one rect per row run
 *   StructsGlyphs.swatch(doc, name)      the 10 px legend mark (aria-hidden svg)
 *   StructsGlyphs.span(name)             {fill, draw(rect, x, y, w)} for a lane bar
 *   StructsGlyphs.spanSwatch(doc, name)  the 24 × 16 legend mark of a span
 *   StructsGlyphs.names / spanNames      every key, in legend order
 */
(function (root) {
  'use strict';
  if (root.StructsGlyphs) return;
  var SVGNS = 'http://www.w3.org/2000/svg';

  // name: [rows, fill, legend word]
  var TABLE = {
    landed: [['..#..', '.###.', '#####', '.###.', '..#..'], 'v-fy', 'landed'],
    landed_on_us: [['#####', '#####', '#####', '#####', '#####'], 'v-ft', 'landed'],
    defeated: [['..#..', '.#.#.', '#...#', '.#.#.', '..#..'], 'v-ft', 'defeated'],
    voided: [['..#..', '.....', '#...#', '.....', '..#..'], 'v-fo', 'voided'],
    left: [['#####', '#....', '#....', '#....', '#####'], 'v-fo', 'left'],
    attacker_left: [['#####', '#....', '#....', '#....', '#####'], 'v-fo', 'attacker left'],
    repelled: [['#####', '#...#', '#...#', '#...#', '#####'], 'v-fy', 'repelled'],
    their_act: [['#####', '#...#', '#...#', '#...#', '#####'], 'v-ft', 'their act'],
    hit: [['.....', '.....', '#####', '#####', '.....'], 'v-ft', 'hit'],
    lost: [['#...#', '.#.#.', '..#..', '.#.#.', '#...#'], 'v-ft', 'lost'],
    destroyed: [['#...#', '.#.#.', '..#..', '.#.#.', '#...#'], 'v-fy', 'destroyed'],
    building: [['..#..', '..#..', '##.##', '..#..', '..#..'], 'v-fy', 'rebuild started'],
    rebuilt: [['..#..', '..#..', '#####', '..#..', '..#..'], 'v-fy', 'rebuilt'],
    held: [['.#.#.', '.#.#.', '.#.#.', '.#.#.', '.#.#.'], 'v-fy', 'held'],
    agreement: [['.###.', '#####', '#####', '#####', '.###.'], 'v-fh', 'agreement'],
    member_moved: [['.#...', '..#..', '...#.', '..#..', '.#...'], 'v-ftx', 'moved'],
    other_guild_landed: [['..#..', '.###.', '##.##', '.###.', '..#..'], 'v-ftx', 'other guild landed'],
  };
  var NAMES = Object.keys(TABLE);

  function get(name) {
    var g = TABLE[name];
    return g ? { name: name, rows: g[0].slice(), fill: g[1], word: g[2] } : null;
  }
  // One rect per horizontal run of a row: the fewest rects that draw the glyph.
  function cells(name) {
    var g = TABLE[name];
    if (!g) return [];
    var out = [];
    g[0].forEach(function (row, y) {
      var x = 0;
      while (x < 5) {
        if (row.charAt(x) !== '#') { x++; continue; }
        var x0 = x;
        while (x < 5 && row.charAt(x) === '#') x++;
        out.push([x0, y, x - x0, 1]);
      }
    });
    return out;
  }

  function svgEl(doc, w, h, vw, vh, cls) {
    var s = doc.createElementNS(SVGNS, 'svg');
    s.setAttribute('class', 'v-svg ' + cls);
    s.setAttribute('width', String(w));
    s.setAttribute('height', String(h));
    s.setAttribute('viewBox', '0 0 ' + vw + ' ' + vh);
    s.setAttribute('shape-rendering', 'crispEdges');
    s.setAttribute('aria-hidden', 'true');
    s.setAttribute('focusable', 'false');
    return s;
  }
  function rect(s, x, y, w, h, cls) {
    var r = s.ownerDocument.createElementNS(SVGNS, 'rect');
    r.setAttribute('x', String(x)); r.setAttribute('y', String(y));
    r.setAttribute('width', String(w)); r.setAttribute('height', String(h));
    r.setAttribute('class', cls);
    s.appendChild(r);
    return r;
  }
  // The legend draws a glyph at 10 px (one cell = 2 CSS px); a lane draws it at 20 px.
  function swatch(doc, name) {
    var g = TABLE[name];
    var s = svgEl(doc || document, 10, 10, 5, 5, 'v-gl');
    if (g) cells(name).forEach(function (c) { rect(s, c[0], c[1], c[2], c[3], g[1]); });
    return s;
  }

  /* Span marks, drawn along a lane `h` chart px tall (4 by default): draw(r, x, y, w, h)
   * gets a rect callback r(x, y, w, h, fill) and returns how many rects it drew. */
  var SPANS = {
    trouble: { word: 'no act · trouble', draw: function (r, x, y, w, h) { r(x, y, w, h, 'v-fw'); return 1; } },
    erased_on_us: { word: 'erased on us · solid', draw: function (r, x, y, w, h) { r(x, y, w, h, 'v-ft'); return 1; } },
    // A teal checker on the empty slot, with a solid leading edge (the side of erased hours, not an actor).
    erased_by_us: { word: 'erased by us · checker', draw: function (r, x, y, w, h) {
      var n = 1;
      r(x, y, w, h, 'v-fs2');
      r(x, y, 1, h, 'v-fy'); n++;
      for (var yy = 0; yy < h - 1; yy++) {
        for (var xx = (yy % 2) ? 1 : 2; xx < w; xx += 2) { r(x + xx, y + yy, 1, 1, 'v-fy'); n++; }
      }
      return n;
    } },
    // --off blinds: a 1-pixel rule every 4 pixels, with a solid edge.
    rule_off: { word: 'rule off · blinds', draw: function (r, x, y, w, h) {
      var n = 1;
      r(x, y, 1, h, 'v-fo');
      for (var yy = 1; yy < h; yy += 4) { r(x + 1, y + yy, w - 1, 1, 'v-fo'); n++; }
      return n;
    } },
  };
  var SPAN_NAMES = Object.keys(SPANS);
  function span(name) { return SPANS[name] || null; }
  function spanSwatch(doc, name) {
    var sp = SPANS[name];
    var wide = name !== 'rule_off' && name !== 'trouble';
    var w = wide ? 12 : 8;
    var s = svgEl(doc || document, w * 2, 16, w, 8, 'v-sw' + (wide ? ' w' : ''));
    if (sp) {
      var r = function (x, y, ww, hh, cls) { rect(s, x, y, ww, hh, cls); };
      if (name === 'rule_off') sp.draw(r, 0, 0, 8, 8); else sp.draw(r, 0, 2, w, 4);
    }
    return s;
  }

  root.StructsGlyphs = {
    names: NAMES.slice(),
    spanNames: SPAN_NAMES.slice(),
    get: get,
    cells: cells,
    swatch: swatch,
    span: span,
    spanSwatch: spanSwatch,
  };
})(typeof window !== 'undefined' ? window : this);
