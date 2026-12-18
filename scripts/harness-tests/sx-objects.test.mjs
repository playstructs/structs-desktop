// ONE page per object (shell.js "A: object pages", kit.js trail/objTabs/objHead/objActs, dossier.js + objects.js):
// the @id route, Shell.open and the trail, the registry, the old addresses, and the acts of the player / planet /
// struct / fleet pages, each signing in place through its ticket. Fictional cast (scripts/console-fixtures/objects.js).
//
//   node scripts/harness-tests/sx-objects.test.mjs
import { boot, calls, settle, check, done, go } from './_sx.mjs';

const extra = ['frontend/console/dossier.js', 'frontend/console/objects.js', 'frontend/console/needs.js'];
const start = (hash = '#lab/history', fix) => boot({ hash, rooms: ['sim', 'intel'], fixtures: ['shared', 'intel', 'objects'], extra, fix });
const txt = n => (n ? n.textContent.replace(/\s+/g, ' ').trim() : '');
const $ = (w, sel) => w.document.querySelector(sel);
const page = w => $(w, '#workspace .sx-obj');
const trail = w => txt($(w, '#workspace .sx-trail'));
const tabs = w => [...w.document.querySelectorAll('#workspace .sx-objtabs a[data-tab]')];
const tab = (w, name) => tabs(w).find(a => a.dataset.tab === name) || null;
const acts = w => [...w.document.querySelectorAll('#workspace .sx-dossier-acts .sui-screen-btn')];
// An act's button carries its charge after its verb (GUARD · 1): found by its verb.
const act = (w, label) => acts(w).find(b => b.textContent.trim() === label || b.textContent.trim().startsWith(label + ' · ')) || null;
const floats = w => [...w.document.querySelectorAll('.sx-float')];
const tk = w => floats(w).at(-1) || null;
const lit = w => txt($(w, '#sx-main .sui-screen-nav-items .sui-mod-active'));
const press = async (w, node, ms = 120) => { if (!node) throw Error('nothing to press'); node.click(); await settle(w, ms); };
const pressIn = async (w, root, label, ms = 160) => { const a = [...root.querySelectorAll('a, button')].find(x => x.textContent.trim() === label); if (!a) throw Error('no ' + label + ' in: ' + txt(root)); a.click(); await settle(w, ms); };
const last = (w, cmd) => calls(w, cmd).at(-1);
const open = async (w, hash, ms = 260) => { await go(w, hash); await settle(w, ms); return page(w); };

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
  const planet = [...w.document.querySelectorAll('#workspace a.sx-place')].find(a => /KORRIN II/.test(a.textContent));
  await press(w, planet, 300);
  check('a name on the page opens that object\'s page in place, one crumb more', w.location.hash === '#lab/history/@2-8840' && trail(w) === 'HISTORY▸KESTREL▸KORRIN II', trail(w) + ' ' + w.location.hash);
  const crumb = [...w.document.querySelectorAll('#workspace .sx-trail a.sx-trail-crumb')].find(a => a.textContent === 'KESTREL');
  await press(w, crumb, 300);
  check('a crumb pressed goes back to that object and cuts the trail there', w.location.hash === '#lab/history/@1-88' && trail(w) === 'HISTORY▸KESTREL', trail(w));
  await press(w, [...w.document.querySelectorAll('#workspace a.sx-place')].find(a => /KORRIN II/.test(a.textContent)), 300);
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

// ── A planet: OVERVIEW · RAIDS · STRUCTS ─────────────────────────────────────
await open(w, '#lab/history/@2-8840', 400);
check('a rival\'s planet: its three tabs, MOVE FLEET HERE · RAID with the prize first', tabs(w).map(a => a.dataset.tab).join() === 'OVERVIEW,RAIDS,STRUCTS' && acts(w)[0].textContent === 'MOVE FLEET HERE · RAID 124 ORE');
await press(w, acts(w)[0], 400);
check('…RAID opens the ONE raid ticket over the page: the lead picked, from where, target, ore to win, shield, their Command Ship, home exposed, no move charge, what the raid says',
  /RAID KORRIN II/.test(txt(tk(w))) && !!tk(w).querySelector('select.ob-lead') && /FROMDOCKSIDETARGETKESTRELORE TO WIN124SHIELD80THEIR COMMAND SHIPAWAYWHILE AWAYDOCKSIDE EXPOSED 412 OREMOVE CHARGENONE/.test(txt(tk(w)))
  && /PROOF ON ARRIVAL~40 TO 90 S/.test(txt(tk(w))) && w.location.hash === '#lab/history/@2-8840', txt(tk(w)));
await pressIn(w, tk(w), 'RAID · 124 ORE · NO CHARGE', 400);
check('…RAID signs the War raid with the lead picked', JSON.stringify(last(w, 'mcp_ticket_sign').args) === JSON.stringify({ act: 'raid', args: { planet: '2-8840', raider: '1-194' } }));
await pressIn(w, tk(w), 'DONE', 300);
{ const base = w.__FIX__.mcp_ticket_preview;
  w.__FIX__.mcp_ticket_preview = a => (a.act === 'raid' ? Object.assign(base(a), { from: '2-8841', at_home: false, leaves_raid_at: '2-8841',
    effect: [{ label: 'Leaves', value: '9-194 moves from 2-8841, not from home' }, { label: 'Ends', value: 'its raid on 2-8841 · leaving ends it as retreated', warn: true }] }) : base(a));
  await press(w, acts(w)[0], 400);
  check('F11 …a fleet away from home raids from where it is: FROM says so, the raid it heads there ends as retreated, nothing refused', /FROM2-8841 · NOT HOME/.test(txt(tk(w))) && /LEAVES9-194 MOVES FROM 2-8841, NOT FROM HOME/.test(txt(tk(w))) && /ENDSITS RAID ON 2-8841 · LEAVING ENDS IT AS RETREATED/.test(txt(tk(w))) && !/NOT SENT/.test(txt(tk(w))), txt(tk(w)));
  await pressIn(w, tk(w), 'CANCEL', 300);
  w.__FIX__.mcp_ticket_preview = base; }
await press(w, tab(w, 'RAIDS'), 400);
check('RAIDS: every raid on it, who, their guild, the result from YOUR side (your guild\'s raids WON / THEY HELD), the ore, a REPLAY each; NOW and what a raid takes', /RAIDS ON IT · 4WHENRAIDERGUILDRESULTOREDEC 12GANNET-012OHBWON912REPLAYDEC 10MERIDIANOHBWON388REPLAYDEC 8SABLEOHBTHEY HELD0REPLAY/.test(txt(page(w)))
  && !/RAIDER WON|DEFENDER WON|HELD OFF/.test(txt(page(w)))
  && /A RAID TAKES124/.test(txt(page(w))) && w.location.hash === '#lab/history/@2-8840/raids', txt(page(w)).slice(0, 600));
