// Energy: power, grid, market, offers, vault — readings from the backend, every signed act through the ticket.
import { boot, text, calls, go, settle, check, done } from './_sx.mjs';

const open = (hash, fix = {}) => boot({ hash, rooms: ['energy'], fixtures: ['energy'], fix });
const float = w => w.document.querySelector('.sx-float');
const ftext = w => (float(w) ? float(w).textContent.replace(/\s+/g, ' ') : '');
const find = (root, sel, t) => [...root.querySelectorAll(sel)].find(n => n.textContent.trim() === t);
const btn = (w, t, root) => find(root || w.document.getElementById('workspace'), 'a', t);
async function press(w, t, root) { const b = btn(w, t, root); if (!b) throw Error('no control ' + t + ' in: ' + text(w).slice(0, 300)); b.click(); await settle(w, 60); }
const signT = (w, verb) => press(w, verb, float(w));
async function type(w, label, value) {
  const i = w.document.querySelector('#workspace input[aria-label="' + label + '"]');
  i.value = String(value); i.dispatchEvent(new w.Event('input', { bubbles: true })); await settle(w, 320);
}
const last = (w, cmd) => calls(w, cmd).at(-1)?.args;
const refuse = words => () => { throw words; };
const tabs = w => [...w.document.querySelectorAll('.sui-screen-nav-item')].map(a => a.textContent).join(' ');
const tab = w => w.document.querySelector('.sui-screen-nav-item.sui-mod-active')?.textContent;

/* ── Power ─────────────────────────────────────────────────────────────── */
let w = await open('#energy');
check('the five sub-tabs', tabs(w) === 'POWER GRID MARKET OFFERS VAULT', tabs(w));
let t = text(w);
check('power: load, usable and headroom come from the backend in watts', /LOAD9\.2KW/.test(t) && /USABLE10\.0KW/.test(t) && /HEADROOM800W/.test(t) && /OFFLINE1OF 4/.test(t), t.slice(0, 200));
check('power: sources name the reactor, the substation and the rental', /REACTOR 3-12/.test(t) && /SUBSTATION 4-12/.test(t) && /RENTED · 1500W400 BLOCKS/.test(t), t);
check('power: load is grouped by behaviour', /2 PRODUCTIVE2\.6KWONLINE/.test(t) && /1 BAIT300W1 OFFLINE/.test(t), t);
check('power: a dark player raises the offline view', /POWER DROPPED · 1 OFFLINE/.test(t) && /OFFLINE NOW/.test(t) && /VANTA-021 1-273/.test(t) && /ASK THE GUILD/.test(t));
check('power: the rental end is counted in time', /RENTAL ENDS IN 35 MIN/.test(t), t);
check('power: infuse readings', /ALPHA READY2,418/.test(t) && /COMMISSION4%/.test(t) && /KEEP BACK500/.test(t));
{
  const big = await open('#energy/power', { terminal_energy: { ...w.__FIX__.terminal_energy, room: 5440, unit: 'replicant' } });
  const row = [...big.document.querySelectorAll('#workspace .ln')].find(r => r.firstChild && r.firstChild.textContent === 'ROOM');
  // 20 characters at 9.3px and the row's gap fit the 224px box (208 inside); the old "ROOM FOR 5440 REPLICANTS" was 23.
  check('power: the room reading fits its box', !!row && row.lastChild.textContent === '5,440 REPLICANTS' && (row.firstChild.textContent + row.lastChild.textContent).length <= 20 && /224px/.test(row.closest('.sx-grid').style.gridTemplateColumns), row && row.textContent);
  check('power: room for one is singular', /ROOM1 STRUCT(?!S)/.test(t), t);
}
find(w.document, '#workspace a', 'VANTA-021 1-273').click();
check('a player row opens the dossier', w.location.hash === '#lab/lookup/object/1-273', w.location.hash);
w = await open('#energy/power', { viz_wall: a => { const v = w.__FIX__.viz_wall(a); return { ...v, cells: v.cells.map(c => ({ ...c, dark: false })) }; } });
t = text(w);
check('power: all online reads as load of usable, no alert', /LOAD9\.2KWOF 10\.0KW/.test(t) && /ONLINE4OF 4/.test(t) && !/DROPPED|FIX/.test(t), t.slice(0, 200));
await press(w, 'HOLD INFUSE');
check('hold infuse asks on a ticket first', /HOLD INFUSE/.test(ftext(w)) && calls(w, 'mcp_orders_hold').length === 0);
await signT(w, 'HOLD');
check('hold infuse holds the infuse order', JSON.stringify(last(w, 'mcp_orders_hold')) === '{"scope":{"ids":["infuse"]}}' && /HELD/.test(ftext(w)));

