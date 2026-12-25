/* Structs Desktop — System ▸ Devices: everything that can play as you, what each may do, and the key that brings it
 * all back.
 *
 *   #settings/devices[/add]
 */
(function () {
  'use strict';
  const K = window.Kit, S = window.ConsoleServices, Shell = window.Shell, P = window.ConsoleParts, X = window.ConsoleEnergy, C = window.ConsoleGuild, F = window.SystemActs, V = F.device;
  const { scr, chunk, panel, door } = P, { n0, small, many, low, at, button, cut, words, err } = X, el = K.el, up = K.up;
  const r = P.reader({
    list: [async () => { const d = await S.devices(); if (!d || !Array.isArray(d.addresses)) throw Error('Devices unavailable'); return d; }, 60000],
    me: [() => S.accountContext(), 60000],
    guilds: [async () => { const l = await S.guildConnections(); if (!Array.isArray(l)) throw Error('Guild connections unavailable'); return l; }, 120000],
    roster: [async () => { const v = await S.production(false); if (!v || !Array.isArray(v.rows)) throw Error('Roster unavailable'); return v.rows.filter(x => x.role !== 'primary').length; }, 120000],
  });
  const ICON = d => (d.this_install ? 'computer' : /PHONE|TABLET/.test(d.label || '') ? 'phone' : /BROWSER/.test(d.label || '') ? 'planet' : 'computer');
  const RIGHT = { plays: ['Plays and hashes', 'Mines, builds, raids'], assets: ['Moves your assets', 'Sends and infuses Alpha'], manage: ['Manages devices', 'Adds, removes, sets rights'] };
  let picked = null;

  function devices(ctx, rest) {
    const root = el('div', 'cm ar eg gl sy'), left = chunk('gl-side sy-devs'), mid = chunk('eg-mainc', true), right = chunk('gl-side sy-key'), L = scr('gl-list'), A = scr('gl-list gl-grow sy-pair'), Z = scr('sy-foot'), M = scr('gl-list'), B = scr(''), N = scr('gl-list'), note = K.col();
    left.append(L, Z); mid.append(M, A); right.append(B, N); root.append(panel('ar-main', left, mid, right)); ctx.host.append(root);
    ctx.refresh = () => { for (const n of ['list', 'me', 'guilds', 'roster']) r.get(n, true); };
    const inner = Object.assign({}, ctx, { host: A, S, refresh: () => { V.PAIR.stage = 'idle'; again(); } }), again = () => { drafts.clear(); r.get('list', true); drawPair(); };
    /* Ticks not saved yet, kept per device while another is looked at. */
    const drafts = new Map(); let want = null, paired = false, away = false;
    const unsaved = x => { const w = !x.primary && drafts.get(x.address); return !!w && V.GROUPS.some(g => w.get(g[0]) !== V.holds(V.permsOf(x), g)); };
    if (rest[0] === 'add') { try { history.replaceState(history.state, '', '#settings/devices'); } catch (e) { /* the screen still draws */ } if (V.PAIR.stage === 'idle' || V.PAIR.stage === 'failed') V.PAIR.stage = 'start'; }
    /* Large text leaves no room for three columns: your key and your players go under the devices. */
    const place = () => { const slim = root.clientWidth > 0 && root.clientWidth < 620; if (slim === root.classList.contains('sy-slim')) return; root.classList.toggle('sy-slim', slim); (slim ? left : right).append(B, N); };
    if (typeof ResizeObserver === 'function') { const o = new ResizeObserver(place); o.observe(root); ctx.cleanup(() => o.disconnect()); }
    const list = () => (r.data.list.v ? r.data.list.v.addresses.slice().sort((x, y) => (!!y.primary - !!x.primary) || (!!y.this_install - !!x.this_install) || ((y.last_used_ms || 0) - (x.last_used_ms || 0))) : null);
    const who = () => up((r.data.me.v && r.data.me.v.name) || 'YOU');
    const one = () => { const l = list() || []; return l.find(x => x.address === picked) || l.find(x => x.this_install) || l[0] || null; };
    const used = x => { const t = Number(x.last_used_ms); return x.this_install || t > 0 ? (x.this_install || Date.now() - t < 300000 ? 'In use now' : 'Used ' + K.ago(t).toLowerCase() + ' ago') : 'Not seen acting'; };
    const bars = (x, tall) => { const d = V.daysOf(x); if (!d || !d.some(q => q.used != null)) return null; const top = Math.max(1, ...d.map(q => Number(q.uses) || 0)), b = el('span', 'sy-uses' + (tall ? ' sy-tall' : '')); b.setAttribute('role', 'img'); b.setAttribute('aria-label', 'Used ' + d.filter(q => q.used).length + ' of the last ' + d.length + ' days'); for (const q of d) { const i = el('i', q.used == null ? 'sy-gap' : q.used ? 'sy-use' : ''); if (q.used) i.style.height = Math.max(20, (Number(q.uses) || 1) / top * 100) + '%'; i.title = low(V.dayWords(q.start_ms)) + ', ' + (q.used == null ? 'not recorded' : q.used ? 'used' + (q.uses > 1 ? ' ' + n0(q.uses) + ' times' : '') : 'not used'); b.append(i); } return b; };

    function drawList() {
      const l = list(); if (!l) return X.swap(L, C.headline('PLAY AS YOU'), C.missing(r, ['list'], () => {}));
      const names = V.names(l), body = el('div', 'gl-body jb-body'), on = one();
      for (const x of l) { const n = names.get(x.address), a = at(door('sy-dev' + (x === on ? ' wr-on' : ''), n + ', ' + used(x), () => { picked = x.address; away = true; paint(); }), 'dev ' + n), w = words(cut(K.L(n)), cut(unsaved(x) ? small('Rights not saved', 'warning') : small(used(x), x.this_install || Date.now() - Number(x.last_used_ms) < 300000 ? 'primary' : 'hint'))); a.setAttribute('aria-pressed', String(x === on)); a.append(K.ic(ICON(x), 'md', x === on ? 'accent-primary' : 'text-hint'), w); if (x.primary) a.append(K.B('MAIN', 'solid')); else { const b = bars(x); if (b) a.append(b); } body.append(a); }
      X.swap(L, C.headline(n0(l.length) + (l.length === 1 ? ' DEVICE PLAYS AS YOU' : ' DEVICES PLAY AS YOU')), body);
    }
    /* The pairing box keeps its own state across redraws (a code may be waiting). */
    function drawPair() {
      const idle = V.PAIR.stage === 'idle', f = el('div', 'od-foot'); A.hidden = idle || away; M.hidden = !A.hidden;
      f.append(at(button(idle ? 'ADD A DEVICE' : 'SEE THE CODE', 'primary', () => { away = false; if (V.PAIR.stage === 'idle') V.PAIR.stage = 'start'; drawPair(); }), 'add')); if (!idle && !away) K.disable(f.firstChild, true); X.swap(Z, f);
      if (idle) { paired = false; A.replaceChildren(); return; }
      if (paired && A.children.length && V.PAIR.stage !== 'start') return; paired = true;
      const box = el('div', 'ga-in sy-form sy-pairb'); A.replaceChildren(box); V.pairing(Object.assign({}, inner, { host: box }), box, who());
      new MutationObserver((_, o) => { if (!ctx.alive()) return o.disconnect(); if (V.PAIR.stage === 'idle') { o.disconnect(); drawPair(); } }).observe(box, { childList: true });
    }
    function drawOne() {
      const l = list(), x = one(); if (!x) return X.swap(M, C.headline('RIGHTS'), l ? K.empty('NO DEVICE YET') : C.missing(r, ['list'], () => {}));
      const names = V.names(l), n = names.get(x.address), acts = V.acts(Object.assign({}, ctx, { S }), note, l, names, again), perms = V.permsOf(x), body = el('div', 'gl-body jb-body'), f = el('div', 'od-foot');
      want = drafts.get(x.address); if (!want) { want = new Map(V.GROUPS.map(g => [g[0], x.primary || V.holds(perms, g)])); drafts.set(x.address, want); }
      const changed = () => (x.primary ? [] : V.GROUPS.filter(g => want.get(g[0]) !== V.holds(perms, g)));
      const hd = el('div', 'sy-ohd'), copy = at(button('COPY ADDRESS', 'secondary', async () => { let t = 'COPIED'; try { await navigator.clipboard.writeText(x.address); } catch (e) { t = 'COULD NOT COPY'; } copy.replaceChildren(t); }), 'address');
      hd.append(K.ic(ICON(x), 'lg', 'accent-primary'), words((q => { q.classList.add('sy-what'); return q; })(K.D(n)), small(used(x) + (x.this_install ? ', this one' : ''), 'hint')));
      body.append(hd);
      const u = bars(x, true); if (u) { const d = V.daysOf(x), ax = el('div', 'od-axis'), w = el('div', 'sy-pad'); ax.append(small(low(V.dayWords(d[0].start_ms)), 'hint'), K.sp(), small('Used on ' + many(d.filter(q => q.used).length, 'day'), 'hint'), K.sp(), small('Today', 'hint')); w.append(u, ax); body.append(w); }
      body.append(C.headline('WHAT IT MAY DO', x.primary ? 'All of it, while it is the main one' : null));
      const go = at(button('SAVE', 'primary', () => { if (go.getAttribute('aria-disabled') !== 'true') acts.many(x, want); }), 'save'), touch = () => { const c = changed().length; go.replaceChildren(c > 1 ? 'SAVE ' + c + ' CHANGES' : 'SAVE'); K.disable(go, !c); };
      for (const g of V.GROUPS) {
        const [t, d] = RIGHT[g[0]], q = el('label', 'sy-right'), i = el('input', 'sui-checkbox'), part_ = !V.holds(perms, g) && (perms & g[2]) !== 0; i.type = 'checkbox'; i.checked = want.get(g[0]); i.indeterminate = part_ && !want.get(g[0]); i.disabled = !!x.primary; i.setAttribute('aria-label', t); i.dataset.at = 'right ' + g[0];
        i.addEventListener('change', () => { want.set(g[0], i.checked); touch(); drawList(); }); q.append((w => { w.append(i, el('span', 'sui-checkbox-display')); return w; })(el('span', 'sui-checkbox-container')), words(K.L(up(t)), small(part_ ? 'Some of it' : d, part_ ? 'warning' : 'hint'))); body.append(q);
      }
      if (x.primary) f.append(copy);
      else { touch(); f.append(at(button('REMOVE', 'destructive', () => acts.remove(x)), 'remove'), at(button('MAKE MAIN', 'secondary', () => acts.makeMain(x)), 'main'), copy, K.sp(), go); }
      body.append(note); X.swap(M, body, f);
    }
    function drawKey() {
      const a = r.data.me.v, back = el('div', 'sy-back');
      if (!a) return X.swap(B, C.headline('YOUR KEY'), C.missing(r, ['me'], () => {}));
      if (!a.player_id) { back.append(K.L('NO PLAYER SIGNED IN'), button('OPEN THE GAME ACCOUNT', 'primary', () => S.openAccount('account'))); return X.swap(B, C.headline('YOUR KEY'), back); }
      back.append(small('One file brings back ' + up(a.name || a.player_id) + (r.data.roster.v ? ' and ' + many(r.data.roster.v, 'replicant') : '')), at(button('BACK UP NOW', 'primary', () => Shell.ticket({ title: 'Back up identity', verb: 'SAVE KEY FILE', rows: [['player', (a.name || '') + ' ' + a.player_id], ['saved to', 'DOWNLOADS'], ['holds', 'YOUR RECOVERY KEY', 'warning']], sign: async () => { await S.exportAccountKey(a.player_id); return { message: 'Saved to Downloads' }; } })), 'backup'));
      X.swap(B, C.headline('YOUR KEY'), back);
    }
    let opened = null;
    function drawAccounts() {
      const a = r.data.me.v, g = r.data.guilds, body = el('div', 'gl-body jb-body'), f = el('div', 'od-foot');
      if (a && a.player_id) { const x = at(door('sy-dev', (a.name || a.player_id) + ', playing now', () => Shell.open(a.player_id, 'identity')), 'me'); x.append(C.pface(a.player_id, 28), words(cut(K.L(up(a.name || a.player_id))), cut(small('Playing now', 'primary')))); body.append(x); }
      if (r.data.roster.v !== null) { const x = at(door('sy-dev', many(r.data.roster.v, 'replicant'), () => Shell.go('#armada/field')), 'roster'); x.append(K.ic('member', 'md', 'text-hint'), words(K.L(many(r.data.roster.v, 'REPLICANT').toUpperCase()), small('Made from your key', 'hint'))); body.append(x); }
      if (g.v) { body.append(C.headline('GUILD SERVERS', n0(g.v.length))); for (const q of g.v) { const x = el('div', 'sy-dev'); x.title = q.guild_id || ''; x.append(C.badge(q.guild_id, 28), words(cut(K.L(up(q.name || q.guild_tag || q.guild_id))), cut(small(q.is_active ? 'In use' : 'Saved', q.is_active ? 'primary' : 'hint')))); body.append(x); } if (!g.v.length) body.append(K.empty('NONE SAVED')); }
      else if (g.err && !F.elsewhere(g.err)) body.append(C.headline('GUILD SERVERS'), small(g.err, 'hint'));
      f.append(at(button('ADD A PLAYER', 'secondary', async () => { try { await S.openAccount('account'); opened = 'Opened in the game window'; } catch (e) { opened = err(e); } if (ctx.alive()) drawAccounts(); }), 'player')); if (opened) f.append(cut(small(opened, 'hint')));
      X.swap(N, C.headline('PLAYERS HERE'), body, f);
    }
    const paint = () => { drawList(); drawOne(); drawKey(); drawAccounts(); };
    drawPair(); r.follow(ctx, ['list', 'me', 'guilds', 'roster'], paint);
  }
  window.ConsoleSystem.views.devices = devices;
})();
