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
check('the four sub-tabs: the Vault moved to Assets', tabs(w) === 'POWER GRID MARKET OFFERS', tabs(w));
let t = text(w);
check('power: load, usable and headroom come from the backend in watts', /LOAD9\.2KW/.test(t) && /USABLE10\.0KW/.test(t) && /HEADROOM800W/.test(t) && /YOURS OFFLINE1OF 4/.test(t), t.slice(0, 200));
check('power: sources name the substation and the rental', /SUBSTATION 4-12/.test(t) && /RENTED · 1500W35 MIN LEFT/.test(t), t);
// D1: the fixture is the live shape: most of the capacity is a generator struct on the home planet, a reactor carries the rest.
check('power D1: each infusion is its own source, the biggest first, never all credited to the guild reactor', /SOURCEUSABLESTATE5-2300 · FIELD GENERATOR6\.7KWDESTRUCTIBLEREACTOR 3-12 · AAA1\.2KWACTIVEOTHER100WNOT LISTED/.test(t) && !/REACTOR 3-128\.0KW/.test(t), t);
check('power D1: the source rows add up to the capacity the chain reports', 6700000 + 1200000 + 100000 === w.__FIX__.terminal_energy.own_mw);
check('power D9: the LOAD tile names the part that is given out', /LOAD9\.2KW2\.0KW GIVEN OUT/.test(t), t.slice(0, 200));
check('power: load is grouped by behaviour', /2 PRODUCTIVE2\.6KWONLINE/.test(t) && /1 BAIT300W1 OFFLINE/.test(t), t);
check('power: a dark player raises the offline view', /POWER DROPPED · 1 OFFLINE/.test(t) && /OFFLINE NOW/.test(t) && /VANTA-021 1-273/.test(t) && /ASK THE GUILD/.test(t));
check('power: the rental end is counted in time', /RENTAL ENDS IN 35 MIN/.test(t), t);
check('power: infuse readings, Alpha with its mark', /ALPHA READY2,418α/.test(t) && /COMMISSION4%/.test(t) && /KEEP BACK500α/.test(t), t);
{
  const big = await open('#energy/power', { terminal_energy: { ...w.__FIX__.terminal_energy, room: 5440, unit: 'replicant' } });
  const row = big.document.querySelector('#workspace .en-fits');
  // §9 T-02: "room" is only a place to talk. The reading is the player's own headroom, said so, on a line of its own
  // (21 characters fit the 224px box; Replicate's POWER FOR · ON STATION is the station's figure, a different one).
  check('power §9 T-02: what the headroom carries is POWER FOR, named as the player\'s own, never ROOM', !!row && row.firstChild.textContent === 'YOUR POWER FOR' && row.lastChild.textContent === '5,440 MORE REPLICANTS'
    && row.lastChild.textContent.length <= 21 && /224px/.test(row.closest('.sx-grid').style.gridTemplateColumns) && !/\bROOM\b/.test(text(big)), row && row.textContent);
  check('power: power for one more is singular, and no screen of Energy says ROOM', /YOUR POWER FOR1 MORE STRUCT(?!S)/.test(t) && !/\bROOM\b/.test(t), t);
  // D14: with Armada loaded, a replicant counts under the behaviour the Roster counts it under, by the Roster's name.
  const fx = w.__FIX__, roster = fx.mcp_roster;
  const both = await boot({ hash: '#energy/power', rooms: ['energy', 'armada'], fixtures: ['energy'], fix: {
    mcp_roster: { ...roster, rows: [...roster.rows, { index: 4, player_id: '1-272', name: 'Vanta-019', role: 'productive', load: 0, capacity: 0, structs_load: 1400000, err: null }] },
    mcp_profiles_get: { profiles: [{ id: 'productive', label: 'Productive — mines and refines' }, { id: 'lean', label: 'Lean Factory' }], assignments: [{ player_id: '1-272', profile: 'lean', role: 'productive' }] } } });
  const bt = text(both);
  check('power D14: groups are the Roster\'s behaviours (assigned profile, its display name), not the wall\'s role', !!both.ConsoleArmada && /1 PRODUCTIVE1\.2KWONLINE/.test(bt) && /1 LEAN FACTORY1\.4KWONLINE/.test(bt) && /1 DECOY300W1 OFFLINE/.test(bt) && !/2 PRODUCTIVE|BAIT/.test(bt), bt);
  check('power D14: without Armada the wall\'s own groups stand', !w.ConsoleArmada && /2 PRODUCTIVE2\.6KWONLINE/.test(t), t);
  // D16: the kit prints a negative zero as 0; the room no longer normalises it itself.
  const zero = await open('#energy/power', { terminal_energy: { ...fx.terminal_energy, wallet_g: -0, infuse: { ...(fx.terminal_energy.infuse || {}), keep_grams: -0 } } });
  check('power D16: a negative zero from the backend is 0', /ALPHA READY0α/.test(text(zero)) && /KEEP BACK0α/.test(text(zero)) && !/-0α/.test(text(zero)), text(zero));
}
find(w.document, '#workspace a', 'VANTA-021 1-273').click();
check('a player row opens the dossier', w.location.hash === '#lab/lookup/object/1-273', w.location.hash);
w = await open('#energy/power', { viz_wall: a => { const v = w.__FIX__.viz_wall(a); return { ...v, cells: v.cells.map(c => ({ ...c, dark: false })) }; } });
t = text(w);
check('power: all online reads as load of usable, no alert', /LOAD9\.2KWOF 10\.0KW · 2\.0KW GIVEN OUT/.test(t) && !/DROPPED|FIX/.test(t), t.slice(0, 200));
check('power D-06: the online count says whose it is (the held players), not the guild', /YOURS ONLINE4OF 4/.test(t) && !/(?<!YOURS )ONLINE4OF 4/.test(t), t.slice(0, 200));
{
  const un = await open('#energy/power', { mcp_infusions: refuse('could not read the infusions') });
  check('power D1: with the infusions unread the capacity names no source', /YOUR OWN8\.0KWSOURCES UNREAD/.test(text(un)) && !/REACTOR 3-12/.test(text(un).split('YOUR LOAD')[0]), text(un));
  const dead = await open('#energy/power', { mcp_infusions: { ...w.__FIX__.mcp_infusions, infusions: w.__FIX__.mcp_infusions.infusions.map(h => (h.destination_type === 'struct' ? { ...h, destroyed: true, dead: true, power_mw: 0 } : h)) } });
  check('power D1: a destroyed generator says so and counts for nothing', /5-2300 · FIELD GENERATOR0WDESTROYED/.test(text(dead)), text(dead));
  const none = await open('#energy/power', { terminal_energy: { ...w.__FIX__.terminal_energy, load_mw: 0, draw_mw: 7200000 } });
  check('power D9: nothing given out, nothing said', /LOAD7\.2KWUSABLE/.test(text(none)), text(none).slice(0, 200));
}
await press(w, 'HOLD INFUSE');
check('hold infuse asks on a ticket first', /HOLD INFUSE/.test(ftext(w)) && calls(w, 'mcp_orders_hold').length === 0);
await signT(w, 'HOLD');
check('hold infuse holds the infuse order', JSON.stringify(last(w, 'mcp_orders_hold')) === '{"scope":{"ids":["infuse"]}}' && /HELD/.test(ftext(w)));

