// Guild's seven rooms, the guild's own page and every old address, on sample data. Signing is sx-guild-acts and sx-depot.
import { at, room, all, check, done, spot, $, $$, tap, press, off, last, calls, wait, refuse, ticket } from './_guild.mjs';

await all(
  async () => {
    const w = await at('#guild'); const t = room(w);
    check('the bare address opens Rivalry on the rival fought most', /RIVALRY/i.test(t) && /ORBITAL HYDRO.*−498g.*CINDER WORKS/.test(t), t.slice(0, 200));
    check('both sides of the 14 days are counted: ore, ships, building undone', /1\.91kgwe took/.test(t) && /2\.41kgthey took/.test(t) && /7hof building we undid/.test(t));
    check('who fought, by side', !!spot(w, 'p1-907') && !!spot(w, 'p1-2788'));
    check('an open rally can be answered, a raided member with none can have one called', !!spot(w, 'in$r1') && !!spot(w, 'call1-1560'));
    check('the war plan, the Cluster’s order and comparing guilds keep their ways in', !!spot(w, 'plan') && !!spot(w, 'priority') && !!spot(w, 'compare'));
    check('the seven tabs', $$(w, '.sui-screen-nav-item').map(x => x.textContent.trim()).join().includes('RIVALRY,MEMBERS,RIGHTS,BANK,DEPOT,RUN,JOIN'), $$(w, '.sui-screen-nav-item').map(x => x.textContent).join());
    await tap(w, 'g0-9'); check('another guild puts it opposite yours', /DOCKSIDE/.test(room(w).slice(0, 160)), room(w).slice(0, 160));
  },
  async () => {
    const w = await at('#guild/members'); const t = room(w);
    check('members: how many, how many have power, raided', /12members/.test(t) && /10have power/.test(t) && /2raided now/.test(t));
    check('members: who is without power, by station, with the way to help', /ENTRY STATION1 dark/.test(t) && !!spot(w, 'send4-9'));
    check('members: one with no reading shows dashes, never zero', /PELL————/.test(t));
    check('members: short of power says by how much', /BRINE101Short 3W/.test(t));
    await tap(w, 'fdark'); check('members: DARK leaves the one in the dark', !!spot(w, 'm1-3310') && !spot(w, 'm1-12'), room(w).slice(-500));
    await tap(w, 'fall'); await tap(w, 'm1-61'); check('members: a member’s rank and removal stay shut for one you do not outrank', off([...$$(w, '#workspace a')].find(x => x.textContent.trim() === 'REMOVE')));
  },
  async () => {
    const w = await at('#guild/rights'); const t = room(w);
    check('rights: ranks across, what each may do down', /Rank112-536-5011All5,063/.test(t) && /Admit and remove4/.test(t), t.slice(0, 400));
    check('rights: nothing to save until something moves', off([...$$(w, '#workspace a')].find(x => x.textContent.trim() === 'SAVE')));
    await tap(w, 'mint2'); check('rights: a moved right is counted and can be let go', /1 change not saved/.test(room(w)) && calls(w, 'mcp_access_set').length === 0);
    await press(w, 'DISCARD'); check('rights: DISCARD puts it back', !/not saved/.test(room(w)));
  },
  async () => {
    const w = await at('#guild/bank'); const t = room(w);
    check('bank: what a token is worth, what stands behind it, how many there are', /68mgeach Hydro/.test(t) && /8\.20kgbehind it/.test(t) && /120,000minted/.test(t));
    check('bank: burned says one minus, not two', /−120/.test(t) && !/−−/.test(t));
    check('bank: holders with their share; the treasury and you cannot be seized', /THE TREASURY88,00073%/.test(t) && !/THE TREASURY88,00073%SEIZE/.test(t) && !/MERIDIAN4,2003\.5%SEIZE/.test(t));
  },
  async () => {
    const w = await at('#guild/run'); const t = room(w);
    check('run: every guild you own or serve in, and who signs for each', /ORBITAL HYDROSigns as you/.test(t) && /NORTH RINGSigns as Ashfall Ops/.test(t) && !!spot(w, 'g0-22'));
    check('run: a guild not read shows dashes', /NORTH RINGSigns as Ashfall Ops—members—treasury/.test(t));
    check('run: who is at the door', !!spot(w, 'in1-5102') && !!spot(w, 'no1-5140'));
    for (const p of ['money', 'identity', 'owner']) { await tap(w, 'panel' + p); check('run: ' + p + ' opens', room(w).length > 400 && $$(w, '#workspace input').length > 0 || p === 'owner'); }
  },
  async () => {
    const w = await at('#guild/join'); const t = room(w);
    check('join: invitations first, then the guilds you could join, and how', /INVITED/.test(t) && /CINDER WORKSYou asked/.test(t) && /NORTH RINGAsk to join/.test(t), t.slice(0, 500));
    check('join: what it costs to leave stands beside it', /YOU LEAVEORBITAL HYDRO/.test(t));
  },
  async () => {
    const w = await at('#guild/rivalry/@0-7'); const t = room(w);
    check('guild page: how big, what it has', /TIDEWRIGHT/.test(t) && /1,204Members/.test(t) && /250KWPower/.test(t) && /40kgAlpha infused/.test(t), t.slice(0, 400));
    check('guild page: what joining changes', /Your rank3 → 101/.test(t) && /You leave Orbital Hydro/i.test(t));
    check('guild page: its depot, token and entry station each lead on', /ITS DEPOT/.test(t) && /TW ENTRY/.test(t) && /TIDEOne is 25mg/.test(t));
    const m = await at('#guild/rivalry/@0-12/between-us'); check('guild page: between us', /US AGAINST THEM/.test(room(m)) && /1\.91kg2\.41kg/.test(room(m)) && /KESTREL6 raids/.test(room(m)), room(m).slice(-400));
    const y = await at('#guild/rivalry/@0-1'); check('guild page: yours leads to its rooms and offers no way to join it', /YOUR GUILD/.test(room(y)) && !/IF YOU JOIN/.test(room(y)));
  },
  async () => {
    const olds = { '#guild/command': '#guild/rivalry', '#guild/token': '#guild/bank', '#guild/access': '#guild/rights', '#guild/access/0-16': '#guild/rights/0-16', '#guild/inbox': /^#guild\/join/, '#guild/inbox/code': '#guild/join/code', '#guild/command/founders': '#guild/run', '#guild/command/found': '#guild/run/found', '#guild/command/settings/money': '#guild/run/mine/money', '#guild/command/settings/grants': '#guild/rights', '#guild/command/hangar': '#guild/depot', '#guild/token/buy': '#guild/bank/buy', '#guild/0-7': '#guild/rivalry/@0-7' };
    await all(...Object.entries(olds).map(([h, to]) => async () => { const w = await at(h); check('old address ' + h, (to instanceof RegExp ? to.test(w.location.hash) : w.location.hash === to) && !/NO SUCH SCREEN|Unavailable/.test(room(w)), w.location.hash); }));
    await all(...['#guild/command/plan', '#guild/command/priority', '#guild/command/rally/$r1', '#guild/diplomacy'].map(h => async () => { const w = await at(h); check('kept page ' + h, room(w).length > 200 && !/NO SUCH SCREEN|could not|is not defined|not a function/i.test(room(w)), room(w).slice(0, 200)); }));
  },
  async () => {
    const w = await at('#guild/rivalry', { mcp_diplomacy: refuse('Guild server unreachable') });
    check('a failed reading says so, and is never a row of zeros', /unreachable/i.test(room(w)) && !/0gwe took/.test(room(w)), room(w).slice(0, 300));
    const n = await at('#guild/rivalry', { desktop_account_context: { player_id: '1-194', name: 'Meridian', guild_id: null }, terminal_guild_admin_overview: refuse('You are not in a guild.') });
    /* The record's `lost` and `destroyed` are ships; only `landed`, `repelled` and `defeated` are raids. */
    const m = (kind, side, count) => ({ kind, side, count, ours: '1-1', theirs: '1-2' }), q = w.ConsoleGuild.sides({ marks: [m('lost', 'on', 7), m('destroyed', 'by', 5), m('landed', 'by', 2), m('repelled', 'on', 3), m('landed', 'on', 1), m('defeated', 'by', 4)] }), us = q.us[0], them = q.them[0];
    check('a ship we lost is their kill, never a raid they won', us.won === 5 && us.lost === 5 && us.ships === 5 && them.won === 5 && them.lost === 5 && them.ships === 7, JSON.stringify(q));
    check('with no guild it says so and shows the way in', /JOIN|FOUND/.test(room(n)) && !/undefined|null/.test(room(n)), room(n).slice(0, 300));
  },
);
done();
