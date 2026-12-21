/* Structs Desktop — the game objects inside a conversation: the CHIP and the CARD.
 *
 * A message that names an object (or carries a rally, a Cluster call, a battle, an ask for power, a ping) gets one ROW
 * under it per object: the CHIP. Every kind has the same anatomy, so a stack of them reads as one list (the game's own
 * result rows: the Scan list, the recipient search):
 *
 *   [art 40×40]  NAME · id                         [VERB] [☰]
 *                KIND · one reading
 *
 * The verb is ONE word in a slot of one width (the first word of the plan the opened card's button carries; the plan
 * is its accessible name), the quiet secondary button, then the menu door. Pressing the row opens it in place into the
 * CARD: the same row heads it (the fold door in the verb slot) and the body grows under it — the art band, the alert
 * line, labelled panel buttons and one full-width plan button whose label breaks verb / cost. Rows are live: what they
 * read is read again while they are on screen and they repaint in place. An id the app cannot draw is the same row
 * with what is known (KIND + id, NOT FOUND / READING / NO DETAIL, COPY).
 *
 *   const C = ChatCards.context(ctx)       one per conversation (room-messages.js conversation())
 *   C.unit(card, readAt, key)              an object named in a message (a refs card)
 *   C.ping(m) · C.rally(m) · C.work(m) · C.sim(m) · C.ask(m)     what a message carries
 *   C.chips(m) → nodes                     the rows under a message: every id of an id-only message, else what unfurls
 *   C.unfurl(m) → ids                      the NEW objects a message draws (≤ 3, none already on screen)
 *   C.bare(m) → bool                       the message is only ids: its body is not drawn (its rows say it)
 *   ChatCards.refresh()                    read what live chips show again, now
 *
 * Everything a stranger wrote (names, notes, battle names) goes in through the kit's builders (textContent).
 * To add an ability to a kind: one menu item in its `more` list and one branch where it is acted on. */