w = await open('#energy/power', { terminal_energy: refuse('could not read your power: timeout') });
check('power: a failed read shows the backend words and a retry', /COULD NOT READ YOUR POWER: TIMEOUT/.test(text(w)) && !!btn(w, 'TRY AGAIN'));
w = await open('#energy/power', { viz_wall: refuse('no snapshot yet'), terminal_energy: { ...(await open('#energy')).__FIX__.terminal_energy, headroom_mw: -300000, supply_mw: 8900000, online_plan: { infuse_g: 300, pause: [{ id: '5-9', name: 'Ore Extractor', draw_mw: 300000 }] } } });
t = text(w);
check('power: short without a roster reading still says short, and shows the unread roster', /POWER SHORT/.test(t) && /SHORT BY300W/.test(t) && /OFFLINE—/.test(t) && /NO SNAPSHOT YET/.test(t), t);
check('power: the fixes come from the backend plan', /RENT 300W/.test(t) && /INFUSE 300/.test(t) && /ORE EXTRACTORFREES 300W/.test(t));

w = await open('#energy/margins');
t = text(w);
check('margins: the old route lands on power ▸ margins', w.location.hash === '#energy/power/margins' && tab(w) === 'POWER' && /MARGINS/.test(t));
check('margins: short first, with supply against load', /SHORT1/.test(t) && t.indexOf('VANTA-021') < t.indexOf('VANTA-018') && /VANTA-021 1-2734-35W300W-295WSHORT/.test(t), t);

/* ── Infuse ────────────────────────────────────────────────────────────── */
w = await open('#energy/infusions');
await settle(w, 320);
t = text(w);
check('infuse: the old route lands on power ▸ infuse', w.location.hash === '#energy/power/infuse' && /INFUSE/.test(t));
check('infuse: defaults to what is held less the keep-back, and previews it', /YOU HAVE2,418/.test(t) && last(w, 'mcp_infusion_preview').amountUalpha === 1918000000 && last(w, 'mcp_infusion_preview').destinationId === '3-12');
check('infuse: after shows the backend estimate', /USABLE10\.0KW13\.8KW/.test(t) && /ALPHA2,418500/.test(t) && /INFUSE 1,918/.test(t), t);
check('infuse: reactors list commission and jail', /REACTOR 3-12 · AAA · 4%/.test(t) && /REACTOR 3-40 · BBB · 10% · JAILED/.test(t));
await type(w, 'Alpha', 600);
check('infuse: the amount is sent in ualpha', last(w, 'mcp_infusion_preview').amountUalpha === 600000000 && /INFUSE 600/.test(text(w)));
await press(w, 'INFUSE 600');
check('infuse: the ticket shows cost and what it leaves', /ALPHA600/.test(ftext(w)) && /ALPHA AFTER1,818/.test(ftext(w)) && calls(w, 'mcp_infusion_infuse').length === 0, ftext(w));
await signT(w, 'INFUSE');
check('infuse: signs with the reactor and amount', JSON.stringify(last(w, 'mcp_infusion_infuse')) === '{"address":"structs1you","reactorId":"3-12","amountUalpha":600000000}', JSON.stringify(last(w, 'mcp_infusion_infuse')));
await press(w, 'DONE', float(w));
check('infuse: reads again after signing', calls(w, 'mcp_infusions').length >= 2);
await type(w, 'Alpha', 9000);
check('infuse: a refusal is shown in the backend words and blocks the act', /THAT IS 9000 BUT THIS PLAYER HOLDS 2418 OF LIQUID ALPHA/.test(text(w)) && btn(w, 'INFUSE 9,000').hasAttribute('aria-disabled'), text(w));
check('infuse: holdings and pending are listed', /INFUSED · 1/.test(text(w)) && /TAKE BACK/.test(text(w)) && /COMING BACK · 1/.test(text(w)) && /REACTOR 3-40 JAILED/.test(text(w)));
await press(w, 'KEEP IT IN'); await signT(w, 'KEEP IN');
check('cancel a defusion: exact entry', JSON.stringify(last(w, 'mcp_infusion_cancel_defusion')) === '{"address":"structs1you","validator":"structsvaloper1aaa","creationHeight":"3894025","amountUalpha":2000000}');
await press(w, 'DONE', float(w));
await press(w, 'RESTART'); await signT(w, 'RESTART');
check('restart a jailed reactor', last(w, 'mcp_infusion_restart').reactorId === '3-40');
await go(w, '#energy/power/defuse/3-12'); await settle(w, 320);
check('take back: previews a defuse of what is infused', last(w, 'mcp_infusion_preview').op === 'defuse' && last(w, 'mcp_infusion_preview').amountUalpha === 50000000 && /WAIT4 D/.test(text(w)), text(w));
await press(w, 'TAKE BACK 50'); await signT(w, 'TAKE BACK');
check('take back: signs the defuse', JSON.stringify(last(w, 'mcp_infusion_defuse')) === '{"address":"structs1you","reactorId":"3-12","amountUalpha":50000000}');
await go(w, '#energy/power/move/3-12'); await settle(w, 320);
check('move: warns in the backend words', /COMMISSION RISES FROM 4\.0% TO 10\.0%/.test(text(w)) && last(w, 'mcp_infusion_preview').targetId === '3-40');
await press(w, 'MOVE 50'); await signT(w, 'MOVE');
check('move: signs the migrate', JSON.stringify(last(w, 'mcp_infusion_migrate')) === '{"address":"structs1you","fromReactorId":"3-12","toReactorId":"3-40","amountUalpha":50000000}');
w = await open('#energy/power/infuse', { mcp_infusions: refuse('primary identity not synced yet') });
check('infuse: failure state', /PRIMARY IDENTITY NOT SYNCED YET/.test(text(w)));

