/* Structs Desktop — a player's page and a planet's: who they are and what to do at the left, their ships and their works on
 * the ground at the right, and under it what each ship can hit, who you could send, and what has passed between you.
 *
 * dossier.js and objects.js read and sign; this file lays the page out (`frame`) and draws its first tab (`player`, `planet`).
 * The other tabs draw into the same place.
 */
(function () {
  'use strict';
  const K = window.Kit, S = window.ConsoleServices, Live = window.ConsoleLive, F = window.ConsoleFrame, Field = window.ConsoleField, Odds = window.ConsoleOdds;
  const { chunk, scr, panel, door, learn, nameOf, faceOf, tagOf, own, figure } = window.ConsoleParts;
  const el = K.el, num = Live.pure.num, { s: small, face, n0 } = F, War = () => window.ConsoleWar;
  const low = t => { t = String(t || ''); return t ? t[0].toUpperCase() + t.slice(1).toLowerCase() : ''; };
  const row = (cls, ...kids) => { const r = el('div', cls); K.add(r, kids); return r; };
  const ore = v => (v === null || v === undefined ? '—' : window.StructsUnits ? window.StructsUnits.fmtScale(v, 'ore') : n0(v));
  const pct = p => (p === null || p === undefined ? '—' : Math.round(p * 100) + '%');
  const LIVE = ['initiated', 'shieldsVulnerable', 'ongoing'];

  /* ── The two sides of the page ── */
  function frame(root, p) {
    const a = chunk('pg-idc'), b = chunk('pg-bodyc', true), id = scr('pg-id'), nav = scr('pg-nav'), body = scr('pg-body'), figs = el('div', 'pg-figs'), links = el('div', 'pg-links'), send = el('div', 'pg-send');
    /* What is known scrolls when it must; what can be done always stands in view under it. */
    const know = el('div', 'pg-know'), does = el('div', 'pg-do'); know.append(...[p.trail, p.hero, figs, links, p.foot].filter(Boolean)); does.append(send, p.acts); id.append(know, does); nav.append(p.tabs); body.append(p.body);
    a.append(id); b.append(nav, body);
    root.classList.add('cm', 'wr', 'pg'); root.replaceChildren(panel('wr-main', a, b));
    return { figs, links, send };
  }
  /* What is known of them, in the display face: [value, what it is, tone]. One that is not read is a dash, never 0. */
  function figures(slot, list) {
    slot.replaceChildren(...list.filter(Boolean).map(([v, word, tone]) => { const f = el('span', 'pg-fig'), n = figure(el('span', 'cm-big' + (/^[A-Z]{6,}$|^.{7,}$|^\d+ [a-z]{3,}$/i.test(String(v)) ? ' pg-word' : '') + (tone ? ' sui-text-' + tone : '')), v); f.append(n, small(word, 'hint')); f.dataset.fig = word; return f; }));
  }

  /* ── Lists under the ground ── */
  function list(title, rows, o) {
    o = o || {};
    const s = scr('pg-list'), hd = row('sui-screen-info fr-hd', el('span', '', title)), body = el('div', 'pg-rows');
    if (o.end) hd.append(K.sp(), o.end); K.add(body, rows); s.append(hd, body); s.dataset.list = title; body.tabIndex = -1; return s;
  }
  function line(o) {
    const x = o.act ? door('pg-row', o.says || o.name, typeof o.act === 'string' ? () => window.Shell.go(o.act) : o.act) : el('div', 'pg-row');
    const w = el('span', 'fr-words'), t = K.L(o.name, o.tone); t.classList.add('el'); w.append(t); if (o.sub) { const q = o.sub.nodeType ? o.sub : face(o.sub, o.subTone || 'hint'); q.classList.add('el'); q.title = q.textContent; w.append(q); }
    if (o.icon) x.append(o.icon); x.append(w); if (o.end) x.append(o.end.nodeType ? o.end : small(o.end, o.endTone || 'hint')); if (o.act && !o.still) x.append(K.ic('chevron-right'));
    for (const [k, v] of Object.entries(o.data || {})) x.dataset[k] = v;
    return x;
  }
  const none = (text, tone) => row('wr-none pg-none', K.L(text, tone || 'hint'));

  /* A ship, how many, and where its shots land: the reach the chain gives its weapons, its own ground among them. */
  function ships(snap, structs) {
    const X = window.ObjPages, by = new Map();
    for (const u of structs) {
      const t = (window.StructsRef && window.StructsRef.type(u.type_id != null ? u.type_id : u.type_name)) || null, name = (t && t.word) || u.type_name || 'Struct', g = by.get(name) || { name, art: t && t.art, n: 0, up: 0, off: 0, gone: 0, hits: new Set(), armed: false, id: u.id, planet: u.category === 'planet', cmd: !!u.is_command, read: false };
      g.n++; if (u.destroyed) g.gone++; else if (u.online === false) g.off++; else g.up++;
      const ty = ((snap && snap.struct_types) || {})[String(u.type_id)] || null;
      if (ty && num(ty.primary_weapon_ambits) !== null) g.read = true;
      if (ty && X && X.ambitsOf) for (const m of [ty.primary_weapon_ambits, ty.secondary_weapon_ambits]) if (Number(m)) { g.armed = true; for (const a of X.ambitsOf(Number(m))) g.hits.add(a); if (Number(m) & 32 && u.ambit) g.hits.add(u.ambit); }
      by.set(name, g);
    }
    return [...by.values()].sort((a, b) => (b.cmd ? 1 : 0) - (a.cmd ? 1 : 0) || (a.planet ? 1 : 0) - (b.planet ? 1 : 0) || b.n - a.n || (a.name < b.name ? -1 : 1));
  }
  function shipRows(snap, structs) {
    return ships(snap, structs).map(g => {
      const icon = el('span', 'pg-ship'); if (g.art && window.ConsoleAwards && window.ConsoleAwards.art) icon.append(window.ConsoleAwards.art(g.art, 32));
      const hits = Field.AMBITS.filter(a => g.hits.has(a)), all = g.gone === g.n || g.off === g.n, bad = g.gone ? (g.gone === g.n ? 'Destroyed' : n0(g.gone) + ' destroyed') : g.off ? (g.off === g.n ? 'Off' : n0(g.off) + ' off') : '';
      const reach = !g.read ? (g.planet ? 'On the planet' : '\u00a0') : !g.armed ? 'Unarmed' : hits.length === 4 ? 'Hits anywhere' : 'Hits ' + hits.join(', ');
      return line({ icon, name: K.up(g.name) + (g.n > 1 ? ' ×' + g.n : ''), sub: bad ? bad + (all || !g.read ? '' : ', ' + reach.toLowerCase()) : reach, subTone: g.gone ? 'destructive' : g.off ? 'warning' : 'hint', act: () => window.Shell.open(g.id), says: 'Open ' + g.name + ' ' + g.id, data: { ship: g.name, struct: g.id } });
    });
  }

  /* ── The ground: who stands there now ── */
  function ground(ui) {
    const box = scr('wr-stage pg-stage'), cv = el('canvas', 'wr-cv'), tip = el('div', 'cm-tip wr-tip'), note = el('div', 'cm-note'); tip.hidden = true; note.hidden = true; box.append(cv, tip, note); cv.setAttribute('role', 'img');
    const board = Field.board(cv, { pips: true });
    cv.addEventListener('mousemove', e => { const u = board.under(e); tip.hidden = !u; if (!u) return; tip.replaceChildren(row('fr-words', K.L(K.up(u.name)), face(u.dead ? 'Destroyed' : [u.off ? 'Off' : '', u.health !== null ? u.health + (u.max ? ' of ' + u.max : '') + ' health' : '', u.hidden ? 'hidden' : ''].filter(Boolean).join(', ') || ' ', u.dead || u.off ? 'warning' : 'hint'))); const p = board.at(u.id), w = cv.clientWidth; tip.style.left = Math.max(4, Math.min(w - 148, p.x + (p.right ? -148 : p.sz + 4))) + 'px'; tip.style.top = Math.max(4, p.y) + 'px'; });
    cv.addEventListener('mouseleave', () => { tip.hidden = true; }); cv.addEventListener('click', e => { const u = board.under(e); if (u && u.id) window.Shell.open(u.id); });
    ui.ctx.cleanup(() => board.stop());
    return {
      box,
      set(snap, why) {
        const all = ((snap && snap.structs) || []).filter(s => s && s.built !== false), foe = all.filter(s => s.side === 'attacker'), home = all.filter(s => s.side !== 'attacker');
        /* A raid on: raiders at the left. Else the owner's fleet at the left of its own works. */
        const left = foe.length ? foe : home.filter(s => s.category !== 'planet'), right = foe.length ? home : home.filter(s => s.category === 'planet'), keep = u => !u.dead || u.cmd;
        board.set({ left: Field.units(left).filter(keep), right: Field.units(right).filter(keep) });
        cv.setAttribute('aria-label', !snap ? 'Not read' : foe.length ? 'The raiders at the left, the planet at the right' : 'The fleet at the left, the planet at the right');
        K.put(note, why || null); note.hidden = !note.childNodes.length;
      },
    };
  }

  /* ── A raid from here: the raiders worth sending and the button that sends one ── */
  function raiding(ui, slot, o) {
    const W = War(); let D = null, pick = null, drawn = '', was = false;
    if (!W || !Odds) return null;
    const box = list('WHO TO SEND', [none('WEIGHING YOUR RAIDERS')]); let key = '';
    /* A page read again draws a new one of these: the old one falls silent. */
    const alive = () => { if (box.isConnected) was = true; return ui.alive() && (!was || box.isConnected); };
    function paint() {
      if (!alive()) return;
      const p = o.planet, r = Odds.of(p), on = W.there(p), sent = W.sent(p), busy = D.busy(p), told = D.told(p), other = !on && !sent && (W.taken(p) || (o.raided && o.raided())), all = on || sent ? [] : W.choices(p), c = all.find(x => x.who.id === pick) || all[0] || null;
      if (o.told) o.told(r, c, on);
      if (!on && c && !sent) D.want(p, c.who.id); else D.want('', '');
      learn(all.map(x => x.who.id), paint);
      const f = Odds.field(), k1 = JSON.stringify([p, all.map(x => [x.tag, x.who.id, nameOf(x.who.id), !!faceOf(x.who.id), pct(x.odds), W.pure.span(x.lost), W.pure.mins(x.secs)]), c && c.who.id, on && on.mine, sent, busy, r && [r.busy, r.err]]);
      if (k1 !== drawn) {
        drawn = k1; const body = box.querySelector('.pg-rows');
        K.put(body, on || sent ? none(K.up(nameOf(on ? on.mine : sent)) + (on ? ' IS THERE NOW' : busy ? ', SIGNING' : ' IS ON THE WAY'), 'primary')
          : all.length ? all.map(x => { const n = line({ icon: K.pp(faceOf(x.who.id), 32), name: K.up(nameOf(x.who.id)), sub: low(x.tag) + ', ' + W.pure.mins(x.secs) + ', loses ' + W.pure.span(x.lost), end: el('span', 'fr-n', pct(x.odds)), still: true, act: () => { pick = x.who.id; D.clear(p); drawn = ''; paint(); }, says: low(x.tag) + ', ' + nameOf(x.who.id) + ', odds ' + pct(x.odds) + ', ' + W.pure.mins(x.secs) + ', loses ' + W.pure.span(x.lost) + ' ships', data: { raider: x.who.id } }); n.classList.toggle('wr-on', x === c); n.setAttribute('aria-pressed', String(x === c)); return n; })
          : [none(!r || r.busy ? 'WEIGHING YOUR RAIDERS' : r.err ? 'THE FLEETS WERE NOT READ' : f && f.n ? 'EVERY RAIDER IS OUT' : 'NO RAIDER CAN GO', r && !r.busy ? 'warning' : 'hint'), r && r.err ? K.btn('TRY AGAIN', 'secondary', () => { Odds.forget(p); Odds.want([p]); paint(); }) : null]);
      }
      const v = D.plan && D.plan.v, no = D.refused(), weak = c && c.odds < Odds.FLOOR, cost = D.costs(), key2 = JSON.stringify([k1, busy, !!other, D.armed, told, no, cost, !!v]); if (key2 === key) return; key = key2;
      if (busy) { const b0 = K.btn('SIGNING', 'secondary', () => {}); K.disable(b0, true); slot.replaceChildren(b0); return; }
      if (on || sent) { slot.replaceChildren(K.btn('WATCH THE FIGHT', 'primary', () => window.Shell.go('#war/fights/' + p))); return; }
      if (!c) { slot.replaceChildren(); return; }
      const b = K.btn(D.armed ? 'YES, SEND ANYWAY' : 'RAID WITH ' + K.up(nameOf(c.who.id)), D.armed ? 'destructive' : weak || other ? 'secondary' : 'primary', () => D.send(weak || cost.length > 0 || !!other)); K.disable(b, !v || !!no); b.title = b.textContent;
      const words = told ? face(told.words, told.tone) : no ? face(K.places.words(no), 'warning') : other || cost.length ? face([other ? W.WAIT : null, ...cost.map(low)].filter(Boolean).join('. '), 'warning') : face(pct(c.odds) + ' to win, ' + W.pure.mins(c.secs) + ', may lose ' + W.pure.span(c.lost) + ' ships', weak ? 'warning' : 'hint');
      slot.replaceChildren(b, words);
    }
    D = W.signer(alive, paint);
    const offs = [Odds.watch(p => { if (!p || p === o.planet) paint(); }), Live.watch(paint)], again = setInterval(() => { if (!document.hidden) Odds.want([o.planet]); }, 60000);
    ui.ctx.cleanup(() => { offs.forEach(f => f()); clearInterval(again); D.stop(); Odds.stop(); });
    Odds.want([o.planet]); paint();
    return box;
  }

  /* ── What a planet's reading says, for either page ── */
  const cmdOf = (s, owner) => ((s && s.structs) || []).find(u => u && u.is_command && (!owner || u.owner === owner)) || null;
  function cmdWord(s, owner, away) { const c = cmdOf(s, owner); return !s ? ['—'] : c ? (c.destroyed ? ['WRECKED', 'destructive'] : c.built === false ? ['BUILDING', 'warning'] : c.online === false ? ['OFF', 'warning'] : ['UP']) : away ? ['AWAY', 'warning'] : ['NONE', 'warning']; }
  const fleetOf = (s, owner) => ((s && s.structs) || []).filter(u => u && u.category !== 'planet' && !u.destroyed && u.built !== false && u.owner === owner);
  const raided = s => !!s && LIVE.includes(s.raid_status);
  /* THE RAIDS, each way, newest first. */
  function raidRows(rows, id, planetOf) {
    return rows.slice().sort((a, b) => (num(b.updated_ms) || 0) - (num(a.updated_ms) || 0)).slice(0, 30).map(r => {
      const us = r.defender === id || (r.attacker !== id && r.our_side !== 'defender'), got = num(r.seized_ore), won = r.status === 'raidSuccessful';
      const text = r.live ? (us ? 'YOU ARE RAIDING THEM' : 'THEY ARE RAIDING YOU') : r.status === 'demilitarized' ? 'RAID VOIDED' : won ? (us ? 'YOU TOOK ' : 'THEY TOOK ') + (got === null ? 'THE ORE' : ore(got) + ' ORE') : us ? (r.status === 'attackerRetreated' ? 'YOU CALLED IT OFF' : 'THEY HELD') : 'YOU HELD';
      const tone = r.live ? 'warning' : won ? (us ? 'primary' : 'destructive') : null;
      return line({ icon: K.ic('raid'), name: text, tone, sub: K.placeText(r.planet_id), end: r.live ? 'Now' : r.updated_ms ? K.ago(r.updated_ms).toLowerCase() + ' ago' : '—', act: '#war/fights/' + r.planet_id, says: text + ', ' + K.placeText(r.planet_id), data: { raid: r.status || 'live' } });
    });
  }

  window.ConsolePage = { frame, figures, list, line, none, shipRows, ground, raiding, raidRows, cmdOf, cmdWord, fleetOf, raided, ore, pct, low };
})();
