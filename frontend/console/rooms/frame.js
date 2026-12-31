/* Structs Desktop — the Console's frame: rail, top strip, bar at the foot, scale.
 *
 * shell.js still owns the router, the tickets, the floats and the dock. It builds its parts and hands them here
 * (ConsoleFrame.build), and this lays them out: the rail with one reading per room, the clock under it, FIND beside the
 * tabs, and the bar with the six groups and what needs you next. Rooms draw in the middle, old and new alike: a room
 * registered with `bare: true` brings its own panels, any other keeps the one panel it has always had.
 *
 * Keys, when no field has them: Q W E R T Y U I O the rooms · 1–6 the groups · K find · A S D F the acts on show.
 * An act opens its ticket; no key signs anything by itself.
 */
(function () {
  'use strict';
  const K = window.Kit, S = window.ConsoleServices, Live = window.ConsoleLive;
  const el = K.el, $ = id => document.getElementById(id);
  const KEYS = 'QWERTYUIO', VERBS = 'ASDF';
  const cap = s => String(s || '').replace(/^\w/, c => c.toUpperCase());
  const low = K.low;
  const n0 = n => (n === null || n === undefined ? '—' : Math.round(n).toLocaleString('en-US'));
  /* Two faces, small: `s` is the reading face at 8 px, `l` the caps label. */
  const s = (text, t) => el('span', 'fr-s' + (t ? ' sui-text-' + t : ''), text);
  const l = (text, t) => { const x = K.L(K.up(text), t); return x; };
  const face = (text, t) => s(K.glyphs ? K.glyphs(text) : text, t);

  /* ── Scale ─────────────────────────────────────────────────────────────────
     The frame is drawn for 1280×720 and magnified in half steps, so the pixel face stays crisp. Under that size it keeps
     1.5 and the layout gets smaller instead (a laptop, then a short one). The player's text size multiplies it. */
  const SIZE = { small: 2 / 3, medium: 1, large: 4 / 3, xlarge: 5 / 3 };
  function scaleOf(w, h, text) {
    const fit = Math.min(w / 1280, h / 720);
    const base = w < 1024 || h < 560 ? 1 : fit >= 1.5 ? Math.floor(fit * 2) / 2 : 1.5;
    const want = base * (SIZE[text] || 1);
    /* Never so large that the frame has no room for a screen. */
    return Math.max(1, Math.min(want, Math.max(1, Math.min(w / 720, h / 420))));
  }
  function fitScale() {
    const d = document.documentElement, w = window.innerWidth || 1280, h = window.innerHeight || 720, k = scaleOf(w, h, d.dataset.text);
    d.style.setProperty('--sx-scale', String(Math.round(k * 1000) / 1000));
    const L = w / k, H = h / k;
    d.dataset.frame = L >= 1600 ? 'wide' : L >= 1080 ? 'full' : 'lap';
    d.dataset.tall = H < 520 ? 'short' : H < 620 ? 'mid' : 'full';
    d.dataset.slim = L < 720 ? '1' : '';
    /* The rail drops its icons when nine rooms with their readings would not fit under them. */
    const list = P && P.rail.querySelector('.sx-rail-list');
    d.dataset.rail = list && list.clientHeight && d.dataset.frame === 'lap' && (list.clientHeight - 26) / 9 < 44 ? 'tight' : '';
    paintSide();
    window.dispatchEvent(new CustomEvent('fr-size', { detail: { w: L, h: H } }));
  }

  /* ── Groups ────────────────────────────────────────────────────────────────
     Six slots over the roster. A slot holds a behaviour or one of a few states; it is this account's own choice, kept on
     this machine. Until a slot is chosen the biggest behaviours fill it. */
  const STATES = {
    ':dark': ['In the dark', 'unpowered', r => r.dark === true && !r.err],
    ':ready': ['Not done today', 'mine', r => ['mine', 'refine'].some(k => (x => !!x && x.left)(Live.pure.run(r, k)))],
    ':dry': ['Mined out', 'planet', r => !!r.planet_id && Live.pure.num(r.planet_ore) === 0],
    ':out': ['Out raiding', 'raid', r => away().has(r.player_id)],
    ':unread': ['Not read', 'alert', r => !!r.err],
  };
  const FILL = [':dark', ':out', ':dry', ':ready', ':unread'];
  const away = () => new Set(Live.fights().filter(f => !f.us).map(f => f.mine));
  let mine = { key: '', slots: [null, null, null, null, null, null] };
  function loadGroups(me) {
    const key = 'structs.console.groups.' + (me || '');
    if (mine.key === key) return;
    mine = { key, slots: [null, null, null, null, null, null] };
    try { const v = JSON.parse(localStorage.getItem(key) || 'null'); if (Array.isArray(v)) mine.slots = mine.slots.map((x, i) => (typeof v[i] === 'string' && v[i].length <= 80 ? v[i] : null)); } catch (e) { /* the biggest fill them */ }
  }
  function saveGroup(i, id) {
    mine.slots[i] = id;
    try { localStorage.setItem(mine.key, JSON.stringify(mine.slots)); } catch (e) { /* kept for this window */ }
    paintBar();
  }
  const label = id => (STATES[id] ? STATES[id][0] : (names.get(id) || low(id === 'bait' ? 'decoy' : id).replace(/[-_]+/g, ' ')));
  const names = new Map();
  async function learnBehaviours() {
    try { const d = await S.profiles(); for (const p of (d && d.profiles) || []) if (p && p.id && p.label) names.set(p.id, String(p.label).split(' — ')[0]); paintBar(); } catch (e) { /* the ids stand in */ }
  }
  /* What stands in the six slots now: [{id, label, icon, rows}]. */
  function groups() {
    const sum = Live.sum(), rows = Live.rows() || [], used = new Set(mine.slots.filter(Boolean));
    const big = sum ? [...sum.by.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(x => x[0]).filter(id => id && !used.has(id)) : [];
    const spare = big.slice(0, 4).concat(FILL.filter(x => !used.has(x)));
    return mine.slots.map(id => {
      const g = id || spare.shift() || null;
      return g ? { id: g, own: !!id, label: label(g), rows: rows.filter(r => r.role !== 'primary' && (STATES[g] ? STATES[g][2](r) : Live.pure.behaviour(r) === g)) } : null;
    });
  }
  /* A group's one line: what is wrong with it, else how many it is. */
  function stateOf(g, fights) {
    const ids = new Set(g.rows.map(r => r.player_id));
    const raided = fights.filter(f => f.us && ids.has(f.mine)).length;
    if (raided) return [raided + ' raided', 'destructive', true];
    const says = (Live.sum() || {}).dark !== null, dark = says ? g.rows.filter(r => r.dark === true && !r.err).length : 0;
    if (dark && !STATES[g.id]) return [n0(dark) + ' dark', 'warning'];
    if (!STATES[g.id]) { const out = fights.filter(f => !f.us && ids.has(f.mine)).length; if (out) return [n0(out) + ' away', '']; }
    if (g.id === ':dark' && !says) return ['—', 'hint'];
    return [n0(g.rows.length), g.rows.length && g.id === ':dark' ? 'warning' : 'hint'];
  }

  /* ── The rail's readings ───────────────────────────────────────────────── */
  const kw = mw => { const n = Number(mw); return Math.abs(n) >= 1e9 ? (n / 1e9).toFixed(2) + ' MW' : Math.abs(n) >= 1e6 ? (Math.abs(n) >= 1e8 ? Math.round(n / 1e6) : (n / 1e6).toFixed(1)) + ' kW' : Math.round(n / 1e3) + ' W'; };
  /* A figure of three whole digits says one more: 271.49 kg is 271.5 kg. */
  const brief = t => String(t).replace(/^([−-]?\d{3})\.(\d{2,})/, (m, a, b) => Number(a + '.' + b).toFixed(1).replace('-', '−'));
  /* The feed's own '3 build(s)', said as one says it. */
  const plural = t => String(t).replace(/\b(\d[\d,]*)( [^()·;,]*?)\((e?s)\)/g, (m, n, w, s) => n + w + (n === '1' ? '' : s));
  const lap = () => document.documentElement.dataset.frame === 'lap';
  function readings(st) {
    const out = {}, sum = Live.sum(), sp = Live.spare(), fights = Live.fights(), on = fights.filter(f => f.us).length, needs = st ? st.counts.needs : null;
    out.command = on ? [on + (on === 1 ? ' raid on us' : ' raids on us'), 'destructive'] : needs ? [needs + (needs === 1 ? ' needs you' : ' need you'), 'warning'] : Live.state.needs.v ? ['All quiet'] : null;
    if (sum) out.armada = sum.dark ? [n0(sum.dark) + ' dark', 'warning'] : sum.unread > sum.n / 10 ? [n0(sum.unread) + ' not read', 'warning'] : [!sum.n ? 'No replicants' : n0(sum.n) + (sum.n === 1 ? ' replicant' : lap() ? '' : ' replicants')];
    if (sp && sp.soon) out.energy = sp.soon.short_in_secs > 0 ? ['Short in ' + low(K.span(sp.soon.short_in_secs)).replace(/^(\S+) (\w)\w*$/, (m, a, b) => a + (b.toLowerCase() === 'm' ? ' min' : ' ' + b.toLowerCase())), 'warning'] : ['Short now', 'destructive'];
    else if (sp && sp.spare !== null) out.energy = [(Math.abs(sp.spare) >= 1e10 ? (sp.spare / 1e9).toFixed(1) + ' MW' : kw(sp.spare)) + ' spare', sp.spare < 0 ? 'destructive' : ''];
    if (Live.state.war.v) { const ours = fights.filter(f => !f.us && f.state !== 'home').length; out.war = on ? [on + ' on us', 'destructive'] : ours ? [ours + (ours === 1 ? ' raid out' : ' raids out')] : ['No fight on']; }
    if (sum && sum.alpha !== null) out.assets = [brief(grams(sum.alpha))];
    const h = Live.state.repl.v && Live.state.repl.v.hashing;
    const today = Live.day();
    if (today && !today.on) out.cluster = [today.off ? 'Off' : 'Paused', 'warning'];
    else if (today && today.miss) out.cluster = ['Short by ' + n0(today.miss), 'warning'];
    else if (h && Number.isFinite(h.running)) out.cluster = [h.running ? n0(h.running) + (h.running === 1 ? ' proof on' : ' proofs on') : 'Idle', h.saturated ? 'warning' : ''];
    const asks = Live.state.needs.v && Array.isArray(Live.state.needs.v.rows) ? Live.state.needs.v.rows.filter(r => r && r.room === 'galaxy').length : 0;
    if (asks) out.guild = [asks + (asks === 1 ? ' is waiting' : ' are waiting'), 'warning'];
    /* Raid with no planet worth a raid is waiting, not stuck. */
    const o = Live.state.orders.v, blocked = o && Array.isArray(o.orders) ? o.orders.filter(x => x && x.state === 'blocked' && x.blocked_by !== 'targets').length : null;
    if (bad) out.settings = [bad, 'warning'];
    else if (o && o.signing && o.signing.paused) out.settings = [lap() ? 'Paused' : 'Signing paused', 'warning'];
    else if (blocked) out.settings = [blocked + (blocked === 1 ? ' Order stuck' : ' Orders stuck'), 'warning'];
    else if (o) out.settings = ['Running'];
    return out;
  }
  const grams = ualpha => (window.StructsUnits ? window.StructsUnits.fmtGrams(ualpha).replace(/^([\d.,−-]+)/, '$1 ') : '—');
  let bad = '';

  /* ── Build ─────────────────────────────────────────────────────────────── */
  let P = null, st = null, room = '', sel = null, now = null, verbs = [], barKey = '', clockText = '';
  const chunk = (cls, grow) => { const c = el('div', 'sui-panel-chunk' + (grow ? ' sui-mod-grow sui-mod-shrink' : '') + (cls ? ' ' + cls : '')); return c; };
  const joint = () => el('div', 'sui-panel-connector');

  function build(parts) {
    P = parts; st = parts.state;
    const { frame, rail, main, screen, navIcon } = parts;
    document.documentElement.dataset.fr = '1';
    /* The rail in three screens: who is playing, the rooms, the clock. */
    const rooms = rail.chunk.querySelector('.sui-screen'), list = rooms.querySelector('.sx-rail-list'), who = list.querySelector('.sx-who');
    const top = screen(false); top.classList.add('fr-who'); top.append(who); rail.chunk.prepend(top);
    [...list.querySelectorAll('.sx-rail-item')].forEach((a, i) => {
      const lab = a.querySelector('.sui-text-label'), icon = a.querySelector('.sui-icon');
      if (icon) icon.classList.replace('sui-icon-sm', 'sui-icon-md');
      const text = el('span', 'fr-rt'); text.append(lab, el('span', 'fr-s fr-read'));
      a.append(text);
      if (KEYS[i]) { a.dataset.key = KEYS[i]; a.setAttribute('aria-keyshortcuts', KEYS[i]); }
    });
    const clock = screen(false); clock.classList.add('fr-clock'); clock.id = 'fr-clock';
    clock.append(el('span', 'fr-time', '—'), s('', 'hint'), bar(0));
    rail.chunk.append(clock);

    /* The top strip becomes a panel of its own; the room's panel keeps only the room. */
    const strip = main.items.closest('.sui-screen'), tools = el('div', 'sui-screen'), col = el('div'), head = el('div', 'sui-panel sui-theme-player');
    col.id = 'fr-col'; head.id = 'fr-top';
    const a = chunk('', true), b = chunk('fr-tools');
    a.append(strip); const nav = el('div', 'sui-screen-nav'); nav.append(main.right); tools.append(nav); b.append(tools);
    head.append(el('div', 'sui-panel-edge-left'), a, joint(), b, el('div', 'sui-panel-edge-right'));
    const find = navIcon('fr-find', 'Find, K', () => window.Shell.menu()); find.id = 'fr-find';
    find.setAttribute('aria-keyshortcuts', 'K'); find.append(K.L('FIND'), el('kbd', 'fr-key', 'K'));
    main.right.prepend(find);
    col.append(head, main.panel, foot());
    frame.append(col, side());

    window.addEventListener('resize', fitScale); window.addEventListener('resize', () => { if (P && $('fr-now')) roomFor(); });
    window.addEventListener('sx-pref', () => paintBar());
    new MutationObserver(l => { if (l.some(m => m.oldValue !== document.documentElement.dataset.text)) fitScale(); }).observe(document.documentElement, { attributes: true, attributeOldValue: true, attributeFilter: ['data-text'] });
    fitScale();
    document.addEventListener('keydown', onKey);
    Live.watch(() => paint());
    learnBehaviours();
    setInterval(tick, 1000); tick();
  }
  const bar = share => { const x = el('span', 'fr-bar'), b = el('b'); b.style.width = Math.round((share || 0) * 100) + '%'; x.append(b); return x; };

  function foot() {
    const p = el('div', 'sui-panel sui-theme-player'); p.id = 'fr-foot';
    const g = chunk('fr-groups'); g.setAttribute('role', 'toolbar'); g.setAttribute('aria-label', 'Groups');
    const c = chunk('fr-now', true), scr = el('div', 'sui-screen sui-screen-full-width'); scr.id = 'fr-now'; c.append(scr);
    p.append(el('div', 'sui-panel-edge-left'), g, joint(), c, el('div', 'sui-panel-edge-right'));
    return p;
  }
  /* A wide window has room for what matters in every room: needs, fights, the latest. */
  function side() {
    const p = el('div', 'sui-panel sui-theme-player'); p.id = 'fr-side';
    p.setAttribute('role', 'complementary'); p.setAttribute('aria-label', 'What needs you');
    const c = chunk('', true); p.append(el('div', 'sui-panel-edge-left'), c, el('div', 'sui-panel-edge-right'));
    for (const id of ['fr-side-needs', 'fr-side-fights', 'fr-side-late']) { const x = el('div', 'sui-screen sui-screen-full-width'); x.id = id; c.append(x); }
    return p;
  }

  /* ── Paint ─────────────────────────────────────────────────────────────── */
  let queued = false;
  function paint() {
    if (queued || !P) return;
    queued = true;
    /* Several reads land together: one drawing for all of them. */
    setTimeout(() => { queued = false; paintRail(); paintBar(); paintSide(); tick(); }, 16);
  }
  /* The read each room's line comes from: an old one is dimmed. */
  const FROM = { command: 'needs', armada: 'roster', war: 'war', energy: 'power', assets: 'roster', guild: 'needs', cluster: 'repl' };
  function paintRail() {
    if (!P) return;
    const read = readings(st);
    for (const a of P.rail.querySelectorAll('.sx-rail-item')) {
      const r = read[a.dataset.room], x = a.querySelector('.fr-read'); if (!x) continue;
      const text = r ? face(r[0]).textContent : '';
      if (x.textContent !== text) x.textContent = text;
      x.className = 'fr-s fr-read' + (r && r[1] ? ' sui-text-' + r[1] : ' sui-text-hint') + (r && FROM[a.dataset.room] && Live.stale(FROM[a.dataset.room]) ? ' fr-old' : '');
      const name = low(a.dataset.room === 'cluster' ? 'work' : a.dataset.room === 'lab' ? 'intel' : a.dataset.room === 'settings' ? 'system' : a.dataset.room);
      a.setAttribute('aria-label', name + (text ? ', ' + text : '')); a.title = name + (text ? ' · ' + text : '') + (a.dataset.key ? '  ' + a.dataset.key : '');
    }
  }
  function tick() {
    const c = $('fr-clock'); if (!c) return;
    const d = new Date(), t = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    const r = Live.state.roster.v, block = r && Live.pure.num(r.current_block), queue = Live.state.orders.v && Live.state.orders.v.signing;
    /* While acts wait to be signed the clock says how many; else the block the app last read. */
    const waiting = queue && !Live.stale('orders') && Number(queue.queued) > 0 ? Number(queue.queued) : 0;
    const line = waiting ? n0(waiting) + ' to sign' : Live.stale('roster') || (Live.state.roster.err && !block) ? 'Not answering' : block ? 'Block ' + n0(block) : 'No block yet';
    const text = t + line;
    if (text !== clockText) { clockText = text; c.children[0].textContent = t; c.children[1].textContent = line; c.children[1].className = 'fr-s ' + (waiting ? 'sui-text-primary' : 'sui-text-hint'); }
    c.children[2].firstChild.style.width = Math.round(d.getSeconds() / 59 * 100) + '%';
    if (now && now.tick) now.tick();
    tickSide();
  }

  /* What stands at the right of the bar: the group picked, else what needs you first, else the last thing that happened. */
  function onBar() {
    const needs = raided().concat(needList());
    if (sel !== null) {
      const g = groups()[sel], top = needs[0], raid = top && top.fight && top.fight.us ? top : null;
      /* A raid on us keeps its clock and its key beside whatever is picked. */
      if (g) return { head: n0(g.rows.length), sub: g.label, big: true, raid, tick: raid ? () => clockWords(raid.fight) : null, verbs: (raid ? [{ t: raid.verb, tone: 'primary', go: raid.act }] : []).concat([
        { t: 'FIELD', go: () => { const id = g.id; window.Shell.go('#armada/field/by/' + encodeURIComponent(id.replace(/^:/, ''))); } },
        { t: 'CHANGE', go: () => choose(sel) }]) };
    }
    /* Command says it large already: there the bar tells what happened last. */
    /* The fight in front has its own clock and its own ways out: the bar tells the next thing instead. */
    const shown = /^#war\/fights\/(2-\d+)(?!.*\/@)/.exec(location.hash), rest = needs.filter(x => !(shown && x.fight && x.fight.planet === shown[1]));
    if (rest.length && room !== 'command') {
      const q = rest[0];
      return { head: q.title, sub: q.reason, tone: q.urgent ? 'destructive' : 'warning', tick: q.fight ? () => clockWords(q.fight) : null,
        verbs: [{ t: q.verb, tone: 'primary', go: q.act }].concat(rest.length > 1 ? [{ t: n0(rest.length - 1) + ' MORE', go: () => window.Shell.go('#command') }] : []) };
    }
    const last = lately(1)[0];
    if (last) return { head: last.words, sub: last.when, verbs: [] };
    if (Live.state.needs.err && !Live.state.needs.v && room !== 'command') return { head: 'Not answering', sub: Live.state.needs.err, tone: 'warning', verbs: [{ t: 'TRY AGAIN', go: () => Object.keys(Live.state).forEach(k => Live.poke(k)) }] };
    return { head: '', sub: '', verbs: [] };
  }
  /* A raid on a replicant is its Orders' to fight, so it is no need of yours; it still comes first on the bar. */
  function raided() {
    return Live.fights().filter(f => f.us && !f.need).map(f => {
      const d = (Live.state.raids.v && Array.isArray(Live.state.raids.v.raids) ? Live.state.raids.v.raids : []).find(r => r && r.planet_id === f.planet) || {}, who = (id, name) => (id || name ? window.Shell.named(name, id) : '');
      const foe = who(f.theirs, d.attacker_name), ours = f.row ? f.row.name : who(f.mine, d.defender_name) || K.places.name(f.planet) || f.planet;
      return { key: 'raid-' + f.planet, title: ours, reason: [foe ? 'Raided by ' + foe : 'Raided, raider not known', f.ore ? window.StructsUnits.fmtScale(f.ore, 'ore') + ' ore' : ''].filter(Boolean).join(', '), verb: 'SEE IT', urgent: true, fight: f, act: () => window.Shell.go('#war/fights/' + f.planet) };
    });
  }
  /* The needs, read and ordered the way the needs panel has them. */
  function needList() {
    const d = Live.state.needs.v, rows = d && Array.isArray(d.rows) ? d.rows.filter(r => r && typeof r === 'object') : [], read = window.Shell && window.Shell.needRead;
    if (!read) return [];
    const fights = Live.fights();
    return window.ConsoleMenu.needOrder(rows).map(r => { let q; try { q = read(r); } catch (e) { return null; } if (/^drained:/.test(r.key || '')) q.title = 'Your planet is mined out'; q.fight = fights.find(f => f.need === r) || null; return q; }).filter(Boolean);
  }
  const clockWords = f => { const c = Live.clock(f); return c ? (c.over ? 'Any moment' : K.clock(c.left)) : null; };
  /* An Order that reports a count every scan is one line for the half hour, added up; a count of nothing is not news. */
  const FOLD_MS = 1800000, COUNT = /^((?:[a-z]+ )?)(\d[\d,]*)( [^\d]+)$/i;
  /* "3 shot" once two lines of one are added up is "3 shots". */
  const ONE = /^ (shot|raid|proof|struct|ship|planet|player|replicant|step|target|try)(?:\(e?s\)|s\b|\b)/i, many1 = (t, v) => t.replace(ONE, (m, w) => ' ' + (v === 1 ? w : /y$/.test(w) ? w.slice(0, -1) + 'ies' : w + 's'));
  function fold(list) {
    const out = [], open = new Map();
    for (const x of list) {
      const parts = String(x.words).replace(/^[·\s]+/, '').split(' · ').map(p => p.match(COUNT));
      if (x.actor !== 'ORDER' || !x.order || !parts.every(Boolean)) { out.push(x); continue; }
      let to = open.get(x.order);
      if (!to || to.from - Number(x.t_ms) > FOLD_MS) open.set(x.order, to = { from: Number(x.t_ms), sums: new Map(), line: null });
      for (const [, a, n, b] of parts) { const k = a.toLowerCase() + '#' + many1(b, 1), v = Number(n.replace(/,/g, '')); if (v) to.sums.set(k, (to.sums.get(k) || 0) + v); }
      if (!to.sums.size) continue;
      if (!to.line) out.push(to.line = Object.assign({}, x));
      to.line.words = [...to.sums].map(([k, v]) => { const [a, b] = k.split('#'); return a + n0(v) + many1(b, v); }).join(' · ');
    }
    return out;
  }
  /* The latest lines of the record, newest first, planets by name. */
  /* A line that grew (a raid that started, then ended) is as new as the last thing it says. */
  const lastOf = x => Math.max(Number(x.t_ms) || 0, Number(x.span && x.span.to_ms) || 0);
  function lately(n) {
    const d = Live.state.feed.v, list = d && Array.isArray(d.lines) ? d.lines : [];
    return fold(list.filter(x => x && String(x.words || '').trim()).sort((a, b) => lastOf(b) - lastOf(a))).slice(0, n).map(x => {
      const t = new Date(lastOf(x)), who = x.actor === 'ORDER' ? x.order || 'Order' : x.actor === 'YOU' ? 'You' : low(x.actor);
      return { id: x.id, who, words: cap(once(sayIds(K.places.words(plural(x.words).replace(/^[·\s]+/, '')), d.names))), when: lastOf(x) ? String(t.getHours()).padStart(2, '0') + ':' + String(t.getMinutes()).padStart(2, '0') : '', bad: x.actor === 'THEM' || x.severity === 'important' };
    });
  }
  /* "Sable (Sable's planet) under attack" says one name once. */
  const once = t => t.replace(/([\w-]+) \(\1's planet\)/gi, '$1');
  const sayIds = (text, known) => text.replace(/\b1-\d{1,9}\b/g, id => { const v = known && known[id], n = v && (typeof v === 'string' ? v : v.name); const own = (Live.rows() || []).find(r => r.player_id === id); return n ? window.Shell.named(n, id) : own ? own.name : id; });

  function paintBar() {
    if (!P) return;
    loadGroups((st && st.me) || (Live.sum() && Live.sum().me && Live.sum().me.player_id));
    const host = P.frame.querySelector('.fr-groups'), fights = Live.fights(), gs = groups(), known = !!Live.rows();
    const read = gs.map(g => (g ? [g.label].concat((known ? stateOf(g, fights) : ['—', 'hint']).concat(false).slice(0, 3), !known || (g.id === ':dark' && Live.sum().dark === null) || (g.id === ':ready' && !Live.rows().some(r => !!r.day)) ? '—' : n0(g.rows.length)) : null));
    const b = onBar();
    document.documentElement.dataset.picked = sel === null ? '' : b.raid ? '2' : '1';
    const key = JSON.stringify([read, sel, b.head, b.sub, b.tone, b.verbs.map(v => v.t), b.raid && b.raid.key, room]);
    if (key === barKey) return;
    now = b;
    const had = document.activeElement && P.frame.contains(document.activeElement) ? document.activeElement.dataset.fr : null;
    barKey = key;
    host.replaceChildren(...read.map((r, i) => {
      const a = el('a', 'fr-g' + (r ? '' : ' fr-none')); a.href = '#'; a.setAttribute('role', 'button'); a.dataset.fr = 'g' + i;
      a.setAttribute('aria-pressed', String(sel === i)); a.setAttribute('aria-keyshortcuts', String(i + 1));
      a.setAttribute('aria-label', r ? 'Group ' + (i + 1) + ', ' + r[0] + ', ' + r[1] : 'Group ' + (i + 1) + ', empty');
      const under = el('span', 'fr-s fr-under', r ? r[4] : '');
      const btn = el('span', 'sui-panel-btn ' + (sel === i ? 'sui-mod-active-defense' : r && r[3] ? 'sui-mod-active-offense' : 'sui-mod-default')); btn.append(el('span', 'fr-num', String(i + 1)), under);
      const scr = el('span', 'sui-screen fr-gs'), name = s(r ? r[0] : 'Empty', r ? '' : 'hint'); name.classList.add('el'); scr.append(name, s(r ? r[1] : '', r ? r[2] : 'hint'));
      a.append(btn, scr); a.title = r ? r[0] : '';
      a.addEventListener('click', e => { e.preventDefault(); pick(i); });
      return a;
    }));
    const scr = $('fr-now');
    const head = el('span', (b.big ? 'fr-n' : 'sui-text-label') + ' el' + (b.tone ? ' sui-text-' + b.tone : ''), b.big ? b.head : K.up(b.head)), sub = face(b.sub, 'hint'); sub.classList.add('el');
    const words = el('span', 'fr-words'); words.append(head, sub);
    const time = el('span', 'fr-n fr-left' + (b.raid ? ' sui-text-destructive' : b.tone ? ' sui-text-' + b.tone : ''));
    if (b.tick) { b.tick_ = b.tick; b.tick = () => { const t = b.tick_(); time.textContent = t || ''; time.hidden = !t; }; b.tick(); }
    verbs = b.verbs.slice(0, 4);
    const acts = verbs.map((v, i) => {
      const x = K.btn(K.up(v.t), v.tone || 'secondary', v.go); x.classList.add('fr-btn'); x.append(el('kbd', 'fr-key', VERBS[i])); x.dataset.fr = 'v' + i; x.setAttribute('aria-keyshortcuts', VERBS[i]); return x;
    });
    if (b.raid) { const w = el('span', 'fr-words fr-raid'), t = l(b.raid.title.split(' · ')[0], 'destructive'); t.classList.add('el'); w.append(t); w.title = [b.raid.title, b.raid.reason].filter(Boolean).join(' · '); scr.replaceChildren(time, w, acts[0], words, ...acts.slice(1)); }
    else scr.replaceChildren(...(b.tick ? [time] : []), words, ...acts);
    roomFor();
    if (had) { const x = P.frame.querySelector('[data-fr="' + had + '"]'); if (x) x.focus({ preventScroll: true }); }
  }
  /* A button the bar has no room for goes, last first, rather than be cut in half. Its key still works. */
  function roomFor() {
    const scr = $('fr-now'), acts = [...scr.querySelectorAll('.fr-btn')];
    for (const x of acts) x.hidden = false;
    for (let i = acts.length - 1; i > 0 && scr.scrollWidth > scr.clientWidth; i--) acts[i].hidden = true;
  }
  function pick(i) {
    const g = groups()[i];
    if (!g) return choose(i);
    /* The same group again opens it. */
    if (sel === i) return void onBar().verbs.find(v => v.t === 'FIELD').go();
    sel = i; paintBar();
    window.dispatchEvent(new CustomEvent('fr-pick', { detail: { ids: new Set(g.rows.map(r => r.player_id)), label: g.label } }));
    if (window.Shell.say) window.Shell.say(g.label + ', ' + n0(g.rows.length));
  }
  function drop() { if (sel === null) return false; sel = null; paintBar(); window.dispatchEvent(new CustomEvent('fr-pick', { detail: null })); return true; }
  /* What a slot holds: the behaviours the roster has, then the states. */
  function choose(i) {
    const sum = Live.sum(), have = sum ? [...sum.by.entries()].sort((a, b) => b[1] - a[1]) : [], rows = Live.rows() || [];
    window.Shell.float({
      w: 260, h: 320, scrim: true, label: 'Group ' + (i + 1),
      render(fit, close) {
        const set = id => { close(); saveGroup(i, id); if (sel === i) { sel = null; pick(i); } };
        const line = (id, n) => { const x = K.btn(K.up(label(id)), mine.slots[i] === id ? 'primary' : 'secondary', () => set(id)), r = K.row(x, K.sp(), l(n0(n), 'hint')); return r; };
        K.add(fit, [K.heading(K.L('GROUP ' + (i + 1)), 2), K.L('BY BEHAVIOUR', 'hint'), ...have.filter(x => x[0]).map(x => line(x[0], x[1])), K.L('BY STATE', 'hint'),
          ...Object.keys(STATES).map(id => line(id, rows.filter(r => r.role !== 'primary' && STATES[id][2](r)).length)), mine.slots[i] ? K.btn('LEAVE IT TO THE CONSOLE', 'secondary', () => set(null)) : null]);
      },
    });
  }

  let sideKey = '';
  const missing = (...names) => (names.some(n => Live.state[n].v) ? null : names.every(n => Live.state[n].err) ? 'Not read' : 'Reading');
  function tickSide() { for (const x of document.querySelectorAll('#fr-side-fights [data-clock]')) { const c = clockWords({ planet: x.dataset.clock, us: x.dataset.us === '1' }), t = c ? K.up(c) : ''; if (x.textContent !== t) x.textContent = t; } }
  function paintSide() {
    if (!P || document.documentElement.dataset.frame !== 'wide') return;
    /* Command has its own list of needs: beside it the column starts with the fights. */
    $('fr-side-needs').hidden = room === 'command';
    const needs = needList().slice(0, 5), fights = Live.fights().slice(0, 6), late = lately(12);
    const key = JSON.stringify([needs.map(q => [q.key, q.title, q.reason, q.verb]), fights.map(f => [f.planet, f.state, f.us, f.ore]), late.map(x => x.id + x.words), missing('needs'), missing('war', 'needs'), missing('feed')]);
    if (key === sideKey) return;
    sideKey = key;
    const head = (t, n) => { const h = el('div', 'sui-screen-info fr-hd'); h.append(el('span', '', t), K.sp(), el('span', '', n ? n0(n) : '')); return h; };
    $('fr-side-needs').replaceChildren(head('NEEDS YOU', needs.length), ...(needs.length ? needs.map(needRow) : [none(missing('needs') || 'Nothing needs you')]));
    $('fr-side-fights').replaceChildren(head('FIGHTS', fights.length), ...(fights.length ? fights.map(fightRow) : [none(missing('war', 'needs') || 'No raid on, ours or theirs')]));
    $('fr-side-late').replaceChildren(head('LATELY', 0), ...(late.length ? late.map(x => { const r = el('div', 'fr-late'); const t = face(x.words); t.classList.add('el'); r.title = x.words; r.append(s(x.when, 'hint'), t); return r; }) : [none(missing('feed') || 'Nothing yet')]));
    tickSide();
  }
  const none = t => { const x = s(t, 'hint'); x.classList.add('fr-empty'); return x; };
  function needRow(q) {
    const r = el('div', 'fr-need'), words = el('span', 'fr-words'), sub = face(q.reason, 'hint'); sub.classList.add('el');
    const t = l(q.title, q.urgent ? 'destructive' : 'warning'); t.classList.add('el'); words.append(t, sub); r.title = [q.title, q.reason].filter(Boolean).join(' · ');
    const b = K.btn(q.verb, 'secondary', q.act); b.classList.add('fr-btn'); b.setAttribute('aria-label', q.verb + ', ' + q.title);
    r.append(K.ic(q.icon, 'md', q.tone), words, b);
    return r;
  }
  const FIGHT = { raid: 'Raid', proof: 'Proof running', siege: 'Siege', going: 'On the way', home: 'Coming home' };
  function fightRow(f) {
    const r = el('a', 'fr-need fr-fight' + (f.us ? ' fr-bad' : '')); r.href = '#'; r.setAttribute('role', 'button');
    const words = el('span', 'fr-words'), t = l(K.places.name(f.planet) || f.planet); t.classList.add('el');
    words.append(t, s([f.us ? 'Raid on us' : FIGHT[f.state], f.ore === null ? '' : window.StructsUnits ? window.StructsUnits.fmtScale(f.ore, 'ore') + ' ore' : ''].filter(Boolean).join(', '), f.us ? 'destructive' : 'hint'));
    r.append(K.pp(f.row && f.row.pfp_attrs, 24), words); const c = l('', f.us ? 'destructive' : 'primary'); c.dataset.clock = f.planet; c.dataset.us = f.us ? '1' : ''; r.append(c);
    r.addEventListener('click', e => { e.preventDefault(); window.Shell.map(f.planet); });
    return r;
  }

  /* ── Keys ──────────────────────────────────────────────────────────────── */
  function onKey(e) {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.repeat || !st || st.floats.size) return;
    const at = document.activeElement;
    if (at && (/^(INPUT|TEXTAREA|SELECT)$/.test(at.tagName) || at.isContentEditable || (st.dock && st.dock.panel.contains(at)))) return;
    const k = e.key.toUpperCase();
    if (e.key === 'Escape') { if (drop()) e.preventDefault(); return; }
    const link = KEYS.includes(k) && k.length === 1 && P.rail.querySelector('.sx-rail-item[data-key="' + k + '"]');
    if (link) { e.preventDefault(); link.click(); return; }
    if (/^[1-6]$/.test(k)) { e.preventDefault(); pick(Number(k) - 1); return; }
    if (k === 'K') { e.preventDefault(); window.Shell.menu(); return; }
    const i = VERBS.indexOf(k);
    if (i < 0 || k.length !== 1) return;
    /* The room's own acts first (Command puts its keys on what needs you), then the bar's. */
    const own = P.main.fit.querySelector('[data-verb-key="' + k + '"]');
    const b = own && (sel === null || (i === 0 && onBar().raid)) ? own : P.frame.querySelector('#fr-now [data-fr="v' + i + '"]');
    if (b) { e.preventDefault(); b.click(); }
  }

  window.ConsoleFrame = {
    build, brief, plural,
    counts(state) { st = state; const m = $('sx-mark'); bad = m && m.classList.contains('sx-bad') ? 'Needs a look' : ''; paint(); },
    route(id, def) {
      room = id;
      P.main.panel.classList.toggle('fr-bare', !!(def && def.bare));
      barKey = ''; paint();
    },
    /* For the rooms. */
    needList, clockWords, lately, face, s, n0, kw, grams, groups, drop, picked: () => (sel === null ? null : groups()[sel]),
    /* A state a group can hold, as the roster filters by it: {label, test}. */
    state: id => (STATES[id] ? { label: STATES[id][0], test: STATES[id][2], known: rows => (id === ':dark' ? rows.some(r => typeof r.dark === 'boolean') : id !== ':ready' || rows.some(r => !!r.day)) } : null),
    pure: { scaleOf, stateOf, fold, readings },
  };
})();
