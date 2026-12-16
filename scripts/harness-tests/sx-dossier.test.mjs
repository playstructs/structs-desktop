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
const acts = w => [...page(w).querySelectorAll('.sx-dossier-acts .sui-screen-btn')].map(b => b.textContent);
const actBox = w => page(w).querySelector('.sx-sec[data-sec="ACTIONS"]');
const door = (w, label) => [...page(w).querySelectorAll('.sx-dossier-doors a')].find(a => a.getAttribute('aria-label') === label) || null;
const name = w => page(w).querySelector('.sx-dossier-name[role="heading"]');
const kind = w => page(w).querySelector('.sx-dossier-kind .sx-dossier-loud');
// A box: the SUI section tag over a bordered data card body, holding plain rows.
const isBox = s => !!s && s.classList.contains('sx-sec') && s.children.length === 2 && s.children[0].classList.contains('sui-section-tag') && s.children[1].classList.contains('sui-data-card-body');
const tag = s => (s ? s.querySelector(':scope > .sui-section-tag').textContent : '');
// The pieces the page was rebuilt without: stat tiles, award tiles, plates, chips, the boxed hero and its standing strip, the DO row.
const OLD = ['sx-dossier-tile', 'sx-dossier-tiles', 'sx-dossier-badge', 'sx-dossier-under', 'sx-dossier-top', 'sx-dossier-pairbox', 'sx-dossier-do', 'sx-dossier-unread', 'sx-standing', 'sx-standing-fam', 'sx-standing-plate',
  'sx-award', 'sx-award-rack', 'sx-award-band', 'sx-award-plate', 'sx-award-cells', 'sx-award-chip', 'sx-award-chips', 'sx-award-badge', 'sx-award-from', 'sx-award-ambit', 'sx-award-detail', 'sx-award-losses', 'sx-award-big', 'sx-award-view'];
const old = root => OLD.filter(c => root.querySelector('.' + c));
const plain = (w, why) => check(why + ': none of the old one-off pieces, and no view chips', !old(page(w)).length && !page(w).querySelector('.sx-dossier-views .sx-chip'), old(page(w)).join());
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
for (const [from, word] of [['#guild/diplomacy/0-2', 'DIPLOMACY'], ['#energy/stations/4-12', 'STATIONS'], ['#comms/inbox', 'MESSAGES'], ['#sim', 'SIM']]) {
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
check('…and the redirected page is the page: the view asked for is the one on show', page(w).dataset.view === 'awards' && page(w).querySelector('.sx-dossier-views .sui-mod-active').dataset.view === 'awards');

// ── A player: a rival whose planet is open ───────────────────────────────────
let p = await open(w, '#lab/dossier/1-88'), t = txt(p);
check('the frame, in order: control line, heading, body, foot; on a player\'s overview the foot is the chain record alone', [...p.children].filter(n => !n.hidden && n.childNodes.length).map(n => n.className.split(' ').find(c => c.startsWith('sx-dossier-'))).join() === 'sx-dossier-ctl,sx-dossier-hero,sx-dossier-body,sx-dossier-foot'
  && !p.querySelector('.sx-dossier-foot .sx-dossier-acts') && !!p.querySelector('.sx-dossier-foot .sx-dossier-chain'));
{
  const tabs = [...p.querySelectorAll('.sx-dossier-views a')];
  check('the control line: BACK, the four views (the awards count on AWARDS), the FIND door', tabs.map(a => a.textContent + ' ' + a.getAttribute('href')).join(' | ') === 'OVERVIEW #lab/dossier/1-88 | AWARDS 29 #lab/dossier/1-88/awards | HULLS #lab/dossier/1-88/hulls | VERSUS #lab/dossier/1-88/versus'
    && !!p.querySelector('.sx-dossier-finddoor') && !p.querySelector('.sx-dossier-ctl input') && p.querySelector('.sx-dossier-views').parentNode.classList.contains('sx-dossier-ctl'));
  check('…the views are the screen nav\'s own items, the one in view marked active; tabs to a screen reader', tabs.every(a => a.tagName === 'A' && a.classList.contains('sui-screen-nav-item') && a.getAttribute('role') === 'tab') && p.querySelector('.sx-dossier-views').getAttribute('role') === 'tablist'
    && tabs.map(a => a.classList.contains('sui-mod-active') + ':' + a.getAttribute('aria-selected')).join() === 'true:true,false:false,false:false,false:false' && !p.querySelector('.sx-dossier-views .sui-badge'));
}
{
  const hero = p.querySelector('.sx-dossier-hero'), id = p.querySelector('.sx-dossier-id');
  check('the heading: the NAME in the display face as a heading, its KIND (the title) under it in the accent display face, then one line of state', name(w).textContent === 'KESTREL' && name(w).classList.contains('sui-text-display') && name(w).getAttribute('aria-level') === '2'
    && txt(kind(w)) === 'RAIDER IV' && kind(w).classList.contains('sui-text-display') && kind(w).classList.contains('sui-text-accent')
    && [...id.children].map(n => n.className.split(' ').find(c => c.startsWith('sx-dossier-'))).join() === 'sx-dossier-name,sx-dossier-kind,sx-dossier-state', txt(id));
  const css = readFileSync(new URL('../../frontend/console/kit.css', import.meta.url), 'utf8');
  check('…unboxed: no border and no background on the heading; no boxed pieces in it', !/border|background/.test(css.match(/\.sx-dossier-hero \{[^}]*\}/)[0] + css.match(/\.sx-dossier-head \{[^}]*\}/)[0]) && !hero.querySelector('.bx, .sx-sec, .sui-data-card-body') && !hero.classList.contains('bx'));
  check('…the art is large: about two and a half times the old 44', parseInt(hero.querySelector('.sx-dossier-head > .pp').style.width, 10) >= 104 && hero.querySelector('.sx-dossier-head > .pp').style.width === hero.querySelector('.sx-dossier-head > .pp').style.height, hero.querySelector('.sx-dossier-head > .pp').style.width);
  check('…at the right: the awards count (a door to the awards), then the doors', txt(p.querySelector('.sx-dossier-count')) === 'AWARDS29 OF 33' && p.querySelector('.sx-dossier-count').getAttribute('href') === '#lab/dossier/1-88/awards' && p.querySelector('.sx-dossier-count').getAttribute('aria-label') === 'Awards: 29 of 33'
    && [...p.querySelector('.sx-dossier-side').children].map(n => (n.querySelector('.sx-dossier-count') ? 'count' : n.classList.contains('sx-dossier-doors') ? 'doors' : '?')).join() === 'count,doors');
}
check('…its doors: message, send, the map of the planet by name', [...p.querySelectorAll('.sx-dossier-doors a')].map(a => a.getAttribute('aria-label')).join(' | ') === 'Message Kestrel | Send to Kestrel | Map of Korrin II');
check('the second line: id, guild, rank, the guild\'s stance word, power, last act', /^1-88 ?· ?TIDEWRIGHT ?· RANK 3 ?RIVAL ?POWERED ?· CHARGE SPENT 2 H AGO$/.test(state(w)), state(w));
check('…the guild is a door to the guild\'s page; never "ENEMY"', [...p.querySelectorAll('.sx-dossier-state a')].some(a => a.textContent === 'TIDEWRIGHT' && a.getAttribute('href') === '#lab/dossier/0-2') && !/ENEMY/.test(t));
{
  const box = sec(w, 'STANDING'), fams = [...box.querySelectorAll('.sx-dossier-fam')];
  check('STANDING is a box of six rows: the family\'s icon, its name, the tier of its defining counter, six pips', isBox(box) && fams.length === 6 && fams.map(f => f.querySelector('.sx-dossier-num').textContent).join() === 'IV,III,III,I,II,III' && fams.map(f => f.querySelector('.sui-text-label').textContent).join() === 'RAIDING,DESTRUCTION,GUNNERY,DEFENSE,INDUSTRY,CONSTRUCTION'
    && fams[0].getAttribute('aria-label') === 'Raiding, tier 4 of 6' && fams.every(f => f.classList.contains('ln') && f.dataset.state === 'held' && !!f.querySelector('i.sui-icon') && f.querySelectorAll('.sx-award-pips i').length === 6 && f.querySelector('.sx-dossier-num').classList.contains('sui-text-label')) && fams[0].querySelectorAll('.sx-award-pips i.sx-on').length === 4, txt(box));
}
{
  const rows = [...sec(w, 'HOLDINGS').querySelectorAll('.sx-dossier-reading')];
  check('HOLDINGS for a rival, a box of rows: ORE STORED with the planet and OPEN, RAIDS WON of launched, KILLS; the figure in the display face at the right', isBox(sec(w, 'HOLDINGS')) && rows.map(x => txt(x)).join(' | ') === 'ORE STOREDKORRIN II · OPEN124 | RAIDS WON264OF 402 | KILLS31 CMD SHIPS212'
    && rows.every(r => r.classList.contains('ln') && r.querySelectorAll('.sui-text-display').length === 1 && r.firstElementChild.querySelector('.sui-text-label').classList.contains('sui-text-hint')), rows.map(x => txt(x)).join(' | '));
  check('…the ore of an open rival is in the warning tone', sec(w, 'HOLDINGS').querySelector('[data-reading="ORE STORED"] .sui-text-display').classList.contains('sui-text-warning'));
}
{
  const columns = [...p.querySelectorAll('.sx-dossier-cols > .sx-dossier-col')].map(c => [...c.querySelectorAll('.sx-sec[data-sec]')].map(s => s.dataset.sec).join('+'));
  check('a rival\'s overview is three columns of boxes: [STANDING, ACTIONS] · [HOLDINGS, OWNS] · [BETWEEN YOU, TOP AWARDS, RECENT]', columns.join(' | ') === 'STANDING+ACTIONS | HOLDINGS+OWNS | BETWEEN YOU+TOP AWARDS+RECENT' && secs(w).every(n => isBox(sec(w, n))), columns.join(' | '));
  plain(w, 'a player\'s overview');
}
check('OWNS: the planet by NAME with its state, shield and Command Ship; the fleet and where it is; power', /^OWNSKORRIN IIOPENSHIELD80COMMAND SHIPAWAYFLEETAT2-8812SLOTS8 OF 16STRUCTS15POWER7\.2KWOF9\.0KW$/.test(txt(sec(w, 'OWNS'))) && sec(w, 'OWNS').querySelector('.sx-place').getAttribute('href') === '#lab/dossier/2-8840'
  && !!sec(w, 'OWNS').querySelector('.sx-planet-door[data-planet="2-8840"]'), txt(sec(w, 'OWNS')));
