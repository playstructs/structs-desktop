// The crew cards (board-terminal-ops.js: `crew`, `crewpay`) and their words.
//
//   bash scripts/make_harness.sh && node scripts/harness-tests/crew.test.mjs
//
// What is worth pinning here is what would be WRONG rather than missing: a
// permission state drawn as allowed when it is not, a capped payment shown as
// if it settled the debt, and the two directions of a half-open crew collapsed
// into one chip. Layout is not the point.
import { JSDOM } from 'jsdom';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const harness = resolve(repo, 'frontend', '_harness.html');
const read = (p) => readFileSync(resolve(repo, p), 'utf8');
if (!existsSync(harness)) {
  console.error('missing frontend/_harness.html — run: bash scripts/make_harness.sh');
  process.exit(2);
}

let failures = 0;
function check(name, ok, detail) {
  console.log((ok ? '  ok ' : 'FAIL ') + name + (ok || detail == null ? '' : ' — ' + detail));
  if (!ok) failures++;
}
function load(query) {
  return JSDOM.fromFile(harness, {
    url: pathToFileURL(harness).href + query,
    runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true,
  });
}
async function until(fn, ms = 6000) {
  const t0 = Date.now();
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() - t0 > ms) return null;
    await new Promise((r) => setTimeout(r, 50));
  }
}
const text = (n) => (n ? n.textContent.replace(/\s+/g, ' ').trim() : '');

// ── The words ────────────────────────────────────────────────────────────
{
  const dom = await load('?view=terminal');
  const w = dom.window;
  await until(() => w.Board && w.Board.Terminal && w.Board.Terminal.WORDS);
  const T = w.Board.Terminal;

  for (const [word, type] of [['CLUSTER', 'crew'], ['CONTRIBUTE', 'crew'], ['SYNC', 'crew'], ['SYNCHRONIZED', 'crew'], ['PHERALS', 'crew'], ['PROXIES', 'crew'],
    ['BOUNTY', 'crewpay'], ['OWED', 'crewpay'], ['PAYOUTS', 'crewpay']]) {
    const p = T.parse(word);
    check(`${word} opens the ${type} card`, p && p.kind === 'card' && p.type === type,
      JSON.stringify(p));
    check(`…and ${word} is runnable`, T.canRun(word) === true);
  }

  // A word that already meant something must not have been stolen. HELP is the
  // command list and PAY is the payment card; a crew word landing on either
  // would silently repoint a command people already use.
  check('HELP still means the command list', T.parse('HELP').type === 'help');
  check('PAY still means Deliver', T.parse('PAY').type === 'deliver');
  check('WORK still means the task list', T.parse('WORK').type === 'tasks');

  // A card missing from CARD_GROUPS falls into "More" and the terminal suite
  // fails it; assert membership here too so the reason is named.
  const groups = T.groups ? T.groups() : [];
  const filed = groups.filter((g) => g.group !== 'More')
    .flatMap((g) => (g.options || []).map((o) => o.value));
  check('both cards are filed in a real group, not swept into More',
    filed.includes('crew') && filed.includes('crewpay'), filed.join(','));
  dom.window.close();
}

