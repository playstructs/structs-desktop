// Moving art plays once (frontend/gifonce.js): r24 K5, CANON r6 "Moving art", V1 frame 8.
//
//   node scripts/harness-tests/gifonce.test.mjs
//
// A looping GIF plays one loop, then rests on its first frame (captured to a canvas from
// the decoded image, or a shipped still); under prefers-reduced-motion it never plays;
// a live scene's Pause (aria-pressed) holds every moving part. Self-contained: no harness
// page needed.
import { JSDOM } from 'jsdom';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { readFileSync } from 'node:fs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = readFileSync(resolve(repo, 'frontend', 'gifonce.js'), 'utf8');
// The rules live with the one page that plays art (the Map Viewer); spaces folded so the checks read the rules, not the layout.
const css = readFileSync(resolve(repo, 'frontend', 'raidview.html'), 'utf8').replace(/\s*([{};:,>])\s*/g, '$1').replace(/;\}/g, '}').replace(/ !important/g, '!important');

let failures = 0;
function check(name, ok, detail) {
  console.log((ok ? '  ok ' : 'FAIL ') + name + (ok || detail == null ? '' : ' — ' + detail));
  if (!ok) failures++;
}
const tick = (ms) => new Promise((r) => setTimeout(r, ms));

// A window whose motion setting we hold, with a canvas that records what it draws.
function world(reduce) {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  const listeners = [];
  const mql = { get matches() { return w.__reduce; }, addEventListener: (_, fn) => listeners.push(fn) };
  w.__reduce = reduce;
  w.matchMedia = (q) => (/reduced-motion/.test(q) ? mql : { matches: false, addEventListener() {} });
  w.__drawn = [];
  w.HTMLCanvasElement.prototype.getContext = function () { const cv = this; return { set imageSmoothingEnabled(v) { cv.__smooth = v; }, drawImage: (img, x, y) => w.__drawn.push({ img, x, y }) }; };
  w.eval(src);
  w.setReduce = (v) => { w.__reduce = v; listeners.forEach((fn) => fn()); };
  return w;
}
// Decode an <img>: give it a size, then fire its load.
function decode(w, img, wd = 32, ht = 32) {
  Object.defineProperty(img, 'naturalWidth', { configurable: true, value: wd });
  Object.defineProperty(img, 'naturalHeight', { configurable: true, value: ht });
  img.dispatchEvent(new w.Event('load'));
}

console.log('— plays once, then rests on its first frame');
{
  const w = world(false), d = w.document;
  const g = w.GifOnce.mount(d, { src: 'img/alpha-infusing.gif', loopMs: 60, alt: 'Infusing' });
  d.body.appendChild(g);
  const run = g.querySelector('img.v-gif-run'), rest = g.querySelector('.v-gif-rest');
  check('the part is .v-gif: the GIF (.v-gif-run) and its still (.v-gif-rest)', g.classList.contains('v-gif') && run && rest && run.getAttribute('src') === 'img/alpha-infusing.gif');
  check('the still is a canvas when no shipped still is named, named for the reader', rest.tagName === 'CANVAS' && rest.getAttribute('role') === 'img' && rest.getAttribute('aria-label') === 'Infusing');
  decode(w, run);
  check('as it decodes, the first frame is captured to the canvas (drawImage of the GIF at 0,0), unsmoothed',
    w.__drawn.length === 1 && w.__drawn[0].img === run && w.__drawn[0].x === 0 && rest.width === 32 && rest.__smooth === false);
  check('…and it plays: not resting during its loop', !g.resting());
  await tick(120);
  check('after one loop (loopMs) it rests on the still (.rest)', g.resting() && g.classList.contains('rest'));
  g.replay();
  check('Replay plays the loop again', !g.resting());
  await tick(120);
  check('…and rests again', g.resting());
  w.setReduce(true);
  g.replay();
  check('Replay under reduced motion does nothing but rest', g.resting());
  w.close();
}

console.log('— reduced motion: the still from the start');
{
  const w = world(true), d = w.document;
  const g = w.GifOnce.mount(d, { src: 'img/focus/target-selected-friendly.gif', still: 'img/focus/focus-friendly.png', loopMs: 60 });
  check('under prefers-reduced-motion it rests at once, before any frame plays', g.resting());
  const rest = g.querySelector('.v-gif-rest');
  check('a shipped still is used as named (an <img>, decorative)', rest.tagName === 'IMG' && rest.getAttribute('src') === 'img/focus/focus-friendly.png' && rest.getAttribute('aria-hidden') === 'true');
  decode(w, g.querySelector('.v-gif-run'));
  await tick(20);
  check('decoding never starts the loop', g.resting());
  check('raidview.html hides the running GIF under reduced motion whatever the class says',
    /@media \(prefers-reduced-motion:reduce\)\{\.v-gif \.v-gif-run\{display:none\}\.v-gif \.v-gif-rest\{display:inline-block\}\}/.test(css));
  w.close();
}

console.log('— turning reduced motion on mid-loop');
{
  const w = world(false), d = w.document;
  const g = w.GifOnce.mount(d, { src: 'img/loading.gif', loopMs: 5000 });
  decode(w, g.querySelector('.v-gif-run'));
  check('playing', !g.resting());
  w.setReduce(true);
  check('the setting changes: it rests at once', g.resting());
  w.close();
}

console.log('— a live scene\'s Pause (WCAG 2.2.2)');
{
  const w = world(false), d = w.document;
  const live = d.body.appendChild(d.createElement('div'));
  live.appendChild(w.GifOnce.mount(d, { src: 'img/focus/focus-move.gif', loopMs: 5000 }));
  const btn = live.appendChild(d.createElement('button'));
  w.GifOnce.pause(live, btn);
  check('the scene is .v-live, its control .v-pause named Pause, not pressed', live.classList.contains('v-live') && btn.classList.contains('v-pause') && btn.textContent === 'Pause' && btn.getAttribute('aria-pressed') === 'false');
  btn.click();
  check('pressed: aria-pressed true, the scene .paused', btn.getAttribute('aria-pressed') === 'true' && live.classList.contains('paused'));
  btn.click();
  check('pressed again: released', btn.getAttribute('aria-pressed') === 'false' && !live.classList.contains('paused'));
  check('raidview.html: a paused scene shows its stills and pauses its CSS animation',
    /\.v-gif\.rest \.v-gif-run,\.v-live\.paused \.v-gif-run\{display:none\}/.test(css) && /\.v-live\.paused \*\{animation-play-state:paused!important\}/.test(css));
  w.close();
}

console.log('— the file\'s own rules');
{
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  check('no colour, no third-party code: no hex, no rgba, no import', !/#[0-9a-f]{3,8}\b|rgba?\(|\bimport\b|require\(/i.test(code));
  check('no unsafe markup: nothing reaches innerHTML', !/innerHTML/.test(code));
}

console.log(failures ? `\n${failures} failure(s)` : '\nall ok');
process.exit(failures ? 1 : 0);
