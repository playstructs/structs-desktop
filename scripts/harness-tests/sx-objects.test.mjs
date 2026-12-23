// ONE page per object (shell.js "A: object pages", kit.js trail/objTabs/objHead/objActs, dossier.js + objects.js):
// the @id route, Shell.open and the trail, the registry, the old addresses, and the acts of the player / planet /
// struct / fleet pages, each signing in place through its ticket. Fictional cast (scripts/console-fixtures/objects.js).
//
//   node scripts/harness-tests/sx-objects.test.mjs
// An act's button carries its charge after its verb (GUARD · 1): found by its verb.
import { boot, calls, settle, check, done, go } from './_sx.mjs';
import { $, extra, start, txt, page, trail, tabs, tab, acts, act, floats, tk, lit, press, pressIn, last, open, list, figs, typeIn } from './_objects.mjs';

// ── The route, Shell.open, the trail ─────────────────────────────────────────
let w = await start();
w.Shell.open('1-88'); await settle(w, 300);
check('Shell.open opens the page where you are: the address keeps the room screen and adds @id', w.location.hash === '#lab/history/@1-88' && !!page(w) && !floats(w).length, w.location.hash);
check('…the rail and the sub-tab stay lit (Intel ▸ History)', lit(w) === 'HISTORY' && $(w, '.sx-rail-item[aria-current="page"]').dataset.room === 'lab');
check('…the head line is the trail: HISTORY ▸ KESTREL (named once read)', trail(w) === 'HISTORY▸KESTREL', trail(w));
check('…the crumbs live in history.state', JSON.stringify(w.history.state.sxTrail) === JSON.stringify([{ id: '1-88', label: 'Kestrel' }]) && w.history.state.sxBase === '#lab/history');
check('…the page is drawn with the kit\'s pieces: the trail, the object\'s tabs', !!$(w, '#workspace nav.sx-trail[aria-label="Trail"]') && !!$(w, '#workspace .sx-objtabs[role="tablist"]'));
check('Intel has no DOSSIER tab any more', ![...w.document.querySelectorAll('#sx-main .sui-screen-nav-item')].some(a => a.textContent === 'DOSSIER'));
{
  const planet = [...w.document.querySelectorAll('#workspace .pg-links a')].find(a => /KORRIN II/.test(a.textContent));
  await press(w, planet, 300);
  check('a name on the page opens that object\'s page in place, one crumb more', w.location.hash === '#lab/history/@2-8840' && trail(w) === 'HISTORY▸KESTREL▸KORRIN II', trail(w) + ' ' + w.location.hash);
  const crumb = [...w.document.querySelectorAll('#workspace .sx-trail a.sx-trail-crumb')].find(a => a.textContent === 'KESTREL');
  await press(w, crumb, 300);
  check('a crumb pressed goes back to that object and cuts the trail there', w.location.hash === '#lab/history/@1-88' && trail(w) === 'HISTORY▸KESTREL', trail(w));
  await press(w, [...w.document.querySelectorAll('#workspace .pg-links a')].find(a => /KORRIN II/.test(a.textContent)), 300);
  await press(w, $(w, '#workspace .sx-trail-back'), 300);
  check('the chevron is BACK: it pops one crumb', w.location.hash === '#lab/history/@1-88' && trail(w) === 'HISTORY▸KESTREL', trail(w));
  await press(w, $(w, '#workspace .sx-trail-back'), 300);
  check('…and from the first object it goes back to the room screen', w.location.hash === '#lab/history' && !page(w), w.location.hash);
}
// Tabs keep the trail; the address names the tab.
w.Shell.open('1-88'); await settle(w, 300);
await press(w, tab(w, 'AWARDS'), 300);
check('a tab pressed keeps the trail and names itself in the address', w.location.hash === '#lab/history/@1-88/awards' && trail(w) === 'HISTORY▸KESTREL' && tab(w, 'AWARDS').classList.contains('sui-mod-active'), w.location.hash);
check('ONE tab set for every player: OVERVIEW AWARDS HULLS VERSUS POWER GUILD ORDERS IDENTITY', tabs(w).map(a => a.dataset.tab).join() === 'OVERVIEW,AWARDS,HULLS,VERSUS,POWER,GUILD,ORDERS,IDENTITY');
check('…the tabs this player cannot have are drawn shut with the reason, never left out', ['ORDERS', 'IDENTITY'].every(n => tab(w, n).classList.contains('sx-shut') && tab(w, n).getAttribute('aria-label') === n + ': NOT YOURS')
  && tab(w, 'GUILD').getAttribute('aria-label') === 'GUILD: NOT IN YOUR GUILD' && !tab(w, 'POWER').classList.contains('sx-shut'));
await press(w, tab(w, 'ORDERS'), 200);
check('…a shut tab pressed says why and goes nowhere', w.location.hash === '#lab/history/@1-88/awards' && txt($(w, '#workspace .sx-objtabs-why')) === 'ORDERS · NOT YOURS');
w.history.back(); await settle(w, 300);
check('the browser\'s back steps between pages', w.location.hash === '#lab/history', w.location.hash);

