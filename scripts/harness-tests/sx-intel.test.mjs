// Intel: game stats, charts, the contest, telemetry, data health, GRASS, history, the record, lookup.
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
check('the room is Intel with its five tabs', d.querySelector('#workspace h1').textContent === 'Intel' && labels(w, '.sui-screen-nav-item').join(' ') === 'STATS TELEMETRY GRASS HISTORY RECORD');
check('overview reads the snapshot once', calls(w, 'mcp_game_stats_snapshot').length === 1);
check('overview shows the galaxy readings', /ACTS PER BLOCK12NOW/.test(text(w)) && /PLAYERS ACTIVE456TODAY/.test(text(w)) && /RAIDS7LIVE/.test(text(w)) && /STRUCTS DESTROYED TODAY1,912/.test(text(w)), text(w));
check('power is drawn in watts from milliwatts', /POWER DRAWN33\.0KW/.test(text(w)), text(w));
check('a contest chip shows while a contest runs', /BESTBLITZ/.test(text(w)));
check('the overview fills the room: nine charts, the week ones from the snapshot', d.querySelectorAll('#workspace .sx-sec').length === 9 && /PLAYERS ACTIVE · 7 DAYS469A DAY/.test(text(w)) && /STORED ORE · 7 DAYS87\.9KAT RISK/.test(text(w)) && /COMBAT \/ BLOCK3NOW/.test(text(w)), text(w));
check('a fresh reading says when, quietly, the one way time is written', /READ \d+ S AGO/.test(text(w)), text(w));
w.__EMIT__('game-stats-update', { tier: 'block', height: 2612441, point: Object.assign({}, w.__FIX__.mcp_game_stats_snapshot.series[0], { height: 2612441, chain_tx: 31 }) });
await settle(w, 1200);
check('a new block moves the reading without a re-read', /ACTS PER BLOCK31NOW/.test(text(w)) && /BLOCK 2,612,441/.test(text(w)) && calls(w, 'mcp_game_stats_snapshot').length === 1, text(w));
{
  const old = Date.now() - 6 * 3600e3, stale = await open('#lab/stats', { mcp_game_stats_snapshot: Object.assign({}, w.__FIX__.mcp_game_stats_snapshot, { fast_updated_ms: old, heavy_updated_ms: old, slow_updated_ms: old }) });
  const tag = [...stale.document.querySelectorAll('#workspace .sui-text-label')].find(x => /^READ /.test(x.textContent));
  check('a reading hours old is marked, not passed off as current', tag && tag.textContent === 'READ 6 H AGO' && tag.classList.contains('sui-text-warning'), tag && tag.className);
  const before = calls(stale, 'mcp_game_stats_snapshot').length;
  await settle(stale, 20500);
  check('the screen asks again every 20 seconds, which keeps it counted as a reader', calls(stale, 'mcp_game_stats_snapshot').length === before + 1);
}

