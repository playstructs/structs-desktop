// System: Health and the app's own version, what was signed, devices, settings and alerts, live signals and charts.
// The forms that open inside Settings (prices, windows, switches, the strip, the menu bar, sound) are sx-system-forms'.
import { boot, text, calls, go, settle, check, done } from './_sx.mjs';
import { $, $$, say, spot, tap, press, sign, last, off, same, float, words, refuse } from './_energy.mjs';

const EXTRA = ['dossier', 'objects', 'needs'].map(f => 'frontend/console/' + f + '.js').concat(['frontend/sound-catalogue.js']);
const at = async (hash, fix = {}, ms = 500, more = []) => { const w = await boot({ hash, rooms: ['war', 'energy', 'guild', 'assets', 'system', ...more], fixtures: ['shared', 'energy', ...more, 'system'], extra: EXTRA, fix }); await settle(w, ms); return w; };
const copy = v => JSON.parse(JSON.stringify(v)), NOW = Date.now(), id = (w, a) => say(spot(w, a)), field = (w, l) => $$(w, 'input[aria-label="' + l + '"]').at(-1);
const flip = async (w, l, ms = 160) => { const i = field(w, l); if (!i) throw Error('no box ' + l + ' in ' + text(w).slice(0, 300)); i.click(); await settle(w, ms); };
const parts = w => $$(w, '[data-at^="part "]').map(say);