check('BETWEEN YOU: the stance, raids each way as WON n OF m, ore each way, what they did to you, the last contact', /^BETWEEN YOURIVALYOUR ARMADABY YOUON YOURAIDS WON1 OF 21 OF 3ORE912212HIT YOU5 TIMESSTRUCTS YOU LOST4LASTUNDER WAYAFTER ACTION$/.test(txt(sec(w, 'BETWEEN YOU'))), txt(sec(w, 'BETWEEN YOU')));
check('TOP AWARDS: three rows, one a family, each its icon, name, figure and tier numeral', [...sec(w, 'TOP AWARDS').querySelectorAll('.sx-dossier-top-award')].map(r => r.dataset.key + ' ' + txt(r)).join(' | ') === 'cmd_kills CMD KILLS31IV | raids_won RAIDS WON264IV | damage_dealt DAMAGE DEALT1,840III'
  && [...sec(w, 'TOP AWARDS').querySelectorAll('.sx-dossier-top-award')].every(r => r.classList.contains('ln') && !!r.querySelector('.sx-award-art') && r.querySelector('.sx-dossier-num').classList.contains('sui-text-primary') && !r.querySelector('.sui-text-display')), txt(sec(w, 'TOP AWARDS')));
check('RECENT: the last acts the app holds of them, newest first, with ages; what they did to you in the alarm tone', /^RECENTKESTREL RAIDED 2-8812 · 5-44 · HP 6 → 4 · 0 ORE TAKEN4 MINRAID 2-8812 · ATTACKER LEFT4 MINALL HISTORY$/.test(txt(sec(w, 'RECENT'))) && sec(w, 'RECENT').querySelector('.sui-text-label').classList.contains('sui-text-destructive')
  && [...sec(w, 'RECENT').querySelectorAll('a')].at(-1).getAttribute('href') === '#lab/operations/player/1-88', txt(sec(w, 'RECENT')));
check('ACTIONS on a raidable rival: the raid first, with the prize on it; message and send are the heading\'s doors, not said twice', acts(w)[0] === 'RAID · 124 ORE' && acts(w).slice(1, 3).join() === 'CHALLENGE,WATCH' && !acts(w).includes('MESSAGE') && !acts(w).includes('SEND')
  && !!door(w, 'Message Kestrel') && door(w, 'Send to Kestrel').getAttribute('href') === '#energy/vault/to/1-88' && p.querySelector('.sx-dossier-acts .sui-screen-btn').getAttribute('aria-label') === 'Raid KORRIN II, 124 ore', acts(w).join());
{
  const box = actBox(w), btns = [...box.querySelectorAll('.sui-screen-btn')];
  check('…a box tagged ACTIONS, the last box of the FIRST column, the buttons stacked: the first primary, the others secondary', isBox(box) && tag(box) === 'ACTIONS' && p.querySelector('.sx-dossier-cols > .sx-dossier-col').contains(box) && [...p.querySelectorAll('.sx-dossier-cols > .sx-dossier-col:first-child .sx-sec[data-sec]')].at(-1) === box
    && box.querySelector('.sx-dossier-acts').dataset.form === 'stack' && box.querySelector('.sx-dossier-acts').classList.contains('col') && btns.every((b, i) => b.tagName === 'A' && b.classList.contains(i ? 'sui-mod-secondary' : 'sui-mod-primary')) && !/\bDO\b/.test(txt(box)));
}
check('nothing is written before an act is pressed', calls(w, 'mcp_config_set').length === 0 && calls(w, 'sim_address_open').length === 0);

// CHAIN RECORD: shut, then opened
{
  const chain = () => p.querySelector('.sx-dossier-chain');
  check('CHAIN RECORD is the last thing on the page, shut: one quiet ruled line with its field count, COPY ADDRESS and SHOW', p.querySelector('.sx-dossier-foot').lastElementChild.contains(chain()) && /^CHAIN RECORD18 FIELDSCOPY ADDRESSSHOW$/.test(txt(chain())) && chain().dataset.open === 'false' && !p.querySelector('.sx-dossier-fields')
    && chain().classList.contains('ln') && !chain().classList.contains('bx') && !chain().classList.contains('sx-sec') && [...chain().querySelectorAll('a')].at(-1).getAttribute('aria-expanded') === 'false'
    && !/structs1kestrel/.test(t) && JSON.stringify(last(w, 'mcp_object_records').args) === '{"ids":["1-88"]}', txt(chain()));
  await press(w, p, 'SHOW');
  const fields = [...p.querySelectorAll('.sx-dossier-field')].map(f => txt(f));
  check('…opened it is a box CHAIN RECORD · N FIELDS: the chain\'s own field names and values, as stored', chain().dataset.open === 'true' && isBox(chain()) && tag(chain()) === 'CHAIN RECORD · 18 FIELDS' && fields.length === 18 && fields.includes('primaryAddressstructs1kestrel0q9x2m7') && fields.includes('guildId0-2') && fields.includes('lastAction2611240') && fields.includes('rocks.amount250000000')
    && /COPY ADDRESSCOPY ALLHIDE$/.test(txt(chain())) && [...chain().querySelectorAll('a')].at(-1).getAttribute('aria-expanded') === 'true', fields.join(' | '));
  await press(w, p, 'HIDE');
  check('…and shuts again', chain().dataset.open === 'false' && !p.querySelector('.sx-dossier-fields'));
}

// the acts
await press(w, p, 'RAID · 124 ORE');
check('RAID opens the ticket the Targets screen uses, on that planet', w.location.hash === '#armada/raid/2-8840');
p = await open(w, '#lab/dossier/1-88');
await press(w, p, 'WATCH');
check('WATCH opens the planet on the map', last(w, 'mcp_raid_view_open')?.args.planetId === '2-8840' || w.location.hash === '#map/2-8840', w.location.hash);
p = await open(w, '#lab/dossier/1-88');
await press(w, p, 'CHALLENGE');
check('CHALLENGE opens the simulator addressed to them', last(w, 'sim_address_open')?.args.playerId === '1-88');
await press(w, p, 'NEVER RAID THEM');
check('protecting goes through the ticket first', /NEVER RAID THEM/.test(txt(floats(w).at(-1))) && /PROTECT/.test(txt(floats(w).at(-1))) && calls(w, 'mcp_config_set').length === 0);
await press(w, floats(w).at(-1), 'PROTECT');
check('the ticket signs the protected-list change with what was read', JSON.stringify(last(w, 'mcp_config_set')?.args) === JSON.stringify({ domain: 'combat_lists', payload: { kind: 'protected', id: '1-88', action: 'add', expected: false } }), JSON.stringify(last(w, 'mcp_config_set')));
await press(w, floats(w).at(-1), 'DONE'); await settle(w, 140);
check('after the write the page is read again: NEVER RAIDED, and a protected player\'s planet is no longer offered as a raid', /NEVER RAIDED/.test(state(w)) && acts(w).includes('ALLOW RAIDS') && acts(w)[0] === 'CHALLENGE' && !acts(w).some(a => /^RAID /.test(a)), acts(w).join());
await press(w, page(w), 'MUTE RIVALRY');
await press(w, floats(w).at(-1), 'MUTE');
check('muting a rivalry sends the grudge mute', JSON.stringify(last(w, 'mcp_config_set')?.args.payload) === JSON.stringify({ kind: 'grudge', id: '1-88', action: 'mute' }));
await press(w, floats(w).at(-1), 'DONE'); await settle(w, 140);
check('the muted rivalry is shown and can be unmuted', /RIVAL ?MUTED/.test(state(w)) && acts(w).includes('UNMUTE RIVALRY'));
door(w, 'Send to Kestrel').click(); await settle(w, 80);
check('SEND (the heading\'s door) carries the recipient', w.location.hash === '#energy/vault/to/1-88', w.location.hash);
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
  check('a player wears their guild\'s stance word as Diplomacy has it: NEUTRAL', words(s) === 'NEUTRAL,POWERED' && /^BETWEEN YOUNEUTRAL/.test(txt(sec(s, 'BETWEEN YOU'))) && acts(s)[0] === 'RAID · 124 ORE', words(s));
  s = await stance({ allied: [{ guild_id: '0-2', kind: 'ally' }] });
  check('…ALLY, and an ally\'s open planet is never offered as a raid', words(s) === 'ALLY,POWERED' && acts(s)[0] === 'CHALLENGE' && !acts(s).some(a => /^RAID /.test(a)), words(s) + ' / ' + acts(s).join());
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
check('your own heading: name, title, YOU, power, last act; one door (your planet)', name(w).textContent === 'MERIDIAN' && txt(kind(w)) === 'INDUSTRIALIST IV' && /1-194.*OUTER HARBOUR.*RANK 4.*YOU.*POWERED.*· CHARGE SPENT 8 MIN AGO/.test(state(w))
  && [...p.querySelectorAll('.sx-dossier-doors a')].map(a => a.getAttribute('aria-label')).join() === 'Map of Oymop Major' && txt(p.querySelector('.sx-dossier-count')) === 'AWARDS25 OF 33', state(w));
check('your own HOLDINGS: ALPHA (by K.alpha), ORE STORED, RAIDS WON, STRUCTS', [...sec(w, 'HOLDINGS').querySelectorAll('.sx-dossier-reading')].map(x => txt(x)).join(' | ') === 'ALPHA2,418α | ORE STOREDOYMOP MAJOR412 | RAIDS WON12OF 19 | STRUCTS8 IN THE FLEET14' && !!sec(w, 'HOLDINGS').querySelector('[data-reading="ALPHA"] .sui-text-display .sx-alpha .sx-a'), [...sec(w, 'HOLDINGS').querySelectorAll('.sx-dossier-reading')].map(x => txt(x)).join(' | '));
check('your own columns: [STANDING, ACTIONS] · [HOLDINGS, OWNS] · [TOP AWARDS, RECENT]; no BETWEEN YOU', [...p.querySelectorAll('.sx-dossier-cols > .sx-dossier-col')].map(c => [...c.querySelectorAll('.sx-sec[data-sec]')].map(s => s.dataset.sec).join('+')).join(' | ') === 'STANDING+ACTIONS | HOLDINGS+OWNS | TOP AWARDS+RECENT'
  && /^OWNSOYMOP MAJORSECURESHIELD71COMMAND SHIPHOMEFLEETHOMESLOTS8 OF 16STRUCTS14/.test(txt(sec(w, 'OWNS'))), secs(w).join() + ' ' + txt(sec(w, 'OWNS')));
check('your own acts: nothing against yourself (the awards are a view of the control line)', acts(w).join() === 'OPEN OYMOP MAJOR,OUTER HARBOUR,ARMADA' && [...p.querySelectorAll('.sx-dossier-views a')][1].getAttribute('href') === '#lab/dossier/1-194/awards', acts(w).join());
await press(w, p, 'OUTER HARBOUR');
check('GUILD opens the guild\'s page', w.location.hash === '#lab/dossier/0-1');

