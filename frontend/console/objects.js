/* Structs Desktop — the object pages' acts and the kinds dossier.js hands over: a struct's page, a fleet's page, a
 * planet's three tabs, a player's POWER · GUILD · ORDERS · IDENTITY tabs, and the ONE raid ticket.
 *
 * Every act signs IN PLACE through Shell.ticket over the page it was pressed on; none leads to another room. A struct
 * act's charge and refusal come from the chain-rules mirror (mcp_ticket_preview) before anything is signed, and the
 * signed act goes through the map's own door (mcp_struct_act), the struct's owner signing.
 *
 * window.ObjPages = { struct(ui), fleet(ui), planet(ui), playerTab(ui, tab, HEAD), raidTicket(ui, planetId), heldGuilds(),
 *                     renameTicket(ui, player), addPowerTicket(ui, playerId) }
 * `ui` is dossier.js's page handle (part, when, acts, R, body, hero, tabs, ctx); its pieces are window.Dossier.kit.
 *
 * Names, planet names and everything else a stranger wrote only ever reach the page through textContent.
 */
(function () {
  'use strict';
  const K = window.Kit, S = window.ConsoleServices, Shell = window.Shell;
  const D = () => window.Dossier.kit;
  const invoke = (command, args) => {
    const core = window.__TAURI__ && window.__TAURI__.core;
    return core ? core.invoke(command, args || {}) : Promise.reject(new Error('Desktop connection unavailable.'));
  };
  const num = v => { const n = Number(v); return v == null || v === '' || typeof v === 'boolean' || !Number.isFinite(n) ? null : n; };
  const int = v => (num(v) == null ? '—' : Math.round(num(v)).toLocaleString('en-US'));
  const said = v => (typeof v === 'string' && v.trim() ? v.trim() : '');
  const isId = (id, prefix) => typeof id === 'string' && new RegExp('^' + prefix + '-\\d{1,9}$').test(id);
  const AMBITS = ['space', 'air', 'land', 'water'];
  /* Ambit bitmasks, as the chain keeps them (spectator.rs): Water 2, Land 4, Air 8, Space 16. */
  const MASK = { water: 2, land: 4, air: 8, space: 16 };
  const ambitsOf = mask => AMBITS.filter(a => (Number(mask) || 0) & MASK[a]);
  const LIVE = ['initiated', 'ongoing', 'shieldsVulnerable'];
  /* The first line of what the backend said it did. */
  const told = (r, fallback) => { const t = typeof r === 'string' ? r : r && (r.message || r.summary || r.words || (r.result && r.result.words)); return t && String(t).trim() ? String(t).split('\n')[0].slice(0, 90) : fallback; };
  const roster = () => S.rosterNow().then(r => (r && Array.isArray(r.rows) ? r.rows : []));
  const mineOf = rows => new Set(rows.filter(r => r && isId(r.player_id, '1')).map(r => r.player_id));
  const typeOf = (snap, u) => ((snap && snap.struct_types) || {})[String(u && u.type_id)] || {};
  const typeName = (snap, u) => (u && (u.type_name || typeOf(snap, u).class_name || typeOf(snap, u).type_name)) || '';
  const sname = (snap, u) => K.structName(typeName(snap, u)) === '—' ? (u && u.id) || '—' : K.structName(typeName(snap, u));
  const stateOf = u => (!u ? '' : u.destroyed ? 'DESTROYED' : !u.built ? 'BUILDING' : u.hidden ? 'HIDDEN' : u.online ? 'ONLINE' : 'OFFLINE');
  const stateTone = w => (w === 'DESTROYED' ? 'destructive' : w === 'OFFLINE' || w === 'BUILDING' ? 'warning' : null);
  const charged = c => num(c && c.need);
  /* A struct's owner's charge, as the planet's reading carries it for each side (and for you). */
  function chargeOf(snap, owner, me) {
    if (!snap) return null;
    if (owner && owner === snap.owner && num(snap.owner_charge) != null) return num(snap.owner_charge);
    if (owner && owner === snap.raider_id && num(snap.raider_charge) != null) return num(snap.raider_charge);
    if (owner && me && owner === me && num(snap.viewer_charge) != null) return num(snap.viewer_charge);
    return null;
  }
  const radioRow = (name, options, value, change) => { const c = K.col(...K.radios(name, options, value, change)); c.classList.add('ob-pick'); return c; };
  /* F9: a ticket value the ticket repaints as its picks change. */
  const slotL = () => { const n = K.el('span'); n.set = (text, tone) => { n.replaceChildren(K.L(K.up(String(text == null ? '\u2014' : text)), tone || null)); return n; }; return n; };
  /* The snapshot's struct-type draws are WATTS (spectator.rs divides the chain's milliwatts); K.watts takes milliwatts. */
  /* A weapon's ambit mask as the chain reads it (CanTargetAmbit): a LOCAL gun (bit 32) reaches where its struct stands. */
  const localMask = (mask, ambit) => ((Number(mask) || 0) & 32 ? (Number(mask) || 0) | (MASK[ambit] || 0) : Number(mask) || 0);
  const drawW = t => (num(t && t.build_draw) == null ? null : num(t.build_draw) * 1000);
  /* The draw a built struct holds while online (PassiveDraw), from the Behaviours catalogue (profile.rs catalog: mW). */
  const passiveOf = (cat, name) => { const c = (cat || []).find(x => x && String(x.name || '').toLowerCase() === String(name || '').toLowerCase()); return c && num(c.draw) != null ? num(c.draw) : null; };
  /* Who a guard counters (CanCounterTargetAmbit): attackers in an ambit its primary or secondary reaches, a local gun its own;
     with a counter value for it. */
  const counterAmbits = (t, ambit) => (num(t && t.counter_attack) || num(t && t.counter_attack_same_ambit) ? ambitsOf(localMask((num(t.primary_weapon_ambits) || 0) | (num(t.secondary_weapon_ambits) || 0), ambit)) : []);
  const pct = x => (num(x) == null ? '\u2014' : Math.round(num(x) * 100) + '%');
  /* An act's button carries its whole plan: its charge after its verb (GUARD · 1, FIRE · 3 OR 5); an act that costs
     none, or whose cost is not read, is its verb alone. */
  const withCharge = (label, ...ns) => { const l = [...new Set(ns.map(num).filter(n => n != null && n > 0))]; return l.length ? label + ' \u00b7 ' + l.join(' OR ') : label; };
  /* Ticket text whose ids (GANNET-012, 5-2219, 9-2917) never break across lines: each id in a span of its own that
     does not wrap; the words between them wrap as they must. */
  const ID_RE = /\b(?:\d{1,2}-\d{1,9}|[A-Z][A-Z]+-\d{2,9})\b/g;
  function keepIds(text, tone) {
    const out = K.L('', tone || null), t = String(text == null ? '' : text);
    let at = 0;
    for (const m of t.matchAll(ID_RE)) {
      if (m.index > at) out.append(document.createTextNode(t.slice(at, m.index)));
      const s = K.el('span', 'ds-id'); s.textContent = m[0]; out.append(s); at = m.index + m[0].length;
    }
    if (at < t.length) out.append(document.createTextNode(t.slice(at)));
    return out;
  }
  /* A struct's weapons, as the chain names them: primary and, when it has one, secondary. */
  const NO_WEAPON = w => !said(w) || w === 'noActiveWeaponry';
  const weaponWords = w => K.up(String(w || '').replace(/([a-z])([A-Z])/g, '$1 $2'));
  function weaponsOf(t) {
    const out = [];
    if (!NO_WEAPON(t && t.primary_weapon)) out.push({ key: 'primary', name: said(t.primary_weapon_label) || weaponWords(t.primary_weapon), damage: num(t.primary_weapon_damage), shots: num(t.primary_weapon_shots) || 1, charge: num(t.primary_weapon_charge), ambits: num(t.primary_weapon_ambits) });
    if (!NO_WEAPON(t && t.secondary_weapon)) out.push({ key: 'secondary', name: said(t.secondary_weapon_label) || weaponWords(t.secondary_weapon), damage: num(t.secondary_weapon_damage), shots: num(t.secondary_weapon_shots) || 1, charge: num(t.secondary_weapon_charge), ambits: num(t.secondary_weapon_ambits) });
    return out;
  }

  /* ── A2: recorded series (charts.rs through terminal_chart_series) ──────────
     A slot nothing was recorded in is null, never 0; a series that could not be read is null as a whole. */
  const DAY_S = 86400;
  async function recorded(reqs, windowS) {
    const r = await S.chartSeries(reqs, windowS);
    return reqs.map((q, i) => { const x = ((r && r.series) || [])[i]; return x && !x.error && Array.isArray(x.values) ? x.values.map(v => (typeof v === 'number' && Number.isFinite(v) ? v : null)) : null; });
  }
  const firstAt = v => (v || []).findIndex(x => x != null);
  const lastAt = v => { for (let i = (v || []).length - 1; i >= 0; i--) if (v[i] != null) return i; return -1; };
  const peakOf = v => { const s = (v || []).filter(x => x != null); return s.length ? Math.max(...s) : null; };
  /* Two series summed slot by slot (a player's own load and their structs' load). */
  const sumOf = (a, b) => (!a && !b ? null : (a || b).map((_, i) => (a && a[i] != null) || (b && b[i] != null) ? ((a && a[i]) || 0) + ((b && b[i]) || 0) : null));
  /* A chart in a box: the line, or what stands for it; the readings under it. */
  function chartSec(title, values, rows, color) {
    const line = values ? K.series(values, { h: 28, color, label: title }) : null;
    const s = D().sec(title, line || K.empty(values ? 'NOT RECORDED' : 'NOT READ'), ...(rows || []).filter(Boolean));
    s.dataset.chart = title.split(' · ')[0];
    return s;
  }
  /* A count a day over the last `days` days, from rows that carry a date (2026-12-12); today last. */
  function perDay(dates, days) {
    const out = Array(days).fill(0), today = Math.floor(Date.now() / 864e5);
    for (const d of dates) { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d || '')); if (!m) continue; const at = Math.floor(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 864e5), i = days - 1 - (today - at); if (i >= 0 && i < days) out[i]++; }
    return out;
  }
  /* A span of seconds in the page's words: 40 S, 12 MIN, 3 H, 9 D. */
  const spanWords = sec => (sec == null ? '—' : sec < 90 ? Math.round(sec) + ' S' : sec < 5400 ? Math.round(sec / 60) + ' MIN' : sec < 172800 ? Math.round(sec / 3600) + ' H' : Math.round(sec / 86400) + ' D');

  /* ── A struct act through its ticket ─────────────────────────────────────
     o: {title, rows, verb, tone, act, args, player, charge (the type's figure, drawn when the mirror has none), after}.
     The mirror's preview is read first: its charge on the CHARGE row, its refusal in its own words (nothing to press). */
  async function structAct(ui, o) {
    /* (args may be a function: a ticket whose picker changes them reads them again when it signs.) */
    const argsNow = () => Object.assign({ player: o.player }, typeof o.args === 'function' ? o.args() : o.args || {});
    let pv = null;
    try { pv = await S.previewTransfer(o.act, argsNow()); } catch (e) { pv = null; }
    if (ui && !ui.alive()) return false;
    const rows = (o.rows || []).filter(Boolean).slice();
    const c = pv && pv.charge, need = charged(c) != null ? charged(c) : num(o.charge);
    rows.push(['CHARGE', need ? need + ' · HAVE ' + (num(c && c.has) == null ? '—' : int(c.has)) + ' · EMPTIES' : need === 0 ? 'NONE' : '—', c && num(c.has) != null && need && num(c.has) < need ? 'warning' : null]);
    for (const e of ((pv && pv.effect) || []).slice(0, 4)) if (e && said(e.label) && typeof e.value === 'string') rows.push([K.up(e.label), K.up(e.value)]);
    if (pv && pv.refusal) return Shell.ticket({ title: o.title, rows, w: o.w || 360, refused: String(pv.refusal.words || pv.refusal) });
    const ok = await Shell.ticket({
      title: o.title, rows, verb: o.verb, tone: o.tone, note: o.note, w: o.w || 360, cancel: o.cancel, lead: o.lead,
      sign: async () => {
        const args = argsNow();
        const r = o.sign ? await o.sign(args) : await invoke('mcp_struct_act', { player: o.player, action: o.act, args, exactPlayer: true });
        return { message: told(r, 'SENT') };
      },
    });
    if (ok && ui && ui.alive()) { (o.drop || []).forEach(k => ui.R.drop(k)); ui.reload(); }
    return ok;
  }

  /* An act that R's round adds a signer for (StructTrash, StructDeactivateBatch, PlanetUpdateName, PlayerUpdateName,
     PlayerUpdatePfp, PermissionSetOnObject): the command it reports in R_api.md. Until the app answers it, the act is
     drawn shut: NOT YET SIGNABLE. */
  const NOT_YET = 'NOT YET SIGNABLE';
  const signable = key => !!(window.ObjPages && window.ObjPages.signers && window.ObjPages.signers[key]);
  /* R's signers (chain_acts.rs): one preview (rows, problems, review_key), one sign of exactly what was reviewed. */
  const chainPreview = (act, args) => (S.chainActPreview ? S.chainActPreview(act, args) : invoke('mcp_chain_act_preview', { act, args }));
  const chainSign = (act, args, reviewed) => (S.chainActSign ? S.chainActSign(act, args, reviewed) : invoke('mcp_chain_act_sign', { act, args, reviewed }));
  const problemOf = p => K.up(String(((p && p.problems) || [])[0] || 'Not possible.'));
  /* o: {act, args (object or function), title, verb, tone, rows, field: {label, node}, drop}. With a field the preview is
     read as it is typed; the verb signs exactly the last preview that had no problem. */
  async function chainTicket(ui, o) {
    const argsNow = () => (typeof o.args === 'function' ? o.args() : o.args || {});
    let pv = null, turn = 0;
    const lines = K.col();
    const paint = p => {
      const out = [];
      for (const r of ((p && p.rows) || []).slice(0, 6)) if (Array.isArray(r) && r[0] != null) out.push(K.kv(K.up(r[0]), K.up(r[1] == null ? '\u2014' : r[1]), r[2] || null));
      for (const x of (p && p.problems) || []) out.push(K.alert(K.up(x)));
      lines.replaceChildren(...out);
    };
    const read = async () => {
      const mine = ++turn;
      let p = null;
      try { p = await chainPreview(o.act, argsNow()); } catch (e) { p = { ok: false, problems: [String((e && e.message) || e)] }; }
      if (mine !== turn || (ui && !ui.alive())) return null;
      pv = p; paint(p);
      return p;
    };
    if (!o.field) {
      const p = await read();
      if (!p || (ui && !ui.alive())) return false;
      /* (o.skip: the preview's rows the ticket already says in the page's own words.) */
      const rows = (o.rows || []).filter(Boolean).concat(((p.rows || []).filter(r => Array.isArray(r) && r[0] != null && !(o.skip || []).includes(String(r[0]).toUpperCase()))).map(r => [r[0], r[1] == null ? '\u2014' : String(r[1]), r[2] || null]));
      if (!p.ok) return Shell.ticket({ title: o.title, rows, refused: problemOf(p) });
      const ok = await Shell.ticket({ title: o.title, rows, verb: o.verb, tone: o.tone, note: (p.warnings || [])[0] || null,
        sign: async () => { const r = await chainSign(o.act, argsNow(), p.review_key); if (r && r.ok === false) throw Error(r.error || problemOf(r)); return { message: o.done || 'SIGNED' }; } });
      if (ok && o.after) o.after();
      if (ok && ui && ui.alive()) { (o.drop || []).forEach(k => ui.R.drop(k)); ui.reload(); }
      return ok;
    }
    o.field.onChange(() => read());
    const ok = await Shell.ticket({
      title: o.title, verb: o.verb, tone: o.tone, w: 320,
      rows: (o.rows || []).filter(Boolean).concat([[o.field.label, o.field.node], ['THEN', lines]]),
      sign: async () => {
        const p = pv && pv.ok ? pv : await read();
        if (!p || !p.ok) throw Error(problemOf(p));
        const r = await chainSign(o.act, argsNow(), p.review_key);
        if (r && r.ok === false) throw Error(r.error || problemOf(r));
        return { message: o.done || 'SIGNED' };
      },
    });
    if (ok && o.after) o.after();
    if (ok && ui && ui.alive()) { (o.drop || []).forEach(k => ui.R.drop(k)); ui.reload(); }
    return ok;
  }
  /* A text field for a ticket: {label, node, value(), onChange(fn)} (a pause in typing reads the preview). */
  function field(label, placeholder, start) {
    let fn = null, t = null, v = String(start || '');
    const node = K.input(label, placeholder, v, x => { v = String(x || '').trim(); clearTimeout(t); t = setTimeout(() => { if (fn) fn(v); }, 250); });
    return { label: K.up(label), node, value: () => v, onChange(f) { fn = f; } };
  }

  /* ── A struct's page ─────────────────────────────────────────────────── */
  function struct(ui) {
    const k = D(), id = ui.id, R = ui.R;
    R.def('card', async () => { const c = await S.objectSummaries([id]); return ((c && c.refs) || []).find(x => x && x.id === id) || null; });
    R.def('me', () => S.accountContext());
    R.def('roster', roster);
    /* Where it stands: the planet, or the planet its fleet is at, read as the map reads it. */
    R.def('where', async () => {
      const c = await R.get('card').catch(() => null);
      let at = c && (isId(c.planet_id, '2') || isId(c.planet_id, '9')) ? c.planet_id : '';
      if (!at) { const rec = await R.get('chain').catch(() => null), b = rec && rec.record && (rec.record.Struct || rec.record.struct); at = b && (isId(b.locationId, '2') || isId(b.locationId, '9')) ? b.locationId : ''; }
      if (!at) throw Error('Where it stands is not read.');
      const st = isId(at, '9') ? await S.fleetState(at) : await S.raidState(at), snap = st && st.snapshot;
      if (!snap) throw Error((st && st.reason) || 'Its place could not be read.');
      const u = (snap.structs || []).find(x => x && x.id === id) || null;
      return { at, snap, u, t: u ? typeOf(snap, u) : {} };
    });
    R.def('cat', async () => { const r = await S.profiles(); return Array.isArray(r && r.catalog) ? r.catalog : []; });
    const HEAD = ['card?', 'where?', 'me?', 'roster?', 'chain?'];
    const facts = (c, w, me, rows) => {
      const u = w && w.u, snap = w && w.snap, t = (w && w.t) || {};
      const o = c && (c.owner_ref || (c.owner && typeof c.owner === 'object' ? c.owner : null));
      const owner = (u && isId(u.owner, '1') && u.owner) || (o && isId(o.id, '1') && o.id) || (c && isId(c.owner, '1') && c.owner) || '';
      const mine = !!owner && mineOf(rows || []).has(owner);
      const ownerName = owner ? k.named(said(o && o.name) || (snap && owner === snap.owner ? said(snap.owner_name) : snap && owner === snap.raider_id ? said(snap.raider_name) : ''), owner, mine) || owner : '';
      const st = u ? stateOf(u) : c ? (c.destroyed ? 'DESTROYED' : !c.built ? 'BUILDING' : c.online ? 'ONLINE' : 'OFFLINE') : '';
      const name = u ? sname(snap, u) : K.structName(c && c.type_name);
      const ambit = (u && u.ambit) || (c && c.ambit) || '';
      const fleetSide = (u && u.category === 'fleet') || (c && isId(c.planet_id, '9'));
      return { u, snap, t, owner, ownerName, mine, st, name: name === '—' ? 'STRUCT ' + id : name, ambit, fleetSide, me: me && me.player_id, place: snap && snap.planet_id };
    };
    ui.part('READING ' + id, HEAD, (c, w, me, rows, rec) => {
      if (!c && !(w && w.u)) {
        if (!rec || !rec.absent) throw Error((rec && rec.error) || 'Struct reading unavailable.'); k.header(ui, { mark: k.emblem('deploy'), name: 'STRUCT ' + id, kind: k.hbadge('STRUCT'), state: [K.L(id, 'hint'), K.B('NOT ON THE CHAIN', 'warning')] }); ui.body.replaceChildren(); return; }
      const f = facts(c, w, me, rows);
      const art = window.ConsoleAwards ? (() => { const s = K.el('span', 'pp sx-icon sx-dossier-mark'); s.style.width = s.style.height = k.MARK + 'px'; s.append(window.ConsoleAwards.art(window.ConsoleAwards.artSlug(typeName(f.snap, f.u) || (c && c.type_name)), 32)); return s; })() : k.emblem('deploy');
      const home = f.place && f.u && f.u.side === 'defender';
      k.header(ui, {
        mark: art, name: f.name, short: f.name, kind: k.hbadge('STRUCT' + (f.st ? ' · ' + f.st : ''), stateTone(f.st) || 'solid'),
        state: [K.L(id, 'hint'), f.owner ? [K.L('·', 'hint'), k.to(f.owner, f.ownerName + (f.fleetSide ? '\'S FLEET' : '\'S PLANET'))] : null,
          f.place ? [K.L(home ? '· HOME AT' : '· AT', 'hint'), K.place(f.place, null, { link: k.path(f.place), says: 'Open ', tone: home ? null : 'warning' })] : null,
          f.ambit ? K.L('· ' + K.up(f.ambit), 'hint') : null, f.u && num(f.u.slot) != null && f.u.slot >= 0 && !f.u.is_command ? K.L('· SLOT ' + (f.u.slot + 1), 'hint') : null, f.mine ? K.B('YOURS', 'solid') : null],
        doors: [f.place ? k.door('planet', 'Map of ' + K.placeText(f.place), () => Shell.map(f.place, id)) : null],
      });
      structActs(ui, f);
    }, ui.hero);
    ui.body.append(ui.part('READING', HEAD.concat(['cat?']), (c, w, me, rows, rec, cat) => {
      const f = facts(c, w, me, rows), u = f.u, t = f.t, snap = f.snap;
      if (!u) return k.cols('repeat(2, minmax(0, 1fr))', [k.sec('STRUCT', K.kv('AMBIT', K.up(f.ambit || '—')), K.kv('HEALTH', c && num(c.health) != null ? int(c.health) : '—'), K.kv('STATE', f.st || '—', stateTone(f.st)))], [k.sec('WHERE', K.empty(w ? 'NOT ON ITS PLACE' : 'PLACE NOT READ'))]);
      const hp = num(u.health), max = num(u.max_health) || num(t.max_health);
      const health = k.big('HEALTH', hp == null ? '—' : int(hp) + (max ? ' OF ' + int(max) : ''), hp != null && max && hp < max ? (hp * 3 <= max ? 'destructive' : 'warning') : null, max && hp != null ? K.health(hp, max, { width: 40 }) : null);
      const charge = chargeOf(snap, f.owner, f.me);
      const power = k.sec('POWER', K.kv(u.built ? 'POWER' : 'BUILDING', u.built ? (u.online ? 'ON' : 'OFF') : 'YES', u.online ? 'primary' : 'warning'),
        K.kv(u.built ? 'DRAWS' : 'DRAWS ONCE BUILT', passiveOf(cat, typeName(snap, u)) == null ? '—' : K.watts(passiveOf(cat, typeName(snap, u)))), K.kv('CHARGE', charge == null ? '—' : int(charge)));
      const where = k.sec('WHERE', K.kv('AMBIT', K.up(u.ambit || '—')), K.kv(u.is_command ? 'SLOT' : 'SLOT', u.is_command ? 'COMMAND' : num(u.slot) != null && u.slot >= 0 ? String(u.slot + 1) : '—'),
        K.kv('ON', u.category === 'fleet' ? (f.mine ? 'YOUR FLEET' : 'A FLEET') : 'THE PLANET'));
      /* Who it guards, and who guards it: a guard BLOCKS a shot only in the ambit of what it guards; it COUNTERS when it has a counter-attack. */
      const all = (snap.structs || []).filter(x => x && !x.destroyed);
      const guarded = u.protects ? all.find(x => x.id === u.protects) : null;
      const guards = all.filter(x => x.protects === id);
      const guardWords = g => (g.ambit === u.ambit ? 'BLOCKS' : num(typeOf(snap, g).counter_attack) ? 'COUNTERS' : '—');
      const guardBox = k.sec('GUARDS',
        K.kv('IT GUARDS', guarded ? k.to(guarded.id, sname(snap, guarded)) : 'NOTHING'),
        guarded ? K.kv('BLOCKS', guarded.ambit === u.ambit ? 'YES' : 'NO · NOT IN ' + K.up(guarded.ambit || ''), guarded.ambit === u.ambit ? 'primary' : 'hint') : null,
        guarded && counterAmbits(t, u.ambit).length ? K.kv('COUNTERS', 'SHOTS FROM ' + K.up(counterAmbits(t, u.ambit).join(' · '))) : null,
        k.ruled(K.tight(K.L('GUARDED BY', 'hint'), K.sp(), guards.length ? null : K.L('NOTHING'))),
        ...guards.slice(0, 4).map(g => K.tight(k.to(g.id, sname(snap, g)), K.sp(), K.L(guardWords(g), guardWords(g) === 'BLOCKS' ? 'primary' : 'hint'))));
      /* A3: each weapon the hull carries — its damage, what it reaches (a local gun: where it stands), and what is in reach now. */
      const ws = weaponsOf(t);
      const reachOf = wp => ambitsOf(localMask(wp.ambits, u.ambit));
      const stealth = k.sec('STEALTH', K.kv('STEALTH', t.stealth_systems ? (u.hidden ? 'ON' : 'OFF') : 'NONE', u.hidden ? 'primary' : null), u.hidden ? K.kv('FIRING', 'REVEALS IT', 'warning') : null);
      /* What changed leads, under the heading: a rival raiding the planet this struct of yours defends. (Each act's
         charge is on its button; there is no card of charges.) */
      const raider = isId(snap.raider_id, '1') ? snap.raider_id : '';
      const raided = f.mine && snap.owner === f.owner && !!raider && raider !== f.owner && LIVE.includes(said(snap.raid_status));
      const alert = raided ? (() => {
        const rn = k.named(said(snap.raider_name), raider) || raider, a = K.alert(K.up(rn + ' IS RAIDING ' + K.placeText(f.place)), 'destructive');
        const r = K.row(a, K.sp(), K.link('WATCH', () => Shell.map(f.place, id))); r.dataset.alert = 'raid'; return r;
      })() : null;
      /* A3: each weapon the hull carries — its damage, what it reaches (a local gun: where it stands), and what is in
         reach now. Two weapons are one table under the readings (slot, weapon, shots, charge, reach, in reach), so the
         page keeps its foot. */
      const inR = wp => inReach(snap, u, t, wp.key).length;
      if (ws.length > 1) {
        const tbl = K.table([['SLOT', 16], ['WEAPON', 30], ['SHOTS', 12], ['CHARGE', 10], ['REACHES', 20], ['IN REACH', 12]], ws.map(wp => [wp.key === 'primary' ? 'PRIMARY' : 'SECONDARY', K.up(wp.name),
          int(wp.shots) + ' × ' + int(wp.damage), num(wp.charge) == null ? '—' : int(wp.charge), reachOf(wp).length ? K.up(reachOf(wp).join(' · ')) : '—', K.L(inR(wp) ? int(inR(wp)) : 'NOTHING', inR(wp) ? 'primary' : 'hint')]), { label: 'Weapons of ' + f.name });
        const wsec = k.sec('WEAPONS · ' + ws.length, tbl); wsec.dataset.sec = 'WEAPONS';
        return [alert, k.cols('minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1fr)', [health, power, where], [guardBox], [stealth]), wsec];
      }
      const weaponBox = ws.length ? k.sec('WEAPON', ...ws.flatMap(wp => [K.kv('NAME', K.up(wp.name)),
        K.kv('DAMAGE', int(wp.damage) + ' · ' + int(wp.shots) + (wp.shots === 1 ? ' SHOT' : ' SHOTS')), K.kv('REACHES', reachOf(wp).length ? K.up(reachOf(wp).join(' · ')) : '—'),
        K.kv('IN REACH', inR(wp) ? int(inR(wp)) : 'NOTHING', inR(wp) ? 'primary' : 'hint')]))
        : k.sec('WEAPON', K.empty('NONE'));
      return [alert, k.cols('minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1fr)', [health, power, where], [guardBox, stealth], [weaponBox])];
    }));
  }
  /* The enemy structs one weapon reaches now (both weapons when none is named): on the other side, built, standing, in a
     reached ambit; a hidden one only from its own ambit (CanAttack); and where the shooter stands lets it reach. */
  function inReach(snap, u, t, weapon) {
    if (!u || !snap || !t) return [];
    const ws = weaponsOf(t).filter(wp => !weapon || wp.key === weapon);
    const reach = new Set(ws.flatMap(wp => ambitsOf(localMask(wp.ambits, u.ambit))));
    if (!reach.size) return [];
    return (snap.structs || []).filter(x => x && !x.destroyed && x.built !== false && (!x.hidden || x.ambit === u.ambit) && x.side && u.side && x.side !== u.side && reach.has(x.ambit) && inLine(snap, u, x));
  }
  /* R10G: `isReachable` (struct_cache.go, v0.23.0) over the planet's reading. The planet's own structs and its owner's
     fleet on station reach only the FIRST visiting fleet; that fleet reaches the whole planet; a fleet further back
     only the fleets next to it. The first visitor is the raider the reading names, else the only visitor; with
     several and none named the reading cannot tell, and nothing is left out. */
  function inLine(snap, u, x) {
    const owner = snap.owner, visitors = [...new Set((snap.structs || []).filter(y => y && y.category === 'fleet' && y.owner !== owner).map(y => y.owner))];
    const head = (snap.raider_id && visitors.includes(snap.raider_id) ? snap.raider_id : null) || (visitors.length === 1 ? visitors[0] : null);
    if (!head) return true;
    if (u.category === 'planet' || u.owner === owner) return x.category === 'fleet' && x.owner === head;
    if (u.owner === head) return true;
    return x.category === 'fleet' && x.owner !== owner;
  }
  function structActs(ui, f) {
    const u = f.u, t = f.t, id = ui.id, snap = f.snap;
    if (!f.mine || !u || u.destroyed) return ui.acts([f.place ? ['WATCH', () => Shell.map(f.place, id)] : null]);
    const who = f.name + ' ' + id, drop = ['where', 'card'];
    const base = { player: f.owner, drop };
    if (!u.built) {
      /* One CANCEL only: the commit. The row says what STOPS and the dismiss KEEP BUILDING. */
      return ui.acts([['CANCEL BUILD', () => structAct(ui, Object.assign({}, base, { title: 'CANCEL THE BUILD', act: 'build_cancel', args: { struct_id: id }, verb: 'CANCEL BUILD', tone: 'destructive', charge: 0, cancel: 'KEEP BUILDING',
        rows: [['STOPS', keepIds(K.up(who), 'destructive')], ['FREES', K.up(u.ambit || '') + ' SLOT ' + (num(u.slot) != null ? u.slot + 1 : '—')], ['THE PROOF', 'STOPS · ITS WORK IS LOST', 'warning']] }))]]);
    }
    const weapon = weaponsOf(t).length > 0;
    const targets = inReach(snap, u, t);
    const acts = [];
    if (u.category === 'fleet') {
      acts.push(u.protects ? [withCharge('STOP GUARDING', t.defend_change_charge), () => structAct(ui, Object.assign({}, base, { title: 'STOP GUARDING', act: 'defense_clear', args: { defender_id: id }, verb: 'STOP GUARDING', tone: 'destructive', charge: t.defend_change_charge,
        rows: [['STRUCT', who], ['GUARDS NOW', sname(snap, (snap.structs || []).find(x => x.id === u.protects) || { id: u.protects }) + ' ' + u.protects]] }))]
        : [withCharge('GUARD', t.defend_change_charge), () => guardTicket(ui, f, base)]);
    }
    if (t.movable) acts.push([withCharge('MOVE', t.move_charge), () => moveTicket(ui, f, base)]);
    /* POWER ON / OFF: what it holds while online is its PassiveDraw (struct_cache.go), not what it drew while building. */
    const passive = async () => passiveOf(await ui.R.get('cat').catch(() => []), typeName(snap, u));
    acts.push(u.online ? ['POWER OFF', async () => { const d = await passive(); if (!ui.alive()) return false; return structAct(ui, Object.assign({}, base, { title: 'POWER OFF', act: 'deactivate', args: { struct_id: id }, verb: 'POWER OFF', tone: 'destructive', charge: 0,
      rows: [['STRUCT', who], ['NOW', 'ONLINE'], ['AFTER', 'OFFLINE', 'warning'], ['FREES', d == null ? '—' : K.watts(d)]] })); }]
      : [withCharge('POWER ON', t.activate_charge), async () => { const d = await passive(); if (!ui.alive()) return false; return structAct(ui, Object.assign({}, base, { title: 'POWER ON', act: 'activate', args: { struct_id: id }, verb: 'POWER ON',
        rows: [['STRUCT', who], ['NOW', 'OFFLINE'], ['AFTER', 'ONLINE', 'primary'], ['DRAWS', d == null ? '—' : K.watts(d)]] })); }]);
    if (t.stealth_systems) acts.push(u.hidden ? [withCharge('REVEAL', t.stealth_activate_charge), () => structAct(ui, Object.assign({}, base, { title: 'REVEAL', act: 'stealth_deactivate', args: { struct_id: id }, verb: 'REVEAL', charge: t.stealth_activate_charge, rows: [['STRUCT', who], ['STEALTH', 'ON → OFF', 'warning']] }))]
      : [withCharge('STEALTH ON', t.stealth_activate_charge), () => structAct(ui, Object.assign({}, base, { title: 'STEALTH ON', act: 'stealth_activate', args: { struct_id: id }, verb: 'STEALTH ON', charge: t.stealth_activate_charge, rows: [['STRUCT', who], ['STEALTH', 'OFF → ON', 'primary']] }))]);
    const shot = !u.online ? 'POWERED OFF' : !targets.length ? 'NOTHING IN REACH' : '';
    if (weapon) acts.push([shot ? 'FIRE' : withCharge('FIRE', ...weaponsOf(t).map(wp => wp.charge)), () => fireTicket(ui, f, base), null, 'Fire ' + who, shot]);
    acts.push([withCharge('SCRAP', t.build_charge), () => scrapTicket(ui, f, base), 'destructive', 'Scrap ' + who, signable('trash') ? '' : NOT_YET]);
    ui.acts(acts);
  }
  function guardTicket(ui, f, base) {
    const u = f.u, snap = f.snap, id = ui.id, t = f.t;
    const own = (snap.structs || []).filter(x => x && x.id !== id && !x.destroyed && x.owner === f.owner);
    if (!own.length) return Shell.ticket({ title: 'GUARD', rows: [['STRUCT', f.name + ' ' + id]], refused: 'NOTHING OF YOURS HERE TO GUARD' });
    let pick = own[0].id;
    const blocks = slotL(), counters = slotL();
    const paint = () => {
      const g = own.find(x => x.id === pick);
      blocks.set(g.ambit === u.ambit ? 'YES' : 'NO · NOT IN ' + K.up(g.ambit || ''), g.ambit === u.ambit ? 'primary' : 'hint');
      counters.set(counterAmbits(t, u.ambit).length ? 'SHOTS FROM ' + K.up(counterAmbits(t, u.ambit).join(' · ')) : 'NO', counterAmbits(t, u.ambit).length ? 'primary' : 'hint');
    };
    paint();
    const list = radioRow('guard-' + id, own.slice(0, 8).map(x => [x.id, K.up(sname(snap, x) + ' ' + x.id + ' · ' + (x.ambit || ''))]), pick, v => { pick = v; paint(); });
    /* The guard is named in the title (COMMAND SHIP 5-1 GUARDS); the pick is what it PROTECTS. */
    return structAct(ui, Object.assign({}, base, { title: K.up(f.name + ' ' + id) + ' GUARDS', act: 'defend', args: () => ({ defender_id: id, protected_id: pick }), verb: 'GUARD', charge: t.defend_change_charge,
      rows: [['STANDS IN', K.up(u.ambit || '—')], ['NOW GUARDS', 'NOTHING', 'hint'], ['PROTECTS', list], ['BLOCKS', blocks], ['COUNTERS', counters]] }));
  }
  /* MOVE: another ambit it may stand in. Only a LOCAL gun (the Command Ship's) changes what it reaches; a guard blocks
     only in the ambit of what it guards, so the blocks this move ends are named (resolveBlock). */
  function moveTicket(ui, f, base) {
    const u = f.u, t = f.t, id = ui.id, snap = f.snap;
    const can = ambitsOf(t.possible_ambit).filter(a => a !== u.ambit);
    if (!can.length) return Shell.ticket({ title: 'MOVE', rows: [['STRUCT', f.name + ' ' + id]], refused: 'NO OTHER AMBIT IT CAN STAND IN' });
    let to = can[0];
    const local = weaponsOf(t).some(wp => (Number(wp.ambits) || 0) & 32);
    const all = (snap.structs || []).filter(x => x && !x.destroyed);
    const ward = u.protects ? all.find(x => x.id === u.protects) : null;
    const guards = all.filter(x => x.protects === id && x.online !== false);
    const hits = slotL(), lost = slotL();
    const paint = () => {
      hits.set(K.up(to) + ' ONLY');
      const gone = guards.filter(g => g.ambit === u.ambit && g.ambit !== to).map(g => sname(snap, g) + ' ' + g.id);
      const own = ward && ward.ambit === u.ambit && ward.ambit !== to ? ['ITS OWN ON ' + sname(snap, ward) + ' ' + ward.id] : [];
      const gain = ward && ward.ambit === to ? ['IT BLOCKS FOR ' + sname(snap, ward) + ' ' + ward.id] : [];
      lost.set(gone.concat(own).length ? gone.concat(own).join(' · ') + (gain.length ? ' · ' + gain[0] : '') : gain.length ? 'NONE · ' + gain[0] : 'NONE', gone.length || own.length ? 'warning' : null);
    };
    paint();
    const list = radioRow('move-' + id, can.map(a => [a, K.up(a)]), to, v => { to = v; paint(); });
    return structAct(ui, Object.assign({}, base, { title: 'MOVE THE ' + f.name, act: 'deploy', verb: 'MOVE', charge: t.move_charge,
      args: () => ({ struct_id: id, location_type: u.category === 'fleet' ? 'fleet' : 'planet', ambit: to, slot: 0 }),
      rows: [['FROM', K.up(u.ambit || '—')], ['TO AMBIT', list], local ? ['ITS GUN THEN HITS', hits] : null, ['BLOCKS LOST', lost], ['NEEDS', 'ITS FLEET\'S COMMAND SHIP ONLINE']] }));
  }
  /* FIRE (A1–A3): the weapon (primary or secondary), the target, and the shot as the chain resolves it (mcp_in_reach,
     attack_context.go): whether it connects, the first same-ambit guard taking the WHOLE volley and the target nothing,
     what lands after armour, the counters (by weapon reach), recoil, the planet's cannon, and what is left of the shooter.
     The charge and a refusal are the rules mirror's (mcp_ticket_preview). Signed as the struct's owner, in place. */
  async function fireTicket(ui, f, base) {
    const u = f.u, t = f.t, id = ui.id, snap = f.snap, ws = weaponsOf(t);
    const named = x => K.up((x && (K.structName(x.type_name || '') !== '—' ? K.structName(x.type_name) : x.type_name)) || '') + ' ' + ((x && x.struct_id) || '');
    let weapon = (ws.find(wp => inReach(snap, u, t, wp.key).length) || ws[0]).key, reach = null, pv = null, pick = null, turn = 0;
    const readReach = wk => (f.place ? S.inReach(f.place, id, wk).then(r => (r && Array.isArray(r.targets) ? r : { error: 'In reach unavailable.' }), e => ({ error: String((e && e.message) || e) })) : Promise.resolve({ error: 'Where it stands is not read.' }));
    const readPv = (wk, target) => S.previewTransfer('attack', { player: f.owner, attacker_id: id, target_id: target || '', weapon: wk }).catch(() => null);
    const local = wk => inReach(snap, u, t, wk).map(x => ({ struct_id: x.id, type_name: typeName(snap, x), ambit: x.ambit, health: x.health, max_health: x.max_health }));
    const targetsOf = () => (reach && !reach.error ? reach.targets : local(weapon));
    const load = async wk => { const mine = ++turn; const r = await readReach(wk); const list = r && !r.error ? r.targets : local(wk); const p = await readPv(wk, list[0] && list[0].struct_id); return mine === turn ? { r, p } : null; };
    const first = await load(weapon);
    if (!ui.alive() || !first) return false;
    reach = first.r; pv = first.p;
    const wRow = slotL(), tHold = K.el('span'), charge = slotL();
    const wp = () => ws.find(x => x.key === weapon) || ws[0];
    /* (R10G: the in-reach reading's own readiness refusal — the shooter or its owner offline — when the preview has none.) */
    const refusal = () => (pv && pv.refusal ? String(pv.refusal.words || pv.refusal) : reach && !reach.error && reach.ready === false && reach.refusal ? String(reach.refusal) : '');
    const short = x => named(x).replace(/ \S+$/, '');
    /* Each target carries its own outcome, as the chain resolves the shot: whether it lands (SURE or its chance), what
       is left after it (a same-ambit guard takes the whole volley: GUARD BLOCKS), and what hits you back (its counters
       and the planet's cannon); recoil and your own death when they come. */
    const outcome = y => {
      if (y.lands_on == null) return int(y.health) + (reach && reach.error ? ' · NOT READ' : '');
      if (y.dies_before_firing) return 'NOTHING · THE COUNTERS KILL YOU FIRST';
      const on = y.lands_on, back = (Array.isArray(y.counters) ? y.counters : []).reduce((n, c) => n + (num(c && c.damage) || 0), 0) + (num(y.cannon) || 0);
      return [num(y.hit_chance) >= 1 ? 'SURE' : pct(y.hit_chance),
        (y.blocker ? short(y.blocker) + ' BLOCKS ' + int(on.health) : int(y.health)) + ' → ' + int(y.health_after) + (y.health_after === 0 ? ' DESTROYED' : ''),
        back ? 'HITS YOU ' + back : 'NOTHING BACK', num(y.recoil) ? 'RECOIL ' + y.recoil : '', y.attacker_dies ? 'YOU DIE' : ''].filter(Boolean).join(' · ');
    };
    const paint = () => {
      const w = wp(), r = reach && !reach.error ? reach : null;
      wRow.set(w.name + ' · ' + int(w.damage) + (w.shots > 1 ? ' × ' + w.shots : '') + ' DAMAGE' + (r && r.control && r.control !== '?' ? ' · ' + K.up(r.control) : '') + (r && r.armour_piercing ? ' · PIERCES ARMOUR' : '')
        + (r && num(r.shots) > 1 && num(r.guaranteed) < num(r.shots) ? ' · ' + int(r.guaranteed) + ' OF ' + int(r.shots) + ' SURE' : ''));
      const c = pv && pv.charge, need = charged(c) != null ? charged(c) : w.charge;
      charge.set(refusal() || (need ? need + ' · HAVE ' + (num(c && c.has) == null ? '—' : int(c.has)) + ' · EMPTIES' : need === 0 ? 'NONE' : '—'), refusal() ? 'destructive' : c && num(c.has) != null && need && num(c.has) < need ? 'warning' : null);
    };
    const drawTargets = () => {
      const list = targetsOf();
      if (!list.some(y => y.struct_id === pick)) pick = list[0] ? list[0].struct_id : null;
      /* R10G: nothing in reach because of where it stands (isReachable), said as the rule. */
      const line = reach && !reach.error && Number(reach.beyond_line) > 0 ? (reach.reach_rule === 'neighbours' ? ' · ONLY THE FLEETS NEXT TO YOURS' : reach.reach_rule === 'first_visitor' ? ' · ONLY THE FIRST FLEET IN LINE' : '') : '';
      if (!list.length) { tHold.replaceChildren(K.L('NOTHING IN REACH' + line, 'hint')); return; }
      tHold.replaceChildren(radioRow('fire-' + id + '-' + weapon, list.slice(0, 8).map(y => [y.struct_id, named(y) + ' · ' + K.up(y.ambit || '') + ' · ' + outcome(y)]), pick, v => { pick = v; paint(); }));
    };
    drawTargets(); paint();
    /* The pick leads (the target is the choice); under it only the weapon, its stealth and the charge. */
    const lead = D().sec('TARGET · IN REACH', tHold); lead.dataset.sec = 'TARGET';
    const rows = [['WEAPON', ws.length > 1 ? radioRow('weapon-' + id, ws.map(x => [x.key, K.up((x.key === 'primary' ? '1 · ' : '2 · ') + x.name) + (num(x.charge) ? ' · ' + x.charge : '')]), weapon, async v => {
      weapon = v; const got = await load(v); if (!got || !ui.alive()) return; reach = got.r; pv = got.p; drawTargets(); paint(); }) : wRow]];
    if (ws.length > 1) rows.push(['IT DOES', wRow]);
    rows.push(u.hidden ? ['STEALTH', 'FIRING REVEALS IT', 'warning'] : null, reach && reach.error ? ['ODDS', 'NOT READ · ' + reach.error, 'hint'] : null, ['CHARGE', charge]);
    if (ws.length === 1 && refusal()) return Shell.ticket({ title: 'FIRE · ' + f.name, rows, lead, w: 460, refused: refusal() });
    const ok = await Shell.ticket({ title: 'FIRE · ' + f.name, rows, lead, verb: 'FIRE', tone: 'destructive', w: 460,
      sign: async () => {
        if (refusal()) throw Error(refusal());
        if (!pick) throw Error('Nothing in reach.');
        const args = { player: f.owner, attacker_id: id, target_id: pick, weapon };
        return { message: told(await invoke('mcp_struct_act', { player: f.owner, action: 'attack', args, exactPlayer: true }), 'SENT') };
      } });
    if (ok && ui.alive()) { (base.drop || []).forEach(k => ui.R.drop(k)); ui.reload(); }
    return ok;
  }
  function scrapTicket(ui, f, base) {
    const u = f.u, id = ui.id;
    return chainTicket(ui, { act: 'struct_trash', args: { struct_id: id }, title: 'SCRAP', verb: 'SCRAP', tone: 'destructive', drop: base.drop, done: 'SCRAPPED',
      rows: [['STRUCT', f.name + ' ' + id], ['FREES', u.is_command ? 'THE COMMAND SLOT' : K.up(u.ambit || '') + ' SLOT ' + (num(u.slot) != null ? u.slot + 1 : '\u2014')], ['IT IS', 'GONE FOR GOOD', 'destructive'], num(f.t.build_charge) != null ? ['CHARGE', int(f.t.build_charge) + ' \u00b7 EMPTIES'] : null] });
  }

  /* ── A fleet's page ──────────────────────────────────────────────────── */
  function fleet(ui) {
    const k = D(), id = ui.id, R = ui.R;
    R.def('card', async () => { const c = await S.objectSummaries([id]); return ((c && c.refs) || []).find(x => x && x.id === id) || null; });
    R.def('state', async () => { const st = await S.fleetState(id); return (st && st.snapshot) || null; });
    R.def('me', () => S.accountContext());
    R.def('roster', roster);
    R.def('owner', async () => { const c = await R.get('card'), o = c && (c.owner_ref || (c.owner && typeof c.owner === 'object' ? c.owner : null)); const pid = (o && isId(o.id, '1') && o.id) || (c && isId(c.owner, '1') && c.owner) || ''; return pid ? { id: pid, name: said(o && o.name), profile: await S.playerProfile(pid).catch(() => null) } : null; });
    /* On a raid: the proof race on that planet (R4 mcp_raid_race) and the planet's own log of it. */
    R.def('race', async () => { const st = await R.get('state'); return st && isId(st.planet_id, '2') && st.raiding_fleet === id && LIVE.includes(said(st.raid_status)) ? S.raidRace(st.planet_id) : null; });
    R.def('log', async () => { const st = await R.get('state'); return st && isId(st.planet_id, '2') && st.raiding_fleet === id ? S.raidLog(st.planet_id) : null; });
    const HEAD = ['card', 'state?', 'me?', 'roster?', 'owner?'];
    const facts = (c, snap, me, rows, own) => {
      const owner = own ? own.id : '', mine = !!owner && mineOf(rows || []).has(owner), p = k.entityOf(own && own.profile);
      const ownerName = owner ? k.named(own.name || said(p.name), owner, mine) || owner : '';
      const at = c && isId(said(c.location), '2') ? c.location : snap && snap.planet_id ? snap.planet_id : '';
      const home = isId(p.planetId, '2') ? p.planetId : ((rows || []).find(r => r && r.player_id === owner) || {}).planet_id || '';
      const raiding = !!snap && snap.raiding_fleet === id && LIVE.includes(said(snap.raid_status));
      const hulls = snap ? (snap.structs || []).filter(x => x && x.category === 'fleet' && x.owner === owner && !x.destroyed) : [];
      const cmd = hulls.find(x => x.is_command) || null;
      const away = c ? !!c.away : !!home && at !== home;
      return { owner, ownerName, mine, at, home, raiding, hulls, cmd, away, snap, me: me && me.player_id };
    };
    ui.part('READING ' + id, HEAD, (c, snap, me, rows, own) => {
      if (!c) { k.header(ui, { mark: k.emblem('fleet-tile'), name: 'FLEET ' + id, kind: k.hbadge('FLEET'), state: [K.L(id, 'hint'), K.B('NOT ON THE CHAIN', 'warning')] }); ui.body.replaceChildren(); return; }
      const f = facts(c, snap, me, rows, own), nm = f.owner ? f.ownerName + '\'S FLEET' : 'FLEET ' + id;
      const word = f.raiding ? 'RAIDING' : f.away ? 'AWAY' : 'HOME';
      k.header(ui, {
        /* Colour by side: a raid of yours is in the accent (teal = you), a rival's raid in the alarm tone. */
        mark: k.emblem('fleet-tile', f.raiding && !f.mine ? 'accent-destructive' : 'accent-secondary'), name: nm, short: nm, kind: k.hbadge('FLEET · ' + word, f.raiding ? (f.mine ? 'solid' : 'destructive') : f.away ? 'warning' : 'solid'),
        state: [K.L(id, 'hint'), f.at ? [K.L('· AT', 'hint'), K.place(f.at, null, { link: k.path(f.at), says: 'Open ', tone: f.away ? 'warning' : null })] : null,
          f.owner ? [K.L('·', 'hint'), k.to(f.owner, f.ownerName)] : null, f.mine ? K.B('YOURS', 'solid') : null],
        doors: [k.door('fleet-tile', 'The fleet on the map', () => Shell.map(id))],
      });
      fleetActs(ui, f);
    }, ui.hero);
    ui.body.append(ui.part('READING', HEAD.concat(['race?', 'log?']), (c, snap, me, rows, own, race, log) => {
      if (!c) return null;
      const f = facts(c, snap, me, rows, own);
      const raid = f.raiding ? k.sec('RAID', K.kv('STATE', K.up(said(snap.raid_status).replace(/([a-z])([A-Z])/g, '$1 $2')), f.mine ? 'primary' : 'destructive'),
        K.kv('ORE AT STAKE', num(snap.stored_ore) == null ? '—' : int(snap.stored_ore), 'primary'), snap.owner ? K.kv('ALL THEY STORE', k.to(snap.owner, k.named(said(snap.owner_name), snap.owner) || snap.owner)) : null) : null;
      const home = k.sec('HOME', f.home ? K.tight(K.place(f.home, null, { link: k.path(f.home), says: 'Open ' })) : K.kv('HOME', '—'),
        f.away && f.home ? K.kv('WHILE AWAY', 'OPEN', 'warning') : f.home ? K.kv('NOW', 'ON STATION') : null);
      const cmd = f.cmd;
      const cmdBox = k.sec('COMMAND SHIP', cmd ? K.tight(k.to(cmd.id, 'COMMAND SHIP ' + cmd.id), K.sp(), K.L(stateOf(cmd), stateTone(stateOf(cmd)))) : K.empty(snap ? 'NONE ABOARD' : 'NOT READ'),
        cmd && num(cmd.max_health) ? K.kv('HEALTH', int(cmd.health) + ' OF ' + int(cmd.max_health)) : null,
        cmd ? K.kv('GUARDS', int((snap.structs || []).filter(x => x && !x.destroyed && x.protects === cmd.id).length)) : null,
        f.raiding ? K.kv('RAID SLOT', 'OURS', 'primary') : null);
      const slots = /^\s*(\d+)\s*\/\s*(\d+)\s*$/.exec(String(c.structs_text || ''));
      const hulls = k.sec('HULLS · ' + f.hulls.length + (slots ? ' · SLOTS ' + slots[1] + ' OF ' + slots[2] : ''), ...(f.hulls.length ? f.hulls.slice(0, 10).map(x => {
        const r = K.tight(k.to(x.id, sname(snap, x)), K.sp(), num(x.max_health) ? K.health(x.health, x.max_health, { width: 14 }) : null, K.L(stateOf(x), stateTone(stateOf(x)) || 'hint'));
        r.dataset.struct = x.id; return r;
      }) : [K.empty(snap ? 'NO HULLS' : 'NOT READ')]));
      return k.cols('minmax(0, 1fr) minmax(0, 1fr)', [raceBox(f, race), raid, home, cmdBox], [hulls, raidLogBox(f, log)]);
    }));
  }
  /* RAID PROOF: how far the raider's proof has likely run (the raid clock against the median wait at its rate), when it
     likely lands, and how long the defenders have to answer (mcp_raid_race). An unread figure is —. */
  function raceBox(f, race) {
    if (!f.raiding || !race) return null;
    const theirs = num(race.est_seconds_at_their_rate) != null, rest = theirs ? num(race.est_seconds_at_their_rate) : num(race.est_seconds_at_our_rate);
    const ran = num(race.age_blocks) != null && num(race.secs_per_block) != null ? num(race.age_blocks) * num(race.secs_per_block) : null;
    const pct = ran != null && rest != null && ran + rest > 0 ? Math.min(99, Math.round(ran / (ran + rest) * 100)) : null;
    const s = D().big('RAID PROOF', pct == null ? '—' : pct + '%', 'primary', pct == null ? null : K.add(K.el('span', 'sx-award-bar'), [K.bar(pct)]));
    s.lastChild.append(K.kv('DONE IN', rest == null ? '—' : '~' + spanWords(rest) + (theirs ? '' : ' AT OUR RATE')), K.kv('ANSWERS FOR', num(race.answer_window_seconds) == null ? '—' : '≈ ' + spanWords(num(race.answer_window_seconds)), num(race.answer_window_seconds) != null && num(race.answer_window_seconds) < 60 ? 'warning' : null));
    s.dataset.sec = 'RAID PROOF';
    return s;
  }
  /* THE RAID: what the planet's log holds of this raid (since it armed): when it opened, the kills each way, whether
     their Command Ship fell, the last lines. */
  function raidLogBox(f, log) {
    if (!f.raiding) return null;
    const k = D(), start = num(f.snap && f.snap.block_start_raid) || 0, rows = log && Array.isArray(log.rows) ? log.rows.filter(r => r && (!start || num(r.block) == null || num(r.block) >= start)) : null;
    if (!rows) return k.sec('THE RAID', K.empty(log ? 'NOTHING HELD' : 'NOT READ'));
    const fell = rows.filter(r => r.category === 'struct_status' && /→[^→]*destroyed/.test(String(r.detail || '')) && !/destroyed[^→]*→/.test(String(r.detail || '')));
    const lost = fell.filter(r => r.actor === f.owner).length, kills = fell.filter(r => r.actor && r.actor !== f.owner).length;
    const opened = rows.filter(r => r.category === 'raid_status' || r.category === 'fleet_arrive').slice(-1)[0];
    const theirCmd = f.snap && (f.snap.structs || []).find(x => x && x.is_command && x.owner === f.snap.owner);
    /* (A struct's status flags are counted above, not said: the lines are the raid's own moves and shots.) */
    const lines = rows.filter(r => ['raid_status', 'fleet_arrive', 'fleet_depart', 'struct_attack', 'shield_change', 'block_raid_start'].includes(r.category)).slice(0, 4).map(r => { const w = K.L(''); K.places.say(w, k.histWords(String(r.detail || '')), true); w.classList.add('el'); return K.tight(K.L(said(r.time).slice(0, 5) || '—', 'hint'), w); });
    return k.sec('THE RAID', opened ? K.kv('OPENED', said(opened.time).slice(0, 5) || '—') : null, theirCmd ? K.kv('THEIR COMMAND SHIP', theirCmd.destroyed ? 'KILLED' : 'STANDS', theirCmd.destroyed ? 'primary' : null) : null,
      K.kv('KILLS', int(kills), kills ? 'primary' : null), K.kv('LOST', int(lost), lost ? 'destructive' : null), ...(lines.length ? [k.ruled(lines[0]), ...lines.slice(1)] : []),
      k.ruled(K.tight(K.link('WATCH ON THE MAP', () => Shell.map(f.at || '')))));
  }
  function fleetActs(ui, f) {
    const id = ui.id;
    const watch = ['WATCH', () => Shell.map(id)];
    if (!f.mine) return ui.acts([watch]);
    const cmdOff = !f.cmd || stateOf(f.cmd) !== 'ONLINE';
    /* While its raid runs WATCH leads: RECALL ends the raid and loses the proof, so it is never the default then. */
    const recall = ['RECALL', () => recallTicket(ui, f), f.raiding ? 'secondary' : null, 'Recall the fleet home', !f.away ? 'HOME ALREADY' : cmdOff && !f.raiding ? 'COMMAND SHIP OFFLINE' : ''];
    const move = ['MOVE', () => moveFleetTicket(ui, f), null, 'Move the fleet', cmdOff ? 'COMMAND SHIP OFFLINE' : ''];
    const build = ['BUILD', () => hullTicket(ui, Object.assign({ fleetId: id }, f)), null, 'Build a hull in the fleet', f.away ? 'FLEET AWAY' : cmdShut(f.cmd)];
    ui.acts(f.raiding ? [watch, recall, move, build] : [recall, move, build, watch]);
  }
  /* RECALL: a fleet on a raid calls it off (the proof is lost, the ore stays); anywhere else it moves home. */
  async function recallTicket(ui, f) {
    const id = ui.id, title = 'RECALL ' + (f.ownerName ? f.ownerName + '\'S FLEET' : id);
    if (f.raiding) {
      let pv;
      try { pv = await S.previewRaidReturn(id); } catch (e) { return Shell.ticket({ title, rows: [], refused: String((e && e.message) || e) }); }
      if (!ui.alive()) return false;
      const rows = [['FROM', K.placeText(f.at) + (f.snap && f.snap.owner_name ? ' · ' + K.up(f.snap.owner_name) : '')], ['TO', f.home ? K.placeText(f.home) + ' · HOME' : 'HOME'], ['THE RAID', 'ENDS · ITS PROOF IS LOST', 'warning'],
        ['ORE', (f.snap && num(f.snap.stored_ore) != null ? int(f.snap.stored_ore) + ' ' : '') + 'STAYS WITH THEM'], ['CHARGE', 'NONE']];
      if (pv && pv.refusal) return Shell.ticket({ title, rows, refused: String(pv.refusal.words || pv.refusal) });
      const me = await S.accountContext().catch(() => null);
      const ok = await Shell.ticket({ title, rows, verb: 'RECALL', tone: 'destructive',
        sign: async () => { const r = await S.returnRaidFleet({ fleet: id, planet: f.at, operator: me && me.player_id, preview: pv }, () => ui.alive()); if (r && r.ok === false) throw Error((r.refusal && (r.refusal.words || r.refusal)) || 'Not sent.'); return { message: told(r && r.result, 'RECALLED') }; } });
      if (ok && ui.alive()) { ui.R.drop('state'); ui.R.drop('card'); ui.reload(); }
      return ok;
    }
    return moveTo(ui, f, f.home, title, 'RECALL');
  }
  /* A fleet move to a planet, signed as its owner: the position is read again when it signs (S.moveFleet). */
  async function moveTo(ui, f, dest, title, verb) {
    if (!isId(dest, '2')) return Shell.ticket({ title, rows: [], refused: 'NO HOME TO RETURN TO' });
    let before;
    try { before = await S.fleetPosition(f.owner); } catch (e) { return Shell.ticket({ title, rows: [], refused: String((e && e.message) || e) }); }
    if (!ui.alive()) return false;
    const rows = [['FLEET', (f.ownerName ? f.ownerName + '\'S · ' : '') + int(f.hulls.length) + ' HULLS'], ['FROM', before && before.at ? K.placeText(before.at) : '—'], ['TO', K.placeText(dest) + (dest === f.home ? ' · HOME' : ''), 'primary'],
      f.raiding ? ['THE RAID', 'ENDS · RETREATED', 'warning'] : null, ['NEEDS', 'COMMAND SHIP ONLINE'], ['CHARGE', 'NONE']];
    if (before && before.at === dest) return Shell.ticket({ title, rows, refused: 'ALREADY THERE' });
    const ok = await Shell.ticket({ title, rows, verb,
      sign: async () => ({ message: told(await S.moveFleet({ player: f.owner, before, destination: dest }, () => ui.alive()), 'FLEET MOVING') }) });
    if (ok && ui.alive()) { ui.R.drop('state'); ui.R.drop('card'); ui.reload(); }
    return ok;
  }
  /* MOVE: a planet by name or id; the ticket says where to, and a planet that is another's is a raid. */
  function moveFleetTicket(ui, f) {
    let dest = '', words = '';
    const found = K.col(), field = K.input('Planet name or id', 'PLANET NAME OR ID', '', v => { words = v.trim(); look(); });
    let turn = 0;
    const look = async () => {
      const mine = ++turn;
      if (isId(words, '2')) { dest = words; found.replaceChildren(K.L(K.up(K.placeText(words)), 'primary')); return; }
      dest = '';
      if (words.length < 2) return void found.replaceChildren();
      const r = await S.planetSearch(words).catch(() => null);
      if (mine !== turn) return;
      const list = ((r && r.found) || []).filter(p => p && isId(p.planet_id, '2')).slice(0, 4);
      if (!list.length) return void found.replaceChildren(K.L('NOTHING BY THAT NAME', 'hint'));
      dest = list[0].planet_id;
      found.replaceChildren(...K.radios('dest-' + ui.id, list.map(p => [p.planet_id, K.up(said(p.planet_name) || p.planet_id) + ' · ' + p.planet_id]), dest, v => { dest = v; }));
    };
    return Shell.ticket({
      title: 'MOVE THE FLEET', w: 360,
      rows: [['FLEET', (f.ownerName ? f.ownerName + '\'S · ' : '') + int(f.hulls.length) + ' HULLS'], ['FROM', f.at ? K.placeText(f.at) : '—'], ['TO', (c => { c.classList.add('ob-pick'); return c; })(K.col(field, found))], ['ON ANOTHER\'S PLANET', 'IT IS A RAID', 'warning'], ['CHARGE', 'NONE']],
      verb: 'MOVE',
      sign: async () => {
        if (!isId(dest, '2')) throw Error('Pick a planet.');
        const before = await S.fleetPosition(f.owner);
        if (before && before.at === dest) throw Error('Already there.');
        return { message: told(await S.moveFleet({ player: f.owner, before, destination: dest }, () => ui.alive()), 'FLEET MOVING') };
      },
    }).then(ok => { if (ok && ui.alive()) { ui.R.drop('state'); ui.R.drop('card'); ui.reload(); } return ok; });
  }

  /* ── The ONE raid ticket ─────────────────────────────────────────────────
     RAID <PLANET> · LEAD (who leads, picked) · FROM · TARGET · ORE TO WIN · SHIELD · THEIR COMMAND SHIP · WHILE AWAY ·
     MOVE CHARGE NONE · what the raid preview says (proof, how long they can answer) · verb RAID. Every place RAID opens
     draws this one. */
  async function raidTicket(ui, planetId) {
    const alive = () => !ui || ui.alive();
    const [st, rows0, me] = await Promise.all([S.raidState(planetId).catch(() => null), S.raidRoster().then(r => (r && Array.isArray(r.rows) ? r.rows : [])).catch(() => []), S.accountContext().catch(() => null)]);
    if (!alive()) return false;
    const s = st && st.snapshot, title = 'RAID ' + K.up(K.placeText(planetId));
    const leads = rows0.filter(r => r && isId(r.player_id, '1') && !r.err && isId(r.fleet_id || '9-0', '9'));
    if (!leads.length) return Shell.ticket({ title, rows: [], refused: 'NO FLEET OF YOURS TO LEAD IT' });
    const primary = (rows0.find(r => r && r.role === 'primary') || {}).player_id || (me && me.player_id) || '';
    let lead = (leads.find(r => r.player_id === primary) || leads[0]).player_id, pv = null;
    const from = K.L(''), exposed = K.L(''), lines = K.col(), status = K.L('', 'hint');
    const leadName = r => K.up(r.name || r.callsign || r.player_id) + (r.role === 'primary' ? ' · YOU' : '');
    const read = async () => {
      const mine = lead;
      status.textContent = 'READING';
      let p = null, err = null;
      try { p = await S.previewRaid(planetId, mine); } catch (e) { err = e; }
      if (mine !== lead || !alive()) return;
      pv = p; status.textContent = '';
      const r = leads.find(x => x.player_id === mine) || {};
      /* F11: the fleet moves from wherever it is (FleetMove needs no home start); the preview says where. */
      const at = p && isId(p.from || '', '2') ? p.from : r.planet_id;
      from.textContent = at ? K.up(K.placeText(at)) + (p && p.at_home === false ? ' · NOT HOME' : '') : '—';
      exposed.textContent = r.planet_id ? K.up(K.placeText(r.planet_id)) + ' EXPOSED' + (num(r.ore) != null ? ' ' + int(r.ore) + ' ORE' : '') : '—';
      const kids = ((p && p.effect) || []).filter(e => e && said(e.label)).slice(0, 5).map(e => K.kv(K.up(e.label), K.up(typeof e.value === 'string' ? e.value : JSON.stringify(e.value))));
      if (err || (p && p.refusal)) kids.push(K.alert(K.up(String((p && p.refusal && (p.refusal.words || p.refusal)) || (err && err.message) || err)), 'destructive'));
      lines.replaceChildren(...kids);
    };
    const pick = K.el('select', 'sui-text-label ob-lead');
    pick.setAttribute('aria-label', 'Who leads the raid');
    for (const r of leads.slice(0, 40)) { const o = document.createElement('option'); o.value = r.player_id; o.textContent = leadName(r); if (r.player_id === lead) o.selected = true; pick.append(o); }
    pick.addEventListener('change', () => { lead = pick.value; read(); });
    const owner = s && isId(s.owner, '1') ? s.owner : '';
    const ownerName = owner ? (Shell.named ? Shell.named(said(s.owner_name), owner) : said(s.owner_name)) || owner : '';
    const cmdAway = s && s.owner_defenses_secure === false;
    await read();
    if (!alive()) return false;
    /* The plan on the commit (RAID · 124 ORE · NO CHARGE), in the opener's primary: a raid destroys nothing of ours. */
    const ore = s && num(s.stored_ore) != null ? int(s.stored_ore) : null;
    const ok = await Shell.ticket({
      title, w: 340, verb: 'RAID' + (ore != null ? ' · ' + ore + ' ORE' : '') + ' · NO CHARGE',
      rows: [['LEAD', K.col(pick, status)], ['FROM', from], ['TARGET', K.up([ownerName, s && s.owner_guild_name].filter(Boolean).join(' · ') || ownerName || '—')],
        ['ORE TO WIN', s && num(s.stored_ore) != null ? int(s.stored_ore) : '—', 'primary'], ['SHIELD', s && num(s.planetary_shield) != null ? int(s.planetary_shield) : '—'],
        ['THEIR COMMAND SHIP', cmdAway ? 'AWAY' : s && s.owner_defenses_secure ? 'HOME' : '—', cmdAway ? 'warning' : null], ['WHILE AWAY', exposed, 'warning'], ['MOVE CHARGE', 'NONE'], ['THE RAID SAYS', lines]],
      sign: async () => {
        if (!pv || pv.refusal) throw Error((pv && pv.refusal && (pv.refusal.words || pv.refusal)) || 'Raid preview unavailable.');
        const r = await S.submitRaid({ planet: planetId, raider: lead, operator: primary, preview: pv }, alive);
        if (r && r.ok === false) throw Error((r.refusal && (r.refusal.words || r.refusal)) || 'Not sent.');
        return { message: told(r, 'RAID SENT') };
      },
    });
    if (ok && ui && ui.alive()) { ui.R.drop('state'); ui.R.drop('planet'); ui.reload(); }
    return ok;
  }

  /* ── AS: a rival's SHUT planet: the siege (canvas Planet-Shut / Planet-Siege) ──────────────────────────────
     Their Command Ship is home, online and on station, so the raid clock cannot arm until it dies. The SIEGE box says
     who soaks each shot in order and what only counters, their rebuild, our lead with its charge, what it reaches,
     the counters it draws, the shots to kill and what home stands open meanwhile; THE RACE puts our shots and proof
     against their rebuild in minutes from arrival. Every figure is the siege plan's (mcp_siege_plan); an unread one
     is —. SIEGE opens THE siege ticket (Armada's), here over the page. */
  /* (A rival's planet with nothing stored has nothing to siege for: it keeps MOVE FLEET HERE.) */
  const shutRival = (f, s) => !!f && !f.mine && !!f.rel && !f.rel.allied && f.rel.stance === 'rival' && !!f.ps && (f.ps[0] === 'SECURE' || f.ps[0] === 'SHUT') && !!s && num(s.stored_ore) > 0;
  /* Who leads a siege from here: a raider of ours first, else you (the backend picks you when none is named). */
  const siegeLead = rows => { const r = (rows || []).find(x => x && isId(x.player_id, '1') && (x.behaviour === 'raider' || x.role === 'raider')); return r ? r.player_id : ''; };
  const shipShort = t => { const n = K.structName(t || '', true); return !n || n === '—' ? K.up(t || '—') : n; };
  const nth = n => (n === 1 ? '1ST' : n === 2 ? '2ND' : n === 3 ? '3RD' : n + 'TH');
  function siegeBox(ui, p, rows) {
    const k = D();
    if (!p) return k.sec('SIEGE · KILL THEIR COMMAND SHIP', K.empty('NOT READ'));
    if (p.open) return k.sec('SIEGE · KILL THEIR COMMAND SHIP', K.kv('THEIR WINDOW', 'OPEN NOW', 'warning'));
    const W = window.ArmadaRaid && window.ArmadaRaid.siegeWords ? window.ArmadaRaid.siegeWords(p) : null, c = p.their_cmd, sh = p.shooter, lead = p.lead || {};
    const guards = Array.isArray(p.guards) ? p.guards : [], blockers = guards.filter(g => g.blocks).sort((a, b) => (a.order || 0) - (b.order || 0));
    const counterOnly = guards.filter(g => !g.blocks && g.online && g.why_not !== 'away' && (g.counter_reaches || []).length);
    const guardRow = (mark, g, word, tone) => { const r = K.tight(K.L(mark, 'hint'), K.L(shipShort(g.type_name) + ' ' + g.struct_id), K.L(word, tone), K.sp(), K.health(g.health, g.max_health)); r.dataset.guard = g.struct_id; return r; };
    const theirs = k.sec('SIEGE · KILL THEIR COMMAND SHIP',
      K.tight(K.L('THEIR CMD SHIP', 'hint'), K.sp(), K.L(c ? K.up(c.ambit) + ' · ' + (c.online ? 'ONLINE' : 'OFFLINE') : '—', 'hint'), c ? K.health(c.health, c.max_health) : null),
      ...blockers.map(g => guardRow(String(g.order), g, 'SOAKS ' + nth(g.order), 'warning')),
      ...counterOnly.map(g => guardRow('–', g, 'COUNTERS ' + (g.counter_reaches || []).map(x => K.up(x)).join(' '), 'hint')),
      blockers.length || counterOnly.length ? null : K.empty('NOTHING GUARDS IT'),
      K.kv('THEIR REBUILD', W ? W.rebuild : '—', 'warning'));
    theirs.dataset.siege = 'theirs';
    const lr = (rows || []).find(r => r && r.player_id === lead.player_id), leadName = lr ? k.named(said(lr.name), lead.player_id, true) : '';
    const ours = k.sec('OUR LEAD',
      K.tight(lead.player_id ? k.to(lead.player_id, leadName || lead.player_id) : K.L('NONE', 'warning'), K.sp(), lead.charge != null ? K.bat(K.charge(lead.charge)) : K.L('—', 'hint')),
      K.kv('REACHES ' + (c ? K.up(c.ambit) : '—'), sh ? shipShort(sh.type_name) + ' · ' + K.up(sh.ambit) : 'NOTHING', sh ? 'primary' : 'destructive'),
      K.kv('COUNTERS ON US', p.counters_first_shot == null ? '—' : p.counters_first_shot + ' A SHOT', p.counters_first_shot ? 'warning' : 'primary'),
      K.kv('TO KILL IT', W ? W.killShort : '—'),
      W && W.dies ? K.kv('YOUR LEAD', 'DIES ON SHOT ' + p.attacker_dies_at_shot, 'destructive') : null,
      K.kv('WHILE AWAY', p.exposed && p.exposed.planet ? K.up(K.placeText(p.exposed.planet)) + (p.exposed.ore != null ? ' · ' + int(p.exposed.ore) + ' ORE' : '') + ' OPEN' : '—', 'warning'));
    ours.dataset.siege = 'ours';
    return k.cols('minmax(0, 1fr) minmax(0, 1fr)', [theirs], [ours]);
  }
  /* THE RACE · MINUTES FROM ARRIVAL: our shots then our proof (seized), their rebuild after their Command Ship dies,
     and home open the whole time; one scale, in minutes. */
  function raceTile(p) {
    const k = D(), kill = p && num(p.kill_seconds), seized = p && Array.isArray(p.seized_seconds_range) ? p.seized_seconds_range.map(Number) : null;
    const rebuilt = p && Array.isArray(p.rebuilt_seconds_range) ? p.rebuilt_seconds_range.map(Number) : null, home = p && p.exposed && Array.isArray(p.exposed.seconds_range) ? p.exposed.seconds_range.map(Number) : null;
    const top = Math.max(60, ...[seized && seized[1], rebuilt && rebuilt[1], home && home[1], kill].filter(x => x != null && Number.isFinite(x)));
    const mins = Math.ceil(top / 60);
    const bar = (spans) => {
      const box = K.el('span', 'ob-race-bar');
      box.style.cssText = 'position: relative; flex: 1 1 0; min-width: 0; height: 5px; background: var(--surface-default); outline: 1px solid var(--border-subtle)';
      for (const [a, b, tone] of spans) { const f = K.el('span'); f.style.cssText = 'position: absolute; top: 0; bottom: 0; background: var(--' + tone + ')'; f.style.left = (100 * a / (mins * 60)).toFixed(1) + '%'; f.style.width = Math.max(1, 100 * (b - a) / (mins * 60)).toFixed(1) + '%'; box.append(f); }
      return box;
    };
    const line = (who, what, spans, words, tone) => { const n = K.L(who, 'hint'); n.style.cssText = 'flex: none; width: 40px'; const r = K.tight(n, K.L(what, 'hint'), bar(spans || []), K.L(words, tone)); r.dataset.race = who; return r; };
    const p50 = p && p.proof && num(p.proof.seconds_p50), at = kill != null && p50 != null ? kill + p50 : seized ? (seized[0] + seized[1]) / 2 : null;
    const tile = k.sec('THE RACE · MINUTES FROM ARRIVAL',
      line('US', 'SEIZED', kill != null ? [[0, kill, 'accent-secondary'], ...(seized ? [[kill, seized[1], 'accent-primary']] : [])] : null, at != null ? '≈ ' + K.clock(at) : '—', 'primary'),
      line('THEM', 'REBUILT', rebuilt && kill != null ? [[kill, rebuilt[1], 'accent-destructive']] : null, rebuilt ? Math.round(rebuilt[0] / 60) + '–' + Math.round(rebuilt[1] / 60) + ' MIN' : '—', 'destructive'),
      line(p && p.exposed && p.exposed.planet ? K.up(K.placeText(p.exposed.planet)) : 'HOME', 'OPEN', home ? [[0, home[1], 'text-warning']] : null, home ? '≈ ' + K.span(home[1]) : '—', 'warning'),
      K.tight(K.L('MIN', 'hint'), ...Array.from({ length: mins + 1 }, (_, i) => [K.sp(), K.L(String(i), 'hint')]).flat()));
    tile.dataset.reading = 'THE RACE';
    return tile;
  }
  /* SIEGE: THE siege ticket (Armada's), over this page; the page is read again once it is signed. */
  async function siegeTicket(ui, planetId, lead) {
    if (!window.ArmadaRaid || !window.ArmadaRaid.siege) return Shell.ticket({ title: 'SIEGE ' + K.up(K.placeText(planetId)), rows: [], refused: 'ARMADA IS NOT LOADED IN THIS WINDOW' });
    let ok = false;
    try { ok = await window.ArmadaRaid.siege(planetId, { lead: lead || undefined }); }
    catch (e) { if (ui.status && ui.status.isConnected) ui.status.replaceChildren(K.failed(e)); return false; }
    if (ok && ui.alive()) { ['st', 'state', 'siege'].forEach(x => ui.R.drop(x)); ui.reload(); }
    return ok;
  }

  /* ── A planet: OVERVIEW · RAIDS · STRUCTS ─────────────────────────────── */
  function planet(ui) {
    const k = D(), id = ui.id, R = ui.R;
    R.def('st', async () => { const st = await S.raidState(id), s = st && st.snapshot; if (!s) throw Error((st && st.reason) || 'Planet reading unavailable.'); if (k.hidden()) { s.owner_name = ''; s.raider_name = ''; } K.places.set(id, s.planet_name || s.name || K.places.name(id)); return { s, catalog: Array.isArray(st.catalog) ? st.catalog : [] }; });
    R.def('state', async () => (await R.get('st')).s);
    R.def('me', () => S.accountContext());
    R.def('war', () => S.combatRelationships());
    R.def('guilds', k.guildNames);
    R.def('roster', roster);
    R.def('owner', async () => { const s = await R.get('state'); if (!isId(s.owner, '1')) return null; const pr = await S.playerProfile(s.owner), nm = said(s.owner_name) || said(k.entityOf(pr).name); if (nm && !k.hidden() && K.places.setOwner) K.places.setOwner(id, s.owner, nm); return pr; });
    R.def('fleet', async () => { const p = k.entityOf(await R.get('owner')); return isId(p.fleetId, '9') ? S.objectSummaries([p.fleetId]).then(c => ((c && c.refs) || []).find(x => x && x.id === p.fleetId) || null) : null; });
    R.def('log', () => S.raidLog(id));
    R.def('ground', async () => { const r = await R.get('chain'); const b = (r && r.record) || {}; return { ore: num((b.gridAttributes || {}).ore), status: said((b.Planet || b.planet || {}).status).toLowerCase() }; });
    /* The owner's station (their share of it is part of their power), the planet's ore over a week (the ground's, the
       owner's stored), the chain's pace (how long the planet has stood open). */
    R.def('ownerStation', async () => { const p = k.entityOf(await R.get('owner')); return isId(p.substationId, '4') ? S.objectRecords([p.substationId]) : null; });
    R.def('trend', async () => { const st = await R.get('state'), reqs = [{ source: 'stat', metric: 'ore', subject: id }]; if (isId(st.owner, '1')) reqs.push({ source: 'stat', metric: 'ore', subject: st.owner }); const [ground, stored] = await recorded(reqs, 7 * DAY_S); return { ground, stored: stored || null }; });
    R.def('pace', () => S.gameStats());
    /* AS: a rival's shut planet: the siege plan for our lead (a raider of ours first, else you) (mcp_siege_plan). */
    R.def('siege', async () => { const [s, rows] = await Promise.all([R.get('state'), R.get('roster').catch(() => [])]); return s.owner_defenses_secure === true && !LIVE.includes(said(s.raid_status)) ? S.siegePlan(id, siegeLead(rows)) : null; });
    const HEAD = ['state', 'me?', 'war?', 'owner?', 'guilds?', 'roster?'];
    const facts = (s, me, war, ownerProfile, guilds, rows) => {
      const owner = isId(s.owner, '1') ? s.owner : '', p = k.entityOf(ownerProfile), gid = isId(p.guildId, '0') ? p.guildId : '';
      const rel = owner ? k.relation(owner, { guildId: gid }, me, war, null) : { allied: false };
      const mine = !!owner && (mineOf(rows || []).has(owner) || (!!me && me.player_id === owner));
      return { owner, ownerName: said(s.owner_name) || said(p.name) ? k.named(said(s.owner_name) || said(p.name), owner, mine) : owner, gid, gname: said(ownerProfile && ownerProfile.guild && ownerProfile.guild.name) || (gid && guilds && guilds.get(gid)) || gid, rel, mine, ps: k.planetState(s), me: me && me.player_id };
    };
    const raidable = f => !f.mine && !f.rel.allied && !!f.ps && f.ps[0] === 'OPEN';
    ui.part('READING ' + id, HEAD, (s, me, war, ownerProfile, guilds, rows) => {
      const f = facts(s, me, war, ownerProfile, guilds, rows), st = f.mine ? null : f.rel.same ? ['SAME GUILD', 'default'] : f.rel.stance ? k.STANCE[f.rel.stance] : null;
      if (shutRival(f, s)) f.ps = ['SHUT', 'default'];
      k.header(ui, {
        mark: k.emblem('planet'), name: K.placeText(id) !== id ? K.placeText(id) : 'PLANET ' + id, short: K.placeText(id), kind: f.ps ? k.hbadge('PLANET · ' + f.ps[0], f.ps[1]) : k.hbadge('PLANET'),
        state: [K.L(id, 'hint'), f.owner ? [K.L('· OWNER', 'hint'), k.face(k.hidden() ? null : s.owner_pfp, 14), k.to(f.owner, f.ownerName)] : K.L('· UNCLAIMED', 'hint'), f.gid ? [K.L('·', 'hint'), k.to(f.gid, f.gname)] : null,
          f.mine ? K.B('YOURS', 'solid') : st ? K.B(st[0], st[1]) : null, s.owner_overloaded ? K.B('OWNER NO POWER', 'warning') : null],
        doors: [k.door('planet', 'Map of ' + K.placeText(id), () => Shell.map(id))],
      });
      ui.tabs.replaceChildren(ui.ctx.obj.tabs(PLANET_TABS));
      planetActs(ui, s, f);
      /* …/move (the map window's MOVE FLEET HERE): the raid or move ticket open over the page, once. */
      if (ui.asked('move') && !f.mine) (raidable(f) ? raidTicket(ui, id) : k.moveFleet(ui, s, f, me)).catch(e => { if (ui.status.isConnected) ui.status.replaceChildren(K.failed(e)); });
    }, ui.hero);
    if (ui.view === 'raids') ui.body.append(ui.part('READING', HEAD.concat(['log?', 'pace?']), (s, me, war, ownerProfile, guilds, rows, log, pace) => planetRaids(ui, s, log, pace, facts(s, me, war, ownerProfile, guilds, rows), me, rows)));
    else if (ui.view === 'structs') ui.body.append(ui.part('READING', HEAD.concat(['st']), (s, me, war, ownerProfile, guilds, rows, st) => planetStructs(ui, s, facts(s, me, war, ownerProfile, guilds, rows), st.catalog)));
    else ui.body.append(ui.part('READING', HEAD.concat(['fleet?', 'log?', 'ground?', 'ownerStation?', 'trend?', 'siege?']), (s, me, war, ownerProfile, guilds, rows, fl, log, ground, station, trend, siege) => {
      const f = facts(s, me, war, ownerProfile, guilds, rows), out = planetOverview(ui, s, f, fl, log, ground, ownerProfile, station, trend, me, rows);
      /* AS: a rival's shut planet: THE RACE beside its readings, the SIEGE box under them (Planet-Shut). */
      if (!shutRival(f, s)) return out;
      const readings = out[0] && out[0].querySelector('.sx-dossier-readings');
      if (readings) { const sh = readings.querySelector('[data-reading="SHIELD"] .sx-dossier-reading'); if (sh) sh.append(K.L('SHUT', 'hint')); readings.append(raceTile(siege)); }
      return [out[0], siegeBox(ui, siege, rows), ...out.slice(1)];
    }));
  }
  const PLANET_TABS = ['OVERVIEW', 'RAIDS', 'STRUCTS'];
  const raidEnds = log => (log && Array.isArray(log.rows) ? log.rows.filter(r => r && r.category === 'raid_status' && /^raid (raidSuccessful|attackerDefeated|attackerRetreated|demilitarized)\b/.test(String(r.detail || ''))) : []);
  const endOf = r => { const status = (/^raid (\w+)/.exec(String(r.detail || '')) || [])[1] || '', ore = (/seized ([\d.,]+) ore/.exec(String(r.detail || '')) || [])[1]; return { status, end: K.raidEnd(status), ore }; };
  /* X3: a raid's end in YOUR words. Your raid (you, a replicant, your guild): WON · THEY HELD · CALLED OFF. A raid on a
     planet of your side: LOST · HELD OFF. Anyone else's: TAKEN · HELD. VOIDED (the planet moved away under it) for all.
     Your guild is known by the guild tag the log gives each player beside yours (or a replicant's). */
  const SIDE_WORD = {
    us: { raidSuccessful: ['WON', 'primary'], attackerDefeated: ['THEY HELD', 'warning'], attackerRetreated: ['CALLED OFF', 'hint'] },
    home: { raidSuccessful: ['LOST', 'destructive'], attackerDefeated: ['HELD OFF', 'primary'], attackerRetreated: ['HELD OFF', 'primary'] },
    none: { raidSuccessful: ['TAKEN', null], attackerDefeated: ['HELD', null], attackerRetreated: ['HELD', null] },
  };
  function raidSide(log, f, me, rows) {
    const people = (log && log.players) || {}, mine = mineOf(rows || []);
    if (me && isId(me.player_id, '1')) mine.add(me.player_id);
    const tag = [...mine].map(pid => said((people[pid] || {}).tag)).find(Boolean) || '';
    const ours = pid => isId(pid, '1') && (mine.has(pid) || (!!tag && said((people[pid] || {}).tag) === tag));
    const home = !!f && (f.mine || !!(f.rel && f.rel.same) || ours(f.owner));
    return r => (ours(r.actor) ? 'us' : home ? 'home' : 'none');
  }
  const endWord = (status, side) => (status === 'demilitarized' ? ['VOIDED', 'hint'] : (SIDE_WORD[side] || SIDE_WORD.none)[status] || [K.raidEnd(status).result, null]);
  /* REPLAY: the planet's map window plays back THIS raid, by the block its end was recorded at. */
  const MAP_PAGE = (() => { try { return new URL('map-window.html', document.currentScript.src).href; } catch (e) { return 'map-window.html'; } })();
  function replayRaid(planet, block) {
    if (window.__BOARD_WEB__ === true) {
      if (!window.open(MAP_PAGE + '?planet=' + encodeURIComponent(planet) + '&raid=' + block, '_blank', 'noopener')) return Promise.reject(new Error('The browser blocked the new tab.'));
      return Promise.resolve();
    }
    return invoke('mcp_raid_view_open_raid', { planetId: planet, raidBlock: block });
  }
  function standing(s) { return Array.isArray(s.structs) ? s.structs.filter(x => x && !x.destroyed && x.category !== 'fleet') : []; }
  /* Days of mining left: the ore in the ground over how fast the ground has been giving it up this week. */
  function miningLeft(ground, trend) {
    const v = trend && trend.ground, i0 = firstAt(v), i1 = lastAt(v);
    if (i0 < 0 || i1 <= i0) return null;
    const days = (i1 - i0) * 7 / v.length, drop = v[i0] - v[i1], now = ground && ground.ore != null ? ground.ore : v[i1];
    if (days < 0.5) return null;
    return drop > 0 ? { days: Math.max(1, Math.round(now / (drop / days))) } : { idle: true };
  }
  /* The owner's power as the chain counts it: what they draw of their own capacity and their station's share. */
  function ownerPower(ownerProfile, station) {
    const k = D(), g = (ownerProfile && ownerProfile.entity && ownerProfile.entity.gridAttributes) || null;
    if (!g) return null;
    const pw = k.powerOf(g, k.entityOf(ownerProfile), station);
    return pw.read && pw.cap != null ? { load: pw.load, cap: pw.cap, spare: pw.cap - pw.load } : null;
  }
  function planetOverview(ui, s, f, fleet, log, ground, ownerProfile, station, trend, me, rosterRows) {
    const k = D(), id = ui.id, ore = num(s.stored_ore), shield = num(s.planetary_shield);
    const level = shield == null ? null : K.add(K.el('span', 'sx-award-bar'), [K.bar(Math.min(100, shield))]);
    const readings = K.el('div', 'sx-dossier-readings'); readings.dataset.sec = 'READINGS';
    readings.append(k.big(f.mine ? 'A RAID WOULD TAKE' : 'ORE STORED', ore == null ? '—' : int(ore), ore && f.ps && f.ps[0] !== 'SECURE' ? 'warning' : null),
      k.big('SHIELD', shield == null ? '—' : int(shield), null, level));
    const view = K.el('div', 'sx-dossier-view'); view.append(readings, k.mapStrip(id, s));
    const cmd = k.commandShip(s, f.owner), at = cmd === 'away' && fleet && fleet.away && isId(said(fleet.location), '2') ? fleet.location : '';
    const sim = s.sim || s.simraid || {}, load = num(sim.owner_load_mw), cap = num(sim.owner_capacity_mw);
    /* The planet's own reading of its owner's power first (`sim`), else the owner's profile and station. */
    const pw = load != null && cap != null ? { load, cap, spare: cap - load } : ownerPower(ownerProfile, station), left = miningLeft(ground, trend);
    const raidNow = LIVE.includes(said(s.raid_status));
    const state = k.sec('STATE',
      K.kv('COMMAND SHIP', cmd === 'home' ? (f.mine ? 'ONLINE' : 'HOME') : cmd === 'destroyed' ? 'DESTROYED' : cmd === 'away' ? 'AWAY' : '—', cmd === 'destroyed' ? 'destructive' : cmd === 'away' ? 'warning' : null),
      at ? K.tight(K.L('IT IS AT', 'hint'), K.sp(), K.place(at, null, { link: k.path(at), says: 'Open ', tone: 'warning' })) : null,
      K.kv(f.mine ? 'VISITING' : 'FLEETS HERE', Array.isArray(s.fleets) ? int(s.fleets.length) : '—'),
      f.mine ? null : K.kv('RAIDING IT NOW', raidNow && isId(s.raider_id, '1') ? k.to(s.raider_id, k.named(said(s.raider_name), s.raider_id) || s.raider_id) : 'NOBODY', raidNow ? 'destructive' : null),
      pw ? (l => { l.dataset.power = pw.spare < 0 ? 'short' : 'on'; return l; })(K.tight(K.L(f.mine ? 'POWER' : 'ITS POWER', 'hint'), K.sp(), K.LN(K.watts(pw.load)), K.L('OF', 'hint'), K.LN(K.watts(pw.cap)))) : null,
      pw ? K.kv('SPARE', pw.spare < 0 ? 'NONE' : K.watts(pw.spare), pw.spare < 0 ? 'warning' : null) : null,
      ground && ground.ore != null ? K.kv('IN THE GROUND', int(ground.ore) + ' ORE', ground.ore ? null : 'warning') : null,
      left ? (l => { l.dataset.mining = left.idle ? 'idle' : String(left.days); return l; })(left.idle ? K.kv('MINING', 'NOT THIS WEEK', 'hint') : K.kv('MINING LEFT', 'ABOUT ' + int(left.days) + ' D')) : null,
      said(s.warning) ? K.alert(K.up(s.warning).slice(0, 80), 'warning') : null);
    const ends = raidEnds(log), sideOf = raidSide(log, f, me, rosterRows);
    const raids = k.sec('RAIDS' + (ends.length ? ' · ' + ends.length + (log && log.partial ? '+' : '') : ''), ...(ends.length ? ends.slice(0, 4).map(r => {
      const e = endOf(r), by = isId(r.actor, '1') ? k.to(r.actor, (!k.hidden() && said(((log.players || {})[r.actor] || {}).name)) || r.actor) : K.L('—'), word = endWord(e.status, sideOf(r));
      const row = K.tight(by, K.L(word[0], word[1]), K.sp(), K.L(e.ore ? e.ore : '—', e.ore ? null : 'hint'), K.L(k.dayWord(r.date), 'hint')); row.dataset.raid = e.status;
      return row;
    }) : [K.empty(log ? 'NO RAIDS HELD' : 'NOT READ')]), k.ruled(K.tight(K.link('ALL RAIDS', () => ui.ctx.obj.setTab('raids')))));
    const all = standing(s), slots = s.slots ? AMBITS.reduce((n, a) => n + (num(s.slots[a]) || 0), 0) : null;
    const slotBox = k.sec('SLOTS · ' + int(all.length) + (slots ? ' OF ' + int(slots) : ''), ...AMBITS.filter(a => s.slots && num(s.slots[a]) > 0).map(a => {
      const of = num(s.slots[a]) || 0, n = all.filter(x => x.ambit === a).length;
      const r = K.tight(K.sic(a), K.L(K.up(a), 'hint'), K.sp(), K.L(n + ' OF ' + of), f.mine ? (n < of ? K.link('BUILD', () => buildTicket(ui, s, f, a)) : K.L('FULL', 'hint')) : null);
      r.dataset.ambit = a; return r;
    }));
    const stored = trend && trend.stored, peak = peakOf(stored);
    const oreBox = trend ? chartSec('ORE STORED · 7 D', stored, [peak != null ? K.kv('7 D PEAK', int(peak)) : null]) : null;
    return [view, k.cols('minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1fr)', [state], [raids, oreBox], [slotBox])];
  }
  function planetRaids(ui, s, log, pace, f, me, rosterRows) {
    const k = D(), ends = raidEnds(log), sideOf = raidSide(log, f, me, rosterRows);
    /* REPLAY plays back the raid of its row (the block its end was recorded at); a row with no block has none. */
    const replay = r => {
      const block = num(r.block);
      if (!(block > 0)) return K.L('—', 'hint');
      const a = K.link('REPLAY', () => replayRaid(ui.id, Math.round(block)).catch(e => { if (ui.alive() && ui.status && ui.status.isConnected) ui.status.replaceChildren(K.failed(e)); }));
      a.setAttribute('aria-label', 'Replay the raid of ' + k.dayWord(r.date) + ' on the map of ' + K.placeText(ui.id)); a.dataset.block = String(Math.round(block));
      return a;
    };
    const table = ends.length ? K.table([['WHEN', 12], ['RAIDER', 27], ['GUILD', 11], ['RESULT', 18], ['ORE', 11], ['', 18]], ends.slice(0, 12).map(r => {
      const e = endOf(r), who = isId(r.actor, '1') ? k.to(r.actor, (!k.hidden() && said(((log.players || {})[r.actor] || {}).name)) || r.actor) : K.L('—'), tag = said(((log.players || {})[r.actor] || {}).tag), word = endWord(e.status, sideOf(r));
      const res = K.L(word[0], word[1]); res.dataset.raid = e.status;
      return [k.dayWord(r.date), who, tag ? K.up(tag) : K.L('—', 'hint'), res, e.ore || '0', replay(r)];
    }), { label: 'Raids on this planet' }) : K.empty(log ? 'NO RAIDS HELD' : 'NOT READ');
    const ps = D().planetState(s), cmd = k.commandShip(s, s.owner);
    /* How long it has stood open: the raid clock in blocks at the chain's measured pace. */
    const sec = k.blockSeconds(pace), openFor = num(s.block_start_raid) > 0 && num(s.height) >= num(s.block_start_raid) && sec ? (num(s.height) - num(s.block_start_raid)) * sec : null;
    const now = k.sec('NOW', K.kv('STATE', ps ? ps[0] : '—', ps ? (ps[1] === 'default' ? null : ps[1]) : null), openFor != null && ps && ps[0] !== 'SECURE' ? K.kv('OPEN FOR', spanWords(openFor), 'warning') : null,
      K.kv('COMMAND SHIP', cmd === 'home' ? 'HOME' : cmd === 'away' ? 'AWAY' : cmd === 'destroyed' ? 'DESTROYED' : '—', cmd === 'away' ? 'warning' : null),
      K.kv('FLEETS HERE', Array.isArray(s.fleets) ? int(s.fleets.length) : '—'), K.kv('A RAID TAKES', num(s.stored_ore) == null ? '—' : int(s.stored_ore), 'primary'));
    const days = perDay(ends.map(r => r.date), 14), most = Math.max(0, ...days);
    const daily = log ? k.sec('RAIDS A DAY · 14 D', K.bars(days, 28, null, 'Raids on this planet a day, the last 14 days'), K.kv('14 D PEAK', int(most))) : null;
    if (daily) daily.dataset.chart = 'RAIDS A DAY';
    return k.cols('minmax(0, 1fr) 200px', [k.sec('RAIDS ON IT · ' + ends.length + (log && log.partial ? '+' : ''), table, k.ruled(K.tight(K.link('AFTER ACTION', '#lab/history/raid/' + encodeURIComponent(ui.id)))))], [now, daily]);
  }
  /* STRUCTS: every slot by ambit; an empty one of yours takes a BUILD; yours can be picked to power several off in one act. */
  function planetStructs(ui, s, f, catalog) {
    const k = D(), all = standing(s), picked = new Set(), status = K.col();
    const offBtn = K.btn('POWER OFF', 'destructive', () => powerOffTicket(ui, s, f, [...picked]), true);
    const rows = [];
    for (const a of AMBITS.filter(x => (s.slots && num(s.slots[x]) > 0) || all.some(u => u.ambit === x))) {
      const of = num(s.slots && s.slots[a]) || 0, here = all.filter(u => u.ambit === a);
      const head = K.tight(K.sic(a), K.L(K.up(a) + ' · ' + here.length + ' OF ' + of, 'hint')); head.dataset.ambit = a; rows.push(rows.length ? k.ruled(head) : head);
      for (let i = 0; i < Math.max(of, here.length); i++) {
        const u = here.find(x => num(x.slot) === i) || (here.every(x => num(x.slot) == null) ? here[i] : null);
        if (u) {
          const t = typeOf(s, u), on = stateOf(u) === 'ONLINE';
          const pick = f.mine && on ? K.chk('', false, v => { if (v) picked.add(u.id); else picked.delete(u.id); K.disable(offBtn, !picked.size || !signable('powerOff')); }) : null;
          if (pick) { pick.classList.add('ob-pickone'); pick.querySelector('input').setAttribute('aria-label', 'Pick ' + sname(s, u) + ' ' + u.id); }
          const r = K.tight(K.L(String(i + 1), 'hint'), pick, k.to(u.id, sname(s, u)), K.sp(), drawW(t) != null ? K.LN(K.watts(drawW(t)), 'hint') : null, num(u.max_health) ? K.health(u.health, u.max_health, { width: 14 }) : null, K.L(stateOf(u), stateTone(stateOf(u)) || 'hint'));
          r.classList.add('sx-dossier-struct'); r.dataset.struct = u.id; rows.push(r);
        } else {
          const r = K.tight(K.L(String(i + 1), 'hint'), K.L('EMPTY', 'hint'), K.sp(), f.mine ? K.link('BUILD', () => buildTicket(ui, s, f, a, i, catalog)) : null);
          r.dataset.empty = a + '-' + i; rows.push(r);
        }
      }
    }
    if (!rows.length) rows.push(K.empty('NO SLOTS READ'));
    const box = k.sec('STRUCTS · ' + all.length, ...rows);
    if (!f.mine) return box;
    const foot = K.tight(offBtn, K.sp(), signable('powerOff') ? K.L('NO CHARGE', 'hint') : K.L(NOT_YET, 'hint'));
    return [box, foot, status];
  }
  function powerOffTicket(ui, s, f, ids) {
    if (!ids.length) return null;
    const draw = ids.reduce((n, sid) => { const u = (s.structs || []).find(x => x.id === sid); return n + (drawW(typeOf(s, u)) || 0); }, 0);
    return chainTicket(ui, { act: 'struct_power_off', args: { struct_ids: ids }, title: 'POWER OFF ' + ids.length, verb: 'POWER OFF', tone: 'destructive', drop: ['st', 'state'], done: 'POWERED OFF',
      rows: [['STRUCTS', K.up(ids.map(sid => sname(s, (s.structs || []).find(x => x.id === sid))).join(', '))], ['FREES', K.watts(draw)], ['IN ONE ACT', ids.length + (ids.length === 1 ? ' STRUCT' : ' STRUCTS')], ['CHARGE', 'NONE']] });
  }
  /* BUILD in an empty planet slot (A4): the planet types that fit the ambit, each previewed before it is signed. */
  async function buildTicket(ui, s, f, ambit, slot, catalog) {
    if (!catalog) { try { const st = await S.raidState(ui.id); catalog = (st && st.catalog) || []; } catch (e) { catalog = []; } }
    if (!ui.alive()) return false;
    const all = standing(s), taken = new Set(all.filter(u => u.ambit === ambit).map(u => num(u.slot)));
    if (slot == null) { const of = num(s.slots && s.slots[ambit]) || 0; slot = [...Array(of).keys()].find(i => !taken.has(i)); }
    const types = (catalog || []).filter(t => t && t.category === 'planet' && !t.is_command && (t.possible_ambit == null || ambitsOf(t.possible_ambit).includes(ambit)));
    const title = 'BUILD IN ' + K.up(ambit) + ' · SLOT ' + (slot == null ? '—' : slot + 1);
    if (slot == null) return Shell.ticket({ title, rows: [], refused: K.up(ambit) + ' IS FULL' });
    if (!types.length) return Shell.ticket({ title, rows: [['WHERE', K.placeText(ui.id) + ' · ' + K.up(ambit)]], refused: 'NO TYPE READ FOR THIS AMBIT' });
    const cmd = (s.structs || []).find(x => x && x.is_command && x.owner === f.owner && !x.destroyed) || null;
    return buildFlow(ui, { title, player: f.owner, cmd, snap: s, ambits: null, ambit, types: () => types, slot: () => slot, where: a => K.placeText(ui.id) + ' · ' + K.up(a) + ' ' + (slot + 1),
      local: t => ({ draw: drawW(Object.values(s.struct_types || {}).find(x => String(x.type_name || '').toLowerCase() === String(t.name).toLowerCase())), have: chargeOf(s, f.owner, f.owner) }), drop: ['st', 'state'] });
  }
  /* BUILD A HULL (A5): a fleet type into a free fleet slot, the fleet home and its Command Ship online (BuildInitiateReadiness);
     from the fleet page and the player's ORDERS. A fleet holds four slots an ambit. */
  async function hullTicket(ui, f, catalog, drop) {
    if (!catalog) { try { const st = await S.fleetState(f.fleetId); catalog = (st && st.catalog) || []; } catch (e) { catalog = []; } }
    if (!ui.alive()) return false;
    const title = 'BUILD A HULL · ' + (f.ownerName ? K.up(f.ownerName) + '\'S FLEET' : f.fleetId);
    const fleetTypes = (catalog || []).filter(t => t && t.category === 'fleet' && !t.is_command);
    const ambits = AMBITS.filter(a => fleetTypes.some(t => t.possible_ambit == null || ambitsOf(t.possible_ambit).includes(a)));
    const why = !isId(f.fleetId, '9') ? 'NO FLEET' : f.away ? 'THE FLEET IS AWAY · IT BUILDS ONLY AT HOME' : !f.cmd ? 'NO COMMAND SHIP IN THE FLEET' : stateOf(f.cmd) !== 'ONLINE' && stateOf(f.cmd) !== 'OFFLINE' ? 'ITS COMMAND SHIP IS ' + stateOf(f.cmd) : !ambits.length ? 'NO HULL TYPE READ' : '';
    if (why) return Shell.ticket({ title, rows: [['FLEET', f.fleetId || '—']], refused: why });
    /* Its Command Ship offline: the fix is the act, POWER ON, in the commit's place (no dead BUILD). */
    if (stateOf(f.cmd) === 'OFFLINE') return powerOnFirst(ui, { title, player: f.owner, cmd: f.cmd, snap: f.snap, drop: drop || ['state', 'card'] });
    const used = a => new Set(f.hulls.filter(x => !x.is_command && x.ambit === a).map(x => num(x.slot)));
    const freeSlot = a => [0, 1, 2, 3].find(i => !used(a).has(i));
    return buildFlow(ui, { title, player: f.owner, ambits, ambit: ambits.find(a => freeSlot(a) != null) || ambits[0],
      types: a => fleetTypes.filter(t => t.possible_ambit == null || ambitsOf(t.possible_ambit).includes(a)), slot: a => freeSlot(a), where: (a, sl) => f.fleetId + ' · ' + K.up(a) + ' ' + (sl == null ? '—' : sl + 1),
      local: t => ({ draw: drawW(Object.values((f.snap && f.snap.struct_types) || {}).find(x => String(x.type_name || '').toLowerCase() === String(t.name).toLowerCase())), have: chargeOf(f.snap, f.owner, f.owner) }), drop: drop || ['state', 'card'] });
  }
  /* A build previewed before it is signed: mcp_build_preview (what it draws against your spare power, the build limit, the
     charge, the proof's time, the shield, the fleet and Command Ship it needs, and the chain's refusal in its words); where
     the app does not serve it, the rules mirror's charge check (mcp_ticket_preview) and what the page holds. */
  async function buildFlow(ui, o) {
    let ambit = o.ambit, type = null, res = null, turn = 0;
    const wt = mw => (num(mw) == null ? '—' : K.watts(num(mw)).textContent);
    const h = { where: slotL(), draws: slotL(), spare: slotL(), limit: slotL(), charge: slotL(), proof: slotL(), shield: slotL(), needs: slotL(), chain: slotL() };
    const tHold = K.el('span');
    const slotNow = () => (res && res.pv && num(res.pv.slot) != null ? num(res.pv.slot) : o.slot(ambit));
    const refusal = () => (res && res.pv ? (res.pv.ok === false ? String(((res.pv.refusals || [])[0] || {}).words || 'Not possible.') : '') : res && res.gate && res.gate.refusal ? String(res.gate.refusal.words || res.gate.refusal) : '');
    const read = async () => {
      const mine = ++turn, t = o.types(ambit).find(x => x.name === type), sl = o.slot(ambit);
      let out;
      try { out = { pv: await S.buildPreview(o.player, type, ambit, sl == null ? undefined : sl) }; }
      catch (e) { let gate = null; try { gate = await S.previewTransfer('build', { player: o.player, struct_type: type, ambit, slot: sl == null ? 0 : sl }); } catch (x) { gate = null; } out = { gate, local: t ? o.local(t) : {}, t }; }
      if (mine !== turn || !ui.alive()) return;
      res = out; paint();
    };
    const paint = () => {
      const pv = res && res.pv;
      h.where.set(o.where(ambit, slotNow()));
      if (pv) {
        const over = num(pv.spare_mw) != null && num(pv.draw_mw) != null && num(pv.draw_mw) > num(pv.spare_mw);
        h.draws.set(wt(pv.draw_mw) + (num(pv.passive_draw_mw) != null && num(pv.passive_draw_mw) !== num(pv.draw_mw) ? ' · THEN ' + wt(pv.passive_draw_mw) : ''));
        h.spare.set(num(pv.spare_mw) == null ? '—' : num(pv.spare_mw) < 0 ? wt(-num(pv.spare_mw)) + ' OVER · OFFLINE' : wt(pv.spare_mw) + ' SPARE', num(pv.spare_mw) != null && (num(pv.spare_mw) < 0 || over) ? 'destructive' : 'primary');
        h.limit.set(num(pv.build_limit) ? pv.build_limit + ' · YOU HAVE ' + int(pv.built) : 'NONE', num(pv.build_limit) && num(pv.built) >= num(pv.build_limit) ? 'destructive' : null);
        const c = pv.charge || {};
        h.charge.set(num(c.need) ? c.need + ' · HAVE ' + (num(c.has) == null ? '—' : int(c.has)) + ' · EMPTIES' : 'NONE', num(c.has) != null && num(c.need) && num(c.has) < num(c.need) ? 'destructive' : null);
        const q = pv.proof && Array.isArray(pv.proof.seconds_range) ? pv.proof.seconds_range : null;
        h.proof.set(q ? '≈ ' + spanWords(q[0]) + '–' + spanWords(q[1]) + ' AT OUR RATE' : num(pv.build_range) ? 'RANGE ' + int(pv.build_range) + ' · RATE NOT MEASURED' : '—');
        h.shield.set(num(pv.shield) ? '+' + int(pv.shield) : 'NONE', num(pv.shield) ? 'primary' : null);
        h.needs.set((pv.fleet_home === false ? 'FLEET AWAY' : 'FLEET HOME') + ' · ' + (pv.command_online === true ? 'COMMAND SHIP ON' : pv.command_online === false ? 'COMMAND SHIP OFF' : 'NO COMMAND SHIP'), pv.fleet_home !== false && pv.command_online === true ? 'primary' : 'destructive');
        const more = (pv.refusals || []).length - 1;
        h.chain.set(pv.ok ? 'TAKES IT' : refusal() + (more > 0 ? ' · +' + more + ' MORE' : ''), pv.ok ? 'primary' : 'destructive');
        return;
      }
      const l = (res && res.local) || {}, t = res && res.t, need = t && num(t.build_charge);
      h.draws.set(l.draw == null ? '—' : wt(l.draw)); h.spare.set('—'); h.limit.set('—'); h.proof.set('—'); h.shield.set('—'); h.needs.set('FLEET HOME · COMMAND SHIP ON');
      h.charge.set(need ? need + ' · HAVE ' + (l.have == null ? '—' : int(l.have)) + ' · EMPTIES' : need === 0 ? 'NONE' : '—', l.have != null && need && l.have < need ? 'destructive' : null);
      h.chain.set(refusal() || 'NOT CHECKED', refusal() ? 'destructive' : 'hint');
    };
    const drawTypes = () => {
      const list = o.types(ambit);
      if (!list.some(x => x.name === type)) type = list[0] ? list[0].name : null;
      tHold.replaceChildren(list.length ? radioRow('build-' + ui.id + '-' + ambit, list.slice(0, 12).map(t => [t.name, K.up(K.structName(t.name))]), type, v => { type = v; read(); }) : K.L('NO TYPE FOR ' + K.up(ambit), 'hint'));
    };
    drawTypes(); paint();
    await read();
    if (!ui.alive()) return false;
    /* The chain refuses any build while the Command Ship is offline: the ticket offers the fix itself, live. */
    if (res && res.pv && res.pv.ok === false && res.pv.command_online === false && o.cmd && stateOf(o.cmd) === 'OFFLINE') return powerOnFirst(ui, { title: o.title, player: o.player, cmd: o.cmd, snap: o.snap, drop: o.drop });
    const aRow = o.ambits ? radioRow('build-ambit-' + ui.id, o.ambits.map(a => [a, K.up(a)]), ambit, v => { ambit = v; drawTypes(); read(); }) : null;
    const ok = await Shell.ticket({
      title: o.title, verb: 'BUILD', w: 380,
      rows: [aRow ? ['AMBIT', aRow] : null, ['WHERE', h.where], ['TYPE', tHold], ['IT DRAWS', h.draws], ['YOU HAVE', h.spare], ['BUILD LIMIT', h.limit], ['CHARGE', h.charge], ['THE PROOF', h.proof], ['SHIELD', h.shield], ['NEEDS', h.needs], ['THE CHAIN', h.chain], ['WHEN IT LANDS', 'SIGNED FOR YOU']],
      sign: async () => {
        if (!type) throw Error('No type picked.');
        if (refusal()) throw Error(refusal());
        const sl = slotNow();
        if (sl == null) throw Error(K.up(ambit) + ' IS FULL');
        return { message: told(await S.submitPlanetBuild({ player: o.player, type, ambit, slot: sl }), 'BUILD STARTED') };
      },
    });
    if (ok && ui.alive()) { (o.drop || []).forEach(k => ui.R.drop(k)); ui.reload(); }
    return ok;
  }
  /* Why a hull cannot be built for want of a Command Ship. One that is only OFFLINE does not shut BUILD: its ticket
     offers POWER ON first. */
  const cmdShut = c => (!c ? 'NO COMMAND SHIP' : stateOf(c) === 'ONLINE' || stateOf(c) === 'OFFLINE' ? '' : 'COMMAND SHIP ' + stateOf(c));
  /* POWER ON <COMMAND SHIP> · N CHARGE: a build refused because the Command Ship is offline, its fix as the commit. */
  function powerOnFirst(ui, o) {
    const c = o.cmd, need = num(typeOf(o.snap, c).activate_charge);
    return structAct(ui, { player: o.player, title: o.title, act: 'activate', args: { struct_id: c.id }, charge: need, drop: o.drop,
      verb: 'POWER ON ' + c.id + (need ? ' · ' + need + ' CHARGE' : ''),
      rows: [['COMMAND SHIP', keepIds(c.id + ' · OFFLINE · NO BUILD STARTS', 'warning')], ['THEN', 'BUILD ONCE IT IS ONLINE']] });
  }
  function planetActs(ui, s, f) {
    const k = D(), id = ui.id, ore = num(s.stored_ore);
    if (f.mine) {
      ui.R.get('ground').catch(() => null).then(g => {
        if (!ui.alive()) return;
        const left = g && g.ore, drained = g && (g.status === 'complete' || left === 0);
        ui.acts([
          ['BUILD', () => ui.ctx.obj.setTab('structs')],
          ['RENAME', () => renamePlanetTicket(ui, s, f), null, 'Rename ' + K.placeText(id), signable('planetName') ? '' : NOT_YET],
          ['POWER OFF SEVERAL', () => ui.ctx.obj.setTab('structs')],
          ['EXPLORE AWAY', () => exploreTicket(ui, s, f), 'destructive', 'Explore away from ' + K.placeText(id), drained ? '' : left != null ? int(left) + ' ORE LEFT' : 'ORE LEFT NOT READ'],
        ]);
      });
      return;
    }
    const open = !f.rel.allied && !!f.ps && f.ps[0] === 'OPEN';
    if (shutRival(f, s)) {
      ui.R.get('roster').catch(() => []).then(rows => {
        if (!ui.alive()) return;
        const lead = siegeLead(rows);
        ui.acts([
          /* Primary, as its commit is: a siege destroys their Command Ship, nothing of ours. */
          ['SIEGE' + (ore != null ? ' · ' + int(ore) + ' ORE' : ''), () => siegeTicket(ui, id, lead), null, 'Siege ' + K.placeText(id)],
          ['TEST IN SIM', () => Shell.go('#sim/siege/' + id + (lead ? '/' + lead : ''))],
          ['WATCH', () => Shell.map(id)],
        ]);
      });
      return;
    }
    ui.acts([
      [open ? 'MOVE FLEET HERE · RAID' + (ore != null ? ' ' + int(ore) + ' ORE' : '') : 'MOVE FLEET HERE', () => (open ? raidTicket(ui, id) : S.accountContext().then(me => k.moveFleet(ui, s, f, me))), null, open ? 'Raid ' + K.placeText(id) : 'Move your fleet to ' + K.placeText(id)],
      ['WATCH', () => Shell.map(id)],
      ['TEST IN SIM', () => S.analyzeRaid(id)],
    ]);
  }
  function renamePlanetTicket(ui, s, f) {
    const fl = field('New name', '3\u201325 \u00b7 LETTERS DIGITS SPACES - _ \'');
    return chainTicket(ui, { act: 'planet_rename', args: () => ({ planet: ui.id, name: fl.value() }), title: 'RENAME ' + K.up(K.placeText(ui.id)), verb: 'RENAME', drop: ['st', 'state'], done: 'RENAMED', field: fl,
      rows: [['NOW', K.up(K.placeText(ui.id))], ['SEEN BY', 'EVERYONE'], ['CHARGE', 'NONE']] });
  }
  /* R10G: PlanetExplore's ReadinessCheck refuses a player who is offline (player_cache.go: online while load + structsLoad
     ≤ capacity + the station's connection share). Read from the player's and the station's chain records:
     {online: true | false | null, words} — words are the chain's own refusal. */
  async function onlineNow(pid) {
    const recOf = async id => { const a = await S.objectRecords([id]), r = ((a && a.records) || []).find(x => x && x.id === id); return r && r.record && !r.error ? r.record : null; };
    const rec = await recOf(pid).catch(() => null), g = (rec && rec.gridAttributes) || null, p = (rec && rec.Player) || {};
    const words = 'player (' + pid + ') is offline due to power';
    if (!g || num(g.capacity) == null || num(g.load) == null) return { online: null, words };
    const sub = isId(p.substationId, '4') ? p.substationId : '';
    const st = sub ? await recOf(sub).catch(() => null) : null, share = sub ? num(st && st.gridAttributes && st.gridAttributes.connectionCapacity) : 0;
    if (share == null) return { online: null, words };
    const over = num(g.load) + (num(g.structsLoad) || 0) - (num(g.capacity) + share);
    return { online: over <= 0, over: over > 0 ? over : 0, words };
  }
  /* Our own trouble is a warning, never the alarm tone. */
  const onlineRow = o => ['YOU ONLINE', o.online === true ? 'YES' : o.online === false ? 'NO · OFFLINE DUE TO POWER' : 'NOT READ', o.online === true ? 'primary' : 'warning'];
  /* The smallest struct of yours on this planet, online and not the Command Ship, whose draw (PassiveDraw, from the
     catalogue) covers what you are over by: powered off, you are online again (load + structsLoad ≤ capacity + share). */
  function shedPlan(s, owner, over, cat) {
    const list = standing(s).filter(u => u && u.owner === owner && u.online && u.built !== false && !u.is_command).map(u => ({ u, draw: passiveOf(cat, typeName(s, u)) })).filter(x => x.draw != null && x.draw >= over);
    list.sort((a, b) => a.draw - b.draw);
    return list[0] || null;
  }
  async function exploreTicket(ui, s, f) {
    const all = standing(s), visiting = Array.isArray(s.fleets) ? s.fleets.filter(x => x) : [];
    const ownP = await ui.R.get('owner').catch(() => null), own = (D().entityOf(ownP) || {}).fleetId || '';
    let can = false;
    try { can = await S.canExplore(f.owner); } catch (e) { can = false; }
    const on = await onlineNow(f.owner);
    if (!ui.alive()) return false;
    /* The fleets of others that stand here are sent away, each id held whole; your own comes along. */
    const sent = visiting.filter(x => x !== own);
    const rows = [['LEAVES', K.up(K.placeText(ui.id)) + ' · NO ORE LEFT'], ['DESTROYED', int(all.length) + ' PLANET STRUCTS', 'destructive'],
      ['SENT AWAY', sent.length ? keepIds(int(sent.length) + (sent.length === 1 ? ' FLEET · ' : ' FLEETS · ') + sent.slice(0, 4).join(' · ') + (sent.length > 4 ? ' · +' + (sent.length - 4) : '')) : 'NO FLEET'], ['YOUR FLEET', 'COMES ALONG'], onlineRow(on), ['NEW PLANET', 'FULL OF ORE', 'primary'], ['CHARGE', 'NONE']];
    if (on.online === false) {
      /* Offline: the fix is the live act in the commit's place, its plan on it (POWER OFF EXTRACTOR · 500 W), then EXPLORE. */
      const cat = on.over > 0 && signable('powerOff') ? await S.profiles().then(r => (r && Array.isArray(r.catalog) ? r.catalog : []), () => []) : [];
      if (!ui.alive()) return false;
      const plan = cat.length ? shedPlan(s, f.owner, on.over, cat) : null;
      if (!plan) return Shell.ticket({ title: 'EXPLORE AWAY', rows, refused: on.words });
      const nm = sname(s, plan.u), w = K.watts(plan.draw).textContent;
      return chainTicket(ui, { act: 'struct_power_off', args: { struct_ids: [plan.u.id] }, title: 'EXPLORE AWAY · YOU ARE OFFLINE', verb: K.up('POWER OFF ' + nm + ' · ' + w), drop: ['st', 'state'], done: 'POWERED OFF',
        rows: [onlineRow(on), ['OVER BY', K.watts(on.over), 'warning'], ['POWER OFF', keepIds(K.up(nm + ' ' + plan.u.id))], ['FREES', K.watts(plan.draw)], ['THEN', 'EXPLORE'], ['CHARGE', 'NONE']] });
    }
    if (!can) return Shell.ticket({ title: 'EXPLORE AWAY', rows, refused: 'THIS PLAYER CANNOT EXPLORE FROM HERE' });
    const ok = await Shell.ticket({ title: 'EXPLORE AWAY FROM ' + K.up(K.placeText(ui.id)), rows, verb: 'EXPLORE', tone: 'destructive', sign: async () => ({ message: told(await S.explorePlayer(f.owner), 'EXPLORING') }) });
    if (ok && ui.alive()) { ui.R.drop('st'); ui.R.drop('state'); ui.reload(); }
    return ok;
  }

  /* ── A player's other tabs: POWER · GUILD · ORDERS · IDENTITY ───────────── */
  function playerTab(ui, tab, HEAD) {
    const k = D(), id = ui.id, R = ui.R;
    R.def('roster', roster);
    const own = (profile, me, war, detail) => { const rel = k.relation(id, k.entityOf(profile), me, war, detail); return rel; };
    if (tab === 'power') return powerTab(ui, HEAD, own);
    if (tab === 'guild') return guildTab(ui, HEAD, own);
    if (tab === 'orders') return ordersTab(ui, HEAD, own);
    return identityTab(ui, HEAD, own);
  }
  const shutBody = (ui, words) => { ui.body.replaceChildren(K.empty(words)); ui.acts([]); };
  /* POWER: what they draw against their own capacity and their station's share; where it comes from and where it goes,
     by name (yours and your replicants'); their station; their charge; the draw over a day. */
  function powerTab(ui, HEAD, rel) {
    const k = D(), id = ui.id, R = ui.R;
    R.def('station', async () => { const p = k.entityOf(await R.get('profile')); return isId(p.substationId, '4') ? S.objectRecords([p.substationId]) : null; });
    R.def('stations', () => S.gridStations());
    R.def('chain', async () => { const answer = await S.objectRecords([id]), rec = ((answer && answer.records) || []).find(r => r && r.id === id); if (!rec) throw Error('No record returned.'); return rec; });
    const whose = async () => { const [me, detail] = await Promise.all([R.get('me').catch(() => null), R.get('detail').catch(() => null)]); return { self: !!me && me.player_id === id, yours: !!detail && detail.index != null }; };
    /* Where your power comes from (power_outlook.rs answers for the primary only; it falls back to the primary for any
       other subject, so its subject is checked), where yours and your replicants' goes (power_grid.rs), when yours runs short. */
    R.def('flows', async () => { if (!(await whose()).self) return null; const d = await S.powerLosses(id); return d && d.subject && d.subject.id === id ? d : null; });
    R.def('runs', async () => { const o = await whose(); return o.self || o.yours ? S.grid() : null; });
    R.def('outlook', async () => { if (!(await whose()).self) return null; const d = await S.powerOutlook(id); return d && d.subject && d.subject.id === id ? d.subject : null; });
    R.def('draw', async () => { const [a, b] = await recorded([{ source: 'stat', metric: 'load', subject: id }, { source: 'stat', metric: 'structs_load', subject: id }], DAY_S); return sumOf(a, b); });
    ui.body.append(ui.part('READING', HEAD.concat(['station?', 'stations?', 'chain?', 'flows?', 'runs?', 'outlook?', 'draw?']), (profile, me, war, detail, guilds, station, grid, chain, flows, runs, outlook, draw) => {
      const p = k.entityOf(profile), g = profile.entity.gridAttributes || {}, pw = k.powerOf(g, p, station), r = rel(profile, me, war, detail);
      const cap = pw.cap, load = pw.load, head = cap != null && pw.read ? cap - load : null;
      const sid = isId(p.substationId, '4') ? p.substationId : '', all = (grid && grid.stations) || [], st = sid ? all.find(x => x && x.id === sid) : null;
      const stName = x => { const o = all.find(y => y && y.id === x); return (o && said(o.name)) || x; };
      const last = num(g.lastAction), h = chain && num(chain.height), charge = last && h && h >= last ? h - last - 1 : null;
      const draw0 = k.big('DRAW' + (cap != null ? ' · OF ' + K.watts(cap).textContent : ''), pw.read ? K.watts(load) : '—', head != null && head < 0 ? 'destructive' : null, cap ? K.bar(Math.min(100, load / cap * 100), load > cap ? 'accent-destructive' : null) : null);
      const headroom = k.big('HEADROOM', head == null ? '—' : K.watts(Math.max(0, head)), head != null && head <= 0 ? 'warning' : 'primary');
      const stationBox = k.sec('STATION', sid ? K.tight(k.to(sid, (st && said(st.name)) || sid), K.sp(), K.L(sid, 'hint')) : K.kv('STATION', 'NONE', 'warning'),
        st && num(st.connections) != null ? K.kv('ON IT', int(st.connections)) : null, st && num(st.share_mw) != null ? K.kv('EACH GETS', K.watts(st.share_mw)) : null);
      const chargeBox = k.sec('CHARGE', K.kv('CHARGE', charge == null ? '—' : int(charge)), charge != null && charge >= 5 ? K.kv('BATTERY', 'FULL', 'primary') : null);
      /* COMES IN, by name: each generator and reactor you infused, your station's share. */
      const RANKED = { generator: 0, reactor: 1, share: 2 };
      const ins = flows ? (flows.losses || []).filter(l => l && num(l.power_mw) != null).sort((x, y) => (RANKED[x.kind] == null ? 3 : RANKED[x.kind]) - (RANKED[y.kind] == null ? 3 : RANKED[y.kind]) || num(y.power_mw) - num(x.power_mw)) : null;
      const inWord = l => (l.kind === 'generator' ? K.up(said(l.name) || 'FIELD GENERATOR') : l.kind === 'reactor' ? 'REACTOR ' + K.up(said(l.name) || l.id) : l.kind === 'share' ? K.up(stName(l.from || l.id)) + ' SHARE' : K.up(said(l.name) || l.id));
      const comes = k.sec('COMES IN', ...(ins && ins.length ? ins.slice(0, 5).map(l => { const row = K.kv(inWord(l), K.watts(num(l.power_mw))); row.dataset.from = l.id; return row; })
        : [K.kv('OWN CAPACITY', num(g.capacity) == null ? '—' : K.watts(num(g.capacity))), sid ? K.kv(K.up(stName(sid)) + ' SHARE', pw.cap != null && num(g.capacity) != null ? K.watts(pw.cap - num(g.capacity)) : '—') : null]),
        k.ruled(K.kv('OWN + SHARE', cap == null ? '—' : K.watts(cap), 'primary')));
      /* GOES OUT, by name: your structs, then each allocation you run by where it goes. */
      const outs = runs ? (runs.allocations || []).filter(a => a && a.source === id) : null;
      const goes = k.sec('GOES OUT', K.kv(r.self ? 'YOUR STRUCTS' : 'STRUCTS', num(g.structsLoad) == null ? '—' : K.watts(num(g.structsLoad))),
        ...(outs ? outs.slice(0, 5).map(a => { const row = K.kv(K.up(isId(a.destination, '4') ? stName(a.destination) : said(a.destination) || a.id), num(a.power_mw) == null ? '—' : K.watts(num(a.power_mw))); row.dataset.to = a.destination || ''; return row; })
          : [K.kv('ALLOCATIONS', num(g.load) == null ? '—' : K.watts(num(g.load)))]),
        outs && outs.length > 5 ? K.L((outs.length - 5) + ' MORE', 'hint') : null, k.ruled(K.kv('DRAW', pw.read ? K.watts(load) : '—')));
      const peak = peakOf(draw);
      const day = chartSec('DRAW · 24 H', draw, [K.kv('24 H PEAK', peak == null ? '—' : K.watts(peak)),
        outlook ? K.kv('RUNS SHORT', num(outlook.short_in_secs) == null ? 'NEVER' : 'IN ' + spanWords(num(outlook.short_in_secs)), num(outlook.short_in_secs) == null ? 'primary' : 'warning') : null]);
      ui.acts(r.self ? [['ADD POWER', () => addPowerTicket(ui, id), null, 'Add power to your station', sid ? (head != null && head <= 0 ? 'NO SPARE POWER' : '') : 'ON NO STATION'], ['MOVE TO STATION', () => moveStationTicket(ui, id, sid)]] : []);
      return [K.add(K.el('div', 'sx-dossier-readings'), [draw0, headroom]), k.cols('minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1fr)', [stationBox, chargeBox], [comes, goes], [day])];
    }));
  }
  /* ADD POWER: a new allocation from your spare to the station you are on, connected in the same act (mcp_grid_act allocate). */
  async function addPowerTicket(ui, playerId) {
    let profile;
    try { profile = await S.playerProfile(playerId); } catch (e) { return Shell.ticket({ title: 'ADD POWER', rows: [], refused: String((e && e.message) || e) }); }
    const p = D().entityOf(profile), sid = isId(p.substationId, '4') ? p.substationId : '';
    if (!sid) return Shell.ticket({ title: 'ADD POWER', rows: [], refused: 'ON NO STATION' });
    let mw = 0, pv = null, turn = 0;
    /* Typed with its unit (10 MW, 500 KW, 25 W); a bare number is megawatts. Power on the chain is milliwatts. */
    const parse = v => { const G = window.ConsoleGrid; if (G && G.parsePower) { const r = G.parsePower(v, 'MW'); return r ? r.mw : 0; } const n = Number(String(v).replace(/[^\d.]/g, '')); return n > 0 ? Math.round(n * 1e9) : 0; };
    const lines = K.col(), field = K.input('Power', 'POWER · 10 MW', '', v => { mw = parse(v); read(); });
    const read = async () => {
      const mine = ++turn;
      if (!(mw > 0)) { pv = null; return void lines.replaceChildren(); }
      let r = null, err = null;
      try { r = await S.gridPreview('allocate', { source: playerId, to: sid, power_mw: mw }); } catch (e) { err = e; }
      if (mine !== turn) return;
      pv = r;
      const e = (r && r.effect) || {}, out = [];
      if (e.source) out.push(K.kv('YOUR SPARE', K.tight(K.LN(K.watts(e.source.spare_mw)), K.L('→', 'hint'), K.LN(K.watts(e.source.spare_after_mw), 'primary'))));
      if (e.station) out.push(K.kv('EACH ON IT', K.tight(K.LN(K.watts(e.station.share_mw)), K.L('→', 'hint'), K.LN(K.watts(e.station.share_after_mw), 'primary'))));
      for (const x of (r && r.problems) || []) out.push(K.alert(K.up(x)));
      if (err) out.push(K.alert(K.up(String((err && err.message) || err))));
      lines.replaceChildren(...out);
    };
    const ok = await Shell.ticket({
      title: 'ADD POWER TO ' + sid, verb: 'ADD POWER', w: 320,
      rows: [['FROM', 'YOUR SPARE'], ['TO', sid], ['POWER', field], ['THEN', lines], ['IT RUNS', 'UNTIL YOU STOP IT'], ['CHARGE', 'NONE']],
      sign: async () => {
        if (!pv || pv.ok !== true) throw Error(((pv && pv.problems) || ['Name the power to add.']).join('. '));
        const r = await S.gridAct('allocate', { source: playerId, to: sid, power_mw: mw }, pv.review_key);
        if (!r || r.ok !== true) throw Error((r && r.error) || 'Not confirmed.');
        return { message: 'POWER ADDED' };
      },
    });
    if (ok && ui && ui.alive()) { ui.R.drop('profile'); ui.R.drop('station'); ui.reload(); }
    return ok;
  }
  /* MOVE TO STATION: the stations you may join, your share before and after (mcp_grid_act move_players). */
  async function moveStationTicket(ui, playerId, now) {
    let g;
    try { g = await S.gridStations(); } catch (e) { return Shell.ticket({ title: 'MOVE TO STATION', rows: [], refused: String((e && e.message) || e) }); }
    if (!ui.alive()) return false;
    const list = ((g && g.stations) || []).filter(x => x && isId(x.id, '4') && x.id !== now && (x.ours || x.yours || x.may_join)).slice(0, 8);
    if (!list.length) return Shell.ticket({ title: 'MOVE TO STATION', rows: [['NOW', now || 'NONE']], refused: 'NO STATION YOU MAY JOIN' });
    let to = list[0].id, pv = null, turn = 0;
    const lines = K.col();
    const read = async () => {
      const mine = ++turn;
      let r = null, err = null;
      try { r = await S.gridPreview('move_players', { station: to, players: [playerId] }); } catch (e) { err = e; }
      if (mine !== turn || !ui.alive()) return;
      pv = r;
      const e = (r && r.effect) || {}, out = [];
      if (e.station) out.push(K.kv('YOUR SHARE', K.tight(K.LN(K.watts(e.station.share_mw)), K.L('→', 'hint'), K.LN(K.watts(e.station.share_after_mw), 'primary'))));
      for (const x of (r && r.problems) || []) out.push(K.alert(K.up(x)));
      if (err) out.push(K.alert(K.up(String((err && err.message) || err))));
      lines.replaceChildren(...out);
    };
    const pick = radioRow('station-' + playerId, list.map(x => [x.id, K.up((said(x.name) || x.id) + ' · ' + x.id + (num(x.share_mw) != null ? ' · EACH ' + K.watts(x.share_mw) : ''))]), to, v => { to = v; read(); });
    read();
    const ok = await Shell.ticket({
      title: 'MOVE TO STATION', verb: 'MOVE', w: 340,
      rows: [['FROM', now || 'NONE'], ['STATIONS YOU MAY JOIN', pick], ['THEN', lines], ['CHARGE', 'NONE']],
      sign: async () => {
        if (!pv || pv.ok !== true) throw Error(((pv && pv.problems) || ['Not possible.']).join('. '));
        const r = await S.gridAct('move_players', { station: to, players: [playerId] }, pv.review_key);
        if (!r || r.ok !== true) throw Error((r && r.error) || 'Not confirmed.');
        return { message: 'MOVED' };
      },
    });
    if (ok && ui.alive()) { ui.R.drop('profile'); ui.R.drop('station'); ui.reload(); }
    return ok;
  }
  /* GUILD: their place in their guild (rank, joined, quiet for, station, the guild's token they hold and SEIZE), their
     power and home from the roster, a raid on them (WATCH · RALLY), what a new rank would lose and gain (the guild's
     rights, its stations' and its ladder), their rights on the guild by rank and by name, edited as a set (SAVE
     RIGHTS), their rights on each of its stations (TAKE BACK), the ladder they reach, and the acts an officer has on
     them: SET RANK · RANK AND RIGHTS (one act) · SAVE RIGHTS · STAND DOWN · RESET NAME · CHANGE THE OWNER · REMOVE.
     The guild is the player's own: yours, or one a founder account of yours owns or serves in, which then signs.
     Who may do what is access.rs's reading; a rank and rights in one act are guild_invite.rs's (mcp_member_set). */
  const RIGHTS = [['members', 'ADMIT AND REMOVE', 1 << 9], ['names', 'RENAME MEMBERS', 1 << 24], ['spend', 'SPEND THE TREASURY', 1 << 4], ['stake', 'STAKE THE TREASURY', 1 << 5],
    ['unstake', 'TAKE STAKE BACK', (1 << 6) | (1 << 7)], ['mint', 'MINT', 1 << 13], ['seize', 'SEIZE TOKENS', 1 << 12], ['power', 'GIVE ITS POWER', 1 << 8], ['build', 'BUILD STATIONS', 1 << 11],
    ['join_rules', 'JOIN RULES', 1 << 15], ['entry', 'ENTRY STATION', 1 << 16], ['profile', 'NAME AND PICTURE', 1 << 2], ['file', 'GUILD SERVER', 1 << 14], ['admin', 'ADMIN', 1 << 1]];
  /* A3: the rights a station has (access.rs STATION), and the guild's own ladder (guild_command.rs). */
  const ST_RIGHTS = [['connect', 'CONNECT'], ['give', 'GIVE POWER'], ['cap', 'CAP'], ['close', 'CLOSE'], ['cut', 'CUT']];
  const LADDER = [['rally', 'POST A RALLY'], ['direct', 'DIRECT THE CLUSTER'], ['publish', 'PUBLISH A PLAN']];
  /* A3: an invitation's rights words (guild_invite.rs RIGHTS) by the access.rs rights each covers whole. */
  const WORDS = [['members', ['members']], ['token', ['mint', 'seize', 'spend']], ['treasury', ['spend']], ['stations', ['entry']], ['join_rules', ['join_rules']], ['details', ['profile', 'file', 'names']], ['admin', ['admin']]];
  const EVERYONE = 1e6;
  const reachWord = r => (!r ? '—' : r >= EVERYONE ? 'EVERYONE' : r === 1 ? 'RANK 1' : 'RANK 1–' + int(r));
  const words = e => String((e && e.message) || e || 'Unavailable');
  /* A guild token's base units whole, every decimal place kept (535160 is 0.53516). */
  function units6(base) {
    const src = String(base == null ? '' : base).trim();
    if (!/^\d+$/.test(src)) return null;
    const w = src.padStart(7, '0'), whole = w.slice(0, -6).replace(/^0+(?=\d)/, ''), frac = w.slice(-6).replace(/0+$/, '');
    return Number(whole).toLocaleString('en-US') + (frac ? '.' + frac : '');
  }
  /* What is given and taken on a player and not yet signed, kept while the page redraws. */
  const PEND = new Map();
  const pendOf = id => { if (!PEND.has(id)) PEND.set(id, { give: new Set(), take: new Set(), rank: null }); return PEND.get(id); };

  /* ── A3: whose guild, and who of yours acts in it ───────────────────────
     Your founder accounts' guilds (mcp_held_guilds), as the Guild room reads them: one it owns, or failing that one an
     account of yours only serves in. Read again after a minute, and at once when a guild changes hands. A plain object
     by guild id, so a page compares two answers. */
  let heldRead = null, heldAt = 0;
  function heldGuilds() {
    if (!heldRead || Date.now() - heldAt > 60000) {
      heldAt = Date.now();
      heldRead = Promise.resolve().then(() => S.heldGuilds()).then(r => {
        const out = {}, add = (h, serves) => { if (h && isId(h.guild_id, '0') && !out[h.guild_id] && h.signs_as && isId(h.signs_as.id, '1') && (serves || h.signs_as.kind === 'founder')) out[h.guild_id] = { id: h.signs_as.id, label: said(h.signs_as.label) || h.signs_as.id, serves }; };
        for (const h of (r && r.guilds) || []) add(h, false);
        for (const h of (r && r.serves) || []) add(h, true);
        return out;
      }, () => { heldRead = null; return {}; });
    }
    return heldRead;
  }
  window.addEventListener('sx-guilds-changed', () => { heldRead = null; });
  /* The guild a player's GUILD tab is about and who acts there: you in your own; a founder account of yours in one it
     owns or serves in (it signs); null when none of yours is in it. */
  async function guildContext(R) {
    const [profile, me] = await Promise.all([R.get('profile'), R.get('me').catch(() => null)]);
    const p = D().entityOf(profile), gid = isId(p.guildId, '0') ? p.guildId : '';
    if (!gid) return null;
    if (me && me.guild_id === gid) return { gid, own: true, signer: null, actor: me.player_id || null, label: null, serves: false };
    const f = (await heldGuilds())[gid];
    return f ? { gid, own: false, signer: f.id, actor: f.id, label: f.label, serves: f.serves } : null;
  }
  /* A press on the page that is not one of its ACTIONS: its failure said at the foot, in the backend's words. */
  const run = (ui, fn) => async () => { if (ui.status) ui.status.replaceChildren(); try { await fn(); } catch (e) { if (ui.alive() && ui.status) ui.status.replaceChildren(K.failed(e)); } };
  /* The rights words that hold whole in a set of access.rs keys; their flags. */
  const wordsIn = set => WORDS.filter(w => w[1].every(k => set.has(k))).map(w => w[0]);
  const bitsOf = keys => keys.reduce((a, key) => a | ((RIGHTS.find(x => x[0] === key) || [])[2] || 0), 0);
  const wordKeys = list => list.flatMap(w => (WORDS.find(x => x[0] === w) || [null, []])[1]);
  /* Whether a rank and the rights picked on the table go out as ONE act (mcp_member_set): the invitation's words that
     hold whole after the change, and that act leaving exactly the rights the table asks for. */
  function oneAct(held, pend) {
    const want = new Set([...held, ...pend.give]); pend.take.forEach(k => want.delete(k));
    const W = wordsIn(want), had = wordsIn(held), hb = bitsOf([...held]), wb = bitsOf(wordKeys(W));
    const take = bitsOf(wordKeys(had.filter(w => !W.includes(w)))) & ~wb, after = (hb | (wb & ~hb)) & ~take;
    const got = new Set(RIGHTS.filter(x => (after & x[2]) === x[2]).map(x => x[0]));
    return got.size === want.size && [...want].every(k => got.has(k)) ? { rights: W } : { shut: 'NOT ONE ACT' };
  }

  /* A rank change's account, by group: [[label, the list whole, tone]] (LOSES BY RANK · ON STATIONS · LADDER). */
  const WEIGH_GROUPS = [['rank', 'BY RANK'], ['station', 'ON STATIONS'], ['ladder', 'LADDER']];
  const weighRows = (w, side, word, tone) => WEIGH_GROUPS.filter(([g]) => w.by[g][side].length).map(([g, label]) => [word + ' ' + label, w.by[g][side].join(' · '), tone]);
  /* A label over a value that wraps whole (a list of rights): never cut, never past its box. */
  function kvw(label, value, tone) {
    const v = K.L(value, tone || null); v.classList.add('ds-wrap');
    const r = K.col(K.L(label, 'hint'), v); r.classList.add('sx-flush', 'ds-kvw'); r.dataset.kv = label;
    return r;
  }
  function guildTab(ui, HEAD, rel) {
    const k = D(), id = ui.id, R = ui.R;
    const gc = () => R.get('gctx');
    R.def('gctx', () => guildContext(R));
    R.def('member', async () => { const c = await gc(); return c ? { gid: c.gid, roster: await S.guildMembers(c.gid).catch(() => null) } : null; });
    R.def('acc', async () => { const c = await gc(); return c ? S.access(c.gid) : null; });
    R.def('holders', async () => { const c = await gc(); return c ? S.tokenHolders(c.gid) : null; });
    R.def('banks', () => S.guildBanks());
    /* Their rank and rights as mcp_member_set would change them: read at the entry rank with no rights, so `rights_now`
       is what a rank alone must carry (nothing is signed by reading it). */
    R.def('standing', async () => {
      const [c, me] = await Promise.all([gc(), R.get('me').catch(() => null)]);
      if (!c || (me && me.player_id === id)) return null;
      const acc = await R.get('acc').catch(() => null), v = await S.memberPreview(c.gid, id, num(acc && acc.entry_rank) || 101, []);
      return v && v.guild === c.gid && v.player === id && Array.isArray(v.rights_now) ? v : null;
    });
    /* The ladder and the rally: the guild you serve in, or (Z) one a founder account of yours owns or serves in, read
       as that account (guild_command.rs answers for it; its rally posts go out through that account's session). */
    R.def('cmd', async () => {
      const c = await gc();
      if (!c) return null;
      const v = await S.guildCommand(c.gid);
      return v && v.guild === c.gid && v.me && (c.own || v.me.player === c.actor) ? v : null;
    });
    ui.body.append(ui.part('READING', HEAD.concat(['gctx?', 'member?', 'acc?', 'holders?', 'banks?', 'standing?', 'cmd?']), (profile, me, war, detail, guilds, gcx, mem, acc, holders, banks, standing, cmd) => {
      const r = rel(profile, me, war, detail), p = k.entityOf(profile);
      if (!isId(p.guildId, '0')) { ui.acts([]); return K.empty(r.self ? 'YOU ARE IN NO GUILD' : 'IN NO GUILD'); }
      if (!gcx || gcx.gid !== p.guildId) { ui.acts([]); return K.empty('NOT IN YOUR GUILD'); }
      const gid = gcx.gid, founder = gcx.own ? null : gcx, actor = gcx.actor;
      const rank = num(p.guildRank), name = K.up(said(p.name) || id), pend = pendOf(id);
      const list = mem && mem.roster && Array.isArray(mem.roster.members) ? mem.roster.members : [];
      const row = list.find(m => m && m.player_id === id) || null, actorRow = list.find(m => m && actor && m.player_id === actor) || null;
      const actorRank = actorRow && num(actorRow.rank) != null ? num(actorRow.rank) : null;
      const pg = profile.guild || {}, gname = ((pg.guild_id === gid || pg.id === gid) && said(pg.name)) || (guilds && gid && guilds.get(gid)) || (acc && said(acc.name)) || gid || '';
      const bank = ((banks && banks.banks) || []).find(x => x && x.guild_id === gid), coin = K.up(said(bank && bank.token_name) || 'TOKEN');
      const holding = holders && Array.isArray(holders.holders) ? holders.holders.find(h => h && h.kind === 'player' && h.id === id) : null;
      const quiet = row && num(row.quiet_blocks) != null && mem.roster && num(mem.roster.block_secs) ? num(row.quiet_blocks) * num(mem.roster.block_secs) : null;
      const owner = !!acc && acc.owner === id;
      /* The account that acts owns the guild (you, or your founder): it may set any rank. */
      const actorOwns = acc ? !!actor && acc.owner === actor : !!founder && !founder.serves;
      const above = !r.self && !actorOwns && actorRank != null && rank != null && rank <= actorRank;
      const entry = num(acc && acc.entry_rank) || 101;
      const rules = (acc && acc.rights) || {}, byName = acc && Array.isArray(acc.names) ? acc.names.find(n => n && n.player === id) : null;
      const has = key => !!byName && (key === 'admin' ? !!byName.admin : Array.isArray(byName.rights) && byName.rights.includes(key));
      const heldKeys = new Set(RIGHTS.map(x => x[0]).filter(has));
      const rightsNow = standing ? standing.rights_now : null;
      const mayEdit = !r.self && !owner && !!acc && !!acc.setter && acc.setter.held === true;
      const editRank = !r.self && !above && !owner && rank != null && !!acc;
      const badge = owner ? K.B('OWNER', 'solid') : byName && byName.admin ? K.B('ADMIN', 'solid') : null;
      if (badge) badge.dataset.badge = owner ? 'owner' : 'admin';
      const ownerDoor = !r.self && !owner && actorOwns ? K.name(K.link('CHANGE THE OWNER', run(ui, () => ownerTicket(ui, gid, id, name)), 'destructive'), 'Make ' + name + ' the owner of ' + K.up(gname)) : null;
      const place = k.sec('IN ' + K.up(gname || 'YOUR GUILD'), badge ? K.tight(badge) : null, founder ? K.kv('SIGNS AS', K.up(founder.label)) : null,
        K.kv('RANK', rank == null ? '—' : int(rank) + (owner ? ' · OWNER' : '')), row && said(row.joined) ? K.kv('JOINED', K.up(row.joined)) : null,
        quiet != null ? K.kv('QUIET FOR', quiet < 600 ? 'NOW' : spanWords(quiet), quiet >= 7 * 86400 ? 'warning' : null) : null,
        isId(p.substationId, '4') ? K.kv('STATION', k.to(p.substationId, p.substationId)) : null,
        holders ? K.tight(K.L(coin + ' HELD', 'hint'), K.sp(), K.L(holding ? units6(holding.amount) || '—' : '0', holding ? 'primary' : 'hint'),
          holding && !r.self && Number(holding.amount) > 0 ? K.name(K.link('SEIZE', () => seizeTicket(ui, gid, id, name, holding, coin), 'destructive'), 'Seize the ' + coin + ' ' + name + ' holds') : null) : null,
        ownerDoor ? K.tight(ownerDoor) : null);
      place.dataset.sec = 'IN THE GUILD';
      /* POWER and HOME, from the guild's roster (the chain's online rule as the roster read it). */
      const hm = row ? num(row.headroom_mw) : null;
      const state = !row ? null : row.online === true ? ['POWERED', 'primary'] : row.online === false ? ['SHORT OF POWER', 'destructive'] : ['NOT READ', 'hint'];
      const powerSec = row ? k.sec('POWER', K.kv('STATE', state[0], state[1]), hm != null && hm < 0 ? K.kv('SHORT BY', K.watts(-hm), 'destructive') : K.kv('SPARE', hm == null ? '—' : K.watts(hm), hm == null ? null : 'primary')) : null;
      const planetId = row && isId(row.planet_id, '2') ? row.planet_id : isId(p.planetId, '2') ? p.planetId : '';
      const fleetId = row && isId(row.fleet_id, '9') ? row.fleet_id : isId(p.fleetId, '9') ? p.fleetId : '';
      if (planetId && K.places && K.places.setOwner && said(p.name)) K.places.setOwner(planetId, id, said(p.name));
      const whose = said(p.name) || id;
      const homeSec = k.sec('HOME', K.kv('PLANET', planetId ? k.to(planetId, K.placeText(planetId)) : '—'), K.kv('FLEET', fleetId ? k.to(fleetId, whose + ' FLEET') : '—'));
      /* A raid on their planet, as the roster read it live: who, their fleet, how long ago; WATCH · RALLY. */
      const ua = row && row.under_attack && typeof row.under_attack === 'object' ? row.under_attack : null;
      const mayRally = !!(cmd && cmd.me && cmd.me.rights && cmd.me.rights.rally === true && cmd.rally_room_id && isId(cmd.me.player, '1'));
      /* Z2: the open rally that covers this raid: ANSWER and CLAIM its target, as the account Guild command reads as (your
         founder's own session in its guild, S.answerRallyAs / S.claimRaidAs). */
      const covering = ua && planetId && cmd && Array.isArray(cmd.rallies) && window.ConsoleOpenRaidRally ? window.ConsoleOpenRaidRally(cmd.rallies, id, planetId, ua) : null;
      const rallyBits = covering && isId(cmd.me && cmd.me.player, '1') ? rallyActs(ui, gid, cmd, covering, name, said(ua.by_name)) : null;
      const attack = ua && planetId ? (() => {
        const by = isId(ua.by, '1') ? ua.by : '', byName = said(ua.by_name) || by;
        const s = k.sec('UNDER ATTACK', K.kv('RAIDED BY', by ? k.to(by, byName, 'destructive') : '—', 'destructive'), K.kv('FLEET', isId(ua.fleet, '9') ? k.to(ua.fleet, (byName || 'THEIR') + ' FLEET') : '—'),
          num(ua.observed_ms) ? K.kv('SEEN', K.ago(num(ua.observed_ms)) + ' AGO') : null,
          rallyBits ? rallyBits.rows : null,
          K.row(K.name(K.btn('WATCH', 'secondary', () => Shell.map(planetId)), 'Watch the raid on ' + K.placeText(planetId)), K.sp(),
            ...(rallyBits ? rallyBits.btns : [mayRally ? K.name(K.btn('RALLY', 'primary', run(ui, () => rallyTicket(ui, gid, cmd, Object.assign({}, row, { planet_id: planetId }), name))), 'Rally the guild to ' + name) : null])));
        s.classList.add('sx-bad'); s.dataset.sec = 'UNDER ATTACK';
        return s;
      })() : null;
      /* Their rights on the guild's stations, by rank and by name; TAKE BACK what they hold by name on one. */
      const stations = acc && Array.isArray(acc.stations) ? acc.stations.filter(s => s && isId(s.id, '4') && !s.error && s.rights) : [];
      const short = s => K.up(said(s.name) || s.id);
      const stationsSec = stations.length ? (() => {
        const rows = stations.map(s => {
          const by = ST_RIGHTS.filter(x => rank != null && (num((s.rights[x[0]] || {}).reach) || 0) >= rank).map(x => x[1]);
          const n = Array.isArray(s.names) ? s.names.find(x => x && x.player === id) : null;
          const named = n ? ST_RIGHTS.filter(x => Array.isArray(n.rights) && n.rights.includes(x[0])).map(x => x[1]).concat(n.admin ? ['ADMIN'] : []) : [];
          const cell = (l, tone) => { const c = K.L(l.length ? l.join(' · ') : '—', l.length ? tone : 'hint'); c.classList.add('el'); c.title = l.join(' · '); return c; };
          const back = named.length && !r.self && !owner && s.setter && s.setter.held === true ? K.name(K.link('TAKE BACK', run(ui, () => takeBackTicket(ui, s, id, name, n)), 'destructive'), 'Take back ' + name + '\'s rights on ' + short(s)) : null;
          return [k.to(s.id, short(s)), cell(by), cell(named, 'primary'), back || K.L('', 'hint')];
        });
        const sx = k.sec((r.self ? 'YOUR' : name + '\'S') + ' RIGHTS ON ITS STATIONS', K.table([['STATION', 30], ['BY RANK', 28], ['BY NAME', 26], ['', 16]], rows, { label: name + '\'s rights on the guild\'s stations' }));
        sx.dataset.sec = 'STATIONS';
        return sx;
      })() : null;
      /* The guild's ladder: who may post a rally, direct the Cluster, publish a plan, by rank. */
      const lad = cmd && cmd.ladder && LADDER.every(([key]) => Number.isInteger(cmd.ladder[key])) ? cmd.ladder : null;
      const ladderSec = lad ? (sx => { sx.dataset.sec = 'LADDER'; return sx; })(k.sec('LADDER', ...LADDER.map(([key, word]) => { const yes = rank != null && rank <= lad[key]; return K.kv(word, (yes ? 'YES' : 'NO') + ' · ' + reachWord(lad[key]), yes ? 'primary' : 'hint'); }))) : null;
      /* Rights on the guild: by rank (their rank against each right's reach) and by name. */
      const rightsSlot = K.col();
      const paintRights = () => {
        if (!acc) return K.put(rightsSlot, k.sec(name + '\'S RIGHTS', K.empty('NOT READ')));
        const label = x => (x[0] === 'mint' ? 'MINT ' + coin : x[1]);
        const cell = x => {
          const key = x[0], held = has(key), flip = set => () => { if (set.has(key)) set.delete(key); else set.add(key); paintRights(); paintActs(); };
          if (owner) return K.L('OWNER', 'hint');
          if (held) return pend.take.has(key) ? K.tight(K.L('TAKEN', 'warning'), mayEdit ? K.name(K.link('UNDO', flip(pend.take)), 'Keep ' + label(x)) : null)
            : K.tight(K.L('BY NAME'), mayEdit ? K.name(K.link('− TAKE', flip(pend.take), 'destructive'), 'Take ' + label(x) + ' from ' + name) : null);
          return pend.give.has(key) ? K.tight(K.L('GIVEN', 'primary'), K.name(K.link('UNDO', flip(pend.give)), 'Do not give ' + label(x)))
            : mayEdit ? K.name(K.link('+ GIVE', flip(pend.give)), 'Give ' + label(x) + ' to ' + name) : K.L('—', 'hint');
        };
        const how = x => { const reach = x[0] === 'admin' ? 0 : num((rules[x[0]] || {}).reach) || 0; return rank != null && reach >= rank ? reachWord(reach) : '—'; };
        const tbl = K.table([['RIGHT', 44], ['HOW', 24], ['NAME', 32]], RIGHTS.map(x => [label(x), K.L(how(x), how(x) === '—' ? 'hint' : null), cell(x)]), { label: name + '\'s rights on the guild' });
        const changes = [...pend.give].map(key => '+ ' + label(RIGHTS.find(x => x[0] === key))).concat([...pend.take].map(key => '− ' + label(RIGHTS.find(x => x[0] === key))));
        K.put(rightsSlot, (sx => { sx.dataset.sec = 'RIGHTS'; return sx; })(k.sec((r.self ? 'YOUR' : name + '\'S') + ' RIGHTS ON ' + K.up(gname || 'THE GUILD'), tbl,
          changes.length ? k.ruled(K.tight(K.L('CHANGES', 'hint'), (l => { l.classList.add('el'); l.title = changes.join(' '); return l; })(K.L(changes.join(' '), 'primary')))) : null,
          pend.give.has('admin') ? K.alert('ADMIN CAN CHANGE THE OWNER', 'warning') : null)));
      };
      /* What a rank would lose and gain: the guild's rights by rank, each station's, the ladder. */
      /* One account of a rank change, the same on the page and on every ticket that signs it: the whole list, in three
         groups (BY RANK on the guild, ON STATIONS, LADDER). loses/gains are the groups run together. */
      const weigh = next => {
        const by = { rank: { loses: [], gains: [] }, station: { loses: [], gains: [] }, ladder: { loses: [], gains: [] } };
        const put = (g, had, will, word) => { if (had && !will) by[g].loses.push(word); if (will && !had) by[g].gains.push(word); };
        if (rank != null) {
          for (const x of RIGHTS) { if (x[0] === 'admin') continue; const reach = num((rules[x[0]] || {}).reach) || 0; put('rank', reach >= rank, reach >= next, x[0] === 'mint' ? 'MINT ' + coin : x[1]); }
          for (const s of stations) for (const [key, word] of ST_RIGHTS) { const reach = num((s.rights[key] || {}).reach) || 0; put('station', reach >= rank, reach >= next, word + ' · ' + short(s)); }
          if (lad) for (const [key, word] of LADDER) put('ladder', rank <= lad[key], next <= lad[key], word);
        }
        const all = side => WEIGH_GROUPS.flatMap(([g]) => by[g][side]);
        return { loses: all('loses'), gains: all('gains'), by };
      };
      /* SET RANK: a rank picked; what it would lose and gain; whom it may remove; STAND DOWN. */
      const rankSlot = K.col();
      const paintRank = () => {
        if (!editRank) return K.put(rankSlot);
        const next = pend.rank == null ? rank : pend.rank, w = weigh(next);
        const step = K.step(next, 'New rank for ' + name, v => { pend.rank = Number(v) || rank; paintRank(); paintActs(); }, 1, Math.max(101, rank));
        /* Every right it would lose or gain, by group, each line whole (it wraps; nothing is folded into "+3"). */
        const some = (word, side, tone) => { const rows = weighRows(w, side, word, tone); return rows.length ? rows.map(([l, v, t2]) => kvw(l, v, t2)) : [K.kv(word, 'NOTHING', 'hint')]; };
        const officer = rank < entry || (!!rightsNow && rightsNow.length > 0);
        const down = officer && rightsNow ? K.tight(K.sp(), K.name(K.link('STAND DOWN', run(ui, () => standDown(ui, gid, id, name, entry)), 'destructive'), 'Stand ' + name + ' down to rank ' + entry + ' with no rights')) : null;
        K.put(rankSlot, (sx => { sx.dataset.sec = 'SET RANK'; return sx; })(k.sec('SET RANK' + (founder ? ' · AS ' + K.up(founder.label) : ''), K.tight(K.L('RANK ' + int(rank) + ' →', 'hint'), K.sp(), step),
          ...(next === rank ? [K.L('PICK ANOTHER RANK', 'hint')] : [...some('LOSES', 'loses', 'warning'), ...some('GAINS', 'gains', 'primary')]),
          K.kv('MAY REMOVE', next < entry ? 'RANK ' + int(next + 1) + ' AND WORSE' : 'NOBODY'), down)));
      };
      const paintActs = () => {
        if (r.self) {
          const sold = acc && num(acc.sold_to) != null ? num(acc.sold_to) > 0 : null;
          return ui.acts(gcx.own ? [['BUY A RANK', () => buyRankTicket(ui, gid, me, rank, entry, coin), null, 'Buy a rank in ' + K.up(gname), sold === false ? 'NOT SOLD' : '']] : []);
        }
        const n = pend.give.size + pend.take.size, why = above ? 'RANK ' + int(rank) + ' IS ABOVE YOURS' : !gid ? 'NO GUILD READ' : '';
        const picked = pend.rank != null && pend.rank !== rank, both = picked && n && mayEdit && editRank ? oneAct(heldKeys, pend) : null;
        /* Only the button that signs what is picked: RANK AND RIGHTS when both are (and go out as one act), SET RANK for
           a rank alone, SAVE RIGHTS for rights alone; with nothing picked, SET RANK (its ticket picks the rank). */
        const one = !!both && !both.shut;
        const setRank = ['SET RANK', () => rankTicket(ui, gid, p, rank, pend.rank, rightsNow, weigh), null, 'Set the rank of ' + name, why || (owner ? 'THE OWNER' : !rightsNow ? 'RANK NOT READ' : '')];
        const saveRights = ['SAVE RIGHTS', () => saveRightsTicket(ui, gid, gname, id, name, pend), null, 'Save ' + name + '\'s rights', !acc ? 'RIGHTS NOT READ' : !mayEdit ? (owner ? 'THE OWNER' : 'NOT YOURS TO SET') : !n ? 'NO CHANGES' : ''];
        ui.acts([
          one ? ['RANK AND RIGHTS', () => bothTicket(ui, gid, name, pend, both.rights, weigh), null, 'Set the rank and rights of ' + name + ' in one act', !rightsNow ? 'RANK NOT READ' : ''] : null,
          !one && (picked || !n) ? setRank : null,
          !one && n ? saveRights : null,
          ['RESET NAME', () => resetNameTicket(ui, p, me), null, 'Reset the name of ' + name, ''],
          ['REMOVE', () => removeChoice(ui, gid, gname, p, founder, me, byName), 'destructive', 'Remove ' + name + ' from the guild', why || (owner ? 'THE OWNER' : '')],
        ]);
      };
      paintRights(); paintRank(); paintActs();
      return k.cols('minmax(0, 1fr) minmax(0, 1.5fr)', [place, powerSec, homeSec, attack, rankSlot], [rightsSlot, stationsSec, ladderSec]);
    }));
  }
  /* SAVE RIGHTS: one right given alone is a grant (PermissionGrantOnObject); anything else is the rights held, changed,
     set in one act (PermissionSetOnObject, read fresh by the backend: the signer holds both the new and the old). */
  async function saveRightsTicket(ui, gid, gname, player, name, pend) {
    const pick = keys => RIGHTS.filter(x => keys.has(x[0])), give = pick(pend.give), take = pick(pend.take), sum = l => l.reduce((n, x) => n + x[2], 0);
    if (!give.length && !take.length) return Shell.ticket({ title: 'SAVE RIGHTS', rows: [], refused: 'NO CHANGES' });
    const one = give.length === 1 && !take.length;
    const rows = [['ON', K.up(gname || gid)], ['PLAYER', name + ' ' + player], give.length ? ['GIVES', give.map(x => x[1]).join(' · '), 'primary'] : null, take.length ? ['TAKES', take.map(x => x[1]).join(' · '), 'warning'] : null,
      pend.give.has('admin') ? ['ADMIN CAN CHANGE THE OWNER', '', 'warning'] : null, ['CHARGE', 'NONE']];
    const after = () => { pend.give.clear(); pend.take.clear(); };
    return chainTicket(ui, one ? { act: 'object_grant_rights', args: { object: gid, player, permissions: String(give[0][2]) }, title: 'SAVE ' + name + '\'S RIGHTS', verb: 'SAVE', rows, skip: ['ON', 'PLAYER'], drop: ['acc', 'standing'], done: 'SAVED', after }
      : { act: 'object_rights_change', args: { object: gid, player, give: String(sum(give)), take: String(sum(take)) }, title: 'SAVE ' + name + '\'S RIGHTS', verb: 'SAVE', rows, skip: ['ON', 'PLAYER', 'GIVES', 'TAKES'], drop: ['acc', 'standing'], done: 'SAVED', after });
  }
  /* RESET NAME: an officer renames a member (the chain's UGC check: the guild's rename right); the guild sees who. */
  function resetNameTicket(ui, p, me) {
    const fl = field('New name', '3–20 · LETTERS DIGITS - _');
    return chainTicket(ui, { act: 'player_rename', args: () => ({ player: ui.id, name: fl.value() }), title: 'RESET ' + K.up(said(p.name) || ui.id) + '\'S NAME', verb: 'RESET NAME', drop: ['profile'], done: 'RENAMED', field: fl,
      rows: [['NOW', K.up(said(p.name) || ui.id)], ['SEEN BY', 'EVERYONE'], me && said(me.name) ? ['THE GUILD SEES', 'RESET BY ' + K.up(me.name)] : null, ['CHARGE', 'NONE']] });
  }
  /* SEIZE: the guild's token a member holds, taken and burned (GuildBankConfiscateAndBurn, R's signer). */
  function seizeTicket(ui, gid, player, name, holding, coin) {
    return chainTicket(ui, { act: 'guild_confiscate', args: { guild: gid, from: player, amount: String(holding.amount) }, title: 'SEIZE ' + coin, verb: 'SEIZE', tone: 'destructive', drop: ['holders'], done: 'SEIZED',
      rows: [['FROM', name + ' ' + player, 'destructive'], ['HOLDS', (units6(holding.amount) || '—') + ' ' + coin], ['IT IS', 'BURNED FOR GOOD', 'destructive']] });
  }
  /* After a rank or rights act: what it changed is read again. */
  const reread = ui => { ['profile', 'member', 'acc', 'standing', 'gctx'].forEach(key => ui.R.drop(key)); ui.reload(); };
  /* SET RANK: the rank alone, in one act (mcp_member_set: the rank picked, the rights they hold now carried as they
     are). Read as it is picked; the act signs exactly what that read listed, by the account the backend names. */
  async function rankTicket(ui, gid, p, rank, start, rightsNow, weigh) {
    if (!Array.isArray(rightsNow)) return Shell.ticket({ title: 'SET RANK', rows: [], refused: 'RANK NOT READ' });
    let next = start != null ? start : rank == null ? 101 : rank, pv = null, turn = 0;
    const lines = K.col();
    const read = async () => {
      const mine = ++turn;
      let v = null, err = null;
      try { v = await S.memberPreview(gid, ui.id, next, rightsNow); } catch (e) { err = e; }
      if (mine !== turn || !ui.alive()) return;
      if (!err && (!v || v.guild !== gid || v.player !== ui.id || !Array.isArray(v.messages))) err = Error('The change could not be read.');
      pv = err ? null : v;
      const w = weigh ? weigh(next) : { loses: [], gains: [] }, out = [];
      if (next !== rank) for (const [side, word, tone] of [['loses', 'LOSES', 'warning'], ['gains', 'GAINS', 'primary']]) { const rows = w.by ? weighRows(w, side, word, tone) : []; if (rows.length) rows.forEach(([l, v, t2]) => out.push(kvw(l, v, t2))); else out.push(K.kv(word, 'NOTHING', 'hint')); }
      if (pv) out.push(K.kv('SIGNED BY', K.up(said(pv.signer_label) || pv.signer || '—')));
      for (const x of (pv && pv.problems) || []) out.push(K.alert(K.up(String(x))));
      if (pv && pv.ok === true && !pv.messages.length) out.push(K.L('NOTHING TO CHANGE', 'hint'));
      if (err) out.push(K.alert(K.up(words(err))));
      lines.replaceChildren(...out);
    };
    const step = K.step(next, 'Rank', v => { next = Number(v) || next; read(); }, 1, 101);
    read();
    const ok = await Shell.ticket({
      title: 'SET RANK · ' + K.up(said(p.name) || ui.id), verb: 'SET RANK', w: 340,
      rows: [['NOW', rank == null ? '—' : 'RANK ' + int(rank)], ['RANK', step], ['THEN', lines], ['CHARGE', 'NONE']],
      sign: async () => {
        if (!pv) throw Error('Rank preview unavailable.');
        if (pv.ok !== true) throw Error((pv.problems || []).join('; ') || 'Refused.');
        if (!pv.messages.length) throw Error('Nothing to change.');
        const r = await S.memberSet({ guild: gid, player: ui.id, rank: next, rights: rightsNow, reviewed: pv.messages });
        if (r && r.ok === false) throw Error(r.error || 'Not confirmed.');
        return { message: 'RANK SET' };
      },
    });
    if (ok && ui.alive()) { pendOf(ui.id).rank = null; reread(ui); }
    return ok;
  }
  /* RANK AND RIGHTS: the rank picked and the rights the table asks for, in ONE act (mcp_member_set, invites.js's
     ticket: what it gives and takes back, by whom, ADMIN's warning). */
  async function bothTicket(ui, gid, name, pend, rights, weigh) {
    const I = window.GuildInvites;
    if (!I || !I.setMember) return Shell.ticket({ title: 'RANK AND RIGHTS', rows: [], refused: 'NOT AVAILABLE' });
    /* The same complete account as SET RANK (#67): what the new rank loses and gains, group by group. */
    const w = weigh && pend.rank != null ? weigh(pend.rank) : null, weighs = [];
    if (w && w.by) for (const [side, word, tone] of [['loses', 'LOSES', 'warning'], ['gains', 'GAINS', 'primary']]) weighs.push(...weighRows(w, side, word, tone));
    const ok = await I.setMember({ guild: gid, player: ui.id, rank: pend.rank, rights, weighs, title: 'Rank and rights · ' + name, verb: 'SET' });
    if (ok && ui.alive()) { pend.give.clear(); pend.take.clear(); pend.rank = null; reread(ui); }
    return ok;
  }
  /* STAND DOWN: the entry rank and no rights, in one act. */
  async function standDown(ui, gid, player, name, entry) {
    const I = window.GuildInvites;
    if (!I || !I.setMember) return Shell.ticket({ title: 'STAND DOWN', rows: [], refused: 'NOT AVAILABLE' });
    const ok = await I.setMember({ guild: gid, player, rank: entry, rights: [], title: 'Stand down · ' + name, verb: 'STAND DOWN', tone: 'destructive' });
    if (ok && ui.alive()) { const pend = pendOf(player); pend.give.clear(); pend.take.clear(); pend.rank = null; reread(ui); }
    return ok;
  }
  /* CHANGE THE OWNER to this member: whose account it is (mcp_invite_lookup), then the owner ticket in place
     (invites.js: what goes with the guild, the name typed; you stay on as an officer). */
  async function ownerTicket(ui, gid, player, name) {
    const I = window.GuildInvites, title = 'CHANGE THE OWNER';
    let look;
    try { look = await S.inviteLookup(gid, player); } catch (e) { return Shell.ticket({ title, rows: [['TO', name + ' ' + player]], refused: words(e) }); }
    if (!ui.alive()) return false;
    const h = look && Array.isArray(look.hits) ? look.hits.find(x => x && x.player === player) : null;
    const refused = !h ? said(look && look.why) || 'NOT READ' : !h.member ? 'NOT A MEMBER' : h.owns ? 'OWNS ' + h.owns : h.shared ? 'HELD BY MORE THAN ONE PLAYER' : !I || !I.changeOwner ? 'NOT AVAILABLE' : null;
    if (refused) return Shell.ticket({ title, rows: [['TO', name + ' ' + player]], refused: K.up(refused) });
    const ok = await I.changeOwner({ guild: gid, player, holder: isId(h.holder, '1') ? h.holder : player, stay: true });
    if (ok && ui.alive()) reread(ui);
    return ok;
  }
  /* BUY A RANK (yours): the price for the rank picked (terminal_rank_quote), bought with the guild's token. */
  async function buyRankTicket(ui, gid, me, rank, entry, coin) {
    let target = Math.max(1, (rank != null ? rank : entry) - 1), q = null, turn = 0;
    const lines = K.col();
    const read = async () => {
      const mine = ++turn; q = null;
      lines.replaceChildren(K.loading('READING THE PRICE'));
      let v = null, err = null;
      try { v = await S.guildRankQuote(gid, target); } catch (e) { err = e; }
      if (mine !== turn || !ui.alive()) return;
      if (!err && (!v || v.guild_id !== gid || v.target_rank !== target || typeof v.price !== 'string')) err = Error('Rank quote does not match this guild.');
      if (err) return lines.replaceChildren(K.alert(K.up(words(err))));
      q = v;
      const unit = K.up(said(v.denom_info && v.denom_info.display_name) || coin || 'TOKENS');
      lines.replaceChildren(...[K.kv('PRICE', (units6(v.price) || '—') + ' ' + unit, 'primary'), K.kv('YOU HOLD', (units6(v.balance) || '—') + ' ' + unit), v.refusal ? K.alert(K.up(String(v.refusal))) : null].filter(Boolean));
    };
    const step = K.step(target, 'Target rank', v => { target = Number(v) || target; read(); }, 1, 101);
    read();
    const ok = await Shell.ticket({
      title: 'BUY A RANK', verb: 'BUY', w: 320,
      rows: [['NOW', rank == null ? '—' : 'RANK ' + int(rank)], ['RANK', step], ['THEN', lines]],
      sign: async () => {
        if (!q) throw Error('Rank quote unavailable.');
        if (q.ok !== true) throw Error(q.refusal || 'Refused.');
        const r = await S.guildRankPurchase({ guildId: gid, operator: me && me.player_id, quote: q });
        return { message: r && r.tx && r.tx !== '(pending)' ? 'SENT · ' + String(r.tx).slice(0, 12) : 'SENT · CONFIRMATION PENDING' };
      },
    });
    if (ok && ui.alive()) reread(ui);
    return ok;
  }
  /* What they hold by name on the guild, which a removal leaves with them. */
  const keptWords = byName => (byName ? RIGHTS.filter(x => (x[0] === 'admin' ? byName.admin : Array.isArray(byName.rights) && byName.rights.includes(x[0]))).map(x => x[1]) : []);
  /* Z: REMOVE, with the rights they hold by name on the guild and its stations taken back in the SAME signature
     (chain_acts.rs member_remove: the kick and a revoke on each object, one transaction). The ticket's box, on by
     default, chooses it over the plain kick; with nothing of theirs the remover may take, it is the plain kick. */
  async function removeChoice(ui, gid, gname, p, founder, me, byName) {
    let pv = null;
    try { pv = await chainPreview('member_remove', { guild: gid, player: ui.id }); } catch (e) { pv = null; }
    if (!ui.alive()) return false;
    /* The keeper's refusal (rank, the owner, membership) in its words, before anything is signed. */
    if (pv && pv.ok === false && (pv.problems || []).length) return Shell.ticket({ title: 'REMOVE FROM THE GUILD', rows: (pv.rows || []).filter(r => Array.isArray(r) && r[0] != null && !['TAKES BACK', 'KEEPS'].includes(String(r[0]).toUpperCase())).map(r => [r[0], r[1] == null ? '—' : String(r[1]), r[2] || null]), refused: problemOf(pv) });
    const n = pv && pv.ok === true && pv.player === ui.id && pv.guild === gid && Number(pv.rights_taken) > 0 ? Number(pv.rights_taken) : 0;
    if (!n) return founder ? removeAsTicket(ui, gid, gname, p, founder, me, byName) : removeTicket(ui, gid, p, byName);
    let take = true;
    const flips = [];
    const said2 = (e, word) => word + ' · ' + K.up(said(e.name) || e.object) + ': ' + K.up(e.words);
    const line = (e, kept) => { const w = K.el('span', 'ln'); w.dataset.taken = kept ? 'kept' : 'taken'; if (kept) w.append(K.L(said2(e, 'KEPT'), 'hint')); else flips.push([w, e]); return ['BY NAME', w]; };
    const paint = () => { for (const [w, e] of flips) w.replaceChildren(take ? K.L(said2(e, 'TAKEN BACK'), 'warning') : K.L(said2(e, 'KEPT'), 'hint')); };
    const box = K.chk('TAKE BACK THEIR ' + int(n) + (n === 1 ? ' RIGHT' : ' RIGHTS') + ' TOO', true, v => { take = v; paint(); });
    box.dataset.takeBack = 'rights';
    const mine = (pv.rows || []).filter(r => Array.isArray(r) && r[0] != null && !['TAKES BACK', 'KEEPS', 'CHARGE'].includes(String(r[0]).toUpperCase())).map(r => [r[0], r[1] == null ? '—' : String(r[1]), r[2] || null]);
    const rows = mine.concat((pv.taken || []).map(e => line(e, false)), (pv.kept || []).map(e => line(e, true)), [['RIGHTS', box], ['CHARGE', 'NONE']]);
    paint();
    const ok = await Shell.ticket({ title: 'REMOVE FROM THE GUILD', rows, verb: 'REMOVE', tone: 'destructive', w: 340, note: (pv.warnings || [])[0] || null,
      sign: async () => {
        if (take) {
          const r = await chainSign('member_remove', { guild: gid, player: ui.id }, pv.review_key);
          if (r && r.ok === false) throw Error(r.error || problemOf(r));
          return { message: 'REMOVED · RIGHTS TAKEN BACK' };
        }
        if (founder) {
          const k = await S.guildPreview(gid, 'kick', { player: ui.id }, founder.signer);
          if (!k || k.ok !== true) throw Error(((k && k.problems) || []).join('; ') || 'Refused.');
          const r = await S.guildApply({ guildId: gid, operator: me && me.player_id, action: 'kick', args: { player: ui.id }, preview: k, signer: founder.signer });
          return { message: r && r.tx && r.tx !== '(pending)' ? 'REMOVED · ' + String(r.tx).slice(0, 12) : 'SENT · CONFIRMATION PENDING' };
        }
        const r = await invoke('mcp_ticket_sign', { act: 'guild_kick', args: { guild: gid, player: ui.id } });
        if (r && r.ok === false) throw Error((r.refusal && (r.refusal.words || r.refusal)) || r.error || 'Not sent.');
        return { message: told(r && r.result, 'REMOVED') };
      } });
    if (ok && ui.alive()) reread(ui);
    return ok;
  }
  async function removeTicket(ui, gid, p, byName) {
    let pv = null;
    try { pv = await S.previewTransfer('guild_kick', { guild: gid, player: ui.id }); } catch (e) { pv = { refusal: { words: String((e && e.message) || e) } }; }
    if (!ui.alive()) return false;
    const kept = keptWords(byName);
    const rows = [['PLAYER', K.up(said(p.name) || ui.id) + ' ' + ui.id], ['FROM', gid], ['THEIR RANK', num(p.guildRank) == null ? '—' : 'RANK ' + int(p.guildRank)], kept.length ? ['KEEPS BY NAME', kept.join(' · '), 'warning'] : null, ['CHARGE', 'NONE']];
    for (const e of ((pv && pv.effect) || []).slice(0, 4)) if (e && said(e.label) && typeof e.value === 'string') rows.push([K.up(e.label), K.up(e.value)]);
    if (pv && pv.refusal) return Shell.ticket({ title: 'REMOVE FROM THE GUILD', rows, refused: String(pv.refusal.words || pv.refusal) });
    const ok = await Shell.ticket({ title: 'REMOVE FROM THE GUILD', rows, verb: 'REMOVE', tone: 'destructive',
      sign: async () => { const r = await invoke('mcp_ticket_sign', { act: 'guild_kick', args: { guild: gid, player: ui.id } }); if (r && r.ok === false) throw Error((r.refusal && (r.refusal.words || r.refusal)) || r.error || 'Not sent.'); return { message: told(r && r.result, 'REMOVED') }; } });
    if (ok && ui.alive()) reread(ui);
    return ok;
  }
  /* REMOVE in a guild a founder account of yours runs: the guild's own act, read and signed as that account
     (terminal_guild_admin_preview / terminal_guild_admin), as the Guild room's roster does. */
  async function removeAsTicket(ui, gid, gname, p, founder, me, byName) {
    const title = 'REMOVE FROM THE GUILD';
    let pv;
    try { pv = await S.guildPreview(gid, 'kick', { player: ui.id }, founder.signer); } catch (e) { return Shell.ticket({ title, rows: [], refused: words(e) }); }
    if (!ui.alive()) return false;
    const kept = keptWords(byName), as = (pv && pv.signed_as) || {};
    const rows = [['PLAYER', K.up(said(p.name) || ui.id) + ' ' + ui.id], ['FROM', K.up(gname || gid)], ['THEIR RANK', num(p.guildRank) == null ? '—' : 'RANK ' + int(p.guildRank)], kept.length ? ['KEEPS BY NAME', kept.join(' · '), 'warning'] : null,
      ['AS', K.up(said(as.as) || founder.label) + ' ' + (as.player_id || founder.signer)], ['CHARGE', 'NONE']];
    const refused = pv && pv.ok === true ? null : ((pv && pv.problems) || []).join('; ') || 'Refused.';
    const ok = await Shell.ticket({ title, rows, verb: 'REMOVE', tone: 'destructive', refused, note: [pv && pv.summary, ...((pv && pv.warnings) || [])].filter(Boolean).join(' · ') || null,
      sign: async () => {
        const r = await S.guildApply({ guildId: gid, operator: me && me.player_id, action: 'kick', args: { player: ui.id }, preview: pv, signer: founder.signer });
        return { message: r && r.tx && r.tx !== '(pending)' ? 'REMOVED · ' + String(r.tx).slice(0, 12) : 'SENT · CONFIRMATION PENDING' };
      } });
    if (ok && ui.alive()) reread(ui);
    return ok;
  }
  /* TAKE BACK on one station: every right they hold there by name, in one change (access.rs: previewed, then signed
     against that preview). */
  async function takeBackTicket(ui, st, player, name, held) {
    const sname = K.up(said(st.name) || st.id), title = 'TAKE BACK ON ' + sname;
    const keys = ST_RIGHTS.map(x => x[0]).filter(key => Array.isArray(held.rights) && held.rights.includes(key)).concat(held.admin ? ['admin'] : []);
    const changes = keys.map(right => ({ kind: 'name', object: st.id, player, right, on: false }));
    let pv;
    try { pv = await S.accessPreview(changes); } catch (e) { return Shell.ticket({ title, rows: [], refused: words(e) }); }
    if (!ui.alive()) return false;
    const lost = keys.map(key => (key === 'admin' ? 'ADMIN' : (ST_RIGHTS.find(x => x[0] === key) || [key, K.up(key)])[1]));
    const signs = ((pv && pv.signers) || []).map(x => K.up(said(x.label) || x.id || '')).filter(Boolean);
    const rows = [['STATION', sname + ' ' + st.id], ['PLAYER', name + ' ' + player], ['LOSES', lost.join(' · '), 'warning'], signs.length ? ['SIGNS', signs.join(', ')] : null, ['CHARGE', 'NONE']];
    const refused = pv && (pv.problems || []).length ? pv.problems.join('; ') : !pv || pv.ok !== true || typeof pv.review_key !== 'string' ? 'IT IS SO ALREADY' : null;
    const ok = await Shell.ticket({ title, rows, verb: 'TAKE BACK', tone: 'destructive', w: 340, refused, note: pv && (pv.warnings || []).length ? pv.warnings.join('. ') : null,
      sign: async () => { const r = await S.accessSet(changes, pv.review_key); if (!r || r.ok !== true) throw Error((r && r.error) || 'Not confirmed.'); return { message: 'TAKEN BACK' }; } });
    if (ok && ui.alive()) reread(ui);
    return ok;
  }
  /* RALLY: a raid on a member of the guild you serve in, called to the guild room (a guild message, nothing signed on
     the chain), as Guild ▸ Command's LIVE NOW does. */
  function rallyTicket(ui, gid, cmd, m, name) {
    const raid = m.under_attack || {}, au = cmd.audience || {};
    let calls = isId(raid.home, '2') ? 'raid' : 'watch';
    const pick = radioRow('rally-' + m.player_id, (isId(raid.home, '2') ? [['raid', 'RAID THEIR HOME']] : []).concat([['watch', 'WATCH']]), calls, v => { calls = v; });
    return Shell.ticket({
      title: 'RALLY THE GUILD', verb: 'POST RALLY', tone: 'destructive', w: 340,
      rows: [['ABOUT', name + ' · ' + K.up(K.placeText(m.planet_id))], ['RAIDED BY', isId(raid.by, '1') ? K.up(said(raid.by_name) || raid.by) + ' ' + raid.by : '—', 'destructive'], ['CALL FOR', pick],
        isId(raid.home, '2') ? ['THEIR HOME', K.up(K.placeText(raid.home))] : null, ['WHO HEARS', 'GUILD ROOM' + (num(au.members) == null ? '' : ' · ' + int(au.members))],
        cmd.signs_as ? ['POSTS AS', K.up(said(cmd.signs_as.label) || cmd.signs_as.id) + ' ' + cmd.signs_as.id] : null, ['SIGNS', 'NOTHING · A GUILD MESSAGE']],
      sign: async () => {
        const asks = calls === 'raid' ? ['raid', 'watch'] : ['watch'];
        /* Z: in a founder's guild the post goes out through that account's own session (S.postRallyAs). */
        const plan = { guildId: gid, operator: cmd.me.player, member: m.player_id, planet: m.planet_id, attacker: raid.by, fleet: raid.fleet, home: raid.home, observedRaid: raid, asks, note: '', direct: false };
        const r = cmd.signs_as && S.postRallyAs ? await S.postRallyAs(Object.assign(plan, { sessionKey: cmd.session_key })) : await S.postRally(plan);
        if (!r || !Array.isArray(r.posted) || !r.posted.length) throw Error('Posting acknowledgement incomplete.');
        return { message: 'RALLY POSTED' };
      },
    });
  }
  /* Z2: the open rally on this raid: who answered and who holds the target, and ANSWER · CLAIM (· RELEASE) as the account
     Guild command reads as. A guild message each, nothing signed on the chain. */
  const RALLY_ANSWER = { ':contributing:': 'CONTRIBUTING', ':cant:': 'CAN\'T' };
  function rallyActs(ui, gid, cmd, rally, name, byName) {
    const f = rally.rally || {}, me = cmd.me.player, total = rally.tally && num(rally.tally.total);
    const mine = key => (Array.isArray(rally.my_answers) ? rally.my_answers.includes(key) : rally.mine === key);
    const raidAsked = Array.isArray(f.asks) && f.asks.includes('raid') && isId(f.home, '2');
    const held = !!rally.claim && rally.claim.player === me, taken = !!rally.claim && !held;
    const rows = [K.kv('RALLY', (total == null ? '—' : int(total)) + ' ANSWERED', 'warning'),
      mine(':contributing:') ? K.kv('YOUR ANSWER', 'CONTRIBUTING', 'primary') : null,
      raidAsked ? K.kv('TARGET', rally.claim ? K.up(said(rally.claim.name) || rally.claim.player) + (held ? ' · YOURS' : '') : 'NO ONE YET', rally.claim ? 'primary' : 'warning') : null];
    const btns = [
      mine(':contributing:') ? null : K.name(K.btn('ANSWER', 'primary', run(ui, () => rallyAnswerTicket(ui, gid, cmd, rally, name, ':contributing:', byName))), 'Answer the rally for ' + name),
      raidAsked && !taken ? K.name(K.btn(held ? 'RELEASE' : 'CLAIM', held ? 'secondary' : 'primary', run(ui, () => rallyClaimTicket(ui, gid, cmd, rally, held))), (held ? 'Release ' : 'Claim ') + K.placeText(f.home)) : null];
    return { rows, btns };
  }
  const postsAs = cmd => (cmd.signs_as ? ['POSTS AS', K.up(said(cmd.signs_as.label) || cmd.signs_as.id) + ' ' + cmd.signs_as.id] : null);
  const rallyPlan = (gid, cmd, rally) => ({ guildId: gid, operator: cmd.me.player, sessionKey: cmd.signs_as ? cmd.session_key : null, eventId: rally.event_id, roomId: rally.room_id, frame: rally.rally });
  async function rallyAnswerTicket(ui, gid, cmd, rally, name, answer, byName) {
    const raid = (rally.rally && rally.rally.raid) || {};
    const ok = await Shell.ticket({
      title: 'ANSWER THE RALLY', verb: 'ANSWER', w: 340,
      rows: [['ABOUT', name + ' · ' + K.up(K.placeText(raid.planet || ''))], isId(raid.attacker, '1') ? ['RAIDED BY', (byName ? K.up(byName) + ' ' : '') + raid.attacker, 'destructive'] : null, ['ANSWER', RALLY_ANSWER[answer], 'primary'],
        postsAs(cmd), ['SIGNS', 'NOTHING · A GUILD MESSAGE']],
      sign: async () => {
        const r = await S.answerRallyAs(Object.assign(rallyPlan(gid, cmd, rally), { answer, on: true }));
        if (!r || r.ok !== true) throw Error('Rally acknowledgement unavailable.');
        return { message: 'ANSWER RECORDED' };
      },
    });
    if (ok && ui.alive()) { ui.R.drop('cmd'); reread(ui); }
    return ok;
  }
  async function rallyClaimTicket(ui, gid, cmd, rally, release) {
    const f = rally.rally || {};
    const ok = await Shell.ticket({
      title: release ? 'RELEASE THE TARGET' : 'CLAIM THE TARGET', verb: release ? 'RELEASE' : 'CLAIM', tone: release ? 'secondary' : 'destructive', w: 340,
      rows: [['TARGET', K.up(K.placeText(f.home || '')), release ? 'warning' : 'primary'], postsAs(cmd), ['SIGNS', 'NOTHING · A GUILD MESSAGE']],
      sign: async () => {
        const r = await S.claimRaidAs(Object.assign(rallyPlan(gid, cmd, rally), { release: !!release }));
        if (!r || r.ok !== true) throw Error('Rally acknowledgement unavailable.');
        return { message: release ? 'CLAIM RELEASED' : 'TARGET CLAIMED' };
      },
    });
    if (ok && ui.alive()) { ui.R.drop('cmd'); reread(ui); }
    return ok;
  }
  /* ORDERS (yours and your replicants'): the behaviour, the fleet, the raid proof, its power, its ore over a week, the
     fleet and its hulls, the last acts; RECALL · EXPLORE · SET BEHAVIOUR · OPEN THE FLEET · OPEN MAP. */
  function ordersTab(ui, HEAD, rel) {
    const k = D(), id = ui.id, R = ui.R;
    R.def('fleetState', async () => { const p = k.entityOf(await R.get('profile')); return isId(p.fleetId, '9') ? S.fleetState(p.fleetId).then(st => (st && st.snapshot) || null) : null; });
    R.def('recent', () => S.activity(id));
    R.def('race', async () => { const [snap, profile] = await Promise.all([R.get('fleetState'), R.get('profile')]), p = k.entityOf(profile);
      return snap && isId(snap.planet_id, '2') && snap.raiding_fleet === p.fleetId && LIVE.includes(said(snap.raid_status)) ? S.raidRace(snap.planet_id) : null; });
    R.def('oreWeek', async () => (await recorded([{ source: 'stat', metric: 'ore', subject: id }], 7 * DAY_S))[0]);
    ui.body.append(ui.part('READING', HEAD.concat(['roster?', 'fleetState?', 'recent?', 'station?', 'race?', 'oreWeek?']), (profile, me, war, detail, guilds, rows, snap, feed, station, race, oreWeek) => {
      const r = rel(profile, me, war, detail);
      if (!r.self && !r.yours) { ui.acts([]); return K.empty('NOT YOURS'); }
      const p = k.entityOf(profile), row = (rows || []).find(x => x && x.player_id === id) || {}, fleetId = isId(p.fleetId, '9') ? p.fleetId : '';
      const hulls = snap ? (snap.structs || []).filter(x => x && x.category === 'fleet' && x.owner === id && !x.destroyed) : [];
      const at = snap && snap.planet_id, home = isId(p.planetId, '2') ? p.planetId : '', away = !!at && at !== home;
      const raiding = !!snap && snap.raiding_fleet === fleetId && LIVE.includes(said(snap.raid_status));
      const pw = k.powerOf(profile.entity.gridAttributes || {}, p, station);
      /* The raid proof as the fleet page draws it; ore this week as the record has it (first reading to last). */
      const theirs = race && num(race.est_seconds_at_their_rate) != null, rest = race ? (theirs ? num(race.est_seconds_at_their_rate) : num(race.est_seconds_at_our_rate)) : null;
      const ran = race && num(race.age_blocks) != null && num(race.secs_per_block) != null ? num(race.age_blocks) * num(race.secs_per_block) : null;
      const pct = ran != null && rest != null && ran + rest > 0 ? Math.min(99, Math.round(ran / (ran + rest) * 100)) : null;
      const i0 = firstAt(oreWeek), i1 = lastAt(oreWeek), oreDelta = i0 >= 0 && i1 > i0 ? oreWeek[i1] - oreWeek[i0] : null;
      const beh = k.sec('BEHAVIOUR', K.kv('BEHAVIOUR', K.up(said(row.behaviour) || said(row.profile) || said(row.role) || '—')),
        K.kv('FLEET', at ? K.place(at, null, { link: k.path(at), says: 'Open ', tone: away ? 'warning' : null }) : '—'), raiding ? K.kv('RAID', 'UNDER WAY', 'primary') : null,
        raiding ? K.kv('PROOF', pct == null ? '—' : pct + '%', 'primary') : null,
        pw.read ? K.tight(K.L('POWER', 'hint'), K.sp(), K.LN(K.watts(pw.load)), pw.cap != null ? K.L('OF', 'hint') : null, pw.cap != null ? K.LN(K.watts(pw.cap)) : null) : K.kv('POWER', '—'),
        K.kv('ORE · 7 D', oreDelta == null ? '—' : (oreDelta > 0 ? '+' : '') + int(oreDelta), oreDelta > 0 ? 'primary' : null),
        fleetId ? k.ruled(K.tight(k.to(fleetId, 'THE FLEET'), K.sp(), K.L(fleetId, 'hint'))) : null);
      const list = k.sec('FLEET · ' + hulls.length + (hulls.length === 1 ? ' HULL' : ' HULLS'), ...(hulls.length ? hulls.slice(0, 9).map(x => K.tight(k.to(x.id, sname(snap, x)), K.sp(), num(x.max_health) ? K.health(x.health, x.max_health, { width: 14 }) : null, K.L(stateOf(x), stateTone(stateOf(x)) || 'hint'))) : [K.empty(snap ? 'NO HULLS' : 'NOT READ')]));
      const flat = [];
      (function visit(l) { for (const x of l || []) { if (x && x.words) flat.push(x); if (x && Array.isArray(x.lines)) visit(x.lines); } })(feed && feed.lines);
      flat.sort((a, b) => (b.t_ms || 0) - (a.t_ms || 0));
      const last = k.sec('LAST ACTS', ...(flat.length ? flat.slice(0, 5).map(l => { const w = K.L(''); K.places.say(w, k.histWords(String(l.words)), true); w.classList.add('el'); return K.tight(K.L(l.t_ms ? K.ago(l.t_ms) : '—', 'hint'), w); }) : [K.empty('NO ACTS HELD')]));
      const f = { owner: id, ownerName: said(p.name) || id, mine: true, at, home, raiding, hulls, cmd: hulls.find(x => x.is_command) || null, away, snap, fleetId };
      const cmdOff = !f.cmd || stateOf(f.cmd) !== 'ONLINE';
      /* While a raid runs RECALL ends it and loses its proof: it is never the lead then; OPEN MAP (watch it) is. */
      const recall = ['RECALL', () => recallTicket(Object.assign({}, ui, { id: fleetId }), f), raiding ? 'secondary' : null, 'Recall the fleet', !fleetId ? 'NO FLEET' : !away ? 'FLEET HOME' : cmdOff && !raiding ? 'COMMAND SHIP OFFLINE' : ''];
      const map = at ? ['OPEN MAP', () => Shell.map(at)] : null, behaviour = r.yours && !r.self ? ['SET BEHAVIOUR', () => behaviourTicket(ui, id, said(p.name) || id)] : null;
      const explore = ['EXPLORE', () => exploreSelf(ui, id), null, 'Explore a new planet', home ? 'HAS A PLANET' : ''];
      const hull = ['BUILD A HULL', () => hullTicket(ui, f, null, ['fleetState']), null, 'Build a hull in the fleet', !fleetId ? 'NO FLEET' : away ? 'FLEET AWAY' : cmdShut(f.cmd)];
      const open = fleetId ? ['OPEN THE FLEET', () => Shell.open(fleetId)] : null;
      ui.acts(raiding ? [map, behaviour, recall, open, hull, explore] : [recall, explore, hull, behaviour, open, map]);
      return k.cols('minmax(0, 1fr) minmax(0, 1.2fr) minmax(0, 1.2fr)', [beh], [list], [last]);
    }));
  }
  /* SET BEHAVIOUR: the Behaviours this install has, the one it holds now, what changes (mcp_behaviour_preview); signed
     as Armada assigns one (services.js assign: re-read, checked against what it held, confirmed). */
  async function behaviourTicket(ui, playerId, name) {
    let a;
    try { a = await S.armada(); } catch (e) { return Shell.ticket({ title: 'SET BEHAVIOUR', rows: [], refused: String((e && e.message) || e) }); }
    if (!ui.alive()) return false;
    const mine = (a.rows || []).find(x => x && x.player_id === playerId), now = mine ? mine.profile || mine.behaviour || mine.role || '' : '';
    if (!mine || !a.primary) return Shell.ticket({ title: 'SET BEHAVIOUR', rows: [['REPLICANT', K.up(name)]], refused: 'NOT ON YOUR ROSTER' });
    const others = (a.profiles || []).filter(x => x && x.id && x.id !== now).slice(0, 10);
    if (!others.length) return Shell.ticket({ title: 'SET BEHAVIOUR', rows: [['NOW', K.up(now || '—')]], refused: 'NO OTHER BEHAVIOUR' });
    const word = x => K.up(said(x.label) || x.id);
    let target = others[0].id, turn = 0;
    const lines = K.col();
    const read = async () => {
      const t = ++turn;
      let pv = null, err = null;
      try { pv = await S.preview([playerId], target); } catch (e) { err = e; }
      if (t !== turn || !ui.alive()) return;
      const eff = (pv && Array.isArray(pv.effect) ? pv.effect : []).filter(e => e && said(e.label)).slice(0, 4);
      K.put(lines, ...eff.map(e => K.kv(K.up(e.label), K.up(typeof e.value === 'string' ? e.value : JSON.stringify(e.value)), e.warn ? 'warning' : null)), err ? K.alert(K.up(String((err && err.message) || err)), 'warning') : null);
    };
    const pick = radioRow('behaviour-' + playerId, others.map(x => [x.id, word(x)]), target, v => { target = v; read(); });
    read();
    const ok = await Shell.ticket({
      title: 'SET BEHAVIOUR · ' + K.up(name), verb: 'SET BEHAVIOUR', w: 340,
      rows: [['NOW', K.up(now || '—')], ['BECOMES', pick], ['WHAT CHANGES', lines], ['CHARGE', 'NONE']],
      sign: async () => {
        const report = await S.assign({ operator: a.primary.player_id, target, rows: [{ id: playerId, before: now }] }, () => {});
        const row = report && Array.isArray(report.rows) ? report.rows.find(x => x && x.id === playerId) : null;
        if (!row || row.state !== 'Confirmed') throw Error((row && row.error) || 'Not confirmed.');
        return { message: 'SET TO ' + word((a.profiles || []).find(x => x.id === target) || { id: target }) };
      },
    });
    if (ok && ui.alive()) { ui.R.drop('roster'); ui.reload(); }
    return ok;
  }
  async function exploreSelf(ui, playerId) {
    let can = false;
    try { can = await S.canExplore(playerId); } catch (e) { can = false; }
    const on = await onlineNow(playerId);
    if (!ui.alive()) return false;
    const rows = [['PLAYER', playerId], onlineRow(on), ['NEW PLANET', 'FULL OF ORE', 'primary'], ['CHARGE', 'NONE']];
    if (on.online === false) return Shell.ticket({ title: 'EXPLORE', rows, refused: on.words });
    if (!can) return Shell.ticket({ title: 'EXPLORE', rows, refused: 'THIS PLAYER CANNOT EXPLORE NOW' });
    const ok = await Shell.ticket({ title: 'EXPLORE', rows, verb: 'EXPLORE', sign: async () => ({ message: told(await S.explorePlayer(playerId), 'EXPLORING') }) });
    if (ok && ui.alive()) { ui.R.drop('profile'); ui.reload(); }
    return ok;
  }
  /* IDENTITY (yours and your replicants'): the name with the chain's rule and who else may reset it; the portrait by
     its five layers (the webapp's own pieces, StructsPfp) with SHUFFLE and UNDO, NOW beside NEW; the portrait image;
     the devices that play as you. SAVE signs the layers (PlayerUpdatePfpClientRenderAttributes) in place. */
  const LAYERS = [['head', 'HEAD'], ['neck', 'NECK'], ['body', 'BODY'], ['arms', 'ARMS'], ['background', 'BACKGROUND']];
  const PIECES = { head: 87, neck: 10, body: 57, arms: 34, background: 6 };
  const pieces = part => { const P = window.StructsPfp, n = P && P.PFP_PART_COUNTS && Number(P.PFP_PART_COUNTS[part]); return n > 0 ? n : PIECES[part]; };
  const layerOk = (part, v) => Number.isInteger(v) && v >= 1 && v <= pieces(part);
  const attrsOf = a => { try { const o = typeof a === 'string' ? JSON.parse(a) : a; return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch (e) { return {}; } };
  /* The picker's draft per player, kept while the page redraws; dropped once saved or undone. */
  const DRAFT = new Map();
  function identityTab(ui, HEAD, rel) {
    const k = D(), id = ui.id, R = ui.R;
    R.def('idAcc', async () => { const p = k.entityOf(await R.get('profile')); return isId(p.guildId, '0') ? S.access(p.guildId) : null; });
    R.def('devices', async () => { const me = await R.get('me'); return me && me.player_id === id && S.devices ? S.devices(id) : null; });
    /* Z: the devices that play as you, drawn here in place by System's own screen (pair, remove, make main, rights). */
    const devSlot = K.col();
    devSlot.dataset.sec = 'DEVICES';
    ui.body.append(ui.part('READING', HEAD.concat(['idAcc?', 'devices?']), (profile, me, war, detail, guilds, acc, devices) => {
      const r = rel(profile, me, war, detail);
      if (!r.self && !r.yours) { ui.acts([]); return K.empty('NOT YOURS'); }
      const p = k.entityOf(profile), name = said(p.name);
      const reset = acc && acc.rights && acc.rights.names ? num(acc.rights.names.reach) : null;
      const nameBox = k.sec('NAME', K.kv('NOW', K.up(name || '—')), K.kv('RULE', '3–20 · LETTERS DIGITS - _'),
        reset ? K.kv('OFFICERS MAY RESET', reset === 1 ? 'RANK 1' : reachWord(reset).replace(/^RANK /, 'RANKS ')) : null, K.kv('PORTRAIT IMAGE', said(p.pfp) ? 'SET' : 'NONE'),
        devices && Array.isArray(devices.addresses) ? k.ruled(K.tight(K.L('DEVICES', 'hint'), K.L(int(devices.addresses.length) + ' PLAY AS YOU'), K.sp(), devicesDoor(ui, devSlot))) : null);
      /* The portrait: what the chain holds now, the draft beside it, a stepper a layer. */
      const now = attrsOf(p.pfpClientRenderAttributes);
      /* A layer the portrait does not have yet stays unset (null) until it is picked or shuffled. */
      const start = () => Object.assign({}, ...LAYERS.map(([part]) => ({ [part]: layerOk(part, now[part]) ? now[part] : null })));
      const draft = DRAFT.get(id) || start();
      const json = () => JSON.stringify(Object.assign({}, now, ...LAYERS.filter(([part]) => draft[part] != null).map(([part]) => ({ [part]: draft[part] }))));
      const changed = () => LAYERS.filter(([part]) => draft[part] != null && draft[part] !== now[part]).map(x => x[0]);
      const fresh = K.el('span', 'col'), marks = {}, pic = K.col();
      const paintNew = () => { fresh.replaceChildren(K.L('NEW', 'hint'), k.face(json(), 56)); for (const [part] of LAYERS) marks[part].replaceChildren(...(changed().includes(part) ? [K.L('CHANGED', 'primary')] : [])); paintActs(); };
      const paintPic = () => {
        const rows = LAYERS.map(([part, word]) => {
          marks[part] = K.el('span', 'ln');
          const step = K.step(draft[part] || 1, word + ' layer', v => { draft[part] = Math.max(1, Math.min(pieces(part), Number(v) || 1)); DRAFT.set(id, draft); paintNew(); }, 1, pieces(part));
          const row = K.tight(K.L(word, 'hint'), step, K.L('OF ' + int(pieces(part)), 'hint'), marks[part]); row.dataset.layer = part;
          return row;
        });
        const shuffle = K.link('SHUFFLE', () => { for (const [part] of LAYERS) draft[part] = 1 + Math.floor(Math.random() * pieces(part)); DRAFT.set(id, draft); paintPic(); });
        shuffle.setAttribute('aria-label', 'Shuffle every layer');
        K.put(pic, K.tight(K.col(K.L('NOW', 'hint'), k.face(p.pfpClientRenderAttributes, 56)), fresh, K.sp(), shuffle), ...rows);
        paintNew();
      };
      const paintActs = () => {
        const n = changed().length;
        ui.acts([['SAVE' + (n ? ' · ' + n + (n === 1 ? ' CHANGE' : ' CHANGES') : ''), () => layersTicket(ui, p, json()), null, 'Save the portrait layers', n ? '' : 'NO CHANGES'],
          ['UNDO', () => { DRAFT.delete(id); Object.assign(draft, start()); paintPic(); }, null, 'Undo the portrait changes', n ? '' : 'NO CHANGES'],
          ['RENAME', () => renameTicket(ui, p), null, 'Rename ' + (name || id)],
          ['PORTRAIT IMAGE', () => pfpTicket(ui, p), null, 'Set the portrait image']]);
      };
      paintPic();
      const picBox = k.sec('PORTRAIT', pic); picBox.dataset.sec = 'PORTRAIT';
      if (devices && Array.isArray(devices.addresses) && DEV_OPEN.has(id)) drawDevices(ui, devSlot); else devSlot.replaceChildren();
      return K.col(k.cols('minmax(0, 1fr) minmax(0, 1.2fr)', [nameBox], [picBox]), devSlot);
    }));
  }
  /* Z: OPEN draws System's devices screen into the slot (CLOSE puts it away); without System loaded, its page. */
  const DEV_OPEN = new Set();
  function devicesDoor(ui, slot) {
    if (!(window.ConsoleSystem && window.ConsoleSystem.devices)) return K.link('OPEN', '#settings/accounts/devices');
    const open = DEV_OPEN.has(ui.id), a = K.link(open ? 'CLOSE' : 'OPEN', () => {
      if (DEV_OPEN.has(ui.id)) { DEV_OPEN.delete(ui.id); slot.replaceChildren(); K.put(a, 'OPEN'); }
      else { DEV_OPEN.add(ui.id); drawDevices(ui, slot); K.put(a, 'CLOSE'); }
    });
    a.setAttribute('aria-label', (open ? 'Close' : 'Open') + ' the devices that play as you');
    return a;
  }
  function drawDevices(ui, slot) {
    const host = K.col(), live = { on: true };
    slot.replaceChildren(D().sec('DEVICES', host));
    const ctx = { host, S, K, sub: 'accounts', rest: [], go: h => Shell.go(h),
      alive: () => live.on && ui.alive() && host.isConnected,
      cleanup: fn => { if (ui.ctx && ui.ctx.cleanup) ui.ctx.cleanup(fn); },
      refresh: () => { live.on = false; if (ui.alive() && slot.isConnected) drawDevices(ui, slot); } };
    window.ConsoleSystem.devices(ctx);
  }
  /* SAVE: the layers moved, before and after, the portraits side by side; signs PlayerUpdatePfpClientRenderAttributes. */
  async function layersTicket(ui, p, attrs) {
    return chainTicket(ui, { act: 'player_pfp_layers', args: { player: ui.id, attrs }, title: 'SAVE THE PORTRAIT', verb: 'SAVE', drop: ['profile'], done: 'SAVED', skip: ['PLAYER', 'SEEN BY'], after: () => DRAFT.delete(ui.id),
      rows: [['NOW → NEW', K.tight(D().face(p.pfpClientRenderAttributes, 32), K.L('→', 'hint'), D().face(attrs, 32))], ['SEEN BY', 'EVERYONE'], ['CHARGE', 'NONE']] });
  }
  function renameTicket(ui, p) {
    const fl = field('New name', '3\u201320 \u00b7 LETTERS DIGITS - _');
    return chainTicket(ui, { act: 'player_rename', args: () => ({ player: ui.id, name: fl.value() }), title: 'RENAME', verb: 'RENAME', drop: ['profile'], done: 'RENAMED', field: fl,
      rows: [['NOW', K.up(said(p.name) || ui.id)], ['SEEN BY', 'EVERYONE'], ['CHARGE', 'NONE']] });
  }
  function pfpTicket(ui, p) {
    const fl = field('Portrait image', 'UP TO 256 \u00b7 NO SPACES', said(p.pfp));
    return chainTicket(ui, { act: 'player_pfp', args: () => ({ player: ui.id, pfp: fl.value() }), title: 'PORTRAIT IMAGE', verb: 'SAVE', drop: ['profile'], done: 'SAVED', field: fl,
      rows: [['NOW', said(p.pfp) ? 'SET' : 'NONE'], ['SEEN BY', 'EVERYONE'], ['CHARGE', 'NONE']] });
  }

  /* (rallyTicket: the chat cards' RALLY on a raided guild-mate's planet calls this one ticket.) */
  window.ObjPages = { struct, fleet, planet, playerTab, raidTicket, rallyTicket, renameTicket, addPowerTicket, structAct, inReach, inLine, onlineNow, ambitsOf, hullTicket,
    /* The commands that sign the acts R's round adds (filled from R_api.md as they land; absent = NOT YET SIGNABLE). */
    signers: { trash: 'struct_trash', powerOff: 'struct_power_off', planetName: 'planet_rename', playerName: 'player_rename', pfp: 'player_pfp', layers: 'player_pfp_layers', rights: 'object_rights_change' }, chainTicket, recorded, spanWords,
    /* A3: your founder accounts' guilds, by guild id ({id, label, serves}): a player in one has an open GUILD tab. */
    heldGuilds };
})();
