// The Guild room, app round 5 (C): the roster that sorts and acts on many, the one token page (trade box, SEIZE), and
// Settings ▸ JOINING (the entry rank's floor, the entry station by load). The room page and another guild's page are
// covered in sx-guild.test.mjs.
import { boot, text, calls, settle, check, done } from './_sx.mjs';

const open = (hash, fix) => boot({ hash, rooms: ['guild'], fixtures: ['guild'], fix });
const by = (w, sel, label) => [...w.document.querySelectorAll(sel)].find(n => n.textContent.trim() === label);
const press = async (w, label, scope = '#workspace') => { const n = by(w, scope + ' a', label); if (!n) throw Error('no control ' + label); n.click(); await settle(w, 80); };
const float = w => { const f = w.document.querySelector('.sx-float'); return f ? f.textContent.replace(/\s+/g, ' ') : ''; };
const last = (w, command) => calls(w, command).slice(-1)[0];
const type = async (w, aria, value, ms = 40) => { const i = w.document.querySelector('#workspace input[aria-label="' + aria + '"]'); i.value = value; i.dispatchEvent(new w.Event('input', { bubbles: true })); i.dispatchEvent(new w.Event('change', { bubbles: true })); await settle(w, ms); };
const pick = async (w, id) => { const b = w.document.querySelector('#workspace input[data-pick="' + id + '"]'); b.checked = true; b.dispatchEvent(new w.Event('change', { bubbles: true })); await settle(w, 40); };
const names = w => [...w.document.querySelectorAll('#workspace .gd-members tbody th')].map(c => c.textContent.replace(/RAID$/, '').trim());

/* ── Members: sort ── */
let a;
let w = await open('#guild/members');
check('members: sorted by rank, best first, by default', names(w)[0] === 'SABLE 1-12' && /RANK ▲/.test(text(w)), names(w).join(' | '));
await press(w, 'QUIET FOR');
check('members: a column head sorts by it', names(w)[0] === 'YOU 1-194' && names(w).slice(-1)[0] === 'PELL 1-5300' && w.document.querySelector('#workspace th[aria-sort="ascending"] a').textContent === 'QUIET FOR ▲', names(w).join(' | '));
await press(w, 'QUIET FOR ▲');
check('members: pressed again, the other way', w.document.querySelector('#workspace th[aria-sort="descending"]') && names(w)[0] === 'PELL 1-5300', names(w).join(' | '));
await press(w, 'QUIET 7 D+ 1');
check('members: QUIET 7 D+ lists the long-quiet', names(w).join() === 'HALCYON 1-455', names(w).join());

/* ── Members: picks and the true reason ── */
w = await open('#guild/members');
const box = id => w.document.querySelector('#workspace input[data-pick="' + id + '"]');
check('members: a member ranked at or above you cannot be picked, and the row says why (rank, not admin)', box('1-61').disabled && box('1-61').title === 'RANK 3 IS NOT BELOW YOURS' && box('1-12').disabled && box('1-12').title === 'OWNER' && box('1-194').disabled && box('1-194').title === 'YOU' && !box('1-322').disabled);
await pick(w, '1-3310'); await pick(w, '1-4127');
check('members: picked members gather a SET RANK and a REMOVE n', /2 PICKED/.test(text(w)) && !!by(w, '#workspace a', 'REMOVE 2') && !!by(w, '#workspace a', 'SET RANK') && w.document.querySelector('#workspace [data-bulk="2"]'));
await press(w, 'REMOVE 2');
check('members: REMOVE n is one ticket naming them, their rank, the rights they keep by name and how many acts it signs', /REMOVE 2 MEMBERS/.test(float(w)) && /REMOVESBRINE · DROSS/.test(float(w)) && /THEIR RANK101/.test(float(w)) && /RIGHTS BY NAMENONE HELD/.test(float(w)) && /PLANETSSTAY THEIRS/.test(float(w)) && /SIGNSYOU · 2 ACTS/.test(float(w)) && !calls(w, 'terminal_guild_admin').length, float(w));
await press(w, 'REMOVE 2', '.sx-float');
const kicks = calls(w, 'terminal_guild_admin').filter(c => c.args.action === 'kick');
check('members: each member is previewed and signed in turn', kicks.length === 2 && kicks.map(c => c.args.args.player).join() === '1-3310,1-4127' && /REMOVED 2/.test(float(w)), float(w));
await press(w, 'DONE', '.sx-float');
const base = (await open('#guild/members')).__FIX__.terminal_guild_admin_preview;
w = await open('#guild/members', { terminal_guild_admin_preview: a => (a.args.player === '1-4127' ? { ok: false, problems: ['1-4127 is not a member of 0-1'], warnings: [], signed_as: { player_id: '1-194' }, guild_id: a.guildId, action: a.action, target: '1-4127', payload: {}, impact: null } : base(a)) });
await pick(w, '1-3310'); await pick(w, '1-4127');
await press(w, 'REMOVE 2'); await press(w, 'REMOVE 2', '.sx-float');
check('members: a refusal is said for its own member while the rest go on', /REMOVED 1 · REFUSED DROSS: 1-4127 IS NOT A MEMBER OF 0-1/.test(float(w)), float(w));
w = await open('#guild/members');
await pick(w, '1-322');
await press(w, 'SET RANK');
check('members: SET RANK n names the rank they go to', /SET 1 RANK/.test(float(w)) && /SETSILEX/.test(float(w)) && /TO RANK101/.test(float(w)), float(w));
await press(w, 'SET RANK', '.sx-float');
check('members: the rank is set for each one', last(w, 'terminal_guild_admin').args.action === 'set_rank' && last(w, 'terminal_guild_admin').args.args.player === '1-322' && last(w, 'terminal_guild_admin').args.args.rank === 101);

