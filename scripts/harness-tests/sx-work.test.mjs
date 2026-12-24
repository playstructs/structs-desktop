// Work: the proof queue, the Cluster, the hash engine.
import { boot, text, calls, go, settle, check, done } from './_sx.mjs';
import { readFileSync } from 'node:fs';

const ROOM = '!guild:structs.test', ROOM2 = '!tern:structs.test';
// The rooms a Work door leads to are other builders'; here they only need to exist.
async function open(hash, fix = {}) {
  const w = await boot({ hash, rooms: ['work'], fixtures: ['work'], fix });
  for (const id of ['armada', 'comms', 'lab']) w.Shell.register(id, { subs: [], render() {} });
  return w;
}
const refuse = words => () => { throw new Error(words); };
const tab = w => (w.document.querySelector('.sui-screen-nav-item[aria-current="page"]') || {}).textContent;
const byText = (root, t, sel = 'a') => [...root.querySelectorAll(sel)].find(a => a.textContent.trim() === t);
const ws = w => w.document.getElementById('workspace');
const float = w => w.document.querySelector('.sx-float');
async function press(w, t, root) { const a = byText(root || ws(w), t); if (!a) throw new Error('no control ' + t); a.click(); await settle(w, 60); }
const sign = (w, verb) => press(w, verb, float(w));
const fixture = async (w, command, args = {}) => { const f = w.__FIX__[command]; return typeof f === 'function' ? f(args) : JSON.parse(JSON.stringify(f)); };

/* ── L-10: an empty queue is not an empty page ──────────────────────────── */
{
  const base = (await open('#cluster/engine')).__FIX__, work = await fixture({ __FIX__: base }, 'mcp_work');
  const w = await open('#cluster/queue', { mcp_work: Object.assign({}, work, { tasks: [], counts: { running: 0, waiting: 0, completed: 0 } }) });
  const t = text(w);
  check('L-10: with nothing queued, the page says what the engine did in the last day', /NO PROOFS QUEUED/.test(t) && /ENGINE · 24 HOURS/.test(t) && /SOLVED AN HOUR\s*2/.test(t) && /MEDIAN SOLVE\s*1 MIN/.test(t) && /AT\s*7 ZEROS/.test(t) && /RATE\s*2\.4 MH\/S/.test(t) && /GPU\s*38\s*CPU\s*3/.test(t), t);
  check('L-10: …by engine, with the way to the engine', byText(ws(w), 'ENGINE').getAttribute('href') === '#cluster/engine');
  const last = [...ws(w).querySelectorAll('.sx-sec')].find(x => x.firstChild.textContent === 'LAST DONE');
  check('L-10: …and the last things done, each when, what, which object and who', !!last && last.querySelectorAll('.sx-when').length === 6 && /RECEIVED\s*NEW CALDER\s*FROM\s*TERN/.test(last.textContent) && /LAST PASS\s*\d+ (S|MIN) AGO/.test(last.textContent), last && last.textContent);
  check('L-10: no stray count is drawn beside the filters when the list is empty', !/ALL\s*0\s*NO PROOFS/.test(t) && ![...ws(w).querySelector('.sx-chips').children].some(x => x.textContent === '0'));
  const quiet = await open('#cluster/queue', { mcp_work: Object.assign({}, work, { tasks: [], counts: { running: 0, waiting: 0, completed: 0 }, pow_stats: [] }), crew_links: Object.assign(await fixture({ __FIX__: base }, 'crew_links'), { feed: [], last_pass: null }) });
  check('L-10: an engine that solved nothing and a session with nothing done say so in a few words', /ENGINE · 24 HOURS\s*NO SOLVES RECORDED/.test(text(quiet)) && /LAST DONE\s*NOTHING THIS SESSION/.test(text(quiet)), text(quiet));
  const busy = await open('#cluster/queue');
  check('L-10: with proofs queued the page is the queue, as before', !/ENGINE · 24 HOURS/.test(text(busy)) && !/LAST DONE/.test(text(busy)));
  const odd = await open('#cluster/queue/finished', { crew_links: Object.assign(await fixture({ __FIX__: base }, 'crew_links'), { feed: [{ kind: 'note', text: 'a pheral left the cluster', at_ms: Date.now() - 5000 }] }) });
  check('T-04: the code\'s word for a Cluster member never reaches the record', /a Cluster member left the Cluster/i.test(text(odd)) && !/PHERAL/i.test(text(odd)) && !!odd.document.querySelector('#workspace .sx-read'), text(odd));
}

/* ── Routes ─────────────────────────────────────────────────────────────── */
{
  const w = await open('#cluster');
  check('#cluster alone opens the first tab, the queue', tab(w) === 'QUEUE' && /RUNNING\s*3\s*PROOFS/.test(text(w)), tab(w) + ' ' + text(w).slice(0, 80));
  check('the first tab is the one the tabs list first', w.document.querySelector('.sui-screen-nav-item').textContent === tab(w));
  w.document.querySelector('.sx-rail-item[data-room="cluster"]').click(); await settle(w, 80);
  check('the rail opens Work on its first tab', tab(w) === 'QUEUE', w.location.hash);
  await go(w, '#work');
  check('the new name alone opens the first tab too', tab(w) === 'QUEUE', w.location.hash);
  await go(w, '#cluster/cluster');
  check('#cluster/cluster is the Cluster', tab(w) === 'CLUSTER' && /IN SYNC\s*WITH ORBITAL HYDRO/.test(text(w)), text(w).slice(0, 80));
  check('the rail calls the room WORK', w.document.querySelector('.sx-rail-item[aria-current="page"]').textContent === 'WORK');
  check('the three tabs are in the design order', [...w.document.querySelectorAll('.sui-screen-nav-item')].map(a => a.textContent).join(' ') === 'QUEUE CLUSTER ENGINE');
  await go(w, '#work/queue');
  check('the new name routes to the queue', tab(w) === 'QUEUE' && /RUNNING\s*3/.test(text(w)));
  await go(w, '#cluster/grants');
  check('an opened Cluster screen named without its tab still opens', tab(w) === 'CLUSTER' && /WHO SENDS FOR WHOM/.test(text(w)));
  for (const [h, want] of [['#cluster/links', /CONTRIBUTIONS/], ['#cluster/bounty', /BOUNTY/], ['#cluster/share', /YOUR SHARE/]]) { await go(w, h); check(h + ' is a Cluster screen', tab(w) === 'CLUSTER' && want.test(text(w)), tab(w)); }
  await go(w, '#cluster/nowhere');
  check('a part that names no screen opens the first tab', tab(w) === 'QUEUE', tab(w));
}

