// Armada: a control touches only what it says. Greyed does nothing, RELEASE lets go of what HOLD took, UNDO belongs to
// its group, a typed number is never a slip, an edit is still there on the way back. (Faults found in review, 2026-12-23.)
// Run from the repo root.
import { check, done, settle, go, calls, text } from './_sx.mjs';
import { at, $, $$, say, btn, off, named, tap } from './_armada.mjs';

const last = (w, c) => (calls(w, c).at(-1) || { args: {} }).args, sets = w => calls(w, 'mcp_order_players_set'), key = (w, name) => $$(w, '.od-kb').find(x => x.getAttribute('aria-label').startsWith(name + ','));
const cards = w => $$(w, '.od-card'), acts = w => w.__CALLS__.filter(c => /_set$|_hold$|_resume$|_undo$|queue_replication/.test(c.command)).length;
const twice = async (w, get, ms = 220) => { get().click(); await settle(w, 540); get().click(); await settle(w, ms); };
const type = async (w, i, v) => { i.focus(); i.value = v; i.dispatchEvent(new w.Event('input', { bubbles: true })); i.dispatchEvent(new w.Event('change', { bubbles: true })); i.blur(); await settle(w, 60); };
const field = (w, words) => $$(w, '#workspace input').find(x => x.getAttribute('aria-label') === words);

/* ── Greyed is shut ── */
for (const [n, kind, hash] of [[240, 'quiet', '#armada/orders'], [24, 'old', '#armada/orders'], [0, 'quiet', '#armada/orders'], [24, 'quiet', '#armada/behaviours/engineer']]) {
  const w = await at(hash, n, kind); if (n === 240) await tap(w, 'Raider,');
  const shut = $$(w, '#workspace [aria-disabled="true"]'), was = acts(w), before = say($(w, '.ar-main'));
  for (const x of shut) x.click(); await settle(w, 620); for (const x of $$(w, '#workspace [aria-disabled="true"]')) x.click(); await settle(w, 120);
  check('greyed controls do nothing (' + kind + ', ' + n + ', ' + hash + '): ' + shut.length, shut.length > 0 && acts(w) === was && say($(w, '.ar-main')) === before, JSON.stringify(w.__CALLS__.slice(-3))); w.close();
}

/* ── HOLD, RELEASE, presets and UNDO ── */
{
  const w = await at('#armada/orders', 240, 'many'), A = w.ConsoleArmadaRoom, hold = () => cards(w).at(-1);
  check('Infuse is held on its own to begin with', /Held/.test(key(w, 'Infuse').getAttribute('aria-label')));
  await twice(w, hold);
  const took = last(w, 'mcp_orders_hold').orders || last(w, 'mcp_orders_hold').scope && last(w, 'mcp_orders_hold').scope.orders || [];
  check('HOLD for everyone stops the running ones', calls(w, 'mcp_orders_hold').length === 1 && !JSON.stringify(last(w, 'mcp_orders_hold')).includes('infuse'), JSON.stringify(last(w, 'mcp_orders_hold')) + took);
  check('RELEASE says how many start again', /RELEASE/.test(say(hold())) && /Orders start again/.test(say(hold())), say(hold()));
  await tap(w, 'Raider,'); const n = A.picked().length;
  check('what was done for everyone, and its UNDO, does not follow to a group', !btn(w, 'UNDO') && !/Held \d/.test(say($(w, '.od-hd'))), say($(w, '.od-hd')));
  hold().click(); await settle(w, 220);
  check('RELEASE for a group, held for everyone, starts those Orders for the group alone', sets(w).length === 1 && last(w, 'mcp_order_players_set').change.hold === false && last(w, 'mcp_order_players_set').players.length === n && !calls(w, 'mcp_orders_resume').length, JSON.stringify(last(w, 'mcp_order_players_set').change));
  check('…the rest are still held, and can be let go in their turn', /Held/.test(named(w, 'Engineer,').textContent) || A.rows().filter(r => A.beh(r) !== 'raider').every(r => A.heldOne(r)), named(w, 'Engineer,').textContent);
  check('…and they are under them', A.picked().every(r => A.under('raid', r)) && A.rows().filter(r => A.beh(r) !== 'raider').every(r => !A.under('raid', r)));
  btn(w, 'UNDO').click(); await settle(w, 220); await tap(w, 'Everyone,');
  hold().click(); await settle(w, 220);
  check('RELEASE for everyone lets go of what that HOLD stopped, and not of Infuse', calls(w, 'mcp_orders_resume').length === 1 && !JSON.stringify(last(w, 'mcp_orders_resume')).includes('infuse') && JSON.stringify(last(w, 'mcp_orders_resume')).includes('harvest'), JSON.stringify(last(w, 'mcp_orders_resume')));
  const turtle = () => cards(w).find(x => /^Turtle/.test(x.getAttribute('aria-label'))); turtle().click(); await settle(w, 220); if (sets(w).length === 1) { await settle(w, 540); turtle().click(); await settle(w, 220); }
  check('a preset for everyone lights its card and is what the list says', turtle().classList.contains('wr-on') && /Turtle/.test(named(w, 'Everyone,').textContent), named(w, 'Everyone,').textContent + ' ' + turtle().className);
  w.close();
}

