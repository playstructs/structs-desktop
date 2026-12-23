/* Structs Desktop — the battlefield: two fleets on the game's own four ambits, ours at the left and theirs at the right.
 *
 *   const b = ConsoleField.board(canvas, { pips: true })
 *   b.set({ left: units, right: units })          who stands there now
 *   b.shots(attacks, { gap, each, done })         play what was fired (spectator.rs `raid-attacks`, mcp_raid_replay `attacks`)
 *   ConsoleField.units(structs, 'attacker')       a snapshot's structs, or SimRaid's, as units
 *   ConsoleField.cast(attacks)                    the ships a finished raid's own shots name: { [owner side]: units }
 *
 * The ground, the ships and the blasts are the webapp's art. A ship loses health when the shot lands, not when it is read.
 */
(function () {
  'use strict';
  const Paint = window.ConsolePaint, C = Paint.colour, num = window.ConsoleLive.pure.num;
  const AMBITS = ['space', 'air', 'land', 'water'], TILE = 64;
  const typeOf = u => (window.StructsRef ? window.StructsRef.type(u) || null : null);
  /* Turret, drill and ripple: the layers the game stands on a hull. */
  const layers = art => { const all = (window.BattleArt && window.BattleArt.ART) || {}; for (const k of Object.keys(all)) if (all[k].dir === art) return all[k]; return { dir: art }; };

  /* id, art, ambit, health, max, off, dead, planet, cmd, side */
  function unit(s, side) {
    const t = typeOf(s.type_id != null ? s.type_id : s.type_name);
    return { id: s.id, name: (t && t.word) || s.type_name || '', art: t ? t.art : null, ambit: AMBITS.includes(s.ambit) ? s.ambit : null, health: num(s.health), max: num(s.max_health), off: s.online === false, dead: !!s.destroyed || num(s.health) === 0,
      hidden: !!s.hidden, planet: s.category === 'planet', cmd: !!s.is_command || !!(t && t.id === 1), side, slot: num(s.slot) || 0, owner: s.owner || '' };
  }
  const units = (structs, side) => (structs || []).filter(s => s && s.id && s.built !== false && (!side || s.side === side)).map(s => unit(s, side));
  /* The hulls a raid's own shots name. A finished raid's fleets are gone, and this is what is left of them. */
  function cast(attacks, attackers) {
    const by = new Map(), put = (id, type, ambit, owner, before) => { if (!id || by.has(id)) return; by.set(id, Object.assign(unit({ id, type_name: type, ambit: String(ambit || '').toLowerCase(), health: before }, ''), { owner, max: null })); };
    for (const a of attacks || []) {
      put(a.attacker_id, a.attacker_type, a.attacker_ambit, a.attacker_player || '', num(a.attacker_health_before));
      for (const s of a.shots || []) put(s.targetStructId, s.targetStructType, s.targetStructOperatingAmbit, s.targetPlayerId || '', num(s.targetHealthBefore));
    }
    /* A shooter's owner is whoever was not shot at by it; the ones hit say theirs. */
    for (const a of attacks || []) { const u = by.get(a.attacker_id), t = (a.shots || []).map(s => s.targetPlayerId).find(Boolean); if (u && !u.owner && t) u.foe = t; }
    const all = [...by.values()], mine = u => (u.owner ? attackers.has(u.owner) : u.foe ? !attackers.has(u.foe) : false);
    return { attackers: all.filter(mine), defenders: all.filter(u => !mine(u)) };
  }

  /* Where each unit stands: a row an ambit, ours from the left edge and theirs from the right, the Command Ship outermost,
     then the fleet, and the planet's own works in front of it. */
  function lay(us, w, h, right) {
    const bh = h / 4, out = new Map();
    for (let r = 0; r < 4; r++) {
      const row = us.filter(u => u.ambit === AMBITS[r]).sort((a, b) => (right ? (a.planet ? 0 : 1) - (b.planet ? 0 : 1) : 0) || (b.cmd ? 1 : 0) - (a.cmd ? 1 : 0) || a.slot - b.slot || (a.id < b.id ? -1 : 1));
      const sz = Math.max(28, Math.min(64, Math.floor(bh - 10))), wide = w * .47, gap = Math.min(sz * 1.02, row.length > 1 ? (wide - sz) / (row.length - 1) : sz);
      row.forEach((u, i) => out.set(u.id, { u, x: Math.round(right ? w - 8 - sz - i * gap : 8 + i * gap), y: Math.round(r * bh + (bh - sz) / 2 - 1), sz, right }));
    }
    return out;
  }
  function ground(x, w, h, again) {
    const bh = h / 4, SPOT = { '1-2': 'top', '2-2': 'middle', '3-2': 'bottom' }, tile = (a, n) => Paint.image('img/tiles/' + a + '/' + a + '-' + n + '-' + SPOT[n] + '-middle.png', again);
    x.fillStyle = C('surface-player-body'); x.fillRect(0, 0, w, h);
    AMBITS.forEach((a, r) => {
      const y0 = Math.round(r * bh), y1 = Math.round((r + 1) * bh);
      /* Sky and stars hang from the foot of their band, ground and sea stand on its head. */
      const up = r < 2, im = tile(a, up ? '2-2' : '1-2'), more = tile(a, '3-2'); if (!im) return;
      x.save(); x.beginPath(); x.rect(0, y0, w, y1 - y0); x.clip();
      for (let i = 0; i * TILE < w; i++) for (let j = 0; j * TILE < y1 - y0; j++) x.drawImage(j && more && !(r === 0) ? more : im, i * TILE, up ? y1 - (j + 1) * TILE : y0 + j * TILE, TILE, TILE);
      x.restore();
    });
  }
  const BOOM = { space: 15, air: 42, land: 30, water: 24 }, HIT = { cannon: 14, gatling: 18, missile: 16, torpedo: 16 };
  const frame = (dir, n, again) => Paint.image('lottie/' + dir + '/images/img_' + n + '.png', again);
  const shape = (type, from, to) => (/submersible|destroyer|cruiser/i.test(type) && (to === 'water' || from === 'water') ? 'torpedo' : /starfighter|interceptor|pursuit/i.test(type) ? 'gatling' : /command|sam|frigate|stealth/i.test(type) ? 'missile' : 'cannon');

  function board(canvas, o) {
    o = o || {};
    let left = [], right = [], at = new Map(), lw = 0, lh = 0, layer = null, queue = [], now = null, words = [], fade = null, onDone = null, gapMs = 500, eachMs = 900, after = null, waited = null;
    const again = () => { layer = null; st.draw(); }, hp = new Map(), dead = new Set(), redraw = () => { if (!now) st.draw(); };
    const relay = (w, h) => { at = new Map([...lay(left, w, h, false), ...lay(right, w, h, true)]); lw = w; lh = h; };
    function ship(x, p, t) {
      const u = p.u, gone = dead.has(u.id), sz = p.sz;
      const shake = now && now.hit === u.id && now.t > .34 && now.t < .62 ? (Math.floor(now.t * 40) % 2 ? 2 : -2) : 0;
      x.globalAlpha = gone ? .3 : u.off ? .55 : u.hidden ? .6 : 1;
      if (o.dim && o.dim(u)) x.globalAlpha *= .4;
      x.save();
      x.translate(p.x + shake, p.y); if (p.right) { x.translate(sz, 0); x.scale(-1, 1); }
      if (u.art) {
        const L = layers(u.art), d = 'img/structs/' + u.art + '/' + u.art + '-', hurt = gone || (hp.get(u.id) != null && u.max && hp.get(u.id) * 2 <= u.max);
        for (const f of (L.bottom || [])) { const im = Paint.image(d + f + '.png', redraw); if (im) x.drawImage(im, 0, 0, sz, sz); }
        const im = Paint.image(d + (hurt ? 'struct-dmg' : 'struct-base') + '.png', redraw); if (im) x.drawImage(im, 0, 0, sz, sz);
        for (const f of (L.top || [])) { const q = Paint.image(d + f + '.png', redraw); if (q) x.drawImage(q, 0, 0, sz, sz); }
      } else { x.strokeStyle = C('border-strong'); x.strokeRect(8.5, 8.5, sz - 17, sz - 17); }
      x.restore(); x.globalAlpha = 1;
      if (o.pips && u.max && !gone) {
        const n = Math.min(12, u.max), v = hp.get(u.id) == null ? u.health : hp.get(u.id), k = Math.max(3, Math.min(5, Math.floor((sz - 6) / n) - 1)), x0 = Math.round(p.x + (sz - n * (k + 1)) / 2), y0 = p.y + sz;
        x.fillStyle = C('surface-player-body'); x.fillRect(x0 - 1, y0 - 1, n * (k + 1) + 1, 5);
        for (let i = 0; i < n; i++) { x.fillStyle = C(i < Math.ceil(v / u.max * n) ? (p.right ? 'accent-destructive' : 'accent-primary') : 'border-subtle'); x.fillRect(x0 + i * (k + 1), y0, k, 3); }
      }
    }
    const mid = p => [p.x + p.sz / 2, p.y + p.sz / 2];
    const st = Paint.stage(canvas, (x, w, h, t) => {
      if (w !== lw || h !== lh) { relay(w, h); layer = null; }
      if (!layer) { layer = document.createElement('canvas'); layer.width = w * 2; layer.height = h * 2; const g = layer.getContext('2d'); if (g) { g.setTransform(2, 0, 0, 2, 0, 0); ground(g, w, h, again); } }
      x.drawImage(layer, 0, 0, w, h);
      step();
      for (const p of at.values()) if (dead.has(p.u.id)) ship(x, p, t);
      for (const p of at.values()) if (!dead.has(p.u.id)) ship(x, p, t);
      if (now) fire(x, now);
      words = words.filter(q => Date.now() - q.at < 1100);
      for (const q of words) { const k = (Date.now() - q.at) / 1100; x.globalAlpha = k > .7 ? (1 - k) / .3 : 1; x.font = "500 16px ExtremeHazard"; x.textAlign = 'center'; x.fillStyle = C('surface-player-body'); for (const [a, b] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) x.fillText(q.text, q.x + a, q.y - k * 16 + b); x.fillStyle = C(q.tone); x.fillText(q.text, q.x, q.y - k * 16); }
      x.globalAlpha = 1;
      if (o.over) o.over(x, w, h, t);
    }, 2);
    /* One blow after another. Each has a shooter and a mark; its health moves as it lands. */
    function step() {
      const T = Date.now();
      if (now) {
        now.t = (T - now.at) / eachMs;
        if (!now.landed && now.t > .34) {
          now.landed = true;
          if (now.after !== null) hp.set(now.hit, now.after);
          if (now.kill) { dead.add(now.hit); }
          const p = at.get(now.hit); if (p) words.push({ at: T, x: mid(p)[0], y: p.y + 8, text: now.miss ? 'MISS' : now.dmg ? '-' + now.dmg : '0', tone: now.miss ? 'text-body' : p.right ? 'accent-primary-active' : 'accent-destructive' });
          if (o.onHit) o.onHit(now);
        }
        if (now.t > (now.kill ? 1.7 : 1)) { waited = T; now = null; }
        return;
      }
      if (queue.length && T - (waited || 0) >= gapMs) { now = queue.shift(); now.at = T; now.t = 0; return; }
      if (!queue.length && onDone && T - (waited || 0) > 700) { const f = onDone; onDone = null; if (after) { const v = after; after = null; b.set(v); } st.moving(false); f(); return; }
      if (!queue.length && !words.length && !onDone) { if (after) { const v = after; after = null; b.set(v); } st.moving(false); }
    }
    function fire(x, n) {
      const a = at.get(n.from), z = at.get(n.hit); if (!z) return;
      const [x1, y1] = n.miss ? [mid(z)[0] + (z.right ? 40 : -40), mid(z)[1] - 26] : mid(z);
      if (a && n.t < .34) {
        const [x0, y0] = mid(a), k = n.t / .34, px = x0 + (x1 - x0) * k, py = y0 + (y1 - y0) * k - Math.sin(k * Math.PI) * (n.kind === 'missile' ? 26 : 8), d = Math.sign(x1 - x0) || 1;
        for (let i = 0; i < (n.kind === 'gatling' ? 4 : 5); i++) { const s = n.kind === 'gatling' ? 13 : 5; x.globalAlpha = 1 - i * .18; x.fillStyle = C(i ? (a.right ? 'text-enemy-highlight' : 'accent-primary-active') : 'text-body'); x.fillRect(Math.round(px - d * i * s) - 2, Math.round(py) - 1, i ? 4 : 6, i ? 2 : 3); }
        x.globalAlpha = 1;
      }
      if (n.t >= .34 && !n.miss) {
        const ambit = z.u.ambit || 'land', big = n.kill && n.t > .5, ms = (n.t - (big ? .5 : .34)) * eachMs, dir = big ? 'destroy_' + ambit : 'impact_horizontal_' + n.kind, count = big ? BOOM[ambit] : HIT[n.kind], i = Math.floor(ms / (big ? Math.min(100, eachMs * 1.2 / count) : 45));
        if (i < count) { const im = frame(dir, i), k = big ? z.sz * 1.6 : z.sz; if (im) { x.save(); x.translate(x1, y1); if (z.right) x.scale(-1, 1); x.drawImage(im, -k / 2, -k / 2, k, k); x.restore(); } }
      }
    }
    const b = {
      set(v) {
        /* What is being played is not overtaken by a newer reading: that one is laid once the last shot has landed. */
        if (now || queue.length) { after = v; return; }
        left = v.left || []; right = v.right || []; hp.clear(); dead.clear();
        for (const u of left.concat(right)) if (u.dead) dead.add(u.id);
        if (lw) relay(lw, lh); st.draw();
      },
      shots(attacks, k) {
        k = k || {}; gapMs = k.gap == null ? 350 : k.gap; eachMs = k.each || 900; onDone = k.done || null; waited = Date.now() - gapMs;
        for (const a of attacks || []) {
          for (const s of a.shots || []) {
            const hit = s.blocked && s.blockedByStructId ? s.blockedByStructId : s.targetStructId, blocked = hit !== s.targetStructId;
            queue.push({ at_ms: num(a.at_ms), from: a.attacker_id, hit, kind: shape(a.attacker_type || '', String(a.attacker_ambit || '').toLowerCase(), String(s.targetStructOperatingAmbit || '').toLowerCase()), miss: !!(s.evaded || s.evadedByPlanetaryDefenses), dmg: num(s.damageDealt != null ? s.damageDealt : s.damage) || 0,
              after: num(blocked ? s.blockerHealthAfter : s.targetHealthAfter), kill: !!(blocked ? s.blockerDestroyed : s.targetDestroyed) });
          }
          const was = num(a.attacker_health_before), is = num(a.attacker_health_after);
          if (was !== null && is !== null && is < was) { const by = (a.shots || []).map(s => s.targetStructId).find(Boolean) || null; queue.push({ at_ms: num(a.at_ms), from: by, hit: a.attacker_id, kind: 'cannon', miss: false, dmg: was - is, after: is, kill: is === 0 }); }
        }
        if (Paint.still()) { for (const q of queue) { if (q.after !== null) hp.set(q.hit, q.after); if (q.kill) dead.add(q.hit); } queue = []; const f = onDone; onDone = null; if (after) { const v = after; after = null; b.set(v); } st.draw(); if (f) f(); return; }
        st.moving(true); st.draw();
      },
      busy: () => !!(now || queue.length), draw: () => st.draw(), moving: v => st.moving(v),
      halt() { queue = []; now = null; words = []; onDone = null; after = null; st.moving(false); },
      stop() { b.halt(); st.stop(); },
      at: id => at.get(id) || null,
      /* What stands under a point, for the pointer's words. */
      under(e) { const r = canvas.getBoundingClientRect(), k = r.width / (canvas.clientWidth || 1) || 1, x = (e.clientX - r.left) / k, y = (e.clientY - r.top) / k; let hit = null; for (const p of at.values()) if (x >= p.x && x <= p.x + p.sz && y >= p.y && y <= p.y + p.sz) hit = p.u; return hit; },
    };
    return b;
  }
  window.ConsoleField = { board, units, cast, lay, AMBITS };
})();
