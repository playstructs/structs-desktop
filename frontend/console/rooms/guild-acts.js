/* Structs Desktop — what a guild can do: every act that signs, its preview, its ticket and its arithmetic, and the
 * readings they stand on. The rooms draw; this signs. Shapes follow src-tauri: guild_admin.rs, guild_membership.rs,
 * guild_command.rs, guild_founding.rs, ticket_acts.rs, diplomacy.rs, war.rs.
 *
 * window.GuildActs. resolve(parts) reads an address of the first Guild room and says what it named.
 */
(function () {
  'use strict';
  const K = window.Kit, Shell = window.Shell, S = window.ConsoleServices, I = window.GuildInvites;
  const GID = /^0-\d{1,9}$/, PID = /^1-\d{1,9}$/, PLN = /^2-\d{1,9}$/, STN = /^4-\d{1,9}$/, FLT = /^9-\d{1,9}$/, EV = /^\$[!-~]{1,254}$/;
  /* Something typed that names one thing: an id, not a name that may match several. */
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
  /* `Before → after`: it breaks at the arrow, never inside a number. */
  const change = (text, tone) => { const i = String(text).indexOf(' → '); if (i < 0) return raw(text, tone); const two = [String(text).slice(0, i + 2), String(text).slice(i + 3)].map(t => { const n = raw(t, tone); n.classList.add('gl-uncut'); return n; }); return K.tight(...two); };
  const raw = (text, tone) => K.L(text == null ? '—' : String(text), tone);
  /* An Alpha amount, given in μAlpha: in grams, written one way (K.grams; exact for digit strings and BigInt). */
  function alpha(u, tone, opts) {
    const ok = typeof u === 'bigint' || (u != null && u !== '' && Number.isFinite(Number(u)));
    return K.grams(ok ? u : null, tone, opts);
  }

  /* A tile whose figure is Alpha: grams on the figure ("2.41kg"), not a second word under it. */
  function alphaStat(title, u, tone) {
    const g = K.grams(u), ok = g.querySelector('.sx-g');
    const b = K.stat(title, ok ? g.firstChild.nodeValue : '—', null, tone), d = b.querySelector('.sui-text-display');
    if (ok && d) { d.append(ok); d.setAttribute('role', 'text'); d.setAttribute('aria-label', g.getAttribute('aria-label')); }
    return b;
  }

  /* An Alpha amount in a line of words, given in μAlpha: every digit, in grams ("2,418.25g"). */
  const gw = v => K.gramsWord(v, { exact: true });
  /* Base units (six places) to a reading. Exact for strings. */
  function units(v) {
    if (!(typeof v === 'string' ? /^-?\d+$/.test(v) : Number.isFinite(v))) return '—';
    let n; try { n = BigInt(typeof v === 'string' ? v : Math.trunc(v)); } catch (e) { return '—'; }
    const neg = n < 0n, a = neg ? -n : n, whole = a / 1000000n, frac = (a % 1000000n).toString().padStart(6, '0').slice(0, 3).replace(/0+$/, '');
    return (neg ? '−' : '') + (whole >= 10000000n ? K.num(Number(whole)) : whole.toLocaleString('en-US') + (frac ? '.' + frac : ''));
  }

  /* A reading of base units for a headline: whole from a thousand up, K.num's short form from a million. */
  function brief(v) {
    const n = typeof v === 'string' && /^\d+$/.test(v) ? Number(v) / 1e6 : null;
    return n === null || n < 1000 ? units(v) : n < 1e6 ? Math.round(n).toLocaleString('en-US') : (n / (n < 1e9 ? 1e6 : 1e9)).toFixed(2) + (n < 1e9 ? 'M' : 'B');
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

  /* C3: a player the read names by id alone is named once their card is read (ConsoleGrid, rooms/energy-acts.js: the same
     resolver Energy uses), renamed in place; nobody named stays the id. */
  const nameIn = (node, id, fmt) => (window.ConsoleGrid && window.ConsoleGrid.named ? window.ConsoleGrid.named(node, id, fmt) : node);
  const nameNow = id => (window.ConsoleGrid && window.ConsoleGrid.nameWords ? window.ConsoleGrid.nameWords(id) : id);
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
    s.style.display = 'inline-flex'; s.style.gap = '0 var(--spacing-xs)'; s.style.minWidth = '0'; s.style.maxWidth = '100%';
    if (name) { const n = nameNode(name, tone); n.classList.add('el'); n.title = name + ' ' + id; const i = K.L(id, 'hint'); i.style.flex = 'none'; i.style.whiteSpace = 'nowrap'; s.append(n, i); } else s.append(K.L(id || '—', tone));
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
  const gaHead = (...kids) => { const r = K.row(...kids); r.classList.add('ga-head'); return r; };
  const head = (backLabel, backHash, title, ...extra) => gaHead(K.back(backLabel, backHash), K.L(title), ...extra);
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
  /* How long a member has been quiet: dated by the app (the chain has not always run at one pace), else blocks at today's. */
  const quietSecs = (m, secs) => (m.quiet_secs != null ? Number(m.quiet_secs) : Number(m.quiet_blocks) * (Number(secs) || 0));

  const quietOf = (m, secs) => (m.quiet_secs != null ? (Number(m.quiet_secs) < 15 ? 'NOW' : K.span(quietSecs(m))) : quiet(m.quiet_blocks, secs));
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

  function keep(gid) { picked = gid; }
  const shown = () => picked;
  /* The same page of another guild: the tab, and the screen under it where every guild has one. A rally, a plan, one
     member or one station belongs to the guild it was opened in. `own`: the guild you serve in, whose address is bare. */
  function samePage(R, gid, own) {
    const page = R.page || 'members';
    return '#guild/' + page + (own ? '' : '/' + gid) + (R.keep || '');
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
        find.append(field); foot.append(K.link('ALL YOUR GUILDS', '#guild/run'), K.sp(), K.link('FOUND A GUILD', '#guild/run/found'));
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
  /* Whoever signs, and whoever it is done to: by name, with the id. */
  const whoIs = (id, name) => { const known = name || (window.ConsoleParts ? window.ConsoleParts.nameOf(id) : null); return PID.test(id || '') ? I.withId(id, known === id ? null : known) : id || '—'; };
  const asWho = id => (!id ? '—' : id === Shell.state.me ? 'YOU ' + id : whoIs(id));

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
    const rows = [['GUILD', guildLine(o.gid)], ['AS', as.founder ? K.up(as.as || 'FOUNDER') + ' ' + (as.player_id || '') : asWho(as.player_id || o.me)]];
    if (pv.target) rows.push(['PLAYER', whoIs(pv.target, o.who)]);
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
    if (o.action === 'approve' || o.action === 'deny') rows.push(['COSTS', 'NOTHING']);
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
    const rows = (pv.effect || []).map(e => [String(e.label), change(caps(e.value), e.warn ? 'warning' : null)]);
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
  /* A state in one word where a list would be empty. */
  const state = (word, mod, ...after) => K.tight(K.B(word, mod || 'default'), K.sp(), ...after);
  /* ── The fourteen days between your guilds and the rest (mcp_diplomacy) ──────────────────────────────────
     The backend counts EVERY member of every guild a player of yours stands in (diplomacy.rs: "our side is
     every guild a player of ours stands in"), raids of every outcome. So each figure here is the whole guild's,
     never yours alone, and every panel that prints one says so (D3). */
  const WAR_SCOPE = '14 DAYS';

  /* What the figures cover (D19): the window asked for is fourteen days, the record may start inside it. Then the
     panel says the day the record starts instead of a span it does not hold. */
  function warScope(v) {
    const from = Number(v && v.from_ms), gap = v && v.gap_until_ms != null ? Number(v.gap_until_ms) : v && v.first_record_ms != null ? Number(v.first_record_ms) : NaN;
    return Number.isFinite(from) && Number.isFinite(gap) && gap - from > 12 * 3600000 ? 'SINCE ' + day(gap) : WAR_SCOPE;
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
      return { plan };
    }, d => {
      const st = d.plan && d.plan.state;
      if (!st) {
        if (!opened) { opened = true; setTimeout(() => { if (ctx.alive()) foundTicket(ctx, true); }, 0); }
        const none = K.sec('FOUND A GUILD', K.kv('IT NEEDS', 'A NEW ACCOUNT OF YOURS'), K.btn('FOUND A GUILD', 'primary', () => foundTicket(ctx, true))); none.dataset.sec = 'FOUND'; return none;
      }
      const steps = st.steps || [], failed = steps.find(s => s.status === 'failed'), done = steps.length && steps.every(s => s.status === 'done' || s.status === 'skipped');
      const start = o => confirm(ctx, o);
      return K.stack(K.row(K.back('YOUR GUILDS', '#guild/run'), K.L('FOUNDING ' + K.up((st.choices && st.choices.name) || '')), K.B(d.plan.running ? 'RUNNING' : done ? 'DONE' : failed ? 'STOPPED' : 'WAITING', d.plan.running ? 'warning' : done ? 'solid' : failed ? 'destructive' : 'default')),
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
     players to), the guild server, the 2g fee, what you keep, and the acts that follow with no fee. Every pick re-reads
     the backend's preview; the verb signs only a plan the backend passed. `here`: opened by #guild/command/found. */
  const ACCESS_WORD = { owner: 'YOURS', grant: 'BY GRANT', rank: 'BY RANK' };

  const POLICY_ACT = { join_minimum: 'STAKE', bypass_invite: 'INVITES', bypass_request: 'REQUESTS' };
  async function foundTicket(ctx, here) {
    const c = { name: '', tag: '', members: 5, policy: 'application', stake_ualpha: 0, founder: 'you', reactor: '', substation: 'none', hosting: 'none', endpoint: '', logo: '' };
    const [p0, held, acct, infs] = await Promise.all([settle(S.foundPlanPreview(Object.assign({}, c))), settle(S.heldGuilds()), settle(S.accountContext()), settle(S.infusions())]);
    if (!ctx.alive()) return false;
    const leave = () => { if (here) try { history.replaceState(history.state, '', '#guild/run'); } catch (e) { /* the page stands */ } };
    if (p0.e) { await Shell.ticket({ title: 'Found a guild', rows: [], refused: words(p0.e) }); leave(); return false; }
    let pv = p0.v || {}, seq = 0, timer = null;
    const f0 = pv.founder || {}, me = acct.v || {}, pid = f0.player_id || me.player_id || null;
    if (GID.test(f0.owns || '')) c.founder = 'new';
    const home = GID.test(f0.guild_id || '') ? await settle(S.guildOverview(f0.guild_id)) : { v: null };
    if (!ctx.alive()) return false;
    if (home.v) learn(home.v.guild_id, home.v.name);
    /* In a guild already, founding as yourself would take you out of it: a new account is the way that costs you nothing. */
    if (GID.test(f0.guild_id || '')) c.founder = 'new';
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
    const accounts = (GID.test(f0.owns || '') ? [] : [['you', label(pid, me.name) + ' · ' + K.gramsWord(f0.vault_ualpha)]]).concat([['new', 'A NEW FOUNDER · FUNDED BY YOU']]);
    /* Readings the picks change, painted from each preview. */
    const leaves = fill(), fee = fill(), keep = fill(), moves = fill(), acts = fill(), checks = fill(), stationBox = fill(), stakeBox = fill();
    const stations = () => {
      const list = usable();
      if (c.substation !== 'none' && !list.some(s => s.id === c.substation)) c.substation = (list[0] || {}).id || 'none';
      put(stationBox, ...K.radios('gf-station', list.map(s => [s.id, sWords(s)]).concat([['none', 'NONE']]), c.substation, id => { c.substation = id; read(); }));
    };
    const stake = () => put(stakeBox, c.policy === 'stake' ? input('Stake to join, in grams', 'GRAMS TO JOIN', '', v => { try { c.stake_ualpha = v.trim() ? toBase(v) : 0; } catch (e) { c.stake_ualpha = 0; } read(); }) : null);
    const ours = new Map();
    for (const x of (infs.v && Array.isArray(infs.v.infusions) ? infs.v.infusions : [])) if (x && x.player_id === pid && /^3-\d{1,9}$/.test(x.destination_id || '') && Number(x.fuel_ualpha) > 0) ours.set(x.destination_id, (ours.get(x.destination_id) || 0) + Number(x.fuel_ualpha));
    function paint() {
      const f = pv.founder || {}, cost = pv.cost || {}, byNew = c.founder === 'new';
      put(leaves, byNew ? K.L('NONE · A NEW ACCOUNT' + (f.founder_new && f.founder_new.name ? ' · ' + K.up(f.founder_new.name) : '')) : GID.test(f.guild_id || '') ? K.tight(guildLine(f.guild_id), K.L('· RANK ' + (f.rank == null ? '—' : f.rank))) : K.L('NO GUILD'));
      put(fee, K.tight(alpha(cost.total_ualpha, 'primary', { exact: true }), K.L('OF'), alpha(f.vault_ualpha, null, { exact: true })), K.L('1 BURNED · 1 BACKS ITS TOKEN', 'hint'));
      if (byNew) put(keep, K.L('YOUR GUILD, RANK AND STATION'));
      else {
        const top = [...ours.entries()].sort((a, b) => b[1] - a[1])[0], direct = home.v && home.v.me && Array.isArray(home.v.me.direct_bits) ? home.v.me.direct_bits : [];
        const parts = [!f.moves && STN.test(f.substation_now || '') ? f.substation_now : null, top ? gw(String(top[1])) + ' IN ' + top[0] : null,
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
      title: 'Found a guild', verb: 'FOUND · ' + gw((pv.cost && pv.cost.founding_ualpha) || '2000000'), w: 440,
      rows: [['SIGNS AS', who], owners.length ? ['OWN A GUILD ALREADY', (n => { n.title = owners.join('\n'); return n; })(K.L(K.num(owners.length) + ' OF YOURS', 'hint'))] : null, ['IT LEAVES', leaves], ['IT BECOMES', 'OWNER · RANK 1 · EVERY RIGHT', 'primary'],
        ['REACTOR', rpick], jailed.length ? ['JAILED · REFUSED', jailed.slice(0, 3).map(rName).join(' · '), 'warning'] : null, ['ENTRY STATION', stationBox], ['GUILD SERVER', server],
        ['CHAIN FEE', fee], ['YOU KEEP', keep], ['WHO MOVES', moves], ['THEN · NO FEE', then], ['CHECKS', checks], ['CANNOT BE UNDONE', '', 'warning']],
      sign: async () => {
        clearTimeout(timer);
        const x = await S.foundPlanPreview(Object.assign({}, c));
        if (!x || x.ok !== true) throw Error(((x && x.problems) || []).join('; ') || 'The founding was not checked.');
        await S.foundPlanStart(Object.assign({}, c));
        return { message: 'FOUNDING STARTED' };
      },
    });
    if (!ctx.alive()) return signed;
    if (signed) { if (here) ctx.refresh(); else Shell.go('#guild/run/found'); } else leave();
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
      const tabs = gaHead(...PANELS.map(([id, text]) => chip(text, id === panel, '#guild/command/settings/' + (R.gid ? g.guild_id + '/' : '') + id)));
      /* The tab's changes, read from its fields: a bad entry is refused in place by its own name. `collect(pressed)`
         answers the changes; with none, the pressed field's own refusal. */
      let collect = () => [], after = null, tabWord = K.up(panel);
      const open = async (action, empty) => {
        let changes;
        try { changes = await collect(); } catch (e) { put(slot, K.alert(K.up(words(e)), 'warning')); if (slot.scrollIntoView) slot.scrollIntoView({ block: 'nearest' }); return; }
        if (!ctx.alive()) return;
        if (!changes.length) { put(slot, K.alert(K.up(empty || 'Nothing changed.'), 'warning')); if (slot.scrollIntoView) slot.scrollIntoView({ block: 'nearest' }); return; }
        put(slot);
        return saveTicket(ctx, slot, g, tabWord, changes, after);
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
        const minWords = v => (v == null || v === '' ? '—' : String(v) === U64MAX ? 'NEVER' : String(v) === '0' ? 'NONE' : gw(String(v)));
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
          K.row(lever('join_minimum') ? K.link('NEVER', async () => { never = true; if (!await open('join_minimum')) never = false; }) : null, K.sp(), set('join_minimum', 'Stake to join', 'Enter the stake.')),
          K.kv('FROM', 'INFUSIONS'), kvw('MOVED', rid ? 'TO ' + rxName(rid) : '—'));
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
            out.push({ action: 'convert_in_fee', args: { fee: f }, label: 'FEE IN · ' + pct(g.convert_in_fee) + ' →', to: pct(f), hit: a && b ? '1g BUYS ' + tok(a.tokens) + ' → ' + tok(b.tokens) + ' ' + TOKEN : 'NO BANK RATE YET' });
          }
          if (fout.trim() && lever('convert_out_fee')) {
            const f = feeArg(fout);
            if (rateE18(f) === rateE18(g.convert_out_fee)) throw Error('Fee out is ' + pct(g.convert_out_fee) + ' now.');
            const a = redeemMath(bank, g.convert_out_fee, 1000000000), b = redeemMath(bank, f, 1000000000), h = d.holders && d.holders.v && Array.isArray(d.holders.v.holders) ? d.holders.v.holders : null;
            const mem = h ? h.filter(x => x && x.kind === 'player' && x.member === true && /^\d+$/.test(String(x.amount || ''))).sort((x, y) => (BigInt(y.amount) > BigInt(x.amount) ? 1 : -1)) : null;
            const sum = mem ? mem.reduce((s, x) => s + BigInt(x.amount), 0n) : null;
            out.push({ action: 'convert_out_fee', args: { fee: f }, label: 'FEE OUT · ' + pct(g.convert_out_fee) + ' →', to: pct(f), hit: a && b ? '1,000 REDEEMED · ' + gw(a.net.toString()) + ' → ' + gw(b.net.toString()) : 'NO BANK RATE YET',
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
              rows: [['MEMBERS\' INFUSIONS', 'STAY' + (mine ? ' · YOURS ' + gw(String(mine)) + ' IN ' + rid : '')]] });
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
        const picks = pickable.length ? K.radios('gs-reactor', pickable.map(x => [x.id, rxName(x.id) + (ours.has(x.id) ? ' · YOURS ' + gw(String(ours.get(x.id))) : '')]), rid, id => { reactor = id; })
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
            K.sec('DO', K.tight(K.link('MEMBERS', scope('members', R))), K.tight(K.link('RANKS', scope('members', R, 'ranks'))), K.tight(K.link('TOKEN', scope('token', R))), K.tight(K.link('YOUR GUILDS', '#guild/run'))));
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
    let stay = true, sel = null, look = null, told = null, seq = 0, text = '', timer = null;
    const out = fill(), facts = fill(), status = fill(), after = fill();
    ctx.cleanup(() => clearTimeout(timer));
    const go = stretch(K.btn('CHANGE THE OWNER', 'destructive', async () => {
      K.disable(go, true); put(status, K.loading('READING'));
      const x = await settle(I.changeOwner({ guild: gid, player: sel.player_id, holder: look.holder, stay }));
      if (!ctx.alive()) return;
      put(status, x.e ? K.failed(x.e) : null); K.disable(go, false);
      if (x.v) Shell.go('#guild/run');
    }, true));
    /* Whose account the picked member is, and whether it can own this guild: read when it is picked. */
    async function pick(m) {
      const at = ++seq; sel = m; look = null; told = null; said(); K.disable(go, true); draw(); put(status); put(facts, K.loading('READING'));
      const x = await settle(S.inviteLookup(gid, m.player_id));
      if (at !== seq || !ctx.alive()) return;
      const h = x.v && (x.v.hits || []).find(y => y.player === m.player_id);
      if (!h) return put(facts, K.failed(x.e || 'This member could not be read.'));
      put(facts, h.account ? K.kv(h.shared ? 'HELD BY' : 'ACCOUNT OF', h.shared ? 'MORE THAN ONE PLAYER' : I.withId(h.holder, h.holder_name), h.shared ? 'destructive' : 'primary') : null,
        h.member ? null : K.alert('NOT A MEMBER', 'warning'), h.owns ? K.kv('OWNS', guildLink(h.owns, () => Shell.dossier(h.owns), 'destructive')) : I.tick('Owns no guild'));
      if (!h.member || h.owns || h.shared) return;
      look = h; K.disable(go, false);
      /* What stays with you is the backend's to say, the same words the ticket will carry. */
      const pv = await settle(S.ownerPreview(gid, m.player_id, h.holder, true));
      if (at !== seq || !ctx.alive()) return;
      if (pv.v && Array.isArray(pv.v.kept)) { told = pv.v.kept.map(k => ({ player_id: k.player, name: k.name })); said(); }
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
      kvw('YOUR RIGHTS', stay && (told || keep).length ? 'KEPT BY ' + (told || keep).map(x => label(x.player_id, x.name || playerName(d, x.player_id))).join(', ') : 'LOST', 'warning'));
    draw(); said();
    const you = K.sec('AND YOU', K.radios('go-stay', [['stay', 'STAY ON'], ['down', 'STEP DOWN']], 'stay', v => { stay = v === 'stay'; said(); }), after, go, status); you.classList.add('gd-after');
    /* A founder account signs by a label of yours, kept on this device. */
    const f = g.founder, named = fill(); let next = '';
    const labelled = f ? K.sec('SIGNS AS', kvw('LABEL', f.label ? K.up(f.label) : '—', f.label ? 'primary' : 'warning'), input('New label', 'NEW LABEL', '', v => { next = v.trim().toLowerCase(); }), K.row(K.sp(), K.btn('RENAME', 'secondary', () => {
      if (!/^[a-z0-9-]{2,32}$/.test(next)) return put(named, K.alert('2 TO 32 LETTERS, DIGITS OR DASHES', 'warning'));
      put(named); confirm(ctx, { title: 'Rename founder', verb: 'RENAME', rows: [['FOUNDER', owner], ['SIGNS AS', (f.label ? K.up(f.label) : '—') + ' → ' + K.up(next), 'primary'], ['KEPT', 'ON THIS DEVICE']],
        sign: async () => { const r = await S.founderLabel(f.id, next); if (!r || r.ok !== true) throw Error('Label not saved.'); return { message: 'SIGNS AS ' + K.up((r.founder && r.founder.as) || next) }; } });
    })), named) : null;
    const page = K.grid('minmax(0, 1fr) 270px', K.stack(d.goes.e ? K.failed(d.goes.e, ctx.refresh) : null, d.roster ? K.sec('NEW OWNER', field, out, facts) : K.sec('NEW OWNER', K.failed(d.rosterError || 'Guild roster could not be verified.', ctx.refresh)), labelled),
      K.stack(K.sec('GOES WITH IT', K.kv('TREASURY', alpha(goes.treasury_ualpha, null, { exact: true })), K.kv('STAKE', alpha(goes.stake_ualpha, null, { exact: true })), kvw('STATIONS', Array.isArray(goes.stations) ? goes.stations.join(', ') || 'NONE' : '—'), K.kv('MEMBERS', goes.members == null ? '—' : K.num(goes.members))), you));
    page.classList.add('gd-two'); page.dataset.owner = name;
    return page;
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
      kick ? ['PLANETS', 'STAY THEIRS'] : null, ['SIGNS', (g.founder ? K.up(g.founder.label || g.founder.id) : 'YOU') + ' · ' + picked.length + (picked.length === 1 ? ' ACT' : ' ACTS')], ['COST', 'NONE'], kick ? ['CANNOT BE UNDONE', 'THEY CAN BE INVITED AGAIN', 'warning'] : null].filter(Boolean);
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
     The ONE send ticket is comms-acts.js, opened over any page as window.ConsoleSendTicket(to, name, ctx):
     from you or a treasury you sign for, the coin, the amount with its unit and quick amounts, what it leaves, the
     plan on its commit (Messages and the Console load it; this room no longer draws one of its own). */

  const LEVEL = { closed: 'CLOSED', permissioned: 'BY GRANT', member: 'ANY MEMBER' };
  const U64MAX = '18446744073709551615';
  /* The least a player must have infused to join without being asked or invited. */
  const minimumNode = v => (v == null || v === '' ? K.L('—') : String(v) === U64MAX ? K.L('NEVER') : String(v) === '0' ? K.L('NONE ASKED') : alpha(v, null, { exact: true }));
  function admit(ctx, R, d) {
    const g = d.g, back = scope('members', R), me = meOf(g), ms = d.membership;
    const top = n => head('MEMBERS', back, 'ASKING TO JOIN' + (n ? ' ' + n : ''), K.sp(), R.gid ? guildLine(g.guild_id, 'hint') : null);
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
    const card = sel ? K.sec(label(sel.player_id, sel.name), K.kv('LAST GUILD', GID.test(sel.guild_id || '') ? guildLink(sel.guild_id, () => Shell.dossier(sel.guild_id)) : '—'), K.kv('QUIET FOR', quietOf(sel, ms.v.block_secs)), K.kv('DRAW', sel.draw_mw == null ? '—' : K.watts(sel.draw_mw)), K.tight(K.link('PLAYER CARD', () => Shell.dossier(sel.player_id)))) : null;
    const acts = sel ? [gated(g, 'deny', K.btn('TURN DOWN', 'secondary', () => act({ who: sel.name, action: 'deny', args: { player: sel.player_id }, title: 'Turn ' + (sel.name || sel.player_id) + ' down', verb: 'TURN DOWN', tone: 'destructive' }))),
      gated(g, 'approve', K.btn('LET IN', 'primary', () => act({ who: sel.name, action: 'approve', args: Object.assign({ player: sel.player_id }, station ? { substation: station } : {}), title: 'Let ' + (sel.name || sel.player_id) + ' in', verb: 'LET IN' })))] : null;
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
      put(act, stretch(K.btn('INVITE ' + n, 'primary', () => run({ title: 'Invite player', verb: 'INVITE', rows: rows(['PLAYER', I.withId(h.player, h.name)], station ? ['STATION', station] : null, ['STANDS', '7 D']).filter(Boolean),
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
    const asked = PID.test(R.rest[1] || '') ? R.rest[1] : '', field = input('Who to invite', 'NAME, ID OR CODE', asked, v => { text = v.trim(); look(300); });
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
        confirm(ctx, { title: 'Rank thresholds', verb: 'PUBLISH', rows: changed.map(([k, text]) => [text, span(ladder[k]) + ' → ' + span(next[k]), 'primary']).concat([['AS', asWho(me)]]),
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
          !quote.member && quote.current_guild_id ? ['YOU LEAVE', guildLine(quote.current_guild_id, 'warning')] : null, ['AS', asWho(me)]].filter(Boolean),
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
        if (r.refusal && !Number(r.price)) quoteBox.firstChild.remove();
        K.disable(buy, !!r.refusal);
      } catch (e) { if (ctx.alive() && mine === seq) put(quoteBox, K.failed(e, price)); }
    }
    const pick = K.sec('RANK', K.kv('YOURS', g.me && g.me.rank != null ? String(g.me.rank) : g.me && g.me.member ? '—' : 'NOT A MEMBER', 'primary'), K.L('TARGET RANK', 'hint'), K.step(target, 'Target rank', v => { target = v; price(); }, 1, 101));
    price();
    const sale = g.rank_sale, sold = sale && Number(sale.minimum_rank) > 0;
    return K.stack(head('MEMBERS', back, 'BUY A RANK', sale ? K.B(sold ? 'ON SALE' : 'NOT SOLD', sold ? 'solid' : 'default') : null, K.sp(), R.gid ? guildLine(g.guild_id, 'hint') : null),
      K.grid(3, pick, K.sec('PRICE', quoteBox, buy), K.sec('RANK SALE', K.kv('BASE', sale ? units(sale.base_price) : '—'), K.kv('STEP', sale ? units(sale.step_increase) : '—'), K.kv('BEST RANK SOLD', sold ? String(sale.minimum_rank) : '—'), K.kv('JOIN BY RANK', sale ? (sale.join_enabled ? 'YES' : 'NO') : '—'),
        can(g, 'rank_sale').ok ? K.tight(K.link('CHANGE', scope('command', R, 'settings', 'money'))) : null)), slot);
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
    const get = fill(), redeemIt = K.btn('REDEEM', 'secondary', () => redeemNow());
    /* The chain refuses a redemption with no floor (minAmountAlpha must be above 0): the field opens on the
       quote, and stays the player's own once they type in it (F2). */
    const least = input('Least Alpha you accept', '0', '', v => { floor = v; floorSet = true; });
    /* What the bank pays: the share of the collateral, less the guild's fee out (D-12). */
    const figure = () => { let n = null; try { n = toBase(amt); } catch (e) { return null; } return redeemMath(d.bank, g.convert_out_fee, n); };
    const est = () => {
      const m = figure(); let n = null; try { n = toBase(amt); } catch (e) { n = null; }
      const over = n != null && !d.inventory.e && BigInt(n) > BigInt((coin && exact(coin, 'amount')) || 0);
      K.disable(redeemIt, n == null || over); redeemIt.title = over ? 'More than you hold' : n == null ? 'Say how much' : '';
      if (!floorSet) { floor = m && m.net > 0n ? typed(m.net) : ''; least.field.value = floor; }
      put(get, over ? K.alert('MORE THAN YOU HOLD', 'warning') : null, K.kv('SHARE OF THE BANK', m ? alpha(big(m.gross), null, { exact: true }) : '—'), K.kv('FEE OUT · ' + pct(g.convert_out_fee), m ? alpha(big(m.fee), m.fee > 0n ? 'warning' : null, { exact: true }) : '—'),
        K.kv('YOU GET', m ? alpha(big(m.net), 'primary', { exact: true }) : '—'));
    };
    est();
    const redeem = K.sec('REDEEM · ' + tokenWord(d), input(tokenWord(d) + ' to redeem', tokenWord(d), '', v => { amt = v; est(); }), K.kv('YOU HOLD', d.inventory.e ? 'NOT READ' : (coin ? unitsExact(exact(coin, 'amount')) : '0') + ' ' + tokenWord(d)), get,
      K.L('LEAST ALPHA YOU ACCEPT', 'hint'), least, slotR,
      stretch(redeemIt));
    async function redeemNow() {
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
      }
    if (compact === true || compact === 'redeem') return redeem;
    const options = d.fund.v && Array.isArray(d.fund.v.options) ? d.fund.v.options : [];
    let from = (options.find(o => o.can_pay) || {}).id || '', fa = '';
    const purses = options.length ? K.radios('gb-from', options.slice(0, 4).map(o => [o.id, K.up(o.name || o.id)]), from, id => { from = id; }).map((n, i) => {
      if (!options[i].can_pay) n.querySelector('input').disabled = true;
      const a = alpha(options[i].balance_ualpha); a.classList.add('gl-end'); return K.flow(n, a);
    }) : null;
    const fundSec = K.sec('FUND THE TREASURY', input('Alpha to add', 'ALPHA', '', v => { fa = v; }), K.kv('YOU HAVE', d.inventory.e ? 'NOT READ' : mineAlpha ? alpha(mineAlpha.amount) : '—'),
      d.fund.e ? K.failed(d.fund.e) : purses || K.empty('NO PURSE CAN FUND'),
      slotF, stretch(K.btn('FUND', 'primary', () => {
        let args;
        try { if (!from) throw Error('Pick a purse to fund from.'); args = { guild: g.guild_id, ualpha: toBase(fa), from }; } catch (e) { put(slotF, K.alert(K.up(words(e)), 'warning')); return; }
        econAct(ctx, slotF, { act: 'fund', args, me: d.me, title: 'Fund the treasury', verb: 'FUND' });
      })));
    if (compact === 'fund') return fundSec;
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
      const m = n == null ? null : figure(n), over = n != null && !d.inventory.e && BigInt(n) > BigInt(p.held || 0);
      K.disable(buyIt, n == null || over); buyIt.title = over ? 'More than you hold' : n == null ? 'Say how much' : '';
      if (!floorSet) { floor = m && m.tokens > 0n ? typed(m.tokens) : ''; least.field.value = floor; }
      put(facts,
        K.kv('YOU HOLD', d.inventory.e ? 'NOT READ' : p.held == null ? '0' : p.gid ? units(p.held) + ' ' + p.word : alpha(p.held, over ? 'destructive' : null, { exact: over }), over ? 'destructive' : null),
        p.gid ? [K.kv('ITS BANK PAYS', m ? alpha(big(m.out.gross), null, { exact: true }) : '—'), K.kv('ITS FEE OUT · ' + pct(otherFees.get(p.gid)), m ? alpha(big(m.out.fee), null, { exact: true }) : '—')] : null,
        K.kv('FEE IN · ' + pct(g.convert_in_fee), m ? alpha(big(m.fee), m.fee > 0n ? 'warning' : null, { exact: true }) : '—'),
        K.kv('BUYS WITH', m ? alpha(big(m.net), null, { exact: true }) : '—'),
        K.kv('YOU GET', m ? units(big(m.tokens)) + ' ' + tokenWord(d) : '—', 'primary'));
      needFees();
    }
    const pick = K.sec('PAY WITH', K.radios('gt-pay', purses.map(p => [p.id, p.word]), pay, id => { pay = id; est(); }));
    pick.classList.add('sx-flush');
    const buyIt = K.btn('BUY', 'primary', () => payIt());
    const form = K.sec('AMOUNT', input('Amount to pay', '0', '', v => { amt = v; est(); }), facts, K.L('LEAST ' + tokenWord(d) + ' YOU ACCEPT', 'hint'), least, slot,
      stretch(buyIt));
    async function payIt() {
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
      }
    est();
    const bankSec = K.sec('BANK', K.kv('FEE IN', pct(g.convert_in_fee)), K.kv('FEE OUT', pct(g.convert_out_fee)), K.kv('YOU HOLD', d.inventory.e ? 'NOT READ' : (own => (own ? unitsExact(exact(own, 'amount')) : '0'))(inv.find(a => a.denom === denom)) + ' ' + tokenWord(d)),
      K.tight(K.link('REDEEM', scope('token', R, 'bank')), K.sp(), K.link('ALL YOUR HOLDINGS', '#you/balances')));
    if (compact === 'convert' && purses.length < 2) return K.empty('NO OTHER TOKEN HELD');
    if (compact) return K.stack(pick, !pool(d.bank) ? K.alert('THIS BANK HAS NO RATE YET', 'warning') : null, form);
    return K.stack(top, [d.banks.e].filter(Boolean).map(e => K.failed(e, ctx.refresh)), tokenStats(d), !pool(d.bank) ? K.alert('THIS BANK HAS NO RATE YET', 'warning') : null, K.grid(3, pick, form, bankSec));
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
        const give = a.offer ? K.sec('JOINING', I.rows(I.pickRow({ name: gname(a.guild) || a.guild, sub: a.guild + ' · OWNED BY ' + owner, icon: 'guild', on: true })))
          : K.stack(K.sec('JOINING', I.rows(I.pickRow({ name: gname(a.guild) || a.guild, sub: a.guild + ' · OWNED BY ' + owner, icon: 'guild', on: true }))),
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
      put(form, K.sec(first && (first.accounts || []).length ? 'ANOTHER GUILD' : 'JOINING', find, hits, next, status));
      return K.stack(head('INBOX', '#guild/join', 'JOIN BY CODE'), box, form);
    }, 'READING');
  }

  /* ═══ C (app round 5): THE GUILD ROOM'S PAGE, ANOTHER GUILD'S PAGE, THE HANGAR ═══════════════════════════════
     Your guild's page IS the Guild room (canvas Guild-Command / Guild-Run): war, power, treasury and people in four
     tiles, who is raided this minute with the guild's answers as tickets, the fourteen days of ore each way by rival
     beside the production each side wrecked, what the guild needs FROM YOU, and the ACTIONS at the foot. Any other
     guild is ONE page (Obj.register('0')), opened in place: OVERVIEW · MEMBERS · STATIONS · BETWEEN US · TOKEN, one
     IF YOU JOIN, and every way in signed from a ticket over it. */
  const hoursOf = (blocks, bms) => (Number.isFinite(Number(blocks)) && Number(bms) > 0 ? Math.round(Number(blocks) * Number(bms) / 3600000) : null);
  /* ── The guild room's page ── */
  const oreOf = x => (Number(x.t && x.t.ore_taken_g) || 0) + (Number(x.t && x.t.ore_lost_g) || 0);
  const gridRows = d => (d.grid && d.grid.v && Array.isArray(d.grid.v.stations) ? d.grid.v.stations : null);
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

  /* ── Another guild's page (Obj '0') ──────────────────────────────────────── */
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

  /* Every guild's people from the Telemetry crawl, read once in five minutes: {humans, replicants} for one guild. */
  /* Their raiders on us, by how often: R2's read names each with the ore taken (mcp_guild_raiders); without it the
     record's marks name who raided (`theirs`). Each is {id, name, raids, ore|null}. */
  function raidersOnUs(one, d) {
    const r = d && d.raiders && d.raiders.v;
    if (r && r.guild_id === (d && d.id) && Array.isArray(r.raiders)) return r.raiders.filter(x => PID.test(x.player_id || '')).map(x => ({ id: x.player_id, name: x.name || null, raids: Number(x.raids) || 0, ore: Number.isFinite(Number(x.ore)) ? Number(x.ore) : null }));
    const count = new Map(), named = new Map();
    for (const m of (one && one.marks) || []) if (m && m.side === 'on' && PID.test(m.theirs || '')) { count.set(m.theirs, (count.get(m.theirs) || 0) + (Number(m.count) || 1)); if (m.theirs_name) named.set(m.theirs, m.theirs_name); }
    return [...count].sort((a, b) => b[1] - a[1]).map(([id, n]) => ({ id, name: named.get(id) || null, raids: n, ore: null }));
  }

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

  /* IF YOU JOIN: the way in, the rank you land at, the station share now and after, the guild you leave, and that
     only you move. */
  function ifYouJoin(ctx, d, im) {
    const e = d.entry || {}, pol = e.policy || {}, o = d.over || {}, doors = Array.isArray(e.doors) ? e.doors : [], has = a => doors.some(x => x && x.action === a);
    const myRank = d.own && d.own.me && d.own.me.rank != null ? d.own.me.rank : null, entry = d.offer ? d.offer.rank : pol.entry_rank != null ? pol.entry_rank : o.entry_rank;
    const myGuild = d.own ? d.own.guild_id : GID.test(d.me.guild_id || '') ? d.me.guild_id : null;
    const ways = [];
    if (d.offer || has('accept_invite')) ways.push(K.kv('ACCEPTING', 'NO FEE · NO STAKE', 'primary'));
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

  /* When you set your stance on a guild: your lists keep the time (combat_lists.rs: allied[] and rival_guilds[] carry since_ms). */
  function stanceSince(d) {
    const l = d.lists || {}, hit = [].concat(Array.isArray(l.allied) ? l.allied : [], Array.isArray(l.rival_guilds) ? l.rival_guilds : []).find(x => x && typeof x === 'object' && x.guild_id === d.id);
    return hit && Number(hit.since_ms) > 0 ? Number(hit.since_ms) : null;
  }

  /* ACTIONS: ACCEPT · DECLINE · ASK TO JOIN · WITHDRAW REQUEST · JOIN · BUY IN · SET STANCE, each a ticket in place. */
  function otherActs(ctx, d, slot, name, overview, plain) {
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
    return plain ? acts : K.objActs(acts);
  }

  /* JOIN (GuildMembershipJoin), from the JOIN NOW card or ACTIONS: the rank, the stake asked, and what the preview says moves. */
  function joinTicket(ctx, slot, d, name) {
    const id = d.id, e = d.entry || {}, me = d.me.player_id || (e.me && e.me.player_id) || null;
    const pol = e.policy || {};
    /* F9: JOIN names the infusions it moves. The chain keeps those on the guild's primary reactor and redelegates the rest
       to it (msg_server_guild_membership_join.go, TokenMigrate); the preview carries their ids (`<reactor>-<address>`).
       R10G: and, from guild_admin.rs `moves`, how much Alpha each holds and that a moved one goes WHOLE; the moved stake can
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

  /* The treasury's two own acts, each a form: mint against Alpha the treasury holds, and seize from a holder. */
  function mintForm(ctx, R, d) {
    const g = d.g, slot = K.col(), signer = d.store && d.store.signs_as, none = d.store && d.store.none_held;
    let ua = '', tk = '', mintIt = null;
    const ready = () => { let ok = true; try { toBase(ua); toBase(tk); } catch (e) { ok = false; } K.disable(mintIt, !ok); mintIt.title = ok ? '' : 'Say how much of each'; };
    const mint = K.sec('MINT', K.L('ALPHA FROM THE TREASURY', 'hint'), input('Alpha from the treasury', '0', '', v => { ua = v; ready(); }), K.L(tokenWord(d) + ' TO MAKE', 'hint'), input(tokenWord(d) + ' to make', '0', '', v => { tk = v; ready(); }),
      K.kv('TO', 'TREASURY'), K.kv('SIGNS', signer ? K.up(signer.label || signer.id) : '—'), signerNote(none, g), slot,
      stretch(mintIt = K.btn('MINT', 'primary', () => {
        let args;
        try { args = { guild: g.guild_id, ualpha: toBase(ua), amount_token: toBase(tk) }; } catch (e) { put(slot, K.alert(K.up(words(e)), 'warning')); return; }
        econAct(ctx, slot, { act: 'mint', args, me: d.me, title: 'Mint ' + tk + ' ' + tokenWord(d), verb: 'MINT' });
      })),
      null);
    ready();
    return mint;
  }
  function seizeForm(ctx, R, d, who) {
    const g = d.g;
    /* SEIZE (GuildBankConfiscateAndBurn): from a holder, member or not; the backend previews whether you may, and how much they hold. */
    let from = who || '', amt = '';
    const seizeSlot = K.col();
    const seize = K.sec('SEIZE ' + tokenWord(d), input('Seize from', 'PLAYER OR GUILD ID', from, v => { from = v.trim(); }), K.row(input('Amount to seize', '0', '', v => { amt = v; }), K.L(tokenWord(d), 'hint')), seizeSlot,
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
    return seize;
  }

  window.GuildActs = {
    admit, answerRally, ANSWERS, asked, ASKS, attacked, brief, bulkAct, buyRank, byCode, byId, can, chip, chosenAsks, confirm, coveredBy, door, EV, exact,
    fill, fleetOf, FLT, found, founderCmd, GID, gname, gridRows, guildAct, guildLine, guildLink, guildPanel, guildRoom, guildWords, head,
    heldFounders, hoursOf, icon, ifYouJoin, input, invite, keep, kvw, label, learn, mark, meOf, mine, mintForm, mismatched, nameFor, nameNode, names,
    openMember, oreHeld, oreOf, otherActs, over, owners, ownsIt, pct, permWords, PID, place, PLN, pool, put, quietOf, quietSecs, raiderName,
    raidersOnUs, rallyCalls, rallyTicket, ranks, readGuild, readOre, readOther, resolve, scope, seizeForm, settings, settle, shown, since, span,
    stanceBadge, stanceSince, stanceTicket, state, stretch, tagged, TASK, toBase, tokenBank, tokenBuy, tokenSend, tokenWord, units, unitsExact,
    waiting, WAR_SCOPE, warRows, warScope, wayCards, who, words
  };
})();
