// The dossier: ONE page per object in Intel ▸ Dossier (frontend/console/dossier.js), and the awards rules it
// draws from (frontend/console/awards.js). The cast is fictional: MERIDIAN of OUTER HARBOUR is you, KESTREL of
// TIDEWRIGHT a rival (scripts/console-fixtures/intel.js).
//
//   node scripts/harness-tests/sx-dossier.test.mjs
import { boot, calls, settle, check, done, go } from './_sx.mjs';
import { readFileSync } from 'node:fs';

const extra = ['frontend/console/dossier.js', 'frontend/console/needs.js'];
const start = (fix, hash = '#sim') => boot({ hash, rooms: ['sim', 'intel'], fixtures: ['shared', 'intel'], extra, fix });
const page = w => w.document.querySelector('#workspace .sx-dossier');
const floats = w => [...w.document.querySelectorAll('.sx-float')];
const txt = n => (n ? n.textContent.replace(/\s+/g, ' ').trim() : '');
const open = async (w, hash, ms = 140) => { await go(w, hash); await settle(w, ms); return page(w); };
const sec = (w, name) => [...page(w).querySelectorAll('[data-sec]')].find(s => s.dataset.sec === name) || null;
const secs = w => [...page(w).querySelectorAll('.sx-sec[data-sec]')].map(s => s.dataset.sec);
const acts = w => [...page(w).querySelectorAll('.sx-dossier-do .sui-screen-btn')].map(b => b.textContent);
const press = async (w, root, label) => { const a = [...root.querySelectorAll('a')].find(x => x.textContent.trim() === label); if (!a) throw Error('no action ' + label + ' in: ' + txt(root)); a.click(); await settle(w, 80); };
const last = (w, cmd) => calls(w, cmd).at(-1);
const state = w => txt(page(w).querySelector('.sx-dossier-state'));
const back = w => page(w).querySelector('.sx-dossier-back');

// ── The rules (awards.js) ────────────────────────────────────────────────────
let w = await start();
{
  const A = w.ConsoleAwards, mine = w.__FIX__.terminal_achievements({ player: '1-194' }).counters, theirs = w.__FIX__.terminal_achievements({ player: '1-88' }).counters;
  check('the ladders are in the units shown', JSON.stringify(A.LADDERS) === JSON.stringify({ default: [1, 10, 50, 250, 1000, 5000], rare: [1, 3, 10, 25, 50, 100], damage: [10, 100, 500, 2000, 10000, 50000], ore: [100, 1000, 5000, 25000, 100000, 500000], alpha: [1, 10, 100, 1000, 10000, 100000], feat: [1] }));
  check('33 awards: 24 in six families, 4 FIRES FROM ambits, 5 feats; the three losses are not among them', A.TOTAL === 33 && A.FAMILIES.reduce((n, f) => n + f.rows.length, 0) === 24 && A.FROM.length === 4 && A.FEATS.length === 5
    && A.LOSSES.map(l => l.key).join() === 'ore_forfeited,structs_lost,damage_taken' && A.LOSSES.every(l => !A.BY_KEY[l.key]));
  check('each family\'s FIRST row is its defining counter', A.FAMILIES.map(f => f.rows[0].key).join() === 'raids_won,kills,damage_dealt,raids_repelled,alpha_refined,structs_built' && A.BY_KEY.raids_repelled.family === 'def');
  check('Alpha counters are μAlpha against a ladder in α: 2,418α is tier IV, 999α tier III, and NEXT AT is in the counter\'s unit', A.tierOf(2418e6, A.BY_KEY.alpha_refined).tier === 4 && A.tierOf(999e6, A.BY_KEY.alpha_refined).tier === 3 && A.tierOf(2418e6, A.BY_KEY.alpha_refined).next === 1e10);
  check('ore is counted as it is shown: 4,120 ore is tier II, 99 none', A.tierOf(4120, A.BY_KEY.ore_seized).tier === 2 && A.tierOf(99, A.BY_KEY.ore_seized).tier === 0);
  check('the standing is the tier of each family\'s ONE defining counter', A.standing(mine).map(s => s.roman).join() === 'II,II,II,I,IV,III' && A.standing(theirs).map(s => s.roman).join() === 'IV,III,III,I,II,III');
  check('…a family whose other counters are high stands on its defining counter alone', A.standing({ raids_won: 0, ore_seized: 900000, raids_launched: 9000 })[0].roman === '0' && A.standing({ ore_seized: 900000 })[0].unknown === true);
  check('absent is not zero: unread is — and unknown; read and zero is 0', A.standing({ kills: 0 }).map(s => s.roman).join() === '—,0,—,—,—,—' && A.read({ kills: 0 }, 'kills') === 0 && A.read({}, 'kills') === null);
  check('the TITLE is the family with the highest tier, as a noun', A.title(mine) === 'INDUSTRIALIST IV' && A.title(theirs) === 'RAIDER IV');
  check('…the earlier family when level; none when all are 0 or unread', A.title({ raids_won: 12, kills: 12, structs_built: 12 }) === 'RAIDER II' && A.title({ kills: 12, structs_built: 12 }) === 'DESTROYER II' && A.title({ raids_won: 0, kills: 0 }) === '' && A.title({}) === '');
  check('the six titles', A.FAMILIES.map(f => f.title.toUpperCase()).join() === 'RAIDER,DESTROYER,GUNNER,DEFENDER,INDUSTRIALIST,BUILDER');
  check('losses are not awards: a record of losses alone holds 0 of 33', A.earned({ ore_forfeited: 99999, structs_lost: 500, damage_taken: 90000 }) === 0 && A.earned(mine) === 25 && A.earned(theirs) === 29);
  check('top awards: tier first, the rare ladder first among equals, then the defining counter, then family order; one a family', A.top(mine, 3).map(e => e.row.key + ' ' + e.tier).join() === 'alpha_refined 4,structs_built 3,cmd_kills 2'
    && A.top(theirs, 3).map(e => e.row.key + ' ' + e.tier).join() === 'cmd_kills 4,raids_won 4,damage_dealt 3');
  check('…never a feat, a loss, an ambit figure, RAIDS LAUNCHED or SHOTS FIRED', A.top({ raids_launched: 9000, shots_fired: 90000, feat_payback: 4, structs_lost: 900, damage_from_space: 90000, kills: 1 }, 3).map(e => e.row.key).join() === 'kills');
  check('the standing in words leads with the title', A.words(theirs) === 'RAIDER IV · DESTRUCTION III · GUNNERY III' && A.words({}) === '');
  const v = A.versus(mine, theirs);
  check('versus: the six defining counters like for like; the leader is the larger figure', v.rows.map(r => r.leader).join() === 'b,b,b,even,a,a' && JSON.stringify(v.lead) === '{"a":2,"b":3,"even":1,"unknown":0}');
  check('…a counter one side never read has no leader', A.versus({ kills: 3 }, { kills: 0, raids_won: 2 }).rows.slice(0, 2).map(r => r.leader).join() === 'unknown,a');
}

// ── Opening it: the route, the redirects, BACK ───────────────────────────────
await go(w, '#armada/orders/targets');
w.Shell.dossier('1-88'); await settle(w, 160);
check('Shell.dossier opens the page (no float), under Intel ▸ Dossier', w.location.hash === '#lab/dossier/1-88' && !!page(w) && !floats(w).length && w.document.querySelector('.sui-screen-nav-item.sui-mod-active').textContent === 'DOSSIER');
check('BACK names the place the player came from', txt(back(w)) === 'TARGETS' && back(w).getAttribute('aria-label') === 'Back to TARGETS');
await press(w, page(w), 'KORRIN II');
check('a name on the page opens that object\'s page, and BACK names the dossier it came from', w.location.hash === '#lab/dossier/2-8840' && txt(back(w)) === 'KESTREL');
back(w).click(); await settle(w, 160);
check('BACK returns there, and that page still knows where IT came from', w.location.hash === '#lab/dossier/1-88' && txt(back(w)) === 'TARGETS');
await press(w, page(w), 'AWARDS 29');
check('changing the view keeps the origin', w.location.hash === '#lab/dossier/1-88/awards' && txt(back(w)) === 'TARGETS');
back(w).click(); await settle(w, 120);
check('…and BACK leaves the dossier for it', w.location.hash === '#armada/orders/targets');
for (const [from, word] of [['#guild/diplomacy/0-2', 'DIPLOMACY'], ['#energy/grid/4-12', 'GRID'], ['#comms/inbox', 'MESSAGES'], ['#sim', 'SIM']]) {
  await go(w, from); await open(w, '#lab/dossier/0-2');
  check('BACK from ' + from + ' says ' + word, txt(back(w)) === word, txt(back(w)));
}
{
  const fresh = await start(null, '#lab/dossier/1-88');
  await settle(fresh, 140);
  check('a page opened with nothing before it has no BACK', !!page(fresh) && !back(fresh));
}
for (const [old, now] of [['#lab/lookup/object/1-88', '#lab/dossier/1-88'], ['#lab/lookup/2-8840', '#lab/dossier/2-8840'], ['#lab/record/1-88', '#lab/dossier/1-88/awards'], ['#lab/record/hulls/1-88', '#lab/dossier/1-88/hulls'],
  ['#lab/record/versus/1-88', '#lab/dossier/1-88/versus'], ['#lab/record/versus/1-194/1-88', '#lab/dossier/1-88/versus/1-194'], ['#lab/record', '#lab/dossier/1-194/awards'], ['#lab/record/hulls', '#lab/dossier/1-194/hulls'],
  ['#lab/record/versus', '#lab/dossier/1-194/versus'], ['#lab/record/lookup/object/0-2', '#lab/dossier/0-2'], ['#lab/lookup/find/kes', '#lab/dossier/find/kes'], ['#intel/record/1-88', '#lab/dossier/1-88/awards']]) {
  await open(w, old);
  check(old + ' redirects to ' + now, w.location.hash === now && !!page(w), w.location.hash);
}
check('…and the redirected page is the page: the view asked for is the one on show', page(w).dataset.view === 'awards' && page(w).querySelector('.sx-dossier-views [aria-current]').dataset.view === 'awards');

