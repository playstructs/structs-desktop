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
 *   #guild/members[/0-N]/player/1-N · /admit[/1-N] · /invite[/1-N] · /ranks · /rank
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
  const SUBS = ['command', 'members', 'token', 'diplomacy', 'inbox'];
  /* Words the old routes used after the guild id, and where each lands now. */
  const OLD = { defence: ['command'], services: ['command', []], settings: ['command', ['settings']], founders: ['command', ['founders']], members: ['members'], administrators: ['members', ['ranks']],
    permissions: ['members', ['ranks']], treasury: ['token'], diplomacy: ['diplomacy'], targets: ['diplomacy', ['targets']], inbox: ['inbox'] };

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
    return K.link(label(id, name), () => Shell.dossier(id), tone);
  }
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
    /* A planet by its name (K.place: the id beside it in the hint tone, and on its title); a fleet by its id. The words open the dossier, the icon the map. */
    s.append(PLN.test(id) ? K.place(id, null, { link: () => Shell.dossier(id), says: 'Dossier of ', room: !brief, tone }) : who(id, null, tone), icon('planet', 'Open ' + K.placeText(id, null, true) + ' on the map', () => Shell.map(id)));
    return s;
  }
  const door = (what, count, target, owner) => K.door(count || '', null, () => Shell.talk(target, owner), what);
  /* The guild's own room, when Command has read it. */
  const guildRoom = d => (d && d.cmd && d.cmd.rally_room_id ? { roomId: d.cmd.rally_room_id, guildId: d.g.guild_id } : undefined);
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
  const ONE = ['command', 'members', 'token'];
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
    const under = (R.sub === 'members' && ['admit', 'invite', 'ranks'].includes(v)) || (R.sub === 'token' && ['send', 'bank', 'buy'].includes(v)) ? '/' + v : '';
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
  const PERM_WORD = { update: 'EDIT GUILD', endpoint: 'GUILD FILE', 'join rules': 'JOIN RULES', 'entry substation': 'ENTRY STATION', 'names and pictures': 'NAMES AND PICTURES', 'provider open': 'PROVIDERS',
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
    const im = pv.impact;
    if (im && im.substation) { rows.push(['STATION', im.substation]); if (im.share_now_mw != null) rows.push(['EACH MEMBER', powerShift(im.share_now_mw, im.share_after_mw)]); }
    else if (im) {
      if (im.substation_after) rows.push(['STATION', im.substation_after]);
      rows.push(['YOUR POWER', powerShift(im.share_now_mw, im.share_after_mw)]);
      if (im.online_after === false) rows.push(['AFTER', 'SHORT OF POWER', 'destructive']);
    }
    const problems = pv.problems || [], refused = pv.ok !== true;
    const signed = await Shell.ticket({
      title: o.title, rows, verb: o.verb, tone: o.tone || null, refused: refused ? problems.join('; ') || 'Refused.' : null,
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

  /* ═══ COMMAND ══════════════════════════════════════════════════════════ */
  function command(ctx, R) {
    const v = R.rest[0];
    if (v === 'found') return found(ctx, R);
    if (v === 'founders') return founders(ctx, R);
    if (v === 'settings') return settings(ctx, R);
    if (v === 'unknown') { ctx.host.append(K.empty('NO SUCH SCREEN'), K.link('GUILD', '#guild')); return; }
    const event = v === 'rally' || v === 'plan' ? R.rest[1] : null;
    ctx.load(async () => {
      let g;
      try { g = await readGuild(R.gid); } catch (e) { if (!R.gid && /not in a guild/i.test(words(e))) return { none: true }; throw e; }
      /* A guild a founder of yours owns is run from here: its own Command, which no rally or war plan reaches. */
      if (g.founder) {
        const [entry, roster, membership, stations, banks] = await Promise.all([settle(S.guildEntry(g.guild_id)), settle(S.guildMembers(g.guild_id)), settle(S.guildMembership(g.guild_id)), settle(S.energySubstations()), settle(S.guildBanks())]);
        const held = roster.v && roster.v.guild_id === g.guild_id && Array.isArray(roster.v.members) ? roster.v : null;
        owners(held);
        return { g, owned: true, entry, roster: held, rosterError: roster.e || null, membership, stations, banks };
      }
      /* A guild you do not serve in: Command is read only in the guild you serve in. */
      if (!(g.me && g.me.member === true)) {
        const [entry, record] = await Promise.all([settle(S.guildEntry(g.guild_id)), settle(S.guildRecord(g.guild_id))]);
        return { g, visitor: true, entry, record };
      }
      const [cmd, roster] = await Promise.all([S.guildCommand(g.guild_id, v === 'rally' && EV.test(event || '') ? event : undefined), settle(S.guildMembers(g.guild_id))]);
      if (!cmd || cmd.guild !== g.guild_id || !cmd.me || cmd.me.player !== meOf(g) || !Array.isArray(cmd.rallies) || !Array.isArray(cmd.plans)) throw Error('Guild command could not be verified.');
      const d = { g, cmd, roster: roster.v && roster.v.guild_id === g.guild_id && Array.isArray(roster.v.members) ? roster.v : null, rosterError: roster.e || null, nm: names(roster.v) };
      owners(d.roster);
      if (!v) { const [entry, mark, war] = await Promise.all([settle(S.guildEntry(g.guild_id)), settle(S.guildMark(g.guild_id)), settle(S.guildDiplomacy(undefined, '14d'))]); Object.assign(d, { entry, mark, war }); }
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
      if (d.owned) return commandOwned(ctx, R, d);
      if (d.visitor) return visitor(ctx, R, d);
      if (v === 'rally') return EV.test(event || '') ? rallyOpened(ctx, R, d, event) : rallyPost(ctx, R, d);
      if (v === 'plan') return event === 'publish' ? planPublish(ctx, R, d) : planOpened(ctx, R, d);
      if (v === 'priority') return priority(ctx, R, d);
      return commandMain(ctx, R, d);
    }, 'READING GUILD');
  }

  function attacked(d) {
    return ((d.roster && d.roster.members) || []).filter(m => m && m.under_attack && PLN.test(m.planet_id || ''));
  }
  /* A raider by name: a rally's own frame carries only the id; the roster's raid reading for the same raider carries the name. */
  const raiderName = (d, id) => { const m = id ? ((d.roster && d.roster.members) || []).find(x => x && x.under_attack && x.under_attack.by === id && x.under_attack.by_name) : null; return m ? m.under_attack.by_name : null; };
  const coveredBy = (d, m) => (window.ConsoleOpenRaidRally ? window.ConsoleOpenRaidRally(d.cmd.rallies, m.player_id, m.planet_id, m.under_attack) : null);

  function answerRally(ctx, d, rally, o) {
    const raid = (rally.rally && rally.rally.raid) || {}, me = d.cmd.me.player;
    const rows = [['PLANET', raid.planet ? K.placeText(raid.planet, null, true) : '—'], ['AS', me]];
    if (o.action === 'answer') rows.push(['ANSWER', (o.on ? '' : 'REMOVE ') + ANSWERS[o.answer]]);
    else rows.push([o.release ? 'RELEASE' : 'CLAIM', rally.rally.home ? K.placeText(rally.rally.home, null, true) : '—', o.release ? 'warning' : 'primary']);
    return confirm(ctx, {
      title: o.action === 'answer' ? 'Answer rally' : o.release ? 'Release claim' : 'Claim target', rows,
      verb: o.action === 'answer' ? (o.on ? 'ANSWER' : 'REMOVE') : o.release ? 'RELEASE' : 'CLAIM',
      sign: async () => {
        const r = await S.updateRally(Object.assign({ guildId: d.g.guild_id, operator: me, eventId: rally.event_id, roomId: rally.room_id, frame: rally.rally }, o));
        if (!r || r.ok !== true) throw Error('Rally acknowledgement unavailable.');
        return { message: o.action === 'answer' ? 'ANSWER RECORDED' : o.release ? 'CLAIM RELEASED' : 'TARGET CLAIMED' };
      },
    });
  }
  const mine = (rally, key) => (Array.isArray(rally.my_answers) ? rally.my_answers.includes(key) : rally.mine === key);
  const rallyHash = (R, rally) => scope('command', R, 'rally', rally.event_id);

  function rallyCard(ctx, R, d, rally) {
    const f = rally.rally || {}, raid = f.raid || {}, total = rally.tally && Number.isFinite(rally.tally.total) ? rally.tally.total : null, on = mine(rally, ':contributing:');
    const s = K.sec('RALLY · ' + (raid.planet ? K.up(K.placeText(raid.planet, null, true)) : '—'),
      kvw('MEMBER', raid.member ? K.link(K.up(d.nm.get(raid.member) || raid.member), () => Shell.dossier(raid.member)) : '—'),
      kvw('RAIDED BY', who(raid.attacker, raiderName(d, raid.attacker), 'destructive')),
      K.kv('POSTED', K.ago(rally.at_ms) + ' AGO'),
      K.tight(K.L('ANSWERED', 'hint'), K.sp(), door('Rally messages', total ? String(total) : '', guildRoom(d)), K.L(total == null ? '—' : String(total))),
      kvw('TARGET', rally.claim ? K.up(rally.claim.name || rally.claim.player) : f.home ? 'UNCLAIMED' : '—', rally.claim ? null : 'warning'),
      K.row(K.btn('SEE RALLY', 'secondary', rallyHash(R, rally)), K.sp(), K.btn(on ? 'ANSWERED' : 'ANSWER', on ? 'secondary' : 'primary', () => answerRally(ctx, d, rally, { action: 'answer', answer: ':contributing:', on: !on }))));
    s.classList.add('sx-bad');
    return tagged(s);
  }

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

  function commandMain(ctx, R, d) {
    const g = d.g, cmd = d.cmd, rights = cmd.me.rights || {}, policy = d.entry.v && d.entry.v.policy;
    /* The guild's own name, whole, across the top of the window (L9): never fitted into a side card. */
    const top = guildSwitch(R, g, null, K.B(g.me.owner ? 'OWNER' : g.me.rank == null ? 'MEMBER' : 'RANK ' + g.me.rank, 'solid'),
      K.L(K.num(g.member_count) + ' MEMBERS', 'hint'), K.sp(), door('Guild messages', '', guildRoom(d)), K.link('SETTINGS', scope('command', R, 'settings')), K.link('RECORD', () => Shell.dossier(g.guild_id)));
    const about = K.sec('GUILD',
      K.kv('MEMBERS', K.num(g.member_count)),
      K.kv('YOUR RANK', g.me.owner ? 'OWNER' : g.me.rank == null ? '—' : 'RANK ' + g.me.rank, 'primary'),
      K.kv('JOINING', policy ? K.up(policy.label) : '—'),
      /* Joining and inviting are two settings: Members says INVITES CLOSED where this says JOINING OPEN, so both stand here. */
      LEVEL[g.bypass_by_invite] ? K.kv('INVITES', LEVEL[g.bypass_by_invite]) : null,
      K.kv('ENTRY RANK', g.entry_rank == null ? '—' : String(g.entry_rank)),
      K.kv('ENTRY STATION', STN.test(g.entry_substation_id || '') ? K.link(g.entry_substation_id, '#energy/station/' + g.entry_substation_id + '/guild/' + g.guild_id) : '—'));
    const image = d.mark.v && d.mark.v.guild_id === g.guild_id && typeof d.mark.v.image === 'string' && d.mark.v.image.startsWith('data:image/') ? d.mark.v.image : null;
    if (image) { const box = K.el('span', 'pp'); box.style.width = box.style.height = '32px'; const img = K.el('img'); img.alt = ''; img.src = image; box.append(img); top.prepend(box); }

    /* With guilds of your own the switcher at the head lists them; with none, this is the way to the first. */
    const guilds = g.held && g.held.size ? null : K.sec('YOUR GUILDS', (() => { const b = K.bxrow(guildLink(g.guild_id, '#guild/' + g.guild_id, 'primary'), K.sp(), K.L(g.me.owner ? 'OWN' : 'SERVE', 'hint')); b.firstChild.classList.add('el'); b.firstChild.style.minWidth = '0'; b.classList.add('sx-on'); return b; })(),
      K.tight(K.link('FOUND A GUILD', '#guild/command/found')));

    const items = (cmd.priority && cmd.priority.items) || [];
    /* A link is named for where it goes: OPEN is a state on this screen (T12). */
    const change = K.link(rights.direct ? 'CHANGE' : 'PRIORITY', scope('command', R, 'priority'));
    const prio = K.sec('CLUSTER PRIORITY',
      items.length ? [items.slice(0, 3).map((it, i) => K.kv((i + 1) + ' · ' + (TASK[it.task] || K.up(it.task)), K.up(d.nm.get(it.player) || it.player))), K.tight(change)] : state('NOT SET', 'default', change));

    const open = cmd.rallies.filter(r => !r.closed), closed = cmd.rallies.filter(r => r.closed);
    const raids = attacked(d), bare = raids.filter(m => !coveredBy(d, m));
    /* A raided member's planet is theirs: said before the rows that name it are drawn. */
    for (const m of raids) K.places.setOwner(m.planet_id, m.player_id, m.name);
    const canRally = rights.rally === true && !!cmd.rally_room_id;
    const under = K.sec('UNDER ATTACK · ' + (d.rosterError ? '—' : raids.length),
      d.rosterError ? K.failed(d.rosterError) : !raids.length ? state('ALL CLEAR', 'solid') : raids.slice(0, 5).map(m => {
        const rally = coveredBy(d, m);
        const raid = m.under_attack || {};
        /* One raid, three lines that each wrap: who and the rally, where, by whom. The longest callsign and
           "<OWNER>'S PLANET" hold in half the main column. */
        const c = K.col(K.flow(K.link(K.up(Shell.named(m.name, m.player_id)), () => Shell.dossier(m.player_id)), K.sp(),
          rally ? K.link('RALLY', rallyHash(R, rally)) : canRally ? K.link('POST RALLY', scope('command', R, 'rally', 'for', m.player_id), 'warning') : K.L('NO RALLY', 'hint')),
          place(m.planet_id, null, true), K.flow(K.L('BY', 'hint'), raid.by ? who(raid.by, raid.by_name, 'destructive') : K.L('—', 'destructive')));
        c.classList.add('gd-raid'); c.dataset.raid = m.player_id;
        return c;
      }),
      canRally && bare.length ? null : cmd.rally_room_id === null ? K.L('GUILD ROOM NOT JOINED', 'warning') : null);
    const mid = K.stack(
      open.length > 2 || closed.length ? K.sec('RALLIES · 6 H', ...open.slice(2).concat(closed).slice(0, 5).map(r => {
        const raid = (r.rally && r.rally.raid) || {};
        return K.tight(PLN.test(raid.planet || '') ? K.place(raid.planet, null, { link: rallyHash(R, r), says: 'Rally for ' }) : K.link(raid.planet || '—', rallyHash(R, r)), K.L(K.ago(r.at_ms) + ' AGO', 'hint'), K.sp(), K.B(r.closed ? 'CLOSED' : 'OPEN', r.closed ? 'default' : 'warning'));
      })) : null,
      Array.isArray(cmd.log) && cmd.log.length ? K.sec('LAST ACTS', ...cmd.log.slice(0, 4).map(l => K.places.say(K.T(''), K.ago(l.at_ms) + ' AGO · ' + l.words, true))) : null);

    const plan = cmd.plans.reduce((a, p) => (!a || p.version > a.version ? p : a), null);
    const changes = plan && plan.adopt && Number.isFinite(plan.adopt.changes) ? plan.adopt.changes : null;
    const publish = rights.publish ? K.link('PUBLISH', scope('command', R, 'plan', 'publish')) : null;
    const war = K.sec('WAR PLAN' + (plan ? ' · V' + plan.version : ''),
      plan ? [
        K.kv('SET BY', K.up(plan.by_name || plan.by || '—')),
        (plan.lines || []).slice(0, 5).map(l => K.T(l.words || '—')),
        K.kv('ADOPTED', plan.reach && plan.reach.adopted != null ? String(plan.reach.adopted) : '—', 'primary'),
        K.kv('DECLINED', plan.reach && plan.reach.declined != null ? String(plan.reach.declined) : '—'),
        K.kv('YOU', plan.my_response ? K.up(plan.my_response) : 'NO ANSWER', plan.my_response ? 'primary' : 'warning'),
        K.tight(K.link(changes ? 'ADOPT ' + changes : 'PLAN', scope('command', R, 'plan')), K.sp(), publish),
      ] : state('NOT PUBLISHED', 'default', publish));
    /* The side column, then the room's main column: what needs an answer now (rallies, raids, the plan), and under
       it the war record across the whole column (W12: the lower half of a tall window holds it). */
    const now = K.grid(2, under, war);
    now.classList.add('gd-now');
    const main = K.stack(...open.slice(0, 2).map(r => rallyCard(ctx, R, d, r)), now, warStory(d), ...[...mid.childNodes]);
    const g2 = K.grid('216px minmax(0, 1fr)', K.stack(about, guilds, prio), main);
    g2.classList.add('gd-cmd');
    return K.stack(top, g2);
  }

  /* A guild a founder account of yours owns, run from here: who asks to join, who is raided, its power and its token, and
     every setting one press away. Everything is signed as that founder, whose name stands at the head. */
  function commandOwned(ctx, R, d) {
    const g = d.g, gid = g.guild_id, slot = K.col(), policy = d.entry.v && d.entry.v.policy, act = o => guildAct(ctx, slot, Object.assign({ g }, o));
    const top = guildSwitch(R, g, null, null, K.sp(), door('Guild messages', '', gid, g.owner), K.link('SETTINGS', '#guild/command/settings/' + gid), K.link('RECORD', () => Shell.dossier(gid)));
    const ms = d.membership, reqs = ms.v && ms.v.guild_id === gid && Array.isArray(ms.v.requests) ? ms.v.requests : null, members = (d.roster && d.roster.members) || null;
    const dark = members && members.filter(m => m.online === false).length;
    const stations = ((d.stations.v && d.stations.v.substations) || []).filter(x => x && STN.test(x.id || '') && (x.owner === gid || x.owner === g.founder.id || x.id === g.entry_substation_id));
    const cap = stations.reduce((n, x) => n + (Number(x.capacity_mw) || 0), 0);
    const bank = ((d.banks.v && d.banks.v.banks) || []).find(b => b && b.guild_id === gid) || null, token = tokenWord({ g, bank });
    const vault = K.col(alphaStat('TREASURY', null));
    const dstat = K.stat('NO POWER', members ? K.num(dark) : '—', null, dark ? 'destructive' : null);
    const tiles = K.grid(4, K.stat('MEMBERS', g.member_count == null ? '—' : K.num(g.member_count)), dstat, vault, alphaStat('IN THE BANK', bank && bank.collateral));
    /* The treasury is one read per guild you hold, the slowest here: the page does not wait on it. */
    settle(S.transferStores()).then(t => { if (!ctx.alive()) return; const x = t.v && Array.isArray(t.v.guilds) ? t.v.guilds.find(y => y.guild_id === gid) : null; put(vault, alphaStat('TREASURY', x && x.vault_ualpha)); });

    const admitL = can(g, 'approve'), denyL = can(g, 'deny'), cov = ms.v && ms.v.application_coverage;
    const asks = K.sec('ASK TO JOIN · ' + (reqs ? reqs.length : '—'), ms.e ? K.failed(ms.e, ctx.refresh) : !reqs ? K.failed('Membership could not be verified.', ctx.refresh) : [
      cov && cov.complete !== true ? K.alert(K.up(cov.error || 'List may be incomplete'), 'warning') : null,
      reqs.length ? reqs.slice(0, 5).map(p => K.tight(who(p.player_id, p.name), K.L(p.since ? since(p.since) : '', 'hint'), K.sp(),
        denyL.ok ? K.link('DECLINE', () => act({ action: 'deny', args: { player: p.player_id }, title: 'Decline request', verb: 'DECLINE', tone: 'destructive' }), 'destructive') : null,
        admitL.ok ? K.link('ADMIT', scope('members', R, 'admit', p.player_id), 'primary') : K.L(admitL.why, 'warning'))) : K.empty('NO ONE WAITING'),
      K.tight(reqs.length > 5 ? K.link('ALL ' + reqs.length, scope('members', R, 'admit')) : null, K.sp(), K.link('INVITE A PLAYER', scope('members', R, 'invite')))], slot);
    const raids = attacked(d);
    const under = K.sec('UNDER ATTACK · ' + (d.roster ? raids.length : '—'), !d.roster ? K.failed(d.rosterError || 'Guild roster could not be verified.', ctx.refresh) : !raids.length ? state('ALL CLEAR', 'solid') : raids.slice(0, 5).map(m => {
      const raid = m.under_attack || {}, c = K.col(K.flow(who(m.player_id, m.name)), place(m.planet_id, null, true), K.flow(K.L('BY', 'hint'), raid.by ? who(raid.by, raid.by_name, 'destructive') : K.L('—', 'destructive')));
      c.classList.add('gd-raid'); c.dataset.raid = m.player_id;
      return c;
    }));
    const power = K.sec('POWER', d.stations.e ? K.failed(d.stations.e) : !stations.length ? K.empty('NO STATION') : [K.kv('CAPACITY', K.watts(cap)),
      stations.slice(0, 3).map(x => kvw(x.name ? K.up(x.name) : x.id, K.link(x.name ? x.id : 'OPEN', '#energy/station/' + x.id + '/guild/' + gid))), stations.length > 3 ? K.kv('MORE', String(stations.length - 3)) : null]);
    const coin = K.sec('TOKEN', kvw(token, bank ? units(exact(bank, 'supply')) + ' MADE' : d.banks.e ? '—' : 'NONE MADE'), K.kv('IN THE BANK', bank ? alpha(bank.collateral) : '—'),
      K.tight(K.link('MINT', scope('token', R)), K.sp(), K.link('FUND', scope('token', R, 'bank')), K.sp(), K.link('SEND', scope('token', R, 'send'))));
    const about = K.sec('GUILD', kvw('OWNER', ownsIt(g) ? who(g.founder.id, g.founder.label) : who(g.owner, playerName(d, g.owner))), ownsIt(g) ? null : K.kv('YOUR RANK', g.me && g.me.rank != null ? String(g.me.rank) : '—', 'primary'), kvw('JOINING', policy ? K.up(policy.label) : '—'), LEVEL[g.bypass_by_invite] ? K.kv('INVITES', LEVEL[g.bypass_by_invite]) : null,
      K.kv('ENTRY RANK', g.entry_rank == null ? '—' : String(g.entry_rank)),
      kvw('ENTRY STATION', STN.test(g.entry_substation_id || '') ? K.link(g.entry_substation_id, '#energy/station/' + g.entry_substation_id + '/guild/' + gid) : '—'));
    const panel = (id, words, tone) => K.link(words, '#guild/command/settings/' + gid + '/' + id, tone);
    const holders = (g.grants || []).filter(x => !x.owner).length;
    const sett = K.sec('SETTINGS', K.kv('IDENTITY', panel('identity', 'NAME AND LOGO')), K.kv('JOINING', panel('joining', 'WHO GETS IN')), K.kv('MONEY', panel('money', 'FEES ' + pct(g.convert_in_fee) + ' · ' + pct(g.convert_out_fee))),
      K.kv('GRANTS', panel('grants', holders + (holders === 1 ? ' HOLDER' : ' HOLDERS'))), K.kv('OWNER', panel('owner', ownsIt(g) ? 'CHANGE' : 'SEE')));
    const two = K.grid(2, power, coin); two.classList.add('gd-now');
    const out = K.grid('minmax(0, 1fr) 240px', K.stack(asks, under, two), K.stack(about, sett));
    out.classList.add('gd-two');
    return K.stack(top, tiles, out);
  }

  /* A guild you do not serve in: what it is, and the ways in. */
  function visitor(ctx, R, d) {
    const g = d.g, e = d.entry.v, slot = K.col(), board = d.record.v && d.record.v.board;
    const doors = e && Array.isArray(e.doors) ? e.doors : [];
    const im = e && e.impact;
    const join = K.sec('JOIN',
      d.entry.e ? K.failed(d.entry.e) : !doors.length ? K.empty(e && e.me && e.me.member ? 'YOU SERVE HERE' : 'NO WAY IN') : doors.map(dr => {
        const b = stretch(K.btn(K.up(dr.label || dr.action), dr.primary ? 'primary' : 'secondary', () => {
          if (dr.action === 'rank') return Shell.go('#guild/members/' + g.guild_id + '/rank');
          guildAct(ctx, slot, { g, action: dr.action, args: {}, title: dr.label || dr.action, verb: K.up(dr.label || 'SIGN'), tone: dr.action === 'decline_invite' ? 'destructive' : null });
        }));
        K.disable(b, dr.enabled !== true);
        return [b, dr.why ? K.L(caps(dr.why), 'warning') : null];
      }),
      im ? [over('YOUR POWER', powerShift(im.share_now_mw, im.share_after_mw)), K.kv('STATION', im.substation_after || '—'), im.online_after === false ? K.kv('AFTER', 'SHORT OF POWER', 'destructive') : null] : null,
      e && e.pending_elsewhere > 0 ? K.kv('ASKED ELSEWHERE', String(e.pending_elsewhere)) : null, slot);
    const about = guildSec(g.guild_id,
      K.kv('MEMBERS', K.num(g.member_count != null ? g.member_count : board && board.members)),
      kvw('OWNER', who(g.owner, g.names && g.names[g.owner])),
      kvw('JOINING', e && e.policy ? K.up(e.policy.label) : '—'),
      K.kv('ENTRY RANK', g.entry_rank == null ? '—' : String(g.entry_rank)),
      K.kv('PLANETS DONE', board && board.planets_complete != null ? K.num(board.planets_complete) : '—'),
      K.kv('ALPHA', board && board.alpha != null ? alpha(board.alpha) : '—'));
    const go = K.sec('DO', K.tight(K.link('MEMBERS', '#guild/members/' + g.guild_id)), K.tight(K.link('TOKEN', '#guild/token/' + g.guild_id)), K.tight(K.link('STANCE', '#guild/diplomacy/' + g.guild_id)),
      K.tight(K.link('DOSSIER', () => Shell.dossier(g.guild_id)), K.sp(), door('Guild messages', '', g.guild_id, g.owner)));
    return K.stack(K.row(K.back('YOUR GUILD', '#guild'), guildLine(g.guild_id), K.B('VISITOR', 'warning')), K.grid(3, about, join, go));
  }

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
    const asks = { raid: false, contribute: false, watch: true };
    const raidBox = K.chk('RAID THEIR HOME', false, on => { asks.raid = on; }), raidInput = raidBox.querySelector('input');
    const facts = fill();
    function describe() {
      const raid = member.under_attack || {};
      put(facts, K.kv('PLANET', place(member.planet_id)), K.kv('RAIDED BY', K.link(K.up(raid.by_name || raid.by || '—'), () => raid.by && Shell.dossier(raid.by), 'destructive')), K.kv('THEIR HOME', PLN.test(raid.home || '') ? place(raid.home) : '—'));
      raidInput.disabled = !raid.home;
      if (!raid.home) { raidInput.checked = false; asks.raid = false; }
    }
    describe();
    const c1 = K.sec('ABOUT', K.radios('gr-about', raids.slice(0, 8).map(m => [m.player_id, label(m.planet_id, m.name)]), member.player_id, id => { member = raids.find(m => m.player_id === id); describe(); }), facts);
    c1.classList.add('sx-flush');
    const c2 = K.sec('CALL FOR', raidBox, K.chk('CONTRIBUTE', false, on => { asks.contribute = on; }), K.chk('WATCH', true, on => { asks.watch = on; }));
    c2.classList.add('sx-flush');
    const hears = K.sec('WHO HEARS', K.radios('gr-hears', [['room', 'GUILD ROOM'], ['direct', 'ROOM AND MEMBER']], 'room', id => { direct = id === 'direct'; }));
    hears.classList.add('sx-flush');
    const au = cmd.audience || {};
    const reach = K.sec('REACH', K.kv('MEMBERS', au.members == null ? '—' : K.num(au.members)), K.kv('IN NEEDS YOU', au.needs_you == null ? '—' : K.num(au.needs_you), 'primary'), K.kv('ROOM ONLY', au.room_only == null ? '—' : K.num(au.room_only)));
    const field = input('Note', 'NOTE', '', v => { note = v; }); field.style.flex = '1'; field.field.maxLength = 280;
    const slot = K.col();
    const post = K.btn('POST RALLY', 'primary', () => {
      const raid = member.under_attack || {}, chosen = Object.keys(asks).filter(k => asks[k]);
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
  const POLICY = [['open', 'OPEN'], ['application', 'BY REQUEST'], ['invite', 'INVITE ONLY'], ['stake', 'BY STAKE']];
  const STEP_MOD = { done: 'solid', running: 'warning', failed: 'destructive', pending: 'default', skipped: 'default' };
  function found(ctx) {
    let off = null, timer = null;
    ctx.cleanup(() => { if (off) off(); clearTimeout(timer); });
    const ev = window.__TAURI__ && window.__TAURI__.event;
    if (ev && ev.listen) ev.listen('guild-founding', () => { if (ctx.alive()) ctx.refresh(); }).then(f => { if (ctx.alive()) off = f; else f(); }, () => {});
    ctx.load(async () => {
      const [plan, account] = await Promise.all([S.foundPlan(), settle(S.accountContext())]);
      return { plan, account: account.v || {} };
    }, d => {
      const top = head('COMMAND', '#guild/command', 'FOUND A GUILD');
      const st = d.plan && d.plan.state;
      if (st) {
        const steps = st.steps || [], failed = steps.find(s => s.status === 'failed'), done = steps.length && steps.every(s => s.status === 'done' || s.status === 'skipped');
        const start = o => confirm(ctx, o);
        return K.stack(K.row(K.back('COMMAND', '#guild/command'), K.L('FOUNDING ' + K.up((st.choices && st.choices.name) || '')), K.B(d.plan.running ? 'RUNNING' : done ? 'DONE' : failed ? 'STOPPED' : 'WAITING', d.plan.running ? 'warning' : done ? 'solid' : failed ? 'destructive' : 'default')),
          K.grid('minmax(0, 1fr) 210px',
            K.table([['ACT', 46], ['STATE', 18], ['NOTE', 36]], steps.map(s => [K.up(s.label || s.id), K.B(K.up(s.status), STEP_MOD[s.status] || 'default'), K.el('span', 'el', s.error ? K.up(s.error) : s.tx || '')])),
            K.stack(K.sec('GUILD', K.kv('ID', GID.test(st.guild_id || '') ? K.link(st.guild_id, '#guild/' + st.guild_id) : 'NOT YET'), K.kv('POWER FROM', K.up(st.route || '—')), K.kv('STATION', st.substation_id || '—'), K.kv('STARTED', K.ago(st.started_ms) + ' AGO')),
              !d.plan.running && !done ? stretch(K.btn('RESUME', 'primary', () => start({ title: 'Resume founding', verb: 'RESUME', rows: [['GUILD', K.up((st.choices && st.choices.name) || '—')], ['NEXT', K.up(((failed || steps.find(s => s.status === 'pending') || {}).label) || '—')]],
                sign: async () => { await S.foundPlanStart(); return { message: 'FOUNDING RESUMED' }; } }))) : null,
              !d.plan.running ? stretch(K.btn(done ? 'CLEAR' : 'ABANDON', done ? 'secondary' : 'destructive', () => start({ title: done ? 'Clear the plan' : 'Abandon founding', verb: done ? 'CLEAR' : 'ABANDON', tone: done ? null : 'destructive', rows: [['GUILD', K.up((st.choices && st.choices.name) || '—')]],
                sign: async () => { await S.foundPlanAbandon(); return { message: done ? 'CLEARED' : 'ABANDONED' }; } }))) : null)));
      }
      const c = { name: '', tag: '', members: 5, policy: 'application', power: '' };
      const takes = fill(K.empty('NAME THE GUILD')), issues = K.col();
      let pv = null, seq = 0;
      const go = K.btn('FOUND', 'primary', () => {
        if (!pv || pv.ok !== true) return;
        const choices = Object.assign({}, c), cost = pv.cost || {};
        confirm(ctx, {
          title: 'Found a guild', verb: 'FOUND',
          rows: [['NAME', c.name], ['TAG', (pv.choices && pv.choices.tag) || c.tag || '—'], ['JOINING', (POLICY.find(p => p[0] === c.policy) || [])[1]], ['POWER FROM', K.up((pv.power && pv.power.route) || '—')],
            ['COST', alpha(cost.total_ualpha, 'primary')], ['ACTS', String((pv.steps || []).length)], ['CANNOT BE UNDONE', '', 'warning']],
          note: (pv.warnings || []).join(' · ') || null,
          sign: async () => { await S.foundPlanStart(choices); return { message: 'FOUNDING STARTED' }; },
        });
      });
      K.disable(go, true);
      function preview() {
        clearTimeout(timer);
        const mine = ++seq;
        K.disable(go, true);
        if (c.name.trim().length < 3) { pv = null; put(takes, K.empty('NAME THE GUILD')); put(issues); return; }
        put(takes, K.loading('READING THE PLAN'));
        timer = setTimeout(async () => {
          try {
            const r = await S.foundPlanPreview(Object.assign({}, c));
            if (!ctx.alive() || mine !== seq) return;
            pv = r;
            const f = r.founder || {}, p = r.power || {}, cost = r.cost || {};
            put(takes, K.kv('ACTS', String((r.steps || []).length)), K.kv('COST', alpha(cost.total_ualpha, 'primary')), K.kv('YOU HOLD', alpha(f.vault_ualpha)),
              K.kv('POWER HELD', K.watts(p.allocation_mw)), K.kv('EACH OF ' + (p.members || c.members), K.watts(p.share_full_mw)), K.kv('POWER FROM', K.up(p.route || '—')), K.kv('YOU BECOME', 'OWNER', 'primary'),
              f.replicants_stay ? K.kv('REPLICANTS STAY', K.num(f.replicants_stay)) : null);
            put(issues, ...(r.issues || []).slice(0, 4).map(i => K.alert(caps(i.text), i.level === 'block' ? 'destructive' : 'warning')));
            K.disable(go, r.ok !== true);
          } catch (e) { if (ctx.alive() && mine === seq) { pv = null; put(takes, K.failed(e, preview)); } }
        }, 150);
      }
      const set = (k, v) => { c[k] = v; preview(); };
      const c1 = K.sec('NAME', input('Guild name', 'GUILD NAME', '', v => set('name', v)), input('Tag', 'TAG', '', v => set('tag', v)), K.L('MEMBERS TO POWER', 'hint'), K.step(5, 'Members to power', v => set('members', v), 1, 500));
      const j = K.sec('JOINING', K.radios('gf-join', POLICY, c.policy, id => set('policy', id))); j.classList.add('sx-flush');
      const p = K.sec('POWER COMES FROM', K.radios('gf-power', [['', 'BEST ROUTE'], ['personal', 'MY REACTOR'], ['treasury', 'THE TREASURY']], '', id => set('power', id))); p.classList.add('sx-flush');
      return K.stack(top, K.grid(3, c1, K.stack(j, p), K.sec('IT TAKES', takes)), issues,
        K.row(d.account.guild_id ? K.tight(K.L('YOU SERVE IN', 'hint'), (learn(d.account.guild_id, d.account.guild_name), guildLine(d.account.guild_id, 'hint'))) : null, K.sp(), K.btn('CANCEL', 'secondary', '#guild/command'), go));
    }, 'READING THE FOUNDING PLAN');
  }

  /* ── The owner's levers ──────────────────────────────────────────────────
     Every setting the chain keeps for a guild, each behind the permission the chain itself checks
     (guild_admin.rs `lever`): a lever you may not pull is shown shut, with the state word. Each act is
     previewed by the backend and signed from the ticket. */
  const PANELS = [['identity', 'IDENTITY'], ['joining', 'JOINING'], ['money', 'MONEY'], ['grants', 'GRANTS'], ['owner', 'OWNER']];
  const BITS = ['membership', 'token mint', 'token burn', 'endpoint', 'join rules', 'entry substation', 'names and pictures', 'update', 'provider open', 'admin'];
  /* The chain's names for three of them are longer than a tick-box's label holds. */
  const BIT_WORD = { 'entry substation': 'STATION', 'names and pictures': 'NAMES', 'provider open': 'PROVIDERS', endpoint: 'GUILD FILE', update: 'EDIT GUILD' };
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
  function settings(ctx, R) {
    const panel = PANELS.some(p => p[0] === R.rest[1]) ? R.rest[1] : 'identity';
    ctx.load(async () => {
      const g = await readGuild(R.gid);
      const [stations, roster] = await Promise.all([panel === 'joining' ? settle(S.energySubstations()) : { v: null }, panel === 'grants' || panel === 'owner' ? settle(S.guildMembers(g.guild_id)) : { v: null }]);
      const goes = panel === 'owner' && ownsIt(g) ? await settle(S.ownerGoes(g.guild_id)) : { v: null };
      return { g, goes, roster: roster.v && roster.v.guild_id === g.guild_id ? roster.v : null, rosterError: roster.e || null, stations, nm: names(roster.v && roster.v.guild_id === g.guild_id ? roster.v : null) };
    }, d => {
      const g = d.g, back = scope('command', R), slot = K.col(), nameOf = id => playerName(d, id);
      const act = o => guildAct(ctx, slot, Object.assign({ g }, o));
      /* One lever's button: read the form, refuse a bad entry in place, then preview and ticket. */
      /* A button whose face is a bare verb is named for what it sets (three SETs on one screen read apart). */
      const set = (action, title, read, verb, tone) => gated(g, action, K.name(K.btn(verb || 'SET', tone === 'destructive' ? 'destructive' : 'secondary', () => {
        let a; try { a = read(); } catch (e) { put(slot, K.alert(K.up(words(e)), 'warning')); return; }
        put(slot);
        act({ action: a.action || action, args: a.args, title, verb: verb || 'SET', tone, rows: a.rows });
      }), (verb ? verb.charAt(0) + verb.slice(1).toLowerCase() : 'Set') + ': ' + title));
      const shift = (k, was, next) => [k, (was == null || was === '' ? '—' : was) + ' → ' + next, 'primary'];
      const role = g.founder && ownsIt(g) ? 'OWN' : g.me && g.me.owner ? 'OWNER' : g.me && g.me.admin ? 'ADMIN' : g.me && g.me.member ? 'MEMBER' : 'VISITOR';
      const top = guildSwitch(R, g, [K.back('COMMAND', R.gid ? '#guild/' + g.guild_id : back), K.L('SETTINGS')], K.B(role, role === 'VISITOR' ? 'warning' : 'solid'));
      const tabs = K.chips(...PANELS.map(([id, text]) => chip(text, id === panel, '#guild/command/settings/' + (R.gid ? g.guild_id + '/' : '') + id)));
      let body;

      if (panel === 'identity') {
        let name = '', pfp = '', endpoint = '';
        const chain = g.chain_name;
        /* An address keeps its own case (a path is case-sensitive) and is shown whole, wrapping (T13). */
        const own = v => { const n = K.T(v || '—'); n.style.textTransform = 'none'; n.style.overflowWrap = 'anywhere'; n.style.textAlign = 'right'; n.style.minWidth = '0'; n.title = v || ''; n.dataset.address = '1'; return n; };
        const ep = own(g.endpoint);
        const logo = own(g.pfp);
        body = K.grid(3,
          K.sec('NAME', K.kv('ON CHAIN', chain ? nameNode(chain) : '—'), input('New guild name', 'NAME', '', v => { name = v; }),
            K.row(K.sp(), set('name', 'Rename the guild', () => { if (!name.trim()) throw Error('Enter a name.'); return { args: { name: name.trim() }, rows: [shift('NAME', chain, name.trim())] }; }))),
          K.sec('LOGO', K.tight(K.L('NOW', 'hint'), K.sp(), logo), input('New logo address', 'HTTPS://…', '', v => { pfp = v; }),
            K.row(K.sp(), set('pfp', 'Set the logo', () => { if (!pfp.trim()) throw Error('Enter the logo address.'); return { args: { pfp: pfp.trim() }, rows: [['LOGO', pfp.trim(), 'primary']] }; }))),
          K.sec('GUILD FILE', K.tight(K.L('NOW', 'hint'), K.sp(), ep), input('New guild file address', 'HTTPS://…/GUILD.JSON', '', v => { endpoint = v; }),
            K.row(K.sp(), set('endpoint', 'Set the guild file', () => { if (!/^https?:\/\/\S+$/.test(endpoint.trim())) throw Error('Enter the address of the guild file.'); return { args: { endpoint: endpoint.trim() }, rows: [['GUILD FILE', endpoint.trim(), 'primary']] }; }))));
      } else if (panel === 'joining') {
        let stake = '', req = g.bypass_by_request, inv = g.bypass_by_invite, rank = Number(g.entry_rank) || 101, station = '';
        const levels = [['closed', 'CLOSED'], ['permissioned', 'BY GRANT'], ['member', 'ANY MEMBER']];
        const level = (action, title, now, get) => set(action, title, () => { const next = get(); if (!LEVEL[next]) throw Error('Pick a level.'); if (next === now) throw Error('Already ' + LEVEL[now] + '.'); return { args: { level: next }, rows: [shift(title, LEVEL[now], LEVEL[next])] }; });
        const owned = ((d.stations.v && d.stations.v.substations) || []).filter(x => x && x.owner === g.guild_id && STN.test(x.id || ''));
        const stake0 = K.sec('STAKE TO JOIN', K.kv('NOW', minimumNode(g.join_minimum)), input('Alpha infused to join', '0', '', v => { stake = v; }),
          K.row(can(g, 'join_minimum').ok ? K.link('NEVER', () => act({ action: 'join_minimum', args: { amount: U64MAX }, title: 'Stake to join', verb: 'SET', rows: [['STAKE TO JOIN', 'NEVER', 'primary']] })) : null, K.sp(),
            set('join_minimum', 'Stake to join', () => { const n = toBaseZero(stake); return { args: { amount: n }, rows: [['STAKE TO JOIN', n ? alpha(n, 'primary', { exact: true }) : 'NONE ASKED', 'primary']] }; })));
        const byReq = K.sec('WHO ADMITS · REQUESTS', K.radios('gs-req', levels, req, id => { req = id; }), K.row(K.sp(), level('bypass_request', 'BY REQUEST', g.bypass_by_request, () => req))); byReq.classList.add('sx-flush');
        const byInv = K.sec('WHO INVITES', K.radios('gs-inv', levels, inv, id => { inv = id; }), K.row(K.sp(), level('bypass_invite', 'BY INVITE', g.bypass_by_invite, () => inv))); byInv.classList.add('sx-flush');
        const entry = K.sec('NEW MEMBERS', K.kv('ENTRY RANK', g.entry_rank == null ? '—' : String(g.entry_rank), 'primary'),
          K.row(K.step(rank, 'Entry rank', v => { rank = v; }, 1, 101), K.sp(), set('entry_rank', 'Entry rank', () => ({ args: { rank }, rows: [shift('ENTRY RANK', g.entry_rank, rank)] }))),
          K.kv('ENTRY STATION', STN.test(g.entry_substation_id || '') ? K.link(g.entry_substation_id, '#energy/station/' + g.entry_substation_id + '/guild/' + g.guild_id) : '—'),
          owned.length ? K.radios('gs-station', owned.slice(0, 5).map(x => [x.id, K.up(x.name || x.id) + (x.name ? ' ' + x.id : '')]), '', id => { station = id; }) : null,
          input('Entry station', 'STATION ID', '', v => { station = v.trim(); }),
          K.row(K.sp(), set('entry_substation', 'Entry station', () => { if (!STN.test(station)) throw Error('Enter a station id like 4-1.'); return { args: { substation: station }, rows: [shift('ENTRY STATION', g.entry_substation_id, station)] }; })));
        body = K.grid(2, K.stack(stake0, entry), K.stack(byReq, byInv));
      } else if (panel === 'money') {
        let fin = '', fout = '', base = '', step = '', best = Number((g.rank_sale || {}).minimum_rank) || 0, join = !!(g.rank_sale && g.rank_sale.join_enabled), reactor = '';
        const fee = (action, title, now, get) => set(action, title, () => { const f = fraction(get()); return { args: { fee: f }, rows: [shift(title, pct(now), pct(f))] }; });
        const fees = K.sec('BANK FEES', K.kv('FEE IN', pct(g.convert_in_fee)), K.row(input('Fee in, per cent', '%', '', v => { fin = v; }), K.sp(), fee('convert_in_fee', 'FEE IN', g.convert_in_fee, () => fin)),
          K.kv('FEE OUT', pct(g.convert_out_fee)), K.row(input('Fee out, per cent', '%', '', v => { fout = v; }), K.sp(), fee('convert_out_fee', 'FEE OUT', g.convert_out_fee, () => fout)));
        const sale = g.rank_sale || {}, sold = Number(sale.minimum_rank) > 0;
        const ranks2 = K.sec('RANK SALE', K.kv('NOW', sold ? 'RANK ' + sale.minimum_rank + ' AND WORSE' : 'NOT SOLD', sold ? 'primary' : null), K.kv('BASE', units(sale.base_price)), K.kv('STEP', units(sale.step_increase)),
          K.grid(2, K.col(K.L('BASE', 'hint'), input('Base price in tokens', '0', '', v => { base = v; })), K.col(K.L('STEP', 'hint'), input('Step in tokens', '0', '', v => { step = v; }))),
          K.L('BEST RANK SOLD', 'hint'), K.step(best, 'Best rank sold, 0 for none', v => { best = v; }, 0, 101),
          K.chk('NON-MEMBERS BUY THEIR WAY IN', join, on => { join = on; }),
          K.row(K.sp(), set('rank_sale', 'Rank sale', () => {
            const b = base.trim() ? toBaseZero(base) : Number(sale.base_price) || 0, st = step.trim() ? toBaseZero(step) : Number(sale.step_increase) || 0;
            if (!best && join) throw Error('Selling a way in needs a rank on sale.');
            return { args: { base: b, step: st, minimum_rank: best, join_enabled: join }, rows: best ? [['BEST RANK SOLD', String(best), 'primary'], ['BASE', units(b)], ['STEP', units(st)], ['NON-MEMBERS', join ? 'MAY BUY IN' : 'NO']] : [['RANK SALE', 'NOT SOLD', 'warning']] };
          })));
        const power = K.sec('PRIMARY REACTOR', K.kv('NOW', g.primary_reactor_id || '—'), input('Reactor', 'REACTOR ID', '', v => { reactor = v.trim(); }),
          K.row(K.sp(), set('primary_reactor', 'Primary reactor', () => { if (!/^3-\d{1,9}$/.test(reactor)) throw Error('Enter a reactor id like 3-1.'); return { args: { reactor }, rows: [shift('PRIMARY REACTOR', g.primary_reactor_id, reactor)] }; })));
        body = K.grid(3, fees, ranks2, power);
      } else if (panel === 'grants') {
        const grants = g.grants || [], rankGrants = g.rank_grants || [], cov = g.permission_coverage || {};
        let to = 'player', player = '', rank = Number(g.entry_rank) || 101;
        const picked = new Set();
        /* What a holder may do: every permission, by the name the form ticks it by, wrapping onto as many lines as it takes (W8). */
        const holds = labels => { const l = K.L((labels || []).map(b => BIT_WORD[b] || K.up(b)).join(' · ') || '—', 'hint'); l.style.whiteSpace = 'normal'; l.style.minWidth = '0'; l.style.overflowWrap = 'anywhere'; l.dataset.holds = String((labels || []).length); return l; };
        const holder = x => { const c = K.col(K.tight(who(x.player_id, nameOf(x.player_id)), x.owner ? K.B('OWNER', 'solid') : x.admin ? K.B('ADMIN', 'solid') : null), holds((x.labels || []).filter(l => l !== 'admin'))); c.style.gap = '0'; c.dataset.holder = x.player_id; return c; };
        /* The owner, the admins, then everyone by id as a number (1-2 before 1-10), all of them, in a box that scrolls. */
        const sorted = grants.slice().sort((a, b) => (b.owner ? 1 : 0) - (a.owner ? 1 : 0) || (b.admin ? 1 : 0) - (a.admin ? 1 : 0) || byId(a.player_id, b.player_id));
        const list = K.sec('HELD BY PLAYERS · ' + (cov.direct === false ? '—' : grants.length), cov.direct === false ? K.alert(K.up(cov.direct_error || 'Not read'), 'warning') : grants.length
          ? scrollBox(K.col(...sorted.map(holder)), sorted.length) : K.empty('NO GRANTS'));
        const byRank = K.sec('HELD BY RANK · ' + (cov.rank === false ? '—' : rankGrants.length), cov.rank === false ? K.alert(K.up(cov.rank_error || 'Not read'), 'warning') : rankGrants.length
          ? rankGrants.map(x => K.tight(K.L(span(x.rank)), holds(x.labels), K.sp(), can(g, 'rank_permission_revoke').ok ? K.link('TAKE BACK', () => act({ action: 'rank_permission_revoke', args: { permissions: (x.labels || []).filter(l => l !== 'admin') }, title: 'Take back from ranks', verb: 'TAKE BACK', tone: 'destructive', rows: [['FROM', 'EVERY RANK', 'warning'], ['PERMISSIONS', K.up((x.labels || []).join(' · '))]] }), 'destructive') : null))
          : K.empty('NO RANK GRANTS'));
        const boxes = K.grid(2, ...BITS.map(b => K.chk(BIT_WORD[b] || K.up(b), false, on => { if (on) picked.add(b); else picked.delete(b); })));
        const perms = () => { if (!picked.size) throw Error('Pick a permission.'); return [...picked]; };
        const target = K.col();
        const paint = () => put(target, to === 'player' ? input('Player', 'PLAYER ID', player, v => { player = v.trim(); }) : K.row(K.L('RANK 1–', 'hint'), K.step(rank, 'Worst rank that holds it', v => { rank = v; }, 1, 101)));
        paint();
        const form = K.sec('GRANT', K.radios('gs-to', [['player', 'TO A PLAYER'], ['rank', 'TO A RANK AND BETTER']], to, id => { to = id; paint(); }), target, boxes,
          K.row(set('revoke', 'Take back a grant', () => { if (to !== 'player') throw Error('Rank grants are taken back in the list.'); if (!PID.test(player)) throw Error('Enter a player id like 1-42.'); const p = perms(); return { args: { player, permissions: p }, rows: [['TAKES BACK', K.up(p.join(' · ')), 'warning']] }; }, 'TAKE BACK', 'destructive'), K.sp(),
            set('grant', 'Grant on the guild', () => {
              const p = perms();
              if (to === 'rank') { if (p.includes('admin')) throw Error('Admin is granted to a player, never to a rank.'); return { args: { rank, permissions: p }, rows: [['TO', span(rank), 'primary'], ['PERMISSIONS', K.up(p.join(' · '))]], action: 'rank_permission' }; }
              if (!PID.test(player)) throw Error('Enter a player id like 1-42.');
              return { args: { player, permissions: p }, rows: [['PERMISSIONS', K.up(p.join(' · ')), 'primary']] };
            }, 'GRANT')));
        body = K.grid('minmax(0, 1fr) 290px', K.stack(list, byRank), form);
        body.classList.add('gd-grants');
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
        put(out, I.rows(I.pickRow({ name: I.person(h.player, h.name), sub: h.player + (h.guild_name ? ' · ' + h.guild_name : ''), pfp: h.pfp || null, bad: true })), K.alert('NOT A MEMBER', 'warning'),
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
    ctx.load(async () => {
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
    }, d => {
      const count = d.rows.filter(x => x.guild).length + (d.own ? 1 : 0), asks = waiting();
      const top = head('COMMAND', tabHash('command', picked), 'YOUR GUILDS', K.B(String(count), 'solid'), K.sp(), K.btn('FOUND A GUILD', 'secondary', '#guild/command/found'));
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
      /* The address whole, in its own case, on a line of its own, and a control that copies it. */
      const addr = K.T(sel.address || '—', 'hint'); addr.style.textTransform = 'none'; addr.style.overflowWrap = 'anywhere'; addr.style.minWidth = '0'; addr.title = sel.address || ''; addr.dataset.address = '1';
      const copied = K.L('', 'primary');
      const copy = sel.address ? icon('copy', 'Copy the address of ' + label(sel.id, sel.name), async () => { try { await navigator.clipboard.writeText(sel.address); copied.textContent = 'COPIED'; if (K.say) K.say('Address copied'); } catch (e) { copied.textContent = 'COULD NOT COPY'; } }) : null;
      const into = sel.guild ? guildSec(sel.guild, kvw(sel.serves ? 'YOUR ACCOUNT' : 'OWNER', who(sel.id, sel.name)), kvw('WAITING', asks.get(sel.guild) ? K.link(String(asks.get(sel.guild)), '#guild/members/' + sel.guild, 'warning') : '—'), stretch(K.btn('SWITCH TO IT', 'primary', '#guild/command/' + sel.guild))) : K.sec('GUILD', K.tight(K.B('NO GUILD')));
      const account = tagged(K.sec(label(sel.id, sel.name), sel.index == null ? null : K.kv('KEY', String(sel.index)), K.tight(K.L('ADDRESS', 'hint'), K.sp(), copied, copy), addr,
        K.tight(K.link('DOSSIER', () => Shell.dossier(sel.id)), K.sp(), K.link('HOLDINGS', '#assets/holdings'))));
      const tag = K.sec('LABEL', kvw('SIGNS AS', sel.label ? K.up(sel.label) : d.labels ? 'NO LABEL' : '—', sel.label ? 'primary' : 'warning'),
        d.labels ? [input('Label', 'LABEL', '', v => { next = v.trim(); }), K.row(K.sp(), K.btn('SET LABEL', 'secondary', () => {
          if (!next) { put(slot, K.alert('ENTER A LABEL', 'warning')); return; }
          put(slot);
          confirm(ctx, { title: 'Label founder', verb: 'SET', rows: [['FOUNDER', label(sel.id, sel.name)], ['SIGNS AS', (sel.label ? K.up(sel.label) : '—') + ' → ' + K.up(next), 'primary'], ['KEPT', 'ON THIS DEVICE']],
            sign: async () => { const r = await S.founderLabel(sel.id, next); if (!r || r.ok !== true) throw Error('Label not saved.'); return { message: 'LABELLED · ' + K.up((r.founder && r.founder.as) || next) }; } });
        }))] : null, slot);
      return K.stack(top, table, soon, K.grid(3, into, account, tag));
    }, 'READING YOUR GUILDS');
  }

  /* ═══ MEMBERS ══════════════════════════════════════════════════════════ */
  const listState = new Map();
  function members(ctx, R) {
    const v = R.rest[0];
    ctx.load(async () => {
      const g = await readGuild(R.gid);
      const serve = g.me && g.me.member === true && !g.founder;
      const one = v === 'player' && PID.test(R.rest[1] || '') ? R.rest[1] : null;
      const [roster, membership, cmd, stations, invites, standing] = await Promise.all([
        v === 'rank' ? settle(null) : settle(S.guildMembers(g.guild_id)),
        (!v || v === 'admit') && (serve || g.founder || mayRun(g)) ? settle(S.guildMembership(g.guild_id)) : { v: null },
        serve && (!v || v === 'ranks') ? settle(S.guildCommand(g.guild_id)) : { v: null },
        v === 'admit' || v === 'invite' || !v || v === 'station' ? settle(S.energySubstations()) : { v: null },
        !v && (serve || g.founder || mayRun(g)) ? settle(S.invites(g.guild_id)) : { v: null },
        /* The rights somebody holds here: the same reading their page would be changed against. */
        one && one !== g.owner && can(g, 'set_rank').ok ? settle(S.memberPreview(g.guild_id, one, Number(g.entry_rank) || 101, [])) : { v: null },
      ]);
      /* The ranks screen only wants the roster for names: it opens without it. */
      if (roster.e && v !== 'ranks') throw roster.e;
      if (roster.v && (roster.v.guild_id !== g.guild_id || !Array.isArray(roster.v.members))) throw Error('Guild roster could not be verified.');
      owners(roster.v);
      return { g, roster: roster.v || null, membership, cmd, stations, invites, standing, nm: names(roster.v) };
    }, d => (v === 'player' ? memberOne(ctx, R, d) : v === 'admit' ? admit(ctx, R, d) : v === 'invite' ? invite(ctx, R, d) : v === 'ranks' ? ranks(ctx, R, d) : v === 'rank' ? buyRank(ctx, R, d) : memberList(ctx, R, d)), 'READING MEMBERS');
  }
  /* Whose guild a screen is about: the switcher when you have guilds to switch between, else only a guild that is not yours. */
  const guildBar = (R, g, ...after) => (R.gid || (g.held && g.held.size) ? guildSwitch(R, g, null, !g.founder && g.me && g.me.member && g.me.rank != null && g.held && g.held.size ? K.B('RANK ' + g.me.rank, 'solid') : null, K.sp(), ...after) : null);
  /* One word for a member's power, the same in the list, on the member's page and in its badge:
     the chain's own rule (load + structs against capacity + the station's share), as the roster read it. */
  const POWER = m => (m.online === true ? ['POWERED', 'primary', 'default'] : m.online === false ? ['SHORT OF POWER', 'destructive', 'destructive'] : ['NOT READ', null, 'default']);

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
  function memberList(ctx, R, d) {
    const g = d.g, station = R.rest[0] === 'station' && STN.test(R.rest[1] || '') ? R.rest[1] : null, unread = R.rest[0] === 'raid-unread';
    const key = g.guild_id + '/' + (station || (unread ? 'unread' : ''));
    const st = listState.get(key) || { q: '', f: station ? 'dark' : 'all', page: 0 };
    listState.set(key, st);
    const all = d.roster.members.filter(m => (station ? m.substation_id === station : unread ? !Object.prototype.hasOwnProperty.call(m, 'under_attack') : true));
    const entryRank = Number(g.entry_rank);
    const FILTERS = [['all', 'ALL', () => true], ['officers', 'OFFICERS', m => Number.isFinite(entryRank) && m.rank != null && m.rank < entryRank], ['dark', 'NO POWER', m => m.online === false], ['attack', 'RAIDED', m => !!m.under_attack]];
    const chips = K.tight(), body = K.col(), foot = K.tight(), bar = K.tight(), tally = K.col();
    const top = guildBar(R, g), sub = station || unread ? head('ALL MEMBERS', scope('members', R), station ? 'AT STATION ' + station : 'NO RAID READING', station ? K.link('STATION', '#energy/station/' + station + '/guild/' + g.guild_id) : null) : null;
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
      const rows = pool.filter(FILTERS.find(f => f[0] === st.f)[2]);
      st.page = Math.min(st.page, Math.max(0, Math.ceil(rows.length / size) - 1));
      const shown = rows.slice(st.page * size, st.page * size + size);
      /* Only this page's rows are built: a guild holds thousands. */
      /* Without power, the last column is where: the grid counts the same members station by station (D7). */
      const dark = st.f === 'dark';
      const table = shown.length ? K.table([['MEMBER', 54], ['RANK', 10], ['SPARE', 16], [dark ? 'STATION' : 'QUIET FOR', 20]], shown.map(m => [
        K.add(K.el('span', 'ln sx-tight'), [memberName(m, m.player_id === meOf(g) ? 'primary' : null), m.under_attack ? K.B('RAID', 'destructive') : null]),
        m.rank == null ? '—' : String(m.rank),
        m.headroom_mw == null ? (m.online === false ? K.L('SHORT', 'destructive') : '—') : spare(m.headroom_mw),
        dark ? (STN.test(m.substation_id || '') ? K.link(m.substation_id, '#energy/station/' + m.substation_id + '/guild/' + g.guild_id) : K.L('NO STATION', 'hint')) : quiet(m.quiet_blocks, d.roster.block_secs),
      ]), { doors: (r, i) => K.personDoors(shown[i].player_id, shown[i].planet_id, shown[i].name), onRow: i => Shell.go(scope('members', R, 'player', shown[i].player_id)) }) : null;
      if (table) table.classList.add('gd-members');
      put(body, table || K.empty(!all.length ? (unread ? 'NO MEMBER UNREAD' : station ? 'NO MEMBERS HERE' : 'NO MEMBERS') : 'NO MEMBERS MATCH'));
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
    const left = K.stack(top, sub, bar, body, tally, foot);
    draw();
    /* The page size follows the window: measured once the room is on screen, and again when the window changes. */
    let last = guess(), timer = null;
    const refit = () => { if (!ctx.alive()) return; const m = measure(), n = m || guess(); if (m !== measured || n !== last) { measured = m; last = n; draw(); } };
    const resized = () => { clearTimeout(timer); timer = setTimeout(refit, 80); };
    window.addEventListener('resize', resized);
    const first = setTimeout(refit, 0);
    ctx.cleanup(() => { window.removeEventListener('resize', resized); clearTimeout(timer); clearTimeout(first); });

    const right = K.stack(), slot = K.col(), ms = d.membership, serve = g.me && g.me.member === true;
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
      K.tight(serve || g.founder ? K.link('EDIT RANKS', scope('members', R, 'ranks')) : null, K.sp(), K.link('BUY A RANK', scope('members', R, 'rank')))));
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
  function memberOne(ctx, R, d) {
    const g = d.g, id = R.rest[1], back = scope('members', R), m = d.roster.members.find(x => x.player_id === id), me = meOf(g);
    if (m) K.places.setOwner(m.planet_id, m.player_id, m.name);
    if (!m) return K.stack(head('MEMBERS', back, K.up(id || 'MEMBER')), K.empty('NOT IN THIS GUILD'), PID.test(id || '') ? K.tight(K.link('DOSSIER', () => Shell.dossier(id))) : null);
    const slot = K.col(), act = o => guildAct(ctx, slot, Object.assign({ g }, o));
    const grant = (g.grants || []).find(x => x.player_id === m.player_id), power = POWER(m);
    const entry = Number(g.entry_rank) || 101, rankL = can(g, 'set_rank'), kickL = can(g, 'kick'), st = d.standing.v, owner = m.player_id === g.owner, edit = rankL.ok && !owner;
    /* Their rank and what they may do, as the invitation named them: changed here in one act. */
    const has = { rank: m.rank == null ? entry : m.rank, rights: I.known((st && st.rights_now) || []) }, next = { rank: has.rank, rights: has.rights };
    const changeTo = async (rank, rights, words) => { put(slot, K.loading('READING')); const x = await settle(I.setMember(Object.assign({ guild: g.guild_id, player: m.player_id, rank, rights }, words))); if (!ctx.alive()) return; put(slot, x.e ? K.failed(x.e) : null); if (x.v) ctx.refresh(); };
    const save = K.btn('SAVE', 'primary', () => changeTo(next.rank, next.rights, { verb: 'SAVE' }), true);
    const dirty = () => K.disable(save, next.rank === has.rank && next.rights.join() === has.rights.join());
    const rankSec = edit ? I.rankBox({ rank: has.rank, entry, label: 'New rank', change: v => { next.rank = v; dirty(); }, better: n => aboveThem(d, n, m.player_id) }) : K.sec('RANK', K.kv('NOW', m.rank == null ? '—' : String(m.rank), 'primary'));
    const maySec = !edit ? null : d.standing.e || !st ? K.sec('MAY DO', K.failed(d.standing.e || 'Their rights could not be read.', ctx.refresh)) : I.rightsBox({ rights: has.rights, change: v => { next.rights = v; dirty(); } });
    const officerNow = m.rank != null && m.rank < entry || has.rights.length > 0;
    const doActs = edit ? K.row(kickL.ok && m.player_id !== me ? K.btn('REMOVE', 'destructive', () => act({ action: 'kick', args: { player: m.player_id }, title: 'Remove member', verb: 'REMOVE', tone: 'destructive' })) : null, K.sp(),
      officerNow && st ? K.btn('STAND DOWN', 'secondary', () => changeTo(entry, [], { title: 'Stand down', verb: 'STAND DOWN', tone: 'destructive' })) : null, st ? save : null) : null;
    const self = m.player_id === me ? K.tight(K.link('BUY A RANK', scope('members', R, 'rank'))) : null;
    /* DO: the ways out of this page two to a line, then the acts on the member. Acts you may not take stand
       together under the one reason they share, on one line each. */
    const shown = Shell.named(m.name, m.player_id);
    const ways = K.grid(2, K.name(K.link('MESSAGE', () => Shell.talk(m.player_id)), 'Message ' + shown), K.name(K.link('DOSSIER', () => Shell.dossier(m.player_id)), 'Dossier of ' + shown),
      K.name(K.link('SEND', '#assets/send/to/' + m.player_id), 'Send to ' + shown), K.name(K.link('AWARDS', '#lab/dossier/' + m.player_id + '/awards'), 'Awards of ' + shown),
      STN.test(m.substation_id || '') ? (a => { a.style.gridColumn = '1 / -1'; return a; })(K.link('STATION ' + m.substation_id, '#energy/station/' + m.substation_id + '/guild/' + g.guild_id)) : null);
    ways.classList.add('sx-kvs', 'gd-do');
    const acts = [], shutBy = new Map(), shutAs = (why, word) => shutBy.set(why, (shutBy.get(why) || []).concat(word));
    if (!owner && !edit) shutAs(rankL.why, 'RANK AND RIGHTS');
    if (!owner && can(g, 'grant').ok) acts.push(K.link('GRANTS', scope('command', R, 'settings', 'grants')));
    if (!owner && ownsIt(g)) acts.push(K.link('CHANGE THE OWNER', scope('command', R, 'settings', 'owner')));
    if (!owner && m.player_id !== me && !edit) { if (kickL.ok) acts.push(K.link('REMOVE', () => act({ action: 'kick', args: { player: m.player_id }, title: 'Remove member', verb: 'REMOVE', tone: 'destructive' }), 'destructive')); else shutAs(kickL.why, 'REMOVE'); }
    const shut = [...shutBy].map(([why, names]) => { const w = K.L(why, 'warning'); w.classList.add('sx-why'); const c = K.col(K.L(names.join(' · '), 'hint'), w); c.classList.add('sx-shut'); c.title = why; return c; });
    const doSec = K.sec('DO', ways, acts.length ? K.flow(...acts) : null, self, shut, edit ? null : slot);
    /* The longest callsign is read whole beside the portrait: it wraps inside the side column (it ran under the tiles). */
    const idCol = K.col(K.whole(K.up(m.name || m.player_id)), K.L(m.player_id, 'hint'), m.tag ? K.L(K.up(m.tag), 'hint') : null);
    idCol.style.flex = '1'; idCol.style.minWidth = '0'; idCol.dataset.memberHead = m.player_id;
    const left = K.stack(K.row(K.pp(m.pfp, 48), idCol), edit ? null : rankSec, doSec);
    const raid = m.under_attack;
    const right = K.stack(
      K.grid(3, K.stat('RANK', m.rank == null ? '—' : String(m.rank)), m.headroom_mw != null && m.headroom_mw < 0 ? K.stat('SHORT BY', K.watts(-m.headroom_mw), null, 'destructive') : K.stat('SPARE', m.headroom_mw == null ? '—' : K.watts(m.headroom_mw), null, 'primary'),
        Number(d.roster.block_secs) > 0 && m.quiet_blocks != null ? K.stat('QUIET FOR', quiet(m.quiet_blocks, d.roster.block_secs))
          : K.stat('QUIET FOR', m.quiet_blocks == null ? '—' : Number(m.quiet_blocks).toLocaleString('en-US'), m.quiet_blocks === 1 ? 'BLOCK' : 'BLOCKS')),
      edit ? K.grid('minmax(0, 1fr) minmax(0, 1fr)', rankSec, maySec) : null, doActs, edit ? slot : null,
      K.sec('POWER', K.kv('STATE', power[0], power[1]),
        K.kv('STATION', m.substation_id || '—'), m.headroom_mw != null && m.headroom_mw < 0 ? K.kv('SHORT BY', K.watts(-m.headroom_mw), 'destructive') : K.kv('SPARE', m.headroom_mw == null ? '—' : K.watts(m.headroom_mw))),
      /* The member's planet and fleet by whose they are (the id beside the name, and on its title). */
      K.sec('HOME', K.kv('PLANET', PLN.test(m.planet_id || '') ? place(m.planet_id) : '—'), K.kv('FLEET', FLT.test(m.fleet_id || '') ? fleetOf(m) : '—')),
      raid ? (() => { const s = K.sec('UNDER ATTACK', K.kv('RAIDED BY', who(raid.by, raid.by_name, 'destructive')), K.kv('FLEET', FLT.test(raid.fleet || '') ? fleetOf({ name: raid.by_name, player_id: raid.by, fleet_id: raid.fleet }) : '—'), K.kv('SEEN', K.ago(raid.observed_ms) + ' AGO'),
        K.row(K.btn('WATCH', 'secondary', () => Shell.map(m.planet_id)), K.sp(), g.me && g.me.member ? K.btn('RALLY', 'primary', scope('command', R, 'rally', 'for', m.player_id)) : null)); s.classList.add('sx-bad'); return s; })() : null);
    const out = K.grid('190px minmax(0, 1fr)', left, right);
    out.classList.add('gd-one');
    return K.stack(head('MEMBERS', back, K.up(m.name || m.player_id), m.online == null ? null : K.B(power[0], power[2]), m.player_id === g.owner ? K.B('OWNER', 'solid') : grant && grant.admin ? K.B('ADMIN', 'solid') : null, K.sp(), R.gid ? guildLine(g.guild_id, 'hint') : null), out);
  }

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
    const out = fill(), does = fill(), status = fill(), terms = K.stack();
    ctx.cleanup(() => clearTimeout(timer));
    const top = K.stack(guildSwitch(R, g, [K.back('MEMBERS', scope('members', R)), K.L('INVITE A PLAYER')]));
    const paintTerms = () => put(terms, I.rankBox({ rank: next.rank, entry, shut: why, change: v => { next.rank = v; draw(); }, better: n => aboveThem(d, n, sel && sel.player) }), I.rightsBox({ rights: next.rights, shut: why, change: v => { next.rights = v; draw(); } }));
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
        return put(does, K.sec('LET THEM IN', K.kv('RANK', rankWord(), 'primary'), I.mayWords(next.rights) ? kvw('MAY DO', I.mayWords(next.rights), 'primary') : null, K.kv('OWNER', 'UNCHANGED'), c.why ? K.alert(K.up(c.why), 'destructive') : c.player ? K.alert(K.up(c.player + ' is in already'), 'default') : null,
          stretch(K.btn('LET ' + I.person(c.holder, c.holder_name) + ' IN', 'primary', () => run({ title: 'Let them in', verb: 'LET IN', rows: rows(['NEW ACCOUNT OF', who2]), sign: async () => { const x = await S.inviteAdmit(gid, { code: text, rank: next.rank, rights: next.rights }); return { message: 'IN · ' + ((x && x.player) || '') }; } }), c.ok !== true || !!c.player))));
      }
      if (!sel) return put(does, K.sec('INVITATION', K.kv('JOINS WITH', closed ? 'A NEW ACCOUNT' : 'THEIR OWN CHOICE'), K.kv('STANDS', '7 D'), K.kv('SENT IN', 'MESSAGES'), connect(), stretch(K.btn('INVITE', 'primary', () => {}, true))));
      const h = sel, n = I.person(h.player, h.name);
      if (h.can === 'member') {
        const was = I.known(h.rights), gives = next.rights.filter(x => !was.includes(x)), takes = was.filter(x => !next.rights.includes(x));
        return put(does, K.sec('A MEMBER ALREADY', K.kv('RANK', h.rank === next.rank ? String(h.rank) : h.rank + ' → ' + next.rank, 'primary'), gives.length ? kvw('GIVES', I.mayWords(gives), 'primary') : null, takes.length ? kvw('TAKES BACK', I.mayWords(takes), 'warning') : null, why ? K.L(why, 'warning') : null,
          stretch(K.btn('SET RANK AND RIGHTS', 'primary', async () => { put(status, K.loading('READING')); const x = await settle(I.setMember({ guild: gid, player: h.player, rank: next.rank, rights: next.rights })); if (!ctx.alive()) return; put(status, x.e ? K.failed(x.e) : null); if (x.v) Shell.go(scope('members', R, 'player', h.player)); }, !!why || (h.rank === next.rank && !gives.length && !takes.length)))));
      }
      const open = h.can === 'ask' && (inviteL.ok || (closed && can(g, 'join_proxy').ok));
      put(does, K.sec('INVITATION', h.can === 'ask' ? [K.kv('JOINS WITH', closed ? 'A NEW ACCOUNT' : 'THEIR OWN CHOICE'), K.kv('STANDS', '7 D'), K.kv('SENT IN', 'MESSAGES'), connect(), open ? null : K.L(inviteL.why, 'warning')] : K.alert(K.up(h.why || 'Cannot be invited'), 'destructive'),
        stretch(K.btn('INVITE ' + n, 'primary', () => run({ title: 'Invite player', verb: 'INVITE', rows: rows(['PLAYER', I.withId(h.player, h.name)], station ? ['STATION', station] : null).filter(Boolean),
          sign: async () => { const x = await S.inviteSend({ guild: gid, to: h.player, rank: next.rank, rights: next.rights, station: station || null }); return { message: x && x.told === false ? 'INVITED · NOT TOLD IN MESSAGES' : 'INVITED' }; } }), !open))));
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
    const page = K.grid('minmax(0, 1fr) 312px', K.stack(K.sec('WHO', field, out), does, status), terms);
    page.classList.add('gd-two');
    return K.stack(top, page);
  }

  function ranks(ctx, R, d) {
    const g = d.g, back = scope('members', R), me = meOf(g), top = head('MEMBERS', back, 'RANKS', K.sp(), R.gid ? guildLine(g.guild_id, 'hint') : null), slot = K.col();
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
      for (const x of (banks.v && banks.v.banks) || []) learn(x.guild_id, x.name, true);
      const bank = banks.v && Array.isArray(banks.v.banks) ? banks.v.banks.find(b => b.guild_id === g.guild_id) : null;
      const store = stores.v && Array.isArray(stores.v.guilds) ? stores.v.guilds.find(s => s.guild_id === g.guild_id) : null;
      return { g, me, banks, stores, bank, store, history, inventory, fund, series: (banks.v && banks.v.history && banks.v.history[g.guild_id]) || [] };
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
    const out = K.grid('minmax(0, 1fr) 232px', K.stack(activity, held), K.stack(fees, mint));
    out.classList.add('gd-two');
    return K.stack(guildBar(R, d.g, door('Guild messages')), fails.map(e => K.failed(e, ctx.refresh)), tokenStats(d), out);
  }

  function tokenSend(ctx, R, d) {
    const g = d.g, back = scope('token', R), top = head('TOKEN', back, 'SEND FROM THE TREASURY', K.sp(), R.gid ? guildLine(g.guild_id, 'hint') : null), s = d.store, slot = K.col();
    if (d.stores.e) return K.stack(top, K.failed(d.stores.e, ctx.refresh));
    if (!s) return K.stack(top, K.empty('NOT YOUR TREASURY'));
    const assets = (s.assets || []).filter(a => a.sendable !== false);
    let hit = null, denom = (assets[0] && assets[0].denom) || 'ualpha', amount = '', seq = 0, timer = null;
    ctx.cleanup(() => clearTimeout(timer));
    const found = K.col();
    const paintHits = hits => put(found, ...(hits.length ? hits.slice(0, 5).map(h => {
      const b = K.bxrow(h.kind === 'player' ? K.pp(h.pfp, 20) : K.ibox(h.kind === 'guild' ? 'guild' : 'key', null, 20), K.col(K.L(K.up(h.name || h.to)), K.L(h.kind === 'address' ? 'ADDRESS' : K.up(h.id + (h.guild_name ? ' · ' + h.guild_name : '')), 'hint')), K.sp(),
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
        over('TO', hit ? K.up(hit.name || hit.to) : '—', hit ? 'primary' : null),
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

  function tokenBank(ctx, R, d) {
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
  function tokenBuy(ctx, R, d) {
    const g = d.g, back = scope('token', R), slot = K.col(), denom = 'uguild.' + g.guild_id;
    const top = head('TOKEN', back, 'BUY ' + tokenWord(d), K.sp(), R.gid ? guildLine(g.guild_id, 'hint') : null);
    const inv = d.inventory.v && Array.isArray(d.inventory.v.assets) ? d.inventory.v.assets.filter(a => !a.retained) : [];
    const banks = (d.banks.v && d.banks.v.banks) || [];
    const purses = [{ id: 'ualpha', word: 'ALPHA', held: (inv.find(a => a.denom === 'ualpha') || {}).amount, gid: null }]
      .concat(inv.filter(a => /^uguild\.0-\d{1,9}$/.test(a.denom) && a.denom !== denom && Number(a.amount) > 0 && banks.some(b => b.guild_id === a.denom.slice(7)))
        .map(a => ({ id: a.denom, word: K.up(a.display_name || a.denom), held: a.amount, gid: a.denom.slice(7) })));
    let pay = 'ualpha', amt = '', floor = '', floorSet = false;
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
    return K.stack(top, [d.banks.e].filter(Boolean).map(e => K.failed(e, ctx.refresh)), tokenStats(d), !pool(d.bank) ? K.alert('THIS BANK HAS NO RATE YET', 'warning') : null, K.grid(3, pick, form, bankSec));
  }

  /* ═══ DIPLOMACY ════════════════════════════════════════════════════════ */
  const dipState = { q: '', f: 'all' };
  function diplomacy(ctx, R) {
    if (R.rest[0] === 'targets') return R.gid ? targets(ctx, R) : Shell.go('#guild/diplomacy');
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
          { on: rows.findIndex(x => x.id === sel), onRow: i => Shell.go('#guild/diplomacy/' + rows[i].id), doors: (r, i) => door('Message ' + (rows[i].name || rows[i].id), '', rows[i].id, rows[i].owner), label: 'Guilds, ' + scopeWords })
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
      let right = K.stack(
        K.sec('YOUR STANCES', K.kv('RIVALS', String(count('rival')), count('rival') ? 'destructive' : null), K.kv('ALLIES', String(count('ally'))), K.kv('PARTNERS', String(count('partner'))), K.kv('NEUTRAL', String(count('none')))),
        K.sec(scopeWords, over('OUR SIDE', ours()), K.kv('AGAINST', fought.length + (fought.length === 1 ? ' GUILD' : ' GUILDS')), K.kv('OUR RAIDS', fought.length ? K.num(sum(t => t.raids_by && t.raids_by.total)) : '—'), K.kv('THEIR RAIDS', fought.length ? K.num(sum(t => t.raids_on && t.raids_on.total)) : '—'),
          K.kv('ORE TAKEN', fought.length ? K.num(sum(t => t.ore_taken_g)) : '—', 'primary'), K.kv('ORE LOST', fought.length ? K.num(sum(t => t.ore_lost_g)) : '—', 'destructive'),
          K.tight(K.link('WAR PLAN', '#guild/command/plan'))));
      if (sel) {
        const row = all.find(x => x.id === sel), now = (lists.yours || []).includes(sel) ? 'yours' : stance(sel);
        const pair = d.one.v && Array.isArray(d.one.v.guilds) ? d.one.v.guilds.find(x => x.guild_id === sel) : null, t = (pair && pair.totals) || (row && row.t), name = gname(sel);
        const n = v => (typeof v === 'number' && Number.isFinite(v) ? K.num(v) : '—');
        let next = now;
        const slot = K.col();
        const facts = guildSec(sel, d.one.e ? K.failed(d.one.e) : null,
          over('COUNTED', scopeWords), over('OUR SIDE', ours()),
          K.kv('OUR RAIDS', t ? n(t.raids_by && t.raids_by.total) : '—'), K.kv('THEIR RAIDS', t ? n(t.raids_on && t.raids_on.total) : '—'),
          K.kv('ORE TAKEN', t ? n(t.ore_taken_g) : '—', 'primary'), K.kv('ORE LOST', t ? n(t.ore_lost_g) : '—', 'destructive'),
          K.kv('STRUCTS KILLED', t ? n(t.hulls_killed) : '—'), K.kv('STRUCTS LOST', t ? n(t.hulls_lost) : '—'),
          over('OUR WORK LOST', t && t.erased_blocks && t.erased_blocks.by_fire_words ? K.up(t.erased_blocks.by_fire_words) : '—', 'destructive'),
          over('THEIR WORK LOST', t && t.erased_blocks && t.erased_blocks.dealt_words ? K.up(t.erased_blocks.dealt_words) : '—', 'primary'));
        const off = row && mismatched(row);
        const st = now === 'yours' ? K.sec('STANCE', K.kv('THIS GUILD', 'YOURS', 'primary')) : K.sec('STANCE', off ? (() => { const r = K.tight(stanceBadge(row.st, row.t)); r.style.padding = 'var(--spacing-xs) 0'; return r; })() : null, K.radios('gd-stance', [['none', 'NEUTRAL'], ['rival', 'RIVAL'], ['ally', 'ALLY'], ['partner', 'PARTNER']], now, id => { next = id; }), slot,
          stretch(K.btn('SET STANCE', 'secondary', () => {
            if (next === now) { put(slot, K.alert('STANCE IS ALREADY ' + STANCE[now], 'default', 'info')); return; }
            put(slot);
            confirm(ctx, { title: 'Set stance', verb: 'SET', rows: [['GUILD', guildLine(sel)], ['STANCE', STANCE[now] + ' → ' + STANCE[next], next === 'rival' ? 'destructive' : 'primary'], ['CHANGES', 'YOUR OWN ORDERS']],
              sign: async () => { await S.changeGuildStanding({ guild: sel, name, before: now, next }, () => true); return { message: 'STANCE SET · ' + STANCE[next] }; } });
          })));
        if (now !== 'yours') st.classList.add('sx-flush');
        right = K.stack(facts, st, K.sec('DO', K.tight(K.link('TARGETS', '#guild/diplomacy/' + sel + '/targets')), K.tight(K.link('WAR PLAN', '#guild/command/plan')), K.tight(K.link('GUILD', '#guild/' + sel)),
          K.tight(K.link('DOSSIER', () => Shell.dossier(sel)), K.sp(), door('Message ' + (name || sel), '', sel))));
      }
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
        put(hits, ...(found.length ? found.map(id => { const r = K.tight(guildLink(id, '#guild/' + id), gname(id) ? K.L(id, 'hint') : null, K.sp(), K.name(K.link('ASK', '#guild/' + id), 'Ask ' + guildWords(id))); r.dataset.ask = id; return r; }) : q ? [K.empty('NO GUILD MATCHES')] : []));
      });
      const askBox = K.sec('ASK ANOTHER GUILD', finder, hits);
      askBox.dataset.finder = 'guild';
      const other = [askBox, K.tight(K.link('JOIN BY CODE', '#guild/inbox/code'))];
      const table = rows.length ? K.table([['GUILD', 36], ['FROM', 18], ['RANK', 16], ['STATE', 30]], rows.map(r => [
        guildLine(r.guild_id, sel === r ? 'primary' : null), r.invited ? (r.offer ? I.person(r.offer.from, r.offer.from_name) : r.proposer || '—') : 'YOU', r.offer ? K.L(String(r.offer.rank), 'primary') : K.L('ENTRY', 'hint'),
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
          ? [K.btn('DECLINE', 'destructive', () => act('decline_invite', 'Decline invitation', 'DECLINE', 'destructive')), K.btn('JOIN', 'primary', () => act('accept_invite', 'Join ' + (sel.guild_name || sel.guild_id), 'JOIN'))]
          : [K.btn('WITHDRAW', 'destructive', () => act('request_revoke', 'Withdraw request', 'WITHDRAW', 'destructive'))]) : null), ...other);
      } else left.append(slot, ...other);
      const hist = Array.isArray(data.history) ? data.history.filter(h => h && h.player_id === me) : null;
      const b = d.record && d.record.board;
      const right = K.stack(
        K.sec('YOU NOW', K.kv('GUILD', GID.test(data.guild_id || '') ? guildLink(data.guild_id, '#guild') : '—'), K.kv('RANK', d.own && d.own.me && d.own.me.rank != null ? String(d.own.me.rank) : '—'), K.kv('PLAYER', me)),
        sel ? guildSec(sel.guild_id, K.kv('MEMBERS', b && b.members != null ? K.num(b.members) : '—'), K.kv('PLANETS DONE', b && b.planets_complete != null ? K.num(b.planets_complete) : '—'),
          sel.invited && PID.test(sel.proposer || '') ? K.kv('INVITED BY', who(sel.proposer)) : null, K.tight(K.link('GUILD', '#guild/' + sel.guild_id), K.sp(), K.link('DOSSIER', () => Shell.dossier(sel.guild_id)))) : null,
        data.history_error ? K.sec('DECIDED', K.failed(data.history_error)) : hist && hist.length ? K.sec('DECIDED', ...hist.slice(0, 4).map(h => K.tight(guildLine(h.guild_id), K.sp(), K.L(K.up(h.status || '—'), h.status === 'approved' ? 'primary' : 'hint')))) : null);
      return K.grid('minmax(0, 1fr) 210px', left, right);
    }, 'READING YOUR INVITATIONS');
  }

  const VIEWS = { command, members, token, diplomacy, inbox };
  Shell.register('guild', {
    about: 'Rally, war plan, members, token, diplomacy',
    subs: [['command', 'COMMAND'], ['members', 'MEMBERS'], ['token', 'TOKEN'], ['diplomacy', 'DIPLOMACY'], ['inbox', 'INBOX']],
    owns: () => resolve(hashParts()).sub,
    tab: tabOf,
    render(ctx) {
      const R = resolve(hashParts());
      if (R.comms) { Shell.go('#comms'); return; }
      VIEWS[R.sub](ctx, R);
    },
  });
  window.ConsoleGuildRoute = resolve;
})();