w = await open('#energy/power', { terminal_energy: refuse('could not read your power: timeout') });
check('power: a failed read shows the backend words and a retry', /COULD NOT READ YOUR POWER: TIMEOUT/.test(text(w)) && !!btn(w, 'TRY AGAIN'));
w = await open('#energy/power', { viz_wall: refuse('no snapshot yet'), terminal_energy: { ...(await open('#energy')).__FIX__.terminal_energy, headroom_mw: -300000, supply_mw: 8900000, online_plan: { infuse_g: 300, pause: [{ id: '5-9', name: 'Ore Extractor', draw_mw: 300000 }] } } });
t = text(w);
check('power: short without a roster reading still says short, and shows the unread roster', /POWER SHORT/.test(t) && /SHORT BY300W/.test(t) && /OFFLINE—/.test(t) && /NO SNAPSHOT YET/.test(t), t);
check('power: the fixes come from the backend plan', /RENT 300W/.test(t) && /INFUSE300αTO STAY ONLINE/.test(t) && /ORE EXTRACTORFREES 300W/.test(t), t);

w = await open('#energy/margins');
t = text(w);
check('margins: the old route lands on power ▸ margins', w.location.hash === '#energy/power/margins' && tab(w) === 'POWER' && /MARGINS/.test(t));
check('margins: short first, with supply against load', /SHORT1/.test(t) && t.indexOf('VANTA-021') < t.indexOf('VANTA-018') && /VANTA-021 1-2734-35W300W-295WSHORT/.test(t), t);

/* ── Infuse ────────────────────────────────────────────────────────────── */
w = await open('#energy/infusions');
await settle(w, 320);
t = text(w);
check('infuse: the old route lands on power ▸ infuse', w.location.hash === '#energy/power/infuse' && /INFUSE/.test(t));
check('infuse: defaults to what is held less the keep-back, and previews it', /YOU HAVE2,418α/.test(t) && last(w, 'mcp_infusion_preview').amountUalpha === 1918000000 && last(w, 'mcp_infusion_preview').destinationId === '3-12');
check('infuse: after shows the backend estimate', /USABLE10\.0KW13\.8KW/.test(t) && /ALPHA2,418α500α/.test(t) && /INFUSE 1,918α/.test(t), t);
check('infuse: reactors list commission and jail', /REACTOR 3-12 · AAA · 4%/.test(t) && /REACTOR 3-40 · BBB · 10% · JAILED/.test(t));
await type(w, 'Alpha', 600);
check('infuse: the amount is sent in ualpha', last(w, 'mcp_infusion_preview').amountUalpha === 600000000 && /INFUSE 600α/.test(text(w)));
await press(w, 'INFUSE 600α');
check('infuse: the ticket shows cost and what it leaves', /ALPHA600α/.test(ftext(w)) && /ALPHA AFTER1,818α/.test(ftext(w)) && calls(w, 'mcp_infusion_infuse').length === 0, ftext(w));
await signT(w, 'INFUSE');
check('infuse: signs with the reactor and amount', JSON.stringify(last(w, 'mcp_infusion_infuse')) === '{"address":"structs1you","reactorId":"3-12","amountUalpha":600000000}', JSON.stringify(last(w, 'mcp_infusion_infuse')));
await press(w, 'DONE', float(w));
check('infuse: reads again after signing', calls(w, 'mcp_infusions').length >= 2);
await type(w, 'Alpha', 9000);
check('infuse: a refusal is shown in the backend words and blocks the act', /THAT IS 9000 BUT THIS PLAYER HOLDS 2418 OF LIQUID ALPHA/.test(text(w)) && btn(w, 'INFUSE 9,000α').hasAttribute('aria-disabled'), text(w));
check('infuse: holdings and pending are listed', /INFUSED · 2/.test(text(w)) && /TAKE BACK/.test(text(w)) && /COMING BACK · 1/.test(text(w)) && /REACTOR 3-40 JAILED/.test(text(w)));
await press(w, 'KEEP IT IN'); await signT(w, 'KEEP IN');
check('cancel a defusion: exact entry', JSON.stringify(last(w, 'mcp_infusion_cancel_defusion')) === '{"address":"structs1you","validator":"structsvaloper1aaa","creationHeight":"3894025","amountUalpha":2000000}');
await press(w, 'DONE', float(w));
await press(w, 'RESTART'); await signT(w, 'RESTART');
check('restart a jailed reactor', last(w, 'mcp_infusion_restart').reactorId === '3-40');
await go(w, '#energy/power/defuse/3-12'); await settle(w, 320);
check('take back: previews a defuse of what is infused', last(w, 'mcp_infusion_preview').op === 'defuse' && last(w, 'mcp_infusion_preview').amountUalpha === 50000000 && /WAIT4 D/.test(text(w)), text(w));
await press(w, 'TAKE BACK 50α'); await signT(w, 'TAKE BACK');
check('take back: signs the defuse', JSON.stringify(last(w, 'mcp_infusion_defuse')) === '{"address":"structs1you","reactorId":"3-12","amountUalpha":50000000}');
await go(w, '#energy/power/move/3-12'); await settle(w, 320);
check('move: warns in the backend words', /COMMISSION RISES FROM 4\.0% TO 10\.0%/.test(text(w)) && last(w, 'mcp_infusion_preview').targetId === '3-40');
await press(w, 'MOVE 50α'); await signT(w, 'MOVE');
check('move: signs the migrate', JSON.stringify(last(w, 'mcp_infusion_migrate')) === '{"address":"structs1you","fromReactorId":"3-12","toReactorId":"3-40","amountUalpha":50000000}');
{
  // F1: the live case in small. The reactor takes 900 more; the roster's balance (2,418) would prefill 1,918.
  const capped = a => {
    const base = w.__FIX__.mcp_infusion_preview(a), cap = 900000000;
    if (a.op !== 'infuse') return base;
    const gained = Math.round(a.amountUalpha * 0.002);
    const facts = { ...(base.facts || {}), balance_ualpha: 2422000000, balance_after_ualpha: 2422000000 - a.amountUalpha, net_mw: gained, capacity_mw: 10000000, capacity_after_mw: 10000000 + gained, load_mw: 9200000, headroom_after_mw: 800000 + gained, commission: 0.04, stake_cap_headroom_ualpha: cap };
    return a.amountUalpha > cap ? { ...base, ok: false, refusal: 'reactor 3-12 is at its stake cap: it can take 900α more, not ' + a.amountUalpha / 1e6 + 'α', facts } : { ...base, ok: true, refusal: null, facts };
  };
  const c = await open('#energy/power/infuse', { mcp_infusion_preview: capped });
  await settle(c, 700);
  const ct = text(c);
  check('infuse F1: the form opens on what the reactor takes, not over it', c.document.querySelector('#workspace input[aria-label="Alpha"]').value === '900' && last(c, 'mcp_infusion_preview').amountUalpha === 900000000 && !!btn(c, 'INFUSE 900α') && !btn(c, 'INFUSE 900α').hasAttribute('aria-disabled'), ct);
  check('infuse F1: what the reactor takes is shown beside what is held', /REACTOR TAKES900α/.test(ct), ct);
  check('infuse F1: AFTER is worked from the amount in the field', /ALPHA2,422α1,522α/.test(ct) && /GAINED—1\.8KW/.test(ct) && !/STAKE CAP/.test(ct), ct);
  check('infuse D15: YOU HAVE is the balance AFTER starts from, one read', /YOU HAVE2,422α/.test(ct) && !/2,418α/.test(ct.split('INTO')[0]), ct.split('INTO')[0]);
  await type(c, 'Alpha', 1500); await settle(c, 300);
  check('infuse F1: a typed amount over it is refused in the backend words, with no AFTER and no live button', /REACTOR 3-12 IS AT ITS STAKE CAP: IT CAN TAKE 900α MORE, NOT 1500α/i.test(text(c)) && !/GAINED/.test(text(c)) && btn(c, 'INFUSE 1,500α').hasAttribute('aria-disabled') && c.document.querySelector('#workspace input[aria-label="Alpha"]').value === '1500', text(c));
  const r = await open('#energy/power/infuse/2000', { mcp_infusion_preview: capped });
  await settle(r, 700);
  check('infuse F1: an amount the route carries is held to it too', r.document.querySelector('#workspace input[aria-label="Alpha"]').value === '900', text(r));
  const free = await open('#energy/power/infuse'); await settle(free, 400);
  check('infuse F1: a reactor with no cap shows none and keeps the prefill', !/REACTOR TAKES/.test(text(free)) && free.document.querySelector('#workspace input[aria-label="Alpha"]').value === '1918', text(free));
}
w = await open('#energy/power/infuse', { mcp_infusions: refuse('primary identity not synced yet') });
check('infuse: failure state', /PRIMARY IDENTITY NOT SYNCED YET/.test(text(w)));

