/* Structs Desktop — System ▸ Settings: how the app tells you things, how it looks, what sits outside its window, and
 * who else may use it.
 *
 *   #settings/settings[/alerts|sound[/cue/<id>]|screen|game|menubar|windows|prices|switches|agents|app]
 */
(function () {
  'use strict';
  const K = window.Kit, S = window.ConsoleServices, Shell = window.Shell, P = window.ConsoleParts, X = window.ConsoleEnergy, C = window.ConsoleGuild, F = window.SystemActs, Y = window.ConsoleSystem;
  const { scr, chunk, panel, door } = P, { n0, small, many, low, at, button, cut, num, clock, words, err } = X, el = K.el, up = K.up;
  const LIST = [['alerts', 'ALERTS', 'alert'], ['sound', 'SOUND', 'signal-jam'], ['screen', 'SCREEN', 'computer'], ['game', 'OVER THE GAME', 'planet'], ['menubar', 'MENU BAR', 'menu'], ['windows', 'WINDOWS', 'copy'], ['prices', 'PRICES', 'transfers'], ['switches', 'SWITCHES', 'settings'], ['agents', 'AGENTS', 'tip'], ['app', 'THE APP', 'cmd-post']];
  const SIZE = { small: 'SMALL', medium: 'MEDIUM', large: 'LARGE', xlarge: 'PROJECTOR' };
  const r = P.reader({
    routes: [async () => { const v = await S.notificationRoutes(); if (!v || !Array.isArray(v.rows)) throw Error('Event routes unavailable'); return v; }, 60000],
    desk: [() => S.desktopAlerts(), 60000],
    told: [() => S.told(24), 30000],
    sound: [() => S.soundConfig(), 60000],
    tray: [() => S.traySettings(), 60000],
    agent: [() => S.agentAccess(), 60000],
    windows: [() => S.desktopLayouts(), 60000],
    switches: [() => S.automationPolicies(), 60000],
    orders: [() => S.orders(), 60000],
    own: [() => S.protection(), 60000],
  });
  const v = n => r.data[n].v;
  const box = (label, on, act, off) => { const i = el('input', 'sui-checkbox'); i.type = 'checkbox'; i.checked = !!on; i.disabled = !!off; i.setAttribute('aria-label', label); i.addEventListener('change', () => act(i.checked, i)); const w = el('span', 'sui-checkbox-container'); w.append(i, el('span', 'sui-checkbox-display')); return w; };
  /* One line of a page: what it is, how it stands, its switch or its button at the end. */
  const line = (t, d, end, tone) => { const x = el('div', 'sy-set'), w = words(K.L(up(t)), d ? small(d, tone || 'hint') : null); x.append(w, K.sp(), ...[].concat(end || [])); return x; };
  const sizeName = s => SIZE[s] || up(s);

  function state(id) {
    if (id === 'alerts') { const d = v('desk'), q = v('told'); if (!d) return ''; if (!d.enabled) return ['Off', 'warning']; if (d.permission === false) return ['Blocked by the system', 'warning']; return q ? n0(q.rows.filter(z => z.reached.length).length) + ' told today' : 'On'; }
    if (id === 'sound') { const c = v('sound'); return c ? (c.muted ? ['Muted', 'warning'] : Math.round((c.master_volume == null ? 1 : c.master_volume) * 100) + '%') : ''; }
    if (id === 'screen') return low(sizeName(Shell.textSize())) + ' text';
    if (id === 'game') { const h = F.HudStrip.read(); return h.on ? many(h.items.length, 'reading') : 'Off'; }
    if (id === 'menubar') { const t = v('tray'); return t ? many((t.items || []).length, 'reading') : ''; }
    if (id === 'windows') { const l = v('windows'); return l && Array.isArray(l.layouts) ? many(l.layouts.length, 'layout') : ''; }
    if (id === 'switches') { const p = v('switches'); if (!p) return ''; const N = Object.keys(p).filter(n => !F.OWNED[n]); return n0(N.filter(n => p[n].enabled === true).length) + ' of ' + n0(N.length) + ' on'; }
    if (id === 'agents') { const a = v('agent'); return a ? (a.enabled ? 'May play' : 'Off') : ''; }
    if (id === 'app') { const a = Y.app.state; return a.stage === 'ready' ? ['Restart to update', 'warning'] : a.v && a.v.available ? [a.v.latest_version + ' is out', 'warning'] : a.v ? a.v.current_version : ''; }
    return '';
  }

  function settings(ctx, rest) {
    let on = LIST.some(z => z[0] === rest[0]) ? rest[0] : 'alerts';
    const root = el('div', 'cm ar eg gl sy'), left = chunk('sy-menu'), main = chunk('eg-mainc', true), L = scr('gl-list'), M = scr('gl-list'); left.append(L); main.append(M); root.append(panel('ar-main', left, main)); ctx.host.append(root);
    ctx.refresh = () => { for (const n of READS) r.get(n, true); show(true); };
    const READS = ['routes', 'desk', 'told', 'sound', 'tray', 'agent', 'windows', 'switches', 'orders', 'own'];
    let note = null, drawn = null, known = false;
    function drawList() {
      const body = el('div', 'gl-body jb-body');
      for (const [id, t, ic] of LIST) { const s = [].concat(state(id)), a = at(door('sy-dev' + (id === on ? ' wr-on' : ''), t + (s[0] ? ', ' + s[0] : ''), () => { on = id; note = null; rest = []; try { history.replaceState(history.state, '', '#settings/settings/' + id); } catch (e) { /* the page still draws */ } drawList(); show(true); }), 'set ' + id); a.setAttribute('aria-pressed', String(id === on)); a.append(K.ic(ic, 'md', id === on ? 'accent-primary' : 'text-hint'), words(K.L(t), s[0] ? cut(small(s[0], s[1] || 'hint')) : null)); body.append(a); }
      X.swap(L, body);
    }
    const head = end => C.headline(LIST.find(z => z[0] === on)[1], end);
    const said = () => (note ? (n => { n.classList.add('sy-pad'); return n; })(K.whole(note[0], note[1])) : null);
    /* A form of the acts file, on this page. */
    const form = draw => { const b = el('div', 'gl-body jb-body sy-form'), q = el('div'); b.append(q); M.replaceChildren(head(), b); const c = Object.assign({}, ctx, { host: q, rest: ctx.rest.slice(1), refresh: () => { form(draw); for (const n of ['sound', 'tray', 'windows']) r.get(n, true); } }); q.classList.add('ga-in'); draw(c); };

    /* ── Alerts ── */
    const TO = [['os', 'Desktop'], ['alert', 'In the app'], ['needs', 'Needs you'], ['feed', 'Feed'], ['hud', 'Over the game']];
    let part = 'how';
    function alerts() {
      const d = v('routes'), k = v('desk'), away = [r.data.routes.err, r.data.desk.err].find(e => e && F.elsewhere(e));
      if (!d) return X.swap(M, head(), away ? K.empty('IN THE DESKTOP APP') : C.missing(r, ['routes'], () => {}));
      const cues = new Map((d.cues || []).map(c => [c.id, c.label])), told = v('told'), count = id => (told ? told.rows.filter(q => q.row === id).length : 0), body = el('div', 'gl-body jb-body sy-al'), top = C.seg([['how', 'HOW YOU HEAR'], ['day', 'THE LAST DAY']], part, id => { part = id; alerts(); }, 'part');
      const save = async (i, fn) => { i.disabled = true; note = null; try { await fn(); } catch (e) { note = [err(e), 'destructive']; } if (!ctx.alive()) return; await Promise.all([r.get('routes', true), r.get('desk', true)]); };
      if (k && part === 'how') body.append(line('Tell me on the desktop', d.permission === false || k.permission === false ? 'The system does not allow alerts from this app' : k.enabled ? null : 'Nothing reaches the desktop', box('Desktop alerts', k.enabled, (to, i) => save(i, () => S.saveDesktopAlerts(k, { enabled: to }, ctx.alive))), 'warning'));
      const s = said(); if (s) body.append(s);
      if (part === 'how') {
      const cols = TO.filter(([q]) => d.rows.some(x => x.dests && x.dests[q] && x.dests[q].allowed !== false)), hd = el('div', 'sy-er sy-eh'); hd.append(small('', 'hint'), small('Last day', 'hint'), ...cols.map(([, w]) => small(w, 'hint')), small('Sound', 'hint')); body.append(hd);
      for (const g of d.groups && d.groups.length ? d.groups : [...new Set(d.rows.map(x => x.group))]) {
        const mine = d.rows.filter(x => x.group === g); if (!mine.length) continue;
        body.append(C.headline(up(g), (n => (n ? n0(n) + ' in the last day' : null))(mine.reduce((a, x) => a + count(x.row), 0))));
        for (const x of mine) {
          const e = el('div', 'sy-er'), n = count(x.row), muted = Number(x.mute_until_ms) > Date.now(); e.dataset.row = x.row;
          e.append(cut(small(x.label)), small(n ? n0(n) : '—', n ? '' : 'hint'));
          for (const [q, w] of cols) { const c = x.dests && x.dests[q]; e.append(!c || c.allowed === false ? small('—', 'hint') : box(x.label + ', ' + w + (c.locked ? ', always' : ''), c.on, (to, i) => save(i, () => S.saveNotificationEdits(x.row, { [q]: { before: c.on, after: to } })), c.locked || (q === 'os' && k && !k.enabled))); }
          e.append(muted ? small('Muted', 'warning') : x.cue ? cut(at(K.link(up(cues.get(x.cue) || x.cue), '#settings/settings/sound/cue/' + encodeURIComponent(x.cue)), 'cue ' + x.row)) : small('—', 'hint')); body.append(e);
        }
      }
      }
      const T = told && told.rows, day = [], got = T ? T.filter(q => q.reached.length).length : 0;
      if (part === 'day' && told) {
        if (!T.length) day.push((n => { n.classList.add('sy-pad'); return n; })(small(told.kept_since_ms ? 'Nothing happened that you asked about' : 'Nothing kept yet', 'hint')));
        for (const q of T.slice(0, 60)) { const o = q.target && /^(\d+-\d+|#)/.test(q.target) ? q.target : null, x = o ? door('sy-told', q.label + ', ' + clock(q.t_ms), () => (o[0] === '#' ? Shell.go(o) : Shell.open(o))) : el('div', 'sy-told'); x.append(small(clock(q.t_ms), 'hint'), cut(small(q.label, q.reached.length ? '' : 'hint')), cut(small(K.places.words(q.words || ''), 'hint')), cut(small(q.reached.length ? q.reached.map(z => (TO.find(t => t[0] === z) || [0, 'Sound'])[1]).join(', ') : 'Not told', q.reached.length ? 'primary' : 'warning'))); day.push(x); }
      } else if (part === 'day') day.push((n => { n.classList.add('sy-pad'); return n; })(small(r.data.told.err ? 'Not read: ' + r.data.told.err : 'Reading', 'hint')));
      body.append(...day); const bar = el('div', 'sui-screen-info fr-hd'); bar.append(top, K.sp(), small(part === 'how' ? many(d.rows.length, 'event') : T && T.length ? n0(got) + ' of ' + n0(T.length) + ' told' : '', 'hint')); X.swap(M, bar, body);
    }
    /* ── Screen ── */
    function screen() {
      const body = el('div', 'gl-body jb-body'), row = el('div', 'sy-sizes'), now = Shell.textSize(), at_ = { small: .75, medium: 1, large: 1.25, xlarge: 1.5 };
      for (const s of Shell.textSizes) { const x = at(door('sy-size' + (s === now ? ' wr-on' : ''), sizeName(s) + ' text', () => { Shell.textSize(s); if (ctx.alive()) { drawList(); screen(); } }), 'size ' + s); x.setAttribute('aria-pressed', String(s === now)); const n = el('span', 'sy-aa', '312'); n.style.transform = 'scale(' + (at_[s] || 1) + ')'; x.append(K.L(sizeName(s), s === now ? 'primary' : 'hint'), n); row.append(x); }
      body.append(row); X.swap(M, head('Text size'), body);
    }
    /* ── Agents: who may, from where, what they did ── */
    function agents() {
      known = !!v('agent') || !!r.data.agent.err; const body = el('div', 'gl-body jb-body'), a = v('agent'), away = r.data.agent.err && F.elsewhere(r.data.agent.err);
      if (away) return X.swap(M, head(), K.empty('IN THE DESKTOP APP')); if (!a) return X.swap(M, head(), C.missing(r, ['agent'], () => {}));
      const H = Y.r.data.parts, h = H.v && H.v.h; if (!h && !H.err) Y.r.get('parts').then(() => { if (ctx.alive() && on === 'agents') show(true); });
      const call = h && h.agent && num(h.agent.last_call_ms), web = el('div'), links = el('div', 'sy-pad'), tasks = el('div'), did = el('div');
      body.append(line('Let agents play', a.enabled ? (call ? 'Last call ' + clock(call) : h ? 'No call yet' : H.err ? 'Last call not read' : 'Reading') : 'Nobody can connect', box('Let agents play', a.enabled, async (to, i) => { i.disabled = true; try { const q = await S.saveAgentAccess(to); if (!q || q.enabled !== to) throw Error('The change was not confirmed'); note = null; } catch (e) { note = [err(e), 'destructive']; } if (ctx.alive()) { await r.get('agent', true); show(true); } }), a.enabled ? 'hint' : 'warning'), web, links, tasks, did);
      const s = said(); if (s) body.insertBefore(s, web); X.swap(M, head(), body);
      const drawWeb = () => S.webAccess().then(b => { if (!ctx.alive() || !web.isConnected) return; web.replaceChildren(line('Console in a browser', b.enabled ? 'On this machine only' : 'Off', box('Console in a browser', b.enabled, async (to, i) => { i.disabled = true; try { await S.saveWebAccess(b, to, ctx.alive); } catch (e) { note = [err(e), 'destructive']; } if (ctx.alive()) drawWeb(); }))); links.replaceChildren(...(b.enabled ? [].concat(F.boardLinks(ctx, b) || []) : [])); links.hidden = !b.enabled; }, e => { if (web.isConnected) web.replaceChildren(line('Console in a browser', err(e), null, 'warning')); }); links.hidden = true; drawWeb();
      S.agentTasks().then(d => { const T = (d && d.tasks) || []; if (!tasks.isConnected) return; tasks.replaceChildren(C.headline('TASKS', T.length ? n0(T.length) : null)); if (!T.length) tasks.append(K.empty('NO AGENT TASKS YET')); for (const t of T.slice(0, 8)) { const x = el('div', 'sy-told'), bad = t.tool_error || t.status === 'failed'; x.append(small(clock(Date.parse(t.updated_at)), 'hint'), cut(small(t.summary || t.id)), cut(small(bad && t.reason ? low(up(t.reason)) : low(up(String(t.tool || '').replace(/^structs_/, ''))), bad ? 'warning' : 'hint')), small(t.tool_error ? 'Failed' : low(up(String(t.status || '').replace(/_/g, ' '))), bad ? 'warning' : t.status === 'working' ? 'primary' : 'hint')); tasks.append(x); } }, () => {});
      S.agentActivity().then(d => {
        const T = (d && d.lines) || [], fold = []; if (!did.isConnected) return;
        const say = w => String(w || '').replace(/\bweb dashboard\b/gi, 'web board').replace(/(\d[\d,]*) ((?:[A-Za-z]+ ){0,2}?)([A-Za-z]+)\((s|es)\)/g, (m, n, mid, w_, tail) => n + ' ' + mid + w_ + (Number(n.replace(/,/g, '')) === 1 ? '' : tail)).replace(/\((s|es)\)/g, '$1');
        for (const l of T) { const w = say(l.words), z = fold[fold.length - 1]; if (z && z.w === w) { z.n++; continue; } fold.push({ t: l.t_ms, w, n: 1 }); }
        did.replaceChildren(C.headline('WHAT THEY DID')); if (!fold.length) did.append(K.empty('NOTHING YET')); for (const l of fold.slice(0, 14)) { const x = el('div', 'sy-told sy-did'); x.append(small(Date.now() - l.t > 86400000 ? K.ago(l.t).toLowerCase() + ' ago' : clock(l.t), 'hint'), cut(small(K.places.words(l.w).replace(/^./, c => c.toUpperCase()))), small(l.n > 1 ? n0(l.n) + ' times' : '', 'hint')); did.append(x); }
      }, () => {});
    }
    /* ── Switches: the ones no Order owns ── */
    const SWITCH = { agent_ui: 'Agent panels', auto_counterattack: 'Counterattack', auto_refine: 'Refine what is mined', auto_retreat_if_cmd_below: 'Retreat a hurt Command Ship', board_auto_open: 'Open the Console at launch', combat_alert: 'Combat alert', power_alert: 'Power alert', primary_home_guard: 'Home guard', rules_of_engagement: 'Rules of engagement' };
    const SET = { hp: q => 'Under ' + n0(q) + ' HP', threshold_pct: q => 'At ' + n0(q) + '%', max_stored_ore: q => 'Over ' + n0(q) + ' ore', min_headroom_pct: q => 'Under ' + n0(q) + '% spare', autonomy: q => 'Agent: ' + String(q).replace(/_/g, ' '), posture: q => low(up(q)) };
    const switchName = n => SWITCH[n] || low(up(String(n).replace(/^auto_/, '').replace(/_/g, ' ')));
    const setTo = c => Object.keys(c || {}).filter(q => typeof c[q] !== 'object').map(q => (SET[q] && c[q] !== '' ? SET[q](c[q]) : low(up(q.replace(/_/g, ' '))) + ' ' + c[q])).join(', ');
    function switches() {
      const p = v('switches'); if (!p) return X.swap(M, head(), C.missing(r, ['switches'], () => {}));
      const names = Object.keys(p).filter(n => !F.OWNED[n]).sort((a, b) => switchName(a).localeCompare(switchName(b))), body = el('div', 'gl-body jb-body'), s = said(); if (s) body.append(s);
      for (const n of names) { const x = line(switchName(n), setTo(p[n].config) || null, box(switchName(n), p[n].enabled === true, async (to, i) => { i.disabled = true; note = null; try { await S.savePolicy(n, p[n], to, ctx.alive); } catch (e) { note = [err(e), 'destructive']; } if (ctx.alive()) { await r.get('switches', true); if (on === 'switches') show(true); } })); x.dataset.switch = n; body.append(x); }
      if (!names.length) body.append(K.empty('NO SWITCHES'));
      const o = v('orders'), pr = v('own'), all = (o && o.orders) || [], own = Object.values(F.OWNED).map(id => all.find(z => z.id === id)).filter(Boolean);
      if (o) { body.append(C.headline('SET IN ARMADA')); for (const z of own) body.append(C.way('order ' + z.id, 'settings', up(z.name || z.id), z.state === 'running' ? 'On' : low(up(z.state || (z.on ? 'on' : 'off'))), () => Shell.go('#armada/orders/' + encodeURIComponent(z.id)))); if (pr && typeof pr.protect_own === 'boolean') body.append(C.way('own', 'defend', 'PROTECT MY OWN', pr.protect_own ? 'On' : 'Off', () => Shell.go('#armada/orders/doctrine'))); body.append(C.way('orders', 'fleet-tile', 'ALL ORDERS', many(all.length, 'Order'), () => Shell.go('#armada/orders'))); }
      X.swap(M, head(small(n0(names.filter(n => p[n].enabled === true).length) + ' of ' + n0(names.length) + ' on', 'hint')), body);
    }
    /* ── Windows: what is open, and the layouts kept ── */
    const shows = F.shows;
    let typed = '';
    function windows() {
      const d = v('windows'), away = r.data.windows.err && F.elsewhere(r.data.windows.err);
      if (away) return X.swap(M, head(), K.empty('IN THE DESKTOP APP'));
      if (!d || !Array.isArray(d.layouts) || !Array.isArray(d.windows)) return X.swap(M, head(), C.missing(r, ['windows'], () => {}));
      const body = el('div', 'gl-body jb-body'), s = said(); if (s) body.append(s);
      const redo = async () => { if (!ctx.alive()) return; await r.get('windows', true); if (on === 'windows') show(true); };
      const run = async fn => { note = null; try { await fn(); } catch (e) { note = [err(e), 'destructive']; } await redo(); };
      for (const l of d.layouts) {
        const start = d.startup_layout === l.name, x = line(l.name, many(l.windows.length, 'window') + ': ' + l.windows.map(w => shows(w.route).split(',')[0]).join(', '), [start ? small('Opens at launch', 'primary') : at(K.link('OPEN AT LAUNCH', () => run(() => S.setStartupLayout(l.name, d.revision))), 'start ' + l.name),
          at(K.link('REMOVE', () => Shell.ticket({ title: 'Remove a layout', tone: 'destructive', verb: 'REMOVE', rows: [['layout', l.name], ['windows', String(l.windows.length)]], sign: () => S.saveDesktopLayout(l, d.revision, true) }).then(y => { if (y) redo(); }), 'destructive'), 'remove ' + l.name)]); body.append(x);
      }
      if (!d.layouts.length) body.append(K.empty('NO LAYOUTS YET'));
      if (d.startup_layout) body.append(line('As I left it', null, at(K.link('OPEN AT LAUNCH', () => run(() => S.setStartupLayout(null, d.revision))), 'start')));
      body.append(C.headline('OPEN NOW', n0(d.windows.length))); d.windows.forEach((w, i) => { const x = el('div', 'sy-told sy-did'); x.append(small('Window ' + (i + 1), 'hint'), cut(small(shows(w.route))), small(w.label === d.current_label ? 'This one' : '', 'primary')); body.append(x); });
      const f = el('div', 'od-foot'), q = K.input('Layout name', 'Name this layout', typed, z => { typed = z; }), keep = at(button('SAVE THESE WINDOWS', 'primary', () => {
        const n = q.field.value.trim(), put = () => S.saveDesktopLayout({ name: n, windows: d.windows }, d.revision); if (!n) { note = ['Name the layout first', 'warning']; return show(true); }
        if (d.layouts.some(l => l.name === n)) return Shell.ticket({ title: 'Replace a layout', tone: 'destructive', verb: 'REPLACE', rows: [['layout', n], ['windows', String(d.windows.length)]], sign: put }).then(y => { if (y) { typed = ''; redo(); } });
        run(async () => { await put(); typed = ''; });
      }), 'keep'); q.classList.add('sy-name'); f.append(q, keep); X.swap(M, head(many(d.layouts.length, 'layout')), body, f);
    }
    /* ── The app ── */
    let log = null;
    function app() {
      const body = el('div', 'gl-body jb-body'); body.append(Y.app.row(), line('Something looks wrong', log ? log[0] : null, at(button('SAVE A LOG', 'secondary', async () => { log = ['Saving']; app(); try { const d = await S.exportLogBundle(); log = ['Saved' + (num(d && d.mb) === null ? '' : ', ' + d.mb + ' MB') + (d && d.path ? ', ' + String(d.path).split('/').pop() : ''), 'primary']; } catch (e) { log = [err(e), 'destructive']; } if (ctx.alive() && on === 'app') app(); }), 'log'), log && log[1]));
      X.swap(M, C.headline('THE APP', Y.app.head()), body);
    }
    const PAGES = { alerts, screen, agents, app, sound: () => form(F.sound), game: () => form(F.strip), menubar: () => form(F.menubar), windows, prices: () => form(F.prices), switches };
    /* A form keeps what is typed in it: only a page of readings is drawn again when they move. */
    const LIVE = ['alerts', 'agents', 'switches'];
    function show(fresh) { if (!fresh && drawn === on && !LIVE.includes(on) && !(on === 'windows' && !M.querySelector('.od-foot'))) return; if (!fresh && on === 'agents' && drawn === on && known) return; drawn = on; PAGES[on](); }
    /* An address that names a size sets it once: an old way in from the menu. */
    if (on === 'screen' && Shell.textSizes.includes(rest[1])) { Shell.textSize(rest[1]); try { history.replaceState(history.state, '', '#settings/settings/screen'); } catch (e) { /* set all the same */ } }
    Y.app.follow(ctx, () => { drawList(); if (on === 'app') app(); });
    r.follow(ctx, READS, () => { drawList(); show(false); });
    const off = window.__TAURI__ && window.__TAURI__.event && window.__TAURI__.event.listen('notify-routes', () => { if (ctx.alive()) r.get('routes', true); }); if (off && off.then) off.then(f => ctx.cleanup(f), () => {});
  }
  Y.views.settings = settings;
})();