// ── A player: a rival whose planet is open ───────────────────────────────────
let p = await open(w, '#lab/dossier/1-88'), t = txt(p);
check('the frame, in order: control line, header band, body, DO, CHAIN RECORD', [...p.children].filter(n => !n.hidden && n.childNodes.length).map(n => n.className.split(' ').find(c => c.startsWith('sx-dossier-'))).join() === 'sx-dossier-ctl,sx-dossier-hero,sx-dossier-body,sx-dossier-foot'
  && [...p.querySelector('.sx-dossier-foot').children].filter(n => n.childNodes.length).map(n => (n.classList.contains('sx-dossier-do') ? 'do' : 'chain')).join() === 'do,chain');
check('the control line: BACK, the four views (the awards count on AWARDS), the FIND door', [...p.querySelectorAll('.sx-dossier-views a')].map(a => a.textContent + ' ' + a.getAttribute('href')).join(' | ') === 'OVERVIEW #lab/dossier/1-88 | AWARDS 29 #lab/dossier/1-88/awards | HULLS #lab/dossier/1-88/hulls | VERSUS #lab/dossier/1-88/versus'
  && !!p.querySelector('.sx-dossier-finddoor') && !p.querySelector('.sx-dossier-ctl input'));
check('the header: the name in the display face as a heading, the TITLE badge, n OF 33', p.querySelector('.sx-dossier-name [role="heading"]').textContent === 'KESTREL' && p.querySelector('.sx-dossier-name [role="heading"]').classList.contains('sui-text-display')
  && txt(p.querySelector('.sx-dossier-badge')) === 'RAIDER IV' && txt(p.querySelector('.sx-dossier-count')) === 'AWARDS29 OF 33' && p.querySelector('.sx-dossier-count').getAttribute('href') === '#lab/dossier/1-88/awards');
check('…its doors: message, send, the map of the planet by name', [...p.querySelectorAll('.sx-dossier-doors a')].map(a => a.getAttribute('aria-label')).join(' | ') === 'Message Kestrel | Send to Kestrel | Map of Korrin II');
check('the second line: id, guild, rank, the guild\'s stance word, power, last act', /^1-88 ?· ?TIDEWRIGHT ?· RANK 3 ?RIVAL ?WAR PLAN ?POWERED ?LAST ACT ?2 H$/.test(state(w)), state(w));
check('…the guild is a door to the guild\'s page; never "ENEMY"', [...p.querySelectorAll('.sx-dossier-state a')].some(a => a.textContent === 'TIDEWRIGHT' && a.getAttribute('href') === '#lab/dossier/0-2') && !/ENEMY/.test(t));
{
  const fams = [...p.querySelectorAll('.sx-standing .sx-standing-fam')];
  check('the standing row: six emblems, the tier of each family\'s defining counter', fams.length === 6 && fams.map(f => f.querySelector('.sx-standing-num').textContent).join() === 'IV,III,III,I,II,III' && fams.map(f => f.querySelector('.sx-standing-name').textContent).join() === 'RAIDING,DESTRUCTION,GUNNERY,DEFENSE,INDUSTRY,CONSTRUCTION'
    && fams[0].getAttribute('aria-label') === 'Raiding, tier 4 of 6' && fams.every(f => f.dataset.state === 'held' && f.querySelectorAll('.sx-award-pips i').length === 6) && fams[0].querySelectorAll('.sx-award-pips i.sx-on').length === 4);
}
check('stat tiles for a rival: ORE STORED with the planet and OPEN, RAIDS WON of launched, KILLS, LAST ACT', [...p.querySelectorAll('.sx-dossier-tile')].map(x => txt(x)).join(' | ') === 'ORE STORED124KORRIN II · OPEN | RAIDS WON264OF 402 | KILLS21231 COMMAND SHIPS | LAST ACT2 H', [...p.querySelectorAll('.sx-dossier-tile')].map(x => txt(x)).join(' | '));
check('…the ore of an open rival is in the warning tone', p.querySelector('[data-tile="ORE STORED"] .sui-text-display').classList.contains('sui-text-warning'));
check('the sections of a rival, in their columns', secs(w).join() === 'OWNS,BETWEEN YOU,TOP AWARDS,RECENT' && p.querySelectorAll('.sx-dossier-cols > .sx-dossier-col').length === 3, secs(w).join());
check('OWNS: the planet by NAME with its state, shield and Command Ship; the fleet and where it is; power', /^OWNSKORRIN IIOPENSHIELD80COMMAND SHIPAWAYFLEETAT2-8812SLOTS8 OF 16STRUCTS15POWER7\.2KWOF9\.0KW$/.test(txt(sec(w, 'OWNS'))) && sec(w, 'OWNS').querySelector('.sx-place').getAttribute('href') === '#lab/dossier/2-8840'
  && !!sec(w, 'OWNS').querySelector('.sx-planet-door[data-planet="2-8840"]'), txt(sec(w, 'OWNS')));
check('BETWEEN YOU: the stance, raids each way as WON n OF m, ore each way, what they did to you, the last contact', /^BETWEEN YOURIVALBY YOUON YOURAIDS WON1 OF 21 OF 3ORE912212HIT YOU5 TIMESSTRUCTS YOU LOST4LASTUNDER WAYAFTER ACTION$/.test(txt(sec(w, 'BETWEEN YOU'))), txt(sec(w, 'BETWEEN YOU')));
check('TOP AWARDS: three, one a family, each with its figure and tier', [...sec(w, 'TOP AWARDS').querySelectorAll('.sx-dossier-top-award')].map(r => r.dataset.key + ' ' + txt(r)).join(' | ') === 'cmd_kills CMD KILLS31IV | raids_won RAIDS WON264IV | damage_dealt DAMAGE DEALT1,840III', txt(sec(w, 'TOP AWARDS')));
check('RECENT: the last acts the app holds of them, newest first, with ages; what they did to you in the alarm tone', /^RECENTKESTREL RAIDED 2-8812 · 5-44 · HP 6 → 4 · 0 ORE TAKEN4 MINRAID 2-8812 · ATTACKER LEFT4 MINALL HISTORY$/.test(txt(sec(w, 'RECENT'))) && sec(w, 'RECENT').querySelector('.sui-text-label').classList.contains('sui-text-destructive')
  && [...sec(w, 'RECENT').querySelectorAll('a')].at(-1).getAttribute('href') === '#lab/operations/player/1-88', txt(sec(w, 'RECENT')));
check('DO on a raidable rival: the raid first, with the prize on it', acts(w)[0] === 'RAID KORRIN II · 124 ORE' && acts(w).slice(1, 5).join() === 'MESSAGE,SEND,CHALLENGE,WATCH KORRIN II' && p.querySelector('.sx-dossier-do .sui-screen-btn').classList.contains('sui-mod-primary'), acts(w).join());
check('nothing is written before an act is pressed', calls(w, 'mcp_config_set').length === 0 && calls(w, 'sim_address_open').length === 0);

// CHAIN RECORD: shut, then opened
{
  const chain = () => p.querySelector('.sx-dossier-chain');
  check('CHAIN RECORD is the last thing on the page, shut: its field count, COPY ADDRESS and SHOW', p.querySelector('.sx-dossier-foot').lastElementChild.contains(chain()) && /^CHAIN RECORD18 FIELDSCOPY ADDRESSSHOW$/.test(txt(chain())) && chain().dataset.open === 'false' && !p.querySelector('.sx-dossier-fields')
    && !/structs1kestrel/.test(t) && JSON.stringify(last(w, 'mcp_object_records').args) === '{"ids":["1-88"]}', txt(chain()));
  await press(w, p, 'SHOW');
  const fields = [...p.querySelectorAll('.sx-dossier-field')].map(f => txt(f));
  check('…opened it is the chain\'s own field names and values, as stored', chain().dataset.open === 'true' && fields.length === 18 && fields.includes('primaryAddressstructs1kestrel0q9x2m7') && fields.includes('guildId0-2') && fields.includes('lastAction2611240') && fields.includes('rocks.amount250000000')
    && /COPY ALL/.test(txt(chain())) && /HIDE/.test(txt(chain())), fields.join(' | '));
  await press(w, p, 'HIDE');
  check('…and shuts again', chain().dataset.open === 'false' && !p.querySelector('.sx-dossier-fields'));
}

