// Work ▸ the Cluster's own pages (rooms/cluster.js): your share, who sends for whom, contributions, the bounty.
import { boot, text, calls, go, settle, check, done } from './_sx.mjs';
import { readFileSync } from 'node:fs';

const ROOM = '!guild:structs.test', ROOM2 = '!tern:structs.test';
// The rooms a Work door leads to are other builders'; here they only need to exist.
async function open(hash, fix = {}) {
  const w = await boot({ hash, rooms: ['work'], fixtures: ['work'], fix });
  for (const id of ['armada', 'comms', 'lab']) w.Shell.register(id, { subs: [], render() {} });
  return w;
}
const refuse = words => () => { throw new Error(words); };
const tab = w => (w.document.querySelector('.sui-screen-nav-item[aria-current="page"]') || {}).textContent;
const byText = (root, t, sel = 'a') => [...root.querySelectorAll(sel)].find(a => a.textContent.trim() === t);
const ws = w => w.document.getElementById('workspace');
const float = w => w.document.querySelector('.sx-float');
async function press(w, t, root) { const a = byText(root || ws(w), t); if (!a) throw new Error('no control ' + t); a.click(); await settle(w, 60); }
const sign = (w, verb) => press(w, verb, float(w));
const fixture = async (w, command, args = {}) => { const f = w.__FIX__[command]; return typeof f === 'function' ? f(args) : JSON.parse(JSON.stringify(f)); };
/* ── The Cluster ────────────────────────────────────────────────────────── */
{
  const w = await open('#cluster/cluster'); await settle(w, 120);
  const t = text(w);
  check('everyone this machine works with is listed', /TERN\s*1 NOW\s*57\s*88\s*HASHING/.test(t) && /MARROW\s*—\s*35/.test(t) && /ILEX\s*—\s*—\s*212/.test(t), t);
  check('session readings and Orders come from the backend', /SOLVED FOR OTHERS\s*92/.test(t) && /SENT FOR YOU\s*31/.test(t) && /HASHING\s*\d/.test(t) && /LAST PASS\s*\d+ (S|MIN)/.test(t) && /REFUSED\s*2/.test(t) && /WORK ORDER\s*RUNNING/.test(t) && /SIGN ORDER\s*HOLDING/.test(t));
  check('what is owed is summed from unsettled credits', /OWED\s*2g/.test(t));
  {
    /* REVIEW_2 D14 + A4. */
    const sess = [...ws(w).querySelectorAll('.sx-sec')].find(x => x.firstChild.textContent === 'THIS SESSION');
    check('D14: the Cluster\'s two counts say which way the work went, under the session they are counted over', /^THIS SESSION\s*SOLVED FOR OTHERS\s*92\s*SENT FOR YOU\s*31/.test(sess.textContent.replace(/\s+/g, ' ')), sess.textContent.slice(0, 120));
    const liveRegion = w.document.getElementById('sx-live');
    check('A4: once the Cluster is drawn the live region no longer says READING', !!liveRegion && !/READING/i.test(liveRegion.textContent) && /THE CLUSTER READ/i.test(liveRegion.textContent) && !ws(w).querySelector('.sx-loading'), liveRegion && liveRegion.textContent);
    await settle(w, 10200);
    check('A4: a quiet re-read ten seconds on says nothing again', /THE CLUSTER READ/i.test(liveRegion.textContent) && !/READING/i.test(liveRegion.textContent) && calls(w, 'crew_links').length >= 2, liveRegion.textContent + ' ' + calls(w, 'crew_links').length);
    const slow = await open('#cluster/cluster', { crew_links: a => new Promise(ok => setTimeout(() => ok(typeof w.__FIX__.crew_links === 'function' ? w.__FIX__.crew_links(a) : JSON.parse(JSON.stringify(w.__FIX__.crew_links))), 300)) });
    const region = slow.document.getElementById('sx-live');
    check('A4: while it is being read the region says so…', /READING THE CLUSTER/i.test(region.textContent), region.textContent);
    await settle(slow, 500);
    check('A4: …and when it lands the region says it is read', /THE CLUSTER READ/i.test(region.textContent) && !/READING/i.test(region.textContent), region.textContent);
  }
  {
    const box = [...ws(w).querySelectorAll('.sx-sec')].find(s => s.firstChild.textContent === 'THIS SESSION'), readings = box.querySelectorAll('.sx-kvs > .wk-over'), rows = [...box.lastChild.children].slice(1);
    check('the session box is five readings, not a grid of counters', readings.length === 5 && !/MH\/S|READY|STARTED|FREE/.test(box.textContent), box.textContent);
    check('the session shows the last three records as rows', rows.length === 3 && /RECEIVED ?NEW CALDER ?FROM ?TERN/.test(rows[0].textContent) && !/spent|contribution/i.test(box.textContent), rows.map(r => r.textContent).join(' | '));
    const foot = [...ws(w).querySelectorAll('.ln')].find(r => byText(r, 'WORK ALONE'));
    check('the actions are the last row of the room and held to its bottom edge', foot.classList.contains('sx-end') && foot.parentElement.classList.contains('sx-fill-col') && !foot.nextElementSibling && !!byText(foot, 'BOUNTY'));
    check('bounty is one line of three readings', ws(w).querySelectorAll('.sx-sec')[3].firstChild.textContent === 'BOUNTY' && ws(w).querySelectorAll('.sx-sec')[3].querySelectorAll('.sx-kvs > .wk-over').length === 3);
    /* Round 3 (P4, W2): a checkbox and a disabled button were both named CONTRIBUTE. One act applies at a time, and it is the only control of that name. */
    const named = [...ws(w).querySelectorAll('a, label, input')].filter(n => (n.textContent || n.getAttribute('aria-label') || '').trim() === 'CONTRIBUTE');
    check('while contributing the act is WORK ALONE, and nothing shut is named CONTRIBUTE', !!byText(foot, 'WORK ALONE') && !byText(foot, 'WORK ALONE').hasAttribute('aria-disabled') && named.length === 0 && /CONTRIBUTINGYES/.test(text(w)), named.length + ' ' + text(w).slice(0, 200));
    /* W2: "IN SYNC WITH ORBITAL HYDRO" stood over "CLUSTER · 0 — NOBODY IN SYNC YET". The table is who work went between. */
    check('the table of players is the work shared, not who is in sync', /WORK SHARED · 3/.test(text(w)) && !/NOBODY IN SYNC/.test(text(w)) && !/CLUSTER · \d/.test(text(w)));
    /* W2: "BOUNTY OFFERED 1" against "NO BOUNTIES OFFERED": two counts, each said for whose it is. */
    const money = ws(w).querySelectorAll('.sx-sec')[3].textContent;
    check('bounty counts say whose they are', /YOU OFFER1OTHERS OFFER1OWED/.test(money) && !/OFFERED|IN CLUSTER/.test(money), money);
    /* W2 at 1280: "SOLVED FO…", "SENT FOR …", "LAST P…". A label stands over its value and is never cut. */
    const css = readFileSync(new URL('../../frontend/console/kit.css', import.meta.url), 'utf8');
    check('a reading\'s label is whole: it stands over its value (W2)', [...readings].every(r => r.firstChild.classList.contains('sui-text-label') && !r.querySelector('.el')) && [...readings].map(r => r.firstChild.textContent).join('|') === 'SOLVED FOR OTHERS|SENT FOR YOU|HASHING|LAST PASS|REFUSED'
      && /\.wk-over > \.sui-text-label, \.wk-over > span, \.wk-over > \.ln \{ white-space: normal; overflow-wrap: break-word;/.test(css));
  }
  byText(ws(w), 'TERN').click(); await settle(w);
  check('a player name opens their dossier', /\/@1-61$/.test(w.location.hash), w.location.hash);

  await go(w, '#cluster/cluster');
  const save = byText(ws(w), 'SAVE');
  check('save is off until something changes', save.hasAttribute('aria-disabled'));
  ws(w).querySelector('button[aria-label="More"]').click(); await settle(w);
  check('a change arms save', !save.hasAttribute('aria-disabled'));
  save.click(); await settle(w, 80);
  const s = calls(w, 'crew_work_set');
  check('the work limit is saved with the rest of the share untouched', s.length === 1 && s[0].args.config.max_slots === 5 && s[0].args.config.cap_pct === 50 && s[0].args.config.enabled === true, JSON.stringify(s));
  check('nothing is sent to signing when only the limit changed', calls(w, 'crew_submit_set').length === 0);

  await press(w, 'WORK ALONE');
  check('working alone asks first', /WORK ALONE/.test(float(w).textContent) && calls(w, 'crew_work_set').length === 1);
  await sign(w, 'WORK ALONE');
  check('working alone turns contributing off', calls(w, 'crew_work_set').length === 2 && calls(w, 'crew_work_set')[1].args.config.enabled === false);
}
{
  const w = await open('#cluster/cluster/share', { crew_work_set: refuse('window is not trusted') });
  ws(w).querySelector('input[type="checkbox"]').click(); await settle(w);
  await press(w, 'SAVE');
  check('a refused save is shown in the backend words', /WINDOW IS NOT TRUSTED/.test(text(w)), text(w).slice(0, 300));
}
{
  const links = await (async () => { const w = await open('#cluster/queue'); return fixture(w, 'crew_links'); })();
  const stalled = JSON.parse(JSON.stringify(links)); stalled.bus.node_stalled = true; stalled.bus.node_lag = 14;
  let w = await open('#cluster/cluster', { crew_links: stalled });
  check('a stalled node reads as behind the Cluster', /BEHIND THE CLUSTER · NODE 14 BLOCKS BEHIND/.test(text(w)) && /BEHIND\s*WITH ORBITAL HYDRO/.test(text(w)) && !!byText(ws(w), 'WORK ALONE') && !byText(ws(w), 'REJOIN'), text(w).slice(0, 160));
  const blocked = JSON.parse(JSON.stringify(links)); blocked.cluster.work = { state: 'blocked', blocked_by: 'power', blocked_detail: 'not enough power to hash' };
  w = await open('#cluster/cluster', { crew_links: blocked });
  check('a blocked work Order reads as behind, with its reason', /BEHIND THE CLUSTER · NOT ENOUGH POWER TO HASH/.test(text(w)) && /WORK ORDER\s*BLOCKED BY POWER/.test(text(w)));
  const alone = JSON.parse(JSON.stringify(links)); alone.helping = false; alone.cluster.proofs = []; alone.cluster.pherals_for_you = [];
  w = await open('#cluster/cluster', { crew_links: alone, crew_work_config: { config: { enabled: false, interval_secs: 120, difficulty_threshold: 8, max_slots: 4, dry_run: false, bus: '', prefer_paying: true, cap_pct: 50 }, tally: { helped: [] } } });
  check('not contributing reads as alone, with nobody listed', /ALONE\s*NOT CONTRIBUTING TO ORBITAL HYDRO/.test(text(w)) && /WORK SHARED · 0\s*NO WORK SHARED YET/.test(text(w)) && /CONTRIBUTINGNO/.test(text(w)) && !byText(ws(w), 'WORK ALONE')
    && [...ws(w).querySelectorAll('a, label')].filter(n => n.textContent.trim() === 'CONTRIBUTE').length === 1, text(w).slice(0, 300));
  await press(w, 'CONTRIBUTE'); await sign(w, 'CONTRIBUTE');
  check('contribute turns contributing on through the ticket', calls(w, 'crew_work_set').length === 1 && calls(w, 'crew_work_set')[0].args.config.enabled === true);

  const odd = JSON.parse(JSON.stringify(links));
  odd.feed = [{ kind: 'posted', text: 'event 44: 8A909CFDA55E595227A55D1EA1D904B7', at_ms: Date.now() - 5000 }, { kind: 'accepted', text: "spent a pheral's contribution for 5-9: AAAAAAAAAAAAAAAAAAAAAAAA", at_ms: Date.now() - 9000 }, { kind: 'accepted', text: "spent 1-195's contribution for 5-1950: BBBBBBBBBBBBBBBBBBBBBBBB", at_ms: Date.now() - 9000 }];
  odd.cluster.pherals_for_you = Array.from({ length: 9 }, (_, i) => ({ player: '1-' + (500 + i), name: 'P' + i, sent: i, spent: 0, last_ms: Date.now() - 1000, hashing: false }));
  w = await open('#cluster/cluster', { crew_links: odd });
  {
    const box = [...ws(w).querySelectorAll('.sx-sec')].find(s => s.firstChild.textContent === 'THIS SESSION'), rows = [...box.lastChild.children].slice(1).map(r => r.textContent);
    check('a sentence the room does not know is shown as it came, without its hash', /POSTED ?EVENT 44$/i.test(rows[0]), rows[0]);
    check('a proof from nobody named has a dash for who', /RECEIVED ?5-9 ?FROM ?—$/.test(rows[1]) && !/pheral/i.test(rows[1]), rows[1]);
    check('a player without a known name is shown by id, whole', /RECEIVED ?5-1950 ?FROM ?1-195$/.test(rows[2]), rows[2]);
    const crew = [...ws(w).querySelectorAll('.sx-sec')].find(s => /^WORK SHARED · /.test(s.firstChild.textContent));
    check('a long Cluster list shows five and offers the rest', crew.querySelectorAll('tbody tr').length === 5 && !!byText(crew, 'ALL ' + crew.firstChild.textContent.split('· ')[1]), crew.firstChild.textContent);
  }

  const hostile = JSON.parse(JSON.stringify(links)); hostile.cluster.pherals_for_you[0].name = '<img src=x onerror=1>'; hostile.cluster.proofs[0].for.name = '<img src=x onerror=1>';
  w = await open('#cluster/cluster', { crew_links: hostile });
  check('a name written by a stranger never becomes markup', !ws(w).querySelector('img') && /<IMG SRC=X/.test(text(w)));

  w = await open('#cluster/cluster', { crew_links: refuse('game state unavailable') });
  check('a failed Cluster read shows the backend words and a retry', /GAME STATE UNAVAILABLE/.test(text(w)) && !!byText(ws(w), 'TRY AGAIN'));
  w = await open('#cluster/cluster', { crew_work_config: refuse('config locked'), crew_ledger: refuse('ledger unavailable') });
  check('the Cluster still draws when its settings cannot be read', /CONFIG LOCKED/.test(text(w)) && /TERN/.test(text(w)) && /OWED\s*—/.test(text(w)) && !byText(ws(w), 'WORK ALONE'), text(w).slice(0, 200));
}
{
  const w = await open('#cluster/cluster/share');
  check('the full share shows every limit', /SHARE OF SLOTS · %/.test(text(w)) && /HARDEST · ZEROS/.test(text(w)) && /SIGNS · HOUR/.test(text(w)) && /YOUR OWN FROM\s*9 ZEROS/.test(text(w)));
  const boxes = ws(w).querySelectorAll('input[type="checkbox"]');
  boxes[1].click(); await settle(w);
  await press(w, 'SAVE');
  const s = calls(w, 'crew_submit_set');
  check('signing for the Cluster is saved on its own', s.length === 1 && s[0].args.config.enabled === false && s[0].args.config.max_per_hour === 120 && calls(w, 'crew_work_set').length === 0, JSON.stringify(s));
}

/* ── Who sends for whom ─────────────────────────────────────────────────── */
{
  const w = await open('#cluster/cluster/grants'); await settle(w, 120);
  const t = text(w);
  /* #59: each right is a checkbox (the grant ticket's own control), never an ON/OFF badge. */
  const rights = who => [...ws(w).querySelectorAll('.sx-tick input')].filter(i => i.getAttribute('aria-label').includes(' · ' + who)).map(i => (i.checked ? 'Y' : 'N') + (i.disabled ? '-' : '')).join('');
  check('#59 grants: the four rights are checkboxes read from the chain; by rank they are read only', rights('TERN') === 'YYYY' && rights('ILEX') === 'NYYN' && rights('GUILD 0-1') === 'Y-Y-Y-Y-' && !ws(w).querySelector('table .sui-badge'), rights('TERN') + ' ' + rights('ILEX') + ' ' + rights('GUILD 0-1'));
  check('D grants: each helper by name with the four hash rights read from the chain, by NAME or by RANK, and the guild rule; GUILDS by name', /TERN\s*NAME\s*CAN HASH\s*80\/88\s*REVOKE/.test(t) && /ILEX\s*NAME\s*CAN'T HASH\s*190\/212\s*REVOKE/.test(t) && /ORBITAL HYDRO\s*RANK 3 AND UP.*CLOSE/.test(t) && /BY RANK ORBITAL HYDRO/.test(t) && [...w.document.querySelectorAll('#workspace [data-guild-said="0-1"]')].every(n => n.title === 'Orbital Hydro · 0-1') && w.document.querySelectorAll('#workspace [data-guild-said="0-1"]').length >= 2, t);
  check('D grants: the rights are read through the rights preview (nothing signed) and their devices', calls(w, 'mcp_chain_act_preview').some(c => c.args.act === 'object_set_rights' && c.args.args.object === '1-194' && c.args.args.player === '1-322' && c.args.args.permissions === '0') && calls(w, 'mcp_devices').some(c => c.args.player === '1-322') && calls(w, 'mcp_chain_act_sign').length === 0);
  check('who you may send for is read from the chain answer, with whether this device can hash', /YOU MAY SEND FOR.*TERN\s*GRANTED/.test(t) && /THIS HOUR 12 OF 120 SIGNED/.test(t) && /THIS DEVICE\s*CAN HASH/.test(t));
  /* One right on or off: its own ticket, the exact set of rights on your player with that one changed. */
  const box = ws(w).querySelector('.sx-tick input[aria-label^="RAID · ILEX"]'); box.checked = true; box.dispatchEvent(new w.Event('change')); await settle(w, 80);
  check('#59 …the box keeps the chain state while its ticket is open', box.checked === false);
  check('D grants: an OFF right pressed grants that one kind of work, keeping the rest', /GRANT/.test(float(w).textContent) && /GIVES\s*RAID/.test(float(w).textContent) && /KEEPS\s*MINE · REFINE/.test(float(w).textContent) && JSON.stringify(calls(w, 'mcp_chain_act_preview').at(-1).args) === JSON.stringify({ act: 'object_set_rights', args: { object: '1-194', player: '1-322', permissions: String(2097152 + 4194304 + 8388608) } }), float(w) && float(w).textContent);
  await sign(w, 'GRANT');
  check('…signed as reviewed', calls(w, 'mcp_chain_act_sign').at(-1).args.act === 'object_set_rights' && calls(w, 'mcp_chain_act_sign').at(-1).args.reviewed === 'f'.repeat(64));
  await press(w, 'DONE', float(w)); await settle(w, 120);
  { const b = ws(w).querySelector('.sx-tick input[aria-label^="BUILD · TERN"]'); b.checked = false; b.dispatchEvent(new w.Event('change')); await settle(w, 80); }
  check('D grants: an ON right pressed takes that one kind back', /TAKE A GRANT/.test(float(w).textContent) && /TAKES\s*BUILD/.test(float(w).textContent) && calls(w, 'mcp_chain_act_preview').at(-1).args.args.permissions === String(2097152 + 4194304 + 8388608));
  await press(w, 'CANCEL', float(w));
  await press(w, 'REVOKE');
  check('revoke asks first, naming all four', /REVOKE/.test(float(w).textContent) && /BUILD · MINE · REFINE · RAID/.test(float(w).textContent) && calls(w, 'crew_revoke').length === 0);
  await sign(w, 'REVOKE');
  check('revoke names the player', calls(w, 'crew_revoke').length === 1 && calls(w, 'crew_revoke')[0].args.helperPlayerId === '1-61');
  await press(w, 'DONE', float(w)); await settle(w, 80);

  const find = v => { const f = ws(w).querySelector('input[aria-label="Find a player"]'); f.value = v; f.dispatchEvent(new w.Event('input')); };
  find('1-194'); await settle(w, 30); await press(w, 'GRANT');
  check('granting to yourself is stopped before a ticket', !float(w) && /ENTER ANOTHER PLAYER/.test(text(w)));
  find('tern'); await settle(w, 60); await press(w, 'GRANT');
  check('a name found but not picked grants nothing', !float(w) && calls(w, 'crew_grant').length === 0 && /PICK A PLAYER FROM THE LIST/.test(text(w)));
  find(' 1-907 '); await settle(w, 30); await press(w, 'GRANT'); 
  check('D grants: all four chosen is the Cluster grant, by name', /LET\s*MARROW 1-907 SEND YOUR PROOFS/.test(float(w).textContent) && /GIVES\s*BUILD · MINE · REFINE · RAID/.test(float(w).textContent), float(w) && float(w).textContent);
  await sign(w, 'GRANT');
  check('grant names the player', calls(w, 'crew_grant').length === 1 && calls(w, 'crew_grant')[0].args.helperPlayerId === '1-907');
  await press(w, 'DONE', float(w)); await settle(w, 80);
  find('1-907'); await settle(w, 30);
  const boxFor = l => { const lab = [...ws(w).querySelectorAll('label')].find(n => n.textContent === l); return ws(w).querySelector('#' + lab.htmlFor); };
  boxFor('BUILD').click(); boxFor('RAID').click(); await press(w, 'GRANT'); await settle(w, 60);
  check('D grants: fewer kinds are that set of hash rights on your player, the rest kept', JSON.stringify(calls(w, 'mcp_chain_act_preview').at(-1).args) === JSON.stringify({ act: 'object_set_rights', args: { object: '1-194', player: '1-907', permissions: String(2097152 + 4194304) } }) && /GIVES\s*MINE · REFINE/.test(float(w).textContent), float(w) && float(w).textContent);
  await press(w, 'CANCEL', float(w));

  await press(w, 'CLOSE'); await sign(w, 'CLOSE');
  const c = calls(w, 'crew_close_guild');
  check('closing guild access names the guild and its contribution', c.length === 1 && c[0].args.guildId === '0-1' && c[0].args.roomId === ROOM, JSON.stringify(c));
  await press(w, 'DONE', float(w));
  byText(ws(w), 'OPEN', 'a.sui-screen-btn').click(); await settle(w); await sign(w, 'OPEN');
  const o = calls(w, 'crew_open_guild');
  check('opening to the guild sends every rank unless one is chosen', o.length === 1 && o[0].args.guildId === '0-1' && o[0].args.rank === null, JSON.stringify(o));
}
{
  const w = await open('#cluster/cluster/grants', { crew_revoke: refuse('insufficient charge to sign') });
  await press(w, 'REVOKE'); await sign(w, 'REVOKE');
  check('a refused revoke stays on the ticket', /INSUFFICIENT CHARGE TO SIGN/.test(float(w).textContent));
  const e = await open('#cluster/cluster/grants', { crew_list: { crews: [], player_id: '1-194', guild_id: '', perm_hash_all: 240 }, crew_links: { player_id: '1-194', guild_id: '', links: [], bus: {} } });
  check('no grants is an empty state, and no guild means no guild control', (text(e).match(/NOBODY YET/g) || []).length === 2 && !/BY RANK/.test(text(e)));
}

/* ── Contributions ──────────────────────────────────────────────────────── */
{
  const w = await open('#cluster/cluster/links');
  check('contributions are listed with their bounty', /ORBITAL HYDRO\s*ORBITAL HYDRO\s*ON\s*250\u00b5g/.test(text(w)) && /TERN\s*TERN\s*ON\s*—/.test(text(w)), text(w));
  {
    /* T1 (round 3): "1-271 TO 1-271". A contribution stored under a replicant's id is named for the replicant; the id is on the title. */
    const row = [...ws(w).querySelectorAll('tbody tr')].find(r => /BEVERLY/.test(r.textContent)), who = row && row.querySelector('td a.el');
    check('a contribution to a player is to them by name, never id to id (T1)', !!row && /^PLAYERBEVERLY-MWANGION/.test(row.textContent) && !/1-271/.test(row.textContent) && who.title === '1-271', row && row.textContent);
    check('the columns are named, the last one too (§6)', [...ws(w).querySelectorAll('thead th')].map(h => h.textContent).slice(0, 5).join('|') === 'CONTRIBUTION|TO|WORK|BOUNTY|DO');
  }
  await press(w, 'STOP');
  check('stopping says what it closes', /STOP CONTRIBUTING/.test(float(w).textContent) && /CLOSES\s*ORBITAL HYDRO · 0-1/.test(float(w).textContent) && calls(w, 'crew_stop').length === 0, float(w).textContent);
  await sign(w, 'STOP');
  check('stop names the contribution', calls(w, 'crew_stop').length === 1 && calls(w, 'crew_stop')[0].args.crewId === ROOM);
  await press(w, 'DONE', float(w));
  const buttons = [...ws(w).querySelectorAll('a.sui-screen-btn')].filter(a => a.textContent === 'CONTRIBUTE');
  buttons[1].click(); await settle(w);
  check('the ticket names the guild it contributes to', /TO\s*ORBITAL HYDRO · 0-1/.test(float(w).textContent), float(w).textContent);
  await sign(w, 'CONTRIBUTE');
  const g = calls(w, 'crew_help_guild');
  check('contributing to the guild opens none of your own work', g.length === 1 && g[0].args.guildId === '0-1' && g[0].args.openMyWork === false, JSON.stringify(g));
  await press(w, 'DONE', float(w));
  ws(w).querySelector('input[aria-label="Player id"]').value = '1-907'; [...ws(w).querySelectorAll('a.sui-screen-btn')].filter(a => a.textContent === 'CONTRIBUTE')[0].click(); await settle(w); await sign(w, 'CONTRIBUTE');
  check('contributing to a player names them', calls(w, 'crew_help_player').length === 1 && calls(w, 'crew_help_player')[0].args.playerId === '1-907');

  await go(w, '#cluster/cluster/links/' + encodeURIComponent(ROOM));
  const t = text(w);
  check('a contribution shows what this machine would take now', /READY\s*6\s*PROOFS/.test(t) && /YOURS\s*2/.test(t) && /TERN\s*5-51\s*MINE\s*—\s*ILEX\s*5-52\s*BUILD\s*2,610,000/.test(t) && /1-194\s*YOU/.test(t), t);
  check('the look asks for that contribution', calls(w, 'crew_work_preview').length === 1 && calls(w, 'crew_work_preview')[0].args.roomId === ROOM);
  await go(w, '#cluster/cluster/links/' + encodeURIComponent('!gone:structs.test'));
  check('a contribution that is gone says so', /NO LONGER EXISTS/.test(text(w)));
}
{
  const w = await open('#cluster/cluster/links', { crew_links: { player_id: '1-194', guild_id: '', links: [] } });
  check('no contributions is an empty state', /NO CONTRIBUTIONS YET/.test(text(w)) && !/TO YOUR GUILD/.test(text(w)));
}

/* ── Bounty ─────────────────────────────────────────────────────────────── */
{
  const w = await open('#cluster/cluster/bounty');
  const t = text(w);
  check('bounty shows what is owed and to whom', /OWED · 2/.test(t) && /TERN\s*MINE\s*OYMOP MAJOR\s*1\.75g\s*1\.75g/.test(t) && /ILEX\s*MINE\s*OYMOP MAJOR\s*500mg\s*250mg/.test(t), t);
  /* W2: the Cluster tab's count and this list say the same thing in the same words; an empty list is "from others", not "none offered". */
  check('the bounty list is others\' offers, counted', /OTHERS OFFER · 1/.test(t) && !/BOUNTIES IN THE CLUSTER/.test(t));
  const none = await open('#cluster/cluster/bounty', { crew_links: Object.assign(await fixture(w, 'crew_links'), { rates: [] }) });
  check('with none from others it says so, without denying your own', /OTHERS OFFER · 0\s*NO BOUNTY FROM OTHERS/.test(text(none)) && !/NO BOUNTIES OFFERED/.test(text(none)));
  check('a settled credit is not owed', !/5-12/.test(t));
  check('bounties offered in the Cluster are listed', /MARROW\s*400\u00b5g\s*2g/.test(t));
  /* #60: Alpha terms are typed in grams, the unit OTHERS OFFER is in (250 µg = 0.00025 g); ROUND · SECONDS stays a number. */
  check('#60 the terms are the contribution\'s own, in grams', ws(w).querySelector('input[aria-label="PER DIFFICULTY"]').value === '0.00025' && ws(w).querySelector('input[aria-label="LIMIT EACH"]').value === '5' && ws(w).querySelector('input[aria-label="ROUND · SECONDS"]').value === '3600' && /TERMS/.test(t) && !/MICRO ALPHA/.test(t), t);
  await press(w, 'SETTLE 2');
  check('settling shows who is sent what before anything moves', /1-61\s*1\.75g/.test(float(w).textContent) && /1-322\s*250mg/.test(float(w).textContent) && calls(w, 'crew_settle').length === 0, float(w).textContent);
  await sign(w, 'SEND');
  check('settle names the contribution', calls(w, 'crew_settle').length === 1 && calls(w, 'crew_settle')[0].args.roomId === ROOM && /2 SENT/.test(float(w).textContent));
  await press(w, 'DONE', float(w));

  await press(w, 'SAVE TERMS');
  check('unchanged terms open no ticket', !float(w) && /NOTHING CHANGED/.test(text(w)));
  ws(w).querySelector('input[aria-label="PER DIFFICULTY"]').value = 'lots';
  await press(w, 'SAVE TERMS');
  check('a term that is not a number is stopped', !float(w) && /PER DIFFICULTY · ENTER A NUMBER/.test(text(w)));
  ws(w).querySelector('input[aria-label="PER DIFFICULTY"]').value = '0.0003';
  await press(w, 'SAVE TERMS');
  check('changed terms are shown before saving, in grams', /PER DIFFICULTY\s*250\u00b5g\s*→\s*300\u00b5g/.test(float(w).textContent) && calls(w, 'crew_reward_edit').length === 0, float(w).textContent);
  await sign(w, 'SAVE TERMS');
  const e = calls(w, 'crew_reward_edit');
  check('terms are saved with what they were and what they become', e.length === 1 && e[0].args.edit.operator === '1-194' && e[0].args.edit.room === ROOM && e[0].args.edit.before.rate_per_difficulty === 250 && e[0].args.edit.after.rate_per_difficulty === 300 && e[0].args.edit.after.enabled === true, JSON.stringify(e));

  await go(w, '#cluster/cluster/bounty/' + encodeURIComponent(ROOM2));
  check('another contribution has its own terms and nothing to settle', /NOTHING OWED/.test(text(w)) && byText(ws(w), 'SETTLE 0').hasAttribute('aria-disabled'), text(w));
}
{
  const w = await open('#cluster/cluster/bounty', { crew_settle: refuse('Payment plan changed. Reopen the review.') });
  await press(w, 'SETTLE 2'); await sign(w, 'SEND');
  check('a refused settle stays on the ticket', /PAYMENT PLAN CHANGED/.test(float(w).textContent));
  const f = await open('#cluster/cluster/bounty', { crew_ledger: refuse('ledger unavailable') });
  check('a failed bounty read shows the backend words', /LEDGER UNAVAILABLE/.test(text(f)));
}

/* ── Round 3 (2026-12-14) ───────────────────────────────────────────────── */
{
  const q = await open('#cluster/cluster');
  /* T1: Work ▸ grants, "1-271" in both columns. */
  const g = await open('#cluster/cluster/grants', { crew_list: Object.assign(await fixture(q, 'crew_list'), {}) });
  const crews = await fixture(q, 'crew_list'); crews.crews[0].granted = (crews.crews[0].granted || []).concat('1-271');
  const g2 = await open('#cluster/cluster/grants', { crew_list: crews });
  const row = [...g2.document.querySelectorAll('#workspace tbody tr')].find(r => /BEVERLY/.test(r.textContent));
  await settle(g2, 120);
  check('T1: a grant to a replicant is to them by name; the act says whom', !!row && /^BEVERLY-MWANGI/.test(row.textContent) && !/1-271/.test(row.textContent) && [...row.querySelectorAll('a[aria-label]')].some(a => a.getAttribute('aria-label') === 'Revoke BEVERLY-MWANGI 1-271'), row && row.textContent);
  check('§6 + D: the grants table names its columns: the four kinds of work apart', [...g.document.querySelectorAll('#workspace thead th')].map(h => h.textContent).slice(0, 8).join('|') === 'WHO|BUILD|MINE|REFINE|RAID|BY|THEIR DEVICE|USED');
}

/* ── D2: the Cluster's record names a struct by its planet ── */
{
  const c = await open('#cluster/cluster'); await settle(c, 80);
  const rec = [...ws(c).querySelectorAll('[data-struct]')].find(a => a.dataset.struct === '5-914580');
  check('D2 cluster: the record says a struct by its planet, the struct on the title, and opens the struct', !!rec && rec.textContent === 'NEW CALDER' && /5-914580/.test(rec.title), rec && rec.title);
}

done();
