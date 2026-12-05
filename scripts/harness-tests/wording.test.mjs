// The wording guard (DESIGN §2 Names, §9b r16 settled; CODEMAP N6, R5; P6-S).
//
//   node scripts/harness-tests/wording.test.mjs          (the guard)
//   node scripts/harness-tests/wording.test.mjs --list   (every hit, allowed or not)
//
// No retired word in a player-facing string: Team Ops (Command), Grudge (Rival),
// Never attack (Protected), Bait (Decoy), Hunt (Patrol), Crew (Cluster), Pay
// (Send), Raid View (Map), DM (Direct), and a state in capitals or bare
// (`Blocked`, `BLOCKED`, `… blocked`: the state is lower-case `blocked by ‹what›`).
//
// What it reads: every string literal and template text in the hand-authored
// frontend (top-level frontend/*.js, *.html; never the generated dirs, never
// `_` harness files), and the text and attribute values of the HTML outside
// <script>/<style>. Comments are not strings and are skipped. Config keys, loop
// ids, command and event names, CSS classes and Rust identifiers keep their
// names: they are lower-case snake/kebab words (`hunt_guilds`, `crew_links`,
// `grudges`), which the patterns below never match. The few literals that are
// not player-facing but match (a migration that reads an old saved word, a
// word the parser still accepts) are listed in ALLOW with their reason.
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const fe = resolve(repo, 'frontend');
const LIST = process.argv.includes('--list');

export const RETIRED = [
  ['Team Ops', /\bTeam Ops\b|\bTEAM OPS\b/],
  ['Grudge', /\bGrudges?\b|\bGRUDGES?\b/],
  ['Never attack', /\bNever attack\b|\bNEVER ATTACK\b/i],
  ['Bait', /\bBait\b|\bBAIT\b/],
  ['Hunt', /\bHunt(s|ing)?\b|\bHUNT\b/],
  ['Crew', /\bCrews?\b|\bCREWS?\b/],
  ['Pay', /\bPay\b|\bPAY\b/],
  ['Raid View', /\bRaid View\b|\bRAID VIEW\b/i],
  ['DM', /\bDMs?\b/],
  ['Blocked', /\bBlocked\b|\bBLOCKED\b/],
  // Voided by the r24 boards (proposals/command-layer/rounds/r24/CANON.md;
  // IMPLEMENTATION.md §0). Ore is seized, never stolen; a raid that ends early
  // "left"; History, not Ledger; the strip says Work; Patrol hunts a guild
  // first, never only; a Rivals count always says what it counts; α is never
  // uppercased into the capital letter Α.
  ['stolen', /\bstolen\b|\bStolen\b|\bSTOLEN\b/],
  ['steal', /\bsteal(s|ing)?\b|\bSteal(s|ing)?\b|\bSTEAL(S|ING)?\b/],
  ['Ledger', /\bLedger\b|\bLEDGER\b/],
  ['called off', /\bcalled off\b/i],
  ['only Rekt Gang', /\bonly Rekt Gang\b/i],
  ['bare Rivals n', /\bRivals \d+\b(?! ·)/],
  ['Α (uppercased α)', /\u0391/],
  ['Hashing on the strip', /\bHashing\b/],
];

// A word voided only in some files: the status strip draws in these two.
export const ONLY_IN = { 'Hashing on the strip': ['orders.js', 'command.js'] };

// The same words in lower case inside prose: any literal that is not one
// snake/kebab key, id, selector or path token.
export const RETIRED_PROSE = [
  ['Team Ops', /\bteam ops\b/],
  ['Grudge', /\bgrudges?\b/],
  ['Never attack', /\bnever[- ]attack\b/],
  ['Bait', /\bbait\b/],
  ['Hunt', /\bhunt(s|ing)?\b/],
  ['Crew', /\bcrews?\b/],
  ['Pay', /\bpay\b/],
  ['Raid View', /\braid view\b/],
  ['DM', /\bdms?\b/],
];

// file → [[word, substring of the literal, why]]. Kept short on purpose.
export const ALLOW = {
  'board-terminal.js': [
    ['Team Ops', 'TEAM OPS', '⌘K answers the retired word with its new name (Terminal.RETIRED: typed, then told `Command`)'],
    ['Pay', 'PAY', '⌘K answers the retired word with its new name (Terminal.RETIRED: typed, then told `Send`)'],
  ],
  'chat-refs.js': [
    ['Pay', 'Pay', 'reads an older app\'s ref-menu label and redraws it as Send'],
  ],
  // G1:5's From radiogroup is described `4 can pay`: which purse pays (MODEL §4
  // ambiguity 1), a verb about money, not the retired Pay act.
  'guild.js': [['Pay', ' can pay', 'G1:5 From: `4 can pay` (which purse pays), not the retired Pay act']],
  // Combat blocking is a game mechanic (a defender blocks a shot; a tile blocks
  // a deploy), not an Order state: its own capitalised label.
  'raidview-sheet.js': [['Blocked', 'Blocked', 'map legend: a tile no struct can deploy to']],
  'simulator.js': [['Blocked', 'Blocked by defenders', 'a battle stat: shots a defender blocked']],
  'structs-achievements.js': [['Blocked', 'Blocked', 'an achievement stat: damage blocked by defenders']],
  // Waiting on a build phase (IMPLEMENTATION.md §3). Each goes when its phase lands;
  // the unused-allowance check then fails until the line is deleted here.
  'board-pages.js': [
    ['Ledger', 'Ledger entry', 'Phase 7: Team Ops pages retire'],
    ['Ledger', 'GUILD LEDGER', 'Phase 7: Team Ops pages retire'],
  ],
};