/* ── Queue ──────────────────────────────────────────────────────────────── */
{
  const w = await open('#cluster/queue');
  const t = text(w);
  check('the queue counts come from the backend', /RUNNING\s*3\s*PROOFS/.test(t) && /WAITING\s*2/.test(t) && /SOLVED HERE\s*41\s*24 HOURS · THIS DEVICE/.test(t) && /SOLVED FOR OTHERS\s*92\s*THIS SESSION/.test(t), t.slice(0, 160));
  check('D14: every count on the queue says its reach: none is a bare SOLVED or a bare FOR OTHERS', [...ws(w).querySelectorAll('.sx-stat, .stat')].length >= 0 && !/WAITING\s*2\s*SOLVED\s*41/.test(t) && !/(^|[^D] )FOR OTHERS\s*92/.test(t), t.slice(0, 160));
  const rows = [...ws(w).querySelectorAll('tbody tr')];
  check('active proofs are listed with stage, zeros and time left', rows.length === 5 && /RAID · 2-8812.*HASHING.*9.*3 H$/.test(rows[1].textContent) && /12 MIN$/.test(rows[0].textContent) && /REFINE · OYMOP MAJOR.*WAITING/.test(rows[3].textContent) && rows[3].cells[0].firstChild.title === '5-32', rows.map(r => r.textContent).join(' | '));
  check('a proof for a Cluster player names them, the rest are OWN', /MINE · NEGA HALVOR\s*TERN/.test(rows[2].textContent) && /MINE · OYMOP MAJOR\s*OWN/.test(rows[0].textContent));
  check('only the shared proof carries the message icon', !!rows[2].querySelector('a.door') && !rows[0].querySelector('a.door'));
  rows[2].querySelector('a.door').click(); await settle(w);
  check('the message icon opens Messages', w.location.hash === '#comms');
  await go(w, '#cluster/queue');
  await press(w, 'ALL');
  check('ALL shows solved proofs too', ws(w).querySelectorAll('tbody tr').length === 6 && /MINE · VOSSA PRIME.*SOLVED.*DONE/.test(text(w)));
  await press(w, 'ACTIVE');
  ws(w).querySelectorAll('tbody tr')[1].click(); await settle(w, 80);
  check('a row opens its proof page', w.location.hash === '#cluster/queue/proof/2-8812' && /QUEUE▸RAID · 2-8812/.test(text(w)) && /RAID · 2-8812\s*HASHING/.test(text(w)), w.location.hash + ' ' + text(w).slice(0, 120));

  await go(w, '#cluster/queue');
  await press(w, 'PAUSE HASHING');
  check('pausing asks first and sends nothing', /PAUSE HASHING/.test(float(w).textContent) && calls(w, 'mcp_config_set').length === 0);
  await sign(w, 'PAUSE');
  const set = calls(w, 'mcp_config_set');
  check('pausing saves hashing off through the ticket', set.length === 1 && set[0].args.domain === 'hash' && set[0].args.payload.enabled === false && Object.keys(set[0].args.payload).length === 1, JSON.stringify(set));
}
{
  const w = await open('#cluster/queue', { mcp_work: { tasks: [], counts: { running: 0, waiting: 0, completed: 0 }, pow_stats: { error: 'telemetry locked' }, hash_config: { enabled: false } },
    mcp_config_bundle: { hash: { enabled: false, engine_pref: 'auto', effective_engine: 'gpu', gpu_available: true, difficulty_start: 8, max_concurrent: 4, auto_tune: true } } });
  const t = text(w);
  check('an empty queue says so', /NO PROOFS QUEUED/.test(t));
  check('L-10: a solve record that could not be read is said in the backend words, not left blank', /ENGINE · 24 HOURS\s*TELEMETRY LOCKED/.test(t), t);
  check('an unread solve count is a dash, not zero', /SOLVED HERE\s*—/.test(t));
  check('paused hashing is shown with a way back', /HASHING PAUSED/.test(t) && !!byText(ws(w), 'RESUME') && !byText(ws(w), 'PAUSE HASHING'));
  await press(w, 'RESUME');
  check('resume saves hashing on', calls(w, 'mcp_config_set').length === 1 && calls(w, 'mcp_config_set')[0].args.payload.enabled === true);
}
{
  const w = await open('#cluster/queue', { mcp_work: refuse('telemetry is locked'), crew_links: refuse('no account') });
  check('a failed queue read shows the backend words and a retry', /TELEMETRY IS LOCKED/.test(text(w)) && !!byText(ws(w), 'TRY AGAIN'), text(w));
}
{
  const w = await open('#cluster/queue', { crew_links: refuse('no account') });
  check('the queue still draws when the Cluster cannot be read', /MINE · NEGA HALVOR\s*OWN/.test(text(w)) && /FOR OTHERS\s*—/.test(text(w)), text(w).slice(0, 200));
}

/* ── One proof ──────────────────────────────────────────────────────────── */
{
  const w = await open('#cluster/queue/task/2-8812');
  const t = text(w);
  check('both difficulty units are shown under their own names', /NOW\s*9 ZEROS/.test(t) && /RANGE\s*28,000 BLOCKS/.test(t) && /NEEDS\s*9\s*LEADING ZEROS/.test(t), t);
  check('a raid says where its range comes from', /RANGE FROM\s*THE LIVE SHIELD/.test(t) && /STARTED AGAIN\s*2/.test(t));
  check('tried and rate are the backend readings', /TRIED\s*41\.0M\s*HASHES/.test(t) && /RATE\s*0\.8\s*MH\/S/.test(t));
  await press(w, 'CANCEL');
  check('cancel asks first', /CANCEL PROOF/.test(float(w).textContent) && calls(w, 'stop_hash_task').length === 0);
  await sign(w, 'CANCEL PROOF');
  const c = calls(w, 'stop_hash_task');
  check('cancel stops that run of that proof', c.length === 1 && c[0].args.pid === '2-8812' && c[0].args.expectedRun === 'run-2-8812', JSON.stringify(c));
  await press(w, 'DONE', float(w));
  check('after cancelling, the queue is shown again', w.location.hash === '#cluster/queue');
}
{
  const w = await open('#cluster/queue/task/5-31', { stop_hash_task: refuse('This proof finished or restarted. Refresh the queue.') });
  await press(w, 'CANCEL'); await sign(w, 'CANCEL PROOF');
  check('a refused cancel stays on the ticket in the backend words', /THIS PROOF FINISHED OR RESTARTED/.test(float(w).textContent) && w.location.hash === '#cluster/queue/task/5-31');
}
{
  const w = await open('#cluster/queue/task/5-3');
  check('an id is never matched by its prefix', /NO LONGER QUEUED/.test(text(w)) && !/HASHING/.test(text(w)), text(w));
  await go(w, '#cluster/queue/task/5-29');
  check('a solved proof offers no cancel', /SOLVED AT\s*7 ZEROS/.test(text(w)) && !byText(ws(w), 'CANCEL'));
  await go(w, '#cluster/queue/task/5-44');
  check('a shared proof names who it is for and carries the message icon', /FOR\s*TERN/.test(text(w)) && !!ws(w).querySelector('a.door'));
}

/* ── Finished ───────────────────────────────────────────────────────────── */
{
  const w = await open('#cluster/queue/finished');
  const t = text(w);
  check('finished shows held proofs and the solve record', /MINE · VOSSA PRIME\s*MARROW\s*7 ZEROS/.test(t) && /GPU\s*38\s*1 MIN\s*7 MIN\s*7\s*2\.4 MH\/S/.test(t), t);
  check('a percentile the backend withheld is a dash', /CPU\s*3\s*640 MS\s*—/.test(t));
  check('the Cluster counts are the backend readings', /SENT FOR YOU\s*31\s*THIS SESSION/.test(t) && /SOLVED HERE\s*41\s*24 HOURS/.test(t) && /REFUSED\s*2/.test(t) && w.document.querySelectorAll('#workspace .sx-grid > .bx.sx-stat').length === 4, t);
  const rec = [...ws(w).querySelectorAll('.sx-sec')].find(s => /CLUSTER · LATELY/.test(s.firstChild.textContent)), lines = [...rec.lastChild.children].map(r => r.textContent.replace(/\s+/g, ' '));
  check('the record is rows of when, what, which object and who', lines.length === 6 && /^\d+ S ?RECEIVED ?NEW CALDER ?FROM ?TERN$/.test(lines[0]) && /SOLVED ?NEGA HALVOR ?FOR ?TERN$/.test(lines[1]) && /SENT ?OYMOP MAJOR ?TO ?CLUSTER$/.test(lines[2]) && /USED ?PROXIMA THRUN ?BY ?TERN$/.test(lines[4]) && /OWED ?OYMOP MAJOR ?TO ?ILEX ?2g$/.test(lines[5]), lines.join(' | '));
  check('a refusal keeps the chain reason', /REFUSED ?OYMOP MAJOR ?FROM ?ILEX ?STRUCT IS OFFLINE$/.test(lines[3]) && !!rec.querySelector('.sui-badge.sui-mod-destructive'), lines[3]);
  check('no record row shows the backend sentence or a transaction hash', !/spent|contribution|8A909CFD|pheral/i.test(rec.textContent), rec.textContent);
  rec.querySelectorAll('a')[0].click(); await settle(w);
  check('a record object opens its dossier', /5-914580/.test(w.location.hash), w.location.hash);
}

