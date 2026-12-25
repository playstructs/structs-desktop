/* Structs Desktop — System: is it all working, what was signed, who may sign, how it tells you things, and what the
 * galaxy is saying.
 *
 *   #settings/health                                    every part, the app's version, signatures an hour, what failed
 *   #settings/signed[/waiting|you|failed|agent|<order>] rooms/signed.js
 *   #settings/devices[/add]                             rooms/devices.js
 *   #settings/settings[/<section>]                      rooms/settings.js
 *   #settings/signals[/charts…]                         rooms/signals.js
 *
 * The root is `settings`, as it always was; every address of the first drawing still lands (`moved`).
 */
(function () {
  'use strict';
  const K = window.Kit, S = window.ConsoleServices, Shell = window.Shell, P = window.ConsoleParts, X = window.ConsoleEnergy, C = window.ConsoleGuild, F = window.SystemActs;
  const { chunk, scr, panel, door } = P, { n0, small, many, low, go, at, button, cut, num, clock, words } = X, el = K.el, up = K.up;
  const SUBS = [['health', 'HEALTH'], ['signed', 'SIGNED'], ['devices', 'DEVICES'], ['settings', 'SETTINGS'], ['signals', 'SIGNALS']];
  const HOUR = 3600000;

  /* The Cluster asks the chain about each contribution, and Comms its own server, so a first answer can take seconds: the
     other parts do not wait for either, and are read again when it comes. */
  function soon(q) { let late = false; q.then(v => { if (late && v) r.get('parts', true); }); return Promise.race([q, new Promise(ok => setTimeout(() => { late = true; ok(null); }, 500))]); }
  /* The clusters and the comms session are asked for with the parts: a part says how it stands, not only that it runs. */
  const r = P.reader({
    parts: [async () => { const [h, cl, cm] = await Promise.all([S.networkHealth(), soon(F.clusterRead({ S })), soon(F.soft(S.commsStatus(), null))]); const v = h && h.verdict; if (!v || !Array.isArray(v.parts)) throw Error('Status readings unavailable'); return { at: Date.now(), h, v, parts: F.withLinks(v.parts, cl, cm).filter(p => p.key !== 'build') /* The app has its own box */ }; }, 15000],
    past: [() => S.networkHealthHistory('24h'), 120000],
    day: [() => S.signedDay(), 30000],
    work: [() => S.operations(), 15000],
  });
  const val = n => r.data[n].v;
  const tone = p => (F.waiting(p) ? 'hint' : p.state === 'ok' ? null : p.state === 'stopped' ? 'destructive' : 'warning');

  /* ── The app: what is installed, what is out, and the way from one to the other ──────────────
     It outlives the screen: a download goes on while the player looks elsewhere. */
  const app = { v: null, err: null, at: 0, stage: '', pct: 0, why: '', ask: null, told: new Set() };
  const appSay = () => { for (const f of [...app.told]) f(); };
  const KEEP = 600000;
  function askApp(fresh) {
    if (app.ask || (!fresh && app.v && Date.now() - app.at < KEEP)) return app.ask;
    app.ask = F.within(Promise.all([S.updateInfo(), F.soft(Promise.resolve().then(() => S.updaterSupported()), false)])).then(([u, able]) => {
      if (!u || typeof u.current_version !== 'string') throw Error('Update readings unavailable');
      app.v = Object.assign({}, u, { able }); app.err = null; if (app.stage === 'fail') app.stage = '';
    }).catch(e => { app.err = e; }).then(() => { app.at = Date.now(); app.ask = null; appSay(); });
    appSay(); return app.ask;
  }
  async function getApp() {
    if (app.stage === 'get') return;
    Object.assign(app, { stage: 'get', pct: 0, why: '' }); appSay();
    let un = null;
    try {
      un = await window.__TAURI__.event.listen('structs://update-progress', e => { const p = num(e && e.payload); if (p !== null) { app.pct = Math.max(0, Math.min(100, p)); appSay(); } });
      await S.downloadUpdate(); app.stage = 'ready';
    } catch (e) { app.stage = 'fail'; app.why = String((e && e.message) || e); }
    finally { if (un) un(); } appSay();
  }
  const running = () => { const w = val('work'), n = num(w && w.counts && w.counts.running); return n || 0; };
  const restart = () => Shell.ticket({ title: 'Restart to update', verb: 'RESTART', rows: [['installed', app.v.current_version], ['ready', app.v.latest_version, 'primary'], running() ? ['proofs stopped', n0(running()), 'warning'] : null].filter(Boolean), sign: () => S.relaunch() });
  const MACHINE = { 'darwin-aarch64': 'Mac, Apple silicon', 'darwin-x86_64': 'Mac, Intel', 'windows-x86_64': 'Windows', 'linux-x86_64': 'Linux' };
  /* The one row Health, and Settings under The app, both draw. */
  function appRow() {
    const x = el('div', 'sy-app'), v = app.v, away = app.err && F.elsewhere(app.err), have = v ? v.current_version : val('parts') && val('parts').h.app_version;
    const page = v && v.url ? () => S.openUrl(v.url).catch(e => Shell.say && Shell.say(up(String((e && e.message) || e)))) : null;
    const ver = (n, sub, t, st) => words(P.figure(el('span', 'cm-big' + (t ? ' sui-text-' + t : '')), n || '—'), sub.nodeType ? sub : small(sub, st || 'hint'));
    x.append(ver(have, 'Installed' + (v && v.target ? ', ' + (MACHINE[v.target] || v.target) : '')));
    if (away) { x.append(K.sp(), small('Updates are in the desktop app', 'hint')); return x; }
    if (app.err && !v) { x.append(words(K.L('NOT CHECKED', 'warning'), cut(small(String(app.err.message || app.err), 'hint'))), K.sp(), button('TRY AGAIN', 'secondary', () => askApp(true))); return x; }
    if (!v) { x.append(K.sp(), small('Checking', 'hint')); return x; }
    const out = v.available || app.stage;
    if (!out && !v.publishing) { x.append(words(K.L('UP TO DATE', 'primary'), small(v.current_version + ' is the latest', 'hint'))); return x; }
    x.append(K.ic('chevron-right', 'sm', 'text-hint'));
    const n = running(), st = app.stage;
    const bar = () => { const b = el('span', 'sy-get'), t = el('span', 'fr-bar'), i = el('b'); i.style.width = Math.round(app.pct) + '%'; t.append(i); b.append(t, small(Math.round(app.pct) + '%')); return b; };
    x.append(st === 'get' ? ver(v.latest_version, bar(), 'warning') : st === 'ready' ? ver(v.latest_version, n ? 'Stops ' + many(n, 'proof') : 'Ready', 'primary', n ? 'warning' : 'primary') : st === 'fail' ? ver(v.latest_version, 'Stopped at ' + Math.round(app.pct) + '%: ' + app.why, 'destructive', 'destructive')
      : v.publishing && !v.available ? ver(v.latest_version, 'Not up for this machine yet', '', 'warning') : ver(v.latest_version, 'Out now', 'warning', 'warning'), K.sp());
    if (page) x.append(at(button(st === 'fail' ? 'RELEASE PAGE' : "WHAT'S NEW", 'secondary', page), 'page'));
    if (st === 'ready') x.append(at(button('RESTART', 'primary', restart), 'app'));
    else if (st === 'get') { const b = button('DOWNLOADING', 'secondary', () => {}); K.disable(b, true); x.append(b); }
    else if (v.available) x.append(at(v.able ? button(st === 'fail' ? 'TRY AGAIN' : 'UPDATE', 'primary', getApp) : button('GET IT', 'primary', page || (() => {})), 'app'));
    return x;
  }
  const appHead = () => {
    const end = el('span', 'sy-end'), again = at(K.link('CHECK AGAIN', () => askApp(true)), 'again');
    end.append(small(app.ask ? 'Checking' : app.at && !app.err ? 'Checked ' + clock(app.at) : '', 'hint')); if (!(app.err && F.elsewhere(app.err)) && app.stage !== 'get') end.append(again); return end;
  };
  /* Draw `paint` again whenever the app's own state moves, while this screen is open. */
  const followApp = (ctx, paint) => { const f = () => { if (ctx.alive()) paint(); }; app.told.add(f); ctx.cleanup(() => app.told.delete(f)); askApp(false); };

  /* ── Health ── */
  const ICON = { clock: 'planet', relay1: 'transfers', relay2: 'transfers', rules: 'okay', sensor: 'detected', snapshot: 'copy', signer: 'edit', link: 'key', work: 'computer', cluster: 'member', comms: 'phone', agent: 'tip', build: 'cmd-post' };
  const OPENS = { sensor: '#settings/signals', signer: '#settings/signed/waiting', work: '#cluster/gpu', cluster: '#cluster/cluster', comms: '#comms', agent: '#settings/settings/agents' };
  const says = p => { const w = (p.words || []).map(x => K.places.words(String(x))).join(', '); return (w ? low(w) : low(p.word || p.state)).replace(/\b([gc]pu)\b/gi, q => q.toUpperCase()).replace(/\b([kmgt])h\/s\b/gi, (q, u) => (u === 'k' ? u : u.toUpperCase()) + 'H/s')
    + (p.key === 'agent' && Number(p.at_ms) ? ' ' + clock(p.at_ms) : ''); };
  /* The day as the app saw itself: a cell every ten minutes, and nothing drawn where it was not running. */
  function dayStrip(v) {
    const x = el('div', 'sy-day'), V = (v && v.verdict) || []; x.setAttribute('role', 'img');
    const bad = V.filter(q => q && q !== 'ok').length, off = V.filter(q => !q).length;
    x.setAttribute('aria-label', 'Last 24 hours: ' + (bad ? 'trouble for ' + X.wait(bad * v.bin_ms / 1000) : 'no trouble') + (off ? ', not running for ' + X.wait(off * v.bin_ms / 1000) : ''));
    V.forEach((q, i) => { const c = el('i', q === 'ok' ? 'sy-ok' : q === 'degraded' ? 'sy-slow' : q ? 'sy-stop' : ''), t = v.bins[i], f = (v.faults || []).filter(z => z.t_ms >= t && z.t_ms < t + v.bin_ms); c.title = clock(t) + ', ' + (q === 'ok' ? 'all working' : q ? (f.length ? f.map(z => z.words).join(', ') : q) : 'not running'); x.append(c); });
    return x;
  }
  function health(ctx) {
    const root = el('div', 'cm ar eg gl sy'), left = chunk('sy-partsc'), right = chunk('eg-mainc', true), H = scr('sy-parts'), A = scr('sy-appbox'), G = scr('sy-hours'), T = scr('gl-list gl-grow');
    left.append(H); right.append(A, G, T); root.append(panel('ar-main', left, right)); ctx.host.append(root);
    const read = ['parts', 'past', 'day', 'work'];
    let testing = false, tested = null, log = null;
    ctx.refresh = () => { for (const n of read) r.get(n, true); };
    const test = async () => { if (testing) return; testing = true; paint(); await Promise.all(read.map(n => r.get(n, true))); testing = false; tested = r.data.parts.err ? null : Date.now(); if (ctx.alive()) paint(); };
    const save = async () => { if (log && log.busy) return; log = { busy: true }; paint(); try { const d = await S.exportLogBundle(); log = { ok: 'Saved' + (num(d && d.mb) === null ? '' : ', ' + d.mb + ' MB'), path: d && d.path }; } catch (e) { log = { bad: String((e && e.message) || e) }; } if (ctx.alive()) paint(); };
    function drawParts() {
      const d = val('parts');
      if (!d) return X.swap(H, C.missing(r, ['parts'], () => {}));
      const sick = d.parts.filter(p => p.state !== 'ok'), wait = d.parts.filter(F.waiting), ok = d.parts.length - sick.length - wait.length, stop = sick.some(p => p.state === 'stopped');
      const top = el('div', 'sy-top'), block = num(d.h.block_height);
      top.append(P.figure(el('span', 'cm-big' + (sick.length ? ' sui-text-' + (stop ? 'destructive' : 'warning') : '')), sick.length ? (stop ? many(sick.filter(p => p.state === 'stopped').length, 'PART') + ' STOPPED' : many(sick.length, 'PART') + ' BEHIND').toUpperCase() : wait.length ? 'STARTING' : 'ALL WORKING'),
        small(testing ? 'Reading every part' : ok + ' of ' + d.parts.length + ' working' + (wait.length ? ', ' + wait.length + ' starting' : '') + (block ? ', block ' + n0(block) : '') + (tested !== null ? ', read ' + clock(tested) : ''), 'hint'));
      if (val('past') && (val('past').verdict || []).length) { const ax = el('div', 'od-axis'); ax.append(small(clock(val('past').bins[0]), 'hint'), K.sp(), small('Now', 'hint')); top.append(dayStrip(val('past')), ax); }
      const grid = el('div', 'sy-grid jb-body');
      for (const p of d.parts) {
        const t = tone(p), h = OPENS[p.key], n = up(p.name), x = h ? door('sy-part', p.name + ', ' + says(p), go(h)) : el('div', 'sy-part'), w = words(cut(K.L(n)), cut(small(p.since_ms && p.state !== 'ok' ? says(p).replace(/^[^,]+/, z => z + ' for ' + K.ago(p.since_ms).toLowerCase()) : says(p), t || 'hint')));
        at(x, 'part ' + p.key); x.append(K.ic(ICON[p.key] || 'okay', 'md', t === 'hint' ? 'text-hint' : t === 'destructive' ? 'accent-destructive' : t ? 'text-warning' : 'accent-primary'), w); if (h) x.append(K.ic('chevron-right', 'sm', 'text-hint')); grid.append(x);
      }
      const f = el('div', 'od-foot'), b = at(button(testing ? 'READING' : 'READ AGAIN', 'secondary', test), 'test'), l = at(button(log && log.busy ? 'SAVING' : 'SAVE A LOG', 'secondary', save), 'log'); if (testing) K.disable(b, true); if (log && log.busy) K.disable(l, true);
      f.append(b, l); if (log && (log.ok || log.bad)) { const s = cut(small(log.ok || log.bad, log.ok ? 'primary' : 'destructive')); if (log.path) s.title = log.path; f.append(s); }
      X.swap(H, top, grid, f);
    }
    function drawApp() { X.swap(A, C.headline('THE APP', appHead()), appRow()); }
    function drawHours() {
      const d = val('day'); if (!d) return X.swap(G, C.headline('SIGNATURES AN HOUR'), C.missing(r, ['day'], () => {}));
      const sum = k => Array.from({ length: d.hours }, (_, i) => d.lanes.reduce((n, l) => n + l[k][i], 0)), ok = sum('ok'), no = sum('failed'), top = Math.max(1, ...ok.map((v, i) => v + no[i])), last = d.hours - 1;
      const row = el('div', 'sy-hrow'), figs = el('div', 'sy-figs'), b = el('div', 'od-bars sy-bars');
      const fig = (v, w, t) => { const x = el('span', 'od-fig'); x.append(P.figure(el('span', 'cm-big' + (t ? ' sui-text-' + t : '')), n0(v)), small(w, 'hint')); return x; };
      figs.append(fig(ok[last], 'Signed, last hour'), fig(no[last], 'Failed, last hour', no[last] ? 'warning' : ''));
      ok.forEach((v, i) => { const c = el('i'), g = el('b'), t = d.from_ms + i * HOUR; g.style.height = (v ? Math.max(2, v / top * 92) : 0) + '%'; if (!v) g.style.minHeight = '0'; c.append(g); if (no[i]) { const u = el('u'); u.style.height = Math.max(2, no[i] / top * 92) + '%'; c.append(u); } c.title = clock(t) + ' to ' + clock(t + HOUR) + ': ' + n0(v) + ' signed' + (no[i] ? ', ' + n0(no[i]) + ' failed' : ''); b.append(c); });
      const ch = el('div', 'sy-chart'), ax = el('div', 'od-axis'); ax.append(small(clock(d.from_ms), 'hint'), K.sp(), small('Now', 'hint')); ch.append(b, ax); row.append(figs, ch);
      /* An Order stops for the hour at its own limit: the ones nearest to it. */
      const near = Object.entries(d.limits || {}).map(([id, l]) => ({ id, name: (d.lanes.find(z => z.id === id) || {}).name || F.orderName(id), share: l.limit ? l.used / l.limit : 1, l })).filter(z => z.l.used > 0).sort((a, z) => z.share - a.share).slice(0, 3), lim = el('div', 'sy-lims');
      for (const z of near) { const x = at(door('sy-lim', z.name + ', ' + n0(z.l.used) + ' of ' + n0(z.l.limit) + ' an hour', go('#armada/orders/' + z.id)), 'lim ' + z.id), bar = el('span', 'fr-bar'), i = el('b', z.share >= 1 ? 'sy-full' : ''); i.style.width = Math.min(100, z.share * 100) + '%'; bar.append(i); x.append(small(z.name), bar, small(n0(z.l.used) + ' of ' + n0(z.l.limit), z.share >= 1 ? 'warning' : 'hint')); lim.append(x); }
      X.swap(G, C.headline('SIGNATURES AN HOUR', at(K.link('ALL SIGNED', '#settings/signed'), 'all')), row, near.length ? lim : null);
    }
    function drawFaults() {
      const d = val('day'), n = d ? d.faults.reduce((a, f) => a + f.n, 0) : 0, body = el('div', 'gl-body jb-body');
      if (!d) return X.swap(T, C.headline('FAILED, LAST 24 HOURS'), C.missing(r, ['day'], () => {}));
      for (const f of d.faults) { const x = at(door('sy-fault', f.what + ', ' + f.why + ', ' + many(f.n, 'time'), go('#settings/signed/failed/like/' + f.record_id)), 'fault ' + f.lane + f.action + f.why); x.append(words(cut(K.L(up(f.what))), cut(small(f.why, 'warning'))), small(f.name, 'hint'), P.figure(el('span', 'fr-n'), n0(f.n)), small(clock(f.last_ms), 'hint')); body.append(x); }
      if (!d.faults.length) body.append(K.empty('NOTHING FAILED'));
      X.swap(T, C.headline('FAILED, LAST 24 HOURS', n ? at(K.link(n0(n) + ' IN ALL', '#settings/signed/failed'), 'failed') : null), body);
    }
    const paint = () => { drawParts(); drawApp(); drawHours(); drawFaults(); };
    followApp(ctx, () => drawApp()); r.follow(ctx, read, paint);
  }

  /* ── Where every address of the first drawing went ── */
  const OLD = { charts: 'signals', status: 'health', sound: 'settings', accounts: 'devices', interface: 'settings', layouts: 'settings', engine: 'settings', prices: 'settings', 'desktop-alerts': 'settings', automation: 'settings', access: 'settings' };
  const SECTION = { routes: 'alerts', 'desktop-alerts': 'alerts', windows: 'windows', layouts: 'windows', automation: 'switches', text: 'screen', strip: 'game', interface: 'alerts', access: 'agents' };
  function moved(p) {
    const [a, b, ...rest] = p, q = v => ['settings', ...v.filter(Boolean)].join('/');
    if (!a) return q(['health']);
    if (a === 'status') return b === 'signing' ? q(['signed']) : b === 'agents' ? q(['settings', 'agents']) : q(['health']);
    if (a === 'charts') return q(['signals', 'charts', b, ...rest]);
    if (a === 'sound') return q(['settings', 'sound', b, ...rest]);
    if (a === 'accounts') return q(['devices', b === 'devices' ? rest[0] : null]);
    if (a === 'engine' || (a === 'settings' && b === 'engine')) return 'cluster/gpu';
    if (a !== 'settings' && OLD[a]) return q(['settings', SECTION[a] || a, b, ...rest]);
    if (a === 'settings' && SECTION[b]) return q(['settings', SECTION[b], ...rest]);
    return null;
  }
  function render(ctx) {
    /* `ctx.sub` is already one of ours: the address says what was asked for. */
    const p = location.hash.replace(/^#/, '').split('/').slice(1), to = p[0] && p[0][0] !== '@' ? moved(p) : null;
    if (to) { try { history.replaceState(history.state, '', '#' + to); } catch (e) { /* the screen still draws */ } if (to.startsWith('cluster/')) return Shell.go('#' + to); ctx.sub = to.split('/')[1]; ctx.rest = to.split('/').slice(2); }
    (window.ConsoleSystem.views[ctx.sub] || health)(ctx, ctx.rest);
  }
  window.ConsoleSystem = Object.assign(window.ConsoleSystem || {}, { r, app: { row: appRow, head: appHead, follow: followApp, state: app }, moved, clock, views: Object.assign((window.ConsoleSystem || {}).views || {}, { health }) });
  Shell.register('settings', { title: 'System', about: 'Health, signatures, devices, settings, signals', bare: true, subs: SUBS, owns: p => OLD[p] || null, render });
})();
