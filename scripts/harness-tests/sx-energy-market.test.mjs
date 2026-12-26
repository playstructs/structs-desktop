// Energy ▸ Market (rooms/market.js) and the tickets it opens (rooms/energy-acts.js): what is for rent, what you rent, what you sell, a new offer.
import { at, text, calls, settle, check, done, say, $, $$, ftext, float, last, off, spot, tap, press, sign, type, pick, refuse, same, KEY } from './_energy.mjs';

let w = await at('#energy/market'), t = text(w); const F = w.__FIX__;
const order = x => $$(x, '.eg-mk [data-at], [data-at]').map(n => n.dataset.at).filter((id, i, a) => /^10-/.test(id) && a.indexOf(id) === i);
check('market: what can be rented first, the cheapest first, then what cannot', order(w).join() === '10-14,10-7,10-9,10-11', order(w).join());
check('market: one price for every coin, in Alpha a kW a day', /309mg/.test(t) && /16\.40kg/.test(t) && /39\.10kg/.test(t), t.slice(0, 400));
check('market: what is left is what the station can give, not what the offer says', /309mg0\.86KW/.test(t) && !/1MW/.test(t), t.slice(0, 300));
check('market: the guild-only one says so, and your own are counted, not listed', /1 OFFER OF YOURS/i.test(t) && /Guild only/.test(t), t.slice(0, 600));
await tap(w, 'sortbig'); check('market: by size', order(w)[0] === '10-9', order(w).join()); await tap(w, 'sortlong'); check('market: by how long it runs', order(w)[0] === '10-14', order(w).join());
await tap(w, '10-7', 300); check('market: one picked is quoted beside the list', w.location.hash === '#energy/market/10-7' && /RENT FROM TIDEWRIGHT/.test(text(w)), text(w).slice(0, 500));
await type(w, 'Power to rent', '2 kw'); await tap(w, 'dLONGEST', 200); check('rent: more than you can pay for is said, and shuts the button', off(spot(w, 'rent')) && /You do not have that much/i.test(text(w)), text(w).slice(-300)); await tap(w, 'dSHORTEST', 200); await tap(w, 'rent', 300);
check('rent: the ticket opens on the power and the length picked, and says where it lands', /RENT FROM TIDEWRIGHT/.test(ftext(w)) && /2\.0KW|2KW|2000/.test(ftext(w) + $$(w, '.sx-float input').map(i => i.value).join()) && /LANDS ON/.test(ftext(w)), ftext(w)); await sign(w, 'RENT 2.0KW');
check('rent: signs the seller, milliwatts and blocks', last(w, 'mcp_energy_rent').providerId === '10-7' && last(w, 'mcp_energy_rent').capacity === 2000000 && last(w, 'mcp_energy_rent').duration === 100, JSON.stringify(last(w, 'mcp_energy_rent'))); w.close();
{
  /* What is typed is what is asked for: never quietly another amount. */
  w = await at('#energy/market/10-7', {}, 500); await type(w, 'Power to rent', '99 kw'); check('rent: more than it has is said, and shuts the button', off(spot(w, 'rent')) && /It has 4KW at most/i.test(text(w)), text(w).slice(-300));
  await type(w, 'Power to rent', ''); check('rent: an emptied box is no power, not the last figure', off(spot(w, 'rent')) && /Say how much power/i.test(text(w)), text(w).slice(-300)); w.close();
  w = await at('#energy/market/10-31'); check('market: the address of your own offer is its page, never another seller\'s quote', w.location.hash === '#energy/market/@10-31' && /YOUR OFFER 10-31/.test(text(w)), w.location.hash + text(w).slice(-300)); w.close();
  w = await at('#energy/market/10-11'); check('market: one kept to a guild you are not in cannot be rented', !spot(w, 'rent') || off(spot(w, 'rent')), text(w).slice(-300)); w.close();
  w = await at('#energy/market', { terminal_market: refuse('the market is still being read') }); check('market: not read says so, and is not an empty market', /THE MARKET IS STILL BEING READ/i.test(text(w)), text(w)); w.close();
  w = await at('#energy/market', { terminal_market: { ...F.terminal_market, providers: [] } }); check('market: an empty one says that', /NOTHING|NOBODY|NO OFFER/i.test(text(w)), text(w)); w.close();
}

/* ── What you rent ── */
w = await at('#energy/market/rented'); t = text(w);
check('you rent: what, from whom, where it lands and when it ends, then what has ended', /2KW RENTED/.test(t) && /Lands on North ring/.test(t) && /Ends in 35 min/.test(t) && /ENDED11-12/.test(t), t);
await tap(w, 'x11-40', 300); await type(w, 'Blocks to add', 1000).catch(() => {}); check('you rent: EXTEND asks here', /EXTEND RENTAL 11-40/i.test(ftext(w)), ftext(w)); w.close();
w = await at('#energy/market/rented', { terminal_agreements: refuse('could not list agreements: timeout'), terminal_rental_history: refuse('The guild index is still catching up.') });
check('you rent: neither list read, each says why', /COULD NOT LIST AGREEMENTS: TIMEOUT/i.test(text(w)) && !/NOTHING RENTED/.test(text(w)), text(w)); w.close();