/* ── Grid ──────────────────────────────────────────────────────────────── */
w = await open('#energy/substations');
t = text(w);
check('grid: the old route lands on grid', w.location.hash === '#energy/grid' && tab(w) === 'GRID');
check('grid: substations with kind, cap, players and state', /NORTH RING 4-12OWN1\.5KW4OK/.test(t) && /OH ENTRY 4-3GUILD5W4,8521 OFF/.test(t), t);
check('grid: allocations name what is shared, rented and sold', /YOU4-122\.0KWSHARED/.test(t) && /1-884-122\.0KWRENTED/.test(t) && /YOU4-125\.0KWSELLING/.test(t), t);
check('grid: substations carry the message icon', w.document.querySelectorAll('#workspace td.sx-door a.door').length === 2);
w.document.querySelector('#workspace td.sx-door a.door').click();
check('the message icon goes to messages', w.location.hash === '#comms', w.location.hash);
w = await open('#energy/grid', { terminal_substations: refuse('substations unavailable'), viz_wall: { cells: [], substations: [] }, terminal_energy: { ...w.__FIX__.terminal_energy, substation: { id: '', connections: 1 }, destinations: [], rentals: [], selling: null } });
check('grid: empty and unread states', /SUBSTATIONS UNAVAILABLE/.test(text(w)) && /NO ALLOCATIONS/.test(text(w)) && /NOT CONNECTED/.test(text(w)), text(w));

w = await open('#energy/station/4-12');
t = text(w);
check('substation: the old route opens it under grid', w.location.hash === '#energy/grid/4-12' && tab(w) === 'GRID');
check('substation: readings and its players', /NORTH RING 4-12YOURS/.test(t) && /CAPACITY10\.0KW/.test(t) && /CAP EACH1\.5KW/.test(t) && /CONNECTED4/.test(t) && /VANTA-018 1-2711\.2KW1\.5KW300WAT CAP/.test(t), t);
check('substation: asks for its own players only', last(w, 'viz_wall').station === '4-12');
check('substation: fed by what you give and rent', /FED BYYOU2\.0KW1-882\.0KW/.test(t), t);
await press(w, 'SET CAP'); await settle(w, 320);
check('set cap: previews the current cap in milliwatts', w.location.hash === '#energy/grid/4-12/cap' && last(w, 'terminal_substation_preview').args.value === '1500000');
await type(w, 'Cap per connection in watts', 1200);
t = text(w);
check('set cap: shows who loses power before signing', last(w, 'terminal_substation_preview').args.value === '1200000' && /SHARE EACH1\.5KW→1\.2KW/.test(t) && /LOSE POWER1 PLAYERS/.test(t) && /1-272/.test(t) && /1 CONNECTED PLAYER\(S\) LOSE POWER/.test(t), t);
await press(w, 'CAP AT 1.2KW');
check('set cap: ticket first', /LOSE POWER1/.test(ftext(w)) && calls(w, 'terminal_substation_action').length === 0);
await signT(w, 'CAP AT 1.2KW');
check('set cap: signs the reviewed cap', JSON.stringify(last(w, 'terminal_substation_action')) === JSON.stringify({ substationId: '4-12', action: 'connection_max', args: { value: '1200000', review_key: 'a'.repeat(64) } }), JSON.stringify(last(w, 'terminal_substation_action')));
w = await open('#energy/grid/4-12/cap', { terminal_substation_preview: a => ({ ...w.__FIX__.terminal_substation_preview(a), ok: false, problems: ['4-12 is closing and no longer takes changes'] }) });
await settle(w, 320);
check('set cap: a refusal is shown and blocks the act', /4-12 IS CLOSING AND NO LONGER TAKES CHANGES/.test(text(w)) && [...w.document.querySelectorAll('#workspace a.sui-screen-btn')].at(-1).hasAttribute('aria-disabled'));
w = await open('#energy/grid/4-12/cap');
await type(w, 'Cap per connection in watts', 1200); await press(w, 'CAP AT 1.2KW');
w.__FIX__.terminal_substation_action = refuse('refused: 4-12 is closing and no longer takes changes');
await signT(w, 'CAP AT 1.2KW');
check('set cap: a refusal at signing stays on the ticket', /REFUSED: 4-12 IS CLOSING/.test(ftext(w)));

