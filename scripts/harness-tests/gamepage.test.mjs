// Does our game page still have every element the webapp's own page has?
//
// frontend/index.html is maintained in this repo (sync.sh keeps it), but the
// webapp's bundle is written against structs-webapp's
// src/templates/game/index.html.twig. When upstream adds a container, the
// bundle starts looking it up and ours does not have it.
//
// That happened with webapp 247ac06d: the Settings cog moved into a new
// #menu-page-nav-right-items. Our page had no such element, so
// MenuPage.setNavItems wrote the cog nowhere, then called addEventListener on
// a null lookup. The signed-in startup threw, its error handler drew the same
// nav and threw again, and the game sat on "Loading Assets" forever. Signed
// out, nothing draws that nav, so every browser and harness check stayed
// green.
import { readFileSync } from 'fs';

let failures = 0;
const check = (label, ok, detail) => {
  if (ok) { console.log('  ok ' + label); return; }
  failures++;
  console.log('FAIL ' + label + (detail ? ' — ' + detail : ''));
};

const root = process.cwd();
const template = readFileSync(root + '/structs-webapp/src/templates/game/index.html.twig', 'utf8');
const ours = readFileSync(root + '/frontend/index.html', 'utf8');

// Static ids only: a twig expression inside an id is not one element.
const ids = (src) => new Set([...src.matchAll(/\bid="([^"{}]+)"/g)].map((m) => m[1]));
const upstream = ids(template);
const local = ids(ours);

console.log('\n— game page ids');
check('the webapp template has ids to compare', upstream.size >= 10, `found ${upstream.size}`);
const missing = [...upstream].filter((id) => !local.has(id));
check('every id in the webapp game template is in frontend/index.html',
  missing.length === 0, 'missing: ' + missing.join(', '));

// The one that broke startup, named so a future edit cannot drop it quietly.
check('the right-hand nav container exists', local.has('menu-page-nav-right-items'));

// The ids above come from the game template, but that template extends
// base.html.twig, which owns the <head>: the stylesheets and the webfont. A
// change there is invisible to the id check — webapp d6dafd1e asked Google for
// Inter at four weights and ours still asked for one, so every 500/800 rule in
// the new main.css would have been drawn with a synthesised face.
console.log('\n— the page head (base.html.twig)');
{
  const base = readFileSync(root + '/structs-webapp/src/templates/base.html.twig', 'utf8');
  const head = (src) => src.slice(0, src.indexOf('</head>'));
  // The game writes its own files as {{ asset('css/x.css') }}.
  const plain = (src) => src.replace(/\{\{\s*asset\('([^']+)'\)\s*\}\}/g, '$1');
  const links = (src) => [...plain(head(src)).matchAll(/<link\b[^>]*href="([^"{}]+)"[^>]*>/g)].map((m) => m[1]);

  const theirs = links(base);
  const mine = links(ours);
  check('the webapp base template has head links to compare', theirs.length >= 4, `found ${theirs.length}`);

  // Ours adds its own stylesheets; it must not be missing any of the game's.
  const absent = theirs.filter((h) => !mine.includes(h));
  check('every stylesheet and font the game asks for is on our page',
    absent.length === 0, 'missing: ' + absent.join(', '));

  // Called out by name: the weights decide whether the game's type renders.
  const font = theirs.find((h) => h.includes('fonts.googleapis.com/css2'));
  check('the webfont request matches the game exactly',
    !!font && mine.includes(font), font ? 'want ' + font : 'the game no longer asks for a Google font');
}

console.log(failures ? `\n${failures} failure(s)` : '\nall passed');
process.exit(failures ? 1 : 0);
