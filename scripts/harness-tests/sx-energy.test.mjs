// Energy: Network, Capacity and Stations (rooms/energy.js, capacity.js, stations.js), and every address the room had before.
// The market is in sx-energy-market, the pages of a station, an allocation, an offer, a rental and a reactor in sx-energy-pages.
import { readFileSync } from 'node:fs';
import { at, text, calls, go, settle, check, done, say, $, $$, ftext, float, last, off, spot, tap, press, sign, type, pick, refuse, same, words, KEY } from './_energy.mjs';

const nav = w => say($(w, '.sui-screen-nav-item[aria-current="page"]'));

/* ── Network ── */
let w = await at('#energy');
check('Energy has four screens and opens on Network', $$(w, '.sui-screen-nav-item').map(say).join('|') === 'NETWORK|CAPACITY|STATIONS|MARKET' && nav(w) === 'NETWORK', nav(w));
let t = text(w);
check('network: what makes your power, the largest first, and what can be shot', /MADE BY.*GENERATOR6\.7KWCan be shot.*YOUR STATION1\.5KW.*AAA1\.2KWCan't be shot/.test(t), t.slice(0, 400));
check('network: where it goes, each with its players and what each gets', /NORTH RING1\.5KW4 players1\.5KW each/.test(t) && /LORRAINE-HAMILTON'S STATION0\.5KW2 players/.test(t), t.slice(0, 500));
check('network: what each loss would take, the worst first', /IF YOU LOSEPLAYERS DARKFALLS(FIELD )?GENERATOR42 of 2AAA21 of 2YOUR STATION1Holds/.test(t), t);
check('network: who is dark now is one press away', /1 DARK NOW/.test(t) && !!spot(w, 'dark'));
await tap(w, 'out6-3');
check('network: one route opens what may be done to it', /NORTH RING6-31\.5KW/.test(text(w)) && ['set', 'move', 'split2', 'split4', 'stop', 'open'].every(x => !!spot(w, x)), text(w).slice(-300));
await tap(w, 'split2', 300);
check('network: a split is previewed, and nothing is signed yet', last(w, 'mcp_grid_preview').act === 'split' && last(w, 'mcp_grid_preview').args.parts === 2 && !!float(w) && !calls(w, 'mcp_grid_act').length, ftext(w));
await press(w, 'CANCEL', float(w));
await tap(w, 'stop', 300);
check('network: stopping one says what it ends', last(w, 'mcp_grid_preview').act === 'stop' && /1\.5KW/.test(ftext(w)), ftext(w));
await sign(w, 'STOP IT');
check('network: and signs that one, against its preview', same(last(w, 'mcp_grid_act'), { act: 'stop', args: { allocation: '6-3' }, reviewed: KEY }), JSON.stringify(last(w, 'mcp_grid_act')));
w.close();
{
  /* A route that fell and can't be put back: whose power ran out, and how much fell. */
  const seen = await at('#energy'), over = JSON.parse(JSON.stringify(seen.__FIX__.mcp_power_overview)), me = over.player_id; seen.close();
  const fell = source => at('#energy/network', { mcp_power_overview: { ...over, gone: [{ id: '6-77', source, destination: '4-12', power_mw: 990000000, at_ms: Date.now() - 6e5 }], grid: { ...over.grid, sources: (over.grid.sources || []).filter(q => q.id !== source) } } });
  w = await fell('1-9001'); check("network: a lost route from another account says its source is short, not you", /1 FELL/.test(text(w)) && /990(\.0)?KW\. Its source has none to spare/i.test(text(w)) && !/You have none/i.test(text(w)) && off(spot(w, 'put')), text(w).slice(-300)); w.close();
  w = await fell(me); check('network: …and one of your own says you are', /You have none to spare/i.test(text(w)), text(w).slice(-300)); w.close();
}
{
  w = await at('#energy/network', { mcp_power_overview: refuse('the grid was not read') });
  check('network: a grid that was not read says so, never zero', /THE GRID WAS NOT READ/i.test(text(w)) && !/\b0W\b/.test(text(w)), text(w).slice(0, 300)); w.close();
}

/* ── Capacity ── */
w = await at('#energy/capacity'); t = text(w);
check('capacity: five things to do about power, each with its size and its cost', ['rent', 'infuse', 'ask', 'give', 'sell'].every(x => !!spot(w, x)) && /RENT POWER12\.5KW/.test(t) && /INFUSE\+231KWFor 241g/.test(t) && /ASK YOUR GUILDFree/.test(t) && /GIVE TO A STATION0\.8KW/.test(t) && /SELL POWER7KW/.test(t), t.slice(0, 500));
check('capacity: the next day is under it, with when it runs short', /NEXT 24 HOURSSHORT IN 35 MIN/.test(t), t.slice(-200));
await tap(w, 'infuse', 400);
check('infuse: the reactor that adds most leads, previewed before anything is signed', /INFUSE CINDER3-2/.test(text(w)) && last(w, 'mcp_infusion_preview').op === 'infuse' && last(w, 'mcp_infusion_preview').destinationId === '3-2' && !calls(w, 'mcp_infusion_infuse').length, text(w));
await type(w, 'Alpha to infuse, in grams', 600);
check('infuse: the amount typed is the amount asked about, in millionths', last(w, 'mcp_infusion_preview').amountUalpha === 600000000 && /INFUSE 600g/.test(say(spot(w, 'go'))), say(spot(w, 'go')));
await tap(w, 'pick3-12', 400);
check('infuse: your guild\'s reactor can be picked, and the amount stays', last(w, 'mcp_infusion_preview').destinationId === '3-12' && last(w, 'mcp_infusion_preview').amountUalpha === 600000000);
await tap(w, 'go', 200); await sign(w, 'INFUSE');
check('infuse: signs that reactor and amount', same(last(w, 'mcp_infusion_infuse'), { address: 'structs1you', reactorId: '3-12', amountUalpha: 600000000 }), JSON.stringify(last(w, 'mcp_infusion_infuse')));
w.close();
{
  /* The chain lets you give what your own structs run on: it is said, as you. */
  w = await at('#energy/capacity/give/4-3'); await type(w, 'Power to give', '3 kw'); check('give: past what you have over, it says you go dark', /you go dark: your own structs/i.test(text(w)), text(w).slice(-400)); w.close();
  w = await at('#energy/capacity/infuse'); await type(w, 'Alpha to infuse, in grams', '12.5'); check('infuse: part of a gram is taken as typed', last(w, 'mcp_infusion_preview').amountUalpha === 12500000, JSON.stringify(last(w, 'mcp_infusion_preview')));
  await type(w, 'Alpha to infuse, in grams', 'abc'); check('infuse: what is no amount shuts the button', off(spot(w, 'go')) && /Say how much Alpha/i.test(text(w)), text(w).slice(-300)); w.close();
  w = await at('#energy/capacity/infuse/500'); check('infuse: an amount in the address is taken', last(w, 'mcp_infusion_preview').amountUalpha === 500000000);
  await tap(w, 'pick5-2300', 500); t = text(w);
  check('a generator: burned for good is said before the button, in the button', /NEVERComes back/.test(t) && /GONEIf it is shot/.test(t) && /^BURN 500g/.test(say(spot(w, 'go'))) && spot(w, 'go').classList.contains('sui-mod-destructive'), t);
  await tap(w, 'go', 200); check('a generator: asks once more', /BURNED FOR GOOD/.test(ftext(w)) && /COMES BACKNEVER/.test(ftext(w)) && !calls(w, 'mcp_ticket_sign').length, ftext(w));
  await sign(w, 'BURN'); check('a generator: signs that generator and amount, as the reviewed signer', same(last(w, 'mcp_ticket_sign'), { act: 'infuse', args: { generator: '5-2300', alpha: 500, expect_signer: '1-194' } }), JSON.stringify(last(w, 'mcp_ticket_sign'))); w.close();
  w = await at('#energy/capacity/infuse', { mcp_infusion_preview: { ok: false, refusal: 'reactor 3-2 is at its stake cap', warnings: [], facts: {} } });
  check('infuse: a refusal is in the backend\'s words, and shuts the button', /reactor 3-2 is at its stake cap/i.test(text(w)) && off(spot(w, 'go')), text(w)); w.close();
  w = await at('#energy/capacity/infuse', { mcp_infusions: refuse('primary identity not synced yet') });
  check('infuse: not read says so', /PRIMARY IDENTITY NOT SYNCED YET/i.test(text(w)), text(w)); w.close();
}
{
  w = await at('#energy/capacity/give/4-3?need=10270&for=1-4384'); const a = () => last(w, 'mcp_grid_preview').args;
  check('give: it opens on what the player who asked needs', a().to === '4-3' && a().source === '1-194' && a().kind === 'dynamic' && a().power_mw > 0, JSON.stringify(a()));
  await type(w, 'Power to give', '2.5 kw');
  check('give: a unit typed sets the unit', a().power_mw === 2500000 && /GIVE 2\.5KW/.test(say(spot(w, 'go'))), JSON.stringify(a()) + say(spot(w, 'go')));
  await tap(w, 'kstatic', 400); check('give: fixed or changeable is part of what is asked', a().kind === 'static'); await tap(w, 'kdynamic', 400);
  await pick(w, 'Whose power', '0-9', 500); check('give: power may be another source\'s of yours', a().source === '0-9', JSON.stringify(a()));
  await type(w, 'Power to give', '99 gw'); check('give: more than it has is refused, the button shut', /can spare/i.test(text(w)) && off(spot(w, 'go')), text(w).slice(-400));
  await type(w, 'Power to give', ''); check('give: an emptied box gives nothing, and says so', off(spot(w, 'go')) && /Say how much power/i.test(text(w)), text(w).slice(-400));
  await type(w, 'Power to give', '3 kw'); await tap(w, 'go', 250); const want = a(); await sign(w, 'GIVE 3.0KW');
  check('give: signs exactly what was previewed, against its key', same(last(w, 'mcp_grid_act'), { act: 'allocate', args: want, reviewed: KEY }), JSON.stringify(last(w, 'mcp_grid_act'))); w.close();
}
{
  w = await at('#energy/capacity/ask'); await tap(w, 'go', 200);
  check('ask: the ask is a message to the guild, not a chain act', /ASK ORBITAL HYDRO FOR POWER/.test(ftext(w)) && /NOT A CHAIN ACT/.test(ftext(w)) && !calls(w, 'mcp_power_ask_send').length, ftext(w));
  await type(w, 'Power asked for, in watts', 10000, 80); await sign(w, 'SEND');
  check('ask: sends that much, and signs nothing', same(last(w, 'mcp_power_ask_send'), { needMw: 10000000 }) && !calls(w, 'mcp_grid_act').length && !calls(w, 'mcp_ticket_sign').length, JSON.stringify(last(w, 'mcp_power_ask_send'))); w.close();
  w = await at('#energy/capacity/sell'); check('sell: from a station of yours, and what others ask', /SELL FROM NORTH RING4-12/.test(text(w)) && /309mgCheapest a kW, a day/.test(text(w)), text(w)); await tap(w, 'go');
  check('sell: goes on to the offer, that station filled in', w.location.hash === '#energy/market/new/4-12', w.location.hash); w.close();
  w = await at('#energy/capacity/rent/10-7'); check('rent: an offer in the address is the one shown, never your own', /RENT FROM TIDEWRIGHT/.test(text(w)) && !spot(w, 'pick10-31'), text(w)); w.close();
}

/* ── Stations ── */
w = await at('#energy/stations/4-12'); t = text(w);
check('stations: the dark first, then yours', $$(w, '.eg-stl .eg-st').map(x => x.dataset.at).join() === '4-3,4-12,4-61,4-9', $$(w, '.eg-stl .eg-st').map(x => x.dataset.at).join());
check('stations: the one picked, its figures and what may be done to it', /NORTH RING4-121\.5KWEach gets1\.4KW(Most n|N)eeded56%Used10KWComes in/.test(t) && ['give', 'players', 'cap', 'move', 'connect', 'access', 'sells', 'name', 'close'].every(x => !!spot(w, x)), t);
await tap(w, '4-9', 300); check('stations: another\'s station offers no act that is its owner\'s', !!spot(w, 'give') && !spot(w, 'cap') && !spot(w, 'close') && !spot(w, 'name') && w.location.hash === '#energy/stations/4-9', w.location.hash);
await tap(w, 'setall'); check('stations: all of them', $$(w, '.eg-stl .eg-st').length === 6); await tap(w, 'setdark'); check('stations: only the dark', $$(w, '.eg-stl .eg-st').map(x => x.dataset.at).join() === '4-3');
await type(w, 'Find a station by name, owner or guild', 'far do', 60); check('stations: found by name, whichever set is on', $$(w, '.eg-stl .eg-st').map(x => x.dataset.at).join() === '4-40'); w.close();
{
  /* Who gets how much: tried on together, signed once. */
  w = await at('#energy/stations/4-12'); const sh = () => calls(w, 'mcp_grid_preview').filter(c => c.args.act === 'share').at(-1);
  check('split: nothing is asked until something changes', !sh()); await tap(w, 'add6-3', 420);
  check('split: one step more is tried against the chain\'s preview', sh() && sh().args.args.changes.length === 1 && sh().args.args.changes[0].allocation === '6-3' && sh().args.args.changes[0].power_mw === 1600000, JSON.stringify(sh() && sh().args));
  check('split: what each player there would get is shown', /each/.test(say(spot(w, 'num6-3').closest('.eg-gr'))) && /Was 1\.5KW|1\.5KW each/.test(text(w)), say(spot(w, 'num6-3').closest('.eg-gr')));
  check('split: what is fixed has no way to be changed', off(spot(w, 'add6-9')) && off(spot(w, 'subtract6-9')) && off(spot(w, 'num6-9')));
  await press(w, 'SAVE THE SPLIT', null, 300); check('split: one ticket for all of it', /SAVE THE SPLIT/i.test(ftext(w)) && /1\.5KW→1\.6KW/.test(ftext(w)), ftext(w)); await sign(w, 'SAVE IT');
  check('split: signed as one act', last(w, 'mcp_grid_act').act === 'share' && same(last(w, 'mcp_grid_act').args.changes, [{ allocation: '6-3', power_mw: 1600000 }]) && last(w, 'mcp_grid_act').reviewed === KEY, JSON.stringify(last(w, 'mcp_grid_act'))); w.close();
  const F = w.__FIX__; w = await at('#energy/stations/4-12', { mcp_grid_preview: a => { const r = F.mcp_grid_preview(a); if (a.act === 'share') for (const x of r.effect.stations) x.losing = { count: 1, players: [{ id: '1-272', name: 'Lorraine-Hamilton' }] }; return r; } }); await tap(w, 'subtract6-3', 420);
  const b = $$(w, '#workspace a').find(x => /GO DARK$/.test(say(x))); check('split: when it would put someone in the dark the button says how many, in red', !!b && say(b) === 'SAVE, 1 GO DARK' && b.classList.contains('sui-mod-destructive'), text(w).slice(-500));
  await press(w, 'PUT BACK'); check('split: put back is as it was', !words($(w, '#workspace'), 'SAVE THE SPLIT') && /0\.8KW spare/.test(text(w)), text(w).slice(-400)); w.close();
}
{
  w = await at('#energy/stations/4-12/cap'); check('most each: the old address opens its ticket over the station', /CAP EACH ON NORTH RING/.test(ftext(w)), ftext(w)); await type(w, 'New cap', 1.2, 400).catch(() => {});
  await press(w, 'CANCEL', float(w)); await settle(w, 200); check('…once: closing it does not bring it back', !float(w)); w.close();
  w = await at('#energy/stations/4-3'); await tap(w, 'move', 300); await pick(w, 'Where they go', '4-12', 500); const a = last(w, 'mcp_grid_preview');
  check('move players: yours, by how many, to where', a.act === 'move_players' && same(a.args, { station: '4-12', from: '4-3', count: 1 }), JSON.stringify(a)); await sign(w, 'MOVE THEM');
  check('move players: signed once for all of them', same(last(w, 'mcp_grid_act').args, { station: '4-12', from: '4-3', count: 1 }), JSON.stringify(last(w, 'mcp_grid_act'))); w.close();
}
{
  w = await at('#energy/stations/build/6-322'); const a = () => last(w, 'mcp_grid_preview');
  check('build: on an allocation that feeds nobody, when the address names it', a().act === 'build_station' && a().args.allocation === '6-322', JSON.stringify(a())); w.close();
  w = await at('#energy/stations/build'); await type(w, 'Its name', 'Dock Annex'); await type(w, 'Power', 5000000000 / 1e9 + ' mw'); const p = last(w, 'mcp_grid_preview');
  check('build: its name, its source and its power are what is asked', p.args.name === 'Dock Annex' && p.args.source === '1-194' && p.args.power_mw === 5000000000, JSON.stringify(p));
  check('build: more than the source has shuts the button', off(spot(w, 'go')) && /can spare/i.test(text(w)), text(w).slice(-300)); await type(w, 'Power', '4 kw'); await tap(w, 'go', 250); await sign(w, 'BUILD IT');
  check('build: signs what was previewed', last(w, 'mcp_grid_act').act === 'build_station' && last(w, 'mcp_grid_act').args.power_mw === 4000000 && last(w, 'mcp_grid_act').reviewed === KEY, JSON.stringify(last(w, 'mcp_grid_act'))); w.close();
}

/* ── Every address the room had before lands on the screen that took it over ── */
w = await at('#settings/status');
for (const [from, to] of [
  ['energy/power', 'energy/network'], ['energy/power/margins', 'energy/network'], ['energy/power/infuse', 'energy/capacity/infuse'], ['energy/power/infuse/250', 'energy/capacity/infuse/250'], ['energy/power/spare', 'energy/capacity/give'], ['energy/power/defuse/3-12', 'energy/network/@3-12'], ['energy/power/move/3-12/1-194', 'energy/network/@3-12'], ['energy/power/route/6-3', 'energy/network/if/6-3'],
  ['energy/outlook', 'energy/capacity'], ['energy/outlook/4-12', 'energy/capacity/day/4-12'], ['energy/outlook/lose', 'energy/network'], ['energy/outlook/lose/1-194/5-2300', 'energy/network/if/5-2300'],
  ['energy/allocations', 'energy/network'], ['energy/allocations/new', 'energy/capacity/give'], ['energy/allocations/new/4-3?need=9&for=1-1560', 'energy/capacity/give/4-3?need=9&for=1-1560'], ['energy/allocations/6-3', 'energy/network/@6-3'],
  ['energy/grid', 'energy/stations'], ['energy/grid/4-12', 'energy/stations/4-12'], ['energy/grid/allocate/4-3', 'energy/capacity/give/4-3'], ['energy/grid/guild', 'energy/stations'], ['energy/stations/new', 'energy/stations/build'], ['energy/stations/new/on/6-322', 'energy/stations/build/6-322'], ['energy/stations/new/from/0-9', 'energy/stations/build/0-9'], ['energy/stations/4-3/players', 'energy/stations/@4-3/players'],
  ['energy/market/sell', 'energy/market/new'], ['energy/market/agreements', 'energy/market/rented'], ['energy/offers', 'energy/market/yours'], ['energy/offers/new', 'energy/market/new'], ['energy/offers/10-31', 'energy/market/@10-31'], ['energy/offers/11-40', 'energy/market/@11-40'], ['energy/infusions', 'energy/capacity/infuse'], ['energy/margins', 'energy/network/players'], ['energy/vault/to/1-61', 'you/send/to/1-61'], ['energy/transfers', 'you/balances'],
]) { await go(w, '#' + from); await settle(w, 60); const h = w.location.hash.slice(1); check('old address ' + from, h === to && text(w).length > 40, h); if (float(w)) { const c = words(float(w), 'CANCEL'); if (c) c.click(); await settle(w, 30); } }
await go(w, '#energy/network/lose/4-1/x/y'); check('an address nobody knows still draws the room', nav(w) === 'NETWORK', w.location.hash);
check('leaving Energy leaves no clock or canvas running', await (async () => { for (const h of ['energy/network', 'energy/capacity/infuse', 'energy/capacity/give', 'energy/stations/4-12', 'energy/stations/build', 'energy/market', 'energy/market/new', 'energy/stations/@4-3', 'energy/market/@11-40']) { await go(w, '#' + h); await settle(w, 80); } await go(w, '#settings/status'); await settle(w, 80); return w.ConsolePaint.count() === 0; })(), String(w.ConsolePaint.count())); w.close();

/* ── The files themselves ── */
const read = f => readFileSync(new URL('../../frontend/console/' + f, import.meta.url), 'utf8'), FILES = ['energy-acts', 'energy', 'capacity', 'stations', 'market', 'energy-pages'].map(f => [f, read('rooms/' + f + '.js')]), css = read('rooms/frame.css') + read('kit.css');
for (const [f, src] of FILES) check(f + ': draws text only, calls no command itself, carries no colour of its own', !/innerHTML|insertAdjacentHTML/.test(src) && !/__TAURI__/.test(src) && !/#[0-9a-f]{6}\b|rgba?\(/i.test(src));
const icons = readFileSync(new URL('../../frontend/css/structicons.css', import.meta.url), 'utf8'), named = [...new Set(FILES.flatMap(([, s]) => [...s.matchAll(/K\.ic\('([a-z-]+)'/g)].map(m => m[1])))];
check('every icon named is one the game has', named.length > 0 && named.every(i => icons.includes('.icon-' + i + ':') || icons.includes('.icon-' + i + '\n') || new RegExp('\\.icon-' + i + '\\b').test(icons)), named.filter(i => !new RegExp('\\.icon-' + i + '\\b').test(icons)).join());
const used = [...new Set(FILES.flatMap(([, s]) => [...s.matchAll(/\beg-[a-z0-9]+/g)].map(m => m[0])))], bare = used.filter(c => !css.includes('.' + c)); check('every class it uses has a rule', bare.length === 0, bare.join());
{
  const w = await at('#energy/stations/4-4099');
  check('a station the address names and nobody read is said to be unread: no other stands in for it', /STATION 4-4099/.test(text(w)) && /NOT READ/.test(text(w)) && w.location.hash === '#energy/stations/4-4099', text(w).slice(0, 300));
}
{
  const w = await at('#energy/network/players'), t = text(w), first = $$(w, '#workspace a.gl-tr')[0];
  check('each player: what they have, draw and have left, the shortest first', /4 PLAYERS/.test(t) && /1 dark/.test(t) && /VANTA-021/.test(say(first)) && /Short 0\.29KW/.test(say(first)), t.slice(0, 400));
  check('each player: supply is their own and their station’s share together', /YOU\w+ ring9\.5KW9\.2KW0\.3KW/i.test(t), t);
  await tap(w, 'setthin'); check('each player: under a fifth left', $$(w, '#workspace a.gl-tr').length === 2 && /LORRAINE/.test(text(w)), text(w).slice(0, 300)); w.close();
  const x = await at('#energy/network/players', { viz_wall: { cells: [{ id: '1-9', name: 'Pell', substation: '4-1', share_mw: null, capacity_mw: 5000, draw_mw: 1000 }], unread_players: [{ id: '1-10' }] } });
  check('each player: one not read says so, never nothing left', /NOT READ 2/.test(text(x)) && !/0W left|Short/.test(text(x)), text(x)); x.close();
  const y = await at('#energy/network/players', { viz_wall: refuse('no snapshot yet') }); check('each player: a failed reading can be asked for again', /NOT READ/.test(text(y)) && !!words($(y, '#workspace'), 'TRY AGAIN')); y.close();
  const z = await at('#energy/margins'); check('the old MARGINS address opens it', z.location.hash === '#energy/network/players', z.location.hash); z.close();
}
done();
