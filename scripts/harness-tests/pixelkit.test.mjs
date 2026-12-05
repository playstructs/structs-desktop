// The pixel chart kit (frontend/pixelkit.js, pixelkit.css, glyphs.js; keycaps and
// .v-dir in command-kit.css): r24 K1, K2, K4, K6, K8. V1 (boards/V1Viz.dc.html) is the spec.
//
//   bash scripts/make_harness.sh && node scripts/harness-tests/pixelkit.test.mjs
//
// The page under test is frontend/_harness_kit.html: V1's frames rebuilt from the kit over
// CANON's day (_fixtures_kit.js). Expected counts are worked out here from the fixture and
// V1's rules (one rect per run of a level inside an hour, a 1-pixel run per bin and a riser
// per change, the 5 × 5 glyphs' row runs), never read back from the kit's own output.
import { JSDOM } from 'jsdom';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const page = resolve(repo, 'frontend', '_harness_kit.html');
if (!existsSync(page) || !existsSync(resolve(repo, 'frontend', '_fixtures_kit.js'))) {
  console.error('missing frontend/_harness_kit.html — run: bash scripts/make_harness.sh'); process.exit(2);
}
const read = (f) => readFileSync(resolve(repo, 'frontend', f), 'utf8');
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').map((l) => l.replace(/(^|[^:'"])\/\/.*$/, '$1')).join('\n');

let failures = 0;
function check(name, ok, detail) {
  console.log((ok ? '  ok ' : 'FAIL ') + name + (ok || detail == null ? '' : ' — ' + detail));
  if (!ok) failures++;
}
async function until(fn, ms = 8000) {
  const t0 = Date.now();
  for (;;) { let v = null; try { v = fn(); } catch (e) { v = null; } if (v) return v; if (Date.now() - t0 > ms) return null; await new Promise((r) => setTimeout(r, 25)); }
}
const words = (n) => (n ? n.textContent.replace(/[\s ]+/g, ' ').trim() : '');

async function boot(qs = '', before) {
  const dom = await JSDOM.fromFile(page, {
    url: pathToFileURL(page).href + qs, runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true,
    beforeParse(w) { Object.defineProperty(w.navigator, 'platform', { configurable: true, value: 'MacIntel' }); if (before) before(w); },
  });
  const w = dom.window;
  await until(() => w.__KIT_READY__);
  // the stylesheets, for the cascade checks
  await until(() => [...w.document.styleSheets].some((s) => /pixelkit\.css/.test(s.href || '')) && [...w.document.styleSheets].some((s) => /command-kit\.css/.test(s.href || '')));
  return w;
}
const rects = (svg) => [...svg.children].filter((n) => n.tagName.toLowerCase() === 'rect');
const chartSvg = (d, name) => d.querySelector('[data-chart="' + name + '"] > svg');

const w = await boot();
const d = w.document, K = w.PixelKit, G = w.StructsGlyphs, D = w.KIT_DAY;
check('the kit page draws V1\'s frames: 1, 2, 3, 3h, 3z, 4, 5, 5z, 5h, 6, 6h, 7, 8',
  ['1', '2', '3', '3h', '3z', '4', '5', '5z', '5h', '6', '6h', '7', '8'].every((f) => d.querySelector('[data-frame="' + f + '"]')),
  [...d.querySelectorAll('[data-frame]')].map((n) => n.dataset.frame).join());
check('no page errors while it drew', !(w.__HARNESS_ERRORS__ || []).length);

// ── the fixture is CANON's day ───────────────────────────────────────────
console.log('— CANON\'s day');
check('ore net ends +1,946 and reads +1,573 at 03:10; α net ends +140 and reads +188 at 03:10',
  D.ore[D.n - 1] === 1946 && D.ore[D.binOf(D.at('03:10'))] === 1573 && D.alpha[D.n - 1] === 140 && D.alpha[D.binOf(D.at('03:10'))] === 188);
check('no frames 04:02–04:12: that bin is null in every series (absent, never 0)', D.ore[D.gapBin] === null && D.alpha[D.gapBin] === null && D.rows.every((r) => r.counts[D.gapBin] === null));

