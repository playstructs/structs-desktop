/* The marks a chat message may carry (frontend/chat-text.js), against the vectors the engine is held to as well. */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const { JSDOM } = createRequire(import.meta.url)('jsdom');
const root = new URL('../../', import.meta.url), read = p => readFileSync(new URL(p, root), 'utf8');
let bad = 0; const check = (what, ok, extra) => { console.log((ok ? 'ok   ' : 'FAIL ') + what + (ok || extra === undefined ? '' : '\n     ' + extra)); if (!ok) bad++; };
const dom = new JSDOM('<!doctype html><body></body>', { runScripts: 'outside-only' }), w = dom.window;
w.eval(read('frontend/chat-text.js'));
const T = w.StructsChatText;
/* (A run of words is a span with real line breaks here, <br> and nothing round it over there: the same reading.) */
const html = say => { const d = w.document.createElement('div'); d.append(T.draw(say)); for (const s of d.querySelectorAll('span')) { s.innerHTML = s.innerHTML.replace(/\n/g, '<br>'); s.replaceWith(...s.childNodes); } return d.innerHTML; };
for (const v of JSON.parse(read('scripts/chat-text-vectors.json'))) {
  check('drawn: ' + JSON.stringify(v.say), html(v.say) === v.html, html(v.say));
  check('…and with its marks off', T.flat(v.say) === v.flat, JSON.stringify(T.flat(v.say)));
}
check('what is said leaves code out: an id in a pasted log names nothing', !/2-8812/.test(T.said('see `2-8812`\n```\n2-8812\n```')) && /2-8812/.test(T.said('see **2-8812**')));
check('marked() knows a plain message', !T.marked('5 * 3\nline') && T.marked('*so*') && T.marked('- so') && T.marked('```x```'));
check('nothing said is nothing', T.parse('').length === 0 && T.parse(null).length === 0 && T.flat('  \n ') === '');
for (const [name, s] of [['stars', '**a '.repeat(16000)], ['nested', '*_'.repeat(16000) + 'x' + '_*'.repeat(16000)], ['ticks', '`'.repeat(64000)], ['fences', '```a'.repeat(16000)], ['spaces', ' '.repeat(60000) + 'x```a```']]) {
  const t = Date.now(); T.draw(s); check('a hostile message of ' + name + ' does not hold the window up', Date.now() - t < 1500, (Date.now() - t) + 'ms');
}
if (bad) { console.log(bad + ' FAILED'); process.exit(1); }
