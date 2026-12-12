// Assets: holdings by holder, ore, send (who to, from which held key), sweep, history.
import { boot, text, calls, go, settle, check, done } from './_sx.mjs';

const open = (hash, fix = {}) => boot({ hash, rooms: ['assets'], fixtures: ['assets'], fix });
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
check('holdings: Alpha is exact, with its mark, never rounded to K', /240,402\.039988α/.test(t) && !/240K/.test(t), t.slice(0, 300));
check('holdings: the Alpha mark is its own element that keeps its case', ws(w).querySelector('.sx-alpha .sx-a')?.textContent === 'α' && !/Α/.test(t));
check('holdings: a guild token shows every digit, its name and its guild', /BLEEP · 0-10\.53516 BLEEP/.test(t), t.slice(0, 400));
check('holdings: a token is valued in Alpha at its bank ratio', /0\.53516 BLEEP0\.00001α/.test(t), t.slice(0, 400));
check('holdings: what sends says SEND and carries the asset to Send', hrefs(w).includes('#assets/send/asset/ualpha') && hrefs(w).includes('#assets/send/asset/uguild.0-1'));
check('holdings: coins left at the key are collected first', /ALPHA · AT YOUR KEY612α—COLLECT/.test(t), t.slice(0, 500));
check('holdings: ore says why it stays, and the words open Ore', /ORE0 ORE—REFINE TO MOVE/.test(t) && btn(w, 'REFINE TO MOVE')?.getAttribute('href') === '#assets/ore', t.slice(0, 500));
check('holdings: replicants as a sum, a count and a top list', /REPLICANTS · 4/.test(t) && /ALPHA40,501\.25α/.test(t) && /ORE483/.test(t) && /HOLD ALPHA2/.test(t) && /BEVERLY-MWANGI 1-27140,500α149SEND FROM/.test(t), t.slice(300, 900));
check('holdings: the replicant figures carry their age', /READ 31 S AGO/.test(t), t);
check('holdings: each founder treasury, its token, its value and who signs', /TREASURIES · 3/.test(t) && /REDACTED CLUB1 CARROT1αWILBUR-HOWARD 1-579SEND/.test(t), t.slice(600, 1300));
check('holdings: a treasury also lists the Alpha in its vault', /BAD KIDS2\.5α—DENISE-LINDQVIST 1-14664SEND/.test(t), t.slice(600, 1300));
check('holdings: a treasury whose key is not held says so and offers no send', /SN CORP8,400 SNACK—NO KEY HERESTAYS/.test(t), t.slice(600, 1400));
check('holdings: a treasury send carries the guild and the token', hrefs(w).includes('#assets/send/from/0-10/asset/uguild.0-10'));
check('holdings: the things that are not coins, counted, with their door', /STRUCTS56,880STAYSROSTER/.test(t) && /PLANETS4STAYSMAP/.test(t) && /SUBSTATIONS1STAYSGRID/.test(t) && /ALLOCATIONS2140\.1MWBY CHAIN · NO CONTROL HEREGRID/.test(t), t.slice(-600));
check('holdings: reads the treasuries and the banks', calls(w, 'mcp_alpha_stores').length === 1 && calls(w, 'terminal_guild_banks').length === 1);
await press(w, 'COLLECT');
check('collect: the ticket names the coins', /COLLECTS612α/.test(ftext(w)), ftext(w));
await press(w, 'COLLECT', float(w));
check('collect: signs for this player', last(w, 'mcp_collect_retained').player === '1-194');
w = await open('#assets', { mcp_alpha_stores: refuse('guild list unavailable'), mcp_roster: refuse('roster not read yet') });
t = text(w);
check('holdings: a failed part says so in the backend words; the rest still draws', /GUILD LIST UNAVAILABLE/.test(t) && /ROSTER NOT READ YET/.test(t) && /240,402\.039988α/.test(t), t);
w = await open('#assets', { mcp_inventory: refuse('could not read the vault') });
check('holdings: no inventory is a failure with a retry', /COULD NOT READ THE VAULT/.test(text(w)) && !!btn(w, 'TRY AGAIN'), text(w));

