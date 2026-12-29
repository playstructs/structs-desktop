/* Structs Desktop — what the You room signs and works out: exact amounts of any coin, the send form, the sweep, and who is
 * on the other side of a line of the record. rooms/you.js draws the screens.
 *
 * Amounts arrive in base units (1 Alpha = 1,000,000 ualpha; guild tokens carry their own exponent) and are shown to the
 * last digit. Every act that signs goes through Shell.ticket with the backend's own preview.
 */
(function () {
  'use strict';
  const K = window.Kit, S = window.ConsoleServices, Shell = window.Shell;
  const isId = (x, kind) => new RegExp('^' + (kind == null ? '\\d{1,2}' : kind) + '-\\d{1,9}$').test(String(x || ''));
  const known = v => v != null && v !== '' && Number.isFinite(Number(v));
  const soft = p => Promise.resolve(p).catch(e => ({ unread: e }));
  const say = e => String((e && e.message) || e || 'Unavailable');
  const flush = sec => { sec.classList.add('sx-flush'); return sec; };
  /* The label face draws ASCII only: an accented letter is written plain ("Burocracia Galáctica" → BUROCRACIA
     GALACTICA); a name in any other letters (Hangul "우주상사") is set whole in the reading face, in its own case, the way Guild draws one (written here; the kit has no such builder). */
  const PIXEL = /^[\u0020-\u007E\u2010-\u2027]*$/;
  function anyName(name, tone) {
    const text = String(name == null ? '' : name), plain = K.fold(text);
    /* An accent has a plain letter (K.fold: "Galáctica" → "GALACTICA"): only other scripts leave the pixel face. */
    if (PIXEL.test(plain)) return K.L(K.up(plain), tone);
    const n = K.T(text, tone); n.classList.add('as-name'); n.title = text;
    return n;
  }
  /* A line the backend wrote as a sentence, in the label face (capitals come from the face), whole: an optional
     plural it left open ("7 player(s)") is closed by its number, the rule History uses (written here: that helper
     is History's own). */
  const plural = text => String(text == null ? '' : text).replace(/(\d[\d,.]*)(\s*(?:\u00b5g|mg|kg|Mg|g)?\s+)((?:[A-Za-z/:'-]+ ){0,2}?)([A-Za-z]+)\((s|es)\)/g, (m, n, gap, mid, word, tail) => n + gap + mid + word + (Number(n.replace(/,/g, '')) === 1 ? '' : tail)).replace(/\((s|es)\)/g, '$1');
  function logLine(words) {
    const l = K.whole('');
    K.places.say(l, plural(words), true);
    return l;
  }
  /* A row of tiles inside a box takes the box's whole width. */
  const under = r => { r.classList.add('gd-kvw'); return r; };
  /* ── Amounts ──────────────────────────────────────────────────────────── */
  /* Base units as a figure, every digit kept: units('535160', 6) → '0.53516'. */
  function units(base, exp) {
    let t = typeof base === 'string' ? base.trim() : known(base) ? String(Math.round(Number(base))) : '';
    if (!/^-?\d+$/.test(t)) return '—';
    const neg = t[0] === '-';
    if (neg) t = t.slice(1);
    t = t.padStart(exp + 1, '0');
    const whole = t.slice(0, t.length - exp).replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+(?!\d))/g, ','), frac = exp ? t.slice(-exp).replace(/0+$/, '') : '';
    return (neg ? '-' : '') + whole + (frac ? '.' + frac : '');
  }
  /* What was typed, in base units (a string, exact), or null. */
  function baseOf(text, exp, a) {
    /* Alpha is typed in grams and may carry its unit ("1.5kg", "250mg"): read exactly by StructsUnits.parseGrams. */
    if (a && a.denom === 'ualpha' && window.StructsUnits && /[a-z\u00b5\u03bc]\s*$/i.test(String(text || '').trim())) { const u = window.StructsUnits.parseGrams(text); return u != null && u > 0 ? BigInt(u) : null; }
    const m = /^(\d+)(?:\.(\d+))?$/.exec(String(text).trim().replace(/,/g, ''));
    if (!m || (m[2] || '').length > exp) return null;
    const n = BigInt(m[1]) * 10n ** BigInt(exp) + BigInt((m[2] || '').padEnd(exp, '0') || '0');
    return n > 0n && n <= BigInt(Number.MAX_SAFE_INTEGER) ? n : null;
  }
  const big = v => { try { return BigInt(typeof v === 'string' ? v : Math.round(Number(v))); } catch (e) { return null; } };
  const expOf = a => (a.denom === 'ualpha' ? 6 : Number.isInteger(a.exponent) ? a.exponent : /^u/.test(a.denom || '') ? 6 : 0);
  const tokenOf = denom => { const g = /^uguild\.(0-\d{1,9})$/.exec(denom || ''); return g ? 'TOKEN ' + g[1] : K.up(denom || '—'); };
  const nameOf = a => (a.denom === 'ualpha' ? 'ALPHA' : K.up(a.display_name || a.guild_tag || tokenOf(a.denom)));
  /* Alpha (in Alpha) through K.alpha. A tile, a table cell, a line on the page is a reading ("211.76kg": two decimals,
     truncated, the exact figure on its title); a ticket's amounts and its LEAVES line are exact (exactA). */
  const alpha = (v, tone) => K.alpha(v, tone);
  const exactA = (v, tone) => K.alpha(v, tone, { exact: true });
  /* An amount with its unit beside it, exact (a ticket's rows): Alpha through K.grams, a token with its name. */
  /* The same for a reading beside a form: a large holding to the hundredth, every digit on its title. */
  function short(base, a, tone) {
    const whole = amount(base, a, tone), b = big(base), one = 10n ** BigInt(expOf(a) || 0);
    if (b == null || b < 1000n * one || b % one === 0n) return whole;
    const near = amount((b / (one / 100n) * (one / 100n)).toString(), a, tone);
    near.title = whole.textContent;
    return near;
  }
  function amount(base, a, tone) {
    if (a.denom === 'ualpha') return known(base) ? K.grams(base, tone, { exact: true }) : K.L('—');
    const u = units(base, expOf(a));
    return K.L(u === '—' ? u : u + ' ' + nameOf(a), tone);
  }

  /* ── Pieces ───────────────────────────────────────────────────────────── */
  function act(text, fn, t) {
    const a = K.el('a', 'el');
    a.href = '#';
    a.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); fn(); });
    a.append(K.L(text, t || 'accent'));
    return a;
  }
  /* A name and its id. Rows here are your own replicants; anyone else (own === false: a recipient, a member, a
     counterparty) is their id alone while names are hidden (M-22). */
  const named = (id, name, own) => { const n = own === false && /^1-\d{1,9}$/.test(String(id || '')) ? Shell.named(name, id) : name; return K.up(n && n !== id ? n + ' ' + id : id || '—'); };
  const who = (id, name, t) => (id ? act(named(id, name), () => Shell.dossier(id), t) : K.L('—'));
  /* A table whose rows are PEOPLE: the row opens that person; it ends with the map of their planet (when the row names
     one) and the message door. */
  const peopleRows = list => ({ onRow: i => Shell.dossier(list[i].player_id), doors: (r, i) => K.personDoors(list[i].player_id, list[i].planet_id, list[i].name) });
  function pick(options, value, change) {
    const row = K.chips();
    const paint = () => row.replaceChildren(...options.map(([id, label]) => K.chip(K.up(label), id === value, () => { value = id; paint(); change(id); })));
    paint();
    row.set = id => { value = id; paint(); };
    return row;
  }
  async function sign(ctx, ticket, after) {
    const ok = await Shell.ticket(ticket);
    if (ok && ctx.alive()) { if (after) after(); else ctx.refresh(); }
    return ok;
  }
  const mine = (roster, me) => (roster && !roster.unread && Array.isArray(roster.rows) ? roster.rows.filter(r => r.player_id && r.player_id !== me) : null);
  const sum = (rows, k) => rows.reduce((n, r) => n + (Number(r[k]) || 0), 0);

  /* ── Sweep ── */
  function drawSweep(ctx, { me, settings, latest, lines, args, dry }) {
    const entries = dry.unread ? [] : dry.entries || [], skipped = dry.unread ? [] : dry.skipped || [], status = K.col();
    const auto = K.chk('SWEEP BY ITSELF', !settings.unread && settings.enabled, on => {
      const box = auto.querySelector('input');
      box.disabled = true;
      S.saveOrderSettings('sweep', me, settings, { ...settings, enabled: on }, ctx.alive).then(() => { if (ctx.alive()) ctx.refresh(); }, e => { if (!ctx.alive()) return; box.disabled = false; box.checked = !on; status.replaceChildren(K.failed(e)); });
    });
    if (settings.unread) auto.querySelector('input').disabled = true;
    /* With nothing over the line the act is shut, and its face says so: a shut button that still read SWEEP NOW looked live. */
    const go = K.btn(!dry.unread && !entries.length ? 'NOTHING TO SWEEP' : 'SWEEP NOW', 'primary', () => sign(ctx, {
      title: 'Sweep', verb: 'SWEEP',
      rows: [['READY', exactA(dry.total_alpha, 'primary')], ['FROM', K.num(entries.length) + (entries.length === 1 ? ' REPLICANT' : ' REPLICANTS')], ['KEEPS BACK', K.tight(exactA(args.keep_reserve), K.L('EACH', 'hint'))], ['TO', 'YOU ' + me], ['SIGNS', entries.length === 1 ? 'THE REPLICANT' : 'EACH REPLICANT']],
      sign: async () => { const r = await S.sweepNow(null, args, entries); return { message: 'SWEEPING ' + (r.accepted == null ? entries.length : r.accepted) + (r.skipped_stale ? ' · ' + r.skipped_stale + ' STALE' : '') }; },
    }), !entries.length);
    const ready = K.sec('READY', dry.unread ? K.failed(say(dry.unread)) : [K.kv('ALPHA', alpha(dry.total_alpha, entries.length ? 'primary' : null)), K.kv('FROM', K.num(entries.length) + ' OF ' + K.num(entries.length + skipped.length)),
      K.kv('KEEPS BACK', K.tight(K.alpha(args.keep_reserve), K.L('EACH', 'hint'))), K.kv('SMALLEST SEND', K.alpha(args.min_send)), known(dry.roster_age_ms) ? K.kv('BALANCES READ', K.span(dry.roster_age_ms / 1000) + ' AGO') : null],
    auto, status, K.row(K.link('SWEEP ORDER', '#armada/orders/sweep'), K.sp(), go));
    const biggest = entries.slice().sort((a, b) => Number(b.amount_ualpha) - Number(a.amount_ualpha)).slice(0, 8);
    const from = dry.unread ? null : flush(K.sec('FROM · ' + entries.length, biggest.length ? document.documentElement.dataset.frame === 'lap' ? K.col(...biggest.map(e => K.col(who(e.player_id, e.name), alpha(Number(e.amount_ualpha) / 1e6)))) : K.table([['REPLICANT', 64], ['SENDS', 36]], biggest.map(e => [who(e.player_id, e.name), alpha(Number(e.amount_ualpha) / 1e6)]), peopleRows(biggest)) : K.empty('NOTHING OVER THE LINE'),
      entries.length > 8 ? K.L('8 OF ' + K.num(entries.length), 'hint') : null));
    const past = lines.unread ? null : (lines.lines || []).filter(l => /swept/i.test(l.words || '')).slice(0, 6);
    return [from ? K.grid(2, ready, from) : ready, lastSweep(latest),
      flush(K.sec('SWEPT BY THE ORDER', past && past.length ? past.map(l => K.col(K.L(K.ago(l.t_ms) + ' AGO', 'hint'), logLine(l.words))) : lines.unread ? K.failed(say(lines.unread)) : K.empty('NO SWEEPS RECORDED')))];
  }
  function lastSweep(latest) {
    if (!latest || latest.unread) return latest && latest.unread ? K.sec('LAST SWEEP BY HAND', K.failed(say(latest.unread))) : null;
    const failed = latest.failed_players || [];
    return flush(K.sec('LAST SWEEP BY HAND', K.kv('WHEN', K.ago(latest.started_ms) + ' AGO'), K.kv('SWEPT', alpha(latest.swept_alpha, 'primary')), K.kv('SENT', latest.ok + ' OF ' + latest.total, latest.finished ? null : 'warning'),
      failed.length ? K.table([['FAILED', 36], ['WHY', 64]], failed.slice(0, 5).map(f => [who(f.player_id, f.name), K.whole(K.up(f.reason || f.stage || '—'))])) : null));
  }

  /* ── Send ─────────────────────────────────────────────────────────────── */
  /* D (app round 5): several recipients in one signature (the backend's send_many: one transaction, all or none), each
     by name with their stance to your guild (a rival is loud); every coin the pocket holds; an address outside the game
     checked and never drawn, where guild tokens cannot go (the chain pays them only to a player, a guild or a vault); and
     whether this device may send at all, said before the button. */
  const sendable = list => (list || []).filter(a => a.sendable && !a.retained && (big(a.amount) || 0n) > 0n);
  const OUTSIDE = 'AN ADDRESS OUTSIDE THE GAME';
  const isGuildCoin = d => /^uguild\./.test(d || '');
  function drawSend(ctx, { acct, me, inv, stores, roster, dip, dev }, want) {
    const reps = mine(roster, me) || [];
    const you = { kind: 'you', id: me, label: 'YOU ' + me, assets: sendable(inv.assets) };
    const vaults = stores.unread ? [] : (stores.guilds || []).filter(g => g.signs_as && g.signs_as.held).map(g => ({ kind: 'treasury', id: g.guild_id, name: g.name || g.guild_id, label: K.up(g.name || g.guild_id) + ' TREASURY', signs: g.signs_as,
      assets: sendable([...(Number(g.vault_ualpha) > 0 ? [{ denom: 'ualpha', amount: String(Math.round(Number(g.vault_ualpha))), sendable: true }] : []), ...(g.assets || []).map(a => ({ ...a, sendable: a.sendable !== false }))]) })).filter(h => h.assets.length);
    const repHolder = r => ({ kind: 'replicant', id: r.player_id, label: named(r.player_id, r.name), assets: null });
    /* `to` is the recipient being chosen; `list` the ones already added, each with its own amount (one signature for all). */
    let from = you, denom = null, text = '', to = null, preview = null, plan = null;
    const list = [];
    /* Each part of the form takes the width of its box. */
    const part = () => { const c = K.col(); c.style.alignSelf = 'stretch'; c.style.minWidth = '0'; return c; };
    const heldSec = part(), fromBody = part(), toEcho = part(), facts = part(), status = part(), assetRow = part(), listBox = part();
    const go = K.btn('SEND', 'primary', submit, true);
    go.style.alignSelf = 'stretch';
    const amt = K.entry('Amount', 'AMOUNT', '', v => { text = v; changed(); });
    const asset = () => (from.assets || []).find(a => a.denom === denom) || null;
    /* Stance, from your guild's lists (Guild ▸ Diplomacy): your guild, an ally, a rival, or neither. */
    const stanceOf = hit => {
      const g = hit && (hit.kind === 'guild' ? hit.id : hit.guild_id);
      if (!isId(g, 0) || !dip || dip.unread) return null;
      try { const s = S.guildStanding(dip, g); return s === 'yours' ? ['GUILD', 'default'] : s === 'rival' ? ['RIVAL', 'destructive'] : s === 'ally' || s === 'partner' ? ['ALLY', 'solid'] : ['NEUTRAL', 'default']; } catch (e) { return null; }
    };
    const outside = hit => !!hit && hit.kind === 'address';
    const anyOutside = () => outside(to) || list.some(r => outside(r.hit));
    /* Whether the key this install signs with may move coins (TRANSFER ASSETS): only your own vault signs with it. */
    const myKey = dev && !dev.unread && Array.isArray(dev.addresses) ? dev.addresses.find(a => a.this_install) : null;
    const deviceSends = myKey ? (Number(myKey.permissions) & 16) === 16 : null;
    const whoOf = hit => (outside(hit) ? OUTSIDE : named(hit.id, hit.name, yours(hit.id)));
    /* A player found by one of their own addresses can be paid at that address instead of in their vault. */
    const exact = hit => !!hit && !!hit.to_exact && hit.to === hit.to_exact;
    const shortAddress = a => (String(a || '').length > 20 ? a.slice(0, 12) + '…' + a.slice(-6) : String(a || ''));
    const shortOf = hit => (outside(hit) ? 'OUT OF THE GAME' : K.up(hit.name || hit.id || '—'));
    /* A label's children without the label's own face (a button already has one). */
    const bare = node => { node.className = node.classList.contains('sx-alpha') ? 'sx-alpha' : ''; return node; };

    /* The preview follows the form: the last answer wins. */
    let seq = 0, timer = null;
    ctx.cleanup(() => { seq = -1; clearTimeout(timer); });
    function changed() {
      if (seq < 0) return;
      const mineSeq = ++seq, a = asset(), base = a ? baseOf(text, expOf(a), a) : null;
      clearTimeout(timer);
      preview = null; plan = null;
      K.disable(go, true);
      status.replaceChildren();
      paintList();
      const rows = [...list, ...(to && base != null ? [{ hit: to, base }] : [])], total = rows.reduce((n, r) => n + r.base, 0n);
      const left = a && rows.length ? (big(a.amount) || 0n) - total : a && base != null ? (big(a.amount) || 0n) - base : null;
      K.put(facts, a ? K.kv('HELD', short(a.amount, a)) : null, list.length && rows.length ? K.kv('SEND TO ' + rows.length, amount(total.toString(), a, 'primary')) : null,
        left != null ? K.kv('AFTER', short(left.toString(), a, left < 0n ? 'destructive' : 'primary')) : null,
        from.kind === 'you' && deviceSends === false ? under(K.kv('THIS DEVICE', "CAN'T SEND · USE ANOTHER", 'warning')) : null);
      K.put(go, 'SEND');
      if (a && rows.length) { const one = K.el('span'); one.append('SEND ', bare(amount(total.toString(), a)), rows.length > 1 ? ' TO ' + rows.length : outside(rows[0].hit) ? ' OUT OF THE GAME' : exact(rows[0].hit) ? ' TO THIS ADDRESS' : ' TO ' + shortOf(rows[0].hit)); K.put(go, one); }
      const pending = to && base == null;
      if (!a || !rows.length || pending || left < 0n) { if (left != null && left < 0n) status.replaceChildren(K.alert('MORE THAN IS HELD')); return; }
      if (from.kind === 'you' && deviceSends === false) return void status.replaceChildren(K.alert("THIS DEVICE CAN'T SEND · USE ANOTHER", 'warning'));
      if (from.kind === 'treasury' && rows.some(r => exact(r.hit))) return void status.replaceChildren(K.alert("A TREASURY PAYS A PLAYER'S VAULT", 'warning'));
      const row = rows.map(r => ({ player: r.hit.to, ...(exact(r.hit) ? { owner: r.hit.id } : {}), amount: Number(r.base) }));
      const mk = from.kind === 'treasury' ? { act: 'guild_send', args: { guild: from.id, denom: a.denom, to: row } } : { act: 'send', args: { from: from.id, denom: a.denom, to: row } };
      status.replaceChildren(K.loading('CHECKING'));
      timer = setTimeout(async () => {
        try {
          const p = await S.previewTransfer(mk.act, mk.args);
          if (mineSeq !== seq || !ctx.alive()) return;
          if (p.refusal || p.none_held) return void status.replaceChildren(K.alert(K.up((p.refusal && p.refusal.words) || 'NO HELD KEY CAN SIGN THIS')));
          preview = p; plan = { ...mk, rows, total };
          K.put(status, K.kv('SIGNS', K.up(p.signs_words || '—')), K.kv('SIGNS AS', K.up((p.signs_as && p.signs_as.words) || from.label)));
          K.disable(go, false);
        } catch (e) { if (mineSeq === seq && ctx.alive()) status.replaceChildren(K.failed(e)); }
      }, 220);
    }
    function submit() {
      const p = preview, mk = plan, a = asset();
      if (!p || !mk || !a) return;
      const left = (big(a.amount) || 0n) - mk.total, one = mk.rows.length === 1 ? mk.rows[0].hit : null, st = one ? stanceOf(one) : null;
      const rival = mk.rows.some(r => (stanceOf(r.hit) || [])[0] === 'RIVAL'), away = mk.rows.some(r => outside(r.hit));
      /* R4 #43: a Send cannot be undone, so it keeps its ticket; the ticket's commit carries the plan the form's button
         showed (SEND 75g TO 3), not a bare SEND. R4 #44: to an address outside the game the one fact that matters is
         that it comes back only if they send it, said in the warning colour. */
      sign(ctx, {
        title: String((p.plan && p.plan.label) || 'Send').replace(/ at structs1\S+/gi, '').replace(/\bstructs1[0-9a-z]{8,}\b/gi, 'outside the game'), verb: K.up(go.textContent.replace(/\s+/g, ' ').trim()) || 'SEND', tone: rival ? 'destructive' : null,
        rows: [...(one ? [['TO', whoOf(one), 'primary'], exact(one) ? ['ADDRESS', K.T(shortAddress(one.address), 'primary')] : null, one.guild_name ? ['GUILD', anyName(one.guild_name)] : null, st ? ['STANCE', st[0], st[0] === 'RIVAL' ? 'destructive' : ''] : null]
          : mk.rows.map(r => { const s = stanceOf(r.hit); return [whoOf(r.hit) + (exact(r.hit) ? ' · ' + shortAddress(r.hit.address) : '') + (s && s[0] === 'RIVAL' ? ' · RIVAL' : ''), amount(r.base.toString(), a, s && s[0] === 'RIVAL' ? 'destructive' : 'primary')]; })),
          ['FROM', from.label], [one ? 'AMOUNT' : 'TOTAL', amount(mk.total.toString(), a, 'primary')], ['LEAVES', amount(left.toString(), a)], away ? ['BACK', 'ONLY IF THEY SEND IT', 'warning'] : null,
          ['SIGNS', String(p.signs_words || '—').replace(/^send 1 · /i, '')], from.kind === 'you' ? null : ['SIGNS AS', (p.signs_as && p.signs_as.words) || from.label], ['CANNOT BE UNDONE', '', 'warning']].filter(Boolean),
        sign: async () => { const r = await S.sendTransfer({ act: mk.act, args: mk.args, preview: p, operator: me }, ctx.alive); if (!r || r.ok !== true) throw Error((r && r.refusal && r.refusal.words) || 'Not confirmed.'); return { message: (r.result && r.result.words) || 'SENT' }; },
      });
    }

    /* What the chosen holder can send: every coin it holds. Outside the game, guild tokens are shut, with why. */
    function paintAssets() {
      const all = from.assets;
      if (!all) return void K.put(assetRow, K.loading('READING'));
      const shut = anyOutside(), open = shut ? all.filter(a => !isGuildCoin(a.denom)) : all;
      if (!open.some(a => a.denom === denom)) denom = open.length ? open[0].denom : null;
      K.put(assetRow, all.length ? K.chips(...pick(open.map(a => [a.denom, nameOf(a)]), denom, v => { denom = v; changed(); }).childNodes, ...(shut ? all.filter(a => isGuildCoin(a.denom)).map(a => K.L(nameOf(a), 'hint')) : [])) : K.empty('NOTHING TO SEND'),
        shut && all.some(a => isGuildCoin(a.denom)) ? K.L("GUILD TOKENS CAN'T GO THERE", 'warning') : null);
      changed();
    }
    async function setFrom(h) {
      from = h;
      paintFrom();
      paintAssets();
      if (h.assets) return;
      try {
        const got = await S.transferInventory(h.id);
        if (!ctx.alive() || from !== h) return;
        h.assets = sendable(got.assets);
      } catch (e) { if (ctx.alive() && from === h) { h.assets = []; K.put(assetRow, K.failed(e)); } return; }
      paintAssets();
    }
    let fromTab = 'you';
    const fromTabs = pick([['you', 'YOU'], ['replicant', 'REPLICANT · ' + K.num(reps.length)], ['treasury', 'TREASURY · ' + vaults.length]], fromTab, v => { fromTab = v; if (v === 'you') setFrom(you); else paintFrom(); });
    function paintFrom() {
      /* A treasury by its guild's name, in whatever letters it is written. */
      const tname = (h, tone) => K.tight(anyName(h.name, tone), K.L('TREASURY', tone));
      const head = from.kind === 'you' ? null : K.kv('PICKED', from.kind === 'treasury' ? tname(from, 'primary') : from.label, 'primary');
      if (fromTab === 'treasury') return void K.put(fromBody, head, vaults.length ? vaults.map(h => { const a = act('', () => setFrom(h)); a.replaceChildren(tname(h, from === h ? 'primary' : 'accent')); a.title = h.name + ' treasury · ' + h.id; return K.tight(a, K.sp(), K.L(K.up(h.signs.label || h.signs.id), 'hint')); }) : K.empty('NO TREASURY KEY HELD'));
      if (fromTab === 'replicant') {
        /* Everyone who holds Alpha is on the list (it scrolls inside its box), richest first; the field finds any
           replicant by name or id, with or without Alpha. */
        const holders = reps.filter(r => Number(r.alpha_ualpha) > 0).sort((a, b) => (b.alpha_ualpha || 0) - (a.alpha_ualpha || 0));
        const box = K.col(), count = K.L('', 'hint'), show = q => {
          const hits = q ? reps.filter(r => (r.name || '').toLowerCase().includes(q) || r.player_id === q).sort((a, b) => (b.alpha_ualpha || 0) - (a.alpha_ualpha || 0)) : holders;
          count.textContent = q ? K.num(hits.length) + ' OF ' + K.num(reps.length) : K.num(holders.length) + ' WITH ALPHA · OF ' + K.num(reps.length);
          K.put(box, hits.length ? hits.slice(0, 60).map(r => K.tight(act(named(r.player_id, r.name), () => setFrom(repHolder(r)), from.id === r.player_id ? 'primary' : 'accent'), K.sp(), alpha((r.alpha_ualpha || 0) / 1e6, 'hint'))) : K.empty(q ? 'NO REPLICANT' : 'NO ALPHA ON REPLICANTS'),
            hits.length > 60 ? K.L(K.num(hits.length - 60) + ' MORE · FIND BY NAME', 'hint') : null);
        };
        box.classList.add('as-list');
        show('');
        return void K.put(fromBody, head, K.entry('Find a replicant', 'FIND · NAME OR ID', '', v => show(v.trim().toLowerCase())), count, box);
      }
      K.put(fromBody, head);
    }

    /* The recipients already added: each by name, its stance, its amount, and a way to take it off. */
    function paintList() {
      const a = asset();
      if (!list.length) return void listBox.replaceChildren();
      K.put(listBox, ...list.map((r, i) => {
        const s = stanceOf(r.hit), line = K.tight(K.L(whoOf(r.hit) + (exact(r.hit) ? ' · ' + shortAddress(r.hit.address) : ''), s && s[0] === 'RIVAL' ? 'destructive' : ''), s ? K.B(s[0], s[1]) : null, K.sp(), a ? amount(r.base.toString(), a) : K.L(r.text),
          K.name(K.link('TAKE OFF', () => { list.splice(i, 1); paintAssets(); }, 'hint'), 'Take ' + whoOf(r.hit) + ' off'));
        line.dataset.recipient = r.hit.id || 'address';
        return line;
      }));
    }
    /* Who it goes to: found as it is typed, picked from a list, and echoed back in full (an outside address never as text). */
    function choose(hit) {
      to = hit;
      const st = stanceOf(hit), a = asset(), base = () => (a ? baseOf(text, expOf(a), a) : null);
      const add = K.link('ADD ANOTHER', () => {
        const b = base();
        if (!to || b == null) { status.replaceChildren(K.alert('AN AMOUNT FOR ' + whoOf(to) + ' FIRST', 'warning')); if (status.scrollIntoView) status.scrollIntoView({ block: 'nearest' }); return; }
        if (list.some(r => r.hit.to === to.to)) return void status.replaceChildren(K.alert(whoOf(to) + ' IS ON THE LIST', 'warning'));
        list.push({ hit: to, base: b, text });
        to = null; text = ''; amt.field.value = '';
        toEcho.replaceChildren(K.empty('NOBODY CHOSEN'));
        paintAssets();
      });
      const copy = K.link('COPY', async () => { try { await navigator.clipboard.writeText(hit.address); status.replaceChildren(K.L('COPIED', 'primary')); } catch (e) { status.replaceChildren(K.L('COULD NOT COPY', 'destructive')); } });
      /* Vault or address: chosen here, said on the button and in the ticket. The vault is where it always went. */
      const where = !hit.to_exact ? null : pick([[hit.id, 'THEIR VAULT'], [hit.to_exact, 'THIS ADDRESS']], hit.to, v => choose({ ...hit, to: v }));
      const at_ = exact(hit) ? K.kv('ADDRESS', K.T(shortAddress(hit.address), 'primary')) : null;
      if (at_) at_.title = hit.address;
      K.put(toEcho, K.kv('TO', act(whoOf(hit), () => hit.id && Shell.open(hit.id), 'primary')),
        outside(hit) ? K.kv('CHECKED', 'NO PLAYER', 'hint') : null,
        hit.guild_name || hit.guild_id ? K.kv('GUILD', anyName(hit.guild_name || hit.guild_id)) : null, st ? K.kv('STANCE', K.B(st[0], st[1])) : null, hit.kind && !outside(hit) ? K.kv('KIND', K.up(hit.kind)) : null, where, at_,
        K.tight(add, K.sp(), outside(hit) || exact(hit) ? copy : null, K.link('CHANGE', () => { to = null; toEcho.replaceChildren(K.empty('NOBODY CHOSEN')); paintAssets(); })));
      paintAssets();
    }
    const yours = id => reps.some(r => r.player_id === id);
    const playerHit = (id, name, guild, planet) => ({ kind: 'player', id, name, planet_id: planet || null, guild_id: guild || null, guild_name: guild && guild === acct.guild_id ? acct.guild_name || null : null, to: id });

    /* The route can name the recipient, the holder and the asset. */
    toEcho.append(K.empty('NOBODY CHOSEN'));
    if (want.to) {
      const rep = reps.find(r => r.player_id === want.to);
      if (rep) choose(playerHit(rep.player_id, rep.name, acct.guild_id));
      else {
        toEcho.replaceChildren(K.loading('FINDING ' + K.up(want.to)));
        S.sendLookup(want.to).then(r => {
          if (!ctx.alive() || to) return;
          const hits = (r && r.hits) || [];
          if (hits.length === 1) choose(hits[0]);
          else toEcho.replaceChildren(K.L(K.up((r && r.why) || (hits.length ? 'MORE THAN ONE MATCH' : 'NOBODY FOUND')), 'warning'));
        }, e => { if (ctx.alive()) toEcho.replaceChildren(K.failed(e)); });
      }
    }
    if (want.asset) denom = want.asset;
    const start = want.from && want.from !== me ? vaults.find(h => h.id === want.from) || (reps.find(r => r.player_id === want.from) ? repHolder(reps.find(r => r.player_id === want.from)) : null) : null;
    if (start) { fromTab = start.kind; fromTabs.set(fromTab); setFrom(start); } else { paintFrom(); paintAssets(); }

    /* CLEAR empties the form (who, what and how much, from whom) and stays on it; nothing was signed, so there is
       nothing to cancel but what was typed. */
    const clear = K.name(K.btn('CLEAR', 'secondary', () => { if (location.hash.replace(/\/$/, '') === '#you/send') ctx.refresh(); else Shell.go('#you/send'); }), 'Clear the send form');
    K.put(heldSec, assetRow, K.tight(amt, K.name(K.link('MAX', () => { const a = asset(); if (!a) return; amt.field.value = text = units(String(a.amount), expOf(a)).replace(/,/g, ''); changed(); }), 'Send all that is held')), facts, status, go, clear);
    clear.style.alignSelf = 'stretch';
    return { node: K.stack(K.sec('TO', listBox, toEcho), K.sec('FROM', fromTabs, fromBody), K.sec('SEND', heldSec)), choose, playerHit, stanceOf, chosen: () => [to, ...list.map(r => r.hit)].filter(Boolean).map(h => h.id || h.to) };
  }

  /* ── History ──────────────────────────────────────────────────────────── */
  /* D (app round 5): every counterparty by name (an address is looked up: a registered key or a vault names its owner;
     else it is OUTSIDE THE GAME, never the address), raids both ways (ORE SEIZED / ORE TAKEN, chip RAIDS), the in/out
     chart of Alpha a day (a bar pressed keeps that day), and SEND AGAIN / SEND BACK as tickets in place. */
  const POWER = ['infused', 'migrated', 'defusion_started', 'defusion_cancelled', 'defusion_completed', 'diversion_started', 'diversion_completed'], RAIDS = { seized: 'ORE SEIZED', forfeited: 'ORE TAKEN' };
  const when = t => { const ms = Date.parse(String(t || '').replace(' ', 'T').replace(/([+-]\d\d)$/, '$1:00')); return Number.isFinite(ms) ? ms : null; };
  /* Who an address belongs to, asked once a session (mcp_send_lookup: a registered key or a vault names its owner).
     Not found is asked again after a minute: the players may not all have been read yet. */
  const OWNERS = new Map();
  const ownerOf = address => {
    if (!OWNERS.has(address)) OWNERS.set(address, Promise.resolve().then(() => S.sendLookup(address)).then(r => { const h = ((r && r.hits) || [])[0]; return h && (h.kind === 'player' || h.kind === 'guild') && h.id ? { id: h.id, name: h.name || null, kind: h.kind } : (setTimeout(() => OWNERS.delete(address), 60000), { outside: true }); }, () => { OWNERS.delete(address); return null; }));
    return OWNERS.get(address);
  };
  /* D2: whose planet a player holds (a raid's other side), asked once a session (the chain's record, S.planetsOf). */
  const HOMES = new Map();
  const homeOf = id => {
    if (!HOMES.has(id)) HOMES.set(id, Promise.resolve().then(() => S.planetsOf([id])).then(m => (m && m[id]) || null, () => { HOMES.delete(id); return null; }));
    return HOMES.get(id);
  };
  /* A read the record draws without: its answer, or null when it fails or has not answered in a few seconds. */
  const quick = (p, ms) => Promise.race([Promise.resolve(p).then(v => (v && v.unread ? null : v), () => null), new Promise(ok => setTimeout(() => ok(null), ms || 4000))]);
  const DAY_MS = 86400000;

  window.YouActs = { isId, known, soft, say, units, baseOf, big, expOf, nameOf, alpha, amount, named, mine, sum, sign, drawSweep, drawSend, POWER, RAIDS, when, ownerOf, homeOf, quick, DAY_MS, OUTSIDE };
})();