w = await open('#energy/distribution/4-12'); await settle(w, 320);
t = text(w);
check('allocation: the old route lands on new allocation', w.location.hash === '#energy/grid/allocate/4-12' && /NEW ALLOCATION/.test(t));
check('allocation: from the held players, to their substations', /YOU 1-194/.test(t) && /VANTA-018 1-271/.test(t) && /4-12 · JOINED/.test(t) && /GIVING 2\.0KW/.test(t), t);
await type(w, 'Power in watts', 400);
t = text(w);
check('allocation: the estimate is the backend’s', JSON.stringify(last(w, 'terminal_contribution_estimate')) === '{"substationId":"4-12","changeMw":400000}' && /SPARE AFTER400W/.test(t) && /EACH AFTER1\.6KW/.test(t), t);
await press(w, 'ALLOCATE 400W');
check('allocation: ticket shows what it leaves', /ADDS400W/.test(ftext(w)) && /TOTAL THERE2\.4KW/.test(ftext(w)) && /SPARE AFTER400W/.test(ftext(w)), ftext(w));
await signT(w, 'ALLOCATE 400W');
check('allocation: signs the plan against the reviewed sharing', JSON.stringify(last(w, 'terminal_contribute_power')) === '{"plan":{"operator":"1-194","player":"1-194","destination":"4-12","additional":400000,"sharing":{"allocation_id":"6-3","power_mw":2000000}}}', JSON.stringify(last(w, 'terminal_contribute_power')));
check('allocation: confirms the new total', /GIVING 2\.4KW/.test(ftext(w)));
await press(w, 'DONE', float(w)); await settle(w, 320);
await press(w, 'STOP'); await signT(w, 'STOP');
check('allocation: stop sends zero', last(w, 'terminal_contribute_power').plan.additional === 0);
w = await open('#energy/grid/allocate/4-12', { terminal_contribute_power: { ok: false, created: '6-83', error: 'Created 6-83. Check its connection to 4-12 before retrying: timeout' } });
await type(w, 'Power in watts', 100); await press(w, 'ALLOCATE 100W'); await signT(w, 'ALLOCATE 100W');
check('allocation: a partial result is shown as a failure in its own words', /CREATED 6-83\. CHECK ITS CONNECTION/.test(ftext(w)));

w = await open('#energy/guild');
t = text(w);
check('guild grid: the old route reads the guild’s substations', w.location.hash === '#energy/grid/guild' && last(w, 'viz_wall').scope === 'guild:0-1' && /ORBITAL HYDRO 0-1/.test(t) && /4-3115W25\.0KW295W/.test(t), t);

