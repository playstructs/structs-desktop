// System: status, signing, agent access, updates, settings and their opened screens, the strip, sound, accounts.
import { boot, text, calls, go, settle, check, done } from './_sx.mjs';

import { readFileSync as rfs3 } from 'node:fs';
const read3 = p => rfs3(new URL('../../' + p, import.meta.url), 'utf8');
const opts = { rooms: ['system'], fixtures: ['system'], extra: ['frontend/sound-catalogue.js'] };
const ws = w => w.document.getElementById('workspace');
const find = (w, label, root) => [...(root || ws(w)).querySelectorAll('a, [role=button], button')].find(n => n.textContent.trim() === label || n.getAttribute('aria-label') === label);
const click = (w, label, root) => { const a = find(w, label, root); if (!a) throw Error('no control ' + label); a.click(); };
const box = (w, label, root) => { const l = [...(root || ws(w)).querySelectorAll('label')].find(n => n.textContent === label); if (!l) throw Error('no switch ' + label); return (root || ws(w)).querySelector('#' + l.htmlFor); };
const float = w => w.document.querySelector('.sx-float');
const sign = async (w, verb) => { [...float(w).querySelectorAll('a')].find(a => a.textContent === verb).click(); await settle(w, 80); };
const active = w => w.document.querySelector('.sui-screen-nav-item.sui-mod-active')?.textContent;
const set = v => ({ domain: v[0], payload: v[1] });
const last = (w, cmd) => calls(w, cmd).at(-1)?.args;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const NOW = () => Date.now();

// ── Status ────────────────────────────────────────────────────────────────
let w = await boot({ ...opts, hash: '#settings' });
await settle(w, 100);
check('system opens on status with its four sub-tabs', active(w) === 'STATUS' && [...w.document.querySelectorAll('.sui-screen-nav-item')].map(a => a.textContent).join('|') === 'STATUS|SETTINGS|SOUND|ACCOUNTS');
check('a degraded verdict is said once at the top', ws(w).querySelector('.sui-message-inline-alert')?.textContent === 'SYSTEM DEGRADED · RELAY 2');
check('every part is listed with its state and what it says', ws(w).querySelectorAll('tbody tr').length === 10 && /RELAY 2DEGRADEDSTALLED · READS ON RELAY 1\d\d:\d\d/.test(text(w)) && /9 OF 10 OK/.test(text(w)));
check('status reads the queue, the guild and the agent', /WAITING2/.test(text(w)) && /REFUSED · LAST 41/.test(text(w)) && /GUILDORBITAL HYDRO/.test(text(w)) && /INSTALLED0\.1\.524/.test(text(w)));
check('the update box reads this device and the latest build on the status page', /INSTALLED0\.1\.524DARWIN-AARCH64READY0\.1\.525PROOFS RUNNING6/.test(text(w)) && !!find(w, 'DOWNLOAD 0.1.525') && !find(w, 'UPDATES') && !ws(w).querySelector('a[href="#settings/status/updates"]'), text(w));
await go(w, '#settings/accounts'); await go(w, '#settings/status'); await settle(w, 100);
check('coming back to status reuses the answer; CHECK AGAIN asks the release server', calls(w, 'check_for_update').length === 1 && /READY0\.1\.525/.test(text(w)));
click(w, 'CHECK AGAIN'); await settle(w, 100);
check('…and CHECK AGAIN asks', calls(w, 'check_for_update').length === 2);
{
  /* D-07 + X-03 + T-04: the verdict the backend sends for a node behind the chain (status.rs), drawn as it is. */
  const h = JSON.parse(JSON.stringify(w.__FIX__.mcp_health)), v = h.verdict;
  v.parts = v.parts.map(p => (p.key === 'relay1' ? { ...p, state: 'degraded', word: 'Degraded', words: ['behind', '45 blocks behind'], since_ms: NOW() - 60e3 } : p.key === 'relay2' ? { ...p, state: 'ok', word: 'OK', words: ['20 reads this minute'], since_ms: undefined } : p));
  v.parts.splice(v.parts.findIndex(p => p.key === 'work') + 1, 0, { key: 'cluster', name: 'Cluster', group: 'work', state: 'ok', word: 'OK', words: ['in sync', '2 in the cluster'] });
  Object.assign(v, { verdict: 'degraded', word: 'Degraded', words: 'relay 1', line: 'System degraded \u00b7 relay 1', ok: 10, of: 11, ok_of: '10 of 11 OK' });
  h.chain = { live_head: 2612440, lcd_head: 2612395, lag: 45, lag_live_head: 2612440, state: 'behind', stalled: false, unanswered: false };
  const lag = await boot({ ...opts, hash: '#settings/status', fix: { mcp_health: h } });
  await settle(lag, 100);
  check('D-07: a node behind the chain is never among the OK parts: the verdict names it', ws(lag).querySelector('.sui-message-inline-alert')?.textContent === 'SYSTEM DEGRADED · RELAY 1' && /10 OF 11 OK/.test(text(lag)) && /RELAY 1DEGRADEDBEHIND · 45 BLOCKS BEHIND/.test(text(lag)) && ws(lag).querySelector('.sx-says').textContent === 'RELAY 1DEGRADEDBEHIND · 45 BLOCKS BEHIND', text(lag));
  check('T-04: the Cluster part says the Work room\'s words', /CLUSTEROKIN SYNC · 2 IN THE CLUSTER/.test(text(lag)) && !/PHERAL/i.test(text(lag)), text(lag));
}
{
  const rows = [...ws(w).querySelectorAll('tbody tr')], says = ws(w).querySelector('.sx-says'), over = (tr, type) => tr.dispatchEvent(new w.MouseEvent(type, { bubbles: type !== 'mouseenter' && type !== 'mouseleave' }));
  check('the build part is named BUILD', rows.at(-1).firstChild.textContent === 'BUILD' && !/COMMAND BUILD/.test(text(w)), rows.at(-1).textContent);
  check('with nothing picked, the line under the table says the sick part in full', says.textContent === 'RELAY 2DEGRADEDSTALLED · READS ON RELAY 1', says.textContent);
  over(rows[7], 'mouseenter');
  check('the row under the pointer is said in full under the table', says.textContent === 'WORKOKGPU · 412 MH/S', says.textContent);
  over(ws(w).querySelector('table.t').parentElement, 'mouseleave');
  check('leaving the table goes back to the sick part', /^RELAY 2/.test(says.textContent));
  rows[1].click();
  check('a picked row is marked and stays said when the pointer leaves', rows[1].classList.contains('sx-on') && says.textContent === 'RELAY 1OK0 BLOCKS BEHIND');
  over(rows[4], 'mouseenter'); over(ws(w).querySelector('table.t').parentElement, 'mouseleave');
  check('the picked row comes back after a hover elsewhere', says.textContent === 'RELAY 1OK0 BLOCKS BEHIND', says.textContent);
  rows[1].click();
  check('picking it again lets go', !rows[1].classList.contains('sx-on'));
  const health = JSON.parse(JSON.stringify(w.__FIX__.mcp_health));
  health.verdict.parts.find(p => p.key === 'build').name = 'Command build';
  health.verdict.parts.find(p => p.key === 'relay1').words = ['323 blocks behind'];
  const old = await boot({ ...opts, hash: '#settings/status', fix: { mcp_health: health } });
  await settle(old, 100);
  check('a backend that still says Command build is read as BUILD', !/COMMAND BUILD/.test(text(old)) && [...ws(old).querySelectorAll('tbody tr')].at(-1).firstChild.textContent === 'BUILD');
  const r1 = ws(old).querySelectorAll('tbody tr')[1];
  r1.dispatchEvent(new old.MouseEvent('mouseenter'));
  check('a long reading is whole under the table and the verdict is the backend’s own', ws(old).querySelector('.sx-says').textContent === 'RELAY 1OK323 BLOCKS BEHIND' && !!r1.querySelector('td .sx-whole') && !r1.querySelector('td .el'));
}
w = await boot({ ...opts, hash: '#settings/status', fix: { mcp_health: () => { throw new Error('Watchdog unavailable'); } } });
await settle(w, 80);
check('a failed status read shows the backend words and a retry', /WATCHDOG UNAVAILABLE/.test(text(w)) && !!find(w, 'TRY AGAIN'));

