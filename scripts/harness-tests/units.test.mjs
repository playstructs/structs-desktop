// The game's unit ladders. One copy, used by the console and the small windows.
//
// This exists because the focused Pay window originally divided Alpha by its
// denom exponent and printed "9400 Alpha" — the same quantity the inventory
// page beside it calls "9.4Kg". Nothing was wrong with the arithmetic; the
// window was just telling a different story about the number than every other
// screen. A second ladder is a second story, so there is now only one.
import { readFileSync, readdirSync } from 'fs';

let failures = 0;
const check = (name, ok, detail) => {
  console.log((ok ? '  ok ' : 'FAIL ') + name + (ok || detail == null ? '' : ' — ' + detail));
  if (!ok) failures++;
};

const root = process.cwd();
const g = { window: undefined };
new Function('window', readFileSync(root + '/frontend/units.js', 'utf8'))(g);
// pfp.js the same way. `isLayer` is pure, so it needs no DOM; only
// `fillPortrait` touches `document` and nothing here calls it.
new Function('window', readFileSync(root + '/frontend/pfp.js', 'utf8'))(g);
const U = g.StructsUnits;

console.log('\n— printing');
// ualpha is MICROGRAMS: 1 g of Alpha is 1e6 ualpha, so "Alpha" and "gram" name
// the same unit. The owner's rule (2026-12-18): Alpha is said in grams, as the
// game's NumberFormatter.formatGrams does — the pixel faces have no α. The
// game's scaled() over the µg ladder: whole µg below 1000, otherwise two
// decimals TRUNCATED on the largest rung, a ".00" dropped ("1.20" kept).
const MU = '\u00b5';
for (const [raw, want] of [
  [0, '0g'], [1, '1' + MU + 'g'], [12, '12' + MU + 'g'], [500, '500' + MU + 'g'], [999, '999' + MU + 'g'],
  [1e3, '1mg'], [5460, '5.46mg'], [5e4, '50mg'], [309000, '309mg'], [999999, '999.99mg'],
  [1e6, '1g'], [1.5e6, '1.50g'], [2.5e6, '2.50g'], [999e6, '999g'], [999999999, '999.99g'],
  [1e9, '1kg'], [1.2e9, '1.20kg'], [1.25e9, '1.25kg'], [9.4e9, '9.40kg'], ['240430000000', '240.43kg'],
  [1e12, '1Mg'], ['1000000000000000', '1Gg'], [1e18, '1Tg'], [-2.25e6, '-2.25g'], ['2418250000', '2.41kg'],
]) {
  check(`${raw} ualpha reads as ${want}`, U.fmtAlpha(raw) === want && U.fmtGrams(raw) === want, U.fmtAlpha(raw));
}
for (const [raw, want] of [
  [0, '0g'], [1, '1' + MU + 'g'], [999, '999' + MU + 'g'], [1500, '1.5mg'], [250000, '250mg'], [999999, '999.999mg'],
  [1e6, '1g'], [1.2e9, '1,200g'], ['2418250000', '2,418.25g'], ['123456789012345678', '123,456,789,012.345678g'], [-5e5, '-500mg'],
]) {
  check(`${raw} ualpha exactly is ${want}`, U.fmtGrams(raw, { exact: true }) === want, U.fmtGrams(raw, { exact: true }));
}
check('a change is signed as the game signs it', U.fmtGrams(1.2e9, { signed: true }) === '+1.20kg' && U.fmtGrams(0, { signed: true }) === '+0g' && U.fmtGrams(-5e6, { signed: true }) === '-5g');
check('Mg (megagram) and mg (milligram) never collide', U.fmtGrams(5e12) === '5Mg' && U.fmtGrams(5e3) === '5mg');
check('from whole Alpha, exactly: 1.15 is 1,150,000 µg (not 1,149,999)', U.fmtGramsOfAlpha(1.15, { exact: true }) === '1.15g' && U.fmtGramsOfAlpha('0.5', { exact: true }) === '500mg' && U.fmtGramsOfAlpha(1200) === '1.20kg' && U.fmtGramsOfAlpha('2418.25', { exact: true }) === '2,418.25g');
check('an α figure in text is said in grams, as a reading', U.gramsInText('SEND 25α TO TERN') === 'SEND 25g TO TERN' && U.gramsInText('it can take 9.08Kα more') === 'it can take 9.08kg more' && U.gramsInText('1,200α') === '1.20kg' && U.gramsInText('1,999,999α and 1,234α') === '1.99Mg and 1.23kg' && U.gramsInText('50mα') === '50mg' && U.gramsInText('−120 α') === '−120g' && U.gramsInText('ΑΘΗΝΑ') === 'ΑΘΗΝΑ',
  U.gramsInText('1,999,999α and 1,234α'));