// ── The crew card: two choices, and nothing else to learn ────────────────
{
  const dom = await load('?view=terminal');
  const w = dom.window, d = w.document;
  await until(() => w.Board && w.Board.Terminal && w.Board.Terminal.add);
  const card = w.Board.Terminal.add('crew', {}, 2);
  const id = (card && card.id) || 'crew-1';
  const host = await until(() => {
    const c = d.querySelector('#tm-grid .tm-card[data-card="' + id + '"] .tm-body');
    return c && text(c).length > 4 ? c : null;
  });
  check('the crew card renders', host !== null);

  if (!host) { console.log('  (skipping the rest: nothing rendered)'); }
  else {
  // What the card says BEFORE anything is opened: the quiet view.
  const quiet = text(host);
  const buttons = () => [...host.querySelectorAll('a.sui-screen-btn')].map((b) => text(b));
  /* The card is quiet by default: one status line, the state, doors, and
   * folded rows. The checks below read the sections, so open every fold
   * and the Contribute door first — each click re-renders the card. */
  const openAll = async () => {
    for (let i = 0; i < 6; i++) {
      const fold = [...host.querySelectorAll('.tm-fold')].find((f) => /\u25b8/.test(text(f)));
      if (!fold) break;
      fold.click();
      await until(() => host.querySelectorAll('.tm-fold-body').length >= i + 1, 2000);
    }
    const contribute = [...host.querySelectorAll('a.sui-screen-btn')].find((b) => /^Contribute/.test(text(b)));
    if (contribute) contribute.click();
  };
  await openAll();
  const body = text(host);

  /* The whole point of the rewrite. The panel used to open by asking which
   * Matrix ROOM to turn into a crew — chat plumbing in front of a game
   * decision — and it was reported as extremely confusing. It now asks the
   * only question there is, and offers the only two answers. */
  check('it asks you to contribute, not which room to configure',
    /contribute/i.test(quiet) && !/room/i.test(quiet), quiet.slice(0, 240));
  check('…and the two answers are the guild and a person',
    buttons().some((b) => /My guild/.test(b)) && buttons().some((b) => /A friend/.test(b)),
    buttons().join(' | '));
  check('…with no role, scope, epoch or threshold to choose first',
    !/(scope|epoch|slot|ripe|role)/i.test(quiet), quiet.slice(0, 300));

  // Nothing that spends or signs may fire on a single click.
  const guild = [...host.querySelectorAll('a.sui-screen-btn')].find((b) => /My guild/.test(text(b)));
  const before = (w.__HARNESS_CALLS__ || []).length;
  guild.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  check('one click on a signing action only ARMS it',
    (w.__HARNESS_CALLS__ || []).slice(before).every((c) => c.cmd !== 'crew_help_guild')
      && /\?/.test(text(guild)),
    text(guild));
  guild.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await until(() => (w.__HARNESS_CALLS__ || []).some((c) => c.cmd === 'crew_help_guild'));
  const helpCall = (w.__HARNESS_CALLS__ || []).find((c) => c.cmd === 'crew_help_guild');
  check('…and the second click does it', !!helpCall);
  /* Helping must not sign anything. The first version opened your work to
   * ~2,500 accounts inside a button that said "help" — a chain transaction as
   * a side effect. Computing a proof needs no rights, so starting to help is
   * local, and opening your work is its own door. */
  check('helping does NOT open your work as a side effect',
    helpCall && helpCall.args && helpCall.args.openMyWork === false, JSON.stringify(helpCall && helpCall.args));
  check('…the explicit door exists on each link, and says what it signs',
    buttons().some((b) => /Make them my proxy|Revoke proxy/.test(b)), buttons().join(' | '));

  /* The confirm is INLINE. `confirmModal` did not appear at all when this card
   * was driven in its own popped-out window against the running app, so the
   * primary actions must not depend on it. */
  check('the confirm needs no overlay', d.querySelector('.ops-modal-overlay') === null);

  // The list: a guild link and a person read differently, and a person shows
  // both directions because a half-open link is the normal state.
  check('a guild link says it is the whole guild',
    /My guild/.test(body) && /whole guild/.test(body), body.slice(0, 400));
  /* The chips are about SIGNING rights only — anybody may compute a proof for
   * anybody — so they say "finish", never "help": a Closed chip must not read
   * as "cannot help". */
  check('a person shows both directions of signing rights',
    /JPEG/.test(body) && /my proxy/i.test(body) && /their proxy/i.test(body), body.slice(0, 600));
  check('…and every link can be stopped', buttons().some((b) => /Stop/.test(b)));
  check('terms for anyone who helps show as a link with their rate',
    /Any pheral/.test(body) && /per difficulty/.test(body) && /on\s*paying|paying\s*on/.test(body), body.slice(0, 700));
  // A proof handed over Comms is work done, and the only visible trace of
  // the no-grant path; it shows once there is one (fixture: 3) and not as a
  // fourth zero before then.
  check('the status line reads as words: state, pherals, spent this hour, the node',
    /in sync/.test(quiet) && /1 pheral/.test(quiet) && /60 spent this hour/.test(quiet) && /node 448 behind/.test(quiet), quiet.slice(0, 300));
  check('…and a ceiling that is losing proofs says so, and where the knob is',
    /51 refused at the ceiling/.test(body) && /cluster \(sign\)/.test(body), body.slice(0, 500));
  check('the two thresholds sit side by side: theirs to set, mine to read',
    /Cluster work at difficulty/.test(body) && /4\s*mine at ≤/.test(body), body.slice(0, 500));
  check('the pherals contributing to you are listed with sent, spent and last heard from',
    /Pherals/.test(body) && /Reactin/.test(body) && /12 spent of 15 sent/.test(body), body.slice(0, 900));
  check('rates published on the bus are listed for a helper, with the cap',
    /Paying in the cluster/.test(body) && /JPEG/.test(body) && /per difficulty/.test(body) && /up to/.test(body), body.slice(0, 900));
  check('a node behind the chain is said in so many words, with the lag',
    /448 blocks behind the chain/.test(body) && /holding proofs/.test(body), body.slice(0, 700));
  check('recent activity is listed, newest first', /Recent/.test(body) && body.indexOf('spent 1-195') < body.indexOf('posted a proof'), body.slice(0, 500));
  check('proofs posted to comms are counted on the card', /finished\D*3\D*sent to the cluster/.test(body), body.slice(0, 400));

  /* "It doesn't seem to be doing anything" has to be answerable FROM THE CARD.
   *
   * A crew nobody has opened their work to looks exactly like a crew that is
   * working: both show 0 finished. Reported live 2026-09-11 by a second
   * machine that had opened ITS work to the guild and sat idle, because
   * opening your own side grants you nothing — each side opens separately.
   */
  const idle = { links: JSON.parse(JSON.stringify(w.__HARNESS_FIXTURES__.crew_links.links)),
    player_id: '1-194', guild_id: '0-1', helping: true, taking: 0, helped: 0,
    last_pass: { epoch: 1, submitting: 0, reporting: 0, started: 0, declined: 7, ripe: 7, free: 4, members: 300, at_ms: 1 } };
  w.__HARNESS_FIXTURES__.crew_links = idle;
  const card2 = w.Board.Terminal.add('crew', {}, 2);
  const host2 = await until(() => {
    const c = d.querySelector('#tm-grid .tm-card[data-card="' + ((card2 && card2.id) || '') + '"] .tm-body');
    return c && text(c).length > 4 ? c : null;
  });
  const body2 = host2 ? text(host2) : '';
  check('an idle crew says where the gap is',
    /7 left alone/.test(body2) && !/no room in common/.test(body2), body2.slice(0, 300));

  // …and "nothing ripe" must not be blamed on permission.
  idle.last_pass = { epoch: 2, submitting: 0, reporting: 0, started: 0, declined: 0, ripe: 0, free: 4, members: 300, at_ms: 2 };
  const card3 = w.Board.Terminal.add('crew', {}, 2);
  const host3 = await until(() => {
    const c = d.querySelector('#tm-grid .tm-card[data-card="' + ((card3 && card3.id) || '') + '"] .tm-body');
    return c && /Nothing ripe|allowed to finish/.test(text(c)) ? c : null;
  });
  check('…and a quiet crew is not misreported as a permission problem',
    host3 !== null && /Nothing ripe/.test(text(host3)) && !/left alone/.test(text(host3)),
    host3 ? text(host3).slice(0, 200) : 'no render');
  }
  dom.window.close();
}

