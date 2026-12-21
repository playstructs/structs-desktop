// The LOOK of the Messages window, measured in a real browser (jsdom lays nothing out). This suite serves frontend/ itself,
// opens the window's own page with the sample data in headless Chrome at 1920×994, 1440×900, 1280×800 and 1024×768, and
// measures what is drawn in #tel against the design's rules (frontend/console/tel.css, Structs.Tel):
//   · type, outside the message box: DirectiveZero on its 8px grid (16, 24 or 32), ExtremeHazard at 16, 24 or 32, Inter 12
//     for fine print, all at whole pixels · in side lists nothing cut without its whole words on hover · in the conversation
//     no name cut · nothing drawn past its card, panel or key · no bar down one side only.
// Every size is a real viewport (a frame of exactly that size), each with five scenes: the busy guild room, a quiet one, a
// guild room with cards opened, a rival's direct line, a room with old results; then with the side screen put on (or off),
// "Tune to…" open and a person's menu open. The probe is checked first on faults planted in the page: it must find each.
// With no Chrome on this machine it says so and passes. It starts its own Chrome and waits for it to end; it touches no other.
// Run from the repo root: node scripts/harness-tests/sx-messages-inventory.test.mjs
import { createServer } from 'node:http';
import { readFileSync, existsSync, readdirSync, mkdtempSync, rmSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { tmpdir } from 'node:os';
import { check, done } from './_sx.mjs';

const ROOT = new URL('../../', import.meta.url).pathname, FE = ROOT + 'frontend/';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.ttf': 'font/ttf', '.otf': 'font/otf', '.woff': 'font/woff', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.json': 'application/json', '.gif': 'image/gif' };
const SIZES = [[1920, 994], [1440, 900], [1280, 800], [1024, 768]];
const at = (n, q) => q + '#comms/0-1/' + encodeURIComponent('!' + n + ':matrix.oh.test');
const SCENES = { busy: at('guild', '?w=1'), plain: at('guild', '?quiet=1'), cards: at('guild', '?raid=1'), crew: at('crew', '?w=1'), real: at('quiet', '?real=1'), rival: '?w=1#comms/dm/1-88' };

