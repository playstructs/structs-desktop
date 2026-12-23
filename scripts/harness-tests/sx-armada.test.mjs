// Armada ▸ Field: every replicant as a square, who is picked, what they add up to; and the addresses the room answers to.
// Run from the repo root.
import { readFileSync } from 'node:fs';
import { check, done, settle, go, calls, text } from './_sx.mjs';
import { at, $, $$, say, btn, off, blank, named, tap } from './_armada.mjs';

/* ── The squares ── */
{
  const w = await at('#armada', 24, 'many'), A = w.ConsoleArmadaRoom, { lay } = A.pure;
  const G = (label, n, big = 0) => ({ label, n, big, rest: n - big }), inside = (r, wd, h) => r.at.flat().every(([x, y, s]) => x >= 0 && y >= 0 && x + s <= wd + .5 && y + s <= h + .5);
  for (const [n, wd, h] of [[1, 900, 400], [24, 900, 400], [240, 700, 260], [2412, 700, 230], [10000, 1200, 500]]) {
    const r = lay([G('127', Math.ceil(n / 2), Math.min(9, Math.floor(n / 4))), G('044', Math.floor(n / 2))].filter(g => g.n), wd, h);
    check(n + ' replicants all have a square inside the field', r && r.at.flat().length === n && inside(r, wd, h), r && r.at.flat().length + ' at ' + r.P);
  }
  const over = lay([G('A', 700, 30), G('B', 500)], 700, 260).at.flat(), seen = new Set(over.map(q => q[0] + '/' + q[1]));
  check('no two squares start at the same place', seen.size === over.length, seen.size + ' of ' + over.length);
  check('#armada opens on Field', /Show by/.test(text(w)) && !!$(w, '.ar-main'), w.location.hash);
  check('every icon on show is one the game has', !blank(w).length, blank(w).join());

/* ── Nobody picked, a group picked, one picked ── */
  const big = () => say($(w, '.ar-id')), rows = () => $$(w, '.ar-rows [data-id], .ar-rows > *');
  check('nobody picked: the figures are everyone\'s', /^24/.test(big()) && /Replicants/.test(big()), big());
  check('the table lists replicants by name, never two lines to a name', rows().length >= 2 && $$(w, '.ar-rows .ar-c-name').every(x => x.classList.contains('el')));
  w.ConsoleArmadaRoom.choose({ group: 'productive', label: 'Productive' }); await settle(w, 80);
  const n = w.ConsoleArmadaRoom.picked().length;
  check('a group picked: the figures are the group\'s, and ALL lets go', n > 0 && n < 24 && big().startsWith(String(n)) && !!btn(w, 'ALL'), big());
  btn(w, 'ALL').click(); await settle(w, 80);
  check('…ALL picks everyone again', /^24/.test(big()) && !w.ConsoleArmadaRoom.pick(), big());
  const leg = $$(w, '.ar-lg').find(x => /Working/.test(say(x))), c = Number(/(\d+)$/.exec(say(leg))[1]); leg.click(); await settle(w, 80);
  check('a line of the legend picks those it counts', w.ConsoleArmadaRoom.picked().length === c && big().startsWith(String(c)), big() + ' / ' + c);
  leg.click(); await settle(w, 80);

/* ── The bar's groups and the room are one choice ── */
  w.document.body.dispatchEvent(new w.KeyboardEvent('keydown', { key: '1', bubbles: true, cancelable: true })); await settle(w, 120);
  const g = w.ConsoleFrame.groups()[0];
  check('1 on the keyboard picks the first group here too', w.ConsoleArmadaRoom.picked().length === g.rows.length && big().includes(g.label), big());
  await go(w, '#armada/orders'); await settle(w, 120);
  check('…and it is still picked in Orders', w.ConsoleArmadaRoom.picked().length === g.rows.length && new RegExp(g.label, 'i').test(say($(w, '.od-hd'))), say($(w, '.od-hd')));
  await go(w, '#war'); await settle(w, 120);
  check('nothing here signs, and nothing of the room is left running', !calls(w, 'mcp_ticket_sign').length && !calls(w, 'mcp_order_players_set').length);
  w.close();
}

