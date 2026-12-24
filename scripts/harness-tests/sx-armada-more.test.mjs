// Armada ▸ Behaviours and the pages kept from the room before: what a behaviour builds and does, giving it, making more.
// Run from the repo root.
import { check, done, settle, go, calls, text } from './_sx.mjs';
import { at, $, $$, say, btn, off, blank, named, tap } from './_armada.mjs';

const last = (w, c) => (calls(w, c).at(-1) || { args: {} }).args, profile = w => calls(w, 'mcp_config_set').filter(c => c.args.domain === 'profile').map(c => c.args.payload);

/* ── Sums ── */
{
  const w = await at('#armada/behaviours', 240, 'many'), { births, slugFor } = w.ConsoleArmadaRoom.pure;
  const S = [{ id: 'a', weight: 50, n: 40 }, { id: 'b', weight: 25, n: 40 }, { id: 'c', weight: 25, n: 20 }, { id: 'd', weight: 0, n: 9 }], got = Object.fromEntries(births(S, 20));
  check('new ones go to whoever is furthest under their share', got.a === 15 && got.c === 5 && !got.b && !got.d, JSON.stringify(got));
  check('…and every one of them goes somewhere', births(S, 100).reduce((n, x) => n + x[1], 0) === 100 && births([], 5).length === 0);
  check('a copy\'s id comes from its name and is never one that is taken', slugFor('Night Raider!', []) === 'night-raider' && slugFor('Night Raider', ['night-raider']) === 'night-raider-2' && slugFor('  ', []) === '');

/* ── A built-in is read ── */
  await go(w, '#armada/behaviours/raider'); await settle(w, 120);
  check('a built-in is read: no switches, no name to type; what it builds in order', !$(w, '.bh-ed input[type=checkbox]') && $$(w, '.bh-tile').length > 0 && $$(w, '.bh-tile').every(off));
  check('every icon on show is one the game has', !blank(w).length, blank(w).join());
  await press(w, 'COPY IT');
  check('COPY IT opens a copy, open to change, that needs a name', /\/raider\/copy$/.test(w.location.hash) && off(btn(w, 'SAVE COPY')) && !!$(w, '.bh-name input') && !!$(w, '.bh-ed input[type=checkbox]'), w.location.hash);
  const f = $(w, '.bh-name input'); f.value = 'Dock Runner'; f.dispatchEvent(new w.Event('input', { bubbles: true })); f.dispatchEvent(new w.Event('change', { bubbles: true })); f.blur(); await settle(w, 60);
  await press(w, 'SAVE COPY', 300);
  const p = profile(w).at(-1);
  check('…it is saved as a new behaviour under its own name, and opened', !!p && JSON.stringify(p).includes('"dock-runner"') && JSON.stringify(p).includes('Dock Runner') && /\/dock-runner$/.test(w.location.hash), JSON.stringify(p || null).slice(0, 200) + w.location.hash);
  await go(w, '#armada/behaviours/no-such-thing'); await settle(w, 100);
  check('a behaviour nobody has says so', /NO SUCH BEHAVIOUR/.test(text(w)));
  w.close();
}
async function press(w, t, ms = 120) { const b = btn(w, t); if (!b) throw Error('no ' + t + ': ' + text(w).slice(0, 300)); b.click(); await settle(w, ms); }

/* ── Yours is changed, and what that costs is asked ── */
{
  const w = await at('#armada/behaviours/engineer', 240, 'many'), n = w.ConsoleArmadaRoom.rows().filter(r => w.ConsoleArmadaRoom.beh(r) === 'engineer').length;
  const box = $$(w, '.bh-ed input[type=checkbox]').find(x => x.getAttribute('aria-label') === 'Refines its ore');
  check('your own opens to change', !!box && box.checked && n > 0, String(n));
  box.click(); await settle(w, 80);
  check('…what its replicants would make is said before anything is saved', /Now .*g\/day/.test(say($(w, '.bh-foot'))) && !profile(w).length, say($(w, '.bh-foot')));
  await press(w, 'SAVE TO ' + n);
  check('saving a loss asks first, by the runs it ends', !!btn(w, /^YES, END \d+ RUNS?$/) && !profile(w).length, say($(w, '.bh-foot')));
  await settle(w, 520); await press(w, /^YES, END/, 300);
  check('…and the second press saves it', profile(w).length === 1 && /Saved/i.test(text(w)), say($(w, '.bh-foot')));
  check('one that is held cannot be deleted: the button shows who holds it', !!btn(w, 'HELD BY ' + n) && !btn(w, 'DELETE'));
  await press(w, 'HELD BY ' + n);
  check('…in Field', w.location.hash === '#armada/field' && w.ConsoleArmadaRoom.picked().length === n, w.location.hash);
  w.close();
}

