/* Structs Desktop — inviting a person to a guild, and changing its owner: the pieces two rooms share.
 *
 *   GuildInvites.pickRow({...})         a person (or a guild) to pick: SUI's result row
 *   GuildInvites.rankBox / rightsBox    the rank somebody comes in at (or has), and what they may do
 *   GuildInvites.offer(id, opts)        the INVITATION card of one message, read from the app by its id
 *   GuildInvites.box(view, opts)        the same card from a view already read
 *   GuildInvites.join(view)             the ticket that joins: your own account or a new one
 *   GuildInvites.setMember({...})       the ticket that changes a member's rank and rights
 *   GuildInvites.changeOwner({...})     the ticket that changes who owns the guild
 *   GuildInvites.answered(frame)        the line an answer is drawn as: [icon, words, tone]
 *
 * What an invitation's card says is the app's own reading of the chain and of the conversation (guild_invite.rs), never
 * the message's words: a message this app does not know as an invitation of yours, or to you, has nothing to press.
 * A guild you came to own, or stopped owning, is said on the window as `sx-guilds-changed`.
 */
(function () {
  'use strict';
  const K = window.Kit, S = window.ConsoleServices, Shell = window.Shell;
  const PID = /^1-\d{1,9}$/;
  const settle = p => Promise.resolve(p).then(v => ({ v }), e => ({ e }));
  const num = v => (v != null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
  /* (A ticket spells what moves: every digit.) */
  const alpha = (u, tone) => K.grams(num(u) == null ? null : u, tone, { exact: true });
  /* A person's name as it may be shown, then their id. */
  const person = (id, name) => { const n = Shell.named(name, id); return K.up(n && n !== id ? n : id || '—'); };
  const withId = (id, name) => { const n = person(id, name); return n === K.up(id || '—') ? n : n + ' ' + id; };
  const guildWords = v => K.up(v.guild_name && v.guild_name !== v.guild ? v.guild_name : v.guild);
  function span(ms) { const h = Math.max(0, ms) / 3600000; return h >= 24 ? Math.floor(h / 24) + ' D' : h >= 1 ? Math.floor(h) + ' H' : 'UNDER 1 H'; }
  const clock = ms => { const d = new Date(ms); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };

  /* o: {name, sub, pfp, icon, on, bad, end, act}. With `act` the row is a button. */
  function pickRow(o) {
    const a = K.el(o.act ? 'a' : 'div', 'sui-result-row'), left = K.el('div', 'sui-result-row-left-section'), pic = K.el('div', 'sui-result-row-portrait'), info = K.el('div', 'sui-result-row-player-info');
    if (o.pfp) { const f = K.el('div', 'sui-result-row-portrait-image'); f.append(K.pp(o.pfp, 44)); pic.append(f); } else { const g = K.el('div', 'sui-result-row-portrait-icon'); g.append(K.ic(o.icon || 'member', 'md')); pic.append(g); }
    info.append(K.L(K.up(o.name), o.bad ? 'destructive' : o.on ? 'primary' : null), K.L(K.up(o.sub || ''), 'hint'));
    /* A row that cannot be pressed offers no PICK (R4 #104: its state is said by the alert under it). */
    left.append(pic, info, o.bad ? K.ic('alert', 'sm', 'accent-destructive') : o.on ? K.ic('success', 'sm', 'accent-primary') : o.act || o.end ? K.L(o.end || 'PICK', 'accent') : null);
    a.append(left);
    if (o.on) a.setAttribute('aria-current', 'true');
    if (o.act) { a.href = '#'; a.setAttribute('role', 'button'); a.setAttribute('aria-label', 'Pick ' + o.name + (o.sub ? ', ' + o.sub : '')); a.addEventListener('click', e => { e.preventDefault(); o.act(); }); }
    return a;
  }
  function rows(...list) { const r = K.el('div', 'sui-result-rows hd-rows'); r.append(...list.filter(Boolean)); return r; }
  const tick = words => K.tight(K.ic('success', 'sm', 'accent-primary'), K.L(K.up(words)));

  /* What an officer may do, under the app's own names for it. ADMIN stands apart: it may change the owner. */
  const RIGHTS = [['members', 'MEMBERS'], ['token', 'TOKEN'], ['treasury', 'TREASURY'], ['stations', 'STATIONS'], ['join_rules', 'JOIN RULES'], ['details', 'DETAILS']];
  const WORDS = new Map(RIGHTS.concat([['admin', 'ADMIN']]));
  const known = list => [...WORDS.keys()].filter(r => Array.isArray(list) && list.includes(r));
  const mayWords = list => known(list).map(r => WORDS.get(r)).join(' · ');
  const warn = () => K.alert('ADMIN CAN CHANGE THE OWNER', 'warning');

  /* o: {rank, entry, better: the names ranked above, shut: why it cannot be set, change(rank)}. */
  function rankBox(o) {
    const entry = num(o.entry) || 101, body = K.col(), tag = K.el('span', 'ln sx-tight');
    let rank = o.rank;
    const draw = () => {
      const better = o.better ? o.better(rank) : [];
      K.put(tag, rank < entry ? K.B('OFFICER', 'solid') : K.B(rank === entry ? 'ENTRY' : 'RANK'));
      K.put(body, K.kv('MAY REMOVE', rank < entry ? 'RANK ' + (rank + 1) + ' AND WORSE' : 'NOBODY'), rank < entry && better.length ? K.kv('ABOVE THEM', better.slice(0, 2).join(' · ') + (better.length > 2 ? ' +' + (better.length - 2) : '')) : null);
    };
    const st = o.shut ? K.L(String(rank)) : K.step(rank, o.label || 'Rank they join at', v => { rank = v; draw(); o.change(v); }, 1, 101);
    draw();
    const s = K.sec('RANK', K.row(st, K.sp(), tag), body, o.shut ? K.L(o.shut, 'warning') : null);
    s.classList.add('gi-rank');
    return s;
  }
  /* o: {rights, shut, change(rights)}. Making tokens moves the treasury's Alpha, so TOKEN and TREASURY go together. */
  function rightsBox(o) {
    let on = new Set(known(o.rights));
    const s = K.sec('MAY DO'), body = s.querySelector('.sui-data-card-body');
    const set = (r, v) => {
      if (v) on.add(r); else on.delete(r);
      if (r === 'token' && v) on.add('treasury');
      if (r === 'treasury' && !v) on.delete('token');
      draw(r); o.change(known([...on]));
    };
    function draw(last) {
      const one = ([r, label]) => { const c = K.chk(label, on.has(r), v => set(r, v)), i = c.querySelector('input'); i.dataset.right = r; if (o.shut) i.disabled = true; return c; };
      const g = K.grid(2, ...RIGHTS.map(one)), a = K.col(one(['admin', 'ADMIN']));
      g.classList.add('gi-rights'); a.classList.add('gi-admin');
      K.put(body, g, a, on.has('admin') ? warn() : null, o.shut ? K.L(o.shut, 'warning') : null);
      if (last) { const i = body.querySelector('[data-right="' + last + '"]'); if (i) i.focus(); }
    }
    draw();
    s.classList.add('gi-may');
    return s;
  }

  /* A form under the open ticket's rows, the whole width of its card; the keys start in its first field. */
  function foot(...kids) {
    const card = [...document.querySelectorAll('.sx-float .sx-ticket-rows > .sui-data-card-body')].pop(), c = K.col(...kids);
    c.classList.add('hd-foot'); card.append(c);
    const first = c.querySelector('input'); if (first) first.focus();
  }
  const norm = s => String(s || '').trim().replace(/\s+/g, ' ').toUpperCase();


  /* ── A member's rank and rights ──────────────────────────────────────────
     Read first; what it lists is sent back with the signature, and the app refuses when anything moved. */
  async function setMember(o) {
    const pv = await S.memberPreview(o.guild, o.player, o.rank, o.rights);
    if (!pv || pv.guild !== o.guild || pv.player !== o.player || !Array.isArray(pv.messages)) throw Error('The change could not be read.');
    const refused = pv.ok === true ? null : (pv.problems || []).join('; ') || 'Refused.';
    if (!refused && !pv.messages.length) throw Error('Nothing to change.');
    const gives = known(pv.rights).filter(r => !known(pv.rights_now).includes(r)), takes = known(pv.rights_now).filter(r => !known(pv.rights).includes(r));
    const p = Shell.ticket({
      title: o.title || 'Rank and rights', verb: o.verb || 'SET', tone: o.tone || null, w: 340, refused,
      rows: [['GUILD', guildWords(pv)], ['MEMBER', withId(pv.player, pv.name)], pv.rank !== pv.rank_now ? ['RANK', pv.rank_now + ' → ' + pv.rank, 'primary'] : ['RANK', String(pv.rank)],
        /* What the rank change loses and gains, grouped (BY RANK · ON STATIONS · LADDER) as the page weighed it. */
        ...(pv.rank !== pv.rank_now && Array.isArray(o.weighs) ? o.weighs : []),
        gives.length ? ['GIVES', mayWords(gives), 'primary'] : null, takes.length ? ['TAKES BACK', mayWords(takes), 'warning'] : null, ['SIGNED BY', person(pv.signer, pv.signer_label)]],
      sign: async () => { await S.memberSet({ guild: o.guild, player: o.player, rank: o.rank, rights: o.rights, reviewed: pv.messages }); return { message: 'SENT' }; },
    });
    if (!refused) foot(gives.includes('admin') ? warn() : null);
    return p;
  }

  /* ── The owner ───────────────────────────────────────────────────────────
     One transaction, and the one that cannot be undone: the verb stays shut until the guild's name is typed. */
  async function changeOwner(o) {
    const pv = await S.ownerPreview(o.guild, o.player, o.holder, o.stay === true);
    if (!pv || pv.guild !== o.guild || !pv.account || pv.account.player !== o.player || pv.holder !== o.holder || pv.stay !== (o.stay === true) || !Array.isArray(pv.messages) || !pv.messages.length) throw Error('The change could not be read.');
    const goes = pv.goes || {}, name = guildWords(pv), from = K.up(pv.from_label || pv.from), keeps = (pv.keeps || []).filter(k => !k.yours).map(k => person(k.player, k.name)), yours = (pv.kept || []).map(k => person(k.player, k.name));
    let typed = '';
    const field = K.entry("Type the guild's name", 'TYPE ' + name, '', v => { typed = v; K.disable(go(), norm(typed) !== norm(name)); });
    const go = () => field.closest('.sx-float').querySelector('.sui-screen-btn.sui-mod-destructive') || K.el('a');
    const refused = pv.ok === true ? null : (pv.problems || []).join('; ') || 'Refused.';
    const p = Shell.ticket({
      title: 'Change the owner', verb: 'CHANGE THE OWNER', tone: 'destructive', w: 340, refused,
      /* R4 #105: the new owner is your own officer: neutral; the destructive commit carries the weight. */
      rows: [['GUILD', name], ['FROM', from], ['TO', withId(pv.holder, pv.holder_name)], pv.account.player !== pv.holder ? ['ACCOUNT', pv.account.player, 'primary'] : null,
        ['TREASURY', alpha(goes.treasury_ualpha, 'warning')], ['STAKE', alpha(goes.stake_ualpha, 'warning')], ['STATIONS', Array.isArray(goes.stations) ? goes.stations.join(', ') || 'NONE' : '—', 'warning'],
        pv.account.rank !== 1 ? ['RANK · ' + pv.account.player, pv.account.rank + ' → 1'] : null, pv.old_rank != null && pv.old_rank !== pv.old_after ? ['RANK · ' + from, pv.old_rank + ' → ' + pv.old_after] : null,
        ['YOUR RIGHTS', yours.length ? 'KEPT BY ' + yours.join(', ') : 'LOST', 'warning'],
        keeps.length ? ['KEEPS RIGHTS', keeps.slice(0, 4).join(', ') + (keeps.length > 4 ? ' +' + (keeps.length - 4) : ''), 'warning'] : null,
        ['SIGNED BY', from], ['CANNOT BE UNDONE', '', 'warning']],
      sign: async () => {
        if (norm(typed) !== norm(name)) throw Error("Type the guild's name.");
        const r = await S.ownerSign({ guild: o.guild, player: o.player, holder: o.holder, stay: o.stay === true, typed, reviewed: pv.messages });
        window.dispatchEvent(new CustomEvent('sx-guilds-changed'));
        return { message: r && r.done === true ? 'OWNER CHANGED' : 'SENT · CHECK THE OWNER BEFORE TRYING AGAIN' };
      },
    });
    if (!refused) { foot(field); K.disable(go(), true); }
    return p;
  }

  /* ── Join: with which account ─────────────────────────────────────────────
     A new one is made in the guild and held by you; your own leaves the guild it is in. Shut, with why, when it cannot. */
  function join(v) {
    const own = v.own || { ok: false, why: 'NOT READ' }, name = guildWords(v), im = own.impact || {}, box = 'gi-join-' + String(v.id).replace(/\W/g, '');
    let mine = false, label = '';
    const into = K.col(), facts = K.col(), labelled = K.entry('Label', 'LABEL · ' + name, '', x => { label = x.trim(); });
    const me = person(v.to, v.to_name);
    const paint = () => {
      const pick = K.radios(box, [['new', 'A NEW ACCOUNT'], ['own', me + ' · ' + v.to]], mine ? 'own' : 'new', x => { mine = x === 'own'; paint(); });
      if (own.ok !== true) { pick[1].querySelector('input').disabled = true; pick[1].classList.add('gi-shut'); }
      K.put(into, ...pick, own.ok !== true ? K.L(K.up(own.why || 'CANNOT JOIN'), 'warning') : null);
      K.put(facts, ...(mine ? [own.leaves ? K.kv('YOU LEAVE', K.up(own.leaves_name || own.leaves), 'warning') : null, own.leaves && own.rank ? K.kv('YOUR RANK THERE', own.rank + ' · LOST', 'warning') : null,
        im.share_after_mw != null ? K.kv('YOUR POWER', (() => { const s = K.L('', im.online_after === false ? 'destructive' : 'warning'); K.add(s, [K.watts(im.share_now_mw), ' → ', K.watts(im.share_after_mw)]); return s; })()) : null, im.online_after === false ? K.kv('AFTER', 'SHORT OF POWER', 'destructive') : null]
        : [labelled, K.kv('HELD BY', 'YOU'), K.kv('YOUR GUILD', 'UNCHANGED'), K.kv('COST', 'NONE')]));
    };
    paint();
    const p = Shell.ticket({
      title: 'Join ' + name, verb: 'JOIN', w: 340,
      /* R10G: neither way moves stake: your own account accepts (GuildMembershipInviteApprove), a new one is signed in
         by proxy (GuildMembershipJoinProxy); only a direct join redelegates infusions. */
      rows: [['MEMBER OF', name, 'primary'], ['RANK', String(v.rank)], mayWords(v.rights) ? ['YOU MAY DO', mayWords(v.rights), 'primary'] : null, ['INFUSION MOVED', 'NONE']],
      sign: async () => { await S.inviteAccept(v.id, mine, mine ? null : label || null); return { message: mine ? 'SENT' : 'ACCEPTED' }; },
    });
    foot(K.L('JOIN WITH', 'hint'), into, facts);
    return p;
  }

  /* ── The card ────────────────────────────────────────────────────────────
     opts: {alive, changed, answers}: whether the screen is still there, what to do after an act, and how many answers
     to the invitation the conversation holds. */
  const WORD = { offered: ['OFFERED', 'warning'], accepted: ['JOINING', 'default'], stuck: ['STUCK', 'destructive'], joined: ['JOINED', 'solid'], declined: ['DECLINED', 'default'], withdrawn: ['WITHDRAWN', 'default'], expired: ['EXPIRED', 'default'] };
  const ENDED = ['joined', 'declined', 'withdrawn', 'expired'];
  function shell(badge, ...kids) { const s = K.sec('INVITATION', ...kids); s.dataset.card = 'invite'; s.classList.add('hd-offer'); if (badge) s.dataset.state = badge; return s; }
  function box(v, opts) {
    const w = v.mine && v.state === 'offered' ? ['WAITING', 'warning'] : WORD[v.state] || [K.up(v.state || 'INVITATION'), 'default'];
    const status = K.col(), btns = [];
    const act = (label, mod, run) => { const b = K.btn(label, mod, async () => {
      btns.forEach(x => K.disable(x, true)); K.put(status, K.loading('WORKING'));
      const r = await settle(run());
      if (!opts.alive()) return;
      K.put(status, r.e ? K.failed(r.e) : null);
      btns.forEach(x => K.disable(x, false));
      if (!r.e && r.v !== false) opts.changed();
    }); btns.push(b); return b; };
    const dossier = K.link('OPEN ' + K.up(guildWords(v)), () => Shell.dossier(v.guild)), words = mayWords(v.rights);
    const top = K.tight(K.whole(guildWords(v)), K.L(v.guild, 'hint'), K.sp(), K.B(w[0], w[1]));
    const to = K.kv('TO', K.link(person(v.to, v.to_name), () => Shell.dossier(v.to))), rank = K.kv('RANK', String(v.rank)), may = words ? K.kv('MAY DO', words) : null;
    const ends = K.kv('ENDS', span(Number(v.ends_ms) - Date.now()));
    const withdraw = () => act('WITHDRAW', 'secondary', () => S.inviteWithdraw(v.id));
    const theirs = v.owner && v.owner === v.from ? person(v.from, v.from_name) + ' · STAYS' : person(v.owner, v.owner_name);
    let body;
    if (v.state === 'offered' && v.mine) body = [to, rank, may, ends, K.tight(dossier), K.row(K.sp(), withdraw())];
    else if (v.state === 'offered') body = [K.kv('YOU COME IN AT', 'RANK ' + v.rank, 'primary'), words ? K.kv('YOU MAY DO', words, 'primary') : null, K.kv('OWNER', theirs), K.kv('MEMBERS', v.members == null ? '—' : K.num(v.members)), ends,
      K.tight(dossier), K.row(K.sp(), act('DECLINE', 'secondary', () => S.inviteDecline(v.id)), act('JOIN', 'primary', () => join(v)))];
    else if (v.state === 'stuck') body = [to, rank, may, K.alert(K.up(v.error || 'Not let in'), 'destructive'), K.tight(dossier), K.row(K.sp(), v.player ? null : withdraw(), act('RETRY', 'primary', () => S.inviteAdmit(v.guild, { id: v.id })))];
    else if (v.state === 'accepted') body = [v.mine ? to : null, K.kv(v.mine ? 'JOINS AS' : 'YOUR ACCOUNT', v.player || 'JOINING', v.player ? 'primary' : 'warning'), rank, may, v.player ? K.kv('NEXT', 'RANK AND RIGHTS', 'warning') : null, K.tight(dossier), v.mine && !v.player ? K.row(K.sp(), withdraw()) : null];
    else if (v.state === 'joined') body = [K.kv('JOINED AS', person(v.to, v.to_name) + (v.player && v.player !== v.to ? ' · ' + v.player : ''), 'primary'), rank, may, num(v.done_ms) ? K.kv('AT', clock(Number(v.done_ms))) : null,
      K.tight(dossier, K.sp(), v.mine && PID.test(v.player || '') ? K.link('CHANGE', () => Shell.open(v.player, 'guild')) : null)];
    else body = [v.mine ? to : null, rank, K.tight(dossier)];
    return shell(v.state, top, ...body, status);
  }

  /* One invitation by its message. The card stands at once with what was last read; it reads again while something is
     still to come (the app admits the account a few blocks after it is accepted), and never once it has ended. */
  const READ = new Map(), FRESH_MS = 4000;
  function offer(id, opts) {
    const host = K.col(); host.classList.add('hd-host'); host.dataset.offer = id;
    const alive = () => opts.alive() && host.isConnected;
    let timer = null;
    const paint = v => { K.put(host, box(v, { alive, changed: () => { READ.delete(id); read(); if (opts.changed) opts.changed(); } })); };
    async function read() {
      clearTimeout(timer);
      const r = await settle(S.inviteState(id));
      if (!opts.alive()) return;
      if (r.e) {
        /* Not an invitation of ours or to us (or one too old to be found): named, with nothing to press. */
        if (!READ.has(id)) K.put(host, shell('', K.tight(K.L(K.up(opts.guild || '')), K.sp(), K.B(/not known/i.test(String((r.e && r.e.message) || r.e)) ? 'NOT YOURS' : 'NOT READ'))));
        return;
      }
      READ.set(id, { v: r.v, at: Date.now(), answers: opts.answers || 0 });
      if (READ.size > 200) READ.delete(READ.keys().next().value);
      if (!host.isConnected) return;
      /* A card with an act under way is left as it is. (The first wait has no state yet: that one is replaced.) */
      if (!host.querySelector('[data-state] .sx-loading')) paint(r.v);
      if (r.v.state === 'accepted' || r.v.state === 'stuck') timer = setTimeout(() => { if (alive()) read(); }, 5000);
    }
    const was = READ.get(id);
    if (was) paint(was.v); else K.put(host, shell('', K.loading('READING')));
    /* An answer came in since it was read: it is read again at once. */
    if (!was || was.answers !== (opts.answers || 0) || (!ENDED.includes(was.v.state) && Date.now() - was.at > FRESH_MS)) setTimeout(read, 0);
    else if (was.v.state === 'accepted' || was.v.state === 'stuck') timer = setTimeout(() => { if (alive()) read(); }, 5000);
    return host;
  }
  const answered = f => (f.kind === 'accept' ? ['success', 'INVITATION ACCEPTED', 'primary'] : f.kind === 'decline' ? ['close', 'INVITATION DECLINED', 'hint'] : ['close', 'INVITATION WITHDRAWN', 'hint']);

  window.GuildInvites = { pickRow, rows, rankBox, rightsBox, mayWords, known, offer, box, join, setMember, changeOwner, answered, person, withId, tick, span, warn, foot, isPlayer: id => PID.test(String(id || '')) };
})();
