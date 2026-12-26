// ONE page per object (shell.js "A: object pages", kit.js trail/objTabs/objHead/objActs, dossier.js + objects.js):
// the @id route, Shell.open and the trail, the registry, the old addresses, and the acts of the player / planet /
// struct / fleet pages, each signing in place through its ticket. Fictional cast (scripts/console-fixtures/objects.js).
//
//   node scripts/harness-tests/sx-objects.test.mjs
// An act's button carries its charge after its verb (GUARD · 1): found by its verb.
import { boot, calls, settle, check, done, go } from './_sx.mjs';
import { $, extra, start, txt, page, trail, tabs, tab, acts, act, floats, tk, lit, press, pressIn, last, open, list, figs, typeIn } from './_objects.mjs';

let w;
// ── A2: the gaps the app review found ───────────────────────────────────────
w = await start();
// Your page, OVERVIEW: the title's next rung, Alpha and ore over 14 days, the Command Ship one press away.
await open(w, '#lab/history/@1-194', 500);
{
  const rung = $(w, '#workspace .sx-dossier-rung');
  check('A2 OVERVIEW: the title\'s next rung under it (a figure OF the next rung\'s)', !!rung && !!rung.dataset.rung && / OF /.test(rung.textContent.replace(/OF/, ' OF ')) && /OF/.test(txt(rung)), txt(rung));
  const box = $(w, '#workspace [data-chart="14 D"]');
  check('A2 …ALPHA AND ORE · 14 D: Alpha in a day as bars (a day not heard left blank), Alpha out, stored ore as a line', !!box && /LAST 14 DAYSALPHA IN/.test(txt(box)) && box.querySelectorAll('.sx-bars > i').length === 14 && box.querySelectorAll('.sx-bars > i[data-none]').length === 1
    && /ALPHA OUT/.test(txt(box)) && /STORED ORE412/.test(txt(box)) && !!box.querySelector('svg.sx-series'), txt(box));
  const cmd = $(w, '#workspace .pg-row[data-struct="5-1"]');
  check('A2 …STRUCTS: a ship is a door to its page', !!cmd && cmd.getAttribute('aria-label') === 'Open Command Ship 5-1', cmd && cmd.getAttribute('aria-label'));
  await press(w, cmd, 400);
  check('A2 …one press opens your Command Ship\'s page in place, one crumb more', w.location.hash === '#lab/history/@5-1' && /COMMAND SHIPSTRUCT · ONLINE/.test(txt(page(w))) && trail(w) === 'HISTORY▸MERIDIAN▸COMMAND SHIP', trail(w));
}
await open(w, '#lab/history/@1-88', 500);
check('A2 …a rival\'s page has no 14-day box (Alpha a day is kept for your own players only)', !$(w, '#workspace [data-chart="14 D"]'));
// POWER by name, a day's draw, when it runs short.
await open(w, '#lab/history/@1-194/power', 500);
check('A2 POWER: what comes in by name (the station\'s share by the station\'s name)', /COMES INNORTH RING SHARE25WOWN \+ SHARE25W/.test(txt(page(w))), txt(page(w)).slice(0, 700));
check('A2 …what goes out by name: your structs, then each allocation by where it goes (others\' allocations left out)', /GOES OUTYOUR STRUCTS4WELITES15WDRAW25W/.test(txt(page(w))) && !/NORTH RING9W/.test(txt(page(w))), txt(page(w)).slice(0, 700));
{
  const day = $(w, '#workspace [data-chart="DRAW"]');
  check('A2 …DRAW · 24 H: the line of own + structs\' load, the peak, RUNS SHORT NEVER', !!day && !!day.querySelector('svg.sx-series') && /24 H PEAK25WRUNS SHORTNEVER/.test(txt(day)) && JSON.stringify(last(w, 'terminal_chart_series').args.series.map(x => x.metric)) !== undefined, txt(day));
}
// The fleet page on a raid: the proof, the answer window, the raid's log.
await open(w, '#lab/history/@9-2917', 500);
check('A2 FLEET: RAID PROOF 62% (the raid clock against the median wait), DONE IN ~40 S, ANSWERS FOR ~22 S (a warning under a minute)', /RAID PROOF62%DONE IN~40 SANSWERS FOR~22 S/.test(txt(page(w))) && last(w, 'mcp_raid_race').args.planetId === '2-5127', txt(page(w)).slice(0, 600));
check('A2 …THE RAID: when it opened, kills each way, the last lines of the planet\'s log', /THE RAIDOPENED07:20KILLS1LOST1/.test(txt(page(w))) && /WATCH ON THE MAP/.test(txt(page(w))), txt($(w, '#workspace [data-sec="THE RAID"]')));
// A planet: the owner's power, mining left, ore stored over a week.
await open(w, '#lab/history/@2-223', 500);
check('A2 PLANET (yours): how much of its power is used, ore in the ground and about how many days of mining it holds', /100%Of its power used/.test(figs(w)) && /1\.24kgOre in the ground/.test(figs(w)) && /54DOf mining left/.test(figs(w)), figs(w));
check('A2 …the ore it held this week as a line, and the most', !!list(w, 'SLOTS').querySelector('svg.sx-series') && /MOST ORE IN 7 DAYS412/.test(txt(list(w, 'SLOTS'))), txt(list(w, 'SLOTS')));
await open(w, '#lab/history/@2-8840', 500);
check('A2 …a rival\'s planet: its power from the owner\'s own reading', /80%Of its power used/.test(figs(w)), figs(w));
// The struct page: every act's charge.
await open(w, '#lab/history/@5-2931', 500);
check('A2 STRUCT (#75): each act carries its charge on its button (REVEAL, FIRE, STOP GUARDING, SCRAP a build\'s charge); no CHARGE PER ACT card', /ACTIONSSTOP GUARDING · 1POWER OFFREVEAL · 1FIRE · 5SCRAP · 1/.test(txt(page(w))) && !/CHARGE PER ACT/.test(txt(page(w))), txt(page(w)).slice(-300));
// Your replicant's ORDERS: proof, power, ore over a week, SET BEHAVIOUR.
await open(w, '#lab/history/@1-2917/orders', 500);
check('A2 ORDERS (replicant): PROOF 62%, POWER x OF y, ORE · 7 D +312', /PROOF62%/.test(txt(page(w))) && /POWER61.0KWOF693.8KW/.test(txt(page(w))) && /ORE · 7 D\+312/.test(txt(page(w))), txt(page(w)).slice(0, 700));
check('A2 …ACTIONS (#63): mid-raid OPEN MAP leads, SET BEHAVIOUR, RECALL secondary (it ends the raid), OPEN THE FLEET, BUILD A HULL (shut: away), EXPLORE', acts(w).map(b => b.textContent).join() === 'OPEN MAP,SET BEHAVIOUR,RECALL,OPEN THE FLEET,BUILD A HULL,EXPLORE' && act(w, 'OPEN MAP').classList.contains('sui-mod-primary') && act(w, 'RECALL').classList.contains('sui-mod-secondary') && act(w, 'BUILD A HULL').getAttribute('aria-disabled') === 'true', acts(w).map(b => b.textContent).join());
await press(w, act(w, 'SET BEHAVIOUR'), 400);
check('A2 SET BEHAVIOUR: what it holds now, the others to pick, what changes', /SET BEHAVIOUR · VANTA-017/.test(txt(tk(w))) && /NOWRAIDER/.test(txt(tk(w))) && /PRODUCTIVE/.test(txt(tk(w))) && /BUILDSORE EXTRACTOR/.test(txt(tk(w))), txt(tk(w)));
await pressIn(w, tk(w), 'SET BEHAVIOUR', 600);
{
  const set = calls(w, 'mcp_config_set').filter(c => c.args.domain === 'profile').at(-1);
  check('A2 …signed as Armada assigns one: that replicant, that Behaviour', !!set && set.args.payload.action === 'assign' && set.args.payload.player === '1-2917' && set.args.payload.id === 'productive' && /SET TO PRODUCTIVE/.test(txt(tk(w))), txt(tk(w)));
  await pressIn(w, tk(w), 'DONE', 300);
}
await open(w, '#lab/history/@1-194/orders', 500);
check('A2 …your own ORDERS have no SET BEHAVIOUR (Behaviours are your replicants\')', !act(w, 'SET BEHAVIOUR'));
// IDENTITY: the portrait by its five layers.
await open(w, '#lab/history/@1-194/identity', 500);
check('A2 IDENTITY (yours): the name\'s rule, who may reset it (the guild\'s rename right by rank), the devices that play as you with the way to them', /OFFICERS MAY RESETRANK 1/.test(txt(page(w))) && /DEVICES2 PLAY AS YOUOPEN/.test(txt(page(w)))
  && [...w.document.querySelectorAll('#workspace a')].some(a => a.textContent === 'OPEN' && /#settings\/devices$/.test(a.getAttribute('href') || '')), txt(page(w)).slice(0, 600));
await open(w, '#lab/history/@1-2917/identity', 500);
{
  const layer = n => $(w, '#workspace [data-layer="' + n + '"]');
  check('A2 IDENTITY: the portrait by its five layers, each n OF the pieces there are, NOW beside NEW, SHUFFLE', ['head', 'neck', 'body', 'arms', 'background'].every(n => !!layer(n)) && /HEAD.*OF 87/.test(txt(layer('head'))) && layer('head').querySelector('input').value === '4'
    && /OF 6/.test(txt(layer('background'))) && /NOW/.test(txt($(w, '#workspace [data-sec="PORTRAIT"]'))) && /NEW/.test(txt($(w, '#workspace [data-sec="PORTRAIT"]'))) && /SHUFFLE/.test(txt($(w, '#workspace [data-sec="PORTRAIT"]'))));
  check('A2 …nothing changed yet: SAVE and UNDO shut with the reason', act(w, 'SAVE').getAttribute('aria-disabled') === 'true' && /SAVE, UNDO · NO CHANGES/.test(txt($(w, '#workspace .sx-dossier-acts'))));
  [...layer('head').querySelectorAll('button')].find(b => b.getAttribute('aria-label') === 'More').click(); await settle(w, 100);
  check('A2 …a layer stepped says CHANGED, and SAVE counts it', /CHANGED/.test(txt(layer('head'))) && !!act(w, 'SAVE · 1 CHANGE') && !act(w, 'SAVE · 1 CHANGE').hasAttribute('aria-disabled'));
  await press(w, act(w, 'SAVE · 1 CHANGE'), 400);
  check('A2 SAVE: its ticket, the portraits NOW → NEW, what the backend says moved', /SAVE THE PORTRAIT/.test(txt(tk(w))) && last(w, 'mcp_chain_act_preview').args.act === 'player_pfp_layers' && tk(w).querySelectorAll('.pp').length >= 2, txt(tk(w)));
  await pressIn(w, tk(w), 'SAVE', 400);
  check('A2 …signs PlayerUpdatePfpClientRenderAttributes for that player with the layers picked', JSON.stringify(last(w, 'mcp_chain_act_sign').args) === JSON.stringify({ act: 'player_pfp_layers', args: { player: '1-2917', attrs: '{"head":5,"neck":3,"body":20,"arms":7,"background":2}' }, reviewed: w.__RK__('player_pfp_layers') }), JSON.stringify(last(w, 'mcp_chain_act_sign').args));
  await pressIn(w, tk(w), 'DONE', 300);
  const before = layer('head').querySelector('input').value;
  await pressIn(w, $(w, '#workspace [data-sec="PORTRAIT"]'), 'SHUFFLE', 200);
  const moved = ['head', 'neck', 'body', 'arms', 'background'].map(n => Number(layer(n).querySelector('input').value));
  check('A2 SHUFFLE: every layer picked again within its own pieces', moved.every((v, i) => v >= 1 && v <= [87, 10, 57, 34, 6][i]) && /SAVE/.test(acts(w)[0].textContent), moved.join() + ' was ' + before);
  await press(w, act(w, 'UNDO'), 200);
  check('A2 UNDO: back to what the chain holds', layer('head').querySelector('input').value === '4' && act(w, 'SAVE').getAttribute('aria-disabled') === 'true');
}
// The GUILD tab, a guild-mate below you: rank change, rights as a set, RESET NAME, SEIZE.
await open(w, '#lab/history/@1-4410/guild', 500);
{
  const rank = $(w, '#workspace [data-sec="SET RANK"]');
  check('A2 GUILD: QUIET FOR, the guild token held with SEIZE, SET RANK with a rank to pick', /QUIET FOR/.test(txt(page(w))) && /HARB HELD1,240SEIZE/.test(txt(page(w))) && !!rank && !!rank.querySelector('.sui-input-stepper'), txt(page(w)).slice(0, 500));
  await typeIn(w, rank, 'New rank for GANNET-012', '5', 200);
  check('A2 …a rank picked says what it gains of the rights the guild gives by rank (and loses nothing here)', /LOSESNOTHING/.test(txt($(w, '#workspace [data-sec="SET RANK"]'))) && /GAINS BY RANKADMIT AND REMOVE · SPEND THE TREASURY · STAKE THE TREASURY · MINT HARB · JOIN RULES · ENTRY STATION/.test(txt($(w, '#workspace [data-sec="SET RANK"]'))) && /GAINS ON STATIONS/.test(txt($(w, '#workspace [data-sec="SET RANK"]'))) && !/MORE/.test(txt($(w, '#workspace [data-sec="SET RANK"]'))), txt($(w, '#workspace [data-sec="SET RANK"]')));
  await press(w, act(w, 'SET RANK'), 400);
  check('A2 …SET RANK opens its ticket at the rank picked', !!tk(w) && tk(w).querySelector('.sui-input-stepper input').value === '5' && last(w, 'mcp_member_preview').args.rank === 5, txt(tk(w)));
  await pressIn(w, tk(w), 'CANCEL', 200);
  const rights = () => $(w, '#workspace [data-sec="RIGHTS"]');
  await pressIn(w, rights(), '+ GIVE', 100);
  check('#66 a rank and a right both picked: only RANK AND RIGHTS signs them (no SET RANK, no SAVE RIGHTS beside it)', acts(w).map(b => b.textContent).join() === 'RANK AND RIGHTS,RESET NAME,REMOVE' && act(w, 'RANK AND RIGHTS').classList.contains('sui-mod-primary'), acts(w).map(b => b.textContent).join());
  await typeIn(w, $(w, '#workspace [data-sec="SET RANK"]'), 'New rank for GANNET-012', '96', 200);
  check('#66 …the rank put back: only SAVE RIGHTS', acts(w).map(b => b.textContent).join() === 'SAVE RIGHTS,RESET NAME,REMOVE', acts(w).map(b => b.textContent).join());
  check('A2 RIGHTS: + GIVE marks it GIVEN, the CHANGES line says so, SAVE RIGHTS opens', /ADMIT AND REMOVE—GIVENUNDO/.test(txt(rights())) && /CHANGES\+ ADMIT AND REMOVE/.test(txt(rights())) && !act(w, 'SAVE RIGHTS').hasAttribute('aria-disabled'), txt(rights()));
  await press(w, act(w, 'SAVE RIGHTS'), 400);
  check('A2 …one right given alone: its ticket, signed as a grant (PermissionGrantOnObject) of that right', /SAVE GANNET-012'S RIGHTS/.test(txt(tk(w))) && /GIVESADMIT AND REMOVE/.test(txt(tk(w))) && last(w, 'mcp_chain_act_preview').args.act === 'object_grant_rights', txt(tk(w)));
  await pressIn(w, tk(w), 'SAVE', 400);
  check('A2 …signs exactly that grant', JSON.stringify(last(w, 'mcp_chain_act_sign').args) === JSON.stringify({ act: 'object_grant_rights', args: { object: '0-1', player: '1-4410', permissions: String(1 << 9) }, reviewed: w.__RK__('object_grant_rights') }), JSON.stringify(last(w, 'mcp_chain_act_sign').args));
  await pressIn(w, tk(w), 'DONE', 400);
  check('A2 …once saved the changes are cleared (SAVE RIGHTS goes, SET RANK stands)', !act(w, 'SAVE RIGHTS') && !!act(w, 'SET RANK'), acts(w).map(b => b.textContent).join());
  const giveIn = label => { const r = [...rights().querySelectorAll('tr')].find(t => t.textContent.startsWith(label)); return [...r.querySelectorAll('a')].find(a => /GIVE|TAKE/.test(a.textContent)); };
  await press(w, giveIn('GIVE ITS POWER'), 100);
  await press(w, giveIn('MINT HARB'), 100);
  check('A2 …one given and one taken: CHANGES + GIVE ITS POWER − MINT HARB', /CHANGES\+ GIVE ITS POWER − MINT HARB/.test(txt(rights())), txt(rights()));
  await press(w, act(w, 'SAVE RIGHTS'), 400);
  check('A2 …its ticket says both and reads the backend\'s ONE act (the rights held, changed)', /GIVESGIVE ITS POWER/.test(txt(tk(w))) && /TAKESMINT/.test(txt(tk(w))) && last(w, 'mcp_chain_act_preview').args.act === 'object_rights_change', txt(tk(w)));
  await pressIn(w, tk(w), 'SAVE', 400);
  check('A2 …signs the change as one PermissionSetOnObject: what is given, what is taken', JSON.stringify(last(w, 'mcp_chain_act_sign').args) === JSON.stringify({ act: 'object_rights_change', args: { object: '0-1', player: '1-4410', give: String(1 << 8), take: String(1 << 13) }, reviewed: w.__RK__('object_rights_change') }), JSON.stringify(last(w, 'mcp_chain_act_sign').args));
  await pressIn(w, tk(w), 'DONE', 400);
  await press(w, act(w, 'RESET NAME'), 300);
  await typeIn(w, tk(w), 'New name', 'Gannet-13', 400);
  check('A2 RESET NAME: the ticket says who resets it, the rule answered as typed', /RESET GANNET-012'S NAME/.test(txt(tk(w))) && /THE GUILD SEESRESET BY YOU/.test(txt(tk(w))), txt(tk(w)));
  await pressIn(w, tk(w), 'RESET NAME', 400);
  check('A2 …signs PlayerUpdateName for the member (the backend signs by the guild\'s rename right)', JSON.stringify(last(w, 'mcp_chain_act_sign').args) === JSON.stringify({ act: 'player_rename', args: { player: '1-4410', name: 'Gannet-13' }, reviewed: w.__RK__('player_rename') }));
  await pressIn(w, tk(w), 'DONE', 400);
  await pressIn(w, $(w, '#workspace [data-sec="IN THE GUILD"]'), 'SEIZE', 400);
  check('A2 SEIZE: from whom, what they hold, burned for good', /SEIZE HARB/.test(txt(tk(w))) && /FROMGANNET-012 1-4410/.test(txt(tk(w))) && /HOLDS1,240 HARB/.test(txt(tk(w))), txt(tk(w)));
  await pressIn(w, tk(w), 'SEIZE', 400);
  check('A2 …signs the guild\'s confiscate-and-burn of the whole holding', JSON.stringify(last(w, 'mcp_chain_act_sign').args) === JSON.stringify({ act: 'guild_confiscate', args: { guild: '0-1', from: '1-4410', amount: '1240000000' }, reviewed: w.__RK__('guild_confiscate') }));
  await pressIn(w, tk(w), 'DONE', 300);
}
await open(w, '#lab/history/@1-194/guild', 500);
check('A2 …your own GUILD tab: your rights, read only; your one act is BUY A RANK (shut: the guild sells none)', /YOUR RIGHTS ON/.test(txt(page(w))) && acts(w).map(b => b.textContent).join() === 'BUY A RANK' && act(w, 'BUY A RANK').getAttribute('aria-disabled') === 'true'
  && /BUY A RANK · NOT SOLD/.test(txt($(w, '#workspace .sx-dossier-acts'))) && ![...w.document.querySelectorAll('#workspace [data-sec="RIGHTS"] a')].some(a => /GIVE|TAKE/.test(a.textContent)), txt($(w, '#workspace .sx-dossier-acts')));
// A refusal from the backend is said in its words.
{
  const r = await start('#lab/history', { mcp_chain_act_preview: a => ({ ok: false, act: a.act, rows: [], problems: ['nobody you hold can sign this'], warnings: [], review_key: 'f'.repeat(64) }) });
  await open(r, '#lab/history/@1-4410/guild', 500);
  await pressIn(r, r.document.querySelector('#workspace [data-sec="RIGHTS"]'), '+ GIVE', 100);
  await press(r, act(r, 'SAVE RIGHTS'), 400);
  check('A2 a refusal from the signer is shown in its own words, nothing to press', /NOBODY YOU HOLD CAN SIGN THIS/.test(txt(tk(r))) && ![...tk(r).querySelectorAll('a')].some(a => a.textContent === 'SAVE'), txt(tk(r)));
}
// ── A3: the GUILD tab holds everything the Guild room's member pages held ─────
{
  const g = await start();
  const sec = name => g.document.querySelector('#workspace [data-sec="' + name + '"]');
  const actLine = () => txt($(g, '#workspace .sx-dossier-acts'));
  const rowOf = label => [...sec('RIGHTS').querySelectorAll('tr')].find(t => t.textContent.startsWith(label));
  const linkIn = (label, re) => [...rowOf(label).querySelectorAll('a')].find(a => re.test(a.textContent));
  await open(g, '#lab/history/@1-4410/guild', 600);
  check('A3 GANNET: POWER from the roster (POWERED · SPARE), HOME planet and fleet, the raid on their planet (RAIDED BY · FLEET · SEEN)', /STATEPOWEREDSPARE4W/.test(txt(sec('POWER'))) && /PLANETVOSSA PRIMEFLEETTHEIR FLEET/.test(txt(sec('HOME')))
    && /RAIDED BYKESTRELFLEETKESTREL FLEETSEEN2 MIN AGO/.test(txt(sec('UNDER ATTACK'))), txt(page(g)).slice(0, 700));
  check('A3 …the LADDER they reach by rank: POST A RALLY yes (rank 100 and better), DIRECT THE CLUSTER and PUBLISH A PLAN no', /POST A RALLYYES · RANK 1 TO 100DIRECT THE CLUSTERNO · RANK 1 TO 3PUBLISH A PLANNO · RANK 1 TO 3/.test(txt(sec('LADDER'))), txt(sec('LADDER')));
  check('A3 …their rights on each of the guild\'s stations, by rank and by name; TAKE BACK where they hold one by name', /OH ENTRY—CONNECTTAKE BACK/.test(txt(sec('STATIONS'))) && /OH ELITES——/.test(txt(sec('STATIONS'))), txt(sec('STATIONS')));
  check('A3 …no OWNER or ADMIN badge on a plain member', !$(g, '#workspace [data-badge]'));
  check('the heading says the power the tab says: one answer', !/POWER NOT READ/.test(txt(page(g))), txt(page(g)).slice(0, 200));
  await pressIn(g, sec('HOME'), 'THEIR FLEET', 400);
  check('A3 HOME ▸ their fleet opens its page in place', /\/@1-4410\/guild\/@9-4410$|\/@9-4410$/.test(g.location.hash) && !floats(g).length, g.location.hash);
  g.history.back(); await settle(g, 600);
  let mapped = null; const map0 = g.Shell.map; g.Shell.map = id => { mapped = id; return null; };
  await pressIn(g, sec('UNDER ATTACK'), 'WATCH', 200);
  check('A3 WATCH opens the map on their planet', mapped === '2-5512', String(mapped) + ' ' + g.location.hash);
  g.Shell.map = map0;
  await pressIn(g, sec('UNDER ATTACK'), 'RALLY', 400);
  check('A3 RALLY: its ticket in place: about whom, raided by, what to call for, who hears it, nothing signed on the chain', /RALLY THE GUILD/.test(txt(tk(g))) && /RAIDED BYKESTREL 1-88/.test(txt(tk(g))) && /RAID THEIR HOME/.test(txt(tk(g)))
    && /WHO HEARSGUILD ROOM · 5,078/.test(txt(tk(g))) && /SIGNSNOTHING · A GUILD MESSAGE/.test(txt(tk(g))), txt(tk(g)));
  await pressIn(g, tk(g), 'POST RALLY', 500);
  { const a = (last(g, 'matrix_rally_post') || {}).args || {};
    check('A3 …posts the rally for that raid to the guild room', a.guild_id === '0-1' && a.planet === '2-5512' && a.member === '1-4410' && a.attacker === '1-88' && a.fleet === '9-88' && a.home === '2-8840' && JSON.stringify(a.asks) === '["raid","watch"]' && a.direct === false, JSON.stringify(a)); }
  await pressIn(g, tk(g), 'DONE', 300);
  // SET RANK: the ladder and the stations weighed, whom they may remove.
  await typeIn(g, sec('SET RANK'), 'New rank for GANNET-012', '101', 300);
  check('A3 SET RANK: a worse rank weighs the ladder too (101 LOSES POST A RALLY); MAY REMOVE NOBODY', /LOSES LADDERPOST A RALLY/.test(txt(sec('SET RANK'))) && /MAY REMOVENOBODY/.test(txt(sec('SET RANK'))), txt(sec('SET RANK')));
  await typeIn(g, sec('SET RANK'), 'New rank for GANNET-012', '5', 300);
  check('A3 …rank 5 (#67): what it GAINS, the whole list by group (BY RANK, ON STATIONS), never "+N MORE"; MAY REMOVE RANK 6 AND WORSE; STAND DOWN beside it', /GAINS BY RANKADMIT AND REMOVE/.test(txt(sec('SET RANK'))) && /GAINS ON STATIONSCONNECT · OH ENTRY · GIVE POWER · OH ENTRY · CONNECT · OH ELITES/.test(txt(sec('SET RANK'))) && !/MORE/.test(txt(sec('SET RANK'))) && /MAY REMOVERANK 6 AND WORSE/.test(txt(sec('SET RANK'))) && /STAND DOWN/.test(txt(sec('SET RANK'))), txt(sec('SET RANK')));
  await press(g, act(g, 'SET RANK'), 500);
  check('A3 SET RANK\'s ticket: the rank alone (the rights they hold now carried), what it loses and gains, signed by whom the backend names', /SIGNED BYMERIDIAN/.test(txt(tk(g))) && /GAINS BY RANKADMIT AND REMOVE · SPEND THE TREASURY · STAKE THE TREASURY · MINT HARB · JOIN RULES · ENTRY STATIONGAINS ON STATIONS/.test(txt(tk(g)))
    && last(g, 'mcp_member_preview').args.rank === 5 && JSON.stringify(last(g, 'mcp_member_preview').args.rights) === '[]', txt(tk(g)));
  await pressIn(g, tk(g), 'SET RANK', 500);
  check('A3 …signs ONE member act: the rank, the rights as they are, exactly the messages read', JSON.stringify(last(g, 'mcp_member_set').args) === JSON.stringify({ guild: '0-1', player: '1-4410', rank: 5, rights: [], reviewed: [{ message: 'MsgPlayerUpdateGuildRank', payload: { playerId: '1-4410', guildRank: '5', guildId: '0-1' } }] }), JSON.stringify(last(g, 'mcp_member_set').args));
  await pressIn(g, tk(g), 'DONE', 500);
  // Rank AND rights in one act.
  await typeIn(g, sec('SET RANK'), 'New rank for GANNET-012', '5', 300);
  await press(g, linkIn('ADMIT AND REMOVE', /GIVE/), 150);
  check('A3 a rank AND a right picked (#66): RANK AND RIGHTS alone signs both', acts(g).map(b => b.textContent).join() === 'RANK AND RIGHTS,RESET NAME,REMOVE' && !act(g, 'RANK AND RIGHTS').hasAttribute('aria-disabled'), actLine());
  await press(g, act(g, 'RANK AND RIGHTS'), 500);
  check('A3 …its ticket: RANK 96 → 5 and GIVES MEMBERS, in one', /RANK96 → 5/.test(txt(tk(g))) && /GIVESMEMBERS/.test(txt(tk(g))) && last(g, 'mcp_member_preview').args.rank === 5 && JSON.stringify(last(g, 'mcp_member_preview').args.rights) === '["members"]', txt(tk(g)));
  check('A3 …and the complete account SET RANK shows (#67): what the new rank LOSES or GAINS, group by group', /(LOSES|GAINS) (BY RANK|ON STATIONS|LADDER)|LOSESNOTHING|GAINSNOTHING/.test(txt(tk(g))) || /(LOSES|GAINS)(BY RANK|ON STATIONS|LADDER)/.test(txt(tk(g))), txt(tk(g)));
  await pressIn(g, tk(g), 'SET', 500);
  { const a = last(g, 'mcp_member_set').args;
    check('A3 …signed as ONE act: rank 5 and MEMBERS, the two messages read', a.rank === 5 && JSON.stringify(a.rights) === '["members"]' && a.reviewed.length === 2 && a.reviewed[1].message === 'MsgPermissionGrantOnObject', JSON.stringify(a)); }
  await pressIn(g, tk(g), 'DONE', 500);
  check('A3 …once set, nothing is left picked (SET RANK alone)', !act(g, 'RANK AND RIGHTS') && !act(g, 'SAVE RIGHTS') && !!act(g, 'SET RANK'), actLine());
  await typeIn(g, sec('SET RANK'), 'New rank for GANNET-012', '5', 300);
  await press(g, linkIn('STAKE THE TREASURY', /GIVE/), 150);
  check('A3 …a right no invitation word holds whole: not one act, so SET RANK and SAVE RIGHTS each sign their own (no RANK AND RIGHTS)', !act(g, 'RANK AND RIGHTS') && !act(g, 'SET RANK').hasAttribute('aria-disabled') && !act(g, 'SAVE RIGHTS').hasAttribute('aria-disabled'), actLine());
  await press(g, linkIn('STAKE THE TREASURY', /UNDO/), 150);
  // ADMIN warns that it can change the owner.
  await press(g, linkIn('ADMIN', /GIVE/), 150);
  check('A3 ADMIN given: ADMIN CAN CHANGE THE OWNER under the rights', /ADMIN CAN CHANGE THE OWNER/.test(txt(sec('RIGHTS'))), txt(sec('RIGHTS')));
  await press(g, act(g, 'RANK AND RIGHTS'), 500);
  check('A3 …and on the one act\'s ticket', /GIVESADMIN/.test(txt(tk(g))) && /ADMIN CAN CHANGE THE OWNER/.test(txt(tk(g))), txt(tk(g)));
  await pressIn(g, tk(g), 'CANCEL', 200);
  await typeIn(g, sec('SET RANK'), 'New rank for GANNET-012', '96', 300);
  await press(g, act(g, 'SAVE RIGHTS'), 500);
  check('A3 …and on SAVE RIGHTS\' ticket', /ADMIN CAN CHANGE THE OWNER/.test(txt(tk(g))), txt(tk(g)));
  await pressIn(g, tk(g), 'CANCEL', 200);
  await press(g, linkIn('ADMIN', /UNDO/), 150);
  // STAND DOWN: the entry rank, no rights, one act.
  await pressIn(g, sec('SET RANK'), 'STAND DOWN', 500);
  check('A3 STAND DOWN: its ticket, rank to the entry rank and the rights taken back, in one', /STAND DOWN/.test(txt(tk(g))) && /RANK96 → 101/.test(txt(tk(g))) && /TAKES BACKMEMBERS/.test(txt(tk(g))), txt(tk(g)));
  await pressIn(g, tk(g), 'STAND DOWN', 500);
  check('A3 …signs rank 101 and no rights', last(g, 'mcp_member_set').args.rank === 101 && JSON.stringify(last(g, 'mcp_member_set').args.rights) === '[]', JSON.stringify(last(g, 'mcp_member_set').args));
  await pressIn(g, tk(g), 'DONE', 500);
  // TAKE BACK on one station.
  await pressIn(g, sec('STATIONS'), 'TAKE BACK', 500);
  check('A3 TAKE BACK on OH ENTRY: its ticket names the station, the player and what they lose', /TAKE BACK ON OH ENTRY/.test(txt(tk(g))) && /PLAYERGANNET-012 1-4410/.test(txt(tk(g))) && /LOSESCONNECT/.test(txt(tk(g))), txt(tk(g)));
  await pressIn(g, tk(g), 'TAKE BACK', 500);
  check('A3 …signs access.rs\'s change: CONNECT by name on 4-3 taken back, against its preview', JSON.stringify(last(g, 'mcp_access_set').args) === JSON.stringify({ changes: [{ kind: 'name', object: '4-3', player: '1-4410', right: 'connect', on: false }], reviewed: 'd'.repeat(64) }), JSON.stringify(last(g, 'mcp_access_set').args));
  await pressIn(g, tk(g), 'DONE', 400);
  // A guild a founder account of yours owns: North Ring 0-16, QUILL.
  await open(g, '#lab/history/@1-5130/guild', 700);
  check('A3 FOUNDER: QUILL of North Ring (your founder ASHFALL OPS owns it): the GUILD tab is open and says who signs', !tab(g, 'GUILD').classList.contains('sx-shut') && /IN NORTH RINGSIGNS ASASHFALL OPS/.test(txt(sec('IN THE GUILD'))), txt(page(g)).slice(0, 500));
  check('A3 …SHORT OF POWER · SHORT BY; their station rights on NR ENTRY; Z: North Ring\'s LADDER read as the founder (rank 101 reaches none of it); no raid', /STATESHORT OF POWERSHORT BY2W/.test(txt(sec('POWER'))) && /NR ENTRYCONNECTCONNECT · GIVE POWERTAKE BACK/.test(txt(sec('STATIONS')))
    && /POST A RALLYNO · RANK 1 TO 50DIRECT THE CLUSTERNO · RANK 1PUBLISH A PLANNO · RANK 1/.test(txt(sec('LADDER'))) && last(g, 'mcp_guild_command').args.guild === '0-16' && !sec('UNDER ATTACK'), txt(page(g)).slice(0, 900));
  check('A3 …SET RANK as the founder; CHANGE THE OWNER is a door (the founder owns it)', /SET RANK · AS ASHFALL OPS/.test(txt(sec('SET RANK'))) && /CHANGE THE OWNER/.test(txt(sec('IN THE GUILD'))), txt(sec('IN THE GUILD')));
  await typeIn(g, sec('SET RANK'), 'New rank for QUILL', '50', 300);
  await press(g, act(g, 'SET RANK'), 500);
  check('A3 …SET RANK reads North Ring, their MEMBERS carried, signed by the founder', last(g, 'mcp_member_preview').args.guild === '0-16' && last(g, 'mcp_member_preview').args.rank === 50 && JSON.stringify(last(g, 'mcp_member_preview').args.rights) === '["members"]' && /SIGNED BYASHFALL-OPS/.test(txt(tk(g))), txt(tk(g)));
  await pressIn(g, tk(g), 'SET RANK', 500);
  check('A3 …and signs that one act', JSON.stringify(last(g, 'mcp_member_set').args) === JSON.stringify({ guild: '0-16', player: '1-5130', rank: 50, rights: ['members'], reviewed: [{ message: 'MsgPlayerUpdateGuildRank', payload: { playerId: '1-5130', guildRank: '50', guildId: '0-16' } }] }), JSON.stringify(last(g, 'mcp_member_set').args));
  await pressIn(g, tk(g), 'DONE', 500);
  await press(g, act(g, 'REMOVE'), 500);
  // Z: the founder's REMOVE takes back MEMBERS in the same signature; what it may not take (NR ENTRY · PLAY) stays.
  check('Z FOUNDER REMOVE: TAKE BACK THEIR 1 RIGHT TOO; NORTH RING MEMBERSHIP taken back, NR ENTRY PLAY kept; signed by the founder', /TAKE BACK THEIR 1 RIGHT TOO/.test(txt(tk(g))) && /TAKEN BACK · NORTH RING · 0-16: MEMBERSHIP/.test(txt(tk(g))) && /KEPT · NR ENTRY · 4-160: PLAY/.test(txt(tk(g))) && /ASHFALL OPS · 1-5124/.test(txt(tk(g))), txt(tk(g)));
  tk(g).querySelector('[data-take-back="rights"] input').click(); await settle(g, 100);
  await pressIn(g, tk(g), 'REMOVE', 500);
  check('A3 …the box cleared, REMOVE is the guild\'s own kick, read as the founder', JSON.stringify(last(g, 'terminal_guild_admin_preview').args) === JSON.stringify({ guildId: '0-16', action: 'kick', args: { player: '1-5130' }, signer: '1-5124' }), txt(tk(g)));
  check('A3 …signed as the founder', JSON.stringify(last(g, 'terminal_guild_admin').args) === JSON.stringify({ guildId: '0-16', action: 'kick', args: { player: '1-5130' }, signer: '1-5124' }), JSON.stringify((last(g, 'terminal_guild_admin') || {}).args));
  await pressIn(g, tk(g), 'DONE', 500);
  await pressIn(g, sec('IN THE GUILD'), 'CHANGE THE OWNER', 600);
  check('A3 CHANGE THE OWNER opens the owner ticket in place: whose account, to whom, what goes with the guild', /CHANGE THE OWNER/.test(txt(tk(g))) && /TOQUILL 1-5130/.test(txt(tk(g)))
    && JSON.stringify(last(g, 'mcp_owner_preview').args) === JSON.stringify({ guild: '0-16', player: '1-5130', holder: '1-5130', stay: true }), txt(tk(g)));
  { const f = tk(g).querySelector('input'); f.value = 'North Ring'; f.dispatchEvent(new g.Event('input')); await settle(g, 200); }
  await pressIn(g, tk(g), 'CHANGE THE OWNER', 500);
  check('A3 …the name typed, it signs the owner change', (last(g, 'mcp_owner_sign') || { args: {} }).args.typed === 'North Ring' && last(g, 'mcp_owner_sign').args.player === '1-5130', JSON.stringify((last(g, 'mcp_owner_sign') || {}).args));
  await pressIn(g, tk(g), 'DONE', 400);
  await open(g, '#lab/history/@1-12/guild', 500);
  check('A3 the owner: OWNER badge, no CHANGE THE OWNER door, REMOVE shut', !!$(g, '#workspace [data-badge="owner"]') && !/CHANGE THE OWNER/.test(txt(sec('IN THE GUILD'))) && act(g, 'REMOVE').getAttribute('aria-disabled') === 'true', txt(sec('IN THE GUILD')));
  await open(g, '#lab/history/@1-88/guild', 400);
  check('A3 a player in a guild none of yours is in: GUILD stays shut', tab(g, 'GUILD').classList.contains('sx-shut'));
  // BUY A RANK, yours, when the guild sells ranks.
  const acc0 = g.__FIX__.mcp_access; g.__FIX__.mcp_access = a => Object.assign(acc0(a), { sold_to: 50 });
  await open(g, '#lab/history/@1-194/guild', 600);
  check('A3 your own GUILD tab: the ADMIN badge, BUY A RANK open when the guild sells ranks', !!$(g, '#workspace [data-badge="admin"]') && !!act(g, 'BUY A RANK') && !act(g, 'BUY A RANK').hasAttribute('aria-disabled'), actLine());
  await press(g, act(g, 'BUY A RANK'), 500);
  check('A3 …its ticket reads the price for the rank picked: one better than yours is not sold, said in the backend\'s words', /BUY A RANK/.test(txt(tk(g))) && /RANK 3 IS NOT FOR SALE/.test(txt(tk(g))) && last(g, 'terminal_rank_quote').args.targetRank === 3, txt(tk(g)));
  await typeIn(g, tk(g), 'Target rank', '60', 400);
  check('A3 …rank 60: PRICE 25 HARB, what you hold', /PRICE25 HARB/.test(txt(tk(g))) && /YOU HOLD4,200 HARB/.test(txt(tk(g))), txt(tk(g)));
  await pressIn(g, tk(g), 'BUY', 500);
  check('A3 …buys it at that price', JSON.stringify(last(g, 'terminal_rank_purchase').args) === JSON.stringify({ guildId: '0-1', targetRank: 60, maxPrice: '25000000' }), JSON.stringify((last(g, 'terminal_rank_purchase') || {}).args));
  await pressIn(g, tk(g), 'DONE', 300);
}
// A3: a refusal from the member act is shown in the backend's words, and nothing is signed.
{
  const r = await start('#lab/history', { mcp_member_preview: a => ({ ok: false, problems: ['a rank or a right needs Admin'], guild: a.guild, guild_name: 'Outer Harbour', player: a.player, name: 'Gannet-012', signer: '1-194', signer_label: 'Meridian', rank_now: 96, rank: a.rank, rights_now: [], rights: [], entry_rank: 101, messages: [], stations: [] }) });
  await open(r, '#lab/history/@1-4410/guild', 600);
  await typeIn(r, r.document.querySelector('#workspace [data-sec="SET RANK"]'), 'New rank for GANNET-012', '5', 300);
  await press(r, act(r, 'SET RANK'), 500);
  check('A3 a refusal of the rank act is said in the ticket in the backend\'s words', /A RANK OR A RIGHT NEEDS ADMIN/.test(txt(tk(r))), txt(tk(r)));
  await pressIn(r, tk(r), 'SET RANK', 400);
  check('A3 …pressing the verb signs nothing and says why', !calls(r, 'mcp_member_set').length && /NEEDS ADMIN/i.test(txt(tk(r))), txt(tk(r)));
}
// ── A rival's SHUT planet: its Command Ship is home, so the raid is a siege; Targets has the odds ─────────
{
  const s1 = await boot({ hash: '#lab/history', rooms: ['war', 'sim', 'intel', 'armada'], fixtures: ['armada', 'shared', 'intel', 'objects'], extra });
  await open(s1, '#lab/history/@2-8851', 400);
  check('AS: a rival\'s planet whose Command Ship is home is PLANET · SHUT', /PLANET · SHUT/.test(txt($(s1, '#workspace .sx-dossier-hero'))), txt($(s1, '#workspace .sx-dossier-hero')).slice(0, 200));
  check('…who you could send stands beside what is there; nothing is signed by opening it', !!list(s1, 'WHO TO SEND') && !!list(s1, 'STRUCTS') && !calls(s1, 'mcp_ticket_sign').length, txt(page(s1)).slice(0, 400));
}
// The merged harness serves object pages (scripts/console-fixtures/_merge.js: objects answers on an @ address).
{
  const m = await boot({ hash: '#armada/roster', rooms: ['war', 'armada', 'energy', 'assets', 'guild', 'work', 'intel', 'sim', 'system', 'messages'], extra, merged: true,
    fixtures: ['shared', 'armada', 'energy', 'assets', 'guild', 'work', 'intel', 'sim', 'system', 'messages', 'objects'] });
  await go(m, '#armada/roster/@5-1'); await settle(m, 500);
  check('A2 the merged page draws an object page from the objects sample (a struct, not NOT ON THE CHAIN)', /COMMAND SHIPSTRUCT · ONLINE/.test(txt(page(m))) && !/NOT ON THE CHAIN/.test(txt(page(m))), txt(page(m)).slice(0, 200));
}

done();
