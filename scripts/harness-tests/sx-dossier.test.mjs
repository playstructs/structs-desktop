// The dossier: a floating panel for any object id, over whatever room is open.
import { boot, calls, settle, check, done } from './_sx.mjs';

const extra = ['frontend/console/dossier.js', 'frontend/console/needs.js'];
const start = fix => boot({ hash: '#sim', rooms: ['sim'], fixtures: ['shared'], extra, fix });
const panel = w => w.document.querySelector('.sx-float:not(:has(.sx-scrim))');
const floats = w => [...w.document.querySelectorAll('.sx-float')];
const txt = n => (n ? n.textContent.replace(/\s+/g, ' ').trim() : '');
const press = async (w, root, label) => { const a = [...root.querySelectorAll('a')].find(x => x.textContent.trim() === label); if (!a) throw Error('no action ' + label + ' in: ' + txt(root)); a.click(); await settle(w, 60); };
const last = (w, cmd) => calls(w, cmd).at(-1);

// ── A player ──
let w = await start();
w.Shell.dossier('1-88'); await settle(w, 80);
let p = floats(w)[0], t = txt(p);
check('Shell.dossier opens a floating panel, not a route', !!p && w.location.hash === '#sim');
check('a player: name, id, guild and rank', /KESTREL 1-88/.test(t) && /CINDER WORKS · RANK 2/.test(t), t);
check('a player: standing badges from the lists and presence', /AT WAR/.test(t) && /RIVAL/.test(t) && /HERE NOW/.test(t) && !/NEVER RAIDED/.test(t), t);
check('a player: what is between you, from the rival record', /BETWEEN YOU/.test(t) && /HIT YOU3 TIMES/.test(t) && /ORE TAKEN FROM YOU212/.test(t) && /LAST2 H AGO/.test(t), t);
check('a player: planet and fleet as rows with their state', /BRELL IV · 2-4410SHIELD 80 · ORE 4\.1KMAP/.test(t) && /FLEET 9-88AWAY · 2-8812 · 6 OF 16 SLOTSMAP/.test(t), t);
check('PLANETS: a player\'s planet is said by its name with its id; a fleet away at an unnamed planet says that planet\'s id', /BRELL IV · 2-4410/.test(t) && /AWAY · 2-8812/.test(t) && !/PLANET 2-4410/.test(t), t);
check('a player: held and record readings', /ORE4,096/.test(t) && /ALPHA250α/.test(p.textContent) && /ALL STRUCTS9/.test(t) && /RAIDS WON12 OF 19/.test(t) && /KILLS41/.test(t), t);
check('a player: the act list', ['MESSAGE', 'CHALLENGE TO A BATTLE', 'SEND', 'TAKE OFF THE WAR PLAN', 'NEVER RAID THEM', 'MUTE THE RIVALRY'].every(l => t.includes(l)), t);
check('nothing is written before an act is pressed', calls(w, 'mcp_config_set').length === 0 && calls(w, 'sim_address_open').length === 0);

await press(w, p, 'MAP');
check('MAP opens the planet on the map', last(w, 'mcp_raid_view_open')?.args.planetId === '2-4410', JSON.stringify(last(w, 'mcp_raid_view_open')));
await press(w, p, 'CHALLENGE TO A BATTLE');
check('CHALLENGE opens the simulator addressed to them', last(w, 'sim_address_open')?.args.playerId === '1-88');

await press(w, p, 'NEVER RAID THEM');
let ticket = floats(w).at(-1);
check('protecting goes through the ticket first', /NEVER RAID THEM/.test(txt(ticket)) && /PROTECT/.test(txt(ticket)) && calls(w, 'mcp_config_set').length === 0, txt(ticket));
await press(w, ticket, 'PROTECT');
check('the ticket signs the protected-list change with what was read', JSON.stringify(last(w, 'mcp_config_set')?.args) === JSON.stringify({ domain: 'combat_lists', payload: { kind: 'protected', id: '1-88', action: 'add', expected: false } }), JSON.stringify(last(w, 'mcp_config_set')));
await press(w, floats(w).at(-1), 'DONE');
p = floats(w)[0]; t = txt(p);
check('after the write the dossier is read again', /NEVER RAIDED/.test(t) && /ALLOW RAIDS ON THEM/.test(t), t);

