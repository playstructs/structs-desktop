/* Structs Desktop — System ▸ Signed: the last 24 hours, a lane for each thing that signs, and one signature in full.
 *
 *   #settings/signed[/<lane>[/<record id>]]     waiting · you · failed · agent · an Order's id
 *
 * Every transaction is counted once, under whoever made it, as it ended (signed.rs). What waits is the signing queue
 * itself: there an act can be moved up or called off.
 */
(function () {
  'use strict';
  const K = window.Kit, S = window.ConsoleServices, Shell = window.Shell, P = window.ConsoleParts, X = window.ConsoleEnergy, C = window.ConsoleGuild, F = window.SystemActs, Y = window.ConsoleSystem;
  const { scr, chunk, panel, door } = P, { n0, small, many, low, at, button, cut, num, clock, err } = X, el = K.el, up = K.up;
  const HOUR = 3600000, ID = /^\d{1,2}-\d{1,9}$/;
  const r = P.reader({ day: [() => S.signedDay(), 30000], queue: [() => S.transactionSnapshot(), 5000] });
  const short = a => K.sentence ? low(String(a || '').replace(/^\/[\w.]+\.Msg/, '').replace(/([a-z])([A-Z])/g, '$1 $2')) : String(a || '');
  const icon = id => (id === 'waiting' ? 'in-progress' : id === 'you' ? 'member' : id === 'failed' ? 'attention' : id === 'agent' ? 'tip' : (window.ConsoleArmadaRoom && window.ConsoleArmadaRoom.ICON[id]) || 'edit');

  function signed(ctx, rest) {
    /* A record named in the address opens the list at it. */
    const like = rest[0] === 'failed' && rest[1] === 'like' && rest[2] || null;
    const mem = { lane: rest[0] || null, like, id: like ? null : rest[1] || null, from: !like && rest[0] !== 'waiting' && rest[1] || null, hour: null, pages: [null], v: null, err: null, busy: 0, follow: null, receipt: null, note: null };
    const root = el('div', 'cm ar eg gl sy'), main = chunk('eg-mainc', true), top = scr('sy-lanes'), low_ = el('div', 'gl-two sy-two'), L = scr('gl-list'), D = scr('sy-one');
    low_.append(L, D); main.append(top, low_); root.append(panel('ar-main', main)); ctx.host.append(root);
    const day = () => r.data.day.v, wait = () => { const q = r.data.queue.v && r.data.queue.v.queue; return q ? [...(q.in_flight && q.in_flight.id ? [Object.assign({ now: true }, q.in_flight)] : []), ...(q.immediate_queue || []), ...(q.action_queue || [])] : null; };
    ctx.refresh = () => { r.get('day', true); r.get('queue', true); load(true); };

    /* ── The lanes ── */
    function lanes() {
      const d = day(); if (!d) return null;
      const w = wait(), zero = Array(d.hours).fill(0), by = id => d.lanes.find(l => l.id === id), no = Array.from({ length: d.hours }, (_, i) => d.lanes.reduce((n, l) => n + l.failed[i], 0));
      const out = [];
      if (w && w.length) out.push({ id: 'waiting', name: 'Waiting', n: w.length, ok: null });
      out.push(Object.assign({ id: 'you', name: 'By hand', ok: zero, failed: zero, marks: [] }, by('you')), { id: 'failed', name: 'Failed', ok: no, failed: zero, marks: null, bad: true });
      for (const l of d.lanes) if (l.id !== 'you') out.push(l);
      return out;
    }
    const sum = l => (l.ok || []).reduce((a, b) => a + b, 0) + (l.bad ? 0 : (l.failed || []).reduce((a, b) => a + b, 0));
    function pickHour(d, h) { mem.hour = mem.hour === h ? null : h; mem.pages = [null]; mem.id = mem.from = mem.like = null; address(); load(); }
    function drawLanes() {
      const d = day(), L_ = lanes(); if (!L_) return X.swap(top, C.headline('LAST 24 HOURS'), C.missing(r, ['day'], () => {}));
      /* What you signed yourself first; with nothing of yours in the day, whatever signed most. */
      if (!L_.some(l => l.id === mem.lane)) { const own = L_.find(l => l.id === 'you'), top1 = L_.filter(l => l.ok && !l.bad).sort((p, q) => sum(q) - sum(p))[0]; mem.lane = sum(own) || !top1 ? 'you' : top1.id; }
      const last = d.hours - 1, ok = d.lanes.reduce((n, l) => n + l.ok[last], 0), picked = one(), t = picked && num(picked.ts_ms), box = el('div', 'sy-lbox'), span = d.to_ms - d.from_ms;
      for (const l of L_) {
        const on = l.id === mem.lane, x = at(door('sy-lane' + (on ? ' wr-on' : ''), l.name + ', ' + n0(l.id === 'waiting' ? l.n : sum(l)), () => choose(l.id)), 'lane ' + l.id), track = el('span', 'sy-track'), n = l.id === 'waiting' ? l.n : sum(l), top_ = l.ok ? Math.max(1, ...l.ok.map((v, i) => v + (l.bad ? 0 : l.failed[i]))) : 1;
        x.setAttribute('aria-pressed', String(on));
        x.append(K.ic(icon(l.id), 'sm', l.bad && n ? 'text-warning' : on ? 'accent-primary' : 'text-hint'), K.L(up(l.name), l.bad && n ? 'warning' : ''));
        if (l.id === 'waiting') track.classList.add('sy-none');
        else if (l.marks) { track.classList.add('sy-pins'); for (const [id, ms, good] of l.marks) { const i = el('i', good ? '' : 'sy-bad'); i.style.left = Math.max(0, Math.min(99.5, (ms - d.from_ms) / span * 100)) + '%'; i.title = clock(ms) + (good ? '' : ', failed'); if (id === (picked && picked.record_id)) i.classList.add('sy-at'); track.append(i); } }
        else l.ok.forEach((v, h) => { const f = l.bad ? 0 : l.failed[h], i = el('i', mem.hour === h && on ? 'sy-hr' : ''), b = el('b', l.bad ? 'sy-bad' : ''); b.style.height = v ? Math.max(12, v / top_ * 100) + '%' : '0'; i.append(b); if (f) { const u = el('u'); u.style.height = Math.max(12, f / top_ * 100) + '%'; i.append(u); } i.title = clock(d.from_ms + h * HOUR) + ' to ' + clock(d.from_ms + (h + 1) * HOUR) + ': ' + n0(v) + (l.bad ? ' failed' : ' signed') + (f ? ', ' + n0(f) + ' failed' : ''); i.addEventListener('click', e => { if (!v && !f) return; e.stopPropagation(); e.preventDefault(); if (mem.lane !== l.id) { mem.lane = l.id; mem.hour = null; address(); } pickHour(d, h); }); track.append(i); });
        const peak = l.ok && !l.marks ? Math.max(...l.ok.map((v, i) => v + (l.bad ? 0 : l.failed[i]))) : 0;
        x.append(track, P.figure(el('span', 'fr-n' + (l.bad && n ? ' sui-text-warning' : n ? '' : ' sui-text-hint')), n0(n)), small(peak ? 'Peak ' + n0(peak) + '/h' : l.id === 'waiting' ? 'Now' : '', 'hint')); box.append(x);
      }
      if (t && mem.lane !== 'waiting') { const m = el('div', 'sy-line'), i = el('i'); i.style.left = Math.max(0, Math.min(99.7, (t - d.from_ms) / span * 100)) + '%'; m.append(i); box.append(m); }
      const ax = el('div', 'sy-axis'); for (const h of [0, 6, 12, 18]) ax.append(small(clock(d.from_ms + h * HOUR), 'hint')); ax.append(small('Now', 'hint'));
      X.swap(top, C.headline('LAST 24 HOURS', n0(ok) + ' in the last hour'), box, ax);
    }

    /* ── One lane's list ── */
    const address = () => { try { history.replaceState(history.state, '', '#settings/signed/' + mem.lane + (mem.like ? '/like/' + mem.like : mem.id ? '/' + mem.id : '')); } catch (e) { /* the list still draws */ } };
    function choose(id) { if (id === mem.lane && mem.hour === null && !mem.like) return; Object.assign(mem, { lane: id, like: null, id: null, from: null, hour: null, pages: [null], v: null, err: null, note: null }); address(); paint(); load(); }
    async function load(quiet) {
      const d = day(), n = ++mem.busy; if (!mem.lane || mem.lane === 'waiting' || (!d && mem.hour !== null)) return;
      if (!quiet) { mem.v = null; mem.err = null; paint(); }
      const a = mem.hour === null ? null : d.from_ms + mem.hour * HOUR;
      try { const v = await S.signedRows(mem.lane, a, a === null ? null : a + HOUR, mem.pages[mem.pages.length - 1], mem.pages.length > 1 ? null : mem.from, mem.like); if (n !== mem.busy || !ctx.alive()) return; if (!v || !Array.isArray(v.rows)) throw Error('Signatures unavailable'); mem.v = v; mem.err = null; }
      catch (e) { if (n !== mem.busy || !ctx.alive()) return; mem.err = err(e); }
      paint();
    }
    const rows = () => (mem.lane === 'waiting' ? (wait() || []).map(t => Object.assign({ record_id: 'q' + t.id, q: t, what: t.what || short(t.type_short) }, t)) : mem.v ? mem.v.rows : []);
    function one() { const L_ = rows(); return L_.find(x => x.record_id === mem.id) || L_[0] || null; }
    const subject = x => { const c = String(x.context || '').split(':')[1] || ''; return ID.test(x.player_id || '') ? x.player_id : ID.test(c) ? c : null; };
    /* Whose it is, by name: a struct or a planet is its owner's. */
    function whose(x) { const id = subject(x), n = id && ((mem.v && mem.v.names) || (r.data.queue.v && r.data.queue.v.names) || {})[id]; if (!id) return null; const who = id[0] === '1' && id[1] === '-' ? id : (n && n.owner) || null; return { id, who, name: n ? low(up(Shell.named(who === id ? n.name || id : n.owner_name || who || id, who || id))) : id, type: n && n.type ? K.structName(n.type, true) : null }; }
    /* What a send moved, and to whom: `[{to, amount, denom}]`, each coin in its own words. */
    const E_ = () => window.EnergyActs, coinOf = s => (s.denom === 'ualpha' ? K.grams(s.amount).textContent : E_().coin(s.amount, s.denom).textContent), nameTo = to => { const n = ((mem.v && mem.v.names) || {})[to]; return ID.test(to) ? low(up(Shell.named((n && n.name) || to, to))) : to.slice(0, 11) + '…' + to.slice(-4); };
    const sentOf = x => { const R = mem.receipt && mem.receipt.id === x.record_id && mem.receipt.v; return x.sent || (R && (R.messages || []).flatMap(m => m.sent || [])) || []; };
    const sentWords = l => (l.length === 1 ? coinOf(l[0]) + ' to ' + nameTo(l[0].to) : many(l.length, 'send'));
    function drawList() {
      const l = (lanes() || []).find(z => z.id === mem.lane), name = l ? up(l.name) : 'SIGNED', d = day();
      const end = el('span', 'sy-end'); if (mem.hour !== null && d) end.append(small(clock(d.from_ms + mem.hour * HOUR) + ' to ' + clock(d.from_ms + (mem.hour + 1) * HOUR)), at(K.link('ALL DAY', () => pickHour(d, mem.hour)), 'day'));
      const R_ = rows(), p = one(), fault = mem.like && R_[0] && d ? d.faults.find(f => f.lane === R_[0].lane && f.action === R_[0].action && f.why === R_[0].why) : null;
      if (mem.like) end.append(...(fault ? [small(many(fault.n, 'time'), 'hint')] : []), at(K.link('ALL FAILED', () => choose('failed')), 'all'));
      const hd = C.headline(mem.like ? (R_[0] ? up(R_[0].what) + ', FAILED' : 'FAILED') : mem.lane === 'you' ? 'SIGNED BY HAND' : name, end);
      if (mem.lane !== 'waiting' && !mem.v) return X.swap(L, hd, mem.err ? (() => { const x = el('div', 'eg-none'); x.append(K.L('NOT READ', 'warning'), small(mem.err, 'hint'), button('TRY AGAIN', 'secondary', () => load())); return x; })() : (x => { x.append(K.L('READING', 'hint')); return x; })(el('div', 'eg-none')));
      const body = el('div', 'gl-body jb-body');
      for (const x of R_) {
        const w = whose(x), on = x === p, eta = x.q && r.data.queue.v.queue.etas && r.data.queue.v.queue.etas[x.q.id], bad = !x.q && x.outcome !== 'success';
        const row = at(door('sy-sig' + (on ? ' wr-on' : ''), x.what + (w ? ', ' + w.name : '') + (bad ? ', failed' : ''), () => { mem.id = x.record_id; mem.follow = mem.receipt = mem.note = null; address(); paint(); }), 'sig ' + x.record_id);
        row.append(small(x.q ? (x.q.now ? 'Now' : eta && Number.isFinite(eta.blocksRemaining) ? many(eta.blocksRemaining, 'block') : 'Next') : clock(x.ts_ms), 'hint'), cut(K.L(up(x.what), bad && mem.lane !== 'failed' ? 'warning' : '')), cut(small(bad ? x.why : x.sent && x.sent.length ? sentWords(x.sent) : w ? w.name : '', bad ? 'warning' : 'hint')), small(mem.lane === 'failed' ? x.lane_name : x.q ? (x.q.now ? 'Signing' : 'Waiting') : bad ? 'Failed' : '', 'hint')); body.append(row);
      }
      if (!R_.length) body.append(K.empty(mem.lane === 'waiting' ? 'NOTHING WAITING' : mem.lane === 'failed' ? 'NOTHING FAILED' : 'NOTHING SIGNED'));
      let pager = null; if (mem.v && (mem.v.next || mem.pages.length > 1 || mem.from)) { pager = el('div', 'gl-pager'); const from = (mem.pages.length - 1) * 50, b = at(button('NEWER', 'secondary', () => { if (mem.pages.length > 1) mem.pages.pop(); else mem.from = null; mem.id = null; load(); }), 'newer'), o = at(button('OLDER', 'secondary', () => { mem.pages.push(mem.v.next); mem.id = null; load(); }), 'older'); if (mem.pages.length < 2 && !mem.from) K.disable(b, true); if (!mem.v.next) K.disable(o, true); pager.append(small(mem.from ? '' : n0(from + 1) + ' to ' + n0(from + R_.length), 'hint'), K.sp(), b, o); }
      X.swap(L, hd, body, pager);
    }

    /* ── One signature ── */
    function more(x) {
      if (x.q) return;
      if (mem.receipt === null || mem.receipt.id !== x.record_id) {
        mem.receipt = { id: x.record_id }; const h = /^[0-9a-f]{64}$/i.test(x.tx_hash || '') ? x.tx_hash : null, mine = mem.receipt;
        if (h) S.transactionReceipt(h).then(v => { mine.v = v; }, e => { mine.err = err(e); }).then(() => { if (ctx.alive() && mem.receipt === mine) drawOne(); });
      }
      if (x.outcome !== 'success' && (mem.follow === null || mem.follow.id !== x.record_id)) {
        mem.follow = { id: x.record_id }; const mine = mem.follow;
        S.attemptFollowups(x.record_id, x.ts_ms).then(v => { mine.v = v; }, () => { mine.none = true; }).then(() => { if (ctx.alive() && mem.follow === mine) drawOne(); });
      }
    }
    async function mutate(op, id) { const a = await S.mutateTransaction(op, id); if (!a || a.ok !== true) throw Error((a && (a.error || a.reason)) || 'It may already be signing'); return a; }
    function drawOne() {
      const x = one(), d = day(); if (!x) return X.swap(D, K.empty(mem.v || mem.lane === 'waiting' ? 'NOTHING PICKED' : mem.err ? 'NOT READ' : 'READING'));
      const w = whose(x), bad = !x.q && x.outcome !== 'success', hd = el('div', 'sy-ohd'), t = el('span', 'fr-words'), body = el('div', 'gl-body jb-body'), f = el('div', 'od-foot');
      t.append((n => { n.classList.add('sy-what'); return n; })(K.D(up(x.what))), small(x.q ? (x.q.now ? 'Being signed now' : 'Waiting to be signed') : (bad ? 'Failed at ' : 'Signed at ') + clock(x.ts_ms) + ', ' + (x.lane === 'you' ? 'by you' : x.lane === 'agent' ? 'by an agent' : x.lane_name), bad ? 'warning' : 'primary'));
      if (w && w.who) { P.learn([w.who], () => { if (ctx.alive() && one() === x) drawOne(); }); hd.append(C.pface(w.who, 32)); } hd.append(t); body.append(hd);
      if (bad) { const y = el('div', 'sy-why'); y.append(K.whole(x.why, 'warning')); const raw = x.raw_error || x.translated; if (raw && F.long(raw) !== x.why) y.append(K.whole(F.long(raw), 'hint')); body.append(y); }
      const sent = x.q ? [] : sentOf(x); for (const s of sent.slice(0, 8)) { const q = el('div', 'od-line'), to = ID.test(s.to) ? at(K.link(up(nameTo(s.to)), () => Shell.open(s.to)), 'to ' + s.to) : small(nameTo(s.to)); to.title = s.to; q.append(small(bad ? 'To send' : 'Sent', 'hint'), small(coinOf(s), bad ? 'warning' : 'primary'), small('to', 'hint'), to); body.append(q); }
      if (sent.length > 8) body.append(small('and ' + n0(sent.length - 8) + ' more', 'hint'));
      if (!x.q) {
        const R = mem.receipt && mem.receipt.id === x.record_id ? mem.receipt : {}, facts = [[R.v && num(R.v.height) !== null ? n0(num(R.v.height)) : R.err || !x.tx_hash ? '—' : 'Reading', 'Block'], [num(x.duration_ms) === null ? '—' : (x.duration_ms < 100 ? '<0.1 s' : (x.duration_ms / 1000).toFixed(1) + ' s'), 'Took'], [num(x.attempt) > 1 ? n0(x.attempt) : '1', 'Tries']], z = el('div', 'sy-facts');
        z.append(X.facts(facts)); if (/^[0-9a-f]{64}$/i.test(x.tx_hash || '')) { const c = el('div', 'sy-rc'), s = small('Receipt ' + x.tx_hash.slice(0, 6).toUpperCase() + '…' + x.tx_hash.slice(-6).toUpperCase(), 'hint'); s.title = x.tx_hash; c.append(s, K.sp(), at(K.link(mem.note === 'copied' ? 'COPIED' : 'COPY', async () => { try { await navigator.clipboard.writeText(x.tx_hash); mem.note = 'copied'; } catch (e) { mem.note = 'no'; } drawOne(); }), 'copy')); z.append(c); } body.append(z);
        const fol = mem.follow && mem.follow.id === x.record_id ? mem.follow : {}, after = fol.v; if (bad && !fol.none) { const A = (after && after.history) || []; if (!A.length) { const q = el('div', 'od-line'); q.append(small(after ? 'Not tried again' : 'Reading what came after', 'hint')); body.append(q); } else body.append(C.headline('TRIED AGAIN')); for (const y of A.slice(0, 4)) { const q = el('div', 'od-line'); q.append(small(clock(y.ts_ms), 'hint'), cut(small(y.outcome === 'success' ? 'Signed' : F.why(y), y.outcome === 'success' ? 'primary' : 'warning'))); body.append(q); } }
        if (d && !bad) { const h = Math.floor((x.ts_ms - d.from_ms) / HOUR); if (h >= 0 && h < d.hours) { const L_ = d.lanes.map(l => [l, l.ok[h]]).filter(z => z[1]).sort((a, b) => b[1] - a[1]); if (L_.length) { const box = el('div', 'sy-same'); for (const [l, n] of L_) { const q = at(door('sy-sm', l.name + ', ' + n0(n) + ' signed', () => { if (mem.lane !== l.id || mem.hour !== h) { mem.lane = l.id; mem.hour = null; address(); pickHour(d, h); } }), 'same ' + l.id); q.title = l.name; q.append(K.ic(icon(l.id), 'sm', 'accent-primary'), P.figure(el('span', 'fr-n'), n0(n))); box.append(q); } body.append(C.headline(clock(d.from_ms + h * HOUR) + ' TO ' + clock(d.from_ms + (h + 1) * HOUR), n0(L_.reduce((a, z) => a + z[1], 0)) + ' signed'), box); } } }
      } else if (x.q.attempts) { const y = el('div', 'sy-why'); y.append(small('Tried ' + many(x.q.attempts, 'time'), 'warning')); body.append(y); }
      if (mem.note && mem.note !== 'copied') f.append(cut(small(mem.note === 'no' ? 'Could not copy' : mem.note, 'destructive')));
      if (x.q && !x.q.now) {
        const Q = r.data.queue.v.queue, front = (Q.immediate_queue || [])[0] || (Q.action_queue || [])[0], head = front === x.q || (Q.action_queue || [])[0] === x.q;
        const u = at(button('MOVE UP', 'secondary', async () => { if (u.getAttribute('aria-disabled') === 'true') return; K.disable(u, true); try { await mutate('move_up', x.q.id); mem.note = null; } catch (e) { mem.note = err(e); } if (ctx.alive()) { await r.get('queue', true); drawOne(); } }), 'up'); if (head) K.disable(u, true);
        f.append(u, at(button('CANCEL IT', 'destructive', () => Shell.ticket({ title: 'Cancel a queued act', tone: 'destructive', verb: 'CANCEL IT', cancel: 'KEEP IT', rows: [['act', up(x.what)], w ? ['for', up(w.name)] : null].filter(Boolean), sign: () => mutate('cancel', x.q.id) }).then(y => { if (y && ctx.alive()) r.get('queue', true); })), 'cancel'));
      }
      if (w) f.append(at(button('OPEN ' + (w.who && w.who !== w.id && w.type ? up(w.type) : up(w.name)), 'secondary', () => Shell.open(w.id)), 'open'));
      if (d && (d.lanes.find(l => l.id === x.lane) || {}).order) f.append(at(button('ITS ORDER', 'secondary', () => Shell.go('#armada/orders/' + x.lane)), 'order'));
      X.swap(D, body, f.children.length ? f : null); more(x);
    }
    function paint() { drawLanes(); drawList(); drawOne(); }
    let first = true, seen = null;
    r.follow(ctx, ['day', 'queue'], () => { paint(); const d = day(); if (!d) { if (first && r.data.day.err) { first = false; mem.lane = mem.lane || 'you'; load(); } return; } if (first) { first = false; seen = d; load(); } else if (d !== seen) { seen = d; if (mem.pages.length < 2) load(true); } });
  }
  Y.views.signed = signed;
})();
