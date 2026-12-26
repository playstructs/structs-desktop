/* Structs Desktop — Armada ▸ Behaviours: what a replicant builds and does, how often each kind is made, and making more.
 *
 * A behaviour the game ships is read, and changed by copying it; one of your own is edited here. What an edit would do
 * to the replicants that hold it is said before it is saved, and one that costs Alpha asks again. With replicants
 * picked (Field, a group), the behaviour on screen can be given to them.
 */
(function () {
  'use strict';
  const K = window.Kit, S = window.ConsoleServices, Live = window.ConsoleLive, F = window.ConsoleFrame, A = window.ConsoleArmadaRoom, P = window.ConsoleParts;
  const { chunk, scr, panel, door, figure } = P, el = K.el, num = Live.pure.num, { s: small, face, n0 } = F, { wait, many, ore, low, err, gpd, button, me } = A;
  const AMBITS = ['space', 'air', 'land', 'water'], READ_MS = 500, ARM_MS = 8000;
  const CAPS = [['refines', 'Refines its ore'], ['sweeps_alpha', 'Sends Alpha home'], ['auto_defends', 'Guards what it owns'], ['raids', 'Raids'], ['explore_when_drained_only', 'Explores only when mined out']];
  const clone = v => JSON.parse(JSON.stringify(v)), kw = v => F.kw(v);
  function slugFor(name, taken) {
    const base = String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 56); if (!base) return '';
    let id = base, i = 2; while (taken.includes(id)) id = base + '-' + (i++); return id;
  }
  /* Who the next `count` are: each birth goes to the behaviour furthest under its share (auto_replicate.rs). Pure. */
  function births(snaps, count) {
    const L = snaps.filter(x => x.weight > 0).map(x => ({ id: x.id, w: x.weight, n: x.n, got: 0 })), W = L.reduce((n, x) => n + x.w, 0); let total = L.reduce((n, x) => n + x.n, 0);
    for (let i = 0; i < count && L.length; i++) { total++; const x = L.reduce((p, q) => (q.w / W * total - q.n > p.w / W * total - p.n ? q : p)); x.n++; x.got++; }
    return L.filter(x => x.got).map(x => [x.id, x.got]);
  }
  /* What is open on the screen, kept while the room is. */
  const mem = { id: null, ambit: 'space', count: 5, fine: false };
  /* Edits somebody was in the middle of, by behaviour: still there on the way back. */
  const kept = new Map();

  function behaviours(ctx, rest) {
    const more = rest[0] === 'more'; if (rest[0] && !more) mem.id = rest[0];
    const copy = rest[1] === 'copy', root = el('div', 'cm ar bh' + (more ? ' bh-more' : '')), a = chunk('bh-listc'), b = chunk('bh-mainc', true), c = chunk('bh-sidec'), list = scr('od-list'), mid = scr('bh-ed'), side = scr('bh-new');
    a.append(list); b.append(mid); c.append(side); root.append(panel('ar-main', a, b, c)); ctx.host.append(root);
    let base = null, draft = null, name = '', weight = 0, sel = -1, saving = false, told = null, ask = null, timer = 0, sig = {}, cap = { v: null, err: null, at: 0 }, lim = null, give = { key: '', v: null, err: null };
    const all = () => (A.data.profiles.v && A.data.profiles.v.profiles) || [], cat = () => (A.data.profiles.v && A.data.profiles.v.catalog) || [], slots = () => num(A.data.profiles.v && A.data.profiles.v.slots_per_ambit) || 4;
    const holders = id => A.rows().filter(r => A.beh(r) === id), short = p => String(p.label || p.id).split(' — ')[0], tail = p => String(p.label || '').split(' — ')[1] || '';
    const weights = () => all().reduce((n, p) => n + (num(p.replication_weight) || 0), 0), at = id => '#armada/behaviours/' + encodeURIComponent(id);
    const doc = p => p.document || p, edits = () => copy || (base && !base.builtin);
    const twice = (key, words, act, redraw) => { if (ask && ask.key === key) { if (Date.now() - ask.at < READ_MS) return; ask = null; clearTimeout(timer); return act(); } ask = { key, words, at: Date.now() }; clearTimeout(timer); timer = setTimeout(() => { ask = null; if (ctx.alive()) redraw(); }, ARM_MS); redraw(); };
    let gone = false, back = null;
    ctx.cleanup(() => { clearTimeout(timer); const k = base && base.id + (copy ? '/copy' : ''); if (!k) return; if (!gone && !saving && (changes().length || heavier() || (copy && name))) kept.set(k, { was: JSON.stringify(base), draft, name, weight }); else kept.delete(k); });

    async function readCap() { try { cap = { v: await S.capacity(), err: null, at: Date.now() }; } catch (e) { cap = { v: cap.v, err: err(e), at: Date.now() }; } if (ctx.alive()) paintSide(); }
    readCap(); const beat = setInterval(() => { if (!document.hidden && ctx.alive()) readCap(); }, 10000); ctx.cleanup(() => clearInterval(beat));

    function changes() {
      if (!base) return [];
      const was = doc(base), out = [], q = (x, y) => JSON.stringify(x) !== JSON.stringify(y);
      if (!copy && name !== short(base)) out.push('name');
      for (const [k] of CAPS) if (!!draft.capabilities[k] !== !!(was.capabilities || {})[k]) out.push(k);
      for (const k of ['guards_on_primary', 'guards_on_blocker']) if ((num(draft.defence[k]) || 0) !== (num((was.defence || {})[k]) || 0)) out.push(k);
      for (const k of ['temperature', 'mistake_rate', 'hesitate_min_ms', 'hesitate_max_ms']) if ((num(draft.temperament[k]) || 0) !== (num((was.temperament || {})[k]) || 0)) out.push(k);
      if (q(draft.loadout, was.loadout || [])) out.push('builds');
      return out;
    }
    const heavier = () => !copy && base && weight !== (num(base.replication_weight) || 0);
    function open() {
      const L = all(); if (!L.length) return;
      const p = L.find(x => x.id === mem.id) || (mem.id ? null : L.find(x => x.id === A.beh(A.picked()[0] || {})) || L[0]);
      if (!p) { base = null; return; }
      if (base && base.id === p.id && (changes().length || heavier() || saving || copy)) return;
      if (base && base.id === p.id && JSON.stringify(base) === JSON.stringify(p)) return;
      base = p; mem.id = p.id; draft = clone(doc(p)); draft.capabilities = draft.capabilities || {}; draft.defence = draft.defence || {}; draft.temperament = draft.temperament || {}; draft.loadout = Array.isArray(draft.loadout) ? draft.loadout : [];
      name = copy ? '' : short(p); weight = num(p.replication_weight) || 0; sel = -1; sig.mid = '';
      const k = p.id + (copy ? '/copy' : ''), h = kept.get(k); kept.delete(k); if (h && h.was === JSON.stringify(p)) { draft = h.draft; name = h.name; weight = h.weight; }
    }
    const taken = () => all().some(p => (copy || p.id !== base.id) && short(p).toLowerCase() === name.trim().toLowerCase());
    const used = (target, ambit) => draft.loadout.filter(x => x.target === target && x.ambit === ambit).reduce((n, x) => n + (num(x.want) || 0), 0);

    /* What the edit does to who holds it, and what that is worth asking about. */
    function outcome() {
      const L = holders(base.id), was = A.effect(L), will = A.effect(L, null, draft.capabilities), lost = was.alpha === null ? 0 : was.alpha - will.alpha, broken = Live.day() ? will.broken - was.broken : 0;
      return { L, was, will, words: broken > 0 ? 'YES, END ' + many(broken, 'run').toUpperCase() : lost > .2 ? 'YES, LOSE ' + gpd(lost) : will.open - was.open >= 100 ? 'YES, LEAVE ' + ore(will.open - was.open) + ' ORE OPEN' : '' };
    }
    async function save() {
      saving = true; told = null; paintMid(true);
      try {
        const op = await me(), d = changes().length, w = heavier();
        if (copy || d) {
          const next = clone(draft); if (copy) { next.id = slugFor(name, all().map(p => p.id)); next.label = name.trim(); } else if (name !== short(base)) next.label = name.trim() + (tail(base) ? ' — ' + tail(base) : '');
          await S.saveProfile(base, next, op); if (copy) { gone = true; mem.id = next.id; await A.read('profiles', true); return void (ctx.alive() && window.Shell.go(at(next.id))); }
        }
        if (w) { const r = await S.saveReplicationMix({ operator: op, before: all().map(p => ({ id: p.id, weight: p.replication_weight })), rows: [{ id: base.id, weight }] }, () => {}), bad = r.rows.find(x => x.state !== 'Confirmed'); if (bad) throw Error(bad.error || 'The share was not confirmed.'); }
        base = null; await A.read('profiles', true); readCap(); told = ['Saved', 'accent'];
      } catch (e) { told = [err(e), 'destructive']; await A.read('profiles', true); }
      saving = false; if (ctx.alive()) paint(true);
    }

    function paintList() {
      const L = all(), W = weights(), rows = A.rows(), k = JSON.stringify([L.map(p => [p.id, p.label, p.replication_weight, holders(p.id).length]), rows.length, mem.id, copy, A.data.profiles.err]); if (k === sig.list) return; sig.list = k;
      if (!L.length) { list.replaceChildren(A.data.profiles.err ? A.failed('profiles') : K.loading('READING BEHAVIOURS')); return; }
      const kids = L.slice().sort((p, q) => holders(q.id).length - holders(p.id).length).map(p => {
        const n = holders(p.id).length, on = p.id === mem.id, x = door('bh-b' + (on ? ' wr-on' : ''), short(p) + ', ' + many(n, 'replicant'), () => window.Shell.go(at(p.id))), w = el('span', 'fr-words'), nm = K.L(K.up(short(p))), first = (doc(p).loadout || []).find(q => q.type_name !== 'Command Ship'), wt = num(p.replication_weight) || 0;
        nm.classList.add('el'); nm.title = short(p); if (on) x.setAttribute('aria-current', 'page'); const bar = el('span', 'fr-bar'), i = el('b'); i.style.width = (W ? wt / W * 100 : 0) + '%'; bar.append(i);
        const line = el('span', 'bh-sh'); line.append(bar, small(W && wt ? Math.round(wt / W * 100) + '%' : '—', 'hint'), ...(kept.has(p.id) && p.id !== mem.id ? [small('Unsaved', 'accent')] : p.builtin ? [] : [small('Yours', 'accent')])); w.append(nm, small(many(n, 'replicant'), 'hint'), line);
        x.append(A.ship(first ? first.type_name : 'Command Ship', 44), w); return x;
      });
      const known = L.reduce((n, p) => n + holders(p.id).length, 0); if (rows.length > known) kids.push(small(n0(rows.length - known) + ' with none of these', 'hint'));
      if (base && !copy) { const x = button('COPY IT', 'secondary', () => window.Shell.go(at(base.id) + '/copy')); x.classList.add('bh-copy'); kids.push(K.sp(), x); }
      if (!more) { const x = button('MAKE MORE', 'primary', () => window.Shell.go('#armada/behaviours/more')); x.classList.add('bh-copy', 'bh-make'); kids.push(x); }
      list.replaceChildren(...kids);
    }

    /* The picked replicants, and what giving them this behaviour comes to. */
    function givable() { if (!A.pick() || copy || !base) return []; return A.picked().filter(r => A.beh(r) !== base.id && A.beh(r) !== 'founder'); }
    function readGive() {
      const L = givable(), key = base && L.length ? base.id + '/' + L.length + '/' + L[0].player_id : ''; if (key === give.key) return; give = { key, v: null, err: null };
      if (key) Promise.resolve(S.preview(L.map(r => r.player_id), base.id)).then(v => { if (give.key === key) { give.v = v; if (ctx.alive()) paintMid(true); } }, e => { if (give.key === key) { give.err = err(e); if (ctx.alive()) paintMid(true); } });
    }
    async function assign() {
      const L = givable(), n = L.length; saving = true; back = null; told = ['Giving it to ' + n0(n), 'hint']; paintMid(true);
      try {
        const seen = new Map((await S.armada()).rows.map(x => [x.player_id, x.profile || x.behaviour || x.role]));
        const r = await S.assign({ operator: await me(), target: base.id, rows: L.map(x => ({ id: x.player_id, before: seen.get(x.player_id) })) }, rep => { const d = rep.rows.filter(x => x.state === 'Confirmed').length; if (ctx.alive()) { told = [n0(d) + ' of ' + n0(n), 'hint']; const y = mid.querySelector('[data-told]'); if (y) y.textContent = told[0]; } });
        const d = r.rows.filter(x => x.state === 'Confirmed').length, bad = r.rows.find(x => x.state !== 'Confirmed'); { const was = new Map(); for (const x of r.rows) if (x.state === 'Confirmed' && x.before) was.set(x.before, (was.get(x.before) || []).concat(x.id)); if (was.size) back = { was, from: base.id }; }
        told = bad ? [n0(d) + ' of ' + n0(n) + '. ' + (bad.error || 'The rest were not tried.'), 'destructive'] : [short(base) + ' for ' + n0(d), 'accent'];
      } catch (e) { told = [err(e), 'destructive']; }
      saving = false; Live.poke('roster'); if (ctx.alive()) paint(true);
    }

    /* Each goes back to the behaviour it had. */
    async function giveBack() {
      const b = back; back = null; saving = true; told = ['Giving them back', 'hint']; paintMid(true);
      try { let n = 0; for (const [target, ids] of b.was) { const r = await S.assign({ operator: await me(), target, rows: ids.map(id => ({ id, before: b.from })) }, () => {}), bad = r.rows.find(x => x.state !== 'Confirmed'); n += r.rows.filter(x => x.state === 'Confirmed').length; if (bad) throw Error(n0(n) + ' went back. ' + (bad.error || 'The rest were not tried.')); } told = ['Undone for ' + n0(n), 'accent']; } catch (e) { told = [err(e), 'destructive']; }
      saving = false; Live.poke('roster'); if (ctx.alive()) paint(true);
    }

    function paintMid(force) {
      if (!base) { const w = all().length ? K.empty('NO SUCH BEHAVIOUR') : A.data.profiles.err ? A.failed('profiles') : K.loading('READING BEHAVIOURS'); if (sig.mid !== w.textContent) { sig.mid = w.textContent; mid.replaceChildren(w); } return; }
      const typing = mid.contains(document.activeElement) && document.activeElement.tagName === 'INPUT' && document.activeElement.type !== 'checkbox';
      const out = outcome(), k = JSON.stringify([base.id, draft, weight, sel, mem.ambit, saving, told, ask, out.L.length, out.was, out.will, give.key, !!give.v, give.err, weights(), copy, cat().length]);
      if (!force && (k === sig.mid || typing)) { if (typing) foot(out); return; } sig.mid = k;
      const ed = edits() && !saving, redraw = () => paintMid(true), kids = [], refresh = () => { sig.mid = ''; foot(outcome()); };
      /* Heading: its name, what it is for, and giving it to who is picked. */
      const hd = el('div', 'bh-hd'); if (ed) { const f = K.input(copy ? 'Name of the copy' : 'Name', copy ? 'NAME IT' : 'NAME', name, v => { name = v; refresh(); }); f.classList.add('bh-name'); hd.append(f); } else { const n = el('span', 'cm-mid el', K.up(short(base))); n.title = short(base); hd.append(n); }
      const about = face(copy ? 'A copy of ' + short(base) : tail(base) ? low(tail(base)) : '', 'hint'); about.classList.add('el'); about.title = tail(base); hd.append(about, K.sp()); kids.push(hd);
      const L = givable(); if (A.pick() && !copy) {
        const g = el('div', 'bh-give'), e = give.v && Array.isArray(give.v.effect) ? give.v.effect : [], w = el('span', 'fr-words'), n = K.L(n0(A.picked().length) + ' PICKED'), was = A.effect(L), will = A.effect(L, null, doc(base).capabilities || {}), less = was.alpha !== null && will.alpha < was.alpha - .005, moves = was.alpha !== null && Math.abs(will.alpha - was.alpha) >= .005 ? ['Alpha ' + gpd(was.alpha) + ' to ' + gpd(will.alpha)] : [], ends = Live.day() ? will.broken - was.broken : 0, t = face(!L.length ? 'They have it already' : give.err || (give.v ? (ends > 0 ? ['Ends ' + many(ends, 'run')] : []).concat(moves, e.map(q => low(q.label) + ' ' + q.value)).join(', ') || 'Nothing else changes' : 'Reading what changes'), give.err ? 'destructive' : less || ends > 0 || e.some(q => q.warn) ? 'warning' : 'hint');
        t.classList.add('wr-two'); t.title = t.textContent; w.append(n, t); g.append(w, K.sp()); const y = button(ask && ask.key === 'give' ? ask.words || 'YES, GIVE IT TO ' + n0(L.length) : 'GIVE IT TO ' + n0(L.length), 'primary', () => twice('give', ends > 0 ? 'YES, END ' + many(ends, 'run').toUpperCase() : '', assign, redraw)); if (!L.length || !give.v || saving) K.disable(y, true); const z = door('wr-door', 'Pick nobody', () => { A.choose(null); give.key = ''; paint(true); }); z.append(K.ic('close', 'md', 'hint')); g.append(y, z); kids.push(g);
      }
      /* Builds, first to last. */
      const total = draft.loadout.reduce((n, x) => n + (num(x.want) || 0), 0), draw = draft.loadout.reduce((n, x) => { const t = cat().find(q => q.name === x.type_name); return n === null || !t || num(t.draw) === null ? null : n + num(t.draw) * x.want; }, 0);
      const bh = el('div', 'bh-line'); bh.append(small('Builds, in this order', 'hint'), K.sp(), small(many(total, 'struct') + (draw ? ', ' + kw(draw) : ''), 'hint'), ...(((base.preview || {}).blind || []).length && !changes().includes('builds') ? [small('Nothing hits ' + base.preview.blind.join(', '), 'warning')] : [])); kids.push(bh);
      const strip = el('div', 'bh-strip');
      draft.loadout.forEach((x, i) => { const y = door('bh-tile' + (i === sel ? ' wr-on' : ''), (i + 1) + ', ' + x.want + ' ' + x.type_name + ', ' + x.ambit, () => { sel = sel === i ? -1 : i; redraw(); }); y.title = x.type_name + ', ' + x.ambit; { const t = small(x.type_name, 'hint'), hd = el('span', 'bh-th'); t.classList.add('bh-nm'); hd.append(small(String(i + 1), 'hint'), K.sic(x.ambit, 'sm')); y.append(hd, A.ship(x.type_name, 36), t, ...(x.want > 1 ? [K.L('×' + x.want)] : [])); } if (!ed) K.disable(y, true); strip.append(y); });
      if (!draft.loadout.length) strip.append(small('Builds nothing', 'warning')); kids.push(strip);
      if (ed) {
        const x = draft.loadout[sel], t = x && cat().find(q => q.name === x.type_name), row = el('div', 'bh-line'), act = (w, f, off) => { const y = button(w, 'secondary', () => { f(); redraw(); }); if (off) K.disable(y, true); row.append(y); };
        if (x) { const n = face(x.type_name); n.classList.add('el'); row.append(n, K.sp()); act('EARLIER', () => { draft.loadout.splice(sel, 1); draft.loadout.splice(--sel, 0, x); }, sel === 0); act('LATER', () => { draft.loadout.splice(sel, 1); draft.loadout.splice(++sel, 0, x); }, sel === draft.loadout.length - 1); act('ONE MORE', () => { x.want++; }, (t && t.one_per_player) || used(x.target, x.ambit) >= slots()); act(x.want > 1 ? 'ONE FEWER' : 'REMOVE', () => { if (x.want > 1) x.want--; else { draft.loadout.splice(sel, 1); sel = -1; } }); }
        else {
          row.append(small('Add', 'hint')); for (const am of AMBITS) { const y = door('bh-am' + (mem.ambit === am ? ' wr-on' : ''), 'Add in ' + am, () => { mem.ambit = am; redraw(); }); y.setAttribute('aria-pressed', String(mem.ambit === am)); y.append(K.sic(am, 'sm'), K.L(K.up(am))); row.append(y); }
          row.append(K.sp(), small('Fleet ' + used('fleet', mem.ambit) + ' of ' + slots() + ', planet ' + used('planet', mem.ambit) + ' of ' + slots(), 'hint'));
        }
        kids.push(row);
        const add = el('div', 'bh-add'); for (const q of cat().filter(q => (q.ambits || []).includes(mem.ambit))) { const have = draft.loadout.find(z => z.type_name === q.name && z.ambit === mem.ambit && z.target === q.target), full = used(q.target, mem.ambit) >= slots() || (q.one_per_player && draft.loadout.some(z => z.type_name === q.name)), y = door('bh-type', 'Add ' + q.name, () => { if (have) have.want++; else draft.loadout.push({ target: q.target, ambit: mem.ambit, type_name: q.name, want: 1 }); redraw(); }); y.title = q.name + (num(q.draw) ? ', ' + kw(q.draw) : ''); y.append(A.ship(q.name, 32)); if (full) K.disable(y, true); add.append(y); } kids.push(add);
      }
      if (cat().some(q => Array.isArray(q.hits))) {
        const row = el('div', 'bh-line bh-hits'); row.append(small('Ships that can hit', 'hint')); for (const am of AMBITS) { const n = draft.loadout.reduce((m, x) => { const t = cat().find(q => q.name === x.type_name); return m + (t && t.target === 'fleet' && ((t.hits || []).includes(am) || ((t.hits || []).includes('own') && x.ambit === am)) ? x.want : 0); }, 0), y = el('span', 'bh-hit'); y.append(K.sic(am, 'sm'), K.L(n0(n), n ? '' : 'warning')); y.title = am; row.append(y); } kids.push(row);
      }
      const grid = el('div', 'bh-set'), set = (words, ctl) => { const r = el('div', 'od-set'); r.append(face(words), K.sp(), ctl); grid.append(r); };
      for (const [c1, words] of CAPS) { if (ed) { const x = K.chk('', draft.capabilities[c1] === true, v => { draft.capabilities[c1] = v; redraw(); }); x.querySelector('input').setAttribute('aria-label', words); set(words, x); } else set(words, K.L(draft.capabilities[c1] ? 'YES' : 'NO', draft.capabilities[c1] ? 'accent' : 'hint')); }
      const step = (words, o, f, max, scale, unit) => { const v = Math.round((num(o[f]) || 0) * (scale || 1) * 100) / 100; set(words, ed ? K.step(v, words, x => { o[f] = x / (scale || 1); refresh(); }, 0, max) : K.L(n0(v) + (unit || ''))); };
      if (!copy) { const W = weights() - (num(base.replication_weight) || 0) + weight, x = K.step(weight, 'Weight among new ones', v => { weight = v; refresh(); }, 0, 100); set('Weight among new ones' + (W ? ', ' + Math.round(weight / W * 100) + '%' : ''), x); }
      /* How it guards, and how like a person it plays: under one door where the window is short. */
      const all4 = document.documentElement.dataset.tall === 'full', shown = all4 || mem.fine, lm = draft.limits || {};
      if (!all4) { const y = door('wr-door bh-more-set', 'Guards and pauses', () => { mem.fine = !mem.fine; redraw(); }); y.setAttribute('aria-expanded', String(mem.fine)); y.append(K.L(mem.fine ? 'FEWER SETTINGS' : 'GUARDS AND PAUSES', 'accent')); grid.append(y); }
      if (shown) { step('Guards on its first struct', draft.defence, 'guards_on_primary', slots() * 4); step('Guards on its blocker', draft.defence, 'guards_on_blocker', slots() * 4); step('Differs by, 0 to ' + (num(lm.temperature_max) || 5), draft.temperament, 'temperature', num(lm.temperature_max) || 5); step('Mistakes, %', draft.temperament, 'mistake_rate', Math.round((num(lm.mistake_rate_max) || 1) * 100), 100); step('Pauses from, ms', draft.temperament, 'hesitate_min_ms'); step('Pauses to, ms', draft.temperament, 'hesitate_max_ms'); }
      kids.push(grid, K.sp(), el('div', 'od-foot bh-foot')); const top = mid.scrollTop; mid.replaceChildren(...kids); mid.scrollTop = top; foot(out);
    }
    function foot(out) {
      const f = mid.querySelector('.bh-foot'); if (!f) return; const d = changes().length, w = heavier(), n = out.L.length, kids = [];
      const mk = el('span', 'fr-words'); if (!copy && n) { const same = out.was.alpha === out.will.alpha && out.was.open === out.will.open && out.was.raiders === out.will.raiders; mk.append(small(many(n, 'replicant') + ' make', 'hint'), face(gpd(out.will.alpha) + ', ' + ore(out.will.open) + ' ore open, ' + many(out.will.raiders, 'raider') + (same ? '' : '. Now ' + gpd(out.was.alpha) + ', ' + ore(out.was.open) + ', ' + n0(out.was.raiders)), out.words ? 'warning' : '')); for (const x of mk.children) x.classList.add('el'); }
      kids.push(mk, K.sp()); if (told) { const x = face(told[0], told[1]); x.dataset.told = '1'; x.classList.add('el'); x.title = told[0]; kids.push(x); }
      if (taken()) { const x = face('That name is taken', 'warning'); x.classList.add('el'); kids.push(x); }
      const go = (t, tone, act, off) => { const x = button(t, tone, act); if (off || saving) K.disable(x, true); kids.push(x); }, redraw = () => foot(outcome());
      if (copy) { go('CANCEL', 'secondary', () => window.Shell.go(at(base.id))); go(saving ? 'SAVING' : 'SAVE COPY', 'primary', save, !name.trim() || taken() || !draft.loadout.length); }
      else {
        if (back && !d && !w && !saving) go('UNDO', 'secondary', giveBack);
        if (!base.builtin && !d && !w) go(ask && ask.key === 'del' ? 'YES, DELETE IT' : n ? 'HELD BY ' + n0(n) : 'DELETE', n ? 'secondary' : 'destructive', () => { if (n) { A.choose({ group: base.id, label: short(base) }); return window.Shell.go('#armada/field'); } twice('del', '', async () => { try { await S.deleteProfile(base, await me()); mem.id = null; base = null; await A.read('profiles', true); window.Shell.go('#armada/behaviours'); } catch (e) { told = [err(e), 'destructive']; redraw(); } }, redraw); });
        if (d || w) { go('CLEAR', 'secondary', () => { base = null; told = null; ask = null; paint(true); }); const words = d ? out.words : ''; go(saving ? 'SAVING' : ask && ask.key === 'save' ? words || 'SAVE' : d ? 'SAVE TO ' + n0(n) : 'SAVE WEIGHT', ask && ask.key === 'save' ? 'destructive' : 'primary', () => (words ? twice('save', words, save, redraw) : save()), !name.trim() || taken() || !draft.loadout.length); }
      }
      f.replaceChildren(...kids);
    }

    function paintSide() {
      const v = cap.v; if (side.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return sideFoot();
      const k = JSON.stringify([v && [v.replicants, v.queue, v.room_now, v.room_reason, v.config, v.energy, v.snapshots, v.order_held, v.births_24h, (v.incubating || []).length], cap.err, lim, mem.count, ask, saving, told && told[2]]); if (k === sig.side) return; sig.side = k;
      const hd = el('div', 'bh-tag'); hd.append(K.L('MORE REPLICANTS')); if (!v) { side.replaceChildren(hd, cap.err ? K.failed(Error(cap.err)) : K.loading('READING')); return; }
      const cfg = v.config || {}, e = v.energy || {}, base0 = { ceiling: num(cfg.ceiling) || 0, max_per_round: num(cfg.max_per_round) || 0, interval_secs: cfg.interval_secs, min_share_mw: cfg.min_share_mw }; if (!lim) lim = { ...base0 };
      const fits = num(e.supportable_more), on = cfg.enabled === true, held = v.order_held === true, q = num(v.queue) || 0, inc = v.incubating || [], kids = [hd], row = (w, sub, ctl, t) => { const r = el('div', 'od-set'), x = el('span', 'fr-words'); x.append(face(w), ...(sub ? [small(sub, t || 'hint')] : [])); r.append(x, K.sp(), ctl); kids.push(r); };
      const top = el('div', 'od-sum'); top.append(figure(el('span', 'cm-big'), n0(v.replicants)), small('Now' + (num(v.births_24h) ? ', ' + n0(v.births_24h) + ' in 24 h' : ''), 'hint')); kids.push(top);
      /* The app makes no more than there is power for, nor past its ceiling: the rest wait. */
      const spare = lim.ceiling ? Math.max(0, base0.ceiling - num(v.replicants)) : null, tight = base0.ceiling && spare !== null && (fits === null || spare < fits), least = tight ? spare : fits, waits = () => (least === null ? '' : mem.count <= least ? (tight ? n0(least) + ' to its ceiling' : 'Power for ' + n0(least)) : (least ? n0(mem.count - least) : 'All') + ' will wait: ' + (tight ? 'ceiling of ' + n0(base0.ceiling) : least ? 'power for ' + n0(least) : 'no power to spare'));
      row('Make', waits() || ' ', K.step(mem.count, 'How many to make', x => { mem.count = x; if (ask && ask.key === 'make') ask = null; const y = side.querySelector('[data-waits]'); if (y) { y.textContent = waits(); const over = least !== null && mem.count > least; y.classList.toggle('sui-text-warning', over); y.classList.toggle('sui-text-hint', !over); } sig.side = ''; side.querySelector('[data-split]')?.replaceWith(splitOf()); sideFoot(); }, 1, 50), least !== null && least < mem.count ? 'warning' : ''); kids[kids.length - 1].querySelector('.fr-words').lastChild.dataset.waits = '1'; kids[kids.length - 1].querySelector('.fr-words').lastChild.classList.add('wr-two'); kids.push(splitOf());
      const flip = button(held ? 'RESUME' : on ? 'TURN OFF' : 'TURN ON', on && !held ? 'secondary' : 'primary', () => run(async op => { if (held) await S.resumeOrders(['replicate']); else await S.setReplicateSwitch(op, on, !on, ctx.alive); return held ? 'Resumed' : on ? 'Off' : 'On'; }));
      row('By itself', held ? 'Held' : on ? num(cfg.interval_secs) ? 'A round every ' + wait(cfg.interval_secs) : 'On' : 'Off', flip, held ? 'warning' : '');
      row('Stops at', lim.ceiling ? ' ' : 'No ceiling', K.step(lim.ceiling, 'Stops at', x => { lim.ceiling = x; if (ask && ask.key === 'limits') ask = null; const y = side.querySelector('[data-top]'); if (y) y.textContent = x ? ' ' : 'No ceiling'; sideFoot(); }, 0)); kids[kids.length - 1].querySelector('.fr-words').lastChild.dataset.top = '1'; row('Most in a round', '', K.step(lim.max_per_round, 'Most in a round', x => { lim.max_per_round = x; sideFoot(); }, 0));
      if (q || inc.length) { const x = el('div', 'od-out'); x.append(K.L(n0(Math.max(q, inc.length)) + ' ON THE WAY', 'accent')); kids.push(x); for (const j of inc.slice(0, 4)) { const y = el('div', 'od-line'), n = face(j.name + ', ' + A.behName(j.snapshot)); n.classList.add('el'); y.append(n, small(K.ago(j.started_ms).toLowerCase(), 'hint')); kids.push(y); } }
      kids.push(K.sp(), el('div', 'bh-go')); side.replaceChildren(...kids); side.dataset.was = JSON.stringify(base0); sideFoot();
    }
    function splitOf() {
      const x = el('div', 'bh-split'), got = births((cap.v && cap.v.snapshots) || [], mem.count), bar = el('div', 'ar-mix'); x.dataset.split = '1';
      got.forEach(([, n], i) => { const y = el('i', 'bh-c' + i % 4); y.style.flexGrow = n; bar.append(y); }); x.append(bar); got.forEach(([id, n], i) => { const y = el('div', 'od-line'), d = el('i', 'ar-sw bh-c' + i % 4); const w = face(A.behName(id)); w.classList.add('el'); y.append(d, w, K.sp(), K.L(n0(n))); x.append(y); }); if (!got.length) x.append(small('No behaviour has a weight', 'warning')); return x;
    }
    let said = null;
    async function run(f) { said = ['Working', 'hint']; saving = true; sideFoot(); try { said = [await f(await me()), 'accent']; } catch (e) { said = [err(e), 'destructive']; } saving = false; await A.read('config', true); Live.poke('orders'); lim = null; sig.side = ''; await readCap(); if (ctx.alive()) { sig.side = ''; paintSide(); sideFoot(); } }
    function sideFoot() {
      const f = side.querySelector('.bh-go'), v = cap.v; if (!f || !v || !lim) return; const was = JSON.parse(side.dataset.was), dirty = lim.ceiling !== was.ceiling || lim.max_per_round !== was.max_per_round, why = { energy: 'Power is full', chain: 'The station is full', ceiling: 'At its ceiling', hashing: 'Hashing is busy: they wait their turn', bridge: 'The signer is down' }[v.room_reason], kids = [];
      if (said) { const x = face(said[0], said[1]); x.classList.add('wr-two'); kids.push(x); } else if (v.room_now === 0 && why) kids.push(small(why, 'warning'));
      const add = (t, tone, act) => { const x = button(t, tone, act); if (saving) K.disable(x, true); kids.push(x); return x; };
      if (dirty) { const r = el('div', 'bh-line'); add('CLEAR', 'secondary', () => { lim = null; sig.side = ''; paintSide(); }); const open0 = was.ceiling && !lim.ceiling, keep = () => run(async op => { await S.saveReplicationLimits(op, was, { ...lim }, ctx.alive); return 'Saved'; }), sure0 = open0 && ask && ask.key === 'limits'; add(sure0 ? 'YES, NO CEILING' : 'SAVE LIMITS', sure0 ? 'destructive' : 'primary', () => (open0 ? twice('limits', '', keep, sideFoot) : keep())); r.append(...kids.splice(-2)); kids.push(r); }
      const sure = ask && ask.key === 'make', go = add((sure ? 'YES, MAKE ' : 'MAKE ') + n0(mem.count), 'primary', () => twice('make', '', () => run(async op => { const r = await S.queueBirths({ request_id: crypto.randomUUID(), operator: op, count: mem.count, dry_run: v.config.dry_run === true }); if (!r || !r.accepted) throw Error('It was not confirmed. Look at the queue before trying again.'); return many(r.accepted.count, 'replicant') + ' on the way'; }), sideFoot)); if (v.order_held) K.disable(go, true); f.replaceChildren(...kids);
    }
    function paint(force) { if (!ctx.alive()) return; open(); readGive(); paintList(); paintMid(force); paintSide(); }
    A.follow(ctx, ['profiles', 'players', 'pace', 'config'], () => paint(false));
  }
  A.behaviours = behaviours; A.pure.births = births; A.pure.slugFor = slugFor;
})();