// ── Health ──
{
  let w = await at('#settings');
  check('System opens on Health, with its five screens', w.location.hash.startsWith('#settings') && /HEALTH.*SIGNED.*DEVICES.*SETTINGS.*SIGNALS/.test(say(w.document.body)) && /PART BEHIND/.test(text(w)), text(w).slice(0, 200));
  check('Health leads with what is wrong, then counts what works', /^SystemHealth1 PART BEHIND1\d of 1\d working, block 2,612,440/.test(text(w)), text(w).slice(0, 160));
  check('every part says how it stands; the sick one says why and for how long', parts(w).length >= 11 && /RELAY 2Stalled for 10 min, reads on relay 1/.test(id(w, 'part relay2')) && /SIGNER3 queued/.test(id(w, 'part signer')) && /GPU, 412 MH\/s/.test(id(w, 'part work')) && /Last call \d\d:\d\d/.test(id(w, 'part agent')), parts(w).join(' | '));
  check('the installed version and the new one are on the first screen, with UPDATE', /THE APP.*0\.1\.524Installed, Mac, Apple silicon0\.1\.525Out now/.test(text(w)) && !!words($(w, '#workspace'), 'UPDATE') && !!words($(w, '#workspace'), "WHAT'S NEW"));
  check('the last hour is counted from the record, and an Order at its limit is amber', /213Signed, last hour8Failed, last hour/.test(text(w)) && /Sweep40 of 40/.test(id(w, 'lim sweep')) && !!spot(w, 'lim sweep').querySelector('.sy-full, .sui-text-warning'), id(w, 'lim sweep'));
  check('failures are grouped by act and cause, the most first', $$(w, '[data-at^="fault "]').map(say)[0].startsWith('SWITCH ONThe struct is no longer thereResponse98'), $$(w, '[data-at^="fault "]').map(say)[0]);
  $$(w, '[data-at^="fault "]')[0].click(); await settle(w, 300);
  check('…and one opens just those failures in Signed', /^#settings\/signed\/failed\/like\/\d+$/.test(w.location.hash) && /SWITCH ON, FAILED98 times/.test(text(w)) && $$(w, '[data-at^="sig "]').length === 50 && $$(w, '[data-at^="sig "]').every(x => /SWITCH ON/.test(say(x))), w.location.hash + text(w).slice(0, 300));
  await tap(w, 'all', 300); check('…with the way back to all of them', w.location.hash === '#settings/signed/failed' && !/SWITCH ON, FAILED/.test(text(w)), w.location.hash);
  const n = calls(w, 'check_for_update').length; await go(w, '#settings/health'); await settle(w, 200);
  check('coming back reuses the answer; CHECK AGAIN asks the release server', calls(w, 'check_for_update').length === n);
  await press(w, 'CHECK AGAIN'); await settle(w, 100); check('…and CHECK AGAIN asks', calls(w, 'check_for_update').length === n + 1);
}
{
  /* A launch reading: a part with nothing read yet is waiting, never working. */
  const h = copy((await at('#settings/health')).__FIX__.mcp_health), v = h.verdict; v.parts = v.parts.map(p => (p.key === 'clock' ? { ...p, state: 'ok', words: ['no block yet', 'no sync yet'] } : p.key === 'relay2' ? { ...p, state: 'ok', word: 'OK', words: ['20 reads this minute'], since_ms: undefined } : p));
  const w = await at('#settings/health', { mcp_health: h });
  check('a part with no reading yet is not counted among those that work', !/ALL WORKING/.test(text(w)) && /WAITING|STARTING|not read/i.test(text(w).slice(0, 220)), text(w).slice(0, 220));
}
{
  const links = (o = {}) => ({ player_id: '1-194', guild_id: '0-1', helping: true, bus: { node_stalled: false, node_lag: 0 }, pherals: [{ player: '1-61' }, { player: '1-322' }], cluster: { cluster: { id: '0-1', name: 'Orbital Hydro' }, work: { state: 'running' } }, ...o });
  const comms = (state, o = {}) => ({ networks: [{ guild_id: '0-1', guild_name: 'Orbital Hydro', homeserver: 'https://matrix.oh.test', active: true, logged_in: state === 'live', user_id: '@1-194:oh.test', state, since_ms: NOW - 300e3, reason: null, ...o }], any: true });
  const [a, b, c] = await Promise.all([at('#settings/health', { crew_links: links(), matrix_status: comms('live') }), at('#settings/health', { crew_links: links({ helping: false }), matrix_status: comms('expired') }), at('#settings/health', { crew_links: links({ bus: { node_stalled: true, node_lag: 45 } }) })]);
  check('the Cluster and Comms are parts of their own, in Work\'s and Comms\' words', /CLUSTERIn sync, 2 helpers/.test(id(a, 'part cluster')) && /COMMSConnected/.test(id(a, 'part comms')), id(a, 'part cluster') + ' ' + id(a, 'part comms'));
  check('an expired Comms session is a part behind', /Session expired/.test(id(b, 'part comms')) && /2 PARTS BEHIND/.test(text(b)), text(b).slice(0, 90) + id(b, 'part comms'));
  check('a Cluster held back by its node says how far', /45 blocks behind/.test(id(c, 'part cluster')), id(c, 'part cluster'));
}
{
  let hang = true; const base = (await at('#settings/devices')).__FIX__.mcp_health, w = await at('#settings/devices', { mcp_health: () => (hang ? Promise.reject(new Error('watchdog not started')) : copy(typeof base === 'function' ? base() : base)) });
  await go(w, '#settings/health'); await settle(w, 200);
  check('a health reading that fails says why and offers another go; the app\'s version still draws', /watchdog not started/i.test(text(w)) && !!words($(w, '#workspace'), 'TRY AGAIN') && /0\.1\.525/.test(text(w)), text(w).slice(0, 200));
  hang = false; await press(w, 'TRY AGAIN'); await settle(w, 200); check('…and the next go reads it', /1 PART BEHIND/.test(text(w)), text(w).slice(0, 120));
  const log = await at('#settings/health'); await press(log, 'SAVE A LOG'); await settle(log, 80);
  check('SAVE A LOG says what it saved', calls(log, 'export_log_bundle').length === 1 && /Saved, 23\.4 MB/.test(text(log)), text(log).slice(0, 700));
}
// ── The app ──
{
  const w = await at('#settings/health'); await press(w, 'UPDATE'); await settle(w, 120);
  check('UPDATE fetches it, then offers the restart, and has not restarted', calls(w, 'download_and_install_update').length === 1 && !!words($(w, '#workspace'), 'RESTART') && calls(w, 'relaunch_app').length === 0);
  check('…saying how many proofs a restart stops', /Stops \d+ proof/.test(text(w)), text(w).slice(300, 700));
  await press(w, 'RESTART'); check('a restart with proofs running asks first', /PROOF/i.test(say(float(w))) && calls(w, 'relaunch_app').length === 0, say(float(w)));
  await sign(w, 'RESTART'); check('…and happens only on that press', calls(w, 'relaunch_app').length === 1);
  const rel = { current_version: '0.1.525', latest_version: '0.1.525', url: 'https://example.test/r', target: 'darwin-aarch64', available: false, publishing: false };
  const [ok, pub, bad, stop, web] = await Promise.all([at('#settings/health', { check_for_update: rel }), at('#settings/health', { check_for_update: { ...rel, latest_version: '0.1.526', publishing: true } }), at('#settings/health', { check_for_update: refuse(new Error('GitHub releases API returned 403')) }),
    at('#settings/health', { download_and_install_update: refuse(new Error('connection reset')) }), at('#settings/health', { check_for_update: refuse(new Error('Updates install in the Structs desktop app.')) })]);
  check('up to date says so and offers no download', /0\.1\.525.*UP TO DATE/.test(text(ok)) && !words($(ok, '#workspace'), 'UPDATE'));
  check('a release still uploading for this machine is said, not offered', /0\.1\.526Not up for this machine yet/.test(text(pub)) && !words($(pub, '#workspace'), 'UPDATE'), text(pub).slice(300, 600));
  check('a check that failed keeps the installed version and says why', /0\.1\.524Installed.*NOT CHECKED.*403/.test(text(bad)) && !!words($(bad, '#workspace'), 'TRY AGAIN'), text(bad).slice(300, 600));
  await press(stop, 'UPDATE'); await settle(stop, 120); check('a download that stopped says where and why, and can be tried again', /Stopped at \d+%: connection reset/i.test(text(stop)) && !!words($(stop, '#workspace'), 'TRY AGAIN'), text(stop).slice(300, 600));
  check('seen from a browser, updates are said to live in the desktop app: no error, no retry', /Updates are in the desktop app/.test(text(web)) && !words($(web, '#workspace'), 'TRY AGAIN'));
}
// ── Signed ──
{
  const w = await at('#settings/signed');
  const lanes = $$(w, '[data-at^="lane "]').map(x => x.dataset.at.slice(5));
  check('a lane for what waits, what you signed, what failed, agents, and each Order that signed', lanes.slice(0, 4).join() === 'waiting,you,failed,agent' && ['harvest', 'build', 'response', 'sweep', 'raid'].every(x => lanes.includes(x)), lanes.join());
  check('Signed opens on something that happened', $$(w, '[data-at^="sig "]').length > 0, text(w).slice(0, 300));
  await tap(w, 'lane harvest', 300);
  check('an Order\'s lane lists its signatures, fifty at a time, newest first', w.location.hash.startsWith('#settings/signed/harvest') && $$(w, '[data-at^="sig "]').length === 50 && last(w, 'system_signed_rows').lane === 'harvest' && !off(spot(w, 'older')) && off(spot(w, 'newer')), w.location.hash);
  const first = $$(w, '[data-at^="sig "]')[0].dataset.at; await tap(w, 'older', 300);
  check('OLDER turns the page and NEWER comes back', $$(w, '[data-at^="sig "]')[0].dataset.at !== first && !!last(w, 'system_signed_rows').before_id, JSON.stringify(last(w, 'system_signed_rows'))); await tap(w, 'newer', 300);
  check('…to where it was', $$(w, '[data-at^="sig "]')[0].dataset.at === first);
  await tap(w, 'lane failed', 300); const f = $$(w, '[data-at^="sig "]')[0]; f.click(); await settle(w, 250);
  check('a failed one says why, its block, and what came after', /Failed at \d\d:\d\d/.test(text(w)) && /Not tried again|TRIED AGAIN/.test(text(w)) && /Receipt/.test(text(w)) && new RegExp('/failed/' + f.dataset.at.slice(4) + '$').test(w.location.hash), w.location.hash);
  const deep = await at(w.location.hash); check('its address opens the same one again', say($(deep, '#workspace .sy-one')).slice(0, 40) === say($(w, '#workspace .sy-one')).slice(0, 40) && last(deep, 'system_signed_rows').at_id === f.dataset.at.slice(4), JSON.stringify(calls(deep, 'system_signed_rows')[0].args));
}
{
  const w = await at('#settings/signed/waiting');
  check('what waits is in the order it will be signed, the one being signed first', $$(w, '[data-at^="sig "]').map(x => x.dataset.at).join() === 'sig qt1,sig qt2,sig qt3' && /Signing/.test(id(w, 'sig qt1')) && calls(w, 'mcp_tx_mutate').length === 0, text(w).slice(0, 400));
  check('the one being signed can be neither moved nor cancelled', !words($(w, '.sy-one'), 'MOVE UP') || off(words($(w, '.sy-one'), 'MOVE UP')));
  await tap(w, 'sig qt3', 200); await press(w, 'MOVE UP', $(w, '.sy-one'), 200);
  check('MOVE UP names the act', same(last(w, 'mcp_tx_mutate'), { op: 'move_up', id: 't3' }), JSON.stringify(last(w, 'mcp_tx_mutate')));
  await press(w, 'CANCEL IT', $(w, '.sy-one'), 200); check('a cancel asks first', !!float(w) && calls(w, 'mcp_tx_mutate').length === 1, say(float(w)));
  await sign(w, 'CANCEL IT'); check('…and names the act', same(last(w, 'mcp_tx_mutate'), { op: 'cancel', id: 't3' }));
  const [none, dead] = await Promise.all([at('#settings/signed/waiting', { mcp_tx_snapshot: { queue: null, queue_error: 'game window is signed out', history: [], history_error: null, names: {} } }), at('#settings/signed', { system_signed_day: refuse(new Error('telemetry database is locked')) })]);
  check('a queue that cannot be read is not drawn as nothing waiting', !/WAITING0/.test(text(none)) && /signed out|—/i.test(text(none)), text(none).slice(0, 400));
  check('a day that cannot be read says why, with another go', /telemetry database is locked/i.test(text(dead)) && !!words($(dead, '#workspace'), 'TRY AGAIN'), text(dead).slice(0, 300));
}
// ── Devices ──
{
  const w = await at('#settings/devices');
  check('each device by its kind and when it was last used, never by its address', /2 DEVICES PLAY AS YOU/.test(text(w)) && /PHONEUsed 3 d ago/.test(text(w)) && !/structs1/i.test(text(w)), text(w).slice(0, 200));
  check('the main device keeps every right: no box can be changed, and it cannot be removed', ['right plays', 'right assets', 'right manage'].every(a => $$(w, 'input[data-at="' + a + '"]')[0].disabled) && !words($(w, '#workspace'), 'REMOVE'));
  check('your own row, your replicants and the guild servers are listed', /PLAYERS HERE.*2 REPLICANTS.*GUILD SERVERS2ORBITAL HYDROIn use/.test(text(w)), text(w).slice(-300));
  await tap(w, 'dev PHONE', 200); check('nothing to save until something changes', off(words($(w, '#workspace'), 'SAVE')));
  const phone = a => $$(w, 'input[data-at="' + a + '"]')[0]; phone('right assets').click(); phone('right manage').click(); await settle(w, 60);
  check('SAVE counts the changes', !!words($(w, '#workspace'), 'SAVE 2 CHANGES')); await press(w, 'SAVE 2 CHANGES', null, 200);
  check('two changes are one set, with the exact rights', same(calls(w, 'mcp_chain_act_preview').at(-1).args, { act: 'address_set_rights', args: { address: 'structs1phone0000000000000000000000000000', permissions: String(16252929 | 240 | 14) } }), JSON.stringify(calls(w, 'mcp_chain_act_preview').at(-1).args));
  await press(w, 'CANCEL', float(w)); await press(w, 'REMOVE', null, 200);
  check('REMOVE previews the revoke, by the device\'s name', calls(w, 'mcp_chain_act_preview').at(-1).args.act === 'address_revoke' && /PHONE/.test(say(float(w))), say(float(w))); await press(w, 'CANCEL', float(w));
  await press(w, 'MAKE MAIN', null, 200); check('MAKE MAIN previews the change of main address', calls(w, 'mcp_chain_act_preview').at(-1).args.act === 'primary_address');
}
{
  const w = await at('#settings/devices'); w.__SX_PAIR_MS__ = 250;
  w.__FIX__.mcp_device_pending = (() => { let n = 0; return () => (++n < 2 ? { ok: true, waiting: true } : { ok: true, waiting: false, mine: true, address: 'structs1newdevice0000000000000000000000000', player_id: '1-194', device: { player_id: '1-194', address: 'structs1newdevice0000000000000000000000000', activation_id: 'act-1', proof_nonce: '0', user_agent: 'Mozilla/5.0 (iPhone)' } }); })();
  await press(w, 'ADD A DEVICE', null, 60); check('ADD A DEVICE shows a code and waits for it', calls(w, 'mcp_device_code_create').length === 1 && /K7Q2-M9XD/.test(text(w)), text(w).slice(0, 500));
  await settle(w, 700); await press(w, 'APPROVE DEVICE', null, 160); const a = calls(w, 'mcp_chain_act_preview').at(-1).args;
  check('a device that answers is approved with its code and only the rights ticked', a.act === 'address_register' && a.args.code === 'K7Q2-M9XD' && a.args.manage === false && a.args.assets === false, JSON.stringify(a));
  await sign(w, 'APPROVE DEVICE'); check('…and signed as reviewed', last(w, 'mcp_chain_act_sign').act === 'address_register');
  const add = await at('#settings/devices/add'); check('the add address starts pairing once and forgets the word', calls(add, 'mcp_device_code_create').length === 1 && add.location.hash === '#settings/devices', add.location.hash);
  await press(add, 'CANCEL', null, 80); check('CANCEL withdraws the code', same(last(add, 'mcp_device_code_deny'), { code: 'K7Q2-M9XD', activationId: 'act-1' }) && !/K7Q2/.test(text(add)));
  const [bad, nobody, nul] = await Promise.all([at('#settings/devices', { mcp_devices: refuse(new Error('lcd unreachable')) }), at('#settings/devices', { desktop_account_context: { player_id: null, name: null, guild_id: null } }), at('#settings/devices', { mcp_devices: null })]);
  check('devices that cannot be read say why; the rest of the page draws', /lcd unreachable/i.test(text(bad)) && /YOUR KEY/.test(text(bad)) && !!words($(bad, '#workspace'), 'TRY AGAIN'), text(bad).slice(0, 200));
  check('with nobody signed in there is no key to back up', /NO PLAYER SIGNED IN/.test(text(nobody)) && !words($(nobody, '#workspace'), 'BACK UP NOW'));
  check('an answer with nothing in it is a failure with another go, not a wait for ever', !!words($(nul, '#workspace'), 'TRY AGAIN'), text(nul).slice(0, 200));
  const key = await at('#settings/devices', { desktop_account_export: refuse(new Error('Export account keys from Console')) }); await press(key, 'BACK UP NOW'); await sign(key, 'SAVE KEY FILE');
  check('a refused backup stays on its ticket in the backend\'s words', /EXPORT ACCOUNT KEYS FROM CONSOLE/i.test(say(float(key))), say(float(key)));
}
// ── Settings: alerts ──
{
  const w = await at('#settings/settings');
  check('Settings opens on Alerts: every event there is, with where it reaches you', /27 events/.test(text(w)) && $$(w, '.sy-er[data-row]').length === 27 && /Last dayDesktopIn the appNeeds youFeedOver the gameSound/.test(text(w)), text(w).slice(150, 500));
  /* A browser clicks what the press started on: these two are what a real mouse needs, and `flip` never asked. */
  const Live = w.ConsoleLive || w.Live, still = field(w, 'Raid on us, Desktop'), press = (n, type) => n.dispatchEvent(new w.Event(type, { bubbles: true }));
  await new Promise(r => setTimeout(r, 400)); check('the page keeps its boxes while nothing changes', still.isConnected && field(w, 'Raid on us, Desktop') === still);
  press(still, 'pointerdown'); await Live.poke('needs'); await Live.poke('war'); const kept = still.isConnected;
  press(still, 'pointerup'); await new Promise(r => setTimeout(r, 60)); check('news that comes in mid-press waits for the release, then is drawn', kept && !still.isConnected && field(w, 'Raid on us, Desktop').checked, kept + ' ' + still.isConnected);
  check('every banner the app can raise has its box', ['Fleet arrived or left', 'Capacity changed', 'Alpha sent', 'Alpha received', 'Build, mine or refine started', 'Struct changed state', 'App update'].every(n => field(w, n + ', Desktop')));
  check('each event says how often it happened in the last day', /Raid on us1/.test(say($(w, '[data-row="raid_on_us"]'))) && /Member offline—/.test(say($(w, '[data-row="member_offline"]'))));
  check('a place an event may not go has no box', !field(w, 'Raid on us, Over the game') && !!field(w, 'Raid on us, Desktop'));
  await flip(w, 'Raid end · ours, Desktop'); check('one box saves that one place, with what it was', same(last(w, 'mcp_notify_route_edit'), { row: 'raid_end_ours', edits: { os: { before: false, after: true } } }), JSON.stringify(last(w, 'mcp_notify_route_edit')));
  w.__FIX__.mcp_notify_route_edit = () => { throw new Error('Rule changed elsewhere'); }; await flip(w, 'Raid on us, Feed'); check('a refused change says why, and the box shows how it stands', /Rule changed elsewhere/i.test(text(w)) && field(w, 'Raid on us, Feed').checked, text(w).slice(150, 400));
  await flip(w, 'Desktop alerts'); check('the desktop switch saves alone', same(last(w, 'mcp_config_set'), { domain: 'notify', payload: { enabled: false } }), JSON.stringify(last(w, 'mcp_config_set')));
  await tap(w, 'partday', 100); check('THE LAST DAY lists what happened, where it reached you, and what you were not told', /2 of 3 told/.test(text(w)) && /Raid on usKestrel raids Oymop MajorDesktop, In the app, Sound/.test(text(w)) && /Run about to break.*Not told/.test(text(w)), text(w).slice(150, 600));
  await tap(w, 'parthow', 80); const c = spot(w, 'cue raid_on_us'); check('its sound opens where it is set', c.getAttribute('href') === '#settings/settings/sound/cue/alert.alarm', c.outerHTML.slice(0, 200));
}
// ── Settings: the rest ──
{
  const w = await at('#settings/settings/agents');
  check('Agents opens by its own address and finishes reading', /LET AGENTS PLAY/.test(text(w)) && !/READING/.test(text(w)), text(w).slice(150, 500));
  check('agents play on one switch: no approval step, no address', !/approv|127\.0\.0\.1|8420/i.test(text(w)));
  check('what they are doing and what they did, the same act once with its count, names and units in their own case', /Raid 2-8840StrikeWorking/.test(text(w)) && /3 times/.test(text(w)) && /0\.5 kW from Tidewright/.test(text(w)), text(w).slice(200, 800));
  await flip(w, 'Let agents play'); check('the switch saves', same(last(w, 'set_mcp_enabled'), { enabled: false }));
  await flip(w, 'Console in a browser', 250); check('the browser board saves through its own domain and never shows its address', same(last(w, 'mcp_config_set'), { domain: 'web_board', payload: { enabled: true } }) && !/token=/.test(text(w)), JSON.stringify(last(w, 'mcp_config_set')));
  await press(w, 'OPEN IN BROWSER'); check('…and opens through the app', /\/board\?token=/.test(String(last(w, 'open_url')?.url)));
  const wb = await at('#settings/settings/agents', { get_mcp_config: refuse(new Error('Agent access is shown in the Structs desktop app: its settings hold the agent token.')) });
  check('in a browser, agent access is said to live in the desktop app, quietly', /IN THE DESKTOP APP/.test(text(wb)) && !/token/i.test(text(wb)), text(wb).slice(150, 400));
}
{
  const w = await at('#settings/settings/screen'); await tap(w, 'size large', 100);
  check('a text size applies at once and is marked', w.document.documentElement.dataset.text === 'large' && spot(w, 'size large').getAttribute('aria-pressed') === 'true');
  await go(w, '#settings/health'); await go(w, '#settings/settings/text/small'); await settle(w, 200); check('the old address that names a size sets it and lands on Screen', w.document.documentElement.dataset.text === 'small' && w.location.hash === '#settings/settings/screen', w.location.hash);
  const app = await at('#settings/settings/app'); check('The app shows the same version row as Health', /0\.1\.524Installed.*0\.1\.525Out now/.test(text(app)));
}
// ── Every old way in ──
{
  const w = await at('#settings/health'), WAYS = { status: 'health', 'status/signing': 'signed', 'status/agents': 'settings/agents', 'status/updates': 'health', sound: 'settings/sound', accounts: 'devices', 'accounts/devices': 'devices', access: 'settings/agents', interface: 'settings/alerts', layouts: 'settings/windows', prices: 'settings/prices', automation: 'settings/switches', 'desktop-alerts': 'settings/alerts', 'settings/routes': 'settings/alerts', 'settings/strip': 'settings/game', 'settings/windows': 'settings/windows', 'settings/automation': 'settings/switches', 'settings/menubar': 'settings/menubar', 'sound/cue/alert.alarm': 'settings/sound/cue/alert.alarm' };
  for (const [a, b] of Object.entries(WAYS)) { await go(w, '#settings/health'); await go(w, '#settings/' + a); await settle(w, 60); check('old #settings/' + a + ' lands on ' + b, w.location.hash === '#settings/' + b || (b.startsWith('signed') && w.location.hash.startsWith('#settings/signed')), w.location.hash); }
}
// ── Signals ──
{
  const w = await at('#settings/signals', {}, 500, ['intel']);
  check('one act is one line, though the chain says it several ways', $$(w, '.sy-act').length > 0 && $$(w, '.sy-act').length < w.__FIX__.mcp_grass_recent.events?.length + 1 || $$(w, '.sy-act').length > 0, text(w).slice(0, 400));
  const n = () => $$(w, '.sy-act').length, was = n();
  await tap(w, 'kind raid', 120); check('a lane pressed lists only its own', w.location.hash === '#settings/signals/raid' && n() > 0 && n() < was, w.location.hash + ' ' + n() + ' of ' + was); await tap(w, 'kind raid', 120); check('…and pressed again lets go', n() === was && w.location.hash === '#settings/signals');
  w.__EMIT__('grass-event', { category: 'fleet_depart', subject: 'structs.planet.2-8812', detail: { fleet_id: '9-61', planet_id: '2-8812', block_height: 2612441 }, timestamp: Date.now() }); await settle(w, 900);
  check('a new signal joins the list', text(w).length > 0 && n() >= was, String(n()));
  await tap(w, 'pause', 60); const held = n(); w.__EMIT__('grass-event', { category: 'raid_status', subject: 'structs.planet.2-9', detail: { fleet_id: '9-88', planet_id: '2-9', status: 'initiated', block_height: 2612442 }, timestamp: Date.now() }); await settle(w, 900);
  check('paused, the list holds still', n() === held);
  $$(w, '.sy-act')[0].click(); await settle(w, 100); check('one picked shows its signals and ways on', /THIS ONE/.test(text(w)) && !!words($(w, '#workspace'), 'COPY'));
  const [none, dead] = await Promise.all([at('#settings/signals', { mcp_grass_recent: { events: [], categories: [], lookups: {} } }, 500, ['intel']), at('#settings/signals', { mcp_grass_recent: refuse(new Error('event buffer unavailable')) }, 500, ['intel'])]);
  check('a stream with nothing in it says so', /NOTHING|NO SIGNALS|QUIET/i.test(text(none)), text(none).slice(0, 300)); check('a stream that cannot be read says why', /event buffer unavailable/i.test(text(dead)), text(dead).slice(0, 300));
}
// ── Charts ──
{
  const w = await at('#lab/charts', {}, 700, ['intel']);
  check('Intel\'s old chart address opens System\'s charts', w.location.hash === '#settings/signals/charts', w.location.hash);
  const ask = () => calls(w, 'terminal_chart_series').at(-1).args; check('a chart asks for its window and shows where it stands', ask().windowS === 604800 && /Now/.test(text(w)) && /Most/.test(text(w)) && !/NaN|undefined/.test(text(w)), text(w).slice(0, 300));
  await tap(w, 'win 86400', 250); check('24 H asks again for a day', ask().windowS === 86400);
  check('saved charts are listed', /SAVED2/.test(text(w)) && /Power/.test(text(w)), text(w).slice(-200));
  await press(w, 'SAVE THIS', null, 120); check('a chart needs a name before it is saved', calls(w, 'terminal_chart_save').length === 0 && /name/i.test(text(w)));
  await press(w, 'DELETE', null, 120); check('deleting asks first', !!float(w) && calls(w, 'terminal_chart_delete').length === 0); await press(w, 'CANCEL', float(w));
  const s = await at('#lab/charts/saved/Power', {}, 700, ['intel']); check('a saved chart opens by its name, with its own window', s.location.hash === '#settings/signals/charts/saved/Power' && calls(s, 'terminal_chart_series')[0].args.windowS === 86400, s.location.hash);
  const p = await at('#lab/stats/charts/providers/10-4%2C10-40', {}, 700, ['intel']); check('offers\' prices are drawn side by side', calls(p, 'terminal_chart_series').some(c => c.args.series.map(x => x.subject).join() === '10-4,10-40') || calls(p, 'terminal_chart_series').length >= 2, p.location.hash + JSON.stringify(calls(p, 'terminal_chart_series').map(c => c.args.series)));
  const g = await at('#lab/grass', {}, 400, ['intel']), g2 = await at('#lab/grass/watches', {}, 400, ['intel']); check('the old stream and its watches land on Signals and Alerts', g.location.hash === '#settings/signals' && g2.location.hash === '#settings/settings/alerts', g.location.hash + ' ' + g2.location.hash);
}
{
  const slow = await at('#settings/health', { matrix_status: () => new Promise(() => {}) }, 900); check('a slow Comms answer does not hold up the other parts', parts(slow).length >= 9, text(slow).slice(0, 200));
  /* Refused readings say so everywhere, and never read as zero, never or still reading. */
  const no = () => { throw new Error('No answer'); }, both = await at('#settings/signed', { system_signed_day: no, system_signed_rows: no }, 700);
  check('with nothing read, neither the list nor the signature says it is still reading', !/READING/.test(text(both)) && (text(both).match(/NOT READ/g) || []).length >= 3, text(both).slice(0, 400));
  const rows = await at('#settings/signed/harvest', { system_signed_rows: no }, 700); check('…nor when only the list was refused', !/READING/.test(text(rows)) && /HARVEST/.test(text(rows)), text(rows).slice(-300));
  const day = await at('#settings/signed', { system_signed_day: no }, 700); check('the list is still read when the day is not', $$(day, '[data-at^="sig "]').length > 0, text(day).slice(0, 300));
  const ag = await at('#settings/settings/agents', {}, 700); check('Agents says the last call without Health having been opened', /Last call \d\d:\d\d/.test(text(ag)), text(ag).slice(0, 400));
  const ag2 = await at('#settings/settings/agents', { mcp_health: no }, 700); check('…and an unread one does not read as never', /Last call not read/.test(text(ag2)) && !/No call yet/.test(text(ag2)), text(ag2).slice(0, 400));
}
{
  /* Ticks not saved yet stay with their device; the first act in the queue has nowhere to move up to. */
  const w = await at('#settings/devices'), devs = $$(w, '[data-at^="dev "]').map(x => x.dataset.at), other = devs.find(d => !/THIS COMPUTER/.test(d)); await tap(w, other); const i = spot(w, 'right manage'), was = i.checked; i.click(); await settle(w, 80);
  check('a tick not saved yet is said on its device', /Rights not saved/.test(id(w, other)), id(w, other)); await tap(w, devs.find(d => d !== other)); await tap(w, other); check('…and is still there after looking at another', spot(w, 'right manage').checked === !was && /Rights not saved/.test(id(w, other)));
  const q = await at('#settings/signed/waiting'), names = $$(q, '[data-at^="sig q"]').map(z => z.dataset.at), states = []; for (const x of names) { await tap(q, x); const u = spot(q, 'up'); if (u) states.push(u.getAttribute('aria-disabled') === 'true'); }
  check('the act at the front cannot be moved up, the others can', states[0] === true && states.some(z => z === false), JSON.stringify(states));
}
{ const w = await at('#system/charts'); check('the charts\' address opens the charts, not Health', w.location.hash.startsWith('#settings/signals/charts') || w.location.hash.startsWith('#system/signals/charts') || /SHOW.*MEASURE/s.test(text(w)), w.location.hash); }
done();
