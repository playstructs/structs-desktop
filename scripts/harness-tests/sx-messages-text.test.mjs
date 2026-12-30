// The message box's words and their marks: typed case, several lines, ⌘B ⌘I ⌘E; bold, italic, code and bullets drawn in a
// conversation; what is quoted in code is not an object; quotes and pins without marks; half-written words kept.
// The reader itself (every mark, hostile input) is chat-text.test.mjs's.
// Run from the repo root: node scripts/harness-tests/sx-messages-text.test.mjs
import { readFileSync } from 'node:fs';
import { bootWindow, check, done, settle } from './_sx.mjs';

const HS = 'matrix.oh.test', rid = n => '!' + n + ':' + HS, enc = encodeURIComponent, room = n => '#comms/0-1/' + enc(rid(n));
const win = (hash, fix = {}) => bootWindow({ hash, fix, ms: 400, before: w => { Object.defineProperty(w, 'innerWidth', { configurable: true, value: 1920 }); Object.defineProperty(w, 'innerHeight', { configurable: true, value: 994 }); } });
const $ = (w, s) => w.document.querySelector(s), $$ = (w, s) => [...w.document.querySelectorAll(s)], words = n => (n ? n.textContent.replace(/\s+/g, ' ').trim() : '');
const calls = (w, c) => w.__CALLS__.filter(x => x.command === c), last = (w, c) => calls(w, c).pop();
const click = async (w, n, ms = 80) => { n.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true })); await settle(w, ms); };
const key = async (w, k, mods = {}, ms = 60) => { const e = new w.KeyboardEvent('keydown', Object.assign({ key: k, bubbles: true, cancelable: true }, mods)); field(w).dispatchEvent(e); await settle(w, ms); return e; };
const field = w => $(w, '.tel-main .tel-line [aria-label="Message"]');
const put = (w, v, from = v.length, to = from) => { const f = field(w); f.focus(); f.value = v; f.dispatchEvent(new w.Event('input', { bubbles: true })); f.setSelectionRange(from, to); };
const go = async (w, h) => { const was = field(w); w.location.hash = h; for (let i = 0; i < 40 && (!field(w) || field(w) === was); i++) await settle(w, 100); };
const say = async (w, id, body, more = {}) => { w.__EMIT__('matrix::timeline', { guild_id: '0-1', room_id: rid('guild'), messages: [Object.assign({ event_id: id, sender: '@1-61:' + HS, sender_name: 'Tern', player_id: '1-61', body, kind: 'text', self: false, ts: Date.now() }, more)] }); await settle(w, 250); return $(w, '.tel-main [data-event="' + id + '"]'); };

