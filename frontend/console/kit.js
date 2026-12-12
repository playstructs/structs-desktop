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
      a.addEventListener('click', e => { e.preventDefault(); if (!a.hasAttribute('aria-disabled') && act) act(e); });
    }
    return a;
  }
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
    a.style.paddingLeft = '0';
    a.append(ic('chevron-left'), document.createTextNode(text));
    return a;
  }

  /* Arrangement. */
  const row = (...kids) => add(el('div', 'ln'), kids);
  const tight = (...kids) => add(el('div', 'ln sx-tight'), kids);
  const col = (...kids) => add(el('div', 'col'), kids);
  const stack = (...kids) => add(el('div', 'col sx-gap'), kids);
  const bx = (...kids) => add(el('div', 'bx'), kids);
  const bxrow = (...kids) => add(el('div', 'bx sx-row'), kids);
  function grid(cols, ...kids) {
    const g = add(el('div', 'sx-grid'), kids);
    g.style.gridTemplateColumns = typeof cols === 'number' ? 'repeat(' + cols + ', minmax(0, 1fr))' : cols;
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
  /* A titled card: the SUI section tag over a data card body. */
  function sec(title, ...kids) {
    const s = el('div', 'sx-sec');
    s.append(el('span', 'sui-section-tag', title), add(el('div', 'sui-data-card-body'), kids));
    return s;
  }
  function kv(k, v, t) {
    const r = tight(L(k, 'hint'), sp());
    r.firstChild.classList.add('el');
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

  function bar(pct, color) {
    const b = el('div', 'sui-progress-bar'), f = el('div', 'sui-progress-bar-fill');
    const p = Math.max(0, Math.min(100, Number(pct) || 0));
    b.style.alignSelf = 'stretch';
    f.style.width = p + '%';
    if (color) f.style.backgroundColor = 'var(--' + color + ')';
    b.setAttribute('role', 'img');
    b.setAttribute('aria-label', Math.round(p) + '%');
    b.append(f);
    return b;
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
    if (opts.doors) { const th = el('th'); th.scope = 'col'; th.setAttribute('aria-label', 'Messages'); th.style.width = '1%'; th.style.padding = '0'; head.append(th); }
    const body = el('tbody');
    rows.forEach((r, i) => {
      const tr = el('tr', opts.on === i ? 'sx-on' : null);
      r.forEach((c, j) => {
        const cell = el(j ? 'td' : 'th', 'sui-text-label');
        if (!j) cell.scope = 'row';
        add(cell, [c == null ? '—' : c]);
        tr.append(cell);
      });
      if (opts.doors) { const td = el('td', 'sx-door'); const d = opts.doors(r, i); if (d) td.append(d); tr.append(td); }
      if (opts.onRow) {
        tr.tabIndex = 0;
        tr.addEventListener('click', e => { if (!e.target.closest('a,button,input,label')) opts.onRow(i); });
        tr.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target === tr) opts.onRow(i); });
      }
      body.append(tr);
    });
    t.append(add(el('thead'), [head]), body);
    const wrap = el('div', 'sx-scroll-x');
    wrap.append(t);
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
  function radios(name, options, value, change) {
    return options.map(([id, label]) => chk(label, id === value, on => { if (on && change) change(id); }, 'radio', name));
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
    s.field.addEventListener('input', () => change(Number(s.field.value) || 0));
    return s;
  }
  function step(value, label, change, min, max) {
    const w = el('div', 'sui-input-stepper'), i = el('input', 'sui-text-label');
    i.type = 'number'; i.value = value; i.style.width = '40px';
    i.setAttribute('aria-label', label);
    const set = v => {
      if (min != null) v = Math.max(min, v);
      if (max != null) v = Math.min(max, v);
      i.value = v;
      if (change) change(v);
    };
    const mk = (icon, aria, d) => {
      const b = el('button', 'sui-screen-btn sui-mod-secondary');
      b.type = 'button'; b.setAttribute('aria-label', aria);
      b.append(el('i', 'sui-icon sui-icon-md icon-' + icon));
      b.addEventListener('click', () => set((Number(i.value) || 0) + d));
      return b;
    };
    i.addEventListener('change', () => set(Number(i.value) || 0));
    w.append(mk('subtract', 'Less', -1), i, mk('add', 'More', 1));
    w.field = i;
    return w;
  }

  function alert(text, mod, icon) {
    const a = el('div', 'sui-message-inline-alert sui-mod-' + (mod || 'destructive'));
    a.setAttribute('role', mod === 'default' ? 'status' : 'alert');
    a.append(ic(icon || 'alert', 'md'), el('div', 'sui-message-inline-alert-text sui-text-label', text));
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
  const loading = what => tight(ic('in-progress', 'sm', 'text-hint'), L(what || 'READING', 'hint'));
  const empty = text => tight(L(text, 'hint'));
  /* failed(e, retry, true) is the narrow form: the retry sits under the words (a card, a side column, the dock). */
  function failed(error, retry, narrow) {
    const a = alert(up(String((error && error.message) || error || 'Unavailable')).slice(0, 80), 'destructive');
    if (!retry) return a;
    return narrow ? col(a, tight(link('TRY AGAIN', retry))) : row(a, sp(), btn('TRY AGAIN', 'secondary', retry));
  }
  /* A card on a deck: the section tag, tools and a state word over a body of a fixed height.
     Returns the node with its parts (.tag .tools .state .body); node.tone('warning' | 'destructive' | '') frames it. */
  function card(title, height) {
    const tag = el('span', 'sui-section-tag', title), tools = tight(), state = L('', 'hint'), head = tight(tag, sp(), tools, state);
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
    return Math.round(n).toLocaleString('en-US');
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
    if (s < 60) return s + 'S';
    if (s < 3600) return Math.round(s / 60) + 'M';
    if (s < 86400) return Math.round(s / 3600) + 'H';
    return Math.round(s / 86400) + 'D';
  }
  function clock(seconds) {
    const s = Math.max(0, Math.round(Number(seconds) || 0));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }
  /* Labels are caps, but α (Alpha) and μ (micro) are symbols, not letters: they keep their case. */
  const up = s => String(s == null ? '' : s).toUpperCase().replace(/\u0391/g, '\u03b1').replace(/\u039c/g, '\u03bc');
  /* replaceChildren that flattens and drops empty children (the native one prints "null"). */
  function put(node, ...kids) { node.replaceChildren(); return add(node, kids); }

  window.Kit = { el, add, L, T, D, U, LN, sp, B, ic, sic, btn, disable, chip, chips, link, back, row, tight, col, stack, bx, bxrow, grid, cols3, sec, kv, stat, bar, bat, charge, pp, ibox, door, dot,
    table, chk, radios, input, entry, field, step, card, alert, stepline, bars, loading, empty, failed, num, watts, ago, clock, up, put };
})();