// ── A replicant of yours; combat not recorded ────────────────────────────────
p = await open(w, '#lab/dossier/1-4410'); t = txt(p);
check('a replicant: REPLICANT OF its owner, and COMBAT NOT RECORDED in place of the count', /1-4410.*OUTER HARBOUR.*RANK 96.*REPLICANT ?OF ?YOU.*POWERED/.test(state(w)) && txt(p.querySelector('.sx-dossier-side [data-unread]')) === 'COMBAT NOT RECORDED' && p.querySelector('.sx-dossier-side [data-unread]').classList.contains('sui-badge') && !p.querySelector('.sx-dossier-count'), state(w));
check('…the standing: read where the ledger has it, a dash where combat was never read (dim), never a zero', [...p.querySelectorAll('.sx-dossier-fam')].map(f => f.querySelector('.sx-dossier-num').textContent + ':' + f.dataset.state).join() === 'II:held,—:unknown,—:unknown,—:unknown,I:held,—:unknown' && txt(kind(w)) === 'RAIDER II'
  && [...p.querySelectorAll('.sx-dossier-fam[data-state="unknown"]')].every(f => [...f.querySelectorAll('.sui-text-label')].every(l => l.classList.contains('sui-text-hint'))));
check('…KILLS says NOT RECORDED, and the acts lead to the Armada', /KILLSNOT RECORDED—/.test(t) && acts(w).includes('ARMADA') && !acts(w).some(a => /WAR PLAN|NEVER RAID/.test(a)) && /^BETWEEN YOUREPLICANT/.test(txt(sec(w, 'BETWEEN YOU'))), acts(w).join());

// ── AWARDS: a box a family ───────────────────────────────────────────────────
p = await open(w, '#lab/dossier/1-88/awards');
const P = () => page(w), acol = i => P().querySelectorAll('.sx-dossier-awards .sx-dossier-cols > .sx-dossier-col')[i];
const fam = k => P().querySelector('.sx-dossier-family[data-family="' + k + '"]'), famsIn = c => [...c.querySelectorAll('.sx-dossier-family')].map(b => b.dataset.family).join();
const arows = b => [...b.querySelectorAll('a.sx-dossier-award')], arow = k => P().querySelector('a.sx-dossier-award[data-key="' + k + '"]');
const chosen = () => P().querySelector('.sx-dossier-chosen');
{
  const css = readFileSync(new URL('../../frontend/console/kit.css', import.meta.url), 'utf8'), own = css.slice(css.indexOf('The dossier (dossier.js)'), css.indexOf('/* Behaviours:')) + (m => (m ? m[0] : ''))(/\/\* ── Dossier, round 3[\s\S]*?(?=\n\/\* ──|$)/.exec(css));
  check('AWARDS: three columns. The first: the chosen award, FEATS, LOSSES. No STANDING box: the family boxes carry the standing', P().querySelectorAll('.sx-dossier-awards .sx-dossier-cols > .sx-dossier-col').length === 3 && !sec(w, 'STANDING') && !P().querySelector('.sx-dossier-fam')
    && [...acol(0).querySelectorAll('.sx-sec[data-sec]')].map(x => x.dataset.sec).join() === 'CHOSEN,FEATS,LOSSES' && [...acol(0).querySelectorAll('.sx-sec[data-sec]')].every(isBox), [...acol(0).querySelectorAll('.sx-sec[data-sec]')].map(x => x.dataset.sec).join());
  check('…then the six FAMILY boxes over the other two columns, split where the columns stand most level; the family the player stands highest in leads the left', famsIn(acol(1)) === 'raid,war,econ' && famsIn(acol(2)) === 'gun,build,def'
    && Math.abs(acol(1).querySelectorAll('.sx-dossier-family .ln').length - acol(2).querySelectorAll('.sx-dossier-family .ln').length) <= 1, famsIn(acol(1)) + ' | ' + famsIn(acol(2)));
  check('…a family\'s tag: its name, its tier (of its defining counter), n OF m', ['raid', 'war', 'gun', 'build', 'econ', 'def'].map(k => tag(fam(k))).join(' | ') === 'RAIDING IV · 3 OF 3 | DESTRUCTION III · 6 OF 6 | GUNNERY III · 8 OF 8 | CONSTRUCTION III · 1 OF 1 | INDUSTRY II · 3 OF 4 | DEFENSE I · 4 OF 6'
    && ['raid', 'war', 'gun', 'build', 'econ', 'def'].every(k => isBox(fam(k))) && fam('raid').getAttribute('aria-label') === 'Raiding, tier 4 of 6, 3 of 3' && fam('raid').dataset.tier === '4', ['raid', 'war', 'gun', 'build', 'econ', 'def'].map(k => tag(fam(k))).join(' | '));
  const all = [...P().querySelectorAll('.sx-dossier-family:not([data-family="feat"]) a.sx-dossier-award')];
  check('…one ROW an award: its mark, its short name, the figure (right, shortened), the tier numeral, six pips; all in the label face', all.length === 24 && all.every(x => x.classList.contains('ln') && x.getAttribute('role') === 'button' && !!x.querySelector('.sx-award-art') && x.querySelectorAll('.sx-award-pips i').length === 6 && !!x.querySelector('.sx-dossier-num') && !x.querySelector('.sui-text-display') && !x.querySelector('.sui-badge'))
    && arows(fam('raid')).map(x => txt(x)).join(' | ') === 'WON264IV | LAUNCHED402IV | SEIZED96.4KIV' && arow('raids_won').querySelectorAll('.sx-award-pips i.sx-on').length === 4 && arow('raids_won').getAttribute('aria-label') === 'Raids won: 264, tier 4 of 6'
    && arow('ore_seized').getAttribute('aria-label') === 'Ore seized: 96,400, tier 4 of 6' && arow('raids_won').dataset.state === 'earned', all.length + ' ' + arows(fam('raid')).map(x => txt(x)).join(' | '));
  check('…within a family the defining counter is first, then by tier; the awards not held follow in the same box', arows(fam('war')).map(x => x.dataset.key + ' ' + x.dataset.tier).join() === 'kills 3,cmd_kills 4,fleet_kills 3,ground_kills 3,counter_kills 2,defender_kills 2'
    && arows(fam('econ')).map(x => x.dataset.key).join() === 'alpha_refined,ore_mined,alpha_infused,planets_drained' && arows(fam('def')).map(x => x.dataset.key + ' ' + x.dataset.tier).join() === 'raids_repelled 1,damage_blocked 2,evaded_stealth 2,evaded_other 1,damage_absorbed 0,evaded_jam 0', arows(fam('def')).map(x => x.dataset.key + ' ' + x.dataset.tier).join());
  check('…an award not held is the same row in the hint tone: its figure, no numeral, quiet pips', txt(arow('planets_drained')) === 'DRAINED0' && arow('planets_drained').dataset.state === 'none' && arow('damage_absorbed').getAttribute('aria-label') === 'Damage absorbed by armour: 0, no tier'
    && [...arow('damage_absorbed').querySelectorAll('.sui-text-label')].filter(l => l.textContent).every(l => l.classList.contains('sui-text-hint')) && arow('damage_absorbed').querySelector('.sx-dossier-num').textContent === '' && !arow('damage_absorbed').querySelector('.sx-award-pips i.sx-on')
    && !!arow('damage_absorbed').querySelector('.sx-award-art[data-quiet]'), txt(arow('planets_drained')));
  const from = P().querySelector('.sx-dossier-from');
  check('…Gunnery\'s four ambit awards are ONE row of four ambit icons with their figures, each pressed on its own', P().querySelectorAll('.sx-dossier-from').length === 1 && fam('gun').contains(from) && from.classList.contains('ln') && from.parentNode.lastElementChild === from && from.getAttribute('role') === 'group' && from.getAttribute('aria-label') === 'Damage by the ambit it was fired from'
    && [...from.querySelectorAll('a.sx-dossier-ambit')].map(x => x.dataset.key.replace('damage_from_', '') + ' ' + txt(x) + ' ' + x.dataset.tier).join() === 'space 910 3,air 520 3,land 290 2,water 120 2' && from.querySelector('.sx-dossier-ambit').getAttribute('aria-label') === 'Damage from space: 910, tier 3 of 6'
    && [...from.querySelectorAll('a.sx-dossier-ambit')].every(x => !!x.querySelector('.sx-award-art i.sui-icon')), txt(from));
  const feats = sec(w, 'FEATS');
  check('…FEATS · n OF 5: those done first, each row its name and ONCE, n TIMES, DONE or NO', tag(feats) === 'FEATS · 4 OF 5' && arows(feats).map(x => txt(x)).join(' | ') === 'BREACH KILLONCE | DRY WELL6 TIMES | DOUBLE TAP2 TIMES | PIERCERDONE | PAYBACKNO'
    && arow('feat_payback').getAttribute('aria-label') === 'Beat a player who beat you: not yet' && arow('feat_dry_well').getAttribute('aria-label') === 'Won a raid that took nothing: 6 times' && !feats.querySelector('.sx-award-pips') && arow('feat_payback').dataset.state === 'none', arows(feats).map(x => txt(x)).join(' | '));
  check('…LOSSES are a box of plain rows, only when anything was lost: no tier, no pips, not pressed', isBox(sec(w, 'LOSSES')) && txt(sec(w, 'LOSSES')) === 'LOSSESORE FORFEITED3,310STRUCTS LOST58DAMAGE TAKEN2,060' && !sec(w, 'LOSSES').querySelector('.sx-award-pips') && !P().querySelector('a[data-key="structs_lost"]'));
  check('the chosen award is a box tagged with the award\'s full name, opened on the player\'s top award: its mark, the figure in the display face and the tier numeral; its family and pips; NEXT AT and its bar; a YOU row with your figure and tier',
    chosen().dataset.key === 'cmd_kills' && isBox(chosen()) && tag(chosen()) === 'COMMAND SHIPS DESTROYED' && /^COMMAND SHIPS DESTROYED31IVDESTRUCTIONNEXT AT50YOU4II$/.test(txt(chosen())) && acol(0).firstElementChild.contains(chosen())
    && chosen().querySelectorAll('.sx-dossier-reading .sui-text-display').length === 2 && !!chosen().querySelector('.sx-dossier-reading .sx-award-art') && txt(chosen().querySelector('.sx-dossier-you .sui-badge')) === 'YOU' && chosen().querySelector('.sx-dossier-you').getAttribute('aria-label') === 'Your own'
    && chosen().querySelectorAll('.sx-award-pips i').length === 6 && !!chosen().querySelector('.sui-progress-bar'), txt(chosen()));
  check('…its row is highlighted and pressed; no other is', arow('cmd_kills').classList.contains('sx-on') && arow('cmd_kills').getAttribute('aria-pressed') === 'true' && P().querySelectorAll('.sx-dossier-awards [aria-pressed="true"]').length === 1 && P().querySelectorAll('.sx-dossier-awards [aria-pressed]').length === 33
    && /\.sx-dossier-ambit\.sx-on \{[^}]*--surface-player-highlight/.test(css) && /\.ln\.sx-on \{[^}]*--surface-player-highlight/.test(css));
  plain(w, 'the awards');
  check('…no tiles, no chips, no plates: nothing in the awards is a bordered piece of its own or in the display face but the chosen figure', !P().querySelector('.sx-dossier-family .sui-text-display, .sx-dossier-family .bx, .sx-dossier-family .sui-badge, .sx-dossier-family .sx-chip'));
  const gone = OLD.concat(['sx-award-ambits', 'sx-award-loss', 'sx-award-mid', 'sx-award-foot', 'sx-award-fam', 'sx-award-famline', 'sx-award-famnum', 'sx-award-name', 'sx-award-num', 'sx-award-tier', 'sx-award-next', 'sx-award-you', 'sx-award-what',
    'sx-standing-name', 'sx-standing-num', 'sx-standing-line', 'sx-standing-text', 'sx-dossier-fig', 'sx-dossier-chain\\[']).filter(c => new RegExp('\\.' + c + '(?![a-z-])').test(css));
  check('kit.css holds none of the old tile, plate, rack, chip, hero-band or strip rules', !gone.length, gone.join());
  const used = readFileSync(new URL('../../frontend/console/dossier.js', import.meta.url), 'utf8') + readFileSync(new URL('../../frontend/console/awards.js', import.meta.url), 'utf8');
  const unused = [...new Set(css.match(/\.sx-(?:dossier|award|standing)[a-z0-9-]*/g))].filter(c => !used.includes(c.slice(1)));
  check('…and no rule for a dossier or award class the page does not draw', !unused.length, unused.join());
  check('…and the page\'s own rules set no type size, round no corner and cast no shadow', !/font-size|border-radius|box-shadow/.test(own));
  arow('alpha_refined').click(); await settle(w, 80);
  check('pressing a row chooses it; Alpha figures by K.alpha, NEXT AT in α', chosen().dataset.key === 'alpha_refined' && /^ALPHA REFINED38αIIINDUSTRYNEXT AT100αYOU2,418αIV$/.test(txt(chosen())) && arow('alpha_refined').classList.contains('sx-on') && arow('alpha_refined').getAttribute('aria-pressed') === 'true' && !arow('cmd_kills').classList.contains('sx-on')
    && !!chosen().querySelector('.sx-dossier-reading .sui-text-display .sx-alpha .sx-a') && !!arow('alpha_refined').querySelector('.sx-alpha .sx-a') && arow('alpha_refined').getAttribute('aria-label') === 'Alpha refined: 38α, tier 2 of 6' && w.location.hash === '#lab/dossier/1-88/awards', txt(chosen()));
  arow('planets_drained').click(); await settle(w, 80);
  check('…pressing an award not held chooses it too: NOT YET and what it takes', chosen().dataset.key === 'planets_drained' && /^PLANETS DRAINED DRY0NOT YETINDUSTRYNEXT AT1YOU1I$/.test(txt(chosen())) && arow('planets_drained').getAttribute('aria-pressed') === 'true', txt(chosen()));
  P().querySelector('.sx-dossier-ambit[data-key="damage_from_land"]').click(); await settle(w, 80);
  check('…and an ambit of the Gunnery row', chosen().dataset.key === 'damage_from_land' && /^DAMAGE FROM LAND290IIGUNNERYNEXT AT500YOU55I$/.test(txt(chosen())) && P().querySelector('.sx-dossier-ambit[data-key="damage_from_land"]').classList.contains('sx-on'), txt(chosen()));
  arow('feat_dry_well').click(); await settle(w, 80);
  check('…a feat has no NEXT AT', /^WON A RAID THAT TOOK NOTHING6 TIMESFEATSYOUNOT YET$/.test(txt(chosen())) && !chosen().querySelector('.sui-progress-bar'), txt(chosen()));
  check('the awards keep the player\'s acts: one line at the foot, the chain record its own line under them', P().querySelector('.sx-dossier-foot .sx-dossier-acts').dataset.form === 'row' && acts(w)[0] === 'CHALLENGE' && !!P().querySelector('.sx-dossier-foot .ln.sx-dossier-chain') && !P().querySelector('.sx-dossier-chaindoor'), acts(w).join());
}
p = await open(w, '#lab/dossier/1-4410/awards');
{
  check('each player\'s page opens on that player\'s top award', chosen().dataset.key === 'ore_seized');
  check('COMBAT NOT RECORDED: absence is not zero. A counter never read is a row that says —; one read at zero says 0', arow('kills').dataset.state === 'unknown' && txt(arow('kills')) === 'KILLS—' && arow('kills').getAttribute('aria-label') === 'Structs destroyed: not recorded'
    && arow('alpha_infused').dataset.state === 'none' && txt(arow('alpha_infused')) === 'INFUSED0α' && txt(arow('ore_seized')) === 'SEIZED5,200III', txt(arow('kills')));
  check('…a family never read says so in its tag; one with nothing held says 0 OF m', ['raid', 'econ', 'war', 'gun', 'def', 'build'].map(k => k + ':' + fam(k).dataset.state).join() === 'raid:held,econ:held,war:unknown,gun:unknown,def:unknown,build:unknown' && acol(1).querySelector('.sx-dossier-family').dataset.family === 'raid'
    && tag(fam('war')) === 'DESTRUCTION · NOT RECORDED' && tag(fam('raid')) === 'RAIDING II · 3 OF 3' && tag(fam('econ')) === 'INDUSTRY I · 2 OF 4'
    && arows(fam('gun')).map(x => txt(x)).join() === 'DEALT—,SHOTS—,SMART—,BALLISTIC—' && [...fam('gun').querySelectorAll('.sx-dossier-ambit')].map(x => txt(x) + ':' + x.dataset.state).join() === '—:unknown,—:unknown,—:unknown,—:unknown', ['raid', 'econ', 'war', 'gun', 'def', 'build'].map(k => tag(fam(k))).join(' | '));
  check('…FEATS never read say so; LOSSES: nothing lost that was recorded, so no box', tag(sec(w, 'FEATS')) === 'FEATS · NOT RECORDED' && arows(sec(w, 'FEATS')).every(x => /—$/.test(txt(x)) && x.dataset.state === 'unknown') && !sec(w, 'LOSSES'), tag(sec(w, 'FEATS')));
}
p = await open(w, '#lab/dossier/1-707/awards');
{
  const order = [...P().querySelectorAll('.sx-dossier-family:not([data-family="feat"])')].map(b => b.dataset.family);
  check('an industrial player (10 of 33): Industry leads the left column; the families with nothing held are boxes of quiet rows', acol(1).querySelector('.sx-dossier-family').dataset.family === 'econ' && order.slice().sort().join() === 'build,def,econ,gun,raid,war'
    && arows(fam('econ')).map(x => txt(x)).join() === 'REFINED135αIII,DRAINED27IV,EXTRACTED136I,INFUSED0α' && tag(fam('raid')) === 'RAIDING · 0 OF 3' && fam('raid').dataset.state === 'none' && arows(fam('raid')).map(x => txt(x)).join() === 'WON0,LAUNCHED0,SEIZED0'
    && P().querySelectorAll('a.sx-dossier-award[data-state="earned"], a.sx-dossier-award[data-state="max"]').length === 9 && chosen().dataset.key === 'planets_drained', arows(fam('econ')).map(x => txt(x)).join() + ' / ' + tag(fam('raid')));
  check('…a zero is never large: no display face in any family box', !P().querySelector('.sx-dossier-family .sui-text-display'));
  check('…the Gunnery row with two ambits fired from: all four on it, the zeros quiet', [...P().querySelectorAll('.sx-dossier-from .sx-dossier-ambit')].map(x => txt(x) + ':' + x.dataset.state).join() === '2:none,0:none,15:earned,0:none' && tag(fam('gun')) === 'GUNNERY I · 3 OF 8');
  check('…no feats: five rows that say NO; no losses: no LOSSES box', tag(sec(w, 'FEATS')) === 'FEATS · 0 OF 5' && arows(sec(w, 'FEATS')).map(x => txt(x).slice(-2)).join() === 'NO,NO,NO,NO,NO' && !sec(w, 'LOSSES'));
}
p = await open(w, '#lab/dossier/1-194/awards');
check('on your own awards there is no YOU row', !page(w).querySelector('.sx-dossier-you') && !!chosen() && chosen().dataset.key === 'alpha_refined');

