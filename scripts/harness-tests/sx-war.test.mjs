// War ▸ Targets and the odds under it: which planet, which raider, what it costs, and the one signature that sends it.
// Run from the repo root.
import { check, done, settle, go, calls, text } from './_sx.mjs';
import { at, $, $$, say, btn, off, press, blank } from './_war.mjs';

const last = (w, c) => calls(w, c).at(-1), rows = w => $$(w, '.wr-rows .wr-row'), sel = w => $(w, '.wr-rows .wr-on');

/* ── The odds ── */
{
  const w = await at('#war/targets'), P = w.ConsoleOdds.pure, x = (i, odds, lost, secs) => ({ i, p: odds, odds, lost, secs }), free = i => ({ id: '1-' + i });
  check('no raid is called certain or hopeless: the forecast stays inside what real raids showed', P.honest(1) === .92 && P.honest(0) === .05 && P.honest(9) === .92 && P.honest(-1) === .05);
  check('no raid is called free of losses', String(w.ConsoleOdds.told([0, 0])) === '0,2' && String(w.ConsoleOdds.told([1.6, 4.4])) === '2,4');
  const p = P.picks([x(1, .9, [2, 5], 300), x(2, .85, [0, 2.2], 280), x(3, .7, [2, 5], 100), x(4, .4, [0, 0], 10)], free);
  check('up to three raiders, each better at one thing', p.map(q => q.tag + q.i).join() === 'SUREST1,LEAST TO LOSE2,FIRST THERE3', p.map(q => q.tag + q.i).join());
  check('…two that say the same are one, and a much worse one is never offered for its speed', P.picks([x(1, .9, [0, 1], 300), x(2, .89, [0, .5], 290), x(4, .4, [0, 0], 10)], free).length === 1);
  check('nobody free to fly it, no pick', P.picks([x(1, .9, [0, 1], 300)], () => null).length === 0);
  check('likely ore a minute: nothing read is not zero', P.worth(null, x(1, .9, [0, 1], 60)) === null && P.worth(100, x(1, .5, [0, 1], 60)) === 25);
  check('a target\'s odds come from the rules run on both fleets', (o => !!o && o.all.length > 0 && o.all.every(q => q.odds >= .05 && q.odds <= .92))(w.ConsoleOdds.of(sel(w).dataset.planet)));

/* ── The list ── */
  check('the counts, the four ways to sort, a full page of targets, the first picked', /ALL ?64 ?OPEN ?32 ?RIVALS ?16 ?ORDER ?7/.test(say($(w, '.wr-nav'))) && $$(w, '.wr-h').length === 4 && rows(w).length >= 3 && !!sel(w), say($(w, '.wr-nav')));
  check('each row says its planet, whose it is and why it can or cannot be raided, its ore, odds and time', rows(w).every(r => /\d+g/.test(say(r)) && r.getAttribute('aria-label').includes('odds')), rows(w).map(say).join(' / '));
  btn(w, /^OPEN ?32$/).click(); await settle(w, 200);
  check('OPEN lists only what is open now', w.ConsoleLive && rows(w).length > 0 && rows(w).every(r => !/shield \d/i.test(say(r))), rows(w).map(say).join(' / '));
  btn(w, /^ALL ?64$/).click(); await settle(w, 100);
  btn(w, 'Ore').click(); await settle(w, 100);
  const ore = rows(w).map(r => Number(/, (\d+)g? ore/.exec(r.getAttribute('aria-label'))[1]));
  check('sorted by ore, the most first', ore.every((v, i) => !i || v <= ore[i - 1]), ore.join());

/* ── One target ── */
  rows(w)[1].click(); await settle(w, 60);
  const p1 = rows(w)[1].dataset.planet;
  check('picking a row puts it in the address, so it can be reopened and sent', w.location.hash.startsWith('#war/targets/' + p1) && sel(w).dataset.planet === p1, w.location.hash);
  await settle(w, 500);
  check('the plan the app writes for this pair is read before anything can be signed', last(w, 'mcp_ticket_preview').args.args.planet === p1 && !calls(w, 'mcp_ticket_sign').length);
  $(w, '.wr-rows').dispatchEvent(new w.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true })); await settle(w, 80);
  check('the arrows move through the list', sel(w).dataset.planet === rows(w)[2].dataset.planet, sel(w).dataset.planet);
  check('every icon on show is one the game has', !blank(w).length && $$(w, '.wr-step i').length === 2, blank(w).join());
  check('a target opens on the map, in the simulator and in a channel', ['Map', 'Test it', 'Message'].every(t => !!btn(w, t)));
  btn(w, 'Test it').click(); await settle(w, 60);
  check('TEST IT takes the planet and the raider to the simulator', /^#sim\/(raid|siege)\/2-\d+\/1-\d+$/.test(w.location.hash), w.location.hash);
  w.close();
}