// ── Signing ───────────────────────────────────────────────────────────────
w = await boot({ ...opts, hash: '#settings/status/signing' });
await settle(w, 100);
check('signing counts what waits and what was refused', /WAITING2/.test(text(w)) && /SENDING1/.test(text(w)) && /ACCEPTED2OF LAST 4/.test(text(w)) && /REFUSED1/.test(text(w)));
check('signing lists the queue then the results with the reason', /STRUCT MINEYOUSENDINGNOW/.test(text(w)) && /STRUCT BUILD INITIATEYOUWAITINGIN 3 BLOCKS/.test(text(w)) && /STRUCT BUILD INITIATE1-271REFUSED2 MIN AGOINSUFFICIENT CHARGE/.test(text(w)) && /PLAYER SENDSWEEPSKIPPED3 MIN AGOBELOW THRESHOLD/.test(text(w)), text(w));
{
  /* REVIEW_2 T14 (W2-09): FOR is whose act it is; WHEN is an age and WHY a reason, never one column for both. */
  const rows = [...ws(w).querySelectorAll('tbody tr')].map(r => [...r.children].map(c => c.textContent)), heads = [...ws(w).querySelectorAll('thead th')].map(c => c.textContent);
  const cluster = rows.find(r => /REFINERY COMPLETE/.test(r[0])), mine = rows.find(r => r[0] === 'STRUCT MINE' && r[2] === 'ACCEPTED');
  check('T14: a Cluster act filed under a struct names the owner first and the struct second', cluster && cluster[1] === 'VANTA-031REFINERY 5-932934' && mine && mine[1] === 'VANTA-031', JSON.stringify([cluster, mine]));
  check('T14: a player nothing is known about stays an id', rows.some(r => r[1] === '1-271'));
  check('the columns are ACT, FOR, STATE, WHEN, WHY; WHEN holds only ages and WHY only reasons', heads.join('|') === 'ACT|FOR|STATE|WHEN|WHY' && rows.every(r => /^(NOW|IN \d+ BLOCKS|QUEUED|\d+ (S|MIN|H|D) AGO|—)$/.test(r[3])) && rows.every(r => !/AGO$/.test(r[4])), JSON.stringify(rows.map(r => r[3] + '/' + r[4])));
  check('an act is read whole', [...ws(w).querySelectorAll('tbody tr')].every(r => r.children[0].querySelector('.sx-whole')));
}
click(w, 'MOVE UP'); await settle(w);
check('nothing moves until a waiting act is chosen', calls(w, 'mcp_tx_mutate').length === 0);
[...ws(w).querySelectorAll('tbody tr')].find(r => /WAITING/.test(r.textContent) && r !== [...ws(w).querySelectorAll('tbody tr')].filter(x => /WAITING/.test(x.textContent))[0]).click(); await settle(w);
click(w, 'MOVE UP'); await settle(w, 120);
check('move up names the act', same(last(w, 'mcp_tx_mutate'), { op: 'move_up', id: 't3' }) && /PLAYER SENDYOUWAITING.*STRUCT BUILD INITIATEYOUWAITING/.test(text(w)));
ws(w).querySelectorAll('tbody tr')[1].click(); await settle(w);
click(w, 'CANCEL'); await settle(w);
check('cancel is a ticket', /CANCEL A QUEUED ACT/.test(float(w).textContent) && calls(w, 'mcp_tx_mutate').length === 1);
await sign(w, 'CANCEL IT');
check('cancel names the act', same(last(w, 'mcp_tx_mutate'), { op: 'cancel', id: 't3' }));
click(w, 'DONE', float(w)); await settle(w, 120);
check('after a cancel the queue is read again', /WAITING1/.test(text(w)));
w.__FIX__.mcp_tx_mutate = { ok: false, error: 'already sending' };
ws(w).querySelectorAll('tbody tr')[1].click(); await settle(w); click(w, 'MOVE UP'); await settle(w, 80);
check('a refusal from the queue is shown', /ALREADY SENDING/.test(text(w)));
w = await boot({ ...opts, hash: '#settings/status/signing', fix: { mcp_tx_snapshot: { queue: null, queue_error: 'game window is signed out', history: [], history_error: null } } });
await settle(w, 100);
check('a queue that cannot be read is not drawn as zero', /GAME WINDOW IS SIGNED OUT/.test(text(w)) && /WAITING—/.test(text(w)) && /NOTHING SIGNED YET/.test(text(w)));

// ── Agent access ──────────────────────────────────────────────────────────
w = await boot({ ...opts, hash: '#settings/access' });
await settle(w, 120);
check('the old access route opens agent access', active(w) === 'STATUS' && /AGENT ACCESS/.test(text(w)));
check('agent tasks and what they did are listed', /RAID 2-8840STRIKEWORKING/.test(text(w)) && /RENT 0\.5 KWACTIONFAILED/.test(text(w)) && /rented 0\.5 kW from Tidewright/.test(text(w)) && calls(w, 'mcp_feed_lines')[0].args.actor === 'AGENT');
{
  /* REVIEW_2 T2 (W2-23): what an agent did, as it reads on a live account. */
  const did = [...ws(w).querySelectorAll('.sx-sec')].find(x => /^WHAT THEY DID/.test(x.textContent)), lines = [...did.querySelectorAll('.ln')].map(x => x.textContent);
  check('T2: the same act back to back is one line with its count, in the one name the Console uses', lines.filter(x => /web board/i.test(x)).length === 1 && /turned the web board on×3$/i.test(lines.find(x => /web board/i.test(x))) && !/dashboard/i.test(did.textContent), lines.join(' | '));
  check('T2: a line from another day carries its date; today\'s carry the time alone', /^[A-Z]{3} \d+ \d\d:\d\d/.test(lines[lines.length - 1]) && /^\d\d:\d\d/.test(lines[0]), lines.join(' | '));
  check('T2: an open plural is closed by its number, and the line is the label face, whole', /launched 1 of 1 player$/i.test(lines[lines.length - 1]) && [...did.querySelectorAll('.ln > .sx-whole')].length === lines.length && !did.querySelector('.sx-body-text'), lines.join(' | '));
}
check('agent access is one switch with no approval step', box(w, 'ON').checked === true && !/APPROV/i.test(text(w)));
box(w, 'ON').click(); await settle(w, 100);
check('the switch saves on change and is read again', same(last(w, 'set_mcp_enabled'), { enabled: false }) && box(w, 'ON').checked === false && calls(w, 'get_mcp_config').length === 2);
const boards = () => [...ws(w).querySelectorAll('.sx-sec')].find(s => /^WEB BOARD/.test(s.textContent));
box(w, 'ON', boards()).click(); await settle(w, 120);
check('the web board switch saves through its own domain', same(last(w, 'mcp_config_set'), set(['web_board', { enabled: true }])) && !!find(w, 'COPY LINK') && !/token=/.test(text(w)));
click(w, 'OPEN IN BROWSER'); await settle(w, 60);
check('the web board opens in the browser from its box, and its address is never drawn', /^http:\/\/127\.0\.0\.1:\d+\/board\?token=/.test(String(last(w, 'open_url')?.url)) && !/token=/.test(text(w)));
w.__FIX__.set_mcp_enabled = () => { throw new Error('Config file is locked'); };
box(w, 'ON').click(); await settle(w, 100);
check('a refused switch goes back and says why', box(w, 'ON').checked === false && /CONFIG FILE IS LOCKED/.test(text(w)));

// ── Updates ───────────────────────────────────────────────────────────────
w = await boot({ ...opts, hash: '#settings/status/updates' });
await settle(w, 100);
check('the old updates address lands on status, which holds the update', active(w) === 'STATUS' && /INSTALLED0\.1\.524/.test(text(w)) && /READY0\.1\.525/.test(text(w)) && /9 OF 10 OK/.test(text(w)));
click(w, 'DOWNLOAD 0.1.525'); await settle(w, 100);
check('download stages the update, then offers the restart', calls(w, 'download_and_install_update').length === 1 && /READY TO INSTALL/.test(text(w)) && calls(w, 'relaunch_app').length === 0);
click(w, 'RESTART TO UPDATE'); await settle(w);
check('restart is a ticket that says proofs are running', /RESTART TO UPDATE/.test(float(w).textContent) && /PROOFS RUNNING6/.test(float(w).textContent) && calls(w, 'relaunch_app').length === 0);
await sign(w, 'RESTART');
check('the restart happens only on the press', calls(w, 'relaunch_app').length === 1);
w = await boot({ ...opts, hash: '#settings/status', fix: { check_for_update: { available: false, publishing: false, current_version: '0.1.525', latest_version: '0.1.525', url: 'u', target: 'darwin-aarch64' } } });
await settle(w, 100);
check('an up-to-date build offers no download and no proofs row', /UP TO DATE0\.1\.525CHECK AGAIN/.test(text(w)) && !find(w, 'DOWNLOAD 0.1.525') && !/PROOFS RUNNING/.test(text(w)));
w = await boot({ ...opts, hash: '#settings/status', fix: { check_for_update: () => { throw new Error('GitHub releases API returned 403'); } } });
await settle(w, 100);
check('a failed update check keeps the status table and the installed build, and shows the backend words', /GITHUB RELEASES API RETURNED 403/.test(text(w)) && /INSTALLED0\.1\.524/.test(text(w)) && /9 OF 10 OK/.test(text(w)), text(w));

