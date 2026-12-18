/* Structs Desktop — the Guild room.
 *
 *   #guild/command[/0-N]                     rally, members under attack, war plan, priority
 *   #guild/command/rally[/for/1-N]           post a rally
 *   #guild/command/rally/<event>             one rally: answers, claim, outcome
 *   #guild/command/plan[/<event>[/reader/1-N]]   the war plan, opened
 *   #guild/command/plan/publish              publish a plan from your own settings
 *   #guild/command/priority                  what the Cluster works on first
 *   #guild/command/found                     found a guild
 *   #guild/command/settings[/0-N][/<panel>]  the owner's levers: identity, joining, money, grants, owner
 *   #guild/command/founders[/1-N]            your guilds side by side, and the founder account that owns each
 *   #guild/members[/0-N][/station/4-N|/raid-unread]
 *   #guild/members[/0-N]/admit[/1-N] · /invite[/1-N] · /ranks · /rank
 *   #guild/members[/0-N]/player/1-N, #guild/access[/0-N]/player/1-N   old: the player's page, GUILD tab, over the list
 *   #guild/token[/0-N][/send|/bank|/buy]
 *   #guild/diplomacy[/0-N[/targets]]
 *   #guild/inbox[/0-N]
 *   #guild/inbox/code                        join a guild with a new account, without Messages: the code for its side
 *
 * The guild on show is the head of Command, Members, Token and Settings: the switcher (guildSwitch), for a player
 * whose founder accounts own guilds. The tabs and the rail keep the guild on show until another is picked.
 *
 * The routes the rest of the app already opens (#guild/0-N, #guild/0-N/defence/…,
 * #guild/0-N/members/…, #guild/0-N/treasury, #guild/administrators, …) land on
 * the nearest of these; see resolve(). Shapes follow src-tauri: guild_admin.rs,
 * guild_membership.rs, guild_command.rs, guild_founding.rs, ticket_acts.rs,
 * diplomacy.rs, war.rs.
 */
(function () {
  'use strict';
  const K = window.Kit, Shell = window.Shell, S = window.ConsoleServices, I = window.GuildInvites;
  const GID = /^0-\d{1,9}$/, PID = /^1-\d{1,9}$/, PLN = /^2-\d{1,9}$/, STN = /^4-\d{1,9}$/, FLT = /^9-\d{1,9}$/, EV = /^\$[!-~]{1,254}$/;
  /* Something typed that names one thing: an id, not a name that may match several. */
  const GIDLIKE = /^1-\d{1,9}$/;
  const SUBS = ['command', 'members', 'access', 'token', 'diplomacy', 'inbox'];
  /* Words the old routes used after the guild id, and where each lands now. */
  const OLD = { defence: ['command'], services: ['command', []], settings: ['command', ['settings']], founders: ['command', ['founders']], members: ['members'], administrators: ['access', ['names']],
    permissions: ['access', []], treasury: ['token'], diplomacy: ['diplomacy'], targets: ['diplomacy', ['targets']], inbox: ['inbox'] };

  function hashParts() {
    return location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(p => { try { return decodeURIComponent(p); } catch (e) { return p; } }).slice(1);
  }
  function resolve(parts) {
    let p = parts.slice(), sub = null, gid = null;
    if (SUBS.includes(p[0])) sub = p.shift();
    if (GID.test(p[0] || '')) gid = p.shift();
    /* #guild/command/settings/0-N names the guild after the screen. */
    else if (sub === 'command' && p[0] === 'settings' && GID.test(p[1] || '')) gid = p.splice(1, 1)[0];
    if (!sub) {
      if (p[0] === 'conversations') return { sub: 'command', gid, rest: [], comms: true };
      const old = OLD[p[0]];
      if (old) { sub = old[0]; p = old[1] ? old[1].slice() : p.slice(1); } else { sub = 'command'; if (p.length) p = ['unknown']; }
    }
    return { sub, gid, rest: p };
  }

  /* ── Small pieces ────────────────────────────────────────────────────── */
  /* Redraw a container. Unlike replaceChildren, an absent piece is skipped, not printed. */
  const put = K.put;
  const settle = p => Promise.resolve(p).then(v => ({ v }), e => ({ e }));
  const words = e => String((e && e.message) || e || 'Unavailable');
  const enc = encodeURIComponent;
  const caps = K.up;
  const raw = (text, tone) => K.L(text == null ? '—' : String(text), tone);
  /* An Alpha amount, given in μAlpha: the figure and the mark, written one way (K.alpha). */
  function alpha(u, tone, opts) {
    const ok = u != null && u !== '' && Number.isFinite(Number(u));
    return K.alpha(ok ? Number(u) / 1e6 : null, tone, opts);
  }
  /* A tile whose figure is Alpha: the mark sits on the figure, not as a second word under it. */
  function alphaStat(title, u, tone) {
    const ok = u != null && u !== '' && Number.isFinite(Number(u)), n = Number(u) / 1e6;
    const words = !ok ? '—' : Math.abs(n) < 1000 && n % 1 ? n.toLocaleString('en-US', { maximumFractionDigits: 3 }) : K.num(n);
    const b = K.stat(title, words, null, tone), d = b.querySelector('.sui-text-display');
    if (ok && d) { const m = K.el('span', 'sx-a', '\u03b1'); m.setAttribute('aria-hidden', 'true'); d.append(m); d.setAttribute('role', 'text'); d.setAttribute('aria-label', words + ' Alpha'); }
    return b;
  }
  /* Base units (six places) to a reading. Exact for strings. */
  function units(v) {
    if (!(typeof v === 'string' ? /^-?\d+$/.test(v) : Number.isFinite(v))) return '—';
    let n; try { n = BigInt(typeof v === 'string' ? v : Math.trunc(v)); } catch (e) { return '—'; }
    const neg = n < 0n, a = neg ? -n : n, whole = a / 1000000n, frac = (a % 1000000n).toString().padStart(6, '0').slice(0, 3).replace(/0+$/, '');
    return (neg ? '−' : '') + (whole >= 10000000n ? K.num(Number(whole)) : whole.toLocaleString('en-US') + (frac ? '.' + frac : ''));
  }
  /* A typed amount to base units; refuses anything it cannot hold exactly. */
  function toBase(text) {
    const m = /^(\d+)(?:\.(\d{1,6}))?$/.exec(String(text || '').trim());
    if (!m) throw Error('Enter an amount with at most 6 decimal places.');
    const n = BigInt(m[1]) * 1000000n + BigInt((m[2] || '').padEnd(6, '0') || '0');
    if (n <= 0n || n > BigInt(Number.MAX_SAFE_INTEGER)) throw Error('Amount is outside the supported range.');
    return Number(n);
  }
  /* A form field to base units; a bad or empty entry is refused by the field's own name, so the player knows which one. */
  function asked(text, field) {
    const t = String(text || '').trim();
    if (!t) throw Error('Enter ' + field + '.');
    if (/^0*(\.0*)?$/.test(t)) throw Error(field + ' must be above 0.');
    try { return toBase(t); } catch (e) { throw Error(field + ': ' + words(e).replace(/^Enter an amount/, 'an amount')); }
  }
  const exact = (row, key) => (row && Object.prototype.hasOwnProperty.call(row, key + '_exact') && row[key + '_exact'] != null ? row[key + '_exact'] : row ? row[key] : null);
  /* A player's name and id; while names are hidden (M-22) another player is their id alone. */
  const label = (id, name) => { const n = /^1-\d{1,9}$/.test(String(id || '')) ? Shell.named(name, id) : name; return K.up(n && n !== id ? n + ' ' + id : id || '—'); };
  function who(id, name, tone) {
    if (!id) return K.L('—');
    const a = K.link(label(id, name), () => Shell.dossier(id), tone);
    if (!name && PID.test(id)) nameIn(a.firstChild || a, id, n => label(id, n || null));
    return a;
  }
  /* C3: a player the read names by id alone is named once their card is read (ConsoleGrid, energy-grid.js: the same
     resolver Energy uses), renamed in place; nobody named stays the id. */
  const nameIn = (node, id, fmt) => (window.ConsoleGrid && window.ConsoleGrid.named ? window.ConsoleGrid.named(node, id, fmt) : node);
  const nameNow = id => (window.ConsoleGrid && window.ConsoleGrid.nameWords ? window.ConsoleGrid.nameWords(id) : id);
  const personCell = id => nameIn(K.L(id), id, n => K.up(n || id));
  /* ── Guild names ─────────────────────────────────────────────────────────
     The chain stores no name for most guilds; the directory does. Every read that carries one teaches this map,
     and a guild is always written name first, id second, the id once. */
  const NAMES = new Map(), LISTED = new Set();
  /* One name per guild everywhere (D12): the directory's (the guild's own published record, what Assets and every
     card show) once it has been read; a name any other read carries stands in only until then. */
  const learn = (id, name, listed) => {
    if (!GID.test(id || '') || typeof name !== 'string' || !name.trim() || name.trim() === id) return;
    if (listed) LISTED.add(id); else if (LISTED.has(id)) return;
    NAMES.set(id, name.trim());
  };
  const gname = id => NAMES.get(id) || null;
  /* The label face is a pixel font with Latin letters only: any other script is set in the reading face, in its own case. */
  const PIXEL = /^[\u0020-\u024F\u2010-\u2027]*$/;
  function nameNode(name, tone) {
    if (PIXEL.test(name)) return K.L(K.up(name), tone);
    const n = K.T(name, tone); n.classList.add('gd-name'); n.title = name;
    return n;
  }
  /* A guild in a line: its name, then its id in the quiet tone. */
  function guildLine(id, tone) {
    const name = gname(id), s = K.el('span', 'ln sx-tight');
    s.style.display = 'inline-flex'; s.style.gap = 'var(--spacing-xs)'; s.style.minWidth = '0';
    if (name) { const n = nameNode(name, tone); n.classList.add('el'); n.title = name + ' ' + id; s.append(n, K.L(id, 'hint')); } else s.append(K.L(id || '—', tone));
    return s;
  }
  /* A link whose words are a guild's name. */
  function guildLink(id, act, tone) {
    const name = gname(id), a = K.link(K.up(name || id), act, tone);
    if (name && !PIXEL.test(name)) { const n = K.T(name, tone || 'accent'); n.classList.add('gd-name'); a.replaceChildren(n); }
    a.title = name ? name + ' ' + id : id;
    return a;
  }
  /* A card titled with a guild: plain caps when the pixel face can draw the name, the reading face when not. */
  function guildSec(id, ...kids) {
    const name = gname(id), s = K.sec(name && PIXEL.test(name) ? K.up(name) + ' ' + id : name ? '' : id, ...kids);
    if (name && !PIXEL.test(name)) put(s.firstChild, nameNode(name), ' ' + id);
    /* The longest guild name is read whole in a side column: the tag wraps inside the box (it ran past the room's edge). */
    s.firstChild.classList.add('gd-tag');
    return s;
  }
  const guildWords = id => { const n = gname(id); return n ? n + ' ' + id : id; };
  function icon(name, aria, act) {
    const a = K.el('a'); a.href = '#'; a.setAttribute('aria-label', aria); a.setAttribute('role', 'button');
    a.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); if (!a.hasAttribute('aria-disabled')) act(); });
    a.append(K.ic(name, 'sm', 'accent-secondary'));
    return a;
  }
  function place(id, tone, brief) {
    if (!PLN.test(id || '') && !FLT.test(id || '')) return K.L(id || '—');
    /* The name is read whole: "LORRAINE-HAMILTON'S PLANET" wraps inside its box (kit.css .gd-place), it is never cut and never runs past the edge. */
    const s = K.el('span', 'ln sx-tight gd-place'); s.style.display = 'inline-flex'; s.style.gap = 'var(--spacing-xs)';
    /* A planet by its name (K.place: the id beside it in the hint tone, and on its title); a fleet by its id. The words open its page, the icon the map. */
    s.append(PLN.test(id) ? K.place(id, null, { link: () => Shell.dossier(id), says: 'Open ', room: !brief, tone }) : who(id, null, tone), icon('planet', 'Open ' + K.placeText(id, null, true) + ' on the map', () => Shell.map(id)));
    return s;
  }
  const door = (what, count, target, owner) => K.door(count || '', null, () => Shell.talk(target, owner), what);
  /* The guild's own room, when Command has read it. */
  const guildRoom = d => (d && d.cmd && d.cmd.rally_room_id && !d.cmd.signs_as ? { roomId: d.cmd.rally_room_id, guildId: d.g.guild_id } : undefined);
  /* C3: a station opens its ONE page here, in place (Energy registers the page); the room stays lit. */
  const stationLink = (id, words) => { const a = K.link(words || id, () => Shell.open(id)); a.title = 'Open station ' + id; return a; };
  const head = (backLabel, backHash, title, ...extra) => K.row(K.back(backLabel, backHash), K.L(title), ...extra);
  const chip = K.chip, input = K.entry;
  /* A box whose tag carries a name: the tag wraps inside the box (kit.css .gd-tag). */
  const tagged = s => { s.firstChild.classList.add('gd-tag'); return s; };
  /* A column of readings filled in later: it takes its box's width (a SUI card body starts its children at the left,
     where a row of label and value would size the column and run past the box). */
  const fill = (...kids) => { const c = K.col(...kids); c.style.alignSelf = 'stretch'; return c; };
  const stretch = b => { b.style.alignSelf = 'stretch'; b.style.textAlign = 'center'; return b; };
  const since = text => { const t = typeof text === 'string' ? Date.parse(text) : NaN; return Number.isFinite(t) ? K.ago(t) + ' AGO' : '—'; };
  /* How long since a member acted. The roster answers it in blocks and carries no block time, so it is written
     as a span of blocks ("63,457 BLOCKS" under QUIET FOR), the count in full: never a bare figure under a
     heading that reads as a count of something (T-09). */
  /* Where the roster says how long a block is (`block_secs`), the same age is written the one way time is (K.span). */
  const quiet = (n, secs) => (n == null ? '—' : n <= 10 ? 'NOW' : Number(secs) > 0 ? K.span(n * Number(secs)) : Number(n).toLocaleString('en-US') + (n === 1 ? ' BLOCK' : ' BLOCKS'));
  /* A reading in a narrow box: its label on a line of its own, never cut, and the value whole under it. */
  function over(k, v, t) {
    const val = v && v.nodeType ? v : K.whole(v == null ? '—' : v, t), c = K.col(K.L(k, 'hint'), val);
    val.classList.remove('el'); val.classList.add('sx-whole'); c.classList.add('gd-over');
    return c;
  }
  /* A label and its value in a box that may be narrow: the label is never cut, and a value that does not fit beside it goes under it, whole. */
  function kvw(k, v, t) { const r = K.kv(k, v, t); r.classList.add('gd-kvw'); return r; }
  /* Whose each member's planet is: said to the kit once the roster is read, so "<OWNER>'S PLANET" is drawn the first time. */
  function owners(roster) { for (const m of (roster && roster.members) || []) if (m && m.name && PLN.test(m.planet_id || '')) K.places.setOwner(m.planet_id, m.player_id, m.name); }
  /* A list longer than its box scrolls inside it, every row there (D15). */
  function scrollBox(node, rows) { const b = K.col(node); b.classList.add('gd-scroll', 'sx-scroll-y'); b.dataset.rows = String(rows); b.tabIndex = 0; b.setAttribute('role', 'group'); return b; }
  const byId = (a, b) => Number(String(a).split('-')[1]) - Number(String(b).split('-')[1]);
  const day = ms => new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }).toUpperCase();
  /* Spare power; a member drawing more than they have is SHORT by the difference, never a negative spare. */
  const spare = mw => (mw == null ? null : mw < 0 ? K.add(K.L('SHORT ', 'destructive'), [K.watts(-mw)]) : K.add(K.L(''), [K.watts(mw)]));
  const span = n => (n === 1 ? 'RANK 1' : 'RANK 1–' + n);
  function powerShift(a, b) {
    const s = K.el('span', 'sui-text-label');
    K.add(s, [K.watts(a), ' → ', K.watts(b)]);
    return s;
  }
  const ANSWERS = { ':contributing:': 'CONTRIBUTING', ':cant:': 'CAN\'T', ':defending:': 'DEFENDING', ':raiding:': 'RAIDING' };
  const ASKS = { raid: 'RAID HOME', contribute: 'CONTRIBUTE', watch: 'WATCH' };
  const TASK = { mine: 'MINE', refine: 'REFINE' };
  const STANCE = { none: 'NEUTRAL', rival: 'RIVAL', ally: 'ALLY', partner: 'PARTNER', yours: 'YOURS' };
  /* NEUTRAL is the resting state: drawn plain, so only a rival reads as an alarm (L10). */
  const STANCE_MOD = { none: 'default', rival: 'destructive', ally: 'solid', partner: 'default', yours: 'solid' };

  /* The guilds a founder account of yours owns, or (`serves`) came into by an invitation: guild id → that account (its
     player id signs). Read once a minute. */
  let heldAt = 0, heldRead = null;
  function heldFounders() {
    if (!heldRead || Date.now() - heldAt > 60000) {
      heldAt = Date.now();
      heldRead = settle(S.heldGuilds()).then(r => {
        const m = new Map();
        for (const h of (r.v && r.v.guilds) || []) {
          learn(h.guild_id, h.name);
          if (GID.test(h.guild_id || '') && h.signs_as && h.signs_as.kind === 'founder' && PID.test(h.signs_as.id || '')) m.set(h.guild_id, Object.assign({ members: h.members }, h.signs_as));
        }
        for (const h of (r.v && r.v.serves) || []) if (GID.test(h.guild_id || '') && !m.has(h.guild_id) && h.signs_as && PID.test(h.signs_as.id || '')) { learn(h.guild_id, h.name); m.set(h.guild_id, Object.assign({ members: h.members, serves: true }, h.signs_as)); }
        if (r.e) heldRead = null;
        return m;
      });
    }
    return heldRead;
  }
  /* A guild changed hands: what you own is read again, now. */
  window.addEventListener('sx-guilds-changed', () => { heldRead = null; });
  /* Learn a guild's name from the directory when no read has carried it yet. */
  let dirAt = 0, dirRead = null;
  function directory() {
    if (!dirRead || Date.now() - dirAt > 60000) {
      dirAt = Date.now();
      dirRead = settle(S.guildBanks()).then(b => { for (const x of (b.v && b.v.banks) || []) learn(x.guild_id, x.name, true); for (const x of (b.v && b.v.directory) || []) learn(x.guild_id, x.name); if (b.e) dirRead = null; return b; });
    }
    return dirRead;
  }
  const nameFor = () => directory();
  /* ── The guild on show ───────────────────────────────────────────────────
     `picked` is the founder's guild you are working in, or null for the one you serve in. Every tab of one guild
     carries it in its address; Diplomacy and Inbox are about you, so their addresses never do. */
  let picked = null;
  const ONE = ['command', 'members', 'access', 'token'];
  const tabHash = (sub, gid) => '#guild/' + sub + (gid && ONE.includes(sub) ? '/' + gid : '');
  function keep(gid) { picked = gid; if (Shell.home) Shell.home('guild', gid ? tabHash('command', gid) : null); }
  function tabOf(sub) {
    const R = resolve(hashParts());
    return tabHash(sub, ONE.includes(R.sub) && !(R.sub === 'command' && ['founders', 'found'].includes(R.rest[0])) ? R.gid : picked);
  }
  /* The same page of another guild: the tab, and the screen under it where every guild has one. A rally, a plan, one
     member or one station belongs to the guild it was opened in. `own`: the guild you serve in, whose address is bare. */
  function samePage(R, gid, own) {
    const v = R.rest[0];
    if (R.sub === 'command' && v === 'settings') return '#guild/command/settings' + (own ? '' : '/' + gid) + (PANELS.some(p => p[0] === R.rest[1]) ? '/' + R.rest[1] : '');
    const under = R.sub === 'access' && v === 'right' && window.ConsoleAccess.KEYS.has(R.rest[1]) ? '/right/' + R.rest[1] : (R.sub === 'access' && ['stations', 'names'].includes(v)) || (R.sub === 'members' && ['admit', 'invite', 'ranks'].includes(v)) || (R.sub === 'token' && ['send', 'bank', 'buy'].includes(v)) ? '/' + v : '';
    return tabHash(ONE.includes(R.sub) ? R.sub : 'command', own ? null : gid) + under;
  }
  /* How many ask to join each guild: Needs you already reads it for every guild of yours, so nothing is read again. */
  function waiting() {
    const m = new Map(), n = Shell.state && Shell.state.needsData;
    for (const r of (Array.isArray(n) ? n : (n && (n.rows || n.items)) || [])) {
      const a = r && r.kind === 'join' && r.plan && r.plan.args;
      if (a && GID.test(a.guild_id || '') && Array.isArray(a.player_ids)) m.set(a.guild_id, a.player_ids.length);
    }
    return m;
  }
  /* The head of a page about one guild: SUI's select field with the guild's name, the standing you have there, and who
     signs. A player with no guild but the one they serve in has nothing to switch to: the name stands alone. */
  function guildSwitch(R, g, before, badge, ...after) {
    const tag = badge || (ownsIt(g) ? K.B('OWN', 'solid') : g.founder ? K.B(officer(g) ? 'OFFICER' : 'MEMBER', 'solid') : g.me && g.me.member ? null : K.B('VISITOR', 'warning'));
    const signs = g.founder ? [K.tight(K.L('SIGNS AS', 'hint'), (() => { const a = K.link(K.up(g.founder.label || g.founder.id), () => Shell.dossier(g.founder.id)); a.title = label(g.founder.id, g.founder.label); return a; })())] : [];
    /* "SIGNS AS" never parts from the name it is said of. */
    for (const n of signs) n.style.alignSelf = 'auto';
    let face;
    if (g.held && g.held.size) {
      const name = gname(g.guild_id), sel = K.el('select', 'gd-switch' + (!name || PIXEL.test(name) ? ' sui-text-label' : ' gd-name')), o = K.el('option', null, name && !PIXEL.test(name) ? guildWords(g.guild_id) : K.up(guildWords(g.guild_id)));
      sel.append(o); sel.setAttribute('aria-label', 'Guild: ' + guildWords(g.guild_id) + '. Switch guild'); sel.setAttribute('aria-haspopup', 'dialog'); sel.setAttribute('aria-expanded', 'false');
      sel.title = guildWords(g.guild_id); sel.dataset.guildName = g.guild_id;
      /* The field opens the list of your guilds, never the system's own menu. */
      const open = e => { e.preventDefault(); sel.focus(); guildPanel(R, g, sel); };
      sel.addEventListener('mousedown', open);
      sel.addEventListener('keydown', e => { if (['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(e.key)) open(e); });
      face = sel;
    } else if (badge) {
      const name = gname(g.guild_id); face = name ? nameNode(name, 'primary') : K.L(g.guild_id, 'primary');
      face.dataset.guildName = g.guild_id; face.title = guildWords(g.guild_id);
      if (name) face = [face, K.L(g.guild_id, 'hint')];
    } else face = guildLine(g.guild_id);
    const row = K.row(before, face, tag, ...signs, ...after);
    row.dataset.guildHead = g.guild_id; row.style.flexWrap = 'wrap'; row.style.rowGap = '0';
    return row;
  }
  /* Your guilds: the one you serve in, then those with someone waiting, then by name. */
  async function guildRows(g) {
    const held = g.held || await heldFounders(), asks = waiting(), me = ((await settle(S.accountContext())).v || {}), rows = [];
    const mine = GID.test(me.guild_id || '') ? me.guild_id : !g.founder && g.me && g.me.member ? g.guild_id : null;
    if (mine && !held.has(mine)) rows.push({ id: mine, own: true, sub: (mine === g.guild_id && g.me && g.me.owner ? 'OWN' : 'SERVE') + (mine === g.guild_id && g.me && g.me.rank != null ? ' · RANK ' + g.me.rank : '') });
    const rest = [...held].map(([id, f]) => ({ id, own: false, sub: (f.serves ? 'SERVE · ' : '') + K.up(f.label || f.id) }));
    rest.sort((a, b) => ((asks.get(b.id) ? 1 : 0) - (asks.get(a.id) ? 1 : 0)) || String(gname(a.id) || a.id).localeCompare(String(gname(b.id) || b.id)) || byId(a.id, b.id));
    return rows.concat(rest).map(x => Object.assign(x, { asks: asks.get(x.id) || 0 }));
  }
  const MARKS = new Map();
  /* A guild's own mark, drawn only from the app's own data URL; the plain glyph stands until it has been read. */
  function mark(id, box) {
    const draw = src => { if (!src || !box.isConnected) return; const i = K.el('div', 'sui-result-row-portrait-image'), img = K.el('img'); img.alt = ''; img.src = src; i.append(img); box.replaceChildren(i); };
    if (!MARKS.has(id)) MARKS.set(id, settle(S.guildMark(id)).then(m => { const v = m.v && m.v.image; if (m.e) MARKS.delete(id); return typeof v === 'string' && v.startsWith('data:image/') ? v : null; }));
    MARKS.get(id).then(draw);
  }
  let panelOn = null;
  function guildPanel(R, g, anchor) {
    if (panelOn) return panelOn.close();
    anchor.setAttribute('aria-expanded', 'true');
    panelOn = Shell.float({ x: -4, y: 4, w: 332, h: 4000, outside: true, anchor, label: 'Your guilds', title: 'YOUR GUILDS', onClose: () => { panelOn = null; anchor.setAttribute('aria-expanded', 'false'); },
      render(fit) {
        fit.classList.add('gd-guilds');
        const list = K.el('div', 'sui-result-rows sui-result-table'), field = K.el('label', 'sui-input-text'), q = K.el('input', 'sui-text-label');
        q.type = 'text'; q.placeholder = 'FIND A GUILD'; q.setAttribute('aria-label', 'Find one of your guilds'); field.append(K.el('span', null, 'GUILD'), q);
        const find = K.el('div', 'gd-guilds-find'), foot = K.el('div', 'gd-guilds-foot');
        find.append(field); foot.append(K.link('ALL YOUR GUILDS', '#guild/command/founders'), K.sp(), K.link('FOUND A GUILD', '#guild/command/found'));
        list.append(K.loading('READING YOUR GUILDS'));
        fit.append(find, list, foot);
        let rows = null;
        const draw = () => {
          if (!rows) return;
          const t = q.value.trim().toLowerCase(), show = rows.filter(x => !t || [gname(x.id), x.id, x.sub].join(' ').toLowerCase().includes(t));
          list.replaceChildren(...(show.length ? show.map(x => {
            const a = K.el('a', 'sui-result-row'), left = K.el('div', 'sui-result-row-left-section'), pic = K.el('div', 'sui-result-row-portrait'), glyph = K.el('div', 'sui-result-row-portrait-icon'), info = K.el('div', 'sui-result-row-player-info'), on = x.id === g.guild_id, name = gname(x.id);
            a.href = samePage(R, x.id, x.own); a.dataset.guild = x.id;
            if (on) a.setAttribute('aria-current', 'true');
            a.setAttribute('aria-label', guildWords(x.id) + ', ' + x.sub.toLowerCase() + (x.asks ? ', ' + x.asks + ' waiting to join' : ''));
            /* The guild on show has nowhere to go: pressing it puts the list away. */
            if (on) a.addEventListener('click', e => { e.preventDefault(); if (panelOn) panelOn.close(); });
            glyph.append(K.ic('guild', 'md')); pic.append(glyph);
            info.append(name ? nameNode(name, on ? 'primary' : null) : K.L(x.id, on ? 'primary' : null), K.L((name ? x.id + ' · ' : '') + x.sub, 'hint'));
            left.append(pic, info); if (x.asks) { const b = K.B(String(x.asks), 'warning'); b.title = x.asks + ' waiting to join'; left.append(b); }
            a.append(left); setTimeout(() => mark(x.id, pic), 0);
            return a;
          }) : [K.empty('NO GUILDS MATCH')]));
        };
        q.addEventListener('input', draw);
        guildRows(g).then(x => { rows = x; if (fit.isConnected) draw(); }, e => { if (fit.isConnected) list.replaceChildren(K.failed(e)); });
      } });
  }
  async function readGuild(gid) {
    const held = await heldFounders(), founder = gid ? held.get(gid) || null : null;
    const g = await S.guildOverview(gid || null, founder ? founder.id : null);
    if (!g || g.ok !== true || !GID.test(g.guild_id || '') || (gid && g.guild_id !== gid)) throw Error('Guild details were not returned.');
    learn(g.guild_id, g.name);
    await nameFor(g.guild_id);
    /* The name the chain itself holds (often none): what Rename changes. */
    g.chain_name = Object.prototype.hasOwnProperty.call(g, 'chain_name') ? g.chain_name || null : g.name || null;
    g.name = gname(g.guild_id);
    /* The founder of yours that owns this guild: its acts are read and signed as that account. */
    g.founder = founder;
    g.held = held;
    /* A guild of yours stays the one on show, from tab to tab and back from another area, until you switch. */
    const at = resolve(hashParts());   /* a slow read of a page already left does not move you */
    if (ONE.includes(at.sub) && (at.gid || null) === (gid || null)) keep(founder ? g.guild_id : null);
    g.signer = founder ? founder.id : null;
    /* Who presses the button: always you, whoever signs. */
    g.operator = founder ? ((await settle(S.accountContext())).v || {}).player_id || null : meOf(g);
    return g;
  }
  const meOf = g => (g.me && g.me.player_id) || null;
  const mayRun = g => !!(g.me && (g.me.owner || g.me.admin));
  /* Yours to change: you own it, or a founder account of yours does. An account of yours may also only serve in it. */
  const ownsIt = g => !!(g.founder && !g.founder.serves) || !!(g.me && g.me.owner);
  const officer = g => !!(g.me && g.me.rank != null && Number(g.me.rank) < (Number(g.entry_rank) || 101));
  /* Whether the chain lets you pull a lever, and the state word when it does not (guild_admin.rs `lever`).
     An older backend sends no answer: owner or admin then stands in, and the preview still has the last word. */
  /* The backend answers a shut lever with the chain's permission name ("needs update", "key lacks endpoint").
     Said to a player it is the permission they do not hold, under the name the Grants panel ticks it by (W6). */
  const PERM_WORD = { update: 'EDIT GUILD', endpoint: 'GUILD SERVER', 'join rules': 'JOIN RULES', 'entry substation': 'ENTRY STATION', 'names and pictures': 'NAMES AND PICTURES', 'provider open': 'PROVIDERS',
    membership: 'MEMBERSHIP', admin: 'ADMIN', 'substation connection': 'STATION CONNECTION' };
  const permWords = list => String(list).split(' + ').map(p => PERM_WORD[p.trim()] || K.up(p.trim())).join(' + ');
  function leverWords(why) {
    const w = String(why || '').trim(), needs = /^needs (.+)$/i.exec(w), key = /^key lacks (.+)$/i.exec(w);
    if (needs) return 'NOT YOUR PERMISSION · ' + permWords(needs[1]);
    if (key) return 'NOT ON YOUR KEY · ' + permWords(key[1]);
    return K.up(w || 'NOT YOURS');
  }
  function can(g, action) {
    const l = g && g.levers && g.levers[action];
    if (l && typeof l.ok === 'boolean') return { ok: l.ok, why: l.ok ? null : leverWords(l.why) };
    return mayRun(g) ? { ok: true, why: null } : { ok: false, why: g && g.me && g.me.member ? 'NEEDS A GRANT' : 'NOT A MEMBER' };
  }
  /* A control with its lever: pressed when you may, shown shut with the state word when you may not. */
  function gated(g, action, control) {
    const l = can(g, action);
    if (l.ok) return control;
    K.disable(control, true);
    control.title = l.why;
    const why = K.L(l.why, 'warning');
    /* The reason is never cut and never runs out of its box: it wraps, left-set, where the row is narrow. */
    why.classList.add('sx-why');
    return [control, why];
  }
  const playerName = (d, id) => (d.nm && d.nm.get(id)) || (d.g && d.g.names && d.g.names[id]) || null;

  /* Every signed guild act: read the backend's preview, show it on the ticket, sign on the press. */
  async function guildAct(ctx, slot, o) {
    /* o.g is the guild as read: it names the guild, the founder that signs for it (if one of yours owns it) and you. */
    if (o.g) o = Object.assign({ gid: o.g.guild_id, name: o.g.name, me: meOf(o.g), signer: o.g.signer, operator: o.g.operator }, o);
    put(slot, K.loading('READING PREVIEW'));
    let pv;
    try { pv = await S.guildPreview(o.gid, o.action, o.args || {}, o.signer || null); } catch (e) { if (ctx.alive()) put(slot, K.failed(e)); return false; }
    if (!ctx.alive()) return false;
    put(slot);
    const as = pv.signed_as || {};
    const rows = [['GUILD', guildLine(o.gid)], ['AS', as.founder ? K.up(as.as || 'FOUNDER') + ' ' + (as.player_id || '') : as.player_id || o.me || '—']];
    if (pv.target) rows.push(['PLAYER', pv.target]);
    for (const r of o.rows || []) rows.push(r);
    /* F9: rows only the preview can say (JOIN: the infusions the chain moves). */
    if (typeof o.rowsFrom === 'function') for (const r of o.rowsFrom(pv) || []) if (r) rows.push(r);
    const im = pv.impact;
    if (im && im.substation) { rows.push(['STATION', im.substation]); if (im.share_now_mw != null) rows.push(['EACH MEMBER', powerShift(im.share_now_mw, im.share_after_mw)]); }
    else if (im) {
      if (im.substation_after) rows.push(['STATION', im.substation_after]);
      rows.push(['YOUR POWER', powerShift(im.share_now_mw, im.share_after_mw)]);
      if (im.online_after === false) rows.push(['AFTER', 'SHORT OF POWER', 'destructive']);
    }
    const problems = pv.problems || [], refused = pv.ok !== true;
    const signed = await Shell.ticket({
      title: o.title, rows, groups: o.groups, w: o.w, verb: o.verb, tone: o.tone || null, refused: refused ? problems.join('; ') || 'Refused.' : null,
      note: [pv.summary, ...(pv.warnings || [])].filter(Boolean).join(' · ') || null,
      sign: async () => {
        const r = await S.guildApply({ guildId: o.gid, operator: o.operator || o.me, action: o.action, args: o.args || {}, preview: pv, before: o.before, signer: o.signer || null });
        return { message: r.tx && r.tx !== '(pending)' ? 'SENT · ' + String(r.tx).slice(0, 12) : 'SENT · CONFIRMATION PENDING' };
      },
    });
    if (signed && ctx.alive()) ctx.refresh();
    return signed;
  }
  /* Mint, fund and send from the treasury share one preview and one sign path. */
  async function econAct(ctx, slot, o) {
    put(slot, K.loading('READING PREVIEW'));
    let pv;
    try { pv = await S.previewTransfer(o.act, o.args); } catch (e) { if (ctx.alive()) put(slot, K.failed(e)); return false; }
    if (!ctx.alive()) return false;
    put(slot);
    const refusal = (pv.refusal && pv.refusal.words) || (pv.none_held || !(pv.signs_as && pv.signs_as.id) ? (pv.none_held && pv.none_held.words) || 'No held identity can sign this action.' : null);
    const rows = (pv.effect || []).map(e => [String(e.label).slice(0, 20), raw(caps(e.value), e.warn ? 'warning' : null)]);
    if (pv.signs_words) rows.push(['SIGNS', pv.signs_words]);
    if (pv.signs_as) rows.push(['AS', pv.signs_as.label || pv.signs_as.id]);
    if (!refusal) rows.push(['CANNOT BE UNDONE', '', 'warning']);
    const signed = await Shell.ticket({
      title: o.title, rows, verb: o.verb, refused: refusal, note: (pv.plan && pv.plan.label) || null,
      sign: async () => {
        const r = await S.signEconomyReview({ act: o.act, args: o.args, preview: pv, operator: o.me }, () => true);
        if (!r || r.ok !== true) throw Error((r && r.refusal && r.refusal.words) || 'Action not confirmed.');
        return { message: (r.result && r.result.words) || 'SENT' };
      },
    });
    if (signed && ctx.alive()) ctx.refresh();
    return signed;
  }
  /* A plain confirm for the acts whose service does its own re-read. */
  async function confirm(ctx, o) {
    const signed = await Shell.ticket(o);
    if (signed && ctx.alive()) ctx.refresh();
    return signed;
  }
  const names = roster => new Map(((roster && roster.members) || []).filter(m => m && m.name).map(m => [m.player_id, m.name]));
  const scope = (sub, R, ...rest) => '#guild/' + [sub].concat(R.gid ? [R.gid] : [], rest).map(enc).join('/');
  /* C3: a member is opened on the player's ONE page, GUILD tab, over this guild's member list (or Access, when opened there).
     `swap`: the address it replaces is an old one, so BACK never returns to it. */
  function openMember(R, id, swap) {
    try { history.replaceState(history.state, '', scope(R.sub === 'access' ? 'access' : 'members', R)); } catch (e) { /* it still opens */ }
    setTimeout(() => Shell.open(id, 'guild', swap ? { replace: true } : undefined), 0);
  }

  /* ═══ COMMAND ══════════════════════════════════════════════════════════ */
  function command(ctx, R) {
    const v = R.rest[0];
    if (v === 'found') return found(ctx, R);
    if (v === 'founders') return founders(ctx, R);
    if (v === 'settings') return settings(ctx, R);
    if (v === 'hangar') return hangar(ctx, R);
    if (v === 'unknown') { ctx.host.append(K.empty('NO SUCH SCREEN'), K.link('GUILD', '#guild')); return; }
    const event = v === 'rally' || v === 'plan' ? R.rest[1] : null;
    ctx.load(async () => {
      let g;
      try { g = await readGuild(R.gid); } catch (e) { if (!R.gid && /not in a guild/i.test(words(e))) return { none: true }; throw e; }
      /* A guild a founder of yours owns is run from here: the same page as the guild you serve in (C, round 5), which
         no rally or war plan reaches. */
      /* Z2: one rally of a founder's guild opens its own page, answered and claimed as that founder (mcp_guild_command
         reads the guild as the account; its session_key is the Comms session it speaks through). */
      if (g.founder && v === 'rally' && EV.test(event || '')) {
        const [cmd, roster] = await Promise.all([S.guildCommand(g.guild_id, event), settle(S.guildMembers(g.guild_id))]);
        if (!founderCmd(g, cmd)) throw Error('Guild command could not be verified.');
        const d = { g, cmd, roster: roster.v && roster.v.guild_id === g.guild_id && Array.isArray(roster.v.members) ? roster.v : null, rosterError: roster.e || null, nm: names(roster.v) };
        owners(d.roster);
        return d;
      }
      if (g.founder) return Object.assign(await readRoom(g), { room: true, mark: await settle(S.guildMark(g.guild_id)) });
      /* A guild you do not serve in has ONE page, opened in place under Diplomacy. */
      if (!(g.me && g.me.member === true)) return { visitor: true, g };
      if (!v) return Object.assign(await readRoom(g), { room: true, mark: await settle(S.guildMark(g.guild_id)) });
      const [cmd, roster] = await Promise.all([S.guildCommand(g.guild_id, v === 'rally' && EV.test(event || '') ? event : undefined), settle(S.guildMembers(g.guild_id))]);
      if (!cmd || cmd.guild !== g.guild_id || !cmd.me || cmd.me.player !== meOf(g) || !Array.isArray(cmd.rallies) || !Array.isArray(cmd.plans)) throw Error('Guild command could not be verified.');
      const d = { g, cmd, roster: roster.v && roster.v.guild_id === g.guild_id && Array.isArray(roster.v.members) ? roster.v : null, rosterError: roster.e || null, nm: names(roster.v) };
      owners(d.roster);
      if (v === 'plan' && event !== 'publish') {
        d.plan = EV.test(event || '') ? cmd.plans.find(p => p.event_id === event) : cmd.plans.reduce((a, p) => (!a || p.version > a.version ? p : a), null);
        d.reader = R.rest[2] === 'reader' && PID.test(R.rest[3] || '') ? R.rest[3] : null;
        if (d.plan && (!d.reader || d.reader === meOf(g))) d.preview = await settle(S.guildPlanPreview(d.plan.version));
        /* With no plan published the page holds what a plan would answer: the war as it stands. */
        if (!d.plan) d.war = await settle(S.guildDiplomacy(undefined, '14d'));
      }
      return d;
    }, d => {
      if (d.none) return K.stack(K.empty('NO GUILD'), K.row(K.link('YOUR INVITATIONS', '#guild/inbox'), K.link('FOUND A GUILD', '#guild/command/found')));
      if (d.room) return roomPage(ctx, R, d);
      if (d.visitor) { const to = '#guild/diplomacy/@' + d.g.guild_id; try { history.replaceState(history.state, '', to); } catch (e) { /* the address moves on */ } setTimeout(() => Shell.go(to), 0); return K.loading('READING'); }
      if (v === 'rally') return EV.test(event || '') ? rallyOpened(ctx, R, d, event) : rallyPost(ctx, R, d);
      if (v === 'plan') return event === 'publish' ? planPublish(ctx, R, d) : planOpened(ctx, R, d);
      if (v === 'priority') return priority(ctx, R, d);
      return K.stack(K.empty('NO SUCH SCREEN'), K.link('GUILD', '#guild'));
    }, 'READING GUILD');
  }

  function attacked(d) {
    return ((d.roster && d.roster.members) || []).filter(m => m && m.under_attack && PLN.test(m.planet_id || ''));
  }
  /* A raider by name: a rally's own frame carries only the id; the roster's raid reading for the same raider carries the name. */
  const raiderName = (d, id) => { const m = id ? ((d.roster && d.roster.members) || []).find(x => x && x.under_attack && x.under_attack.by === id && x.under_attack.by_name) : null; return m ? m.under_attack.by_name : null; };
  const coveredBy = (d, m) => (window.ConsoleOpenRaidRally ? window.ConsoleOpenRaidRally(d.cmd.rallies, m.player_id, m.planet_id, m.under_attack) : null);

  /* Z2: Guild command read as a founder account of yours (signs_as, session_key): the account and its session checked. */
  const founderCmd = (g, cmd) => !!(g && g.founder && cmd && cmd.guild === g.guild_id && cmd.me && cmd.me.player === g.founder.id && cmd.signs_as && cmd.signs_as.id === g.founder.id
    && /^0-\d{1,9}#1-\d{1,9}$/.test(String(cmd.session_key || '')) && Array.isArray(cmd.rallies) && Array.isArray(cmd.plans));
  const postsAs = cmd => ['POSTS AS', K.up(cmd.signs_as.label || cmd.signs_as.id) + ' ' + cmd.signs_as.id];
  function answerRally(ctx, d, rally, o) {
    const raid = (rally.rally && rally.rally.raid) || {}, me = d.cmd.me.player, as = d.cmd.signs_as ? d.cmd : null;
    const rows = [['PLANET', raid.planet ? K.placeText(raid.planet, null, true) : '—'], as ? postsAs(as) : ['AS', me]];
    if (o.action === 'answer') rows.push(['ANSWER', (o.on ? '' : 'REMOVE ') + ANSWERS[o.answer]]);
    else rows.push([o.release ? 'RELEASE' : 'CLAIM', rally.rally.home ? K.placeText(rally.rally.home, null, true) : '—', o.release ? 'warning' : 'primary']);
    return confirm(ctx, {
      title: o.action === 'answer' ? 'Answer rally' : o.release ? 'Release claim' : 'Claim target', rows,
      verb: o.action === 'answer' ? (o.on ? 'ANSWER' : 'REMOVE') : o.release ? 'RELEASE' : 'CLAIM',
      sign: async () => {
        const plan = Object.assign({ guildId: d.g.guild_id, operator: me, eventId: rally.event_id, roomId: rally.room_id, frame: rally.rally }, o);
        /* Z2: in a founder's guild the answer and the claim go out through that account's own session. */
        const r = as ? await (o.action === 'answer' ? S.answerRallyAs(Object.assign(plan, { sessionKey: as.session_key })) : S.claimRaidAs(Object.assign(plan, { sessionKey: as.session_key })))
          : await S.updateRally(plan);
        if (!r || r.ok !== true) throw Error('Rally acknowledgement unavailable.');
        return { message: o.action === 'answer' ? 'ANSWER RECORDED' : o.release ? 'CLAIM RELEASED' : 'TARGET CLAIMED' };
      },
    });
  }
  const mine = (rally, key) => (Array.isArray(rally.my_answers) ? rally.my_answers.includes(key) : rally.mine === key);
  const rallyHash = (R, rally) => scope('command', R, 'rally', rally.event_id);

  /* A state in one word where a list would be empty. */
  const state = (word, mod, ...after) => K.tight(K.B(word, mod || 'default'), K.sp(), ...after);
  /* ── The fourteen days between your guilds and the rest (mcp_diplomacy) ──────────────────────────────────
     The backend counts EVERY member of every guild a player of yours stands in (diplomacy.rs: "our side is
     every guild a player of ours stands in"), raids of every outcome. So each figure here is the whole guild's,
     never yours alone, and every panel that prints one says so (D3). */
  const WAR_SCOPE = 'WHOLE GUILD · 14 D';
  /* What the figures cover (D19): the window asked for is fourteen days, the record may start inside it. Then the
     panel says the day the record starts instead of a span it does not hold. */
  function warScope(v) {
    const from = Number(v && v.from_ms), gap = v && v.gap_until_ms != null ? Number(v.gap_until_ms) : v && v.first_record_ms != null ? Number(v.first_record_ms) : NaN;
    return Number.isFinite(from) && Number.isFinite(gap) && gap - from > 12 * 3600000 ? 'WHOLE GUILD · SINCE ' + day(gap) : WAR_SCOPE;
  }
  /* A stance that the fourteen days do not bear out: NEUTRAL with raids exchanged is UNDECLARED; an ally or a
     partner that raided us keeps its word and is marked. State only. */
  function stanceBadge(st, t) {
    const by = Number(t && t.raids_by && t.raids_by.total) || 0, on = Number(t && t.raids_on && t.raids_on.total) || 0;
    const b = st === 'none' && (by || on) ? K.B('UNDECLARED', 'warning') : (st === 'ally' || st === 'partner') && on ? K.B(STANCE[st] + ' · RAIDS US', 'warning') : K.B(STANCE[st], STANCE_MOD[st]);
    if (b.classList.contains('sui-mod-warning')) { b.dataset.mismatch = st; b.title = STANCE[st] + ' · OUR RAIDS ' + K.num(by) + ' · THEIR RAIDS ' + K.num(on); }
    return b;
  }
  const mismatched = x => !!x.t && ((x.st === 'none' && ((x.t.raids_by && x.t.raids_by.total) || (x.t.raids_on && x.t.raids_on.total))) || ((x.st === 'ally' || x.st === 'partner') && x.t.raids_on && x.t.raids_on.total));  function warRows(data) {
    const lists = (data && data.lists) || {};
    for (const r of lists.rival_guilds || []) if (!gname(r.guild_id)) learn(r.guild_id, r.label);
    const stance = id => { try { return S.guildStanding({ lists }, id); } catch (e) { return 'none'; } };
    const rows = ((data && data.guilds) || []).filter(x => GID.test(x.guild_id || '')).map(x => ({ id: x.guild_id, name: gname(x.guild_id), st: stance(x.guild_id), t: x.totals, marks: x.marks || [], last: (x.marks || []).reduce((a, m) => Math.max(a, m.t_ms || 0), 0) }));
    const fought = rows.filter(x => x.t), sum = f => fought.reduce((a, x) => a + (Number(f(x.t)) || 0), 0);
    return { lists, stance, rows, fought, sum };
  }
  /* The war on Command (W5): where the guild stands, what the record cost each side, the last blow and who it was
     against, and the guilds fought as a front line: rivals first, then by ore that changed hands. The box runs the
     width of the room's main column, so its tiles and its four columns hold at 1280 and beside the Messages dock. */
  const WAR_ROWS = 12;
  function warStory(d) {
    if (!d.war || d.war.e) return K.sec('WAR · ' + WAR_SCOPE, K.failed(d.war ? d.war.e : 'Diplomacy unavailable.'));
    const scopeWords = warScope(d.war.v);
    const w = warRows(d.war.v), lists = w.lists, n = k => ((lists.counts || {})[k] == null ? null : Number(lists.counts[k]));
    const rivals = n('rival_guilds') != null ? n('rival_guilds') : (lists.rival_guilds || []).length, allies = (lists.allied || []).filter(a => a.kind !== 'partner').length, partners = (lists.allied || []).filter(a => a.kind === 'partner').length;
    const loose = w.fought.filter(mismatched).length;
    const stances = K.tight(K.B('RIVALS ' + rivals, rivals ? 'destructive' : 'default'), K.B('ALLIES ' + allies, allies ? 'solid' : 'default'), K.B('PARTNERS ' + partners), loose ? K.B('UNDECLARED ' + loose, 'warning') : null, K.sp(), K.link('DIPLOMACY', '#guild/diplomacy'));
    stances.style.flexWrap = 'wrap'; stances.style.gap = 'var(--spacing-xs)';
    const box = (...kids) => { const s = K.sec('WAR · ' + scopeWords, ...kids); s.classList.add('gd-war'); s.dataset.scope = scopeWords; return s; };
    if (!w.fought.length) return box(stances, state('NO RAIDS EITHER WAY'));
    let blow = null;
    for (const x of w.rows) for (const m of x.marks) if (m && m.t_ms && (!blow || m.t_ms > blow.t_ms)) blow = Object.assign({ guild: x.id }, m);
    const took = w.sum(t => t.ore_taken_g), lostOre = w.sum(t => t.ore_lost_g);
    const tiles = K.grid(4, K.stat('OUR RAIDS', K.num(w.sum(t => t.raids_by && t.raids_by.total))), K.stat('THEIR RAIDS', K.num(w.sum(t => t.raids_on && t.raids_on.total))),
      K.stat('ORE TAKEN', K.num(took), null, 'primary'), K.stat('ORE LOST', K.num(lostOre), null, lostOre > took ? 'destructive' : null));
    tiles.classList.add('gd-tiles');
    const order = w.fought.slice().sort((a, b) => (b.st === 'rival' ? 1 : 0) - (a.st === 'rival' ? 1 : 0) || (Number(b.t.ore_lost_g) || 0) + (Number(b.t.ore_taken_g) || 0) - (Number(a.t.ore_lost_g) || 0) - (Number(a.t.ore_taken_g) || 0)).slice(0, WAR_ROWS);
    /* A row's name opens that guild; its name is read whole (it wraps), so the four columns stay in the box. */
    const against = x => { const a = guildLink(x.id, '#guild/' + x.id, x.st === 'rival' ? 'destructive' : null), c = K.el('span', 'gd-against'); a.setAttribute('aria-label', 'Guild ' + guildWords(x.id)); c.append(a); if (gname(x.id)) c.append(K.L(x.id, 'hint')); return c; };
    const table = K.table([['AGAINST', 40], ['STANCE', 24], ['ORE LOST', 18], ['ORE TAKEN', 18]], order.map(x => [against(x), stanceBadge(x.st, x.t), K.num(x.t.ore_lost_g), K.num(x.t.ore_taken_g)]), { label: 'Guilds fought, ' + scopeWords });
    table.classList.add('gd-wartable');
    return box(stances, tiles,
      blow ? K.flow(K.L('LAST RAID', 'hint'), K.L(K.ago(blow.t_ms) + ' AGO'), K.L(blow.side === 'on' ? 'ON US BY' : 'BY US ON', 'hint'), guildLink(blow.guild, '#guild/' + blow.guild, blow.side === 'on' ? 'destructive' : null), K.sp(),
        PLN.test(blow.planet || '') ? K.link('AFTER ACTION', '#lab/history/raid/' + blow.planet) : null) : null,
      table, w.fought.length > order.length ? K.tight(K.link('ALL ' + w.fought.length + ' GUILDS FOUGHT', '#guild/diplomacy')) : null);
  }

  /* R4 #52: THE rally composer, on the POST A RALLY page and on the RALLY ticket over LIVE NOW alike: what the rally
     calls for, any of the three (structs_comms rally `asks`: raid · contribute · watch; guild_command.rs rally_rows reads
     each), as checkboxes. RAID names the raider's home and is shut while no home is known. */
  function rallyCalls(asks) {
    const raid = K.chk('RAID THEIR HOME', !!asks.raid, on => { asks.raid = on; }), input_ = raid.querySelector('input'), words_ = raid.querySelector('label');
    input_.dataset.ask = 'raid';
    const one = (k, label) => { const c = K.chk(label, !!asks[k], on => { asks[k] = on; }); c.querySelector('input').dataset.ask = k; return c; };
    const home = h => {
      const ok = PLN.test(h || '');
      words_.textContent = ok ? 'RAID ' + K.up(K.placeText(h, null, true)) : 'RAID THEIR HOME';
      input_.disabled = !ok; raid.classList.toggle('sui-mod-disabled', !ok);
      if (!ok) { input_.checked = false; asks.raid = false; }
    };
    return { boxes: [raid, one('contribute', 'CONTRIBUTE'), one('watch', 'WATCH')], home };
  }
  const chosenAsks = asks => ['raid', 'contribute', 'watch'].filter(k => asks[k]);
  function rallyPost(ctx, R, d) {
    const cmd = d.cmd, rights = cmd.me.rights || {}, back = scope('command', R);
    const top = head('COMMAND', back, 'POST A RALLY');
    if (rights.rally !== true) return K.stack(top, K.alert(K.up((cmd.ladder_words && cmd.ladder_words.rally) || 'Rally permission is unavailable'), 'warning'));
    if (!cmd.rally_room_id) return K.stack(top, K.alert('GUILD ROOM NOT JOINED', 'warning'), K.tight(K.link('OPEN MESSAGES', () => Shell.talk())));
    if (d.rosterError) return K.stack(top, K.failed(d.rosterError, ctx.refresh));
    const raids = attacked(d).filter(m => !coveredBy(d, m));
    if (!raids.length) return K.stack(top, K.empty('NO RAID UNANSWERED'));
    const want = R.rest[1] === 'for' ? R.rest[2] : null;
    let member = raids.find(m => m.player_id === want) || raids[0], direct = false, note = '';
    const asks = { raid: false, contribute: false, watch: true }, calls = rallyCalls(asks);
    const facts = fill();
    function describe() {
      const raid = member.under_attack || {};
      put(facts, K.kv('PLANET', place(member.planet_id)), K.kv('RAIDED BY', K.link(K.up(raid.by_name || raid.by || '—'), () => raid.by && Shell.dossier(raid.by), 'destructive')), K.kv('THEIR HOME', PLN.test(raid.home || '') ? place(raid.home) : '—'));
      calls.home(raid.home);
    }
    describe();
    const c1 = K.sec('ABOUT', K.radios('gr-about', raids.slice(0, 8).map(m => [m.player_id, label(m.planet_id, m.name)]), member.player_id, id => { member = raids.find(m => m.player_id === id); describe(); }), facts);
    c1.classList.add('sx-flush');
    const c2 = K.sec('CALL FOR', ...calls.boxes);
    c2.classList.add('sx-flush');
    const hears = K.sec('WHO HEARS', K.radios('gr-hears', [['room', 'GUILD ROOM'], ['direct', 'ROOM AND MEMBER']], 'room', id => { direct = id === 'direct'; }));
    hears.classList.add('sx-flush');
    const au = cmd.audience || {};
    const reach = K.sec('REACH', K.kv('MEMBERS', au.members == null ? '—' : K.num(au.members)), K.kv('IN NEEDS YOU', au.needs_you == null ? '—' : K.num(au.needs_you), 'primary'), K.kv('ROOM ONLY', au.room_only == null ? '—' : K.num(au.room_only)));
    const field = input('Note', 'NOTE', '', v => { note = v; }); field.style.flex = '1'; field.field.maxLength = 280;
    const slot = K.col();
    const post = K.btn('POST RALLY', 'primary', () => {
      const raid = member.under_attack || {}, chosen = chosenAsks(asks);
      if (!chosen.length) { put(slot, K.alert('CHOOSE WHAT THE RALLY CALLS FOR', 'warning')); return; }
      put(slot);
      const plan = { guildId: d.g.guild_id, operator: cmd.me.player, member: member.player_id, planet: member.planet_id, attacker: raid.by, fleet: raid.fleet, home: raid.home, observedRaid: raid, asks: chosen, note: note.trim(), direct };
      confirm(ctx, {
        title: 'Post rally', verb: 'POST RALLY',
        rows: [['PLANET', K.placeText(plan.planet, null, true)], ['MEMBER', label(member.player_id, member.name)], ['RAIDED BY', plan.attacker ? label(plan.attacker, raid.by_name) : '—', 'destructive'], ['CALLS FOR', chosen.map(k => K.up(k)).join(' · ')], ['HEARD BY', direct ? 'ROOM AND MEMBER' : 'GUILD ROOM'], ['AS', plan.operator]],
        note: plan.note || null,
        sign: async () => {
          const r = await S.postRally(plan);
          if (!r || !Array.isArray(r.posted) || !r.posted.length) throw Error('Posting acknowledgement incomplete.');
          return { message: r.unconfirmed_direct ? 'POSTED · MEMBER COPY UNCONFIRMED' : 'RALLY POSTED' };
        },
      }).then(ok => { if (ok) Shell.go(back); });
    });
    return K.stack(top, K.grid(3, c1, c2, K.stack(hears, reach)), slot, K.row(field, K.btn('CANCEL', 'secondary', back), post));
  }

  function rallyOpened(ctx, R, d, event) {
    const cmd = d.cmd, back = scope('command', R), rally = cmd.rallies.find(r => r.event_id === event);
    let record = cmd.rally_outcome && cmd.rally_outcome.event_id === event ? cmd.rally_outcome : null;
    if (!record) for (const l of cmd.log || []) if (l && l.kind === 'payoff' && l.payoff && l.payoff.event_id === event) { record = l.payoff; break; }
    if (!rally && !record) return K.stack(head('COMMAND', back, 'RALLY'), K.empty('RALLY NOT FOUND'));
    const f = (rally && rally.rally) || {}, raid = f.raid || record || {}, planet = raid.planet, closed = !rally || rally.closed;
    const top = head('COMMAND', back, 'RALLY · ' + (planet ? K.up(K.placeText(planet, null, true)) : '—'), K.B(closed ? 'CLOSED' : 'OPEN', closed ? 'default' : 'destructive'), K.sp(), door('Rally messages', rally && rally.tally && rally.tally.total ? String(rally.tally.total) : '', guildRoom(d)));
    const about = K.sec('RAID',
      kvw('PLANET', place(planet)), kvw('MEMBER', who(raid.member, d.nm.get(raid.member))), kvw('RAIDED BY', who(raid.attacker, raiderName(d, raid.attacker), 'destructive')),
      kvw('FLEET', FLT.test(raid.fleet || '') ? (raiderName(d, raid.attacker) ? fleetOf({ name: raiderName(d, raid.attacker), player_id: raid.attacker, fleet_id: raid.fleet }) : place(raid.fleet)) : '—'), kvw('THEIR HOME', PLN.test(f.home || '') ? place(f.home) : '—'),
      rally ? [kvw('POSTED BY', K.up(rally.poster_name || rally.poster || '—')), K.kv('POSTED', K.ago(rally.at_ms) + ' AGO'),
        (f.asks || []).length ? (() => { const r = K.tight(...f.asks.map(a => K.B(ASKS[a] || K.up(a)))); r.style.flexWrap = 'wrap'; r.style.gap = 'var(--spacing-xs)'; return r; })() : null, f.note ? K.T(f.note) : null] : null);
    const keys = (rally && rally.tally && rally.tally.keys) || (record && record.answers ? Object.entries(record.answers).filter(e => e[1] > 0).map(([k, n]) => ({ key: ':' + k + ':', count: n })) : []);
    const answers = K.sec('ANSWERS' + (rally && rally.tally ? ' · ' + rally.tally.total : record && record.answered != null ? ' · ' + record.answered : ''),
      keys.length ? K.table([['ANSWER', 40], ['N', 12], ['WHO', 48]], keys.map(k => [ANSWERS[k.key] || K.up(k.key), String(k.count), K.whole(K.up((k.names || []).join(', ')) || '—')]), { label: 'Answers to the rally' }) : K.empty('NO ANSWERS YET'));
    const right = K.stack();
    if (rally && !closed) {
      const act = (key) => { const on = mine(rally, key); return stretch(K.btn((on ? 'REMOVE ' : '') + ANSWERS[key], on ? 'secondary' : key === ':cant:' ? 'secondary' : 'primary', () => answerRally(ctx, d, rally, { action: 'answer', answer: key, on: !on }))); };
      right.append(K.sec('YOUR ANSWER', act(':contributing:'), act(':cant:'), PLN.test(planet || '') ? K.tight(K.link('WATCH THE RAID', () => Shell.map(planet))) : null));
      if ((f.asks || []).includes('raid') && f.home) {
        const me = cmd.me.player, held = rally.claim && rally.claim.player === me;
        right.append(tagged(K.sec('TARGET · ' + K.up(K.placeText(f.home, null, true)),
          K.kv('TAKEN BY', rally.claim ? K.up(rally.claim.name || rally.claim.player) : 'NO ONE', rally.claim ? 'primary' : 'warning'),
          held ? stretch(K.btn('RELEASE', 'secondary', () => answerRally(ctx, d, rally, { action: 'claim', release: true })))
            : rally.claim ? null : stretch(K.btn('CLAIM TARGET', 'primary', () => answerRally(ctx, d, rally, { action: 'claim', release: false }))),
          held ? K.tight(K.link('OPEN THE TARGET', () => Shell.map(f.home))) : null)));
      }
    }
    if (record) {
      const o = record.outcome || {};
      right.append(K.sec('OUTCOME', K.kv('RESULT', o.word ? K.up(o.word) : 'NOT READ', o.word === 'repelled' ? 'primary' : o.word === 'landed' ? 'destructive' : null),
        K.kv('ORE KEPT', o.kept_ore == null ? '—' : K.num(o.kept_ore)), K.kv('TAKEN BY', o.taker ? K.up(o.taker) : '—'), K.kv('ANSWERED', record.answered == null ? '—' : String(record.answered))));
    }
    const out = K.stack(top, K.grid('minmax(0, 1fr) minmax(0, 1fr) 200px', about, answers, right));
    if (record && PLN.test(record.planet || '') && record.from_ms > 0 && record.to_ms >= record.from_ms) {
      const acts = fill(K.loading('READING THE RAID'));
      out.append(K.sec('WHAT HAPPENED', acts));
      S.rallyActivity(record.planet, record.from_ms, record.to_ms).then(a => {
        if (!ctx.alive()) return;
        const rows = (a && a.rows) || [];
        put(acts, rows.length ? K.table([['WHEN', 16], ['WHO', 18], ['WHAT', 66]], rows.slice(0, 8).map(r => [r.time || '—', r.actor ? who(r.actor, d.nm.get(r.actor) || raiderName(d, r.actor)) : '—', K.whole(K.up(K.places.words(r.detail || r.category || '')))]), { label: 'What happened in the raid' }) : K.empty('NOTHING RECORDED'));
      }, e => { if (ctx.alive()) put(acts, K.failed(e)); });
    }
    return out;
  }

  const APPLIES = { change: ['CHANGES YOURS', 'warning'], already: ['ALREADY YOURS', 'solid'], not_yours: ['NOT YOURS', 'default'] };
  function planOpened(ctx, R, d) {
    const cmd = d.cmd, back = scope('command', R), plan = d.plan, rights = cmd.me.rights || {};
    const publish = rights.publish ? K.link('PUBLISH A PLAN', scope('command', R, 'plan', 'publish')) : null;
    if (!plan) {
      const ladder = cmd.ladder, none = !cmd.plans.length;
      const box = K.sec('WAR PLAN', state(none ? 'NOT PUBLISHED' : 'PLAN NOT FOUND', 'default', publish),
        ladder && Number.isInteger(ladder.publish) ? K.kv('PUBLISHES', span(ladder.publish)) : null,
        K.kv('YOU', rights.publish ? 'MAY PUBLISH' : 'MAY NOT PUBLISH', rights.publish ? 'primary' : null),
        K.tight(K.link('YOUR ORDERS', '#armada/orders'), K.sp(), K.link('RANKS', scope('members', R, 'ranks'))));
      box.dataset.empty = 'plan';
      const story = K.col(d.war ? warStory(d) : null); story.classList.add('gd-main');
      const g = K.grid('minmax(0, 1fr) 216px', story, box);
      g.classList.add('gd-two');
      return K.stack(head('COMMAND', back, 'WAR PLAN'), g);
    }
    const me = cmd.me.player, reach = plan.reach || {};
    const top = head('COMMAND', back, 'WAR PLAN', K.B('V' + plan.version, 'solid'), K.sp(), door('Plan messages', '', guildRoom(d)));
    const stats = K.grid(4, K.stat('SETTINGS', String((plan.lines || []).length)), K.stat('ADOPTED', reach.adopted == null ? '—' : String(reach.adopted), null, 'primary'),
      K.stat('DECLINED', reach.declined == null ? '—' : String(reach.declined)), K.stat('YOU', plan.my_response ? K.up(plan.my_response) : 'OPEN', null, plan.my_response ? 'primary' : 'warning'));
    const others = cmd.plans.filter(p => p.version !== plan.version && EV.test(p.event_id || '')).sort((a, b) => b.version - a.version);
    const info = K.sec('PLAN', K.kv('SET BY', K.up(plan.by_name || plan.by || '—')), K.kv('PUBLISHED', K.ago(plan.at_ms) + ' AGO'),
      others.slice(0, 4).map(p => K.tight(K.link('V' + p.version, scope('command', R, 'plan', p.event_id)), K.sp(), K.L(K.ago(p.at_ms) + ' AGO', 'hint'))), publish ? K.tight(publish) : null);
    if (d.reader && d.reader !== me) {
      return K.stack(top, stats, K.grid('minmax(0, 1fr) 210px', K.sec('SETTINGS', ...(plan.lines || []).map(l => K.bx(K.L(K.up(l.loop || 'ORDERS'), 'hint'), K.T(l.words || '—')))), K.stack(K.sec('READ AS', K.kv('PLAYER', who(d.reader)), K.kv('ORDERS BELONG TO', me)), info)));
    }
    if (d.preview.e) return K.stack(top, stats, K.failed(d.preview.e, ctx.refresh));
    const pv = d.preview.v;
    if (!pv || !pv.plan || pv.plan.version !== plan.version || pv.plan.event_id !== plan.event_id || !pv.adopt || !Array.isArray(pv.adopt.lines)) return K.stack(top, stats, K.failed('Published plan changed. Open it again.', ctx.refresh));
    const picked = new Set(pv.adopt.lines.filter(l => l.applies && l.applies.state === 'change').map(l => l.index));
    const adopt = stretch(K.btn('ADOPT', 'primary', () => {
      const lines = [...picked].sort((a, b) => a - b);
      confirm(ctx, {
        title: 'Adopt war plan', verb: 'ADOPT ' + lines.length,
        rows: [['PLAN', 'V' + plan.version], ['SET BY', K.up(pv.by_name || plan.by || '—')], ['SETTINGS', String(lines.length), 'primary'], ['AS', me]],
        note: pv.adopt.lines.filter(l => picked.has(l.index)).map(l => (l.applies && l.applies.words) || l.words).join(' · '),
        sign: async () => { const r = await S.guildPlanAdopt({ guildId: d.g.guild_id, operator: me, version: plan.version, preview: pv, lines }); return { message: r.changed + (r.changed === 1 ? ' SETTING CHANGED' : ' SETTINGS CHANGED') + (r.response_confirmed === true ? '' : ' · GUILD NOT TOLD') }; },
      });
    }));
    const paint = () => { adopt.textContent = 'ADOPT ' + picked.size; K.disable(adopt, !picked.size); };
    paint();
    const list = K.col(...pv.adopt.lines.map(l => {
      const state = (l.applies && l.applies.state) || 'not_yours', tag = APPLIES[state] || APPLIES.not_yours;
      const box = K.chk(K.up(l.loop || 'ORDERS'), picked.has(l.index), on => { if (on) picked.add(l.index); else picked.delete(l.index); paint(); });
      box.querySelector('input').disabled = state !== 'change';
      const b = K.bx(K.tight(box, K.sp(), K.B(tag[0], tag[1])), K.T(l.words || '—'), l.applies && l.applies.words ? K.T(l.applies.words, 'hint') : null);
      if (state !== 'change') b.classList.add('sx-quiet');
      return b;
    }));
    const answer = pv.review && pv.review.answer;
    const act = K.sec('YOUR ORDERS', K.kv('WOULD CHANGE', String(pv.adopt.changes), pv.adopt.changes ? 'warning' : null), K.kv('ALREADY YOURS', String((pv.adopt.applies || 0) - (pv.adopt.changes || 0))),
      K.kv('YOUR ANSWER', answer ? K.up(answer) : 'NONE', answer ? 'primary' : null), adopt,
      stretch(K.btn('DECLINE', 'destructive', () => confirm(ctx, {
        title: 'Decline war plan', verb: 'DECLINE', tone: 'destructive', rows: [['PLAN', 'V' + plan.version], ['YOUR ORDERS', 'UNCHANGED'], ['AS', me]],
        sign: async () => { const r = await S.guildPlanDecline({ guildId: d.g.guild_id, operator: me, version: plan.version, preview: pv }); return { message: 'DECLINED' + (r.response_confirmed === true ? '' : ' · GUILD NOT TOLD') }; },
      }))));
    return K.stack(top, stats, K.grid('minmax(0, 1fr) 210px', list, K.stack(act, info)));
  }

  function planPublish(ctx, R, d) {
    const cmd = d.cmd, back = scope('command', R, 'plan'), rights = cmd.me.rights || {}, top = head('WAR PLAN', back, 'PUBLISH A PLAN');
    if (!rights.publish) return K.stack(top, K.alert(K.up((cmd.ladder_words && cmd.ladder_words.publish) || 'Publishing is unavailable'), 'warning'));
    if (!cmd.rally_room_id || !cmd.rally_user_id) return K.stack(top, K.alert('GUILD ROOM NOT JOINED', 'warning'), K.tight(K.link('OPEN MESSAGES', () => Shell.talk())));
    const draft = Array.isArray(cmd.draft) ? cmd.draft : [];
    if (!draft.length) return K.stack(top, K.empty('NO ORDERS TO PUBLISH'), K.tight(K.link('YOUR ORDERS', '#armada/orders')));
    const picked = new Set(), slot = K.col();
    const go = K.btn('PUBLISH', 'primary', () => {
      const chosen = [...picked].sort((a, b) => a - b).map(i => draft[i]);
      confirm(ctx, {
        title: 'Publish war plan', verb: 'PUBLISH', rows: [['GUILD', guildLine(d.g.guild_id)], ['SETTINGS', String(chosen.length), 'primary'], ['AS', cmd.me.player]],
        note: chosen.map(c => c.words).join(' · '),
        sign: async () => { const r = await S.guildPlanPublish({ guildId: d.g.guild_id, operator: cmd.me.player, original: cmd, lines: chosen.map(c => c.line) }); return { message: 'PLAN V' + r.version + ' PUBLISHED' }; },
      }).then(ok => { if (ok) Shell.go(scope('command', R, 'plan')); });
    });
    const paint = () => { go.textContent = 'PUBLISH ' + picked.size; K.disable(go, !picked.size); };
    paint();
    const list = K.grid(2, ...draft.map((item, i) => {
      const box = K.chk(K.up(item.loop || 'ORDERS'), false, on => {
        if (on && picked.size >= 16) { box.querySelector('input').checked = false; put(slot, K.alert('A PLAN HOLDS 16 SETTINGS', 'warning')); return; }
        put(slot); if (on) picked.add(i); else picked.delete(i); paint();
      });
      return K.bx(K.tight(box, K.sp(), item.new ? K.B('NEW', 'warning') : K.B('IN THE LAST PLAN')), K.T(item.words || '—'));
    }));
    return K.stack(top, cmd.standings ? K.L(K.up(cmd.standings), 'hint') : null, list, slot, K.row(K.L('AS ' + cmd.me.player, 'hint'), K.sp(), K.btn('CANCEL', 'secondary', back), go));
  }

  function priority(ctx, R, d) {
    const cmd = d.cmd, back = scope('command', R), rights = cmd.me.rights || {}, me = cmd.me.player, top = head('COMMAND', back, 'CLUSTER PRIORITY');
    const items = (cmd.priority && cmd.priority.items) || [], asked = (cmd.priority && cmd.priority.asked) || [];
    const nameOf = id => K.up(d.nm.get(id) || id);
    const update = (change, o) => confirm(ctx, Object.assign({
      sign: async () => { await S.guildPriorityUpdate(Object.assign({ guildId: d.g.guild_id, operator: me, before: cmd.priority || null }, change)); return { message: 'PRIORITY PUBLISHED' }; },
    }, o));
    let order = items.map((_, i) => i);
    const list = K.col(); list.style.gap = 'var(--spacing-sm)';
    const save = K.btn('SAVE', 'primary', () => update({ action: 'reorder', positions: order.slice() }, {
      title: 'Cluster priority', verb: 'SAVE', rows: order.map((o, i) => [String(i + 1), (TASK[items[o].task] || K.up(items[o].task)) + ' · ' + nameOf(items[o].player), o !== i ? 'primary' : null]).concat([['AS', me]]) }));
    const revert = K.btn('REVERT', 'secondary', () => { order = items.map((_, i) => i); draw(); });
    function draw() {
      const moved = order.some((o, i) => o !== i);
      K.disable(save, !moved); K.disable(revert, !moved);
      put(list, ...order.map((o, rank) => {
        const it = items[o], what = (TASK[it.task] || K.up(it.task)) + ' · ' + nameOf(it.player);
        const move = (dir, name) => { const a = icon(name, 'Move ' + what + (dir < 0 ? ' up' : ' down'), () => { const t = rank + dir; [order[rank], order[t]] = [order[t], order[rank]]; draw(); }); if (rank + dir < 0 || rank + dir >= order.length) { a.setAttribute('aria-disabled', 'true'); a.style.opacity = '0.3'; } return a; };
        return K.bxrow(K.B(String(rank + 1)), K.L(what), it.object ? K.L(it.object, 'hint') : null, K.sp(),
          K.L(it.until_ms ? (it.until_ms <= Date.now() ? 'ENDED' : 'ENDS ' + new Date(it.until_ms).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false })) : 'UNTIL REMOVED', 'hint'),
          rights.direct ? [move(-1, 'caret-up'), move(1, 'caret-down'), icon('close', 'Remove ' + what, () => update({ action: 'remove', index: o, item: it }, {
            title: 'Remove priority', verb: 'REMOVE', tone: 'destructive', rows: [['WORK', TASK[it.task] || K.up(it.task)], ['MEMBER', nameOf(it.player)], ['AS', me]] }))] : null);
      }));
      if (!items.length) list.append(K.empty('NO PRIORITY'));
    }
    draw();
    const left = K.sec('CLUSTER WORKS ON', list);
    const right = K.stack();
    if (rights.direct) {
      let task = 'refine', mins = 120, query = '', pick = null;
      const found = K.col(), slot = K.col(), members = (d.roster && d.roster.members) || [];
      const find = input('Find a member', 'FIND A MEMBER', '', v => { query = v.trim().toLowerCase(); match(); });
      function match() {
        const hits = !query ? [] : members.filter(m => (PID.test(query) ? m.player_id === query : ((m.name || '') + ' ' + m.player_id).toLowerCase().includes(query))).slice(0, 4);
        if (!hits.some(h => h.player_id === pick)) pick = hits.length === 1 ? hits[0].player_id : null;
        put(found, ...(hits.length ? K.radios('gp-who', hits.map(m => [m.player_id, label(m.player_id, m.name)]), pick, id => { pick = id; }) : query ? [K.empty('NO MEMBER MATCHES')] : []));
      }
      const form = K.sec('PUT FIRST', find, found, K.radios('gp-task', [['refine', 'REFINE'], ['mine', 'MINE']], task, id => { task = id; }),
        K.radios('gp-for', [['30', '30 MIN'], ['120', '2 H'], ['1440', '24 H'], ['0', 'UNTIL REMOVED']], '120', id => { mins = Number(id); }), slot,
        stretch(K.btn('PUT FIRST', 'primary', () => {
          if (!pick) { put(slot, K.alert('PICK A MEMBER', 'warning')); return; }
          put(slot);
          update({ action: 'promote', item: { player: pick, task }, until: mins ? Date.now() + mins * 60000 : null }, {
            title: 'Put work first', verb: 'PUBLISH', rows: [['WORK', TASK[task]], ['MEMBER', nameOf(pick)], ['FOR', mins ? K.span(mins * 60) : 'UNTIL REMOVED'], ['AS', me]] });
        })));
      right.append(form);
    } else right.append(K.alert(K.up((cmd.ladder_words && cmd.ladder_words.direct) || 'Set by officers'), 'default', 'info'));
    if (asked.length) right.append(K.sec('ASKED · ' + asked.length, ...asked.slice(0, 5).map(a => K.kv(TASK[a.task] || K.up(a.task), nameOf(a.player)))));
    if (d.rosterError && rights.direct) right.append(K.failed(d.rosterError));
    return K.stack(top, K.grid('minmax(0, 1fr) 240px', left, right),
      /* An empty list says so once (NO PRIORITY), not again at the foot. */
      cmd.priority && cmd.priority.by || (rights.direct && items.length > 1) ? K.row(cmd.priority && cmd.priority.by ? K.L('SET BY ' + nameOf(cmd.priority.by), 'hint') : null, K.sp(), rights.direct && items.length > 1 ? [revert, save] : null) : null);
  }

  /* ── Found a guild ───────────────────────────────────────────────────── */
  const POLICY = [['application', 'BY REQUEST'], ['invite', 'INVITE ONLY'], ['stake', 'BY STAKE'], ['open', 'OPEN']];
  const STEP_MOD = { done: 'solid', running: 'warning', failed: 'destructive', pending: 'default', skipped: 'default' };
  /* #guild/command/found: a plan under way shows its acts; with none, Your guilds with the FOUND ticket over it (G8). */
  function found(ctx, R) {
    let off = null, opened = false;
    ctx.cleanup(() => { if (off) off(); });
    const ev = window.__TAURI__ && window.__TAURI__.event;
    if (ev && ev.listen) ev.listen('guild-founding', () => { if (ctx.alive()) ctx.refresh(); }).then(f => { if (ctx.alive()) off = f; else f(); }, () => {});
    ctx.load(async () => {
      const plan = await S.foundPlan();
      return { plan, yours: plan && plan.state ? null : await foundersRead(R) };
    }, d => {
      const st = d.plan && d.plan.state;
      if (!st) {
        if (!opened) { opened = true; setTimeout(() => { if (ctx.alive()) foundTicket(ctx, true); }, 0); }
        return foundersDraw(ctx, R, d.yours);
      }
      const steps = st.steps || [], failed = steps.find(s => s.status === 'failed'), done = steps.length && steps.every(s => s.status === 'done' || s.status === 'skipped');
      const start = o => confirm(ctx, o);
      return K.stack(K.row(K.back('YOUR GUILDS', '#guild/command/founders'), K.L('FOUNDING ' + K.up((st.choices && st.choices.name) || '')), K.B(d.plan.running ? 'RUNNING' : done ? 'DONE' : failed ? 'STOPPED' : 'WAITING', d.plan.running ? 'warning' : done ? 'solid' : failed ? 'destructive' : 'default')),
        K.grid('minmax(0, 1fr) 210px',
          K.table([['ACT', 46], ['STATE', 18], ['NOTE', 36]], steps.map(s => [K.up(s.label || s.id), K.B(K.up(s.status), STEP_MOD[s.status] || 'default'), K.el('span', 'el', s.error ? K.up(s.error) : s.tx || '')])),
          K.stack(K.sec('GUILD', K.kv('ID', GID.test(st.guild_id || '') ? K.link(st.guild_id, '#guild/' + st.guild_id) : 'NOT YET'), K.kv('REACTOR', st.reactor_id || '—'), K.kv('STATION', st.substation_id || '—'), K.kv('STARTED', K.ago(st.started_ms) + ' AGO')),
            !d.plan.running && !done ? stretch(K.btn('RESUME', 'primary', () => start({ title: 'Resume founding', verb: 'RESUME', rows: [['GUILD', K.up((st.choices && st.choices.name) || '—')], ['NEXT', K.up(((failed || steps.find(s => s.status === 'pending') || {}).label) || '—')]],
              sign: async () => { await S.foundPlanStart(); return { message: 'FOUNDING RESUMED' }; } }))) : null,
            !d.plan.running ? stretch(K.btn(done ? 'CLEAR' : 'ABANDON', done ? 'secondary' : 'destructive', () => start({ title: done ? 'Clear the plan' : 'Abandon founding', verb: done ? 'CLEAR' : 'ABANDON', tone: done ? null : 'destructive', rows: [['GUILD', K.up((st.choices && st.choices.name) || '—')]],
              sign: async () => { await S.foundPlanAbandon(); return { message: done ? 'CLEARED' : 'ABANDONED' }; } }))) : null)));
    }, 'READING THE FOUNDING PLAN');
  }

  /* AG (round 8, canvas Guild-Found): FOUND is one ticket, MsgGuildCreate and the acts after it (mcp/guild_founding.rs
     plan, route "existing" or "none": found → policy → name → picture). Who signs (an owner is refused: it cannot leave
     its guild), the guild it leaves, the reactor (a jailed validator is refused), the entry station (one you may connect
     players to), the guild server, the 2 α fee, what you keep, and the acts that follow with no fee. Every pick re-reads
     the backend's preview; the verb signs only a plan the backend passed. `here`: opened by #guild/command/found. */
  const ACCESS_WORD = { owner: 'YOURS', grant: 'BY GRANT', rank: 'BY RANK' };
  const POLICY_ACT = { join_minimum: 'STAKE', bypass_invite: 'INVITES', bypass_request: 'REQUESTS' };
  async function foundTicket(ctx, here) {
    const c = { name: '', tag: '', members: 5, policy: 'application', stake_ualpha: 0, founder: 'you', reactor: '', substation: 'none', hosting: 'none', endpoint: '', logo: '' };
    const [p0, held, acct, infs] = await Promise.all([settle(S.foundPlanPreview(Object.assign({}, c))), settle(S.heldGuilds()), settle(S.accountContext()), settle(S.infusions())]);
    if (!ctx.alive()) return false;
    const leave = () => { if (here) try { history.replaceState(history.state, '', '#guild/command/founders'); } catch (e) { /* the page stands */ } };
    if (p0.e) { await Shell.ticket({ title: 'Found a guild', rows: [], refused: words(p0.e) }); leave(); return false; }
    let pv = p0.v || {}, seq = 0, timer = null;
    const f0 = pv.founder || {}, me = acct.v || {}, pid = f0.player_id || me.player_id || null;
    if (GID.test(f0.owns || '')) c.founder = 'new';
    const home = GID.test(f0.guild_id || '') ? await settle(S.guildOverview(f0.guild_id)) : { v: null };
    if (!ctx.alive()) return false;
    if (home.v) learn(home.v.guild_id, home.v.name);
    const reactors = (pv.reactors || []).filter(r => r && /^3-\d{1,9}$/.test(r.id || ''));
    const live = reactors.filter(r => !r.jailed), jailed = reactors.filter(r => r.jailed);
    c.reactor = (pv.reactor && !pv.reactor.jailed && pv.reactor.id) || (live[0] && live[0].id) || '';
    const rName = r => K.up((r.moniker && String(r.moniker).trim()) || '') + (r.moniker ? ' ' : '') + r.id;
    const shown = [live.find(r => r.id === c.reactor)].concat(live.filter(r => r.id !== c.reactor)).filter(Boolean).slice(0, 4);
    const options = ((pv.substation && pv.substation.options) || []).filter(s => s && STN.test(s.id || ''));
    const usable = () => options.filter(s => s.access && s.access !== 'none' && !s.deleting && (c.founder !== 'new' || s.founder_ok)).slice(0, 4);
    const loaded = s => (Number(s.capacity_mw) > 0 ? Math.round(100 * Number(s.load_mw || 0) / Number(s.capacity_mw)) + '% LOADED' : 'NO POWER IN');
    const sWords = s => K.up(s.name || '') + (s.name ? ' ' : '') + s.id + ' · ' + (ACCESS_WORD[s.access] || K.up(s.access)) + ' · ' + loaded(s);
    { const mine = usable(); c.substation = (mine.find(s => s.access === 'owner') || mine[0] || {}).id || 'none'; }
    /* Who may sign: you (unless you own a guild) or a new founder made for it and funded by you; an owner, refused. */
    const owners = [];
    if (GID.test(f0.owns || '')) { learn(f0.owns); owners.push(label(pid, me.name) + ' · OWNS ' + K.up(guildWords(f0.owns))); }
    for (const h of (held.v && held.v.guilds) || []) { const sa = h.signs_as; if (sa && sa.kind === 'founder' && PID.test(sa.id || '') && GID.test(h.guild_id || '')) { learn(h.guild_id, h.name); owners.push(label(sa.id, sa.label) + ' · OWNS ' + K.up(guildWords(h.guild_id))); } }
    const accounts = (GID.test(f0.owns || '') ? [] : [['you', label(pid, me.name) + ' · ' + units(f0.vault_ualpha) + ' α']]).concat([['new', 'A NEW FOUNDER · FUNDED BY YOU']]);
    /* Readings the picks change, painted from each preview. */
    const leaves = fill(), fee = fill(), keep = fill(), moves = fill(), acts = fill(), checks = fill(), stationBox = fill(), stakeBox = fill();
    const stations = () => {
      const list = usable();
      if (c.substation !== 'none' && !list.some(s => s.id === c.substation)) c.substation = (list[0] || {}).id || 'none';
      put(stationBox, ...K.radios('gf-station', list.map(s => [s.id, sWords(s)]).concat([['none', 'NONE']]), c.substation, id => { c.substation = id; read(); }));
    };
    const stake = () => put(stakeBox, c.policy === 'stake' ? input('Stake to join', 'α TO JOIN', '', v => { try { c.stake_ualpha = v.trim() ? toBase(v) : 0; } catch (e) { c.stake_ualpha = 0; } read(); }) : null);
    const ours = new Map();
    for (const x of (infs.v && Array.isArray(infs.v.infusions) ? infs.v.infusions : [])) if (x && x.player_id === pid && /^3-\d{1,9}$/.test(x.destination_id || '') && Number(x.fuel_ualpha) > 0) ours.set(x.destination_id, (ours.get(x.destination_id) || 0) + Number(x.fuel_ualpha));
    function paint() {
      const f = pv.founder || {}, cost = pv.cost || {}, byNew = c.founder === 'new';
      put(leaves, byNew ? K.L('NONE · A NEW ACCOUNT' + (f.founder_new && f.founder_new.name ? ' · ' + K.up(f.founder_new.name) : '')) : GID.test(f.guild_id || '') ? K.tight(guildLine(f.guild_id), K.L('· RANK ' + (f.rank == null ? '—' : f.rank))) : K.L('NO GUILD'));
      put(fee, K.tight(alpha(cost.total_ualpha, 'primary'), K.L('OF'), alpha(f.vault_ualpha)), K.L('1 BURNED · 1 BACKS ITS TOKEN', 'hint'));
      if (byNew) put(keep, K.L('YOUR GUILD, RANK AND STATION'));
      else {
        const top = [...ours.entries()].sort((a, b) => b[1] - a[1])[0], direct = home.v && home.v.me && Array.isArray(home.v.me.direct_bits) ? home.v.me.direct_bits : [];
        const parts = [!f.moves && STN.test(f.substation_now || '') ? f.substation_now : null, top ? units(String(top[1])) + ' α IN ' + top[0] : null,
          direct.length && GID.test(f.guild_id || '') ? K.up(gname(f.guild_id) || f.guild_id) + ' ' + permWords(direct.join(' + ')) + ' BY NAME' : null].filter(Boolean);
        put(keep, K.L(parts.length ? parts.join(' · ') : '—'));
      }
      const where = c.substation === 'none' ? 'NO STATION' : c.substation;
      put(moves, K.L(byNew ? 'ONLY THE NEW FOUNDER · YOU STAY' : 'ONLY YOU' + (Number(f.replicants_stay) > 0 ? ' · ' + K.num(f.replicants_stay) + ' REPLICANTS STAY' : '') + (f.moves && STN.test(f.substation_now || '') ? ' · OFF ' + f.substation_now + ' TO ' + where : '')));
      /* What follows the founding, from the backend's own steps: each a guild act with no fee. */
      const after = [], steps = (pv.steps || []).map(s => s.id), at = steps.indexOf('found');
      for (const id of at < 0 ? [] : steps.slice(at + 1)) {
        if (id === 'policy') for (const a of (pv.policy && pv.policy.actions) || []) { if (POLICY_ACT[a.action]) after.push(POLICY_ACT[a.action]); }
        else if (id === 'name') after.push('NAME'); else if (id === 'pfp') after.push('PICTURE'); else if (id === 'controls') after.push('YOUR CONTROLS');
      }
      put(acts, K.L(after.length ? [...new Set(after)].join(' · ') : '—', 'hint'));
      put(checks, ...(pv.problems || []).slice(0, 3).map(p => K.alert(K.up(p), 'destructive')), ...(pv.warnings || []).slice(0, 2).map(p => K.L(K.up(p), 'warning')));
    }
    function read() {
      clearTimeout(timer);
      const mine = ++seq;
      put(checks, K.loading('READING'));
      timer = setTimeout(async () => {
        const x = await settle(S.foundPlanPreview(Object.assign({}, c)));
        if (mine !== seq || !ctx.alive()) return;
        if (x.e) { pv = Object.assign({}, pv, { ok: false }); put(checks, K.failed(x.e, read)); return; }
        pv = x.v || {}; paint();
      }, 150);
    }
    /* A picker takes the ticket's whole width, under its label (kit.css .ob-pick). */
    const wide = n => { n.classList.add('ob-pick'); return n; };
    const who = wide(K.col(...K.radios('gf-who', accounts, c.founder, id => { c.founder = id; stations(); read(); })));
    const rpick = shown.length ? wide(K.col(...K.radios('gf-reactor', shown.map(r => [r.id, rName(r) + ' · ' + (r.bonded ? 'LIVE' : 'NOT BONDED')]), c.reactor, id => { c.reactor = id; read(); }))) : K.L('NO REACTOR CAN TAKE A GUILD', 'destructive');
    const server = input('Guild server address', 'HTTPS://…/GUILD.JSON', '', v => { c.endpoint = v.trim(); c.hosting = c.endpoint ? 'self' : 'none'; read(); });
    const then = wide(K.col(input('Guild name', 'NAME', '', v => { c.name = v; read(); }), input('Picture address', 'PICTURE · HTTPS://…', '', v => { c.logo = v.trim(); read(); }),
      ...K.radios('gf-join', POLICY, c.policy, id => { c.policy = id; stake(); read(); }), stakeBox, acts));
    wide(stationBox); wide(checks);
    stations(); stake(); paint(); read();
    ctx.cleanup(() => clearTimeout(timer));
    const signed = await Shell.ticket({
      title: 'Found a guild', verb: 'FOUND · ' + units((pv.cost && pv.cost.founding_ualpha) || '2000000') + ' α', w: 440,
      rows: [['SIGNS AS', who], owners.length ? ['AN OWNER · REFUSED', owners.slice(0, 3).join(' · '), 'warning'] : null, ['IT LEAVES', leaves], ['IT BECOMES', 'OWNER · RANK 1 · EVERY RIGHT', 'primary'],
        ['REACTOR', rpick], jailed.length ? ['JAILED · REFUSED', jailed.slice(0, 3).map(rName).join(' · '), 'warning'] : null, ['ENTRY STATION', stationBox], ['GUILD SERVER', server],
        ['CHAIN FEE', fee], ['YOU KEEP', keep], ['WHO MOVES', moves], ['THEN · NO FEE', then], ['CHECKS', checks]],
      sign: async () => {
        clearTimeout(timer);
        const x = await S.foundPlanPreview(Object.assign({}, c));
        if (!x || x.ok !== true) throw Error(((x && x.problems) || []).join('; ') || 'The founding was not checked.');
        await S.foundPlanStart(Object.assign({}, c));
        return { message: 'FOUNDING STARTED' };
      },
    });
    if (!ctx.alive()) return signed;
    if (signed) { if (here) ctx.refresh(); else Shell.go('#guild/command/found'); } else leave();
    return signed;
  }

  /* ── The owner's levers ──────────────────────────────────────────────────
     Every setting the chain keeps for a guild, each behind the permission the chain itself checks
     (guild_admin.rs `lever`): a lever you may not pull is shown shut, with the state word. Each act is
     previewed by the backend and signed from the ticket. */
  const PANELS = [['identity', 'IDENTITY'], ['joining', 'JOINING'], ['money', 'MONEY'], ['owner', 'OWNER']];
  /* A typed amount to base units, zero allowed. */
  function toBaseZero(text) { return /^0*(\.0{1,6})?$/.test(String(text || '').trim()) && String(text || '').trim() ? 0 : toBase(text); }
  /* "5.25" per cent to the fraction the chain keeps: "0.0525". */
  function fraction(text) {
    const m = /^(\d{1,3})(?:\.(\d{1,16}))?$/.exec(String(text || '').trim().replace(/%$/, ''));
    if (!m) throw Error('Enter a percentage like 2.5');
    const e18 = BigInt(m[1]) * 10n ** 16n + BigInt((m[2] || '').padEnd(16, '0') || '0');
    if (e18 > E18) throw Error('A fee is at most 100%.');
    return e18 === E18 ? '1' : '0.' + e18.toString().padStart(18, '0').replace(/0+$/, '').padEnd(1, '0');
  }
  /* G2: who stayed on each station new members landed on, from the app's own join record (mcp_entry_stayed). A window
     the record does not cover yet says NOT YET RECORDED with the day recording began; nobody read is —, never 0%. */
  const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  const sinceDay = ms => { const d = new Date(Number(ms)); return Number(ms) > 0 && Number.isFinite(d.getTime()) ? d.getDate() + ' ' + MONTHS[d.getMonth()] : '—'; };
  const stayedPct = t => (t && t.pct != null && Number.isFinite(Number(t.pct)) ? Math.round(Number(t.pct)) + '%' : '—');
  const stayedWords = t => (t && t.pct != null ? stayedPct(t) + ' · ' + K.num(t.stayed) + ' OF ' + K.num(t.joined - (t.unread || 0)) : '—');
  const notRecorded = r => 'NOT YET RECORDED · SINCE ' + sinceDay(r && (r.from_ms || r.since_ms));
  /* The section under the entry picker; `held.v` keeps the reading for the ticket. */
  function staySection(ctx, g, cands, held) {
    const box = K.col(), G = window.ConsoleGrid, sec = K.sec('WHO STAYED · 7 D', box);
    sec.dataset.stayed = '1';
    const title = id => { const s = cands.find(x => x.id === id); return K.up((s && G ? G.stationTitle(s) : s && s.name) || '') ; };
    const draw = r => {
      if (!r || !Array.isArray(r.stations)) return [K.empty('NOT READ')];
      if (!r.covered || !r.covered.d7) return [K.kv('STAYED 7 D', notRecorded(r), 'hint')];
      const by = new Map(r.stations.filter(x => x && STN.test(x.station || '')).map(x => [x.station, x]));
      const ids = [...cands.map(x => x.id), ...r.stations.filter(x => x && x.d7 && x.d7.joined > 0).map(x => x.station)].filter((id, i, a) => STN.test(id || '') && a.indexOf(id) === i).slice(0, 8);
      const rows = ids.map(id => { const x = by.get(id), t = x && x.d7, nm = title(id);
        return [K.L((nm ? nm + ' ' : '') + id + (id === r.entry_substation_id ? ' · NOW' : ''), id === r.entry_substation_id ? 'primary' : ''), t ? K.num(t.joined) : '—', K.L(stayedPct(t), t && t.pct != null && t.pct < 50 ? 'warning' : '')]; });
      const un = r.unplaced && r.unplaced.d7;
      return [rows.length ? K.table([['WHERE THEY LAND', 52], ['JOINED', 22], ['STAYED', 26]], rows, { label: 'Who stayed on each station, last 7 days' }) : K.empty('NOBODY JOINED'),
        un ? K.kv('NOT PLACED', K.num(un), 'hint') : null].filter(Boolean);
    };
    box.append(K.loading('READING WHO STAYED'));
    const read = () => settle(S.entryStayed(g.guild_id)).then(({ v, e }) => {
      if (!ctx.alive()) return;
      held.v = e ? null : v;
      if (e) K.put(box, K.failed(words(e), () => { K.put(box, K.loading('READING WHO STAYED')); read(); }, true));
      else K.put(box, ...draw(v));
    });
    read();
    return sec;
  }
  /* The ticket's rows: who stayed where they would land, and where they land now. */
  function stayRows(held, station, now) {
    const r = held.v;
    if (!r || !Array.isArray(r.stations)) return [['WHO STAYED', 'NOT READ', 'hint']];
    if (!r.covered || !r.covered.d7) return [['WHO STAYED', notRecorded(r), 'hint']];
    const at = id => r.stations.find(x => x && x.station === id);
    const there = at(station), was = STN.test(now || '') && now !== station ? at(now) : null;
    return [['STAYED THERE · 7 D', stayedWords(there && there.d7)], r.covered.d14 ? ['STAYED THERE · 14 D', stayedWords(there && there.d14)] : null,
      was ? ['STAYED ON ' + now + ' · 7 D', stayedWords(was.d7)] : null].filter(Boolean);
  }
  /* C3: MOVE ENTRY in place (Command ▸ FROM YOU): where new members land, picked from the guild's stations by load, the
     backend's preview read for the pick (each member's share before and after, its refusal), who stayed there, signed here. */
  function entryCands(g, rows) {
    const mine = new Set([g.guild_id, meOf(g), g.founder && g.founder.id].filter(Boolean));
    return (rows || []).filter(s => s && STN.test(s.id || '') && (mine.has(s.owner) || (s.entry_of || []).some(e => e && e.id === g.guild_id)));
  }
  async function moveEntryTicket(ctx, g, rows) {
    const G = window.ConsoleGrid, now = g.entry_substation_id, title = s => K.up((G ? G.stationTitle(s) : s.name) || s.id);
    const pct = s => (G && G.loadPct(s) != null ? G.loadPct(s) : null), loadWord = s => (pct(s) == null ? '—' : Math.round(pct(s)) + '%');
    const cands = entryCands(g, rows).filter(s => s.id !== now).sort((a, b) => (pct(a) == null ? 1e9 : pct(a)) - (pct(b) == null ? 1e9 : pct(b))).slice(0, 5);
    const here = (rows || []).find(s => s && s.id === now) || null;
    if (!cands.length) return Shell.ticket({ title: 'Move entry', rows: [['NOW', here ? title(here) + ' · ' + loadWord(here) : now || '—']], refused: 'NO OTHER STATION OF THE GUILD' });
    let pick = cands[0].id, pv = null, turn = 0;
    const held = { v: null }, lines = K.col();
    const read = async () => {
      const mine = ++turn; pv = null;
      K.put(lines, K.loading('READING PREVIEW'));
      const x = await settle(S.guildPreview(g.guild_id, 'entry_substation', { substation: pick }, g.signer || null));
      if (mine !== turn || !ctx.alive()) return;
      pv = x.v || null;
      const im = pv && pv.impact, out = [];
      if (im && im.share_now_mw != null) out.push(K.kv('EACH MEMBER', powerShift(im.share_now_mw, im.share_after_mw)));
      for (const [k, v] of stayRows(held, pick, now)) out.push(K.kv(k, v));
      if (x.e) out.push(K.alert(K.up(words(x.e)), 'destructive'));
      else if (pv && pv.ok !== true) out.push(K.alert(K.up((pv.problems || []).join('; ') || 'Refused.'), 'destructive'));
      K.put(lines, ...out);
    };
    const picker = K.col(...K.radios('gm-entry', cands.map(s => [s.id, title(s) + ' · ' + loadWord(s) + (s.share_mw == null ? '' : ' · ' + K.up(K.watts(s.share_mw).textContent) + ' EACH')]), pick, id => { pick = id; read(); }));
    settle(S.entryStayed(g.guild_id)).then(({ v }) => { if (ctx.alive()) { held.v = v || null; read(); } });
    const signed = await Shell.ticket({
      title: 'Move entry', verb: 'MOVE ENTRY', w: 340,
      rows: [['GUILD', guildLine(g.guild_id)], ['NOW', here ? title(here) + ' · ' + loadWord(here) + ' FULL' : now || '—', 'warning'], ['TO', picker], ['THEN', lines]],
      sign: async () => {
        if (!pv || pv.ok !== true) throw Error((pv && (pv.problems || []).join('; ')) || 'The move was not checked.');
        const r = await S.guildApply({ guildId: g.guild_id, operator: g.operator || meOf(g), action: 'entry_substation', args: { substation: pick }, preview: pv, signer: g.signer || null });
        return { message: r && r.tx && r.tx !== '(pending)' ? 'SENT · ' + String(r.tx).slice(0, 12) : 'SENT · CONFIRMATION PENDING' };
      },
    });
    if (signed && ctx.alive()) ctx.refresh();
    return signed;
  }
  /* AG (round 8, canvas Guild-SettingsSign / -JoiningSign / -MoneySign): a SET on a Settings tab opens ONE ticket in
     place over that tab, naming every change made on it and WHO IT HITS, from the guild as read. Each change is
     previewed by the backend (its refusal said on its own row); SAVE n signs them in turn. `c`: {action, args, label,
     to, hit, rows: [[k, v, tone]] | pv => rows}. */
  const SKIP_PICK = [['closed', 'CLOSED'], ['permissioned', 'BY RIGHT'], ['member', 'MEMBERS']];
  const SKIP_WORD = { closed: 'CLOSED', permissioned: 'BY RIGHT', member: 'ANY MEMBER' };
  const NEEDS_BIT = { name: 'update', pfp: 'update', endpoint: 'endpoint', join_minimum: 'join rules', bypass_invite: 'join rules', bypass_request: 'join rules' };
  /* How the signer holds the rights the changes need: OWNER, or ADMIN / each right BY NAME or BY RANK. */
  function signsWords(g, changes) {
    const who = g.founder ? K.up(g.founder.label || g.founder.id) : 'YOU', n = changes.length + (changes.length === 1 ? ' ACT' : ' ACTS');
    if (g.me && g.me.owner) return who + ' · OWNER · ' + n;
    const direct = (g.me && g.me.direct_bits) || [], ranked = (g.me && g.me.rank_bits) || [];
    const how = [...new Set(changes.map(c => { const b = NEEDS_BIT[c.action] || 'admin'; return direct.includes(b) ? (b === 'admin' ? 'ADMIN BY NAME' : 'BY NAME') : ranked.includes(b) ? 'BY RANK' : null; }).filter(Boolean))];
    return [who].concat(how.length ? [how.join(' + ')] : [], [n]).join(' · ');
  }
  /* The value a change sets, and under it who it reaches. */
  const hitCell = (to, hit) => { const v = to && to.nodeType ? to : K.L(K.up(to == null ? '—' : String(to)), 'primary'); return hit ? K.col(v, K.L(K.up(hit), 'hint')) : v; };
  async function saveTicket(ctx, slot, g, tab, changes, after) {
    put(slot, K.loading('READING PREVIEW'));
    const pvs = await Promise.all(changes.map(c => settle(S.guildPreview(g.guild_id, c.action, c.args, g.signer || null))));
    if (!ctx.alive()) return false;
    put(slot);
    const rows = [['CHANGE', 'WHO IT HITS', 'hint']], ok = [];
    changes.forEach((c, i) => {
      const pv = pvs[i].v, bad = pvs[i].e ? words(pvs[i].e) : pv && pv.ok === true ? null : ((pv && pv.problems) || []).join('; ') || 'Refused.';
      if (!bad) ok.push([c, pv]);
      rows.push([c.label, hitCell(c.to, c.hit), 'primary'], ...((typeof c.rows === 'function' ? c.rows(pv) : c.rows) || []), bad ? ['REFUSED', K.up(bad), 'destructive'] : null);
    });
    rows.push(...(typeof after === 'function' ? after(changes) : after || []), ['COST', 'NONE'], ['SIGNS', signsWords(g, changes)]);
    const warnings = [...new Set(pvs.flatMap(x => (x.v && x.v.warnings) || []))];
    const n = changes.length, signed = await Shell.ticket({
      title: 'Save ' + tab + ' · ' + n + (n === 1 ? ' change' : ' changes'), verb: 'SAVE ' + ok.length, w: 480, rows: rows.filter(Boolean),
      note: warnings.join(' · ') || null, refused: ok.length ? null : n === 1 ? K.up(rows.find(r => r && r[0] === 'REFUSED')[1]) : 'NONE OF THESE CAN BE SIGNED',
      sign: async () => {
        const done = [], refused = [];
        for (const [c, pv] of ok) {
          try {
            const r = await S.guildApply({ guildId: g.guild_id, operator: g.operator || meOf(g), action: c.action, args: c.args, preview: pv, signer: g.signer || null });
            done.push(r && r.tx && r.tx !== '(pending)' ? String(r.tx).slice(0, 12) : 'PENDING');
          } catch (e) { refused.push(K.up(String(c.label).replace(/ · .*$/, '')) + ': ' + words(e)); }
        }
        if (!done.length) throw Error(refused.join(' · ') || 'Refused.');
        return { message: (done.length === 1 ? 'SENT · ' + (done[0] === 'PENDING' ? 'CONFIRMATION PENDING' : done[0]) : 'SAVED ' + done.length) + (refused.length ? ' · REFUSED ' + refused.join(' · ') : '') };
      },
    });
    if (signed && ctx.alive()) ctx.refresh();
    return signed;
  }
  /* Rank-sale arithmetic (G8): the nth step costs base + (n−1)·step, so going from rank `from` to `to` costs the sum. */
  function rankPrice(from, to, base, step) {
    const n = BigInt(Math.max(0, Number(from) - Number(to)));
    try { return n * BigInt(base || 0) + BigInt(step || 0) * n * (n - 1n) / 2n; } catch (e) { return null; }
  }
  /* The rights a member at `rank` holds by rank on the guild, in the app's words. */
  const rightsAt = (g, rank) => { const l = [...new Set((g.rank_grants || []).filter(r => Number(r.rank) >= Number(rank)).flatMap(r => r.labels || []))]; return l.length ? permWords(l.join(' + ')) : null; };
  const fileOf = u => { const s = String(u || '').split('?')[0].split('/').filter(Boolean); return s.length ? s[s.length - 1] : '—'; };
  const shortUrl = u => { const m = /^[a-z]+:\/\/[^/]+(\/.*)?$/i.exec(String(u || '')); return u ? '…' + ((m && m[1]) || '/') : '—'; };
  /* An address in its own case, shown whole. */
  const addressNode = v => { const n = K.T(v || '—'); n.style.textTransform = 'none'; n.style.overflowWrap = 'anywhere'; n.style.minWidth = '0'; n.title = v || ''; n.dataset.address = '1'; return n; };
  const firstNames = list => { const n = list.map(x => K.up(Shell.named(x.name, x.player_id) || x.player_id)); return n.slice(0, 2).join(' AND ') + (n.length > 2 ? ' +' + (n.length - 2) : ''); };

  function settings(ctx, R) {
    /* Grants grew into a page of its own. */
    if (R.rest[1] === 'grants') { Shell.go(scope('access', R, 'names')); return; }
    const panel = PANELS.some(p => p[0] === R.rest[1]) ? R.rest[1] : 'identity';
    ctx.load(async () => {
      const g = await readGuild(R.gid), gid = g.guild_id, joining = panel === 'joining', money = panel === 'money';
      const [stations, roster, grid, reactors, membership, banks, holders] = await Promise.all([joining || money ? settle(S.energySubstations()) : { v: null }, panel === 'owner' || joining ? settle(S.guildMembers(gid)) : { v: null }, joining ? settle(S.gridStations()) : { v: null },
        joining || money ? settle(S.infusions()) : { v: null }, joining ? settle(S.guildMembership(gid)) : { v: null }, joining || money ? directory() : { v: null }, money ? settle(S.tokenHolders(gid)) : { v: null }]);
      if (panel === 'identity') await directory();
      const goes = panel === 'owner' && ownsIt(g) ? await settle(S.ownerGoes(g.guild_id)) : { v: null };
      const ros = roster.v && roster.v.guild_id === gid ? roster.v : null;
      return { g, goes, grid, reactors, membership, banks, holders, roster: ros, rosterError: roster.e || null, stations, nm: names(ros) };
    }, d => {
      const g = d.g, back = scope('command', R), slot = K.col(), nameOf = id => playerName(d, id);
      const role = g.founder && ownsIt(g) ? 'OWN' : g.me && g.me.owner ? 'OWNER' : g.me && g.me.admin ? 'ADMIN' : g.me && g.me.member ? 'MEMBER' : 'VISITOR';
      const top = guildSwitch(R, g, [K.back('COMMAND', R.gid ? '#guild/' + g.guild_id : back), K.L('SETTINGS')], K.B(role, role === 'VISITOR' ? 'warning' : 'solid'));
      const tabs = K.chips(...PANELS.map(([id, text]) => chip(text, id === panel, '#guild/command/settings/' + (R.gid ? g.guild_id + '/' : '') + id)));
      /* The tab's changes, read from its fields: a bad entry is refused in place by its own name. `collect(pressed)`
         answers the changes; with none, the pressed field's own refusal. */
      let collect = () => [], after = null, tabWord = K.up(panel);
      const open = async (action, empty) => {
        let changes;
        try { changes = await collect(); } catch (e) { put(slot, K.alert(K.up(words(e)), 'warning')); return; }
        if (!ctx.alive()) return;
        if (!changes.length) { put(slot, K.alert(K.up(empty || 'Nothing changed.'), 'warning')); return; }
        put(slot);
        saveTicket(ctx, slot, g, tabWord, changes, after);
      };
      /* A lever's SET: shut with its state word when the chain would refuse you; pressed, it opens the tab's ticket. */
      const set = (action, title, empty) => gated(g, action, K.name(K.btn('SET', 'secondary', () => open(action, empty)), 'Set: ' + title));
      const lever = a => can(g, a).ok;
      const bank = ((d.banks && d.banks.v && d.banks.v.banks) || []).find(b => b && b.guild_id === g.guild_id) || null;
      const TOKEN = K.up((bank && (bank.token_name || bank.tag)) || 'TOKENS');
      const rid = /^3-\d{1,9}$/.test(g.primary_reactor_id || '') ? g.primary_reactor_id : null;
      const rxs = d.reactors && d.reactors.v && Array.isArray(d.reactors.v.reactors) ? d.reactors.v.reactors.filter(x => x && /^3-\d{1,9}$/.test(x.id || '')) : [];
      const rxName = id => { const x = rxs.find(r => r.id === id), m = x && typeof x.moniker === 'string' && x.moniker.trim() ? K.up(x.moniker.trim()) : null; return m ? m + ' ' + id : id || '—'; };
      let body;

      if (panel === 'identity') {
        let name = '', pfp = '', endpoint = '';
        const chain = typeof g.chain_name === 'string' ? g.chain_name.trim() : '';
        tabWord = 'IDENTITY';
        collect = async () => {
          const out = [], n = name.trim(), p = pfp.trim(), e = endpoint.trim();
          if (n && lever('name')) {
            if (n.length < 3 || n.length > 20) throw Error('A name is 3 to 20 characters.');
            if (n === chain) throw Error('That is the name now.');
            const held = [...NAMES].find(([id, x]) => id !== g.guild_id && x.trim().toLowerCase() === n.toLowerCase());
            out.push({ action: 'name', args: { name: n }, label: 'NAME · ' + (chain ? K.up(chain) : '—') + ' →', to: nameNode(n, 'primary'), hit: 'EVERY ROSTER, MAP, CHAT LINE · MEMBERS AND RIVALS',
              rows: pv => [['IS IT FREE', held || (pv && /taken/i.test((pv.problems || []).join(' '))) ? 'NO · ' + K.up(held ? guildWords(held[0]) : 'ANOTHER GUILD') + ' HOLDS IT' : 'YES · NO GUILD HOLDS IT', held ? 'destructive' : null],
                chain ? ['OLD NAME', K.up(chain) + ' IS RELEASED · ANY GUILD MAY TAKE IT'] : null] });
          }
          if (p && lever('pfp')) {
            if (!/^https?:\/\/\S+$/.test(p)) throw Error('Enter the picture address.');
            if (p === g.pfp) throw Error('That is the picture now.');
            out.push({ action: 'pfp', args: { pfp: p }, label: 'PICTURE · ' + (g.pfp ? K.up(fileOf(g.pfp)) : 'NONE') + ' →', to: addressNode(fileOf(p)), hit: 'EVERY GUILD CARD, THE MAP, CHAT' });
          }
          if (e && lever('endpoint')) {
            if (!/^https?:\/\/\S+$/.test(e)) throw Error('Enter the address of the guild server.');
            if (e === g.endpoint) throw Error('That is the guild server now.');
            /* Whether the new server answers, and how fast: the directory's own check (terminal_found_check_endpoint). */
            put(slot, K.loading('ASKING THE NEW SERVER'));
            const t0 = Date.now(), x = await settle(S.checkGuildEndpoint(g.guild_id, e)), secs = ((Date.now() - t0) / 1000).toFixed(1);
            const answer = x.e ? ['NEW SERVER', 'NOT CHECKED · ' + K.up(words(x.e)), 'warning'] : x.v && x.v.ok === true ? ['NEW SERVER', 'ANSWERS · ' + secs + ' S'] : ['NEW SERVER', 'DOES NOT ANSWER · ' + K.up((x.v && x.v.why) || 'NO GUILD FILE'), 'destructive'];
            out.push({ action: 'endpoint', args: { endpoint: e }, label: 'GUILD SERVER · ' + shortUrl(g.endpoint) + ' →', to: addressNode(shortUrl(e)),
              hit: (g.member_count != null ? K.num(g.member_count) + ' MEMBERS\' APPS' : 'EVERY MEMBER\'S APP') + ' · SIGN-IN, CHAT, JOIN CODES', rows: [answer] });
          }
          return out;
        };
        /* The chain raises a moderation event when anyone but the owner changes the name or picture (ugc_events.go). */
        after = changes => (!(g.me && g.me.owner) && changes.some(c => c.action === 'name' || c.action === 'pfp')
          ? [['MODERATION SEES', changes.filter(c => c.action === 'name' || c.action === 'pfp').map(c => (c.action === 'name' ? 'NAME' : 'PICTURE')).join(' AND ') + ' · YOU ARE NOT THE OWNER', 'warning']] : []);
        body = K.grid(3,
          K.sec('NAME', K.kv('ON CHAIN', chain ? nameNode(chain) : '—'), input('New guild name', 'NAME', '', v => { name = v; }), K.row(K.sp(), set('name', 'Name', 'Enter a name.'))),
          K.sec('PICTURE', K.tight(K.L('NOW', 'hint'), K.sp(), addressNode(g.pfp)), input('New picture address', 'HTTPS://…', '', v => { pfp = v; }), K.row(K.sp(), set('pfp', 'Picture', 'Enter the picture address.'))),
          K.sec('GUILD SERVER', K.tight(K.L('NOW', 'hint'), K.sp(), addressNode(g.endpoint)), input('New guild server address', 'HTTPS://…/GUILD.JSON', '', v => { endpoint = v; }), K.row(K.sp(), set('endpoint', 'Guild server', 'Enter the address of the guild server.'))));
      } else if (panel === 'joining') {
        let stake = '', never = false, req = g.bypass_by_request, inv = g.bypass_by_invite, rank = Number(g.entry_rank) || 101, station = '';
        const entryNow = Number(g.entry_rank) || 101, sale = g.rank_sale || {}, best = Number(sale.minimum_rank) || 0, ms = d.membership && d.membership.v && d.membership.v.guild_id === g.guild_id ? d.membership.v : null;
        const members = (d.roster && d.roster.members) || null, owned = ((d.stations.v && d.stations.v.substations) || []).filter(x => x && x.owner === g.guild_id && STN.test(x.id || ''));
        const minWords = v => (v == null || v === '' ? '—' : String(v) === U64MAX ? 'NEVER' : String(v) === '0' ? 'NONE' : units(String(v)) + ' α');
        tabWord = 'JOINING';
        /* Who may admit or invite at "by right": members whose rank carries Membership, and holders by name. */
        const memberRank = Math.max(0, ...(g.rank_grants || []).filter(r => (r.labels || []).includes('membership')).map(r => Number(r.rank) || 0));
        const byName = (g.grants || []).filter(x => x && PID.test(x.player_id || '') && (x.owner || (x.labels || []).includes('membership')));
        const inRoster = id => !!members && members.some(m => m && m.player_id === id);
        const holders = members ? members.filter(m => m && ((memberRank && m.rank != null && Number(m.rank) <= memberRank) || byName.some(x => x.player_id === m.player_id))).length : null;
        const levelRows = (kind, now, next) => {
          const pending = ms ? (kind === 'invite' ? ms.invites : ms.requests) || [] : null, out = [];
          let hit;
          if (next === 'closed') hit = kind === 'invite' ? 'NOBODY MAY INVITE' : 'NONE MAY ASK · ' + (pending == null ? 'REQUESTS NOT READ' : pending.length ? firstNames(pending) + ' STRANDED' : 'NO REQUEST WAITS');
          else if (next === 'member') hit = 'EVERY MEMBER MAY' + (g.member_count != null ? ' · ' + K.num(g.member_count) : '');
          else {
            const keepWord = memberRank ? span(memberRank) + ' KEEP IT' : 'BY NAME ONLY';
            hit = now === 'member' && holders != null && g.member_count != null ? K.num(Math.max(0, g.member_count - holders)) + ' STOP · ' + keepWord : memberRank ? span(memberRank) + ' AND BY NAME' : 'BY NAME ONLY';
            const outside = byName.filter(x => !x.owner && members && !inRoster(x.player_id));
            if (outside.length) out.push(['STILL MAY, BY NAME', firstNames(outside.map(x => ({ player_id: x.player_id, name: g.names && g.names[x.player_id] }))) + ' · NOT A MEMBER', 'warning']);
          }
          if (kind === 'invite' && pending && pending.length) out.push(['SENT ALREADY', firstNames(pending) + (pending.length === 1 ? '\'S INVITATION STANDS' : ' · THEIR INVITATIONS STAND')]);
          if (kind === 'request' && next !== 'closed' && pending && pending.length) out.push(['ASKED ALREADY', pending.length + ' WAIT · RE-CHECKED ON ADMIT']);
          return { hit, rows: out };
        };
        const tokenPrice = (from, to) => { const p = rankPrice(from, to, sale.base_price, sale.step_increase); return p == null ? '—' : units(p.toString()); };
        collect = () => {
          const out = [];
          if ((never || stake.trim()) && lever('join_minimum')) {
            const n = never ? U64MAX : toBaseZero(stake);
            if (String(n) === String(g.join_minimum)) throw Error('That is the stake now.');
            const skip = [inv !== 'closed' ? 'INVITED' : null, req !== 'closed' ? 'ADMITTED' : null].filter(Boolean);
            out.push({ action: 'join_minimum', args: { amount: n }, label: 'STAKE TO JOIN · ' + minWords(g.join_minimum) + ' →', to: never ? 'NEVER' : n ? alpha(n, 'primary', { exact: true }) : 'NONE',
              hit: never ? 'NOBODY JOINS DIRECTLY' : !n ? 'ANYONE JOINS DIRECTLY' : 'DIRECT JOINS · ' + (skip.length ? skip.join(', ') + ' SKIP IT' : 'NOBODY SKIPS IT'),
              rows: n && !never ? [['THEIR STAKE MOVES TO', (rid ? rxName(rid) : '—') + ' · THE PRIMARY']] : [] });
          }
          if (inv !== g.bypass_by_invite && lever('bypass_invite')) { const l = levelRows('invite', g.bypass_by_invite, inv); out.push({ action: 'bypass_invite', args: { level: inv }, label: 'WHO MAY INVITE · ' + (SKIP_WORD[g.bypass_by_invite] || '—') + ' →', to: SKIP_WORD[inv], hit: l.hit, rows: l.rows }); }
          if (req !== g.bypass_by_request && lever('bypass_request')) { const l = levelRows('request', g.bypass_by_request, req); out.push({ action: 'bypass_request', args: { level: req }, label: 'WHO MAY ADMIT · ' + (SKIP_WORD[g.bypass_by_request] || '—') + ' →', to: SKIP_WORD[req], hit: l.hit, rows: l.rows }); }
          if (rank !== entryNow && lever('entry_rank')) {
            if (best && rank < best) throw Error('The best rank sold is ' + best + ': the entry rank cannot be better.');
            const gives = rightsAt(g, rank), rows = [];
            if (members) {
              const lo = Math.min(rank, entryNow), hi = Math.max(rank, entryNow), n = members.filter(m => m && m.rank != null && Number(m.rank) > lo && Number(m.rank) <= hi).length;
              rows.push(rank < entryNow ? ['MEMBERS AT ' + (rank + 1) + '–' + entryNow, K.num(n) + ' KEEP THEIR RANK · NEWCOMERS OUTRANK THEM'] : ['MEMBERS AT ' + (entryNow + 1) + '–' + rank, K.num(n) + ' KEEP THEIR RANK · NEWCOMERS LAND UNDER THEM']);
            }
            if (best) rows.push(['RANK ' + best + ', BOUGHT', tokenPrice(entryNow, best) + ' → ' + tokenPrice(rank, best) + ' ' + TOKEN]);
            out.push({ action: 'entry_rank', args: { rank }, label: 'ENTRY RANK · ' + entryNow + ' →', to: String(rank), hit: 'JOINERS LAND AT ' + rank + ' · ' + (gives ? 'MAY ' + gives : 'NO RIGHT AT ' + rank), rows });
          }
          return out;
        };
        const stake0 = K.sec('STAKE TO JOIN', K.kv('NOW', minimumNode(g.join_minimum)), input('Alpha infused to join', '0', '', v => { stake = v; never = false; }),
          K.row(lever('join_minimum') ? K.link('NEVER', () => { never = true; open('join_minimum'); }) : null, K.sp(), set('join_minimum', 'Stake to join', 'Enter the stake.')),
          K.kv('FROM', 'INFUSIONS'), K.kv('MOVED', rid ? 'TO ' + rxName(rid) : '—'));
        const byInv = K.col(K.L('INVITED · WHO MAY INVITE', 'hint'), ...K.radios('gs-inv', SKIP_PICK, inv, id => { inv = id; }), K.row(K.sp(), set('bypass_invite', 'Who may invite', 'Pick who may invite.')));
        const byReq = K.col(K.L('ASKED · WHO MAY ADMIT', 'hint'), ...K.radios('gs-req', SKIP_PICK, req, id => { req = id; }), K.row(K.sp(), set('bypass_request', 'Who may admit', 'Pick who may admit.')));
        const skipSec = K.sec('WHO SKIPS THE STAKE', K.grid(2, byInv, byReq)); skipSec.classList.add('sx-flush');
        /* C: the entry rank is never better than your own (msg_server_guild_update_entry_rank.go); the owner has no floor. */
        const floor = ownsIt(g) || !(g.me && g.me.rank != null) ? 1 : Number(g.me.rank);
        rank = Math.max(rank, floor);
        const G = window.ConsoleGrid, gridAll = d.grid && d.grid.v && Array.isArray(d.grid.v.stations) ? d.grid.v.stations : [];
        const cands = entryCands(g, gridAll).slice(0, 6);
        const stayHeld = { v: null };
        const pickWords = s => K.up((G ? G.stationTitle(s) : s.name) || s.id) + ' ' + s.id + ' · ' + (G && G.loadPct(s) != null ? Math.round(G.loadPct(s)) + '%' : '—') + ' · ' + (s.connections == null ? '—' : K.num(s.connections)) + ' ON · ' + (s.share_mw == null ? '—' : K.up(K.watts(s.share_mw).textContent)) + ' EACH';
        const entry = K.sec('NEW MEMBERS', K.kv('JOIN AT', g.entry_rank == null ? '—' : String(g.entry_rank), 'primary'), floor > 1 ? K.kv('FLOOR', floor + ' · YOURS', 'hint') : null,
          K.row(K.step(rank, 'Entry rank', v => { rank = Number(v) || rank; }, floor, 101), K.sp(), set('entry_rank', 'Entry rank', 'Pick the entry rank.')));
        /* Where new members land: its own act and ticket (MOVE ENTRY), with who stayed where they would land. */
        const setStation = gated(g, 'entry_substation', K.name(K.btn('SET', 'secondary', () => {
          if (!STN.test(station)) { put(slot, K.alert('ENTER A STATION ID LIKE 4-1.', 'warning')); return; }
          put(slot);
          guildAct(ctx, slot, { g, action: 'entry_substation', args: { substation: station }, title: 'Entry station', verb: 'SET', rows: [['ENTRY STATION', (g.entry_substation_id || '—') + ' → ' + station, 'primary'], ...stayRows(stayHeld, station, g.entry_substation_id)] });
        }), 'Set: Entry station'));
        const land = K.sec('WHERE NEW MEMBERS LAND', K.kv('ENTRY STATION', STN.test(g.entry_substation_id || '') ? stationLink(g.entry_substation_id) : '—'),
          cands.length ? K.radios('gs-station', cands.map(s => [s.id, pickWords(s) + (s.id === g.entry_substation_id ? ' · NOW' : '')]), '', id => { station = id; })
            : owned.length ? K.radios('gs-station', owned.slice(0, 5).map(x => [x.id, K.up(x.name || x.id) + (x.name ? ' ' + x.id : '')]), '', id => { station = id; }) : null,
          input('Entry station', 'STATION ID', '', v => { station = v.trim(); }), K.row(K.sp(), setStation));
        body = K.grid(2, K.stack(stake0, skipSec, entry), K.stack(land, staySection(ctx, g, cands, stayHeld)));
      } else if (panel === 'money') {
        let fin = '', fout = '', base = '', step = '', reactor = rid;
        const sale = g.rank_sale || {}, nowBest = Number(sale.minimum_rank) || 0, nowJoin = !!sale.join_enabled, entryNow = Number(g.entry_rank) || 101;
        let best = nowBest, join = nowJoin;
        tabWord = 'MONEY';
        const feeArg = text => { const f = fraction(text); if (rateE18(f) >= E18) throw Error('A fee must be below 100%.'); return f; };
        const tok = v => (v == null ? '—' : units(v.toString()));
        const stationName = id => { const s = ((d.stations && d.stations.v && d.stations.v.substations) || []).find(x => x && x.id === id); return s && s.name ? K.up(s.name) + ' ' + id : id || '—'; };
        collect = () => {
          const out = [];
          if (fin.trim() && lever('convert_in_fee')) {
            const f = feeArg(fin);
            if (rateE18(f) === rateE18(g.convert_in_fee)) throw Error('Fee in is ' + pct(g.convert_in_fee) + ' now.');
            const a = convertMath(bank, g.convert_in_fee, 1000000), b = convertMath(bank, f, 1000000);
            out.push({ action: 'convert_in_fee', args: { fee: f }, label: 'FEE IN · ' + pct(g.convert_in_fee) + ' →', to: pct(f), hit: a && b ? '1 α BUYS ' + tok(a.tokens) + ' → ' + tok(b.tokens) + ' ' + TOKEN : 'NO BANK RATE YET' });
          }
          if (fout.trim() && lever('convert_out_fee')) {
            const f = feeArg(fout);
            if (rateE18(f) === rateE18(g.convert_out_fee)) throw Error('Fee out is ' + pct(g.convert_out_fee) + ' now.');
            const a = redeemMath(bank, g.convert_out_fee, 1000000000), b = redeemMath(bank, f, 1000000000), h = d.holders && d.holders.v && Array.isArray(d.holders.v.holders) ? d.holders.v.holders : null;
            const mem = h ? h.filter(x => x && x.kind === 'player' && x.member === true && /^\d+$/.test(String(x.amount || ''))).sort((x, y) => (BigInt(y.amount) > BigInt(x.amount) ? 1 : -1)) : null;
            const sum = mem ? mem.reduce((s, x) => s + BigInt(x.amount), 0n) : null;
            out.push({ action: 'convert_out_fee', args: { fee: f }, label: 'FEE OUT · ' + pct(g.convert_out_fee) + ' →', to: pct(f), hit: a && b ? '1,000 REDEEMED · ' + tok(a.net) + ' α → ' + tok(b.net) + ' α' : 'NO BANK RATE YET',
              rows: mem ? [['HELD BY MEMBERS', tok(sum) + (mem.length ? ' · ' + mem.slice(0, 2).map(x => (x.id === meOf(g) || x.id === g.operator ? 'YOU' : K.up(Shell.named(x.name, x.id) || x.id)) + ' ' + tok(x.amount)).join(' · ') : '')]] : [] });
          }
          const typed = base.trim() || step.trim();
          if ((typed || best !== nowBest || join !== nowJoin) && lever('rank_sale')) {
            const b = base.trim() ? toBaseZero(base) : Number(sale.base_price) || 0, st = step.trim() ? toBaseZero(step) : Number(sale.step_increase) || 0;
            if (!best && join) throw Error('Selling a way in needs a rank on sale.');
            if (best && best > entryNow) throw Error('The best rank sold cannot be worse than the entry rank (' + entryNow + ').');
            const rows = [];
            if (best) {
              if (join) rows.push(['THEY LAND', 'RANK ' + entryNow + '–' + best + ' · ' + stationName(g.entry_substation_id)]);
              rows.push(['RANK ' + best + ' GIVES', rightsAt(g, best) || 'NO RIGHT'], ['BASE · STEP', units(String(b)) + ' · ' + units(String(st)) + ' ' + TOKEN]);
              const p = rankPrice(entryNow, best, b, st);
              rows.push([entryNow + ' → ' + best + ' COSTS', (p == null ? '—' : units(p.toString())) + ' ' + TOKEN + ' · TO THE TREASURY']);
            }
            const joinMoved = join !== nowJoin;
            out.push({ action: 'rank_sale', args: { base: b, step: st, minimum_rank: best, join_enabled: join }, rows,
              label: joinMoved ? 'NON-MEMBERS BUY IN · ' + (nowJoin ? 'ON' : 'OFF') + ' →' : 'RANK SALE · ' + (nowBest ? 'RANK ' + nowBest : 'OFF') + ' →',
              to: joinMoved ? (join ? 'ON' : 'OFF') : best ? 'RANK ' + best + ' AND WORSE' : 'OFF', hit: !best ? 'NOTHING SOLD' : join ? 'ANYONE · NO INVITE, NO STAKE' : 'MEMBERS BUY RANK ' + best + ' AND WORSE' });
          }
          if (reactor && reactor !== rid && lever('primary_reactor')) {
            const mine = d.reactors && d.reactors.v && Array.isArray(d.reactors.v.infusions) ? d.reactors.v.infusions.filter(x => x && x.destination_id === rid && Number(x.fuel_ualpha) > 0).reduce((s, x) => s + Number(x.fuel_ualpha), 0) : 0;
            out.push({ action: 'primary_reactor', args: { reactor }, label: 'PRIMARY REACTOR · ' + (rid || '—') + ' →', to: rxName(reactor), hit: 'STAKED JOINS MOVE THERE',
              rows: [['MEMBERS\' INFUSIONS', 'STAY' + (mine ? ' · YOURS ' + units(String(mine)) + ' α IN ' + rid : '')]] });
          }
          return out;
        };
        after = changes => (changes.some(c => c.action === 'convert_in_fee' || c.action === 'convert_out_fee') ? [['BOTH FEES STAY', 'IN THE BANK, BEHIND ' + TOKEN]] : []);
        const fees = K.sec('BANK FEES', K.kv('FEE IN', pct(g.convert_in_fee)), K.row(input('Fee in, per cent', '%', '', v => { fin = v; }), K.sp(), set('convert_in_fee', 'Fee in', 'Enter the fee in.')),
          K.kv('FEE OUT', pct(g.convert_out_fee)), K.row(input('Fee out, per cent', '%', '', v => { fout = v; }), K.sp(), set('convert_out_fee', 'Fee out', 'Enter the fee out.')));
        const sold = nowBest > 0;
        const ranks2 = K.sec('RANK SALE', K.kv('NOW', sold ? 'RANK ' + nowBest + ' AND WORSE' : 'NOT SOLD', sold ? 'primary' : null), K.kv('BASE', units(sale.base_price) + (sold ? ' ' + TOKEN : '')), K.kv('STEP', units(sale.step_increase) + (sold ? ' ' + TOKEN : '')),
          K.grid(2, K.col(K.L('BASE', 'hint'), input('Base price in tokens', '0', '', v => { base = v; })), K.col(K.L('STEP', 'hint'), input('Step in tokens', '0', '', v => { step = v; }))),
          K.L('BEST RANK SOLD', 'hint'), K.step(best, 'Best rank sold, 0 for none', v => { best = Number(v) || 0; }, 0, 101),
          K.chk('NON-MEMBERS BUY THEIR WAY IN', join, on => { join = on; }),
          K.row(K.sp(), set('rank_sale', 'Rank sale', 'Change the rank sale.')));
        /* The reactor by its name (mcp_infusions' moniker), opened in place; live reactors to pick, the jailed refused. */
        const ours = new Map();
        for (const x of (d.reactors && d.reactors.v && d.reactors.v.infusions) || []) if (x && /^3-\d{1,9}$/.test(x.destination_id || '') && Number(x.fuel_ualpha) > 0) ours.set(x.destination_id, (ours.get(x.destination_id) || 0) + Number(x.fuel_ualpha));
        const live = rxs.filter(x => !x.jailed), jailedR = rxs.filter(x => x.jailed);
        const pickable = [live.find(x => x.id === rid)].concat(live.filter(x => x.id !== rid && ours.has(x.id)), live.filter(x => x.id !== rid && !ours.has(x.id) && x.is_our_guild), live.filter(x => x.id !== rid && !ours.has(x.id) && !x.is_our_guild).sort((a, b) => (Number(a.commission) || 0) - (Number(b.commission) || 0)))
          .filter((x, i, a) => x && a.indexOf(x) === i).slice(0, 4);
        const rname = rid ? (rxs.find(x => x.id === rid) || {}).moniker : null;
        const nowLink = rid ? (a => { a.title = (rname ? K.up(rname) + ' · ' : '') + rid; return a; })(K.link(rname && String(rname).trim() ? K.up(String(rname).trim()) : rid, () => Shell.open(rid))) : '—';
        const picks = pickable.length ? K.radios('gs-reactor', pickable.map(x => [x.id, rxName(x.id) + (ours.has(x.id) ? ' · YOURS ' + units(String(ours.get(x.id))) + ' α' : '')]), rid, id => { reactor = id; })
          : [input('Reactor', 'REACTOR ID', '', v => { reactor = v.trim(); if (reactor && !/^3-\d{1,9}$/.test(reactor)) reactor = rid; })];
        const power = K.sec('PRIMARY REACTOR', K.kv('NOW', nowLink), rname && String(rname).trim() ? K.tight(K.sp(), K.L(rid, 'hint')) : null, ...picks,
          jailedR.length ? K.kv('JAILED', jailedR.slice(0, 2).map(x => rxName(x.id)).join(' · '), 'warning') : null, K.row(K.sp(), set('primary_reactor', 'Primary reactor', 'Pick another reactor.')));
        body = K.grid(3, fees, ranks2, power);
      } else {
        const me = g.me || {};
        const standing = K.sec('YOU', K.kv('STANDING', role, 'primary'), g.founder ? K.kv('SIGNS', who(g.founder.id, g.founder.label)) : null,
          K.kv('RANK', me.rank == null ? '—' : String(me.rank)),
          K.kv('GRANTS', (me.direct_bits || []).length ? String(me.direct_bits.length) : '—'), K.kv('BY RANK', (me.rank_bits || []).length ? String(me.rank_bits.length) : '—'),
          K.kv('KEY', me.key_bits == null ? 'NOT READ' : me.key_bits.length + ' OF 25'));
        if (ownsIt(g)) body = ownerPage(ctx, d);
        else {
          const shut = K.btn('CHANGE THE OWNER', 'destructive', () => {}); K.disable(shut, true);
          body = K.grid(3, standing, K.sec('OWNER', K.kv('NOW', who(g.owner, nameOf(g.owner))), K.L('OWNER ONLY', 'warning'), stretch(shut)),
            K.sec('DO', K.tight(K.link('MEMBERS', scope('members', R))), K.tight(K.link('RANKS', scope('members', R, 'ranks'))), K.tight(K.link('TOKEN', scope('token', R))), K.tight(K.link('YOUR GUILDS', '#guild/command/founders'))));
        }
      }
      return K.stack(top, tabs, body, slot);
    }, 'READING SETTINGS');
  }

  /* ── Changing the owner (invites.js, guild_invite.rs) ──────────────────────
     To somebody already in the guild, officers first. You choose to stay on or step down. Signing it is a ticket of its own. */
  function ownerPage(ctx, d) {
    const g = d.g, gid = g.guild_id, goes = d.goes.v || {}, signer = g.founder ? g.founder.id : meOf(g), name = gname(gid) || gid, entry = Number(g.entry_rank) || 101;
    const owner = label(signer, g.founder ? g.founder.label : playerName(d, signer)), all = ((d.roster && d.roster.members) || []).filter(m => m && PID.test(m.player_id || '') && m.player_id !== signer)
      .sort((a, b) => (a.rank == null ? 1e9 : a.rank) - (b.rank == null ? 1e9 : b.rank) || byId(a.player_id, b.player_id));
    const ours = new Set([...(g.held || new Map()).values()].map(f => f.id).concat(g.operator || meOf(g) || [])), keep = (g.grants || []).filter(x => !x.owner && x.player_id !== signer && ours.has(x.player_id));
    let stay = true, sel = null, look = null, seq = 0, text = '', timer = null;
    const out = fill(), facts = fill(), status = fill(), after = fill();
    ctx.cleanup(() => clearTimeout(timer));
    const go = stretch(K.btn('CHANGE THE OWNER', 'destructive', async () => {
      K.disable(go, true); put(status, K.loading('READING'));
      const x = await settle(I.changeOwner({ guild: gid, player: sel.player_id, holder: look.holder, stay }));
      if (!ctx.alive()) return;
      put(status, x.e ? K.failed(x.e) : null); K.disable(go, false);
      if (x.v) Shell.go('#guild/command/founders');
    }, true));
    /* Whose account the picked member is, and whether it can own this guild: read when it is picked. */
    async function pick(m) {
      const at = ++seq; sel = m; look = null; K.disable(go, true); draw(); put(status); put(facts, K.loading('READING'));
      const x = await settle(S.inviteLookup(gid, m.player_id));
      if (at !== seq || !ctx.alive()) return;
      const h = x.v && (x.v.hits || []).find(y => y.player === m.player_id);
      if (!h) return put(facts, K.failed(x.e || 'This member could not be read.'));
      put(facts, h.account ? K.kv(h.shared ? 'HELD BY' : 'ACCOUNT OF', h.shared ? 'MORE THAN ONE PLAYER' : I.withId(h.holder, h.holder_name), h.shared ? 'destructive' : 'primary') : null,
        h.member ? null : K.alert('NOT A MEMBER', 'warning'), h.owns ? K.kv('OWNS', guildLink(h.owns, () => Shell.dossier(h.owns), 'destructive')) : I.tick('Owns no guild'));
      if (!h.member || h.owns || h.shared) return;
      look = h; K.disable(go, false);
    }
    function draw() {
      const q = text.toLowerCase(), hits = all.filter(m => !q || (PID.test(q) ? m.player_id === q : ((m.name || '') + ' ' + m.player_id).toLowerCase().includes(q))).slice(0, 4);
      const shown = sel && !hits.includes(sel) ? [sel].concat(hits.slice(0, 3)) : hits;
      if (!shown.length && !q) return put(out, K.empty('NOBODY ELSE IS IN IT'));
      put(out, shown.length ? I.rows(...shown.map(m => I.pickRow({ name: label(m.player_id, m.name), sub: 'RANK ' + (m.rank == null ? '—' : m.rank), pfp: m.pfp || null, on: m === sel, act: () => pick(m) }))) : null);
      return shown.length;
    }
    const field = input('New owner', 'FIND A MEMBER', '', v => {
      text = v.trim(); clearTimeout(timer); const at = ++seq; sel = null; look = null; K.disable(go, true); put(facts); put(status);
      if (draw() || !text) return;
      /* Nobody in the guild by that: the way on is to invite them. */
      put(out, K.loading('LOOKING'));
      timer = setTimeout(async () => {
        const x = await settle(S.inviteLookup(gid, text)); if (at !== seq || !ctx.alive()) return;
        const h = x.v && (x.v.hits || []).find(y => !y.member);
        if (!h) return put(out, x.e ? K.failed(x.e) : K.L(K.up((x.v && x.v.why) || 'Nobody found'), 'warning'));
        /* R4 #104: the name stays neutral (they may be of your own home guild); the alert carries NOT A MEMBER. */
        put(out, I.rows(I.pickRow({ name: I.person(h.player, h.name), sub: h.player + (h.guild_name ? ' · ' + h.guild_name : ''), pfp: h.pfp || null })), K.alert('NOT A MEMBER', 'warning'),
          h.can === 'ask' ? K.row(K.sp(), K.btn('INVITE ' + I.person(h.player, h.name) + ' FIRST', 'primary', scope('members', R0, 'invite', h.player))) : null);
      }, 300);
    });
    const R0 = { gid: resolve(hashParts()).gid };
    const said = () => put(after, kvw(K.up(Shell.named(owner, signer) || owner), 'RANK ' + (g.me && g.me.rank != null ? g.me.rank : 1) + ' → ' + (stay ? Math.min(2, entry) : entry)),
      kvw('YOUR RIGHTS', stay && keep.length ? 'KEPT BY ' + keep.map(x => label(x.player_id, playerName(d, x.player_id))).join(', ') : 'LOST', 'warning'));
    draw(); said();
    const you = K.sec('AND YOU', K.radios('go-stay', [['stay', 'STAY ON'], ['down', 'STEP DOWN']], 'stay', v => { stay = v === 'stay'; said(); }), after, go, status); you.classList.add('gd-after');
    const page = K.grid('minmax(0, 1fr) 270px', K.stack(d.goes.e ? K.failed(d.goes.e, ctx.refresh) : null, d.roster ? K.sec('NEW OWNER', field, out, facts) : K.sec('NEW OWNER', K.failed(d.rosterError || 'Guild roster could not be verified.', ctx.refresh))),
      K.stack(K.sec('GOES WITH IT', K.kv('TREASURY', alpha(goes.treasury_ualpha)), K.kv('STAKE', alpha(goes.stake_ualpha)), kvw('STATIONS', Array.isArray(goes.stations) ? goes.stations.join(', ') || 'NONE' : '—'), K.kv('MEMBERS', goes.members == null ? '—' : K.num(goes.members))), you));
    page.classList.add('gd-two'); page.dataset.owner = name;
    return page;
  }

  /* ── Your guilds, and the founder accounts (M-09) ─────────────────────────────────────────────
     Every guild you serve in or own, side by side, and under them the account that owns the picked one: the label it is
     known by, its address, and the way into the guild. Token holdings are on Assets, not here. */
  function founders(ctx, R) {
    ctx.load(() => foundersRead(R), d => foundersDraw(ctx, R, d, false), 'READING YOUR GUILDS');
  }
  /* AG: Your guilds is read and drawn apart, so #guild/command/found draws it under the FOUND ticket. */
  async function foundersRead() {
    const [list, held, made] = await Promise.all([settle(S.founders()), settle(S.heldGuilds()), settle(S.inviteAccounts()), directory()]);
    const rows = new Map();
    for (const f of (list.v && Array.isArray(list.v.founders) ? list.v.founders : [])) if (PID.test(f.player_id || '')) {
      learn(f.guild_id, f.guild_name);
      rows.set(f.player_id, { id: f.player_id, name: f.name || null, label: f.label || null, index: f.index, address: f.address || null, guild: GID.test(f.guild_id || '') ? f.guild_id : null, listed: true });
    }
    const serves = new Set(((held.v && held.v.serves) || []).map(h => h.signs_as && h.signs_as.id));
    for (const h of ((held.v && held.v.guilds) || []).concat((held.v && held.v.serves) || [])) {
      learn(h.guild_id, h.name);
      const sa = h.signs_as;
      if (!sa || sa.kind !== 'founder' || !PID.test(sa.id || '') || !GID.test(h.guild_id || '')) continue;
      const row = rows.get(sa.id) || { id: sa.id, name: sa.label || null, label: null, index: sa.index, address: null, guild: null, listed: false };
      if (!row.guild) row.guild = h.guild_id;
      if (!row.name) row.name = sa.label || null;
      rows.set(sa.id, row);
    }
    if (!rows.size && list.e && held.e) throw list.e;
    const me = ((await settle(S.accountContext())).v || {}), home = GID.test(me.guild_id || '') ? await settle(S.guildOverview(me.guild_id)) : { v: null };
    if (home.v) learn(home.v.guild_id, home.v.name);
    for (const row of rows.values()) row.serves = serves.has(row.id);
    for (const h of ((held.v && held.v.guilds) || []).concat((held.v && held.v.serves) || [])) { const row = h.signs_as && rows.get(h.signs_as.id); if (row && row.guild === h.guild_id) row.members = h.members; }
    const own = home.v && home.v.ok === true && ![...rows.values()].some(x => x.guild === home.v.guild_id) ? home.v : null;
    return { rows: [...rows.values()], labels: !!list.v, own, made: ((made.v && made.v.accounts) || []).filter(a => a && !a.player && GID.test(a.guild || '')) };
  }
  function foundersDraw(ctx, R, d, here) {
    const count = d.rows.filter(x => x.guild).length + (d.own ? 1 : 0), asks = waiting();
    const top = head('COMMAND', tabHash('command', picked), 'YOUR GUILDS', K.B(String(count), 'solid'), K.sp(), K.btn('FOUND A GUILD', 'secondary', () => foundTicket(ctx, here)));
    for (const a of d.made) learn(a.guild, a.guild_name);
    /* An account made for a guild you were invited to: a member of nothing until that guild lets it in. */
    const soon = d.made.length ? K.sec('WAITING TO JOIN · ' + d.made.length, ...d.made.map(a => K.tight(guildLine(a.guild), K.sp(), K.L(K.up(a.label || ''), 'hint'), K.link('OPEN', '#guild/inbox/code')))) : null;
    if (!d.rows.length && !d.own) return K.stack(top, K.empty('NO GUILDS'), soon);
    const sort = (a, b) => (a.guild ? 0 : 1) - (b.guild ? 0 : 1) || String(gname(a.guild) || a.guild).localeCompare(String(gname(b.guild) || b.guild));
    const own = d.own ? [{ own: true, id: d.own.owner, name: (d.own.names && d.own.names[d.own.owner]) || null, guild: d.own.guild_id, members: d.own.member_count }] : [];
    const rows = own.concat(d.rows.slice().sort(sort)), sel = d.rows.find(x => x.id === R.rest[1]) || d.rows.find(x => x.guild && x.guild === picked) || rows.find(x => !x.own) || null, slot = K.col();
    const vaults = new Map();
    const table = K.table([['GUILD', 38], ['WAITING', 12], ['MEMBERS', 12], ['TREASURY', 16], ['SIGNS AS', 22]], rows.map(x => {
      const n = x.guild ? asks.get(x.guild) || 0 : 0, v = K.el('span'); v.append(K.L('—', 'hint')); if (x.guild) vaults.set(x.guild, v);
      const o = K.L(label(x.id, x.name), x === sel ? 'primary' : null); if (x.name) { o.textContent = K.up(Shell.named(x.name, x.id, !x.own)); o.title = label(x.id, x.name); }
      return [x.guild ? guildLine(x.guild, x === sel ? 'primary' : null) : K.L('NO GUILD', 'hint'), n ? K.L(String(n), 'warning') : K.L('—', 'hint'), x.members == null ? K.L('—', 'hint') : K.num(x.members), v, o];
    }), { on: rows.indexOf(sel), onRow: i => Shell.go(rows[i].own ? '#guild/command' : '#guild/command/founders/' + rows[i].id), doors: (x, i) => K.personDoors(rows[i].id, rows[i].planet_id, rows[i].name) });
    table.classList.add('gd-wartable');
    /* The treasuries are one read per guild: the list does not wait on them. */
    settle(S.transferStores()).then(t => { if (ctx.alive()) for (const g of (t.v && t.v.guilds) || []) if (vaults.has(g.guild_id) && g.vault_ualpha != null) vaults.get(g.guild_id).replaceChildren(alpha(g.vault_ualpha)); });
    if (!sel) return K.stack(top, table, soon);
    let next = '';
    /* C2: an address is never shown as text: the account goes by its name, and COPY ADDRESS puts the address on the
       clipboard for the places that need it. */
    const copied = K.L('', 'primary');
    const copyIt = async () => { try { await navigator.clipboard.writeText(sel.address); copied.textContent = 'COPIED'; if (K.say) K.say('Address copied'); } catch (e) { copied.textContent = 'COULD NOT COPY'; } };
    const copy = sel.address ? K.name(K.link('COPY ADDRESS', copyIt), 'Copy the address of ' + label(sel.id, sel.name)) : null;
    const into = sel.guild ? guildSec(sel.guild, kvw(sel.serves ? 'YOUR ACCOUNT' : 'OWNER', who(sel.id, sel.name)), kvw('WAITING', asks.get(sel.guild) ? K.link(String(asks.get(sel.guild)), '#guild/members/' + sel.guild, 'warning') : '—'), stretch(K.btn('SWITCH TO IT', 'primary', '#guild/command/' + sel.guild))) : K.sec('GUILD', K.tight(K.B('NO GUILD')));
    const account = tagged(K.sec(label(sel.id, sel.name), sel.index == null ? null : K.kv('KEY', String(sel.index)), copy ? K.tight(copy, K.sp(), copied) : null,
      K.tight(K.link('OPEN ' + K.up(Shell.named(sel.name, sel.id) || sel.id), () => Shell.dossier(sel.id)), K.sp(), K.link('HOLDINGS', '#assets/holdings'))));
    const tag = K.sec('LABEL', kvw('SIGNS AS', sel.label ? K.up(sel.label) : d.labels ? 'NO LABEL' : '—', sel.label ? 'primary' : 'warning'),
      d.labels ? [input('Label', 'LABEL', '', v => { next = v.trim(); }), K.row(K.sp(), K.btn('SET LABEL', 'secondary', () => {
        if (!next) { put(slot, K.alert('ENTER A LABEL', 'warning')); return; }
        put(slot);
        confirm(ctx, { title: 'Label founder', verb: 'SET', rows: [['FOUNDER', label(sel.id, sel.name)], ['SIGNS AS', (sel.label ? K.up(sel.label) : '—') + ' → ' + K.up(next), 'primary'], ['KEPT', 'ON THIS DEVICE']],
          sign: async () => { const r = await S.founderLabel(sel.id, next); if (!r || r.ok !== true) throw Error('Label not saved.'); return { message: 'LABELLED · ' + K.up((r.founder && r.founder.as) || next) }; } });
      }))] : null, slot);
    return K.stack(top, table, soon, K.grid(3, into, account, tag));
  }

  /* ═══ MEMBERS ══════════════════════════════════════════════════════════ */
  const listState = new Map();
  function members(ctx, R) {
    const v = R.rest[0];
    ctx.load(async () => {
      const g = await readGuild(R.gid);
      const serve = g.me && g.me.member === true && !g.founder;
      const [roster, membership, cmd, stations, invites] = await Promise.all([
        v === 'rank' ? settle(null) : settle(S.guildMembers(g.guild_id)),
        (!v || v === 'admit') && (serve || g.founder || mayRun(g)) ? settle(S.guildMembership(g.guild_id)) : { v: null },
        serve && (!v || v === 'ranks') ? settle(S.guildCommand(g.guild_id)) : { v: null },
        v === 'admit' || v === 'invite' || !v || v === 'station' ? settle(S.energySubstations()) : { v: null },
        !v && (serve || g.founder || mayRun(g)) ? settle(S.invites(g.guild_id)) : { v: null },
      ]);
      /* The ranks screen only wants the roster for names: it opens without it. */
      if (roster.e && v !== 'ranks') throw roster.e;
      if (roster.v && (roster.v.guild_id !== g.guild_id || !Array.isArray(roster.v.members))) throw Error('Guild roster could not be verified.');
      owners(roster.v);
      return { g, roster: roster.v || null, membership, cmd, stations, invites, nm: names(roster.v) };
    }, d => (v === 'admit' ? admit(ctx, R, d) : v === 'invite' ? invite(ctx, R, d) : v === 'ranks' ? ranks(ctx, R, d) : v === 'rank' ? buyRank(ctx, R, d) : memberList(ctx, R, d)), 'READING MEMBERS');
  }
  /* Whose guild a screen is about: the switcher when you have guilds to switch between, else only a guild that is not yours. */
  const guildBar = (R, g, ...after) => (R.gid || (g.held && g.held.size) ? guildSwitch(R, g, null, !g.founder && g.me && g.me.member && g.me.rank != null && g.held && g.held.size ? K.B('RANK ' + g.me.rank, 'solid') : null, K.sp(), ...after) : null);

  function memberName(m, tone) {
    const l = K.L(label(m.player_id, m.name), tone);
    l.classList.add('el'); l.style.minWidth = '0'; l.title = (n => (n && n !== m.player_id ? n + ' ' : '') + m.player_id)(Shell.named(m.name, m.player_id));
    return l;
  }
  /* As many rows as the window shows without scrolling: under the filters, over the pager (W-17).
     The row and the room's fixed parts are measured where they can be; the figures are the kit's own. */
  function memberPage(ctx, used) {
    const body = ctx.host.closest ? ctx.host.closest('.sx-body') || ctx.host : ctx.host, h = body.clientHeight || 0;
    return h ? Math.max(6, Math.min(80, Math.floor((h - (used || 96)) / 21))) : 15;
  }
  /* REMOVE n / SET RANK n: one ticket naming every member and what it does to them; on SIGN each act is previewed by the
     backend and signed in turn, and a refusal is said for its own member while the rest go on. */
  function bulkAct(ctx, g, picked, action, rank) {
    const kick = action === 'kick', nm = picked.map(m => K.up(Shell.named(m.name, m.player_id) || m.player_id));
    const ranks = [...new Set(picked.map(m => (m.rank == null ? '—' : String(m.rank))))];
    const rights = picked.filter(m => (g.grants || []).some(x => x.player_id === m.player_id && (x.labels || []).length));
    const rows = [[kick ? 'REMOVES' : 'SETS', nm.slice(0, 6).join(' · ') + (nm.length > 6 ? ' +' + (nm.length - 6) : ''), kick ? 'destructive' : 'primary'], ['THEIR RANK', ranks.slice(0, 4).join(' · ') + (ranks.length > 4 ? ' …' : '')],
      kick ? null : ['TO RANK', String(rank), 'primary'],
      kick ? ['RIGHTS BY NAME', rights.length ? rights.map(m => K.up(m.name || m.player_id)).slice(0, 4).join(' · ') + ' · KEPT UNTIL TAKEN BACK' : 'NONE HELD', rights.length ? 'warning' : null] : null,
      kick ? ['PLANETS', 'STAY THEIRS'] : null, ['SIGNS', (g.founder ? K.up(g.founder.label || g.founder.id) : 'YOU') + ' · ' + picked.length + (picked.length === 1 ? ' ACT' : ' ACTS')], ['COST', 'NONE']].filter(Boolean);
    return confirm(ctx, { title: kick ? 'Remove ' + picked.length + (picked.length === 1 ? ' member' : ' members') : 'Set ' + picked.length + (picked.length === 1 ? ' rank' : ' ranks'), verb: kick ? 'REMOVE ' + picked.length : 'SET RANK', tone: kick ? 'destructive' : null, rows, w: 340,
      sign: async () => {
        const done = [], refused = [];
        for (const m of picked) {
          const args = kick ? { player: m.player_id } : { player: m.player_id, rank };
          try {
            const pv = await S.guildPreview(g.guild_id, action, args, g.signer || null);
            if (!pv || pv.ok !== true) { refused.push(K.up(m.name || m.player_id) + ': ' + ((pv && pv.problems) || []).join('; ')); continue; }
            await S.guildApply({ guildId: g.guild_id, operator: g.operator || meOf(g), action, args, preview: pv, before: kick ? undefined : { rank: m.rank }, signer: g.signer || null });
            done.push(m.player_id);
          } catch (e) { refused.push(K.up(m.name || m.player_id) + ': ' + words(e)); }
        }
        if (!done.length) throw Error(refused.join(' · ') || 'Refused.');
        return { message: (kick ? 'REMOVED ' : 'SET ') + done.length + (refused.length ? ' · REFUSED ' + refused.join(' · ') : '') };
      } });
  }
  /* ── C2: stored ore per member ───────────────────────────────────────────
     A player's stored ore is their grid's `ore` (what a raid takes), read from the chain record eight at a time
     (mcp_object_records) for the members a page shows, kept two minutes. An unread member is "…", a failed read "—". */
  const ORE = new Map();
  const oreHeld = id => { const o = ORE.get(id); return o && Date.now() - o.t < 120000 ? o : null; };
  function oreCell(id) {
    const o = oreHeld(id), c = K.L(o ? (o.v == null ? '—' : K.num(o.v)) : '…', o && o.v != null ? null : 'hint');
    c.dataset.ore = id; if (o && o.e) c.title = o.e;
    return c;
  }
  function fillOre(root) {
    for (const c of root.querySelectorAll('[data-ore]')) { const o = oreHeld(c.dataset.ore); if (!o) continue; c.textContent = o.v == null ? '—' : K.num(o.v); c.classList.toggle('sui-text-hint', o.v == null); if (o.e) c.title = o.e; }
  }
  async function readOre(ids) {
    const want = [...new Set(ids.filter(id => PID.test(id || '') && !oreHeld(id)))];
    if (!want.length) return false;
    const parts = [];
    for (let i = 0; i < want.length; i += 8) parts.push(want.slice(i, i + 8));
    await Promise.all(parts.map(async part => {
      const r = await settle(S.objectRecords(part)), now = Date.now();
      for (const id of part) {
        const rec = r.v && Array.isArray(r.v.records) ? r.v.records.find(x => x && x.id === id) : null;
        const grid = rec && rec.record && (rec.record.gridAttributes || rec.record.grid_attributes);
        const v = grid && grid.ore != null && grid.ore !== '' && Number.isFinite(Number(grid.ore)) ? Number(grid.ore) : null;
        ORE.set(id, { t: now, v, e: r.e ? words(r.e) : rec && rec.error ? String(rec.error) : null });
      }
    }));
    return true;
  }
  /* C3: QUIET FOR, the members by how long since their last act (the roster's quiet blocks at the chain's pace), in five
     buckets each up to its word: NOW · 1 H · 1 D · 7 D · 7 D+. Unread members are not counted; with no pace, absent. */
  const QUIET_B = [['NOW', 0], ['1 H', 3600], ['1 D', 86400], ['7 D', 7 * 86400], ['7 D+', Infinity]];
  function quietHist(members, blockSecs) {
    const bs = Number(blockSecs);
    if (!(bs > 0)) return null;
    const n = QUIET_B.map(() => 0);
    let read = 0;
    for (const m of members) {
      if (m.quiet_blocks == null || !Number.isFinite(Number(m.quiet_blocks))) continue;
      const q = Number(m.quiet_blocks), secs = q * bs; read++;
      n[q <= 10 ? 0 : QUIET_B.findIndex((b, i) => i > 0 && secs <= b[1])]++;
    }
    if (!read) return null;
    const mx = Math.max(1, ...n), H = 30, last = QUIET_B.length - 1;
    const row = K.el('div', 'gd-quiet');
    row.setAttribute('role', 'img'); row.setAttribute('aria-label', 'Members by how long they have been quiet: ' + QUIET_B.map((b, i) => b[0] + ' ' + n[i]).join(', '));
    row.setAttribute('style', 'display: flex; gap: var(--spacing-xs); align-items: flex-end; align-self: stretch');
    QUIET_B.forEach((b, i) => {
      const bar = K.el('div'); bar.setAttribute('style', 'height: ' + Math.max(2, Math.round(n[i] / mx * H)) + 'px; background: var(--' + (i === last ? 'text-warning' : 'accent-primary') + ')');
      const c = K.col(K.L(K.num(n[i]), i === last && n[i] ? 'warning' : 'hint'), bar, K.L(b[0], 'hint'));
      c.setAttribute('style', 'flex: 1; gap: 1px; align-items: stretch; justify-content: flex-end; text-align: center; min-width: 0');
      c.dataset.quiet = b[0];
      row.append(c);
    });
    const s = K.sec('QUIET FOR · ' + K.num(n[last]) + ' 7 D+', row);
    s.dataset.sec = 'QUIET FOR';
    return s;
  }
  function memberList(ctx, R, d) {
    const g = d.g, station = R.rest[0] === 'station' && STN.test(R.rest[1] || '') ? R.rest[1] : null, unread = R.rest[0] === 'raid-unread';
    const key = g.guild_id + '/' + (station || (unread ? 'unread' : ''));
    const st = listState.get(key) || { q: '', f: station ? 'dark' : 'all', page: 0, sort: 'rank', dir: 1, picked: new Set() };
    listState.set(key, st);
    const all = d.roster.members.filter(m => (station ? m.substation_id === station : unread ? !Object.prototype.hasOwnProperty.call(m, 'under_attack') : true));
    const entryRank = Number(g.entry_rank);
    const weekQuiet = m => m.quiet_blocks != null && Number(d.roster.block_secs) > 0 && m.quiet_blocks * Number(d.roster.block_secs) >= 7 * 86400;
    const FILTERS = [['all', 'ALL', () => true], ['officers', 'OFFICERS', m => Number.isFinite(entryRank) && m.rank != null && m.rank < entryRank], ['dark', 'NO POWER', m => m.online === false], ['attack', 'RAIDED', m => !!m.under_attack]]
      .concat(Number(d.roster.block_secs) > 0 ? [['quiet', 'QUIET 7 D+', weekQuiet]] : []);
    /* C: the roster sorts by any column, and long-quiet members are picked for one SET RANK or REMOVE. A member is
       never pickable by someone their rank is not below (the chain's kick rule: the remover must outrank them; the
       owner is never removed). */
    const me0 = meOf(g), myRank = g.me && g.me.rank != null ? Number(g.me.rank) : null, boss = ownsIt(g);
    const notPickable = m => (m.player_id === g.owner ? 'OWNER' : m.player_id === me0 ? 'YOU' : boss ? null : myRank == null ? 'NOT A MEMBER' : m.rank != null && Number(m.rank) <= myRank ? 'RANK ' + m.rank + ' IS NOT BELOW YOURS' : null);
    /* ORE sorts most first among the members read so far; one not read yet sorts last. */
    const oreSort = m => { const o = oreHeld(m.player_id); return o && o.v != null ? -o.v : 1e18; };
    const SORTS = { MEMBER: m => String(m.name || m.player_id).toLowerCase(), RANK: m => (m.rank == null ? 1e9 : Number(m.rank)), SPARE: m => (m.headroom_mw == null ? -1e18 : -Number(m.headroom_mw)), PLANET: m => (m.under_attack ? 0 : PLN.test(m.planet_id || '') ? 1 : 2), ORE: oreSort, 'QUIET FOR': m => (m.quiet_blocks == null ? 1e18 : Number(m.quiet_blocks)), STATION: m => String(m.substation_id || '~') };
    const sortKey = { member: 'MEMBER', rank: 'RANK', spare: 'SPARE', planet: 'PLANET', ore: 'ORE', quiet: 'QUIET FOR', station: 'STATION' };
    const bulk = K.col();
    const chips = K.tight(), body = K.col(), foot = K.tight(), bar = K.tight(), tally = K.col();
    const top = guildBar(R, g), sub = station || unread ? head('ALL MEMBERS', scope('members', R), station ? 'AT STATION ' + station : 'NO RAID READING', station ? stationLink(station, 'STATION') : null) : null;
    const find = input('Find a member', 'FIND', st.q, q => { st.q = q; st.page = 0; draw(); }); find.style.flex = 'none'; find.style.width = '120px'; chips.style.alignSelf = 'auto'; chips.style.gap = 'var(--spacing-xs)'; chips.style.flexWrap = 'wrap'; bar.style.gap = 'var(--spacing-xs)'; bar.style.flexWrap = 'wrap'; bar.append(chips, K.sp(), find);
    /* The page size: a first figure from the window's height, then the room's own measure once it is drawn
       (what the column holds besides the rows, and how tall a row is). */
    let measured = null;
    const guess = () => memberPage(ctx, 96 + (top ? (g.held && g.held.size ? 48 : 22) : 0) + (sub ? 22 : 0));
    function measure() {
      const sc = ctx.host.closest ? ctx.host.closest('.sx-body') : null, tb = body.querySelector('tbody'), row = tb && tb.rows[0];
      if (!sc || !sc.clientHeight || !row || !row.offsetHeight || !left.offsetHeight) return null;
      const scale = sc.getBoundingClientRect().height / (sc.offsetHeight || 1) || 1, gap = Math.max(0, (left.getBoundingClientRect().top - sc.getBoundingClientRect().top) / scale + sc.scrollTop);
      return Math.max(6, Math.min(80, Math.floor((sc.clientHeight - (left.offsetHeight - tb.offsetHeight) - 2 * gap) / row.offsetHeight)));
    }
    function draw() {
      const size = measured || guess();
      const term = st.q.trim().toLowerCase();
      const pool = all.filter(m => !term || (/^[1249]-\d+$/.test(term) ? [m.player_id, m.planet_id, m.fleet_id, m.substation_id].includes(term) : [m.name, m.player_id, m.planet_id, K.places.name(m.planet_id), m.fleet_id, m.substation_id].join(' ').toLowerCase().includes(term)));
      put(chips, ...FILTERS.map(([id, text, test]) => chip(text + ' ' + K.num(pool.filter(test).length), st.f === id, () => { st.f = id; st.page = 0; draw(); })));
      const rows = pool.filter((FILTERS.find(f => f[0] === st.f) || FILTERS[0])[2]);
      const by = SORTS[sortKey[st.sort]] || SORTS.RANK;
      rows.sort((a, b) => { const x = by(a), y = by(b); return (x < y ? -1 : x > y ? 1 : 0) * st.dir || byId(a.player_id, b.player_id); });
      st.page = Math.min(st.page, Math.max(0, Math.ceil(rows.length / size) - 1));
      const shown = rows.slice(st.page * size, st.page * size + size);
      /* Only this page's rows are built: a guild holds thousands. */
      /* Without power, the last column is where: the grid counts the same members station by station (D7). */
      const dark = st.f === 'dark';
      const pickBox = m => {
        const why = notPickable(m), b = K.el('input'); b.type = 'checkbox'; b.className = 'gd-pick'; b.checked = st.picked.has(m.player_id); b.dataset.pick = m.player_id;
        b.setAttribute('aria-label', 'Pick ' + label(m.player_id, m.name) + (why ? ': ' + why : ''));
        /* R4 #46: a row that can never be picked shows it before anything is pressed: the box in SUI's disabled face. */
        if (why) { b.disabled = true; b.title = why; b.classList.add('sui-mod-disabled'); b.setAttribute('aria-disabled', 'true'); }
        b.addEventListener('click', e => e.stopPropagation());
        b.addEventListener('change', () => { if (b.checked) st.picked.add(m.player_id); else st.picked.delete(m.player_id); paintBulk(); });
        return b;
      };
      const cols = [['MEMBER', 38], ['RANK', 8], ['SPARE', 14], ['PLANET', 11], ['ORE', 11], [dark ? 'STATION' : 'QUIET FOR', 18]];
      const table = shown.length ? K.table(cols, shown.map(m => [
        K.add(K.el('span', 'ln sx-tight'), [pickBox(m), memberName(m, m.player_id === meOf(g) ? 'primary' : notPickable(m) ? 'disabled' : null), m.under_attack ? K.B('RAID', 'destructive') : null]),
        m.rank == null ? '—' : String(m.rank),
        m.headroom_mw == null ? (m.online === false ? K.L('SHORT', 'destructive') : '—') : spare(m.headroom_mw),
        m.under_attack ? K.L('RAIDED', 'destructive') : PLN.test(m.planet_id || '') ? K.L('SAFE', 'hint') : '—',
        oreCell(m.player_id),
        dark ? (STN.test(m.substation_id || '') ? stationLink(m.substation_id) : K.L('NO STATION', 'hint')) : quiet(m.quiet_blocks, d.roster.block_secs),
      ]), { doors: (r, i) => K.personDoors(shown[i].player_id, shown[i].planet_id, shown[i].name), onRow: i => Shell.open(shown[i].player_id, 'guild') }) : null;
      if (table) {
        table.classList.add('gd-members');
        /* Each column's head sorts by it; pressed again, the other way. */
        for (const th of table.querySelectorAll('thead th')) {
          const name = th.textContent, k = Object.keys(sortKey).find(x => sortKey[x] === name);
          if (!k) continue;
          const on = st.sort === k, a = K.link(name + (on ? (st.dir > 0 ? ' ▲' : ' ▼') : ''), () => { if (st.sort === k) st.dir = -st.dir; else { st.sort = k; st.dir = 1; } st.page = 0; draw(); });
          a.setAttribute('aria-label', 'Sort by ' + name.toLowerCase()); if (on) th.setAttribute('aria-sort', st.dir > 0 ? 'ascending' : 'descending');
          th.replaceChildren(a);
        }
      }
      paintBulk();
      put(body, table || K.empty(!all.length ? (unread ? 'NO MEMBER UNREAD' : station ? 'NO MEMBERS HERE' : 'NO MEMBERS') : 'NO MEMBERS MATCH'));
      /* The stored ore of the members on this page, read after it is drawn; sorted by ORE, the page draws again once read. */
      readOre(shown.map(m => m.player_id)).then(fresh => { if (!fresh || !ctx.alive() || !body.isConnected) return; if (st.sort === 'ore') draw(); else fillOre(body); });
      const from = rows.length ? st.page * size + 1 : 0, pages = Math.max(1, Math.ceil(rows.length / size));
      const prev = K.link('PREV', () => { st.page--; draw(); }), next = K.link('NEXT', () => { st.page++; draw(); });
      /* The same members, counted the way the grid counts them: by station. A station the grid reads (the same
         read, terminal_substations) shows the grid's own figure beside the roster's when the two differ. */
      const byStation = new Map();
      if (dark) for (const m of rows) { const k = STN.test(m.substation_id || '') ? m.substation_id : ''; byStation.set(k, (byStation.get(k) || 0) + 1); }
      const gridDark = id => { const x = ((d.stations.v && d.stations.v.substations) || []).find(y => y && y.id === id); return x && Number.isInteger(x.dark) ? x.dark : null; };
      put(tally, dark && byStation.size && !station ? K.add(K.el('span', 'ln sx-tight'), [K.L('BY STATION', 'hint'), ...[...byStation].sort((a, b) => b[1] - a[1]).map(([id, n]) => {
        const gd = id ? gridDark(id) : null, words = (id || 'NO STATION') + ' · ' + n + (gd != null && gd !== n ? ' (GRID ' + gd + ')' : '');
        return id ? K.link(words, scope('members', R, 'station', id)) : K.L(words);
      })]) : null);
      if (tally.firstChild) { tally.firstChild.style.flexWrap = 'wrap'; tally.firstChild.style.gap = 'var(--spacing-sm)'; tally.firstChild.dataset.dark = 'by-station'; }
      put(foot, K.L(from + '–' + (st.page * size + shown.length) + ' OF ' + K.num(rows.length), 'hint'), K.sp(), pages > 1 ? K.L('PAGE ' + (st.page + 1) + ' OF ' + K.num(pages), 'hint') : null, st.page > 0 ? prev : null, (st.page + 1) * size < rows.length ? next : null);
    }
    /* The picked, and the two acts on all of them: one ticket each, one signed act a member. */
    function paintBulk() {
      for (const id of [...st.picked]) if (!all.some(m => m.player_id === id)) st.picked.delete(id);
      const picked = all.filter(m => st.picked.has(m.player_id));
      if (!picked.length) return put(bulk);
      const kickL = can(g, 'kick'), rankL = can(g, 'set_rank');
      let rank = Math.max(myRank != null && !boss ? myRank + 1 : 1, Math.min(101, entryRank || 101));
      const setB = K.btn('SET RANK', 'secondary', () => bulkAct(ctx, g, picked, 'set_rank', rank)), kickB = K.btn('REMOVE ' + picked.length, 'destructive', () => bulkAct(ctx, g, picked, 'kick'));
      if (!rankL.ok) { K.disable(setB, true); setB.title = rankL.why; }
      if (!kickL.ok) { K.disable(kickB, true); kickB.title = kickL.why; }
      const r = K.row(K.B(picked.length + ' PICKED', 'solid'), K.link('CLEAR', () => { st.picked.clear(); draw(); }), K.sp(), K.L('TO RANK', 'hint'), K.step(rank, 'Rank to set', v => { rank = v; }, boss ? 1 : Math.max(1, (myRank || 0) + 1), 101), setB, kickB);
      r.style.flexWrap = 'wrap'; r.dataset.bulk = String(picked.length);
      put(bulk, r, !kickL.ok ? K.L('REMOVE · ' + kickL.why, 'warning') : null, !rankL.ok ? K.L('SET RANK · ' + rankL.why, 'warning') : null);
    }
    const left = K.stack(top, sub, bar, body, bulk, tally, foot);
    draw();
    /* The page size follows the window: measured once the room is on screen, and again when the window changes. */
    let last = guess(), timer = null;
    const refit = () => { if (!ctx.alive()) return; const m = measure(), n = m || guess(); if (m !== measured || n !== last) { measured = m; last = n; draw(); } };
    const resized = () => { clearTimeout(timer); timer = setTimeout(refit, 80); };
    window.addEventListener('resize', resized);
    const first = setTimeout(refit, 0);
    ctx.cleanup(() => { window.removeEventListener('resize', resized); clearTimeout(timer); clearTimeout(first); });

    const right = K.stack(), slot = K.col(), ms = d.membership, serve = g.me && g.me.member === true;
    const hist = quietHist(all, d.roster.block_secs);
    if (hist) right.append(hist);
    const act = o => guildAct(ctx, slot, Object.assign({ g }, o));
    if (ms.e) right.append(K.sec('WAITING', K.failed(ms.e)));
    else if (ms.v && Array.isArray(ms.v.requests)) {
      const ask = (row, acts) => K.col(K.L(label(row.player_id, row.name)), K.tight(...acts));
      const cov = ms.v.application_coverage, admitL = can(g, 'approve'), denyL = can(g, 'deny'), inviteL = can(g, 'invite'), pullL = can(g, 'invite_revoke');
      right.append(K.sec('WAITING · ' + ms.v.requests.length,
        cov && cov.complete !== true ? K.alert(K.up(cov.error || 'List may be incomplete'), 'warning') : null,
        ms.v.requests.length ? ms.v.requests.slice(0, 4).map(r => ask(r, [admitL.ok ? K.link('ADMIT', scope('members', R, 'admit', r.player_id), 'primary') : K.L(admitL.why, 'warning'), K.sp(), K.link('CARD', () => Shell.dossier(r.player_id)),
          denyL.ok ? K.link('DECLINE', () => act({ action: 'deny', args: { player: r.player_id }, title: 'Decline request', verb: 'DECLINE', tone: 'destructive' }), 'destructive') : null])) : K.empty('NO ONE WAITING'),
        ms.v.requests.length > 4 ? K.tight(K.link('ALL ' + ms.v.requests.length, scope('members', R, 'admit'))) : null));
      /* Every invitation open: the app's own, with the rank and rights it carries, and any the chain holds besides. */
      const sent = (d.invites.v && Array.isArray(d.invites.v.invites) ? d.invites.v.invites : []), told = new Set(sent.map(x => x.to)), bare = (ms.v.invites || []).filter(x => !told.has(x.player_id)), entry = String(g.entry_rank == null ? '—' : g.entry_rank);
      const take = v => K.link('WITHDRAW', () => confirm(ctx, { title: 'Withdraw invitation', verb: 'WITHDRAW', tone: 'destructive', rows: [['GUILD', guildLine(g.guild_id)], ['PLAYER', I.withId(v.to, v.to_name)], ['RANK', String(v.rank)]], sign: async () => { await S.inviteWithdraw(v.id); return { message: 'WITHDRAWN' }; } }), 'destructive');
      const again = v => K.link('RETRY', async () => { put(slot, K.loading('WORKING')); const x = await settle(S.inviteAdmit(g.guild_id, { id: v.id })); if (!ctx.alive()) return; if (x.e) return put(slot, K.failed(x.e)); ctx.refresh(); }, 'primary');
      const list = sent.map(v => { const n = (v.rights || []).length, c = K.col(K.tight(memberName({ player_id: v.to, name: v.to_name }), K.sp(), K.L((String(v.rank) === entry ? 'ENTRY' : 'RANK ' + v.rank) + (v.state === 'offered' ? ' · ' + I.span(Number(v.ends_ms) - Date.now()) : ''), 'hint')),
        v.state === 'stuck' ? K.alert(K.up(v.error || 'Not let in'), 'destructive') : null,
        K.tight(v.state === 'stuck' ? null : n ? (w => { w.title = I.mayWords(v.rights); return w; })(K.L(n + (n === 1 ? ' RIGHT' : ' RIGHTS'), 'primary')) : K.link('CARD', () => Shell.dossier(v.to)), v.state === 'accepted' ? K.L('JOINING', 'warning') : null, K.sp(), v.state === 'stuck' ? again(v) : null, v.player ? null : take(v))); c.dataset.invite = v.to; return c; })
        .concat(bare.map(x => ask(x, [K.link('CARD', () => Shell.dossier(x.player_id)), K.sp(), pullL.ok ? K.link('WITHDRAW', () => act({ action: 'invite_revoke', args: { player: x.player_id }, title: 'Withdraw invitation', verb: 'WITHDRAW', tone: 'destructive' }), 'destructive') : K.L(pullL.why, 'warning')])));
      right.append(K.sec('INVITED · ' + (d.invites.e ? '—' : list.length), d.invites.e ? K.failed(d.invites.e) : null, list.length > 3 ? scrollBox(K.col(...list), list.length) : list,
        K.tight(inviteL.ok || can(g, 'join_proxy').ok ? K.link('INVITE A PLAYER', scope('members', R, 'invite')) : [K.L('INVITE', 'hint'), K.sp(), K.L(inviteL.why, 'warning')]), slot));
    }
    const ladder = d.cmd && d.cmd.v && d.cmd.v.ladder;
    right.append(K.sec('RANKS',
      K.kv('YOUR RANK', ownsIt(g) ? 'OWNER' : serve ? (g.me.rank == null ? '—' : String(g.me.rank)) : 'VISITOR', 'primary'),
      K.kv('ENTRY RANK', g.entry_rank == null ? '—' : String(g.entry_rank)),
      ladder ? [K.kv('RALLY', span(ladder.rally)), K.kv('CLUSTER', span(ladder.direct)), K.kv('PLAN', span(ladder.publish))] : null,
      K.tight(serve || g.founder ? K.link('EDIT RANKS', scope('members', R, 'ranks')) : null, K.link('ACCESS', scope('access', R)), K.sp(), K.link('BUY A RANK', scope('members', R, 'rank')))));
    const out = K.grid('minmax(0, 1fr) 216px', left, right);
    out.classList.add('gd-two');
    return out;
  }

  /* A member's fleet: "<NAME>'S FLEET", its id in the hint tone; the words open the dossier. */
  function fleetOf(m) {
    const n = Shell.named(m.name, m.player_id), s = K.el('span', 'ln sx-tight gd-place');
    s.style.display = 'inline-flex'; s.style.gap = 'var(--spacing-xs)'; s.style.minWidth = '0';
    if (!n || n === m.player_id) { s.append(who(m.fleet_id)); return s; }
    const a = K.link(K.up(n + '\'s fleet'), () => Shell.dossier(m.fleet_id)); a.title = n + '\'s fleet · ' + m.fleet_id;
    s.append(a, K.L(m.fleet_id, 'hint'));
    return s;
  }
  /* The names ranked above a rank: the owner, then the officers, best first. */
  function aboveThem(d, n, not) {
    const list = (d.g.officers || []).filter(o => Number(o.rank) < n && o.player_id !== not && o.player_id !== d.g.owner).sort((a, b) => Number(a.rank) - Number(b.rank) || byId(a.player_id, b.player_id)).map(o => I.person(o.player_id, playerName(d, o.player_id)));
    return (PID.test(d.g.owner || '') && d.g.owner !== not ? [I.person(d.g.owner, d.g.founder && ownsIt(d.g) ? d.g.founder.label : playerName(d, d.g.owner))] : []).concat(list);
  }
  /* ── C2: SEND to one player, in place ─────────────────────────────────────
     The Assets room's own path (its preview, then sendTransfer), by the player's id: no lookup by words, so an id
     never comes back as "nobody named". What you hold, the coin, the amount; the backend's preview says who signs, or
     its refusal in its own words; nothing is sent until the verb. */
  const coinExp = a => (a.denom === 'ualpha' ? 6 : Number.isInteger(a.exponent) ? a.exponent : /^u/.test(a.denom || '') ? 6 : 0);
  const coinWord = a => (a.denom === 'ualpha' ? 'ALPHA' : K.up(a.display_name || a.guild_tag || a.denom || '—'));
  const coinHeld = a => { try { return BigInt(String(a.amount_exact != null ? a.amount_exact : Math.round(Number(a.amount) || 0))); } catch (e) { return null; } };
  function coinBase(text, exp) {
    const m = /^(\d+)(?:\.(\d+))?$/.exec(String(text || '').trim().replace(/,/g, ''));
    if (!m || (m[2] || '').length > exp) return null;
    const n = BigInt(m[1]) * 10n ** BigInt(exp) + BigInt((m[2] || '').padEnd(exp, '0') || '0');
    return n > 0n && n <= BigInt(Number.MAX_SAFE_INTEGER) ? n : null;
  }
  function coinWords(n, a) {
    const exp = coinExp(a), d = 10n ** BigInt(exp), frac = exp ? (n % d).toString().padStart(exp, '0').replace(/0+$/, '') : '';
    return (n / d).toLocaleString('en-US') + (frac ? '.' + frac : '') + ' ' + coinWord(a);
  }
  async function sendTicket(ctx, to, name) {
    const alive = () => !ctx || !ctx.alive || ctx.alive();
    const whom = label(to, name || Shell.named(null, to));
    let me, held;
    try {
      const acct = await S.accountContext(); me = acct && acct.player_id;
      if (!PID.test(me || '')) throw Error('Your player could not be read.');
      const inv = await S.transferInventory(me);
      held = ((inv && inv.assets) || []).filter(a => a && a.sendable && !a.retained && (coinHeld(a) || 0n) > 0n);
    } catch (e) { return alive() ? Shell.ticket({ title: 'Send to ' + whom, rows: [['TO', whom, 'primary']], refused: words(e) }) : false; }
    if (!alive()) return false;
    if (!held.length) return Shell.ticket({ title: 'Send to ' + whom, rows: [['TO', whom, 'primary']], refused: 'NOTHING TO SEND' });
    let denom = (held.find(a => a.denom === 'ualpha') || held[0]).denom, text = '', pv = null, pvKey = '', seq = 0, timer = null;
    const has = K.col(), check = K.col(), coin = () => held.find(a => a.denom === denom);
    const want = () => { const a = coin(); return a ? coinBase(text, coinExp(a)) : null; };
    const argsFor = (a, n) => ({ from: me, denom: a.denom, to: [{ player: to, amount: Number(n) }] });
    async function preview() {
      const a = coin(), n = want(), mine = ++seq;
      pv = null;
      if (!a || n == null) return put(check, text.trim() ? K.L('ENTER AN AMOUNT', 'warning') : null);
      if (n > (coinHeld(a) || 0n)) return put(check, K.alert('MORE THAN IS HELD', 'warning'));
      put(check, K.loading('CHECKING'));
      const key = a.denom + ':' + n;
      try {
        const p = await S.previewTransfer('send', argsFor(a, n));
        if (mine !== seq || !alive()) return;
        if (p.refusal || p.none_held) return put(check, K.alert(K.up((p.refusal && p.refusal.words) || (p.none_held && p.none_held.words) || 'NO HELD KEY CAN SIGN THIS'), 'destructive'));
        pv = p; pvKey = key;
        put(check, K.kv('SIGNS', K.up(p.signs_words || '—')), K.kv('SIGNS AS', K.up((p.signs_as && p.signs_as.words) || 'YOU')));
      } catch (e) { if (mine === seq && alive()) put(check, K.failed(e)); }
    }
    /* R4 #53: the amount stands on its own row and ends with the unit of the coin picked (never beside another coin's
       radio); the send keeps its ticket (it cannot be undone) and its commit carries the plan: SEND 500 MOOR TO TERN. */
    const unit = K.L('', 'hint'), field = input('Amount to send', 'AMOUNT', '', v => { text = v; changed(); }), amount = K.tight(field, unit);
    amount.classList.add('gd-amount');
    const shown = K.up(Shell.named(name, to) || to);
    const verb = () => { const a = coin(), n = want(); if (!a || n == null) return 'SEND'; const w0 = 'SEND ' + coinWords(n, a); return (w0 + ' TO ' + shown).length <= 34 ? w0 + ' TO ' + shown : w0; };
    const commit = () => { const t = field.closest ? field.closest('.sx-ticket') : null; return t ? [...t.querySelectorAll('a.sui-screen-btn.sui-mod-primary')].pop() : null; };
    const changed = () => {
      clearTimeout(timer); const a = coin(); put(has, K.L(a ? coinWords(coinHeld(a) || 0n, a) : '—', 'hint'));
      unit.textContent = a ? coinWord(a) : '';
      const go = commit(); if (go && /^SEND\b/.test(go.textContent)) go.textContent = verb();
      timer = setTimeout(preview, 220);
    };
    const pick = held.length > 1 ? K.col(...K.radios('gd-send-coin', held.map(a => [a.denom, coinWord(a)]), denom, v => { denom = v; changed(); })) : K.L(coinWord(held[0]), 'primary');
    changed();
    const signed = await Shell.ticket({
      title: 'Send to ' + whom, verb: 'SEND', w: 420,
      rows: [['TO', whom, 'primary'], ['WHAT', pick], ['HELD', has], ['AMOUNT', amount], ['CHECK', check], ['CANNOT BE UNDONE', '', 'warning']],
      sign: async () => {
        clearTimeout(timer);
        const a = coin(), n = want();
        if (!a || n == null) throw Error('Enter an amount.');
        if (!pv || pvKey !== a.denom + ':' + n) await preview();
        if (!pv) throw Error('The send was not checked: ' + (check.textContent || 'try again'));
        const r = await S.sendTransfer({ act: 'send', args: argsFor(a, n), preview: pv, operator: me }, alive);
        if (!r || r.ok !== true) throw Error((r && r.refusal && r.refusal.words) || 'Not confirmed.');
        return { message: (r.result && r.result.words) || 'SENT ' + coinWords(n, a) };
      },
    });
    clearTimeout(timer); seq = -1;
    if (signed && ctx && ctx.refresh && alive()) ctx.refresh();
    return signed;
  }
  /* Any page may open the same ticket over itself (a player's page, a card): ConsoleSendTicket('1-61', 'Tern'). */
  window.ConsoleSendTicket = (to, name, ctx) => (PID.test(String(to || '')) ? sendTicket(ctx || null, String(to), name || null) : Promise.resolve(false));

  const LEVEL = { closed: 'CLOSED', permissioned: 'BY GRANT', member: 'ANY MEMBER' };
  const U64MAX = '18446744073709551615';
  /* The least a player must have infused to join without being asked or invited. */
  const minimumNode = v => (v == null || v === '' ? K.L('—') : String(v) === U64MAX ? K.L('NEVER') : String(v) === '0' ? K.L('NONE ASKED') : alpha(v, null, { exact: true }));
  function admit(ctx, R, d) {
    const g = d.g, back = scope('members', R), me = meOf(g), ms = d.membership;
    const top = n => head('MEMBERS', back, 'ADMIT' + (n ? ' ' + n : ''), K.sp(), R.gid ? guildLine(g.guild_id, 'hint') : null);
    if (ms.e) return K.stack(top(), K.failed(ms.e, ctx.refresh));
    if (!ms.v || ms.v.guild_id !== g.guild_id || !Array.isArray(ms.v.requests)) return K.stack(top(), K.failed('Membership could not be verified.', ctx.refresh));
    const reqs = ms.v.requests, sel = reqs.find(r => r.player_id === R.rest[1]) || reqs[0] || null, slot = K.col();
    const entry = STN.test(g.entry_substation_id || '') ? g.entry_substation_id : null;
    const owned = ((d.stations.v && d.stations.v.substations) || []).filter(s => s && s.owner === g.guild_id && STN.test(s.id || '') && s.id !== entry);
    let station = sel && STN.test(sel.substation_id || '') ? sel.substation_id : '';
    const opts = [['', 'ENTRY' + (entry ? ' · ' + entry : '')]].concat(owned.map(s => [s.id, K.up(s.name || s.id) + (s.name ? ' ' + s.id : '')]));
    if (station && !opts.some(o => o[0] === station)) opts.push([station, station]);
    const connect = K.sec('CONNECT TO', K.radios('ga-station', opts, station, id => { station = id; })); connect.classList.add('sx-flush');
    const pw = ms.v.power;
    const power = pw ? K.sec('ENTRY STATION', K.kv('STATION', pw.substation || '—'), K.kv('CONNECTIONS', pw.connections == null ? '—' : K.num(pw.connections)), K.kv('EACH NOW', K.watts(pw.share_now_mw)), K.kv('EACH AFTER', K.watts(pw.share_after_mw), 'warning')) : null;
    /* The chain's own gate: the guild's level for requests and invites, and the stake that joins without either. */
    const rule = K.sec('JOINING', K.kv('BY REQUEST', LEVEL[g.bypass_by_request] || '—'), K.kv('BY INVITE', LEVEL[g.bypass_by_invite] || '—'), K.kv('STAKE TO JOIN', minimumNode(g.join_minimum)),
      can(g, 'join_minimum').ok ? K.tight(K.link('CHANGE', scope('command', R, 'settings', 'joining'))) : null);
    const act = o => guildAct(ctx, slot, Object.assign({ g }, o));
    const inviteL = can(g, 'invite'), ask = K.sec('INVITE', inviteL.ok || can(g, 'join_proxy').ok ? stretch(K.btn('INVITE A PLAYER', 'secondary', scope('members', R, 'invite'))) : K.L(inviteL.why, 'warning'));
    const table = reqs.length ? K.table([['PLAYER', 44], ['ASKED', 24], ['DRAW', 32]], reqs.map(r => [label(r.player_id, r.name), since(r.since), r.draw_mw == null ? '—' : K.watts(r.draw_mw)]),
      { on: reqs.indexOf(sel), onRow: i => Shell.go(scope('members', R, 'admit', reqs[i].player_id)), doors: (r, i) => K.personDoors(reqs[i].player_id, reqs[i].planet_id, reqs[i].name) }) : K.empty('NO ONE WAITING');
    const card = sel ? K.sec(label(sel.player_id, sel.name), K.kv('LAST GUILD', GID.test(sel.guild_id || '') ? guildLink(sel.guild_id, () => Shell.dossier(sel.guild_id)) : '—'), K.kv('QUIET FOR', quiet(sel.quiet_blocks, ms.v.block_secs)), K.kv('DRAW', sel.draw_mw == null ? '—' : K.watts(sel.draw_mw)), K.tight(K.link('PLAYER CARD', () => Shell.dossier(sel.player_id)))) : null;
    const acts = sel ? [gated(g, 'deny', K.btn('DECLINE', 'destructive', () => act({ action: 'deny', args: { player: sel.player_id }, title: 'Decline request', verb: 'DECLINE', tone: 'destructive' }))),
      gated(g, 'approve', K.btn('ADMIT', 'primary', () => act({ action: 'approve', args: Object.assign({ player: sel.player_id }, station ? { substation: station } : {}), title: 'Admit member', verb: 'ADMIT' })))] : null;
    const out = K.grid('minmax(0, 1fr) 230px', K.stack(table, card), K.stack(connect, rule, power, ask));
    out.classList.add('gd-two');
    return K.stack(top(reqs.length), out, slot, K.row(K.sp(), acts));
  }

  /* ── Invite ──────────────────────────────────────────────────────────────
     One form for every invitation. It opens as the plain one (the entry rank, no rights); a rank and rights make an
     officer. It is made to a person: whoever is asked picks which of their accounts joins. A member already is set
     there and then; a code stands for a new account its holder made without Messages. */
  function invite(ctx, R, d) {
    const g = d.g, gid = g.guild_id, entry = Number(g.entry_rank) || 101, rankL = can(g, 'set_rank'), inviteL = can(g, 'invite'), name = gname(gid) || gid;
    const why = ownsIt(g) || rankL.ok ? null : rankL.why, closed = g.bypass_by_invite === 'closed', next = { rank: entry, rights: [] };
    let sel = null, code = null, text = '', seq = 0, timer = null, station = '';
    /* R4 #102: the act comes last in the right column, after RANK and MAY DO, which change it; INVITATION (what does not
       change with rank or rights) stays at the left under WHO. */
    const out = fill(), does = fill(), status = fill(), boxes = K.stack(), act = fill(), terms = K.stack(boxes, act, status);
    act.classList.add('gd-inviteact');
    ctx.cleanup(() => clearTimeout(timer));
    const top = K.stack(guildSwitch(R, g, [K.back('MEMBERS', scope('members', R)), K.L('INVITE A PLAYER')]));
    const paintTerms = () => put(boxes, I.rankBox({ rank: next.rank, entry, shut: why, change: v => { next.rank = v; draw(); }, better: n => aboveThem(d, n, sel && sel.player) }), I.rightsBox({ rights: next.rights, shut: why, change: v => { next.rights = v; draw(); } }));
    const rankWord = () => (next.rank === entry ? next.rank + ' · ENTRY' : String(next.rank)), rows = (...more) => [['GUILD', guildLine(gid)], ...more, ['RANK', rankWord(), 'primary'], I.mayWords(next.rights) ? ['MAY DO', I.mayWords(next.rights), 'primary'] : null, ['AS', g.founder ? label(g.founder.id, g.founder.label) : meOf(g)]];
    const admins = () => { if (next.rights.includes('admin')) I.foot(I.warn()); };
    const run = async (o, then) => { const p = Shell.ticket(o); admins(); const ok = await p; if (ok && ctx.alive()) Shell.go(then || scope('members', R)); };
    const owned = ((d.stations.v && d.stations.v.substations) || []).filter(x => x && x.owner === gid && STN.test(x.id || '') && x.id !== g.entry_substation_id);
    const connect = () => { if (!owned.length) return null; const c = K.col(K.L('CONNECT TO', 'hint'), ...K.radios('gi-station', [['', 'ENTRY' + (STN.test(g.entry_substation_id || '') ? ' · ' + g.entry_substation_id : '')]].concat(owned.slice(0, 5).map(x => [x.id, K.up(x.name || x.id) + (x.name ? ' ' + x.id : '')])), station, id => { station = id; })); return c; };
    /* What is done with the one picked. */
    function draw() {
      put(status);
      if (code) {
        const c = code, who2 = I.withId(c.holder, c.holder_name);
        put(act, stretch(K.btn('LET ' + I.person(c.holder, c.holder_name) + ' IN', 'primary', () => run({ title: 'Let them in', verb: 'LET IN', rows: rows(['NEW ACCOUNT OF', who2]), sign: async () => { const x = await S.inviteAdmit(gid, { code: text, rank: next.rank, rights: next.rights }); return { message: 'IN · ' + ((x && x.player) || '') }; } }), c.ok !== true || !!c.player)));
        return put(does, K.sec('LET THEM IN', K.kv('RANK', rankWord(), 'primary'), I.mayWords(next.rights) ? kvw('MAY DO', I.mayWords(next.rights), 'primary') : null, K.kv('OWNER', 'UNCHANGED'), c.why ? K.alert(K.up(c.why), 'destructive') : c.player ? K.alert(K.up(c.player + ' is in already'), 'default') : null));
      }
      if (!sel) { put(act, stretch(K.btn('INVITE', 'primary', () => {}, true))); return put(does, K.sec('INVITATION', K.kv('JOINS WITH', closed ? 'A NEW ACCOUNT' : 'THEIR OWN CHOICE'), K.kv('STANDS', '7 D'), K.kv('SENT IN', 'MESSAGES'), connect())); }
      const h = sel, n = I.person(h.player, h.name);
      if (h.can === 'member') {
        const was = I.known(h.rights), gives = next.rights.filter(x => !was.includes(x)), takes = was.filter(x => !next.rights.includes(x));
        put(act, stretch(K.btn('SET RANK AND RIGHTS', 'primary', async () => { put(status, K.loading('READING')); const x = await settle(I.setMember({ guild: gid, player: h.player, rank: next.rank, rights: next.rights })); if (!ctx.alive()) return; put(status, x.e ? K.failed(x.e) : null); if (x.v) openMember(R, h.player); }, !!why || (h.rank === next.rank && !gives.length && !takes.length))));
        return put(does, K.sec('A MEMBER ALREADY', K.kv('RANK', h.rank === next.rank ? String(h.rank) : h.rank + ' → ' + next.rank, 'primary'), gives.length ? kvw('GIVES', I.mayWords(gives), 'primary') : null, takes.length ? kvw('TAKES BACK', I.mayWords(takes), 'warning') : null, why ? K.L(why, 'warning') : null));
      }
      const open = h.can === 'ask' && (inviteL.ok || (closed && can(g, 'join_proxy').ok));
      put(does, K.sec('INVITATION', h.can === 'ask' ? [K.kv('JOINS WITH', closed ? 'A NEW ACCOUNT' : 'THEIR OWN CHOICE'), K.kv('STANDS', '7 D'), K.kv('SENT IN', 'MESSAGES'), connect(), open ? null : K.L(inviteL.why, 'warning')] : K.alert(K.up(h.why || 'Cannot be invited'), 'destructive')));
      put(act, stretch(K.btn('INVITE ' + n, 'primary', () => run({ title: 'Invite player', verb: 'INVITE', rows: rows(['PLAYER', I.withId(h.player, h.name)], station ? ['STATION', station] : null).filter(Boolean),
          sign: async () => { const x = await S.inviteSend({ guild: gid, to: h.player, rank: next.rank, rights: next.rights, station: station || null }); return { message: x && x.told === false ? 'INVITED · NOT TOLD IN MESSAGES' : 'INVITED' }; } }), !open)));
    }
    const choose = h => {
      sel = h;
      /* A member's own rank and rights stand in the boxes; anyone else starts from what was set. */
      if (h && h.can === 'member') { next.rank = h.rank == null ? entry : h.rank; next.rights = I.known(h.rights); }
      paintTerms(); draw();
    };
    function found(r) {
      code = r.code || null; sel = null;
      if (code) {
        put(out, I.rows(I.pickRow({ name: 'NEW ACCOUNT', sub: code.ok ? 'SIGNED BY ' + I.withId(code.holder, code.holder_name) : 'NOT PROVED', icon: 'guild', on: code.ok, bad: !code.ok })), code.ok ? I.tick('Made for ' + name) : null);
        return draw();
      }
      const hits = Array.isArray(r.hits) ? r.hits.slice(0, 4) : [];
      if (!hits.length) { put(out, K.L(K.up(r.why || 'Nobody found'), 'warning')); return draw(); }
      const paint = () => put(out, I.rows(...hits.map(h => I.pickRow({ name: I.person(h.player, h.name), pfp: h.pfp || null, on: h === sel && h.can !== '', bad: h === sel && h.can === '', act: () => { choose(h); paint(); },
        sub: [h.player, h.account ? (h.shared ? 'HELD BY MORE THAN ONE' : 'ACCOUNT OF ' + I.person(h.holder, h.holder_name)) : h.guild_name || (GID.test(h.guild || '') ? h.guild : 'NO GUILD'), h.member && h.rank != null ? 'RANK ' + h.rank : null].filter(Boolean).join(' · ') }))));
      choose(hits.length === 1 ? hits[0] : null); paint();
    }
    const look = wait => { clearTimeout(timer); const at = ++seq; code = null; sel = null; draw(); if (!text) return put(out); put(out, K.loading('LOOKING'));
      timer = setTimeout(async () => { const x = await settle(S.inviteLookup(gid, text)); if (at !== seq || !ctx.alive()) return; if (x.e) return put(out, K.failed(x.e)); found(x.v || {}); }, wait); };
    const asked = PID.test(R.rest[1] || '') ? R.rest[1] : '', field = input('Who to invite', 'NAME, ID, ADDRESS OR CODE', asked, v => { text = v.trim(); look(300); });
    paintTerms(); draw();
    if (asked) { text = asked; look(0); }
    const page = K.grid('minmax(0, 1fr) 312px', K.stack(K.sec('WHO', field, out), does), terms);
    page.classList.add('gd-two');
    return K.stack(top, page);
  }

  function ranks(ctx, R, d) {
    const g = d.g, back = scope('members', R), me = meOf(g), top = head('MEMBERS', back, 'RANKS', K.link('ACCESS', scope('access', R)), K.sp(), R.gid ? guildLine(g.guild_id, 'hint') : null), slot = K.col();
    const cmd = d.cmd && d.cmd.v, ladder = cmd && cmd.ladder, keys = [['rally', 'POST A RALLY'], ['direct', 'DIRECT THE CLUSTER'], ['publish', 'PUBLISH A PLAN']];
    const nameOf = id => playerName(d, id);
    const next = ladder ? { rally: ladder.rally, direct: ladder.direct, publish: ladder.publish } : {};
    let who2;
    if (d.cmd && d.cmd.e) who2 = K.sec('WHO MAY', K.failed(d.cmd.e, ctx.refresh));
    else if (!ladder || keys.some(([k]) => !Number.isInteger(ladder[k]))) who2 = K.sec('WHO MAY', K.empty(cmd ? 'NOT READ' : 'NOT YOUR GUILD'));
    else {
      const editable = cmd.me && cmd.me.rights && cmd.me.rights.set_ladder === true && cmd.owner === me;
      const save = K.btn('SAVE', 'primary', () => {
        const changed = keys.filter(([k]) => next[k] !== ladder[k]);
        confirm(ctx, { title: 'Rank thresholds', verb: 'PUBLISH', rows: changed.map(([k, text]) => [text, span(ladder[k]) + ' → ' + span(next[k]), 'primary']).concat([['AS', me]]),
          sign: async () => { await S.guildPermissionsUpdate({ guildId: g.guild_id, operator: me, before: ladder, next: Object.assign({}, next) }); return { message: 'THRESHOLDS PUBLISHED' }; } });
      });
      K.disable(save, true);
      who2 = K.sec('WHO MAY', ...keys.map(([k, text]) => (editable ? K.row(K.L(text, 'hint'), K.sp(), K.L('RANK 1–'), K.step(ladder[k], text + ': worst rank allowed', v => { next[k] = v; K.disable(save, keys.every(([x]) => next[x] === ladder[x])); }, 1, 101)) : K.kv(text, span(ladder[k])))),
        K.kv('SET THESE', 'OWNER ONLY'), ladder.by ? K.kv('LAST SET BY', who(ladder.by, nameOf(ladder.by))) : null, editable ? K.row(K.sp(), save) : null);
    }
    let entry = Number(g.entry_rank) || 101;
    const entrySec = K.sec('NEW MEMBERS', K.kv('ENTRY RANK', g.entry_rank == null ? '—' : String(g.entry_rank), 'primary'),
      K.row(K.step(entry, 'Entry rank', v => { entry = v; }, 1, 101), K.sp(), gated(g, 'entry_rank', K.name(K.btn('SET', 'secondary', () => guildAct(ctx, slot, { g, action: 'entry_rank', args: { rank: entry }, title: 'Entry rank', verb: 'SET', rows: [['ENTRY RANK', g.entry_rank + ' → ' + entry, 'primary']] })), 'Set: Entry rank'))),
      K.tight(K.link('ALL SETTINGS', scope('command', R, 'settings'))), slot);
    /* Every officer and every admin (D15): the count in the tag is the number of rows in the box, which scrolls. */
    const officers = (g.officers || []).slice().sort((a, b) => Number(a.rank) - Number(b.rank) || byId(a.player_id, b.player_id)), admins = (g.grants || []).filter(x => x.admin || x.owner).sort((a, b) => (b.owner ? 1 : 0) - (a.owner ? 1 : 0) || byId(a.player_id, b.player_id));
    const cov = g.permission_coverage || {};
    const out = K.grid('minmax(0, 1fr) minmax(0, 1fr)', K.stack(who2, entrySec),
      K.stack(K.sec('OFFICERS · ' + officers.length, officers.length ? scrollBox((t => { t.classList.add('gd-wartable'); return t; })(K.table([['PLAYER', 72], ['RANK', 28]], officers.map(o => [who(o.player_id, nameOf(o.player_id)), String(o.rank)]), { label: 'Officers' })), officers.length) : K.empty('NO OFFICERS')),
        K.sec('ADMINS · ' + (cov.direct === false ? '—' : admins.length), cov.direct === false ? K.alert(K.up(cov.direct_error || 'Not read'), 'warning') : admins.length ? scrollBox(K.col(...admins.map(a => K.tight(who(a.player_id, nameOf(a.player_id)), K.sp(), K.B(a.owner ? 'OWNER' : 'ADMIN', 'solid')))), admins.length) : K.empty('NO ADMINS'))));
    return K.stack(top, out);
  }

  function buyRank(ctx, R, d) {
    const g = d.g, back = scope('members', R), me = meOf(g), slot = K.col(), quoteBox = fill(K.empty('PICK A RANK'));
    let target = Math.max(1, (g.me && g.me.rank ? g.me.rank : Number(g.entry_rank) || 101) - 1), q = null, seq = 0;
    const buy = stretch(K.btn('BUY', 'primary', () => {
      if (!q) return;
      const quote = q;
      confirm(ctx, {
        title: quote.member ? 'Buy a rank' : 'Join by rank', verb: quote.member ? 'BUY' : 'JOIN AND BUY', refused: quote.ok === true ? null : quote.refusal || 'Refused.',
        rows: [['GUILD', guildLine(g.guild_id)], ['RANK', (quote.current_rank == null ? '—' : quote.current_rank) + ' → ' + quote.target_rank, 'primary'], ['PRICE', units(quote.price) + ' ' + tokenName(quote)], ['YOU HOLD', units(quote.balance) + ' ' + tokenName(quote)],
          !quote.member && quote.current_guild_id ? ['YOU LEAVE', guildLine(quote.current_guild_id, 'warning')] : null, ['AS', me || '—']].filter(Boolean),
        sign: async () => {
          if (quote.ok !== true) throw Error(quote.refusal || 'Refused.');
          const r = await S.guildRankPurchase({ guildId: g.guild_id, operator: me, quote });
          return { message: r.tx && r.tx !== '(pending)' ? 'SENT · ' + String(r.tx).slice(0, 12) : 'SENT · CONFIRMATION PENDING' };
        },
      });
    }));
    K.disable(buy, true);
    const tokenName = quote => K.up((quote.denom_info && quote.denom_info.display_name) || 'TOKENS');
    async function price() {
      const mine = ++seq; q = null; K.disable(buy, true);
      put(quoteBox, K.loading('READING THE PRICE'));
      try {
        const r = await S.guildRankQuote(g.guild_id, target);
        if (!ctx.alive() || mine !== seq) return;
        if (!r || r.guild_id !== g.guild_id || r.target_rank !== target || typeof r.price !== 'string') throw Error('Rank quote does not match this guild.');
        q = r;
        put(quoteBox, K.kv('PRICE', units(r.price) + ' ' + tokenName(r), 'primary'), K.kv('YOU HOLD', units(r.balance) + ' ' + tokenName(r)), K.kv('BEST RANK SOLD', Number(r.minimum_rank) > 0 ? String(r.minimum_rank) : '—'),
          r.refusal ? K.alert(K.up(r.refusal), 'destructive') : null);
        K.disable(buy, false);
      } catch (e) { if (ctx.alive() && mine === seq) put(quoteBox, K.failed(e, price)); }
    }
    const pick = K.sec('RANK', K.kv('YOURS', g.me && g.me.rank != null ? String(g.me.rank) : g.me && g.me.member ? '—' : 'NOT A MEMBER', 'primary'), K.L('TARGET RANK', 'hint'), K.step(target, 'Target rank', v => { target = v; price(); }, 1, 101));
    price();
    const sale = g.rank_sale, sold = sale && Number(sale.minimum_rank) > 0;
    return K.stack(head('MEMBERS', back, 'BUY A RANK', sale ? K.B(sold ? 'ON SALE' : 'NOT SOLD', sold ? 'solid' : 'default') : null, K.sp(), R.gid ? guildLine(g.guild_id, 'hint') : null),
      K.grid(3, pick, K.sec('PRICE', quoteBox, buy), K.sec('RANK SALE', K.kv('BASE', sale ? units(sale.base_price) : '—'), K.kv('STEP', sale ? units(sale.step_increase) : '—'), K.kv('BEST RANK SOLD', sold ? String(sale.minimum_rank) : '—'), K.kv('JOIN BY RANK', sale ? (sale.join_enabled ? 'YES' : 'NO') : '—'),
        can(g, 'rank_sale').ok ? K.tight(K.link('CHANGE', scope('command', R, 'settings', 'money'))) : null)), slot);
  }

  /* ═══ TOKEN ════════════════════════════════════════════════════════════ */
  function token(ctx, R) {
    const v = R.rest[0], mine = v === 'bank' || v === 'buy';
    ctx.load(async () => {
      const g = await readGuild(R.gid), me = g.operator || meOf(g);
      const [banks, stores, history, inventory, fund] = await Promise.all([settle(S.guildBanks()), settle(S.transferStores()), v ? { v: null } : settle(S.guildBankHistory(g.guild_id)),
        me && v !== 'send' ? settle(S.transferInventory(me)) : { v: null }, v === 'bank' ? settle(S.previewTransfer('fund', { guild: g.guild_id, ualpha: 0 })) : { v: null }]);
      /* R2: every holder of the token (mcp_token_holders); the main page only. */
      const holders = v ? { v: null } : await settle(S.tokenHolders(g.guild_id));
      for (const x of (banks.v && banks.v.banks) || []) learn(x.guild_id, x.name, true);
      const bank = banks.v && Array.isArray(banks.v.banks) ? banks.v.banks.find(b => b.guild_id === g.guild_id) : null;
      const store = stores.v && Array.isArray(stores.v.guilds) ? stores.v.guilds.find(s => s.guild_id === g.guild_id) : null;
      return { g, me, banks, stores, bank, store, history, inventory, fund, holders, series: (banks.v && banks.v.history && banks.v.history[g.guild_id]) || [] };
    }, d => (v === 'send' ? tokenSend(ctx, R, d) : v === 'bank' ? tokenBank(ctx, R, d) : v === 'buy' ? tokenBuy(ctx, R, d) : tokenMain(ctx, R, d)), 'READING THE TREASURY');
  }
  /* The token by its own name (T7: BLEEP, never "TOKENS" where a name is known): the denom registry's, as the bank
     row, the treasury and your own holdings each carry it. A guild's tag is the guild's, not its token's. */
  const tokenWord = d => {
    const denom = 'uguild.' + d.g.guild_id, named = list => { const a = (list || []).find(x => x && x.denom === denom); return (a && typeof a.display_name === 'string' && a.display_name.trim()) || null; };
    return K.up((d.bank && typeof d.bank.token_name === 'string' && d.bank.token_name.trim()) || named(d.store && d.store.assets) || named(d.inventory && d.inventory.v && d.inventory.v.assets) || 'TOKENS');
  };
  /* A holding in full, as Assets writes it: every place the chain keeps, none rounded away. */
  function unitsExact(v) {
    if (!(typeof v === 'string' ? /^\d+$/.test(v) : Number.isSafeInteger(v) && v >= 0)) return '—';
    const n = BigInt(v), frac = (n % 1000000n).toString().padStart(6, '0').replace(/0+$/, '');
    return (n / 1000000n).toLocaleString('en-US') + (frac ? '.' + frac : '');
  }
  /* Base units as a figure a form field takes back: no separators. */
  const typed = n => { const b = BigInt(n), frac = (b % 1000000n).toString().padStart(6, '0').replace(/0+$/, ''); return (b / 1000000n).toString() + (frac ? '.' + frac : ''); };
  /* T8: the backend's "needs 1-1 (Treasury on 0-1)" said as who signs: by name where one is known, the id beside it. */
  function signerNote(nh, g) {
    if (!nh) return null;
    const id = PID.test(nh.who_can || '') ? nh.who_can : null, name = id ? (nh.who_name && nh.who_name !== id ? nh.who_name : (g && g.names && g.names[id]) || null) : null;
    if (!id) return K.alert(K.up(nh.words || 'No held account signs this'), 'warning');
    const a = K.alert('ONLY ' + label(id, name) + ' SIGNS FOR THIS TREASURY', 'warning');
    a.title = String(nh.words || ''); a.dataset.signer = id;
    return a;
  }
  const ratio = b => (b && Number.isFinite(b.ratio) ? b.ratio.toLocaleString('en-US', { maximumSignificantDigits: 4 }) : '—');
  /* What a token is worth. A token worth a small fraction of an Alpha (Orbital Hydro's is 0.0000189) is read the
     other way round, as tokens to one Alpha; one worth a hundredth or more is read as Alpha per token. */
  function rateStat(d) {
    const b = d.bank, r = b && Number.isFinite(b.ratio) ? b.ratio : null;
    if (r == null || !(r > 0) || r >= 0.01) return alphaStat('EACH ' + tokenWord(d), r == null ? null : r * 1e6, 'primary');
    const supply = Number(exact(b, 'supply')), held = Number(exact(b, 'collateral'));
    const per = Number.isFinite(supply) && Number.isFinite(held) && held > 0 ? supply / held : 1 / r;
    return K.stat('ONE ALPHA BUYS', per >= 1e5 ? K.num(per) : Math.round(per).toLocaleString('en-US'), tokenWord(d), 'primary');
  }
  function tokenStats(d) {
    const b = d.bank, s = d.store;
    const treasury = alphaStat('TREASURY', s && s.vault_ualpha);
    if (s && s.vault_tokens != null) treasury.append(K.L(units(s.vault_tokens) + ' ' + tokenWord(d), 'hint'));
    return K.grid(4, K.stat('SUPPLY', units(exact(b, 'supply')), tokenWord(d)), alphaStat('IN THE BANK', b && b.collateral), rateStat(d), treasury);
  }

  /* ── The bank's arithmetic, as the chain does it (guild_cache.go BankRedeem / BankConvert at f6dc004):
     whole numbers, multiply then floor-divide, the fee = rate × amount rounded UP. `rate` is the guild's
     fee as the chain writes it ("0.050000000000000000"). Nothing here is a float. */
  const E18 = 10n ** 18n;
  function rateE18(text) {
    const m = /^(\d*)(?:\.(\d{0,18}))?$/.exec(String(text == null ? '' : text).trim());
    if (!m || (!m[1] && !m[2])) return null;
    return BigInt(m[1] || '0') * E18 + BigInt((m[2] || '').padEnd(18, '0') || '0');
  }
  const feeOf = (rate, amount) => { const p = rate * amount; return p / E18 + (p % E18 ? 1n : 0n); };
  const pool = b => { try { const c = BigInt(exact(b, 'collateral')), s = BigInt(exact(b, 'supply')); return c > 0n && s > 0n ? { c, s } : null; } catch (e) { return null; } };
  function redeemMath(bank, rateText, tokens) {
    const p = pool(bank), rate = rateE18(rateText);
    if (!p || rate == null) return null;
    const gross = BigInt(tokens) * p.c / p.s, fee = feeOf(rate, gross);
    return { gross, fee, net: gross - fee };
  }
  function convertMath(bank, rateText, ualpha) {
    const p = pool(bank), rate = rateE18(rateText);
    if (!p || rate == null) return null;
    const fee = feeOf(rate, BigInt(ualpha)), net = BigInt(ualpha) - fee;
    return { fee, net, tokens: net * p.s / p.c };
  }
  /* A fee as a percentage: "0.050000000000000000" → "5%". */
  function pct(text) {
    const r = rateE18(text);
    if (r == null) return '—';
    const whole = r / (E18 / 100n), frac = (r % (E18 / 100n)).toString().padStart(16, '0').replace(/0+$/, '').slice(0, 4);
    return whole + (frac ? '.' + frac : '') + '%';
  }
  const big = n => String(n);

  function tokenMain(ctx, R, d) {
    const g = d.g, slot = K.col(), fails = [d.banks.e, d.stores.e].filter(Boolean);
    const h = d.history.v, rows = h && h.guild_id === g.guild_id && Array.isArray(h.series) ? h.series.slice().reverse() : null;
    const activity = K.sec('MINTED AND BURNED · 30 D', d.history.e ? K.failed(d.history.e) : !rows ? K.failed('Token history unavailable.') : rows.length
      ? K.table([['WHEN', 34], ['MINTED', 22], ['BURNED', 22], ['SUPPLY', 22]], rows.slice(0, 8).map(r => [String(r.bucket).replace('T', ' ').replace(/(:\d\d):\d\dZ$/, '$1'), K.L(units(exact(r, 'minted')), Number(r.minted) > 0 ? 'primary' : null), K.L(units(exact(r, 'burned')), Number(r.burned) ? 'warning' : null), units(exact(r, 'supply'))]))
      : K.empty('NO TOKEN MOVEMENTS'));
    const assets = d.store && Array.isArray(d.store.assets) ? d.store.assets : null;
    const held = K.sec('IN THE TREASURY', assets ? (assets.length ? K.table([['ASSET', 56], ['HELD', 44]], assets.map(a => [K.up(a.display_name || a.denom), a.denom === 'ualpha' ? alpha(a.amount) : units(a.amount)])) : K.empty('EMPTY')) : K.empty('NOT YOURS TO READ'),
      K.tight(K.link('ALL YOUR HOLDINGS', '#assets/holdings')));
    let ua = '', tk = '';
    const signer = d.store && d.store.signs_as, none = d.store && d.store.none_held;
    const fees = K.sec('BANK', K.kv('FEE IN', pct(g.convert_in_fee)), K.kv('FEE OUT', pct(g.convert_out_fee)),
      K.row(K.btn('BUY', 'primary', scope('token', R, 'buy')), K.btn('REDEEM', 'secondary', scope('token', R, 'bank')), K.sp(), can(g, 'convert_in_fee').ok ? K.link('FEES', scope('command', R, 'settings', 'money')) : null));
    const mint = K.sec('MINT', K.L('ALPHA FROM THE TREASURY', 'hint'), input('Alpha from the treasury', '0', '', v => { ua = v; }), K.L(tokenWord(d) + ' TO MAKE', 'hint'), input(tokenWord(d) + ' to make', '0', '', v => { tk = v; }),
      K.kv('TO', 'TREASURY'), K.kv('SIGNS', signer ? K.up(signer.label || signer.id) : '—'), signerNote(none, g), slot,
      stretch(K.btn('MINT', 'primary', () => {
        let args;
        try { args = { guild: g.guild_id, ualpha: toBase(ua), amount_token: toBase(tk) }; } catch (e) { put(slot, K.alert(K.up(words(e)), 'warning')); return; }
        econAct(ctx, slot, { act: 'mint', args, me: d.me, title: 'Mint ' + tk + ' ' + tokenWord(d), verb: 'MINT' });
      })),
      K.row(K.link('SEND', scope('token', R, 'send')), K.sp(), K.link('FUND', scope('token', R, 'bank'))));
    /* C: EACH <TOKEN> over the days the app has kept (an hourly sample of the bank), with the mints and burns of the
       token history named under it. */
    /* A token worth a small fraction of an Alpha is drawn the other way round, as tokens to one Alpha (rateStat's rule). */
    const ratios = d.series.map(p => Number(p.ratio)).filter(v => Number.isFinite(v) && v > 0), flip = ratios.length && Math.max(...ratios) < 0.01;
    const line = flip ? ratios.map(v => 1 / v) : ratios, hist = (rows || []).slice().reverse(), fig = v => (flip ? K.num(Math.round(v)) : Number(v.toPrecision(3)).toString());
    const marks = hist.filter(x => Number(x.minted) > 0 || Number(x.burned) < 0).slice(-3).map(x => K.L((Number(x.minted) > 0 ? 'MINT ' + units(exact(x, 'minted')) : 'BURN ' + units(String(-BigInt(exact(x, 'burned') || '0')))) + ' · ' + day(Date.parse(x.bucket)), Number(x.minted) > 0 ? 'accent' : 'warning'));
    const price = K.sec((flip ? 'TO ONE ALPHA' : 'PRICE IN ALPHA') + (d.series.length ? ' · SINCE ' + day(d.series[0].ts_ms) : ''), line.length > 1 ? [K.row(K.col(K.L(fig(Math.max(...line)), 'hint'), K.sp(), K.L(fig(Math.min(...line)), 'hint')), K.stepline(line, 44, null, flip ? 'Tokens to one Alpha' : 'Price in Alpha')),
      (m => { m.style.flexWrap = 'wrap'; m.style.gap = 'var(--spacing-md)'; return m; })(K.tight(K.L(day(d.series[0].ts_ms), 'hint'), K.sp(), ...marks, K.sp(), K.L('NOW', 'hint')))] : K.empty('NO HISTORY YET'));
    price.dataset.sec = 'PRICE';
    /* SEIZE (GuildBankConfiscateAndBurn): from a holder, member or not; the backend previews whether you may, and how much they hold. */
    let from = '', amt = '';
    const seizeSlot = K.col();
    const seize = K.sec('SEIZE ' + tokenWord(d), input('Seize from', 'PLAYER OR GUILD ID', '', v => { from = v.trim(); }), K.row(input('Amount to seize', '0', '', v => { amt = v; }), K.L(tokenWord(d), 'hint')), seizeSlot,
      K.row(K.sp(), K.btn('SEIZE', 'destructive', async () => {
        let n;
        if (!/^[01]-\d{1,9}$/.test(from) && !/^structs1[0-9a-z]{6,}$/.test(from)) return put(seizeSlot, K.alert('ENTER A PLAYER OR GUILD ID', 'warning'));
        try { n = asked(amt, 'AMOUNT TO SEIZE'); } catch (e) { return put(seizeSlot, K.alert(K.up(words(e)), 'warning')); }
        put(seizeSlot, K.loading('READING PREVIEW'));
        let p;
        try { p = await S.guildConfiscatePreview(g.guild_id, from, n); } catch (e) { if (ctx.alive()) put(seizeSlot, K.failed(e)); return; }
        if (!ctx.alive()) return;
        if (!p || p.ok !== true) return put(seizeSlot, K.alert(K.up(String(((p && p.problems) || [])[0] || 'Refused.')), 'destructive'));
        put(seizeSlot);
        confirm(ctx, { title: p.title || 'Seize tokens', rows: (p.rows || []).concat([['CANNOT BE UNDONE', '', 'warning']]), verb: p.verb || 'SEIZE', tone: p.tone || 'destructive', note: (p.warnings || [])[0] || null,
          sign: async () => { const x = await p.sign(); return { message: 'SEIZED' + (x && x.tx ? ' · ' + String(x.tx).slice(0, 12) : '') }; } });
      })));
    seize.dataset.sec = 'SEIZE';
    /* One trade box: BUY · REDEEM · CONVERT, each the bank's own form in place. */
    const mode = ['buy', 'redeem', 'convert'].includes(tradeMode) ? tradeMode : 'buy';
    const trade = K.sec('TRADE AT THE BANK', K.chips(...[['buy', 'BUY'], ['redeem', 'REDEEM'], ['convert', 'CONVERT']].map(([k, w]) => chip(w, k === mode, () => { tradeMode = k; ctx.refresh(); }))),
      mode === 'redeem' ? tokenBank(ctx, R, d, true) : tokenBuy(ctx, R, d, mode));
    trade.dataset.sec = 'TRADE';
    const out = K.grid('minmax(0, 1fr) 252px', K.stack(price, holdersSec(ctx, d), activity, held, seize), K.stack(trade, fees, mint));
    out.classList.add('gd-two');
    return K.stack(guildBar(R, d.g, door('Guild messages')), fails.map(e => K.failed(e, ctx.refresh)), tokenStats(d), out);
  }
  let tradeMode = 'buy';
  /* R2: HOLDERS — every holder of the token, largest first, each by name with its guild (one who holds it from another
     guild is LEFT → that guild), the share, and SEIZE of the whole holding (the backend's own preview, then the ticket). */
  const HOLDER_ROWS = 6;
  function holdersSec(ctx, d) {
    const g = d.g, h = d.holders || { v: null }, coin = tokenWord(d);
    const done = (title, ...kids) => { const s = K.sec(title, ...kids); s.dataset.sec = 'HOLDERS'; return s; };
    if (h.e) return done('HOLDERS', K.failed(h.e, ctx.refresh));
    const list = h.v && h.v.guild_id === g.guild_id && Array.isArray(h.v.holders) ? h.v.holders : null;
    if (!list) return done('HOLDERS', K.empty('NOT READ'));
    const big = x => { try { return BigInt(String(x == null ? '0' : x)); } catch (e) { return 0n; } };
    const treasury = list.find(x => x.treasury), outside = big(h.v.total) - big(treasury && treasury.amount);
    const me = d.me, note = K.col(), body = K.col();
    let query = '';
    const nameOf = x => (x.kind === 'address' ? (x.known === false ? 'NOT READ' : 'OUTSIDE THE GAME') : x.treasury ? 'THE TREASURY' : x.kind === 'guild' ? K.up(x.name || gname(x.id) || x.id) : label(x.id, x.name));
    const share = x => (Number.isFinite(x.share) ? (x.share * 100 >= 10 ? Math.round(x.share * 100) : (x.share * 100).toFixed(1)) + '%' : '—');
    const guildCell = x => {
      if (x.kind === 'address') return K.L('—', 'hint');
      if (x.treasury) return K.B('GUILD', 'solid');
      if (!x.guild_id) return K.L('—', 'hint');
      const nm = K.up(x.guild_name || gname(x.guild_id) || x.guild_id), tone = x.stance === 'rival' ? 'destructive' : null;
      if (x.member === false) { const b = K.B('LEFT → ' + nm, x.stance === 'rival' ? 'destructive' : 'warning'); b.title = x.guild_id; b.dataset.left = x.guild_id; return b; }
      const l = K.L(nm, tone || 'hint'); l.classList.add('el'); l.title = x.guild_id; return l;
    };
    const seize = async x => {
      const from = x.kind === 'address' ? x.address : x.id;
      put(note, K.loading('READING PREVIEW'));
      let p;
      try { p = await S.guildConfiscatePreview(g.guild_id, from, x.amount); } catch (e) { if (ctx.alive()) put(note, K.failed(e)); return; }
      if (!ctx.alive()) return;
      if (!p || p.ok !== true || (p.problems && p.problems.length)) return put(note, K.alert(K.up(String(((p && p.problems) || [])[0] || 'Refused.')), 'destructive'));
      put(note);
      confirm(ctx, { title: p.title || 'Seize tokens', rows: [['FROM', nameOf(x), 'destructive'], ['HOLDS', units(x.amount) + ' ' + coin]].concat((p.rows || []).filter(r => !/^(FROM|HOLDS)$/.test(String(r[0])))).concat([['CANNOT BE UNDONE', '', 'warning']]),
        verb: p.verb || 'SEIZE', tone: p.tone || 'destructive', note: (p.warnings || [])[0] || null,
        sign: async () => { const r = await p.sign(); return { message: 'SEIZED' + (r && r.tx ? ' · ' + String(r.tx).slice(0, 12) : '') }; } });
    };
    const act = x => (x.treasury ? K.L('GUILD', 'hint') : x.kind === 'player' && x.id === me ? K.L('YOU', 'primary') : K.name(K.link('SEIZE', () => seize(x), 'destructive'), 'Seize from ' + nameOf(x)));
    const paint = () => {
      const q = query, shown = q ? list.filter(x => [x.name, x.id, x.guild_name, x.address].some(t => t && String(t).toLowerCase().includes(q))) : list;
      if (!shown.length) return put(body, K.empty(q ? 'NOBODY BY THAT NAME' : 'NOBODY HOLDS IT'));
      const top = shown.slice(0, HOLDER_ROWS), rest = shown.slice(HOLDER_ROWS), restSum = rest.reduce((n, x) => n + big(x.amount), 0n);
      const rows = top.map(x => [x.kind === 'player' ? K.link(nameOf(x), () => Shell.open(x.id)) : x.kind === 'guild' && !x.treasury ? K.link(nameOf(x), () => Shell.open(x.id)) : K.L(nameOf(x), x.kind === 'address' ? 'hint' : null), guildCell(x), units(x.amount), share(x), act(x)]);
      if (rest.length) rows.push([K.L(K.num(rest.length) + ' MORE', 'hint'), '', units(restSum.toString()), '', '']);
      put(body, K.table([['HOLDER', 30], ['GUILD', 24], ['HELD', 18], ['SHARE', 12], ['', 16]], rows, { label: 'Holders of ' + coin }));
    };
    const find = input('Find a holder', 'FIND', '', t => { query = String(t || '').trim().toLowerCase(); paint(); });
    paint();
    return done('HOLDERS · ' + units(outside.toString()) + ' ' + coin + ' OUTSIDE THE TREASURY', find, body, note, h.v.truncated ? K.L('THE FIRST ' + K.num(list.length) + ' READ', 'hint') : null);
  }

  function tokenSend(ctx, R, d) {
    const g = d.g, back = scope('token', R), top = head('TOKEN', back, 'SEND FROM THE TREASURY', K.sp(), R.gid ? guildLine(g.guild_id, 'hint') : null), s = d.store, slot = K.col();
    if (d.stores.e) return K.stack(top, K.failed(d.stores.e, ctx.refresh));
    if (!s) return K.stack(top, K.empty('NOT YOUR TREASURY'));
    const assets = (s.assets || []).filter(a => a.sendable !== false);
    let hit = null, denom = (assets[0] && assets[0].denom) || 'ualpha', amount = '', seq = 0, timer = null;
    ctx.cleanup(() => clearTimeout(timer));
    const found = K.col();
    /* C2: a recipient by name; an address outside the game is never written out. */
    const hitName = h => (h.kind === 'address' ? 'OUTSIDE THE GAME' : K.up(h.name || h.id || '—'));
    const paintHits = hits => put(found, ...(hits.length ? hits.slice(0, 5).map(h => {
      const b = K.bxrow(h.kind === 'player' ? K.pp(h.pfp, 20) : K.ibox(h.kind === 'guild' ? 'guild' : 'key', null, 20), K.col(K.L(hitName(h)), K.L(h.kind === 'address' ? 'CHECKED · NO PLAYER' : K.up(h.id + (h.guild_name ? ' · ' + h.guild_name : '')), 'hint')), K.sp(),
        hit && hit.to === h.to ? K.ic('success', 'sm', 'accent-primary') : K.link('PICK', () => { hit = h; paintHits(hits); after(); }));
      b.style.minHeight = '30px'; if (hit && hit.to === h.to) b.classList.add('sx-on');
      return b;
    }) : [K.empty('NO ONE FOUND')]));
    const field = input('Send to', 'NAME, ID, ADDRESS OR VAULT', '', q => {
      const mine = ++seq; hit = null; after(); clearTimeout(timer);
      if (q.trim().length < 2) { put(found); return; }
      put(found, K.loading('LOOKING'));
      timer = setTimeout(async () => {
        try { const r = await S.sendLookup(q.trim()); if (!ctx.alive() || mine !== seq) return; (r.hits || []).length ? paintHits(r.hits) : put(found, K.empty(K.up(r.why || 'NO ONE FOUND'))); }
        catch (e) { if (ctx.alive() && mine === seq) put(found, K.failed(e)); }
      }, 150);
    });
    const name = a => K.up(a.display_name || (a.denom === 'ualpha' ? 'ALPHA' : a.denom));
    const afterBox = fill();
    const go = K.btn('SEND', 'primary', () => {
      let base;
      try { base = toBase(amount); } catch (e) { put(slot, K.alert(K.up(words(e)), 'warning')); return; }
      econAct(ctx, slot, { act: 'guild_send', args: { guild: g.guild_id, denom, to: [{ to: hit.to, amount: base }] }, me: d.me, title: 'Send from the treasury', verb: 'SEND' });
    });
    function after() {
      const a = assets.find(x => x.denom === denom);
      let sends = null; try { sends = amount.trim() ? toBase(amount) : null; } catch (e) { sends = null; }
      /* A 200 px box: each label stands over its value, so "TREASURY HOLDS" and a long recipient are both read whole. */
      put(afterBox, over('TREASURY HOLDS', a ? (denom === 'ualpha' ? alpha(a.amount) : units(a.amount)) : '—'),
        over('SENDS', sends == null || !a ? '—' : denom === 'ualpha' ? alpha(sends, 'primary', { exact: true }) : units(sends) + ' ' + name(a), 'primary'),
        over('TO', hit ? hitName(hit) : '—', hit ? 'primary' : null),
        over('SIGNED BY', s.signs_as ? K.up(s.signs_as.label || s.signs_as.id) : '—'), K.L('CANNOT BE UNDONE', 'warning'));
      K.disable(go, !hit || !amount.trim() || !s.signs_as);
    }
    const what = K.sec('SEND', assets.length ? K.radios('gs-denom', assets.map(a => [a.denom, name(a)]), denom, id => { denom = id; after(); }) : K.empty('NOTHING TO SEND'), input('Amount', 'AMOUNT', '', v => { amount = v; after(); }));
    after();
    return K.stack(top, signerNote(s.none_held, g), K.grid('minmax(0, 1fr) 210px 200px', K.sec('TO', field, found), what, K.sec('AFTER', afterBox)), slot, K.row(K.sp(), K.btn('CANCEL', 'secondary', back), go));
  }

  /* The signer for an act on your own tokens; a refusal in the backend's words when no held account can. */
  async function ownSigner(ctx, slot, me) {
    put(slot, K.loading('READING THE SIGNER'));
    let signer;
    try { signer = await S.redemptionSigner(me); } catch (e) { if (ctx.alive()) put(slot, K.failed(e)); return null; }
    if (!ctx.alive()) return null;
    put(slot);
    return { signer, refusal: signer && signer.held === true && signer.id ? null : (signer && signer.words) || 'No held identity can sign this.' };
  }
  /* The bank's own figures for the ticket when it will give them; the room's arithmetic (the same rule) when it will not. */
  async function bankQuote(gid, act, amount, from) {
    const q = await settle(S.guildBankQuote(gid, act, amount, from || null));
    return q.v && q.v.ok === true && q.v.act === act && q.v.guild_id === gid ? q.v : null;
  }

  function tokenBank(ctx, R, d, compact) {
    const g = d.g, back = scope('token', R), denom = 'uguild.' + g.guild_id, slotR = K.col(), slotF = K.col();
    const coin = d.inventory.v && Array.isArray(d.inventory.v.assets) ? d.inventory.v.assets.find(a => a.denom === denom && !a.retained) : null;
    const mineAlpha = d.inventory.v && Array.isArray(d.inventory.v.assets) ? d.inventory.v.assets.find(a => a.denom === 'ualpha' && !a.retained) : null;
    let amt = '', floor = '', floorSet = false;
    const get = fill();
    /* The chain refuses a redemption with no floor (minAmountAlpha must be above 0): the field opens on the
       quote, and stays the player's own once they type in it (F2). */
    const least = input('Least Alpha you accept', '0', '', v => { floor = v; floorSet = true; });
    /* What the bank pays: the share of the collateral, less the guild's fee out (D-12). */
    const figure = () => { let n = null; try { n = toBase(amt); } catch (e) { return null; } return redeemMath(d.bank, g.convert_out_fee, n); };
    const est = () => {
      const m = figure();
      if (!floorSet) { floor = m && m.net > 0n ? typed(m.net) : ''; least.field.value = floor; }
      put(get, K.kv('SHARE OF THE BANK', m ? alpha(big(m.gross), null, { exact: true }) : '—'), K.kv('FEE OUT · ' + pct(g.convert_out_fee), m ? alpha(big(m.fee), m.fee > 0n ? 'warning' : null, { exact: true }) : '—'),
        K.kv('YOU GET', m ? alpha(big(m.net), 'primary', { exact: true }) : '—'));
    };
    est();
    const redeem = K.sec('REDEEM · ' + tokenWord(d), input(tokenWord(d) + ' to redeem', tokenWord(d), '', v => { amt = v; est(); }), K.kv('YOU HOLD', d.inventory.e ? 'NOT READ' : (coin ? unitsExact(exact(coin, 'amount')) : '0') + ' ' + tokenWord(d)), get,
      K.L('LEAST ALPHA YOU ACCEPT', 'hint'), least, slotR,
      stretch(K.btn('REDEEM', 'secondary', async () => {
        let plan;
        try { plan = { operator: d.me, player: d.me, denom, amount: asked(amt, tokenWord(d) + ' TO REDEEM'), minimum: asked(floor, 'LEAST ALPHA YOU ACCEPT') }; } catch (e) { put(slotR, K.alert(K.up(words(e)), 'warning')); return; }
        const s = await ownSigner(ctx, slotR, d.me);
        if (!s) return;
        plan.signer = s.signer;
        put(slotR, K.loading('READING PREVIEW'));
        const q = await bankQuote(g.guild_id, 'redeem', plan.amount), m = q ? { gross: BigInt(q.gross), fee: BigInt(q.fee), net: BigInt(q.net) } : redeemMath(d.bank, g.convert_out_fee, plan.amount);
        if (!ctx.alive()) return;
        put(slotR);
        const short = m && m.net < BigInt(plan.minimum);
        confirm(ctx, { title: 'Redeem ' + tokenWord(d), verb: 'REDEEM', refused: s.refusal,
          rows: [['BURNS', amt + ' ' + tokenWord(d), 'warning'], ['SHARE OF THE BANK', m ? alpha(big(m.gross), null, { exact: true }) : '—'], ['FEE OUT · ' + pct(q ? q.fee_rate : g.convert_out_fee), m ? alpha(big(m.fee), null, { exact: true }) : '—'],
            ['YOU GET', m ? alpha(big(m.net), 'primary', { exact: true }) : '—'], ['AT LEAST', alpha(plan.minimum, short ? 'destructive' : null, { exact: true })], short ? ['FLOOR', 'ABOVE THE ESTIMATE', 'destructive'] : null,
            ['FROM', d.me], ['AS', s.refusal ? '—' : K.up(plan.signer.label || plan.signer.id)], s.refusal ? null : ['CANNOT BE UNDONE', '', 'warning']],
          sign: async () => { if (s.refusal) throw Error(s.refusal); const r = await S.redeemTokens(plan, () => true); if (!r || r.ok !== true) throw Error('Redemption not confirmed.'); return { message: r.tx && r.tx !== '(pending)' ? 'REDEEMED · ' + String(r.tx).slice(0, 12) : 'SENT · CONFIRMATION PENDING' }; } });
      })));
    if (compact) return redeem;
    const options = d.fund.v && Array.isArray(d.fund.v.options) ? d.fund.v.options : [];
    let from = (options.find(o => o.can_pay) || {}).id || '', fa = '';
    const purses = options.length ? K.radios('gb-from', options.slice(0, 4).map(o => [o.id, K.up(o.name || o.id)]), from, id => { from = id; }).map((n, i) => {
      if (!options[i].can_pay) n.querySelector('input').disabled = true;
      return K.tight(n, K.sp(), alpha(options[i].balance_ualpha));
    }) : null;
    const fundSec = K.sec('FUND THE TREASURY', input('Alpha to add', 'ALPHA', '', v => { fa = v; }), K.kv('YOU HAVE', d.inventory.e ? 'NOT READ' : mineAlpha ? alpha(mineAlpha.amount) : '—'),
      d.fund.e ? K.failed(d.fund.e) : purses || K.empty('NO PURSE CAN FUND'),
      slotF, stretch(K.btn('FUND', 'primary', () => {
        let args;
        try { if (!from) throw Error('Pick a purse to fund from.'); args = { guild: g.guild_id, ualpha: toBase(fa), from }; } catch (e) { put(slotF, K.alert(K.up(words(e)), 'warning')); return; }
        econAct(ctx, slotF, { act: 'fund', args, me: d.me, title: 'Fund the treasury', verb: 'FUND' });
      })));
    const line = d.series.map(p => p.collateral).filter(Number.isFinite), first = line[0], last = line[line.length - 1];
    const chart = K.sec('BANK · ' + (d.series.length ? K.ago(d.series[0].ts_ms) : '—'), line.length > 1 ? K.stepline(line, 48, null, 'Alpha in the bank') : K.empty('NO HISTORY YET'),
      K.kv('THEN', line.length ? alpha(first) : '—'), K.kv('NOW', line.length ? alpha(last, last >= first ? 'primary' : 'warning') : '—'), K.tight(K.link('BUY', scope('token', R, 'buy')), K.sp(), K.link('ALL GUILD BANKS', '#lab/dossier/' + enc(g.guild_id))));
    return K.stack(head('TOKEN', back, 'BANK', K.sp(), R.gid ? guildLine(g.guild_id, 'hint') : null), [d.banks.e].filter(Boolean).map(e => K.failed(e, ctx.refresh)), tokenStats(d), K.grid(3, redeem, fundSec, chart));
  }

  /* Buy the guild's token at its bank (M-05): with Alpha, or with another guild's token you hold. The chain mints
     against the Alpha left after the fee in; a token-to-token buy redeems the first token (its fee out) and
     converts the Alpha that leaves (this guild's fee in), in one message. */
  function tokenBuy(ctx, R, d, compact) {
    const g = d.g, back = scope('token', R), slot = K.col(), denom = 'uguild.' + g.guild_id;
    const top = head('TOKEN', back, 'BUY ' + tokenWord(d), K.sp(), R.gid ? guildLine(g.guild_id, 'hint') : null);
    const inv = d.inventory.v && Array.isArray(d.inventory.v.assets) ? d.inventory.v.assets.filter(a => !a.retained) : [];
    const banks = (d.banks.v && d.banks.v.banks) || [];
    const purses = [{ id: 'ualpha', word: 'ALPHA', held: (inv.find(a => a.denom === 'ualpha') || {}).amount, gid: null }]
      .concat(inv.filter(a => /^uguild\.0-\d{1,9}$/.test(a.denom) && a.denom !== denom && Number(a.amount) > 0 && banks.some(b => b.guild_id === a.denom.slice(7)))
        .map(a => ({ id: a.denom, word: K.up(a.display_name || a.denom), held: a.amount, gid: a.denom.slice(7) })));
    let pay = compact === 'convert' && purses[1] ? purses[1].id : 'ualpha', amt = '', floor = '', floorSet = false;
    const facts = fill(), purse = () => purses.find(p => p.id === pay);
    /* The chain refuses a buy with no floor (minAmountToken must be above 0): the field opens on the quote,
       and stays the player's own once they type in it (F2). */
    const least = input('Least ' + tokenWord(d) + ' you accept', '0', '', v => { floor = v; floorSet = true; });
    function figure(n) {
      const p = purse();
      if (!p.gid) { const m = convertMath(d.bank, g.convert_in_fee, n); return m && { fee: m.fee, net: m.net, tokens: m.tokens, out: null }; }
      /* The other guild's fee out is read with its bank: its overview is not this screen's. */
      const other = banks.find(b => b.guild_id === p.gid), rate = otherFees.get(p.gid);
      const out = rate == null ? null : redeemMath(other, rate, n), m = out && convertMath(d.bank, g.convert_in_fee, out.net);
      return m && { fee: m.fee, net: m.net, tokens: m.tokens, out };
    }
    const otherFees = new Map();
    async function needFees() {
      const p = purse();
      if (!p.gid || otherFees.has(p.gid)) return;
      const o = await settle(S.guildOverview(p.gid));
      if (o.v && o.v.guild_id === p.gid) otherFees.set(p.gid, o.v.convert_out_fee);
      if (ctx.alive()) est();
    }
    function est() {
      const p = purse();
      let n = null; try { n = toBase(amt); } catch (e) { n = null; }
      const m = n == null ? null : figure(n);
      if (!floorSet) { floor = m && m.tokens > 0n ? typed(m.tokens) : ''; least.field.value = floor; }
      put(facts,
        K.kv('YOU HOLD', d.inventory.e ? 'NOT READ' : p.held == null ? '0' : p.gid ? units(p.held) + ' ' + p.word : alpha(p.held, null, { exact: true })),
        p.gid ? [K.kv('ITS BANK PAYS', m ? alpha(big(m.out.gross), null, { exact: true }) : '—'), K.kv('ITS FEE OUT · ' + pct(otherFees.get(p.gid)), m ? alpha(big(m.out.fee), null, { exact: true }) : '—')] : null,
        K.kv('FEE IN · ' + pct(g.convert_in_fee), m ? alpha(big(m.fee), m.fee > 0n ? 'warning' : null, { exact: true }) : '—'),
        K.kv('BUYS WITH', m ? alpha(big(m.net), null, { exact: true }) : '—'),
        K.kv('YOU GET', m ? units(big(m.tokens)) + ' ' + tokenWord(d) : '—', 'primary'));
      needFees();
    }
    const pick = K.sec('PAY WITH', K.radios('gt-pay', purses.map(p => [p.id, p.word]), pay, id => { pay = id; est(); }));
    pick.classList.add('sx-flush');
    const form = K.sec('AMOUNT', input('Amount to pay', '0', '', v => { amt = v; est(); }), facts, K.L('LEAST ' + tokenWord(d) + ' YOU ACCEPT', 'hint'), least, slot,
      stretch(K.btn('BUY', 'primary', async () => {
        const p = purse();
        let plan;
        try { plan = { operator: d.me, guildId: g.guild_id, amount: asked(amt, 'AMOUNT TO PAY'), minimum: asked(floor, 'LEAST ' + tokenWord(d) + ' YOU ACCEPT'), fromDenom: p.gid ? p.id : null }; } catch (e) { put(slot, K.alert(K.up(words(e)), 'warning')); return; }
        const s = await ownSigner(ctx, slot, d.me);
        if (!s) return;
        put(slot, K.loading('READING PREVIEW'));
        const q = await bankQuote(g.guild_id, p.gid ? 'convert_token' : 'convert', plan.amount, p.gid);
        if (!ctx.alive()) return;
        put(slot);
        const local = figure(plan.amount);
        const m = q ? { fee: BigInt(p.gid ? q.in.fee : q.fee), net: BigInt(p.gid ? q.in.net_alpha : q.net_alpha), tokens: BigInt(q.tokens_out), out: p.gid ? { gross: BigInt(q.out.gross), fee: BigInt(q.out.fee) } : null } : local;
        const short = m && m.tokens < BigInt(plan.minimum);
        confirm(ctx, { title: 'Buy ' + tokenWord(d), verb: 'BUY', refused: s.refusal || (m ? null : 'This bank has no rate yet.'),
          rows: [['GUILD', guildLine(g.guild_id)], ['PAYS', p.gid ? amt + ' ' + p.word : alpha(plan.amount, 'warning', { exact: true })],
            m && m.out ? ['ITS FEE OUT', alpha(big(m.out.fee), null, { exact: true })] : null,
            ['FEE IN · ' + pct(q ? (p.gid ? q.in.fee_rate : q.fee_rate) : g.convert_in_fee), m ? alpha(big(m.fee), null, { exact: true }) : '—'],
            ['YOU GET', m ? units(big(m.tokens)) + ' ' + tokenWord(d) : '—', 'primary'], ['AT LEAST', units(plan.minimum) + ' ' + tokenWord(d), short ? 'destructive' : null], short ? ['FLOOR', 'ABOVE THE ESTIMATE', 'destructive'] : null,
            ['AS', s.refusal ? '—' : K.up(s.signer.label || s.signer.id)], s.refusal ? null : ['CANNOT BE UNDONE', '', 'warning']],
          sign: async () => { const r = await S.convertTokens(plan, () => true); if (!r || r.ok !== true) throw Error('Purchase not confirmed.'); return { message: r.tx && r.tx !== '(pending)' ? 'BOUGHT · ' + String(r.tx).slice(0, 12) : 'SENT · CONFIRMATION PENDING' }; } });
      })));
    est();
    const bankSec = K.sec('BANK', K.kv('FEE IN', pct(g.convert_in_fee)), K.kv('FEE OUT', pct(g.convert_out_fee)), K.kv('YOU HOLD', d.inventory.e ? 'NOT READ' : (own => (own ? unitsExact(exact(own, 'amount')) : '0'))(inv.find(a => a.denom === denom)) + ' ' + tokenWord(d)),
      K.tight(K.link('REDEEM', scope('token', R, 'bank')), K.sp(), K.link('ALL YOUR HOLDINGS', '#assets/holdings')));
    if (compact) return K.stack(compact === 'convert' && purses.length < 2 ? K.empty('NO OTHER TOKEN HELD') : pick, !pool(d.bank) ? K.alert('THIS BANK HAS NO RATE YET', 'warning') : null, form);
    return K.stack(top, [d.banks.e].filter(Boolean).map(e => K.failed(e, ctx.refresh)), tokenStats(d), !pool(d.bank) ? K.alert('THIS BANK HAS NO RATE YET', 'warning') : null, K.grid(3, pick, form, bankSec));
  }

  /* ═══ DIPLOMACY ════════════════════════════════════════════════════════ */
  const dipState = { q: '', f: 'all' };
  function diplomacy(ctx, R) {
    if (R.rest[0] === 'targets') return R.gid ? targets(ctx, R) : Shell.go('#guild/diplomacy');
    /* A guild opened from Diplomacy is its ONE page, in place (C, round 5): the old address lands there once. */
    if (R.gid) { const to = '#guild/diplomacy/@' + R.gid; try { history.replaceState(history.state, '', to); } catch (e) { /* the address moves on */ } setTimeout(() => Shell.go(to), 0); ctx.host.append(K.loading('READING')); return; }
    ctx.load(async () => {
      const [all, banks, one] = await Promise.all([S.guildDiplomacy(undefined, '14d'), settle(S.guildBanks()), R.gid ? settle(S.guildDiplomacy(R.gid, '14d')) : { v: null }]);
      if (!all || !Array.isArray(all.guilds) || !all.lists) throw Error('Diplomacy response unavailable.');
      const known = ((banks.v && banks.v.banks) || []).filter(b => GID.test(b.guild_id || ''));
      for (const b of known) learn(b.guild_id, b.name, true);
      /* Every guild on chain. The banks alone left out each guild that has no token yet. */
      const every = (Array.isArray(all.directory) ? all.directory : []).filter(g => g && GID.test(g.guild_id || ''));
      for (const g of every) learn(g.guild_id, g.name);
      /* A guild a founder of yours holds is yours, not a guild to take a stance on. */
      const held = await heldFounders();
      return { all, one, known: known.concat(every).map(b => b.guild_id).filter(id => !held.has(id)) };
    }, d => {
      const lists = d.all.lists, sel = R.gid;
      for (const r of lists.rival_guilds || []) if (!gname(r.guild_id)) learn(r.guild_id, r.label);
      const stance = id => { try { return S.guildStanding({ lists }, id); } catch (e) { return 'none'; } };
      const byId = new Map(d.all.guilds.filter(x => GID.test(x.guild_id || '')).map(x => [x.guild_id, x]));
      /* Every guild the directory knows can be found and given a stance, fought or not. */
      for (const id of [].concat((lists.rival_guilds || []).map(r => r.guild_id), (lists.allied || []).map(r => r.guild_id), d.known, sel ? [sel] : [])) if (GID.test(id || '') && !byId.has(id) && !(lists.yours || []).includes(id)) byId.set(id, { guild_id: id, totals: null, marks: [] });
      const all = [...byId.values()].map(x => ({ id: x.guild_id, name: gname(x.guild_id), st: stance(x.guild_id), t: x.totals, last: (x.marks || []).reduce((a, m) => Math.max(a, m.t_ms || 0), 0) }))
        .sort((a, b) => (b.t ? 1 : 0) - (a.t ? 1 : 0) || b.last - a.last);
      const F = [['all', 'ALL', () => true], ['rival', 'RIVALS', x => x.st === 'rival'], ['ally', 'ALLIES', x => x.st === 'ally'], ['partner', 'PARTNERS', x => x.st === 'partner']];
      /* What the figures cover: the record's own start when it is inside the fourteen days (D19). */
      const scopeWords = warScope(d.all);
      const chips = K.tight(), body = K.col(), bar = K.row();
      const find = input('Find a guild', 'FIND A GUILD', dipState.q, q => { dipState.q = q; draw(); }); find.style.width = '170px'; chips.style.alignSelf = 'auto'; bar.append(chips, K.sp(), find);
      function draw() {
        const term = dipState.q.trim().toLowerCase();
        const pool = all.filter(x => !term || (GID.test(term) ? x.id === term : ((x.name || '') + ' ' + x.id).toLowerCase().includes(term)));
        put(chips, ...F.map(([id, text, test]) => chip(text + ' ' + pool.filter(test).length, dipState.f === id, () => { dipState.f = id; draw(); })));
        const rows = pool.filter(F.find(f => f[0] === dipState.f)[2]);
        const table = rows.length ? K.table([['GUILD', 38], ['STANCE', 18], ['ORE LOST', 14], ['ORE TAKEN', 14], ['LAST RAID', 16]], rows.map(x => [
          guildLine(x.id, x.st === 'rival' ? 'destructive' : null), stanceBadge(x.st, x.t), x.t ? K.num(x.t.ore_lost_g) : '—', x.t ? K.num(x.t.ore_taken_g) : '—', K.L(x.last ? K.ago(x.last) + ' AGO' : '—', 'hint')]),
          { on: rows.findIndex(x => x.id === sel), onRow: i => Shell.open(rows[i].id), doors: (r, i) => door('Message ' + (rows[i].name || rows[i].id), '', rows[i].id, rows[i].owner), label: 'Guilds, ' + scopeWords })
          : null;
        /* The same measure as Command's war table: a guild's name is read whole (it wraps), the other columns keep their width. */
        if (table) table.classList.add('gd-wartable');
        put(body, table || K.empty(all.length ? 'NO GUILDS MATCH' : 'NO GUILDS'));
      }
      draw();
      /* With no guild opened: where you stand with all of them, and the fourteen days in sum. */
      const count = st => all.filter(x => x.st === st).length, fought = all.filter(x => x.t);
      /* Whose raids these are: every member of the guilds your players stand in, not yours alone (D3). */
      const ours = () => { const ids = (lists.yours || []).filter(id => GID.test(id || '')); if (!ids.length) return K.whole('YOUR GUILDS'); const name = gname(ids[0]), n = name ? nameNode(name) : K.L(ids[0]); if (ids.length > 1) { const c = K.el('span', 'sx-whole'); c.append(n, K.L(' +' + (ids.length - 1))); c.title = ids.map(guildWords).join(', '); return c; } n.title = ids.map(guildWords).join(', '); return n; };

      const sum = f => fought.reduce((a, x) => a + (Number(f(x.t)) || 0), 0);
      const right = K.stack(
        K.sec('YOUR STANCES', K.kv('RIVALS', String(count('rival')), count('rival') ? 'destructive' : null), K.kv('ALLIES', String(count('ally'))), K.kv('PARTNERS', String(count('partner'))), K.kv('NEUTRAL', String(count('none')))),
        K.sec(scopeWords, over('OUR SIDE', ours()), K.kv('AGAINST', fought.length + (fought.length === 1 ? ' GUILD' : ' GUILDS')), K.kv('OUR RAIDS', fought.length ? K.num(sum(t => t.raids_by && t.raids_by.total)) : '—'), K.kv('THEIR RAIDS', fought.length ? K.num(sum(t => t.raids_on && t.raids_on.total)) : '—'),
          K.kv('ORE TAKEN', fought.length ? K.num(sum(t => t.ore_taken_g)) : '—', 'primary'), K.kv('ORE LOST', fought.length ? K.num(sum(t => t.ore_lost_g)) : '—', 'destructive'),
          K.tight(K.link('WAR PLAN', '#guild/command/plan'))));
      const out = K.grid('minmax(0, 1fr) 210px', body, right);
      out.classList.add('gd-two');
      return K.stack(bar, out);
    }, 'READING DIPLOMACY');
  }

  const targetState = { page: 0, sort: 'ore', gid: null };
  function targets(ctx, R) {
    const gid = R.gid;
    if (targetState.gid !== gid) { targetState.gid = gid; targetState.page = 0; }
    ctx.load(async () => {
      const [data] = await Promise.all([S.guildTargets(gid, targetState.page, targetState.sort), nameFor(gid)]);
      if (!data || !Array.isArray(data.rows) || !data.rows.every(r => r.guild === gid && PLN.test(r.planet || '')) || !Number.isInteger(data.page) || !Number.isInteger(data.pages)) throw Error('Guild target response could not be verified.');
      return data;
    }, data => {
      const rows = data.rows, all = data.counts || {};
      /* The backend's counts are of every target it scanned, whoever owns them; TARGETS is this guild's alone. On one
         page the two tiles are counted from this guild's rows; over more pages they keep the scan's and say so. */
      const one = data.pages <= 1 && rows.length === data.total, wide = one ? null : 'EVERY GUILD';
      const c = one ? { window_open: rows.filter(r => r.window && r.window.open).length, picked: rows.filter(r => r.gate && r.gate.picked === true).length } : all;
      const sort = id => chip(id === 'ore' ? 'BY ORE' : 'BY SCORE', targetState.sort === id, () => { targetState.sort = id; targetState.page = 0; ctx.refresh(); });
      return K.stack(head('DIPLOMACY', '#guild/diplomacy/' + gid, 'TARGETS', guildLine(gid), K.sp(), sort('ore'), sort('score')),
        K.grid(4, K.stat('TARGETS', K.num(data.total)), K.stat('OPEN NOW', c.window_open == null ? '—' : K.num(c.window_open), wide, 'primary'), K.stat('PICKED', c.picked == null ? '—' : K.num(c.picked), wide), K.stat('SCANNED', data.scanned_at_ms ? K.ago(data.scanned_at_ms) : '—', data.scanned_at_ms ? 'AGO' : null)),
        rows.length ? K.table([['TARGET', 30], ['ORE', 10], ['SHIELD', 10], ['IN REACH', 12], ['WINDOW', 20], ['STATE', 18]], rows.map(r => [
          K.add(K.el('span', 'ln sx-tight'), [who(r.player, r.name), place(r.planet)]), K.num(r.stored_ore), r.shield == null ? '—' : String(r.shield),
          r.reach && r.reach.raiders != null ? r.reach.raiders + ' / ' + r.reach.of : '—',
          K.B(r.window && r.window.open ? 'OPEN' : 'SHUT', r.window && r.window.open ? 'warning' : 'default'),
          r.gate && r.gate.blocked_by ? K.el('span', 'el sui-text-label sui-text-hint', K.up(r.gate.blocked_by)) : r.gate && r.gate.picked === true ? K.B('PICKED', 'solid') : K.L('NOT PICKED', 'hint')]),
          { doors: (r, i) => door('Messages about ' + K.placeText(rows[i].planet, null, true), '', rows[i].planet) }) : K.empty('NO TARGETS'),
        K.tight(K.L('PAGE ' + (data.page + 1) + ' OF ' + Math.max(1, data.pages), 'hint'), K.sp(), data.page > 0 ? K.link('PREV', () => { targetState.page--; ctx.refresh(); }) : null, data.page + 1 < data.pages ? K.link('NEXT', () => { targetState.page++; ctx.refresh(); }) : null));
    }, 'READING TARGETS');
  }

  /* ═══ INBOX ════════════════════════════════════════════════════════════ */
  /* ── Join with a new account, without Messages ────────────────────────────
     A plain invitation reaches your own account on the chain. For a new one the app picks an unused key of yours and
     signs for that one guild; somebody there pastes the code and lets it in. Nothing of it is on chain until they do. */
  function byCode(ctx) {
    ctx.load(async () => { const [made] = await Promise.all([S.inviteAccounts(), directory(), heldFounders()]); return made; }, first => {
      const box = K.col(), form = K.col(), status = fill();
      box.style.gap = 'var(--spacing-md)';
      let timer = null, sig = '';
      ctx.cleanup(() => clearTimeout(timer));
      const code = a => {
        const n = K.T(a.code || '—'); n.style.textTransform = 'none'; n.style.overflowWrap = 'anywhere'; n.style.minWidth = '0'; n.dataset.codetext = a.guild;
        const said = K.L('', 'primary'), from = PID.test(a.owner_person || '') ? a.owner_person : null, owner = from ? I.person(from, a.owner_name) : '—';
        const wait = K.col();
        const drop = K.link('CANCEL', async () => { const r = await settle(S.inviteDiscard(a.address)); if (!ctx.alive()) return; if (r.e) return put(wait, K.failed(r.e)); ctx.refresh(); });
        learn(a.guild, a.guild_name);
        /* Answering an invitation, the code went with the answer: there is nothing to send. */
        const give = a.offer ? K.sec('THE GUILD YOU ARE JOINING', I.rows(I.pickRow({ name: gname(a.guild) || a.guild, sub: a.guild + ' · OWNED BY ' + owner, icon: 'guild', on: true })))
          : K.stack(K.sec('THE GUILD YOU ARE JOINING', I.rows(I.pickRow({ name: gname(a.guild) || a.guild, sub: a.guild + ' · OWNED BY ' + owner, icon: 'guild', on: true }))),
            a.player ? null : K.sec('CODE FOR ITS OWNER', n, K.row(from ? K.link('MESSAGE ' + owner, '#comms/dm/' + from) : null, K.sp(), said, K.btn('COPY CODE', 'primary', async () => { try { await navigator.clipboard.writeText(a.code); said.textContent = 'COPIED'; if (K.say) K.say('Code copied'); } catch (e) { said.textContent = 'COULD NOT COPY'; } }))));
        const side = K.stack(K.sec('YOU GET', kvw('AN ACCOUNT', a.player || K.up(a.label || a.name)), K.kv('HELD BY', 'YOU'), kvw('IN', guildLine(a.guild, 'primary')), K.kv('YOUR GUILD', 'UNCHANGED')),
          K.sec('STATE', a.offer ? null : K.kv('CODE', 'READY', 'primary'), kvw(a.offer ? 'THEY LET YOU IN' : owner + ' LETS YOU IN', a.player ? 'DONE' : 'WAITING', a.player ? 'primary' : 'warning'), a.player ? null : K.tight(drop), wait));
        const g = K.grid('minmax(0, 1fr) 244px', give, side); g.classList.add('gd-two'); g.dataset.code = a.guild;
        return g;
      };
      const draw = r => { const list = (r && r.accounts) || [], now = JSON.stringify(list.map(a => [a.address, a.player, a.offer])); if (now !== sig) { sig = now; put(box, ...list.map(code)); } return list; };
      const again = () => { clearTimeout(timer); timer = setTimeout(async () => { const r = await settle(S.inviteAccounts()); if (!ctx.alive()) return; if (r.v) draw(r.v); again(); }, 10000); };
      if (draw(first).length) again();
      let pick = null, as = '';
      const hits = fill(), next = fill();
      const paint = ids => {
        put(hits, ids.length ? I.rows(...ids.map(id => I.pickRow({ name: gname(id) || id, sub: id, icon: 'guild', on: id === pick, act: () => { pick = id; paint([id]); } }))) : null);
        put(next, pick ? [input('Label', 'LABEL', '', v => { as = v.trim(); }), K.row(K.sp(), K.btn('MAKE THE CODE', 'primary', async () => {
          put(status, K.loading('SIGNING'));
          const r = await settle(S.invitePrepare(pick, as || null));
          if (!ctx.alive()) return;
          if (r.e) return put(status, K.failed(r.e));
          ctx.refresh();
        }))] : null);
      };
      const find = input('Guild you are joining', 'GUILD', '', v => {
        const q = v.trim().toLowerCase(); pick = null; put(status);
        /* Not one an account of yours is in already. */
        const ids = !q ? [] : [...NAMES].filter(([id, n]) => (GID.test(q) ? id === q : (n + ' ' + id).toLowerCase().includes(q))).map(x => x[0]);
        if (GID.test(q) && !ids.length) ids.push(q);
        heldFounders().then(held => { if (ctx.alive()) { const show = ids.filter(id => !held.has(id)).sort(byId).slice(0, 4); paint(show); if (q && !show.length) put(hits, K.empty('NO GUILD MATCHES')); } });
      });
      put(form, K.sec(first && (first.accounts || []).length ? 'ANOTHER GUILD' : 'THE GUILD YOU ARE JOINING', find, hits, next, status));
      return K.stack(head('INBOX', '#guild/inbox', 'JOIN BY CODE'), box, form);
    }, 'READING');
  }

  function inbox(ctx, R) {
    if (R.rest[0] === 'code') return byCode(ctx);
    ctx.load(async () => {
      const [data, mine] = await Promise.all([S.guildInbox(), settle(S.invites())]);
      if (!data || !PID.test(data.player_id || '') || !Array.isArray(data.invites) || !Array.isArray(data.requests)) throw Error('Membership inbox could not be verified.');
      const rows = data.invites.map(r => Object.assign({ invited: true }, r)).concat(data.requests.map(r => Object.assign({ invited: false }, r)));
      /* The message that came with an invitation says the rank and the rights; a guild that takes no invitations still
         sends one, for a new account. */
      for (const v of (mine.v && mine.v.invites) || []) {
        if (!GID.test(v.guild || '') || v.state !== 'offered') continue;
        const row = rows.find(r => r.invited && r.guild_id === v.guild);
        if (row) row.offer = v; else rows.unshift({ invited: true, guild_id: v.guild, guild_name: v.guild_name, proposer: v.from, offer: v, impact: null });
      }
      for (const r of rows) learn(r.guild_id, r.guild_name);
      const sel = rows.find(r => r.guild_id === R.gid) || rows[0] || null;
      const [own, record] = await Promise.all([GID.test(data.guild_id || '') ? settle(S.guildOverview(data.guild_id)) : { v: null }, sel && GID.test(sel.guild_id || '') ? settle(S.guildRecord(sel.guild_id)) : { v: null }]);
      if (own.v) learn(own.v.guild_id, own.v.name);
      await directory();
      /* Joining by one of those is read whole: whether your own account can, and what it would leave. */
      const full = sel && sel.offer ? await settle(S.inviteState(sel.offer.id)) : { v: null };
      return { data, rows, sel, full, mine, own: own.v, record: record.v };
    }, d => {
      const data = d.data, rows = d.rows, sel = d.sel, slot = K.col(), me = data.player_id;
      const cov = data.application_coverage;
      /* Another guild is found by its name, as Diplomacy finds one (an id still works): each match opens that guild, where its ways in are. */
      const hits = K.col();
      const finder = input('Find a guild to ask', 'FIND A GUILD', '', v => {
        const q = v.trim().toLowerCase();
        const found = !q ? [] : [...NAMES].filter(([id, n]) => id !== data.guild_id && (GID.test(q) ? id === q : (n + ' ' + id).toLowerCase().includes(q))).sort((a, b) => byId(a[0], b[0])).slice(0, 5).map(x => x[0]);
        if (GID.test(q) && !found.length && q !== data.guild_id) found.push(q);
        put(hits, ...(found.length ? found.map(id => { const r = K.tight(guildLink(id, () => Shell.open(id)), gname(id) ? K.L(id, 'hint') : null, K.sp(), K.name(K.link('ASK', () => askFrom(id)), 'Ask ' + guildWords(id))); r.dataset.ask = id; return r; }) : q ? [K.empty('NO GUILD MATCHES')] : []));
      });
      /* C2: ASK opens the ASK TO JOIN ticket here, over the inbox, from that guild's own door and preview. */
      const askSlot = K.col();
      const askFrom = async id => {
        put(askSlot, K.loading('READING ' + K.up(gname(id) || id)));
        const od = await settle(readOther(id));
        if (!ctx.alive()) return;
        if (od.e) return put(askSlot, K.failed(od.e));
        put(askSlot);
        askTicket(ctx, askSlot, od.v, gname(id) || id);
      };
      const askBox = K.sec('ASK ANOTHER GUILD', finder, hits, askSlot);
      askBox.dataset.finder = 'guild';
      const other = [askBox, K.tight(K.link('JOIN BY CODE', '#guild/inbox/code'))];
      const table = rows.length ? K.table([['GUILD', 36], ['FROM', 18], ['RANK', 16], ['STATE', 30]], rows.map(r => [
        guildLine(r.guild_id, sel === r ? 'primary' : null), r.invited ? (r.offer ? I.person(r.offer.from, r.offer.from_name) : PID.test(r.proposer || '') ? personCell(r.proposer) : r.proposer || '—') : 'YOU', r.offer ? K.L(String(r.offer.rank), 'primary') : K.L('ENTRY', 'hint'),
        r.invited ? K.B('INVITED', 'warning') : K.L('ASKED ' + since(r.since), 'hint')]),
        { on: rows.indexOf(sel), onRow: i => Shell.go('#guild/inbox/' + rows[i].guild_id), doors: (r, i) => door('Message ' + (rows[i].guild_name || rows[i].guild_id), '', rows[i].guild_id, rows[i].proposer) })
        /* Nothing waiting is one line with the way to ask beside it, not a tall empty box (W5). */
        : K.sec('WAITING · 0', state(cov && cov.complete !== true ? 'NOT READ' : 'NO INVITATIONS', 'default', K.link('FOUND A GUILD', '#guild/command/found')));
      const left = K.stack(cov && cov.complete !== true ? K.alert(K.up(cov.error || 'List may be incomplete'), 'warning') : null, table);
      if (sel) {
        const im = sel.impact || {}, act = (action, title, verb, tone) => guildAct(ctx, slot, { gid: sel.guild_id, name: sel.guild_name, me, action, args: {}, title, verb, tone });
        const gap = [im.draw_mw, im.capacity_mw, im.share_after_mw].every(Number.isFinite) ? im.draw_mw - im.capacity_mw - im.share_after_mw : null;
        const o = sel.offer, may = o ? I.mayWords(o.rights) : '', v = d.full.v;
        left.append(K.sec(sel.invited ? 'IF YOU JOIN' : 'YOU ASKED',
          K.tight(K.L('GUILD', 'hint'), K.sp(), guildLine(sel.guild_id, 'primary')),
          o ? [K.kv('YOU COME IN AT', 'RANK ' + o.rank, 'primary'), may ? kvw('YOU MAY DO', may, 'primary') : null, K.kv('JOIN WITH', v && v.own && v.own.ok !== true ? 'A NEW ACCOUNT' : 'YOUR OWN OR A NEW ACCOUNT'), v && PID.test(v.owner || '') ? K.kv('OWNER', who(v.owner, v.owner_name)) : null, d.full.e ? K.failed(d.full.e) : null] : [
          K.grid(3, K.col(K.L('YOUR POWER', 'hint'), powerShift(im.share_now_mw, im.share_after_mw)), K.col(K.L('YOUR DRAW', 'hint'), K.add(K.L(''), [K.watts(im.draw_mw)])), K.col(K.L('STATION', 'hint'), K.L(im.substation_after || sel.substation_id || '—'))),
          GID.test(data.guild_id || '') ? K.kv('YOU LEAVE', guildLine(data.guild_id, 'warning')) : null,
          K.kv('POWERED AFTER', im.online_after === true ? 'YES' : im.online_after === false ? 'NO' : '—', im.online_after === false ? 'destructive' : 'primary'),
          im.online_after === false && gap > 0 ? K.kv('SHORT BY', K.watts(gap), 'destructive') : null]));
        const done = p => p.then(x => { if (x && ctx.alive()) ctx.refresh(); });
        left.append(slot, K.row(K.sp(), GID.test(sel.guild_id || '') ? (o ? [K.btn('DECLINE', 'destructive', () => done(Shell.ticket({ title: 'Decline invitation', verb: 'DECLINE', tone: 'destructive', rows: [['GUILD', guildLine(sel.guild_id)], ['FROM', I.withId(o.from, o.from_name)]], sign: async () => { await S.inviteDecline(o.id); return { message: 'DECLINED' }; } }))), K.btn('JOIN', 'primary', () => { if (v) done(I.join(v)); }, !v)] : sel.invited
          ? [K.btn('DECLINE', 'destructive', () => act('decline_invite', 'Decline invitation', 'DECLINE', 'destructive')), K.btn('ACCEPT', 'primary', async () => {
            /* THE ONE accept ticket, the same as the guild's own page opens. */
            put(slot, K.loading('READING'));
            const od = await settle(readOther(sel.guild_id));
            if (!ctx.alive()) return;
            if (od.e) return put(slot, K.failed(od.e));
            put(slot);
            acceptTicket(ctx, slot, od.v, gname(sel.guild_id) || sel.guild_name || sel.guild_id);
          }), K.btn('OPEN ' + K.up(gname(sel.guild_id) || sel.guild_id), 'secondary', () => Shell.open(sel.guild_id))]
          : [K.btn('WITHDRAW', 'destructive', () => act('request_revoke', 'Withdraw request', 'WITHDRAW', 'destructive'))]) : null), ...other);
      } else left.append(slot, ...other);
      const hist = Array.isArray(data.history) ? data.history.filter(h => h && h.player_id === me) : null;
      const b = d.record && d.record.board;
      const right = K.stack(
        K.sec('YOU NOW', K.kv('GUILD', GID.test(data.guild_id || '') ? guildLink(data.guild_id, '#guild') : '—'), K.kv('RANK', d.own && d.own.me && d.own.me.rank != null ? String(d.own.me.rank) : '—'), K.kv('PLAYER', me)),
        sel ? guildSec(sel.guild_id, K.kv('MEMBERS', b && b.members != null ? K.num(b.members) : '—'), K.kv('PLANETS DONE', b && b.planets_complete != null ? K.num(b.planets_complete) : '—'),
          sel.invited && PID.test(sel.proposer || '') ? K.kv('INVITED BY', who(sel.proposer)) : null, K.tight(K.link('OPEN ' + K.up(gname(sel.guild_id) || sel.guild_id), () => Shell.open(sel.guild_id)))) : null,
        data.history_error ? K.sec('DECIDED', K.failed(data.history_error)) : hist && hist.length ? K.sec('DECIDED', ...hist.slice(0, 4).map(h => K.tight(guildLine(h.guild_id), K.sp(), K.L(K.up(h.status || '—'), h.status === 'approved' ? 'primary' : 'hint')))) : null);
      return K.grid('minmax(0, 1fr) 210px', left, right);
    }, 'READING YOUR INVITATIONS');
  }

  /* ═══ C (app round 5): THE GUILD ROOM'S PAGE, ANOTHER GUILD'S PAGE, THE HANGAR ═══════════════════════════════
     Your guild's page IS the Guild room (canvas Guild-Command / Guild-Run): war, power, treasury and people in four
     tiles, who is raided this minute with the guild's answers as tickets, the fourteen days of ore each way by rival
     beside the production each side wrecked, what the guild needs FROM YOU, and the ACTIONS at the foot. Any other
     guild is ONE page (Obj.register('0')), opened in place: OVERVIEW · MEMBERS · STATIONS · BETWEEN US · TOKEN, one
     IF YOU JOIN, and every way in signed from a ticket over it. */
  const DAY = 86400000, NS = 'http://www.w3.org/2000/svg';
  let svgSeq = 0;
  function svgEl(tag, attrs, style) {
    const n = document.createElementNS(NS, tag);
    for (const k of Object.keys(attrs || {})) n.setAttribute(k, String(attrs[k]));
    if (style) n.setAttribute('style', style);
    return n;
  }
  const signedNum = n => (n > 0 ? '+' : n < 0 ? '−' : '') + K.num(Math.abs(n));
  const hoursOf = (blocks, bms) => (Number.isFinite(Number(blocks)) && Number(bms) > 0 ? Math.round(Number(blocks) * Number(bms) / 3600000) : null);
  /* One guild's fourteen days, ore each way a day: diplomacy.rs `series` is per slot (`bins`), a slot with no record null. */
  function byDay(v) {
    const from = Number(v && v.from_ms), bins = (v && Array.isArray(v.bins) ? v.bins : []), g = v && Array.isArray(v.guilds) ? v.guilds[0] : null, s = (g && g.series) || {};
    if (!Number.isFinite(from) || !bins.length || !Array.isArray(s.ore_taken)) return null;
    const up = new Array(14).fill(0), dn = new Array(14).fill(0);
    bins.forEach((b, i) => {
      const d = Math.floor((Number(b) - from) / DAY);
      if (d < 0 || d > 13) return;
      const t = s.ore_taken[i], l = (s.ore_lost || [])[i];
      if (t != null && Number.isFinite(Number(t))) up[d] += Number(t);
      if (l != null && Number.isFinite(Number(l))) dn[d] += Number(l);
    });
    return { up, dn };
  }
  const FILLS = ['solid', 'hatch', 'faint'];
  function swatch(fill) {
    const s = K.el('span');
    s.setAttribute('aria-hidden', 'true');
    s.setAttribute('style', 'display: inline-block; width: 8px; height: 8px; flex: none; box-sizing: border-box; ' + (fill === 'solid' ? 'background: var(--text-hint)' : fill === 'hatch' ? 'background: repeating-linear-gradient(45deg, var(--text-hint) 0 2px, transparent 2px 4px)' : 'border: 1px solid var(--text-hint)'));
    return s;
  }
  /* The diverging war chart: a column a day, ore taken above the line and lost under it, each column stacked by rival
     (its fill), the peak each way on the scale, the first and last day on the axis. rows: [{id, up[14], dn[14]}]. */
  function warChart(rows, o) {
    const n = 14, W = n * 20, h = 44, mid = h / 2, half = mid - 2, us = o.us || 'TAKEN', them = o.them || 'LOST';
    const up = Array.from({ length: n }, (_, i) => rows.reduce((a, r) => a + (r.up[i] || 0), 0)), dn = Array.from({ length: n }, (_, i) => rows.reduce((a, r) => a + (r.dn[i] || 0), 0));
    const mx = Math.max(0, ...up, ...dn), from = Number(o.from) || Date.now() - n * DAY;
    const legend = K.tight(K.L('▲ ' + us, 'primary'), K.L('▼ ' + them, 'destructive'), K.sp(), ...(mx ? rows.map((r, i) => { const s = K.el('span', 'ln sx-tight'); s.append(swatch(FILLS[i] || 'faint'), K.L(K.up(gname(r.id) || r.id), 'hint')); return s; }) : []));
    legend.style.flexWrap = 'wrap'; legend.style.gap = 'var(--spacing-sm)';
    const axis = K.tight(K.L(day(from), 'hint'), K.sp(), o.last && mx ? [K.L('LAST RAID ' + K.ago(o.last.t_ms) + ' AGO', 'hint'), PLN.test(o.last.planet || '') ? K.link('AFTER ACTION', '#lab/history/raid/' + o.last.planet) : null] : null, K.sp(), K.L(day(from + n * DAY - 1), 'hint'));
    axis.style.gap = 'var(--spacing-sm)';
    if (!mx) {
      const empty = K.el('div'); empty.setAttribute('style', 'display: flex; align-items: center; justify-content: center; height: ' + h + 'px; background: var(--surface-default); align-self: stretch');
      empty.append(K.L('NO RAIDS EITHER WAY', 'hint'));
      const c = K.col(legend, empty, axis); c.style.gap = '2px'; c.style.alignSelf = 'stretch'; c.dataset.chart = 'war';
      return c;
    }
    const box = svgEl('svg', { viewBox: '0 0 ' + W + ' ' + h, width: W, height: h, preserveAspectRatio: 'none', 'shape-rendering': 'crispEdges', role: 'img', 'aria-label': 'Ore ' + us.toLowerCase() + ' and ' + them.toLowerCase() + ' each day over 14 days' },
      'display: block; width: 100%; height: ' + h + 'px; background: var(--surface-default)');
    const defs = svgEl('defs'), ids = { u: 'gdh' + (++svgSeq), d: 'gdh' + (++svgSeq) };
    for (const [k, col] of [['u', 'accent-primary'], ['d', 'accent-destructive']]) {
      const p = svgEl('pattern', { id: ids[k], width: 4, height: 4, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' });
      p.append(svgEl('rect', { width: 2, height: 4 }, 'fill: var(--' + col + ')'));
      defs.append(p);
    }
    box.append(defs);
    for (let i = 0; i < n; i++) {
      for (const [side, col] of [['u', 'accent-primary'], ['d', 'accent-destructive']]) {
        let y = mid;
        rows.forEach((r, j) => {
          const v = (side === 'u' ? r.up : r.dn)[i] || 0;
          if (!v) return;
          const hh = Math.max(1, Math.round(v / mx * half)), ry = side === 'u' ? y - hh : y, fill = FILLS[j] || 'faint';
          box.append(svgEl('rect', { x: i * 20 + 3, y: ry, width: 14, height: hh }, fill === 'solid' ? 'fill: var(--' + col + ')' : fill === 'hatch' ? 'fill: url(#' + ids[side] + ')' : 'fill: none; stroke: var(--' + col + '); stroke-width: 1'));
          y = side === 'u' ? ry : y + hh;
        });
      }
    }
    box.append(svgEl('line', { x1: 0, y1: mid, x2: W, y2: mid }, 'stroke: var(--border); stroke-width: 1'));
    const scale = K.col(K.L('▲' + K.num(Math.max(...up)), 'primary'), K.sp(), K.L('▼' + K.num(Math.max(...dn)), 'destructive'));
    scale.setAttribute('style', 'gap: 0; height: ' + h + 'px; flex: none; align-items: flex-end');
    const plot = K.el('div'); plot.setAttribute('style', 'flex: 1; min-width: 0'); plot.append(box);
    const body = K.el('div'); body.setAttribute('style', 'display: flex; gap: var(--spacing-xs); align-self: stretch'); body.append(scale, plot);
    const c = K.col(legend, body, axis); c.style.gap = '2px'; c.style.alignSelf = 'stretch'; c.dataset.chart = 'war';
    return c;
  }
  /* Production hours wrecked each way against one rival: theirs on us grows left, ours on them grows right. */
  function tug(x, mx, open) {
    const pct = v => Math.round(Math.min(1, (v || 0) / (mx || 1)) * 100) + '%';
    const bar = K.el('div'); bar.setAttribute('style', 'display: grid; grid-template-columns: 1fr 1fr; gap: 2px; align-self: stretch; height: 6px');
    const l = K.el('div'), r = K.el('div'), li = K.el('div'), ri = K.el('div');
    l.setAttribute('style', 'display: flex; justify-content: flex-end; background: var(--surface-default)'); r.setAttribute('style', 'display: flex; background: var(--surface-default)');
    li.setAttribute('style', 'width: ' + pct(x.they) + '; background: var(--accent-destructive)'); ri.setAttribute('style', 'width: ' + pct(x.we) + '; background: var(--accent-primary)');
    l.append(li); r.append(ri); bar.append(l, r);
    bar.setAttribute('role', 'img'); bar.setAttribute('aria-label', guildWords(x.id) + ': they took ' + (x.they == null ? 'unknown' : x.they + ' hours') + ', we took ' + (x.we == null ? 'unknown' : x.we + ' hours'));
    const name = guildLink(x.id, open ? () => open(x.id) : () => Shell.open(x.id), x.st === 'rival' ? 'destructive' : null);
    name.classList.add('el'); name.style.minWidth = '0';
    const c = K.col(K.tight(name, K.sp(), K.L(x.they == null ? '—' : x.they + ' H', 'destructive'), K.L(x.we == null ? '—' : x.we + ' H', 'primary')), bar);
    c.style.gap = '1px'; c.style.alignSelf = 'stretch'; c.dataset.tug = x.id;
    return c;
  }
  /* A row of FROM YOU: what, the line under it, and its act. */
  function askRow(icon, what, sub, verb, act, hot) {
    const s = K.L(sub, 'hint'); s.classList.add('el'); s.style.minWidth = '0'; s.title = sub;
    const r = K.row(K.ic(icon, 'sm', hot ? 'accent-destructive' : 'text-warning'), K.L(what, hot ? 'destructive' : null), s, K.sp(), K.link(verb, act, hot ? 'destructive' : null));
    r.setAttribute('style', 'min-height: 16px; gap: var(--spacing-sm); border-bottom: 1px solid var(--border-subtle)');
    r.dataset.ask = verb;
    return r;
  }
  const tileWith = (b, sub, tone) => { if (sub) b.append(K.L(sub, tone || 'hint')); return b; };

  /* ── The guild room's page ── */
  async function readRoom(g) {
    const gid = g.guild_id, served = !g.founder && g.me && g.me.member === true;
    /* Z2: a founder's guild is read as that founder too (its rallies, answered and claimed as it); unread, the page
       stands without them. */
    const [cmd0, roster, membership, entry, war, grid, stores, banks] = await Promise.all([
      served ? S.guildCommand(gid) : g.founder ? settle(S.guildCommand(gid)) : null, settle(S.guildMembers(gid)), settle(S.guildMembership(gid)), settle(S.guildEntry(gid)),
      settle(S.guildDiplomacy(undefined, '14d')), settle(S.gridStations()), settle(S.transferStores()), settle(S.guildBanks())]);
    const cmd = served ? cmd0 : g.founder && cmd0 && founderCmd(g, cmd0.v) ? cmd0.v : null;
    if (served && (!cmd || cmd.guild !== gid || !cmd.me || cmd.me.player !== meOf(g) || !Array.isArray(cmd.rallies) || !Array.isArray(cmd.plans))) throw Error('Guild command could not be verified.');
    const held = roster.v && roster.v.guild_id === gid && Array.isArray(roster.v.members) ? roster.v : null;
    owners(held);
    for (const b of (banks.v && banks.v.banks) || []) learn(b.guild_id, b.name, true);
    /* The chart's rivals: the three with the most ore between us; each one's days are its own read. */
    const w = war.v ? warRows(war.v) : null, top = w ? w.fought.slice().sort((a, b) => oreOf(b) - oreOf(a)).slice(0, 3) : [];
    const days = await Promise.all(top.map(x => settle(S.guildDiplomacy(x.id, '14d'))));
    return { g, cmd: cmd || null, roster: held, rosterError: roster.e || null, membership, entry, war, w, grid, stores, banks, top: top.map((x, i) => Object.assign({ days: days[i].v ? byDay(days[i].v) : null }, x)), nm: names(held), owned: !served };
  }
  const oreOf = x => (Number(x.t && x.t.ore_taken_g) || 0) + (Number(x.t && x.t.ore_lost_g) || 0);
  const gridRows = d => (d.grid && d.grid.v && Array.isArray(d.grid.v.stations) ? d.grid.v.stations : null);
  const entryOf = (d, gid, sid) => { const rows = gridRows(d); return rows ? rows.find(s => s && s.id === sid) || rows.find(s => (s.entry_of || []).some(e => e && e.id === gid)) || null : null; };

  function roomPage(ctx, R, d) {
    const g = d.g, gid = g.guild_id, cmd = d.cmd, rights = (cmd && cmd.me && cmd.me.rights) || {}, me = meOf(g), slot = K.col(), act = o => guildAct(ctx, slot, Object.assign({ g }, o));
    /* Z2: Guild command read as your founder (a guild it owns or serves in): its rallies are answered and claimed as it. */
    const as = cmd && cmd.signs_as ? cmd : null;
    const members = (d.roster && d.roster.members) || null, G = window.ConsoleGrid;
    const ms = d.membership.v && d.membership.v.guild_id === gid && Array.isArray(d.membership.v.requests) ? d.membership.v : null, waitingN = ms ? ms.requests.length : null;
    /* Who you are in it, and who owns it: one line under the name. */
    const badge = d.owned ? null : K.B(g.me.owner ? 'OWNER' : (g.me.rank == null ? 'MEMBER' : 'RANK ' + g.me.rank) + (g.me.admin ? ' · ADMIN' : ''), 'solid');
    const ownerName = g.founder && ownsIt(g) ? g.founder.label : playerName(d, g.owner) || (g.names && g.names[g.owner]);
    const head = guildSwitch(R, g, null, badge, d.owned && !ownsIt(g) && g.me && g.me.rank != null ? K.B('RANK ' + g.me.rank, 'solid') : null, !ownsIt(g) && PID.test(g.owner || '') ? [K.L('OWNER', 'hint'), K.link(K.up(Shell.named(ownerName, g.owner) || g.owner), () => Shell.open(g.owner))] : null,
      /* R4 #100: the guild's messages are the window's own message icon (nav-right); the head draws no second one. */
      K.sp(), K.link('SETTINGS', scope('command', R, 'settings')), K.link('HANGAR', scope('command', R, 'hangar')), g.held && g.held.size ? null : K.link('FOUND A GUILD', '#guild/command/found'));
    /* WAR · 14 D: the ore net and the production net, from the same fourteen days. */
    const w = d.w, bms = d.war.v && d.war.v.block_ms;
    const took = w ? w.sum(t => t.ore_taken_g) : null, lost = w ? w.sum(t => t.ore_lost_g) : null;
    const weH = w ? hoursOf(w.sum(t => t.erased_blocks && t.erased_blocks.dealt), bms) : null, theyH = w ? hoursOf(w.sum(t => t.erased_blocks && t.erased_blocks.by_fire), bms) : null;
    const net = took == null ? null : took - lost, netH = weH == null || theyH == null ? null : weH - theyH;
    const warTile = tileWith(K.stat('WAR · 14 D', net == null ? '—' : signedNum(net), 'ORE', net < 0 ? 'destructive' : net > 0 ? 'primary' : null), w && !w.fought.length ? 'NO RAIDS' : netH == null ? null : 'PRODUCTION ' + signedNum(netH) + ' H', netH < 0 ? 'destructive' : null);
    /* POWER: how full the entry station is, and how many members are short of power. */
    const st = entryOf(d, gid, g.entry_substation_id), load = st && G ? G.loadPct(st) : null, dark = members ? members.filter(m => m.online === false).length : null;
    const powerTile = tileWith(K.stat('POWER · ENTRY', load == null ? '—' : Math.round(load) + '%', null, load >= 90 ? 'warning' : null), dark == null ? null : K.num(dark) + ' SHORT', dark ? 'warning' : null);
    const store = d.stores.v && Array.isArray(d.stores.v.guilds) ? d.stores.v.guilds.find(x => x.guild_id === gid) : null, bank = ((d.banks.v && d.banks.v.banks) || []).find(b => b && b.guild_id === gid) || null;
    const coin = tokenWord({ g, bank, store });
    const treasuryTile = tileWith(alphaStat('TREASURY', store && store.vault_ualpha), store && store.vault_tokens != null ? units(store.vault_tokens) + ' ' + coin : null);
    const peopleTile = tileWith(K.stat('PEOPLE', g.member_count == null ? '—' : K.num(g.member_count)), waitingN == null ? null : K.num(waitingN) + ' WAITING', waitingN ? 'warning' : null);
    const tiles = K.grid(4, warTile, powerTile, treasuryTile, peopleTile); tiles.classList.add('gd-tiles'); tiles.dataset.tiles = 'room';

    /* LIVE NOW: every member raided this minute, and the guild's answers as tickets. */
    const raids = attacked(d);
    for (const m of raids) K.places.setOwner(m.planet_id, m.player_id, m.name);
    const live = raids.length ? (() => {
      const rows = raids.slice(0, 3).map(m => {
        const raid = m.under_attack || {}, you = m.player_id === me, rally = cmd ? coveredBy(d, m) : null, total = rally && rally.tally && Number.isFinite(rally.tally.total) ? rally.tally.total : null;
        const canRally = !!cmd && rights.rally === true && !!cmd.rally_room_id;
        /* R4 #45: the answers to the raid running now are screen buttons on the raid itself; the one to press first is
           primary (FIRE on your own planet, else RALLY), the rest secondary. A rally already posted is its tally. */
        const lead = you ? 'FIRE' : 'RALLY', B = (label, act) => { const b = K.btn(label, label === lead ? 'primary' : 'secondary', act); b.classList.add('gd-livebtn'); return b; };
        const rallyAct = rally ? K.link((total == null ? '—' : K.num(total)) + ' ANSWERED', rallyHash(R, rally), 'warning') : canRally ? B('RALLY', () => rallyTicket(ctx, R, d, m)) : null;
        /* Z2: in a founder's guild the row answers and claims the rally itself, as that founder. */
        const f = rally && as ? rally.rally || {} : null, claimer = f && rally.claim ? rally.claim.player : null;
        const asActs = f ? [mine(rally, ':contributing:') ? null : B('ANSWER', () => answerRally(ctx, d, rally, { action: 'answer', answer: ':contributing:', on: true })),
          (f.asks || []).includes('raid') && PLN.test(f.home || '') && (!claimer || claimer === as.me.player)
            ? B(claimer ? 'RELEASE' : 'CLAIM', () => answerRally(ctx, d, rally, { action: 'claim', release: !!claimer })) : null] : [];
        /* R2 → R4: the raid proof race on this planet (S.raidRace, mcp_raid_race): when their proof could land, and how long
           the defenders have to answer. An enemy's rate is unknown, so it is measured at ours and said so. */
        const race = K.L('', 'hint'); race.dataset.race = m.planet_id;
        if (typeof S.raidRace === 'function') Promise.resolve().then(() => S.raidRace(m.planet_id)).then(x => {
          if (!ctx.alive() || !x) return;
          const fin = v => v != null && Number.isFinite(Number(v)), rg = Array.isArray(x.est_range_at_their_rate) ? x.est_range_at_their_rate : Array.isArray(x.est_range_at_our_rate) ? x.est_range_at_our_rate : null;
          const ours = !Array.isArray(x.est_range_at_their_rate) && !!rg, secs = v => K.span(Math.max(0, Number(v)));
          const said = [rg && fin(rg[0]) && fin(rg[1]) ? 'PROOF ' + secs(rg[0]) + '–' + secs(rg[1]) + (ours ? ' AT OUR RATE' : '') : null, fin(x.answer_window_seconds) ? 'ANSWERS FOR ≈ ' + secs(x.answer_window_seconds) : null].filter(Boolean);
          if (!said.length) return;
          const now = K.L(K.up(said.join(' · ')), fin(x.answer_window_seconds) && Number(x.answer_window_seconds) < 60 ? 'warning' : 'hint');
          now.dataset.race = m.planet_id; race.replaceWith(now);
        }).catch(() => { /* no race reading: nothing is drawn */ });
        /* Who, where, by whom and the race on the first line; the answers on their own line under it, at its end. */
        const who1 = K.flow(you ? K.L('YOU', 'primary') : K.link(K.up(Shell.named(m.name, m.player_id)), () => Shell.open(m.player_id)), place(m.planet_id, null, true), K.L('BY', 'hint'), raid.by ? K.link(K.up(Shell.named(raid.by_name, raid.by) || raid.by), () => Shell.open(raid.by), 'destructive') : K.L('—', 'destructive'), K.sp(), race);
        const acts1 = K.flow(K.sp(), rallyAct, ...asActs, you ? B('FIRE', () => fireTicket(ctx, m)) : null, you ? B('GUARD', () => guardTicket(ctx, m)) : B('WATCH', () => Shell.map(m.planet_id)));
        acts1.classList.add('gd-liveacts');
        const r = K.col(who1, acts1); r.classList.add('gd-live');
        r.dataset.live = m.player_id;
        return r;
      });
      const s = K.sec('LIVE NOW · ' + raids.length + (raids.length === 1 ? ' RAID ON US' : ' RAIDS ON US'), ...rows, raids.length > 3 ? K.tight(K.link('ALL ' + raids.length, scope('members', R))) : null);
      s.classList.add('sx-bad'); s.dataset.sec = 'LIVE NOW';
      return s;
    })() : null;

    /* The fourteen days, and the hours each side wrecked. */
    const fails = d.war.e ? K.failed(d.war.e, ctx.refresh) : null;
    let blow = null;
    if (w) for (const x of w.rows) for (const m of x.marks) if (m && m.t_ms && (!blow || m.t_ms > blow.t_ms)) blow = m;
    const chartRows = d.top.filter(x => x.days).map(x => ({ id: x.id, up: x.days.up, dn: x.days.dn }));
    const warSec = K.sec('WAR · ORE A DAY · 14 D', fails || warChart(chartRows, { from: d.war.v && d.war.v.from_ms, last: blow }));
    warSec.dataset.sec = 'WAR';
    const wrecked = w ? w.fought.map(x => ({ id: x.id, st: x.st, they: hoursOf(x.t.erased_blocks && x.t.erased_blocks.by_fire, bms), we: hoursOf(x.t.erased_blocks && x.t.erased_blocks.dealt, bms) })).filter(x => x.they || x.we).sort((a, b) => (b.they || 0) + (b.we || 0) - (a.they || 0) - (a.we || 0)) : [];
    const hmx = Math.max(1, ...wrecked.map(x => Math.max(x.they || 0, x.we || 0)));
    const prod = K.sec('HOURS WRECKED · 14 D', fails ? K.empty('NOT READ') : [K.tight(K.L('THEY TOOK', 'destructive'), K.sp(), K.L('WE TOOK', 'primary')),
      wrecked.length ? wrecked.slice(0, 3).map(x => tug(x, hmx)) : K.L('NO RAIDS EITHER WAY', 'hint'),
      (n => { const r = K.tight(K.L('NET', 'hint'), K.sp(), K.L(netH == null ? '—' : signedNum(netH) + ' H', netH < 0 ? 'destructive' : netH > 0 ? 'primary' : null)); r.style.borderTop = '1px solid var(--border-subtle)'; return r; })()]);
    prod.dataset.sec = 'HOURS WRECKED';
    const mid = K.grid('minmax(0, 1fr) 200px', warSec, prod); mid.classList.add('gd-two');

    /* What the guild needs FROM YOU (a guild you own: what WAITS ON YOU), each with its act. */
    const asks = [], admitL = can(g, 'approve');
    if (cmd) {
      for (const r of cmd.rallies.filter(x => !x.closed && !mine(x, ':contributing:')).slice(0, 2)) {
        const raid = (r.rally && r.rally.raid) || {};
        asks.push(askRow('raid', 'ANSWER RALLY · ' + (raid.planet ? K.up(K.placeText(raid.planet, null, true)) : '—'), (r.tally && Number.isFinite(r.tally.total) ? K.num(r.tally.total) : '—') + ' ANSWERED', 'ANSWER', () => answerRally(ctx, d, r, { action: 'answer', answer: ':contributing:', on: true }), true));
      }
      const plan = cmd.plans.reduce((a, p) => (!a || p.version > a.version ? p : a), null), changes = plan && plan.adopt && Number.isFinite(plan.adopt.changes) ? plan.adopt.changes : 0;
      if (!as && plan && changes > 0 && !plan.my_response) asks.push(askRow('fleet-tile', 'ADOPT WAR PLAN V' + plan.version, changes + (changes === 1 ? ' OF YOUR ORDERS CHANGES' : ' OF YOUR ORDERS CHANGE'), 'REVIEW', scope('command', R, 'plan')));
    }
    if (load != null && load >= 90 && can(g, 'entry_substation').ok) asks.push(askRow('transfers', K.up(G.stationTitle(st) || st.id) + ' ' + Math.round(load) + '% FULL', st.share_mw != null ? 'NEW MEMBERS LAND ON ' + K.up(K.watts(st.share_mw).textContent) : 'THE ENTRY STATION', 'MOVE ENTRY', () => moveEntryTicket(ctx, g, gridRows(d))));
    if (waitingN) asks.push(askRow('guild', K.num(waitingN) + (waitingN === 1 ? ' WAITS TO JOIN' : ' WAIT TO JOIN'), admitL.ok ? 'YOU MAY ADMIT · ' + (LEVEL[g.bypass_by_request] || '—') : admitL.why, 'ADMIT', scope('members', R, 'admit')));
    if (d.owned && bank) asks.push(askRow('send-alpha', 'BANK ' + (bank.collateral == null ? '—' : units(String(Math.round(Number(bank.collateral)))) + ' α'), units(exact(bank, 'supply')) + ' ' + coin + ' MADE', 'MINT', scope('token', R)));
    const fromYou = K.sec((d.owned ? 'WAITS ON YOU · ' : 'FROM YOU · ') + asks.length, asks.length ? asks : state(d.owned ? 'NOTHING WAITS' : 'NOTHING ASKED OF YOU', 'solid'));
    fromYou.dataset.sec = 'FROM YOU';

    /* ACTIONS: each opens its screen or its ticket; one you may not take is shut with its true reason. */
    const inviteL = can(g, 'invite'), proxyL = can(g, 'join_proxy');
    /* R4 #45: while a raid runs, its buttons in LIVE NOW are the page's first act: every ACTIONS button is secondary. */
    const acts = [{ label: 'ADMIT' + (waitingN ? ' ' + waitingN : ''), act: () => Shell.go(scope('members', R, 'admit')), shut: admitL.ok ? (waitingN === 0 ? 'NO ONE WAITING' : null) : admitL.why, tone: live ? 'secondary' : null },
      { label: 'INVITE', act: () => Shell.go(scope('members', R, 'invite')), shut: inviteL.ok || proxyL.ok ? null : inviteL.why, tone: 'secondary' }];
    if (cmd && !as) acts.push({ label: 'POST RALLY', act: () => Shell.go(scope('command', R, 'rally')), shut: rights.rally === true ? (cmd.rally_room_id ? null : 'GUILD ROOM NOT JOINED') : K.up((cmd.ladder_words && cmd.ladder_words.rally) || 'NOT YOUR RANK'), tone: 'secondary' },
      { label: 'PRIORITY', act: () => Shell.go(scope('command', R, 'priority')), tone: 'secondary' }, { label: 'WAR PLAN', act: () => Shell.go(scope('command', R, 'plan')), tone: 'secondary' });
    if (d.owned && ownsIt(g)) acts.push({ label: 'CHANGE OWNER', act: () => Shell.go('#guild/command/settings/' + gid + '/owner'), tone: 'secondary' });
    const foot = K.objActs(acts);
    if (foot) { const line = foot.querySelector('.sx-objacts'); if (line) line.append(K.link('SETTINGS', scope('command', R, 'settings'))); }
    const image = d.mark && d.mark.v && typeof d.mark.v.image === 'string' && d.mark.v.image.startsWith('data:image/') ? d.mark.v.image : null;
    if (image) { const box = K.el('span', 'pp'); box.style.width = box.style.height = '32px'; const img = K.el('img'); img.alt = ''; img.src = image; box.append(img); head.prepend(box); }
    const page = K.stack(head, tiles, live, mid, fromYou, slot, foot);
    page.dataset.room = gid;
    return page;
  }

  /* RALLY from LIVE NOW: the raid prefilled, what to call for, who hears it; a guild message, nothing signed on chain. */
  function rallyTicket(ctx, R, d, m) {
    const raid = m.under_attack || {}, cmd = d.cmd, au = cmd.audience || {};
    const asks = { raid: PLN.test(raid.home || ''), contribute: false, watch: true }, calls = rallyCalls(asks);
    calls.home(raid.home);
    const pick = K.col(...calls.boxes);
    return confirm(ctx, {
      title: 'Rally the guild', verb: 'POST RALLY', w: 340,
      rows: [['ABOUT', label(m.player_id, m.name) + ' · ' + K.placeText(m.planet_id, null, true)], ['RAIDED BY', raid.by ? label(raid.by, raid.by_name) : '—', 'destructive'], ['CALL FOR', pick],
        raid.home ? ['THEIR HOME', K.placeText(raid.home, null, true)] : null, ['WHO HEARS', 'GUILD ROOM' + (au.members == null ? '' : ' · ' + K.num(au.members))], au.needs_you == null ? null : ['IN NEEDS YOU', K.num(au.needs_you), 'primary'],
        cmd.signs_as ? postsAs(cmd) : null, ['SIGNS', 'NOTHING · A GUILD MESSAGE']],
      sign: async () => {
        const chosen = chosenAsks(asks);
        if (!chosen.length) throw Error('Choose what the rally calls for.');
        const plan = { guildId: d.g.guild_id, operator: cmd.me.player, member: m.player_id, planet: m.planet_id, attacker: raid.by, fleet: raid.fleet, home: raid.home, observedRaid: raid, asks: chosen, note: '', direct: false };
        /* Z2: in a founder's guild the rally goes out through that account's own session. */
        const r = cmd.signs_as ? await S.postRallyAs(Object.assign(plan, { sessionKey: cmd.session_key })) : await S.postRally(plan);
        if (!r || !Array.isArray(r.posted) || !r.posted.length) throw Error('Posting acknowledgement incomplete.');
        return { message: 'RALLY POSTED' };
      },
    });
  }
  /* FIRE and GUARD from LIVE NOW: read the raided planet as it stands (mcp_raid_state), your own structs there and the
     raider's in reach; the mirror's preview says the charge or the refusal; the act is signed by you (mcp_struct_act). */
  const AMBIT_MASK = { water: 2, land: 4, air: 8, space: 16 };
  const ambitsOf = mask => Object.keys(AMBIT_MASK).filter(a => (Number(mask) || 0) & AMBIT_MASK[a]);
  const typeOfU = (snap, u) => ((snap && snap.struct_types) || {})[String(u && u.type_id)] || {};
  const structWords = (snap, u) => { const t = typeOfU(snap, u), n = u.type_name || t.class_name || t.type_name || ''; return K.up((K.structName(n) === '—' ? 'STRUCT' : K.structName(n)) + ' ' + u.id); };
  const isCommandShip = (snap, u) => /command/i.test(String(u.type_name || typeOfU(snap, u).class_name || typeOfU(snap, u).type_name || ''));
  const invokeRaw = (command, args) => { const core = window.__TAURI__ && window.__TAURI__.core; return core ? core.invoke(command, args || {}) : Promise.reject(Error('Desktop connection unavailable.')); };
  async function planetNow(m) {
    const st = await S.raidState(m.planet_id), snap = st && st.snapshot;
    if (!snap || !Array.isArray(snap.structs)) throw Error((st && st.reason) || 'The planet could not be read.');
    return snap;
  }
  async function structTicket(ctx, o) {
    const argsNow = () => Object.assign({ player: o.player }, o.args());
    let pv = null;
    try { pv = await S.previewTransfer(o.act, argsNow()); } catch (e) { pv = null; }
    if (!ctx.alive()) return false;
    const rows = o.rows.filter(Boolean).slice(), c = pv && pv.charge, need = c && Number.isFinite(Number(c.need)) ? Number(c.need) : Number(o.charge);
    rows.push(['CHARGE', Number.isFinite(need) && need > 0 ? need + ' · HAVE ' + (c && Number.isFinite(Number(c.has)) ? c.has : '—') + ' · EMPTIES' : need === 0 ? 'NONE' : '—', c && Number(c.has) < need ? 'warning' : null]);
    if (pv && pv.refusal) return Shell.ticket({ title: o.title, rows, refused: String(pv.refusal.words || pv.refusal) });
    return confirm(ctx, { title: o.title, rows, verb: o.verb, tone: o.tone, w: 340,
      sign: async () => { const r = await invokeRaw('mcp_struct_act', { player: o.player, action: o.act, args: argsNow(), exactPlayer: true }); return { message: K.up(String((r && (r.message || r.summary || r.words)) || 'SENT').split('\n')[0].slice(0, 90)) }; } });
  }
  async function fireTicket(ctx, m) {
    const me = m.player_id, raid = m.under_attack || {};
    let snap;
    try { snap = await planetNow(m); } catch (e) { return Shell.ticket({ title: 'Fire on the raider', rows: [['AT', K.placeText(m.planet_id, null, true)]], refused: words(e) }); }
    if (!ctx.alive()) return false;
    const live = u => u && !u.destroyed && u.built !== false;
    const shooters = snap.structs.filter(u => live(u) && u.owner === me && ambitsOf(typeOfU(snap, u).primary_weapon_ambits).length).sort((a, b) => (isCommandShip(snap, b) ? 1 : 0) - (isCommandShip(snap, a) ? 1 : 0));
    const reach = u => { const r = ambitsOf(typeOfU(snap, u).primary_weapon_ambits); return snap.structs.filter(x => live(x) && !x.hidden && x.owner !== me && (raid.by ? x.owner === raid.by : x.side && u.side && x.side !== u.side) && r.includes(x.ambit)); };
    const ready = shooters.filter(u => reach(u).length);
    if (!ready.length) return Shell.ticket({ title: 'Fire on the raider', rows: [['AT', K.placeText(m.planet_id, null, true)], ['RAIDED BY', raid.by ? label(raid.by, raid.by_name) : '—', 'destructive']], refused: shooters.length ? 'NOTHING OF THEIRS IN YOUR REACH' : 'NO WEAPON OF YOURS HERE' });
    let shooter = ready[0], target = reach(shooter)[0];
    const lands = K.L('');
    const paint = () => { const t = typeOfU(snap, shooter), hp = Number(target.health), dmg = Number(t.primary_weapon_damage) || 0; lands.textContent = structWords(snap, target) + (Number.isFinite(hp) ? ' · ' + hp + ' → ' + Math.max(0, hp - dmg) : ''); };
    const targets = K.col(); const drawTargets = () => K.put(targets, ...K.radios('gl-target', reach(shooter).slice(0, 6).map(x => [x.id, structWords(snap, x) + ' · ' + K.up(x.ambit || '')]), target.id, v => { target = reach(shooter).find(x => x.id === v) || target; paint(); }));
    const guns = K.col(...K.radios('gl-gun', ready.slice(0, 4).map(u => [u.id, structWords(snap, u)]), shooter.id, v => { shooter = ready.find(u => u.id === v) || shooter; target = reach(shooter)[0]; drawTargets(); paint(); }));
    drawTargets(); paint();
    const t0 = typeOfU(snap, shooter);
    return structTicket(ctx, { title: 'Fire on ' + K.up(Shell.named(raid.by_name, raid.by) || 'the raider'), act: 'attack', verb: 'FIRE', tone: 'destructive', player: me, charge: t0.primary_weapon_charge,
      args: () => ({ attacker_id: shooter.id, target_id: target.id, weapon: 'primary' }),
      rows: [['SHOOTER', guns], ['AT', K.placeText(m.planet_id, null, true)], ['TARGET', targets], ['LANDS ON', lands]] });
  }
  async function guardTicket(ctx, m) {
    const me = m.player_id;
    let snap;
    try { snap = await planetNow(m); } catch (e) { return Shell.ticket({ title: 'Guard', rows: [['AT', K.placeText(m.planet_id, null, true)]], refused: words(e) }); }
    if (!ctx.alive()) return false;
    const live = u => u && !u.destroyed && u.built !== false;
    const mineHere = snap.structs.filter(u => live(u) && u.owner === me);
    /* Planetary structs cannot defend (v0.21+): a guard is a fleet struct that is not the Command Ship itself. */
    const guards = mineHere.filter(u => (u.category === 'fleet' || u.location_type === 'fleet') && !isCommandShip(snap, u));
    const ship = mineHere.find(u => isCommandShip(snap, u)) || null;
    if (!guards.length || !ship) return Shell.ticket({ title: 'Guard your Command Ship', rows: [['AT', K.placeText(m.planet_id, null, true)]], refused: !ship ? 'NO COMMAND SHIP OF YOURS HERE' : 'NO FLEET STRUCT OF YOURS HERE TO GUARD WITH' });
    let guard = guards.find(u => !u.protects) || guards[0];
    const was = K.L('');
    const paint = () => { was.textContent = guard.protects ? K.up(guard.protects) : 'NOTHING'; };
    const pick = K.col(...K.radios('gl-guard', guards.slice(0, 6).map(u => [u.id, structWords(snap, u) + ' · ' + K.up(u.ambit || '')]), guard.id, v => { guard = guards.find(u => u.id === v) || guard; paint(); }));
    paint();
    return structTicket(ctx, { title: 'Guard your Command Ship', act: 'defend', verb: 'GUARD', player: me, charge: typeOfU(snap, guard).defend_change_charge,
      args: () => ({ defender_id: guard.id, protected_id: ship.id }), rows: [['GUARD', pick], ['PROTECTS', structWords(snap, ship), 'primary'], ['WAS GUARDING', was]] });
  }

  /* R4 #54: acts the running chain lacks are drawn shut (sui-mod-disabled) with the NEXT CHAIN badge right beside them,
     in place of the reason repeated after each at the row's far end. */
  function nextChain(sec) {
    const line = sec && sec.querySelector('.sx-objacts');
    if (!line) return sec;
    const why = line.querySelector('.sx-objacts-why');
    if (why) { const gap = why.previousElementSibling; why.remove(); if (gap && gap.classList.contains('sp')) gap.remove(); }
    const shut = [...line.querySelectorAll('.sui-screen-btn[aria-disabled="true"]')], last = shut[shut.length - 1];
    if (last) { const b = K.B('NEXT CHAIN', 'warning'); b.dataset.next = 'chain'; last.after(b); }
    return sec;
  }
  /* ── The hangar: not on this chain (v0.23.0). Drawn shut, NEXT CHAIN. ── */
  function hangar(ctx, R) {
    const back = scope('command', R);
    const acts = nextChain(K.objActs([{ label: 'BUY', shut: 'NEXT CHAIN' }, { label: 'SELL', shut: 'NEXT CHAIN' }, { label: 'SET PRICES', shut: 'NEXT CHAIN' }, { label: 'MOVE STATION', shut: 'NEXT CHAIN' }]));
    ctx.host.append(K.stack(head('COMMAND', back, 'HANGAR', K.B('NEXT CHAIN', 'warning')), K.sec('HANGAR', state('NEXT CHAIN', 'warning')), acts));
  }

  /* ── Another guild's page (Obj '0') ──────────────────────────────────────── */
  const GTABS = ['OVERVIEW', 'MEMBERS', 'STATIONS', 'BETWEEN US', 'TOKEN'];
  async function readOther(id) {
    const [over, entry, record, one, all, grid, banks, me, inbox, offers, own, roster] = await Promise.all([
      settle(S.guildOverview(id)), settle(S.guildEntry(id)), settle(S.guildRecord(id)), settle(S.guildDiplomacy(id, '14d')), settle(S.guildDiplomacy(undefined, '14d')), settle(S.gridStations()), settle(S.guildBanks()),
      settle(S.accountContext()), settle(S.guildInbox()), settle(S.invites()), settle(S.guildOverview(null)), settle(S.rosterNow())]);
    /* R2: their raiders on us by name (mcp_guild_raiders); without it the record's marks give ids. */
    const raiders = await settle(S.guildRaiders(id));
    if (over.e && entry.e && record.e) throw over.e;
    for (const b of (banks.v && banks.v.banks) || []) learn(b.guild_id, b.name, true);
    for (const b of (banks.v && banks.v.directory) || []) learn(b.guild_id, b.name);
    if (over.v && over.v.guild_id === id) learn(id, over.v.name);
    if (own.v && own.v.guild_id) learn(own.v.guild_id, own.v.name);
    const ib = inbox.v || {}, asked = (ib.requests || []).find(r => r.guild_id === id) || null, invited = (ib.invites || []).find(r => r.guild_id === id) || null;
    const offer = ((offers.v && offers.v.invites) || []).find(v => v && v.guild === id && v.state === 'offered') || null;
    const full = offer ? await settle(S.inviteState(offer.id)) : { v: null };
    const lists = (all.v && all.v.lists) || (one.v && one.v.lists) || null;
    let stance = 'none'; try { stance = lists ? S.guildStanding({ lists }, id) : 'none'; } catch (e) { stance = 'none'; }
    const replicants = Array.isArray(roster.v && roster.v.rows) ? roster.v.rows.filter(r => r && r.role !== 'primary').length : null;
    return { id, over: over.v && over.v.guild_id === id ? over.v : null, overError: over.e || null, entry: entry.v || null, entryError: entry.e || null, board: record.v && record.v.board, one, grid, banks, me: me.v || {}, asked, invited, offer, full: full.v, own: own.v && own.v.ok === true ? own.v : null, stance, replicants, lists, raiders };
  }
  /* C2: your own guild opened as an object is the Guild room's own pages in place: OVERVIEW is the room page, MEMBERS
     the roster, TOKEN the token page (…/@0-1/token never falls back to Command). */
  const OWN_TABS = ['OVERVIEW', 'MEMBERS', 'TOKEN'];
  function guildPage(ctx, id, tab) {
    const word = Obj.tabWord(tab || 'overview');
    ctx.load(async () => {
      const [held, me] = await Promise.all([heldFounders(), settle(S.accountContext())]);
      if ((me.v && me.v.guild_id === id) || held.has(id)) {
        const R = { sub: 'command', gid: held.has(id) ? id : null, rest: [] };
        if (word === 'members' || word === 'token') { await nameFor(id); return { yours: true, R, only: word }; }
        const g = await readGuild(R.gid);
        return { yours: true, R, room: Object.assign(await readRoom(g), { mark: await settle(S.guildMark(g.guild_id)) }) };
      }
      return readOther(id);
    }, d => {
      if (!d.yours) return otherPage(ctx, d, tab);
      ctx.obj.name(gname(id) || id);
      const tabs = ctx.obj.tabs(OWN_TABS);
      if (!d.only) return [tabs, roomPage(ctx, d.R, d.room)];
      /* The room's own screen, drawn into this page: its reads and states are its own. */
      const box = K.col(); box.classList.add('sx-gap'); box.style.alignSelf = 'stretch'; box.dataset.own = d.only;
      const sub = Object.assign({}, ctx, { host: box, load: ctx.loadInto(box) });
      (d.only === 'token' ? token : members)(sub, { sub: d.only, gid: d.R.gid, rest: [] });
      return [tabs, box];
    }, 'READING ' + id);
  }
  /* The ways in, in the order the page offers them, from the guild's own doors (guild_membership.rs `doors`). */
  function otherPage(ctx, d, tab) {
    const id = d.id, o = d.over || {}, e = d.entry || {}, pol = e.policy || {}, name = gname(id) || (d.board && d.board.name) || id, slot = K.col(), G = window.ConsoleGrid;
    ctx.obj.name(name);
    const doors = Array.isArray(e.doors) ? e.doors : [], door0 = a => doors.find(x => x && x.action === a) || null;
    const st = STANCE[d.stance] || 'NEUTRAL', tag = (((d.banks.v && d.banks.v.banks) || []).find(b => b.guild_id === id) || {}).tag;
    const bank = ((d.banks.v && d.banks.v.banks) || []).find(b => b && b.guild_id === id) || null;
    const one = d.one.v && Array.isArray(d.one.v.guilds) ? d.one.v.guilds.find(x => x.guild_id === id) : null, t = one && one.totals;
    const bms = d.one.v && d.one.v.block_ms;
    const ownerId = PID.test(o.owner || '') ? o.owner : null, ownerName = ownerId ? (o.names && o.names[ownerId]) || null : null;
    const invitedBy = d.offer ? d.offer.from : d.invited ? d.invited.proposer : null;
    const way = d.offer || door0('accept_invite') ? K.B('INVITED YOU', 'warning') : d.asked || door0('request_revoke') ? K.B('YOU ASKED', 'warning') : pol.label ? K.B(K.up(pol.direct_open ? 'OPEN BY STAKE' : pol.label)) : null;
    const headNode = K.objHead({ art: K.ibox('guild', d.stance === 'rival' ? 'accent-destructive' : 'accent-secondary', 56), name, kind: (d.stance === 'none' ? '' : st + ' ') + 'GUILD',
      line: [K.L(id + (tag ? ' · [' + K.up(tag) + ']' : ''), 'hint'), d.stance === 'none' ? K.B('NEUTRAL') : null, way, ownerId ? [K.L('OWNER', 'hint'), K.link(K.up(Shell.named(ownerName, ownerId) || ownerId), () => ctx.obj.open(ownerId))] : null],
      doors: [door('Message ' + name, '', id, ownerId)] });
    const shut = {};
    /* C2: a stance (ally, partner, rival) is itself something between us: that tab stays open with no raids read. */
    if (!t && (d.stance === 'none' || d.stance === 'yours')) shut['BETWEEN US'] = 'NOTHING BETWEEN US IN 14 D';
    if (!bank) shut.TOKEN = 'NO TOKEN';
    const tabs = ctx.obj.tabs(GTABS, shut);
    const word = Obj.tabWord(tab || 'overview');
    let body;
    if (word === 'members') body = otherMembers(ctx, d);
    else if (word === 'stations') body = otherStations(d);
    else if (word === 'between-us') body = otherBetween(ctx, d, one, bms, name);
    else if (word === 'token' && bank) body = otherToken(d, bank);
    else body = otherOverview(ctx, d, t, bms, slot, name);
    const foot = K.el('div', 'sx-obj-foot'); K.add(foot, [otherActs(ctx, d, slot, name, word === 'overview' || !['members', 'stations', 'between-us', 'token'].includes(word))]);
    return [headNode, tabs, body, slot, foot];
  }
  function otherTiles(ctx, d) {
    const o = d.over || {}, b = d.board || {}, G = window.ConsoleGrid, homes = G && gridRows({ grid: d.grid }) ? G.ofGuild(gridRows({ grid: d.grid }), d.id) : [];
    const cap = homes.filter(x => x.owns || x.entry).reduce((a, x) => a + (Number(x.s.capacity_mw) || 0), 0), entry = homes.find(x => x.entry), load = entry && G ? G.loadPct(entry.s) : null;
    const members = o.member_count != null ? o.member_count : b.members;
    const memT = K.stat('MEMBERS', members == null ? '—' : K.num(members)), alphaT = alphaStat('ALPHA INFUSED', b.alpha);
    const powerT = tileWith(K.stat('POWER', homes.length ? K.up(K.watts(cap).textContent) : '—'), load == null ? null : 'ENTRY ' + Math.round(load) + '%', load > 90 ? 'warning' : null);
    const tiles = K.grid(4, memT, K.stat('PLANETS', b.planets_complete == null ? '—' : K.num(b.planets_complete)), alphaT, powerT);
    tiles.classList.add('gd-tiles');
    memT.dataset.tile = 'members'; alphaT.dataset.tile = 'alpha'; powerT.dataset.tile = 'power';
    /* C2: how many are human (the replicant watermark), and fourteen days of Alpha infused and power from the guild's
       stat store, each as a spark with its change; both arrive after the page and stay absent when unread. */
    peopleOf(d.id).then(p => { if (!ctx.alive() || !p || p.humans == null) return; const l = K.L(K.num(p.humans) + ' HUMAN', 'hint'); l.dataset.humans = String(p.humans); l.title = K.num(p.humans) + ' human' + (p.replicants == null ? '' : ' · ' + K.num(p.replicants) + ' replicant'); memT.append(l); });
    trendsOf(d.id).then(tr => {
      if (!ctx.alive() || !tr) return;
      for (const [tile, values, what] of [[alphaT, tr.fuel, 'Alpha infused'], [powerT, tr.capacity, 'Power']]) {
        const line = values ? K.series(values, { h: 14, label: what + ', fourteen days' }) : null;
        if (!line) continue;
        const words = changeWords(values), w = K.L(words || '14 D', 'hint');
        line.dataset.trend = tile.dataset.tile; w.dataset.trend = tile.dataset.tile;
        tile.append(line, w);
      }
    });
    return tiles;
  }
  /* The change from the first reading to the last: "+4% · 14 D"; "—" with no first reading to compare. */
  function changeWords(values) {
    const seen = (values || []).filter(v => v != null);
    if (seen.length < 2) return null;
    const a = seen[0], z = seen[seen.length - 1];
    if (!(a > 0)) return null;
    const p = Math.round(((z - a) / a) * 100);
    return (p > 0 ? '+' : p < 0 ? '−' : '') + Math.abs(p) + '% · 14 D';
  }
  /* Every guild's people from the Telemetry crawl, read once in five minutes: {humans, replicants} for one guild. */
  let peopleAt = 0, peopleRead = null;
  function peopleOf(id) {
    if (!S.guildPeople) return Promise.resolve(null);
    if (!peopleRead || Date.now() - peopleAt > 300000) { peopleAt = Date.now(); peopleRead = settle(S.guildPeople()).then(r => { if (r.e) peopleRead = null; return r; }); }
    return peopleRead.then(r => {
      const row = r.v && Array.isArray(r.v.guilds) ? r.v.guilds.find(x => x && x.id === id) : null;
      /* With no filter the crawl counts humans only under `players` (onboarding.rs `segments`: replicant Some(false)). */
      const n = row && row.players != null ? Number(row.players) : NaN, rep = row && row.replicants != null ? Number(row.replicants) : NaN;
      return Number.isFinite(n) && n >= 0 ? { humans: n, replicants: Number.isFinite(rep) ? rep : null } : null;
    });
  }
  /* A guild's Alpha infused (`fuel`) and power (`capacity`) over fourteen days, from the stat store (charts.rs `stat`). */
  const TRENDS = new Map();
  function trendsOf(id) {
    const at = TRENDS.get(id);
    if (at && Date.now() - at.t < 300000) return at.p;
    const p = settle(S.chartSeries([{ source: 'stat', metric: 'fuel', subject: id }, { source: 'stat', metric: 'capacity', subject: id }], 14 * 86400)).then(r => {
      if (r.e) { TRENDS.delete(id); return null; }
      const one = i => { const x = ((r.v && r.v.series) || [])[i]; return x && !x.error && Array.isArray(x.values) ? x.values.map(v => (typeof v === 'number' && Number.isFinite(v) ? v : null)) : null; };
      return { fuel: one(0), capacity: one(1) };
    });
    TRENDS.set(id, { t: Date.now(), p });
    return p;
  }
  /* US and THEM over the fourteen days: ore, raids won, kills, hours wrecked. */
  function usThem(t, bms) {
    const by = t.raids_by || {}, on = t.raids_on || {}, n = v => (v == null || !Number.isFinite(Number(v)) ? '—' : K.num(Number(v)));
    const line = (k, us, them, tu, tt) => { const r = K.tight(K.L(k, 'hint'), K.sp(), K.L(us, tu || null), K.L('·', 'hint'), K.L(them, tt || null)); r.dataset.row = k; return r; };
    const weH = hoursOf(t.erased_blocks && t.erased_blocks.dealt, bms), theyH = hoursOf(t.erased_blocks && t.erased_blocks.by_fire, bms);
    return [K.tight(K.sp(), K.L('US', 'primary'), K.L('THEM', 'destructive')), line('ORE TAKEN', n(t.ore_taken_g), n(t.ore_lost_g), 'primary', 'destructive'), line('RAIDS WON', n(by.landed) + ' OF ' + n(by.total), n(on.landed) + ' OF ' + n(on.total)),
      line('KILLS', n(t.hulls_killed), n(t.hulls_lost)), line('HOURS WRECKED', weH == null ? '—' : weH + ' H', theyH == null ? '—' : theyH + ' H', 'primary', 'destructive')];
  }
  /* Their raiders on us, by how often: R2's read names each with the ore taken (mcp_guild_raiders); without it the
     record's marks name who raided (`theirs`). Each is {id, name, raids, ore|null}. */
  function raidersOnUs(one, d) {
    const r = d && d.raiders && d.raiders.v;
    if (r && r.guild_id === (d && d.id) && Array.isArray(r.raiders)) return r.raiders.filter(x => PID.test(x.player_id || '')).map(x => ({ id: x.player_id, name: x.name || null, raids: Number(x.raids) || 0, ore: Number.isFinite(Number(x.ore)) ? Number(x.ore) : null }));
    const count = new Map(), named = new Map();
    for (const m of (one && one.marks) || []) if (m && m.side === 'on' && PID.test(m.theirs || '')) { count.set(m.theirs, (count.get(m.theirs) || 0) + (Number(m.count) || 1)); if (m.theirs_name) named.set(m.theirs, m.theirs_name); }
    return [...count].sort((a, b) => b[1] - a[1]).map(([id, n]) => ({ id, name: named.get(id) || null, raids: n, ore: null }));
  }
  const raiderLine = (ctx, x) => K.tight(K.link(label(x.id, x.name), () => ctx.obj.open(x.id), 'destructive'), K.sp(), K.L(x.raids + (x.raids === 1 ? ' RAID' : ' RAIDS') + (x.ore == null ? '' : ' · ' + K.num(x.ore) + ' ORE'), 'hint'));
  /* R4 #51: the ways in when neither an invitation nor a request stands: JOIN NOW and ASK, each its own card with its
     tag, its own rows and its own button (what both share stays under IF YOU JOIN). */
  const doorOf = (d, a) => ((d.entry && Array.isArray(d.entry.doors) ? d.entry.doors : []).find(x => x && x.action === a) || null);
  const waysOpen = d => !d.offer && !doorOf(d, 'accept_invite') && !d.asked && !doorOf(d, 'request_revoke') && !!(doorOf(d, 'join') || doorOf(d, 'request'));
  function wayCards(ctx, d, slot, name) {
    if (!waysOpen(d)) return null;
    const pol = (d.entry && d.entry.policy) || {}, shutWhy = dr => (dr && dr.enabled !== true ? K.up(dr.why || 'NOT OPEN TO YOU') : null);
    const card = (tag, rows, label, mod, act, why) => {
      const b = stretch(K.btn(label, mod, why ? null : act, !!why)); b.dataset.way = tag;
      if (why) { b.title = why; b.setAttribute('aria-label', label + ': ' + why); }
      const s = K.sec(tag, ...rows, K.sp(), b, why ? K.L(why, 'warning') : null); s.classList.add('gd-way'); s.dataset.sec = tag;
      return s;
    };
    const cards = [];
    const jd = doorOf(d, 'join'), rd = doorOf(d, 'request');
    if (jd) {
      const stake = minimumNode(pol.minimum), words_ = stake.textContent.trim(), free = !words_ || words_ === 'NONE ASKED' || words_ === '—' || words_ === 'NEVER';
      cards.push(card('JOIN NOW', [K.kv('STAKE', stake, free ? null : 'warning'), K.kv('LANDS AT', 'RANK ' + (pol.entry_rank == null ? (d.over && d.over.entry_rank) || '—' : pol.entry_rank))],
        free ? 'JOIN' : 'JOIN · ' + words_, 'primary', () => joinTicket(ctx, slot, d, name), shutWhy(jd)));
    }
    if (rd) cards.push(card('ASK', [K.kv('STAKE', 'NONE', 'primary'), K.kv('ADMITS', LEVEL[pol.request] || '—')], 'ASK TO JOIN', jd ? 'secondary' : 'primary', () => askTicket(ctx, slot, d, name), shutWhy(rd)));
    const g = K.grid(cards.length, ...cards); g.classList.add('gd-ways'); g.dataset.ways = String(cards.length);
    return g;
  }
  function otherOverview(ctx, d, t, bms, slot, name) {
    const id = d.id, e = d.entry || {}, pol = e.policy || {}, im = e.impact || null, o = d.over || {}, G = window.ConsoleGrid;
    const homes = G && gridRows({ grid: d.grid }) ? G.ofGuild(gridRows({ grid: d.grid }), id) : [], land = homes.find(x => x.entry) || null;
    const one = d.one.v && Array.isArray(d.one.v.guilds) ? d.one.v.guilds.find(x => x.guild_id === id) : null;
    let left;
    if (t) {
      const top = raidersOnUs(one, d)[0];
      left = K.sec('BETWEEN US · 14 D', ...usThem(t, bms), top ? K.tight(K.L('THEIR TOP RAIDER', 'hint'), K.sp(), K.link(label(top.id, top.name), () => ctx.obj.open(top.id), 'destructive'), K.L(top.raids + ' ON US', 'hint')) : null,
        K.tight(K.L('STANCE', 'hint'), K.sp(), K.L('YOURS', 'hint'), stanceBadge(d.stance, t), K.L('THEIRS', 'hint'), K.B(Number(t.raids_on && t.raids_on.total) ? 'RAIDS US' : 'QUIET', Number(t.raids_on && t.raids_on.total) ? 'destructive' : 'default')));
    } else {
      left = K.sec('WHERE YOU WOULD LAND', land ? [K.tight(K.L('STATION', 'hint'), K.sp(), G.station(land.s, 'accent', () => ctx.obj.open(land.s.id))), K.kv('ON IT', land.s.connections == null ? '—' : K.num(land.s.connections)),
        K.kv('EACH GETS', land.s.share_mw == null ? '—' : K.watts(land.s.share_mw)), K.kv('LOAD', (p => (p == null ? '—' : Math.round(p) + '%'))(G.loadPct(land.s)))] : K.kv('STATION', STN.test(o.entry_substation_id || pol.entry_substation || '') ? o.entry_substation_id || pol.entry_substation : '—'),
        o.primary_reactor_id ? K.kv('THEIR REACTOR', o.primary_reactor_id) : null);
    }
    left.dataset.sec = t ? 'BETWEEN US' : 'WHERE YOU WOULD LAND';
    const out = K.grid('minmax(0, 1fr) 236px', left, ifYouJoin(ctx, d, im));
    out.classList.add('gd-two');
    return K.stack(otherTiles(ctx, d), out, wayCards(ctx, d, slot, name));
  }
  /* IF YOU JOIN: the way in, the rank you land at, the station share now and after, the guild you leave, and that
     only you move. */
  function ifYouJoin(ctx, d, im) {
    const e = d.entry || {}, pol = e.policy || {}, o = d.over || {}, doors = Array.isArray(e.doors) ? e.doors : [], has = a => doors.some(x => x && x.action === a);
    const myRank = d.own && d.own.me && d.own.me.rank != null ? d.own.me.rank : null, entry = d.offer ? d.offer.rank : pol.entry_rank != null ? pol.entry_rank : o.entry_rank;
    const myGuild = d.own ? d.own.guild_id : GID.test(d.me.guild_id || '') ? d.me.guild_id : null;
    const ways = [];
    if (d.offer || has('accept_invite')) ways.push(K.tight(K.L('ACCEPTING', 'primary'), K.sp(), K.L('NO FEE · NO STAKE', 'hint')));
    else if (d.asked || has('request_revoke')) ways.push(K.tight(K.L('YOUR REQUEST', 'warning'), K.sp(), K.L(d.asked && d.asked.since ? 'ASKED ' + since(d.asked.since) : 'ASKED', 'hint')), K.kv('ADMITS', LEVEL[pol.request] || '—'));
    /* R4 #51: JOIN NOW and ASK are their own cards under this one (wayCards); here only what both ways share. */
    else if (!has('join') && !has('request')) ways.push(state(e.me && e.me.member ? 'YOU SERVE HERE' : 'NO WAY IN', 'default'));
    /* C2: OR BUY IN whenever they sell ranks to players outside the guild (joinByRankPurchaseEnabled), invited or not:
       the best rank they sell (else their entry rank) and its price off their curve. */
    const buyRank = sellsIn(d) ? Number(o.rank_sale && o.rank_sale.minimum_rank) || Number(pol.entry_rank != null ? pol.entry_rank : o.entry_rank) || null : null;
    const buyIn = buyRank ? fill(K.kv('OR BUY IN', 'RANK ' + buyRank + ' · …')) : null;
    if (buyIn) { buyIn.dataset.buyIn = String(buyRank); settle(S.guildRankQuote(d.id, buyRank)).then(q => { if (ctx.alive() && buyIn.isConnected) put(buyIn, K.kv('OR BUY IN', 'RANK ' + buyRank + ' · ' + (q.v && q.v.ok !== false && q.v.price != null ? units(q.v.price) + ' ' + K.up((q.v.denom_info && q.v.denom_info.display_name) || tokenOf(d) || 'TOKENS') : '—'))); }); }
    const s = K.sec('IF YOU JOIN', ...ways, K.kv('YOUR RANK', (myRank == null ? '—' : String(myRank)) + ' → ' + (entry == null ? '—' : String(entry)), 'primary'),
      im ? K.kv('STATION SHARE', powerShift(im.share_now_mw, im.share_after_mw)) : null, im && im.online_after === false ? K.kv('AFTER', 'SHORT OF POWER', 'destructive') : null,
      myGuild ? K.kv('YOU LEAVE', guildLine(myGuild, 'warning')) : null, K.kv('ONLY YOU MOVE', d.replicants == null ? '—' : K.num(d.replicants) + ' STAY'), buyIn);
    s.dataset.sec = 'IF YOU JOIN';
    return s;
  }
  function otherMembers(ctx, d) {
    const box = fill(K.loading('READING MEMBERS'));
    settle(S.guildMembers(d.id)).then(r => {
      if (!ctx.alive()) return;
      if (r.e) return put(box, K.failed(r.e));
      const list = (r.v && r.v.guild_id === d.id && Array.isArray(r.v.members) ? r.v.members : []).slice().sort((a, b) => (a.rank == null ? 1e9 : a.rank) - (b.rank == null ? 1e9 : b.rank) || byId(a.player_id, b.player_id));
      put(box, list.length ? K.table([['MEMBER', 58], ['RANK', 16], ['QUIET FOR', 26]], list.slice(0, 60).map(m => [K.link(label(m.player_id, m.name), () => ctx.obj.open(m.player_id)), m.rank == null ? '—' : String(m.rank), quiet(m.quiet_blocks, r.v.block_secs)]), { label: 'Members' }) : K.empty('NO MEMBERS'),
        list.length > 60 ? K.L('60 OF ' + K.num(list.length), 'hint') : null);
    });
    const s = K.sec('MEMBERS', box); s.dataset.sec = 'MEMBERS';
    return s;
  }
  function otherStations(d) {
    const G = window.ConsoleGrid, rows = gridRows({ grid: d.grid });
    if (d.grid.e) return K.sec('STATIONS', K.failed(d.grid.e));
    const all = G && rows ? G.ofGuild(rows, d.id) : [];
    const s = K.sec('STATIONS · ' + all.length, all.length ? K.table([['STATION', 34], ['IS', 14], ['MEMBERS', 14], ['EACH', 14], ['LOAD', 10], ['STATE', 14]], all.slice(0, 12).map(x => [G.station(x.s, 'accent', () => Shell.open(x.s.id)), x.entry ? K.B('ENTRY', 'solid') : x.owns ? 'OWNS' : 'MEMBERS',
      K.num(x.members), x.s.share_mw == null ? '—' : K.watts(x.s.share_mw), G.pctNode(G.loadPct(x.s)), G.stationState(x.s)]), { label: 'Stations' }) : K.empty('ON NO STATION'));
    s.dataset.sec = 'STATIONS';
    return s;
  }
  /* BETWEEN US: the fourteen days of raids each way when any were read; with none, what still stands between us: the
     stance you set and since when, theirs (quiet), the stations both guilds' members share, and an invitation either way. */
  function otherBetween(ctx, d, one, bms, name) {
    const t = one && one.totals, days = t && d.one.v ? byDay(d.one.v) : null;
    const chart = K.sec('ORE A DAY · 14 D', days ? warChart([{ id: d.id, up: days.up, dn: days.dn }], { from: d.one.v.from_ms, us: 'WE TOOK', them: 'THEY TOOK', last: ((one && one.marks) || []).reduce((a, m) => (m && m.t_ms && (!a || m.t_ms > a.t_ms) ? m : a), null) }) : K.empty(d.one.e ? 'NOT READ' : 'NO RAIDS EITHER WAY IN 14 D'));
    chart.dataset.sec = 'ORE A DAY';
    const raiders = raidersOnUs(one, d);
    const shared = sharedStations(d);
    const left = K.stack(chart, them(K.sec('THEIR RAIDERS ON US', raiders.length ? raiders.slice(0, 4).map(x => raiderLine(ctx, x)) : K.empty('NONE'))), shared);
    const raidsOn = t ? Number(t.raids_on && t.raids_on.total) || 0 : 0, since = stanceSince(d);
    const stance = K.sec('STANCE', K.tight(K.L('YOURS', 'hint'), K.sp(), stanceBadge(d.stance, t || {}), K.link('CHANGE', () => stanceTicket(ctx, d, name))),
      K.tight(K.L('THEIRS', 'hint'), K.sp(), K.L(raidsOn ? 'RAIDS US · ' + K.num(raidsOn) : 'QUIET', raidsOn ? 'destructive' : null)),
      since ? K.L('SET BY YOU · ' + K.ago(since) + ' AGO', 'hint') : null);
    stance.dataset.sec = 'STANCE';
    const ways = d.offer || d.invited ? K.kv('THEY INVITED YOU', d.offer && d.offer.rank != null ? 'RANK ' + d.offer.rank : 'ENTRY', 'warning') : d.asked ? K.kv('YOU ASKED', since_(d.asked.since), 'warning') : null;
    const right = K.stack(t ? K.sec('BETWEEN US · 14 D', ...usThem(t, bms)) : null, stance, ways ? K.sec('JOINING', ways) : null, them(K.sec('THEIR HANGAR', state('NEXT CHAIN', 'warning'))));
    const out = K.grid('minmax(0, 1fr) 236px', left, right); out.classList.add('gd-two'); out.dataset.between = t ? 'raids' : 'stance';
    return out;
  }
  const since_ = text => since(text);
  /* Their side of a page in the game's enemy theme: the card's tag in the enemy's inverted pair (R4 #47, colour by side). */
  const them = sec => { sec.classList.add('sui-theme-enemy', 'gd-them'); return sec; };
  /* When you set your stance on a guild: your lists keep the time (combat_lists.rs: allied[] and rival_guilds[] carry since_ms). */
  function stanceSince(d) {
    const l = d.lists || {}, hit = [].concat(Array.isArray(l.allied) ? l.allied : [], Array.isArray(l.rival_guilds) ? l.rival_guilds : []).find(x => x && typeof x === 'object' && x.guild_id === d.id);
    return hit && Number(hit.since_ms) > 0 ? Number(hit.since_ms) : null;
  }
  /* Stations where members of both guilds are connected (the grid's per-station guild counts). */
  function sharedStations(d) {
    const G = window.ConsoleGrid, rows = gridRows({ grid: d.grid }), mine = d.own ? d.own.guild_id : GID.test(d.me.guild_id || '') ? d.me.guild_id : null;
    if (!G || !rows || !mine) return null;
    const count = (s, gid) => { const x = (s.guilds || []).find(y => y && y.id === gid); return x ? Number(x.members) || 0 : 0; };
    const both = rows.map(x => x && (x.s || x)).filter(s => s && STN.test(s.id || '') && count(s, mine) > 0 && count(s, d.id) > 0);
    const s = K.sec('STATIONS WE SHARE · ' + both.length, both.length ? K.table([['STATION', 46], ['OURS', 18], ['THEIRS', 18], ['LOAD', 18]], both.slice(0, 6).map(x => [G.station(x, 'accent', () => Shell.open(x.id)), K.num(count(x, mine)), K.num(count(x, d.id)), G.pctNode(G.loadPct(x))]), { label: 'Stations we share' }) : K.empty('NONE'));
    s.dataset.sec = 'SHARED';
    return s;
  }
  function otherToken(d, bank) {
    const o = d.over || {}, hist = (d.banks.v && d.banks.v.history && d.banks.v.history[d.id]) || [], line = hist.map(p => Number(p.ratio)).filter(Number.isFinite);
    const word = K.up(bank.token_name || bank.tag || 'TOKENS');
    const out = K.grid('minmax(0, 1fr) 236px', K.sec('EACH ' + word + ' IN ALPHA', line.length > 1 ? K.stepline(line, 44, null, 'Each ' + word + ' in Alpha') : K.empty('NO HISTORY YET')),
      K.sec('THEIR BANK', K.kv('SUPPLY', units(exact(bank, 'supply'))), K.kv('IN THE BANK', alpha(bank.collateral)), K.kv('EACH', bank.ratio == null ? '—' : alpha(bank.ratio * 1e6), 'primary'),
        K.kv('FEE IN', pct(o.convert_in_fee)), K.kv('FEE OUT', pct(o.convert_out_fee)), K.tight(K.link('BUY ' + word, '#guild/token/' + d.id + '/buy'))));
    out.classList.add('gd-two');
    return out;
  }
  /* ACTIONS: ACCEPT · DECLINE · ASK TO JOIN · WITHDRAW REQUEST · JOIN · BUY IN · SET STANCE, each a ticket in place. */
  function otherActs(ctx, d, slot, name, overview) {
    const id = d.id, e = d.entry || {}, doors = Array.isArray(e.doors) ? e.doors : [], door0 = a => doors.find(x => x && x.action === a) || null, me = d.me.player_id || (e.me && e.me.player_id) || null;
    const carded = !!overview && waysOpen(d);
    const act = (action, title, verb, tone, rows) => guildAct(ctx, slot, { gid: id, name, me, action, args: {}, title, verb, tone, rows });
    const acts = [], why = dr => (dr && dr.enabled !== true ? K.up(dr.why || 'NOT OPEN TO YOU') : null);
    if (d.offer) {
      acts.push({ label: 'ACCEPT', act: () => (d.full ? I.join(d.full).then(x => { if (x && ctx.alive()) ctx.refresh(); }) : null), shut: d.full ? null : 'NOT READ' });
      acts.push({ label: 'DECLINE', tone: 'destructive', act: () => confirm(ctx, { title: 'Decline the invitation', verb: 'DECLINE', tone: 'destructive', rows: [['GUILD', guildLine(id)], ['FROM', I.withId(d.offer.from, d.offer.from_name)], ['ENDS', 'THIS INVITATION'], ['CHANGES', 'NOTHING ELSE']], sign: async () => { await S.inviteDecline(d.offer.id); return { message: 'DECLINED' }; } }) });
    } else if (door0('accept_invite')) {
      acts.push({ label: 'ACCEPT', act: () => acceptTicket(ctx, slot, d, name), shut: why(door0('accept_invite')) });
      acts.push({ label: 'DECLINE', tone: 'destructive', act: () => act('decline_invite', 'Decline the invitation', 'DECLINE', 'destructive', [d.invited && PID.test(d.invited.proposer || '') ? ['FROM', nameNow(d.invited.proposer) + (nameNow(d.invited.proposer) === d.invited.proposer ? '' : ' ' + d.invited.proposer)] : null, ['ENDS', 'THIS INVITATION'], ['CHANGES', 'NOTHING ELSE']].filter(Boolean)) });
    }
    if (door0('request_revoke')) acts.push({ label: 'WITHDRAW REQUEST', tone: 'destructive', act: () => act('request_revoke', 'Withdraw your request', 'WITHDRAW', 'destructive', [d.asked && d.asked.since ? ['ASKED', since(d.asked.since)] : null, ['ENDS', 'YOUR REQUEST'], ['CHANGES', 'NOTHING ELSE']].filter(Boolean)) });
    if (door0('join') && !carded) acts.push({ label: 'JOIN', act: () => joinTicket(ctx, slot, d, name), shut: why(door0('join')) });
    if (door0('request') && !carded) acts.push({ label: 'ASK TO JOIN', tone: acts.length ? 'secondary' : null, act: () => askTicket(ctx, slot, d, name), shut: why(door0('request')) });
    /* BUY IN: their own door when they show it; an invitation hides it (the doors stop at accept/decline), yet a guild
       that sells ranks to outsiders still takes the purchase, so it stays beside ACCEPT, shut by the same block. */
    if (door0('rank')) acts.push({ label: 'BUY IN', tone: 'secondary', act: () => buyInTicket(ctx, d, name), shut: why(door0('rank')) });
    else if (sellsIn(d)) acts.push({ label: 'BUY IN', tone: 'secondary', act: () => buyInTicket(ctx, d, name), shut: why(door0('accept_invite') || door0('join') || door0('request')) });
    acts.push({ label: 'SET STANCE', tone: 'secondary', act: () => stanceTicket(ctx, d, name) });
    return K.objActs(acts);
  }
  /* JOIN (GuildMembershipJoin), from the JOIN NOW card or ACTIONS: the rank, the stake asked, and what the preview says moves. */
  function joinTicket(ctx, slot, d, name) {
    const id = d.id, e = d.entry || {}, me = d.me.player_id || (e.me && e.me.player_id) || null;
    const pol = e.policy || {};
    /* F9: JOIN names the infusions it moves. The chain keeps those on the guild's primary reactor and redelegates the rest
       to it (msg_server_guild_membership_join.go, TokenMigrate); the preview carries their ids (`<reactor>-<address>`).
       R10G: and, from guild_admin.rs `moves`, how much α each holds and that a moved one goes WHOLE; the moved stake can
       still be defused, but not moved again for the redelegation wait (`lock_days`, the staking unbonding time). Only a
       direct join with a join minimum moves anything. */
    const joinMoves = pv => {
      const mv = pv && pv.moves && Array.isArray(pv.moves.infusions) ? pv.moves.infusions.filter(m => m && /^3-\d{1,9}$/.test(m.reactor || '')) : null;
      if (mv) {
        const to = /^3-\d{1,9}$/.test(pv.moves.to || '') ? pv.moves.to : 'THEIR REACTOR', going = mv.filter(m => m.moves === true);
        const total = going.reduce((a, m) => a + (Number(m.amount) || 0), 0), days = Number(pv.lock_days);
        const a = (u, tail) => { const n = K.L(''); K.add(n, [alpha(u, null, { exact: true }), tail]); return n; };
        return [['WHO MOVES', going.length ? 'YOU · ' + going.length + (going.length === 1 ? ' INFUSION' : ' INFUSIONS') : mv.length ? 'YOU · YOUR INFUSIONS STAY' : 'YOU ONLY', going.length ? 'warning' : null]]
          .concat(mv.map(m => ['COUNTS', a(m.amount, ' IN ' + m.reactor + (m.moves === true ? ' → ' + to + ' · ALL OF IT' : ' · STAYS'))]))
          .concat(going.length ? [['INFUSION MOVED', a(String(total), ' TO ' + to), 'warning'], ['THEN', 'ON ' + to + ' · NO MOVE' + (Number.isFinite(days) && days > 0 ? ' FOR ' + days + ' D' : ' FOR THE STAKING WAIT') + ' · DEFUSE ANY TIME']]
            : [['INFUSION MOVED', 'NONE']]);
      }
      const ids = Array.isArray(pv && pv.payload && pv.payload.infusionId) ? pv.payload.infusionId.filter(x => typeof x === 'string') : [];
      const to = (d.over && /^3-\d{1,9}$/.test(d.over.primary_reactor_id || '') ? d.over.primary_reactor_id : null) || ((pv.warnings || []).map(w => (/redelegated to (3-\d{1,9})/.exec(String(w)) || [])[1]).find(Boolean)) || null;
      const rx = ids.map(x => (/^(3-\d{1,9})-/.exec(x) || [])[1]).filter(Boolean), moving = rx.filter(r => r !== to);
      return [['WHO MOVES', !rx.length ? 'YOU ONLY' : moving.length ? 'YOU · ' + moving.length + (moving.length === 1 ? ' INFUSION' : ' INFUSIONS') : 'YOU · YOUR INFUSIONS STAY', moving.length ? 'warning' : null],
        rx.length ? ['INFUSIONS', rx.map(r => (r === to ? r + ' STAYS' : r + ' → ' + (to || 'THEIR REACTOR'))).join(' · ')] : null];
    };
    return guildAct(ctx, slot, { gid: id, name, me, action: 'join', args: {}, title: 'Join ' + name, verb: 'JOIN', tone: null,
      rows: [['YOU JOIN AT', 'RANK ' + (pol.entry_rank == null ? '—' : pol.entry_rank)], ['STAKE ASKED', minimumNode(pol.minimum)]], rowsFrom: pv => joinMoves(pv).concat([leaveRow(d)]) });
  }
  /* ASK TO JOIN (GuildMembershipRequest), the one ticket from every entry: the station you would land on, no stake,
     who admits you. A door the guild shows shut is refused with its own reason; else the backend's preview decides. */
  function askTicket(ctx, slot, d, name) {
    const e = d.entry || {}, pol = e.policy || {}, im = e.impact || {}, door = (Array.isArray(e.doors) ? e.doors : []).find(x => x && x.action === 'request') || null;
    const me = (d.me && d.me.player_id) || (e.me && e.me.player_id) || null;
    const rows = [['LANDS ON', im.substation_after || pol.entry_substation || '—'], ['STAKE', 'NONE · REQUESTS SKIP IT'], ['WHO ADMITS', LEVEL[pol.request] || '—'], ['STANDS', 'UNTIL ANSWERED OR WITHDRAWN'], leaveRow(d)].filter(Boolean);
    if (door && door.enabled !== true) return Shell.ticket({ title: 'Ask to join ' + name, rows, refused: K.up(door.why || 'NOT OPEN TO YOU') });
    return guildAct(ctx, slot, { gid: d.id, name, me, action: 'request', args: {}, title: 'Ask to join ' + name, verb: 'ASK TO JOIN', rows });
  }
  /* Whether they sell ranks to players outside the guild, and you are outside it. */
  const sellsIn = d => { const e = d.entry || {}, pol = e.policy || {}, o = d.over || {}; return !(e.me && e.me.member) && (pol.rank_join === true || !!(o.rank_sale && o.rank_sale.join_enabled === true)); };
  const tokenOf = d => { const b = ((d.banks && d.banks.v && d.banks.v.banks) || []).find(x => x && x.guild_id === d.id); return b ? K.up(b.token_name || b.tag || '') || null : null; };
  const leaveRow = d => { const g = d.own ? d.own.guild_id : GID.test(d.me.guild_id || '') ? d.me.guild_id : null; return g ? ['YOU LEAVE', guildWords(g).toUpperCase() + (d.own && d.own.me && d.own.me.rank != null ? ' · RANK ' + d.own.me.rank : ''), 'warning'] : null; };
  /* THE ONE ACCEPT TICKET (canvas Guild-RivalAccept), from every entry: the rank you land at, that no stake is asked, who
     moves, the guild you leave and what stays behind there (Admin held by name, its token you hold, which can be seized
     once you leave), and the station share now and after (the backend's preview adds it). */
  async function acceptTicket(ctx, slot, d, name) {
    const id = d.id, e = d.entry || {}, pol = e.policy || {}, me = d.me.player_id || (e.me && e.me.player_id) || null, own = d.own;
    const myGuild = own ? own.guild_id : null, oldName = myGuild ? guildWords(myGuild).toUpperCase() : null;
    const admin = own && Array.isArray(own.grants) ? own.grants.find(x => x && x.player_id === me && x.admin) : null;
    let held = null;
    if (myGuild && me) { const inv = await settle(S.transferInventory(me)); const a = inv.v && Array.isArray(inv.v.assets) ? inv.v.assets.find(x => x.denom === 'uguild.' + myGuild && !x.retained) : null; held = a && Number(exact(a, 'amount')) > 0 ? a : null; }
    if (!ctx.alive()) return false;
    const rows = [['YOU JOIN AT', 'RANK ' + (pol.entry_rank == null ? (d.over && d.over.entry_rank) || '—' : pol.entry_rank), 'primary'], ['THEIR ENTRY COST', 'NONE · NO STAKE ASKED'], ['WHO MOVES', 'YOU ONLY']];
    /* R4 #48: what you lose and what stays stand under their own tags; only the losses carry the warning tone. */
    const lose = [leaveRow(d), held ? ['YOU HOLD', unitsExact(exact(held, 'amount')) + ' ' + K.up(held.display_name || 'TOKENS') + ' · SEIZABLE ONCE YOU LEAVE', 'warning'] : null].filter(Boolean);
    const stays = [d.replicants ? ['REPLICANTS', K.num(d.replicants) + ' STAY' + (oldName ? ' IN ' + oldName : '')] : null,
      admin ? ['KEPT BY NAME', 'ADMIN ON ' + (oldName || myGuild)] : null,
      /* R10G: an accepted invitation moves no stake (GuildMembershipInviteApprove carries no infusion; only a direct join does). */
      ['INFUSION MOVED', 'NONE · IT STAYS WHERE IT IS']].filter(Boolean);
    return guildAct(ctx, slot, { gid: id, name, me, action: 'accept_invite', args: {}, title: 'Accept ' + K.up(name) + '\'s invitation', verb: 'ACCEPT', rows, groups: [['YOU LOSE', lose], ['STAYS', stays]], w: 380 });
  }
  /* BUY IN (GuildMembershipJoinByRankPurchase): the rank, its price off their curve in their token, the guild you leave. */
  async function buyInTicket(ctx, d, name) {
    const o = d.over || {}, sale = o.rank_sale || {}, best = Number(sale.minimum_rank) || 0, entry = Number((d.entry && d.entry.policy && d.entry.policy.entry_rank) || o.entry_rank) || 101;
    let target = best || entry, q = null;
    const quote = K.col(K.loading('READING THE PRICE'));
    const read = async () => {
      put(quote, K.loading('READING THE PRICE'));
      const r = await settle(S.guildRankQuote(d.id, target));
      if (!ctx.alive()) return;
      q = r.v && r.v.guild_id === d.id && r.v.target_rank === target ? r.v : null;
      const coin = K.up((q && q.denom_info && q.denom_info.display_name) || tokenOf(d) || 'TOKENS');
      put(quote, r.e ? K.failed(r.e) : !q ? K.failed('Rank quote does not match this guild.') : [K.kv('PRICE', units(q.price) + ' ' + coin, 'primary'), K.kv('YOU HOLD', units(q.balance) + ' ' + coin), q.refusal ? K.alert(K.up(q.refusal), 'destructive') : null]);
    };
    const step = K.step(target, 'Rank to buy', v => { target = v; read(); }, Math.max(1, best || 1), entry);
    read();
    return confirm(ctx, { title: 'Buy your way into ' + K.up(name), verb: 'BUY IN', w: 340,
      rows: [['AT RANK', step], ['QUOTE', quote], ['ONLY IF', 'STILL IN ' + (d.own ? guildWords(d.own.guild_id).toUpperCase() : 'YOUR GUILD')], leaveRow(d)].filter(Boolean),
      sign: async () => {
        if (!q || q.ok !== true) throw Error((q && q.refusal) || 'Refused.');
        const r = await S.guildRankPurchase({ guildId: d.id, operator: d.me.player_id, quote: q });
        return { message: r.tx && r.tx !== '(pending)' ? 'SENT · ' + String(r.tx).slice(0, 12) : 'SENT · CONFIRMATION PENDING' };
      } });
  }
  function stanceTicket(ctx, d, name) {
    let next = d.stance === 'yours' ? 'none' : d.stance;
    const pick = K.col(...K.radios('go-stance', [['none', 'NEUTRAL'], ['rival', 'RIVAL'], ['ally', 'ALLY'], ['partner', 'PARTNER']], next, v => { next = v; }));
    return confirm(ctx, { title: 'Set your stance on ' + K.up(name), verb: 'SET', w: 320, rows: [['NOW', STANCE[d.stance] || 'NEUTRAL'], ['STANCE', pick], ['CHANGES', 'YOUR OWN ORDERS']],
      sign: async () => { if (next === d.stance) throw Error('Stance is already ' + (STANCE[next] || next) + '.'); await S.changeGuildStanding({ guild: d.id, name, before: d.stance, next }, () => true); return { message: 'STANCE SET · ' + STANCE[next] }; } });
  }
  window.Obj.register('0', { tabs: GTABS, render: guildPage });

  /* Who may do what (access.js), on this area's own reading and head. */
  let access_ = null;
  const access = (ctx, R) => (access_ = access_ || window.ConsoleAccess.make({ readGuild, guildSwitch, scope })).guild(ctx, R);
  const VIEWS = { command, members, access, token, diplomacy, inbox };
  Shell.register('guild', {
    about: 'Rally, war plan, members, access, token, diplomacy',
    subs: [['command', 'COMMAND'], ['members', 'MEMBERS'], ['access', 'ACCESS'], ['token', 'TOKEN'], ['diplomacy', 'DIPLOMACY'], ['inbox', 'INBOX']],
    owns: () => resolve(hashParts()).sub,
    tab: tabOf,
    render(ctx) {
      const R = resolve(hashParts());
      if (R.comms) { Shell.go('#comms'); return; }
      /* C3: a member's old screens (members/player/1-N, access/player/1-N) are the player's ONE page, GUILD tab, over the
         list they were opened from. Rewritten once. */
      const one = (R.sub === 'members' || R.sub === 'access') && R.rest[0] === 'player' && PID.test(R.rest[1] || '') ? R.rest[1] : null;
      if (one) { openMember(R, one, true); ctx.host.append(K.loading('OPENING')); return; }
      VIEWS[R.sub](ctx, R);
    },
  });
  window.ConsoleGuildRoute = resolve;
})();
