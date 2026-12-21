// The Messages window's INVENTORY GATE (direction C · Focus, CHAT_C_BUILD.md Phase 1 item 7), run in a real browser: jsdom
// lays nothing out, so this suite serves frontend/ itself, opens the window's own page with the sample data in headless
// Chrome at 1920×994, and reads what scripts/messages-inventory.js measured there:
//   · distinct text styles ≤ 4 (the owner-locked composer excepted) · every padding, margin and gap ⊂ 0/4/8/12/16/24
//     screen px · frame depth ≤ 2 under a column's panel · coloured runs ≤ 15 on the quiet screen.
// With no Chrome on this machine it says so and passes (the probe stays runnable by hand: see the probe's header).
// Run from the repo root: node scripts/harness-tests/sx-messages-inventory.test.mjs
import { createServer } from 'node:http';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { tmpdir } from 'node:os';
import { check, done } from './_sx.mjs';

const ROOT = new URL('../../', import.meta.url).pathname, FE = ROOT + 'frontend/';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.ttf': 'font/ttf', '.otf': 'font/otf', '.woff': 'font/woff', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.json': 'application/json', '.gif': 'image/gif' };
/* The window's own page, with the sample data before the app's scripts and the probe after them (as the harness builds it). */
const page = () => {
  const src = readFileSync(FE + 'console/messages.html', 'utf8');
  const fixtures = '<script src="/__fixtures/_base.js"></script><script src="/__fixtures/messages.js"></script>';
  return src.replace('<script src="../pfp.js">', fixtures + '<script src="../pfp.js">').replace('</body>', '<script src="/__probe.js"></script></body>');
};
function serve() {
  return new Promise(res => {
    const srv = createServer((req, out) => {
      const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      let file = null, body = null;
      if (path === '/console/__inventory.html') body = page();
      else if (path.startsWith('/__fixtures/')) file = ROOT + 'scripts/console-fixtures/' + path.slice(12).replace(/\.\./g, '');
      else if (path === '/__probe.js') file = ROOT + 'scripts/messages-inventory.js';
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
function measure(bin, url) {
  return new Promise(res => {
    execFile(bin, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', '--user-data-dir=' + tmpdir() + '/structs-inventory-chrome', '--window-size=1920,994', '--virtual-time-budget=12000', '--dump-dom', url], { timeout: 90000, maxBuffer: 64 * 1024 * 1024 }, (err, stdout) => {
      const m = /id="mw-inventory"[^>]*data-report="([^"]*)"/.exec(stdout || '');
      if (!m) return res({ error: err ? String(err.message || err).slice(0, 200) : 'no report in the page' });
      try { res(JSON.parse(decodeURIComponent(unescape(m[1]).trim()))); } catch (e) { res({ error: 'unreadable report: ' + e.message }); }
    });
  });
}

const bin = chrome();
if (!bin) {
  check('no Chrome on this machine: the gate is not measured here (run scripts/messages-inventory.js by hand, see its header)', true);
  done();
}
const srv = await serve(), port = srv.address().port, base = 'http://127.0.0.1:' + port + '/console/__inventory.html';
const ROOM = '#comms/0-1/' + encodeURIComponent('!guild:matrix.oh.test');
const quiet = await measure(bin, base + '?quiet=1&probe=1' + ROOM);
const busy = await measure(bin, base + '?w=1&probe=1' + ROOM);
srv.close();
const said = r => (r.error ? r.error : JSON.stringify({ styles: Object.keys(r.styles || {}), off: (r.offSpacing || []).slice(0, 6), depth: r.depth, deep: (r.deep || []).slice(0, 4), coloured: r.coloured }));
check('the quiet screen was measured at 1920×994 (the window\'s ×1.75 step)', !quiet.error && Math.abs(quiet.scale - 1.75) < 0.01, said(quiet));
check('quiet: at most 4 text styles (TITLE, LABEL, BODY, META), the composer excepted', !quiet.error && quiet.styleCount <= 4, said(quiet));
check('quiet: every padding, margin and gap is 0, 4, 8, 12, 16 or 24 screen px', !quiet.error && quiet.gate.spacing, said(quiet));
check('quiet: no text under more than two frames inside its column', !quiet.error && quiet.depth <= 2, said(quiet));
check('quiet: at most 15 coloured runs (teal, red, yellow, lavender)', !quiet.error && quiet.coloured <= 15, said(quiet));
check('the busy raid screen keeps the same language: ≤ 4 styles, the spacing scale, depth ≤ 2', !busy.error && busy.styleCount <= 4 && busy.gate.spacing && busy.depth <= 2, said(busy));
done();