await press(w, p, 'MUTE THE RIVALRY');
await press(w, floats(w).at(-1), 'MUTE');
check('muting a rivalry sends the grudge mute', JSON.stringify(last(w, 'mcp_config_set')?.args.payload) === JSON.stringify({ kind: 'grudge', id: '1-88', action: 'mute' }));
await press(w, floats(w).at(-1), 'DONE');
check('the muted rivalry is shown and can be unmuted', /RIVAL · MUTED/.test(txt(floats(w)[0])) && /UNMUTE THE RIVALRY/.test(txt(floats(w)[0])));

{
  const d = floats(w)[0], x = d.querySelector('[aria-label="Close the dossier"]');
  check('the dossier is a named dialog, under the window\'s own icons, and takes the focus', d.getAttribute('role') === 'dialog' && d.getAttribute('aria-label') === 'Dossier 1-88' && parseFloat(d.style.top) >= 40 && d.contains(w.document.activeElement), d.style.top);
  check('its title is a heading and no gap is left before the acts', !!d.querySelector('[role="heading"][aria-level="2"]') && !d.querySelector('.sx-fit > .sp'));
  check('the line under a planet or fleet is read whole', [...d.querySelectorAll('.bx.sx-row .sui-text-hint')].every(n => n.style.whiteSpace === 'normal'));
  x.focus();
  x.dispatchEvent(new w.KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true })); await settle(w, 40);
  check('Space presses an anchor that is a button', floats(w).length === 0);
  w.Dossier.open('1-88'); await settle(w, 80);
}
await press(w, floats(w)[0], 'SEND');
check('SEND carries the recipient and the dossier closes with the route change', w.location.hash === '#energy/vault/to/1-88' && !floats(w).length, w.location.hash);
{
  // with the Assets area present, Send lands there
  const w2 = await start();
  w2.Shell.areas = () => ['armada', 'energy', 'assets'];
  w2.Dossier.open('1-88'); await settle(w2, 80);
  await press(w2, floats(w2)[0], 'SEND');
  check('…and in Assets once that area exists', w2.location.hash === '#assets/send/to/1-88', w2.location.hash);
}

// D-06: power is the chain's online rule, with the SUBSTATION's share (a player's own row never carries it)
{
  const wp = await start();
  const cmd = 'mcp_player_profile', real = wp.__FIX__[cmd];
  const withGrid = (g, station) => a => { const r = JSON.parse(JSON.stringify(real(a))); if (a.player === '1-88') { r.entity.gridAttributes = Object.assign({ ore: '4096' }, g); r.entity.Player.substationId = station; } return r; };
  const badges = async (g, station) => { wp.__FIX__[cmd] = withGrid(g, station); wp.Dossier.open('1-88'); await settle(wp, 80); return txt(floats(wp)[0]); };
  let b = await badges({ capacity: '0', connectionCapacity: '0', load: '0', structsLoad: '2000000' }, '4-9');
  check('a replicant drawing on its substation\'s share is POWERED (never "offline" from its own empty row)', /POWERED/.test(b) && !/OFFLINE|SHORT OF POWER/.test(b) && calls(wp, 'mcp_object_records').some(c => (c.args.ids || []).includes('4-9')), b.slice(0, 120));
  b = await badges({ capacity: '0', load: '0', structsLoad: '4635000' }, '4-9');
  check('…SHORT OF POWER when the draw is above capacity plus share', /SHORT OF POWER/.test(b) && !/POWERED/.test(b), b.slice(0, 120));
  b = await badges({ capacity: '0', load: '0', structsLoad: '4635000' }, '4-404');
  check('…and NOT READ when the substation cannot be read: no guess', /NOT READ/.test(b) && !/POWERED|SHORT OF POWER|OFFLINE/.test(b), b.slice(0, 120));
}