/* Runs in the window's own page. It leaves its report on window.__REPORT__. */
function probe() {
  const R = () => document.getElementById('tel'), wait = ms => new Promise(r => setTimeout(r, ms)), norm = t => String(t || '').replace(/\s+/g, ' ').trim();
  const rgbaClear = c => c === 'transparent' || /^rgba\(.*, 0\)$/.test(c);
  /* The message box is the owner's: everything on .tel-line but who a message goes to. */
  const inBox = e => { const l = e.closest('.tel-line'); return !!l && !e.closest('.tel-to'); };
  const shown = e => { const r = e.getBoundingClientRect(), c = getComputedStyle(e); return r.width > 0 && r.height > 0 && c.visibility !== 'hidden' && c.opacity !== '0'; };
  const nameIt = e => (typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\s+/).join('.') : e.tagName.toLowerCase()) + ' "' + norm(e.textContent).slice(0, 44) + '"';
  const clips = c => /hidden|clip/.test(c.overflowX);
  function measure() {
    const root = R(), scale = root.getBoundingClientRect().width / root.offsetWidth || 1;
    const out = { scale, texts: 0, type: [], sideCut: [], nameCut: [], past: [], bars: [], styles: {}, parts: {} };
    for (const k of ['.tel-side', '.tel-main', '.tel-panel', '.tel-log .tel-msg', '.tel-chip', '.tel-card', '.tel-now', '.tel-pin', '[data-switcher]', '.tel-popmenu', '.tel-line']) out.parts[k] = [...root.querySelectorAll(k)].filter(shown).length;
    const add = (list, x) => { if (!list.includes(x)) list.push(x); };
    const edges = r => [r.left, r.top, r.right, r.bottom];
    for (const e of root.querySelectorAll('*')) {
      if (!shown(e) || inBox(e)) continue;
      const c = getComputedStyle(e), own = [...e.childNodes].filter(n => n.nodeType === 3 && n.nodeValue.trim());
      const words = own.map(n => n.nodeValue).join(' ') || (e.tagName === 'INPUT' ? e.value || e.placeholder : '');
      if (words) {
        out.texts++;
        const px = Math.round(parseFloat(c.fontSize) * scale * 100) / 100, face = c.fontFamily.split(',')[0].replace(/["']/g, '').trim();
        out.styles[face + ' ' + px] = (out.styles[face + ' ' + px] || 0) + 1;
        /* A sign on its own (☰ ✕ ↩ ▴) is a drawing, not words. */
        const sign = !/[\p{L}\p{N}]/u.test(words);
        const ok = face === 'DirectiveZero' || face === 'ExtremeHazard' ? [16, 24, 32].includes(px) : face === 'Inter' && (px === 12 || (sign && px === 16));
        if (!ok) add(out.type, face + ' ' + px + ' ' + nameIt(e));
      }
      /* Cut: the words run past a box that hides what does not fit. */
      if (own.length) {
        const rects = own.flatMap(n => { const r = document.createRange(); r.selectNodeContents(n); return [...r.getClientRects()]; }).filter(r => r.width > 0 && r.height > 0);
        let box = e, cut = false;
        while (box && box !== root) { const k = getComputedStyle(box); if (clips(k)) { const b = box.getBoundingClientRect(); const clamp = k.webkitLineClamp && k.webkitLineClamp !== 'none'; if (rects.some(r => r.right > b.right + 1.5 || r.left < b.left - 1.5) || (clamp && box.scrollHeight > box.clientHeight + 1)) cut = true; break; } if (/auto|scroll/.test(k.overflowX)) break; box = box.parentElement; }
        if (cut) {
          const holder = e.closest('[title]'), full = holder ? norm(holder.title).toLowerCase() : '', mine = norm(e.textContent).toLowerCase();
          if (e.closest('.tel-side, .tel-panel, [data-switcher], .tel-popmenu') && !(full && full.includes(mine))) add(out.sideCut, nameIt(e));
          if (e.closest('.tel-main') && e.closest('.tel-name, .cn, .tel-title, .kw')) add(out.nameCut, nameIt(e));
        } else {
          const host = e.parentElement.closest('.tel-chip, .tel-card, .tel-now, .tel-pin, .tel-pinrow, .tel-row, .tel-here, .tel-key, .tel-tab, .tel-popmenu, .tel-float, .tel-tell, .tel-panel, .tel-side, .tel-main') || (e.matches('.tel-key') ? e : null);
          if (host) { const b = edges(host.getBoundingClientRect()), high = host.matches('.tel-chip, .tel-card, .tel-now, .tel-pin, .tel-pinrow, .tel-row, .tel-here, .tel-key, .tel-tell'); for (const r of rects) if (r.right > b[2] + 1.5 || r.left < b[0] - 1.5 || (high && (r.bottom > b[3] + 3 || r.top < b[1] - 3))) { add(out.past, nameIt(e) + ' past ' + nameIt(host).split(' "')[0]); break; } }
        }
      }
      if (e.tagName === 'IMG' && !e.closest('.tel-face, .tel-planet, .tel-target')) { const host = e.closest('.tel-chip, .tel-card, .tel-now, .tel-panel, .tel-side, .tel-main'); if (host) { const r = e.getBoundingClientRect(), b = host.getBoundingClientRect(); if (r.right > b.right + 1.5 || r.left < b.left - 1.5) add(out.past, 'img past ' + nameIt(host).split(' "')[0]); } }
      /* A side painted that its other side is not. (A small corner hook is not a bar: from 14 px tall.) */
      for (const [who, k, h] of [['', c, e.getBoundingClientRect().height], ['::before', getComputedStyle(e, '::before')], ['::after', getComputedStyle(e, '::after')]]) {
        if (who && (k.content === 'none' || k.content === 'normal')) continue;
        const tall = h != null ? h : parseFloat(k.height) || 0; if (tall < 14 || k.borderImageSource !== 'none') continue;
        const L = parseFloat(k.borderLeftWidth) > 0 && k.borderLeftStyle !== 'none' && !rgbaClear(k.borderLeftColor), Rt = parseFloat(k.borderRightWidth) > 0 && k.borderRightStyle !== 'none' && !rgbaClear(k.borderRightColor);
        if (L !== Rt) add(out.bars, 'border on one side: ' + who + nameIt(e));
        for (const sh of (k.boxShadow === 'none' ? [] : k.boxShadow.split(/,(?![^(]*\))/))) { const n = (sh.replace(/rgba?\([^)]*\)/, '').match(/-?[\d.]+px/g) || []).map(parseFloat); if (n.length >= 2 && Math.abs(n[0]) >= 1 && !n[1] && !n[2] && !(n[3] > 0)) add(out.bars, 'shadow on one side: ' + who + nameIt(e)); }
        if (who && k.position === 'absolute' && parseFloat(k.width) <= 6 && parseFloat(k.left) <= 2 && !rgbaClear(k.backgroundColor)) add(out.bars, 'strip down the left: ' + who + nameIt(e));
      }
    }
    return out;
  }
  const press = async (n, ms) => { if (n) n.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); await wait(ms || 400); return !!n; };
  window.__RUN__ = async scene => {
    const rep = { size: [innerWidth, innerHeight], states: {} };
    try {
      for (let i = 0; i < 30 && !(R().querySelector('.tel-side .tel-row') && R().querySelector('.tel-log .tel-msg')); i++) await wait(200);
      await wait(1500); await document.fonts.ready;
      rep.faces = [...document.fonts].filter(f => f.status === 'loaded').map(f => f.family.replace(/["']/g, ''));
      const take = k => { rep.states[k] = measure(); };
      take('open');
      await press(R().querySelector('.tel-main .tel-tab [data-act="people"]')); take('people');
      if (!R().querySelector('.tel-panel')) await press(R().querySelector('.tel-main .tel-tab [data-act="people"]'));
      await press(R().querySelector('.tel-panel [data-act="more-now"]'), 200);
      /* Every readout opened. */
      for (const chip of [...R().querySelectorAll('.tel-main .tel-chip.opens')]) if (chip.isConnected) await press(chip, 120);
      const fold = R().querySelector('.tel-main .tel-play.fold'); if (fold) await press(fold, 200);
      for (let i = 0; i < 10 && scene === 'busy' && R().querySelectorAll('.tel-panel .tel-now').length < 3; i++) await wait(200);
      await wait(600); take('opened');
      await press(R().querySelector('.tel-side [data-find]')); take('tune');
      document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); await wait(200);
      await press(R().querySelector('.tel-main .tel-msg .who a.tel-name')); take('menu');
      if (scene === 'busy') {
        /* Faults planted, one of each: the probe must find them all. */
        const d = document.createElement('div'), row = R().querySelector('.tel-side .tel-row'), log = R().querySelector('.tel-log'), now = document.createElement('div'); now.className = 'tel-now'; now.style.width = '200px';
        d.innerHTML = '<p style="font:13px/16px Inter">planted type</p><p class="tel-name" style="width:20px;overflow:hidden">PLANTED LONG NAME</p><p style="border-left:3px solid red">planted bar</p><p style="box-shadow:inset 3px 0 0 red">planted shadow</p>'; log.append(d);
        const s = document.createElement('div'); s.innerHTML = '<span style="display:block;width:20px;overflow:hidden;white-space:nowrap">planted side words</span>'; row.after(s);
        const o = document.createElement('span'); o.textContent = 'planted past'; o.style.cssText = 'position:relative;left:600px;white-space:nowrap'; now.append(o); log.append(now);
        const m = measure(), has = (l, t) => l.some(x => x.includes(t)); rep.planted = { type: has(m.type, 'planted type'), nameCut: has(m.nameCut, 'PLANTED LONG'), sideCut: has(m.sideCut, 'planted side'), past: has(m.past, 'planted past'), bar: has(m.bars, 'planted bar'), shadow: has(m.bars, 'planted shadow') };
      }
    } catch (e) { rep.error = String(e && e.stack || e).slice(0, 300); }
    return rep;
  };
}
/* The window's own page, with the sample data before the app's scripts and the probe after them. */
const page = () => {
  const src = readFileSync(FE + 'console/messages.html', 'utf8'), fixtures = '<script src="/__fixtures/_base.js"></script><script src="/__fixtures/messages.js"></script>';
  const made = src.replace('<script src="../pfp.js">', fixtures + '<script src="../pfp.js">').replace('</body>', '<script>(' + probe + ')();</script></body>');
  if (!made.includes('__fixtures') || !made.includes('__RUN__')) throw new Error('messages.html no longer has the places this suite puts its sample data and probe');
  return made;
};
/* A frame of exactly the size asked for, one per scene, one after another, each starting with nothing remembered; each writes its report here. */
const host = (w, h) => '<!doctype html><meta charset="utf-8"><body style="margin:0;background:#000"><div id="tel-inventory"></div><script>const S=' + JSON.stringify(SCENES) + ',D={};(async()=>{for(const [k,u] of Object.entries(S))await new Promise(res=>{try{localStorage.clear()}catch(e){}const f=document.createElement("iframe");f.style.cssText="position:absolute;left:0;top:0;border:0;width:' + w + 'px;height:' + h + 'px";f.src="/console/__window.html"+u;f.onload=async()=>{try{D[k]=await f.contentWindow.__RUN__(k)}catch(e){D[k]={error:String(e)}}document.getElementById("tel-inventory").dataset.report=encodeURIComponent(JSON.stringify(D));f.remove();res()};document.body.append(f)})})()</script></body>';
function serve() {
  return new Promise(res => {
    const srv = createServer((req, out) => {
      const url = new URL(req.url, 'http://x'), path = decodeURIComponent(url.pathname);
      let file = null, body = null;
      if (path === '/console/__window.html') body = page();
      else if (path === '/__host.html') body = host(Number(url.searchParams.get('w')), Number(url.searchParams.get('h')));
      else if (path.startsWith('/__fixtures/')) file = ROOT + 'scripts/console-fixtures/' + path.slice(12).replace(/\.\./g, '');
      else file = FE + path.slice(1).replace(/\.\./g, '');
      if (body == null && (!file || !existsSync(file))) { out.writeHead(404); return out.end(); }
      const ext = (/\.[a-z0-9]+$/i.exec(body != null ? '.html' : file) || [''])[0].toLowerCase();
      out.writeHead(200, { 'content-type': TYPES[ext] || 'application/octet-stream' });
      out.end(body != null ? body : readFileSync(file));
    });
    srv.listen(0, '127.0.0.1', () => res(srv));
  });
}
function chrome() {
  const mac = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  if (existsSync(mac)) return mac;
  const cache = (process.env.HOME || '') + '/Library/Caches/ms-playwright';
  if (existsSync(cache)) for (const d of readdirSync(cache).filter(x => /^chromium_headless_shell-/.test(x))) for (const sub of ['chrome-mac-arm64', 'chrome-mac', 'chrome-headless-shell-mac-arm64', 'chrome-headless-shell-mac-x64']) {
    const p = cache + '/' + d + '/' + sub + '/chrome-headless-shell'; if (existsSync(p)) return p;
  }
  for (const p of ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser']) if (existsSync(p)) return p;
  return null;
}
const unescape = t => t.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
function measure(bin, url, w, h) {
  const profile = mkdtempSync(tmpdir() + '/structs-inventory-chrome-');
  return new Promise(res => {
    execFile(bin, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', '--user-data-dir=' + profile, '--window-size=' + w + ',' + (h + 200), '--virtual-time-budget=90000', '--dump-dom', url], { timeout: 25000, maxBuffer: 64 * 1024 * 1024 }, (err, stdout) => {
      try { rmSync(profile, { recursive: true, force: true, maxRetries: 3 }); } catch (_) {}
      const m = /id="tel-inventory"[^>]*data-report="([^"]*)"/.exec(stdout || '');
      if (!m) return res({ error: err ? String(err.message || err).slice(0, 200) : 'no report in the page' });
      try { res(JSON.parse(decodeURIComponent(unescape(m[1]).trim()))); } catch (e) { res({ error: 'unreadable report: ' + e.message }); }
    });
  });
}