/* ── Grid ──────────────────────────────────────────────────────────────── */
w = await open('#energy/substations');
t = text(w);
check('grid: the old route lands on grid', w.location.hash === '#energy/grid' && tab(w) === 'GRID');
check('grid: a named station by its name, an unnamed one by its id and what it is to you', /NORTH RING 4-12JOINED · OWN/.test(t) && /4-3ENTRY · GUILD/.test(t) && /4-9FED/.test(t), t);
check('grid: each station has a real load against its usable 90%, its share, cap and connections', /NORTH RING 4-12JOINED · OWN66%1\.5KW1\.5KW4OK/.test(t) && /4-3ENTRY · GUILD98%5W5W4,8521 OFF/.test(t), t);
check('grid: an unread draw is a dash, never an empty bar; no cap is said the same way everywhere', /4-9FED—270WNO CAP2OK/.test(t) && !/NONE/.test(t) && w.document.querySelectorAll('#workspace .sui-progress-bar').length === 2, t);
check('grid: given out is the sum of every allocation, and each is listed', /GIVEN OUT2\.0KW2 ALLOCATIONS/.test(t) && /6-3YOU4-121\.5KW/.test(t) && /6-9YOU4-9500WDYNAMICCHANGESTOP/.test(t) && calls(w, 'mcp_allocations').length === 1, t);
check('grid: what is rented lands on your station', /RENTED FROMLANDS ONPOWER1-884-122\.0KWAGREEMENT/.test(t), t);
check('grid: substations carry the message icon', w.document.querySelectorAll('#workspace td.sx-door a.door').length === 3);
{
  // D7: a station the player runs counts everyone on it (the snapshot rule Guild ▸ Members uses); one known only by the held players says whose.
  const g = await open('#energy/grid', { terminal_substations: { ...w.__FIX__.terminal_substations, substations: w.__FIX__.terminal_substations.substations.filter(x => x.id !== '4-3') } });
  check('grid D7: a count that is only the held players says YOURS', /1 YOURS OFF/.test(text(g)) && /4-3ENTRY · GUILD98%5W5W4,8521 OFF/.test(t), text(g));
}
{
  const g = await open('#energy/grid');
  await press(g, 'ALL · 4');
  check('grid: every station on the chain is one chip away', /FAR DOCK 4-40/.test(text(g)) && /0%81\.0KWNO CAP0OK/.test(text(g)), text(g));
  const full = await open('#energy/grid', { terminal_substations: { ...g.__FIX__.terminal_substations, substations: g.__FIX__.terminal_substations.substations.map(x => (x.id === '4-12' ? { ...x, drawn_mw: 6500000 } : x)) } });
  check('grid: a station over nine tenths of its usable power is FULL', /NORTH RING 4-12JOINED · OWN94%1\.5KW1\.5KW4FULL/.test(text(full)), text(full));
  const rows = [...g.document.querySelectorAll('#workspace tr')].filter(r => /6-9YOU/.test(r.textContent));
  rows[0].querySelectorAll('a')[2].click(); await settle(g, 80);
  check('stop an allocation: the ticket says what each connection there is left with', /ALLOCATION6-9/.test(ftext(g)) && /TO4-9/.test(ftext(g)) && /POWER500W/.test(ftext(g)) && /EACH THERE270W→45W/.test(ftext(g)) && /YOU GET BACK500W/.test(ftext(g)), ftext(g));
  await signT(g, 'STOP');
  check('stop an allocation: signs zero against the exact allocation', JSON.stringify(last(g, 'terminal_contribute_power')) === '{"plan":{"operator":"1-194","player":"1-194","destination":"4-9","additional":0,"sharing":{"allocation_id":"6-9","power_mw":500000}}}', JSON.stringify(last(g, 'terminal_contribute_power')));
}
w.document.querySelector('#workspace td.sx-door a.door').click();
check('the message icon goes to messages', w.location.hash === '#comms', w.location.hash);
w = await open('#energy/grid', { terminal_substations: refuse('substations unavailable'), viz_wall: { cells: [], substations: [] }, mcp_allocations: { player_id: '1-194', allocations: [], substations: [] }, terminal_energy: { ...w.__FIX__.terminal_energy, substation: { id: '', connections: 1 }, destinations: [], rentals: [], selling: null } });
check('grid: empty and unread states', /SUBSTATIONS UNAVAILABLE/.test(text(w)) && /NO ALLOCATIONS/.test(text(w)) && /NOT CONNECTED/.test(text(w)), text(w));
w = await open('#energy/grid', { mcp_allocations: refuse('could not read the allocations') });
check('grid: unread allocations say so; given out falls back to the chain load', /COULD NOT READ THE ALLOCATIONS/.test(text(w)) && /GIVEN OUT2\.0KW/.test(text(w)) && /NORTH RING 4-12JOINED · OWN66%/.test(text(w)), text(w));

