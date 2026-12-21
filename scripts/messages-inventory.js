/* The Messages window's INVENTORY GATE (direction C, 2026-12-21): how many text styles, spacing values, frame levels
 * and coloured runs one screen of the window draws, measured in the browser (jsdom lays nothing out).
 *
 * The language it holds the window to (.claude/canvas-desktop-sui/CHAT_C_BUILD.md, Phase 1 item 7):
 *   · distinct text styles (family · size · line height, in screen px) ≤ 4 — the owner-locked composer excepted;
 *   · every padding, margin and gap ⊂ { 0, 4, 8, 12, 16, 24 } screen px;
 *   · frame depth ≤ 2 under the column's panel (a fill, a 4-sided border or outline, a box-shadow is a frame;
 *     a one-sided rule is not);
 *   · coloured text runs (teal, red, yellow, lavender) ≤ 15 on the quiet screen.
 *
 * Run it:
 *   · automatically: scripts/harness-tests/sx-messages-inventory.test.mjs serves frontend/, opens the harness in
 *     headless Chrome at 1920×994 and reads the report this file writes (exit 0 = the gate holds);
 *   · by hand: open /_harness_messages.html?quiet=1#comms/0-1/!guild%3Amatrix.oh.test at 1920×994, load this file
 *     (or paste it into the console) and call `MessagesInventory.run()`.
 * With `?probe=1` on the page it runs itself once the log is drawn and writes the JSON (URI-encoded) on <div id="mw-inventory" data-report>. */
(function () {
  'use strict';
  const SPACING = [0, 4, 8, 12, 16, 24];
  const HUES = { 'rgb(67, 205, 182)': 'teal', 'rgb(238, 125, 105)': 'red', 'rgb(243, 200, 120)': 'yellow', 'rgb(148, 164, 228)': 'lavender' };
  const px = v => parseFloat(v) || 0;
  const near = (v, set) => set.some(x => Math.abs(Math.abs(v) - x) < 0.6);
  function scaleOf() {
    const root = document.getElementById('sx-root');
    const t = root ? getComputedStyle(root).transform : 'none';
    const m = /matrix\(([^,]+)/.exec(t || '');
    return m ? parseFloat(m[1]) || 1 : 1;
  }
  const visible = n => { const r = n.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return false; const c = getComputedStyle(n); return c.visibility !== 'hidden' && c.display !== 'none' && Number(c.opacity) > 0.05; };
  const ownText = n => [...n.childNodes].some(c => c.nodeType === 3 && c.nodeValue.trim());
  const locked = n => !!n.closest('.ms-bar');
  const inScope = n => !!n.closest('.mw-fit, .mw-headslot') && !locked(n);
  function framed(n) {
    const c = getComputedStyle(n);
    const bg = c.backgroundColor, fill = bg && bg !== 'transparent' && !/rgba\(\d+, \d+, \d+, 0\)/.test(bg);
    const sides = ['Top', 'Right', 'Bottom', 'Left'].filter(s => px(c['border' + s + 'Width']) > 0 && c['border' + s + 'Style'] !== 'none');
    const outline = px(c.outlineWidth) > 0 && c.outlineStyle !== 'none';
    const shadow = c.boxShadow && c.boxShadow !== 'none';
    return !!(fill || sides.length === 4 || outline || shadow);
  }
  function run(opts) {
    opts = opts || {};
    const s = scaleOf(), out = { scale: s, styles: {}, spacing: {}, offSpacing: [], depth: 0, deep: [], coloured: 0, colouredRuns: [] };
    const all = [...document.querySelectorAll('.mw-frame *')].filter(n => inScope(n) && visible(n));
    const label = n => (n.className && typeof n.className === 'string' ? n.tagName.toLowerCase() + '.' + n.className.trim().split(/\s+/).slice(0, 3).join('.') : n.tagName.toLowerCase()) + ' "' + (n.textContent || '').trim().slice(0, 24) + '"';
    for (const n of all) {
      const c = getComputedStyle(n);
      if (ownText(n)) {
        const fam = (c.fontFamily.split(',')[0] || '').replace(/["']/g, '').trim();
        const key = fam + ' ' + Math.round(px(c.fontSize) * s) + '/' + Math.round((c.lineHeight === 'normal' ? px(c.fontSize) * 1.2 : px(c.lineHeight)) * s);
        (out.styles[key] = out.styles[key] || []).push(label(n));
        const hue = HUES[c.color];
        if (hue) { out.coloured++; out.colouredRuns.push(hue + ' ' + label(n)); }
        let d = 0; for (let p = n; p && !p.classList.contains('mw-fit') && !p.classList.contains('mw-headslot'); p = p.parentElement) if (framed(p)) d++;
        if (d > out.depth) out.depth = d;
        if (d > 2) out.deep.push(d + ' ' + label(n));
      }
      const first = n.parentElement && n.parentElement.getAttribute('role') === 'log' && n === n.parentElement.firstElementChild;
      const props = ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'marginTop', 'marginRight', 'marginBottom', 'marginLeft'];
      if (/flex|grid/.test(c.display)) props.push('rowGap', 'columnGap');
      for (const k of props) {
        if (first && k === 'marginTop') continue;
        const v = c[k]; if (!v || v === 'normal' || v === 'auto') continue;
        const sv = Math.round(px(v) * s * 2) / 2;
        if (!sv) continue;
        out.spacing[Math.abs(sv)] = (out.spacing[Math.abs(sv)] || 0) + 1;
        if (!near(sv, SPACING)) out.offSpacing.push(k + ' ' + sv + ' ' + label(n));
      }
    }
    out.styleCount = Object.keys(out.styles).length;
    out.spacingValues = Object.keys(out.spacing).map(Number).sort((a, b) => a - b);
    out.gate = { styles: out.styleCount <= 4, spacing: !out.offSpacing.length, depth: out.depth <= 2, coloured: opts.quiet ? out.coloured <= 15 : true };
    out.ok = Object.values(out.gate).every(Boolean);
    return out;
  }
  window.MessagesInventory = { run };
  if (/[?&]probe=1(?:&|$)/.test(location.search)) {
    const quiet = /[?&]quiet=1(?:&|$)/.test(location.search);
    /* (On an attribute, URI-encoded: the kit wraps id-like words of a page's text in pieces of their own.) */
    const write = () => { const r = run({ quiet }); let n = document.getElementById('mw-inventory'); if (!n) { n = document.createElement('div'); n.id = 'mw-inventory'; n.hidden = true; document.body.append(n); } n.setAttribute('data-report', encodeURIComponent(JSON.stringify(r))); };
    const wait = (n) => { const log = document.querySelector('.mw-talk [role="log"] .ms-msg'); if (log || n > 60) setTimeout(write, 1500); else setTimeout(() => wait(n + 1), 100); };
    (document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve()).then(() => wait(0));
  }
})();
