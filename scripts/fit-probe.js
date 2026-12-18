/* Fit probe for the Console / Messages window harness pages (paste or eval in the page; returns a list of violations).
 *
 *   (a) text past its frame: a text run whose rectangle passes the nearest chip, card, data card body, column or
 *       ticket by more than 1 px (the frame need not clip, so a clip-box check cannot see it);
 *   (b) crushed text: a label or title inside a chip or card (and a name in the conversations / HERE lists) whose
 *       lines exceed what its words need — one word broken across lines, or three or more words one per line (two whole
 *       words on two lines read fine);
 *   (c) a "·" that starts or ends a line;
 *   (d) an id or hyphenated name (.sx-id) split across lines while its frame is wider than the word;
 *   (e) a hidden "·" (any *-dot-off) whose neighbouring words share a line: a dot may only be hidden where a line begins;
 *   (f) a crushed verb: a chip whose verb sits beside its words while one of several words of a label stands alone on
 *       a line (the verb should have moved under);
 *   (g) siblings out of step: the same role of text (chip title, chip reading, card title, card sub-line, conversation
 *       name, HERE name) at different sizes within one view (a conversation log, a list).
 *
 * Usage (in the page): fitProbe() → [{kind, text, where}] ; fitProbe({ root: someNode }) to limit it.
 * Hidden and zero-size runs are skipped; scrolled-away text in a scroller is not a violation. */