/* G1 (real-app round 1): a whole figure in a label reads like its siblings ("92.92kg", never "92,923g"); exactness is the
   caller's choice, for what a person typed (chat prose) and tickets. */
check('G1: a whole figure is a reading unless the caller asks for exact', U.gramsInText('92,923α') === '92.92kg' && U.gramsInText('211,766.039988α') === '211.76kg'
  && U.gramsInText('1,234α', { exact: true }) === '1,234g' && U.gramsInText('1,999,999α and 1,234α', { exact: true }) === '1,999,999g and 1,234g' && U.gramsInText('0.5α', { exact: true }) === '500mg'
  && U.gramsInText('3.51Kα', { exact: true }) === '3.51kg', U.gramsInText('92,923α') + ' | ' + U.gramsInText('1,234α', { exact: true }));
for (const [raw, want] of [
  // The owner's spec examples, then the top rung: ÷1e18 like the database (no GW).
  [0, '0W'], [50, '50mW'], [999, '1W'], [25000, '25W'], [1e6, '1KW'], [951e6, '951KW'], [2.5e9, '2.5MW'], [-2.5e9, '-2.5MW'],
  [99, '99mW'], [1e5, '0.1KW'], [6877090, '6.88KW'], [1e18, '1TW'], [2.5e19, '25TW'],
]) {
  check(`${raw} mW reads as ${want}`, U.fmtWatts(raw) === want, U.fmtWatts(raw));
}
check('a missing value is a dash, not a zero', U.fmtAlpha(null) === '—', U.fmtAlpha(null));

console.log('\n— reading back');
// Whatever the ladder PRINTS has to parse, so a figure copied off any other
// screen can be pasted into the Pay window.
for (const [text, want] of [
  ['2.5', 2.5e6],        // bare number means grams — what "Alpha" names
  ['9.4kg', 9.4e9],
  ['9.4Kg', 9.4e9],      // a gram label copied off an older screen
  ['9.4Kα', 9.4e9],      // and an α one
  ['9.4Ka', 9.4e9],      // the same in plain letters
  ['50mα', 5e4],
  ['500mg', 5e5],
  ['12\u00b5g', 12],     // micrograms: µ, μ or u
  ['12\u03bcg', 12],
  ['12ug', 12],
  ['0.1', 1e5],          // exact: no float on the way
  ['2.5 g', 2.5e6],      // a space is not a syntax error
  ['1,000', 1e9],        // nor is a thousands separator
  ['1Gg', 1e15],
]) {
  check(`${JSON.stringify(text)} is ${want} ualpha`, U.parseAlpha(text) === want,
    String(U.parseAlpha(text)));
}

// Junk must be null, never 0. A form that reads junk as zero looks ready to
// send when nothing usable was typed.
for (const bad of ['junk', '', '   ', 'Kg', 'Kα', '1 banana', null, undefined, '1.0000001', '1.5ug', '1Tg']) {
  check(`${JSON.stringify(bad)} is unreadable, not zero`, U.parseAlpha(bad) === null,
    String(U.parseAlpha(bad)));
}

// `mg` and `Mg` are a factor of a billion apart. Case cannot be folded away.
check('mg is not Mg', U.parseAlpha('1mg') !== U.parse('1Mg', 'alpha'),
  U.parseAlpha('1mg') + ' vs ' + U.parse('1Mg', 'alpha'));