// the acts
await press(w, p, 'RAID KORRIN II · 124 ORE');
check('RAID opens the ticket the Targets screen uses, on that planet', w.location.hash === '#armada/raid/2-8840');
p = await open(w, '#lab/dossier/1-88');
await press(w, p, 'WATCH KORRIN II');
check('WATCH opens the planet on the map', last(w, 'mcp_raid_view_open')?.args.planetId === '2-8840' || w.location.hash === '#map/2-8840', w.location.hash);
p = await open(w, '#lab/dossier/1-88');
await press(w, p, 'CHALLENGE');
check('CHALLENGE opens the simulator addressed to them', last(w, 'sim_address_open')?.args.playerId === '1-88');
await press(w, p, 'NEVER RAID THEM');
check('protecting goes through the ticket first', /NEVER RAID THEM/.test(txt(floats(w).at(-1))) && /PROTECT/.test(txt(floats(w).at(-1))) && calls(w, 'mcp_config_set').length === 0);
await press(w, floats(w).at(-1), 'PROTECT');
check('the ticket signs the protected-list change with what was read', JSON.stringify(last(w, 'mcp_config_set')?.args) === JSON.stringify({ domain: 'combat_lists', payload: { kind: 'protected', id: '1-88', action: 'add', expected: false } }), JSON.stringify(last(w, 'mcp_config_set')));
await press(w, floats(w).at(-1), 'DONE'); await settle(w, 140);
check('after the write the page is read again: NEVER RAIDED, and a protected player\'s planet is no longer offered as a raid', /NEVER RAIDED/.test(state(w)) && acts(w).includes('ALLOW RAIDS ON THEM') && acts(w)[0] === 'MESSAGE', acts(w).join());
await press(w, page(w), 'MUTE THE RIVALRY');
await press(w, floats(w).at(-1), 'MUTE');
check('muting a rivalry sends the grudge mute', JSON.stringify(last(w, 'mcp_config_set')?.args.payload) === JSON.stringify({ kind: 'grudge', id: '1-88', action: 'mute' }));
await press(w, floats(w).at(-1), 'DONE'); await settle(w, 140);
check('the muted rivalry is shown and can be unmuted', /WAR PLAN · MUTED/.test(state(w)) && acts(w).includes('UNMUTE THE RIVALRY'));
await press(w, page(w), 'SEND');
check('SEND carries the recipient', w.location.hash === '#energy/vault/to/1-88', w.location.hash);
{
  const refused = await start({ mcp_config_set: () => { throw new Error('Player protection changed. Refresh target lists.'); } });
  await open(refused, '#lab/dossier/1-88');
  await press(refused, page(refused), 'NEVER RAID THEM');
  await press(refused, floats(refused).at(-1), 'PROTECT');
  check('a refused write is shown in its own words', /PLAYER PROTECTION CHANGED/.test(txt(floats(refused).at(-1))));
}

// ── Stance words ─────────────────────────────────────────────────────────────
{
  const stance = async (lists, id = '1-88') => { const s = await start({ mcp_war_bundle: () => ({ lists: Object.assign({ grudges: [], priority_guilds: [], allies: [], allied: [], partners: [], rival_guilds: [], yours: ['0-1'], counts: {}, protected_players: [] }, lists) }) }); await open(s, '#lab/dossier/' + id); return s; };
  const words = s => [...page(s).querySelectorAll('.sx-dossier-state .sui-badge')].map(b => b.textContent).join();
  let s = await stance({});
  check('a player wears their guild\'s stance word as Diplomacy has it: NEUTRAL', words(s) === 'NEUTRAL,POWERED' && /^BETWEEN YOUNEUTRAL/.test(txt(sec(s, 'BETWEEN YOU'))) && acts(s)[0] === 'RAID KORRIN II · 124 ORE', words(s));
  s = await stance({ allied: [{ guild_id: '0-2', kind: 'ally' }] });
  check('…ALLY, and an ally\'s open planet is never offered as a raid', words(s) === 'ALLY,POWERED' && acts(s)[0] === 'MESSAGE' && !acts(s).some(a => /^RAID /.test(a)), words(s) + ' / ' + acts(s).join());
  s = await stance({ allied: [{ guild_id: '0-2', kind: 'partner' }] });
  check('…PARTNER', words(s) === 'PARTNER,POWERED');
  s = await stance({ rival_guilds: [{ guild_id: '0-2' }] });
  check('…RIVAL', words(s) === 'RIVAL,POWERED' && page(s).querySelector('.sx-dossier-state .sui-badge').classList.contains('sui-mod-destructive'));
  s = await stance({}, '1-12');
  check('a player of your own guild is SAME GUILD', words(s).startsWith('SAME GUILD') && /^BETWEEN YOUSAME GUILD/.test(txt(sec(s, 'BETWEEN YOU'))) && !acts(s).some(a => /^RAID /.test(a)), words(s));
}

// ── Your own ─────────────────────────────────────────────────────────────────
p = await open(w, '#lab/dossier'); t = txt(p);
check('with no id the tab opens on your own player, the find input in the control line', calls(w, 'mcp_player_profile').at(-1).args.player === '1-194' && w.location.hash === '#lab/dossier' && !!p.querySelector('.sx-dossier-ctl input[aria-label="Find a player, a guild, a planet"]') && !p.querySelector('.sx-dossier-finddoor'));
check('your own header: name, title, YOU, power, last act; one door (your planet)', p.querySelector('.sx-dossier-name [role="heading"]').textContent === 'MERIDIAN' && txt(p.querySelector('.sx-dossier-badge')) === 'INDUSTRIALIST IV' && /1-194.*OUTER HARBOUR.*RANK 4.*YOU.*POWERED.*LAST ACT ?9 MIN/.test(state(w))
  && [...p.querySelectorAll('.sx-dossier-doors a')].map(a => a.getAttribute('aria-label')).join() === 'Map of Oymop Major' && txt(p.querySelector('.sx-dossier-count')) === 'AWARDS25 OF 33', state(w));
check('your own tiles: ALPHA (by K.alpha), ORE STORED, RAIDS WON, STRUCTS', [...p.querySelectorAll('.sx-dossier-tile')].map(x => txt(x)).join(' | ') === 'ALPHA2,418α | ORE STORED412OYMOP MAJOR | RAIDS WON12OF 19 | STRUCTS148 IN THE FLEET' && !!p.querySelector('[data-tile="ALPHA"] .sx-alpha .sx-a'), [...p.querySelectorAll('.sx-dossier-tile')].map(x => txt(x)).join(' | '));
check('your own sections: no BETWEEN YOU', secs(w).join() === 'OWNS,TOP AWARDS,RECENT' && /^OWNSOYMOP MAJORSECURESHIELD71COMMAND SHIPHOMEFLEETHOMESLOTS8 OF 16STRUCTS14/.test(txt(sec(w, 'OWNS'))), secs(w).join() + ' ' + txt(sec(w, 'OWNS')));
check('your own acts: nothing against yourself', acts(w).join() === 'OPEN OYMOP MAJOR,AWARDS,GUILD OUTER HARBOUR,ARMADA', acts(w).join());
await press(w, p, 'GUILD OUTER HARBOUR');
check('GUILD opens the guild\'s page', w.location.hash === '#lab/dossier/0-1');

// ── A replicant of yours; combat not recorded ────────────────────────────────
p = await open(w, '#lab/dossier/1-4410'); t = txt(p);
check('a replicant: REPLICANT OF its owner, and COMBAT NOT RECORDED in place of the count', /1-4410.*OUTER HARBOUR.*RANK 96.*REPLICANT ?OF ?YOU.*POWERED/.test(state(w)) && txt(p.querySelector('.sx-dossier-unread')) === 'COMBATNOT RECORDED' && !p.querySelector('.sx-dossier-count'), state(w));
check('…the standing: read where the ledger has it, a dash where combat was never read (dim), never a zero', [...p.querySelectorAll('.sx-standing-fam')].map(f => f.querySelector('.sx-standing-num').textContent + ':' + f.dataset.state).join() === 'II:held,—:unknown,—:unknown,—:unknown,I:held,—:unknown' && txt(p.querySelector('.sx-dossier-badge')) === 'RAIDER II');
check('…KILLS says NOT RECORDED, and the acts lead to the Armada', /KILLS—NOT RECORDED/.test(t) && acts(w).includes('ARMADA') && !acts(w).some(a => /WAR PLAN|NEVER RAID/.test(a)) && /^BETWEEN YOUREPLICANT/.test(txt(sec(w, 'BETWEEN YOU'))), acts(w).join());