/* ── Giving one to who is picked ── */
{
  const w = await at('#armada/field', 24, 'quiet'), A = w.ConsoleArmadaRoom, two = A.rows().filter(r => A.beh(r) === 'productive').slice(0, 2).map(r => r.player_id);
  A.choose({ ids: new Set(two), label: 'Picked' }); await settle(w, 60);
  await press(w, 'BEHAVIOUR'); await go(w, '#armada/behaviours/raider'); await settle(w, 200);
  check('who is picked comes along, with what changes for them', /2 PICKED/.test(say($(w, '.bh-give'))) && !!btn(w, 'GIVE IT TO 2') && calls(w, 'mcp_behaviour_preview').length > 0, say($(w, '.bh-give')));
  await press(w, 'GIVE IT TO 2');
  check('…it is asked twice', !!btn(w, 'YES, GIVE IT TO 2') && !profile(w).length);
  await settle(w, 520); await press(w, 'YES, GIVE IT TO 2', 500);
  const a = profile(w).filter(p => p.action === 'assign');
  check('…then each is given it once, and nobody else', a.length === 2 && a.map(p => p.player).sort().join() === two.slice().sort().join() && a.every(p => JSON.stringify(p).includes('raider')), JSON.stringify(a));
  w.close();
}

/* ── More replicants ── */
{
  const w = await at('#armada/behaviours/more', 240, 'many'), go1 = () => $$(w, '.bh-go a').at(-1);
  check('how many there are, how many fit, and who the new ones would be', /240/.test(say($(w, '.bh-new'))) && /Power for 28/.test(say($(w, '.bh-new'))) && !!$(w, '[data-split] .od-line'), say($(w, '.bh-new')));
  go1().click(); await settle(w, 60);
  check('MAKE asks once more and queues nothing yet', /YES, MAKE 5/.test(say(go1())) && !calls(w, 'mcp_queue_replication').length, say(go1()));
  await settle(w, 520); go1().click(); await settle(w, 300);
  check('…then queues that many', calls(w, 'mcp_queue_replication').length === 1 && last(w, 'mcp_queue_replication').request.count === 5, JSON.stringify(last(w, 'mcp_queue_replication')));
  w.close();
}

/* ── Kept: the changes, doctrine, stand down, who guards whom ── */
{
  const w = await at('#armada/orders/standdown', 24, 'quiet');
  check('stand down lists what stops and what keeps its state', /STOPS/.test(text(w)) && /KEEPS ITS STATE/.test(text(w)), text(w).slice(0, 200));
  await press(w, 'STAND DOWN'); const t = () => $(w, '.sx-float');
  check('…its ticket names each Order that stops', !!t() && /STOPS/.test(say(t())) && !calls(w, 'mcp_orders_hold').length, t() && say(t()));
  [...t().querySelectorAll('a')].find(x => say(x) === 'STAND DOWN').click(); await settle(w, 200);
  check('…and signs the stand_down scope', last(w, 'mcp_orders_hold').scope === 'stand_down');
  w.document.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await settle(w, 60);
  await go(w, '#armada/orders/revisions'); await settle(w, 200);
  check('every change to an Order is listed, by whom', /HARVEST/.test(text(w)) && /30 → 40/.test(text(w)) && /AGENT/.test(text(w)), text(w).slice(0, 300));
  await press(w, 'RESTORE'); await settle(w, 60);
  check('RESTORE opens its ticket with the change going back', !!t() && /40 → 30/.test(say(t())) && !calls(w, 'mcp_orders_revert').length, t() && say(t()));
  [...t().querySelectorAll('a')].find(x => say(x) === 'RESTORE').click(); await settle(w, 200);
  check('…and puts that one back', JSON.stringify(last(w, 'mcp_orders_revert')) === '{"rev":12}');
  w.document.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await settle(w, 60);
  await go(w, '#armada/orders/doctrine'); await settle(w, 200);
  check('doctrine: the version in force, reach by ambit, the real switches', /VERSION 7/.test(text(w)) && /WATER0 OF 41/.test(text(w)) && $$(w, '#workspace input').length > 3, text(w).slice(0, 300));
  await press(w, 'SAVE VERSION 8');
  check('…saving nothing says so', /NOTHING CHANGED/.test(text(w)) && !calls(w, 'mcp_protect_set').length);
  await go(w, '#armada/orders/doctrine/versions'); await settle(w, 200);
  check('…and its versions', /IN FORCE/.test(text(w)) && $$(w, '#workspace tbody tr').length > 1);
  await go(w, '#armada/orders/guards'); await settle(w, 300);
  check('who guards whom, across the armada', /GUARDS 31/.test(text(w)) && /UNGUARDED 6/.test(text(w)) && calls(w, 'mcp_guard_web').length === 1, text(w).slice(0, 300));
  w.close();
}
void named; void tap;
done();