/* ── Token: one page ── */
w = await open('#guild/token');
let t = text(w);
check('token: one page: price, trade box, the treasury\'s mint, SEIZE', /PRICE IN ALPHA · SINCE/.test(t) && /TRADE AT THE BANKBUYREDEEMCONVERT/.test(t) && /SEIZE HYDRO/.test(t) && /MINTALPHA FROM THE TREASURY/.test(t) && !!w.document.querySelector('#workspace [data-sec="PRICE"] svg.sx-chart'), t.slice(0, 400));
check('token: the mints and burns are named under the price', /BURN 120 · DEC 9/.test(t) && /MINT 5,000 · DEC 10/.test(t));
check('token: BUY is open in the trade box: pay with Alpha or a token you hold', /PAY WITHALPHATIDE/.test(t) && !!w.document.querySelector('#workspace input[aria-label="Amount to pay"]'));
await press(w, 'REDEEM');
check('token: REDEEM in place: your share of the bank less the fee out', /REDEEM · HYDRO/.test(text(w)) && /FEE OUT · 5%/.test(text(w)));
await press(w, 'CONVERT');
check('token: CONVERT pays with another guild\'s token: its fee out and this one\'s fee in', [...w.document.querySelectorAll('#workspace input[name="gt-pay"]')].findIndex(x => x.checked) === 1 && /ITS FEE OUT · 2%/.test(text(w)) && /FEE IN · 1%/.test(text(w)), text(w).slice(0, 600));
w = await open('#guild/token');
await type(w, 'Seize from', '1-777'); await type(w, 'Amount to seize', '1300');
await press(w, 'SEIZE', '#workspace [data-sec="SEIZE"]');
a = last(w, 'mcp_chain_act_preview').args;
check('token: SEIZE asks the backend for its preview in base units', a.act === 'guild_confiscate' && a.args.guild === '0-1' && a.args.from === '1-777' && a.args.amount === '1300000000' && /SEIZE TOKENS/.test(float(w)) && /CANNOT BE UNDONE/.test(float(w)));
await press(w, 'SEIZE', '.sx-float');
check('token: the seizure signs exactly what was previewed', last(w, 'mcp_chain_act_sign').args.act === 'guild_confiscate' && last(w, 'mcp_chain_act_sign').args.reviewed === 'e'.repeat(64) && /SEIZED · C0FFEE/.test(float(w)), float(w));
w = await open('#guild/token', { mcp_chain_act_preview: a => ({ ok: false, act: a.act, problems: ['1-777 holds 300 of uguild.0-1, less than 1300'], rows: [], warnings: [] }) });
await type(w, 'Seize from', '1-777'); await type(w, 'Amount to seize', '1300');
await press(w, 'SEIZE', '#workspace [data-sec="SEIZE"]');
check('token: a refusal is said in the backend\'s words and nothing opens', /1-777 HOLDS 300 OF UGUILD.0-1, LESS THAN 1300/.test(text(w)) && !float(w));
await type(w, 'Seize from', 'tern'); await press(w, 'SEIZE', '#workspace [data-sec="SEIZE"]');
check('token: a holder is named by id', /ENTER A PLAYER OR GUILD ID/.test(text(w)));

