/* Structs.Tel — the Messages window's components (tel.css is their stylesheet).
 *
 * Structs.Tel is the design system of the Messages window alone: a comms device in the game's steel, with screens set in
 * it. Every piece the window draws is made here, so no other file writes its markup: names and faces, the voice
 * ("// Kestrel began a raid on Dockside."), verbs and keycaps, play lines, readouts, tabs, rows and floating layers.
 * → window.Tel. Nothing here reads the chat or the game.
 *
 * Colour says whose matter it is, everywhere: 'you' teal, 'rival' red, 'trouble' yellow; '' plain. Amber (.kw) is a
 * proper noun inside a sentence; lavender is a thing to press. */
(function () {
  'use strict';
  const K = window.Kit, C = window.Comms;
  const { hub, playerNames, sideOf, nameOf, masked, faces } = C;

  function el(tag, cls, text) { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  const flat = list => list.flat(3).filter(x => x != null && x !== false && x !== '');
  function put(n, ...kids) { n.append(...flat(kids)); return n; }
  function fill(n, ...kids) { n.replaceChildren(...flat(kids)); return n; }
  const box = (cls, ...kids) => put(el('div', cls), ...kids);
  const span = (cls, ...kids) => put(el('span', cls), ...kids);

  /* ── Art ─────────────────────────────────────────────────────────────── */
  const ART = '../img/';
  /* The game draws two kinds of icon. A PICTURE stands beside an amount or a count (power, Alpha, ore, players, structs)
     or says which ambit or whether a struct has power; everything else (an act, a place, a kind of thing) is a glyph of the icon font, in the colour of
     the words it stands with. */
  const PICTURES = new Set('energy energy-insufficient alpha-matter alpha-ore undiscovered-ore players deployed-structs no-power space air land water'.split(' '));
  function img(src, cls) { const i = el('img', cls); i.alt = ''; i.src = ART + src; return i; }
  /* size: sm (16px) or md (24px), the glyph's; a picture takes its box from where it stands. */
  function icon(name, cls, size) {
    const c = cls == null ? 'tel-icon' : cls;
    if (PICTURES.has(name)) return img('sui/icon/icon-' + name + '.png', c);
    const i = K.ic(name, size || (c === 'tel-art' ? 'md' : 'sm')); for (const x of c.split(' ')) if (x) i.classList.add(x);
    i.classList.add('tel-glyph'); if (name === 'attention') i.classList.add('trouble');
    return i;
  }
  const mark = () => { const h = el('span', 'hash'); h.setAttribute('aria-hidden', 'true'); return h; };

  /* A portrait on the device's own screen: the player's layers without their background. */
  function face(pid, attrs, size, ring) {
    const side = sideOf(pid), s = el('span', 'tel-face s' + (size || 40) + (side === 'rival' ? ' rival' + (ring ? ' ring-rival' : '') : side === 'you' && ring ? ' ring-you' : ''));
    s.setAttribute('aria-hidden', 'true');
    const given = masked(pid) ? null : attrs || (pid && faces.get(pid)) || null, P = window.StructsPfp;
    if (given && P && typeof P.fillPortrait === 'function') {
      try { P.fillPortrait(s, typeof given === 'string' ? given : JSON.stringify(given), () => { const i = el('img'); i.alt = ''; i.onerror = () => i.remove(); return i; }, '../'); } catch (e) { s.replaceChildren(); }
      for (const i of [...s.querySelectorAll('.pfp-layer-background')]) i.remove();
    }
    if (!s.childNodes.length) { s.classList.add('nobody'); s.append(icon('member', '', size >= 96 ? 'xl' : size >= 32 || !size ? 'md' : 'sm')); }
    return s;
  }
  /* A planet's scene, from the map's own tiles: its sky, its horizon and its water or land are its id's, so a planet
     always looks the same. light: 'secure' · 'vulnerable' · 'breached'. */
  function planet(id, size, light, rivals) {
    const n = Number(String(id || '').split('-')[1]) || 0, s = el('span', 'tel-planet s' + (size || 28));
    s.setAttribute('aria-hidden', 'true');
    s.append(img('tiles/' + (n % 2 ? 'space/space' : 'air/air') + '-2-2-middle-middle.png', 'sky'), img('tiles/horizon/horizon-1-' + ['1-left', '2-middle', '3-right'][n % 3] + '.png', 'rim'));
    if (light) s.append(img('non_standard_icons/shield_' + light + '_' + (rivals ? 'raid_enemy' : 'player') + '.png', 'light'));
    return s;
  }
  /* A planet in someone's sights. */
  const target = (id, light) => put(el('span', 'tel-target'), planet(id, 96, light, false), img('focus/focus-enemy.png', 'f'));
  const slugOf = type => { const A = window.ConsoleAwards; return A && typeof A.artSlug === 'function' ? A.artSlug(type) : ''; };
  const artBase = () => { const A = window.ConsoleAwards; return A && typeof A.artBase === 'function' ? A.artBase() : ART + 'structs/'; };
  function structArt(type, cls) {
    const slug = slugOf(type);
    if (!slug) return icon('deployed-structs', cls || 'tel-art');
    const i = el('img', cls || 'tel-art'); i.alt = K.structName(type); i.src = artBase() + slug + '/' + slug + '-struct-base.png'; i.onerror = () => { i.onerror = null; i.src = ART + 'sui/icon/icon-deployed-structs.png'; };
    return i;
  }

  /* ── The voice ───────────────────────────────────────────────────────────
     What the game says is a sentence. A name keeps the case its owner gave it; the game's own words are lower case; a
     figure keeps its unit's case. */
  let nameMap = null, nameKey = '';
  /* The proper nouns the window knows: planets, stations and guilds (amber), rivals (red). → Map(name → class) */
  function placeNames() {
    const planets = K.places && K.places.names ? K.places.names() : [], key = planets.length + ':' + hub.refs.size + ':' + playerNames.size + ':' + (hub.net ? hub.net.guild_name : '') + ':' + C.hidden();
    if (nameMap && key === nameKey) return nameMap;
    nameKey = key; nameMap = new Map();
    const add = (n, c) => { const t = String(n || '').trim(); if (t.length >= 4 && /[A-Za-z]/.test(t) && !/\d-\d/.test(t) && !/^(planet|fleet|substation|guild|reactor|player)\b/i.test(t)) nameMap.set(t, c); };
    if (hub.net) add(hub.net.guild_name, 'kw');
    for (const [id, r] of hub.refs) { if (!r || !r.card) continue; if (id[0] === '2') add(r.card.planet_name || String(r.card.title || '').replace(new RegExp('\\s*' + id + '$'), ''), 'kw'); else if (/^[04]-/.test(id)) add(r.card.title, 'kw'); }
    for (const n of planets) add(n, 'kw');
    if (!C.hidden()) for (const [pid, n] of playerNames) if (sideOf(pid) === 'rival') add(n, 'rival');
    return nameMap;
  }
  function cased(text, place) {
    const t = String(text == null ? '' : text);
    if (/, /.test(t)) return t.split(', ').map(x => cased(x, place)).join(', ');
    if (t !== t.toUpperCase() || !/[A-Z]/.test(t)) return t;
    for (const n of playerNames.values()) if (n && n.toUpperCase() === t) return n;
    for (const n of placeNames().keys()) if (n.toUpperCase() === t) return n;
    /* (A planet's name is the game's own, one capital a word: "Oymop Major".) */
    return place && !/\d/.test(t) ? t.toLowerCase().replace(/(^|[\s-])([a-z])/g, (w, a, b) => a + b.toUpperCase()) : t;
  }
  /* (Someone the game knows keeps their capital, however the words were sent.) */
  const lower = text => String(text == null ? '' : text).replace(/[A-Z][A-Z'-]+(?: [A-Z][A-Z'-]*)*/g, run => cased(run)).replace(/[A-Z][A-Z']+(?![\w-])/g, (w, i, all) => (/[\w-]/.test(all[i - 1] || '') ? w : w.toLowerCase()));
  /* A proper noun inside a sentence. tone: 'you' · 'rival' · 'trouble'; plain = amber. */
  const kw = (text, tone) => el('span', tone || 'kw', text);
  /* A player inside a sentence: you "You", a rival red, anyone else amber. */
  function person(pid, name, start) {
    const side = sideOf(pid), t = side === 'you' ? (start ? 'You' : 'you') : cased(nameOf(name || C.nameFor(pid) || pid, pid));
    return kw(t, side === 'you' ? 'you' : side === 'rival' ? 'rival' : '');
  }
  /* A planet by its name, in capitals: the map's, else its room's, never with its id after it. */
  function placeUp(id) {
    const bare = t => { const n = String(t || '').replace(/\s*\u00b7?\s*\d{1,2}-\d{1,9}$/, '').trim(); return /^(planet|fleet|player|struct)?$/i.test(n) ? '' : n; };
    const n = K.placeText(id), r = n === id ? C.hub.rooms.find(q => C.aboutOf(q) === id) : null;
    return K.up((n !== id && bare(n)) || (r && bare(C.roomName(r))) || 'PLANET ' + id);
  }
  /* …and inside a sentence. */
  const place = (id, tone) => kw(cased(placeUp(id), true), tone);
  /* A person's own words, with the names the game knows picked out: only a name written as a name (a capital first), and
     the words are never changed. */
  function colourNames(node) {
    const names = [...placeNames().keys()].sort((a, b) => b.length - a.length).slice(0, 400);
    if (!names.length) return node;
    const re = new RegExp('(?<![\\w-])(' + names.map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')(?![\\w-])', 'gi');
    const texts = [], w = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    for (let t = w.nextNode(); t; t = w.nextNode()) if (!t.parentNode.closest('.kw, .rival, .you, .at, code')) texts.push(t);
    for (const t of texts) {
      const bits = t.nodeValue.split(re);
      if (bits.length < 2) continue;
      t.replaceWith(...bits.map((b, i) => { if (!(i % 2) || !/^[A-Z\u00c0-\u00de]/.test(b)) return document.createTextNode(b); const k = [...placeNames()].find(x => x[0].toLowerCase() === b.toLowerCase()); return el('span', (k && k[1]) || 'kw', b); }));
    }
    return node;
  }

  /* ── Things to press ─────────────────────────────────────────────────── */
  function press(node, label, act) {
    node.setAttribute('role', 'button'); node.tabIndex = 0;
    if (label) node.setAttribute('aria-label', label);
    const run = e => { e.preventDefault(); e.stopPropagation(); if (node.getAttribute('aria-disabled') !== 'true') act(e); };
    node.addEventListener('click', run);
    node.addEventListener('keydown', e => { if (e.target === node && (e.key === 'Enter' || e.key === ' ')) run(e); });
    return node;
  }
  function off(node, on) { if (on === false) node.removeAttribute('aria-disabled'); else node.setAttribute('aria-disabled', 'true'); return node; }
  /* A verb: a lavender word. opts: { label, act (data-act), on (pressed) } */
  function verb(text, act, opts) {
    const o = opts || {}, a = press(el('a', 'tel-verb' + (o.on ? ' on' : '') + (o.tone ? ' ' + o.tone : ''), text), o.label || null, act);
    if (o.act) a.dataset.act = o.act; if (o.on != null) a.setAttribute('aria-pressed', String(!!o.on));
    return a;
  }
  /* The keycap: the one act that carries the plan, its light in the colour of whose matter it is. */
  function key(text, tone, act, opts) {
    const o = opts || {}, b = press(put(el('a', 'tel-key' + (tone ? ' ' + tone : '')), el('i', 'led'), el('span', 'plan', text)), o.label || null, act);
    if (o.act) b.dataset.act = o.act;
    const w = span('tel-keybox', b); w.key = b; w.say = t => { b.lastChild.textContent = t; };
    return w;
  }
  /* A square icon key of the rail. count: '' · '8' · '@' · '!' */
  function cap(art, label, act, on, count, spoken) {
    const c = press(put(el('a', 'tel-cap' + (on ? ' on' : '')), art, count ? badge(count) : null), label + (spoken || count ? ', ' + (spoken || count) : ''), act);
    c.title = label; if (on) c.setAttribute('aria-current', 'true');
    return c;
  }
  const menuMark = (label, act, glyph) => { const m = press(put(el('a', 'tel-menu'), icon(glyph || 'menu', '')), label, act); m.title = label; return m; };
  const badge = c => el('span', 'tel-count' + (c === '@' ? ' at' : c === '!' ? ' trouble' : ''), String(c));
  const tag = t => el('span', 'tel-tag', t);
  const meta = (t, tone) => el('span', 'tel-meta' + (tone ? ' ' + tone : ''), t);
  const fig = (t, tone) => el('span', 'tel-fig' + (tone ? ' ' + tone : ''), t);
  const name = (t, tone) => { const n = el('span', 'tel-name' + (tone ? ' ' + tone : ''), t); return n; };
  /* A name in a list: cut with … when it must be, whole on hover. */
  const cutName = (t, tone) => { const n = name(t, tone); n.classList.add('cut'); n.title = t; return n; };
  const title = (t, tone) => el('span', 'tel-title' + (tone ? ' ' + tone : ''), t);
  const words = (...kids) => put(el('span', 'tel-body'), ...kids);

  /* ── Lines of the log ────────────────────────────────────────────────── */
  const PLAY = { join: 'guild', raid: 'raid', claim: 'raid', defend: 'defend', hash: 'computer', power: 'unpowered', covered: 'transfers', send: 'send-alpha', act: 'combat-log', built: 'deploy', proof: 'computer', note: 'info' };
  /* What the game did, said in the room. parts: [text, 'n' | 'o' | 'v' | 't', tone] — a person, an object, words, a time. */
  function play(kind, parts, act) {
    const said = el('span', 'said'), n = el('div', 'tel-play'); let when = '', first = true;
    put(said, el('span', 'slash', '// '));
    const tones = { primary: 'you', destructive: 'rival', warning: 'trouble', hint: '' };
    for (const [text, role, tone0] of parts) {
      if (!text) continue;
      /* (A mark closes up to the word before it.) */
      if (/^[,.;:!?]/.test(text) && said.lastChild && said.lastChild.nodeType === 3) said.lastChild.nodeValue = said.lastChild.nodeValue.replace(/\s+$/, '');
      const tone = tone0 && tones[tone0] !== undefined ? tones[tone0] : tone0 || '';
      if (role === 't' && /^(\d\d:\d\d|.* TO .*|\u2014)$/.test(text)) { when = text; continue; }
      if (role === 'n' || role === 'o') { const yours = /^YOUR /.test(text), t = text === 'YOU' ? (first ? 'You' : 'you') : yours ? (first ? 'Your' : 'your') + text.slice(4).toLowerCase() : cased(text, role === 'o'); put(said, /^[\d~]/.test(t) && !tone ? t : kw(t, tone || (yours || text === 'YOU' ? 'you' : '')), ' '); }
      else put(said, tone ? el('span', tone, lower(text)) : lower(text), ' ');
      first = false;
    }
    const last = said.lastChild; if (last && last.nodeType === 3) last.nodeValue = last.nodeValue.replace(/\s+$/, '');
    if (!/[.!?\u2026]$/.test(said.textContent)) put(said, '.');
    put(n, icon(PLAY[kind] || 'combat-log', 'ico'), act ? put(el('span', 'saidrow'), said, act) : said, meta(when));
    n.dataset.play = kind; n.setAttribute('role', 'note');
    return n;
  }
  const day = (text, lead) => put(el('div', 'tel-day'), put(el('span'), lead || null, text));
  const fresh = n => { const d = put(el('div', 'tel-new'), fig(n > 1 ? n + ' NEW TRANSMISSIONS' : 'NEW TRANSMISSION', 'you')); d.dataset.new = '1'; return d; };
  const loading = text => put(el('div', 'tel-load'), img('loading-3-dots.gif'), el('span', 'tel-caret', text || 'Establishing link'));
  const trouble = (text, retry) => put(el('div', 'tel-banner'), icon('attention'), el('span', 'what', text), retry ? verb('TRY NOW', retry) : null);
  const empty = (head, text, act) => put(el('div', 'tel-empty'), head ? title(head) : null, text ? el('span', 'tel-body hint', text) : null, act || null);

  /* ── Readouts ────────────────────────────────────────────────────────── */
  /* One fact: the game's icon is the label. */
  function irow(ic, figure, word, tone) { return put(el('div', 'tel-irow'), icon(ic, ''), figure && figure.nodeType ? figure : fig(String(figure), tone), word ? el('span', 'w', word) : null); }
  const rows = (...r) => box('tel-rows', ...r);
  const meter = (pct, tone, at) => { const m = put(el('div', 'tel-meter' + (tone ? ' ' + tone : '')), el('i'), at != null ? el('b') : null); m.firstChild.style.width = Math.max(0, Math.min(100, Number(pct) || 0)) + '%'; if (at != null) m.lastChild.style.left = Math.min(100, at) + '%'; m.setAttribute('role', 'img'); m.setAttribute('aria-label', Math.round(pct) + '%'); return m; };
  function pips(n, m) { const p = el('span', 'tel-pips'), max = Math.min(12, Number(m) || 0), now = Math.max(0, Number(n) || 0); p.setAttribute('role', 'img'); p.setAttribute('aria-label', 'Health ' + now + ' of ' + max); for (let i = 0; i < max; i++) p.append(el('i', i < now ? '' : 'off')); return p; }
  function hull(type, hp, off1) { const h = put(el('div', 'tel-hull' + (off1 ? ' off' : '')), structArt(type, ''), hp && Number(hp.m) > 0 ? pips(hp.n, hp.m) : null); h.title = K.structName(type) + (off1 ? ' \u00b7 building' : hp ? ' \u00b7 ' + hp.n + '/' + hp.m : ''); return h; }

  /* ── The device ──────────────────────────────────────────────────────── */
  const sec = (text, count, act) => put(el('div', 'tel-group'), el('span', 'tel-sec', text), count != null && count !== '' ? meta(String(count)) : null, act || null);
  /* A floating layer: a small device of its own. bar: its title; close: its ✕. */
  /* Short facts on one line: where they do not all fit, the last ones go whole rather than being cut mid-word. */
  function either(host, parts) {
    host.classList.add('tel-either'); host.title = parts.join(' \u00b7 ');
    parts.forEach((p, i) => host.append(el('span', '', (i ? ' \u00b7 ' : '') + p)));
    return host;
  }
  function float(cls, bar, close, ...kids) {
    const f = el('div', 'tel-float ' + (cls || '')), scr = box('scr', ...kids);
    put(f, bar ? put(el('div', 'fbar'), title(bar), close ? put(el('span', 'end'), menuMark('Close', close, 'close')) : null) : null, scr);
    f.scr = scr;
    return f;
  }
  /* A labelled field. */
  function field(label, value, onInput, ph) {
    const i = el('input'); i.type = 'text'; i.value = value || ''; i.placeholder = ph || ''; i.setAttribute('aria-label', label); i.spellcheck = false; i.autocomplete = 'off';
    i.addEventListener('input', () => onInput(i.value));
    const w = put(el('label', 'tel-input'), i); w.field = i;
    return w;
  }
  /* Letters that arrive one after another, once a key: about a second, whole at once under Reduce Motion. The words are
     always there for a screen reader. */
  const typedOnce = new Set();
  const still = () => typeof window.matchMedia !== 'function' || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function typed(node, once) {
    if (typedOnce.has(once)) return node; typedOnce.add(once);
    if (still() || document.hidden || !node.textContent) return node;
    const parts = [], w = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    for (let t = w.nextNode(); t; t = w.nextNode()) parts.push([t, t.nodeValue]);
    const total = parts.reduce((n, p) => n + p[1].length, 0), t0 = Date.now(), ms = Math.min(1100, total * 14);
    node.setAttribute('aria-label', node.textContent); node.classList.add('tel-caret');
    const show = n => { for (const [t, s] of parts) { t.nodeValue = s.slice(0, Math.max(0, n)); n -= s.length; } };
    show(0);
    const step = setInterval(() => { const k = (Date.now() - t0) / ms; if (k >= 1 || !node.isConnected) { clearInterval(step); show(total); node.classList.remove('tel-caret'); return; } show(Math.floor(total * k)); }, 30);
    return node;
  }

  /* ── Menus ───────────────────────────────────────────────────────────────
     A menu at what opened it. rows: groups of [icon, text, act, tone, note, said]; head: what it is about.
     → { node, draw(groups), close }. Arrows move, Enter presses, Escape closes; the keys go back to the opener. */
  let open = null;
  function layer(anchor, node, opts) {
    const o = opts || {};
    if (open) open.close();
    const root = document.getElementById('tel') || document.body, back = document.activeElement && document.activeElement !== document.body ? document.activeElement : anchor;
    node.classList.add('tel-over');
    root.append(node);
    const place = () => {
      const rr = root.getBoundingClientRect(), k = root.offsetWidth ? rr.width / root.offsetWidth || 1 : 1, r = anchor.getBoundingClientRect(), W = root.clientWidth, H = root.clientHeight, w = node.offsetWidth, h = node.offsetHeight;
      const ax = (r.left - rr.left) / k, ay = (r.bottom - rr.top) / k + 4, up1 = (r.top - rr.top) / k - h - 4;
      node.style.left = Math.max(8, Math.min(W - w - 8, o.end ? (r.right - rr.left) / k - w : ax)) + 'px';
      node.style.top = Math.max(8, ay + h > H - 8 && up1 > 8 ? up1 : Math.min(ay, H - h - 8)) + 'px';
    };
    const outside = e => { if (!node.contains(e.target) && !anchor.contains(e.target)) me.close(); };
    const keys = e => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); return me.close(true); }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      const items = [...node.querySelectorAll('.item:not([aria-disabled="true"])')]; if (!items.length) return;
      e.preventDefault();
      const at = items.indexOf(document.activeElement);
      items[(at + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length].focus();
    };
    const me = { node, anchor, place, close(giveBack) {
      if (open === me) open = null;
      document.removeEventListener('pointerdown', outside, true); node.remove(); anchor.removeAttribute('aria-expanded');
      if (o.onClose) o.onClose();
      if (giveBack && back && back.isConnected) back.focus();
    } };
    node.addEventListener('keydown', keys);
    setTimeout(() => { if (open === me) document.addEventListener('pointerdown', outside, true); }, 0);
    open = me; anchor.setAttribute('aria-expanded', 'true'); place();
    return me;
  }
  function menu(anchor, groups, opts) {
    const o = opts || {};
    if (open && open.anchor === anchor) { open.close(true); return null; }
    const f = float('tel-popmenu'); f.setAttribute('role', 'menu'); f.setAttribute('aria-label', o.label || 'Options');
    let me = null;
    const draw = gs => {
      const had = [...f.querySelectorAll('.item')].indexOf(document.activeElement);
      fill(f.scr, o.head || null);
      gs.filter(g => g && g.length).forEach((g, i) => {
        if (i || o.head) f.scr.append(el('div', 'sep'));
        for (const [ic, text, act, tone, note, said] of g) {
          const r = press(put(el('a', 'item'), ic && ic.nodeType ? ic : icon(ic || 'info'), el('span', 'tel-name' + (tone ? ' ' + tone : ''), text), note ? meta(note) : null), said || text, () => { me.close(true); act(); });
          r.setAttribute('role', 'menuitem'); r.dataset.act = String(text).toLowerCase(); f.scr.append(r);
        }
      });
      if (me) { me.place(); const items = f.querySelectorAll('.item'); if (had >= 0 && items[had]) items[had].focus(); }
    };
    draw(groups); me = layer(anchor, f, o); me.draw = draw;
    const first = f.querySelector('.item'); if (first) first.focus({ preventScroll: true });
    return me;
  }
  const closeMenu = () => { if (open) open.close(); };
  const menuOpen = () => !!open;

  window.Tel = { el, put, fill, box, either, span, icon, img, mark, face, planet, target, structArt, slugOf, cased, lower, kw, person, place, placeUp, colourNames, placeNames, press, off, verb, key, cap, menuMark, badge, tag, meta, fig, name, cutName, title, words,
    play, day, fresh, loading, trouble, empty, irow, rows, meter, pips, hull, sec, float, field, typed, still, layer, menu, closeMenu, menuOpen };
})();