w = await open('#energy/station/4-12');
t = text(w);
check('substation: the old route opens it under grid', w.location.hash === '#energy/grid/4-12' && tab(w) === 'GRID');
check('substation: what comes in, the usable 90%, the share and its cap, who is connected', /NORTH RING 4-12JOINED · OWN/.test(t) && /COMES IN10\.0KW/.test(t) && /USABLE9\.0KW90%/.test(t) && /EACH GETS1\.5KWCAP 1\.5KW/.test(t) && /CONNECTED43 YOURS/.test(t), t);
check('substation: each of yours with its own power, its draw and what it takes from here', /YOU 1-1948\.0KW9\.2KW1\.2KW/.test(t) && /VANTA-018 1-2710W1\.2KW1\.2KWAT CAP/.test(t), t);
check('substation: one load figure: taken through plus allocated on, of usable', /TAKEN THROUGH3\.9KW/.test(t) && /ALLOCATED ON2\.0KW/.test(t) && /OF USABLE66%/.test(t) && !/DRAWN/.test(t), t);
check('substation: asks for its own players only', last(w, 'viz_wall').station === '4-12');
check('substation: fed by what you give and rent', /FED BYYOU · 6-31\.5KW1-882\.0KW/.test(t), t);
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
check('allocation: from the held players, to their substations', /YOU 1-194/.test(t) && /VANTA-018 1-271/.test(t) && /4-12 · JOINED/.test(t) && /GIVING 1\.5KW/.test(t) && /POWER · W/.test(t), t);
await type(w, 'Power in watts', 400);
t = text(w);
check('allocation: the estimate is the backend’s', JSON.stringify(last(w, 'terminal_contribution_estimate')) === '{"substationId":"4-12","changeMw":400000}' && /SPARE AFTER400W/.test(t) && /EACH AFTER1\.6KW/.test(t), t);
await press(w, 'ALLOCATE 400W');
check('allocation: ticket shows what it leaves', /ADDS400W/.test(ftext(w)) && /TOTAL THERE1\.9KW/.test(ftext(w)) && /SPARE AFTER400W/.test(ftext(w)), ftext(w));
await signT(w, 'ALLOCATE 400W');
check('allocation: signs the plan against the reviewed sharing', JSON.stringify(last(w, 'terminal_contribute_power')) === '{"plan":{"operator":"1-194","player":"1-194","destination":"4-12","additional":400000,"sharing":{"allocation_id":"6-3","power_mw":1500000}}}', JSON.stringify(last(w, 'terminal_contribute_power')));
check('allocation: confirms the new total', /GIVING 1\.9KW/.test(ftext(w)));
{
  const big = await open('#energy/grid/allocate/4-12');
  await type(big, 'Power in watts', 25939590);
  const f = big.document.querySelector('#workspace input[aria-label="Power in watts"]');
  check('a number field grows to show every digit of what it holds', parseInt(f.style.width, 10) >= 8 * 8 && !!btn(big, 'ALLOCATE 25.9MW'), f.style.width);
}
await press(w, 'DONE', float(w)); await settle(w, 320);
await press(w, 'STOP'); await signT(w, 'STOP');
check('allocation: stop sends zero', last(w, 'terminal_contribute_power').plan.additional === 0);
w = await open('#energy/grid/allocate/4-12', { terminal_contribute_power: { ok: false, created: '6-83', error: 'Created 6-83. Check its connection to 4-12 before retrying: timeout' } });
await type(w, 'Power in watts', 100); await press(w, 'ALLOCATE 100W'); await signT(w, 'ALLOCATE 100W');
check('allocation: a partial result is shown as a failure in its own words', /CREATED 6-83\. CHECK ITS CONNECTION/.test(ftext(w)));

w = await open('#energy/guild');
t = text(w);
check('guild grid: the old route reads the guild’s substations', w.location.hash === '#energy/grid/guild' && last(w, 'viz_wall').scope === 'guild:0-1' && /ORBITAL HYDRO 0-1/.test(t) && /4-3115W27\.0KW295W/.test(t), t);