/* ── Ore ───────────────────────────────────────────────────────────────── */
w = await open('#assets/ore');
t = text(w);
check('ore: on replicants, in the ground, and that it moves only by refining', /ON REPLICANTS4832 HOLD ORE/.test(t) && /IN THE GROUND16/.test(t) && /YOUR ORE0REFINE TO MOVE/.test(t), t);
check('ore: who holds it, most first, with the refine time written one way', /MAUREEN-WALKER 1-27533419 MINREFINE TO MOVE/.test(t) && t.indexOf('MAUREEN') < t.indexOf('BEVERLY'), t);
check('ore: doors to the harvest order and the sweep', btn(w, 'HARVEST ORDER')?.getAttribute('href') === '#armada/orders/harvest' && btn(w, 'SWEEP ALPHA')?.getAttribute('href') === '#assets/sweep');

/* ── Send ──────────────────────────────────────────────────────────────── */
w = await open('#assets/send');
t = text(w);
check('send: nobody chosen, nothing sendable yet', /NOBODY CHOSEN/.test(t) && btn(w, 'SEND')?.getAttribute('aria-disabled') === 'true', t);
check('send: the primary holds Alpha and its guild token', /ALPHA/.test(t) && /BLEEP/.test(t) && /HELD240,402\.039988α/.test(t), t);
await type(w, 'To', 'v');
t = text(w);
check('send: a name resolves as it is typed, each match with its guild', calls(w, 'mcp_send_lookup').length === 1 && /VERNON-FENWICK 1-2395ORBITAL HYDRO/.test(t) && /VESK 1-9001MAD SCIENTISTS/.test(t) && /NOBODY CHOSEN/.test(t), t);
await press(w, 'VESK 1-9001');
t = text(w);
check('send: the match is echoed: name, id, guild, kind and vault', /TOVESK 1-9001/.test(t) && /GUILDMAD SCIENTISTS/.test(t) && /KINDPLAYER/.test(t) && /VAULTstructs1vault9001/.test(t), t);
await type(w, 'To', 'sable');
t = text(w);
check('send: a single match is taken and echoed', /TOSABLE 1-1204/.test(t) && /GUILDVITALITYDAO/.test(t), t);
await type(w, 'To', 'zzz');
check('send: nobody found is said in the backend words', /NOBODY NAMED ZZZ/.test(text(w)), text(w));
await type(w, 'Amount', '12.5');
t = text(w);
check('send: the balance after, exact', /AFTER240,389\.539988α/.test(t), t);
check('send: the sender charge row', /SENDER CHARGERESETS/.test(t), t);
check('send: the plan is on the button', btn(w, 'SEND 12.5α TO SABLE') && !btn(w, 'SEND 12.5α TO SABLE').hasAttribute('aria-disabled'), [...ws(w).querySelectorAll('a.sui-screen-btn')].map(a => a.textContent).join('|'));
check('send: previewed as it is typed, in base units, from the primary', JSON.stringify(last(w, 'mcp_ticket_preview')) === JSON.stringify({ act: 'send', args: { from: '1-194', denom: 'ualpha', to: [{ player: '1-1204', amount: 12500000 }] } }), JSON.stringify(last(w, 'mcp_ticket_preview')));
check('send: who signs is shown before the ticket', /SIGNSSEND 1 · 1 SIGNATURE/.test(t) && /SIGNS ASYOU · 1-194/.test(t), t);
await press(w, 'SEND 12.5α TO SABLE');
let f = ftext(w);
check('send: the ticket echoes who, guild, vault, from, amount, what is left and the charge', /TOSABLE 1-1204/.test(f) && /GUILDVITALITYDAO/.test(f) && /ADDRESSstructs1vault1204/i.test(f) && /FROMYOU 1-194/.test(f) && /AMOUNT12\.5α/.test(f) && /LEAVES240,389\.539988α/.test(f) && /SENDER CHARGERESETS/.test(f), f);
await press(w, 'SEND', float(w));
check('send: signs the previewed plan', last(w, 'mcp_ticket_sign').act === 'send' && last(w, 'mcp_ticket_sign').args.to[0].amount === 12500000 && last(w, 'mcp_ticket_sign').args.expect_signer === '1-194' && /SENT TO SABLE/.test(ftext(w)), ftext(w));

