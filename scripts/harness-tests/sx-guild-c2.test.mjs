// The Guild room, app round 5 (C2): the gaps an app review found. Your own guild opened as an object honours its tab
// (TOKEN, MEMBERS); an ally's BETWEEN US says what stands between us, not the overview again; BUY IN where a guild sells
// ranks to outsiders; the HUMAN count and fourteen-day sparks on another guild's tiles; the ORE column on the roster;
// SEND and ASK as tickets in place.
import { boot, text, calls, settle, check, done } from './_sx.mjs';

const open = (hash, fix) => boot({ hash, rooms: ['guild'], fixtures: ['guild'], fix });
const by = (w, sel, label) => [...w.document.querySelectorAll(sel)].find(n => n.textContent.trim() === label);
const press = async (w, label, scope = '#workspace') => { const n = by(w, scope + ' a', label); if (!n) throw Error('no control ' + label); n.click(); await settle(w, 120); };
const float = w => { const f = w.document.querySelector('.sx-float'); return f ? f.textContent.replace(/\s+/g, ' ') : ''; };
const typeIn = async (w, scope, aria, value, ms = 320) => { const i = w.document.querySelector(scope + ' input[aria-label="' + aria + '"]'); if (!i) throw Error('no field ' + aria); i.value = value; i.dispatchEvent(new w.Event('input', { bubbles: true })); i.dispatchEvent(new w.Event('change', { bubbles: true })); await settle(w, ms); };
const last = (w, command) => calls(w, command).slice(-1)[0];
const objTabs = w => [...w.document.querySelectorAll('#workspace .sx-objtabs a[data-tab]')];
const activeTab = w => { const a = w.document.querySelector('#workspace .sx-objtabs .sui-mod-active'); return a ? a.dataset.tab : ''; };
const sec = (w, name) => w.document.querySelector('#workspace [data-sec="' + name + '"]');
const secText = (w, name) => { const s = sec(w, name); if (!s) return ''; const out = [], tw = w.document.createTreeWalker(s, 4); while (tw.nextNode()) if (tw.currentNode.nodeValue.trim()) out.push(tw.currentNode.nodeValue.trim()); return out.join(' '); };

/* ── 1. Your own guild as an object: the tab is honoured ── */
let w = await open('#guild/diplomacy/@0-1/token');
await settle(w, 200);
let t = text(w);
check('own guild @0-1/token: the token page, in place, not Command', w.location.hash === '#guild/diplomacy/@0-1/token' && /PRICE IN ALPHA/.test(t) && /TRADE AT THE BANK/.test(t) && /SEIZE HYDRO/.test(t) && !/LIVE NOW/.test(t) && !/HOURS WRECKED/.test(t) && !calls(w, 'mcp_guild_command').length, t.slice(0, 400));
check('own guild: its tabs are the room\'s own pages, TOKEN on', objTabs(w).map(a => a.dataset.tab).join('|') === 'OVERVIEW|MEMBERS|TOKEN' && activeTab(w) === 'TOKEN' && !!w.document.querySelector('#workspace [data-own="token"]'));
w = await open('#guild/diplomacy/@0-1/members');
await settle(w, 200);
t = text(w);
check('own guild @0-1/members: the roster in place, with ORE', w.location.hash === '#guild/diplomacy/@0-1/members' && activeTab(w) === 'MEMBERS' && [...w.document.querySelectorAll('#workspace .gd-members thead th')].map(h => h.textContent).filter(Boolean).join('|').startsWith('MEMBER|RANK') && /SABLE 1-12/.test(t), t.slice(0, 300));
w = await open('#guild/diplomacy/@0-1');
await settle(w, 200);
check('own guild @0-1: OVERVIEW is the room page', activeTab(w) === 'OVERVIEW' && /LIVE NOW/.test(text(w)) && !!w.document.querySelector('#workspace [data-room="0-1"]'));