/* ── Market ────────────────────────────────────────────────────────────── */
w = await open('#energy/market');
t = text(w);
check('market: offers with rate, size, term and day price', /TIDEWRIGHT1 ALPHA4\.0KW9M–7H16,302/.test(t) && /CINDER WORKS2 TIDE12\.5KW9M–1D39,125/.test(t) && /SABLE GRID3 ALPHA400W4M–44MGUILD/.test(t), t);
check('market: what you rent', /YOU RENT/.test(t) && /1-882\.0KW400ENDING/.test(t), t);
check('market: the quote starts at the provider minimum and totals in its denom', /QUOTE · TIDEWRIGHT/.test(t) && /TOTAL10 ALPHA/.test(t) && /YOUR SHARE25W/.test(t) && /TO4-12/.test(t), t);
check('market: providers carry the message icon', w.document.querySelectorAll('#workspace td.sx-door a.door').length === 4);
{
  const heads = [...w.document.querySelectorAll('#workspace table.t')[0].querySelectorAll('thead th')].map(h => h.textContent).filter(Boolean);
  check('market: the rate columns are named plainly', heads.join('|') === 'PROVIDER|RATE|UP TO|TERM|PER DAY' && !/KW·BLK|KW·DAY/.test(text(w)), heads.join('|'));
  const rows = [...w.document.querySelectorAll('#workspace table.t')[0].querySelectorAll('tbody tr')], names = rows.map(r => r.firstChild.textContent);
  check('market: what can be rented leads, closed offers follow, your own come last', names.join('|') === 'TIDEWRIGHT|CINDER WORKS|SABLE GRID|YOURS10-31', names.join('|'));
  const own = rows[3];
  check('market: your own offer is marked YOURS in the hint tone', own.querySelector('.sui-text-hint').textContent === 'YOURS' && [...own.querySelectorAll('td .sui-text-label')].every(l => l.classList.contains('sui-text-hint') || l.closest('a')), own.textContent);
  check('market: your own offer is never the quote', /QUOTE · TIDEWRIGHT/.test(text(w)) && !own.classList.contains('sx-on') && /3 OF 3/.test(text(w)), text(w).slice(0, 200));
  check('market: YOU RENT is a box of the table’s own column', (() => { const s = [...w.document.querySelectorAll('#workspace .sx-sec')].find(x => x.firstChild.textContent === 'YOU RENT'); return s.parentElement === w.document.querySelectorAll('#workspace table.t')[0].parentElement.parentElement; })());
  check('market: the quote names the day price', /ALPHA · KW · DAY16,302/.test(text(w)), text(w));
  own.click(); await settle(w, 80);
  check('market: your own offer opens under OFFERS, not as a quote', w.location.hash === '#energy/offers/10-31' && calls(w, 'mcp_energy_rent').length === 0, w.location.hash);
  const cheap = JSON.parse(JSON.stringify(w.__FIX__.terminal_market));
  cheap.providers[1].provider.alpha_per_kw_day = 0.005455090909090909; cheap.providers[2].provider.alpha_per_kw_day = 0.3091560335310851;
  const w2 = await open('#energy/market/10-31', { terminal_market: cheap });
  check('market: a day price under one Alpha is not rounded to nothing', /TIDEWRIGHT1 ALPHA4\.0KW9M–7H0\.0055/.test(text(w2)) && /CINDER WORKS2 TIDE12\.5KW9M–1D0\.31/.test(text(w2)), text(w2).slice(0, 300));
  check('market: a route naming your own offer still quotes someone else', /QUOTE · TIDEWRIGHT/.test(text(w2)));
  const w3 = await open('#energy/market', { terminal_market: { providers: cheap.providers.slice(0, 1) }, terminal_agreements: { player: '1-194', height: 1, bought: [], sold: [] } });
  check('market: with only your own offers there is nothing to quote', /QUOTENO OFFERS/.test(text(w3)) && /YOURS10-31/.test(text(w3)) && /0 OF 0/.test(text(w3)) && !/RENT \d/.test(text(w3)), text(w3));
  check('market: an empty YOU RENT is a padded box, a full one holds its table edge to edge', !w3.document.querySelector('#workspace .sx-sec.sx-flush') && !![...w.document.querySelectorAll('#workspace .sx-sec.sx-flush')].length);
  w = await open('#energy/market');
}
await type(w, 'Capacity in watts', 1000); await type(w, 'Duration in blocks', 100);
check('market: capacity × blocks × rate', /TOTAL100 ALPHA/.test(text(w)) && /YOUR SHARE250W/.test(text(w)) && !!btn(w, 'RENT 1.0KW'), text(w));
await press(w, 'RENT 1.0KW');
check('market: rent ticket shows the whole cost before signing', /TOTAL100 ALPHA/.test(ftext(w)) && /LANDS ON4-12/.test(ftext(w)) && calls(w, 'mcp_energy_rent').length === 0, ftext(w));
await signT(w, 'RENT');
check('market: rent signs provider, milliwatts and blocks', JSON.stringify(last(w, 'mcp_energy_rent')) === '{"providerId":"10-7","capacity":1000000,"duration":100}' && /RENTED · 11-44/.test(ftext(w)));
await type(w, 'Capacity in watts', 9000);
check('market: outside the published range cannot be rented', btn(w, 'RENT 9.0KW').hasAttribute('aria-disabled'));
w.document.querySelectorAll('#workspace tbody tr')[1].click(); await settle(w);
check('market: a guild-token offer totals in that token', /QUOTE · CINDER WORKS/.test(text(w)) && /TOTAL200 TIDE/.test(text(w)) && !/YOU HAVE/.test(text(w).split('QUOTE')[1]), text(w));
w = await open('#energy/market/10-7', { mcp_energy_rent: refuse('capacity must be between 100000 and 4000000') });
await press(w, 'RENT 100W'); await signT(w, 'RENT');
check('market: a refusal stays on the ticket in the backend words', /CAPACITY MUST BE BETWEEN 100000 AND 4000000/.test(ftext(w)));
await press(w, 'CANCEL', float(w));
check('market: after a refusal the room says nothing was spent and offers ways on', /RENT REFUSED/.test(text(w)) && /capacity must be between/.test(text(w)) && /NOTHING WAS SPENT/.test(text(w)) && /SWEEP ALPHA FIRST/.test(text(w)));
w = await open('#energy/market/compare', { terminal_market: { providers: [] }, terminal_agreements: { player: '1-194', height: 1, bought: [], sold: [] } });
check('market: empty states', w.location.hash === '#energy/market' && /NO OFFERS/.test(text(w)) && /NOTHING RENTED/.test(text(w)));
w = await open('#energy/market', { terminal_energy: { ...w.__FIX__.terminal_energy, substation: { id: '', connections: 1 } } });
check('market: not connected cannot rent', /NOT CONNECTED/.test(text(w)) && btn(w, 'RENT 100W').hasAttribute('aria-disabled'));