console.log('\n— round trip, and where it stops');
// Values that land ON a rung come back exactly, which is what lets a player
// paste a figure from another screen and mean it.
for (const raw of [1, 1e3, 2.5e6, 9.4e9, 1e12]) {
  const back = U.parseAlpha(U.fmtAlpha(raw));
  check(`${raw} survives print → parse`, back === raw, `${U.fmtAlpha(raw)} → ${back}`);
}

// But a READING is lossy: two decimals on a 1000x ladder means 999,999µg reads
// "999.99mg", and reading that back gives 999,990. The game truncates, so a
// pasted reading never asks for MORE than there is (the old rounding ladder
// could). An over-send is still caught where it matters: `mcp_transfer_preview`
// answers "balance is X, short by Y", and `mcp_transfer_execute` re-runs that
// preview server-side, so it is refused and named rather than silently clamped.
// The exact spelling (tickets, balances spelled out) does round-trip.
{
  const back = U.parseAlpha(U.fmtAlpha(999999));
  check('a value between rungs does NOT round-trip', back !== 999999, String(back));
  check('…it is cut down, never up, and stays under 1%',
    back < 999999 && Math.abs(back - 999999) / 999999 < 0.01, `${999999} → ${back}`);
  check('…while the exact spelling comes back to the µg', [1, 999999, 2418250000, 1500].every((v) => U.parseAlpha(U.fmtGrams(v, { exact: true })) === v));
  const pages = readFileSync(root + '/src-tauri/src/mcp/tools/board_pages.rs', 'utf8');
  check('…which the preview refuses rather than the window guessing',
    /problems\.push\(format!\("balance is \{balance\}/.test(pages));
}

console.log('\n— one ladder, not two');
// There were THREE private copies: board.js, structs-config.js, and Rust's.
// They agreed on the numbers when checked, which is exactly what was true of
// the ore divisor before it drifted — so the guard is that no window carries
// its own tables at all, not that the tables currently match.
for (const f of ['structs-config.js', 'console/kit.js', 'console/rooms/energy.js', 'console/rooms/energy-acts.js', 'console/rooms/capacity.js', 'console/rooms/stations.js', 'console/rooms/market.js', 'console/room-intel.js', 'console/rooms/system.js', 'console/rooms/signals.js', 'console/rooms/signed.js']) {
  const src = readFileSync(root + '/frontend/' + f, 'utf8');
  // The tell is a unit postfix sitting next to a power-of-ten divisor.
  const ladderish = /(1e18|1e12|1e9|Math\.pow\(10,\s*(?:18|12|9|6|3))[\s\S]{0,120}?['"](?:Tg|Kg|TW|MW|KW|μg|mg)['"]/.test(src);
  check(f + ' does not carry its own ladder', !ladderish);
}
const cfg = readFileSync(root + '/frontend/structs-config.js', 'utf8');
check('…as does the main window\'s debug panel', /window\.StructsUnits/.test(cfg));

/* The same guard for TIME, which had gone the same way.
 *
 * Three private ladders that disagreed: one stepped at 90s and 90m and never
 * reached days, one at 60s/60m and did, and one had no seconds rung at all.
 * They were not caught because the check above only knows what a MASS ladder
 * looks like. The tell for a time ladder is second-count arithmetic beside a
 * unit letter.
 */
// Exempt, deliberately and only these: a file whose ladder is a verbatim
// port of the GAME's, so a spectator reads the same figure as the planet's
// own HUD. shield-readout.js = DateFormatter.formatDuration (floors, never
// past hours: "1h", "48h" — where StructsUnits rounds and says "1.5h", "2d").
// raidhud.test.mjs runs the webapp's own source against it, so it cannot
// drift from the game — which is the guarantee this check exists for.
const GAME_PARITY_LADDERS = ['shield-readout.js'];
for (const f of readdirSync(root + '/frontend')
  .filter((x) => /\.js$/.test(x) && !x.startsWith('_') && x !== 'units.js')) {
  if (GAME_PARITY_LADDERS.includes(f)) {
    check(f + ' is a game-parity ladder, pinned against the webapp in raidhud.test.mjs',
      /structs-webapp[\s\S]*DateFormatter/.test(readFileSync(root + '/scripts/harness-tests/raidhud.test.mjs', 'utf8')));
    continue;
  }
  const raw = readFileSync(root + '/frontend/' + f, 'utf8');
  const src = raw.replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n').map((l) => l.replace(/\/\/.*$/, '')).join('\n');
  const timeish = /\/\s*(?:60|3600|86400)\b[\s\S]{0,60}?['"](?:s|m|h|d)['"]/.test(src);
  check(f + ' does not carry its own time ladder', !timeish);
}

// A window that formats units must actually LOAD them, or it fails at runtime
// in a way no static check would show.
for (const [html, why] of [
  ['console/index.html', 'the Console formats Alpha, ore and power'],
  ['index.html', 'the debug panel formats Alpha, ore and power'],
]) {
  const src = readFileSync(root + '/frontend/' + html, 'utf8');
  check(html + ' loads units.js — ' + why, /src="(\.\.\/)?units\.js"/.test(src));
}

console.log('\n— the same ladder in both languages');
// There are TWO implementations of these ladders: units.js here, and
// `mcp/tools/format.rs` for everything Rust renders (the chat ref cards format
// their numbers server-side). They must agree, and they have not always: the
// Rust suite still carries the note "Ore's Tg divisor is 1e12 — the JS copy had
// 1e18", which is a factor of a million on the unit a player reads as a
// holding.
//
// Comparing the TABLES is enough. The two formatters already round the same
// way — digit-length picks the rung, two decimals, trailing zeros trimmed — so
// drift can only enter through the numbers below.
{
  const rs = readFileSync(root + '/src-tauri/src/mcp/tools/format.rs', 'utf8');
  const ladderOf = (fnName) => {
    const at = rs.indexOf('pub fn ' + fnName);
    if (at < 0) return null;
    const after = rs.slice(at + 1);
    const end = after.indexOf('\npub fn ');
    const body = end < 0 ? after : after.slice(0, end);
    let steps = [...body.matchAll(/\((\d+),\s*([0-9.e+]+),\s*"([^"]+)"\)/g)];
    // The table may live in a named constant the function passes (`&POWER_STEPS`).
    const named = /&([A-Z_]+_STEPS)\b/.exec(body);
    if (!steps.length && named) {
      const c = rs.indexOf('const ' + named[1]);
      const tbl = c < 0 ? '' : rs.slice(c, rs.indexOf('];', c));
      steps = [...tbl.matchAll(/\((\d+),\s*([0-9.e+]+),\s*"([^"]+)"\)/g)];
    }
    return steps.map((m) => [Number(m[1]), Number(m[2]), m[3]]);
  };
  // Alpha is grams on BOTH sides now: the unit table (MASS_UNITS) must be the same, rung for rung.
  {
    const m = /pub const MASS_UNITS: \[&str; \d+\] = \[([^\]]*)\]/.exec(rs);
    const rust = m ? [...m[1].matchAll(/"([^"]*)"/g)].map((x) => x[1].replace(/\\u\{([0-9a-f]+)\}/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))) : null;
    check('alpha: Rust and JS agree on the gram ladder (MASS_UNITS)', !!rust && JSON.stringify(rust) === JSON.stringify(U.MASS_UNITS), `rust ${JSON.stringify(rust)} vs js ${JSON.stringify(U.MASS_UNITS)}`);
    check('…and on the plain zero and the ".00" rule (Rust doc: `1g`, `1.50g`, `1.20kg`, zero `0g`)', /exact zero is `0g`/.test(rs) && U.fmtGrams(1e6) === '1g' && U.fmtGrams(1.5e6) === '1.50g');
  }
  check('ore: Rust and JS both count it on the gram ladder (format_ore → grams)', /pub fn format_ore\([^)]*\) -> String \{\s*grams\(/.test(rs) && U.fmtOre(1500) === '1.50kg' && U.fmtOre(0) === '0g' && U.fmtOre(999) === '999g' && U.fmtOre(null) === '\u2014', U.fmtOre(1500));
  for (const [kind, fn] of [['power', 'format_power']]) {
    const rust = ladderOf(fn);
    const js = U.SCALES[kind];
    check(`${kind}: Rust and JS agree on the ladder`,
      !!rust && JSON.stringify(rust) === JSON.stringify(js),
      `rust ${JSON.stringify(rust)} vs js ${JSON.stringify(js)}`);
  }
}

console.log('\n— portrait layer counts match the art that ships');
// These numbers come from the webapp's own `js/constants/PfpConstants.js`, the
// same ones its PfpViewerComponent generates against. They are duplicated into
// chat.js because our windows cannot import from the submodule — so they are
// checked against the thing that would actually 404: the files on disk.
{
  const chat = readFileSync(root + '/frontend/chat.js', 'utf8');
  // Read from pfp.js: the counts moved there when three windows turned out to
  // be composing portraits independently and only one was validating.
  const pfp = readFileSync(root + '/frontend/pfp.js', 'utf8');
  const m = /var PFP_PART_COUNTS = \{([\s\S]*?)\};/.exec(pfp);
  check('pfp.js declares the part counts', !!m);
  const declared = {};
  for (const [, part, n] of (m ? m[1] : '').matchAll(/(\w+):\s*(\d+)/g)) {
    declared[part] = Number(n);
  }
  for (const part of ['head', 'neck', 'body', 'arms', 'background']) {
    let onDisk = 0;
    try {
      onDisk = readdirSync(root + '/frontend/img/pfp/' + part)
        .filter((f) => /^pfp_[a-z]+_\d+\.png$/.test(f)).length;
    } catch (e) { /* counted as 0 → the check fails, which is right */ }
    check(`${part}: ${declared[part]} declared, ${onDisk} shipped`,
      declared[part] === onDisk);
  }
  /* Rust holds a SIXTH copy, and says so.
   *
   * `src/mcp/pfp.rs` carries the same five constants under a comment reading
   * "must match `frontend/img/pfp/<part>/` file counts and the webapp's
   * PFP_PART_COUNTS". A comment asserting agreement is exactly the situation
   * the ore divisor was in before it drifted — so it is asserted here instead,
   * against the same files on disk, which is the only copy that cannot lie.
   */
  const rs = readFileSync(root + '/src-tauri/src/mcp/pfp.rs', 'utf8');
  const rustCounts = {};
  for (const [, name, n] of rs.matchAll(/pub const (HEAD|NECK|BODY|ARMS|BACKGROUND): u32 = (\d+);/g)) {
    rustCounts[name.toLowerCase()] = Number(n);
  }
  check('pfp.rs declares all five part counts',
    Object.keys(rustCounts).length === 5, JSON.stringify(rustCounts));
  for (const part of ['head', 'neck', 'body', 'arms', 'background']) {
    check(`  …and its ${part} matches the shipped art`,
      rustCounts[part] === declared[part],
      `rust ${rustCounts[part]} vs js ${declared[part]}`);
  }

  // 1-BASED. The webapp generates `floor(random * count) + 1`, and there is no
  // pfp_<part>_0.png for any part — a fixture using 0 describes a portrait
  // that would 404, which three of ours did.
  check('…and the art is 1-based, so 0 is not an index',
    !readdirSync(root + '/frontend/img/pfp/head').includes('pfp_head_0.png'));
}

// ── Time is one ladder ─────────────────────────────────────────────────────
//
// It was three, disagreeing about the same instant. The two that mattered:
// `ago` had no days rung, so three days on a console people leave running for
// days read as "72h"; and `fmtEta` had no seconds rung, so a five-second
// extraction cycle was reported as "1m".
{
  const D = U.fmtDuration;

  check('seconds are reported as seconds', D(5) === '5s' && D(30) === '30s',
    [D(5), D(30)].join(' '));
  check('...and an ETA no longer rounds five seconds up to a minute',
    D(5, { zero: 'now' }) === '5s', D(5, { zero: 'now' }));

  check('minutes, hours, days each have a rung',
    D(600) === '10m' && D(7200) === '2h' && D(259200) === '3d',
    [D(600), D(7200), D(259200)].join(' '));
  check('days are reached rather than piling into hours',
    !/h$/.test(D(259200)), D(259200));

  // Boundaries, stated once so the three former ladders cannot re-diverge.
  check('the rungs change at 60s, 3600s and 86400s',
    D(59) === '59s' && D(60) === '1m' && D(3599) === '60m'
      && D(3600) === '1h' && D(86399) === '24h' && D(86400) === '1d',
    [D(59), D(60), D(3600), D(86400)].join(' '));

  // A caller that omits a row on absence must not be handed a dash to print.
  check('absence renders as a dash by default', D(null) === '—' && D(NaN) === '—');
  check('...but an explicit null means render nothing',
    D(null, { empty: null }) === null && D(undefined, { empty: null }) === null);
  check('zero is 0s unless the caller says otherwise',
    D(0) === '0s' && D(0, { zero: 'now' }) === 'now' && D(-5, { zero: 'now' }) === 'now');

  // fmtAgo is the same ladder reached through a subtraction, not a second one.
  const now = Date.now();
  check('ago walks the same rungs',
    U.fmtAgo(now - 5000) === '5s' && U.fmtAgo(now - 259200000) === '3d',
    [U.fmtAgo(now - 5000), U.fmtAgo(now - 259200000)].join(' '));
  check('...and no timestamp is a dash, not "56y ago"',
    U.fmtAgo(0) === '—' && U.fmtAgo(null) === '—');
  check('...with the same opt-out for callers that render nothing',
    U.fmtAgo(0, { empty: null }) === null);
}

// ── A portrait is somebody else's data ─────────────────────────────────────
//
// `pfpClientRenderAttributes` is a free-form string each player writes about
// THEMSELVES on chain, and every surface that draws one is drawing a
// stranger: the roster shows the guild, the leaderboards the galaxy, and the
// raid HUD the person currently attacking you. Three windows composed these
// independently and only Comms validated the index before putting it in a
// path — so the checks below are about the shared composer being the only one.
{
  const P = g.StructsPfp;

  check('the layer order is back-to-front, head last',
    P.PFP_LAYERS.join() === 'background,arms,body,neck,head', P.PFP_LAYERS.join());

  // The reason this function exists. An <img> makes the usual tricks inert,
  // but an unchecked value is still a request shaped by someone else.
  check('a path escape is not a layer index',
    !P.isLayer('head', '../../secret') && !P.isLayer('head', './x'));
  check('a string digit is not a number',
    !P.isLayer('head', '1') && !P.isLayer('head', '01'));
  check('a fraction is not an index', !P.isLayer('head', 1.5));
  check('null and undefined are not indices',
    !P.isLayer('head', null) && !P.isLayer('head', undefined));
  check('an unknown part has no valid index', !P.isLayer('nose', 1));

  // 1-BASED, and bounded by the art that actually ships. Both ends were wrong
  // in an earlier version of this check — it accepted 0 and accepted 999.
  check('0 is not an index, because the art is 1-based', !P.isLayer('head', 0));
  check('the range ends where the art does',
    P.isLayer('head', 87) && !P.isLayer('head', 88) && !P.isLayer('background', 7),
    'head max ' + P.PFP_PART_COUNTS.head);
  check('every part is bounded by its OWN count, not the largest',
    !P.isLayer('background', 20) && P.isLayer('background', 6));

  /* And no window composes one on its own again.
   *
   * This is the check that would have caught the original problem. Three
   * copies existed; the two that skipped validation were on the surfaces that
   * render the most strangers, and nothing failed. The tell is an `img/pfp/`
   * path built by interpolation.
   */
  for (const f of readdirSync(root + '/frontend')
    .filter((x) => /\.js$/.test(x) && !x.startsWith('_') && x !== 'pfp.js')) {
    const raw = readFileSync(root + '/frontend/' + f, 'utf8');
    const src = raw.replace(/\/\*[\s\S]*?\*\//g, '')
      .split('\n').map((l) => l.replace(/\/\/.*$/, '')).join('\n');
    check(f + ' does not compose portraits itself',
      !/['"]img\/pfp\//.test(src));
  }
}

// ── The shared row's classes must be styled in the shared sheet ────────────
//
// `chatrow.js` is drawn by two windows, so every class it emits has to be
// styled somewhere BOTH of them load. `.chat-msg-edited` was emitted by the
// shared renderer and styled only in chat.html, so an edited message rendered
// unstyled in the raid rail — the same split that broke the whole panel, one
// class wide.
{
  const js = readFileSync(root + '/frontend/chatrow.js', 'utf8');
  const css = readFileSync(root + '/frontend/chat-rows.css', 'utf8');
  const emitted = [...new Set(
    [...js.matchAll(/el\('[a-z]+',\s*'([^']*chat-[^']*)'/g)]
      .flatMap((m) => m[1].split(/\s+/))
      .filter((c) => c.startsWith('chat-') && !c.startsWith('chat-mod-')))];
  check('the shared renderer emits classes', emitted.length > 5, emitted.join(' '));
  /* Two named exceptions, and they are HOOKS rather than styling.
   *
   * The composer's portrait chunk and its connector carry these so a narrow
   * host can drop them — the raid rail hides both below ~300px, where the
   * portrait and the send button would leave the message about 70px. They have
   * no appearance of their own, so there is nothing for the shared sheet to
   * say about them; naming them here keeps the check strict for everything
   * else rather than loosening it.
   */
  const HOOKS = ['chat-composer-portrait', 'chat-composer-portrait-join'];
  const unstyled = emitted
    .filter((c) => !HOOKS.includes(c))
    .filter((c) => !new RegExp('\\.' + c + '\\b').test(css));
  // An exception that stops being true is worse than none: if a hook ever gains
  // styling of its own it belongs in the shared sheet like everything else.
  const stale = HOOKS.filter((c) => new RegExp('\\.' + c + '\\b').test(css));
  check('the hook exceptions are still hooks', stale.length === 0,
    stale.join(', ') + ' — now styled; drop it from HOOKS');
  check('every class it emits is styled in the shared sheet',
    unstyled.length === 0,
    unstyled.join(', ') + ' — styled in one window only, so the other renders it bare');
}

// ── No window writes the α mark (owner 2026-12-18: Alpha is grams) ──────────
// Only the formatter (units.js) and the kit's twin and observer (console/kit.js)
// may name α, and only to READ an older figure into grams. Comments are free.
{
  const strip = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').map((l) => l.replace(/(^|[^:'"\\])\/\/.*$/, '$1')).join('\n');
  const files = [
    ...readdirSync(root + '/frontend').filter((x) => /\.js$/.test(x) && !x.startsWith('_')).map((x) => 'frontend/' + x),
    ...readdirSync(root + '/frontend/console').filter((x) => /\.js$/.test(x)).map((x) => 'frontend/console/' + x),
  ].filter((f) => !/\/(units|console\/kit)\.js$/.test(f) && f !== 'frontend/console/kit.js');
  const offenders = files.filter((f) => /\u03b1|\\u03b1/i.test(strip(readFileSync(root + '/' + f, 'utf8'))));
  check('no window writes α: every Alpha figure goes through the gram formatter', offenders.length === 0, offenders.join(', '));
}

// The kit's twin (console/kit.js, for windows that load no units.js: the ⌘K menu) gives the same answers.
{
  const { JSDOM } = await import('jsdom');
  const dom = new JSDOM('<!doctype html><body></body>', { runScripts: 'outside-only' });
  dom.window.eval(readFileSync(root + '/frontend/console/kit.js', 'utf8'));
  const K = dom.window.Kit;
  const vals = [0, 1, 12, 999, 1000, 5460, 309000, 999999, 1e6, 1.5e6, 999e6, 999999999, 1e9, 1.2e9, '2418250000', '240430000000', 1e12, '123456789012345678', -2.25e6, -5e5];
  const bad = [];
  for (const v of vals) for (const o of [{}, { exact: true }, { signed: true }]) if (K.gramsWord(v, o) !== U.fmtGrams(v, o)) bad.push(v + JSON.stringify(o) + ' kit ' + K.gramsWord(v, o) + ' units ' + U.fmtGrams(v, o));
  for (const t of ['SEND 25α TO TERN', '1,200α', '92,923α', '50mα', '−120 α', 'ΑΘΗΝΑ', '3.51Kα more']) for (const o of [undefined, { exact: true }]) if (K.gramsIn(t, o) !== U.gramsInText(t, o)) bad.push(t + JSON.stringify(o || {}));
  check('the kit\'s twin of the gram formatter agrees with units.js', !dom.window.StructsUnits && bad.length === 0, bad.join(' | '));
  /* G2: a reading carries the exact figure on its title; an exact node (or a reading that IS the whole amount) has none. */
  const r = K.grams('211766039988'), x = K.grams('211766039988', null, { exact: true }), w = K.grams(1e9), a = K.alpha(2319.001349);
  check('G2: a reading has the exact figure on its title', r.textContent === '211.76kg' && r.title === '211,766.039988g of Alpha' && !x.title && x.textContent === '211,766.039988g' && !w.title && a.textContent === '2.31kg' && a.title === '2,319.001349g of Alpha',
    [r.textContent, r.title, x.title, w.title, a.textContent, a.title].join(' | '));
  /* G4: an accented letter is its plain one in the pixel face; a script with no plain letter is left alone. */
  check('G4: fold writes an accented letter plain and leaves Hangul, kana and Greek', K.fold('Burocracia Galáctica') === 'Burocracia Galactica' && K.fold('ÁÉÍÓÚÑÜÇ áéíóúñüç') === 'AEIOUNUC aeiounuc'
    && K.fold('Łódź Øresund Straße Œuvre') === 'Lodz Oresund Strasse OEuvre' && K.fold('우주상사') === '우주상사' && K.fold('ほし ΑΘΗΝΑ μ') === 'ほし ΑΘΗΝΑ μ' && K.fold('3×') === '3×' && K.fold('Gala\u0301ctica') === 'Galactica',
    K.fold('Burocracia Galáctica') + ' | ' + K.fold('Łódź Øresund Straße Œuvre'));
  {
    const doc = dom.window.document, lab = K.L('Burocracia Galáctica · 우주상사'), prose = K.T('Burocracia Galáctica');
    doc.body.append(lab, prose); K.keepMarks(lab); K.keepMarks(prose);
    const n = K.nm('Ñandú Corp');
    check('G4: in the pixel face an accent is written plain, Hangul is set apart, prose keeps its letters', lab.textContent === 'Burocracia Galactica · 우주상사' && [...lab.querySelectorAll('.sx-wide')].map(x => x.textContent).join('|') === '우주상사'
      && prose.textContent === 'Burocracia Galáctica' && n.textContent === 'Nandu Corp' && !n.querySelector('.sx-wide'), lab.innerHTML + ' | ' + prose.textContent + ' | ' + n.innerHTML);
  }
  {
    const doc = dom.window.document, st = K.stat('SELLS FROM', K.alphaWord(0.309), 'A KW, A DAY');
    doc.body.append(st); K.keepMarks(st);
    const u = st.querySelector('.sx-g');
    check('grams: a unit written as a word in a tile keeps its case beside the next label (309mg, never 309MG)', !!u && u.textContent === 'mg', st.innerHTML);
  }
  check('G4: a label says an accented name in plain capitals', K.up('Burocracia Galáctica') === 'BUROCRACIA GALACTICA' && K.up('우주상사') === '우주상사', K.up('Burocracia Galáctica'));
}

console.log(failures ? `\n${failures} failing check(s)` : '\nall checks passed');
process.exit(failures ? 1 : 0);
