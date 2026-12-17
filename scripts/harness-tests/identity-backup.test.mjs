// frontend/identity-backup.js against a fake router, Auth controller and
// Tauri bridge: the recovery-key screens are never rendered, the key file is
// written BEFORE the account is created, and any failure hands the player
// back to the webapp's own screens.
import { readFileSync } from 'fs';
import { JSDOM } from 'jsdom';

let failures = 0;
const check = (name, ok, detail) => {
  console.log((ok ? '  ok ' : 'FAIL ') + name + (ok || detail == null ? '' : ' — ' + detail));
  if (!ok) failures++;
};
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const root = process.cwd().replace(/\/scripts\/harness-tests$/, '');
const src = readFileSync(root + '/frontend/identity-backup.js', 'utf8');
const WORDS = 'apple mask lens scout acid exclude evolve double build theme tone enlist';

function game({ saveFails = false, signupOk = true, mode = 'DEFAULT', hasMnemonic = false } = {}) {
  const dom = new JSDOM('<!doctype html><body></body>', { runScripts: 'outside-only' });
  const w = dom.window;
  const log = [];
  const rendered = [];
  const auth = {
    walletManager: { createMnemonic: () => { log.push('createMnemonic'); return WORDS; } },
    authManager: { signup: async (m) => { log.push('signup:' + m); return signupOk; } },
  };
  const router = {
    mode,
    controllers: new Map([['Auth', auth]]),
    goto(c, p) { rendered.push(c + '/' + p); },
  };
  w.gameState = {
    mnemonic: hasMnemonic ? WORDS : null,
    signupRequest: { username: 'Ace' },
    thisGuild: { id: '0-1' },
    save() { log.push('save'); },
  };
  w.__TAURI__ = { core: { invoke: async (cmd, args) => {
    log.push(cmd + ':' + args.dest);
    w.lastArgs = args;
    if (saveFails) throw new Error('disk full');
    return { path: '/x' };
  } } };
  w.console.warn = () => {};
  w.eval(src);
  w.menuPage = { router };
  return { w, router, log, rendered };
}

// ── happy path ──
{
  const g = game();
  await tick(80);
  check('installs on menuPage.router', g.router.goto.__structsIdentity === true);
  g.router.goto('Auth', 'signupSetUsername');
  g.router.goto('Auth', 'signupRecoveryKeyIntro');
  await tick(10);
  check('never renders a recovery-key screen',
    !g.rendered.some((r) => /RecoveryKey|signupSuccess/.test(r)), g.rendered.join(', '));
  check('shows Connecting… straight from the username screen',
    g.rendered.join(',') === 'Auth/signupSetUsername,Auth/loggingIn', g.rendered.join(', '));
  check('file first, then signup, then save',
    g.log.join(',') === `createMnemonic,save_identity_backup:backup,signup:${WORDS},save`, g.log.join(', '));
  check('file carries username and guild', g.w.lastArgs.username === 'Ace' && g.w.lastArgs.guildId === '0-1');
  check('mnemonic kept on gameState', g.w.gameState.mnemonic === WORDS);
  g.router.goto('Auth', 'signupSuccess');
  check('a late signupSuccess is swallowed too', !g.rendered.includes('Auth/signupSuccess'));
  g.router.goto('Auth', 'orientation1');
  check('other pages pass through', g.rendered.at(-1) === 'Auth/orientation1');
}

// ── an existing mnemonic is reused ──
{
  const g = game({ hasMnemonic: true });
  await tick(80);
  g.router.goto('Auth', 'signupRecoveryKeyCreation');
  await tick(10);
  check('restored mid-flow: reuses the mnemonic, no new one', !g.log.includes('createMnemonic'));
  check('restored mid-flow: still skips', !g.rendered.includes('Auth/signupRecoveryKeyCreation'));
}

