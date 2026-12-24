// What Guild's and You's suites share (sx-guild, sx-guild-acts, sx-depot, sx-you): the rooms on their sample data, and _energy.mjs's
// ways of pressing, typing and reading a ticket. `act` presses through to the signature.
import { boot, settle } from './_sx.mjs';
import { $, say, float } from './_energy.mjs';
export * from './_energy.mjs';
const EXTRA = ['dossier', 'objects', 'needs'].map(f => 'frontend/console/' + f + '.js');
export const at = async (hash, fix = {}, ms = 500) => { const w = await boot({ hash, rooms: ['war', 'energy', 'guild', 'assets', 'system'], fixtures: ['shared', 'energy', 'assets', 'guild', 'depots'], extra: EXTRA, fix }); await settle(w, ms); return w; };
export const room = w => say($(w, '#workspace'));
/* Runs several checks side by side: each boots its own page. */
export const all = (...l) => Promise.all(l.map(f => f()));
export const wait = settle;
export const ticket = w => say(float(w));
