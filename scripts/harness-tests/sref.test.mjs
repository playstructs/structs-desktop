// StructsRef (frontend/sref.js): how a struct is named (DESIGN §2e).
//
//   node scripts/harness-tests/sref.test.mjs
//
// The type table is a COPY of the chain's catalogue and of the art folders, so
// both are pinned against the real files here; the ordinal is the chain's slot
// + 1 and must never renumber; and an owner's name is player-supplied, so it is
// only ever text.
import { JSDOM } from 'jsdom';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import vm from 'node:vm';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => readFileSync(resolve(repo, p), 'utf8');

let failures = 0;
function check(name, ok, detail) {
  console.log((ok ? '  ok ' : 'FAIL ') + name + (ok || detail == null ? '' : ' — ' + detail));
  if (!ok) failures++;
}

const dom = new JSDOM('<!doctype html><html><body></body></html>', { runScripts: 'outside-only' });
const w = dom.window;
w.eval(read('frontend/sref.js'));
const R = w.StructsRef;
check('sref.js defines StructsRef', !!R && typeof R.sref === 'function');

// ── The one type table, pinned to the chain's catalogue ───────────────────
console.log('\n— the type table');
{
  const box = { window: {} };
  vm.runInNewContext(read('frontend/simulator-types.js'), box);
  const chain = box.window.SimulatorTypes.types;
  check('the chain catalogue has 22 types', chain.length === 22, String(chain.length));
  const wrong = [];
  for (const t of chain) {
    const mine = R.TYPES[t.id];
    if (!mine) { wrong.push(t.id + ' missing'); continue; }
    if (mine.name !== t.type) wrong.push(t.id + ' name ' + mine.name + ' ≠ ' + t.type);
    // The chain spells Command Ship out but abbreviates others with a dot
    // ('Jamming Sat.', 'Orb. Shield'); the owner chose the game's words, never
    // a dotted abbreviation (DESIGN, settled after r22).
    const SPELLED = { 1: 'Command Ship', 16: 'Orbital Shield', 17: 'Jamming Satellite' };
    const want = SPELLED[t.id] || t.classAbbreviation;
    if (mine.word !== want) wrong.push(t.id + ' word ' + mine.word + ' ≠ ' + want);
  }
  check('every chain type is in the table with its name and short word', wrong.length === 0, wrong.join('; '));
  check('…and nothing else is', Object.keys(R.TYPES).length === chain.length);
  check('no type word is a dotted abbreviation', Object.values(R.TYPES).every(v => !/\.$/.test(v.word)));
  check('the Command Ship is spelled out (DESIGN §2e), never "CMD Ship"', R.word(1) === 'Command Ship' && R.word('CMD Ship') === 'Command Ship');
}
{
  const missing = [];
  for (const id of Object.keys(R.TYPES)) {
    const src = R.art(Number(id));
    if (R.TYPES[id].art && !existsSync(resolve(repo, 'frontend', src))) missing.push(id + ' ' + src);
    if (!R.TYPES[id].art && src !== null) missing.push(id + ' has no art but answers ' + src);
  }
  check('every type with art points at a sprite that ships (img/structs/<slug>/<slug>-struct-base.png)', missing.length === 0, missing.join('; '));
  check('a type the webapp draws no art for answers null, never a broken image', R.art(21) === null && R.art('World Engine') === null);
}
{
  // The three older tables agree with this one, so they can delegate to it.
  const box = { window: {} };
  vm.runInNewContext(read('frontend/battle-art.js'), box);
  const ART = box.window.BattleArt.ART;
  const off = [];
  for (const [key, v] of Object.entries(ART)) {
    const t = R.type(key);
    if (!t) { off.push(key + ' unknown'); continue; }
    if (t.art !== v.dir) off.push(key + ': ' + t.art + ' ≠ ' + v.dir);
  }
  check('battle-art.js ART dirs match the table', off.length === 0, off.join('; '));
  for (const f of ['frontend/structs-cards.js', 'frontend/board-pages.js']) {
    const src = read(f);
    const block = /var STRUCT_ART = \{([\s\S]*?)\};/.exec(src);
    const pairs = block ? [...block[1].matchAll(/'([^']+)':\s*'([^']+)'/g)] : [];
    const bad = pairs.filter(([, name, slug]) => { const t = R.type(name); return !t || t.art !== slug; }).map((m) => m[1]);
    check(f + ' STRUCT_ART matches the table', pairs.length >= 9 && bad.length === 0, bad.join(', ') || String(pairs.length));
  }
}
{
  const shapes = [
    [3, 'a type id'], ['3', 'an id as text'], ['Starfighter', 'the chain name'], ['starfighter', 'the art slug'],
    [{ type: 3 }, 'a chain struct'], [{ type_name: 'Starfighter' }, 'a spectator struct'],
    [{ struct_type_name: 'Starfighter' }, 'a roster task'], [{ structType: 'starfighter' }, 'a snake key'],
  ];
  const bad = shapes.filter(([x]) => !R.type(x) || R.type(x).id !== 3).map(([, n]) => n);
  check('every reader\'s shape resolves to its type', bad.length === 0, bad.join(', '));
  check('the long names resolve too (Ore Extractor → Extractor, High Altitude Interceptor → Interceptor)',
    R.word('Ore Extractor') === 'Extractor' && R.word({ type_name: 'High Altitude Interceptor' }) === 'Interceptor'
    && R.word('ore_refinery') === 'Refinery');
  check('an unknown type is a "Struct", never blank', R.word({ type: 99 }) === 'Struct' && R.word(null) === 'Struct');
}