(function () {
  'use strict';
  const K = window.Kit, S = window.ConsoleServices, Shell = window.Shell;
  const el = K.el, put = (n, ...kids) => K.add(n, kids), fill = (n, ...kids) => { n.replaceChildren(); return K.add(n, kids); };
  const css = (n, s) => { Object.assign(n.style, s); return n; };
  const say = e => String((e && e.message) || e || 'Unavailable');
  const PLAYER = /^1-\d{1,9}$/, PLANET = /^2-\d{1,9}$/, FLEET = /^9-\d{1,9}$/, STATION = /^4-\d{1,9}$/, ANY = /^(?:10|11|[0-59])-\d{1,9}$/;
  const AMBITS = ['space', 'air', 'land', 'water'];
  /* The Messages window (direction C, 2026-12-21) draws on one design language: text never steps down a size to fit
     (a side list cuts a name with …, the conversation wraps between words) and a chip's verb is a quiet word, not a
     button. The Console keeps its own rows. */
  const WIN = typeof document !== 'undefined' && !!document.body && !!document.body.dataset && document.body.dataset.window === 'messages';
  const BLOCK_SECS = 5.28;
  const SIM_STALE_MS = 7 * 86400000, SIM_FRESH_MS = 900000;
  /* Reporting (chat r3 B): a raid's ending statuses that are a result (raid_view.rs TERMINAL_STATUSES less the void
     one), how long a result is offered for, and the results dismissed on this device. */
  const RAID_DONE = new Set(['raidSuccessful', 'attackerDefeated', 'attackerRetreated']), REPORT_MS = 3600000, DISMISSED = 'structs.console.report.dismissed';
  function dismissedSet() { try { const v = JSON.parse(localStorage.getItem(DISMISSED) || '[]'); return new Set(Array.isArray(v) ? v : []); } catch (e) { return new Set(); } }
  function dismissKey(key) { if (!key) return; const keep = [...dismissedSet()].filter(k => k !== key).concat(String(key)).slice(-60); try { localStorage.setItem(DISMISSED, JSON.stringify(keep)); } catch (e) { /* private mode */ } }

  /* ── What has been read: one entry a key, read again after its time, shared by every chip on screen ── */
  const memo = new Map();
  let bumpTimer = 0;
  function want(key, ttl, read) {
    const m = memo.get(key);
    if (m && (m.p || Date.now() - m.at < ttl)) return m;
    const e = { at: m ? m.at : 0, p: null, v: m ? m.v : undefined, err: null };
    e.p = Promise.resolve().then(read).then(v => { e.v = v; e.err = null; }, err => { e.err = err; }).then(() => { e.at = Date.now(); e.p = null; bump(); });
    memo.set(key, e);
    return e;
  }
  const drop = prefix => { for (const k of [...memo.keys()]) if (k === prefix || k.startsWith(prefix + ':')) memo.delete(k); };
  /* Units on screen: each can paint itself again (`units`); the ones whose object is read again while shown (`live`).
     One that has left the page is forgotten. */
  const units = new Set(), live = new Set();
  const gone = u => (!u.node.isConnected && Date.now() - u.born > 2000) || !u.ctx.alive();
  function bump() { if (bumpTimer) return; bumpTimer = setTimeout(() => { bumpTimer = 0; for (const u of [...units]) { if (gone(u)) { units.delete(u); live.delete(u); continue; } try { u.paint(); } catch (e) { /* one unit must not stop the others */ } } }, 0); }
  const byKey = key => [...units].filter(u => u.key === key && !gone(u));
  /* State that outlives a redraw of the conversation: which units are open, whose menu is out, a rent form's figures. */
  const OPEN = new Set(), MENU = new Set(), FORM = new Map();
  /* A rally sheet's pending state (a confirm open, a press in flight), by rally: it survives every redraw. */
  const SHEETS = new Map();
  /* ONE clock per raid (C · Focus): the raider's proof estimate at his rate, as a deadline every view ticks from — the
     pinned raid, the sheet. A new read that would push it later moves it at most 3 s (no jumps up). */
  const CLOCKS = new Map();
  const mmss = secs => { const t = Math.max(0, Math.round(secs)); return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'); };
  function clockSet(planet, estSecs, at) {
    if (estSecs == null || !Number.isFinite(Number(estSecs))) return;
    const d = (Number(at) || Date.now()) + Number(estSecs) * 1000, d0 = CLOCKS.get(planet);
    CLOCKS.set(planet, d0 && d > d0 + 3000 ? d0 + 3000 : d);
  }
  function tickClock(n) { const d = CLOCKS.get(n.dataset.clock); n.hidden = !d; n.textContent = d ? mmss((d - Date.now()) / 1000) + ' LEFT' : ''; if (d) n.title = 'Their raid proof lands in about ' + mmss((d - Date.now()) / 1000) + ' at their hash rate'; }
  function clockEl(planet, cls) { const n = el('span', 'cc-clock' + (cls ? ' ' + cls : '')); n.dataset.clock = planet; tickClock(n); return n; }
  let clockTimer = 0;
  if (typeof setInterval === 'function') clockTimer = setInterval(() => { if (typeof document === 'undefined') return; for (const n of document.querySelectorAll('[data-clock]')) tickClock(n); }, 1000);

  /* Every 20 s while a chip is on screen: the objects again (the snapshot answers planets, structs, fleets), a raided
     planet's raid again. A rally hears its own reactions (a claim is one). */
  let tick = 0;
  function ticking() {
    if (tick || !live.size) return;
    tick = setInterval(() => { if (!live.size) { clearInterval(tick); tick = 0; return; } if (typeof document !== 'undefined' && document.hidden) return; refresh(); }, 20000);
  }
  async function refresh() {
    const byCtx = new Map();
    for (const u of [...live]) { if (gone(u)) { live.delete(u); units.delete(u); continue; } if (!u.id) continue; { if (!byCtx.has(u.ctx)) byCtx.set(u.ctx, new Set()); byCtx.get(u.ctx).add(u.id); } }
    for (const k of [...memo.keys()]) if (/^(snap|race|hulls|needs|cmd|work):/.test(k)) memo.delete(k);
    for (const [ctx, ids] of byCtx) {
      try {
        const r = await S.objectSummaries([...ids].slice(0, 24)), got = (r && r.refs) || [];
        for (const c of got) if (c && c.id && ctx.store) ctx.store(c.id, c);
      } catch (e) { /* the chips keep what they read last */ }
    }
    bump();
  }
  let heard = false;
  function hear() {
    if (heard) return;
    const ev = window.__TAURI__ && window.__TAURI__.event;
    if (!ev || !ev.listen) return;
    heard = true;
    ev.listen('matrix::reactions', e => { const p = (e && e.payload) || {}; if ([...units].some(u => u.event && u.event === p.event_id)) { drop('cmd'); drop('needs'); bump(); } });
  }

  /* ── Art: the game's own, as the map and the raid view draw it ─────────────── */
  function base() {
    const A = window.ConsoleAwards;
    return A && typeof A.artBase === 'function' ? A.artBase().replace(/structs\/$/, '') : '../img/';
  }
  function img(src, alt) { const i = el('img'); i.alt = alt || ''; i.src = src; i.addEventListener('error', () => i.remove()); return i; }
  const slugOf = type => { const A = window.ConsoleAwards; return A && typeof A.artSlug === 'function' ? A.artSlug(type) : ''; };
  /* Health as the map's pips: n of m, filled in the health colour. */
  function pips(n, m) {
    const p = el('span', 'cc-pips'), max = Math.min(12, Number(m) || 0), now = Math.max(0, Number(n) || 0);
    p.setAttribute('role', 'img'); p.setAttribute('aria-label', 'Health ' + now + ' of ' + max);
    for (let i = 0; i < max; i++) p.append(el('span', 'cc-pip' + (i < now ? ' cc-on' : '')));
    return p;
  }
  /* A name's colour: you teal, a rival red, a guild-mate the body colour (design language, 2026-12-21). */
  const sideTone = side => (side === 'them' ? 'destructive' : side === 'us' ? 'primary' : null);
  const sideColor = side => (side === 'them' ? 'accent-destructive' : side === 'us' || side === 'mate' ? 'accent-primary' : side === 'warn' ? 'text-warning' : 'accent-secondary');
  function frame(size, side, label) {
    const s = el('span', 'cc-tile' + (side === 'them' ? ' cc-them' : ''));
    s.style.width = s.style.height = size + 'px';
    if (label) { s.setAttribute('role', 'img'); s.setAttribute('aria-label', label); }
    return s;
  }
  /* A struct still on its ambit's tile, ringed by its side, its health over it. */
  function still(type, ambit, side, hp, size) {
    const name = K.structName(type), s = frame(size || 40, side, name), slug = slugOf(type), B = base();
    if (AMBITS.includes(ambit)) s.append(img(B + 'tiles/' + ambit + '/' + ambit + '-2-2-middle-middle.png'));
    if (slug) s.append(img(B + 'structs/' + slug + '/' + slug + '-struct-base.png', name)); else s.append(K.ic('deploy', 'md', sideColor(side)));
    if (side === 'them' || side === 'us' || side === 'mate') s.append(img(B + 'focus/focus-' + (side === 'them' ? 'enemy' : 'friendly') + '.png'));
    if (hp && Number(hp.m) > 0) s.append(pips(hp.n, hp.m));
    s.dataset.still = slug || 'none';
    return s;
  }
  function glyph(icon, side, size, label) { const s = frame(size || 40, side, label); s.append(K.ic(icon, size >= 40 ? 'lg' : 'md', sideColor(side))); return s; }
  function face(ctx, pid, attrs, side, size, label) { const s = frame(size || 40, side, label); s.append(ctx.pp(pid, attrs, size || 40)); s.classList.add('cc-face'); return s; }
  /* The planet's shield symbol as the HUD draws it: secure, vulnerable (open to a raid), breached (a raid won). */
  function shield(state, side, size, label) {
    const s = frame(size || 40, side, label);
    s.append(img(base() + 'non_standard_icons/shield_' + state + '_' + (side === 'them' ? 'raid_enemy' : 'player') + '.png', 'Shield ' + state));
    s.classList.add('cc-shield');
    return s;
  }

  /* ── Pieces ─────────────────────────────────────────────────────────────── */
  const SPRITE = new Set(['energy', 'attention', 'alpha-matter', 'alpha-ore', 'space', 'air', 'land', 'water']);
  /* One reading as the game's Resource writes it: its icon, then the value. */
  function res(icon, value, tone, label) {
    const r = el('span', 'cc-res');
    if (icon) r.append(SPRITE.has(icon) ? K.sic(icon) : K.ic(icon, 'sm', tone === 'destructive' ? 'accent-destructive' : tone === 'primary' ? 'accent-primary' : tone === 'warning' ? 'text-warning' : 'accent-secondary'));
    /* A reading of several pieces ("AWAY · GRAHAM-EDWARDS'S PLANET") glues each dot to the word after it and hides a dot
       that lands at a line's start (the dot pass), so no line ends or starts on a dot. */
    const said = plain(K.up(value == null || value === '' ? '—' : value));
    if (!(value && value.nodeType) && / \u00b7 /.test(said)) { const l = dotted(said.split(' \u00b7 '), tone || null, true); r.append(l); fitDown(l, [], () => false); }
    else r.append(value && value.nodeType ? value : K.L(said, tone || null));
    r.setAttribute('role', 'group'); r.setAttribute('aria-label', K.up((label ? label + ' ' : '') + (value && value.nodeType ? value.textContent : value)));
    return r;
  }
  /* Glyphs the pixel face draws: a curly apostrophe is written straight, and ranges / approximations are written in
     words (TO, IN, TIMES), never – ≈ × →, which the face does not have. */
  const plain = t => String(t == null ? '' : t).replace(/[\u2018\u2019]/g, "'");
  /* The name on one line: it breaks only between words, never at a hyphen inside one (LORRAINE-HAMILTON'S). */
  function title(name, id, tone) {
    const t = el('span', 'cc-title'), n = K.L('', tone || null), words = plain(K.up(name || id || '—')).split(' ');
    /* A "·" rides with the word after it, and is hidden where that word starts a line (the dot pass of fitDown). */
    let glued = false;
    words.forEach((w, i) => { if (w === '\u00b7' && i < words.length - 1) { glued = true; return; } if (i) n.append(document.createTextNode(' ')); if (glued) { const g = el('span', 'cc-w cc-glue'); g.append(el('span', 'cc-dot', '\u00b7\u00a0'), w); n.append(g); glued = false; } else n.append(el('span', 'cc-w', w)); });
    if (n.querySelector('.cc-dot')) fitDown(n, [], () => false);
    n.classList.add('cc-name'); n.title = plain(K.up(name || id || ''));
    put(t, n);
    /* The id beside the name, unless the name already says it (as a whole id, never a prefix: 1-195 is not 1-1950). A short
       last word takes it in (PLANET 2-6100, one unbreakable piece), so it adds no line of its own; a long one does not
       (LORRAINE-HAMILTON 1-172 would be one piece too wide to wrap). */
    if (id && !new RegExp('(^|[^\\w-])' + id.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&') + '(?![\\w-])').test(String(name || ''))) { const i = K.L(id, 'hint'), lastW = [...n.querySelectorAll('.cc-w')].pop(); i.classList.add('cc-id'); if (lastW && (lastW.textContent + ' ' + id).length <= 16) lastW.append(' ', i); else put(t, ' ', i); }
    return t;
  }
  /* The first `n` parts of a plan (its verb line); the rest goes under it on the card's button. */
  const said = label => plain(K.up(K.places && typeof K.places.words === 'function' ? K.places.words(label) : label));
  const verbOf = (label, n) => said(label).split(' · ').slice(0, n || 1).join(' · ');
  /* The chip's one verb: ONE word, the first of the plan the opened card's button carries (the name already says what
     it acts on). The plan's verb line is its accessible name ("RAID KORRIN II", "RENT 250W · 250g"). Every chip's verb
     is the quiet secondary button in the same fixed slot, so verbs and menus line up down a stack of chips. */
  function verb(label, act, opts) {
    opts = opts || {};
    /* (Its name always says what it acts on: a one-word first part takes the next part with it — WATCH TALLOW.) */
    const parts = said(label).split(' · '), first = verbOf(label, opts.n), full = plain(K.up(opts.aria || (!/ /.test(first) && parts[1] && !opts.n ? first + ' ' + parts[1] : first)));
    const word = opts.full ? first : first.split(' ')[0], b = K.btn('', 'secondary', act);
    b.classList.add('cc-verb'); b.setAttribute('aria-label', full); b.title = full;
    /* (In the window the verb is a word in lavender: no frame at rest.) */
    b.append(el('span', 'cc-verb-words', word));
    if (WIN) { b.classList.remove('sui-screen-btn', 'sui-mod-secondary'); b.lastChild.classList.add('sui-text-label', 'sui-text-accent'); }
    if (opts.key) b.dataset.act = opts.key;
    /* (Kept for the side row, which says the same act as a link: see unit's side mode.) */
    b.ccAct = act; b.ccWord = word;
    return b;
  }
  /* What each chain type is called, and its art where the app has no card for it (structs-webapp ObjectTypes; the
     kinds refs.rs reads a card for are HELD). */
  const KIND = ['GUILD', 'PLAYER', 'PLANET', 'REACTOR', 'SUBSTATION', 'STRUCT', 'ALLOCATION', 'INFUSION', 'ADDRESS', 'FLEET', 'PROVIDER', 'AGREEMENT'];
  const KIND_ICON = { 0: 'guild', 1: 'member', 2: 'planet', 4: 'beacon', 5: 'deploy', 9: 'fleet-tile', 10: 'transfers', 11: 'transfers' };
  const HELD = new Set([0, 1, 2, 4, 5, 9, 10]);
  const typeOf = id => Number(String(id || '').split('-')[0]);
  /* One reading line: its pieces joined by "·". A piece is [text, tone, data] or a node. Each dot rides with the first
     word after it (the dot pass hides one that would start a line); the rest of a long piece may wrap. An object's line
     starts with its kind word, quiet: PLAYER · ATTACKED YOU 3 TIMES. */
  function readLine(parts) {
    parts = (parts || []).filter(p => p && (p.nodeType || (p[0] != null && p[0] !== '')));
    if (!parts.length) return null;
    const l = K.L(''); l.classList.add('cc-read');
    parts.forEach((p, i) => {
      let n;
      if (p.nodeType) n = p;
      else {
        /* (A short piece stays whole — ORE EXTRACTOR, 14 MIN; a long one may wrap after its first word.) */
        const t = plain(K.up(p[0])), words = t.length <= 16 ? [t] : t.split(' ');
        n = K.L(words[0], p[1] || null);
        if (words.length > 1) n.append(el('span', 'cc-rest', ' ' + words.slice(1).join(' ')));
        if (p[2]) Object.assign(n.dataset, p[2]);
      }
      if (!i) return void l.append(n);
      const g = el('span', 'cc-glue'); g.append(el('span', 'cc-dot', '\u00b7\u00a0'), n); l.append(' ', g);
    });
    if (parts.length > 1) fitDown(l, [], () => false);
    return l;
  }
  function menuDoor(id, act) {
    const a = el('a', 'door cc-door'); a.href = '#'; a.setAttribute('role', 'button'); a.setAttribute('aria-label', 'More for ' + id);
    a.append(K.ic('menu', 'md', 'accent-secondary'));
    a.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); act(); });
    return a;
  }
  /* A labelled Panel Button, as the map's action bar draws one (never the red offence glow: that is for THEM). */
  function panel(icon, label, act, opts) {
    opts = opts || {};
    const c = el('div', 'cc-pb'), a = el('a', 'sui-panel-btn sui-mod-' + (opts.on ? 'active-defense' : 'default'));
    /* A shut button says why in its name (an accessible name, not a line of text). */
    const name = plain(K.up(opts.off && opts.why ? (opts.said || label) + ' · ' + opts.why : opts.said || label));
    a.href = '#'; a.setAttribute('role', 'button'); a.setAttribute('aria-label', name); a.title = name;
    /* energy, alpha and the ambits are SUI sprites, not Structicons (a Structicon of that name draws nothing). */
    a.append(SPRITE.has(icon) ? K.sic(icon) : K.ic(icon, 'md'));
    a.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); if (!a.hasAttribute('aria-disabled')) act(e); });
    if (opts.off) K.disable(a, true);
    if (opts.key) a.dataset.act = opts.key;
    const l = el('span', 'sui-text-tiny cc-pb-label', plain(K.up(label)));
    c.append(a, l);
    return c;
  }
  /* The plan on one full-width button: the verb on its first line, what it costs or leaves behind under it. */
  function plan(label, act, opts) {
    opts = opts || {};
    /* A plan the backend wrote names planets by id: they are said by name here. opts.n: parts on the verb line. */
    const all = said(label).split(' · '), n = opts.n || 1, parts = [all.slice(0, n).join(' · ')].concat(all.slice(n)), a = el('a', 'sui-screen-btn sui-mod-' + (opts.mod || 'primary') + ' cc-plan');
    a.setAttribute('role', 'button'); a.href = '#'; a.setAttribute('aria-label', parts.join(' · '));
    if (opts.key) a.dataset.act = opts.key;
    if (opts.icon) a.append(K.ic(opts.icon, 'sm'));
    const words = el('span', 'cc-plan-words');
    words.append(el('span', 'cc-plan-verb', parts[0]));
    /* What it costs us (YOUR HOME OPENS) is our own trouble: yellow among the plan's quiet words. */
    if (parts.length > 1) { const rest = el('span', 'sui-text-tiny cc-plan-rest'); parts.slice(1).forEach((t, i) => { const piece = /YOUR HOME OPENS/.test(t) ? el('span', 'sui-text-warning cc-cost', t) : t; if (!i) return void rest.append(piece); const g = el('span', 'cc-glue'); g.append(el('span', 'cc-dot', '\u00b7\u00a0'), piece); rest.append(' ', g); }); words.append(rest); }
    a.append(words);
    a.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); if (!a.hasAttribute('aria-disabled') && act) act(e); });
    if (opts.off) K.disable(a, true);
    return a;
  }
  function alertLine(text, tone, icon) {
    const a = el('div', 'sui-planet-card-alert cc-alert');
    a.append(K.ic(icon || 'alert', 'md', tone === 'destructive' ? 'accent-destructive' : tone === 'primary' ? 'accent-primary' : 'text-warning'), K.L(plain(K.up(text)), tone || 'warning'));
    a.dataset.alert = tone || 'warning';
    return a;
  }
  const props = (...kids) => { const p = el('div', 'cc-props'); put(p, kids); return p.childNodes.length ? p : null; };
  const lv = (label, value, tone) => { const r = el('span', 'cc-lv'); r.append(K.L(K.up(label), 'hint'), value && value.nodeType ? value : K.L(K.up(value == null || value === '' ? '—' : value), tone || null)); return r; };
  const bandRow = (...kids) => { const b = el('div', 'cc-band'); put(b, kids); return b; };
  const ago = at => (at ? K.ago(at) : '—');
  const watts = mw => K.watts(Number(mw)).textContent;
  /* A length of time a renter can add up: minutes under an hour, hours and minutes under a day (1 H 28 MIN), then
     K.span. A clock (1:20) for a raid's proof under an hour. Rentals are counted at the chain's 5.28 s a block, the
     same figure the EXTEND ticket uses, so the card and the ticket agree. */
  function span(secs) {
    const t = Math.max(0, Math.round(Number(secs) || 0));
    if (t < 60) return t + ' S';
    if (t < 3600) return Math.round(t / 60) + ' MIN';
    if (t < 86400) { const h = Math.floor(t / 3600), m = Math.round((t % 3600) / 60); return m === 60 ? (h + 1) + ' H' : m ? h + ' H ' + m + ' MIN' : h + ' H'; }
    return K.span(t);
  }
  const lasts = (blocks, secs) => (Number(blocks) > 0 ? span(Number(blocks) * (secs || BLOCK_SECS)) : '—');
  const clock = secs => (Number(secs) < 3600 ? K.clock(secs) : span(secs));
  function inMenu(items) {
    const c = el('div', 'cc-menu');
    for (const [label, act, t] of items) {
      const a = el('a', 'ln cc-menu-row'); a.href = '#'; a.setAttribute('role', 'button');
      put(a, K.L(K.up(label), t || null), K.sp(), K.ic('chevron-right', 'sm', 'accent-secondary'));
      a.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); act(); });
      c.append(a);
    }
    return c;
  }

  /* ── Measuring text: how its words lie on their lines ── */
  /* How a text lies: its lines, whether one of several words stands alone on a line, whether a word is broken across
     lines. Read from each word's own letters (a hidden dot draws none; a lone "·" is not a word). */
  function shape(el) {
    const words = []; let cur = null, last = null;
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let t = w.nextNode(); t; t = w.nextNode()) {
      for (let i = 0; i < t.nodeValue.length; i++) {
        const ch = t.nodeValue[i];
        if (/\s/.test(ch)) { cur = null; continue; }
        const r = document.createRange(); r.setStart(t, i); r.setEnd(t, i + 1); const b = r.getClientRects()[0];
        if (!b || b.width <= 0) continue;
        /* (Across two elements a word goes on only where the letters touch: "1.20" + "kg" is one word, a title and the
           id after it are two.) */
        if (cur && i === 0 && !(last && Math.abs(b.left - last.right) < 2 && Math.abs(b.top - last.top) < b.height / 2)) cur = null;
        if (!cur) { cur = { text: '', tops: [] }; words.push(cur); }
        cur.text += ch; if (!cur.tops.some(y => Math.abs(y - b.top) < b.height / 2)) cur.tops.push(b.top);
        last = b;
      }
    }
    const real = words.filter(x => x.text !== '\u00b7'), lines = [];
    for (const x of real) { const y = x.tops[0]; let l = lines.find(k => Math.abs(k.y - y) < 4); if (!l) { l = { y, n: 0 }; lines.push(l); } l.n++; }
    const broken = real.some(x => x.tops.length > 1 && x.text.length > 1);
    return { lines: lines.length + real.reduce((n, x) => n + Math.max(0, x.tops.length - 1), 0), lone: real.length > 1 && lines.length > 1 && lines.some(l => l.n === 1), broken, words: real.length };
  }
  /* ── One view, one row ──
     Every row of a view (a conversation's log) is laid out together, measured after layout (a ResizeObserver, and
     timers for a window whose frames are paused; nothing in a page with no layout):
     · the verb slot is as wide as the widest verb in the view (WATCH, or CONTRIBUTE if one is there), the same on every
       row, so verbs and menu doors line up and no row gives the slot more than it needs;
     · the name and the reading take what the art, the slot and the door leave, breaking only between whole words;
     · only where a word is wider than that column do the slot and the door go under the words (cc-row-stack), then the
       words a size down (cc-row-small, CSS :has on the log) — every row of the view together;
     · and every closed object row of the view takes the height of the tallest, so a stack reads as one list. */
  const rowBad = c => { const m = c.querySelector('.cc-main'); return !!m && (m.scrollWidth > m.clientWidth + 1 || [...m.querySelectorAll('.cc-title, .cc-read')].some(l => shape(l).broken)); };
  const rows = new Set();
  let rowTimer = 0;
  function fitRows() {
    rowTimer = 0;
    for (const c of [...rows]) if (!c.isConnected) rows.delete(c);
    /* (The window sizes its rows by the language: no slot width, no step, no equal heights — only the dot pass.) */
    if (WIN) { if ([...rows].some(c => c.clientWidth)) redots(); return; }
    const views = new Map();
    for (const c of rows) { if (!c.clientWidth) continue; const v = c.closest('.ms-log, .sx-scroll-y') || document.body; if (!views.has(v)) views.set(v, []); views.get(v).push(c); }
    for (const list of views.values()) {
      for (const c of list) { c.classList.remove('cc-row-small', 'cc-row-stack'); c.style.minHeight = ''; }
      /* The slot: the widest verb's own words, plus the button's padding (its outline is drawn outside it). */
      let w = 0;
      for (const c of list) for (const v of c.querySelectorAll('.cc-slot > .cc-verb')) { const t = v.querySelector('.cc-verb-words'); if (t) w = Math.max(w, Math.ceil(t.getBoundingClientRect().width / ((v.getBoundingClientRect().width / v.offsetWidth) || 1)) + 2 * 3); }
      for (const c of list) { const sl = c.querySelector('.cc-slot'); if (sl) sl.style.width = (w || 24) + 'px'; }
      const stack = list.some(rowBad);
      for (const c of list) c.classList.toggle('cc-row-stack', stack);
      for (const c of list) if (rowBad(c)) c.classList.add('cc-row-small');
      /* (A ping is a call-out, louder and taller by design: it keeps its own height.) */
      /* Equal heights only within one message's run of chips (r3 M10): across the whole log one tall chip made every
         closed chip as tall as it. */
      const runs = new Map();
      for (const c of list) { if (!c.classList.contains('cc-chip') || c.classList.contains('cc-call') || c.closest('.cc-now')) continue; const k = c.closest('.ms-msg, .cc-share') || c; if (!runs.has(k)) runs.set(k, []); runs.get(k).push(c); }
      for (const chips of runs.values()) { const tall = Math.max(0, ...chips.map(c => c.offsetHeight)); for (const c of chips) if (c.offsetHeight < tall) c.style.minHeight = tall + 'px'; }
    }
    if (views.size) redots();
  }
  const fitSoon = () => { if (!rowTimer) rowTimer = setTimeout(fitRows, 0); };
  /* (Only a change of width asks again: the heights fitRows sets would otherwise ask it forever.) */
  const sizes = typeof ResizeObserver === 'function' ? new ResizeObserver(list => { let moved = false; for (const e of list) { const w = Math.round(e.contentRect.width); if (e.target.ccW !== w) { e.target.ccW = w; moved = true; } } if (moved) fitSoon(); }) : null;
  function fitLater(c) {
    rows.add(c);
    if (sizes) { try { sizes.observe(c); } catch (e) { /* no measuring */ } }
    /* …and measured on timers too: a window whose frames are paused (hidden) sends no resize notice, and a first
       measure can come before the faces and the face fonts are in. */
    setTimeout(fitSoon, 0); setTimeout(fitSoon, 150); setTimeout(fitSoon, 600);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitSoon).catch(() => {});
  }

  /* ── One measured step-down, shared with the Messages window (window.ChatCards.fitDown) ──
     A node drawn at its own size while it fits; a step class added (then the next) only when it does not —
     measured after layout, never guessed from a count of letters. test(node) → true when it does not fit. Its
     "·" separators (.cc-dot) that land at the start of a line are hidden, so no line begins or ends on a dot. Nothing
     is measured in a page with no layout (jsdom): the node keeps its own size. */
  const fitWatch = typeof ResizeObserver === 'function' ? new ResizeObserver(list => { for (const e of list) if (e.target.isConnected && e.target.ccFit) runFit(e.target); }) : null;
  function runFit(n) {
    const f = n.ccFit, w = n.clientWidth;
    if (!w || f.w === w) return;
    f.w = w;
    for (const c of f.steps) n.classList.remove(c);
    for (const c of f.steps) { if (!f.test(n)) break; n.classList.add(c); }
    dots(n);
    redots();
  }
  /* No line starts or ends on a "·". Each dot rides with the word after it (glued); read in order, a dot whose word
     starts a line is hidden — and if hiding it pulls that word back up onto the line above, the word is held at the
     line's start instead (cc-break), so a hidden dot always sits where a line begins. Measured on the neighbouring
     words (the dot's piece against the last letter before it), not on any box's edge. */
  const firstRect = g => { const r = document.createRange(); r.selectNodeContents(g); for (const x of r.getClientRects()) if (x.width > 0.5) return x; return null; };
  function lastBefore(g, root) {
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); let last = null;
    for (let t = w.nextNode(); t; t = w.nextNode()) {
      if (g.contains(t)) break;
      if (!t.nodeValue.trim() || !t.parentElement || t.parentElement.closest('.cc-dot-off')) continue;
      const i = t.nodeValue.replace(/\s+$/, '').length - 1; if (i < 0) continue;
      const r = document.createRange(); r.setStart(t, i); r.setEnd(t, i + 1); const x = r.getClientRects()[0]; if (x && x.width > 0) last = x;
    }
    return last;
  }
  function dots(n, sel, off, brk) {
    const ds = [...n.querySelectorAll(sel || '.cc-dot')];
    if (!ds.length) return;
    off = off || 'cc-dot-off'; brk = brk || 'cc-break';
    for (const d of ds) { d.classList.remove(off); if (d.parentElement) d.parentElement.classList.remove(brk); }
    const startsLine = d => { const g = d.parentElement, me = g && firstRect(g), prev = g && lastBefore(g, n); return !!me && (!prev || me.top - prev.top > me.height / 2); };
    for (const d of ds) {
      if (!d.parentElement || !startsLine(d)) continue;
      d.classList.add(off);
      if (!startsLine(d)) d.parentElement.classList.add(brk);
    }
  }
  /* Any fit can move the words of another: every dot is looked at again once the fits have settled. */
  let dotTimer = 0;
  function redots() { clearTimeout(dotTimer); dotTimer = setTimeout(() => { for (const n of [...fitting]) if (n.isConnected) dots(n); }, 90); }
  const fitting = new Set();
  /* Measure every fitted node again (a column shown, a window resized). Paused frames (a hidden window) deliver no
     resize notices, so the window's own resize also asks. */
  function refit() { for (const n of [...fitting]) { if (!n.isConnected) { fitting.delete(n); continue; } n.ccFit.w = 0; runFit(n); } fitRows(); }
  /* (…again a little later too: the window's size step and its fonts can land after the resize itself.) */
  window.addEventListener('resize', () => { setTimeout(refit, 0); setTimeout(refit, 150); setTimeout(refit, 600); setTimeout(refit, 1500); });
  function fitDown(n, steps, test) {
    if (!n) return n;
    /* (In the window nothing steps down: the dot pass alone runs.) */
    n.ccFit = { steps: WIN ? [] : [].concat(steps), test, w: 0 };
    if (fitting.size > 300) for (const x of [...fitting]) if (!x.isConnected) fitting.delete(x);
    fitting.add(n);
    if (fitWatch) { try { fitWatch.observe(n); } catch (e) { /* no measuring here */ } }
    /* Measured again once the page has settled (faces loaded, the list drawn around it): a first measure can be early. */
    const again = () => { if (n.isConnected && n.ccFit) { n.ccFit.w = 0; runFit(n); } };
    setTimeout(again, 60); setTimeout(again, 400);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(again).catch(() => {});
    return n;
  }
  /* Taller than `lines` lines of its own text. */
  const tallerThan = (n, lines) => { if (!n) return false; let lh = 0; try { lh = parseFloat(getComputedStyle(n).lineHeight) || 0; } catch (e) { lh = 0; } return !!lh && n.offsetHeight > lh * (lines + 0.5); };
  /* Words joined by "·" whose dots never stand alone at a line's end or start: "2-6100 · LORRAINE-HAMILTON · [OH]". */
  function dotted(parts, tone, plainTone) {
    const l = K.L('', plainTone ? tone : tone || 'hint');
    parts.filter(Boolean).forEach((t, i) => { if (!i) return void l.append(t); const [first, ...rest] = String(t).length <= 16 ? [String(t)] : String(t).split(' '); /* (a short name stays whole; a long one may wrap after its first word) */ const g = el('span', 'cc-glue'); g.append(el('span', 'cc-dot', '\u00b7\u00a0'), first); l.append(' ', g); if (rest.length) l.append(' ' + rest.join(' ')); });
    return l;
  }

  /* ── One unit: the chip, opened in place into the card ─────────────────────
     spec: {key, id?, kind, event?, chip(u) → d, card(u) → nodes, menu(u) → [[label, act, tone]], readings(u) → nodes
            for the menu, live: bool, keepOpen, swap() → a node that takes this unit's place (or null)}
     d: {tile, name, id, tone, them, rule ('ours' · 'warn' · 'red'), call (a ping: louder), kind (the kind word), read: pieces, verb, note, sub: pieces
         of the opened head's second line, subTone}
     THE ROW is one anatomy for every kind, closed or open: [art 40] [name · id / one reading line] … [verb slot] [☰].
     Opened, the same row heads the card (its second line says whose it is; the fold door sits in the verb slot, so the
     menu door does not move) and the card's body grows under it. */
  function unit(ctx, spec) {
    /* spec.side (chat r3 W2): the side column's compact row — art · name on line 1 with the verb and the menu door at its
       right, the reading on line 2; it never opens into its card and is never measured with the log (fitRows). */
    const side = !!spec.side;
    const node = el('div', 'cc-unit' + (side ? ' cc-now' : ''));
    if (spec.id) node.dataset.ref = spec.id;
    if (spec.card) node.dataset.card = spec.cardKind || spec.kind;
    node.dataset.kind = spec.kind;
    const u = { node, ctx, id: spec.id || null, event: spec.event || null, born: Date.now(), key: spec.key, open: () => OPEN.has(spec.key) };
    let built = null;
    u.toggle = on => {
      const opening = on == null ? !OPEN.has(spec.key) : on;
      if (opening) OPEN.add(spec.key); else OPEN.delete(spec.key);
      built = null; u.paint(true);
      /* Focus stays on this unit (its fold, or its row again): the shell would put it back on the first control of
         the same name, and two CLUSTER CALLs share one. */
      const f = opening ? node.querySelector('.cc-head .cc-door[aria-expanded="true"]') : node.querySelector('.cc-main[tabindex]');
      if (f && f.focus) { try { f.focus({ preventScroll: true }); } catch (e) { f.focus(); } }
      /* An opened card is brought into view, as little as it takes (its plan button included). */
      if (opening && node.scrollIntoView) { try { node.scrollIntoView({ block: 'nearest' }); } catch (e) { /* no scrolling here */ } }
    };
    const menuToggle = () => { if (MENU.has(spec.key)) MENU.delete(spec.key); else MENU.add(spec.key); u.paint(true); };
    function row(d, open) {
      const r = el('div', 'cc-row ' + (open ? 'cc-head' : 'cc-chip') + (d.them ? ' cc-them' : d.rule ? ' cc-' + d.rule : '') + (d.call ? ' cc-call' : ''));
      const main = el('div', 'cc-main');
      const sub = d.sub ? [].concat(d.sub).map(t => (t && t.nodeType ? t : [t, d.subTone || 'hint'])) : [];
      /* ONE rule for the kind: an object's reading always leads with its kind word (PLANET · FLEET AWAY, FLEET · AWAY AT
         TALLOW, STRUCT · NOT FOUND); a call (a ping, a rally, a Cluster call, an ask, an offer) leads with its own words,
         its name being the call. A name without one of its own keeps its noun (LORRAINE-HAMILTON'S PLANET): a possessive
         alone reads as cut off. */
      let nm = d.name;
      /* (chat r3 E4: one with no name of its own — its id alone, or SUBSTATION 4-1 — is named by its kind and id,
         SUBSTATION 4-1, and its reading does not say the kind again.) */
      const idRe = d.id ? String(d.id).replace(/[.*+?^${}()|[\]\\-]/g, '\\$&') : '';
      const bareName = !!(d.kind && d.id) && new RegExp('^(' + d.kind + '\\s+)?' + idRe + '$', 'i').test(String(nm || '').trim());
      if (bareName) nm = d.kind; /* (title() puts the id beside it, quiet: SUBSTATION 4-1) */
      /* (…and where the name already ends with it — LORRAINE-HAMILTON'S PLANET: the kind is not said twice.) */
      const said0 = bareName || (d.kind && new RegExp("'S " + d.kind + '$', 'i').test(plain(String(nm || '')).trim()));
      if (side) {
        /* (The side row's name: each word whole — a hyphen never breaks it; a long name takes a second line between words,
           at one size down the box.) */
        const t = title(d.sideName || nm, d.sideName ? null : d.id, d.tone); t.classList.add('cc-side-name');
        put(main, t, readLine(d.sideRead || [d.kind && !said0 ? [d.kind, 'hint'] : null].concat(d.read || [])));
      } else put(main, title(nm, d.id, d.tone), readLine([d.kind && !said0 ? [d.kind, 'hint'] : null].concat(open ? sub : d.read || [])), open ? null : d.note || null);
      const slot = el('div', 'cc-slot sui-text-label'), acts = el('div', 'cc-acts');
      if (open) {
        const fold = el('a', 'door cc-door'); fold.href = '#'; fold.setAttribute('role', 'button'); fold.setAttribute('aria-label', 'Fold ' + plain(K.up(d.name || d.id || spec.kind)) + ' back to the row'); fold.setAttribute('aria-expanded', 'true');
        fold.append(K.ic('chevron-up', 'md', 'accent-secondary'));
        fold.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); u.toggle(false); });
        slot.append(fold);
        r.addEventListener('click', e => { if (e.target.closest('a,button,input,label')) return; u.toggle(false); });
      } else if (side && d.verb && d.verb.ccAct) {
        /* The side row's verb is the same act said as a link (a button's chrome would take half the narrow row). */
        const b = d.verb, l = K.link(b.ccWord, () => { if (!l.hasAttribute('aria-disabled')) b.ccAct(); });
        l.classList.add('cc-side-verb'); for (const k of ['aria-label', 'title']) if (b.getAttribute(k)) l.setAttribute(k, b.getAttribute(k));
        if (b.dataset.act) l.dataset.act = b.dataset.act;
        if (b.hasAttribute('aria-disabled')) K.disable(l, true);
        put(slot, l);
      } else put(slot, d.verb || null);
      /* (The side row has no menu door: its one act is its verb; the rest are the timeline's and the room's.) */
      put(acts, slot, spec.menu && !side ? menuDoor(plain(K.up(d.door || [d.name || spec.kind, d.id && !String(d.name || '').includes(d.id) ? d.id : ''].filter(Boolean).join(' '))), menuToggle) : null);
      put(r, d.sideTile || d.tile, main, acts);
      if (side) {
        r.classList.add('cc-side-row');
        /* The whole row is its act (where the spec names one), as a sidebar row opens what it names. */
        if (spec.act) { r.classList.add('cc-opens'); r.addEventListener('click', e => { if (e.target.closest('a,button,input,label')) return; e.preventDefault(); spec.act(); }); }
        fitDown(r, ['cc-side-small', 'cc-side-stack'], x => { const nm2 = x.querySelector('.cc-side-name'), rd = x.querySelector('.cc-read'), right = x.getBoundingClientRect().right + 1; return (!!nm2 && nm2.scrollWidth > nm2.clientWidth + 1) || (!!rd && [...rd.querySelectorAll('.sui-text-label')].some(l => l.getBoundingClientRect().right > right)); });
      }
      return r;
    }
    u.paint = force => {
      /* An object read since this unit was drawn takes its place (an id the app could not draw, now known). */
      if (spec.swap && node.isConnected) { const n = spec.swap(); if (n) { node.replaceWith(n); units.delete(u); live.delete(u); return; } }
      const open = !side && OPEN.has(spec.key) && !!spec.card;
      /* An open card that holds a form (an offer's figures) or a read in flight paints itself; the timer leaves it be. */
      if (open && built && spec.keepOpen && !force) { if (spec.update) spec.update(u); return; }
      node.classList.toggle('cc-open', open);
      const kids = [], d = spec.chip(u);
      let head;
      if (open) {
        const c = el('div', 'cc-card' + (d.them ? ' cc-them' : d.rule ? ' cc-' + d.rule : '') + (d.call ? ' cc-call' : '')), body = el('div', 'cc-body');
        head = row(d, true);
        put(body, spec.card(u));
        put(c, head, body);
        /* A plan squeezed beside its tiles (its verb past one line, its words past two) takes its own row under them. */
        for (const ar of c.querySelectorAll('.cc-actrow')) if (ar.querySelector('.cc-planwrap .cc-plan')) fitDown(ar, ['cc-actrow-stack'], r => { const pl = r.querySelector('.cc-plan'), v = pl && pl.querySelector('.cc-plan-verb'), rest = pl && pl.querySelector('.cc-plan-rest'); return tallerThan(v, 1) || tallerThan(rest, 2); });
        kids.push(c);
        built = c;
      } else {
        built = null;
        const c = head = row(d, false), main = c.querySelector('.cc-main');
        if (spec.card && !side) {
          c.classList.add('cc-opens'); main.setAttribute('aria-expanded', 'false');
          c.addEventListener('click', e => { if (e.target.closest('a,button,input,label')) return; u.toggle(true); });
          main.tabIndex = 0; main.setAttribute('role', 'button'); main.setAttribute('aria-label', 'Open ' + K.up(d.name || d.id || spec.kind));
          main.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); u.toggle(true); } });
        }
        kids.push(c);
      }
      node.classList.toggle('cc-them', !!d.them);
      if (spec.menu && MENU.has(spec.key)) {
        const m = el('div', 'cc-more');
        put(m, spec.readings ? spec.readings(u) : null, spec.readAt ? K.tight(K.L('READ ' + ago(spec.readAt()) + ' AGO', 'hint'), K.sp(), spec.id ? K.link('COPY ID', () => copy(spec.id)) : null) : null, inMenu(spec.menu(u)));
        kids.push(m);
      }
      /* Painted again with nothing changed, it is left as it is (the keys stay where they were). */
      const sig = (open ? 'o' : 'c') + kids.map(k => k.textContent + '#' + k.querySelectorAll('*').length + '#' + k.querySelectorAll('[aria-disabled],.cc-them,.cc-on,.sui-mod-solid').length + (k.classList.contains('cc-them') ? 'r' : '') + '#' + [k].concat([...k.querySelectorAll('.cc-row, [data-outcome]')]).map(n => n.className).join(',') + '#' + [...k.querySelectorAll('[aria-label]')].map(n => n.getAttribute('aria-label')).join(',') + '#' + [...k.querySelectorAll('img')].map(i => i.getAttribute('src')).join(',')).join('|');
      if (!force && sig === u.sig) return;
      u.sig = sig;
      /* A repaint keeps the keys where they were inside this unit (the same control, found by its place here). */
      const had = document.activeElement && node.contains(document.activeElement) ? document.activeElement : null;
      const mark = had ? (had.classList.contains('cc-main') ? '.cc-main[tabindex]' : had.getAttribute('aria-expanded') === 'true' ? '.cc-head .cc-door[aria-expanded="true"]' : had.dataset && had.dataset.act ? '[data-act="' + had.dataset.act + '"]' : '') : '';
      fill(node, kids);
      if (mark) { const again = node.querySelector(mark); if (again && again.focus) { try { again.focus({ preventScroll: true }); } catch (e) { again.focus(); } } }
      /* Measured once it is on the page (a row that was not put in is never watched). The side column's rows are not
         the log's: they keep their own verb width and height. */
      if (!side) fitLater(head);
    };
    u.paint(true);
    units.add(u);
    if (spec.live !== false) { live.add(u); ticking(); }
    if (spec.event) hear();
    return node;
  }
  function copy(text) { try { navigator.clipboard.writeText(text); } catch (e) { /* no clipboard */ } }

  /* ── Per conversation ────────────────────────────────────────────────────── */
  function context(ctx) {
    const nav = ctx.nav || (h => Shell.go(h));
    const card0 = id => { const r = ctx.ref(id); return r && r.card; };
    /* A planet said by its name, as the conversation list says it: the name its card carries ("Ashfall 2-8812" →
       ASHFALL), else the one the planet book knows, else "<OWNER>'S PLANET"; the id only when none is known. */
    const asked = new Set();
    function placeName(id) {
      id = String(id || '');
      /* A station by its name (its card's title), asked once; its id only while none is known. */
      if (/^4-\d{1,9}$/.test(id)) { const sc = card0(id); if (!sc && !asked.has(id)) { asked.add(id); ctx.refsFor([id]).then(k => { if (k) bump(); }).catch(() => {}); } const t = sc && sc.title ? String(sc.title) : ''; return t && t !== id && !new RegExp('^(substation\\s+)?' + id + '$', 'i').test(t.trim()) ? t : 'YOUR STATION'; }
      if (!PLANET.test(id)) return id;
      const book = K.placeText(id);
      if (book !== id) return book;
      const c = card0(id);
      /* Not known yet: the planet book and the card are asked once, and the chips repaint when either answers. */
      if (!asked.has(id)) {
        asked.add(id);
        if (K.places && typeof K.places.need === 'function') Promise.resolve(K.places.need([id])).then(() => bump()).catch(() => {});
        if (!c) ctx.refsFor([id]).then(n => { if (n) bump(); }).catch(() => {});
      }
      const t = c ? String(ctx.refTitle(c, id) || '') : '';
      const n = t.replace(new RegExp('\\s*' + id + '$'), '').trim();
      return n && !/^planet$/i.test(n) ? n : id;
    }
    const place = id => plain(K.up(placeName(id)));
    /* Where you stand in the Cluster, read as Work ▸ Cluster reads it (S.cluster, crew_links): IN SYNC only while you
       contribute and your node keeps up; BEHIND when it is stalled or blocked; ALONE when you do not contribute. null
       until read (and never claimed then). */
    function cluster() {
      const e = want('cluster', 30000, () => (S.cluster ? S.cluster() : null)), d = e.v;
      if (!d || e.err) return null;
      if (d.helping !== true) return 'ALONE';
      const c = d.cluster || {}, bus = d.bus || {};
      return bus.node_stalled === true || (c.work && c.work.state === 'blocked') ? 'BEHIND' : 'IN SYNC';
    }
    /* The ONE raid ticket (objects.js raidTicket), signed in place; where that file is not loaded, the planet's map. */
    const raidOn = pid => (window.ObjPages && typeof window.ObjPages.raidTicket === 'function' ? window.ObjPages.raidTicket(null, pid) : Shell.map(pid));
    /* The name, the id quiet beside it. */
    const placeWithId = id => { const n = place(id), r = el('span', 'cc-title'); r.append(K.L(n)); if (n !== id) r.append(K.L(id, 'hint')); return r; };
    const me = () => ctx.me() || '';
    const acct = () => ctx.account() || {};
    const lists = () => { const e = want('lists', 60000, () => (S.combatRelationships ? S.combatRelationships() : null)); return (e.v && e.v.lists) || null; };
    const grudge = pid => { const l = lists(); return l && Array.isArray(l.grudges) ? l.grudges.find(g => g && g.player_id === pid && !g.expired) || null : null; };
    /* Whose side a player is on: you, your guild, a rival (a grudge, a rival guild), or nobody's. */
    function sideOfPlayer(pid, guildId, tag) {
      if (!PLAYER.test(pid || '')) return '';
      if (pid === me() || (acct().player_id && pid === acct().player_id)) return 'us';
      const mine = acct().guild_id, myCard = card0(me()), myTag = myCard ? ctx.guildOf(myCard) : '';
      /* (Your own card, for your tag, is asked for once where a tag is all there is to go by.) */
      if (!myCard && tag && me() && !asked.has(me())) { asked.add(me()); ctx.refsFor([me()]).then(n => { if (n) bump(); }).catch(() => {}); }
      if (guildId && mine && guildId === mine) return 'mate';
      if (!guildId && tag && myTag && ('[' + tag + ']' === myTag || myTag.startsWith('[' + tag + ']'))) return 'mate';
      const l = lists();
      if (l && (grudge(pid) || (guildId && (l.rival_guilds || []).some(r => (r && (r.guild_id || r)) === guildId)))) return 'them';
      return '';
    }
    function sideOfOwner(owner) {
      const pid = owner && owner.id, pc = pid && card0(pid);
      if (pid && !pc && PLAYER.test(pid)) ctx.refsFor([pid]).then(n => { if (n) bump(); }).catch(() => {});
      return sideOfPlayer(pid, pc && pc.guild_id, owner && owner.tag);
    }
    /* M6 (real-app r1): a player is said by name wherever one is known (the conversation's own book of names, then
       their card), the id only when none is: "1-170'S OFFER" read as a number where "TERN'S OFFER" was meant. */
    const personName = pid => { if (!PLAYER.test(pid || '')) return ''; const n = (ctx.personName && ctx.personName(pid)) || (card0(pid) || {}).title || ''; return n && n !== pid ? n : ''; };
    const saidAs = (name, pid) => ctx.nameOf((name && name !== pid ? name : '') || personName(pid) || pid, pid);
    const ownerName = owner => (owner && owner.id ? K.up(saidAs(owner.name, owner.id)) : '');
    const joinedHere = () => ctx.joined() && !ctx.thread;
    /* A ping goes to a room, never a direct conversation (the Messages view refuses one there). */
    const pingsHere = () => joinedHere() && ((ctx.room && ctx.room()) || {}).section !== 'direct';
    const pingAbout = id => ['PING ABOUT IT', () => ctx.ping('status', id)];
    /* A row in the side's colour: teal for you and yours (red is said by `them`). */
    const ours0 = side => (side === 'us' || side === 'mate' ? 'ours' : null);
    /* A reading the backend wrote (the menu's rows, a subtitle) names a planet by its name, never its id. */
    const rowNamed = r => (r && typeof r.value === 'string' && /(^|[^\w-])2-\d{1,9}(?![\w-])/.test(r.value) ? Object.assign({}, r, { value: r.value.replace(/(^|[^\w-])(2-\d{1,9})(?![\w-])/g, (x, pre, pid) => pre + placeName(pid)) }) : r);

    /* ── objects named in a message ── */
    function planetSpec(card, readAt, key) {
      const id = card.id, raided = !!card.raided;
      const snapE = () => (raided ? want('snap:' + id, 20000, () => S.raidState(id)) : null);
      const raceE = () => (raided ? want('race:' + id, 20000, () => S.raidRace(id)) : null);
      const snap = () => { const e = snapE(); return e && e.v && e.v.snapshot ? e.v.snapshot : null; };
      const race = () => { const e = raceE(); return e && e.v && !e.err ? e.v : null; };
      const name = () => ctx.refTitle(card, id);
      const side = () => sideOfOwner(card.owner);
      /* Ours when the raiding fleet is yours: the race says so, else the raider is you. */
      const ours = () => { const r = race(), s = snap(); return !!((r && r.raider && r.raider.ours) || (s && s.raider_id && s.raider_id === me())); };
      const why = () => { const s = snap(); if (!s || s.owner_defenses_secure !== false) return null; return s.simraid && s.simraid.defender_fleet_away ? 'FLEET AWAY' : 'CMD SHIP DOWN'; };
      const raider = () => { const s = snap(); return s && s.raider_id ? (s.raider_id === me() ? 'YOU' : K.up(saidAs(s.raider_name, s.raider_id))) : ''; };
      /* Why it is open is an opening when the planet is theirs (teal), our own trouble when it is ours or a mate's. */
      const whyTone = () => (side() === 'them' ? 'primary' : 'warning');
      const raidWord = () => (raider() === 'YOU' ? 'YOUR RAID' : raider() ? raider() + ' RAIDING' : ours() ? 'OUR RAID' : 'RAIDED');
      const eta = () => { const r = race(); if (!r) return null; const v = ours() ? r.est_seconds_at_our_rate : r.est_seconds_at_their_rate; return Number.isFinite(Number(v)) && v != null ? Number(v) : null; };
      function tile(size) {
        const s = snap(), sd = side();
        if (s) return shield(s.raid_status === 'raidSuccessful' ? 'breached' : s.owner_defenses_secure === false ? 'vulnerable' : 'secure', sd, size, 'Planet ' + name());
        return glyph('planet', raided ? 'them' : sd, size, 'Planet ' + name());
      }
      const watchPlan = () => 'WATCH · ' + name();
      /* RALLY: a raid on yours or a guild-mate's, when your rank may rally and no rally covers it yet: the Console's own
         rally ticket (objects.js rallyTicket, POST RALLY to the guild room), on the member row the roster reads. */
      const gid = String(ctx.guild || '').split('#')[0];
      function rallyPanel() {
        const sd = side(), ownerId = card.owner && card.owner.id;
        if (!raided || !(sd === 'us' || sd === 'mate') || !/^0-\d{1,9}$/.test(gid) || !PLAYER.test(ownerId || '') || !window.ObjPages || typeof window.ObjPages.rallyTicket !== 'function') return null;
        const c = want('cmd:' + gid, 15000, () => S.guildCommand(gid)).v;
        if (!c || !c.me || !c.me.rights || c.me.rights.rally !== true || !c.rally_room_id) return null;
        if ((c.rallies || []).some(r => r && !r.closed && r.rally && r.rally.raid && r.rally.raid.planet === id)) return null;
        const roster = want('members:' + gid, 30000, () => S.guildMembers(gid)).v, row = roster && Array.isArray(roster.members) ? roster.members.find(x => x && x.player_id === ownerId) : null;
        if (!row || !row.under_attack) return null;
        const go = () => Promise.resolve(window.ObjPages.rallyTicket(null, gid, c, Object.assign({}, row, { planet_id: id }), ownerName(card.owner))).then(done => { if (done && ctx.alive()) { drop('cmd'); bump(); } });
        return panel('raid', 'RALLY', go, { key: 'rally', said: 'Rally the guild to ' + name() });
      }
      function read() {
        if (raided && ours()) return [[raidWord(), 'primary']];
        /* (C · Focus, in the window: one raid, one name everywhere — a raid on one of ours is RAID ON <PLANET>, our trouble.) */
        if (WIN && raided && (side() === 'us' || side() === 'mate')) return [['RAID ON ' + plain(K.up(name())), 'warning']].concat(why() ? [[why(), 'warning']] : []);
        const w = why();
        if (raided && w) return [[w, whyTone()]];
        if (raided) return [['RAIDED', 'destructive'], ['SHIELD ' + K.num(card.shield), 'hint']];
        return Number.isFinite(Number(card.shield)) ? [['SHIELD ' + K.num(card.shield)]] : [];
      }
      return {
        key, id, kind: 'planet', cardKind: 'planet', readAt: () => readAt,
        chip: () => ({ tile: tile(40), name: name(), id, tone: side() === 'them' ? 'destructive' : null, them: side() === 'them', rule: ours0(side()), kind: 'PLANET', sub: [ownerName(card.owner), card.owner && card.owner.tag ? '[' + card.owner.tag + ']' : ''].filter(Boolean), subTone: sideTone(side()) || 'hint',
          read: read(), verb: verb(watchPlan(), () => Shell.map(id)) }),
        card: () => {
          const s = snap(), out = [];
          if (raided && s) {
            /* The face-off: the raider and his hulls (ringed by his side) against the planet and why it is open. */
            /* Three columns that never wrap: the stills at the design's 32, the side labels may take two lines. */
            const rs = ours() ? 'us' : 'them', hulls = (s.structs || []).filter(x => x && x.category === 'fleet' && x.owner === s.raider_id && !x.destroyed).slice(0, 2);
            const left = el('div', 'cc-side'); put(left, K.L(raider() || 'RAIDER', raider() === 'YOU' ? 'primary' : sideTone(rs)), put(el('div', 'cc-tiles'), face(ctx, s.raider_id, s.raider_pfp, rs, 32, 'Raider ' + raider()), hulls.map(h => still(h.type_name, h.ambit, rs, { n: h.health, m: h.max_health }, 32))));
            /* The swords alone between the sides: the alert line under the band says RAIDING with its clock (once). */
            const mid = el('div', 'cc-mid'); put(mid, K.ic('raid', 'md', sideColor(rs))); mid.setAttribute('role', 'img'); mid.setAttribute('aria-label', 'raiding');
            const right = el('div', 'cc-side cc-right'), w = why(), box = el('span', 'cc-tile cc-gap' + (w ? (whyTone() === 'primary' ? ' cc-open' : ' cc-warn') : ''));
            box.style.width = box.style.height = '32px';
            if (w) { box.setAttribute('role', 'img'); box.setAttribute('aria-label', w); box.append(K.ic(w === 'FLEET AWAY' ? 'fleet-tile' : 'cmd-post', 'md', whyTone() === 'primary' ? 'accent-primary' : 'text-warning')); }
            /* The side is its owner (the title already names the planet). */
            put(right, K.L(plain(K.up(ownerName(card.owner) || name())), sideTone(side())), put(el('div', 'cc-tiles'), tile(32), w ? box : null));
            const band = bandRow(left, mid, right); band.classList.add('cc-faceoff');
            fitDown(band, ['cc-faceoff-small', 'cc-faceoff-bare'], () => [left, right].some(x => tallerThan(x.firstChild, 1)));
            out.push(band);
          }
          if (raided) { const t = eta(), who = raider(); out.push(alertLine(raidWord() + (t != null ? '\u00a0·\u00a0PROOF\u00a0IN\u00a0' + clock(t) : ''), ours() ? 'primary' : 'destructive', 'raid')); }
          const w = why();
          out.push(props(w ? res(w === 'FLEET AWAY' ? 'fleet-tile' : 'cmd-post', w, whyTone(), 'open because') : null,
            card.ore_text ? res('alpha-ore', K.up(card.ore_text) + (raided ? ' ORE AT STAKE' : ' ORE'), null, 'ore') : null,
            /* (The shield and the slots move as one: "7 / 16" never stands alone on a line.) */
            put(el('span', 'cc-pair'), Number.isFinite(Number(card.shield)) ? res('planetary-shield', String(K.num(card.shield)), null, 'shield') : null,
              card.structs_text ? res('deploy', K.up(card.structs_text), null, 'structs') : null)));
          const acts = el('div', 'cc-actrow');
          put(acts, panel('link-out', 'OPEN', () => Shell.dossier(id), { said: 'Open ' + name() }),
            ctx.own() !== id ? panel('phone', 'ROOM', () => nav('#comms/object/' + encodeURIComponent(id)), { said: 'Room of ' + name() }) : null,
            pingsHere() ? panel('attention', 'PING', () => ctx.ping('status', id)) : null, rallyPanel(),
            put(el('div', 'cc-planwrap'), plan(watchPlan(), () => Shell.map(id), { icon: 'detected', key: 'watch' })));
          out.push(acts);
          return out;
        },
        menu: () => [['OPEN ' + K.up(name().split(' ' + id).join('')), () => Shell.dossier(id)]].concat(ctx.own() !== id ? [['ROOM', () => nav('#comms/object/' + encodeURIComponent(id))]] : [], pingsHere() ? [pingAbout(id)] : []),
        readings: () => (card.rows || []).map(r => ctx.reading(rowNamed(r))),
      };
    }
    function fleetSpec(card, readAt, key) {
      const id = card.id, owner = card.owner || {};
      const hullsE = () => want('hulls:' + id, 30000, () => S.fleetState(id));
      const name = () => (ctx.fleetSaid(id) || 'FLEET');
      const side = () => sideOfOwner(owner);
      const hulls = () => { const e = hullsE(), s = e.v && e.v.snapshot; return s ? (s.structs || []).filter(x => x && x.category === 'fleet' && x.owner === owner.id && !x.destroyed) : null; };
      const at = () => (card.location ? place(card.location) : '');
      const viewPlan = () => 'VIEW · ' + (at() || 'ON THE MAP');
      /* Where it is, by the planet's name: ON STATION AT ASHFALL, AWAY AT TALLOW; a planet with no name of its own by its
         owner's possessive and its noun (AWAY AT GRAHAM-EDWARDS'S PLANET); the id only while nothing is known. */
      const where = () => (card.away ? 'AWAY' : 'ON STATION') + (at() ? ' AT ' + at() : '');
      const read = () => res(card.away ? 'move' : 'fleet-tile', where(), card.away && side() === 'us' ? 'warning' : null, 'where');
      return {
        key, id, kind: 'fleet', cardKind: 'fleet', readAt: () => readAt,
        chip: () => ({ tile: glyph('fleet-tile', side(), 40, name()), name: name(), id, tone: side() === 'them' ? 'destructive' : null, them: side() === 'them', rule: ours0(side()), kind: 'FLEET', sub: [ownerName(owner)], subTone: sideTone(side()) || 'hint',
          read: [[where(), card.away && side() === 'us' ? 'warning' : null]], verb: verb(viewPlan(), () => Shell.map(id), { aria: 'VIEW ' + name() }) }),
        card: () => {
          const hs = hulls(), e = hullsE(), out = [];
          if (hs && hs.length) {
            const row = el('div', 'cc-hulls');
            for (const h of hs.slice(0, 6)) { const c = el('div', 'cc-hull'), i = K.L(K.structName(h.type_name || '', true) || h.id, 'hint'); i.title = h.id; c.title = K.structName(h.type_name || '') + ' · ' + h.id; put(c, still(h.type_name, h.ambit, side(), { n: h.health, m: h.max_health }, 40), i); if (!h.built) c.append(K.L('BUILDING', 'warning')); row.append(c); }
            out.push(row);
          } else if (!e.v && !e.err) out.push(K.loading('READING'));
          const cmd = hs ? hs.find(h => /command ship/i.test(h.type_name || '')) : null;
          out.push(props(cmd ? res('cmd-post', 'CMD SHIP ' + (cmd.online ? 'ONLINE' : 'OFFLINE'), cmd.online ? 'primary' : 'warning', 'command ship') : null, read(), hs ? res('deploy', hs.length + (hs.length === 1 ? ' HULL' : ' HULLS'), null, 'hulls') : null));
          const acts = el('div', 'cc-actrow');
          put(acts, panel('link-out', 'OPEN', () => Shell.dossier(id)), ctx.own() !== id ? panel('phone', 'ROOM', () => nav('#comms/object/' + encodeURIComponent(id)), { said: 'Room of ' + name() }) : null,
            pingsHere() ? panel('attention', 'PING', () => ctx.ping('status', id)) : null, put(el('div', 'cc-planwrap'), plan(viewPlan(), () => Shell.map(id), { icon: 'detected', key: 'view' })));
          out.push(acts);
          return out;
        },
        menu: () => [['OPEN ' + K.up(name()), () => Shell.dossier(id)]].concat(ctx.own() !== id ? [['ROOM', () => nav('#comms/object/' + encodeURIComponent(id))]] : [], pingsHere() ? [pingAbout(id)] : []),
        readings: () => (card.rows || []).map(r => ctx.reading(rowNamed(r))),
      };
    }
    function structSpec(card, readAt, key) {
      const id = card.id, type = card.type_name || card.title, ownerId = card.owner && typeof card.owner === 'object' ? card.owner.id : card.owner;
      const owner = card.owner_ref || (card.owner && typeof card.owner === 'object' ? card.owner : { id: ownerId });
      const side = () => sideOfOwner(owner);
      const hp = () => (Number(card.max_health) > 0 && card.health != null ? { n: card.health, m: card.max_health } : null);
      const read = () => (card.destroyed ? [['DESTROYED', 'destructive']] : [card.work_text ? [card.work_text] : card.online === false ? ['OFFLINE', 'warning'] : card.online ? ['ONLINE'] : null, card.ambit ? [K.up(card.ambit), 'hint'] : null]);
      const mapPlan = () => 'MAP · ' + place(card.planet_id);
      return {
        key, id, kind: 'struct', cardKind: 'struct', readAt: () => readAt,
        chip: () => ({ tile: still(type, card.ambit, side(), hp(), 40), name: K.structName(type), id, tone: side() === 'them' ? 'destructive' : null, them: side() === 'them', rule: ours0(side()), kind: 'STRUCT',
          sub: [ownerName(owner), card.ambit ? K.up(card.ambit) : ''].filter(Boolean), subTone: sideTone(side()) || 'hint', read: read(), verb: PLANET.test(card.planet_id || '') ? verb(mapPlan(), () => Shell.map(card.planet_id)) : verb('OPEN · ' + K.structName(type), () => Shell.dossier(id)) }),
        card: () => {
          const h = hp(), acts = el('div', 'cc-actrow');
          put(acts, panel('link-out', 'OPEN', () => Shell.dossier(id)), pingsHere() ? panel('attention', 'PING', () => ctx.ping('status', id)) : null,
            PLANET.test(card.planet_id || '') ? put(el('div', 'cc-planwrap'), plan(mapPlan(), () => Shell.map(card.planet_id), { icon: 'planet', key: 'map', mod: 'secondary' })) : null);
          return [bandRow(put(el('div', 'cc-col cc-grow'), lv('HEALTH', h ? K.health(h.n, h.m) : card.health != null ? String(card.health) : '—'), lv('WORK', K.up(card.work_text || '—'), card.destroyed ? 'destructive' : null),
            card.ambit ? lv('AMBIT', K.up(card.ambit)) : null, PLANET.test(card.planet_id || '') ? lv('AT', place(card.planet_id)) : null)), acts];
        },
        menu: () => [['OPEN ' + K.structName(type), () => Shell.dossier(id)]].concat(PLANET.test(card.planet_id || '') ? [['WATCH PLANET', () => Shell.map(card.planet_id)]] : [], pingsHere() ? [pingAbout(id)] : []),
        readings: () => (card.rows || []).map(r => ctx.reading(rowNamed(r))),
      };
    }
    function playerSpec(card, readAt, key) {
      const id = card.id, name = () => K.up(ctx.refTitle(card, id));
      const side = () => sideOfPlayer(id, card.guild_id, (/^\[([^\]]+)\]/.exec(card.subtitle || '') || [])[1]);
      const short = (card.rows || []).some(r => r && /short of power/i.test(String(r.state || '')));
      const g = () => grudge(id);
      const tag = () => (ctx.masked(id) ? '' : ctx.guildOf(card));
      function read() {
        const gr = g();
        if (gr && Number(gr.attacks) > 0) return [['ATTACKED YOU ' + K.num(gr.attacks) + (Number(gr.attacks) === 1 ? '\u00a0TIME' : '\u00a0TIMES'), 'destructive']];
        const p = ctx.presence(id);
        if (p === 'here') return [['ONLINE', 'primary']];
        if (short) return [['SHORT OF POWER', 'warning']];
        return tag() ? [[tag()]] : p === 'away' ? [['AWAY', 'warning']] : [];
      }
      const dm = () => nav('#comms/dm/' + encodeURIComponent(id));
      return {
        key, id, kind: 'player', cardKind: 'player', readAt: () => readAt,
        chip: () => ({ tile: face(ctx, id, card.pfp_attrs, side(), 40, name()), name: name(), id: ctx.idText(id) && name() !== id ? id : '', tone: side() === 'them' ? 'destructive' : null, them: side() === 'them', rule: ours0(side()), kind: 'PLAYER',
          sub: [tag(), side() === 'them' ? 'RIVAL' : side() === 'mate' ? 'GUILD' : side() === 'us' ? 'YOU' : ''].filter(Boolean), read: read(),
          verb: id !== me() ? verb('MESSAGE ' + name(), dm) : null }),
        card: () => {
          const gr = g(), p = ctx.presence(id), rows = el('div', 'cc-col');
          /* What the grudge counts: attacks on you and your replicants the defence saw (shots too, not only raids). */
          const hs = side() === 'them' && PLANET.test(card.planet_id || '') ? want('snap:' + card.planet_id, 20000, () => S.raidState(card.planet_id)).v : null, hsnap = hs && hs.snapshot;
          /* Their home is open (Command Ship down or fleet away): our opening, in teal. */
          const homeOpen = !!hsnap && hsnap.owner_defenses_secure === false;
          const homeNode = PLANET.test(card.planet_id || '') ? placeWithId(card.planet_id) : null;
          /* (Its own word: the game's raidable, a Command Ship down or the fleet away; OPEN beside OPEN verbs said nothing.) */
          if (homeNode && homeOpen) homeNode.append(K.L('RAIDABLE'));
          put(rows, gr && Number(gr.attacks) > 0 ? lv('ATTACKS ON YOU', K.num(gr.attacks) + (gr.first_seen_ms ? ' · SINCE ' + K.ago(gr.first_seen_ms) : ''), 'destructive') : null,
            p ? lv('NOW', p === 'here' ? 'ONLINE' : p === 'away' ? 'AWAY' : 'OFFLINE', p === 'here' ? 'primary' : null) : null,
            homeNode ? lv('HOME', homeNode) : null,
            short ? lv('ENERGY', 'SHORT OF POWER', 'warning') : null);
          const acts = el('div', 'cc-actrow'), status = el('div', 'cc-status');
          const run = f => () => Promise.resolve().then(f).catch(e => fill(status, K.failed(e)));
          if (id !== me()) {
            put(acts, panel('phone', 'MESSAGE', dm, { said: 'Message ' + name() }),
              short ? panel('unpowered', 'ADD POWER', run(() => ctx.es.addPower(id, ctx.nameOf(card.title, id))), { key: 'add-power' }) : null,
              panel('send-alpha', 'SEND ALPHA', run(() => ctx.es.send(id, ctx.nameOf(card.title, id))), { key: 'send' }));
            /* INVITE when they are in no guild of yours (one read). */
            const inv = want('profile:' + id, 120000, () => S.playerProfile(id)), pr = inv.v && ((inv.v.entity && inv.v.entity.Player) || inv.v.player);
            if (pr && side() !== 'them' && /^0-\d{1,9}$/.test(acct().guild_id || '') && pr.guildId !== acct().guild_id) acts.append(panel('guild', 'INVITE', run(() => ctx.es.invite(id, ctx.nameOf(card.title, id))), { key: 'invite' }));
            put(acts, PLANET.test(card.planet_id || '') ? put(el('div', 'cc-planwrap'), plan('MAP · ' + place(card.planet_id), () => Shell.map(card.planet_id), { icon: 'planet', key: 'map', mod: 'secondary' })) : null);
          }
          return [rows, acts, status];
        },
        keepOpen: false,
        menu: () => [['OPEN ' + name(), () => Shell.dossier(id)]].concat(id !== me() ? [['MESSAGE', dm]] : [], PLANET.test(card.planet_id || '') ? [['WATCH PLANET', () => Shell.map(card.planet_id)]] : [], pingsHere() ? [pingAbout(id)] : []),
        readings: () => (card.rows || []).map(r => ctx.reading(rowNamed(r))),
      };
    }
    function guildSpec(card, readAt, key) {
      const id = card.id, st = card.stats || {}, name = () => K.up(card.title || id);
      const l = () => lists(), side = () => (acct().guild_id === id ? 'mate' : l() && (l().rival_guilds || []).some(r => (r && (r.guild_id || r)) === id) ? 'them' : '');
      return {
        key, id, kind: 'guild', cardKind: 'guild', readAt: () => readAt,
        chip: () => ({ tile: glyph('guild', side(), 40, name()), name: name(), id, tone: side() === 'them' ? 'destructive' : null, them: side() === 'them', rule: ours0(side()), kind: 'GUILD',
          sub: [card.tag ? '[' + card.tag + ']' : '', side() === 'them' ? 'RIVAL' : side() === 'mate' ? 'YOURS' : ''], read: [card.tag ? ['[' + card.tag + ']'] : null, st.members_text ? [st.members_text + ' MEMBERS'] : null, side() === 'them' ? ['RIVAL', 'destructive'] : null], verb: verb('OPEN · ' + name(), () => Shell.dossier(id)) }),
        card: () => {
          const acts = el('div', 'cc-actrow');
          put(acts, card.site && S.openUrl ? panel('link-out', 'SITE', () => S.openUrl(card.site)) : null, put(el('div', 'cc-planwrap'), plan('OPEN · ' + name(), () => Shell.dossier(id), { icon: 'guild', key: 'open', mod: 'secondary' })));
          return [props(st.members_text ? res('member', st.members_text, null, 'members') : null, st.planets_text ? res('planet', st.planets_text + ' PLANETS', null, 'planets') : null,
            st.alpha_text ? res('alpha-matter', K.alphaText(st.alpha_text), null, 'alpha') : null, st.capacity_text ? res('energy', st.capacity_text, null, 'power') : null), acts];
        },
        menu: () => [['OPEN ' + name(), () => Shell.dossier(id)]].concat(pingsHere() ? [pingAbout(id)] : []),
        readings: () => (card.rows || []).map(r => ctx.reading(rowNamed(r))),
      };
    }
    function plainSpec(card, readAt, key) {
      const id = card.id, name = () => K.up(ctx.refTitle(card, id));
      const icon = String(card.icon || 'icon-unknown').replace(/^icon-/, '');
      /* (A station's subtitle only describes its kind — "Power distribution" — and is not said under the kind word.) */
      const read = card.kind === 'substation' ? (card.load_text ? [[K.up(card.load_text) + ' OF ' + K.up(card.capacity_text || '—')]] : []) : card.subtitle && !ctx.hidden() ? [[rowNamed({ value: card.subtitle }).value, 'hint']] : [];
      return {
        key, id, kind: card.kind || 'object', live: false, readAt: () => readAt,
        chip: () => ({ tile: glyph(icon, '', 40, name()), name: name(), id, kind: K.up(card.kind || KIND[typeOf(id)] || ''), read, verb: verb('OPEN · ' + name(), () => Shell.dossier(id)) }),
        menu: () => [['OPEN ' + name(), () => Shell.dossier(id)]].concat(pingsHere() ? [pingAbout(id)] : []),
        readings: () => (card.rows || []).map(r => ctx.reading(rowNamed(r))),
      };
    }

    /* ── An offer (a provider): the chip prices the plan; the card is the rent form; once rented, the rental ── */
    function offerSpec(card, readAt, key) {
      const id = card.id, p = card.provider || {}, owner = card.owner || {};
      const int = v => (Number.isSafeInteger(v) && v >= 0 ? v : null), TERMS = ['rate_amount', 'capacity_min', 'capacity_max', 'duration_min', 'duration_max'];
      const sound = TERMS.every(k => int(p[k]) != null) && !!p.rate_denom && p.capacity_min <= p.capacity_max && p.duration_min <= p.duration_max;
      const open = card.policy ? card.policy === 'openMarket' && p.open !== false : !!p.open;
      const state = open ? ['OPEN', 'default'] : card.policy === 'guildMarket' ? ['GUILD ONLY', 'warning'] : ['CLOSED', 'warning'];
      const micro = /^u/.test(p.rate_denom || '');
      const f = FORM.get(key) || { watts: Math.ceil((p.capacity_min || 0) / 1000), dur: p.duration_min, land: null };
      FORM.set(key, f);
      const EM = () => window.EnergyMath;
      const mw = () => (Number.isSafeInteger(f.watts) && f.watts > 0 ? f.watts * 1000 : null);
      const fits = () => mw() != null && mw() >= p.capacity_min && mw() <= p.capacity_max && Number.isSafeInteger(f.dur) && f.dur >= p.duration_min && f.dur <= p.duration_max;
      const cost = () => { if (!fits()) return null; try { return EM() && typeof EM().cost === 'function' ? BigInt(EM().cost(mw(), f.dur, p.rate_amount)) : BigInt(p.rate_amount) * BigInt(mw()) * BigInt(f.dur); } catch (e) { return null; } };
      const coinText = c => (c == null ? '—' : p.rate_denom === 'ualpha' ? K.gramsWord(c, { exact: true })
        : (micro ? c / 1000000n : c).toLocaleString('en-US') + (micro && c % 1000000n ? '.' + String(c % 1000000n).padStart(6, '0').replace(/0+$/, '') : '') + ' ' + K.up(p.denom_label || p.rate_denom || ''));
      const coin = (c, tone) => (p.rate_denom === 'ualpha' && c != null ? K.grams(c, tone, { exact: true }) : K.L(coinText(c), tone));
      /* The rate as players say it: per kW per block (base units per mW per block × 1,000,000 mW / 1,000,000 base). */
      const rate = () => (int(p.rate_amount) == null ? '—' : p.rate_denom === 'ualpha' ? K.alphaWord(p.rate_amount) + ' / KW / BLOCK' : K.num(p.rate_amount) + ' ' + K.up(p.denom_label || p.rate_denom) + ' / KW / BLOCK');
      const who = () => ownerName(owner) || 'OFFER';
      /* Whether the seller has a name anywhere (the card's, the conversation's book, their own card; a masked one is
         said as PLAYER N, a name too). */
      const named = () => !!owner.id && (!!(ctx.masked && ctx.masked(owner.id)) || !!(owner.name && owner.name !== owner.id) || !!personName(owner.id));
      const side = () => sideOfOwner(owner);
      const mineOffer = () => owner.id && (owner.id === me() || owner.id === acct().player_id);
      const other = () => ctx.directTo();
      /* Where it lands: the station you are joined to first, then the ones you own; never the seller's (R10E). */
      const groundE = () => want('ground:' + id, 30000, async () => {
        const seller = STATION.test(p.substation_id || '') ? p.substation_id : await Promise.resolve().then(() => (S.energyMarket ? S.energyMarket() : null)).catch(() => null)
          .then(m => { const o = m && Array.isArray(m.providers) ? m.providers.find(x => x && x.id === id) : null, sid = o && o.provider && o.provider.substation_id; return STATION.test(sid || '') ? sid : null; });
        const [e, rows] = await Promise.all([S.energy(), EM() && typeof EM().landing === 'function' ? EM().landing(seller).then(r => r.map(s => s.id)) : S.energySubstations().catch(() => null).then(subs => ((subs && subs.substations) || []).filter(s => !s.closing).map(s => ({ id: s.id, owner: s.owner })))]);
        const joined = (e.substation && e.substation.id) || null, more = rows.map(s => (typeof s === 'string' ? s : s.owner === e.player_id ? s.id : null));
        return { e, joined, seller, all: [joined].concat(more).filter((x, n, list) => STATION.test(x || '') && x !== seller && list.indexOf(x) === n) };
      });
      const ground = () => { const g = groundE(); return g.v || null; };
      const rentalE = () => { const g = ground(), pid = g && g.e && g.e.player_id; return pid && S.energyAgreements ? want('rental:' + id + ':' + pid, 30000, () => S.energyAgreements(pid, true)) : null; };
      const rental = () => { const r = rentalE(), pid = ground() && ground().e.player_id; return r && r.v ? ((r.v.bought || []).find(x => x && x.provider_id === id && x.active && (!x.owner || x.owner === pid) && /^11-\d{1,9}$/.test(x.id || '')) || null) : null; };
      const termsE = a => want('terms:' + a.id, 60000, () => S.agreementTerms(a.id));
      const land = () => { const g = ground(); if (!g || !g.all.length) return null; if (!g.all.includes(f.land)) f.land = g.all[0]; return f.land; };
      const secs = () => { const g = ground(); return (g && Number(g.e.block_secs)) || BLOCK_SECS; };
      /* The plan, one string for the chip's verb and the card's button: RENT 250W · 250g over 1 H · INTO <STATION>. */
      const planText = () => 'RENT ' + (mw() != null ? watts(mw()) : '—') + ' · ' + coinText(cost()) + ' · ' + lasts(f.dur, secs()) + (land() ? ' · INTO ' + place(land()) : '');
      const range = (a, b) => a + ' TO ' + b;
      const shortBy = () => { const g = ground(), total = cost(); return !!g && total != null && p.rate_denom === 'ualpha' && Number.isFinite(Number(g.e.wallet_g)) && Number(total) > Number(g.e.wallet_g) * 1e6; };
      /* RENT: the figures are set in its ticket (capacity in watts, blocks, where it lands), priced as they are typed; the
         rent and the connect sign there. Every act signs in place, in whichever window draws the card. */
      function rentTicket(status) {
        const g = ground(), mine = g && g.e && g.e.player_id;
        if (!g || !mine) return;
        const sx = Number(g.e.block_secs) || 0, lastsN = K.L(''), totalN = K.L(''), haveN = el('span'), whereN = el('span'), wrong = el('span');
        const capF = K.input('Capacity in watts', '', String(f.watts), v => { f.watts = Math.round(Number(String(v).replace(/,/g, ''))); paint(); });
        const blkF = K.input('Blocks', '', String(f.dur), v => { f.dur = Math.round(Number(String(v).replace(/,/g, ''))); paint(); });
        for (const x of [capF, blkF]) { x.style.minWidth = '0'; x.field.style.minWidth = '0'; x.field.style.width = '100%'; x.field.style.boxSizing = 'border-box'; }
        const capRow = put(el('span', 'cc-unitfield'), capF, K.L('W', 'hint'));
        function paintWhere() {
          const all = g.all, at = land();
          if (!all.length) return void fill(whereN, K.L(g.seller && g.joined === g.seller ? 'NOWHERE BUT ' + g.seller : 'NOT CONNECTED', 'destructive'));
          if (all.length === 1) return void fill(whereN, K.L(place(all[0]), 'primary'));
          const pick = K.chips(...all.slice(0, 6).map(x => K.chip(place(x) + (x === g.joined ? ' · JOINED' : ''), x === at, () => { f.land = x; paint(); })));
          pick.dataset.landing = '1'; pick.classList.add('cc-landing');
          fill(whereN, pick);
        }
        function paint() {
          const total = cost(), short = total != null && p.rate_denom === 'ualpha' && Number.isFinite(Number(g.e.wallet_g)) && Number(total) > Number(g.e.wallet_g) * 1e6;
          lastsN.textContent = Number.isSafeInteger(f.dur) && f.dur > 0 ? lasts(f.dur, sx || BLOCK_SECS) : '—';
          fill(totalN, coin(total, 'primary'));
          /* Not enough Alpha is our own trouble: the warning colour, never the rivals' red. */
          fill(haveN, short ? K.alpha(Number(g.e.wallet_g), 'warning') : null);
          fill(wrong, fits() ? null : K.L('POWER ' + range(watts(p.capacity_min), watts(p.capacity_max)) + ' · BLOCKS ' + range(p.duration_min.toLocaleString('en-US'), p.duration_max.toLocaleString('en-US')), 'warning'));
          paintWhere();
        }
        paint();
        Shell.ticket({ title: 'Rent power', verb: 'RENT', w: 340,
          rows: [['PROVIDER', id], owner.id ? ['FROM', ownerName(owner)] : null, ['CAPACITY', capRow], ['BLOCKS', blkF], ['', wrong], ['LASTS', lastsN], ['LANDS ON', whereN], ['TOTAL', totalN], ['YOU HAVE', haveN],
            ['SIGNS', 'TWICE: RENT, THEN CONNECT']],
          sign: async () => {
            const capacity = mw(), duration = f.dur, onto = land();
            if (!fits()) throw Error('Name a capacity of ' + range(watts(p.capacity_min), watts(p.capacity_max)) + ' and ' + range(p.duration_min, p.duration_max) + ' blocks.');
            if (!onto) throw Error('No station to land it on.');
            if (onto === g.seller) throw Error('Cannot land on ' + onto + ', the seller\'s station (source_destination_match). Pick another station.');
            const r = await S.rentEnergy(Object.assign({ player: mine, substation: onto, provider: id, capacity, duration, terms: Object.fromEntries(TERMS.concat('rate_denom').map(k => [k, p[k]])) }, onto === g.joined ? {} : { landing: onto }), ctx.alive);
            return { message: r.note || 'RENTED' + (r.agreement_id ? ' · ' + r.agreement_id : '') };
          },
        }).then(done => { if (done && ctx.alive()) { if (status) fill(status, K.tight(K.ic('success', 'sm', 'accent-primary'), K.L('RENTED', 'primary'), K.sp(), K.link('AGREEMENTS', () => nav('#energy/offers')))); drop('rental'); bump(); } });
      }
      const letRent = () => { const o = other(); if (!(mineOffer() && card.policy === 'guildMarket' && o && o !== owner.id)) return null; const n = ctx.nameOf((card0(o) || {}).title || (ctx.room() && ctx.room().name) || o, o); return { id: o, name: n }; };
      const letPlan = lr => 'ALLOW ' + K.up(lr.name) + ' TO RENT · GUILD ONLY STAYS';
      const extendPlan = a => { const t = termsE(a).v, c = t ? ctx.es.cost(t, 1000) : null; return 'EXTEND · +' + lasts(1000) + ' · ' + (c == null ? '—' : ctx.es.coin(c, t.denom)); };
      function chip() {
        const a = rental(), lr = letRent();
        let v = null, read = [[rate()]];
        if (a) { read = [['FROM ' + who()], [watts(a.capacity)], ['ENDS IN ' + lasts(a.blocks_remaining), Number(a.blocks_remaining) * BLOCK_SECS < 3600 ? 'warning' : 'primary']]; v = verb(extendPlan(a), () => extend(a), { aria: 'EXTEND RENTAL ' + a.id, key: 'extend' }); }
        else if (lr) { v = verb(letPlan(lr), () => ctx.es.letRent(id, lr.id, lr.name)); v.dataset.letRent = lr.id; }
        /* Your own offer: its state, not a rent (you do not rent from yourself): said on the reading line. */
        else if (mineOffer()) { /* (no verb) */ }
        /* One press: the RENT ticket, its figures at the offer's least (or the last set here); it waits for where the
           power lands to be read. */
        else if (open && sound) {
          /* What a rent costs, on the chip: 250W · 250g (the rate is the opened card's). */
          read = [[mw() != null ? watts(mw()) : '—'], [coinText(cost())]];
          v = verb(planText(), () => rentTicket(null), { n: 2, key: 'rent' });
          if (!ground()) K.disable(v, true);
          /* More than you hold: the verb is shut and says why (in its name), instead of opening a ticket that fails… */
          else if (shortBy()) { K.disable(v, true); const have = 'YOU HAVE ' + K.alphaWord(ground().e.wallet_g), why = verbOf(planText(), 2) + ' · ' + have; v.title = why; v.setAttribute('aria-label', why); v.dataset.short = '1';
            /* …and says it on the chip, in our own-trouble yellow, not only on a hover title. */
            read.push([have, 'warning', { shortWhy: '1' }]); }
        }
        else if (owner.id && owner.id !== me()) v = verb('MESSAGE ' + who(), () => nav('#comms/dm/' + encodeURIComponent(owner.id)));
        if (!open || mineOffer()) read.push([state[0], state[1] === 'warning' ? 'warning' : 'hint']);
        const station = ground() && ground().joined ? place(ground().joined) : '';
        /* chat r3 E3: a seller with no name (the chain holds none: 1-170 never set one) is not "1-170'S OFFER" — two
           ids read as one number. The offer is named OFFER 10-1 and its reading says whose: BY 1-170 · 1W · … */
        const nameless = !a && !mineOffer() && !!owner.id && !named();
        if (nameless) read.unshift(['BY ' + who()]);
        return { tile: glyph(a ? 'transfers' : 'unpowered', side(), 40, 'Offer ' + id), name: a ? 'RENTAL ' + a.id : nameless ? 'OFFER' : who() + "'S OFFER", id: a ? '' : id, tone: side() === 'them' ? 'destructive' : null,
          them: side() === 'them', rule: a ? 'ours' : ours0(side()), sub: a ? [station ? 'INTO ' + station : ''] : [nameless ? 'BY ' + who() : ownerName(owner)], read, verb: v };
      }
      function extend(a) { return Promise.resolve(ctx.es.renew(a.id, a, p.duration_max)).then(done => { if (done && ctx.alive()) { drop('rental'); drop('terms'); bump(); } }); }
      let u0 = null;
      function rentedCard(a) {
        const g = ground(), total = Number(a.end_block) - Number(a.start_block), left = Number(a.blocks_remaining) || 0;
        const status = el('div', 'cc-status'), acts = el('div', 'cc-actrow');
        const again = f2 => Promise.resolve().then(f2).then(done => { if (done && ctx.alive()) { drop('rental'); drop('terms'); bump(); } });
        put(acts, panel('energy', 'SET POWER', () => again(() => ctx.es.setPower(a.id, a, p.duration_min)), { key: 'set-power' }), panel('close', 'END', () => again(() => ctx.es.end(a.id, a)), { key: 'end' }),
          panel('link-out', 'AGREEMENT', () => nav('#energy/offers/' + encodeURIComponent(a.id))),
          put(el('div', 'cc-planwrap'), plan(extendPlan(a), () => extend(a), { icon: 'in-progress', key: 'extend' })));
        const station = g && g.joined ? place(g.joined) : '—';
        const band = put(el('div', 'cc-col cc-grow'), K.tight(K.L(who(), 'hint'), K.ic('chevron-right', 'sm', 'text-hint'), K.L(station, 'primary'), K.sp(), K.L(watts(a.capacity) + ' ARRIVED', 'primary')),
          K.tight(K.L('ENDS IN', 'hint'), K.sp(), K.L(lasts(left), left * BLOCK_SECS < 3600 ? 'warning' : null)), total > 0 ? K.bar(Math.round(left / total * 100)) : null);
        return [bandRow(face(ctx, owner.id, owner.pfp_attrs, side(), 40, who()), band), props(res('transfers', 'RENTAL ' + a.id + ' · FOR YOU', null, 'rental')), acts, status];
      }
      /* The offer: the seller's face with what they can give, for how long, at what rate; where it lands; the plan. */
      function offerCard() {
        const status = el('div', 'cc-status'), out = [];
        const span = p.duration_min != null ? range(lasts(p.duration_min, secs()), lasts(p.duration_max, secs())) : '—';
        out.push(bandRow(face(ctx, owner.id, owner.pfp_attrs, side(), 48, who()), put(el('div', 'cc-col cc-grow'),
          lv('CAN GIVE', p.capacity_min != null ? range(watts(p.capacity_min), watts(p.capacity_max)) : '—'), lv('TERM', span), lv('RATE', rate()))));
        const acts = el('div', 'cc-actrow');
        put(acts, panel('link-out', 'MARKET', () => nav('#energy/market/' + encodeURIComponent(id))), panel('transfers', 'AGREEMENTS', () => nav('#energy/offers')),
          owner.id && owner.id !== me() ? panel('phone', 'MESSAGE', () => nav('#comms/dm/' + encodeURIComponent(owner.id)), { said: 'Message ' + who() }) : null);
        if (!open || !sound) {
          out.push(props(res(null, K.B(state[0], state[1]))));
          const lr = letRent();
          if (lr) { out.push(K.kv('WHO MAY RENT', 'GUILD ONLY', 'warning')); put(acts, put(el('div', 'cc-planwrap'), (b => { b.dataset.letRent = lr.id; return b; })(plan(letPlan(lr), () => ctx.es.letRent(id, lr.id, lr.name), { key: 'let-rent', icon: 'key' })))); }
          out.push(acts);
          return out;
        }
        const ge = groundE(), g = ge.v;
        out.push(props(g ? res('transfers', land() ? 'INTO ' + place(land()) : g.seller && g.joined === g.seller ? 'NOWHERE BUT ' + g.seller : 'NOT CONNECTED', land() ? null : 'destructive', 'lands on') : ge.err ? null : res('transfers', 'READING', 'hint', 'lands on')));
        if (!g && ge.err) out.push(K.failed(say(ge.err), () => { drop('ground:' + id); bump(); }, true));
        if (!mineOffer()) {
          const b = plan(planText(), () => rentTicket(status), { icon: 'transfers', key: 'rent', n: 2, off: !g || cost() == null || shortBy() });
          if (shortBy()) { const why = 'YOU HAVE ' + K.alphaWord(g.e.wallet_g); b.title = why; out.push(props(res('alpha-matter', why, 'warning', 'you have'))); }
          put(acts, put(el('div', 'cc-planwrap'), b));
        } else out.push(props(res(null, K.B(state[0], state[1]))));
        out.push(acts, status);
        return out;
      }
      const spec = {
        key, id, kind: 'offer', cardKind: 'deal', readAt: () => readAt,
        chip: u => { u0 = u; return chip(); },
        card: u => { u0 = u; const a = rental(); if (a) { u.node.dataset.rental = a.id; return rentedCard(a); } delete u.node.dataset.rental; return offerCard(); },
        menu: () => { const a = rental(); return (a ? [['SET POWER', () => ctx.es.setPower(a.id, a, p.duration_min)], ['END', () => ctx.es.end(a.id, a), 'destructive'], ['AGREEMENT', () => nav('#energy/offers/' + encodeURIComponent(a.id))]] : [])
          .concat([['MARKET', () => nav('#energy/market/' + encodeURIComponent(id))], ['AGREEMENTS', () => nav('#energy/offers')]], owner.id && owner.id !== me() ? [['MESSAGE ' + who(), () => nav('#comms/dm/' + encodeURIComponent(owner.id))]] : [], pingsHere() ? [pingAbout(id)] : []); },
        readings: () => (card.rows || []).map(r => ctx.reading(rowNamed(r))),
      };
      /* An open offer reads where its power would land (and whether it is already yours) as soon as it is drawn. */
      if (open && sound) { groundE(); }
      return spec;
    }

    function specOf(card, readAt, key) {
      switch (card.kind) {
        case 'planet': return planetSpec(card, readAt, key);
        case 'fleet': return fleetSpec(card, readAt, key);
        case 'struct': return structSpec(card, readAt, key);
        case 'player': return playerSpec(card, readAt, key);
        case 'guild': return guildSpec(card, readAt, key);
        case 'provider': return offerSpec(card, readAt, key);
        default: return plainSpec(card, readAt, key);
      }
    }
    function objectUnit(card, readAt, key) {
      const k = (key || '') + '|' + card.id, spec = specOf(card, readAt, k);
      /* A chip reads its card from the hub each time it paints, so a re-read card shows at once. */
      const fresh = () => { const r = ctx.ref(card.id); return (r && r.card) || card; };
      const live0 = spec.chip, card1 = spec.card;
      spec.chip = u => { const c = fresh(); if (c !== card) { const s2 = specOf(c, (ctx.ref(card.id) || {}).at || readAt, k); return s2.chip(u); } return live0(u); };
      if (card1) spec.card = u => { const c = fresh(); if (c !== card) { const s2 = specOf(c, (ctx.ref(card.id) || {}).at || readAt, k); return s2.card ? s2.card(u) : []; } return card1(u); };
      return unit(ctx, spec);
    }

    /* ── What a message carries ── */
    const PINGS = {
      raid_warning: ['raid', 'RAID WARNING', 'destructive', 'red'], need_power: ['unpowered', 'NEED POWER', 'warning', 'warn'], cluster_call: ['computer', 'CLUSTER CALL', 'primary', 'ours'],
      target: ['smart-weapon', 'TARGET', null, null], status: ['success', 'STATUS', null, null],
    };
    function pingUnit(m) {
      /* Its subject: the one it names, else (a STATUS ping names up to four, in refs) the first of those, "+N" for the rest. */
      const p = m.ping, def = PINGS[p.kind] || PINGS.status, key = m.event_id + '|ping', refs = (p.refs || []).filter(r => r && r.id);
      const sid = (p.subject && p.subject.id) || (refs[0] && refs[0].id) || '', more = p.subject && p.subject.id ? 0 : Math.max(0, refs.length - 1);
      const sub = () => { if (PLANET.test(sid || '') || STATION.test(sid || '')) return place(sid); const c = sid && card0(sid); return c ? K.up(ctx.refTitle(c, sid)) : sid || ''; };
      /* A station's need opens that station; a planet or fleet is watched; the rest open their page. */
      const act = () => (sid && /^(2|9)-/.test(sid) ? ['WATCH', () => Shell.map(sid)] : STATION.test(sid || '') ? ['OPEN', () => (Shell.open ? Shell.open(sid) : Shell.dossier(sid))] : p.kind === 'need_power' ? ['OPEN', () => nav('#energy')] : p.kind === 'cluster_call' ? ['OPEN', () => nav('#cluster/cluster')] : sid ? ['OPEN', () => Shell.dossier(sid)] : null);
      const from = m.player_id || ((/^@(1-\d{1,9}):/.exec(String(m.sender || '')) || [])[1]) || '';
      return unit(ctx, {
        key, kind: 'ping', cardKind: 'ping', live: false,
        /* A call-out, louder than an object's row (cc-call): the kind's colour as a wide rule (raid red, power yellow,
           Cluster teal; a target or a status plain), the kind word large as its name, the subject as its reading, and
           under them the note in the pinger's own words (a stranger's, as text). One verb. */
        chip: () => { const a = act(), raided = sid && (card0(sid) || {}).raided, note = p.note ? K.T(p.note) : null;
          if (note) note.classList.add('cc-note');
          return { tile: glyph(def[0], def[2] === 'destructive' ? 'them' : '', 40, def[1]), name: def[1], tone: def[2], rule: def[3], call: true, sub: [sid ? sub() : '', more ? '+' + more : '', PLAYER.test(from) ? 'FROM ' + K.up(ctx.whoOf(m)) : ''],
            read: sid ? [[KIND[typeOf(sid)] || 'OBJECT', 'hint'], [sub()], more ? ['+' + more, 'hint'] : null, raided ? ['RAIDED', 'destructive'] : null] : [], note, verb: a ? verb(a[0] + (sid ? ' · ' + sub() : ''), a[1]) : null }; },
        card: () => {
          const out = [];
          if (p.note) { const n = K.T(p.note); n.classList.add('cc-note'); out.push(n); }
          for (const r of p.refs || []) { const c = card0(r.id); out.push(K.tight(K.L(K.up(r.kind), 'hint'), K.L(K.up(c ? ctx.refTitle(c, r.id) : r.id)), K.sp(), K.link('OPEN', () => Shell.dossier(r.id)))); }
          for (const r of p.comparison || []) out.push(K.kv(K.up((personName(r.player_id) ? saidAs('', r.player_id) : ctx.idText(r.player_id) || ctx.nameOf('', r.player_id)) + (r.order_name ? ' · ' + r.order_name : '')), K.up(r.outcome || '—')));
          const a = act();
          if (a) out.push(put(el('div', 'cc-actrow'), put(el('div', 'cc-planwrap'), plan(a[0] + (sid ? ' · ' + sub() : ''), a[1], { icon: a[0] === 'WATCH' ? 'detected' : 'link-out', mod: a[0] === 'WATCH' ? 'primary' : 'secondary' }))));
          return out;
        },
        menu: () => (sid ? [['OPEN ' + sub(), () => Shell.dossier(sid)]] : []).concat(PLAYER.test(from) && from !== me() ? [['MESSAGE ' + K.up(ctx.whoOf(m)), () => nav('#comms/dm/' + encodeURIComponent(from))]] : [], pingsHere() && sid ? [pingAbout(sid)] : []),
      });
    }
    /* A rally: the member's own plan (Needs you computes it), who holds the slot, who answered. */
    function rallyUnit(m, side) {
      const f = m.ping, raid = f.raid || {}, planet = raid.planet, home = f.home, key = m.event_id + '|rally' + (side ? '|side' : ''), guild = String(ctx.guild || '').split('#')[0];
      const needsE = () => want('needs', 15000, () => S.needsYou());
      const cmdE = () => (/^0-\d{1,9}$/.test(guild) ? want('cmd:' + guild, 15000, () => S.guildCommand(guild)) : null);
      const raceE = () => (PLANET.test(planet || '') ? want('race:' + planet, 20000, () => S.raidRace(planet)) : null);
      const row = () => { const e = needsE(); return e.v && Array.isArray(e.v.rows) ? e.v.rows.find(r => r && r.key === 'rally:' + m.event_id) || null : null; };
      const rally = () => { const e = cmdE(); return e && e.v && Array.isArray(e.v.rallies) ? e.v.rallies.find(r => r && r.event_id === m.event_id) || null : null; };
      const cmd = () => { const e = cmdE(); return (e && e.v) || null; };
      const pname = () => place(planet || '');
      const hname = () => (PLANET.test(home || '') ? place(home) : '');
      const attacker = () => { const c = raid.attacker && card0(raid.attacker); return raid.attacker ? K.up(ctx.nameOf(c ? c.title : raid.attacker, raid.attacker)) : ''; };
      const claim = () => { const r = rally(); return r && r.claim ? r.claim : null; };
      const taken = () => { const c = claim(); if (!c) return null; return c.player === me() || c.player === acct().player_id ? 'YOURS · YOU HOLD THE SLOT' : 'TAKEN BY ' + K.up(saidAs(c.name, c.player)); };
      const total = () => { const r = rally(); return r && r.tally && Number.isFinite(Number(r.tally.total)) ? Number(r.tally.total) : null; };
      const mine = key2 => { const r = rally(); return !!r && (Array.isArray(r.my_answers) ? r.my_answers.includes(key2) : r.mine === key2); };
      const status = el('div', 'cc-status');
      /* As the account Guild command reads as (a founder's guild posts through that account's own session). */
      const rplan = (r, c) => ({ guildId: guild, operator: c.me.player, sessionKey: c.signs_as ? c.session_key : null, eventId: r.event_id, roomId: r.room_id, frame: r.rally });
      function answer(answerKey, label) {
        const r = rally(), c = cmd();
        if (!r || !c || !c.me) return Shell.ticket({ title: 'ANSWER THE RALLY', rows: [], refused: 'RALLY NOT READ YET' });
        return Shell.ticket({ title: 'ANSWER THE RALLY', verb: 'ANSWER', w: 340,
          rows: [['ABOUT', pname()], attacker() ? ['RAIDED BY', attacker(), 'destructive'] : null, ['ANSWER', label, 'primary'], ['SIGNS', 'NOTHING · A GUILD MESSAGE']],
          sign: async () => { const x = await (S.answerRallyAs ? S.answerRallyAs(Object.assign(rplan(r, c), { answer: answerKey, on: true })) : S.updateRally(Object.assign(rplan(r, c), { action: 'answer', answer: answerKey, on: true }))); if (!x || x.ok !== true) throw Error('Rally acknowledgement unavailable.'); return { message: 'ANSWER RECORDED' }; },
        }).then(done => { if (done && ctx.alive()) { drop('cmd'); drop('needs'); bump(); } });
      }
      function claimIt(release) {
        const r = rally(), c = cmd();
        if (!r || !c || !c.me) return Shell.ticket({ title: 'CLAIM THE TARGET', rows: [], refused: 'RALLY NOT READ YET' });
        return Shell.ticket({ title: release ? 'RELEASE THE TARGET' : 'CLAIM THE TARGET', verb: release ? 'RELEASE' : 'CLAIM', w: 340,
          rows: [['TARGET', hname() || '—', release ? 'warning' : 'primary'], attacker() ? ['THEIR FLEET', 'AWAY ON ' + pname(), 'primary'] : null, release ? null : ['YOUR HOME', 'OPENS WHILE YOUR FLEET IS AWAY', 'warning'], ['SIGNS', 'NOTHING · A GUILD MESSAGE']],
          sign: async () => { const x = await (S.claimRaidAs ? S.claimRaidAs(Object.assign(rplan(r, c), { release: !!release })) : S.updateRally(Object.assign(rplan(r, c), { action: 'claim', release: !!release }))); if (!x || x.ok !== true) throw Error('Rally acknowledgement unavailable.'); return { message: release ? 'CLAIM RELEASED' : 'TARGET CLAIMED' }; },
        }).then(done => { if (done && ctx.alive()) { drop('cmd'); drop('needs'); bump(); } });
      }
      /* The plan: Needs you's own words when it has a row for this rally; else what the rally lets anyone do (watch). */
      function thePlan() {
        const r = row(), a = r && r.plan && r.plan.act, c0 = claim(), mineSlot = !!c0 && (c0.player === me() || c0.player === acct().player_id);
        /* Yours: the slot is held, now the raid itself (the Console's raid ticket on their home). RELEASE is a panel. */
        if (mineSlot && PLANET.test(home || '')) return { label: 'RAID ' + hname() + ' · YOUR FLEET MOVES · YOUR HOME OPENS', chip: true, run: () => raidOn(home), icon: 'raid', key: 'raid' };
        /* The claim says its target first, as the game says it: RAID <THEIR HOME> · CLAIMS THE SLOT · YOUR HOME OPENS
           (Needs you's own words, its "Raid <raider> · <home>" said by the home's name). The chip's verb is the first part. */
        const mk = o => Object.assign(o, { chip: !o.done });
        if (a === 'rally_claim') { const parts = said(r.plan.label).split(' · '); return mk({ label: ['RAID ' + (hname() || parts[1] || 'THEIR HOME')].concat(parts.slice(2)).join(' · '), run: () => claimIt(false), icon: 'raid', key: 'claim' }); }
        /* In sync, your Cluster takes the hash ask by itself (rally_rows says so): the state, not a button. */
        if (a === 'rally_answer') return mk({ label: r.plan.label, run: () => answer(':contributing:', 'CONTRIBUTING'), icon: 'computer', key: 'contribute', done: mine(':contributing:') || cluster() === 'IN SYNC', state: cluster() === 'IN SYNC' ? 'IN SYNC · CONTRIBUTING' : 'CONTRIBUTING' });
        const c = claim();
        if (c && (c.player === me() || c.player === acct().player_id)) return mk({ label: 'RELEASE · ' + (hname() || 'THE TARGET') + ' · THE SLOT OPENS', run: () => claimIt(true), icon: 'raid', key: 'release', mod: 'secondary' });
        /* (r3 M15) No plan read for you: a rally that asks for help is ANSWERED (contributing — a guild message, nothing
           signed); WATCH stays in its menu. Only a rally that asks nothing of you leads with WATCH. */
        const asks = Array.isArray(f.asks) ? f.asks : [];
        if (asks.includes('contribute') && !m.self) return mk({ label: 'ANSWER · CONTRIBUTING', run: () => answer(':contributing:', 'CONTRIBUTING'), icon: 'computer', key: 'answer', done: mine(':contributing:'), state: 'CONTRIBUTING' });
        return mk({ label: 'WATCH · ' + pname(), run: () => Shell.map(planet), icon: 'detected', key: 'watch' });
      }
      /* What the rally asks, said first: RAID <their home> in red (its RAID verb acts on that home, not on the planet the
         rally defends), then who answered, or who holds the slot. */
      function read() {
        const t = taken(), n = total(), pl = thePlan();
        return [PLANET.test(home || '') ? ['RAID ' + hname(), 'destructive'] : null, t ? [t, 'primary'] : n != null ? [n + ' ANSWERED', 'primary'] : null, pl.done ? [pl.state || 'CONTRIBUTING', 'primary'] : null];
      }
      /* The rally is for the planet under raid: by its own name, else its owner's (RALLY · LORRAINE-HAMILTON). */
      const forWhom = () => { const n = place(planet || ''); const own = raid.member ? K.up(saidAs('', raid.member)) : ''; return /'S PLANET$/.test(n) && own && !PLAYER.test(own) ? own : n; };
      const doors = () => { const r = row(), d = r && r.plan && r.plan.args && Array.isArray(r.plan.args.doors) ? r.plan.args.doors : []; return d; };
      /* The side row (r3 B2/H1): named by the planet it defends alone; RALLY leads its reading; your own raid on their
         home (m.yourRaid) is said there instead of a row of its own. */
      const sideRead = () => { const t = taken(), n = total(), pl = WIN ? {} : thePlan();
        if (WIN) return [['RALLY', 'primary'], m.yourRaid && PLANET.test(home || '') ? ['YOUR RAID ON ' + hname(), 'primary'] : PLANET.test(home || '') ? ['COUNTER-RAID ON ' + hname(), 'destructive'] : null, t ? [t, 'primary'] : n != null ? [n + ' ANSWERED', 'hint'] : null];
        return [['RALLY', 'primary'], m.yourRaid && PLANET.test(home || '') ? ['YOUR RAID ON ' + hname(), 'primary'] : PLANET.test(home || '') ? ['RAID ' + hname(), 'destructive'] : null, t ? [t, 'primary'] : n != null ? [n + ' ANSWERED', 'hint'] : null, pl.done ? [pl.state || 'CONTRIBUTING', 'primary'] : null]; };
      return unit(ctx, {
        key, kind: 'rally', cardKind: 'ping', event: m.event_id, side,
        chip: () => { const pl = thePlan();
          /* The rally is our guild's: its tile in our tone; the raid it answers is red in its alert. */
          return { tile: glyph('raid', 'mate', 40, 'Rally'), name: 'RALLY · ' + forWhom(), door: 'RALLY · ' + pname(), rule: 'ours', sub: ['CALLED BY ' + K.up(ctx.whoOf(m))] /* (who raids is the alert's: said once) */,
            /* (C · Focus, the window's NOW: one way to answer — SEE RALLY, the sheet in the log.) */
            read: read(), verb: WIN && side && ctx.seeRally ? verb('SEE RALLY', () => ctx.seeRally(m), { key: 'see-rally', full: true, aria: 'See the rally to defend ' + pname() }) : pl.chip ? verb(pl.label, pl.run, { key: pl.key }) : null, sideName: forWhom(), sideRead: side ? sideRead() : null }; },
        card: () => {
          const r = rally(), out = [], faces = el('div', 'cc-faces');
          const names = r && r.tally && Array.isArray(r.tally.keys) ? [...new Set(r.tally.keys.filter(k => k && k.key !== ':cant:').flatMap(k => k.names || []))] : [];
          for (const n of names.slice(0, 14)) { const fo = ctx.faceOf(n); const s = el('span', 'cc-facebox'); s.append(ctx.pp(fo && fo.pid, fo && fo.attrs, 20)); s.title = K.up(n); s.setAttribute('aria-label', K.up(n)); faces.append(s); }
          if (names.length) out.push(faces);
          const t = taken(), n = total();
          out.push(K.tight(n != null ? K.L(n + ' ANSWERED', 'primary') : null, K.sp(), home ? K.L(hname() + ' SLOT', 'hint') : null, home ? K.L(t ? (claim() && (claim().player === me()) ? 'YOURS' : 'TAKEN') : 'OPEN', 'primary') : null));
          const re = raceE(), rv = re && re.v && !re.err ? re.v : null, est = rv && Number.isFinite(Number(rv.est_seconds_at_their_rate)) && rv.est_seconds_at_their_rate != null ? Number(rv.est_seconds_at_their_rate) : null;
          out.push(alertLine((attacker() ? attacker() + ' RAIDING ' : 'RAID ON ') + pname() + (est != null ? '\u00a0·\u00a0PROOF\u00a0IN\u00a0' + clock(est) : ''), 'destructive', 'raid'));
          if (t) out.push(props(res('raid', t, 'primary', 'raid')));
          if (f.note) out.push(K.T(f.note));
          const pl = thePlan(), acts = el('div', 'cc-actrow');
          const held = !!claim() && (claim().player === me() || claim().player === acct().player_id);
          if (held) acts.append(panel('raid', 'RELEASE', () => claimIt(true), { key: 'release', said: 'Release ' + hname() }));
          for (const d of doors()) {
            if (held && d.act === 'rally_answer' && d.answer === ':cant:') continue;
            if (d.act === 'map') acts.append(panel('detected', 'WATCH', () => Shell.map(d.planet || planet), { key: 'watch' }));
            else if (d.act === 'rally_answer' && d.answer === ':contributing:' && pl.key !== 'contribute') acts.append(panel('computer', 'CONTRIBUTE', () => answer(':contributing:', 'CONTRIBUTING'), { key: 'contribute', on: mine(':contributing:'), off: !!d.dim && !claim(), why: d.dim }));
            else if (d.act === 'rally_answer' && d.answer === ':cant:') acts.append(panel('blocked', "CAN'T", () => answer(':cant:', "CAN'T"), { key: 'cant', on: !!d.pressed }));
          }
          if (pl.key !== 'watch' && !doors().some(d => d.act === 'map')) acts.append(panel('detected', 'WATCH', () => Shell.map(planet), { key: 'watch' }));
          /* In sync, the answer still counts in the guild's tally: CONTRIBUTE stays as a panel. */
          if (pl.done && pl.state && pl.key === 'contribute' && !mine(':contributing:')) acts.append(panel('computer', 'CONTRIBUTE', () => answer(':contributing:', 'CONTRIBUTING'), { key: 'contribute' }));
          put(acts, put(el('div', 'cc-planwrap'), pl.done ? put(el('div', 'cc-col'), K.B(pl.state || 'CONTRIBUTING', 'solid')) : plan(pl.label, pl.run, { icon: pl.icon, key: pl.key, mod: pl.mod })));
          out.push(acts, status);
          return out;
        },
        menu: () => [['WATCH ' + pname(), () => Shell.map(planet)], ['OPEN ' + pname(), () => Shell.dossier(planet)]].concat(home ? [['OPEN ' + hname(), () => Shell.dossier(home)]] : [], side && ctx.goEvent && m.room_id ? [['THE RALLY IN ITS ROOM', () => ctx.goEvent(m.room_id, m.event_id)]] : [], [['GUILD COMMAND', () => nav('#guild')]]),
      });
    }
    /* A Cluster call: the proof, whether it still runs, CONTRIBUTE — and once you are in, the state replaces the button. */
    function workUnit(m, side) {
      const w = m.work, key = m.event_id + '|work' + (side ? '|side' : ''), room = ctx.room();
      const stE = () => want('work:' + w.object + ':' + w.task + ':' + w.block_start, 20000, () => S.workStatus(w));
      const st = FORM.get(key) || { joined: '', err: '' };
      FORM.set(key, st);
      const runs = () => { const e = stE(); if (!e.v && !e.err) return null; if (e.err || !e.v || !e.v.known) return 'unknown'; return e.v.live && Number(e.v.current) === Number(w.block_start) ? 'open' : 'moved'; };
      const inSync = () => cluster() === 'IN SYNC';
      /* What the proof is for: a fleet by whose it is, a struct by its type, then the id. */
      /* The object's card: the room's, else asked for once (a call whose message names no id has none in the room). */
      const objCard = () => { const c0 = card0(w.object); if (c0 || !w.object) return c0; const e = want('ref:' + w.object, 600000, () => S.objectSummaries([w.object])); const c = e.v && ((e.v.refs || []).find(x => x && x.id === w.object) || null); if (c && ctx.store) ctx.store(c.id, c); return c; };
      /* The object's name alone (its id goes on a piece of its own). */
      const objOnly = () => { const c = objCard(); if (!c) return ''; if (c.kind === 'fleet') return K.up(ctx.fleetSaid(w.object) || 'FLEET'); if (c.kind === 'struct') return K.structName(c.type_name || c.title); return K.up(ctx.refTitle(c, w.object)); };
      const objName = () => { const c = objCard(); if (!c) return w.object; if (c.kind === 'fleet') return K.up(ctx.fleetSaid(w.object) || 'FLEET') + ' ' + w.object; if (c.kind === 'struct') return K.structName(c.type_name || c.title) + ' ' + w.object; return K.up(ctx.refTitle(c, w.object)); };
      const target = () => { if (!w.target) return ''; const c = card0(w.target); return c ? K.up(ctx.refTitle(c, w.target)) : place(w.target); };
      async function go() {
        st.err = ''; st.busy = true; bump();
        try { const r = await S.acceptWork(ctx.guild, room.room_id, m.event_id, w); st.joined = r && r.already ? 'ALREADY CONTRIBUTING' : 'CONTRIBUTING'; }
        catch (e) { st.err = say(e); }
        st.busy = false;
        for (const u of byKey(key)) u.paint(true);
      }
      /* The call's state in words beside what it is (a bordered OPEN beside verbs that also say OPEN read as one more button). */
      const badge = () => { const r = runs(); return r == null ? null : r === 'open' ? K.L('OPEN CALL', 'hint') : r === 'moved' ? K.L('MOVED ON', 'warning') : K.L('UNKNOWN', 'hint'); };
      /* CONTRIBUTING only while the proof runs: a call that moved on is not being hashed. Your own call asks the others. */
      const state = () => (m.self ? 'YOUR CALL' : runs() !== 'open' ? (st.joined && runs() == null ? st.joined : '') : st.joined ? st.joined : inSync() ? 'IN SYNC · CONTRIBUTING' : '');
      /* Whose proof it is, then where: HASHES LORRAINE-HAMILTON'S FLEET'S RAID PROOF ON KORRIN II. */
      const owner = () => { const c = objCard(); return c && c.kind === 'fleet' ? K.up(ctx.fleetSaid(w.object) || 'FLEET ' + w.object) : objName(); };
      const workPlan = () => 'CONTRIBUTE · HASHES ' + owner() + "'S " + K.up(w.task) + ' PROOF' + (target() ? ' ON ' + target() : '');
      return unit(ctx, {
        key, kind: 'work', cardKind: 'work', side,
        chip: () => {
          const s = state(), r = runs(), v = s ? null : verb(workPlan(), go, { key: 'contribute' });
          if (v && (r === 'moved' || st.busy)) { K.disable(v, true); if (r === 'moved') { v.title = 'CONTRIBUTE · THE PROOF MOVED ON'; v.setAttribute('aria-label', v.title); } }
          /* One reading line: the proof and where (the planet's name whole), then the call's state in words — and once
             you are in, your state (YOUR CALL, CONTRIBUTING) in its place, in teal. */
          const what = K.L(K.up(w.task) + ' PROOF');
          if (target()) what.append(' ON ', el('span', 'cc-place', target()));
          const b = badge(), state0 = b && (!s || r === 'moved') ? [b.textContent, r === 'moved' ? 'warning' : 'hint'] : null;
          /* (Your own call is named so: YOUR CLUSTER CALL — its state is not said again on the reading.) */
          const c = { tile: glyph('computer', 'mate', 40, 'Cluster call'), name: m.self ? 'YOUR CLUSTER CALL' : 'CLUSTER CALL', rule: 'ours', sub: [K.up(w.task) + ' PROOF', objOnly() || target(), objCard() ? w.object : ''].filter(Boolean),
            read: [what, target() ? null : [objOnly()], m.self ? null : state0, s && !m.self ? [s, 'primary'] : null], verb: v };
          if (st.err) c.note = K.L(K.up(st.err).slice(0, 80), 'destructive');
          return c;
        },
        card: () => {
          /* (The proof and whose it is are the card's sub-line: not said twice.) */
          const cs = cluster(), s = state(), out = [props(w.target ? res('planet', target(), null, 'target') : null, badge(), cs && !m.self ? res('computer', cs, cs === 'IN SYNC' ? 'primary' : cs === 'BEHIND' ? 'warning' : null, 'cluster') : null)];
          if (st.err) out.push(K.failed(st.err));
          const acts = el('div', 'cc-actrow');
          put(acts, panel('link-out', 'CLUSTER', () => nav('#cluster/cluster')),
            put(el('div', 'cc-planwrap'), s ? put(el('div', 'cc-col cc-state'), K.L(s, 'primary')) : plan(workPlan(), go, { icon: 'computer', key: 'contribute', off: runs() === 'moved' || st.busy })));
          out.push(acts);
          return out;
        },
        menu: () => [['THE CLUSTER', () => nav('#cluster/cluster')], ['OPEN ' + objName(), () => Shell.dossier(w.object)]].concat(w.target ? [['WATCH ' + target(), () => Shell.map(w.target)]] : []),
      });
    }
    /* The battle's sides and, once it is stale, how long ago it was posted: "9 V 9 · 71 DAYS AGO" (reading pieces). */
    function simRead(f, oldTs) {
      const sides = Array.isArray(f.units) ? f.units.join(' V ') : '';
      const days = oldTs ? Math.floor((Date.now() - oldTs) / 86400000) : 0, age = oldTs ? (days >= 1 ? days + (days === 1 ? ' DAY AGO' : ' DAYS AGO') : K.agoWords(oldTs)) : '';
      return [sides ? [sides] : null, age ? [age, 'hint'] : null];
    }
    /* A battle: its state as Sim lists it (W3), OPEN reads it and offers the roles. */
    function simUnit(m) {
      const f = m.sim, key = m.event_id + '|sim', room = ctx.room(), out0 = f.outcome;
      const age = Date.now() - Number(m.ts), old = f.kind !== 'result' && Number.isFinite(age) && age > SIM_STALE_MS;
      const stateOf = f.kind === 'result' ? ['RESULT', 'default', 'result'] : old ? ['STALE', 'default', 'stale'] : f.kind === 'invite' ? (age <= SIM_FRESH_MS ? ['LIVE', 'warning', 'live'] : ['INVITE', 'default', 'invite']) : ['SIMULATION', 'warning', 'challenge'];
      const st = FORM.get(key) || { view: null, err: '', busy: false, opened: '' };
      FORM.set(key, st);
      const labels = { practice: 'PRACTICE', guest: 'JOIN', watch: 'WATCH' };
      async function read() {
        st.busy = true; st.err = ''; OPEN.add(key); repaint();
        try { st.view = await S.simulation(ctx.guild, room.room_id, m.thread_root || m.event_id); } catch (e) { st.err = say(e); }
        st.busy = false; repaint();
      }
      const repaint = () => { for (const u of byKey(key)) u.toggle(OPEN.has(key)); };
      async function role(r, btn) {
        K.disable(btn, true);
        try { await S.openSimulation(st.view, r, ctx.alive); st.opened = 'SIMULATOR OPENED'; } catch (e) { st.err = say(e); }
        repaint();
      }
      /* A stale battle does not lead with OPEN (W3): it is still there to VIEW. */
      const openPlan = () => (old ? 'VIEW' : 'OPEN') + ' · ' + K.up(f.name || 'BATTLE');
      const openBtn = () => { const b = verb(openPlan(), read, { key: 'open' }); if (st.busy) K.disable(b, true); return b; };
      const from = m.player_id || ((/^@(1-\d{1,9}):/.exec(String(m.sender || '')) || [])[1]) || '';
      /* chat r3 B3: a result leads with how it went, in the side's colour (the poster's run: WON teal and LOST our
         trouble's yellow when the poster is you or yours, a rival's win red), then the haul (the time, the ships lost: 1 OF 9 LOST). */
      const told = () => {
        if (f.kind !== 'result' || !out0 || !out0.verdict) return null;
        const v = String(out0.verdict), won = v === 'Victory', word = won ? 'WON' : v === 'Draw' ? 'DRAW' : v === 'Forfeit' || out0.forfeit === true ? 'FORFEIT' : 'LOST';
        if (PLAYER.test(from) && !card0(from) && !asked.has(from)) { asked.add(from); ctx.refsFor([from]).then(n => { if (n) bump(); }).catch(() => {}); }
        const sd = m.self ? 'us' : sideOfPlayer(from, (card0(from) || {}).guild_id, (/^\[([^\]]+)\]/.exec((card0(from) || {}).subtitle || '') || [])[1] || m.sender_tag || ''), ours = sd === 'us' || sd === 'mate';
        const tone = word === 'DRAW' ? null : ours ? (won ? 'primary' : 'warning') : sd === 'them' && won ? 'destructive' : null;
        return { word, tone, haul: [out0.time ? [String(out0.time)] : null, Number.isFinite(Number(out0.lost)) ? [K.num(out0.lost) + (Number(out0.fielded) > 0 ? ' OF ' + K.num(out0.fielded) : '') + ' LOST'] : null].filter(Boolean) };
      };
      const node = unit(ctx, {
        key, kind: 'sim', cardKind: 'sim', live: false,
        /* Its state as Sim lists it, a word on the reading line: LIVE in our trouble's yellow (a lobby to answer), STALE
           and the rest plain. */
        chip: () => { const t = told();
          return { tile: glyph('smart-weapon', '', 40, 'Battle'), name: f.name || 'BATTLE', kind: t ? null : 'BATTLE', rule: t && t.tone ? { primary: 'ours', warning: 'warn', destructive: 'red' }[t.tone] : null,
            sub: t ? [K.L(t.word, t.tone)].concat(t.haul.map(h => h[0]), [K.up(f.difficulty || '—')]) : [f.kind === 'result' ? 'RESULT' : f.kind === 'invite' ? 'INVITE' : 'CHALLENGE', K.up(f.difficulty || '—')],
            read: t ? [[t.word, t.tone, { state: stateOf[2], outcome: t.word }]].concat(t.haul) : simRead(f, old ? Number(m.ts) : 0).concat([[stateOf[0], stateOf[1] === 'warning' ? 'warning' : 'hint', { state: stateOf[2] }]]), verb: st.view ? null : openBtn() }; },
        card: () => {
          /* (The rules are said once, on the head's sub-line: CHALLENGE · HARD.) */
          const out = [props(Array.isArray(f.units) ? res('smart-weapon', f.units.join(' V '), null, 'units') : null)];
          if (out0) out.push(K.kv(K.up(out0.verdict || 'RESULT'), K.up((out0.time || '—') + ' · LOST ' + K.num(out0.lost)), out0.winner === 'player' ? 'primary' : 'destructive'));
          const v = st.view, acts = el('div', 'cc-actrow');
          if (st.busy) out.push(K.loading('READING'));
          if (v) {
            const roles = window.ConsoleSimulationRoles ? window.ConsoleSimulationRoles(v) : [], best = (v.ladder || [])[0];
            if (v.live && v.live.state) out.push(K.kv('MATCH', K.up(v.live.state)));
            if (best) out.push(K.kv('BEST', K.up(ctx.nameOf(best.name || best.sender, best.player_id, best.sender === v.me) + ' · ' + ((best.outcome && best.outcome.time) || '—'))));
            if (!roles.length) out.push(K.empty('NOT OPEN TO YOU'));
            for (const r of roles) { const b = verb(labels[r], () => role(r, b), { aria: labels[r] + ' ' + K.up(f.name || 'BATTLE') }); acts.append(b); }
          } else put(acts, put(el('div', 'cc-planwrap'), plan(openPlan(), read, { icon: 'smart-weapon', key: 'open', mod: old ? 'secondary' : 'primary', off: st.busy })));
          out.push(acts);
          if (st.opened) out.push(K.tight(K.ic('success', 'sm', 'accent-primary'), K.L(st.opened, 'primary')));
          if (st.err) out.push(K.failed(st.err));
          return out;
        },
        menu: () => [[openPlan().replace(' · ', ' '), read]].concat(PLAYER.test(from) && from !== me() ? [['MESSAGE ' + K.up(ctx.whoOf(m)), () => nav('#comms/dm/' + encodeURIComponent(from))]] : []),
      });
      node.dataset.sim = stateOf[2];
      return node;
    }
    /* G1: an ask for power: who, what they need, where it lands; ADD POWER where you may add it; ANSWERED once closed. */
    function askUnit(m, side) {
      const a = m.power_ask, key = m.event_id + '|ask' + (side ? '|side' : '');
      const answered = () => (ctx.msgs() || []).some(x => x.power_ask && x.power_ask.kind === 'done' && x.power_ask.ask === m.event_id);
      const stE = () => (!answered() && !m.self && S.powerAskState ? want('askstate', 20000, () => S.powerAskState()) : null);
      const mine = () => { const e = stE(); return e && e.v && Array.isArray(e.v.answerable) ? e.v.answerable.find(x => x && x.event_id === m.event_id) || null : null; };
      /* ADD POWER: Needs you's own prefilled ticket where needs.js is loaded, else the player card's (ES.addPower). */
      const add = () => { const x = mine(); if (!x) return null;
        if (!window.NeedsView || !window.NeedsView.addPower) return () => ctx.es.addPower(x.player_id, x.name || ctx.whoOf(m));
        return () => window.NeedsView.addPower({ kind: 'power_ask', subject: { kind: 'player', id: x.player_id, label: x.name || ctx.whoOf(m) }, since_ms: x.at_ms,
          plan: { label: 'Add power', act: 'feed_player', args: { player_id: x.player_id, substation_id: x.substation_id, need_mw: x.need_mw, short_mw: x.short_mw, add_mw: x.add_mw, ask_event: x.event_id } } }); };
      /* The side row (r3 M9): named by who asked, with their face; one number — how short they are (else what they
         need); ADD POWER. What they need in all, and the station, are on the verb's title and in the timeline's card. */
      const pid0 = PLAYER.test(a.player || '') ? a.player : (m.player_id || '');
      return unit(ctx, {
        key, kind: 'power_ask', cardKind: 'power_ask', side,
        chip: () => { const go = add(), v = !answered() && go ? (side ? verb('ADD POWER', go, { key: 'add-power', aria: 'ADD POWER · ' + watts(a.need_mw) + ' · ' + place(a.station) }) : verb('ADD POWER · ' + watts(a.need_mw) + ' · ' + place(a.station), go, { n: 2, key: 'add-power' })) : null;
          return { tile: glyph('unpowered', 'mate', 40, 'Asks for power'), name: 'ASKS FOR POWER', tone: 'warning', rule: 'warn', sub: [K.up(ctx.whoOf(m)), place(a.station)],
            read: [[K.up(ctx.whoOf(m))], ['NEEDS ' + watts(a.need_mw), 'primary'], Number(a.short_mw) > 0 ? ['SHORT BY ' + watts(a.short_mw), 'warning'] : null, answered() ? ['ANSWERED', 'primary'] : null],
            sideName: K.up(ctx.whoOf(m)), sideTile: side && pid0 ? face(ctx, pid0, null, 'mate', 40, K.up(ctx.whoOf(m))) : null,
            sideRead: side ? [['POWER', 'hint'], answered() ? ['ANSWERED', 'primary'] : Number(a.short_mw) > 0 ? ['SHORT ' + watts(a.short_mw), 'warning'] : ['NEEDS ' + watts(a.need_mw), 'primary']] : null,
            verb: v }; },
        card: () => {
          const go = add();
          return [K.kv('NEEDS', K.LN(K.watts(Number(a.need_mw)), 'primary')), Number(a.short_mw) > 0 ? K.kv('SHORT BY', K.LN(K.watts(Number(a.short_mw)), 'warning')) : null,
            K.kv('STATION', K.link(a.station, () => Shell.open(a.station))),
            put(el('div', 'cc-actrow'), panel('beacon', 'STATION', () => Shell.open(a.station)), put(el('div', 'cc-planwrap'), answered() ? K.B('ANSWERED') : go ? plan('ADD POWER · ' + watts(a.need_mw) + ' · ' + place(a.station), go, { icon: 'unpowered', key: 'add-power' }) : null))];
        },
        menu: () => [['STATION ' + place(a.station), () => Shell.open(a.station)]].concat(PLAYER.test(a.player || '') && a.player !== me() ? [['MESSAGE ' + K.up(ctx.whoOf(m)), () => nav('#comms/dm/' + encodeURIComponent(a.player))]] : []),
      });
    }

    /* ── Reporting (chat r3 B): a raid of yours that finished, turned into a card in the room ──
       The source is the app's raid list (S.raids → raid_view.rs mcp_raids: the galaxy's raid_status activity, the newest
       row per planet, its attacker and defender read from the chain, `our_side` from the roster). A finished raid is one
       of RAID_DONE (a void raid — the defender left — is no result). What is shared is the room's ordinary STATUS ping
       (structs.ping, matrix/ping.rs) naming the raid (a `raid` ref: the planet) and the raiding fleet: no prose, no
       outcome in the frame — every reader's chip looks the outcome up in its own raid list (raidShareUnit). */
    const raidsE = () => want('raids', 30000, () => (S.raids ? S.raids() : null));
    async function raidRows() { const e = raidsE(); if (e.p) await e.p; const v = memo.get('raids'); return v && v.v && Array.isArray(v.v.raids) ? v.v.raids : null; }
    const doneRow = r => !!r && PLANET.test(r.planet_id || '') && RAID_DONE.has(r.status) && Number(r.updated_ms) > 0;
    const resultKey = r => [r.planet_id, r.fleet_id || '', r.status, Math.round(Number(r.updated_ms))].join('|');
    /* Whose side a raid's player is on, from their card where it is read (asked once where it is not). */
    function pSide(pid) {
      if (!PLAYER.test(pid || '')) return '';
      const c = card0(pid);
      if (!c && !asked.has(pid)) { asked.add(pid); ctx.refsFor([pid]).then(n => { if (n) bump(); }).catch(() => {}); }
      return sideOfPlayer(pid, c && c.guild_id, c && (/^\[([^\]]+)\]/.exec(c.subtitle || '') || [])[1]);
    }
    /* How it went, said from our side where we were in it: WON (teal), LOST or WITHDREW (our trouble, yellow); a raid
       we were not in says who won (RAIDER WON), red when that is a rival. Our side: you, your guild, your roster. */
    function raidOutcome(r) {
      const end = K.raidEnd(r.status), sa = pSide(r.attacker), sd = pSide(r.defender);
      const oursA = sa === 'us' || sa === 'mate' || r.our_side === 'attacker' || r.our_side === 'both';
      const oursD = sd === 'us' || sd === 'mate' || r.our_side === 'defender' || r.our_side === 'both';
      if (oursA !== oursD) {
        if (r.status === 'attackerRetreated' && oursA) return { word: 'WITHDREW', tone: 'warning', ours: true };
        const weWon = (end.won === 'raider') === oursA;
        return { word: weWon ? 'WON' : 'LOST', tone: weWon ? 'primary' : 'warning', ours: true };
      }
      const winner = end.won === 'raider' ? sa : end.won === 'defender' ? sd : '';
      return { word: end.result, tone: !oursA && winner === 'them' ? 'destructive' : null, ours: oursA && oursD };
    }
    const toneRule = t => ({ primary: 'ours', warning: 'warn', destructive: 'red' }[t] || null);
    /* The haul: ore taken, in grams (seized_ore is grams of ore). */
    const haulOf = r => (r.status === 'raidSuccessful' && Number(r.seized_ore) > 0 ? K.alphaWord(Number(r.seized_ore)) + ' ORE' : '');
    const raidPlace = r => (r.planet_name && String(r.planet_name).trim() ? plain(K.up(r.planet_name)) : place(r.planet_id));
    const whoIs = pid => (!PLAYER.test(pid || '') ? '' : pid === me() || pid === acct().player_id ? 'YOU' : K.up(saidAs('', pid)));
    /* The planet's shield as the HUD draws it once the raid is over: breached when the raider won, secure otherwise. */
    const raidTile = (r, size) => shield(r.status === 'raidSuccessful' ? 'breached' : 'secure', pSide(r.defender) === 'them' ? 'them' : '', size || 40, 'Raid on ' + raidPlace(r));
    function resultOf(r) {
      const refs = [{ kind: 'raid', id: r.planet_id }].concat(FLEET.test(r.fleet_id || '') ? [{ kind: 'fleet', id: r.fleet_id }] : []);
      return { key: resultKey(r), kind: 'raid', planet: r.planet_id, fleet: r.fleet_id || null, status: r.status, at: Number(r.updated_ms),
        attacker: r.attacker || null, defender: r.defender || null, label: 'RAID ON ' + raidPlace(r), outcome: raidOutcome(r), haul: haulOf(r),
        frame: { kind: 'status', subject: null, refs, note: '' }, art: size => raidTile(r, size) };
    }
    /* Already in this room: a STATUS ping naming the same raid (and fleet), posted after it ended. */
    const sharedHere = res => (ctx.msgs() || []).some(x => {
      const refs = x && x.ping && x.ping.kind === 'status' && Array.isArray(x.ping.refs) ? x.ping.refs : null;
      if (!refs || !refs.some(f => f && f.kind === 'raid' && f.id === res.planet)) return false;
      const fl = refs.find(f => f && f.kind === 'fleet');
      return (!res.fleet || !fl || fl.id === res.fleet) && Number(x.ts) >= res.at - 60000;
    });
    const involvesMe = r => { const ids = [me(), acct().player_id].filter(Boolean); return ids.includes(r.attacker) || ids.includes(r.defender); };
    const finished = rows => rows.filter(doneRow).sort((a, b) => Number(b.updated_ms) - Number(a.updated_ms));
    /* report() → the strip's result: your raid (you raiding, or raided) that finished in the last hour, not shared in
       this room, not dismissed. report({latest: true}) → your latest finished raid (/report): yours, else your roster's. */
    async function report(opts) {
      opts = opts || {};
      const rows = await raidRows();
      if (!rows) return null;
      const done = finished(rows);
      if (opts.latest) { const r = done.find(involvesMe) || done.find(x => x.our_side && x.our_side !== 'none'); return r ? resultOf(r) : null; }
      const now = Date.now(), gone = dismissedSet();
      const r = done.find(x => involvesMe(x) && now - Number(x.updated_ms) <= REPORT_MS && !gone.has(resultKey(x)) && !sharedHere(resultOf(x)));
      return r ? resultOf(r) : null;
    }
    /* reportFor(query) → the latest finished raid naming that planet or player (/report <planet|player>): an id matches
       whole (never as a prefix: 1-195 is not 1-1950), a name whole, then as the start of one. */
    async function reportFor(query) {
      const q = String(query == null ? '' : query).trim().replace(/^@/, '');
      if (!q) return report({ latest: true });
      const rows = await raidRows();
      if (!rows) return null;
      const done = finished(rows), low = q.toLowerCase();
      if (ANY.test(q)) { const r = done.find(x => x.planet_id === q || x.attacker === q || x.defender === q || x.fleet_id === q); return r ? resultOf(r) : null; }
      const names = r => [r.planet_name, raidPlace(r), K.placeText(r.planet_id), personName(r.attacker), personName(r.defender)].filter(n => n && !ANY.test(String(n))).map(n => plain(String(n)).toLowerCase());
      const r = done.find(x => names(x).includes(low)) || done.find(x => names(x).some(n => n.startsWith(low)));
      return r ? resultOf(r) : null;
    }
    /* The shared raid in the room: RAID ON <PLANET> · WON · 1.2kg ORE, looked up in this reader's own raid list. */
    function raidShareUnit(m) {
      const p = m.ping, refs = (p.refs || []).filter(r => r && r.id), pid = (refs.find(r => r.kind === 'raid') || {}).id || '', fleet = (refs.find(r => r.kind === 'fleet') || {}).id || '';
      const key = m.event_id + '|report', ts = Number(m.ts) || Date.now(), from = m.player_id || ((/^@(1-\d{1,9}):/.exec(String(m.sender || '')) || [])[1]) || '';
      const found = () => { const e = raidsE(), rows = e.v && Array.isArray(e.v.raids) ? e.v.raids : null;
        return { reading: !rows && !!e.p, row: rows ? rows.find(r => doneRow(r) && r.planet_id === pid && (!fleet || r.fleet_id === fleet) && Number(r.updated_ms) <= ts + 600000) || null : null }; };
      const where = () => { const r = found().row; return r ? raidPlace(r) : place(pid); };
      const viewPlan = () => 'VIEW · ' + where();
      const poster = () => (PLAYER.test(from) && !m.self && from !== me() ? 'FROM ' + K.up(ctx.whoOf(m)) : '');
      return unit(ctx, {
        key, id: null, kind: 'report', cardKind: 'report', live: false,
        chip: () => { const f = found(), r = f.row, o = r && raidOutcome(r), haul = r ? haulOf(r) : '';
          return { tile: r ? raidTile(r, 40) : glyph('raid', '', 40, 'Raid'), name: 'RAID ON ' + where(), rule: o ? toneRule(o.tone) : null,
            sub: r ? [K.L(o.word, o.tone), haul, poster()].filter(Boolean) : [poster()],
            read: r ? [[o.word, o.tone, { outcome: o.word }], haul ? [haul] : null] : [[f.reading ? 'READING' : poster() || 'RAID', 'hint']],
            verb: verb(viewPlan(), () => Shell.map(pid), { aria: 'VIEW ' + where() }) }; },
        card: () => {
          const r = found().row, out = [];
          if (r) out.push(bandRow(put(el('div', 'cc-col cc-grow'), r.attacker ? lv('RAIDER', whoIs(r.attacker), sideTone(pSide(r.attacker))) : null, r.defender ? lv('DEFENDER', whoIs(r.defender), sideTone(pSide(r.defender))) : null,
            haulOf(r) ? lv('ORE TAKEN', haulOf(r)) : null, lv('ENDED', ago(Number(r.updated_ms)) + ' AGO'))));
          const acts = el('div', 'cc-actrow');
          put(acts, panel('link-out', 'OPEN', () => Shell.dossier(pid), { said: 'Open ' + where() }), panel('combat-log', 'AFTER ACTION', () => nav('#lab/history/raid/' + encodeURIComponent(pid)), { key: 'after' }),
            put(el('div', 'cc-planwrap'), plan(viewPlan(), () => Shell.map(pid), { icon: 'detected', key: 'view', mod: 'secondary' })));
          out.push(acts);
          return out;
        },
        menu: () => [['OPEN ' + where(), () => Shell.dossier(pid)], ['AFTER ACTION', () => nav('#lab/history/raid/' + encodeURIComponent(pid))]].concat(PLAYER.test(from) && from !== me() ? [['MESSAGE ' + K.up(ctx.whoOf(m)), () => nav('#comms/dm/' + encodeURIComponent(from))]] : []),
      });
    }
    const isRaidShare = m => !!(m && m.ping && m.ping.kind === 'status' && Array.isArray(m.ping.refs) && m.ping.refs.some(r => r && r.kind === 'raid' && PLANET.test(r.id || '')));

    /* ── The unfurl rules (approved 2026-09-29) ── */
    const idsIn = text => { const out = [], re = /(^|[^\w-])((?:10|11|[0-59])-\d{1,9})(?![\w-])/g; let x; while ((x = re.exec(String(text || '')))) { if (!out.includes(x[2])) out.push(x[2]); re.lastIndex = x.index + x[0].length; } return out; };
    const machine = m => !!(m && m.work && m.work.kind !== 'offer');
    const WINDOW_MS = 15 * 60000;
    /* What a message unfurls: each NEW object it names (not the room's own, not one named in the eight messages or
       fifteen minutes above), three at most; never for a machine line or a message whose frame is its card. */
    function unfurl(m) {
      if (!m || machine(m) || m.ping || m.invite || m.power_ask || m.sim) return [];
      const all = (ctx.msgs() || []).filter(x => x && !x.local && !machine(x)).sort((a, b) => a.ts - b.ts), i = all.indexOf(m), above = new Set();
      for (let j = i - 1, n = 0; j >= 0 && n < 8; j--, n++) { if (Math.abs(Number(m.ts) - Number(all[j].ts)) > WINDOW_MS) break; for (const id of idsIn(all[j].body)) above.add(id); }
      const own = ctx.own();
      return idsIn(m.body).filter(id => id !== own && !above.has(id) && card0(id)).slice(0, 3);
    }
    /* A message that is only ids, each of which unfurls, is said by its chips alone. (Until the conversation draws
       with chips(), below: then every id-only message is said by its rows.) */
    function bare(m) {
      if (chipsDrawn) return idOnly(m);
      const body = String((m && m.body) || '').trim();
      if (!body || !/^(?:(?:10|11|[0-59])-\d{1,9}[\s,;·]*)+$/.test(body)) return false;
      const ids = idsIn(body), drawn = unfurl(m);
      return ids.length > 0 && ids.length <= 3 && ids.every(id => drawn.includes(id));
    }

    /* ── Every id a row: an id-only message draws one row per id it names, in order — the object's chip where the app
       has its card, else the same row with what the app knows: the kind's art, KIND + id, NOT FOUND (read, no such
       object), READING (asked, not answered yet) or NO DETAIL (a kind the app reads no card for, or a read that failed).
       Three or more that cannot be drawn in one message are one row: "4 OBJECTS · NOT FOUND · 8-21 · 8-1 · 7-2 · 6-2".
       A message with words around its ids keeps them in its words and unfurls only what the app can draw (unfurl). ── */
    const ID_ANY = /(^|[^\w-])((?:1[01]|\d)-\d{1,9})(?![\w-])/g, ONLY_IDS = /^(?:(?:1[01]|\d)-\d{1,9}[\s,;\u00b7]*)+$/, ROWS_MAX = 8;
    const idsAny = text => { const out = []; let x; ID_ANY.lastIndex = 0; while ((x = ID_ANY.exec(String(text || '')))) { if (!out.includes(x[2])) out.push(x[2]); ID_ANY.lastIndex = x.index + x[0].length; } return out; };
    const idOnly = m => !!m && !machine(m) && !m.ping && !m.invite && !m.power_ask && !m.sim && m.kind !== 'emote' && ONLY_IDS.test(String(m.body || '').trim());
    const tried = new Set();
    let chipsDrawn = false;
    function statusOf(id) {
      const r = ctx.ref(id);
      if (r && r.card) return 'card';
      if (!HELD.has(typeOf(id))) return 'NO DETAIL';
      if (r) return 'NOT FOUND';
      return tried.has(id) ? 'NO DETAIL' : 'READING';
    }
    function missTile(ids) { const t = ids.length === 1 ? typeOf(ids[0]) : -1, s = frame(40, '', ids.length === 1 ? KIND[t] || 'Object' : 'Objects'); s.append(K.ic(KIND_ICON[t] || 'unknown', 'lg', 'text-hint')); s.classList.add('cc-miss'); return s; }
    /* One id the app cannot draw (yet). It takes its chip's place as soon as its card is read. */
    function missUnit(id, key) {
      const k = (key || '') + '|' + id;
      return unit(ctx, {
        key: k, id, kind: 'missing', live: false,
        swap: () => { const r = ctx.ref(id); return r && r.card ? objectUnit(r.card, r.at, key) : null; },
        chip: () => { const st = statusOf(id), t = typeOf(id);
          return { tile: missTile([id]), name: id, kind: KIND[t] || 'OBJECT', door: (KIND[t] || 'OBJECT') + ' ' + id, read: [[st === 'card' ? 'READING' : st, 'hint']], verb: verb('COPY · ' + id, () => copy(id), { n: 2, key: 'copy' }) }; },
        menu: () => [['COPY ID', () => copy(id)]],
      });
    }
    function missesUnit(ids, key, more) {
      const k = (key || '') + '|' + ids.join(',');
      return unit(ctx, {
        key: k, kind: 'missing', live: false,
        chip: () => { const found = ids.every(id => statusOf(id) === 'NOT FOUND');
          return { tile: missTile(ids), name: ids.length + (more ? ' MORE' : ' OBJECTS'), read: [more ? null : [found ? 'NOT FOUND' : 'NO DETAIL', 'hint']].concat(ids.map(id => [id, 'hint'])), verb: verb('COPY · ' + ids.join(' '), () => copy(ids.join(' ')), { n: 2, key: 'copy' }) }; },
        menu: () => [['COPY IDS', () => copy(ids.join(' '))]],
      });
    }
    /* The rows a message draws under its words: chips(m) → nodes. */
    function chips(m) {
      chipsDrawn = true;
      if (!idOnly(m)) return unfurl(m).map(id => { const r = ctx.ref(id); return objectUnit(r.card, r.at, m.event_id); });
      const ids = idsAny(m.body), shown = ids.slice(0, ROWS_MAX), over = ids.slice(ROWS_MAX);
      /* What is not read yet is asked for once (the conversation asks for the first three ids of a message only). */
      const ask = shown.filter(id => HELD.has(typeOf(id)) && !ctx.ref(id) && !tried.has(id) && !asked.has('ref:' + id));
      if (ask.length) { for (const id of ask) asked.add('ref:' + id); Promise.resolve().then(() => ctx.refsFor(ask)).catch(() => {}).then(() => { for (const id of ask) tried.add(id); bump(); }); }
      const out = [], gone = shown.filter(id => { const st = statusOf(id); return st === 'NOT FOUND' || st === 'NO DETAIL'; });
      const fold = gone.length >= 3;
      let folded = false;
      for (const id of shown) {
        const r = ctx.ref(id);
        if (r && r.card) out.push(objectUnit(r.card, r.at, m.event_id));
        else if (fold && gone.includes(id)) { if (!folded) { folded = true; out.push(missesUnit(gone, m.event_id)); } }
        else out.push(missUnit(id, m.event_id));
      }
      if (over.length) out.push(missesUnit(over, m.event_id, true));
      return out;
    }

    /* ── C · Focus (the Messages window): pieces drawn as the language draws them, live like a unit ──
       A small live piece: drawn by draw(u) into u.node, drawn again when what it reads lands (bump). */
    function mini(key, event, draw) {
      const node = el('div', 'cc-mini'), u = { node, ctx, key, event: event || null, id: null, born: Date.now() };
      /* (A ticking clock is filled in place by the shared ticker: its seconds never redraw the piece.) */
      const text = k => { const c = k.cloneNode(true); for (const x of c.querySelectorAll('[data-clock]')) x.remove(); return c.textContent; };
      u.paint = () => { const kids = draw(u); const sig = kids.map(k => text(k) + '#' + [...k.querySelectorAll('[aria-label],[aria-disabled],[data-state]')].map(n => (n.getAttribute('aria-label') || '') + (n.getAttribute('aria-disabled') || '') + (n.dataset.state || '')).join(',')).join('|'); if (sig === u.sig) return; u.sig = sig; fill(node, kids); };
      u.paint(); units.add(u); live.add(u); ticking(); if (event) hear();
      node.ccPaint = () => u.paint();
      return node;
    }
    const meName = () => K.up(ctx.nameOf(card0(me()) ? card0(me()).title : (acct().name || 'YOU'), me()));
    const tellOf = (kind, parts, text) => { if (ctx.tell) ctx.tell({ key: kind + ':' + text, kind, parts, text }); };
    /* G1 as a PLAY LINE: "LARCH IS SHORT 20W · 11:06 · ADD 20W" — the same answerable ask /power and PING NEED POWER
       post; ADD opens the same prefilled ticket as before, and once signed, TELL #ROOM is offered. */
    function askLine(m) {
      const a = m.power_ask, key = m.event_id + '|askline';
      const answered = () => (ctx.msgs() || []).some(x => x.power_ask && x.power_ask.kind === 'done' && x.power_ask.ask === m.event_id);
      const stE = () => (!answered() && !m.self && S.powerAskState ? want('askstate', 20000, () => S.powerAskState()) : null);
      const mine = () => { const e = stE(); return e && e.v && Array.isArray(e.v.answerable) ? e.v.answerable.find(x => x && x.event_id === m.event_id) || null : null; };
      const who = K.up(ctx.whoOf(m)), short = Number(a.short_mw) > 0, mw = short ? a.short_mw : a.need_mw, amount = watts(mw);
      const n = mini(key, m.event_id, () => {
        const x = mine(), done = answered();
        const go = !done && x ? () => {
          const t = !window.NeedsView || !window.NeedsView.addPower ? ctx.es.addPower(x.player_id, x.name || who)
            : window.NeedsView.addPower({ kind: 'power_ask', subject: { kind: 'player', id: x.player_id, label: x.name || who }, since_ms: x.at_ms,
              plan: { label: 'Add power', act: 'feed_player', args: { player_id: x.player_id, substation_id: x.substation_id, need_mw: x.need_mw, short_mw: x.short_mw, add_mw: x.add_mw, ask_event: x.event_id } } });
          Promise.resolve(t).then(ok => { if (ok && ctx.alive()) tellOf('covered', [[meName(), 'n', 'primary'], ['COVERED', 'v'], [who, 'o'], ['\u00b7 ' + amount, 't']], 'covered ' + who + ' · ' + amount); });
        } : null;
        const v = go ? K.link('ADD ' + amount, go) : null;
        if (v) { v.dataset.act = 'add-power'; v.setAttribute('aria-label', 'ADD POWER · ' + watts(a.need_mw) + ' · ' + place(a.station)); }
        const line = ctx.playLine(done ? 'covered' : 'power', [[who, 'n', m.self ? 'primary' : null], [short ? 'IS SHORT' : 'NEEDS', 'v'], [amount, 'o', done ? null : 'warning'], [done ? '\u00b7 ANSWERED' : '', 't'], [ctx.hhmm ? ctx.hhmm(m.ts) : '', 't']], v);
        line.dataset.event = m.event_id; line.dataset.ask = m.event_id;
        return [line];
      });
      n.classList.add('cc-mini-play');
      return n;
    }
    /* THE RALLY as a SIGN-UP SHEET (prior art: event RSVPs, raid sign-ups), under the rally message: what it is for, the
       raid it answers (named as everywhere), then one row per answer with the faces under it:
         COUNTER  the one slot — CLAIM (one light confirm, no modal), then it is yours and its verb is LAUNCH
         DEFEND   who defends (the game's own act says so: their DEFEND is the Raids page)
         HASH     who hashes the counter-raid's proof (JOIN answers at once: a guild message, nothing signed)
         WATCH    the raid on the map
       CAN'T at its foot; N ANSWERED. Read from Guild command's rally rows (guild_command.rs: tally keys, claim). */
    function rallySheet(m) {
      const f = m.ping, raid = f.raid || {}, planet = raid.planet, home = f.home, key = m.event_id + '|sheet', guild = String(ctx.guild || '').split('#')[0];
      const cmdE = () => (/^0-\d{1,9}$/.test(guild) ? want('cmd:' + guild, 15000, () => S.guildCommand(guild)) : null);
      const raceE = () => (PLANET.test(planet || '') ? want('race:' + planet, 20000, () => S.raidRace(planet)) : null);
      const rally = () => { const e = cmdE(); return e && e.v && Array.isArray(e.v.rallies) ? e.v.rallies.find(r => r && r.event_id === m.event_id) || null : null; };
      const cmd = () => { const e = cmdE(); return (e && e.v) || null; };
      /* (What is pending — a confirm open, a press in flight — is kept by the rally, so a redraw never drops it.) */
      const state = SHEETS.get(m.event_id) || { confirm: '', busy: '', err: '' };
      SHEETS.set(m.event_id, state);
      const names = k => { const r = rally(), t = r && r.tally && Array.isArray(r.tally.keys) ? r.tally.keys.find(x => x && x.key === k) : null; return t && Array.isArray(t.names) ? t.names : []; };
      const mine = k => { const r = rally(); return !!r && (Array.isArray(r.my_answers) ? r.my_answers.includes(k) : r.mine === k); };
      const rplan = (r, c) => ({ guildId: guild, operator: c.me.player, sessionKey: c.signs_as ? c.session_key : null, eventId: r.event_id, roomId: r.room_id, frame: r.rally });
      const attacker = () => { const c = raid.attacker && card0(raid.attacker); return raid.attacker ? K.up(ctx.nameOf(c ? c.title : raid.attacker, raid.attacker)) : ''; };
      const faces = list => { const b = el('span', 'cc-faces'); for (const nm of list.slice(0, 3)) { const fo = ctx.faceOf(nm), s0 = el('span', 'cc-facebox'); s0.append(ctx.pp(fo && fo.pid, fo && fo.attrs, 16)); s0.title = K.up(nm); s0.setAttribute('aria-label', K.up(nm)); b.append(s0); } if (list.length) b.append(K.el('span', 'sui-text-tiny cc-faces-n', list.length > 3 ? '+' + (list.length - 3) : String(list.length))); return b; };
      const repaint = () => { if (node.ccPaint) node.ccPaint(); };
      /* Answering signs nothing: it is a reaction on the rally (guild_command.rs rally_answer), so it gets no modal. */
      async function answer(k) {
        const r = rally(), c = cmd(); if (!r || !c || !c.me) return;
        state.busy = k; state.err = ''; repaint();
        try { const x = await (S.answerRallyAs ? S.answerRallyAs(Object.assign(rplan(r, c), { answer: k, on: !mine(k) })) : S.updateRally(Object.assign(rplan(r, c), { action: 'answer', answer: k, on: !mine(k) }))); if (!x || x.ok !== true) throw Error('Rally acknowledgement unavailable.'); }
        catch (e) { state.err = say(e); }
        state.busy = ''; drop('cmd'); drop('needs'); bump();
      }
      async function claim() {
        const r = rally(), c = cmd(); if (!r || !c || !c.me || state.busy) return;
        state.busy = 'claim'; state.err = ''; state.confirm = ''; repaint();
        try { const x = await (S.claimRaidAs ? S.claimRaidAs(Object.assign(rplan(r, c), { release: false })) : S.updateRally(Object.assign(rplan(r, c), { action: 'claim', release: false }))); if (!x || x.ok !== true) throw Error('Rally acknowledgement unavailable.');
          if (ctx.alive()) tellOf('claim', [[meName(), 'n', 'primary'], ['CLAIMED', 'v'], [place(home), 'o', 'destructive'], ['\u00b7 COUNTER-RAID', 't']], 'claimed ' + place(home) + ' · counter-raid'); }
        catch (e) { state.err = say(e); }
        state.busy = ''; drop('cmd'); drop('needs'); bump();
      }
      /* THE one way to launch the counter-raid (the pinned raid's LAUNCH comes here too): while your own planet is under
         raid it asks first — your fleet leaves it — then the raid signs through its own ticket. */
      function launch(sure) {
        const mp = card0((acct() || {}).planet_id || '');
        if (mp && mp.raided && !sure) { state.confirm = 'launch'; repaint(); return; }
        state.confirm = ''; repaint();
        Promise.resolve(raidOn(home)).then(ok => { if (ok && ctx.alive()) tellOf('claim', [[meName(), 'n', 'primary'], ['LAUNCHED THE COUNTER-RAID ON', 'v'], [place(home), 'o', 'destructive']], 'launched the counter-raid on ' + place(home)); });
      }
      const vb = (word, act, k, aria) => { const l = K.link(word, act); l.dataset.act = k; if (aria) l.setAttribute('aria-label', aria); if (state.busy) K.disable(l, true); return l; };
      const node = mini(key, m.event_id, () => {
        const r = rally(), c = r ? r.claim : null, held = !!c && (c.player === me() || c.player === acct().player_id), n = r && r.tally && Number.isFinite(Number(r.tally.total)) ? Number(r.tally.total) : null;
        const box = el('div', 'cc-sheet-box mw-tint mw-you');
        const re = raceE(), rv = re && re.v && !re.err ? re.v : null, est = rv && rv.est_seconds_at_their_rate != null && Number.isFinite(Number(rv.est_seconds_at_their_rate)) ? Number(rv.est_seconds_at_their_rate) : null;
        if (est != null && PLANET.test(planet || '')) clockSet(planet, est, re.at);
        const head = el('div', 'cc-sheet-head'); put(head, K.ic('raid', 'sm', 'accent-primary'), K.L('RALLY \u00b7 DEFEND ' + place(planet)), K.sp(), K.el('span', 'sui-text-tiny mw-ter', 'BY ' + K.up(ctx.whoOf(m))));
        const clk = PLANET.test(planet || '') ? clockEl(planet, 'sui-text-tiny sui-text-warning') : null;
        const sub = el('div', 'cc-sheet-sub'); put(sub, el('span', 'cc-sheet-gut'), K.el('span', 'sui-text-tiny sui-text-warning', 'RAID ON ' + place(planet)), attacker() ? K.L(attacker(), 'destructive') : null, clk);
        const sheet = el('div', 'cc-sheet');
        const rowOf = (k, label, mid, verbNode, me0) => { const rw = el('div', 'cc-sheet-r' + (me0 ? ' cc-me' : '')); rw.dataset.answer = k; put(rw, K.L(label, 'hint'), put(el('span', 'cc-sheet-mid'), mid), put(el('span', 'cc-sheet-v'), verbNode)); return rw; };
        /* A confirm takes a full-width line of its own under its row: what it means at the left, the verbs at the right. */
        const confirmOf = (k, said, yes, yesAct, aria) => { const cf = el('div', 'cc-sheet-confirm'); cf.dataset.confirm = k; put(cf, K.el('span', 'sui-text-tiny sui-text-warning', said), K.sp(), vb(yes, yesAct, k + '-yes', aria), K.el('span', 'sui-text-tiny mw-ter', '\u00b7'), vb('CANCEL', () => { state.confirm = ''; repaint(); }, k + '-no', 'Cancel')); return cf; };
        if (PLANET.test(home || '')) {
          const takenBy = c && !held ? K.up(saidAs(c.name, c.player)) : '';
          const mid = held ? [put(el('span', 'cc-faces'), ctx.pp(me(), null, 16)), K.L(meName(), 'primary')] : takenBy ? [K.L(place(home), 'destructive'), K.el('span', 'sui-text-tiny mw-ter', 'TAKEN BY ' + takenBy)] : [K.L(place(home), 'destructive'), K.el('span', 'sui-text-tiny sui-text-hint', 'OPEN')];
          const v = held ? vb('LAUNCH', () => launch(false), 'launch', 'Launch the counter-raid on ' + place(home)) : takenBy ? null : vb('CLAIM', () => { state.confirm = 'claim'; repaint(); }, 'claim', 'Claim the counter-raid on ' + place(home));
          sheet.append(rowOf(':raiding:', 'COUNTER', mid, state.confirm ? null : v, held));
          if (state.confirm === 'claim' && !held && !takenBy) sheet.append(confirmOf('claim', 'RESERVES THE COUNTER-RAID FOR YOU', 'CLAIM IT', claim, 'Claim the counter-raid on ' + place(home)));
          if (state.confirm === 'launch' && held) sheet.append(confirmOf('launch', place((acct() || {}).planet_id || '') + ' IS UNDER RAID \u00b7 YOUR FLEET LEAVES IT', 'LAUNCH ANYWAY', () => launch(true), 'Launch anyway: your fleet leaves your planet under raid'));
        }
        /* HASH is a pledge until someone holds COUNTER: no raid, no proof yet. */
        if (PLANET.test(home || '')) {
          const pledged = names(':contributing:');
          sheet.append(rowOf(':contributing:', 'HASH', [faces(pledged), c ? null : K.el('span', 'sui-text-tiny sui-text-hint', pledged.length ? 'WILL HASH' : '')], mine(':contributing:') ? K.el('span', 'sui-text-tiny sui-text-primary', 'IN') : vb('JOIN', () => answer(':contributing:'), 'hash', (c ? 'Hash the proof on ' : 'Pledge to hash the proof on ') + place(home))));
        }
        sheet.append(rowOf('watch', 'WATCH', [], vb('WATCH', () => Shell.map(planet), 'watch', 'Watch the raid on ' + place(planet))));
        const foot = el('div', 'cc-sheet-foot'); put(foot, K.el('span', 'sui-text-tiny mw-ter', n != null ? n + ' ANSWERED' : 'READING'), K.sp(), mine(':cant:') ? K.el('span', 'sui-text-tiny mw-ter', "YOU CAN'T") : vb("CAN'T", () => answer(':cant:'), 'cant', "Can't help with this rally"));
        put(box, head, sub, sheet, foot, state.err ? K.L(plain(K.up(state.err)).slice(0, 120), 'destructive') : null);
        box.dataset.rally = m.event_id; box.setAttribute('role', 'group'); box.setAttribute('aria-label', 'Rally: defend ' + place(planet));
        return [box];
      });
      node.classList.add('cc-unit', 'cc-sheet-unit'); node.dataset.kind = 'rally'; node.dataset.ref = planet || '';
      /* (The pinned raid's LAUNCH reaches the same guard.) */
      node.ccLaunch = () => launch(false);
      return node;
    }

    return {
      unit: objectUnit,
      ping: m => (m.ping && m.ping.kind === 'rally' ? (WIN ? rallySheet(m) : rallyUnit(m)) : isRaidShare(m) ? raidShareUnit(m) : pingUnit(m)),
      askLine,
      rally: rallyUnit, work: workUnit, sim: simUnit, ask: askUnit,
      unfurl, bare, chips,
      /* chat r3 B — the reporting API (see shareStrip below for the strip):
           C.report() → Promise<result | null>       the SHARE strip's result: your raid that finished in the last hour,
                                                    not yet shared in this room, not dismissed on this device
           C.report({ latest: true })               /report with no argument: your latest finished raid (else your roster's)
           C.reportFor(query)                       /report <planet|player>: the latest finished raid naming it (id whole,
                                                    or a name), null when none
           C.shareStrip(result, { onShare, onDismiss }) → the strip element (same as ChatCards.shareStrip)
           C.dismiss(result)                        never offer this result again on this device
         result: { key, kind: 'raid', planet, fleet, status, at, attacker, defender, label ('RAID ON SALTMARSH'),
                   outcome: { word ('WON'·'LOST'·'WITHDREW'·'RAIDER WON'…), tone ('primary'·'warning'·'destructive'·null) },
                   haul ('1.2kg ORE' or ''), art(size) → a fresh art node,
                   frame: { kind: 'status', subject: null, refs: [{kind:'raid', id: planet}, {kind:'fleet', id: fleet}], note: '' } }
         Post `result.frame` exactly as the ping ticket posts: S.postObjectMessage({ network, room, current, ping: result.frame }).
         It lands as a STATUS ping and C.ping(m) draws it as the raid's chip (raidShareUnit). */
      report, reportFor, shareStrip, dismiss: res => dismissKey(res && res.key),
      /* chat r3 W2 — the side column's compact rows (one anatomy for every NOW row):
           C.side.rally(m) / C.side.ask(m) / C.side.work(m)   the timeline's call, as a side row (its own acts)
           C.side.row({ key, kind, icon, side ('ours'·'warn'·'them'·''), art, name, read: [[text, tone]], verb: [label, act, aria],
                        menu: [[label, act, tone]], act }) → a side row for what has no chip of its own (a raid, the contest) */
      side: {
        rally: m => rallyUnit(m, true), ask: m => askUnit(m, true), work: m => workUnit(m, true),
        row: o => unit(ctx, { key: 'side|' + o.key, kind: o.kind || 'now', side: true, live: false, act: o.verb ? o.verb[1] : null,
          chip: () => ({ tile: glyph(o.icon, o.side === 'them' ? 'them' : o.side === 'ours' ? 'mate' : o.side === 'warn' ? 'warn' : '', 40, o.art || o.name), rule: o.side === 'them' ? 'red' : o.side || null, name: o.name, tone: o.tone || null, read: o.read || [],
            verb: o.verb ? verb(o.verb[0], o.verb[1], { aria: o.verb[2], key: String(o.verb[0]).split(' ')[0].toLowerCase() }) : null }),
          menu: o.menu && o.menu.length ? () => o.menu : null }),
      },
    };
  }

  /* ── The SHARE strip (chat r3 B1): one quiet row above the composer for a result the room has not seen.
       ChatCards.shareStrip(result, { onShare(frame, result) → Promise, onDismiss(result) }) → element
     [art 24] RAID ON SALTMARSH · WON · 1.2kg ORE                SHARE  [close]
     SHARE calls onShare with the result's frame (the caller posts it) and waits: shut while it runs, the strip marked
     data-state="shared" once it resolves (the caller removes it), the refusal under the words if it fails. The close
     door dismisses the result on this device (never offered again) and calls onDismiss. */
  function shareStrip(res, o) {
    o = o || {};
    const s = el('div', 'cc-share'), words = el('div', 'cc-share-words'), status = el('div', 'cc-share-status');
    s.dataset.report = res.key; s.setAttribute('role', 'group'); s.setAttribute('aria-label', plain(K.up('Share ' + res.label)));
    const oc = res.outcome || {};
    put(words, readLine([[res.label], oc.word ? [oc.word, oc.tone || null, { outcome: oc.word }] : null, res.haul ? [res.haul] : null]), status);
    const art = typeof res.art === 'function' ? res.art(24) : null;
    /* (In the window the verb is a quiet word, its text in a label of its own.) */
    /* (In the window the strip is the TELL offer: its verb is TELL #ROOM, as every game act's offer.) */
    const label = WIN ? (window.innerWidth < 1500 ? 'TELL' : 'TELL ' + plain(K.up(o.roomName || 'the room'))) : 'SHARE';
    const word = t => { if (WIN) share.firstChild.textContent = t; else share.textContent = t; };
    const press = () => {
      if (share.hasAttribute('aria-disabled')) return;
      /* (r3 M7) While it posts, the strip says so: SHARING, shut. */
      K.disable(share, true); status.replaceChildren(); word('SHARING'); s.dataset.state = 'sending';
      Promise.resolve().then(() => (o.onShare ? o.onShare(res.frame, res) : null)).then(() => { s.dataset.state = 'shared'; word('SHARED'); },
        e => { K.disable(share, false); word(label); delete s.dataset.state; status.replaceChildren(K.L(plain(K.up(say(e))).slice(0, 120), 'destructive')); });
    };
    const share = WIN ? K.link(label, press) : K.btn('SHARE', 'secondary', press);
    share.classList.add('cc-share-verb'); share.dataset.act = 'share'; share.setAttribute('aria-label', plain(K.up('Share ' + res.label)));
    const close = el('a', 'door cc-door'); close.href = '#'; close.setAttribute('role', 'button'); close.setAttribute('aria-label', plain(K.up('Dismiss ' + res.label))); close.dataset.act = 'dismiss';
    close.append(K.ic('close', 'md', 'accent-secondary'));
    close.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); dismissKey(res.key); s.dataset.state = 'dismissed'; if (o.onDismiss) o.onDismiss(res); });
    if (WIN) { const acts = el('div', 'cc-share-acts'); acts.append(share, close); put(s, art, words, acts); }
    else put(s, art, words, share, close);
    return s;
  }

  window.ChatCards = { context, refresh, shareStrip, dismissReport: dismissKey, lasts, span, fitDown, refit, tallerThan, dots, shape, clockSet, clockEl, clockLeft: planet => (CLOCKS.has(planet) ? (CLOCKS.get(planet) - Date.now()) / 1000 : null), _memo: memo, _open: OPEN };
})();
