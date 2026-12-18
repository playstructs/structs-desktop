// The Guild room, app round 5 (C3): ONE page per player. A member is opened on the player's page, GUILD tab, in place —
// the room's own member page and Access's person page are gone (their old addresses are rewritten once). Stations open
// their page in place; names, not ids, in the Inbox and on Settings ▸ Money; ENTRY n% FULL · MOVE ENTRY in FROM YOU,
// signed in place; QUIET FOR on Members.
//
//   node scripts/harness-tests/sx-guild-c3.test.mjs
import { boot, text, calls, settle, check, done } from './_sx.mjs';

const open = (hash, fix) => boot({ hash, rooms: ['guild'], fixtures: ['guild'], fix });
/* The Guild room with the object pages beside it (as the app loads them): the guild's members by the guild's own ids. */
const OBJ = ['frontend/console/dossier.js', 'frontend/console/objects.js', 'frontend/console/needs.js'];
const openPages = (hash, fix) => boot({ hash, rooms: ['guild'], fixtures: ['shared', 'intel', 'objects', 'guild'], extra: OBJ, fix });
const openMerged = hash => boot({ hash, rooms: ['guild'], fixtures: ['shared', 'intel', 'objects', 'guild'], extra: OBJ, merged: true });
const by = (w, sel, label) => [...w.document.querySelectorAll(sel)].find(n => n.textContent.trim() === label);
const press = async (w, label, scope = '#workspace', ms = 120) => { const n = by(w, scope + ' a', label); if (!n) throw Error('no control ' + label); n.click(); await settle(w, ms); };
const float = w => { const f = [...w.document.querySelectorAll('.sx-float')].at(-1); return f ? f.textContent.replace(/\s+/g, ' ') : ''; };
const last = (w, command) => calls(w, command).slice(-1)[0];
const lit = w => (w.document.querySelector('#sx-main .sui-screen-nav-items .sui-mod-active') || {}).textContent;
const objTab = w => { const a = w.document.querySelector('#workspace .sx-objtabs .sui-mod-active'); return a ? String(a.dataset.tab || a.textContent).toLowerCase() : ''; };
const sec = (w, name) => w.document.querySelector('#workspace [data-sec="' + name + '"]');
const spyOpen = w => { const got = []; w.Shell.open = (id, tab) => got.push(id + (tab ? '/' + tab : '')); return got; };