/* ── Sending ── */
{
  const w = await at('#war/targets', 24, 'quiet', { mcp_ticket_preview: a => ({ act: 'raid', planet: a.args.planet, raider: a.args.raider, reviewed: 'x', signs_words: 'one signature · no charge', effect: [], refusal: null }), mcp_ticket_sign: a => ({ ok: true, act: 'raid', result: { words: 'RAID SENT' } }) });
  const strong = rows(w).find(r => Number((/(\d+)%/.exec(say(r)) || [])[1]) > 80); strong.click(); await settle(w, 600);
  const planet = strong.dataset.planet, send = btn(w, /^SEND [A-Z]/);
  check('SEND names who goes, and is ready once the plan is read', !!send && !off(send), say($(w, '.wr-deal')));
  send.click(); await settle(w, 200);
  const s = last(w, 'mcp_ticket_sign');
  check('a likely raid is one press: it signs the raid act for that planet and raider', !!s && s.args.act === 'raid' && s.args.args.planet === planet && /^1-\d+$/.test(s.args.args.raider), JSON.stringify(s && s.args));
  check('…and then the button is the way to watch it', !!btn(w, 'WATCH') && !btn(w, /^SEND [A-Z]/), say($(w, '.wr-deal')));
  check('…pressed twice, it is sent once', (send.click(), await settle(w, 200), calls(w, 'mcp_ticket_sign').length === 1));
  w.close();
}
{
  /* What costs something is asked twice; what the app refuses says why and cannot be pressed. */
  const w = await at('#war/targets', 24, 'quiet', { mcp_ticket_preview: a => ({ act: 'raid', planet: a.args.planet, raider: a.args.raider, reviewed: 'x', signs_words: 'one signature', effect: [{ label: 'HOME', value: 'open while away', warn: true }], refusal: null }), mcp_ticket_sign: () => ({ ok: true, act: 'raid', result: {} }) });
  await settle(w, 500);
  check('what it costs is beside the button', /Home open while away/i.test(say($(w, '.wr-deal'))), say($(w, '.wr-deal')));
  await press(w, /^SEND [A-Z]/, 80);
  check('…and it is asked again before it is signed', !calls(w, 'mcp_ticket_sign').length && !!btn(w, 'YES, SEND ANYWAY'), say($(w, '.wr-deal')));
  rows(w)[2].click(); await settle(w, 500);
  check('…looking at another target forgets the yes', !btn(w, 'YES, SEND ANYWAY'));
  w.close();
  const no = await at('#war/targets', 24, 'quiet', { mcp_ticket_preview: a => ({ act: 'raid', planet: a.args.planet, raider: a.args.raider, effect: [], refusal: { words: 'Its fleet is already raiding.' } }) });
  await settle(no, 500);
  check('a refused raid says why, and cannot be sent', /already raiding/i.test(say($(no, '.wr-deal'))) && off(btn(no, /^SEND [A-Z]/)), say($(no, '.wr-deal')));
  no.close();
  const bad = await at('#war/targets', 24, 'quiet', { mcp_ticket_preview: a => ({ act: 'raid', planet: a.args.planet, raider: a.args.raider, reviewed: 'x', signs_words: '', effect: [], refusal: null }), mcp_ticket_sign: () => { throw new Error('account sequence mismatch'); } });
  const st = rows(bad).find(r => Number((/(\d+)%/.exec(say(r)) || [])[1]) > 80); st.click(); await settle(bad, 600);
  await press(bad, /^SEND [A-Z]/, 300);
  check('a signature that failed says so, and nothing is shown as sent', /sequence mismatch/i.test(say($(bad, '.wr-deal'))) && !btn(bad, 'WATCH'), say($(bad, '.wr-deal')));
  bad.close();
}

