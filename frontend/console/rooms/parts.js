/* Structs Desktop — the pieces every room on the new frame is built from: bolted panels, plain doors, and the names of the
 * people on the other side of a fight. A room draws once and then changes in place, so these make nodes and nothing else.
 */
(function () {
  'use strict';
  const K = window.Kit, S = window.ConsoleServices, Live = window.ConsoleLive, el = K.el;
  const chunk = (cls, grow) => el('div', 'sui-panel-chunk' + (grow ? ' sui-mod-grow sui-mod-shrink' : '') + (cls ? ' ' + cls : ''));
  const scr = cls => el('div', 'sui-screen sui-screen-full-width' + (cls ? ' ' + cls : ''));
  function panel(cls, ...chunks) {
    const p = el('div', 'sui-panel sui-theme-player ' + cls);
    p.append(el('div', 'sui-panel-edge-left'));
    chunks.forEach((c, i) => { if (i) p.append(el('div', 'sui-panel-connector')); p.append(c); });
    p.append(el('div', 'sui-panel-edge-right'));
    return p;
  }
  const go = h => () => window.Shell.go(h);
  /* A control shut by K.disable does nothing, however it is pressed. */
  const press = (node, act) => { node.addEventListener('click', e => { e.preventDefault(); if (node.getAttribute('aria-disabled') !== 'true') act(e); }); return node; };
  const door = (cls, label, act) => { const a = el('a', cls); a.href = '#'; a.setAttribute('role', 'button'); if (label) a.setAttribute('aria-label', label); return press(a, act); };

  /* The other side of a fight, by name and face: eight ids a read, each asked for once. */
  const people = new Map();
  function learn(ids, then) {
    const all = [...new Set(ids)].filter(id => /^1-\d{1,9}$/.test(String(id || '')) && !people.has(id)).slice(0, 40);
    for (const id of all) people.set(id, null);
    for (let i = 0; i < all.length; i += 8) {
      const want = all.slice(i, i + 8);
      Promise.resolve(S.objectSummaries(want)).then(d => {
        for (const r of (d && d.refs) || []) if (r && r.id) people.set(r.id, { name: String(r.title || '').replace(/\s*·?\s*\b1-\d+\b.*$/, '').trim() || r.id, pfp: r.pfp_attrs || null, tag: (/^\[([^\]]{1,12})\]/.exec(String(r.subtitle || '')) || [])[1] || '' });
        then();
      }).catch(() => { for (const id of want) people.delete(id); });
    }
  }
  const own = id => (Live.rows() || []).find(r => r.player_id === id) || null;
  const nameOf = id => { const o = own(id), p = people.get(id); return o ? o.name : p ? window.Shell.named(p.name, id) : id || ''; };
  const faceOf = id => { const o = own(id), p = people.get(id); return (o && o.pfp_attrs) || (p && p.pfp) || null; };
  const tagOf = id => { const p = people.get(id); return (p && p.tag) || ''; };
  /* A figure in the display face, its unit small beside it (the face has no small letters): 640 g. */
  function figure(node, text) {
    const m = /^([−+-]?[\d.,]+)\s*(g\/day|g\/h|[a-zA-Zµ]{1,2})(\s.*)?$/.exec(String(text));
    if (!m) { node.textContent = text; return node; }
    node.replaceChildren(document.createTextNode(m[1]), el('small', '', m[2]), document.createTextNode(m[3] || '')); return node;
  }
  /* A room's own readings: name → [read, how long an answer stands (ms)]. They are read while a screen follows them, never
     by themselves; `told` hears every change. */
  function reader(reads) {
    const data = {}, flying = new Map(), told = new Set();
    for (const k of Object.keys(reads)) data[k] = { v: null, at: 0, err: null };
    function get(name, now) {
      const d = data[name];
      if (flying.has(name)) return now ? flying.get(name).then(() => get(name, true)) : flying.get(name);
      if (!now && d.at && Date.now() - d.at < reads[name][1]) return Promise.resolve();
      const p = Promise.resolve().then(reads[name][0]).then(v => { if (v === null || v === undefined || v === '') throw Error('No answer.'); d.v = v; d.err = null; }).catch(e => { d.err = String((e && e.message) || e || 'Unavailable'); })
        .then(() => { d.at = Date.now(); flying.delete(name); for (const f of [...told]) f(name); });
      flying.set(name, p);
      return p;
    }
    /* These readings now and again while this screen is open, and the shared state. */
    function follow(ctx, names, paint) {
      const f = () => Live.calm(f, () => { if (ctx.alive()) paint(); }), size = () => setTimeout(f, 0), ask = () => { if (!document.hidden && ctx.alive()) for (const n of names) get(n); };
      told.add(f);
      const off = Live.watch(f), beat = setInterval(ask, 1000);
      window.addEventListener('fr-size', size); document.addEventListener('visibilitychange', ask);
      ctx.cleanup(() => { told.delete(f); off(); clearInterval(beat); window.removeEventListener('fr-size', size); document.removeEventListener('visibilitychange', ask); });
      ask(); f();
    }
    return { data, get, follow };
  }
  window.ConsoleParts = { reader, figure, chunk, scr, panel, go, press, door, learn, nameOf, faceOf, tagOf, own };
})();
