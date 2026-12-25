/* Structs Desktop — small canvas tools for the Console's rooms: the design's own colours, a stage that keeps its size,
 * the game's sprites, and one slow clock for everything that moves.
 *
 *   const s = Paint.stage(canvas, (x, w, h, t) => {…});   s.draw()  again, once    s.moving(true)  12 times a second
 *   Paint.colour('border')    the token's colour as the page has it (never a colour written here)
 */
(function () {
  'use strict';
  const FPS = 12, stages = new Set(), images = new Map(), seen = new Map();
  let timer = null, born = Date.now();
  const still = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  function colour(name) {
    if (seen.has(name)) return seen.get(name);
    const v = getComputedStyle(document.body).getPropertyValue('--' + name).trim();
    /* A token the page does not have draws as nothing, and is not remembered as that. */
    if (!v) return 'transparent';
    seen.set(name, v);
    return v;
  }
  /* Pictures land in a burst, and each one that lands is a reason to draw again: the ones in a burst are one reason.
     (`then` is held once however often it is asked for: a painter that asks again on every draw must not be told twice.) */
  const due = new Set(); let telling = 0;
  const soon = () => { if (!telling) telling = setTimeout(() => { telling = 0; const l = [...due]; due.clear(); for (const f of l) f(); }, 40); };
  function image(src, then) {
    const url = new URL('../' + src, (document.querySelector('script[src*="paint.js"]') || { src: location.href }).src.replace(/rooms\/[^/]*$/, '')).href;
    let r = images.get(url);
    if (!r) { r = { img: new Image(), ok: false, wait: new Set() }; images.set(url, r); r.img.onload = () => { r.ok = true; for (const f of r.wait) due.add(f); r.wait.clear(); soon(); }; r.img.src = url; }
    if (!r.ok && then) r.wait.add(then);
    return r.ok ? r.img : null;
  }
  /* `dense`: canvas pixels to a layout pixel. 1 for things drawn in pixels here; 2 for the game's sprites, whose art is
     twice the size it is shown at. */
  /* A canvas drawn before the pixel face arrived holds the wrong letters: once more when it is here. */
  if (document.fonts && document.fonts.load) document.fonts.load('8px DirectiveZero').then(() => { for (const s of [...stages]) s.draw(); }, () => {});
  function stage(canvas, paint, dense) {
    const k = dense || 1;
    let ctx = null;
    const s = {
      canvas, on: false,
      draw() {
        if (!canvas.isConnected) { stages.delete(s); return; }
        const w = canvas.clientWidth, h = canvas.clientHeight;
        if (!w || !h) return;
        if (canvas.width !== w * k || canvas.height !== h * k) { canvas.width = w * k; canvas.height = h * k; }
        ctx = ctx || canvas.getContext('2d'); if (!ctx) return;
        ctx.setTransform(k, 0, 0, k, 0, 0); ctx.globalAlpha = 1; ctx.imageSmoothingEnabled = k > 1; ctx.clearRect(0, 0, w, h);
        paint(ctx, w, h, still() ? 0 : (Date.now() - born) / 1000);
      },
      moving(on) { s.on = !!on && !still(); run(); },
      stop() { stages.delete(s); run(); },
    };
    stages.add(s);
    if (typeof ResizeObserver === 'function') new ResizeObserver(() => { if (canvas.isConnected) stages.add(s); s.draw(); }).observe(canvas);
    return s;
  }
  /* The clock runs only while something moves and the window is seen. */
  function run() {
    const want = !document.hidden && [...stages].some(s => s.on);
    if (want && !timer) timer = setInterval(() => { for (const s of [...stages]) if (s.on) s.draw(); if (![...stages].some(s => s.on)) run(); }, 1000 / FPS);
    else if (!want && timer) { clearInterval(timer); timer = null; }
  }
  document.addEventListener('visibilitychange', () => { run(); if (!document.hidden) for (const s of [...stages]) s.draw(); });
  window.addEventListener('fr-size', () => setTimeout(() => { for (const s of [...stages]) s.draw(); }, 0));
  window.ConsolePaint = { stage, colour, image, still, count: () => stages.size };
})();