/* ── R2: Token ▸ HOLDERS (mcp_token_holders): every holder by name, its guild, LEFT → another guild, the share, SEIZE ── */
w = await open('#guild/token');
const hold = () => { const s = w.document.querySelector('#workspace [data-sec="HOLDERS"]'); return s ? s.textContent.replace(/\s+/g, ' ') : ''; };
t = hold();
check('holders: read once for this guild', calls(w, 'mcp_token_holders').length === 1 && calls(w, 'mcp_token_holders')[0].args.guildId === '0-1');
check('holders: the head says what is outside the treasury', /HOLDERS · 32,000 HYDRO OUTSIDE THE TREASURY/.test(t), t.slice(0, 200));
check('holders: the treasury, then each holder by name with its guild and share', /THE TREASURYGUILD88,00073%GUILD/.test(t) && /TERN 1-61ORBITAL HYDRO9,4007\.8%SEIZE/.test(t), t);
check('holders: you are YOU, not a seizure', /MERIDIAN 1-194ORBITAL HYDRO4,2003\.5%YOUKESTREL/.test(t), t);
check('holders: one who holds it from another guild is LEFT → that guild', !!w.document.querySelector('#workspace [data-sec="HOLDERS"] [data-left="0-12"]') && /KESTREL 1-2788LEFT → TIDEWRIGHT/.test(t) && /OUTSIDE THE GAME—1,500/.test(t), t);
{ const many = Array.from({ length: 9 }, (_, i) => ({ kind: 'player', id: '1-' + (900 + i), name: 'H' + i, treasury: false, amount: String((9 - i) * 1000000), share: 0.1, guild_id: '0-1', guild_name: 'Orbital Hydro', stance: 'yours', member: true }));
  w = await open('#guild/token', { mcp_token_holders: { ok: true, guild_id: '0-1', denom: 'uguild.0-1', holders: many, total: '45000000', truncated: true, unresolved: 0 } });
  check('holders: past six rows the rest are counted with their sum, and a cut read says so', /3 MORE6/.test(hold()) && /THE FIRST 9 READ/.test(hold()), hold());
  w = await open('#guild/token'); }
await type(w, 'Find a holder', 'kes');
check('holders: FIND narrows the rows', /KESTREL/.test(hold()) && !/TERN 1-61/.test(hold()), hold());
await type(w, 'Find a holder', 'nobody here');
check('holders: FIND with no match says so', /NOBODY BY THAT NAME/.test(hold()));
w = await open('#guild/token');
await press(w, 'SEIZE', '#workspace [data-sec="HOLDERS"]');
a = last(w, 'mcp_chain_act_preview').args;
check('holders: SEIZE on a row previews the whole holding from that holder', a.act === 'guild_confiscate' && a.args.guild === '0-1' && a.args.from === '1-61' && a.args.amount === '9400000000' && /SEIZE TOKENS/.test(float(w)) && /FROMTERN 1-61|FROM TERN 1-61/.test(float(w)), float(w));
await press(w, 'SEIZE', '.sx-float');
check('holders: the seizure signs what was previewed', last(w, 'mcp_chain_act_sign').args.act === 'guild_confiscate' && last(w, 'mcp_chain_act_sign').args.args.from === '1-61');
w = await open('#guild/token', { mcp_chain_act_preview: a => ({ ok: false, act: a.act, problems: ['nobody you hold can burn on 0-1'], rows: [], warnings: [] }) });
await press(w, 'SEIZE', '#workspace [data-sec="HOLDERS"]');
check('holders: a refused seizure is said in the backend\'s words and nothing opens', /NOBODY YOU HOLD CAN BURN ON 0-1/.test(hold()) && !float(w), hold());
w = await open('#guild/token', { mcp_token_holders: () => Promise.reject(new Error('could not read who holds uguild.0-1: LCD down')) });
check('holders: a failed read is said in its own words, the page still draws', /COULD NOT READ WHO HOLDS|could not read who holds/i.test(hold()) && /TRADE AT THE BANK/.test(text(w)), hold());
w = await open('#guild/token', { mcp_token_holders: { ok: true, guild_id: '0-1', denom: 'uguild.0-1', holders: [], total: '0', truncated: false, unresolved: 0 } });
check('holders: none is said in a few words', /NOBODY HOLDS IT/.test(hold()), hold());

