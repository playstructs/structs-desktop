// Work: the day's proofs, the machine and its order, what is on it now (rooms/work.js), on the made-up armada and
// console-fixtures/proofs.js. The Cluster's own pages are in sx-cluster. Run from the repo root.
import { boot, check, done, settle, go, calls, text } from './_sx.mjs';
import { $, $$, say, btn, off, blank, named, tap } from './_armada.mjs';

const ROOMS = ['war', 'armada', 'energy', 'assets', 'guild', 'work', 'intel', 'sim', 'system'];
const at = async (hash, n = 24, kind = '', fix = {}, ms = 500) => {
  const w = await boot({ hash, rooms: ROOMS, fixtures: ['shared', 'command', 'armada', 'orders', 'proofs'], extra: ['dossier', 'objects', 'needs'].map(f => 'frontend/console/' + f + '.js'),
    pre: 'window.__CMD_N__ = ' + n + '; window.__CMD_CASE__ = ' + JSON.stringify(kind) + ';', fix });
  await settle(w, ms); return w;
};
const nav = w => say($(w, '.sui-screen-nav-item[aria-current="page"]')), big = w => say($(w, '.jb-say')), sets = w => calls(w, 'mcp_config_set').map(c => c.args.payload);
const hit = async (w, words, ms = 80) => { const a = btn(w, words); if (!a) throw Error('no button ' + words + ' in ' + text(w).slice(0, 500)); a.click(); await settle(w, ms); };
/* The app reads the second press half a second after it asked. */
const READ = 560;

