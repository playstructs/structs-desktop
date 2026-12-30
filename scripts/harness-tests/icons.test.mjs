// Icons: which are pictures and which come from the icon font.
//
// The game draws two kinds. A PICTURE (sui.css `sui-icon-<name>`) stands beside an amount or a count, or is a struct's
// status badge; everything else (an act, a place, a document, a way out) is a glyph of the Structicons font
// (`icon-<name>`). webapp 418ff29e moved the last documents and folders to the font. This suite holds our own windows to
// that: every glyph named exists in the font that ships, no retired picture is drawn, and no typed character stands in.
import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';

const ROOT = new URL('../../', import.meta.url).pathname, read = f => readFileSync(ROOT + f, 'utf8');
let bad = 0;
const check = (name, ok, detail) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok || !detail ? '' : ' — ' + detail)); if (!ok) bad++; };

const glyphs = new Set([...read('frontend/css/structicons.css').matchAll(/\.icon-([a-z0-9-]+):before/g)].map(m => m[1]));
const pictures = new Set([...read('frontend/css/sui/sui.css').matchAll(/i\.sui-icon-([a-z0-9-]+)\s*[,{]/g)].map(m => m[1]));
const SIZES = new Set(['xs', 'sm', 'md', 'lg', 'xl', 'xxl']);
/* chat.html and its scripts are opened by no window. */
const files = execSync('git ls-files -co --exclude-standard frontend', { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(f => /\.(js|html)$/.test(f) && !/\/vendor\/|frontend\/(chat[.-]|_)/.test(f));
const bare = s => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const src = files.map(f => [f, bare(read(f))]);
check('the font and the pictures were read', glyphs.size > 70 && pictures.size > 30 && files.length > 60, [glyphs.size, pictures.size, files.length].join());

const missing = [], lost = [];
for (const [f, s] of src) {
  for (const m of s.matchAll(/(?<![\w-])(?:K\.)?ic\('([a-z0-9-]+)'/g)) if (!glyphs.has(m[1])) missing.push(f + ' ' + m[1]);
  for (const m of s.matchAll(/(?<![\w/-])icon-([a-z][a-z0-9-]*[a-z0-9])(?![\w-]*\.(?:png|svg))/g)) if (!glyphs.has(m[1]) && !SIZES.has(m[1]) && /sui-icon|icon:/.test(s.slice(Math.max(0, m.index - 40), m.index))) missing.push(f + ' ' + m[1]);
  for (const m of s.matchAll(/(?<![\w/-])sui-icon-([a-z][a-z0-9-]*[a-z0-9])/g)) if (!pictures.has(m[1]) && !SIZES.has(m[1])) lost.push(f + ' ' + m[1]);
}
check('every glyph named is in the font that ships', !missing.length, missing.join(' | '));
check('every picture named is in sui.css', !lost.length, lost.join(' | '));

/* Drawn from the font now, here as in the game. (The Map's struct badges are pictures: raidview.js, map-window.js.) */
const RETIRED = /sui-icon-(codex|local|settings|journal-[a-z-]+|attention|armour)\b|journal\/guild-icon|icon-(codex|local|objectives)\.png/;
const old = src.filter(([, s]) => RETIRED.test(s)).map(([f, s]) => f + ' ' + RETIRED.exec(s)[0]);
check('no window draws a picture where the game uses the font', !old.length, old.join(' | '));

/* ── Messages: every name reaches Tel.icon, which says which kind it is ── */
const tel = src.filter(([f]) => /frontend\/console\/tel[a-z-]*\.js$/.test(f)), all = tel.map(([, s]) => s).join('\n');
const PICTURES = new Set(/const PICTURES = new Set\('([^']+)'/.exec(all)[1].split(' ')), known = n => PICTURES.has(n) || glyphs.has(n);
check('its pictures are amounts, counts, ambits and power, and each ships', [...PICTURES].every(n => pictures.has(n)) && !['codex', 'local', 'objectives', 'attention', 'attacker'].some(n => PICTURES.has(n)), [...PICTURES].join());
const named = [...all.matchAll(/(?<![\w-])(?:icon|irow|nowRow)\('([a-z0-9-]+)'/g)].map(m => m[1]);
const rows = [...all.matchAll(/\['([a-z0-9-]+)', (?:'[A-Z][A-Z ]+'|on \?|pid \?|compact \?|density\(\))/g)].map(m => m[1]).filter(n => !['all', 'guild', 'here'].includes(n) || n === 'guild');
const tables = [...all.matchAll(/const (?:PLAY|MENU_ICON|ROW_ICON|ART) = \{([^}]+)\}/g)].flatMap(m => [...m[1].matchAll(/: '([a-z0-9-]+)'/g)].map(x => x[1]));
const ask = [...named, ...rows, ...tables], odd = [...new Set(ask.filter(n => !known(n)))];
check('every icon it names is a picture it keeps or a glyph of the font', named.length > 50 && rows.length > 10 && tables.length > 25 && !odd.length, named.length + '/' + rows.length + '/' + tables.length + ' ' + odd.join(' | '));
const ICONS = new Set(/const ICONS = new Set\('([^']+)'/.exec(read('frontend/console/comms.js'))[1].split(' '));
check('every reaction that can arrive by name can be drawn', [...ICONS].every(known), [...ICONS].filter(n => !known(n)).join());
const typed = /menuMark\([^\n]*'(?:\\u2[0-9a-f]{3}|[\u2190-\u2bff])'|el\('span', '[^']*', '(?:\\u21a9|\\u2630|\\u2715|\\u25b[48e]|[\u21a9\u2630\u2715\u25b4\u25be])'\)/;
check('no typed character stands in for an icon', !tel.some(([, s]) => typed.test(s)), tel.filter(([, s]) => typed.test(s)).map(([f, s]) => f + ' ' + typed.exec(s)[0].slice(-40)).join(' | '));

if (bad) { console.log(bad + ' failed'); process.exit(1); }
console.log('all checks passed');