/* ── What is not known is not said ── */
{
  let w = await at('#armada/orders', 24, 'old');
  check('who is under what was not read: no group is said to be on all Orders, no preset is lit', !/All Orders/.test(text(w).replace(/Signatures, all Orders/gi, '')) && !$$(w, '.od-card.wr-on').length, text(w).slice(0, 300)); w.close();
  w = await at('#armada/orders', 0);
  check('nobody yet: an Order that runs says On', /^Harvest, On/.test(key(w, 'Harvest').getAttribute('aria-label')), key(w, 'Harvest').getAttribute('aria-label')); w.close();
}

/* ── Settings: numbers, drafts, a ceiling ── */
{
  const w = await at('#armada/settings/raid', 240, 'many'), f = () => field(w, 'Ore at least'), was = f().value;
  for (const v of ['', '-5', 'abc']) { await type(w, f(), v); check('"' + v + '" typed into a number leaves the figure as it was', f().value === was && !btn(w, /^SAVE/), f().value); }
  await type(w, f(), '250'); await go(w, '#armada/settings/build'); await settle(w, 150);
  check('an edit left behind is marked in the list', /Unsaved/.test(say(named(w, 'Raid settings'))), say(named(w, 'Raid settings')));
  await go(w, '#armada/settings/raid'); await settle(w, 150);
  check('…and is still there on the way back', f().value === '250' && !!btn(w, 'SAVE 1 CHANGE'));
  btn(w, 'CLEAR').click(); await settle(w, 60);
  check('CLEAR lets it go', f().value === was && !btn(w, /^SAVE/));
  await go(w, '#armada/settings/replicate'); await settle(w, 150); await type(w, field(w, 'Stops at, 0 for no ceiling'), '0');
  btn(w, /^SAVE/).click(); await settle(w, 80);
  check('no ceiling is asked about first', !!btn(w, 'YES, NO CEILING') && !calls(w, 'mcp_config_set').length);
  await go(w, '#armada/settings/harvest'); await settle(w, 200);
  const on = Number(/On for (\d+)/.exec(text(w))[1]), A = w.ConsoleArmadaRoom;
  check('Harvest is on for those with a rig to run, not for a behaviour that builds none', on < 240 && on === A.rows().filter(r => A.can('harvest', r) !== false).length, String(on));
  w.close();
}