/* ── Offers ────────────────────────────────────────────────────────────── */
w = await open('#energy/market/agreements');
t = text(w);
check('offers: the old agreements route lands on offers', w.location.hash === '#energy/offers' && tab(w) === 'OFFERS');
check('offers: your offer with what is sold and earned', /OFFER 10-31OPEN/.test(t) && /SOLD2\.0KWOF5\.0KW/.test(t) && /RATE2 ALPHA/.test(t) && /EARNED1,840 ALPHA/.test(t), t);
check('offers: agreements both ways, and ended rentals', /AGREEMENTS · 2/.test(t) && /1-88IN2\.0KW400ENDING/.test(t) && /1-77OUT2\.0KW10,000ACTIVE/.test(t) && /11-1210-11300W4,016,302/.test(t), t);
check('offers: spare to sell and income', /SPARE TO SELL900W/.test(t) && /EARNING 212 A DAY/.test(t) && !!btn(w, 'RENEW 1-88'));
await press(w, 'COLLECT');
check('collect earnings: previewed, then a ticket', last(w, 'terminal_provider_preview').action === 'withdraw' && /COLLECTS1,840 ALPHA/.test(ftext(w)) && calls(w, 'terminal_provider_action').length === 0, ftext(w));
await signT(w, 'COLLECT');
check('collect earnings: signs withdraw', JSON.stringify(last(w, 'terminal_provider_action')) === '{"providerId":"10-31","action":"withdraw","args":{}}');
w = await open('#energy/offers', { terminal_providers: { ok: true, owner: '1-194', height: 1, providers: [] }, terminal_agreements: refuse('could not list agreements: timeout'), terminal_rental_history: refuse('The guild index is still catching up.') });
check('offers: empty and unread states each in their place', /NOTHING OFFERED/.test(text(w)) && /COULD NOT LIST AGREEMENTS: TIMEOUT/.test(text(w)) && /THE GUILD INDEX IS STILL CATCHING UP/.test(text(w)), text(w));

w = await open('#energy/offers/10-31');
t = text(w);
check('an offer: terms and its agreements', /OFFER 10-31OPEN/.test(t) && /RATE2ALPHA KW·BLOCK/.test(t) && /1-772\.0KW10,0004,060,000/.test(t), t);
w.document.querySelector('#workspace input[type=radio]:not(:checked)').click(); await settle(w, 80);
check('an offer: who can rent is previewed then signed', last(w, 'terminal_provider_preview').action === 'access' && /OFFER 10-31/.test(ftext(w)));
await signT(w, 'SET');
check('an offer: access signs the policy', JSON.stringify(last(w, 'terminal_provider_action').args) === '{"policy":"guild"}', JSON.stringify(last(w, 'terminal_provider_action')));
await press(w, 'DONE', float(w));
await press(w, 'DELETE');
check('delete an offer: warns about open agreements in the backend words', /OPEN AGREEMENTS1/.test(ftext(w)) && /close at the provider penalty/.test(ftext(w)));
await press(w, 'CANCEL', float(w));
w.__FIX__.terminal_provider_preview = a => ({ ok: false, problems: ['the smallest contract cannot be 0'], provider_id: a.providerId, action: a.action });
await press(w, 'COLLECT');
check('an offer: a refused preview is shown, nothing is signed', /THE SMALLEST CONTRACT CANNOT BE 0/.test(text(w)) && !float(w));

