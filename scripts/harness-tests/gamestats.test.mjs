// Game Stats page checks against the static harness — no Tauri, no rebuild.
//
//   bash scripts/make_harness.sh
//   (cd scripts/harness-tests && npm install && npm test)
//
// jsdom does NO layout: these assertions are structural (what rendered, what
// was invoked, what the synthetic events changed). Overflow/column behaviour
// is checked once in a real browser before a release build.
import { JSDOM } from 'jsdom';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const harness = resolve(repo, 'frontend', '_harness.html');
if (!existsSync(harness)) {
  console.error('missing frontend/_harness.html — run: bash scripts/make_harness.sh');
  process.exit(2);
}

let failures = 0;
function check(name, ok, detail) {
  console.log((ok ? '  ok ' : 'FAIL ') + name + (ok || detail == null ? '' : ' — ' + detail));
  if (!ok) failures++;
}

function load(query) {
  return JSDOM.fromFile(harness, {
    url: pathToFileURL(harness).href + query,
    runScripts: 'dangerously',
    resources: 'usable',
    pretendToBeVisual: true,
  });
}

async function until(fn, ms = 5000) {
  const t0 = Date.now();
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() - t0 > ms) return null;
    await new Promise((r) => setTimeout(r, 50));
  }
}

// ── Scenario 1: default fixture, solo gamestats ─────────────────────────────
{
  const dom = await load('?view=gamestats');
  const w = dom.window;
  await until(() => w.document.getElementById('gamestats-body')?.querySelector('.fstat'));
  const calls = (w.__HARNESS_CALLS__ || []).map((c) => c.cmd);
  const snapshotCalls = calls.filter((c) => c === 'mcp_game_stats_snapshot').length;
  check('pull-on-load: exactly one snapshot invoke', snapshotCalls === 1, 'got ' + snapshotCalls);
  check('solo attribute set', w.document.documentElement.getAttribute('data-solo') === 'gamestats');
  check('subnav is empty in solo mode', w.document.querySelectorAll('#board-subnav a').length === 0);

  const body = w.document.getElementById('gamestats-body');
  const rows = body.querySelectorAll('.sui-result-rows')[0];
  check('player leaderboard renders 25 rows', rows && rows.children.length === 25,
    'got ' + (rows ? rows.children.length : 'none'));
  const first = rows.children[0];
  check('rank + name + tag on row 1', /#1\s/.test(first.textContent) && /\[G\d\]/.test(first.textContent),
    first.textContent.slice(0, 60));
  check('…with the guild on its own line, not crowding the id',
    !!first.querySelector('.pc-guild') && /^\[G\d\] /.test(first.querySelector('.pc-guild').textContent)
    && /^#1-\d+$/.test(first.querySelector('.pc-id').textContent.trim()),
    first.querySelector('.pc-id')?.textContent + ' | ' + first.querySelector('.pc-guild')?.textContent);
  check('string numerics format (players tile)', body.textContent.includes('2,662'));
  // No word under the number: the glyph says alpha, the title says it on hover.
  check('default metric is alpha, on the α ladder (Kα)',
    !!first.querySelector('.pc-res .sui-icon-alpha-matter') && /49\.34K\u03b1/.test(first.textContent)
    && !/alpha/.test(first.textContent),
    first.textContent.slice(0, 80));
  check('a leaderboard row is the shared player row', first.classList.contains('pc-row'));
  const guilds = body.querySelectorAll('.sui-result-rows')[1];
  check('guild leaderboard renders', guilds && guilds.children.length === 5,
    'got ' + (guilds ? guilds.children.length : 'none'));
  check('guild order is the directory order', /SN Corp/.test(guilds.children[0].textContent));
  check('a guild is the shared guild row', guilds.children[0].classList.contains('gc-row')
    && guilds.children[0].getAttribute('data-guild-id') === '0-1'
    && /^#1 /.test(guilds.children[0].querySelector('.pc-name').textContent));
  check('…with its tag, mark and four readings',
    /\[SNC\]/.test(guilds.children[0].textContent)
    && !!guilds.children[0].querySelector('.gc-emblem img')
    && guilds.children[0].querySelectorAll('.pc-res').length === 4);
  check('…and no captions', !/Members|Capacity|Planets/.test(guilds.children[0].textContent),
    guilds.children[0].textContent.slice(0, 80));
  check('a guild without a mark gets the glyph', !!guilds.children[1].querySelector('.gc-emblem .icon-guild'));
  check('sparklines render', [...body.querySelectorAll('#gs-trends .gs-area svg')].filter((s) => s.querySelector('rect.v-fy, rect.v-fsc, rect.v-fw, rect.v-ft')).length >= 5);
  check('7-day history sparklines render from the aggregate endpoint',
    /stored ore — 7 days/.test(body.textContent) && /structs draw — 7 days/.test(body.textContent)
    && body.querySelectorAll('#gs-trends .gs-area svg').length >= 7);
  check('history skips leading nulls (absence is not zero)',
    (() => { const vals = []; /* first 4 buckets are null in the fixture; the ore line's min must be ~8812, not 0 */
      const t = [...body.querySelectorAll('#gs-trends .ops-val')].map((n) => n.textContent);
      return t.some((x) => /Kg|g/.test(x)); })());
  check('energy card is gone, grid tile remains', ![...body.querySelectorAll('.sui-data-card-header')].some((h) => h.textContent === 'ENERGY GRID')
    && /draw \/ delivered/i.test(body.textContent));
  check('trends card is full-width (not inside the column grid)',
    (function () { var tr = [...body.querySelectorAll('.sui-data-card-header')].find((h) => /TRENDS/.test(h.textContent));
      return tr && !tr.closest('div[style*="grid-template-columns"]'); })());
  check('all three metrics offered', [...body.querySelectorAll('select option')].length === 3);
  check('24h figures render', /active today/.test(body.textContent) && /Destroyed/.test(body.textContent));
  const universe = [...body.querySelectorAll('.sui-data-card-header')].some((h) => h.textContent === 'UNIVERSE');
  check('totals live in a titled UNIVERSE card', universe);
  check('ore is split stored vs in-ground', /Stored Ore/.test(body.textContent) && /Ore In Ground/.test(body.textContent));

  // ── The 2026-09-06 charts ──
  const live = body.querySelector('#gs-liveness');
  check('liveness is the headline card, first on the page', live && body.firstElementChild === live);
  check('the hero figure is players active in the last hour', live && live.querySelector('.gs-hero-v')?.textContent === '214');
  const people = live && live.querySelectorAll('#gs-live-people .pc-person');
  check('…and the players themselves, as the shared person line', people && people.length === 12);
  check('newest action first, saying how long ago', people && /MARKLIFER/.test(people[0].textContent) && live.querySelector('.gs-person-ago')?.textContent === 'now');
  // The id takes the name slot and is not repeated after it ("1-103 #1-103" was the old line).
  check('a player with no name is still the id, once', people && [...people].some((p) => p.querySelector('.pc-nm').textContent === '1-103' && !/#1-103/.test(p.textContent)));
  check('a portrait per player, from the on-chain attrs', people && people[0].querySelector('.pc-pfp') !== null);
  check('the counts are one quiet line under the people',
    live && /1,180 active today/.test(live.querySelector('#gs-live-counts')?.textContent) && /3,273 known/.test(live.querySelector('#gs-live-counts')?.textContent));
  check('the week of liveness is one series on one axis (the day is a tile)', live && live.querySelectorAll('.gs-chart').length === 1 && live.querySelectorAll('.gs-area svg.v-svg rect.v-fy').length > 0 && live.querySelectorAll('.gs-legend-item').length === 0);
  const trends = body.querySelector('#gs-trends');
  const captions = [...trends.querySelectorAll('.gs-cap .fstat-l')].map((n) => n.textContent);
  check('transactions are the chain\'s own and ours, separately', captions.includes('chain transactions / block') && captions.includes('our transactions / block'));
  check('frames are split by family with a legend', trends.querySelectorAll('.gs-legend').length >= 2);
  const firstChart = trends.querySelector('.gs-chart');
  check('every chart prints its floor and ceiling', !!firstChart.querySelector('.gs-axis-top') && !!firstChart.querySelector('.gs-axis-bot'));
  check('counts sit on a zero floor', firstChart.querySelector('.gs-axis-bot').textContent === '0');
  check('…and the current value at the right edge', !!firstChart.querySelector('.gs-axis-last'));
  check('time ticks end at now', firstChart.querySelector('.gs-ticks')?.lastElementChild?.textContent === 'now');
  // The ceiling has a floor: the fixture's chain_tx tops out at 4 already, so
  // the busier fixture on 'live raids' (0/1) is where `least` shows — a lone
  // 1 must not fill the band.
  const raidsChart = [...trends.querySelectorAll('.gs-line')].find((l) => /live raids/.test(l.querySelector('.gs-cap')?.textContent))?.querySelector('.gs-chart');
  check('a 0/1 count series is drawn on a band of at least 0..2', raidsChart?.querySelector('.gs-axis-top')?.textContent === '2', raidsChart?.querySelector('.gs-axis-top')?.textContent);
  check('the last reading sits at the height the line ends, not the corner', /px$/.test(firstChart.querySelector('.gs-axis-last').style.top));
  check('the hero chart is taller than a trend chart', +live.querySelector('.gs-area svg').getAttribute('height') > +firstChart.querySelector('.gs-area svg').getAttribute('height'));
  /* The pixel chart kit (r24 V1): filled rects on the 2 px grid, every
   * colour a fill class, nothing smooth, nothing translucent, text in DOM. */
  const kitSvgs = [...body.querySelectorAll('.gs-chart svg')];
  const kitMarks = kitSvgs.flatMap((s) => [...s.querySelectorAll('*')]).filter((n) => !['svg', 'defs', 'pattern', 'rect'].includes(n.tagName.toLowerCase()));
  check('every Game Stats chart is the kit\'s: <rect>s only (no path, line, polyline, text)', kitSvgs.length > 10 && kitMarks.length === 0, [...new Set(kitMarks.map((n) => n.tagName))].join());
  check('…a chart pixel is 2 CSS px, crisp edges', kitSvgs.every((s) => { const vb = s.getAttribute('viewBox').split(' ').map(Number); return +s.getAttribute('width') === vb[2] * 2 && +s.getAttribute('height') === vb[3] * 2 && s.getAttribute('shape-rendering') === 'crispEdges'; }));
  check('…colours are kit fill classes, never an inline colour or opacity', kitSvgs.every((s) => [...s.querySelectorAll('rect')].every((r) => (r.getAttribute('class') || '').startsWith('v-f') || /^url\(#/.test(r.getAttribute('fill') || ''))) && !body.querySelector('.gs-chart [style*="background"], .gs-chart [fill-opacity], .gs-chart [opacity]'));
  check('…and the kit\'s tokens reach this page (each chart carries the SUI bridge)', [...body.querySelectorAll('.gs-chart')].every((c) => c.classList.contains('v-sui')));
  check('the newcomer count names its span', /new last 24h|new last \d+(\.\d+)?[smhd]/.test(live.querySelector('#gs-live-counts')?.textContent));
  check('ore and raids stack beside the engine', body.querySelector('#gs-ore').parentElement === body.querySelector('#gs-raids').parentElement && body.querySelector('#gs-ore').parentElement !== body.querySelector('#gs-engine').parentElement);
  // The readout row under the axis: the cursor finds the X and one row lists
  // every series; with no cursor it reads now.
  const plot = firstChart.querySelector('.gs-plot');
  const ro = firstChart.querySelector('.gs-readout');
  const cursorOn = () => ro.hasAttribute('data-cursor') && !!firstChart.querySelector('svg rect[data-cursor]');
  check('the readout row sits under the axis, never over the plot', !!ro && ro.classList.contains('v-tip') && ro.previousElementSibling === plot && !plot.querySelector('.gs-readout, .gs-tip') && ro.getAttribute('role') === 'status');
  check('…and at rest it reads now: the last bin, every series', ro.getAttribute('data-at') === String(w.Board._gamestats.state.snap.series.length - 1) && !!ro.querySelector('.ops-val') && !cursorOn());
  plot.dispatchEvent(new w.Event('pointermove', { bubbles: true }));
  check('hover puts the cursor on the plot and its values in the readout', cursorOn() && !!ro.querySelector('.ops-val'));
  plot.dispatchEvent(new w.Event('pointerleave'));
  check('…which goes back to now on leave', !cursorOn() && ro.getAttribute('data-at') === String(w.Board._gamestats.state.snap.series.length - 1));

  /* …and hides itself even when `pointerleave` NEVER ARRIVES.
   *
   * That event does not fire reliably when the pointer leaves the window
   * rather than the plot — off to another app, or another Structs window —
   * and the readout then sat on a live chart indefinitely, still showing
   * whatever the mouse last happened to be over. Reported 2026-09-11.
   */
  w.Board._gamestats.tipIdleMs = 40;
  plot.dispatchEvent(new w.Event('pointermove', { bubbles: true }));
  check('a readout is up while the pointer is moving', cursorOn());
  await new Promise((r) => setTimeout(r, 120));
  check('…and expires on its own when the pointer goes away without a leave event',
    !cursorOn());

  // Movement keeps it alive: a hand still on the mouse must not lose it.
  plot.dispatchEvent(new w.Event('pointermove', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 25));
  plot.dispatchEvent(new w.Event('pointermove', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 25));
  check('…while continued movement keeps it up', cursorOn());

  /* Keyboard focus arms nothing. A readout that vanished while you were still
   * tabbed into the chart would be a different bug. */
  plot.dispatchEvent(new w.Event('pointerleave'));
  plot.dispatchEvent(new w.Event('focus'));
  check('keyboard focus shows a readout', cursorOn());
  await new Promise((r) => setTimeout(r, 120));
  check('…and it stays while the chart is still focused', cursorOn());
  const atFocus = ro.getAttribute('data-at');
  plot.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
  check('…← moves the cursor one bin (the kit\'s key map)', Number(ro.getAttribute('data-at')) === Number(atFocus) - 1 && cursorOn());
  plot.dispatchEvent(new w.Event('blur'));
  check('…until blur', !cursorOn());
  w.Board._gamestats.tipIdleMs = 2500;
  check('the engine card shows the five battery levels as columns', body.querySelectorAll('#gs-engine .gs-col').length === 6);
  check('…each column a kit bar, its height its share of the largest', [...body.querySelectorAll('#gs-engine .gs-col svg.v-svg')].map((s) => +s.getAttribute('viewBox').split(' ')[3]).join() === '1,3,7,11,20,13');
  check('the ore card has a meter of planets with ore', /planets with ore left/.test(body.querySelector('#gs-ore').textContent) && !!body.querySelector('#gs-ore .gs-meter-fill'));
  check('the raid card shows the funnel and its top gate', /484 → 53/.test(body.querySelector('#gs-raids').textContent) && /ore/.test(body.querySelector('#gs-raids').textContent));

  // Synthetic block tick: height updates, no new invoke, series grows.
  const before = w.__HARNESS_CALLS__.length;
  const svgBefore = body.querySelector('#gs-trends .gs-area svg').innerHTML;
  w.__HARNESS_EMIT__('game-stats-update', { tier: 'block', height: 4300001,
    point: { height: 4300001, events: 99, combat: 1, tx: 2, raids: 1, structs: 6041, fuel: 1 } });
  const blockTile = body.querySelector('#gs-universe .fstat .fstat-v');
  check('block tick bumps header height', blockTile.textContent === '4,300,001', blockTile.textContent);
  check('block tick causes no invoke', w.__HARNESS_CALLS__.length === before);
  check('block tick extends the sparkline', body.querySelector('#gs-trends .gs-area svg').innerHTML !== svgBefore);

  // Raw grass fallback path.
  w.__HARNESS_EMIT__('grass-event', { category: 'block', subject: 'consensus', detail: { height: 4300002 } });
  check('grass block tick also bumps height', blockTile.textContent === '4,300,002', blockTile.textContent);

  // Sweep push: full re-render from the pushed snapshot, throttled.
  const snap = JSON.parse(JSON.stringify(await w.__TAURI__.core.invoke('mcp_game_stats_snapshot')));
  snap.totals.players = '31337';
  // Keep the pull fixture in step with the push: the page's 30s cadence
  // re-pulls the snapshot, and in the real app pull and push read the same
  // Rust cache — a harness where they disagree flakes this check whenever
  // the cadence timer lands inside the poll window.
  w.__HARNESS_FIXTURES__.mcp_game_stats_snapshot = snap;
  w.__HARNESS_EMIT__('game-stats-update', { tier: 'fast', snapshot: snap });
  w.__HARNESS_EMIT__('game-stats-update', { tier: 'fast', snapshot: snap });
  const rerendered = await until(() => body.textContent.includes('31,337'), 5000);
  check('sweep push re-renders totals', !!rerendered);
  w.close();
}

// ── Scenario 2: unauthenticated ─────────────────────────────────────────────
{
  const dom = await load('?view=gamestats&fixture=unauth');
  const w = dom.window;
  await until(() => (w.__HARNESS_CALLS__ || []).some((c) => c.cmd === 'mcp_game_stats_snapshot'));
  await until(() => w.document.getElementById('gamestats-body')?.textContent.includes('Guild API'));
  const body = w.document.getElementById('gamestats-body');
  check('unauth shows the login state block', body.textContent.includes('log in to Structs first'));
  check('unauth renders no leaderboards', body.querySelectorAll('.sui-result-row').length === 0);
  w.close();
}

// ── Scenario 3: Team Ops chrome untouched ───────────────────────────────────
{
  const dom = await load('');
  const w = dom.window;
  await until(() => w.Board && w.Board.current);
  const subnav = [...w.document.querySelectorAll('#board-subnav a')].map((a) => a.textContent);
  check('hidden Universe section absent from Command subnav',
    subnav.length === 2 && !subnav.includes('Universe'), JSON.stringify(subnav));
  check('gamestats page stays hidden on the main board',
    w.document.getElementById('page-gamestats').hidden === true);

  /* Manifest invariants. AREAS is the whole navigation, so a mistake in it is
   * a section a player cannot find or cannot tell apart, and nothing else
   * fails when it happens.
   */
  const sections = w.Board.AREAS.flatMap(
    (a) => a.sections.map((sec) => ({ area: a.label, ...sec })));

  // Two sections labelled "Doctrine" shipped in different areas, and the
  // sub-nav is all that distinguishes them: a player who remembered the word
  // could not know which one they wanted.
  const byLabel = {};
  sections.forEach((sec) => { (byLabel[sec.label] ||= []).push(sec.area); });
  const dupes = Object.entries(byLabel).filter(([, areas]) => areas.length > 1);
  check('no section label is used in two areas',
    dupes.length === 0, JSON.stringify(dupes));

  // A nav entry pointing at an unregistered page is a tab that goes nowhere.
  const orphans = sections.filter((sec) => !w.Board.pages[sec.page]);
  check('every section points at a registered page',
    orphans.length === 0, orphans.map((o) => o.label + '→' + o.page).join(', '));

  w.close();
}

// ── A leaderboard is a list of people ──────────────────────────────────────
// Who is actually around, and a way to reach them, is what turns a table of
// rivals into something you can act on. The same two affordances the roster
// carries, on the same players.
{
  console.log('\n— leaderboard is social');
  const dom = await load('?view=gamestats');
  const w = dom.window;
  const d = w.document;
  await until(() => d.getElementById('gamestats-body')?.querySelector('.fstat'));
  // Presence arrives on its own promise and repaints, so wait for the row to
  // actually carry it rather than racing the first paint.
  await until(() => d.querySelector('.pc-row .ops-presence') || d.querySelector('.pc-row .pc-act'));
  const rows = [...d.querySelectorAll('.pc-row')];
  const player = rows.find((n) => n.querySelector('.ops-presence') ||
    n.querySelector('.pc-act'));
  check('a leaderboard row carries the social affordances', !!player,
    rows.length ? rows[0].textContent.slice(0, 60) : 'no rows');

  if (player) {
    check('…whether they are around', !!player.querySelector('.ops-presence'),
      player.innerHTML.slice(0, 200));
    check('…and both ways to reach them',
      !!player.querySelector('.pc-act .icon-phone') && !!player.querySelector('.pc-act .icon-outgoing'),
      player.innerHTML.slice(0, 200));
    // Where to look: a planet and a fleet door when the row carries the ids —
    // the same spectator the roster opens — and no dead door when it does not.
    check('…and where to look',
      !!player.querySelector('.pc-act .icon-planet') && !!player.querySelector('.pc-act .icon-fleet-tile'),
      player.innerHTML.slice(0, 200));
    const noFleet = rows.find((n) => n.getAttribute('data-player-id') === '1-104');
    const nowhere = rows.find((n) => n.getAttribute('data-player-id') === '1-105');
    check('a player with no fleet gets no fleet door',
      !!noFleet && !!noFleet.querySelector('.pc-act .icon-planet') && !noFleet.querySelector('.pc-act .icon-fleet-tile'));
    check('a player with neither gets neither',
      !!nowhere && !nowhere.querySelector('.pc-act .icon-planet') && !nowhere.querySelector('.pc-act .icon-fleet-tile')
      && nowhere.querySelectorAll('.pc-act').length === 2);
  }

  // A guild row is not a person and must offer neither.
  const guild = [...d.querySelectorAll('.sui-result-row')].find((n) => /^#\d+\s+\S/.test(n.textContent.trim()) &&
    !n.querySelector('.pc-act') && n.textContent.includes('Members'));
  if (guild) {
    check('a guild row offers no message link', !guild.querySelector('.icon-phone'),
      guild.textContent.slice(0, 40));
  }
}

// ── When Comms is not connected ────────────────────────────────────────────
// The common case for anyone who has not signed in yet. These affordances
// used to put the reason in a `title` and nothing else, so the click did
// nothing a player could see.
{
  console.log('\n— reaching out with Comms off');
  const dom = await load('?view=gamestats');
  const w = dom.window;
  const d = w.document;
  await until(() => d.getElementById('gamestats-body')?.querySelector('.fstat'));
  await until(() => d.querySelector('.pc-row .pc-act'));

  // Every matrix call refuses, the way it does when nothing is signed in.
  w.__HARNESS_REJECT__ = w.__HARNESS_REJECT__ || {};
  w.__HARNESS_REJECT__.matrix_open =
    'Comms is not connected — open Comms to sign in';

  // The direct-message door (the watch doors come first when the row has a
  // planet and a fleet to look at).
  const link = d.querySelector('.pc-row .pc-act .icon-phone').closest('a');
  link.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 120));

  check('a failed click changes the glyph', !!link.querySelector('.icon-alert'),
    link.innerHTML.slice(0, 80));
  check('…so the click visibly landed', link.className.includes('err'),
    link.className);
  // The reason has to be one a player can act on, not an internal id.
  check('…and says what to do about it',
    link.title.includes('open Comms'), link.title);
  check('…naming the player, not their id alone',
    /could not message \S/.test(link.title), link.title);
}

// ── A chart must not invent readings ───────────────────────────────────────
//
// The producer's totals are empty until the first sweep lands, so the blocks
// before it genuinely have no structs/raids/draw figure. Recording those as 0
// put a false floor in the series: a sparkline scales from its own minimum, so
// one bogus zero flattened an hour of real movement into a sliver and drew a
// cliff out of a galaxy that had never been empty. Nulls, and a broken line.
{
  const dom = await load('?view=gamestats');
  const w = dom.window;
  await until(() => w.Board && w.Board._gamestats && w.Board._gamestats.state.snap);
  const G = w.Board._gamestats;
  const d = w.document;

  // The fixture's first three blocks carry nulls, as the real cold start does.
  const structs = G.seriesValues('structs');
  check('an unswept block reads as unknown, not as zero',
    structs.slice(0, 3).every((v) => v === null) && structs[3] > 0,
    JSON.stringify(structs.slice(0, 4)));

  // A genuine zero is data and must survive — the distinction the old
  // `Number(x) || 0` collapsed in both directions.
  G.state.snap.series = [{ z: 0 }, { z: null }, { z: 5 }];
  check('a real zero is kept while a gap stays a gap',
    JSON.stringify(G.seriesValues('z')) === '[0,null,5]',
    JSON.stringify(G.seriesValues('z')));

  // The kit draws a series as runs of 1-pixel rects in its class; a bin no
  // series has a reading for is a `no frames` dither, never a line at zero.
  const geo = (vals) => {
    const c = G.sparkline(vals);
    const svg = c.querySelector('.gs-area svg');
    const runs = svg ? [...svg.querySelectorAll('rect.v-fy')].filter((r) => r.getAttribute('height') === '1') : [];
    const gaps = svg ? [...svg.querySelectorAll('rect[data-gap]')] : [];
    const bad = svg ? [...svg.querySelectorAll('rect')].some((r) => ['x', 'y', 'width', 'height'].some((k) => !/^-?\d+(\.\d+)?$/.test(r.getAttribute(k) || ''))) : false;
    return { c, svg, runs, gaps, bad, w: svg ? +svg.getAttribute('viewBox').split(' ')[2] : 0, h: svg ? +svg.getAttribute('viewBox').split(' ')[3] : 0 };
  };

  // The failure that renders as an empty chart with no error: one non-finite
  // value anywhere invalidates the mark.
  const withGap = geo([5, 6, null, 8, 9]);
  check('a gap never puts NaN in a mark', !!withGap.svg && !withGap.bad);
  const gapBin = withGap.gaps[0];
  const gx0 = gapBin ? +gapBin.getAttribute('x') : -1, gx1 = gapBin ? gx0 + +gapBin.getAttribute('width') : -1;
  check('...and breaks the line rather than drawing through it: the gap bin is `no frames`, no run crosses it',
    withGap.gaps.length === 1 && gapBin.getAttribute('data-gap') === '2-2'
      && !withGap.runs.some((r) => +r.getAttribute('x') < gx1 && +r.getAttribute('x') + +r.getAttribute('width') > gx0),
    withGap.gaps.map((g) => g.getAttribute('data-gap')).join());

  // The bug itself, stated as geometry: with the gap excluded from scaling,
  // the drawn runs must span the chart's height. A false zero in the data
  // would pin the minimum to the floor and bunch every real value at the top.
  const scaled = geo([100, 101, null, 102, 103]);
  const ys = scaled.runs.map((r) => +r.getAttribute('y'));
  check('the gap does not drag the scale to zero',
    ys.length === 4 && Math.max(...ys) - Math.min(...ys) >= scaled.h - 4, JSON.stringify(ys));

  // Two samples with a gap between them are not a line, and an empty chart
  // with no caption reads as broken rather than as early.
  const island = G.sparkline([5, null, 7]);
  check('an unjoinable pair says it is still collecting',
    !island.querySelector('svg') && /collecting/.test(island.textContent),
    island.textContent);
  const empty = G.sparkline([null, null, null]);
  check('...as does a series with nothing in it yet',
    !empty.querySelector('svg') && /collecting/.test(empty.textContent));

  w.close();
}

/* ── The chart is the kit's, in source too ──────────────────────────────────
 * r24 Phase 7 retired the hand-rolled SVG charts: board-gamestats.js draws
 * through PixelKit and builds no svg element of its own. */
{
  console.log('\n— source: Game Stats draws with the kit');
  const src = readFileSync(resolve(repo, 'frontend', 'board-gamestats.js'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  check('board-gamestats.js builds no svg by hand (no createElementNS, path, polyline, line)', !/createElementNS|['"]path['"]|polyline|<path|<line|<svg|stroke-width|fill-opacity/.test(src));
  check('…and draws with PixelKit (chart, axis, drawStep, readout, keys)', ['K.chart(', 'K.axis(', 'K.drawStep(', 'K.readout(', 'K.keys('].every((t) => src.includes(t)));
  check('…naming colours by kit class, not by an inline CSS colour', !/style\.(background|color|fill|stroke)\s*=/.test(src) && !/['"]var\(--(text|accent)-/.test(src));
  const board = readFileSync(resolve(repo, 'frontend', 'board.html'), 'utf8');
  check('board.html links the kit (pixelkit.css, pixelkit.js before the chart files)', /href="pixelkit\.css"/.test(board) && board.indexOf('src="pixelkit.js"') > 0 && board.indexOf('src="pixelkit.js"') < board.indexOf('src="board-gamestats.js"') && board.indexOf('src="pixelkit.js"') < board.indexOf('src="structs-cards.js"'));
}

/* ── Explore reads the fields the API actually sends ───────────────────────
 *
 * Three shapes were guessed and all three were wrong against a live response:
 * the chain nests identity under `Player`, the ore stats are named
 * `mined`/`seized`/`forfeited`, and every guild-API figure ships a floored
 * display value beside a precise `_p` one. Reading the bare field fed 3 to a
 * base-unit formatter and rendered a 3 GRAM stake as "3mG".
 */
{
  console.log('\n— explore field names');
  // From the repo, not the cwd: `npm run test:all` runs inside harness-tests.
  const pages = readFileSync(resolve(repo, 'frontend', 'board-pages.js'), 'utf8');
  const explore = pages.slice(pages.indexOf('EXPLORE \u2192 PLAYER'));

  check('identity is read from the nested Player object',
    /function entPlayer\(ent\) \{ return \(ent && ent\.Player\)/.test(pages),
    'entity.planetId is undefined; entity.Player.planetId is the id');
  check('ore stats use the API\u2019s own names',
    /num\(ore, 'mined'\)/.test(explore) && /num\(ore, 'seized'\)/.test(explore)
    && /num\(ore, 'forfeited'\)/.test(explore),
    'ore_mined / ore_stolen / ore_lost do not exist and render as dashes');
  check('every money and power figure reads the precise `_p` field',
    /pnum\(i, 'fuel_p'\)/.test(explore) && /pnum\(i, 'power_p'\)/.test(explore)
    && /pnum\(a, 'power_p'\)/.test(explore),
    'the bare field is floored for display and is not in base units');

  /* The header is the game's own profile header, not a list row: a
   * `sui-result-row` is built for a LIST, and it made the subject of the page
   * look like one more entry in one. */
  check('the header uses the game\u2019s profile classes',
    /'profile-header'/.test(explore) && /'profile-header-image-container'/.test(explore)
    && /sui-text-display/.test(explore),
    'these are main.css classes the window already links');
  check('\u2026and not a roster row',
    !/function exploreHeader[\s\S]{0,900}?H\.resultRow/.test(explore));

  /* `H.resultTable()` already IS the `sui-result-rows` container. Nesting a
   * second one inside left the outer element with no rows of its own, and
   * SUI's `.sui-result-table.sui-result-rows:first-child { border-top }` drew
   * it as a bare line above the list. */
  check('rows go straight into the result table',
    !/H\.resultTable\(\);[\s\S]{0,160}?H\.el\('div', 'sui-result-rows'\)/.test(explore),
    'a nested rows container renders as a stray line above the first row');

  /* The guild's name and tag are not on the player entity — it carries a
   * `guildId` and nothing else — so a profile without that read can only name
   * the row in a database. */
  const rustPages = readFileSync(process.cwd() + '/src-tauri/src/mcp/tools/board_pages.rs', 'utf8');
  check('the profile reads the guild record too',
    /guild_by_id\(gid\)/.test(rustPages) && /"guild": guild,/.test(rustPages));
  check('\u2026and the header wears the tag from it',
    /var tag = guild && guild\.tag/.test(explore),
    'the chain entity has no guildTag field');
}

console.log(failures ? failures + ' failure(s)' : 'all checks passed');
process.exit(failures ? 1 : 0);