/* ── 2. BETWEEN US for an ally with no raids read: what stands between us ── */
w = await open('#guild/diplomacy/@0-7');
await settle(w, 200);
const shutTab = objTabs(w).find(a => a.dataset.tab === 'BETWEEN US');
check('ally: BETWEEN US is open (a stance is something between us)', !!shutTab && !shutTab.classList.contains('sx-shut'));
const overview = text(w);
w = await open('#guild/diplomacy/@0-7/between-us');
await settle(w, 200);
t = text(w);
check('ally BETWEEN US: not the overview again', t !== overview && !/IF YOU JOIN/.test(t) && !/WHERE YOU WOULD LAND/.test(t) && activeTab(w) === 'BETWEEN US' && w.document.querySelector('#workspace [data-between]').dataset.between === 'stance', t.slice(0, 500));
check('ally BETWEEN US: no raids either way, the stance you set and since when, theirs quiet', /NO RAIDS EITHER WAY IN 14 D/.test(secText(w, 'ORE A DAY')) && /STANCE YOURS ALLY CHANGE THEIRS QUIET SET BY YOU · 9 D AGO/.test(secText(w, 'STANCE')), secText(w, 'STANCE'));
check('ally BETWEEN US: the stations both guilds\' members share, and their invitation', /STATIONS WE SHARE · 1/.test(secText(w, 'SHARED')) && /TW ENTRY/.test(secText(w, 'SHARED')) && /12/.test(secText(w, 'SHARED')) && /1,188/.test(secText(w, 'SHARED')) && /JOININGTHEY INVITED YOUENTRY/.test(t), secText(w, 'SHARED') + ' | ' + t.slice(0, 300));
await press(w, 'CHANGE');
check('ally BETWEEN US: CHANGE opens the stance ticket in place', /SET YOUR STANCE ON TIDEWRIGHT/.test(float(w)) && w.location.hash === '#guild/diplomacy/@0-7/between-us');
/* A neutral guild with nothing between us keeps the tab shut, and its address says so rather than the overview. */
w = await open('#guild/diplomacy/@0-19/between-us');
await settle(w, 200);
t = text(w);
check('neutral, nothing read: BETWEEN US is shut, and its address draws no overview', objTabs(w).find(a => a.dataset.tab === 'BETWEEN US').classList.contains('sx-shut') && /NO RAIDS EITHER WAY IN 14 D/.test(t) && !/WHERE YOU WOULD LAND/.test(t), t.slice(0, 400));

/* ── 3. BUY IN where they sell ranks to outsiders, beside an invitation ── */
w = await open('#guild/diplomacy/@0-7');
await settle(w, 250);
check('rival/ally page: OR BUY IN with the rank and its price in their token', /OR BUY IN RANK 90 · 25 TIDE/.test(secText(w, 'IF YOU JOIN')), secText(w, 'IF YOU JOIN'));
check('rival/ally page: BUY IN beside ACCEPT and DECLINE', /ACTIONS ACCEPT DECLINE BUY IN SET STANCE/.test(secText(w, 'ACTIONS')), secText(w, 'ACTIONS'));
await press(w, 'BUY IN');
await settle(w, 150);
check('BUY IN: the ticket in place, quoted off their curve', /BUY YOUR WAY INTO TIDEWRIGHT/.test(float(w)) && /PRICE25 TIDE/.test(float(w)) && last(w, 'terminal_rank_quote').args.guildId === '0-7' && last(w, 'terminal_rank_quote').args.targetRank === 90, float(w));
await press(w, 'BUY IN', '.sx-float');
check('BUY IN: signed as a rank purchase for that guild', last(w, 'terminal_rank_purchase').args.guildId === '0-7' && last(w, 'terminal_rank_purchase').args.targetRank === 90);
/* A guild that does not sell ranks shows no BUY IN. */
w = await open('#guild/diplomacy/@0-19');
await settle(w, 200);
check('no rank sale: no BUY IN', !/BUY IN/.test(secText(w, 'ACTIONS')) && !/OR BUY IN/.test(secText(w, 'IF YOU JOIN')), secText(w, 'ACTIONS'));

/* ── 4. HUMANS beside members, fourteen-day sparks on ALPHA INFUSED and POWER ── */
w = await open('#guild/diplomacy/@0-7');
await settle(w, 250);
const tile = name => w.document.querySelector('#workspace [data-tile="' + name + '"]');
check('tiles: HUMAN count beside the members, from the replicant watermark', /MEMBERS1,20464 HUMAN/.test(tile('members').textContent) && tile('members').querySelector('[data-humans]').title === '64 human · 1,140 replicant' && calls(w, 'terminal_onboarding').length === 1, tile('members').textContent);
check('tiles: ALPHA INFUSED and POWER carry a 14-day spark and their change', !!tile('alpha').querySelector('svg[data-trend="alpha"]') && /\+4% · 14 D/.test(tile('alpha').textContent) && !!tile('power').querySelector('svg[data-trend="power"]') && /0% · 14 D/.test(tile('power').textContent), tile('alpha').textContent + ' | ' + tile('power').textContent);
{
  const q = last(w, 'terminal_chart_series').args;
  check('tiles: the trends are the guild\'s stat store series over fourteen days', q.windowS === 14 * 86400 && q.series.map(s => s.source + ':' + s.metric + ':' + s.subject).join() === 'stat:fuel:0-7,stat:capacity:0-7', JSON.stringify(q));
}
/* Unread: no human line and no spark, the tiles as before (never a zero). */
w = await open('#guild/diplomacy/@0-7', { terminal_onboarding: () => { throw 'crawl not ready'; }, terminal_chart_series: () => { throw 'guild API down'; } });
await settle(w, 250);
check('tiles: an unread crawl or series leaves the tiles bare, never a zero', !/HUMAN/.test(tile('members').textContent) && !tile('alpha').querySelector('svg') && !tile('power').querySelector('svg') && /MEMBERS1,204/.test(tile('members').textContent));