await go(w, '#lab/stats/galaxy');
check('galaxy counts', /PLAYERS5,078/.test(text(w)) && /GUILDS41/.test(text(w)) && /FLEETS3,790212 AWAY/.test(text(w)) && /DESTROYED1,912STRUCTS · TODAY/.test(text(w)), text(w));
check('ours against the chain', /OURS \/ BLOCK325%/.test(text(w)), text(w));
await go(w, '#lab/stats/economy');
check('economy readings: a short number with its unit on the line under it', /ORE IN GROUND1\.2MORE/.test(text(w)) && /STORED ORE88\.0KORE · AT RISK/.test(text(w)) && /ALPHA INFUSED4\.1MαGALAXY/.test(text(w)) && /GRID41\.0KW · DRAWN 33\.0KW/.test(text(w)), text(w));
{
  const tiles = [...d.querySelectorAll('.sx-stat')].map(b => b.querySelector('.sui-text-display').textContent);
  check('the economy tiles sit four across the whole room, outside the side column', tiles.length === 4 && d.querySelector('.sx-stat').parentElement.parentElement.querySelectorAll('.sx-sec').length > 2 && !d.querySelector('.sx-stat').closest('.sx-grid').parentElement.closest('.sx-grid'));
  const real = await open('#lab/stats/economy', { mcp_game_stats_snapshot: Object.assign({}, w.__FIX__.mcp_game_stats_snapshot, { totals: Object.assign({}, w.__FIX__.mcp_game_stats_snapshot.totals, { ground_ore: 17219, stored_ore: 90554, total_alpha: 22664000000, player_capacity: 187465397017, structs_draw: 40150375000 }) }) });
  const shown = [...real.document.querySelectorAll('.sx-stat')].map(b => b.querySelector('.sui-text-display').textContent);
  check('live-sized figures stay within six characters so no tile clips', shown.join('|') === '17.2K|90.6K|22.7Kα|187' && /GRID187MW · DRAWN 40\.2MW/.test(text(real)) && !real.document.querySelector('.sx-stat-long'), shown.join('|'));
}
check('ore and raid pressure', /WITH ORE4,100PLANETS6,120/.test(text(w)) && /FLEETS AWAY212/.test(text(w)));
check('live raids are listed, finished ones are not', /RAIDS NOW · 1/.test(text(w)) && /2-88121-881-194INITIATED/.test(text(w)) && !/2-4410/.test(text(w)), text(w));
await click(w, '2-88121-881-194INITIATED');
check('a raid row opens its map', calls(w, 'mcp_raid_view_open').some(c => c.args.planetId === '2-8812'));
await go(w, '#lab/stats/engine');
check('engine stages', /QUEUED14TO SIGN/.test(text(w)) && /IN FLIGHT5OF 16/.test(text(w)) && /WAITING31PROOFS/.test(text(w)) && /SIGNING5 OF 16/.test(text(w)), text(w));
await go(w, '#lab/stats/best');
check('best guilds join their capacity by exact id', /PLANETS DONE/.test(text(w)) && /CINDER WORKS21264012\.5KW1\.4M/.test(text(w)), text(w));
{
  const snap = JSON.parse(JSON.stringify(w.__FIX__.mcp_game_stats_snapshot));
  snap.guilds.forEach(g => { g.planets_complete = 0; });
  let b = await open('#lab/stats/best', { mcp_game_stats_snapshot: snap });
  check('planets nobody counted are not drawn as a column of zeros', !/PLANETS DONE/.test(text(b)) && /CINDER WORKS21212\.5KW1\.4M/.test(text(b)), text(b));
  snap.guilds[0].planets_complete = null; snap.guilds[1].planets_complete = 590; snap.guilds[2].planets_complete = 0;
  b = await open('#lab/stats/best', { mcp_game_stats_snapshot: snap });
  check('one uncounted guild is a dash beside counted ones, a counted zero stays zero', /CINDER WORKS212—12\.5KW/.test(text(b)) && /ORBITAL HYDRO188590/.test(text(b)) && /TIDEWRIGHT600/.test(text(b)), text(b));
}
check('best players by alpha, own row marked', /#1KESTREL 1-88CINDER WORKS912K/.test(text(w)) && [...d.querySelectorAll('.sui-text-primary')].some(x => /YOU 1-194/.test(x.textContent)), text(w));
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
check('the ladder re-sorts by ore', /#1TERN 1-61ORBITAL HYDRO5,200/.test(text(w)), text(w));

w = await open('#lab/stats', { mcp_game_stats_snapshot: { auth_ok: false, totals: {}, series: [], guilds: [], liveness: [] }, mcp_contest: { running: null } });
check('an unread galaxy is dashes, never zeros', /PLAYERS ACTIVE—TODAY/.test(text(w)) && /NO SAMPLES YET/.test(text(w)) && !/PLAYERS ACTIVE0/.test(text(w)), text(w));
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
check('targets are read on request', calls(w, 'terminal_influence_hunt')[0].args.contest === 2 && /2-4410KESTRELCINDER WORKS2,410300/.test(text(w)), text(w));
w = await open('#lab/stats/contest', { mcp_contest: { running: null } });
check('with no contest the screen is absent', /NO CONTEST RUNNING/.test(text(w)) && calls(w, 'terminal_influence').length === 0);
w = await open('#lab/stats/contest', { terminal_influence: refuse('Guild API requires login — sign in via the Structs app first') });
check('a contest refusal is shown', /GUILD API REQUIRES LOGIN/.test(text(w)));

/* ── Chart builder ── */
w = await open('#lab/charts');
check('the old chart route opens the builder under Stats', /CHART BUILDER/.test(text(w)) && w.document.querySelector('.sui-screen-nav-item.sui-mod-active').textContent === 'STATS');
let req = calls(w, 'terminal_chart_series').pop().args;
check('my armada · ore mined · 7 days is the first series', JSON.stringify(req.series) === JSON.stringify([{ source: 'ledger', metric: 'ore_mined', subject: 'armada' }]) && req.windowS === 604800, JSON.stringify(req));
check('the chart shows the last reading and its range', /ORE MINED · ARMADA · 7 D/.test(text(w)) && /4,212ORE · LAST/.test(text(w)) && /28 SAMPLES/.test(text(w)) && /HIGH4,212/.test(text(w)), text(w));
check('the series is a stepped line', !!w.document.querySelector('svg.sx-chart path'));
await click(w, 'BARS');
check('bars on request', !!w.document.querySelector('.sx-bars'));
const pick = async (label) => { const l = [...w.document.querySelectorAll('label')].find(x => x.textContent === label); l.previousElementSibling.previousElementSibling.checked = true; l.previousElementSibling.previousElementSibling.dispatchEvent(new w.Event('change')); await settle(w, 60); };
await pick('MY GUILD');
check('my guild is the guild scope of the account', calls(w, 'terminal_chart_series').pop().args.series[0].subject === 'guild:0-1');
await pick('RAIDS BY LANDED');
check('a series with no samples says so', /NO SAMPLES IN THIS WINDOW/.test(text(w)), text(w));
await pick('HULLS LOST');
check('a series the backend refuses is shown in its words', /UNKNOWN LEDGER METRIC HULLS_LOST/.test(text(w)), text(w));
await pick('ONE PLAYER');
check('one player waits for an id', /NAME A PLAYER ID/.test(text(w)));
await pick('MY ARMADA'); await pick('ALPHA REFINED');
check('saved charts are listed', /SAVED · 2/.test(text(w)) && /POWERPOWERDELETE/.test(text(w)), text(w));
await click(w, 'SAVE');
check('a chart needs a name before it is saved', /NAME THE CHART FIRST/.test(text(w)) && calls(w, 'terminal_chart_save').length === 0);
w.document.querySelector('input[aria-label="Chart name"]').value = 'Refined';
await click(w, 'SAVE');
const savedCall = calls(w, 'terminal_chart_save')[0].args;
check('saving sends the series as the chart', savedCall.name === 'Refined' && JSON.parse(savedCall.params.series)[0].metric === 'alpha_refined' && savedCall.params.window === '604800' && savedCall.params.mode === 'bars', JSON.stringify(savedCall));
check('the list is re-read after a save', /SAVED · 3/.test(text(w)) && /REFINED/.test(text(w)));
await click(w, 'DELETE', [...w.document.querySelectorAll('.ln')].find(r => /^POWER/.test(r.textContent)));
check('deleting asks first', /DELETE CHART/.test(float(w)) && /POWER/.test(float(w)) && calls(w, 'terminal_chart_delete').length === 0);
await click(w, 'DELETE', w.document.querySelector('.sx-float'));
check('deleting sends the name once confirmed', calls(w, 'terminal_chart_delete')[0].args.name === 'Power');
await click(w, 'DONE', w.document.querySelector('.sx-float'));
check('the list is re-read after a delete', /SAVED · 2/.test(text(w)) && !/POWERPOWER/.test(text(w)), text(w));

w = await open('#lab/charts/saved/Power');
check('a saved chart opens by name with its own window and mode', /POWER · 6-8 · 24 H/.test(text(w)) && calls(w, 'terminal_chart_series')[0].args.windowS === 86400 && !!w.document.querySelector('.sx-bars'), text(w));
await go(w, '#lab/charts/saved/Missing');
check('a missing saved chart is said', /SAVED CHART "MISSING" WAS NOT FOUND/.test(text(w)));
await go(w, '#lab/charts/providers/10-4,10-40');
check('provider rates open side by side', calls(w, 'terminal_chart_series').pop().args.series.map(s => s.subject).join() === '10-4,10-40' && /RATE · 10-40/.test(text(w)));
w = await open('#lab/stats/charts', { terminal_chart_catalog: refuse('catalogue offline') });
check('a catalogue failure is shown', /CATALOGUE OFFLINE/.test(text(w)));

/* ── Telemetry ── */
w = await open('#lab/telemetry');
const tel = calls(w, 'terminal_onboarding')[0].args;
check('telemetry asks for real players only', tel.filters.replicants === undefined && tel.fresh === false);
check('the new-player path over 30 days', /NEW PLAYERS · 30 DAYS/.test(text(w)) && /JOINED160/.test(text(w)) && /MINED ORE102 · 64%/.test(text(w)) && /REFINED AND RAIDED30 · 19%/.test(text(w)), text(w));
check('join weeks, newest first, unmeasured weeks as dashes', /12-0712———/.test(text(w)) && /11-165062%34%—/.test(text(w)), text(w));
check('who is left out is counted', /SERVERS HEARD1 OF 2/.test(text(w)) && /REPLICANTS OUT3,372/.test(text(w)) && /TEST ACCOUNTS2 OUT/.test(text(w)), text(w));
await click(w, '7 D');
check('the window switches without a re-read', /NEW PLAYERS · 7 DAYS/.test(text(w)) && /JOINED40/.test(text(w)) && calls(w, 'terminal_onboarding').length === 1);
await go(w, '#lab/growth/acquisition');
check('the old acquisition route opens Join', w.document.querySelector('a[aria-current="true"]').textContent === 'JOIN' && /SIGNUP STEPS/.test(text(w)));
check('signup steps in order, optional steps marked', /RECOVERY KEY FAQ61—OPTIONAL.*CONNECTING2,14021100%.*RECOVERY KEY CREATE1,45023268%/.test(text(w)), text(w));
check('signups are read per server, with the server that did not answer', /BY SERVER · 2/.test(text(w)) && /BETA\.STRUCTS\.TEST2,1361,101HEARD/.test(text(w)) && /TIDE\.STRUCTS\.TEST——SILENT/.test(text(w)), text(w));
check('an unread window is a dash', /30 D——/.test(text(w)) && /ALL2,1401,091/.test(text(w)));
await go(w, '#lab/growth/activation');
check('the old activation route opens Learn', /OFFERED1,102/.test(text(w)) && /COMPLETED40237%/.test(text(w)) && /REBUILD · DEPLOY COMMAND SHIP7008876%/.test(text(w)) && /MINED ORE30066%0\.2 D/.test(text(w)), text(w));
await go(w, '#lab/growth/retention');
check('the old retention route opens Stay', /JOIN WEEKS/.test(text(w)) && /2026-11-23250%———1/.test(text(w)) && /HERE.*TODAY1/.test(text(w)), text(w));
await click(w, '2026-11-23250%———1');
check('a join week opens its players, each a door to the dossier', /JOINED 2026-11-23 · 2/.test(text(w)) && /WREN 1-97002026-11-24NOT YET/.test(text(w)) && /ILEX 1-97012026-11-25BOTH FIRSTS/.test(text(w)), text(w));
await go(w, '#lab/telemetry/leaving');
check('quiet shows how far they got', /QUIET 7 DAYS · 264/.test(text(w)) && /NOT STARTED46/.test(text(w)) && /MARLOW 1-9601/.test(text(w)), text(w));
check('L-09: the page speaks of a state, in no alarm colour', w.document.querySelector('a[aria-current="true"]').textContent === 'QUIET' && !/LEAVING|NO ACTION|NEVER|GONE|\bLEFT\b|ACTIVATED/.test(text(w)) && !w.document.querySelector('#workspace .sui-text-destructive, #workspace .sui-text-warning'), text(w));
check('L-09: quiet players are charted by how far they got, and the list says how many it shows', !!w.document.querySelector('#workspace .sx-bars[aria-label="Quiet players by the last first they reached"]') && /1–\d+ OF \d+/.test(text(w)), text(w));
[...w.document.querySelectorAll('[role="button"]')].find(x => /^BOTH FIRSTS/.test(x.textContent)).click(); await settle(w, 60);
check('a bucket lists its players', /BOTH FIRSTS · 1/.test(text(w)) && /CORSAIR 1-7001/.test(text(w)), text(w));
await go(w, '#lab/telemetry');
check('L-09: the first page says quiet, not leaving', /QUIET · 7 DAYS/.test(text(w)) && /NOT STARTED46/.test(text(w)) && !/LEAVING|NO ACTION EVER|LEFT AFTER/.test(text(w)), text(w));
await go(w, '#lab/telemetry/join');
check('L-09: Join charts the signup funnel over its table', !!w.document.querySelector('#workspace .sx-bars[aria-label^="Players who reached each signup step"]') && /STEPREACHEDSTOPPEDWENT ON/.test(text(w)), text(w));
await go(w, '#lab/telemetry/stay');
check('L-09: Stay charts each join week still playing a week later', !!w.document.querySelector('#workspace .sx-bars[aria-label="Share of each join week still playing a week later"]') && /STILL PLAYING AFTER A WEEK · BY JOIN WEEK/.test(text(w)), text(w));
w = await open('#lab/telemetry', { terminal_onboarding: refuse('guild list: HTTP 502') });
check('a telemetry failure is shown with a retry', /GUILD LIST: HTTP 502/.test(text(w)) && /TRY AGAIN/.test(text(w)));
w = await open('#lab/telemetry', { terminal_onboarding: { segments: [], servers: [], guilds: [], crawl: {} } });
check('no telemetry is an empty state', /NO TELEMETRY YET/.test(text(w)));

/* ── Data health ── */
w = await open('#lab/network');
check('the old network route opens Data under Telemetry', w.document.querySelector('.sui-screen-nav-item.sui-mod-active').textContent === 'TELEMETRY' && w.document.querySelector('a[aria-current="true"]').textContent === 'DATA');
check('each source with its reading and state', /DEGRADED5 OF 6 OK/.test(text(w)) && /RELAY 2STALLED · READS ON RELAY 16 MINDEGRADED/.test(text(w)) && /SENSOR FEEDLAST FRAME 0S AGO—OK/.test(text(w)) && /BLOCK 2,612,440/.test(text(w)), text(w));
{
  const fig = t => (/RELAY 1(?:[A-Z]+ · )?([\d,]+) BLOCKS? BEHIND/.exec(t) || [])[1], node = t => (/NODE BEHIND([\d,]+) BLOCKS/.exec(t) || [])[1];
  check('X-03: the node\'s lag is one figure: the source row and the stream card agree', fig(text(w)) === '2' && node(text(w)) === '2', text(w));
  const base = w.__FIX__.mcp_health, behind = JSON.parse(JSON.stringify(base));
  behind.chain = Object.assign(behind.chain, { lag: 45, state: 'behind' });
  behind.verdict.parts = behind.verdict.parts.map(p => (p.key === 'relay1' ? Object.assign(p, { state: 'degraded', word: 'Degraded', words: ['behind', '45 blocks behind'] }) : p));
  const lag = await open('#lab/telemetry/data', { mcp_health: behind });
  check('X-03: a node behind is drawn degraded with the same figure in both places', /RELAY 1BEHIND · 45 BLOCKS BEHIND.*?DEGRADED/.test(text(lag)) && node(text(lag)) === '45' && [...lag.document.querySelectorAll('.sui-text-warning')].some(x => x.textContent === '45 BLOCKS'), text(lag));
}
check('servers heard and who is left out', /BETA\.STRUCTS\.TEST3 GUILDS/.test(text(w)) && /TIDE\.STRUCTS\.TESTNO ANSWER/.test(text(w)) && /REPLICANTS3,372/.test(text(w)) && /TEST ACCOUNTS2/.test(text(w)) && /NO GUILD SERVER41/.test(text(w)), text(w));
await click(w, 'READ AGAIN');
check('read again asks the servers afresh', calls(w, 'terminal_onboarding').pop().args.fresh === true && calls(w, 'mcp_health').length >= 3);
await click(w, 'SAVE LOG BUNDLE');
check('the log bundle is saved and its place shown', calls(w, 'export_log_bundle').length === 1 && /SAVED · 23\.4 MB/.test(text(w)) && /STRUCTS-2026-12-11-LOG\.ZIP/.test(text(w)), text(w));
await go(w, '#lab/network/history');
check('health history counts its intervals', calls(w, 'viz_health')[0].args.window === '24h' && /OK67%8 OF 12/.test(text(w)) && /DEGRADED2INTERVALS/.test(text(w)) && /STOPPED1INTERVALS/.test(text(w)) && /NO READING1INTERVALS/.test(text(w)) && /SIGNER LINK SILENT 3M/.test(text(w)) && /REFUSED 3/.test(text(w)), text(w));
await click(w, '7 D');
check('the history window is sent', calls(w, 'viz_health').pop().args.window === '7d');
w = await open('#lab/telemetry/data', { mcp_health: refuse('watchdog not started'), terminal_onboarding: refuse('guild list: HTTP 502') });
check('each health read fails on its own', /WATCHDOG NOT STARTED/.test(text(w)) && /GUILD LIST: HTTP 502/.test(text(w)));

/* ── GRASS ── */
w = await open('#lab/grass');
check('the stream reads its backlog newest first', calls(w, 'mcp_grass_recent')[0].args.limit === 300 && /2,612,440PLANET 2-8812RAIDINITIATED · KESTREL.*2,612,440KESTRELSENT-100α.*2,612,440PLAYER 1-194REFINED\+4α/.test(text(w)), text(w));
check('frames are worded from their detail', /FLEET 9-61FLEET LEFTTO PLANET 2-8812/.test(text(w)) && /STRUCT 5-240228STRUCT STATEONLINE → DESTROYED/.test(text(w)) && /STRUCT 5-44STRUCT HEALTH6 → 4/.test(text(w)), text(w));
check('stream health', /STATECONNECTED/.test(text(w)) && /THIS MINUTE412/.test(text(w)) && /DROPPED0/.test(text(w)) && /RECONNECTS1/.test(text(w)));
check('alpha seen by frame, each amount with its mark', /ALPHA BY FRAME/.test(text(w)) && /IN4α/.test(text(w)) && /OUT100α/.test(text(w)) && w.document.querySelectorAll('#workspace .sx-alpha').length >= 4, text(w));
w.__EMIT__('grass-event', { category: 'block', subject: 'consensus', detail: { height: 2612441 }, timestamp: Date.now() });
await settle(w, 700);
check('a live frame arrives at the top', /LIVE0\.1 \/ S/.test(text(w)) && text(w).indexOf('CONSENSUSBLOCKBLOCK 2,612,441') < text(w).indexOf('PLANET 2-8812') && text(w).indexOf('CONSENSUSBLOCKBLOCK 2,612,441') > 0, text(w));
await click(w, 'PAUSE');
w.__EMIT__('grass-event', { category: 'seized', subject: 'structs.inventory.ore.0-3.1-88.x', detail: { denom: 'ore', owner_id: '1-88', direction: 'credit', amount: 912, block_height: 2612442 }, timestamp: Date.now() });
await settle(w, 700);
check('paused holds new frames back and counts them', /PAUSED/.test(text(w)) && /\+1/.test(text(w)) && !/\+912 ORE/.test(text(w)), text(w));
await click(w, 'RESUME');
check('resume lets them in', /ORE TAKEN\+912 ORE/.test(text(w)), text(w));
await click(w, 'MINE');
check('mine keeps frames that name my exact id', /PLAYER 1-194REFINED/.test(text(w)) && /STRUCT 5-44/.test(text(w)) && !/KESTREL/.test(text(w)) && !/5-240228/.test(text(w)), text(w));
await click(w, 'ALL');
await click(w, '2,612,440PLANET 2-8812RAIDINITIATED · KESTREL');
check('a picked frame is read out in plain words', /FRAMEEVENTRAID/.test(text(w)) && /FLEET9-880/.test(text(w)) && /PLANET2-8812/.test(text(w)) && /BLOCK2,612,440/.test(text(w)) && /PLAYERKESTREL · 1-88/.test(text(w)) && /MAPDOSSIERCOPY/.test(text(w)), text(w));
await click(w, 'MAP');
check('the frame opens its planet', calls(w, 'mcp_raid_view_open').some(c => c.args.planetId === '2-8812'));
{
  /* L-02 + X-18: the frames a live account sends, in the words a player reads. */
  const I = w.__INTEL__, live = await open('#lab/grass', { mcp_grass_recent: { events: I.liveFrames, categories: [], lookups: I.lookups } });
  const t = text(live), cells = [...live.document.querySelectorAll('#workspace tbody th, #workspace tbody td')];
  check('L-02: a subject is named where the stream knows the name', /HUGH-FENWICKLAST ACTION/.test(t) && /HUGH-FENWICKLOAD/.test(t) && /MARKLIFERRECEIVED/.test(t) && /GREG-EASTWOOD \(1-1535\)ACT SETTLED/.test(t) && /HIGH ALTITUDE INTERCEPTOR 5-941348BUILD STARTED/.test(t), t);
  check('L-02: backend field names are plain words, with the reading not the field name', /LAST ACTIONBLOCK 4,124,901/.test(t) && /LOAD3\.9KW → 4\.6KW/.test(t) && /RECEIVED\+1αFROM SALLY-PATEL/.test(t) && /ACT SETTLEDVAULT SEND · SUCCEEDED/.test(t) && !/ATTRIBUTE|STRUCTSLOAD|LASTACTION|UALPHA|\/STRUCTS|TX SETTLED|VALUE/.test(t), t);
  check('X-18: block numbers are one format, and a settled act has its block', (t.match(/4,124,901/g) || []).length >= 4 && !/4124901|4124899/.test(t) && !/—HIGH ALTITUDE|—GREG/.test(t), t);
  check('X-18: no cell is cut: each wraps between words', cells.length > 0 && cells.every(c => c.style.whiteSpace === 'normal') && !cells.some(c => c.querySelector('.el')) && live.document.querySelector('#workspace table').style.tableLayout === 'fixed');
  await click(live, [...live.document.querySelectorAll('tr[tabindex]')].find(r => /ACT SETTLED/.test(r.textContent)).textContent.trim());
  const card = [...live.document.querySelectorAll('#workspace .sx-sec')].find(x => /^FRAME/.test(x.textContent)), ct = card.textContent;
  check('X-18: the FRAME card says every field whole', /ACTVAULT SEND/.test(ct) && /SIGNED BYGREG-EASTWOOD \(1-1535\)/.test(ct) && /ACT ID988497D64C2AD7833F95D54454C416543B47E97D4B32D71013A0D0ECFAE834CF/.test(ct) && /BLOCK4,124,901/.test(ct) && [...card.querySelectorAll('.sui-text-label')].find(x => /^988497/.test(x.textContent)).style.whiteSpace === 'normal' && !/…/.test(ct), ct);
  check('X-18: the card\'s actions are a row that wraps, each whole', /COPY$/.test(card.querySelector('.sx-chips').textContent) && card.querySelector('.sx-chips').classList.contains('sx-chips'));
  live.__EMIT__('grass-lookups', { players: { '1-3419': 'Derek-Silva' } });
  live.__EMIT__('grass-event', { category: 'ore', subject: 'structs.grid.player.1-3419.1-3419', detail: { attribute_type: 'ore', object_id: '1-3419', object_type: 'player', player_id: '1-3419', value: 165, value_old: 164, value_old_p: 164, value_p: 165 }, timestamp: Date.now() });
  await settle(live, 700);
  check('L-02: a name learned while the stream runs is used', /DEREK-SILVAORE HELD164 → 165/.test(text(live)), text(live));
}
w = await open('#lab/grass', { mcp_grass_recent: { events: [], categories: [], lookups: {} } });
check('an empty stream says so', /NO FRAMES YET/.test(text(w)));
w = await open('#lab/grass', { mcp_grass_recent: refuse('event buffer unavailable') });
check('a backlog failure is shown', /EVENT BUFFER UNAVAILABLE/.test(text(w)));

w = await open('#lab/grass/watches');
check('watches list what tells you, by group', /RAIDS · 2/.test(text(w)) && /RAID ON USOS \+ ALERT \+ NEEDS \+ FEED \+ SOUND RAID ALARMON/.test(text(w)) && /POWER NEARLY USEDNEEDS \+ FEEDOFF/.test(text(w)), text(w));
const sw = label => w.document.querySelector('[role="switch"][aria-label="Alert for ' + label + '"]');
sw('Power nearly used').click(); await settle(w, 60);
check('a watch is switched on and re-read', calls(w, 'mcp_notify_route_set')[0].args.row === 'power_used' && calls(w, 'mcp_notify_route_set')[0].args.dest === 'alert' && calls(w, 'mcp_notify_route_set')[0].args.on === true && /POWER NEARLY USEDALERT \+ NEEDS \+ FEEDON/.test(text(w)), text(w));
check('a watch that is always on cannot be switched', sw('System degraded').getAttribute('aria-disabled') === 'true');
w = await open('#lab/grass/watches', { mcp_notify_route_set: refuse("'console-lab' shows other players' content and may not sign or change settings") });
w.document.querySelector('[role="switch"][aria-label="Alert for Raid on us"]').click(); await settle(w, 60);
check('a refused switch is shown and nothing changes', /MAY NOT SIGN OR CHANGE SETTINGS/.test(text(w)) && /RAID ON US.*ON/.test(text(w)));

/* ── History ── */
w = await open('#lab/history');
check('history is my own by default', calls(w, 'mcp_feed_lines')[0].args.scope === 'me' && calls(w, 'mcp_feed_lines')[0].args.limit === 200);
check('lines read when, by, what and where', /THEMKESTREL RAIDED 2-8812 · 5-44 · HP 6 → 4 · 0 ORE TAKENKESTRELAFTER ACTION/i.test(text(w)) && /HARVESTREFINED 44α ON ASHFALL44αHARVEST/i.test(text(w)) && /5 LINES/i.test(text(w)), text(w));
check('quiet lines stay out', !/QUIET ROUTING LINE/i.test(text(w)));
check('L-02: a routine line is the body colour; only a warning is amber and a raid on us red', !w.document.querySelector('#workspace table .sui-text-warning') && [...w.document.querySelectorAll('.sui-text-destructive')].some(x => /KESTREL RAIDED/i.test(x.textContent)) && [...w.document.querySelectorAll('#workspace td .sx-read')].some(x => /insufficient charge/i.test(x.textContent) && !/sui-text-(warning|destructive)/i.test(x.className)));
check('T-01: an amount of Alpha in a line is drawn with its mark, and again in its own column', [...w.document.querySelectorAll('#workspace td .sx-alpha')].filter(x => x.getAttribute('aria-label') === '44 Alpha').length === 2);
await click(w, 'ORDERS');
check('orders asks the backend for order lines', calls(w, 'mcp_feed_lines').pop().args.actor === 'ORDER' && /1 LINES/i.test(text(w)));
await click(w, 'RAIDS');
check('raids keeps raid lines', /1 LINES/i.test(text(w)) && /KESTREL RAIDED/i.test(text(w)));
await click(w, 'ALL');
await go(w, '#lab/history/guild');
check('guild history is scoped to my guild', calls(w, 'mcp_feed_lines').pop().args.scope === 'guild:0-1');
await go(w, '#lab/operations/order/Harvest');
check('the old order route reads that order', calls(w, 'mcp_feed_lines').pop().args.actor === 'ORDER Harvest' && /ORDER HARVEST/i.test(text(w)) && /1 LINES/i.test(text(w)));
await go(w, '#lab/operations/player/1-88');
check('the old player route reads that subject', calls(w, 'mcp_feed_lines').pop().args.subject.id === '1-88' && /1 LINES/i.test(text(w)));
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
  const busy = w.__INTEL__.busy, serve = a => { let out = JSON.parse(JSON.stringify(busy)); if (a.actor) out = out.filter(l => l.actor === a.actor); if (a.since_ms) out = out.filter(l => l.t_ms >= a.since_ms); return { lines: out }; };
  const h = await open('#lab/history', { mcp_feed_lines: serve });
  const rowsOf = () => [...h.document.querySelectorAll('#workspace tbody tr')].map(r => r.textContent);
  let t = text(h);
  check('W-04: forty-five sweeps are one row with their count and when the last was', rowsOf().filter(r => /SWEPT/i.test(r)).length === 1 && /LAST (?:[A-Z]{3} \d+ )?\d\d:\d\dSWEEPSWEPT 25α FROM 25 PLAYERS TO YOU · 587 STILL OVER THRESHOLD×45/i.test(t), t);
  check('W-04: the fold shows the Alpha its lines moved, summed, by K.alpha', /×451,147αSWEEP/i.test(t) && !/PLAYER\(S\)/i.test(t), t);
  check('W-04: an alert printed twice in a second is one line, and the same alert hours apart folds', rowsOf().filter(r => /POWER UTILIZATION/i.test(r)).length === 1 && /SYSTEMALERT · POWER UTILIZATION CROSSED 80% — NOW AT 84% \(141\.01MW\/166\.95MW\)×2/i.test(t) && !/REGISTRY/i.test(t), t);
  check('W-04: the raid is not under the routine lines: it is drawn first', /RAIDS · LATEST/i.test(t) && t.toUpperCase().indexOf('RAID ON 2-8840 LANDED') < t.toUpperCase().indexOf('SWEPT') && rowsOf().filter(r => /RAID ON 2-8840/i.test(r)).length === 1 && /RAID ON 2-8840 LANDED · 273 ORE TAKEN.*?AFTER ACTION/i.test(t), t);
  check('L-02: nothing routine is amber; the one warning is', [...h.document.querySelectorAll('#workspace table .sui-text-warning')].map(x => x.textContent.toUpperCase()).join('|') === 'CLOCK STALLED · NO SYNC FOR 45 S', [...h.document.querySelectorAll('#workspace table .sui-text-warning')].map(x => x.textContent).join('|'));
  check('W-04: the web board going on and off is one row in All', rowsOf().filter(r => /WEB BOARD/i.test(r)).length === 1 && /TURNED THE WEB BOARD ON×6/i.test(t), t);
  check('the count says lines and rows', /57 LINES IN 7 ROWS/i.test(t), t);
  await click(h, rowsOf().find(r => /SWEPT/i.test(r)).trim());
  check('W-04: a folded row opens to its lines, each with its time and its Alpha', rowsOf().filter(r => /SWEPT/i.test(r)).length === 46 && /HIDE/i.test(text(h)) && /SWEPT 26α FROM 25 PLAYERS TO YOU · 582 STILL OVER THRESHOLD26α/i.test(text(h)), text(h));
  await click(h, rowsOf().find(r => /×45/i.test(r)).trim());
  check('…and closes again', rowsOf().filter(r => /SWEPT/i.test(r)).length === 1);
  check('M-21: an act with a way back says UNDO', /SWITCHED ORDER HARVEST OFFHARVESTUNDO/i.test(text(h)) && /SET GUARD · TANK 5-44 GUARDS 5-31TANKUNDO/i.test(text(h)), text(h));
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
  check('W-04: Agent is what an agent did to the game: the web board is not in it', calls(ag, 'mcp_feed_lines').pop().args.actor === 'AGENT' && /SWITCHED ORDER HARVEST OFF/i.test(text(ag)) && !/WEB BOARD/i.test(text(ag)) && /1 LINES/i.test(text(ag)), text(ag));
  await click(ag, 'ACCESS');
  check('W-04: the web board has a kind of its own', /TURNED THE WEB BOARD ON×6/i.test(text(ag)) && !/HARVEST/i.test(text(ag)), text(ag));
  await click(ag, 'ALL');
  await go(ag, '#lab/history/hour');
  const sent = calls(ag, 'mcp_feed_lines').pop().args;
  check('M-25: the last hour is a view of its own, asked of the backend by time', Math.abs(Date.now() - 3600000 - sent.since_ms) < 5000 && sent.scope === 'me' && ag.document.querySelector('a[aria-current="true"][href="#lab/history"]').textContent === 'LAST HOUR' && /LAST HOUR$/i.test(text(ag).replace(/ACTSLAST RAID.*/, '')) && !/CLOCK STALLED/i.test(text(ag)) && /SWEPT/i.test(text(ag)), text(ag));
  const none = await open('#lab/history/hour', { mcp_feed_lines: { lines: [] } });
  check('M-25: an hour with nothing in it says so', /NOTHING IN THE LAST HOUR/i.test(text(none)));
}

w = await open('#lab/history/acts');
check('acts list every signed act and its result', calls(w, 'mcp_tx_snapshot')[0].args.historyOnly === true && /1-4127STRUCT ORE MINER COMPLETEHARVESTACCEPTED/.test(text(w)) && /1-4266STRUCT BUILD INITIATEBUILDNOT ENOUGH CHARGE \(0 OF 5\)\./.test(text(w)) && /PLAYER SEND—INSUFFICIENT FUNDS/.test(text(w)), text(w));
await click(w, [...w.document.querySelectorAll('tr[tabindex]')][0].textContent.trim());
check('an act opens its chain receipt', calls(w, 'terminal_tx_receipt')[0].args.tx_hash === 'A1B2C3D4'.repeat(8) && /BLOCK2,612,431/.test(float(w)) && /GAS84,210/.test(float(w)), float(w));
await click(w, 'DONE', w.document.querySelector('.sx-float'));
await click(w, 'ISSUES');
check('issues keeps what failed', /2 OF 3/.test(text(w)) && !/ACCEPTED/.test(text(w)));
w = await open('#lab/history/acts', { mcp_tx_snapshot: { queue: null, queue_error: null, history: [], history_error: 'telemetry database locked', order_scope: null } });
check('a history error from the backend is shown', /TELEMETRY DATABASE LOCKED/.test(text(w)));

w = await open('#lab/history/raid/2-8840');
check('after action asks for that planet', calls(w, 'viz_timeline')[0].args.planet === '2-8840' && calls(w, 'viz_timeline')[0].args.scope === 'armada');
check('the raid result', /RAID · 2-8840LANDED · BY US/.test(text(w)) && /ORE WON912/.test(text(w)) && /TOOK31 MIN/.test(text(w)) && /YOU LOST1STRUCTS/.test(text(w)) && /THEY LOST1STRUCTS/.test(text(w)), text(w));
check('your fleet, shot by shot', /COMMAND SHIP 5-2126ALIVE/.test(text(w)) && /STARFIGHTER 5-1212ALIVE/.test(text(w)) && /SAM LAUNCHER 5-1700LOST/.test(text(w)), text(w));
check('how it went, in order', /FLEET 9-194 ARRIVED.*DESTROYED THEIR COMMAND SHIP.*LOST OUR SAM LAUNCHER.*RAID PROOF STARTED.*RAID PROOF FINISHED.*RAID SUCCESSFUL · 912 ORE/.test(text(w)), text(w));
await click(w, 'WATCH ON THE MAP');
check('watch again opens the map', calls(w, 'mcp_raid_view_open').some(c => c.args.planetId === '2-8840'));
await go(w, '#lab/history/raid/2-1');
check('a planet with no raid says so', /NO RAID IN THE RECORD/.test(text(w)));
await go(w, '#lab/history/raid');
check('with no planet the newest raid is read', calls(w, 'viz_timeline').pop().args.planet === undefined && /RAID · 2-8840/.test(text(w)));
w = await open('#lab/history/raid/2-8840', { viz_timeline: refuse("unknown window '9d' (1h, 8h, 24h, 7d, 30d)") });
check('an after-action refusal is shown', /UNKNOWN WINDOW/.test(text(w)));

/* ── Record ── */
{
  const late = (ms, v) => () => new Promise(r => setTimeout(() => r(typeof v === 'function' ? v() : JSON.parse(JSON.stringify(v))), ms));
  const base = (await open('#lab/stats')).__FIX__;
  const slow = await open('#lab/record', { terminal_achievements: late(400, () => base.terminal_achievements({ player: '1-194' })), mcp_harm: late(800, base.mcp_harm), mcp_game_stats_snapshot: late(150, base.mcp_game_stats_snapshot) });
  await settle(slow, 60);
  check('who it is shows before the slow reads land', /YOU 1-194ORBITAL HYDRO/.test(text(slow)) && /READING THE TALLIES/.test(text(slow)) && !/RAIDS WON/.test(text(slow)) && /SEE ANOTHER PLAYER/.test(text(slow)), text(slow));
  const typed = slow.document.querySelector('input[aria-label="Find a player"]'); typed.value = 'te';
  await settle(slow, 180);
  check('ranks land on their own while the tallies still read', /ALPHA#3/.test(text(slow)) && /READING THE TALLIES/.test(text(slow)), text(slow));
  await settle(slow, 300);
  check('tallies land while the head to head still reads', /RAIDS WON12OF 19/.test(text(slow)) && /AGAINST · 30 DAYSREADING/.test(text(slow)), text(slow));
  await settle(slow, 450);
  check('the last part lands and what was typed is kept', /CINDER WORKS9 WON · 4 LOST/.test(text(slow)) && slow.document.querySelector('input[aria-label="Find a player"]').value === 'te', text(slow));
  const part = await open('#lab/record', { mcp_harm: refuse('War record store is locked') });
  check('one failed part says why and the rest still draws', /WAR RECORD STORE IS LOCKED/.test(text(part)) && /RAIDS WON12OF 19/.test(text(part)) && /ALPHA#3/.test(text(part)), text(part));
  part.__FIX__.mcp_harm = base.mcp_harm;
  await click(part, 'TRY AGAIN');
  check('a failed part is retried alone', /CINDER WORKS9 WON · 4 LOST/.test(text(part)) && calls(part, 'mcp_harm').length === 2 && calls(part, 'terminal_achievements').length === 1, text(part));
}
{
  /* W-07: "READING THE TALLIES" is there only while there is nothing to show, and never for ever. */
  const base = (await open('#lab/stats')).__FIX__;
  let hang = true;
  const stuck = await boot({ hash: '#lab/stats', rooms: ['intel'], fixtures: ['intel'], fix: { terminal_achievements: a => (hang ? new Promise(() => {}) : base.terminal_achievements(a)) } });
  stuck.__SX_PATIENCE__ = 0.004;
  await go(stuck, '#lab/record');
  check('W-07: while the tallies read, the rest of the record is drawn', /READING THE TALLIES/.test(text(stuck)) && /WHERE YOU RANKALPHA#3/.test(text(stuck)), text(stuck));
  await settle(stuck, 320);
  check('W-07: tallies that never answer settle as a failure with a retry, not a line that reads for ever', !/READING THE TALLIES/.test(text(stuck)) && /THE TALLIES DID NOT ANSWER IN/.test(text(stuck)) && /TRY AGAIN/.test(text(stuck)), text(stuck));
  hang = false;
  await click(stuck, 'TRY AGAIN');
  check('W-07: the retry reads the tallies alone and the line is gone once they land', /RAIDS WON12OF 19/.test(text(stuck)) && !/READING THE TALLIES|DID NOT ANSWER/.test(text(stuck)), text(stuck));
  hang = true;
  await go(stuck, '#lab/record/hulls'); await go(stuck, '#lab/stats'); await go(stuck, '#lab/record');
  check('W-07: coming back, the tallies last read are on screen while they are read again', /RAIDS WON12OF 19/.test(text(stuck)) && !/READING THE TALLIES/.test(text(stuck)), text(stuck));
}
w = await open('#lab/record');
check('the record is mine by default', calls(w, 'terminal_achievements')[0].args.player === '1-194' && /YOU 1-194ORBITAL HYDRO/.test(text(w)));
check('tallies', /RAIDS WON12OF 19/.test(text(w)) && /ORE TAKEN4,120LOST 212/.test(text(w)) && /ORE TAKEN4,120LOST 212DESTROYED41LOST 29/.test(text(w)) && /ORE MINED1\.2MREFINED 900/.test(text(w)), text(w));
check('a counter the record did not observe is a dash, a zero is a zero', /REPELLED4BUILT 112/.test(text(w)) && /COUNTER KILLSNOT RECORDED/.test(text(w)) && /DAMAGE BLOCKED0 OF 10/.test(text(w)) && /DOUBLE TAPNOT YET/.test(text(w)), text(w));
check('awards earned and in progress', /AWARDS · 11 OF 16/.test(text(w)) && /RAIDS WON12 OF 50TIER 2/.test(text(w)) && /BREACH KILLDONEEARNED/.test(text(w)), text(w));
check('head to head and rank', /CINDER WORKS9 WON · 4 LOST/.test(text(w)) && /DOCKSIDE1 WON · 3 LOST/.test(text(w)) && !/TIDEWRIGHT0/.test(text(w)) && /ALPHA#3/.test(text(w)) && /ORE—/.test(text(w)) && /POWER#2/.test(text(w)), text(w));
check('what could not be read is named', /COMBATRECORDED/.test(text(w)) && /ALPHANOT READ/.test(text(w)));
check('X-02: the record says whose it is and since when, and where the whole Armada\'s figure is', /YOU ALONE · SINCE THE FIRST BLOCK/.test(text(w)) && [...w.document.querySelectorAll('#workspace a')].some(a => a.textContent === 'WHOLE ARMADA · 24 H' && a.getAttribute('href') === '#armada/raids'), text(w));
check('T-01: Alpha in the record carries its mark', /REFINED 900α/.test(text(w)) && /ALPHA REFINED900α OF 1,000α/.test(text(w)) && [...w.document.querySelectorAll('#workspace .sx-alpha')].every(x => /Alpha$/.test(x.getAttribute('aria-label'))), text(w));
const find = w.document.querySelector('input[aria-label="Find a player"]');
find.value = 'tern'; find.dispatchEvent(new w.Event('input', { bubbles: true })); await settle(w, 420);
check('typing a name lists who was found', calls(w, 'mcp_player_search')[0].args.query === 'tern' && /TERN1-61/.test(text(w)) && w.location.hash === '#lab/record');
find.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); await settle(w, 80);
check('X-18: Enter picks the suggestion', w.location.hash === '#lab/record/1-61' && calls(w, 'mcp_player_search').length === 1, w.location.hash);
{
  const quick = await open('#lab/record');
  const f = quick.document.querySelector('input[aria-label="Find a player"]');
  f.value = 'tern'; f.dispatchEvent(new quick.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); await settle(quick, 80);
  check('X-18: Enter straight after typing looks and opens the first found', quick.location.hash === '#lab/record/1-61' && calls(quick, 'mcp_player_search')[0].args.query === 'tern', quick.location.hash);
  const nobody = await open('#lab/record');
  const g = nobody.document.querySelector('input[aria-label="Find a player"]');
  g.value = 'nobody'; g.dispatchEvent(new nobody.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); await settle(nobody, 80);
  check('X-18: Enter with nobody found says so and stays', nobody.location.hash === '#lab/record' && /NO PLAYER FOUND/.test(text(nobody)));
}
check('their record opens, without my head to head', w.location.hash === '#lab/record/1-61' && calls(w, 'terminal_achievements').pop().args.player === '1-61' && /TERN 1-61/.test(text(w)) && !/AGAINST/.test(text(w)) && /RAIDS WON0/.test(text(w)) && /ORE TAKEN—/.test(text(w)) && /COMBATNOT RECORDED/.test(text(w)), text(w));
await go(w, '#lab/record/hulls');
check('the hull tally keeps to combat hulls', /RECORDHULLSCOMBAT/.test(text(w)) && /BATTLESHIP611244/.test(text(w)) && /TANK229518/.test(text(w)) && !/ORE EXTRACTOR/.test(text(w)) && /1–4 OF 4/.test(text(w)), text(w));
check('best hull, worst trade and totals', /BEST HULLBATTLESHIPKILLS EACH2\.0LOST1 OF 6/.test(text(w)) && /WORST TRADETANKKILLS EACH0\.2LOST9 OF 22/.test(text(w)) && /BUILT112/.test(text(w)) && /KILLS30/.test(text(w)) && /SPACE25/.test(text(w)), text(w));
await click(w, 'ALL 6');
check('all hulls, with unrecorded readings as dashes', /ORE EXTRACTOR406——/.test(text(w)), text(w));
await click(w, 'LOST MOST');
check('lost most sorts by losses', /^.*HULLBUILTLOSTKILLSDAMAGE(TANK|ORE REFINERY)/.test(text(w)), text(w));
await go(w, '#lab/record/hulls/1-61');
check('a record with no hulls says so', /NO HULLS RECORDED/.test(text(w)));
w = await open('#lab/record', { terminal_achievements: refuse('Connection changed while reading this service record. Refresh the record.') });
check('a record refusal is shown', /CONNECTION CHANGED WHILE READING THIS SERVICE RECORD/.test(text(w)));
w = await open('#lab/record/2-223');
check('a record is only for a player', /2-223 IS NOT A PLAYER ID/.test(text(w)) && calls(w, 'terminal_achievements').length === 0);

/* ── Lookup and old doors ── */
w = await open('#lab/lookup/object/1-61');
check('lookup opens under Record and reads the exact id', w.document.querySelector('.sui-screen-nav-item.sui-mod-active').textContent === 'RECORD' && JSON.stringify(calls(w, 'mcp_object_records')[0].args.ids) === '["1-61"]');
check('a player object is read out with its grid in watts', /PLAYER 1-61/.test(text(w)) && /NAMETERN/.test(text(w)) && /GUILD ID0-1/.test(text(w)) && /CAPACITY8W/.test(text(w)) && /SERVICE RECORD/.test(text(w)), text(w));
await click(w, '2-223');
check('a linked id opens its own readout', w.location.hash === '#lab/lookup/object/2-223' && /PLANET 2-223/.test(text(w)) && /OWNER1-61/.test(text(w)) && /SPACE5-9/.test(text(w)) && /OPEN ON THE MAP/.test(text(w)), text(w));
await go(w, '#lab/lookup/object/1-610');
check('an id that does not exist is said, and 1-61 is not matched inside it', /NO SUCH OBJECT · 1-610/.test(text(w)) && !/TERN/.test(text(w)));
await go(w, '#lab/lookup/find/tern');
check('find lists players', /TERN1-610-12-223/.test(text(w)));
await go(w, '#lab/lookup/find/nobody');
check('find with no match says so', /NO PLAYER FOUND/.test(text(w)));
const f2 = w.document.querySelector('input[aria-label="Find"]'); f2.value = '2-223'; await click(w, 'FIND');
check('an id typed into find goes straight to the object', w.location.hash === '#lab/lookup/object/2-223');
w.Dossier = {}; let opened = '';
w.Shell.dossier = id => { opened = id; };
await go(w, '#lab/lookup/object/1-61');
check('a richer dossier is handed the object when one is loaded', opened === '1-61');
await go(w, '#lab/sound');
check('the old sound route lands in settings', w.location.hash === '#settings/sound');
await go(w, '#lab/trace');
check('the old trace route lands in settings', w.location.hash === '#settings/sound');
done();
