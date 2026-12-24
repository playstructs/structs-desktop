// What Energy's suites share (sx-energy, sx-energy-market, sx-energy-pages): the room on console-fixtures/energy.js, and how a
// test presses, types and reads the ticket. Every act is previewed first and signed against that preview's key.
import { boot, settle, calls } from './_sx.mjs';
export { boot, text, calls, go, settle, check, done } from './_sx.mjs';
export const KEY = 'c'.repeat(64);
const ROOMS = ['war', 'energy', 'assets', 'guild', 'system'], EXTRA = ['dossier', 'objects', 'needs'].map(f => 'frontend/console/' + f + '.js');
export const at = async (hash, fix = {}, ms = 600) => { const w = await boot({ hash, rooms: ROOMS, fixtures: ['shared', 'energy'], extra: EXTRA, fix }); await settle(w, ms); return w; };
export const say = n => (n ? n.textContent.replace(/\s+/g, ' ').trim() : '');
export const $ = (w, s) => w.document.querySelector(s), $$ = (w, s) => [...w.document.querySelectorAll(s)];
export const float = w => $(w, '.sx-float'), ftext = w => say(float(w));
export const last = (w, cmd) => (calls(w, cmd).at(-1) || {}).args;
export const off = n => !n || n.getAttribute('aria-disabled') === 'true' || n.classList.contains('sui-mod-disabled');
/* A control of the screen by what it is (data-at), or by its words. */
export const spot = (w, id) => $$(w, '#workspace [data-at]').find(x => x.dataset.at === id);
export const words = (root, t) => [...root.querySelectorAll('a, button')].find(n => say(n) === t);
export async function tap(w, id, ms = 120) { const x = spot(w, id); if (!x) throw Error('nothing at ' + id + ' in ' + say($(w, '#workspace')).slice(0, 400)); x.click(); await settle(w, ms); }
export async function press(w, t, root, ms = 120) { const x = words(root || $(w, '#workspace'), t); if (!x) throw Error('no button ' + t + ' in ' + say(root || $(w, '#workspace')).slice(0, 500)); x.click(); await settle(w, ms); }
export const sign = async (w, t) => { await press(w, t, float(w), 160); };
export async function type(w, label, value, ms = 340) { const i = $$(w, 'input[aria-label="' + label + '"]').at(-1); if (!i) throw Error('no field ' + label); i.value = String(value); i.dispatchEvent(new w.Event('input', { bubbles: true })); await settle(w, ms); }
export async function pick(w, label, value, ms = 340) { const s = $$(w, 'select[aria-label="' + label + '"]').at(-1); if (!s) throw Error('no list ' + label); s.value = value; s.dispatchEvent(new w.Event('change', { bubbles: true })); await settle(w, ms); }
export const refuse = t => () => { throw t; };
export const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/* Every icon on show has to be one the game's own font has. */
export const ICONS = 'frontend/css/structicons.css';