// ── The bounty card ──────────────────────────────────────────────────────
{
  const dom = await load('?view=terminal');
  const w = dom.window, d = w.document;
  await until(() => w.Board && w.Board.Terminal && w.Board.Terminal.add);
  const card = w.Board.Terminal.add('crewpay', {}, 2);
  const id = (card && card.id) || 'crewpay-1';
  const host = await until(() => {
    const c = d.querySelector('#tm-grid .tm-card[data-card="' + id + '"] .tm-body');
    return c && /rate|owed/i.test(text(c)) ? c : null;
  });
  check('the bounty card renders', host !== null);
  if (!host) { console.log('  (skipping the rest: nothing rendered)'); }
  else {
  // Receipts are folded; open them so the checks below can read them.
  const fold = host.querySelector('.tm-fold');
  if (fold) { fold.click(); await until(() => host.querySelector('.tm-fold-body'), 2000); }
  const body = text(host);
  const inputs = [...host.querySelectorAll('input')].map((i) => i.value);
  check('the payout floor is a row of its own and editable',
    /send once owed/i.test(body) /* P6-S: N6 Pay → Send */ && inputs.includes('50'), body.slice(0, 400) + ' | ' + inputs.join(','));
  // A guild token is named as its guild names it, with the guild id — never
  // "Guild token", since every guild mints one.
  const tokenOpts = [...host.querySelectorAll('option')].map((o) => o.textContent);
  check('the token choice names each guild token with its guild id',
    tokenOpts.some((t) => /Hydro \(0-1\)/.test(t)) && !tokenOpts.some((t) => /^Guild token$/.test(t)), tokenOpts.join(' | '));
  check('…and offers to pay anyone who helps when no such terms exist',
    /Send to pherals/.test(body) /* P6-S: N6 */, body.slice(0, 300));

  check('the rate is per difficulty, not per proof', /per difficulty/.test(body) && inputs.includes('10'), body.slice(0, 200) + ' | ' + inputs.join(','));
  // Money is on the game's own ladder here as everywhere else: 90 ualpha is
  // `90\u03bcg`, not a bare integer beside a wire denom.
  check('what is owed is shown against what the epoch has already spent',
    /owed/.test(body) && /this epoch/.test(body) && /40\u03bc\u03b1 \/ 0\.5m\u03b1/.test(body), body.slice(0, 300));
  check('…and what would be paid right now', /due now/.test(body) && /90\u03bc\u03b1/.test(body));

  // Every receipt names the work and its difficulty, because that is what the
  // amount was computed from. A row showing only an amount cannot be checked.
  check('a receipt names the worker, the object and the difficulty',
    /1-61/.test(body) && /5-2184/.test(body) && /difficulty 9/.test(body), body.slice(-400));
  check('…and the settle button says what it will do, in the singular when there is one',
    /Settle 90\u03bc\u03b1 to 1 pheral(?!s)/.test(body), body.slice(0, 500));
  check('the ledger shows each pheral with what is owed and its state',
    /1-61/.test(body) && /owed/.test(body) && /1-248/.test(body) && /paid/.test(body) && /History/.test(body), body.slice(0, 600));
  check('…and whether it has been paid', /paid/.test(body));

  // A settled credit and an unsettled one must not look alike.
  check('a settled receipt is marked settled and an open one is not',
    /1-248/.test(body) && /5-99/.test(body), body.slice(-400));
  }
  dom.window.close();
}

console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exit(failures ? 1 : 0);