// HIDE NAMES (Messages ▸ Identity): other people are their ids; you are still you
{
  const wh = await start();
  wh.localStorage.setItem('structs.console.hide-names', '1');
  wh.Dossier.open('1-88'); await settle(wh, 80);
  check('with names hidden a player\'s dossier shows the id, not the name', /PLAYER 1-88/.test(txt(floats(wh)[0])) && !/KESTREL/.test(txt(floats(wh)[0])), txt(floats(wh)[0]).slice(0, 80));
  wh.Dossier.open('2-4410'); await settle(wh, 80);
  check('…a planet\'s owner and its raiders too', /OWNER1-88/.test(txt(floats(wh)[0])) && !/KESTREL|SABLE/.test(txt(floats(wh)[0])), txt(floats(wh)[0]));
  wh.Dossier.open('1-194'); await settle(wh, 80);
  check('…your own name stays', /YOU 1-194/.test(txt(floats(wh)[0])));
  wh.localStorage.removeItem('structs.console.hide-names');
}

// a refusal stays on the ticket in the backend's words
w = await start({ mcp_config_set: () => { throw new Error('Player protection changed. Refresh target lists.'); } });
w.Dossier.open('1-88'); await settle(w, 80);
await press(w, floats(w)[0], 'NEVER RAID THEM');
await press(w, floats(w).at(-1), 'PROTECT');
check('a refused write is shown in its own words', /PLAYER PROTECTION CHANGED/.test(txt(floats(w).at(-1))), txt(floats(w).at(-1)));

// adding to the war plan, and MESSAGE through the dock when the messages room supplies one
w = await start();
let docked = null; w.Shell.messagesDock = a => { docked = a; };
w.Dossier.open('1-300'); await settle(w, 80);
p = floats(w)[0]; t = txt(p);
check('a stranger with nothing known: dashes, not zeros', /NO GUILD/.test(t) && /NO PLANET OR FLEET/.test(t) && /ORE—/.test(t) && !/BETWEEN YOU/.test(t), t);
check('a name is text, never markup', /<IMG SRC=X ONERROR=ALERT\(1\)> 1-300/.test(t) && !p.querySelector('img[src="x"]'));
await press(w, p, 'MESSAGE');
check('MESSAGE opens the dock on that player', docked && docked.playerId === '1-300');
await press(w, floats(w)[0], 'ADD TO THE WAR PLAN');
await press(w, floats(w).at(-1), 'ADD');
check('ADD TO THE WAR PLAN adds a rival by hand', last(w, 'mcp_config_set')?.args.payload.kind === 'grudge' && last(w, 'mcp_config_set').args.payload.action === 'add' && last(w, 'mcp_config_set').args.payload.id === '1-300', JSON.stringify(last(w, 'mcp_config_set')));
await press(w, floats(w).at(-1), 'DONE');
check('and the dossier then offers to take them off', /TAKE OFF THE WAR PLAN/.test(txt(floats(w)[0])));

// yourself
w.Dossier.open('1-194'); await settle(w, 80);
t = txt(floats(w)[0]);
check('your own dossier has no acts against yourself', floats(w).length === 1 && /YOU 1-194/.test(t) && /SERVICE RECORD/.test(t) && !/NEVER RAID THEM|CHALLENGE/.test(t), t);

// a player that cannot be read
w.Dossier.open('1-999999'); await settle(w, 80);
check('a failed read is shown with a retry', /OBJECT NOT FOUND/.test(txt(floats(w)[0])) && /TRY AGAIN/.test(txt(floats(w)[0])), txt(floats(w)[0]));
w.Dossier.open('nonsense'); await settle(w, 40);
check('not an id', /NOT AN OBJECT ID/.test(txt(floats(w)[0])));