/* ── Every address the room took over ── */
{
  const w = await at('#command', 24, 'quiet'), tab = () => say($(w, '.sx-tabs [aria-current="page"], .fr-tabs [aria-current="page"], nav a[aria-current="page"]:not(.sx-rail-item)'));
  const lands = async (hash, want) => { await go(w, hash); await settle(w, 160); const main = $(w, '.ar-main'), is = main && (main.closest('.bh') ? 'behaviours' : $(w, '.od-form') ? 'settings' : $(w, '.od-keys') ? 'orders' : 'field'); check(hash + ' is ' + want, (is || 'kept') === want && !/NO SUCH|COULD NOT/.test(text(w)), is + ' ' + text(w).slice(0, 120)); };
  for (const [h, want] of [['#armada/roster', 'field'], ['#armada/roster/by/dark', 'field'], ['#armada/roster/by/productive', 'field'], ['#armada/production', 'field'], ['#armada/field/by/role', 'field'], ['#armada/orders', 'orders'], ['#armada/orders/raid', 'settings'],
    ['#armada/orders/rebuild_losses', 'settings'], ['#armada/sweep', 'settings'], ['#armada/raid', 'settings'], ['#armada/replicate', 'behaviours'], ['#armada/replication', 'behaviours'], ['#armada/behaviour', 'behaviours'], ['#armada/behaviours/raider', 'behaviours'],
    ['#armada/orders/revisions', 'kept'], ['#armada/orders/revisions/raid', 'kept'], ['#armada/orders/doctrine', 'kept'], ['#armada/orders/doctrine/versions', 'kept'], ['#armada/orders/standdown', 'kept'], ['#armada/orders/guards', 'kept']]) await lands(h, want);
  await go(w, '#armada/orders/raid'); await settle(w, 200);
  check('an Order\'s old address becomes its settings\'', w.location.hash === '#armada/settings/raid', w.location.hash);
  await go(w, '#armada/roster/1-9002'); await settle(w, 500);
  check('a replicant\'s old screen is its page', /@1-9002/.test(w.location.hash), w.location.hash);
  void tab; w.close();
}

/* ── One replicant, none, an older app, a failed read, a name made of markup ── */
{
  let w = await at('#armada/field', 1);
  check('one replicant fills the screen without a fault', /^1/.test(say($(w, '.ar-id'))) && /Replicant\b/.test(say($(w, '.ar-id'))), say($(w, '.ar-id'))); w.close();
  w = await at('#armada/field', 0);
  check('none: it says so and offers the way to make one', !/NaN|undefined/.test(text(w)) && (!!btn(w, /REPLICATE|MAKE/) || /NO REPLICANTS/i.test(text(w))), text(w).slice(0, 300)); w.close();
  w = await at('#armada/field', 24, 'failed');
  check('a roster that did not answer is a fault with TRY AGAIN, not an empty field', /DID NOT ANSWER|NOT READ/i.test(text(w)) && !!btn(w, /TRY AGAIN|READ AGAIN|RETRY/) && /^—/.test(say($(w, '.ar-id'))), text(w).slice(0, 300)); w.close();
  w = await at('#armada/field', 24, 'slow');
  check('a roster still on its way says it is reading', /READING/i.test(text(w)) && !/\b0 replicants/i.test(text(w)), text(w).slice(0, 200)); w.close();
  w = await at('#armada/field', 24, 'markup');
  check('a name made of markup stays text', !$(w, '#workspace img[src="x"], #workspace script') && !w.__PWNED__); w.close();
}

/* ── The rules, for all four files ── */
{
  const src = ['armada', 'orders', 'behaviours', 'kept'].map(f => readFileSync(new URL('../../frontend/console/rooms/' + f + '.js', import.meta.url), 'utf8')).join('\n');
  check('no markup from strings', !/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(src));
  check('the vocabulary holds', !/vplayer|virtual player|\bbot\b|\bcrew\b|\bhive\b|ledger|\bpay\b/i.test(src.replace(/mcp_[a-z_]+|hunt_bots_only|include_bait/g, '')));
  check('no colours of its own', !/#[0-9a-f]{3,6}\b(?![\w/])|rgba?\(/i.test(src.replace(/'#[a-z/][^']*'/g, '')));
}
void off; void named; void tap;
done();