// ── String extraction (JS) ─────────────────────────────────────────────────
const REGEX_BEFORE = new Set(['(', ',', '=', ':', '[', '!', '&', '|', '?', '{', '}', ';', '+', '-', '*', '%', '<', '>', '~', '^', '']);
export function jsStrings(src) {
  const out = [];
  let i = 0, line = 1, prev = '';
  const n = src.length;
  const word = () => { const m = /([A-Za-z_$][\w$]*)\s*$/.exec(src.slice(Math.max(0, i - 12), i)); return m ? m[1] : null; };
  while (i < n) {
    const c = src[i], d = src[i + 1];
    if (c === '\n') { line++; i++; continue; }
    if (c === '/' && d === '/') { while (i < n && src[i] !== '\n') i++; continue; }
    if (c === '/' && d === '*') { i += 2; while (i < n && !(src[i] === '*' && src[i + 1] === '/')) { if (src[i] === '\n') line++; i++; } i += 2; continue; }
    if (c === '"' || c === "'" || c === '`') {
      const q = c, start = line;
      let s = '';
      i++;
      while (i < n && src[i] !== q) {
        if (src[i] === '\\') { s += src[i + 1] || ''; i += 2; continue; }
        if (q === '`' && src[i] === '$' && src[i + 1] === '{') {
          let depth = 1, j = i + 2, at = line; s += '${…}';
          while (j < n && depth) { if (src[j] === '{') depth++; else if (src[j] === '}') depth--; else if (src[j] === '\n') line++; j++; }
          jsStrings(src.slice(i + 2, j - 1)).forEach((x) => out.push({ line: at + x.line - 1, text: x.text }));
          i = j;
          continue;
        }
        if (src[i] === '\n') line++;
        s += src[i];
        i++;
      }
      i++;
      out.push({ line: start, text: s });
      prev = 'x';
      continue;
    }
    if (c === '/') {
      const w = word();
      if (REGEX_BEFORE.has(prev) || w === 'return' || w === 'typeof' || w === 'case') {
        // a regex literal: skip it (classes may hold a slash)
        i++;
        let cls = false;
        while (i < n && (cls || src[i] !== '/') && src[i] !== '\n') { if (src[i] === '\\') i++; else if (src[i] === '[') cls = true; else if (src[i] === ']') cls = false; i++; }
        i++;
        while (/[a-z]/.test(src[i] || '')) i++;
        prev = 'x';
        continue;
      }
    }
    if (!/\s/.test(c)) prev = /[\w$)\]]/.test(c) ? 'x' : c;
    i++;
  }
  return out;
}

// ── Text and attributes (HTML), scripts handled as JS ──────────────────────
export function htmlStrings(src) {
  const out = [];
  const lineAt = (k) => src.slice(0, k).split('\n').length;
  let k = 0;
  for (const m of src.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) {
    const base = lineAt(m.index) - 1;
    jsStrings(m[1]).forEach((s) => out.push({ line: s.line + base, text: s.text }));
  }
  const bare = src.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, (x) => x.replace(/[^\n]/g, ' '))
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, (x) => x.replace(/[^\n]/g, ' '))
    .replace(/<!--[\s\S]*?-->/g, (x) => x.replace(/[^\n]/g, ' '));
  for (const m of bare.matchAll(/>([^<]+)</g)) if (m[1].trim()) out.push({ line: lineAt(m.index), text: m[1] });
  for (const m of bare.matchAll(/\s(?:title|aria-label|placeholder|alt|value|data-label)="([^"]*)"/g)) out.push({ line: lineAt(m.index), text: m[1] });
  k++;
  return out;
}

export function scan() {
  const files = readdirSync(fe).filter((f) => !f.startsWith('_') && /\.(js|html)$/.test(f)).sort();
  const hits = [];
  for (const f of files) hits.push(...scanText(f, readFileSync(resolve(fe, f), 'utf8')).hits);
  return { files, hits };
}

