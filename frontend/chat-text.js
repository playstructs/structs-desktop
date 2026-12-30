/* Structs Desktop — the few marks a chat message may carry, read the same way in every window:
 *   **bold**   *italic* or _italic_   `code`   a line that starts "- " (a bullet)   ``` a code section ```
 * There are no links, headings or pictures: anything else a person types is their words, exactly as typed. A mark with
 * no partner is a character like any other ("5 * 3", "¯\_(ツ)_/¯", "snake_case"). src-tauri/src/matrix/chat_text.rs reads the
 * same marks, for notifications and for other chat apps; scripts/chat-text-vectors.json holds the two together.
 * → window.StructsChatText = { parse, flat, said, marked, draw } */
(function (root) {
  'use strict';
  const DEEP = 4, LANG = /^[A-Za-z0-9+#._-]{0,16}$/, BULLET = /^([ \t]*)[-*\u2022][ \t]+(\S.*)$/;
  const space = c => c === undefined || /\s/.test(c), word = c => c !== undefined && /[\p{L}\p{N}_]/u.test(c);

  /* One line's marks. → [string | {t: 'b' | 'i', kids} | {t: 'code', text}] */
  function inline(line, deep) {
    const s = Array.from(line), out = [], none = {};
    let i = 0, text = '';
    const push = node => { if (text) out.push(text); text = ''; out.push(node); };
    /* Where the mark that opened just before `from` closes, or -1. (Once one is not found, no later one is looked for:
       a line of nothing but stars costs one pass.) */
    const close = (mark, from) => {
      if (none[mark]) return -1;
      for (let j = from; j < s.length; j++) {
        if (mark === '`') { if (s[j] === '`') return j; continue; }
        const c = mark[0];
        if (s[j] !== c || space(s[j - 1]) || s[j - 1] === '\\') continue;
        if (mark === '**') { if (s[j + 1] === '*' && s[j + 2] !== '*') return j; }
        else if (s[j - 1] !== c && s[j + 1] !== c && !word(s[j + 1])) return j;
      }
      none[mark] = true;
      return -1;
    };
    while (i < s.length) {
      const c = s[i], before = s[i - 1], next = s[i + 1];
      if (c === '`') {
        const j = close('`', i + 1);
        if (j > i + 1 && s.slice(i + 1, j).some(x => !space(x))) { push({ t: 'code', text: s.slice(i + 1, j).join('') }); i = j + 1; continue; }
      } else if (deep > 0 && before !== '\\' && before !== c) {
        if (c === '*' && next === '*' && !space(s[i + 2])) {
          const j = close('**', i + 3);
          if (j > 0) { push({ t: 'b', kids: inline(s.slice(i + 2, j).join(''), deep - 1) }); i = j + 2; continue; }
        } else if ((c === '*' || c === '_') && next !== c && !space(next) && !word(before)) {
          const j = close(c, i + 2);
          if (j > 0) { push({ t: 'i', kids: inline(s.slice(i + 1, j).join(''), deep - 1) }); i = j + 1; continue; }
        }
      }
      text += c; i++;
    }
    if (text) out.push(text);
    return out;
  }

  /* How far in a bullet stands: two spaces or a tab a step, two steps at most, counted from the list's first. */
  const step = pad => Math.floor(pad.replace(/\t/g, '  ').length / 2);

  /* Lines of words and bullets. → [{t: 'p', lines} | {t: 'ul', items, at}] */
  function lines(text) {
    const out = [];
    for (const line of text.split('\n')) {
      const b = BULLET.exec(line), last = out[out.length - 1], kind = b ? 'ul' : 'p', of = b ? 'items' : 'lines';
      const read = inline(b ? b[2] : line, DEEP);
      if (last && last.t === kind) last[of].push(read); else out.push(b ? { t: 'ul', items: [read], at: [], from: step(b[1]) } : { t: 'p', lines: [read] });
      if (b) { const u = out[out.length - 1]; u.at.push(Math.max(0, Math.min(2, step(b[1]) - u.from))); }
    }
    return out;
  }

  /* A whole message. → blocks: words, bullets and code sections, in order; [] for nothing said */
  function parse(body) {
    const parts = String(body == null ? '' : body).replace(/\r\n?/g, '\n').split('```'), out = [];
    let words = parts[0], n = 1;
    const flush = () => { if (words.trim()) out.push(...lines(words)); words = ''; };
    for (; n + 1 < parts.length; n += 2) {
      let code = parts[n];
      const cut = code.indexOf('\n');
      /* (The word after the opening ``` names a language: it is not part of the code.) */
      if (cut >= 0 && LANG.test(code.slice(0, cut).trim())) code = code.slice(cut + 1);
      code = cut >= 0 ? code.trimEnd() : code.trim();
      if (!code.trim()) { words += '```' + parts[n] + '```' + parts[n + 1]; continue; }
      words = words.trimEnd(); flush();
      out.push({ t: 'code', text: code });
      words = parts[n + 1].replace(/^[ \t]*\n?/, '');
    }
    if (n < parts.length) words += '```' + parts[n];
    flush();
    /* The empty lines around a list or a code section are its own spacing. */
    for (let k = 0; k < out.length; k++) {
      if (out[k].t !== 'p') continue;
      const l = out[k].lines, blank = x => !x || x.every(y => typeof y === 'string' && !y.trim());
      if (k > 0) while (l.length && blank(l[0])) l.shift();
      if (k < out.length - 1) while (l.length && blank(l[l.length - 1])) l.pop();
      if (!l.length) out.splice(k--, 1);
    }
    return out;
  }

  const plain = kids => kids.map(k => (typeof k === 'string' ? k : k.kids ? plain(k.kids) : k.text)).join('');
  /* The message with its marks taken off, for where it is one line of something else (a quote, a pin, a search hit). */
  const flat = body => parse(body).map(b => (b.t === 'code' ? b.text : (b.items || b.lines).map((x, k) => (b.items ? '  '.repeat(b.at[k]) + '\u2022 ' : '') + plain(x)).join('\n'))).join('\n');
  /* Only what is said in words: nothing inside code. (An id in a pasted log is not someone naming that object.) */
  const loose = kids => kids.map(k => (typeof k === 'string' ? k : k.kids ? loose(k.kids) : ' ')).join('');
  const said = body => parse(body).filter(b => b.t !== 'code').map(b => (b.items || b.lines).map(loose).join('\n')).join('\n');
  const marked = body => parse(body).some(b => b.t !== 'p' || b.lines.some(l => l.some(k => typeof k !== 'string')));

  /* Its nodes. words(text) → a node or a string for a run of plain words (names, places and grams are the window's to pick
     out); code(text) → the node of a code section. Text only ever arrives as text. */
  function draw(body, words, code) {
    const d = root.document, make = (tag, kids) => { const n = d.createElement(tag); n.append(...kids); return n; };
    const run = kids => kids.map(k => (typeof k === 'string' ? (words ? words(k) : k) : k.kids ? make(k.t === 'b' ? 'strong' : 'em', run(k.kids)) : make('code', [k.text])));
    /* (A bullet further in is a list inside the one above it.) */
    const list = (b, k) => {
      const deep = b.at[k.n], ul = make('ul', []);
      while (k.n < b.items.length && b.at[k.n] >= deep) if (b.at[k.n] === deep) ul.append(make('li', run(b.items[k.n++]))); else ul.lastChild.append(list(b, k));
      return ul;
    };
    const out = d.createDocumentFragment();
    for (const b of parse(body)) {
      if (b.t === 'code') out.append(code ? code(b.text) : make('pre', [make('code', [b.text])]));
      else if (b.t === 'ul') { const k = { n: 0 }; while (k.n < b.items.length) out.append(list(b, k)); }
      else out.append(make('span', b.lines.flatMap((x, i) => (i ? ['\n'] : []).concat(run(x)))));
    }
    return out;
  }

  root.StructsChatText = { parse, flat, said, marked, draw };
})(typeof window !== 'undefined' ? window : globalThis);
