/* Structs Desktop — Command ▸ Now: every planet you hold on one map, what needs you first, what the armada makes, and what
 * the next 24 hours bring.
 *
 * It draws once and then changes in place from the shared state (rooms/live.js). What needs you comes from needs.js with
 * its own verbs, so an act here is the act there: it opens a ticket or a screen, and signs nothing by itself.
 */
(function () {
  'use strict';
  const K = window.Kit, S = window.ConsoleServices, Live = window.ConsoleLive, Paint = window.ConsolePaint, F = window.ConsoleFrame;
  const el = K.el, C = Paint.colour, num = Live.pure.num, clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const { s: small, face, n0, kw } = F;
  const HOURS = 24, STEPS = 48, KEYS = 'ASDF';
  const U = () => window.StructsUnits;
  const ore = v => (v === null || v === undefined ? '—' : U() ? U().fmtScale(v, 'ore') : n0(v));

  /* ── The map ───────────────────────────────────────────────────────────────
     The galaxy picture of the Sector Blitz screens, and the sectors where the chain puts them. A planet has no place
     within its sector, so it gets one that never changes, worked out from its id. */
  const SPOT = { 44: [.194, .546], 127: [.687, .769], 999: [.658, .326], 0: [.45, .5] };
  const RADIUS = { 44: .142, 127: .12, 999: .1, 0: .19 };
  const seedOf = id => { const n = Number(String(id).split('-')[1]) || 0; let h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16; return [(h >>> 16) / 65536, (h & 0xffff) / 65536]; };
  /* Where a planet stands on a map w × h. The picture is 3:2 and fills the width, or the height if that is more. */
  function spotOf(planet, sector, w, h, alone) {
    const iw = Math.max(w, h * 1.5), ih = iw / 1.5, x0 = (w - iw) / 2, y0 = (h - ih) / 2;
    const k = SPOT[sector] ? sector : 0, [a, b] = seedOf(planet), turn = a * Math.PI * 2;
    /* Every planet with no sector: one field across the whole map, since there is no place to say. */
    const r = Math.sqrt(b) * (alone ? .3 : RADIUS[k]) * iw, at = alone ? [.5, .5] : SPOT[k];
    /* A flat map cuts the picture's top and foot: a sector moves in until all of it is seen. */
    const R = (alone ? .3 : RADIUS[k]) * iw * .62, tall = Math.min(1, (h / 2 - 10) / R), cy = clamp(y0 + at[1] * ih, R * tall + 10, h - R * tall - 10);
    return [clamp(x0 + at[0] * iw + Math.cos(turn) * r * 1.2, 8, w - 8), clamp(cy + Math.sin(turn) * r * .62 * tall, 8, h - 8)];
  }
  /* Each fight's card beside its planet, clear of the others and of the sector names. Past three, all but a raid on you
     shrink to a name and a clock. Pure: cards [{x, y, us, small, text}] → the same with {l, t, w, h}. */
  function place(cards, w, h, keep) {
    const got = [], hit = (a, b, m) => a[0] < b[0] + b[2] + m && b[0] < a[0] + a[2] + m && a[1] < b[1] + b[3] + m && b[1] < a[1] + a[3] + m;
    return cards.map(c => {
      const cw = Math.min(w - 8, c.small ? 30 + c.text.length * 8 : 224), ch = c.small ? 24 : 42;
      const free = (l, t, hard) => l >= 4 && t >= 4 && l + cw <= w - 4 && t + ch <= h - 4 && ![...got, ...keep].some(q => hit([l, t, cw, ch], q, 4)) && !hit([l, t, cw, ch], [c.x - 8, c.y - 8, 16, 16], 0)
        && (!hard || !cards.some(o => o !== c && hit([l, t, cw, ch], [o.x - 7, o.y - 7, 14, 14], 0)));
      let at = null;
      for (const hard of [true, false]) for (const d of [12, 22, 36, 54, 76, 100, 130, 170]) {
        if (at) break;
        for (const [l, t] of [[c.x + d, c.y - ch / 2], [c.x - d - cw, c.y - ch / 2], [c.x - cw / 2, c.y - d - ch], [c.x - cw / 2, c.y + d], [c.x + d, c.y - d - ch], [c.x - d - cw, c.y - d - ch], [c.x + d, c.y + d], [c.x - d - cw, c.y + d]])
          if (free(Math.round(l), Math.round(t), hard)) { at = [Math.round(l), Math.round(t)]; break; }
      }
      /* No room left: the fight keeps its mark on the map, and only a raid on you still gets its card. */
      if (!at && !c.us) return Object.assign({}, c, { l: c.x, t: c.y, w: 0, h: 0, bare: true });
      at = at || [Math.round(clamp(c.x + 12, 4, w - cw - 4)), Math.round(clamp(c.y - ch / 2, 4, h - ch - 4))];
      got.push([at[0], at[1], cw, ch]);
      return Object.assign({}, c, { l: at[0], t: at[1], w: cw, h: ch });
    });
  }

  const { chunk, scr, panel, go, door, learn, nameOf } = window.ConsoleParts;

  function now(ctx) {
    /* ── Drawn once ── */
    const map = el('canvas', 'cm-map'), field = scr('cm-field'), labels = el('div', 'cm-labels'), cards = el('div', 'cm-cards'), tip = el('div', 'cm-tip'), note = el('div', 'cm-note');
    map.setAttribute('role', 'img'); tip.hidden = true;
    field.append(map, labels, cards, tip, note);
    const needs = scr('cm-needs'); needs.setAttribute('role', 'region'); needs.setAttribute('aria-label', 'Needs you');
    const a = chunk('cm-mapc', true), b = chunk('cm-needc'); a.append(field); b.append(needs);
    const line = scr('cm-line'), belt = el('canvas', 'cm-belt'), spots = el('div', 'cm-spots'); belt.setAttribute('aria-hidden', 'true'); line.append(belt, spots);
    const day = scr('cm-day'), head = el('div', 'sui-screen-info fr-hd'), said = el('span', 'cm-said'), strip = el('div', 'cm-strip'), hz = el('canvas', 'cm-hz'), marks = el('div', 'cm-marks');
    head.append(el('span', '', 'NEXT 24 HOURS'), K.sp(), said); hz.setAttribute('role', 'img'); strip.append(hz, marks); day.append(head, strip);
    const c = chunk('', true); c.append(line, day);
    const root = el('div', 'cm'); root.append(panel('cm-top', a, b), panel('cm-low', c));
    ctx.host.append(root);

    /* ── The map ── */
    let dots = [], layer = null, picked = F.picked() ? new Set(F.picked().rows.map(r => r.player_id)) : null, over = null, placed = [], alone = false, mapKey = '', cardKey = '';
    const size = () => [map.clientWidth || 732, map.clientHeight || 331];
    function sectorsOf(sum) { return [...sum.sectors.entries()].filter(x => x[0] !== null && x[0] !== 0 && SPOT[x[0]]); }
    function layMap() {
      const rows = Live.rows(), sum = Live.sum(), [w, h] = size();
      if (!rows) return;
      /* An app that knows few of the sectors: one field, and no planet stands in a sector nobody read. */
      const placedIn = [...sum.sectors.entries()].reduce((n, x) => n + (x[0] === null ? 0 : x[1]), 0);
      alone = !sectorsOf(sum).length || placedIn * 2 < sum.planets;
      dots = rows.filter(r => r.planet_id && !r.err && (alone || num(r.sector) !== null)).map(r => {
        const [x, y] = spotOf(r.planet_id, num(r.sector) || 0, w, h, alone);
        const ready = (num(r.mine_eta_s) !== null && r.mine_eta_s <= 0) || (num(r.refine_eta_s) !== null && r.refine_eta_s <= 0);
        return { x: Math.round(x), y: Math.round(y), r, me: r.role === 'primary', tone: r.dark === true ? 'accent-disabled' : num(r.planet_ore) === 0 ? 'text-warning' : ready ? 'accent-primary' : 'text-hint' };
      });
      layer = null;
    }
    /* The planets are drawn once into a layer of their own: thousands of them cost nothing while the fights move. */
    function planets(w, h) {
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      const x = cv.getContext('2d'); if (!x) return cv;
      const im = Paint.image('img/sector-blitz/sector-map.png', () => { layer = null; stage.draw(); });
      x.fillStyle = C('surface-player-body'); x.fillRect(0, 0, w, h);
      if (im) { const iw = Math.max(w, h * 1.5), ih = iw / 1.5; x.globalAlpha = .85; x.imageSmoothingEnabled = true; x.drawImage(im, (w - iw) / 2, (h - ih) / 2, iw, ih); }
      /* With few planets a dot of one pixel is lost: they grow as they thin out. */
      const d = dots.length > 900 ? 1 : dots.length > 120 ? 2 : dots.length > 12 ? 3 : 5;
      for (const p of dots) {
        const on = picked && picked.has(p.r.player_id);
        x.globalAlpha = on ? 1 : picked ? .28 : .85; x.fillStyle = C(on ? 'accent-primary-active' : p.tone);
        const k = on ? d + 1 : d; x.fillRect(p.x - (k >> 1), p.y - (k >> 1), k, k);
      }
      x.globalAlpha = 1;
      for (const p of dots) if (p.me) { x.strokeStyle = C('accent-primary-active'); x.lineWidth = 1; x.strokeRect(p.x - 4.5, p.y - 4.5, 9, 9); }
      return cv;
    }
    const stage = Paint.stage(map, (x, w, h, t) => {
      if (!layer || layer.width !== w || layer.height !== h) layer = planets(w, h);
      x.drawImage(layer, 0, 0);
      for (const q of placed) {
        const px = clamp(q.x, q.l, q.l + q.w), py = clamp(q.y, q.t, q.t + q.h), d = Math.hypot(px - q.x, py - q.y);
        x.fillStyle = C(q.us ? 'accent-destructive' : 'border');
        for (let k = 9; k < d; k += 2) x.fillRect(Math.round(q.x + (px - q.x) * k / d), Math.round(q.y + (py - q.y) * k / d), 1, 1);
        if (q.from) { x.fillStyle = C('accent-primary'); for (let i = 0; i < 26; i++) { if ((i + Math.floor(t * 8)) % 4 === 0) continue; x.fillRect(Math.round(q.from[0] + (q.x - q.from[0]) * i / 26), Math.round(q.from[1] + (q.y - q.from[1]) * i / 26), 1, 1); } }
        const r = 5 + Math.floor((t * 2.2) % 3) * 3;
        x.strokeStyle = C(q.us ? 'accent-destructive' : 'accent-primary'); x.lineWidth = 1;
        x.strokeRect(q.x - r + .5, q.y - r + .5, r * 2, r * 2); x.strokeRect(q.x - 3.5, q.y - 3.5, 7, 7);
      }
      if (over) { x.strokeStyle = C('text-body'); x.strokeRect(over.x - 5.5, over.y - 5.5, 11, 11); }
    });
    const nearest = e => {
      const b = map.getBoundingClientRect(), k = b.width / (map.clientWidth || 1) || 1, x = (e.clientX - b.left) / k, y = (e.clientY - b.top) / k;
      let best = null, d = 100;
      for (const p of dots) { const q = (p.x - x) ** 2 + (p.y - y) ** 2; if (q < d) { d = q; best = p; } }
      return best;
    };
    map.addEventListener('mousemove', e => {
      const p = nearest(e);
      if (p === over) return;
      over = p; map.style.cursor = p ? 'pointer' : ''; tip.hidden = !p; stage.draw();
      if (!p) return;
      const r = p.r, [w, h] = size(), words = el('span', 'fr-words');
      const state = r.dark === true ? ['In the dark', 'warning'] : num(r.planet_ore) === 0 ? ['Mined out', 'warning'] : num(r.mine_eta_s) !== null ? [r.mine_eta_s <= 0 ? 'Ready to mine' : 'Mines in ' + K.up(K.span(r.mine_eta_s)).toLowerCase(), 'hint'] : num(r.refine_eta_s) !== null ? [r.refine_eta_s <= 0 ? 'Ready to refine' : 'Refines in ' + K.up(K.span(r.refine_eta_s)).toLowerCase(), 'hint'] : null;
      words.append(K.L(K.up(K.places.name(r.planet_id) || r.planet_name || r.planet_id)), face(r.name + (num(r.ore) === null ? '' : ', ' + ore(num(r.ore)) + ' ore'), 'hint'));
      if (state) words.append(face(state[0], state[1]));
      tip.replaceChildren(K.pp(r.pfp_attrs, 32), words);
      tip.style.left = clamp(p.x + 12, 4, Math.max(4, w - 180)) + 'px'; tip.style.top = clamp(p.y - 20, 4, Math.max(4, h - 52)) + 'px';
    });
    map.addEventListener('mouseleave', () => { over = null; tip.hidden = true; stage.draw(); });
    map.addEventListener('click', e => { const p = nearest(e); if (p) window.Shell.open(p.r.planet_id); });

    function paintMap() {
      const rows = Live.rows(), sum = Live.sum(), slot = Live.state.roster, [w, h] = size();
      const key = [rows ? rows.length : -1, slot.at, w, h].join('|');
      if (key !== mapKey) {
        mapKey = key;
        if (rows) {
          layMap();
          const secs = alone ? [] : sectorsOf(sum), none = sum.sectors.get(0) || 0, lost = sum.sectors.get(null) || 0;
          labels.replaceChildren(...secs.map(([id, n]) => { const x = el('div', 'cm-sec cm-s' + id); x.append(K.L('SECTOR ' + String(id).padStart(3, '0')), face(n0(n) + (n === 1 ? ' planet' : ' planets'), 'hint')); return x; }),
            ...((none || lost) && secs.length ? [(() => { const x = el('div', 'cm-sec cm-s0'); if (none) x.append(K.L('NO SECTOR'), face(n0(none) + (none === 1 ? ' planet' : ' planets'), 'hint')); if (lost) x.append(face(n0(lost) + ' not placed', 'warning')); return x; })()] : []),
            ...(!secs.length && sum.planets ? [(() => { const x = el('div', 'cm-sec cm-s999'); x.append(K.L(n0(sum.planets) + (sum.planets === 1 ? ' PLANET' : ' PLANETS')), face(sum.dark ? n0(sum.dark) + ' dark' : '', 'warning')); return x; })()] : []));
          stage.draw();
          map.setAttribute('aria-label', 'Map of ' + n0(sum.planets) + ' planets' + (sum.dark ? ', ' + n0(sum.dark) + ' dark' : ''));
        }
      }
      const bad = !rows && slot.err, old = Live.stale('roster');
      const words = !rows && !slot.err ? 'READING THE MAP' : bad ? 'THE ROSTER DID NOT ANSWER' : rows && !sum.planets ? 'NO PLANET YET' : '';
      note.replaceChildren(...(words ? [K.L(words, bad ? 'warning' : 'hint')] : []), ...(bad ? [face(slot.err, 'hint'), K.btn('TRY AGAIN', 'secondary', () => Live.poke('roster'))] : []),
        ...(!words && old ? [small('Last read ' + K.ago(num(slot.v.refreshed_at_ms) || slot.at).toLowerCase() + ' ago', 'warning')] : []));
      note.className = 'cm-note' + (words ? '' : ' cm-old');
      note.hidden = !note.childNodes.length;
      paintCards();
    }
    function paintCards() {
      const rows = Live.rows() || [], [w, h] = size(), fights = Live.fights().slice(0, 9), many = fights.length > 3 || w < 520;
      learn(fights.map(f => f.theirs).filter(Boolean), () => { cardKey = ''; paintCards(); });
      const list = fights.map(f => {
        const at = rows.find(r => r.planet_id === f.planet), t = Live.state.war.v && (Live.state.war.v.targets || []).find(x => x && x.planet_id === f.planet);
        const home = !f.us && f.row && f.row.planet_id ? dots.find(d => d.r === f.row) : null;
        const [x, y] = spotOf(f.planet, num(at ? at.sector : t && t.sector) || 0, w, h, alone);
        const name = K.places.name(f.planet) || (at && at.planet_name) || f.planet, clock = F.clockWords(f);
        const word = { raid: f.us ? 'Raid' : 'Raiding', proof: 'Proof', siege: 'Siege', going: 'On the way', home: 'Coming home' }[f.state], st = clock || word;
        return { f, word, us: f.us, small: many && !f.us, x: Math.round(x), y: Math.round(y), from: home ? [home.x, home.y] : null, name, st, text: name + ' ' + st };
      });
      const key = JSON.stringify([list.map(q => [q.f.planet, q.x, q.y, q.small, q.name, q.f.state, q.f.us, q.f.ore, nameOf(q.f.theirs), nameOf(q.f.mine)]), w, h]);
      if (key === cardKey) return;
      cardKey = key;
      const keep = [...labels.children].map(x => [x.offsetLeft, x.offsetTop, x.offsetWidth, x.offsetHeight]);
      placed = place(list, w, h, keep);
      cards.replaceChildren(...placed.filter(q => !q.bare).map(q => {
        const n = door('cm-card' + (q.us ? ' cm-us' : '') + (q.small ? ' cm-mini' : ''), (q.us ? 'Raid on us at ' : 'Our fight at ') + q.name + ', ' + q.st + '. Opens the map', () => window.Shell.map(q.f.planet));
        n.style.left = q.l + 'px'; n.style.top = q.t + 'px'; n.style.width = q.w + 'px'; n.style.height = q.h + 'px';
        const title = K.L(K.up(q.name)); title.classList.add('el');
        const st = K.L(K.up(q.st), q.us ? 'destructive' : F.clockWords(q.f) ? 'primary' : 'hint'); st.dataset.clock = q.f.planet; st.dataset.word = q.word;
        if (q.small) { n.append(title, st); return n; }
        const words = el('span', 'fr-words'), l1 = el('span', 'cm-l'), l2 = el('span', 'cm-l'), foe = face(nameOf(q.f.theirs) || (q.us ? 'Raider not known' : ''), q.us ? 'destructive' : 'hint'); foe.classList.add('el');
        l1.append(title, K.sp(), st); l2.append(foe, K.sp(), small(q.f.ore === null ? '' : ore(q.f.ore) + ' ore', 'hint')); words.append(l1, l2);
        n.append(K.pp(q.f.row && q.f.row.pfp_attrs, 32), words);
        return n;
      }));
      stage.moving(placed.length > 0); stage.draw();
    }

    /* ── What needs you ── */
    let needKey = '';
    const verb = (q, i, cls) => { const x = K.btn(K.up(q.verb), cls ? 'primary' : 'secondary', q.act); x.classList.add('fr-btn'); if (KEYS[i]) { x.append(el('kbd', 'fr-key', KEYS[i])); x.dataset.verbKey = KEYS[i]; x.setAttribute('aria-keyshortcuts', KEYS[i]); } x.setAttribute('aria-label', q.verb + ', ' + q.title); return x; };
    let big = null, bar = null, topFight = null;
    function paintNeeds() {
      const slot = Live.state.needs, list = F.needList(), tall = document.documentElement.dataset.tall, lap = document.documentElement.dataset.frame === 'lap', H = needs.clientHeight;
      /* As many as stand under the first without covering it; the rest are counted. */
      const room = H ? 1 + clamp(Math.floor((H - (lap ? 120 : 156) - 18) / (lap ? 40 : 46)), 0, 3) : tall === 'short' ? 3 : 4;
      const free = Math.max(0, room - Math.max(1, list.length));
      /* With room to spare: where ore waits, from the war read's own targets. */
      const t = free && Live.state.war.v ? (Live.state.war.v.targets || []).filter(x => x && num(x.stored_ore) > 0 && !Live.fights().some(f => f.planet === x.planet_id)).sort((p, q) => q.stored_ore - p.stored_ore).slice(0, free) : [];
      for (const x of t) if (x.player_id && !K.places.name(x.planet_id)) K.places.setOwner(x.planet_id, x.player_id, x.name);
      K.places.need(t.map(x => x.planet_id)).then(() => { if (ctx.alive() && t.some(x => (needKey || '').indexOf(JSON.stringify(K.places.label(x.planet_id, x.planet_name))) < 0)) paintNeeds(); }, () => {});
      const key = JSON.stringify([!!slot.v, slot.err, list.map(q => [q.key, q.title, q.reason, q.verb, !!(q.fight && F.clockWords(q.fight))]), t.map(x => [x.planet_id, K.places.label(x.planet_id, x.planet_name), x.stored_ore]), room, Live.stale('needs') ? Math.floor(Date.now() / 60000) : 0, (Live.sum() || {}).work]);
      if (key === needKey) return tickNeeds();
      needKey = key;
      const at = document.activeElement && needs.contains(document.activeElement) ? document.activeElement.dataset.verbKey : null;
      const top = list[0], first = el('div', 'cm-first'), out = [first];
      big = bar = topFight = null;
      if (top) {
        const tone = top.urgent ? 'destructive' : 'warning', c0 = top.fight && F.clockWords(top.fight);
        const title = K.L(K.up(top.title), tone); title.classList.add('el'); first.title = [top.title, top.reason].filter(Boolean).join(' · ');
        if (c0) { topFight = top.fight; big = el('span', 'cm-big sui-text-' + tone, c0); bar = el('span', 'fr-bar cm-bar'); bar.append(el('b')); first.append(title, big); }
        else { const t2 = el('span', 'cm-mid sui-text-' + tone, K.up(top.title)); first.append(K.L('NEEDS YOU', 'hint'), t2); }
        const why = el('span', 'cm-why', K.glyphs ? K.glyphs(top.reason) : top.reason); first.append(why); if (bar) first.append(bar);
        first.append(K.sp(), verb(top, 0, true));
      } else {
        first.classList.add('cm-calm');
        if (!slot.v && slot.err) first.append(K.L('NOT READ', 'warning'), face(slot.err, 'hint'), K.sp(), K.btn('TRY AGAIN', 'secondary', () => Live.poke('needs')));
        else if (!slot.v) first.append(K.L('READING', 'hint'));
        else { const sum = Live.sum(); first.append(K.L('NOTHING NEEDS YOU', 'hint'), el('span', 'cm-big', 'ALL QUIET')); if (sum && sum.n && sum.work !== null) first.append(el('span', 'cm-why', n0(sum.work) + ' at work')); }
      }
      if (Live.stale('needs')) first.prepend(small('Last read ' + K.ago(slot.at).toLowerCase() + ' ago', 'warning'));
      list.slice(1, room).forEach((q, i) => {
        const r = el('div', 'cm-row'), words = el('span', 'fr-words'), name = K.L(K.up(q.title), q.urgent ? 'destructive' : 'warning'), sub = face(q.reason, 'hint'); name.classList.add('el'); sub.classList.add('el');
        words.append(name, sub); r.title = [q.title, q.reason].filter(Boolean).join(' · '); r.append(K.ic(q.icon, 'md', q.tone), words, verb(q, i + 1)); out.push(r);
      });
      for (const x of t) {
        const r = el('div', 'cm-row'), words = el('span', 'fr-words'), name = K.L(K.up(K.places.label(x.planet_id, x.planet_name))); name.classList.add('el');
        const b1 = K.btn('SEE IT', 'secondary', () => window.Shell.open(x.planet_id)); b1.classList.add('fr-btn');
        words.append(name, face(ore(num(x.stored_ore)) + ' ore there', 'hint')); r.append(K.ic('raid', 'md', 'text-hint'), words, b1); out.push(r);
      }
      if (list.length > room) out.push((() => { const m = door('cm-more', '', () => window.Shell.needs()); m.append(K.L(n0(list.length - room) + ' MORE', 'warning')); return m; })());
      needs.replaceChildren(...out);
      if (at) { const x = needs.querySelector('[data-verb-key="' + at + '"]'); if (x) x.focus({ preventScroll: true }); }
      tickNeeds();
    }
    function tickNeeds() {
      if (!topFight || !big) return;
      const c0 = Live.clock(topFight), w = F.clockWords(topFight);
      if (w === null) { needKey = ''; return; }
      if (big.textContent !== K.up(w)) big.textContent = K.up(w);
      bar.hidden = c0.share === null; bar.firstChild.style.width = Math.round((c0.share || 0) * 100) + '%';
      bar.firstChild.className = topFight.us ? 'fr-red' : '';
    }

    /* ── The production line ── */
    let lineKey = '', flow = [0, 0], held = 0, risk = 0;
    const art = (type, top) => { const x = el('span', 'cm-art'); for (const f of ['base'].concat(top || [])) { const im = document.createElement('img'); im.alt = ''; im.src = '../img/structs/' + type + '/' + type + (f === 'base' ? '-struct-' : '-') + f + '.png'; im.onerror = () => im.remove(); x.append(im); } return x; };
    const sprites = [art('extractor', 'top-drill'), art('ore-bunker', 'top-weapon'), art('refinery', 'top-bays'), (() => { const x = el('span', 'cm-art cm-alpha'); x.append(el('i', 'sui-icon sui-icon-alpha-matter')); return x; })(), art('generator', 'top-tube')];
    if (/_harness/.test(location.pathname)) for (const i of sprites.flatMap(x => [...x.querySelectorAll('img')])) i.src = i.getAttribute('src').replace('../', '');
    function paintLine() {
      const sum = Live.sum(), sp = Live.spare(), repl = Live.state.repl, r = (repl.v && repl.v.rates) || {}, inf = ((Live.state.orders.v && Live.state.orders.v.orders) || []).find(o => o && o.id === 'infuse');
      const og = num(r.ore_g_h), ag = num(r.alpha_ualpha_h), us = Live.fights().filter(f => f.us && f.ore);
      risk = us.reduce((n, f) => n + f.ore, 0); held = (sum && sum.ore) || 0; flow = [og || 0, (ag || 0) / 1e6];
      const wait = repl.v ? 'Not measured yet' : repl.err ? 'Not read' : 'Reading';
      const st = [
        ['Mining', og === null ? '—' : ore(og >= 100 ? Math.round(og) : og), og === null ? '' : '/h', og === null ? wait : sum && sum.mineReady ? n0(sum.mineReady) + ' ready' : '', 'hint', '#cluster/queue'],
        ['Ore waiting', sum ? ore(sum.ore) : '—', '', risk ? ore(risk) + ' being raided' : '', 'destructive', '#assets/ore'],
        ['Refining', ag === null ? '—' : F.grams(ag >= 1e8 ? Math.round(ag / 1e6) * 1e6 : ag), ag === null ? '' : '/h', ag === null ? wait : sum && sum.refineReady ? n0(sum.refineReady) + ' ready' : '', 'hint', '#cluster/queue'],
        ['Alpha', sum && sum.alpha !== null ? F.grams(sum.alpha >= 1e8 && sum.alpha < 1e9 ? Math.round(sum.alpha / 1e6) * 1e6 : sum.alpha) : '—', '', inf ? (inf.state === 'running' ? 'Infuses by Order' : 'Infuse is ' + (inf.hold ? 'held' : 'off')) : '', 'hint', '#assets'],
        ['Power', sp && sp.supply !== null ? kw(sp.supply) : '—', '', sp && sp.spare !== null ? (sp.spare < 0 ? 'Over by ' + kw(-sp.spare) : kw(sp.spare) + ' spare') : Live.state.power.err ? 'Not read' : '', sp && sp.spare < 0 ? 'destructive' : sp && sp.soon ? 'warning' : 'hint', '#energy/power'],
      ];
      const old = [Live.stale('repl'), Live.stale('roster'), Live.stale('repl'), Live.stale('roster'), Live.stale('power')], src = ['repl', 'roster', 'repl', 'roster', 'power'];
      old.forEach((o, i) => { if (o) { st[i][3] = 'Read ' + K.ago(src[i] === 'roster' ? num(Live.state.roster.v.refreshed_at_ms) || Live.state.roster.at : Live.state[src[i]].at).toLowerCase() + ' ago'; st[i][4] = 'warning'; } });
      const key = JSON.stringify(st);
      if (key !== lineKey) {
        lineKey = key;
        const had = spots.contains(document.activeElement) ? [...spots.children].indexOf(document.activeElement) : -1;
        spots.replaceChildren(...st.map((q, i) => {
          const n = door('cm-spot', q[0] + ', ' + q[1] + q[2] + (q[3] ? ', ' + q[3] : ''), go(q[5])), words = el('span', 'fr-words'), v = el('span', 'fr-n');
          const m = /^([−-]?[\d.,]+)\s*(.*)$/.exec(F.brief(q[1])); v.append(m ? m[1] : q[1]); if ((m && m[2]) || q[2]) v.append(el('small', '', (m ? m[2] : '') + q[2]));
          words.append(small(q[0], 'hint'), v, face(q[3] || '\u00a0', q[4])); n.append(sprites[i], words); return n;
        }));
        if (had >= 0) spots.children[had].focus({ preventScroll: true });
      }
      conveyor.moving(!!(flow[0] || flow[1])); conveyor.draw();
    }
    /* Ore in from the left, waiting in the middle, Alpha out to power: more rows for more an hour, red for ore under raid. */
    const conveyor = Paint.stage(belt, (x, w, h, t) => {
      const X = i => Math.round(w * i / 5), top = 2, hh = 20, most = Math.max(1, flow[0], flow[1]);
      x.fillStyle = C('border'); x.fillRect(0, top, w, 1); x.fillStyle = C('border-subtle'); x.fillRect(0, top + hh - 1, w, 1);
      const run = (x0, x1, col, rate) => {
        if (!(rate > 0)) return;
        const rows = clamp(Math.round(rate / most * 5), 1, 5), off = (t * 26) % 11; x.fillStyle = C(col);
        for (let j = 0; j < rows; j++) { const y = top + 3 + Math.round((5 - rows) / 2 * 3.2 + j * 3.2); for (let p = x0 - 11 + ((off + j * 4.3) % 11); p < x1; p += 11) { const q = Math.floor(p); if (q >= x0 && q <= x1 - 3) x.fillRect(q, y, 3, 2); } }
      };
      run(0, X(1), 'text-hint', flow[0]); run(X(2), X(3), 'text-hint', flow[1]); run(X(3), X(4), 'accent-secondary', flow[1]); run(X(4), w, 'accent-primary', flow[1]);
      /* The ore waiting, against an hour of mining: a full yard is four hours of it. */
      const cols = Math.floor((X(2) - X(1) - 8) / 4), n = held ? clamp(Math.round(held / Math.max(1, flow[0] * 4 || held) * cols * 4), 1, cols * 4) : 0, red = held ? Math.round(n * Math.min(1, risk / held)) : 0;
      for (let i = 0; i < n; i++) { x.fillStyle = C(i >= n - red ? 'accent-destructive' : 'text-hint'); x.fillRect(X(2) - 7 - Math.floor(i / 4) * 4, top + 3 + (i % 4) * 4, 3, 3); }
      x.fillStyle = C('border'); for (let i = 1; i < 5; i++) x.fillRect(X(i) - 2, top - 2, 2, hh + 4);
    });

    /* ── The next 24 hours ── */
    let dayKey = '', d = { bins: [], known: 0, ready: 0, dates: [] }, at = null;
    const WHAT = { rental_in: 'Rental ends', rental_out: 'Your sale ends', build: 'Built' };
    const hx = (sec, w) => Math.round(sec / (HOURS * 3600) * w);
    const strip24 = Paint.stage(hz, (x, w, h) => {
      const base = h - 13, most = Math.max(1, ...d.bins), g = w / STEPS;
      d.bins.forEach((n, i) => { if (!n) return; const k = Math.max(2, Math.round(n / most * (base - 18))); x.fillStyle = C(at !== null && Math.floor(at * STEPS) === i ? 'accent-primary' : 'border'); x.fillRect(Math.round(i * g) + 1, base - k, Math.max(2, Math.floor(g) - 2), k); });
      x.fillStyle = C('border-subtle'); x.fillRect(0, base, w, 1);
      const t0 = new Date(); let next = 3600 - (t0.getMinutes() * 60 + t0.getSeconds()), hour = t0.getHours() + 1;
      for (; next < HOURS * 3600; next += 3600, hour++) x.fillRect(hx(next, w), base + 1, 1, hour % 3 ? 2 : 5);
      for (const e of d.dates) { x.fillStyle = C(e.short ? 'accent-destructive' : e.what === 'build' ? 'accent-primary' : 'text-warning'); x.fillRect(hx(e.at, w), (e.lane || 0) * 13, 2, base - (e.lane || 0) * 13); }
      if (at !== null) { x.fillStyle = C('accent-primary-active'); x.fillRect(Math.round(at * w), 0, 1, base); }
    });
    function paintDay() {
      const w = hz.clientWidth || 1084, minute = Math.floor(Date.now() / 60000), key = [Live.state.roster.at, !!Live.state.roster.err, Live.state.power.at, w, minute, !!Live.rows()].join('|');
      if (key === dayKey) return;
      dayKey = key;
      d = Live.pure.ahead(Live.rows(), Live.state.power.v, Date.now(), HOURS, STEPS, Live.pure.cycles(Live.state.roster.v));
      const age = Live.state.power.at ? (Date.now() - Live.state.power.at) / 1000 : 0;
      for (const e of d.dates) e.at = Math.max(0, e.at - age);
      const out = [], t0 = new Date(); let next = 3600 - (t0.getMinutes() * 60 + t0.getSeconds()), hour = t0.getHours() + 1;
      for (; next < HOURS * 3600 - 2400; next += 3600, hour++) if (hour % 3 === 0) { const x = small(String(hour % 24).padStart(2, '0') + ':00', 'hint'); x.className += ' cm-tick'; x.style.left = hx(next, w) + 3 + 'px'; out.push(x); }
      /* Two lines of names; one that would stand on another is left to its mark and the count at the right. */
      const ends = [-1, -1]; let left = 0;
      for (const e of d.dates) {
        const text = (WHAT[e.what] || 'Ends') + (e.name ? ', ' + (e.what === 'build' && e.count > 1 ? n0(e.count) + ' ' : '') + e.name : '') + (e.short ? ', short' : ''), wide = text.length * 5.4 + 12, x0 = Math.min(hx(e.at, w) + 5, w - wide), lane = ends.findIndex(q => x0 > q);
        if (lane < 0) { left++; continue; }
        ends[lane] = x0 + wide; e.lane = lane;
        const n = door('cm-date', text + ' in ' + K.span(e.at), go('#energy/outlook')); n.style.left = x0 + 'px'; n.style.top = lane * 13 + 'px'; n.append(face(text, e.short ? 'destructive' : e.what === 'build' ? 'primary' : 'warning')); out.push(n);
      }
      marks.replaceChildren(...out);
      hz.setAttribute('aria-label', d.bins.reduce((p, q) => p + q, 0) + ' mines and refines come ready in the next 24 hours' + (d.ready ? ', ' + d.ready + ' are ready now' : '') + ', and ' + d.dates.length + ' power dates');
      sayDay(left); strip24.draw();
    }
    function sayDay(left) {
      const total = d.bins.reduce((p, q) => p + q, 0);
      if (at === null) said.textContent = K.up(!Live.rows() ? (Live.state.roster.err ? 'NOT READ' : 'READING') : (d.known ? (d.ready ? n0(d.ready) + ' READY NOW · ' : '') + n0(total) + (total === 1 ? ' MINE OR REFINE' : ' MINES AND REFINES') + (d.ready ? ' TO COME' : '') : 'NO MINE OR REFINE UNDER WAY') + (left ? ' · ' + left + ' MORE DATES' : ''));
      else { const i = Math.floor(at * STEPS), t = new Date(Date.now() + at * HOURS * 3.6e6); said.textContent = K.up(String(t.getHours()).padStart(2, '0') + ':' + String(t.getMinutes() < 30 ? '00' : '30') + ' · ' + n0(d.bins[i] || 0) + ' COME READY'); }
    }
    strip.addEventListener('mousemove', e => { const b = hz.getBoundingClientRect(); at = clamp((e.clientX - b.left) / (b.width || 1), 0, .9999); sayDay(); strip24.draw(); });
    strip.addEventListener('mouseleave', () => { at = null; dayKey = ''; paintDay(); });

    /* ── Living ── */
    const all = () => { if (!ctx.alive()) return; paintMap(); paintNeeds(); paintLine(); paintDay(); };
    let soon = null;
    const later = () => { if (!soon) soon = setTimeout(() => { soon = null; all(); }, 20); };
    const off = Live.watch(later), tick = setInterval(() => {
      if (document.hidden) return;
      tickNeeds(); if (topFight && needKey === '') paintNeeds();
      for (const x of cards.querySelectorAll('[data-clock]')) { const f = Live.fights().find(q => q.planet === x.dataset.clock), w = K.up((f && F.clockWords(f)) || x.dataset.word); if (x.textContent !== w) x.textContent = w; }
      paintDay();
    }, 1000);
    const pick = e => { picked = e.detail ? e.detail.ids : null; layer = null; stage.draw(); }, resized = () => { mapKey = cardKey = dayKey = needKey = ''; later(); };
    window.addEventListener('fr-pick', pick); window.addEventListener('fr-size', resized);
    /* The sector names are as wide as their face: the cards are placed again once it has loaded. */
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (ctx.alive()) resized(); });
    ctx.cleanup(() => { off(); clearInterval(tick); clearTimeout(soon); window.removeEventListener('fr-pick', pick); window.removeEventListener('fr-size', resized); for (const q of [stage, conveyor, strip24]) q.stop(); });
    all();
  }

  window.Shell.register('command', { title: 'Command', about: 'What needs you now', bare: true, subs: [['now', 'NOW'], ['away', 'SINCE YOU LEFT']], render(ctx) { (ctx.sub === 'away' && window.ConsoleAway ? window.ConsoleAway.render : now)(ctx); } });
  window.ConsoleCommand = { pure: { spotOf, place } };
})();
