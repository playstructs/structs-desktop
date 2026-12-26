// Every act Guild signs, pressed from its room: what the ticket says, and that what is signed is what was previewed.
import { at, room, all, check, done, tap, press, type, sign, ticket, last, calls, same, float, refuse, spot, off, words, $, wait, $$ } from './_guild.mjs';

await all(
  async () => {
    const w = await at('#guild/bank'); await tap(w, 'mint'); await type(w, 'Alpha from the treasury', 10); await type(w, 'HYDRO to make', 100); await press(w, 'MINT', undefined, 300);
    check('mint: asks before it signs', !!float(w) && /MINT/.test(ticket(w)), ticket(w) || room(w).slice(-200)); const n = w.__CALLS__.length; await sign(w, 'MINT'); await wait(w, 200);
    check('mint: signs once', w.__CALLS__.slice(n).filter(c => /mint/i.test(c.command + JSON.stringify(c.args || {}))).length >= 1, w.__CALLS__.slice(n).map(c => c.command).join());
  },
  async () => {
    const w = await at('#guild/bank'); await tap(w, 'mint'); await type(w, 'Alpha from the treasury', 'lots'); await press(w, 'MINT');
    check('mint: an amount that is no number goes nowhere: the verb is off', !float(w) && off(words($(w, '#workspace'), 'MINT')), room(w).slice(-200));
  },
  async () => {
    const w = await at('#guild/bank'); await tap(w, 'redeem'); await type(w, 'HYDRO to redeem', 100); await press(w, 'REDEEM', undefined, 300); const t = ticket(w);
    check('redeem: its share, the fee and what you get', /BURNS100 HYDRO/.test(t) && /FEE OUT · 5%/.test(t) && /YOU GET6\.491666g/.test(t) && /CANNOT BE UNDONE/.test(t), t);
    await sign(w, 'REDEEM'); check('redeem: signed', calls(w, 'terminal_guild_bank_redeem').length === 1 && /REDEEMED/.test(ticket(w)));
  },
  async () => {
    const w = await at('#guild/bank'); await tap(w, 'fund'); await type(w, 'Alpha to add', 5); await press(w, 'FUND', undefined, 300); await sign(w, 'FUND'); const a = last(w, 'mcp_ticket_sign');
    check('fund: signs the 5 g it said, from the purse picked', a && a.act === 'fund' && a.args.ualpha === 5000000 && a.args.from === '1-194' && a.args.guild === '0-1', JSON.stringify(a));
  },
  async () => {
    const w = await at('#guild/bank/seize/1-61'); check('seize: the holder pressed is the one named', /TERN/.test(room(w).slice(-400)) || [...w.document.querySelectorAll('input')].some(i => i.value === '1-61' || /TERN/i.test(i.value)), room(w).slice(-300));
    await type(w, 'Amount to seize', 10); await press(w, 'SEIZE', w.document.querySelector('[data-sec="SEIZE"]'), 300); await sign(w, 'SEIZE'); const a = last(w, 'mcp_chain_act_sign');
    check('seize: signed from that player only', a && a.act === 'guild_confiscate' && a.args.from === '1-61' && /^[0-9a-f]{64}$/.test(a.reviewed || ''), JSON.stringify(a) + ticket(w));
  },
  async () => {
    const w = await at('#guild/rights'); await tap(w, 'mint2'); await press(w, 'SAVE 1', undefined, 300); const t = ticket(w);
    check('rights: says who loses it before it is signed', /MAKE TOKENS1 TO 50 → 1 TO 5/.test(t) && /11 NO LONGER/.test(t), t); check('rights: nothing is set yet', calls(w, 'mcp_access_set').length === 0);
    await sign(w, 'SET'); const p = last(w, 'mcp_access_preview'), a = last(w, 'mcp_access_set');
    check('rights: sets exactly the change it previewed', a && same(a.changes, p.changes) && a.changes[0].right === 'mint' && a.changes[0].rank === 5 && a.changes[0].object === '0-1', JSON.stringify(a));
  },
  async () => {
    const w = await at('#guild/run'); await tap(w, 'in1-5102', 300); const t = ticket(w); check('let in: where they land and what it does to each there', /PLAYEROSPREY 1-5102/.test(t) && /STATION4-9/.test(t) && /EACH MEMBER/.test(t), t);
    await sign(w, 'LET IN'); const a = last(w, 'terminal_guild_admin'); check('let in: signed for that player', a && a.guildId === '0-1' && a.action === 'approve' && a.args.player === '1-5102', JSON.stringify(a));
  },
  async () => { const w = await at('#guild/run'); await tap(w, 'no1-5102', 300); await sign(w, 'TURN DOWN'); const a = last(w, 'terminal_guild_admin'); check('turn down: signed for that player', a && a.action === 'deny' && a.args.player === '1-5102', JSON.stringify(a)); },
  async () => {
    const w = await at('#guild/run'); await tap(w, 'panelmoney', 300); await type(w, 'Fee in, per cent', 2); await press(w, 'SET', undefined, 300); check('fees: what a gram buys, before and after', /FEE IN · 1% →2%/.test(ticket(w)) && /BUYS/.test(ticket(w)), ticket(w));
    await sign(w, 'SAVE 1'); const a = last(w, 'terminal_guild_admin'); check('fees: two per cent is 0.02 on chain', a && a.action === 'convert_in_fee' && a.args.fee === '0.02', JSON.stringify(a));
  },
  async () => {
    const w = await at('#guild/rivalry'); await tap(w, 'in$r1', 300); await sign(w, 'ANSWER'); const a = last(w, 'mcp_rally_answer'); check('rally: the answer goes to that rally', a && JSON.stringify(a).includes('$r1'), JSON.stringify(a));
  },
  async () => {
    const w = await at('#guild/rivalry'); await tap(w, 'call1-1560', 300); check('rally: who hears it, and that it signs nothing', /WHO HEARS/.test(ticket(w)) && /SIGNSNOTHING/.test(ticket(w))); check('rally: not posted yet', !calls(w, 'matrix_rally_post').length);
    await sign(w, 'POST RALLY'); const a = JSON.stringify(last(w, 'matrix_rally_post') || {}); check('rally: posted about that member and planet', a.includes('1-1560') && a.includes('2-1560'), a);
  },
  async () => {
    const w = await at('#guild/rivalry'); await tap(w, 'stance', 300); const n = float(w).querySelectorAll('input[type=radio]'); n[2].checked = true; n[2].dispatchEvent(new w.Event('change', { bubbles: true })); await sign(w, 'SET');
    const a = last(w, 'mcp_config_set'); check('stance: set on that guild', a && JSON.stringify(a).includes('0-12'), JSON.stringify(a) + ticket(w));
  },
  async () => {
    const w = await at('#guild/join/0-7'); await press(w, 'ACCEPT', undefined, 300); check('accept: what you lose is said', /YOU LEAVEORBITAL HYDRO/.test(ticket(w)) && /SEIZABLE ONCE YOU LEAVE/.test(ticket(w)));
    await sign(w, 'ACCEPT'); const a = last(w, 'terminal_guild_admin'); check('accept: signed for that guild', a && a.guildId === '0-7' && a.action === 'accept_invite', JSON.stringify(a));
  },
  async () => {
    const w = await at('#guild/rivalry/@0-12'); await press(w, 'WITHDRAW REQUEST', undefined, 300); await sign(w, 'WITHDRAW'); const a = last(w, 'terminal_guild_admin'); check('withdraw: from the guild’s own page', a && a.guildId === '0-12' && a.action === 'request_revoke', JSON.stringify(a) + ticket(w));
  },
  async () => {
    const w = await at('#guild/members'); await tap(w, 'rank'); await type(w, 'Target rank', 2); check('buy a rank: one not for sale is refused in place, with nothing to press and no price of 0', /NOT FOR SALE/i.test(room(w)) && off(words($(w, '#workspace'), 'BUY')) && !/PRICE0/.test(room(w)), room(w).slice(-250));
  },
  async () => {
    const w = await at('#guild/run/found', {}, 700); check('found: the ticket opens over Run with the chain’s fee', /FOUND A GUILD/.test(ticket(w)) && /CHAIN FEE/.test(ticket(w)), ticket(w).slice(0, 200)); check('found: nothing is started before the verb', !calls(w, 'terminal_found_plan_start').length);
  },
  async () => {
    const w = await at('#guild/command/plan'); await press(w, 'ADOPT 2', undefined, 300); const f = float(w); if (f && /ADOPT/.test(ticket(w))) { const b = [...f.querySelectorAll('a,button')].find(x => /^ADOPT/.test(x.textContent.trim())); if (b) { b.click(); await wait(w, 250); } }
    check('war plan: adopting signs its version', JSON.stringify(last(w, 'mcp_war_plan_adopt') || {}).includes('3'), JSON.stringify(last(w, 'mcp_war_plan_adopt')) + ticket(w));
  },
  async () => {
    const w = await at('#guild/rights/stations'); let t = room(w);
    check('all stations: the four stations’ rights as one, with what each says now', /ALL 3 STATIONS/.test(t) && /Mixed/.test(t) && /OH ELITES/.test(t), t.slice(0, 500));
    await tap(w, 'connect2'); t = room(w); check('all stations: one press moves the right on every one it changes', /SAVE [23]/.test(t) && /Connect players on [23] stations/.test(t), t.slice(-500));
    await press(w, words($(w, '#workspace'), 'SAVE 3') ? 'SAVE 3' : 'SAVE 2', undefined, 300); if (/YES, REVIEW IT/.test(room(w))) await press(w, 'YES, REVIEW IT', undefined, 300);
    const ch = (last(w, 'mcp_access_preview') || {}).changes || []; check('all stations: one change a station, one right, one rank', ch.length >= 2 && new Set(ch.map(c => c.object)).size === ch.length && ch.every(c => c.kind === 'rule' && c.right === 'connect' && c.rank === ch[0].rank), JSON.stringify(ch));
    await sign(w, 'SET'); check('all stations: signed as one', calls(w, 'mcp_access_set').length === 1 && same(last(w, 'mcp_access_set').changes, ch)); await press(w, 'DONE', float(w), 300); check('all stations: nothing is left unsaved', !/not saved/.test(room(w)), room(w).slice(0, 300));
  },
  async () => {
    const w = await at('#guild/rights/names'); let t = room(w);
    check('by name: everyone, on the guild, its stations and its depot; the owner is not listed', /OH ENTRY|Oh Entry/i.test(t) && /Fleet Depot/.test(t) && !/SABLE/.test(t), t.slice(0, 600));
    check('by name: who left the guild is said, and comes first', /Left 1/.test(t) && /WREN/.test($$(w, '#workspace a.gl-tr')[0].textContent), $$(w, '#workspace a.gl-tr')[0].textContent);
    await tap(w, 't1-1560', 300); let ch = last(w, 'mcp_access_preview').changes; check('by name: all of what one who left holds, everywhere, in one ticket', ch.length === 2 && ch.every(c => c.kind === 'name' && c.player === '1-1560' && c.on === false) && new Set(ch.map(c => c.object)).size === 2, JSON.stringify(ch));
    await sign(w, 'TAKE BACK'); check('by name: signed', calls(w, 'mcp_access_set').length === 1 && same(last(w, 'mcp_access_set').changes, ch));
  },
  async () => {
    /* One person, several places: the place is chosen first, and only that place's rights are taken. */
    const w = await at('#guild/rights/names'), link = re => $$(w, '#workspace a').find(n => re.test(n.getAttribute('aria-label') || n.title || ''));
    const pick = link(/^Choose which rights of /); check('by name: someone with rights on several places is asked which', !!pick && !calls(w, 'mcp_access_preview').length); if (!pick) return;
    pick.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true })); await wait(w, 200);
    const one = link(/^Take back from .* on (?!.*,)/); check('by name: each place has its own', !!one && !float(w), room(w).slice(0, 400)); if (!one) return;
    one.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true })); await wait(w, 300);
    const ch = (last(w, 'mcp_access_preview') || {}).changes || []; check('by name: only the place chosen', ch.length > 0 && new Set(ch.map(c => c.object)).size === 1 && ch.every(c => c.on === false), JSON.stringify(ch));
  },
  async () => {
    const w = await at('#guild/rights/names'); await tap(w, 'twice', 300); const ch = last(w, 'mcp_access_preview').changes; check('by name: what a rank gives too can be left to it, and nothing else', ch.length > 0 && ch.every(c => c.player === '1-902' || c.player === '1-61'), JSON.stringify(ch));
    const x = await at('#guild/access/0-1/names', {}, 700); check('the old address of the list opens it', x.location.hash === '#guild/rights/0-1/names', x.location.hash);
  },
);
done();
