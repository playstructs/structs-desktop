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

console.log(failures ? `\n${failures} failure(s)` : '\nall passed');
process.exit(failures ? 1 : 0);