// ── HULLS ────────────────────────────────────────────────────────────────────
p = await open(w, '#lab/dossier/1-194/hulls');
{
  const rows = [...p.querySelectorAll('.t tbody tr')].map(r => [...r.cells].map(c => c.textContent).join('/'));
  check('HULLS: the totals row first, then each hull with BUILT · LOST · KILLS · DAMAGE · DESTROYED, busiest first', [...p.querySelectorAll('.t thead th')].map(h => h.textContent).join('/') === 'HULL/BUILT/LOST/ITS KILLS/ITS DAMAGE/ENEMY LOST' && rows[0] === 'ALL HULLS/112/30/41/312/33' && rows[1] === 'BATTLESHIP/6/1/9/64/2' && rows.length === 11, rows.slice(0, 3).join(' | '));
  check('…the chosen hull beside it: BEST HULL, its share of the kills, and kills by ambit', /^HULLBATTLESHIPBEST HULL9KILLSOF KILLS22%BUILT6LOST1ITS DAMAGE64ENEMY LOST2$/.test(txt(sec(w, 'HULL'))) && /^KILLS BY AMBITSPACE20AIR9LAND6WATER6$/.test(txt(sec(w, 'KILLS BY AMBIT'))), txt(sec(w, 'HULL')));
  check('…COMBAT · ALL · LOST MOST', [...p.querySelectorAll('.sx-chips .sx-chip')].map(c => c.textContent).join() === 'COMBAT 11,ALL 13,LOST MOST');
  check('HULLS takes the new heading and nav; its side pieces are boxes', name(w).textContent === 'MERIDIAN' && txt(kind(w)) === 'INDUSTRIALIST IV' && p.querySelector('.sx-dossier-views .sui-mod-active').dataset.view === 'hulls' && isBox(sec(w, 'HULL')) && isBox(sec(w, 'KILLS BY AMBIT')) && !sec(w, 'STANDING'));
  plain(w, 'the hulls');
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
  check('VERSUS: the verdict line', txt(p.querySelector('.sx-award-verdict')) === 'KESTREL LEADS 3YOU 2· 1 EVEN' && p.querySelector('.sx-award-verdict').dataset.leader === 'right', txt(p.querySelector('.sx-award-verdict')));
  check('…the verdict is display-face text in the alarm tone (they lead you), not a boxed badge', p.querySelector('.sx-award-verdict').firstElementChild.classList.contains('sui-text-display') && p.querySelector('.sx-award-verdict').firstElementChild.classList.contains('sui-text-destructive')
    && !p.querySelector('.sx-award-verdict .sui-badge') && !p.querySelector('.sx-award-verdict .bx') && p.querySelector('.sx-dossier-views .sui-mod-active').dataset.view === 'versus' && txt(kind(w)) === 'RAIDER IV');
  plain(w, 'versus');
  const rows = [...p.querySelectorAll('.sx-award-vs[data-family]')];
  check('…six like-for-like rows on the defining counters, figure and tier each side, the leader marked', rows.map(r => r.dataset.family + ':' + r.dataset.leader).join() === 'raid:b,war:b,gun:b,def:even,econ:a,build:a' && txt(rows[0]) === '12IIRAIDINGRAIDS WONIV264' && txt(rows[4]) === '2,418αIVINDUSTRYALPHA REFINEDII38α'
    && rows[0].querySelector('.sx-award-side[data-flip]').dataset.lead === 'true' && rows[0].querySelector('.sx-award-side:not([data-flip])').dataset.lead === 'false' && !rows[3].querySelector('[data-lead="true"]'), rows.map(r => txt(r)).join(' | '));
  check('…each side by name and title', txt(p.querySelector('.sx-award-vs.sx-head')) === 'YOUINDUSTRIALIST IVSTANDING · YOU ALONEKESTRELRAIDER IV');
  check('…then head to head with what the data has: raids won and ore each way, the last one (no pair-level kills)', /^HEAD TO HEAD · YOUR ARMADA · 5 RAIDS1 OF 2RAIDS WON1 OF 3912ORE TAKEN212LAST2-8812 · UNDER WAYAFTER ACTION$/.test(txt(sec(w, 'HEAD TO HEAD'))) && !/KILLS/.test(txt(sec(w, 'HEAD TO HEAD'))), txt(sec(w, 'HEAD TO HEAD')));
  check('…and SWAP SIDES', [...p.querySelectorAll('a')].find(a => a.textContent === 'SWAP SIDES').getAttribute('href') === '#lab/dossier/1-194/versus/1-88');
}
p = await open(w, '#lab/dossier/1-88/versus/1-4410');
check('VERSUS takes any two players; with a third party on the left there is no head to head', /^LEVEL|LEADS/.test(txt(p.querySelector('.sx-award-verdict'))) && /GANNET-012RAIDER II/.test(txt(p.querySelector('.sx-award-vs.sx-head'))) && !sec(w, 'HEAD TO HEAD') && /NOT RECORDED/.test(txt(p.querySelector('.sx-award-verdict'))), txt(p.querySelector('.sx-award-verdict')));
p = await open(w, '#lab/dossier/1-194/versus');
check('VERSUS on your own: the players whose dossier you opened, each a door to the two of you', [...sec(w, 'VERSUS').querySelectorAll('a')].some(a => a.textContent === 'KESTREL' && a.getAttribute('href') === '#lab/dossier/1-88/versus'), txt(sec(w, 'VERSUS')));