const bin = chrome();
if (!bin) {
  check('no Chrome on this machine: the look is not measured here', true);
  done();
}
const srv = await serve(), base = 'http://127.0.0.1:' + srv.address().port + '/__host.html';
/* One size at a time (four at once starve one another), and once more when Chrome itself answered with no report. */
const reports = [];
for (const [w, h] of SIZES) { const go = () => measure(bin, base + '?w=' + w + '&h=' + h, w, h); let r = await go(); if (r.error) r = await go(); reports.push(r.error ? { chrome: r } : r); }
srv.close();
if (process.env.INVENTORY_DUMP) console.log(JSON.stringify(reports, null, 1));

SIZES.forEach(([w, h], i) => {
  const r = reports[i], at = w + '×' + h, all = Object.entries(r).filter(([, s]) => s && s.states).flatMap(([scene, s]) => Object.entries(s.states).map(([st, m]) => [scene + '/' + st, m]));
  const bad = Object.entries(r).filter(([, s]) => !s || s.error).map(([k, s]) => k + ': ' + (s && s.error || s)).join(' | ');
  const list = k => { const seen = new Map(); for (const [where, m] of all) for (const x of m[k]) if (!seen.has(x)) seen.set(x, where); return [...seen].map(([x, where]) => x + ' (' + where + ')'); };
  const none = k => { const l = list(k); return [l.length === 0 && all.length === Object.keys(SCENES).length * 5, l.length + ': ' + l.slice(0, 12).join(' | ')]; };
  /* Measured, not skipped: every scene in every state, at this size, with the parts that are to be measured on it. */
  const parts = (scene, st) => ((r[scene] || {}).states || {})[st] && r[scene].states[st].parts || {};
  const least = Math.min(...all.map(([, m]) => m.texts)), sized = Object.values(r).every(s => s && s.size && s.size[0] === w && s.size[1] === h), faces = ((r.busy || {}).faces) || [];
  check(at + ': the window was drawn and measured there, five states of every scene, with the game\'s faces loaded', !bad && sized && all.length === Object.keys(SCENES).length * 5 && least >= 30 && faces.includes('DirectiveZero') && faces.includes('ExtremeHazard'), bad || JSON.stringify({ measured: all.length, least, sized, faces }));
  check(at + ': …the list, the conversation, the raid\'s bulletin, NOW, cards opened, "Tune to…" and a person\'s menu among them', parts('busy', 'open')['.tel-side'] === 1 && parts('busy', 'open')['.tel-log .tel-msg'] >= 3 && parts('busy', 'open')['.tel-pin'] === 1 && parts('busy', 'opened')['.tel-now'] >= 3 && all.some(([, m]) => m.parts['.tel-card'] >= 1) && parts('busy', 'tune')['[data-switcher]'] === 1 && parts('busy', 'menu')['.tel-popmenu'] === 1, JSON.stringify([parts('busy', 'open'), parts('busy', 'opened'), parts('busy', 'tune')['[data-switcher]'], parts('busy', 'menu')['.tel-popmenu']]));
  check(at + ': …and the probe finds each fault planted in the page', !!r.busy && !!r.busy.planted && Object.values(r.busy.planted).length === 6 && Object.values(r.busy.planted).every(Boolean), JSON.stringify(r.busy && r.busy.planted));
  check(at + ': drawn at whole pixels (no fraction of a zoom)', all.length > 0 && all.every(([, m]) => Number.isInteger(m.scale)), [...new Set(all.map(([, m]) => m.scale))].join());
  check(at + ': type outside the message box: DirectiveZero and ExtremeHazard at 16, 24 or 32 px, Inter 12 px fine print', ...none('type'));
  check(at + ': in side lists, menus and "Tune to…" nothing is cut without its whole words on hover', ...none('sideCut'));
  check(at + ': no name is cut in the conversation', ...none('nameCut'));
  check(at + ': nothing is drawn past its card, panel or key', ...none('past'));
  check(at + ': no bar down one side only', ...none('bars'));
});
done();