// ── AWARDS: the rack ─────────────────────────────────────────────────────────
p = await open(w, '#lab/dossier/1-88/awards');
{
  const css = readFileSync(new URL('../../frontend/console/kit.css', import.meta.url), 'utf8');
  const rack = p.querySelector('.sx-award-rack'), plates = [...rack.querySelectorAll('.sx-award-plate')], bands = [...rack.querySelectorAll('.sx-award-band')];
  check('AWARDS: the standing is on the rack\'s plates, so the header does not draw it twice; the bands are in the order of the standing (the title\'s family first, the catalogue\'s order when level), FEATS last',
    !p.querySelector('.sx-standing') && bands.map(b => b.dataset.family).join() === 'raid,war,gun,build,econ,def,feat' && plates.length === 7
    && plates.map(x => txt(x)).join(' | ') === 'RAIDINGIV3 OF 3 | DESTRUCTIONIII6 OF 6 | GUNNERYIII8 OF 8 | CONSTRUCTIONIII1 OF 1 | INDUSTRYII3 OF 4 | DEFENSEI4 OF 6 | FEATS4 OF 5', plates.map(x => txt(x)).join(' | '));
  check('…a plate is a header: the family\'s whole name in the label face (never cut), its tier in the display face, n OF m', plates.slice(0, 6).every(x => x.dataset.form === 'head' && x.querySelector('.sx-award-fam').classList.contains('sui-text-label') && x.querySelector('.sx-award-famnum').classList.contains('sui-text-display'))
    && txt(plates[3].querySelector('.sx-award-fam')) === 'CONSTRUCTION' && !/text-overflow|overflow: hidden/.test(css.match(/\.sx-award-fam \{[^}]*\}/)[0]) && plates[0].getAttribute('aria-label') === 'Raiding, tier 4 of 6, 3 of 3');
  const tiles = [...rack.querySelectorAll('a.sx-award')], chips = [...rack.querySelectorAll('a.sx-award-chip')];
  check('…an award that is held is a TILE: its name in the label face, its figure in the display face, six pips and its numeral', tiles.length === 21 && tiles.every(x => Number(x.dataset.tier) > 0 && x.querySelector('.sx-award-name').classList.contains('sui-text-label') && x.querySelector('.sx-award-big').classList.contains('sui-text-display') && x.querySelectorAll('.sx-award-pips i').length === 6 && x.querySelector('.sx-award-art'))
    && txt(tiles[0]) === 'WON264IV' && tiles[0].querySelectorAll('.sx-award-pips i.sx-on').length === 4 && tiles[0].getAttribute('aria-label') === 'Raids won: 264, tier 4 of 6' && txt(rack.querySelector('.sx-award[data-key="ore_seized"]')) === 'SEIZED96.4KIV' && rack.querySelector('.sx-award[data-key="ore_seized"]').getAttribute('aria-label') === 'Ore seized: 96,400, tier 4 of 6', tiles.length + ' ' + txt(tiles[0]));
  check('…within a family the defining counter is first, then the awards held by tier', [...bands[1].querySelectorAll('a.sx-award')].map(x => x.dataset.key + ' ' + x.dataset.tier).join() === 'kills 3,cmd_kills 4,fleet_kills 3,ground_kills 3,counter_kills 2,defender_kills 2'
    && [...bands[4].querySelectorAll('a.sx-award')].map(x => x.dataset.key).join() === 'alpha_refined,ore_mined,alpha_infused', [...bands[1].querySelectorAll('a.sx-award')].map(x => x.dataset.key + ' ' + x.dataset.tier).join());
  check('…an award not held is a CHIP in one line after the tiles: the name, dim, no figure for a zero', chips.map(x => x.dataset.key + ':' + txt(x)).join() === 'planets_drained:DRAINED,damage_absorbed:ABSORBED,evaded_jam:JAMMED,feat_payback:PAYBACK'
    && chips.every(x => x.dataset.state === 'none' && x.parentNode.classList.contains('sx-award-chips') && !x.querySelector('.sx-award-pips') && !x.querySelector('.sui-text-display')) && chips[1].getAttribute('aria-label') === 'Damage absorbed by armour: 0, no tier'
    && bands[5].querySelectorAll('.sx-award-chips').length === 1 && !!(bands[5].querySelector('a.sx-award:last-of-type').compareDocumentPosition(bands[5].querySelector('.sx-award-chips')) & 4), chips.map(x => x.dataset.key + ':' + txt(x)).join());
  check('…every band has the same columns of tiles of one width', /--sx-award-cols: 6/.test(css.match(/\.sx-award-rack \{[^}]*\}/)[0]) && /flex: 0 0 calc\(\(100% - \(var\(--sx-award-cols\) - 1\)/.test(css.match(/\.sx-award \{[^}]*\}/)[0]) && !/sx-award-from \{[^}]*span 2/.test(css));
  const from = rack.querySelector('.sx-award-from');
  check('…FIRES FROM is ONE tile of the common width in Gunnery, the four ambits inside it, each pressed on its own', rack.querySelectorAll('.sx-award-from').length === 1 && from.closest('.sx-award-band').dataset.family === 'gun' && from.classList.contains('sx-award') && txt(from.querySelector('.sx-award-name')) === 'FIRES FROM'
    && [...from.querySelectorAll('a.sx-award-ambit')].map(x => x.dataset.key.replace('damage_from_', '') + ' ' + txt(x) + ' ' + x.dataset.tier).join() === 'space 910 3,air 520 3,land 290 2,water 120 2' && from.querySelector('.sx-award-ambit').getAttribute('aria-label') === 'Damage from space: 910, tier 3 of 6'
    && /repeat\(2,/.test(css.match(/\.sx-award-ambits \{[^}]*\}/)[0]));
  const badges = [...bands[6].querySelectorAll('a.sx-award-badge')];
  check('…FEATS: a feat done is a badge with how many times; one not done is a chip', badges.map(x => txt(x)).join(' | ') === 'BREACH KILLONCE | DRY WELL6 TIMES | DOUBLE TAP2 TIMES | PIERCERDONE' && [...bands[6].querySelectorAll('a.sx-award-chip')].map(x => txt(x) + ':' + x.getAttribute('aria-label')).join() === 'PAYBACK:Beat a player who beat you: not yet'
    && !bands[6].querySelector('a.sx-award') && badges[1].getAttribute('aria-label') === 'Won a raid that took nothing: 6 times' && plates[6].dataset.form === 'quiet', badges.map(x => txt(x)).join(' | '));
  check('…LOSSES are one plain line: no tier, no pips, not tiles', txt(p.querySelector('.sx-award-losses')) === 'LOSSESORE FORFEITED3,310STRUCTS LOST58DAMAGE TAKEN2,060' && !p.querySelector('.sx-award-losses .sx-award-pips') && !rack.querySelector('a[data-key="structs_lost"]'));
  const detail = () => page(w).querySelector('.bx.sx-award-detail');
  check('the chosen award is a strip over the rack, opened on the player\'s top award: its figure in the display face, its tier, NEXT AT, and YOUR figure and tier labelled YOU', detail().dataset.key === 'cmd_kills' && /^COMMAND SHIPS DESTROYEDDESTRUCTION31IVNEXT AT50YOU4II$/.test(txt(detail())) && !!(detail().compareDocumentPosition(rack) & 4)
    && detail().querySelector('.sx-award-big').classList.contains('sui-text-display') && txt(detail().querySelector('.sx-award-you .sui-badge')) === 'YOU' && rack.querySelector('.sx-award.sx-on').dataset.key === 'cmd_kills' && detail().querySelectorAll('.sx-award-pips i').length === 6, txt(detail()));
  page(w).querySelector('.sx-award[data-key="alpha_refined"]').click(); await settle(w, 80);
  check('pressing a tile chooses it; Alpha figures by K.alpha, NEXT AT in α', detail().dataset.key === 'alpha_refined' && /^ALPHA REFINEDINDUSTRY38αIINEXT AT100αYOU2,418αIV$/.test(txt(detail())) && page(w).querySelector('.sx-award[data-key="alpha_refined"]').classList.contains('sx-on') && !!detail().querySelector('.sx-award-big .sx-alpha .sx-a')
    && page(w).querySelector('.sx-award[data-key="alpha_refined"]').getAttribute('aria-label') === 'Alpha refined: 38α, tier 2 of 6', txt(detail()));
  page(w).querySelector('.sx-award-chip[data-key="planets_drained"]').click(); await settle(w, 80);
  check('…pressing a chip chooses it too: NOT YET and what it takes', detail().dataset.key === 'planets_drained' && /^PLANETS DRAINED DRYINDUSTRY0NOT YETNEXT AT1YOU1I$/.test(txt(detail())) && page(w).querySelector('.sx-award-chip[data-key="planets_drained"]').getAttribute('aria-pressed') === 'true', txt(detail()));
  page(w).querySelector('.sx-award-ambit[data-key="damage_from_land"]').click(); await settle(w, 80);
  check('…and an ambit of FIRES FROM', detail().dataset.key === 'damage_from_land' && /^DAMAGE FROM LANDGUNNERY290IINEXT AT500YOU55I$/.test(txt(detail())), txt(detail()));
  page(w).querySelector('.sx-award-badge[data-key="feat_dry_well"]').click(); await settle(w, 80);
  check('…a feat has no NEXT AT', /^WON A RAID THAT TOOK NOTHINGFEATS6 TIMESYOUNOT YET$/.test(txt(detail())), txt(detail()));
}
p = await open(w, '#lab/dossier/1-4410/awards');
{
  const P = () => page(w), chip = k => P().querySelector('.sx-award-chip[data-key="' + k + '"]');
  check('each player\'s page opens on that player\'s top award', P().querySelector('.bx.sx-award-detail').dataset.key === 'ore_seized');
  check('COMBAT NOT RECORDED: absence is not zero. A counter never read is a dashed chip that says —; one read at zero is the name alone', chip('kills').dataset.state === 'unknown' && txt(chip('kills')) === 'KILLS—' && chip('kills').getAttribute('aria-label') === 'Structs destroyed: not recorded'
    && chip('alpha_infused').dataset.state === 'none' && txt(chip('alpha_infused')) === 'INFUSED' && /dashed/.test(readFileSync(new URL('../../frontend/console/kit.css', import.meta.url), 'utf8').match(/\.sx-award-chip\[data-state="unknown"\] \{[^}]*\}/)[0])
    && txt(P().querySelector('.sx-award[data-key="ore_seized"]')) === 'SEIZED5,200III', txt(chip('kills')));
  check('…a family with nothing held is ONE quiet row: its plate and its chips, no tiles; never read, it says so', [...P().querySelectorAll('.sx-award-band')].map(b => b.dataset.family + ':' + b.dataset.state + ':' + b.querySelectorAll('a.sx-award').length + ':' + b.querySelectorAll('.sx-award-chips').length).join() === 'raid:held:3:0,econ:held:2:1,war:none:0:1,gun:none:0:1,def:none:0:1,build:none:0:1,feat:none:0:1'
    && P().querySelector('.sx-award-plate[data-family="war"]').dataset.state === 'unknown' && P().querySelector('.sx-award-plate[data-family="war"]').dataset.form === 'quiet' && txt(P().querySelector('.sx-award-plate[data-family="war"]')) === 'DESTRUCTIONNOT RECORDED'
    && [...P().querySelectorAll('.sx-award-band[data-family="gun"] .sx-award-chip')].map(x => txt(x)).join() === 'DEALT—,SHOTS—,SMART—,BALLISTIC—,SPACE—,AIR—,LAND—,WATER—' && !P().querySelector('.sx-award-from'), [...P().querySelectorAll('.sx-award-band')].map(b => b.dataset.family + ':' + b.dataset.state + ':' + b.querySelectorAll('a.sx-award').length + ':' + b.querySelectorAll('.sx-award-chips').length).join());
  check('…LOSSES: nothing lost that was recorded, so no line', !P().querySelector('.sx-award-losses'));
}
p = await open(w, '#lab/dossier/1-707/awards');
{
  const P = () => page(w), bands = [...P().querySelectorAll('.sx-award-band')];
  check('an industrial player (10 of 33): Industry and Construction first; four bands of tiles, then the families with nothing as quiet rows', bands.map(b => b.dataset.family + ':' + b.querySelectorAll('a.sx-award').length).join() === 'econ:3,build:1,war:3,gun:2,raid:0,def:0,feat:0'
    && P().querySelectorAll('a.sx-award').length === 9 && P().querySelectorAll('a.sx-award-chip').length === 20 && [...bands[0].querySelectorAll('a.sx-award')].map(x => txt(x)).join() === 'REFINED135αIII,DRAINED27IV,EXTRACTED136I'
    && txt(P().querySelector('.sx-award-plate[data-family="raid"]')) === 'RAIDING0 OF 3' && P().querySelector('.bx.sx-award-detail').dataset.key === 'planets_drained', bands.map(b => b.dataset.family + ':' + b.querySelectorAll('a.sx-award').length).join());
  check('…no award shows a lone 0: a zero is a chip with the name', ![...P().querySelectorAll('.sx-award-rack .sui-text-display')].some(x => x.textContent === '0') && [...bands[4].querySelectorAll('.sx-award-chip')].map(x => txt(x)).join() === 'WON,LAUNCHED,SEIZED');
  check('…FIRES FROM with two ambits fired from: all four in the tile, the zeros quiet', [...P().querySelectorAll('.sx-award-from .sx-award-ambit')].map(x => txt(x) + ':' + x.dataset.state).join() === '2:none,0:none,15:earned,0:none' && txt(P().querySelector('.sx-award-plate[data-family="gun"]')) === 'GUNNERYI3 OF 8');
  check('…no feats: five chips; no losses: no LOSSES line', [...bands[6].querySelectorAll('.sx-award-chip')].length === 5 && !bands[6].querySelector('.sx-award-badge') && !P().querySelector('.sx-award-losses'));
}
p = await open(w, '#lab/dossier/1-194/awards');
check('on your own awards there is no YOU line', !page(w).querySelector('.sx-award-you') && !!page(w).querySelector('.bx.sx-award-detail') && page(w).querySelector('.bx.sx-award-detail').dataset.key === 'alpha_refined');