/* ── What you sell ── */
w = await at('#energy/market/yours'); t = text(w);
check('you sell: what it earns a day, each offer, and who rents', /212g a day/.test(t) && /Offer 10-31, Open/.test(t) && /2KW of 5KW/.test(t) && /WHO RENTS FROM YOU.*1-77/.test(t), t);
await tap(w, 'c10-31', 300); check('collect: previewed, then a ticket', last(w, 'terminal_provider_preview').action === 'withdraw' && /COLLECTS1,840g/.test(ftext(w)) && !calls(w, 'terminal_provider_action').length, ftext(w)); await sign(w, 'COLLECT');
check('collect: signs that offer\'s earnings', same(last(w, 'terminal_provider_action'), { providerId: '10-31', action: 'withdraw', args: {} }), JSON.stringify(last(w, 'terminal_provider_action'))); w.close();
{
  const own = o => ({ terminal_providers: { ...F.terminal_providers, providers: F.terminal_providers.providers.map(p => ({ ...p, access: 'guildMarket', ...o })) } });
  w = await at('#energy/market/yours', own({ guild_reach: 0 })); check('you sell: guild only, with the guild never let in, is an offer nobody can rent', /NOBODY CAN/i.test(text(w)), text(w)); w.close();
  w = await at('#energy/market/yours', own({})); check('you sell: a rule not read is not called shut', !/NOBODY CAN/i.test(text(w)), text(w)); w.close();
  w = await at('#energy/market/yours', { terminal_providers: { ok: true, owner: '1-194', height: 1, providers: [] }, terminal_energy: { ...F.terminal_energy, selling: null } }); check('you sell: nothing yet leads to a first offer', !!spot(w, 'new') && !/-0/.test(text(w)), text(w)); w.close();
}

/* ── A new offer ── */
w = await at('#energy/market/new/4-12'); const a = () => last(w, 'mcp_grid_preview').args;
/* Four share 7KW alike and the hungriest needs 1.4KW: 1.4KW can go before that one is short, whatever the rest leave over. */
check('new offer: opens on what can go before anybody is dark, by the one who needs the most', a().power_mw === 1000000 && /Before any go dark1\.4KW/.test(text(w)), JSON.stringify(a()) + text(w).slice(-400));
check('new offer: the station in the address is the one it sells from', last(w, 'mcp_grid_preview').act === 'offer' && a().station === '4-12', JSON.stringify(last(w, 'mcp_grid_preview')));
/* 16,364 blocks a day here: 2 g a kW a day is 122.2 µg a block, kept as 122 for each kW. */
await type(w, 'Price of a KW a day', '2');
check('new offer: a price a day goes as whole micro-coins for each step', a().rate === 122 && a().rate_capacity === 1000000, JSON.stringify(a()));
await type(w, 'Price of a KW a day', '0.00001'); check('new offer: too low for its step is said, and shuts the button', /TOO LOW FOR STEPS OF 1\.0KW/i.test(text(w)) && off(spot(w, 'go')), text(w));
await type(w, 'Price of a KW a day', '0.03'); check('new offer: what rounding does to a low price is said', a().rate === 2 && /COMES TO 32\.70mg/i.test(text(w)), text(w));
const step = async n => { $$(w, 'input[name="en-offer-step"]')[n].click(); await settle(w, 340); };
await step(1); await type(w, 'Price of a KW a day', '3'); const at100 = a().rate; await step(2); check('new offer: bigger steps keep a price closely', a().rate > at100 && a().rate_capacity === 1000000, at100 + JSON.stringify(a()));
await step(3); check('new offer: steps bigger than its largest rental are said, and shut the button', off(spot(w, 'go')) && /smallest rental is over the largest|whole number/i.test(text(w)), text(w).slice(-500)); await step(2); check('new offer: and back again it is as it was', a().min_mw === 1000000 && !off(spot(w, 'go')), JSON.stringify(a()));
await type(w, 'Price of a KW a day', '2'); await tap(w, 'go', 300);
check('new offer: the ticket names every term, and that the price is fixed', /A KW, A DAY2g/i.test(ftext(w)) && /122µg/.test(ftext(w)) && /FIXED FOR ITS LIFE/.test(ftext(w)) && /WHO MAY RENTANYONE/.test(ftext(w)), ftext(w));
const want = a(); await press(w, $$(w, '.sx-float a, .sx-float button').map(say).find(x => /^OPEN/.test(x)), float(w), 200);
check('new offer: signs exactly what was previewed, against its key', same(last(w, 'mcp_grid_act'), { act: 'offer', args: want, reviewed: KEY }) && want.denom === 'ualpha' && want.access === 'openMarket' && want.power_mw > 0 && want.min_mw > 0, JSON.stringify(last(w, 'mcp_grid_act'))); w.close();
{
  /* CHOSEN: a rank is a number, players go by id. */
  w = await at('#energy/market/new'); $$(w, 'input[name="en-offer-who"]')[1].click(); await settle(w, 340); await type(w, 'Lowest rank that may rent', 40);
  const b = last(w, 'mcp_grid_preview').args; check('new offer: who may rent goes as a rank, a number', b.access === 'guildMarket' && Object.values(b).includes(40), JSON.stringify(b)); w.close();
  const none = { ...F.mcp_power_overview }; void none;
  w = await at('#energy/market/new', { mcp_grid_preview: x => ({ ...F.mcp_grid_preview(x), ok: false, problems: ['station 4-12 has 7000000 mW to sell'], steps: [] }) });
  check('new offer: a refusal is in the backend\'s words, and shuts the button', /has 7000000 mW to sell/i.test(text(w)) && off(spot(w, 'go')), text(w).slice(-400)); w.close();
}
done();