w = await open('#assets/send/to/1-1204');
check('send: the route names the recipient, and it is found and echoed', /TOSABLE 1-1204/.test(text(w)) && last(w, 'mcp_send_lookup').query === '1-1204', text(w));
w = await open('#assets/send/to/' + encodeURIComponent('structs1attackeraddress'));
check('send: a route can name a recipient by id only, never a name or an address', /NOBODY CHOSEN/.test(text(w)) && calls(w, 'mcp_send_lookup').length === 0, text(w));
w = await open('#assets/send/to/1-271');
check('send: a replicant named by the route is taken from the roster', /TOBEVERLY-MWANGI 1-271/.test(text(w)) && calls(w, 'mcp_send_lookup').length === 0, text(w));
await press(w, 'MAX');
check('send: MAX takes the whole balance to the last digit', ws(w).querySelector('input[aria-label="Amount"]').value === '240402.039988' && /AFTER0α/.test(text(w)), text(w));
await type(w, 'Amount', '999999');
check('send: more than is held is refused before any preview', /MORE THAN IS HELD/.test(text(w)) && /AFTER-759,596\.960012α/.test(text(w)) && btn(w, 'SEND 999,999α TO BEVERLY-MWANGI')?.getAttribute('aria-disabled') === 'true' && calls(w, 'mcp_ticket_preview').length === 0, text(w));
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
w = await open('#assets/send/from/1-271/to/1-1204');
t = text(w);
check('send: from a replicant: its own balance is read', /FROMBEVERLY-MWANGI 1-271/.test(t) && last(w, 'mcp_inventory').player === '1-271' && /HELD40,500α/.test(t), t);
await type(w, 'Amount', '500');
check('send: from a replicant: the backend is asked to sign as it', last(w, 'mcp_ticket_preview').args.from === '1-271' && /SIGNS ASBEVERLY-MWANGI · 1-271 · YOUR REPLICANT/.test(text(w)) && /AFTER40,000α/.test(text(w)), text(w));
w = await open('#assets/send/from/0-10/asset/uguild.0-10/to/1-1204');
t = text(w);
check('send: from a treasury: the guild token it holds', /FROMREDACTED CLUB TREASURY/.test(t) && /HELD1 CARROT/.test(t), t);
await type(w, 'Amount', '0.25');
check('send: from a treasury: previewed as a treasury send, signed by the founder', last(w, 'mcp_ticket_preview').act === 'guild_send' && last(w, 'mcp_ticket_preview').args.guild === '0-10' && last(w, 'mcp_ticket_preview').args.to[0].amount === 250000 && /SIGNS ASWILBUR-HOWARD · 1-579 · YOUR FOUNDER ACCOUNT · TREASURY/.test(text(w)), text(w));
check('send: a treasury send resets no charge', !/SENDER CHARGE/.test(text(w)));
await press(w, 'SEND 0.25 CARROT TO SABLE');
await press(w, 'SEND', float(w));
check('send: the treasury send signs with the founder expected', last(w, 'mcp_ticket_sign').act === 'guild_send' && last(w, 'mcp_ticket_sign').args.expect_signer === '1-579');
w = await open('#assets/send');
await press(w, 'TREASURY · 2');
check('send: only treasuries whose key is held are offered', /REDACTED CLUB TREASURY/.test(text(w)) && /BAD KIDS TREASURY/.test(text(w)) && !/SN CORP/.test(text(w)), text(w));
await press(w, 'REPLICANT · 4');
check('send: replicants to send from, richest first', /BEVERLY-MWANGI 1-27140,500α/.test(text(w)), text(w));
w = await open('#assets/send/to/1-1204', { mcp_ticket_preview: a => ({ act: a.act, plan: { label: 'Send' }, effect: [], signs_words: '', refusal: { words: 'Send to Sable not sent · the key lacks token-transfer', code: 'send_refused' } }) });
await type(w, 'Amount', '1');
check('send: a refusal is shown in the backend words and nothing can be pressed', /SEND TO SABLE NOT SENT · THE KEY LACKS TOKEN-TRANSFER/.test(text(w)) && btn(w, 'SEND 1α TO SABLE')?.getAttribute('aria-disabled') === 'true', text(w));