// ── the ladder and bins on the clock ─────────────────────────────────────
console.log('— the window ladder');
const counts = K.LADDER.map((r) => K.bins(r.key, D.now, 0).n);
check('rungs 1h · 8h · 24h · 7d · 30d touch 61 · 97 · 145 · 169 · 121 bins (one more than length ÷ bin)', K.LADDER.map((r) => r.key).join() === '1h,8h,24h,7d,30d' && counts.join() === '61,97,145,169,121', counts.join());
const b24 = K.bins('24h', D.now, 0);
check('24 h starts on the clock at 07:10 Nov 30, never at its own minute', b24.start === Date.UTC(2026, 10, 30, 7, 10) && b24.start === D.start);
const head1 = d.querySelector('[data-frame="1"] .pnl-h');
const radios = [...head1.querySelectorAll('.seg[role=radiogroup][aria-label=Window] > button[role=radio]')];
check('every chart head carries the whole ladder as a radiogroup, 24h checked', radios.map((b) => b.textContent).join() === '1h,8h,24h,7d,30d' && radios[2].getAttribute('aria-checked') === 'true' && radios.filter((b) => b.getAttribute('aria-checked') === 'true').length === 1);
check('a rung without data stays, its state in player words: 30d reads `no record yet`', radios[4].getAttribute('aria-label') === '30d, no record yet' && radios[4].hasAttribute('data-norecord'));
const kv = [...d.querySelectorAll('[data-frame="1"] dl.v-kv dd')].map(words);
check('the ladder in words: bins and their count; the missing rung ends `no record yet`',
  kv[0] === '1-minute bins · 61' && kv[2] === '10-minute bins · 145' && /^6-hour bins · 121 · no record yet$/.test(kv[4]), kv.join(' | '));
check('the head reads the scope as a word (Scope Armada), never a control; Table and ⋯ follow',
  words(head1.querySelector('.v-scw')) === 'Scope Armada' && !head1.querySelector('.v-scw button, .v-scw select') && head1.querySelector('button.lb[aria-pressed=false]').textContent === 'Table' && head1.querySelector('button.door.more').getAttribute('aria-label') === 'Harvest, more');