/* ── Market ────────────────────────────────────────────────────────────── */
w = await open('#energy/market');
t = text(w);
check('market: each rate has its unit beside it, in whole coins per KW per block', /TIDEWRIGHT1α4\.0KW/.test(t) && /CINDER WORKS2 TIDE12\.5KW/.test(t) && /\[OH\] 1-1701 BLEEP1\.0MW/.test(t) && !/\bEEP\b|\bIDE\b/.test(t), t);
check('market: terms are lengths of time written one way', /9 MIN–7 H/.test(t) && /9 MIN–1 D/.test(t) && /9 MIN–61 D/.test(t) && !/9M–|–7H/.test(t), t);
check('market: the day price is one currency down the column, Alpha, marked on every figure', /TIDEWRIGHT1α4\.0KW9 MIN–7 H16,302α/.test(t) && /CINDER WORKS2 TIDE12\.5KW9 MIN–1 D39,125α/.test(t) && /\[OH\] 1-1701 BLEEP1\.0MW9 MIN–61 D0\.309α/.test(t), t);
check('market: a seller with no name shows the guild tag and the id', /\[OH\] 1-170/.test(t));
// Fix-first 4: the backend's summary is over every offer on the chain (its lowest is another guild's guild-only offer, its
// median the player's own); the tiles are worked from the offers in the rent list, each restated in Alpha per KW per day.
check('market 4: the fixture summary is the live shape (cheapest is guild-only, median is the player’s own)', w.__FIX__.terminal_market.best_alpha_per_kw_day < 0.01 && w.__FIX__.terminal_market.median_alpha_per_kw_day === 8151);
check('market 4: LOWEST and MEDIAN are of what can be rented, and say so', /FOR RENT3OF 5 OFFERS/.test(t) && /LOWEST0\.309αKW · DAY · FOR RENT/.test(t) && /MEDIAN16,302αKW · DAY · FOR RENT/.test(t) && /OPEN POWER1\.0MWFOR RENT/.test(t) && !/0\.00546α/.test(t.split('ORDER')[0]) && !/8,151α/.test(t.split('ORDER')[0]), t.slice(0, 300));
{
  const two = await open('#energy/market', { terminal_market: { ...w.__FIX__.terminal_market, providers: w.__FIX__.terminal_market.providers.filter(p => p.id !== '10-9') } });
  check('market 4: an even count takes the middle of the two', /LOWEST0\.309α/.test(text(two)) && /MEDIAN8,151α/.test(text(two)), text(two).slice(0, 300));
  const none = await open('#energy/market', { terminal_market: { ...w.__FIX__.terminal_market, providers: w.__FIX__.terminal_market.providers.filter(p => ['10-31', '10-11'].includes(p.id)) } });
  check('market 4: with nothing to rent there is no price, though the chain has offers', /FOR RENT0OF 2 OFFERS/.test(text(none)) && /LOWEST—/.test(text(none)) && /MEDIAN—/.test(text(none)), text(none).slice(0, 300));
}
check('market: what you rent, with the time it has left', /YOU RENT/.test(t) && /1-882\.0KW35 MINENDING/.test(t), t);
check('market: the quote starts at the provider minimum and totals in its coin', /QUOTE · TIDEWRIGHT/.test(t) && /TOTAL10α/.test(t) && /YOU HAVE2,418α/.test(t) && /LASTS9 MIN/.test(t), t);
check('market: providers carry the message icon', w.document.querySelectorAll('#workspace td.sx-door a.door').length === 3);
{
  const tables = [...w.document.querySelectorAll('#workspace table.t')];
  const heads = [...tables[0].querySelectorAll('thead th')].map(h => h.textContent).filter(Boolean);
  check('market: one unit per column, named in its heading', heads.join('|') === 'PROVIDER|PER BLOCK|UP TO|TERM|PER DAY' && /PRICES PER KW/.test(t), heads.join('|'));
  const rows = [...tables[0].querySelectorAll('tbody tr')], names = rows.map(r => r.firstChild.textContent);
  check('market: only what can be rented is in the rent list', names.join('|') === 'TIDEWRIGHT|CINDER WORKS|[OH] 1-170' && /3 OF 3/.test(t), names.join('|'));
  const shut = [...tables[1].querySelectorAll('tbody tr')];
  check('market: a guild-only or closed offer is listed apart with its state, and is not rentable', /NOT FOR RENT · 2/.test(t) && shut.map(r => r.firstChild.textContent + ':' + r.lastChild.textContent).join('|') === 'SABLE GRID:GUILD ONLY|YOU:YOURS', shut.map(r => r.textContent).join('|'));
  check('market: what is not for rent is in the hint tone, its state in words', [...shut[0].querySelectorAll('td > .sui-text-label, th > .sui-text-label')].slice(0, 4).every(l => l.classList.contains('sui-text-hint')) && shut[0].lastChild.textContent === 'GUILD ONLY', shut[0].textContent);
  check('market: the order chips say what they order by', !!btn(w, 'LOWEST PRICE') && !!btn(w, 'LONGEST TERM') && !!btn(w, 'MOST POWER') && /ORDERLOWEST PRICE/.test(t));
  await press(w, 'MOST POWER');
  check('market: most power first', [...w.document.querySelectorAll('#workspace table.t')[0].querySelectorAll('tbody tr')].map(r => r.firstChild.textContent).join('|') === '[OH] 1-170|CINDER WORKS|TIDEWRIGHT');
  check('market: YOU RENT is a box of the table’s own column', (() => { const x = [...w.document.querySelectorAll('#workspace .sx-sec')].find(y => y.firstChild.textContent === 'YOU RENT'); return x.parentElement === w.document.querySelectorAll('#workspace table.t')[0].parentElement.parentElement; })());
  shut[0].click(); await settle(w, 80);
  check('market: a guild-only offer opens as a quote that cannot be rented', /QUOTE · SABLE GRID/.test(text(w)) && /GUILD ONLY/.test(text(w)) && [...w.document.querySelectorAll('#workspace a.sui-screen-btn')].find(a => /^RENT /.test(a.textContent)).hasAttribute('aria-disabled'), text(w).slice(-400));
  [...w.document.querySelectorAll('#workspace table.t')[1].querySelectorAll('tbody tr')][1].click(); await settle(w, 80);
  check('market: your own offer opens under OFFERS, not as a quote', w.location.hash === '#energy/offers/10-31' && calls(w, 'mcp_energy_rent').length === 0, w.location.hash);
  const closed = JSON.parse(JSON.stringify(w.__FIX__.terminal_market));
  closed.providers[1].provider.open = false; closed.providers[1].policy = 'closedMarket';
  const w1 = await open('#energy/market', { terminal_market: closed });
  check('market: an offer its owner closed is not in the rent list', /FOR RENT2OF 5 OFFERS/.test(text(w1)) && /TIDEWRIGHT1α4\.0KW9 MIN–7 HCLOSED/.test(text(w1)) && /QUOTE · CINDER WORKS/.test(text(w1)), text(w1));
  const cheap = JSON.parse(JSON.stringify(w.__FIX__.terminal_market));
  cheap.providers[1].provider.alpha_per_kw_day = 0.005455090909090909;
  const w2 = await open('#energy/market/10-31', { terminal_market: cheap });
  check('market: a day price under one Alpha is not rounded to nothing', /TIDEWRIGHT1α4\.0KW9 MIN–7 H0\.00546α/.test(text(w2)), text(w2).slice(0, 400));
  check('market: a route naming your own offer still quotes someone else', /QUOTE · TIDEWRIGHT/.test(text(w2)));
  const w3 = await open('#energy/market', { terminal_market: { providers: cheap.providers.slice(0, 1) }, terminal_agreements: { player: '1-194', height: 1, bought: [], sold: [] } });
  check('market: with only your own offers there is nothing to quote', /QUOTENOTHING TO RENT/.test(text(w3)) && /YOURS/.test(text(w3)) && /0 OF 0/.test(text(w3)) && !/RENT \d/.test(text(w3)), text(w3));
  w = await open('#energy/market');
}
await type(w, 'Capacity in watts', 1000); await type(w, 'Duration in blocks', 100);
check('market: capacity × blocks × rate', /TOTAL100α/.test(text(w)) && !!btn(w, 'RENT 1.0KW'), text(w));
check('market: your share follows the chain: the station is at its cap, so more power adds nothing', /YOUR SHARE\+0WAT CAP/.test(text(w)) && /EACH GETS1\.5KW→1\.5KW/.test(text(w)), text(w));
{
  /* The same rent on an uncapped station: 90% of what lands, split by its connections. */
  const u = await open('#energy/market', { mcp_allocations: { ...w.__FIX__.mcp_allocations, substations: w.__FIX__.mcp_allocations.substations.map(x => (x.id === '4-12' ? { ...x, connection_max_mw: 0, connection_capacity_mw: 1750000 } : x)) },
    terminal_substations: { ...w.__FIX__.terminal_substations, substations: w.__FIX__.terminal_substations.substations.map(x => (x.id === '4-12' ? { ...x, connection_max_mw: 0, share_mw: 1750000 } : x)) } });
  await type(u, 'Capacity in watts', 1000);
  check('market: your share is 90% of what lands, split by the connections (not the raw power)', /YOUR SHARE\+225W/.test(text(u)) && /EACH GETS1\.8KW→2\.0KW/.test(text(u)) && !/YOUR SHARE\+?250W/.test(text(u)), text(u));
  const M = u.EnergyMath;
  check('EnergyMath: usable is nine tenths of what comes in, less what the station allocates on', M.usable(41614860000, 0) === 37453374000 && M.usable(100, 85) === 5 && M.usable(100, 95) === 0 && M.usable(11, 0) === 9);
  check('EnergyMath: the share is whole milliwatts, held at the cap', M.share(41614860000, 0, 5078, 0) === 7375615 && M.share(41614860000, 0, 5078, 7000000) === 7000000 && M.share(1000, 0, 0, 0) === 900);
  check('EnergyMath: cost is exact past the safe integer', M.cost(3000000000, 1000000, 7) === '21000000000000000' && M.cost(1000000, 100, '1') === '100000000');
  const lands = await M.landing();
  check('EnergyMath: where rented power can land, the joined station first', lands.map(x => x.id).join('|') === '4-12|4-3|4-9' && lands[0].joined === true && lands[0].name === 'North Ring' && lands[2].role === 'FED' && lands[0].connections === 4, JSON.stringify(lands));
}
check('market: more than one station to land on is a choice', /LANDS ON4-12 · JOINED · OWN4-3 · ENTRY · GUILD4-9 · FED/.test(text(w)), text(w));
await press(w, 'RENT 1.0KW');
check('market: rent ticket shows the whole cost before signing', /TOTAL100α/.test(ftext(w)) && /LANDS ON4-12/.test(ftext(w)) && /YOUR SHARE1\.5KW→1\.5KW/.test(ftext(w)) && calls(w, 'mcp_energy_rent').length === 0, ftext(w));
await signT(w, 'RENT');
check('market: rent signs provider, milliwatts and blocks', JSON.stringify(last(w, 'mcp_energy_rent')) === '{"providerId":"10-7","capacity":1000000,"duration":100}' && /RENTED · 11-44/.test(ftext(w)));
w = await open('#energy/market');
w.document.querySelector('#workspace input[type=radio][name=sx-land]:not(:checked) ~ label') && [...w.document.querySelectorAll('#workspace input[type=radio][name=sx-land]')][2].click(); await settle(w, 80);
check('market: landing on another station shows what each connection there gains', /EACH THERE\+45W/.test(text(w)) && /EACH GETS270W→315W/.test(text(w)), text(w));
await press(w, 'RENT 100W'); await signT(w, 'RENT');
check('market: the landing station is sent with the rent', JSON.stringify(last(w, 'mcp_energy_rent')) === '{"providerId":"10-7","capacity":100000,"duration":100,"substationId":"4-9"}', JSON.stringify(last(w, 'mcp_energy_rent')));
w = await open('#energy/market');
await type(w, 'Capacity in watts', 9000);
check('market: outside the published range cannot be rented', btn(w, 'RENT 9.0KW').hasAttribute('aria-disabled'));
w.document.querySelectorAll('#workspace tbody tr')[1].click(); await settle(w);
check('market: a guild-token offer totals in that token', /QUOTE · CINDER WORKS/.test(text(w)) && /TOTAL200 TIDE/.test(text(w)) && /PER KW · BLOCK2 TIDE/.test(text(w)), text(w));
// Fix-first 3: the chain takes the whole cost from the renter's vault in the offer's own coin (msg_server_agreement_open.go HasBalance).
check('market 3: a token the player holds none of cannot be rented, and the quote says what is held', /YOU HAVE0 TIDE/.test(text(w)) && /SHORT BY200 TIDE/.test(text(w)) && btn(w, 'RENT 1.0KW').hasAttribute('aria-disabled'), text(w).split('QUOTE')[1]);
{
  // The live case: [OH] 1-170 at 1,000 W × 100 blocks is 100 BLEEP; the vault holds 0.53516.
  const q = await open('#energy/market/10-14');
  await type(q, 'Capacity in watts', 1000);
  const qt = text(q).split('QUOTE')[1];
  check('market 3: 100 BLEEP against 0.53516 held shuts RENT', /TOTAL100 BLEEP/.test(qt) && /YOU HAVE0\.53516 BLEEP/.test(qt) && /SHORT BY99\.46 BLEEP/.test(qt) && btn(q, 'RENT 1.0KW').hasAttribute('aria-disabled'), qt);
  btn(q, 'RENT 1.0KW').click(); await settle(q, 60);
  check('market 3: a shut RENT opens no ticket', !float(q) && calls(q, 'mcp_energy_rent').length === 0);
  check('market 3: the shortfall is in the destructive tone', [...q.document.querySelectorAll('#workspace .ln')].filter(r => /^(TOTAL|YOU HAVE|SHORT BY)/.test(r.textContent)).every(r => r.lastChild.classList.contains('sui-text-destructive')));
  await type(q, 'Capacity in watts', 5);
  check('market 3: within what is held it can be rented', /TOTAL0\.5 BLEEP/.test(text(q)) && /YOU HAVE0\.53516 BLEEP/.test(text(q)) && !/SHORT BY/.test(text(q)) && !btn(q, 'RENT 5W').hasAttribute('aria-disabled'), text(q).split('QUOTE')[1]);
  const a = await open('#energy/market/10-7');
  await type(a, 'Capacity in watts', 4000); await type(a, 'Duration in blocks', 5000);
  check('market 3: Alpha is checked against the same vault read', /TOTAL20,000α/.test(text(a)) && /YOU HAVE2,418α/.test(text(a)) && /SHORT BY17,582α/.test(text(a)) && btn(a, 'RENT 4.0KW').hasAttribute('aria-disabled'), text(a).split('QUOTE')[1]);
  const u = await open('#energy/market/10-14', { mcp_inventory: refuse('could not read the vault') });
  await type(u, 'Capacity in watts', 1000);
  check('market 3: with the vault unread nothing is claimed about a token balance', !/YOU HAVE/.test(text(u).split('QUOTE')[1]) && !btn(u, 'RENT 1.0KW').hasAttribute('aria-disabled'), text(u).split('QUOTE')[1]);
  // W10: the act sits under the two fields and the cost, above the landing choice and the terms.
  const kids = [...btn(a, 'RENT 4.0KW').parentElement.children], at = kids.indexOf(btn(a, 'RENT 4.0KW'));
  check('market W10: RENT comes straight after the amount, the blocks and the total', at > 0 && /TOTAL/.test(kids[at - 1].textContent) && kids.slice(at + 1).some(k => /PER KW · BLOCK/.test(k.textContent)) && !kids.slice(0, at).some(k => /PER KW · BLOCK|LANDS ON/.test(k.textContent)), kids.map(k => k.textContent.slice(0, 20)).join('|'));
}
w = await open('#energy/market/10-7', { mcp_energy_rent: refuse('capacity must be between 100000 and 4000000') });
await press(w, 'RENT 100W'); await signT(w, 'RENT');
check('market: a refusal stays on the ticket in the backend words', /CAPACITY MUST BE BETWEEN 100000 AND 4000000/.test(ftext(w)));
await press(w, 'CANCEL', float(w));
check('market: after a refusal the room says nothing was spent and offers ways on', /RENT REFUSED/.test(text(w)) && /capacity must be between/.test(text(w)) && /NOTHING WAS SPENT/.test(text(w)) && /SWEEP ALPHA FIRST/.test(text(w)));
w = await open('#energy/market/compare', { terminal_market: { providers: [] }, terminal_agreements: { player: '1-194', height: 1, bought: [], sold: [] } });
check('market: empty states', w.location.hash === '#energy/market' && /NOTHING TO RENT/.test(text(w)) && /NOTHING RENTED/.test(text(w)));
w = await open('#energy/market', { terminal_energy: { ...w.__FIX__.terminal_energy, substation: { id: '', connections: 1 }, destinations: [], selling: null }, mcp_allocations: { player_id: '1-194', allocations: [], substations: [] }, terminal_substations: { ok: true, owner: '1-194', substations: [] } });
check('market: not connected cannot rent', /NOT CONNECTED/.test(text(w)) && btn(w, 'RENT 100W').hasAttribute('aria-disabled'), text(w));

