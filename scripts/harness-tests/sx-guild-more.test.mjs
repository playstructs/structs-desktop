// Guild, second half: several members at once, one member's rank and rights, inviting, joining rules, converting tokens, handing a
// guild over, and what each says when the chain refuses. sx-guild has the rooms, sx-guild-acts the single acts.
import { at, room, all, check, done, tap, press, type, sign, ticket, last, calls, float, spot, off, refuse, $, $$, wait } from './_guild.mjs';
const boxes = w => $$(w, '#workspace input[type=checkbox]'), box = (w, n) => boxes(w).find(x => (x.getAttribute('aria-label') || '').startsWith('Pick ' + n));
const pick = async (w, ...l) => { for (const n of l) box(w, n).click(); await wait(w, 250); };
const btn = (w, re, root) => [...(root || $(w, '#workspace')).querySelectorAll('a,button')].find(x => re.test(x.textContent.trim()));
const admin = w => calls(w, 'terminal_guild_admin').map(c => c.args);

await all(
  async () => {
    const w = await at('#guild/members'); await pick(w, 'Marrow', 'Halcyon');
    check('two picked: named, with one rank and one removal for both', /2 PICKEDMARROW.*HALCYON/.test(room(w)) && !!btn(w, /^REMOVE 2$/), room(w).slice(-200));
    btn(w, /^REMOVE 2$/).click(); await wait(w, 400); const t = ticket(w);
    check('remove: names them, their ranks, their planets and how many acts it signs', /MARROW · HALCYON/.test(t) && /50 · 101/.test(t) && /PLANETSSTAY THEIRS/.test(t) && /2 ACTS/.test(t), t);
    check('remove: nothing signed yet', !admin(w).length);
    await sign(w, 'REMOVE 2'); await wait(w, 500);
    check('remove: one act for each, that member', admin(w).length === 2 && new Set(admin(w).map(a => a.args.player)).size === 2, JSON.stringify(admin(w)));
  },
  async () => {
    let n = 0; const w = await at('#guild/members'), real = w.__FIX__.terminal_guild_admin;
    w.__FIX__.terminal_guild_admin = a => { if (++n === 1) throw new Error('the chain refused this one'); return typeof real === 'function' ? real(a) : real; };
    await pick(w, 'Marrow', 'Halcyon'); btn(w, /^REMOVE 2$/).click(); await wait(w, 400); await sign(w, 'REMOVE 2'); await wait(w, 600);
    check('one refused: said for that member while the other goes on', admin(w).length === 2 && /REFUSED/i.test(ticket(w) + room(w)), ticket(w));
  },
  async () => {
    const w = await at('#guild/members');
    check('the owner, you and anybody not below you cannot be picked', box(w, 'Sable').disabled && box(w, 'Tern').disabled && box(w, 'You').disabled && !box(w, 'Halcyon').disabled);
    await type(w, 'Find a member by name or id', 'halc'); await wait(w, 300);
    check('find narrows the list', !!box(w, 'Halcyon') && !box(w, 'Osier'), room(w).slice(-300));
  },
  async () => {
    const w = await at('#guild/members'); await tap(w, 'm1-1560', 250); const t = room(w);
    check('one member: every right on the guild, how they have it, and a way to give or take it', /ADMIT AND REMOVE—BY NAME− TAKE/.test(t) && /SPEND THE TREASURY—\+ GIVE/.test(t));
    check('…on its stations too, and the ladder', /OH ELITESCONNECT/.test(t) && /POST A RALLYNO/.test(t));
  },
  async () => {
    const w = await at('#guild/members'); await tap(w, 'invite', 300); const t = room(w);
    check('invite: how long it stands, the station and the rank', /STANDS7 D/.test(t) && /RANKENTRY/.test(t));
    check('invite: nobody named, nothing sent', !calls(w, 'mcp_invite_send').length);
  },
  async () => {
    const w = await at('#guild/run/mine/joining'), t = room(w);
    check('joining: what you may not change says which right it needs', /NOT YOUR PERMISSION · JOIN RULES/.test(t) && /NOT YOUR PERMISSION · ENTRY STATION/.test(t));
    check('joining: each entry station with its load, how many are on it and what each gets', /OH ENTRY 4-9 · 96% · 3,104 ON · 5W EACH/.test(t));
    check('joining: who stayed, and what the record could not place', /OH ENTRY 4-9 · NOW2241%/.test(t) && /NOT PLACED2/.test(t));
    check('joining: never a rank better than yours', /FLOOR3 · YOURS/.test(t));
  },
  async () => {
    const w = await at('#guild/run/mine/owner');
    check('owner: a guild somebody else owns says OWNER ONLY', /OWNER ONLY/.test(room(w)), room(w).slice(-200));
    const x = await at('#guild/run/0-16/owner'), t = room(x);
    check('owner: yours says what goes with it and what you lose', /TREASURY6,410g/.test(t) && /STAKE900g/.test(t) && /RANK 1 → 2/.test(t) && /YOUR RIGHTSLOST/.test(t), t.slice(-400));
    check('owner: nothing signed by looking', !calls(x, 'mcp_owner_sign').length);
  },
  async () => {
    const w = await at('#guild/bank/convert'); await type(w, 'Amount to pay', 100); await wait(w, 500); const t = room(w);
    check('convert: both fees and what you get', /ITS FEE OUT · 2%/.test(t) && /FEE IN · 1%/.test(t) && !/YOU GET—/.test(t), t.slice(-300));
    await press(w, 'BUY', undefined, 400); check('convert: a ticket first', !!float(w) && !calls(w, 'terminal_guild_bank_convert').length, room(w).slice(-150));
    btn(w, /^(BUY|CONVERT)/, float(w)).click(); await wait(w, 300);
    check('convert: signed', !!last(w, 'terminal_guild_bank_convert'), w.__CALLS__.slice(-4).map(c => c.command).join());
  },
  async () => {
    const w = await at('#guild/bank', { mcp_chain_act_preview: refuse('You may not seize here.') });
    btn(w, /^SEIZE$/, spot(w, 'h1-61').closest('.gl-tr') || spot(w, 'h1-61').parentElement).click(); await wait(w, 250);
    const who = $$(w, 'input[aria-label="Seize from"]')[0];
    check('SEIZE beside a holder names them in the form and in the address', !!who && who.value === '1-61' && w.location.hash === '#guild/bank/seize/1-61', w.location.hash + ' ' + (who || {}).value);
    await type(w, 'Amount to seize', 5); await press(w, 'SEIZE', w.document.querySelector('[data-sec="SEIZE"]'), 400);
    check('a refusal is said in its own words and nothing is signed', /may not seize here/i.test(room(w)) && !calls(w, 'mcp_chain_act_sign').length, room(w).slice(-200));
  },
  async () => {
    const w = await at('#guild/rivalry/@0-7'); await press(w, 'BUY IN', undefined, 400);
    check('buy in: the rank and its price in their token', /RANK/.test(ticket(w)) && /TIDE/.test(ticket(w)), ticket(w));
  },
  async () => {
    const none = { at_ms: Date.now(), height: 1, banks: [{ guild_id: '0-1', name: 'Orbital Hydro', tag: 'OH', token_name: 'Hydro', denom: 'uguild.0-1', supply: 0, collateral: 0, ratio: null }] };
    const w = await at('#guild/bank', { terminal_guild_banks: () => none }), t = room(w);
    check('no tokens made yet: never a worth of 0 or NaN', !/NaN|Infinity|undefined/.test(t) && !/0mgeach/.test(t), t.slice(0, 500));
  },
  /* ── What the first review of these rooms found ── */
  async () => {
    const w = await at('#guild/bank/buy'), buy = () => btn(w, /^BUY$/, w.document.querySelector('.gl-acts'));
    check('buy: nothing typed, the verb is off and says why', off(buy()) && /how much/i.test(buy().title));
    await type(w, 'Amount to pay', 99999); await wait(w, 200); check('buy: more than you hold cannot be pressed', off(buy()) && /more than you hold/i.test(buy().title), buy().title);
    await type(w, 'Amount to pay', 50); await wait(w, 200); check('buy: what you hold covers it, and it can be', !off(buy()));
    const x = await at('#guild/bank/redeem'), red = () => btn(x, /^REDEEM$/, x.document.querySelector('.gl-acts .gl-form, .gl-acts')); await type(x, 'Hydro to redeem', 99999999).catch(() => {}); await wait(x, 200); check('redeem: more than you hold cannot be pressed', off([...x.document.querySelectorAll('.gl-acts a')].filter(a => a.textContent.trim() === 'REDEEM').pop()), room(x).slice(-300));
  },
  async () => {
    const w = await at('#guild/run/0-16/joining'); await press(w, 'NEVER', undefined, 400); check('joining: NEVER opens its ticket', /NEVER/.test(ticket(w)), ticket(w)); await press(w, 'CANCEL', float(w), 300);
    $$(w, '#workspace input[type=radio]').find(r => r.name === 'gs-inv' && !r.checked).click(); await wait(w, 100); await press(w, 'SET', [...w.document.querySelectorAll('#workspace .sui-data-card, #workspace *')].find(n => /WHO MAY INVITE/.test(n.textContent) && n.querySelectorAll('a').length === 1), 400);
    check('joining: a change you cancelled does not come back with the next one', /WHO MAY INVITE/.test(ticket(w)) && !/STAKE TO JOIN/.test(ticket(w)) && !/2 CHANGES/.test(ticket(w)), ticket(w));
    check('run: looking at another of your guilds keeps the one you serve in on the list', !!spot(w, 'g0-1') && !!spot(w, 'g0-16'));
    check('run: the guild on show says who is at its door on its card too', /4MEMBERS/i.test(spot(w, 'g0-16').textContent) && /asking to join/.test(spot(w, 'g0-16').textContent), spot(w, 'g0-16').textContent);
  },
  async () => {
    const w = await at('#guild/run/found', {}, 1500); const r = $$(w, 'input[type=radio]').find(x => x.checked && /founder|^gf/i.test(x.name || '')); const t = (ticket(w) || room(w)); check('found: already in a guild, a new account is the way chosen, so you do not leave yours', /NEW FOUNDER/.test(t) && /NONE · A NEW ACCOUNT/.test(t) && /CANNOT BE UNDONE/.test(t), t.slice(0, 500) + (r ? r.value : ''));
  },
  async () => {
    const w = await at('#guild/run/0-16/owner'); $(w, '#workspace a[aria-label^="Pick "]').click(); await wait(w, 700); const said = (/YOUR RIGHTS(KEPT BY [A-Z0-9 -]+?|LOST)CHANGE THE OWNER/.exec(room(w)) || [])[1];
    await press(w, 'CHANGE THE OWNER', undefined, 700); check('hand over, staying on: the form and the ticket say the same about your rights', /^KEPT BY MARROW/.test(said || '') && /YOUR RIGHTS ?KEPT BY MARROW/.test(ticket(w)), (said || room(w).slice(-300)) + ' / ' + ticket(w));
  },
  async () => {
    const w = await at('#guild/depot/0-16'), t = room(w); check('a guild whose depot was not read: the others are still there to pick', $$(w, '[data-at^="d12-"]').length > 2, t.slice(0, 200)); check('and the page says that one was not read', /NOT READ/.test(t) && /came with the reading/i.test(t), t.slice(0, 300));
    const x = await at('#guild/depot'); await tap(x, 'money', 200); await type(x, 'How many Hydro', 5); await press(x, 'PUT IN', undefined, 400); check('put in: names the treasury and what it keeps', /FROMTHE TREASURY/.test(ticket(x)) && /TREASURY AFTER|IT KEEPS/.test(ticket(x)), ticket(x));
  },
  async () => {
    const w = await at('#you/history'); const b = $$(w, '#workspace a, #workspace button').find(n => n.textContent.trim() === 'SENT'); b.click(); await wait(w, 300); check('history SENT: only what you sent', !/Swept from|Received/.test(room(w)) && /Sent\b/.test(room(w)), room(w).slice(-300));
    const z = await at('#you/balances/sweep', { mcp_mass_action: refuse('HTTP 500') }); check('sweep: a reading that failed never says there is nothing to sweep', !/NOTHING OVER THE LINE|FROM · 0/.test(room(z)) && off(btn(z, /^SWEEP NOW$/)), room(z).slice(-300));
    const x = await at('#guild/members'); check('members INVITED counts the ones on chain too', !/INVITEDNone open/.test(room(x)), room(x).slice(-400));
  },
  async () => {
    const w = await at('#guild/run/0-16/settings/owner'); let b = btn(w, /^OWNER$/); if (b) { b.click(); await wait(w, 500); }
    check('a founder account: its label, and a new one refused until it can be a label', /SIGNS AS/.test(room(w)) && !!btn(w, /^RENAME$/), room(w).slice(-300));
    await type(w, 'New label', 'No Good!'); btn(w, /^RENAME$/).click(); await wait(w, 200); check('a label with a space is not sent', /2 TO 32 LETTERS/.test(room(w)) && !calls(w, 'mcp_founder_label').length);
    await type(w, 'New label', 'north-ring'); btn(w, /^RENAME$/).click(); await wait(w, 300); await sign(w, 'RENAME'); await wait(w, 300);
    const a = calls(w, 'mcp_founder_label').map(c => c.args)[0]; check('the label goes to that founder', a && a.founder === '1-5124' && a.label === 'north-ring', JSON.stringify(a));
  },
  async () => {
    const w = await at('#guild/members'), real = w.__FIX__.mcp_guild_command; w.__FIX__.mcp_guild_command = a => { const v = JSON.parse(JSON.stringify(typeof real === 'function' ? real(a) : real)); v.plans = []; return v; };
    w.location.hash = '#guild/command/plan'; await wait(w, 900);
    check('no war plan published: the page holds the war as it stands', /WAR · /.test(room(w)) && !/could not|is not defined/i.test(room(w)), room(w).slice(0, 300));
  },
);
done();
