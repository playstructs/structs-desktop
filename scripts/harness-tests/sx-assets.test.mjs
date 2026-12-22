// Assets: holdings by holder, ore, send (who to, from which held key), sweep, history.
import { boot, text, calls, go, settle, check, done } from './_sx.mjs';
import { readFileSync } from 'node:fs';
const css = readFileSync(new URL('../../frontend/console/kit.css', import.meta.url), 'utf8');

const open = (hash, fix = {}) => boot({ hash, rooms: ['assets'], fixtures: ['assets'], fix });
const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
// A ledger time as the screen writes it, in this machine's own zone: "DEC 12 04:41".
const at = iso => { const d = new Date(iso); return MON[d.getMonth()] + ' ' + d.getDate() + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
const ws = w => w.document.getElementById('workspace');
const float = w => w.document.querySelector('.sx-float');
const ftext = w => (float(w) ? float(w).textContent.replace(/\s+/g, ' ') : '');
const find = (root, sel, t) => [...root.querySelectorAll(sel)].find(n => n.textContent.trim() === t);
const btn = (w, t, root) => find(root || ws(w), 'a', t);
async function press(w, t, root) { const b = btn(w, t, root); if (!b) throw Error('no control ' + t + ' in: ' + text(w).slice(0, 400)); b.click(); await settle(w, 80); }
async function type(w, label, value, ms = 340) {
  const i = w.document.querySelector('#workspace input[aria-label="' + label + '"]');
  if (!i) throw Error('no field ' + label);
  i.value = String(value); i.dispatchEvent(new w.Event('input', { bubbles: true })); await settle(w, ms);
}
const last = (w, cmd) => calls(w, cmd).at(-1)?.args;
const refuse = words => () => { throw words; };
const tabs = w => [...w.document.querySelectorAll('.sui-screen-nav-item')].map(a => a.textContent).join(' ');
const rowOf = (w, t) => [...ws(w).querySelectorAll('tr')].find(r => r.textContent.includes(t));
const hrefs = w => [...ws(w).querySelectorAll('a[href]')].map(a => a.getAttribute('href'));

/* ── Holdings ──────────────────────────────────────────────────────────── */
let w = await open('#assets');
check('the five sub-tabs', tabs(w) === 'HOLDINGS ORE SEND SWEEP HISTORY', tabs(w));
let t = text(w);
// G2 (real-app round 1): a table cell is a reading (two decimals, truncated), the exact figure on its title.
{
  const cell = [...ws(w).querySelectorAll('.sx-sec table.t .sx-alpha')].find(n => n.textContent === '240.40kg');
  check('holdings G2: Alpha in the table is a reading, every digit on its title, never rounded', /ALPHA240\.40kg—SEND/.test(t) && !/240,402\.039988g/.test(t) && !/240K/.test(t) && cell && cell.title === '240,402.039988g of Alpha', t.slice(0, 300));
  const cells = [...ws(w).querySelectorAll('.sx-sec table.t .sx-alpha')].map(n => n.textContent);
  check('holdings G2: no Alpha cell in any table spells six decimals', cells.length > 5 && cells.every(c => !/\.\d{3,}/.test(c) && !/\d,\d{3}/.test(c)), cells.join('|'));
}
check('holdings: Alpha\'s gram unit is its own small element that keeps its case; no α is drawn', [...ws(w).querySelectorAll('.sx-alpha small.sui-unit.sx-g')].length > 3 && [...ws(w).querySelectorAll('.sx-alpha small.sui-unit.sx-g')].every(u => /^(\u00b5g|mg|g|kg|Mg)$/.test(u.textContent)) && !/[\u03b1\u0391]/.test(t));
check('holdings: a guild token shows every digit, its name and its guild', /BLEEP·ORBITAL HYDRO0\.53516 BLEEP/.test(t) && !/BLEEP · 0-1/.test(t), t.slice(0, 400));
check('holdings: a token is valued in Alpha at its bank ratio', /0\.53516 BLEEP10\u00b5g/.test(t), t.slice(0, 400));
check('holdings: what sends says SEND and carries the asset to Send', hrefs(w).includes('#assets/send/asset/ualpha') && hrefs(w).includes('#assets/send/asset/uguild.0-1'));
check('holdings: coins left on this device are collected first', /ALPHA · ON THIS DEVICE612g—COLLECT/.test(t), t.slice(0, 500));
check('holdings: ore says why it stays, and the words open Ore', /ORE0 ORE—REFINE TO MOVE/.test(t) && btn(w, 'REFINE TO MOVE')?.getAttribute('href') === '#assets/ore', t.slice(0, 500));
check('holdings: replicants as a sum, a count and a top list', /REPLICANTS · 5/.test(t) && /ALPHA40\.50kg/.test(t) && /ORE483/.test(t) && /HOLDERS2WITH ALPHA/.test(t) && /BEVERLY-MWANGI 1-27140\.50kg149SEND FROM/.test(t), t.slice(300, 900));
{
  // L13: each label sits over its own figure in its own box. T5: the count of replicants with Alpha is not worded with the stop verb.
  const sec = [...ws(w).querySelectorAll('.sx-sec')].find(x => /^REPLICANTS · /.test(x.firstChild.textContent)), tiles = [...sec.querySelectorAll('.sx-stat')];
  check('holdings L13: the replicant summary is three tiles, a label and its figure each', tiles.length === 3 && tiles.map(x => x.firstChild.textContent).join('|') === 'ALPHA|ORE|HOLDERS' && !sec.querySelector('.sx-kvs') && tiles.every(x => x.children.length >= 2), tiles.map(x => x.textContent).join('|'));
  check('holdings T5: no HOLD ALPHA', !/HOLD ALPHA/.test(t));
  check('holdings L13: the ore total is a figure like its neighbours; the door to Ore is with Sweep', !tiles[1].querySelector('a') && btn(w, 'ORE', sec)?.getAttribute('href') === '#assets/ore');
}
// M3: infused Alpha and Alpha on its way back are held too. The fixture is the live account's shape (mcp_infusions).
// R3 D1 (keeper msg_server_struct_generator_infuse.go: the Alpha is burned): what is in reactors can be taken back, what went into a
// generator is spent. They are two tiles, never one sum, and nothing calls spent Alpha "held".
check('holdings D1: infused Alpha is two figures: in reactors (comes back) and in generators (lost if destroyed)', /INFUSED · 4IN REACTORS3\.32kgCAN BE TAKEN BACKIN GENERATORS81\.81kgLOST IF DESTROYEDCOMING BACK500g1 · FIRST IN 4 D/.test(t) && 2319001349 + 1002000000 === 3321001349, t.slice(t.indexOf('INFUSED · ')));
check('holdings D1: nothing adds spent Alpha to what is held', !/HELD AND INFUSED/.test(t) && !/326\.\d\dkg|325,536/.test(t), t);
{
  // The page leads with what is held, by what it is: liquid (spendable now), recoverable, spent, and what the replicants carry.
  const top = ws(w).querySelector('.as-top'), tiles = [...top.querySelectorAll('.sx-stat')];
  check('holdings D1: the page leads with LIQUID, IN REACTORS, IN GENERATORS and ON REPLICANTS', tiles.map(x => x.textContent).join('|') === 'LIQUID240.40kgIN YOUR VAULT|IN REACTORS3.32kgCAN BE TAKEN BACK|IN GENERATORS81.81kgLOST IF DESTROYED|ON REPLICANTS40.50kg2 WITH ALPHA' && !!(top.compareDocumentPosition(ws(w).querySelector('.sx-sec')) & 4), tiles.map(x => x.textContent).join('|'));
  // G1 (real-app round 1): every tile is a reading like its siblings ("81.81kg", never "81,813g"), its exact figure on its title.
  const figs = tiles.map(x => x.querySelector('.sx-alpha'));
  check('holdings G1: the four tiles are all readings, each exact figure on its title', figs.every(f => f && !/,/.test(f.textContent)) && figs[2].textContent === '81.81kg' && figs[2].title === '81,813g of Alpha' && figs[3].title === '40,501.25g of Alpha', figs.map(f => f && f.textContent + ' ' + f.title).join('|'));
  // G3: the same quantity reads the same in Holdings and in Infused (Infused counted the replicants' reactor Alpha too).
  const infTiles = [...[...ws(w).querySelectorAll('.sx-sec')].find(x => /^INFUSED · /.test(x.firstChild.textContent)).querySelectorAll('.sx-stat')];
  check('holdings G3: IN REACTORS and IN GENERATORS read the same in both places', infTiles[0].textContent === tiles[1].textContent && infTiles[1].textContent === tiles[2].textContent, infTiles[0].textContent + ' vs ' + tiles[1].textContent);
  // §4 → grams: a figure too long for the tile is the reading (two decimals, truncated: never rounded up), every digit on its title.
  check('holdings §4: a tile too long for its face reads truncated (240.40kg), every digit on the title', tiles[0].querySelector('.sx-alpha').title === '240,402.039988g of Alpha' && tiles[0].querySelector('.sx-alpha').textContent === '240.40kg', tiles[0].textContent);
  // §4 "1,273px page": every section is one press from the top, and the page's acts are up there too.
  const jumps = ws(w).querySelector('.as-jumps'), chips = [...jumps.querySelectorAll('.sx-chip')].map(c => c.textContent);
  check('holdings §4: each section is one press from the top of the page', chips.join('|') === 'YOU|REPLICANTS|TREASURIES|INFUSED|ALSO HELD' && btn(w, 'SEND', jumps)?.getAttribute('href') === '#assets/send' && btn(w, 'HISTORY', jumps)?.getAttribute('href') === '#assets/history', chips.join('|'));
  let went = null;
  const secs = [...ws(w).querySelectorAll('.sx-sec')], inf = secs.find(x => /^INFUSED · /.test(x.firstChild.textContent));
  inf.scrollIntoView = () => { went = inf; };
  [...jumps.querySelectorAll('.sx-chip')][3].click();
  check('holdings §4: a section chip brings its section into view and moves focus to its heading', went === inf && w.document.activeElement === inf.firstElementChild);
  // §6: the tables are named by their tags; the SEND links by what they send.
  const tables = [...ws(w).querySelectorAll('.sx-sec table.t')];
  check('holdings §6: every table is tied to its section tag', tables.length === 5 && tables.every(tb => { const tag = w.document.getElementById(tb.getAttribute('aria-labelledby')); return tag && tag.classList.contains('sui-section-tag') && tag.parentElement.contains(tb); }), tables.map(tb => tb.getAttribute('aria-labelledby')).join('|'));
  const sends = [...ws(w).querySelectorAll('a')].filter(a => /^SEND( FROM)?$/.test(a.textContent) && !a.classList.contains('sui-screen-btn')), labels = sends.map(a => a.getAttribute('aria-label'));
  check('holdings §6: no link is named just SEND: each says what it sends, or from whom', sends.length >= 5 && labels.every(l => l && l.length > 5) && new Set(labels).size === labels.length && labels.includes('Send alpha') && labels.includes('Send bleep') && labels.includes('Send from Beverly-Mwangi') && labels.includes('Send carrot from the Redacted Club treasury'), labels.join('|'));
}
check('holdings M3: each infusion of the player\'s own, the biggest first; a generator\'s Alpha never comes back, a reactor\'s can be taken back', /FIELD GENERATOR5-230081\.81kg163\.6MWACTIVENEVERREACTOR HYDRO ONE3-12\.31kg2\.2MWACTIVETAKE BACKREACTOR SLOW LORIS3-31kg961\.9KWACTIVETAKE BACK/.test(t) && [...ws(w).querySelectorAll('.sx-alpha')].some(n => n.textContent === '2.31kg' && n.title === '2,319.001349g of Alpha') && !hrefs(w).some(h => /defuse|infuse/.test(h)) && !!ws(w).querySelector('a[aria-label="Take back from reactor hydro one 3-1"]'), t.slice(t.indexOf('INFUSED · ')));
check('holdings M3: the replicants\' infusions are one row', /REPLICANTS · 125g24\.0KW1 INFUSION—/.test(t), t.slice(t.indexOf('INFUSED · ')));
{
  const un = await open('#assets', { mcp_infusions: refuse('could not read the infusions') });
  check('holdings M3: unread infusions are a failure in the backend words; the rest still draws', /INFUSEDCOULD NOT READ THE INFUSIONS/.test(text(un)) && /240\.40kg/.test(text(un)), text(un));
  const none = await open('#assets', { mcp_infusions: { ...w.__FIX__.mcp_infusions, infusions: [], pending: [] } });
  check('holdings M3: nothing infused, no section', !/INFUSED/.test(text(none)), text(none));
}
check('holdings: the replicant figures carry their age', /READ 31 S AGO/.test(t), t);
check('holdings: each founder treasury, its token, its value and who signs', /TREASURIES · 5/.test(t) && /REDACTED CLUB1 CARROT1gWILBUR-HOWARD 1-579SEND/.test(t), t.slice(600, 1300));
{
  // R3 §4: a guild's name the pixel face cannot draw (Hangul) is set whole in the reading face, in its own letters.
  // G4 (real-app round 1): an accent has a plain letter, so that name is a label in plain capitals ("BUROCRACIA GALACTICA"):
  // no Á drawn from a fallback face, none out of caps.
  const names = [...ws(w).querySelectorAll('.as-name')].map(n => n.textContent);
  const han = [...ws(w).querySelectorAll('.as-name')].find(n => n.textContent === '우주상사');
  const bur = [...ws(w).querySelectorAll('a.as-guild')].find(a => a.textContent === 'BUROCRACIA GALACTICA');
  check('holdings G4: an accented guild name is a label in plain capitals', !!bur && bur.firstChild.classList.contains('sui-text-label') && !bur.querySelector('.sx-wide') && !/[\u00c0-\u024f]/.test(t) && !names.some(n => /Burocracia/.test(n)), names.join('|'));
  check('holdings §4: Hangul guild names are drawn whole in the reading face', names.includes('우주상사') && han.classList.contains('sx-body-text') && !han.classList.contains('sui-text-label') && han.closest('a').title === '우주상사 · 0-12' && han.closest('a').getAttribute('href') === '#guild/0-12' && /\.as-name \{ white-space: nowrap; text-transform: none;/.test(css), names.join('|'));
  check('holdings §4: a name the pixel face draws stays a label', [...ws(w).querySelectorAll('a.as-guild')].find(a => a.textContent === 'REDACTED CLUB').firstChild.classList.contains('sui-text-label'));
}
check('holdings: a treasury also lists the Alpha in its vault', /BAD KIDS2\.50g—DENISE-LINDQVIST 1-14664SEND/.test(t), t.slice(600, 1300));
check('holdings: a treasury whose key is not held says so and offers no send', /SN CORP8,400 SNACK—NO KEY HERESTAYS/.test(t), t.slice(600, 1400));
check('holdings: a treasury send carries the guild and the token', hrefs(w).includes('#assets/send/from/0-10/asset/uguild.0-10'));
check('holdings: the things that are not coins, counted, with their door', /STRUCTS56,880ROSTER/.test(t) && /PLANETS5MAP/.test(t) && /SUBSTATIONS1STATIONS/.test(t) && /ALLOCATIONS2140\.1MWOPEN/.test(t) && !/CHANGES HANDS|NO CONTROL HERE/.test(t), t.slice(-600));
check('holdings: reads the treasuries and the banks', calls(w, 'mcp_alpha_stores').length === 1 && calls(w, 'terminal_guild_banks').length === 1);
await press(w, 'COLLECT');
check('collect: the ticket names the coins', /COLLECTS612g/.test(ftext(w)), ftext(w));
await press(w, 'COLLECT', float(w));
check('collect: signs for this player', last(w, 'mcp_collect_retained').player === '1-194');
w = await open('#assets', { mcp_alpha_stores: refuse('guild list unavailable'), mcp_roster: refuse('roster not read yet') });
t = text(w);
check('holdings: a failed part says so in the backend words; the rest still draws', /GUILD LIST UNAVAILABLE/.test(t) && /ROSTER NOT READ YET/.test(t) && /240\.40kg/.test(t), t);
w = await open('#assets', { mcp_inventory: refuse('could not read the vault') });
check('holdings: no inventory is a failure with a retry', /COULD NOT READ THE VAULT/.test(text(w)) && !!btn(w, 'TRY AGAIN'), text(w));

/* ── Ore ───────────────────────────────────────────────────────────────── */
w = await open('#assets/ore');
t = text(w);
check('ore: on replicants, in the ground, and that it moves only by refining', /ON REPLICANTS4832 HOLD ORE/.test(t) && /IN THE GROUND163 PLANETS/.test(t) && /YOUR ORE0REFINE TO MOVE/.test(t), t);
// D10: the fixture has 2 who hold ore and 3 with ore in the ground (4 either): each count has one meaning and the list is headed by the one it shows.
// R3 §4: the chip says which set and how many; nothing repeats it above the chip.
check('ore §4: the count is said once (on its chip), not again as a heading over it', (t.match(/HOLD ORE · 2/g) || []).length === 1 && /ORENAME OR ID|ORESHOW/.test(t.replace('YOUR ORE', '').replace(/ON REPLICANTS.*?PLANETS/, '')), t);
check('ore D10: the list is headed by the count the tile gives', /HOLD ORE · 2/.test(t) && !!btn(w, 'HOLD ORE · 2') && !!btn(w, 'IN THE GROUND · 3') && !!btn(w, 'EITHER · 3') && ws(w).querySelectorAll('tbody tr').length === 2, t);
await press(w, 'IN THE GROUND · 3');
check('ore D10: the other count is one chip away, and heads its own list', /IN THE GROUND · 3NAME OR ID|IN THE GROUND · 3/.test(text(w)) && ws(w).querySelectorAll('tbody tr').length === 3 && /GREG-EASTWOOD 1-1535012/.test(text(w)), text(w));
await press(w, 'MOST IN THE GROUND');
check('ore D10: the order can be changed', [...ws(w).querySelectorAll('tbody tr')].map(r => r.firstChild.textContent).join('|') === 'GREG-EASTWOOD 1-1535|BEVERLY-MWANGI 1-271|MAUREEN-WALKER 1-275', [...ws(w).querySelectorAll('tbody tr')].map(r => r.firstChild.textContent).join('|'));
await type(w, 'Find a replicant', 'maur', 60);
check('ore D10: a replicant can be found by name', ws(w).querySelectorAll('tbody tr').length === 1 && /MAUREEN-WALKER/.test(text(w)) && /ORE1 OF 3SHOW/.test(text(w)), text(w));
await type(w, 'Find a replicant', '1-271', 60);
check('ore D10: or by id', ws(w).querySelectorAll('tbody tr').length === 1 && /BEVERLY-MWANGI 1-271/.test(text(w)), text(w));
{
  // 2,801 rows, 2,475 of them holding ore: the live size.
  const base = w.__FIX__.mcp_roster, many = Array.from({ length: 2801 }, (_, i) => ({ ...base.rows[1], player_id: '1-' + (3000 + i), name: 'Rep-' + String(i).padStart(4, '0'), ore: i < 2475 ? 2475 - i : 0, planet_ore: 5 }));
  const big = await open('#assets/ore', { mcp_roster: { ...base, rows: [base.rows[0], ...many] } });
  const bt = text(big);
  check('ore D10: 2,475 hold ore on the tile and on the list', /2,475 HOLD ORE/.test(bt) && /HOLD ORE · 2,475/.test(bt) && !!btn(big, 'EITHER · 2,801') && !/ORE · 2801/.test(bt), bt.slice(0, 400));
  check('ore D10: the list is paged, 25 a page, and says where it is', ws(big).querySelectorAll('tbody tr').length === 25 && /1 TO 25 OF 2,475/.test(bt) && !!btn(big, 'NEXT') && !btn(big, 'PREVIOUS'), bt.slice(-300));
  await press(big, 'NEXT');
  check('ore D10: NEXT turns the page', /26 TO 50 OF 2,475/.test(text(big)) && /REP-0025/.test(text(big)) && !/REP-0024 /.test(text(big)) && !!btn(big, 'PREVIOUS'), text(big).slice(-300));
  await type(big, 'Find a replicant', 'rep-24', 60);
  check('ore D10: a find starts again at the first page', /ORE75 OF 2,475SHOW/.test(text(big)) && /1 TO 25 OF 75/.test(text(big)), text(big).slice(0, 400));
}
check('ore: who holds it, most first, with the refine time written one way', /MAUREEN-WALKER 1-27533419 MINBEVERLY-MWANGI 1-2711493—/.test(t) && t.indexOf('MAUREEN') < t.indexOf('BEVERLY'), t);
{
  // R3 §4: with nothing refining (Harvest off) REFINES IN is not a column of dashes; "REFINE TO MOVE" is said once, on the tile, not on every row.
  const idle = await open('#assets/ore', { mcp_roster: { ...w.__FIX__.mcp_roster, rows: w.__FIX__.mcp_roster.rows.map(r => ({ ...r, refine_eta_s: null })) } });
  const heads = [...ws(idle).querySelectorAll('thead th')].map(h => h.textContent).filter(Boolean);
  check('ore §4: no REFINES IN column when no row has a time; no MOVES column at all', heads.join('|') === 'REPLICANT|ORE|IN THE GROUND' && (text(idle).match(/REFINE TO MOVE/g) || []).length === 1, heads.join('|'));
  const busy = await open('#assets/ore');
  check('ore §4: with a time to say, REFINES IN is a column', [...ws(busy).querySelectorAll('thead th')].map(h => h.textContent).filter(Boolean).join('|') === 'REPLICANT|ORE|IN THE GROUND|REFINES IN');
}
check('ore: doors to the harvest order and the sweep', btn(w, 'HARVEST ORDER')?.getAttribute('href') === '#armada/orders/harvest' && btn(w, 'SWEEP ALPHA')?.getAttribute('href') === '#assets/sweep');

/* ── Send ──────────────────────────────────────────────────────────────── */
w = await open('#assets/send');
t = text(w);
check('send: nobody chosen, nothing sendable yet', /NOBODY CHOSEN/.test(t) && btn(w, 'SEND')?.getAttribute('aria-disabled') === 'true', t);
check('send: the primary holds Alpha and its guild token', /ALPHA/.test(t) && /BLEEP/.test(t) && /HELD240,402\.039988g/.test(t), t);
await type(w, 'To', 'v');
t = text(w);
check('send: a name resolves as it is typed, each match with its guild', calls(w, 'mcp_send_lookup').length === 1 && /VERNON-FENWICK 1-2395ORBITAL HYDRO/.test(t) && /VESK 1-9001MAD SCIENTISTS/.test(t) && /NOBODY CHOSEN/.test(t), t);
await press(w, 'VESK 1-9001');
t = text(w);
check('send: the match is echoed: name, id, guild, stance and kind; never an address', /TOVESK 1-9001/.test(t) && /GUILDMAD SCIENTISTS/.test(t) && /STANCEALLY/.test(t) && /KINDPLAYER/.test(t) && !/structs1/i.test(t), t);
await type(w, 'To', 'sable');
t = text(w);
check('send: a single match is taken and echoed', /TOSABLE 1-1204/.test(t) && /GUILDVITALITYDAO/.test(t), t);
await type(w, 'To', 'zzz');
check('send: nobody found is said in the backend words', /NOBODY NAMED ZZZ/.test(text(w)), text(w));
await type(w, 'Amount', '12.5');
t = text(w);
check('send: the balance after, exact', /AFTER240,389\.539988g/.test(t), t);
// R3 D10 (structs v0.23.0: msg_server_player_send.go and msg_server_vault_send.go never call Discharge(); a send is not in the ante's
// ChargeMessages): a send spends no charge, so the form says nothing about charge.
check('send D10: a send says nothing about charge', !/CHARGE/.test(t), t);
check('send: the plan is on the button', btn(w, 'SEND 12.5g TO SABLE') && !btn(w, 'SEND 12.5g TO SABLE').hasAttribute('aria-disabled'), [...ws(w).querySelectorAll('a.sui-screen-btn')].map(a => a.textContent).join('|'));
check('send: previewed as it is typed, in base units, from the primary', JSON.stringify(last(w, 'mcp_ticket_preview')) === JSON.stringify({ act: 'send', args: { from: '1-194', denom: 'ualpha', to: [{ player: '1-1204', amount: 12500000 }] } }), JSON.stringify(last(w, 'mcp_ticket_preview')));
check('send: who signs is shown before the ticket', /SIGNSSEND 1 · 1 SIGNATURE/.test(t) && /SIGNS ASYOU · 1-194/.test(t), t);
await press(w, 'SEND 12.5g TO SABLE');
let f = ftext(w);
check('send: the ticket echoes who, guild, stance (a rival loud), from, amount, what is left; no address, no charge', /TOSABLE 1-1204/.test(f) && /GUILDVITALITYDAO/.test(f) && /STANCERIVAL/.test(f) && !/structs1/i.test(f) && float(w).querySelector('a.sui-mod-destructive')?.textContent === 'SEND 12.5g TO SABLE' && /FROMYOU 1-194/.test(f) && !/ONLY IF THEY SEND IT/.test(f) && /AMOUNT12\.5g/.test(f) && /LEAVES240,389\.539988g/.test(f) && !/CHARGE/.test(f), f);
// R4 #43: a send cannot be undone, so the ticket stays; its commit carries the form's plan, never a bare SEND.
check('send R4 #43: the ticket keeps the plan on its commit', !find(float(w), 'a', 'SEND') && !!btn(w, 'SEND 12.5g TO SABLE', float(w)), f);
await press(w, 'SEND 12.5g TO SABLE', float(w));
check('send: signs the previewed plan', last(w, 'mcp_ticket_sign').act === 'send' && last(w, 'mcp_ticket_sign').args.to[0].amount === 12500000 && last(w, 'mcp_ticket_sign').args.expect_signer === '1-194' && /SENT TO SABLE/.test(ftext(w)), ftext(w));

w = await open('#assets/send/to/1-1204');
check('send: the route names the recipient, and it is found and echoed', /TOSABLE 1-1204/.test(text(w)) && last(w, 'mcp_send_lookup').query === '1-1204', text(w));
w = await open('#assets/send/to/' + encodeURIComponent('structs1attackeraddress'));
check('send: a route can name a recipient by id only, never a name or an address', /NOBODY CHOSEN/.test(text(w)) && calls(w, 'mcp_send_lookup').length === 0, text(w));
w = await open('#assets/send/to/1-271');
check('send: a replicant named by the route is taken from the roster', /TOBEVERLY-MWANGI 1-271/.test(text(w)) && calls(w, 'mcp_send_lookup').length === 0, text(w));
await press(w, 'MAX');
check('send: MAX takes the whole balance to the last digit', ws(w).querySelector('input[aria-label="Amount"]').value === '240402.039988' && /AFTER0g/.test(text(w)), text(w));
await type(w, 'Amount', '999999');
check('send: more than is held is refused before any preview', /MORE THAN IS HELD/.test(text(w)) && /AFTER-759,596\.960012g/.test(text(w)) && btn(w, 'SEND 999,999g TO BEVERLY-MWANGI')?.getAttribute('aria-disabled') === 'true' && calls(w, 'mcp_ticket_preview').length === 0, text(w));
await press(w, 'BLEEP');
await type(w, 'Amount', '0.5');
check('send: a guild token sends in its own units', /AFTER0\.03516 BLEEP/.test(text(w)) && last(w, 'mcp_ticket_preview').args.denom === 'uguild.0-1' && last(w, 'mcp_ticket_preview').args.to[0].amount === 500000, text(w));
await type(w, 'Amount', '0.5000001');
check('send: more decimals than the coin has is not an amount', btn(w, 'SEND')?.getAttribute('aria-disabled') === 'true' && !/AFTER/.test(text(w)), text(w));

/* tabs: my replicants, my guild, recent */
w = await open('#assets/send');
await press(w, 'MY REPLICANTS');
check('send: my replicants are a list to pick from', /BEVERLY-MWANGI 1-271/.test(text(w)) && /GREG-EASTWOOD 1-1535/.test(text(w)), text(w));
await type(w, 'Find a replicant', 'greg', 60);
check('send: the list narrows as it is typed', /GREG-EASTWOOD 1-1535/.test(text(w)) && !/MAUREEN/.test(text(w)), text(w));
await press(w, 'GREG-EASTWOOD 1-1535');
check('send: a picked replicant is the recipient', /TOGREG-EASTWOOD 1-1535/.test(text(w)), text(w));
await press(w, 'MY GUILD');
check('send: my guild members, without me', last(w, 'terminal_guild_members').guildId === '0-1' && /VERNON-FENWICK 1-2395/.test(text(w)) && /GARY-CARTER 1-1135/.test(text(w)) && !/MARKLIFER 1-194ORBITAL/.test(text(w)), text(w));
await press(w, 'RECENT');
check('send: recent recipients come from the record of sends', /TIDEWRIGHT 1-882 H AGO/.test(text(w)), text(w));
await press(w, 'TIDEWRIGHT 1-88');
check('send: a recent recipient is taken', /TOTIDEWRIGHT 1-88/.test(text(w)), text(w));

/* from a replicant, from a treasury */
{
  // R3 §4: FROM ▸ REPLICANT lists everyone who holds Alpha (31 on the live account, not six), richest first, in a box that
  // scrolls inside the form, and the field above it finds any replicant.
  const fx = w.__FIX__, base = fx.mcp_roster.rows.find(r => r.player_id === '1-271');
  const crowd = Array.from({ length: 3048 }, (_, i) => ({ ...base, index: 100 + i, player_id: '1-' + (5000 + i), name: (i % 2 ? 'LORRAINE-HAMILTON-' : 'NADINE-FAIRBAIRN-') + i, alpha_ualpha: i < 31 ? (31 - i) * 1000000 : 0, planet_id: '2-' + (200000 + i) }));
  const s = await open('#assets/send', { mcp_roster: { ...fx.mcp_roster, rows: [fx.mcp_roster.rows[0], ...crowd] } });
  await press(s, 'REPLICANT · 3,048');
  const list = ws(s).querySelector('.as-list'), rows = [...list.querySelectorAll('.ln')];
  check('send §4: everyone who holds Alpha is offered, richest first, not the first six', rows.length === 31 && rows[0].textContent === 'NADINE-FAIRBAIRN-0 1-500031g' && rows[30].textContent === 'NADINE-FAIRBAIRN-30 1-50301g' && /31 WITH ALPHA · OF 3,048/.test(text(s)) && /\.col\.as-list \{ max-height: 132px; overflow: hidden auto/.test(css), rows.length + ' ' + (rows[0] && rows[0].textContent));
  check('send §4: the find field is there and says what it does', ws(s).querySelector('input[aria-label="Find a replicant"]').placeholder === 'FIND · NAME OR ID');
  await type(s, 'Find a replicant', 'hamilton-2999', 60);
  check('send §4: a replicant with no Alpha is found by name', /1 OF 3,048/.test(text(s)) && /LORRAINE-HAMILTON-2999 1-79990g/.test(text(s)), text(s).slice(-400));
  // No cancel/clear: CLEAR empties the form and stays on Send.
  const c = await open('#assets/send/to/1-1204');
  await type(c, 'Amount', '12.5');
  check('send §4: the form can be cleared', btn(c, 'CLEAR')?.getAttribute('aria-label') === 'Clear the send form' && /TOSABLE 1-1204/.test(text(c)));
  await press(c, 'CLEAR'); await settle(c, 200);
  check('send §4: CLEAR empties who, what and how much, and stays on Send', c.location.hash === '#assets/send' && /TONOBODY CHOSEN/.test(text(c)) && ws(c).querySelector('input[aria-label="Amount"]').value === '', c.location.hash + ' ' + text(c).slice(0, 200));
  // A treasury of a guild whose name is Hangul: the name whole, in its own letters, beside the word TREASURY.
  const h = await open('#assets/send/from/0-12/asset/uguild.0-12');
  check('send §4: a Hangul guild\'s treasury is named whole', [...ws(h).querySelectorAll('.as-name')].some(n => n.textContent === '우주상사') && /FROM우주상사TREASURY/.test(text(h)) && /HELD2 WON/.test(text(h)), text(h));
}
w = await open('#assets/send/from/1-271/to/1-1204');
t = text(w);
check('send: from a replicant: its own balance is read', /FROMBEVERLY-MWANGI 1-271/.test(t) && last(w, 'mcp_inventory').player === '1-271' && /HELD40,500g/.test(t), t);
await type(w, 'Amount', '500');
check('send: from a replicant: the backend is asked to sign as it', last(w, 'mcp_ticket_preview').args.from === '1-271' && /SIGNS ASBEVERLY-MWANGI · 1-271 · YOUR REPLICANT/.test(text(w)) && /AFTER40,000g/.test(text(w)), text(w));
w = await open('#assets/send/from/0-10/asset/uguild.0-10/to/1-1204');
t = text(w);
check('send: from a treasury: the guild token it holds', /FROMREDACTED CLUBTREASURY/.test(t) && /HELD1 CARROT/.test(t), t);
await type(w, 'Amount', '0.25');
check('send: from a treasury: previewed as a treasury send, signed by the founder', last(w, 'mcp_ticket_preview').act === 'guild_send' && last(w, 'mcp_ticket_preview').args.guild === '0-10' && last(w, 'mcp_ticket_preview').args.to[0].amount === 250000 && /SIGNS ASWILBUR-HOWARD · 1-579 · YOUR FOUNDER ACCOUNT · TREASURY/.test(text(w)), text(w));
check('send: a treasury send spends no charge', !/CHARGE/.test(text(w)));
await press(w, 'SEND 0.25 CARROT TO SABLE');
await press(w, 'SEND 0.25 CARROT TO SABLE', float(w));
check('send: the treasury send signs with the founder expected', last(w, 'mcp_ticket_sign').act === 'guild_send' && last(w, 'mcp_ticket_sign').args.expect_signer === '1-579');
w = await open('#assets/send');
await press(w, 'TREASURY · 4');
check('send: only treasuries whose key is held are offered', /REDACTED CLUBTREASURY/.test(text(w)) && /BAD KIDSTREASURY/.test(text(w)) && !/SN CORP/.test(text(w)), text(w));
await press(w, 'REPLICANT · 5');
check('send: replicants to send from, richest first (balances are readings)', /BEVERLY-MWANGI 1-27140\.50kg/.test(text(w)), text(w));
w = await open('#assets/send/to/1-1204', { mcp_ticket_preview: a => ({ act: a.act, plan: { label: 'Send' }, effect: [], signs_words: '', refusal: { words: 'Send to Sable not sent · the key lacks token-transfer', code: 'send_refused' } }) });
await type(w, 'Amount', '1');
{
  // Fix-first 9: structsd v0.23.0 GuildBankDenomSendRestriction: a guild token lands only on a player address, a vault,
  // the module or a provider pool. The preview refuses an outside address in the backend's words, before any ticket.
  const o = await open('#assets/send');
  await type(o, 'To', 'structs1outsideoutsideoutsideoutsideoutside00');
  check('D send outside: the pasted address is checked and never drawn', /TOAN ADDRESS OUTSIDE THE GAME/.test(text(o)) && /CHECKEDNO PLAYER/.test(text(o)) && !/structs1/i.test(text(o)) && !!btn(o, 'COPY'), text(o));
  check('send 9 + D: guild tokens are shut for an address outside the game, and say why', !btn(o, 'BLEEP') && /GUILD TOKENS CAN'T GO THERE/.test(text(o)), text(o));
  await type(o, 'Amount', '0.5');
  check('send 9: Alpha to the same address is still a send, out of the game', btn(o, 'SEND 500mg OUT OF THE GAME') && !btn(o, 'SEND 500mg OUT OF THE GAME').hasAttribute('aria-disabled') && JSON.stringify(last(o, 'mcp_ticket_preview').args.to) === JSON.stringify([{ player: 'structs1outsideoutsideoutsideoutsideoutside00', amount: 500000 }]), text(o));
  await press(o, 'SEND 500mg OUT OF THE GAME');
  check('D send outside: the ticket names it outside the game, never the address', /TOAN ADDRESS OUTSIDE THE GAME/.test(ftext(o)) && !/structs1/i.test(ftext(o)), ftext(o));
  // R4 #44: the one send that cannot come back: said in the warning colour; the guild-token line (moot with Alpha) is not on it.
  const back = [...float(o).querySelectorAll('.sx-ticket-row')].find(r => /^BACK/.test(r.textContent));
  check('send R4 #44: out of the game, the ticket says it comes back only if they send it, in warning, and the commit carries the plan', !!back && back.textContent === 'BACKONLY IF THEY SEND IT' && !!back.querySelector('.sui-text-warning') && !/GUILD TOKENS/.test(ftext(o)) && !!btn(o, 'SEND 500mg OUT OF THE GAME', float(o)), ftext(o));
  const x = await open('#assets/send');
  await press(x, 'OUTSIDE THE GAME');
  await type(x, 'Address outside the game', 'structs1outsideoutsideoutsideoutsideoutside00');
  check('D send outside: OUTSIDE THE GAME takes a pasted address', /TOAN ADDRESS OUTSIDE THE GAME/.test(text(x)), text(x));
}
{
  /* D: several recipients in one signature (send_many), each with its own amount and stance. */
  const m = await open('#assets/send/to/1-1204');
  await type(m, 'Amount', '40');
  await press(m, 'ADD ANOTHER RECIPIENT');
  check('D send many: a recipient added keeps its amount, the form is ready for the next', /TOSABLE 1-1204RIVAL40gTAKE OFFNOBODY CHOSEN/.test(text(m)) && ws(m).querySelector('input[aria-label="Amount"]').value === '', text(m));
  await type(m, 'To', 'v'); await press(m, 'VERNON-FENWICK 1-2395'); await type(m, 'Amount', '25');
  check('D send many: the total and what it leaves, one button for all', /SEND TO 265g/.test(text(m)) && /AFTER240,337\.039988g/.test(text(m)) && !!btn(m, 'SEND 65g TO 2'), text(m));
  check('D send many: previewed as ONE send to both', JSON.stringify(last(m, 'mcp_ticket_preview')) === JSON.stringify({ act: 'send', args: { from: '1-194', denom: 'ualpha', to: [{ player: '1-1204', amount: 40000000 }, { player: '1-2395', amount: 25000000 }] } }), JSON.stringify(last(m, 'mcp_ticket_preview')));
  await press(m, 'SEND 65g TO 2');
  check('D send many: the ticket lists each with its amount, the rival flagged', /SABLE 1-1204 · RIVAL40g/.test(ftext(m)) && /VERNON-FENWICK 1-239525g/.test(ftext(m)) && /TOTAL65g/.test(ftext(m)), ftext(m));
  await press(m, 'SEND 65g TO 2', float(m));
  check('D send many: signs both in the one plan', last(m, 'mcp_ticket_sign').args.to.length === 2);
  const r = await open('#assets/send/to/1-1204');
  await type(r, 'Amount', '1'); await press(r, 'ADD ANOTHER RECIPIENT'); await press(r, 'TAKE OFF');
  check('D send many: a recipient can be taken off the list', !/TAKE OFF/.test(text(r)) && /TONOBODY CHOSEN/.test(text(r)));
  const n = await open('#assets/send/to/1-1204', { mcp_devices: { ok: true, player: '1-194', primary: 'structs1p', addresses: [{ address: 'structs1p', permissions: '1', rights: 'play', primary: true, this_install: true }] } });
  await type(n, 'Amount', '1');
  check('D send: a device without TRANSFER ASSETS is told before the button, and nothing is previewed', /THIS DEVICECAN'T SEND · USE ANOTHER/.test(text(n)) && btn(n, 'SEND 1g TO SABLE')?.getAttribute('aria-disabled') === 'true' && calls(n, 'mcp_ticket_preview').length === 0, text(n));
}
check('send: a refusal is shown in the backend words and nothing can be pressed', /SEND TO SABLE NOT SENT · THE KEY LACKS TOKEN-TRANSFER/.test(text(w)) && btn(w, 'SEND 1g TO SABLE')?.getAttribute('aria-disabled') === 'true', text(w));

/* ── Sweep ─────────────────────────────────────────────────────────────── */
w = await open('#assets/sweep');
t = text(w);
check('sweep: what is ready (a reading on the page), from how many, and what stays back', /ALPHA40\.50kg/.test(t) && /FROM2 OF 3/.test(t) && /KEEPS BACK0gEACH/.test(t) && /BALANCES READ31 S AGO/.test(t), t);
check('sweep: who sends what', /BEVERLY-MWANGI 1-27140\.50kg/.test(t) && /GREG-EASTWOOD 1-15351\.25g/.test(t), t);
// R3: a log line is never lower-case prose on the screen: the label face, whole, its open plural closed by its number.
check('sweep: what the order swept, in the label face with a real plural', /10 MIN AGOSWEPT 25g FROM 25 PLAYERS TO YOU · 499 STILL OVER THRESHOLD/.test(t) && !/PLAYER\(S\)|player\(s\)/.test(t) && [...ws(w).querySelectorAll('.sx-whole')].some(l => l.classList.contains('sui-text-label') && /^SWEPT 25/.test(l.textContent)), t);
await press(w, 'SWEEP NOW');
check('sweep D10: the ticket says what moves, and nothing about charge (a send spends none)', /READY40,501\.25g/.test(ftext(w)) && /FROM2 REPLICANTS/.test(ftext(w)) && /TOYOU 1-194/.test(ftext(w)) && !/CHARGE/.test(ftext(w)), ftext(w));
await press(w, 'SWEEP', float(w));
check('sweep: runs the previewed plan', last(w, 'mcp_mass_action').request.mode === 'execute' && last(w, 'mcp_mass_action').request.plan.length === 2 && /SWEEPING 2/.test(ftext(w)), ftext(w));
w = await open('#assets/sweep');
ws(w).querySelector('input[type=checkbox]').click(); await settle(w, 120);
check('sweep by itself: saved through the order settings', last(w, 'mcp_config_set').payload.loop === 'sweep' && last(w, 'mcp_config_set').payload.config.enabled === false);
{
  // F5: nothing over the line (the live answer between sweeps): the act is shut.
  const dry = { mode: 'dry_run', respect_behaviour: false, total_alpha: -0, to_owner_id: '1-194', roster_age_ms: 31000, entries: [], skipped: [{ player_id: '1-275', name: 'Maureen-Walker', reason: 'nothing over the line' }] };
  const e = await open('#assets/sweep', { mcp_mass_action: dry });
  check('sweep F5: with nothing over the line SWEEP NOW is shut and says why', /NOTHING OVER THE LINE/.test(text(e)) && !btn(e, 'SWEEP NOW') && btn(e, 'NOTHING TO SWEEP')?.getAttribute('aria-disabled') === 'true', text(e));
  btn(e, 'NOTHING TO SWEEP').click(); await settle(e, 60);
  check('sweep F5: pressing it opens no ticket', !float(e) && calls(e, 'mcp_mass_action').every(c => c.args.request.mode === 'dry_run'));
  check('sweep D16: nothing ready is 0, never a negative zero', /ALPHA0g/.test(text(e)) && !/-0g/.test(text(e)), text(e));
}
w = await open('#assets/sweep', { mcp_mass_action: refuse('roster not read yet') });
check('sweep: a failed preview says what failed and nothing can be swept', /ROSTER NOT READ YET/.test(text(w)) && btn(w, 'SWEEP NOW')?.getAttribute('aria-disabled') === 'true', text(w));

/* ── History ───────────────────────────────────────────────────────────── */
w = await open('#assets/history');
t = text(w);
check('history: whose record it is', /RECORD OFMARKLIFER 1-194/.test(t) && last(w, 'mcp_inventory_history').page === 1, t);
// D6: a sweep arrives from the replicant's VAULT (v0.22), not its signing address; the backend now names both.
check('history D6: the fixture is the live shape: a sweep\'s counterparty is a vault no signing address matches', !Object.keys(w.__ASSETS_SIGNING_ONLY__).includes(w.__FIX__.mcp_inventory_history({}).rows[0].counterparty));
check('history: a credit from a held replicant is a sweep, named', /SWEPT\+1gBEVERLY-MWANGI 1-271/.test(t) && /SWEPT\+1\.25gGREG-EASTWOOD 1-1535/.test(t), t);
{
  // What v0.3.3 answered: signing addresses only. Every sweep read as RECEIVED from a raw address, and SWEPT counted 0.
  const old = await open('#assets/history', { mcp_inventory_history: a => ({ ...w.__FIX__.mcp_inventory_history(a), addresses: w.__ASSETS_SIGNING_ONLY__ }) });
  check('history D6: (the cause) with signing addresses alone the same rows are strangers', !/SWEPT\+/.test(text(old)) && /RECEIVED\+1g/.test(text(old)) && !/STRUCTS1/i.test(text(old)), text(old));
  const zero = await open('#assets/history', { terminal_agreements: { player: '1-194', height: 1, bought: [], sold: [], spend_per_block: -0, income_per_block: -0 } });
  check('history D16: nothing paid or earned is 0, never a negative zero', /PAYING0gA BLOCK/.test(text(zero)) && /EARNING0gA BLOCK/.test(text(zero)) && !/-0g/.test(text(zero)), text(zero).slice(-200));
}
check('history D: sent, the amount a reading (G2: exact on its title) and the counterparty by name (its vault names it), never the address', /SENT−12\.50gWREN 1-682SEND AGAIN/.test(t) && /RECEIVED\+0\.53516 BLEEPOUTSIDE THE GAME/.test(t) && !/STRUCTS1/i.test(t), t);
check('history: a token row in its own units', /RECEIVED\+0\.53516 BLEEP/.test(t), t);
check('history: minted and infused are recorded kinds', /MINTED\+1 BLEEP/.test(t) && /INFUSED−2\.31kg/.test(t) && [...ws(w).querySelectorAll('table.t .sx-alpha')].some(n => n.title === '2,319.001349g of Alpha'), t);
check('history: a figure the record only holds rounded says so', /REFINED\+3gABOUT/.test(t), t);
// R3 D8: a chip filters the rows on the page; it carries no count, because the page is not the record ("INFUSED · 0" beside 85,134g infused).
check('history D8: the kind chips carry no count of the loaded page', [...ws(w).querySelectorAll('.sx-chip')].map(a => a.textContent).join('|') === 'ALL|SENT|RECEIVED|SWEPT|RAIDS|MINTED · BURNED|INFUSED|ORE|DONE FOR YOU' && /PAGE 17 ROWS ON THIS PAGE/.test(t), [...ws(w).querySelectorAll('.sx-chip')].map(a => a.textContent).join('|'));
// R3 D8: WHEN is the time it happened, so two rows of one day are told apart; how long ago and the block are on the title.
{
  const cells = [...ws(w).querySelectorAll('tbody tr')].map(r => r.firstChild), first = cells[0].querySelector('.sui-text-label');
  check('history D8: WHEN is a real time, never "1 D AGO" down the column', cells[0].textContent === at('2026-12-12T04:41:19.794Z') && cells[2].textContent === at('2026-12-11T21:10:02.100Z') && cells.every(c => !/ AGO$/.test(c.textContent)) && new Set(cells.map(c => c.textContent)).size >= 6, cells.map(c => c.textContent).join('|'));
  check('history D8: how long ago and the block are on the cell\'s title; BLOCK is no column', /ago · block 4,124,901$/.test(first.title) && [...ws(w).querySelectorAll('thead th')].map(h => h.textContent).filter(Boolean).join('|') === 'WHEN|WHAT|AMOUNT|WITH', first.title);
  const many = await open('#assets/history', { mcp_inventory_history: a => ({ ...w.__FIX__.mcp_inventory_history(a), rows: Array.from({ length: 100 }, (_, i) => ({ ...w.__FIX__.mcp_inventory_history({}).rows[0], id: String(i), time: '2026-12-13 ' + String(Math.floor(i / 10)).padStart(2, '0') + ':' + String((i % 10) * 5).padStart(2, '0') + ':00+00' })) }) });
  check('history D8: every row of the page is shown (no "40 OF 100"), each with its own time', ws(many).querySelectorAll('tbody tr').length === 100 && /100 ROWS ON THIS PAGE/.test(text(many)) && !/40 OF/.test(text(many)) && new Set([...ws(many).querySelectorAll('tbody tr')].map(r => r.firstChild.textContent)).size === 100);
}
await press(w, 'SENT');
check('history: a chip keeps one kind', /SENT−12\.50g/.test(text(w)) && !/INFUSED−/.test(text(w)) && /1 OF 7 ON THIS PAGE/.test(text(w)), text(w));
check('history: rent paid and earned now, and the ended rentals', /PAYING6gA BLOCK/.test(t) && /EARNING4gA BLOCK/.test(t) && /ENDED RENTALS1/.test(t), t);
check('history: older pages are a route', btn(w, 'OLDER')?.getAttribute('href') === '#assets/history/p/2');

{
  /* D: raids both ways, the in/out chart, SEND AGAIN / SEND BACK in place. */
  const base = (await open('#assets/history')).__FIX__.mcp_inventory_history;
  const raid = (id, action, direction, amount, time) => ({ action, address: 'v', amount: String(amount), amount_base: amount, amount_p: String(amount), block_height: '4124000', chain_id: 'x', counterparty: null, denom: 'ore', direction, event_index: 1, id: String(id), msg_index: -1, precise: true, time, tx_index: 1 });
  const r = await open('#assets/history', { mcp_inventory_history: a => { const h = base(a); if ((a.page || 1) === 1) h.rows.splice(3, 0, raid(1, 'forfeited', 'debit', 120, '2026-12-11 18:00:00+00'), raid(2, 'seized', 'credit', 212, '2026-12-11 17:00:00+00')); return h; } });
  await settle(r, 80);
  check('D history: raid rows read ORE TAKEN and ORE SEIZED', /ORE TAKEN−120 ORE/.test(text(r)) && /ORE SEIZED\+212 ORE/.test(text(r)), text(r));
  await press(r, 'RAIDS');
  check('D history: the RAIDS chip keeps the raids', ws(r).querySelectorAll('tbody tr').length === 2 && /2 OF 9 ON THIS PAGE/.test(text(r)), text(r));
  /* R2: the app's own days (mcp_alpha_days) draw the chart where it keeps them; this player's are not kept, so the chart
     falls back to the page's rows. */
  const h = await open('#assets/history', { mcp_alpha_days: () => Promise.reject(new Error('days are kept for your own players; 1-194 is not one')) }); await settle(h, 80);
  const chart = ws(h).querySelector('[data-chart="in-out"]');
  check('R2 history: with no days kept, the chart is the page\'s own', !!chart && chart.dataset.source === 'page');
  check('D history: the in/out chart of Alpha a day, labelled with its span, totals and peak', !!chart && /IN AND OUT · ALPHA A DAYIN5\.25gOUT2\.33kgPEAK2\.31kgOUT · DEC 10/.test(chart.textContent) && /3 DAYS/.test(chart.textContent), chart && chart.textContent);
  const day = [...chart.querySelectorAll('rect')].find(x => x.getAttribute('height') !== '0' && x.getAttribute('fill') === 'var(--text-warning)');
  day.dispatchEvent(new h.MouseEvent('click', { bubbles: true })); await settle(h, 40);
  check('D history: a bar pressed keeps that day', /KEPT/.test(ws(h).querySelector('[data-chart="in-out"]').textContent) && /OF 7 ON THIS PAGE/.test(text(h)), text(h));
  [...ws(h).querySelectorAll('[data-chart="in-out"] rect')].find(x => x.dataset.day === day.dataset.day).dispatchEvent(new h.MouseEvent('click', { bubbles: true })); await settle(h, 80);
  check('D history: pressed again, every day is back', /7 ROWS ON THIS PAGE/.test(text(h)) && !/KEPT/.test(text(h)));
  {
    /* R2: fourteen days of Alpha in and out from the app's own days; a day never heard is drawn empty and said, never 0. */
    /* (The page's rows have fixed dates and the days end today: the days are moved to end three after the newest row, or
       this breaks once the calendar passes it.) */
    const own = (await open('#assets/history')).__FIX__.mcp_alpha_days, top = Math.floor(Date.parse(String(base({ page: 1 }).rows[0].time).replace(' ', 'T').replace(/([+-]\d\d)$/, '$1:00')) / 864e5) * 864e5;
    const hs = await open('#assets/history', { mcp_alpha_days: q => { const r = JSON.parse(JSON.stringify(own(q))), by = top + 3 * 864e5 - Math.floor(r.rows[r.rows.length - 1].start_ms / 864e5) * 864e5; for (const d of r.rows) d.start_ms += by; return r; } }); await settle(hs, 80);
    const c2 = ws(hs).querySelector('[data-chart="in-out"]');
    check('R2 history: the chart reads the app\'s own days for you, fourteen of them', JSON.stringify(calls(hs, 'mcp_alpha_days')[0].args) === JSON.stringify({ player: '1-194', days: 14 }) && !!c2 && c2.dataset.source === 'days' && /14 DAYS · 1 NOT HEARD/.test(c2.textContent), c2 && c2.textContent);
    check('R2 history: totals and peak over the days heard (in 42g, out 13g)', /IN42gOUT13gPEAK5g/.test(c2.textContent), c2.textContent);
    check('R2 history: the day not heard has no bar, only its mark', c2.querySelectorAll('[data-unheard]').length === 1 && c2.querySelectorAll('rect').length === 26 && /1 day not heard/.test(c2.querySelector('svg').getAttribute('aria-label')));
    const rows0 = base({ page: 1 }).rows, ms = t => Date.parse(String(t).replace(' ', 'T').replace(/([+-]\d\d)$/, '$1:00')), d0 = Math.floor(ms(rows0[0].time) / 864e5) * 864e5;
    const n0 = rows0.filter(r => Math.floor(ms(r.time) / 864e5) * 864e5 === d0).length;
    const bar = [...c2.querySelectorAll('rect')].find(x => x.dataset.day === String(d0));
    if (bar) bar.dispatchEvent(new hs.MouseEvent('click', { bubbles: true })); await settle(hs, 40);
    check('R2 history: a bar pressed keeps that UTC day in the rows below', !!bar && /KEPT/.test(ws(hs).querySelector('[data-chart="in-out"]').textContent) && new RegExp(n0 + ' OF ' + rows0.length + ' ON THIS PAGE').test(text(hs)), text(hs).slice(0, 300));
    const ho = await open('#assets/history', { mcp_alpha_days: { ok: true, player: '1-194', days: 14, unit: 'ualpha', rows: Array.from({ length: 14 }, (_, i) => ({ day: 'x', start_ms: Date.now() - (13 - i) * 864e5, in_ualpha: null, out_ualpha: null, partial: false })) } }); await settle(ho, 80);
    check('R2 history: fourteen days never heard fall back to the page, never a chart of zeros', ws(ho).querySelector('[data-chart="in-out"]').dataset.source === 'page');
  }
  await press(h, 'SEND AGAIN');
  check('D history: SEND AGAIN previews the same send to them, from you', JSON.stringify(last(h, 'mcp_ticket_preview')) === JSON.stringify({ act: 'send', args: { from: '1-194', denom: 'ualpha', to: [{ player: '1-682', amount: 12500000 }] } }) && /SEND AGAIN/.test(ftext(h)) && /TOWREN 1-682/.test(ftext(h)) && /AMOUNT12\.5g/.test(ftext(h)), ftext(h));
  await press(h, 'SEND', float(h));
  check('D history: …and signs it in place', last(h, 'mcp_ticket_sign').act === 'send' && h.location.hash === '#assets/history');
  const b = await open('#assets/history', { mcp_send_lookup: a => (String(a.query).startsWith('structs1outside') ? { query: a.query, hits: [{ kind: 'player', id: '1-1204', name: 'Sable', guild_id: '0-7', to: '1-1204' }] } : { query: a.query, hits: [{ kind: 'address', to: a.query, address: a.query }] }) });
  await settle(b, 80);
  await press(b, 'SEND BACK');
  check('D history: SEND BACK returns a received coin to whoever sent it', last(b, 'mcp_ticket_preview').args.to[0].player === '1-1204' && last(b, 'mcp_ticket_preview').args.denom === 'uguild.0-1' && /SEND BACK/.test(ftext(b)), ftext(b));
}
await go(w, '#assets/history/p/2');
check('history: the next page is read', last(w, 'mcp_inventory_history').page === 2 && /GENESIS\+5g/.test(text(w)) && btn(w, 'NEWER')?.getAttribute('href') === '#assets/history' && !btn(w, 'OLDER'), text(w));
await go(w, '#assets/history/1-271');
check('history: a replicant has its own record', last(w, 'mcp_inventory_history').player === '1-271' && /RECORD OFBEVERLY-MWANGI 1-271/.test(text(w)) && !/PAYING/.test(text(w)), text(w));
w = await open('#assets/history', { mcp_inventory_history: refuse('ledger unavailable: guild API down') });
check('history: a failed read in the backend words, with a retry', /LEDGER UNAVAILABLE: GUILD API DOWN/.test(text(w)) && !!btn(w, 'TRY AGAIN'), text(w));
w = await open('#assets/history', { mcp_inventory_history: a => ({ player: { player_id: '1-194', name: 'Marklifer' }, rows: [], page: 1, has_more: false, addresses: {}, denoms: {} }), crew_ledger: { credits: [], owed_base: 0, plan: [], spent_this_epoch: 0, unconfirmed: [] } });
check('history: nothing recorded', /NOTHING RECORDED/.test(text(w)), text(w));

/* ── D2: TAKE BACK and INFUSE in place over Assets; the record's raids by name and work done for you (app round 5) ── */
{
  const fType = async (w, label, value) => { const i = float(w).querySelector('input[aria-label="' + label + '"]'); if (!i) throw Error('no field ' + label); i.value = String(value); i.dispatchEvent(new w.Event('input', { bubbles: true })); await settle(w, 340); };
  const radio = async (w, label) => { const l = [...float(w).querySelectorAll('label')].find(n => n.textContent.startsWith(label)); if (!l) throw Error('no choice ' + label); const i = float(w).querySelector('#' + l.htmlFor); i.checked = true; i.dispatchEvent(new w.Event('change', { bubbles: true })); await settle(w, 120); };
  const verb = async (w, v) => { [...float(w).querySelectorAll('a')].find(a => a.textContent === v).click(); await settle(w, 120); };
  let w = await open('#assets'); await settle(w, 80);
  ws(w).querySelector('a[aria-label="Take back from reactor hydro one 3-1"]').click(); await settle(w, 200);
  const pv = last(w, 'mcp_infusion_preview');
  check('D2 take back: a DEFUSE ticket opens over Assets, never a jump to Energy', !!float(w) && w.location.hash === '#assets' && /DEFUSE FROM REACTOR HYDRO ONE/.test(ftext(w)), w.location.hash + ' ' + ftext(w));
  check('D2 take back: the backend estimates all that can be taken back, from the infusion\'s own key', !!pv && pv.op === 'defuse' && pv.destinationId === '3-1' && pv.address === 'structs11-194' && pv.amountUalpha === 2319000000, JSON.stringify(pv));
  check('D2 take back: the ticket says the power lost, the wait and that it gives nothing meanwhile', /POWER ?166\.9 ?MW ?→ ?164\.6 ?MW/.test(ftext(w)) && /BACK IN ?21 D/.test(ftext(w)) && /MEANWHILE ?GIVES NOTHING/.test(ftext(w)) && /UNTIL THEN ?CAN KEEP IT IN/.test(ftext(w)), ftext(w));
  await fType(w, 'Alpha to take back', 99999);
  check('D2 take back: more than is infused is refused in the backend words', /ONLY 2319\.001349 ALPHA IS INFUSED THERE/.test(ftext(w)), ftext(w));
  await fType(w, 'Alpha to take back', 1000);
  await verb(w, 'DEFUSE'); await verb(w, 'DONE'); await settle(w, 120);
  check('D2 take back: DEFUSE signs exactly the estimate (mcp_infusion_defuse) and the page is read again', JSON.stringify(last(w, 'mcp_infusion_defuse')) === JSON.stringify({ address: 'structs11-194', reactorId: '3-1', amountUalpha: 1000000000 }) && !float(w) && calls(w, 'mcp_infusions').length >= 2 && calls(w, 'mcp_infusion_defuse').length === 1, JSON.stringify(last(w, 'mcp_infusion_defuse')) + ' ' + ftext(w));

  w = await open('#assets'); await settle(w, 80);
  ws(w).querySelector('a[aria-label="Infuse Alpha"]').click(); await settle(w, 200);
  check('D2 infuse: an INFUSE ticket opens over Assets with every place it can go: generators burn it, reactors keep it', !!float(w) && w.location.hash === '#assets' && /INTO · EVERY REACTOR 4%FIELD GENERATOR 5-2300 · BURNS IT/.test(ftext(w)) && /HYDRO ONE 3-1 · PRIMARY OF 0-1 · ROOM 900g/.test(ftext(w)) && /SLOW LORIS 3-3 · ROOM 940,000g/.test(ftext(w)) && /KILN 3-7 · AT ITS CAP · REFUSED/.test(ftext(w)) && /DROSS 3-19 · JAILED · GIVES NOTHING/.test(ftext(w)) && !/[56]%/.test(ftext(w)), ftext(w));
  await fType(w, 'Alpha to infuse', 900);
  const ip = last(w, 'mcp_infusion_preview');
  check('D2 infuse: a reactor is estimated by the backend: Alpha before and after, power, commission, when it comes back', ip && ip.op === 'infuse' && ip.destinationId === '3-1' && ip.amountUalpha === 900000000 && /ALPHA ?2,418\.25g ?→ ?1,518\.25g/.test(ftext(w)) && /COMMISSION · 4%36\.0KWTO THE REACTOR/.test(ftext(w)) && /SPREAD BONUS\+4%→\+3\.2% · 2 REACTORS/.test(ftext(w)) && /ROOM UNDER ITS CAP900g→0 · FULL/.test(ftext(w)), JSON.stringify(ip) + ' ' + ftext(w));
  check('D2 infuse AE: the picker follows the amount: what each place adds, the bonus where it is best, the room', /FIELD GENERATOR 5-2300 · BURNS IT · \+1\.8MW/.test(ftext(w)) && /HYDRO ONE 3-1 · PRIMARY OF 0-1 · \+862\.8KW · ROOM 900g/.test(ftext(w)) && /SLOW LORIS 3-3 · \+955\.8KW · BONUS \+5\.4%/.test(ftext(w)), ftext(w));
  await fType(w, 'Alpha to infuse', 1500);
  check('D2 infuse AE: over the reactor\'s cap it is refused in the backend words, and the picker says so', /REACTOR 3-1 IS AT ITS STAKE CAP: IT CAN TAKE 900g MORE, NOT 1500g/.test(ftext(w)) && /HYDRO ONE 3-1 · PRIMARY OF 0-1 · OVER ITS CAP · ROOM 900g/.test(ftext(w)) && /OVER BY 600g/.test(ftext(w)), ftext(w));
  await fType(w, 'Alpha to infuse', 900);
  await verb(w, 'INFUSE');
  check('D2 infuse: INFUSE signs it (mcp_infusion_infuse) in place', JSON.stringify(last(w, 'mcp_infusion_infuse')) === JSON.stringify({ address: 'structs12wll0unjn6rzmjchnqy8e07txfeaf4w8y3x6ne', reactorId: '3-1', amountUalpha: 900000000 }) && /INFUSE SENT/.test(ftext(w)), ftext(w));

  w = await open('#assets'); await settle(w, 80);
  ws(w).querySelector('a[aria-label="Infuse Alpha"]').click(); await settle(w, 120);
  await radio(w, 'FIELD GENERATOR 5-2300'); await fType(w, 'Alpha to infuse', 900);
  check('D2 infuse: a generator is estimated by its ticket preview, and burns the Alpha for good', JSON.stringify(last(w, 'mcp_ticket_preview')) === JSON.stringify({ act: 'infuse', args: { generator: '5-2300', alpha: 900 } }) && /COMES BACK ?NEVER/.test(ftext(w)) && /BURNED FOR GOOD/.test(ftext(w)), ftext(w));
  await verb(w, 'INFUSE');
  check('D2 infuse: a generator signs through its own act', last(w, 'mcp_ticket_sign')?.act === 'infuse' && last(w, 'mcp_ticket_sign').args.generator === '5-2300' && /BURNED 900g INTO FIELD GENERATOR/.test(ftext(w)), ftext(w));

  /* History: a raid both ways, by name and the planet it happened on; and the proofs others did for you. */
  const base = w.__FIX__.mcp_inventory_history;
  const row = (id, action, direction, amount, counterparty, time) => ({ action, address: 'structs1xyf5r4evxttxftjdse68kx0uqd44lmntyerrss', amount: String(amount), amount_base: amount, amount_p: String(amount), block_height: '4124000', counterparty, denom: 'ore', direction, id: String(id), precise: true, time });
  const raids = a => { const v = base(a); if ((a.page || 1) === 1) v.rows.splice(2, 0, row(1, 'seized', 'credit', 212, 'structs1marrow0000000000000000000000000000', '2026-12-11 22:00:00+00'), row(2, 'forfeited', 'debit', 120, 'structs1kestrel000000000000000000000000000', '2026-12-11 21:30:00+00')); return v; };
  w = await open('#assets/history', { mcp_inventory_history: raids }); await settle(w, 200);
  const seized = rowOf(w, 'ORE SEIZED'), takenRow = rowOf(w, 'ORE TAKEN');
  check('D2 history: ORE SEIZED names whom it was seized from, and their planet', !!seized && /\+212 ORE/.test(seized.textContent) && /MARROW 1-907AT ?NEGA HALVOR/.test(seized.textContent), seized && seized.textContent);
  check('D2 history: ORE TAKEN names who raided you, and your planet they raided', !!takenRow && /−120 ORE/.test(takenRow.textContent) && /KESTREL 1-88RAIDED ?OYMOP MAJOR/.test(takenRow.textContent), takenRow && takenRow.textContent);
  const refined = rowOf(w, 'REFINED');
  check('D2 history: a proof another player did for you is said on the record\'s own row: BY whom, and where', !!refined && /BY ?TERN 1-61 ?OYMOP MAJOR/.test(refined.textContent), refined && refined.textContent);
  check('D2 history: a proof for a replicant\'s struct is not on your record', !/MINED/.test(text(w)), text(w));
  await press(w, 'DONE FOR YOU');
  check('D2 history: DONE FOR YOU keeps the rows others did for you', ws(w).querySelectorAll('tbody tr').length === 1 && /REFINED/.test(text(w)), text(w));
  const loose = { credits: [{ id: 'TX9|5-2358', ts_ms: Date.parse('2026-12-11T12:00:00Z'), room_id: '!tern:structs.test', helper_player: '1-61', object_id: '5-2358', category: 'mine', difficulty: 6, tx_hash: 'TX9', amount_base: 0, denom: 'ualpha', settled_at: null, settle_tx: null, paid_base: 0 }], owed_base: 0, plan: [], spent_this_epoch: 0, unconfirmed: [] };
  w = await open('#assets/history', { crew_ledger: loose }); await settle(w, 200);
  const mined = rowOf(w, 'MINED');
  check('D2 history: a proof done for you that no row of this page records is a row of its own', !!mined && /MINEDA PROOFBY ?TERN 1-61 ?OYMOP MAJOR/.test(mined.textContent) && /8 ROWS ON THIS PAGE/.test(text(w)), mined && mined.textContent);
  await go(w, '#assets/history/p/2'); await settle(w, 100);
  check('D2 history: …and only on the first page', !/MINED/.test(text(w)), text(w));
  w = await open('#assets/history', { crew_ledger: refuse('Cluster ledger unavailable') }); await settle(w, 120);
  check('D2 history: the record still draws when the Cluster\'s record cannot be read', /7 ROWS ON THIS PAGE/.test(text(w)) && !btn(w, 'DONE FOR YOU'), text(w).slice(0, 300));
}

done();