/* ── N1: a Members row is the player's ONE page, GUILD tab, in place ── */
for (const [how, make] of [['beside the object pages', openPages], ['on the merged page', openMerged]]) {
  const w = await make('#guild/members');
  await settle(w, 200);
  const row = [...w.document.querySelectorAll('#workspace tbody tr')].find(r => /TERN 1-61/.test(r.textContent));
  row.click(); await settle(w, 400);
  const t = text(w);
  check('N1 ' + how + ': a Members row opens the player\'s page at its GUILD tab, over Members', w.location.hash === '#guild/members/@1-61/guild' && lit(w) === 'MEMBERS' && objTab(w) === 'guild', w.location.hash + ' ' + lit(w));
  check('N1 ' + how + ': it is this guild\'s Tern, with rank, rights and the officer\'s acts', /IN ORBITAL HYDRO/.test(t) && /RANK3/.test(t) && /TERN'S RIGHTS ON ORBITAL HYDRO/.test(t) && /* objects.js (R4, another builder): only the button for what is picked; nothing picked → SET RANK alone. */ /SET RANK(SAVE RIGHTS)?RESET NAMEREMOVE/.test(t) && !/NOT IN YOUR GUILD/.test(t), t.slice(0, 400));
}
{
  const w = await openPages('#guild/members/player/1-907');
  await settle(w, 400);
  const t = text(w);
  check('N1: the old member address lands on the same page (rewritten once, BACK never returns to it)', w.location.hash === '#guild/members/@1-907/guild' && w.history.length === 1 && /IN ORBITAL HYDRO/.test(t) && /RANK50/.test(t) && !w.document.querySelector('#workspace .gd-one'), w.location.hash + ' ' + t.slice(0, 200));
  const a = await openPages('#guild/access/player/1-322');
  await settle(a, 400);
  check('N1: Access\'s old person page is the same page, over Access', a.location.hash === '#guild/access/@1-322/guild' && lit(a) === 'ACCESS' && /ILEX'S RIGHTS ON ORBITAL HYDRO/.test(text(a)), a.location.hash + ' ' + text(a).slice(0, 200));
}

/* N1: the invite screen's SET RANK AND RIGHTS, once set, opens the member's page (GUILD tab) over the members. */
{
  const w = await open('#guild/members/0-16/invite');
  const i = w.document.querySelector('#workspace input[aria-label="Who to invite"]'); i.value = '1-5130'; i.dispatchEvent(new w.Event('input', { bubbles: true })); await settle(w, 420);
  const r = w.document.querySelector('#workspace input[aria-label="Rank they join at"]'); r.value = '5'; r.dispatchEvent(new w.Event('input', { bubbles: true })); r.dispatchEvent(new w.Event('change', { bubbles: true })); await settle(w);
  const got = spyOpen(w);
  await press(w, 'SET RANK AND RIGHTS'); await press(w, 'SET', '.sx-float', 200); await press(w, 'DONE', '.sx-float', 200);
  await settle(w, 120);
  check('N1: SET RANK AND RIGHTS, signed, opens the member\'s page at its GUILD tab over the members', last(w, 'mcp_member_set').args.player === '1-5130' && got.join() === '1-5130/guild' && w.location.hash === '#guild/members/0-16', got.join() + ' ' + w.location.hash);
}

/* N1: an invitation that was taken up: CHANGE opens the player's page (GUILD tab) where you are. */
{
  const w = await open('#guild/members');
  const H = w.__INVITES__; H.offers.$mine = H.view({ id: '$mine', guild: '0-16', guild_name: 'North Ring', mine: true, local: true, from: '1-194', to: '1-5410', to_name: 'Tern', state: 'joined', player: '1-5410', done_ms: Date.now() });
  const host = w.GuildInvites.offer('$mine', { alive: () => true, changed: () => {} });
  w.document.getElementById('workspace').append(host); await settle(w, 200);
  const got = spyOpen(w);
  const change = [...host.querySelectorAll('a')].find(x => x.textContent === 'CHANGE');
  if (change) change.click(); await settle(w, 40);
  check('N1: an invitation\'s CHANGE opens the player\'s page at its GUILD tab, in place', !!change && got.join() === '1-5410/guild' && w.location.hash === '#guild/members', got.join() + ' ' + host.textContent.slice(0, 160));
}

/* ── N2: stations open their page in place ── */
{
  let w = await open('#guild/command/settings/joining');
  let got = spyOpen(w);
  await press(w, '4-9');
  check('N2: Settings ▸ Joining ENTRY STATION opens the station page in place', got.join() === '4-9' && w.location.hash === '#guild/command/settings/joining', got.join() + ' ' + w.location.hash);
  w = await open('#guild/members/station/4-8');
  got = spyOpen(w);
  await press(w, 'STATION');
  check('N2: the members of one station: STATION opens that station\'s page in place', got.join() === '4-8' && /^#guild\/members/.test(w.location.hash), got.join());
  w = await open('#guild/members');
  await press(w, 'NO POWER 1');
  got = spyOpen(w);
  const link = [...w.document.querySelectorAll('#workspace tbody a')].find(a => /^4-\d+$/.test(a.textContent));
  if (link) link.click(); await settle(w, 40);
  check('N2: a member with no power: the station cell opens the station\'s page in place', !!link && got.join() === link.textContent && !/energy/.test(w.location.hash), got.join());
  check('N2: no Guild link leaves for Energy', ![...w.document.querySelectorAll('#workspace a')].some(a => /^#energy\/station\//.test(a.getAttribute('href') || '')));
}

/* ── N3: names, not ids ── */
{
  let w = await open('#guild/inbox/0-7');
  await settle(w, 200);
  const t = text(w);
  check('N3: Inbox FROM and INVITED BY say the inviter\'s name', /TIDEWRIGHT0-7MOLEENTRYINVITED/.test(t) && /INVITED BYMOLE 1-700/.test(t) && !/FROM1-700|INVITED BY1-700/.test(t), t.slice(0, 600));
  w = await open('#guild/command/settings/money', { mcp_infusions: { player_id: '1-194', reactors: [{ id: '3-1', moniker: 'Hydro Core', status: 'BOND_STATUS_BONDED' }], infusions: [], pending: [] } });
  let s = text(w);
  check('N3: Settings ▸ Money names the primary reactor, its id beside', /PRIMARY REACTORNOWHYDRO CORE3-1/.test(s) && calls(w, 'mcp_infusions').length === 1, s.slice(0, 600));
  const got = spyOpen(w);
  await press(w, 'HYDRO CORE');
  check('N3: …and opens the reactor\'s page in place', got.join() === '3-1');
  w = await open('#guild/command/settings/money', { mcp_infusions: () => { throw 'infusions unavailable'; } });
  s = text(w);
  check('N3: a reactor whose name was not read stays its id', /PRIMARY REACTORNOW3-1/.test(s), s.slice(0, 400));
}

/* ── N4: ENTRY n% FULL · MOVE ENTRY in FROM YOU, the entry ticket in place ── */
{
  /* The sample's signer may not name the entry station; an officer who may (the lever open) sees the need. */
  const may = x => { const g = JSON.parse(JSON.stringify(w0.__FIX__.terminal_guild_admin_overview(x))); g.levers.entry_substation = { ok: true, why: null }; return g; };
  const w0 = await open('#guild/inbox');
  let w = await open('#guild', { terminal_guild_admin_overview: may });
  { const ws = await open('#guild'); await settle(ws, 200); check('N4: without the right to name the entry station, FROM YOU asks nothing of it', !!sec(ws, 'FROM YOU') && !/% FULL/.test(sec(ws, 'FROM YOU').textContent)); }
  await settle(w, 200);
  const from = sec(w, 'FROM YOU'), ft = from ? from.textContent : '';
  check('N4: FROM YOU says the entry station is full, what new members land on, and MOVE ENTRY', /OH ENTRY 96% FULL/.test(ft) && /NEW MEMBERS LAND ON 5W/.test(ft) && !!by(w, '#workspace [data-sec="FROM YOU"] a', 'MOVE ENTRY'), ft);
  await press(w, 'MOVE ENTRY', '#workspace', 300);
  let f = float(w);
  check('N4: MOVE ENTRY opens the entry ticket over Command: now, the guild\'s other stations by load, the preview', /MOVE ENTRY/.test(f) && /NOWOH ENTRY · 96% FULL/.test(f) && /OH ELITES · 70% · 500W EACH/.test(f) && /STAYED THERE · 7 D78% · 7 OF 9/.test(f) && w.location.hash === '#guild' && last(w, 'terminal_guild_admin_preview').args.action === 'entry_substation' && last(w, 'terminal_guild_admin_preview').args.args.substation === '4-8', f);
  check('N4: who stayed there is read for the ticket', calls(w, 'mcp_entry_stayed').length >= 1);
  await press(w, 'MOVE ENTRY', '.sx-float', 300);
  const a = last(w, 'terminal_guild_admin');
  check('N4: signed in place: the entry station moved to the one picked', !!a && a.args.action === 'entry_substation' && a.args.args.substation === '4-8' && a.args.guildId === '0-1' && w.location.hash === '#guild', JSON.stringify(a && a.args));
  w = await open('#guild', { terminal_guild_admin_overview: may, terminal_guild_admin_preview: x => ({ ok: false, problems: ['the station is not yours to name'], warnings: [], signed_as: { player_id: '1-194' }, guild_id: x.guildId, action: x.action, summary: '', target: null, payload: {}, impact: null }) });
  await settle(w, 200);
  await press(w, 'MOVE ENTRY', '#workspace', 300);
  f = float(w);
  check('N4: a refused move says so in the backend\'s words and signs nothing', /THE STATION IS NOT YOURS TO NAME/.test(f) && !calls(w, 'terminal_guild_admin').length, f);
  const low = JSON.parse(JSON.stringify(w.__FIX__.mcp_grid_stations));
  low.stations[0].drawn_mw = 6000000;
  w = await open('#guild', { terminal_guild_admin_overview: may, mcp_grid_stations: low });
  await settle(w, 200);
  check('N4: under 90% there is no entry need', !/% FULL/.test((sec(w, 'FROM YOU') || {}).textContent || ''), (sec(w, 'FROM YOU') || {}).textContent);
}

/* ── #19: QUIET FOR on Members ── */
{
  let w = await open('#guild/members');
  const q = sec(w, 'QUIET FOR'), cols = q ? [...q.querySelectorAll('[data-quiet]')].map(c => c.dataset.quiet + '=' + c.firstChild.textContent) : [];
  check('#19: QUIET FOR buckets the members by days since their last act (NOW · 1 H · 1 D · 7 D · 7 D+)', cols.join(' ') === 'NOW=4 1 H=3 1 D=1 7 D=2 7 D+=1' && /^QUIET FOR · 1 7 D\+/.test(q.textContent), cols.join(' ') + ' ' + (q && q.textContent));
  check('#19: the 7 D+ count is the QUIET 7 D+ filter\'s', /QUIET 7 D\+ 1/.test(text(w)));
  check('#19: it is drawn as a picture with its words for a reader', !!q.querySelector('[role="img"][aria-label^="Members by how long they have been quiet: NOW 4"]'));
  w = await open('#guild/members', { terminal_guild_members: a => { const r = JSON.parse(JSON.stringify(w.__FIX__.terminal_guild_members(a))); delete r.block_secs; return r; } });
  check('#19: with no chain pace, QUIET FOR is absent, never zeros', !sec(w, 'QUIET FOR'));
}

done();
