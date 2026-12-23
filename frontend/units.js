/* The game's own unit ladders, in one place.
 *
 * Alpha is measured in ualpha — MICROGRAMS — and the game shows it in grams on
 * a metric ladder: "9.40kg", never "9400 Alpha". Any window that invents its own
 * presentation is telling the player a different story about the same number
 * from the one every other screen tells, which is how a transfer window ends up
 * saying "9400" beside an inventory page saying "9.4Kg".
 *
 * Lives outside board.js so the small windows can use it without loading the
 * console. board.js delegates to it rather than keeping a second copy: two
 * ladders are two ladders whatever the intention.
 */
(function (root) {
  'use strict';

  var SCALES = {
    // milliwatts in. The top rung divides by 1e18 and says TW, exactly as the
    // game database's UNIT_DISPLAY_FORMAT does (the owner's spec: an
    // intentional MW → TW jump, no GW). Every screen reads one ladder.
    power: [[16, 1e18, 'TW'], [10, 1e9, 'MW'], [6, 1e6, 'KW'], [3, 1e3, 'W'], [0, 1, 'mW']],
    // (Alpha and ore are grams: the MASS_UNITS ladder below, not a table here.)
  };

  // Trim to at most 2 decimals without leaving a trailing ".0"/".00" — exactly
  // what the game's `toFixed(2).replace(/\.?0+$/,'')` does.
  function trim2(v) {
    return v.toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1');
  }

  function stepFor(raw, ladder) {
    if (Number(raw) === 0) {
      for (var z = 0; z < ladder.length; z++) if (ladder[z][2] === 'W' || ladder[z][2] === 'g') return ladder[z];
    }
    var len = String(Math.abs(Math.trunc(Number(raw)))).length;
    for (var i = 0; i < ladder.length; i++) {
      if (len >= ladder[i][0]) return ladder[i];
    }
    return ladder[ladder.length - 1];
  }

  // An exact zero reads on the plain rung ("0W", "0g"), not the bottom one.
  var ZERO = { power: 'W', ore: 'g' };
  function fmtScale(raw, kind) {
    if (kind === 'alpha') return fmtGrams(raw);
    if (kind === 'ore') return fmtGramsOfAlpha(raw);
    if (raw == null || isNaN(raw)) return '—';
    if (Number(raw) === 0) return '0' + ZERO[kind];
    var step = stepFor(raw, SCALES[kind]);
    return trim2(Number(raw) / step[1]) + step[2];
  }

  /* The reverse: what the player typed, in base units.
   *
   * Accepts the units the ladder PRINTS, so a number copied off any other
   * screen can be pasted back in — "9.4Kg" reads as 9.4Kg rather than as a
   * syntax error. A bare number is the ladder's own base display unit (grams
   * for Alpha), because that is the unit a player who types no suffix means.
   *
   * Case matters where the game's own labels distinguish it: `mg` and `Mg` are
   * a factor of a billion apart. Returns null for anything it cannot read,
   * NEVER 0 — a caller must be able to tell "nothing typed yet" from "zero",
   * and silently reading junk as zero is how a form ends up looking ready.
   */
  function parse(text, kind) {
    if (kind === 'alpha') return parseGrams(text);
    if (kind === 'ore') { var u = parseGrams(text); return u == null || u % 1000000 ? null : u / 1000000; }
    var ladder = SCALES[kind];
    if (!ladder) return null;
    var s = String(text == null ? '' : text).trim().replace(/,/g, '');
    if (!s) return null;
    var m = /^(-?\d*\.?\d+)\s*([A-Za-z]*)$/.exec(s);
    if (!m) return null;
    var n = Number(m[1]);
    if (!isFinite(n)) return null;
    var suffix = m[2];
    if (!suffix) {
      // No unit: the ladder's display unit — 'g' for alpha and ore, 'mW' for
      // power. That is the rung the game treats as the plain name of the thing.
      var base = kind === 'power' ? 'mW' : 'g';
      return Math.round(n * mulFor(base, ladder));
    }
    var mul = mulFor(suffix, ladder);
    return mul == null ? null : Math.round(n * mul);
  }

  function mulFor(suffix, ladder) {
    for (var i = 0; i < ladder.length; i++) {
      var lab = ladder[i][2];
      if (lab === suffix) return ladder[i][1];
    }
    return null;
  }

  // Contribution reviews need a whole milliwatt value without rounding the entry.
  function parseMilliwatts(text, defaultUnit) {
    var raw = String(text == null ? '' : text).trim();
    if (raw.length > 80) return null;
    var match = /^(\d{1,3}(?:,\d{3})+|\d+|)(?:\.(\d+))?\s*(mW|W|kW|KW|MW|TW)?$/.exec(raw);
    if (!match || (!match[1] && !match[2])) return null;
    var unit = match[3] || defaultUnit || 'mW';
    var multiplier = mulFor(unit === 'kW' ? 'KW' : unit, SCALES.power);
    if (multiplier == null) return null;
    var fraction = match[2] || '';
    var scaled = BigInt(match[1].replace(/,/g, '') + fraction) * BigInt(multiplier);
    var divisor = 10n ** BigInt(fraction.length);
    return scaled % divisor === 0n ? scaled / divisor : null;
  }
  function parsePowerExact(text, defaultUnit) {
    var amount = parseMilliwatts(text, defaultUnit);
    return amount !== null && amount <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(amount) : null;
  }


  /* ── ALPHA IN GRAMS ─────────────────────────────────────────────────────
   *
   * The game counts Alpha in grams (structs-webapp NumberFormatter MASS_UNITS,
   * formatGrams, scaled): 1 Alpha = 1 g, so the chain's base unit, 1 ualpha,
   * is 1 µg. The pixel faces have no α (it drew from a fallback face and read
   * as "a"), so no screen writes the mark: every Alpha figure is one of these.
   * Twin of src-tauri/src/mcp/tools/format.rs (`grams`, `grams_exact`,
   * MASS_UNITS); units.test.mjs holds the two to the same answers.
   *
   *   fmtGrams(ualpha)            a reading: "12µg" "5.46mg" "309mg" "1g" "1.50g"
   *                               "999g" "1kg" "1.20kg" "240.43kg"; 0 → "0g"
   *   fmtGrams(ualpha, {signed})  "+1.20kg" / "-5g" (a change, as the game signs one)
   *   fmtGrams(ualpha, {exact})   every digit: "2,418.25g" "1,200g" "250mg" "1.5mg" "1µg"
   *   gramsParts(ualpha, opts)    {value, unit} of the same, for a unit drawn apart
   *   fmtGramsOfAlpha(alpha, o)   the same, from a figure in WHOLE Alpha (= grams)
   *   parseGrams(text)            what a player typed (grams; "1.5kg", "250mg") → ualpha
   *   gramsInText(text)           "SEND 25α TO 3.51Kα" → "SEND 25g TO 3.51kg"; "92,923α" → "92.92kg"
   *   gramsInText(text, {exact})  a figure written whole is said exactly: "1,234α" → "1,234g"
   *                               (what a person typed: chat prose; tickets, inputs, LEAVES lines)
   *
   * The unit's case is part of it: Mg (megagram) is never mg (milligram).
   */
  var MASS_UNITS = ['\u00b5g', 'mg', 'g', 'kg', 'Mg', 'Gg', 'Tg', 'Pg'];

  /* ualpha (µg) as a BigInt, from an integer count (number, digit string or
     BigInt); a fractional number counts its whole µg (there is no smaller
     amount). null when it is not a figure. */
  function micro(v) {
    if (typeof v === 'bigint') return v;
    if (v == null || v === '' || typeof v === 'boolean') return null;
    var t = String(v).trim().replace(/,/g, '');
    if (/^[-+]?\d+$/.test(t)) return BigInt(t.replace(/^\+/, ''));
    var n = Number(t);
    if (!isFinite(n)) return null;
    return BigInt(Math.round(n));
  }
  /* ualpha (µg) from a figure in WHOLE Alpha (grams): "1.5" → 1,500,000. Exact
     for decimal strings; digits past the sixth place are dropped (never rounded
     up). A JS number goes through its shortest decimal spelling, so 1.15 is
     1,150,000, not the 1,149,999 a bare `* 1e6` gives. */
  function microOfAlpha(v) {
    if (typeof v === 'bigint') return v * 1000000n;
    if (v == null || v === '' || typeof v === 'boolean') return null;
    var t = typeof v === 'number' ? (isFinite(v) ? String(v) : '') : String(v).trim().replace(/,/g, '');
    if (/e/i.test(t)) { var n = Number(t); return isFinite(n) ? BigInt(Math.round(n * 1e6)) : null; }
    var m = /^([-+]?)(\d*)(?:\.(\d*))?$/.exec(t);
    if (!m || (!m[2] && !m[3])) return null;
    var u = BigInt(m[2] || '0') * 1000000n + BigInt(((m[3] || '') + '000000').slice(0, 6));
    return m[1] === '-' ? -u : u;
  }
  function group(d) { return String(d).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  /* The rung a magnitude (µg) sits on: 0 = µg … 7 = Pg. */
  function rungOf(m) {
    var i = 0;
    while (i < MASS_UNITS.length - 1 && m >= 1000n ** BigInt(i + 1)) i++;
    return i;
  }
  /* A magnitude on a rung: two decimals TRUNCATED, a ".00" dropped. */
  function onRung(m, rung) {
    if (!rung) return String(m);
    var hundredths = m / 10n ** BigInt(3 * rung - 2), whole = hundredths / 100n, frac = hundredths % 100n;
    return frac === 0n ? String(whole) : whole + '.' + String(frac).padStart(2, '0');
  }
  function partsOfMicro(u, opts) {
    opts = opts || {};
    if (u == null) return null;
    var neg = u < 0n, m = neg ? -u : u, sign = neg ? '-' : opts.signed ? '+' : '';
    if (m === 0n) return { value: (opts.signed ? '+' : '') + '0', unit: 'g' };
    if (opts.exact) {
      var unit = 'g', base = 1000000n;
      if (m < 1000n) return { value: sign + String(m), unit: MASS_UNITS[0] };
      if (m < 1000000n) { unit = 'mg'; base = 1000n; }
      var whole = m / base, frac = m % base, txt = sign + group(whole);
      if (frac > 0n) txt += '.' + String(frac).padStart(String(base).length - 1, '0').replace(/0+$/, '');
      return { value: txt, unit: unit };
    }
    var r = rungOf(m);
    return { value: sign + onRung(m, r), unit: MASS_UNITS[r] };
  }
  function gramsParts(ualpha, opts) { return partsOfMicro(micro(ualpha), opts); }
  function fmtGrams(ualpha, opts) { var p = gramsParts(ualpha, opts); return p ? p.value + p.unit : '—'; }
  function gramsPartsOfAlpha(alpha, opts) { return partsOfMicro(microOfAlpha(alpha), opts); }
  function fmtGramsOfAlpha(alpha, opts) { var p = gramsPartsOfAlpha(alpha, opts); return p ? p.value + p.unit : '—'; }

  /* What a player typed, in ualpha. A bare number is grams (what "Alpha" names);
     a unit the ladder prints is read in its own case ("1mg" and "1Mg" are a
     billion apart); "kg"/"Kg"/"KG" all mean kilograms, and "ug"/"µg"/"μg"
     micrograms. Figures copied off an older screen in α still read ("9.4Kα").
     Exact (no float on the way): "0.1" is 100,000. Past µg precision, or not a
     figure at all: null, NEVER 0 — "nothing typed" is not "zero". */
  var TYPED = { '\u00b5g': 0, '\u03bcg': 0, ug: 0, mg: 1, g: 2, kg: 3, Kg: 3, KG: 3, Mg: 4, Gg: 5, Tg: 6, Pg: 7,
    '\u03bc\u03b1': 0, ua: 0, 'm\u03b1': 1, ma: 1, '\u03b1': 2, a: 2, 'K\u03b1': 3, Ka: 3, 'T\u03b1': 6, Ta: 6 };
  function parseGrams(text) {
    var s = String(text == null ? '' : text).trim().replace(/,/g, '');
    var m = /^(-?)(\d*)(?:\.(\d*))?\s*([A-Za-z\u00b5\u03bc\u03b1]*)$/.exec(s);
    if (!m || (!m[2] && !m[3])) return null;
    var rung = m[4] ? TYPED[m[4]] : 2;
    if (rung == null) return null;
    var places = 3 * rung, frac = m[3] || '';
    if (frac.replace(/0+$/, '').length > places) return null;
    var u = BigInt(m[2] || '0') * 10n ** BigInt(places) + BigInt((frac + '0'.repeat(places)).slice(0, places) || '0');
    if (m[1]) u = -u;
    var abs = u < 0n ? -u : u;
    return abs <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(u) : null;
  }

  /* Text that still carries the α mark (a backend string, an old row): every
     "<figure>[unit]α" becomes grams. Scales: K/M/B/T thousand…trillion (the old
     "Kα" rung was a thousand Alpha), m milli, μ micro. A label, tile or cell is a
     reading ("92,923α" → "92.92kg", "25α" → "25g"). Exactness is the caller's
     choice: with {exact: true} a figure written whole keeps every digit ("1,234α"
     → "1,234g": a player's own words in chat); one already shortened ("3.51Kα")
     is a reading either way. */
  var ALPHA_FIG = /(^|[^\w.])([-\u2212+]?)(\d[\d,]*(?:\.\d+)?|\.\d+)\s?([KkMBTm\u03bc\u00b5u]?)\s?[\u03b1\u0391](?![A-Za-z\u0391-\u03c9])/g;
  var FIG_SCALE = { '': [1n, 1n], K: [1000n, 1n], k: [1000n, 1n], M: [1000000n, 1n], B: [1000000000n, 1n], T: [1000000000000n, 1n],
    m: [1n, 1000n], '\u03bc': [1n, 1000000n], '\u00b5': [1n, 1000000n], u: [1n, 1000000n] };
  function gramsInText(text, opts) {
    var s = String(text == null ? '' : text), exact = !!(opts && opts.exact);
    if (!/[\u03b1\u0391]/.test(s)) return s;
    return s.replace(ALPHA_FIG, function (all, lead, sign, fig, pre) {
      var u = microOfAlpha(fig), sc = FIG_SCALE[pre];
      if (u == null || !sc) return all;
      var p = partsOfMicro(u * sc[0] / sc[1], exact && !pre ? { exact: true } : {});
      return lead + (p.value === '0' ? '' : sign) + p.value + p.unit;
    });
  }

  /* TIME, on one ladder.
   *
   * There were three, with three different answers for the same instant: an
   * `ago` that stepped at 90s and 90m and never reached days (three days ago
   * read as "72h"), a `duration` that stepped at 60s and 60m and did reach
   * them, and an `fmtEta` with no seconds rung at all — which reported a
   * five-second cycle as "1m". Same class as the alpha ladder above: two
   * presentations of one number tell the player two different stories.
   *
   * Options, because the CALLERS differ even though the ladder must not:
   *   empty — what to print when there is no number. Pass `null` to render
   *           nothing at all; a caller that omits the row entirely on absence
   *           must not be handed a dash to display.
   *   zero  — what to print at or below zero ("now" for an ETA, but a
   *           duration of zero really is "0s").
   */
  function fmtDuration(seconds, opts) {
    opts = opts || {};
    // `'empty' in opts`, not `opts.empty || '—'`: a caller that deliberately
    // wants NOTHING passes null, and `||` would silently hand it the dash.
    var blank = 'empty' in opts ? opts.empty : '—';
    if (seconds == null || isNaN(seconds)) return blank;
    var s = Math.max(0, Number(seconds));
    if (s <= 0 && 'zero' in opts) return opts.zero;
    if (s < 60) return Math.round(s) + 's';
    if (s < 3600) return Math.round(s / 60) + 'm';
    if (s < 86400) return trim1(s / 3600) + 'h';
    return Math.round(s / 86400) + 'd';
  }

  function trim1(v) { return v.toFixed(1).replace(/\.0$/, ''); }

  /* How long ago, from an absolute timestamp.
   *
   * The same ladder, reached through a subtraction — not a second one. `ago`
   * was where the missing days rung actually hurt: a console that runs for
   * days is exactly where "72h" turns up.
   */
  function fmtAgo(ms, opts) {
    if (!ms) return (opts && 'empty' in opts) ? opts.empty : '—';
    return fmtDuration((Date.now() - ms) / 1000, opts);
  }

  /* Is `u` a rung of these ladders? Such a unit sits tight on its number, as
   * the HUD prints it ("18.4KW", "1.25kg"); any other keeps its space ("600 blocks"). */
  var LADDER_UNIT = /^(mW|W|KW|MW|TW|\u00b5g|\u03bcg|mg|g|kg|Kg|Mg|Gg|Tg|Pg)$/;
  function isLadderUnit(u) { return LADDER_UNIT.test(String(u == null ? '' : u)); }

  /* Seconds a block takes, for every window: the pace the app measures (Rust chain_clock). It is not a constant:
   * 5.2 s until 2026-12-09, about 1.5 s since. An answer that carries its own `block_secs` is still the one to use
   * with that answer's numbers. The figure here is the last measure on record until the app has said its own. */
  var pace = 1.5;
  function readPace() {
    var core = root.__TAURI__ && root.__TAURI__.core;
    if (!core || !core.invoke) return;
    try {
      Promise.resolve(core.invoke('mcp_chain_pace')).then(function (r) {
        var s = r && Number(r.block_ms) / 1000;
        if (s >= 0.4 && s <= 15) pace = s;
      }, function () { /* an app without the command, or not up yet: the figure stands */ });
    } catch (e) { /* the same */ }
  }
  readPace();
  if (root.document && root.setInterval) {
    var tick = root.setInterval(readPace, 60000);
    if (tick && tick.unref) tick.unref();
  }

  root.StructsUnits = {
    blockSecs: function () { return pace; },
    isLadderUnit: isLadderUnit,
    SCALES: SCALES,
    trim2: trim2,
    stepFor: stepFor,
    fmtScale: fmtScale,
    parse: parse,
    parseMilliwatts: parseMilliwatts,
    parsePowerExact: parsePowerExact,
    MASS_UNITS: MASS_UNITS,
    micro: micro,
    microOfAlpha: microOfAlpha,
    gramsParts: gramsParts,
    gramsPartsOfAlpha: gramsPartsOfAlpha,
    fmtGrams: fmtGrams,
    fmtGramsOfAlpha: fmtGramsOfAlpha,
    parseGrams: parseGrams,
    gramsInText: gramsInText,
    fmtAlpha: function (ualpha) { return fmtGrams(ualpha); },
    fmtWatts: function (mw) { return fmtScale(mw, 'power'); },
    // Ore counts whole grams on the same gram ladder (format.rs format_ore): "1.50kg".
    fmtOre: function (g) { return g == null || g === '' || isNaN(g) ? '\u2014' : fmtGramsOfAlpha(Math.trunc(Number(g))); },
    parseAlpha: parseGrams,
    fmtDuration: fmtDuration,
    fmtAgo: fmtAgo,
  };
})(typeof window !== 'undefined' ? window : globalThis);