w = await open('#energy/market/sell');
t = text(w);
check('offer terms: the old sell route; already selling grows the offer', w.location.hash === '#energy/offers/new' && /OFFER MORE/.test(t) && /THROUGH10-31/.test(t) && /OFFERED NOW5\.0KW/.test(t), t);
await type(w, 'Watts offered', 500);
check('offer terms: under 1 KW is not offered', /AT LEAST 1 KW/.test(text(w)));
await type(w, 'Watts offered', 1000); await press(w, 'OFFER 1.0KW MORE'); await signT(w, 'OFFER');
check('offer terms: signs the sale', JSON.stringify(last(w, 'mcp_energy_sell')) === '{"powerMw":1000000,"rate":1,"maxDays":1}' && /OFFERING 5\.5KW/.test(ftext(w)), ftext(w));
w = await open('#energy/offers/new', { terminal_energy: { ...w.__FIX__.terminal_energy, selling: null, spare_mw: 2000000 }, mcp_energy_sell: { ok: true, allocation_id: '6-57', substation_id: '4-13' } });
await type(w, 'Rate', 2); await type(w, 'Longest term in days', 3);
check('offer terms: a new offer prices by KW · block and shows the day earnings', /NEW OFFER/.test(text(w)) && /EARNS UP TO 65,208 A DAY/.test(text(w)), text(w));
await press(w, 'OPEN OFFER'); await signT(w, 'OPEN');
check('offer terms: a new offer signs power, rate and days', JSON.stringify(last(w, 'mcp_energy_sell')) === '{"powerMw":2000000,"rate":2,"maxDays":3}');

w = await open('#energy/market/extend/11-40');
t = text(w);
check('an agreement: the old extend route opens it', w.location.hash === '#energy/offers/11-40' && /1-88 → 1-194ENDING/.test(t));
check('an agreement: power, time left, terms, what ends with it', /POWER2\.0KW/.test(t) && /LEFT400BLOCKS · 35 MIN/.test(t) && /PER BLOCK6ALPHA/.test(t) && /YOU LOSE500W/.test(t) && /HEADROOM AFTER300W/.test(t), t);
await type(w, 'Blocks to add', 1000); await press(w, 'RENEW 1,000 BLOCKS');
check('renew: reads the terms and prices the extension', calls(w, 'terminal_agreement_terms').length === 1 && /COSTS6,000 ALPHA/.test(ftext(w)) && /ENDS AFTER4,051,400/.test(ftext(w)), ftext(w));
await signT(w, 'RENEW');
check('renew: signs the reviewed terms and the new end block', last(w, 'terminal_extend_agreement').endBlock === '4051400' && last(w, 'terminal_extend_agreement').reviewed.agreement === '11-40');
w = await open('#energy/offers/11-40', { terminal_extend_agreement: { state: 'refused', reason: 'Agreement or price changed. Review the current terms.' } });
await press(w, 'RENEW 5,400 BLOCKS'); await signT(w, 'RENEW');
check('renew: a refusal is shown in the backend words', /AGREEMENT OR PRICE CHANGED/.test(ftext(w)));
w = await open('#energy/offers/11-41');
check('a sold agreement cannot be renewed by you', /1-194 → 1-77/.test(text(w)) && !/RENEW/.test(text(w)));
w = await open('#energy/offers/11-12');
check('an ended rental opens from history', /AGREEMENT 11-12ENDED/.test(text(w)) && /POWER300W/.test(text(w)));
w = await open('#energy/offers/11-999');
check('an unknown agreement says so', /AGREEMENT NOT FOUND/.test(text(w)));

/* ── Vault ─────────────────────────────────────────────────────────────── */
w = await open('#energy/transfers');
t = text(w);
check('vault: the old transfers route lands on vault', w.location.hash === '#energy/vault' && tab(w) === 'VAULT');
check('vault: what you hold, what replicants hold, what waits', /ALPHA2,418/.test(t) && /ON REPLICANTS42,2002 OF THEM/.test(t) && /TO COLLECT612ALPHA/.test(t), t);
check('vault: holdings; ore cannot be sent', /HYDRO · 0-14,200SEND/.test(t) && /ALPHA · HELD BACK612COLLECT/.test(t) && /ORE12STAYS/.test(t), t);
check('vault: sweep preview from the backend', /READY41,200 ALPHA/.test(t) && /FROM2 OF 3/.test(t) && /KEEPS BACK500 EACH/.test(t) && last(w, 'mcp_mass_action').request.mode === 'dry_run' && last(w, 'mcp_mass_action').request.args.keep_reserve === 500, t);
check('vault: the last sweep and who failed', /LAST SWEEP/.test(t) && /SWEPT40,000 ALPHA/.test(t) && /SENT1 OF 2/.test(t) && /ACCOUNT SEQUENCE MISMA/.test(t));
await press(w, 'SWEEP NOW');
check('sweep: ticket first', /READY41,200 ALPHA/.test(ftext(w)) && /SENDER CHARGERESETS/.test(ftext(w)) && calls(w, 'mcp_mass_action').every(c => c.args.request.mode === 'dry_run'));
await signT(w, 'SWEEP');
const ex = last(w, 'mcp_mass_action').request;
check('sweep: executes the reviewed plan', ex.mode === 'execute' && ex.plan.length === 2 && ex.plan[0].amount_ualpha === '40000000000' && ex.args.to_owner_id === '1-194' && /SWEEPING 2/.test(ftext(w)));
await press(w, 'DONE', float(w));
const reads = calls(w, 'mcp_inventory').length;
w.__EMIT__('board-mass-done', { job_id: 'x', action: 'sweep_alpha', ok: 2, failed: 0, total: 2 }); await settle(w, 80);
check('sweep: reads again when the sweep finishes', calls(w, 'mcp_inventory').length > reads);
w.document.querySelector('#workspace input[type=checkbox]').click(); await settle(w, 120);
check('sweep by itself: saves the order setting', last(w, 'mcp_config_set').payload.loop === 'sweep' && last(w, 'mcp_config_set').payload.config.enabled === false);