// ── Ordinals: the chain's slot + 1 (DESIGN §2e r22, §8d 32) ────────────────
console.log('\n— ordinals');
// The spec's fixture: 9-4219's Starfighters in Space slots 0, 1, 2.
const fleet = [
  { id: '5-40210', type: 1, owner: '1-301', locationId: '9-4219', locationType: 'fleet', operatingAmbit: 'space' },
  { id: '5-40211', type: 3, owner: '1-301', locationId: '9-4219', locationType: 'fleet', operatingAmbit: 'space', slot: 0 },
  { id: '5-40212', type: 3, owner: '1-301', locationId: '9-4219', locationType: 'fleet', operatingAmbit: 'space', slot: 1 },
  { id: '5-40213', type: 3, owner: '1-301', locationId: '9-4219', locationType: 'fleet', operatingAmbit: 'space', slot: 2 },
];
check('ordinal = slot + 1 (5-40211, 5-40212, 5-40213 → 1, 2, 3)',
  fleet.slice(1).map((s) => R.ordinal(s, fleet)).join(',') === '1,2,3');
{
  const after = fleet.filter((s) => s.id !== '5-40212');
  check('a sibling\'s death leaves a gap, it never renumbers (Starfighter 1, Starfighter 3)',
    R.ordinal(after[1], after) === 1 && R.ordinal(after[2], after) === 3
    && R.label(after[2], { siblings: after }) === 'Starfighter 3');
}
check('a Command Ship is never numbered', R.ordinal(fleet[0], fleet.concat([{ ...fleet[0], id: '5-1' }])) === null);
check('one of its type and owner in view is the plain type', R.ordinal(fleet[1], [fleet[0], fleet[1]]) === null
  && R.label(fleet[1], { siblings: [fleet[0], fleet[1]] }) === 'Starfighter');
{
  const theirs = { ...fleet[2], id: '5-9', owner: '1-999' };
  check('another owner\'s struct of the same type does not make an ordinal', R.ordinal(fleet[1], [fleet[1], theirs]) === null);
  const elsewhere = { ...fleet[2], id: '5-8', locationId: '9-1' };
  check('nor does one at another location', R.ordinal(fleet[1], [fleet[1], elsewhere]) === null);
}
check('a struct without a slot has no ordinal', R.ordinal({ id: '5-7', type: 3, owner: '1-1', locationId: '2-1' }, fleet) === null);
check('outside its planet, a fleet struct carries its fleet ("Starfighter 1 · 9-4219")',
  R.label(fleet[1], { siblings: fleet, outside: true }) === 'Starfighter 1 · 9-4219');
{
  const planet = [
    { id: '5-1', type: 14, owner: '1-2', locationId: '2-5517', locationType: 'planet', operatingAmbit: 'land', slot: 0 },
    { id: '5-2', type: 14, owner: '1-2', locationId: '2-5517', locationType: 'planet', operatingAmbit: 'land', slot: 3 },
  ];
  check('…and a planet struct its planet ("Extractor 1 on 2-5517")', R.label(planet[0], { siblings: planet, outside: true }) === 'Extractor 1 on 2-5517');
  const frig = [
    { id: '5-3', type: 4, owner: '1-2', locationId: '9-7', operatingAmbit: 'air', slot: 0 },
    { id: '5-4', type: 4, owner: '1-2', locationId: '9-7', operatingAmbit: 'space', slot: 0 },
  ];
  check('two of one type and owner in different ambits sharing a number add the ambit ("Frigate 1 · air")',
    R.label(frig[0], { siblings: frig }) === 'Frigate 1 · air' && R.label(frig[1], { siblings: frig }) === 'Frigate 1 · space');
}

