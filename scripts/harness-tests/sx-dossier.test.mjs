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
check('a player: what is between you, from the rival record', /BETWEEN YOU/.test(t) && /HIT YOU3 TIMES/.test(t) && /ORE TAKEN FROM YOU212/.test(t) && /LAST2H AGO/.test(t), t);
check('a player: planet and fleet as rows with their state', /PLANET 2-4410SHIELD 80 · ORE 4,096MAP/.test(t) && /FLEET 9-88AWAY · 2-8812 · 6 STRUCTSMAP/.test(t), t);
check('a player: held and record readings', /ORE4,096/.test(t) && /ALPHA250/.test(t) && /STRUCTS9/.test(t) && /RAIDS WON12 OF 19/.test(t) && /KILLS41/.test(t), t);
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

await press(w, floats(w)[0], 'SEND');
check('SEND goes to the vault and the dossier closes with the room change', w.location.hash === '#energy/vault' && !floats(w).length);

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
check('a planet: owner, shield, ore, structs, raid state', /PLANET 2-4410/.test(t) && /OWNERKESTREL 1-88/.test(t) && /SHIELD80/.test(t) && /ORE4,096/.test(t) && /STRUCTS2 OF 16/.test(t) && /UNDER RAID/.test(t) && /STATEONGOING/.test(t) && /BYYOU 1-194/.test(t), t);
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
check('your own guild', /ORBITAL HYDRO 0-1/.test(t) && /YOURS/.test(t) && /MEMBERS5,078/.test(t) && !/BETWEEN YOU/.test(t) && /COMMAND/.test(t), t);

// ── The other kinds ──
w.Dossier.open('4-7'); await settle(w, 80);
t = txt(floats(w)[0]);
check('a substation: power in watts, load, connections', /SUBSTATION 4-7/.test(t) && /POWER9\.2KW/.test(t) && /IN USE8\.5KW/.test(t) && /CONNECTIONS41/.test(t) && /OWNERYOU 1-194/.test(t), t);
w.Dossier.open('5-3185'); await settle(w, 80);
t = txt(floats(w)[0]);
check('a struct: type, ambit, health, where it is', /COMMAND SHIP 5-3185/.test(t) && /ONLINE/.test(t) && /AMBITSPACE/.test(t) && /HEALTH4/.test(t) && /AT2-4410/.test(t), t);
w.Dossier.open('9-88'); await settle(w, 80);
t = txt(floats(w)[0]);
check('a fleet: away, where, structs', /FLEET 9-88/.test(t) && /AWAY/.test(t) && /AT2-8812/.test(t) && /STRUCTS6/.test(t), t);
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
w.Dossier.open('5-1'); await settle(w, 80);
check('an object the chain does not have', /NOT ON THE CHAIN/.test(txt(floats(w)[0])), txt(floats(w)[0]));
check('one dossier at a time', floats(w).length === 1);
done();