// ── HULLS ────────────────────────────────────────────────────────────────────
p = await open(w, '#lab/dossier/1-194/hulls');
{
  const rows = [...p.querySelectorAll('.t tbody tr')].map(r => [...r.cells].map(c => c.textContent).join('/'));
  check('HULLS: the totals row first, then each hull with BUILT · LOST · KILLS · DAMAGE · DESTROYED, busiest first', [...p.querySelectorAll('.t thead th')].map(h => h.textContent).join('/') === 'HULL/BUILT/LOST/KILLS/DAMAGE/DESTROYED' && rows[0] === 'ALL HULLS/112/30/41/312/33' && rows[1] === 'BATTLESHIP/6/1/9/64/2' && rows.length === 11, rows.slice(0, 3).join(' | '));
  check('…the chosen hull beside it: BEST HULL, its share of the kills, and kills by ambit', /^HULLBATTLESHIPBEST HULL9KILLSOF KILLS22%BUILT6LOST1DAMAGE64DESTROYED2$/.test(txt(sec(w, 'HULL'))) && /^KILLS BY AMBITSPACE20AIR9LAND6WATER6$/.test(txt(sec(w, 'KILLS BY AMBIT'))), txt(sec(w, 'HULL')));
  check('…COMBAT · ALL · LOST MOST', [...p.querySelectorAll('.sx-chips:not(.sx-dossier-views) .sx-chip')].map(c => c.textContent).join() === 'COMBAT 11,ALL 13,LOST MOST');
  p.querySelectorAll('.t tbody tr')[3].click(); await settle(w, 60);
  check('pressing a hull chooses it', /^HULLSTEALTH BOMBER6KILLSOF KILLS15%/.test(txt(sec(w, 'HULL'))), txt(sec(w, 'HULL')));
}
{
  const short = await start({ terminal_achievements: a => { const v = JSON.parse(JSON.stringify(w.__FIX__.terminal_achievements(a))); v.counters.structs_built = 140; return v; } });
  p = await open(short, '#lab/dossier/1-194/hulls');
  check('BUILT per hull counts only the builds whose type is still known: said so when it is short of every struct built', [...p.querySelectorAll('.t thead th')].map(h => h.textContent)[1] === 'BUILT · KNOWN' && /BUILT · TYPE KNOWN6/.test(txt(sec(short, 'HULL'))) && [...p.querySelectorAll('.t tbody tr')][0].cells[1].textContent === '140');
}
p = await open(w, '#lab/dossier/1-4410/hulls');
check('a record with no hulls says so', /NO HULLS RECORDED/.test(txt(p)));

// ── VERSUS ───────────────────────────────────────────────────────────────────
p = await open(w, '#lab/dossier/1-88/versus');
{
  check('VERSUS: the verdict line', txt(p.querySelector('.sx-award-verdict')) === 'KESTREL LEADS 3YOU 2· 1 EVEN' && p.querySelector('.sx-award-verdict').dataset.leader === 'right' && p.querySelector('.sx-award-verdict .sx-dossier-badge').dataset.tone === 'destructive', txt(p.querySelector('.sx-award-verdict')));
  const rows = [...p.querySelectorAll('.sx-award-vs[data-family]')];
  check('…six like-for-like rows on the defining counters, figure and tier each side, the leader marked', rows.map(r => r.dataset.family + ':' + r.dataset.leader).join() === 'raid:b,war:b,gun:b,def:even,econ:a,build:a' && txt(rows[0]) === '12IIRAIDINGRAIDS WONIV264' && txt(rows[4]) === '2,418αIVINDUSTRYALPHA REFINEDII38α'
    && rows[0].querySelector('.sx-award-side[data-flip]').dataset.lead === 'true' && rows[0].querySelector('.sx-award-side:not([data-flip])').dataset.lead === 'false' && !rows[3].querySelector('[data-lead="true"]'), rows.map(r => txt(r)).join(' | '));
  check('…each side by name and title', txt(p.querySelector('.sx-award-vs.sx-head')) === 'YOUINDUSTRIALIST IVSTANDINGKESTRELRAIDER IV');
  check('…then head to head with what the data has: raids won and ore each way, the last one (no pair-level kills)', /^HEAD TO HEAD · 5 RAIDS1 OF 2RAIDS WON1 OF 3912ORE TAKEN212LAST2-8812 · UNDER WAYAFTER ACTION$/.test(txt(sec(w, 'HEAD TO HEAD'))) && !/KILLS/.test(txt(sec(w, 'HEAD TO HEAD'))), txt(sec(w, 'HEAD TO HEAD')));
  check('…and SWAP SIDES', [...p.querySelectorAll('a')].find(a => a.textContent === 'SWAP SIDES').getAttribute('href') === '#lab/dossier/1-194/versus/1-88');
}
p = await open(w, '#lab/dossier/1-88/versus/1-4410');
check('VERSUS takes any two players; with a third party on the left there is no head to head', /^LEVEL|LEADS/.test(txt(p.querySelector('.sx-award-verdict'))) && /GANNET-012RAIDER II/.test(txt(p.querySelector('.sx-award-vs.sx-head'))) && !sec(w, 'HEAD TO HEAD') && /NOT RECORDED/.test(txt(p.querySelector('.sx-award-verdict'))), txt(p.querySelector('.sx-award-verdict')));
p = await open(w, '#lab/dossier/1-194/versus');
check('VERSUS on your own: the players whose dossier you opened, each a door to the two of you', [...sec(w, 'VERSUS').querySelectorAll('a')].some(a => a.textContent === 'KESTREL' && a.getAttribute('href') === '#lab/dossier/1-88/versus'), txt(sec(w, 'VERSUS')));

// ── A guild: a rival ─────────────────────────────────────────────────────────
p = await open(w, '#lab/dossier/0-2'); t = txt(p);
check('a guild\'s header: name, the stance as the loud badge, id and tag, INVITED YOU, how it is joined; doors', p.querySelector('.sx-dossier-name [role="heading"]').textContent === 'TIDEWRIGHT' && txt(p.querySelector('.sx-dossier-badge')) === 'RIVAL' && p.querySelector('.sx-dossier-badge').dataset.tone === 'destructive'
  && /^0-2 ?· \[TW\] ?INVITED YOU ?BY INVITE$/.test(state(w)) && [...p.querySelectorAll('.sx-dossier-doors a')].map(a => a.getAttribute('aria-label')).join() === 'Message Tidewright,Members' && !p.querySelector('.sx-dossier-views a'), state(w));