// ── The drawn name: icon + type, the id on hover and in the name ──────────
console.log('\n— the drawn name');
const frigate = { id: '5-9044', type: 4, owner: '1-195', locationId: '2-4410', operatingAmbit: 'air', slot: 2 };
{
  const n = R.sref(frigate, { doc: w.document });
  check('sref is span.sref with the id as its title', n.tagName === 'SPAN' && n.className === 'sref' && n.title === '5-9044');
  const img = n.querySelector('img');
  check('…the webapp sprite first, alt empty (the word names it)', !!img && img.getAttribute('src') === 'img/structs/frigate/frigate-struct-base.png' && img.getAttribute('alt') === '');
  check('…then the type word, never the bare id in text', n.textContent === 'Frigate');
  check('the accessible name is the words then the id ("Frigate 5-9044")', R.name(frigate) === 'Frigate 5-9044');
  check('the kit speaks the title after the word (.sref::after reads attr(title))',
    /\.sref::after\{content:" " attr\(title\)/.test(read('frontend/command-kit.css')));
  const lg = R.sref(frigate, { doc: w.document, lg: true });
  check('beside a big number it is the 24 px icon (.sref.lg)', lg.className === 'sref lg');
  const plant = R.sref({ id: '5-77', type: 21 }, { doc: w.document });
  check('a type with no art draws its word alone', !plant.querySelector('img') && plant.textContent === 'Power Plant');
}
{
  const mine = R.sref(frigate, { doc: w.document, me: '1-195' });
  check('the acting player\'s own struct says "your" (.sown unit)', mine.className === 'sown' && mine.textContent === 'your Frigate'
    && mine.querySelector('.sref').title === '5-9044');
  check('…me may be a list of identities', R.label(frigate, { me: ['1-1', '1-195'] }) === 'your Frigate');
  const names = { '1-195': 'Vesk' };
  check('another player\'s struct carries its owner ("Vesk\'s Frigate")', R.label(frigate, { me: '1-2', names }) === "Vesk's Frigate");
  check('names may be a function', R.label(frigate, { names: (id) => (id === '1-195' ? 'Vesk' : '') }) === "Vesk's Frigate");
  check('owner:false draws the bare type', R.label(frigate, { me: '1-195', owner: false }) === 'Frigate');
  check('an owner with no known name draws the bare type, never an id', R.label(frigate, { names: {} }) === 'Frigate');
}
{
  // An owner's name is the player's own text (pfp_untrusted_portrait_data).
  const evil = '<img src=x onerror="window.__pwned=1">';
  const names = { '1-195': evil };
  const n = R.sref(frigate, { doc: w.document, names });
  check('a hostile owner name is text in sref(), never markup', n.querySelectorAll('img').length === 1 && n.textContent.indexOf(evil) === 0);
  const h = R.html(frigate, { names });
  check('…and escaped in html()', h.indexOf('<img src=x') < 0 && h.indexOf('&lt;img src=x onerror=&quot;') >= 0);
  const host = w.document.createElement('div');
  host.innerHTML = h;
  check('…so the HTML form builds exactly one image, the sprite', host.querySelectorAll('img').length === 1 && !w.__pwned);
  check('html() and sref() draw the same thing', host.firstChild.outerHTML === R.sref(frigate, { doc: w.document, names }).outerHTML);
  const odd = R.html({ id: '5-1"><b>', type: 3 }, {});
  check('an id is escaped in the title too', odd.indexOf('"><b>') < 0);
}

// ── Players: the acting primary and a row's name ──────────────────────────
console.log('\n— the primary row and player names');
{
  const day = 864e5, now = 1.8e12;
  const stale = { player_id: '1-90001', name: 'Trainee', role: 'primary', err: 'not in guild player list', fetched_at_ms: now - 40 * day };
  const live = { player_id: '1-194', name: 'primary', chain_name: 'Marklifer', role: 'primary', err: null, fetched_at_ms: now };
  const rep = { player_id: '1-300', name: 'Brask-14', role: 'productive' };
  check('a stale primary row listed first never wins: the one with no err does', R.primary([stale, rep, live]) === live);
  const older = Object.assign({}, live, { player_id: '1-1', fetched_at_ms: now - day });
  check('two clean primaries: the most recently fetched', R.primary([older, live]) === live && R.primary([live, older]) === live);
  check('only an errored primary: still that one (better than none)', R.primary([stale, rep]) === stale);
  check('no primary row: null', R.primary([rep]) === null && R.primary(null) === null);
  check('name "primary" (the role word) reads the chain name', R.playerName(live) === 'Marklifer');
  check('name equal to its role word reads the chain name', R.playerName({ name: 'bait', role: 'bait', chain_name: 'Hook' }) === 'Hook');
  check('a real name is kept', R.playerName(rep) === 'Brask-14' && R.playerName({ name: 'Vesk', chain_name: 'Other', role: 'primary' }) === 'Vesk');
  check('no name and no chain name: empty (the caller draws the id)', R.playerName({ name: 'primary', role: 'primary' }) === '' && R.playerName(null) === '');
}

console.log(failures ? `\n${failures} failing check(s)` : '\nall checks passed');
process.exit(failures ? 1 : 0);
