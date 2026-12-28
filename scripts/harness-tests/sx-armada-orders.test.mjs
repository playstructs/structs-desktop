// Armada ▸ Orders and ▸ Settings: a group's Orders, what a change costs, the second press, taking it back; one Order's own page.
// Run from the repo root.
import { check, done, settle, go, calls, text } from './_sx.mjs';
import { at, $, $$, say, btn, off, blank, named, tap } from './_armada.mjs';

const last = (w, c) => (calls(w, c).at(-1) || { args: {} }).args, sets = w => calls(w, 'mcp_order_players_set'), key = (w, name) => $$(w, '.od-kb').find(x => x.getAttribute('aria-label').startsWith(name + ','));
const card = (w, name) => $$(w, '.od-card').find(x => x.getAttribute('aria-label').startsWith(name + ' for'));

/* ── A group ── */
{
  const w = await at('#armada/orders', 240, 'many'), A = w.ConsoleArmadaRoom;
  check('ten Orders, each with its state, for everyone', $$(w, '.od-kb').length === 10 && $$(w, '.od-kb').every(x => /, .+/.test(x.getAttribute('aria-label'))), $$(w, '.od-kb').map(x => x.getAttribute('aria-label')).join(' / '));
  check('four presets, each with what it would come to', $$(w, '.od-card').length === 4 && ['Economy', 'Turtle', 'Warfighter', 'Hold'].every(n => !!card(w, n)));
  check('every icon on show is one the game has', !blank(w).length, blank(w).join());
  await tap(w, 'Productive,');
  const L = A.picked();
  check('a group in the list is picked', L.length > 0 && L.length < 240 && L.every(r => A.beh(r) === 'productive') && named(w, 'Productive,').getAttribute('aria-pressed') === 'true');
  check('an account-wide Order cannot be pressed for a group, and says why', off(key(w, 'Infuse')) && off(key(w, 'Replicate')) && $$(w, '.od-row').some(x => /INFUSEFor the whole account/.test(say(x))));
  check('an Order their behaviour does not do is shut', off(key(w, 'Raid')) && /Not in their behaviour/.test(key(w, 'Raid').getAttribute('aria-label')), key(w, 'Raid').getAttribute('aria-label'));

/* One press, for the group and nobody else; UNDO takes it back. */
  key(w, 'Rebuild losses').click(); await settle(w, 200);
  check('a press changes the group\'s Order at once: these players, this Order', sets(w).length === 1 && JSON.stringify(last(w, 'mcp_order_players_set').change) === '{"orders":["rebuild_losses"],"on":false}' && last(w, 'mcp_order_players_set').players.length === L.length && last(w, 'mcp_order_players_set').players.every(id => A.beh(A.rows().find(r => r.player_id === id)) === 'productive'), JSON.stringify(sets(w).map(c => c.args.change)));
  check('…it says what it did, with UNDO', /Rebuild losses off for \d+/i.test(say($(w, '.od-hd'))) && !!btn(w, 'UNDO'), say($(w, '.od-hd')));
  btn(w, 'UNDO').click(); await settle(w, 200);
  check('UNDO takes back that change', calls(w, 'mcp_order_players_undo').length === 1 && /Undone/i.test(say($(w, '.od-hd'))) && L.every(r => A.under('rebuild_losses', r)));

/* What costs a good part of the Alpha asks first, in its own words. */
  key(w, 'Defend').click(); await settle(w, 100);
  check('leaving ore unguarded that was guarded is asked about too', !!btn(w, /^YES, LEAVE .* ORE OPEN/) && sets(w).length === 1, say($(w, '.od-keys')).slice(0, 300));
  key(w, 'Harvest').click(); await settle(w, 100);
  const ask = btn(w, /^YES, END \d+ RUNS$/);
  check('switching off what earns the Alpha says what is lost and changes nothing yet', !!ask && sets(w).length === 1, say($(w, '.od-keys')).slice(0, 300));
  ask.click(); await settle(w, 60);
  check('…a double press is not a yes', sets(w).length === 1);
  await settle(w, 520); btn(w, /^YES, END/).click(); await settle(w, 200);
  check('…the second, read, is', sets(w).length === 2 && JSON.stringify(last(w, 'mcp_order_players_set').change) === '{"orders":["harvest"],"on":false}');
  key(w, 'Harvest').click(); await settle(w, 200);
  check('switching it on again asks nothing', sets(w).length === 3 && last(w, 'mcp_order_players_set').change.on === true);

/* Presets */
  card(w, 'Turtle').click(); await settle(w, 120);
  if (sets(w).length === 3) { await settle(w, 520); card(w, 'Turtle').click(); await settle(w, 200); }
  check('a preset sends its name, and the app knows what it holds', JSON.stringify(last(w, 'mcp_order_players_set').change) === '{"set":"turtle"}', JSON.stringify(last(w, 'mcp_order_players_set').change));
  await tap(w, 'Raider,'); const holds = () => calls(w, 'mcp_order_players_set').filter(c => 'hold' in c.args.change), n = A.picked().length;
  card(w, 'Hold').click(); await settle(w, 120); if (!holds(w).length) { await settle(w, 520); card(w, 'Hold').click(); await settle(w, 200); }
  check('HOLD for a group holds that group', holds().length === 1 && holds()[0].args.change.hold === true && holds()[0].args.players.length === n && !calls(w, 'mcp_orders_hold').length);
  await settle(w, 100);
  check('…and the same card now lets go', /^Release/.test(($$(w, '.od-card').at(-1)).getAttribute('aria-label')) && /RELEASE/.test(say($$(w, '.od-card').at(-1))), $$(w, '.od-card').at(-1).getAttribute('aria-label'));
  $$(w, '.od-card').at(-1).click(); await settle(w, 200);
  check('RELEASE releases them', holds().at(-1).args.change.hold === false);
  check('nothing on this screen was signed', !calls(w, 'mcp_ticket_sign').length);
  w.close();
}

