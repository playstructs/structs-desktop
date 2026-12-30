/* Structs Desktop — the kit every room is built from.
 *
 * One builder per piece of the design: SUI classes in, DOM nodes out. Text
 * only ever arrives through textContent, so a player's name, a room topic or a
 * message body can never become markup. Nothing here reads data or knows a
 * room; rooms call these and the shell lays the result out.
 *
 *   const K = window.Kit;
 *   K.sec('POWER', K.kv('HEADROOM', '0.8 KW', 'warning'), K.bar(92, 'text-warning'))
 */
(function () {
  'use strict';

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = String(text);
    return n;
  }
  function add(parent, kids) {
    for (const k of kids.flat(Infinity)) {
      if (k == null || k === false || k === '') continue;
      parent.append(k.nodeType ? k : document.createTextNode(String(k)));
    }
    return parent;
  }
  const tone = t => (t ? ' sui-text-' + t : '');

  /* Text. L = label (the pixel caps), T = reading text, D = display number. */
  const L = (text, t) => el('span', 'sui-text-label' + tone(t), text);
  const T = (text, t) => el('span', 'sui-text-tiny sx-body-text' + tone(t), text);
  const D = (text, t) => el('span', 'sui-text-display' + tone(t), text);
  /* A sentence to read (a reason, a refusal in full, a message): SUI's reading face, in its own case, wrapping. */
  const P = (text, t) => el('span', 'sui-text-tiny sx-body-text sx-read' + tone(t), text);
  /* A value with its unit: U('9.2', 'KW'). Returns a fragment-like span. */
  function U(value, unit) {
    const s = el('span', null, value);
    s.append(el('small', 'sui-unit', unit));
    return s;
  }
  const sp = () => el('span', 'sp');
  /* A node dressed as a label: LN(watts(1500), 'warning'). */
  function LN(node, t) { const s = L('', t); add(s, [node]); return s; }
  /* A bare reading (what U and watts return) has no face of its own. */
  const bare = n => n.nodeType === 1 && n.tagName === 'SPAN' && !n.className;

  /* B = badge. mod: default | warning | destructive | solid */
  const B = (text, mod) => el('span', 'sui-badge sui-mod-' + (mod || 'default'), text);

  function ic(name, size, color) {
    const i = el('i', 'sui-icon sui-icon-' + (size || 'sm') + ' icon-' + name);
    i.setAttribute('aria-hidden', 'true');
    if (color) i.style.color = 'var(--' + color + ')';
    return i;
  }
  /* The sprite icons: energy, attention, alpha-matter, alpha-ore, space, air, land, water. */
  function sic(name) {
    const i = el('i', 'sui-icon sui-icon-' + name);
    i.setAttribute('aria-hidden', 'true');
    return i;
  }

  /* Actions. A SUI button is an anchor; `act` is a function or a hash. */
  function wire(a, act) {
    if (typeof act === 'string') a.href = act;
    else {
      a.href = '#';
      /* An anchor that acts (it goes nowhere) is a button to a keyboard and a screen reader. */
      if (!a.hasAttribute('role')) a.setAttribute('role', 'button');
      a.addEventListener('click', e => { e.preventDefault(); if (!a.hasAttribute('aria-disabled') && act) act(e); });
    }
    return a;
  }
  /* An accessible name for a control whose face is an icon, a figure or a short verb: name(K.link('FEED', act), 'Feed station 4-1'). */
  function name(node, label) { if (node && label) node.setAttribute('aria-label', String(label)); return node; }
  function disable(a, on) {
    if (on) { a.setAttribute('aria-disabled', 'true'); a.classList.add('sui-mod-disabled'); }
    else { a.removeAttribute('aria-disabled'); a.classList.remove('sui-mod-disabled'); }
    return a;
  }
  /* btn('RENT', 'primary', act, true) starts disabled; K.disable(b, false) frees it. */
  function btn(text, mod, act, off) {
    const a = el('a', 'sui-screen-btn sui-mod-' + (mod || 'primary'), text);
    a.setAttribute('role', 'button');
    wire(a, act);
    return off ? disable(a, true) : a;
  }
  /* A badge that is pressed: a filter, a mode, an option. `act` is a function or a hash. */
  function chip(text, on, act, mod) {
    const a = el('a', 'sx-chip');
    if (typeof act === 'string') a.href = act;
    else {
      a.href = '#'; a.setAttribute('role', 'button'); a.setAttribute('aria-pressed', String(!!on));
      a.addEventListener('click', e => { e.preventDefault(); if (act) act(e); });
    }
    if (on) a.setAttribute('aria-current', 'true');
    a.append(B(text, on ? 'solid' : mod || 'default'));
    return a;
  }
  /* A line of chips; it wraps when the room is narrow. */
  const chips = (...kids) => add(el('div', 'ln sx-chips'), kids);
  /* A text action in the accent colour: link('REVISIONS', '#armada/orders/harvest'). */
  function link(text, act, t) {
    const a = wire(el('a', null), act);
    a.append(L(text, t || 'accent'));
    return a;
  }
  function back(text, act) {
    const a = wire(el('a', 'sui-nav-btn'), act);
    a.style.paddingInlineStart = '0';
    a.append(ic('chevron-left'), document.createTextNode(text));
    return a;
  }

  /* The way into a table row, as a real button in its first cell: rowDoor('BOLO', () => open(), 'Open Bolo').
     K.table(cols, rows, { onRow, rowDoor: true }) makes one from each row's first cell. */
  function rowDoor(content, act, label) {
    const a = wire(el('a', 'sx-row-door'), act);
    add(a, [typeof content === 'string' || typeof content === 'number' ? L(content, 'accent') : content]);
    if (label) a.setAttribute('aria-label', String(label));
    return a;
  }
  /* A label over its value, both read whole: they break between words, never inside one, and nothing is cut.
     lv('READINESS', 'BLIND · NO ANSWER IN WATER, LAND, AIR, SPACE') · the value may be a node. */
  function lv(k, v, t) {
    const c = el('div', 'sx-lv'), key = L(k == null ? '' : k, 'hint');
    key.classList.add('sx-lv-k');
    const val = v && v.nodeType ? (bare(v) ? LN(v, t) : v) : L(v == null || v === '' ? '—' : v, t);
    if (val.classList) val.classList.add('sx-lv-v');
    c.append(key, val);
    return c;
  }
  /* A wrapping line of them: lvs([['DRAW', K.watts(7900)], ['PLANET', K.place(id)], …]). */
  const lvs = pairs => add(el('div', 'sx-lvs'), (pairs || []).filter(Boolean).map(p => lv(p[0], p[1], p[2])));

  /* Arrangement. */
  const row = (...kids) => add(el('div', 'ln'), kids);
  const tight = (...kids) => add(el('div', 'ln sx-tight'), kids);
  /* A line of readings that goes onto a second line when the room is narrow, instead of running off the edge. */
  const flow = (...kids) => add(el('div', 'ln sx-tight sx-wrap'), kids);
  /* A reading read whole: it wraps to as many lines as it needs (a number is never cut), in a row or a table cell. */
  function whole(text, t) { const l = L(text == null || text === '' ? '—' : text, t); l.classList.add('sx-whole'); return l; }
  const col = (...kids) => add(el('div', 'col'), kids);
  const stack = (...kids) => add(el('div', 'col sx-gap'), kids);
  const bx = (...kids) => add(el('div', 'bx'), kids);
  const bxrow = (...kids) => add(el('div', 'bx sx-row'), kids);
  function grid(cols, ...kids) {
    const g = add(el('div', 'sx-grid'), kids);
    g.style.gridTemplateColumns = typeof cols === 'number' ? 'repeat(' + cols + ', minmax(0, 1fr))' : cols;
    /* kit.css folds a grid to fewer columns when the room is narrower than its columns need. */
    g.dataset.cols = typeof cols === 'number' ? String(cols) : 'own';
    return g;
  }
  /* A room that fills the panel: a column each side that scrolls on its own, `mid` between them.
     cols3(host, left, mid, right) lays it out and returns the grid; the shell clears it on the next route. */
  function cols3(host, left, mid, right) {
    host.classList.add('sx-full');
    left.classList.add('sx-side'); right.classList.add('sx-side'); mid.classList.add('sx-mid');
    const g = add(el('div', 'sx-cols3'), [left, mid, right]);
    host.append(g);
    return g;
  }
  /* A section's tag is a heading under the area (H1) and its sub-screen (H2). heading(node, 2) sets another level. */
  function heading(node, level) { node.setAttribute('role', 'heading'); node.setAttribute('aria-level', String(level || 3)); return node; }
  /* A titled card: the SUI section tag over a data card body. */
  /* A tag lays its children out with a gap between them: its words stand together in one (see alert below). */
  function tagged(title) { const t = el('span', 'sui-section-tag'); t.append(el('span', null, title)); return t; }
  function sec(title, ...kids) {
    const s = el('div', 'sx-sec');
    s.append(heading(tagged(title)), add(el('div', 'sui-data-card-body'), kids));
    return s;
  }
  function kv(k, v, t) {
    const r = tight(L(k, 'hint'), sp());
    r.classList.add('sx-kv');
    r.firstChild.classList.add('el');
    /* The label gives way when the row is narrow; its words stay on its title. */
    r.firstChild.title = String(k == null ? '' : k);
    r.append(v && v.nodeType ? (bare(v) ? LN(v, t) : v) : L(v == null ? '—' : v, t));
    return r;
  }
  /* The display face holds about eight characters in a four-across box: a reading given as
     "8 REPLICANTS" shows the number large and its words on the line under it. */
  function stat(label, value, sub, t) {
    if (typeof value === 'string' && value.length > 8) {
      const m = /^(\S{1,8})\s+(.+)$/.exec(value);
      if (m) { value = m[1]; sub = m[2] + (sub ? ' · ' + sub : ''); }
    }
    if (typeof value === 'string' && value.length > 7 && /^-?[\d,]+(\.\d+)?$/.test(value) && Math.abs(Number(value.replace(/,/g, ''))) >= 1e5) value = num(Number(value.replace(/,/g, '')));
    if (typeof value === 'string' && /^0\.0{3,}\d+$/.test(value)) value = Number(value).toExponential(1).toUpperCase();
    const b = bx(L(label, 'hint'), value && value.nodeType ? add(D('', t), [value]) : D(value, t));
    b.classList.add('sx-stat');
    if (typeof value === 'string' && value.length > 7) b.classList.add('sx-stat-long');
    if (sub) b.append(L(sub, 'hint'));
    return b;
  }

  /* A health or integrity bar says its state by colour: whole, damaged, nearly gone (a third or less). */
  const HEALTH = 'struct-health-bar-health';
  const healthTone = p => (p >= 100 ? 'accent-primary' : p * 3 <= 100 ? 'accent-destructive' : 'text-warning');
  function bar(pct, color) {
    const b = el('div', 'sui-progress-bar'), f = el('div', 'sui-progress-bar-fill');
    const p = Math.max(0, Math.min(100, Number(pct) || 0));
    b.style.alignSelf = 'stretch';
    f.style.width = p + '%';
    if (color === HEALTH) { color = healthTone(p); b.dataset.state = p >= 100 ? 'full' : p * 3 <= 100 ? 'critical' : 'damaged'; }
    if (color) f.style.backgroundColor = 'var(--' + color + ')';
    b.setAttribute('role', 'img');
    b.setAttribute('aria-label', Math.round(p) + '%');
    b.append(f);
    return b;
  }
  /* Health with its number, always: health(2, 3) → the bar coloured by state and "2 OF 3" beside it (never colour
     and length alone). An unread health is a dash. opts.width sets the bar's width in px (default 40). */
  function health(now, max, opts) {
    const a = Number(now), m = Number(max);
    if (now == null || now === '' || !Number.isFinite(a) || !(m > 0)) { const none = tight(L('—', 'hint')); none.classList.add('sx-health'); return none; }
    const p = Math.max(0, Math.min(100, a / m * 100)), b = bar(p, HEALTH), w = el('span', 'sx-health-bar');
    w.style.width = ((opts && opts.width) || 40) + 'px'; w.append(b);
    const word = a <= 0 ? 'DESTROYED' : a >= m ? 'FULL' : p * 3 <= 100 ? 'CRITICAL' : 'DAMAGED';
    b.setAttribute('aria-label', 'Health ' + a + ' of ' + m + ', ' + word.toLowerCase());
    const out = tight(w, L(a + ' OF ' + m, a >= m ? null : p * 3 <= 100 ? 'destructive' : 'warning'));
    out.classList.add('sx-health'); out.dataset.state = word.toLowerCase(); out.title = word;
    return out;
  }
  /* Charge → how many of the battery's five chunks are lit (the game's thresholds). */
  function charge(c) {
    const n = Number(c);
    if (c == null || c === '' || !Number.isFinite(n)) return 0;
    const t = [0, 1, 2, 3, 5, 8];
    for (let i = 0; i < t.length; i++) if (n <= t[i]) return i;
    return 5;
  }
  /* The five-chunk charge battery. */
  function bat(n) {
    const b = el('span', 'sui-battery');
    b.setAttribute('role', 'img');
    b.setAttribute('aria-label', 'Charge ' + n + ' of 5');
    for (let i = 0; i < 5; i++) b.append(el('span', 'sui-battery-chunk' + (i < n ? ' sui-mod-filled' : '')));
    return b;
  }

  /* A portrait. `attrs` is the player's pfp attributes (StructsPfp draws them);
     without them, or for a replicant, the member glyph stands in. */
  function pp(attrs, size) {
    const s = el('span', 'pp');
    s.style.width = s.style.height = (size || 24) + 'px';
    const glyph = () => { s.classList.add('sx-icon'); s.replaceChildren(ic('member')); };
    const P = window.StructsPfp, json = typeof attrs === 'string' ? attrs : attrs ? JSON.stringify(attrs) : '';
    let drawn = false;
    if (json && P && typeof P.fillPortrait === 'function') {
      try {
        P.fillPortrait(s, json, () => { const img = document.createElement('img'); img.alt = ''; img.onerror = glyph; return img; }, '../');
        drawn = s.childNodes.length > 0;
      } catch (e) { drawn = false; }
    }
    if (!drawn) glyph();
    return s;
  }
  function ibox(icon, color, size) {
    const s = el('span', 'pp sx-icon');
    s.style.width = s.style.height = (size || 22) + 'px';
    if (color) s.style.color = 'var(--' + color + ')';
    s.append(ic(icon));
    return s;
  }

  /* The message icon. count: '' quiet, '3' unread, '@1' named you, 'LIVE'. */
  function door(count, mod, act, label) {
    const a = wire(el('a', 'door' + (count ? ' sx-has' : '')), act);
    a.setAttribute('aria-label', (label || 'Messages') + (count ? ': ' + count : ''));
    a.append(ic('phone'));
    if (count) a.append(B(count, mod || 'default'));
    return a;
  }
  /* The planet icon at a row's end: the map of that person's planet. Absent (null) when no planet id is known.
     planetDoor('2-223') · planetDoor('2-223', 'Map of Kestrel\'s planet 2-223') · planetDoor('2-223', null, act) */
  function planetDoor(planetId, label, act) {
    const id = String(planetId == null ? '' : planetId).trim();
    if (!/^2-\d{1,9}$/.test(id)) return null;
    const a = wire(el('a', 'door sx-planet-door'), act || (() => { const r = window.Shell && window.Shell.map ? window.Shell.map(id) : null; if (r && r.catch) r.catch(e => { if (window.Kit.say) window.Kit.say('Map of ' + id + ': ' + String((e && e.message) || e)); }); }));
    /* The planet by its name where it has one ("Map of Oymop Major · 2-223"); a caller's own label says the id, and gains the name. */
    const say = () => { const n = places.name(id) || places.by(id), text = label ? (n && label.includes(id) && !label.includes(n) ? label.replace(id, n + ' \u00b7 ' + id) : label) : 'Map of ' + (n ? n + ' \u00b7 ' + id : id); a.setAttribute('aria-label', text); a.title = text; return !!n; };
    if (!say()) placeLate(id, say);
    a.dataset.planet = id;
    a.append(ic('planet'));
    return a;
  }
  /* The doors at the end of a row that is a PERSON, the same everywhere: the map of their planet (absent when no
     planet id is known; the first to go when the table is narrow) and their messages.
     personDoors('1-61', '2-223', 'Tern') → [planet door | null, message door]; use it as K.table's opts.doors. */
  function personDoors(id, planetId, name, said) {
    const pid = String(id == null ? '' : id).trim();
    if (!/^1-\d{1,9}$/.test(pid)) return [planetDoor(planetId)];
    /* `said` is the name as the caller already shows it (Messages' stand-in while names are hidden). */
    const shown = said || (window.Shell && window.Shell.named ? window.Shell.named(name, pid) : name || pid);
    return [planetDoor(planetId, 'Map of ' + shown + '\u2019s planet ' + String(planetId == null ? '' : planetId).trim()),
      door('', null, () => (window.Shell && window.Shell.talk ? window.Shell.talk(pid) : null), 'Message ' + shown)];
  }
  function dot(state) {
    const d = el('span', 'dot' + (state === 'here' ? ' sx-here' : state === 'away' ? ' sx-away' : ''));
    d.setAttribute('aria-label', state || 'off');
    return d;
  }

  /* A real table. cols: [[name, width%]]; rows: arrays of text or nodes, the
     first cell is the row header. opts.doors(row, i) → node adds the message
     icon column; opts.onRow(i) makes rows clickable; opts.on = selected index. */
  function table(cols, rows, opts) {
    opts = opts || {};
    const t = el('table', 't'), head = el('tr');
    for (const [name, w] of cols) {
      const th = el('th', 'sui-text-label', name);
      th.scope = 'col';
      if (w) th.style.width = w + '%';
      head.append(th);
    }
    if (opts.doors) { const th = el('th'); th.scope = 'col'; th.setAttribute('aria-label', 'Map and messages'); th.style.width = '1%'; th.style.padding = '0'; head.append(th); }
    const body = el('tbody');
    rows.forEach((r, i) => {
      const tr = el('tr', opts.on === i ? 'sx-on' : null);
      r.forEach((c, j) => {
        const cell = el(j ? 'td' : 'th', 'sui-text-label');
        if (!j) cell.scope = 'row';
        /* A cell carries its column's name for assistive tech (and for a layout that stacks its cells). */
        if (cols[j] && cols[j][0]) cell.dataset.col = String(cols[j][0]);
        add(cell, [c == null ? '—' : c]);
        tr.append(cell);
      });
      /* opts.doors(row, i) → one door, or several ([K.planetDoor(planet), K.door(…)]; nulls are skipped). They stay on
         one line; when the table is narrow the planet door is the first to go (kit.css). */
      if (opts.doors) { const td = el('td', 'sx-door'), line = el('span', 'sx-doors'); add(line, [opts.doors(r, i)]); if (line.childNodes.length) td.append(line); tr.append(td); }
      /* opts.rowDoor (or a first cell that already holds a K.rowDoor): the BUTTON is in the first cell and the row
         stays a table row, so its cells keep their row and column context. A press anywhere on the row still acts. */
      if (opts.onRow && opts.rowDoor && tr.cells[0] && !tr.cells[0].querySelector('.sx-row-door, a, button, input')) {
        const cell = tr.cells[0], said = opts.rowName ? opts.rowName(r, i) : '';
        const b = rowDoor([...cell.childNodes], () => opts.onRow(i), said || 'Open ' + cell.textContent.trim());
        cell.append(b);
      }
      const doorIn = opts.onRow ? tr.cells[0] && tr.cells[0].querySelector('.sx-row-door') : null;
      if (doorIn) {
        tr.classList.add('sx-row-acts');
        if (opts.on === i) doorIn.setAttribute('aria-current', 'true');
        tr.addEventListener('click', e => { if (!e.target.closest('a,button,input,label')) opts.onRow(i); });
      } else if (opts.onRow) {
        /* A row that acts is a button named by what it holds (opts.rowName(row, i) → words, for a better name). */
        tr.tabIndex = 0;
        /* …unless it holds a control of its own (a selection checkbox): a button is never nested in a button, so the
           row stays a table row that can be pressed, and its checkbox is its own control. */
        if (!tr.querySelector('input, select, textarea')) tr.setAttribute('role', 'button');
        const said = opts.rowName ? opts.rowName(r, i) : '';
        /* Each value is said with its column's name ("ORE 149, STRUCTS 25"); the row header leads, unnamed. */
        tr.setAttribute('aria-label', String(said || [...tr.cells].map((c, j) => { const v = (c.getAttribute('aria-label') || c.textContent).trim(), col = j && cols[j] ? String(cols[j][0] || '').trim() : ''; return v && v !== '—' ? (col ? col + ' ' : '') + v : ''; }).filter(Boolean).join(', ')));
        if (opts.on === i) tr.setAttribute('aria-current', 'true');
        tr.addEventListener('click', e => { if (!e.target.closest('a,button,input,label')) opts.onRow(i); });
        tr.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target === tr) { e.preventDefault(); opts.onRow(i); } });
      }
      body.append(tr);
    });
    t.append(add(el('thead'), [head]), body);
    const wrap = el('div', 'sx-scroll-x');
    wrap.append(t);
    if (opts.label) t.setAttribute('aria-label', opts.label);
    return more(wrap);
  }

  /* A strip that scrolls sideways inside itself says so: an edge is marked while there is more that way. */
  function more(wrap) {
    const mark = () => {
      /* A table too wide for its room first gives up the map doors at its rows' ends (kit.css .sx-no-planet); it keeps
         them off until it is drawn again, so the two states never chase each other. */
      if (wrap.scrollWidth - wrap.clientWidth > 1 && !wrap.classList.contains('sx-no-planet') && wrap.querySelector('.sx-planet-door')) wrap.classList.add('sx-no-planet');
      const max = wrap.scrollWidth - wrap.clientWidth, at = Math.abs(wrap.scrollLeft);
      wrap.classList.toggle('sx-more-end', max > 1 && at < max - 1);
      wrap.classList.toggle('sx-more-start', max > 1 && at > 1);
      if (max > 1) { wrap.tabIndex = 0; wrap.setAttribute('role', 'group'); if (!wrap.hasAttribute('aria-label')) wrap.setAttribute('aria-label', 'Table, scrolls sideways'); }
      else if (wrap.getAttribute('role') === 'group') { wrap.removeAttribute('tabindex'); wrap.removeAttribute('role'); }
    };
    wrap.addEventListener('scroll', mark, { passive: true });
    if (typeof ResizeObserver === 'function') { try { new ResizeObserver(mark).observe(wrap); } catch (e) { /* the strip still scrolls */ } }
    else setTimeout(mark, 0);
    return wrap;
  }

  /* Form pieces. `kind` is checkbox or radio. */
  let seq = 0;
  function chk(label, on, change, kind, name) {
    kind = kind || 'checkbox';
    const id = 'sx-f' + (++seq), w = el('div', 'sui-' + kind + '-container');
    const i = el('input', 'sui-' + kind);
    i.type = kind; i.id = id; i.checked = !!on;
    if (name) i.name = name;
    if (change) i.addEventListener('change', () => change(i.checked));
    const lab = el('label', null, label);
    lab.htmlFor = id;
    w.append(i, el('span', 'sui-' + kind + '-display'), lab);
    return w;
  }
  /* options: [[id, label]] or [id, label, {disabled: true}] for an entry that cannot be picked (drawn shut). */
  function radios(name, options, value, change) {
    return options.map(([id, label, o]) => {
      const c = chk(label, id === value, on => { if (on && change) change(id); }, 'radio', name);
      if (o && o.disabled) c.querySelector('input').disabled = true;
      return c;
    });
  }
  function input(label, placeholder, value, change) {
    const w = el('label', 'sui-input-text'), i = el('input', 'sui-text-label');
    i.type = 'text'; i.placeholder = placeholder || ''; i.value = value == null ? '' : value;
    i.setAttribute('aria-label', label);
    if (change) i.addEventListener('input', () => change(i.value));
    w.append(i);
    w.field = i;
    return w;
  }
  /* A text field that takes the width its row gives it (SUI sizes the bare input by its character count). */
  function entry(label, placeholder, value, change) {
    const w = input(label, placeholder, value, change);
    w.classList.add('sx-fill');
    return w;
  }
  /* A compact number field: the stepper, reporting on every keystroke as well. */
  function field(label, value, change, min, max) {
    const s = step(value, label, v => change(Number(v) || 0), min == null ? 0 : min, max);
    s.field.style.width = '48px';
    s.field.addEventListener('input', () => { if (s.field.value !== '') change(Number(s.field.value) || 0); });
    return s;
  }
  function step(value, label, change, min, max) {
    const w = el('div', 'sui-input-stepper'), i = el('input', 'sui-text-label');
    i.type = 'number'; i.value = value; i.style.width = '40px';
    i.setAttribute('aria-label', label);
    let last = value;
    const set = v => {
      if (min != null) v = Math.max(min, v);
      if (max != null) v = Math.min(max, v);
      i.value = last = v;
      if (change) change(v);
    };
    const mk = (icon, aria, d) => {
      const b = el('button', 'sui-screen-btn sui-mod-secondary');
      b.type = 'button'; b.setAttribute('aria-label', aria);
      b.append(el('i', 'sui-icon sui-icon-md icon-' + icon));
      b.addEventListener('click', () => set((Number(i.value) || 0) + d));
      return b;
    };
    /* Emptied, or no number, or below nothing: the last figure stands. Zero is often "no limit", never a slip. */
    i.addEventListener('change', () => { const v = i.value.trim() === '' ? NaN : Number(i.value); set(Number.isFinite(v) && !(v < 0 && min != null && min >= 0) ? v : last); });
    w.append(mk('subtract', 'Less', -1), i, mk('add', 'More', 1));
    w.field = i;
    return w;
  }

  function alert(text, mod, icon) {
    const a = el('div', 'sui-message-inline-alert sui-mod-' + (mod || 'destructive'));
    a.setAttribute('role', mod === 'default' ? 'status' : 'alert');
    /* The kit lays this box's children out as a column, and a figure's unit or an id's link is a node of its own: the words
       stand in one line of their own, or "SENT 1,000g TO 1-25" comes apart into four rows. */
    const words = el('div', 'sui-message-inline-alert-text sui-text-label'); words.append(el('span', null, text));
    a.append(ic(icon || 'alert', 'md'), words);
    return a;
  }

  /* Charts: a stepped line and bars, drawn from the tokens. */
  function stepline(vals, h, color, label) {
    const w = 200, n = vals.length || 1, mx = Math.max(...vals, 1), dx = w / n;
    h = h || 40;
    let d = '';
    vals.forEach((v, i) => {
      const y = Math.round(h - 2 - (v / mx) * (h - 4));
      d += (i ? 'V' + y : 'M0 ' + y) + 'H' + Math.round((i + 1) * dx);
    });
    const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path');
    svg.setAttribute('class', 'sx-chart'); svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h); svg.setAttribute('height', h);
    svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('shape-rendering', 'crispEdges');
    svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', label || 'Chart');
    p.setAttribute('d', d); p.setAttribute('fill', 'none'); p.setAttribute('stroke', 'var(--' + (color || 'accent-primary') + ')'); p.setAttribute('stroke-width', '2');
    svg.append(p);
    return svg;
  }
  function bars(vals, h, color, label) {
    h = h || 40;
    const mx = Math.max(...vals, 1), b = el('div', 'sx-bars');
    b.style.height = h + 'px';
    b.setAttribute('role', 'img'); b.setAttribute('aria-label', label || 'Chart');
    for (const v of vals) {
      const i = el('i');
      i.style.height = Math.max(2, Math.round((v / mx) * h)) + 'px';
      if (color) i.style.background = 'var(--' + color + ')';
      b.append(i);
    }
    return b;
  }

  /* States every room needs: waiting, nothing here, could not read. */
  /* Waiting. It is said once to a screen reader, and a wait that is still a wait after STUCK_MS offers RETRY:
     loading('READING THE GRID', { retry: fn }) names what to run again; without one the shell's own retry
     (Kit.stuck, the screen drawn again) is offered, so no screen spins for ever. opts.quiet: no announcement. */
  const STUCK_MS = 20000;
  function loading(what, opts) {
    opts = opts || {};
    const words = what || 'READING', n = tight(ic('in-progress', 'sm', 'text-hint'), L(words, 'hint'));
    n.classList.add('sx-loading');
    n.setAttribute('role', 'status');
    setTimeout(() => { if (n.isConnected && !opts.quiet && window.Kit.say) window.Kit.say(words); }, 0);
    setTimeout(() => {
      if (!n.isConnected) return;
      const retry = opts.retry || (window.Kit.stuck && window.Kit.stuck(n));
      n.classList.add('sx-stuck');
      n.lastChild.textContent = up(words) + ' · STILL WAITING';
      if (retry) n.append(sp(), link('RETRY', retry));
      if (window.Kit.say) window.Kit.say(words + ' is taking long.' + (retry ? ' Retry is available.' : ''));
    }, opts.after || STUCK_MS);
    return n;
  }
  const empty = text => tight(L(text, 'hint'));
  /* failed(e, retry, true) is the narrow form: the retry sits under the words (a card, a side column, the dock). */
  function failed(error, retry, narrow) {
    const a = alert(up(String((error && error.message) || error || 'Unavailable')).slice(0, 80), 'destructive');
    if (!retry) return a;
    return narrow ? col(a, tight(link('TRY AGAIN', retry))) : row(a, sp(), btn('TRY AGAIN', 'secondary', retry));
  }
  /* A card: the section tag, tools and a state word over a body of a fixed height.
     Returns the node with its parts (.tag .tools .state .body); node.tone('warning' | 'destructive' | '') frames it. */
  function card(title, height) {
    const tag = heading(tagged(title)), tools = tight(), state = L('', 'hint'), head = tight(tag, sp(), tools, state);
    const body = el('div', 'sui-data-card-body sx-card-body'), node = col(head, body);
    node.classList.add('sx-flush', 'sx-card');
    if (height) body.style.height = height + 'px';
    node.tone = t => { node.classList.toggle('sx-warn', t === 'warning'); node.classList.toggle('sx-bad', t === 'destructive'); return node; };
    return Object.assign(node, { tag, tools, state, body });
  }

  /* Numbers. Rooms pass raw readings; these make them fit a label. */
  function num(v) {
    const n = Number(v);
    if (v == null || v === '' || !Number.isFinite(n)) return '—';
    const a = Math.abs(n);
    if (a >= 1e9) return (n / 1e9).toFixed(1) + 'B';
    if (a >= 1e6) return (n / 1e6).toFixed(1) + 'M';
    if (a >= 1e5) return Math.round(n / 1e3) + 'K';
    return (Math.round(n) || 0).toLocaleString('en-US');
  }
  /* A pair of readings with their unit on each: pairW('141M/166M') → "141 MW / 166 MW" (the game's own HUD writes
     watts as a bare "141M/166M"). Text that is not such a pair is returned as it came, in capitals. */
  function wattsPair(text) {
    const m = /^\s*([\d.,]+)\s*([KMG]?)W?\s*\/\s*([\d.,]+)\s*([KMG]?)W?\s*$/i.exec(String(text == null ? '' : text));
    if (!m) return up(text == null || text === '' ? '—' : text);
    return m[1] + ' ' + m[2].toUpperCase() + 'W / ' + m[3] + ' ' + m[4].toUpperCase() + 'W';
  }
  /* Power arrives in milliwatts. watts(1500) → node "1.5W"; use with U-style unit. */
  function watts(mw) {
    const n = Number(mw);
    if (mw == null || !Number.isFinite(n)) return L('—');
    const w = n / 1000;
    if (Math.abs(w) >= 1e6) return U((w / 1e6).toFixed(1), 'MW');
    if (Math.abs(w) >= 1e3) return U((w / 1e3).toFixed(1), 'KW');
    return U(w >= 10 ? String(Math.round(w)) : w.toFixed(1).replace(/\.0$/, ''), 'W');
  }
  function ago(ms) {
    if (!ms) return '—';
    const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
    return span(s);
  }
  /* ONE way to write a length of time, everywhere: 45 S · 9 MIN · 3 H · 64 D. (A bare M is millions, never minutes.) */
  function span(seconds) {
    const s = Math.max(0, Math.round(Number(seconds) || 0));
    if (s < 60) return s + ' S';
    if (s < 3600) return Math.round(s / 60) + ' MIN';
    if (s < 86400) return Math.round(s / 3600) + ' H';
    return Math.round(s / 86400) + ' D';
  }
  /* How long ago, as words: "JUST NOW" inside a minute, else "9 MIN AGO". An unknown time is a dash. */
  function agoWords(ms) {
    if (!ms) return '—';
    const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
    return s < 60 ? 'JUST NOW' : span(s) + ' AGO';
  }
  /* ── ALPHA, IN GRAMS ── ONE way to write it, everywhere (owner 2026-12-18; the game's own NumberFormatter.formatGrams):
     1 Alpha = 1 g, 1 ualpha = 1 µg. The figure, then its unit in the game's small type (<small class="sui-unit">) that keeps
     its case: "1.25kg", "309mg", "12µg" — Mg (megagram) never reads as mg. The pixel face has no α; no screen draws it.
     The arithmetic is units.js (StructsUnits.fmtGrams & co.); a window that does not load it (the ⌘K menu, the simulator)
     uses the exact twin below, which units.test.mjs holds to the same answers.
       K.alpha(v, t, {exact, signed})   v in Alpha (= grams; a number or a decimal string)
       K.grams(u, t, {exact, signed})   u in ualpha (= µg; a number, digit string or BigInt)
       K.alphaWord(v, opts) / K.gramsWord(u, opts)   the same as one string ("25g"), for a verb or a ticket row
       K.alphaText(text, t)             a figure the backend wrote ("3.51Kα", "240.43kg") as the same node
       K.gramsIn(text, {exact})         every "<figure>α" in a string, as grams (a reading; exact: a whole figure keeps
                                        every digit, for what a person typed: chat prose)
     Reading (default): two decimals TRUNCATED on the largest rung that fits, ".00" dropped, the exact figure on its title
     when the two differ. exact: every digit ("2,418.25g", "250mg", "1µg"), never rounded: tickets, inputs, LEAVES lines.
     Every other label, tile, table cell and reading is a reading. */
  const MASS = window.StructsUnits && window.StructsUnits.gramsInText ? window.StructsUnits : (function () {
    const UNITS = ['\u00b5g', 'mg', 'g', 'kg', 'Mg', 'Gg', 'Tg', 'Pg'], K3 = 1000n, G = K3 * K3;
    const micro = v => { if (typeof v === 'bigint') return v; if (v == null || v === '' || typeof v === 'boolean') return null; const t = String(v).trim().replace(/,/g, ''); if (/^[-+]?\d+$/.test(t)) return BigInt(t.replace(/^\+/, '')); const n = Number(t); return Number.isFinite(n) ? BigInt(Math.round(n)) : null; };
    const microOfAlpha = v => {
      if (typeof v === 'bigint') return v * G;
      if (v == null || v === '' || typeof v === 'boolean') return null;
      const t = typeof v === 'number' ? (Number.isFinite(v) ? String(v) : '') : String(v).trim().replace(/,/g, '');
      if (/e/i.test(t)) { const n = Number(t); return Number.isFinite(n) ? BigInt(Math.round(n * 1e6)) : null; }
      const m = /^([-+]?)(\d*)(?:\.(\d*))?$/.exec(t);
      if (!m || (!m[2] && !m[3])) return null;
      const u = BigInt(m[2] || '0') * G + BigInt(((m[3] || '') + '000000').slice(0, 6));
      return m[1] === '-' ? -u : u;
    };
    const group = d => String(d).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    const parts = (u, o) => {
      o = o || {};
      if (u == null) return null;
      const neg = u < 0n, m = neg ? -u : u, sign = neg ? '-' : o.signed ? '+' : '';
      if (m === 0n) return { value: (o.signed ? '+' : '') + '0', unit: 'g' };
      if (o.exact) {
        if (m < K3) return { value: sign + m, unit: UNITS[0] };
        const base = m < G ? K3 : G, frac = m % base;
        return { value: sign + group(m / base) + (frac ? '.' + String(frac).padStart(String(base).length - 1, '0').replace(/0+$/, '') : ''), unit: base === G ? 'g' : 'mg' };
      }
      let r = 0;
      while (r < UNITS.length - 1 && m >= K3 ** BigInt(r + 1)) r++;
      if (!r) return { value: sign + m, unit: UNITS[0] };
      const h = m / 10n ** BigInt(3 * r - 2), w = h / 100n, f = h % 100n;
      return { value: sign + (f ? w + '.' + String(f).padStart(2, '0') : String(w)), unit: UNITS[r] };
    };
    const FIG = /(^|[^\w.])([-\u2212+]?)(\d[\d,]*(?:\.\d+)?|\.\d+)\s?([KkMBTm\u03bc\u00b5u]?)\s?[\u03b1\u0391](?![A-Za-z\u0391-\u03c9])/g;
    const SC = { '': [1n, 1n], K: [K3, 1n], k: [K3, 1n], M: [G, 1n], B: [G * K3, 1n], T: [G * G, 1n], m: [1n, K3], '\u03bc': [1n, G], '\u00b5': [1n, G], u: [1n, G] };
    const gramsInText = (text, o) => { const s = String(text == null ? '' : text), exact = !!(o && o.exact); return !/[\u03b1\u0391]/.test(s) ? s : s.replace(FIG, (all, lead, sign, fig, pre) => { const u = microOfAlpha(fig), sc = SC[pre]; if (u == null || !sc) return all; const p = parts(u * sc[0] / sc[1], exact && !pre ? { exact: true } : undefined); return lead + (p.value === '0' ? '' : sign) + p.value + p.unit; }); };
    return { MASS_UNITS: UNITS, gramsParts: (u, o) => parts(micro(u), o), gramsPartsOfAlpha: (v, o) => parts(microOfAlpha(v), o), gramsInText };
  })();
  const MASS_NAME = { '\u00b5g': 'micrograms', mg: 'milligrams', g: 'grams', kg: 'kilograms', Mg: 'megagrams', Gg: 'gigagrams', Tg: 'teragrams', Pg: 'petagrams' };
  /* The node: the figure, then the unit in small type. (A figure that rounds to nothing is 0, never "-0".) A reading that
     is not the whole amount carries the exact one on its title ("211.76kg" → "211,766.039988g of Alpha"). */
  function massNode(p, t, of, exact) {
    const out = el('span', 'sui-text-label sx-alpha' + (t ? ' sui-text-' + t : ''), p ? p.value.replace(/^[-\u2212](0(?:\.0+)?)$/, '$1') : '\u2014');
    if (p) { out.append(el('small', 'sui-unit sx-g', p.unit)); out.setAttribute('aria-label', out.firstChild.nodeValue + ' ' + (MASS_NAME[p.unit] || p.unit) + (of == null ? ' of Alpha' : of)); out.setAttribute('role', 'text'); }
    if (p && exact && microOfParts(exact) !== microOfParts(p)) out.title = exact.value + exact.unit + ' of Alpha';
    return out;
  }
  /* What a written figure says, in µg ("211.76kg" → 211760000000n), to tell a reading that dropped digits from one that
     did not ("1kg" is all of 1,000g: no title). */
  function microOfParts(p) {
    const rung = MASS.MASS_UNITS.indexOf(p.unit), m = /^[-\u2212+]?([\d,]+)(?:\.(\d+))?$/.exec(p.value);
    if (rung < 0 || !m) return p.value + p.unit;
    const places = 3 * rung, frac = (m[2] || '').padEnd(places, '0');
    if (frac.length > places) return p.value + p.unit;
    return String(BigInt(m[1].replace(/,/g, '')) * 10n ** BigInt(places) + BigInt(frac || '0'));
  }
  const exactOf = (opts, f) => (opts && opts.exact ? null : f(Object.assign({}, opts, { exact: true })));
  const alpha = (v, t, opts) => massNode(MASS.gramsPartsOfAlpha(v, opts), t, undefined, exactOf(opts, o => MASS.gramsPartsOfAlpha(v, o)));
  const grams = (u, t, opts) => massNode(MASS.gramsParts(u, opts), t, undefined, exactOf(opts, o => MASS.gramsParts(u, o)));
  const said = p => (p ? p.value + p.unit : '\u2014');
  const alphaWord = (v, opts) => said(MASS.gramsPartsOfAlpha(v, opts));
  const gramsWord = (u, opts) => said(MASS.gramsParts(u, opts));
  const gramsIn = (text, opts) => MASS.gramsInText(text, opts);
  /* A gram figure in text: "1.25kg", "-309 mg". Case-sensitive on purpose: MG and Mg and mg are three answers. */
  const MASS_FIG = '(\\d[\\d,]*(?:\\.\\d+)?)\\s?(\\u00b5g|\\u03bcg|mg|kg|Mg|Gg|Tg|Pg|g)(?![A-Za-z\\u00b5\\u03bc])';
  /* A figure the backend already wrote ("3.51Kα", "240.43kg", "+2g"): the same node K.alpha makes. Other text is a plain label. */
  function alphaText(text, t) {
    const raw = gramsIn(String(text == null ? '' : text).trim()), m = new RegExp('^([-\\u2212+]?)' + MASS_FIG + '$').exec(raw);
    if (!m) return L(raw || '\u2014', t);
    return massNode({ value: m[1] + m[2], unit: m[3] === '\u03bcg' ? '\u00b5g' : m[3] }, t, '');
  }
  function clock(seconds) {
    const s = Math.max(0, Math.round(Number(seconds) || 0));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }
  /* ONE table of struct names, for every screen that lists structs (the map, Armada ▸ Behaviours, a dossier).
     The full name is the chain's own (type_name / class_name), in capitals; the short form is fixed here, never
     cut by the layout: structName('Planetary Defense Cannon') → 'PLANETARY DEFENSE CANNON',
     structName('Planetary Defense Cannon', true) → 'DEF CANNON'. An unknown name is returned whole. */
  const STRUCT_SHORT = {
    'command ship': 'CMD SHIP', 'battleship': 'BATTLESHIP', 'starfighter': 'STARFIGHTER', 'frigate': 'FRIGATE', 'pursuit fighter': 'PURSUIT FTR',
    'stealth bomber': 'STEALTH BMR', 'high altitude interceptor': 'INTERCEPTOR', 'mobile artillery': 'ARTILLERY', 'tank': 'TANK', 'sam launcher': 'SAM',
    'cruiser': 'CRUISER', 'destroyer': 'DESTROYER', 'submersible': 'SUB', 'ore extractor': 'EXTRACTOR', 'ore refinery': 'REFINERY',
    'orbital shield generator': 'ORB SHIELD', 'jamming satellite': 'JAMMER', 'ore bunker': 'BUNKER', 'planetary defense cannon': 'DEF CANNON',
    'field generator': 'FIELD GEN', 'continental power plant': 'POWER PLANT', 'world engine': 'WORLD ENGINE',
  };
  function structName(name, short) {
    const full = String(name == null ? '' : name).replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (!full) return '—';
    return short ? STRUCT_SHORT[full.toLowerCase()] || up(full) : up(full);
  }
  /* How a raid ended, in words: {result, cause, won} where won is 'raider', 'defender' or ''. */
  const RAID_END = {
    raidSuccessful: { result: 'RAIDER WON', cause: 'SHIELD BROKEN, ORE TAKEN', won: 'raider' },
    attackerDefeated: { result: 'DEFENDER WON', cause: 'RAIDING FLEET DEFEATED', won: 'defender' },
    attackerRetreated: { result: 'RAIDER WITHDREW', cause: 'FLEET RECALLED', won: 'defender' },
    demilitarized: { result: 'RAID VOID', cause: 'DEFENDER LEFT THE PLANET', won: '' },
    initiated: { result: 'RAID BEGUN', cause: '', won: '' }, ongoing: { result: 'RAID UNDER WAY', cause: '', won: '' },
    shieldsVulnerable: { result: 'RAID UNDER WAY', cause: 'SHIELD OPEN', won: '' },
  };
  const raidEnd = status => RAID_END[status] || { result: up(String(status || '—').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ')), cause: '', won: '' };
  /* A raid's result coloured by whose side won it (#62): primary when our side came out ahead (attacking or defending),
     destructive when theirs did; a raid with no winner (withdrew, void) or one we are on both sides of, plain.
     side: 'attacker' | 'defender' (our side in it). */
  const raidTone = (status, side) => {
    if (status !== 'raidSuccessful' && status !== 'attackerDefeated') return '';
    if (side !== 'attacker' && side !== 'defender') return '';
    return (status === 'raidSuccessful') === (side === 'attacker') ? 'primary' : 'destructive';
  };
  /* Labels are caps, but α (Alpha) and μ (micro) are symbols, not letters: they keep their case. */
  /* Only characters the pixel face draws: curly quotes become straight ones ("SABLE’S" read as "SABLES"), an
     approximation is "~1 MIN" (≈ drew as a dash), a count "3×" is "3 TIMES". A range a screen builds is written
     K.range(a, b): "250 W TO 3.2 KW" (an en dash between figures read as an id). */
  /* An accented Latin letter the face lacks (Á É Ñ Ü Ç …) is written as its plain letter: NFD, then the combining marks
     dropped ("Galáctica" → "Galactica"); a few with no decomposition by their usual stand-in (Ø → O, Ł → L, ß → ss).
     A letter with no plain base (Hangul "우주상사", kana, CJK, Greek) is left for K.wide. */
  const FOLD_ODD = { '\u00d8': 'O', '\u00f8': 'o', '\u0141': 'L', '\u0142': 'l', '\u0110': 'D', '\u0111': 'd', '\u00d0': 'D', '\u00f0': 'd', '\u00c6': 'AE', '\u00e6': 'ae',
    '\u0152': 'OE', '\u0153': 'oe', '\u00df': 'ss', '\u1e9e': 'SS', '\u0126': 'H', '\u0127': 'h', '\u0131': 'i', '\u00de': 'TH', '\u00fe': 'th' };
  const FOLDABLE = /[\u00c0-\u024f\u1e00-\u1eff]|[A-Za-z][\u0300-\u036f]+/g;
  const fold = s => String(s == null ? '' : s).replace(FOLDABLE, ch => {
    if (FOLD_ODD[ch]) return FOLD_ODD[ch];
    const base = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return /^[A-Za-z]+$/.test(base) ? base : ch;
  });
  const glyphs = s => fold(s.replace(/[\u2018\u2019\u201b\u2032]/g, "'").replace(/[\u201c\u201d\u201f\u2033]/g, '"').replace(/\u2248\s*/g, '~')
    .replace(/(\d)\s*\u00d7(?![\d\w])/g, '$1 TIMES').replace(/(\d[\d.,]*\s*[A-Za-z\u03b1\u03bc%]{0,3})\s*\u2013\s*(?=[~\d])/g, '$1 TO '));
  const GLYPH_TEST = /[\u2018\u2019\u201b\u2032\u201c\u201d\u201f\u2033\u2248\u00d7\u00c0-\u024f\u1e00-\u1eff]|[A-Za-z][\u0300-\u036f]|\d\s*[A-Za-z\u03b1\u03bc%]{0,3}\s*\u2013\s*[~\d]/;
  /* A gram unit after its figure keeps its case through the capitals ("1.25kg", never "1.25KG": MG would be mg or Mg),
     and any α figure that reaches a label is said in grams first. */
  const UNIT_SPLIT = new RegExp('(\\d\\s?(?:\\u00b5g|\\u03bcg|mg|kg|Mg|Gg|Tg|Pg|g)(?![A-Za-z\\u00b5\\u03bc]))');
  const capsKeepUnits = s => s.split(UNIT_SPLIT).map((part, i) => (i % 2 ? part : part.toUpperCase())).join('');
  const up = s => glyphs(capsKeepUnits(gramsIn(String(s == null ? '' : s))).replace(/\u0391/g, '\u03b1').replace(/\u039c/g, '\u03bc'));
  const range = (a, b) => up(String(a == null ? '' : a).trim() + ' TO ' + String(b == null ? '' : b).trim());
  /* replaceChildren that flattens and drops empty children (the native one prints "null"). */
  function put(node, ...kids) { node.replaceChildren(); return add(node, kids); }

  /* Alpha is said in grams and its unit keeps its case, wherever text lands in this window (a backend refusal, a figure a room
     wrote by hand, textContent set after the node was built). The label face is capitalised by CSS, so: an α figure becomes
     grams ("25α" → "25g"), a lone α the word ALPHA, and every gram unit after a figure is put in the game's small unit type
     (kit.css .sx-g keeps its case: "1.25kg", never "1.25KG"). μ elsewhere keeps its case in a span of its own. */
  const MARKS = /[\u03b1\u03bc\u0391]|\d\s?(?:\u00b5g|\u03bcg|mg|kg|Mg|Gg|Tg|Pg|g)(?![A-Za-z\u00b5\u03bc])/;
  /* The quick test over a whole subtree: its textContent runs one element's words into the next ("309mg" then "A KW" is
     "309mgA KW"), so the end-of-unit rule is left to each text node (a tile's "309mg" had kept no case: "309MG"). */
  const MARKS_ANY = /[\u03b1\u03bc\u0391]|\d\s?(?:\u00b5g|\u03bcg|mg|kg|Mg|Gg|Tg|Pg|g)/;
  const MASS_SPLIT = new RegExp(MASS_FIG, 'g');
  /* Letters the pixel faces cannot draw (Hangul, kana, Cyrillic, an accented Á): the system's face draws them, and
     at the label's 8px that cannot be read. Each WORD that holds one is put in a span drawn at a size that can
     (kit.css .sx-wide). Automatic, in the same pass; K.wide(node) does it for a node made out of sight. */
  let WIDE = null, WIDE_WORD = null;
  try { WIDE = new RegExp('[^\\P{L}A-Za-z\\u03b1\\u03bc\\u00b5\\u0391\\u039c]|\\p{M}', 'u'); WIDE_WORD = new RegExp('[^\\s\\u00b7,;:()\\[\\]/]*(?:[^\\P{L}A-Za-z\\u03b1\\u03bc\\u00b5\\u0391\\u039c]|\\p{M})[^\\s\\u00b7,;:()\\[\\]/]*', 'gu'); } catch (e) { WIDE = null; }
  const SKIP_WIDE = /^(SCRIPT|STYLE|TEXTAREA|INPUT|TITLE|OPTION|SELECT|CODE)$/;
  function wide(root) {
    if (!WIDE || !root || (root.nodeType !== 1 && root.nodeType !== 3)) return root;
    if (!WIDE.test(root.nodeType === 3 ? root.nodeValue : root.textContent)) return root;
    const texts = [];
    if (root.nodeType === 3) texts.push(root);
    else { const w = document.createTreeWalker(root, 4); let n; while ((n = w.nextNode())) texts.push(n); }
    for (const t of texts) {
      const p = t.parentNode;
      if (!p || p.nodeType !== 1 || !WIDE.test(t.nodeValue) || SKIP_WIDE.test(p.tagName) || p.isContentEditable) continue;
      /* A face that already draws them (the reading face of a message, a name set by its own rule) is left alone. */
      if (p.closest('.sx-wide, .gd-name, .sx-read, [data-own-face]')) continue;
      /* In the pixel face an accented letter is its plain one (glyphs()): only what has no plain letter is set apart. */
      if (p.closest(PIXEL)) { const f = fold(t.nodeValue); if (f !== t.nodeValue) t.nodeValue = f; if (!WIDE.test(f)) continue; }
      const frag = document.createDocumentFragment(), src = t.nodeValue;
      let at = 0, m;
      WIDE_WORD.lastIndex = 0;
      while ((m = WIDE_WORD.exec(src))) {
        if (m.index > at) frag.append(document.createTextNode(src.slice(at, m.index)));
        frag.append(el('span', 'sx-wide', m[0]));
        at = m.index + m[0].length;
        if (!m[0]) WIDE_WORD.lastIndex++;
      }
      if (!at) continue;
      if (at < src.length) frag.append(document.createTextNode(src.slice(at)));
      p.replaceChild(frag, t);
    }
    return root;
  }
  /* A name as a label, its letters drawn whatever script they are in: nm('우주상사', 'accent'). */
  function nm(text, t) { return wide(L(text == null || text === '' ? '—' : text, t)); }
  function keepMarks(root) {
    if (!root || (root.nodeType !== 1 && root.nodeType !== 3)) return;
    keepGlyphs(root);
    wide(root);
    keepIds(root);
    if (root.nodeType === 1 && !MARKS_ANY.test(root.textContent)) return;
    const texts = [];
    if (root.nodeType === 3) texts.push(root);
    else { const w = document.createTreeWalker(root, 4); let n; while ((n = w.nextNode())) texts.push(n); }
    for (const t of texts) {
      const p = t.parentNode;
      if (!p || p.nodeType !== 1 || !MARKS.test(t.nodeValue) || p.classList.contains('sx-a') || p.classList.contains('sx-g') || /^(SCRIPT|STYLE|TEXTAREA|INPUT|TITLE|OPTION|SELECT|CODE)$/.test(p.tagName) || p.isContentEditable) continue;
      /* A capital Α straight after a figure or its K/M/B is the mark, upper-cased somewhere on the way here. */
      const src = gramsIn(t.nodeValue.replace(/([\d.,KMB])\u0391/g, '$1\u03b1')).replace(/(^|[^\u0370-\u03ff])\u03b1(?![\u0370-\u03ffA-Za-z])/g, '$1Alpha');
      /* Only the capitalised faces need the unit kept apart; prose (a message, a reason) keeps its own case. */
      if (!p.closest(PIXEL)) { if (src !== t.nodeValue) t.nodeValue = src; continue; }
      const frag = document.createDocumentFragment();
      let at = 0, m, cut = false;
      MASS_SPLIT.lastIndex = 0;
      const plain = text => { for (const part of text.split(/(\u03bc)/)) { if (part === '\u03bc') { frag.append(el('span', 'sx-a', part)); cut = true; } else if (part) frag.append(document.createTextNode(part)); } };
      while ((m = MASS_SPLIT.exec(src))) {
        const u = m.index + m[0].length - m[2].length;
        plain(src.slice(at, u));
        frag.append(el('small', 'sui-unit sx-g', m[2]));
        at = u + m[2].length; cut = true;
      }
      if (!cut && at === 0) { plain(src); }
      else if (at < src.length) plain(src.slice(at));
      if (!cut) { if (src !== t.nodeValue) t.nodeValue = src; continue; }
      /* A button or a tag spaces its children apart: its words and their unit go in as one. */
      if (p.matches('.sui-screen-btn, .sui-section-tag, .sui-panel-btn')) { const one = el('span'); one.append(frag); p.replaceChild(one, t); }
      else p.replaceChild(frag, t);
    }
  }
  /* Text in the pixel face (labels, headers, badges, buttons, section tags) only uses characters that face draws, however
     it got there (a backend string, a figure a room wrote by hand): glyphs() above. Prose in the body face is left as written. */
  const PIXEL = '.sui-text-display, .sui-text-header, .sui-text-label, .sui-text-label-block, .sui-badge, .sui-section-tag, .sui-screen-btn, .sui-panel-btn, h1';
  function keepGlyphs(root) {
    if (!root || (root.nodeType !== 1 && root.nodeType !== 3)) return;
    if (!GLYPH_TEST.test(root.textContent || '')) return;
    const texts = [];
    if (root.nodeType === 3) texts.push(root);
    else { const w = document.createTreeWalker(root, 4); let n; while ((n = w.nextNode())) texts.push(n); }
    for (const t of texts) {
      const p = t.parentNode;
      if (!p || p.nodeType !== 1 || !GLYPH_TEST.test(t.nodeValue) || /^(SCRIPT|STYLE|TEXTAREA|INPUT|TITLE|OPTION)$/.test(p.tagName) || p.isContentEditable) continue;
      /* (the small face has the accents, but no curly quotes: "Didn’t" read as "Didnt") */
      const v = p.closest(PIXEL) ? glyphs(t.nodeValue) : p.closest('.fr-s') ? t.nodeValue.replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"') : t.nodeValue;
      if (v !== t.nodeValue) t.nodeValue = v;
    }
  }
  /* An id (2-8812, 11-412) is one word: it never breaks at its hyphen, wherever the text around it wraps (owner rule:
     names and ids are never cut or wrapped). Its text nodes are split so the id sits in a span that does not wrap. */
  /* An id, or any hyphenated word (LORRAINE-HAMILTON, VANTA-017): one word that never breaks at its hyphen. */
  const AN_ID = /(?:^|[^\w-])((?:10|11|[0-59])-\d{1,9}|[A-Za-z0-9\u00c0-\u024f]+(?:-[A-Za-z0-9\u00c0-\u024f]+)+(?:['\u2019][Ss](?![\w]))?)(?![\w-])/g;
  /* Words as a sentence: a capital, then small letters. In words that are not all capitals a figure's unit or coin keeps
     its own ("It costs 1 BRINE"). */
  function low(text) {
    const s = String(text == null ? '' : text), t = s ? s[0].toUpperCase() + s.slice(1).toLowerCase() : '';
    return /[a-z]{2}/.test(s) ? t.replace(/\d ?[a-z]{2,12}(?![a-z])/g, (m, i) => { const was = s.slice(i, i + m.length); return /^\d ?[A-Z]+$/.test(was) ? was : m; }) : t;
  }
  function keepIds(root) {
    if (!root || (root.nodeType !== 1 && root.nodeType !== 3)) return;
    const texts = [];
    if (root.nodeType === 3) texts.push(root);
    else { if (!/\w-\w/.test(root.textContent)) return; const w = document.createTreeWalker(root, 4); let n; while ((n = w.nextNode())) texts.push(n); }
    for (const t of texts) {
      const p = t.parentNode, src = t.nodeValue;
      if (!p || p.nodeType !== 1 || !/\w-\w/.test(src) || p.classList.contains('sx-id') || /^(SCRIPT|STYLE|TEXTAREA|INPUT|TITLE|OPTION)$/.test(p.tagName) || p.isContentEditable) continue;
      const frag = document.createDocumentFragment();
      let at = 0, m;
      AN_ID.lastIndex = 0;
      while ((m = AN_ID.exec(src))) {
        const start = m.index + m[0].length - m[1].length;
        if (start > at) frag.append(document.createTextNode(src.slice(at, start)));
        frag.append(el('span', 'sx-id', m[1]));
        at = start + m[1].length;
      }
      if (!at) continue;
      if (at < src.length) frag.append(document.createTextNode(src.slice(at)));
      p.replaceChild(frag, t);
    }
  }
  if (typeof MutationObserver === 'function') {
    const watch = () => {
      keepMarks(document.body);
      new MutationObserver(list => {
        for (const m of list) {
          if (m.type === 'characterData') keepMarks(m.target);
          else for (const n of m.addedNodes) keepMarks(n);
        }
      }).observe(document.body, { childList: true, subtree: true, characterData: true });
    };
    if (document.body) watch(); else document.addEventListener('DOMContentLoaded', watch);
  }

  /* Space presses an anchor that is a button, as it does a real one (Enter is the browser's own). */
  document.addEventListener('keydown', e => {
    if (e.key !== ' ' && e.key !== 'Spacebar') return;
    const a = e.target && e.target.closest && e.target.closest('a[role="button"], a[role="tab"], a[role="option"]');
    if (!a || a !== e.target) return;
    e.preventDefault();
    a.click();
  });

  /* ── Planets by name ──────────────────────────────────────────────────
     A planet has an on-chain name ("Oymop Major"). Every screen says the NAME; the id sits beside it in the hint
     tone where there is room, otherwise on `title` and in the accessible name. Few planets carry a name: an
     UNNAMED planet is called by its owner, as the game's own raid card is ("GARY-CARTER'S PLANET"), and only
     where the owner is unknown too is it its id. A name is never made up, and an owner's planet is not a name:
     K.places.name(id) is the real name alone (what a planet is found by).

       K.place('2-223')                      the name (or the id) as a link to the map of that planet
       K.place('2-223', row.planet_name)     with a name the answer already gave
       K.place(id, name, { room: true })     "OYMOP MAJOR 2-223" (the id in the hint tone)
       K.place(id, name, { link: false })    plain text · { link: act | '#hash', says: 'Raids on ' } another act · { tone } · { cut: 22 } · { raw: true } its own case
       K.place(id, name, { brief: true })    under a heading that already says PLANET: an unnamed one is its owner's name alone ("GARY-CARTER")
       K.placeText(id, name?, room?)         the same as a string, for a sentence or a cell: "Oymop Major" · "Oymop Major · 2-223" · "Gary-Carter's planet"
       K.place(id, name, { unnamed: 'THEIR PLANET' })  on a page about its owner: what an unnamed one is called there
       K.places.by(id)                       "Gary-Carter's planet" for an unnamed planet whose owner is known, else ''
       K.places.owner(id) · K.places.setOwner(id, ownerId, ownerName)
       K.places.words('Raid on us · 2-223')  a line the backend wrote, each whole planet id said by name
       K.places.name(id) · K.places.set(id, name) · K.places.learn(answer) · K.places.need(ids)

     Names arrive three ways: beside an id in an answer (`planet_name`, `planetName`, a `names` map), from
     services.js (every answer it reads is looked through, and ids it does not know are resolved in ONE read of
     mcp_planet_names before the screen draws; its `owners` says whose each unnamed one is), and late: a K.place drawn before its name is known asks for it and
     fills itself in. */
  const PLANET_ID = /^2-\d{1,9}$/, PLACE_TTL = 10 * 60 * 1000;
  const placeNames = new Map(), placePending = new Map(), placeAsk = new Set();
  let placeTimer = null;
  /* An owner as it is kept: a whole player id and a name that is not that id. */
  const placeOwner = o => { const i = o && typeof o.id === 'string' ? o.id.trim() : '', n = o && typeof o.name === 'string' ? o.name.trim() : ''; return /^1-\d{1,9}$/.test(i) && n && n !== i ? { id: i, name: n } : null; };
  const placeClean = (name, id) => { const n = typeof name === 'string' ? name.trim() : ''; return n && n !== id && !PLANET_ID.test(n) ? n : ''; };
  const PLACE_KEYS = [['planet_id', 'planet_name'], ['planetId', 'planetName'], ['planet', 'planet_name'], ['target_planet', 'target_planet_name'], ['home_planet', 'home_planet_name']];
  const places = {
    is: id => PLANET_ID.test(String(id == null ? '' : id)),
    /* The planet's name, or '' when it has none (or none is known yet). */
    name(id) { const e = placeNames.get(String(id)); return e ? e.name : ''; },
    /* Every planet's name known here (the Messages window colours them in a sentence). */
    names() { return [...placeNames.values()].map(e => e.name).filter(Boolean); },
    known(id) { const e = placeNames.get(String(id)); return !!e && Date.now() - e.at < PLACE_TTL; },
    /* A name is kept; '' records that the planet was asked about and has none. */
    set(id, name, owner) {
      id = String(id == null ? '' : id);
      if (!PLANET_ID.test(id)) return;
      const n = placeClean(name, id), was = placeNames.get(id), o = owner === undefined ? (was ? was.owner : null) : placeOwner(owner);
      placeNames.set(id, { name: n, owner: o, at: Date.now() });
      const said = e => (e ? e.name || (e.owner ? e.owner.id + ' ' + e.owner.name : '') : '');
      if ((n || o) && said(was) !== said({ name: n, owner: o })) for (const fill of placePending.get(id) || []) { try { fill(); } catch (e) { /* a node that has gone */ } }
      if (n || this.known(id)) placePending.delete(id);
    },
    /* Whose the planet is, where that is known: {id, name} or null. */
    owner(id) { const e = placeNames.get(String(id)); return (e && e.owner) || null; },
    /* A screen that already knows whose a planet is says so (the map window, from its own observation). */
    setOwner(id, ownerId, ownerName) {
      id = String(id == null ? '' : id);
      const o = placeOwner({ id: ownerId, name: ownerName }), was = placeNames.get(id);
      if (!PLANET_ID.test(id) || !o) return;
      if (was) this.set(id, was.name, o); else { placeNames.set(id, { name: '', owner: o, at: 0 }); for (const fill of placePending.get(id) || []) { try { fill(); } catch (e) { /* a node that has gone */ } } }
    },
    /* What an unnamed planet is called after its owner: "Gary-Carter's planet"; '' for a named one, for one whose
       owner is unknown, and for another player's while names are hidden. `brief` is the owner's name alone. */
    by(id, brief) {
      const e = placeNames.get(String(id)), o = e && !e.name ? e.owner : null;
      if (!o) return '';
      const shown = window.Shell && window.Shell.named ? window.Shell.named(o.name, o.id) : o.name;
      return !shown || shown === o.id ? '' : brief ? shown : shown + '\'s planet';
    },
    /* Looks through an answer: keeps every name it says beside a planet id and returns the planet ids it shows
       whose names are not known here. */
    learn(v) {
      const ask = new Set();
      let budget = 400000;
      const see = id => { if (!this.known(id)) ask.add(id); };
      const walk = (x, key) => {
        if (--budget < 0 || x == null) return;
        if (typeof x === 'string') {
          if (x.length <= 11) { if (PLANET_ID.test(x)) see(x); }
          /* A line of words that says a planet ("Raid on us · 2-223"). */
          else if (x.length <= 600 && x.includes('2-')) for (const id of this.idsIn(x)) see(id);
          return;
        }
        if (typeof x !== 'object') return;
        if (Array.isArray(x)) { for (const y of x) walk(y, key); return; }
        for (const [ik, nk] of PLACE_KEYS) if (typeof x[ik] === 'string' && PLANET_ID.test(x[ik]) && placeClean(x[nk], x[ik])) this.set(x[ik], x[nk]);
        if (typeof x.id === 'string' && PLANET_ID.test(x.id) && x.kind === 'planet' && placeClean(x.planet_name, x.id)) this.set(x.id, x.planet_name);
        for (const k in x) {
          const y = x[k];
          /* {names: {'2-223': {name: 'Oymop Major', owner: …}}} and {names: {'2-223': 'Oymop Major'}}. */
          if (PLANET_ID.test(k)) { if (key === 'names' || key === 'planet_names') { const n = y && typeof y === 'object' ? y.name : y; if (placeClean(n, k)) this.set(k, n); } see(k); }
          walk(y, k);
        }
      };
      walk(v, '');
      for (const id of [...ask]) if (this.known(id)) ask.delete(id);
      return [...ask];
    },
    /* Who answers for names here: ids → Promise<{names: {id: name}}>. services.js is the default. */
    resolver: null,
    off: false,
    /* Resolves once the names of these ids are known (or known to be absent). Never rejects. */
    async need(ids) {
      const want = [...new Set((ids || []).map(String).filter(id => PLANET_ID.test(id) && !this.known(id)))];
      /* services.js where the window has it; a window with the kit alone (the Simulator) asks the app directly. */
      const core = window.__TAURI__ && window.__TAURI__.core;
      const ask = this.resolver || (window.ConsoleServices && window.ConsoleServices.planetNames ? i => window.ConsoleServices.planetNames(i) : core && core.invoke ? i => core.invoke('mcp_planet_names', { ids: i }) : null);
      if (!want.length || !ask || this.off) return;
      for (let i = 0; i < want.length; i += 2000) {
        const part = want.slice(i, i + 2000);
        try {
          const r = await ask(part), names = (r && r.names) || {}, owners = (r && r.owners) || {};
          for (const id of part) this.set(id, names[id] || '', owners[id] || undefined);
        } catch (e) {
          /* A host with no such read is not asked again; the ids stay on screen. */
          if (/unknown command|not found|No sample data/i.test(String((e && e.message) || e))) this.off = true;
          return;
        }
      }
    },
    /* services.js hands every answer through here before a screen sees it. */
    async after(v) { try { const ids = this.learn(v); if (ids.length) await this.need(ids); } catch (e) { /* the ids stay */ } return v; },
    /* "Oymop Major", else "Gary-Carter's planet", else the id. */
    label(id, name) { id = String(id == null ? '' : id); return placeClean(name, id) || this.name(id) || this.by(id) || id; },
    /* A line someone else wrote: each whole planet id that has a name is said by it. */
    words(text) {
      return String(text == null ? '' : text).replace(/(^|[^\w.-])(2-\d{1,9})(?![\w-])/g, (m, pre, id) => pre + this.label(id));
    },
    /* For the `title` of a line whose ids were said by name: "Oymop Major · 2-223" for each ('' when none was). */
    tip(text) { return this.idsIn(text).filter(id => this.label(id) !== id).map(id => this.label(id) + ' · ' + id).join(', '); },
    /* Puts a backend line on a node by name: the text, and the ids it replaced on the node's title. */
    say(node, text, upper) { const w = this.words(text), tip = this.tip(text); node.textContent = upper ? up(w) : w; if (tip) node.title = tip; return node; },
    /* The planet ids a line says, once each. */
    idsIn(text) { const out = []; String(text == null ? '' : text).replace(/(^|[^\w.-])(2-\d{1,9})(?![\w-])/g, (m, pre, id) => { if (!out.includes(id)) out.push(id); return m; }); return out; },
  };
  function placeLate(id, fill) {
    if (places.known(id)) return;
    if (!placePending.has(id)) placePending.set(id, new Set());
    placePending.get(id).add(fill);
    placeAsk.add(id);
    if (placeTimer) return;
    placeTimer = setTimeout(() => { placeTimer = null; const ids = [...placeAsk]; placeAsk.clear(); places.need(ids).then(() => { for (const i of ids) if (places.known(i)) placePending.delete(i); }); }, 0);
  }
  /* "Oymop Major" · with room "Oymop Major · 2-223" · unnamed "Gary-Carter's planet" · its owner unknown too "2-223". */
  function placeText(id, name, room) {
    id = String(id == null ? '' : id).trim();
    if (name && typeof name === 'object') { room = name.room; name = name.name; }
    const n = placeClean(name, id) || places.name(id) || places.by(id);
    return n ? (room ? n + ' · ' + id : n) : id;
  }
  function place(planetId, name, opts) {
    if (name && typeof name === 'object' && !opts) { opts = name; name = null; }
    opts = opts || {};
    const id = String(planetId == null ? '' : planetId).trim();
    if (!PLANET_ID.test(id)) return L(id || '—', opts.tone);
    const act = opts.link === false ? null : opts.link && opts.link !== true ? opts.link
      : () => { const r = window.Shell && window.Shell.map ? window.Shell.map(id) : null; if (r && r.catch) r.catch(e => { if (window.Kit.say) window.Kit.say('Map of ' + placeText(id) + ': ' + String((e && e.message) || e)); }); };
    const node = act ? wire(el('a', 'sx-place'), act) : el('span', 'sx-place');
    node.dataset.planet = id;
    const tone = opts.tone || (act ? 'accent' : null);
    const draw = () => {
      const real = placeClean(name, id) || places.name(id), n = real || (opts.unnamed ? String(opts.unnamed) : places.by(id, !!opts.brief));
      const said = n ? (opts.raw ? n : up(n)) : id, shown = opts.cut && said.length > opts.cut ? said.slice(0, opts.cut - 1) + '…' : said;
      node.replaceChildren(L(shown, tone));
      if (n && opts.room) { const i = L(id, 'hint'); i.classList.add('sx-place-id'); node.append(i); }
      node.dataset.named = real ? '1' : n ? 'owner' : '';
      /* A linked place is the map of it unless the caller says what else it opens ({says: 'Raids on '}). */
      const lead = act ? (opts.says == null ? 'Map of ' : opts.says) : '';
      const full = real || places.by(id) || n;
      if (n) { node.title = full + ' · ' + id; node.setAttribute('aria-label', lead + full + ', planet ' + id); }
      else if (act) { node.title = lead + id; node.setAttribute('aria-label', lead + id); }
      return !!real;
    };
    if (!draw()) placeLate(id, draw);
    return node;
  }

  /* ── A line of the record, said by name ───────────────────────────────
     The backend's lines keep ids ("Defend 1-1985: set 5-50753 → 5-50834"); with them it sends `names`
     ({id: {name, owner, owner_name, type}}, feed.rs names_for). ONE wording for every place that prints such a line
     (Intel ▸ History, the needs-you panel, an Order's log, the map's log):
       K.idWord('1-1985', names)            'CHERYL-ASHWORTH' · a struct 'TANK 5-50753' · a planet by name or its owner
       K.sentence(line.words, tone, names)  a label that wraps: every id by name, every Alpha amount in grams (K.alpha's node);
                                            the sentence as it was written is its title. */
  const LINE_PLURAL = text => text.replace(/(\d[\d,.]*)(\s*(?:\u00b5g|mg|kg|Mg|g)?\s+)((?:[A-Za-z/:'-]+ ){0,2}?)([A-Za-z]+)\((s|es)\)/g, (m, n, gap, mid, word, tail) => n + gap + mid + word + (Number(n.replace(/,/g, '')) === 1 ? '' : tail)).replace(/\((s|es)\)/g, '$1');
  const LINE_SAY = [[/ → cleared[;,]? \(?falls back to its role(?:'s built-in)?\)?/gi, ' → its role'], [/\bvirtual player(s?)\b/gi, 'Replicant$1'], [/\bprofile\b/gi, 'behaviour'], [/\btx\b/gi, 'signing'], [/\bcrew\b/gi, 'Cluster'], [/\bpherals?\b/gi, 'Cluster member'], [/\bweb dashboard\b/gi, 'web board']];
  const lineWords = text => LINE_SAY.reduce((t, [re, to]) => t.replace(re, to), LINE_PLURAL(String(text == null ? '' : text)));
  function idWord(id, names) {
    id = String(id == null ? '' : id);
    const n = (names && names[id]) || {}, kind = id.split('-')[0];
    const shown = (name, pid) => (window.Shell && window.Shell.named ? window.Shell.named(name, pid) : name);
    const own = n.owner ? up(shown(n.owner_name || n.owner, n.owner)) : '';
    if (kind === '1') return n.name ? up(shown(n.name, id)) : id;
    if (kind === '0') return n.name ? up(n.name) : id;
    if (kind === '2') { const pn = placeText(id, n.name); return pn !== id ? up(pn) : own && own !== n.owner ? own + '\'S PLANET' : id; }
    if (kind === '9') return own && own !== n.owner ? own + '\'S FLEET' : id;
    if (kind === '5') return (n.type ? structName(n.type) + ' ' : '') + id;
    return id;
  }
  const LINE_IN = new RegExp(MASS_FIG + '|(?<![\\w.-])(\\d{1,2}-\\d{1,9})(?![\\w-])', 'g');
  function sentence(text, t, names) {
    const src = lineWords(gramsIn(text)), out = whole('', t), ids = [];
    out.textContent = '';
    let at = 0, m;
    LINE_IN.lastIndex = 0;
    while ((m = LINE_IN.exec(src))) {
      out.append(src.slice(at, m.index));
      if (m[3]) {
        const w = idWord(m[3], names);
        /* A name the sentence already says ("Tank 5-50753") is not said twice: the id alone goes after it. */
        const lead = m[3].startsWith('5-') ? w.slice(0, -m[3].length).trim() : w;
        out.append(w !== m[3] && lead && src.toUpperCase().includes(lead) ? m[3] : w);
        if (w !== m[3]) ids.push(w + ' \u00b7 ' + m[3]);
      } else out.append(massNode({ value: m[1], unit: m[2] === '\u03bcg' ? '\u00b5g' : m[2] }, t, ''));
      at = m.index + m[0].length;
    }
    out.append(src.slice(at));
    out.title = ids.length ? src + ' (' + ids.join(', ') + ')' : src;
    return out;
  }

  /* ── A: the object page's pieces (shell.js mounts the page; Obj.register supplies a kind's body) ──────────────
     trail([{label, act}]) · objTabs(names, on, shut, go) · objHead({art, name, kind, line, right, doors}) · objActs(acts) */
  /* ‹ ROSTER ▸ MERIDIAN ▸ DOCKSIDE. The chevron goes back one crumb (back()), each crumb but the last is pressed. */
  function trail(crumbs, backAct) {
    const r = el('nav', 'ln sx-trail'); r.setAttribute('aria-label', 'Trail');
    const list = (crumbs || []).filter(Boolean);
    if (backAct && list.length > 1) {
      const b = wire(el('a', 'sui-nav-btn sx-trail-back'), backAct);
      b.setAttribute('aria-label', 'Back to ' + String(list[list.length - 2].label || ''));
      b.append(ic('chevron-left'));
      r.append(b);
    }
    list.forEach((c, i) => {
      if (i) r.append(L('▸', 'hint'));
      const last = i === list.length - 1, text = up(c.label == null || c.label === '' ? '—' : c.label);
      if (last) { const l = L(text); l.classList.add('el'); l.title = text; l.setAttribute('aria-current', 'page'); r.append(l); }
      else { const a = link(text, c.act || '#'); a.classList.add('sx-trail-crumb'); a.title = text; r.append(a); }
    });
    return r;
  }
  /* The object's own tabs, under its heading. A tab in `shut` ({NAME: reason}) is drawn shut: pressed, it says why. */
  function objTabs(names, on, shut, go) {
    const r = el('div', 'sx-objtabs'), why = el('span', 'sui-text-label sui-text-hint sx-objtabs-why');
    r.setAttribute('role', 'tablist');
    for (const n of names || []) {
      const reason = shut && shut[n], a = el('a', 'sui-screen-nav-item' + (n === on ? ' sui-mod-active' : ''), n);
      a.setAttribute('role', 'tab'); a.setAttribute('aria-selected', String(n === on)); a.dataset.tab = n;
      if (n === on) a.setAttribute('aria-current', 'page');
      if (reason) {
        a.href = '#'; a.classList.add('sx-shut'); a.setAttribute('aria-disabled', 'true'); a.title = up(reason); a.setAttribute('aria-label', n + ': ' + reason);
        a.addEventListener('click', e => { e.preventDefault(); why.textContent = n + ' · ' + up(reason); if (window.Kit.say) window.Kit.say(n + ': ' + reason); });
      } else if (typeof go === 'function') wire(a, () => go(n));
      else a.href = go ? go(n) : '#';
      r.append(a);
    }
    r.append(sp(), why);
    return r;
  }
  /* The heading: the art, the NAME in the display face (an H2), its KIND under it in the accent display face, one line
     of state; what leads elsewhere at the right. Returns the node; .kind and .line are the places filled later. */
  function objHead(o) {
    o = o || {};
    const name = D(up(o.name == null ? '' : o.name)); name.classList.add('el', 'sx-objhead-name'); name.title = String(o.name == null ? '' : o.name); heading(name, 2);
    const kind = el('div', 'ln sx-objhead-kind'), line = el('div', 'ln sx-objhead-line');
    add(kind, [typeof o.kind === 'string' ? D(up(o.kind), 'accent') : o.kind]); add(line, o.line || []);
    const text = el('div', 'col sx-objhead-id'); text.append(name, kind, line);
    const doors = o.doors && o.doors.filter(Boolean).length ? add(el('span', 'sx-objhead-doors'), o.doors) : null;
    const side = o.right || doors ? add(el('div', 'col sx-objhead-side'), [o.right, doors]) : null;
    const h = add(el('div', 'sx-objhead'), [o.art, text, side]);
    h.kind = kind; h.line = line; h.nameNode = name;
    return h;
  }
  /* ACTIONS at the foot: [{label, act, tone, shut, name, apart}] (or [label, act, tone]). The first open one is primary; a shut
     act is drawn disabled with its true reason beside it. Every act opens its ticket over the page. */
  function objActs(acts) {
    const list = (acts || []).filter(Boolean).map(a => (Array.isArray(a) ? { label: a[0], act: a[1], tone: a[2] } : a));
    if (!list.length) return null;
    const line = el('div', 'ln sx-objacts'), why = [], loss = [];
    let first = true;
    for (const a of list) {
      const b = btn(a.label, a.tone || (first && !a.shut ? 'primary' : 'secondary'), a.shut ? null : a.act, !!a.shut);
      if (!a.shut && !a.apart) first = false;
      if (a.name) b.setAttribute('aria-label', a.name);
      if (a.shut) { b.title = up(a.shut); b.setAttribute('aria-label', (a.name || a.label) + ': ' + a.shut); why.push(up(a.label) + ' · ' + up(a.shut)); }
      b.dataset.act = a.key || a.label;
      /* An open act that destroys work (DROP a solved proof: {apart: true}) is never one of the group: it stands apart
         at the far end, after the reasons. */
      if (a.apart && !a.shut) { b.classList.add('sx-objacts-loss'); loss.push(b); } else line.append(b);
    }
    if (why.length) { const w = L(why.join(' · '), 'hint'); w.classList.add('el', 'sx-objacts-why'); w.title = why.join(' · '); line.append(sp(), w); }
    if (loss.length) { if (!why.length) line.append(sp()); line.append(...loss); }
    const s = sec('ACTIONS', line); s.classList.add('sx-objacts-sec'); s.dataset.sec = 'ACTIONS';
    return s;
  }

  /* An option box: its name, what it costs or changes, then its act on a line of its own, so a long line never runs
     under the act. act: a node (a link, a button), or [label, act, tone] for a link. */
  function opt(title, sub, act) {
    const t = title && title.nodeType ? title : L(up(title));
    const s = sub == null || sub === '' ? null : sub.nodeType ? sub : L(up(sub), 'hint');
    for (const n of [t, s]) if (n && n.classList) n.classList.add('sx-opt-text');
    const a = Array.isArray(act) ? link(act[0], act[1], act[2]) : act || null;
    return add(el('div', 'bx sx-opt'), [t, s, a ? add(el('div', 'ln sx-opt-act'), [a]) : null]);
  }
  /* A right in a table cell: the SUI checkbox at half size. change(on) runs on a press; with `hold` the box keeps the
     state it was drawn with (the press opens a ticket, and only the re-read after signing changes it). No change → shut. */
  function tick(on, label, change, hold) {
    const c = chk('', on, null);
    c.classList.add('sx-tick');
    const i = c.querySelector('input');
    i.setAttribute('aria-label', String(label || ''));
    if (!change) i.disabled = true;
    else i.addEventListener('change', () => { const v = i.checked; if (hold) i.checked = !!on; change(v); });
    return c;
  }

  window.Kit = { el, low, rowDoor, opt, tick, trail, objTabs, objHead, objActs, lv, lvs, agoWords, wide, nm, idWord, sentence, lineWords, add, name, heading, more, health, wattsPair, keepMarks, structName, raidEnd, raidTone, alphaText, grams, alphaWord, gramsWord, gramsIn, fold, P, L, T, D, U, LN, sp, B, ic, sic, btn, disable, chip, chips, link, back, row, tight, flow, whole, col, stack, bx, bxrow, grid, cols3, sec, kv, stat, bar, bat, charge, pp, ibox, door, planetDoor, personDoors, place, placeText, places, dot,
    table, chk, radios, input, entry, field, step, card, alert, stepline, bars, loading, empty, failed, num, watts, ago, span, alpha, clock, up, range, put };

  /* ── A2: a recorded series as a line ──────────────────────────────────────────────────────────────────────────
     series(values, {h, color, label}) → the stepline of a series that may hold gaps: a slot never recorded is null,
     never 0. The stretch before the first reading is left empty (time keeps its place); a gap after it carries the
     last reading. Nothing recorded → null (the caller says so in words). */
  function series(values, o) {
    o = o || {};
    const v = (values || []).map(x => (typeof x === 'number' && Number.isFinite(x) ? x : null));
    const first = v.findIndex(x => x != null);
    if (first < 0) return null;
    const seen = v.filter(x => x != null), lo = Math.min(0, ...seen), hi = Math.max(...seen), span_ = hi - lo || 1;
    const w = 200, h = o.h || 32, dx = w / v.length, y = x => Math.round(h - 2 - ((x - lo) / span_) * (h - 4));
    let last = v[first], d = 'M' + Math.round(first * dx) + ' ' + y(last);
    for (let i = first; i < v.length; i++) { if (v[i] != null) last = v[i]; d += 'V' + y(last) + 'H' + Math.round((i + 1) * dx); }
    const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path');
    svg.setAttribute('class', 'sx-chart sx-series'); svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h); svg.setAttribute('height', h);
    svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('shape-rendering', 'crispEdges');
    svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', o.label || 'Chart');
    p.setAttribute('d', d); p.setAttribute('fill', 'none'); p.setAttribute('stroke', 'var(--' + (o.color || 'accent-primary') + ')'); p.setAttribute('stroke-width', '2');
    svg.append(p);
    return svg;
  }
  window.Kit.series = series;
})();
