/* Structs Desktop — the message box: a face, one field, SEND, and what rides above it (the "/" list, the attach picker,
 * what is attached). OWNER-LOCKED: it is drawn as the owner approved it, in the Messages window and in the Console's
 * preview of an arriving message. Things may stand above it; nothing changes in it. (The owner's own change, 2026-12-30: the
 * field shows words in the case they are typed, and grows with a message of several lines.) → window.CommsComposer(c) */
(function () {
  'use strict';
  const K = window.Kit, S = window.ConsoleServices, Shell = window.Shell;
  const { ANY_ID, GROUPS, ICONS, WINDOW, commandOf, css, el1, fill, gUnit, hub, iconBtn, idText, identities, idsIn, inp, learnAll, line, mineId, nameOf, pp, put, recent, refTitle, refsFor, speaker } = window.Comms;

  /* ── Pieces ─────────────────────────────────────────────────────────────── */
  function reactionLabel(key) {
    const m = /^:([a-z-]+):$/.exec(key || '');
    if (m && ICONS.has(m[1])) return K.ic(m[1]);
    return K.L(K.up(String(key || '').replace(/^:|:$/g, '')).slice(0, 10));
  }
  /* The commands as rows, under their group's name: the palette above the line and the /help card draw the same list.
     A row is the command, what it takes and its phrase; pressing one puts the command on the line. → nodes. */
  const PAL = { seq: 0 };
  function commandRows(list, opts) {
    const out = [];
    for (const g of GROUPS) {
      const rows = list.filter(x => x.g === g);
      if (!rows.length) continue;
      const head = K.L(g, 'hint'); head.classList.add('ms-cmd-group'); head.setAttribute('aria-hidden', 'true');
      out.push(head);
      for (const x of rows) {
        const a = K.el('a', 'ms-cmd'); a.href = '#'; a.dataset.cmd = x.c;
        if (opts && opts.role) { a.setAttribute('role', opts.role); a.id = 'ms-cmd-' + (opts.idp || '') + x.c.slice(1); }
        a.setAttribute('aria-label', x.c + (x.arg ? ' ' + x.arg.toLowerCase() : '') + ', ' + x.say + (x.alias ? ', also ' + x.alias.join(' ') : ''));
        const name = K.L(x.c); name.classList.add('ms-cmd-name');
        const arg = K.L((x.arg || '').toLowerCase(), 'hint'); arg.classList.add('ms-cmd-arg');
        const said = K.el('span', 'sui-text-tiny ms-cmd-say', x.say);
        /* The command and what it takes read as one phrase ("/send player amount", as it is typed), its words in the second column. */
        const key = K.el('span', 'ms-cmd-key'); put(key, name, x.arg ? arg : null);
        put(a, key, said);
        a.addEventListener('mousedown', e => e.preventDefault());
        a.addEventListener('click', e => { e.preventDefault(); if (opts && opts.pick) opts.pick(x); });
        out.push(a);
      }
    }
    return out;
  }
  /* The field: one line that looks as it always has, and grows line by line (to eight, less in a short window) as a message
     does. Enter sends; Shift Enter starts a new line, carrying a bullet on; Enter inside an open ``` is a new line too. */
  const FENCE = '```', openFence = t => (String(t).split(FENCE).length - 1) % 2 === 1, own = typeof HTMLTextAreaElement === 'function' ? Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value') : null;
  function entry(ph) {
    const w = inp('Message', ph, ''), i = K.el('textarea', 'ms-field');
    i.rows = 1; i.placeholder = ph; i.setAttribute('aria-label', 'Message'); i.spellcheck = true;
    w.field.replaceWith(i); w.field = i;
    let wide = 0;
    const grow = () => {
      i.style.height = '';
      const tall = i.scrollHeight, one = i.clientHeight;
      if (!tall || !one) return;
      const line = parseFloat(getComputedStyle(i).lineHeight) || 16, most = one + line * (Math.max(2, Math.min(7, Math.floor(window.innerHeight / 90))) - 1);
      const more = tall - one > 2; if (more) i.style.height = Math.min(tall, most) + (i.offsetHeight - one) + 'px';
      i.style.overflowY = tall > most ? 'auto' : 'hidden';
      const bar = i.closest('.ms-bar'); if (bar) bar.classList.toggle('ms-tall', more);
      if (tall > most && i.selectionEnd === i.value.length) i.scrollTop = i.scrollHeight;
    };
    /* (Words put in the field by the window size it as typed ones do.) */
    if (own) Object.defineProperty(i, 'value', { configurable: true, get() { return own.get.call(this); }, set(v) { own.set.call(this, v); grow(); } });
    i.addEventListener('input', grow);
    if (typeof ResizeObserver === 'function') new ResizeObserver(() => { const now = i.clientWidth; if (now && now !== wide) { wide = now; grow(); } }).observe(w);
    return w;
  }
  /* Put text over a selection as if it were typed, so Undo takes it back. */
  function typeIn(i, text, from, to) {
    i.focus(); i.setSelectionRange(from, to);
    let done = false; try { done = !!document.execCommand && document.execCommand('insertText', false, text); } catch (e) { /* written below */ }
    if (!done) { i.setRangeText(text, from, to, 'end'); i.dispatchEvent(new Event('input', { bubbles: true })); }
  }
  function newLine(i) {
    const at = i.selectionStart, head = i.value.slice(0, at), from = head.lastIndexOf('\n') + 1, b = openFence(head) ? null : /^([ \t]*[-*\u2022][ \t]+)(.*)$/.exec(head.slice(from));
    if (b && !b[2].trim() && at === i.selectionEnd) return typeIn(i, '', from, at);
    typeIn(i, '\n' + (b ? b[1] : ''), at, i.selectionEnd);
  }
  /* ⌘B, ⌘I and ⌘E put a mark round what is selected (or round the caret), and take it off again. */
  const MARK = { b: '**', i: '*', e: '`' };
  function markUp(i, mark) {
    let a = i.selectionStart, b = i.selectionEnd; const v = i.value, n = mark.length;
    /* (What stands right beside: one star is italic, two bold, three both.) */
    const before = /\**$/.exec(v.slice(0, a))[0].length, after = /^\**/.exec(v.slice(b))[0].length;
    const has = (k, c) => (mark === '`' ? c === '`' : mark === '*' ? k % 2 === 1 : k >= 2), opened = has(before, v[a - 1]), shuts = has(after, v[b]);
    /* Marks right round it come off; at the end of marked words, the caret steps out past the mark. */
    if (opened && shuts) { const sel = v.slice(a, b); typeIn(i, sel, a - n, b + n); i.setSelectionRange(a - n, a - n + sel.length); return; }
    if (a === b) { if (shuts && v.slice(v.lastIndexOf('\n', a - 1) + 1, a).includes(mark)) return void i.setSelectionRange(a + n, a + n); typeIn(i, mark + mark, a, a); i.setSelectionRange(a + n, a + n); return; }
    /* A mark holds words, not the space beside them. */
    while (a < b && /\s/.test(v[a])) a++; while (b > a && /\s/.test(v[b - 1])) b--;
    if (a === b) return;
    const sel = v.slice(a, b), lines = sel.split('\n');
    if (lines.length > 1 && mark === '`') { typeIn(i, FENCE + '\n' + sel + '\n' + FENCE, a, b); return; }
    /* Several lines are marked one by one, each after its bullet: a mark never runs past its line. */
    const parts = lines.map((l, k) => /^((?:[ \t]*[-*\u2022][ \t]+)?[ \t]*)(.*?)([ \t]*)$/.exec(k || a === 0 || v[a - 1] === '\n' ? l : '\u0000' + l)).map((m, k) => (m[2][0] === '\u0000' ? ['', m[2].slice(1), m[3]] : m.slice(1)));
    const on = t => t.length > 2 * n && t.startsWith(mark) && t.endsWith(mark), off = lines.length > 1 && parts.every(p => !p[1] || on(p[1]));
    const said = parts.map(([pre, t, end]) => pre + (!t ? t : off ? t.slice(n, -n) : lines.length > 1 && on(t) ? t : mark + t + mark) + end).join('\n');
    typeIn(i, said, a, b);
    if (lines.length > 1) i.setSelectionRange(a, a + said.length); else { const p = parts[0][0].length; i.setSelectionRange(a + p + n, a + said.length - n); }
  }
  /* The approved unfurl (one chip per object, one verb, the more menu, opened in place into its card) is drawn by
     the window's cards (tel-cards.js). */
  /* The line: a face, one field, SEND. The face is who you speak as (press it to switch). "#" in the field,
     or /ref, opens the picker that attaches an object without its id being typed; what is attached rides
     above the line and travels in the message, where it unfurls as a row like any object named in one.
     c: {ph, small, off, commands(repaint) → rows, complete(), onSend(text), onEscape(), onSpeakAs(key), nav(hash), named()} */
  function composer(c) {
    const field = entry(c.ph || 'Message · # attach · /help');
    css(field, { flex: '1 1 0', width: '0' });
    const i = field.field, hint = K.col(), chip = K.col(), tray = K.col(), pick = K.col(), refs = [];
    /* The palette: what "/" offers here, above the line (a list the field owns: ↑/↓ walk it, Tab and Enter take it). */
    hint.hidden = true; hint.classList.add('ms-pal'); hint.id = 'ms-pal-' + (++PAL.seq); hint.setAttribute('role', 'listbox'); hint.setAttribute('aria-label', 'Commands');
    pick.hidden = true; pick.classList.add('ms-pick'); chip.classList.add('ms-chip');
    let recall = -1, pseq = 0, first = null, byToken = false, take = null, palAt = 0, palRows = [], palOff = '';
    /* E: an amount of Alpha riding the line until SEND signs it ({amount, from}); only where the line goes to one person. */
    let pay = null;
    /* (A picker opened for someone else says when it closes, picked from or not: take.closed().) */
    const closePick = () => { const t = take; pseq++; pick.hidden = true; pick.replaceChildren(); delete pick.dataset.open; first = null; byToken = false; take = null; if (t && t.closed) t.closed(); };
    function paintTray() {
      tray.replaceChildren();
      if (pay) {
        const amt = inp('Amount of Alpha, in grams', '', pay.amount, v => { pay.amount = v; });
        css(amt, { width: '84px', flex: 'none' });
        const from = c.treasury && c.treasury() ? K.chips(K.chip('YOU', pay.from === 'you', () => { pay.from = 'you'; paintTray(); }), K.chip('TREASURY', pay.from === 'treasury', () => { pay.from = 'treasury'; paintTray(); })) : null;
        const row = css(K.tight(K.L('ATTACH · ALPHA', 'hint'), amt, gUnit('hint'), from, K.sp(), iconBtn('close', 'Remove the amount', () => { pay = null; paintTray(); })), { gap: 'var(--spacing-sm)', padding: '0 var(--spacing-sm)', flexWrap: 'wrap' });
        row.dataset.pay = '1';
        put(tray, row);
      }
      if (!refs.length) return;
      put(tray, css(K.tight(K.L('ATTACHED', 'hint'), ...refs.map(id => {
        const card = (hub.refs.get(id) || {}).card;
        const b = css(K.tight(el1(K.up(refTitle(card, id))), iconBtn('close', 'Remove ' + id, () => { refs.splice(refs.indexOf(id), 1); paintTray(); if (c.onRefs) c.onRefs(refs.slice(), 'remove'); })), { gap: '2px', minWidth: '0', minHeight: '14px', padding: '0 var(--spacing-xs)', border: '1px solid var(--border-subtle)' });
        b.dataset.attached = id;
        return b;
      })), { gap: 'var(--spacing-sm)', flexWrap: 'wrap', padding: '0 var(--spacing-sm)' }));
    }
    /* A message unfurls three objects at most, so three is what a line carries. */
    function attach(id) {
      if (!ANY_ID.test(id || '') || refs.includes(id) || refs.length >= 3 || c.off) return false;
      refs.push(id); recent(id); paintTray();
      if (c.onRefs) c.onRefs(refs.slice(), 'attach');
      refsFor([id]).then(n => { if (n) paintTray(); });
      return true;
    }
    /* (A picker opened for another purpose, the ping's CHANGE, hands the pick to it instead of attaching it.) */
    function choose(id) {
      if (byToken) i.value = i.value.replace(/(^|\s)#[^\s#]*$/, '$1');
      const to = take;
      closePick();
      if (to) return void to(id);
      attach(id); i.focus();
    }
    /* The picker: yours and recent before anything is typed; then people by name (with their planet and
       fleet), guilds by name, your structs by type, or the object an id names. */
    async function picker(q, token, takeTo) {
      const mine = ++pseq, me = mineId(), guild = hub.key, out = css(K.col(), { alignSelf: 'stretch' }), live = () => mine === pseq && pick.isConnected;
      q = String(q || '').trim(); byToken = !!token; first = null; take = takeTo || null;
      pick.hidden = false; pick.dataset.open = 'attach';
      const sec = K.sec(take ? take.title || 'PICK' : 'ATTACH', out); css(sec, { flex: 'none' });
      fill(pick, sec);
      const row = (id, group) => {
        const card = (hub.refs.get(id) || {}).card;
        if (!card || (!take && refs.includes(id)) || (take && take.only && !take.only(id, card))) return null;
        /* (Its name says the kind once: "Ping about FLEET 9-194", never "FLEET FLEET 9-194".) */
        const said = K.up(refTitle(card, id)), kindWord = K.up(card.kind);
        const a = K.el('a', 'ln'); a.href = '#'; a.dataset.pick = id; a.setAttribute('aria-label', (take ? take.verb || 'Pick' : 'Attach') + ' ' + (said.startsWith(kindWord) ? said : kindWord + ' ' + said));
        css(a, { minHeight: '18px', gap: 'var(--spacing-sm)', padding: '0 var(--spacing-xs)', alignSelf: 'stretch' });
        /* The kind and the id are said once: a title that already carries them ("PLANET 2-223") is enough. */
        const title = K.up(refTitle(card, id)), kind = K.up(card.kind), tail = group || idText(id) || '';
        put(a, card.kind === 'player' ? pp(id, card.pfp_attrs, 14) : K.ic(String(card.icon || 'icon-unknown').replace(/^icon-/, ''), 'sm', 'accent-secondary'), el1(title), title.startsWith(kind) ? null : K.L(kind, 'hint'), K.sp(), tail && !title.includes(tail) ? K.L(tail, 'hint') : null);
        a.addEventListener('click', e => { e.preventDefault(); choose(id); });
        if (!first) first = id;
        return a;
      };
      const group = (label, ids, tag) => { const rows = ids.map(id => row(id, tag)).filter(Boolean); if (rows.length) put(out, K.L(label, 'hint'), ...rows.slice(0, 6)); return rows.length; };
      const soft = p => Promise.resolve().then(p).catch(() => null);
      put(out, K.loading('READING'));
      try {
        if (!q) {
          const [energy, subs] = await Promise.all([soft(() => S.energy()), soft(() => S.energySubstations()), refsFor([me, hub.me && hub.me.guild_id].filter(Boolean))]);
          if (!live()) return;
          const my = (hub.refs.get(me) || {}).card || {};
          const stations = [energy && energy.substation && energy.substation.id].concat(((subs && subs.substations) || []).filter(s => s.owner === me).map(s => s.id)).filter((id, n, all) => ANY_ID.test(id || '') && all.indexOf(id) === n).slice(0, 4);
          const mineIds = [my.planet_id, my.fleet_id, ...stations, hub.me && hub.me.guild_id, me].filter(id => ANY_ID.test(id || ''));
          const seen = [...new Set((c.named ? c.named() : []).concat(recent()))].filter(id => !mineIds.includes(id)).slice(0, 6);
          await refsFor(mineIds.concat(seen));
          if (!live()) return;
          out.replaceChildren();
          /* A pick for a purpose may lead with its own list (TARGET: raids and rivals before anything of yours). */
          const lead = take && take.first ? [...new Set((await soft(() => take.first())) || [])].filter(id => ANY_ID.test(id || '')) : [];
          if (lead.length) { await refsFor(lead); if (!live()) return; }
          let n = (lead.length ? group(take.firstLabel || 'FIRST', lead) : 0) + (take ? group('ATTACHED', refs.filter(id => !mineIds.includes(id) && !lead.includes(id))) : 0) + group('MINE', mineIds.filter(id => !lead.includes(id))) + group('RECENT', seen.filter(id => (!take || !refs.includes(id)) && !lead.includes(id)));
          /* (A pick for a purpose takes the keys: its first row is focused; Escape or a pick gives them back.) */
          if (take) { if (!n) put(out, K.empty('NOTHING TO PICK')); else { const f = out.querySelector('[data-pick]'); if (f) { try { f.focus({ preventScroll: true }); } catch (e) { f.focus(); } } } return; }
          /* E: a deal they can sign: your offers, a rank your guild sells, an amount of Alpha (to one person). */
          const [offers] = await Promise.all([S.energyProviders ? soft(() => S.energyProviders()) : null]);
          if (!live()) return;
          const offerIds = ((offers && offers.providers) || []).filter(x => x && /^10-\d{1,9}$/.test(x.id || '') && (!x.owner || x.owner === me)).map(x => x.id).filter(id => !refs.includes(id)).slice(0, 3);
          await refsFor(offerIds);
          if (!live()) return;
          const deals = offerIds.map(id => row(id, 'OFFER')).filter(Boolean);
          const gid = hub.me && hub.me.guild_id;
          if (/^0-\d{1,9}$/.test(gid || '') && !refs.includes(gid) && (hub.refs.get(gid) || {}).card) { const r = row(gid, 'RANK FOR SALE'); if (r) { r.dataset.deal = 'rank'; deals.push(r); } }
          if (c.payTo && c.payTo() && !pay) {
            const a = K.el('a', 'ln'); a.href = '#'; a.dataset.deal = 'alpha'; a.setAttribute('aria-label', 'Attach an amount of Alpha');
            css(a, { minHeight: '18px', gap: 'var(--spacing-sm)', padding: '0 var(--spacing-xs)', alignSelf: 'stretch' });
            put(a, K.sic('alpha-matter'), el1('ALPHA'), K.sp(), K.L('AN AMOUNT', 'hint'));
            a.addEventListener('click', e => { e.preventDefault(); if (byToken) i.value = i.value.replace(/(^|\s)#[^\s#]*$/, '$1'); closePick(); pay = { amount: '', from: 'you' }; paintTray(); const f = tray.querySelector('[data-pay] input'); if (f) f.focus(); });
            deals.push(a);
          }
          if (deals.length) { put(out, K.L('A DEAL THEY CAN SIGN', 'hint'), ...deals); n += deals.length; }
          if (!n) put(out, K.empty('NOTHING TO ATTACH'));
        } else if (/^\d{1,2}-\d{1,9}$/.test(q)) {
          await refsFor([q]);
          if (!live()) return;
          out.replaceChildren();
          if (!group('OBJECT', [q])) put(out, K.empty('NOTHING BY THAT ID'));
        } else {
          const low = q.toLowerCase();
          const [people, servers, hulls] = await Promise.all([soft(() => S.people(guild, q)), soft(() => S.commsServers()), me ? soft(() => S.hullReadiness([me], 'all', 0)) : null]);
          if (!live()) return;
          const hits = ((people && people.people) || []).slice(0, 4).map(p => p.player_id), guilds = ((servers && servers.servers) || []).filter(s => String(s.name || '').toLowerCase().includes(low) || String(s.tag || '').toLowerCase().includes(low)).map(s => s.guild_id).slice(0, 3);
          const structs = ((hulls && hulls.rows) || []).filter(r => String(r.type || '').toLowerCase().includes(low)).map(r => r.id).slice(0, 4);
          learnAll(people && people.people);
          await refsFor(hits.concat(guilds, structs));
          if (!live()) return;
          const theirs = hits.flatMap(id => { const card = (hub.refs.get(id) || {}).card || {}; return [card.planet_id, card.fleet_id].filter(x => ANY_ID.test(x || '')).map(x => [x, id]); });
          await refsFor(theirs.map(x => x[0]));
          if (!live()) return;
          out.replaceChildren();
          let n = group('PEOPLE', hits);
          const rows = theirs.map(([id, owner]) => row(id, K.up(nameOf(((hub.refs.get(owner) || {}).card || {}).title, owner)))).filter(Boolean);
          if (rows.length) { put(out, K.L('THEIRS', 'hint'), ...rows.slice(0, 6)); n += rows.length; }
          n += group('GUILDS', guilds) + group('YOUR STRUCTS', structs);
          if (!n) put(out, K.empty('NOTHING BY THAT NAME'));
        }
      } catch (e) { if (live()) fill(out, K.failed(e, null, true)); }
    }
    /* Who you speak as: every identity that can send, from the face. */
    async function speakMenu() {
      if (pick.dataset.open === 'as') return closePick();
      const mine = ++pseq;
      pick.hidden = false; pick.dataset.open = 'as'; first = null; byToken = false;
      const out = css(K.col(), { alignSelf: 'stretch' }), sec = K.sec('SPEAK AS', out); css(sec, { flex: 'none' });
      fill(pick, sec); put(out, K.loading('READING'));
      try {
        const rows = await speakRows(c.onSpeakAs, c.nav, closePick);
        if (mine !== pseq) return;
        fill(out, ...rows);
      } catch (e) { if (mine === pseq) fill(out, K.failed(e, null, true)); }
    }
    const submit = () => {
      const v = i.value.trim();
      /* E: with an amount attached, SEND opens its ticket; the line goes once the Alpha is sent. */
      if (pay && !c.off && v[0] !== '/') {
        const to = c.payTo && c.payTo(), amount = pay.amount, from = pay.from;
        if (!to) { pay = null; paintTray(); return; }
        return void Promise.resolve(window.CommsActs.send(to.id, to.name, amount, from)).then(done => {
          if (!done) return;
          pay = null; paintTray();
          const u = window.StructsUnits ? window.StructsUnits.parseGrams(amount) : null, sentWord = u != null ? K.gramsWord(u, { exact: true }) : String(amount).trim() + 'g';
          /* (C · Focus, in the window: what was sent is OFFERED as TELL #ROOM, never posted by itself; words typed with it still go.) */
          if (WINDOW && c.onPaid) { c.onPaid(to, sentWord); if (i.value.trim() || refs.length) submit(); return; }
          if (!i.value.trim() && !refs.length) i.value = 'SENT ' + sentWord;
          submit();
        });
      }
      if (c.off || (!v && !refs.length)) return;
      const cmd = c.words && c.words() ? null : /^\/(?:ref|attach)(?:\s+(.*))?$/i.exec(v);
      if (cmd) { i.value = ''; hints(); return void picker(cmd[1] || '', false); }
      i.value = ''; recall = -1; hints(); closePick();
      if (v[0] === '/') return void c.onSend(v);
      /* What is attached travels as the ids a message already unfurls. */
      const named = idsIn(window.StructsChatText.said(v)), body = [v].concat(refs.filter(id => !named.includes(id))).filter(Boolean).join(v.includes('\n') || v.includes(FENCE) ? '\n' : ' ');
      refs.length = 0; paintTray();
      if (c.onRefs) c.onRefs([], 'sent');
      c.onSend(body);
    };
    function hints() {
      const v = i.value;
      const tok = v[0] === '/' || c.off || c.attach === false || openFence(v) ? null : /(?:^|\s)#([^\s#]*)$/.exec(v);
      if (tok) picker(tok[1], true); else if (byToken) closePick();
      palette();
    }
    /* The palette: "/" lists what works here, grouped; what is typed filters it (a command or a name it also answers
       to). Once the command is chosen and its argument is being typed, its one row stays as the reminder of what it
       takes. Escape puts it away until the line changes. */
    const palWord = () => (/^\/\S*$/.test(i.value) ? i.value.toLowerCase() : '');
    function palette() {
      const v = i.value, word = palWord();
      const list = c.commands && !c.off && v[0] === '/' && palOff !== v ? c.commands(() => { if (i.value === v) palette(); }) : null;
      let rows = [];
      if (list && word) rows = list.filter(x => x.c.startsWith(word) || (x.alias || []).some(a => a.startsWith(word)));
      else if (list) { const x = commandOf(v.split(/\s+/)[0]); if (x && list.includes(x)) rows = [x]; }
      /* (The rows walked in the order they are drawn: by group, then as listed.) */
      rows = rows.map((x, n) => [x, n]).sort((a, b) => (GROUPS.indexOf(a[0].g) - GROUPS.indexOf(b[0].g)) || (a[1] - b[1])).map(x => x[0]);
      palRows = word ? rows : [];
      if (palAt >= palRows.length) palAt = 0;
      hint.replaceChildren(...commandRows(rows, { role: 'option', idp: PAL.seq + '-', pick: takeCmd }));
      hint.hidden = !rows.length;
      hint.classList.toggle('ms-pal-one', !word && rows.length === 1);
      i.setAttribute('aria-expanded', String(!hint.hidden && !!palRows.length));
      markPal();
    }
    function markPal() {
      const opts = [...hint.querySelectorAll('.ms-cmd')];
      opts.forEach((o, n) => { const on = !!palRows.length && n === palAt; o.classList.toggle('sx-on', on); o.setAttribute('aria-selected', String(on)); });
      const on = palRows.length ? opts[palAt] : null;
      if (on) { i.setAttribute('aria-activedescendant', on.id); if (on.scrollIntoView) { try { on.scrollIntoView({ block: 'nearest' }); } catch (e) { /* no scrolling here */ } } }
      else i.removeAttribute('aria-activedescendant');
    }
    /* A command taken from the palette: one that takes nothing runs (so does one typed whole whose argument may be left
       out: /ping, /as); one that takes something waits on the line for it. */
    function takeCmd(x, complete) {
      palAt = 0;
      const whole = [x.c].concat(x.alias || []).includes(i.value.trim().toLowerCase());
      if (!complete && (!x.arg || (x.optional && whole))) { i.value = whole ? i.value.trim() : x.c; return void submit(); }
      i.value = x.c + ' '; palette(); i.focus();
    }
    /* Escape on a picker row closes the picker alone, and the keys go back where it was opened from. */
    pick.addEventListener('keydown', e => { if (e.key === 'Escape' && !pick.hidden) { e.preventDefault(); e.stopPropagation(); const back = take && take.back; closePick(); if (back) back(); else i.focus(); } });
    i.setAttribute('aria-controls', hint.id); i.setAttribute('aria-autocomplete', 'list'); i.setAttribute('aria-expanded', 'false');
    i.addEventListener('input', () => { recall = -1; if (palOff && palOff !== i.value) palOff = ''; hints(); });
    i.addEventListener('keydown', e => {
      /* (Enter that settles a word being composed, in Korean or Japanese, is not SEND.) */
      if (e.isComposing || e.keyCode === 229) return;
      const pal = !hint.hidden && palRows.length > 0, picking = pick.dataset.open === 'attach' && byToken;
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && MARK[e.key.toLowerCase()]) { e.preventDefault(); return void markUp(i, MARK[e.key.toLowerCase()]); }
      if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey && (e.shiftKey ? !pal : !pal && !picking && openFence(i.value.slice(0, i.selectionStart)))) { e.preventDefault(); return void newLine(i); }
      if (e.key === 'Enter') { e.preventDefault(); if (picking) { if (first) choose(first); } else if (pal) takeCmd(palRows[palAt]); else submit(); }
      else if (e.key === 'Tab' && pal) { e.preventDefault(); takeCmd(palRows[palAt], true); }
      else if (e.key === 'Tab' && i.value) {
        /* (The word the caret is at the end of, on whichever line; "@" in front of a name stays.) */
        const v = i.value, at = i.selectionStart, cut = /\S*$/.exec(v.slice(0, at)).index, tag = v[cut] === '@' ? '@' : '', token = v.slice(cut + tag.length, at).toLowerCase();
        if (!token || at !== i.selectionEnd || /\S/.test(v[at] || '')) return;
        const pool = cut === 0 && v[0] === '/' ? (c.commands ? c.commands() : []).map(x => x.c) : (c.complete ? c.complete(v.slice(0, cut)) : []);
        const hit = pool.find(w => w.toLowerCase().startsWith(token) && w.toLowerCase() !== token);
        e.preventDefault();
        if (hit) { const w = tag + hit + (v[at] === ' ' ? '' : ' '); i.value = v.slice(0, cut) + w + v.slice(at); i.setSelectionRange(cut + w.length, cut + w.length); hints(); }
      } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && pal && recall < 0) { e.preventDefault(); palAt = (palAt + (e.key === 'ArrowDown' ? 1 : palRows.length - 1)) % palRows.length; markPal(); }
      /* (Inside a recalled message of several lines the arrows move the caret; from its first line up, or its last down, they go on.) */
      else if (e.key === 'ArrowUp' && hub.sent.length && (recall >= 0 ? !i.value.slice(0, i.selectionStart).includes('\n') : !i.value)) { e.preventDefault(); recall = Math.min(hub.sent.length - 1, recall + 1); i.value = hub.sent[hub.sent.length - 1 - recall]; }
      else if (e.key === 'ArrowDown' && recall >= 0 && !i.value.slice(i.selectionEnd).includes('\n')) { e.preventDefault(); recall--; i.value = recall < 0 ? '' : hub.sent[hub.sent.length - 1 - recall]; }
      else if (e.key === 'Escape') {
        if (!pick.hidden) { if (byToken) i.value = i.value.replace(/(^|\s)#[^\s#]*$/, '$1'); closePick(); e.stopPropagation(); e.preventDefault(); }
        else if (!hint.hidden) { palOff = i.value; palette(); e.stopPropagation(); e.preventDefault(); }
        else if (c.onEscape && c.onEscape()) { e.stopPropagation(); e.preventDefault(); }
      }
    });
    const send = K.btn('SEND', 'primary', submit);
    /* (.ms-bar: the composer's face, field and SEND, drawn as the owner approved them; the window's language leaves it be.) */
    const bar = K.el('div', 'bx sx-row ms-bar'); css(bar, { gap: 'var(--spacing-sm)', padding: c.small ? 'var(--spacing-xs)' : 'var(--spacing-sm)' });
    const who = speaker(), said = K.up(who.name || who.id || 'YOU');
    const me = K.el('a'); me.href = '#'; me.style.flex = 'none'; me.dataset.speaker = who.id || ''; me.title = 'SPEAKING AS ' + said;
    me.setAttribute('role', 'button'); me.setAttribute('aria-haspopup', 'true'); me.setAttribute('aria-label', 'Speaking as ' + said + '. Switch who you speak as');
    put(me, pp(who.id, null, c.small ? 20 : 28));
    me.addEventListener('click', e => { e.preventDefault(); if (c.onSpeakAs) speakMenu(); else (c.nav || Shell.go)('#comms/identity'); });
    put(bar, me, field, send);
    /* (The Messages window says who you are at its top left: there the line has no SPEAKING AS of its own.) */
    const as = c.small || c.noAs || !who.id ? null : line(K.L('SPEAKING AS', 'hint'), el1(K.up(who.name || who.id), 'primary'), who.name ? K.L(who.id, 'hint') : null);
    if (as) as.dataset.speaking = who.id;
    const dest = K.col(); dest.dataset.to = '1';
    /* (In the window the rows over the bar sit 4 apart, on the language's scale; the bar itself is the owner's.) */
    const node = css(K.col(pick, hint, chip, tray, dest, as, bar), { gap: WINDOW ? '4px' : '2px', alignSelf: 'stretch', flex: 'none' });
    if (c.off) { i.disabled = true; K.disable(send, true); }
    return { node, field: i, attach, dest, attached: () => refs.slice(), pick: (q, takeTo) => picker(q, false, takeTo), closePick, picking: () => !pick.hidden && !!take, pickNode: pick, speak: speakMenu, setChip(kind, who, text, clear) {
      chip.replaceChildren();
      if (!kind) return;
      const t = K.el('span', 'sui-text-tiny el', text); css(t, { color: 'var(--text-hint)', flex: '1' });
      put(chip, css(K.tight(K.L(kind, 'hint'), K.L(K.up(who), 'primary'), t, iconBtn('close', 'Cancel ' + kind.toLowerCase(), clear)), { gap: 'var(--spacing-sm)', padding: '0 var(--spacing-sm)', background: 'var(--surface-default)' }));
    } };
  }

  /* The SPEAK AS list: every identity that can send (and the one on screen). The line's face and the window's
     portrait both open it. → rows, the last the way to Identity. */
  async function speakRows(onSpeakAs, nav, close) {
    const d = await identities();
    const me = (hub.me && hub.me.player_id) || '', rows = d.rows.filter(r => r.send || r.key === hub.key);
    return rows.map(r => {
      const on = r.key === hub.key, b = css(K.tight(pp(r.pid || me, null, 16), el1(r.pid ? K.up(r.name) : 'YOU', on ? 'primary' : null), r.pid ? K.L('REPLICANT', 'hint') : null, K.sp(),
        on ? K.B('SPEAKING', 'solid') : K.link('SPEAK AS', () => { if (close) close(); if (onSpeakAs) onSpeakAs(r.key); })), { minHeight: '18px', gap: 'var(--spacing-sm)', alignSelf: 'stretch' });
      b.dataset.speak = r.key;
      return b;
    }).concat(K.tight(K.sp(), K.link('IDENTITY', () => (nav || Shell.go)('#comms/identity'))));
  }

  window.CommsComposer = composer;
  Object.assign(window.Comms, { commandRows, reactionLabel, speakRows });
})();
