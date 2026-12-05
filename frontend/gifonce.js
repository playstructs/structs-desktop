/* Moving art plays once (frontend/gifonce.js): r24 build item K5, CANON r6 "Moving art",
 * V1 frame 8 note 6.
 *
 * A looping GIF plays one loop, then rests on its first frame. The first frame is captured
 * to a canvas from the decoded image (drawImage as it loads), or a still the webapp ships
 * is shown instead when the caller names one. Under prefers-reduced-motion it never plays:
 * the still shows from the start. A live scene carries a Pause control (WCAG 2.2.2) that
 * holds every moving part inside it (`.v-live.paused`, pixelkit.css).
 *
 *   GifOnce.mount(doc, {src, still, loopMs, w, h, alt, win}) → the `.v-gif` element
 *       .replay()    plays the loop again (nothing under reduced motion)
 *       .resting()   true once it rests on its first frame
 *   GifOnce.pause(live, btn)   wires a Pause toggle (aria-pressed) to a `.v-live` scene
 *   GifOnce.reduced(win)       prefers-reduced-motion, read when asked
 *
 * The art is the webapp's own (frontend/img/…); this file names no colour and no size.
 */
(function (root) {
  'use strict';
  if (root.GifOnce) return;

  function reduced(win) { return !!(win && win.matchMedia && win.matchMedia('(prefers-reduced-motion: reduce)').matches); }

  function mount(doc, o) {
    doc = doc || root.document;
    var win = o.win || doc.defaultView;
    var box = doc.createElement('span');
    box.className = 'v-gif';
    var run = doc.createElement('img');
    run.className = 'v-gif-run';
    run.alt = o.alt || '';
    if (!o.alt) run.setAttribute('aria-hidden', 'true');
    if (o.w) run.width = o.w;
    if (o.h) run.height = o.h;
    box.appendChild(run);

    // The still: a shipped still when there is one, else the first frame on a canvas.
    var rest;
    if (o.still) {
      rest = doc.createElement('img');
      rest.src = o.still;
      rest.alt = o.alt || '';
      if (!o.alt) rest.setAttribute('aria-hidden', 'true');
      if (o.w) rest.width = o.w;
      if (o.h) rest.height = o.h;
    } else {
      rest = doc.createElement('canvas');
      rest.setAttribute('aria-hidden', 'true');
      if (o.alt) { rest.setAttribute('role', 'img'); rest.setAttribute('aria-label', o.alt); rest.removeAttribute('aria-hidden'); }
    }
    rest.className = 'v-gif-rest';
    box.appendChild(rest);

    var timer = null, captured = !!o.still;
    function capture() {
      if (captured || !run.naturalWidth) return;
      var w = o.w || run.naturalWidth, h = o.h || run.naturalHeight;
      rest.width = run.naturalWidth; rest.height = run.naturalHeight;
      rest.style.width = w + 'px'; rest.style.height = h + 'px';
      var ctx = null;
      try { ctx = rest.getContext && rest.getContext('2d'); } catch (e) { ctx = null; }
      if (!ctx) return;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(run, 0, 0);
      captured = true;
    }
    function toRest() { if (timer) { win.clearTimeout(timer); timer = null; } box.classList.add('rest'); }
    function play() {
      if (reduced(win)) { toRest(); return; }
      box.classList.remove('rest');
      if (timer) win.clearTimeout(timer);
      timer = win.setTimeout(toRest, o.loopMs || 1000);
    }
    run.addEventListener('load', function () {
      capture();
      if (!reduced(win)) play();
    });
    if (reduced(win)) box.classList.add('rest');
    run.src = o.src;

    // A change of the motion setting while the art is up: reduce rests it at once.
    var m = win && win.matchMedia ? win.matchMedia('(prefers-reduced-motion: reduce)') : null;
    if (m && m.addEventListener) m.addEventListener('change', function () { if (m.matches) toRest(); });

    box.replay = function () {
      if (reduced(win)) { toRest(); return box; }
      // reassigning the source restarts the loop from its first frame
      var s = run.src; run.src = ''; run.src = s;
      play();
      return box;
    };
    box.resting = function () { return box.classList.contains('rest'); };
    return box;
  }

  /* pause(live, btn): the scene's Pause. Pressed holds every moving part (GIFs rest on their
   * first frame, CSS animation pauses); pressed again lets them go. */
  function pause(live, btn) {
    live.classList.add('v-live');
    btn.classList.add('v-pause');
    btn.setAttribute('aria-pressed', live.classList.contains('paused') ? 'true' : 'false');
    if (!btn.textContent) btn.textContent = 'Pause';
    btn.addEventListener('click', function () {
      var on = btn.getAttribute('aria-pressed') !== 'true';
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      live.classList.toggle('paused', on);
    });
    return btn;
  }

  root.GifOnce = { mount: mount, pause: pause, reduced: reduced };
})(typeof window !== 'undefined' ? window : this);
