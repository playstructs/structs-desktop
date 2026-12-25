/* Structs Desktop — System's forms: the parts' own words, the strip over the game, the menu bar, window layouts, the
 * price book, the switches no Order owns, the sound studio, and the devices that play as you.
 *
 * window.SystemActs. Each form draws into the box it is given (ctx.host); the rooms around them are rooms/system.js,
 * signed.js, devices.js, settings.js and signals.js.
 */
(function () {
  'use strict';
  const K = window.Kit, Shell = window.Shell;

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
  const head = (backText, backTo, title, ...rest) => K.row(K.back(backText, backTo), K.L(title), K.sp(), ...rest);
  const flush = s => { s.classList.add('sx-flush'); return s; };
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

  /* ── The parts, in words ── */
  /* A part is named by the backend (status.rs). A build that still says "Command build" is read as BUILD: this
     window is the Console. */
  /* A part that has not read anything yet ("no block yet", "no frame yet", "connecting") is WAITING, never OK. */
  const waiting = p => p.state === 'ok' && p.key !== 'agent' /* no agent need ever call */ && (p.words || []).some(w => /^no \S+(?: \S+)? yet$|^connecting$/i.test(String(w).trim()));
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




  /* The sub-screens of Settings, each a row with what it holds now. A state that cannot be read says NOT READ and
     the row still opens its screen (which says why); one that lives in the desktop window says so and is no link. */
  const OWNED = { auto_rebuild_losses: 'rebuild_losses', watchdog_remediate: 'damage_control' };


  /* The kit as these forms use it: a heading in a band, and everything that is not a name, a figure or a control in the
     small face, as the rest of System is set. */
  const FORM = Object.assign({}, K, {
    L: (t, tone) => { const X = window.ConsoleEnergy; return X.small(X.low(K.up(String(t == null ? '' : t))), tone === 'accent' ? 'accent' : tone); },
    B: (t, tone) => { const X = window.ConsoleEnergy; return X.small(X.low(K.up(String(t))), tone === 'solid' || !tone ? 'primary' : tone); },
    kv: (k, v) => { const X = window.ConsoleEnergy, r = K.el('div', 'ln'); r.append(X.small(X.low(k), 'hint'), K.sp(), v && v.nodeType ? v : X.small(X.low(K.up(String(v))))); return r; },
    sec: (t, ...kids) => { const s = K.el('div', 'sy-sec'), b = K.col(...kids.flat().filter(Boolean)); b.classList.add('sy-secb'); s.append(window.ConsoleGuild.headline(K.up(t)), b); return s; },
  });
  /* Where an address leads, in words: its room, then its screen when that has a name of its own. */
  const ROOM = { now: 'Command', command: 'Command', armada: 'Armada', war: 'War', energy: 'Energy', guild: 'Guild', cluster: 'Work', lab: 'Intel', settings: 'System', you: 'You', comms: 'Messages', messages: 'Messages', map: 'Map', simulator: 'Simulator', sim: 'Simulator' };
  const shows = q => { const [a, b] = String(q || 'now').replace(/^#/, '').split('/'), low = t => window.ConsoleEnergy.low(K.up(t)); return (ROOM[a] || low(a)) + (b && b !== a && !/\d/.test(b) ? ', ' + b.replace(/[-_]/g, ' ') : ''); };
  /* The price book. An item with an Alpha price is a row; the ones with none are one row that opens. */
  function prices(ctx) {
    const K = FORM;
    let on = null, open = false;
    load(ctx, () => ctx.S.priceBook(), d => {
      if (!d || !Array.isArray(d.rows)) throw Error('Price book unavailable');
      if (!d.rows.length) return K.empty('NO PRICES YET');
      /* A price in the list is a reading; beside the field that sets it, exact. */
      const alpha = (r, t, exact) => (r.alpha == null ? K.L('—', t) : K.alpha(Number(r.alpha), t, exact ? { exact: true } : null));
      const from = r => K.up(String(r.source || '—').split(' · ')[0]);
      const settable = r => /^struct:\d+$/.test(r.item);
      const priced = d.rows.filter(r => r.alpha != null), bare = d.rows.filter(r => r.alpha == null);
      const noPrice = () => K.L('NO ALPHA PRICE', 'hint');
      const body = K.col(), edit = K.col();
      function pick(r) {
        on = r.item;
        draw();
        if (!settable(r)) { fill(edit, K.sec(K.up(r.name), K.kv('PRICE', alpha(r, null, true)), K.kv('FROM', from(r)), K.kv('SET BY', 'THE GAME'))); return; }
        const field = K.input('Alpha for ' + r.name, 'ALPHA', r.alpha == null ? '' : String(r.alpha)), note = K.col();
        const write = async (value, link) => {
          if (link.hasAttribute('aria-disabled')) return;
          if (value !== null && (!Number.isFinite(value) || value < 0)) { fill(note, K.alert('ENTER ZERO ALPHA OR MORE', 'warning')); return; }
          link.setAttribute('aria-disabled', 'true'); fill(note, K.loading('SAVING'));
          try { await ctx.S.savePrice(r, value, ctx.alive); if (ctx.alive()) ctx.refresh(); }
          catch (e) { if (ctx.alive()) { link.removeAttribute('aria-disabled'); fill(note, K.alert(words(e), 'destructive')); } }
        };
        const save = K.link('SAVE', () => write(field.field.value.trim() === '' ? NaN : Number(field.field.value), save)), clear = K.link('CLEAR', () => write(null, clear), 'destructive');
        fill(edit, K.sec(K.up(r.name), K.kv('NOW', r.alpha == null ? K.L('NO PRICE', 'hint') : alpha(r, null, true)), r.alpha == null ? null : K.kv('FROM', from(r)), field, K.row(r.alpha == null ? null : clear, K.sp(), save), note));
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

  /* Building the strip over the game. Saved on this device, off until switched on. */
  function stripView(ctx) {
    const K = FORM;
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
      fill(host, K.row(K.L('SHOWN OVER THE GAME'), K.sp(), K.B(v.on ? 'ON' : 'OFF', v.on ? 'solid' : 'warning')),
        K.grid('minmax(0, 1fr) 210px', left, K.stack(general, one, items.length ? K.tight(over) : null)));
    }
    draw();
  }

  /* Building the menu-bar menu. Saved by the app (it draws the menu with no window open): each change is
     written, then read back. */
  function menubarView(ctx) {
    const K = FORM;
    load(ctx, () => Promise.all([ctx.S.trayCatalogue(), ctx.S.traySettings()]), ([list, v]) => {
      const READINGS = [], seen = new Set();
      for (const c of list) {
        if (!c || typeof c.id !== 'string' || !/^[a-z][a-z0-9_]{0,31}$/.test(c.id) || typeof c.label !== 'string' || !c.label.trim() || seen.has(c.id)) continue;
        seen.add(c.id);
        READINGS.push({ id: c.id, label: K.up(c.label).slice(0, 24), shows: typeof c.shows === 'string' ? c.shows : '', menu: c.menu !== false,
          opens: typeof c.route === 'string' && c.route ? shows(c.route) : c.room || '—' });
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
    const K = FORM;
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
        const table = rows.length ? K.table([['WHEN', 40], ['FILE', 32], ['VOL', 10], ['', 9], ['', 9]], rows, { onRow: i => ctx.go('#settings/settings/sound/cue/' + encodeURIComponent(shown[i])) }) : null;
        if (table) { table.firstChild.style.tableLayout = 'fixed'; for (const td of table.querySelectorAll('tbody th, tbody td:nth-child(2)')) { td.style.whiteSpace = 'normal'; td.style.height = 'auto'; } }
        fill(left, K.row(window.ConsoleGuild.seg([cat ? ['all', 'ALL ' + total] : null, ['set', 'SET BY YOU ' + set.length]].filter(Boolean), all && cat ? 'all' : 'set', id => { all = id === 'all'; page = 0; draw(); }, 'cues '), K.sp(), K.L((q ? ids.length + ' FOUND · ' : '') + (ids.length ? (page * per + 1) + '–' + (page * per + shown.length) + ' OF ' + ids.length : '0'), 'hint')),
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
      return K.grid('210px minmax(0, 1fr)', right, left);
    }, 'READING SOUND');
  }
  function cueView(ctx, id) {
    const K = FORM;
    const d = describe(id);
    ctx.host.append(head('SOUND', '#settings/settings/sound', K.up(d.label)));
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
  const GROUPS = [['plays', 'PLAYS AND HASHES', BIT.play | BIT.hash], ['assets', 'MOVES YOUR ASSETS', BIT.transfer | BIT.infuse | BIT.migrate | BIT.defuse], ['manage', 'MANAGES DEVICES', BIT.admin | BIT.update | BIT.del]];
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


  /* Pairing a new device: the code is made here, the new device types it, and once it is waiting on the code this
     install approves it (AddressRegister, signed with the device's own consent). Kept across redraws of the screen. */
  const PAIR = { stage: 'idle' };
  const PAIR_EVERY_MS = 3000;
  /* What can be done to one device, each through its own ticket. */
  function deviceActs(ctx, note, list, names, after) {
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
    /* Several rights changed at once are one signature (PermissionSetOnAddress); one alone is a grant or a revoke. */
    const many = (x, want) => {
      const changed = GROUPS.filter(g => want.get(g[0]) !== holds(permsOf(x), g));
      if (changed.length === 1) return one(x, changed[0], want.get(changed[0][0]));
      let next = permsOf(x);
      for (const g of changed) next = want.get(g[0]) ? next | g[2] : next & ~g[2];
      return chainAct(ctx, note, () => ctx.S.addressSetRightsPreview(x.address, next), { names, after, title: "A device's rights", verb: 'SAVE ' + changed.length + ' CHANGES',
        rows: [['DEVICE', names.get(x.address)], ['CHANGES', changed.map(g => (want.get(g[0]) ? '+ ' : '− ') + g[1]).join(' · '), 'warning'], ['AFTER', groupWords(next)]] });
    };
    return { one, remove, makeMain, many };
  }
  /* The table drawn inside another page: your own player page's IDENTITY tab. */
  function devices(ctx) {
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
      const { one, remove, makeMain, many } = deviceActs(ctx, note, list, names);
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
        const want = new Map(GROUPS.map(g => [g[0], holds(permsOf(x), g)])), count = K.L('', 'hint');
        const save = K.btn('SAVE', 'primary', () => many(x, want), true);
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
    const K = FORM;
    /* A code waits for minutes. It is a line of its own, not a loading line: the window covers a screen that is still loading. */
    const wait = t => { const n = K.tight(K.ic('in-progress', 'sm', 'text-hint'), K.L(t, 'hint')); n.setAttribute('role', 'status'); return n; };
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
        PAIR.stage = 'making'; fill(box, K.sec('ADD A DEVICE', wait('MAKING A CODE')));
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
        fill(box, K.sec('ADD A DEVICE', K.kv('CODE', K.D(PAIR.code)), wait('WAITING FOR THE DEVICE'), K.row(cancel(), K.sp())));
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
          rows: [['DEVICE', K.up(PAIR.name)], ['PLAYS AS', who], ['PLAYS AND HASHES', 'YES']],
          signed: () => { if (r.address) saveName(String(r.address), PAIR.name); Object.assign(PAIR, { stage: 'idle', code: null, activation_id: null, device: null }); }, done: 'DEVICE ADDED' }));
        const plays = K.chk('PLAYS AND HASHES', true, () => {}); plays.querySelector('input').disabled = true;
        fill(box, K.sec('ADD A DEVICE', K.kv('FOUND', K.up(PAIR.name)), nameField, plays,
          K.chk('MOVES YOUR ASSETS', PAIR.assets, v => { PAIR.assets = v; }), K.chk('MANAGES DEVICES', PAIR.manage, v => { PAIR.manage = v; }),
          K.kv('ITS BALANCE', 'MOVES INTO YOUR VAULT'), K.kv('THE CODE', 'WORKS ONCE'), note, K.row(cancel(), K.sp(), approve)));
      }
    }
    paint();
  }

  const orderName = id => { const A = window.ConsoleArmadaRoom; return (A && A.NAME && A.NAME[id]) || low1(String(id).replace(/_/g, ' ')); };
  const low1 = t => t ? t[0].toUpperCase() + t.slice(1) : t;
  /* A refusal as the ledger has it, whole; and in the few words its row carries. */
  const long = t => low1(String(t || '').replace(/^\/\S+ did NOT land: /, '').replace(/failed to execute message; message index: \d+: /, '').trim());
  const why = x => long(x.translated || x.raw_error) || 'Failed';
  window.SystemActs = { shows, clusterRead, soft, within, elsewhere, waiting, withLinks, orderName, long, why, boardLinks, sw, words, HudStrip, OWNED, prices, strip: stripView, menubar: menubarView, sound: soundView, cue: cueView, describe,
    device: { GROUPS, BIT, ALL_RIGHTS, permsOf, holds, groupWords, names: deviceNames, lastUsed, daysOf, usedStrip, dayWords, chainAct, acts: deviceActs, pairing, PAIR, thisMachine, guildLabel } };
  /* The devices table, for a page that draws it in place (your own page's IDENTITY). ctx: {host, S, alive(), cleanup(fn), refresh()}. */
  window.ConsoleSystem = Object.assign(window.ConsoleSystem || {}, { devices: ctx => devices(Object.assign({ rest: [] }, ctx)) });
})();