/* ── Offers ────────────────────────────────────────────────────────────── */
w = await open('#energy/market/agreements');
t = text(w);
check('offers: the old agreements route lands on offers', w.location.hash === '#energy/offers' && tab(w) === 'OFFERS');
check('offers: your offer with what is sold and earned', /OFFER 10-31OPEN/.test(t) && /SOLD2\.0KWOF5\.0KW/.test(t) && /PER KW · BLOCK2α/.test(t) && /EARNED1,840α/.test(t), t);
check('offers: agreements both ways, and ended rentals', /AGREEMENTS · 2/.test(t) && /1-88IN2\.0KW35 MINENDING/.test(t) && /1-77OUT2\.0KW15 HACTIVE/.test(t) && /END BLOCK11-1210-11300W4,016,302/.test(t), t);
check('offers: spare to sell and income', /SPARE TO SELL900W/.test(t) && /EARNING212αA DAY/.test(t) && !!btn(w, 'RENEW 1-88'), t);
check('offers W10: what there is to sell and the page’s acts lead the page, above the offers', t.indexOf('OFFER MORE') < t.indexOf('YOUR OFFERS') && t.indexOf('SPARE TO SELL') < t.indexOf('YOUR OFFERS') && btn(w, 'OFFER MORE').getAttribute('href') === '#energy/offers/new', t.slice(0, 200));
{
  const z = await open('#energy/offers', { terminal_energy: { ...w.__FIX__.terminal_energy, rented_total_mw: -0, selling: { ...w.__FIX__.terminal_energy.selling, income_g_day: -0, sold_mw: -0 } } });
  check('offers D16: nothing earned is 0, never a negative zero', /EARNING0αA DAY/.test(text(z)) && !/-0/.test(text(z)), text(z).slice(0, 200));
}
await press(w, 'COLLECT');
check('collect earnings: previewed, then a ticket', last(w, 'terminal_provider_preview').action === 'withdraw' && /COLLECTS1,840α/.test(ftext(w)) && calls(w, 'terminal_provider_action').length === 0, ftext(w));
await signT(w, 'COLLECT');
check('collect earnings: signs withdraw', JSON.stringify(last(w, 'terminal_provider_action')) === '{"providerId":"10-31","action":"withdraw","args":{}}');
w = await open('#energy/offers', { terminal_providers: { ok: true, owner: '1-194', height: 1, providers: [] }, terminal_agreements: refuse('could not list agreements: timeout'), terminal_rental_history: refuse('The guild index is still catching up.') });
check('offers: empty and unread states each in their place', /NOTHING OFFERED/.test(text(w)) && /COULD NOT LIST AGREEMENTS: TIMEOUT/.test(text(w)) && /THE GUILD INDEX IS STILL CATCHING UP/.test(text(w)), text(w));

