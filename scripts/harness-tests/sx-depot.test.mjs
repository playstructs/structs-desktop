// Fleet Depots (mcp/depots.rs): what each sells, buys and leaves open; every act previewed, then signed as previewed; and the two
// ways in from War (a ship while you are raided, another guild's stock open to attack).
import { at, room, all, check, done, tap, press, type, sign, ticket, last, calls, float, spot, off, refuse, words, $, $$, wait } from './_guild.mjs';
const act = w => last(w, 'mcp_depot_act'), pre = w => last(w, 'mcp_depot_preview');
const same_ = w => { const a = act(w), p = pre(w); return !!a && a.op === p.op && JSON.stringify(a.args) === JSON.stringify(p.args) && typeof a.reviewed === 'string' && a.reviewed.length > 0; };

await all(
  async () => {
    const w = await at('#guild/depot'), t = room(w);
    check('every depot is listed, yours first', !!spot(w, 'd12-1') && !!spot(w, 'd12-7') && $$(w, '[data-at^="d12-"]')[0].dataset.at === 'd12-1', t.slice(0, 300));
    check('its money, power and station', /420\.5/.test(t) && /16(\.0)?KW/i.test(t) && /OH ELITES/i.test(t), t.slice(0, 700));
    check('what you could buy and sell here', !!spot(w, 'b2') && !!spot(w, 's5-7001'));
    check('all twelve ship types', $$(w, '[data-at^="t"]').filter(x => /^t([2-9]|1[0-3])$/.test(x.dataset.at)).length === 12);
  },
  async () => {
    const w = await at('#guild/depot'); await tap(w, 'b2', 200); await press(w, 'BUY', undefined, 300); const t = ticket(w);
    check('buy: the ship, the price, the place and the depot’s power after', /BATTLESHIP/.test(t) && /150 HYDRO/.test(t) && /SPACE 2/.test(t) && /DEPOT AFTER/.test(t), t); check('buy: nothing signed yet', !calls(w, 'mcp_depot_act').length);
    await sign(w, 'BUY'); check('buy: signs what it showed, and never pays more', same_(w) && act(w).args.max_total === '150000000' && act(w).args.player === '1-194', JSON.stringify(act(w)));
  },
  async () => {
    const w = await at('#guild/depot'); await tap(w, 's5-7001', 200); await press(w, 'SELL', undefined, 300); const t = ticket(w);
    check('sell: the ship and what it pays', /STARFIGHTER/.test(t) && /60 HYDRO/.test(t), t); await sign(w, 'SELL');
    check('sell: that ship, for no less than it said', act(w) && act(w).op === 'sell' && act(w).args.struct === '5-7001' && act(w).args.min_total === '60000000', JSON.stringify(act(w)) + ticket(w));
  },
  async () => {
    const w = await at('#guild/depot'); await tap(w, 't3', 200); await type(w, 'It sells one for', 90); await type(w, 'It pays for one', 70); await type(w, 'Most it will hold', 9); await press(w, 'SET', undefined, 300);
    check('prices: both sides and the most it holds', /90 HYDRO/.test(ticket(w)) && /70 HYDRO/.test(ticket(w)) && /9/.test(ticket(w)), ticket(w)); await sign(w, 'SET'); const a = act(w);
    check('prices: signed in base units', a && a.op === 'list' && String(a.args.ask) === '90000000' && String(a.args.bid) === '70000000' && Number(a.args.maximum) === 9 && a.args.type_id === 3, JSON.stringify(a));
  },
  async () => {
    const w = await at('#guild/depot'); await tap(w, 't3', 200); await type(w, 'It sells one for', 50); await type(w, 'It pays for one', 70); await press(w, 'SET', undefined, 300);
    check('prices: paying more than it sells for is warned about', /MORE THAN IT SELLS FOR/i.test(ticket(w)), ticket(w));
  },
  async () => {
    const w = await at('#guild/depot'); await tap(w, 'money', 200); await type(w, 'How many Hydro', 25); await press(w, 'PUT IN', undefined, 300); await sign(w, 'PUT IN'); check('money: put in', same_(w) && act(w).op === 'fund' && String(act(w).args.amount) === '25000000', JSON.stringify(act(w)) + ticket(w));
    const x = await at('#guild/depot'); await tap(x, 'money', 200); await type(x, 'How many Hydro', 9000); await press(x, 'TAKE OUT', undefined, 300); check('money: more than it holds is refused, with nothing to sign', !act(x) && !words(float(x) || $(x, '#workspace'), 'YES') && /HOLDS ?420\.5/i.test(ticket(x) + room(x)), ticket(x));
  },
  async () => {
    const w = await at('#guild/depot'); await tap(w, 'station', 200); await press(w, 'DISCONNECT', undefined, 300); check('station: with no power anybody may destroy its ships, said before', /ANYBODY CAN DESTROY/i.test(ticket(w)), ticket(w)); await sign(w, 'DISCONNECT'); check('station: disconnected', same_(w) && act(w).op === 'disconnect', JSON.stringify(act(w)));
    const x = await at('#guild/depot'); await tap(x, 'station', 200); await press(x, 'MOVE', undefined, 300); await sign(x, 'MOVE'); check('station: moved to the one picked', same_(x) && act(x).op === 'connect' && /^4-\d+$/.test(act(x).args.station), JSON.stringify(act(x)) + ticket(x));
  },
  async () => {
    const w = await at('#guild/depot'); await tap(w, 'import', 200); check('import: ships other depots sell', /TIDEWRIGHT/i.test(room(w))); await press(w, 'BUY', undefined, 300); const a = pre(w);
    check('import: which depot, which ship, how many, the most it may cost', a && a.op === 'import' && /^12-/.test(a.args.from) && a.args.quantity >= 1 && Number(a.args.max_total) > 0, JSON.stringify(a));
  },
  async () => {
    const w = await at('#guild/depot/0-12'), t = room(w); check('a rival short of power: closed, and open to attack', /SHORT/i.test(t) && /OPEN TO ATTACK/i.test(t), t.slice(0, 500));
    const b = words($(w, '#workspace'), 'DESTROY 6') || [...$$(w, '#workspace a')].find(x => /^DESTROY \d/.test(x.textContent.trim())); if (!b) { const s = $$(w, '[data-at^="x"]')[0]; if (s) s.click(); await wait(w, 200); }
    const n = [...$$(w, '#workspace a')].find(x => /^DESTROY \d/.test(x.textContent.trim())); check('sabotage: says how many', !!n, t.slice(-300)); n.click(); await wait(w, 300); check('sabotage: asks first', !!float(w) && !act(w), ticket(w));
    const v = [...float(w).querySelectorAll('a,button')].find(x => /^DESTROY/.test(x.textContent.trim())); v.click(); await wait(w, 200); check('sabotage: signed against that depot', same_(w) && act(w).op === 'sabotage' && act(w).args.depot === '12-12', JSON.stringify(act(w)));
    check('a guild that is not yours: its prices, money and station cannot be changed', off(spot(w, 'money')) && off(spot(w, 'station')));
  },
  async () => { const w = await at('#guild/depot/0-9'), t = room(w); check('a depot with nothing: closed, no invented prices', !/NaN|undefined|null/.test(t) && /NO STATION|CLOSED|NOTHING/i.test(t), t.slice(0, 500)); },
  async () => { const w = await at('#guild/depot', { mcp_depots: refuse('The chain did not answer') }); check('a failed reading says so', /did not answer/i.test(room(w)), room(w).slice(0, 300)); },
  async () => { const w = await at('#guild/rights/12-1'), t = room(w); check('its two rights are in Rights, beside the guild’s', /FLEET DEPOT/.test(t) && /SET PRICES AND IMPORT/i.test(t) && /CHOOSE ITS STATION/i.test(t), t.slice(0, 400));
    await tap(w, 'feed1'); await press(w, 'SAVE 1', undefined, 300); if (!float(w)) await press(w, 'YES, REVIEW IT', undefined, 300); await sign(w, 'SET'); const a = last(w, 'mcp_access_set'); check('…and a change is signed on the depot', a && a.changes[0].object === '12-1' && a.changes[0].guild === '0-1' && a.changes[0].right === 'feed', JSON.stringify(a)); },
  async () => { const w = await at('#lab/dossier/12-7'); await wait(w, 200); check('a depot’s id opens its place in Guild', w.location.hash === '#guild/depot/0-7', w.location.hash); },
);
done();
