// War · sending: nothing goes out twice, and an answer stays with the raid it is about, on a chain that takes its time.
import { check, done, settle, calls } from './_sx.mjs';
import { at, $, $$, say, btn, off, press } from './_war.mjs';
const rows = w => $$(w, '.wr-rows [data-planet]'), later = (v, ms) => new Promise(ok => setTimeout(() => ok(v), ms));
const likely = w => rows(w).filter(r => Number((/(\d+)%/.exec(say(r)) || [])[1]) > 80);
const plan = a => ({ act: 'raid', planet: a.args.planet, raider: a.args.raider, reviewed: 'x', signs_words: 'one signature', effect: [], refusal: null });

/* ── Several at once ── */
{
  let answer = a => ({ ok: true, fleets: a.args.planets.map((x, i) => '9-' + i), result: { words: 'Sent' } });
  const w = await at('#war/targets', 240, 'quiet', { mcp_ticket_sign: a => later(answer(a), 500) }, 2500), strip = () => say($(w, '.wr-send')), signs = () => calls(w, 'mcp_ticket_sign').filter(c => c.args.act === 'raid_bulk');
  check('SEND says how many, the likely ore with its unit, and the ships it may cost', /BEST 3 ?[\d.,]+k?g ORE ?About \d+ ships?.*SEND 3$/.test(strip()), strip());
  const first = strip();
  $$(w, '.wr-heads a')[3].click(); await settle(w, 80);
  check('the best are the ones worth most, however the list is sorted', strip() === first, first + ' / ' + strip());
  await press(w, 'SEND 3', 120);
  check('before it is signed the list shows just those raids, who goes to each, and what is left open at home', rows(w).length === 3 && rows(w).every(r => /goes/.test(say(r))) && /3 windows open while away, 40 ore at risk/.test(say($(w, '.wr-foot'))) && !!btn(w, 'CANCEL'), say($(w, '.wr-list')));
  btn(w, 'YES, SEND 3').click(); await settle(w, 40);
  check('…the second click of a double click is not a yes', !signs().length && !!btn(w, 'YES, SEND 3'), strip());
  await settle(w, 500);
  const planets = rows(w).map(r => r.dataset.planet);
  await press(w, 'YES, SEND 3', 80);
  $$(w, '.wr-step a')[1].click(); await settle(w, 60);
  check('while it signs the count cannot be changed and nothing more can be sent', off(btn(w, 'SIGNING')) && !btn(w, /^SEND \d/) && /BEST 3/.test(strip()), strip());
  await settle(w, 900);
  check('one press, one signature for the three', signs().length === 1 && signs()[0].args.args.planets.join() === planets.join(), JSON.stringify(signs().map(c => c.args)));

  answer = a => ({ ok: false, fleets: ['9-1'], refusal: { words: 'Raid stopped at ' + a.args.planets[1] + ' · 1 of 2 sent · out of charge' } });
  $$(w, '.wr-step a')[0].click(); await settle(w, 60);
  await press(w, /^SEND \d/, 700);
  const two = rows(w).map(r => r.dataset.planet);
  check('…and the next ones are other planets', two.length === 2 && two.every(x => !planets.includes(x)), planets + ' / ' + two);
  await press(w, /^YES, SEND/, 900);
  check('a batch that stopped part-way says so', /1 of 2 sent/.test(strip()), strip());
  await press(w, /^SEND \d/, 200);
  const rest = rows(w).map(r => r.dataset.planet);
  check('…the raid that did leave is not sent again, the other can be', !rest.includes(two[0]) && rest.includes(two[1]), two + ' / ' + rest);
  w.close();
}

/* ── One, while another is looked at ── */
{
  const w = await at('#war/targets', 24, 'quiet', { mcp_ticket_preview: plan, mcp_ticket_sign: () => later({ ok: true, result: {} }, 700) }), deal = () => say($(w, '.wr-deal'));
  const [a, b] = likely(w).map(r => r.dataset.planet), open = p => rows(w).find(r => r.dataset.planet === p).click();
  open(a); await settle(w, 600);
  await press(w, /^SEND [A-Z]/, 60);
  open(b); await settle(w, 400);
  check('another target looked at while the first is signed says nothing about it', !/Signing|On the way/i.test(deal()) && !!btn(w, /^SEND [A-Z]/), deal());
  await settle(w, 700);
  check('…nor when it lands, and the raid still went, once', !/On the way/i.test(deal()) && calls(w, 'mcp_ticket_sign').length === 1, deal());
  open(a); await settle(w, 200);
  check('…the first one says it is on the way', /IS ON THE WAY/.test(deal()) && !!btn(w, 'WATCH'), deal());
  w.close();
}
{
  const w = await at('#war/targets', 24, 'quiet', { mcp_ticket_preview: a => Object.assign(plan(a), { effect: [{ label: 'HOME', value: 'open while away', warn: true }] }), mcp_ticket_sign: () => ({ ok: true, result: {} }) });
  await settle(w, 500);
  await press(w, /^SEND [A-Z]/, 30);
  btn(w, 'YES, SEND ANYWAY').click(); await settle(w, 60);
  check('a double click does not answer the second question', !calls(w, 'mcp_ticket_sign').length && !!btn(w, 'YES, SEND ANYWAY'));
  await settle(w, 500);
  await press(w, 'YES, SEND ANYWAY', 200);
  check('…a yes after it was read does', calls(w, 'mcp_ticket_sign').length === 1);
  w.close();
}

/* ── Somebody else's raid, and fleets that come and go ── */
{
  const w = await at('#war/targets/2-7149', 24, 'quietly', {}, 2500), deal = () => say($(w, '.wr-deal')), send = btn(w, /^SEND [A-Z]/);
  check('a planet somebody else is raiding says so, and is not the main button', /Someone is raiding it now. Yours waits its turn/.test(deal()) && !!send && !send.classList.contains('sui-mod-primary'), deal());
  const O = w.ConsoleOdds, S = w.ConsoleServices, read = S.raidSides.bind(S), of = p => O.of(p).all.map(x => x.i + ':' + x.odds).join(), was = of('2-7001');
  S.raidSides = async list => { const d = await read(list); return Object.assign({}, d, { shapes: d.shapes.slice(1) }); };
  const n = O.field().n;
  O.forget('2-7038'); await O.want(['2-7038']); await settle(w, 60);
  check('a fleet that leaves takes nobody else\'s odds with it', of('2-7001') === was && O.field().n === n - 1 && O.field().shapes[0].who.length === 0, was + ' / ' + of('2-7001'));
  O.forget('2-7075'); const p = O.want(['2-7075']); O.stop(); await p; await settle(w, 60);
  check('leaving while the fleets are read leaves nothing working', O.of('2-7075') === null);
  w.close();
}
done();