// ── Settings ──────────────────────────────────────────────────────────────
const doorOf = (w, label) => ws(w).querySelector('[data-door="' + label + '"]');
w = await boot({ ...opts, hash: '#settings/settings' });
await settle(w, 150);
check('settings reads sound, engine, alerts and the desktop switches', /MUSIC40/.test(text(w)) && /EFFECTS80/.test(text(w)) && /RUNS ONGPU/.test(text(w)) && /AT ONCE12/.test(text(w)) && !box(w, 'WEB BOARD').checked && box(w, 'AGENT ACCESS').checked);
check('settings offers no way to the web board while it is off', !find(w, 'OPEN IN BROWSER') && !find(w, 'COPY LINK'));
box(w, 'WEB BOARD').click(); await settle(w, 150);
check('settings offers the web board in the browser once it is on', !!find(w, 'OPEN IN BROWSER') && !!find(w, 'COPY LINK') && !/token=/.test(text(w)));
click(w, 'OPEN IN BROWSER'); await settle(w, 60);
check('settings opens the web board through the app', /\/board\?token=/.test(String(last(w, 'open_url')?.url)));
box(w, 'WEB BOARD').click(); await settle(w, 150);
check('switching the web board off takes its links away', !box(w, 'WEB BOARD').checked && !find(w, 'OPEN IN BROWSER'));
check('an alert group that is partly on is shown as mixed', box(w, 'COMMS').indeterminate === true && box(w, 'RAIDS').checked && !box(w, 'POWER').checked);
check('W-19: protect my own is a reading and the way to where it is set, not a second switch', doorOf(w, 'PROTECT MY OWN').textContent === 'PROTECT MY OWNON' && doorOf(w, 'PROTECT MY OWN').getAttribute('href') === '#armada/orders/doctrine' && ![...ws(w).querySelectorAll('label')].some(l => l.textContent === 'PROTECT MY OWN') && calls(w, 'mcp_protect_set').length === 0);
{
  const more = [...ws(w).querySelectorAll('.sx-sec')].find(x => x.firstChild.textContent === 'MORE'), rows = [...more.querySelectorAll('[data-door]')];
  check('W-05: MORE is a list of the sub-screens, each a row with its state now', rows.map(r => r.textContent).join('|') === 'STRIPOFF · 0 READINGS|MENU BAR3 READINGS|WINDOWS2 LAYOUTS|PRICES2 ITEMS PRICED|SWITCHES3 OF 5 ON', rows.map(r => r.textContent).join('|'));
  check('W-05: every row opens its screen: no dead link, no bare underlined words', rows.every(r => r.tagName === 'A' && /^#settings\/settings\/(strip|menubar|windows|prices|automation)$/.test(r.getAttribute('href')) && r.classList.contains('bx') && !!r.querySelector('.icon-chevron-right')) && !more.querySelector('a:not(.bx)'));
  {
    /* REVIEW_2 L14. */
    const t = text(w), tell = [...ws(w).querySelectorAll('.sx-sec')].find(x => x.firstChild.textContent === 'TELL ME ABOUT'), every = tell.querySelector('[data-door="EVERY EVENT"]');
    check('L14: TELL ME ABOUT is on the screen once', (t.match(/TELL ME ABOUT/g) || []).length === 1, t);
    check('L14: its way in to every event is one row that says how many', every && every.textContent === 'EVERY EVENT2 EVENTS' && every.getAttribute('href') === '#settings/settings/routes' && tell.querySelectorAll('a[href="#settings/settings/routes"]').length === 1, every && every.textContent);
    check('L14: no ACCOUNTS button repeats the tab; backing up the identity is still one press away', ![...ws(w).querySelectorAll('.sui-screen-btn, button')].some(b => b.textContent.trim() === 'ACCOUNTS') && [...ws(w).querySelectorAll('a, button')].filter(b => b.textContent.trim() === 'BACK UP IDENTITY').length === 1 && [...w.document.querySelectorAll('.sui-screen-nav-item')].some(a => a.textContent === 'ACCOUNTS'));
  }
  for (const r of rows) { await go(w, r.getAttribute('href')); await settle(w, 80); check('W-05: ' + r.dataset.door + ' opens a screen with a way back', !!find(w, 'SETTINGS') || /STRIP OVER THE GAME/.test(text(w)), text(w).slice(0, 80)); }
  await go(w, '#settings/settings'); await settle(w, 120);
}
{
  /* A-07 + M-23: the text size is a radio group, reachable by a route the menu can name. */
  const group = ws(w).querySelector('[role="radiogroup"][aria-label="Text size"]'), radios = [...group.querySelectorAll('input[type="radio"]')];
  check('A-07: the text size is a real radio group with the chosen size checked', radios.length === w.Shell.textSizes.length && radios.filter(r => r.checked).length === 1 && group.querySelector('input:checked + .sui-radio-display + label').textContent === 'MEDIUM' && new Set(radios.map(r => r.name)).size === 1 && !group.querySelector('a'), group.textContent);
  [...group.querySelectorAll('label')].find(l => l.textContent === 'LARGE').click(); await settle(w, 120);
  const again = ws(w).querySelector('[role="radiogroup"][aria-label="Text size"]');
  check('A-07: choosing a size applies it and the group says so', w.document.documentElement.dataset.text === 'large' && w.localStorage.getItem('structs.console.text') === 'large' && again.querySelector('input:checked + .sui-radio-display + label').textContent === 'LARGE' && again.dataset.textSize === 'large');
  await go(w, '#settings/status'); await go(w, '#settings/settings/text/small'); await settle(w, 120);
  check('M-23: #settings/settings/text/<size> applies that size and lands on Settings', w.document.documentElement.dataset.text === 'small' && w.location.hash === '#settings/settings' && !!ws(w).querySelector('[role="radiogroup"][aria-label="Text size"] input:checked'));
  await go(w, '#settings/status'); await go(w, '#settings/settings/text/enormous'); await settle(w, 120);
  check('M-23: a size the shell does not have changes nothing', w.document.documentElement.dataset.text === 'small' && w.location.hash === '#settings/settings');
  w.Shell.textSizes.push('cinema');
  await go(w, '#settings/status'); await go(w, '#settings/settings/text'); await settle(w, 120);
  check('M-23: a size the shell adds is offered without a change here', [...ws(w).querySelectorAll('[role="radiogroup"] label')].map(l => l.textContent).join('|') === 'SMALL|MEDIUM|LARGE|PROJECTOR|CINEMA');
  w.Shell.textSizes.pop(); w.Shell.textSize('medium');
}
box(w, 'COMMS').click(); await settle(w, 100);
check('an alert group saves as a group', same(last(w, 'mcp_config_set'), set(['notify', { group: 'Comms', on: true }])) && box(w, 'COMMS').checked && !box(w, 'COMMS').indeterminate);
box(w, 'DESKTOP ALERTS').click(); await settle(w, 100);
check('the master alert switch saves alone', same(last(w, 'mcp_config_set'), set(['notify', { enabled: false }])));
w.__FIX__.mcp_config_set = () => { throw new Error('Config store is busy'); };
box(w, 'DESKTOP ALERTS').click(); await settle(w, 100);
check('a refused setting goes back and says why', !box(w, 'DESKTOP ALERTS').checked && /CONFIG STORE IS BUSY/.test(text(w)));
{
  /* The web board's own refusal of get_mcp_config (web_board.rs WEB_REFUSED), word for word. */
  const refusal = () => { throw new Error('Agent access is shown in the Structs desktop app: its settings hold the agent token.'); };
  let wb = await boot({ ...opts, hash: '#settings/settings', fix: { get_mcp_config: refusal } });
  await settle(wb, 100);
  const desk = [...ws(wb).querySelectorAll('.sx-sec')].find(x => x.firstChild.textContent === 'DESKTOP'), row = desk.querySelector('[data-elsewhere]');
  check('in a browser, agent access is one quiet row that says where it lives', !!row && row.textContent === 'AGENT ACCESSIN THE DESKTOP APP' && row.lastChild.classList.contains('sui-text-hint') && !row.querySelector('a'), desk.textContent);
  check('that row is no error and has no retry', !desk.querySelector('.sui-message-inline-alert') && !find(wb, 'TRY AGAIN', desk) && !/HOLD THE AGENT|TOKEN/.test(desk.textContent), desk.textContent);
  check('the other desktop switches are still there', !!box(wb, 'WEB BOARD', desk) && !!desk.querySelector('[data-door="PROTECT MY OWN"]'));
  await go(wb, '#settings/status/agents');
  check('the agent screen says the same, quietly', !!ws(wb).querySelector('[data-elsewhere]') && /AGENT ACCESSIN THE DESKTOP APP/.test(text(wb)) && !/HOLD THE AGENT/.test(text(wb)), text(wb).slice(0, 200));
  wb = await boot({ ...opts, hash: '#settings/settings', fix: { get_mcp_config: () => { throw new Error('Config store is locked'); } } });
  await settle(wb, 100);
  const desk2 = [...ws(wb).querySelectorAll('.sx-sec')].find(x => x.firstChild.textContent === 'DESKTOP');
  check('a real failure is still an error in the backend words with a retry', /CONFIG STORE IS LOCKED/.test(desk2.textContent) && !!find(wb, 'TRY AGAIN', desk2) && !desk2.querySelector('[data-elsewhere]'));
  wb = await boot({ ...opts, hash: '#settings/settings', fix: { get_mcp_config: refusal } });
  wb.__TAURI_INTERNALS__ = {};
  await go(wb, '#settings/status'); await go(wb, '#settings/settings');
  const desk3 = [...ws(wb).querySelectorAll('.sx-sec')].find(x => x.firstChild.textContent === 'DESKTOP');
  check('in the native window the same words are a real error', /AGENT ACCESS IS SHOWN/.test(desk3.textContent) && !!find(wb, 'TRY AGAIN', desk3) && !desk3.querySelector('[data-elsewhere]'), desk3.textContent);
}
w = await boot({ ...opts, hash: '#settings/settings', fix: { mcp_config_bundle: () => { throw new Error('Config unavailable'); } } });
await settle(w, 150);
check('one failed section does not blank the others', /CONFIG UNAVAILABLE/.test(text(w)) && /MUSIC40/.test(text(w)) && !!doorOf(w, 'PROTECT MY OWN'));
check('W-05: a state that could not be read says so and its row still opens the screen', doorOf(w, 'SWITCHES').textContent === 'SWITCHESNOT READ' && doorOf(w, 'SWITCHES').getAttribute('href') === '#settings/settings/automation' && doorOf(w, 'PRICES').textContent === 'PRICES2 ITEMS PRICED');
{
  /* X-11: seen from a browser, what lives in the desktop window is one quiet row: no sentence, no retry, no dead link. */
  const layouts = () => { throw new Error('Desktop layouts are available in the Structs desktop app.'); };
  const wb = await boot({ ...opts, hash: '#settings/settings', fix: { console_layouts_read: layouts } });
  await settle(wb, 150);
  const row = doorOf(wb, 'WINDOWS');
  check('X-11: on Settings, Windows says where it lives and is no link', row.textContent === 'WINDOWSIN THE DESKTOP APP' && !row.hasAttribute('href') && !row.querySelector('.icon-chevron-right'));
  await go(wb, '#settings/settings/windows'); await settle(wb, 100);
  check('X-11: the Windows screen is one quiet state row, no sentence and no TRY AGAIN', /WINDOW LAYOUTSIN THE DESKTOP APP/.test(text(wb)) && !find(wb, 'TRY AGAIN') && !ws(wb).querySelector('.sui-message-inline-alert') && !/ARE AVAILABLE/.test(text(wb)), text(wb));
  wb.__TAURI_INTERNALS__ = {};
  await go(wb, '#settings/status'); await go(wb, '#settings/settings/windows'); await settle(wb, 100);
  check('X-11: in the native window the same words are a real error with its retry', /DESKTOP LAYOUTS ARE AVAILABLE/.test(text(wb)) && !!find(wb, 'TRY AGAIN'));
}
{
  /* X-12: no read spins for ever. A read that never answers settles as a failure with a retry; one that the
     desktop window keeps is a quiet row. */
  const never = () => new Promise(() => {});
  for (const [hash, cmd, waiting] of [['#settings/status', 'check_for_update', 'CHECKING FOR AN UPDATE'], ['#settings/status/signing', 'mcp_tx_snapshot', 'READING THE QUEUE'], ['#settings/status', 'mcp_health', 'READING STATUS']]) {
    let hang = true;
    const base = (await boot({ ...opts, hash: '#settings/accounts' })).__FIX__[cmd];
    const st = await boot({ ...opts, hash: '#settings/accounts', fix: { [cmd]: a => (hang ? never() : typeof base === 'function' ? base(a) : JSON.parse(JSON.stringify(base))) } });
    st.__SX_PATIENCE__ = 0.01;
    await go(st, hash);
    const first = text(st);
    await settle(st, 320);
    check('X-12: ' + hash + ' that never answers stops reading and offers a retry', first.includes(waiting) && !text(st).includes(waiting) && /THE APP DID NOT ANSWER IN/.test(text(st)) && !!find(st, 'TRY AGAIN'), text(st));
    hang = false;
    click(st, 'TRY AGAIN'); await settle(st, 150);
    check('X-12: …and the retry reads it', !/DID NOT ANSWER/.test(text(st)) && !text(st).includes(waiting), text(st).slice(0, 160));
  }
  const ag = await boot({ ...opts, hash: '#settings/accounts', fix: { mcp_agent_tasks: never, mcp_feed_lines: never, get_mcp_config: never, mcp_config_bundle: never } });
  ag.__SX_PATIENCE__ = 0.01;
  await go(ag, '#settings/status/agents'); await settle(ag, 320);
  check('X-12: agent access with four reads that never answer is four failures with a retry each, not four spinners', !/READING (TASKS|ACTIVITY|ACCESS|WEB BOARD)/.test(text(ag)) && (text(ag).match(/DID NOT ANSWER/g) || []).length === 4 && [...ws(ag).querySelectorAll('a')].filter(a => a.textContent === 'TRY AGAIN').length === 4, text(ag));
  const refused = await boot({ ...opts, hash: '#settings/status', fix: { check_for_update: () => { throw new Error('Updates install in the Structs desktop app.'); } } });
  await settle(refused, 100);
  check('X-12: a read the desktop window keeps is a quiet row, not an error', /INSTALLED0\.1\.524UPDATESIN THE DESKTOP APP/.test(text(refused)) && !find(refused, 'TRY AGAIN') && !/DESKTOP APP\./.test(text(refused)) && ws(refused).querySelectorAll('.sui-message-inline-alert').length === 1, text(refused));
  const opt = await boot({ ...opts, hash: '#settings/accounts', fix: { updater_supported: never, mcp_work: never } });
  opt.__SX_PATIENCE__ = 0.01;
  await go(opt, '#settings/status'); await settle(opt, 320);
  check('X-12: the update box does not wait on the reads it can do without', /INSTALLED0\.1\.524/.test(text(opt)) && /READY0\.1\.525/.test(text(opt)) && !/CHECKING/.test(text(opt)), text(opt));
}
w = await boot({ ...opts, hash: '#settings/settings' });
for (const [old, tab] of [['interface', 'SETTINGS'], ['layouts', 'SETTINGS'], ['prices', 'SETTINGS'], ['desktop-alerts', 'SETTINGS'], ['automation', 'SETTINGS']]) { await go(w, '#settings/' + old); check('old route #settings/' + old + ' still lands', active(w) === tab); }

// routes
w = await boot({ ...opts, hash: '#settings/desktop-alerts' });
await settle(w, 150);
check('event routes list each event and where it is told', /RAID ON USALWAYSALWAYSONONALARM/.test(text(w)) && /POWER USED ≥ 90%ONALWAYS—OFF—/.test(text(w)), text(w));
check('events that always get through are named, on one line over the table', /2 EVENTSALWAYS GET THROUGH · RAID ON US/.test(text(w)), text(w));
check('X-20: the table is the last thing on the screen: nothing under it for a small window to cut', ws(w).lastElementChild.lastElementChild.classList.contains('sx-scroll-x') && !/TELL ME ABOUT.*TELL ME ABOUT/.test(text(w)) && ws(w).querySelectorAll('.sx-sec').length === 0, text(w));
check('a switch that is off is quiet, one that is on is solid: off is not drawn as a warning', !ws(w).querySelector('tbody .sui-mod-warning') && [...ws(w).querySelectorAll('tbody [role="switch"]')].every(a => a.getAttribute('aria-checked') === String(a.textContent === 'ON')));
click(w, 'Power used ≥ 90% · os · off'); await settle(w, 120);
check('a route saves the one edit with its before and after', same(last(w, 'mcp_notify_route_edit'), { row: 'power_used', edits: { os: { before: false, after: true } } }) && !!find(w, 'Power used ≥ 90% · os · on'));
w.__FIX__.mcp_notify_route_edit = () => { throw new Error('Rule changed elsewhere'); };
click(w, 'Raid on us · hud · on'); await settle(w, 100);
check('a refused route edit is shown', /RULE CHANGED ELSEWHERE/.test(text(w)));

// engine: set in Work, the old doors land there
w = await boot({ ...opts, hash: '#settings/settings' });
await settle(w, 120);
check('the engine reading links to Work', find(w, 'CHANGE', [...ws(w).querySelectorAll('.sx-sec')].find(n => /^HASH ENGINE/.test(n.textContent))).getAttribute('href') === '#cluster/engine');
for (const old of ['#settings/engine', '#settings/settings/engine']) { await go(w, '#settings'); await go(w, old); check('the old engine route ' + old + ' lands on Work\'s engine', w.location.hash === '#cluster/engine'); }

// status: a log bundle
w = await boot({ ...opts, hash: '#settings/status' });
await settle(w, 120);
click(w, 'SAVE A LOG BUNDLE'); await settle(w, 60);
check('saving a log bundle says where it went', calls(w, 'export_log_bundle').length === 1 && /SAVED · 23\.4 MB/.test(text(w)) && /structs-2026-12-11-log\.zip/i.test(text(w)));
check('T13: the path is written in its own case, whole', (x => x && !x.classList.contains('el') && x.classList.contains('sx-read') && !/STRUCTS-2026/.test(x.textContent))(ws(w).querySelector('[data-as-written]')), (ws(w).querySelector('[data-as-written]') || {}).textContent);
w = await boot({ ...opts, hash: '#settings/status', fix: { export_log_bundle: () => { throw new Error('disk is full'); } } });
await settle(w, 120);
click(w, 'SAVE A LOG BUNDLE'); await settle(w, 60);
check('a bundle that could not be saved says why', /DISK IS FULL/.test(text(w)));

// prices
w = await boot({ ...opts, hash: '#settings/prices' });
await settle(w, 120);
const pr = () => [...ws(w).querySelectorAll('tbody tr')].map(r => r.textContent);
check('X-10: priced items are rows; the unpriced are one row that counts them', pr().join('|') === 'ORE1αCHAIN|TANK12.5αSET BY YOU|NO α PRICE3 ITEMSSHOW', pr().join('|'));
check('X-10: the backend\'s sentence is printed nowhere', !/NO CHAIN PRICE|A BUILD COSTS|ONE REFINE TURNS|REFILLS/.test(text(w)), text(w));
check('X-10: a price is opened at once: there is no empty CHOOSE AN ITEM', !/CHOOSE AN ITEM/.test(text(w)) && /OREPRICE1αFROMCHAINSET BYTHE GAME/.test(text(w)) && !ws(w).querySelector('input'), text(w));
check('T-01: every price carries the Alpha mark, which keeps its case', [...ws(w).querySelectorAll('.sx-alpha')].length >= 3 && [...ws(w).querySelectorAll('.sx-a')].every(a => a.textContent === 'α'));
ws(w).querySelector('tr[data-fold]').click(); await settle(w);
check('X-10: the fold opens to the items with no price', pr().join('|') === 'ORE1αCHAIN|TANK12.5αSET BY YOU|NO α PRICE3 ITEMSHIDE|STARFIGHTER—SET ONE|ORE EXTRACTOR—SET ONE|CHARGE—' && ws(w).querySelector('tr[data-fold]').getAttribute('aria-expanded') === 'true', pr().join('|'));
ws(w).querySelectorAll('tbody tr')[3].click(); await settle(w);
const price = ws(w).querySelector('input[aria-label="Alpha for Starfighter"]');
check('an item with no price says so as a state', /STARFIGHTERNOWNO PRICE/.test(text(w)));
price.value = '-2'; click(w, 'SAVE'); await settle(w, 80);
check('a negative price never reaches the backend', /ENTER ZERO ALPHA OR MORE/.test(text(w)) && calls(w, 'mcp_board_prices_set').length === 0);
price.value = '125.5'; click(w, 'SAVE'); await settle(w, 150);
check('a price saves for its item and is read again', same(last(w, 'mcp_board_prices_set'), { item: 'struct:3', alpha: 125.5 }) && /STARFIGHTER125\.5αSET BY YOU/.test(text(w)) && /NO α PRICE2 ITEMS/.test(text(w)), text(w));
[...ws(w).querySelectorAll('tbody tr')].find(r => /^TANK/.test(r.textContent)).click(); await settle(w); click(w, 'CLEAR'); await settle(w, 150);
check('clear sends no price, not zero', same(last(w, 'mcp_board_prices_set'), { item: 'struct:4', alpha: null }));

// windows
w = await boot({ ...opts, hash: '#settings/layouts' });
await settle(w, 120);
check('windows lists saved layouts, the startup one and what is open', /SAVED · 2/.test(text(w)) && /WAR2 WINDOWSAT STARTUP/.test(text(w)) && /QUIET1 WINDOWSUSE AT STARTUP/.test(text(w)) && /OPEN NOW · 2/.test(text(w)) && /CONSOLE-1 · THISSETTINGS\/LAYOUTS/.test(text(w)));
click(w, 'USE AT STARTUP'); await settle(w, 120);
check('startup layout saves against the revision read', same(last(w, 'console_layout_startup'), { name: 'Quiet', expectedRevision: 7 }) && /QUIET1 WINDOWSAT STARTUP/.test(text(w)));
ws(w).querySelector('input[aria-label="Layout name"]').value = 'Night'; click(w, 'SAVE THESE WINDOWS'); await settle(w, 120);
check('saving keeps the windows that are open now', last(w, 'console_layout_save').layout.name === 'Night' && last(w, 'console_layout_save').layout.windows.length === 2 && last(w, 'console_layout_save').expectedRevision === 8 && last(w, 'console_layout_save').remove === false);
click(w, 'REMOVE'); await settle(w);
check('removing a layout is a ticket', /REMOVE A LAYOUT/.test(float(w).textContent) && calls(w, 'console_layout_save').length === 1);
await sign(w, 'REMOVE');
check('remove names the layout', last(w, 'console_layout_save').remove === true && !!last(w, 'console_layout_save').layout.name);

// automation: the switches no Order owns
w = await boot({ ...opts, hash: '#settings/automation' });
await settle(w, 150);
const sws = () => [...ws(w).querySelectorAll('[data-switch]')];
check('W-19: the switches an Order owns are not here: they are that Order\'s', sws().map(r => r.dataset.switch).join() === 'agent_ui,auto_counterattack,power_alert,auto_refine,auto_retreat_if_cmd_below' && !ws(w).querySelector('input[type="checkbox"]'), sws().map(r => r.dataset.switch).join());
check('W-19: each is named in plain words with its state and its setting', /AGENT PANELSONSWITCH OFF/.test(text(w)) && /COUNTERATTACKOFFSWITCH ON/.test(text(w)) && /POWER ALERTAT % 80ONSWITCH OFF/.test(text(w)) && /RETREAT A HURT COMMAND SHIPUNDER HP 4ON/.test(text(w)) && /SWITCHES · 3 OF 5 ON/.test(text(w)) && !/AUTO_|WATCHDOG|REBUILD LOSSES.*SWITCH/.test(text(w)), text(w));
check('W-19: the Orders that own the other two are linked, with their state', doorOf(w, 'REBUILD LOSSES').getAttribute('href') === '#armada/orders/rebuild_losses' && doorOf(w, 'REBUILD LOSSES').textContent === 'REBUILD LOSSESRUNNING' && doorOf(w, 'DAMAGE CONTROL').getAttribute('href') === '#armada/orders/damage_control' && doorOf(w, 'PROTECT MY OWN').getAttribute('href') === '#armada/orders/doctrine' && doorOf(w, 'ALL ORDERS').getAttribute('href') === '#armada/orders');
find(w, 'SWITCH ON', sws().find(r => r.dataset.switch === 'auto_counterattack')).click(); await settle(w);
check('W-19: a switch is changed through a ticket that says what it becomes', /SWITCH ONSWITCHCOUNTERATTACKNOWOFFBECOMESON/.test(float(w).textContent) && calls(w, 'mcp_config_set').length === 0, float(w).textContent);
await sign(w, 'SWITCH ON');
check('W-19: the verb saves that switch by name', same(last(w, 'mcp_config_set'), set(['policy', { name: 'auto_counterattack', enabled: true }])));
click(w, 'DONE', float(w)); await settle(w, 150);
check('W-19: …and the switches are read again', /COUNTERATTACKONSWITCH OFF/.test(text(w)) && /SWITCHES · 4 OF 5 ON/.test(text(w)), text(w));
find(w, 'SWITCH OFF', sws().find(r => r.dataset.switch === 'power_alert')).click(); await settle(w);
check('W-19: the ticket carries the switch\'s setting', /POWER ALERT/.test(float(w).textContent) && /AT %80/.test(float(w).textContent) && /BECOMESOFF/.test(float(w).textContent), float(w).textContent);
w.__FIX__.mcp_config_set = () => { throw new Error('Policy store is locked'); };
await sign(w, 'SWITCH OFF');
check('W-19: a refused switch stays on the ticket in the backend words', /POLICY STORE IS LOCKED/.test(float(w).textContent));

// ── The strip over the game ───────────────────────────────────────────────
w = await boot({ ...opts, hash: '#settings/settings/strip' });
await settle(w, 80);
check('the strip is off and empty by default, with a starter set offered', same(w.HudStrip.read(), { on: false, top: true, names: false, items: [] }) && /NOTHING ON THE STRIP YET/.test(text(w)) && !!find(w, 'USE THE STARTER SET') && w.localStorage.getItem('structs.hud.strip') === null);
const ids = w.HudStrip.catalogue.map(r => r.id);
check('every reading in the catalogue can be added', ids.length === 18 && ws(w).querySelectorAll('[aria-label^="Add "]').length === 18);
check('the built-in list has the ids the game window draws', ['orders_blocked', 'needs_you', 'ore', 'cpu', 'hash_rate'].every(id => ids.includes(id)) && !['gpu', 'blocked', 'needs', 'ore_held'].some(id => ids.includes(id)));
click(w, 'USE THE STARTER SET'); await settle(w);
let strip = JSON.parse(w.localStorage.getItem('structs.hud.strip'));
check('the starter set fills the strip without turning it on', strip.on === false && strip.items.length === 7 && strip.items[1].id === 'power_used' && strip.items[1].amberOver === 90 && /ON THE STRIP · 7/.test(text(w)) && /AMBER 90% · RED 98%/.test(text(w)));
box(w, 'SHOW IT').click(); await settle(w); box(w, 'AT THE BOTTOM').click(); await settle(w); box(w, 'SHOW NAMES').click(); await settle(w);
strip = w.HudStrip.read();
check('show it, names and position save on change', strip.on === true && strip.top === false && strip.names === true);
click(w, 'Add HASH RATE'); await settle(w);
box(w, 'AMBER RULE').click(); await settle(w);
strip = w.HudStrip.read();
check('a reading is added last and takes an amber rule', strip.items.at(-1).id === 'hash_rate' && strip.items.at(-1).amberOver === 10 && /HASH RATE/.test(text(w)) && /OPENSCLUSTER/.test(text(w)));
click(w, 'Move HASH RATE earlier'); await settle(w); click(w, 'Take REPLICANTS off the strip'); await settle(w);
strip = w.HudStrip.read();
check('order and removal are saved', strip.items.length === 7 && strip.items[0].id === 'power_used' && strip.items.at(-2).id === 'hash_rate');
ws(w).querySelector('[data-reading="messages"]').click(); await settle(w);
check('a count reading can be shown only when it is not zero', box(w, 'ONLY WHEN NOT ZERO').checked);
w.HudStrip.write({ on: true, items: [{ id: 'nope' }, { id: 'alpha', amberOver: 'x' }, { id: 'alpha' }] });
check('the stored strip is cleaned on read', same(w.HudStrip.read(), { on: true, top: true, names: false, items: [{ id: 'alpha' }] }));
w.localStorage.setItem('structs.hud.strip', JSON.stringify({ on: true, items: [{ id: 'blocked', amberOver: 0 }, { id: 'gpu', amberOver: 90 }, { id: 'needs' }, { id: 'ore_held' }] }));
check('readings saved under older names are kept under the game window\'s ids, and one it cannot draw is dropped', same(w.HudStrip.read().items, [{ id: 'orders_blocked', amberOver: 0 }, { id: 'needs_you' }, { id: 'ore' }]));
// The game window publishes what it can draw; this screen lists exactly that.
w.localStorage.setItem('structs.hud.strip.catalogue', JSON.stringify([
  { id: 'alpha', label: 'Alpha', icon: 'sui-icon sui-icon-alpha-matter', unit: 'count', route: 'energy', room: 'Energy', suggest: null },
  { id: 'tide', label: 'Tide level', icon: 'sui-icon sui-icon-md icon-signal-jam', unit: 'percent', route: null, room: 'Menu', suggest: { amberOver: 70 } },
  { id: 'Bad Id', label: 'x' }, { label: 'no id' }]));
w.HudStrip.write({ on: true, items: [{ id: 'alpha' }, { id: 'cpu' }] });
await go(w, '#settings/settings'); await go(w, '#settings/settings/strip');
check('with the game window\'s list present, the screen lists exactly that list', same(w.HudStrip.catalogue.map(r => r.id), ['alpha', 'tide']) && same(w.HudStrip.read().items, [{ id: 'alpha' }]) && ws(w).querySelectorAll('[aria-label^="Add "]').length === 1 && !!ws(w).querySelector('[aria-label="Add TIDE LEVEL"]'));
click(w, 'Add TIDE LEVEL'); await settle(w); box(w, 'AMBER RULE').click(); await settle(w);
check('a rule starts at the value the game window suggests', w.HudStrip.read().items.at(-1).amberOver === 70 && /OPENSMENU/.test(text(w)) && /AMBER 70%/.test(text(w)));
w.localStorage.removeItem('structs.hud.strip.catalogue');
w.HudStrip.write({ on: true, items: [{ id: 'alpha' }] });
await go(w, '#settings/settings/strip');
click(w, 'START OVER'); await settle(w);
check('starting over is a ticket', /START THE STRIP OVER/.test(float(w).textContent) && w.HudStrip.read().items.length === 1);
await sign(w, 'START OVER');
check('starting over clears the strip and turns it off', same(w.HudStrip.read(), { on: false, top: true, names: false, items: [] }));

// ── The menu-bar menu ─────────────────────────────────────────────────────
w = await boot({ ...opts, hash: '#settings/settings' });
await settle(w, 150);
check('settings links the menu-bar builder beside the strip', doorOf(w, 'MENU BAR')?.getAttribute('href') === '#settings/settings/menubar' && doorOf(w, 'STRIP')?.getAttribute('href') === '#settings/settings/strip');
w = await boot({ ...opts, hash: '#settings/settings/menubar' });
await settle(w, 80);
const trayRows = () => [...ws(w).querySelectorAll('[data-reading]')].map(n => n.dataset.reading);
const traySaved = () => last(w, 'mcp_config_set');
check('the menu-bar builder reads the catalogue and the settings from the app', calls(w, 'mcp_tray_catalogue').length >= 1 && active(w) === 'SETTINGS' && /MENU BAR/.test(text(w)));
check('a player who changed nothing sees today\'s menu: the day\'s alpha as the title, three readings, rooms and maps on', same(trayRows(), ['power_used', 'replicants', 'cluster']) && /IN THE MENU · 3/.test(text(w))
  && box(w, 'ALPHA TODAY').checked && !box(w, 'ICON ONLY').checked && box(w, 'CONSOLE SCREENS').checked && box(w, 'MAPS').checked);
check('every reading the app can draw may be the title; the two with their own row are not offered as rows', ws(w).querySelectorAll('input[name="menubar-title"]').length === 16
  && ws(w).querySelectorAll('[aria-label^="Add "]').length === 10 && !find(w, 'Add MESSAGES') && !find(w, 'Add NEEDS YOU') && !!box(w, 'MESSAGES') && !!box(w, 'NEEDS YOU'));
check('a row says which screen it opens', /POWER USED\s*ENERGY · POWER/.test(ws(w).querySelector('[data-reading="power_used"]').textContent) && ws(w).querySelector('[data-reading="cluster"]').title === 'In sync or on your own, and with whom');
click(w, 'Add HASH RATE'); await settle(w, 80);
check('a reading is added last, saved at once and read again', same(traySaved(), set(['tray', { items: ['power_used', 'replicants', 'cluster', 'hash_rate'] }])) && same(trayRows(), ['power_used', 'replicants', 'cluster', 'hash_rate']) && calls(w, 'mcp_tray_catalogue').length >= 4 && !find(w, 'Add HASH RATE'));
click(w, 'Move HASH RATE earlier'); await settle(w, 80);
check('moving a reading saves the new order', same(traySaved(), set(['tray', { items: ['power_used', 'replicants', 'hash_rate', 'cluster'] }])) && same(trayRows(), ['power_used', 'replicants', 'hash_rate', 'cluster']));
click(w, 'Move HASH RATE later'); await settle(w, 80); click(w, 'Take REPLICANTS off the menu'); await settle(w, 80);
check('later and removal save too', same(trayRows(), ['power_used', 'cluster', 'hash_rate']) && same(w.__SYS__.tray.items, ['power_used', 'cluster', 'hash_rate']) && !!find(w, 'Add REPLICANTS'));
{ const n = calls(w, 'mcp_config_set').length; click(w, 'Move POWER USED earlier'); await settle(w, 40); check('the first row has nowhere earlier to go', calls(w, 'mcp_config_set').length === n); }
box(w, 'ICON ONLY').click(); await settle(w, 80);
check('the title can be none: the icon alone', same(traySaved(), set(['tray', { title: 'none' }])) && box(w, 'ICON ONLY').checked && w.__SYS__.tray.title === 'none');
box(w, 'NEEDS YOU').click(); await settle(w, 80);
check('…or any one reading', same(traySaved(), set(['tray', { title: 'needs_you' }])) && box(w, 'NEEDS YOU').checked && !box(w, 'ICON ONLY').checked);
box(w, 'CONSOLE SCREENS').click(); await settle(w, 80); box(w, 'MAPS').click(); await settle(w, 80);
check('the rooms submenu and the maps switch off on change', same(w.__SYS__.tray, { title: 'needs_you', items: ['power_used', 'cluster', 'hash_rate'], rooms: false, maps: false }) && !box(w, 'CONSOLE SCREENS').checked && !box(w, 'MAPS').checked);
{
  // A write in flight: nothing else is sent until it answers.
  let release; const real = w.__FIX__.mcp_config_set;
  w.__FIX__.mcp_config_set = a => new Promise(res => { release = () => res(real(a)); });
  const n = calls(w, 'mcp_config_set').length;
  click(w, 'Add BLOCK'); await settle(w, 30);
  click(w, 'Add ORE HELD'); box(w, 'CONSOLE SCREENS').click(); await settle(w, 30);
  check('a save in flight says so and holds every other change', calls(w, 'mcp_config_set').length === n + 1 && /SAVING/.test(text(w)) && ws(w).querySelector('[aria-busy="true"]') !== null);
  release(); await settle(w, 80);
  check('…and the screen is read again when it lands', same(trayRows(), ['power_used', 'cluster', 'hash_rate', 'block']) && !/SAVING/.test(text(w)) && !box(w, 'CONSOLE SCREENS').checked);
  w.__FIX__.mcp_config_set = real;
}
for (const id of ['Add ORE HELD', 'Add PROOFS WAITING', 'Add ALPHA HELD', 'Add HEADROOM']) { click(w, id); await settle(w, 80); }
click(w, 'Add REPLICANTS'); await settle(w, 80);
check('a refusal is shown in the app\'s words and nothing changes', /THE MENU HOLDS 8 READINGS AT MOST/.test(text(w)) && trayRows().length === 8 && w.__SYS__.tray.items.length === 8 && !!find(w, 'Add REPLICANTS'));
w.__FIX__.mcp_config_set = () => { throw new Error('Menu bar settings unavailable'); };
box(w, 'MAPS').click(); await settle(w, 80);
check('a switch that could not be saved goes back', !box(w, 'MAPS').checked && /MENU BAR SETTINGS UNAVAILABLE/.test(text(w)) && w.__SYS__.tray.maps === false);
w = await boot({ ...opts, hash: '#settings/settings/menubar', fix: { mcp_tray_catalogue: () => { throw new Error('Tray is not installed'); } } });
await settle(w, 80);
check('a menu-bar read that fails says why and offers a retry', /TRAY IS NOT INSTALLED/.test(text(w)) && ws(w).querySelectorAll('[data-reading]').length === 0);
w = await boot({ ...opts, hash: '#settings/settings/menubar', fix: { mcp_tray_catalogue: { catalogue: [{ id: 'block', label: 'Block', shows: '', route: 'settings/status', room: 'System', menu: true }, { id: 'Bad Id', label: 'x' }, { id: 'tide', label: 'Tide', route: null, room: 'Menu', menu: true }], settings: { title: 'gone', items: ['gone'], rooms: true, maps: false } } } });
await settle(w, 80);
check('the screen lists exactly what the app says it can draw, and an empty menu says so', ws(w).querySelectorAll('input[name="menubar-title"]').length === 3 && ws(w).querySelectorAll('[aria-label^="Add "]').length === 2 && /NO READINGS IN THE MENU/.test(text(w)) && box(w, 'ICON ONLY').checked && /TIDE/.test(text(w)));
check('the menu-bar builder writes no markup from strings', !/innerHTML|insertAdjacentHTML|outerHTML|document\.write/.test((await import('node:fs')).readFileSync('frontend/console/room-system.js', 'utf8')));

// ── Sound ─────────────────────────────────────────────────────────────────
w = await boot({ ...opts, hash: '#settings/sound' });
await settle(w, 120);
const chipOn = () => ws(w).querySelector('.sx-chip[aria-pressed="true"]').textContent;
check('L-08: sound opens on every sound, with the filter on screen saying how many each keeps', /^ALL · \d+$/.test(chipOn()) && Number(chipOn().slice(6)) > 100 && !!find(w, 'WITH A FILE OR A SETTING · 3') && ws(w).querySelectorAll('tbody tr').length === 10 && new RegExp('1–10 OF ' + chipOn().slice(6)).test(text(w)) && /PAGE 1 OF \d+/.test(text(w)), text(w).slice(0, 200));
click(w, 'WITH A FILE OR A SETTING · 3'); await settle(w);
check('sound lists the cues that have a file, with volume and state', chipOn() === 'WITH A FILE OR A SETTING · 3' && ws(w).querySelectorAll('tbody tr').length === 3 && /KLAXON\.WAV/.test(text(w)) && /CLICK\.WAV.*OFF/.test(text(w)) && /LOST\.MP3/.test(text(w)) && /1–3 OF 3/.test(text(w)));
check('the mix is read', /MASTER100/.test(text(w)) && /MUSIC40/.test(text(w)) && /EFFECTS80/.test(text(w)) && !box(w, 'MUTE').checked);
click(w, 'MUSIC up'); await settle(w, 120);
check('a volume saves as a fraction and is read again', same(last(w, 'sound_config_set'), { patch: { music_volume: 0.5 } }) && /MUSIC50/.test(text(w)));
box(w, 'MUTE').click(); await settle(w, 120);
check('mute saves on change', same(last(w, 'sound_config_set'), { patch: { muted: true } }) && box(w, 'MUTE').checked);
click(w, [...ws(w).querySelectorAll('.sx-chip')].find(c => /^ALL · /.test(c.textContent)).textContent); await settle(w);
check('all sounds shows the whole catalogue in pages', /PAGE 1 OF \d+/.test(text(w)) && ws(w).querySelectorAll('tbody tr').length === 10);
{
  const long = await boot({ ...opts, hash: '#settings/sound', fix: { sound_config_get: { version: 1, master_volume: 1, music_volume: 0.7, sfx_volume: 1, muted: false, trace: false, mounts: { 'music.ambient': { files: [] }, 'ui.stage.arm.attack_primary_weapon': { files: [{ mtime_ms: 1, name: 'structs - planet vulnerable - 20260623.mp3', ok: true, size: 66256 }] } } } } });
  await settle(long, 120);
  click(long, 'WITH A FILE OR A SETTING · 2'); await settle(long);
  const name = [...ws(long).querySelectorAll('tbody .sui-text-label')].find(x => /PLANET VULNERABLE/.test(x.textContent));
  check('L-08: a file name is read whole: it wraps, it is not cut to its first word', name.textContent === 'STRUCTS - PLANET VULNERABLE - 20260623.MP3' && name.style.whiteSpace === 'normal' && !name.classList.contains('el') && !name.style.maxWidth);
}
ws(w).querySelectorAll('tbody tr')[0].click(); await settle(w, 120);
check('a cue opens on its own route', /^#settings\/sound\/cue\//.test(w.location.hash) && active(w) === 'SOUND');
await go(w, '#settings/sound/cue/ui.press'); await settle(w, 80);
check('a cue shows its files and state', /CLICK\.WAVREADY/.test(text(w)) && !box(w, 'ON').checked && /VOLUME30/.test(text(w)));
box(w, 'ON').click(); await settle(w, 120);
check('a cue switch saves for that cue', same(last(w, 'sound_mount_set'), { id: 'ui.press', patch: { enabled: true } }) && box(w, 'ON').checked);
click(w, 'CHOOSE A FILE'); await settle(w, 120);
check('choosing a file adds to the cue', same(last(w, 'sound_pick_file'), { id: 'ui.press', replace: null }) && /NEW\.WAVREADY/.test(text(w)));
click(w, 'RESET'); await settle(w);
check('resetting a cue is a ticket', /RESET A SOUND/.test(float(w).textContent) && calls(w, 'sound_mount_delete').length === 0);
await sign(w, 'RESET');
check('reset names the cue', same(last(w, 'sound_mount_delete'), { id: 'ui.press' }));
w = await boot({ ...opts, hash: '#settings/sound', fix: { sound_config_get: { version: 1, master_volume: 1, music_volume: 1, sfx_volume: 1, muted: false, mounts: {} } } });
await settle(w, 100);
click(w, 'WITH A FILE OR A SETTING · 0'); await settle(w);
check('with no sounds set the list says so', /NO SOUND HAS A FILE YET/.test(text(w)));

// ── Accounts ──────────────────────────────────────────────────────────────
w = await boot({ ...opts, hash: '#settings/accounts' });
await settle(w, 150);
check('accounts shows who is playing, the replicants and the guild connections', /YOU 1-194ORBITAL HYDROPLAYING/.test(text(w)) && /2 REPLICANTS/.test(text(w)) && /GUILD CONNECTIONS · 2/.test(text(w)) && /ORBITAL HYDRO · OHIN USE/.test(text(w)) && /NORTH RING · NR0-7/.test(text(w)));
{
  /* T3: an account answer with no guild name (the live shape) still names the guild; the id stays on the title. */
  const acct = { ...w.__FIX__.desktop_account_context, guild_name: null };
  const byConn = await boot({ ...opts, hash: '#settings/accounts', fix: { desktop_account_context: acct } }); await settle(byConn, 60);
  const lbl = [...byConn.document.querySelectorAll('#workspace .sui-text-label')].find(n => n.title === '0-1');
  check('T3 accounts: the guild is named from the saved connection when the account has no name for it', /YOU 1-194ORBITAL HYDROPLAYING/.test(text(byConn)) && !!lbl && lbl.textContent === 'ORBITAL HYDRO', text(byConn).slice(0, 200));
  const byCard = await boot({ ...opts, hash: '#settings/status', fix: { desktop_account_context: { ...acct, guild_id: '0-44' }, matrix_refs: a => ({ refs: a.ids.map(id => ({ id, kind: 'guild', title: 'Cinder Works', subtitle: '[CW]' })) }) } }); await settle(byCard, 60);
  check('T3 status: a guild with no saved connection is named from its card', /GUILDCINDER WORKS/.test(text(byCard)) && JSON.stringify(calls(byCard, 'matrix_refs')[0].args) === '{"ids":["0-44"]}' && !/GUILD0-44/.test(text(byCard)), text(byCard).slice(0, 300));
  const none = await boot({ ...opts, hash: '#settings/status', fix: { desktop_account_context: { ...acct, guild_id: '0-44' }, matrix_refs: () => ({ refs: [] }) } }); await settle(none, 60);
  check('T3 status: a guild nothing names shows its id', /GUILD0-44/.test(text(none)));
}
check('the address is shortened, never the key', /STRUCTS1…LLET/.test(text(w)));
click(w, 'BACK UP NOW'); await settle(w);
check('identity backup is a ticket with a clear verb', /BACK UP IDENTITY/.test(float(w).textContent) && !!find(w, 'SAVE KEY FILE', float(w)) && calls(w, 'desktop_account_export').length === 0);
await sign(w, 'SAVE KEY FILE');
check('the backup names the player', same(last(w, 'desktop_account_export'), { playerId: '1-194' }) && /SAVED TO DOWNLOADS/.test(float(w).textContent));
click(w, 'DONE', float(w)); await settle(w);
click(w, 'OTHER DEVICES'); await settle(w, 80);
check('other devices opens in the game window', same(last(w, 'desktop_account_open'), { section: 'devices' }) && /OPENED IN THE GAME WINDOW/.test(text(w)));
w = await boot({ ...opts, hash: '#settings/accounts', fix: { desktop_account_export: () => { throw new Error('Export account keys from Console'); } } });
await settle(w, 150);
click(w, 'BACK UP NOW'); await settle(w); await sign(w, 'SAVE KEY FILE');
check('a refused backup stays on the ticket in the backend words', /EXPORT ACCOUNT KEYS FROM CONSOLE/.test(float(w).textContent));
w = await boot({ ...opts, hash: '#settings/accounts', fix: { desktop_account_context: { player_id: null, name: null, guild_id: null } } });
await settle(w, 100);
check('with nobody signed in accounts says so', /NO PLAYER SIGNED IN/.test(text(w)) && !find(w, 'BACK UP NOW'));

// ── Round 3 (2026-12-14) ───────────────────────────────────────────────────────────────────────────────
{
  const h3 = JSON.parse(JSON.stringify(w.__FIX__.mcp_health)), v3 = h3.verdict;
  let reads = 0, late = false;
  const launch = () => v3.parts.map(p => (p.key === 'clock' ? { ...p, state: 'ok', word: 'OK', words: late ? ['block 4,203,259'] : ['no block yet', 'no sync yet'] } : p.key === 'sensor' ? { ...p, state: 'ok', word: 'OK', words: late ? ['last frame 0 s ago'] : ['no frame yet'] } : { ...p, state: 'ok', word: 'OK' }));
  const s3 = await boot({ ...opts, hash: '#settings/status', fix: { mcp_health: () => { reads++; return { ...h3, verdict: { ...v3, verdict: 'ok', word: 'OK', line: '', parts: launch(), ok_of: v3.parts.length + ' of ' + v3.parts.length + ' OK' } }; } } });
  await settle(s3, 120);
  const n3 = v3.parts.length, pills = () => [...ws(s3).querySelectorAll('tbody tr')].map(tr => tr.cells[0].textContent + ':' + tr.cells[1].textContent);
  if (v3.parts.some(p => p.key === 'clock') && v3.parts.some(p => p.key === 'sensor')) {
    check('R3 Fix 6: a part with no reading yet says WAITING, never OK, and is not counted among the OK', pills().filter(x => /:WAITING$/.test(x)).length === 2 && new RegExp((n3 - 2) + ' OF ' + n3 + ' OK · 2 WAITING').test(text(s3)) && !/NO BLOCK YET[^A-Z]*OK/.test(text(s3)), pills().join(' ') + ' ‖ ' + text(s3).slice(0, 120));
  } else check('R3 Fix 6: (fixture has no clock/sensor part)', false, v3.parts.map(p => p.key).join());
  check('R3 Fix 6: the page reads itself again on an interval while it is on show', /const STATUS_EVERY_MS = 15000;/.test(read3('frontend/console/room-system.js')) && /setInterval\(\(\) => \{ if \(ctx\.alive\(\) && !document\.hidden/.test(read3('frontend/console/room-system.js')) && /ctx\.cleanup\(\(\) => clearInterval\(tick\)\)/.test(read3('frontend/console/room-system.js')));
  const before = reads; late = true;
  s3.Shell.go('#settings/status'); await settle(s3, 200);
  check('R3 Fix 6: read again, the launch readings are gone', reads > before && !/WAITING/.test(pills().join(' ')) && /BLOCK 4,203,259/.test(text(s3)) && new RegExp(n3 + ' OF ' + n3 + ' OK').test(text(s3)), text(s3).slice(0, 200));
  await go(s3, '#settings/status/agents'); await settle(s3, 150);
  check('R3 T5: the agent access page prints no address', !/127\.0\.0\.1|:8420|\bAT \d/.test(text(s3)), text(s3).slice(0, 300));
}

done();
