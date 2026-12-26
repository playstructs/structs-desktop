/* Structs Desktop — a guild's own page (0-), opened in place over any room: how big it is, what stands between us, and what
 * you can do about it: join, buy in, set your stance, talk to them.
 *
 * It stands in the frame every object page has (rooms/page.js). The readings, the ways in and the tickets are
 * rooms/guild-acts.js's. A guild you run is the same page, with the way to its rooms.
 */
(function () {
  'use strict';
  const K = window.Kit, S = window.ConsoleServices, Shell = window.Shell, Paint = window.ConsolePaint, P = window.ConsoleParts, X = window.ConsoleEnergy, A = window.GuildActs, C = window.ConsoleGuild, Pg = window.ConsolePage, O = window.ConsolePages, G = window.ConsoleGrid;
  const { n0, many, mw, low, num, grams, small, at } = X, { facts, cols, pic, canvas, link, art } = O, el = K.el, up = K.up, TABS = ['OVERVIEW', 'MEMBERS', 'STATIONS', 'BETWEEN US'];
  const open = id => () => Shell.open(id), STANCE = { ally: ['Your ally', 'primary'], partner: ['Your partner', 'primary'], rival: ['Your rival', 'destructive'], yours: ['Your guild', 'primary'], none: ['Neutral', 'hint'] };
  const person = (id, name) => up(Shell.named(name || P.nameOf(id), id) || id);

  function read(id) {
    return Promise.all([A.readOther(id), A.heldFounders().catch(() => new Map()), A.settle(window.ConsoleServices.depots ? S.depots() : Promise.resolve(null)), A.settle(S.guildMembers(id)), A.settle(S.guildPeople ? S.guildPeople() : Promise.resolve(null))])
      .then(([d, held, depots, members, people]) => ({ d, held: held.has(id), depot: ((depots.v && depots.v.depots) || []).find(z => z.guild_id === id) || null, members, folk: ((people.v && people.v.guilds) || []).find(z => z && z.id === id) || null }));
  }
  function guild(ctx, id, tab) {
    if (tab === 'token') return void Shell.go('#guild/bank/' + id);
    const view = ['members', 'stations', 'between-us'].includes(tab) ? tab : 'overview';
    O.page(ctx, id, view, () => read(id), ({ d, held, depot, members, folk }) => {
      const o = d.over || {}, e = d.entry || {}, pol = e.policy || {}, b = d.board || {}, name = up(A.gname(id) || b.name || o.name || id), yours = d.stance === 'yours' || (d.me && d.me.guild_id === id), run = yours || held;
      const war = d.one.v && Array.isArray(d.one.v.guilds) ? d.one.v.guilds.find(x => x.guild_id === id) : null, t = war && war.totals, homes = G.ofGuild(A.gridRows({ grid: d.grid }) || [], id), cap = homes.filter(z => z.owns || z.entry).reduce((n, z) => n + (num(z.s.capacity_mw) || 0), 0), land = homes.find(z => z.entry) || null;
      const bank = ((d.banks.v && d.banks.v.banks) || []).find(z => z && z.guild_id === id) || null, slot = K.col(), acts = run ? [] : A.otherActs(ctx, d, slot, A.gname(id) || id, false, true), first = acts.find(a => !a.shut && a.label !== 'DECLINE' && a.label !== 'SET STANCE'), st = STANCE[yours ? 'yours' : d.stance] || STANCE.none;
      const invited = !!(d.offer || d.invited), count = o.member_count === null || o.member_count === undefined ? b.members : o.member_count, lead = [];
      if (run) lead.push(at(K.btn(yours ? 'YOUR GUILD' : 'RUN IT', 'primary', yours ? '#guild/rivalry' : '#guild/run/' + id), 'open')); else if (first) lead.push(at(K.btn(first.label, 'primary', first.act), first.label));
      const owner = A.PID.test(o.owner || '') ? o.owner : null, humans = folk && num(folk.players);
      const who = () => { const list = members.v && members.v.guild_id === id && Array.isArray(members.v.members) ? members.v.members : null; return list && list.slice().sort((x, y) => (num(x.rank) === null ? 1e9 : x.rank) - (num(y.rank) === null ? 1e9 : y.rank)); };
      const memberRows = (n, sub, only) => { const all = who(), some = only && all ? all.filter(only) : null, list = some && some.length ? some : all; if (!list) return [Pg.none(members.e ? 'NOT READ' : 'READING', members.e ? 'warning' : null)]; const l = list.slice(0, n); P.learn(l.slice(0, 40).map(m => m.player_id)); return l.length ? l.map(m => Pg.line({ icon: C.pface(m.player_id, 24), name: person(m.player_id, m.name), sub: sub(m, members.v.block_secs), end: 'Rank ' + (num(m.rank) === null ? '—' : m.rank), act: open(m.player_id) })) : [Pg.none('NOBODY')]; };
      return {
        name, kind: 'Guild', art: (() => { const x = art('guild'); setTimeout(() => A.mark(id, x), 0); return x; })(), state: invited ? ['It invited you', 'warning'] : d.asked ? ['You asked to join', 'warning'] : held && !yours ? ['You run it', 'primary'] : st, tabs: ctx.obj.tabs(TABS),
        figs: [[count === null || count === undefined ? '—' : n0(count), 'Members'], [homes.length ? mw(cap) : '—', 'Power'], [num(b.alpha) === null ? '—' : grams(num(b.alpha)), 'Alpha infused'], [t ? (() => { const n = (num(t.ore_taken_g) || 0) - (num(t.ore_lost_g) || 0); return (n > 0 ? '+' : n < 0 ? '−' : '') + C.ore(Math.abs(n)); })() : yours ? '—' : '0', yours ? 'Between us' : 'Ore, us against them', t && num(t.ore_lost_g) > num(t.ore_taken_g) ? 'destructive' : t && num(t.ore_taken_g) ? 'primary' : '']],
        links: [owner ? link('member', person(owner, o.names && o.names[owner]), 'Owns it', open(owner)) : null, land ? link('transfers', G.stationTitle ? up(G.stationTitle(land.s)) : land.s.id, 'New members land here', open(land.s.id)) : null, bank ? link('send-alpha', up(bank.token_name || bank.tag || 'ITS TOKEN'), 'One is ' + (num(bank.ratio) > 0 ? grams(bank.ratio * 1e6) : '—'), () => Shell.go('#guild/bank/' + id)) : null,
          depot ? link('fleet-tile', 'ITS DEPOT', depot.exposed ? many(depot.exposed, 'ship') + ' could be destroyed now' : depot.listings.some(l => l.ask && l.stock) ? 'Sells ships' : 'Nothing for sale', () => Shell.go('#guild/depot/' + id), depot.exposed ? 'destructive' : 'hint') : null],
        lead, acts: run ? [] : acts.filter(a => a !== first).map(a => ({ label: a.label, act: a.act, tone: a.tone === 'destructive' ? 'destructive' : 'secondary', shut: a.shut })),
        body: [slot, ...(view === 'members' ? [Pg.list('MEMBERS', memberRows(200, (m, s) => (m.online === false ? 'In the dark, ' : '') + 'seen ' + low(A.quietOf(m, s))), { end: small(n0(count || 0), 'hint') })] : view === 'stations' ? stations() : view === 'between-us' ? between() : over())],
      };
      function war14() {
        const days = d.one.v ? C.daysOf(d.one.v) : [], has = days.some(q => q.up || q.dn);
        return has ? pic(canvas(ctx, 'Ore each day between us', (x, w, h) => { const top = Math.max(1, ...days.map(q => Math.max(q.up, q.dn))), mid = Math.round((h - 14) / 2), slot_ = w / days.length, bw = Math.round(slot_ * .6); x.font = '8px DirectiveZero'; x.textBaseline = 'top'; x.textAlign = 'center'; x.fillStyle = Paint.colour('border-subtle'); x.fillRect(0, mid, w, 1); days.forEach((q, i) => { const cx = Math.round(slot_ * i + slot_ / 2); for (const [n, u, c] of [[q.up, true, 'accent-primary'], [q.dn, false, 'accent-destructive']]) { const H = n ? Math.max(2, Math.round(n / top * (mid - 14))) : 0; if (!H) continue; x.fillStyle = Paint.colour(c); x.fillRect(cx - bw / 2, u ? mid - H : mid + 1, bw, H); x.fillStyle = Paint.colour('text-body'); x.fillText(C.ore(n), cx, u ? mid - H - 10 : mid + H + 3); } if (i % 2 === 0) { x.fillStyle = Paint.colour('text-hint'); x.fillText(new Date(q.t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }), cx, h - 9); } }); x.textAlign = 'left'; }), 150) : null;
      }
      function against() {
        const by_ = (t && t.raids_by) || {}, on = (t && t.raids_on) || {};
        return Pg.list('US AGAINST THEM', t ? [['Ore taken', C.ore(num(t.ore_taken_g) || 0), C.ore(num(t.ore_lost_g) || 0)], ['Raids won', n0(by_.landed || 0) + ' of ' + n0(by_.total || 0), n0(on.landed || 0) + ' of ' + n0(on.total || 0)], ['Ships destroyed', n0(t.hulls_killed || 0), n0(t.hulls_lost || 0)]].map(([k, us, them]) => { const x = el('div', 'eg-kv eg-kvr gp-vs'); x.append(small(k, 'hint'), small(us, 'primary'), small(them, 'destructive')); return x; }) : [Pg.none('NO RAIDS EITHER WAY')], { end: small('14 days', 'hint') });
      }
      function raiders() { const l = A.raidersOnUs(war, d); P.learn(l.slice(0, 20).map(q => q.id)); return Pg.list('WHO OF THEM RAIDS US', l.length ? l.slice(0, 20).map(q => Pg.line({ icon: C.pface(q.id, 24), name: person(q.id, q.name), sub: many(q.raids, 'raid'), end: q.ore === null ? '' : C.ore(q.ore) + ' ore', endTone: 'destructive', act: open(q.id) })) : [Pg.none('NOBODY')]); }
      function joinFacts() {
        const im = e.impact || null, mine = d.own && d.own.me && num(d.own.me.rank), rank = d.offer ? d.offer.rank : num(pol.entry_rank) !== null ? pol.entry_rank : o.entry_rank, now = im && num(im.share_now_mw), then = im && num(im.share_after_mw);
        return facts('IF YOU JOIN', [['Way in', invited ? 'Invited' : pol.direct_open ? 'Open' : pol.label ? low(pol.label) : 'Not read', invited ? 'warning' : ''], ['Your rank', (mine === null || mine === undefined ? '—' : mine) + ' → ' + (rank === null || rank === undefined ? '—' : rank)], ['Your station gives you', (now === null || now === undefined ? '—' : mw(now)) + ' → ' + (then === null || then === undefined ? '—' : mw(then)), then < now ? 'warning' : ''], ['After it you are', im ? (im.online_after === false ? 'In the dark' : im.online_after ? 'Lit' : '—') : '—', im && im.online_after === false ? 'destructive' : ''], ['Your guild', d.own ? 'You leave ' + (A.gname(d.own.guild_id) || d.own.guild_id) : 'You have none']]);
      }
      function over() {
        return [war14(), cols(...[run ? null : [joinFacts()], yours ? null : [against(), raiders()], [Pg.list('WHO LEADS IT', memberRows(5, m => (m.online === false ? 'In the dark' : num(m.headroom_mw) !== null ? mw(m.headroom_mw) + ' spare' : 'Member'), m => num(m.rank) !== null && num(m.rank) < 101)), facts('WHO IS IN IT', [['People', humans === null || humans === undefined ? '—' : n0(humans)], ['Replicants', folk && num(folk.replicants) !== null ? n0(folk.replicants) : '—'], ['Planets finished', num(b.planets_complete) === null ? '—' : n0(b.planets_complete)]])]].filter(Boolean))];
      }
      function stations() {
        return [Pg.list('STATIONS', d.grid.e ? [Pg.none('NOT READ', 'warning')] : homes.length ? homes.slice(0, 40).map(z => { const p = G.loadPct(z.s); return Pg.line({ icon: K.ic('transfers', 'md'), name: up(G.stationTitle ? G.stationTitle(z.s) : z.s.id), sub: (z.entry ? 'New members land here' : z.owns ? 'The guild’s' : 'Members on it') + ', ' + many(z.members || 0, 'member'), end: (z.s.share_mw === null || z.s.share_mw === undefined ? '—' : mw(z.s.share_mw) + ' each') + (p === null ? '' : ', ' + Math.round(p) + '% used'), endTone: p > 97 ? 'destructive' : 'hint', act: open(z.s.id) }); }) : [Pg.none('ON NO STATION')], { end: small(n0(homes.length), 'hint') })];
      }
      function between() {
        const since = A.stanceSince(d);
        return [war14(), cols(...[yours ? null : [facts('STANCE', [['Yours', st[0], st[1]], ['You set it', since ? K.ago(since).toLowerCase() + ' ago' : '—'], ['They', t && num(t.raids_on && t.raids_on.total) ? 'Raid us' : 'Leave us alone', t && num(t.raids_on && t.raids_on.total) ? 'destructive' : '']])], yours ? null : [against()], [raiders()]].filter(Boolean))];
      }
    });
  }
  window.Obj.register('0', { bare: true, tabs: TABS, render: guild });
  /* Depot 12-N is guild 0-N's: its page is its place in Guild, Depot. */
  window.Obj.register('12', { bare: true, tabs: null, render: (ctx, id) => { location.hash = '#guild/depot/' + id.replace(/^12-/, '0-'); } });
})();