check('STRENGTH: four figures across the room', [...p.querySelectorAll('[data-sec="STRENGTH"] .sx-dossier-tile')].map(x => txt(x)).join(' | ') === 'MEMBERS1,204 | PLANETS988 | ALPHA31.9Kα | POWER250MW', txt(p.querySelector('[data-sec="STRENGTH"]')));
check('BETWEEN YOU: US and THEM across the room, ore large, the stance between; Diplomacy\'s figures', /^BETWEEN YOU · 14 DUSORE TAKEN1,912RAIDS WON7 OF 12· KILLS41RIVALAFTER ACTION377ORE TAKENTHEMRAIDS WON3 OF 9· KILLS17$/.test(txt(sec(w, 'BETWEEN YOU'))) && sec(w, 'BETWEEN YOU').querySelectorAll('.sui-text-display').length === 2, txt(sec(w, 'BETWEEN YOU')));
check('LEADERSHIP: the owner by NAME, then the officers, each a door to their page', /^LEADERSHIPMARROWOWNERKESTRELRANK 3TIDEMARKRANK 4ALL 2 OFFICERS$/.test(txt(sec(w, 'LEADERSHIP'))) && sec(w, 'LEADERSHIP').querySelector('a').getAttribute('href') === '#lab/dossier/1-61', txt(sec(w, 'LEADERSHIP')));
check('JOINING and TOKEN (with what you hold)', /^JOININGSTATEBY INVITEBY REQUESTCLOSEDBY INVITEBY GRANTSTAKE TO JOIN40αENTRY RANK101$/.test(txt(sec(w, 'JOINING'))) && /^TOKEN · TIDESUPPLY48,000EACH TIDE0\.021αYOU HOLD300$/.test(txt(sec(w, 'TOKEN'))), txt(sec(w, 'JOINING')) + ' / ' + txt(sec(w, 'TOKEN')));
{
  const tm = () => sec(w, 'TOP MEMBERS');
  check('TOP MEMBERS: a switch only for the orders the data has', [...tm().querySelectorAll('.sx-chip')].map(c => c.textContent).join() === 'ALPHA,RANK' && tm().dataset.order === 'alpha' && !/AWARDS/.test(txt(tm())) && /ALL 1,204 MEMBERS$/.test(txt(tm())), txt(tm()));
  [...tm().querySelectorAll('.sx-chip')].find(c => c.textContent === 'RANK').click(); await settle(w, 80);
  check('…by rank, each a door to that player\'s page', tm().dataset.order === 'rank' && /MARROWRANK 1KESTRELRANK 3TIDEMARKRANK 4/.test(txt(tm())) && [...tm().querySelectorAll('a')].find(a => a.textContent === 'KESTREL').getAttribute('href') === '#lab/dossier/1-88', txt(tm()));
}
check('a rival guild\'s acts', acts(w).join() === 'DIPLOMACY,MESSAGE,YOUR INVITATION,OWNER MARROW', acts(w).join());
await press(w, p, 'DIPLOMACY');
check('DIPLOMACY opens that guild in Diplomacy', w.location.hash === '#guild/diplomacy/0-2');

// ── Your own guild ───────────────────────────────────────────────────────────
p = await open(w, '#lab/dossier/0-1'); t = txt(p);
check('your own guild: YOURS, no stance badge, no BETWEEN YOU', /^0-1 ?· \[OHB\] ?YOURS ?BY REQUEST$/.test(state(w)) && !p.querySelector('.sx-dossier-badge') && !sec(w, 'BETWEEN YOU'), state(w));
check('WAR: each rival, raids won and ore, us and them', /^WAR · 14 D · 2 RIVALSUSTHEMTIDEWRIGHTWON7 OF 123 OF 9ORE1,912377CINDER WORKSWON2 OF 46 OF 11ORE6402,410AFTER ACTIONDIPLOMACY$/.test(txt(sec(w, 'WAR'))) && sec(w, 'WAR').querySelector('[data-rival="0-2"] a').getAttribute('href') === '#lab/dossier/0-2', txt(sec(w, 'WAR')));
check('…its sections and acts', secs(w).join() === 'LEADERSHIP,TOKEN,WAR,TOP MEMBERS,JOINING' && acts(w).join() === 'MEMBERS,COMMAND,MESSAGES,DIPLOMACY,TOKEN' && /^LEADERSHIPSABLEOWNER/.test(txt(sec(w, 'LEADERSHIP'))), secs(w).join() + ' / ' + acts(w).join());

// ── A planet ─────────────────────────────────────────────────────────────────
p = await open(w, '#lab/dossier/2-8840'); t = txt(p);
check('a planet\'s header: its NAME, one state badge, the owner and their guild as doors, the stance', p.querySelector('.sx-dossier-name [role="heading"]').textContent === 'KORRIN II' && txt(p.querySelector('.sx-dossier-badge')) === 'OPEN' && p.querySelector('.sx-dossier-badge').dataset.tone === 'warning'
  && /^2-8840 ?· OWNER ?KESTREL ?· ?TIDEWRIGHT ?RIVAL$/.test(state(w)) && [...p.querySelectorAll('.sx-dossier-state a')].map(a => a.getAttribute('href')).join() === '#lab/dossier/1-88,#lab/dossier/0-2', state(w));
check('ORE STORED and SHIELD large, beside the planet\'s own map: one window an ambit, a tile a slot, a struct where one stands', txt(p.querySelector('.sx-dossier-pairbox')) === 'ORE STORED124SHIELD80' && p.querySelector('.sx-dossier-pairbox .sui-text-display').classList.contains('sui-text-warning')
  && [...p.querySelectorAll('.sx-dossier-map-win')].map(x => x.dataset.ambit + ' ' + x.querySelectorAll('.sx-dossier-map-row > i').length + ' ' + x.querySelectorAll('.sx-award-art').length).join() === 'space 4 2,air 4 0,land 4 3,water 4 1'
  && /img\/tiles\/land\/land-2-2-middle-middle\.png/.test(p.querySelector('.sx-dossier-map-win[data-ambit="land"] i').style.backgroundImage));
p.querySelector('.sx-dossier-map').click(); await settle(w, 80);
check('…the map is a door: OPEN MAP calls Shell.map', txt(p.querySelector('.sx-dossier-map-cap')) === 'OPEN MAP' && p.querySelector('.sx-dossier-map').getAttribute('aria-label') === 'Open the map of Korrin II' && (last(w, 'mcp_raid_view_open')?.args.planetId === '2-8840' || w.location.hash === '#map/2-8840'));
p = await open(w, '#lab/dossier/2-8840');
check('STATE: the Command Ship, fleets here, slots by ambit', /^STATECOMMAND SHIPAWAY2-8812FLEETS HERE0SLOTS6 OF 16SPACE2 OF 4AIR0 OF 4LAND3 OF 4WATER1 OF 4$/.test(txt(sec(w, 'STATE'))) && sec(w, 'STATE').querySelectorAll('[data-ambit="land"] .sx-dossier-slots i.sx-on').length === 3, txt(sec(w, 'STATE')));
check('RAID HISTORY: who, what was taken, how it ended, newest first', /^RAID HISTORY · 4GANNET-012912 ORERAIDER WON12-12MERIDIAN388 ORERAIDER WON12-10SABLE—DEFENDER WON12-08MERIDIAN—DEFENDER WON12-06AFTER ACTION$/.test(txt(sec(w, 'RAID HISTORY'))), txt(sec(w, 'RAID HISTORY')));
check('STRUCTS by ambit, each with its health; a destroyed one is not standing', /^STRUCTS · 6SPACE2 OF 4ORBITAL SHIELD GENERATOR3 OF 3JAMMING SATELLITE1 OF 3AIR0 OF 4LAND3 OF 4ORE EXTRACTOR3 OF 3ORE REFINERY2 OF 3ORE BUNKER3 OF 3WATER1 OF 4FIELD GENERATOR3 OF 3$/.test(txt(sec(w, 'STRUCTS')))
  && sec(w, 'STRUCTS').querySelector('[data-struct="5-802"] .sx-health').dataset.state === 'critical', txt(sec(w, 'STRUCTS')));
check('a raidable rival planet: RAID first with the prize', acts(w).join() === 'RAID KORRIN II · 124 ORE,WATCH,MESSAGES,OWNER KESTREL,TEST A RAID IN THE SIMULATOR', acts(w).join());
await press(w, p, 'TEST A RAID IN THE SIMULATOR');
check('a planet can be taken to the simulator', calls(w, 'simulator_open').length === 1 && /2-8840/.test(w.localStorage.getItem('structs.sim.raid') || ''));
p = await open(w, '#lab/dossier/2-223');
check('your own planet: SECURE, YOURS, the Command Ship HOME, and no raid on yourself', txt(p.querySelector('.sx-dossier-badge')) === 'SECURE' && /YOURS/.test(state(w)) && /COMMAND SHIPHOME/.test(txt(sec(w, 'STATE'))) && !acts(w).some(a => /^RAID /.test(a)), state(w));
p = await open(w, '#lab/dossier/2-17');
check('a planet being raided: UNDER RAID, who by, and no second raid offered', txt(p.querySelector('.sx-dossier-badge')) === 'UNDER RAID' && /^RAID HISTORYKESTRELUNDER WAYONGOING9-88/.test(txt(sec(w, 'RAID HISTORY'))) && !acts(w).some(a => /^RAID /.test(a)), txt(sec(w, 'RAID HISTORY')));

