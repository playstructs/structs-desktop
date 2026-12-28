// Intel: game stats, the contest, telemetry, data health, history, and the dossier tab. (Signals and charts: sx-signals, sx-system.)
import { boot, text, calls, go, settle, check, done } from './_sx.mjs';

const open = (hash, fix) => boot({ hash, rooms: ['intel'], fixtures: ['intel'], fix: fix || {} });
const refuse = msg => () => { throw new Error(msg); };
const click = async (w, label, root) => {
  const a = [...(root || w.document).querySelectorAll('a, tr[tabindex]')].find(x => x.textContent.trim() === label);
  if (!a) throw new Error('no control ' + label);
  a.click(); await settle(w, 60);
};
const labels = (w, sel) => [...w.document.querySelectorAll(sel)].map(x => x.textContent.trim());
const float = w => (w.document.querySelector('.sx-float') || { textContent: '' }).textContent;

/* ── Stats ── */
let w = await open('#lab');
let d = w.document;
check('the room is Intel with its two tabs (an object\'s page is no tab: it opens over the room in front)', d.querySelector('#workspace h1').textContent === 'Intel' && labels(w, '.sui-screen-nav-item').join(' ') === 'STATS HISTORY');
check('overview reads the snapshot once', calls(w, 'mcp_game_stats_snapshot').length === 1);
check('overview shows the galaxy readings', /ACTS PER BLOCK9\.2LAST 10 BLOCKS/.test(text(w)) && /ACTIVE TODAY456PLAYERS/.test(text(w)) && /ACTIVE THIS HOUR61PLAYERS/.test(text(w)) && /RAIDS7LIVE/.test(text(w)) && /STRUCTS DESTROYED TODAY1,912/.test(text(w)), text(w));
check('power is drawn in watts from milliwatts', /POWER DRAWN33\.0KW/.test(text(w)), text(w));
check('a contest chip shows while a contest runs', /BESTBLITZ/.test(text(w)));
check('the overview fills the room: nine charts, the week ones from the snapshot', d.querySelectorAll('#workspace .sx-sec').length === 9 && /ACTIVE TODAY456PLAYERS/.test(text(w)) && /STORED ORE · 7 DAYS87\.94kgAT RISK/.test(text(w)) && /COMBAT \/ BLOCK1\.7LAST 10 BLOCKS/.test(text(w)), text(w));
check('a fresh reading says when, quietly, the one way time is written', /READ \d+ S AGO/.test(text(w)), text(w));
w.__EMIT__('game-stats-update', { tier: 'block', height: 2612441, point: Object.assign({}, w.__FIX__.mcp_game_stats_snapshot.series[0], { height: 2612441, chain_tx: 31 }) });
await settle(w, 1200);
check('a new block moves the reading without a re-read', /ACTS PER BLOCK12LAST 10 BLOCKS/.test(text(w)) && /BLOCK 2,612,441/.test(text(w)) && calls(w, 'mcp_game_stats_snapshot').length === 1, text(w));
{
  const old = Date.now() - 6 * 3600e3, stale = await open('#lab/stats', { mcp_game_stats_snapshot: Object.assign({}, w.__FIX__.mcp_game_stats_snapshot, { fast_updated_ms: old, heavy_updated_ms: old, slow_updated_ms: old }) });
  const tag = [...stale.document.querySelectorAll('#workspace .sui-text-label')].find(x => /^READ /.test(x.textContent));
  check('a reading hours old is marked, not passed off as current', tag && tag.textContent === 'READ 6 H AGO' && tag.classList.contains('sui-text-warning'), tag && tag.className);
  const before = calls(stale, 'mcp_game_stats_snapshot').length;
  await settle(stale, 20500);
  check('the screen asks again every 20 seconds, which keeps it counted as a reader', calls(stale, 'mcp_game_stats_snapshot').length === before + 1);
}