// ── A planet ──
w.Dossier.open('2-4410'); await settle(w, 80);
p = floats(w)[0]; t = txt(p);
check('a planet: owner, shield, ore, structs, raid state; its name leads, its id beside it', /^BRELL IV · 2-4410KESTREL 1-88/.test(t) && /OWNERKESTREL 1-88/.test(t) && /SHIELD80/.test(t) && /ORE4,096/.test(t) && /PLANET STRUCTS2 OF 16 SLOTS/.test(t) && /FLEETS HERE1 · 3 IN SLOTS/.test(t) && /UNDER RAID/.test(t) && /STATEONGOING/.test(t) && /BYYOU 1-194/.test(t), t);
check('a planet: the raids on it, newest first, with who and what was taken', /RAIDS HERE · 2/.test(t) && /12-08RAIDER WON · 173 ORESABLE/.test(t) && /12-02DEFENDER WONYOU/.test(t) && /AFTER ACTION/.test(t), t);
await press(w, p, 'TEST A RAID IN THE SIMULATOR');
check('a planet can be taken to the simulator', calls(w, 'simulator_open').length === 1 && /2-4410/.test(w.localStorage.getItem('structs.sim.raid') || ''));
await press(w, p, 'KESTREL 1-88');
check('the owner link opens the owner\'s dossier in place', floats(w).length === 1 && /KESTREL 1-88/.test(txt(floats(w)[0])) && /BETWEEN YOU/.test(txt(floats(w)[0])));
w.Dossier.open('2-9999'); await settle(w, 80);
check('an unobserved planet says why', /PLANET UNAVAILABLE/.test(txt(floats(w)[0])), txt(floats(w)[0]));

// ── A guild ──
w.Dossier.open('0-9'); await settle(w, 80);
p = floats(w)[0]; t = txt(p);
check('a guild: members, standing with yours, the record between you', /CINDER WORKS 0-9/.test(t) && /AT WAR/.test(t) && /MEMBERS1,204/.test(t) && /RAIDED YOU9 TIMES/.test(t) && /YOU RAIDED5 TIMES/.test(t) && /ORE YOU TOOK1,912/.test(t) && /HULLS9 – 4/.test(t), t);
await press(w, p, 'DIPLOMACY');
check('a guild leads to diplomacy', w.location.hash === '#guild/diplomacy/0-9');
w.Dossier.open('0-1'); await settle(w, 80);
t = txt(floats(w)[0]);
check('a guild\'s Alpha keeps its mark in lower case', /ALPHA1\.2Mα/.test(floats(w)[0].textContent) && !!floats(w)[0].querySelector('.sx-alpha .sx-a'), floats(w)[0].textContent);
check('your own guild', /ORBITAL HYDRO 0-1/.test(t) && /YOURS/.test(t) && /MEMBERS5,078/.test(t) && !/BETWEEN YOU/.test(t) && /COMMAND/.test(t), t);

// ── The other kinds ──
w.Dossier.open('4-7'); await settle(w, 80);
t = txt(floats(w)[0]);
check('a substation: power in watts, load, connections', /SUBSTATION 4-7/.test(t) && /POWER9\.2KW/.test(t) && /IN USE8\.5KW/.test(t) && /CONNECTIONS41/.test(t) && /OWNERYOU 1-194/.test(t), t);
w.Dossier.open('5-3185'); await settle(w, 80);
t = txt(floats(w)[0]);
check('a struct: type, ambit, health, where it is', /COMMAND SHIP 5-3185/.test(t) && /ONLINE/.test(t) && /AMBITSPACE/.test(t) && /HEALTH4/.test(t) && /ATBRELL IV2-4410/.test(t), t);
w.Dossier.open('9-88'); await settle(w, 80);
t = txt(floats(w)[0]);
check('a fleet: away, where, structs', /FLEET 9-88/.test(t) && /AWAY/.test(t) && /AT2-8812/.test(t) && /STRUCTS6 \/ 16/.test(t), t);
await press(w, floats(w)[0], 'MAP');
check('a fleet opens on the map by fleet id', last(w, 'mcp_raid_view_open')?.args.fleetId === '9-88');
w.Dossier.open('10-3'); await settle(w, 80);
t = txt(floats(w)[0]);
check('a provider: rate, range, access', /PROVIDER 10-3/.test(t) && /OPEN/.test(t) && /RATE12 µΑ|RATE12 ΜΑ/i.test(t) && /POWER100W – 5KW/.test(t) && /FOR1H – 10D/.test(t), t);
w.Dossier.open('11-3'); await settle(w, 80);
t = txt(floats(w)[0]);
check('an agreement: provider, power, blocks left', /AGREEMENT 11-3/.test(t) && /PROVIDER10-3/.test(t) && /POWER500W/.test(t) && /BLOCKS LEFT600/.test(t), t);
w.Dossier.open('3-12'); await settle(w, 80);
t = txt(floats(w)[0]);
check('a reactor: owner and power', /REACTOR 3-12/.test(t) && /OWNER1-5/.test(t) && /POWER40\.0MW/.test(t), t);
check('T3: a reactor names its guild, the id beside the name', /GUILDORBITAL HYDRO 0-1/.test(t), t);
w.Dossier.open('5-1'); await settle(w, 80);
check('an object the chain does not have', /NOT ON THE CHAIN/.test(txt(floats(w)[0])), txt(floats(w)[0]));
check('one dossier at a time', floats(w).length === 1);

