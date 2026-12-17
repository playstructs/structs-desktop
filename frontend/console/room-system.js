/* Structs Desktop — System (route root `settings`).
 *
 *   #settings/status                 the machine's parts, update, signing, agents
 *   #settings/status/signing         the signing queue and its results
 *   #settings/status/agents          agent access and the web board
 *   #settings/settings               alerts, sound, engine, desktop
 *   #settings/settings/routes        where each event is told
 *   #settings/settings/engine        → #cluster/engine (the hash engine is set in Work)
 *   #settings/settings/prices        the price book
 *   #settings/settings/windows       window layouts
 *   #settings/settings/automation    the switches no Order owns (each through a ticket)
 *   #settings/settings/text[/<size>] the text size (the menu and the portrait menu land here; a size named is applied)
 *   #settings/settings/strip         the strip over the game
 *   #settings/settings/menubar       the menu-bar menu
 *   #settings/sound[/cue/<id>]       the sound studio, one cue
 *   #settings/accounts               accounts and identity backup; NAME · PORTRAIT opens your own page in place
 *   #settings/accounts/devices[/add] every device that plays as you: rights, remove, make main, pair a new one
 *
 * Old routes still land: #settings/{interface,layouts,engine,prices,desktop-alerts,automation,access}.
 */
(function () {
  'use strict';
  const K = window.Kit, Shell = window.Shell;
  const LEGACY = { interface: ['settings', ''], layouts: ['settings', 'windows'], engine: ['settings', 'engine'], prices: ['settings', 'prices'], 'desktop-alerts': ['settings', 'routes'], automation: ['settings', 'automation'], access: ['status', 'agents'] };

  /* ── The strip over the game: its settings live on this device ─────────── */
  const STRIP_KEY = 'structs.hud.strip';
  /* What the game window can draw. It writes its own list to STRIP_KEY + '.catalogue' (same origin, another
     window); that list is the one shown when it is there. This copy has the same ids for a first run. */
  const row = (id, label, icon, unit, route, room, suggest) => ({ id, label, icon: /^(energy|alpha-matter|alpha-ore)$/.test(icon) ? 'sui-icon sui-icon-' + icon : 'sui-icon sui-icon-md icon-' + icon, unit, route, room, suggest: suggest || null });
  const BUILT_IN = [
    row('replicants', 'Replicants', 'member', 'count', 'armada/replication', 'Armada'),
    row('power_used', 'Power used', 'energy', 'percent', 'energy', 'Energy', { amberOver: 90, redOver: 98 }),
    row('alpha', 'Alpha', 'alpha-matter', 'count', 'energy', 'Energy'),
    row('messages', 'Messages', 'phone', 'count', 'comms', 'Messages', { onlyWhen: 'nonzero' }),
    row('ore_hour', 'Ore an hour', 'alpha-ore', 'rate', 'energy', 'Energy'),
    row('alpha_hour', 'Alpha an hour', 'alpha-matter', 'rate', 'energy', 'Energy'),
    row('cpu', 'CPU in use', 'computer', 'percent', 'cluster', 'Work', { amberOver: 90, redOver: 98 }),
    row('hash_rate', 'Hash rate', 'computer', 'rate', 'cluster', 'Work'),
    row('proofs', 'Proofs', 'in-progress', 'count', 'cluster', 'Work'),
    row('headroom', 'Headroom', 'energy', 'power', 'energy', 'Energy'),
    row('rental_ends', 'Rent ends', 'energy', 'minutes', 'energy/market', 'Energy'),
    row('orders_blocked', 'Orders stuck', 'blocked', 'count', 'armada', 'Armada', { amberOver: 0, onlyWhen: 'nonzero' }),
    row('guild_raids', 'Guild raids', 'raid', 'count', 'armada', 'Armada', { redOver: 0, onlyWhen: 'nonzero' }),
    row('needs_you', 'Needs you', 'attention', 'count', null, 'Menu', { amberOver: 0 }),
    row('charge', 'Charge', 'key', 'count', 'armada', 'Armada'),
    row('ore', 'Ore held', 'alpha-ore', 'count', 'energy', 'Energy'),
    row('block', 'Block', 'scroll', 'count', 'lab/network', 'Network'),
    row('guild_token', 'Guild token', 'guild', 'count', 'energy', 'Energy'),
  ];
  /* Names an older settings screen saved a reading under. */
  const ALIAS = { blocked: 'orders_blocked', needs: 'needs_you', ore_held: 'ore' };
  const STARTER_IDS = ['replicants', 'power_used', 'alpha', 'messages', 'ore_hour', 'cpu', 'needs_you'];
  const ICON = /^sui-icon (sui-icon-[a-z-]+|sui-icon-md icon-[a-z-]+)$/;
  const fin = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  /* One catalogue row as this screen reads it; a row that is not shaped like one is left out. */
  function reading(c) {
    if (!c || typeof c.id !== 'string' || !/^[a-z][a-z0-9_]{0,31}$/.test(c.id) || typeof c.label !== 'string' || !c.label.trim()) return null;
    const g = c.suggest && typeof c.suggest === 'object' ? c.suggest : {};
    return { id: c.id, label: K.up(c.label).slice(0, 24), icon: typeof c.icon === 'string' && ICON.test(c.icon) ? c.icon : 'sui-icon sui-icon-md icon-unknown',
      unit: c.unit === 'percent' ? '%' : '', count: c.unit === 'count' || c.unit === 'minutes',
      opens: K.up(typeof c.route === 'string' && c.route ? c.route.replace(/\//g, ' · ') : c.room || '—'),
      suggest: { amberOver: fin(g.amberOver), redOver: fin(g.redOver), onlyWhen: g.onlyWhen === 'nonzero' ? 'nonzero' : null } };
  }
  function catalogue() {
    let list = null;
    try { list = JSON.parse(localStorage.getItem(STRIP_KEY + '.catalogue') || 'null'); } catch (e) { list = null; }
    const seen = new Set(), out = [];
    for (const c of Array.isArray(list) && list.length ? list : BUILT_IN) { const r = reading(c); if (r && !seen.has(r.id)) { seen.add(r.id); out.push(r); } }
    return out.length ? out : BUILT_IN.map(reading);
  }
  const known = id => catalogue().find(r => r.id === id);
  const starter = () => STARTER_IDS.map(known).filter(Boolean).map(r => { const it = { id: r.id }; for (const k of ['amberOver', 'redOver', 'onlyWhen']) if (r.suggest[k] != null) it[k] = r.suggest[k]; return it; });
  function cleanStrip(v) {
    const out = { on: false, top: true, names: false, items: [] };
    if (!v || typeof v !== 'object') return out;
    out.on = v.on === true; out.top = v.top !== false; out.names = v.names === true;
    const seen = new Set(), list = catalogue();
    for (const it of Array.isArray(v.items) ? v.items : []) {
      const id = it && typeof it.id === 'string' ? ALIAS[it.id] || it.id : null;
      if (!id || !list.some(r => r.id === id) || seen.has(id)) continue;
      seen.add(id);
      const item = { id };
      if (Number.isFinite(it.amberOver)) item.amberOver = it.amberOver;
      if (Number.isFinite(it.redOver)) item.redOver = it.redOver;
      if (it.onlyWhen === 'nonzero') item.onlyWhen = 'nonzero';
      out.items.push(item);
    }
    return out;
  }
  const HudStrip = {
    key: STRIP_KEY,
    get catalogue() { return catalogue(); },
    get starter() { return starter(); },
    read() { try { return cleanStrip(JSON.parse(localStorage.getItem(STRIP_KEY) || 'null')); } catch (e) { return cleanStrip(null); } },
    write(v) { const clean = cleanStrip(v); localStorage.setItem(STRIP_KEY, JSON.stringify(clean)); return clean; },
  };
  window.HudStrip = HudStrip;

  /* ── Local pieces ─────────────────────────────────────────────────────── */
  const fill = K.put;
  const words = e => K.up(String((e && e.message) || e || 'Unavailable')).slice(0, 80);
  const oops = (e, retry) => K.failed(e, retry, true);
  const hhmm = ms => { if (!Number.isFinite(Number(ms)) || !Number(ms)) return '—'; const d = new Date(Number(ms)); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
  /* A time with its date when it is not today: a list that crosses midnight says which day each row is. */
  const stamp = ms => { if (!Number.isFinite(Number(ms)) || !Number(ms)) return '—'; const d = new Date(Number(ms)); return (d.toDateString() === new Date().toDateString() ? '' : K.up(d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })) + ' ') + hhmm(ms); };
  const head = (backText, backTo, title, ...rest) => K.row(K.back(backText, backTo), K.L(title), K.sp(), ...rest);
  const flush = s => { s.classList.add('sx-flush'); return s; };
  /* A label that gives way with an ellipsis inside a table cell. */
  const clip = (text, px, tone) => { const l = K.L(text, tone); l.classList.add('el'); l.style.display = 'block'; l.style.maxWidth = px + 'px'; l.title = String(text); return l; };
  /* One section's own read: reading, the result, or the failure with a retry for that section only. */
  /* The web board refuses the few reads that belong to the native window (web_board.rs WEB_REFUSED), each in a
     sentence ending "… in the Structs desktop app". Seen from a browser that is not a failure and has no retry:
     the section says where the thing lives. In the native window the same words would be a real error. */
  const elsewhere = e => !window.__TAURI_INTERNALS__ && /\bin the (structs )?desktop app\b/i.test(String((e && e.message) || e || ''));
  /* The quiet row: what it is, and under it where it lives (the two do not fit one line of a third-width box). */
  /* The web board's address carries the key to it, so it is never drawn: it is opened in the browser or copied. */
  function boardLinks(ctx, b) {
    if (!b || !b.enabled || !b.url) return null;
    const said = K.col();
    const say = (words, tone) => fill(said, K.L(words, tone));
    return K.col(K.tight(
      K.link('OPEN IN BROWSER', async () => { try { await ctx.S.openUrl(b.url); fill(said); } catch (e) { say('COULD NOT OPEN', 'destructive'); } }),
      K.link('COPY LINK', async () => { try { await navigator.clipboard.writeText(b.url); say('COPIED', 'primary'); } catch (e) { say('COULD NOT COPY', 'destructive'); } })), said);
  }

  const inDesktopApp = label => { const r = label ? K.kv(label, K.whole('IN THE DESKTOP APP', 'hint')) : K.tight(K.L('IN THE DESKTOP APP', 'hint')); r.dataset.elsewhere = '1'; return r; };
  /* `away(e)` draws a refusal that `elsewhere` recognises; without it, or for any other failure, the error and its retry. */
  /* No read on these screens waits for ever: one that has not answered in WAIT settles as a failure with its
     retry. (Seen on the web page: an update check and a queue read that never came back left three screens on
     "READING" with nothing to press.) */
  const WAIT = 20000, patience = () => (Number(window.__SX_PATIENCE__) > 0 ? Number(window.__SX_PATIENCE__) : 1);
  const within = (promise, what, ms) => new Promise((ok, no) => {
    const limit = (ms || WAIT) * patience(), t = setTimeout(() => no(new Error((what || 'The app') + ' did not answer in ' + K.span(limit / 1000).toLowerCase())), limit);
    Promise.resolve(promise).then(v => { clearTimeout(t); ok(v); }, e => { clearTimeout(t); no(e); });
  });
  /* A read a screen can draw without: its value, or `fallback` when it fails or does not answer. */
  const soft = (promise, fallback) => within(promise, '', 8000).catch(() => fallback);
  function part(ctx, read, draw, what, away) {
    const slot = K.col();
    slot.classList.add('sx-gap');
    const run = async () => {
      fill(slot, K.loading(what || 'READING'));
      try { const d = await within(Promise.resolve().then(read)); if (!ctx.alive()) return; fill(slot, draw(d, run)); }
      catch (e) { if (ctx.alive()) fill(slot, away && elsewhere(e) ? away(e) : oops(e, run)); }
    };
    slot.reload = run;
    run();
    return slot;
  }
  /* A whole screen's read: reading, then the screen, or the failure in the backend's words with a retry that
     reads this screen again; `away(e)` draws a refusal that belongs to the desktop window. */
  function load(ctx, read, draw, what, away) {
    const slot = K.col();
    slot.classList.add('sx-gap');
    ctx.host.append(slot);
    const run = async () => {
      fill(slot, K.loading(what || 'READING'));
      try { const d = await within(Promise.resolve().then(read)); if (!ctx.alive()) return; fill(slot, draw(d, run)); }
      catch (e) { if (ctx.alive()) fill(slot, away && elsewhere(e) ? away(e) : K.failed(e, run)); }
    };
    run();
    return slot;
  }
  /* A row that is the way in to a sub-screen: its name, its state now, the chevron. With no `hash` it is the
     state alone (a thing that lives in the desktop window has nowhere to go from a browser). */
  function door(label, hash, state, tone) {
    /* The name and the state are both read whole: a state that does not fit beside the name takes the next line. */
    const says = K.L(state == null ? '' : state, tone || 'hint'), name = K.L(label);
    name.style.flex = 'none'; says.title = state == null ? '' : String(state);
    const row = hash ? K.el('a', 'bx sx-row') : K.bxrow();
    row.style.alignSelf = 'stretch'; row.classList.add('sx-door-row');
    if (hash) row.href = hash;
    K.add(row, [name, K.sp(), says, hash ? K.ic('chevron-right', 'sm', 'text-hint') : null]);
    row.dataset.door = label;
    row.says = (text, t) => { says.textContent = text; says.title = text; says.className = 'sui-text-label' + (t ? ' sui-text-' + t : ' sui-text-hint'); };
    row.shut = () => { if (!row.hasAttribute('href')) return; row.removeAttribute('href'); row.classList.add('sx-quiet'); const c = row.querySelector('.icon-chevron-right'); if (c) c.remove(); };
    return row;
  }
  /* A switch that saves on change: disabled while in flight, re-read after, the refusal shown beside it. */
  function sw(ctx, label, on, save, again) {
    const status = K.col();
    const box = K.chk(label, on, async v => {
      const i = box.querySelector('input');
      if (i.disabled) return;
      i.disabled = true; fill(status, K.loading('SAVING'));
      try { await save(v); if (ctx.alive()) (again || ctx.refresh)(); }
      catch (e) { if (!ctx.alive()) return; i.checked = !v; i.disabled = false; fill(status, K.alert(words(e), 'destructive')); }
    });
    const wrap = K.col(box, status);
    wrap.classList.add('sx-flush'); wrap.input = box.querySelector('input');
    return wrap;
  }
  /* A percent reading with less / more in tens. */
  function tens(label, value, max, save) {
    const v = Math.round(Number(value) || 0);
    const less = K.link('', () => save(Math.max(0, v - 10))), more = K.link('', () => save(Math.min(max, v + 10)));
    less.replaceChildren(K.ic('subtract')); less.setAttribute('aria-label', label + ' down');
    more.replaceChildren(K.ic('add')); more.setAttribute('aria-label', label + ' up');
    return K.col(K.tight(K.L(label, 'hint'), K.sp(), less, K.L(String(v)), more), K.bar(Math.min(100, v), 'accent-secondary'));
  }
  const mod = state => (state === 'stopped' ? 'destructive' : state === 'degraded' ? 'warning' : 'default');

  /* ── A list of readings the player builds (the strip, the menu-bar menu) ── */
  const tool = (ic, label, fn) => { const a = K.link('', fn); a.replaceChildren(K.ic(ic)); a.setAttribute('aria-label', label); return a; };
  /* One chosen reading: what leads it, its name, a note, then earlier / later / off. `where` ends the labels ("off the strip"). */
  function chosenRow(r, where, o) {
    const name = K.L(r.label, o.on ? 'primary' : ''), row = K.bxrow(o.lead || null, name, K.sp(), o.note || null,
      tool('caret-up', 'Move ' + r.label + ' earlier', () => o.move(-1)), tool('caret-down', 'Move ' + r.label + ' later', () => o.move(1)), tool('close', 'Take ' + r.label + ' off ' + where, o.off));
    name.classList.add('el');
    if (o.on) row.classList.add('sx-on');
    row.dataset.reading = r.id;
    return row;
  }
  /* The readings not chosen yet, each a box that adds it. */
  function addGrid(rest, add) {
    const adds = K.grid(2, ...rest.map(r => { const b = K.bxrow(K.L(r.label), K.sp(), K.ic('add', 'sm', 'accent-secondary')); b.firstChild.classList.add('el'); b.classList.add('sx-quiet'); b.tabIndex = 0; b.setAttribute('role', 'button'); b.setAttribute('aria-label', 'Add ' + r.label);
      b.addEventListener('click', () => add(r)); b.addEventListener('keydown', e => { if (e.key === 'Enter') add(r); }); return b; }));
    adds.classList.add('sx-close');
    return adds;
  }

  /* ══ STATUS ═════════════════════════════════════════════════════════════ */
  /* A part is named by the backend (status.rs). A build that still says "Command build" is read as BUILD: this
     window is the Console. */
  const partName = p => (p.key === 'build' ? 'BUILD' : K.up(p.name));
  const ui = { part: null };
  /* A part that has not read anything yet ("no block yet", "no frame yet", "connecting") is WAITING, never OK. */
  const waiting = p => p.state === 'ok' && (p.words || []).some(w => /^no \S+(?: \S+)? yet$|^connecting$/i.test(String(w).trim()));
  const STATUS_EVERY_MS = 15000;
  /* D2: the Cluster in the Work room's words (crew_links): IN SYNC with N in the Cluster, BEHIND when the node or the work
     order holds it back, or ALONE while this device does not contribute. */
  function clusterPart(cl) {
    if (!cl || !cl.player_id) return null;
    const c = cl.cluster || {}, bus = cl.bus || {}, name = (c.cluster && c.cluster.name) || '', n = Array.isArray(cl.pherals) ? cl.pherals.length : 0;
    const part = (state, words) => ({ key: 'cluster', name: 'Cluster', group: 'work', state, word: state === 'ok' ? 'OK' : 'Degraded', words });
    if (cl.helping !== true) return part('ok', ['alone', name ? 'not contributing to ' + name : 'not contributing']);
    if (bus.node_stalled === true) return part('degraded', ['behind', Number.isFinite(Number(bus.node_lag)) && Number(bus.node_lag) > 0 ? Number(bus.node_lag).toLocaleString('en-US') + ' blocks behind' : 'node stalled']);
    if (c.work && c.work.state === 'blocked') return part('degraded', ['behind', String(c.work.blocked_detail || c.work.blocked_by || 'blocked')]);
    return part('ok', ['in sync', n ? n.toLocaleString('en-US') + ' in the cluster' : name ? 'with ' + name : 'contributing']);
  }
  /* D2: Comms as its session stands (matrix_status, the primary's identity): connected, connecting (WAITING), reconnecting,
     an expired session being signed in again, or signed out. No Comms server for the guild: no row from here. */
  function commsPart(cm) {
    const net = cm && Array.isArray(cm.networks) ? cm.networks[0] : null;
    if (!net) return null;
    const part = (state, words) => ({ key: 'comms', name: 'Comms', group: 'uplink', state, word: state === 'ok' ? 'OK' : 'Degraded', words, since_ms: state === 'ok' ? undefined : net.since_ms || undefined });
    const why = net.reason ? [String(net.reason)] : [];
    switch (net.state) {
      case 'live': return part('ok', ['connected']);
      case 'connecting': return part('ok', ['connecting']);
      case 'stalled': return part('degraded', ['reconnecting', ...why]);
      case 'expired': return part('degraded', ['session expired', 'signing in again']);
      case 'signed_out': return part('ok', ['signed out']);
      default: return part('ok', [net.logged_in ? 'connected' : 'not signed in']);
    }
  }
  /* The backend's parts with the Cluster and Comms rows in their places: its own Cluster row is kept (it counts the same
     way); Comms is said from the session when that is read. The same array when nothing is added or changed. */
  function withLinks(parts, cl, cm) {
    const out = parts.slice(), at = key => out.findIndex(p => p.key === key);
    let changed = false;
    const cluster = at('cluster') < 0 ? clusterPart(cl) : null;
    if (cluster) { const w = at('work'); out.splice(w < 0 ? out.length : w + 1, 0, cluster); changed = true; }
    const comms = commsPart(cm);
    if (comms) {
      const i = at('comms');
      if (i >= 0) { if (JSON.stringify(out[i].words) !== JSON.stringify(comms.words) || out[i].state !== comms.state) { out[i] = { ...out[i], ...comms }; changed = true; } }
      else { const c = at('cluster'), w = at('work'), a = at('agent'); out.splice(c >= 0 ? c + 1 : w >= 0 ? w + 1 : a >= 0 ? a : out.length, 0, comms); changed = true; }
    }
    return changed ? out : parts;
  }
  /* The Cluster read asks the chain about each contribution: the page's own fifteen-second reread reuses it for a minute. */
  let clusterSeen = null;
  const clusterRead = ctx => (clusterSeen && Date.now() - clusterSeen.at < 60000 ? Promise.resolve(clusterSeen.v)
    : soft(ctx.S.cluster(), null).then(v => { if (v) clusterSeen = { at: Date.now(), v }; return v; }));
  function status(ctx) {
    /* The page reads itself again while it is on show (the shell keeps the last drawing up meanwhile): a launch
       reading never stands for the session. Not while a ticket or the menu is over it, nor while the window is hidden. */
    const tick = setInterval(() => { if (ctx.alive() && !document.hidden && !(Shell.state && Shell.state.floats && Shell.state.floats.size)) ctx.refresh(); }, STATUS_EVERY_MS);
    ctx.cleanup(() => clearInterval(tick));
    load(ctx, () => Promise.all([ctx.S.networkHealth(), clusterRead(ctx), soft(ctx.S.commsStatus(), null)]), ([h, cl, cm], again) => {
      const raw = h && h.verdict;
      if (!raw || !Array.isArray(raw.parts)) throw Error('Status readings unavailable');
      /* D2: CLUSTER and COMMS are always rows here. The backend lists them once the app has a Cluster or a Comms identity;
         otherwise (and for Comms' own session state) the same reads the Work room and Comms make say it. */
      const parts = withLinks(raw.parts, cl, cm), v = { ...raw, parts }, changed = parts !== raw.parts;
      const sick = v.parts.filter(p => p.state !== 'ok'), build = v.parts.find(p => p.key === 'build');
      const wait = v.parts.filter(waiting), okN = v.parts.length - sick.length - wait.length;
      const word = p => (waiting(p) ? 'WAITING' : K.up(p.word || p.state));
      /* "12 OF 12 OK" counts only parts that have a reading; the rest are said for what they are. */
      const tally = wait.length || changed ? okN + ' OF ' + v.parts.length + ' OK' + (wait.length ? ' · ' + wait.length + ' WAITING' : '') + (sick.length ? ' · ' + sick.length + ' NOT OK' : '') : K.up(v.ok_of || '');
      /* The line at the top is the backend's while its own parts are what is wrong; a row added here says itself. */
      if (!raw.parts.some(p => p.state !== 'ok') && sick.length) v.line = 'System degraded · ' + sick.map(p => p.name).join(' · ');
      /* SAYS is read whole in its column (it wraps); the row under the pointer, or the one picked, is said again under the table. */
      const says = p => K.up(K.places.words((p.words || []).join(' · '))) || '—';
      const detail = K.el('div', 'sx-says');
      let picked = ui.part ? v.parts.findIndex(p => p.key === ui.part) : -1;
      const show = i => {
        const p = v.parts[i >= 0 ? i : picked >= 0 ? picked : v.parts.findIndex(x => x.state !== 'ok')];
        fill(detail, p ? [K.L(partName(p), 'hint'), K.L(word(p), waiting(p) ? 'hint' : p.state === 'ok' ? null : p.state === 'stopped' ? 'destructive' : 'warning'), K.L(says(p))] : null);
      };
      const table = K.table([['PART', 24], ['STATE', 14], ['SAYS', 50], ['AT', 12]],
        v.parts.map(p => [partName(p), (b => { if (waiting(p)) b.dataset.waiting = '1'; return b; })(K.B(word(p), waiting(p) ? 'warning' : mod(p.state))), K.whole(says(p)), K.L(hhmm(p.since_ms || p.at_ms), p.since_ms ? 'warning' : 'hint')]),
        { on: picked, onRow: i => { picked = picked === i ? -1 : i; ui.part = picked < 0 ? null : v.parts[picked].key; trs.forEach((tr, j) => tr.classList.toggle('sx-on', j === picked)); show(i); } });
      const trs = [...table.querySelectorAll('tbody tr')];
      trs.forEach((tr, i) => { tr.addEventListener('mouseenter', () => show(i)); tr.addEventListener('focus', () => show(i)); });
      table.addEventListener('mouseleave', () => show(-1));
      show(-1);
      const signing = part(ctx, () => ctx.S.transactionSnapshot(), d => {
        const q = d.queue || {}, hist = Array.isArray(d.history) ? d.history : [];
        return [d.queue == null ? K.kv('WAITING', '—') : K.kv('WAITING', String((q.action_queue || []).length + (q.immediate_queue || []).length)),
          K.kv('REFUSED · LAST ' + hist.length, String(hist.filter(x => x.outcome === 'failed').length), hist.some(x => x.outcome === 'failed') ? 'warning' : '')];
      });
      const guild = part(ctx, () => ctx.S.accountContext(), a => K.kv('GUILD', guildLabel(ctx, a)));
      const logs = K.col();
      let saving = false;
      async function saveLogs() {
        if (saving) return;
        saving = true; fill(logs, K.loading('SAVING'));
        try { const r = await ctx.S.exportLogBundle(); if (ctx.alive()) fill(logs, K.alert('SAVED' + (r && Number.isFinite(Number(r.mb)) ? ' · ' + r.mb + ' MB' : ''), 'default', 'success'), r && r.path ? (a => { a.dataset.asWritten = '1'; return a; })(K.P(String(r.path), 'hint')) : null); }
        catch (e) { if (ctx.alive()) fill(logs, oops(e)); }
        saving = false;
      }
      const right = K.stack(
        updateBox(ctx, build),
        K.sec('SIGNING', signing, K.tight(K.link('QUEUE AND RESULTS', '#settings/status/signing'))),
        K.sec('SERVICES', guild, K.kv('AGENT LAST CALL', hhmm(h.agent && h.agent.last_call_ms)), K.tight(K.link('AGENT ACCESS', '#settings/status/agents')), K.tight(K.link('CHANGE GUILD', '#settings/accounts'))),
        K.sec('HELP', K.tight(K.link('TEST CONNECTIONS', again)), K.tight(K.link('SAVE A LOG BUNDLE', saveLogs)), K.tight(K.link('NETWORK · IN INTEL', '#lab/network')), logs));
      return [sick.length ? K.alert(K.up(v.line || v.word), sick.some(p => p.state === 'stopped') ? 'destructive' : 'warning') : null,
        K.grid('minmax(0, 1fr) 216px', K.col(K.tight(K.L(tally, sick.length || wait.length ? 'warning' : 'primary'), K.sp(), K.L('READ ' + hhmm(v.at_ms), 'hint')), table, detail), right)];
    }, 'READING STATUS');
  }

  /* The signing queue: what waits, what was accepted, what was refused and why. */
  function signing(ctx) {
    ctx.host.append(head('STATUS', '#settings/status', 'SIGNING'));
    load(ctx, () => ctx.S.transactionSnapshot(), d => {
      if (!d) throw Error('Signing readings unavailable');
      const q = d.queue || {}, waiting = [...(q.immediate_queue || []), ...(q.action_queue || [])], hist = Array.isArray(d.history) ? d.history : [];
      const short = a => K.up(String(a || '—').replace(/^\/structs\.structs\.Msg/, '').replace(/([a-z])([A-Z])/g, '$1 $2'));
      const rows = [], ids = [];
      /* FOR is whose act it is, by name (the backend sends `names` with the rows): a Cluster act is filed under the
         struct it signs for, so that row names the struct's owner first and the struct second. WHEN is an age and
         WHY a refusal's reason: one column never holds both. */
      const names = d.names || {};
      const whoFor = id => {
        if (!/^\d{1,2}-\d{1,9}$/.test(String(id || ''))) return K.whole(K.up(id || '—'));
        const n = names[id] || {}, kind = String(id).split('-')[0];
        const a = K.link(kind === '1' ? K.up(Shell.named(n.name || id, id)) : n.owner ? K.up(Shell.named(n.owner_name || n.owner, n.owner)) : String(id), () => Shell.dossier(kind === '1' ? id : n.owner || id));
        a.title = String(id); a.classList.add('sx-whole');
        return kind === '1' || !n.owner ? a : K.col(a, K.whole((n.type ? K.structName(n.type, true) + ' ' : '') + id, 'hint'));
      };
      const why = x => (x.translated ? K.whole(K.up(x.translated), 'hint') : '');
      if (q.in_flight && q.in_flight.id) { rows.push([K.whole(short(q.in_flight.type_short)), 'YOU', K.B('SENDING'), K.L('NOW', 'hint'), '']); ids.push(null); }
      for (const t of waiting) { const eta = q.etas && q.etas[t.id]; rows.push([K.whole(short(t.type_short)), 'YOU', K.B('WAITING', 'warning'), K.L(eta && Number.isFinite(eta.blocksRemaining) ? 'IN ' + eta.blocksRemaining + ' BLOCKS' : 'QUEUED', 'hint'), t.attempts ? K.L('TRY ' + (t.attempts + 1), 'hint') : '']); ids.push(t.id); }
      for (const x of hist) { rows.push([K.whole(short(x.action)), whoFor(x.player_id || x.context), x.outcome === 'success' ? K.B('ACCEPTED', 'solid') : x.outcome === 'failed' ? K.B('REFUSED', 'destructive') : K.B(K.up(String(x.outcome || '—').replace(/_/g, ' ')), 'warning'), K.L(x.ts_ms ? K.ago(x.ts_ms) + ' AGO' : '—', 'hint'), why(x)]); ids.push(null); }
      let on = -1;
      const tools = K.row(), note = K.col(), body = K.col();
      const mutate = async (op, id) => {
        const r = await ctx.S.mutateTransaction(op, id);
        if (!r || r.ok !== true) throw Error((r && (r.error || r.reason)) || 'The queue refused: it may already be sending');
        return r;
      };
      function draw() {
        const id = on >= 0 ? ids[on] : null, up = K.link('MOVE UP', async () => {
          if (!id || up.hasAttribute('aria-disabled')) return;
          up.setAttribute('aria-disabled', 'true'); fill(note, K.loading('MOVING'));
          try { await mutate('move_up', id); if (ctx.alive()) ctx.refresh(); } catch (e) { if (ctx.alive()) { up.removeAttribute('aria-disabled'); fill(note, K.alert(words(e), 'destructive')); } }
        }, id ? 'accent' : 'hint');
        const cancel = K.link('CANCEL', () => { if (id) Shell.ticket({ title: 'Cancel a queued act', tone: 'destructive', verb: 'CANCEL IT', rows: [['act', rows[on][0]], ['id', id]], sign: () => mutate('cancel', id) }).then(done => { if (done && ctx.alive()) ctx.refresh(); }); }, id ? 'destructive' : 'hint');
        fill(tools, K.L(rows.length ? '1–' + rows.length + ' · ' + waiting.length + ' WAITING' : '', 'hint'), K.sp(), up, cancel);
        fill(body, rows.length ? K.table([['ACT', 28], ['FOR', 20], ['STATE', 18], ['WHEN', 14], ['WHY', 20]], rows, { on, onRow: i => { on = ids[i] ? i : -1; draw(); } }) : K.empty('NOTHING SIGNED YET'));
      }
      draw();
      return [d.queue_error ? K.alert(words(d.queue_error), 'warning') : null, d.history_error ? K.alert(words(d.history_error), 'warning') : null,
        K.grid(4, K.stat('WAITING', d.queue == null ? '—' : String(waiting.length)), K.stat('SENDING', q.in_flight && q.in_flight.id ? '1' : d.queue == null ? '—' : '0'),
          K.stat('ACCEPTED', String(hist.filter(x => x.outcome === 'success').length), 'OF LAST ' + hist.length, 'primary'), K.stat('REFUSED', String(hist.filter(x => x.outcome === 'failed').length), '', 'warning')),
        body, note, tools];
    }, 'READING THE QUEUE');
  }

  /* Agent access: what is connected, what it did, and one switch. */
  function agents(ctx) {
    ctx.host.append(head('STATUS', '#settings/status', 'AGENT ACCESS'));
    const tasks = part(ctx, () => ctx.S.agentTasks(), d => {
      const list = d && Array.isArray(d.tasks) ? d.tasks : null;
      if (!list) throw Error('Agent tasks unavailable');
      if (!list.length) return K.empty('NO AGENT TASKS YET');
      const tone = { failed: 'destructive', cancelled: 'warning', input_required: 'warning', working: 'solid' };
      return K.table([['TASK', 40], ['TOOL', 22], ['STATE', 22], ['AT', 16]], list.slice(0, 8).map(t => [K.up(t.summary || t.id), K.up(String(t.tool || '—').replace(/^structs_/, '')),
        K.B(K.up(t.tool_error ? 'TOOL ERROR' : String(t.status || '—').replace(/_/g, ' ')), t.tool_error ? 'destructive' : tone[t.status]), K.L(hhmm(Date.parse(t.updated_at)), 'hint')]));
    }, 'READING TASKS', () => K.sec('TASKS', inDesktopApp()));
    const did = part(ctx, () => ctx.S.agentActivity(), d => {
      const lines = d && Array.isArray(d.lines) ? d.lines : null;
      if (!lines) throw Error((d && d.error) || 'Agent activity unavailable');
      /* Newest first. The same act back to back (the web board switched on, and on, and on) is one line with its
         count; each line carries its date when it is not today, and is read whole in the label face. */
      const say = w => String(w || '').replace(/\bweb dashboard\b/gi, 'web board').replace(/(\d[\d,]*) ((?:[A-Za-z]+ ){0,2}?)([A-Za-z]+)\((s|es)\)/g, (m, n, mid, word, tail) => n + ' ' + mid + word + (Number(n.replace(/,/g, '')) === 1 ? '' : tail)).replace(/\((s|es)\)/g, '$1');
      const folded = [];
      for (const l of lines) { const w = say(l.words), last = folded[folded.length - 1]; if (last && last.words === w) { last.n++; continue; } folded.push({ t_ms: l.t_ms, words: w, n: 1 }); }
      return K.sec('WHAT THEY DID', ...(folded.length ? folded.slice(0, 8).map(l => { const row = K.tight(K.L(stamp(l.t_ms), 'hint'), K.whole(K.places.words(l.words)), l.n > 1 ? K.B('×' + l.n) : null); row.style.alignItems = 'flex-start'; row.firstChild.style.flex = 'none'; row.title = l.words; return row; }) : [K.empty('NOTHING YET')]));
    }, 'READING ACTIVITY', () => K.sec('WHAT THEY DID', inDesktopApp()));
    const access = part(ctx, () => Promise.all([ctx.S.agentAccess(), soft(ctx.S.networkHealth(), null)]), ([c, h], again) => {
      if (!c || typeof c.enabled !== 'boolean') throw Error('Agent access setting unavailable');
      return K.sec('AGENT ACCESS', sw(ctx, 'ON', c.enabled, async v => { const r = await ctx.S.saveAgentAccess(v); if (!r || r.enabled !== v) throw Error('The change was not confirmed'); }, again),
        K.kv('ADDRESS', 'THIS DEVICE'), K.kv('PORT', c.port ? String(c.port) : '—'), K.kv('LAST CALL', hhmm(h && h.agent && h.agent.last_call_ms)));
    }, 'READING ACCESS', () => K.sec('AGENT ACCESS', inDesktopApp()));
    const board = part(ctx, () => ctx.S.webAccess(), (b, again) => {
      return K.sec('WEB BOARD', sw(ctx, 'ON', b.enabled, v => ctx.S.saveWebAccess(b, v, ctx.alive), again),
        boardLinks(ctx, b));
    }, 'READING WEB BOARD', () => K.sec('WEB BOARD', inDesktopApp()));
    ctx.host.append(K.grid('minmax(0, 1fr) 210px', K.stack(tasks, did), K.stack(access, board)));
  }

  /* The update box on Status: this device, the latest build, and the upgrade itself. It reads on its own so a
     slow release server never holds the status table, and it keeps an answer for ten minutes so going back and
     forth does not ask the release server each time; CHECK AGAIN always asks. */
  const UPDATE_KEEP = 600000;
  let updateSeen = null;
  const readUpdate = async (ctx, fresh) => {
    if (!fresh && updateSeen && Date.now() - updateSeen.at < UPDATE_KEEP) return updateSeen.d;
    const u = await ctx.S.updateInfo();
    if (!u || typeof u.current_version !== 'string') throw Error('Update readings unavailable');
    const [supported, work] = await Promise.all([soft(Promise.resolve().then(() => ctx.S.updaterSupported()), false), soft(Promise.resolve().then(() => ctx.S.operations()), null)]);
    const d = { u, supported, work };
    updateSeen = { at: Date.now(), d };
    return d;
  };
  function updateBox(ctx, build) {
    let fresh = false;
    const installed = () => K.kv('INSTALLED', build && build.words && build.words[0] ? K.up(build.words[0]) : '—');
    /* A failed check keeps the installed build on show above the failure and its retry. */
    const body = part(ctx, () => { const f = fresh; fresh = false; return within(readUpdate(ctx, f)).catch(e => { if (elsewhere(e)) throw e; return { failed: e }; }); }, ({ u, supported, work, failed }, again) => {
      if (failed) return [installed(), oops(failed, again)];
      const stage = K.col(), running = work && work.counts && Number(work.counts.running) > 0 ? Number(work.counts.running) : 0;
      const restart = () => K.btn('RESTART TO UPDATE', 'primary', () => Shell.ticket({ title: 'Restart to update', verb: 'RESTART',
        rows: [['installed', u.current_version], ['ready', u.latest_version, 'primary'], running ? ['proofs running', String(running), 'warning'] : null].filter(Boolean), sign: () => ctx.S.relaunch() }));
      const get = K.btn('DOWNLOAD ' + u.latest_version, 'primary', async () => {
        K.disable(get, true); fill(stage, K.loading('DOWNLOADING'));
        let un = null;
        try {
          un = await window.__TAURI__.event.listen('structs://update-progress', e => { const p = Number(e && e.payload); if (ctx.alive() && Number.isFinite(p)) fill(stage, K.kv('DOWNLOADED', Math.round(p) + '%'), K.bar(p)); });
          await ctx.S.downloadUpdate();
          if (ctx.alive()) { get.remove(); fill(stage, K.alert('READY TO INSTALL', 'default', 'success'), restart()); }
        } catch (e) { if (ctx.alive()) { K.disable(get, false); fill(stage, K.alert(words(e), 'destructive')); } }
        finally { if (un) un(); }
      });
      get.style.alignSelf = 'stretch';
      const page = K.tight(K.link('OPEN THE RELEASE PAGE', () => ctx.S.openUrl(u.url).catch(e => { if (ctx.alive()) fill(stage, K.alert(words(e), 'destructive')); })));
      return [K.kv('INSTALLED', u.current_version), u.target ? K.tight(K.L(K.up(u.target), 'hint')) : null,
        K.kv(u.available ? 'READY' : u.publishing ? 'PUBLISHING' : 'UP TO DATE', u.latest_version || '—', u.publishing ? 'warning' : 'primary'),
        u.available && running ? K.kv('PROOFS RUNNING', String(running), 'warning') : null,
        u.available ? (supported ? get : page) : null, stage,
        K.tight(K.link('CHECK AGAIN', () => { fresh = true; again(); }))];
    }, 'CHECKING', () => [installed(), inDesktopApp('UPDATES')]);
    return K.sec('UPDATE', body);
  }

  /* ══ SETTINGS ═══════════════════════════════════════════════════════════ */
  function alertsSection(ctx) {
    return part(ctx, () => ctx.S.desktopAlerts(), (d, again) => {
      const groups = [...new Set((d.channels || []).map(c => c.group))];
      const rows = groups.map(g => {
        const mine = d.channels.filter(c => c.group === g), all = mine.every(c => c.enabled), some = mine.some(c => c.enabled);
        const s = sw(ctx, K.up(/^ledger$/i.test(g) ? 'Alpha' : g), all, v => ctx.S.saveDesktopAlerts(d, { group: g, on: v }, ctx.alive), again);
        s.input.indeterminate = some && !all;
        return s;
      });
      /* TELL ME ABOUT is on this screen once (L14): this section, whose last row is the way in to every event and
         says how many there are. */
      const every = door('EVERY EVENT', '#settings/settings/routes', 'READING');
      Promise.resolve().then(() => within(Promise.resolve().then(() => ctx.S.notificationRoutes()))).then(r => { if (ctx.alive()) every.says(((r && r.rows) || []).length + ' ' + (((r && r.rows) || []).length === 1 ? 'EVENT' : 'EVENTS')); },
        e => { if (!ctx.alive()) return; if (elsewhere(e)) { every.says('IN THE DESKTOP APP'); every.shut(); } else { every.says('NOT READ', 'warning'); every.title = String((e && e.message) || e); } });
      return flush(K.sec('TELL ME ABOUT', sw(ctx, 'DESKTOP ALERTS', d.enabled, v => ctx.S.saveDesktopAlerts(d, { enabled: v }, ctx.alive), again),
        d.permission === false ? K.tight(K.L('NOT ALLOWED BY THE SYSTEM', 'warning')) : null, ...rows, every));
    }, 'READING ALERTS');
  }
  /* Protect my own is set with the doctrine (Armada ▸ Orders ▸ Doctrine, through its ticket): here it is a
     reading and the way there, not a second switch. */
  function protectState(ctx) {
    return part(ctx, () => ctx.S.protection(), p => {
      if (!p || typeof p.protect_own !== 'boolean') throw Error('Protection setting unavailable');
      return door('PROTECT MY OWN', '#armada/orders/doctrine', p.protect_own ? 'ON' : 'OFF', p.protect_own ? 'primary' : 'warning');
    }, 'READING PROTECTION');
  }
  /* The text size: a radio group. The sizes are the shell's (Shell.textSizes), so one it adds is offered here. */
  const SIZE_NAME = { small: 'SMALL', medium: 'MEDIUM', large: 'LARGE', xlarge: 'PROJECTOR', projector: 'PROJECTOR' };
  function textSize(ctx) {
    const size = Shell.textSize(), group = K.col(...K.radios('sx-text-size', Shell.textSizes.map(v => [v, SIZE_NAME[v] || K.up(v)]), size, v => { Shell.textSize(v); ctx.refresh(); }));
    group.classList.add('sx-flush');
    group.setAttribute('role', 'radiogroup'); group.setAttribute('aria-label', 'Text size');
    group.dataset.textSize = size;
    return flush(K.sec('TEXT SIZE', group));
  }
  /* The sub-screens of Settings, each a row with what it holds now. A state that cannot be read says NOT READ and
     the row still opens its screen (which says why); one that lives in the desktop window says so and is no link. */
  const OWNED = { auto_rebuild_losses: 'rebuild_losses', watchdog_remediate: 'damage_control' };
  function more(ctx) {
    const strip = HudStrip.read(), n = (v, one, many) => v + ' ' + (v === 1 ? one : many);
    const rows = [
      ['STRIP', '#settings/settings/strip', () => (strip.on ? 'ON · ' : 'OFF · ') + n(strip.items.length, 'READING', 'READINGS'), strip.on ? 'primary' : ''],
      ['MENU BAR', '#settings/settings/menubar', () => ctx.S.traySettings().then(t => n(t.items.length, 'READING', 'READINGS'))],
      ['WINDOWS', '#settings/settings/windows', () => ctx.S.desktopLayouts().then(d => n((d.layouts || []).length, 'LAYOUT', 'LAYOUTS'))],
      ['PRICES', '#settings/settings/prices', () => ctx.S.priceBook().then(d => n((d.rows || []).filter(r => r.alpha != null).length, 'ITEM PRICED', 'ITEMS PRICED'))],
      ['SWITCHES', '#settings/settings/automation', () => ctx.S.automationPolicies().then(p => { const names = Object.keys(p).filter(k => !OWNED[k]); return names.filter(k => p[k].enabled === true).length + ' OF ' + names.length + ' ON'; })],
    ];
    return flush(K.sec('MORE', ...rows.map(([label, hash, read, tone]) => {
      const row = door(label, hash, 'READING');
      Promise.resolve().then(() => within(Promise.resolve().then(read))).then(v => { if (ctx.alive()) row.says(v, tone); },
        e => { if (!ctx.alive()) return; if (elsewhere(e)) { row.says('IN THE DESKTOP APP'); row.shut(); } else { row.says('NOT READ', 'warning'); row.title = String((e && e.message) || e); } });
      return row;
    })));
  }
  function settings(ctx) {
    const sound = part(ctx, () => ctx.S.soundConfig(), c => {
      if (!c || !Number.isFinite(c.music_volume)) throw Error('Sound settings unavailable');
      const meter = (label, v) => K.col(K.tight(K.L(label, 'hint'), K.sp(), K.L(String(Math.round(v * 100)))), K.bar(Math.min(100, v * 100), 'accent-secondary'));
      return K.sec('SOUND', c.muted ? K.tight(K.B('MUTED', 'warning')) : null, meter('MUSIC', c.music_volume), meter('EFFECTS', c.sfx_volume), K.tight(K.link('SOUND STUDIO', '#settings/sound')));
    }, 'READING SOUND');
    const engine = part(ctx, () => ctx.S.engineSettings(), e => K.sec('HASH ENGINE', K.kv('HASHING', e.enabled ? 'ON' : 'OFF', e.enabled ? 'primary' : 'warning'), K.kv('RUNS ON', K.up(e.effective_engine || e.engine_pref || '—')),
      K.kv('AT ONCE', String(e.max_concurrent)), K.tight(K.link('CHANGE', '#cluster/engine'))), 'READING ENGINE');
    const board = part(ctx, () => ctx.S.webAccess(), (b, again) => K.col(sw(ctx, 'WEB BOARD', b.enabled, v => ctx.S.saveWebAccess(b, v, ctx.alive), again), boardLinks(ctx, b)), 'READING WEB BOARD', () => inDesktopApp('WEB BOARD'));
    const agent = part(ctx, () => ctx.S.agentAccess(), (c, again) => {
      if (!c || typeof c.enabled !== 'boolean') throw Error('Agent access setting unavailable');
      return sw(ctx, 'AGENT ACCESS', c.enabled, async v => { const r = await ctx.S.saveAgentAccess(v); if (!r || r.enabled !== v) throw Error('The change was not confirmed'); }, again);
    }, 'READING AGENT ACCESS', () => inDesktopApp('AGENT ACCESS'));
    ctx.host.append(K.grid(3, K.stack(sound, engine, textSize(ctx)), alertsSection(ctx), K.stack(flush(K.sec('DESKTOP', protectState(ctx), board, agent, K.tight(K.link('AGENT ACCESS AND TASKS', '#settings/status/agents')))), more(ctx))),
      /* ACCOUNTS is the tab beside this one: it is not said again here as a button (L14). */
      K.row(K.sp(), K.btn('BACK UP IDENTITY', 'secondary', '#settings/accounts')));
  }

  /* Where each event is told. */
  function routes(ctx) {
    ctx.host.append(head('SETTINGS', '#settings/settings', 'TELL ME ABOUT'));
    const note = K.col();
    ctx.host.append(note);
    load(ctx, () => ctx.S.notificationRoutes(), d => {
      if (!d || !Array.isArray(d.rows)) throw Error('Event routes unavailable');
      if (!d.rows.length) return K.empty('NO EVENTS YET');
      const cues = new Map((d.cues || []).map(c => [c.id, c.label]));
      const cols = [['alert', 'IN THE APP'], ['feed', 'FEED'], ['hud', 'STRIP'], ['os', 'SYSTEM']].filter(([k]) => d.rows.some(r => r.dests && r.dests[k]));
      const cell = (r, k) => {
        const c = r.dests && r.dests[k];
        if (!c || c.allowed === false) return K.L('—', 'hint');
        if (c.locked) return K.B(c.on ? 'ALWAYS' : 'NEVER', c.on ? 'solid' : 'warning');
        const a = K.link('', async () => {
          if (a.hasAttribute('aria-disabled')) return;
          a.setAttribute('aria-disabled', 'true'); fill(note, K.loading('SAVING'));
          try { await ctx.S.saveNotificationEdits(r.row, { [k]: { before: c.on, after: !c.on } }); if (ctx.alive()) ctx.refresh(); }
          catch (e) { if (ctx.alive()) { a.removeAttribute('aria-disabled'); fill(note, K.alert(words(e), 'destructive')); } }
        });
        a.replaceChildren(c.on ? K.B('ON', 'solid') : K.B('OFF'));
        a.setAttribute('role', 'switch'); a.setAttribute('aria-checked', String(!!c.on));
        a.setAttribute('aria-label', r.label + ' · ' + k + ' · ' + (c.on ? 'on' : 'off'));
        return a;
      };
      const through = d.rows.filter(r => ['alert', 'os'].some(k => r.dests && r.dests[k] && r.dests[k].locked && r.dests[k].on));
      const table = K.table([['WHEN', 34], ...cols.map(c => [c[1], 13]), ['SOUND', 14]], d.rows.map(r => [clip(K.up(r.label), 200), ...cols.map(([k]) => cell(r, k)), r.cue ? K.link(K.up(cues.get(r.cue) || r.cue), '#settings/sound/cue/' + encodeURIComponent(r.cue)) : K.L('—', 'hint')]));
      /* The table is the whole screen: what always gets through is one line over it, and the groups' own
         switches stay on Settings, so nothing is drawn under the last row for a small window to cut. */
      return [d.permission === false ? K.alert('SYSTEM ALERTS ARE NOT ALLOWED', 'warning') : null,
        K.tight(K.L(d.rows.length + ' EVENTS', 'hint'), through.length ? K.L('ALWAYS GET THROUGH · ' + through.map(r => K.up(r.label)).join(' · '), 'hint') : null, K.sp(), K.link('GROUPS', '#settings/settings')), table];
    }, 'READING EVENTS');
  }

  /* The price book. An item with an Alpha price is a row; the ones with none are one row that opens. */
  function prices(ctx) {
    ctx.host.append(head('SETTINGS', '#settings/settings', 'PRICES'));
    let on = null, open = false;
    load(ctx, () => ctx.S.priceBook(), d => {
      if (!d || !Array.isArray(d.rows)) throw Error('Price book unavailable');
      if (!d.rows.length) return K.empty('NO PRICES YET');
      const alpha = (r, t) => (r.alpha == null ? K.L('—', t) : K.alpha(Number(r.alpha), t, { exact: true }));
      const from = r => K.up(String(r.source || '—').split(' · ')[0]);
      const settable = r => /^struct:\d+$/.test(r.item);
      const priced = d.rows.filter(r => r.alpha != null), bare = d.rows.filter(r => r.alpha == null);
      /* "NO α PRICE": the mark keeps its case inside the capitals. */
      const noPrice = () => { const l = K.L('NO ', 'hint'), a = K.el('span', 'sx-a', '\u03b1'); a.setAttribute('aria-hidden', 'true'); l.append(a, ' PRICE'); l.setAttribute('aria-label', 'No Alpha price'); return l; };
      const body = K.col(), edit = K.col();
      function pick(r) {
        on = r.item;
        draw();
        if (!settable(r)) { fill(edit, K.sec(K.up(r.name), K.kv('PRICE', alpha(r)), K.kv('FROM', from(r)), K.kv('SET BY', 'THE GAME'))); return; }
        const field = K.input('Alpha for ' + r.name, 'ALPHA', r.alpha == null ? '' : String(r.alpha)), note = K.col();
        const write = async (value, link) => {
          if (link.hasAttribute('aria-disabled')) return;
          if (value !== null && (!Number.isFinite(value) || value < 0)) { fill(note, K.alert('ENTER ZERO ALPHA OR MORE', 'warning')); return; }
          link.setAttribute('aria-disabled', 'true'); fill(note, K.loading('SAVING'));
          try { await ctx.S.savePrice(r, value, ctx.alive); if (ctx.alive()) ctx.refresh(); }
          catch (e) { if (ctx.alive()) { link.removeAttribute('aria-disabled'); fill(note, K.alert(words(e), 'destructive')); } }
        };
        const save = K.link('SAVE', () => write(field.field.value.trim() === '' ? NaN : Number(field.field.value), save)), clear = K.link('CLEAR', () => write(null, clear), 'destructive');
        fill(edit, K.sec(K.up(r.name), K.kv('NOW', r.alpha == null ? K.L('NO PRICE', 'hint') : alpha(r)), r.alpha == null ? null : K.kv('FROM', from(r)), field, K.row(r.alpha == null ? null : clear, K.sp(), save), note));
      }
      function draw() {
        const rows = priced.map(r => ({ r, cells: [K.up(r.name || r.item), alpha(r), K.L(from(r), 'hint')] }));
        if (bare.length) {
          rows.push({ fold: true, cells: [noPrice(), K.L(bare.length + (bare.length === 1 ? ' ITEM' : ' ITEMS'), 'hint'), K.L(open ? 'HIDE' : 'SHOW', 'accent')] });
          if (open) for (const r of bare) rows.push({ r, cells: [K.L(K.up(r.name || r.item), 'hint'), K.L('—', 'hint'), settable(r) ? K.L('SET ONE', 'accent') : K.L('', 'hint')] });
        }
        const t = K.table([['ITEM', 44], ['PRICE', 26], ['FROM', 30]], rows.map(x => x.cells), { on: rows.findIndex(x => x.r && x.r.item === on), onRow: i => { const x = rows[i]; if (x.fold) { open = !open; draw(); } else pick(x.r); } });
        const fold = rows.findIndex(x => x.fold);
        if (fold >= 0) { const tr = t.querySelectorAll('tbody tr')[fold]; tr.dataset.fold = '1'; tr.setAttribute('aria-expanded', String(open)); }
        fill(body, priced.length ? null : K.empty('NOTHING HAS A PRICE YET'), t);
      }
      draw();
      const first = d.rows.find(r => r.item === on) || priced[0] || null;
      if (first) pick(first); else fill(edit);
      return K.grid('minmax(0, 1fr) 210px', body, edit);
    }, 'READING PRICES');
  }

  function windowsView(ctx) {
    ctx.host.append(head('SETTINGS', '#settings/settings', 'WINDOWS'));
    const note = K.col();
    ctx.host.append(note);
    load(ctx, () => ctx.S.desktopLayouts(), d => {
      if (!d || !Array.isArray(d.layouts) || !Array.isArray(d.windows)) throw Error('Window layouts unavailable');
      let busy = false;
      const run = async (what, fn) => {
        if (busy) return;
        busy = true; fill(note, K.loading(what));
        try { await fn(); if (ctx.alive()) ctx.refresh(); } catch (e) { busy = false; if (ctx.alive()) fill(note, K.alert(words(e), 'destructive')); }
      };
      const name = K.input('Layout name', 'NAME THIS LAYOUT', '');
      name.style.flex = '1';
      const save = K.link('SAVE THESE WINDOWS', () => {
        const n = name.field.value.trim();
        if (!n) { fill(note, K.alert('NAME THE LAYOUT', 'warning')); return; }
        const put = () => ctx.S.saveDesktopLayout({ name: n, windows: d.windows }, d.revision);
        if (d.layouts.some(l => l.name === n)) Shell.ticket({ title: 'Replace a layout', tone: 'destructive', verb: 'REPLACE', rows: [['layout', n], ['windows', String(d.windows.length)]], sign: put }).then(done => { if (done && ctx.alive()) ctx.refresh(); });
        else run('SAVING', put);
      });
      const saved = d.layouts.map(l => {
        const start = d.startup_layout === l.name, t = K.L(K.up(l.name), start ? 'primary' : ''); t.classList.add('el');
        return K.bx(K.tight(t, K.sp(), K.L(l.windows.length + ' WINDOWS', 'hint')), K.tight(start ? K.B('AT STARTUP', 'solid') : K.link('USE AT STARTUP', () => run('SAVING', () => ctx.S.setStartupLayout(l.name, d.revision))), K.sp(),
          K.link('REMOVE', () => Shell.ticket({ title: 'Remove a layout', tone: 'destructive', verb: 'REMOVE', rows: [['layout', l.name], ['windows', String(l.windows.length)]], sign: () => ctx.S.saveDesktopLayout(l, d.revision, true) }).then(done => { if (done && ctx.alive()) ctx.refresh(); }), 'destructive')));
      });
      return K.grid(2,
        K.sec('SAVED · ' + d.layouts.length, ...(saved.length ? saved : [K.empty('NO LAYOUTS YET')]),
          d.startup_layout ? K.tight(K.link('OPEN AS I LEFT IT INSTEAD', () => run('SAVING', () => ctx.S.setStartupLayout(null, d.revision)))) : K.kv('AT STARTUP', 'AS I LEFT IT')),
        K.sec('OPEN NOW · ' + d.windows.length, K.table([['WINDOW', 40], ['SHOWS', 60]], d.windows.map(w => [K.up(w.label) + (w.label === d.current_label ? ' · THIS' : ''), K.up(w.route)])), K.row(name, save)));
    }, 'READING WINDOWS', () => K.sec('WINDOW LAYOUTS', inDesktopApp()));
  }

  /* The switches no Order owns. A switch an Order owns is that Order's (Armada ▸ Orders); protecting your own is
     the doctrine's. Each change here goes through the ticket. */
  const SWITCH = { agent_ui: 'AGENT PANELS', auto_counterattack: 'COUNTERATTACK', auto_refine: 'REFINE WHAT IS MINED', auto_retreat_if_cmd_below: 'RETREAT A HURT COMMAND SHIP', board_auto_open: 'OPEN THE CONSOLE AT LAUNCH',
    combat_alert: 'COMBAT ALERT', power_alert: 'POWER ALERT', primary_home_guard: 'HOME GUARD', rules_of_engagement: 'RULES OF ENGAGEMENT' };
  const SETTING = { hp: 'UNDER HP', threshold_pct: 'AT %', max_stored_ore: 'ORE KEPT', min_headroom_pct: 'HEADROOM %', autonomy: 'AGENT', posture: 'POSTURE' };
  const switchName = n => SWITCH[n] || K.up(String(n).replace(/^auto_/, '').replace(/_/g, ' '));
  function automation(ctx) {
    ctx.host.append(head('SETTINGS', '#settings/settings', 'SWITCHES'));
    const list = part(ctx, () => ctx.S.automationPolicies(), (p, again) => {
      const names = Object.keys(p).filter(n => !OWNED[n]).sort((a, b) => switchName(a).localeCompare(switchName(b)));
      if (!names.length) return K.empty('NO SWITCHES');
      const flip = n => {
        const on = p[n].enabled === true;
        Shell.ticket({ title: on ? 'Switch off' : 'Switch on', verb: on ? 'SWITCH OFF' : 'SWITCH ON', tone: on ? 'destructive' : 'primary',
          rows: [['switch', switchName(n)], ['now', on ? 'ON' : 'OFF'], ['becomes', on ? 'OFF' : 'ON', on ? 'warning' : 'primary'], ...Object.keys(p[n].config || {}).filter(k => typeof p[n].config[k] !== 'object').map(k => [SETTING[k] || k.replace(/_/g, ' '), String(p[n].config[k])])],
          sign: async () => { await ctx.S.savePolicy(n, p[n], !on, () => true); return { message: on ? 'Switched off' : 'Switched on' }; } }).then(done => { if (done && ctx.alive()) again(); });
      };
      const row = n => {
        const on = p[n].enabled === true, name = K.L(switchName(n)), cfg = Object.keys(p[n].config || {}).filter(k => typeof p[n].config[k] !== 'object').map(k => (SETTING[k] || K.up(k.replace(/_/g, ' '))) + ' ' + K.up(p[n].config[k])).join(' · ');
        name.classList.add('el');
        const r = K.bxrow(name, cfg ? K.L(cfg, 'hint') : null, K.sp(), on ? K.B('ON', 'solid') : K.B('OFF'), K.link(on ? 'SWITCH OFF' : 'SWITCH ON', () => flip(n), on ? 'destructive' : 'accent'));
        r.dataset.switch = n;
        return r;
      };
      return K.sec('SWITCHES · ' + names.filter(n => p[n].enabled === true).length + ' OF ' + names.length + ' ON', ...names.map(row));
    }, 'READING SWITCHES');
    const orders = part(ctx, () => Promise.all([ctx.S.orders(), soft(ctx.S.protection(), null)]), ([o, pr]) => {
      const all = (o && o.orders) || [];
      const one = id => { const x = all.find(r => r.id === id); return x ? door(K.up(x.name || id), '#armada/orders/' + encodeURIComponent(id), K.up(x.state || (x.on ? 'ON' : 'OFF')), x.state === 'running' ? 'primary' : x.state === 'blocked' ? 'warning' : '') : null; };
      return K.sec('SET IN ARMADA', ...Object.values(OWNED).map(one), pr && typeof pr.protect_own === 'boolean' ? door('PROTECT MY OWN', '#armada/orders/doctrine', pr.protect_own ? 'ON' : 'OFF', pr.protect_own ? 'primary' : 'warning') : null, door('ALL ORDERS', '#armada/orders', all.length ? all.length + ' ORDERS' : ''));
    }, 'READING ORDERS');
    ctx.host.append(K.grid('minmax(0, 1fr) 250px', list, orders));
  }

  /* Building the strip over the game. Saved on this device, off until switched on. */
  function stripView(ctx) {
    let v = HudStrip.read(), sel = -1;
    const host = K.stack();
    ctx.host.append(host);
    const put = next => { try { v = HudStrip.write(next); } catch (e) { fill(host, oops(e, draw)); return false; } draw(); return true; };
    const icon = r => { const i = K.el('i', r.icon); i.setAttribute('aria-hidden', 'true'); i.style.color = 'var(--accent-secondary)'; return i; };
    const rule = it => [it.onlyWhen ? 'IF NOT ZERO' : '', it.amberOver != null ? 'AMBER ' + it.amberOver + (known(it.id).unit || '') : '', it.redOver != null ? 'RED ' + it.redOver + (known(it.id).unit || '') : ''].filter(Boolean).join(' · ');
    function draw() {
      v = HudStrip.read();
      const READINGS = catalogue(), known = id => READINGS.find(r => r.id === id);
      if (sel >= v.items.length) sel = -1;
      const items = v.items.slice(), set = change => put({ ...v, ...change });
      const move = (i, d) => { const j = i + d; if (j < 0 || j >= items.length) return; const t = items[i]; items[i] = items[j]; items[j] = t; sel = sel === i ? j : sel; set({ items }); };
      const onRows = items.map((it, i) => {
        const r = known(it.id), row = chosenRow(r, 'the strip', { on: i === sel, lead: icon(r), note: rule(it) ? K.L(rule(it), it.redOver != null ? 'destructive' : it.amberOver != null ? 'warning' : 'hint') : null,
          move: d => move(i, d), off: () => { items.splice(i, 1); sel = -1; set({ items }); } });
        row.tabIndex = 0;
        row.addEventListener('click', e => { if (!e.target.closest('a')) { sel = i; draw(); } });
        row.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target === row) { sel = i; draw(); } });
        return row;
      });
      const rest = READINGS.filter(r => !items.some(it => it.id === r.id));
      const adds = addGrid(rest, r => { sel = items.length; set({ items: items.concat([{ id: r.id }]) }); });
      const left = K.col(K.L('ON THE STRIP · ' + items.length, 'hint'), ...(onRows.length ? onRows : [K.empty('NOTHING ON THE STRIP YET'), K.tight(K.link('USE THE STARTER SET', () => set({ items: starter() })))]), rest.length ? K.L('ADD', 'hint') : null, rest.length ? adds : null);
      const pos = K.radios('strip-at', [['top', 'AT THE TOP'], ['bottom', 'AT THE BOTTOM']], v.top ? 'top' : 'bottom', at => set({ top: at === 'top' }));
      const general = flush(K.sec('STRIP', K.chk('SHOW IT', v.on, on => set({ on })), K.chk('SHOW NAMES', v.names, names => set({ names })), ...pos));
      let one = null;
      if (sel >= 0) {
        const it = items[sel], r = known(it.id), change = patch => { const next = { ...it, ...patch }; for (const k of Object.keys(next)) if (next[k] == null) delete next[k]; items[sel] = next; set({ items }); };
        const g = r.suggest, base = [g.amberOver != null ? g.amberOver : r.unit === '%' ? 90 : 10, g.redOver != null ? g.redOver : r.unit === '%' ? 98 : 20], max = r.unit === '%' ? 100 : 1e9;
        one = K.sec(r.label, K.kv('OPENS', r.opens),
          K.chk('AMBER RULE', it.amberOver != null, on => change({ amberOver: on ? base[0] : null })), it.amberOver != null ? K.step(it.amberOver, 'Amber over', n => change({ amberOver: n }), 0, max) : null,
          K.chk('RED RULE', it.redOver != null, on => change({ redOver: on ? Math.max(base[1], it.amberOver || 0) : null })), it.redOver != null ? K.step(it.redOver, 'Red over', n => change({ redOver: n }), 0, max) : null,
          r.count ? K.chk('ONLY WHEN NOT ZERO', it.onlyWhen === 'nonzero', on => change({ onlyWhen: on ? 'nonzero' : null })) : null);
      }
      const over = K.link('START OVER', () => Shell.ticket({ title: 'Start the strip over', tone: 'destructive', verb: 'START OVER', rows: [['readings removed', String(items.length)], ['strip', 'OFF']], sign: async () => { HudStrip.write(null); return { message: 'Cleared' }; } }).then(done => { if (done && ctx.alive()) { sel = -1; draw(); } }), 'destructive');
      fill(host, K.row(K.back('SETTINGS', '#settings/settings'), K.L('STRIP OVER THE GAME'), K.sp(), K.B(v.on ? 'ON' : 'OFF', v.on ? 'solid' : 'warning')),
        K.grid('minmax(0, 1fr) 210px', left, K.stack(general, one, items.length ? K.tight(over) : null)));
    }
    draw();
  }

  /* Building the menu-bar menu. Saved by the app (it draws the menu with no window open): each change is
     written, then read back. */
  function menubarView(ctx) {
    ctx.host.append(head('SETTINGS', '#settings/settings', 'MENU BAR'));
    load(ctx, () => Promise.all([ctx.S.trayCatalogue(), ctx.S.traySettings()]), ([list, v]) => {
      const READINGS = [], seen = new Set();
      for (const c of list) {
        if (!c || typeof c.id !== 'string' || !/^[a-z][a-z0-9_]{0,31}$/.test(c.id) || typeof c.label !== 'string' || !c.label.trim() || seen.has(c.id)) continue;
        seen.add(c.id);
        READINGS.push({ id: c.id, label: K.up(c.label).slice(0, 24), shows: typeof c.shows === 'string' ? c.shows : '', menu: c.menu !== false,
          opens: K.up(typeof c.route === 'string' && c.route ? c.route.replace(/\//g, ' · ') : c.room || '—') });
      }
      if (!READINGS.length) throw Error('Menu bar readings unavailable');
      const known = id => READINGS.find(r => r.id === id);
      const items = v.items.filter(id => known(id) && known(id).menu), host = K.stack(), note = K.col();
      let busy = false;
      /* One write at a time; the screen is read again after it, and a refusal puts the controls back. */
      async function save(change) {
        if (busy) return;
        busy = true; host.setAttribute('aria-busy', 'true'); fill(note, K.loading('SAVING'));
        try { await ctx.S.saveTraySettings(change); if (ctx.alive()) ctx.refresh(); }
        catch (e) { busy = false; if (ctx.alive()) { draw(); fill(note, K.alert(words(e), 'destructive')); } }
      }
      const swap = (i, d) => { const j = i + d; if (j < 0 || j >= items.length) return; const next = items.slice(); next[i] = items[j]; next[j] = items[i]; save({ items: next }); };
      function draw() {
        host.removeAttribute('aria-busy');
        const rows = items.map((id, i) => { const r = known(id), row = chosenRow(r, 'the menu', { note: K.L(r.opens, 'hint'), move: d => swap(i, d), off: () => save({ items: items.filter(x => x !== id) }) }); if (r.shows) row.title = r.shows; return row; });
        const rest = READINGS.filter(r => r.menu && !items.includes(r.id));
        const adds = addGrid(rest, r => save({ items: items.concat([r.id]) }));
        rest.forEach((r, i) => { if (r.shows) adds.children[i].title = r.shows; });
        const left = K.col(K.L('IN THE MENU · ' + items.length, 'hint'), ...(rows.length ? rows : [K.empty('NO READINGS IN THE MENU')]), rest.length ? K.L('ADD', 'hint') : null, rest.length ? adds : null);
        /* The fifteen choices keep to the page: the box scrolls in a lane of its own instead of running under the fold. */
        const title = (s => { const body = s.lastChild; body.classList.add('sx-scroll-y'); body.style.maxHeight = '176px'; body.style.overflow = 'hidden auto'; return s; })(K.sec('TITLE', ...K.radios('menubar-title', [['none', 'ICON ONLY'], ...READINGS.map(r => [r.id, r.label])], known(v.title) ? v.title : 'none', id => save({ title: id }))));
        title.classList.add('sx-flush');
        const menu = flush(K.sec('MENU', K.chk('CONSOLE SCREENS', v.rooms, rooms => save({ rooms })), K.chk('MAPS', v.maps, maps => save({ maps }))));
        fill(host, K.grid('minmax(0, 1fr) 210px', left, K.stack(menu, title)));
      }
      draw();
      return [note, host];
    }, 'READING THE MENU BAR', () => K.sec('MENU BAR', inDesktopApp()));
  }

  /* ══ SOUND ══════════════════════════════════════════════════════════════ */
  const describe = id => { const c = window.StructsSoundCatalogue; return (c && c.describe && c.describe(id)) || { id, label: id, group: 'Custom', defaults: {} }; };
  function soundView(ctx) {
    if (ctx.rest[0] === 'cue' && ctx.rest[1]) return cueView(ctx, ctx.rest[1]);
    const cat = window.StructsSoundCatalogue;
    /* Every sound the game can make is listed; the filter that narrows it is on screen and says how many it keeps. */
    let all = true, q = '', page = 0;
    load(ctx, () => ctx.S.soundConfig(), c => {
      if (!c || !c.mounts || typeof c.mounts !== 'object') throw Error('Sound settings unavailable');
      const note = K.col(), left = K.col(), per = 10;
      const mix = async patch => { fill(note, K.loading('SAVING')); try { await ctx.S.soundMix(patch); if (ctx.alive()) ctx.refresh(); } catch (e) { if (ctx.alive()) fill(note, K.alert(words(e), 'destructive')); } };
      const total = cat && Array.isArray(cat.MOUNTS) ? cat.MOUNTS.length : Object.keys(c.mounts).length;
      function draw() {
        const set = Object.keys(c.mounts);
        let ids = all && cat && Array.isArray(cat.MOUNTS) ? [...new Set(cat.MOUNTS.map(m => m.id).concat(set))] : set;
        if (q) ids = ids.filter(id => (id + ' ' + describe(id).label).toLowerCase().includes(q));
        const pages = Math.max(1, Math.ceil(ids.length / per));
        page = Math.min(page, pages - 1);
        const shown = ids.slice(page * per, page * per + per);
        const rows = shown.map(id => {
          const m = c.mounts[id] || {}, d = describe(id), file = (m.files || [])[0], vol = Math.round((m.volume == null ? (d.defaults && d.defaults.volume != null ? d.defaults.volume : 1) : m.volume) * 100);
          const on = m.enabled !== false, bar = K.bar(Math.min(100, vol), 'accent-secondary'), wrap = K.el('div'); wrap.style.width = '40px'; wrap.append(bar);
          /* A file's name is read whole: it wraps inside its column. */
          const name = file ? K.L(K.up(file.name), file.ok === false ? 'destructive' : '') : K.L('NO FILE', 'hint');
          if (file) { name.style.whiteSpace = 'normal'; name.style.overflowWrap = 'anywhere'; name.title = file.name; }
          const what = K.L(K.up(d.label)); what.style.whiteSpace = 'normal'; what.title = id;
          return [what, name, wrap, on ? K.B('ON') : K.B('OFF', 'warning'),
            file && file.ok !== false && window.StructsSound && window.StructsSound.test ? K.link('PLAY', () => window.StructsSound.test(id)) : K.L('', 'hint')];
        });
        const find = K.input('Find a sound', 'FIND A SOUND', q, val => { q = val.trim().toLowerCase(); page = 0; draw(); find2(); });
        find.style.flex = '1';
        const find2 = () => { const f = left.querySelector('input[aria-label="Find a sound"]'); if (f) { f.focus(); f.setSelectionRange(f.value.length, f.value.length); } };
        const table = rows.length ? K.table([['WHEN', 40], ['FILE', 32], ['VOL', 10], ['', 9], ['', 9]], rows, { onRow: i => ctx.go('#settings/sound/cue/' + encodeURIComponent(shown[i])) }) : null;
        if (table) { table.firstChild.style.tableLayout = 'fixed'; for (const td of table.querySelectorAll('tbody th, tbody td:nth-child(2)')) { td.style.whiteSpace = 'normal'; td.style.height = 'auto'; } }
        fill(left, K.chips(cat ? K.chip('ALL · ' + total, all, () => { all = true; page = 0; draw(); }) : null, K.chip('WITH A FILE OR A SETTING · ' + set.length, !all, () => { all = false; page = 0; draw(); }), K.sp(), K.L((q ? ids.length + ' FOUND · ' : '') + (ids.length ? (page * per + 1) + '–' + (page * per + shown.length) + ' OF ' + ids.length : '0'), 'hint')),
          K.row(find),
          table || K.empty(q ? 'NO SOUND BY THAT NAME' : all ? 'NO SOUNDS' : 'NO SOUND HAS A FILE YET'),
          K.row(pages > 1 ? K.L('PAGE ' + (page + 1) + ' OF ' + pages, 'hint') : null, pages > 1 && page > 0 ? K.link('BACK', () => { page--; draw(); }) : null, pages > 1 && page < pages - 1 ? K.link('MORE', () => { page++; draw(); }) : null, K.sp()));
      }
      draw();
      const pack = action => async () => { fill(note, K.loading(action === 'import' ? 'OPENING' : 'SAVING')); try { const r = await ctx.S.soundPack(action); if (!ctx.alive()) return; if (r && r.cancelled) fill(note); else ctx.refresh(); } catch (e) { if (ctx.alive()) fill(note, K.alert(words(e), 'destructive')); } };
      const right = K.stack(
        K.sec('ALL SOUND', sw(ctx, 'MUTE', c.muted === true, v => ctx.S.soundMix({ muted: v })), tens('MASTER', c.master_volume * 100, 200, n => mix({ master_volume: n / 100 })),
          tens('MUSIC', c.music_volume * 100, 200, n => mix({ music_volume: n / 100 })), tens('EFFECTS', c.sfx_volume * 100, 200, n => mix({ sfx_volume: n / 100 }))),
        K.sec('SOUND PACKS', K.tight(K.link('BRING IN A PACK', pack('import'))), K.tight(K.link('SAVE MY PACK', pack('export'))), K.tight(K.link('SHOW THE FILES', () => ctx.S.revealSoundConfig().catch(e => { if (ctx.alive()) fill(note, K.alert(words(e), 'destructive')); })))), note);
      return K.grid('minmax(0, 1fr) 210px', left, right);
    }, 'READING SOUND');
  }
  function cueView(ctx, id) {
    const d = describe(id);
    ctx.host.append(head('SOUND', '#settings/sound', K.up(d.label)));
    if (!/^[a-z0-9._:-]{1,96}$/.test(id)) { ctx.host.append(K.empty('NO SOUND BY THAT NAME')); return; }
    load(ctx, () => ctx.S.soundConfig(), c => {
      if (!c || !c.mounts) throw Error('Sound settings unavailable');
      const m = c.mounts[id] || {}, files = m.files || [], note = K.col(), vol = Math.round((m.volume == null ? (d.defaults && d.defaults.volume != null ? d.defaults.volume : 1) : m.volume) * 100);
      const cue = async patch => { fill(note, K.loading('SAVING')); try { await ctx.S.soundCue(id, patch); if (ctx.alive()) ctx.refresh(); } catch (e) { if (ctx.alive()) fill(note, K.alert(words(e), 'destructive')); } };
      const choose = replace => async () => { fill(note, K.loading('CHOOSING')); try { const r = await ctx.S.soundPick(id, replace); if (!ctx.alive()) return; if (r && r.cancelled) fill(note); else ctx.refresh(); } catch (e) { if (ctx.alive()) fill(note, K.alert(words(e), 'destructive')); } };
      const list = files.length ? K.table([['FILE', 50], ['STATE', 25], ['', 25]], files.map((f, i) => [(() => { const n = K.L(K.up(f.name)); n.style.whiteSpace = 'normal'; n.style.overflowWrap = 'anywhere'; return n; })(), f.ok === false ? K.B(K.up(f.reason || 'MISSING'), 'destructive') : K.B('READY'), K.link('REPLACE', choose(i))])) : K.empty('NO FILE YET');
      const play = files.some(f => f.ok !== false) && window.StructsSound && window.StructsSound.test ? K.tight(K.link('PLAY', () => window.StructsSound.test(id))) : null;
      const reset = c.mounts[id] ? K.tight(K.link('RESET', () => Shell.ticket({ title: 'Reset a sound', tone: 'destructive', verb: 'RESET', rows: [['sound', d.label], ['files forgotten', String(files.length)]], sign: () => ctx.S.soundCueReset(id) }).then(done => { if (done && ctx.alive()) ctx.refresh(); }), 'destructive')) : null;
      return K.grid('minmax(0, 1fr) 210px', K.col(list, K.tight(K.link('CHOOSE A FILE', choose(null))), note),
        K.sec(K.up(d.group || 'SOUND'), sw(ctx, 'ON', m.enabled !== false, v => ctx.S.soundCue(id, { enabled: v })), tens('VOLUME', vol, 200, n => cue({ volume: n / 100 })), play, reset));
    }, 'READING SOUND');
  }

  /* The player's guild by name (T3): the account's own name for it, else the saved guild connection's, else the guild's
     card (`matrix_refs`, the cards the dossier reads); asked once a session; the bare id only while no name is known.
     The id stays on the title. */
  const GUILD_NAMES = new Map();
  function guildLabel(ctx, a, none, tone) {
    const id = a && a.guild_id, label = K.L(K.up((a && a.guild_name) || id || none || '—'), tone);
    if (id) label.title = id;
    if (!id || (a && a.guild_name)) return label;
    const saved = () => Promise.resolve().then(() => ctx.S.guildConnections()).then(list => { const g = (Array.isArray(list) ? list : []).find(x => x && x.guild_id === id); return (g && (g.name || g.guild_tag)) || ''; }, () => '');
    const card = () => (ctx.S.objectSummaries ? Promise.resolve().then(() => ctx.S.objectSummaries([id])).then(v => { const c = ((v && v.refs) || []).find(x => x && x.id === id), n = c && typeof c.title === 'string' ? c.title.trim() : ''; return n && n !== id ? n : ''; }, () => '') : Promise.resolve(''));
    if (!GUILD_NAMES.has(id)) GUILD_NAMES.set(id, saved().then(n => n || card()).then(n => { if (!n) GUILD_NAMES.delete(id); return n; }));
    GUILD_NAMES.get(id).then(name => { if (name && ctx.alive()) label.textContent = K.up(name); });
    return label;
  }

  /* ══ ACCOUNTS ═══════════════════════════════════════════════════════════ */
  /* D (app round 5): a device is a key that plays as you. It is named, never drawn as an address: THIS COMPUTER for the
     key this install signs with, the name given when it was added, else MAIN DEVICE / DEVICE 2, 3… in the chain's order.
     Its rights are three groups (the webapp's two, and PLAYS · HASHES): each on or off is one grant or revoke, several
     saved together are one set; the main device holds every right and is locked. */
  const BIT = { play: 1, admin: 2, update: 4, del: 8, transfer: 16, infuse: 32, migrate: 64, defuse: 128, hash: 15728640 };
  const ALL_RIGHTS = 33554431;
  const GROUPS = [['plays', 'PLAYS · HASHES', BIT.play | BIT.hash], ['assets', 'TRANSFER ASSETS', BIT.transfer | BIT.infuse | BIT.migrate | BIT.defuse], ['manage', 'MANAGE DEVICES', BIT.admin | BIT.update | BIT.del]];
  /* Permission values arrive as decimal strings (u64): every bit here is under 2^25, so a Number holds them exactly. */
  const permsOf = d => { const n = Number(d && d.permissions); return Number.isFinite(n) && n >= 0 ? n : 0; };
  const holds = (perms, g) => (perms & g[2]) === g[2];
  const groupWords = perms => ((perms & ALL_RIGHTS) === ALL_RIGHTS ? 'EVERY RIGHT' : GROUPS.filter(g => holds(perms, g)).map(g => g[1]).join(' · ') || 'NO RIGHT');
  const DEVICE_NAMES = 'structs.devices.names';
  const savedNames = () => { try { const v = JSON.parse(localStorage.getItem(DEVICE_NAMES) || '{}'); return v && typeof v === 'object' ? v : {}; } catch (e) { return {}; } };
  const saveName = (address, name) => { try { const v = savedNames(); v[address] = String(name).slice(0, 32); localStorage.setItem(DEVICE_NAMES, JSON.stringify(v)); } catch (e) { /* the device keeps its plain name */ } };
  const thisMachine = () => { const ua = String((navigator && navigator.userAgent) || ''); return /Mac|darwin/i.test(ua) ? 'THIS COMPUTER' : /Windows|win32/i.test(ua) ? 'THIS COMPUTER' : /Linux/i.test(ua) ? 'THIS COMPUTER' : 'THIS DEVICE'; };
  /* A browser's own description of itself, said as a kind of device (R2: plain words, never a product name; the same
     reading as the backend's mcp/r2_reads.rs device_label). */
  function agentName(ua) {
    const u = String(ua || '');
    if (!u) return '';
    if (/iPad|Tablet/.test(u) || (/Android/.test(u) && !/Mobile/.test(u))) return 'TABLET';
    if (/iPhone|iPod|Mobile|Android/.test(u)) return 'PHONE';
    if (/Macintosh|Mac OS X|Windows|X11|Linux|CrOS/.test(u)) return 'COMPUTER';
    return /Mozilla\/|AppleWebKit/.test(u) ? 'BROWSER' : '';
  }
  /* The name each address goes by on these screens (the address itself is only ever copied): this install's key, the
     name given when it was added, else R2's kind of device from the guild's record (PHONE, PHONE 2…), else MAIN DEVICE
     or DEVICE n. */
  function deviceNames(list) {
    const said = savedNames(), out = new Map(), kinds = new Map();
    let n = 1;
    for (const d of list) {
      const own = said[d.address], kind = !d.this_install && !own && typeof d.label === 'string' && /^[A-Z]{3,12}$/.test(d.label) ? d.label : null;
      if (kind) kinds.set(kind, (kinds.get(kind) || 0) + 1);
      out.set(d.address, d.this_install ? thisMachine() : own ? K.up(own) : kind ? kind + (kinds.get(kind) > 1 ? ' ' + kinds.get(kind) : '') : d.primary ? 'MAIN DEVICE' : 'DEVICE ' + (++n));
    }
    return out;
  }
  /* When a device last acted, from the guild's record (R2): "3 D AGO", or — when it is not known. */
  const lastUsed = d => { const t = Number(d && d.last_used_ms); return Number.isFinite(t) && t > 0 ? K.L(K.ago(t) + ' AGO', 'hint') : K.L('—', 'hint'); };
  /* G2: each device's last 14 days from the app's own record (mcp_devices `activity`): a bar a day it was used (taller for
     more uses seen), a flat mark a day it was seen quiet, and a dashed tick for a day not observed (a gap, never a zero). */
  const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  const dayWords = ms => { const d = new Date(Number(ms)); return Number(ms) > 0 && Number.isFinite(d.getTime()) ? d.getUTCDate() + ' ' + MONTHS[d.getUTCMonth()] : '—'; };
  const daysOf = x => (x && x.activity && Array.isArray(x.activity.days) ? x.activity.days : null);
  function usedStrip(name, days, tone) {
    const b = K.el('div', 'sx-bars'), top = Math.max(1, ...days.map(d => Number(d.uses) || 0));
    b.style.height = '12px'; b.style.flex = '1'; b.style.minWidth = '0';
    let used = 0, seen = 0;
    for (const d of days) {
      const i = K.el('i'), n = Number(d.uses);
      if (d.used == null) { i.style.height = '0'; i.style.background = 'transparent'; i.style.borderBottom = '1px dashed var(--border)'; i.title = dayWords(d.start_ms) + ' · NOT OBSERVED'; i.dataset.day = 'gap'; }
      else if (d.used) { used++; seen++; i.style.height = Math.max(4, Math.round(((n || 1) / top) * 12)) + 'px'; i.style.background = 'var(--' + tone + ')'; i.title = dayWords(d.start_ms) + ' · USED' + (n > 1 ? ' ' + n + ' TIMES' : ''); i.dataset.day = 'used'; }
      else { seen++; i.style.height = '1px'; i.style.background = 'var(--text-hint)'; i.title = dayWords(d.start_ms) + ' · NOT USED'; i.dataset.day = 'quiet'; }
      b.append(i);
    }
    b.setAttribute('role', 'img'); b.setAttribute('aria-label', name + ' · USED ' + used + ' OF ' + seen + ' DAYS OBSERVED');
    const n = K.L(name, 'hint'); n.classList.add('el'); n.style.width = '120px'; n.style.flex = 'none';
    const r = K.row(n, b); r.style.minHeight = '14px'; r.dataset.device = name;
    return r;
  }
  function usedSection(list, names) {
    const withDays = list.filter(daysOf);
    if (!withDays.length) return null;
    const all = withDays.flatMap(daysOf), first = all.length ? Math.min(...all.map(d => Number(d.start_ms))) : null, since = Math.min(...withDays.map(x => Number(x.activity.since_ms) || Infinity));
    if (!all.some(d => d.used != null)) return K.sec('USED · LAST 14 D', K.kv('USED', 'NOT YET RECORDED · SINCE ' + dayWords(Number.isFinite(since) ? since : null), 'hint'));
    const span = Math.max(...withDays.map(x => daysOf(x).length)), late = Number.isFinite(since) && since > first;
    return K.sec('USED · LAST 14 D', ...withDays.map(x => usedStrip(names.get(x.address) || 'DEVICE', daysOf(x), x.this_install ? 'accent-primary' : x.primary ? 'accent-secondary' : 'text-warning')),
      K.tight(K.L(dayWords(first), 'hint'), K.sp(), K.L(span + ' DAYS' + (late ? ' · RECORDED SINCE ' + dayWords(since) : ''), 'hint'), K.sp(), K.L('TODAY', 'hint')));
  }
  const ADDRESS = /\bstructs1[0-9a-z]{8,}\b/;
  /* A chain act from the backend's own preview (mcp_chain_act_preview), signed in place through the ticket. The rows
     are the preview's, less what this screen says better itself (`drop`), with any address said by its device name. */
  async function chainAct(ctx, note, read, o) {
    fill(note, K.loading('CHECKING'));
    let p;
    try { p = await read(); } catch (e) { if (ctx.alive()) fill(note, K.alert(words(e), 'destructive')); return false; }
    if (!ctx.alive()) return false;
    fill(note);
    const name = v => { const m = ADDRESS.exec(String(v == null ? '' : v)); return m ? (o.names && o.names.get(m[0])) || 'ANOTHER DEVICE' : v; };
    const drop = new Set(['ADDRESS', 'DEVICE', 'NOW', 'AFTER', 'RIGHTS', 'ITS RIGHTS', ...(o.drop || [])]);
    const theirs = (Array.isArray(p.rows) ? p.rows : []).filter(r => r && !drop.has(String(r[0]).toUpperCase())).map(r => [String(r[0]).toUpperCase() === 'SEND ASSETS' ? 'TRANSFER ASSETS' : r[0], name(r[1]), r[2] || '']);
    const by = p.signs_as ? (p.signs_as.index === 0 ? thisMachine() : K.up(String(p.signs_as.words || p.signs_as.label || '')).replace(ADDRESS, 'ANOTHER DEVICE')) : null;
    const rows = [...(o.rows || []), ...theirs, by ? ['SIGNS AS', by] : null, ['COSTS', 'NO CHARGE · NO ALPHA']].filter(Boolean);
    if (p.ok !== true) { await Shell.ticket({ title: o.title || p.title, rows, refused: (p.problems || []).join(' · ') || 'REFUSED' }); return false; }
    const done = await Shell.ticket({ title: o.title || p.title, verb: o.verb || p.verb || 'SIGN', tone: p.tone === 'destructive' || o.tone === 'destructive' ? 'destructive' : 'primary', note: (p.warnings || [])[0],
      rows, sign: async () => { const r = await p.sign(); if (!r || r.ok !== true) throw Error((r && (r.error || r.reason)) || 'Not confirmed.'); if (o.signed) o.signed(r); return { message: o.done || 'SIGNED' }; } });
    if (done && ctx.alive()) (o.after || ctx.refresh)();
    return done;
  }

  function accounts(ctx) {
    if (ctx.rest[0] === 'devices') return devices(ctx);
    load(ctx, () => ctx.S.accountContext(), a => {
      if (!a || !a.player_id) return [K.empty('NO PLAYER SIGNED IN'), K.tight(K.link('OPEN THE GAME ACCOUNT', () => ctx.S.openAccount('account')))];
      const note = K.col();
      const open = section => async () => { fill(note, K.loading('OPENING')); try { await ctx.S.openAccount(section); if (ctx.alive()) fill(note, K.L('OPENED IN THE GAME WINDOW', 'primary')); } catch (e) { if (ctx.alive()) fill(note, K.alert(words(e), 'destructive')); } };
      /* You: the row opens your own page in place, on its IDENTITY tab (your name and portrait, and what plays as you). */
      const me = K.bxrow(K.pp(null, 32), K.col(K.L(K.up(a.name || 'PLAYER') + ' ' + a.player_id), guildLabel(ctx, a, 'NO GUILD', 'hint')), K.sp(), K.B('PLAYING', 'solid'));
      me.classList.add('sx-on'); me.style.minHeight = '40px'; me.tabIndex = 0; me.setAttribute('role', 'button'); me.setAttribute('aria-label', 'Open your identity');
      me.addEventListener('click', () => Shell.open(a.player_id, 'identity')); me.addEventListener('keydown', e => { if (e.key === 'Enter') Shell.open(a.player_id, 'identity'); });
      const reps = part(ctx, () => ctx.S.production(false), r => {
        const rows = r && Array.isArray(r.rows) ? r.rows.filter(x => x.role !== 'primary') : null;
        if (!rows) throw Error('Roster unavailable');
        const b = K.bxrow(K.ibox('member', 'accent-secondary', 32), K.col(K.L(K.num(rows.length) + ' REPLICANTS'), K.L('MADE FROM YOUR IDENTITY', 'hint')), K.sp(), K.link('ROSTER', '#armada/roster'));
        b.style.minHeight = '40px';
        return b;
      }, 'READING REPLICANTS');
      const guilds = part(ctx, () => ctx.S.guildConnections(), list => {
        if (!Array.isArray(list)) throw Error('Guild connections unavailable');
        return K.sec('GUILD CONNECTIONS · ' + list.length, ...(list.length ? list.map(g => {
          /* The row is the guild by name; its id is said once, on the right (IN USE for the one in use), and stays on the title. */
          const row = K.kv(K.up(g.name || g.guild_tag || g.guild_id), g.is_active ? 'IN USE' : g.name || g.guild_tag ? g.guild_id : '—', g.is_active ? 'primary' : '');
          if (g.name && g.guild_tag) row.firstChild.textContent += ' · ' + K.up(g.guild_tag);
          row.title = g.guild_id || '';
          return row;
        }) : [K.empty('NONE SAVED')]));
      }, 'READING GUILDS');
      const backup = K.btn('BACK UP NOW', 'primary', () => Shell.ticket({ title: 'Back up identity', verb: 'SAVE KEY FILE', rows: [['player', (a.name || '') + ' ' + a.player_id], ['saved to', 'DOWNLOADS'], ['holds', 'YOUR RECOVERY KEY', 'warning']],
        sign: async () => { await ctx.S.exportAccountKey(a.player_id); return { message: 'Saved to Downloads' }; } }));
      backup.style.alignSelf = 'stretch';
      /* THIS DEVICE: its name, whether it is the main one, what it may do. The address is copied, never shown.
         D2: and every device that plays as you, listed here (the main one marked, when each was last used); a row, or
         MANAGE DEVICES, opens the devices page where rights, REMOVE and MAKE MAIN are. */
      const DEVICE_ROWS = 4;
      const device = part(ctx, () => ctx.S.devices(), d => {
        const list = d && Array.isArray(d.addresses) ? d.addresses : null;
        if (!list) throw Error('Devices unavailable');
        const mine = list.find(x => x.this_install), perms = mine ? permsOf(mine) : null, names = deviceNames(list);
        const copy = async () => { try { await navigator.clipboard.writeText(mine.address); fill(note, K.L('COPIED', 'primary')); } catch (e) { fill(note, K.L('COULD NOT COPY', 'destructive')); } };
        const order = list.slice().sort((x, y) => (!!y.primary - !!x.primary) || (!!y.this_install - !!x.this_install));
        const row = x => {
          const n = K.L(names.get(x.address), x.this_install ? 'primary' : ''); n.classList.add('el');
          const r = K.el('a', 'bx sx-row'); r.href = '#settings/accounts/devices'; r.style.alignSelf = 'stretch'; r.dataset.device = names.get(x.address);
          r.setAttribute('aria-label', names.get(x.address) + (x.primary ? ', main device' : '') + ' · devices');
          K.add(r, [n, K.sp(), x.primary ? K.B('MAIN', 'solid') : lastUsed(x)]);
          return r;
        };
        const more = list.length - DEVICE_ROWS;
        return [K.sec('THIS DEVICE', K.kv('NAME', thisMachine()), K.kv('IS MAIN', mine ? (mine.primary ? 'YES' : 'NO') : '—', mine && mine.primary ? 'primary' : ''),
          K.kv('MAY', mine ? groupWords(perms) : 'NOT A DEVICE OF YOURS', mine ? '' : 'warning'), mine ? K.tight(K.link('COPY ITS ADDRESS', copy)) : null, note),
        K.sec('DEVICES · ' + list.length, ...order.slice(0, DEVICE_ROWS).map(row), more > 0 ? K.L('AND ' + more + ' MORE', 'hint') : null,
          K.tight(K.link('MANAGE DEVICES', '#settings/accounts/devices')))];
      }, 'READING DEVICES');
      return K.grid('minmax(0, 1fr) 250px', K.col(K.L('PLAYERS ON THIS DEVICE', 'hint'), me, reps, K.row(K.link('ADD A PLAYER', open('account')), K.sp(), K.link('ADD A DEVICE', '#settings/accounts/devices/add')), guilds),
        K.stack(K.sec('IDENTITY BACKUP', K.kv('COVERS', K.up(a.name || a.player_id)), backup), device));
    }, 'READING ACCOUNT');
  }

  /* Pairing a new device: the code is made here, the new device types it, and once it is waiting on the code this
     install approves it (AddressRegister, signed with the device's own consent). Kept across redraws of the screen. */
  const PAIR = { stage: 'idle' };
  const PAIR_EVERY_MS = 3000;
  /* inPlace (Z): drawn inside another page (your own player page's IDENTITY tab): no trail, no address of its own. */
  function devices(ctx, inPlace) {
    const sub = inPlace ? null : ctx.rest[1];
    if (sub === 'add') { try { history.replaceState(history.state, '', '#settings/accounts/devices'); } catch (e) { /* the screen still draws */ } if (PAIR.stage === 'idle' || PAIR.stage === 'failed') PAIR.stage = 'start'; }
    if (!inPlace) ctx.host.append(K.trail([{ label: 'ACCOUNTS', act: '#settings/accounts' }, { label: 'DEVICES' }], () => Shell.go('#settings/accounts')));
    let editing = null;
    load(ctx, () => Promise.all([ctx.S.devices(), soft(ctx.S.accountContext(), null)]), ([d, acct]) => {
      const list = d && Array.isArray(d.addresses) ? d.addresses : null;
      if (!list) throw Error('Devices unavailable');
      const names = deviceNames(list), note = K.col(), me = list.find(x => x.this_install), who = K.up((acct && acct.name) || d.player || 'YOU');
      const rightCell = (x, g) => {
        if (x.primary) { const b = K.B('ON', 'solid'); b.title = 'MAIN · LOCKED'; return b; }
        const on = holds(permsOf(x), g), part = !on && (permsOf(x) & g[2]) !== 0;
        const a = K.link('', () => one(x, g, !on));
        a.replaceChildren(on ? K.B('ON', 'solid') : part ? K.B('PART', 'warning') : K.B('OFF'));
        a.setAttribute('role', 'switch'); a.setAttribute('aria-checked', String(on)); a.setAttribute('aria-label', g[1] + ' · ' + names.get(x.address) + ' · ' + (on ? 'on' : 'off'));
        return a;
      };
      /* One right given or taken alone: its own ticket (PermissionGrantOnAddress / PermissionRevokeOnAddress). */
      const one = (x, g, give) => chainAct(ctx, note, () => (give ? ctx.S.addressGrantPreview(x.address, g[2]) : ctx.S.addressRevokeRightsPreview(x.address, g[2])), {
        names, title: give ? 'Give a device a right' : 'Take a right from a device', verb: give ? 'GIVE' : 'TAKE', tone: give ? 'primary' : 'destructive',
        rows: [['DEVICE', names.get(x.address)], [give ? 'GIVES' : 'TAKES', g[1], give ? 'warning' : 'destructive'], ['KEEPS', groupWords(give ? permsOf(x) : permsOf(x) & ~g[2])], ['AFTER', groupWords(give ? permsOf(x) | g[2] : permsOf(x) & ~g[2])]] });
      const remove = x => chainAct(ctx, note, () => ctx.S.addressRevokePreview(x.address), {
        names, title: 'Remove a device', verb: 'REMOVE', tone: 'destructive', drop: ['THE ADDRESS'],
        rows: [['REMOVE', names.get(x.address), 'destructive'], ['IT LOSES', 'EVERY RIGHT · NO LONGER PLAYS AS YOU', 'destructive'], ['ITS BALANCE', 'COMES TO YOUR VAULT']] });
      const makeMain = x => chainAct(ctx, note, () => ctx.S.primaryAddressPreview(x.address), {
        names, title: 'Make a device the main one', verb: 'MAKE MAIN', drop: ['FROM', 'TO'],
        rows: [['MAKE MAIN', names.get(x.address), 'warning'], ['IT GETS', 'EVERY RIGHT', 'warning'], [list.find(y => y.primary) ? names.get(list.find(y => y.primary).address) : 'THE MAIN DEVICE', 'STAYS · KEEPS ITS RIGHTS'], ['BALANCE AND INFUSIONS', 'MOVE INTO YOUR VAULT']] });
      const rows = list.map(x => {
        const n = K.L(names.get(x.address), x.this_install ? 'primary' : ''); n.classList.add('el');
        const doCell = x.primary ? K.tight(K.B('MAIN', 'solid'), K.L('EVERY RIGHT', 'hint'))
          : K.tight(K.link('EDIT', () => { editing = x.address; draw(); }), K.link('REMOVE', () => remove(x), 'destructive'), K.link('MAKE MAIN', () => makeMain(x)));
        return [n, lastUsed(x), ...GROUPS.map(g => rightCell(x, g)), doCell];
      });
      const body = K.col(), editor = K.col(), pairBox = K.col();
      function draw() {
        fill(body, K.table([['DEVICE', 22], ['LAST USED', 12], ['PLAYS · HASHES', 13], ['TRANSFER ASSETS', 13], ['MANAGE DEVICES', 13], ['', 27]], rows, { label: 'Devices that play as ' + who }));
        const x = list.find(y => y.address === editing);
        if (!x || x.primary) return void fill(editor);
        /* Several changes saved at once are one signature (PermissionSetOnAddress); one alone is a grant or a revoke. */
        const want = new Map(GROUPS.map(g => [g[0], holds(permsOf(x), g)])), count = K.L('', 'hint');
        const save = K.btn('SAVE', 'primary', () => {
          const changed = GROUPS.filter(g => want.get(g[0]) !== holds(permsOf(x), g));
          if (changed.length === 1) return one(x, changed[0], want.get(changed[0][0]));
          let next = permsOf(x);
          for (const g of changed) next = want.get(g[0]) ? next | g[2] : next & ~g[2];
          chainAct(ctx, note, () => ctx.S.addressSetRightsPreview(x.address, next), { names, title: "A device's rights", verb: 'SAVE ' + changed.length + ' CHANGES',
            rows: [['DEVICE', names.get(x.address)], ['CHANGES', changed.map(g => (want.get(g[0]) ? '+ ' : '− ') + g[1]).join(' · '), 'warning'], ['SIGNS', 'ITS RIGHTS SET IN ONE'], ['AFTER', groupWords(next)]] });
        }, true);
        const touch = () => { const n = GROUPS.filter(g => want.get(g[0]) !== holds(permsOf(x), g)).length; count.textContent = n ? n + (n === 1 ? ' CHANGE' : ' CHANGES') : ''; K.put(save, n > 1 ? 'SAVE ' + n + ' CHANGES' : 'SAVE'); K.disable(save, !n); };
        fill(editor, K.sec(names.get(x.address) + ' · RIGHTS', ...GROUPS.map(g => K.chk(g[1], want.get(g[0]), v => { want.set(g[0], v); touch(); })), K.row(K.link('CANCEL', () => { editing = null; draw(); }, 'hint'), count, K.sp(), save)));
        touch();
      }
      draw();
      pairing(ctx, pairBox, who);
      const others = list.filter(y => !y.this_install);
      const across = K.sec('ACROSS YOUR DEVICES', K.kv('MAY SEND YOUR ALPHA', String(list.filter(y => holds(permsOf(y), GROUPS[1])).length)), K.kv('MAY MANAGE DEVICES', String(list.filter(y => holds(permsOf(y), GROUPS[2])).length)),
        K.kv('PLAYS ONLY', String(list.filter(y => holds(permsOf(y), GROUPS[0]) && !holds(permsOf(y), GROUPS[1]) && !holds(permsOf(y), GROUPS[2])).length)));
      const acts = K.objActs([{ label: 'ADD A DEVICE', act: () => { if (PAIR.stage === 'idle' || PAIR.stage === 'failed') { PAIR.stage = 'start'; pairing(ctx, pairBox, who); } }, shut: PAIR.stage !== 'idle' && PAIR.stage !== 'failed' && PAIR.stage !== 'start' ? 'ONE AT A TIME' : null }]);
      if (acts) acts.lastChild.firstChild.append(K.sp(), K.L('SIGNS AS ' + thisMachine(), 'hint'));
      return [K.tight(K.L('DEVICES PLAY AS ' + who, 'hint'), K.sp(), K.L(list.length + (list.length === 1 ? ' DEVICE' : ' DEVICES') + (me ? '' : ' · NONE IS THIS ONE'), me ? 'hint' : 'warning')),
        body, editor, pairBox, note, K.grid('minmax(0, 1fr) 216px', K.col(others.length ? null : K.empty('NO OTHER DEVICE YET'), usedSection(list, names)), across), acts];
    }, 'READING DEVICES');
  }
  /* The pairing box, by stage: start → a code is made → waiting (read every few seconds) → found → approved or cancelled. */
  function pairing(ctx, box, who) {
    let timer = null;
    ctx.cleanup(() => clearTimeout(timer));
    const cancel = (label = 'CANCEL') => K.link(label, async () => {
      const code = PAIR.code, act = PAIR.activation_id;
      Object.assign(PAIR, { stage: 'idle', code: null, activation_id: null, device: null, error: null });
      paint();
      if (code) { try { await ctx.S.deviceCodeDeny(code, act); } catch (e) { /* the code runs out on its own */ } }
    }, 'hint');
    function paint() {
      clearTimeout(timer);
      if (!ctx.alive()) return;
      const s = PAIR.stage;
      if (s === 'idle') return void fill(box);
      if (s === 'start') {
        PAIR.stage = 'making'; fill(box, K.sec('ADD A DEVICE', K.loading('MAKING A CODE')));
        Promise.resolve().then(() => ctx.S.deviceCodeCreate()).then(r => {
          if (!r || !r.code || !r.activation_id) throw Error('The guild made no code');
          Object.assign(PAIR, { stage: 'waiting', code: String(r.code), activation_id: String(r.activation_id) });
          paint();
        }, e => { Object.assign(PAIR, { stage: 'failed', error: words(e) }); paint(); });
        return;
      }
      if (s === 'making') return;
      if (s === 'failed') return void fill(box, K.sec('ADD A DEVICE', K.alert(PAIR.error || 'NO CODE', 'destructive'), K.row(cancel('CLOSE'), K.sp(), K.link('TRY AGAIN', () => { PAIR.stage = 'start'; paint(); }))));
      if (s === 'waiting') {
        fill(box, K.sec('ADD A DEVICE', K.kv('CODE', K.D(PAIR.code)), K.loading('WAITING FOR THE DEVICE', { quiet: true }), K.row(cancel(), K.sp())));
        const code = PAIR.code;
        timer = setTimeout(async () => {
          try {
            const r = await ctx.S.devicePending(PAIR.code, PAIR.activation_id);
            if (!ctx.alive() || PAIR.code !== code || PAIR.stage !== 'waiting') return;
            if (r && r.waiting === false) Object.assign(PAIR, { stage: 'found', device: r, name: agentName(r.device && r.device.user_agent) || 'NEW DEVICE', manage: false, assets: false });
          } catch (e) { if (ctx.alive() && PAIR.code === code) Object.assign(PAIR, { stage: 'failed', error: words(e) }); }
          paint();
        }, Number(window.__SX_PAIR_MS__) > 0 ? Number(window.__SX_PAIR_MS__) : PAIR_EVERY_MS);
        return;
      }
      if (s === 'found') {
        const r = PAIR.device || {}, note = K.col();
        if (r.mine === false) return void fill(box, K.sec('ADD A DEVICE', K.kv('FOUND', K.up(PAIR.name)), K.alert('IT ASKS TO PLAY AS ANOTHER PLAYER', 'destructive'), K.row(cancel('DENY'), K.sp())));
        const nameField = K.input('Device name', 'NAME', PAIR.name, v => { PAIR.name = v.trim() || PAIR.name; });
        const approve = K.btn('APPROVE DEVICE', 'primary', () => chainAct(ctx, note, () => ctx.S.deviceApprovePreview(PAIR.code, PAIR.activation_id, PAIR.manage, PAIR.assets), {
          title: 'Add a device', verb: 'APPROVE DEVICE', names: new Map(r.address ? [[String(r.address), K.up(PAIR.name)]] : []), drop: ['PLAYER'],
          rows: [['DEVICE', K.up(PAIR.name)], ['PLAYS AS', who], ['PLAYS · HASHES', 'YES']],
          signed: () => { if (r.address) saveName(String(r.address), PAIR.name); Object.assign(PAIR, { stage: 'idle', code: null, activation_id: null, device: null }); }, done: 'DEVICE ADDED' }));
        const plays = K.chk('PLAYS · HASHES', true, () => {}); plays.querySelector('input').disabled = true;
        fill(box, K.sec('ADD A DEVICE', K.kv('FOUND', K.up(PAIR.name)), nameField, plays,
          K.chk('TRANSFER ASSETS', PAIR.assets, v => { PAIR.assets = v; }), K.chk('MANAGE DEVICES', PAIR.manage, v => { PAIR.manage = v; }),
          K.kv('ITS BALANCE', 'MOVES INTO YOUR VAULT'), K.kv('THE CODE', 'WORKS ONCE'), note, K.row(cancel(), K.sp(), approve)));
      }
    }
    paint();
  }

  /* Z: the devices screen, for a page that draws it in place. ctx: {host, S, alive(), cleanup(fn), refresh()}. */
  window.ConsoleSystem = Object.assign(window.ConsoleSystem || {}, { devices: ctx => devices(Object.assign({ rest: [] }, ctx), true) });

  Shell.register('settings', {
    title: 'System', about: 'Status, settings, sound, accounts',
    subs: [['status', 'STATUS'], ['settings', 'SETTINGS'], ['sound', 'SOUND'], ['accounts', 'ACCOUNTS']],
    owns: p => (LEGACY[p] ? LEGACY[p][0] : null),
    render(ctx) {
      const old = LEGACY[ctx.rest[0]];
      const view = old && old[0] === ctx.sub ? old[1] : ctx.rest[0] || '';
      if (ctx.sub === 'status') return ({ signing, agents }[view] || status)(ctx);
      /* The hash engine is set in Work; the old door still lands there. */
      if (ctx.sub === 'settings' && view === 'engine') { history.replaceState(history.state, '', '#cluster/engine'); return Shell.go('#cluster/engine'); }
      /* #settings/settings/text[/<size>]: where the menu and the portrait menu send "text size". A size named in
         the address is applied; the address then names Settings alone, so going back does not apply it twice. */
      if (ctx.sub === 'settings' && view === 'text') {
        const want = ctx.rest[1];
        if (want && Shell.textSizes.includes(want) && Shell.textSize() !== want) Shell.textSize(want);
        try { history.replaceState(history.state, '', '#settings/settings'); } catch (e) { /* the screen still draws */ }
      }
      if (ctx.sub === 'settings') return ({ routes, prices, windows: windowsView, automation, strip: stripView, menubar: menubarView }[view] || settings)(ctx);
      if (ctx.sub === 'sound') return soundView(ctx);
      return accounts(ctx);
    },
  });
})();