/* ── 5. Members: ORE, sort by it, and multi-select still works ── */
w = await open('#guild/members');
await settle(w, 200);
const oreOf = id => { const c = w.document.querySelector('#workspace [data-ore="' + id + '"]'); return c ? c.textContent : null; };
check('members: an ORE column with each member\'s stored ore', [...w.document.querySelectorAll('#workspace .gd-members thead th')].map(h => h.textContent).filter(Boolean).join('|') === 'MEMBER|RANK ▲|SPARE|PLANET|ORE|QUIET FOR' && oreOf('1-12') === '880' && oreOf('1-61') === '96' && oreOf('1-3310') === '0', [oreOf('1-12'), oreOf('1-61'), oreOf('1-3310')].join());
check('members: a member with no record reads —, never 0', oreOf('1-5300') === '—');
check('members: ore is read eight at a time from the chain record', calls(w, 'mcp_object_records').every(c => c.args.ids.length <= 8) && calls(w, 'mcp_object_records').length >= 2);
await press(w, 'ORE');
const names = () => [...w.document.querySelectorAll('#workspace .gd-members tbody th')].map(c => c.textContent.replace(/RAID$/, '').trim());
check('members: ORE sorts, most first', names()[0] === 'SABLE 1-12' && names()[1] === 'YOU 1-194' && names()[2] === 'ILEX 1-322', names().join(' | '));
{
  const box = id => w.document.querySelector('#workspace input[data-pick="' + id + '"]');
  for (const id of ['1-3310', '1-4127', '1-455']) { const b = box(id); b.checked = true; b.dispatchEvent(new w.Event('change', { bubbles: true })); await settle(w, 30); }
  check('members: three picked gather one SET RANK and REMOVE 3', !!w.document.querySelector('#workspace [data-bulk="3"]') && !!by(w, '#workspace a', 'REMOVE 3') && !!by(w, '#workspace a', 'SET RANK'));
  await press(w, 'REMOVE 3'); await press(w, 'REMOVE 3', '.sx-float');
  const kicks = calls(w, 'terminal_guild_admin').filter(c => c.args.action === 'kick').map(c => c.args.args.player);
  check('members: REMOVE 3 signs one act per member', kicks.join() === '1-3310,1-4127,1-455' && /REMOVED 3/.test(float(w)), kicks.join() + ' ' + float(w));
}
w = await open('#guild/members', { mcp_object_records: () => { throw 'LCD unreachable'; } });
await settle(w, 200);
check('members: a failed ore read is —, with the reason on its title', oreOf('1-12') === '—' && w.document.querySelector('#workspace [data-ore="1-12"]').title === 'LCD unreachable');

/* ── 6. SEND to a member: the ONE send ticket in place, by id (C3: the player page's SEND and ⌘K Send open it) ── */
w = await open('#guild/members');
await settle(w, 150);
w.ConsoleSendTicket('1-61', 'Tern');
await settle(w, 150);
let f = float(w);
check('member SEND: a ticket over the room shown, never the Assets room', w.location.hash === '#guild/members' && /SEND TO TERN 1-61/.test(f) && /TO TERN 1-61/.test(f) && /HELD2,418 ALPHA/.test(f) && !calls(w, 'mcp_send_lookup').length, w.location.hash + ' ' + f);
await typeIn(w, '.sx-float', 'Amount to send', '5');
f = float(w);
const pv = last(w, 'mcp_ticket_preview');
check('member SEND: the Assets room\'s preview, to the player id', pv.args.act === 'send' && pv.args.args.from === '1-194' && pv.args.args.denom === 'ualpha' && pv.args.args.to[0].player === '1-61' && pv.args.args.to[0].amount === 5000000 && /SIGNSSEND 1 · 1 SIGNATURE/.test(f) && /SIGNS ASYOU · 1-194 · YOUR VAULT/.test(f), JSON.stringify(pv.args) + ' ' + f);
/* R4 #53: the amount on its own row, the picked coin's unit after it; the commit carries the plan. */
{ const amt = w.document.querySelector('.sx-float .gd-amount');
  check('R4 #53 member SEND: the amount stands on its own row ending with the picked unit, the commit reads the plan', !!amt && amt.textContent.trim() === 'ALPHA' && !!amt.querySelector('input[aria-label="Amount to send"]')
    && !![...w.document.querySelectorAll('.sx-float a.sui-screen-btn.sui-mod-primary')].find(b => b.textContent === 'SEND 5 ALPHA TO TERN'), f); }