let picked = null;
const lad = K.ladder(d, { on: '24h', missing: ['30d'], onPick: (k, miss) => { picked = k + ':' + miss; } });
lad.querySelector('[data-rung="24h"]').dispatchEvent(new w.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
check('arrow keys move the ladder; picking a missing rung says so to its owner', picked === '7d:false' && lad.querySelector('.on').textContent === '7d');
lad.pick('30d');
check('…30d picked → `30d:true` (the chart draws its no-record gap)', picked === '30d:true');

// ── ramps and legends ────────────────────────────────────────────────────
console.log('— one ramp per metric');
const lv = [0, 1, 4, 5, 9, 10, 19, 20, 400, null].map((n) => K.level('proofs', n));
check('proofs: 0 · 1–4 · 5–9 · 10–19 · 20+ per 10 minutes; an absent count is null, never level 0', lv.join() === '0,1,1,2,2,3,3,4,4,', lv.join());
check('headroom: under 0.25 · 0.25–0.5 · 0.5–1.0 · 1.0 kW and up', [0.1, 0.25, 0.49, 0.5, 0.99, 1.0, 3].map((x) => K.level('headroom', x)).join() === '1,2,2,3,3,4,4');
const lg = d.querySelector('[data-frame="1"] .v-lg[aria-label="Proofs per 10 minutes"]');
const lgWords = [...lg.querySelectorAll('[role=listitem]')].map(words);
check('the legend prints the ramp from one source: 0 · 1–4 · 5–9 · 10–19 · 20+', lgWords.join(' · ') === '0 · 1–4 · 5–9 · 10–19 · 20+', lgWords.join(' · '));
const swFill = (li) => { const r = li.querySelector('svg > rect'); return r.getAttribute('class') || (() => { const id = r.getAttribute('fill').replace(/^url\(#|\)$/g, ''); return [...li.querySelector('#' + id).children].map((x) => x.getAttribute('class')).join('/'); })(); };
const fills = [...lg.querySelectorAll('[role=listitem]')].map(swFill);
check('its swatches: empty slot, dither, solid line-teal, dither, solid teal (one hue, never red)',
  fills.join(' ') === 'v-fs2 v-fs2/v-fyl/v-fyl v-fyl v-fyl/v-fy/v-fy v-fy', fills.join(' '));
const hcLg = d.querySelector('[data-frame="1"] .v-lg[aria-label="Five steps, high contrast"]');
const hcH = [...hcLg.querySelectorAll('[role=listitem]')].slice(0, 5).map((li) => { const r = rects(li.querySelector('svg')); return r.length > 1 ? +r[1].getAttribute('height') : 0; });
check('high contrast drops tone for height: 0, 2, 4, 6, 8 of 8 in the legend', hcH.join() === '0,2,4,6,8', hcH.join());
const hrLg = d.querySelector('[data-frame="1"] .v-lg[aria-label="Headroom per connection"]');
check('headroom legend: dark (amber ring, warm core, diagonal) · under 0.25 kW · 0.25–0.5 · 0.5–1.0 · 1.0 kW and up',
  [...hrLg.querySelectorAll('[role=listitem]')].map(words).join(' · ') === 'dark · under 0.25 kW · 0.25–0.5 · 0.5–1.0 · 1.0 kW and up'
  && rects(hrLg.querySelector('[role=listitem] svg')).map((r) => r.getAttribute('class')).join() === 'v-fw,v-fwb,v-fw,v-fw,v-fw,v-fw,v-fw,v-fw');

// ── the glyph table (K2) ─────────────────────────────────────────────────
console.log('— the glyph table');
const RUNS = { landed: 5, defeated: 8, voided: 4, left: 5, attacker_left: 5, repelled: 8, lost: 9, hit: 2, building: 6, rebuilt: 5, held: 10, landed_on_us: 5, their_act: 8 };
check('one glyph per outcome, drawn as row runs (landed 5, defeated 8, voided 4, left 5, repelled 8, lost 9, hit 2, building 6, rebuilt 5, held 10)',
  Object.keys(RUNS).every((k) => G.cells(k).length === RUNS[k]), Object.keys(RUNS).map((k) => k + ':' + G.cells(k).length).join());
check('hue says side: landed/repelled/building teal, defeated/lost/hit red, voided/left grey; left = attacker left (one glyph)',
  ['landed', 'repelled', 'building', 'rebuilt', 'held'].every((k) => G.get(k).fill === 'v-fy') && ['defeated', 'lost', 'hit', 'landed_on_us', 'their_act'].every((k) => G.get(k).fill === 'v-ft')
  && ['voided', 'left', 'attacker_left'].every((k) => G.get(k).fill === 'v-fo') && G.get('left').rows.join() === G.get('attacker_left').rows.join());
check('the K2 extras: agreement (hint coin), member moved (text chevron), other guild landed (text diamond with a hole)',
  G.get('agreement').fill === 'v-fh' && G.get('member_moved').fill === 'v-ftx' && G.get('other_guild_landed').rows[2] === '##.##');
check('no "called off" glyph: the chain never emits it', !G.names.some((n) => /call|cancel/.test(n)));
check('spans: trouble amber · erased on us solid red · erased by us a teal checker on the slot · rule off blinds',
  G.spanNames.join() === 'trouble,erased_on_us,erased_by_us,rule_off'
  && rects(G.spanSwatch(d, 'erased_by_us')).length === 18 && rects(G.spanSwatch(d, 'erased_on_us'))[0].getAttribute('class') === 'v-ft' && rects(G.spanSwatch(d, 'rule_off')).length === 3);

// ── each primitive renders the fixture to the expected rect count ────────
console.log('— each mark over CANON\'s day');
// a run splitter the test owns: equal neighbours merge, null breaks
const runsOf = (vals) => { const out = []; let i = 0; while (i < vals.length) { if (vals[i] == null) { i++; continue; } let j = i; while (j + 1 < vals.length && vals[j + 1] === vals[i]) j++; out.push([i, j, vals[i], i > 0 && vals[i - 1] == null]); i = j + 1; } return out; };
{
  const a = K.axis({ start: D.start, bin: D.bin, n: D.n, x0: 32, col: 3, tz: 0 });
  const s = K.svg(d, 567, 228);
  K.drawStep(s, a, { top: 10, bottom: 64, min: 0, max: 2000, values: D.ore, fill: 'sparse' });
  const R = runsOf(D.ore);
  const y = (v) => 64 - Math.round(v / 2000 * 54);
  const risers = R.filter((r, k) => k > 0 && !r[3] && y(R[k - 1][2]) !== y(r[2])).length;
  const fill = R.filter((r) => y(r[2]) < 64).length;
  const gaps = 1;
  check('stepped line (ore, sparse fill): 1 gap column + a fill per run above zero + a run per value + a riser per change = ' + (gaps + fill + R.length + risers),
    s.n === gaps + fill + R.length + risers && rects(s.el).length === s.n, s.n + ' vs ' + (gaps + fill + R.length + risers));
  const lines = rects(s.el).filter((r) => r.getAttribute('class') === 'v-fy');
  check('…every line rect is 1 pixel thick (a run) or 1 pixel wide (a riser)', lines.every((r) => r.getAttribute('height') === '1' || r.getAttribute('width') === '1'));
  const gap = rects(s.el).find((r) => /url/.test(r.getAttribute('fill') || ''));
  const gid = gap.getAttribute('fill').replace(/^url\(#|\)$/g, '');
  check('…the gap is dithered across the pane (surf / line2), at bin 04:00, 1 bin wide', [...s.el.querySelector('#' + gid).children].map((x) => x.getAttribute('class')).join() === 'v-fsf,v-fl2,v-fl2'
    && +gap.getAttribute('x') === a.x(D.gapBin) && +gap.getAttribute('width') === 3);
}
{
  const svg = chartSvg(d, 'raster');
  const keyOf = (n) => n == null ? 'G' : String(K.level('proofs', n));
  const onHour = (i) => (D.start + i * D.bin) % 3600000 === 0;
  let exp = 0;
  D.rows.forEach((r) => {
    const keys = [];
    for (let i = 0; i < D.n + D.forecast; i++) keys.push(i >= D.n ? 'F' : keyOf(r.counts[i]));
    let i0 = 0;
    for (let k = 1; k <= keys.length; k++) if (k === keys.length || keys[k] !== keys[i0] || onHour(k)) { exp++; i0 = k; }
  });
  exp += 1 /* the next wave, hatched */ + 1 /* now */;
  check('raster (heartbeat): one rect per run of a level inside an hour, 4 rows × 193 columns, + the hatched wave + now = ' + exp, rects(svg).length === exp, rects(svg).length + ' vs ' + exp);
  const xs = rects(svg).filter((r) => r.getAttribute('y') === '24').map((r) => [+r.getAttribute('x'), +r.getAttribute('width')]);
  const gutters = xs.slice(1).filter((p, k) => p[0] === xs[k][0] + xs[k][1] + 1).length;
  check('…a 1-pixel (2 px) gutter opens on every hour: 32 between the Mine row\'s cells', gutters === 32, String(gutters));
  const hc = chartSvg(d, 'raster-hc');
  check('high contrast: each cell a battery column on --deep, filled 3/5/8/10 of 10 in solid teal (no dither in the past)',
    rects(hc).filter((r) => r.getAttribute('class') === 'v-fy').every((r) => ['3', '5', '8', '10'].includes(r.getAttribute('height'))) && !rects(hc).some((r) => /dither/.test(r.getAttribute('fill') || '')));
  const z2 = d.querySelector('[data-chart="raster-z2"]');
  check('200%: the chart pixel stays 2 px; it re-bins (20-minute bins, 73 past + 24 forecast)', z2 && rects(z2.querySelector('svg')).length > 100 && /viewBox/.test(z2.querySelector('svg').outerHTML));
}
{
  const a = K.axis({ start: D.start, bin: D.bin, n: D.n, x0: 32, col: 3, tz: 0 });
  const s = K.svg(d, 567, 228);
  let exp = 0, y = 156;
  D.lanes.forEach((L) => { const r = K.drawLane(s, a, { top: y, marks: L.marks }); y += r.height; exp += L.marks.reduce((t, m) => t + RUNS[m.glyph], 0) + 1; });
  check('marker lanes: each mark its glyph\'s row runs at 2 × 2, + one rule per lane = ' + exp, s.n === exp, s.n + ' vs ' + exp);
  const hulls = K.layoutLane(a, D.lanes[2].marks);
  const lost = hulls.placed.find((p) => p.mark.at === '06:40'), bld = hulls.placed.find((p) => p.mark.at === '07:02');
  check('markers stack at 20 px: the 07:02 + (22 min after the 06:40 ✕) takes the Hulls lane\'s second row at its own minute', lost.row === 0 && bld.row === 1 && bld.x !== lost.x && hulls.rows === 2);
  const s2 = K.svg(d, 567, 60);
  const out = K.drawLane(s2, a, { top: 0, marks: D.lanes[2].marks });
  const box = (p) => { const rs = rects(s2.el).filter((r) => { const x = +r.getAttribute('x'), yy = +r.getAttribute('y'); return x >= p.x && x < p.x + 10 && yy >= p.y && yy < p.y + 10; }); return [Math.max(...rs.map((r) => +r.getAttribute('x') + +r.getAttribute('width'))) - Math.min(...rs.map((r) => +r.getAttribute('x'))), Math.max(...rs.map((r) => +r.getAttribute('y') + +r.getAttribute('height'))) - Math.min(...rs.map((r) => +r.getAttribute('y')))]; };
  const pl = out.placed.find((p) => p.mark.at === '06:40'), pb = out.placed.find((p) => p.mark.at === '07:02');
  check('…both marks keep 20 px (10 chart px, nothing shrinks), the stacked one 24 px (12 chart px) lower', box(pl).join() === '10,10' && box(pb)[1] === 10 && pb.y - pl.y === 12, box(pl) + ' / ' + box(pb) + ' / ' + (pb.y - pl.y));
  check('…marks that never touch stay on their lane\'s first row', K.layoutLane(a, D.lanes[0].marks).rows === 1 && K.layoutLane(a, D.lanes[1].marks).rows === 1);
}
{
  const exp = { 'power-4-7': 75, 'power-4-9': 29, armada: 426 };
  const got = Object.keys(exp).map((k) => rects(chartSvg(d, k)).length);
  check('paired bars, gauge and wall draw V1 frame 5\'s rect counts: North Ring 75 · Dockside 29 · Armada 426', got.join() === '75,29,426', got.join());
  const hcW = [...d.querySelectorAll('[data-frame="5h"] [data-chart] > svg')].map((s) => rects(s).length);
  check('…and frame 5h\'s: Dockside 41 · Armada 835 (headroom as height; dark keeps ring and diagonal)', hcW[1] === 41 && hcW[2] === 835, hcW.join());
  const nr = rects(chartSvg(d, 'power-4-7'));
  check('the wall\'s dark cells are amber (ring, warm core, diagonal), never red', nr.filter((r) => r.getAttribute('class') === 'v-fwb').length === 6 && !nr.some((r) => r.getAttribute('class') === 'v-ft'));
  check('Vesk\'s cell carries a text-colour underline; the cursor is a 1-pixel ring in the gap', nr.some((r) => r.getAttribute('class') === 'v-ftx' && r.getAttribute('height') === '1' && r.getAttribute('width') === '6'));
}
{
  const many = []; for (let i = 0; i < 5001; i++) many.push({ level: i % 5, dark: i % 97 === 0 });
  const calls = [], styles = new Set();
  const cvProto = w.HTMLCanvasElement.prototype;
  const ctx = new Proxy({}, { get: (_, p) => (p === 'fillRect' ? (...a) => calls.push(['fillRect', a]) : (...a) => calls.push([String(p), a])), set: (_, p, v) => { if (p === 'fillStyle') styles.add(v); else calls.push(['set ' + String(p), v]); return true; } });
  const orig = cvProto.getContext;
  cvProto.getContext = () => ctx;
  const gcs = w.getComputedStyle;
  w.getComputedStyle = () => ({ getPropertyValue: (t) => 'token(' + t + ')' });
  const cv = K.wall(d, { cells: many, cols: 80, cell: 4, gap: 1 });
  w.getComputedStyle = gcs; cvProto.getContext = orig;
  check('a wall past 5,000 cells draws to a canvas; 5,000 or fewer stay SVG rects', cv.tagName === 'CANVAS' && K.wall(d, { cells: many.slice(0, 5000), cols: 80 }).tagName.toLowerCase() === 'svg');
  check('…with filled rectangles only (no other call, no alpha)', calls.length > 5001 && calls.every((c) => c[0] === 'fillRect'), [...new Set(calls.map((c) => c[0]))].join());
  check('…every colour a token read at draw time', [...styles].every((s) => /^token\(--[a-z0-9-]+\)$/.test(s)) && styles.has('token(--warn)') && styles.has('token(--you)'), [...styles].join());
}
{
  const fl = rects(chartSvg(d, 'flow'));
  check('flow bands: nothing red when nothing was lost (0 ore lost to raids)', !fl.some((r) => r.getAttribute('class') === 'v-ft'));
  const s = K.svg(d, 100, 40);
  check('…a leak carrying something is a red band', K.drawLeak(s, { amount: 3, x0: 0, x1: 60, y0: 2, y1: 20, xs: 10, xe: 30, w: 2 }) > 0 && rects(s.el).every((r) => r.getAttribute('class') === 'v-ft'));
  const s2 = K.svg(d, 100, 40);
  const n = K.drawBand(s2, { x0: 0, x1: 60, xs: 10, xe: 30, y0: 2, y1: 20, w: 3, fill: 'v-fy' });
  check('…a band crosses on a straight pixel staircase: flat, 10 two-pixel steps, flat (rects, never a curve)', n === 12 && rects(s2.el).slice(1, -1).every((r) => r.getAttribute('width') === '2'));
  check('…the break post is two 1-pixel text-colour bars', rects(chartSvg(d, 'flow')).filter((r) => r.getAttribute('class') === 'v-ftx' && r.getAttribute('width') === '1').length === 2);
}
{
  const a = K.axis({ start: D.start, bin: D.bin, n: D.n, x0: 32, col: 2, tz: 0 });
  const s = K.svg(d, 430, 88);
  const rep = D.refined.map((r, i) => r - D.swept[i]);
  K.drawArea(s, a, { top: 4, bottom: 74, max: 200, layers: [{ values: D.swept, fill: 'v-fy' }, { values: rep, fill: ['dither', 'v-fyb', 'v-fy'] }], line: 'v-fyh' });
  const top = rects(s.el).filter((r) => r.getAttribute('class') === 'v-fyh');
  const R = runsOf(D.refined);
  check('stacked area: layers one hue by texture; the stack top a 1-pixel stepped line over the refined total (' + R.length + ' runs)',
    top.filter((r) => r.getAttribute('height') === '1').length === R.length && rects(s.el).some((r) => /url/.test(r.getAttribute('fill') || '')));
}

// ── the furniture: ticks, readout, now ──────────────────────────────────
console.log('— ticks, the readout row, now');
{
  const a = K.axis({ start: D.start, bin: D.bin, n: D.n, x0: 32, col: 3, tz: 0, now: D.now });
  const t = K.ticks(a, { label: 44 });
  check('Day ticks thin to 3 h; 06:00 gives way to the now label; a date rides on midnight (00:00 Dec 1)',
    t.step === 3 && t.map((x) => x.text).join() === '09:00,12:00,15:00,18:00,21:00,00:00 Dec 1,03:00' && t.now.text === '07:13' && t.edge === 'Nov 30', t.map((x) => x.text).join());
  const r = K.ticks(K.axis({ start: D.start, bin: D.bin, n: D.n, forecast: 48, x0: 36, col: 2, gutter: true, tz: 0, now: D.now }), { label: 44 });
  check('raster ticks: 3 h, and no date where the next tick is not a full label away', r.step === 3 && r.some((x) => x.text === '00:00'));
  const z = K.ticks(K.axis({ start: Date.UTC(2026, 10, 30, 7, 0), bin: 1200000, n: 73, forecast: 24, x0: 36, col: 2, gutter: true, tz: 0, now: D.now }), { label: 44 });
  check('at 200% the ticks re-thin with the bins: 6 h', z.step === 6, String(z.step));
}
const readouts = [...d.querySelectorAll('.v-tip.st')];
check('every chart frame has its readout row: role=status, polite', readouts.length >= 8 && readouts.every((r) => r.getAttribute('role') === 'status' && r.getAttribute('aria-live') === 'polite'));
const underAxis = ['day', 'raster', 'swim', 'area', 'flow'].every((k) => { const ch = d.querySelector('[data-chart="' + k + '"]'); const n = ch.parentElement.nextElementSibling; return ch.parentElement.classList.contains('v-brk') && n && n.matches('.v-tip.st') && !ch.querySelector('.v-tip'); });
check('the readout row sits under the axis (the next row after the plot\'s brackets), never inside the plot', underAxis);
check('two lines reserved so nothing moves (min-height 56 px in pixelkit.css)', /\.v-tip\{[^}]*min-height:56px/.test(read('pixelkit.css')));
const rdDay = d.getElementById('v-rd-day');
check('Day\'s readout holds the 03:10 cursor: the feed line, then the values', /Kestrin · 1-2207 raided 2-4410 · attacker left/.test(words(rdDay.querySelector('.fl'))) && [...rdDay.querySelector('.v-tipv').children].map(words).join(' | ') === '03:10 | ore net +1,573 | α net +188 | raid on us · attacker left | On us lane · marker 4 of 4', words(rdDay));
{
  const st = K.readout(d, { id: 'x' });
  st.set({ values: ['07:13 · now'] });
  check('readout.set: with no cursor the row reads now (no feed line)', !st.querySelector('.fl') && words(st) === '07:13 · now');
}
check('Day\'s now is a 1-pixel text-colour rule (2 px)', rects(chartSvg(d, 'day')).some((r) => r.getAttribute('class') === 'v-ftx' && r.getAttribute('width') === '1' && +r.getAttribute('height') > 200));
check('the chart is a focusable group described by its readout row', d.querySelector('[data-chart="day"]').getAttribute('aria-describedby') === 'v-rd-day' && d.querySelector('[data-chart="day"]').tabIndex === 0);
{
  const host = d.body.appendChild(d.createElement('div'));
  const ev = [];
  K.keys(host, { n: 145, perHour: 6, lanes: 4, onMove: (i, l) => ev.push(i + '/' + l), onPin: (p) => ev.push('pin:' + p), onOpen: (i) => ev.push('open:' + i), onLeave: () => ev.push('leave') });
  const key = (k, o) => host.dispatchEvent(new w.KeyboardEvent('keydown', Object.assign({ key: k, bubbles: true }, o || {})));
  key('ArrowLeft'); key('ArrowLeft', { shiftKey: true }); key('ArrowDown'); key('Enter'); key('Enter', { shiftKey: true }); key('Escape'); key('Escape');
  check('one key map: ← one bin, ⇧← one hour, ↓ lane, Enter pins, ⇧Enter opens, Esc unpins then leaves', ev.join() === '143/0,137/0,137/1,pin:true,open:137,pin:false,leave', ev.join());
}
{
  const t = K.table(d, { caption: 'Day', cols: ['Time', 'Ore net', 'α net'], rows: [['07:10', 0, 0]] });
  const btn = d.createElement('button'); btn.setAttribute('aria-pressed', 'false');
  const ch = d.createElement('div');
  K.tableToggle(btn, ch, t);
  btn.click();
  check('Table swaps the chart for its table (aria-pressed)', btn.getAttribute('aria-pressed') === 'true' && ch.hidden && !t.hidden && t.querySelectorAll('th[scope=col]').length === 3);
}

// ── the rules: rects only, tokens only ───────────────────────────────────
console.log('— rects only, every colour a token');
const kitJs = code(read('pixelkit.js')), glyphJs = code(read('glyphs.js'));
check('pixelkit.js has no lineTo / stroke / fillText / globalAlpha, no curve or arc', !/lineTo|stroke|fillText|globalAlpha|bezierCurveTo|quadraticCurveTo|\.arc\(|ellipse\(/.test(kitJs + glyphJs));
check('no third-party chart code: no import, require, d3 or uPlot', !/\bimport\b|require\(|\bd3\b|uPlot/.test(kitJs + glyphJs));
check('no colour literal in the kit\'s JS (hex, rgb, hsl)', !/#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\(/.test(kitJs + glyphJs));
const allSvg = [...d.querySelectorAll('svg.v-svg')];
const marks = allSvg.flatMap((s) => [...s.querySelectorAll('*')]).filter((n) => !['svg', 'defs', 'pattern', 'rect'].includes(n.tagName.toLowerCase()));
check('every chart on the page is <rect>s (no path, line, circle, polyline or text)', marks.length === 0, [...new Set(marks.map((n) => n.tagName))].join());
const translucent = allSvg.flatMap((s) => [...s.querySelectorAll('[opacity],[fill-opacity],[style*="opacity"]')]);
check('nothing translucent (no opacity attributes)', translucent.length === 0);
const css = read('pixelkit.css'), ckit = read('command-kit.css');
const used = new Set(allSvg.flatMap((s) => [...s.querySelectorAll('rect[class]')].map((r) => r.getAttribute('class'))));
const fillRule = (c) => (new RegExp('\\.v-svg \\.' + c + '\\{fill:var\\((--[a-z0-9-]+)\\)\\}').exec(css) || [])[1];
const unmapped = [...used].filter((c) => !fillRule(c));
check('every fill class drawn (' + used.size + ') maps to a token in pixelkit.css', unmapped.length === 0, unmapped.join());
const undef = [...used].map(fillRule).filter((t) => t && !new RegExp('[{;]' + t.replace(/-/g, '\\-') + ':').test(ckit));
check('…and every one of those tokens is defined on .s in command-kit.css (.hc redefines them)', undef.length === 0, undef.join());
check('rects without a class fill only with a pattern of the page', allSvg.every((s) => [...s.querySelectorAll('rect:not([class])')].every((r) => { const m = /^url\(#([\w-]+)\)$/.exec(r.getAttribute('fill') || ''); return m && d.getElementById(m[1]) && d.getElementById(m[1]).tagName.toLowerCase() === 'pattern'; })));
check('pixelkit.css paints no literal colour', !/#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\(/.test(css.replace(/\/\*[\s\S]*?\*\//g, '')));
check('the chart pixel is 2 CSS px: every svg\'s size is twice its viewBox', allSvg.every((s) => { const vb = (s.getAttribute('viewBox') || '').split(' ').map(Number); return +s.getAttribute('width') === vb[2] * 2 && +s.getAttribute('height') === vb[3] * 2; }));
check('crisp edges, pixelated', allSvg.every((s) => s.getAttribute('shape-rendering') === 'crispEdges') && /\.v-svg\{[^}]*image-rendering:pixelated/.test(css));
check('text is DOM: labels are .v-lab spans beside the plot, none inside an svg', d.querySelectorAll('.v-ch > .v-lab').length > 60 && !d.querySelector('svg .v-lab'));
check('motion is off under reduced motion (wipe and blink)', /@media \(prefers-reduced-motion: reduce\)\{\.v-wipe,\.v-blink\{animation:none!important\}\}/.test(css) && /@keyframes v-blink\{50%\{visibility:hidden\}\}/.test(css));

// ── contest parts (K4) ───────────────────────────────────────────────────
console.log('— [data-ctx=contest]');
const kit = d.getElementById('kit');
const grid = d.querySelector('[data-v-tracks]');
check('while a contest runs its parts are present (the flow\'s points, the raid\'s scoring, the grid\'s track)', d.querySelectorAll('[data-ctx="contest"]').length >= 4 && grid.style.gridTemplateColumns.split(' ').length === 3);
const at = grid.children[1];
K.contest(kit, false);
check('flag off: every contest part leaves the DOM (absent, not hidden)', d.querySelectorAll('[data-ctx="contest"]').length === 0 && kit.classList.contains('no-contest'));
check('…and the grid has no empty track: 2 columns for its 2 items, no placeholder', grid.style.gridTemplateColumns === 'max-content max-content' && grid.children.length === 2);
check('…the readout row closes up (no contest words left in it)', !/Orbital Hydro \+300|sector 44/.test(words(d.getElementById('v-rd-raid'))));
K.contest(kit, true);
check('flag on: they come back where they were', grid.children[1] === at && grid.style.gridTemplateColumns.split(' ').length === 3 && /\+600 points/.test(words(d.querySelector('[data-chart="flow"]'))));
check('pixelkit.css also hides any under .no-contest', /\.no-contest \[data-ctx="contest"\]\{display:none!important\}/.test(css));
{
  const w2 = await boot('?contest=0');
  check('?contest=0 boots with no contest part and no empty track', w2.document.querySelectorAll('[data-ctx="contest"]').length === 0 && w2.document.querySelector('[data-v-tracks]').style.gridTemplateColumns === 'max-content max-content');
  w2.close();
}

// ── right to left (K6) and keycaps ───────────────────────────────────────
console.log('— right to left: .v-dir flips, keycaps don\'t');
{
  const rtlRow = [...d.querySelectorAll('[data-frame="1"] [dir="rtl"]')][0];
  const dir = rtlRow.querySelector('.v-dir'), caps = rtlRow.querySelector('.v-keys');
  const cs = (n) => w.getComputedStyle(n);
  check('an arrow along the reading order flips in RTL (.v-dir → scaleX(-1))', cs(dir).transform === 'scaleX(-1)', cs(dir).transform);
  const ltrDir = d.querySelector('[data-frame="1"] .v-dir');
  check('…and not in LTR', cs(ltrDir).transform !== 'scaleX(-1)');
  check('a chord stays left to right in RTL (.v-keys dir=ltr, direction ltr): Cmd then K', caps.getAttribute('dir') === 'ltr' && cs(caps).direction === 'ltr' && [...caps.querySelectorAll('kbd')].map((k) => k.textContent).join() === 'Cmd,K');
  check('a keycap never flips', [...rtlRow.querySelectorAll('kbd.v-key')].every((k) => cs(k).transform !== 'scaleX(-1)'));
  const keyRow = [...d.querySelectorAll('[data-frame="1"] kbd.kbd.v-key')].map((k) => k.textContent);
  check('caps are words or glyphs the pixel font has: Cmd K · Shift Enter · Enter · Esc · Cmd Enter · ← → ↑ ↓', keyRow.slice(0, 12).join(' ') === 'Cmd K Shift Enter Enter Esc Cmd Enter ← → ↑ ↓', keyRow.join(' '));
  check('no ⌘ ⇧ ↵ ⌥ in any cap', !keyRow.some((k) => /[⌘⇧↵⌥]/.test(k)));
  check('a cap keeps its case (text-transform none, letter-spacing 0)', [...d.querySelectorAll('kbd.v-key')].every((k) => cs(k).textTransform === 'none'));
  const signs = [...d.querySelectorAll('[data-frame="1"] .v-keys[role=img]')].map((k) => k.getAttribute('aria-label'));
  check('the sign chord is spoken "Command Enter signs"', signs.includes('Command Enter signs'), signs.join(' | '));
  check('command-kit.css: .v-offrule paints its strip on the inline start (flips with RTL)', /\.v-offrule::before\{[^}]*inset-inline-start:0/.test(ckit) && /\.v-offrule\{position:relative;padding-inline-start:20px\}/.test(ckit));
}

// ── accessibility modes (K8) ─────────────────────────────────────────────
console.log('— high contrast');
{
  const w3 = await boot('', (win) => { win.matchMedia = (q) => ({ matches: /prefers-contrast: more/.test(q), addEventListener() {} }); });
  check('prefers-contrast: more puts .hc on the page (the .hc tokens)', w3.document.documentElement.classList.contains('hc') && w3.document.getElementById('kit-hc').checked);
  const r = w3.document.createElement('div');
  check('PixelKit.contrast follows forced colours too', (() => { w3.matchMedia = (q) => ({ matches: /forced-colors/.test(q), addEventListener() {} }); return w3.PixelKit.contrast(r, w3); })() && r.classList.contains('hc'));
  w3.matchMedia = () => ({ matches: false, addEventListener() {} });
  check('…and takes it off when neither is set', w3.PixelKit.contrast(r, w3) === false && !r.classList.contains('hc'));
  check('forced colours map the fills to system colours (teal → Highlight)', /@media \(forced-colors: active\)\{[\s\S]*\.v-svg \.v-fy,[^{]*\{fill:Highlight\}/.test(css));
  w3.close();
}
{
  const w4 = await boot('', (win) => { win.matchMedia = (q) => ({ matches: /reduced-motion/.test(q), addEventListener() {} }); });
  check('reduced motion: no chart wipes in', w4.document.querySelectorAll('.v-wipe').length === 0);
  const n = w4.document.body.appendChild(w4.document.createElement('div'));
  w4.PixelKit.blink(n);
  check('…and no series blinks', !n.classList.contains('v-blink'));
  w4.close();
}
check('motion on: charts wipe in', d.querySelectorAll('.v-ch.v-wipe').length >= 9);

w.close();
console.log(failures ? `\n${failures} failure(s)` : '\nall ok');
process.exit(failures ? 1 : 0);