/** One file's hits, from its source text (`f` names it: .html or .js). */
export function scanText(f, src) {
  const hits = [];
  {
    const strs = f.endsWith('.html') ? htmlStrings(src) : jsStrings(src);
    for (const s of strs) {
      const prose = !/^[a-z0-9_\-./#|${}…*]*$/.test(s.text.trim());   // a key, id, selector or path is one token
      // A state says what blocks it: `blocked by ‹what›`, never a bare `blocked`.
      if (prose && /\bblocked\b(?! by)/.test(s.text) && !/^:blocked:$|^blocked:$/.test(s.text.trim())) {
        hits.push({ file: f, line: s.line, word: 'Blocked', text: s.text.replace(/\s+/g, ' ').slice(0, 140), allowed: null });
      }
      const pats = RETIRED.concat(prose ? RETIRED_PROSE : []);
      const seen = new Set();
      for (const [word, re] of pats) {
        if (ONLY_IN[word] && !ONLY_IN[word].includes(f)) continue;
        if (!re.test(s.text) || seen.has(word)) continue;
        // The retired word is the old Order *name* Hunt. In a sentence that
        // names Patrol, "hunt(s)" is Patrol's own verb (CANON r7, r11:
        // `Patrol hunts them first`, `Patrol: hunt ‹guild› first`).
        if (word === 'Hunt' && /\bPatrol\b/.test(s.text)) continue;
        seen.add(word);
        const allow = (ALLOW[f] || []).find((a) => a[0] === word && s.text.includes(a[1]));
        hits.push({ file: f, line: s.line, word, text: s.text.replace(/\s+/g, ' ').slice(0, 140), allowed: allow ? allow[2] : null });
      }
    }
  }
  return { hits };
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  let failures = 0;
  const check = (name, ok, detail) => { console.log((ok ? '  ok ' : 'FAIL ') + name + (ok || detail == null ? '' : ' — ' + detail)); if (!ok) failures++; };
  const { files, hits } = scan();
  if (LIST) {
    hits.forEach((h) => console.log(`${h.allowed ? 'allow' : 'HIT  '} ${h.file}:${h.line} [${h.word}] ${h.text}`));
    process.exit(0);
  }
  console.log('— the extractor');
  const t = jsStrings("var a = 'Pay'; // Pay in a comment\n/* Team Ops */ var r = /DM's/; var b = `x ${'Grudge'} y`; var c = x / 2 / 'Crew';");
  check('it reads literals and template text, not comments or regexes', t.map((s) => s.text).join('|') === "Pay|Grudge|x ${…} y|Crew", t.map((s) => s.text).join('|'));
  const h = htmlStrings('<a title="Team Ops">Pay</a><!-- DM --><script>// Crew\nvar x = "Hunt";</script><style>.Bait{}</style>');
  check('html: text, named attributes and script literals; no comments or styles', h.map((s) => s.text).sort().join('|') === 'Hunt|Pay|Team Ops', h.map((s) => s.text).join('|'));
  check('a "hunt" inside a Patrol sentence is Patrol\'s verb, a bare one is the retired name', (() => {
    const { hits } = scanText('x.js', "var a = 'Patrol hunts them first'; var b = 'Hunt ▸';");
    return hits.length === 1 && hits[0].text === 'Hunt ▸';
  })());
  check('every retired pattern leaves keys alone', !RETIRED.some(([, re]) => re.test('hunt_guilds crew_links grudges bait blocked_by team-ops ledger_rows raid_call_off')));
  const voided = (w, t) => RETIRED.find(([x]) => x === w)[1].test(t);
  check('a Rivals count that says what it counts passes; a bare one fails', !voided('bare Rivals n', 'Rivals 3 · 1 guild · 2 players') && voided('bare Rivals n', 'Rivals 3'));
  check('α passes; the capital letter Α fails', !voided('Α (uppercased α)', '1,920 α') && voided('Α (uppercased α)', '1,920 Α'));
  console.log(`— ${files.length} hand-authored frontend files`);
  const by = {};
  hits.filter((x) => !x.allowed).forEach((x) => { (by[x.word] = by[x.word] || []).push(x); });
  for (const [word] of RETIRED) {
    const list = by[word] || [];
    check(`no player-facing \`${word}\``, list.length === 0, list.slice(0, 6).map((x) => `${x.file}:${x.line} «${x.text}»`).join(' ; ') + (list.length > 6 ? ` (+${list.length - 6})` : ''));
  }
  const unused = Object.entries(ALLOW).flatMap(([f, list]) => list.filter((a) => !hits.some((x) => x.file === f && x.word === a[0] && x.text.includes(a[1]))).map((a) => f + ' ' + a[1]));
  check('every allowance is still needed', unused.length === 0, unused.join(', '));
  console.log(failures ? `\n${failures} FAILED` : '\nall ok');
  process.exit(failures ? 1 : 0);
}