/* ── Proofs: will the day be done ── */
{
  const w = await at('#cluster/proofs', 240), W = w.ConsoleWork, { all, left } = W.steps(), y = w.ConsoleLive.day();
  check('Work opens on its three screens', $$(w, '.sui-screen-nav-item').map(say).join('|') === 'PROOFS|GPU|RUNNING' && nav(w) === 'PROOFS', nav(w));
  check('the screen says when the day will be done', /^DONE BY \d\d:\d\d.*to spare/.test(big(w)), big(w));
  check('every column of the ladder is there, and they hold every step', $$(w, '.jb-col').length === 9 && $$(w, '.jb-col .fr-n').reduce((n, x) => n + parseInt(say(x).replace(/,/g, ''), 10), 0) === all.length, all.length);
  check('the legend counts the same steps', $$(w, '.jb .ar-lg').reduce((n, x) => n + Number(/([\d,]+)$/.exec(say(x))[1].replace(/,/g, '')), 0) === all.length);
  /* A step a raider holds up is still work for the engine; here it stands with the held ones. */
  const heldUp = all.filter(s => s.state === 'stuck' && w.ConsoleLive.pure.run(s.r, s.k).left).length;
  check('what is left matches the day the engine sums', left.length + heldUp === y.todo, left.length + ' + ' + heldUp + ' / ' + y.todo);
  const ok = left.every((s, i) => !i || [(left[i - 1].state === 'open') - (s.state === 'open'), left[i - 1].at - s.at, (left[i - 1].k === 'refine') - (s.k === 'refine')].find(v => v) === undefined || [(left[i - 1].state === 'open') - (s.state === 'open'), left[i - 1].at - s.at, (left[i - 1].k === 'refine') - (s.k === 'refine')].find(v => v) > 0);
  check('steps go open first, then the longest run, then refining before mining', ok);
  const on = left.filter(s => s.state === 'open').length, todo = left.slice(on), first = $$(w, '.jb-list .jb-row');
  check('GOES NEXT puts the rigs already on in one line, then the rest in that order', say(first[0]).startsWith(on + ' RIG') && first.slice(1, 7).map(x => x.getAttribute('aria-label').split(',')[0]).join() === todo.slice(0, 6).map(s => (s.r.name || s.r.player_id).toUpperCase()).join(), say(first[0]));
  first[0].click(); await settle(w, 60); check('…and that line opens to who they are', $$(w, '.jb-list .jb-row').length === Math.min(60, on) && /^RIG ON/.test(say($(w, '.jb-list .fr-hd'))), say($(w, '.jb-list .fr-hd'))); await tap(w, 'Show what goes next');
  const col = $$(w, '.jb-col')[2]; col.click(); await settle(w, 60);
  check('a column lists who is on that day, and lets go again', /^MINE DAY 3/.test(say($(w, '.jb-list .fr-hd'))) && $$(w, '.jb-list .jb-row').every(x => /Mine 3 of 3/.test(say(x))) && col.getAttribute('aria-pressed') === 'true', say($(w, '.jb-list .fr-hd')));
  await tap(w, 'Show what goes next'); check('…', /^GOES NEXT/.test(say($(w, '.jb-list .fr-hd'))));
  check('a raid and a build say what they cost now and when that halves', /OF HASHING.*Half that in/.test(say($(w, '.jb-jobs'))), say($(w, '.jb-jobs')));
  check('every icon on show is one the game has', !blank(w).length, blank(w).join());
  check('nothing here changes anything', !sets(w).length && !calls(w, 'stop_hash_task').length);
  await go(w, '#war'); w.close();
}
/* ── Too much for the day, held back by signatures, not timed, not read, a new player ── */
{
  let w = await at('#cluster/proofs', 240, 'short'), y = w.ConsoleLive.day(), miss = w.ConsoleWork.steps().all.filter(s => s.state === 'miss');
  check('a day too short says by how many steps and what is lost', /^SHORT BY \d+ STEPS.*run/.test(big(w)) && y.miss > 0, big(w));
  check('the last in the order are the ones that miss', miss.length > 0 && miss.length <= y.miss && w.ConsoleWork.steps().left.slice(-miss.length).every(s => s.state === 'miss'), miss.length + ' / ' + y.miss);
  await go(w, '#cluster/gpu'); await settle(w, 300);
  check('GPU says hashing is what takes too long', /Hashing.*too long/.test(say($(w, '.jb-race'))), say($(w, '.jb-race'))); w.close();
  w = await at('#cluster/gpu', 240, 'limit');
  check('held back by signatures: the limit is one press away', /Signing/.test(say($(w, '.jb-race'))) && !!named(w, "Harvest's signature limit") && /WAITING TO SIGN/.test(say($(w, '.jb-load'))) && !/IDLE/.test(text(w)), say($(w, '.jb-race')) + say($(w, '.jb-load')));
  named(w, "Harvest's signature limit").click(); await settle(w, 200); check('…it opens Harvest\'s settings', w.location.hash === '#armada/settings/harvest', w.location.hash); w.close();
  w = await at('#cluster/proofs', 24, 'guess');
  check('no proof timed: no finish is promised', /TO GO.*No proof timed yet/.test(big(w)) && !/DONE BY/.test(text(w)), big(w)); w.close();
  w = await at('#cluster/proofs', 240, 'unread');
  check('part of the roster unread: said, never counted as done', /not read yet/.test(big(w)) && !/DONE/.test(big(w)), big(w));
  await go(w, '#cluster/gpu'); await settle(w, 200); check('…and the hours ahead are not drawn from half a day', /NOT READ/.test(say($(w, '.jb-load'))) && !/IDLE/.test(text(w)), say($(w, '.jb-load'))); w.close();
  w = await at('#cluster/proofs', 240, 'idle');
  check('steps left and nothing hashing: no finish is promised', /TO GO.*Nothing is hashing/.test(big(w)) && !/DONE BY/.test(text(w)), big(w));
  await go(w, '#cluster/running'); await settle(w, 200); check('…on Running too', /NOTHING IS HASHING.*left today/.test(say($(w, '.jb-now'))), say($(w, '.jb-now'))); w.close();
  w = await at('#cluster/gpu', 24, 'off'); check('off: one press turns hashing on', !!btn(w, 'TURN HASHING ON') && !btn(w, 'TURN HASHING OFF')); await hit(w, 'TURN HASHING ON', 250);
  check('…and nothing else is written', JSON.stringify(sets(w)) === '[{"enabled":true}]' && !/HASHING IS OFF/.test(big(w)), JSON.stringify(sets(w)) + big(w)); w.close();
  w = await at('#cluster/proofs', 3);
  check('a handful of players is read by name, a mark for every day', $$(w, '.jb-man').length === 3 && $$(w, '.jb-man').every(x => x.querySelectorAll('.jb-pips > i').length === 9) && $(w, '.jb-grid').hidden, $$(w, '.jb-man').map(say).join(' / ')); w.close();
  w = await at('#cluster/proofs', 0);
  check('a player with no replicants sees their own run', $$(w, '.jb-list .jb-row').length >= 1 && /YOU/.test(say($(w, '.jb-list'))), text(w).slice(0, 300)); w.close();
  for (const tab of ['proofs', 'gpu', 'running']) {
    w = await at('#cluster/' + tab, 24, 'failed'); check(tab + ': a failed read is said, and no number is made up', /NOT READ|Not read|DID NOT ANSWER/i.test(text(w)) && !/DONE BY|TODAY IS DONE|NOTHING LEFT|NOTHING TO HASH/.test(text(w)), text(w).slice(0, 300)); w.close();
    w = await at('#cluster/' + tab, 24, 'slow', {}, 200); check(tab + ': while it reads it says so', /READING/i.test(text(w)) && !/undefined|NaN|CANNOT READ/i.test(text(w)), text(w).slice(0, 300)); w.close();
  }
}
/* ── An app that sends no day ── */
{
  const w = await at('#cluster/proofs', 24); const real = w.__FIX__.mcp_roster; w.__FIX__.mcp_roster = a => { const v = real(a); delete v.day; for (const r of v.rows) delete r.day; return v; };
  await w.ConsoleLive.poke('roster'); await settle(w, 300);
  check('no day sent: said, not a wait without end', /^NOT READ YET/.test(big(w)) && !/READING|DONE/.test(text(w)), text(w).slice(0, 200)); w.close();
}
/* ── GPU: pause, order, engine ── */
{
  const w = await at('#cluster/gpu', 240);
  const pb = btn(w, 'PAUSE HASHING'); pb.focus(); pb.click(); await settle(w, 200);
  check('one press pauses, since nothing is lost, and nothing else is written', JSON.stringify(sets(w)) === '[{"paused":true}]' && /HASHING IS PAUSED/.test(big(w)), JSON.stringify(sets(w)) + big(w));
  check('the keyboard is left on the button that undoes it', say(w.document.activeElement) === 'RESUME HASHING', say(w.document.activeElement));
  await hit(w, 'RESUME HASHING', 200); check('resuming needs one press', sets(w).at(-1).paused === false && !/PAUSED/.test(big(w)), JSON.stringify(sets(w)));
  const order = () => $$(w, '.jb-ord').map(x => say(x).replace(/^(\d|—)\s*/, '$1 ').split(' ').slice(0, 2).join(' '));
  check('raids go first, the rest cheapest first', order()[0].startsWith('1') && $$(w, '.jb-then').length === 1 && order().slice(1).every(x => !/^\d/.test(x)), order().join('|'));
  await tap(w, 'Sooner, refining', 200); check('a kind is named second', JSON.stringify(sets(w).at(-1).first) === '["RAID","REFINE"]', JSON.stringify(sets(w).at(-1)));
  await tap(w, 'Sooner, refining', 200); check('…then first', JSON.stringify(sets(w).at(-1).first) === '["REFINE","RAID"]', JSON.stringify(sets(w).at(-1)));
  await tap(w, 'Later, raids', 200); check('…and the last one named goes back to cheapest first', JSON.stringify(sets(w).at(-1).first) === '["REFINE"]', JSON.stringify(sets(w).at(-1)));
  const n = sets(w).length; await tap(w, 'CPU'); check('an engine change waits for SAVE', sets(w).length === n && !!btn(w, 'SAVE 1 CHANGE'));
  await go(w, '#cluster/proofs'); await go(w, '#cluster/gpu'); await settle(w, 200); check('…and is still there after a look elsewhere', !!btn(w, 'SAVE 1 CHANGE'));
  await hit(w, 'CLEAR'); check('CLEAR puts it back', !btn(w, 'SAVE 1 CHANGE') && named(w, 'AUTO').getAttribute('aria-pressed') === 'true');
  await tap(w, 'CPU'); await hit(w, 'SAVE 1 CHANGE', 250);
  check('SAVE writes only what changed', sets(w).length === n + 1 && sets(w).at(-1).engine === 'cpu' && !('enabled' in sets(w).at(-1)) && !btn(w, /^SAVE/), JSON.stringify(sets(w).at(-1)));
  await tap(w, 'Turn hashing off'); check('turning hashing off says what is lost', sets(w).length === n + 1 && !!named(w, 'Yes, lose'), text(w).slice(-300));
  await settle(w, READ); await tap(w, 'Yes, lose', 250); check('…then turns it off', sets(w).at(-1).enabled === false && /HASHING IS OFF/.test(big(w)), JSON.stringify(sets(w).at(-1)) + big(w));
  w.close();
  const r = await at('#cluster/gpu', 24, '', { mcp_config_set: () => { throw new Error('The settings file is locked.'); } });
  await hit(r, 'PAUSE HASHING', 150);
  check('a refused change is said and nothing pretends', /settings file is locked/i.test(text(r)) && !/PAUSED/.test(big(r)), text(r).slice(0, 200)); r.close();
}
/* ── Running: stop, send, drop ── */
{
  const w = await at('#cluster/running', 240), row = words => $$(w, '.jb-now .jb-run').find(x => words.test(say(x)));
  check('what is on, what is held, what was refused, what was solved', /HASHING NOW/.test(text(w)) && /DONE, NOT SENT/.test(text(w)) && /REFUSED, LAST HOUR/.test(text(w)) && $$(w, '.jb-solved .jb-row').length > 5, text(w).slice(0, 300));
  check('a wait is what is usual, never a countdown', /Usually .+ more/.test(text(w)));
  const stops = $$(w, '.jb-now a').filter(x => say(x) === 'STOP'); stops[0].focus(); stops[0].click(); await settle(w, 60);
  check('STOP asks first, with the keyboard still on it', !calls(w, 'stop_hash_task').length && say(w.document.activeElement) === 'YES, STOP', say(w.document.activeElement)); await settle(w, READ); await hit(w, 'YES, STOP', 150);
  const c = calls(w, 'stop_hash_task'); check('…then stops that run of that proof', c.length === 1 && /^5-/.test(c[0].args.pid) && c[0].args.expectedRun === 'run-' + c[0].args.pid, JSON.stringify(c.map(x => x.args)));
  const raider = row(/A raider is there/); check('a proof a raider blocks cannot be sent, but says it waits', !!raider && off([...raider.querySelectorAll('a')].find(x => say(x) === 'SEND')), raider && say(raider));
  const held = row(/on hold/), sd = [...held.querySelectorAll('a')].find(x => say(x) === 'SEND'); sd.click(); await settle(w, 200);
  check('SEND sends that one', calls(w, 'mcp_proof_send').length === 1 && /^5-/.test(calls(w, 'mcp_proof_send')[0].args.object) && /Sent 1 proof/.test(text(w)), text(w).slice(-300));
  const drop = $$(w, '.jb-now a').find(x => say(x) === 'DROP'); drop.click(); await settle(w, 60); check('DROP asks first', !calls(w, 'mcp_proof_drop').length && !!btn(w, 'YES, LOSE IT'));
  await settle(w, READ); await hit(w, 'YES, LOSE IT', 200); check('…then drops it', calls(w, 'mcp_proof_drop').length === 1);
  const g = $$(w, '.jb-group')[0], before = $$(w, '.jb-now .jb-run').length; g.click(); await settle(w, 60);
  check('a group opens to its proofs', $$(w, '.jb-group')[0].getAttribute('aria-expanded') === 'true' && $$(w, '.jb-now .jb-run').length > before);
  check('every icon on show is one the game has', !blank(w).length, blank(w).join()); w.close();
  const m = await at('#cluster/running', 240, 'many'); await hit(m, /^SEND ALL/);
  check('SEND ALL asks once when an Order of yours is on hold', !calls(m, 'mcp_proof_send').length && !!btn(m, /^YES, SEND \d+ ON HOLD/), text(m).slice(-200)); await settle(m, READ); await hit(m, /^YES, SEND/, 400);
  check('…then sends every one that can go', calls(m, 'mcp_proof_send').length > 3 && /Sent \d+ proofs/.test(text(m)), calls(m, 'mcp_proof_send').length); m.close();
  const q = w2 => $$(w2, '#sx-frame, .sx-rail-item').map(say).join(' ');
  const p = await at('#cluster/running', 24, 'paused'); check('paused: stopped, not lost, and one press starts it', /PAUSED/.test(text(p)) && /Stopped here/.test(text(p)) && !!btn(p, 'RESUME HASHING') && /Paused/i.test(q(p)), text(p).slice(0, 200)); p.close();
}
/* ── A name made of markup is only a name ── */
{
  const w = await at('#cluster/running', 24, 'markup'); check('a name made of markup stays text', !$$(w, '#workspace img[src="x"], #workspace script').length); w.close();
}
/* ── Every address of the room before this one ── */
{
  const w = await at('#cluster', 24), lands = async (h, want) => { await go(w, h); await settle(w, 120); check(h + ' is ' + want, nav(w) === want, nav(w) + ' ' + w.location.hash); };
  check('#cluster alone is Proofs', nav(w) === 'PROOFS');
  for (const [h, want] of [['#work', 'PROOFS'], ['#cluster/queue', 'RUNNING'], ['#cluster/queue/finished', 'RUNNING'], ['#cluster/queue/task/5-20020', 'RUNNING'], ['#cluster/queue/proof/5-20020', 'RUNNING'], ['#cluster/engine', 'GPU'], ['#cluster/nowhere', 'PROOFS'], ['#cluster/cluster', 'GPU'], ['#cluster/grants', 'GPU']]) await lands(h, want);
  await go(w, '#cluster/running/proof/5-1'); await settle(w, 120); check('a proof that is gone says so', /no longer here/.test(text(w))); w.close();
}
done();