// ── A guild: a rival ─────────────────────────────────────────────────────────
p = await open(w, '#lab/dossier/0-2'); t = txt(p);
check('a guild\'s heading: name, RIVAL GUILD as its kind in the alarm tone, id and tag, INVITED YOU, how it is joined; doors', name(w).textContent === 'TIDEWRIGHT' && txt(kind(w)) === 'RIVAL GUILD' && kind(w).classList.contains('sui-text-display') && kind(w).classList.contains('sui-text-destructive')
  && /^0-2 ?· \[TW\] ?INVITED YOU ?BY INVITE$/.test(state(w)) && [...p.querySelectorAll('.sx-dossier-doors a')].map(a => a.getAttribute('aria-label')).join() === 'Message Tidewright,Members' && !p.querySelector('.sx-dossier-views a') && p.querySelector('.sx-dossier-head > .pp.sx-dossier-mark').style.width === '56px', state(w));
check('STRENGTH: four readings across the room, each a tagged box', [...p.querySelectorAll('[data-sec="STRENGTH"] .sx-dossier-big')].map(x => txt(x)).join(' | ') === 'MEMBERS1,204 | PLANETS988 | ALPHA IN REACTORS31.9Kα | POWER250MW' && [...p.querySelectorAll('[data-sec="STRENGTH"] .sx-dossier-big')].every(b => isBox(b) && b.querySelectorAll('.sui-text-display').length === 1)
  && p.querySelector('[data-sec="STRENGTH"]').getAttribute('aria-label') === 'Strength', txt(p.querySelector('[data-sec="STRENGTH"]')));
check('BETWEEN YOU: US and THEM across the room, ore large, the stance between; Diplomacy\'s figures', /^BETWEEN YOU · 14 DUSORE TAKEN1,912RAIDS WON7 OF 12· KILLS41RIVALAFTER ACTION377ORE TAKENTHEMRAIDS WON3 OF 9· KILLS17$/.test(txt(sec(w, 'BETWEEN YOU'))) && sec(w, 'BETWEEN YOU').querySelectorAll('.sui-text-display').length === 2, txt(sec(w, 'BETWEEN YOU')));
check('LEADERSHIP: the owner by NAME, then the officers, each a door to their page', /^LEADERSHIPMARROWOWNERKESTRELRANK 3TIDEMARKRANK 4ALL 3 OFFICERS$/.test(txt(sec(w, 'LEADERSHIP'))) && sec(w, 'LEADERSHIP').querySelector('a').getAttribute('href') === '#lab/dossier/1-61', txt(sec(w, 'LEADERSHIP')));
check('SUBSTATIONS: where the guild lives, its ENTRY first and named by what it is, its owner, its members there, what each gets', /^SUBSTATIONS · 2SUBSTATIONISOWNERMEMBERSEACHLOADSTATETIDEWRIGHT ENTRY4-5ENTRYMARROW1,1887\.6KW64%OKFEEDNORTH RING4-12MEMBERSYOU6125W56%OKFEED$/.test(txt(sec(w, 'SUBSTATIONS'))), txt(sec(w, 'SUBSTATIONS')));
check('…somebody else\'s dark member on a station is not said as this guild\'s', !/OFF/.test(txt(sec(w, 'SUBSTATIONS'))));
check('ABOUT: its reactor and the fees it takes, only what it has', /^ABOUTREACTOR3-40FEE TO CASH OUT2%$/.test(txt(sec(w, 'ABOUT'))), txt(sec(w, 'ABOUT')));
check('IF YOU JOIN (where you land, the rank, what you leave) and TOKEN (with what you hold)', /^IF YOU JOINSTATEBY INVITEBY REQUESTCLOSEDBY INVITEBY GRANTSTAKE TO JOIN40αLANDS ONTIDEWRIGHT ENTRY4-5.*YOUR RANK→ 101YOU LEAVEOUTER HARBOUR$/.test(txt(sec(w, 'IF YOU JOIN'))) && /^TOKEN · TIDESUPPLY48,000EACH TIDE0\.021αYOU HOLD300$/.test(txt(sec(w, 'TOKEN'))), txt(sec(w, 'IF YOU JOIN')) + ' / ' + txt(sec(w, 'TOKEN')));
{
  const tm = () => sec(w, 'TOP MEMBERS');
  check('TOP MEMBERS: a switch only for the orders the data has', [...tm().querySelectorAll('.sx-chip')].map(c => c.textContent).join() === 'HELD AND INFUSED,RANK' && tm().dataset.order === 'alpha' && !/AWARDS/.test(txt(tm())) && /ALL 1,204 MEMBERS$/.test(txt(tm())), txt(tm()));
  [...tm().querySelectorAll('.sx-chip')].find(c => c.textContent === 'RANK').click(); await settle(w, 80);
  check('…by rank, each a door to that player\'s page', tm().dataset.order === 'rank' && /MARROWRANK 1KESTRELRANK 3TIDEMARKRANK 4/.test(txt(tm())) && [...tm().querySelectorAll('a')].find(a => a.textContent === 'KESTREL').getAttribute('href') === '#lab/dossier/1-88', txt(tm()));
}
check('a rival guild\'s acts', acts(w).join() === 'DIPLOMACY,MESSAGE,YOUR INVITATION,OWNER MARROW', acts(w).join());
{
  const box = actBox(w), line = box.querySelector('.sx-dossier-acts'), chaindoor = () => page(w).querySelector('.sx-dossier-chaindoor');
  check('…ACTIONS is a full-width box at the foot, the buttons in a row (the first primary), the CHAIN RECORD link at its right end', isBox(box) && p.querySelector('.sx-dossier-foot').contains(box) && !p.querySelector('.sx-dossier-cols').contains(box) && line.dataset.form === 'row' && line.classList.contains('ln')
    && [...line.querySelectorAll('.sui-screen-btn')].map((b, i) => b.classList.contains(i ? 'sui-mod-secondary' : 'sui-mod-primary')).every(Boolean) && line.lastElementChild === chaindoor() && txt(chaindoor()) === 'CHAIN RECORD' && chaindoor().getAttribute('aria-expanded') === 'false'
    && !p.querySelector('.sx-dossier-chain') && !p.querySelector('.sx-dossier-fields'));
  chaindoor().click(); await settle(w, 80);
  check('…the link opens the chain record as a box under the acts, and HIDE shuts it', isBox(page(w).querySelector('.sx-dossier-chain')) && /^CHAIN RECORD · \d+ FIELDS$/.test(tag(page(w).querySelector('.sx-dossier-chain'))) && page(w).querySelectorAll('.sx-dossier-field').length > 0 && chaindoor().getAttribute('aria-expanded') === 'true'
    && !!(actBox(w).compareDocumentPosition(page(w).querySelector('.sx-dossier-chain')) & 4), txt(page(w).querySelector('.sx-dossier-foot')).slice(0, 120));
  await press(w, page(w).querySelector('.sx-dossier-chain'), 'HIDE');
  check('…shut again, the link says so', !page(w).querySelector('.sx-dossier-chain') && chaindoor().getAttribute('aria-expanded') === 'false');
  plain(w, 'a guild');
}
await press(w, p, 'DIPLOMACY');
check('DIPLOMACY opens that guild in Diplomacy', w.location.hash === '#guild/diplomacy/0-2');