const fill = async (label, v) => { const i = w.document.querySelector('#workspace input[aria-label="' + label + '"]'); i.value = v; i.dispatchEvent(new w.Event('input', { bubbles: true })); await settle(w, 20); };
await fill('To', 'sable'); await fill('Amount', '40');
find(w.document.getElementById('workspace'), 'a[role=button]', 'HYDRO').click(); await settle(w, 20);
await press(w, 'SEND 40 HYDRO');
check('send: a name is looked up, the preview comes from the backend', last(w, 'mcp_send_lookup').query === 'sable' && JSON.stringify(calls(w, 'mcp_ticket_preview')[0].args) === '{"act":"send","args":{"from":"1-194","denom":"uguild.0-1","to":[{"player":"1-1204","amount":40000000}]}}', JSON.stringify(calls(w, 'mcp_ticket_preview')[0]?.args));
check('send: the ticket shows what it leaves', /YOU4200 → 4160 HYDRO/.test(ftext(w)) && /1-1204\+40 HYDRO/.test(ftext(w)) && calls(w, 'mcp_ticket_sign').length === 0 && /LEAVES4160 HYDRO/.test(text(w)), ftext(w));
await signT(w, 'SEND');
check('send: signs as the reviewed signer', last(w, 'mcp_ticket_sign').args.expect_signer === '1-194' && last(w, 'mcp_ticket_sign').args.to[0].amount === 40000000 && /SENT TO 1-1204/.test(ftext(w)));
await press(w, 'DONE', float(w));
await fill('To', '1-271'); await fill('Amount', '9999'); await press(w, 'SEND 9999 ALPHA');
check('send: a refusal is shown in the backend words, nothing signed', /SEND NOT SENT · 9999 OF 2418 HELD/.test(text(w)) && !float(w) && calls(w, 'mcp_ticket_sign').length === 1, text(w));
await fill('To', 'nobody'); await fill('Amount', '1'); await press(w, 'SEND 1 ALPHA');
check('send: an unknown name says so', /NOBODY NAMED NOBODY/.test(text(w)));
await press(w, 'COLLECT');
check('collect: previewed on a ticket', /COLLECTS612 ALPHA/.test(ftext(w)) && calls(w, 'mcp_collect_retained').length === 0, ftext(w));
await signT(w, 'COLLECT');
check('collect: signs for the player', last(w, 'mcp_collect_retained').player === '1-194');
w = await open('#energy/vault', { mcp_inventory: refuse('no wallet address known yet'), });
check('vault: failure state', /NO WALLET ADDRESS KNOWN YET/.test(text(w)));
w = await open('#energy/vault', { mcp_inventory: { player: { player_id: '1-194' }, assets: [], team: {}, bank_error: null }, mcp_mass_action: refuse('another mass job is already running'), mcp_latest_sweep: null });
check('vault: empty and unread sweep', /NOTHING HELD/.test(text(w)) && /ANOTHER MASS JOB IS ALREADY RUNNING/.test(text(w)) && /NOTHING TO SEND/.test(text(w)) && btn(w, 'SWEEP NOW').hasAttribute('aria-disabled'), text(w));

/* ── Routes and rules ──────────────────────────────────────────────────── */
for (const [from, to] of [['#energy/production', '#energy/power'], ['#energy/providers/4-12', '#energy/offers'], ['#energy/market/providers', '#energy/offers'], ['#energy/substations/4-3', '#energy/grid/4-3'], ['#energy/guild/0-7', '#energy/grid/guild/0-7'], ['#energy/station/4-12/members/incomplete', '#energy/grid/4-12']]) {
  await go(w, from);
  check('route ' + from + ' → ' + to, w.location.hash === to, w.location.hash);
}
const src = (await import('node:fs')).readFileSync(new URL('../../frontend/console/room-energy.js', import.meta.url), 'utf8');
check('no markup from strings', !/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(src));
check('vocabulary', !/VPLAYER|VIRTUAL PLAYER|\bBOTS?\b|LEDGER|\bCREW\b|\bHIVE\b|\bPOOL\b|\bPAY\b|\bTRANSFER|\bDELIVER/.test(src));
done();
