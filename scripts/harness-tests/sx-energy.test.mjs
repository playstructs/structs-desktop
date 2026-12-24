// Energy: power, grid, market, offers, vault — readings from the backend, every signed act through the ticket.
import { boot, text, calls, go, settle, check, done } from './_sx.mjs';
import { readFileSync } from 'node:fs';
const css = readFileSync(new URL('../../frontend/console/kit.css', import.meta.url), 'utf8');

const open = (hash, fix = {}) => boot({ hash, rooms: ['energy'], fixtures: ['energy'], fix });
const float = w => w.document.querySelector('.sx-float');
const ftext = w => (float(w) ? float(w).textContent.replace(/\s+/g, ' ') : '');
const find = (root, sel, t) => [...root.querySelectorAll(sel)].find(n => n.textContent.trim() === t);
const btn = (w, t, root) => find(root || w.document.getElementById('workspace'), 'a', t);
async function press(w, t, root) { const b = btn(w, t, root); if (!b) throw Error('no control ' + t + ' in: ' + text(w).slice(0, 300)); b.click(); await settle(w, 60); }
const signT = (w, verb) => press(w, verb, float(w));
/* A radio in the open ticket, by the words its label starts with. */
async function pickR(w, starts) { const i = [...float(w).querySelectorAll('input[type=radio]')].find(x => x.closest('.sui-radio-container').textContent.startsWith(starts)); if (!i) throw Error('no choice ' + starts + ' in: ' + ftext(w)); i.click(); await settle(w, 320); }
async function type(w, label, value) {
  const i = w.document.querySelector('#workspace input[aria-label="' + label + '"]');
  i.value = String(value); i.dispatchEvent(new w.Event('input', { bubbles: true })); await settle(w, 320);
}
const last = (w, cmd) => calls(w, cmd).at(-1)?.args;
const refuse = words => () => { throw words; };
const tabs = w => [...w.document.querySelectorAll('.sui-screen-nav-item')].map(a => a.textContent).join(' ');
const tab = w => w.document.querySelector('.sui-screen-nav-item.sui-mod-active')?.textContent;

