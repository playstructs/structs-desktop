// Metrics: the pirate metrics funnel, what to fix next, the first hour, what people play, who stays, who went quiet, trends
// and data quality, over 420 made-up people. The sums are recounted here from the same people, so a share on screen is checked
// against the definition (activated = refined and raided; a share under 20 people is a count), not against itself.
import { boot, text, calls, go, settle, check, done } from './_sx.mjs';
import { $, $$, spot, words } from './_energy.mjs';

const open = async (hash = '#metrics', fix = {}, ms = 700) => { const w = await boot({ hash, rooms: ['intel', 'metrics'], fixtures: ['shared', 'intel', 'metrics'], fix }); await settle(w, ms); return w; };
const T = w => text(w).replace(/\s+/g, ' '), click = async (w, at, i = 0) => { const e = $$(w, '[data-at]').filter(x => x.dataset.at === at)[i]; if (!e) throw Error('no ' + at); e.click(); await settle(w, 80); };
const ats = (w, p) => $$(w, '[data-at]').map(x => x.dataset.at).filter(x => x.startsWith(p)), row = (w, a) => ($$(w, '[data-at]').find(x => x.dataset.at === a) || {}).textContent || '';
const n = s => Number((String(s).match(/[\d,]+/) || ['NaN'])[0].replace(/,/g, '')), BAD = /undefined|NaN|\[object|Infinity|null/;

const w = await open(), V = w.__FIX__.metrics_people({}), M = w.ConsoleMetrics, B = V.bits, DAY = 864e5, today = Math.floor(V.now / DAY);
const day = ms => Math.floor(ms / DAY), OWN = ['played', 'mined', 'refined', 'raid', 'mine_step', 'refine_step', 'build', 'attack', 'defend', 'fleet', 'move'].reduce((a, k) => a | B[k], 0);
const month = V.people.filter(p => p.joined && day(p.joined) > today - 30), acted = p => p.days.some(x => x[1] & OWN);

check('Metrics opens on the funnel, with its eight tabs', $$(w, '.sui-screen-nav-item').map(x => x.textContent).join(' ').includes('FUNNEL FIX NEXT FIRST HOUR PLAYING STAYING QUIET TRENDS DATA') && /PIRATE METRICS/.test(T(w)), T(w).slice(0, 300));
check('the people are read once', calls(w, 'metrics_people').length === 1);
check('all five pirate metrics are named, and the two nobody records say so', ['AWARENESS', 'ACQUISITION', 'ACTIVATION', 'RETENTION', 'REFERRAL', 'REVENUE'].every(k => T(w).includes(k)) && (T(w).match(/Not recorded/g) || []).length === 2);
check('no reading leaks a missing value into the page', !BAD.test(T(w)), (T(w).match(BAD) || []).join());
{
  const J = M.cur().J;
  check('the span counts everyone who joined in it, trained or not', J.length === month.length, J.length + ' vs ' + month.length);
  const a = M.reach(J, 'act', today);
  check('acting is any act of their own', a.k === month.filter(acted).length, a.k + ' vs ' + month.filter(acted).length);
  const both = M.reach(J, 'both', today);
  check('activated is refined and raided, with no deadline', both.yes.every(p => p.f.ref !== null && p.f.raid !== null) && both.k > 0);
  const never = both.no.every(p => p.f.ref === null || p.f.raid === null);
  check('…and whoever has not yet is on the other list', never && both.yes.length + both.no.length + (both.neu || 0) === J.length, [both.yes.length, both.no.length, both.neu, J.length].join());
}
check('being raided is not playing', !(OWN & (B.raided | B.attacked)));
check('under 20 people a share is a count', M.pc({ n: 19, k: 5 }) === '5 of 19' && M.pc({ n: 20, k: 5 }) === '25%' && M.pc({ n: 0, k: 0 }) === '—');
check('one lucky change among many is not called real', !M.real([[{ n: 40, k: 24 }, { n: 40, k: 15 }], ...Array.from({ length: 11 }, () => [{ n: 40, k: 20 }, { n: 40, k: 20 }])])[0]);
check('a large change is', M.real([[{ n: 200, k: 150 }, { n: 200, k: 80 }]])[0]);

/* Picking a stage, who is on each side of it, one person, and back. */
await click(w, 'st mine'); check('a stage opens beside the funnel', /WHO HASN.?T/.test(T(w)) && spot(w, 'st mine').classList.contains('wr-on'));
await click(w, 'hasnt'); check('…with who has not got there', /NOT YET: /.test(T(w)) && $$(w, '.mt-p').length > 0, T(w).slice(-300));
await click(w, ats(w, 'p ')[0]); await settle(w, 200);
check('one person opens with their own story, read then', /ONE PERSON/.test(T(w)) && calls(w, 'metrics_person').length === 1 && /LATEST FIRST/.test(T(w)), T(w).slice(-300));
await click(w, 'back'); check('…and back is the list', $$(w, '.mt-p').length > 0);
await click(w, 'st act'); await click(w, 'tab release'); check('by release has the chain’s day in it', /v0\.24\.0/i.test(T(w)));
await click(w, 'tab where');

/* Filters hold from view to view and can be let go. */
{
  const s = $(w, 'select'), all = n(T(w).match(/([\d,]+) people/)[1]); s.value = '0-7'; s.dispatchEvent(new w.Event('change', { bubbles: true })); await settle(w, 100);
  const few = n(T(w).match(/([\d,]+) people/)[1]);
  check('a guild narrows it', few > 0 && few < all && few === month.filter(p => p.guild === '0-7').length, few + ' of ' + all);
  await go(w, '#metrics/quiet'); await settle(w, 200); check('…in the next view too', n(T(w).match(/([\d,]+) people/)[1]) === few);
  await click(w, 'clear'); check('…until it is let go', n(T(w).match(/([\d,]+) people/)[1]) === all);
}

/* Every view draws, whole. */
for (const [hash, want] of [['fix', /WHAT TO FIX NEXT/], ['first/signup', /SIGN-UP FINISHED/], ['first/training', /Got to/], ['first/after', /Training/], ['playing', /KINDS OF PLAYER/], ['staying', /WHO PLAYED, WEEK BY WEEK/], ['quiet', /WHAT CAME LAST/], ['trends', /NOW, AND A MONTH AGO/], ['data', /WHERE IT COMES FROM/]]) {
  await go(w, '#metrics/' + hash); await settle(w, 220); check('#metrics/' + hash + ' draws', want.test(T(w)) && !BAD.test(T(w)), (T(w).match(BAD) || [T(w).slice(0, 200)]).join());
}
{
  await go(w, '#metrics/fix'); await settle(w, 200); const L = ats(w, 'leak ');
  check('Fix Next ranks the leaks', L.length >= 6, L.join());
  const K = M.leaks(), g = K.filter(x => x.gain !== null && x.a.n >= 20);
  check('…by how many more could come back, most first, each as a range', g.length > 3 && g.every((x, i) => (!i || x.gain <= g[i - 1].gain) && x.lo <= x.gain && x.gain <= x.hi) && / to \d/.test(row(w, 'leak ' + g[0].id)), row(w, 'leak ' + g[0].id));
  /* Who got past a place is settled in the first week: raiding a month in is coming back, not a reason for it. */
  const ripe = V.people.filter(p => p.joined && today - day(p.joined) >= 14).map(p => ({ jd: day(p.joined), act: p.days.filter(x => x[1] & OWN).map(x => x[0]), r: p.first_raid ? day(p.first_raid) : null })).filter(p => p.act.length && p.act[0] < p.jd + 7), R = K.find(x => x.id === 'raid').back, inW = p => p.r !== null && p.r < p.jd + 7, late = p => p.act.some(d => d >= p.jd + 7);
  check('…judged by the first week alone', R.past.n === ripe.filter(inW).length && R.past.k === ripe.filter(p => inW(p) && late(p)).length && R.stop.k === ripe.filter(p => !inW(p) && late(p)).length, JSON.stringify(R));
  check('two places that cannot be told apart share a rank', (() => { const r = $$(w, '.mt-l').map(x => x.firstChild.textContent).filter(x => /^\d+$/.test(x)); return r.length > new Set(r).size; })());
  check('…and too few to say is not ranked', $$(w, '.mt-l').every(x => !/Too few/.test(x.textContent) || /^—/.test(x.textContent)));
  await click(w, L[1]); check('a leak has its own address', w.location.hash.startsWith('#metrics/fix/'), w.location.hash);
  await click(w, 'watch'); check('…and can be watched', /WATCHED 1/.test(T(w)));
  const id = w.location.hash.split('/').pop(); await go(w, '#metrics/funnel'); await go(w, '#metrics/fix/' + id); await settle(w, 150); check('…which is still so on coming back', /WATCHED 1/.test(T(w)));
  await click(w, 'watch'); check('…and let go', /WATCHED 0/.test(T(w)));
}
{
  await go(w, '#metrics/staying'); await settle(w, 200); const c = $$(w, '.mt-cellw').find(x => /^w 1\.0$/.test(x.dataset.at || ''));
  check('a week cell lists who played in it', !!c); c.click(); await settle(w, 100); check('…by name', $$(w, '.mt-p').length > 0);
}
{
  await go(w, '#metrics/data'); await settle(w, 200);
  check('Data counts who is left out: replicants, and test accounts by name', /Replicants6,120/.test(T(w)) && /probe-/.test(T(w)) && T(w).includes(String(V.left_out.tests.length)), T(w).slice(-300));
  check('a server that did not answer says so, with no zero for its sign-ups', /Did not answer|Keeps no sign-ups/.test(T(w)) && !/cinder\.structs\.test[^0-9]*0 /.test(T(w)));
  await click(w, 'tests in'); await settle(w, 300); check('…and test accounts can be counted', calls(w, 'metrics_people').some(c => c.args.tests === true));
  await click(w, 'tests out'); await settle(w, 200);
  const k = calls(w, 'metrics_people').length; await click(w, 'read'); await settle(w, 300); check('READ AGAIN asks for a fresh read', calls(w, 'metrics_people').length > k && calls(w, 'metrics_people').pop().args.fresh === true);
}

/* A failure is a failure, and an empty galaxy is not a broken one. */
{ const x = await open('#metrics', { metrics_people: () => { throw new Error('No answer'); } }); check('a read that fails says so and offers another', /TRY AGAIN|UNAVAILABLE|NO ANSWER/i.test(T(x)) && !/0%/.test(T(x)), T(x).slice(0, 200)); }
{ const x = await open('#metrics', { metrics_people: { ...V, people: [] } }); for (const h of ['funnel', 'fix', 'first/after', 'playing', 'staying', 'quiet', 'trends', 'data']) { await go(x, '#metrics/' + h); await settle(x, 120); check('nobody yet: #metrics/' + h + ' still draws', !BAD.test(T(x)) && T(x).length > 60, (T(x).match(BAD) || [T(x)]).join().slice(0, 200)); } }
{
  /* A span older than the app's own copy of the sign-ups is counted from that copy's first day, and says which. */
  const keep = V.days.slice(-40), x = await open('#metrics', { metrics_people: { ...V, days: keep } }); await click(x, 'span 60'); check('sign-ups count from the first day kept, and say so', /Opened since \d+ \w+/.test(T(x)), T(x).slice(0, 400));
}
{
  /* What players have now comes from the app's copy of the chain: unread is a dash, not "nobody". */
  const x = await open('#metrics/quiet', { metrics_people: { ...V, people: V.people.map(p => ({ ...p, now: null })) } }); check('an unread standing is a dash', /—$/.test(row(x, 'last power')) && /—$/.test(row(x, 'last ship')), row(x, 'last power'));
}
{
  /* One rule for one thing, whichever view says it. */
  const c = M.cur(), A = c.J.filter(p => p.f.act !== null);
  await go(w, '#metrics/playing'); await settle(w, 200); const pcOf = a => (row(w, 'act ' + a).match(/(\d+)%/) || [])[1];
  check('Playing and the funnel count the same people for ore', Number(pcOf('mine')) === Math.round(A.filter(p => p.f.mine !== null).length / A.length * 100), row(w, 'act mine'));
  check('a raid that took ore is never also one that did not', V.people.every(p => { const q = M.D().people.find(x => x.id === p.id), [a, b] = ['robbed', 'raided'].map(i => M.events.find(e => e.id === i).days(q)); return !a.some(d => b.includes(d)); }));
  /* Before and after a release at the same age, so having been here longer is not a better release. */
  const L = c.J, N = 7, k = L.filter(p => today - p.jd >= N - 1), q = M.aged((J, on) => M.reach(J, 'act', on), L, N);
  check('a group is measured at one age, and whoever is younger waits', q.n === k.length && q.k === k.filter(p => p.f.act !== null && p.f.act < p.jd + N).length, JSON.stringify(q));
  await go(w, '#metrics/first/training'); await settle(w, 200); const off = c.J.filter(p => p.steps && p.training !== 'none').length, skip = c.J.filter(p => p.steps && p.training === 'skipped').length;
  check('training starts from everyone it was offered to, the ones who skipped it too', $$(w, '.mt-s')[1].textContent.includes(skip + ' skipped it' + off), $$(w, '.mt-s')[1].textContent + ' / ' + off);
  await go(w, '#metrics/first/after'); await settle(w, 200); await click(w, 'by guild'); check('what each guild’s people went on to do', /TIDEWRIGHT/.test(T(w)) && /DOCKSIDE/.test(T(w)));
  await click(w, 'by training');
}
{
  /* Counting the test accounts is said on every view, with the way back beside it. */
  await go(w, '#metrics/data'); await settle(w, 150); check('Data hides the filters it does not follow', !$(w, 'select')); await click(w, 'tests in'); await settle(w, 300);
  let all = true; for (const h of ['funnel', 'fix', 'playing', 'quiet', 'trends', 'data']) { await go(w, '#metrics/' + h); await settle(w, 150); all = all && /34 test accounts counted/.test(T(w)); }
  check('counted test accounts are announced everywhere', all); await click(w, 'untest'); await settle(w, 300); check('…and let go from there', !/test accounts counted/.test(T(w)));
}
check('text only ever arrives as text', await (async () => { const x = await open('#metrics/quiet', { metrics_people: { ...V, people: V.people.map(p => ({ ...p, name: '<img src=x onerror=1>' + p.id })) } }); return !$(x, 'img[src="x"]') && /<img src=x/i.test(T(x)); })());
done();