/* ── Best puts what can be won first ── */
{
  const w = await at('#war/targets', 24, 'quiet'); await settle(w, 900);
  const O = w.ConsoleOdds, W = w.ConsoleWar, was = O.of, all = W.ranking().filter(p => { const o = was(p); return o && o.all && o.all.length && !W.taken(p) && !W.there(p); }), rich = all[0];
  O.of = p => { const o = was(p); return p !== rich ? o : Object.assign({}, o, { side: Object.assign({}, o.side, { stored_ore: 1e9 }), all: [Object.assign({}, o.all[0], { odds: O.FLOOR / 2 })] }); };
  const now = W.ranking().filter(p => all.includes(p));
  const weak_ = p => { const o = O.of(p); return !!(o && o.all && o.all[0] && o.all[0].odds < O.FLOOR); };
  check('the raid picked for you is never an unlikely one while a likely one is listed', !now.some(p => !weak_(p)) || !weak_(now[0]), now[0]);
  check('a raid nobody would send never outranks one worth sending, however much ore is there', all.length > 3 && now[now.length - 1] === rich, now.indexOf(rich) + ' of ' + now.length);
  w.close();
}

/* ── The richest are all unlikely: what rises in their place is weighed before the order stands ── */
{
  const many = Array.from({ length: 60 }, (_, i) => ({ planet: '2-' + (90001 + i), player: '1-' + (90001 + i), name: 'Tern ' + i, stored_ore: 100 - i, shield: 275 }));
  const w = await at('#war/targets', 24, 'quiet', { mcp_war_targets: () => ({ rows: many, total: 60, counts: { raidable: 60, window_open: 0, rivals: 0, picked: 0 }, scanned_at_ms: Date.now() - 9e5 }), mcp_war_look: () => ({}) });
  await settle(w, 300);
  const O = w.ConsoleOdds, tell = new Set(), asked = new Set(many.slice(0, 30).map(r => r.planet)), odds = p => (Number(p.slice(2)) === 90046 ? .92 : .05);
  O.of = p => (asked.has(p) ? { at: Date.now(), side: { planet_id: p, stored_ore: 100 - (Number(p.slice(2)) - 90001), structs: [] }, all: [{ i: 0, p: odds(p), odds: odds(p), lost: [0, 2], secs: 120 }] } : null);
  O.want = l => { const news = l.filter(p => /^2-9\d{4}$/.test(p) && !asked.has(p)).slice(0, 8); news.forEach(p => asked.add(p)); if (news.length) setTimeout(() => tell.forEach(f => f()), 5); return Promise.resolve(); };
  O.watch = f => { tell.add(f); return () => tell.delete(f); };
  w.location.hash = '#command'; await settle(w, 300); w.location.hash = '#war/targets'; await settle(w, 300);
  btn(w, 'LOOK AGAIN').click(); await settle(w, 900);
  check('a likely raid below the thirty richest comes first once they prove unlikely', rows(w)[0].dataset.planet === '2-90046', rows(w).map(x => x.dataset.planet).join(' '));
  check('no raid nobody has weighed is left on the page', rows(w).every(x => asked.has(x.dataset.planet)), rows(w).filter(x => !asked.has(x.dataset.planet)).length);
  w.close();
}

