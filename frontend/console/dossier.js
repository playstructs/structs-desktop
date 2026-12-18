/* Structs Desktop — the object pages: ONE page per object, opened where you are (shell.js mounts it over the
 * room screen in front, the rail and the sub-tab still lit; the trail at its head).
 *
 *   #<room screen>/@<player>[/awards|hulls|versus[/<other>]|power|guild|orders|identity]
 *   #<room screen>/@<planet>[/raids|structs|move]      (move: the planet's page with its raid/move ticket open)
 *   #<room screen>/@<struct>        #<room screen>/@<fleet>
 *   and, until their own areas register them, a guild, a substation, a provider, a reactor, an agreement, an allocation.
 *
 * The frame is the same for every kind: the heading (the art, the NAME, its KIND under it, one line of state;
 * unboxed), the object's tabs, then boxes in columns: every panel is a tag over a bordered body of plain rows. The
 * acts are a box of their own at the foot (ACTIONS); every act opens its ticket over the page (Shell.ticket) and
 * never leads to another room. The chain's own fields are shut at the foot (CHAIN RECORD). Every box is read and
 * drawn on its own: one that cannot be read says so and the rest stand.
 *
 *   Shell.open('1-88')   opens the page (Shell.dossier is the same door).
 *
 * A player's name, a guild's name and everything else written on the chain is a stranger's text: it only ever
 * reaches the page through textContent.
 */