// ── Your own guild ───────────────────────────────────────────────────────────
p = await open(w, '#lab/dossier/0-1'); t = txt(p);
check('your own guild: YOURS, no stance badge, no BETWEEN YOU', /^0-1 ?· \[OHB\] ?YOURS ?BY REQUEST$/.test(state(w)) && txt(kind(w)) === 'GUILD' && kind(w).classList.contains('sui-text-accent') && !sec(w, 'BETWEEN YOU'), state(w));
check('WAR: each rival, raids won and ore, us and them', /^WAR · 14 D · 2 RIVALSUSTHEMTIDEWRIGHTWON7 OF 123 OF 9ORE1,912377CINDER WORKSWON2 OF 46 OF 11ORE6402,410AFTER ACTIONDIPLOMACY$/.test(txt(sec(w, 'WAR'))) && sec(w, 'WAR').querySelector('[data-rival="0-2"] a').getAttribute('href') === '#lab/dossier/0-2', txt(sec(w, 'WAR')));
check('…its sections and acts', secs(w).join() === 'SUBSTATIONS,LEADERSHIP,TOKEN,WAR,ABOUT,TOP MEMBERS,JOINING,ACTIONS' && secs(w).every(n => isBox(sec(w, n))) && acts(w).join() === 'MEMBERS,COMMAND,MESSAGES,DIPLOMACY,TOKEN' && /^LEADERSHIPSABLEOWNER/.test(txt(sec(w, 'LEADERSHIP'))), secs(w).join() + ' / ' + acts(w).join());

// ── A guild you own: people are invited to it from here ───────────────────────
{
  check('your own guild, owned by somebody else, has no INVITE', !acts(w).includes('INVITE') && !!acts(w).length);
  const x = await start({ mcp_held_guilds: { guilds: [{ guild_id: '0-2', name: 'Tidewright', signs_as: { id: '1-5124', kind: 'founder', label: 'x' } }] } });
  await open(x, '#lab/dossier/0-2');
  check('a guild a founder of yours owns: its own doors, then INVITE', acts(x).join() === 'COMMAND,MEMBERS,TOKEN,INVITE', acts(x).join());
  [...page(x).querySelectorAll('a.sui-screen-btn')].find(b => b.textContent === 'INVITE').click(); await settle(x, 60);
  check('INVITE opens that guild\'s invitation form', x.location.hash === '#guild/members/0-2/invite');
}

// ── A planet ─────────────────────────────────────────────────────────────────
p = await open(w, '#lab/dossier/2-8840'); t = txt(p);
check('a planet\'s heading: its NAME, PLANET · OPEN as its kind in the warning tone, the owner and their guild as doors, the stance', name(w).textContent === 'KORRIN II' && txt(kind(w)) === 'PLANET · OPEN' && kind(w).classList.contains('sui-text-warning') && kind(w).classList.contains('sui-text-display')
  && /^2-8840 ?· OWNER ?KESTREL ?· ?TIDEWRIGHT ?RIVAL$/.test(state(w)) && [...p.querySelectorAll('.sx-dossier-state a')].map(a => a.getAttribute('href')).join() === '#lab/dossier/1-88,#lab/dossier/0-2', state(w));
check('ORE STORED and SHIELD are tagged boxes, beside the planet\'s own map: one window an ambit, a tile a slot, a struct where one stands', txt(p.querySelector('.sx-dossier-readings')) === 'ORE STORED124SHIELD80' && [...p.querySelectorAll('.sx-dossier-readings > .sx-dossier-big')].map(b => isBox(b) + ' ' + tag(b)).join() === 'true ORE STORED,true SHIELD'
  && p.querySelector('.sx-dossier-readings .sui-text-display').classList.contains('sui-text-warning') && !!p.querySelector('.sx-dossier-big[data-reading="SHIELD"] .sui-progress-bar')
  && [...p.querySelectorAll('.sx-dossier-map-win')].map(x => x.dataset.ambit + ' ' + x.querySelectorAll('.sx-dossier-map-row > i').length + ' ' + x.querySelectorAll('.sx-award-art').length).join() === 'space 4 2,air 4 0,land 4 3,water 4 1'
  && /img\/tiles\/land\/land-2-2-middle-middle\.png/.test(p.querySelector('.sx-dossier-map-win[data-ambit="land"] i').style.backgroundImage));
p.querySelector('.sx-dossier-map').click(); await settle(w, 80);
check('…the map is a door: OPEN MAP calls Shell.map', txt(p.querySelector('.sx-dossier-map-cap')) === 'OPEN MAP' && p.querySelector('.sx-dossier-map').getAttribute('aria-label') === 'Open the map of Korrin II' && (last(w, 'mcp_raid_view_open')?.args.planetId === '2-8840' || w.location.hash === '#map/2-8840'));
p = await open(w, '#lab/dossier/2-8840');
check('STATE: the Command Ship, fleets here, slots by ambit', /^STATECOMMAND SHIPAWAY2-8812FLEETS HERE0SLOTS6 OF 16SPACE2 OF 4AIR0 OF 4LAND3 OF 4WATER1 OF 4(OWNER POWER.*)?$/.test(txt(sec(w, 'STATE'))) && sec(w, 'STATE').querySelectorAll('[data-ambit="land"] .sx-dossier-slots i.sx-on').length === 3, txt(sec(w, 'STATE')));
check('RAID HISTORY: who, what was taken, how it ended, newest first', /^RAID HISTORY · 4GANNET-012912 ORERAIDER WONDEC 12MERIDIAN388 ORERAIDER WONDEC 10SABLE—DEFENDER WONDEC 8MERIDIAN—DEFENDER WONDEC 6AFTER ACTION$/.test(txt(sec(w, 'RAID HISTORY'))), txt(sec(w, 'RAID HISTORY')));
check('STRUCTS by ambit, each with its health; a destroyed one is not standing', /^STRUCTS · 6SPACE2 OF 4ORBITAL SHIELD GENERATOR3 OF 3JAMMING SATELLITE1 OF 3AIR0 OF 4LAND3 OF 4ORE EXTRACTOR3 OF 3ORE REFINERY2 OF 3ORE BUNKER3 OF 3WATER1 OF 4FIELD GENERATOR3 OF 3$/.test(txt(sec(w, 'STRUCTS')))
  && sec(w, 'STRUCTS').querySelector('[data-struct="5-802"] .sx-health').dataset.state === 'critical', txt(sec(w, 'STRUCTS')));
check('a raidable rival planet: RAID first with the prize; ACTIONS at the foot in a row with the chain record link', acts(w).join() === 'RAID · 124 ORE,WATCH,MESSAGES,OWNER KESTREL,TEST A RAID IN THE SIMULATOR' && actBox(w).querySelector('.sui-screen-btn').getAttribute('aria-label') === 'Raid Korrin II, 124 ore'
  && p.querySelector('.sx-dossier-foot').contains(actBox(w)) && actBox(w).querySelector('.sx-dossier-acts').dataset.form === 'row' && !!actBox(w).querySelector('.sx-dossier-chaindoor') && secs(w).join() === 'STATE,RAID HISTORY,STRUCTS,ACTIONS', acts(w).join());
plain(w, 'a planet');
await press(w, p, 'TEST A RAID IN THE SIMULATOR');
check('a planet can be taken to the simulator', calls(w, 'simulator_open').length === 1 && /2-8840/.test(w.localStorage.getItem('structs.sim.raid') || ''));
p = await open(w, '#lab/dossier/2-223');
check('your own planet: SECURE, YOURS, the Command Ship HOME, and no raid on yourself', txt(kind(w)) === 'PLANET · SECURE' && kind(w).classList.contains('sui-text-accent') && /YOURS/.test(state(w)) && /COMMAND SHIPHOME/.test(txt(sec(w, 'STATE'))) && !acts(w).some(a => /^RAID /.test(a)), state(w));
p = await open(w, '#lab/dossier/2-17');
check('a planet being raided: UNDER RAID, who by, and no second raid offered', txt(kind(w)) === 'PLANET · UNDER RAID' && kind(w).classList.contains('sui-text-destructive') && /^RAID HISTORYKESTRELUNDER WAYONGOING9-88/.test(txt(sec(w, 'RAID HISTORY'))) && !acts(w).some(a => /^RAID /.test(a)), txt(sec(w, 'RAID HISTORY')));

