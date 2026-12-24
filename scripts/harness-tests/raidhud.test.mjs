// raidview-hud.js: the HUD panels, the portrait guard, the battery ladder.
import { JSDOM } from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const src = fs.readFileSync(new URL('../../frontend/raidview-hud.js', import.meta.url), 'utf8');
const shieldSrc = fs.readFileSync(new URL('../../frontend/shield-readout.js', import.meta.url), 'utf8');
const HTML = '<!doctype html><html><body><span id="rv-where"></span><span id="rv-live"></span><span id="rv-shield"></span><span id="rv-shield-icon"></span><span id="rv-shield-res"></span><span id="rv-ore"></span><span id="rv-energy"></span>'
  + '<div id="rv-def-portrait"></div><div id="rv-def-pfp"></div><div id="rv-def-battery"><i></i><i></i><i></i><i></i><i></i></div>'
  + '<div id="rv-hud-br"><div id="rv-atk-portrait"></div><div id="rv-atk-pfp"></div><div id="rv-atk-battery"><i></i><i></i><i></i><i></i><i></i></div></div></body></html>';

function boot(state, target) {
  const dom = new JSDOM(HTML, { runScripts: 'outside-only' });
  const w = dom.window;
  const calls = [];
  w.StructsPfp = { fillPortrait: (host, attrs) => calls.push(['fill', attrs]) };
  w.eval(shieldSrc);
  w.eval(src);
  const chat = { myCharge: null };
  const hud = w.RaidHud({ state: () => state, target: () => target, chat: () => chat, paintComposerIdentity: () => calls.push(['identity']) });
  return { w, hud, calls, chat, d: w.document, SR: w.ShieldReadout };
}

// 1. The ladder and the formatters.
{
  const { hud } = boot({}, null);
  assert.equal(JSON.stringify([null, 0, 1, 2, 3, 4, 5, 8, 20].map(hud.chargeLevel)), JSON.stringify([0, 0, 1, 2, 3, 4, 4, 5, 5]), 'ChargeCalculator: [0,1,2,3,5,8] → 0-5');
  assert.equal(hud.whoLine('Marklifer', '1-194'), 'Marklifer (1-194)');
  assert.equal(hud.whoLine(null, '1-194'), '1-194'); assert.equal(hud.whoLine(null, null, 'your primary'), 'your primary');
  assert.equal(hud.fmtAge(45000), '45s ago'); assert.equal(hud.fmtAge(720000), '12m ago'); assert.equal(hud.fmtAge(11520000), '3.2h ago');
  assert.equal(hud.humanStatus('shieldsVulnerable'), 'shields vulnerable'); assert.equal(hud.humanStatus('raid_status'), 'raid status');
  assert.equal(hud.fmtNum(1234.6), '1235', 'raw, as the game\'s own HUD shows it');
}

// 2. The portrait guard: same attributes, no repaint; the battery fills by level.
{
  const { hud, calls, d } = boot({}, null);
  const host = d.getElementById('rv-def-pfp');
  hud.paintPfp(host, '{"a":1}'); hud.paintPfp(host, '{"a":1}');
  assert.equal(calls.filter((c) => c[0] === 'fill').length, 1, 'painted once for unchanged attributes');
  hud.paintPfp(host, '{"a":2}');
  assert.equal(calls.filter((c) => c[0] === 'fill').length, 2);
  const bat = d.getElementById('rv-def-battery');
  hud.paintBattery(bat, 3);
  assert.equal(bat.querySelectorAll('.sui-mod-filled').length, 3);
  hud.paintBattery(bat, 0);
  assert.equal(bat.querySelectorAll('.sui-mod-filled').length, 0);
}