check('…RAIDS A DAY · 14 D: a bar a day, the peak', !!$(w, '#workspace [data-chart="RAIDS A DAY"] .sx-bars') && $(w, '#workspace [data-chart="RAIDS A DAY"] .sx-bars').children.length === 14 && /14 D PEAK/.test(txt($(w, '#workspace [data-chart="RAIDS A DAY"]'))));
{
  const n = calls(w, 'mcp_raid_view_open').length, rep = [...w.document.querySelectorAll('#workspace a')].find(a => a.textContent === 'REPLAY');
  await press(w, rep, 200);
  check('X3 …REPLAY opens the planet\'s map window on THAT raid (the block its end was recorded at), the page stays', calls(w, 'mcp_raid_view_open').length === n && calls(w, 'mcp_raid_view_open_raid').length === 1
    && JSON.stringify(last(w, 'mcp_raid_view_open_raid').args) === JSON.stringify({ planetId: '2-8840', raidBlock: 2611900 }) && w.location.hash === '#lab/history/@2-8840/raids', JSON.stringify(calls(w, 'mcp_raid_view_open_raid')));
  const reps = [...w.document.querySelectorAll('#workspace a')].filter(a => a.textContent === 'REPLAY');
  await press(w, reps[2], 200);
  check('X3 …each row replays its own raid: the third row asks for its block, not the last raid\'s', reps.length === 3 && last(w, 'mcp_raid_view_open_raid').args.raidBlock === 2610400 && reps[2].getAttribute('aria-label') === 'Replay the raid of DEC 8 on the map of Korrin II', reps.map(a => a.getAttribute('aria-label')).join(' | '));
  check('X3 …a raid whose end has no block on record has no REPLAY', /DEC 6MERIDIANOHBTHEY HELD0—/.test(txt(page(w))));
}
/* X3: a refused open is said on the page in the backend's words. */
{
  const prevOpen = w.__FIX__.mcp_raid_view_open_raid;
  w.__FIX__.mcp_raid_view_open_raid = () => { throw new Error('Window limit reached'); };
  await press(w, [...w.document.querySelectorAll('#workspace a')].find(a => a.textContent === 'REPLAY'), 250);
  check('X3 …a refused REPLAY is shown in the backend\'s words', /WINDOW LIMIT REACHED|Window limit reached/i.test(txt(page(w))), txt(page(w)).slice(0, 400));
  w.__FIX__.mcp_raid_view_open_raid = prevOpen;
}
/* X3: your own planet, from your side: a raid that took ore was LOST, one beaten back HELD OFF, a moved planet VOIDED. */
await open(w, '#lab/history/@2-223/raids', 400);
check('X3 your planet\'s RAIDS: LOST · HELD OFF · VOIDED, each with its REPLAY', /DEC 14SABLETWLOST173REPLAYDEC 11KESTRELTWHELD OFF0REPLAYDEC 9KESTRELTWVOIDED0REPLAY/.test(txt(page(w))) && !/RAIDER WON|DEFENDER WON|THEY HELD|\bWON/.test(txt(page(w))), txt(page(w)).slice(0, 500));
await open(w, '#lab/history/@2-223', 400);
check('X3 …its OVERVIEW raid box says the same words as the tab', /RAIDS · 3SABLELOST173DEC 14KESTRELHELD OFF—DEC 11KESTRELVOIDED—DEC 9/.test(txt($(w, '#workspace [data-sec="RAIDS"]'))), txt($(w, '#workspace [data-sec="RAIDS"]')));
await open(w, '#lab/history/@2-8840/move', 400);
check('…/move (the map window\'s MOVE FLEET HERE) opens the page with the raid ticket in place, once', floats(w).length === 1 && /RAID KORRIN II/.test(txt(tk(w))) && w.location.hash === '#lab/history/@2-8840');
await pressIn(w, tk(w), 'CANCEL', 200);
await open(w, '#lab/history/@2-223', 400);
check('your planet: what a raid would take, the shield, ore in the ground, BUILD where a slot is free (planet slots: the fleet stands apart)', /DOCKSIDEPLANET · SECURE2-223/.test(txt(page(w))) && /A RAID WOULD TAKE412/.test(txt(page(w))) && /IN THE GROUND1,240 ORE/.test(txt(page(w))) && /SPACE0 OF 4BUILD/.test(txt(page(w))) && /LAND2 OF 4BUILD/.test(txt(page(w))), txt(page(w)).slice(0, 500));
check('…ACTIONS: BUILD RENAME POWER OFF SEVERAL EXPLORE AWAY, EXPLORE shut while ore is left', acts(w).map(b => b.textContent).join() === 'BUILD,RENAME,POWER OFF SEVERAL,EXPLORE AWAY' && act(w, 'EXPLORE AWAY').getAttribute('aria-disabled') === 'true'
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
await press(w, acts(w).find(b => /^RAID/.test(b.textContent)), 400);
check('RAID on a rival\'s page opens the raid ticket in place (no other room)', /RAID KORRIN II/.test(txt(tk(w))) && w.location.hash === '#lab/history/@1-88');
await pressIn(w, tk(w), 'CANCEL', 200);
await open(w, '#lab/history/@1-194', 400);
check('your own page\'s ACTIONS at the foot: RENAME PORTRAIT ADD POWER OPEN ON MAP', acts(w).map(b => b.textContent).join() === 'RENAME,PORTRAIT,ADD POWER,OPEN ON MAP' && !!$(w, '#workspace .sx-dossier-foot .sx-dossier-acts'));
await press(w, act(w, 'ADD POWER'), 300);
{ const f = tk(w).querySelector('input'); f.value = '10 KW'; f.dispatchEvent(new w.Event('input')); await settle(w, 300); }
check('ADD POWER: from your spare to your station, what everyone on it gets after', /ADD POWER TO 4-12/.test(txt(tk(w))) && /YOUR SPARE25.0KW→15.0KW/.test(txt(tk(w))) && /EACH ON IT25W→/.test(txt(tk(w))), txt(tk(w)));
await pressIn(w, tk(w), 'ADD POWER', 300);
check('…signed as a new allocation, connected, with what was reviewed', JSON.stringify(last(w, 'mcp_grid_act').args) === JSON.stringify({ act: 'allocate', args: { source: '1-194', to: '4-12', power_mw: 10000000 }, reviewed: w.__RK__('allocate') }));

// ── A2: the gaps the app review found ───────────────────────────────────────
w = await start();
const typeIn = async (w, root, label, value, ms = 400) => { const f = [...root.querySelectorAll('input')].find(i => i.getAttribute('aria-label') === label) || root.querySelector('input'); f.value = value; f.dispatchEvent(new w.Event('input')); f.dispatchEvent(new w.Event('change')); await settle(w, ms); };
// Your page, OVERVIEW: the title's next rung, Alpha and ore over 14 days, the Command Ship one press away.
await open(w, '#lab/history/@1-194', 500);
{
  const rung = $(w, '#workspace .sx-dossier-rung');
  check('A2 OVERVIEW: the title\'s next rung under it (a figure OF the next rung\'s)', !!rung && !!rung.dataset.rung && / OF /.test(rung.textContent.replace(/OF/, ' OF ')) && /OF/.test(txt(rung)), txt(rung));
  const box = $(w, '#workspace [data-chart="14 D"]');
  check('A2 …ALPHA AND ORE · 14 D: Alpha in a day as bars (a day not heard left blank), Alpha out, stored ore as a line', !!box && /ALPHA AND ORE · 14 DALPHA IN/.test(txt(box)) && box.querySelectorAll('.sx-bars > i').length === 14 && box.querySelectorAll('.sx-bars > i[data-none]').length === 1
    && /ALPHA OUT/.test(txt(box)) && /STORED ORE412/.test(txt(box)) && !!box.querySelector('svg.sx-series'), txt(box));
  const cmd = $(w, '#workspace a[data-struct="5-1"]');
  check('A2 …OWNS: the Command Ship\'s word is a door to its page', !!cmd && cmd.textContent === 'HOME' && cmd.getAttribute('aria-label') === 'Open the Command Ship 5-1');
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
check('A2 PLANET (yours): POWER x OF y, SPARE, ore in the ground and about how many days of mining it holds', /POWER25WOF25WSPARE0WIN THE GROUND1,240 OREMINING LEFTABOUT 54 D/.test(txt(page(w))), txt(page(w)).slice(0, 700));
{
  const ore = $(w, '#workspace [data-chart="ORE STORED"]');
  check('A2 …ORE STORED · 7 D: the owner\'s stored ore as a line, the week\'s peak', !!ore && !!ore.querySelector('svg.sx-series') && /7 D PEAK412/.test(txt(ore)), txt(ore));
}
await open(w, '#lab/history/@2-8840', 500);
check('A2 …a rival\'s planet: ITS POWER from the owner\'s own reading', /ITS POWER7.2KWOF9.0KW/.test(txt(page(w))), txt(page(w)).slice(0, 700));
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
  && [...w.document.querySelectorAll('#workspace a')].some(a => a.textContent === 'OPEN' && /#settings\/accounts\/devices$/.test(a.getAttribute('href') || '')), txt(page(w)).slice(0, 600));
await open(w, '#lab/history/@1-2917/identity', 500);
{
  const layer = n => $(w, '#workspace [data-layer="' + n + '"]');
  check('A2 IDENTITY: the portrait by its five layers, each n OF the pieces there are, NOW beside NEW, SHUFFLE', ['head', 'neck', 'body', 'arms', 'background'].every(n => !!layer(n)) && /HEAD.*OF 87/.test(txt(layer('head'))) && layer('head').querySelector('input').value === '4'
    && /OF 6/.test(txt(layer('background'))) && /NOW/.test(txt($(w, '#workspace [data-sec="PORTRAIT"]'))) && /NEW/.test(txt($(w, '#workspace [data-sec="PORTRAIT"]'))) && /SHUFFLE/.test(txt($(w, '#workspace [data-sec="PORTRAIT"]'))));
  check('A2 …nothing changed yet: SAVE and UNDO shut with the reason', act(w, 'SAVE').getAttribute('aria-disabled') === 'true' && /SAVE · NO CHANGES/.test(txt($(w, '#workspace .sx-dossier-acts'))));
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
  check('A3 GANNET: POWER from the roster (POWERED · SPARE), HOME planet and fleet, the raid on their planet (RAIDED BY · FLEET · SEEN)', /STATEPOWEREDSPARE4W/.test(txt(sec('POWER'))) && /PLANETVOSSA PRIMEFLEETGANNET-012 FLEET/.test(txt(sec('HOME')))
    && /RAIDED BYKESTRELFLEETKESTREL FLEETSEEN2 MIN AGO/.test(txt(sec('UNDER ATTACK'))), txt(page(g)).slice(0, 700));
  check('A3 …the LADDER they reach by rank: POST A RALLY yes (rank 100 and better), DIRECT THE CLUSTER and PUBLISH A PLAN no', /POST A RALLYYES · RANK 1 TO 100DIRECT THE CLUSTERNO · RANK 1 TO 3PUBLISH A PLANNO · RANK 1 TO 3/.test(txt(sec('LADDER'))), txt(sec('LADDER')));
  check('A3 …their rights on each of the guild\'s stations, by rank and by name; TAKE BACK where they hold one by name', /OH ENTRY—CONNECTTAKE BACK/.test(txt(sec('STATIONS'))) && /OH ELITES——/.test(txt(sec('STATIONS'))), txt(sec('STATIONS')));
  check('A3 …no OWNER or ADMIN badge on a plain member', !$(g, '#workspace [data-badge]'));
  await pressIn(g, sec('HOME'), 'GANNET-012 FLEET', 400);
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
// ── AS: a rival's SHUT planet: THE RACE, the SIEGE box, SIEGE · TEST IN SIM · WATCH, THE siege ticket ─────────
{
  const boot2 = fix => boot({ hash: '#lab/history', rooms: ['sim', 'intel', 'armada'], fixtures: ['armada', 'shared', 'intel', 'objects'], extra, fix });
  const s1 = await boot2();
  const p1 = await open(s1, '#lab/history/@2-8851', 400);
  const t1 = txt(p1);
  check('AS: a rival\'s planet whose Command Ship is home is PLANET · SHUT', /PLANET · SHUT/.test(txt($(s1, '#workspace .sx-dossier-hero'))), txt($(s1, '#workspace .sx-dossier-hero')).slice(0, 200));
  check('…the siege plan is read for our raider (a raider of ours first)', calls(s1, 'mcp_siege_plan').some(c => c.args.planetId === '2-8851' && c.args.lead === '1-2917'), JSON.stringify(calls(s1, 'mcp_siege_plan').map(c => c.args)));
  check('…THE RACE beside the readings: us seized, them rebuilt, home open, in minutes from arrival', /THE RACE · MINUTES FROM ARRIVALUSSEIZED~3:52THEMREBUILT5 TO 7 MINWEIROPEN~4 MINMIN/.test(t1) && /SHIELD88SHUT/.test(t1), t1.slice(0, 600));
  check('…the SIEGE box: their Command Ship, who soaks 1st and 2nd, what only counters, their rebuild', /SIEGE · KILL THEIR COMMAND SHIPTHEIR CMD SHIPLAND · ONLINE.*6 OF 61TANK 5-2219SOAKS 1ST.*1 OF 32TANK 5-2231SOAKS 2ND.*3 OF 3–PURSUIT FTR 5-2240COUNTERS AIR.*THEIR REBUILD~2 TO 4 MIN/.test(t1), t1);
  check('…our side: the lead with its charge, what it reaches, the counters it draws, shots to kill, home left open', /OUR LEADVANTA-017.*REACHES LANDBATTLESHIP · SPACECOUNTERS ON US0 A SHOTTO KILL IT6 SHOTS × 5 ~3 MINWHILE AWAYWEIR · 912 ORE OPEN/.test(t1) && !!p1.querySelector('[data-siege="ours"] .sui-battery'), t1);
  check('…the acts: SIEGE with the prize (primary: it destroys nothing of ours), TEST IN SIM, WATCH', acts(s1).map(b => b.textContent).join() === 'SIEGE · 610 ORE,TEST IN SIM,WATCH' && act(s1, 'SIEGE · 610 ORE').classList.contains('sui-mod-primary'), acts(s1).map(b => b.textContent).join());
  await press(s1, act(s1, 'SIEGE · 610 ORE'), 300);
  check('SIEGE opens THE siege ticket over the page, read for the same lead', /^RAID THRESH · SIEGE/.test(txt(tk(s1))) && /GUARDS2 TANKS BLOCK · PURSUIT FTR COUNTERS AIR/.test(txt(tk(s1))) && /THENSHOTS AND PROOF SIGN THEMSELVES/.test(txt(tk(s1))) && tk(s1).querySelector('select[aria-label="Lead"]').value === '1-2917', txt(tk(s1)));
  check('…nothing signed before SIEGE', !calls(s1, 'mcp_ticket_sign').length);
  await press(s1, [...tk(s1).querySelectorAll('a, button')].find(x => /^SIEGE( · |$)/.test(x.textContent.trim())), 300);
  check('…SIEGE signs the raid act (the move now; the shots and the proof sign themselves)', calls(s1, 'mcp_ticket_sign').some(c => c.args.act === 'raid' && c.args.args.planet === '2-8851' && c.args.args.raider === '1-2917'), JSON.stringify(calls(s1, 'mcp_ticket_sign').map(c => c.args)) + ' ' + txt(tk(s1)));
  const s2 = await boot2();
  await open(s2, '#lab/history/@2-8851', 400);
  await press(s2, act(s2, 'TEST IN SIM'), 200);
  check('TEST IN SIM tests the siege in Sim', s2.location.hash === '#sim/siege/2-8851/1-2917', s2.location.hash);
  const s3 = await boot2({ mcp_siege_plan: () => { throw new Error('The galaxy is not read yet. Try again in a moment.'); } });
  const p3 = await open(s3, '#lab/history/@2-8851', 400);
  check('a siege plan that cannot be read leaves the box NOT READ and every race figure —, never a zero', /SIEGE · KILL THEIR COMMAND SHIPNOT READ/.test(txt(p3)) && /USSEIZED—THEMREBUILT—/.test(txt(p3)), txt(p3));
  const s4 = await boot2();
  const p4 = await open(s4, '#lab/history/@2-5127', 400);
  check('a planet under raid has no SIEGE box', !/SIEGE · KILL/.test(txt(p4)) && !calls(s4, 'mcp_siege_plan').length);
}
// The merged harness serves object pages (scripts/console-fixtures/_merge.js: objects answers on an @ address).
{
  const m = await boot({ hash: '#armada/roster', rooms: ['armada', 'energy', 'assets', 'guild', 'work', 'intel', 'sim', 'system', 'messages'], extra, merged: true,
    fixtures: ['shared', 'armada', 'energy', 'assets', 'guild', 'work', 'intel', 'sim', 'system', 'messages', 'objects'] });
  await go(m, '#armada/roster/@5-1'); await settle(m, 500);
  check('A2 the merged page draws an object page from the objects sample (a struct, not NOT ON THE CHAIN)', /COMMAND SHIPSTRUCT · ONLINE/.test(txt(page(m))) && !/NOT ON THE CHAIN/.test(txt(page(m))), txt(page(m)).slice(0, 200));
}

// ── Z: the removal refused by the keeper's rule, said in its words, nothing signed ──
{
  const z = await start();
  const pv0 = z.__FIX__.mcp_chain_act_preview;
  z.__FIX__.mcp_chain_act_preview = a => (a.act === 'member_remove' ? Object.assign(pv0(a), { ok: false, problems: ['removing needs a better rank than theirs: you are rank 4, they are rank 4'] }) : pv0(a));
  await open(z, '#lab/history/@1-4410/guild', 600);
  await press(z, act(z, 'REMOVE'), 400);
  check('Z REMOVE refused: the keeper\'s words (rank), no REMOVE to press, nothing signed', /YOU ARE RANK 4, THEY ARE RANK 4/.test(txt(tk(z))) && ![...tk(z).querySelectorAll('a')].some(a => a.textContent === 'REMOVE') && !calls(z, 'mcp_chain_act_sign').length && !calls(z, 'mcp_ticket_sign').length, txt(tk(z)));
}
// ── Z: RALLY in a founder account's guild, posted through that account's own session ──
{
  const z = await start();
  const members0 = z.__FIX__.terminal_guild_members;
  z.__FIX__.terminal_guild_members = a => { const v = members0(a);
    if (a.guildId === '0-16' && v && Array.isArray(v.members)) v.members = v.members.map(x => (x && x.player_id === '1-5130' ? Object.assign({}, x, { under_attack: { by: '1-88', by_name: 'Kestrel', fleet: '9-88', home: '2-8840', observed_ms: Date.now() - 60000 } }) : x));
    return v; };
  const sec = name => z.document.querySelector('#workspace [data-sec="' + name + '"]');
  await open(z, '#lab/history/@1-5130/guild', 700);
  check('Z FOUNDER: QUILL raided: UNDER ATTACK with RALLY (your founder may post a rally in North Ring)', !!sec('UNDER ATTACK') && [...sec('UNDER ATTACK').querySelectorAll('[role="button"]')].some(b => b.textContent === 'RALLY'), txt(sec('UNDER ATTACK')));
  await pressIn(z, sec('UNDER ATTACK'), 'RALLY', 400);
  check('Z …its ticket: POSTS AS ASHFALL OPS, the guild room, nothing signed on the chain', /RALLY THE GUILD/.test(txt(tk(z))) && /POSTS ASASHFALL OPS 1-5124/.test(txt(tk(z))) && /WHO HEARSGUILD ROOM · 2/.test(txt(tk(z))) && /SIGNSNOTHING · A GUILD MESSAGE/.test(txt(tk(z))), txt(tk(z)));
  await pressIn(z, tk(z), 'POST RALLY', 600);
  { const a = (last(z, 'matrix_rally_post') || {}).args || {};
    check('Z …posted through the founder\'s session (0-16#1-5124), for that raid', a.guild_id === '0-16#1-5124' && a.planet === '2-5130' && a.member === '1-5130' && a.attacker === '1-88' && a.fleet === '9-88' && JSON.stringify(a.asks) === '["raid","watch"]' && /RALLY POSTED/.test(txt(tk(z))), JSON.stringify(a) + ' ' + txt(tk(z))); }
  await pressIn(z, tk(z), 'DONE', 300);
  // The guild command answer moved on (another account): the post is refused before anything is sent.
  const cmd0 = z.__FIX__.mcp_guild_command;
  await pressIn(z, sec('UNDER ATTACK'), 'RALLY', 400);
  z.__FIX__.mcp_guild_command = a => Object.assign(cmd0(a), a.guild === '0-16' ? { session_key: '0-16#1-9999' } : {});
  const sent = calls(z, 'matrix_rally_post').length;
  await pressIn(z, tk(z), 'POST RALLY', 600);
  check('Z …a session that changed since the ticket opened: refused in words, nothing posted', calls(z, 'matrix_rally_post').length === sent && /ACCOUNT OR RALLY PERMISSION CHANGED/i.test(txt(tk(z))), txt(tk(z)));
  z.__FIX__.mcp_guild_command = cmd0;
  await pressIn(z, tk(z), 'CANCEL', 200);
}
// ── Z2: the rally that covers a raid, answered and its target claimed from the GUILD tab, as the account Guild command
//    reads as (your founder's own session in North Ring; you, in the guild you serve in) ──
{
  const z = await start(), NR = '0-16', KEY = '0-16#1-5124';
  const frame = { v: 1, raid: { planet: '2-5130', member: '1-5130', attacker: '1-88', fleet: '9-88' }, asks: ['raid', 'watch'], home: '2-8840', direct: false, note: '' };
  const covering = o => Object.assign({ event_id: '$nr1', room_id: '!nr:matrix.nr.test', poster: '1-5124', poster_name: 'Ashfall Ops', poster_rank: 1, at_ms: Date.now() - 90000, rally: frame, claim: null, closed: false, mine: null, my_answers: [], tally: { total: 3, keys: [] } }, o || {});
  let rallies = [covering()];
  const members0 = z.__FIX__.terminal_guild_members, cmd0 = z.__FIX__.mcp_guild_command;
  z.__FIX__.terminal_guild_members = a => { const v = members0(a);
    if (a.guildId === NR && v && Array.isArray(v.members)) v.members = v.members.map(x => (x && x.player_id === '1-5130' ? Object.assign({}, x, { under_attack: { by: '1-88', by_name: 'Kestrel', fleet: '9-88', home: '2-8840', observed_ms: Date.now() - 60000 } }) : x));
    return v; };
  z.__FIX__.mcp_guild_command = a => (a.guild === NR ? Object.assign(cmd0(a), { rallies: JSON.parse(JSON.stringify(rallies)) }) : cmd0(a));
  const sec = name => z.document.querySelector('#workspace [data-sec="' + name + '"]');
  const VERBS = ['WATCH', 'RALLY', 'ANSWER', 'CLAIM', 'RELEASE'], btns = () => [...sec('UNDER ATTACK').querySelectorAll('[role="button"], button')].map(b => b.textContent).filter(t => VERBS.includes(t));
  await open(z, '#lab/history/@1-5130/guild', 700);
  check('Z2 FOUNDER: Quill\'s raid has a rally: UNDER ATTACK says RALLY 3 ANSWERED · TARGET NO ONE YET; ANSWER and CLAIM, no second RALLY', /RALLY3 ANSWERED/.test(txt(sec('UNDER ATTACK'))) && /TARGETNO ONE YET/.test(txt(sec('UNDER ATTACK'))) && btns().join() === 'WATCH,ANSWER,CLAIM', txt(sec('UNDER ATTACK')) + ' ' + btns());
  await pressIn(z, sec('UNDER ATTACK'), 'ANSWER', 400);
  check('Z2 …ANSWER: its ticket: about Quill, raided by Kestrel, CONTRIBUTING, POSTS AS ASHFALL OPS 1-5124, nothing signed on the chain', /ANSWER THE RALLY/.test(txt(tk(z))) && /RAIDED BYKESTREL 1-88/.test(txt(tk(z))) && /ANSWERCONTRIBUTING/.test(txt(tk(z))) && /POSTS ASASHFALL OPS 1-5124/.test(txt(tk(z))) && /SIGNSNOTHING · A GUILD MESSAGE/.test(txt(tk(z))), txt(tk(z)));
  await pressIn(z, tk(z), 'ANSWER', 600);
  { const a = (last(z, 'mcp_rally_answer_as') || {}).args || {};
    check('Z2 …answered through the founder\'s session (0-16#1-5124), never the primary\'s', a.guild_id === KEY && a.event_id === '$nr1' && a.answer === ':contributing:' && a.on === true && !calls(z, 'mcp_rally_answer').length && /ANSWER RECORDED/.test(txt(tk(z))), JSON.stringify(a) + ' ' + txt(tk(z))); }
  rallies = [covering({ mine: ':contributing:', my_answers: [':contributing:'] })];
  await pressIn(z, tk(z), 'DONE', 600);
  check('Z2 …read again: YOUR ANSWER CONTRIBUTING; ANSWER gone, CLAIM stays', /YOUR ANSWERCONTRIBUTING/.test(txt(sec('UNDER ATTACK'))) && btns().join() === 'WATCH,CLAIM', txt(sec('UNDER ATTACK')) + ' ' + btns());
  await pressIn(z, sec('UNDER ATTACK'), 'CLAIM', 400);
  check('Z2 CLAIM: its ticket names their home and POSTS AS the founder', /CLAIM THE TARGET/.test(txt(tk(z))) && /TARGETKORRIN II/.test(txt(tk(z))) && /POSTS ASASHFALL OPS 1-5124/.test(txt(tk(z))), txt(tk(z)));
  await pressIn(z, tk(z), 'CLAIM', 600);
  { const a = (last(z, 'mcp_rally_claim_as') || {}).args || {};
    check('Z2 …claimed through the founder\'s session', a.guild_id === KEY && a.event_id === '$nr1' && a.release === false && !calls(z, 'mcp_rally_claim').length && /TARGET CLAIMED/.test(txt(tk(z))), JSON.stringify(a) + ' ' + txt(tk(z))); }
  rallies = [covering({ mine: ':contributing:', my_answers: [':contributing:'], claim: { player: '1-5124', name: 'Ashfall Ops' } })];
  await pressIn(z, tk(z), 'DONE', 600);
  check('Z2 …the target is the founder\'s: TARGET ASHFALL OPS · YOURS, RELEASE', /TARGETASHFALL OPS · YOURS/.test(txt(sec('UNDER ATTACK'))) && btns().join() === 'WATCH,RELEASE', txt(sec('UNDER ATTACK')) + ' ' + btns());
  // Another member holds it: no CLAIM.
  rallies = [covering({ claim: { player: '1-77', name: 'Pike' } })];
  await open(z, '#lab/history/@1-5130/overview', 400); await open(z, '#lab/history/@1-5130/guild', 700);
  check('Z2 …another member holds the target: TARGET PIKE, no CLAIM', /TARGETPIKE/.test(txt(sec('UNDER ATTACK'))) && btns().join() === 'WATCH,ANSWER', txt(sec('UNDER ATTACK')) + ' ' + btns());
  // The founder's session changed since the ticket opened: refused before anything is posted.
  rallies = [covering()];
  await open(z, '#lab/history/@1-5130/overview', 400); await open(z, '#lab/history/@1-5130/guild', 700);
  await pressIn(z, sec('UNDER ATTACK'), 'ANSWER', 400);
  const cmdNow = z.__FIX__.mcp_guild_command, sent = calls(z, 'mcp_rally_answer_as').length;
  z.__FIX__.mcp_guild_command = a => Object.assign(cmdNow(a), a.guild === NR ? { session_key: '0-16#1-9999' } : {});
  await pressIn(z, tk(z), 'ANSWER', 600);
  check('Z2 …a session that changed since the ticket opened: refused in words, nothing answered', calls(z, 'mcp_rally_answer_as').length === sent && /ACCOUNT OR GUILD CHANGED/i.test(txt(tk(z))), txt(tk(z)));
  z.__FIX__.mcp_guild_command = cmdNow;
  await pressIn(z, tk(z), 'CANCEL', 200);
}
// ── Z2: the guild you serve in: the covering rally answered as you (mcp_rally_answer), no POSTS AS ──
{
  const o = await start();
  const frame = { v: 1, raid: { planet: '2-5512', member: '1-4410', attacker: '1-88', fleet: '9-88' }, asks: ['watch'], home: '2-8840', direct: false, note: '' };
  const cmd0 = o.__FIX__.mcp_guild_command;
  o.__FIX__.mcp_guild_command = a => Object.assign(cmd0(a), { rallies: [{ event_id: '$oh1', room_id: '!oh:matrix.oh.test', poster: '1-12', poster_name: 'Sable', poster_rank: 1, at_ms: Date.now() - 60000, rally: frame, claim: null, closed: false, mine: null, my_answers: [], tally: { total: 12, keys: [] } }] });
  o.__FIX__.mcp_rally_answer = a => ({ ok: true, guild: '0-1', event_id: a.eventId, answer: a.answer });
  const sec = name => o.document.querySelector('#workspace [data-sec="' + name + '"]');
  await open(o, '#lab/history/@1-4410/guild', 700);
  check('Z2 OWN GUILD: Gannet\'s raid has a rally: RALLY 12 ANSWERED, ANSWER (no target asked, no CLAIM)', /RALLY12 ANSWERED/.test(txt(sec('UNDER ATTACK'))) && [...sec('UNDER ATTACK').querySelectorAll('[role="button"], button')].map(b => b.textContent).filter(t => ['WATCH', 'RALLY', 'ANSWER', 'CLAIM'].includes(t)).join() === 'WATCH,ANSWER', txt(sec('UNDER ATTACK')));
  await pressIn(o, sec('UNDER ATTACK'), 'ANSWER', 400);
  check('Z2 …its ticket has no POSTS AS (you speak as you)', /ANSWER THE RALLY/.test(txt(tk(o))) && !/POSTS AS/.test(txt(tk(o))), txt(tk(o)));
  await pressIn(o, tk(o), 'ANSWER', 600);
  { const a = (last(o, 'mcp_rally_answer') || {}).args || {};
    check('Z2 …answered as you through the guild you serve in (mcp_rally_answer)', a.eventId === '$oh1' && a.answer === ':contributing:' && a.on === true && !calls(o, 'mcp_rally_answer_as').length && /ANSWER RECORDED/.test(txt(tk(o))), JSON.stringify(a) + ' ' + txt(tk(o))); }
}
// ── Z: your devices drawn in place on your own IDENTITY tab (System's own screen and acts) ──
{
  const d = await boot({ hash: '#lab/history', rooms: ['sim', 'intel', 'system'], fixtures: ['shared', 'intel', 'objects'], extra });
  await open(d, '#lab/history/@1-194/identity', 600);
  const row = [...d.document.querySelectorAll('#workspace a')].find(a => a.textContent === 'OPEN' && /devices/i.test(a.getAttribute('aria-label') || ''));
  check('Z IDENTITY: DEVICES 2 PLAY AS YOU, OPEN draws them here (not a link to System)', !!row && !(row.getAttribute('href') || '').includes('#settings'), txt(page(d)).slice(0, 400));
  await press(d, row, 600);
  const devs = () => d.document.querySelector('#workspace [data-sec="DEVICES"]');
  check('Z …the devices list in place: each device, its rights, REMOVE · MAKE MAIN · EDIT, ADD A DEVICE; the address stays on the page', /DEVICES PLAY AS MERIDIAN|DEVICES PLAY AS YOU/.test(txt(devs())) && /THIS COMPUTER/.test(txt(devs())) && /PHONE/.test(txt(devs()))
    && /MAKE MAIN/.test(txt(devs())) && /ADD A DEVICE/.test(txt(devs())) && d.location.hash === '#lab/history/@1-194/identity' && !!calls(d, 'mcp_devices').length, txt(devs()).slice(0, 400));
  await pressIn(d, devs(), 'REMOVE', 500);
  check('Z …REMOVE on the phone: its ticket in place (System\'s own act)', /REMOVE A DEVICE/.test(txt(tk(d))) && last(d, 'mcp_chain_act_preview').args.act === 'address_revoke' && last(d, 'mcp_chain_act_preview').args.args.address === 'structs1phone0000000000000000000000000000', txt(tk(d)));
  await pressIn(d, tk(d), 'REMOVE', 500);
  check('Z …signed against its review, still on your page', JSON.stringify(last(d, 'mcp_chain_act_sign').args) === JSON.stringify({ act: 'address_revoke', args: { address: 'structs1phone0000000000000000000000000000' }, reviewed: d.__RK__('address_revoke') }) && d.location.hash === '#lab/history/@1-194/identity', JSON.stringify((last(d, 'mcp_chain_act_sign') || {}).args));
  await pressIn(d, tk(d), 'DONE', 500);
  check('Z …the list is read again after the act', calls(d, 'mcp_devices').length >= 2 && !!devs() && /PHONE/.test(txt(devs())));
  await pressIn(d, devs(), 'MAKE MAIN', 500);
  check('Z …MAKE MAIN: its ticket in place', last(d, 'mcp_chain_act_preview').args.act === 'primary_address' && /MAKE MAIN/.test(txt(tk(d))), txt(tk(d)));
  await pressIn(d, tk(d), 'CANCEL', 200);
  const add = [...devs().querySelectorAll('[role="button"]')].find(b => b.textContent === 'ADD A DEVICE');
  await press(d, add, 400);
  check('Z …ADD A DEVICE: a pairing code made here', /K7Q2-M9XD/.test(txt(devs())) && !!calls(d, 'mcp_device_code_create').length, txt(devs()).slice(-300));
  const close = [...d.document.querySelectorAll('#workspace a')].find(a => a.textContent === 'CLOSE' && /devices/i.test(a.getAttribute('aria-label') || ''));
  if (close) { const cancel = [...devs().querySelectorAll('a')].find(a => a.textContent === 'CANCEL'); if (cancel) { cancel.click(); await settle(d, 200); } }
  await press(d, close, 200);
  check('Z …CLOSE puts the list away', !d.document.querySelector('#workspace [data-sec="DEVICES"] .sui-data-card, #workspace [data-sec="DEVICES"] table'));
  await open(d, '#lab/history/@1-2917/identity', 500);
  check('Z a replicant\'s IDENTITY lists no devices (the devices play as you)', !/PLAY AS YOU/.test(txt(page(d))) && !(d.document.querySelector('#workspace [data-sec="DEVICES"]') || { children: [] }).children.length, txt(page(d)).slice(0, 300));
  // A failed read of the list says so in the backend's words, with a retry, in place.
  await open(d, '#lab/history/@1-194/identity', 500);
  const dev0 = d.__FIX__.mcp_devices;
  d.__FIX__.mcp_devices = () => { throw new Error('rpc error: devices unavailable'); };
  const again = [...d.document.querySelectorAll('#workspace a')].find(a => a.textContent === 'OPEN' && /devices/i.test(a.getAttribute('aria-label') || ''));
  await press(d, again, 500);
  check('Z …a list that cannot be read: the backend\'s words and a retry, on your page', /DEVICES UNAVAILABLE/i.test(txt(devs())) && /RETRY|TRY AGAIN/i.test(txt(devs())) && d.location.hash === '#lab/history/@1-194/identity', txt(devs()));
  d.__FIX__.mcp_devices = dev0;
}
// ── F9 (app round 9): FIRE's weapon choice and odds, the build preview's refusals, MOVE, POWER's draw ───────────
{
  const f = await start();
  const ftk = () => [...f.document.querySelectorAll('.sx-float')].at(-1) || null;
  const fpress = async (label, ms = 300) => { const b = [...f.document.querySelectorAll('#workspace .sx-dossier-acts .sui-screen-btn')].find(x => x.textContent.trim() === label || x.textContent.trim().startsWith(label + ' · ')); if (!b) throw Error('no ' + label); b.click(); await settle(f, ms); };
  const radio = (prefix, re) => { const i = [...ftk().querySelectorAll('input[type="radio"]')].find(x => x.name.startsWith(prefix) && re.test(x.parentElement.textContent)); i.checked = true; i.dispatchEvent(new f.Event('change')); };
  await go(f, '#lab/history/@5-2940'); await settle(f, 400);
  const pg = txt(f.document.querySelector('#workspace .sx-obj'));
  check('A3 a hull with two weapons (#79): ONE table under the readings, a row each: slot, weapon, shots, charge, reach, in reach; FIRE carries the charge', /WEAPONS · 2SLOTWEAPONSHOTSCHARGEREACHESIN REACHPRIMARYBOMBARDMENT1 TIMES 25LAND · WATER4SECONDARYMISSILE BATTERY1 TIMES 25SPACE1/.test(pg) && /ACTIONSGUARD · 1POWER OFFFIRE · 5SCRAP · 1/.test(pg) && !/CHARGE PER ACT/.test(pg), pg.slice(-500));
  await fpress('FIRE', 400);
  check('A3 FIRE: a weapon to choose; primary first, its targets, an armour-piercing hit through the Tank', /WEAPON1 · BOMBARDMENT · 52 · MISSILE BATTERY · 5IT DOESBOMBARDMENT · 2 DAMAGE · UNGUIDED · PIERCES ARMOUR/.test(txt(ftk())) && /TANK 5-79 · LAND · SURE · 3 → 1/.test(txt(ftk())), txt(ftk()));
  radio('weapon-', /MISSILE BATTERY/); await settle(f, 300);
  check('A3 …the secondary re-reads the shot for that weapon and lists what it reaches', calls(f, 'mcp_in_reach').at(-1).args.weapon === 'secondary' && /ORBITAL SHIELD GENERATOR 5-82 · SPACE · SURE · 6 → 4/.test(txt(ftk())) && !/TANK 5-79/.test(txt(ftk())) && /MISSILE BATTERY · 2 DAMAGE · GUIDED/.test(txt(ftk())), txt(ftk()));
  await pressIn(f, ftk(), 'FIRE', 300);
  check('A3 …and fires the weapon chosen', JSON.stringify(calls(f, 'mcp_struct_act').at(-1).args) === JSON.stringify({ player: '1-2917', action: 'attack', args: { player: '1-2917', attacker_id: '5-2940', target_id: '5-82', weapon: 'secondary' }, exactPlayer: true }), JSON.stringify(calls(f, 'mcp_struct_act').at(-1)));
  await pressIn(f, ftk(), 'DONE', 300);
  // Two weapons and a short battery: the mirror's refusal on the CHARGE row; FIRE answers it in those words and signs nothing.
  f.__CHARGE__ = 2;
  const sent = calls(f, 'mcp_struct_act').length;
  await fpress('FIRE', 400);
  check('A3 …short of charge: the refusal in the mirror\'s words on the ticket', /CHARGEATTACK 5-79 NOT SENT · CHARGE 2 OF 5 · BACK AT BLOCK 2,612,444/.test(txt(ftk())), txt(ftk()));
  await pressIn(f, ftk(), 'FIRE', 300);
  check('A3 …FIRE then says it and nothing is signed', calls(f, 'mcp_struct_act').length === sent && /NOT SENT · CHARGE 2 OF 5/.test(txt(ftk())), txt(ftk()));
  await pressIn(f, ftk(), 'CANCEL', 200);
  f.__CHARGE__ = 5;
  // The odds cannot be read: the ticket says so in the backend's words and still lists what the page sees in reach.
  const reach0 = f.__FIX__.mcp_in_reach;
  f.__FIX__.mcp_in_reach = () => { throw new Error('The galaxy is not read yet. Try again in a moment.'); };
  await go(f, '#lab/history/@5-2931'); await settle(f, 400);
  await fpress('FIRE', 400);
  check('A2 …odds unread: ODDS says why, no guessed health; the targets still listed', /ODDSNOT READ · THE GALAXY IS NOT READ YET/.test(txt(ftk())) && /ORE BUNKER 5-78 · LAND · 6/.test(txt(ftk())) && !/6 → 4/.test(txt(ftk())), txt(ftk()));
  await pressIn(f, ftk(), 'CANCEL', 200);
  f.__FIX__.mcp_in_reach = reach0;
  // MOVE: only the Command Ship's local gun changes reach; its guard's block is lost when it leaves their ambit.
  await go(f, '#lab/history/@5-1'); await settle(f, 400);
  await fpress('MOVE', 300);
  check('LOW MOVE: the Command Ship\'s gun then hits the new ambit only; the Battleship guarding it in space loses its block', /ITS GUN THEN HITSAIR ONLY/.test(txt(ftk())) && /BLOCKS LOSTBATTLESHIP 5-41/.test(txt(ftk())) && /CHARGE3 · HAVE 5 · EMPTIES/.test(txt(ftk())), txt(ftk()));
  await pressIn(f, ftk(), 'CANCEL', 200);
  check('LOW the POWER box: what it draws online is its PassiveDraw (the Behaviours catalogue), not a build figure', /POWERPOWERONDRAWS50WCHARGE4/.test(txt(f.document.querySelector('#workspace .sx-obj'))) && calls(f, 'mcp_profiles_get').length > 0, txt(f.document.querySelector('#workspace .sx-obj')).slice(0, 600));
  // A4: a build the chain refuses: its words on THE CHAIN row; BUILD answers them and signs nothing.
  await go(f, '#lab/history/@2-223/structs'); await settle(f, 500);
  f.__CHARGE__ = 0;
  await pressIn(f, f.document.querySelector('#workspace [data-empty="space-2"]'), 'BUILD', 400);
  check('A4 …refused: the chain\'s own words', /THE CHAINSTRUCT TYPE \(17\) REQUIRED CHARGE OF 1 FOR BUILD, BUT PLAYER \(1-194\) ONLY HAD 0/.test(txt(ftk())), txt(ftk()));
  const built = calls(f, 'mcp_struct_act').length;
  await pressIn(f, ftk(), 'BUILD', 300);
  check('A4 …BUILD signs nothing then', calls(f, 'mcp_struct_act').length === built && /ONLY HAD 0/.test(txt(ftk())));
  await pressIn(f, ftk(), 'CANCEL', 200);
  f.__CHARGE__ = 5;
  // Without the preview command, the rules mirror's charge check and what the page holds.
  const bp0 = f.__FIX__.mcp_build_preview;
  f.__FIX__.mcp_build_preview = () => { throw new Error('Command mcp_build_preview not found'); };
  await pressIn(f, f.document.querySelector('#workspace [data-empty="space-2"]'), 'BUILD', 400);
  check('A4 …no preview served: the mirror\'s check (mcp_ticket_preview build) and the charge the page holds', calls(f, 'mcp_ticket_preview').some(c => c.args.act === 'build' && c.args.args.struct_type === 'Orbital Shield Generator') && /CHARGE1 · HAVE 4 · EMPTIES/.test(txt(ftk())) && /THE CHAINNOT CHECKED/.test(txt(ftk())), txt(ftk()));
  await pressIn(f, ftk(), 'CANCEL', 200);
  f.__FIX__.mcp_build_preview = bp0;
}
// ── No markup from strings; no vendor names; no DOSSIER word on screen ──────────
{
  const fs = await import('node:fs');
  const src = ['frontend/console/objects.js', 'frontend/console/dossier.js'].map(f => fs.readFileSync(new URL('../../' + f, import.meta.url), 'utf8')).join('\n');
  check('no innerHTML / outerHTML / insertAdjacentHTML / document.write in the object pages', !/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(src));
  check('the word DOSSIER is on no page', ![...w.document.querySelectorAll('#workspace *')].some(n => n.children.length === 0 && /DOSSIER/.test(n.textContent)));
}

// ── R10G: EXPLORE's YOU ONLINE (PlanetExplore ReadinessCheck) and FIRE's line of reach (isReachable) ───────────────
{
  const recs = { '1-500': { Player: { id: '1-500', substationId: '4-9' }, gridAttributes: { capacity: '1000', load: '1500', structsLoad: '100' } }, '4-9': { gridAttributes: { connectionCapacity: '700' } },
    '1-501': { Player: { id: '1-501', substationId: '' }, gridAttributes: { capacity: '1000', load: '1500', structsLoad: '0' } } };
  const w = await start('#lab/history', { mcp_object_records: a => ({ records: (a.ids || []).map(id => (recs[id] ? { id, record: recs[id] } : { id, error: 'object not found', absent: true })) }) });
  await settle(w, 200);
  const O = w.ObjPages;
  const on = await O.onlineNow('1-500'), off = await O.onlineNow('1-501'), unread = await O.onlineNow('1-502');
  check('R10G onlineNow: load + structsLoad within capacity + the station share is online; past it, offline in the chain\'s words; unread is unread',
    on.online === true && off.online === false && off.words === 'player (1-501) is offline due to power' && unread.online === null, JSON.stringify([on, off, unread]));
  /* Breakwater-like reading: the owner 1-5 at home, the raider 1-7 first in line, 1-9 behind it. */
  const u = (id, owner, category, side, ambit = 'land') => ({ id, owner, category, side, ambit, built: true, destroyed: false, hidden: false });
  const snap = { owner: '1-5', raider_id: '1-7', structs: [u('5-1', '1-5', 'planet', 'defender'), u('5-2', '1-5', 'fleet', 'defender'), u('5-3', '1-7', 'fleet', 'attacker'), u('5-4', '1-9', 'fleet', 'attacker')] };
  const S_ = id => snap.structs.find(x => x.id === id);
  check('R10G inLine: the planet and its home fleet reach the first visiting fleet only', O.inLine(snap, S_('5-1'), S_('5-3')) && !O.inLine(snap, S_('5-1'), S_('5-4')) && O.inLine(snap, S_('5-2'), S_('5-3')) && !O.inLine(snap, S_('5-2'), S_('5-4')));
  check('R10G inLine: the first visitor reaches the whole planet; one further back no planet struct', O.inLine(snap, S_('5-3'), S_('5-1')) && O.inLine(snap, S_('5-3'), S_('5-2')) && !O.inLine(snap, S_('5-4'), S_('5-1')) && !O.inLine(snap, S_('5-4'), S_('5-2')));
}
// ── Round 4 (the canvas's fixes, ported): one page per object ────────────────
{
  const R4 = (() => { const base = { planet_id: '2-223' }; return base; })();
  const fixOf = w0 => w0.__FIX__;
  const r = await start();
  const F = fixOf(r), state0 = F.mcp_raid_state, rec0 = F.mcp_object_records, bp0 = F.mcp_build_preview;
  const dock = mut => a => { const v = state0(a); if (v && v.snapshot && v.snapshot.planet_id === '2-223') mut(v.snapshot); return v; };
  // #76: a rival raiding the planet a struct of yours stands on leads the page, under the heading, in the alarm tone.
  F.mcp_raid_state = dock(s => Object.assign(s, { raid_status: 'ongoing', raider_id: '1-88', raider_name: 'Kestrel', raiding_fleet: '9-88' }));
  await open(r, '#lab/history/@5-2', 400);
  const al = r.document.querySelector('#workspace [data-alert="raid"]');
  check('#76 STRUCT: KESTREL IS RAIDING DOCKSIDE leads the body as a destructive inline alert, WATCH beside it', !!al && /KESTREL IS RAIDING DOCKSIDE/.test(txt(al)) && !!al.querySelector('.sui-message-inline-alert.sui-mod-destructive') && /WATCH/.test(txt(al))
    && r.document.querySelector('#workspace .sx-dossier-body').firstElementChild.contains(al) && !/IS RAIDING/.test(txt(r.document.querySelector('#workspace .sx-dossier-acts'))), txt(page(r)).slice(0, 400));
  F.mcp_raid_state = state0;
  { const q = await start(); await open(q, '#lab/history/@5-2', 400);
    check('#76 …no raid, no alert', !q.document.querySelector('#workspace [data-alert="raid"]') && /ORE EXTRACTOR/.test(txt(page(q)))); }
  // #77: GUARD names the guard in its title and calls the pick PROTECTS.
  await open(r, '#lab/history/@5-1', 400);
  await press(r, act(r, 'GUARD'), 300);
  check('#77 GUARD: titled COMMAND SHIP 5-1 GUARDS; STANDS IN · NOW GUARDS · PROTECTS (the pick) · BLOCKS · COUNTERS · CHARGE; no row that reads as the target', /^COMMAND SHIP 5-1 GUARDSSTANDS INSPACENOW GUARDSNOTHINGPROTECTS/.test(txt(tk(r))) && /BLOCKS.*COUNTERS.*CHARGE1 · HAVE 5 · EMPTIES/.test(txt(tk(r))) && !/GUARD WHOM|PICKED/.test(txt(tk(r))), txt(tk(r)));
  await pressIn(r, tk(r), 'CANCEL', 200);
  // #80: CANCEL BUILD is the only cancel: STOPS on the row, KEEP BUILDING to put the ticket away.
  const seen = []; const t0 = r.Shell.ticket; r.Shell.ticket = o => { seen.push(o); return t0(o); };
  await open(r, '#lab/history/@5-212', 400);
  await press(r, act(r, 'CANCEL BUILD'), 300);
  check('#80 CANCEL THE BUILD: the row says what STOPS (the id held whole), the dismiss is KEEP BUILDING, the commit the only CANCEL BUILD', /^CANCEL THE BUILDSTOPSCRUISER 5-212FREESWATER SLOT 2THE PROOFSTOPS · ITS WORK IS LOST/.test(txt(tk(r))) && seen.at(-1).cancel === 'KEEP BUILDING' && seen.at(-1).verb === 'CANCEL BUILD'
    && !!tk(r).querySelector('.ds-id') && tk(r).querySelector('.ds-id').textContent === '5-212', txt(tk(r)));
  await press(r, [...tk(r).querySelectorAll('a')].find(a => /^(CANCEL|KEEP BUILDING)$/.test(a.textContent.trim())), 200);
  r.Shell.ticket = t0;
  // #81: your replicant's raid is drawn in the accent, not the alarm tone.
  await open(r, '#lab/history/@9-2917', 400);
  { const k = r.document.querySelector('#workspace .sx-dossier-loud');
    check('#81 FLEET · RAIDING of yours: the kind line in the accent (teal = you), never the alarm tone; the raid STATE likewise', !!k && /FLEET · RAIDING/.test(k.textContent) && k.dataset.tone === 'solid' && !k.classList.contains('sui-text-destructive') && !r.document.querySelector('#workspace [data-sec="RAID"] .sui-text-destructive'), k && k.outerHTML); }
  // #69: the raid's commit carries the plan in the opener's primary.
  await open(r, '#lab/history/@2-8840', 400);
  await press(r, acts(r)[0], 400);
  { const go = [...tk(r).querySelectorAll('a, button')].find(x => x.textContent.trim().startsWith('RAID'));
    check('#69 RAID commit: RAID · 124 ORE · NO CHARGE in the primary (a raid destroys nothing of ours)', !!go && go.textContent.trim() === 'RAID · 124 ORE · NO CHARGE' && go.classList.contains('sui-mod-primary') && !go.classList.contains('sui-mod-destructive'), go && go.className); }
  await pressIn(r, tk(r), 'CANCEL', 200);
  // #71: a build the chain refuses because the Command Ship is offline offers the fix, live, in BUILD's place.
  F.mcp_raid_state = dock(s => { s.structs.find(x => x.id === '5-1').online = false; });
  F.mcp_build_preview = a => Object.assign(bp0(a), { ok: false, command_online: false, refusals: [{ code: 'command_offline', words: 'command ship (5-1) is offline' }] });
  await open(r, '#lab/history/@2-223/structs', 400);
  await pressIn(r, $(r, '#workspace [data-empty="space-2"]'), 'BUILD', 400);
  { const go = [...tk(r).querySelectorAll('a, button')].find(x => /^POWER ON/.test(x.textContent.trim()));
    check('#71 BUILD refused for an offline Command Ship: the live primary commit is POWER ON 5-1 · 2 CHARGE (no dead BUILD); the Command Ship row is a warning', !!go && go.textContent.trim() === 'POWER ON 5-1 · 2 CHARGE' && go.classList.contains('sui-mod-primary') && !go.hasAttribute('aria-disabled')
      && /COMMAND SHIP5-1 · OFFLINE · NO BUILD STARTS/.test(txt(tk(r))) && !!tk(r).querySelector('.sx-ticket-value.sui-text-warning, .sx-ticket-value .sui-text-warning') && ![...tk(r).querySelectorAll('a, button')].some(x => x.textContent.trim() === 'BUILD'), txt(tk(r)));
    await press(r, go, 300);
    check('#71 …it signs the power-on of that Command Ship', JSON.stringify(last(r, 'mcp_struct_act').args) === JSON.stringify({ player: '1-194', action: 'activate', args: { player: '1-194', struct_id: '5-1' }, exactPlayer: true }), JSON.stringify(last(r, 'mcp_struct_act').args)); }
  await pressIn(r, tk(r), 'DONE', 300);
  F.mcp_raid_state = state0; F.mcp_build_preview = bp0;
  // #73 / #74: EXPLORE AWAY from a drained planet. Others' fleets sent away by id, held whole; your own comes along.
  F.mcp_raid_state = dock(s => { s.fleets = ['9-194', '9-2917', '9-104471']; });
  const recs = over => a => ({ source: 'Configured chain LCD', records: (a.ids || []).map(id => id === '2-223' ? { id, record: { Planet: { id, owner: '1-194', status: 'complete' }, gridAttributes: { ore: '0' } }, height: 2612440 }
    : id === '1-194' ? { id, record: { Player: { id, substationId: '4-12' }, gridAttributes: { capacity: '1000000', load: '600000', structsLoad: String(over ? 900000 : 100000) } }, height: 2612440 }
    : id === '4-12' ? { id, record: { Substation: { id }, gridAttributes: { connectionCapacity: '0' } }, height: 2612440 } : rec0({ ids: [id] }).records[0]) });
  F.mcp_object_records = recs(false);
  await open(r, '#lab/history/@2-223', 500);
  await press(r, act(r, 'EXPLORE AWAY'), 500);
  check('#73 EXPLORE AWAY: SENT AWAY names the others\' fleets by id, each id in a span that never wraps; your own fleet is not among them', /SENT AWAY2 FLEETS · 9-2917 · 9-104471/.test(txt(tk(r))) && [...tk(r).querySelectorAll('.ds-id')].map(x => x.textContent).join() === '9-2917,9-104471' && /YOU ONLINEYES/.test(txt(tk(r))), txt(tk(r)));
  await press(r, [...tk(r).querySelectorAll('a, button')].find(x => /^(CLOSE|CANCEL)$/.test(x.textContent.trim())), 200);
  F.mcp_object_records = recs(true);
  await open(r, '#lab/history/@2-223', 500);
  await press(r, act(r, 'EXPLORE AWAY'), 600);
  { const go = [...tk(r).querySelectorAll('a, button')].find(x => /^POWER OFF/.test(x.textContent.trim()));
    check('#74 EXPLORE AWAY while offline: the fix is the live primary commit with its computed plan (the smallest struct whose draw covers the 500 W over: POWER OFF ORE EXTRACTOR · 500W); YOU ONLINE NO in warning, never red', !!go && go.textContent.trim() === 'POWER OFF ORE EXTRACTOR · 500W' && go.classList.contains('sui-mod-primary')
      && /YOU ONLINENO · OFFLINE DUE TO POWER/.test(txt(tk(r))) && /OVER BY500W/.test(txt(tk(r))) && /POWER OFFORE EXTRACTOR 5-2/.test(txt(tk(r))) && /THENEXPLORE/.test(txt(tk(r))) && !tk(r).querySelector('.sx-ticket-value.sui-text-destructive, .sx-ticket-value .sui-text-destructive'), txt(tk(r)) + ' | ' + (go && go.textContent));
    await press(r, go, 300);
    check('#74 …it signs the power-off of that one struct', JSON.stringify(last(r, 'mcp_chain_act_sign').args.args) === JSON.stringify({ struct_ids: ['5-2'] }) && last(r, 'mcp_chain_act_sign').args.act === 'struct_power_off', JSON.stringify(last(r, 'mcp_chain_act_sign').args)); }
  F.mcp_object_records = rec0; F.mcp_raid_state = state0;
}
done();