{
  const w = await win(room('guild')), f = field(w), css = readFileSync('frontend/console/kit.css', 'utf8') + readFileSync('frontend/console/tel.css', 'utf8');
  const rules = [...css.matchAll(/([^{}]*\.ms-field[^{}]*)\{([^}]*)\}/g)].map(m => m[2]).join(' ');
  check('the message box shows words as they are typed: no capitals forced on them, nor on its hint', f.tagName === 'TEXTAREA' && !/uppercase/.test(rules) && !f.className.includes('sui-text') && f.placeholder === 'Message · # attach · /help', f.className + ' ' + f.placeholder);
  put(w, 'Hold until 21:40'); let e = await key(w, 'Enter', { shiftKey: true });
  check('Shift Enter starts a new line and sends nothing', e.defaultPrevented && f.value === 'Hold until 21:40\n' && !calls(w, 'matrix_send').length, JSON.stringify(f.value));
  put(w, 'Bring:\n- fuel'); await key(w, 'Enter', { shiftKey: true });
  check('…a bullet carries on', f.value === 'Bring:\n- fuel\n- ', JSON.stringify(f.value));
  await key(w, 'Enter', { shiftKey: true });
  check('…and an empty one ends the list', f.value === 'Bring:\n- fuel\n', JSON.stringify(f.value));
  put(w, '```\nshield 25'); await key(w, 'Enter');
  check('Enter inside an open code section is a new line', f.value === '```\nshield 25\n' && !calls(w, 'matrix_send').length, JSON.stringify(f.value));
  put(w, 'hold Dockside', 5, 13); await key(w, 'b', { metaKey: true });
  check('⌘B puts the mark round what is selected, which stays selected', f.value === 'hold **Dockside**' && f.value.slice(f.selectionStart, f.selectionEnd) === 'Dockside', f.value);
  await key(w, 'b', { metaKey: true });
  check('…and takes it off again', f.value === 'hold Dockside', f.value);
  await key(w, 'i', { ctrlKey: true }); const it = f.value; await key(w, 'i', { ctrlKey: true }); await key(w, 'e', { metaKey: true });
  check('⌘I and ⌘E likewise', it === 'hold *Dockside*' && f.value === 'hold `Dockside`', it + ' ' + f.value);
  const mark = async (v, from, to, k = 'b') => { put(w, v, from, to); await key(w, k, { metaKey: true }); return f.value; };
  put(w, 'go '); await key(w, 'b', { metaKey: true }); f.setRangeText('now', f.selectionStart, f.selectionEnd, 'end'); await key(w, 'b', { metaKey: true });
  check('⌘B, a word, ⌘B again: the caret steps out past the mark', f.value === 'go **now**' && f.selectionStart === 10, f.value + ' ' + f.selectionStart);
  check('the space beside what is selected stays outside the marks', await mark('hold the line', 4, 9) === 'hold **the** line', f.value);
  check('several lines are marked one by one, after their bullets', await mark('- one\n- two\nthree', 0, 17) === '- **one**\n- **two**\n**three**', JSON.stringify(f.value));
  await key(w, 'b', { metaKey: true });
  check('…and ⌘B again takes them all off', f.value === '- one\n- two\nthree', JSON.stringify(f.value));
  check('⌘I inside bold words adds italic, and bold stays', await mark('**so**', 2, 4, 'i') === '***so***', f.value);
  check('⌘E on several lines makes a code section', await mark('a = 1\nb = 2', 0, 11, 'e') === '```\na = 1\nb = 2\n```', JSON.stringify(f.value));
  put(w, 'Bring:\nter'); await key(w, 'Tab');
  check('Tab finishes a name on a new line too', f.value === 'Bring:\nTern ', JSON.stringify(f.value));
  put(w, 'ask @ter about it', 8); await key(w, 'Tab');
  check('…after an @, and in the middle of a line', f.value === 'ask @Tern about it', JSON.stringify(f.value));
  put(w, 'おは'); await key(w, 'Enter', { isComposing: true });
  check('Enter that settles a word being composed does not send it', !calls(w, 'matrix_send').length && f.value === 'おは');
  put(w, 'Bring:\n- **fuel**\n- `2-8812`'); await key(w, 'Enter', {}, 200);
  check('Enter sends it, marks and lines as typed', !!last(w, 'matrix_send') && last(w, 'matrix_send').args.body === 'Bring:\n- **fuel**\n- `2-8812`' && f.value === '', JSON.stringify(last(w, 'matrix_send') && last(w, 'matrix_send').args));
}
{
  const w = await win(room('guild'));
  const n = await say(w, '$t1', '**Hold** *now*, 5 * 3 ships:\n- one\n- `2-8812`\n```\nif (a < b) { 2-8812 }\n<b>x</b>\n```');
  const p = s => $$(w, '[data-event="$t1"] ' + s);
  check('bold, italic, bullets and code are drawn', words(p('strong')[0]) === 'Hold' && words(p('em')[0]) === 'now' && p('ul li').length === 2 && words(p('li code')[0]) === '2-8812', n && n.innerHTML.slice(0, 600));
  check('…a lone mark stays as typed', /5 \* 3 ships/.test(words(n)));
  check('…a code section keeps its lines, and what it holds is words, never markup', p('.tel-code pre code')[0].textContent === 'if (a < b) { 2-8812 }\n<b>x</b>' && !p('.tel-code b').length);
  check('an id quoted in code brings no card under the message', !p('.tel-chip').length, String(p('.tel-chip').length));
  const m = await say(w, '$t2', 'Watch 2-8812');
  check('…an id said outside code still does', !!m.querySelector('.tel-chip'));
  let copied = ''; Object.defineProperty(w.navigator, 'clipboard', { configurable: true, value: { writeText: t => { copied = t; return Promise.resolve(); } } });
  await click(w, p('[data-act="copy-code"]')[0]);
  check('COPY takes the code alone', copied === 'if (a < b) { 2-8812 }\n<b>x</b>' && words(p('[data-act="copy-code"]')[0]) === 'COPIED', copied);
  const q = await say(w, '$t3', 'Yes', { reply_to: '$t1', reply_sender: 'Tern', reply_excerpt: '**Hold** `now`' });
  check('a quote is its words, without the marks', words(q.querySelector('.quote')) === 'Tern: Hold now', words(q.querySelector('.quote')));
  await click(w, $(w, '.tel-main .tel-line .sui-screen-btn'), 40);
  put(w, '/help'); await key(w, 'Enter', {}, 200);
  const help = $(w, '.tel-help');
  check('/help says how: the marks and their keys', /WRITING/i.test(words(help)) && /\*\*bold\*\*/.test(words(help)) && /SHIFT ENTER/.test(words(help)), words(help).slice(-300));
}
{
  const w = await win(room('guild'));
  put(w, 'half a plan'); await go(w, room('tern'));
  check('another channel opens on an empty box', field(w).value === '');
  await go(w, room('guild'));
  check('what was half written is still there when you come back', field(w).value === 'half a plan', field(w).value);
  await say(w, '$mine', 'Second try', { self: true, sender: '@1-194:' + HS, sender_name: 'Marrow', player_id: '1-194' });
  const more = $$(w, '.tel-main [data-event="$mine"] a, .tel-main [data-event="$mine"] [role="button"]').find(x => /^More/i.test(x.getAttribute('aria-label') || ''));
  if (more) await click(w, more, 150);
  const edit = $(w, '.tel-popmenu .item[data-act="edit"]');
  check('your own message can be changed', !!edit, more ? words($(w, '.tel-popmenu')) : $(w, '.tel-main [data-event="$mine"]') ? 'no menu' : 'no message');
  if (edit) {
    await click(w, edit, 100);
    const was = field(w).value; await key(w, 'Escape', {}, 100);
    await click(w, more, 150); await click(w, $(w, '.tel-popmenu .item[data-act="edit"]'), 100);
    put(w, 'Third try'); await go(w, room('tern')); await go(w, room('guild'));
    check('a change half made is still a change when you come back to it', field(w).value === 'Third try' && /EDITING/.test(words($(w, '.tel-line .ms-chip'))), field(w).value + ' / ' + words($(w, '.tel-line .ms-chip')));
    const n = calls(w, 'matrix_send').length; put(w, '/mute is what I typed'); await key(w, 'Enter', {}, 200);
    check('…and one that begins with a "/" is words, not a command', (last(w, 'matrix_edit') || { args: {} }).args.body === '/mute is what I typed' && calls(w, 'matrix_send').length === n, JSON.stringify((last(w, 'matrix_edit') || {}).args));
    await click(w, more, 150);
    await click(w, $(w, '.tel-popmenu .item[data-act="edit"]') || w.document.body, 100); await key(w, 'Escape', {}, 100);
    check('Escape leaves the change, and the box goes back to what was being written, never the old message', was === 'Second try' && field(w).value === 'half a plan', was + ' / ' + field(w).value);
  }
}
done();