/* ── For everyone, an Order is held whole ── */
{
  const w = await at('#armada/orders', 24, 'quiet');
  key(w, 'Rebuild losses').click(); await settle(w, 220);
  check('for everyone the Order itself is held', calls(w, 'mcp_orders_hold').length === 1 && JSON.stringify(last(w, 'mcp_orders_hold')).includes('rebuild_losses') && !sets(w).length, JSON.stringify(w.__CALLS__.slice(-3)));
  btn(w, 'UNDO').click(); await settle(w, 220);
  check('…and UNDO resumes that one only', calls(w, 'mcp_orders_resume').length === 1 && JSON.stringify(last(w, 'mcp_orders_resume')).includes('rebuild_losses'), JSON.stringify(last(w, 'mcp_orders_resume')));
  w.close();
}

/* ── A refusal, an older app, a failed read ── */
{
  let w = await at('#armada/orders', 24, 'quiet', { mcp_order_players_set: () => { throw new Error('1-9002 isn\'t one of your players'); } });
  await tap(w, 'Productive,'); key(w, 'Rebuild losses').click(); await settle(w, 200);
  check('a refusal is said in the app\'s own words, and offers no UNDO', /isn't one of your players/i.test(text(w)) && !btn(w, 'UNDO'), say($(w, '.od-hd'))); w.close();
  w = await at('#armada/orders', 24, 'old');
  check('an app without the new readings: the Orders show, nothing for a group can be pressed, and it says so', /ORDERS FOR A GROUP WERE NOT READ/.test(text(w)) && off(key(w, 'Harvest')) && $$(w, '.od-card').every(off) && !/undefined|NaN/.test(text(w))); w.close();
  w = await at('#armada/orders', 24, 'failed');
  check('nothing answered: no count is 0', !/\b0 replicants|Nobody/.test(text(w)) && /NOT READ|DID NOT ANSWER/i.test(text(w)), text(w).slice(0, 300)); w.close();
}

/* ── One Order ── */
{
  const row = (id, name, ore, score, gate) => ({ player: '1-' + id, planet: '2-' + id, name, guild: '0-5', stored_ore: ore, score, gate }), low = n => ({ picked: false, blocked_by: 'score ' + n + ' · min 35' });
  const w = await at('#armada/settings/raid', 24, 'many', { mcp_war_targets: { rows: [row(9101, 'Sable', 181, 31.7, low(32)), row(9102, 'Wren', 90, 60, { picked: false, blocked_by: 'resting · 5 h left' }), row(9103, 'Ilex', 40, 50, { picked: true, blocked_by: null })], total: 3 } });
  const t = say($(w, '.od-next'));
  check('a rich target only its score rules out is named, with both figures', /SCORE TOO LOWSABLE181g, scores 31\.7/.test(t), t);
  check('…one ruled out by anything else, or that passes, is not', !/WREN/.test(t) && !/ILEX/.test(t), t);
}
{
  const w = await at('#armada/settings/raid', 240, 'many');
  check('fourteen Orders in the list, this one marked', $$(w, '.od-o').length === 14 && $$(w, '.od-o[aria-current]').length === 1 && /RAID/.test(say($(w, '.od-o[aria-current]'))));
  check('its last day, hour by hour, and its settings', $$(w, '.od-bars i').length === 24 && $$(w, '.od-set').length >= 7, $$(w, '.od-bars i').length + ' ' + $$(w, '.od-set').length);
  check('what it does next, by name, and who is left out and why', $$(w, '.od-nx').length === 3 && /KESTREL/.test(say($(w, '.od-next'))) && /LEFT OUT/.test(say($(w, '.od-next'))) && /Not in their behaviour/.test(say($(w, '.od-next'))), say($(w, '.od-next')));
  check('every icon on show is one the game has', !blank(w).length, blank(w).join());
  btn(w, 'AGGRESSIVE').click(); await settle(w, 60);
  const save = btn(w, /^SAVE \d+ CHANGE/);
  check('a posture brings its own thresholds, counted as changes', !!save && Number(/\d+/.exec(say(save))[0]) >= 2 && !calls(w, 'mcp_config_set').length, save && say(save));
  save.click(); await settle(w, 300);
  const set = last(w, 'mcp_config_set');
  check('SAVE writes the raid settings whole, with the posture', JSON.stringify(set).includes('"posture":"aggressive"') && /Saved/i.test(text(w)), JSON.stringify(set).slice(0, 300));
  btn(w, 'WHO HAS IT').click(); await settle(w, 200);
  check('WHO HAS IT shows them in Field', w.location.hash === '#armada/field' && w.ConsoleArmadaRoom.picked().every(r => w.ConsoleArmadaRoom.can('raid', r) !== false) && /Raid Order/i.test(say($(w, '.ar-id'))), w.location.hash + ' ' + say($(w, '.ar-id')));
  await go(w, '#armada/settings/sweep'); await settle(w, 200);
  btn(w, 'SWEEP NOW').click(); await settle(w, 250);
  check('SWEEP NOW reads its plan and signs nothing before its ticket', (last(w, 'mcp_mass_action').request || {}).mode === 'dry_run' && !calls(w, 'mcp_mass_action').some(c => c.args.request.mode === 'execute'), JSON.stringify(last(w, 'mcp_mass_action')).slice(0, 200));
  for (const id of ['harvest', 'build', 'infuse', 'replicate', 'defend', 'response', 'patrol', 'rebuild_losses', 'cluster_work', 'cluster_sign', 'delegation', 'damage_control']) { await go(w, '#armada/settings/' + id); await settle(w, 60); check('settings of ' + id + ' draw, and are its own', !!$(w, '.od-form') && say($(w, '.od-o.wr-on')).startsWith(w.ConsoleArmadaRoom.NAME[id].toUpperCase()) && !/undefined|NaN|\[object/.test(text(w)) && !blank(w).length, text(w).slice(0, 200) + blank(w)); }
  w.close();
}
done();