// ── MOVE FLEET HERE: the move ticket, on a planet's page ─────────────────────
{
  const m = await start();
  const tk = () => floats(m).at(-1), btn = label => [...tk().querySelectorAll('a, button')].find(x => x.textContent.trim() === label) || null;
  const doAct = async label => { const b = [...page(m).querySelectorAll('.sx-dossier-do .sui-screen-btn')].find(x => x.textContent === label); if (!b) throw Error('no act ' + label + ' in: ' + acts(m).join()); b.click(); await settle(m, 160); };
  const acts_ = () => [...page(m).querySelectorAll('.sx-dossier-do .sui-screen-btn')].map(b => b.textContent);
  await open(m, '#lab/dossier/2-5512');
  check('move: a planet that is not yours and not offered as a raid carries MOVE FLEET HERE', acts_().join() === 'WATCH,MOVE FLEET HERE,MESSAGES,OWNER GANNET-012,TEST A RAID IN THE SIMULATOR', acts_().join());
  await doAct('MOVE FLEET HERE');
  check('…the ticket: the fleet by its owner, from and to by name, the raid, the ore to win against the ore exposed, home left open', floats(m).length === 1
    && txt(tk()) === 'MOVE THE FLEET · RAIDFLEETYOUFROMOYMOP MAJORTOVOSSA PRIMETHIS ISA RAID ON GANNET-012ORE TO WIN61ORE EXPOSED AT HOME412HOMEOYMOP MAJOR OPEN WHILE THE FLEET IS AWAYRAID PROOFRUN BY THE GAME WINDOWSIGNS1 MOVECANCELMOVE', txt(tk()));
  check('…no id on it: no fleet id, no planet id, no player id', !/\b(9|2|1)-\d/.test(txt(tk())));
  check('…nothing is signed before MOVE: the fleet read once, no move sent', calls(m, 'terminal_fleet_where').length === 1 && calls(m, 'terminal_fleet_move').length === 0 && calls(m, 'mcp_ticket_sign').length === 0);
  btn('MOVE').click(); await settle(m, 160);
  check('MOVE signs the one move, after reading the fleet again', calls(m, 'terminal_fleet_move').length === 1 && JSON.stringify(calls(m, 'terminal_fleet_move')[0].args) === '{"player":"1-194","destination":"2-5512"}' && calls(m, 'terminal_fleet_where').length === 2
    && /FLEET 9-194 IS MOVING TO VOSSA PRIME/.test(txt(tk())), txt(tk()));
  btn('DONE').click(); await settle(m, 160);
  await open(m, '#lab/dossier/2-5512'); await doAct('MOVE FLEET HERE');
  btn('CANCEL').click(); await settle(m, 80);
  check('CANCEL puts the ticket away and signs nothing', !floats(m).length && calls(m, 'terminal_fleet_move').length === 1);

  await open(m, '#lab/dossier/2-223');
  check('your own planet has no MOVE FLEET HERE', !acts_().includes('MOVE FLEET HERE'));
  await open(m, '#lab/dossier/2-223/move', 200);
  check('…and its /move address opens the page with no ticket', !!page(m) && !floats(m).length && m.location.hash === '#lab/dossier/2-223');

  await open(m, '#lab/dossier/2-8840');
  check('a raidable rival keeps RAID as its act: MOVE FLEET HERE is not a second button there', /^RAID KORRIN II · 124 ORE,WATCH,MESSAGES/.test(acts_().join()) && !acts_().includes('MOVE FLEET HERE'), acts_().join());
  const before = calls(m, 'terminal_fleet_move').length;
  await open(m, '#sim'); await open(m, '#lab/dossier/2-8840/move', 240);
  check('#lab/dossier/<planet>/move opens the page with the move ticket open, under Intel ▸ Dossier', !!page(m) && floats(m).length === 1 && m.location.hash === '#lab/dossier/2-8840' && page(m).querySelector('.sx-dossier-name [role="heading"]').textContent === 'KORRIN II'
    && txt(tk()) === 'MOVE THE FLEET · RAIDFLEETYOUFROMOYMOP MAJORTOKORRIN IITHIS ISA RAID ON KESTRELORE TO WIN124ORE EXPOSED AT HOME412HOMEOYMOP MAJOR OPEN WHILE THE FLEET IS AWAYRAID PROOFRUN BY THE GAME WINDOWSIGNS1 MOVECANCELMOVE', m.location.hash + ' ' + (tk() ? txt(tk()) : 'no ticket'));
  check('…and the deep route signs nothing by itself', calls(m, 'terminal_fleet_move').length === before);
  btn('CANCEL').click(); await settle(m, 80);
  await open(m, '#sim'); await open(m, '#lab/dossier/2-8840', 200);
  check('…the ticket is opened once: the page read again does not open it again', !floats(m).length);

  await open(m, '#lab/dossier/2-17'); await doAct('MOVE FLEET HERE');
  check('a planet being raided refuses the move: NO · RAID LIVE, the raider by name, no MOVE to press', txt(tk()) === 'MOVE THE FLEETFLEETYOUFROMOYMOP MAJORTOPROXIMA THRUNRAIDERKESTRELNO · RAID LIVECLOSE' && !btn('MOVE'), txt(tk()));
  btn('CLOSE').click(); await settle(m, 80);
  await open(m, '#lab/dossier/2-611'); await doAct('MOVE FLEET HERE');
  check('a mined-out planet refuses the move: NO · MINED OUT, no MOVE to press', txt(tk()) === 'MOVE THE FLEETFLEETYOUFROMOYMOP MAJORTOKETCH MINORNO · MINED OUTCLOSE' && !btn('MOVE'), txt(tk()));
  btn('CLOSE').click(); await settle(m, 80);
  check('…neither refusal sent a move', calls(m, 'terminal_fleet_move').length === before);

  const gone = await start({ terminal_fleet_where: a => ({ player: a.player, is_primary: true, locally_held: true, fleet_id: '9-194', at: '2-5512', home: '2-223', away: true }) });
  await open(gone, '#lab/dossier/2-5512');
  [...page(gone).querySelectorAll('.sx-dossier-do .sui-screen-btn')].find(x => x.textContent === 'MOVE FLEET HERE').click(); await settle(gone, 160);
  check('a fleet already there: no ticket, said under the acts', !floats(gone).length && /YOUR FLEET IS ALREADY AT VOSSA PRIME/i.test(txt(page(gone).querySelector('.sx-dossier-foot'))), txt(page(gone).querySelector('.sx-dossier-foot')).slice(0, 200));
}
p = await open(w, '#lab/dossier/2-9999');
check('an unobserved planet says why, once, with a retry', /PLANET UNAVAILABLE/.test(txt(p.querySelector('.sx-dossier-hero'))) && (txt(p.querySelector('.sx-dossier-hero')).match(/TRY AGAIN/g) || []).length === 1 && p.querySelector('.sx-dossier-body').hidden && p.querySelector('.sx-dossier-foot').hidden, txt(p));

// ── The other kinds ──────────────────────────────────────────────────────────
p = await open(w, '#lab/dossier/4-12'); t = txt(p);
check('a substation: its name, whose it is, power as the hero reading, connections', p.querySelector('.sx-dossier-name [role="heading"]').textContent === 'NORTH RING' && /^4-12 ?· SUBSTATION · OWNER ?MERIDIAN ?YOURS$/.test(state(w)) && /^POWER1\.5KWOF2\.7KWSPARE1\.2KW$/.test(txt(sec(w, 'POWER'))) && /^CONNECTIONS108CONNECTEDEACH GETS25W$/.test(txt(sec(w, 'CONNECTIONS')))
  && acts(w).join() === 'OPEN IN ENERGY,OWNER MERIDIAN', state(w) + ' / ' + txt(sec(w, 'POWER')));
check('…its chain record is shut, with no address to copy', /^CHAIN RECORD8 FIELDSSHOW$/.test(txt(p.querySelector('.sx-dossier-chain'))));
p = await open(w, '#lab/dossier/5-3185');
check('a struct: type, ambit, health, where it stands', p.querySelector('.sx-dossier-name [role="heading"]').textContent === 'COMMAND SHIP' && /ONLINE/.test(state(w)) && /^STRUCTCOMMAND SHIPAMBITSPACEHEALTH4$/.test(txt(sec(w, 'STRUCT'))) && /^STANDSATBRELL IV2-4410$/.test(txt(sec(w, 'STANDS'))), txt(p));
p = await open(w, '#lab/dossier/9-88');
check('a fleet: away, where, slots', /AWAY/.test(state(w)) && /^FLEETAWAYAT2-8812SLOTS8 OF 16$/.test(txt(sec(w, 'FLEET'))) && acts(w)[0] === 'OPEN MAP', txt(p));
await press(w, p, 'OPEN MAP');
check('a fleet opens on the map by fleet id', last(w, 'mcp_raid_view_open')?.args.fleetId === '9-88' || w.location.hash === '#map/9-88');
p = await open(w, '#lab/dossier/10-3');
check('a provider: rate, range, access', /OPEN/.test(state(w)) && /^OFFERRATE12 μαPOWER100W – 5KWFOR1H – 10DACCESSOPEN$/i.test(txt(sec(w, 'OFFER'))), txt(sec(w, 'OFFER')));
p = await open(w, '#lab/dossier/11-3');
check('an agreement: provider, power, blocks left', /^POWER500WPROVIDER10-3$/.test(txt(sec(w, 'POWER'))) && /^ENDSAT BLOCK2,613,040BLOCKS LEFT600$/.test(txt(sec(w, 'ENDS'))), txt(p));
p = await open(w, '#lab/dossier/3-12');
check('a reactor: power, and its guild by name', /^POWER40\.0MW$/.test(txt(sec(w, 'POWER'))) && /^GUILDORBITAL HYDRO0-1$/.test(txt(sec(w, 'GUILD'))), txt(p));
p = await open(w, '#lab/dossier/5-1');
check('an object the chain does not have', /NOT ON THE CHAIN/.test(state(w)) && !acts(w).length, txt(p));
p = await open(w, '#lab/dossier/7-3');
check('a kind the Console has no readings for: its id, and the chain record', p.querySelector('.sx-dossier-name [role="heading"]').textContent === '7-3' && !!p.querySelector('.sx-dossier-chain') && !secs(w).length, txt(p));
p = await open(w, '#lab/dossier/nonsense');
check('not an id', /NOT AN OBJECT ID/.test(txt(p)));