(function () {
  'use strict';
  const FRAME = '.cc-chip, .cc-card, .sx-float .sui-data-card-body, .sui-data-card-body, .mw-col';
  const LABELS = '.cc-chip .sui-text-label, .cc-card .sui-text-label, .cc-name, .mw-ch .mw-name, .mw-nick .mw-name, .ms-who .sx-flush > :first-child';
  const shown = el => { for (let n = el; n && n.nodeType === 1; n = n.parentElement) { const cs = getComputedStyle(n); if (cs.display === 'none' || cs.visibility === 'hidden') return false; } return true; };
  /* The rectangles of the text itself (element boxes such as an inline-block id sit on other tops and are not lines). */
  const rectsOf = node => { const out = [], w = document.createTreeWalker(node, NodeFilter.SHOW_TEXT); for (let t = node.nodeType === 3 ? node : w.nextNode(); t; t = node.nodeType === 3 ? null : w.nextNode()) { if (!t.nodeValue.trim()) continue; const r = document.createRange(); r.selectNodeContents(t); for (const x of r.getClientRects()) if (x.width > 0.5 && x.height > 0.5) out.push(x); } return out; };
  const lineTops = rects => { const tops = []; for (const r of rects) if (!tops.some(t => Math.abs(t - r.top) < r.height / 2)) tops.push(r.top); return tops.length; };
  const where = el => { const parts = []; for (let n = el; n && n.nodeType === 1 && parts.length < 4; n = n.parentElement) parts.push(n.tagName.toLowerCase() + (n.className && typeof n.className === 'string' ? '.' + n.className.trim().split(/\s+/).slice(0, 2).join('.') : '')); return parts.join(' < '); };
  const text = n => String(n.textContent || '').replace(/\s+/g, ' ').trim();
  function fitProbe(opts) {
    const root = (opts && opts.root) || document.body, out = [];
    /* (a) text past its frame */
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let t = walk.nextNode(); t; t = walk.nextNode()) {
      if (!t.nodeValue.trim() || !t.parentElement || !shown(t.parentElement)) continue;
      const frame = t.parentElement.closest(FRAME); if (!frame) continue;
      const fb = frame.getBoundingClientRect();
      for (const r of rectsOf(t)) if (r.right > fb.right + 1 || r.left < fb.left - 1) { out.push({ kind: 'past-frame', text: t.nodeValue.trim().slice(0, 40), where: where(t.parentElement), by: Math.round(Math.max(r.right - fb.right, fb.left - r.left)) }); break; }
    }
    /* (b) crushed labels and titles */
    for (const el of root.querySelectorAll(LABELS)) {
      if (!shown(el)) continue;
      const words = text(el).split(' ').filter(Boolean), lines = lineTops(rectsOf(el));
      if (!words.length || lines < 2) continue;
      const frame = el.closest(FRAME), fw = frame ? frame.clientWidth : Infinity;
      if (words.length === 1) { const need = rectsOf(el).reduce((s, r) => s + r.width, 0); if (need <= fw) out.push({ kind: 'word-broken', text: words[0], where: where(el), lines, need: Math.round(need), frame: Math.round(fw) }); }
      else if (words.length >= 3 && lines >= words.length) out.push({ kind: 'crushed', text: text(el).slice(0, 40), where: where(el), lines, words: words.length });
      else {
        /* (Two whole words on two lines read fine; a word split across them does not.) */
        const tops = []; let word = '', wordTops = new Set();
        const flush = () => { if (word && wordTops.size > 1 && word.length > 1) tops.push(word); word = ''; wordTops = new Set(); };
        const w4 = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        let last = null;
        for (let t = w4.nextNode(); t; t = w4.nextNode()) { if (!t.parentElement || !shown(t.parentElement)) continue; for (let i = 0; i < t.nodeValue.length; i++) { const ch = t.nodeValue[i]; if (/\s/.test(ch)) { flush(); continue; } const r = document.createRange(); r.setStart(t, i); r.setEnd(t, i + 1); const b = r.getClientRects()[0]; if (b && b.width > 0) { if (word && i === 0 && !(last && Math.abs(b.left - last.right) < 2 && Math.abs(b.top - last.top) < b.height / 2)) flush(); if (![...wordTops].some(y => Math.abs(y - b.top) < b.height / 2)) wordTops.add(b.top); word += ch; last = b; } } }
        flush();
        for (const w5 of tops) out.push({ kind: 'word-broken', text: w5, where: where(el), lines });
      }
    }
    /* (c) a dot at a line's start or end */
    for (const el of root.querySelectorAll('.sui-text-label, .sx-read, .mw-topic, .cc-plan-rest')) {
      if (!shown(el) || !/\u00b7/.test(el.textContent)) continue;
      const chars = []; const w2 = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let t = w2.nextNode(); t; t = w2.nextNode()) { if (!shown(t.parentElement)) continue; for (let i = 0; i < t.nodeValue.length; i++) chars.push([t, i]); }
      const rectAt = ([t, i]) => { const r = document.createRange(); r.setStart(t, i); r.setEnd(t, i + 1); const b = r.getClientRects()[0]; return b && b.width > 0 ? b : null; };
      for (let k = 0; k < chars.length; k++) {
        const [t, i] = chars[k]; if (t.nodeValue[i] !== '\u00b7') continue;
        const me = rectAt(chars[k]); if (!me) continue;
        let p = k - 1; while (p >= 0 && /\s/.test(chars[p][0].nodeValue[chars[p][1]])) p--;
        let q = k + 1; while (q < chars.length && /\s/.test(chars[q][0].nodeValue[chars[q][1]])) q++;
        const pr = p >= 0 ? rectAt(chars[p]) : null, nr = q < chars.length ? rectAt(chars[q]) : null;
        if (pr && Math.abs(pr.top - me.top) > me.height / 2) out.push({ kind: 'dot-starts-line', text: text(el).slice(0, 40), where: where(el) });
        if (nr && Math.abs(nr.top - me.top) > me.height / 2) out.push({ kind: 'dot-ends-line', text: text(el).slice(0, 40), where: where(el) });
      }
    }
    /* (d) an id / hyphenated name split while its frame could hold it */
    for (const el of root.querySelectorAll('.sx-id, .cc-place')) {
      if (!shown(el)) continue;
      const rects = rectsOf(el); if (lineTops(rects) < 2) continue;
      const need = rects.reduce((s, r) => s + r.width, 0), frame = el.closest(FRAME), fw = frame ? frame.clientWidth : Infinity;
      if (need <= fw) out.push({ kind: 'id-split', text: text(el), where: where(el), need: Math.round(need), frame: Math.round(fw) });
    }
    /* (e) a hidden dot in the middle of a line */
    const charRect = (t, i) => { const r = document.createRange(); r.setStart(t, i); r.setEnd(t, i + 1); const b = r.getClientRects()[0]; return b && b.width > 0 ? b : null; };
    for (const d of root.querySelectorAll('[class*="-dot-off"]')) {
      if (!/\u00b7/.test(d.textContent) || !d.parentElement || !shown(d.parentElement)) continue;
      const scope = d.closest('.sui-text-label, .sui-text-tiny, .sx-read, .mw-topic') || d.parentElement.parentElement || d.parentElement;
      let prev = null, next = null, past = false;
      const w3 = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
      for (let t = w3.nextNode(); t; t = w3.nextNode()) {
        if (d.contains(t)) { past = true; continue; }
        if (!t.parentElement || !shown(t.parentElement)) continue;
        if (!past) { const i = t.nodeValue.replace(/\s+$/, '').length - 1; if (i >= 0) prev = charRect(t, i) || prev; }
        else { const m = t.nodeValue.search(/\S/); if (m >= 0) { next = charRect(t, m); break; } }
      }
      if (prev && next && Math.abs(prev.top - next.top) < next.height / 2) out.push({ kind: 'hidden-dot-mid-line', text: text(scope).slice(0, 40), where: where(d) });
    }
    /* (f) a verb beside crushed words */
    const lonely = el => { const ws = []; let cur = null; const w6 = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let last = null;
      for (let t = w6.nextNode(); t; t = w6.nextNode()) { if (!t.parentElement || !shown(t.parentElement)) continue; for (let i = 0; i < t.nodeValue.length; i++) { const ch = t.nodeValue[i]; if (/\s/.test(ch)) { cur = null; continue; } const b = charRect(t, i); if (!b) continue; if (cur && i === 0 && !(last && Math.abs(b.left - last.right) < 2 && Math.abs(b.top - last.top) < b.height / 2)) cur = null; if (!cur) { cur = { s: '', top: b.top, h: b.height }; ws.push(cur); } cur.s += ch; last = b; } }
      const real = ws.filter(x => x.s !== '\u00b7'), lines = [];
      for (const x of real) { let l = lines.find(k => Math.abs(k.y - x.top) < x.h / 2); if (!l) { l = { y: x.top, n: 0 }; lines.push(l); } l.n++; }
      return real.length > 1 && lines.length > 1 && lines.some(l => l.n === 1); };
    for (const c of root.querySelectorAll('.cc-chip')) {
      if (!shown(c) || c.classList.contains('cc-tight')) continue;
      const v = c.querySelector('.cc-verb, .cc-main ~ .sui-text-label, .cc-main ~ * .sui-text-label'); if (!v || !shown(v)) continue;
      for (const l of c.querySelectorAll('.cc-main .cc-title, .cc-main .cc-res > .sui-text-label, .cc-main > .sui-text-label')) if (shown(l) && lonely(l)) out.push({ kind: 'crushed-verb', text: text(l).slice(0, 40), where: where(l) });
    }
    /* (g) siblings out of step */
    const size = el => { const l = el.matches('.sui-text-label') ? el : el.querySelector('.sui-text-label') || el; return getComputedStyle(l).fontSize; };
    const ROLES = [['chip title', '.cc-chip .cc-name'], ['chip reading', '.cc-chip .cc-main .cc-res > .sui-text-label'], ['card title', '.cc-head .cc-name'], ['card sub-line', '.cc-head .cc-words > .sui-text-label'], ['conversation name', '.mw-ch .mw-ch-top > .mw-name'], ['HERE name', '.mw-nick .mw-name']];
    for (const [role, sel] of ROLES) {
      const groups = new Map();
      for (const el of root.querySelectorAll(sel)) { if (!shown(el)) continue; const g = el.closest('.ms-log, [data-people], .mw-col, .sx-sec') || document.body; if (!groups.has(g)) groups.set(g, new Map()); const m = groups.get(g), k = size(el); if (!m.has(k)) m.set(k, []); m.get(k).push(text(el).slice(0, 24)); }
      for (const m of groups.values()) if (m.size > 1) out.push({ kind: 'siblings-out-of-step', text: role + ': ' + [...m].map(([k, v]) => k + ' ' + v.slice(0, 2).join(' / ')).join(' | '), where: role });
    }
    return out;
  }
  window.fitProbe = fitProbe;
  return fitProbe;
})();