/* ── Behaviours: names, drafts, giving it back, making more ── */
{
  const w = await at('#armada/behaviours/raider/copy', 24, 'quiet'), A = w.ConsoleArmadaRoom, nm = () => $(w, '.bh-name input');
  await type(w, nm(), 'engineer'); await settle(w, 60);
  check('a name another behaviour has is refused', off(btn(w, 'SAVE COPY')) && /That name is taken/.test(text(w)), say($(w, '.bh-foot')));
  await type(w, nm(), 'Dock Runner'); await go(w, '#armada/behaviours/engineer'); await settle(w, 150); await go(w, '#armada/behaviours/raider/copy'); await settle(w, 150);
  check('a copy half made is still there on the way back', nm().value === 'Dock Runner');
  await go(w, '#armada/behaviours/fortress'); await settle(w, 150);
  const two = A.rows().filter(r => A.beh(r) === 'productive').slice(0, 2).map(r => r.player_id);
  A.choose({ ids: new Set(two), label: 'Picked' }); await settle(w, 250);
  check('giving a behaviour says what it does to their Alpha', /Alpha .*g\/day to/.test(say($(w, '.bh-give'))), say($(w, '.bh-give')));
  await twice(w, () => btn(w, /GIVE IT TO 2/), 600);
  const given = calls(w, 'mcp_config_set').filter(c => c.args.payload.action === 'assign').length;
  check('…and offers UNDO', given === 2 && !!btn(w, 'UNDO'), say($(w, '.bh-foot')));
  btn(w, 'UNDO').click(); await settle(w, 700);
  const a = calls(w, 'mcp_config_set').map(c => c.args.payload).filter(p => p.action === 'assign').slice(2);
  check('…which gives each the one it had', a.length === 2 && a.every(p => p.id === 'productive' && two.includes(p.player)), JSON.stringify(a));
  w.close();
}
{
  const w = await at('#armada/behaviours/more', 240, 'many'), go1 = () => $$(w, '.bh-go a').at(-1), count = () => field(w, 'How many to make');
  go1().click(); await settle(w, 60); check('MAKE is asked twice', /YES, MAKE 5/.test(say(go1())));
  await type(w, count(), '50'); await settle(w, 540);
  check('another number is another question', /^MAKE 50/.test(say(go1())) && !calls(w, 'mcp_queue_replication').length, say(go1()));
  check('…and those there is no power for are said to wait', /22 will wait: power for 28/.test(say($(w, '.bh-new'))), say($(w, '.bh-new')).slice(0, 200));
  await type(w, field(w, 'Stops at'), '0'); btn(w, 'SAVE LIMITS').click(); await settle(w, 60);
  check('taking the ceiling away is asked about', !!btn(w, 'YES, NO CEILING') && !calls(w, 'mcp_config_set').length, say($(w, '.bh-go')));
  w.close();
}

/* ── Field: every way of showing it fits the smallest window ── */
{
  const w = await at('#armada/field/by/doing', 240, 'many'), { lay } = w.ConsoleArmadaRoom.pure, G = (label, n, big = 0) => ({ label, n, big, rest: n - big });
  const r = lay([G('RAIDED', 1, 1), G('AWAY', 7, 7), G('WORKING', 1608), G('BUILDING', 16, 1), G('READY', 469, 200), G('IDLE', 199, 10), G('DARK', 103, 10), G('NOT READ', 9, 1)], 481, 147);
  check('eight groups of 2,412 at 1280 by 720 are drawn', !!r && r.at.flat().length === 2412 && r.at.flat().every(([x, y, s]) => x >= 0 && x + s <= 482 && y + s <= 148), r && String(r.P));
  const dark = Number(/Dark\s*(\d+)/.exec($$(w, '.ar-lg').map(say).join(' '))[1]), head = $$(w, '.ar-head').map(say).find(t => /^DARK/.test(t));
  check('the dark are counted one way', !head || Number(/(\d+)$/.exec(head)[1]) === dark, head + ' / ' + dark);
  const doing = $$(w, '.ar-rows .ar-c-doing').map(say);
  check('the list opens on what wants a hand, and says where it is', /Under raid/.test(doing[0]) && /Dark/.test(doing[1]) && /1 to \d+ of 240/.test(say($(w, '.ar-th'))), doing.join() + say($(w, '.ar-th')));
  w.close();
}
done();