// ── Each section on its own ──────────────────────────────────────────────────
{
  const part = await start({ terminal_achievements: () => { throw new Error('Guild API 503 /activity: record offline'); }, mcp_raids: () => { throw new Error('raid activity unavailable'); } });
  p = await open(part, '#lab/dossier/1-88');
  check('a section that cannot be read says so in its own words; the rest stand', /RECORD OFFLINE/.test(txt(p.querySelector('.sx-dossier-under'))) && /^OWNSKORRIN IIOPEN/.test(txt(sec(part, 'OWNS'))) && /^BETWEEN YOURIVALBY YOUON YOURAIDSNOT READHIT YOU5 TIMES/.test(txt(sec(part, 'BETWEEN YOU')))
    && !p.querySelector('.sx-dossier-badge') && acts(part)[0] === 'RAID KORRIN II · 124 ORE' && /CHAIN RECORD18 FIELDS/.test(txt(p)), txt(p));
  const dead = await start();
  p = await open(dead, '#lab/dossier/1-999999');
  check('a player that cannot be read: the header says so once, with a retry, and nothing is drawn under it', /OBJECT NOT FOUND/.test(txt(p.querySelector('.sx-dossier-hero'))) && (txt(p.querySelector('.sx-dossier-hero')).match(/TRY AGAIN/g) || []).length === 1 && p.querySelector('.sx-dossier-body').hidden);
  const slow = await start();
  const real = slow.__FIX__.terminal_achievements;
  slow.__FIX__.terminal_achievements = a => new Promise(r => slow.setTimeout(() => r(real(a)), 400));
  await go(slow, '#lab/dossier/1-88'); await settle(slow, 150);
  check('each section draws as it arrives: who it is and what they own stand while the record is still read', page(slow).querySelector('.sx-dossier-name [role="heading"]').textContent === 'KESTREL' && /^OWNSKORRIN II/.test(txt(sec(slow, 'OWNS'))) && /READING THE RECORD/.test(txt(page(slow))) && !page(slow).querySelector('.sx-standing'));
  await settle(slow, 500);
  check('…and the record fills in when it lands', !!page(slow).querySelector('.sx-standing') && txt(page(slow).querySelector('.sx-dossier-badge')) === 'RAIDER IV');
}

// D-06: power is the chain's online rule, with the SUBSTATION's share (a player's own row never carries it)
{
  const wp = await start();
  const real = wp.__FIX__.mcp_player_profile;
  const badge = async (g, station) => { wp.__FIX__.mcp_player_profile = a => { const r = JSON.parse(JSON.stringify(real(a))); if (a.player === '1-88') { r.entity.gridAttributes = Object.assign({ ore: '124' }, g); r.entity.Player.substationId = station; } return r; }; await open(wp, '#sim'); await open(wp, '#lab/dossier/1-88'); return state(wp); };
  let b = await badge({ capacity: '0', load: '0', structsLoad: '20000' }, '4-12');
  check('a player drawing on its substation\'s share is POWERED (never "no power" from its own empty row)', /POWERED/.test(b) && !/NO POWER|NOT READ/.test(b) && calls(wp, 'mcp_object_records').some(c => (c.args.ids || []).includes('4-12')), b);
  b = await badge({ capacity: '0', load: '0', structsLoad: '4635000' }, '4-12');
  check('…NO POWER when the draw is above capacity plus share', /NO POWER/.test(b) && !/POWERED/.test(b), b);
  b = await badge({ capacity: '0', load: '0', structsLoad: '4635000' }, '4-404');
  check('…and POWER NOT READ when the substation cannot be read: no guess', /POWER NOT READ/.test(b) && !/POWERED|NO POWER/.test(b), b);
}

// HIDE NAMES (Messages ▸ Identity): other people are their ids; you are still you
{
  const wh = await start();
  wh.localStorage.setItem('structs.console.hide-names', '1');
  p = await open(wh, '#lab/dossier/1-88');
  check('with names hidden a player\'s page shows the id, not the name', p.querySelector('.sx-dossier-name [role="heading"]').textContent === '1-88' && !/KESTREL/.test(txt(p)), txt(p).slice(0, 120));
  p = await open(wh, '#lab/dossier/2-8840');
  check('…a planet\'s owner and its raiders too', /OWNER ?1-88/.test(state(wh)) && !/KESTREL|GANNET|SABLE/.test(txt(p)), txt(p).slice(0, 300));
  p = await open(wh, '#lab/dossier/1-194');
  check('…your own name stays', p.querySelector('.sx-dossier-name [role="heading"]').textContent === 'MERIDIAN');
  wh.localStorage.removeItem('structs.console.hide-names');
}

// ── Find ─────────────────────────────────────────────────────────────────────
{
  const f = await start();
  p = await open(f, '#lab/dossier');
  const field = () => page(f).querySelector('.sx-dossier-ctl input');
  field().value = 'kes'; field().dispatchEvent(new f.Event('input', { bubbles: true })); await settle(f, 420);
  check('typing a name lists who and what was found, by name with its kind and id', f.__CALLS__.some(c => c.command === 'mcp_player_search' && c.args.query === 'kes') && txt(page(f).querySelector('.sx-dossier-found')) === 'KESTRELPLAYER1-88', txt(page(f).querySelector('.sx-dossier-found')));
  field().dispatchEvent(new f.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); await settle(f, 160);
  check('Enter opens the first found', f.location.hash === '#lab/dossier/1-88' && txt(back(f)) === 'MERIDIAN', f.location.hash);
  page(f).querySelector('.sx-dossier-finddoor').click(); await settle(f, 40);
  check('elsewhere FIND is a door that opens the input and takes the keys', f.document.activeElement === field());
  field().value = '0-2'; field().dispatchEvent(new f.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); await settle(f, 160);
  check('an id typed opens that object', f.location.hash === '#lab/dossier/0-2');
  p = await open(f, '#lab/dossier/find/korrin', 460);
  check('#lab/dossier/find/<words> fills the input and looks: a planet is found by its name', field().value === 'korrin' && /KORRIN IIPLANET2-8840/.test(txt(page(f).querySelector('.sx-dossier-found'))), txt(page(f).querySelector('.sx-dossier-found')));
}

// ── The page is state, not a tutorial; the float is gone ─────────────────────
{
  const src = readFileSync(new URL('../../frontend/console/dossier.js', import.meta.url), 'utf8');
  check('the float is gone: the dossier opens no float of its own', !/Shell\.float\(/.test(src) && typeof w.Dossier.page === 'function');
  check('the page names no id as its main text where a name is known', !/PLAYER 1-88|PLANET 2-8840|GUILD 0-2/.test(txt(await open(w, '#lab/dossier/1-88'))));
}
/* ── A planet with no name of its own: called by its owner, and THEIR PLANET on the owner's own page ── */
{
  const w = await start();
  delete w.__PLANET_NAMES__['2-5512']; w.__PLANET_OWNERS__ = { '2-5512': { id: '1-4410', name: 'Gannet-012' } };
  const orig = w.__FIX__.matrix_refs;
  w.__FIX__.matrix_refs = a => { const r = typeof orig === 'function' ? orig(a) : orig; for (const c of (r && r.refs) || []) if (c && c.id === '2-5512') delete c.planet_name; return r; };
  await open(w, '#lab/dossier/1-4410', 300);
  const place = sec(w, 'OWNS').querySelector('.sx-place');
  check('a player\'s page says THEIR PLANET for a planet with no name: the DO button and the OWNS row do not repeat the owner', acts(w).includes('WATCH THEIR PLANET') && !acts(w).some(a => /2-5512|GANNET-012\'S/.test(a))
    && /^OWNSTHEIR PLANET/.test(txt(sec(w, 'OWNS'))) && place.dataset.named === 'owner', acts(w).join() + ' | ' + txt(sec(w, 'OWNS')).slice(0, 40));
  check('…the id stays on hover and in the accessible name', place.title === "Gannet-012's planet · 2-5512" && place.getAttribute('aria-label') === "Dossier of Gannet-012's planet, planet 2-5512");
  await open(w, '#lab/dossier/2-5512', 300);
  check('the planet\'s own page is headed by its owner\'s name, the id in the quiet line', /^GANNET-012'S PLANET/.test(txt(page(w).querySelector('.sx-dossier-name'))) && /^2-5512/.test(state(w)), txt(page(w).querySelector('.sx-dossier-name')) + ' | ' + state(w));
  check('the owner\'s planet is not a name: a planet is found by its real name only', w.Kit.places.name('2-5512') === '' && w.Kit.placeText('2-5512') === "Gannet-012's planet" && w.Kit.places.words('Raid on 2-5512') === "Raid on Gannet-012's planet");
  delete w.__PLANET_NAMES__['2-223']; w.__PLANET_OWNERS__['2-223'] = { id: '1-194', name: 'Meridian' };
}
{
  const w = await start();
  delete w.__PLANET_NAMES__['2-223'];
  for (const k of ['matrix_refs']) { const orig = w.__FIX__[k]; w.__FIX__[k] = a => { const r = typeof orig === 'function' ? orig(a) : orig; for (const c of (r && r.refs) || []) if (c && c.id === '2-223') delete c.planet_name; return r; }; }
  await open(w, '#lab/dossier/1-194', 300);
  check('on your own page an unnamed planet of yours is YOUR PLANET', w.Kit.places.name('2-223') !== '' || (acts(w)[0] === 'OPEN YOUR PLANET' && /^OWNSYOUR PLANET/.test(txt(sec(w, 'OWNS')))), acts(w).join() + ' | ' + txt(sec(w, 'OWNS')).slice(0, 40));
}
done();