/* ── Every state ── */
{
  let w = await at('#war/targets', 24, 'failed');
  check('targets that were not read say so, with a retry; the counts are dashes, never zeros', /TARGETS NOT READ/.test(text(w)) && !!btn(w, 'TRY AGAIN') && /ALL ?— ?OPEN ?—/.test(text(w)), text(w));
  w.close();
  w = await at('#war/targets', 24, 'slow');
  check('while the list is read it says so', /READING TARGETS/.test(text(w)) && !rows(w).length, text(w));
  check('nothing is called unlikely before it is weighed', /READING/.test(say($(w, '.wr-send'))) && !/NONE LIKELY/.test(text(w)), say($(w, '.wr-send'))); w.close();
  w = await at('#war/targets', 24, 'quiet', { mcp_war_targets: () => ({ rows: [], total: 0, counts: { raidable: 0, window_open: 0, rivals: 0, picked: 0 }, scanned_at_ms: Date.now() }) });
  check('no targets is said, not drawn as an empty table, with the way to look again', /NO TARGET/.test(text(w)) && !!btn(w, 'LOOK AGAIN'), text(w)); w.close();
  w = await at('#war/targets', 24, 'quiet', { mcp_raid_sides: () => { throw new Error('unknown command'); } });
  check('an app that cannot read the fleets still lists the targets, says the odds are missing, and sends nothing on a guess', rows(w).length > 0 && /NOT READ/.test(text(w)) && off(btn(w, /^SEND/)), text(w)); w.close();
  w = await at('#war/targets', 1, 'quiet');
  check('one replicant: the list stands whoever can fly', rows(w).length > 0, text(w)); w.close();
  w = await at('#war/targets', 24, 'long');
  check('a planet and owner with very long names keep the whole of it on the row', rows(w).some(r => /CONSTANTINOPOLITAN|SAINT BARTHOLOMEW/i.test(say(r)))); w.close();
}

/* ── What can hit the raider who would go ── */
{
  let w = await at('#war/targets', 24, 'quiet', {}, 1600);
  const asked = calls(w, 'mcp_hits_us'), said = rows(w).filter(r => /hit back/.test(say(r)));
  check('each target on the page says how many of theirs hit back, each pair asked once', asked.length > 0 && said.length > 0 && (l => new Set(l).size === l.length)(asked.flatMap(c => c.args.planets.map(p => c.args.lead + p))), asked.length + ' ' + rows(w).slice(0, 3).map(say).join(' / '));
  check('the picked one says it whole, for the raider who would go', /can hit your ships/.test(say($(w, '.wr-say'))) || !/hit back/.test(say($(w, '.wr-row.wr-on'))), say($(w, '.wr-say')));
  w.close();
  w = await at('#war/targets', 24, 'quiet', { mcp_hits_us: () => { throw new Error('no'); } }, 1600);
  check('a reading that failed says nothing, never that nobody can', rows(w).length > 0 && !/hit back|can hit/.test(text(w)), text(w).slice(0, 300)); w.close();
}

/* ── Old addresses ── */
for (const [from, to] of [['#armada/targets', '#war/targets'], ['#armada/orders/targets', '#war/targets'], ['#armada/orders/raid/2-7112/1-9010', '#war/targets/2-7112/1-9010'], ['#armada/raid/2-7112', '#war/targets/2-7112'], ['#armada/raids', '#war/fights'], ['#armada/raids/planet/2-7112', '#war/fights'], ['#spectator', '#war/fights'], ['#spectator/planet/2-7112', '#war/fights']]) {
  const w = await at(from, 24, 'quiet', {}, 160);
  check('the old address ' + from + ' opens ' + to, w.location.hash.startsWith(to), w.location.hash); w.close();
}
done();