/* ── Power ─────────────────────────────────────────────────────────────── */
/* With the flow unread the same figures stand as tiles and tables: these read that page. */
const PLAIN = { mcp_power_overview: refuse('the grid was not read') };
let w = await open('#energy', PLAIN);
check('the sub-tabs: the Vault moved to Assets, the Grid became two', tabs(w) === 'POWER OUTLOOK ALLOCATIONS STATIONS MARKET', tabs(w));
let t = text(w);
check('power: load, usable and headroom come from the backend in watts', /LOAD9\.2KW/.test(t) && /USABLE10\.0KW/.test(t) && /HEADROOM800W/.test(t) && /YOURS OFFLINE1OF 4/.test(t), t.slice(0, 200));
check('power: sources name the substation and the rental', /SUBSTATION 4-12/.test(t) && /RENTED · 1500W35 MIN LEFT/.test(t), t);
// D1: the fixture is the live shape: most of the capacity is a generator struct on the home planet, a reactor carries the rest.
check('power D1: each infusion is its own source, the biggest first, never all credited to the guild reactor', /SOURCEUSABLESTATEFIELD GENERATOR5-23006\.7KWDESTRUCTIBLEREACTOR AAA3-121\.2KWACTIVESPREAD BONUS100WREACTORS/.test(t) && !/REACTOR 3-128\.0KW/.test(t), t);
// R3 D18: what the infusions do not add up to is named where the chain names it (the owner's reactor diversity bonus); with no such figure it is still its own row.
check('power D18: the remainder is the spread bonus by name, never OTHER · NOT LISTED when the chain says what it is', /SPREAD BONUS100WREACTORS/.test(t) && !/NOT LISTED/.test(t), t);
{
  const old = await open('#energy/power', { ...PLAIN, mcp_infusions: { ...w.__FIX__.mcp_infusions, diversity_bonus_mw: undefined } });
  check('power D18: a backend that sends no bonus leaves the remainder as its own row', /OTHER100WNOT LISTED/.test(text(old)) && !/SPREAD BONUS/.test(text(old)), text(old));
  // R3 M4: most of the player's own power in one destructible struct is a standing state over the sources, and the row keeps its badge whole.
  const alert = [...w.document.querySelectorAll('#workspace .sui-message-inline-alert')].find(a => /ONE DESTRUCTIBLE STRUCT/.test(a.textContent));
  check('power M4: most own power in one destructible struct is said plainly', !!alert && alert.textContent === '84% OF YOUR OWN POWER · ONE DESTRUCTIBLE STRUCT · FIELD GENERATOR 5-2300' && alert.classList.contains('sui-mod-warning'), alert && alert.textContent);
  const spread = await open('#energy/power', { ...PLAIN, mcp_infusions: { ...w.__FIX__.mcp_infusions, infusions: w.__FIX__.mcp_infusions.infusions.map(h => (h.destination_type === 'struct' ? { ...h, capacity_mw: 3000000 } : h)) } });
  check('power M4: under half in one struct raises nothing', !/ONE DESTRUCTIBLE STRUCT/.test(text(spread)), text(spread));
  check('power §4: the power grid gives up its side column before the table is too narrow (1280×800), and a source is its name with the id beside it', w.document.querySelector('#workspace .sx-grid.en-two') && /@container sx-room \(max-width: 560px\) \{\s*\.sx-grid\.en-two/.test(css) && [...w.document.querySelectorAll('#workspace td .sui-badge, #workspace th .sui-badge')].some(b => b.textContent === 'DESTRUCTIBLE'));
}
check('power D1: the source rows add up to the capacity the chain reports', 6700000 + 1200000 + 100000 === w.__FIX__.terminal_energy.own_mw);
check('power D9: the LOAD tile names the part that is given out', /LOAD9\.2KW2\.0KW GIVEN OUT/.test(t), t.slice(0, 200));
check('power: load is grouped by behaviour', /2 PRODUCTIVE2\.6KWONLINE/.test(t) && /1 BAIT300W1 OFFLINE/.test(t), t);
check('power: a dark player raises the offline view', /POWER DROPPED · 1 OFFLINE/.test(t) && /OFFLINE NOW/.test(t) && /VANTA-021/.test(t) && !/VANTA-021 1-273/.test(t) && /ASK THE GUILD/.test(t));
check('power: the rental end is counted in time', /RENTAL ENDS IN 35 MIN/.test(t), t);
check('power: infuse readings, Alpha with its mark', /ALPHA READY2\.41kg/.test(t) && /COMMISSION4%/.test(t) && /KEEP BACK500g/.test(t), t);
{
  const big = await open('#energy/power', { ...PLAIN, terminal_energy: { ...w.__FIX__.terminal_energy, room: 5440, unit: 'replicant' } });
  const row = big.document.querySelector('#workspace .en-fits');
  // §9 T-02: "room" is only a place to talk. The reading is the player's own headroom, said so, on a line of its own
  // (21 characters fit the 224px box; Replicate's POWER FOR · ON STATION is the station's figure, a different one).
  // R3 Fix 8: a replicant draws from its station's share, never from the player: own headroom ÷ a replicant's draw answers
  // nothing, so Energy says no such count (Replicate's POWER FOR · ON STATION is the one figure).
  check('power Fix 8: Energy gives no count of replicants the player\'s own headroom would carry', !row && !/MORE REPLICANT/.test(text(big)) && !/\bROOM\b/.test(text(big)), text(big));
  // …and says Replicate's figure in Replicate's words, from the same answer (terminal_replication energy.supportable_more).
  const same = await open('#energy/power', { ...PLAIN, terminal_energy: { ...w.__FIX__.terminal_energy, room: 5441, unit: 'replicant' }, terminal_replication: { energy: { supportable_more: 1041, substation_id: '4-1', floor_mw: 6110000, floor_basis: 'heaviest', min_share_mw: 4000000 } } });
  const line = same.document.querySelector('#workspace .en-for');
  check('power Fix 8: POWER FOR n MORE · ON STATION is Replicate\'s figure, in the same words', !!line && line.textContent === 'POWER FOR1,041 MOREON STATION 4-1REPLICATE' && !/5,441/.test(text(same)) && calls(same, 'terminal_replication').length === 1 && [...line.querySelectorAll('a')].map(a => a.getAttribute('href')).join('|') === '#energy/stations/@4-1|#armada/replicate', line && line.textContent);
  check('power Fix 8: with no replicants Replicate is not asked', calls(w, 'terminal_replication').length === 0 && !w.document.querySelector('#workspace .en-for'));
  const unread = await open('#energy/power', { ...PLAIN, terminal_energy: { ...w.__FIX__.terminal_energy, unit: 'replicant' }, terminal_replication: () => { throw 'replication unavailable'; } });
  check('power Fix 8: an unread figure is left out, never made up', !unread.document.querySelector('#workspace .en-for') && /REPLICANTS · THEIR OWN LOAD/.test(text(unread)));
  const own = w.document.querySelector('#workspace .en-fits');
  check('power §9 T-02: what the headroom carries in structs is POWER FOR, named as the player\'s own', !!own && own.firstChild.textContent === 'YOUR POWER FOR' && own.lastChild.textContent === '1 MORE STRUCT' && /224px/.test(own.closest('.sx-grid').style.gridTemplateColumns), own && own.textContent);
  check('power: power for one more is singular, and no screen of Energy says ROOM', /YOUR POWER FOR1 MORE STRUCT(?!S)/.test(t) && !/\bROOM\b/.test(t), t);
  // D14: with Armada loaded, a replicant counts under the behaviour the Roster counts it under, by the Roster's name.
  const fx = w.__FIX__, roster = fx.mcp_roster;
  const both = await boot({ hash: '#energy/power', rooms: ['energy', 'armada'], fixtures: ['energy'], fix: { ...PLAIN,
    mcp_roster: { ...roster, rows: [...roster.rows, { index: 4, player_id: '1-272', name: 'Vanta-019', role: 'productive', load: 0, capacity: 0, structs_load: 1400000, err: null }] },
    mcp_profiles_get: { profiles: [{ id: 'productive', label: 'Productive — mines and refines' }, { id: 'lean', label: 'Lean Factory' }], assignments: [{ player_id: '1-272', profile: 'lean', role: 'productive' }] } } });
  const bt = text(both);
  check('power D14: groups are the Roster\'s behaviours (assigned profile, its display name), not the wall\'s role', !!both.ConsoleArmada && /1 PRODUCTIVE1\.2KWONLINE/.test(bt) && /1 LEAN FACTORY1\.4KWONLINE/.test(bt) && /1 DECOY300W1 OFFLINE/.test(bt) && !/2 PRODUCTIVE|BAIT/.test(bt), bt);
  check('power D14: without Armada the wall\'s own groups stand', !w.ConsoleArmada && /2 PRODUCTIVE2\.6KWONLINE/.test(t), t);
  // D16: the kit prints a negative zero as 0; the room no longer normalises it itself.
  const zero = await open('#energy/power', { ...PLAIN, terminal_energy: { ...fx.terminal_energy, wallet_g: -0, infuse: { ...(fx.terminal_energy.infuse || {}), keep_grams: -0 } } });
  check('power D16: a negative zero from the backend is 0', /ALPHA READY0g/.test(text(zero)) && /KEEP BACK0g/.test(text(zero)) && !/-0g/.test(text(zero)), text(zero));
}
find(w.document, '#workspace a', 'VANTA-021').click();
check('a player row opens the dossier', /\/@1-273$/.test(w.location.hash), w.location.hash);
w = await open('#energy/power', { ...PLAIN, viz_wall: a => { const v = w.__FIX__.viz_wall(a); return { ...v, cells: v.cells.map(c => ({ ...c, dark: false })) }; } });
t = text(w);
check('power: all online reads as load of usable, no alert', /LOAD9\.2KWOF 10\.0KW · 2\.0KW GIVEN OUT/.test(t) && !/DROPPED|FIX/.test(t), t.slice(0, 200));
check('power D-06: the online count says whose it is (the held players), not the guild', /YOURS ONLINE4OF 4/.test(t) && !/(?<!YOURS )ONLINE4OF 4/.test(t), t.slice(0, 200));
{
  const un = await open('#energy/power', { ...PLAIN, mcp_infusions: refuse('could not read the infusions') });
  check('power D1: with the infusions unread the capacity names no source', /YOUR OWN8\.0KWSOURCES UNREAD/.test(text(un)) && !/REACTOR 3-12/.test(text(un).split('YOUR LOAD')[0]), text(un));
  const dead = await open('#energy/power', { ...PLAIN, mcp_infusions: { ...w.__FIX__.mcp_infusions, infusions: w.__FIX__.mcp_infusions.infusions.map(h => (h.destination_type === 'struct' ? { ...h, destroyed: true, dead: true, power_mw: 0 } : h)) } });
  check('power D1: a destroyed generator says so and counts for nothing', /FIELD GENERATOR5-23000WDESTROYED/.test(text(dead)) && !/ONE DESTRUCTIBLE STRUCT/.test(text(dead)), text(dead));
  const none = await open('#energy/power', { ...PLAIN, terminal_energy: { ...w.__FIX__.terminal_energy, load_mw: 0, draw_mw: 7200000 } });
  check('power D9: nothing given out, nothing said', /LOAD7\.2KWUSABLE/.test(text(none)), text(none).slice(0, 200));
}
await press(w, 'HOLD INFUSE');
check('hold infuse asks on a ticket first', /HOLD INFUSE/.test(ftext(w)) && calls(w, 'mcp_orders_hold').length === 0);
await signT(w, 'HOLD');
check('hold infuse holds the infuse order', JSON.stringify(last(w, 'mcp_orders_hold')) === '{"scope":{"ids":["infuse"]}}' && /HELD/.test(ftext(w)));

w = await open('#energy/power', { terminal_energy: refuse('could not read your power: timeout') });
check('power: a failed read shows the backend words and a retry', /COULD NOT READ YOUR POWER: TIMEOUT/.test(text(w)) && !!btn(w, 'TRY AGAIN'));
w = await open('#energy/power', { ...PLAIN, viz_wall: refuse('no snapshot yet'), terminal_energy: { ...(await open('#energy')).__FIX__.terminal_energy, headroom_mw: -300000, supply_mw: 8900000, online_plan: { infuse_g: 300, pause: [{ id: '5-9', name: 'Ore Extractor', draw_mw: 300000 }] } } });
t = text(w);
check('power: short without a roster reading still says short, and shows the unread roster', /POWER SHORT/.test(t) && /SHORT BY300W/.test(t) && /OFFLINE—/.test(t) && /NO SNAPSHOT YET/.test(t), t);
check('power: the fixes come from the backend plan', /RENT 300W/.test(t) && /INFUSE300gTO STAY ONLINE/.test(t) && /ORE EXTRACTORFREES 300W/.test(t), t);

w = await open('#energy/margins');
t = text(w);
check('margins: the old route lands on power ▸ margins', w.location.hash === '#energy/power/margins' && tab(w) === 'POWER' && /MARGINS/.test(t));
check('margins: short first, with supply against load', /SHORT1/.test(t) && t.indexOf('VANTA-021') < t.indexOf('VANTA-018') && /VANTA-0214-35W300W-295WSHORT/.test(t), t);

/* ── Infuse ────────────────────────────────────────────────────────────── */
w = await open('#energy/infusions');
await settle(w, 320);
t = text(w);
check('infuse: the old route lands on power ▸ infuse', w.location.hash === '#energy/power/infuse' && /INFUSE/.test(t));
check('infuse: defaults to what is held less the keep-back, and previews it', /ALPHAgOF2,418g/.test(t) && last(w, 'mcp_infusion_preview').amountUalpha === 1918000000 && last(w, 'mcp_infusion_preview').destinationId === '3-12');
check('infuse: after shows the backend estimate', /USABLE10\.0KW1\.9MW/.test(t) && /ALPHA2,418g500g/.test(t) && /INFUSE 1,918g/.test(t), t);
// AE: one INTO table — what this much adds in each place, the spread bonus after, the room under each cap; every reactor 4%.
check('infuse AE: every reactor at its own 4%, the table says what each adds, its bonus and its room', /INTO · EVERY REACTOR 4%INTOADDSBONUSROOM/.test(t) && /GENERATOR 5-2300\+3\.8MW——/.test(t) && /AAA 3-12\+1\.8MW\+0%5,000g/.test(t) && /CINDER 3-2\+1\.8MW\+0%940,000g/.test(t), t);
check('infuse AE: a reactor at its cap and a jailed one say so, and take nothing', /KILN 3-7AT CAP—0/.test(t) && /BBB 3-40JAILED——/.test(t) && /SPREAD BONUS\+50% AT 10 EVEN/.test(t), t);
check('infuse AE: AFTER says your reactors, the spread bonus now and after, the room left in it, and when it comes back', /REACTORS1\.3KW1\.8MW/.test(t) && /SPREAD BONUS\+0%\+0%/.test(t) && /ROOM IN AAA5,000g3,082g/.test(t) && /COMES BACK—IN 4 D/.test(t) && /ONE STRUCT67%0%/.test(t), t);
await type(w, 'Alpha', 600);
check('infuse: the amount is sent in ualpha', last(w, 'mcp_infusion_preview').amountUalpha === 600000000 && /INFUSE 600g/.test(text(w)));
await press(w, 'INFUSE 600g');
check('infuse: the ticket shows cost and what it leaves', /ALPHA600g/.test(ftext(w)) && /ALPHA AFTER1,818g/.test(ftext(w)) && /SPREAD BONUS\+0%→\+0% · 1 REACTOR/.test(ftext(w)) && /ROOM UNDER ITS CAP5,000g→4,400g/.test(ftext(w)) && calls(w, 'mcp_infusion_infuse').length === 0, ftext(w));
await signT(w, 'INFUSE');
check('infuse: signs with the reactor and amount', JSON.stringify(last(w, 'mcp_infusion_infuse')) === '{"address":"structs1you","reactorId":"3-12","amountUalpha":600000000}', JSON.stringify(last(w, 'mcp_infusion_infuse')));
await press(w, 'DONE', float(w));
check('infuse: reads again after signing', calls(w, 'mcp_infusions').length >= 2);
await type(w, 'Alpha', 9000);
check('infuse: a refusal is shown in the backend words and blocks the act', /THAT IS 9000 BUT THIS PLAYER HOLDS 2418 OF LIQUID ALPHA/.test(text(w)) && btn(w, 'INFUSE 9,000g').hasAttribute('aria-disabled'), text(w));
check('infuse: holdings and pending are listed, a generator\'s Alpha lost if it is destroyed', /INFUSED · 2 · COMING BACK 1 · BY ITSELF ON · KEEPS 500 BACK/.test(text(w)) && /TAKE BACK/.test(text(w)) && /FIELD GENERATOR5-23003\.35kg6\.7KWBURNED · LOST IF DESTROYED/.test(text(w)) && /COMING BACK FROM 3-122gIN 4 DKEEP IT IN/.test(text(w)) && /REACTOR 3-40 JAILED/.test(text(w)), text(w));
await press(w, 'KEEP IT IN'); await settle(w, 60);
check('keep it in: the backend checks the jail and the cap first', last(w, 'mcp_infusion_preview').op === 'cancel' && last(w, 'mcp_infusion_preview').destinationId === '3-12' && last(w, 'mcp_infusion_preview').amountUalpha === 2000000 && /ROOM UNDER ITS CAP5,000g→4,998g/.test(ftext(w)), ftext(w));
await signT(w, 'KEEP IT IN');
check('cancel a defusion: exact entry', JSON.stringify(last(w, 'mcp_infusion_cancel_defusion')) === '{"address":"structs1you","validator":"structsvaloper1aaa","creationHeight":"3894025","amountUalpha":2000000}');
await press(w, 'DONE', float(w));
await press(w, 'RESTART'); await signT(w, 'RESTART');
check('restart a jailed reactor', last(w, 'mcp_infusion_restart').reactorId === '3-40');
/* ── A reactor: its ONE page ── */
await go(w, '#energy/power/defuse/3-12'); await settle(w, 400);
check('reactor: the old take-back route is the reactor\'s page over Power, its DEFUSE ticket open', w.location.hash === '#energy/power/@3-12' && tab(w) === 'POWER' && !!float(w) && /DEFUSE FROM REACTOR AAA 3-12/.test(ftext(w)), w.location.hash + ' ' + ftext(w));
check('reactor DEFUSE: previews a defuse of what is infused, the spread bonus after, with the wait', last(w, 'mcp_infusion_preview').op === 'defuse' && last(w, 'mcp_infusion_preview').amountUalpha === 50000000 && /POWER10\.0KW→8\.8KW/.test(ftext(w)) && /SPREAD BONUS\+0%→\+0% · 0 REACTORS/.test(ftext(w)) && /BACK IN4 D/.test(ftext(w)) && /WHILE IT WAITSGIVES NOTHING/.test(ftext(w)) && /SIGNSYOU · ONCE/.test(ftext(w)), ftext(w));
await signT(w, 'DEFUSE');
check('reactor DEFUSE: signs the defuse', JSON.stringify(last(w, 'mcp_infusion_defuse')) === '{"address":"structs1you","reactorId":"3-12","amountUalpha":50000000}', JSON.stringify(last(w, 'mcp_infusion_defuse')));
await press(w, 'DONE', float(w));
t = text(w);
check('reactor page: yours in it, its 4%, your spread bonus, what comes back, every act', /AAAREACTOR3-12/.test(t) && /ACTIVE/.test(t) && /GIVES YOU1\.2KW/.test(t) && /INFUSED50g/.test(t) && /COMMISSION4% · 50W/.test(t) && /SPREAD BONUS\+0%YOUR REACTORS1TO YOU1\.2KW/.test(t) && /COMING BACK · 1/.test(t) && /POWER IT GAVE1\.9KW/.test(t) && /ACTIONSINFUSEDEFUSEMOVEKEEP 2 IN/.test(t) && !/AT ITS CAP/.test(t), t);
check('reactor page AE: the reactor\'s share of all against the cap, and the room for new Alpha and for Alpha moved in', /THE REACTORALL INFUSED1\.06MgOF ALL ALPHA29\.86%ITS CAP30%ROOM · NEW ALPHA5,000gROOM · MOVED IN3,500g/.test(t), t);
await press(w, 'MOVE');
let ft = ftext(w);
check('reactor MOVE AE: half by default, the best destination first, each with its bonus and room, refusals said', /HOW MUCHHALF · 25ALL · 50WHICH REACTOR · ALL 4%CINDER 3-2 · \+0\.3% · ROOM 658,000gKILN 3-7 · AT ITS CAP · REFUSEDBBB 3-40 · JAILED · GIVES NOTHING/.test(ft) && last(w, 'mcp_infusion_preview').op === 'migrate' && last(w, 'mcp_infusion_preview').targetId === '3-2' && last(w, 'mcp_infusion_preview').amountUalpha === 25000000, ft);
check('reactor MOVE AE: the power after is the backend\'s, with the spread bonus, the room there, and all of it instead', /MOVES25g· HALF/.test(ft) && /TOCINDER 3-2/.test(ft) && /WAITNONE · IT KEEPS GIVING/.test(ft) && /YOUR REACTORS1\.3KW→24\.8KW/.test(ft) && /SPREAD BONUS\+0%→\+0\.3% · 2 REACTORS/.test(ft) && /USABLE10\.0KW→33\.5KW/.test(ft) && /ROOM IN CINDER658,000g→657,975g/.test(ft) && /ALL OF IT INSTEAD48\.1KW · \+0% · 1 REACTOR/.test(ft) && /MOVE IT AGAINNOT FROM CINDER FOR 4 D/.test(ft), ft);
{
  // R4 #34: a reactor at its cap refuses Alpha moved in: its radio is shut (SUI greys its label), its reason beside its name;
  // a jailed one still takes the move and gives nothing, so it stays open with its reason.
  const r = starts => [...float(w).querySelectorAll('input[name=en-move-to]')].find(x => x.closest('.sui-radio-container').textContent.startsWith(starts));
  check('reactor MOVE R4 #34: the one at its cap is a shut radio, the jailed one open, the best picked', r('KILN 3-7').disabled && r('KILN 3-7').getAttribute('aria-disabled') === 'true' && !r('BBB 3-40').disabled && r('CINDER 3-2').checked && !r('CINDER 3-2').disabled, ftext(w));
  r('KILN 3-7').click(); await settle(w, 320);
  check('reactor MOVE R4 #34: pressing the shut one picks nothing', last(w, 'mcp_infusion_preview').targetId === '3-2', JSON.stringify(last(w, 'mcp_infusion_preview')));
}
await signT(w, 'MOVE IT');
check('reactor MOVE: signs the migrate with its amount', JSON.stringify(last(w, 'mcp_infusion_migrate')) === '{"address":"structs1you","fromReactorId":"3-12","toReactorId":"3-2","amountUalpha":25000000}', JSON.stringify(last(w, 'mcp_infusion_migrate')));
await press(w, 'DONE', float(w));
await press(w, 'KEEP 2 IN'); await settle(w, 60);
check('reactor KEEP IT IN: what stops coming back, the power with it, the room under the cap, the jail', /KEEP 2 IN · REACTOR AAA 3-12/.test(ftext(w)) && /STOPS COMING BACK2g/.test(ftext(w)) && /POWER\+1\.9KWTHIS BLOCK/.test(ftext(w)) && /ROOM UNDER ITS CAP5,000g→4,998g/.test(ftext(w)) && /REACTORNOT JAILED/.test(ftext(w)) && /REFUSEDWHILE JAILED · OR OVER ITS CAP/.test(ftext(w)), ftext(w));
await signT(w, 'KEEP IT IN');
check('reactor KEEP IT IN: cancels that exact defusion', JSON.stringify(last(w, 'mcp_infusion_cancel_defusion')) === '{"address":"structs1you","validator":"structsvaloper1aaa","creationHeight":"3894025","amountUalpha":2000000}');
await press(w, 'DONE', float(w));
await press(w, 'INFUSE');
ft = ftext(w);
check('reactor INFUSE: in place, Alpha in and power to you, 4% to it, the bonus, the room under its cap, the better reactor', /INFUSE REACTOR AAA 3-12/.test(ft) && last(w, 'mcp_infusion_preview').op === 'infuse' && last(w, 'mcp_infusion_preview').destinationId === '3-12' && /MAX 1,918/.test(ft) && /POWER TO YOU\+1\.8MW/.test(ft) && /COMMISSION · 4%76\.7KWTO IT/.test(ft) && /SPREAD BONUS\+0%→\+0% · 1 REACTOR/.test(ft) && /ROOM UNDER ITS CAP5,000g→3,082g/.test(ft) && /CINDER 3-2 INSTEAD\+1\.8MW/.test(ft) && /COMES BACK4 D AFTER YOU ASK/.test(ft), ft);
await press(w, 'CANCEL', float(w));
{
  const jailed = d => ({ ...d, reactors: d.reactors.map(r => (r.id === '3-12' ? { ...r, jailed: true } : r)) });
  const jw = await open('#energy/power/@3-12', { mcp_infusions: () => jailed(w.__FIX__.mcp_infusions) });
  check('reactor jailed: KEEP IT IN is shut with the true reason', /JAILED/.test(text(jw)) && btn(jw, 'KEEP 2 IN').hasAttribute('aria-disabled') && /KEEP 2 IN · REFUSED WHILE JAILED/.test(text(jw)), text(jw));
  const dark = d => ({ ...d, reactors: d.reactors.map(r => (r.id === '3-12' ? { ...r, status: 'BOND_STATUS_UNBONDED' } : r)) });
  const dw = await open('#energy/power/@3-12', { mcp_infusions: () => dark(w.__FIX__.mcp_infusions) });
  check('reactor out of the set: RESTART leads, anyone may sign it', /OUT OF SET · UNJAILED/.test(text(dw)) && /ACTIONSRESTART/.test(text(dw)), text(dw));
  // R4 #35: dark, it gives you nothing now: TO YOU says 0, in warning, and what a restart brings back is a quiet row.
  check('reactor out of the set R4 #35: TO YOU is 0, ON RESTART says what comes back', /GIVES YOU0W/.test(text(dw)) && /TO YOU0WON RESTART1\.2KW/.test(text(dw)) && !/TO YOU1\.2KW/.test(text(dw)), text(dw));
  check('reactor jailed R4 #35: the same while jailed', /TO YOU0WON RESTART1\.2KW/.test(text(jw)), text(jw));
  await press(dw, 'RESTART'); await signT(dw, 'RESTART');
  check('reactor RESTART: signs for that reactor', last(dw, 'mcp_infusion_restart').reactorId === '3-12');
  /* AE: a reactor at its cap (others took the last of its room): INFUSE shut, MOVE PART OUT leads, KEEP IT IN refused with the chain's reason. */
  const AE = w.__AE__, full = d => ({ ...d, reactors: d.reactors.map(r => (r.id === '3-12' ? { ...r, stake: AE.stake(1071000000000, 0, 0) } : r)) });
  const fullPv = a => { const p = w.__FIX__.mcp_infusion_preview(a); return a.op === 'cancel' ? { ...p, ok: false, refusal: 'reactor 3-12 is at its stake cap: it can take 0g back, not 2g (over by 2g)', facts: { ...p.facts, stake_cap_headroom_ualpha: 0, stake_cap_room_after_ualpha: -2000000, over_cap_ualpha: 2000000 } } : p; };
  const cw = await open('#energy/power/@3-12', { mcp_infusions: () => full(w.__FIX__.mcp_infusions), mcp_infusion_preview: fullPv });
  const ct = text(cw);
  check('reactor at its cap: the badge, OF ALL at the cap, no room, INFUSE shut and MOVE PART OUT leading', /ACTIVEAT ITS CAP/.test(ct) && /OF ALL ALPHA30\.00%ITS CAP30%ROOM · NEW ALPHA0 · AT ITS CAPROOM · MOVED IN0/.test(ct) && /ACTIONSINFUSEMOVE PART OUTDEFUSEKEEP 2 IN/.test(ct) && btn(cw, 'INFUSE').hasAttribute('aria-disabled') && /INFUSE · AT ITS CAP/.test(ct) && btn(cw, 'MOVE PART OUT').classList.contains('sui-mod-primary'), ct);
  await press(cw, 'KEEP 2 IN'); await settle(cw, 60);
  const cft = ftext(cw);
  check('reactor at its cap: KEEP IT IN is refused before anything signs, with where the Alpha goes instead', /REACTOR 3-12 IS AT ITS STAKE CAP: IT CAN TAKE 0g BACK, NOT 2g \(OVER BY 2g\)/.test(cft) && /ROOM UNDER ITS CAP0/.test(cft) && /KEEP 2 INREFUSED · OVER BY 2g/.test(cft) && /IN 4 DIT LANDS IN YOUR VAULT/.test(cft) && /THEN INTO CINDER 3-2\+2\.1KW · \+5%/.test(cft) && /SIGNSNOTHING/.test(cft) && !btn(cw, 'KEEP IT IN', float(cw)) && calls(cw, 'mcp_infusion_cancel_defusion').length === 0, cft);
}
{
  // F1: the live case in small. The reactor takes 900 more; the roster's balance (2,418) would prefill 1,918.
  const capped = a => {
    const base = w.__FIX__.mcp_infusion_preview(a), cap = 900000000;
    if (a.op !== 'infuse') return base;
    const gained = Math.round(a.amountUalpha * 0.002);
    const facts = { ...(base.facts || {}), balance_ualpha: 2422000000, balance_after_ualpha: 2422000000 - a.amountUalpha, net_mw: gained, capacity_mw: 10000000, capacity_after_mw: 10000000 + gained, load_mw: 9200000, headroom_after_mw: 800000 + gained, commission: 0.04, stake_cap_headroom_ualpha: cap };
    return a.amountUalpha > cap ? { ...base, ok: false, refusal: 'reactor 3-12 is at its stake cap: it can take 900g more, not ' + (a.amountUalpha / 1e6).toLocaleString('en-US') + 'g', facts } : { ...base, ok: true, refusal: null, facts };
  };
  const c = await open('#energy/power/infuse', { mcp_infusion_preview: capped });
  await settle(c, 700);
  const ct = text(c);
  check('infuse F1: the form opens on what the reactor takes, not over it', c.document.querySelector('#workspace input[aria-label="Alpha"]').value === '900' && last(c, 'mcp_infusion_preview').amountUalpha === 900000000 && !!btn(c, 'INFUSE 900g') && !btn(c, 'INFUSE 900g').hasAttribute('aria-disabled'), ct);
  check('infuse F1: the room left in it is shown, filled by this much', /ROOM IN AAA900g0 · FULL/.test(ct), ct);
  check('infuse F1: AFTER is worked from the amount in the field', /ALPHA2,422g1,522g/.test(ct) && /REACTORS1\.3KW3\.1KW/.test(ct) && !/STAKE CAP/.test(ct), ct);
  check('infuse D15: what you hold is the balance AFTER starts from, one read', /ALPHAgOF2,422g/.test(ct) && !/2,418g/.test(ct.split('INTO')[0]), ct.split('INTO')[0]);
  await type(c, 'Alpha', 1500); await settle(c, 300);
  const ot = text(c);
  check('infuse F1: a typed amount over it is refused in the backend words, the act shut, and two ways that fit', /REACTOR 3-12 IS AT ITS STAKE CAP: IT CAN TAKE 900g MORE, NOT 1,500g/i.test(ot) && /ROOM IN AAA900g−600g/.test(ot) && /SIGNS—REFUSED/.test(ot) && /OVER CAP900 HEREALL TO CINDER/.test(ot) && btn(c, 'INFUSE 1,500g').hasAttribute('aria-disabled') && c.document.querySelector('#workspace input[aria-label="Alpha"]').value === '1500', ot);
  await press(c, 'ALL TO CINDER'); await settle(c, 300);
  check('infuse F1: ALL TO CINDER picks the reactor with room, the same amount', last(c, 'mcp_infusion_preview').destinationId === '3-2' && last(c, 'mcp_infusion_preview').amountUalpha === 1500000000 && c.document.querySelector('#workspace input[name=sx-into]:checked').closest('.sui-radio-container').textContent === 'CINDER 3-2', text(c));
  const r = await open('#energy/power/infuse/2000', { mcp_infusion_preview: capped });
  await settle(r, 700);
  check('infuse F1: an amount the route carries is held to it too', r.document.querySelector('#workspace input[aria-label="Alpha"]').value === '900', text(r));
  const free = await open('#energy/power/infuse', { mcp_infusions: () => ({ ...w.__FIX__.mcp_infusions, reactors: w.__FIX__.mcp_infusions.reactors.map(x => ({ ...x, stake: { ...x.stake, cap_active: false } })) }), mcp_infusion_preview: a => ({ ...w.__FIX__.mcp_infusion_preview(a), facts: { ...w.__FIX__.mcp_infusion_preview(a).facts, stake_cap_headroom_ualpha: null } }) }); await settle(free, 400);
  check('infuse F1: with no cap in force there is no room and the prefill stands', !/ROOM IN/.test(text(free)) && free.document.querySelector('#workspace input[aria-label="Alpha"]').value === '1918', text(free));
}
w = await open('#energy/power/infuse', { mcp_infusions: refuse('primary identity not synced yet') });
check('infuse: failure state', /PRIMARY IDENTITY NOT SYNCED YET/.test(text(w)));
{
  /* A generator is in the same INTO list: twice the power for an Alpha, burned for good (StructGeneratorInfuse). */
  const g = await open('#energy/power/infuse'); await settle(g, 300);
  const gen = [...g.document.querySelectorAll('#workspace input[name=sx-into]')].find(x => x.closest('.sui-radio-container').textContent.startsWith('GENERATOR 5-2300'));
  check('infuse a generator: it is in the INTO table, what it adds and no bonus or room', !!gen && /GENERATOR 5-2300\+3\.8MW——/.test(text(g)), text(g));
  gen.click(); await settle(g, 400);
  check('infuse a generator: the ticket preview\'s own rows, and that it never comes back', last(g, 'mcp_ticket_preview').act === 'infuse' && last(g, 'mcp_ticket_preview').args.generator === '5-2300' && /GENERATOR6\.7KW10\.5KW/.test(text(g)) && /SPREAD BONUS\+0%NOT COUNTED/.test(text(g)) && /COMES BACK—NEVER/.test(text(g)) && !!btn(g, 'BURN 1,918g'), text(g));
  await press(g, 'BURN 1,918g');
  check('infuse a generator: BURN asks on a ticket first', /BURNED FOR GOOD/.test(ftext(g)) && /IF DESTROYEDITS ALPHA IS LOST/.test(ftext(g)) && /COMES BACKNEVER/.test(ftext(g)) && calls(g, 'mcp_ticket_sign').length === 0, ftext(g));
  await signT(g, 'BURN');
  check('infuse a generator: signs that generator and amount, as the reviewed signer', JSON.stringify(last(g, 'mcp_ticket_sign')) === '{"act":"infuse","args":{"generator":"5-2300","alpha":1918,"expect_signer":"1-194"}}' && /BURNED 1918g INTO 5-2300/.test(ftext(g)), JSON.stringify(last(g, 'mcp_ticket_sign')) + ftext(g));
}
{
  /* A newer player: no power of their own, only a station's share. The ways to more lead, each priced. */
  const n = await open('#energy/power', { terminal_energy: { ...w.__FIX__.terminal_energy, own_mw: 0, shared_mw: 5000, draw_mw: 25000, headroom_mw: -20000, supply_mw: 5000, substation: { id: '4-3', connections: 4852 } } });
  const nt = text(n);
  check('newer player: what powers you, what you draw, that you are off, and nothing of your own', /YOUR POWER5WSHARE OF 4-3/.test(nt) && /YOU DRAW25W/.test(nt) && /YOU AREOFFLINESHORT 20W/.test(nt) && /YOUR OWN0WNOTHING INFUSED/.test(nt), nt);
  check('newer player: 1 KW, every way, each with its cost and what you get', /1\.0KW, EVERY WAY/.test(nt) && /INFUSE1\.10gONCE1\.0KW · ALL YOURSINFUSE/.test(nt) && /ASK THE GUILDFREEAN OFFICER DECIDESASK/.test(nt) && /RENT682gAN HOUR0\.2W · 4,852 SHARE ITMARKET/.test(nt) && /GENERATORNONE OF YOURS/.test(nt), nt);
  // R4 #27: the fact first (offline, by how much), then the two figures that make it.
  check('newer player R4 #27: YOU ARE OFFLINE leads, then YOUR POWER and YOU DRAW', [...n.document.querySelectorAll('#workspace .sx-stat')].slice(0, 4).map(b => b.firstChild.textContent).join('|') === 'YOU ARE|YOUR POWER|YOU DRAW|YOUR OWN', nt);
  check('newer player: where your power comes from', /WHERE YOUR POWER COMES FROM/.test(nt) && /4-3 SHARE5WSHARED BY 4,852/.test(nt) && calls(n, 'terminal_market').length === 1, nt);
}

{
  /* G1: ASK THE GUILD — a request in the guild's room, not a chain act; it lands as ADD POWER in the Needs you of
     whoever may add power for the guild. */
  const NEWER = { terminal_energy: { ...w.__FIX__.terminal_energy, own_mw: 0, shared_mw: 5000, draw_mw: 25000, headroom_mw: -20000, supply_mw: 5000, substation: { id: '4-3', connections: 4852 } } };
  let n = await open('#energy/power', NEWER);
  check('G1 ask: your standing ask is read with the page', calls(n, 'mcp_power_ask_state').length === 1);
  await press(n, 'ASK'); await settle(n, 120);
  let ft = ftext(n);
  check('G1 ask: ASK opens the ask as a ticket: from you at your rank, how much, your station, what it lands as, where it posts, and that it costs nothing',
    /ASK ORBITAL HYDRO FOR POWER/.test(ft) && /FROM ?LARCH · RANK 101/.test(ft) && /YOU ARE ON ?STATION 4-3 · 5W EACH · 4,852 ON IT/.test(ft) && /SHORT BY ?20W/.test(ft) && /LANDS AS ?ADD POWER · LARCH 1\.0KW/.test(ft)
    && /IN NEEDS YOU OF ?WHO MAY ADD POWER IN ORBITAL HYDRO/.test(ft) && /POSTS IN ?#ORBITAL-HYDRO/.test(ft) && /COSTS YOU ?NOTHING · NOT A CHAIN ACT/.test(ft) && !!btn(n, 'SEND', float(n)) && calls(n, 'mcp_power_ask_send').length === 0, ft);
  const f = float(n).querySelector('input[aria-label="Power asked for, in watts"]');
  check('G1 ask: the amount starts on what you are short of, in watts, rounded up to a kilowatt', !!f && f.value === '1000', f && f.value);
  f.value = '10000'; f.dispatchEvent(new n.Event('input', { bubbles: true })); await settle(n, 60);
  check('G1 ask: the amount is yours to set, and the ticket follows it', /LANDS AS ?ADD POWER · LARCH 10\.0KW/.test(ftext(n)), ftext(n));
  await signT(n, 'SEND'); await settle(n, 120);
  check('G1 ask: SEND posts the ask with that power, nothing signed', JSON.stringify(last(n, 'mcp_power_ask_send')) === '{"needMw":10000000}' && /ASKED ORBITAL HYDRO · 10\.0KW/.test(ftext(n)) && !calls(n, 'mcp_grid_act').length && !calls(n, 'mcp_ticket_sign').length, JSON.stringify(last(n, 'mcp_power_ask_send')) + ftext(n));

  const AGO = Date.now() - 41 * 60000;
  n = await open('#energy/power', { ...NEWER, mcp_power_ask_state: { mine: { event_id: '$ask1', need_mw: 1000000, short_mw: 20000, substation_id: '4-3', at_ms: AGO }, answerable: [] } });
  let nt = text(n);
  check('G1 ask: once asked the page says ASKED and when, where ASK was', /ASK THE GUILDFREEAN OFFICER DECIDESASKED · 41 MIN AGO/.test(nt) && !btn(n, 'ASK') && !btn(n, '+ ASK THE GUILD'), nt);
  await press(n, 'ASKED · 41 MIN AGO'); await settle(n, 120);
  check('G1 ask: ASKED still opens the ticket (to ask again)', /ASK ORBITAL HYDRO FOR POWER/.test(ftext(n)), ftext(n));
  n = await open('#energy/power', { ...NEWER, mcp_power_ask_preview: { ...w.__FIX__.mcp_power_ask_preview, open: { event_id: '$ask1', need_mw: 1000000, at_ms: AGO } } });
  await press(n, 'ASK'); await settle(n, 120);
  check('G1 ask: a standing ask is on the ticket, and the verb is ASK AGAIN (a newer ask replaces it)', /ASKED ?41 MIN AGO · 1\.0KW/.test(ftext(n)) && !!btn(n, 'ASK AGAIN', float(n)), ftext(n));
  n = await open('#energy/power', { ...NEWER, mcp_power_ask_state: { mine: { event_id: '$ask1', need_mw: 1000000, short_mw: 30000, at_ms: AGO, done_by: '1-61', done_by_name: 'Tern', done_at_ms: Date.now() - 5 * 60000 }, answerable: [] } });
  check('G1 ask: answered, it says by whom', /ANSWERED BY TERN · 5 MIN AGO/.test(text(n)), text(n));
  // R4 #28: the answer is on the share row, beside what it gives you now, and the cards read the same live figures: still
  // short after it, YOU ARE says how short you were when you asked.
  {
    const share = [...n.document.querySelectorAll('#workspace tbody tr')].find(r => /4-3 SHARE/.test(r.textContent));
    check('G1 ask R4 #28: the share row carries the answer; the cards agree with it', !!share && share.textContent === '4-3 SHARE5WANSWERED BY TERN · 5 MIN AGO' && /YOU AREOFFLINESHORT 20W · WAS 30WYOUR POWER5W/.test(text(n)), share && share.textContent);
  }

  n = await open('#energy/power', { ...NEWER, mcp_power_ask_preview: refuse('no guild room joined yet') });
  await press(n, 'ASK'); await settle(n, 120);
  check('G1 ask: nowhere to post it, the ticket says so in the backend\'s words and offers nothing to send', /NO GUILD ROOM JOINED YET/.test(ftext(n)) && !btn(n, 'SEND', float(n)), ftext(n));
  n = await open('#energy/power', { ...NEWER, mcp_power_ask_send: refuse('Comms is not connected — open Comms to sign in') });
  await press(n, 'ASK'); await settle(n, 120); await signT(n, 'SEND'); await settle(n, 120);
  check('G1 ask: a send that fails stays on the ticket with the reason, SEND again open', /COMMS IS NOT CONNECTED/.test(ftext(n)) && !!btn(n, 'SEND', float(n)), ftext(n));

  /* The offline view: ASK THE GUILD is one of the fixes, and asks on the same ticket. */
  n = await open('#energy/power', PLAIN);
  const fixRow = n.document.querySelector('#workspace [data-ask]');
  check('G1 ask: the offline view lists ASK THE GUILD among the fixes, FREE', !!fixRow && /ASK THE GUILDFREEASK/.test(fixRow.textContent), fixRow && fixRow.textContent);
  [...fixRow.querySelectorAll('a')].find(a => a.textContent.trim() === 'ASK').click(); await settle(n, 120);
  check('G1 ask: …on the same ticket', /ASK ORBITAL HYDRO FOR POWER/.test(ftext(n)) && calls(n, 'mcp_power_ask_preview').length === 1, ftext(n));
}

/* ── Allocations (energy-grid.js, power_grid.rs) ─────────────────────────── */
const onFloat = (w, sel) => float(w).querySelector(sel);
/* SUI's select opens the side panel on the press, the way a mouse does it. */
async function openPick(w, label) { const s = [...w.document.querySelectorAll('#workspace select.en-pick')].find(x => x.getAttribute('aria-label').startsWith(label)); s.dispatchEvent(new w.MouseEvent('mousedown', { bubbles: true, cancelable: true })); await settle(w, 60); return s; }
async function pickRow(w, id) { onFloat(w, 'a.sui-result-row[data-id="' + id + '"]').click(); await settle(w, 360); }
const amountIs = async (w, v, unit) => { if (unit) { const u = w.document.querySelector('#workspace select[aria-label="Power, unit"]'); u.value = unit; u.dispatchEvent(new w.Event('change', { bubbles: true })); } await type(w, 'Power', v); };
const KEY = 'c'.repeat(64);

w = await open('#energy/allocations');
t = text(w);
check('allocations: what is given, what is spare, and what feeds nobody', tab(w) === 'ALLOCATIONS' && /GIVEN OUT11\.0MW4 ALLOCATIONS/.test(t) && /SPARE89\.1MW5 SOURCES/.test(t) && /FEEDS NOBODY500\.0KW1 ALLOCATION/.test(t) && /FROM OTHERS2\.0KW35 MIN LEFT/.test(t), t.slice(0, 260));
check('allocations: each is under the source that pays for it, with what that source has left', /YOU 1-194HAS8\.0KWGIVEN2\.0KWSPARE6\.0KW/.test(t) && /DOCKSIDE UNION 0-9HAS91\.7MWGIVEN11\.0MWSPARE80\.7MW/.test(t), t);
check('allocations: in the order they would fall, where each goes, its kind', /1ST6-31\.5KWNORTH RING4-12YOURSDYNAMIC/.test(t) && /2ND6-9500WLORRAINE-HAMILTON'S STATION4-9우주상사STATIC/.test(t), t);
// R4 #36: what feeds nobody stands above every source in its own box (warning: our own trouble), with its CONNECT, and is not
// repeated as one more row of its source's list.
{
  const box = [...w.document.querySelectorAll('#workspace .sx-sec.en-warn')].find(b => /^FEEDS NOBODY/.test(b.textContent));
  const first = w.document.querySelector('#workspace .sx-sec.en-warn, #workspace .bx.en-block');
  check('allocations R4 #36: one that feeds nobody is lifted into its own box, first, with CONNECT', !!box && first === box && /^FEEDS NOBODY · 16-322500\.0KWFROMDOCKSIDE UNION 0-9FALLS 2NDNOT CONNECTEDCONNECT$/.test(box.textContent) && !!find(box, 'a', 'CONNECT') && !/6-322/.test([...w.document.querySelectorAll('#workspace .bx.en-block')].map(b => b.textContent).join('')), t);
  check('allocations R4 #36: its box is drawn in the warning colour', /\.sx-sec\.en-warn > \.sui-section-tag \{ background-color: var\(--text-warning\); \}/.test(css));
}
check('allocations: a station with no name is called by the guild it is the entry of', /DOCKSIDE UNION ENTRY4-61/.test(t));
check('allocations: what others send you is apart, with when it ends', /FROM OTHERS.*—6-552\.0KWFROMFAR DOCK4-40NORTH RING4-12YOURSAGREEMENTENDS 35 MIN/.test(t), t);
check('allocations: a replicant that gives nothing is not a block of its own', !/VANTA-018/.test(t));
await press(w, 'NOT CONNECTED 1');
check('allocations: NOT CONNECTED keeps only those', /6-322/.test(text(w)) && !/6-310/.test(text(w)) && !/NORTH RING 4-12HAS/.test(text(w)), text(w));
w = await open('#energy/allocations', { mcp_grid: refuse('could not read the grid') });
check('allocations: a failed read says so', /COULD NOT READ THE GRID/.test(text(w)));
w = await open('#energy/allocations', { mcp_grid: { ...w.__FIX__.mcp_grid, ok: true, player_id: '1-194', sources: [], allocations: [], stations: [] } });
check('allocations: none says so', /NO ALLOCATIONS/.test(text(w)) && /FEEDS NOBODY0/.test(text(w)), text(w));

w = await open('#energy/allocations/new'); await settle(w, 320);
t = text(w);
check('new allocation: from you, to nowhere yet, dynamic', /FROMYOU 1-194HAS8\.0KW/.test(t) && /TONO DESTINATIONFEEDSNOBODY/.test(t) && w.document.querySelector('#workspace tr.sx-on').textContent.startsWith('DYNAMIC') && btn(w, 'ALLOCATE').hasAttribute('aria-disabled'), t);
check('new allocation R4 #37: a kind the source cannot have is a shut radio', [...w.document.querySelectorAll('#workspace input[name=en-kind]')].map(i => i.closest('.sui-radio-container').textContent + (i.disabled ? '!' : '')).join('|') === 'DYNAMIC|STATIC|AUTOMATED!', text(w));
check('new allocation: the four kinds side by side, and why one cannot be had', /STATICWHAT YOU SET, ONCENONOYES/.test(t) && /AUTOMATEDIT GIVES 2\.0KW ALREADY/.test(t) && /AGREEMENTRENT IN THE MARKET/.test(t), t);
check('new allocation: a figure and its unit, no stepper', !w.document.querySelector('#workspace .sui-input-stepper') && [...w.document.querySelectorAll('#workspace select[aria-label="Power, unit"] option')].map(o => o.textContent).join() === 'W,KW,MW,GW');
await amountIs(w, '2.5 kw');
check('new allocation: a unit typed in the field sets the unit', last(w, 'mcp_grid_preview').args.power_mw === 2500000 && w.document.querySelector('#workspace select[aria-label="Power, unit"]').value === 'KW', JSON.stringify(last(w, 'mcp_grid_preview')));
t = text(w);
check('new allocation: with no destination it is one signature and feeds nobody', last(w, 'mcp_grid_preview').args.to === '' && /YOUR SPARE6\.0KW→3\.5KW/.test(t) && /FEEDSNOBODY YET/.test(t) && /SIGNSYOU · ONCE/.test(t) && !!btn(w, 'ALLOCATE 2.5KW'), t);
await openPick(w, 'Where the power goes');
check('new allocation: the side panel lists every station, with its owner, its guild and what each player gets', /FEED/.test(ftext(w)) && /NO DESTINATION/.test(ftext(w)) && /A NEW SUBSTATION/.test(ftext(w)) && /ORBITAL HYDRO ENTRY 4-3OWNER SABLEENTRY OF ORBITAL HYDRO5WEACH4,852ON IT/.test(ftext(w)), ftext(w));
{
  const q = onFloat(w, 'input'); q.value = '우주'; q.dispatchEvent(new w.Event('input', { bubbles: true })); await settle(w, 40);
  check('new allocation: a station is found by its guild', [...float(w).querySelectorAll('a.sui-result-row')].map(a => a.dataset.id).join() === '4-9');
  q.value = ''; q.dispatchEvent(new w.Event('input', { bubbles: true })); await settle(w, 40);
}
await pickRow(w, '4-9');
t = text(w);
check('new allocation: a chosen station says whose it is and what each there would get', /TOLORRAINE-HAMILTON'S STATION 4-9OWNERLORRAINE-HAMILTONGUILD우주상사ON IT2/.test(t) && /EACH THERE270W→1\.4KW/.test(t) && /SIGNSYOU · TWICE/.test(t), t);
await openPick(w, 'Where the power comes from');
check('new allocation: a guild\'s treasury and a station are sources too, each with who signs', /DOCKSIDE UNION 0-9TREASURY · DOCKMASTER SIGNSSPARE80\.7MW/.test(ftext(w)) && /NORTH RING 4-12SUBSTATION · YOU SIGNSSPARE7\.0KW/.test(ftext(w)) && /VANTA-018 1-271REPLICANT/.test(ftext(w)), ftext(w));
await pickRow(w, '0-18');
check('new allocation: a guild source\'s static is stopped by its owner, and automated is open when it gives nothing', /STATICWHAT YOU SET, ONCENOITS OWNERYES/.test(text(w)) && /AUTOMATEDALL ITS SOURCE HASFOLLOWSITS OWNERYES/.test(text(w)), text(w));
// R4 #37: KIND is picked by SUI's radio in each row's first cell; an agreement (made by renting) has none.
{
  const kinds = [...w.document.querySelectorAll('#workspace input[name=en-kind]')].map(i => i.closest('.sui-radio-container').textContent + (i.checked ? '*' : '') + (i.disabled ? '!' : ''));
  check('new allocation R4 #37: a radio for each kind it can be, none for an agreement', kinds.join('|') === 'DYNAMIC*|STATIC|AUTOMATED' && !!w.document.querySelector('#workspace .en-kind-none') && !w.document.querySelector('#workspace a.sx-row-door'), kinds.join('|'));
}
[...w.document.querySelectorAll('#workspace input[name=en-kind]')].find(i => i.closest('.sui-radio-container').textContent === 'AUTOMATED').click(); await settle(w, 360);
check('new allocation: automated has no figure to type', !w.document.querySelector('#workspace input[aria-label="Power"]') && /ALL IT HAS/.test(text(w)) && JSON.stringify(last(w, 'mcp_grid_preview').args) === '{"source":"0-18","kind":"automated","to":"4-9"}' && !!btn(w, 'ALLOCATE ALL'), JSON.stringify(last(w, 'mcp_grid_preview').args));
await press(w, 'ALLOCATE ALL');
// R4 #38: the ticket names whose the station is in the TO card's own two rows (OWNER, then ENTRY OF or GUILD).
check('new allocation R4 #38: the ticket\'s owner and guild are the TO card\'s', /TOLORRAINE-HAMILTON'S STATION4-9OWNERLORRAINE-HAMILTONGUILD우주상사/.test(ftext(w)), ftext(w));
check('new allocation: the ticket names both ends, the kind, who signs and each step', /FROMLOW TIDE 0-18/.test(ftext(w)) && /KINDAUTOMATED/.test(ftext(w)) && /TOLORRAINE-HAMILTON'S STATION4-9/.test(ftext(w)) && /SIGNSTIDEKEEPER · TWICE/.test(ftext(w)) && /STEP 1MAKE A AUTOMATED ALLOCATIONSTEP 2CONNECT IT TO 4-9/.test(ftext(w)) && calls(w, 'mcp_grid_act').length === 0, ftext(w));
await signT(w, 'ALLOCATE ALL');
check('new allocation: signs exactly what was previewed, against its key', JSON.stringify(last(w, 'mcp_grid_act')) === JSON.stringify({ act: 'allocate', args: { source: '0-18', kind: 'automated', to: '4-9' }, reviewed: KEY }), JSON.stringify(last(w, 'mcp_grid_act')));
w = await open('#energy/allocations/new'); await settle(w, 300); await amountIs(w, '9', 'MW');
check('new allocation: more than the source can spare is refused before anything signs', /THE SOURCE CAN SPARE 6KW/.test(text(w)) && btn(w, 'ALLOCATE 9.0MW').hasAttribute('aria-disabled') && /OF ITMORE THAN IT HAS/.test(text(w)), text(w));
await amountIs(w, 'abc');
check('new allocation: a figure that is not one is nothing, never a guess', btn(w, 'ALLOCATE').hasAttribute('aria-disabled') && w.document.querySelector('#workspace input[aria-label="Power"]').hasAttribute('aria-invalid'));
w = await open('#energy/allocations/new/4-12'); await settle(w, 300); await amountIs(w, '500', 'W');
check('new allocation: where the source already feeds the station, its allocation grows in one signature', /ADDS TO6-3/.test(text(w)) && /SIGNSYOU · ONCE/.test(text(w)), text(w));
/* A stop half way: something is made, so pressing again must not make a second. */
w = await open('#energy/allocations/new/4-9', { mcp_grid_act: { ok: false, made: { allocation: '6-400', station: null }, steps: 1, of: 2, error: 'timeout' } }); await settle(w, 300); await amountIs(w, '1', 'KW');
await press(w, 'ALLOCATE 1.0KW'); await signT(w, 'ALLOCATE 1.0KW');
check('new allocation: a stop half way says what is made and what did not go through', /6-400 IS MADE, BUT STEP 2 OF 2 DID NOT GO THROUGH: TIMEOUT/.test(ftext(w)), ftext(w));
await signT(w, 'ALLOCATE 1.0KW');
check('new allocation: pressing it again does not make a second one', calls(w, 'mcp_grid_act').length === 1, String(calls(w, 'mcp_grid_act').length));

w = await open('#energy/grid/allocate/4-3?need=10270&for=1-4384'); await settle(w, 700);
t = text(w);
{
  const want = Math.ceil((Math.ceil((10270000 * 4852) / 0.9) - 27000000) / 1000) * 1000;
  check('add power W1: the older route opens it, what it carried kept', w.location.hash === '#energy/allocations/new/4-3?need=10270&for=1-4384', w.location.hash);
  check('add power W1: it opens on the power that brings the short player back, from a source that has it', last(w, 'mcp_grid_preview').args.power_mw === want && last(w, 'mcp_grid_preview').args.source === '0-9' && /NEEDED EACH10\.3KW/.test(t) && /FOR1-4384/.test(t) && /BACK ONBOLO/.test(t) && /EACH THERE5W→10\.3KW/.test(t), JSON.stringify(last(w, 'mcp_grid_preview')) + t);
}

/* ── An allocation: its ONE page, every act a ticket over it ── */
async function typeF(w, label, value) { const i = float(w).querySelector('input[aria-label="' + label + '"]'); if (!i) throw Error('no field ' + label + ' in ' + ftext(w)); i.value = String(value); i.dispatchEvent(new w.Event('input', { bubbles: true })); i.dispatchEvent(new w.Event('change', { bubbles: true })); await settle(w, 360); }
async function pickF(w, label, value) { const sel = float(w).querySelector('select[aria-label="' + label + '"]'); sel.value = value; sel.dispatchEvent(new w.Event('change', { bubbles: true })); await settle(w, 300); }
w = await open('#energy/allocations/6-3'); await settle(w, 100);
t = text(w);
check('an allocation: the old route is its page over Allocations, the trail and the tab kept', w.location.hash === '#energy/allocations/@6-3' && tab(w) === 'ALLOCATIONS' && /ALLOCATIONS▸6-3/.test(t), w.location.hash);
check('an allocation: its power, where it lands, who controls it, its place in line', /6-3ALLOCATIONDYNAMIC·YOU→NORTH RING4-12GIVES1\.5KW/.test(t) && /NOW1\.5KWUP TO7\.5KW/.test(t) && /STATIONNORTH RINGON IT4EACH THERE1\.5KW/.test(t) && /CONTROLLED BYYOUMAY MOVE ITYOUFALLS1ST OF 2/.test(t) && /IF YOU RUN SHORT/.test(t), t);
check('an allocation: every act the kind allows, nothing else', /ACTIONSSET POWERMOVEDISCONNECTHAND OVERSTOP IT/.test(t) && /CHAIN RECORD/.test(t), t);
await press(w, 'SET POWER');
check('set power: a ticket in place, the page stays', w.location.hash === '#energy/allocations/@6-3' && /SET POWER · 6-3/.test(ftext(w)) && calls(w, 'mcp_grid_act').length === 0, ftext(w));
await typeF(w, 'Power', '2 kw');
check('set power: previewed as it is typed, what each player there keeps', last(w, 'mcp_grid_preview').act === 'set_power' && last(w, 'mcp_grid_preview').args.power_mw === 2000000 && /POWER1\.5KW→2\.0KW/.test(ftext(w)) && /EACH ONNORTH RING4-12/.test(ftext(w)), ftext(w));
await signT(w, 'SET POWER');
check('set power: signs the reviewed power against its key', JSON.stringify(last(w, 'mcp_grid_act')) === JSON.stringify({ act: 'set_power', args: { allocation: '6-3', power_mw: 2000000 }, reviewed: KEY }), JSON.stringify(last(w, 'mcp_grid_act')));
w = await open('#energy/allocations/@6-3'); await press(w, 'STOP IT');
check('stop: the ticket says what each player there is left with, and that it cannot be undone', /STOP 6-3/.test(ftext(w)) && /YOUR SPARE6\.0KW→7\.5KW/.test(ftext(w)) && /EACH ONNORTH RING4-121\.5KW→/.test(ftext(w)) && /CANNOT BE UNDONESIGNS/.test(ftext(w)) && /CANNOT BE UNDONE/.test(ftext(w)) && [...float(w).querySelectorAll('.sx-ticket-row')].some(r => r.textContent === 'CANNOT BE UNDONE' && r.querySelector('.sui-text-destructive')), ftext(w));
await signT(w, 'STOP IT');
check('stop: signs it', last(w, 'mcp_grid_act').act === 'stop' && last(w, 'mcp_grid_act').args.allocation === '6-3');
w = await open('#energy/allocations/@6-3'); await press(w, 'MOVE'); await pickF(w, 'To which station', '4-61');
check('move: a station picker in the ticket, both ends after, nothing asked of the new owner', /MOVE 6-3/.test(ftext(w)) && last(w, 'mcp_grid_preview').args.to === '4-61' && (ftext(w).match(/EACH ON/g) || []).length === 2 && /NEEDS FROM ITS OWNERNOTHING/.test(ftext(w)), ftext(w));
await signT(w, 'MOVE IT');
check('move: signs the connect', last(w, 'mcp_grid_act').act === 'connect' && JSON.stringify(last(w, 'mcp_grid_act').args) === '{"allocation":"6-3","to":"4-61"}');
w = await open('#energy/allocations/@6-3'); await press(w, 'HAND OVER');
check('hand over: a to-whom field, what they get and that its power stays your load', /HAND OVER 6-3/.test(ftext(w)) && /THEY GETMOVE IT · DISCONNECT IT/.test(ftext(w)) && /STILL YOUR LOAD1\.5KW/.test(ftext(w)) && calls(w, 'mcp_grid_preview').filter(c => c.args.act === 'transfer').length === 0, ftext(w));
await press(w, 'YOUR GUILD', float(w));
check('hand over: a pick fills the field and is previewed', last(w, 'mcp_grid_preview').act === 'transfer' && last(w, 'mcp_grid_preview').args.to === '0-1' && /TOSABLE 0-1/.test(ftext(w)), ftext(w));
await signT(w, 'HAND IT OVER');
check('hand over: signs the transfer', last(w, 'mcp_grid_act').act === 'transfer' && last(w, 'mcp_grid_act').args.to === '0-1');
w = await open('#energy/allocations/@6-9');
check('a static allocation: no SET POWER, no STOP, and it can still be moved', !btn(w, 'SET POWER') && !btn(w, 'STOP IT') && /CHANGE ITNO/.test(text(w)) && !!btn(w, 'DISCONNECT') && !!btn(w, 'MOVE'), text(w));
w = await open('#energy/allocations/@6-55');
check('rented power: changed and ended on its rental, which is one press away', /AGREEMENT/.test(text(w)) && /CHANGE ITON ITS RENTAL/.test(text(w)) && !btn(w, 'STOP IT') && !btn(w, 'HAND OVER') && /RENTAL11-40/.test(text(w)), text(w));
await press(w, '11-40');
check('rented power: its rental opens in place, the trail grows', /\/@11-40$/.test(w.location.hash) && /6-55▸RENTAL 11-40/.test(text(w)), w.location.hash + text(w).slice(0, 120));
w = await open('#energy/allocations/@6-3', { mcp_grid_preview: { ok: false, act: 'disconnect', title: 'Disconnect 6-3', problems: ['needs Sable (Connect allocations on 6-3)'], warnings: [], effect: {}, steps: [], review_key: KEY } });
await press(w, 'DISCONNECT');
check('a refusal is the ticket\'s own words, with nothing to sign', /NEEDS SABLE \(CONNECT ALLOCATIONS ON 6-3\)/.test(ftext(w)) && !btn(w, 'DISCONNECT', float(w)) && calls(w, 'mcp_grid_act').length === 0, ftext(w));
w = await open('#energy/allocations/@6-999');
check('an allocation that is not yours says so', /NOT ONE YOU RUN/.test(text(w)));

/* ── Stations ────────────────────────────────────────────────────────────── */
w = await open('#energy/substations');
t = text(w);
check('stations: the old route lands on them', w.location.hash === '#energy/stations' && tab(w) === 'STATIONS');
check('stations: who is short comes first, with the way to fix it', /NO POWERORBITAL HYDRO ENTRY4-3NEEDS 10\.3KW EACH, GETS 5W1 OFFADD POWER/.test(t) && btn(w, 'ADD POWER').getAttribute('href') === '#energy/allocations/new/4-3?need=10270', t);
check('stations: every row says its owner, its guild, and whether it is that guild\'s ENTRY', /ORBITAL HYDRO ENTRY4-3SABLEENTRYORBITAL HYDRO98%5W4,8521 OFF/.test(t) && /NORTH RING4-12YOUORBITAL HYDRO66%1\.5KW4YOU/.test(t) && /LORRAINE-HAMILTON'S STATION4-9LORRAINE-HAMILTON우주상사22%270W2OK/.test(t) && /TIDEWRIGHT ENTRY4-5MARROWENTRYTIDEWRIGHT/.test(t), t);
check('stations: they carry the message icon', w.document.querySelectorAll('#workspace td.sx-door a.door').length === 6);
await press(w, 'ENTRY 3');
check('stations: ENTRY keeps the entry stations', /4-3/.test(text(w)) && !/NORTH RING4-12/.test(text(w).split('ENTRY 3')[1]));
await press(w, 'ALL 6'); await type(w, 'Find a substation by name, owner or guild', 'tidewr');
check('stations: found by guild', [...w.document.querySelectorAll('#workspace .en-stations tbody tr')].length >= 1 && /TIDEWRIGHT ENTRY4-5/.test(text(w)) && !/FAR DOCK/.test(text(w)), text(w).slice(-300));
w.document.querySelector('#workspace td.sx-door a.door').click();
check('the message icon goes to messages', w.location.hash === '#comms', w.location.hash);
{
  const f = w.__FIX__.mcp_grid, cut = { ...f, stations: f.stations.map(x => (x.id === '4-40' ? { id: '4-40', name: 'Far Dock', owner: '1-902', owner_name: 'Cinder', closing: false, entry_of: [], ours: false } : x.id === '4-12' ? { ...x, players_read: 2 } : x)) };
  const g = await open('#energy/stations', { mcp_grid: cut });
  check('stations: an unread one is dashes and UNREAD, never 0; a load not all read is a dash', /FAR DOCK4-40CINDER————UNREAD/.test(text(g)) && /NORTH RING4-12YOUORBITAL HYDRO—1\.5KW/.test(text(g)), text(g));
}

/* ── A station: its ONE page (OVERVIEW · PLAYERS · ACCESS · SELLS), every act a ticket over it ── */
w = await open('#energy/station/4-12');
t = text(w);
check('a station: the old route is its page over Stations', w.location.hash === '#energy/stations/@4-12' && tab(w) === 'STATIONS' && /STATIONS▸NORTH RING/.test(t), w.location.hash);
check('a station: its name, SUBSTATION, whose it is, its guild, what each gets, its own tabs', /NORTH RINGSUBSTATION4-12· OWNERYOU·ORBITAL HYDROYOURSJOINEDEACH GETS1\.5KW/.test(t) && [...w.document.querySelectorAll('.sx-objtabs a')].map(a => a.textContent).join() === 'OVERVIEW,PLAYERS,ACCESS,SELLS', t);
check('a station of yours: power in and out by source, the guilds on it, its readings, every act', /POWER · IN 3\.5KW · OUT 0W/.test(t) && /INYOU1\.5KWDYNAMIC6-3/.test(t) && /INFAR DOCK2\.0KWAGREEMENT6-55/.test(t) && /GUILDS ON IT · 1/.test(t) && /USABLE · 90%9\.0KWGIVEN ON2\.0KWPLAYERS DRAW3\.9KW/.test(t) && /CAP EACH1\.5KWON IT4ROOM FOR1 MORE/.test(t)
  && /ACTIONSADD POWERSET CAPNAME · PICTUREMAKE GUILD ENTRYCLOSE/.test(t) && /CHAIN RECORDSHOW/.test(t), t);
await press(w, 'SHOW'); await settle(w, 100);
check('a station: its chain record, read when shown, in the chain\'s own field names', calls(w, 'mcp_object_records').length === 1 && /CHAIN RECORD\d+ FIELDS/.test(text(w)) && /connectionCount4/.test(text(w)), text(w).slice(-300));
await press(w, 'FAR DOCK');
check('a station: another station opens in place, the trail grows', /\/@4-40$/.test(w.location.hash) && /NORTH RING▸FAR DOCK/.test(text(w)), w.location.hash);
w = await open('#energy/stations/4-3');
t = text(w);
check('a guild\'s entry you do not own: which guild, every guild on it, whose power feeds it', /ORBITAL HYDRO ENTRYSUBSTATION4-3· OWNERSABLE· ENTRY OFORBITAL HYDRO/.test(t) && /GUILDS ON IT · 2GUILDISON ITNO POWERORBITAL HYDROENTRY4,8461TIDEWRIGHTMEMBERS40NO GUILDMEMBERS20/.test(t) && /INSABLE20\.0KWSTATIC6-40/.test(t) && /NEW MEMBERSLAND HERE/.test(t), t);
check('…you may only add power; the rest is absent, with whose right it needs', !!btn(w, 'ADD POWER') && !btn(w, 'SET CAP') && !btn(w, 'CLOSE') && !btn(w, 'NAME · PICTURE') && /THE REST · SABLE/.test(t) && !btn(w, 'MAKE GUILD ENTRY'), t);
await press(w, 'ADD POWER');
check('add power: from a source of yours to this station, in place', /ADD POWER · ORBITAL HYDRO ENTRY/.test(ftext(w)) && /TOORBITAL HYDRO ENTRY4-3/.test(ftext(w)) && float(w).querySelector('select[aria-label="Give from"]').value === '1-194', ftext(w));
await pickF(w, 'Give from', '0-9'); await press(w, 'FOR WHO IS OFF', float(w)); await settle(w, 400);
check('add power: the figure that brings who is off back is one press, and it is previewed', last(w, 'mcp_grid_preview').act === 'allocate' && last(w, 'mcp_grid_preview').args.to === '4-3' && last(w, 'mcp_grid_preview').args.power_mw > 0 && /BACK ONBOLO/.test(ftext(w)) && /SIGNSDOCKMASTER · TWICE/.test(ftext(w)), JSON.stringify(last(w, 'mcp_grid_preview')) + ftext(w));
await signT(w, 'ADD POWER');
check('add power: signs the reviewed allocation', (last(w, 'mcp_grid_act') || {}).act === 'allocate' && last(w, 'mcp_grid_act').reviewed === KEY, ftext(w));
await press(w, 'DONE', float(w));
w = await open('#energy/stations/@4-3/players'); await settle(w, 200);
t = text(w);
check('players: opens on those with no power, asking the backend for that page', tab(w) === 'STATIONS' && w.document.querySelector('.sx-objtabs a[aria-current="page"]').textContent === 'PLAYERS' && last(w, 'mcp_grid_station').view === 'dark' && w.document.querySelector('#workspace .sx-sec.sx-bad .sui-section-tag').textContent === 'ON IT · 4,852' && /BOLOORBITAL HYDRO10\.3KW5WOFF/.test(t), t);
check('players: not yours to manage, nobody can be disconnected and nobody connected', !btn(w, 'DISCONNECT') && !btn(w, 'CONNECT PLAYERS') && !!btn(w, 'CONNECT YOU'), t);
{
  // R4 #40: your own guild's players carry its name in teal; another guild's stays the plain door colour.
  const g4 = r => [...r.document.querySelectorAll('#workspace tbody tr')].map(tr => tr.cells[1] && tr.cells[1].querySelector('.sui-text-label')).filter(Boolean);
  check('players R4 #40: your guild in teal', g4(w).length && g4(w).every(l => l.textContent === 'ORBITAL HYDRO' && l.classList.contains('sui-text-primary')), text(w));
  const ow = await open('#energy/stations/@4-3/players', { mcp_grid_station: a => { const r = w.__FIX__.mcp_grid_station(a); return { ...r, players: { ...r.players, rows: r.players.rows.map(x => ({ ...x, guild: { id: '0-7', name: 'Tidewright' } })) } }; } }); await settle(ow, 200);
  check('players R4 #40: another guild is not teal', g4(ow).length && g4(ow).every(l => l.textContent === 'TIDEWRIGHT' && !l.classList.contains('sui-text-primary')), text(ow));
}
await press(w, 'ALL 4,852');
check('players: ALL asks for everyone', last(w, 'mcp_grid_station').view === 'all');
await press(w, 'CONNECT YOU');
check('connect you: the chain\'s own preview, as a ticket', last(w, 'mcp_chain_act_preview').act === 'station_connect' && last(w, 'mcp_chain_act_preview').args.station === '4-3' && /CONNECT TO A STATION/.test(ftext(w)), ftext(w));
await signT(w, 'CONNECT');
check('connect you: signs what was previewed', last(w, 'mcp_chain_act_sign').act === 'station_connect' && last(w, 'mcp_chain_act_sign').reviewed === 'e'.repeat(64));
await press(w, 'DONE', float(w));
w = await open('#energy/stations/@4-12/players'); await settle(w, 200);
const dis = [...w.document.querySelectorAll('#workspace a')].filter(a => a.textContent === 'DISCONNECT');
check('players of a station you own: DISCONNECT on everyone but you', dis.length === 1 && /VANTA-018/.test(dis[0].closest('tr').textContent), text(w));
dis[0].click(); await settle(w, 120);
check('disconnect: who goes, what they draw and their own power, on the chain\'s own preview', last(w, 'mcp_chain_act_preview').act === 'station_disconnect' && last(w, 'mcp_chain_act_preview').args.player === '1-271' && /THEY DRAW1\.2KW/.test(ftext(w)) && /THEIR OWN POWER0W/.test(ftext(w)), ftext(w));
await signT(w, 'DISCONNECT');
check('disconnect: signed against its review', last(w, 'mcp_chain_act_sign').act === 'station_disconnect' && last(w, 'mcp_chain_act_sign').args.player === '1-271');
await press(w, 'DONE', float(w));
await press(w, 'CONNECT PLAYERS'); await settle(w, 100);
check('connect players: yours that are elsewhere, where each is now', /VANTA-021 1-273 · ON ORBITAL HYDRO ENTRY/.test(ftext(w)) && !/VANTA-018/.test(ftext(w)), ftext(w));
float(w).querySelector('input[type="checkbox"]').click(); await settle(w, 400);
check('connect players: what it does to everyone on both', last(w, 'mcp_grid_preview').act === 'move_players' && /EACH ONNORTH RING4-12/.test(ftext(w)) && /EACH ONORBITAL HYDRO ENTRY4-3/.test(ftext(w)) && /ON IT4 → 5/.test(ftext(w)), ftext(w));
await signT(w, 'CONNECT');
check('connect players: one signature for all of them', JSON.stringify(last(w, 'mcp_grid_act').args) === '{"station":"4-12","players":["1-273"]}');

w = await open('#energy/stations/4-12/cap'); await settle(w, 320);
check('set cap: the old route opens its ticket over the page, once', w.location.hash === '#energy/stations/@4-12' && /CAP EACH ON NORTH RING/.test(ftext(w)) && last(w, 'terminal_substation_preview').args.value === '1500000', w.location.hash + ftext(w));
await typeF(w, 'Cap for each player', '1200 W');
check('set cap: who loses power before signing, and that a cap adds no room', last(w, 'terminal_substation_preview').args.value === '1200000' && /EACH GETS1\.5KW→1\.2KW/.test(ftext(w)) && /ROOM IT ADDSNONE/.test(ftext(w)) && /LOSE POWER/.test(ftext(w)) && /1 CONNECTED PLAYER\(S\) LOSE POWER/.test(ftext(w)) && calls(w, 'terminal_substation_action').length === 0, ftext(w));
await signT(w, 'SET CAP');
check('set cap: signs the reviewed cap', JSON.stringify(last(w, 'terminal_substation_action')) === JSON.stringify({ substationId: '4-12', action: 'connection_max', args: { value: '1200000', review_key: 'a'.repeat(64) } }), JSON.stringify(last(w, 'terminal_substation_action')));
w = await open('#energy/grid/4-12/cap', { terminal_substation_preview: a => ({ ...w.__FIX__.terminal_substation_preview(a), ok: false, problems: ['4-12 is closing and no longer takes changes'] }) });
await settle(w, 320); await signT(w, 'SET CAP');
check('set cap: a refusal is shown in the backend words and nothing signs', /4-12 IS CLOSING AND NO LONGER TAKES CHANGES/.test(ftext(w)) && calls(w, 'terminal_substation_action').length === 0, ftext(w));
w = await open('#energy/stations/@4-12'); await press(w, 'SET CAP'); await settle(w, 200); await press(w, 'NO CAP', float(w)); await settle(w, 320);
check('set cap: NO CAP is 0', last(w, 'terminal_substation_preview').args.value === '0');
await typeF(w, 'Cap for each player', '1.2 kw');
w.__FIX__.terminal_substation_action = refuse('refused: 4-12 is closing and no longer takes changes');
await signT(w, 'SET CAP');
check('set cap: a refusal at signing stays on the ticket', /REFUSED: 4-12 IS CLOSING/.test(ftext(w)), ftext(w));

w = await open('#energy/stations/@4-12'); await press(w, 'NAME · PICTURE');
await typeF(w, 'Substation name', 'North Deep'); await typeF(w, 'Substation picture', 'https://img.example/n.png');
check('name · picture: one ticket, each change previewed by its own act', last(w, 'mcp_grid_preview').act === 'name_station' && last(w, 'mcp_grid_preview').args.name === 'North Deep' && last(w, 'mcp_chain_act_preview').act === 'station_pfp' && last(w, 'mcp_chain_act_preview').args.station === '4-12' && /WHO SEES ITEVERY PLAYER, EVERY MAP/.test(ftext(w)), ftext(w));
await signT(w, 'SAVE');
check('name · picture: both are signed, one act each', last(w, 'mcp_grid_act').act === 'name_station' && last(w, 'mcp_chain_act_sign').act === 'station_pfp' && /NAMED · PICTURE SET/.test(ftext(w)), ftext(w));
await press(w, 'DONE', float(w));
await press(w, 'MAKE GUILD ENTRY'); await settle(w, 100);
check('make guild entry: where new members land now and after, through the guild\'s own preview', last(w, 'terminal_guild_admin_preview').action === 'entry_substation' && last(w, 'terminal_guild_admin_preview').args.substation === '4-12' && /ENTRY NOWORBITAL HYDRO ENTRY 4-3/.test(ftext(w)) && /ENTRY AFTERNORTH RING 4-12/.test(ftext(w)), ftext(w));
await signT(w, 'MAKE IT THE ENTRY');
check('make guild entry: signs the reviewed change', last(w, 'terminal_guild_admin').action === 'entry_substation' && last(w, 'terminal_guild_admin').args.substation === '4-12');
await press(w, 'DONE', float(w));
await press(w, 'CLOSE'); await settle(w, 320);
check('close: what ends and who gets the power back; a rental is only detached', /FEEDS IT · ENDS6-3 · 1\.5KW BACK TO YOU/.test(ftext(w)) && /RENTED IN · DETACHED, STILL BILLED6-55/.test(ftext(w)) && /4 PLAYERS WILL BE ON NO STATION/.test(ftext(w)) && /CANNOT BE UNDONE/.test(ftext(w)) && [...float(w).querySelectorAll('.sx-ticket-row')].some(r => r.textContent === 'CANNOT BE UNDONE' && r.querySelector('.sui-text-destructive')) && [...float(w).querySelectorAll('.sx-ticket-row')].at(-1).textContent === 'CANNOT BE UNDONE', ftext(w));
check('F11 close: each rental it sold ends, its renter paid the penalty in grams and their unused back, from the offer', /TERN · 11-412\.0KW· ENDS · PENALTY60g· UNUSED BACK540g/.test(ftext(w)) && /PENALTY TO RENTERS60g/.test(ftext(w)) && /RENTERS GET BACK540g/.test(ftext(w)) && /PAID FROMOFFER 10-31/.test(ftext(w)) && !/SOLD FROM IT · ENDED/.test(ftext(w)), ftext(w));
await pickF(w, 'Where its players go', '4-61');
check('close: where its players go is picked in the ticket', /PLAYERS GO TODOCKSIDE UNION ENTRY4-61/.test(ftext(w)) && last(w, 'mcp_grid_preview').args.to === '4-61', ftext(w));
await signT(w, 'CLOSE IT');
check('close: signs it', last(w, 'mcp_grid_act').act === 'close_station' && last(w, 'mcp_grid_act').args.to === '4-61');
w = await open('#energy/stations/@4-12', { mcp_grid_station: a => ({ ...w.__FIX__.mcp_grid_station(a), station: { ...w.__FIX__.mcp_grid_station(a).station, closing: true } }) });
check('a closing station holds every act, saying why', /CLOSING/.test(text(w)) && btn(w, 'SET CAP').hasAttribute('aria-disabled') && btn(w, 'CLOSE').hasAttribute('aria-disabled'), text(w));
w = await open('#energy/stations/@4-12/room'); await settle(w, 200);
check('room: how many more fit, opened in the page', /WHO FITS/.test(text(w)) && /HUNGRIEST TAKES1\.4KW/.test(text(w)) && w.document.querySelector('.sx-objtabs a[aria-current="page"]').textContent === 'OVERVIEW', text(w));
w = await open('#energy/stations/@4-12/sells'); await settle(w, 200);
t = text(w);
check('sells: the offer on it, its rentals out, what it can still sell and the safe part', /OFFERS ON IT · 1OFFER 10-31OPEN2gPER KW · BLOCK/.test(t) && /RENTALS OUT · 1/.test(t) && /11-41/.test(t) && /THE CHAIN'S LIMIT7\.0KWSAFE3\.1KWKEEPS3\.9KW FOR 4/.test(t) && /EARNED1,840g/.test(t) && /ACTIONSNEW OFFERCOLLECT/.test(t), t);
await press(w, 'NEW OFFER'); await settle(w, 400);
check('new offer from a station: the ONE form in a ticket, every field, previewed', /NEW OFFER/.test(ftext(w)) && /STATION/.test(ftext(w)) && /COINALPHA/.test(ftext(w)) && /SMALLEST RENTAL/.test(ftext(w)) && /LONGEST · BLOCKS/.test(ftext(w)) && /IF A RENTER ENDS IT% OF UNUSED/.test(ftext(w)) && /WHO MAY RENTANYONECHOSENNOBODY YET/.test(ftext(w)) && last(w, 'mcp_grid_preview').act === 'offer' && last(w, 'mcp_grid_preview').args.station === '4-12', ftext(w) + JSON.stringify(last(w, 'mcp_grid_preview')));

w = await open('#energy/stations/new/from/0-9'); await settle(w, 300);
await amountIs(w, '5', 'MW'); await type(w, 'Substation name', 'Dock Annex');
t = text(w);
check('new station: built on power from a source, owned by its guild, named', JSON.stringify(last(w, 'mcp_grid_preview')) === JSON.stringify({ act: 'build_station', args: { owner: '0-9', name: 'Dock Annex', source: '0-9', kind: 'dynamic', power_mw: 5e9 } }) && /COMES IN5\.0MWUSABLE4\.5MW/.test(t) && /EACH OF 10450\.0KW/.test(t), JSON.stringify(last(w, 'mcp_grid_preview')) + t);
await press(w, 'BUILD IT'); await signT(w, 'BUILD IT');
check('new station: signs what was reviewed', last(w, 'mcp_grid_act').act === 'build_station' && last(w, 'mcp_grid_act').reviewed === KEY, ftext(w));

w = await open('#energy/guild');
t = text(w);
check('guild grid: the old route reads the guild\'s substations', w.location.hash === '#energy/stations/guild' && last(w, 'viz_wall').scope === 'guild:0-1' && /ORBITAL HYDRO0-1/.test(t) && /4-324,85225W27\.0KW10\.3KW/.test(t), t);

/* ── The graphs (energy-power.js) ─────────────────────────────────────── */
{
  const hrefs = x => [...x.document.querySelectorAll('#workspace a[href]')].map(a => a.getAttribute('href'));
  const band = (x, name) => [...x.document.querySelectorAll('#workspace .en-band')].find(b => b.textContent.startsWith(name));
  let g = await open('#energy'), gt = text(g);
  check('flow: four questions, each a door to the page that shows why', /HEADROOM800W/.test(gt) && /RUNS SHORT35 MINNORTH RING/.test(gt) && /ONE LOSS TAKES4PLAYERS DOWN/.test(gt) && /SELLS FROM309mg/.test(gt)
    && [...g.document.querySelectorAll('#workspace a.en-ask')].map(a => a.getAttribute('href')).join(' ') === '#energy/outlook/1-194 #energy/outlook/4-12 #energy/outlook/lose/1-194/5-2300 #energy/market/sell', gt.slice(0, 260));
  check('flow: what comes in, a source that can be destroyed, and where it goes', /FIELD GENERATOR6\.7KWCAN BE DESTROYED/.test(gt) && /STATION SHARE1\.5KW/.test(gt) && /YOUR STRUCTS7\.2KW/.test(gt) && !!band(g, 'North Ring'), gt);
  check('flow: the spare is what can go without turning your own structs off, not the chain\'s larger figure', /SPARE800W/.test(gt) && !/6\.0KW/.test(gt), gt);
  check('flow: what is worth doing carries its act, sized', hrefs(g).includes('#energy/allocations/new/4-12?give=1556') && hrefs(g).includes('#energy/power/route/6-3') && hrefs(g).includes('#energy/outlook/lose/1-194/3-12'));
  // R4 #23: worst first, by the players each takes off; a risk is worded as one (what a loss WOULD take) with SEE and LOWER.
  {
    const rows = x => [...x.document.querySelectorAll('#workspace .en-move')].map(r => r.textContent);
    let r = rows(g);
    check('flow R4 #23: the four on North Ring lead the two a reactor loss would take; the risk is said as a risk', /^GIVE NORTH RING 1\.6KWSHORT IN 35 MIN · 4 PLAYERSGIVE$/.test(r[0]) && r[1] === 'REACTOR AAA LOSS TAKES 2LOWER NORTH RING 400W · 0 OFFSEELOWER', r.join(' | '));
    const few_ = await open('#energy', { mcp_power_overview: { ...w.__FIX__.mcp_power_overview, soonest: { ...w.__FIX__.mcp_power_overview.soonest, players: 1 } } });
    r = rows(few_);
    check('flow R4 #23: …and when the shortfall takes fewer, the loss leads', r[0] === 'REACTOR AAA LOSS TAKES 2LOWER NORTH RING 400W · 0 OFFSEELOWER' && /^GIVE NORTH RING/.test(r[1]), r.join(' | '));
  }
  // R4 #22: every source's words are stacked, its name over its figure, and the name is read whole (it wraps between its
  // words, never cut at the left edge); the rooms keep the labels apart. The longest generator type is in the fixture.
  {
    const I = w.__FIX__.mcp_infusions, long = await open('#energy', { mcp_infusions: { ...I, infusions: I.infusions.map(h => (h.destination_type === 'struct' ? { ...h, destination_label: '5-2300 · Continental Power Plant' } : h)) } });
    const ins = [...long.document.querySelectorAll('#workspace .en-at .en-in')];
    const tops = ins.map(n => parseFloat(n.parentElement.style.top));
    check('flow R4 #22: each source is its name over its figure, the longest name whole', ins.length >= 3 && ins.every(n => n.classList.contains('col') && n.classList.contains('en-stack')) && ins.some(n => n.firstChild.textContent === 'CONTINENTAL POWER PLANT') && /\.en-at \.en-in\.en-stack > :first-child \{ white-space: normal; overflow: visible; text-overflow: clip;/.test(css), ins.map(n => n.textContent).join(' | '));
    check('flow R4 #22: the source labels never overlap (each room holds its lines)', tops.every((t, i) => i === 0 || t - tops[i - 1] >= 30), tops.join(','));
  }
  check('flow: the page keeps who is offline, the replicants and Infuse', /OFFLINE NOW/.test(gt) && /REPLICANTS · THEIR OWN LOAD/.test(gt) && !!btn(g, 'HOLD INFUSE'));
  await press(g, 'DOCKSIDE UNION');
  check('flow: a guild treasury you run has its own flow', /ITS STAKE91\.7MW/.test(text(g)) && /NOT CONNECTED500\.0KW/.test(text(g)), text(g).slice(0, 600));
  g = await open('#energy'); band(g, 'North Ring').dispatchEvent(new g.Event('click', { bubbles: true })); await settle(g, 400);
  check('a band is pressed to take its route in hand', g.location.hash === '#energy/power/route/6-3' && /IF YOU LOSE/.test(text(g)) && /REACTOR AAA2 OFF/.test(text(g)), g.location.hash + text(g).slice(0, 300));
  await type(g, 'Power', '1.1'); await settle(g, 300);
  check('a route: lowering it says what each loss would then take', /REACTOR AAA2→0 OFF/.test(text(g)) && last(g, 'mcp_power_losses').powerMw === 1100000 && !!btn(g, 'SET 1.1KW'), text(g));
  await press(g, 'SET 1.1KW'); check('a route: nothing is signed before the ticket', calls(g, 'mcp_grid_act').length === 0 && !!float(g));
  await signT(g, 'SET 1.1KW');
  check('a route: the ticket signs that power on that allocation', last(g, 'mcp_grid_act').act === 'set_power' && JSON.stringify(last(g, 'mcp_grid_act').args) === '{"allocation":"6-3","power_mw":1100000}', JSON.stringify(last(g, 'mcp_grid_act')));
  // R4 #24: STOP IT is the heaviest act on a route: a destructive button in the row of acts, carrying what it takes down; its
  // ticket stays (it cannot be undone) and says so above who signs.
  g = await open('#energy/power/route/6-3'); await settle(g, 300);
  {
    const stop = btn(g, 'STOP IT · 1.5KW'), row = stop && stop.parentElement;
    check('a route R4 #24: STOP IT is a destructive button beside CANCEL, with the power it takes', !!stop && stop.classList.contains('sui-screen-btn') && stop.classList.contains('sui-mod-destructive') && !!find(row, 'a', 'CANCEL') && stop.nextElementSibling === find(row, 'a', 'CANCEL'), stop && row.textContent);
    await press(g, 'STOP IT · 1.5KW');
    check('a route R4 #24: its ticket says it cannot be undone, in red, above who signs', /STOP 6-3/i.test(ftext(g)) && /CANNOT BE UNDONESIGNS/.test(ftext(g)) && calls(g, 'mcp_grid_act').length === 0, ftext(g));
    await press(g, 'CANCEL', float(g));
  }
  g = await open('#energy/power/route/6-3'); await press(g, '4');
  check('a route can be split, and says how often that signs', /SPLIT 6-3/.test(ftext(g)) && /EACH PART375W/.test(ftext(g)) && /7 TIMES/.test(ftext(g)), ftext(g));

  const lost = { ...g.__FIX__.mcp_power_overview, gone: [{ id: '6-210', source: '1-194', destination: '4-40', kind: 'dynamic', power_mw: 139900000, at_ms: Date.now() - 480000 }, { id: '6-211', source: '1-194', destination: '4-61', kind: 'dynamic', power_mw: 300000, at_ms: Date.now() - 480000 }] };
  {
    // R4 #25: once something fell the tiles read from the loss to its cause: NO POWER, FELL, SINCE, and HEADROOM last.
    const darkOn = { ...lost, grid: { ...lost.grid, stations: lost.grid.stations.map(x => (x.id === '4-40' ? { ...x, dark: 182 } : x.id === '4-61' ? { ...x, dark: 108 } : x)) } };
    const fw = await open('#energy', { mcp_power_overview: darkOn });
    const tiles = [...fw.document.querySelectorAll('#workspace a.en-ask')].map(a => a.textContent);
    check('flow R4 #25: after a loss the tiles run NO POWER, FELL, SINCE, HEADROOM', tiles.length === 4 && tiles[0] === 'NO POWER290PLAYERS' && tiles[1] === 'FELL2ALLOCATIONS' && tiles[2] === 'SINCE8 MINAGO' && /^HEADROOM800W/.test(tiles[3]), tiles.join(' | '));
  }
  g = await open('#energy', { mcp_power_overview: lost }); await press(g, 'PUT THEM BACK');
  check('after a loss: the small one comes back whole, the big one with what is left', JSON.stringify(last(g, 'mcp_grid_preview').args.items) === '[{"source":"1-194","to":"4-40","power_mw":500000},{"source":"1-194","to":"4-61","power_mw":300000}]', JSON.stringify(last(g, 'mcp_grid_preview')));
  g = await open('#energy', { mcp_power_overview: refuse('the grid was not read') });
  check('flow unread: the words, a retry and the plain figures', /THE GRID WAS NOT READ/.test(text(g)) && !!btn(g, 'TRY AGAIN') && /SOURCES/.test(text(g)));

  g = await open('#energy', { mcp_power_overview: { ...w.__FIX__.mcp_power_overview, worst: null, fix: null, sources_unread: 'timeout' } });
  check('flow: with your sources unread no loss is called harmless', /ONE LOSS TAKES—SOURCES UNREAD/.test(text(g)));

  g = await open('#energy/outlook'); gt = text(g);
  check('outlook: opens on what runs short first, and lists what is scheduled', tab(g) === 'OUTLOOK' && /SHORT IN 35 MIN/.test(gt) && /135 MINMARROW · RENT ENDS-350W/.test(gt), gt);
  check('outlook: each thing you run is one press away, with when it runs short', hrefs(g).includes('#energy/outlook/1-194') && !!btn(g, 'NORTH RING 35 MIN'));
  check('outlook: the fix is sized, and the rental is renewed by its agreement, not its allocation', hrefs(g).includes('#energy/allocations/new/4-12?give=1556') && hrefs(g).includes('#energy/offers/11-40') && !hrefs(g).includes('#energy/offers/11-55'), hrefs(g).join(' '));
  check('outlook: the chart says its own reading aloud', /Now 100W, under nothing in 35 MIN/i.test(g.document.querySelector('#workspace .en-chart').getAttribute('aria-label')));
  g = await open('#energy/outlook', { mcp_power_outlook: a => { const v = { ...w.__FIX__.mcp_power_outlook(a) }; delete v.past; v.past_error = 'no'; return v; } });
  check('outlook: an unread day is said, never drawn flat', /THE LAST DAY COULD NOT BE READ/.test(text(g)));

  g = await open('#energy/outlook/lose/1-194'); gt = text(g);
  check('if you lose: each loss, what is left and who goes off, then in what order', /FIELD GENERATOR5-2300-5\.9KW2 OF 24/.test(gt) && /1REACTOR AAA GONE400W SHORT26-3 FALLSNORTH RING · 2 OFF/.test(gt), gt);
  check('if you lose: a YOU column says whether your own structs stay on, and the worst for you', /FALLSOFFYOUFIELD GENERATOR5-2300-5\.9KW2 OF 24OFFREACTOR AAA3-12-400W1 OF 22ON/.test(gt) && /WORST FOR YOU-3\.9KWLEFTYOU GO OFFLINE/.test(gt) && /NOTHING, AS NOW.*0ON/.test(gt), gt);
  check('if you lose: what makes it safe, with its price', /TAKE 400W OFF NORTH RING-90W EACH2→0LOWER/.test(gt) && /7 SIGNATURES2→1SPLIT/.test(gt), gt);
  g.document.querySelectorAll('#workspace tbody tr')[0].click(); await settle(g, 80);
  check('if you lose: a row opens that loss', g.location.hash === '#energy/outlook/lose/1-194/5-2300' && /THE GENERATOR/.test(text(g)) && hrefs(g).includes('#armada/orders/defend'), g.location.hash);

  g = await open('#energy/market'); gt = text(g);
  check('market: the offers as blocks, cheapest first, and the same power every way', /^Offers, cheapest first: \[OH\] 1-170.*Tidewright.*Cinder Works/i.test(g.document.querySelector('#workspace .en-chart').getAttribute('aria-label')) && /100W, EVERY WAY/.test(gt) && /LOWEST PRICE ASKED · 30 D/.test(gt), g.document.querySelector('#workspace .en-chart').getAttribute('aria-label'));
  band(g, 'CINDER WORKS').dispatchEvent(new g.Event('click', { bubbles: true })); await settle(g, 80);
  check('market: a block is pressed to quote it', /QUOTE · CINDER WORKS/.test(text(g)));
  g = await open('#energy/market/sell'); gt = text(g);
  check('sell: the ONE new-offer form, every field the offer takes, your offer in line among the others', tab(g) === 'MARKET' && /NEW OFFER/.test(gt) && /STATION/.test(gt) && /COINALPHA/.test(gt) && /PRICE · KW · DAY/.test(gt) && /SOLD IN STEPS OF1W100W1KW10KW/.test(gt) && /SMALLEST RENTAL/.test(gt) && /LARGEST RENTAL/.test(gt) && /SHORTEST · BLOCKS/.test(gt) && /LONGEST · BLOCKS/.test(gt) && /IF A RENTER ENDS IT% OF UNUSED/.test(gt) && /IF YOU END IT% OF USED/.test(gt) && /WHO MAY RENTANYONECHOSENNOBODY YET/.test(gt) && /IN LINE2ND OF 4/.test(gt) && /RENTED ACROSS THE MARKET · 30 D/.test(gt), gt);
  check('sell: what it does to the station\'s own players before it is signed', /EACH ONNORTH RING4-12/.test(gt) && /IT CAN SELL7\.0KW/.test(gt) && /FIXED FOR ITS LIFE/.test(gt), gt);
  /* 16,364 blocks a day here: 2g a KW a day is 122.2 micrograms a block, kept as 122 for each KW. */
  await type(g, 'Price of a KW a day', '2'); await settle(g, 300);
  check('sell: a price a day is sent as whole micro-coins for each step of power', (a => a.rate === 122 && a.rate_capacity === 1000000)(last(g, 'mcp_grid_preview').args) && /122µgFOR EACH 1\.0KW A BLOCK/i.test(text(g)) && !/COMES TO/.test(text(g)), JSON.stringify(last(g, 'mcp_grid_preview')));
  await type(g, 'Price of a KW a day', '0.00001'); await settle(g, 300);
  check('sell: a price too low for the step is said, and nothing can be signed', /TOO LOW FOR STEPS OF 1\.0KW/.test(text(g)), text(g));
  const steps_ = [...g.document.querySelectorAll('input[name="en-offer-step"]')];
  await type(g, 'Price of a KW a day', '0.03'); await settle(g, 300);
  check('sell: what rounding does to a low price is said', last(g, 'mcp_grid_preview').args.rate === 2 && /COMES TO 32\.70mg A KW, A DAY/i.test(text(g)), text(g));
  steps_[3].click(); await settle(g, 300);
  check('sell: bigger steps keep a low price closely', (a => a.rate === 18 && a.rate_capacity === 10000000)(last(g, 'mcp_grid_preview').args), JSON.stringify(last(g, 'mcp_grid_preview')));
  steps_[2].click(); await type(g, 'Price of a KW a day', '2'); await settle(g, 300);
  await press(g, 'OPEN OFFER'); await settle(g, 300);
  check('sell: the ticket names every term and that the price is fixed', /OPEN AN OFFER/.test(ftext(g)) && /A KW, A DAY2g/i.test(ftext(g)) && /PRICE122µgFOR EACH 1\.0KW A BLOCKFIXED FOR ITS LIFE/i.test(ftext(g)) && /EACH RENTAL1\.0KW TO 1\.0KW IN STEPS OF 1\.0KW/.test(ftext(g)) && /WHO MAY RENTANYONE/.test(ftext(g)), ftext(g));
  await signT(g, 'OPEN OFFER');
  const sold = last(g, 'mcp_grid_act');
  check('sell: signs station, sizes, terms, coin and price as reviewed', sold.act === 'offer' && sold.args.station === '4-12' && sold.args.power_mw === 1000000 && sold.args.min_mw === 100000 && sold.args.rate === 122 && sold.args.rate_capacity === 1000000 && sold.args.denom === 'ualpha' && sold.args.access === 'openMarket' && sold.args.min_blocks === 682 && sold.args.max_blocks === 7 * 16364 && sold.reviewed === KEY, JSON.stringify(sold));
  g = await open('#energy/stations/4-12/fit'); gt = text(g);
  check('who fits: how many more, and how many with more power', /1 MORE/.test(gt) && /HUNGRIEST TAKES1\.4KW/.test(gt) && /FITS5→5/.test(gt) && !/\bROOM\b/.test(gt), gt);
  await press(g, '+10');
  check('who fits: ten more gives the power it takes', /FITS5→14/.test(text(g)) && !!btn(g, 'GIVE 14.0KW') , text(g));
}

/* ── A station's own Access (access.js), and the offers a guild can rent ── */
{
  const line = (x, key) => x.document.querySelector('#workspace .ac-line[data-right="' + key + '"]');
  let g = await open('#energy/stations/4-12'); check('station: its Access is a tab of its page', [...g.document.querySelectorAll('#workspace .sx-objtabs a')].some(a => a.getAttribute('href') === '#energy/stations/@4-12/access'));
  g = await open('#energy/stations/4-3/access'); let gt = text(g);
  check('station access: its five rights, whose ranks they speak of, and who holds one by name', tab(g) === 'STATIONS' && g.document.querySelectorAll('#workspace .ac-line[data-right]').length === 5 && /ORBITAL HYDRO 0-1/.test(gt) && /LARCH 1-1933RANK 60TAKE BACKCONNECT PLAYERS, GIVE ITS POWER ON/.test(gt), gt);
  [...line(g, 'cap').querySelectorAll('.ac-band')].at(-1).click(); await settle(g, 60); await press(g, 'REVIEW'); await settle(g, 80);
  check('station access: a rule is set on the station itself, for that guild', JSON.stringify(last(g, 'mcp_access_preview').changes) === '[{"kind":"rule","object":"4-3","guild":"0-1","right":"cap","rank":"all"}]' && /CAP AND NAME · OH ENTRY1 → EVERYONE/.test(ftext(g)), ftext(g));
  await signT(g, 'SET'); check('station access: signed against that review', last(g, 'mcp_access_set').reviewed === 'd'.repeat(64));
  g = await open('#energy/stations/4-9/access'); gt = text(g);
  check('station access: one that is not yours says what you may do, the rank the rest needs, and whom to ask', /YOU MAYCONNECT PLAYERSRANK 1 TO 50/.test(gt) && /GIVE ITS POWER ONNEEDS RANK 1/.test(gt) && /CLOSE ITNOT BY RANK/.test(gt) && /WHO CAN GIVE ITSABLE 1-12OWNER/.test(gt) && !line(g, 'cap').querySelector('a.ac-band'), gt);

  const one = over => ({ terminal_providers: { ...w.__FIX__.terminal_providers, providers: w.__FIX__.terminal_providers.providers.map(p => ({ ...p, access: 'guildMarket', ...over })) } });
  g = await open('#energy/offers', one({ guild_reach: 0 }));
  check('offers: guild only with the guild never let in is an offer nobody can rent', /NOBODY CAN RENT IT/.test(text(g)), text(g));
  g = await open('#energy/offers/10-31', one({ guild_reach: 0 })); await press(g, 'WHO MAY RENT'); await settle(g, 120);
  check('offers: WHO MAY RENT says the guild is not let in, and letting it in is previewed at once', /THE GUILDNOT LET IN/.test(ftext(g)) && last(g, 'terminal_provider_preview').action === 'access' && last(g, 'terminal_provider_preview').args.policy === 'guild');
  g = await open('#energy/offers', one({ guild_reach: 1000000 })); check('offers: one the guild may rent says GUILD ONLY', /GUILD ONLY/.test(text(g)) && !/NOBODY CAN/.test(text(g)));
  g = await open('#energy/offers', one({})); check('offers: an unread rule is not called shut', /GUILD ONLY/.test(text(g)) && !/NOBODY CAN/.test(text(g)));
}

/* ── Market ────────────────────────────────────────────────────────────── */
w = await open('#energy/market');
t = text(w);
check('market: each rate has its unit beside it, in whole coins per KW per block', /TIDEWRIGHT1g4\.0KW/.test(t) && /CINDER WORKS2 TIDE12\.5KW/.test(t) && /\[OH\] 1-1701 BLEEP864W/.test(t) && !/\bEEP\b|\bIDE\b/.test(t), t);
check('market: terms are lengths of time written one way', /9 MIN TO 7 H/.test(t) && /9 MIN TO 1 D/.test(t) && /9 MIN TO 61 D/.test(t) && !/9M–|–7H/.test(t), t);
check('market: the day price is one currency down the column, Alpha, marked on every figure', /TIDEWRIGHT1g4\.0KW9 MIN TO 7 H16\.36kg/.test(t) && /CINDER WORKS2 TIDE12\.5KW9 MIN TO 1 D39\.12kg/.test(t) && /\[OH\] 1-1701 BLEEP864W9 MIN TO 61 D309mg/.test(t), t);
// R3 Fix 7 (keeper provider_cache.go AgreementVerify: capacity > substation.GetAvailableCapacity() is refused): an offer's UP TO is what its
// station can still give, never the larger figure it advertises; OPEN POWER is the sum of those, each station once.
check('market Fix 7: UP TO is held to what the offer\'s station can give (1 MW advertised, 864 W there)', w.__FIX__.terminal_market.providers.find(p => p.id === '10-14').provider.capacity_max === 1000000000 && /\[OH\] 1-1701 BLEEP864W/.test(t) && !/1\.0MW/.test(t.split('YOU RENT')[0]), t);
check('market Fix 7: OPEN POWER is what can be rented, not the sum of the advertised maxima', /OPEN POWER17\.4KWFOR RENT/.test(t) && 4000000 + 12500000 + 864000 === 17364000, t.slice(0, 300));
check('market: a seller with no name shows the guild tag and the id', /\[OH\] 1-170/.test(t));
// Fix-first 4: the backend's summary is over every offer on the chain (its lowest is another guild's guild-only offer, its
// median the player's own); the tiles are worked from the offers in the rent list, each restated in Alpha per KW per day.
check('market 4: the fixture summary is the live shape (cheapest is guild-only, median is the player\'s own)', w.__FIX__.terminal_market.best_alpha_per_kw_day < 0.01 && w.__FIX__.terminal_market.median_alpha_per_kw_day === 8151);
check('market 4: LOWEST and MEDIAN are of what can be rented, and say so', /FOR RENT3OF 5 OFFERS/.test(t) && /LOWEST309mgA KW, A DAY/.test(t) && /MEDIAN16\.36kgA KW, A DAY/.test(t) && /OPEN POWER17\.4KWFOR RENT/.test(t) && !/5\.46mg/.test(t.split('ORDER')[0]) && !/8\.15kg/.test(t.split('ORDER')[0]), t.slice(0, 300));
{
  const two = await open('#energy/market', { terminal_market: { ...w.__FIX__.terminal_market, providers: w.__FIX__.terminal_market.providers.filter(p => p.id !== '10-9') } });
  check('market 4: an even count takes the middle of the two', /LOWEST309mg/.test(text(two)) && /MEDIAN8\.18kg/.test(text(two)), text(two).slice(0, 300));
  const none = await open('#energy/market', { terminal_market: { ...w.__FIX__.terminal_market, providers: w.__FIX__.terminal_market.providers.filter(p => ['10-31', '10-11'].includes(p.id)) } });
  check('market 4: with nothing to rent there is no price, though the chain has offers', /FOR RENT0OF 2 OFFERS/.test(text(none)) && /LOWEST—/.test(text(none)) && /MEDIAN—/.test(text(none)), text(none).slice(0, 300));
}
check('market: what you rent, with the time it has left', /YOU RENT/.test(t) && /1-882\.0KW35 MINENDING/.test(t), t);
check('market: the quote starts at the provider minimum and totals in its coin', /QUOTE · TIDEWRIGHT/.test(t) && /TOTAL10g/.test(t) && /YOU HAVE2,418g/.test(t) && /LASTS9 MIN/.test(t), t);
check('market: providers carry the message icon', w.document.querySelectorAll('#workspace td.sx-door a.door').length === 3);
{
  const tables = [...w.document.querySelectorAll('#workspace table.t')];
  const heads = [...tables[0].querySelectorAll('thead th')].map(h => h.textContent).filter(Boolean);
  check('market: one unit per column, named in its heading', heads.join('|') === 'PROVIDER|PER BLOCK|UP TO|TERM|PER DAY' && /PRICES PER KW/.test(t), heads.join('|'));
  const rows = [...tables[0].querySelectorAll('tbody tr')], names = rows.map(r => r.firstChild.textContent);
  check('market: only what can be rented is in the rent list', names.join('|') === 'TIDEWRIGHT|CINDER WORKS|[OH] 1-170' && /3 OF 3/.test(t), names.join('|'));
  const shut = [...tables[1].querySelectorAll('tbody tr')];
  check('market: a guild-only or closed offer is listed apart with its state, and is not rentable', /NOT FOR RENT · 1/.test(t) && shut.map(r => r.firstChild.textContent + ':' + r.lastChild.textContent).join('|') === 'SABLE GRID:GUILD ONLY', shut.map(r => r.textContent).join('|'));
  // R3 §4: the player's own offers are their own list, each in the state Offers gives it (never a bare YOURS under NOT FOR RENT).
  const mineRows = [...tables[2].querySelectorAll('tbody tr')];
  check('market §4: your own offers are listed apart, each with the state Offers gives it', /YOUR OFFERS · 1/.test(t) && mineRows.map(r => r.firstChild.textContent + ':' + r.lastChild.textContent).join('|') === 'YOU:OPEN' && mineRows[0].lastChild.querySelector('a').getAttribute('aria-label') === 'Offer 10-31, open', mineRows.map(r => r.textContent).join('|'));
  check('market: what is not for rent is in the hint tone, its state in words', [...shut[0].querySelectorAll('td > .sui-text-label, th > .sui-text-label')].slice(0, 4).every(l => l.classList.contains('sui-text-hint')) && shut[0].lastChild.textContent === 'GUILD ONLY', shut[0].textContent);
  check('market: the order chips say what they order by', !!btn(w, 'LOWEST PRICE') && !!btn(w, 'LONGEST TERM') && !!btn(w, 'MOST POWER') && /ORDERLOWEST PRICE/.test(t));
  await press(w, 'MOST POWER');
  check('market: most power first', [...w.document.querySelectorAll('#workspace table.t')[0].querySelectorAll('tbody tr')].map(r => r.firstChild.textContent).join('|') === 'CINDER WORKS|TIDEWRIGHT|[OH] 1-170');
  check('market: YOU RENT is a box of the table\'s own column', (() => { const x = [...w.document.querySelectorAll('#workspace .sx-sec')].find(y => y.firstChild.textContent === 'YOU RENT'); return x.parentElement === w.document.querySelectorAll('#workspace table.t')[0].parentElement.parentElement; })());
  shut[0].click(); await settle(w, 80);
  check('market: a guild-only offer opens as a quote that cannot be rented', /QUOTE · SABLE GRID/.test(text(w)) && /GUILD ONLY/.test(text(w)) && [...w.document.querySelectorAll('#workspace a.sui-screen-btn')].find(a => /^RENT /.test(a.textContent)).hasAttribute('aria-disabled'), text(w).slice(-400));
  [...w.document.querySelectorAll('#workspace table.t')[2].querySelectorAll('tbody tr')][0].click(); await settle(w, 80);
  check('market: your own offer opens its page, not a quote', w.location.hash === '#energy/market/@10-31' && calls(w, 'mcp_energy_rent').length === 0, w.location.hash);
  const closed = JSON.parse(JSON.stringify(w.__FIX__.terminal_market));
  closed.providers[1].provider.open = false; closed.providers[1].policy = 'closedMarket';
  const w1 = await open('#energy/market', { terminal_market: closed });
  check('market: an offer its owner closed is not in the rent list', /FOR RENT2OF 5 OFFERS/.test(text(w1)) && /TIDEWRIGHT1g4\.0KW9 MIN TO 7 HCLOSED/.test(text(w1)) && /QUOTE · CINDER WORKS/.test(text(w1)), text(w1));
  const cheap = JSON.parse(JSON.stringify(w.__FIX__.terminal_market));
  cheap.providers[1].provider.alpha_per_kw_day = 0.005455090909090909;
  const w2 = await open('#energy/market/10-31', { terminal_market: cheap });
  check('market: a day price under one Alpha is not rounded to nothing', /TIDEWRIGHT1g4\.0KW9 MIN TO 7 H5\.46mg/.test(text(w2)), text(w2).slice(0, 400));
  check('market: a route naming your own offer still quotes someone else', /QUOTE · TIDEWRIGHT/.test(text(w2)));
  const w3 = await open('#energy/market', { terminal_market: { providers: cheap.providers.slice(0, 1) }, terminal_agreements: { player: '1-194', height: 1, bought: [], sold: [] } });
  check('market: with only your own offers there is nothing to quote', /QUOTENOTHING TO RENT/.test(text(w3)) && /YOUR OFFERS · 1/.test(text(w3)) && /0 OF 0/.test(text(w3)) && !/RENT \d/.test(text(w3)), text(w3));
  w = await open('#energy/market');
}
await type(w, 'Capacity in watts', 1000); await type(w, 'Duration in blocks', 100);
check('market: capacity × blocks × rate', /TOTAL100g/.test(text(w)) && !!btn(w, 'RENT 1.0KW'), text(w));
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
  check('EnergyMath: a rate buys rateCapacity mW, and a rental is whole steps of it (chain v0.24)', M.cost(5000000, 100, 3, 1000) === '1500000' && M.cost(5000000, 100, 3) === M.cost(5000000, 100, 3, '1') && M.fitsStep(5000000, 1000) && !M.fitsStep(5000500, 1000) && M.step('nonsense') === 1);
  check('EnergyMath: where rented power can land, the joined station first', lands.map(x => x.id).join('|') === '4-12|4-3|4-9' && lands[0].joined === true && lands[0].name === 'North Ring' && lands[2].role === 'FED' && lands[0].connections === 4, JSON.stringify(lands));
}
check('market: more than one station to land on is a choice', /LANDS ON4-12 · JOINED · OWN4-3 · ENTRY · GUILD4-9 · FED/.test(text(w)), text(w));
await press(w, 'RENT 1.0KW');
check('market: rent ticket shows the whole cost before signing', /TOTAL100g/.test(ftext(w)) && /LANDS ON4-12/.test(ftext(w)) && /YOUR SHARE1\.5KW→1\.5KW/.test(ftext(w)) && calls(w, 'mcp_energy_rent').length === 0, ftext(w));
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
check('market: a guild-token offer totals in that token', /QUOTE · CINDER WORKS/.test(text(w)) && /TOTAL200 TIDE/.test(text(w)) && /CINDER WORKS2 TIDE12\.5KW/.test(text(w)), text(w));
// Fix-first 3: the chain takes the whole cost from the renter's vault in the offer's own coin (msg_server_agreement_open.go HasBalance).
check('market 3: a token the player holds none of cannot be rented, and the quote says what is held', /YOU HAVE0 TIDE/.test(text(w)) && /SHORT BY200 TIDE/.test(text(w)) && btn(w, 'RENT 1.0KW').hasAttribute('aria-disabled'), text(w).split('QUOTE')[1]);
{
  // The live case: [OH] 1-170 advertises up to 1 MW from a station that gives 864 W; the vault holds 0.53516 BLEEP.
  const q = await open('#energy/market/10-14');
  await type(q, 'Capacity in watts', 1000);
  // R3 Fix 7 / M3: asking for more than the station has left is shut before the chain refuses it, and the quote says what is left.
  check('market Fix 7: more than the station has left cannot be rented, though the offer advertises it', btn(q, 'RENT 1.0KW').hasAttribute('aria-disabled') && /TOTAL—/.test(text(q).split('QUOTE')[1]) && /POWER · W1W TO 864W/.test(text(q).split('QUOTE')[1]), text(q).split('QUOTE')[1]);
  check('market M3: the quote says what the offer\'s station can still give, beside what the offer says', /STATION HAS LEFT864WOFFER SAYS UP TO1\.0MW/.test(text(q).split('QUOTE')[1]), text(q).split('QUOTE')[1]);
  await type(q, 'Capacity in watts', 800);
  const qt = text(q).split('QUOTE')[1];
  check('market 3: 80 BLEEP against 0.53516 held shuts RENT', /TOTAL80 BLEEP/.test(qt) && /YOU HAVE0\.53516 BLEEP/.test(qt) && /SHORT BY79\.46 BLEEP/.test(qt) && btn(q, 'RENT 800W').hasAttribute('aria-disabled'), qt);
  // R3 W2: short of a guild's coin, the quote leads to that guild's token page (where the coin is bought): a link, not a sentence.
  check('market W2: short of a guild coin, the quote links to that guild\'s token', btn(q, 'GET BLEEP') && btn(q, 'GET BLEEP').getAttribute('href') === '#guild/token/0-1/buy', qt);
  btn(q, 'RENT 800W').click(); await settle(q, 60);
  check('market 3: a shut RENT opens no ticket', !float(q) && calls(q, 'mcp_energy_rent').length === 0);
  check('market 3: the shortfall is in the destructive tone', [...q.document.querySelectorAll('#workspace .ln')].filter(r => /^(TOTAL|YOU HAVE|SHORT BY)/.test(r.textContent)).every(r => r.lastChild.classList.contains('sui-text-destructive')));
  await type(q, 'Capacity in watts', 5);
  check('market 3: within what is held it can be rented', /TOTAL0\.5 BLEEP/.test(text(q)) && /YOU HAVE0\.53516 BLEEP/.test(text(q)) && !/SHORT BY/.test(text(q)) && !btn(q, 'RENT 5W').hasAttribute('aria-disabled'), text(q).split('QUOTE')[1]);
  const a = await open('#energy/market/10-7');
  await type(a, 'Capacity in watts', 4000); await type(a, 'Duration in blocks', 5000);
  check('market 3: Alpha is checked against the same vault read', /TOTAL20,000g/.test(text(a)) && /YOU HAVE2,418g/.test(text(a)) && /SHORT BY17,582g/.test(text(a)) && btn(a, 'RENT 4.0KW').hasAttribute('aria-disabled'), text(a).split('QUOTE')[1]);
  check('market W2: short of Alpha, the quote offers the sweep in place (B2: no hop to Assets)', btn(a, 'SWEEP ALPHA') && btn(a, 'SWEEP ALPHA').getAttribute('href') === '#' && !btn(a, 'GET BLEEP'));
  {
    const a = await open('#energy/market/10-7');
    await type(a, 'Capacity in watts', 4000); await type(a, 'Duration in blocks', 5000);
    await press(a, 'SWEEP ALPHA'); await settle(a, 120);
    const dry = calls(a, 'mcp_mass_action').at(-1)?.args.request;
    check('B2 sweep: the ticket opens over the market on the Sweep Order\'s own dry run', a.location.hash === '#energy/market/10-7' && /SWEEP ALPHA/.test(ftext(a)) && /READY41\.20kg/.test(ftext(a)) && /FROM2 OF 3 REPLICANTS/.test(ftext(a)) && /TOYOU/.test(ftext(a)) && dry && dry.mode === 'dry_run' && dry.action === 'sweep_alpha' && dry.args.to_owner_id === '1-194', ftext(a) + JSON.stringify(dry));
    await signT(a, 'SWEEP');
    const run = calls(a, 'mcp_mass_action').at(-1)?.args.request;
    check('B2 sweep: SWEEP signs the dry run\'s plan, and says how many it sends', run && run.mode === 'execute' && run.plan.length === 2 && /SWEEPING 2/.test(ftext(a)), ftext(a) + JSON.stringify(run));
    await press(a, 'DONE', float(a));
  }
  check('market M3: a station that covers the whole offer adds no second figure', /STATION HAS LEFT81\.0KW/.test(text(a)) && !/OFFER SAYS UP TO/.test(text(a)), text(a).split('QUOTE')[1]);
  const u = await open('#energy/market/10-14', { mcp_inventory: refuse('could not read the vault') });
  await type(u, 'Capacity in watts', 800);
  check('market 3: with the vault unread nothing is claimed about a token balance', !/YOU HAVE/.test(text(u).split('QUOTE')[1]) && !btn(u, 'RENT 800W').hasAttribute('aria-disabled'), text(u).split('QUOTE')[1]);
  // W10: the act sits under the two fields and the cost, above the landing choice and the terms.
  const kids = [...btn(a, 'RENT 4.0KW').parentElement.children], at = kids.indexOf(btn(a, 'RENT 4.0KW'));
  check('market W10: RENT comes straight after the amount, the blocks and the total', at > 0 && /TOTAL/.test(kids[at - 1].textContent) && kids.slice(at + 1).some(k => /STATION HAS LEFT/.test(k.textContent)) && !kids.slice(0, at).some(k => /STATION HAS LEFT|LANDS ON/.test(k.textContent)), kids.map(k => k.textContent.slice(0, 20)).join('|'));
  // R3 §4: the quote is short enough to sit above the fold: each field's limits are on its own label line, and the price
  // per KW (the chosen row's own, in the table) is not said twice.
  check('market §4: the quote says each limit beside its field and repeats no price', /POWER · W100W TO 4\.0KW/.test(kids.map(k => k.textContent).join('|')) && /BLOCKS100 TO 5,000/.test(kids.map(k => k.textContent).join('|')) && !/PER KW · (BLOCK|DAY)/.test(kids.map(k => k.textContent).join('|')), kids.map(k => k.textContent.slice(0, 24)).join('|'));
}
w = await open('#energy/market/10-7', { mcp_energy_rent: refuse('capacity must be between 100000 and 4000000') });
await press(w, 'RENT 100W'); await signT(w, 'RENT');
check('market: a refusal stays on the ticket in the backend words', /CAPACITY MUST BE BETWEEN 100000 AND 4000000/.test(ftext(w)));
await press(w, 'CANCEL', float(w));
check('market: after a refusal the room says nothing was spent and offers ways on', /RENT REFUSED/.test(text(w)) && /capacity must be between/.test(text(w)) && /NOTHING WAS SPENT/.test(text(w)) && /SWEEP ALPHA FIRST/.test(text(w)));
{
  // R3 Fix 7: an offer whose station cannot cover even its smallest rental is not for rent, and says why (the live 10-5: 1 W from a station that gives 0.9 W).
  const m = JSON.parse(JSON.stringify(w.__FIX__.terminal_market));
  m.providers.push({ id: '10-21', kind: 'provider', owner: { id: '1-404', name: 'Lorraine-Hamilton', tag: 'SN' }, policy: 'openMarket', provider: { rate_amount: 1, rate_denom: 'ualpha', denom_label: 'ualpha', capacity_min: 1000, capacity_max: 1000, duration_min: 10, duration_max: 10, open: true, alpha_per_kw_day: 16363.6, substation_id: '4-15', station_available_mw: 900 } });
  m.providers[0].provider = { ...m.providers[0].provider, capacity_min: 8000000, capacity_max: 8000000 };
  const d = await open('#energy/market', { terminal_market: m });
  const dt = text(d);
  check('market Fix 7: an offer its station cannot cover is not for rent, in words', /FOR RENT3OF 6 OFFERS/.test(dt) && /LORRAINE-HAMILTON1g0\.9W53 S TO 53 SNO POWER LEFT/.test(dt) && !/LOWEST[\d.]+m?g.*LORRAINE/.test(dt.split('ORDER')[0]), dt);
  check('market Fix 7: your own offer that nobody can rent says so (7 KW left for an 8 KW smallest rental)', /YOUR OFFERS · 1PROVIDERPER BLOCKUP TOTERMSTATEYOU2g7\.0KW9 MIN TO 7 HCANNOT BE RENTED/.test(dt), dt);
}
w = await open('#energy/market/compare', { terminal_market: { providers: [] }, terminal_agreements: { player: '1-194', height: 1, bought: [], sold: [] } });
check('market: empty states', w.location.hash === '#energy/market' && /NOTHING TO RENT/.test(text(w)) && /NOTHING RENTED/.test(text(w)));
w = await open('#energy/market', { terminal_energy: { ...w.__FIX__.terminal_energy, substation: { id: '', connections: 1 }, destinations: [], selling: null }, mcp_allocations: { player_id: '1-194', allocations: [], substations: [] }, terminal_substations: { ok: true, owner: '1-194', substations: [] } });
check('market: not connected cannot rent', /NOT CONNECTED/.test(text(w)) && btn(w, 'RENT 100W').hasAttribute('aria-disabled'), text(w));

/* ── Offers ────────────────────────────────────────────────────────────── */
w = await open('#energy/market/agreements');
t = text(w);
check('offers: the old agreements route lands on offers', w.location.hash === '#energy/offers' && tab(w) === 'MARKET');
check('offers: your offer with what is sold and earned', /OFFER 10-31OPEN/.test(t) && /SOLD2\.0KWOF5\.0KW/.test(t) && /PER KW · BLOCK2g/.test(t) && /EARNED1,840g/.test(t), t);
check('offers: agreements both ways, and ended rentals', /AGREEMENTS · 2/.test(t) && /1-88IN2\.0KW35 MINENDING/.test(t) && /1-77OUT2\.0KW15 HACTIVE/.test(t) && /RENTALOFFERPOWERENDED11-1210-11300W2 D AGO/.test(t) && !/END BLOCK/.test(t), t);
{
  // R3 §4: every offer card has one shape: the offer and its message icon on a fixed first line, its state on the line under it.
  const closedOffer = { ...w.__FIX__.terminal_providers.providers[0], id: '10-6', access: 'closedMarket', sold_mw: 0, agreements: [] };
  const dry = { ...w.__FIX__.terminal_providers.providers[0], id: '10-5', capacity_min: 1000, capacity_max: 1000, substation_id: '4-15', station_available_mw: 900, sold_mw: 0, agreements: [] };
  const o = await open('#energy/offers', { terminal_providers: { ok: true, owner: '1-194', height: 1, providers: [closedOffer, dry, w.__FIX__.terminal_providers.providers[0]] } });
  const cards = [...o.document.querySelectorAll('#workspace .bx')].filter(b => /^OFFER 10-/.test(b.textContent));
  check('offers §4: each card\'s head is the offer and its message icon, its state the line under it', cards.length === 3 && cards.every(c => c.firstChild.classList.contains('en-card-head') && c.firstChild.querySelectorAll('a').length === 2 && !c.firstChild.querySelector('.sui-badge') && c.children[1].querySelectorAll('.sui-badge').length === 1) && /\.ln\.en-card-head \{ flex-wrap: nowrap/.test(css), cards.map(c => c.firstChild.textContent + '/' + c.children[1].textContent).join('|'));
  // R3 Fix 7: the live 10-5 sells exactly 1 W from a station that gives 0.9 W: no rental can ever be opened, and the card says so.
  check('offers Fix 7: an offer nobody can rent says its state, and what its station has left', /OFFER 10-5CANNOT BE RENTEDSOLD0WOF1WSTATION HAS LEFT0\.9W/.test(text(o)) && /OFFER 10-6CLOSED/.test(text(o)) && /OFFER 10-31OPEN/.test(text(o)), text(o));
  check('offers §4: a closed offer nobody rents from is a short card', cards[2].children.length < cards[1].children.length && /^OFFER 10-6CLOSEDEARNED1,840gTERMSCOLLECT$/.test(cards[2].textContent), cards[2].textContent);
  check('offers: open offers lead the column', cards.map(c => c.firstChild.textContent).join('|') === 'OFFER 10-5|OFFER 10-31|OFFER 10-6', cards.map(c => c.firstChild.textContent).join('|'));
  const one = await open('#energy/offers/10-5', { terminal_providers: { ok: true, owner: '1-194', height: 1, providers: [dry] } });
  check('an offer Fix 7: its page says why nobody can rent it', /OFFER 10-5OFFERON4-15· BYYOUCANNOT BE RENTED/.test(text(one)) && /THE CHAIN'S LIMIT0\.9WSMALLEST RENTAL 1W · NOT RENTABLE/.test(text(one)), text(one));
  // The station's room read from the stations the player runs, when the offers read does not carry it (a backend before this change).
  const old = await open('#energy/offers', { terminal_providers: { ok: true, owner: '1-194', height: 1, providers: [{ ...dry, station_available_mw: undefined }] }, terminal_substations: { ok: true, owner: '1-194', substations: [{ id: '4-15', owner: '1-194', capacity_mw: 1000, load_mw: 0, usable_mw: 900, share_mw: 900, connection_count: 0, connection_max_mw: 0 }] } });
  check('offers Fix 7: with no figure on the offer, the station\'s own record gives it', /OFFER 10-5CANNOT BE RENTED/.test(text(old)) && /STATION HAS LEFT0\.9W/.test(text(old)), text(old));
}
check('offers: spare to sell and income', /SPARE TO SELL900W/.test(t) && /EARNING212gA DAY/.test(t) && !!btn(w, 'RENEW 1-88'), t);
check('offers W10: what there is to sell and the page\'s acts lead the page, above the offers', t.indexOf('NEW OFFER') < t.indexOf('YOUR OFFERS') && t.indexOf('SPARE TO SELL') < t.indexOf('YOUR OFFERS') && btn(w, 'NEW OFFER').getAttribute('href') === '#energy/market/sell', t.slice(0, 200));
{
  const z = await open('#energy/offers', { terminal_energy: { ...w.__FIX__.terminal_energy, rented_total_mw: -0, selling: { ...w.__FIX__.terminal_energy.selling, income_g_day: -0, sold_mw: -0 } } });
  check('offers D16: nothing earned is 0, never a negative zero', /EARNING0gA DAY/.test(text(z)) && !/-0/.test(text(z)), text(z).slice(0, 200));
}
await press(w, 'COLLECT');
check('collect earnings: previewed, then a ticket', last(w, 'terminal_provider_preview').action === 'withdraw' && /COLLECTS1,840g/.test(ftext(w)) && calls(w, 'terminal_provider_action').length === 0, ftext(w));
await signT(w, 'COLLECT');
check('collect earnings: signs withdraw', JSON.stringify(last(w, 'terminal_provider_action')) === '{"providerId":"10-31","action":"withdraw","args":{}}');
w = await open('#energy/offers', { terminal_providers: { ok: true, owner: '1-194', height: 1, providers: [] }, terminal_agreements: refuse('could not list agreements: timeout'), terminal_rental_history: refuse('The guild index is still catching up.') });
check('offers: empty and unread states each in their place', /NOTHING OFFERED/.test(text(w)) && /COULD NOT LIST AGREEMENTS: TIMEOUT/.test(text(w)) && /THE GUILD INDEX IS STILL CATCHING UP/.test(text(w)), text(w));

/* ── An offer: its ONE page ── */
w = await open('#energy/offers/10-31');
t = text(w);
check('an offer: the old route is its page over Market, terms locked where the chain fixes them', w.location.hash === '#energy/offers/@10-31' && tab(w) === 'MARKET' && /OFFER 10-31OFFERONNORTH RING4-12· BYYOUOPENEARNED, NOT COLLECTED1,840g/.test(t) && /KW · BLOCK2gKW · DAY32\.72kgA RENTAL1\.0KW TO 5\.0KWTERM9 MIN TO 7 HRENTER ENDS0%YOU END0%WHO MAY RENTANYONE/.test(t), t);
check('an offer: what its station can still give, the safe part, and who rents', /THE CHAIN'S LIMIT7\.0KWSAFE3\.1KWON IT4EACH GETS1\.5KW/.test(t) && /RENTERS · 1 · 2\.0KW/.test(t) && /1-772\.0KW15 H11-41/.test(t) && /ACTIONSCOLLECTSIZES · TERMWHO MAY RENTEND OFFER/.test(t), t);
await press(w, 'COLLECT');
check('collect: previewed, then a ticket in place', last(w, 'terminal_provider_preview').action === 'withdraw' && /COLLECTS1,840g/.test(ftext(w)) && calls(w, 'terminal_provider_action').length === 0, ftext(w));
await signT(w, 'COLLECT');
check('collect: signs withdraw', JSON.stringify(last(w, 'terminal_provider_action')) === '{"providerId":"10-31","action":"withdraw","args":{}}');
await press(w, 'DONE', float(w));
await press(w, 'SIZES · TERM');
check('sizes · term: four limits, what stays fixed', /SIZES AND TERM · OFFER 10-31/.test(ftext(w)) && /PRICE, PENALTIESFIXED · END THE OFFER TO CHANGE/.test(ftext(w)) && /RENTALS NOWKEEP THEIR TERMS/.test(ftext(w)), ftext(w));
await typeF(w, 'Largest rental', '8 kw'); await typeF(w, 'Longest term in blocks', 6000);
check('sizes · term: each limit changed is previewed on its own', calls(w, 'terminal_provider_preview').some(c => c.args.action === 'capacity_max' && c.args.args.value === 8000000) && calls(w, 'terminal_provider_preview').some(c => c.args.action === 'duration_max' && c.args.args.value === 6000) && /2 CHANGES/.test(ftext(w)), ftext(w));
await signT(w, 'SAVE');
const acts_ = calls(w, 'terminal_provider_action').map(c => c.args.action);
check('sizes · term: one signed act for each limit changed', acts_.slice(-2).join() === 'capacity_max,duration_max' && /2 CHANGES SAVED/.test(ftext(w)), acts_.join() + ftext(w));
await press(w, 'DONE', float(w));
await press(w, 'WHO MAY RENT');
float(w).querySelectorAll('input[name="en-who-rents"]')[1].click(); await settle(w, 300);
check('who may rent: the guild, previewed', last(w, 'terminal_provider_preview').action === 'access' && last(w, 'terminal_provider_preview').args.policy === 'guild' && /RENTALS NOWRUN TO THEIR END/.test(ftext(w)), ftext(w));
await signT(w, 'SAVE');
check('who may rent: signs the policy', JSON.stringify(last(w, 'terminal_provider_action')) === '{"providerId":"10-31","action":"access","args":{"policy":"guild"}}', JSON.stringify(last(w, 'terminal_provider_action')));
await press(w, 'DONE', float(w));
await press(w, 'END OFFER');
check('end offer: every rental it closes by name, open agreements in the backend words, and that a new price needs a new offer', /OPEN AGREEMENTS1/.test(ftext(w)) && /1-77 · 11-412\.0KW/.test(ftext(w)) && /A NEW PRICEONLY BY A NEW OFFER/.test(ftext(w)) && /close at the provider penalty/.test(ftext(w)), ftext(w));
check('F11 end offer: each renter gets their unused back plus the penalty in grams, and what is left to you, not the whole pool', /1-77 · 11-412\.0KW· UNUSED BACK540g· PENALTY60g/.test(ftext(w)) && /PENALTY TO RENTERS60g/.test(ftext(w)) && /RENTERS GET BACK540g/.test(ftext(w)) && /LEFT TO YOU ~1,300g/.test(ftext(w)) && !/RETURNS/.test(ftext(w)), ftext(w));
await press(w, 'CANCEL', float(w));
w.__FIX__.terminal_provider_preview = a => ({ ok: false, problems: ['the smallest contract cannot be 0'], provider_id: a.providerId, action: a.action });
await press(w, 'COLLECT');
check('an offer: a refused preview is said, nothing is signed', /THE SMALLEST CONTRACT CANNOT BE 0/.test(ftext(w)) || /THE SMALLEST CONTRACT CANNOT BE 0/.test(text(w)), text(w).slice(-300));
w = await open('#energy/market/@10-7'); t = text(w);
check('another\'s offer: its terms and penalties from the chain record, what its station can give, and RENT', /OFFER 10-7OFFERONFAR DOCK4-40· BYTIDEWRIGHT/.test(t) && /RENTER ENDS10%TIDEWRIGHT ENDS20%/.test(t) && /ACTIONSRENT/.test(t) && !btn(w, 'COLLECT'), t);
await press(w, 'RENT'); await settle(w, 200);
check('rent: power, term, total and where it lands, in place', /RENT FROM TIDEWRIGHT · OFFER 10-7/.test(ftext(w)) && /TOTAL10g/.test(ftext(w)) && /SIGNSYOU · TWICE \(RENT, LAND IT\)/.test(ftext(w)), ftext(w));
await signT(w, 'RENT');
check('rent: signs provider, milliwatts, blocks', last(w, 'mcp_energy_rent').providerId === '10-7' && last(w, 'mcp_energy_rent').capacity === 100000 && last(w, 'mcp_energy_rent').duration === 100, JSON.stringify(last(w, 'mcp_energy_rent')));

w = await open('#energy/offers/new');
check('the older new-offer address is the ONE form on Market ▸ SELL', w.location.hash === '#energy/market/sell' && /NEW OFFER/.test(text(w)), w.location.hash);

/* ── A rental: its ONE page ── */
/* (The offer lets a rental run to 20,000 blocks: 11-40's 5,400 so far leaves 14,600 more.) */
const LONG = { terminal_market: { ...w.__FIX__.terminal_market, providers: w.__FIX__.terminal_market.providers.map(p => (p.id === '10-7' ? { ...p, provider: { ...p.provider, duration_max: 20000 } } : p)) } };
w = await open('#energy/market/extend/11-40', LONG);
t = text(w);
check('a rental: the old extend route is its page, its EXTEND ticket open', w.location.hash === '#energy/offers/@11-40' && /RENTAL 11-40RENTALFROM1-88· OFFER10-7· TOYOUENDING/.test(t) && /EXTEND RENTAL 11-40/.test(ftext(w)), w.location.hash + t);
check('a rental: power, what was paid and is left in it, where it lands and what its end takes', /LEFT35 MIN400 BLOCKS/.test(t) && /POWER2\.0KWPER BLOCK6gPAID32,400gFOR5,400 BLOCKSLEFT IN IT2,400g/.test(t) && /STATIONNORTH RINGON IT4ITS ALLOCATION6-55SHARED×0\.9 ÷ 4AT ITS END · YOU−200WTHE OTHER 3−600W/.test(t), t);
await typeF(w, 'Blocks to add', 1000);
check('extend: the cost, power × blocks × rate, and how far the offer lets it go', calls(w, 'terminal_agreement_terms').length === 1 && /COSTS6,000g/.test(ftext(w)) && /YOU HAVE2,418g/.test(ftext(w)) && /ENDS35 MIN→2 H/.test(ftext(w)) && /UP TO14,600 MORE BLOCKS/.test(ftext(w)), ftext(w));
await signT(w, 'EXTEND');
check('extend: signs the reviewed terms and the new end block', (last(w, 'terminal_extend_agreement') || {}).endBlock === '4051400' && last(w, 'terminal_extend_agreement').reviewed.agreement === '11-40', ftext(w));
w = await open('#energy/offers/@11-40', { ...LONG, terminal_extend_agreement: { state: 'refused', reason: 'Agreement or price changed. Review the current terms.' } });
await press(w, 'EXTEND'); await signT(w, 'EXTEND');
check('extend: a refusal is shown in the backend words', /AGREEMENT OR PRICE CHANGED/.test(ftext(w)));
w = await open('#energy/offers/@11-41');
check('a sold rental: nothing for you to change on it', /RENTAL 11-41/.test(text(w)) && !btn(w, 'EXTEND') && !btn(w, 'SET POWER') && !btn(w, 'CLOSE'), text(w));
w = await open('#energy/offers/@11-40');
await press(w, 'SET POWER'); await typeF(w, 'Power in watts', 4000);
{
  // R4 #31: MORE and LESS are one pair of SUI radios, following the figure typed.
  const pr = [...float(w).querySelectorAll('input[name=en-moreless]')].map(i => i.closest('.sui-radio-container').textContent + (i.checked ? '*' : '') + (i.disabled ? '!' : ''));
  check('rental power R4 #31: MORE and LESS are one pair of radios, MORE ticked for more power', pr.length === 2 && /^MORE · .+\*$/.test(pr[0]) && /^LESS · /.test(pr[1]) && !float(w).querySelector('.en-moreless .sx-chip'), pr.join('|'));
}
check('rental power: the time left rescales by the chain rule, costing nothing', /POWER2\.0KW→4\.0KW/.test(ftext(w)) && /LASTS400→200 BLOCKS/.test(ftext(w)) && /TIDEWRIGHT'S SHORTEST100 BLOCKS · 200 CLEARS IT/.test(ftext(w)) && /PER BLOCK6g→12g/.test(ftext(w)) && /COSTSNOTHING · SAME 2,400g COLLATERAL/.test(ftext(w)) && /MOST IT TAKES NOW4\.0KW · THEN 200 BLOCKS/.test(ftext(w)) && /ITS STATION81\.0KW FREE · NEEDS 2\.0KW/.test(ftext(w)) && /SIGNSYOU · ONCE \(MORE POWER\)/.test(ftext(w)) && calls(w, 'terminal_change_agreement').length === 0, ftext(w));
await signT(w, 'SET POWER');
check('rental power: signs the new capacity in milliwatts on the reviewed terms', last(w, 'terminal_change_agreement').action === 'capacity' && last(w, 'terminal_change_agreement').value === '4000000' && /GROWN/.test(ftext(w)), JSON.stringify(last(w, 'terminal_change_agreement')));
await press(w, 'DONE', float(w));
{
  const short_ = await open('#energy/offers/@11-40', { terminal_market: { ...w.__FIX__.terminal_market, providers: w.__FIX__.terminal_market.providers.map(p => (p.id === '10-7' ? { ...p, provider: { ...p.provider, duration_min: 5300 } } : p)) } });
  await press(short_, 'SET POWER'); await typeF(short_, 'Power in watts', 4000); await signT(short_, 'SET POWER');
  const pr = [...float(short_).querySelectorAll('input[name=en-moreless]')].map(i => i.closest('.sui-radio-container').textContent + (i.disabled ? '!' : ''));
  check('rental power R4 #31: with no more to be had, MORE is the same radio, shut, saying why', pr[0] === 'MORE · EXTEND FIRST!' && /^LESS · [^!]+$/.test(pr[1]), pr.join('|'));
  check('rental power: refused when the term would fall under the offer\'s shortest', /UNDER TIDEWRIGHT'S SHORTEST \(5,300 BLOCKS\)\. EXTEND FIRST/.test(ftext(short_)) && /MORE · EXTEND FIRST/.test(ftext(short_)) && /MOST IT TAKES NOWNO MORE · EXTEND FIRST/.test(ftext(short_)) && calls(short_, 'terminal_change_agreement').length === 0, ftext(short_));
}
{
  /* AE: more power is allowed only while its station has the extra free (AgreementCapacityIncrease exceeds_available). */
  const tight = await open('#energy/offers/@11-40', { terminal_market: { ...w.__FIX__.terminal_market, providers: w.__FIX__.terminal_market.providers.map(p => (p.id === '10-7' ? { ...p, provider: { ...p.provider, station_available_mw: 1000000 } } : p)) } });
  await press(tight, 'SET POWER'); await typeF(tight, 'Power in watts', 4000);
  check('rental power AE: the most it takes now is held to its station\'s free power', /MOST IT TAKES NOW3\.0KW · THEN 266 BLOCKS/.test(ftext(tight)) && /ITS STATION1\.0KW FREE · NEEDS 2\.0KW/.test(ftext(tight)) && /ITS STATION HAS 1\.0KW FREE/.test(ftext(tight)), ftext(tight));
  await signT(tight, 'SET POWER');
  check('rental power AE: refused over its station\'s free power, nothing signed', calls(tight, 'terminal_change_agreement').length === 0, ftext(tight));
  await press(tight, 'CANCEL', float(tight)); await press(tight, 'SET POWER'); await typeF(tight, 'Power in watts', 1000);
  check('rental power AE: less power lasts longer on the same collateral, inside its terms', /LASTS400→800 BLOCKS/.test(ftext(tight)) && /SIGNSYOU · ONCE \(LESS POWER\)/.test(ftext(tight)) && !/ITS STATION/.test(ftext(tight)), ftext(tight));
  await signT(tight, 'SET POWER');
  check('rental power AE: signs the lower capacity', last(tight, 'terminal_change_agreement').value === '1000000' && /SHRUNK/.test(ftext(tight)), ftext(tight));
}
await press(w, 'CLOSE'); await settle(w, 200);
check('close: what comes back is the unused less the renter\'s penalty, what it takes from everyone there', /UNUSED2,400g/.test(ftext(w)) && /RENTER PENALTY10% ·-240g/.test(ftext(w)) && /BACK TO YOU2,160g/.test(ftext(w)) && /NORTH RING LOSES2\.0KW THIS BLOCK/.test(ftext(w)) && /THE OTHER 3−600W/.test(ftext(w)), ftext(w));
await signT(w, 'CLOSE IT');
check('close: signs the close on the reviewed terms', last(w, 'terminal_change_agreement').action === 'close' && last(w, 'terminal_change_agreement').value === undefined && /CLOSED/.test(ftext(w)), JSON.stringify(last(w, 'terminal_change_agreement')));
w = await open('#energy/offers/@11-40'); await press(w, 'MOVE WHERE IT LANDS'); await pickF(w, 'Where it lands', '4-61');
check('move where it lands: any station, nothing asked of the seller', last(w, 'mcp_grid_preview').act === 'connect' && JSON.stringify(last(w, 'mcp_grid_preview').args) === '{"allocation":"6-55","to":"4-61"}' && /THE RENTAL'S RIGHT IS YOURS/.test(ftext(w)), ftext(w));
w = await open('#energy/offers/11-12');
check('an ended rental opens from history', /RENTAL 11-12RENTALENDED/.test(text(w)) && /POWER300W/.test(text(w)), text(w));
w = await open('#energy/offers/11-999');
check('an unknown agreement says so', /AGREEMENT NOT FOUND/.test(text(w)));

/* ── The Vault moved to Assets ─────────────────────────────────────────── */
{
  const both = hash => boot({ hash, rooms: ['energy', 'assets'], fixtures: ['energy', 'assets'] });
  let v = await both('#energy/vault');
  check('vault: the old route opens Assets ▸ Holdings', /^#assets(\/holdings)?$/.test(v.location.hash) && tab(v) === 'HOLDINGS' && /240\.40kg/.test(text(v)), v.location.hash + ' ' + text(v).slice(0, 120));
  v = await both('#energy/vault/to/1-1204');
  check('vault/to/<id>: opens Send with the recipient kept', v.location.hash === '#assets/send/to/1-1204' && tab(v) === 'SEND' && /TOSABLE 1-1204/.test(text(v)), v.location.hash + ' ' + text(v).slice(0, 160));
  v = await both('#energy/transfers');
  check('transfers: the older route lands on Holdings too', v.location.hash === '#assets/holdings' && tab(v) === 'HOLDINGS', v.location.hash);
  v = await open('#energy/vault', PLAIN);
  check('without the Assets area loaded the old route still draws Energy', tab(v) === 'POWER' && /LOAD9\.2KW/.test(text(v)), v.location.hash + ' ' + text(v).slice(0, 80));
  v = await both('#energy/market/10-7');
  v.__FIX__.mcp_energy_rent = () => { throw 'insufficient funds'; };
  await press(v, 'RENT 100W'); await press(v, 'RENT', float(v)); await press(v, 'CANCEL', float(v));
  await press(v, 'SWEEP'); await settle(v, 120);
  check('a refused rent offers the sweep, signed in place over the market (B2)', v.location.hash === '#energy/market/10-7' && /SWEEP ALPHA/.test(ftext(v)) && /READY/.test(ftext(v)), v.location.hash + ' ' + ftext(v));
}

/* ── Round 3: real shapes ───────────────────────────────────────────────── */
{
  const fx = w.__FIX__;
  // W7: sixteen reactors as the chain lists them (text order: 3-1, 3-10 … 3-18, 3-2, 3-3), three of them jailed.
  const many = ['3-1', '3-10', '3-11', '3-12', '3-13', '3-14', '3-15', '3-16', '3-17', '3-18', '3-2', '3-3', '3-4', '3-5', '3-6', '3-7'].map((id, i) => ({ id, validator: 'structsvaloper1' + i, guild_id: id === '3-12' ? '0-1' : '0-' + (i + 2), is_our_guild: id === '3-12', commission: 0.04, moniker: id === '3-2' ? 'Burocracia Galáctica Validator' : 'R' + id.slice(2), jailed: ['3-10', '3-2', '3-5'].includes(id), status: 'BOND_STATUS_BONDED' }));
  const i = await open('#energy/power/infuse', { mcp_infusions: { ...fx.mcp_infusions, reactors: many, candidates: [{ ...fx.mcp_infusions.candidates[0], alpha_ualpha: 242286039988 }] }, mcp_infusion_preview: a => { const p = fx.mcp_infusion_preview({ ...a, amountUalpha: 1000000 }), over = a.amountUalpha > 9082451843; return { ...p, ok: !over, refusal: over ? 'that is more than the reactor takes under its stake cap' : null, amount_ualpha: a.amountUalpha, facts: { ...p.facts, stake_cap_headroom_ualpha: 9082451843, balance_ualpha: 242286039988, balance_after_ualpha: 242286039988 - a.amountUalpha } }; } });
  await settle(i, 400);
  const ws = i.document.getElementById('workspace'), go = [...ws.querySelectorAll('a.sui-screen-btn')].find(a => /^INFUSE /.test(a.textContent)), table = ws.querySelector('table[aria-label="Where to infuse"]');
  check('infuse W7: the acts come before the INTO table, which shows four reactors and says how many more', !!go && !!table && !!(go.compareDocumentPosition(table) & 4) && table.querySelectorAll('input[name=sx-into]').length === 5 && /12 MORE/.test(table.textContent), table && table.textContent);
  await press(i, '12 MORE');
  const labels = [...i.document.querySelectorAll('#workspace input[name=sx-into] ~ label')].map(l => l.textContent).filter(l => /3-\d+$/.test(l));
  const ids = labels.map(l => /(3-\d+)$/.exec(l)[1]);
  check('infuse W7: your guild\'s reactor first, then in the order of their numbers, the jailed ones last', ids.join(' ') === '3-12 3-1 3-3 3-4 3-6 3-7 3-11 3-13 3-14 3-15 3-16 3-17 3-18 3-2 3-5 3-10', ids.join(' '));
  // RULE NOT CONFIRMED that a jailed reactor refuses Alpha (reactor infuse delegates with no jail check): it stays offered, marked with its state.
  const rowsOf = [...i.document.querySelectorAll('#workspace table[aria-label="Where to infuse"] tbody tr')].map(tr => tr.textContent);
  check('infuse W7: a jailed reactor is marked, and takes nothing', rowsOf.filter(r => /JAILED——$/.test(r)).length === 3 && i.document.querySelector('#workspace input[name=sx-into]:checked ~ label').textContent === 'R12 3-12', rowsOf.join('|'));
  // D9: one figure for what the reactor takes: whole Alpha, the figure the form opens on and the button signs.
  const it = text(i);
  check('infuse D9: the room in it, the opening amount and the button are one whole-Alpha figure', /ROOM IN R129,082g0 · FULL/.test(it) && !/9,082\.451843/.test(it) && /INFUSE 9,082g/.test(it) && i.document.querySelector('#workspace input[aria-label="Alpha"]').value === '9082', it.slice(0, 400));

  const names = ['LORRAINE-HAMILTON', 'BEVERLY-MWANGI', 'GRAHAM-EDWARDS', 'NADINE-FAIRBAIRN'];
  const crowd = Array.from({ length: 3035 }, (_, k) => ({ id: '1-' + (1000 + k), name: names[k % 4] + '-' + k, group: 'productive', key: '4-3', substation: '4-3', share_mw: 5000, capacity_mw: 0, draw_mw: k === 3000 ? 9000 : 4000, headroom_mw: k === 3000 ? -4000 : 1000, dark: k === 3000, level: 1, stored_ore_g: 0, ready: null }));

  // §4 margins: 3,049 players, twenty to a page with a way on.
  const mg = await open('#energy/power/margins', { viz_wall: () => ({ ...fx.viz_wall({ scope: 'armada' }), cells: crowd.concat(fx.viz_wall({ scope: 'armada' }).cells), unread_players: [] }) });
  check('margins §4: every player is reachable (no "60 OF 3049" dead end)', /PLAYERS3,039/.test(text(mg)) && /1 TO 20 OF 3,039/.test(text(mg)) && !!btn(mg, 'NEXT') && !/60 OF/.test(text(mg)), text(mg).slice(0, 300));

  // D18: Guild grid. MEMBERS is the guild's members; a station row counts those ON it; the ones on no station are their own row.
  const gg = await open('#energy/stations/guild');
  const gt = text(gg);
  check('guild grid D18: the rows add up to the tiles (a member on no station is a row)', /SUBSTATIONS2WITH MEMBERS ON/.test(gt) && /MEMBERS65 ON A STATION/.test(gt) && /OFFLINE3/.test(gt) && /4-12340/.test(gt) && /4-324,8522/.test(gt) && /NO STATION1—1/.test(gt) && 3 + 2 + 1 === 6 && 0 + 2 + 1 === 3, gt);
  check('guild grid D18: MEMBERS (the guild\'s) and ALL CONN (every connection) are separate columns', [...gg.document.querySelectorAll('#workspace thead th')].map(h => h.textContent).filter(Boolean).join('|') === 'SUBSTATION|MEMBERS|ALL CONN|OFFLINE|SHARE EACH|CAPACITY|NEEDS');

  // §6: a section's table is named by the section's tag.
  const pw = await open('#energy/power', PLAIN);
  const tables = [...pw.document.querySelectorAll('#workspace .sx-sec table.t')];
  check('§6: every table in a section is tied to its tag', tables.length >= 3 && tables.every(tb => { const id = tb.getAttribute('aria-labelledby'); return tb.hasAttribute('aria-label') || (id && pw.document.getElementById(id) && pw.document.getElementById(id).classList.contains('sui-section-tag')); }) && pw.document.getElementById(tables[0].getAttribute('aria-labelledby')).textContent === 'SOURCES', tables.map(tb => tb.getAttribute('aria-labelledby')).join('|'));
  const gr = await open('#energy/stations/@4-3/players'); await settle(gr, 200); await press(gr, 'ALL 4,852');
  check('§6: a table drawn later (a chip repaints it) is tied to its tag too', [...gr.document.querySelectorAll('#workspace .sx-sec table.t')].every(tb => tb.getAttribute('aria-labelledby') || tb.hasAttribute('aria-label')));
  // BY ITSELF is the order's state: a held order says HELD beside RESUME INFUSE.
  const held = await open('#energy/power', { mcp_orders_status: { ...fx.mcp_orders_status, orders: fx.mcp_orders_status.orders.map(o => (o.id === 'infuse' ? { ...o, state: 'holding' } : o)) } });
  check('power: a held Infuse order reads HELD beside RESUME INFUSE (never OFF beside RESUME)', /BY ITSELFHELD/.test(text(held)) && !!btn(held, 'RESUME INFUSE'), text(held).slice(-300));
}

/* ── Routes and rules ──────────────────────────────────────────────────── */
for (const [from, to] of [['#energy/production', '#energy/power'], ['#energy/providers/4-12', '#energy/offers'], ['#energy/market/providers', '#energy/offers'], ['#energy/substations/4-3', '#energy/stations/@4-3'], ['#energy/guild/0-7', '#energy/stations/guild/0-7'], ['#energy/station/4-12/members/incomplete', '#energy/stations/@4-12'],
  ['#energy/grid', '#energy/stations'], ['#energy/grid/4-12/cap', '#energy/stations/@4-12'], ['#energy/grid/allocate', '#energy/allocations/new'], ['#energy/grid/guild/0-7', '#energy/stations/guild/0-7']]) {
  await go(w, from);
  check('route ' + from + ' → ' + to, w.location.hash === to, w.location.hash);
}
/* ── R3: the backend gaps closed — penalties and CHOSEN renters at creation, generator burn through services, history charts,
   a station's picture, a closing station's progress, renting a guild-only offer and renting for the guild. ── */
{
  const radio = (w, name, label) => [...w.document.querySelectorAll('input[type=radio][name="' + name + '"]')].find(x => x.closest('.sui-radio-container').textContent.trim() === label);
  const fin = (w, label, value) => { const i = w.document.querySelector('input[aria-label="' + label + '"]'); i.value = String(value); i.dispatchEvent(new w.Event('input', { bubbles: true })); };
  let g = await open('#energy/market/sell'); await settle(g, 300);
  fin(g, 'Renter penalty, percent of what is unused', 10); fin(g, 'Your penalty, percent of what is used', 20); await settle(g, 400);
  let a = last(g, 'mcp_grid_preview').args;
  check('R3 offer: both penalties go from the form as fractions', a.consumer_penalty === '0.1' && a.provider_penalty === '0.2' && /PENALTIESRENTER 10% OF UNUSED · YOU 20% OF USED/.test(text(g)), JSON.stringify(a) + text(g).slice(-400));
  radio(g, 'en-offer-who', 'CHOSEN').click(); await settle(g, 400);
  a = last(g, 'mcp_grid_preview').args;
  check('R3 offer: CHOSEN is guild-only with every member by default, and says who that reaches', a.access === 'guildMarket' && a.rank === 'all' && Array.isArray(a.players) && /RANK 1 TO/.test(text(g)) && /MAY RENTORBITAL HYDRO · EVERY MEMBER · 4 PLAYERS/.test(text(g)), JSON.stringify(a) + text(g).slice(-400));
  fin(g, 'Lowest rank that may rent', 4); await settle(g, 400);
  check('R3 offer: a rank bar is sent as a number', last(g, 'mcp_grid_preview').args.rank === 4 && /RANK 1 TO 4 · 2 PLAYERS/.test(text(g)), JSON.stringify(last(g, 'mcp_grid_preview').args));
  fin(g, 'Player who may rent', 'sable'); await settle(g, 500);
  await press(g, 'SABLE 1-1204'); await settle(g, 400);
  a = last(g, 'mcp_grid_preview').args;
  check('R3 offer: ALSO LET finds a player by name and adds them by id', JSON.stringify(a.players) === '["1-1204"]' && /SABLE ×/.test(text(g)) && /MAY RENTORBITAL HYDRO · RANK 1 TO 4 · 2 PLAYERS · SABLE/.test(text(g)), JSON.stringify(a) + text(g).slice(-300));
  await press(g, 'NO RANK'); await settle(g, 400);
  check('R3 offer: names alone, no rank bar', !('rank' in last(g, 'mcp_grid_preview').args) && JSON.stringify(last(g, 'mcp_grid_preview').args.players) === '["1-1204"]');
  await press(g, 'SABLE ×'); await settle(g, 400);
  check('R3 offer: chosen with nobody named is refused in the backend words', /CHOOSE WHO MAY RENT: RANKS OF YOUR GUILD, OR PLAYERS BY NAME/.test(text(g)), text(g).slice(-300));
  fin(g, 'Lowest rank that may rent', 4); await settle(g, 400);
  await press(g, 'OPEN OFFER'); await settle(g, 200);
  check('R3 offer: the summary says the terms and who may rent', /IF A RENTER ENDS ITTHEY LOSE 10% OF UNUSED/.test(ftext(g)) && /IF YOU END IT20% OF USED/.test(ftext(g)) && /WHO MAY RENTCHOSEN · RANK 1 TO 4/.test(ftext(g)) && /SIGNSYOU · TWICE|SIGNS.*2/.test(ftext(g)), ftext(g));
  await signT(g, 'OPEN OFFER');
  a = last(g, 'mcp_grid_act');
  check('R3 offer: signs the reviewed offer with its penalties and renters', a && a.act === 'offer' && a.args.access === 'guildMarket' && a.args.rank === 4 && a.args.consumer_penalty === '0.1' && a.reviewed === 'c'.repeat(64), JSON.stringify(a));

  /* Charts from the stat store: span and peak; nothing recorded says so; a failed read in the backend words. */
  g = await open('#energy/stations/@4-12'); await settle(g, 300);
  let q = last(g, 'terminal_chart_series');
  check('R3 station: DRAW · 24 H from the energy source, its peak, starting at its first reading', q && q.series[0].source === 'energy' && q.series[0].metric === 'power' && q.series[0].subject === '4-12' && q.windowS === 86400 && /DRAW · 24 HSINCE 18 H AGOPEAK 3\.9KW/.test(text(g)) && !!g.document.querySelector('#workspace svg.sx-chart'), JSON.stringify(q) + text(g));
  await press(g, 'NAME · PICTURE'); await settle(g, 100);
  check('R3 station: NAME · PICTURE opens with the picture as set, and leaves it alone unchanged', g.document.querySelector('.sx-float input[aria-label="Substation picture"]').value === 'https://example.org/north-ring.png' && /PICTURE NOWSET/.test(ftext(g)) && calls(g, 'mcp_chain_act_preview').length === 0, ftext(g));
  g = await open('#energy/stations/@4-3'); await settle(g, 300);
  check('R3 station: a history that could not be read says so in the backend words', /DRAW · 24 H.*STAT LOAD 4-3: THE GUILD COULD NOT BE READ/.test(text(g)), text(g));
  g = await open('#energy/allocations/@6-3'); await settle(g, 300);
  check('R3 allocation: POWER · 14 D', last(g, 'terminal_chart_series').windowS === 14 * 86400 && /POWER · 14 D14 D AGOPEAK 1\.5KW/.test(text(g)), text(g));
  g = await open('#energy/allocations/@6-9'); await settle(g, 300);
  check('R3 allocation: nothing recorded is NOT RECORDED, never a zero line', /POWER · 14 DNOT RECORDED/.test(text(g)), text(g));
  g = await open('#energy/power/@3-12'); await settle(g, 300);
  check('R3 reactor: ITS POWER · 30 D', last(g, 'terminal_chart_series').windowS === 30 * 86400 && /ITS POWER · 30 D30 D AGOPEAK 1\.2KW/.test(text(g)), text(g));
  g = await open('#energy/offers/@10-31'); await settle(g, 300);
  q = last(g, 'terminal_chart_series');
  check('R3 offer: EARNED A DAY · 14 D as bars in its coin, from the day it was first read', q.series[0].metric === 'earned' && q.points === 14 && /EARNED A DAY · 14 DSINCE 12 D AGONOW 1,840gPEAK 1,840g/.test(text(g)) && !!g.document.querySelector('#workspace .sx-bars'), text(g));

  /* A closing station: what is left, in the chain's order, and the head says it. */
  const closing = { to: '4-3', to_name: null, now: 'players', steps: [{ step: 'players', left: 300, state: 'now' }, { step: 'gives', left: 1, state: 'waiting' }, { step: 'fed', left: 2, state: 'waiting' }], left: 303, per_block: 256, blocks_at_least: 2 };
  const prevW = g;
  g = await open('#energy/stations/@4-12', { mcp_grid_station: a => { const r = prevW.__FIX__.mcp_grid_station(a); return { ...r, station: { ...r.station, closing: true }, closing }; } });
  await settle(g, 300);
  t = text(g);
  check('R3 closing: MOVING OFF to the station named, each step left and its state, and at least how long', /CLOSING · 303 LEFT/.test(t) && /MOVING OFF · TO ORBITAL HYDRO ENTRY/.test(t) && /PLAYERS MOVE300NOW/.test(t) && /WHAT IT GIVES ENDS1WAITING/.test(t) && /WHAT FEEDS IT ENDS2WAITING/.test(t) && /303 LEFT256 A BLOCK · AT LEAST 2 BLOCKS/.test(t), t);

  /* Generator burn signs through services (no direct invoke left in the room). */
  check('R3 generator: the room calls no Tauri command itself', !/__TAURI__/.test(readFileSync(new URL('../../frontend/console/room-energy.js', import.meta.url), 'utf8')));

  /* Renting a guild-only offer: RENT is open (the backend checks the right); FOR YOU or FOR the guild. */
  const M0 = g.__FIX__.terminal_market, opened = { ...M0, providers: M0.providers.map(p => (p.id === '10-11' ? { ...p, provider: { ...p.provider, open: true, station_available_mw: 400000 } } : p)) };
  g = await open('#energy/market/@10-11', { terminal_market: opened }); await settle(g, 300);
  check('R3 rent: a guild-only offer can be rented from its page', /ACTIONSRENT/.test(text(g)) && !btn(g, 'RENT').hasAttribute('aria-disabled'), text(g));
  await press(g, 'RENT'); await settle(g, 200);
  check('R3 rent: FOR YOU or FOR ORBITAL HYDRO, and it says the offer is for the chosen', /FORYOUORBITAL HYDRO/.test(ftext(g)) && /WHO MAY RENTCHOSEN/.test(ftext(g)), ftext(g));
  radio(g, 'en-rent-for', 'ORBITAL HYDRO').click(); await settle(g, 100);
  await signT(g, 'RENT'); await settle(g, 100);
  a = last(g, 'mcp_energy_rent');
  check('R3 rent: for the guild, its id goes as the owner', a && a.providerId === '10-11' && a.ownerId === '0-1', JSON.stringify(a));
  g = await open('#energy/market/@10-11', { terminal_market: opened, mcp_energy_rent: refuse('10-11 is for players its owner chose, and 1-194 is not one of them') }); await settle(g, 300);
  await press(g, 'RENT'); await settle(g, 200); await signT(g, 'RENT'); await settle(g, 100);
  check('R3 rent: not chosen, the backend refusal stays on the ticket', /10-11 IS FOR PLAYERS ITS OWNER CHOSE/.test(ftext(g)), ftext(g));
}
/* ── B2 (app round 5, review fixes): names for bare ids, the reactor's readings, market quotes, sweep in place,
   ASK in place, who stayed on a station made the entry. ── */
{
  const CARDS = { '1-88': { id: '1-88', kind: 'player', title: 'Tidewright', subtitle: '[TDW] Tidewright' }, '1-77': { id: '1-77', kind: 'player', title: 'PLAYER 1-77' }, '0-1': { id: '0-1', kind: 'guild', title: 'Orbital Hydro' } };
  const NAMED = { matrix_refs: a => ({ refs: (a.ids || []).map(id => CARDS[id]).filter(Boolean) }),
    mcp_player_profile: a => (a.player === '1-77' ? { player_id: '1-77', entity: { Player: { id: '1-77', name: 'Cinder' } } } : { player_id: a.player }) };
  let n = await open('#energy/offers', NAMED); await settle(n, 200);
  let nt = text(n);
  check('B2 names: every agreement names its counterparty (a card, else the player\'s own record), never the bare id', /TIDEWRIGHTIN2\.0KW35 MINENDING/.test(nt) && /CINDEROUT2\.0KW15 HACTIVE/.test(nt) && !/1-88IN|1-77OUT/.test(nt), nt);
  check('B2 names: RENEW names whom the rental is from', !!btn(n, 'RENEW TIDEWRIGHT') && !btn(n, 'RENEW 1-88'));
  const asked = calls(n, 'matrix_refs').flatMap(c => c.args.ids);
  check('B2 names: each id is asked once, eight at most to a call', calls(n, 'matrix_refs').every(c => c.args.ids.length <= 8) && new Set(asked).size === asked.length && asked.includes('1-88') && asked.includes('1-77'), JSON.stringify(asked));
  const link = [...n.document.querySelectorAll('#workspace a')].find(a => a.textContent === 'TIDEWRIGHT');
  check('B2 names: the id stays on the name\'s title', !!link && /Tidewright · 1-88/.test(link.querySelector('[title]')?.title || link.title), link && link.outerHTML);
  await go(n, '#energy/offers/@11-40'); await settle(n, 200);
  check('B2 names: a rental says whom it is from by name', /RENTAL 11-40RENTALFROMTIDEWRIGHT· OFFER10-7· TOYOU/.test(text(n)), text(n).slice(0, 200));
  await go(n, '#energy/offers/@10-31'); await settle(n, 200);
  check('B2 names: an offer\'s renters by name', /CINDER2\.0KW15 H11-41/.test(text(n)) && !/1-772\.0KW/.test(text(n)), text(n));
  n = await open('#energy/market', NAMED); await settle(n, 200);
  check('B2 names: YOU RENT · FROM by name', /YOU RENT/.test(text(n)) && /TIDEWRIGHT2\.0KW35 MINENDING/.test(text(n)), text(n));
  n = await open('#energy/power/@3-12', NAMED); await settle(n, 200);
  check('B2 names: the reactor\'s guild by name, not 0-1', /3-12·ORBITAL HYDRO· YOUR GUILD/.test(text(n)) && !/·0-1/.test(text(n)), text(n).slice(0, 160));
  const bare = await open('#energy/offers', { matrix_refs: refuse('matrix is not signed in') }); await settle(bare, 200);
  check('B2 names: no name to be had, the id stands', /1-88IN2\.0KW/.test(text(bare)) && !!btn(bare, 'RENEW 1-88'), text(bare));
  const hid = await open('#energy/offers', NAMED); hid.Shell.hideNames = () => true; await go(hid, '#energy/power'); await go(hid, '#energy/offers'); await settle(hid, 200);
  check('B2 names: with names hidden another player is their id', /1-88IN2\.0KW/.test(text(hid)) && !/TIDEWRIGHTIN/.test(text(hid)), text(hid));

  /* The reactor: its ratio, all infused (its stake share, else its chain record), and the room under the cap. */
  const REC = { mcp_object_records: a => ({ source: 'x', records: a.ids.map(id => (id === '3-12' ? { id, path: '/structs/reactor/3-12', record: { Reactor: { id: '3-12', guildId: '0-1' }, gridAttributes: { fuel: '1070000000000', capacity: '42900000' } }, height: 1 } : { id, error: 'object not found', absent: true })) }) };
  const NOSTAKE = { mcp_infusions: () => ({ ...w.__FIX__.mcp_infusions, reactors: w.__FIX__.mcp_infusions.reactors.map(x => ({ ...x, stake: null })) }) };
  let r = await open('#energy/power/@3-12', REC); await settle(r, 300);
  let rt = text(r);
  check('B2 reactor: RATIO is the power an Alpha gives you here', /RATIO1\.0KWAN ALPHA/.test(rt), rt);
  check('B2 reactor: the room under its cap is the stake share\'s own reading, no preview asked', /ROOM · NEW ALPHA5,000g/.test(rt) && !calls(r, 'mcp_infusion_preview').length, rt);
  r = await open('#energy/power/@3-12', { ...REC, ...NOSTAKE }); await settle(r, 300); rt = text(r);
  check('B2 reactor: with its stake share unread, ALL INFUSED is its chain record, and there is no room row', /ALL INFUSED1\.07Mg/.test(rt) && !/ROOM ·/.test(rt) && !/OF ALL/.test(rt), rt);
  r = await open('#energy/power/@3-12', NOSTAKE); await settle(r, 300); rt = text(r);
  check('B2 reactor: the guild\'s reactor\'s fuel from the power read', /ALL INFUSED5Mg/.test(rt), rt);
  r = await open('#energy/power/@3-12', { mcp_infusions: () => ({ ...w.__FIX__.mcp_infusions, reactors: w.__FIX__.mcp_infusions.reactors.map(x => (x.id === '3-12' ? { ...x, jailed: true } : x)), infusions: w.__FIX__.mcp_infusions.infusions.filter(h => h.destination_id !== '3-12') }) }); await settle(r, 300); rt = text(r);
  check('B2 reactor: a jailed reactor gives a first infusion nothing, and is not asked what it takes', /RATIO0WAN ALPHA/.test(rt) && !calls(r, 'mcp_infusion_preview').length, rt);

  /* The market: quotes from every seller that can give it all, ASK in place, labels without the float's tail. */
  let m = await open('#energy/market'); await settle(m, 200);
  const ways = [...m.document.querySelectorAll('#workspace .sx-sec')].find(s => /, EVERY WAY/.test(s.textContent));
  check('B2 market: the same power from each seller that can give all of it, cheapest first', !!ways && /RENT \[OH\] 1-170.*RENT TIDEWRIGHT.*RENT CINDER WORKS/.test(ways.textContent) && ways.querySelectorAll('a').length >= 5, ways && ways.textContent);
  const titles = [...m.document.querySelectorAll('#workspace svg title')].map(t => t.textContent).join(' | ');
  check('B2 market: chart labels carry three figures, never the float\'s whole tail', /16\.40kg of Alpha a KW a day/.test(titles) && !/\d\.\d{4,}/.test(titles), titles);
  find(ways, 'a', 'ASK').click(); await settle(m, 120);
  check('B2 market: ASK THE GUILD opens the ask ticket in place, not Messages', m.location.hash === '#energy/market' && /ASK ORBITAL HYDRO FOR POWER/.test(ftext(m)) && calls(m, 'mcp_power_ask_preview').length === 1, m.location.hash + ' ' + ftext(m));
  m = await open('#energy/market/10-7'); await settle(m, 300);
  const q = text(m).split('QUOTE')[1] || '';
  check('B2 market: the quote says what ending early holds back (its chain record), and that renting signs twice', /END EARLY−10% OF UNUSED/.test(q) && /SIGNSTWICE · RENT, LAND IT/.test(q) && calls(m, 'mcp_object_records').some(c => c.args.ids.includes('10-7')), q);
  check('B2 market: your share of what lands, out of all that lands', /YOUR SHARE\+0WAT CAPOF 90W/.test(q), q);

  /* MAKE GUILD ENTRY: who stayed when they landed here (the app's own join record). */
  const STAYED = (extra) => ({ mcp_entry_stayed: a => ({ ok: true, guild_id: a.guildId, from_ms: new Date(2026, 11, 3, 12).getTime(), since_ms: new Date(2026, 11, 3, 12).getTime(), covered: { d7: true, d14: true }, entry_substation_id: '4-3',
    stations: [{ station: '4-12', entry: false, d7: { joined: 9, stayed: 7, left: 1, unread: 0, pct: 78 }, d14: { joined: 12, stayed: 8, left: 2, unread: 0, pct: 67 } }], unplaced: { d7: 0, d14: 0 }, ...extra }) });
  let s = await open('#energy/stations/@4-12', STAYED({})); await press(s, 'MAKE GUILD ENTRY'); await settle(s, 200);
  check('B2 entry: STAYED HERE · 7 D, of those who landed here', /STAYED HERE · 7 D78% · 7 OF 9/.test(ftext(s)) && last(s, 'mcp_entry_stayed').guildId === '0-1', ftext(s));
  s = await open('#energy/stations/@4-12', STAYED({ covered: { d7: false, d14: false } })); await press(s, 'MAKE GUILD ENTRY'); await settle(s, 200);
  check('B2 entry: a week not yet recorded says since when', /STAYED HERE · 7 DNOT YET RECORDED · SINCE 3 DEC/.test(ftext(s)), ftext(s));
  s = await open('#energy/stations/@4-12', { mcp_entry_stayed: refuse('the join record is not open') }); await press(s, 'MAKE GUILD ENTRY'); await settle(s, 200);
  check('B2 entry: an unread record says so, and the ticket still signs', /STAYED HERE · 7 DNOT READ/.test(ftext(s)) && !!btn(s, 'MAKE IT THE ENTRY', float(s)), ftext(s));
}
/* ── X3: PRIMARY OF — each reactor names the guilds whose primary reactor it is (mcp_infusions `primary_of`). ── */
{
  const CARDS = { '0-1': { id: '0-1', kind: 'guild', title: 'Orbital Hydro' }, '0-9': { id: '0-9', kind: 'guild', title: 'Cinder Works' } };
  const PRIM = { matrix_refs: a => ({ refs: (a.ids || []).map(id => CARDS[id]).filter(Boolean) }),
    mcp_infusions: () => { const d = JSON.parse(JSON.stringify(w.__FIX__.mcp_infusions)); d.reactors = d.reactors.map(x => ({ ...x, primary_of: x.id === '3-12' ? ['0-1'] : x.id === '3-40' ? ['0-9'] : [] })); return d; } };
  let x = await open('#energy/power/@3-12', PRIM); await settle(x, 300);
  let xt = text(x);
  const row = x.document.querySelector('#workspace [data-primary]');
  check('X3 reactor: the head says it is the primary of its own guild', /3-12·ORBITAL HYDRO· YOUR GUILD· PRIMARY OF ITS GUILD/.test(xt), xt.slice(0, 200));
  check('X3 reactor: THE REACTOR names each guild it is primary of, by name, opening that guild', !!row && row.dataset.primary === '0-1' && /PRIMARY OFORBITAL HYDRO/.test(row.textContent) && (row.querySelector('a.en-guild [title]') || {}).title === 'Orbital Hydro · 0-1', row && row.textContent);
  x = await open('#energy/power/@3-12'); await settle(x, 300); xt = text(x);
  check('X3 reactor: primary of no guild, no row and nothing in the head', !x.document.querySelector('#workspace [data-primary]') && !/PRIMARY OF/.test(xt), xt.slice(0, 200));
  x = await open('#energy/power/infuse', PRIM); await settle(x, 300);
  const labels = [...x.document.querySelectorAll('#workspace input[name="sx-into"] ~ label')].map(l => l.textContent);
  check('X3 infuse INTO table: each reactor by its name and id, short enough for its column', labels.join(' | ') === 'GENERATOR 5-2300 | AAA 3-12 | CINDER 3-2 | KILN 3-7 | BBB 3-40', labels.join(' | '));
}
/* ── R10E: a rental never lands on the station that sells it. AgreementOpen makes the rental's allocation FROM the
   offer's substation, and SubstationAllocationConnect refuses that same station (source_destination_match), after
   the rent is paid: the landing leaves it out, and with nowhere else RENT is refused before anything is signed. ── */
{
  const M0 = w.__FIX__.terminal_market, onMine = { ...M0, providers: M0.providers.map(p => (p.id === '10-7' ? { ...p, provider: { ...p.provider, substation_id: '4-12' } } : p)) };
  let r = await open('#energy/market', { terminal_market: onMine }); await settle(r, 200);
  let rt = text(r);
  check('R10E market: the seller\'s own station is no landing; the next one is picked', !/4-12 · JOINED/.test(rt) && /LANDS ON4-3 · ENTRY · GUILD4-9 · FED/.test(rt), rt.split('QUOTE')[1]);
  await press(r, 'RENT 100W');
  check('R10E market: the ticket says where it lands, and that it is not the seller\'s', /LANDS ON4-3 · NOT THE SELLER'S/.test(ftext(r)) && calls(r, 'mcp_energy_rent').length === 0, ftext(r));
  await signT(r, 'RENT');
  check('R10E market: a renter on the selling station is redirected, the landing sent with the rent', last(r, 'mcp_energy_rent') && last(r, 'mcp_energy_rent').substationId === '4-3', JSON.stringify(last(r, 'mcp_energy_rent')));
  const M = r.EnergyMath;
  check('R10E EnergyMath: landing(seller) leaves out the seller\'s station', (await M.landing('4-12')).map(x => x.id).join('|') === '4-3|4-9' && (await M.landing('4-40')).map(x => x.id).join('|') === '4-12|4-3|4-9' && M.landsOn([{ id: '4-2' }, { id: '4-5' }], '4-2').length === 1);
  /* On the selling station with nowhere else to land: RENT is shut, the fix is to connect elsewhere. */
  const S0 = w.__FIX__.terminal_substations, A0 = w.__FIX__.mcp_allocations;
  const alone = { terminal_market: onMine, terminal_substations: { ...S0, substations: S0.substations.filter(x => x.id === '4-12') }, mcp_allocations: { ...A0, allocations: [], substations: (A0.substations || []).filter(x => x.id === '4-12') } };
  r = await open('#energy/market', alone); await settle(r, 200);
  rt = text(r);
  check('R10E market: nowhere but the seller\'s station: RENT shut, CONNECT TO ANOTHER STATION offered', /NOWHERE BUT 4-12/.test(rt) && /CANNOT LAND ON 4-12 · THE SELLER'S STATION/.test(rt) && /CONNECT TO ANOTHER STATION/.test(rt) && btn(r, 'RENT 100W').hasAttribute('aria-disabled'), rt.split('QUOTE')[1]);
  r = await open('#energy/market/@10-7', alone); await settle(r, 300);
  await press(r, 'RENT'); await settle(r, 200);
  check('R10E offer page: the rent ticket is refused before paying, in the chain\'s words, with the fix', /SOURCE_DESTINATION_MATCH/.test(ftext(r)) && /CONNECT TO ANOTHER STATION/.test(ftext(r)) && !find(float(r), 'a', 'RENT') && calls(r, 'mcp_energy_rent').length === 0, ftext(r));
  /* With another station: the offer page's choice leaves the seller's out. */
  r = await open('#energy/market/@10-7', { terminal_market: onMine }); await settle(r, 300);
  await press(r, 'RENT'); await settle(r, 200);
  const opts = [...float(r).querySelectorAll('select option')].map(o => o.value).join('|');
  check('R10E offer page: the landing choice is every station but the seller\'s', opts === '4-3|4-9' && /NOT THE SELLER'S/.test(ftext(r)), opts + ' ' + ftext(r));
  await signT(r, 'RENT');
  check('R10E offer page: it signs onto the station chosen', last(r, 'mcp_energy_rent') && last(r, 'mcp_energy_rent').substationId === '4-3', JSON.stringify(last(r, 'mcp_energy_rent')));
}
const src = ['room-energy.js', 'energy-grid.js', 'energy-power.js'].map(f => readFileSync(new URL('../../frontend/console/' + f, import.meta.url), 'utf8')).join('\n');
check('no markup from strings', !/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(src));
check('vocabulary', !/VPLAYER|VIRTUAL PLAYER|\bBOTS?\b|LEDGER|\bCREW\b|\bHIVE\b|\bPOOL\b|\bPAY\b|\bTRANSFER|\bDELIVER/.test(src));
done();