// ── save fails → no account, original screens ──
{
  const g = game({ saveFails: true });
  await tick(80);
  g.router.goto('Auth', 'signupRecoveryKeyIntro');
  await tick(10);
  check('file failed: no signup', !g.log.some((l) => l.startsWith('signup')), g.log.join(', '));
  check('file failed: falls back to the intro', g.rendered.at(-1) === 'Auth/signupRecoveryKeyIntro');
  g.router.goto('Auth', 'signupRecoveryKeyCreation');
  check('file failed: later screens render normally', g.rendered.at(-1) === 'Auth/signupRecoveryKeyCreation');
}

// ── signup refused → original screens ──
{
  const g = game({ signupOk: false });
  await tick(80);
  g.router.goto('Auth', 'signupRecoveryKeyIntro');
  await tick(10);
  check('signup refused: no gameState.save', !g.log.includes('save'));
  check('signup refused: falls back to the intro', g.rendered.at(-1) === 'Auth/signupRecoveryKeyIntro');
}

// ── preview mode is left alone ──
{
  const g = game({ mode: 'PREVIEW' });
  await tick(80);
  g.router.goto('Auth', 'signupRecoveryKeyCreation');
  check('preview mode renders the real page', g.rendered.at(-1) === 'Auth/signupRecoveryKeyCreation' && g.log.length === 0);
}

// ── the webapp's own signup, which this module reaches into ────────────────
// Every check above drives our fake router, so all of them would still pass if
// the game renamed a screen — and the player would walk through the real
// recovery-key pages and end up with an account whose key was saved to no file.
// Pin the names to the game's own source instead. (d6dafd1e rewrote this whole
// stretch and added a picture step in the middle of it.)
{
  console.log('\n— the game still names these screens');
  const webapp = root + '/structs-webapp/src/js';
  const authController = readFileSync(webapp + '/controllers/AuthController.js', 'utf8');
  const skipped = src.slice(src.indexOf('var SKIPPED = {'), src.indexOf('var fallback'));
  const pages = [...skipped.matchAll(/^\s{4}([A-Za-z]+):\s*true,/gm)].map((m) => m[1]);
  check('the skip list is read from the module, not restated here', pages.length >= 5, pages.join(', '));
  for (const page of pages) {
    check(`Auth still routes ${page}()`, new RegExp('^\\s{2}' + page + '\\s*\\(', 'm').test(authController),
      'the game renamed or dropped it — the recovery screens would render and no key file would be written');
  }

  // The hook only ever fires if signup still enters the stretch at a skipped
  // page. SetUsername is the way in.
  const setUsername = readFileSync(webapp + '/view_models/signup/SetUsernameViewModel.js', 'utf8');
  const entry = /goto\('Auth',\s*'([A-Za-z]+)'\)/.exec(setUsername);
  check('the name step still hands off to a screen we skip', !!entry && pages.includes(entry[1]),
    entry ? entry[1] : 'no goto found');

  // complete() reimplements what the Confirm screen's submit does. If the game
  // starts doing more there, ours quietly does less.
  const confirm = readFileSync(webapp + '/view_models/signup/RecoveryKeyConfirmationViewModel.js', 'utf8');
  const submit = confirm.slice(confirm.indexOf('const submitBtnHandler'), confirm.indexOf('getSubmitBtn().addEventListener'));
  check('Confirm still creates the account with authManager.signup(mnemonic)',
    /authManager\.signup\(this\.gameState\.mnemonic\)/.test(submit));
  check('…and still saves the game state itself', /this\.gameState\.save\(\)/.test(submit));
  const awaited = [...submit.matchAll(/this\.(authManager|gameState)\.([A-Za-z]+)\(/g)].map((m) => m[1] + '.' + m[2]);
  check('…and does nothing else to either that complete() would miss',
    awaited.every((c) => ['authManager.signup', 'gameState.save'].includes(c)), awaited.join(', '));
}

console.log(failures ? `\n${failures} failure(s)` : '\nall checks passed');
process.exit(failures ? 1 : 0);