// 3. The header: where, liveness by age, the shield's three states, the raider only when there is one.
{
  const snap = { planet_id: '2-1', fetched_at_ms: Date.now(), planetary_shield: 40, raid_status: 'shieldsVulnerable', block_start_raid: 1000, height: 1010, owner_defenses_secure: false, stored_ore: 7, owner_energy: '12', owner: '1-61', owner_name: 'JPEG', owner_charge: 8, owner_pfp: '{}', viewer_charge: 5 };
  const state = { snapshot: snap, lastEventMs: 0 };
  const { hud, d, chat, calls, SR } = boot(state, { kind: 'planet', id: '2-1' });
  hud.renderHeader();
  // Where this is and how fresh the feed is are the framing window's to say (console/map-window.js): the HUD writes neither.
  assert.equal(d.getElementById('rv-where').textContent, '');
  assert.equal(d.getElementById('rv-live').textContent, '');
  // No ship on station + a raid running = breached, with the game's countdown.
  const countdown = SR.formatDuration(SR.timeRemaining(40, 1000, 1010));
  assert.equal(d.getElementById('rv-shield').textContent, countdown, 'breached: the countdown from the raid start');
  assert.ok(/shield_breached_raid_enemy/.test(d.getElementById('rv-shield-icon').innerHTML));
  assert.ok(d.getElementById('rv-shield').classList.contains('sui-text-warning'));
  assert.ok(d.getElementById('rv-hud-br').classList.contains('hidden'), 'no raider, no raider bar');
  assert.ok(/JPEG \(1-61\)/.test(d.getElementById('rv-def-portrait').getAttribute('data-sui-tooltip')));
  assert.equal(chat.myCharge, 5); assert.ok(calls.some((c) => c[0] === 'identity'), 'the viewer\'s charge reaches the composer');

  snap.raid_status = null; hud.renderHeader();
  assert.equal(d.getElementById('rv-shield').textContent, SR.formatDuration(SR.timeRemaining(40, 1, 1)), 'vulnerable: the projected breach time');
  assert.ok(/shield_vulnerable_raid_enemy/.test(d.getElementById('rv-shield-icon').innerHTML));

  snap.owner_defenses_secure = true; snap.raid_status = 'shieldsVulnerable'; hud.renderHeader();
  assert.equal(d.getElementById('rv-shield').textContent, '', 'a ship on station: secure, and the HUD says nothing');
  assert.ok(/shield_secure/.test(d.getElementById('rv-shield-icon').innerHTML));
  assert.ok(!d.getElementById('rv-shield').classList.contains('sui-text-warning'));
  assert.ok(/^Planetary shield\nSecure\nShield 40\nRaid: shields vulnerable$/.test(d.getElementById('rv-shield-res').getAttribute('data-sui-tooltip')));

  snap.owner_defenses_secure = false; snap.planetary_shield = 0; hud.renderHeader();
  assert.ok(/shield_breached/.test(d.getElementById('rv-shield-icon').innerHTML), 'the shield value does not decide the state');

  delete snap.owner_defenses_secure; hud.renderHeader();
  assert.equal(d.getElementById('rv-shield').textContent, '—', 'unknown: a dash, never a guessed state');
  assert.ok(/shield_breached/.test(d.getElementById('rv-shield-icon').innerHTML), 'and the icon keeps the last known state');
  snap.owner_defenses_secure = false; snap.planetary_shield = 40;

  snap.raiding_fleet = '9-4'; snap.raider_id = '1-248'; snap.raider_name = 'Phoniffer'; hud.renderHeader();
  assert.ok(!d.getElementById('rv-hud-br').classList.contains('hidden'));
  assert.ok(/Phoniffer \(1-248\)/.test(d.getElementById('rv-atk-portrait').getAttribute('data-sui-tooltip')));

}