await press(w, 'SEND 5 ALPHA TO TERN', '.sx-float');
await settle(w, 150);
const sent = last(w, 'mcp_ticket_sign');
check('member SEND: signed in place, the amount and the player as checked', !!sent && sent.args.act === 'send' && sent.args.args.to[0].player === '1-61' && sent.args.args.to[0].amount === 5000000 && /SENT 5 TO 1-61/.test(float(w)) && w.location.hash === '#guild/members', float(w));
w = await open('#guild/members');
await settle(w, 150);
w.ConsoleSendTicket('1-61', 'Tern'); await settle(w, 150);
await typeIn(w, '.sx-float', 'Amount to send', '99999');
check('member SEND: more than is held is said before anything is checked', /MORE THAN IS HELD/.test(float(w)));
const radio = (l => l && (l.querySelector('input') || w.document.getElementById(l.htmlFor)))([...w.document.querySelectorAll('.sx-float label')].find(n => n.textContent.trim() === 'TIDE'));
radio.checked = true; radio.dispatchEvent(new w.Event('change', { bubbles: true })); await settle(w, 320);
check('member SEND: another coin you hold can be chosen', /HELD900 TIDE/.test(float(w)), float(w));
await typeIn(w, '.sx-float', 'Amount to send', '2');
check('R4 #53 member SEND: the unit follows the coin picked, and so does the commit', w.document.querySelector('.sx-float .gd-amount').textContent.trim() === 'TIDE' && !![...w.document.querySelectorAll('.sx-float a.sui-mod-primary')].find(b => b.textContent === 'SEND 2 TIDE TO TERN'), float(w));
check('member SEND: the token goes by its own denom', last(w, 'mcp_ticket_preview').args.args.denom === 'uguild.0-7' && last(w, 'mcp_ticket_preview').args.args.to[0].amount === 2000000);
w = await open('#guild/members', { mcp_ticket_preview: a => ({ act: a.act, refusal: { words: 'Send not sent · this device may not move coins', code: 'rights' } }) });
await settle(w, 150);
w.ConsoleSendTicket('1-61', 'Tern'); await settle(w, 150);
await typeIn(w, '.sx-float', 'Amount to send', '1');
check('member SEND: a refusal is said in the backend\'s own words', /SEND NOT SENT · THIS DEVICE MAY NOT MOVE COINS/.test(float(w)) && !calls(w, 'mcp_ticket_sign').length, float(w));
check('member SEND: the ticket opener is shared for other pages', typeof w.ConsoleSendTicket === 'function');
/* R4 #53 with the longest names: the plan keeps to what a button holds; the name stays whole on the TO row. */
w = await open('#guild/members');
await settle(w, 150);
w.ConsoleSendTicket('1-73', 'Reginald-Bennett-Longname'); await settle(w, 150);
await typeIn(w, '.sx-float', 'Amount to send', '1234.5');
check('R4 #53 member SEND to a long name: the commit says the amount and coin, the TO row the whole name', !![...w.document.querySelectorAll('.sx-float a.sui-mod-primary')].find(b => b.textContent === 'SEND 1,234.5 ALPHA') && /TOREGINALD-BENNETT-LONGNAME 1-73/.test(float(w)), float(w));

/* ── 7. No address as text anywhere on the founders page ── */
w = await open('#guild/command/founders');
await settle(w, 150);
check('founders: no chain address is printed', !/structs1/i.test(text(w)) && !!w.document.querySelector('#workspace a[aria-label^="Copy the address of"]'));

/* ── 8. No "Dossier" left in this area's labels ── */
w = await open('#guild');
await settle(w, 200);
check('no "Dossier" in any label or title', ![...w.document.querySelectorAll('#workspace [aria-label], #workspace [title]')].some(n => /dossier/i.test((n.getAttribute('aria-label') || '') + ' ' + (n.getAttribute('title') || ''))));

done();