w = await open('#energy/offers/10-31');
t = text(w);
check('an offer: terms and its agreements', /OFFER 10-31OPEN/.test(t) && /RATE2αKW · BLOCK/.test(t) && /EARNED1,840α/.test(t) && /1-772\.0KW15 H4,060,000/.test(t) && /NOW9 MIN–7 H/.test(t), t);
check('an offer: who can rent wraps instead of overlapping in a narrow window', w.document.querySelector('#workspace input[name=sx-ow]').closest('.sx-chips') !== null);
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
check('offer more: the field is in the unit its label names, and the button agrees', /POWER · W/.test(t) && w.document.querySelector('#workspace input[aria-label="Watts offered"]').value === '1000' && !!btn(w, 'OFFER 1.0KW MORE'), t);
// F3: more power goes out on the terms of the offer already open (keeper provider_cache.go AgreementCapacityVerify / AgreementDurationVerify).
check('offer more F3: the offer’s own terms are beside the amount', /ITS TERMSEACH RENTAL1\.0KW–5\.0KWTERM9 MIN–7 HBLOCKS100–5,000PER KW · BLOCK2αPER KW · DAY32,604α/.test(t) && btn(w, 'CHANGE TERMS').getAttribute('href') === '#energy/offers/10-31', t);
check('offer more F3: what it earns at most, all of it rented, a day', /EARNS UP TO195,622\.641509αA DAY/.test(t), t);
check('offer more: who can rent is chosen here too, on the offer it grows', /WHO CAN RENTANYONEMY GUILDNOBODY NEW/.test(t) && w.document.querySelector('#workspace input[name=sx-nw]:checked + span + label').textContent === 'ANYONE', t);
[...w.document.querySelectorAll('#workspace input[name=sx-nw]')][1].click(); await settle(w, 80);
check('offer more: guild only is previewed and put on a ticket', last(w, 'terminal_provider_preview').action === 'access' && last(w, 'terminal_provider_preview').args.policy === 'guild' && /WHO CAN RENTMY GUILD/.test(ftext(w)), ftext(w));
await signT(w, 'SET');
check('offer more: guild only signs the policy on that offer', JSON.stringify(last(w, 'terminal_provider_action')) === '{"providerId":"10-31","action":"access","args":{"policy":"guild"}}', JSON.stringify(last(w, 'terminal_provider_action')));
w = await open('#energy/offers/new');
await type(w, 'Watts offered', 25939590);
check('offer more: a station’s worth of watts is shown whole', parseInt(w.document.querySelector('#workspace input[aria-label="Watts offered"]').style.width, 10) >= 64 && !!btn(w, 'OFFER 25.9MW MORE'));
await type(w, 'Watts offered', 500);
check('offer terms: under 1 KW is not offered', /AT LEAST 1 KW/.test(text(w)));
await type(w, 'Watts offered', 1000); await press(w, 'OFFER 1.0KW MORE');
check('offer more F3: the ticket carries the terms too', /EACH RENTAL1\.0KW–5\.0KW/.test(ftext(w)) && /TERM9 MIN–7 H/.test(ftext(w)) && /PER KW · BLOCK2α/.test(ftext(w)), ftext(w));
await signT(w, 'OFFER');
{
  // The live offer: 1 W to 1 W a rental, 10 blocks, 1 Alpha per KW per block.
  const live = { id: '10-31', owner: '1-194', access: 'openMarket', substation_id: '4-12', rate: { amount: '1', denom: 'ualpha' }, capacity_min: 1000, capacity_max: 1000, duration_min: 10, duration_max: 10, earnings: [], collateral: [], agreements: [], sold_mw: 0 };
  const l = await open('#energy/offers/new', { terminal_providers: { ok: true, owner: '1-194', height: 1, providers: [live] } });
  check('offer more F3: a one-watt, ten-block offer says so', /EACH RENTAL1W–1WTERM53 S–53 SBLOCKS10–10PER KW · BLOCK1αPER KW · DAY16,302α/.test(text(l)), text(l));
  const n = await open('#energy/offers/new', { terminal_providers: refuse('could not list the offers') });
  check('offer more F3: unread terms are a failure in the backend words, never a guess', /ITS TERMSCOULD NOT LIST THE OFFERS/.test(text(n)) && !/EARNS UP TO/.test(text(n)), text(n));
}
check('offer terms: signs the sale', JSON.stringify(last(w, 'mcp_energy_sell')) === '{"powerMw":1000000,"rate":1,"maxDays":1}' && /OFFERING 5\.5KW/.test(ftext(w)), ftext(w));
w = await open('#energy/offers/new', { terminal_energy: { ...w.__FIX__.terminal_energy, selling: null, spare_mw: 2000000 }, mcp_energy_sell: { ok: true, allocation_id: '6-57', substation_id: '4-13' } });
await type(w, 'Rate', 2); await type(w, 'Longest term in days', 3);
check('offer terms: a new offer prices by KW · block and shows the day earnings', /NEW OFFER/.test(text(w)) && /EARNS UP TO65,208αA DAY/.test(text(w)), text(w));
await press(w, 'OPEN OFFER');
check('offer terms: the ticket prices it in Alpha and says who can rent', /PER KW · BLOCK2α/.test(ftext(w)) && /PER KW · DAY32,604α/.test(ftext(w)) && /LONGEST3 D/.test(ftext(w)) && /WHO CAN RENTANYONE/.test(ftext(w)), ftext(w));
await signT(w, 'OPEN');
check('offer terms: a new offer signs power, rate and days', JSON.stringify(last(w, 'mcp_energy_sell')) === '{"powerMw":2000000,"rate":2,"maxDays":3}');
w = await open('#energy/offers/new', { terminal_energy: { ...w.__FIX__.terminal_energy, selling: null, spare_mw: 2000000 }, mcp_energy_sell: { ok: true, allocation_id: '6-57', substation_id: '4-13', access: 'guildMarket' } });
[...w.document.querySelectorAll('#workspace input[name=sx-nw]')][1].click(); await settle(w, 40);
await press(w, 'OPEN OFFER');
check('new offer: guild only is on the ticket', /WHO CAN RENTMY GUILD/.test(ftext(w)), ftext(w));
await signT(w, 'OPEN');
check('new offer: guild only opens it on the guild market', JSON.stringify(last(w, 'mcp_energy_sell')) === '{"powerMw":2000000,"rate":1,"maxDays":7,"access":"guild"}', JSON.stringify(last(w, 'mcp_energy_sell')));