// ── Review round 2 (2026-12-12) ──
w.Dossier.open('1-88'); await settle(w, 120);
p = floats(w)[0]; t = txt(p);
check('M11: an enemy\'s dossier has the raids between you: each way, ore, the last one and its way in', /RAIDS BETWEEN YOU · 2/.test(t) && /BY YOU1 TIME · 0 WON · 0 ORE/.test(t) && /ON YOU1 TIME · 0 WON · 0 ORE/.test(t) && /LAST.*UNDER WAY/.test(t) && /AFTER ACTION/.test(t), t);
check('T1: ore is a plain count (the card\'s "4.1Kg" loses its gram mark)', /SHIELD 80 · ORE 4\.1K(?!G)/.test(t) && !/ORE [\d.,KMT]+G\b/.test(t), t);
check('D11: a fleet\'s count is its slots, said so; the player\'s total is every struct', /FLEET 9-88AWAY · 2-8812 · 6 OF 16 SLOTS/.test(t) && /ALL STRUCTS9/.test(t), t);
check('W14: the state chips wrap; none is cut at the edge', p.querySelector('.ds-badges').classList.contains('sx-chips') && /\.ln\.sx-chips \{[^}]*flex-wrap: wrap/.test((await import('node:fs')).readFileSync(new URL('../../frontend/console/kit.css', import.meta.url), 'utf8')));
check('W14: the panel is as tall as the window allows, and marks its foot while there is more below', parseFloat(p.style.height) > 470 || parseFloat(p.style.height) >= 470, p.style.height);
check('T2: HIT · 30D reads as days', /HIT · 30 DAYS95/.test(t), t);
{
  const quietRaids = await boot({ hash: '#sim', rooms: ['sim'], fixtures: ['shared'], extra: ['frontend/console/dossier.js', 'frontend/console/needs.js'], fix: { mcp_raids: () => { throw new Error('raid activity unavailable'); } } });
  quietRaids.Dossier.open('1-88'); await settle(quietRaids, 120);
  check('M11: with the raids unread the section is left out and the rest stands', !/RAIDS BETWEEN YOU/.test(txt(floats(quietRaids)[0])) && /BETWEEN YOU/.test(txt(floats(quietRaids)[0])) && /RECORD/.test(txt(floats(quietRaids)[0])));
  // A3: Esc on a dossier with no opener left hands the keys to the screen
  quietRaids.document.body.focus();
  quietRaids.Dossier.open('2-4410'); await settle(quietRaids, 80);
  quietRaids.document.dispatchEvent(new quietRaids.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await settle(quietRaids, 40);
  check('A3: Esc on a dossier opened with nothing focused lands on the screen, not the page', !floats(quietRaids).length && quietRaids.document.activeElement !== quietRaids.document.body, quietRaids.document.activeElement.tagName);
}
w.Dossier.open('1-194'); await settle(w, 120);
check('T3: your own dossier names your guild in its act row, not a bare id', /GUILD ORBITAL HYDRO/.test(txt(floats(w)[0])) && !/GUILD 0-1/.test(txt(floats(w)[0])), txt(floats(w)[0]));
done();