(function () {
  'use strict';
  const K = window.Kit, S = window.ConsoleServices, Shell = window.Shell, A = window.ConsoleAwards;
  const KINDS = { 0: 'guild', 1: 'player', 2: 'planet', 3: 'reactor', 4: 'substation', 5: 'struct', 6: 'allocation', 9: 'fleet', 10: 'provider', 11: 'agreement' };
  const ICON = { guild: 'guild', player: 'member', planet: 'planet', reactor: 'in-progress', substation: 'unpowered', struct: 'deploy', allocation: 'transfers', fleet: 'fleet-tile', provider: 'transfers', agreement: 'transfers' };
  const OBJ = /^\d{1,2}-\d{1,9}$/, AMBITS = ['space', 'air', 'land', 'water'], LIVE = ['initiated', 'ongoing', 'shieldsVulnerable'];
  const VIEWS = ['overview', 'awards', 'hulls', 'versus'];

  const kindOf = id => { const m = /^(\d{1,2})-\d{1,9}$/.exec(String(id || '')); return m ? KINDS[Number(m[1])] || null : null; };
  const isId = (id, prefix) => typeof id === 'string' && new RegExp('^' + prefix + '-\\d{1,9}$').test(id);
  const num = v => { const n = Number(v); return v == null || v === '' || typeof v === 'boolean' || !Number.isFinite(n) ? null : n; };
  const int = v => (num(v) == null ? '—' : Math.round(num(v)).toLocaleString('en-US'));
  const said = v => (typeof v === 'string' && v.trim() ? v.trim() : '');
  const times = n => K.num(n) + (n === 1 ? ' TIME' : ' TIMES');
  const el = (text, t) => { const l = K.L(K.up(text), t); l.classList.add('el'); l.title = String(text == null ? '' : text); return l; };
  const why = e => String((e && e.message) || e || 'Unavailable').replace(/^Guild API \d+ \S+: /, '');
  const hidden = () => !!(Shell.hideNames && Shell.hideNames());
  const named = (name, id, own) => (Shell.named ? Shell.named(name || '', id, own) : name || id);
  /* Where Send lives: the Assets area once it is there, the old Vault tab until then. Either way it carries who to. */
  const sendTo = id => ((Shell.has && Shell.has('assets')) || (Shell.areas && Shell.areas().includes('assets')) ? '#assets/send/to/' : '#energy/vault/to/') + encodeURIComponent(id);
  /* A2: SEND opens the ONE send ticket over the page (room-messages.js ConsoleSendTicket), never another room. Without it
     (a window that loads no Messages code) the Send screen is the only way left. */
  const sendHere = (ui, id, name) => (typeof window.ConsoleSendTicket === 'function' ? window.ConsoleSendTicket(id, name || null, ui && ui.ctx) : Shell.go(sendTo(id)));
  /* The shell owns both doors: the map and the conversation beside the room. */
  const toMap = async id => Shell.map(id);
  const message = (id, owner) => Shell.talk(id, owner);
  /* A guild by the name the app knows it by; the id alone when it knows none. Read once. */
  let guildBook = null;
  function guildNames() {
    if (!guildBook) guildBook = Promise.resolve().then(() => (S.guildConnections ? S.guildConnections() : [])).then(v => new Map((Array.isArray(v) ? v : []).filter(g => g && said(g.name)).map(g => [g.guild_id, g.name]))).catch(() => new Map());
    return guildBook;
  }

  /* ── Addresses ───────────────────────────────────────────────────────── */
  /* A way to an object's page, in place: a function (pressed, it opens the page and keeps the trail). */
  const path = (id, view, other) => () => Shell.open(id, view && view !== 'overview' ? view + (view === 'versus' && other ? '/' + other : '') : '');
  const hrefOf = (id, view) => (Shell.objectHref ? Shell.objectHref(id, view && view !== 'overview' ? view : '') : '#');

  /* ── Small pieces ────────────────────────────────────────────────────── */
  /* A portrait from pfp attributes (StructsPfp draws the layers); the member glyph without them. */
  const face = (attrs, size) => K.pp(attrs || null, size);
  /* The heading's art: a portrait is 104 square; the mark of a thing with no portrait (a guild, a planet, a struct) is
     a 24px icon in a 56px box, so the page keeps its foot (CHAIN RECORD) inside the room. */
  const ART = 104, MARK = 56;
  function emblem(icon, color) {
    const s = K.el('span', 'pp sx-icon sx-dossier-mark');
    s.style.width = s.style.height = MARK + 'px'; s.style.color = 'var(--' + (color || 'accent-secondary') + ')';
    s.append(K.ic(icon, 'lg'));
    return s;
  }
  /* The KIND under a name, and a verdict: the display face in the accent (a player's TITLE, a planet's state). */
  const LOUD = { solid: 'accent', default: 'accent', warning: 'warning', destructive: 'destructive' };
  function hbadge(text, tone) {
    const b = K.D(text, LOUD[tone || 'solid'] || 'accent');
    b.classList.add('sx-dossier-loud'); b.dataset.tone = tone || 'solid';
    return b;
  }
  const figureOf = (value, tone) => (value && value.nodeType ? K.add(K.D('', tone), [value]) : K.D(value == null ? '—' : value, tone));
  /* A row of a box that holds a figure: what it is (a quiet word under it), the figure in the display face (a quiet
     word beside it). */
  function reading(label, value, sub, tone, tail) {
    const r = K.el('div', 'ln sx-dossier-reading'), under = sub ? K.L(sub, 'hint') : null, what = K.col(K.L(label, 'hint'), under);
    what.classList.add('sx-flush', 'ds-what'); if (under) { under.classList.add('sx-whole'); under.title = String(sub); }
    K.add(r, [what, K.sp(), figureOf(value, tone), tail ? K.L(tail, 'hint') : null]);
    r.dataset.reading = label;
    return r;
  }
  /* A reading on its own: a tagged box, the figure in the display face (a bar beside it). */
  function big(label, value, tone, beside) {
    const s = K.sec(label, K.add(K.el('div', 'ln sx-dossier-reading'), [figureOf(value, tone), beside]));
    s.classList.add('sx-dossier-sec', 'sx-dossier-big'); s.dataset.reading = label;
    return s;
  }
  /* The columns of a player's page: the player, what they hold and own, what they have done. */
  const PC = '204px minmax(0, 1fr) minmax(0, 1fr)';
  /* Sections in columns: cols('196px minmax(0, 1.12fr) minmax(0, 1fr)', [a], [b], [c]); one column when narrow. */
  function cols(tpl, ...list) {
    const g = K.el('div', 'sx-dossier-cols');
    g.style.gridTemplateColumns = tpl;
    for (const c of list) { const col = K.el('div', 'col sx-dossier-col'); K.add(col, c); g.append(col); }
    return g;
  }
  const sec = (title, ...kids) => { const s = K.sec(title, ...kids); s.classList.add('sx-dossier-sec'); s.dataset.sec = String(title).split(' · ')[0]; return s; };
  const ruled = node => { node.classList.add('sx-dossier-rule'); return node; };
  /* An icon in an outlined box: a door of the heading. */
  function door(icon, label, act) {
    const a = K.link('', act); a.replaceChildren(K.ibox(icon, 'accent-secondary', 24));
    a.classList.add('sx-dossier-door'); a.setAttribute('aria-label', label); a.title = label;
    return a;
  }
  /* A name that opens that object's dossier. */
  const to = (id, text, t) => { const a = K.link(K.up(text || id), path(id), t); a.href = hrefOf(id); return a; };
  /* A pair of readings each way (BY YOU · ON YOU, US · THEM). */
  function pair(k, a, b, ta, tb, o) {
    const r = K.el('div', 'sx-dossier-pair' + (o && o.head ? ' sx-head' : '') + (o && o.large ? ' sx-large' : ''));
    const f = (x, t) => (x && x.nodeType ? x : o && o.large ? K.D(x, t) : K.L(x, t));
    r.append(k && k.nodeType ? k : K.L(k, 'hint'), f(a, ta), f(b, tb));
    return r;
  }
  /* Raids each way between two sides, from a list of the raids the app holds. */
  const wonOf = list => list.filter(r => r.status === 'raidSuccessful').length;
  const oreOf = list => list.reduce((n, r) => n + (r.status === 'raidSuccessful' ? num(r.seized_ore) || 0 : 0), 0);

  /* How long a block is NOW, in seconds, from the game stats the app already keeps: the pace the backend measured
     (`totals.blocks_per_hour`), else the hourly ring's own last rows (their time against their height). The block
     time is not a constant (5.3 s, then 1.6 s in 2026-12): with no measure there is no age, only the block count. */
  function blockSeconds(stats) {
    const t = (stats && stats.totals) || {}, per = num(t.blocks_per_hour);
    if (per && per >= 300 && per <= 7200) return 3600 / per;
    const rows = ((stats && stats.liveness) || []).filter(r => r && num(r.ts_ms) && num(r.height)), z = rows[rows.length - 1];
    const a = z ? rows.slice().reverse().find(r => z.ts_ms - r.ts_ms >= 1800000 && z.ts_ms - r.ts_ms <= 6 * 3600000 && r.height < z.height) : null;
    const sec = a ? (z.ts_ms - a.ts_ms) / 1000 / (z.height - a.height) : null;
    return sec && sec >= 0.5 && sec <= 12 ? sec : null;
  }
  /* A line the app wrote, in History's own words (room-intel.js: Replicant, web board, real plurals). */
  const histWords = text => (window.IntelWords && window.IntelWords.said ? window.IntelWords.said(text) : String(text == null ? '' : text));
  /* A date the backend wrote as 2026-12-12, the way every other screen writes a day: DEC 12. */
  const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  const dayWord = d => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d || '')); return m && MONTHS[Number(m[2]) - 1] ? MONTHS[Number(m[2]) - 1] + ' ' + Number(m[3]) : '—'; };
  /* A guild token's base units as the Token page writes them: whole units, every decimal place kept, never rounded
     (535160 is 0.53516). */
  function tokenUnits(base) {
    const src = String(base == null ? '' : base).trim();
    if (!/^\d+(\.\d+)?$/.test(src)) return null;
    const whole = src.split('.')[0].padStart(7, '0'), int6 = whole.slice(0, -6).replace(/^0+(?=\d)/, ''), frac = whole.slice(-6).replace(/0+$/, '');
    return Number(int6).toLocaleString('en-US') + (frac ? '.' + frac : '');
  }

  /* ── The reads of one page ───────────────────────────────────────────── */
  /* Each read is asked once and shared by the sections that use it; a section that failed asks its own again.
     What a page last read is kept (LAST, by object and read) so the page opened again draws it at once and then
     what it reads now. An answer that says it is behind (`last_known`: the app's last copy while its galaxy reading
     catches up; `refreshing`: a record being rebuilt behind it) is asked again a few times, and the sections that
     drew it are drawn again when the answer changes. */
  const LAST = new Map(), LAST_KEEP = 300, AGAIN_MS = [1500, 5000, 15000, 45000];
  const behind = v => !!v && typeof v === 'object' && (v.last_known === true || v.refreshing === true);
  const same = (a, b) => { try { return JSON.stringify(a) === JSON.stringify(b); } catch (e) { return false; } };
  function keep(k, v) { LAST.delete(k); LAST.set(k, v); if (LAST.size > LAST_KEEP) LAST.delete(LAST.keys().next().value); }
  function reads(scope, alive) {
    const defs = {}, got = {}, subs = {}, at = k => scope + '|' + k;
    const tell = key => (subs[key] || []).forEach(fn => { try { fn(); } catch (e) { /* a section's own failure */ } });
    const again = (key, prev, n) => {
      if (n >= AGAIN_MS.length) return;
      setTimeout(() => {
        if (alive && !alive()) return;
        Promise.resolve().then(defs[key]).then(v => {
          const changed = !same(v, prev);
          if (changed) { got[key] = Promise.resolve(v); keep(at(key), v); tell(key); }
          /* A record being rebuilt is asked until it lands; the app's last copy only until asking again changes nothing. */
          if (v && v.refreshing === true ? true : behind(v) && changed) again(key, v, n + 1);
        }, () => { /* the drawn answer stands */ });
      }, AGAIN_MS[n]);
    };
    return {
      def(key, fn) { defs[key] = fn; },
      get(key) {
        if (!got[key]) {
          got[key] = Promise.resolve().then(defs[key]);
          got[key].then(v => { keep(at(key), v); if (behind(v)) again(key, v, 0); }, () => {});
        }
        return got[key];
      },
      /* What this read answered last time, or undefined. */
      last(key) { return LAST.get(at(key)); },
      /* Run fn whenever a read answers again with something new. */
      on(key, fn) { (subs[key] = subs[key] || []).push(fn); },
      drop(key) { delete got[key]; },
    };
  }

  /* ── The frame every kind shares ─────────────────────────────────────── */
  /* The page of one object, drawn into the body shell.js mounted under the trail. tab: the tab word in the address. */
  function render(ctx, id, tab) {
    const root = K.el('div', 'sx-dossier');
    ctx.host.append(root);
    const kind = kindOf(id), view = kind === 'player' ? (PLAYER_TABS.map(t => t.toLowerCase()).includes(tab) ? tab : 'overview') : tab || 'overview';
    draw(ctx, root, { id, view, other: kind === 'player' && view === 'versus' && isId((ctx.obj.extra || [])[0], '1') ? ctx.obj.extra[0] : null, move: kind === 'planet' && ctx.obj.take('move') });
  }
  const PLAYER_TABS = ['OVERVIEW', 'AWARDS', 'HULLS', 'VERSUS', 'POWER', 'GUILD', 'ORDERS', 'IDENTITY'];
  const PLANET_TABS = ['OVERVIEW', 'RAIDS', 'STRUCTS'];

  function draw(ctx, root, st) {
    const id = st.id, kind = kindOf(id);
    const hero = K.el('div', 'sx-dossier-hero'), tabs = K.el('div', 'col sx-dossier-tabs'), body = K.el('div', 'sx-dossier-body'), chain = K.col(), status = K.col();
    /* The acts and what an act answered stand together at the foot, over the shut chain record. */
    const actBox = K.col(), actSlot = K.el('div', 'col sx-dossier-actslot'); actSlot.append(actBox, status);
    const foot = K.el('div', 'sx-dossier-foot'); foot.append(actSlot, chain);
    root.replaceChildren(hero, tabs, body, foot);
    root.dataset.kind = kind || (OBJ.test(id || '') ? 'object' : ''); root.dataset.view = st.view;
    const R = reads(id || '', () => ctx.alive() && root.isConnected);
    const ui = {
      id, kind, view: st.view, other: st.other, ctx, R, hero, body, status, root, actSlot, tabs,
      /* The deep route's act (…/move), taken once: a page read again does not open it again. */
      asked(what) { const was = !!st[what]; st[what] = false; return was; },
      alive: () => ctx.alive() && root.isConnected,
      /* A part of the page: "reading", then draw(values), or the failure in its own words with a retry of its own.
         keys: reads this part needs; one ending in ? may fail (its value is null). */
      part(what, keys, drawPart, host) {
        const slot = host || K.col(); slot.classList.add('sx-dossier-part');
        const bare = keys.map(k => k.replace(/\?$/, ''));
        let shown = null;
        /* A part that fills places of its own (the header) answers nothing. */
        const paint = v => {
          if (!ui.alive() || (shown && same(shown, v))) return;
          shown = v;
          try { const out = drawPart(...v); if (out !== undefined) K.put(slot, out); } catch (e) { slot.replaceChildren(K.failed(e, null, true)); }
        };
        const fresh = () => Promise.all(keys.map(k => (k.endsWith('?') ? R.get(k.slice(0, -1)).catch(() => null) : R.get(k))));
        const run = () => {
          shown = null;
          if (slot === hero) { body.hidden = false; foot.hidden = false; }
          /* Last time's answers, when every read this part cannot do without has one: drawn now, redrawn below. */
          const before = keys.map((k, i) => { const v = R.last(bare[i]); return v === undefined && k.endsWith('?') ? null : v; });
          if (before.every(v => v !== undefined)) paint(before); else slot.replaceChildren(K.loading(what));
          fresh().then(paint, e => {
            if (!ui.alive() || shown) return;
            /* When the object itself cannot be read the header says so, once; nothing is drawn under it. */
            if (slot === hero) { body.hidden = true; foot.hidden = true; }
            slot.replaceChildren(K.failed(why(e), () => { bare.forEach(k => R.drop(k)); ui.reload(); }, slot !== hero));
          });
        };
        bare.forEach(k => R.on(k, () => fresh().then(paint, () => {})));
        run();
        return slot;
      },
      /* A reading that fills a place already drawn (a badge, a count): nothing is shown while it is read or when it cannot be. */
      when(keys, fill) {
        const bare = keys.map(k => k.replace(/\?$/, ''));
        let shown = null;
        const put = v => { if (!ui.alive() || (shown && same(shown, v))) return; shown = v; try { fill(...v); } catch (e) { /* that place stays empty */ } };
        const run = () => Promise.all(bare.map(k => R.get(k).catch(() => null))).then(put);
        /* Last time's answers first, as a part does; then what is read now; then each newer answer. */
        const before = bare.map(k => { const v = R.last(k); return v === undefined ? null : v; });
        if (bare.every(k => R.last(k) !== undefined)) put(before);
        run();
        bare.forEach(k => R.on(k, run));
      },
      name(text) { if (text && ctx.obj) ctx.obj.name(String(text)); },
      /* ACTIONS: the acts that apply, the first the one a player most likely came for. items: [label, act, tone, name].
         In a column the buttons are stacked; at the foot they are one line, and (but on a player, whose chain record
         is a line of its own) the line ends with the door to the chain record. */
      acts(items) {
        const list = items.filter(Boolean), btns = [], stack = !foot.contains(actSlot), door = !stack && kind !== 'player' && !!list.length;
        const line = K.el('div', (stack ? 'col' : 'ln') + ' sx-dossier-acts'); line.dataset.form = stack ? 'stack' : 'row';
        let lead = true;
        const shut = [];
        list.forEach((it, i) => {
          /* [label, act, tone, name, shut]: a shut act is drawn disabled, its true reason beside the line. */
          if (it[4]) { const b = K.btn(it[0], it[2] || 'secondary', null, true); b.title = K.up(it[4]); b.setAttribute('aria-label', (it[3] || it[0]) + ': ' + it[4]); b.dataset.shut = '1'; shut.push(K.up(it[0]) + ' \u00b7 ' + K.up(it[4])); line.append(b); return; }
          const tone = it[2] || (lead ? 'primary' : 'secondary'); lead = false;
          const b = K.btn(it[0], tone, async () => {
            status.replaceChildren();
            if (typeof it[1] === 'string') return Shell.go(it[1]);
            btns.forEach(x => K.disable(x, true));
            try { await it[1](); } catch (e) { if (status.isConnected) status.replaceChildren(K.failed(e)); }
            btns.forEach(x => K.disable(x, false));
          });
          if (it[3]) b.setAttribute('aria-label', it[3]);
          btns.push(b); line.append(b);
        });
        if (shut.length) { const w = K.L(shut.join(' \u00b7 '), 'hint'); w.classList.add('el', 'sx-dossier-why'); w.title = shut.join(' \u00b7 '); line.append(K.sp(), w); }
        if (door && ui.chainDoor) line.append(K.sp(), ui.chainDoor());
        actBox.replaceChildren(...(list.length ? [sec('ACTIONS', line)] : []));
        if (ui.chainInline) ui.chainInline(door);
      },
      reload() { draw(ctx, root, st); },
    };

    if (!OBJ.test(id || '')) { hero.replaceChildren(K.empty('NOT AN OBJECT ID')); return; }
    /* (The chain record is defined first: the header reads its block for LAST ACT.) */
    chainRecord(ui, chain, !kind);
    try { ({ player, planet, guild, struct: structPage, fleet: fleetPage }[kind] || object)(ui); } catch (e) { body.replaceChildren(K.failed(e, ui.reload)); }
  }

  /* The heading, unboxed: the art, the NAME in the display face, its KIND under it in the accent display face (a
     player's title, GUILD, PLANET · OPEN, the object's kind), then one line of state. What leads elsewhere stands at
     the right: a count, the doors. Answers the place of the KIND, for a kind that arrives later (a player's title). */
  function header(ui, o) {
    const name = K.D(K.up(o.name)); name.classList.add('el', 'sx-dossier-name'); name.title = String(o.name); K.heading(name, 2);
    const kind = K.el('div', 'ln sx-dossier-kind'), state = K.el('div', 'ln sx-dossier-state');
    K.add(kind, [o.kind]); K.add(state, o.state || []);
    const text = K.el('div', 'col sx-dossier-id'); text.append(name, kind, state);
    const doors = o.doors && o.doors.filter(Boolean).length ? K.add(K.el('span', 'sx-dossier-doors'), o.doors) : null;
    const side = o.right || doors ? K.add(K.el('div', 'col sx-dossier-side'), [o.right, doors]) : null;
    ui.hero.replaceChildren(K.add(K.el('div', 'sx-dossier-head'), [o.mark, text, side]));
    ui.name(o.short || o.name);
    return { kind };
  }

  /* CHAIN RECORD: the chain's own field names and values, as they are stored. Shut until asked for: one quiet ruled
     line at the foot (a player), or a door at the end of the ACTIONS line (everything else). Opened it is a box. */
  function chainRecord(ui, host, startOpen) {
    const id = ui.id;
    let open = !!startOpen, inline = false, door = null;
    ui.R.def('chain', async () => {
      const answer = await S.objectRecords([id]), rec = ((answer && answer.records) || []).find(r => r && r.id === id);
      if (!rec) throw Error('No record returned.');
      return rec;
    });
    const fieldsOf = rec => {
      const out = [], body = (rec && rec.record) || {};
      const put = (k, v) => { if (v == null || v === '') return; if (Array.isArray(v)) { const list = v.filter(x => x != null && x !== '' && typeof x !== 'object'); if (list.length) out.push([k, list.join(', ')]); } else if (typeof v !== 'object') out.push([k, String(v)]); };
      for (const k of Object.keys(body)) { const v = body[k]; if (v && typeof v === 'object' && !Array.isArray(v)) { for (const kk of Object.keys(v)) { if (v[kk] && typeof v[kk] === 'object' && !Array.isArray(v[kk])) for (const k3 of Object.keys(v[kk])) put(kk + '.' + k3, v[kk][k3]); else put(kk, v[kk]); } } else put(k, v); }
      if (rec && rec.height) out.push(['readAtBlock', String(rec.height)]);
      return out;
    };
    const copy = (text, note) => K.link(note, async e => { const a = e && e.currentTarget; try { await navigator.clipboard.writeText(text); if (K.say) K.say('Copied'); if (a) a.firstChild.textContent = 'COPIED'; } catch (err) { if (a) a.firstChild.textContent = 'COULD NOT COPY'; } });
    const says = a => { a.setAttribute('aria-expanded', String(open)); a.setAttribute('aria-label', (open ? 'Hide' : 'Show') + ' the chain record'); return a; };
    const flip = () => { open = !open; if (door) says(door); paint(); };
    const paint = () => ui.part('READING THE CHAIN RECORD', ['chain'], rec => {
      if (inline && !open) return null;
      const line = K.el('div', 'ln sx-tight sx-dossier-chain'); line.dataset.open = String(open);
      if (rec.absent) { line.append(K.L('CHAIN RECORD', 'hint'), K.L('NOT ON THE CHAIN', 'hint')); return line; }
      if (rec.error || !rec.record) throw Error(rec.error || 'Object reading unavailable.');
      const fields = fieldsOf(rec), address = (fields.find(f => f[0] === 'primaryAddress' && /^structs1[0-9a-z]{6,}$/.test(f[1])) || fields.find(f => /^structs1[0-9a-z]{6,}$/.test(f[1])) || [])[1];
      const ways = [address ? copy(address, 'COPY ADDRESS') : null, open ? copy(JSON.stringify(rec.record, null, 1), 'COPY ALL') : null, says(K.link(open ? 'HIDE' : 'SHOW', flip))];
      if (!open) return K.add(line, [K.ic('caret-right', 'sm', 'accent-secondary'), K.heading(K.L('CHAIN RECORD', 'hint')), K.L(fields.length + ' FIELDS', 'hint'), K.sp(), ways]);
      const grid = K.el('div', 'sx-dossier-fields');
      for (const [k, v] of fields) { const f = K.el('div', 'ln sx-tight sx-dossier-field'); const val = K.T(v); val.dataset.asWritten = '1'; val.title = v; f.append(K.T(k, 'hint'), K.sp(), val); grid.append(f); }
      const box = K.sec('CHAIN RECORD · ' + fields.length + ' FIELDS', grid, ruled(K.tight(K.sp(), ways)));
      box.classList.add('sx-dossier-sec', 'sx-dossier-chain'); box.dataset.open = 'true';
      return box;
    }, host);
    /* The door at the end of the ACTIONS line, and whether the record stands behind it. */
    ui.chainDoor = () => { door = says(K.link('CHAIN RECORD', flip)); door.classList.add('sx-dossier-chaindoor'); return door; };
    ui.chainInline = on => { if (inline === !!on) return; inline = !!on; paint(); };
    paint();
  }

  /* ── A player ────────────────────────────────────────────────────────── */
  /* The other players whose dossier was opened, newest first: what VERSUS offers on your own. */
  const RECENT_KEY = 'structs.console.record.recent';
  function recentRecords() {
    try { const v = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); return (Array.isArray(v) ? v : []).filter(x => x && isId(x.id, '1')).slice(0, 6); } catch (e) { return []; }
  }
  function noteRecord(id, name) {
    if (!isId(id, '1')) return;
    const next = [{ id, name: String(name || '') }].concat(recentRecords().filter(x => x.id !== id)).slice(0, 6);
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch (e) { /* private mode */ }
  }
  const achievements = async id => { const a = await S.playerAchievements(id); if (!a || a.player_id !== id || !a.counters || typeof a.counters !== 'object') throw Error('Service record unavailable.'); A.remember(id, a); return a; };
  const entityOf = p => (p && p.entity && p.entity.Player) || {};
  /* A guild's stance word, as Guild ▸ Diplomacy has it. */
  const STANCE = { none: ['NEUTRAL', 'default'], rival: ['RIVAL', 'destructive'], ally: ['ALLY', 'solid'], partner: ['PARTNER', 'solid'], yours: ['YOURS', 'solid'] };
  function stanceOf(lists, guildId) {
    if (!guildId || !lists) return null;
    try { return S.guildStanding({ lists: { yours: [], allied: [], rival_guilds: [], ...lists } }, guildId); } catch (e) { return null; }
  }
  /* A player's planet on a page about that player: its name, and one with no name of its own is THEIR PLANET (YOUR
     PLANET on your own page). Elsewhere an unnamed planet is called by its owner (kit.js K.place). */
  const UNNAMED = self => (self ? 'YOUR PLANET' : 'THEIR PLANET');
  const ownPlace = (planetId, self) => (K.places.name(planetId) ? K.up(K.placeText(planetId)) : UNNAMED(self));
  /* How a player stands to you: you, your replicant, your guild, or their guild's stance word. */
  function relation(id, p, me, war, detail) {
    const lists = war && war.lists, guildId = isId(p.guildId, '0') ? p.guildId : '';
    const self = !!me && me.player_id === id, yours = !self && !!detail && detail.index != null;
    const same = !self && !!me && !!guildId && me.guild_id === guildId;
    const st = self || same ? null : stanceOf(lists, guildId);
    return { self, yours, same, stance: st === 'yours' ? null : st, allied: self || yours || same || st === 'ally' || st === 'partner' || st === 'yours', lists };
  }
  /* What a planet's reading says of it: UNDER RAID, OPEN (its owner's Command Ship is not on station), SECURE. */
  function planetState(s) {
    if (!s) return null;
    if (LIVE.includes(said(s.raid_status))) return ['UNDER RAID', 'destructive'];
    return s.owner_defenses_secure === false ? ['OPEN', 'warning'] : s.owner_defenses_secure === true ? ['SECURE', 'default'] : null;
  }
  /* The owner's Command Ship, as the planet's reading has it: on station, destroyed, or not there. */
  function commandShip(s, owner) {
    if (!s || !Array.isArray(s.structs)) return null;
    const c = s.structs.find(u => u && u.is_command && (!owner || !u.owner || u.owner === owner));
    return c ? (c.destroyed ? 'destroyed' : 'home') : s.structs.some(u => u && 'is_command' in u) || s.owner_defenses_secure === false ? 'away' : null;
  }

  function player(ui) {
    const id = ui.id, R = ui.R;
    R.def('profile', async () => { const p = await S.playerProfile(id); if (entityOf(p).id !== id) throw Error('Player reading unavailable.'); return p; });
    R.def('me', () => S.accountContext());
    R.def('war', () => S.combatRelationships());
    R.def('detail', () => S.playerDetail(id));
    R.def('guilds', guildNames);
    R.def('ach', () => achievements(id));
    R.def('cards', async () => { const p = entityOf(await R.get('profile')), ids = [p.planetId, p.fleetId].filter(x => isId(x, '2') || isId(x, '9')); return ids.length ? S.objectSummaries(ids) : null; });
    R.def('station', async () => { const p = entityOf(await R.get('profile')); return isId(p.substationId, '4') ? S.objectRecords([p.substationId]) : null; });
    R.def('planet', async () => { const p = entityOf(await R.get('profile')); if (!isId(p.planetId, '2')) return null; const st = await S.raidState(p.planetId); if (!st || !st.snapshot) throw Error((st && st.reason) || 'Planet reading unavailable.'); return st.snapshot; });
    R.def('raids', () => S.raids());
    R.def('recent', () => S.activity(id));
    R.def('pace', () => S.gameStats());
    /* A2: your (and your replicants') Alpha in and out a day and stored ore over 14 days; the Command Ship's id, so its
       page is one press from OWNS (on the planet's reading; away with the fleet, yours only, the fleet's). */
    const whose = async () => { const [me, detail] = await Promise.all([R.get('me').catch(() => null), R.get('detail').catch(() => null)]); return { self: !!me && me.player_id === id, yours: !!detail && detail.index != null }; };
    R.def('alphaDays', async () => { const o = await whose(); return o.self || o.yours ? S.alphaDays(id, 14) : null; });
    R.def('oreDays', async () => { const o = await whose(); return (o.self || o.yours) && X() && X().recorded ? (await X().recorded([{ source: 'stat', metric: 'ore', subject: id }], 14 * 86400))[0] : null; });
    R.def('cmdId', async () => {
      const p = entityOf(await R.get('profile')), snap = isId(p.planetId, '2') ? await R.get('planet').catch(() => null) : null;
      const c = snap && Array.isArray(snap.structs) ? snap.structs.find(u => u && u.is_command && !u.destroyed && (!u.owner || u.owner === id)) : null;
      if (c) return c.id;
      const o = await whose();
      if (!(o.self || o.yours) || !isId(p.fleetId, '9')) return null;
      const st = await S.fleetState(p.fleetId), f = st && st.snapshot, c2 = f && Array.isArray(f.structs) ? f.structs.find(u => u && u.is_command && !u.destroyed && u.owner === id) : null;
      return c2 ? c2.id : null;
    });
    R.def('beside', async () => { const me = await R.get('me').catch(() => null), left = ui.other || (me && me.player_id) || null; return left && left !== id ? { id: left, you: !!me && left === me.player_id, ach: await achievements(left), profile: me && left === me.player_id ? null : await S.playerProfile(left).catch(() => null) } : null; });

    const HEAD = ['profile', 'me?', 'war?', 'detail?', 'guilds?'];
    const guildOf = (profile, guilds) => { const p = entityOf(profile), gid = isId(p.guildId, '0') ? p.guildId : ''; return { id: gid, name: said(profile.guild && profile.guild.name) || (gid && guilds && guilds.get(gid)) || gid }; };
    const shown = p => (said(p.name) ? named(p.name, id) : id);

    /* The player's tabs: ONE set for every player. A tab that cannot be used on this player is drawn shut with its
       true reason, never left out. */
    /* (A3: a player in a guild a founder account of yours owns or serves in has an open GUILD tab: that account acts.) */
    R.def('held', () => (X() && X().heldGuilds ? X().heldGuilds() : null));
    const paintTabs = (rel, guildId, held) => {
      const shut = {};
      if (rel && !rel.self && !rel.yours) { shut.ORDERS = 'NOT YOURS'; shut.IDENTITY = 'NOT YOURS'; }
      if (rel && !rel.self && !rel.same && !(held && guildId && held[guildId])) shut.GUILD = 'NOT IN YOUR GUILD';
      ui.tabs.replaceChildren(ui.ctx.obj.tabs(PLAYER_TABS, shut, PLAYER_TABS.find(t => t.toLowerCase() === ui.view)));
    };
    paintTabs(null);
    ui.when(HEAD.concat(['held']), (profile, me, war, detail, guilds, held) => { if (profile) { const p = entityOf(profile); paintTabs(relation(id, p, me, war, detail), isId(p.guildId, '0') ? p.guildId : '', held); } });

    /* The heading: the portrait, the NAME, the TITLE under it as the kind, one line of state (id, guild, rank, stance,
       power, last act); the awards count and the doors at the right. */
    ui.part('READING ' + id, HEAD, (profile, me, war, detail, guilds) => {
      const p = entityOf(profile), grid = profile.entity.gridAttributes || {}, g = guildOf(profile, guilds), rel = relation(id, p, me, war, detail);
      const planetId = isId(p.planetId, '2') ? p.planetId : '', rank = num(p.guildRank);
      if (!rel.self) noteRecord(id, hidden() ? '' : p.name);
      const count = K.el('span', 'sx-dossier-slot'), power = K.el('span', 'sx-dossier-slot'), last = K.el('span', 'sx-dossier-slot');
      const lists = rel.lists, grudge = lists && Array.isArray(lists.grudges) ? lists.grudges.find(x => x && x.player_id === id) || null : null;
      const isProtected = lists && Array.isArray(lists.protected_players) ? lists.protected_players.includes(id) : false;
      const st = rel.stance ? STANCE[rel.stance] : null;
      const state = [K.L(id, 'hint'), g.id ? K.L('·', 'hint') : null, g.id ? to(g.id, g.name) : K.L('· NO GUILD', 'hint'), g.id && rank != null ? K.L('· RANK ' + rank, 'hint') : null,
        rel.self ? K.B('YOU', 'solid') : null,
        rel.yours ? [K.B('REPLICANT'), K.L('OF', 'hint'), me && me.player_id ? to(me.player_id, 'YOU') : K.L('YOU')] : null,
        rel.same && !rel.yours ? K.B('SAME GUILD') : null,
        st ? K.B(st[0], st[1]) : null,
        /* A rival of your own (Armada raids RIVALS FIRST): someone you marked, or who hit you. Not the guild's War
           plan, and never said of your own guild or your own replicants. */
        grudge && !grudge.expired && !rel.allied && (grudge.muted || rel.stance !== 'rival') ? K.B(grudge.muted ? (rel.stance === 'rival' ? 'MUTED' : 'RIVAL · MUTED') : 'RIVAL', 'warning') : null,
        isProtected && !rel.allied ? K.B('NEVER RAIDED') : null,
        power, last];
      const head = header(ui, {
        mark: hidden() && !rel.self ? face(null, ART) : face(p.pfpClientRenderAttributes, ART), name: said(p.name) ? shown(p) : 'PLAYER ' + id, short: shown(p), right: count, state,
        doors: rel.self ? [planetId ? door('planet', 'Map of ' + K.placeText(planetId), () => toMap(planetId)) : null]
          : [door('phone', 'Message ' + shown(p), () => message(id)), door('send-alpha', 'Send to ' + shown(p), () => sendHere(ui, id, said(p.name))), planetId ? door('planet', 'Map of ' + K.placeText(planetId), () => toMap(planetId)) : null],
      });
      /* A2: the title's next rung under it: the defining figure of the family the title is from, OF the next rung's. */
      const rung = K.el('div', 'ln sx-dossier-rung'); head.kind.after(rung);
      ui.when(['ach'], a => {
        if (!a) return;
        if (A.title(a)) { head.kind.replaceChildren(hbadge(A.title(a))); head.kind.firstChild.dataset.title = '1'; }
        const best = A.standing(a).filter(x => x.tier > 0).sort((x, y) => y.tier - x.tier)[0], e = best ? A.entry(a, best.counter) : null;
        K.put(rung, e && !e.unknown && e.next != null ? [A.figure(e.value, e.row), K.L('OF', 'hint'), A.figure(e.next, e.row, 'hint')] : null);
        rung.dataset.rung = e && e.next != null ? e.row.key : '';
        if (a.coverage && a.coverage.combat !== 'full') { const nr = K.B('COMBAT NOT RECORDED', 'warning'); nr.dataset.unread = 'combat'; count.replaceChildren(nr); }
        else { const c = K.link('', path(id, 'awards')); c.replaceChildren(K.L('AWARDS', 'hint'), K.L(A.earned(a) + ' OF ' + A.TOTAL, 'primary')); c.classList.add('sx-dossier-count'); c.setAttribute('aria-label', 'Awards: ' + A.earned(a) + ' of ' + A.TOTAL); count.replaceChildren(c); }
      });
      /* The chain's online rule: own capacity + the connected substation's share − load − structs' load ≥ 0.
         With a substation that could not be read the answer is not known: it is said so, never guessed. */
      ui.when(['station'], station => {
        const pw = powerOf(grid, p, station);
        if (pw.state === 'on') power.replaceChildren(K.B('POWERED')); else if (pw.state === 'short') power.replaceChildren(K.B('NO POWER', 'warning')); else if (pw.state === 'unread') power.replaceChildren(K.B('POWER NOT READ'));
      });
      /* CHARGE SPENT: the chain's lastAction is the block of the player's last act that SPENT charge (an attack, a
         build, a move, a guard: mining, refining, sending and infusing do not move it), against the block the chain
         record was read at. An age only at the chain's measured pace; else the blocks, in full. */
      ui.when(['chain', 'pace?'], (rec, stats) => {
        const at = num(grid.lastAction), h = rec && num(rec.height), sec = blockSeconds(stats);
        if (at && h && h >= at) { const l = K.L('· CHARGE SPENT ' + (sec ? K.span((h - at) * sec) + ' AGO' : int(h - at) + ' BLOCKS AGO'), 'hint'); l.dataset.last = sec ? 'age' : 'blocks'; last.replaceChildren(l); }
      });
    }, ui.hero);

    if (ui.view === 'awards') awardsView(ui);
    else if (ui.view === 'hulls') ui.body.append(ui.part('READING THE TALLIES', ['ach'], a => hullsView(ui, a)));
    else if (ui.view === 'versus') versusView(ui);
    else if (['power', 'guild', 'orders', 'identity'].includes(ui.view) && X()) X().playerTab(ui, ui.view, HEAD);
    else overview(ui, HEAD);
    /* A tab with acts of its own (POWER, GUILD, ORDERS, IDENTITY) draws its own ACTIONS. */
    if (!['power', 'guild', 'orders', 'identity'].includes(ui.view) || !X()) playerActs(ui, HEAD, guildOf, shown);
  }
  function powerOf(grid, p, station) {
    const load = num(grid.load) || 0, sload = num(grid.structsLoad) || 0, cap = num(grid.capacity) || 0, stationId = isId(p.substationId, '4') ? p.substationId : '';
    const srec = station && Array.isArray(station.records) ? station.records.find(r => r && r.id === stationId) : null;
    const share = srec && srec.record && !srec.error ? num((srec.record.gridAttributes || {}).connectionCapacity) : null;
    const gridRead = Object.keys(grid).length > 0;
    const headroom = !gridRead ? null : stationId ? (share == null ? null : cap + share - load - sload) : cap - load - sload;
    return { load: load + sload, cap: stationId && share == null ? null : cap + (share || 0), state: headroom == null ? (gridRead && load + sload === 0 ? null : 'unread') : headroom >= 0 ? 'on' : 'short', read: gridRead };
  }

  /* OVERVIEW: three columns of boxes. The first is the player (STANDING, then ACTIONS closing it); then what they
     hold and own; then what they have done (and, for someone else, what is between you first). */
  function overview(ui, HEAD) {
    const id = ui.id;
    const wonRow = a => { const won = A.read(a, 'raids_won'), launched = A.read(a, 'raids_launched'); return reading('RAIDS WON', won == null ? '—' : int(won), '', won ? 'primary' : 'hint', launched == null ? '' : 'OF ' + int(launched)); };
    const cardOf = (cards, oid) => ((cards && cards.refs) || []).find(c => c && c.id === oid) || null;
    /* STANDING: a row a family, the tier of its defining counter. */
    const standing = ui.part('READING THE RECORD', ['ach'], a => sec('STANDING', ...A.strip(a)));
    standing.dataset.part = 'standing';
    /* HOLDINGS: the figures that matter most; which ones depends on how the player stands to you. */
    const holdings = ui.part('READING', HEAD.concat(['ach?', 'planet?', 'cards?']), (profile, me, war, detail, guilds, a, snap, cards) => {
      const p = entityOf(profile), grid = profile.entity.gridAttributes || {}, rel = relation(id, p, me, war, detail), planetId = isId(p.planetId, '2') ? p.planetId : '';
      const ore = snap && num(snap.stored_ore) != null ? num(snap.stored_ore) : num(grid.ore), ps = planetState(snap), pname = planetId ? ownPlace(planetId, rel.self) : '';
      const inv = profile.entity.playerInventory && profile.entity.playerInventory.rocks, alpha = inv && inv.denom === 'ualpha' ? num(inv.amount) : null;
      const structs = detail && num(detail.struct_count) != null ? int(detail.struct_count) : '—', fleet = cardOf(cards, p.fleetId), inFleet = fleet && /^\s*(\d+)\s*\//.exec(String(fleet.structs_text || ''));
      const oreRow = reading('ORE STORED', ore == null ? '—' : int(ore), [pname, !rel.self && ps ? ps[0] : ''].filter(Boolean).join(' · '), !rel.allied && ps && ps[0] === 'OPEN' && ore ? 'warning' : null);
      if (rel.self) return sec('HOLDINGS', reading('ALPHA', alpha == null ? '—' : K.alpha(alpha / 1e6)), oreRow, wonRow(a), reading('STRUCTS', structs, inFleet ? inFleet[1] + ' IN THE FLEET' : ''));
      const kills = A.read(a, 'kills'), cmd = A.read(a, 'cmd_kills');
      return sec('HOLDINGS', oreRow, wonRow(a),
        reading('KILLS', kills == null ? '—' : int(kills), kills == null ? (a ? 'NOT RECORDED' : '') : cmd == null ? '' : int(cmd) + (cmd === 1 ? ' CMD SHIP' : ' CMD SHIPS'), kills == null ? 'hint' : null));
    });

    /* OWNS: the planet by name with its state, shield and Command Ship; the fleet with where it is and its slots; power on one line. */
    const owns = ui.part('READING', ['profile', 'cards?', 'planet?', 'detail?', 'station?', 'me?', 'cmdId?'], (profile, cards, snap, detail, station, me, cmdId) => {
      /* The Command Ship's word opens its page. */
      const cmdWord = (word, tone) => (isId(cmdId, '5') ? (a => { a.setAttribute('aria-label', 'Open the Command Ship ' + cmdId); a.dataset.struct = cmdId; return a; })(to(cmdId, word, tone || 'accent')) : word);
      const p = entityOf(profile), grid = profile.entity.gridAttributes || {}, planetId = isId(p.planetId, '2') ? p.planetId : '', fleetId = isId(p.fleetId, '9') ? p.fleetId : '';
      const rows = [];
      if (planetId) {
        const c = cardOf(cards, planetId), ps = planetState(snap), shield = snap && num(snap.planetary_shield) != null ? snap.planetary_shield : c && num(c.shield) != null ? c.shield : null, cmd = commandShip(snap, id);
        if (c && said(c.planet_name)) K.places.set(planetId, c.planet_name);
        /* The name is read whole; its state goes under it only when the two do not fit one line (kit.css ds-place). */
        const nameLine = K.tight(K.place(planetId, null, { link: path(planetId), says: 'Open ', unnamed: UNNAMED(!!me && me.player_id === id) }), ps ? K.B(ps[0], ps[1]) : null, K.sp(), K.planetDoor(planetId)); nameLine.classList.add('ds-place');
        rows.push(nameLine,
          K.kv('SHIELD', shield == null ? '—' : int(shield)),
          K.kv('COMMAND SHIP', cmd === 'home' || cmd === 'away' ? cmdWord(cmd === 'home' ? 'HOME' : 'AWAY', cmd === 'away' ? 'warning' : null) : cmd === 'destroyed' ? 'DESTROYED' : '—', cmd === 'destroyed' ? 'destructive' : cmd === 'away' ? 'warning' : null));
      } else if (isId(cmdId, '5')) rows.push(K.kv('COMMAND SHIP', cmdWord('OPEN')));
      if (fleetId) {
        const c = cardOf(cards, fleetId), at = c && c.away && isId(said(c.location), '2') ? c.location : '', m = c && /^\s*(\d+)\s*\/\s*(\d+)\s*$/.exec(String(c.structs_text || ''));
        const mapDoor = K.link('', () => toMap(fleetId)); mapDoor.replaceChildren(K.ic('fleet-tile')); mapDoor.classList.add('door'); mapDoor.setAttribute('aria-label', 'The fleet on the map');
        const where = !c ? K.L('—', 'hint') : !c.away ? K.L('HOME') : at ? K.tight(K.L('AT', 'warning'), K.place(at, null, { link: path(at), says: 'Open ', tone: 'warning' })) : K.L('AWAY', 'warning');
        rows.push(ruled(K.tight(K.L('FLEET', 'hint'), where, K.sp(), mapDoor)), K.kv('SLOTS', m ? m[1] + ' OF ' + m[2] : c && said(c.structs_text) ? K.up(c.structs_text) : '—'));
      }
      if (!planetId && !fleetId) rows.push(K.empty('NO PLANET OR FLEET'));
      rows.push(K.kv('STRUCTS', detail && num(detail.struct_count) != null ? int(detail.struct_count) : '—'));
      const pw = powerOf(grid, p, station);
      rows.push(ruled(K.tight(K.L('POWER', 'hint'), K.sp(), pw.read ? K.LN(K.watts(pw.load)) : K.L('—'), pw.read && pw.cap != null ? K.L('OF', 'hint') : null, pw.read && pw.cap != null ? K.LN(K.watts(pw.cap)) : null)));
      return sec('OWNS', ...rows);
    });

    /* BETWEEN YOU: the stance, raids each way as WON n OF m, ore each way (the large pair), what they did to you, the last contact. */
    const between = ui.part('READING', HEAD.concat(['raids?']), (profile, me, war, detail, guilds, raids) => {
      const p = entityOf(profile), rel = relation(id, p, me, war, detail);
      if (rel.self) return null;
      const st = rel.yours ? ['REPLICANT', 'default'] : rel.same ? ['SAME GUILD', 'default'] : rel.stance ? STANCE[rel.stance] : null;
      const lists = rel.lists, grudge = lists && Array.isArray(lists.grudges) ? lists.grudges.find(x => x && x.player_id === id) || null : null;
      const rows = pairRaids(raids, id), byUs = rows.filter(r => r.defender === id), onUs = rows.filter(r => r.attacker === id);
      /* The stance has a line of its own: beside BY YOU · ON YOU it was cut ("SAME GUIL"). */
      const kids = [st ? (l => { l.dataset.stance = st[0]; return l; })(K.tight(K.B(st[0], st[1]))) : null, pair(K.L('YOUR ARMADA', 'hint'), 'BY YOU', 'ON YOU', 'hint', 'hint', { head: true })];
      if (!raids) kids.push(K.kv('RAIDS', 'NOT READ', 'warning'));
      /* The raids the app holds are the galaxy's newest, not every raid ever: none of them between you is NO RAIDS
         HELD, and it is not said at all over a count of the times they hit you. */
      else if (!rows.length) { if (!(grudge && num(grudge.attacks))) kids.push(K.empty('NO RAIDS HELD')); }
      else kids.push(pair('RAIDS WON', wonOf(byUs) + ' OF ' + byUs.length, wonOf(onUs) + ' OF ' + onUs.length), pair('ORE', int(oreOf(byUs)), int(oreOf(onUs)), oreOf(byUs) ? 'primary' : null, oreOf(onUs) ? 'destructive' : null, { large: true }));
      if (grudge) kids.push(K.kv('HIT YOU', num(grudge.attacks) == null ? '—' : times(grudge.attacks), grudge.attacks ? 'destructive' : null), K.kv('STRUCTS YOU LOST', num(grudge.structs_lost) == null ? '—' : int(grudge.structs_lost), grudge.structs_lost ? 'destructive' : null),
        said(grudge.note) ? K.T(grudge.note) : null);
      if (rows.length) {
        const last = rows.slice().sort((a, b) => (num(b.updated_ms) || 0) - (num(a.updated_ms) || 0))[0], end = K.raidEnd(last.status);
        kids.push(ruled(K.tight(K.L('LAST', 'hint'), K.sp(), K.L(last.live ? 'UNDER WAY' : (num(last.updated_ms) ? K.ago(num(last.updated_ms)) + ' · ' : '') + end.result))),
          isId(last.planet_id, '2') ? K.tight(K.sp(), K.link('AFTER ACTION', '#lab/history/raid/' + encodeURIComponent(last.planet_id))) : null);
      } else if (grudge && grudge.last_seen_ms) kids.push(ruled(K.kv('LAST', K.ago(grudge.last_seen_ms))));
      return sec('BETWEEN YOU', ...kids);
    });

    /* TOP AWARDS: three rows, each the award's mark, its name, its figure and its tier. */
    const best = ui.part('READING THE RECORD', ['ach'], a => {
      const list = A.top(a, 3);
      return sec('TOP AWARDS', ...(list.length ? list.map(e => {
        const numeral = K.L(A.ROMAN[e.tier], 'primary'); numeral.classList.add('sx-dossier-num');
        const r = K.tight(A.mark(e.row, 16), el(e.row.name.length <= 12 ? e.row.name : e.row.short), K.sp(), A.figure(e.value, e.row, 'hint'), numeral); r.classList.add('sx-dossier-top-award'); r.dataset.key = e.row.key;
        return r;
      }) : [K.empty('NO AWARDS YET')]), ruled(K.tight(K.link('ALL AWARDS', path(id, 'awards')))));
    });

    const recent = ui.part('READING', ['recent', 'profile?', 'me?'], (feed, profile, me) => {
      /* While names are hidden a line the app wrote about this player says their id. */
      const name = said(entityOf(profile).name), mask = hidden() && name && !(me && me.player_id === id) ? text => text.split(new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi')).join(id) : text => text;
      const flat = [];
      (function visit(list) { for (const l of list || []) { if (l && l.words) flat.push(l); if (l && Array.isArray(l.lines)) visit(l.lines); } })(feed && feed.lines);
      flat.sort((a, b) => (b.t_ms || 0) - (a.t_ms || 0));
      const tone = l => (l.actor === 'THEM' || String(l.route || '') === 'raid_on_us' ? 'destructive' : l.severity === 'important' ? 'warning' : null);
      /* The same thing said again is one row with its count, as History folds it (words that differ only in their
         numbers); deeds stand before the app's own alerts (a power alert repeats at every crossing). */
      const alert = l => l.actor === 'REGISTRY' || /^alert\b/i.test(String(l.words || ''));
      const groups = new Map();
      for (const l of flat) { const key = (alert(l) ? 'a|' : 'd|') + String(l.actor || '') + '|' + String(l.order || '') + '|' + String(l.words).replace(/\d[\d,.]*/g, '#'); const g = groups.get(key); if (g) g.n++; else groups.set(key, { l, n: 1 }); }
      const list = [...groups.values()].sort((a, b) => (alert(a.l) ? 1 : 0) - (alert(b.l) ? 1 : 0) || (b.l.t_ms || 0) - (a.l.t_ms || 0)).slice(0, 5);
      return sec('RECENT', ...(list.length ? list.map(({ l, n }) => {
        const words = histWords(mask(String(l.words))), w = K.L('', tone(l)); K.places.say(w, words, true); w.classList.add('el'); w.title = words;
        const r = K.tight(w, n > 1 ? K.B('×' + n) : null, K.sp(), K.L(l.t_ms ? K.ago(l.t_ms) : '—', 'hint')); r.dataset.times = String(n); r.dataset.kind = alert(l) ? 'alert' : 'deed';
        return r;
      }) : [K.empty('NO ACTS HELD')]),
        ruled(K.tight(K.link('ALL HISTORY', '#lab/operations/player/' + id))));
    });

    /* A2 · 14 D (yours and your replicants'): Alpha in and out a day, stored ore. A day nothing was heard is left blank. */
    const trend = ui.part('READING', HEAD.concat(['alphaDays?', 'oreDays?']), (profile, me, war, detail, guilds, days, ore) => {
      const rel = relation(id, entityOf(profile), me, war, detail);
      if (!rel.self && !rel.yours) return null;
      const rows = days && Array.isArray(days.rows) ? days.rows : null, ins = rows ? rows.map(r => num(r.in_ualpha)) : null, outs = rows ? rows.map(r => num(r.out_ualpha)) : null;
      const total = l => (l && l.some(v => v != null) ? l.reduce((n, v) => n + (v || 0), 0) : null);
      const bars = ins && ins.some(v => v != null) ? K.bars(ins.map(v => (v == null ? 0 : v / 1e6)), 24, null, 'Alpha in a day, the last 14 days') : null;
      if (bars) ins.forEach((v, i) => { if (v == null && bars.children[i]) bars.children[i].dataset.none = '1'; });
      const line = ore ? K.series(ore, { h: 24, label: 'Stored ore, the last 14 days' }) : null, oreSeen = (ore || []).filter(v => v != null);
      const box = sec('ALPHA AND ORE · 14 D', K.kv('ALPHA IN', total(ins) == null ? '—' : K.alpha(total(ins) / 1e6), total(ins) ? 'primary' : null), bars || K.empty(days ? 'NOTHING HEARD' : 'NOT READ'),
        K.kv('ALPHA OUT', total(outs) == null ? '—' : K.alpha(total(outs) / 1e6)), ruled(K.kv('STORED ORE', oreSeen.length ? int(oreSeen[oreSeen.length - 1]) : '—')), line || K.empty(ore ? 'NOT RECORDED' : 'NOT READ'));
      box.dataset.chart = '14 D';
      return box;
    });
    /* (BETWEEN YOU draws nothing on your own page: its place closes up.) */
    ui.body.append(cols(PC, [standing], [holdings, trend, owns], [between, best, recent]));
  }
  /* The raids between your players and this one, from the raids the app holds (live and finished). */
  function pairRaids(raids, id) {
    return (Array.isArray(raids && raids.raids) ? raids.raids : []).filter(r => r && ((r.attacker === id && (r.our_side === 'defender' || r.our_side === 'both')) || (r.defender === id && (r.our_side === 'attacker' || r.our_side === 'both'))));
  }

  /* ACTIONS for a player. On a rival whose planet is open the raid is first, with the prize on it. Message and
     send are doors of the heading; the views are in the control line: neither is said again here. */
  function playerActs(ui, HEAD, guildOf, shown) {
    const id = ui.id;
    ui.when(HEAD.concat(['planet?']), (profile, me, war, detail, guilds, snap) => {
      if (!profile) return;
      const p = entityOf(profile), g = guildOf(profile, guilds), rel = relation(id, p, me, war, detail), planetId = isId(p.planetId, '2') ? p.planetId : '', pname = planetId ? ownPlace(planetId, rel.self) : '';
      /* Your own page: your name and portrait, power to your station, your planet on the map. Each opens its ticket here.
         (A replicant's message door is the heading's; no MESSAGE act repeats it.) */
      if (rel.self || rel.yours) {
        const O = X();
        return ui.acts([O ? ['RENAME', () => O.renameTicket(ui, p), null, 'Rename', O.signers && O.signers.playerName ? '' : 'NOT YET SIGNABLE'] : null, O ? ['PORTRAIT', () => ui.ctx.obj.setTab('identity')] : null, O && rel.self ? ['ADD POWER', () => O.addPowerTicket(ui, id)] : null,
          planetId ? ['OPEN ON MAP', () => toMap(planetId), null, 'Map of ' + pname] : null]);
      }
      const lists = rel.lists, grudge = lists && Array.isArray(lists.grudges) ? lists.grudges.find(x => x && x.player_id === id) || null : null;
      const isProtected = lists && Array.isArray(lists.protected_players) ? lists.protected_players.includes(id) : null;
      const ps = planetState(snap), ore = snap && num(snap.stored_ore);
      const raidable = !!planetId && !rel.allied && !!ps && ps[0] === 'OPEN' && !isProtected;
      const who = (said(p.name) ? shown(p) + ' ' : '') + id, current = () => ui.alive(), signed = ok => { if (ok && ui.alive()) { ['war', 'detail'].forEach(k => ui.R.drop(k)); ui.reload(); } };
      ui.acts([
        raidable ? [ore != null ? 'RAID · ' + int(ore) + ' ORE' : 'RAID ' + pname, () => (X() ? X().raidTicket(ui, planetId) : Shell.go('#armada/raid/' + planetId)), null, 'Raid ' + pname + (ore != null ? ', ' + int(ore) + ' ore' : '')] : null,
        ['CHALLENGE', () => S.challengePlayer(id)],
        planetId ? ['WATCH', () => toMap(planetId), null, 'Watch ' + pname] : null,
        /* Your own rivals (not the guild's War plan). Your guild and your replicants are never offered as one, nor
           as a raid to allow or forbid; a rival mark the app made of a guild-mate (they hit you) can be taken off. */
        !lists || rel.yours ? null : grudge
          ? ['NOT A RIVAL', async () => signed(await Shell.ticket({ title: 'NO LONGER A RIVAL', rows: [['PLAYER', who], ['HIT YOU', times(grudge.attacks || 0)]], verb: 'REMOVE', tone: 'destructive', sign: () => S.changeRival(grudge, 'remove', current).then(() => ({ message: 'REMOVED' })) }))]
          : rel.allied ? null : ['MARK AS RIVAL', async () => signed(await Shell.ticket({ title: 'MARK AS A RIVAL', rows: [['PLAYER', who], ['RAIDS', 'RIVALS FIRST', 'warning']], verb: 'MARK', sign: async () => { await S.addRival(id, said(p.name), g.id); return { message: 'MARKED A RIVAL' }; } }))],
        isProtected == null || rel.yours || rel.allied ? null : isProtected
          ? ['ALLOW RAIDS', async () => signed(await Shell.ticket({ title: 'ALLOW RAIDS ON THEM', rows: [['PLAYER', who], ['NOW', 'NEVER RAIDED']], verb: 'ALLOW', tone: 'destructive', sign: () => S.saveTargetRule({ kind: 'player', id, expected: true, next: null }, current).then(() => ({ message: 'RAIDS ALLOWED' })) }))]
          : ['NEVER RAID THEM', async () => signed(await Shell.ticket({ title: 'NEVER RAID THEM', rows: [['PLAYER', who], ['RAID AND PATROL', 'SKIP THEM', 'primary']], verb: 'PROTECT', sign: () => S.saveTargetRule({ kind: 'player', id, expected: false, next: true }, current).then(() => ({ message: 'PROTECTED' })) }))],
        grudge && !grudge.expired && !rel.allied ? [grudge.muted ? 'UNMUTE RIVALRY' : 'MUTE RIVALRY', async () => signed(await Shell.ticket({ title: grudge.muted ? 'UNMUTE THE RIVALRY' : 'MUTE THE RIVALRY', rows: [['PLAYER', who]], verb: grudge.muted ? 'UNMUTE' : 'MUTE', tone: grudge.muted ? null : 'destructive', sign: () => S.changeRival(grudge, grudge.muted ? 'unmute' : 'mute', current).then(() => ({ message: grudge.muted ? 'UNMUTED' : 'MUTED' })) }))] : null,
      ]);
    });
  }

  /* ── AWARDS: a box a family ── */
  const picked = { award: '', of: '', hull: '', hulls: 'combat', hullPage: 0 };
  /* Three columns: the chosen award, FEATS and LOSSES; then the six families in two columns of boxes, split where
     the two columns stand most level. */
  function awardsView(ui) {
    const host = K.col(); host.classList.add('sx-dossier-awards');
    ui.body.append(host);
    /* Each player's page opens on that player's top award. */
    if (picked.of !== ui.id) { picked.of = ui.id; picked.award = ''; }
    const paint = () => ui.part('READING THE TALLIES', ['ach', 'beside?'], (a, beside) => {
      const sel = A.BY_KEY[picked.award] ? picked.award : (A.top(a, 1)[0] || A.all(a)[0]).row.key;
      const press = key => { picked.award = key; paint(); };
      const fams = families(a, sel, press), left = level(fams.map(f => f.lines));
      return cols(PC, [chosen(A.entry(a, A.BY_KEY[sel]), beside && beside.you ? beside.ach : null), feats(a, sel, press), losses(a)],
        fams.filter((f, i) => left[i]).map(f => f.box), fams.filter((f, i) => !left[i]).map(f => f.box));
    }, host);
    paint();
  }
  /* Which boxes stand in the left of two columns so the columns are most level; the first always leads the left.
     `lines` = the rows each box holds. */
  function level(lines) {
    const h = lines.map(n => n * 16 + 34), tall = m => Math.max(h.reduce((n, x, i) => n + (m >> i & 1 ? x : 0), 0), h.reduce((n, x, i) => n + (m >> i & 1 ? 0 : x), 0));
    let best = 1;
    for (let m = 1; m < 2 ** h.length; m += 2) if (tall(m) < tall(best)) best = m;
    return h.map((x, i) => !!(best >> i & 1));
  }
  /* A count of five digits and more is shortened to what a row holds: 28,410 is 28.4K. */
  const fitNum = v => (Math.abs(v) >= 1e5 ? K.num(v) : Math.abs(v) >= 1e4 ? (v / 1e3).toFixed(1).replace(/\.0$/, '') + 'K' : int(v));
  /* An award's figure in a row: shortened, Alpha in grams (a reading: "28.41kg"); — when it was never read. */
  function fitFigure(e, t) {
    if (e.unknown) return K.L('—', 'hint');
    if (e.row.fmt !== 'alpha') return K.L(fitNum(e.value), t);
    return K.alpha(Number(e.value) / (e.row.scale || 1e6), t);
  }
  /* A figure in the display face. */
  function bigFigure(value, row, t) {
    const d = K.D('', t);
    if (value == null) d.textContent = '—';
    else if (row.fmt === 'alpha') d.append(K.alpha(Number(value) / (row.scale || 1e6)));
    else d.textContent = int(value);
    return d;
  }
  const whole = e => (e.row.fmt === 'alpha' ? A.figure(e.value, e.row).textContent : int(e.value));
  const featWord = e => (e.unknown ? '—' : !e.tier ? 'NO' : !e.row.times ? 'DONE' : e.value === 1 ? 'ONCE' : int(e.value) + ' TIMES');
  /* A row that is pressed to choose its award. */
  function pressable(cls, key, label, sel, press) {
    const t = K.el('a', cls); t.href = '#'; t.setAttribute('role', 'button'); t.dataset.key = key;
    t.setAttribute('aria-label', label); t.setAttribute('aria-pressed', String(key === sel)); if (key === sel) t.classList.add('sx-on');
    t.addEventListener('click', ev => { ev.preventDefault(); press(key); });
    return t;
  }
  /* The chosen award: a box tagged with the award's whole name. Its mark and its figure in the display face and
     the tier's numeral; its family and six pips; NEXT AT with its bar. On someone else's page, a row of your own. */
  function chosen(e, yours) {
    const row = e.row, fam = row.feat ? 'FEATS' : K.up((A.FAMILIES.find(f => f.key === row.family) || { label: '' }).label);
    const state = e.tier && !e.feat ? K.D(A.ROMAN[e.tier], 'primary') : K.B(e.unknown ? 'NOT RECORDED' : e.tier ? featWord(e) : 'NOT YET', e.tier ? 'solid' : null);
    const kids = [K.add(K.el('div', 'ln sx-dossier-reading'), [A.mark(row, 24, !e.tier), e.feat ? null : bigFigure(e.value, row, e.tier ? null : 'hint'), K.sp(), state]),
      K.tight(K.L(fam, 'hint'), K.sp(), e.feat ? null : A.pips(e.tier, e.rungs))];
    if (!e.feat) kids.push(ruled(K.tight(K.L('NEXT AT', 'hint'), K.sp(), e.unknown ? K.L('—') : e.next == null ? K.L('TOP') : A.figure(e.next, row, 'primary'))), K.bar(e.unknown ? 0 : e.frac * 100));
    if (yours) {
      const y = A.entry(yours, row), you = ruled(K.tight(K.B('YOU', 'solid'), K.sp(), y.feat ? null : A.figure(y.value, row), K.L(y.feat ? (y.unknown ? '—' : y.tier ? featWord(y) : 'NOT YET') : y.unknown ? '' : A.ROMAN[y.tier] || 'NOT YET', y.tier ? 'primary' : 'hint')));
      you.classList.add('sx-dossier-you'); you.setAttribute('role', 'group'); you.setAttribute('aria-label', 'Your own');
      kids.push(you);
    }
    const box = sec(K.up(row.name), ...kids), tag = box.firstChild;
    /* (A long name is read whole: it goes onto a second line inside its tag.) */
    tag.classList.add('sx-dossier-tag');
    box.classList.add('sx-dossier-chosen'); box.dataset.key = row.key; box.dataset.sec = 'CHOSEN';
    return box;
  }
  /* A box a family, the family the player stands highest in first: its name, its tier (the tier of its defining
     counter) and how many are held in the tag; a row an award (the defining counter first, then by tier): its mark,
     its short name, its figure, its tier and six pips. An award not held is the same row in the hint tone; one never
     recorded says —. Gunnery's four ambit awards are ONE row. Pressing a row chooses that award. */
  function families(a, sel, press) {
    const arow = e => {
      const row = e.row, held = e.tier > 0, t = pressable('ln sx-tight sx-dossier-award', row.key, row.name + ': ' + (e.unknown ? 'not recorded' : whole(e) + (held ? ', tier ' + e.tier + ' of ' + e.rungs : ', no tier')), sel, press);
      t.dataset.state = e.unknown ? 'unknown' : !held ? 'none' : e.next == null ? 'max' : 'earned'; t.dataset.tier = e.unknown ? '' : String(e.tier); t.title = K.up(row.name) + (e.unknown ? ' · NOT RECORDED' : '');
      const numeral = K.L(held ? A.ROMAN[e.tier] : '', 'primary'); numeral.classList.add('sx-dossier-num');
      t.append(A.mark(row, 16, !held), el(row.short || row.name, held ? null : 'hint'), K.sp(), fitFigure(e, held ? null : 'hint'), numeral, A.pips(e.tier, e.rungs));
      return t;
    };
    /* Gunnery's four ambit awards on one row: each ambit's mark and the damage fired from it. Each is pressed on its own. */
    const fromRow = list => {
      const r = K.el('div', 'ln sx-tight sx-dossier-from'); r.dataset.key = 'fires_from';
      r.setAttribute('role', 'group'); r.setAttribute('aria-label', 'Damage by the ambit it was fired from');
      for (const e of list) {
        const one = pressable('sx-dossier-ambit', e.row.key, e.row.name + ': ' + (e.unknown ? 'not recorded' : whole(e) + (e.tier ? ', tier ' + e.tier + ' of ' + e.rungs : ', no tier')), sel, press);
        one.dataset.tier = e.unknown ? '' : String(e.tier); one.dataset.state = e.unknown ? 'unknown' : e.tier ? 'earned' : 'none'; one.title = K.up(e.row.name);
        one.append(A.mark(e.row, 12, !e.tier), K.L(e.unknown ? '—' : fitNum(e.value), e.tier ? null : 'hint'));
        r.append(one);
      }
      return r;
    };
    const standing = A.standing(a), first = (x, y) => (y.row.defining ? 1 : 0) - (x.row.defining ? 1 : 0) || y.tier - x.tier;
    return A.FAMILIES.map((f, i) => ({ f, s: standing[i] })).sort((x, y) => y.s.tier - x.s.tier).map(({ f, s }) => {
      const own = f.rows.map(r => A.entry(a, r)), from = f.key === 'gun' ? A.FROM.map(r => A.entry(a, r)) : [], all = own.concat(from);
      const held = all.filter(e => e.tier > 0).length, unread = all.every(e => e.unknown);
      const rows = own.slice().sort(first).map(arow).concat(from.length ? [fromRow(from)] : []);
      const box = sec(K.up(f.label) + (s.tier ? ' ' + s.roman : '') + ' · ' + (unread ? 'NOT RECORDED' : held + ' OF ' + all.length), ...rows);
      box.classList.add('sx-dossier-family'); box.dataset.sec = K.up(f.label); box.dataset.family = f.key; box.dataset.tier = s.unknown ? '' : String(s.tier); box.dataset.state = unread ? 'unknown' : held ? 'held' : 'none';
      box.setAttribute('role', 'group'); box.setAttribute('aria-label', f.label + (s.unknown ? ', not recorded' : s.tier ? ', tier ' + s.tier + ' of 6' : ', no tier') + ', ' + held + ' of ' + all.length);
      return { box, lines: rows.length };
    });
  }
  /* FEATS: those done first; each row its mark, its name and ONCE, n TIMES, DONE, NO or — (never recorded). */
  function feats(a, sel, press) {
    const list = A.FEATS.map(r => A.entry(a, r)), done = list.filter(e => e.tier > 0);
    const rows = done.concat(list.filter(e => !e.tier)).map(e => {
      const row = e.row, t = pressable('ln sx-tight sx-dossier-award', row.key, row.name + ': ' + (e.unknown ? 'not recorded' : e.tier ? featWord(e).toLowerCase() : 'not yet'), sel, press);
      t.dataset.state = e.unknown ? 'unknown' : e.tier ? 'max' : 'none'; t.title = K.up(row.name) + (e.unknown ? ' · NOT RECORDED' : '');
      t.append(A.mark(row, 16, !e.tier), el(row.short || row.name, e.tier ? null : 'hint'), K.sp(), K.L(featWord(e), e.tier ? 'primary' : 'hint'));
      return t;
    });
    const box = sec('FEATS · ' + (list.every(e => e.unknown) ? 'NOT RECORDED' : done.length + ' OF ' + list.length), ...rows);
    box.classList.add('sx-dossier-family'); box.dataset.family = 'feat'; box.dataset.state = done.length ? 'held' : list.every(e => e.unknown) ? 'unknown' : 'none';
    return box;
  }
  /* LOSSES: the figures that were recorded, and only when one of them is not zero. They are not awards. */
  function losses(a) {
    const lost = A.LOSSES.map(r => ({ r, v: A.read(a, r.key) })).filter(x => x.v != null);
    if (!lost.some(x => x.v > 0)) return null;
    return sec('LOSSES', ...lost.map(x => { const r = K.kv(K.up(x.r.name), int(x.v), x.v ? null : 'hint'); r.dataset.key = x.r.key; return r; }));
  }

  /* ── HULLS: the tally ── */
  function hullsView(ui, a) {
    const all = Array.isArray(a.hulls) ? a.hulls : [];
    const host = K.col(); host.classList.add('sx-gap');
    const paint = () => {
      let rows = picked.hulls === 'combat' ? all.filter(h => num(h.kills) != null || num(h.damage) != null) : all.slice();
      if (picked.hulls === 'lost') rows = all.slice().sort((p, q) => (num(q.lost) || 0) - (num(p.lost) || 0));
      const per = 10, pages = Math.max(1, Math.ceil(rows.length / per)), page = Math.min(picked.hullPage, pages - 1), shown = rows.slice(page * per, page * per + per);
      const sum = key => { const v = all.map(h => num(h[key])).filter(n => n != null); return v.length ? v.reduce((p, q) => p + q, 0) : null; };
      const total = key => (sum(key) == null ? '—' : int(sum(key)));
      /* BUILT per hull counts the builds whose struct the guild can still name (a struct destroyed since is no
         longer an object, so its build has no type); LOST counts every one destroyed. The two are not parts of one
         whole, so LOST is never written "OF" BUILT. */
      const everBuilt = A.read(a, 'structs_built'), partial = everBuilt != null && (sum('built') || 0) < everBuilt;
      const most = Math.max(0, ...all.map(h => num(h.kills) || 0)), best = most ? all.find(h => num(h.kills) === most) : null;
      const set = (k, v) => { picked[k] = v; if (k === 'hulls') picked.hullPage = 0; paint(); };
      const open = all.find(h => h.type === picked.hull) || best || rows[0] || null;
      const hull = h => { const c = K.tight(A.art(A.artSlug(h.type), 16), el(K.structName(h.type))); c.classList.add('sx-award-hull'); return c; };
      /* A zero is said quietly: the eye goes to the figures that are not. */
      const q = (v, t) => (num(v) === 0 ? K.L('0', 'hint') : t ? K.L(int(v), t) : int(v)), zt = (v, t) => (num(v) === 0 ? 'hint' : t || null);
      const kills = h => { if (num(h.kills) == null) return K.L('—', 'hint'); if (!num(h.kills)) return K.L('0', 'hint'); const w = K.el('span', 'sx-award-bar'); w.append(K.bar(most ? num(h.kills) / most * 100 : 0)); return K.tight(K.L(int(h.kills), best && h === best ? 'primary' : null), w); };
      const ambits = (a.ambits && a.ambits.kills) || {}, ambMost = Math.max(1, ...AMBITS.map(k => num(ambits[k]) || 0));
      const share = open && num(open.kills) != null && sum('kills') ? Math.round(num(open.kills) / sum('kills') * 100) : null;
      const side = open ? sec('HULL', K.tight(A.art(A.artSlug(open.type), 24), K.whole(K.structName(open.type))),
        best && open === best ? K.tight(K.B('BEST HULL', 'solid')) : null,
        K.tight(K.D(int(open.kills), num(open.kills) ? 'primary' : 'hint'), K.L('KILLS', 'hint')),
        share != null ? [K.kv('OF KILLS', share + '%'), K.bar(share)] : null,
        K.kv(partial ? 'BUILT · TYPE KNOWN' : 'BUILT', int(open.built), zt(open.built)), K.kv('LOST', int(open.lost), zt(open.lost, 'destructive')), K.kv('ITS DAMAGE', int(open.damage), zt(open.damage)), K.kv('ENEMY LOST', int(open.destroyed), zt(open.destroyed))) : null;
      if (side) { side.classList.add('sx-dossier-hull'); side.dataset.hull = open.type; }
      const table = shown.length ? K.table([['HULL', 32], [partial ? 'BUILT · KNOWN' : 'BUILT', 14], ['LOST', 9], ['ITS KILLS', 16], ['ITS DAMAGE', 14], ['ENEMY LOST', 15]],
        [[K.L('ALL HULLS'), everBuilt != null ? int(everBuilt) : total('built'), q(sum('lost')), K.L(total('kills'), sum('kills') ? 'primary' : 'hint'), q(sum('damage')), q(sum('destroyed'))]].concat(
          shown.map(h => [hull(h), q(h.built), q(h.lost, num(h.lost) >= 2 ? 'destructive' : null), kills(h), q(h.damage), q(h.destroyed)])),
        { onRow: i => { if (i) { picked.hull = shown[i - 1].type; paint(); } }, on: shown.indexOf(open) + 1, label: 'Hull tally',
          rowName: (r, i) => (i ? K.structName(shown[i - 1].type) + ', built ' + int(shown[i - 1].built) + ', lost ' + int(shown[i - 1].lost) + ', kills ' + int(shown[i - 1].kills) + ', damage ' + int(shown[i - 1].damage) + ', destroyed ' + int(shown[i - 1].destroyed) : 'All hulls') })
        : K.empty(all.length ? 'NO COMBAT RECORDED' : 'NO HULLS RECORDED');
      if (table.querySelector) { const first = table.querySelector('tbody tr'); if (first) first.classList.add('sx-award-total'); }
      const combat = all.filter(h => num(h.kills) != null || num(h.damage) != null).length;
      /* The same combat, counted two ways (D4). A hull's row holds what that hull did as the shooter (ITS KILLS, ITS
         DAMAGE), what was lost of it (LOST, a struct destroyed while blocking included) and the enemy's structs of
         that type destroyed (ENEMY LOST). The record's own totals (Awards) also hold what no hull fired: a kill or
         damage by counter-attack and by the planet's cannon; and STRUCTS LOST there leaves out blockers. Each
         total is set beside its parts, from the counters the record carries. */
      const c = k => A.read(a, k), parts = (label, all0, byHulls, extra) => (all0 == null || byHulls == null ? null : (l => { l.dataset.tally = label; return l; })(K.flow(K.L(label, 'hint'), K.L(int(all0)), K.L('BY HULLS', 'hint'), K.L(int(byHulls)), ...extra.filter(x => x[1] != null && x[1] > 0).flatMap(x => [K.L(x[0], 'hint'), K.L(int(x[1]))]))));
      const lostGap = c('structs_lost') != null && sum('lost') != null ? sum('lost') - c('structs_lost') : null;
      const tally = [parts('ALL KILLS', c('kills'), sum('kills'), [['BY COUNTER-ATTACK', c('counter_kills')], ['BY THE PLANET\'S CANNON', c('defender_kills')]]),
        parts('ALL DAMAGE', c('damage_dealt'), sum('damage'), [['BY COUNTER AND CANNON', c('damage_dealt') != null && sum('damage') != null && c('damage_dealt') > sum('damage') ? c('damage_dealt') - sum('damage') : null]]),
        parts('STRUCTS LOST', c('structs_lost'), sum('lost'), [['OF THOSE BLOCKING', lostGap != null && lostGap > 0 ? lostGap : null]])].filter(Boolean);
      const tallyBox = tally.length ? sec('THE RECORD AGAINST THE HULLS', ...tally) : null;
      if (tallyBox) tallyBox.dataset.sec = 'TALLY';
      K.put(host, K.grid('minmax(0, 1fr) 200px',
        K.stack(K.chips(K.chip('COMBAT ' + combat, picked.hulls === 'combat', () => set('hulls', 'combat')), K.chip('ALL ' + all.length, picked.hulls === 'all', () => set('hulls', 'all')), K.chip('LOST MOST', picked.hulls === 'lost', () => set('hulls', 'lost'))),
          table,
          pages > 1 ? K.tight(K.L((page * per + 1) + '–' + (page * per + shown.length) + ' OF ' + rows.length, 'hint'), K.sp(), page > 0 ? K.link('BACK', () => set('hullPage', page - 1)) : null, page < pages - 1 ? K.link('NEXT', () => set('hullPage', page + 1)) : null) : null,
          tallyBox),
        K.stack(side,
          AMBITS.some(k => num(ambits[k]) != null) ? sec('KILLS BY AMBIT', ...AMBITS.filter(k => num(ambits[k]) != null).map(k => { const b = K.el('span', 'sx-award-bar'); b.append(K.bar(num(ambits[k]) / ambMost * 100)); const r = K.tight(K.sic(k), K.L(K.up(k), 'hint'), num(ambits[k]) ? b : null, K.sp(), K.L(int(ambits[k]), num(ambits[k]) ? null : 'hint')); r.classList.add('sx-award-amb'); r.dataset.zero = String(!num(ambits[k])); return r; })) : null)));
    };
    paint();
    return host;
  }

  /* ── VERSUS ── */
  /* Two players: the verdict, then the six defining counters like for like (figure and tier each side, the
     leader marked), then head to head from the raids the app holds. On your own dossier it is where the other
     player is chosen. */
  function versusView(ui) {
    const id = ui.id;
    ui.body.append(ui.part('READING THE TALLIES', ['profile', 'ach', 'beside?', 'raids?'], (profile, a, beside, raids) => {
      if (!beside) {
        const recent = recentRecords().filter(v => v.id !== id);
        /* Each player you opened, with what is between you from the raids the app holds: won of launched, each way. */
        const between = v => { if (!raids) return null; const rows = pairRaids(raids, v.id), byUs = rows.filter(r => r.defender === v.id), onUs = rows.filter(r => r.attacker === v.id); return rows.length ? [K.L('BY YOU', 'hint'), K.L(wonOf(byUs) + ' OF ' + byUs.length, wonOf(byUs) ? 'primary' : null), K.L('ON YOU', 'hint'), K.L(wonOf(onUs) + ' OF ' + onUs.length, wonOf(onUs) ? 'destructive' : null)] : K.L('NO RAIDS HELD', 'hint'); };
        return sec('VERSUS', ...(recent.length ? recent.map(v => { const a = K.link(K.up(named(v.name, v.id) || v.id), path(v.id, 'versus')); a.href = hrefOf(v.id, 'versus'); const r = K.flow(a, K.L(v.id, 'hint'), K.sp(), between(v)); r.dataset.versus = v.id; return r; }) : [K.empty('NO PLAYER CHOSEN')]));
      }
      const p = entityOf(profile), lp = entityOf(beside.profile), R = K.up(said(p.name) ? named(p.name, id) : id), L = beside.you ? 'YOU' : K.up(said(lp.name) ? named(lp.name, beside.id) : beside.id);
      const v = A.versus(beside.ach, a), lead = v.lead;
      const verdict = K.el('div', 'ln sx-award-verdict'); verdict.dataset.leader = lead.a === lead.b ? 'level' : lead.a > lead.b ? 'left' : 'right';
      const leads = n => (n === 'YOU' ? 'YOU LEAD' : n + ' LEADS');
      /* The verdict is said in the display face: in the accent, or the alarm tone when the other player leads you. */
      if (lead.a === lead.b) verdict.append(hbadge('LEVEL', 'default'), K.D(L + ' ' + lead.a), K.D('· ' + R + ' ' + lead.b));
      else if (lead.a > lead.b) verdict.append(hbadge(leads(L) + ' ' + lead.a, beside.you ? 'solid' : 'default'), K.D(R + ' ' + lead.b));
      else verdict.append(hbadge(leads(R) + ' ' + lead.b, beside.you ? 'destructive' : 'default'), K.D(L + ' ' + lead.a));
      if (lead.even) verdict.append(K.D('· ' + lead.even + ' EVEN', 'hint'));
      if (lead.unknown) verdict.append(K.L('· ' + lead.unknown + ' NOT RECORDED', 'hint'));
      const line = (cls, ...cells) => K.add(K.el('div', 'sx-award-vs ' + (cls || '')), cells);
      /* You against them: your column in the accent, theirs in the alarm tone (their name, their winning marks, figures
         and pips), so the like-for-like reads as you versus them. Two other players are both drawn plain. */
      const rival = !!beside.you, tone = (flip, t) => (flip && rival ? 'destructive' : t);
      const who = (name, ach, attrs, flip) => { const t = K.col(K.L(name, flip ? (rival ? 'destructive' : null) : 'primary'), K.L(A.title(ach) || '—', 'hint')); t.classList.add('sx-flush'); const s = K.el('div', 'ln sx-award-side'); if (flip) s.dataset.flip = '1'; K.add(s, flip ? [face(attrs, 24), t, K.sp()] : [K.sp(), t, face(attrs, 24)]); return s; };
      const head = line('sx-head', who(L, beside.ach, beside.you ? null : lp.pfpClientRenderAttributes, false), K.tight(K.sp(), K.L(beside.you ? 'STANDING · YOU ALONE' : 'STANDING', 'hint'), K.sp()), who(R, a, hidden() ? null : p.pfpClientRenderAttributes, true));
      const side = (s, win, flip) => {
        const mark = win ? K.ic(flip ? 'caret-right' : 'caret-left', 'sm', flip && rival ? 'accent-destructive' : 'accent-primary') : K.el('span', 'sx-award-nomark');
        /* No tier is said quietly: a 0 (or —) in the label face, never a large one. */
        const numeral = s.unknown || !s.tier ? K.L(s.roman, 'hint') : K.D(s.roman, win ? tone(flip, 'primary') : null); numeral.classList.add('sx-award-vs-num');
        const fig = A.figure(s.value, s.counter, win ? tone(flip, 'primary') : s.unknown || !s.value ? 'hint' : null); fig.classList.add('sx-award-vs-fig');
        const c = K.el('div', 'ln sx-award-side'); if (flip) c.dataset.flip = '1'; if (flip && rival) c.classList.add('ds-rival'); c.dataset.tier = s.unknown ? '' : String(s.tier); c.dataset.lead = String(!!win);
        K.add(c, flip ? [mark, numeral, A.pips(s.unknown ? 0 : s.tier, 6), fig, K.sp()] : [K.sp(), fig, A.pips(s.unknown ? 0 : s.tier, 6), numeral, mark]);
        return c;
      };
      const fams = v.rows.map(r => {
        const mid = K.col(K.L(K.up(r.family.label)), K.L(K.up(r.family.counter.name), 'hint')); mid.classList.add('sx-flush', 'sx-award-spine');
        const l = line('', side(r.a, r.leader === 'a', false), K.tight(K.sp(), K.ic(r.family.icon.replace(/^icon-/, ''), 'sm', 'accent-secondary'), mid, K.sp()), side(r.b, r.leader === 'b', true));
        l.dataset.family = r.family.key; l.dataset.leader = r.leader;
        return l;
      });
      const table = K.col(head, ...fams); table.classList.add('sx-flush', 'sx-award-versus'); table.setAttribute('role', 'group'); table.setAttribute('aria-label', L + ' versus ' + R);
      /* Head to head: the raids between your players and this one. With another player on the left the app holds no such list. */
      let h2h = null;
      if (beside.you) {
        const rows = pairRaids(raids, id), byUs = rows.filter(r => r.defender === id), onUs = rows.filter(r => r.attacker === id);
        const hh = (k, x, y, tx, ty) => line('sx-h2h', K.tight(K.sp(), K.L(x, tx)), K.tight(K.sp(), K.L(k, 'hint'), K.sp()), K.tight(K.L(y, ty), K.sp()));
        if (!raids) h2h = sec('HEAD TO HEAD', K.kv('RAIDS', 'NOT READ', 'warning'));
        else if (!rows.length) h2h = sec('HEAD TO HEAD · YOUR ARMADA', K.empty('NO RAIDS HELD'));
        else {
          const last = rows.slice().sort((x, y) => (num(y.updated_ms) || 0) - (num(x.updated_ms) || 0))[0], end = K.raidEnd(last.status);
          h2h = sec('HEAD TO HEAD · YOUR ARMADA · ' + rows.length + (rows.length === 1 ? ' RAID' : ' RAIDS'), hh('RAIDS WON', wonOf(byUs) + ' OF ' + byUs.length, wonOf(onUs) + ' OF ' + onUs.length),
            hh('ORE TAKEN', int(oreOf(byUs)), int(oreOf(onUs)), oreOf(byUs) ? 'primary' : null, oreOf(onUs) ? 'destructive' : null),
            K.tight(K.L('LAST', 'hint'), K.L((!last.live && num(last.updated_ms) ? K.ago(num(last.updated_ms)) + ' AGO · ' : '') + (isId(last.planet_id, '2') ? K.up(K.placeText(last.planet_id)) + ' · ' : '') + (last.live ? 'UNDER WAY' : end.result)), K.sp(),
              isId(last.planet_id, '2') ? K.link('AFTER ACTION', '#lab/history/raid/' + encodeURIComponent(last.planet_id)) : null));
        }
      }
      return [verdict, table, h2h, K.tight((a => { a.href = hrefOf(beside.id, 'versus/' + id); return a; })(K.link('SWAP SIDES', path(beside.id, 'versus', id))), K.sp(), K.link('TEST IN THE SIMULATOR', '#sim'))];
    }));
  }

  /* ── A guild ─────────────────────────────────────────────────────────── */
  function guild(ui) {
    const id = ui.id, R = ui.R;
    R.def('cards', () => S.objectSummaries([id]));
    R.def('over', () => S.guildOverview(id));
    R.def('war', () => S.combatRelationships());
    R.def('me', () => S.accountContext());
    R.def('dip', () => S.guildDiplomacy(id));
    R.def('wars', () => S.guildDiplomacy(undefined, '14d'));
    R.def('members', () => S.guildMembers(id));
    R.def('entry', () => S.guildEntry(id));
    R.def('banks', () => S.guildBanks());
    R.def('tops', () => S.gameStats());
    R.def('guilds', guildNames);
    R.def('held', () => S.heldGuilds());
    R.def('grid', () => S.gridStations());
    R.def('energy', () => S.energy());
    R.def('base', async () => {
      const [cards, over, war, me, dip] = await Promise.all(['cards', 'over', 'war', 'me', 'dip'].map(k => R.get(k).catch(() => null)));
      const card = ((cards && cards.refs) || []).find(c => c && c.id === id) || null;
      if (!card && !(over && over.guild_id === id)) throw Error('Guild reading unavailable.');
      const yours = !!me && me.guild_id === id, lists = (dip && dip.lists) || (war && war.lists);
      const standing = yours ? 'yours' : stanceOf(lists, id);
      const owner = (card && card.owner && isId(card.owner.id, '1') && card.owner.id) || (over && isId(over.owner, '1') && over.owner) || '';
      return { card, over, me, dip, yours, standing, owner, ownerName: said(card && card.owner && card.owner.name), name: said(card && card.title) || said(over && over.name) || 'GUILD ' + id };
    });

    ui.part('READING ' + id, ['base', 'entry?', 'held?'], (b, entry, held) => {
      const st = STANCE[b.standing], tag = said(b.card && b.card.tag), pol = entry && entry.policy;
      const invited = entry && Array.isArray(entry.doors) && entry.doors.some(d => d && d.action === 'accept_invite' && d.enabled);
      /* The kind: GUILD, with the stance before it when there is one (RIVAL GUILD). */
      header(ui, {
        mark: emblem('guild', b.standing === 'rival' ? 'accent-destructive' : b.yours ? 'text-warning' : 'accent-secondary'), name: b.name,
        kind: !b.yours && st && b.standing !== 'none' ? hbadge(st[0] + ' GUILD', st[1]) : hbadge('GUILD'),
        state: [K.L(id, 'hint'), tag ? K.L('· [' + K.up(tag) + ']', 'hint') : null, b.yours ? K.B('YOURS', 'solid') : b.standing === 'none' ? K.B('NEUTRAL') : null,
          b.over && b.over.me && b.over.me.member && !b.yours ? K.B('MEMBER') : null, invited ? K.B('INVITED YOU', 'warning') : null, pol && said(pol.label) ? K.B(joinWord(pol)) : null],
        doors: [door('phone', b.yours ? 'Guild messages' : 'Message ' + b.name, () => (b.yours ? message() : message(id, b.owner))), door('member', 'Members', '#guild/members/' + id)],
      });
      /* A guild you own, yourself or through a founder account, is run from here, and people are invited to it. */
      const mine = (!!b.me && !!b.me.player_id && b.owner === b.me.player_id) || ((held && held.guilds) || []).some(h => h && h.guild_id === id);
      const give = mine ? ['INVITE', '#guild/members/' + encodeURIComponent(id) + '/invite', 'primary'] : null;
      ui.acts(mine && !b.yours ? [['COMMAND', '#guild/command/' + encodeURIComponent(id)], ['MEMBERS', '#guild/members/' + encodeURIComponent(id)], ['TOKEN', '#guild/token/' + encodeURIComponent(id)], give]
        : b.yours ? [['MEMBERS', '#guild/members'], ['COMMAND', '#guild/command'], ['MESSAGES', () => message()], ['DIPLOMACY', '#guild/diplomacy'], ['TOKEN', '#guild/token'], give]
        : [['DIPLOMACY', '#guild/diplomacy/' + encodeURIComponent(id)], ['MESSAGE', () => message(id, b.owner)], invited ? ['YOUR INVITATION', '#guild/inbox'] : null, b.owner ? ['OWNER ' + K.up(named(b.ownerName, b.owner) || b.owner), path(b.owner)] : null]);
    }, ui.hero);

    /* STRENGTH: four readings across the room, each a tagged box. */
    const strength = ui.part('READING', ['base'], b => {
      const stats = (b.card && b.card.stats) || {}, members = b.over && num(b.over.member_count) != null ? int(b.over.member_count) : said(stats.members_text) || '—';
      const g = K.add(K.el('div', 'sx-dossier-strength'), [big('MEMBERS', members), big('PLANETS', said(stats.planets_text) || '—'), big('ALPHA IN REACTORS', said(stats.alpha_text) ? K.alphaText(stats.alpha_text) : '—'), big('POWER', said(stats.capacity_text) ? K.up(stats.capacity_text) : '—')]);
      g.setAttribute('role', 'group'); g.setAttribute('aria-label', 'Strength'); g.dataset.sec = 'STRENGTH';
      return g;
    });
    /* SUBSTATIONS: where the guild lives, its entry first: whose each is, who of theirs is on it, what each player gets. */
    const G = window.ConsoleGrid;
    const homes = ui.part('READING', ['grid', 'base'], (g, b) => {
      const all = G.ofGuild(g && g.stations, id), rows = all.slice(0, 6), me = b.me && b.me.player_id;
      if (!rows.length) return sec('SUBSTATIONS', K.empty('ON NO SUBSTATION'));
      const s = sec('SUBSTATIONS · ' + all.length, K.table([['SUBSTATION', 27], ['IS', 11], ['OWNER', 15], ['MEMBERS', 10], ['EACH', 10], ['LOAD', 8], ['STATE', 11], ['', 8]], rows.map(x => [G.station(x.s, 'accent', '#energy/stations/' + x.s.id), x.entry ? K.B('ENTRY', 'solid') : x.owns ? 'OWNS' : 'MEMBERS',
        G.ownerNode(x.s, me), int(x.members), num(x.s.share_mw) == null ? '—' : K.LN(K.watts(x.s.share_mw)), G.pctNode(G.loadPct(x.s)), x.dark ? K.B(int(x.dark) + ' OFF', 'destructive') : G.stationState({ ...x.s, dark: 0 }), K.name(K.link('FEED', '#energy/allocations/new/' + x.s.id), 'Feed ' + G.stationWords(x.s))]), { label: 'Substations' }),
      all.length > rows.length ? K.tight(K.link('ALL ' + all.length, '#energy/stations/guild/' + id)) : null);
      s.classList.add('sx-flush');
      return s;
    });
    /* BETWEEN YOU (another guild): US and THEM across the room, ore large; Diplomacy's figures. */
    const between = ui.part('READING', ['base'], b => {
      if (b.yours) return null;
      const row = b.dip && Array.isArray(b.dip.guilds) ? b.dip.guilds.find(g => g && g.guild_id === id) : null, t = row && row.totals, st = STANCE[b.standing] || STANCE.none;
      const mid = K.col(K.add(K.el('span', 'ln sx-tight'), [K.sp(), K.B(st[0], st[1]), K.sp()]), K.tight(K.sp(), K.link('AFTER ACTION', '#lab/history/guild'), K.sp())); mid.classList.add('sx-flush');
      if (!t) return sec('BETWEEN YOU', mid, K.empty(b.dip ? 'NO RAIDS EITHER WAY' : 'NOT READ'));
      const by = t.raids_by || {}, on = t.raids_on || {};
      const half = (name, ore, tone, won, total, kills, flip) => {
        const a = K.el('div', 'ln sx-dossier-half'), z = K.el('div', 'ln sx-tight sx-dossier-half'); if (flip) { a.dataset.flip = '1'; z.dataset.flip = '1'; }
        const f1 = [K.L(name, tone), K.L('ORE TAKEN', 'hint'), K.D(num(ore) == null ? '—' : int(ore), tone)], f2 = [K.L('RAIDS WON', 'hint'), K.L((num(won) == null ? '—' : int(won)) + ' OF ' + (num(total) == null ? '—' : int(total))), K.L('· KILLS', 'hint'), K.L(num(kills) == null ? '—' : int(kills))];
        K.add(a, flip ? f1.reverse().concat([K.sp()]) : [K.sp()].concat(f1)); K.add(z, flip ? f2.concat([K.sp()]) : [K.sp()].concat(f2));
        const c = K.col(a, z); c.classList.add('sx-flush'); c.dataset.side = flip ? 'them' : 'us';
        return c;
      };
      const g = K.el('div', 'sx-dossier-between'); g.append(half('US', t.ore_taken_g, 'primary', by.landed, by.total, t.hulls_killed, false), mid, half('THEM', t.ore_lost_g, 'destructive', on.landed, on.total, t.hulls_lost, true));
      return sec('BETWEEN YOU · ' + K.up(said(b.dip.window) || '14d').replace(/(\d)D$/, '$1 D'), g);
    });
    /* WAR (your own guild): each rival with raids won and ore, us and them. */
    const war = ui.part('READING', ['base', 'wars'], (b, all) => {
      if (!b.yours) return null;
      const lists = all && all.lists, rivals = ((all && all.guilds) || []).filter(g => g && stanceOf(lists, g.guild_id) === 'rival' && g.totals);
      const kids = [pair(K.L(''), 'US', 'THEM', 'hint', 'hint', { head: true })];
      rivals.slice(0, 4).forEach((g, i) => {
        const t = g.totals, by = t.raids_by || {}, on = t.raids_on || {}, name = to(g.guild_id, said(g.name) || said(g.label) || g.guild_id);
        const block = K.col(K.tight(name), pair('WON', int(by.landed) + ' OF ' + int(by.total), int(on.landed) + ' OF ' + int(on.total)), pair('ORE', int(t.ore_taken_g), int(t.ore_lost_g), num(t.ore_taken_g) > num(t.ore_lost_g) ? 'primary' : null, num(t.ore_lost_g) > num(t.ore_taken_g) ? 'destructive' : null));
        block.classList.add('sx-flush'); block.dataset.rival = g.guild_id; kids.push(i ? ruled(block) : block);
      });
      if (!rivals.length) kids.push(K.empty('NO RIVALS'));
      kids.push(ruled(K.tight(K.link('AFTER ACTION', '#lab/history/guild'), K.sp(), K.link('DIPLOMACY', '#guild/diplomacy'))));
      return sec('WAR · ' + K.up(said(all && all.window) || '14d').replace(/(\d)D$/, '$1 D') + ' · ' + rivals.length + (rivals.length === 1 ? ' RIVAL' : ' RIVALS'), ...kids);
    });
    /* LEADERSHIP: the owner by NAME with their portrait, then the officers. */
    const leadership = ui.part('READING', ['base', 'members?'], (b, roster) => {
      const book = new Map(((roster && roster.members) || []).map(m => [m.player_id, m])), nameOf = pid => { const m = book.get(pid); return named((m && m.name) || '', pid) || pid; };
      /* A person's row keeps to one line: the name gives way (its whole text is the title), the role and the doors never wrap under it. */
      const person = (pid, role, pfp, big) => { const who = to(pid, pid === b.owner && b.ownerName ? named(b.ownerName, pid) : nameOf(pid)); who.title = who.textContent; const r = K.tight(big ? face(hidden() ? null : pfp, 20) : null, who, K.L(role, b.me && b.me.player_id === pid ? 'primary' : 'hint'), K.sp(), ...K.personDoors(pid, (book.get(pid) || {}).planet_id, nameOf(pid))); r.classList.add('ds-person'); return r; };
      /* The officers as Guild ▸ Members counts them: every member ranked above the entry rank, the owner among them
         when their rank says so. The owner has the first row, so the rows under it are the others. */
      const every = b.over && Array.isArray(b.over.officers) ? b.over.officers.filter(o => o && isId(o.player_id, '1')) : null, officers = every ? every.filter(o => o.player_id !== b.owner) : null;
      return sec('LEADERSHIP', b.owner ? person(b.owner, 'OWNER', b.card && b.card.owner && b.card.owner.pfp_attrs, true) : K.kv('OWNER', '—'),
        officers && officers.length ? ruled(K.col(...officers.slice(0, 3).map(o => person(o.player_id, num(o.rank) != null ? 'RANK ' + int(o.rank) : 'OFFICER')))) : null,
        every ? ruled(K.tight(K.link(every.length ? 'ALL ' + int(every.length) + (every.length === 1 ? ' OFFICER' : ' OFFICERS') : 'NO OFFICERS', '#guild/members/' + id))) : null);
    });
    const joining = ui.part('READING', ['entry', 'base', 'grid?', 'energy?'], (entry, b, g, en) => {
      const pol = (entry && entry.policy) || {}, min = said(String(pol.minimum == null ? '' : pol.minimum)), over = b.over || {};
      const way = v => (v === 'permissioned' ? 'BY GRANT' : v === 'member' ? 'ANY MEMBER' : v === 'closed' || v === false ? 'CLOSED' : v == null ? '—' : K.up(String(v)));
      const rank = num(pol.entry_rank) != null ? num(pol.entry_rank) : num(over.entry_rank), stake = !min || min === '0' || min.length > 15 ? 'NONE ASKED' : K.alpha(Number(min) / 1e6);
      const ways = [K.tight(K.L('STATE', 'hint'), K.sp(), K.B(joinWord(pol))), K.kv('BY REQUEST', way(pol.request)), K.kv('BY INVITE', way(pol.invite)), K.kv('STAKE TO JOIN', stake)];
      if (b.yours) return sec('JOINING', ...ways, rank != null ? K.kv('ENTRY RANK', int(rank)) : null);
      /* Another guild: what joining does to you. A joiner lands on the entry station at the entry rank (guild_membership_cache.go),
         and is one more on it, so the share there is worked with them counted. */
      const at = (g && g.stations || []).find(x => x.id === over.entry_substation_id), now = en && num(en.shared_mw), my = b.me && isId(b.me.guild_id, '0') ? b.me.guild_id : '';
      const there = at && num(at.capacity_mw) != null && window.EnergyMath ? window.EnergyMath.share(at.capacity_mw, at.load_mw, (num(at.connections) || 0) + 1, at.connection_max_mw) : null;
      const gname = my && g ? (g.stations || []).flatMap(x => x.entry_of || []).find(x => x.id === my) : null;
      return sec('IF YOU JOIN', ...ways, at ? K.tight(K.L('LANDS ON', 'hint'), K.sp(), G.station(at, 'accent', '#energy/stations/' + at.id)) : K.kv('LANDS ON', 'NO SUBSTATION', 'warning'),
        there != null ? K.kv('YOUR SHARE', now == null ? K.watts(there) : K.tight(K.LN(K.watts(now)), K.L('→', 'hint'), K.LN(K.watts(there), there < now ? 'warning' : 'primary'))) : null, rank != null ? K.kv('YOUR RANK', '→ ' + int(rank)) : null,
        my ? K.tight(K.L('YOU LEAVE', 'hint'), K.sp(), to(my, (gname && gname.name) || my, 'warning')) : null);
    });
    /* What else the chain holds on it; nothing it does not have takes a line. */
    const about = ui.part('READING', ['base'], b => {
      const o = b.over || {}, sale = o.rank_sale || {}, fee = v => (num(v) ? (num(v) * 100).toFixed(2).replace(/\.?0+$/, '') + '%' : null);
      const rows = [isId(o.primary_reactor_id, '3') ? K.kv('REACTOR', to(o.primary_reactor_id, o.primary_reactor_id)) : null, fee(o.convert_in_fee) ? K.kv('FEE TO BUY ITS TOKEN', fee(o.convert_in_fee)) : null, fee(o.convert_out_fee) ? K.kv('FEE TO CASH OUT', fee(o.convert_out_fee)) : null,
        sale.join_enabled ? K.kv('SELLS RANKS', num(sale.minimum_rank) ? 'TO RANK ' + int(sale.minimum_rank) : 'YES') : null].filter(Boolean);
      return rows.length ? sec('ABOUT', ...rows) : null;
    });
    const token = ui.part('READING', ['banks', 'me?'], (banks, me) => {
      const bank = ((banks && banks.banks) || []).find(x => x && x.guild_id === id);
      /* A guild with no token, or one never minted, has no box for it. */
      if (!bank || (!num(bank.supply) && !num(bank.supply_exact) && !said(bank.token_name))) return null;
      const name = K.up(said(bank.token_name) || said(bank.tag) || 'TOKEN'), hold = K.el('div', 'col');
      if (me && isId(me.player_id, '1') && S.transferInventory) Promise.resolve().then(() => S.transferInventory(me.player_id)).then(inv => {
        const asset = ((inv && inv.assets) || []).find(x => x && x.denom === bank.denom), amount = asset && num(asset.amount);
        /* Held, as the Token page says it: the exact base units over 1e6, no place dropped (0.53516, never 1). */
        const exact = asset && tokenUnits(asset.amount_exact != null ? asset.amount_exact : asset.amount);
        if (ui.alive() && amount && exact) hold.replaceChildren(K.kv('YOU HOLD', exact, 'primary'));
      }).catch(() => { /* the holding is left out */ });
      /* What one token is worth, as the Token page says it: Alpha each, or (under a hundredth of an Alpha each) how
         many one Alpha buys. Never a rounded 0. */
      const ratio = num(bank.ratio), supply = num(bank.supply_exact != null ? bank.supply_exact : bank.supply), coll = num(bank.collateral_exact != null ? bank.collateral_exact : bank.collateral);
      const per = ratio == null || ratio <= 0 ? null : ratio >= 0.01 ? K.kv('EACH ' + name, K.alpha(ratio)) : K.kv('ONE ALPHA BUYS', K.num(Math.round(supply && coll ? supply / coll : 1 / ratio)) + ' ' + name);
      if (per) per.dataset.rate = ratio >= 0.01 ? 'each' : 'buys';
      return sec('TOKEN · ' + name, K.kv('SUPPLY', num(bank.supply) == null ? '—' : K.num(num(bank.supply) / 1e6)), per || K.kv('EACH ' + name, '—'), hold);
    });
    /* TOP MEMBERS: by guild rank from the roster; by Alpha and by ore where the galaxy's boards hold members of this guild. */
    const order = { by: '' };
    /* A member keeps to one line: the name gives way, its whole text is the title. */
    const oneLine = (who, ...rest) => { who.title = who.textContent; const l = K.tight(who, ...rest); l.classList.add('ds-person'); return l; };
    const topHost = K.col();
    const topMembers = () => ui.part('READING', ['base', 'members?', 'tops?'], (b, roster, stats) => {
      const board = key => (((stats && stats.players_top) || {})[key] || []).filter(r => r && isId(r.player_id, '1') && said(r.guild_name) && said(r.guild_name).toLowerCase() === b.name.toLowerCase());
      const alpha = board('alpha'), ore = board('ore'), ranked = ((roster && roster.members) || []).filter(m => m && isId(m.player_id, '1') && num(m.rank) != null).sort((x, y) => num(x.rank) - num(y.rank));
      /* (The galaxy's Alpha board counts what a player holds and what they have infused, a generator's burned fuel included.) */
      const orders = [alpha.length ? ['alpha', 'HELD AND INFUSED'] : null, ore.length ? ['ore', 'ORE'] : null, ranked.length ? ['rank', 'RANK'] : null].filter(Boolean);
      const count = b.over && num(b.over.member_count) != null ? int(b.over.member_count) : '', all = ruled(K.tight(K.link('ALL ' + (count ? count + ' ' : '') + 'MEMBERS', '#guild/members/' + id)));
      if (!orders.length) return sec('TOP MEMBERS', K.empty(roster || stats ? 'NONE LISTED' : 'NOT READ'), all);
      const by = orders.some(o => o[0] === order.by) ? order.by : orders[0][0];
      const rows = by === 'rank' ? ranked.slice(0, 5).map(m => [m.player_id, m.name, K.L('RANK ' + int(m.rank)), m.planet_id]) : (by === 'alpha' ? alpha : ore).slice(0, 5).map(r => [r.player_id, r.username, by === 'alpha' ? K.alpha(num(r.value) / 1e6) : K.L(int(r.value)), r.planet_id]);
      const s = sec('TOP MEMBERS', K.chips(...orders.map(o => K.chip(o[1], o[0] === by, () => { order.by = o[0]; topMembers(); }))),
        ...rows.map(([pid, name, value, planet]) => oneLine(to(pid, named(name || '', pid) || pid, b.me && b.me.player_id === pid ? 'primary' : 'accent'), K.sp(), value, ...K.personDoors(pid, planet, name || ''))), all);
      s.dataset.order = by;
      return s;
    }, topHost);
    topMembers();

    ui.body.append(strength);
    const grid = K.col(); ui.body.append(grid);
    ui.when(['base'], b => {
      if (!b) return;
      if (!b.yours) ui.body.insertBefore(between, grid);
      ui.body.insertBefore(homes, grid);
      if (b.yours) grid.replaceWith(cols('196px minmax(0, 1fr) 240px', [leadership, token], [war, about], [topHost, joining, sec('WHO MAY', window.ConsoleAccess.lines(id))]));
      else grid.replaceWith(cols('minmax(0, 1fr) minmax(0, 1fr) 232px', [leadership, about], [topHost, token], [joining, sec('WHO MAY', window.ConsoleAccess.lines(id))]));
    });
  }
  function joinWord(pol) {
    const l = said(pol && pol.label).toLowerCase();
    return l === 'application' ? 'BY REQUEST' : l === 'invite' || l === 'invitation' ? 'BY INVITE' : l === 'open' || (pol && pol.direct_open) ? 'OPEN' : l === 'closed' ? 'CLOSED' : l ? K.up(l) : '—';
  }

  /* ── A planet ────────────────────────────────────────────────────────── */
  function planet(ui) {
    if (X()) return X().planet(ui);
    const id = ui.id, R = ui.R;
    R.def('state', async () => { const st = await S.raidState(id), s = st && st.snapshot; if (!s) throw Error((st && st.reason) || 'Planet reading unavailable.'); if (hidden()) { s.owner_name = ''; s.raider_name = ''; } K.places.set(id, s.planet_name || s.name || K.places.name(id)); return s; });
    R.def('me', () => S.accountContext());
    R.def('war', () => S.combatRelationships());
    R.def('guilds', guildNames);
    /* The owner's profile also names the planet: one with no name of its own is "<OWNER>'S PLANET" (K.places), here as everywhere. */
    R.def('owner', async () => { const s = await R.get('state'); if (!isId(s.owner, '1')) return null; const pr = await S.playerProfile(s.owner), nm = said(s.owner_name) || said(entityOf(pr).name); if (nm && !hidden() && K.places.setOwner) K.places.setOwner(id, s.owner, nm); return pr; });
    R.def('fleet', async () => { const p = entityOf(await R.get('owner')); return isId(p.fleetId, '9') ? S.objectSummaries([p.fleetId]).then(c => ((c && c.refs) || []).find(x => x && x.id === p.fleetId) || null) : null; });
    R.def('log', () => S.raidLog(id));
    const HEAD = ['state', 'me?', 'war?', 'owner?', 'guilds?'];
    const facts = (s, me, war, ownerProfile, guilds) => {
      const owner = isId(s.owner, '1') ? s.owner : '', p = entityOf(ownerProfile), gid = isId(p.guildId, '0') ? p.guildId : '';
      const rel = owner ? relation(owner, { guildId: gid }, me, war, null) : { allied: false };
      const mine = !!me && me.player_id === owner;
      return { owner, ownerName: said(s.owner_name) || said(p.name) ? named(said(s.owner_name) || said(p.name), owner) : owner, gid, gname: said(ownerProfile && ownerProfile.guild && ownerProfile.guild.name) || (gid && guilds && guilds.get(gid)) || gid, rel, mine, ps: planetState(s) };
    };

    ui.part('READING ' + id, HEAD, (s, me, war, ownerProfile, guilds) => {
      const f = facts(s, me, war, ownerProfile, guilds), st = f.mine ? null : f.rel.same ? ['SAME GUILD', 'default'] : f.rel.stance ? STANCE[f.rel.stance] : null;
      /* The kind: PLANET, and its state (OPEN, SECURE, UNDER RAID) in that state's tone. */
      header(ui, {
        mark: emblem('planet'), name: K.placeText(id) !== id ? K.placeText(id) : 'PLANET ' + id, short: K.placeText(id), kind: f.ps ? hbadge('PLANET · ' + f.ps[0], f.ps[1]) : hbadge('PLANET'),
        state: [K.L(id, 'hint'), f.owner ? [K.L('· OWNER', 'hint'), face(hidden() ? null : s.owner_pfp, 14), to(f.owner, f.ownerName)] : K.L('· UNCLAIMED', 'hint'), f.gid ? [K.L('·', 'hint'), to(f.gid, f.gname)] : null,
          f.mine ? K.B('YOURS', 'solid') : st ? K.B(st[0], st[1]) : null, s.owner_overloaded ? K.B('OWNER NO POWER', 'warning') : null],
        doors: [door('planet', 'Map of ' + K.placeText(id), () => toMap(id))],
      });
      const ore = num(s.stored_ore), raidable = !f.mine && !f.rel.allied && !!f.ps && f.ps[0] === 'OPEN';
      const move = () => moveFleet(ui, s, f, me);
      ui.acts([raidable ? [ore != null ? 'RAID · ' + int(ore) + ' ORE' : 'RAID', '#armada/raid/' + id, null, 'Raid ' + K.placeText(id) + (ore != null ? ', ' + int(ore) + ' ore' : '')] : null, ['WATCH', () => toMap(id)],
        !f.mine && !raidable ? ['MOVE FLEET HERE', move] : null, ['MESSAGES', () => message(id)],
        f.owner ? ['OWNER ' + K.up(f.ownerName), path(f.owner)] : null, ['TEST A RAID IN THE SIMULATOR', () => S.analyzeRaid(id)]]);
      /* …/move: the ticket is open as the page is. A planet of your own has none. */
      if (ui.asked('move')) {
          if (!f.mine) move().catch(e => { if (ui.status.isConnected) ui.status.replaceChildren(K.failed(e)); });
      }
    }, ui.hero);

    /* The planet at a glance: the ore stored and the shield, a tagged box each, beside its own map: one window an
       ambit, a tile a slot, a struct where one stands. The frame is a door: OPEN MAP. */
    const view = ui.part('READING', HEAD, (s, me, war, ownerProfile, guilds) => {
      const f = facts(s, me, war, ownerProfile, guilds), ore = num(s.stored_ore), shield = num(s.planetary_shield);
      const level = shield == null ? null : K.add(K.el('span', 'sx-award-bar'), [K.bar(Math.min(100, shield))]);
      const pair = K.el('div', 'sx-dossier-readings'); pair.dataset.sec = 'READINGS';
      pair.append(big('ORE STORED', ore == null ? '—' : int(ore), ore && f.ps && f.ps[0] !== 'SECURE' ? 'warning' : null), big('SHIELD', shield == null ? '—' : int(shield), null, level));
      const g = K.el('div', 'sx-dossier-view'); g.append(pair, mapStrip(id, s));
      return g;
    });
    /* STATE: the Command Ship, the fleets here, then the slots by ambit. */
    const state = ui.part('READING', HEAD.concat(['fleet?']), (s, me, war, ownerProfile, guilds, fleet) => {
      const f = facts(s, me, war, ownerProfile, guilds), cmd = commandShip(s, f.owner);
      const standing = Array.isArray(s.structs) ? s.structs.filter(x => x && !x.destroyed && x.category !== 'fleet') : null;
      const slots = s.slots ? AMBITS.reduce((n, a) => n + (num(s.slots[a]) || 0), 0) : null;
      const at = cmd === 'away' && fleet && fleet.away && isId(said(fleet.location), '2') ? fleet.location : '';
      const cmdLine = K.tight(K.D(cmd === 'home' ? 'HOME' : cmd === 'destroyed' ? 'DESTROYED' : cmd === 'away' ? 'AWAY' : '—', cmd === 'destroyed' ? 'destructive' : cmd === 'away' ? 'warning' : null), at ? K.place(at, null, { link: path(at), says: 'Open ', tone: 'warning' }) : null);
      const slot = a => {
        const of = num(s.slots[a]) || 0, n = standing ? standing.filter(x => x.ambit === a).length : null, sq = K.el('span', 'sx-dossier-slots'); sq.setAttribute('role', 'img'); sq.setAttribute('aria-label', (n == null ? 'unknown' : n) + ' of ' + of + ' slots');
        for (let i = 0; i < of; i++) sq.append(K.el('i', n != null && i < n ? 'sx-on' : null));
        const r = K.tight(K.sic(a), K.L(K.up(a), 'hint'), K.sp(), sq, K.L((n == null ? '—' : n) + ' OF ' + of)); r.dataset.ambit = a;
        return r;
      };
      const anyAmbit = standing && standing.some(x => AMBITS.includes(x.ambit));
      /* The owner's power, as the planet's own reading has it: what they draw of what they can, and NO POWER when the chain has them overloaded. */
      const sim = s.sim || {}, load = num(sim.owner_load_mw), cap = num(sim.owner_capacity_mw);
      const powerLine = f.owner && (s.owner_overloaded != null || (load != null && cap != null)) ? (l => { l.dataset.power = s.owner_overloaded ? 'short' : 'on'; return l; })(ruled(K.tight(K.L('OWNER POWER', 'hint'), K.sp(), load != null && cap != null ? [K.LN(K.watts(load)), K.L('OF', 'hint'), K.LN(K.watts(cap))] : null, s.owner_overloaded ? K.B('NO POWER', 'warning') : s.owner_overloaded === false ? K.B('POWERED') : null))) : null;
      if (powerLine) powerLine.classList.add('ds-wrap');
      return sec('STATE', K.col(K.L('COMMAND SHIP', 'hint'), cmdLine),
        K.kv('FLEETS HERE', Array.isArray(s.fleets) ? int(s.fleets.length) : '—'),
        ruled(K.kv('SLOTS', standing ? int(standing.length) + (slots ? ' OF ' + int(slots) : '') : '—')),
        s.slots && anyAmbit ? AMBITS.filter(a => num(s.slots[a]) > 0).map(slot) : null, powerLine,
        said(s.warning) ? K.alert(K.up(s.warning).slice(0, 80), 'warning') : null);
    });
    /* RAID HISTORY: the raid under way, then the raids that ended here, newest first. */
    const history = ui.part('READING', ['state', 'log?'], (s, log) => {
      const kids = [], raid = said(s.raid_status), live = LIVE.includes(raid);
      if (live) {
        const who = isId(s.raider_id, '1') ? to(s.raider_id, said(s.raider_name) ? named(s.raider_name, s.raider_id) : s.raider_id) : K.L('—');
        const now = K.col(K.tight(who, K.sp(), K.L('UNDER WAY', 'destructive')), K.tight(K.L(K.up(raid.replace(/([a-z])([A-Z])/g, '$1 $2')), 'destructive'), K.sp(), isId(s.raiding_fleet, '9') ? to(s.raiding_fleet, s.raiding_fleet) : null));
        now.classList.add('sx-flush'); now.dataset.raid = 'live'; kids.push(now);
      }
      const people = (log && log.players) || {}, ends = log && Array.isArray(log.rows) ? log.rows.filter(r => r && r.category === 'raid_status' && /^raid (raidSuccessful|attackerDefeated|attackerRetreated|demilitarized)\b/.test(String(r.detail || ''))) : [];
      ends.slice(0, 4).forEach((r, i) => {
        const status = (/^raid (\w+)/.exec(String(r.detail || '')) || [])[1] || '', end = K.raidEnd(status), ore = (/seized ([\d.,]+) ore/.exec(String(r.detail || '')) || [])[1], won = end.won === 'raider';
        const by = isId(r.actor, '1') ? to(r.actor, (!hidden() && said(people[r.actor] && people[r.actor].name)) || r.actor) : K.L('—');
        const row = K.col(K.tight(by, K.sp(), K.L(ore ? ore + ' ORE' : '—', ore && won ? 'primary' : 'hint')), K.tight(K.L(end.result, won ? 'primary' : null), K.sp(), K.L(dayWord(r.date), 'hint')));
        row.classList.add('sx-flush'); row.dataset.raid = status; kids.push(i || live ? ruled(row) : row);
      });
      if (!kids.length) kids.push(K.empty(log ? 'NO RAIDS HELD' : 'NOT READ'));
      kids.push(ruled(K.tight(K.link('AFTER ACTION', '#lab/history/raid/' + encodeURIComponent(id)))));
      return sec('RAID HISTORY' + (ends.length ? ' · ' + ends.length + (log.partial ? '+' : '') : ''), ...kids);
    });
    /* STRUCTS: every struct that stands on the planet, by ambit, with its health. */
    const structs = ui.part('READING', ['state'], s => {
      const all = Array.isArray(s.structs) ? s.structs.filter(x => x && x.category !== 'fleet' && !x.destroyed) : null;
      if (!all) return sec('STRUCTS', K.kv('STRUCTS', 'NOT READ', 'warning'));
      const typeName = u => u.type_name || ((s.struct_types || {})[String(u.type_id)] || {}).class_name || '';
      const typed = all.filter(u => AMBITS.includes(u.ambit));
      const kids = [];
      if (!typed.length) kids.push(K.kv('STANDING', int(all.length)));
      else AMBITS.filter(a => (s.slots && num(s.slots[a]) > 0) || typed.some(u => u.ambit === a)).forEach((a, i) => {
        const here = typed.filter(u => u.ambit === a), head = K.tight(K.sic(a), K.L(K.up(a), 'hint'), K.sp(), K.L(here.length + (s.slots && num(s.slots[a]) ? ' OF ' + int(s.slots[a]) : ''), 'hint'));
        head.dataset.ambit = a; kids.push(i ? ruled(head) : head);
        for (const u of here) { const r = K.tight(A.art(A.artSlug(typeName(u)), 16), to(u.id, typeName(u) ? K.structName(typeName(u)) : u.id), K.sp(), K.health(u.health, u.max_health, { width: 14 })); r.classList.add('sx-dossier-struct'); r.dataset.struct = u.id; kids.push(r); }
      });
      return sec('STRUCTS · ' + all.length, ...kids);
    });
    ui.body.append(view, cols('188px minmax(0, 0.8fr) minmax(0, 1.45fr)', [state], [history], [structs]));
  }
  /* MOVE FLEET HERE: your fleet's place and the planet's own record are read; the ticket says from where to where,
     that the move is a RAID (the planet is another's), the ore to win against the ore left exposed at home, and that
     home is open while the fleet is away. A mined-out planet and a planet being raided are refused on the ticket.
     Nothing is sent before MOVE, and the signed move is refused if the fleet moved in between (S.moveFleet reads it again). */
  async function moveFleet(ui, s, f, me) {
    const id = ui.id, player = me && isId(me.player_id, '1') ? me.player_id : '';
    if (!player) throw new Error('Account unavailable.');
    const record = async () => {
      const r = await S.objectRecords([id]), rec = ((r && r.records) || []).find(x => x && x.id === id), p = (rec && rec.record && (rec.record.Planet || rec.record.planet)) || {};
      return String(p.status || '').toLowerCase() === 'complete';
    };
    const [before, minedOut] = await Promise.all([S.fleetPosition(player), record().catch(() => false)]);
    if (!ui.alive()) return;
    if (!before || !isId(String(before.fleet_id || ''), '9')) throw new Error('No fleet to move.');
    if (before.at === id) throw new Error('Your fleet is already at ' + K.placeText(id) + '.');
    const fleet = said(me.name) ? named(me.name, player, true) : 'YOURS', raidLive = LIVE.includes(said(s.raid_status));
    const rows = [['FLEET', fleet], ['FROM', before.at ? K.placeText(before.at) : '—'], ['TO', K.placeText(id), 'primary']];
    if (minedOut || raidLive) {
      if (raidLive && isId(s.raider_id, '1')) rows.push(['RAIDER', said(s.raider_name) ? named(s.raider_name, s.raider_id) : s.raider_id]);
      await Shell.ticket({ title: 'MOVE THE FLEET', rows, refused: minedOut ? 'NO · MINED OUT' : 'NO · RAID LIVE' });
      return;
    }
    const home = isId(before.home, '2') ? before.home : '', leaving = !!home && before.at === home && id !== home, raid = !!f.owner && !f.mine && id !== home;
    /* What is left behind: the ore stored at home, from home's own reading. The line stands without the figure. */
    let exposed = null;
    if (leaving) { try { const h = await S.raidState(home), hs = h && h.snapshot; if (hs) { exposed = num(hs.stored_ore); if (said(hs.planet_name) && !K.places.name(home)) K.places.set(home, hs.planet_name); } } catch (e) { /* no figure */ } }
    if (!ui.alive()) return;
    if (raid) rows.push(['THIS IS', 'A RAID ON ' + f.ownerName, 'destructive'], ['ORE TO WIN', int(s.stored_ore)]);
    if (leaving && exposed != null) rows.push(['ORE EXPOSED AT HOME', int(exposed), 'warning']);
    if (leaving) rows.push(['HOME', K.placeText(home) + ' OPEN WHILE THE FLEET IS AWAY', 'warning']);
    else if (home) rows.push(['HOME', K.placeText(home) + (id === home ? ' · RETURNING' : '')]);
    if (raid) rows.push(['RAID PROOF', 'RUN BY THE GAME WINDOW']);
    rows.push(['SIGNS', '1 MOVE', 'primary']);
    const signed = await Shell.ticket({
      title: raid ? 'MOVE THE FLEET · RAID' : 'MOVE THE FLEET', verb: 'MOVE', tone: raid ? 'destructive' : null, rows,
      sign: async () => {
        const r = await S.moveFleet({ player, before, destination: id }, () => true);
        return { message: typeof r === 'string' && r.trim() ? r.split('\n')[0].slice(0, 80) : (r && said(r.words)) || 'Fleet moving' };
      },
    });
    if (signed && ui.alive()) { ui.R.drop('state'); ui.reload(); }
  }
  /* A planet's own map in miniature, from the game's own tiles and struct art: one window an ambit, a tile a slot. */
  function mapStrip(id, s) {
    const a = K.link('', () => toMap(id)); a.replaceChildren(); a.classList.add('sx-dossier-map');
    a.setAttribute('aria-label', 'Open the map of ' + K.placeText(id));
    const tiles = A.artBase().replace(/structs\/$/, 'tiles/');
    const standing = Array.isArray(s.structs) ? s.structs.filter(x => x && !x.destroyed && x.category !== 'fleet') : [];
    const typeName = u => u.type_name || ((s.struct_types || {})[String(u.type_id)] || {}).class_name || '';
    for (const ambit of AMBITS) {
      const w = K.el('span', 'sx-dossier-map-win'), n = s.slots ? num(s.slots[ambit]) || 0 : 0, here = standing.filter(u => u.ambit === ambit);
      w.dataset.ambit = ambit; w.setAttribute('role', 'img'); w.setAttribute('aria-label', K.up(ambit)[0] + ambit.slice(1) + ': ' + here.length + ' of ' + n);
      const tag = K.el('span', 'sx-dossier-map-tag'); tag.append(K.sic(ambit));
      const row = K.el('span', 'sx-dossier-map-row');
      for (let i = 0; i < Math.max(n, here.length); i++) {
        const t = K.el('i'); t.style.backgroundImage = 'url("' + tiles + ambit + '/' + ambit + '-2-2-middle-middle.png")';
        const u = here.find(x => num(x.slot) === i) || (here.every(x => num(x.slot) == null) ? here[i] : null);
        if (u) t.append(A.art(A.artSlug(typeName(u)), 16));
        row.append(t);
      }
      w.append(row, tag);
      a.append(w);
    }
    const cap = K.el('span', 'sx-dossier-map-cap'); cap.append(K.L('OPEN MAP', 'accent'));
    a.append(cap);
    return a;
  }

  /* ── Everything else: a substation, struct, fleet, provider, reactor, agreement, allocation ── */
  /* The pages and tabs objects.js supplies (a struct, a fleet, a planet's tabs and acts, a player's POWER, GUILD, ORDERS,
     IDENTITY, the ONE raid ticket). Without it the generic page stands. */
  const X = () => window.ObjPages || null;
  const structPage = ui => (X() ? X().struct(ui) : object(ui)), fleetPage = ui => (X() ? X().fleet(ui) : object(ui));
  function object(ui) {
    const id = ui.id, kind = ui.kind, R = ui.R;
    if (!kind) {
      /* A kind the Console has no readings for: its id, and the chain record opened. */
      header(ui, { mark: emblem('unknown'), name: id, kind: hbadge('OBJECT') });
      return;
    }
    R.def('card', async () => { const c = await S.objectSummaries([id]); return ((c && c.refs) || []).find(x => x && x.id === id) || null; });
    R.def('me', () => S.accountContext());
    R.def('guilds', guildNames);
    /* A station is said with the guilds that live on it. */
    R.def('grid', () => (kind === 'substation' ? S.gridStations().then(g => ((g && g.stations) || []).find(x => x.id === id) || null) : null));
    const mark = attrs => (attrs && !hidden() ? face(attrs, ART) : emblem(ICON[kind] || 'unknown'));
    const WORD = K.up(kind);
    ui.part('READING ' + id, ['card?', 'chain', 'me?', 'guilds?', 'grid?'], (c, rec, me, guilds, st) => {
      if (!c && rec.absent) { header(ui, { mark: mark(), name: WORD + ' ' + id, kind: hbadge(WORD), state: [K.L(id, 'hint'), K.B('NOT ON THE CHAIN', 'warning')] }); ui.body.replaceChildren(); return; }
      if (!c && (rec.error || !rec.record)) throw Error(rec.error || 'Object reading unavailable.');
      const key = kind[0].toUpperCase() + kind.slice(1), e = (rec.record && (rec.record[key] || rec.record[kind])) || {}, grid = (rec.record && rec.record.gridAttributes) || {};
      const o = c && (c.owner_ref || (c.owner && typeof c.owner === 'object' ? c.owner : null)), ownerId = o && isId(o.id, '1') ? o.id : c && isId(c.owner, '1') ? c.owner : isId(e.owner, '1') ? e.owner : isId(e.controller, '1') ? e.controller : '';
      const ownerName = ownerId ? named(said(o && o.name), ownerId) || ownerId : '', yours = !!me && me.player_id === ownerId;
      const badges = [], a = [], b = [], d = [], acts = [];
      const title = said(c && c.title) && !(c.title || '').includes(id) ? (kind === 'substation' && said(c.subtitle) && /^substation\b/i.test(c.title) ? c.subtitle : c.title) : said(c && c.subtitle) && !/^(struct|guild|planet|fleet|substation|provider)\b/i.test(c.subtitle) && kind === 'substation' ? c.subtitle : WORD + ' ' + id;
      const at = v => (isId(v, '2') ? K.place(v, null, { link: path(v), says: 'Open ', room: true }) : kindOf(v) ? to(v, v) : K.L(K.up(v || '—')));
      if (kind === 'struct' && c) {
        const planetId = isId(c.planet_id, '2') ? c.planet_id : '', fleetId = isId(c.planet_id, '9') ? c.planet_id : '';
        badges.push(c.destroyed ? K.B('DESTROYED', 'destructive') : c.online ? K.B('ONLINE') : c.built ? K.B('OFFLINE', 'warning') : K.B('BUILDING', 'warning'), said(c.work_task) ? K.B(K.up(c.work_task), 'solid') : null);
        a.push(sec('STRUCT', K.tight(A.art(A.artSlug(c.type_name), 24), K.whole(K.structName(c.type_name))), K.kv('AMBIT', K.up(c.ambit || '—')), K.kv('HEALTH', num(c.health) == null ? '—' : int(c.health)), said(c.work_text) ? K.kv('WORK', K.up(c.work_text)) : null));
        if (planetId || fleetId) { b.push(sec('STANDS', K.kv('AT', at(planetId || fleetId)))); acts.push(['OPEN MAP', () => toMap(planetId || fleetId)]); }
        /* M1 (shell builder): ONE struct switched off or on, through the ticket; yours only, built and standing. */
        if (yours && c.built && !c.destroyed && Shell.structSwitch) acts.push([c.online ? 'DEACTIVATE' : 'ACTIVATE', async () => { if (await Shell.structSwitch({ id, type: c.type_name, owner: ownerId, online: !!c.online })) Shell.go(location.hash); }, 'secondary', (c.online ? 'Deactivate ' : 'Activate ') + K.structName(c.type_name) + ' ' + id]);
      } else if (kind === 'fleet' && c) {
        badges.push(c.away ? K.B('AWAY', 'warning') : K.B('HOME'));
        const m = /^\s*(\d+)\s*\/\s*(\d+)\s*$/.exec(String(c.structs_text || ''));
        a.push(sec('FLEET', K.tight(K.D(c.away ? 'AWAY' : 'HOME', c.away ? 'warning' : null)), K.kv('AT', at(said(c.location))), K.kv('SLOTS', m ? m[1] + ' OF ' + m[2] : said(c.structs_text) ? K.up(c.structs_text) : '—'), m ? K.bar(Number(m[1]) / Math.max(1, Number(m[2])) * 100) : null));
        acts.push(['OPEN MAP', () => toMap(id)], ['MESSAGES', () => message(id)]);
      } else if (kind === 'substation' && c) {
        const cap = num(c.capacity_mw), load = num(c.load_mw);
        a.push(sec('POWER', K.tight(K.add(K.D(''), [load == null ? '—' : K.watts(load)]), K.sp(), K.L('OF', 'hint'), cap == null ? K.L('—') : K.LN(K.watts(cap))), cap && load != null ? K.bar(load / cap * 100, load / cap >= 0.9 ? 'text-warning' : null) : null,
          cap != null && load != null ? K.kv('SPARE', K.LN(K.watts(Math.max(0, cap - load)), cap - load > 0 ? 'primary' : 'warning')) : null));
        b.push(sec('CONNECTIONS', K.tight(K.D(num(c.connections) == null ? '—' : int(c.connections)), K.sp(), K.L('CONNECTED', 'hint')), num(grid.connectionCapacity) != null ? K.kv('EACH GETS', K.LN(K.watts(grid.connectionCapacity))) : null));
        if (st) {
          const Gr = window.ConsoleGrid, entry = st.entry_of || [], on = st.guilds || [], few = on.slice(0, 5);
          badges.push(entry.length ? K.B('ENTRY', 'solid') : null);
          b.push(sec('GUILDS ON IT · ' + int(st.guild_count || 0), ...(entry.length ? entry.slice(0, 3).map(x => K.tight(K.L('ENTRY OF', 'hint'), K.sp(), Gr.guild(x))) : [K.kv('ENTRY OF', 'NO GUILD')]), ...few.map(x => { const l = K.tight(x.id ? Gr.guild(x) : K.L('NO GUILD', 'hint'), K.sp(), x.dark ? K.L(int(x.dark) + ' OFF', 'destructive') : null, K.L(int(x.members))); l.classList.add('ds-person'); return l; }),
            on.length > few.length ? K.tight(K.link('ALL ' + on.length, '#energy/stations/' + encodeURIComponent(id))) : null));
          d.push(sec('WHO MAY', window.ConsoleAccess.lines(id)));
        }
        acts.push(['OPEN IN ENERGY', '#energy/stations/' + encodeURIComponent(id)], ['ADD POWER', '#energy/allocations/new/' + encodeURIComponent(id)]);
      } else if (kind === 'provider' && c) {
        const p = c.provider || {};
        badges.push(p.open ? K.B('OPEN') : K.B('CLOSED', 'warning'));
        a.push(sec('OFFER', K.kv('RATE', num(p.rate_amount) == null ? '—' : p.rate_denom === 'ualpha' ? K.alphaWord(p.rate_amount) + ' / KW / BLOCK' : K.num(p.rate_amount) + ' ' + K.up(p.denom_label || p.rate_denom || '')), K.kv('POWER', K.up([p.capacity_min_text, p.capacity_max_text].filter(said).join(' – ') || '—')),
          K.kv('FOR', K.up([p.duration_min_text, p.duration_max_text].filter(said).join(' – ') || '—')), said(c.policy) ? K.kv('ACCESS', K.up(c.policy)) : null));
        acts.push(['OPEN IN THE MARKET', '#energy/market/' + encodeURIComponent(id)]);
      } else if (kind === 'reactor') {
        const pw = num(e.power) != null ? e.power : grid.power;
        a.push(sec('POWER', K.tight(K.add(K.D(''), [num(pw) == null ? '—' : K.watts(pw)]))));
        if (isId(e.guildId, '0')) b.push(sec('GUILD', K.tight(to(e.guildId, (guilds && guilds.get(e.guildId)) || e.guildId), K.sp(), K.L(e.guildId, 'hint'))));
        acts.push(['POWER', '#energy/power']);
      } else if (kind === 'agreement') {
        const end = num(e.endBlock), left = end != null && rec.height ? end - rec.height : null;
        a.push(sec('POWER', K.tight(K.add(K.D(''), [num(e.capacity) == null ? '—' : K.watts(e.capacity)])), isId(e.providerId, '10') ? K.kv('PROVIDER', to(e.providerId, e.providerId)) : null));
        b.push(sec('ENDS', K.kv('AT BLOCK', end == null ? '—' : int(end)), left != null ? K.kv('BLOCKS LEFT', left > 0 ? K.num(left) : 'ENDED', left > 0 ? null : 'warning') : null));
        acts.push(['OFFERS', '#energy/offers']);
      } else if (kind === 'allocation') {
        a.push(sec('POWER', K.tight(K.add(K.D(''), [num(grid.power) == null ? '—' : K.watts(grid.power)]))));
        const ends = [['FROM', e.sourceObjectId], ['TO', e.destinationId]].filter(x => kindOf(x[1]));
        if (ends.length) b.push(sec('CARRIES', ...ends.map(([label, v]) => K.kv(label, to(v, v)))));
        acts.push(['ALLOCATIONS', '#energy/allocations']);
      } else if (c) {
        const rows = (Array.isArray(c.rows) ? c.rows.slice(0, 6) : []).filter(r => r && said(r.label));
        if (rows.length) a.push(sec(WORD, ...rows.map(r => K.kv(K.up(r.label), K.up(r.value)))));
      }
      if (ownerId) { d.push(sec('OWNER', K.tight(face(hidden() ? null : o && o.pfp_attrs, 20), to(ownerId, ownerName), K.sp(), ...K.personDoors(ownerId, null, ownerName)))); acts.push(['OWNER ' + K.up(ownerName), path(ownerId)]); }
      header(ui, { mark: mark(null), name: title, kind: hbadge(WORD), state: [K.L(id, 'hint'), ownerId ? K.L('· OWNER', 'hint') : null, ownerId ? to(ownerId, ownerName) : null, yours ? K.B('YOURS', 'solid') : null, ...badges],
        doors: [door('phone', 'Messages', () => message(id, ownerId))] });
      const columns = [a, b, d].filter(x => x.length);
      K.put(ui.body, columns.length ? cols('repeat(' + columns.length + ', minmax(0, 1fr))', ...columns) : K.empty('NO READINGS'));
      ui.acts(acts);
    }, ui.hero);
  }

  /* The pages this file supplies. An area that registered its own kind first (Guild's guild page, Energy's
     substation) keeps it; '*' answers for any kind nobody registered. */
  const Obj = window.Obj;
  if (Obj) {
    for (const prefix of ['1', '2', '5', '9']) Obj.register(prefix, { tabs: prefix === '1' ? PLAYER_TABS : prefix === '2' ? PLANET_TABS : null, render });
    if (!Obj.has('0')) Obj.register('0', { render });
    if (!Obj.has('*')) Obj.register('*', { render });
  }
  window.Dossier = { render, kindOf, PLAYER_TABS, PLANET_TABS,
    /* The page's own pieces, for objects.js. */
    kit: { sec, cols, ruled, reading, big, emblem, hbadge, header, door, face, to, path, hrefOf, int, num, said, isId, kindOf, why, named, hidden, el, entityOf, relation, planetState, commandShip, mapStrip,
      powerOf, guildNames, ownPlace, toMap, message, sendTo, STANCE, AMBITS, LIVE, ART, MARK, dayWord, histWords, blockSeconds, times, pair, moveFleet: (ui, s, f, me) => moveFleet(ui, s, f, me) } };
})();