// ── The old addresses, rewritten once ────────────────────────────────────────
for (const [old, now] of [['#lab/dossier/1-88/awards', '#lab/history/@1-88/awards'], ['#lab/record/hulls/1-88', '#lab/history/@1-88/hulls'], ['#lab/lookup/object/2-8840', '#lab/history/@2-8840'],
  ['#lab/record', '#lab/history/@1-194/awards'], ['#lab/dossier', '#lab/history/@1-194'], ['#@9-194', '#lab/history/@9-194'], ['#lab/dossier/1-88/versus/1-61', '#lab/history/@1-88/versus/1-61']]) {
  await go(w, '#lab/history'); await settle(w, 60);
  w.document.body.click(); // pressed in this window: it opens in place, not in the kind's home room
  await open(w, old, 360);
  check('the old address ' + old + ' opens the page over the room last shown: ' + now, w.location.hash === now && !!page(w), w.location.hash);
}
{
  const c = await start('#lab/dossier/2-8840');
  await settle(c, 300);
  check('opened with no room before it (a cold start), the page stands over the default room', c.location.hash === '#armada/@2-8840' || /^#[a-z]+\/@2-8840$/.test(c.location.hash), c.location.hash);
  await go(c, '#lab/dossier/find/kestrel'); await settle(c, 400);
  const input = c.document.querySelector('.sx-float input');
  check('an old find address opens the menu with the words typed', !!input && input.value === 'kestrel' && !/find/.test(c.location.hash), c.location.hash);
}

// ── The registry ─────────────────────────────────────────────────────────────
{
  const r = await start();
  const seen = [];
  r.Obj.register('4', { tabs: ['OVERVIEW', 'PLAYERS'], render(ctx, id, t) {
    seen.push([id, t, ctx.obj.kind, ctx.obj.base]);
    ctx.obj.name('North Ring');
    ctx.host.append(r.Kit.objHead({ name: 'North Ring', kind: 'SUBSTATION', line: [r.Kit.L(id, 'hint')] }), ctx.obj.tabs(['OVERVIEW', 'PLAYERS']), r.Kit.objActs([{ label: 'ADD POWER', act: () => seen.push('act') }, { label: 'CLOSE', shut: 'NOT YOURS' }]));
  } });
  r.Shell.open('4-12', 'players'); await settle(r, 200);
  check('Obj.register: an area supplies its kind\'s page; it gets the id, the tab word, the kind and the room screen', JSON.stringify(seen[0]) === JSON.stringify(['4-12', 'players', 'substation', '#lab/history']));
  check('…ctx.obj.name names the crumb; the tab row and ACTIONS are the kit\'s, a shut act carries its reason', trail(r) === 'HISTORY▸NORTH RING' && r.document.querySelector('#workspace .sx-objtabs .sui-mod-active').textContent === 'PLAYERS'
    && /ACTIONSADD POWERCLOSECLOSE · NOT YOURS/.test(txt(r.document.querySelector('#workspace .sx-objacts-sec'))) && r.document.querySelector('#workspace .sx-objacts [data-act="CLOSE"]').getAttribute('aria-disabled') === 'true');
  check('…dossier.js keeps a kind someone else registered first (the fallback only fills gaps)', r.Obj.has('*') && r.Obj.find('11-3') === r.Obj.find('*') && r.Obj.find('4-12') !== r.Obj.find('*'));
}

// ── A struct's page ─────────────────────────────────────────────────────────
w = await start();
await open(w, '#lab/history/@5-1', 400);
check('your Command Ship: its name, STRUCT · ONLINE, whose fleet, where, its ambit', /COMMAND SHIPSTRUCT · ONLINE5-1·MERIDIAN'S FLEET· HOME ATDOCKSIDE· SPACEYOURS/.test(txt(page(w))), txt(page(w)).slice(0, 200));
check('…who guards it and how: the Battleship BLOCKS (same ambit)', /GUARDED BYBATTLESHIPBLOCKS/.test(txt(page(w))) && /IT GUARDSNOTHING/.test(txt(page(w))));
check('…its weapon, what it reaches, what is in reach now; no card of charges (#75: each button carries its own)', /NAMELOCAL MISSILEDAMAGE2 · 1 SHOTREACHESSPACEIN REACHNOTHING/.test(txt(page(w))) && !/CHARGE PER ACT/.test(txt(page(w))), txt(page(w)).slice(-400));
check('…ACTIONS carry their plan: GUARD · 1, MOVE · 3, POWER OFF (none), SCRAP · 1; FIRE shut (no charge on a shut act) with its true reason', acts(w).map(b => b.textContent).join() === 'GUARD · 1,MOVE · 3,POWER OFF,FIRE,SCRAP · 1' && act(w, 'FIRE').getAttribute('aria-disabled') === 'true' && /FIRE · NOTHING IN REACH/.test(txt($(w, '#workspace .sx-dossier-acts'))), acts(w).map(b => b.textContent).join());
await press(w, act(w, 'POWER OFF'), 200);
check('POWER OFF opens its ticket over the page: what changes, what it frees, the charge (none)', /POWER OFFSTRUCTCOMMAND SHIP 5-1NOWONLINEAFTEROFFLINEFREES50WCHARGENONE/.test(txt(tk(w))) && w.location.hash === '#lab/history/@5-1' && calls(w, 'mcp_struct_act').length === 0, txt(tk(w)));
await pressIn(w, tk(w), 'POWER OFF', 300);
check('…signed as the owner through the map\'s own door', JSON.stringify(last(w, 'mcp_struct_act').args) === JSON.stringify({ player: '1-194', action: 'deactivate', args: { player: '1-194', struct_id: '5-1' }, exactPlayer: true }));
await pressIn(w, tk(w), 'DONE', 300);
await press(w, act(w, 'MOVE'), 200);
check('MOVE (the Command Ship): the ambits it may stand in, the charge from the rules mirror (EMPTIES)', /FROMSPACE/.test(txt(tk(w))) && /CHARGE3 · HAVE 5 · EMPTIES/.test(txt(tk(w))) && tk(w).querySelectorAll('input[type="radio"]').length === 3, txt(tk(w)));
{ const air = [...tk(w).querySelectorAll('input[type="radio"]')].find(i => i.parentElement.textContent === 'AIR'); air.checked = true; air.dispatchEvent(new w.Event('change')); }
await pressIn(w, tk(w), 'MOVE', 300);
check('…the ambit picked is the one signed (MsgStructMove within its fleet)', JSON.stringify(last(w, 'mcp_struct_act').args.args) === JSON.stringify({ player: '1-194', struct_id: '5-1', location_type: 'fleet', ambit: 'air', slot: 0 }));
await pressIn(w, tk(w), 'DONE', 300);
await press(w, act(w, 'SCRAP'), 300);
check('SCRAP: R\'s signer previews it (StructTrash): gone for good, the charge', /SCRAPSTRUCTCOMMAND SHIP 5-1FREESTHE COMMAND SLOTIT ISGONE FOR GOOD/.test(txt(tk(w))) && last(w, 'mcp_chain_act_preview').args.act === 'struct_trash', txt(tk(w)));
await pressIn(w, tk(w), 'SCRAP', 300);
check('…and signs exactly what was reviewed', JSON.stringify(last(w, 'mcp_chain_act_sign').args) === JSON.stringify({ act: 'struct_trash', args: { struct_id: '5-1' }, reviewed: w.__RK__('struct_trash') }));
await pressIn(w, tk(w), 'DONE', 300);
await open(w, '#lab/history/@5-212', 400);
check('a struct being built: STRUCT · BUILDING, and its one act CANCEL BUILD', /STRUCT · BUILDING/.test(txt(page(w))) && acts(w).map(b => b.textContent).join() === 'CANCEL BUILD');
await press(w, act(w, 'CANCEL BUILD'), 200);
await pressIn(w, tk(w), 'CANCEL BUILD', 300);
check('…CANCEL BUILD signs build_cancel', last(w, 'mcp_struct_act').args.action === 'build_cancel' && last(w, 'mcp_struct_act').args.args.struct_id === '5-212');
await pressIn(w, tk(w), 'DONE', 300);
await open(w, '#lab/history/@5-2931', 400);
check('your replicant\'s Stealth Bomber on a raid: HIDDEN, at Tallow, guarding its Command Ship, not blocking (not in space)', /STEALTH BOMBERSTRUCT · HIDDEN5-2931·VANTA-017'S FLEET· ATTALLOW· AIR/.test(txt(page(w))) && /IT GUARDSCOMMAND SHIPBLOCKSNO · NOT IN SPACE/.test(txt(page(w))), txt(page(w)).slice(0, 300));
check('…STOP GUARDING · 1, POWER OFF, REVEAL · 1, FIRE · 5 (targets in reach), SCRAP · 1', acts(w).map(b => b.textContent).join() === 'STOP GUARDING · 1,POWER OFF,REVEAL · 1,FIRE · 5,SCRAP · 1' && !act(w, 'FIRE').hasAttribute('aria-disabled') && /IN REACH4/.test(txt(page(w))));
await press(w, act(w, 'FIRE'), 300);
check('FIRE reads the shot from the chain rules (mcp_in_reach): the weapon it fires, from where it stands', last(w, 'mcp_in_reach') && JSON.stringify(last(w, 'mcp_in_reach').args) === JSON.stringify({ planetId: '2-5127', structId: '5-2931', weapon: 'primary' }), JSON.stringify(last(w, 'mcp_in_reach')));
check('FIRE (#78): the target table leads, each row carrying its outcome (lands · after · hits you); under it only the weapon, stealth dropping and the charge',
  /^TARGET · IN REACHORE BUNKER 5-78 · LAND · SURE · 6 → 4 · HITS YOU 1/.test(txt(tk(w))) && /WEAPONGUIDED BOMBS · 2 DAMAGE · GUIDEDSTEALTHFIRING REVEALS ITCHARGE5 · HAVE 5 · EMPTIES/.test(txt(tk(w)))
  && !/THE HIT LANDS ON|LIKELY|FIRES BACK|YOU AFTER/.test(txt(tk(w))) && !!tk(w).querySelector('.sx-ticket-lead [data-sec="TARGET"], .sx-ticket-lead.sx-sec'), txt(tk(w)));
const pickT = id => { const i = [...tk(w).querySelectorAll('input[type="radio"]')].find(x => x.name.startsWith('fire-') && new RegExp(id + '\\b').test(x.parentElement.textContent)); i.checked = true; i.dispatchEvent(new w.Event('change')); };
check('A1 …the target list says who blocks: the extractor shows its own health and its guard, never a hit it cannot take', /ORE EXTRACTOR 5-77 · LAND · SURE · TANK BLOCKS 3 → 2 · HITS YOU 1/.test(txt(tk(w))) && !/ORE EXTRACTOR 5-77 · LAND · SURE · 6 → 4/.test(txt(tk(w))), txt(tk(w)));
pickT('5-77');
check('A1 …a guarded target: the guard takes the WHOLE volley (after its armour), the target is untouched',
  [...tk(w).querySelectorAll('input[type="radio"]')].find(i => i.checked && i.name.startsWith('fire-')).parentElement.textContent.includes('TANK BLOCKS 3 → 2') && !/ORE EXTRACTOR 5-77 · LAND · SURE · 6 → 4/.test(txt(tk(w))), txt(tk(w)));
pickT('5-79');
check('A2 …armour comes off the whole volley: the Tank 3 → 2; a fleet target draws no cannon', /TANK 5-79 · LAND · SURE · 3 → 2 · NOTHING BACK/.test(txt(tk(w))), txt(tk(w)));
pickT('5-78');
check('…picking another target picks its row (the row carries the outcome)', [...tk(w).querySelectorAll('input[type="radio"]')].find(i => i.checked && i.name.startsWith('fire-')).parentElement.textContent.startsWith('ORE BUNKER 5-78'));
await pressIn(w, tk(w), 'FIRE', 300);
check('…the target picked is the one fired on (signed as the replicant)', JSON.stringify(last(w, 'mcp_struct_act').args) === JSON.stringify({ player: '1-2917', action: 'attack', args: { player: '1-2917', attacker_id: '5-2931', target_id: '5-78', weapon: 'primary' }, exactPlayer: true }));
await pressIn(w, tk(w), 'DONE', 300);
w.__CHARGE__ = 2;
await press(w, act(w, 'FIRE'), 300);
check('a shot the battery cannot pay for is refused on the ticket in the mirror\'s words, nothing to press', /CHARGE 2 OF 5 · BACK AT BLOCK 2,612,444/.test(txt(tk(w))) && ![...tk(w).querySelectorAll('a')].some(a => a.textContent === 'FIRE'), txt(tk(w)));
await pressIn(w, tk(w), 'CLOSE', 200);
w.__CHARGE__ = 5;
await press(w, act(w, 'STOP GUARDING'), 200);
await pressIn(w, tk(w), 'STOP GUARDING', 300);
check('STOP GUARDING signs defense_clear for that struct', last(w, 'mcp_struct_act').args.action === 'defense_clear' && last(w, 'mcp_struct_act').args.args.defender_id === '5-2931');
await pressIn(w, tk(w), 'DONE', 300);
await open(w, '#lab/history/@5-41', 400);
await press(w, act(w, 'STOP GUARDING'), 200); await pressIn(w, tk(w), 'CANCEL', 200);
check('CANCEL puts a ticket away and signs nothing', !floats(w).length && calls(w, 'mcp_struct_act').filter(c => c.args.args.defender_id === '5-41').length === 0);
await open(w, '#lab/history/@5-79', 400);
check('another player\'s struct: its page, and only WATCH', /TANKSTRUCT · ONLINE5-79·BRINE'S FLEET/.test(txt(page(w))) && acts(w).map(b => b.textContent).join() === 'WATCH');

// ── A fleet's page ──────────────────────────────────────────────────────────
await open(w, '#lab/history/@9-2917', 400);
check('a replicant\'s fleet on a raid: FLEET · RAIDING at Tallow, the ore at stake, home open, the Command Ship, the hulls', /VANTA-017'S FLEETFLEET · RAIDING9-2917· ATTALLOW·VANTA-017YOURS/.test(txt(page(w))) && /ORE AT STAKE312/.test(txt(page(w)))
  && /COMMAND SHIPCOMMAND SHIP 5-2918ONLINE/.test(txt(page(w))) && /HULLS · 3 · SLOTS 2 OF 16/.test(txt(page(w))), txt(page(w)).slice(0, 400));
check('…ACTIONS (#63): on a raid WATCH leads, RECALL secondary; BUILD shut while the fleet is away', acts(w).map(b => b.textContent).join() === 'WATCH,RECALL,MOVE,BUILD' && act(w, 'WATCH').classList.contains('sui-mod-primary') && act(w, 'RECALL').classList.contains('sui-mod-secondary') && act(w, 'BUILD').getAttribute('aria-disabled') === 'true' && /BUILD · FLEET AWAY/.test(txt($(w, '#workspace .sx-dossier-acts'))));
await press(w, act(w, 'RECALL'), 300);
check('RECALL on a raid: the raid ends, its proof is lost, the ore stays', /THE RAIDENDS · ITS PROOF IS LOST/.test(txt(tk(w))) && /ORE312 STAYS WITH THEM/.test(txt(tk(w))));
await pressIn(w, tk(w), 'RECALL', 300);
check('…signed as the War call-off for that fleet', JSON.stringify(last(w, 'mcp_ticket_sign').args) === JSON.stringify({ act: 'raid_call_off', args: { fleet: '9-2917' } }));
await pressIn(w, tk(w), 'DONE', 300);
await open(w, '#lab/history/@9-194', 400);
check('your fleet at home: RECALL shut, HOME ALREADY', act(w, 'RECALL').getAttribute('aria-disabled') === 'true' && /RECALL · HOME ALREADY/.test(txt($(w, '#workspace .sx-dossier-acts'))));
// A5: a hull into the fleet, home with its Command Ship online.
check('A5 your fleet at home with its Command Ship online: BUILD is open', !!act(w, 'BUILD') && !act(w, 'BUILD').hasAttribute('aria-disabled'));
await press(w, act(w, 'BUILD'), 400);
check('A5 BUILD A HULL: the ambit, the fleet types for it, previewed: draw vs spare, limit, charge, proof, what it needs, the chain\'s answer',
  /BUILD A HULL · MERIDIAN'S FLEET/.test(txt(tk(w))) && /AMBITSPACEAIRLAND/.test(txt(tk(w))) && /WHERE9-194 · SPACE 1TYPESTARFIGHTER/.test(txt(tk(w))) && !/ORBITAL SHIELD/.test(txt(tk(w)))
  && /IT DRAWS100WYOU HAVE25\.0KW SPAREBUILD LIMITNONECHARGE1 · HAVE 5 · EMPTIESTHE PROOF~2 MIN TO 9 MIN AT OUR RATESHIELDNONENEEDSFLEET HOME · COMMAND SHIP ONTHE CHAINTAKES IT/.test(txt(tk(w)))
  && last(w, 'mcp_build_preview').args.player === '1-194' && last(w, 'mcp_build_preview').args.structType === 'Starfighter' && last(w, 'mcp_build_preview').args.ambit === 'space', txt(tk(w)));
{ const land = [...tk(w).querySelectorAll('input[type="radio"]')].find(i => i.name.startsWith('build-ambit-') && /LAND/.test(i.parentElement.textContent)); land.checked = true; land.dispatchEvent(new w.Event('change')); await settle(w, 200); }
check('A5 …another ambit lists its own types and previews the first', /WHERE9-194 · LAND 1TYPETANK/.test(txt(tk(w))) && last(w, 'mcp_build_preview').args.structType === 'Tank' && last(w, 'mcp_build_preview').args.ambit === 'land', txt(tk(w)));
await pressIn(w, tk(w), 'BUILD', 300);
check('A5 …signed as StructBuildInitiate in the fleet slot', JSON.stringify(last(w, 'mcp_struct_act').args) === JSON.stringify({ player: '1-194', exactPlayer: true, action: 'build', args: { struct_type: 'Tank', ambit: 'land', slot: 0 } }), JSON.stringify(last(w, 'mcp_struct_act').args));
await pressIn(w, tk(w), 'DONE', 300);

// ── A planet: OVERVIEW · STRUCTS ─────────────────────────────────────────────
await open(w, '#lab/history/@2-8840', 400);
check('a rival\'s planet: its two tabs; TARGETS, MOVE HERE and TEST IN SIM', tabs(w).map(a => a.dataset.tab).join() === 'OVERVIEW,STRUCTS' && acts(w).map(b => b.textContent).join() === 'TARGETS,MOVE HERE,TEST IN SIM', acts(w).map(b => b.textContent).join());
await press(w, act(w, 'TARGETS'), 300);
check('…TARGETS opens it in War', w.location.hash.startsWith('#war/targets/2-8840'), w.location.hash);
await open(w, '#lab/history/@2-8840/structs', 400);
check('…on its other tab the raid is one press away, the prize on it', acts(w)[0].textContent === 'RAID · 124 ORE');
await go(w, '#lab/history'); await open(w, '#lab/history/@2-8840/move', 400);
check('…RAID opens the ONE raid ticket over the page: the lead picked, from where, target, ore to win, shield, their Command Ship, home exposed, no move charge, what the raid says',
  /RAID KORRIN II/.test(txt(tk(w))) && !!tk(w).querySelector('select.ob-lead') && /FROMDOCKSIDETARGETKESTRELORE TO WIN124SHIELD80THEIR COMMAND SHIPAWAYWHILE AWAYDOCKSIDE EXPOSED 412 OREMOVE CHARGENONE/.test(txt(tk(w)))
  && /PROOF ON ARRIVAL~40 TO 90 S/.test(txt(tk(w))) && w.location.hash === '#lab/history/@2-8840', txt(tk(w)));
await pressIn(w, tk(w), 'RAID · 124 ORE · NO CHARGE', 400);
check('…RAID signs the War raid with the lead picked', JSON.stringify(last(w, 'mcp_ticket_sign').args) === JSON.stringify({ act: 'raid', args: { planet: '2-8840', raider: '1-194' } }));
await pressIn(w, tk(w), 'DONE', 300);
{ const base = w.__FIX__.mcp_ticket_preview;
  w.__FIX__.mcp_ticket_preview = a => (a.act === 'raid' ? Object.assign(base(a), { from: '2-8841', at_home: false, leaves_raid_at: '2-8841',
    effect: [{ label: 'Leaves', value: '9-194 moves from 2-8841, not from home' }, { label: 'Ends', value: 'its raid on 2-8841 · leaving ends it as retreated', warn: true }] }) : base(a));
  await go(w, '#lab/history'); await open(w, '#lab/history/@2-8840/move', 400);
  check('F11 …a fleet away from home raids from where it is: FROM says so, the raid it heads there ends as retreated, nothing refused', /FROM2-8841 · NOT HOME/.test(txt(tk(w))) && /LEAVES9-194 MOVES FROM 2-8841, NOT FROM HOME/.test(txt(tk(w))) && /ENDSITS RAID ON 2-8841 · LEAVING ENDS IT AS RETREATED/.test(txt(tk(w))) && !/NOT SENT/.test(txt(tk(w))), txt(tk(w)));
  await pressIn(w, tk(w), 'CANCEL', 300);
  w.__FIX__.mcp_ticket_preview = base; }
await open(w, '#lab/history/@2-8840/raids', 400);
check('an old /raids address opens the first page, where the raids stand', tab(w, 'OVERVIEW').classList.contains('sui-mod-active') && !!list(w, 'RAIDS HERE'));
{
  const rows = [...list(w, 'RAIDS HERE').querySelectorAll('.pg-row')];
  check('RAIDS HERE: how each ended from YOUR side, who, when; the way to all of them', rows.map(x => txt(x)).join(' | ').startsWith('WON 912 OREGannet-012DEC 12 | WON 388 OREMeridianDEC 10 | THEY HELDSableDEC 8') && /ALL$/.test(txt(list(w, 'RAIDS HERE').querySelector('.fr-hd'))), rows.map(x => txt(x)).join(' | '));
  const n = calls(w, 'mcp_raid_view_open').length;
  await press(w, rows[0], 200);
  check('X3 …a row opens the planet\'s map window on THAT raid (the block its end was recorded at), the page stays', calls(w, 'mcp_raid_view_open').length === n && calls(w, 'mcp_raid_view_open_raid').length === 1
    && JSON.stringify(last(w, 'mcp_raid_view_open_raid').args) === JSON.stringify({ planetId: '2-8840', raidBlock: 2611900 }) && !!page(w), JSON.stringify(calls(w, 'mcp_raid_view_open_raid')));
  await press(w, rows[2], 200);
  check('X3 …each row replays its own raid', last(w, 'mcp_raid_view_open_raid').args.raidBlock === 2610400 && rows[2].getAttribute('aria-label') === 'Replay the raid of DEC 8 on the map of Korrin II', rows.map(a => a.getAttribute('aria-label')).join(' | '));
  check('X3 …a raid whose end has no block on record cannot be pressed', rows.length === 4 && rows[3].getAttribute('role') !== 'button' && rows[3].tagName !== 'A');
  const prevOpen = w.__FIX__.mcp_raid_view_open_raid;
  w.__FIX__.mcp_raid_view_open_raid = () => { throw new Error('Window limit reached'); };
  await press(w, rows[0], 250);
  check('X3 …a refused replay is shown in the backend\'s words', /WINDOW LIMIT REACHED/i.test(txt(page(w))), txt(page(w)).slice(0, 400));
  w.__FIX__.mcp_raid_view_open_raid = prevOpen;
}
/* X3: your own planet, from your side: a raid that took ore was LOST, one beaten back HELD OFF, a moved planet VOIDED. */
await open(w, '#lab/history/@2-223', 400);
check('X3 your planet\'s raids: LOST · HELD OFF · VOIDED', /LOST 173 ORESable(\[?TW\]?)?DEC 14HELD OFFKestrelDEC 11VOIDEDKestrelDEC 9/.test(txt(list(w, 'RAIDS HERE'))) && !/\bWON|THEY HELD/.test(txt(list(w, 'RAIDS HERE'))), txt(list(w, 'RAIDS HERE')));
await go(w, '#lab/history');
await open(w, '#lab/history/@2-8840/move', 400);
check('…/move (the map window\'s MOVE FLEET HERE) opens the page with the raid ticket in place, once', floats(w).length === 1 && /RAID KORRIN II/.test(txt(tk(w))) && w.location.hash === '#lab/history/@2-8840');
await pressIn(w, tk(w), 'CANCEL', 200);
await open(w, '#lab/history/@2-223', 400);
check('your planet: what a raid would take, the shield, ore in the ground and what mining is left; BUILD where a slot is free (planet slots: the fleet stands apart)', /DOCKSIDEPLANET · SECURE2-223/.test(txt(page(w))) && /^412g?Ore a raid would take/.test(figs(w)) && /1\.24kgOre in the ground/.test(figs(w)) && /SPACE0 of 4 usedBUILD/.test(txt(list(w, 'SLOTS'))) && /LAND2 of 4 usedBUILD/.test(txt(list(w, 'SLOTS'))), figs(w) + ' ' + txt(list(w, 'SLOTS')));
check('…its acts: BUILD RENAME EXPLORE AWAY, EXPLORE shut while ore is left', acts(w).map(b => b.textContent).join() === 'BUILD,RENAME,EXPLORE AWAY' && act(w, 'EXPLORE AWAY').getAttribute('aria-disabled') === 'true'
  && /EXPLORE AWAY · 1,240 ORE LEFT/.test(txt($(w, '#workspace .sx-dossier-acts'))));
await press(w, act(w, 'RENAME'), 200);
{
  const f = tk(w).querySelector('input'); f.value = 'Dx'; f.dispatchEvent(new w.Event('input')); await settle(w, 400);
  check('RENAME: the chain\'s rule answered as it is typed', /A PLANET NAME IS 3-25/.test(txt(tk(w))) && calls(w, 'mcp_chain_act_sign').filter(c => c.args.act === 'planet_rename').length === 0);
  f.value = 'Dockside Prime'; f.dispatchEvent(new w.Event('input')); await settle(w, 400);
  await pressIn(w, tk(w), 'RENAME', 300);
  check('…a name within it signs PlanetUpdateName', JSON.stringify(last(w, 'mcp_chain_act_sign').args) === JSON.stringify({ act: 'planet_rename', args: { planet: '2-223', name: 'Dockside Prime' }, reviewed: w.__RK__('planet_rename') }));
  await pressIn(w, tk(w), 'DONE', 300);
}
await press(w, tab(w, 'STRUCTS'), 400);
check('STRUCTS: every slot by ambit, each struct with its draw, health and state; an empty one with BUILD', /LAND · 2 OF 41ORE EXTRACTOR500W6 OF 6ONLINE2ORE REFINERY400W6 OF 6ONLINE3EMPTYBUILD/.test(txt(page(w))) && !!$(w, '#workspace [data-empty="air-0"]'), txt(page(w)).slice(0, 300));
await pressIn(w, $(w, '#workspace [data-empty="air-0"]'), 'BUILD', 300);
check('BUILD in an empty slot where no type fits the ambit: the ticket says so, nothing to press', /BUILD IN AIR · SLOT 1/.test(txt(tk(w))) && /NO TYPE READ FOR THIS AMBIT/.test(txt(tk(w))) && ![...tk(w).querySelectorAll('a')].some(a => a.textContent === 'BUILD'));
await pressIn(w, tk(w), 'CLOSE', 200);
await pressIn(w, $(w, '#workspace [data-empty="space-2"]'), 'BUILD', 300);
check('A4 …in space: the types that fit it, previewed before signing: draw vs spare, limit, charge, proof time, shield, the chain\'s answer',
  /BUILD IN SPACE · SLOT 3/.test(txt(tk(w))) && /ORBITAL SHIELD GENERATOR/.test(txt(tk(w))) && /JAMMING SATELLITE/.test(txt(tk(w))) && !/ORE BUNKER/.test(txt(tk(w)))
  && /IT DRAWS200WYOU HAVE25\.0KW SPAREBUILD LIMITNONECHARGE1 · HAVE 5 · EMPTIESTHE PROOF~2 MIN TO 9 MIN AT OUR RATESHIELD\+25NEEDSFLEET HOME · COMMAND SHIP ONTHE CHAINTAKES IT/.test(txt(tk(w)))
  && JSON.stringify(last(w, 'mcp_build_preview').args) === JSON.stringify({ player: '1-194', structType: 'Orbital Shield Generator', ambit: 'space', slot: 2 }), txt(tk(w)));
{ const jam = [...tk(w).querySelectorAll('input[type="radio"]')].find(i => /JAMMING/.test(i.parentElement.textContent)); jam.checked = true; jam.dispatchEvent(new w.Event('change')); await settle(w, 200); }
check('A4 …a type with a build limit says so', /BUILD LIMIT1 · YOU HAVE 0/.test(txt(tk(w))) && /IT DRAWS600W/.test(txt(tk(w))), txt(tk(w)));
{ const osg = [...tk(w).querySelectorAll('input[type="radio"]')].find(i => /ORBITAL/.test(i.parentElement.textContent)); osg.checked = true; osg.dispatchEvent(new w.Event('change')); await settle(w, 200); }
await pressIn(w, tk(w), 'BUILD', 300);
check('…in space: the first type that fits, signed as a build in that slot', JSON.stringify(last(w, 'mcp_struct_act').args) === JSON.stringify({ player: '1-194', exactPlayer: true, action: 'build', args: { struct_type: 'Orbital Shield Generator', ambit: 'space', slot: 2 } }), JSON.stringify(last(w, 'mcp_struct_act').args));
await pressIn(w, tk(w), 'DONE', 300);
await press(w, tab(w, 'STRUCTS'), 400);
{
  const pick = id => { const i = $(w, '#workspace [data-struct="' + id + '"] input[type="checkbox"]'); i.checked = true; i.dispatchEvent(new w.Event('change')); };
  pick('5-2'); pick('5-3');
  const off = [...w.document.querySelectorAll('#workspace a')].find(a => a.textContent === 'POWER OFF');
  await press(w, off, 300);
  check('POWER OFF SEVERAL: the structs picked, what they free, one act, no charge', /POWER OFF 2STRUCTSORE EXTRACTOR, ORE REFINERYFREES900WIN ONE ACT2 STRUCTSCHARGENONE/.test(txt(tk(w))), txt(tk(w)));
  await pressIn(w, tk(w), 'POWER OFF', 300);
  check('…signed as one StructDeactivateBatch', JSON.stringify(last(w, 'mcp_chain_act_sign').args) === JSON.stringify({ act: 'struct_power_off', args: { struct_ids: ['5-2', '5-3'] }, reviewed: w.__RK__('struct_power_off') }));
  await pressIn(w, tk(w), 'DONE', 300);
}

// ── A player's tabs ─────────────────────────────────────────────────────────
await open(w, '#lab/history/@1-194/power', 400);
check('your POWER: draw of own + share, headroom, your station and who is on it, your charge, what comes in and goes out', /DRAW · OF 25W25W/.test(txt(page(w))) && /STATIONNORTH RING4-12ON IT108EACH GETS25W/.test(txt(page(w))) && /COMES IN/.test(txt(page(w))) && /GOES OUT/.test(txt(page(w))), txt(page(w)).slice(0, 500));
await press(w, act(w, 'MOVE TO STATION'), 400);
check('MOVE TO STATION: the stations you may join, your share before and after', /STATIONS YOU MAY JOIN/.test(txt(tk(w))) && /YOUR SHARE25W→688W/.test(txt(tk(w))), txt(tk(w)));
await pressIn(w, tk(w), 'MOVE', 300);
check('…signed through the grid\'s own act with what was reviewed', JSON.stringify(last(w, 'mcp_grid_act').args) === JSON.stringify({ act: 'move_players', args: { station: '4-2', players: ['1-194'] }, reviewed: w.__RK__('move_players') }), JSON.stringify(last(w, 'mcp_grid_act').args));
await pressIn(w, tk(w), 'DONE', 300);
await open(w, '#lab/history/@1-2917/orders', 400);
check('your replicant\'s ORDERS: the behaviour, its fleet at Tallow on a raid, every hull with its health', /BEHAVIOURRAIDER/.test(txt(page(w))) && /FLEETTALLOW/.test(txt(page(w))) && /RAIDUNDER WAY/.test(txt(page(w))) && /FLEET · 3 HULLSCOMMAND SHIP/.test(txt(page(w))), txt(page(w)).slice(0, 500));
check('…RECALL open (it is away), EXPLORE shut with the true reason', !act(w, 'RECALL').hasAttribute('aria-disabled') && act(w, 'EXPLORE').getAttribute('aria-disabled') === 'true' && /EXPLORE · HAS A PLANET/.test(txt($(w, '#workspace .sx-dossier-acts'))));
await open(w, '#lab/history/@1-4410/guild', 400);
check('a guild-mate\'s GUILD tab: their rank, their rights by rank and by name; SET RANK SAVE RIGHTS RESET NAME REMOVE (their rank is below yours)', /RANK96/.test(txt(page(w))) && /MINT HARB—BY NAME− TAKE/.test(txt(page(w))) && /ADMIT AND REMOVE—\+ GIVE/.test(txt(page(w)))
  && acts(w).map(b => b.textContent).join() === 'SET RANK,RESET NAME,REMOVE' && !act(w, 'REMOVE').hasAttribute('aria-disabled') && !/SAVE RIGHTS/.test(txt($(w, '#workspace .sx-dossier-acts'))), txt(page(w)).slice(0, 900));
await press(w, act(w, 'REMOVE'), 400);
// Z: REMOVE takes back the rights they hold by name in the same signature, unless the box is cleared.
check('Z REMOVE: read as ONE act (member_remove); each right taken back listed; TAKE BACK THEIR 2 RIGHTS TOO, on by default', JSON.stringify(last(w, 'mcp_chain_act_preview').args) === JSON.stringify({ act: 'member_remove', args: { guild: '0-1', player: '1-4410' } })
  && /TAKE BACK THEIR 2 RIGHTS TOO/.test(txt(tk(w))) && tk(w).querySelector('[data-take-back="rights"] input').checked === true
  && /BY NAMETAKEN BACK · OUTER HARBOUR · 0-1: TOKEN MINT/.test(txt(tk(w))) && /TAKEN BACK · OH ENTRY · 4-3: SUBSTATION CONNECTION/.test(txt(tk(w))) && /YOUR RANKRANK 4 · ABOVE THEIRS/.test(txt(tk(w))) && /CHARGENONE/.test(txt(tk(w))), txt(tk(w)));
await pressIn(w, tk(w), 'REMOVE', 300);
check('Z …signed as that one act against its review (the kick and the take-backs in one transaction)', JSON.stringify(last(w, 'mcp_chain_act_sign').args) === JSON.stringify({ act: 'member_remove', args: { guild: '0-1', player: '1-4410' }, reviewed: w.__RK__('member_remove') }) && /REMOVED · RIGHTS TAKEN BACK/.test(txt(tk(w))), JSON.stringify((last(w, 'mcp_chain_act_sign') || {}).args));
await pressIn(w, tk(w), 'DONE', 400);
await press(w, act(w, 'REMOVE'), 400);
{ const before = calls(w, 'mcp_chain_act_sign').length;
  tk(w).querySelector('[data-take-back="rights"] input').click(); await settle(w, 100);
  check('Z …the box cleared: the rights are said KEPT', /KEPT · OUTER HARBOUR · 0-1: TOKEN MINT/.test(txt(tk(w))) && !/TAKEN BACK/.test(txt(tk(w))), txt(tk(w)));
  await pressIn(w, tk(w), 'REMOVE', 300);
  check('Z …and REMOVE signs the plain guild kick for that player, nothing taken back', JSON.stringify(last(w, 'mcp_ticket_sign').args) === JSON.stringify({ act: 'guild_kick', args: { guild: '0-1', player: '1-4410' } }) && calls(w, 'mcp_chain_act_sign').length === before); }
await pressIn(w, tk(w), 'DONE', 300);
await open(w, '#lab/history/@1-12/guild', 400);
check('…a guild-mate ranked above you: both shut with the reason', act(w, 'REMOVE').getAttribute('aria-disabled') === 'true' && /REMOVE · RANK 1 IS ABOVE YOURS/.test(txt($(w, '#workspace .sx-dossier-acts'))));
await open(w, '#lab/history/@1-194/identity', 400);
await press(w, act(w, 'RENAME'), 200);
{ const f = tk(w).querySelector('input'); f.value = 'Meridian-7'; f.dispatchEvent(new w.Event('input')); await settle(w, 400); }
await pressIn(w, tk(w), 'RENAME', 300);
check('IDENTITY ▸ RENAME signs PlayerUpdateName for that player', JSON.stringify(last(w, 'mcp_chain_act_sign').args) === JSON.stringify({ act: 'player_rename', args: { player: '1-194', name: 'Meridian-7' }, reviewed: w.__RK__('player_rename') }));
await pressIn(w, tk(w), 'DONE', 300);
await open(w, '#lab/history/@1-88', 400);
check('a rival\'s first page leads to Targets, on their planet', act(w, 'TARGETS').getAttribute('aria-label') !== null && !acts(w).some(b => /^RAID ·/.test(b.textContent)));
await open(w, '#lab/history/@1-88/awards', 400);
check('…and on their other tabs the raid stands first, the prize on it', /^RAID · 124 ORE$/.test(acts(w)[0].textContent), acts(w).map(b => b.textContent).join());
await open(w, '#lab/history/@1-194', 400);
check('your own page\'s ACTIONS at the foot: RENAME PORTRAIT ADD POWER OPEN ON MAP', acts(w).map(b => b.textContent).join() === 'RENAME,PORTRAIT,ADD POWER,OPEN ON MAP' && !!$(w, '#workspace .pg-do .sx-dossier-acts'));
await press(w, act(w, 'ADD POWER'), 300);
{ const f = tk(w).querySelector('input'); f.value = '10 KW'; f.dispatchEvent(new w.Event('input')); await settle(w, 300); }
check('ADD POWER: from your spare to your station, what everyone on it gets after', /ADD POWER TO 4-12/.test(txt(tk(w))) && /YOUR SPARE25.0KW→15.0KW/.test(txt(tk(w))) && /EACH ON IT25W→/.test(txt(tk(w))), txt(tk(w)));
await pressIn(w, tk(w), 'ADD POWER', 300);
check('…signed as a new allocation, connected, with what was reviewed', JSON.stringify(last(w, 'mcp_grid_act').args) === JSON.stringify({ act: 'allocate', args: { source: '1-194', to: '4-12', power_mw: 10000000 }, reviewed: w.__RK__('allocate') }));

done();
