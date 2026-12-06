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
// the same unit. These are the strings the HUD prints.
for (const [raw, want] of [
  // The owner's spec: alpha's own unit, so it never reads as ore's grams.
  [9.4e9, '9.4Kα'], [2.5e6, '2.5α'], [1e3, '1mα'], [0, '0α'], [1e18, '1Tα'],
  [1, '1μα'], [500, '0.5mα'], [5e4, '50mα'], [1e6, '1α'], [1.5e6, '1.5α'], [1e9, '1Kα'], [-2.25e6, '-2.25α'],
]) {
  check(`${raw} ualpha reads as ${want}`, U.fmtAlpha(raw) === want, U.fmtAlpha(raw));
}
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
  ['9.4Kg', 9.4e9],      // a gram label copied off an older screen
  ['9.4Kα', 9.4e9],
  ['9.4Ka', 9.4e9],      // the same in plain letters
  ['50mα', 5e4],
  ['500mg', 5e5],
  ['2.5 g', 2.5e6],      // a space is not a syntax error
  ['1,000', 1e9],        // nor is a thousands separator
  ['1Tg', 1e18],
  ['1Tα', 1e18],
]) {
  check(`${JSON.stringify(text)} is ${want} ualpha`, U.parseAlpha(text) === want,
    String(U.parseAlpha(text)));
}

// Junk must be null, never 0. A form that reads junk as zero looks ready to
// send when nothing usable was typed.
for (const bad of ['junk', '', '   ', 'Kg', 'Kα', '1 banana', null, undefined]) {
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

// But printing is LOSSY: two decimals on a 1000x ladder means 999μg prints as
// "1mg", and reading that back gives 1000. So a player who pastes their shown
// balance to send everything can ask for very slightly more than they hold.
//
// That is a display ladder working as intended, not a bug to round away — and
// it is safe because it is caught where it matters: `mcp_transfer_preview`
// answers "balance is X, short by Y", and `mcp_transfer_execute` re-runs that
// preview server-side, so the over-send is refused and named rather than
// silently clamped.
{
  const back = U.parseAlpha(U.fmtAlpha(999));
  check('a value between rungs does NOT round-trip', back !== 999, String(back));
  check('…and the error is display rounding, so it stays under 1%',
    Math.abs(back - 999) / 999 < 0.01, `${999} → ${back}`);
  const pages = readFileSync(root + '/src-tauri/src/mcp/tools/board_pages.rs', 'utf8');
  check('…which the preview refuses rather than the window guessing',
    /problems\.push\(format!\("balance is \{balance\}/.test(pages));
}

console.log('\n— one ladder, not two');
// There were THREE private copies: board.js, structs-config.js, and Rust's.
// They agreed on the numbers when checked, which is exactly what was true of
// the ore divisor before it drifted — so the guard is that no window carries
// its own tables at all, not that the tables currently match.
for (const f of ['board.js', 'structs-config.js', 'board-pages.js', 'board-gamestats.js']) {
  const src = readFileSync(root + '/frontend/' + f, 'utf8');
  // The tell is a unit postfix sitting next to a power-of-ten divisor.
  const ladderish = /(1e18|1e12|1e9|Math\.pow\(10,\s*(?:18|12|9|6|3))[\s\S]{0,120}?['"](?:Tg|Kg|TW|MW|KW|μg|mg)['"]/.test(src);
  check(f + ' does not carry its own ladder', !ladderish);
}
const board = readFileSync(root + '/frontend/board.js', 'utf8');
check('…and board.js uses the shared one', /window\.StructsUnits/.test(board));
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
  ['board.html', 'board.js aliases the ladders at module load'],
  ['index.html', 'the debug panel formats Alpha, ore and power'],
]) {
  const src = readFileSync(root + '/frontend/' + html, 'utf8');
  check(html + ' loads units.js — ' + why, /src="units\.js"/.test(src));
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
  for (const [kind, fn] of [['alpha', 'format_alpha'], ['ore', 'format_ore'], ['power', 'format_power']]) {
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

console.log(failures ? `\n${failures} failing check(s)` : '\nall checks passed');
process.exit(failures ? 1 : 0);