/* ── The Cluster ────────────────────────────────────────────────────────── */
{
  const w = await open('#cluster/cluster');
  const t = text(w);
  check('everyone this machine works with is listed', /TERN\s*1 NOW\s*57\s*88\s*HASHING/.test(t) && /MARROW\s*—\s*35/.test(t) && /ILEX\s*—\s*—\s*212/.test(t), t);
  check('session readings and Orders come from the backend', /SOLVED FOR OTHERS\s*92/.test(t) && /SENT FOR YOU\s*31/.test(t) && /HASHING\s*\d/.test(t) && /LAST PASS\s*\d+ (S|MIN)/.test(t) && /REFUSED\s*2/.test(t) && /WORK ORDER\s*RUNNING/.test(t) && /SIGN ORDER\s*HOLDING/.test(t));
  check('what is owed is summed from unsettled credits', /OWED\s*2g/.test(t));
  {
    /* REVIEW_2 D14 + A4. */
    const sess = [...ws(w).querySelectorAll('.sx-sec')].find(x => x.firstChild.textContent === 'THIS SESSION');
    check('D14: the Cluster\'s two counts say which way the work went, under the session they are counted over', /^THIS SESSION\s*SOLVED FOR OTHERS\s*92\s*SENT FOR YOU\s*31/.test(sess.textContent.replace(/\s+/g, ' ')), sess.textContent.slice(0, 120));
    const liveRegion = w.document.getElementById('sx-live');
    check('A4: once the Cluster is drawn the live region no longer says READING', !!liveRegion && !/READING/i.test(liveRegion.textContent) && /THE CLUSTER READ/i.test(liveRegion.textContent) && !ws(w).querySelector('.sx-loading'), liveRegion && liveRegion.textContent);
    await settle(w, 10200);
    check('A4: a quiet re-read ten seconds on says nothing again', /THE CLUSTER READ/i.test(liveRegion.textContent) && !/READING/i.test(liveRegion.textContent) && calls(w, 'crew_links').length >= 2, liveRegion.textContent + ' ' + calls(w, 'crew_links').length);
    const slow = await open('#cluster/cluster', { crew_links: a => new Promise(ok => setTimeout(() => ok(typeof w.__FIX__.crew_links === 'function' ? w.__FIX__.crew_links(a) : JSON.parse(JSON.stringify(w.__FIX__.crew_links))), 300)) });
    const region = slow.document.getElementById('sx-live');
    check('A4: while it is being read the region says so…', /READING THE CLUSTER/i.test(region.textContent), region.textContent);
    await settle(slow, 500);
    check('A4: …and when it lands the region says it is read', /THE CLUSTER READ/i.test(region.textContent) && !/READING/i.test(region.textContent), region.textContent);
  }
  {
    const box = [...ws(w).querySelectorAll('.sx-sec')].find(s => s.firstChild.textContent === 'THIS SESSION'), readings = box.querySelectorAll('.sx-kvs > .wk-over'), rows = [...box.lastChild.children].slice(1);
    check('the session box is five readings, not a grid of counters', readings.length === 5 && !/MH\/S|READY|STARTED|FREE/.test(box.textContent), box.textContent);
    check('the session shows the last three records as rows', rows.length === 3 && /RECEIVED ?NEW CALDER ?FROM ?TERN/.test(rows[0].textContent) && !/spent|contribution/i.test(box.textContent), rows.map(r => r.textContent).join(' | '));
    const foot = [...ws(w).querySelectorAll('.ln')].find(r => byText(r, 'WORK ALONE'));
    check('the actions are the last row of the room and held to its bottom edge', foot.classList.contains('sx-end') && foot.parentElement.classList.contains('sx-fill-col') && !foot.nextElementSibling && !!byText(foot, 'BOUNTY'));
    check('bounty is one line of three readings', ws(w).querySelectorAll('.sx-sec')[3].firstChild.textContent === 'BOUNTY' && ws(w).querySelectorAll('.sx-sec')[3].querySelectorAll('.sx-kvs > .wk-over').length === 3);
    /* Round 3 (P4, W2): a checkbox and a disabled button were both named CONTRIBUTE. One act applies at a time, and it is the only control of that name. */
    const named = [...ws(w).querySelectorAll('a, label, input')].filter(n => (n.textContent || n.getAttribute('aria-label') || '').trim() === 'CONTRIBUTE');
    check('while contributing the act is WORK ALONE, and nothing shut is named CONTRIBUTE', !!byText(foot, 'WORK ALONE') && !byText(foot, 'WORK ALONE').hasAttribute('aria-disabled') && named.length === 0 && /CONTRIBUTINGYES/.test(text(w)), named.length + ' ' + text(w).slice(0, 200));
    /* W2: "IN SYNC WITH ORBITAL HYDRO" stood over "CLUSTER · 0 — NOBODY IN SYNC YET". The table is who work went between. */
    check('the table of players is the work shared, not who is in sync', /WORK SHARED · 3/.test(text(w)) && !/NOBODY IN SYNC/.test(text(w)) && !/CLUSTER · \d/.test(text(w)));
    /* W2: "BOUNTY OFFERED 1" against "NO BOUNTIES OFFERED": two counts, each said for whose it is. */
    const money = ws(w).querySelectorAll('.sx-sec')[3].textContent;
    check('bounty counts say whose they are', /YOU OFFER1OTHERS OFFER1OWED/.test(money) && !/OFFERED|IN CLUSTER/.test(money), money);
    /* W2 at 1280: "SOLVED FO…", "SENT FOR …", "LAST P…". A label stands over its value and is never cut. */
    const css = readFileSync(new URL('../../frontend/console/kit.css', import.meta.url), 'utf8');
    check('a reading\'s label is whole: it stands over its value (W2)', [...readings].every(r => r.firstChild.classList.contains('sui-text-label') && !r.querySelector('.el')) && [...readings].map(r => r.firstChild.textContent).join('|') === 'SOLVED FOR OTHERS|SENT FOR YOU|HASHING|LAST PASS|REFUSED'
      && /\.wk-over > \.sui-text-label, \.wk-over > span, \.wk-over > \.ln \{ white-space: normal; overflow-wrap: break-word;/.test(css));
  }
  byText(ws(w), 'TERN').click(); await settle(w);
  check('a player name opens their dossier', /\/@1-61$/.test(w.location.hash), w.location.hash);

  await go(w, '#cluster/cluster');
  const save = byText(ws(w), 'SAVE');
  check('save is off until something changes', save.hasAttribute('aria-disabled'));
  ws(w).querySelector('button[aria-label="More"]').click(); await settle(w);
  check('a change arms save', !save.hasAttribute('aria-disabled'));
  save.click(); await settle(w, 80);
  const s = calls(w, 'crew_work_set');
  check('the work limit is saved with the rest of the share untouched', s.length === 1 && s[0].args.config.max_slots === 5 && s[0].args.config.cap_pct === 50 && s[0].args.config.enabled === true, JSON.stringify(s));
  check('nothing is sent to signing when only the limit changed', calls(w, 'crew_submit_set').length === 0);

  await press(w, 'WORK ALONE');
  check('working alone asks first', /WORK ALONE/.test(float(w).textContent) && calls(w, 'crew_work_set').length === 1);
  await sign(w, 'WORK ALONE');
  check('working alone turns contributing off', calls(w, 'crew_work_set').length === 2 && calls(w, 'crew_work_set')[1].args.config.enabled === false);
}
{
  const w = await open('#cluster/cluster/share', { crew_work_set: refuse('window is not trusted') });
  ws(w).querySelector('input[type="checkbox"]').click(); await settle(w);
  await press(w, 'SAVE');
  check('a refused save is shown in the backend words', /WINDOW IS NOT TRUSTED/.test(text(w)), text(w).slice(0, 300));
}
{
  const links = await (async () => { const w = await open('#cluster/queue'); return fixture(w, 'crew_links'); })();
  const stalled = JSON.parse(JSON.stringify(links)); stalled.bus.node_stalled = true; stalled.bus.node_lag = 14;
  let w = await open('#cluster/cluster', { crew_links: stalled });
  check('a stalled node reads as behind the Cluster', /BEHIND THE CLUSTER · NODE 14 BLOCKS BEHIND/.test(text(w)) && /BEHIND\s*WITH ORBITAL HYDRO/.test(text(w)) && !!byText(ws(w), 'WORK ALONE') && !byText(ws(w), 'REJOIN'), text(w).slice(0, 160));
  const blocked = JSON.parse(JSON.stringify(links)); blocked.cluster.work = { state: 'blocked', blocked_by: 'power', blocked_detail: 'not enough power to hash' };
  w = await open('#cluster/cluster', { crew_links: blocked });
  check('a blocked work Order reads as behind, with its reason', /BEHIND THE CLUSTER · NOT ENOUGH POWER TO HASH/.test(text(w)) && /WORK ORDER\s*BLOCKED BY POWER/.test(text(w)));
  const alone = JSON.parse(JSON.stringify(links)); alone.helping = false; alone.cluster.proofs = []; alone.cluster.pherals_for_you = [];
  w = await open('#cluster/cluster', { crew_links: alone, crew_work_config: { config: { enabled: false, interval_secs: 120, difficulty_threshold: 8, max_slots: 4, dry_run: false, bus: '', prefer_paying: true, cap_pct: 50 }, tally: { helped: [] } } });
  check('not contributing reads as alone, with nobody listed', /ALONE\s*NOT CONTRIBUTING TO ORBITAL HYDRO/.test(text(w)) && /WORK SHARED · 0\s*NO WORK SHARED YET/.test(text(w)) && /CONTRIBUTINGNO/.test(text(w)) && !byText(ws(w), 'WORK ALONE')
    && [...ws(w).querySelectorAll('a, label')].filter(n => n.textContent.trim() === 'CONTRIBUTE').length === 1, text(w).slice(0, 300));
  await press(w, 'CONTRIBUTE'); await sign(w, 'CONTRIBUTE');
  check('contribute turns contributing on through the ticket', calls(w, 'crew_work_set').length === 1 && calls(w, 'crew_work_set')[0].args.config.enabled === true);

  const odd = JSON.parse(JSON.stringify(links));
  odd.feed = [{ kind: 'posted', text: 'event 44: 8A909CFDA55E595227A55D1EA1D904B7', at_ms: Date.now() - 5000 }, { kind: 'accepted', text: "spent a pheral's contribution for 5-9: AAAAAAAAAAAAAAAAAAAAAAAA", at_ms: Date.now() - 9000 }, { kind: 'accepted', text: "spent 1-195's contribution for 5-1950: BBBBBBBBBBBBBBBBBBBBBBBB", at_ms: Date.now() - 9000 }];
  odd.cluster.pherals_for_you = Array.from({ length: 9 }, (_, i) => ({ player: '1-' + (500 + i), name: 'P' + i, sent: i, spent: 0, last_ms: Date.now() - 1000, hashing: false }));
  w = await open('#cluster/cluster', { crew_links: odd });
  {
    const box = [...ws(w).querySelectorAll('.sx-sec')].find(s => s.firstChild.textContent === 'THIS SESSION'), rows = [...box.lastChild.children].slice(1).map(r => r.textContent);
    check('a sentence the room does not know is shown as it came, without its hash', /POSTED ?EVENT 44$/i.test(rows[0]), rows[0]);
    check('a proof from nobody named has a dash for who', /RECEIVED ?5-9 ?FROM ?—$/.test(rows[1]) && !/pheral/i.test(rows[1]), rows[1]);
    check('a player without a known name is shown by id, whole', /RECEIVED ?5-1950 ?FROM ?1-195$/.test(rows[2]), rows[2]);
    const crew = [...ws(w).querySelectorAll('.sx-sec')].find(s => /^WORK SHARED · /.test(s.firstChild.textContent));
    check('a long Cluster list shows five and offers the rest', crew.querySelectorAll('tbody tr').length === 5 && !!byText(crew, 'ALL ' + crew.firstChild.textContent.split('· ')[1]), crew.firstChild.textContent);
  }

  const hostile = JSON.parse(JSON.stringify(links)); hostile.cluster.pherals_for_you[0].name = '<img src=x onerror=1>'; hostile.cluster.proofs[0].for.name = '<img src=x onerror=1>';
  w = await open('#cluster/cluster', { crew_links: hostile });
  check('a name written by a stranger never becomes markup', !ws(w).querySelector('img') && /<IMG SRC=X/.test(text(w)));

  w = await open('#cluster/cluster', { crew_links: refuse('game state unavailable') });
  check('a failed Cluster read shows the backend words and a retry', /GAME STATE UNAVAILABLE/.test(text(w)) && !!byText(ws(w), 'TRY AGAIN'));
  w = await open('#cluster/cluster', { crew_work_config: refuse('config locked'), crew_ledger: refuse('ledger unavailable') });
  check('the Cluster still draws when its settings cannot be read', /CONFIG LOCKED/.test(text(w)) && /TERN/.test(text(w)) && /OWED\s*—/.test(text(w)) && !byText(ws(w), 'WORK ALONE'), text(w).slice(0, 200));
}
{
  const w = await open('#cluster/cluster/share');
  check('the full share shows every limit', /SHARE OF SLOTS · %/.test(text(w)) && /HARDEST · ZEROS/.test(text(w)) && /SIGNS · HOUR/.test(text(w)) && /YOUR OWN FROM\s*9 ZEROS/.test(text(w)));
  const boxes = ws(w).querySelectorAll('input[type="checkbox"]');
  boxes[1].click(); await settle(w);
  await press(w, 'SAVE');
  const s = calls(w, 'crew_submit_set');
  check('signing for the Cluster is saved on its own', s.length === 1 && s[0].args.config.enabled === false && s[0].args.config.max_per_hour === 120 && calls(w, 'crew_work_set').length === 0, JSON.stringify(s));
}

/* ── Who sends for whom ─────────────────────────────────────────────────── */
{
  const w = await open('#cluster/cluster/grants'); await settle(w, 120);
  const t = text(w);
  /* #59: each right is a checkbox (the grant ticket's own control), never an ON/OFF badge. */
  const rights = who => [...ws(w).querySelectorAll('.sx-tick input')].filter(i => i.getAttribute('aria-label').includes(' · ' + who)).map(i => (i.checked ? 'Y' : 'N') + (i.disabled ? '-' : '')).join('');
  check('#59 grants: the four rights are checkboxes read from the chain; by rank they are read only', rights('TERN') === 'YYYY' && rights('ILEX') === 'NYYN' && rights('GUILD 0-1') === 'Y-Y-Y-Y-' && !ws(w).querySelector('table .sui-badge'), rights('TERN') + ' ' + rights('ILEX') + ' ' + rights('GUILD 0-1'));
  check('D grants: each helper by name with the four hash rights read from the chain, by NAME or by RANK, and the guild rule; GUILDS by name', /TERN\s*NAME\s*CAN HASH\s*80\/88\s*REVOKE/.test(t) && /ILEX\s*NAME\s*CAN'T HASH\s*190\/212\s*REVOKE/.test(t) && /ORBITAL HYDRO\s*RANK 3 AND UP.*CLOSE/.test(t) && /BY RANK ORBITAL HYDRO/.test(t) && [...w.document.querySelectorAll('#workspace [data-guild-said="0-1"]')].every(n => n.title === 'Orbital Hydro · 0-1') && w.document.querySelectorAll('#workspace [data-guild-said="0-1"]').length >= 2, t);
  check('D grants: the rights are read through the rights preview (nothing signed) and their devices', calls(w, 'mcp_chain_act_preview').some(c => c.args.act === 'object_set_rights' && c.args.args.object === '1-194' && c.args.args.player === '1-322' && c.args.args.permissions === '0') && calls(w, 'mcp_devices').some(c => c.args.player === '1-322') && calls(w, 'mcp_chain_act_sign').length === 0);
  check('who you may send for is read from the chain answer, with whether this device can hash', /YOU MAY SEND FOR.*TERN\s*GRANTED/.test(t) && /THIS HOUR 12 OF 120 SIGNED/.test(t) && /THIS DEVICE\s*CAN HASH/.test(t));
  /* One right on or off: its own ticket, the exact set of rights on your player with that one changed. */
  const box = ws(w).querySelector('.sx-tick input[aria-label^="RAID · ILEX"]'); box.checked = true; box.dispatchEvent(new w.Event('change')); await settle(w, 80);
  check('#59 …the box keeps the chain state while its ticket is open', box.checked === false);
  check('D grants: an OFF right pressed grants that one kind of work, keeping the rest', /GRANT/.test(float(w).textContent) && /GIVES\s*RAID/.test(float(w).textContent) && /KEEPS\s*MINE · REFINE/.test(float(w).textContent) && JSON.stringify(calls(w, 'mcp_chain_act_preview').at(-1).args) === JSON.stringify({ act: 'object_set_rights', args: { object: '1-194', player: '1-322', permissions: String(2097152 + 4194304 + 8388608) } }), float(w) && float(w).textContent);
  await sign(w, 'GRANT');
  check('…signed as reviewed', calls(w, 'mcp_chain_act_sign').at(-1).args.act === 'object_set_rights' && calls(w, 'mcp_chain_act_sign').at(-1).args.reviewed === 'f'.repeat(64));
  await press(w, 'DONE', float(w)); await settle(w, 120);
  { const b = ws(w).querySelector('.sx-tick input[aria-label^="BUILD · TERN"]'); b.checked = false; b.dispatchEvent(new w.Event('change')); await settle(w, 80); }
  check('D grants: an ON right pressed takes that one kind back', /TAKE A GRANT/.test(float(w).textContent) && /TAKES\s*BUILD/.test(float(w).textContent) && calls(w, 'mcp_chain_act_preview').at(-1).args.args.permissions === String(2097152 + 4194304 + 8388608));
  await press(w, 'CANCEL', float(w));
  await press(w, 'REVOKE');
  check('revoke asks first, naming all four', /REVOKE/.test(float(w).textContent) && /BUILD · MINE · REFINE · RAID/.test(float(w).textContent) && calls(w, 'crew_revoke').length === 0);
  await sign(w, 'REVOKE');
  check('revoke names the player', calls(w, 'crew_revoke').length === 1 && calls(w, 'crew_revoke')[0].args.helperPlayerId === '1-61');
  await press(w, 'DONE', float(w)); await settle(w, 80);

  const find = v => { const f = ws(w).querySelector('input[aria-label="Find a player"]'); f.value = v; f.dispatchEvent(new w.Event('input')); };
  find('1-194'); await settle(w, 30); await press(w, 'GRANT');
  check('granting to yourself is stopped before a ticket', !float(w) && /ENTER ANOTHER PLAYER/.test(text(w)));
  find('tern'); await settle(w, 60); await press(w, 'GRANT');
  check('a name found but not picked grants nothing', !float(w) && calls(w, 'crew_grant').length === 0 && /PICK A PLAYER FROM THE LIST/.test(text(w)));
  find(' 1-907 '); await settle(w, 30); await press(w, 'GRANT'); 
  check('D grants: all four chosen is the Cluster grant, by name', /LET\s*MARROW 1-907 SEND YOUR PROOFS/.test(float(w).textContent) && /GIVES\s*BUILD · MINE · REFINE · RAID/.test(float(w).textContent), float(w) && float(w).textContent);
  await sign(w, 'GRANT');
  check('grant names the player', calls(w, 'crew_grant').length === 1 && calls(w, 'crew_grant')[0].args.helperPlayerId === '1-907');
  await press(w, 'DONE', float(w)); await settle(w, 80);
  find('1-907'); await settle(w, 30);
  const boxFor = l => { const lab = [...ws(w).querySelectorAll('label')].find(n => n.textContent === l); return ws(w).querySelector('#' + lab.htmlFor); };
  boxFor('BUILD').click(); boxFor('RAID').click(); await press(w, 'GRANT'); await settle(w, 60);
  check('D grants: fewer kinds are that set of hash rights on your player, the rest kept', JSON.stringify(calls(w, 'mcp_chain_act_preview').at(-1).args) === JSON.stringify({ act: 'object_set_rights', args: { object: '1-194', player: '1-907', permissions: String(2097152 + 4194304) } }) && /GIVES\s*MINE · REFINE/.test(float(w).textContent), float(w) && float(w).textContent);
  await press(w, 'CANCEL', float(w));

  await press(w, 'CLOSE'); await sign(w, 'CLOSE');
  const c = calls(w, 'crew_close_guild');
  check('closing guild access names the guild and its contribution', c.length === 1 && c[0].args.guildId === '0-1' && c[0].args.roomId === ROOM, JSON.stringify(c));
  await press(w, 'DONE', float(w));
  byText(ws(w), 'OPEN', 'a.sui-screen-btn').click(); await settle(w); await sign(w, 'OPEN');
  const o = calls(w, 'crew_open_guild');
  check('opening to the guild sends every rank unless one is chosen', o.length === 1 && o[0].args.guildId === '0-1' && o[0].args.rank === null, JSON.stringify(o));
}
{
  const w = await open('#cluster/cluster/grants', { crew_revoke: refuse('insufficient charge to sign') });
  await press(w, 'REVOKE'); await sign(w, 'REVOKE');
  check('a refused revoke stays on the ticket', /INSUFFICIENT CHARGE TO SIGN/.test(float(w).textContent));
  const e = await open('#cluster/cluster/grants', { crew_list: { crews: [], player_id: '1-194', guild_id: '', perm_hash_all: 240 }, crew_links: { player_id: '1-194', guild_id: '', links: [], bus: {} } });
  check('no grants is an empty state, and no guild means no guild control', (text(e).match(/NOBODY YET/g) || []).length === 2 && !/BY RANK/.test(text(e)));
}

/* ── Contributions ──────────────────────────────────────────────────────── */
{
  const w = await open('#cluster/cluster/links');
  check('contributions are listed with their bounty', /ORBITAL HYDRO\s*ORBITAL HYDRO\s*ON\s*250\u00b5g/.test(text(w)) && /TERN\s*TERN\s*ON\s*—/.test(text(w)), text(w));
  {
    /* T1 (round 3): "1-271 TO 1-271". A contribution stored under a replicant's id is named for the replicant; the id is on the title. */
    const row = [...ws(w).querySelectorAll('tbody tr')].find(r => /BEVERLY/.test(r.textContent)), who = row && row.querySelector('td a.el');
    check('a contribution to a player is to them by name, never id to id (T1)', !!row && /^PLAYERBEVERLY-MWANGION/.test(row.textContent) && !/1-271/.test(row.textContent) && who.title === '1-271', row && row.textContent);
    check('the columns are named, the last one too (§6)', [...ws(w).querySelectorAll('thead th')].map(h => h.textContent).slice(0, 5).join('|') === 'CONTRIBUTION|TO|WORK|BOUNTY|DO');
  }
  await press(w, 'STOP');
  check('stopping says what it closes', /STOP CONTRIBUTING/.test(float(w).textContent) && /CLOSES\s*ORBITAL HYDRO · 0-1/.test(float(w).textContent) && calls(w, 'crew_stop').length === 0, float(w).textContent);
  await sign(w, 'STOP');
  check('stop names the contribution', calls(w, 'crew_stop').length === 1 && calls(w, 'crew_stop')[0].args.crewId === ROOM);
  await press(w, 'DONE', float(w));
  const buttons = [...ws(w).querySelectorAll('a.sui-screen-btn')].filter(a => a.textContent === 'CONTRIBUTE');
  buttons[1].click(); await settle(w);
  check('the ticket names the guild it contributes to', /TO\s*ORBITAL HYDRO · 0-1/.test(float(w).textContent), float(w).textContent);
  await sign(w, 'CONTRIBUTE');
  const g = calls(w, 'crew_help_guild');
  check('contributing to the guild opens none of your own work', g.length === 1 && g[0].args.guildId === '0-1' && g[0].args.openMyWork === false, JSON.stringify(g));
  await press(w, 'DONE', float(w));
  ws(w).querySelector('input[aria-label="Player id"]').value = '1-907'; [...ws(w).querySelectorAll('a.sui-screen-btn')].filter(a => a.textContent === 'CONTRIBUTE')[0].click(); await settle(w); await sign(w, 'CONTRIBUTE');
  check('contributing to a player names them', calls(w, 'crew_help_player').length === 1 && calls(w, 'crew_help_player')[0].args.playerId === '1-907');

  await go(w, '#cluster/cluster/links/' + encodeURIComponent(ROOM));
  const t = text(w);
  check('a contribution shows what this machine would take now', /READY\s*6\s*PROOFS/.test(t) && /YOURS\s*2/.test(t) && /TERN\s*5-51\s*MINE\s*—\s*ILEX\s*5-52\s*BUILD\s*2,610,000/.test(t) && /1-194\s*YOU/.test(t), t);
  check('the look asks for that contribution', calls(w, 'crew_work_preview').length === 1 && calls(w, 'crew_work_preview')[0].args.roomId === ROOM);
  await go(w, '#cluster/cluster/links/' + encodeURIComponent('!gone:structs.test'));
  check('a contribution that is gone says so', /NO LONGER EXISTS/.test(text(w)));
}
{
  const w = await open('#cluster/cluster/links', { crew_links: { player_id: '1-194', guild_id: '', links: [] } });
  check('no contributions is an empty state', /NO CONTRIBUTIONS YET/.test(text(w)) && !/TO YOUR GUILD/.test(text(w)));
}

/* ── Bounty ─────────────────────────────────────────────────────────────── */
{
  const w = await open('#cluster/cluster/bounty');
  const t = text(w);
  check('bounty shows what is owed and to whom', /OWED · 2/.test(t) && /TERN\s*MINE\s*OYMOP MAJOR\s*1\.75g\s*1\.75g/.test(t) && /ILEX\s*MINE\s*OYMOP MAJOR\s*500mg\s*250mg/.test(t), t);
  /* W2: the Cluster tab's count and this list say the same thing in the same words; an empty list is "from others", not "none offered". */
  check('the bounty list is others\' offers, counted', /OTHERS OFFER · 1/.test(t) && !/BOUNTIES IN THE CLUSTER/.test(t));
  const none = await open('#cluster/cluster/bounty', { crew_links: Object.assign(await fixture(w, 'crew_links'), { rates: [] }) });
  check('with none from others it says so, without denying your own', /OTHERS OFFER · 0\s*NO BOUNTY FROM OTHERS/.test(text(none)) && !/NO BOUNTIES OFFERED/.test(text(none)));
  check('a settled credit is not owed', !/5-12/.test(t));
  check('bounties offered in the Cluster are listed', /MARROW\s*400\u00b5g\s*2g/.test(t));
  /* #60: Alpha terms are typed in grams, the unit OTHERS OFFER is in (250 µg = 0.00025 g); ROUND · SECONDS stays a number. */
  check('#60 the terms are the contribution\'s own, in grams', ws(w).querySelector('input[aria-label="PER DIFFICULTY"]').value === '0.00025' && ws(w).querySelector('input[aria-label="LIMIT EACH"]').value === '5' && ws(w).querySelector('input[aria-label="ROUND · SECONDS"]').value === '3600' && /TERMS/.test(t) && !/MICRO ALPHA/.test(t), t);
  await press(w, 'SETTLE 2');
  check('settling shows who is sent what before anything moves', /1-61\s*1\.75g/.test(float(w).textContent) && /1-322\s*250mg/.test(float(w).textContent) && calls(w, 'crew_settle').length === 0, float(w).textContent);
  await sign(w, 'SEND');
  check('settle names the contribution', calls(w, 'crew_settle').length === 1 && calls(w, 'crew_settle')[0].args.roomId === ROOM && /2 SENT/.test(float(w).textContent));
  await press(w, 'DONE', float(w));

  await press(w, 'SAVE TERMS');
  check('unchanged terms open no ticket', !float(w) && /NOTHING CHANGED/.test(text(w)));
  ws(w).querySelector('input[aria-label="PER DIFFICULTY"]').value = 'lots';
  await press(w, 'SAVE TERMS');
  check('a term that is not a number is stopped', !float(w) && /PER DIFFICULTY · ENTER A NUMBER/.test(text(w)));
  ws(w).querySelector('input[aria-label="PER DIFFICULTY"]').value = '0.0003';
  await press(w, 'SAVE TERMS');
  check('changed terms are shown before saving, in grams', /PER DIFFICULTY\s*250\u00b5g\s*→\s*300\u00b5g/.test(float(w).textContent) && calls(w, 'crew_reward_edit').length === 0, float(w).textContent);
  await sign(w, 'SAVE TERMS');
  const e = calls(w, 'crew_reward_edit');
  check('terms are saved with what they were and what they become', e.length === 1 && e[0].args.edit.operator === '1-194' && e[0].args.edit.room === ROOM && e[0].args.edit.before.rate_per_difficulty === 250 && e[0].args.edit.after.rate_per_difficulty === 300 && e[0].args.edit.after.enabled === true, JSON.stringify(e));

  await go(w, '#cluster/cluster/bounty/' + encodeURIComponent(ROOM2));
  check('another contribution has its own terms and nothing to settle', /NOTHING OWED/.test(text(w)) && byText(ws(w), 'SETTLE 0').hasAttribute('aria-disabled'), text(w));
}
{
  const w = await open('#cluster/cluster/bounty', { crew_settle: refuse('Payment plan changed. Reopen the review.') });
  await press(w, 'SETTLE 2'); await sign(w, 'SEND');
  check('a refused settle stays on the ticket', /PAYMENT PLAN CHANGED/.test(float(w).textContent));
  const f = await open('#cluster/cluster/bounty', { crew_ledger: refuse('ledger unavailable') });
  check('a failed bounty read shows the backend words', /LEDGER UNAVAILABLE/.test(text(f)));
}

/* ── Engine ─────────────────────────────────────────────────────────────── */
{
  const w = await open('#cluster/engine');
  const t = text(w);
  check('the engine shows the device and what it is doing', /APPLE M2 MAX\s*METAL\s*RUNNING/.test(t) && /RATE\s*2\.5 MH\/S/.test(t) && /RUNNING\s*3 OF 4/.test(t) && /WAITING\s*2/.test(t) && /NEXT PROOF ON\s*GPU/.test(t), t);
  check('the solve record is per engine', /GPU\s*38\s*1 MIN\s*7\s*2\.4 MH\/S/.test(t) && /CPU\s*3\s*640 MS\s*6\s*—/.test(t));
  check('the settings are the saved ones', ws(w).querySelector('input[aria-label="PROOFS AT ONCE"]').value === '4' && ws(w).querySelector('input[type="radio"]:checked + span + label').textContent === 'AUTO');
  const save = byText(ws(w), 'SAVE');
  check('engine save is off until something changes', save.hasAttribute('aria-disabled'));
  ws(w).querySelector('button[aria-label="More"]').click(); await settle(w);
  save.click(); await settle(w, 80);
  const s = calls(w, 'mcp_config_set');
  check('only the changed setting is saved', s.length === 1 && s[0].args.domain === 'hash' && JSON.stringify(s[0].args.payload) === '{"max_concurrent":5}', JSON.stringify(s));

  await go(w, '#cluster/engine');
  ws(w).querySelector('input[type="checkbox"]').click(); await settle(w);
  await press(w, 'SAVE');
  check('turning hashing off asks first, with what it cancels', /STOP HASHING/.test(float(w).textContent) && /RUNNING\s*3/.test(float(w).textContent) && calls(w, 'mcp_config_set').length === 1);
  await sign(w, 'STOP HASHING');
  check('stop hashing saves hashing off', calls(w, 'mcp_config_set').length === 2 && calls(w, 'mcp_config_set')[1].args.payload.enabled === false);
}
{
  const cpu = { enabled: true, engine_pref: 'auto', effective_engine: 'cpu', gpu_available: false, difficulty_start: 8, max_concurrent: 4, auto_tune: true };
  const w = await open('#cluster/engine', { mcp_config_bundle: { hash: cpu }, list_hash_tasks: { engine: 'cpu', gpu_available: false, active_tasks: 1, cpu_threads: 7, cpu_total_cores: 8, tasks: [{ task_id: '5-31', status: 'running', hashrate: 40 }] } });
  const t = text(w);
  { const rate = [...ws(w).querySelectorAll('.sx-kv, .ln')].map(r => r.querySelector(':scope > .sui-text-label:last-child')).find(v => v && /MH\/S/.test(v.textContent) && v.parentElement.textContent.startsWith('RATE'));
    check('#61 engine: on CPU the rate is the fallback\'s, in warning', !!rate && rate.classList.contains('sui-text-warning'), rate && rate.outerHTML); }
  check('a GPU that is not ready is said plainly', /GPU NOT READY · HASHING ON CPU/.test(t) && /GPU\s*NOT READY\s*OFF/.test(t) && /CPU × 7\s*1 TASKS\s*RUNNING/.test(t), t);
  const r = await open('#cluster/engine', { mcp_config_set: refuse('Engine settings changed. Reload before saving.') });
  ws(r).querySelector('button[aria-label="More"]').click(); await settle(r); await press(r, 'SAVE');
  check('a refused engine save is shown', /ENGINE SETTINGS CHANGED/.test(text(r)));
  const f = await open('#cluster/engine', { mcp_config_bundle: refuse('config store unreadable') });
  check('a failed engine read shows the backend words and a retry', /CONFIG STORE UNREADABLE/.test(text(f)) && !!byText(ws(f), 'TRY AGAIN'));
  const p = await open('#cluster/engine', { list_hash_tasks: refuse('registry busy'), mcp_work: refuse('telemetry locked') });
  check('the settings still draw when the devices cannot be read', /REGISTRY BUSY/.test(text(p)) && /TELEMETRY LOCKED/.test(text(p)) && !!byText(ws(p), 'SAVE'));
}
/* ── Round 3 (2026-12-14) ───────────────────────────────────────────────── */
{
  /* D3: the same GPU, the same 216 solves in 24 hours, read 55.7 MH/S on Queue and Finished and 20.0 MH/S on Engine.
     The live record: a median solve of 8.6 ms, too short for a solve to measure its own rate (hasher/tuner.rs
     MIN_MEASURABLE_MS: the 20 MH/s is the timer's grain). One rule, one figure, on all three screens. */
  const live = [{ engine: 'gpu', solves: 216, median_duration_ms: 8.6, p90_duration_ms: 31, median_grind_hps: 20000000, p90_min_samples: 10, median_difficulty: 1, est_hashrate_hps: 55707336 }];
  const base = await (async () => { const w = await open('#cluster/queue'); return fixture(w, 'mcp_work', {}); })();
  const work = Object.assign({}, base, { tasks: [], counts: { running: 0, waiting: 0, completed: 0 }, pow_stats: live });
  const q = await open('#cluster/queue', { mcp_work: work }), f = await open('#cluster/queue/finished', { mcp_work: work }), e = await open('#cluster/engine', { mcp_work: work });
  const rate = w => /55\.7 MH\/S/.test(text(w));
  check('D3: Queue, Finished and Engine show one rate for the same solves', rate(q) && rate(f) && rate(e) && !/20\.0 MH\/S/.test(text(q) + text(f) + text(e)), [rate(q), rate(f), rate(e)].join(' '));
  check('D3: the Engine row is the same row Finished shows', /GPU\s*216\s*9 MS\s*1\s*55\.7 MH\/S/.test(text(e)) && /GPU\s*216\s*9 MS\s*31 MS\s*1\s*55\.7 MH\/S/.test(text(f)), text(e).slice(-200));
  /* A solve long enough to measure keeps the median of the solves' own rates, again on every screen (the standing fixture: 72 s, 2.4). */
  const e2 = await open('#cluster/engine');
  check('D3: solves long enough to measure read their own median rate, on Engine as on Queue', /GPU\s*38\s*1 MIN\s*7\s*2\.4 MH\/S/.test(text(e2)), text(e2).slice(-200));
  const bare = await open('#cluster/engine', { mcp_work: Object.assign({}, work, { pow_stats: [{ engine: 'cpu', solves: 3, median_duration_ms: 12, p90_duration_ms: null, median_grind_hps: 20000000, p90_min_samples: 10, median_difficulty: 1, est_hashrate_hps: null }] }) });
  check('D3: a rate that cannot be measured is a dash, never the timer\'s grain', /CPU\s*3\s*12 MS\s*1\s*—/.test(text(bare)) && !/MH\/S/.test(text(bare).split('SOLVES · 24 HOURS')[1]), text(bare).slice(-160));
  /* T3: "AT 1 ZEROS". */
  check('T3: one leading zero is a ZERO', /AT\s*1 ZERO(?!S)/.test(text(q)) && !/1 ZEROS/.test(text(q) + text(f) + text(e)), text(q).slice(0, 300));

  /* W2 "Missing": with the queue empty there was no finished-task list and no way to a single task. The solve record is listed, each row a page. */
  check('the empty queue lists what was solved last, by name', /LAST SOLVED/.test(text(q)) && /MINE · [A-Z0-9' -]+/.test(text(q)) && /BUILD · PLANETARY DEFENSE CANNON/.test(text(q)) && /ALL 3/.test(text(q)), text(q).slice(0, 700));
  const table = [...f.document.querySelectorAll('#workspace .sx-sec')].find(s => /^SOLVED · LATEST 3/.test(s.textContent));
  check('Finished lists the solve record: when, what, for whom, the bar, how long', !!table && [...table.querySelectorAll('thead th')].map(h => h.textContent).join('|') === 'WHEN|SOLVED|FOR|ZEROS|TOOK' && table.querySelectorAll('tbody tr').length === 3
    && /BEVERLY-MWANGI71 MIN/.test(table.textContent) && /LORRAINE-HAMILTON19 MS/.test(table.textContent) && /REFINE · [^·]+1-43846640 MS/.test(table.textContent), table && table.textContent);
  const long = [...table.querySelectorAll('tbody td .sx-whole')].find(n => /PLANETARY DEFENSE CANNON/.test(n.textContent));
  check('the longest struct name is read whole, its id on the title', !!long && !long.classList.contains('el') && long.title === 'BUILD 5-50834');
  table.querySelectorAll('tbody tr')[1].click(); await settle(f, 80);
  const one = text(f);
  check('a row opens that solve\'s own page', f.location.hash === '#cluster/queue/solved/9040' && /BUILD · PLANETARY DEFENSE CANNON\s*SOLVED/.test(one) && /AT1LEADING ZERO(?!S)/.test(one) && /TOOK9 MS/.test(one) && /ONGPU/.test(one)
    && /STRUCTPLANETARY DEFENSE CANNON/.test(one) && /FORLORRAINE-HAMILTON/.test(one) && /RANGE3,600 BLOCKS/.test(one) && /TRIED479K HASHES/.test(one), one);
  check('a solve too short to time has no rate of its own', /RATE—/.test(one));
  await go(f, '#cluster/queue/solved/1'); await settle(f, 60);
  check('a solve no longer in the record says so', /NOT IN THE RECORD NOW/.test(text(f)));
  const old = await open('#cluster/queue/finished', { mcp_work: Object.assign({}, work, { pow_recent: undefined }) });
  check('a backend with no solve record still draws Finished', /SOLVES · 24 HOURS/.test(text(old)) && !/SOLVED · LATEST/.test(text(old)));

  /* T1: Work ▸ grants, "1-271" in both columns. */
  const g = await open('#cluster/cluster/grants', { crew_list: Object.assign(await fixture(q, 'crew_list'), {}) });
  const crews = await fixture(q, 'crew_list'); crews.crews[0].granted = (crews.crews[0].granted || []).concat('1-271');
  const g2 = await open('#cluster/cluster/grants', { crew_list: crews });
  const row = [...g2.document.querySelectorAll('#workspace tbody tr')].find(r => /BEVERLY/.test(r.textContent));
  await settle(g2, 120);
  check('T1: a grant to a replicant is to them by name; the act says whom', !!row && /^BEVERLY-MWANGI/.test(row.textContent) && !/1-271/.test(row.textContent) && [...row.querySelectorAll('a[aria-label]')].some(a => a.getAttribute('aria-label') === 'Revoke BEVERLY-MWANGI 1-271'), row && row.textContent);
  check('§6 + D: the grants table names its columns: the four kinds of work apart', [...g.document.querySelectorAll('#workspace thead th')].map(h => h.textContent).slice(0, 8).join('|') === 'WHO|BUILD|MINE|REFINE|RAID|BY|THEIR DEVICE|USED');
}

/* ── D: one proof page, Finished with SUBMIT NOW, the decay strip (app round 5) ─────────────────────── */
{
  const w = await open('#cluster/queue/proof/5-29'); await settle(w, 80);
  const t = text(w), steps = [...ws(w).querySelectorAll('[data-step]')];
  check('D proof: the lifecycle strip HASHING ▸ SOLVED ▸ SUBMITTED ▸ ACCEPTED / REFUSED, the live step lit', steps.map(s => s.dataset.step).join('|') === 'HASHING|SOLVED|SUBMITTED|ACCEPTED / REFUSED' && /SUBMITTEDIN SIGNING · 3 AHEAD/.test(t) && steps[2].classList.contains('sx-on') && !steps[3].classList.contains('sx-on'), t.slice(0, 300));
  check('D proof: why it is held, in the words of what holds it', /HELD · WHY\s*SIGNER\s*BUSY · 3 AHEAD\s*IN\s*4 BLOCKS/.test(t), t);
  check('D proof: a daily step never eases, so no decay strip; the engine\'s bar is still said', !ws(w).querySelector('svg.sx-chart') && /THIS ENGINE\s*SOLVES 7 ZEROS IN 1 MIN/.test(t));
  check('D proof: the trail leads back through Finished', /^WorkQueueQUEUE▸FINISHED▸MINE · VOSSA PRIME/.test(t));
  { const acts = [...ws(w).querySelectorAll('.sx-objacts > .sui-screen-btn')], drop = acts.at(-1);
    check('#57 proof: DROP stands apart at the far end of ACTIONS, destructive, never beside SUBMIT NOW', drop.textContent === 'DROP' && drop.classList.contains('sui-mod-destructive') && drop.classList.contains('sx-objacts-loss') && drop.previousElementSibling.classList.contains('sp') && acts[0].textContent === 'SUBMIT NOW' && acts[0].classList.contains('sui-mod-primary'), acts.map(a => a.textContent + ':' + a.className).join(' | ')); }
  await press(w, 'SUBMIT NOW');
  check('#58 proof: the submit ticket repeats the live state it rests on, never hypotheticals', /IN\s*4 BLOCKS/.test(float(w).textContent) && !/REFUSED IF/.test(float(w).textContent), float(w).textContent);
  check('D proof: SUBMIT NOW opens a ticket saying how far it jumps and what it costs', /SUBMIT A PROOF/.test(float(w).textContent) && /JUMPS\s*3 AHEAD IN SIGNING/.test(float(w).textContent) && /NO CHARGE · NO ALPHA/.test(float(w).textContent) && calls(w, 'mcp_tx_mutate').length === 0);
  await sign(w, 'SUBMIT NOW');
  check('D proof: SUBMIT NOW moves that finish to the front of signing', JSON.stringify(calls(w, 'mcp_tx_mutate').at(-1).args) === JSON.stringify({ op: 'reorder', id: 'q3', newIndex: 0 }) && /FIRST IN SIGNING/.test(float(w).textContent));
  await press(w, 'DONE', float(w)); await settle(w, 80);
  check('…and the page reads again: now next in line, SUBMIT NOW shut with why', /IN SIGNING · 1 AHEAD/.test(text(w)) || /NEXT IN LINE/.test(text(w)) || /SUBMIT NOW · FIRST IN LINE/.test(text(w)), text(w).slice(0, 400));
  const n = await open('#cluster/queue/proof/5-31'); await settle(n, 80);
  check('D proof: an accepted finish lights ACCEPTED from the signing record', /ACCEPTED \/ REFUSEDACCEPTED · \d+ MIN AGO/.test(text(n)) && [...ws(n).querySelectorAll('[data-step]')][3].classList.contains('sx-on') && !byText(ws(n), 'SUBMIT NOW'), text(n).slice(0, 300));
  const q = await open('#cluster/queue/proof/5-29', { mcp_tx_snapshot: { queue: { in_flight: null, immediate_queue: [], action_queue: [] }, history: [] } }); await settle(q, 80);
  check('D proof: a held proof not in the signing queue says so, SUBMIT NOW shut with that reason', /SIGNING\s*NOT IN THE QUEUE/.test(text(q)) && /SUBMIT NOW · NOT IN THE SIGNING QUEUE/.test(text(q)), text(q).slice(0, 400));
  const u = await open('#cluster/queue/proof/5-29', { mcp_tx_snapshot: refuse('queue bridge closed') }); await settle(u, 80);
  check('D proof: an unread signing queue is said, and the page still draws', /SIGNING\s*NOT READ/.test(text(u)) && /SOLVED7 ZEROS/.test(text(u)));
  const d = await open('#cluster/queue/proof/5-29'); await settle(d, 80);
  await press(d, 'DROP');
  check('D proof: DROP asks first, then cancels that queued finish', /DROP A FINISH/.test(float(d).textContent) && calls(d, 'mcp_tx_mutate').length === 0);
  await sign(d, 'DROP');
  check('…by its queue id', JSON.stringify(calls(d, 'mcp_tx_mutate').at(-1).args) === JSON.stringify({ op: 'cancel', id: 'q3' }));
}
{
  const w = await open('#cluster/queue/finished'); await settle(w, 80);
  const t = text(w);
  check('D finished: each held proof says why it is held, with SUBMIT NOW', /MINE · VOSSA PRIME\s*MARROW\s*7 ZEROS\s*SIGNER BUSY · 3 AHEAD\s*STEP 2 OF 3 TO 1 ORE\s*SUBMIT NOW/.test(t), t);
  check('D finished: the chain\'s refusals with their reasons', /REFUSED · 2/.test(t) && /REFINE · OYMOP MAJOR\s*WORK FAILURE · ANCHOR MOVED/.test(t) && /RAID · [A-Z0-9 -]+TOO LATE · ANOTHER FLEET WAS FIRST/.test(t), t);
  await press(w, 'SUBMIT 1 HELD', ws(w));
  check('D finished: SUBMIT 1 HELD lists what goes first', /SUBMIT HELD PROOFS/.test(float(w).textContent) && /MINE · VOSSA PRIME\s*FOR MARROW/.test(float(w).textContent));
  await sign(w, 'SUBMIT 1');
  check('…and moves each to the front', calls(w, 'mcp_tx_mutate').filter(c => c.args.op === 'reorder').length === 1);
  const r = await open('#cluster/queue/finished', { mcp_tx_mutate: () => ({ ok: false, error: 'already sending' }) }); await settle(r, 80);
  ws(r).querySelector('a[aria-label="Submit MINE · VOSSA PRIME now"]').click(); await settle(r, 60); await sign(r, 'SUBMIT NOW');
  check('D finished: a refused move stays on the ticket in the backend words', /ALREADY SENDING/.test(float(r).textContent));
}
{
  const w = await open('#cluster/queue'); await settle(w, 60);
  check('D queue: why the slowest proof waits: the bar now, the bar this engine solves, when they meet, the decay strip', /WHY 2-8812 WAITS\s*9 ZEROS NEEDED NOW\s*THIS ENGINE SOLVES 7 ZEROS IN 1 MIN\s*THERE IN \d+ H/.test(text(w)) && !!ws(w).querySelector('svg.sx-chart'), text(w));
}
/* ── R2: what each proof pays, and OWNER DARK (mcp_proof_worth) ─────────── */
{
  const w = await open('#cluster/queue'); await settle(w, 60);
  const row = id => { const r = [...ws(w).querySelectorAll('tbody tr')].find(x => x.textContent.includes(id) || (x.cells[0] && x.cells[0].firstChild && String(x.cells[0].firstChild.title || '').split(' · ')[0] === id)); return r ? r.textContent.replace(/\s+/g, ' ') : ''; };
  const t = text(w);
  check('R2 queue: WORTH is a column of the queue', /PROOFFORSTAGEWORTHZEROSNEXT/.test(t), t.slice(0, 300));
  check('R2 queue: a mine is a step to an ore, a refine a step to an Alpha, a raid the victim\'s stored ore, a build its struct', /STEP 2 OF 3 TO 1 ORE/.test(row('5-31')) && /STEP 4 OF 6 TO 1g/.test(row('5-32')) && !/\u03b1/.test(row('5-32')) && /212 ORE PRIZE/.test(row('KORRIN') || row('2-8812') || t) && /STARFIGHTER/.test(row('5-60')), [row('5-31'), row('5-32'), row('5-60')].join(' | '));
  check('R2 queue: a proof whose owner is dark says OWNER DARK, with no time to wait for', /OWNER DARK/.test(row('5-44')) && !/1M/.test(row('5-44')) && calls(w, 'mcp_proof_worth').length >= 1, row('5-44'));
  const f = await open('#cluster/queue', { mcp_proof_worth: refuse('the engine is restarting') }); await settle(f, 60);
  check('R2 queue: a failed worth read leaves WORTH as —, the queue still draws', /PROOFFORSTAGEWORTH/.test(text(f)) && !/ORE PRIZE|OWNER DARK/.test(text(f)) && /MINE ·/.test(text(f)));
  const p = await open('#cluster/queue/proof/2-8812'); await settle(p, 80);
  const pay = [...ws(p).querySelectorAll('.sx-sec')].find(x => x.firstChild.textContent === 'PAYOFF');
  check('R2 proof: PAYOFF says the prize, whom it is seized from and to whom', !!pay && /PAYS\s*212 ORE PRIZE/.test(pay.textContent) && /SEIZED FROM\s*MARROW/.test(pay.textContent) && /TO\s*MERIDIAN|TO\s*YOU/.test(pay.textContent), pay && pay.textContent);
  const g = await open('#cluster/queue/finished', { mcp_proof_worth: { ok: true, proofs: { '5-29': { task_type: 'MINE', owner: '1-907', owner_name: 'Marrow', owner_dark: true, payoff: { of: 3, step: 2, gives: 'ore', worth_ualpha: 333333 } } } },
    mcp_tx_snapshot: { queue: [], history: [], paused: false } }); await settle(g, 80);
  check('R2 finished: a held proof whose owner is dark is held because the owner is OFFLINE', /MARROW OFFLINE/.test(text(g)), text(g).slice(0, 500));
}

/* ── D2: a proof keyed by a struct is named by its planet (app round 5) ─────── */
{
  const w = await open('#cluster/queue'); await settle(w, 80);
  const rows = [...ws(w).querySelectorAll('tbody tr')], t = text(w), asked = calls(w, 'mcp_object_records').flatMap(c => c.args.ids);
  check('D2 queue: proofs are named by the planet their struct stands on, never the struct id', /MINE · OYMOP MAJOR/.test(t) && /BUILD · BRELL IV/.test(t) && !/MINE · 5-31|REFINE · 5-32|BUILD · 5-60/.test(t), rows.map(r => r.textContent).join(' | '));
  check('D2 queue: the struct id stays on the cell title', rows[0].cells[0].firstChild.title === '5-31', rows[0].cells[0].firstChild.title);
  check('D2 queue: a struct the Cluster already placed is not read from the chain', !asked.includes('5-44') && asked.includes('5-31') && asked.every(id => /^5-\d+$/.test(id)), JSON.stringify(asked));
  await go(w, '#cluster/queue/finished'); await go(w, '#cluster/queue'); await settle(w, 80);
  const again = calls(w, 'mcp_object_records').flatMap(c => c.args.ids);
  check('D2 queue: each struct is read once, not on every redraw', again.filter(id => id === '5-31').length === 1, JSON.stringify(again));
  const n = await open('#cluster/queue', { mcp_object_records: refuse('relay 1 is not answering') }); await settle(n, 80);
  check('D2 queue: a struct whose planet cannot be read stays its id; the queue still draws', /MINE · 5-31/.test(text(n)) && /MINE · NEGA HALVOR/.test(text(n)), text(n).slice(0, 400));
  const c = await open('#cluster/cluster'); await settle(c, 80);
  const rec = [...ws(c).querySelectorAll('[data-struct]')].find(a => a.dataset.struct === '5-914580');
  check('D2 cluster: the record says a struct by its planet, the struct on the title, and opens the struct', !!rec && rec.textContent === 'NEW CALDER' && /5-914580/.test(rec.title), rec && rec.title);
}
/* ── X3: a solve record's owner that no read names is named by its card (matrix_refs), the id kept on the title ── */
{
  const base = await (async () => { const w = await open('#cluster/queue'); return fixture(w, 'mcp_work', {}); })();
  const work = Object.assign({}, base, { tasks: [], counts: { running: 0, waiting: 0, completed: 0 } });
  const cards = { '1-4384': { id: '1-4384', kind: 'player', title: 'Wren' } };
  const f = await open('#cluster/queue/finished', { mcp_work: work, matrix_refs: a => ({ refs: (a.ids || []).map(id => cards[id]).filter(Boolean) }) }); await settle(f, 120);
  const table = [...f.document.querySelectorAll('#workspace .sx-sec')].find(s => /^SOLVED · LATEST 3/.test(s.textContent));
  const owner = table && [...table.querySelectorAll('tbody a')].find(a => /1-4384/.test(a.title));
  check('X3 Finished: the owner 1-4384 reads WREN, the id on its title', !!owner && owner.textContent === 'WREN' && owner.title === 'Wren · 1-4384' && !/1-4384/.test(table.textContent), table && table.textContent);
  const asked = calls(f, 'matrix_refs').flatMap(c => c.args.ids);
  check('X3 …each unnamed owner is asked once, never one a read already named', asked.filter(id => id === '1-4384').length === 1 && !asked.includes('1-271') && !asked.includes('1-2155'), JSON.stringify(asked));
  const quiet = await open('#cluster/queue/finished', { mcp_work: work, matrix_refs: refuse('matrix is not signed in') }); await settle(quiet, 120);
  check('X3 …no card to be had, the id stands', /REFINE · [^·]+1-43846640 MS/.test(text(quiet)), text(quiet).slice(-300));
}

done();
