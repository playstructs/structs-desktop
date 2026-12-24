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
);
done();