{
  /* REVIEW_2 L11: every chart says what stretch of time it is and what its full height stands for. */
  const st = await open('#lab/stats'), secs = [...st.document.querySelectorAll('#workspace .sx-sec')], foot = x => (x.querySelector('[data-chart-scale]') || { textContent: '' }).textContent;
  check('L11: each of the nine charts carries a time span and a scale', secs.length === 9 && secs.every(x => /^(LAST [\d,]+ BLOCKS|LAST \d+ (H|D)|7 DAYS)PEAK \S/.test(foot(x))), secs.map(foot).join(' | '));
  const by = title => secs.find(x => x.textContent.startsWith(title));
  check('L11: a per-block chart says how many blocks; an hourly one how many hours; a week one seven days', foot(by('ACTS PER BLOCK')) === 'LAST 40 BLOCKSPEAK 12' && foot(by('ACTIVE THIS HOUR')).startsWith('LAST 23 H') && foot(by('STORED ORE · 7 DAYS')).startsWith('7 DAYSPEAK '), foot(by('ACTS PER BLOCK')) + ' | ' + foot(by('ACTIVE THIS HOUR')) + ' | ' + foot(by('STORED ORE · 7 DAYS')));
  check('L11: power is scaled in watts', /PEAK [\d.]+(W|KW|MW)$/.test(foot(by('POWER DRAWN'))), foot(by('POWER DRAWN')));
  const quiet = await open('#lab/stats', { mcp_game_stats_snapshot: (() => { const v = JSON.parse(JSON.stringify(st.__FIX__.mcp_game_stats_snapshot)); v.totals.raids_active = 0; v.series.forEach((p, i) => { p.raids = i < 39 ? 6 : 0; }); return v; })() });
  const raids = [...quiet.document.querySelectorAll('#workspace .sx-sec')].find(x => x.textContent.startsWith('RAIDS'));
  check('L11: no raid live now over a stretch that had six reads as that: 0 LIVE NOW, a line with PEAK 6, not a wall of bars', /^RAIDS0LIVE NOW/.test(raids.textContent) && /LAST 40 BLOCKSPEAK 6$/.test(raids.textContent) && !raids.querySelector('.sx-bars') && !!raids.querySelector('svg.sx-chart[aria-label="Raids live at each block"]'), raids.textContent);
}
await go(w, '#lab/stats/galaxy');
check('galaxy counts', /PLAYERS5,078/.test(text(w)) && /GUILDS41/.test(text(w)) && /FLEETS3,790212 AWAY/.test(text(w)) && /DESTROYED1,912STRUCTS · TODAY/.test(text(w)), text(w));
check('ours against the chain', /OURS \/ BLOCK3\.942%/.test(text(w)), text(w));
await go(w, '#lab/stats/economy');
check('economy readings: a short number with its unit on the line under it', /ORE IN GROUND1\.20MgTO MINE/.test(text(w)) && /STORED ORE88kgAT RISK/.test(text(w)) && /ALPHA IN REACTORS4\.10MgGALAXY/.test(text(w)) && /GRID41\.0KW · DRAWN 33\.0KW/.test(text(w)), text(w));
{
  const tiles = [...d.querySelectorAll('.sx-stat')].map(b => b.querySelector('.sui-text-display').textContent);
  check('the economy tiles sit four across the whole room, outside the side column', tiles.length === 4 && d.querySelector('.sx-stat').parentElement.parentElement.querySelectorAll('.sx-sec').length > 2 && !d.querySelector('.sx-stat').closest('.sx-grid').parentElement.closest('.sx-grid'));
  const real = await open('#lab/stats/economy', { mcp_game_stats_snapshot: Object.assign({}, w.__FIX__.mcp_game_stats_snapshot, { totals: Object.assign({}, w.__FIX__.mcp_game_stats_snapshot.totals, { ground_ore: 17219, stored_ore: 90554, total_alpha: 22664000000, player_capacity: 187465397017, structs_draw: 40150375000 }) }) });
  const shown = [...real.document.querySelectorAll('.sx-stat')].map(b => b.querySelector('.sui-text-display').textContent);
  check('live-sized figures stay short so no tile clips (Alpha in grams: two decimals, its unit in small type)', shown.join('|') === '17.21kg|90.55kg|22.66kg|187' && /GRID187MW · DRAWN 40\.2MW/.test(text(real)) && !real.document.querySelector('.sx-stat-long'), shown.join('|'));
}
check('ore and raid pressure', /WITH ORE4,100PLANETS6,120/.test(text(w)) && /FLEETS AWAY212/.test(text(w)));
check('live raids are listed, finished ones are not', /RAIDS NOW · 1/.test(text(w)) && /2-88121-881-194INITIATED/.test(text(w)) && !/2-4410/.test(text(w)), text(w));
await click(w, '2-88121-881-194INITIATED');
check('a raid row opens its map', calls(w, 'mcp_raid_view_open').some(c => c.args.planetId === '2-8812'));
await go(w, '#lab/stats/engine');
check('engine stages', /QUEUED14TO SIGN/.test(text(w)) && /IN FLIGHT5OF 16/.test(text(w)) && /WAITING31PROOFS/.test(text(w)) && /SIGNING5 OF 16/.test(text(w)), text(w));
await go(w, '#lab/stats/best');
check('best guilds join their capacity by exact id', /PLANETS DONE/.test(text(w)) && /CINDER WORKS21264012\.5KW1\.40Mg/.test(text(w)), text(w));
{
  const snap = JSON.parse(JSON.stringify(w.__FIX__.mcp_game_stats_snapshot));
  snap.guilds.forEach(g => { g.planets_complete = 0; });
  let b = await open('#lab/stats/best', { mcp_game_stats_snapshot: snap });
  check('planets nobody counted are not drawn as a column of zeros', !/PLANETS DONE/.test(text(b)) && /CINDER WORKS21212\.5KW1\.40Mg/.test(text(b)), text(b));
  snap.guilds[0].planets_complete = null; snap.guilds[1].planets_complete = 590; snap.guilds[2].planets_complete = 0;
  b = await open('#lab/stats/best', { mcp_game_stats_snapshot: snap });
  check('one uncounted guild is a dash beside counted ones, a counted zero stays zero', /CINDER WORKS212—12\.5KW/.test(text(b)) && /OUTER HARBOUR188590/.test(text(b)) && /YOU 1-194OUTER HARBOUR/.test(text(b)) && !/ORBITAL HYDRO/.test(text(b)) && /TIDEWRIGHT600/.test(text(b)), text(b));
}
check('best players by alpha, own row marked', /#1KESTREL 1-88CINDER WORKS912kg/.test(text(w)) && [...d.querySelectorAll('.sui-text-primary')].some(x => /YOU 1-194/.test(x.textContent)), text(w));
{
  /* People rows (owner decision) and M-22. */
  const rows = [...d.querySelectorAll('#workspace .sx-sec')].find(x => /^BEST PLAYERS/.test(x.textContent)).querySelectorAll('tbody tr');
  check('people rows: a best-player row is a button to that player and ends with the map of their planet and their message door', rows[0].getAttribute('role') === 'button' && /^Message kestrel$/i.test(rows[0].querySelector('td.sx-door a.door:not(.sx-planet-door)').getAttribute('aria-label')) && rows[0].querySelector('td.sx-door .sx-planet-door').dataset.planet === '2-100', rows[0].outerHTML.slice(0, 900));
  const seen = [], was = w.Shell.dossier; w.Shell.dossier = id => seen.push(id); rows[0].click(); w.Shell.dossier = was;
  check('people rows: pressing it opens their dossier', seen.join() === '1-88', seen.join());
  const h = await open('#lab/stats/best'); h.Shell.hideNames = () => true; await go(h, '#lab/stats'); await go(h, '#lab/stats/best');
  check('M-22: with names hidden another player is their id alone; you keep your name', /#11-88CINDER WORKS/.test(text(h)) && !/KESTREL/.test(text(h)) && /YOU 1-194/.test(text(h)), text(h).slice(0, 500));
}
await click(w, 'BY ORE');
check('the ladder re-sorts by ore', /#1TERN 1-61OUTER HARBOUR5,200/.test(text(w)), text(w));

w = await open('#lab/stats', { mcp_game_stats_snapshot: { auth_ok: false, totals: {}, series: [], guilds: [], liveness: [] }, mcp_contest: { running: null } });
check('an unread galaxy is dashes, never zeros', /ACTIVE TODAY—PLAYERS/.test(text(w)) && /NO SAMPLES YET/.test(text(w)) && !/ACTIVE TODAY0/.test(text(w)), text(w));
check('a missing game session is said', /GAME STATS NEED YOUR GAME SESSION/.test(text(w)));
check('no contest, no contest chip', !/BLITZ/.test(text(w)));
w = await open('#lab/stats', { mcp_game_stats_snapshot: refuse('stats engine offline') });
check('a stats failure is shown in its own words with a retry', /STATS ENGINE OFFLINE/.test(text(w)) && /TRY AGAIN/.test(text(w)));

/* ── Contest ── */
w = await open('#lab/stats/contest');
check('the contest header and standing', /SECTOR BLITZACTIVE/.test(text(w)) && /ENDS IN 2 D/.test(text(w)) && /YOUR GUILD#2/.test(text(w)) && /INFLUENCE38%/.test(text(w)) && /BEHIND BY6%600 POINTS/.test(text(w)), text(w));
check('standings with share, planets and the day', /CINDER WORKS44%212\+300/.test(text(w)) && /ORBITAL HYDRO38%188\+600/.test(text(w)) && /TIDEWRIGHT18%60-200/.test(text(w)) && !/DOCKSIDE/.test(text(w)), text(w));
check('your part and the way to the lead', /PLANETS HELD183/.test(text(w)) && /RANK#31/.test(text(w)) && /NEED\+3 WINS/.test(text(w)), text(w));
check('the contest is read through the influence routes', calls(w, 'terminal_influence').some(c => c.args.path === 'contests/2/guilds') && calls(w, 'terminal_influence_me')[0].args.contest === 2);
await click(w, 'TARGETS');
check('targets are read on request', calls(w, 'terminal_influence_hunt')[0].args.contest === 2 && /BRELL IVKESTRELCINDER WORKS2,410300/.test(text(w)) && (pl => !!pl && pl.title === 'Brell IV · 2-4410' && pl.getAttribute('aria-label') === 'Brell IV, planet 2-4410' && pl.tagName === 'SPAN')(w.document.querySelector('#workspace .sx-place[data-planet="2-4410"]')), text(w));
w = await open('#lab/stats/contest', { mcp_contest: { running: null } });
check('with no contest the screen is absent', /NO CONTEST RUNNING/.test(text(w)) && calls(w, 'terminal_influence').length === 0);
w = await open('#lab/stats/contest', { terminal_influence: refuse('Guild API requires login — sign in via the Structs app first') });
check('a contest refusal is shown', /GUILD API REQUIRES LOGIN/.test(text(w)));

/* ── Telemetry is Metrics now ── */
for (const [was, is] of [['lab/telemetry', 'metrics/funnel'], ['lab/telemetry/join', 'metrics/first/signup'], ['lab/growth/activation', 'metrics/first/training'], ['lab/telemetry/stay', 'metrics/staying'], ['lab/telemetry/leaving', 'metrics/quiet'], ['lab/network/history', 'metrics/data']]) {
  const m = await boot({ hash: '#' + was, rooms: ['intel', 'metrics'], fixtures: ['intel', 'metrics'] });
  check('#' + was + ' opens #' + is, m.location.hash === '#' + is && !!m.document.querySelector('.mt'), m.location.hash);
}

/* ── History ── */
w = await open('#lab/history');
check('history is my own by default', calls(w, 'mcp_feed_lines')[0].args.scope === 'me' && calls(w, 'mcp_feed_lines')[0].args.limit === 200);
check('lines read when, by, what and where', /THEMKESTREL RAIDED MARKLIFER · PLANET 2-8812 · TANK 5-44 · HP 6 → 4 · 0 ORE TAKENKESTRELAFTER ACTION/i.test(text(w)) && /HARVESTREFINED 44g ON ASHFALL44gHARVEST/i.test(text(w)) && /5 LINES/i.test(text(w)), text(w));
check('quiet lines stay out', !/QUIET ROUTING LINE/i.test(text(w)));
{
  /* REVIEW_2 T2: the sentences the backend writes, as they are on a live account. */
  const raw = ['swept 4α from 4 player(s) to you', 'swept 1α from 1 player(s) to you', '1 build completion(s) started · 0 build(s) initiated', '2 build completion(s) started · 1 build(s) initiated', 'launched 3 of 3 player(s)', 'Vanta-017 → cleared (falls back to its role)', '5 virtual player(s) now grant 1-194 full control'];
  const p2 = await open('#lab/history', { mcp_feed_lines: { lines: raw.map((words, i) => ({ id: 'p' + i, t_ms: Date.now() - (i + 1) * 3600000, actor: 'ORDER', order: 'Order ' + i, words })), names: {} } });
  const said = [...p2.document.querySelectorAll('#workspace tbody td:nth-child(3) .sx-whole')].map(x => x.textContent.toLowerCase());
  check('T2: an open plural is closed by its number', said.join('|') === 'swept 4g from 4 players to you|swept 1g from 1 player to you|1 build completion started · 0 builds initiated|2 build completions started · 1 build initiated|launched 3 of 3 players|vanta-017 → its role|5 replicants now grant 1-194 full control', said.join('|'));
  check('T2: nothing is left of the log\'s own punctuation', !/\(S\)|\(ES\)|FALLS BACK/i.test(text(p2)), text(p2));
}
{
  /* REVIEW_2 M1 + T2 + T12: who is behind each id; the kit's label face, whole; the two filter groups. */
  const cell = [...w.document.querySelectorAll('#workspace td .sx-whole')].find(x => /raided/i.test(x.textContent));
  check('M1: a raid line names whose planet was raided and what was hit; the sentence as written is its title', cell && /MARKLIFER · PLANET 2-8812/.test(cell.textContent) && cell.title === 'Kestrel raided 2-8812 · 5-44 · HP 6 → 4 · 0 ore taken', cell && cell.title);
  check('M1: a name the sentence already says is not said twice', /SET KESTRIN · 1-2207 TO RIVAL/i.test(text(w)) && !/KESTRIN · KESTRIN/i.test(text(w)), text(w));
  check('M1: an id nothing is known about stays an id', /1-1075 ASKED TO JOIN/i.test(text(w)));
  check('T2: a line is drawn in the label face and wraps whole: no reading-face prose, nothing cut', !w.document.querySelector('#workspace table .sx-read') && [...w.document.querySelectorAll('#workspace tbody td:nth-child(3) > span, #workspace tbody td:nth-child(3) > div > span:first-child')].every(x => x.classList.contains('sui-text-label') && x.classList.contains('sx-whole') && !x.classList.contains('el')));
  const bar = w.document.querySelector('#workspace .sx-chips, #workspace .ln').textContent;
  check('T12: the two filter groups are named and share no word', /SHOWALLRAIDSORDERSGUILD ACTSAGENTBY HANDACCESS/.test(text(w)) && /WHOSEMINEARMADAOUR GUILD/.test(text(w)) && !/\bYOU\b.*\bME\b/.test(bar), text(w));
}
check('L-02: a routine line is the body colour; only a warning is amber and a raid on us red', !w.document.querySelector('#workspace table .sui-text-warning') && [...w.document.querySelectorAll('.sui-text-destructive')].some(x => /KESTREL RAIDED/i.test(x.textContent)) && [...w.document.querySelectorAll('#workspace td .sui-text-label.sx-whole')].some(x => /insufficient charge/i.test(x.textContent) && !/sui-text-(warning|destructive)/i.test(x.className)));
check('T-01: an amount of Alpha in a line is drawn in grams (its unit in small type), and again in its own column', [...w.document.querySelectorAll('#workspace td .sx-alpha')].filter(x => /^44 grams/.test(x.getAttribute('aria-label') || '') && x.querySelector('small.sui-unit.sx-g')).length === 2);
await click(w, 'ORDERS');
check('orders asks the backend for order lines', calls(w, 'mcp_feed_lines').pop().args.actor === 'ORDER' && /1 LINE(?!S)/i.test(text(w)));
await click(w, 'RAIDS');
check('raids keeps raid lines, and asks the backend for that kind', /1 LINE(?!S)/i.test(text(w)) && /KESTREL RAIDED/i.test(text(w)) && calls(w, 'mcp_feed_lines').pop().args.kind === 'raid');
await click(w, 'BY HAND');
check('T12: BY HAND asks for the lines you made yourself', calls(w, 'mcp_feed_lines').pop().args.actor === 'YOU');
await click(w, 'GUILD ACTS');
check('T12: GUILD ACTS asks for the guild as the actor, not the scope', calls(w, 'mcp_feed_lines').pop().args.actor === 'GUILD' && calls(w, 'mcp_feed_lines').pop().args.scope === 'me');
await click(w, 'ALL');
await click(w, 'OUR GUILD');
check('guild history is scoped to my guild', calls(w, 'mcp_feed_lines').pop().args.scope === 'guild:0-1' && /#lab\/history\/guild$/.test(w.location.hash));
await go(w, '#lab/operations/order/Harvest');
check('the old order route reads that order', calls(w, 'mcp_feed_lines').pop().args.actor === 'ORDER Harvest' && /ORDER HARVEST/i.test(text(w)) && /1 LINE(?!S)/i.test(text(w)));
await go(w, '#lab/operations/player/1-88');
check('the old player route reads that subject', calls(w, 'mcp_feed_lines').pop().args.subject.id === '1-88' && /1 LINE(?!S)/i.test(text(w)));
await go(w, '#lab/operations/agents');
check('the old agents route reads agent lines', calls(w, 'mcp_feed_lines').pop().args.actor === 'AGENT' && /SET KESTRIN/i.test(text(w)));
w = await open('#lab/history', { mcp_feed_lines: { lines: [] } });
check('no history is an empty state', /NOTHING RECORDED YET/i.test(text(w)));
w = await open('#lab/history', { mcp_feed_lines: { lines: [], error: "unknown scope 'x' (me, armada, guild:<id>, galaxy)" } });
check('a feed refusal is shown', /UNKNOWN SCOPE/i.test(text(w)));
const many = Array.from({ length: 195 }, (_, i) => ({ id: 'm' + i, t_ms: 1797000000000 - i * 60000, actor: 'YOU', words: 'line ' + String.fromCharCode(97 + i % 26) + String.fromCharCode(97 + Math.floor(i / 26)) }));
w = await open('#lab/history', { mcp_feed_lines: a => ({ lines: a.until_ms ? [{ id: 'old', t_ms: a.until_ms - 5, actor: 'YOU', words: 'older line' }] : many }) });
await click(w, 'OLDER');
check('older pages by time', calls(w, 'mcp_feed_lines').pop().args.until_ms === 1797000000000 - 194 * 60000 - 1 && /OLDER LINE/i.test(text(w)) && /NEWEST/i.test(text(w)), text(w));
{
  /* W-04 + L-02 + M-21 + M-25: a day on a live account. */
  const busy = w.__INTEL__.busy, serve = a => { let out = JSON.parse(JSON.stringify(busy)); if (a.actor) out = out.filter(l => l.actor === a.actor); if (a.since_ms) out = out.filter(l => l.t_ms >= a.since_ms); return { lines: out, names: JSON.parse(JSON.stringify(w.__INTEL__.feedNames)) }; };
  const h = await open('#lab/history', { mcp_feed_lines: serve });
  const rowsOf = () => [...h.document.querySelectorAll('#workspace tbody tr')].map(r => r.textContent);
  let t = text(h);
  check('W-04: forty-five sweeps are one row with their count and when the last was', rowsOf().filter(r => /SWEPT/i.test(r)).length === 1 && /WHERE(?:[A-Z]{3} \d+ )?\d\d:\d\dSWEEPSWEPT 25g FROM 25 PLAYERS TO YOU · 587 STILL OVER THRESHOLD×45/i.test(t), t);
  check('W-04: the fold shows the Alpha its lines moved, summed, by K.alpha, and over how many lines', /×451\.14kgIN 45SWEEPSHOW 45/.test(t) && !/PLAYER\(S\)/i.test(t), t);
  check('M1: a raid of ours names whose planet it was', /RAID ON TRENDY · KORRIN II LANDED · 273 ORE TAKEN/i.test(t) && /TRENDY · KORRIN II2-8840AFTER ACTION/i.test(t) && [...h.document.querySelectorAll('#workspace [title]')].some(n => /2-8840/.test(n.title)), t);
  check('W-04: an alert printed twice in a second is one line, and the same alert hours apart folds', rowsOf().filter(r => /POWER UTILIZATION/i.test(r)).length === 1 && /SYSTEMALERT · POWER UTILIZATION CROSSED 80% — NOW AT 84% \(141\.01MW\/166\.95MW\)×2/i.test(t) && !/REGISTRY/i.test(t), t);
  check('W-04: the raid is not under the routine lines: it is drawn first', /RAIDS · LATEST/i.test(t) && t.toUpperCase().indexOf('RAID ON TRENDY · KORRIN II LANDED') < t.toUpperCase().indexOf('SWEPT') && rowsOf().filter(r => /RAID ON TRENDY/i.test(r)).length === 1 && /KORRIN II LANDED · 273 ORE TAKEN.*?AFTER ACTION/i.test(t), t);
  check('L-02: nothing routine is amber; the one warning is', [...h.document.querySelectorAll('#workspace table .sui-text-warning')].map(x => x.textContent.toUpperCase()).join('|') === 'CLOCK STALLED · NO SYNC FOR 45 S', [...h.document.querySelectorAll('#workspace table .sui-text-warning')].map(x => x.textContent).join('|'));
  check('W-04: the web board going on and off is one row in All', rowsOf().filter(r => /WEB BOARD/i.test(r)).length === 1 && /TURNED THE WEB BOARD ON×6/i.test(t), t);
  check('the count says lines and rows', /57 LINES IN 7 ROWS/i.test(t), t);
  await click(h, rowsOf().find(r => /SWEPT/i.test(r)).trim());
  check('W-04: a folded row opens to its lines, each with its time and its Alpha', rowsOf().filter(r => /SWEPT/i.test(r)).length === 46 && /HIDE/i.test(text(h)) && /SWEPT 26g FROM 25 PLAYERS TO YOU · 582 STILL OVER THRESHOLD26g/i.test(text(h)), text(h));
  await click(h, rowsOf().find(r => /×45/i.test(r)).trim());
  check('…and closes again', rowsOf().filter(r => /SWEPT/i.test(r)).length === 1);
  check('M-21: an act with a way back says UNDO', /SWITCHED ORDER HARVEST OFFHARVESTUNDO/i.test(text(h)) && /SET GUARD · TANK 5-44 GUARDS 5-31TANK5-44UNDO/i.test(text(h)), text(h));
  [...[...h.document.querySelectorAll('#workspace tbody tr')].find(r => /SWITCHED ORDER HARVEST OFF/i.test(r.textContent)).querySelectorAll('a')].pop().click(); await settle(h, 60);
  check('M-21: undo is a ticket that says what it undoes; nothing is sent before the verb', /UNDOUNDOESSWITCHED ORDER HARVEST OFFONHARVEST/i.test(float(h)) && calls(h, 'mcp_orders_revert').length === 0, float(h));
  await click(h, 'UNDO', h.document.querySelector('.sx-float'));
  check('M-21: the verb reverts that revision and the history is read again', calls(h, 'mcp_orders_revert')[0].args.rev === 3 && /SENT/i.test(float(h)));
  await click(h, 'DONE', h.document.querySelector('.sx-float'));
  [...[...h.document.querySelectorAll('#workspace tbody tr')].find(r => /SET GUARD/i.test(r.textContent)).querySelectorAll('a')].pop().click(); await settle(h, 60);
  check('M-21: a struct act names what undoing it does, its charge and the block it is payable from', /CLEAR GUARD/i.test(float(h)) && /CHARGE1/i.test(float(h)) && /FROM BLOCK2,612,470/i.test(float(h)), float(h));
  await click(h, 'CLEAR GUARD', h.document.querySelector('.sx-float'));
  check('M-21: …and signs that one act for that player', JSON.stringify(calls(h, 'mcp_struct_act')[0].args) === JSON.stringify({ player: '1-194', action: 'defense_clear', args: { player: '1-194', defender_id: '5-44' } }), JSON.stringify(calls(h, 'mcp_struct_act')));
  const refused = await open('#lab/history', { mcp_feed_lines: serve, mcp_orders_revert: refuse('revision 3 is no longer the newest for harvest') });
  [...[...refused.document.querySelectorAll('#workspace tbody tr')].find(r => /SWITCHED ORDER HARVEST OFF/i.test(r.textContent)).querySelectorAll('a')].pop().click(); await settle(refused, 60);
  await click(refused, 'UNDO', refused.document.querySelector('.sx-float'));
  check('M-21: a refused undo stays on the ticket in the backend words', /REVISION 3 IS NO LONGER THE NEWEST FOR HARVEST/i.test(float(refused)));
  const ag = await open('#lab/history', { mcp_feed_lines: serve });
  await click(ag, 'AGENT');
  check('R3 W4: AGENT is what the agent did to the game; the web board switches are ACCESS, never in front of it', (a => a.actor === 'AGENT' && a.kind === 'acts' && a.limit === 1000)(calls(ag, 'mcp_feed_lines').pop().args) && /SWITCHED ORDER HARVEST OFFHARVESTUNDO/i.test(text(ag)) && !/WEB BOARD/i.test(text(ag)) && /1 LINE(?!S)/i.test(text(ag)) && !/1 LINES/i.test(text(ag)), text(ag));
  await go(ag, '#lab/history/hour');
  check('R3 W4: AGENT keeps its meaning in the last hour', !/WEB BOARD/i.test(text(ag)) && /LAST HOUR/i.test(text(ag)), text(ag));
  await go(ag, '#lab/history');
  await click(ag, 'ACCESS');
  check('W-04: the web board has a kind of its own', /TURNED THE WEB BOARD ON×6/i.test(text(ag)) && !/HARVEST/i.test(text(ag)), text(ag));
  await click(ag, 'ALL');
  await go(ag, '#lab/history/hour');
  const sent = calls(ag, 'mcp_feed_lines').pop().args;
  check('M-25: the last hour is a view of its own, asked of the backend by time', Math.abs(Date.now() - 3600000 - sent.since_ms) < 5000 && sent.scope === 'me' && [...ag.document.querySelectorAll('a[aria-current="true"][href="#lab/history/me/hour"]')].some(x => x.textContent === 'LAST HOUR') && /LAST HOUR$/i.test(text(ag).replace(/ACTSLAST RAID.*/, '')) && !/CLOCK STALLED/i.test(text(ag)) && /SWEPT/i.test(text(ag)), text(ag));
  const none = await open('#lab/history/hour', { mcp_feed_lines: { lines: [] } });
  check('M-25: an hour with nothing in it says so', /NOTHING IN THE LAST HOUR/i.test(text(none)));
}
{
  /* Round 3 (REVIEW_3 fix-first 10, W4, M5, T1): the live account's shapes. 669 Defend lines an hour, each for another
     replicant, with the longest struct names; the armada's own raids are the Raid Order's lines; no raid line at all. */
  const now = Date.now(), who = i => '1-' + (1985 + i), names = { '1-2155': { name: 'Graham-Edwards' }, '1-303': { name: 'Trendy' }, '5-50834': { type: 'High Altitude Interceptor', owner: '1-1985', owner_name: 'Lorraine-Hamilton' }, '5-50753': { type: 'Planetary Defense Cannon' } };
  for (let i = 0; i < 12; i++) names[who(i)] = { name: i ? 'Cheryl-Ashworth-' + i : 'Lorraine-Hamilton' };
  const defend = Array.from({ length: 12 }, (_, i) => ({ id: 'd' + i, t_ms: now - (i + 1) * 60000, actor: 'ORDER', order: 'Defend', subject: { kind: 'player', id: who(i) }, words: who(i) + ': set 5-50753 → 5-50834 (additional counter mass)' }));
  const raidLine = { id: 'r1', t_ms: now - 2 * 86400000, actor: 'ORDER', order: 'Raid', subject: { kind: 'planet', id: '2-111085' }, door: { label: 'Map', kind: 'map', id: '2-111085' }, words: '1-2155 recalled from 2-111085' };
  const one = { id: 's1', t_ms: now - 30000, actor: 'ORDER', order: 'Defend', subject: { kind: 'struct', id: '5-50834' }, words: 'guard cleared on 5-50834' };
  const seen = [];
  const serve = a => { seen.push(a); let out = defend.concat([one, raidLine]); if (a.kind === 'raid') out = out.filter(l => l.order === 'Raid'); if (a.since_ms) out = out.filter(l => l.t_ms >= a.since_ms); return { lines: JSON.parse(JSON.stringify(out)), names }; };
  const raids = { raids: [{ planet_id: '2-111085', planet_name: null, fleet_id: '9-2155', status: 'attackerRetreated', updated_ms: now - 2 * 86400000, seized_ore: 0, defender: '1-303', attacker: '1-2155', our_side: 'attacker', live: false },
    { planet_id: '2-95905', fleet_id: '9-2155', status: 'raidSuccessful', updated_ms: now - 3 * 86400000, seized_ore: 273, defender: '1-303', attacker: '1-2155', our_side: 'attacker', live: false },
    { planet_id: '2-7', fleet_id: '9-9', status: 'raidSuccessful', updated_ms: now - 1000, seized_ore: 5, defender: '1-8', attacker: '1-9', our_side: 'none', live: false },
    /* #62: raids on us: one they won (ours lost), one we held. */
    { planet_id: '2-8001', fleet_id: '9-88', status: 'raidSuccessful', updated_ms: now - 4 * 86400000, seized_ore: 40, defender: '1-303', attacker: '1-88', our_side: 'defender', live: false },
    { planet_id: '2-8002', fleet_id: '9-88', status: 'attackerDefeated', updated_ms: now - 5 * 86400000, seized_ore: 0, defender: '1-303', attacker: '1-88', our_side: 'defender', live: false }] };
  const h = await open('#lab/history/armada/hour', { mcp_feed_lines: serve, mcp_raids: raids });
  const sent = seen[seen.length - 1];
  let t = text(h);
  check('R3 W4: ARMADA and LAST HOUR are two choices that hold together', sent.scope === 'armada' && Math.abs(now - 3600000 - sent.since_ms) < 8000 && /13 LINES IN 2 ROWS · LAST HOUR/i.test(t) && [...h.document.querySelectorAll('a[aria-current="true"]')].filter(a => /^(ARMADA|LAST HOUR)$/.test(a.textContent)).length === 2, t);
  check('R3 W4: the three choices stand on two lines of their own, so no chip is left alone on a third', h.document.querySelectorAll('#workspace .sx-chips[data-choice]').length === 2 && /WHOSEMINEARMADAOUR GUILDWHENALLLAST HOUR/.test(h.document.querySelector('[data-choice="whose"]').textContent) && h.document.querySelector('a[href="#lab/history/guild/hour"]').textContent === 'OUR GUILD');
  check('R3 W4: an Order\'s routine act for twelve players is one row that says for how many', [...h.document.querySelectorAll('#workspace tbody tr')].length === 2 && /SET PLANETARY DEFENSE CANNON 5-50753 → HIGH ALTITUDE INTERCEPTOR 5-50834 \(ADDITIONAL COUNTER MASS\)×1212 PLAYERSSHOW 12/i.test(t), t);
  check('R3 M5: no line moved Alpha, so there is no ALPHA column and WHAT has its width', !/ALPHA/.test(h.document.querySelector('#workspace thead').textContent) && h.document.querySelectorAll('#workspace thead th').length === 5, h.document.querySelector('#workspace thead').textContent);
  const ids = [...h.document.querySelectorAll('#workspace tbody .in-id')].map(x => x.textContent);
  check('R3 W4: an id in a line or in WHERE is one unbreakable piece, and a struct is named over its id', ids.includes('5-50834') && ids.includes('5-50753') && ids.every(x => /^\d+-\d+$/.test(x)) && /GUARD CLEARED ON HIGH ALTITUDE INTERCEPTOR 5-50834HIGH ALTITUDE INTERCEPTOR5-50834/i.test(t), ids.join() + ' ' + t);
  await go(h, '#lab/history/armada');
  await click(h, 'RAIDS');
  t = text(h);
  check('R3 fix-first 10: RAIDS under ARMADA asks for raid lines before the page is cut, and the Raid Order\'s own line is one', seen[seen.length - 1].kind === 'raid' && seen[seen.length - 1].scope === 'armada' && /GRAHAM-EDWARDS RECALLED FROM/i.test(t) && !/NOTHING RECORDED YET/i.test(t), t);
  check('R3 fix-first 10: the raids the app holds are listed with it, by name, each opening its after-action report', /ARMADA RAIDS HELD · 4/.test(t) && /GRAHAM-EDWARDSTRENDY/.test(t) && /RAIDER WON273/.test(t) && !/2-7\b/.test(h.document.querySelector('[data-sec="RAIDS HELD"]').textContent) && calls(h, 'mcp_raids').length >= 1, t);
  { const res = [...h.document.querySelectorAll('[data-sec="RAIDS HELD"] tbody tr')].map(tr => { const c = tr.children[4].querySelector('.sui-text-label') || tr.children[4]; return c.textContent + ':' + ((/sui-text-(primary|destructive)/.exec(c.className) || [])[1] || 'plain'); });
    check('#62 RESULT is coloured by whose side won: our win primary (attacking or defending), theirs destructive, no winner plain', res.join('|') === 'RAIDER WITHDREW:plain|RAIDER WON:primary|RAIDER WON:destructive|DEFENDER WON:primary', res.join('|')); }
  h.document.querySelector('[data-sec="RAIDS HELD"] tbody tr').click(); await settle(h, 80);
  check('R3 fix-first 10: a held raid opens its report', /#lab\/history\/raid\/2-111085$/.test(h.location.hash));
  const bare = await open('#lab/history/guild', { mcp_feed_lines: a => ({ lines: [], names: {} }), mcp_raids: raids });
  await click(bare, 'RAIDS');
  check('R3 fix-first 10: with no raid line in the record OUR GUILD still shows the armada\'s raids, not NOTHING RECORDED YET', /ARMADA RAIDS HELD · 4/.test(text(bare)) && !/NOTHING RECORDED YET/i.test(text(bare)), text(bare));
  await click(bare, 'ALL');
  const own = await open('#lab/operations/player/1-194', { mcp_feed_lines: a => ({ lines: [{ id: 'x', t_ms: now, actor: 'ORDER', order: 'Sweep', subject: { kind: 'player', id: '1-194' }, words: 'swept 1,227α from 182 player(s) to you' }, { id: 'y', t_ms: now - 400000, actor: 'ORDER', order: 'Sweep', subject: { kind: 'player', id: '1-194' }, words: 'swept 20α from 3 player(s) to you' }], names: { '1-194': { name: 'Marklifer' } } }) });
  check('R3 W4: your own history is headed YOURS, the id on its title', /HISTORYYOURS/.test(text(own)) && !/HISTORY1-194/.test(text(own)) && [...own.document.querySelectorAll('#workspace [title="1-194"]')].length > 0, text(own));
  check('R3 W4: a folded sum stands over its count in its own cell', !!own.document.querySelector('#workspace td .in-sum') && /1\.24kgIN 2/.test(text(own)) && /2 LINES IN 1 ROW(?!S)/.test(text(own)), text(own));
  const other = await open('#lab/operations/player/1-303', { mcp_feed_lines: a => ({ lines: [], names: { '1-303': { name: 'Trendy' } } }) });
  check('R3 T1: another player\'s history is headed by their name', /HISTORYTRENDY/.test(text(other)), text(other));
}

w = await open('#lab/history/acts');
check('acts list every signed act and its result', calls(w, 'mcp_tx_snapshot')[0].args.historyOnly === true && /VANTA-017STRUCT ORE MINER COMPLETEHARVESTACCEPTED/.test(text(w)) && /VANTA-018STRUCT BUILD INITIATEBUILDNOT ENOUGH CHARGE \(0 OF 5\)\./.test(text(w)) && /PLAYER SEND—INSUFFICIENT FUNDS/.test(text(w)), text(w));
{
  const who = [...w.document.querySelectorAll('#workspace tbody tr')].map(r => r.children[1]);
  check('T14: WHO is a name; a Cluster act filed under a struct names its owner first, the struct second', /^VANTA-017REFINERY 5-932934$/.test(who[0].textContent) && who[0].querySelector('a').title === '5-932934' && who[1].textContent === 'VANTA-017' && who[1].querySelector('a').title === '1-4127', who.map(x => x.textContent).join('|'));
  check('T14: a player nothing is known about stays an id', who[3].textContent === '1-4390');
  check('the act is read whole', [...w.document.querySelectorAll('#workspace tbody tr')].every(r => r.children[2].querySelector('.sx-whole') && !r.children[2].querySelector('.el')));
}
await click(w, [...w.document.querySelectorAll('tr[tabindex]')][1].textContent.trim());
check('an act opens its chain receipt', calls(w, 'terminal_tx_receipt')[0].args.tx_hash === 'A1B2C3D4'.repeat(8) && /BLOCK2,612,431/.test(float(w)) && /GAS84,210/.test(float(w)), float(w));
await click(w, 'DONE', w.document.querySelector('.sx-float'));
await click(w, 'ISSUES');
check('issues keeps what failed', /2 OF 4/.test(text(w)) && !/ACCEPTED/.test(text(w)));
w = await open('#lab/history/acts', { mcp_tx_snapshot: { queue: null, queue_error: null, history: [], history_error: 'telemetry database locked', order_scope: null } });
check('a history error from the backend is shown', /TELEMETRY DATABASE LOCKED/.test(text(w)));

w = await open('#lab/history/raid/2-8840');
check('after action asks for that planet', calls(w, 'viz_timeline')[0].args.planet === '2-8840' && calls(w, 'viz_timeline')[0].args.scope === 'armada');
check('M1: the report names the raider, the defender and their guilds; the ids open their dossiers', /RAIDMARKLIFER(ORBITAL HYDRO|OUTER HARBOUR)ONKESTRELCINDER WORKSRAIDER WON/.test(text(w)) && /PLANETKORRIN II2-8840RAIDING FLEET9-194/.test(text(w)) && [...w.document.querySelectorAll('#workspace a')].some(a => a.textContent === 'KESTREL' && a.title === '1-881'), text(w));
check('the raid result', /ORE TAKEN912BY US/.test(text(w)) && /TOOK31 MIN/.test(text(w)) && /YOU LOST1STRUCTS/.test(text(w)) && /THEY LOST1STRUCTS/.test(text(w)), text(w));
check('T6: the ore is ORE TAKEN, one phrase', !/ORE WON|ORE LOST|ORE TOOK/.test(text(w)));
check('your fleet, shot by shot', /COMMAND SHIP 5-2126ALIVE/.test(text(w)) && /STARFIGHTER 5-1212ALIVE/.test(text(w)) && /SAM LAUNCHER 5-1700LOST/.test(text(w)), text(w));
check('how it went, in order', /MARKLIFER · FLEET 9-194 ARRIVED.*DESTROYED THEIR COMMAND SHIP 5-33138.*LOST OUR SAM LAUNCHER 5-17.*RAID PROOF STARTED.*RAID PROOF FINISHED.*RAIDER WON · 912 ORE TAKEN/.test(text(w)), text(w));
{
  /* REVIEW_2 fix-first 1 and 2, L2: the raid the review read. */
  const r = await open('#lab/history/raid/2-111085'), t = text(r);
  check('fix-first 2: the clock starts at the RAIDING fleet arrival: 52 minutes, not the 15 hours since the owner came home', /TOOK52 MIN/.test(t) && !/15 H/.test(t), t);
  check('fix-first 2: the owner fleet coming home and the raid before this one are not in this raid', !/FLEET 9-303/.test(t) && !/DEFENDER WON/.test(t) && !/5-801/.test(t), t);
  check('fix-first 1: six attackers destroyed by return fire are six structs we lost', /YOU LOST6STRUCTS/.test(t), t);
  const fleetRows = [...r.document.querySelectorAll('#workspace tbody tr')].map(x => x.textContent);
  check('fix-first 1: each destroyed attacker reads LOST, none ALIVE', fleetRows.length === 6 && fleetRows.every(x => /LOST$/.test(x)) && !/ALIVE/.test(t), fleetRows.join('|'));
  check('fix-first 1: a struct destroyed while blocking is theirs lost: three targets and the blocker', /THEY LOST4STRUCTS/.test(t) && /DESTROYED THEIR FRIGATE 5-939896 · BLOCKING/.test(t), t);
  check('fix-first 1: the story says how each of ours went', (t.match(/LOST OUR [A-Z ]+5-93900\d · RETURN FIRE/g) || []).length === 6, t);
  check('M1: the opponent and both guilds are named', /RAIDBEVERLY-MWANGI(ORBITAL HYDRO|OUTER HARBOUR)ONTRENDYSN CORPRAIDER WITHDREW/.test(t), t);
  check('T6: no ore taken is 0 ORE TAKEN', /ORE TAKEN0BY US/.test(t), t);
  const story = [...r.document.querySelectorAll('#workspace .sx-sec')].find(x => /HOW IT WENT/.test(x.textContent));
  check('L2: a line of the story is read whole, not cut', [...story.querySelectorAll('.sx-whole')].length >= 12 && !story.querySelector('.el') && /DESTROYED THEIR COMMAND|LOST OUR HIGH ALTITUDE INTERCEPTOR 5-939003 · RETURN FIRE/.test(story.textContent), story.textContent);
  const days = [...story.querySelectorAll('.sui-text-hint')].map(x => x.textContent).filter(x => /^[A-Z]{3} \d+$/.test(x));
  check('L2: every day the raid touched is named above its first line', days.length >= 1 && new Set(days).size === days.length && story.textContent.indexOf(days[0]) < story.textContent.indexOf('ARRIVED'), days.join('|'));
  const span = await open('#lab/history/raid/2-111085', { viz_timeline: a => { const v = JSON.parse(JSON.stringify(r.__FIX__.viz_timeline(a))); const mid = new Date(); mid.setHours(0, 0, 0, 0); const shift = mid.getTime() - 20 * 60000 - v.raid.from_ms; const mv = o => { for (const k of ['t_ms', 'from_ms', 'to_ms', 'after_ms']) if (typeof o[k] === 'number') o[k] += shift; }; mv(v.raid); v.fleet.forEach(mv); v.ends.forEach(mv); v.lanes.forEach(l => l.marks.forEach(mv)); return v; } });
  const two = [...[...span.document.querySelectorAll('#workspace .sx-sec')].find(x => /HOW IT WENT/.test(x.textContent)).querySelectorAll('.sui-text-hint')].map(x => x.textContent).filter(x => /^[A-Z]{3} \d+$/.test(x));
  check('L2: a raid that runs past midnight shows both dates', two.length === 2 && two[0] !== two[1], two.join('|'));
  const live = await open('#lab/history/raid/2-111085', { viz_timeline: a => { const v = JSON.parse(JSON.stringify(r.__FIX__.viz_timeline(a))); v.ends.pop(); v.fleet.pop(); v.raid.to_ms = null; v.raid.took_ms = null; v.raid.live = true; v.raid.from_ms = Date.now() - 9 * 60000; return v; } });
  check('a raid still running says so and counts from the raider arrival', /UNDER WAY/.test(text(live)) && /RUNNING9 MIN/.test(text(live)), text(live));
  const old = await open('#lab/history/raid/2-8840', { viz_timeline: a => { const v = JSON.parse(JSON.stringify(r.__FIX__.viz_timeline(a))); delete v.raid; delete v.names; return v; } });
  check('an answer with no raid named gives no duration rather than a wrong one', /TOOK—/.test(text(old)) && /RAID1-194ON1-881/.test(text(old)), text(old));
}
{
  const sim = lbl => [...w.document.querySelectorAll('#workspace a')].find(x => x.textContent.trim() === lbl);
  check('W12: TEST IN SIM carries the raid over: its planet and its raider', sim('TEST IN SIM').getAttribute('href') === '#sim/raid/2-8840/1-194', sim('TEST IN SIM').getAttribute('href'));
  const bare = await open('#lab/history/raid/2-8840', { viz_timeline: a => { const v = JSON.parse(JSON.stringify(w.__FIX__.viz_timeline(a))); delete v.raid; v.ends = []; return v; } });
  const link = [...bare.document.querySelectorAll('#workspace a')].find(x => x.textContent.trim() === 'TEST IN SIM');
  check('W12: with no raider named the link carries the planet alone', !link || link.getAttribute('href') === '#sim/raid/2-8840', link && link.getAttribute('href'));
}
await click(w, 'WATCH ON THE MAP');
check('watch again opens the map', calls(w, 'mcp_raid_view_open').some(c => c.args.planetId === '2-8840'));
await go(w, '#lab/history/raid/2-1');
check('a planet with no raid says so', /NO RAID IN THE RECORD/.test(text(w)));
await go(w, '#lab/history/raid');
check('with no planet the newest raid is read', calls(w, 'viz_timeline').pop().args.planet === undefined && /PLANETKORRIN II2-8840/.test(text(w)));
w = await open('#lab/history/raid/2-8840', { viz_timeline: refuse("unknown window '9d' (1h, 8h, 24h, 7d, 30d)") });
check('an after-action refusal is shown', /UNKNOWN WINDOW/.test(text(w)));

/* ── An object's page over Intel (dossier.js; sx-dossier.test.mjs and sx-objects.test.mjs hold the page) ── */
{
  const dossier = (hash, fix) => boot({ hash, rooms: ['intel', 'war'], fixtures: ['intel'], fix: fix || {}, extra: ['frontend/console/dossier.js', 'frontend/console/objects.js'] });
  /* A page laid over a room keeps the way back to the tab it was opened from. */
  const tab = win => ((win.document.querySelector('.sx-dossier .sx-dossier-trail, .sx-dossier [class*="trail"]') || {}).textContent || '').split('▸')[0].trim();
  w = await dossier('#lab/history'); await settle(w, 100);
  await go(w, '#lab/dossier'); await settle(w, 200);
  check('the old Intel ▸ Dossier address opens your own player over the screen in front: name, title, n OF 33', w.location.hash === '#lab/history/@1-194' && tab(w) === 'HISTORY' && calls(w, 'terminal_achievements')[0].args.player === '1-194' && /MERIDIANINDUSTRIALIST IV(2\.41kgOF10kg)?1-194.*AWARDS25 OF 33/.test(text(w)), text(w).slice(0, 200));
  check('…with the room\'s own sample data alone (no shared file): every section drawn or said', !/NO SAMPLE DATA/.test(text(w)), (text(w).match(/NO SAMPLE DATA FOR \w+/g) || []).join());
  for (const [old, now] of [['#lab/record', '1-194/awards'], ['#lab/record/1-88', '1-88/awards'], ['#lab/record/hulls/1-88', '1-88/hulls'], ['#lab/record/versus/1-88', '1-88/versus'],
    ['#lab/lookup/object/2-8840', '2-8840'], ['#lab/lookup/object/1-88', '1-88'], ['#lab/lookup', '1-194']]) {
    await go(w, '#lab/history'); await settle(w, 60);
    w.document.body.click(); await go(w, old); await settle(w, 200);
    check('the old address ' + old + ' opens the page over History at @' + now, w.location.hash === '#lab/history/@' + now && tab(w) === 'HISTORY' && !!w.document.querySelector('#workspace .sx-dossier'), w.location.hash);
  }
  w.document.body.click(); await go(w, '#lab/dossier/2-8840'); await settle(w, 200);
  check('a planet opens as a page: its name, its state, and the chain record shut', /KORRIN IIPLANET · OPEN/.test(text(w)) && /CHAIN RECORD/.test(text(w)) && w.document.querySelector('.sx-dossier-chain').dataset.open !== 'true' && !w.document.querySelector('.sx-dossier-fields') && !w.document.querySelector('.sx-float'), text(w).slice(-80));
  await go(w, '#lab/dossier/1-610'); await settle(w, 200);
  check('an id that does not exist is said, and 1-61 is not matched inside it', /OBJECT NOT FOUND/.test(text(w)) && !/MARROW/.test(text(w)), text(w).slice(0, 200));
  w = await dossier('#lab/dossier/1-88/awards', { terminal_achievements: refuse('Connection changed while reading this service record. Refresh the record.') }); await settle(w, 200);
  check('a refused record is shown in the backend\'s words, in its own place; the player still stands', /CONNECTION CHANGED WHILE READING THIS SERVICE RECORD/.test(text(w)) && /KESTREL/.test(text(w)) && /KORRIN II/.test(text(w)), text(w).slice(0, 300));
  const bare = await open('#lab/dossier/1-88');
  check('without dossier.js an object\'s page says so instead of drawing nothing', /NO PAGE FOR PLAYER/.test(text(bare)), text(bare).slice(0, 200));
}
{
  /* Round 3 (REVIEW_3 D1, D2, D6, D7, D15, T1, T4 and the Stats/Telemetry layout notes), on the live account's shapes. */
  const css = (await import('node:fs')).readFileSync(new URL('../../frontend/console/kit.css', import.meta.url), 'utf8');
  const now = Date.now(), H = 3600000;
  /* D6: the live ring: 18 days of rows (gaps while the app was shut), an old peak, a row taken on a half-filled snapshot. */
  const snap = JSON.parse(JSON.stringify(w.__FIX__.mcp_game_stats_snapshot));
  snap.liveness = Array.from({ length: 40 }, (_, i) => ({ ts_ms: now - (430 - i * 11) * H, height: 2000000 + i * 9000, players: 15296, live_1h: i === 5 ? 18 : 4 + (i % 5), live_24h: i === 3 ? 8781 : i === 39 ? 89 : 240 + i }));
  snap.totals.live_1h = 653; snap.totals.live_24h = 759;
  const st = await open('#lab/stats', { mcp_game_stats_snapshot: snap });
  const cards = [...st.document.querySelectorAll('#workspace .sx-sec')], by = t => cards.find(x => x.textContent.startsWith(t)), foot = x => x.querySelector('[data-chart-scale]').textContent;
  check('R3 D6: each activity card\'s figure is the last point of its own chart, so no peak is under its headline', /^ACTIVE THIS HOUR653PLAYERS/.test(by('ACTIVE THIS HOUR').textContent) && /PEAK 653$/.test(foot(by('ACTIVE THIS HOUR'))) && /^ACTIVE TODAY759/.test(by('ACTIVE TODAY').textContent) && /PEAK 8,781$/.test(foot(by('ACTIVE TODAY'))) && !/PLAYERS ACTIVE · 7 DAYS|A DAY/.test(text(st)), by('ACTIVE THIS HOUR').textContent + ' | ' + by('ACTIVE TODAY').textContent);
  check('R3 D6: a chart says the stretch its rows really cover (18 days of samples are not "7 DAYS")', /^LAST 1[78] D/.test(foot(by('ACTIVE TODAY'))) && /^LAST \d+ D/.test(foot(by('ACTIVE THIS HOUR'))), foot(by('ACTIVE TODAY')) + ' | ' + foot(by('ACTIVE THIS HOUR')));
  check('R3: a chart\'s foot goes onto a second line before PEAK is clipped or leaves its card', [...st.document.querySelectorAll('[data-chart-scale]')].every(x => x.classList.contains('in-scale')) && /\.ln\.in-scale \{ flex-wrap: wrap/.test(css));
  /* D1/D2 + T4: what each Alpha figure counts; one name for one guild. */
  const best = await open('#lab/stats/best', { matrix_refs: q => ({ refs: q.ids.map(id => ({ '0-3': { id, kind: 'guild', title: 'Celestine Sloth Society' }, '0-7': { id, kind: 'guild', title: '별빛 길드' } }[id])).filter(Boolean) }) });
  await settle(best, 120);
  const heads = [...best.document.querySelectorAll('#workspace thead th')].map(x => x.textContent);
  check('R3 D1/D2: Best says what each Alpha column counts', heads.includes('ALPHA IN REACTORS') && heads.includes('ALPHA · HELD AND INFUSED') && !heads.includes('ALPHA HELD') && !heads.includes('ALPHA INFUSED') && heads.filter(x => x === '').length <= 1, heads.join('/'));
  check('R3 T4: a guild is called by its card\'s name in both tables; a name the pixel face cannot draw is set in the reading face', /CELESTINE SLOTH SOCIETY212/.test(text(best)) && /KESTREL 1-88CELESTINE SLOTH SOCIETY/.test(text(best)) && !/CINDER WORKS/.test(text(best)) && [...best.document.querySelectorAll('#workspace td .gd-name')].some(x => x.textContent === '별빛 길드'), text(best));
  const eco = await open('#lab/stats/economy');
  check('R3 D2: the galaxy\'s Alpha tile says it counts reactors', /ALPHA IN REACTORS4\.10MgGALAXY/.test(text(eco)) && !/ALPHA INFUSED/.test(text(eco)));

  /* T1: a raid report names a raider the timeline did not. */
  const tl = JSON.parse(JSON.stringify(w.__FIX__.viz_timeline({ planet: '2-111085' }))); tl.names.players = {};
  const aa = await open('#lab/history/raid/2-111085', { viz_timeline: tl, matrix_refs: q => ({ refs: q.ids.map(id => ({ '1-303': { id, kind: 'player', title: 'Trendy' }, '1-2155': { id, kind: 'player', title: 'Graham-Edwards' } }[id])).filter(Boolean) }) });
  await settle(aa, 200);
  check('R3 T1: the after-action heading says ON TRENDY, never ON 1-303', /RAIDGRAHAM-EDWARDS.*ONTRENDY/.test(text(aa)) && !/ON1-303/.test(text(aa)), text(aa).slice(0, 200));
}
done();
