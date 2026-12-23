// What War's suites share (sx-war, sx-war-fights): a Console on the made-up armada, with the raid rules loaded.
import { readFileSync } from 'node:fs';
import { boot, settle } from './_sx.mjs';
export const RULES = ['frontend/simulator-types.js', 'frontend/simulator-chain.js', 'frontend/simraid.js'];
const ALL = ['war', 'armada', 'energy', 'assets', 'guild', 'work', 'intel', 'sim', 'system'];
export const at = async (hash, n = 24, kind = 'quiet', fix = {}, ms = 700) => {
  const w = await boot({ hash, rooms: ALL, fixtures: ['shared', 'command', 'war'], extra: RULES.concat(['dossier', 'objects', 'needs'].map(f => 'frontend/console/' + f + '.js')), pre: 'window.__CMD_N__ = ' + n + '; window.__CMD_CASE__ = ' + JSON.stringify(kind) + ';', fix });
  await settle(w, ms); return w;
};
export const $ = (w, s) => w.document.querySelector(s), $$ = (w, s) => [...w.document.querySelectorAll(s)];
export const say = n => (n ? n.textContent.replace(/\s+/g, ' ').trim() : '');
export const btn = (w, words) => $$(w, '#workspace a, #sx-over a').find(a => (words instanceof RegExp ? words.test(say(a)) : say(a) === words));
/* An icon whose class no stylesheet knows draws nothing at all: every one on show must be the game's. */
const CSS = ['frontend/css/structicons.css', 'frontend/css/sui/sui.css'].map(f => readFileSync(f, 'utf8')).join('\n');
export const blank = w => $$(w, 'i.sui-icon').map(i => [...i.classList].filter(c => c !== 'sui-icon' && !/^sui-icon-(xs|sm|md|lg|xl|xxl)$/.test(c) && /icon/.test(c))).filter(c => !c.some(x => new RegExp('\\.' + x + '(?![\\w-])').test(CSS))).map(c => c.join(' ') || 'no name');
export const off = a => !a || a.getAttribute('aria-disabled') === 'true';
export const press = async (w, words, ms = 60) => { const a = btn(w, words); if (!a) throw Error('no button ' + words + ' in: ' + say($(w, '#workspace')).slice(0, 400)); a.click(); await settle(w, ms); };