w = await open('#energy/market/extend/11-40');
t = text(w);
check('an agreement: the old extend route opens it', w.location.hash === '#energy/offers/11-40' && /1-88 → 1-194ENDING/.test(t));
check('an agreement: power, time left, terms, what ends with it', /POWER2\.0KW/.test(t) && /LEFT35 MIN400 BLOCKS/.test(t) && /PER BLOCK6α/.test(t) && /PER KW · BLOCK3α/.test(t) && /YOU LOSE500W/.test(t) && /HEADROOM AFTER300W/.test(t), t);
await type(w, 'Blocks to add', 1000); await press(w, 'RENEW 1,000 BLOCKS');
check('renew: reads the terms and prices the extension', calls(w, 'terminal_agreement_terms').length === 1 && /COSTS6,000α/.test(ftext(w)) && /END BLOCK AFTER4,051,400/.test(ftext(w)) && /ADDS1 H/.test(ftext(w)), ftext(w));
await signT(w, 'RENEW');
check('renew: signs the reviewed terms and the new end block', last(w, 'terminal_extend_agreement').endBlock === '4051400' && last(w, 'terminal_extend_agreement').reviewed.agreement === '11-40');
w = await open('#energy/offers/11-40', { terminal_extend_agreement: { state: 'refused', reason: 'Agreement or price changed. Review the current terms.' } });
await press(w, 'RENEW 5,400 BLOCKS'); await signT(w, 'RENEW');
check('renew: a refusal is shown in the backend words', /AGREEMENT OR PRICE CHANGED/.test(ftext(w)));
w = await open('#energy/offers/11-41');
check('a sold agreement cannot be renewed, resized or closed by you', /1-194 → 1-77/.test(text(w)) && !/RENEW|SET POWER|CLOSE/.test(text(w)));
/* close, shrink, grow */
w = await open('#energy/offers/11-40');
check('an agreement you rent can be resized and closed', !!btn(w, 'CLOSE') && btn(w, 'SET POWER').hasAttribute('aria-disabled') && w.document.querySelector('#workspace input[aria-label="Power in watts"]').value === '2000');
await type(w, 'Power in watts', 4000); await press(w, 'GROW TO 4.0KW');
check('grow: the ticket shows the power and the time left after, by the chain rule', /POWER2\.0KW→4\.0KW/.test(ftext(w)) && /LEFT35 MIN→18 MIN/.test(ftext(w)) && /BLOCKS LEFT AFTER200/.test(ftext(w)) && calls(w, 'terminal_change_agreement').length === 0, ftext(w));
await signT(w, 'GROW');
check('grow: signs the new capacity in milliwatts on the reviewed terms', last(w, 'terminal_change_agreement').action === 'capacity' && last(w, 'terminal_change_agreement').value === '4000000' && last(w, 'terminal_change_agreement').reviewed.agreement === '11-40' && /GROWN/.test(ftext(w)), JSON.stringify(last(w, 'terminal_change_agreement')));
w = await open('#energy/offers/11-40');
await type(w, 'Power in watts', 500); await press(w, 'SHRINK TO 500W');
check('shrink: less power, more time', /POWER2\.0KW→500W/.test(ftext(w)) && /LEFT35 MIN→2 H/.test(ftext(w)) && /BLOCKS LEFT AFTER1,600/.test(ftext(w)), ftext(w));
await signT(w, 'SHRINK');
check('shrink: signs the new capacity', last(w, 'terminal_change_agreement').value === '500000' && /SHRUNK/.test(ftext(w)));
w = await open('#energy/offers/11-40');
await press(w, 'CLOSE');
check('close: the ticket says what is lost', /CLOSE 11-40/.test(ftext(w)) && /YOU LOSE500W/.test(ftext(w)) && /HEADROOM AFTER300W/.test(ftext(w)) && /TIME LEFT UNUSED35 MIN/.test(ftext(w)), ftext(w));
await signT(w, 'CLOSE');
check('close: signs the close on the reviewed terms', last(w, 'terminal_change_agreement').action === 'close' && last(w, 'terminal_change_agreement').value === undefined && /CLOSED/.test(ftext(w)), JSON.stringify(last(w, 'terminal_change_agreement')));
w = await open('#energy/offers/11-40', { terminal_change_agreement: { state: 'refused', reason: 'capacity exceeds_available on 4-7' } });
await type(w, 'Power in watts', 4000); await press(w, 'GROW TO 4.0KW'); await signT(w, 'GROW');
check('grow: a refusal is shown in the backend words', /CAPACITY EXCEEDS_AVAILABLE ON 4-7/.test(ftext(w)), ftext(w));
w = await open('#energy/offers/11-12');
check('an ended rental opens from history', /AGREEMENT 11-12ENDED/.test(text(w)) && /POWER300W/.test(text(w)));
w = await open('#energy/offers/11-999');
check('an unknown agreement says so', /AGREEMENT NOT FOUND/.test(text(w)));

/* ── The Vault moved to Assets ─────────────────────────────────────────── */
{
  const both = hash => boot({ hash, rooms: ['energy', 'assets'], fixtures: ['energy', 'assets'] });
  let v = await both('#energy/vault');
  check('vault: the old route opens Assets ▸ Holdings', /^#assets(\/holdings)?$/.test(v.location.hash) && tab(v) === 'HOLDINGS' && /240,402\.039988α/.test(text(v)), v.location.hash + ' ' + text(v).slice(0, 120));
  v = await both('#energy/vault/to/1-1204');
  check('vault/to/<id>: opens Send with the recipient kept', v.location.hash === '#assets/send/to/1-1204' && tab(v) === 'SEND' && /TOSABLE 1-1204/.test(text(v)), v.location.hash + ' ' + text(v).slice(0, 160));
  v = await both('#energy/transfers');
  check('transfers: the older route lands on Holdings too', v.location.hash === '#assets/holdings' && tab(v) === 'HOLDINGS', v.location.hash);
  v = await open('#energy/vault');
  check('without the Assets area loaded the old route still draws Energy', tab(v) === 'POWER' && /LOAD9\.2KW/.test(text(v)), v.location.hash + ' ' + text(v).slice(0, 80));
  v = await both('#energy/market/10-7');
  v.__FIX__.mcp_energy_rent = () => { throw 'insufficient funds'; };
  await press(v, 'RENT 100W'); await press(v, 'RENT', float(v)); await press(v, 'CANCEL', float(v));
  check('a refused rent offers the sweep, which is in Assets now', btn(v, 'SWEEP')?.getAttribute('href') === '#assets/sweep', text(v).slice(-300));
}

/* ── Routes and rules ──────────────────────────────────────────────────── */
for (const [from, to] of [['#energy/production', '#energy/power'], ['#energy/providers/4-12', '#energy/offers'], ['#energy/market/providers', '#energy/offers'], ['#energy/substations/4-3', '#energy/grid/4-3'], ['#energy/guild/0-7', '#energy/grid/guild/0-7'], ['#energy/station/4-12/members/incomplete', '#energy/grid/4-12']]) {
  await go(w, from);
  check('route ' + from + ' → ' + to, w.location.hash === to, w.location.hash);
}
const src = (await import('node:fs')).readFileSync(new URL('../../frontend/console/room-energy.js', import.meta.url), 'utf8');
check('no markup from strings', !/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(src));
check('vocabulary', !/VPLAYER|VIRTUAL PLAYER|\bBOTS?\b|LEDGER|\bCREW\b|\bHIVE\b|\bPOOL\b|\bPAY\b|\bTRANSFER|\bDELIVER/.test(src));
done();
