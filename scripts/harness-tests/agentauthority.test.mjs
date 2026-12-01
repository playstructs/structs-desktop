// System → Agent, against the static harness — no Tauri, no rebuild.
//
//   bash scripts/make_harness.sh
//   (cd scripts/harness-tests && npm run test:agentauthority)
//
// The section is the player's side of the agent's authority: the one window
// that may RAISE it. What is pinned here is the wiring: the level list comes
// from the server, each control writes the `authority` domain with the field
// it owns, and a retired question can be brought back.
import { JSDOM } from 'jsdom';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';
import { existsSync } from 'node:fs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const harness = resolve(repo, 'frontend', '_harness.html');
if (!existsSync(harness)) {
  console.error('missing frontend/_harness.html — run: bash scripts/make_harness.sh');
  process.exit(2);
}

let failures = 0;
function check(name, ok, detail) {
  console.log((ok ? '  ok ' : 'FAIL ') + name + (ok || detail == null ? '' : ' — ' + detail));
  if (!ok) failures++;
}
async function until(fn, ms = 5000) {
  const t0 = Date.now();
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() - t0 > ms) return null;
    await new Promise((r) => setTimeout(r, 30));
  }
}

const dom = await JSDOM.fromFile(harness, {
  url: pathToFileURL(harness).href,
  runScripts: 'dangerously',
  resources: 'usable',
  pretendToBeVisual: true,
});
const w = dom.window;
const D = w.document;
const q = (s) => [...D.querySelectorAll(s)];
const text = (n) => (n.textContent || '').replace(/\s+/g, ' ').trim();

await until(() => w.Board && w.Board.T && w.Board.pages && w.Board.pages.config);
check('System lists an Agent section routed to the config page',
  (w.Board.AREAS || []).some((a) => a.key === 'system' && a.sections.some((s) => s.key === 'agent' && s.page === 'config' && s.view === 'agent')));

w.Board.pages.config.onEnter({}, 'agent');
await until(() => q('#config-body select').length);

const fx = w.__HARNESS_FIXTURES__.mcp_config_bundle.authority;
const body = D.getElementById('config-body');
check('the current setting is shown as the server summarised it', text(body).includes(fx.summary));

const selects = q('#config-body select');
check('one level picker and one per area', selects.length === 1 + fx.areas.length, String(selects.length));
const levelSel = selects[0];
check('level options are the server\'s, with their meanings',
  [...levelSel.options].map((o) => o.value).join() === fx.levels.map((l) => l.id).join()
  && [...levelSel.options].every((o, i) => o.textContent === fx.levels[i].title));
check('the stored level is selected', levelSel.value === 'commander', levelSel.value);
const combatSel = selects[1 + fx.areas.indexOf('combat')];
check('an override shows its level', combatSel.value === 'copilot', combatSel.value);
const guildSel = selects[1 + fx.areas.indexOf('guild')];
check('an area without an override reads "same"', guildSel.value === 'same', guildSel.value);

const writes = () => (w.__HARNESS_CALLS__ || []).filter((c) => c.cmd === 'mcp_config_set');
levelSel.value = 'autonomous';
levelSel.dispatchEvent(new w.Event('change', { bubbles: true }));
await until(() => writes().length >= 1);
let last = writes().pop();
check('choosing a level writes the authority domain with that level',
  last && last.args.domain === 'authority' && last.args.payload.level === 'autonomous', JSON.stringify(last && last.args));

guildSel.value = 'advisor';
guildSel.dispatchEvent(new w.Event('change', { bubbles: true }));
await until(() => writes().some((c) => c.args.payload.overrides));
last = writes().filter((c) => c.args.payload.overrides).pop();
check('an area override writes only that area',
  last && JSON.stringify(last.args.payload.overrides) === '{"guild":"advisor"}', JSON.stringify(last && last.args));

const askAgain = q('#config-body .mass-btn').find((b) => text(b) === 'Ask again');
check('a retired question is listed with a way back', !!askAgain && text(body).includes('combat.raid.human'));
if (askAgain) {
  askAgain.click();
  await until(() => writes().some((c) => c.args.payload.ask_again));
  last = writes().filter((c) => c.args.payload.ask_again).pop();
  check('"Ask again" names the question key', last && last.args.payload.ask_again === 'combat.raid.human');
}

check('no uncaught errors while rendering',
  (w.__HARNESS_ERRORS__ || []).length === 0, (w.__HARNESS_ERRORS__ || []).join(' | '));

console.log(failures ? `\n${failures} failure(s)` : '\nall checks passed');
process.exit(failures ? 1 : 0);