/* ── Settings ▸ JOINING ── */
w = await open('#guild/command/settings/joining');
t = text(w);
const floorAt = async w => { const i = w.document.querySelector('#workspace input[aria-label="Entry rank"]'); i.value = '1'; i.dispatchEvent(new w.Event('change', { bubbles: true })); await settle(w); return i.value; };
check('joining: the entry rank is never better than yours: the floor is said and the stepper stops there', /FLOOR3 · YOURS/.test(t) && await floorAt(w) === '3', t.slice(0, 300));
check('joining: the entry station by load, how many are on it and what each gets', /OH ENTRY 4-9 · 96% · 3,104 ON · 5W EACH · NOW/.test(t) && /OH ELITES 4-8 · 70% · 18 ON · 500W EACH/.test(t), t);
w = await open('#guild/command/settings/0-16/joining');
check('joining: the owner has no floor', !/FLOOR/.test(text(w)) && await floorAt(w) === '1');


/* ── G2: who stayed per station, from the app's own join record (mcp_entry_stayed) ── */
{
  const stay = w => { const n = w.document.querySelector('#workspace [data-stayed]'); return n ? n.textContent : ''; };
  const setEntry = async (w, id) => { await type(w, 'Entry station', id); w.document.querySelector('#workspace a[aria-label="Set: Entry station"]').click(); await settle(w, 80); };
  let g = await open('#guild/command/settings/joining');
  await settle(g, 60);
  check('G2 joining: who stayed is read for this guild', last(g, 'mcp_entry_stayed') && last(g, 'mcp_entry_stayed').args.guildId === '0-1');
  check('G2 joining: each station new members land on, how many joined in 7 days and the share who stayed', /WHO STAYED · 7 DWHERE THEY LANDJOINEDSTAYED/.test(stay(g)) && /OH ENTRY 4-9 · NOW2241%/.test(stay(g)) && /OH ELITES 4-8978%/.test(stay(g)) && !/4-70/.test(stay(g)), stay(g));
  check('G2 joining: joins the record could not place are counted apart', /NOT PLACED2/.test(stay(g)), stay(g));
  g = await open('#guild/command/settings/0-16/joining');
  await settle(g, 60);
  check('G2 joining: a week not yet recorded says so with the day recording began, no percent', /STAYED 7 DNOT YET RECORDED · SINCE \d{1,2} [A-Z]{3}/.test(stay(g)) && !/%/.test(stay(g)), stay(g));
  await setEntry(g, '4-12');
  check('G2 move entry: the ticket says who stayed is not yet recorded', /ENTRY STATION\s*4-160 → 4-12/.test(float(g)) && /WHO STAYED\s*NOT YET RECORDED · SINCE/.test(float(g)), float(g));
  const now = Date.now(), DAY = 86400000, T = (joined, stayed, unread, pct) => ({ joined, stayed, left: 0, unread, pct });
  g = await open('#guild/command/settings/0-16/joining', { mcp_entry_stayed: { ok: true, guild_id: '0-16', from_ms: now - 15 * DAY, since_ms: now - 15 * DAY, covered: { d7: true, d14: true }, entry_substation_id: '4-160',
    stations: [{ station: '4-12', entry: false, d7: T(9, 7, 0, 78), d14: T(12, 8, 0, 67) }, { station: '4-160', entry: true, d7: T(22, 9, 0, 41), d14: T(40, 15, 0, 38) }, { station: '4-77', entry: false, d7: T(3, 0, 3, null), d14: T(3, 0, 3, null) }],
    unplaced: { d7: 0, d14: 0 }, replicants_left_out: 0 } });
  await settle(g, 60);
  check('G2 joining: nobody read is —, never 0%', /4-77—|4-773—/.test(stay(g)) && !/0%/.test(stay(g)) && /4-160 · NOW2241%/.test(stay(g)), stay(g));
  await setEntry(g, '4-12');
  check('G2 move entry: the ticket names who stayed where they would land, over 7 and 14 days, and where they land now', /STAYED THERE · 7 D\s*78% · 7 OF 9/.test(float(g)) && /STAYED THERE · 14 D\s*67% · 8 OF 12/.test(float(g)) && /STAYED ON 4-160 · 7 D\s*41% · 9 OF 22/.test(float(g)), float(g));
  g = await open('#guild/command/settings/0-16/joining', { mcp_entry_stayed: () => Promise.reject(new Error('the guild took too long to answer')) });
  await settle(g, 60);
  check('G2 joining: a failed read is said in its own words with a retry', /THE GUILD TOOK TOO LONG TO ANSWER/.test(stay(g)) && /TRY AGAIN/.test(stay(g)), stay(g));
  await setEntry(g, '4-12');
  check('G2 move entry: with no reading the ticket says NOT READ', /WHO STAYED\s*NOT READ/.test(float(g)), float(g));
}

done();