// 3b. The readout matches the game's own code, not just our port of it: the
// webapp's DifficultyEstimator and formatDuration, evaluated from source.
{
  const webapp = new URL('../../structs-webapp/src/js/', import.meta.url);
  const est = fs.readFileSync(new URL('util/DifficultyEstimator.js', webapp), 'utf8');
  const task = fs.readFileSync(new URL('constants/TaskConstants.js', webapp), 'utf8');
  const fmt = fs.readFileSync(new URL('util/DateFormatter.js', webapp), 'utf8');
  const strip = (t) => t.replace(/^import .*$/mg, '').replace(/^export /mg, '');
  const exact = fs.readFileSync(new URL('util/ExactInteger.js', webapp), 'utf8');
  const work = fs.readFileSync(new URL('util/WorkDifficulty.js', webapp), 'utf8');
  const { DifficultyEstimator: Est, raidRange } = new Function([task, exact, work, est].map(strip).join('\n') + '\nreturn { DifficultyEstimator, raidRange };')();
  const Fmt = new Function(strip(fmt) + '\nreturn DateFormatter;')();
  const e = new Est(), f = new Fmt();
  const { SR } = boot({}, null);
  for (const shield of [0, 1, 24, 25, 26, 27, 40, 175, 225, 238, 1000, 28000]) {
    const range = Number(raidRange(shield));
    assert.equal(SR.raidRange(shield), range, 'what shield ' + shield + ' is worth');
    if (range) assert.equal(SR.totalBlocksNeeded(range), e.getTotalBlocksNeeded(range), 'blocks needed at shield ' + shield);
    for (const [start, now] of [[1, 1], [1000, 1005], [1000, 1400], [1000, 40000]]) {
      assert.equal(SR.timeRemaining(shield, start, now), e.getShieldTimeRemaining(shield, start, now), `shield ${shield} start ${start} now ${now}`);
    }
  }
  // And through the readout itself.
  assert.equal(SR.readout(false, 'ongoing', 238, 1000, 1400).text, f.formatDuration(e.getShieldTimeRemaining(238, 1000, 1400)));
  assert.equal(SR.readout(false, null, 238, 0, 1400).text, f.formatDuration(e.getShieldTimeRemaining(238, 1, 1)));
  assert.equal(SR.readout(false, 'raidSuccessful', 238, 1000, 1400).state, 'vulnerable', 'an ended raid is not a breach');
  assert.equal(SR.readout(false, 'initiated', 238, 0, 1400).state, 'breached', 'breached without a start block: projected time');

  // Whether the HUD spells out Secure is the game's call, not ours, so pin it
  // to the game's own source rather than to our expectation. Our port kept
  // saying Secure for a while after webapp 5ba96281 turned it off, because the
  // only assertion on that word was this suite agreeing with itself.
  const shieldComp = fs.readFileSync(new URL('view_models/components/ShieldStatusComponent.js', webapp), 'utf8');
  const hudComp = fs.readFileSync(new URL('view_models/components/hud/StatusBarTopRightComponent.js', webapp), 'utf8');
  assert.ok(/this\.showSecureText\s*\?\s*'Secure'\s*:\s*''/.test(shieldComp),
    'the game still gates the Secure word on showSecureText');
  assert.ok(/new ShieldStatusComponent\([^)]*\bfalse\b[^)]*\)/.test(hudComp),
    "the game's own HUD still passes showSecureText false");
  assert.equal(SR.readout(true, null, 40, 0, 0, false).text, '', 'HUD surfaces: blank while secure');
  assert.equal(SR.readout(true, null, 40, 0, 0).text, 'Secure', 'card surfaces still spell it out');
  assert.equal(SR.readout(true, null, 40, 0, 0, false).state, 'secure', 'the state is unchanged either way');
}

// 4. A fleet window says where the fleet is; no snapshot says connecting.
{
  const { hud, d } = boot({ snapshot: null }, { kind: 'fleet', id: '9-4' });
  hud.renderHeader();
  assert.equal(d.getElementById('rv-where').textContent, '', 'no snapshot: nothing is drawn, and nothing throws');
  const { hud: h2, d: d2 } = boot({ snapshot: { planet_id: '2-9' } }, { kind: 'fleet', id: '9-4' });
  h2.renderHeader();
  assert.equal(d2.getElementById('rv-where').textContent, '');
}

console.log('raid-hud: all checks passed');