// ── MOVE FLEET HERE: the move ticket, on a planet's page ─────────────────────
{
  const m = await start();
  const tk = () => floats(m).at(-1), btn = label => [...tk().querySelectorAll('a, button')].find(x => x.textContent.trim() === label) || null;
  const doAct = async label => { const b = [...page(m).querySelectorAll('.sx-dossier-acts .sui-screen-btn')].find(x => x.textContent === label); if (!b) throw Error('no act ' + label + ' in: ' + acts(m).join()); b.click(); await settle(m, 160); };
  const acts_ = () => [...page(m).querySelectorAll('.sx-dossier-acts .sui-screen-btn')].map(b => b.textContent);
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
  check('a raidable rival keeps RAID as its act: MOVE FLEET HERE is not a second button there', /^RAID · 124 ORE,WATCH,MESSAGES/.test(acts_().join()) && !acts_().includes('MOVE FLEET HERE'), acts_().join());
  const before = calls(m, 'terminal_fleet_move').length;
  await open(m, '#sim'); await open(m, '#lab/dossier/2-8840/move', 240);
  check('#lab/dossier/<planet>/move opens the page with the move ticket open, under Intel ▸ Dossier', !!page(m) && floats(m).length === 1 && m.location.hash === '#lab/dossier/2-8840' && page(m).querySelector('.sx-dossier-name[role="heading"]').textContent === 'KORRIN II'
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
  [...page(gone).querySelectorAll('.sx-dossier-acts .sui-screen-btn')].find(x => x.textContent === 'MOVE FLEET HERE').click(); await settle(gone, 160);
  check('a fleet already there: no ticket, said under the acts', !floats(gone).length && /YOUR FLEET IS ALREADY AT VOSSA PRIME/i.test(txt(page(gone).querySelector('.sx-dossier-foot'))), txt(page(gone).querySelector('.sx-dossier-foot')).slice(0, 200));
}
p = await open(w, '#lab/dossier/2-9999');
check('an unobserved planet says why, once, with a retry', /PLANET UNAVAILABLE/.test(txt(p.querySelector('.sx-dossier-hero'))) && (txt(p.querySelector('.sx-dossier-hero')).match(/TRY AGAIN/g) || []).length === 1 && p.querySelector('.sx-dossier-body').hidden && p.querySelector('.sx-dossier-foot').hidden, txt(p));

// ── The other kinds ──────────────────────────────────────────────────────────
p = await open(w, '#lab/dossier/4-12'); t = txt(p);
check('a substation: its name, SUBSTATION as its kind, whose it is, power as the first reading, connections', p.querySelector('.sx-dossier-name[role="heading"]').textContent === 'NORTH RING' && txt(kind(w)) === 'SUBSTATION' && kind(w).classList.contains('sui-text-accent') && /^4-12 ?· OWNER ?MERIDIAN ?YOURS$/.test(state(w)) && /^POWER1\.5KWOF2\.7KWSPARE1\.2KW$/.test(txt(sec(w, 'POWER'))) && /^CONNECTIONS108CONNECTEDEACH GETS25W$/.test(txt(sec(w, 'CONNECTIONS')))
  && acts(w).join() === 'OPEN IN ENERGY,ADD POWER,OWNER MERIDIAN', state(w) + ' / ' + txt(sec(w, 'POWER')));
check('…its chain record is shut behind the link at the end of ACTIONS', !p.querySelector('.sx-dossier-chain') && actBox(w).querySelector('.sx-dossier-acts').lastElementChild.classList.contains('sx-dossier-chaindoor') && secs(w).join() === 'POWER,CONNECTIONS,GUILDS ON IT,OWNER,ACTIONS');
check('…and the guilds that live on it', /^GUILDS ON IT · 2ENTRY OFNO GUILDTIDEWRIGHT61OUTER HARBOUR1 OFF40NO GUILD7$/.test(txt(sec(w, 'GUILDS ON IT'))), txt(sec(w, 'GUILDS ON IT')));
{
  const n = await start({ terminal_guild_banks: { at_ms: Date.now(), height: 1, banks: [{ guild_id: '0-2', name: 'Tidewright', tag: 'TW', token_name: '', denom: 'uguild.0-2', supply: 0, collateral: 0, ratio: null }] } });
  await open(n, '#lab/dossier/0-2');
  check('a guild with no token has no TOKEN box (never TOKEN · TOKEN over dashes)', !sec(n, 'TOKEN') && !!sec(n, 'SUBSTATIONS'), secs(n).join());
}
p.querySelector('.sx-dossier-chaindoor').click(); await settle(w, 80);
check('…opened: a box CHAIN RECORD · 8 FIELDS, with no address to copy', tag(p.querySelector('.sx-dossier-chain')) === 'CHAIN RECORD · 8 FIELDS' && p.querySelectorAll('.sx-dossier-field').length === 8 && /COPY ALLHIDE$/.test(txt(p.querySelector('.sx-dossier-chain'))) && !/COPY ADDRESS/.test(txt(p.querySelector('.sx-dossier-chain'))), txt(p.querySelector('.sx-dossier-chain')).slice(0, 80));
plain(w, 'another object');
p = await open(w, '#lab/dossier/5-3185');
check('a struct: type, ambit, health, where it stands', p.querySelector('.sx-dossier-name[role="heading"]').textContent === 'COMMAND SHIP' && /ONLINE/.test(state(w)) && /^STRUCTCOMMAND SHIPAMBITSPACEHEALTH4$/.test(txt(sec(w, 'STRUCT'))) && /^STANDSATBRELL IV2-4410$/.test(txt(sec(w, 'STANDS'))), txt(p));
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
check('an object the chain does not have', /NOT ON THE CHAIN/.test(state(w)) && !acts(w).length && !actBox(w) && txt(kind(w)) === 'STRUCT' && /CHAIN RECORDNOT ON THE CHAIN/.test(txt(p.querySelector('.sx-dossier-foot'))), txt(p));
p = await open(w, '#lab/dossier/7-3');
check('a kind the Console has no readings for: its id, OBJECT, and the chain record opened', p.querySelector('.sx-dossier-name[role="heading"]').textContent === '7-3' && txt(kind(w)) === 'OBJECT' && !!p.querySelector('.sx-dossier-chain') && p.querySelector('.sx-dossier-chain').dataset.open === 'true' && !secs(w).length && !actBox(w), txt(p));
p = await open(w, '#lab/dossier/nonsense');
check('not an id', /NOT AN OBJECT ID/.test(txt(p)));

// ── Each section on its own ──────────────────────────────────────────────────
{
  const part = await start({ terminal_achievements: () => { throw new Error('Guild API 503 /activity: record offline'); }, mcp_raids: () => { throw new Error('raid activity unavailable'); } });
  p = await open(part, '#lab/dossier/1-88');
  check('a section that cannot be read says so in its own words; the rest stand', /RECORD OFFLINE/.test(txt(p.querySelector('[data-part="standing"]'))) && !sec(part, 'STANDING') && /^OWNSKORRIN IIOPEN/.test(txt(sec(part, 'OWNS'))) && /^BETWEEN YOURIVALYOUR ARMADABY YOUON YOURAIDSNOT READHIT YOU5 TIMES/.test(txt(sec(part, 'BETWEEN YOU')))
    && !p.querySelector('.sx-dossier-loud') && acts(part)[0] === 'RAID · 124 ORE' && /CHAIN RECORD18 FIELDS/.test(txt(p)), txt(p));
  const dead = await start();
  p = await open(dead, '#lab/dossier/1-999999');
  check('a player that cannot be read: the header says so once, with a retry, and nothing is drawn under it', /OBJECT NOT FOUND/.test(txt(p.querySelector('.sx-dossier-hero'))) && (txt(p.querySelector('.sx-dossier-hero')).match(/TRY AGAIN/g) || []).length === 1 && p.querySelector('.sx-dossier-body').hidden);
  const slow = await start();
  const real = slow.__FIX__.terminal_achievements;
  slow.__FIX__.terminal_achievements = a => new Promise(r => slow.setTimeout(() => r(real(a)), 400));
  await go(slow, '#lab/dossier/1-88'); await settle(slow, 150);
  check('each section draws as it arrives: who it is and what they own stand while the record is still read', page(slow).querySelector('.sx-dossier-name[role="heading"]').textContent === 'KESTREL' && /^OWNSKORRIN II/.test(txt(sec(slow, 'OWNS'))) && /READING THE RECORD/.test(txt(page(slow))) && !page(slow).querySelector('.sx-dossier-fam'));
  await settle(slow, 500);
  check('…and the record fills in when it lands', page(slow).querySelectorAll('.sx-dossier-fam').length === 6 && txt(page(slow).querySelector('.sx-dossier-kind .sx-dossier-loud')) === 'RAIDER IV');
}

// ── Last known first, then what is read now ──────────────────────────────────
{
  const back2 = await start();
  await open(back2, '#lab/dossier/1-88', 400);
  await open(back2, '#lab/dossier/1-194', 300);
  const real = back2.__FIX__.terminal_achievements;
  back2.__FIX__.terminal_achievements = a => new Promise(r => back2.setTimeout(() => r(real(a)), 400));
  await go(back2, '#lab/dossier/1-88'); await settle(back2, 40);
  check('a page opened again draws what it read last time at once: the record stands while it is read again', page(back2).querySelectorAll('.sx-dossier-fam').length === 6 && !/READING THE RECORD/.test(txt(page(back2))) && txt(page(back2).querySelector('.sx-dossier-kind .sx-dossier-loud')) === 'RAIDER IV', txt(page(back2)));
  await settle(back2, 500);
  check('…and the fresh answer, the same, leaves it as drawn', page(back2).querySelectorAll('.sx-dossier-fam').length === 6);

  const lag = await start();
  const fixed = lag.__FIX__.terminal_achievements;
  let asked = 0;
  lag.__FIX__.terminal_achievements = a => { asked++; const v = fixed(a); return asked === 1 ? { ...v, refreshing: true, coverage: { combat: 'none' } } : { ...v, refreshing: false }; };
  p = await open(lag, '#lab/dossier/1-88', 200);
  check('a record still being rebuilt is drawn as it stands', /COMBAT NOT RECORDED/.test(txt(page(lag))) && asked === 1, txt(page(lag)));
  await settle(lag, 1700);
  check('…asked again, and the heading redrawn when the rebuilt record lands', asked === 2 && !/COMBAT NOT RECORDED/.test(txt(page(lag))) && /AWARDS\s*\d+ OF 33/.test(txt(page(lag))), 'asked ' + asked + ': ' + txt(page(lag).querySelector('.sx-dossier-hero')));
  await settle(lag, 5500);
  check('…and not again once it says it is current', asked === 2);

  const behindProfile = await start();
  const prof = behindProfile.__FIX__.mcp_player_profile;
  let reads = 0;
  behindProfile.__FIX__.mcp_player_profile = a => { reads++; return { ...prof(a), last_known: reads === 1 }; };
  await open(behindProfile, '#lab/dossier/1-88', 200);
  await settle(behindProfile, 1700);
  check('a player read from the app\'s last copy is read once more, then left alone', reads === 2 && name(behindProfile).textContent === 'KESTREL');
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
  check('with names hidden a player\'s page shows the id, not the name', p.querySelector('.sx-dossier-name[role="heading"]').textContent === '1-88' && !/KESTREL/.test(txt(p)), txt(p).slice(0, 120));
  p = await open(wh, '#lab/dossier/2-8840');
  check('…a planet\'s owner and its raiders too', /OWNER ?1-88/.test(state(wh)) && !/KESTREL|GANNET|SABLE/.test(txt(p)), txt(p).slice(0, 300));
  p = await open(wh, '#lab/dossier/1-194');
  check('…your own name stays', p.querySelector('.sx-dossier-name[role="heading"]').textContent === 'MERIDIAN');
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
  check('a player\'s page says THEIR PLANET for a planet with no name: the WATCH button and the OWNS row do not repeat the owner', acts(w).includes('WATCH') && [...page(w).querySelectorAll('.sx-dossier-acts a')].some(a => a.getAttribute('aria-label') === 'Watch THEIR PLANET' || /their planet/i.test(a.getAttribute('aria-label') || '')) && !acts(w).some(a => /2-5512|GANNET-012\'S/.test(a))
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
{
  /* Round 3 (REVIEW_3 T1, T2, T3, D4, D11, D17 and the layout notes), on the live account's shapes. */
  const css = readFileSync(new URL('../../frontend/console/kit.css', import.meta.url), 'utf8');
  const w = await start();
  const state = x => txt(page(x).querySelector('.sx-dossier-state'));
  await open(w, '#lab/dossier/2-21740', 300);
  check('R3 T1: another player\'s unnamed planet is headed "<OWNER>\'S PLANET", its owner by name from their profile; the id is the quiet line',
    name(w).textContent === "MARROW'S PLANET" && /^2-21740 ?· OWNER ?MARROW/.test(state(w)) && acts(w).includes('OWNER MARROW') && !/PLANET 2-21740|OWNER 1-61/.test(txt(page(w))), name(w).textContent + ' | ' + state(w) + ' | ' + acts(w).join());
  check('R3: the planet page says its owner\'s power (what they draw of what they can, and the state)', /OWNER POWER ?6\.0KW ?OF ?10\.2KW ?POWERED$/.test(txt(sec(w, 'STATE'))) && sec(w, 'STATE').querySelector('[data-power="on"]') !== null, txt(sec(w, 'STATE')));
  const structNames = [...sec(w, 'STRUCTS').querySelectorAll('.sx-dossier-struct > a')].map(a => a.textContent);
  check('R3: a struct\'s name on a planet is read whole (it wraps between its words; it is not cut)', structNames.includes('PLANETARY DEFENSE CANNON') && structNames.includes('HIGH ALTITUDE INTERCEPTOR') && structNames.includes('ORBITAL SHIELD GENERATOR')
    && /\.sx-dossier-struct > a \{[^}]*overflow-wrap: break-word/.test(css) && !/\.sx-dossier-struct > a \{[^}]*ellipsis/.test(css) && /\.sx-dossier-struct > a > \.sui-text-label \{ white-space: normal/.test(css), structNames.join());
  check('R3: the mark of a thing with no portrait is a small box, not a 112px tile around a 24px icon', page(w).querySelector('.sx-dossier-head > .pp.sx-dossier-mark').style.width === '56px');
  await open(w, '#lab/dossier/2-8840', 300);
  check('R3 T3: a raid\'s day is written DEC 12, never 12-12', /DEC 12/.test(txt(sec(w, 'RAID HISTORY'))) && !/\d\d-\d\d(?!\d)/.test(txt(sec(w, 'RAID HISTORY')).replace(/2-8840/g, '')), txt(sec(w, 'RAID HISTORY')));

  /* D17: a guild-mate the app marked (they hit you) and who is on the never-raid list. */
  w.__SHARED__.grudges = [{ player_id: '1-12', label: 'Sable', guild_id: '0-1', source: 'auto', attacks: 1, structs_lost: 0, muted: false, expired: false, last_seen_ms: Date.now() - 86400000 }];
  w.__SHARED__.protected = ['1-12'];
  await open(w, '#lab/dossier/1-12', 300);
  check('R3 D17: a guild-mate carries no rival mark and no raid acts; a mark the app made of them can be taken off',
    /SAME GUILD/.test(state(w)) && !/WAR PLAN|RIVAL|NEVER RAIDED/.test(state(w)) && !acts(w).some(a => /WAR PLAN|ALLOW RAIDS|NEVER RAID|MARK AS RIVAL|MUTE|^RAID/.test(a)) && acts(w).includes('NOT A RIVAL'), state(w) + ' | ' + acts(w).join());
  const btw = sec(w, 'BETWEEN YOU');
  check('R3 D17: nothing says NO RAIDS over HIT YOU 1 TIME; the stance has a line of its own, clear of BY YOU',
    !/NO RAIDS/.test(txt(btw)) && /HIT YOU ?1 TIME/.test(txt(btw)) && btw.querySelector('[data-stance="SAME GUILD"]') !== null && !btw.querySelector('.sx-dossier-pair .sui-badge'), txt(btw));
  w.__SHARED__.grudges = []; w.__SHARED__.protected = [];
  await open(w, '#lab/dossier/1-61', 300);
  check('R3 D17: a stranger with no raid held between you reads NO RAIDS HELD; the acts are named for your own rivals, not the War plan', /NO RAIDS HELD/.test(txt(sec(w, 'BETWEEN YOU'))) && acts(w).includes('MARK AS RIVAL') && !acts(w).some(a => /WAR PLAN/.test(a)), txt(sec(w, 'BETWEEN YOU')) + ' | ' + acts(w).join());
  check('R3: the planet\'s row in OWNS and the word under a reading are read whole (wrap, not cut)', /\.ds-place > \.sx-place > \.sui-text-label:first-child \{[^}]*white-space: normal/.test(css) && !!sec(w, 'OWNS').querySelector('.ds-place') && [...sec(w, 'HOLDINGS').querySelectorAll('.ds-what > .sui-text-hint')].every(x => !x.classList.contains('el')));
  check('R3 D17: the heading says what the block measures (charge spent), not LAST ACT', /CHARGE SPENT \d+ (S|MIN|H|D) AGO/.test(state(w)) && !/LAST ACT/.test(state(w)), state(w));
}
{
  /* The pace of the chain is measured, not assumed: 2,250 blocks an hour (a 1.6 s block) makes 9,000 blocks four hours, not fifteen. */
  const now = Date.now();
  const fast = { totals: {}, liveness: [{ ts_ms: now - 3 * 3600000, height: 2612440 - 3 * 2250 }, { ts_ms: now - 2 * 3600000, height: 2612440 - 2 * 2250 }, { ts_ms: now - 3600000, height: 2612440 - 2250 }, { ts_ms: now, height: 2612440 }] };
  const w = await start({ mcp_game_stats_snapshot: fast });
  await open(w, '#lab/dossier/1-61', 300);
  const st = txt(page(w).querySelector('.sx-dossier-state'));
  check('R3 D17: an age is worked at the chain\'s measured pace (40 blocks at 1.6 s is about a minute)', /CHARGE SPENT 1 MIN AGO/.test(st) && page(w).querySelector('[data-last="age"]') !== null, st);
  const none = await start({ mcp_game_stats_snapshot: () => { throw new Error('offline'); } });
  await open(none, '#lab/dossier/1-61', 300);
  check('R3 D17: with no measure there is no guessed age: the blocks, in full', /CHARGE SPENT 40 BLOCKS AGO/.test(txt(page(none).querySelector('.sx-dossier-state'))), txt(page(none).querySelector('.sx-dossier-state')));
}
{
  /* D11: the guild's token, as the Token page says it; the officers, as Members counts them. */
  const banks = { at_ms: Date.now(), height: 2612440, banks: [{ guild_id: '0-1', name: 'Outer Harbour', tag: 'OHB', token_name: 'Bleep', denom: 'uguild.0-1', collateral: 1000000, collateral_exact: '1000000', supply: 52930000000, supply_exact: '52930000000', ratio: 0.0000188929 }] };
  const w = await start({ terminal_guild_banks: banks, mcp_inventory: a => ({ player: { player_id: a.player }, assets: [{ denom: 'ualpha', amount: 242286039988, amount_exact: '242286039988', exponent: 6 }, { denom: 'uguild.0-1', amount: 535160, amount_exact: '535160', exponent: 6 }] }) });
  await open(w, '#lab/dossier/0-1', 400);
  const tok = txt(sec(w, 'TOKEN'));
  check('R3 D11: YOU HOLD is the exact holding (0.53516, never 1)', /YOU HOLD ?0\.53516$/.test(tok), tok);
  check('R3 D11: a token worth less than a hundredth of an Alpha says how many one Alpha buys, never EACH 0α', /ONE ALPHA BUYS ?52,930 BLEEP/.test(tok) && !/EACH BLEEP ?0/.test(tok), tok);
  check('R3 D1/D2: the guild\'s Alpha tile says what it counts', /ALPHA IN REACTORS/.test(txt(page(w).querySelector('[data-sec="STRENGTH"]'))));
  check('R3: a leadership row is one line: the name gives way, the role and the doors keep their place', !!sec(w, 'LEADERSHIP').querySelector('.ds-person') && /\.ln\.ds-person \{ flex-wrap: nowrap/.test(readFileSync(new URL('../../frontend/console/kit.css', import.meta.url), 'utf8')));
  const solo = await start({ terminal_guild_admin_overview: a => ({ ok: true, guild_id: a.guildId || '0-1', name: '', owner: '1-61', member_count: 9919, officers: [{ player_id: '1-61', rank: 1 }], grants: [], rank_grants: [], pending: [], me: { player_id: '1-194', member: false } }) });
  await open(solo, '#lab/dossier/0-2', 400);
  check('R3 D11: a guild whose one officer is its owner has 1 officer, as Members counts, not NO OFFICERS', /ALL 1 OFFICER$/.test(txt(sec(solo, 'LEADERSHIP'))) && !/NO OFFICERS/.test(txt(sec(solo, 'LEADERSHIP'))), txt(sec(solo, 'LEADERSHIP')));
}
{
  /* T2: the same alert four times is one row with its count, after the deeds. */
  const now = Date.now(), alert = (i, ago) => ({ id: 'a' + i, t_ms: now - ago, actor: 'REGISTRY', severity: 'notice', subject: { kind: 'player', id: '1-194' }, words: 'alert · Power utilization crossed 80% — now at 8' + i + '% (141.0' + i + 'MW/166.95MW)' });
  const lines = [alert(4, 17 * 60000), alert(3, 7 * 3600000), alert(2, 23 * 3600000), alert(1, 86400000), { id: 'd1', t_ms: now - 2 * 86400000, actor: 'ORDER', order: 'Sweep', subject: { kind: 'player', id: '1-194' }, words: 'swept 7α from 7 player(s) to you' }];
  const w = await start({ mcp_feed_lines: () => ({ lines, names: {} }) });
  await open(w, '#lab/dossier/1-194', 300);
  const rows = [...sec(w, 'RECENT').querySelectorAll('[data-times]')];
  check('R3 T2: RECENT puts the deed first and folds the repeated alert into one row with ×4', rows.length === 2 && rows[0].dataset.kind === 'deed' && rows[1].dataset.kind === 'alert' && rows[1].dataset.times === '4' && /×4/.test(rows[1].textContent), rows.map(r => r.dataset.kind + ':' + r.textContent).join(' | '));
  check('R3 T2: a line is written in History\'s words (a real plural, never PLAYER(S))', /7 players/i.test(rows[0].textContent) && !/\(s\)/i.test(rows[0].textContent), rows[0].textContent);
  await open(w, '#lab/dossier/1-88', 300);
  await open(w, '#lab/dossier/1-194/versus', 300);
  const vs = page(w).querySelector('[data-versus="1-88"]');
  check('R3: Versus on your own page lists each player with the raids between you, each way', !!vs && /KESTREL ?1-88 ?BY YOU ?1 OF 2 ?ON YOU ?1 OF 3/.test(txt(vs)), txt(vs));
  await open(w, '#lab/dossier/1-194/hulls', 300);
  const tally = page(w).querySelector('[data-sec="TALLY"]');
  check('R3 D4: under the hull table the record\'s totals stand beside what the hulls account for', !!tally && /ALL KILLS ?\d+ ?BY HULLS ?41/.test(txt(tally)) && /STRUCTS LOST ?\d+ ?BY HULLS ?30/.test(txt(tally)), txt(tally));
}
done();