/* ── Sweep ─────────────────────────────────────────────────────────────── */
w = await open('#assets/sweep');
t = text(w);
check('sweep: what is ready, exact, from how many, and what stays back', /ALPHA40,501\.25α/.test(t) && /FROM2 OF 3/.test(t) && /KEEPS BACK0αEACH/.test(t) && /BALANCES READ31 S AGO/.test(t), t);
check('sweep: who sends what', /BEVERLY-MWANGI 1-27140,500α/.test(t) && /GREG-EASTWOOD 1-15351\.25α/.test(t), t);
check('sweep: what the order swept, in its own words', /10 MIN AGOswept 25α from 25 player\(s\) to you · 499 still over threshold/.test(t), t);
await press(w, 'SWEEP NOW');
check('sweep: the ticket says what moves and that charge resets', /READY40,501\.25α/.test(ftext(w)) && /FROM2 REPLICANTS/.test(ftext(w)) && /SENDER CHARGERESETS/.test(ftext(w)), ftext(w));
await press(w, 'SWEEP', float(w));
check('sweep: runs the previewed plan', last(w, 'mcp_mass_action').request.mode === 'execute' && last(w, 'mcp_mass_action').request.plan.length === 2 && /SWEEPING 2/.test(ftext(w)), ftext(w));
w = await open('#assets/sweep');
ws(w).querySelector('input[type=checkbox]').click(); await settle(w, 120);
check('sweep by itself: saved through the order settings', last(w, 'mcp_config_set').payload.loop === 'sweep' && last(w, 'mcp_config_set').payload.config.enabled === false);
w = await open('#assets/sweep', { mcp_mass_action: refuse('roster not read yet') });
check('sweep: a failed preview says what failed and nothing can be swept', /ROSTER NOT READ YET/.test(text(w)) && btn(w, 'SWEEP NOW')?.getAttribute('aria-disabled') === 'true', text(w));

/* ── History ───────────────────────────────────────────────────────────── */
w = await open('#assets/history');
t = text(w);
check('history: whose record it is', /RECORD OFMARKLIFER 1-194/.test(t) && last(w, 'mcp_inventory_history').page === 1, t);
check('history: a credit from a held replicant is a sweep, named', /SWEPT\+1αBEVERLY-MWANGI 1-2714,124,901/.test(t), t);
check('history: sent, with the amount exact and the counterparty address', /SENT−12\.5αSTRUCTS1TQ…CUT64,120,000/.test(t), t);
check('history: a token row in its own units', /RECEIVED\+0\.53516 BLEEP/.test(t), t);
check('history: minted and infused are recorded kinds', /MINTED\+1 BLEEP/.test(t) && /INFUSED−2,319\.001349α/.test(t), t);
check('history: a figure the record only holds rounded says so', /REFINED\+3αABOUT/.test(t), t);
check('history: kinds are counted on the chips', !!btn(w, 'SWEPT · 2') && !!btn(w, 'SENT · 1') && !!btn(w, 'RECEIVED · 1') && !!btn(w, 'MINTED · BURNED · 1'), [...ws(w).querySelectorAll('.sx-chip')].map(a => a.textContent).join('|'));
await press(w, 'SENT · 1');
check('history: a chip keeps one kind', /SENT−12\.5α/.test(text(w)) && !/INFUSED−/.test(text(w)), text(w));
check('history: rent paid and earned now, and the ended rentals', /PAYING6αA BLOCK/.test(t) && /EARNING4αA BLOCK/.test(t) && /ENDED RENTALS1/.test(t), t);
check('history: older pages are a route', btn(w, 'OLDER')?.getAttribute('href') === '#assets/history/p/2');
await go(w, '#assets/history/p/2');
check('history: the next page is read', last(w, 'mcp_inventory_history').page === 2 && /GENESIS\+5α/.test(text(w)) && btn(w, 'NEWER')?.getAttribute('href') === '#assets/history' && !btn(w, 'OLDER'), text(w));
await go(w, '#assets/history/1-271');
check('history: a replicant has its own record', last(w, 'mcp_inventory_history').player === '1-271' && /RECORD OFBEVERLY-MWANGI 1-271/.test(text(w)) && !/PAYING/.test(text(w)), text(w));
w = await open('#assets/history', { mcp_inventory_history: refuse('ledger unavailable: guild API down') });
check('history: a failed read in the backend words, with a retry', /LEDGER UNAVAILABLE: GUILD API DOWN/.test(text(w)) && !!btn(w, 'TRY AGAIN'), text(w));
w = await open('#assets/history', { mcp_inventory_history: a => ({ player: { player_id: '1-194', name: 'Marklifer' }, rows: [], page: 1, has_more: false, addresses: {}, denoms: {} }) });
check('history: nothing recorded', /NOTHING RECORDED/.test(text(w)), text(w));

done();
