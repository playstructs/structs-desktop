// You: what you hold, sending it, and what came and went. Old Assets and Vault addresses land here.
import { at, room, all, check, done, tap, press, type, sign, ticket, last, calls, float, spot, off, refuse, $, $$, wait } from './_guild.mjs';
const btn = (w, re, root) => [...(root || $(w, '#workspace')).querySelectorAll('a,button')].find(x => re.test(x.textContent.trim()));
const TERN = { mcp_send_lookup: a => ({ query: a.query, hits: [{ kind: 'player', id: '1-61', name: 'Tern', guild_id: '0-1', guild_name: 'Orbital Hydro', to: '1-61' }] }) };

await all(
  async () => {
    const w = await at('#you'), t = room(w); check('it opens on Balances', /BALANCES/i.test(t) && w.location.hash.startsWith('#you'), t.slice(0, 200)); check('Alpha in hand, in reactors, and each guild token', !!spot(w, 'send') && !!spot(w, 'move3-1') && !!spot(w, 'redeem0-1'));
    check('no figure is NaN, null or undefined', !/NaN|undefined|null/.test(t));
  },
  async () => {
    const w = await at('#you/balances'); await tap(w, 'move3-1', 300); const t = ticket(w); check('move Alpha: from, to, and what power it changes', /MOVE FROM REACTOR/.test(t) && /MOVES1,159g/.test(t) && /USABLE/.test(t), t.slice(0, 200)); check('move Alpha: a reactor at its cap or jailed cannot be picked as if it could', /AT ITS CAP · REFUSED/.test(t) && /GIVES NOTHING/.test(t));
    await sign(w, 'MOVE IT'); const c = w.__CALLS__.filter(x => /infusion/.test(x.command)).at(-1); check('move Alpha: signed as shown', c && !/preview/.test(c.command) && JSON.stringify(c.args).includes('1159000000'), JSON.stringify(c));
  },
  async () => { const w = await at('#you/balances'); await tap(w, 'back3-1', 300); check('take back: says how much before anything is read or signed', /TAKE BACK/.test(ticket(w)) && !w.__CALLS__.some(x => /infusion_(sign|execute)/.test(x.command)), ticket(w)); },
  async () => { const w = await at('#you/balances'); await tap(w, 'keep3-3', 300); check('leave it in: stops what is coming back', /STOPS COMING BACK500g/.test(ticket(w)), ticket(w)); check('…and power says one sign', !/\+-/.test(ticket(w)), ticket(w)); },
  async () => {
    const w = await at('#you/send/to/1-61', TERN); check('an address that names somebody has them picked', /TERN/.test(room(w)) && $$(w, 'input[aria-label="Amount"]').length === 1, room(w).slice(-300)); check('nothing to send yet: SEND is shut', off(btn(w, /^SEND/)) || !btn(w, /^SEND /));
    await type(w, 'Amount', 5); await wait(w, 300); const b = btn(w, /^SEND 5g TO TERN$/); check('the button says how much and to whom', !!b); b.click(); await wait(w, 300); check('send: a ticket first', !!float(w) && !calls(w, 'mcp_ticket_sign').length, ticket(w));
    await sign(w, 'SEND 5g TO TERN'); const a = last(w, 'mcp_ticket_sign'); { const f = float(w), said = f && f.querySelector('.sui-message-inline-alert-text'), tag = f && f.querySelector('.sui-section-tag'); check('…what it did, and the ticket\'s title, each stay one run of words (a unit or an id is not a row of its own)', !!said && said.children.length === 1 && [...said.childNodes].every(n => n.nodeType === 1) && tag.children.length === 1, f && f.innerHTML.slice(-600)); } check('send: 5 g is 5,000,000 µg, to that player', a && a.act === 'send' && a.args.to[0].player === '1-61' && Number(a.args.to[0].amount) === 5000000 && a.args.denom === 'ualpha', JSON.stringify(a));
  },
  async () => {
    /* A player found by one of their own addresses: their vault unless the address itself is asked for. */
    const A = 'structs1qpzry9x8gf2tvdw0s3jn54khce6mua7l0s3jn5', hit = { kind: 'player', id: '1-61', name: 'Tern', guild_id: '0-1', guild_name: 'Orbital Hydro', via: 'address', address: A, to: '1-61', to_exact: 'exact:' + A };
    const w = await at('#you/send/to/1-61', { mcp_send_lookup: a => ({ query: a.query, hits: [hit] }) }); await type(w, 'Amount', 5); await wait(w, 300);
    check('found by address: the vault is still where it goes', !!btn(w, /^SEND 5g TO TERN$/) && !!btn(w, /^THIS ADDRESS$/) && !/qpzr/.test(room(w)), room(w).slice(-300));
    btn(w, /^THIS ADDRESS$/).click(); await wait(w, 300); const b = btn(w, /^SEND 5g TO THIS ADDRESS$/); check('this address: the button says so, the address is shown, the amount is kept', !!b && !off(b) && /structs1qpzr…0s3jn5/i.test(room(w)), room(w).slice(-300));
    b.click(); await wait(w, 300); check('…and the ticket shows it', /ADDRESSstructs1qpzr…/i.test(ticket(w)) && /TERN/.test(ticket(w)), ticket(w)); await sign(w, 'SEND 5g TO THIS ADDRESS');
    const c = last(w, 'mcp_ticket_sign'); check('…and it is that address that is signed for, with whose it is', c && c.args.to[0].player === 'exact:' + A && c.args.to[0].owner === '1-61' && Number(c.args.to[0].amount) === 5000000, JSON.stringify(c));
  },
  async () => {
    const A = 'structs1qpzry9x8gf2tvdw0s3jn54khce6mua7l0s3jn5', w = await at('#you/send/to/1-61/from/0-1', { mcp_send_lookup: a => ({ query: a.query, hits: [{ kind: 'player', id: '1-61', name: 'Tern', via: 'address', address: A, to: '1-61', to_exact: 'exact:' + A }] }) });
    await type(w, 'Amount', 1); btn(w, /^THIS ADDRESS$/).click(); await wait(w, 400); const b = btn(w, /^SEND 1g/); check('from a treasury: an address is refused before anything is asked, and says why', !!b && off(b) && /A TREASURY PAYS A PLAYER/i.test(room(w)), room(w).slice(-300));
    btn(w, /^THEIR VAULT$/).click(); await wait(w, 400); check('…and their vault still works', !!btn(w, /^SEND 1g TO TERN$/) && !off(btn(w, /^SEND 1g TO TERN$/)), room(w).slice(-300));
  },
  async () => { const w = await at('#you/send/to/1-61', TERN); check('found by name or id: no address to choose', !btn(w, /^THIS ADDRESS$/)); },
  async () => { const w = await at('#you/send/to/1-61', TERN); await type(w, 'Amount', '999999999'); await wait(w, 300); const b = btn(w, /^SEND/); if (b && !off(b)) { b.click(); await wait(w, 300); } check('more than you hold is never signed', !calls(w, 'mcp_ticket_sign').length && !(float(w) && btn(w, /^SEND$/, float(w)) && !off(btn(w, /^SEND$/, float(w)))), room(w).slice(-200) + ticket(w)); },
  async () => { const w = await at('#you/history'), t = room(w); check('history: every way to narrow it', ['kall', 'kin', 'kout', 'ksent', 'kraids', 'ktokens'].every(k => !!spot(w, k)), t.slice(0, 300)); const n = t.length; await tap(w, 'kin', 200); check('history: IN leaves only what came in', room(w).length < n || /Nothing/i.test(room(w))); },
  async () => { const w = await at('#you/balances', { mcp_inventory: refuse('Chain unreachable') }), t = room(w); check('a failed reading says so and shows no zero balance', /unreachable/i.test(t) && /In hand—/.test(t), t.slice(0, 400)); },
  async () => {
    const olds = { '#assets': '#you/balances', '#assets/holdings': '#you/balances', '#assets/sweep': '#you/balances/sweep', '#assets/send/to/1-61': '#you/send/to/1-61', '#assets/history': '#you/history', '#energy/vault': '#you/balances', '#energy/vault/to/1-61': '#you/send/to/1-61' };
    await all(...Object.entries(olds).map(([h, to]) => async () => { const w = await at(h); check('old address ' + h, w.location.hash === to && room(w).length > 100, w.location.hash); }));
    const w = await at('#assets/ore'); check('old address #assets/ore goes to Armada’s ore', w.location.hash.startsWith('#armada'), w.location.hash);
  },
);
done();
