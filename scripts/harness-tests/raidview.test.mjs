// Raid viewer checks against the static harness — no Tauri, no rebuild.
//
//   bash scripts/make_harness.sh
//   (cd scripts/harness-tests && node raidview.test.mjs)
//
// jsdom does NO layout: geometry (board scaling, PiP offscreen math) is
// checked in a real browser; these assertions cover art selection, badge
// logic, destroy-state handling, the defence web, and the PiP hide fix.
import { JSDOM } from 'jsdom';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const harness = resolve(repo, 'frontend', '_harness_raid.html');
if (!existsSync(harness)) {
  console.error('missing frontend/_harness_raid.html — run: bash scripts/make_harness.sh');
  process.exit(2);
}

let failures = 0;
/* Does any rule in the document hide this element AS IT IS RIGHT NOW?
 *
 * The failure this guards is a `classList.toggle('hidden')` on an element no
 * stylesheet covers: the class lands, nothing moves, and the control stays on
 * screen. Matching the element against each rule's own selector — rather than
 * looking for a selector string the test knows — means the check cannot pass
 * by agreeing with a copy of the code.
 */
function hidesElement(el) {
  for (const sheet of el.ownerDocument.styleSheets) {
    let rules;
    try { rules = sheet.cssRules; } catch { continue; }
    for (const rule of rules || []) {
      if (!rule.selectorText || !rule.style || rule.style.display !== 'none') continue;
      try { if (el.matches(rule.selectorText)) return true; } catch { /* :has etc. */ }
    }
  }
  return false;
}
function check(name, ok, detail) {
  console.log((ok ? '  ok ' : 'FAIL ') + name + (ok || detail == null ? '' : ' — ' + detail));
  if (!ok) failures++;
}
async function until(fn, ms = 5000) {
  const t0 = Date.now();
  for (;;) { const v = fn(); if (v) return v;
    if (Date.now() - t0 > ms) return null;
    await new Promise((r) => setTimeout(r, 50)); }
}

let refreshRoster;
const dom = await JSDOM.fromFile(harness, {
  url: pathToFileURL(harness).href + '?planet=2-1&label=raid-harness',
  runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true,
  // lottie's feature-detect probes a 2d canvas at parse time; jsdom has no
  // canvas, and the viewer already tolerates lottie being absent. A minimal
  // stub keeps the vendor lib from spraying errors over the test output.
  beforeParse(window) {
    const setInterval = window.setInterval.bind(window);
    window.setInterval = (fn, delay, ...args) => {
      if (delay === 60000 && fn.name === 'loadRoster') refreshRoster = fn;
      return setInterval(fn, delay, ...args);
    };
    window.HTMLCanvasElement.prototype.getContext = () => ({
      fillStyle: null, fillRect() {}, drawImage() {}, getImageData: () => ({ data: [] }),
      clearRect() {}, canvas: { width: 0, height: 0 },
    });
  },
});
const w = dom.window;
const RV = await until(() => w.RaidView && w.RaidView._state && w.RaidView._state.snapshot && w.RaidView);
check('board boots from the pull fixture', !!RV);
if (!RV) { console.log('aborting'); process.exit(1); }
const S = RV._state;

// ── Art injection (the Destroyer fix) ───────────────────────────────────────
{
  const d = w.document;
  const box = d.createElement('div');
  box.innerHTML =
    '<svg><g class="struct_init"><image href="images/img_22.png"></image></g>' +
    '<g class="struct_dmg"><image href="images/img_23.png"></image></g>' +
    '<g class="struct_top_layer_1"><image href="images/img_20.png"></image></g>' +
    '<g class="struct_top_layer_2"><image href="images/img_21.png"></image></g>' +
    '<g class="struct_bottom_layer_1"><image href="images/img_24.png"></image></g></svg>';
  const tank = S.structsById['5-1']; // 2/3 health → damaged
  RV.injectStructArt(box, tank, 2);
  const href = (cls) => { const i = box.querySelector('.' + cls + ' image');
    return i ? i.getAttribute('href') : null; };
  check('placeholder struct_init swapped for the REAL struct (damaged art)',
    href('struct_init') === 'img/structs/tank/tank-struct-dmg.png', href('struct_init'));
  check('top weapon layer swapped', href('struct_top_layer_1') === 'img/structs/tank/tank-top-weapon.png',
    href('struct_top_layer_1'));
  check('layers the struct has no art for are emptied (no leftover placeholder)',
    href('struct_top_layer_2') === null && href('struct_bottom_layer_1') === null);

  const box2 = d.createElement('div');
  box2.innerHTML = '<svg><g class="struct_init"><image href="images/img_22.png"></image></g></svg>';
  RV.injectStructArt(box2, S.structsById['5-5'], 3); // submersible at full health
  check('full-health struct gets base art',
    box2.querySelector('.struct_init image').getAttribute('href')
      === 'img/structs/submersible/submersible-struct-base.png');
}

// ── Tooltips: hosted in the HUD layer, a label over body lines ─────────────
{
  const d = w.document;
  const portrait = d.getElementById('rv-def-portrait');
  portrait.dispatchEvent(new w.MouseEvent('mousedown', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 160));
  const tip = d.getElementById('rv-tooltip');
  check('press-and-hold on the defender portrait shows the game\'s tooltip frame',
    !!tip && tip.classList.contains('sui-mod-show') && tip.classList.contains('sui-tooltip'));
  check('…hosted in the HUD layer, not the portrait\'s 48px screen (that is what wrapped it one word wide)',
    !!tip && tip.parentElement === d.getElementById('rv-hud'));
  check('…its first line is a label, the facts under it are body lines',
    !!tip && tip.querySelector('.rv-tip-label.sui-text-label') && /Defender/.test(tip.querySelector('.rv-tip-label').textContent)
      && /Harness \(1-9\)/.test(tip.querySelector('.rv-tip-body').textContent), tip && tip.textContent);
  w.dispatchEvent(new w.MouseEvent('mouseup'));
  check('…and releasing hides it', !tip.parentElement);
}

// ── The HUD outside the simulator ───────────────────────────────────────────
// The simulator's standing resources live in the same status bars; a real
// planet keeps its shield and ore there and never sees them.
{
  const d = w.document;
  const id = (x) => d.getElementById(x);
  check('outside the simulator the enemy status bar keeps the planet\'s shield and ore',
    !hidesElement(id('rv-hud-tr')) && !hidesElement(id('rv-shield-res')) && !hidesElement(id('rv-ore-res')));
  check('…and the standing resources stay hidden and empty',
    hidesElement(id('rv-sim-you')) && hidesElement(id('rv-sim-them'))
      && id('rv-sim-you-n').textContent === '' && id('rv-sim-them-n').textContent === '');
}

// ── Badges ──────────────────────────────────────────────────────────────────
check('offline struct wears the game\'s energy-deactivated badge',
  RV._badgesFor(S.structsById['5-4']).includes('sui-icon-energy-deactivated'));
check('the old conflated no-power badge is gone',
  !RV._badgesFor(S.structsById['5-4']).includes('sui-icon-no-power'));

// ── Destroy persistence (struct_status bit 32) ──────────────────────────────
RV._applyDelta({ category: 'struct_status', detail: { struct_id: '5-2', status: 32 } });
check('destroy delta marks STATE, not just the DOM', S.structsById['5-2'].destroyed === true);
check('destroyed badge is now reachable',
  RV._badgesFor(S.structsById['5-2']).includes('sui-icon-destroyed'));
check('live health zeroed so nothing can resurrect the sprite', S.liveHealth['5-2'] === 0);

// ── Defence web overlay ─────────────────────────────────────────────────────
RV.selectStruct('5-3'); // the ward: 5-1 defends it (5-2 is now wreckage)
{
  const svg = w.document.getElementById('rv-defweb');
  check('selecting the ward draws the defence web', !!svg && svg.querySelectorAll('line').length >= 1,
    svg ? svg.querySelectorAll('line').length + ' lines' : 'no svg');
}
RV.selectStruct('5-3'); // toggle off
check('deselecting clears the web', !w.document.getElementById('rv-defweb'));
RV.selectStruct('5-1'); // a defender: web shows its ward link
{
  const svg = w.document.getElementById('rv-defweb');
  check('selecting a defender draws its ward link', !!svg && svg.querySelectorAll('line').length >= 1);
}
RV.selectStruct('5-1');

// ── PiP stale-sprite fix ────────────────────────────────────────────────────
RV._pip.structId = '5-1';
RV._pipRequestHide();
check('pipRequestHide forgets the struct immediately (no stale re-show)', RV._pip.structId === null);

// ── Talking about what you are watching ─────────────────────────────────────
// A spectator window is where you notice something worth telling the guild.
// ── No door out of the room ────────────────────────────────────────────────
// The rail used to carry an "open in comms" link that handed the planet id to
// the Comms window as a draft. It is gone: this panel IS the planet's room, so
// a link to go and talk about the planet somewhere else was a leftover from
// when the rail was only a digest of what other rooms had said.
{
  console.log('\n— no door out');
  const d = w.document;
  check('no share button in the defender status chunk',
    d.getElementById('rv-share') === null);
  check('and no "open in comms" link either',
    d.getElementById('rv-chat-discuss') === null);
}

// ── What people have said about this planet ────────────────────────────────
// The battle log is the chain's account of a raid; this is the guild's.
// Together they are the whole story, and a spectator window is where you are
// already looking at the thing being talked about.
{
  console.log('\n— comms panel');
  const d = w.document;
  const panel = d.getElementById('rv-chat');
  check('the raid window has a comms panel', !!panel);
  // The page is only ever framed now. A planet's Messages are the map window's own panel
  // (console/map-window.js, sx-mapwindow.test.mjs); this rail shows only where it is the whole
  // document (`only=comms`) or the Simulator gives it a room (`data-sim-talk`).
  check('…which is not a collapsed column', !panel.classList.contains('rv-collapsed') && d.getElementById('rv-chat-toggle') === null);
  const closedRule = [...d.styleSheets].some((sh) => [...sh.cssRules].some((r) => r.selectorText && /^html:not\(\[data-only\]\):not\(\[data-sim-talk\]\) #rv-chat$/.test(r.selectorText) && r.style.getPropertyValue('display') === 'none'));
  check('…hidden unless it is given a room of its own', closedRule && !d.documentElement.hasAttribute('data-sim-talk'));
  check('…and the page has no bar of its own to open it, name the place or lead back to a warning',
    !d.getElementById('rv-chat-open') && !d.getElementById('rv-where-chip') && !d.getElementById('rv-warning-origin') && !d.getElementById('rv-scene-bar') && !d.getElementById('rv-pause'));

  await new Promise((r) => setTimeout(r, 120));
  const call = w.__HARNESS_CALLS__.filter((c) => c.cmd === 'matrix_object_chatter').pop();
  check('it asks what was said without being opened',
    !!call && call.args.objectId === '2-1', JSON.stringify(call && call.args));
  // `.chat-msg` — the Comms window's own row class. The rail used to build
  // its own `.rv-chat-row` lookalike; it now draws the shared component from
  // `chatrow.js`, so the selector is the real one.
  const rows = d.querySelectorAll('.chat-msg');
  check('…and shows it', rows.length === 1, String(rows.length));
  // Read through a default rather than indexing: "no rows at all" is a case
  // these very checks exist to catch, and `rows[0].textContent` turns it into
  // a TypeError that ends the run instead of a failure that names itself.
  const first = (rows[0] || {}).textContent || '';
  check('…with who said it',
    first.includes('JPEG') && first.includes('shield on 2-1'), first);
  // Which room it was said in is the part you cannot infer.
  check('…and where', first.includes('SN.Corporation'), first);

  // ── Answering from here ───────────────────────────────────────────────
  // ONE destination: the planet's own room. The rail used to offer a dropdown
  // of every channel in the guild, which is not what "discuss this planet"
  // means and invited putting the conversation somewhere it did not belong.
  const compose = d.getElementById('rv-chat-compose');
  check('the rail can answer, not just listen', !!compose);
  check('…once the object room is reachable',
    !compose.classList.contains('hidden'));
  check('…and there is no channel to pick',
    d.getElementById('rv-chat-room') === null
      && d.querySelectorAll('#rv-chat-compose select').length === 0);

  // The composer is the game's own panel, not a bare input in a box.
  check('the composer is the SUI panel Comms uses',
    !!d.querySelector('#rv-chat-entry .sui-panel.sui-theme-player'));
  check('…with the portrait well',
    !!d.querySelector('#rv-chat-entry .sui-screen-portrait-image'));
  /* A TEXTAREA, two lines tall — the portrait and battery stack to ~92px and
   * a single-line field left most of that empty either side of the one thing
   * in the panel people look at. */
  check('…the message on an inset screen, two lines tall',
    !!d.querySelector('#rv-chat-entry .sui-screen-dialogue textarea')
    && d.querySelector('#rv-chat-entry textarea').rows === 2,
    String(d.querySelector('#rv-chat-entry textarea')
      && d.querySelector('#rv-chat-entry textarea').rows));
  check('…and send as a panel button, not a text link',
    !!d.querySelector('#rv-chat-entry a.sui-panel-btn .icon-arrow'));

  /* The ARRANGEMENT is the game's too, not just the classes.
   *
   * The previous version used real SUI classes in a layout I invented: the
   * button sat in `sui-action-bar-btn-group` (which belongs to the action bar,
   * not the dialogue) and all three spacers were missing. Those spacers seat
   * the button and the portrait against the panel's own art — without them the
   * pieces float in a frame they do not fit.
   *
   * Copied structurally from `#notification-dialogue` in the game's own
   * `templates/game/index.html.twig`.
   */
  /* The arrangement is the COMMS WINDOW's, because it is the same function.
   *
   * An earlier pass moved this toward the game's `#notification-dialogue` —
   * the dialogue button wrapper, the spacers — on the reasoning that it was
   * the game's own markup. It is, but it is not the markup of the window this
   * rail is meant to match, and the divergence is exactly what read as wrong:
   * a filler bar under the portrait and a differently-seated send button.
   * Comms now calls this builder, so both windows are one answer.
   */
  check('the button sits in the action-bar group Comms uses',
    !!d.querySelector('#rv-chat-entry .sui-action-bar-btn-group > a.sui-panel-btn'));
  check('…and no dialogue filler is left under the portrait',
    !d.querySelector('#rv-chat-entry .sui-panel-chunk-spacer-indicator'));
  check('…and the message chunk can give ground in a rail',
    !!d.querySelector('#rv-chat-entry .sui-panel-chunk.sui-mod-grow.sui-mod-shrink'));
  /* Under the portrait: the charge battery, in the action bar's arrangement.
   *
   * The chunk used to end in `.sui-panel-chunk-spacer-indicator` — a 48px
   * background image whose job in the game's own dialogue is to fill the
   * height the action bar's BATTERY takes up beside it. With nothing beside
   * it, it drew a lone bar under the face that read as a broken meter. The
   * rail carries the real battery there instead, which is both the game's own
   * arrangement and 36px against the spacer's 48.
   */
  check('the portrait chunk carries the charge battery, not the filler',
    !!d.querySelector('#rv-chat-entry .chat-composer-portrait'
      + ' > .sui-screen > .sui-screen-battery')
    && !d.querySelector('#rv-chat-entry .sui-panel-chunk-spacer-indicator'));
  check('…with the game’s five chunks',
    d.querySelectorAll('#rv-chat-entry .sui-screen-battery'
      + ' > .sui-battery-chunk').length === 5,
    String(d.querySelectorAll('#rv-chat-entry .sui-battery-chunk').length));
  /* Filled through the game's OWN ladder, not a linear scale: charge 4 sits
   * between the thresholds [0,1,2,3,5,8] at level 4, which is what the
   * defender's bar beside it would show for the same number. A viewer
   * comparing the two is the reason this bar exists. */
  check('…filled from the viewer’s charge on the game’s ladder',
    d.querySelectorAll('#rv-chat-entry .sui-battery-chunk.sui-mod-filled')
      .length === 4,
    String(d.querySelectorAll('#rv-chat-entry .sui-battery-chunk.sui-mod-filled').length)
      + ' of 5 filled for charge 4');
  check('…and the tooltip carries the figure too',
    /Charge 4/.test(d.querySelector('#rv-chat-entry .sui-screen-portrait')
      .getAttribute('data-sui-tooltip') || ''),
    d.querySelector('#rv-chat-entry .sui-screen-portrait')
      .getAttribute('data-sui-tooltip'));

  /* Your own face, and a name for it.
   *
   * The portrait used to be hidden below a ~300px rail to buy the message
   * room, and — separately — the profile fetch raced the composer's first
   * paint, so when it did show it was usually the placeholder. Between them
   * the rail was the one place in the app you speak from with no indication
   * of who you are, while the two portraits directly above it name the
   * defender and the raider on hover.
   */
  check('the composer says who you are speaking as',
    /Speaking as/.test(d.querySelector('#rv-chat-entry .sui-screen-portrait')
      .getAttribute('data-sui-tooltip') || ''),
    d.querySelector('#rv-chat-entry .sui-screen-portrait')
      .getAttribute('data-sui-tooltip'));
  check('…naming the player, in the HUD portraits’ own idiom',
    /Marklifer|1-194/.test(d.querySelector('#rv-chat-entry .sui-screen-portrait')
      .getAttribute('data-sui-tooltip') || ''),
    d.querySelector('#rv-chat-entry .sui-screen-portrait')
      .getAttribute('data-sui-tooltip'));
  // The face itself, not the placeholder: the well carries composed layers.
  check('…and the well holds the composed portrait, not the placeholder',
    d.querySelectorAll('#rv-chat-entry .sui-screen-portrait-image'
      + ' .pfp-viewer-layer').length >= 3,
    String(d.querySelectorAll('#rv-chat-entry .sui-screen-portrait-image'
      + ' .pfp-viewer-layer').length) + ' layers');
  /* One painter, one name-line.
   *
   * The composer's identity was first written as its own `innerHTML = ''` +
   * `fillPortrait`, and its own `name + " (" + id + ")"` — both of which
   * already existed in `renderSide`, 3,000 lines down the same file. Reusing
   * the COMPONENT (`StructsChatRow.composer`, `StructsPfp`) while re-deriving
   * the glue around it is the same fork, one level lower.
   */
  {
    // The rail lives in raidview-comms.js now; its portrait counts with the rest.
    const rv = readFileSync(repo + '/frontend/raidview.js', 'utf8')
      + readFileSync(repo + '/frontend/raidview-comms.js', 'utf8')
      + readFileSync(repo + '/frontend/raidview-hud.js', 'utf8');
    check('one place composes a portrait',
      (rv.match(/StructsPfp\.fillPortrait\(/g) || []).length === 1,
      String((rv.match(/StructsPfp\.fillPortrait\(/g) || []).length) + ' call sites');
    /* The change guard is the point of `paintPfp`: `renderSide` runs on every
     * snapshot, so an unguarded repaint swaps five <img> elements several
     * times a second and the HUD faces flicker. Asserting on `innerHTML = ''`
     * cannot see that — the file clears nodes everywhere for ordinary reasons
     * — so assert the thing that is actually true instead: the painter has
     * exactly one caller, and it is the guard. */
    const intoCalls = (rv.match(/(?<!function )renderPfpInto\(/g) || []).length;
    const guarded = /function paintPfp\([\s\S]{0,400}?renderPfpInto\(/.test(rv);
    check('…and every repaint goes through the change guard',
      intoCalls === 1 && guarded,
      intoCalls + ' call site(s), guard wired: ' + guarded);
    check('one place spells "Name (id)" for a tooltip',
      (rv.match(/\+ ' \(' \+/g) || []).length === 1,
      String((rv.match(/\+ ' \(' \+/g) || []).length) + ' spellings');
    check('…and all three portraits use it',
      (rv.match(/whoLine\(/g) || []).length >= 3,
      String((rv.match(/whoLine\(/g) || []).length) + ' uses (1 def + 2 calls minimum)');
  }

  // The hide is gone; only the connector may drop at the narrow end.
  const railCss = readFileSync(repo + '/frontend/raidview.html', 'utf8');
  const narrow = /@media \(max-width: 1150px\) \{([\s\S]*?)\n    \}/.exec(railCss);
  check('a narrow rail drops the connector, never the portrait',
    !!narrow && !/\.chat-composer-portrait[,\s{]/.test(narrow[1])
      && /\.chat-composer-portrait-join/.test(narrow[1]),
    narrow && narrow[1].trim());
  check('the right edge is Comms’ plain one',
    !!d.querySelector('#rv-chat-entry .sui-panel-edge-right'));

  const input = d.getElementById('rv-chat-input');
  input.value = '  they are down to one shield  ';
  d.getElementById('rv-chat-send').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 80));
  const created = w.__HARNESS_CALLS__.filter(
    (c) => c.cmd === 'matrix_object_room_create').pop();
  check('speaking makes the planet room', !!created,
    JSON.stringify(created && created.args));
  const sent = w.__HARNESS_CALLS__.filter((c) => c.cmd === 'matrix_send').pop();
  check('…and the message goes there',
    !!sent && sent.args.roomId === '!planet-2-1:h', JSON.stringify(sent && sent.args));
  check('…in the guild the read came from, not one inferred again',
    !!sent && sent.args.guildId === '0-5', JSON.stringify(sent && sent.args));
  // Trimmed, and NOT tagged: inside the planet's own room the message belongs
  // by where it was sent, and an appended id would be noise nobody typed.
  check('…trimmed, and with no id bolted on',
    !!sent && sent.args.body === 'they are down to one shield',
    JSON.stringify(sent && sent.args));
  check('…and the box is cleared so it cannot be sent twice', input.value === '');

  // ── A slash means the same thing here as in Comms ──────────────────────
  // The rail has no commands. What matters is that it does not PUBLISH one:
  // Comms answers `/foo` with "unknown command", and a rail that just sent it
  // would post the player's mistake to the guild.
  {
    const err = d.getElementById('rv-chat-error');
    const sends = () => w.__HARNESS_CALLS__.filter((c) => c.cmd === 'matrix_send');

    const before = sends().length;
    input.value = '/sweep all';
    d.getElementById('rv-chat-send').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 40));
    check('an unknown command is not posted to the room', sends().length === before);
    check('…and says where commands live', /Comms/.test(err.textContent), err.textContent);

    input.value = '/me is out of charge';
    d.getElementById('rv-chat-send').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 40));
    let last = sends().pop();
    check('/me is an emote, as it is in Comms',
      !!last && last.args.body === 'is out of charge' && last.args.msgtype === 'm.emote',
      JSON.stringify(last && last.args));

    // The escape exists precisely so someone can say "/me waves" literally.
    // It is checked BEFORE /me, or it would be defeated by the thing it
    // escapes — and it is why this parsing cannot live server-side.
    input.value = '//me waves';
    d.getElementById('rv-chat-send').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 40));
    last = sends().pop();
    check('a doubled slash sends the literal text, not an emote',
      !!last && last.args.body === '/me waves' && !last.args.msgtype,
      JSON.stringify(last && last.args));

    // Ordinary text is untouched by any of this.
    input.value = 'they are down to one shield';
    d.getElementById('rv-chat-send').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 40));
    last = sends().pop();
    check('a message with no slash keeps its text',
      !!last && last.args.body === 'they are down to one shield' && !last.args.msgtype,
      JSON.stringify(last && last.args));

    // Already named? Then it is not named twice.
    input.value = 'watch 2-1 closely';
    d.getElementById('rv-chat-send').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 40));
    last = sends().pop();
    check('…and a planet already named is not repeated',
      !!last && last.args.body === 'watch 2-1 closely',
      JSON.stringify(last && last.args.body));
  }

  // A composer that cannot send is worse than none: it invites a message the
  // player will lose.
  {
    const before = w.__HARNESS_CALLS__.filter((c) => c.cmd === 'matrix_send').length;
    input.value = '   ';
    d.getElementById('rv-chat-send').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 40));
    check('whitespace sends nothing',
      w.__HARNESS_CALLS__.filter((c) => c.cmd === 'matrix_send').length === before);
  }

  // The map steers on keystrokes. A composer that pans the board while you
  // type is unusable.
  {
    let escaped = false;
    d.addEventListener('keydown', () => { escaped = true; });
    const ev = new w.KeyboardEvent('keydown', { key: 'a', bubbles: true });
    input.dispatchEvent(ev);
    check('typing does not reach the map', !escaped);
  }

}

// ── The comms panel is live ────────────────────────────────────────────────
// A raid is live; the panel used to load once on open and then go stale
// during exactly the event it exists for.
{
  console.log('\n— live comms');
  const d = w.document;

  // `2-1` is a prefix of `2-15361`. Substring-matching chain ids has caused
  // real misattribution in this codebase before — an id must be bounded by
  // something that cannot continue it.
  const m = w.RaidView.mentionsObject;
  check('an id on its own is a mention', m('shield on 2-1 is down', '2-1'));
  check('…at the very start', m('2-1 is being raided', '2-1'));
  check('…at the very end', m('everyone to 2-1', '2-1'));
  check('…and next to punctuation', m('hit 2-1, now', '2-1'));
  check('a LONGER id that starts the same is not this one',
    !m('raiding 2-15361 at dawn', '2-1'), 'prefix collision');
  check('…nor one that ends the same', !m('see 12-1 there', '2-1'));
  check('…nor one glued to a word', !m('planet2-1x', '2-1'));

  /* The rail is always open, so a message about this planet REFETCHES rather
   * than marking a badge nobody would see.
   *
   * Read on the SEARCH path, so the room is cleared first: by this point the
   * send above has created and joined the planet's room, and an in-room rail
   * refreshes through `matrix_timeline` instead. Both paths are covered — this
   * block is the one that has to keep working for an object whose room we
   * cannot reach.
   */
  RV._chat.room = null;
  const before = w.__HARNESS_CALLS__.filter((c) => c.cmd === 'matrix_object_chatter').length;
  w.__HARNESS_EMIT__('matrix::timeline', {
    guild_id: '0-5', room_id: '!snc:h',
    messages: [{ event_id: '$n1', sender: '@1-61:h', body: 'shield on 2-1 is down', kind: 'text' }],
  });
  await new Promise((r) => setTimeout(r, 150));
  check('a message about this planet refreshes the rail',
    w.__HARNESS_CALLS__.filter((c) => c.cmd === 'matrix_object_chatter').length > before);

  // A message about a DIFFERENT planet must not touch it at all.
  const before2 = w.__HARNESS_CALLS__.filter((c) => c.cmd === 'matrix_object_chatter').length;
  w.__HARNESS_EMIT__('matrix::timeline', {
    guild_id: '0-5', room_id: '!snc:h',
    messages: [{ event_id: '$n2', sender: '@1-61:h', body: 'raiding 2-15361', kind: 'text' }],
  });
  await new Promise((r) => setTimeout(r, 150));
  check('another planet does not refresh this one',
    w.__HARNESS_CALLS__.filter((c) => c.cmd === 'matrix_object_chatter').length === before2);

  // The count is now just how many lines are on screen, not a "you missed
  // something" badge — there is no closed state to miss anything in.
  check('the count reports what is displayed',
    d.getElementById('rv-chat-count').textContent
      === String(d.querySelectorAll('.chat-msg').length || ''),
    d.getElementById('rv-chat-count').textContent);
}

// ── The object's own room ───────────────────────────────────────────────────
//
// The rail has two ways to get messages and they must not behave the same.
// Searching every room for the planet's id is the fallback for a planet on
// somebody else's homeserver; a room per planet is the real thing. The tests
// below pin what changes when the real thing exists — because the difference
// is exactly the id-tagging workaround the search path needs and the room
// path must not do.
{
  const d = w.document;
  const chat = RV._chat;
  const before = JSON.stringify({ room: chat.room, rows: chat.rows.length });

  chat.room = null;
  check('with no room of its own, the rail is not "in" one',
    RV._inRoom() === false && RV._reachableRoom() === false, before);

  // A room that exists but we have not joined is REACHABLE, not entered:
  // sending is what buys the membership.
  chat.room = { connected: true, guild_id: '0-5', alias: '#planet-2-1:h',
                room_id: '!planet-2-1:h', can_create: false, joined: false };
  check('an unjoined room is reachable but not entered',
    RV._reachableRoom() === true && RV._inRoom() === false);

  // Likewise a room that does not exist yet but is ours to make.
  chat.room = { connected: true, guild_id: '0-5', alias: '#planet-2-1:h',
                room_id: null, can_create: true, joined: false };
  check('a creatable room is reachable but not entered',
    RV._reachableRoom() === true && RV._inRoom() === false);

  chat.room = { connected: true, guild_id: '0-5', alias: '#planet-2-1:h',
                room_id: '!planet-2-1:h', can_create: false, joined: true };
  check('a joined room is entered', RV._inRoom() === true);

  /* There is no room to choose, ever.
   *
   * The selector is gone rather than hidden. It existed because the search
   * path had to guess which room a reply belonged in; the planet's own room
   * answers that outright, and offering a list of other channels was never
   * what "discuss this planet" meant.
   */
  chat.connected = true; chat.guildId = '0-5';
  RV._syncComposer();
  check('no channel selector exists at all',
    d.getElementById('rv-chat-room') === null
      && d.querySelectorAll('#rv-chat-compose select').length === 0);
  const input = d.getElementById('rv-chat-input');
  check('the placeholder promises no appended id',
    !!input && !/id is added/.test(input.placeholder), input && input.placeholder);
  // Matching Comms, and short enough not to truncate in a 240px rail.
  check('…and is just "Message", as Comms says',
    !!input && input.placeholder === 'Message', input && input.placeholder);

  // Unreachable is a hidden COMPOSER, not a fallback to somebody else's
  // channel: a message the player cannot send here should not be invited.
  chat.room = null;
  RV._syncComposer();
  check('an unreachable room hides the composer rather than substituting one',
    d.getElementById('rv-chat-compose').classList.contains('hidden'));

  // A message in the object's own room refreshes the rail even though it
  // never names the planet — belonging, not naming, is the test in there.
  chat.room = { connected: true, guild_id: '0-5', alias: '#planet-2-1:h',
                room_id: '!planet-2-1:h', can_create: false, joined: true };
  const n0 = w.__HARNESS_CALLS__.filter((c) => c.cmd === 'matrix_timeline').length;
  w.__HARNESS_EMIT__('matrix::timeline', {
    guild_id: '0-5', room_id: '!planet-2-1:h',
    messages: [{ event_id: '$q1', sender: '@1-61:h', body: 'no id here', kind: 'text' }],
  });
  await until(() =>
    w.__HARNESS_CALLS__.filter((c) => c.cmd === 'matrix_timeline').length > n0, 2000);
  check('an unnamed message in the object room still refreshes it',
    w.__HARNESS_CALLS__.filter((c) => c.cmd === 'matrix_timeline').length > n0);

  // ...and its body is rendered verbatim, with no id bolted on.
  const bodies = [...d.querySelectorAll('.chat-msg-body')].map((e) => e.textContent);
  check('room messages render without an appended id',
    bodies.includes('shield is down'), bodies.join(' | '));

  // A message in a DIFFERENT room must not, or every room in the guild
  // repaints a panel about one planet.
  const n1 = w.__HARNESS_CALLS__.filter((c) => c.cmd === 'matrix_timeline').length;
  w.__HARNESS_EMIT__('matrix::timeline', {
    guild_id: '0-5', room_id: '!general:h',
    messages: [{ event_id: '$q2', sender: '@1-61:h', body: 'unrelated', kind: 'text' }],
  });
  await new Promise((r) => setTimeout(r, 150));
  check('another room does not refresh the object room',
    w.__HARNESS_CALLS__.filter((c) => c.cmd === 'matrix_timeline').length === n1);
}

// ── What actually goes on the wire ─────────────────────────────────────────
//
// The id-tagging workaround is a SEND-time behaviour, so only a send can
// prove it stopped. Rendering the fixture proves nothing about it.
{
  const d = w.document;
  const chat = RV._chat;
  const input = d.getElementById('rv-chat-input');
  const send = d.getElementById('rv-chat-send');
  const sends = () => w.__HARNESS_CALLS__.filter((c) => c.cmd === 'matrix_send');

  async function say(text) {
    const n = sends().length;
    input.value = text;
    chat.sending = false;
    send.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
    await until(() => sends().length > n, 2000);
    return sends()[sends().length - 1];
  }

  /* There is only one destination now, so there is nothing to tag.
   *
   * The search path could not send at all after the channel picker was
   * removed — `sendChat` returns when no room is reachable — which made the
   * id-appending branch unreachable code. It is deleted rather than left as a
   * comment about a case that can no longer happen.
   */
  // In the object's own room it must NOT be: the message belongs by where it
  // was sent, and an appended id is noise the player did not type.
  chat.room = { connected: true, guild_id: '0-5', alias: '#planet-2-1:h',
                room_id: '!planet-2-1:h', can_create: false, joined: true };
  const inRoomSend = await say('shield is down');
  check('in the object room the id is NOT appended',
    inRoomSend && inRoomSend.args.body === 'shield is down',
    inRoomSend && inRoomSend.args.body);
  check('...and it goes to the object room, not the picked room',
    inRoomSend && inRoomSend.args.roomId === '!planet-2-1:h',
    inRoomSend && inRoomSend.args.roomId);

  // A room we have not joined: speaking is what joins us, so the join must
  // happen BEFORE the send or the send is rejected for non-membership.
  chat.room = { connected: true, guild_id: '0-5', alias: '#planet-2-1:h',
                room_id: null, can_create: true, joined: false };
  const nCreate = w.__HARNESS_CALLS__.filter(
    (c) => c.cmd === 'matrix_object_room_create').length;
  const joined = await say('opening this up');
  check('speaking joins-or-creates the room first',
    w.__HARNESS_CALLS__.filter((c) => c.cmd === 'matrix_object_room_create').length
      === nCreate + 1);
  check('...and the message lands in it, untagged',
    joined && joined.args.roomId === '!planet-2-1:h'
      && joined.args.body === 'opening this up',
    joined && joined.args.roomId + ' / ' + joined.args.body);

  // Ordering, explicitly: a send that raced ahead of its join would fail on
  // the real server and pass a test that only counted calls.
  const order = w.__HARNESS_CALLS__.map((c) => c.cmd)
    .filter((c) => c === 'matrix_object_room_create' || c === 'matrix_send');
  check('the join precedes the send it enabled',
    order[order.length - 2] === 'matrix_object_room_create'
      && order[order.length - 1] === 'matrix_send', order.slice(-3).join(' → '));

  // `/me` still means emote and `//` still escapes, in a room as much as in a
  // search — the rail must not quietly change what typing means.
  const emote = await say('/me watches the shield');
  check('/me is still an emote in the object room',
    emote && emote.args.msgtype === 'm.emote'
      && emote.args.body === 'watches the shield',
    emote && emote.args.msgtype + ' / ' + emote.args.body);
}

// ── Telling the two panels apart ───────────────────────────────────────────
//
// They look the same and behave differently — one appends an id to what you
// type, the other does not. If the panel does not say which it is, a player
// cannot tell why their message did or did not appear.
{
  const d = w.document;
  const chat = RV._chat;
  const title = () => d.querySelector('.rv-chat-title').textContent;

  chat.room = null;
  chat.connected = true; chat.guildId = '0-5';
  chat.rows = [{ room_id: '!snc:h', room_name: 'SN.Corporation',
                 message: { sender_name: 'JPEG', body: 'shield on 2-1 down' } }];
  RV._renderChat();
  /* The channel is named after the OBJECT even before a room exists.
   *
   * It used to say the word "Comms" until a room had been resolved AND joined,
   * so a raid window opened on a planet nobody had discussed showed a channel
   * called "Comms" with no topic and no composer — which is every raid window,
   * the first time. This panel has never been in doubt about which planet it
   * is.
   */
  check('the header says what the channel is for, not "Comms"',
    title() === 'Everything said about planet 2-1.', title());
  check('...and each row says which room it came from',
    [...d.querySelectorAll('.rv-chat-room')].some((e) => e.textContent === 'SN.Corporation'));

  chat.room = { connected: true, guild_id: '0-5', room_id: '!planet-2-1:h', joined: true };
  chat.roomName = 'Planet 2-1';
  chat.roomTopic = 'Everything said about planet 2-1.';
  RV._renderChat();
  // The header shows the TOPIC, not the room name: the map beside this panel
  // already names the planet, so the name here was said twice.
  check('the header shows the topic, not the room name',
    title() === 'Everything said about planet 2-1.', title());
  check('...and the per-row room label stops repeating it',
    [...d.querySelectorAll('.rv-chat-room')].every((e) => e.textContent === ''));

  /* The "new messages" rule. The rail repaints whole on every message, so
   * what arrived while you were watching the map was indistinguishable from
   * what was there when you opened it. */
  const row = (id, body) => ({ room_id: '!planet-2-1:h', room_name: 'Planet 2-1',
    message: { event_id: id, sender_name: 'JPEG', body, kind: 'text', ts: 1 } });
  chat.seenLast = null;
  chat.rows = [row('$r1', 'shield 40'), row('$r2', 'shield 30')];
  RV._renderChat();
  check('the first paint draws no rule — nothing is new yet', d.querySelector('#rv-chat-body .chat-new') === null);
  chat.rows = chat.rows.concat([row('$r3', 'shield 20')]);
  RV._renderChat();
  const rule = d.querySelector('#rv-chat-body .chat-new');
  check('a message that arrived since you last looked sits under a "new messages" rule',
    rule !== null && rule.nextElementSibling && /shield 20/.test(rule.nextElementSibling.textContent));

  // The empty state must not call a fleet a planet. This window opens on both.
  chat.rows = [];
  RV._renderChat();
  check('the empty line names the right kind of object',
    /this planet yet/.test(d.getElementById('rv-chat-body').textContent),
    d.getElementById('rv-chat-body').textContent);
  // Both branches, not just the one this harness window happens to be. The
  // fleet case is the one that was wrong, and a planet-only window can never
  // catch it.
  check('...and a fleet window would say fleet',
    RV._objectWord('fleet') === 'fleet' && RV._objectWord('planet') === 'planet'
      && RV._objectWord(undefined) === 'planet',
    [RV._objectWord('fleet'), RV._objectWord('planet')].join('/'));
}

// ── The rail is the Comms row, not a lookalike ─────────────────────────────
//
// Asked for twice, the second time as "why does it need to be styled in a
// unique way". The first answer mirrored the styling, which is how the two
// drifted apart again. This asserts the actual thing: one component, drawn by
// both windows.
{
  const d = w.document;
  const chat = RV._chat;

  chat.connected = true; chat.guildId = '0-5';
  chat.room = { connected: true, guild_id: '0-5', room_id: '!p:h', joined: true };
  chat.roomName = 'Planet 2-1';
  const t0 = Date.now();
  chat.rows = [
    { room_id: '!p:h', message: { event_id: '$e1', sender: '@1-194:h', sender_name: 'Marklifer',
        kind: 'event', ts: t0, body: 'joined' } },
    { room_id: '!p:h', message: { event_id: '$m1', sender: '@1-61:h', sender_name: 'JPEG',
        sender_tag: 'SN.C', kind: 'text', ts: t0 + 1000, body: 'shield is down' } },
    { room_id: '!p:h', message: { event_id: '$m2', sender: '@1-61:h', sender_name: 'JPEG',
        sender_tag: 'SN.C', kind: 'text', ts: t0 + 2000, body: 'moving in' } },
    { room_id: '!p:h', message: { event_id: '$m3', sender: '@1-194:h', sender_name: 'Marklifer',
        kind: 'emote', ts: t0 + 3000, body: 'watches' } },
  ];
  RV._renderChat();

  // A room event is not conversation. The rail used to render "joined" as
  // though somebody had said it.
  /* `txt()` rather than `querySelector(...).textContent`.
   *
   * A missing element is exactly what these checks are for, and dereferencing
   * null turns that into a TypeError that kills the run — which reports as a
   * crash, not as a failure. The same ambiguity bites a mutation run: it
   * cannot tell "the guard worked" from "the harness broke".
   */
  const txt = (sel) => (d.querySelector(sel) || {}).textContent || '';

  check('a room event draws as an event line, not a message',
    d.querySelectorAll('.chat-event').length === 1
      && txt('.chat-event-who') === 'Marklifer',
    String(d.querySelectorAll('.chat-event').length));

  check('messages use the shared row class',
    d.querySelectorAll('.chat-msg').length === 3,
    String(d.querySelectorAll('.chat-msg').length));
  check('...and none of the old bespoke markup survives',
    d.querySelectorAll('.rv-chat-row, .rv-chat-who, .rv-chat-body-text').length === 0);

  // The things the rail simply did not have before.
  check('every message carries a clock',
    [...d.querySelectorAll('.chat-msg:not(.chat-mod-oneline)')]
      .every((n) => /^\d\d:\d\d$/.test((n.querySelector('.chat-msg-time') || {}).textContent || '')),
    [...d.querySelectorAll('.chat-msg-time')].map((n) => n.textContent).join(' '));
  check('the sender tag is a tag, not glued to the name',
    txt('.chat-msg-tag') === '[SN.C]', txt('.chat-msg-tag'));
  check('a run from one sender collapses its header',
    d.querySelectorAll('.chat-msg.chat-mod-cont').length === 1,
    String(d.querySelectorAll('.chat-msg.chat-mod-cont').length));
  check('an emote is one line, not a header plus a body',
    d.querySelectorAll('.chat-msg.chat-mod-oneline').length === 1
      && /watches/.test(txt('.chat-mod-emote')),
    txt('.chat-mod-emote'));

  /* A rail is the same row with LESS on it, not a different one.
   *
   * React, reply, pin, edit and delete belong to a full timeline. If they ever
   * appeared here it would mean the rail had been handed the Comms window's
   * `controls` hook by accident.
   */
  check('no timeline controls are bolted onto the rail',
    d.querySelectorAll('.chat-react-btn, .chat-reply-btn, .chat-pin-btn, .chat-edit-btn').length === 0);

  // The component's CSS has to reach this document, or the rows render as
  // unstyled divs — the class-toggle-with-no-rule failure, one level up.
  // Compared by PATH, not by the exact href: generated harnesses carry a
  // cache-busting `?h=` on every asset, and an assertion pinned to the whole
  // string fails on a build stamp rather than on anything real.
  const sheets = [...d.querySelectorAll('link[rel=stylesheet]')]
    .map((l) => (l.getAttribute('href') || '').split('?')[0]);
  check('the row stylesheet is linked here too',
    sheets.includes('chat-rows.css'), sheets.join(', '));

  /* The chrome is Comms' too, not just the rows.
   *
   * Sharing the row and leaving the header, the scroll band and the composer
   * bespoke is what made an earlier attempt look completely unchanged: on an
   * empty rail there are no rows, and everything visible was still the old
   * markup.
   */
  check('the header is SUI’s page header',
    d.getElementById('rv-chat-head').classList.contains('sui-page-header'));
  check('…with no tab strip, there being one channel',
    d.querySelectorAll('#rv-chat-head .sui-screen-nav-item').length === 0);
  check('the timeline is the shared scroll band',
    d.getElementById('rv-chat-body').classList.contains('chat-scroll'));

  /* The header IS the topic, and there is no separate name line.
   *
   * The name was "Planet 2-1" and the map beside this panel already says that
   * in its own banner — so the rail repeated it and spent a second line on the
   * topic underneath. One line, and it is the one that says something the map
   * does not.
   */
  const headText = () => (d.querySelector('.rv-chat-title') || {}).textContent || '';
  chat.roomTopic = 'Everything said about planet 2-1.';
  RV._renderChat();
  check('the header carries the topic',
    headText() === 'Everything said about planet 2-1.', headText());
  check('…and there is no separate topic line any more',
    d.getElementById('rv-chat-topic') === null);
  // Defaulted before the room exists: `matrix_object_room_create` sets exactly
  // this sentence, so showing it early is the same text one hop sooner.
  chat.roomTopic = '';
  RV._renderChat();
  check('…defaulting to the topic the room will be created with',
    headText() === 'Everything said about planet 2-1.', headText());
}

// ── A channel nobody has spoken in is still a channel ──────────────────────
//
// The state EVERY raid window opens in, and the one that was broken: with no
// room resolved the rail showed a header saying "Comms", no topic, no
// composer, and a bare line of hint text. There was no way to start a
// conversation about a planet — only to read one that already existed.
{
  const d = w.document;
  const chat = RV._chat;
  const R = w.StructsChatRow;

  chat.connected = true; chat.guildId = '0-5';
  chat.rows = [];
  chat.roomName = null;
  chat.roomTopic = '';
  // No room yet, but ours to make — what the lookup answers for a planet
  // whose owner's server we cannot resolve, which is most of the galaxy.
  chat.room = { connected: true, guild_id: '0-5', alias: '#planet-2-1:h',
                room_id: null, can_create: true, joined: false };
  RV._syncComposer();
  RV._renderChat();

  check('an empty channel still says what it is for',
    d.querySelector('.rv-chat-title').textContent === 'Everything said about planet 2-1.',
    d.querySelector('.rv-chat-title').textContent);
  check('…and a composer, so a conversation can be STARTED',
    !d.getElementById('rv-chat-compose').classList.contains('hidden')
      && !!d.getElementById('rv-chat-input'));

  // The empty state is Comms' own notice block, not a bare hint line.
  const notice = d.querySelector('#rv-chat-body .chat-notice');
  check('the empty state is the shared notice block', !!notice);
  check('…with a title and a sentence, as Comms draws it',
    !!notice && notice.querySelector('.chat-notice-title')
      && /Nothing has been said/.test(notice.textContent),
    notice && notice.textContent.trim());
  check('…and none of the old bespoke empty markup',
    d.querySelectorAll('#rv-chat-body .rv-log-empty').length === 0);

  // Signed out is a DIFFERENT answer from "nobody spoke", and must say so.
  chat.connected = false;
  RV._renderChat();
  check('not-connected says so, rather than reading as silence',
    /Not connected/.test(d.getElementById('rv-chat-body').textContent),
    d.getElementById('rv-chat-body').textContent.trim());

  // Both windows draw that block from one function.
  check('Comms and the rail share the notice builder',
    typeof R.notice === 'function'
      && R.notice('T', 'D').classList.contains('chat-notice'));
}

// ── Battle choreography parity with the game ───────────────────────────────
//
// planAttack is the pure mirror of StructListener.processAttack: the rules
// below are the ones the game applies, expressed as live-recorded shot
// details (grass_events, 2026-08/09) so a drift shows up as a failing
// fixture rather than as "the battle animations don't look right".
{
  const d = w.document;
  const S = {
    '5-a':  { id: '5-a',  type_name: 'Battleship', type_slug: 'battleship', category: 'fleet', ambit: 'space', online: true },
    '5-t':  { id: '5-t',  type_name: 'Starfighter', type_slug: 'starfighter', category: 'fleet', ambit: 'space', online: true },
    '5-js': { id: '5-js', type_name: 'Jamming Satellite', type_slug: 'jamming_satellite', category: 'planet', ambit: 'space', online: true },
    '5-pd': { id: '5-pd', type_name: 'Planetary Defense Cannon', type_slug: 'planetary_defense_cannon', category: 'planet', ambit: 'land', online: true },
    '5-c':  { id: '5-c',  type_name: 'Cruiser', type_slug: 'cruiser', category: 'fleet', ambit: 'water', online: true },
    '5-d':  { id: '5-d',  type_name: 'Destroyer', type_slug: 'destroyer', category: 'fleet', ambit: 'water', online: true },
  };
  const names = (evs) => evs.map((e) => e.structId + ':' + (e.names.join('+') || '-'));

  // Cruiser water→water primary is a rule in the game's factory; it was
  // missing here, so every such shot counted as unmatched.
  const cw = RV.resolveShotAnimation('Cruiser', 'water', 'water', 'primaryWeapon', 2, false, '');
  check('cruiser water→water resolves to angled-down missile',
    cw && cw.names[0] === 'IMPACT_ANGLED_DOWN_MISSILE', JSON.stringify(cw));

  // Interceptor network: recorded 2026-08-28 on 2-16116. `evaded` is FALSE;
  // the planetary flag carries it, and the art plays on the Jamming
  // Satellite, not the target — and the target shows NO impact.
  const lobin = RV.planAttack({
    attacker_id: '5-a', attacker_type: 'Battleship', attacker_ambit: 'space', weapon: 'secondaryWeapon',
    attacker_health_before: 3, attacker_health_after: 3,
    shots: [{ evaded: false, evadedCause: 'noUnitDefenses',
      evadedByPlanetaryDefenses: true, evadedByPlanetaryDefensesCause: 'lowOrbitBallisticInterceptorNetwork',
      blocked: false, targetStructId: '5-t', targetStructOperatingAmbit: 'space',
      targetHealthBefore: '3', targetHealthAfter: '3', targetDestroyed: false, targetCountered: false,
      eventAttackDefenderCounterDetail: [] }],
  }, S);
  check('interception plays the network art on the Jamming Satellite',
    names(lobin).includes('5-js:LOW_ORBIT_BALLISTIC_INTERCEPTOR_NETWORK'), names(lobin).join(' '));
  check('…and nothing on the intercepted target',
    !lobin.some((e) => e.structId === '5-t'), names(lobin).join(' '));
  check('the network art is treated as an evade (still stays visible)',
    RV.stillFlags(['LOW_ORBIT_BALLISTIC_INTERCEPTOR_NETWORK']).during === true);

  // A shot whose target health did not move shows no impact (game rule e).
  const absorbed = RV.planAttack({
    attacker_id: '5-a', attacker_type: 'Battleship', attacker_ambit: 'space', weapon: 'primaryWeapon',
    attacker_health_before: 3, attacker_health_after: 3,
    shots: [{ evaded: false, blocked: false, targetStructId: '5-t', targetStructOperatingAmbit: 'space',
      targetHealthBefore: '3', targetHealthAfter: '3', damageReductionCause: 'armour' }],
  }, S);
  check('an absorbed shot animates the attacker but not the target',
    names(absorbed).join(' ') === '5-a:ATTACK_PRIMARY_WEAPON', names(absorbed).join(' '));

  // Defender counter (recorded: Battleship 5-218611 secondary, 1 damage):
  // counter weapon first, then the attacker's impact, THEN the attacker fires.
  const countered = RV.planAttack({
    attacker_id: '5-t', attacker_type: 'Starfighter', attacker_ambit: 'space', weapon: 'primaryWeapon',
    attacker_health_before: 3, attacker_health_after: 2,
    shots: [{ evaded: false, blocked: false, targetStructId: '5-a', targetStructOperatingAmbit: 'space',
      targetHealthBefore: '6', targetHealthAfter: '4',
      eventAttackDefenderCounterDetail: [{ counterByStructId: '5-a', counterByStructType: 'Battleship',
        counterByStructOperatingAmbit: 'space', counterByStructWeaponSystem: 'secondaryWeapon',
        counterDamage: '1', counterDestroyedAttacker: false }] }],
  }, S);
  const cn = names(countered);
  check('a defender counter plays its weapon before the attacker fires',
    cn[0] === '5-a:ATTACK_SECONDARY_WEAPON' && cn.indexOf('5-t:ATTACK_PRIMARY_WEAPON') === 2, cn.join(' '));
  check('…and the attacker takes the counter as a horizontal missile impact',
    cn[1] === '5-t:IMPACT_HORIZONTAL_MISSILE+SHAKE_HORIZONTAL_DEFAULT_FIRST', cn[1]);
  check('the attacker health steps down once, to the counter result',
    countered.filter((e) => e.structId === '5-t' && e.healthAfter === 2).length === 1);
  check('the target still takes its own hit',
    cn.includes('5-a:IMPACT_HORIZONTAL_MISSILE+SHAKE_HORIZONTAL_DEFAULT_FIRST'), cn.join(' '));

  // A counter that KILLS the attacker suppresses its attack animation and
  // plays its destroy (game: defenderCounterDestroyedAttacker).
  const killed = RV.planAttack({
    attacker_id: '5-t', attacker_type: 'Starfighter', attacker_ambit: 'space', weapon: 'primaryWeapon',
    attacker_health_before: 1, attacker_health_after: 0,
    shots: [{ evaded: false, blocked: false, targetStructId: '5-a', targetStructOperatingAmbit: 'space',
      targetHealthBefore: '6', targetHealthAfter: '6',
      eventAttackDefenderCounterDetail: [{ counterByStructId: '5-a', counterByStructType: 'Battleship',
        counterByStructOperatingAmbit: 'space', counterByStructWeaponSystem: 'secondaryWeapon',
        counterDamage: '1', counterDestroyedAttacker: true }] }],
  }, S);
  const kn = names(killed);
  check('a lethal counter plays the attacker destroy and no attack',
    kn.includes('5-t:DESTROY_SPACE') && !kn.includes('5-t:ATTACK_PRIMARY_WEAPON'), kn.join(' '));
  check('…exactly once, even though the parent detail also says 0',
    killed.filter((e) => e.names[0] === 'DESTROY_SPACE').length === 1);

  // Target counter (recorded: targetCountered with 2 damage, primary).
  const tc = RV.planAttack({
    attacker_id: '5-d', attacker_type: 'Destroyer', attacker_ambit: 'water', weapon: 'primaryWeapon',
    attacker_health_before: 3, attacker_health_after: 1,
    shots: [{ evaded: false, blocked: false, targetStructId: '5-c', targetStructOperatingAmbit: 'water',
      targetHealthBefore: '3', targetHealthAfter: '1', targetDestroyed: false,
      targetCountered: true, targetCounterWeaponSystem: 'primaryWeapon', targetCounteredDamage: '2',
      targetCounterDestroyedAttacker: false }],
  }, S);
  const tn = names(tc);
  check('a surviving target fires back after taking the hit',
    tn.indexOf('5-c:ATTACK_PRIMARY_WEAPON') > tn.indexOf('5-c:IMPACT_ANGLED_DOWN_TORPEDO+SHAKE_ANGLED_DOWN_DEFAULT_FIRST'), tn.join(' '));
  check('…and its counter lands on the attacker as the cruiser rule says',
    tn.includes('5-d:IMPACT_ANGLED_DOWN_MISSILE+SHAKE_ANGLED_DOWN_DEFAULT_FIRST'), tn.join(' '));

  // v0.22 counter → rebound (structsd fixture
  // target_counter_triggers_lethal_attacker_explosion): the volley takes the
  // target 3→1, it counters, the attacker explodes, and the REBOUND kills the
  // target. Order: volley impact, counter, attacker destroy, rebound, destroy.
  const rebound = RV.planAttack({
    attacker_id: '5-d', attacker_type: 'Destroyer', attacker_ambit: 'water', weapon: 'primaryWeapon',
    attacker_health_before: 1, attacker_health_after: 0,
    shots: [{ evaded: false, blocked: false, targetStructId: '5-c', targetStructOperatingAmbit: 'water',
      damage: '2', targetHealthBefore: '3', targetHealthAfter: '0', targetDestroyed: true,
      targetCountered: true, targetCounterWeaponSystem: 'primaryWeapon', targetCounteredDamage: '1',
      targetCounterDestroyedAttacker: true }],
  }, S);
  const rn = names(rebound);
  const at = (n) => rn.indexOf(n);
  const tgtHits = rebound.filter((e) => e.structId === '5-c' && e.names[0] && e.names[0].indexOf('IMPACT') === 0);
  check('v0.22: the volley impact shows the post-volley health, not the final one',
    tgtHits.length === 2 && tgtHits[0].healthAfter === 1 && tgtHits[1].healthAfter === 0,
    JSON.stringify(rebound.map((e) => [e.structId, e.names[0], e.healthAfter])));
  check('…the destroyed target still fires its counter, after the volley',
    at('5-c:ATTACK_PRIMARY_WEAPON') > rn.findIndex((n) => n.indexOf('5-c:IMPACT') === 0), rn.join(' '));
  check('…the attacker explodes before the rebound lands',
    at('5-d:DESTROY_WATER') > at('5-c:ATTACK_PRIMARY_WEAPON')
      && at('5-d:DESTROY_WATER') < rn.lastIndexOf(rn.filter((n) => n.indexOf('5-c:IMPACT') === 0).pop()), rn.join(' '));
  check('…and the target is destroyed last, once',
    rn[rn.length - 1] === '5-c:DESTROY_WATER' && rn.filter((n) => n === '5-c:DESTROY_WATER').length === 1, rn.join(' '));

  // v0.22 fixture evading_target_dies_to_attacker_explosion: an EVADED volley
  // does no damage; only the rebound after the counter moves its health.
  const evadeRebound = RV.planAttack({
    attacker_id: '5-d', attacker_type: 'Destroyer', attacker_ambit: 'water', weapon: 'primaryWeapon',
    attacker_health_before: 1, attacker_health_after: 0,
    shots: [{ evaded: true, evadedCause: 'defensiveManeuver', blocked: false, targetStructId: '5-c',
      targetStructOperatingAmbit: 'water', damage: '0', targetHealthBefore: '1', targetHealthAfter: '0',
      targetDestroyed: true, targetCountered: true, targetCounterWeaponSystem: 'primaryWeapon',
      targetCounteredDamage: '1', targetCounterDestroyedAttacker: true }],
  }, S);
  const en = evadeRebound.map((e) => [e.structId, e.names[0] || '-', e.healthAfter]);
  const firstTgt = evadeRebound.find((e) => e.structId === '5-c');
  check('v0.22: an evaded volley keeps the target at full health until the rebound',
    firstTgt && firstTgt.healthAfter === 1, JSON.stringify(en));
  check('…then the rebound takes it to 0 and destroys it',
    evadeRebound[evadeRebound.length - 1].names[0] === 'DESTROY_WATER'
      && evadeRebound.some((e) => e.structId === '5-c' && e.healthAfter === 0 && e.names[0] && e.names[0].indexOf('IMPACT') === 0),
    JSON.stringify(en));

  // Planetary Defense Cannon: forwarded on the parent row by the Rust side.
  const pdc = RV.planAttack({
    attacker_id: '5-a', attacker_type: 'Battleship', attacker_ambit: 'space', weapon: 'primaryWeapon',
    attacker_health_before: 3, attacker_health_after: 1,
    pdc_damage_to_attacker: true, pdc_damage: 2, pdc_destroyed_attacker: false,
    shots: [{ evaded: false, blocked: false, targetStructId: '5-pd', targetStructOperatingAmbit: 'land',
      targetHealthBefore: '3', targetHealthAfter: '2' }],
  }, S);
  const pn = names(pdc);
  check('the planet cannon fires back after the volley',
    pn.slice(-2).join(' ') === '5-pd:ATTACK_PRIMARY_WEAPON 5-a:IMPACT_ANGLED_UP_CANNON+SHAKE_ANGLED_UP_DEFAULT_FIRST', pn.join(' '));

  // Reaction badges (ANIMATION.BADGES, webapp e5bc7511). The mark under a
  // struct says WHY it is firing or taking the hit, and the game draws a
  // DIFFERENT one for a target firing back than for a defender — or the
  // planet's cannon — firing back on its behalf. That distinction is what
  // that release added; before it, both wore the defender's mark.
  const badgeOf = (evs, id, name) =>
    (evs.find((e) => e.structId === id && e.names.join('+') === name) || {}).badge;
  check('a defender\'s counter wears the defender mark',
    badgeOf(countered, '5-a', 'ATTACK_SECONDARY_WEAPON') === 'icon-defender-counter',
    String(badgeOf(countered, '5-a', 'ATTACK_SECONDARY_WEAPON')));
  check('a target firing back wears its own counter-attack mark',
    badgeOf(tc, '5-c', 'ATTACK_PRIMARY_WEAPON') === 'icon-counter-attack',
    String(badgeOf(tc, '5-c', 'ATTACK_PRIMARY_WEAPON')));
  check('the planet\'s cannon counts as a defender',
    badgeOf(pdc, '5-pd', 'ATTACK_PRIMARY_WEAPON') === 'icon-defender-counter',
    String(badgeOf(pdc, '5-pd', 'ATTACK_PRIMARY_WEAPON')));
  check('…and an attacker\'s own volley is marked with nothing',
    !badgeOf(countered, '5-t', 'ATTACK_PRIMARY_WEAPON'));

  const blocked = RV.planAttack({
    attacker_id: '5-a', attacker_type: 'Battleship', attacker_ambit: 'space', weapon: 'primaryWeapon',
    attacker_health_before: 3, attacker_health_after: 3,
    shots: [{ evaded: false, blocked: true, blockedByStructId: '5-t', blockedByStructOperatingAmbit: 'space',
      blockerHealthAfter: '2', blockerDestroyed: false,
      targetStructId: '5-js', targetStructOperatingAmbit: 'space',
      targetHealthBefore: '3', targetHealthAfter: '3' }],
  }, S);
  const blockEv = blocked.find((e) => e.structId === '5-t');
  check('a block marks the BLOCKER, which is where the shot lands',
    !!blockEv && blockEv.badge === 'icon-defender-block', JSON.stringify(blockEv && blockEv.badge));
  check('…and the struct it protected is marked with nothing',
    !blocked.some((e) => e.structId === '5-js' && e.badge), names(blocked).join(' '));

  // A volley of several projectiles plays once, from its last row. Read off the
  // game's own captured fights, and compared with the game's own function.
  {
    const listener = readFileSync(resolve(repo, 'structs-webapp/src/js/grass_listeners/StructListener.js'), 'utf8');
    const body = /\n  getVolleyResults\(shotDetails\) \{\n([\s\S]*?)\n  \}\n/.exec(listener);
    check('the game still reduces a volley to one row before playing it', !!body && /of this\.getVolleyResults\(messageData\.detail\.eventAttackShotDetail\)/.test(listener));
    const theirs = new Function('shotDetails', body ? body[1] : 'return [];');
    const fights = (f) => JSON.parse(readFileSync(resolve(repo, 'structs-webapp/tools/proto', f), 'utf8')).fixtures;
    const runs = fights('combat-attack-run.json');
    const all = runs.map((f) => [f.name, f.detail]).concat(fights('combat-v022.json').map((f) => [f.name,
      JSON.parse(f.event.attributes.find((r) => r.key === 'eventAttackDetail').value)]));
    const differ = all.filter(([, x]) => { const s = x.eventAttackShotDetail, a = theirs(s), b = RV.volleyResults(s); return a.length !== b.length || a.some((r, i) => r !== b[i]); }).map(([n]) => n);
    check('our volleys are the game\'s, in every captured fight', all.length >= 16 && !differ.length, all.length + ' ' + differ.join(' '));
    // The captured fights never end a volley on a row with no outcome (every shot missed), so each condition is also
    // tried alone: a pair of rows for every mix of target, health, damage, evasion and counters.
    const mix = [];
    for (const tgt of ['5-1', '5-2']) for (const hp of ['3', '2']) for (const odd of [{}, { damage: '1' }, { evaded: true }, { evadedByPlanetaryDefenses: true }, { targetCountered: true }, { eventAttackDefenderCounterDetail: [{}] }]) {
      const row = (o) => ({ targetStructId: '5-1', targetHealthBefore: '3', damage: '0', evaded: false, evadedByPlanetaryDefenses: false, targetCountered: false, eventAttackDefenderCounterDetail: [], ...o });
      mix.push([row(odd), row({ targetStructId: tgt, targetHealthBefore: hp })]);
    }
    const off = mix.filter((p) => theirs(p).length !== RV.volleyResults(p).length);
    check('…and for each condition on its own', mix.length === 24 && mix.some((p) => theirs(p).length === 1) && !off.length, JSON.stringify(off[0]));
    for (const { name, detail } of runs) {
      const last = detail.eventAttackShotDetail.at(-1), atk = detail.attackerStructId, tgt = last.targetStructId;
      const guard = last.eventAttackDefenderCounterDetail[0], hurt = last.blocked ? last.blockedByStructId : tgt;
      const board = {
        [atk]: { id: atk, type_name: 'Starfighter', type_slug: 'starfighter', category: 'fleet', ambit: 'space' },
        [guard.counterByStructId]: { id: guard.counterByStructId, type_name: guard.counterByStructType, type_slug: 'frigate', category: 'fleet', ambit: guard.counterByStructOperatingAmbit },
        [tgt]: { id: tgt, type_name: last.targetStructType, type_slug: 'battleship', category: 'fleet', ambit: 'space' },
      };
      const plan = RV.planAttack({ attacker_id: atk, attacker_type: detail.attackerStructType, attacker_ambit: detail.attackerStructOperatingAmbit, weapon: detail.weaponSystem,
        attacker_health_before: Number(detail.attackerHealthBefore), attacker_health_after: Number(detail.attackerHealthAfter), shots: detail.eventAttackShotDetail }, board);
      const got = plan.map((e) => e.structId + ':' + e.names[0]);
      check(`${name}: the defender's counter, then one attack, its damage, and the target's counter`,
        got.length === 6 && got[0] === guard.counterByStructId + ':ATTACK_PRIMARY_WEAPON' && plan[1].structId === atk
        && got[2] === atk + ':ATTACK_SECONDARY_WEAPON' && got[3] === hurt + ':IMPACT_HORIZONTAL_GATLING'
        && got[4] === tgt + ':ATTACK_SECONDARY_WEAPON' && plan[5].structId === atk && plan[5].healthAfter === Number(detail.attackerHealthAfter), got.join(' '));
    }
  }

  // The art every badge names has to be in the synced icon set, or the mark
  // is a broken image at the moment the player most wants to read it.
  for (const icon of ['icon-counter-attack', 'icon-defender-counter', 'icon-defender-block']) {
    check(`${icon}.png ships with the app`,
      existsSync(resolve(repo, 'frontend', 'img', 'sui', 'icon', `${icon}.png`)));
  }

  // Layer mirroring: the game flips impact_* and destroy_* only.
  check('impact and destroy layers mirror, shakes and evades do not',
    RV.flipsLayer('IMPACT_HORIZONTAL_CANNON') && RV.flipsLayer('DESTROY_WATER')
      && !RV.flipsLayer('SHAKE_HORIZONTAL_DEFAULT_FIRST') && !RV.flipsLayer('DEFENSIVE_MANEUVER')
      && !RV.flipsLayer('ATTACK_PRIMARY_WEAPON'));
  check('the mirror class is styled',
    [...d.styleSheets].some((sh) => { try { return [...sh.cssRules].some((r) => r.selectorText && r.selectorText.includes('.rv-flip-layer') && /scaleX\(-1\)/.test(r.style.transform)); } catch { return false; } }));

  // Evade art covers exactly the three defences the game draws.
  check('every evade cause the game animates has art here',
    ['defensiveManeuver', 'signalJamming', 'lowOrbitBallisticInterceptorNetwork'].every((k) => RV.EVADE_ART[k]));
}


/* ── The log as a card of its own (`?only=log`) ─────────────────────────────
 *
 * The Terminal's Battle log card is this page with the map hidden. It arrived
 * wearing the map's furniture: its own "Battle log" title under a card header
 * that already said Battle log, a `show`/`hide` that folds away the whole
 * card, and `fit all`, which zooms a board this document is not rendering.
 * It also shipped COLLAPSED and capped at 45% height, so the card was a black
 * box with a link to open it — and that link is one of the ones now hidden.
 */
{
  const file = resolve(repo, 'frontend', '_harness_raid.html');
  const d2 = await JSDOM.fromFile(file, {
    url: pathToFileURL(file).href + '?planet=2-15361&embed=1&only=log&card=log-1',
    runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true,
    beforeParse(window) {
      window.HTMLCanvasElement.prototype.getContext = () => ({
        fillStyle: null, fillRect() {}, drawImage() {}, getImageData: () => ({ data: [] }),
        clearRect() {}, canvas: { width: 0, height: 0 },
      });
    },
  });
  const w2 = d2.window, doc = w2.document;
  await until(() => doc.querySelectorAll('#rv-log-body .rv-log-row').length > 0);
  check('the log card marks itself, and opens: a panel that IS the card is never collapsed',
    doc.documentElement.getAttribute('data-only') === 'log'
      && !doc.getElementById('rv-log').classList.contains('rv-collapsed')
      && doc.querySelectorAll('#rv-log-body .rv-log-row').length > 0);
  const gone = (el) => el !== null && hidesElement(el);
  check('…and drops the map\'s furniture: its own title, show/hide, and the board zoom',
    gone(doc.getElementById('rv-log-title'))
      && gone(doc.querySelector('#rv-log-head > i.icon-list'))
      && [...doc.querySelectorAll('#rv-log-head .rv-log-toggle')].length === 2
      && [...doc.querySelectorAll('#rv-log-head .rv-log-toggle')].every(gone));
  check('…keeping what is about the LOG: the category chips',
    doc.querySelectorAll('#rv-log-filters .rv-log-chip').length >= 2
      && !hidesElement(doc.getElementById('rv-log-filters')));
  check('…and the 45% cap that kept the log off the board is lifted, so it fills the card',
    /html\[data-only="log"\] #rv-log \{[^}]*max-height: none/.test(readFileSync(resolve(repo, 'frontend', 'raidview.html'), 'utf8')));
}

/* ── Framed with its corner HUD off (`embed=1&hud=0`) ──────────────────────
 * The page that frames this one carries the planet's readings itself, so the
 * frame gives up its corner status bars and the where-chip and keeps the
 * board, both action bars and tile selection. What is selected is told to
 * the page that frames it, as an id and nothing else.
 */
{
  const file = resolve(repo, 'frontend', '_harness_raid.html');
  const told = [];
  const d3 = await JSDOM.fromFile(file, {
    url: pathToFileURL(file).href + '?planet=2-15361&embed=1&hud=0&label=board:console-map1',
    runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true,
    beforeParse(window) {
      window.HTMLCanvasElement.prototype.getContext = () => ({
        fillStyle: null, fillRect() {}, drawImage() {}, getImageData: () => ({ data: [] }),
        clearRect() {}, canvas: { width: 0, height: 0 },
      });
      window.parent = { postMessage(m, origin) { told.push({ m, origin }); } };
    },
  });
  const w3 = d3.window, doc = w3.document;
  await until(() => w3.RaidView && w3.RaidView._state.snapshot && doc.querySelectorAll('#rv-map .rv-row').length > 0);
  const gone = (el) => el !== null && hidesElement(el);
  check('the Map room\'s frame marks itself and stands its corner HUD down',
    doc.documentElement.getAttribute('data-hud') === 'off' && doc.documentElement.hasAttribute('data-embed')
      && gone(doc.getElementById('rv-hud-tl')) && gone(doc.getElementById('rv-hud-tr'))
      && gone(doc.getElementById('rv-log')) && gone(doc.getElementById('rv-chat')));
  check('…keeping the board and both action bars',
    !hidesElement(doc.getElementById('rv-stage')) && !hidesElement(doc.getElementById('rv-hud-bl'))
      && !doc.getElementById('rv-hud-br').matches('html[data-hud="off"] #rv-hud-tl, html[data-hud="off"] #rv-hud-tr')
      && !hidesElement(doc.getElementById('rv-foot')) && !hidesElement(doc.getElementById('rv-note')));
  const first = w3.RaidView._state.snapshot.structs[0].id;
  w3.RaidView.selectStruct(first);
  check('a selection is told to the page that frames the map, once, as an id',
    told.length === 1 && told[0].m.type === 'rv-select' && told[0].m.struct === first && told[0].m.tile === null, JSON.stringify(told));
  w3.RaidView._state.selectedId = first; w3.RaidView.showStruct(first);
  check('…and re-applying the same selection is not told again', told.length === 1);
  w3.RaidView.selectStruct(first);
  check('…and clearing it is', told.length === 2 && told[1].m.struct === null);
  // The simulator window's panel names what its selected struct has armed.
  const armer = w3.RaidView._state.snapshot.structs[0];
  const pend = { struct: armer, action: 'attack', weapon: 'primary', kind: 'enemy', prompt: 'Select Target' };
  w3.RaidView._arm(pend);
  const armed = told.filter((t) => t.m.type === 'rv-armed');
  check('an action armed and waiting on a target is told too: the struct, the action, the weapon — names only',
    armed.length === 1 && armed[0].m.struct === armer.id && armed[0].m.action === 'attack' && armed[0].m.weapon === 'primary'
      && Object.keys(armed[0].m).sort().join() === 'action,struct,type,weapon', JSON.stringify(armed));
  w3.RaidView._arm(pend);
  check('…and so is standing it down', told.filter((t) => t.m.type === 'rv-armed').length === 2 && told.filter((t) => t.m.type === 'rv-armed')[1].m.struct === null);
  {
    // The simulator window (sim=1 with hud=0) keeps each bottom bar's action
    // chunk only; a planet's map framed by the Map room keeps its bars whole.
    const html = readFileSync(resolve(repo, 'frontend', 'raidview.html'), 'utf8');
    const rule = /((?:html\[data-hud="off"\]\[data-sim\][^{]*?)+)\{ display: none; \}/.exec(html.slice(html.indexOf('The simulator window (`sim=1` with `hud=0`)')));
    const sels = rule ? rule[1].split(',').map((x) => x.trim()).filter(Boolean) : [];
    check('the simulator\'s frame alone drops the portrait and charge from the bottom bars: every selector is scoped to sim with the HUD off',
      sels.length === 6 && sels.every((x) => x.startsWith('html[data-hud="off"][data-sim] ')) && sels.some((x) => /#rv-def-chunk/.test(x)) && sels.some((x) => /#rv-atk-chunk/.test(x))
        && !hidesElement(doc.getElementById('rv-hud-bl')), JSON.stringify(sels));
  }
  w3.close();
}
/* ── Framed by the map window (`embed=1&hud=0&win=1`) ──────────────────────
 * The window (console/map-window.js) is this board edge to edge with the
 * game's HUD drawn over it. Here that means: no gutter and no bar under the
 * board, two fixed zoom steps the window chooses, a camera it can point, the
 * Action Bars and brackets themed by relation, and the window told where the
 * board stands, what the map has to say and when Escape is its to take.
 */
{
  const file = resolve(repo, 'frontend', '_harness_raid.html');
  const told = [];
  const d5 = await JSDOM.fromFile(file, {
    url: pathToFileURL(file).href + '?planet=2-15361&embed=1&hud=0&win=1&label=raid-2-15361',
    runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true,
    beforeParse(window) {
      window.HTMLCanvasElement.prototype.getContext = () => ({
        fillStyle: null, fillRect() {}, drawImage() {}, getImageData: () => ({ data: [] }),
        clearRect() {}, canvas: { width: 0, height: 0 },
      });
      window.parent = { postMessage(m) { told.push(m); } };
    },
  });
  const w5 = d5.window, doc = w5.document, R5 = () => w5.RaidView;
  await until(() => w5.RaidView && w5.RaidView._state.snapshot && doc.querySelectorAll('#rv-map .rv-row').length > 0);
  const gone = (el) => el !== null && hidesElement(el);
  const of = (type) => told.filter((m) => m.type === type);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const structs = R5()._state.snapshot.structs;
  check('the map window\'s frame marks itself: no bar under the board, no band labels, no corner HUD',
    doc.documentElement.hasAttribute('data-win') && gone(doc.getElementById('rv-foot')) && gone(doc.querySelector('#rv-map .rv-band'))
      && gone(doc.getElementById('rv-hud-tl')) && gone(doc.getElementById('rv-hud-tr')) && gone(doc.getElementById('rv-log')));
  check('…keeping the board and both Action Bars',
    !hidesElement(doc.getElementById('rv-stage')) && !hidesElement(doc.getElementById('rv-hud-bl')) && !hidesElement(doc.getElementById('rv-scroll')));
  check('…and the map comes before its Action Bars in the page (the order focus moves in)',
    (doc.getElementById('rv-scroll').compareDocumentPosition(doc.getElementById('rv-hud')) & 4) === 4);
  // The Unit Tile HUD is the game's own, by its own class names.
  const s0 = structs.find((s) => !s.destroyed && s.max_health > 0);
  const tile = doc.getElementById(R5().domId('slot', s0.id));
  check('a unit tile carries the game\'s bars: .map-struct-hud-status-bars > .struct-health-bar, one segment a point, the filled ones .mod-filled',
    !!tile.querySelector('.map-struct-hud-status-bars > .struct-health-bar')
      && tile.querySelectorAll('.struct-health-bar-segment').length === s0.max_health
      && tile.querySelectorAll('.struct-health-bar-segment.mod-filled').length === (s0.health == null ? s0.max_health : s0.health)
      && !!tile.querySelector('.map-struct-hud-status-indicators'));
  check('…and no number chip, caption or id on any tile',
    !doc.querySelector('#rv-map .chip, #rv-map .rv-ord, #rv-map .rv-chip, #rv-map .rv-caption')
      && [...doc.querySelectorAll('#rv-map .rv-struct-wrap')].every((n) => n.textContent.trim() === ''));
  check('every struct keeps its accessible name: type, owner, ambit, health n of m',
    [...doc.querySelectorAll('#rv-map .rv-struct-wrap[role=gridcell]')].length > 0
      && [...doc.querySelectorAll('#rv-map .rv-struct-wrap[role=gridcell]')].every((n) => /HP \d+ of \d+|destroyed/.test(n.getAttribute('aria-label') || '')),
    [...doc.querySelectorAll('#rv-map .rv-struct-wrap')].map((n) => n.getAttribute('aria-label')).join(' | '));
  check('each row names the tile that continues it beside the board', [...doc.querySelectorAll('#rv-map .rv-row')].every((r) => /url\(/.test(r.style.getPropertyValue('--rv-bleed'))));
  // The backdrop beside a narrower board: the board's own art, from the row's own metrics.
  {
    const rows = [...doc.querySelectorAll('#rv-map .rv-row')], bg = (n) => n.style.backgroundImage.replace(/\s+/g, '');
    check('in the window no column is an edge tile: every cell and strip tile is the art that repeats',
      [...doc.querySelectorAll('#rv-map .rv-cell, #rv-map .rv-strip .rv-tile')].every((n) => /-middle\.png/.test(bg(n)) && !/-(left|right)\.png/.test(bg(n))));
    R5()._layBackdrop(300);
    check('the backdrop is laid inside each row: two runs of whole tiles, enough to cover the room, cut to it',
      rows.every((r) => { const b = [...r.querySelectorAll(':scope > .rv-bleed')]; return b.length === 2 && b[0].classList.contains('rv-bleed-l') && b[1].classList.contains('rv-bleed-r')
        && b.every((x) => x.children.length === 3 && x.style.width === '300px' && x.getAttribute('aria-hidden') === 'true'); }) && doc.getElementById('rv-map').getAttribute('data-bleed') === '3');
    check('…each tile shows what its own row shows: a band row\'s tile is a cell\'s picture and ground, a seam row\'s the same stacked layers',
      rows.every((r) => { const t = [...r.querySelectorAll('.rv-bleed-tile')], cellN = r.querySelector(':scope > .rv-cell');
        if (cellN) return t.every((x) => bg(x) === bg(cellN) && x.style.backgroundColor === cellN.style.backgroundColor);
        const layers = [...r.querySelectorAll(':scope > .rv-strip')].map((st) => bg(st.firstElementChild)).reverse().join(',');
        return t.every((x) => bg(x) === layers); }),
      rows.map((r) => bg(r.querySelector('.rv-bleed-tile'))).slice(0, 3).join(' | '));
    check('…with no size or offset of its own: the tile is a cell\'s box (the stylesheet gives both the same width, height and background rules)',
      [...doc.querySelectorAll('#rv-map .rv-bleed, #rv-map .rv-bleed-tile')].every((n) => !n.style.height && !n.style.top && !n.style.backgroundSize && !n.style.transform));
    R5()._layBackdrop(100);
    check('…a narrower margin needs fewer tiles', rows.every((r) => r.querySelectorAll(':scope > .rv-bleed-l > .rv-bleed-tile').length === 1 && r.querySelector('.rv-bleed-r').style.width === '100px'));
    R5()._layBackdrop(0);
    check('…and a board as wide as the window has none', !doc.querySelector('#rv-map .rv-bleed') && doc.getElementById('rv-map').getAttribute('data-bleed') === '0');
  }

  // Zoom: two steps, told back to the window with where the bands stand.
  R5().setZoomStep(1); await wait(80);
  R5().setZoomStep(0.5); await wait(80);
  R5().setZoomStep(3); await wait(80);
  check('the window\'s two zoom steps are told back with where each band stands; anything else is half size',
    of('rv-view').map((m) => m.zoom).join() === '1,0.5' && of('rv-view').every((m) => m.bands && typeof m.height === 'number'), JSON.stringify(of('rv-view')));
  check('the page offers no zoom control of its own in the window', gone(doc.getElementById('rv-fit-toggle')) || gone(doc.getElementById('rv-log')));

  // The Action Bar: collapsed to the Player Chunk until something is selected.
  const chunk = doc.getElementById('rv-def-chunk'), head = () => chunk.querySelector('.sui-screen-info');
  check('with nothing selected the Action Bar is the Player Chunk alone: portrait and battery', chunk.classList.contains('hidden') && doc.getElementById('rv-def-connector').classList.contains('hidden')
    && !!doc.querySelector('#rv-hud-bl .sui-screen-portrait') && doc.querySelectorAll('#rv-def-battery .sui-battery-chunk').length === 5);
  const mine = structs.find((s) => s.side !== 'attacker' && !s.destroyed && s.built !== false);
  R5().selectStruct(mine.id);
  const st5 = R5()._state.structTypes[String(mine.type_id)] || {};
  check('a selected struct opens the Action Chunk; its header is the class abbreviation and nothing else',
    !chunk.classList.contains('hidden') && head().textContent === (st5.class_abbreviation || mine.type_name) && !/\d|ONLINE|OFFLINE|HP/.test(head().textContent), head() && head().textContent);
  check('…with the game\'s properties screen', !!chunk.querySelector('.sui-action-bar-bottom-row .sui-screen-properties'));
  check('…and the bracket is the game\'s focus tile, friendly by default on the owner\'s side',
    !!doc.querySelector('#rv-map .rv-focus-ring.map-tile-selection-tile.focus-friendly'));
  // Themes follow the relation; the seats do not move.
  R5().setSides({ def: 'enemy', atk: 'player' });
  const left = doc.querySelector('#rv-hud-bl > .sui-panel'), right = doc.querySelector('#rv-hud-br > .sui-panel');
  check('the window themes each bar by relation: a hostile owner\'s bar turns to the enemy theme where it stands',
    left.classList.contains('sui-theme-enemy') && !left.classList.contains('sui-theme-player') && right.classList.contains('sui-theme-player') && !right.classList.contains('sui-theme-enemy'));
  check('…and so does the bracket on that side', !!doc.querySelector('#rv-map .rv-focus-ring.focus-enemy') && !doc.querySelector('#rv-map .rv-focus-ring.focus-friendly'));
  check('…the board is not mirrored: the owner\'s structs stay on the left', doc.getElementById('rv-hud-bl').contains(chunk) && !chunk.classList.contains('hidden'));
  R5().setSides({ def: 'player', atk: 'enemy' });
  // The seats: the owner is always in a Player Chunk. Board sides while a fleet is here; on someone else's quiet
  // planet the viewer bottom left and the owner, with their Action Chunk, bottom right.
  {
    const S5 = R5()._state, snap5 = S5.snapshot, keep = { fleet: snap5.raiding_fleet, live: S5.raidingFleet, controlled: S5.controlled };
    const lp = doc.getElementById('rv-def-portrait'), rp = doc.getElementById('rv-atk-portrait');
    const says = { owner: 'Owner: Kestrel of TW. Opens the dossier', raider: 'Raider: Vanta of OH. Opens the dossier', viewer: 'You: Meridian of OH. Opens the dossier' };
    const viewer = { id: '1-999999', name: 'Meridian', pfp: null };
    S5.controlled = {};
    R5().clearSelection();
    snap5.raiding_fleet = '9-88';
    R5().setSides({ def: 'enemy', atk: 'player', viewer, says });
    check('a fleet at the planet keeps the board\'s own seats: owner left, raider right, each portrait named',
      doc.documentElement.getAttribute('data-seats') !== 'away' && lp.getAttribute('aria-label') === says.owner && lp.getAttribute('data-player') === snap5.owner
        && rp.getAttribute('aria-label') === says.raider && rp.getAttribute('data-seat') === 'raider' && !doc.getElementById('rv-hud-br').classList.contains('hidden') && left.classList.contains('sui-theme-enemy') && doc.getElementById('rv-hud-bl').contains(chunk));
    snap5.raiding_fleet = null; S5.raidingFleet = null;
    R5().setSides({ def: 'enemy', atk: 'player', viewer, says });
    check('on someone else\'s quiet planet the viewer takes bottom left and the OWNER bottom right, shown with nothing selected',
      doc.documentElement.getAttribute('data-seats') === 'away' && !doc.getElementById('rv-hud-br').classList.contains('hidden')
        && lp.getAttribute('data-seat') === 'viewer' && lp.getAttribute('data-player') === '1-999999' && lp.getAttribute('aria-label') === says.viewer
        && rp.getAttribute('data-seat') === 'owner' && rp.getAttribute('data-player') === snap5.owner && rp.getAttribute('aria-label') === says.owner,
      doc.documentElement.getAttribute('data-seats') + ' ' + lp.getAttribute('aria-label') + ' | ' + rp.getAttribute('aria-label'));
    check('…the viewer\'s bar is the player theme, the owner\'s the theme of what they are to the viewer',
      left.classList.contains('sui-theme-player') && !left.classList.contains('sui-theme-enemy') && right.classList.contains('sui-theme-enemy') && !right.classList.contains('sui-theme-player'));
    check('…both collapsed to portrait and battery', chunk.classList.contains('hidden') && doc.getElementById('rv-atk-chunk').classList.contains('hidden')
      && doc.querySelectorAll('#rv-atk-battery .sui-battery-chunk').length === 5 && !!doc.querySelector('#rv-hud-br .sui-screen-portrait'));
    R5().selectStruct(mine.id);
    const kids = [...right.children].map((n) => n.id || n.className);
    check('…and the owner\'s Action Chunk opens beside the owner, mirrored: chunk, connector, Player Chunk',
      doc.getElementById('rv-hud-br').contains(chunk) && !chunk.classList.contains('hidden') && kids.indexOf('rv-def-chunk') < kids.indexOf('rv-def-connector')
        && kids.indexOf('rv-def-connector') < kids.indexOf('sui-panel-chunk') && !doc.getElementById('rv-hud-bl').contains(chunk), kids.join(','));
    R5().clearSelection();
    const before = of('rv-dossier').length;
    rp.click(); lp.click();
    check('a portrait opens its player\'s dossier: the window is told which player', of('rv-dossier').length === before + 2 && of('rv-dossier').at(-2).player === snap5.owner && of('rv-dossier').at(-1).player === '1-999999');
    R5().setSides({ def: 'player', atk: 'enemy', viewer: null, says: { owner: 'Owner: Meridian of OH. Opens the dossier' } });
    check('on the viewer\'s own planet the owner keeps bottom left and the bars are the board\'s again',
      doc.documentElement.getAttribute('data-seats') === 'board' && lp.getAttribute('data-seat') === 'owner' && lp.getAttribute('data-player') === snap5.owner
        && doc.getElementById('rv-hud-bl').contains(chunk) && doc.getElementById('rv-hud-br').contains(doc.getElementById('rv-atk-chunk'))
        && [...left.children].map((n) => n.id || n.className).join() === 'sui-panel-edge-left,sui-panel-chunk,rv-def-connector,rv-def-chunk,sui-panel-edge-right'
        && [...right.children].map((n) => n.id || n.className).join() === 'sui-panel-edge-left,rv-atk-chunk,rv-atk-connector,sui-panel-chunk,sui-panel-edge-right'
        && doc.getElementById('rv-hud-br').classList.contains('hidden'));
    // Raiding: your own bar is teal on the raider's side, and so is what opens from it (the game's cheatsheets
    // take the theme of the bar around them, webapp 2906e95b).
    {
      const raider = snap5.raider_id;
      snap5.raiding_fleet = '9-88'; snap5.raider_id = '1-999999';
      S5.controlled = { [snap5.owner]: true, '1-999999': true };
      const open = async (key) => {
        R5().clearSelection(); // a click on the selected tile would deselect it
        R5()._tileAnchors()[key].dispatchEvent(new w5.MouseEvent('click', { bubbles: true }));
        const door = doc.querySelector('#rv-hud a[data-action="deploy_menu"]');
        if (!door) return 'no door on ' + key;
        const bar = door.closest('.sui-panel'), hold = door.getAttribute('data-sui-theme');
        door.click();
        const pop = doc.getElementById('rv-picker');
        const themes = [bar, pop].map((n) => (/sui-theme-(\w+)/.exec((n && n.className) || '') || [])[1]);
        doc.dispatchEvent(new w5.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await wait(20); // the type list arrives after the frame
        return [themes[0], hold, themes[1]].join();
      };
      const free = (re) => Object.keys(R5()._tileAnchors()).find((k) => re.test(k) && !R5()._tileAnchors()[k].querySelector('.rv-struct, [data-struct]'));
      const theirs = free(/^fleet\|attacker/), owners = free(/^plan\|/);
      R5().setSides({ def: 'enemy', atk: 'player' });
      let got = await open(theirs);
      check('raiding: the bar, its cheatsheet and the Deploy popover are all yours on the raider\'s side', got === 'player,player,player', got);
      got = await open(owners);
      check('…and all the enemy\'s on the owner\'s', got === 'enemy,enemy,enemy', got);
      R5().setSides({ def: 'player', atk: 'enemy' });
      got = await open(owners) + ' ' + await open(theirs);
      check('…and the other way round on your own planet', got === 'player,player,player enemy,enemy,enemy', got);
      snap5.raider_id = raider;
    }
    snap5.raiding_fleet = keep.fleet; S5.raidingFleet = keep.live; S5.controlled = keep.controlled;
    R5().setSides({ def: 'player', atk: 'enemy' });
    R5().selectStruct(mine.id);
  }

  // Targeting: the header asks, what cannot be reached is dimmed.
  const other = structs.find((s) => s.id !== mine.id && !s.destroyed);
  R5()._arm({ struct: mine, action: 'attack', weapon: 'primary', kind: 'enemy', prompt: 'Select Target' });
  check('while a target is being picked the header turns over to the prompt', head().textContent === 'Select Target' && head().classList.contains('sui-mod-inverted'));
  check('…and every struct the act cannot reach is dimmed, by the game\'s class beside ours',
    doc.querySelectorAll('#rv-map .mod-invalid-selection').length > 0
      && [...doc.querySelectorAll('#rv-map .rv-invalid-target')].every((n) => n.classList.contains('mod-invalid-selection')) && !!other);
  // Escape: the map's own business first.
  doc.dispatchEvent(new w5.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  check('Escape first stands the armed act down, without telling the window', R5()._state.pending === null && of('rv-esc').length === 0 && !doc.querySelector('#rv-map .mod-invalid-selection'));
  doc.dispatchEvent(new w5.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  check('…then, with nothing of the map\'s own to shut, it is the window\'s to take', of('rv-esc').length === 1 && R5()._state.selectedId === mine.id);
  R5().clearSelection();
  check('the window clears the selection: the bar collapses again and the window is told', R5()._state.selectedId == null && chunk.classList.contains('hidden') && of('rv-select').at(-1).struct === null);
  // What the map has to say goes to the window's ticker, not to a bar under the board.
  const before = of('rv-note').length;
  R5().selectStruct(mine.id); R5().showStruct('5-999999');
  check('a line the map has to say is told to the window for its ticker', of('rv-note').length === before + 1 && /no longer on this map/.test(of('rv-note').at(-1).text)
    && doc.getElementById('rv-note').textContent === '', JSON.stringify(of('rv-note')));
  R5().setInsets(160, 200);
  check('the HUD\'s insets are taken without a layout to measure', true);
  w5.close();
}
{
  const file = resolve(repo, 'frontend', '_harness_raid.html');
  const told = [];
  const d4 = await JSDOM.fromFile(file, {
    url: pathToFileURL(file).href + '?planet=2-15361&hud=0',
    runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true,
    beforeParse(window) {
      window.HTMLCanvasElement.prototype.getContext = () => ({
        fillStyle: null, fillRect() {}, drawImage() {}, getImageData: () => ({ data: [] }),
        clearRect() {}, canvas: { width: 0, height: 0 },
      });
      window.parent = { postMessage(m) { told.push(m); } };
    },
  });
  const w4 = d4.window;
  await until(() => w4.RaidView && w4.RaidView._state.snapshot && w4.document.querySelectorAll('#rv-map .rv-row').length > 0);
  w4.RaidView.selectStruct(w4.RaidView._state.snapshot.structs[0].id);
  check('the Map Viewer window itself keeps its HUD and tells no one (`hud=0` needs `embed=1`)',
    !w4.document.documentElement.hasAttribute('data-hud') && !hidesElement(w4.document.getElementById('rv-hud-tl')) && told.length === 0);
  w4.close();
}

// ── The action bar acts for players this install controls ─────────────────
//
// Lottie is replaced with a stub for this block so every animation the bar
// triggers completes on demand (`flush()`), not on a file the harness cannot
// load — the sequencing (lock → confirm → release, depart → re-seat →
// arrive) is what is under test, and it must not wait 4 s per bundle.
{
  const d = w.document;
  const calls = () => (w.__HARNESS_CALLS__ || []).filter((c) => c.cmd === 'mcp_struct_act');
  const realLottie = w.lottie;
  const anims = [];
  w.lottie = { loadAnimation(p) {
    const h = {};
    const a = { isLoaded: true, addEventListener(n, f) { (h[n] = h[n] || []).push(f); }, destroy() { a.destroyed = true; }, stop() {}, goToAndPlay() {}, play() {} };
    if (p.container && p.container.appendChild) { const m = d.createElement('svg'); m.className = 'stub-lottie'; p.container.appendChild(m); }
    anims.push({ a, h, p });
    return a;
  } };
  const flush = () => { anims.splice(0).forEach(({ h }) => { (h.DOMLoaded || []).forEach((f) => f()); (h.complete || []).forEach((f) => f()); }); };
  /* Build just one mount's loop, leaving the rest of the queue alone. The
   * newest, since a mount collects one entry per start/stop cycle and only the
   * last is the struct's current loop. */
  const draw = (container) => {
    const e = anims.filter((x) => x.p.container === container).pop();
    if (e) (e.h.DOMLoaded || []).forEach((f) => f());
  };

  await until(() => S.controlled && S.controlled['1-9']);
  check('the view learns who this install can sign for', S.controlled['1-9'] === true && !S.controlled['1-194']);
  RV.cancelPending();
  const sel = (id) => { if (S.selectedId !== id) RV.selectStruct(id); };
  const chunk = d.getElementById('rv-def-chunk');
  // The charge an action spends locally stays spent until a snapshot brings
  // the chain's figure; between sub-tests this stands in for that snapshot.
  const fresh = () => { S.chargeOverride = {}; RV._refreshBar(); };

  console.log('\n— reach, charge, the lock');
  check('ambit masks decode the chain\'s bits, `local` included',
    RV.ambitsOfMask(30).join() === 'water,land,air,space' && RV.ambitsOfMask(32).join() === 'local' && RV.ambitsOfMask(0).length === 0);
  check('`local` reaches the attacker\'s own ambit and nothing else',
    RV.ambitsContain(['local'], 'space', 'space') && !RV.ambitsContain(['local'], 'air', 'space') && RV.ambitsContain(['air', 'space'], 'AIR', 'land'));
  check('charge is compared by LEVEL, as ChargeCalculator does',
    RV.chargeSufficient(5, 3) && !RV.chargeSufficient(2, 3) && !RV.chargeSufficient(0, 1) && RV.chargeSufficient(100, 8) && RV.chargeLevelOf(4) === 4);

  sel('5-1'); // our Tank, online, owner 1-9 (charge 5)
  check('the selected action bar identifies its signing player', chunk.querySelector('.rv-action-identity strong')?.textContent === '1-9'
    && chunk.querySelector('.rv-action-name')?.textContent === 'Harness'
    && chunk.querySelector('.rv-action-identity')?.textContent.endsWith('Primary'));
  const fire = chunk.querySelector('a.sui-panel-btn[data-action="attack:primary"]');
  check('an owned, online, charged struct gets a LIVE weapon button in the game\'s default style', !!fire && fire.classList.contains('sui-mod-default') && !fire.classList.contains('sui-mod-disabled'));
  const sw = chunk.querySelector('a.rv-switch[data-action="deactivate"] img');
  check('…and its power switch is a control showing the ON art', !!sw && sw.getAttribute('data-state') === 'on' && /panel-switch-on/.test(sw.src));
  fire.click();
  const head = chunk.querySelector('.sui-screen-info');
  check('pressing a weapon arms target selection: the header becomes the INVERTED prompt and the button goes active-offense',
    S.pending && S.pending.action === 'attack' && /Select Target/.test(head.textContent) && head.classList.contains('sui-mod-inverted')
      && !!chunk.querySelector('a.sui-panel-btn[data-action="attack:primary"].sui-mod-active-offense'));
  const cmd = d.querySelector('[id$="slot-5-20"]'), raiderTank = d.querySelector('[id$="slot-5-21"]');
  check('only the enemy in the weapon\'s reach is a target: the land raider, not the command ship in space',
    raiderTank && raiderTank.classList.contains('rv-can-target') && cmd && cmd.classList.contains('rv-invalid-target') && !cmd.classList.contains('rv-can-target'));
  check('…our own structs are dimmed as invalid too, the acting struct left alone',
    d.querySelector('[id$="slot-5-2"]').classList.contains('rv-invalid-target') && !d.querySelector('[id$="slot-5-1"]').classList.contains('rv-invalid-target')
      && d.querySelectorAll('.rv-can-target').length === 1);
  // A hidden struct is reachable only from its own ambit (AttackTargetUtil.isConcealedFrom).
  S.structsById['5-21'].hidden = true; S.structsById['5-21'].ambit = 'space';
  check('a struct in stealth outside the attacker\'s ambit is concealed', !RV._validTarget(S.structsById['5-21']));
  S.structsById['5-21'].ambit = 'land';
  check('…and reachable again from within it', RV._validTarget(S.structsById['5-21']));
  S.structsById['5-21'].hidden = false;
  // Webapp 29fe0918: an invalid click is a no-op, not a cancel. It used to
  // call the action off AND open the clicked struct's readout, which testers
  // read as the action having gone through; now the same unit stays armed and
  // the shot is called off from the action bar (or Escape) instead.
  const selectedBefore = S.selectedId;
  check('clicking an invalid target does nothing — the action stays armed on the same struct',
    (RV._anchors()[RV.anchorKeyFor(S.structsById['5-20'])].dispatchEvent(new w.MouseEvent('click', { bubbles: true })),
      !!S.pending && S.pending.struct.id === '5-1' && S.pending.action === 'attack' && calls().length === 0 && S.selectedId === selectedBefore));
  RV._anchors()[RV.anchorKeyFor(S.structsById['5-21'])].dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await until(() => calls().length >= 1);
  const shot = calls()[0].args;
  check('clicking the target fires the attack AS the owner, with the game\'s own message arguments', shot.player === '1-9' && shot.action === 'attack' && shot.args.attacker_id === '5-1' && shot.args.target_id === '5-21' && shot.args.weapon === 'primary');
  check('…and target selection ends', !S.pending && d.querySelectorAll('.rv-can-target, .rv-invalid-target').length === 0);
  check('the bar LOCKS while the action is on its way: "Executing" and no buttons (the game\'s ActionBarLock)',
    RV._isLocked('1-9') && /Executing/.test(chunk.textContent) && chunk.querySelectorAll('a.sui-panel-btn').length === 0
      && !!chunk.querySelector('.sui-action-bar-progress-bar.sui-mod-animated'));
  await until(() => RV._chargeOfPlayer('1-9') === 0);
  check('…and the owner\'s charge is spent locally, as the game\'s optimistic last-action block does', RV._chargeOfPlayer('1-9') === 0 && !RV._canAct(S.structsById['5-2'], 1, true));
  sel('5-2');
  check('every struct of the locked player shows Executing, not just the acting one', /Executing/.test(chunk.textContent));
  RV._applyAttacks({ generation: S.generation, attacks: [{ attacker_id: '5-9', shots: [] }] });
  check('someone else\'s shot does not release it', RV._isLocked('1-9'));
  RV._applyAttacks({ generation: S.generation, attacks: [{ attacker_id: '5-1', shots: [] }] });
  check('the shot that confirms the attack releases the lock', !RV._isLocked('1-9') && !/Executing/.test(chunk.textContent));
  fresh(); // the next snapshot would carry fresh charge; stand in for it
  sel('5-1');
  check('…and the buttons are back', !!chunk.querySelector('a.sui-panel-btn[data-action="attack:primary"].sui-mod-default'));

  console.log('\n— the switch');
  chunk.querySelector('a.rv-switch').click();
  await until(() => calls().length >= 2);
  check('the switch deactivates an online struct', calls()[1].args.action === 'deactivate' && calls()[1].args.args.struct_id === '5-1' && calls()[1].args.player === '1-9');
  check('…and locks the bar until the chain answers', RV._isLocked('1-9') && S.executing.get('1-9').action === 'deactivate');
  RV._applyStatusDelta({ struct_id: '5-1', status_old: 7, status: 3 });
  check('the struct_status frame (ONLINE bit off) confirms it: state, badge and lock all follow',
    S.structsById['5-1'].online === false && !RV._isLocked('1-9') && RV._badgesFor(S.structsById['5-1']).includes('sui-icon-energy-deactivated'));
  sel('5-1');
  const sw2 = chunk.querySelector('a.rv-switch[data-action="activate"] img');
  check('…and the switch now shows OFF and offers to activate', !!sw2 && sw2.getAttribute('data-state') === 'off');
  check('offline: the properties screen shows the unpowered glyph and the weapon is inert',
    !!chunk.querySelector('.sui-screen-properties i.icon-unpowered') && !!chunk.querySelector('a.sui-panel-btn[data-action="attack:primary"].sui-mod-disabled'));
  // The daily step: the chain will not switch a rig back on once today's is proven, and the game shows the disabled switch.
  {
    const rig = S.structsById['5-6'], was = S.controlledInfo['1-9'], sw = day => { S.controlledInfo['1-9'] = { charge: 5, overloaded: false, day }; sel('5-1'); sel('5-6'); return [...d.querySelectorAll('img[src*="panel-switch"]')].map(i => i.getAttribute('data-state')).join(); };
    rig.online = false;
    check('a rig that is off with its step to do can be switched on', sw({ mine: [1, 3, 'todo'], refine: [0, 6, 'done'] }) === 'off' && !!d.querySelector('a.rv-switch[data-action="activate"]'));
    check('…once today\'s step is proven its switch is the disabled one, and cannot be pressed', sw({ mine: [2, 3, 'done'], refine: [0, 6, 'todo'] }) === 'disabled' && !d.querySelector('a.rv-switch'));
    check('…a step the roster has not read is never taken for done', sw({ mine: [null, null, 'unread'] }) === 'off' && sw(null) === 'off');
    rig.online = true;
    check('…and a rig that is on can still be switched off', sw({ mine: [2, 3, 'done'] }) === 'on');
    S.controlledInfo['1-9'] = was; sel('5-1');
  }
  RV._applyStatusDelta({ struct_id: '5-1', status_old: 3, status: 7 });
  check('…and back on again from the frame', S.structsById['5-1'].online === true && !RV._badgesFor(S.structsById['5-1']).includes('sui-icon-energy-deactivated'));
  S.controlledInfo['1-9'] = { charge: 5, overloaded: true };
  sel('5-3'); fresh();   // 5-3: an online Cannon of ours (5-2 is wreckage since the destroy check above)
  check('an overloaded owner: `icon-disabled` in the screen, every action refused, the no-power badge',
    !!chunk.querySelector('.sui-screen-properties i.icon-disabled') && !chunk.querySelector('a.sui-panel-btn.sui-mod-default')
      && RV._badgesFor(S.structsById['5-3']).includes('sui-icon-no-power'),
    chunk.innerHTML.replace(/\s+/g, ' ').slice(0, 400) + ' badges=' + RV._badgesFor(S.structsById['5-3']).join());
  check('…but the switch still turns it OFF — that is the action that relieves the grid', !!chunk.querySelector('a.rv-switch[data-action="deactivate"]'));
  S.controlledInfo['1-9'] = { charge: 5, overloaded: false };
  fresh();

  console.log('\n— stealth');
  sel('5-5'); // our Submersible: stealth, movable, fleet
  const stealth = chunk.querySelector('a.sui-panel-btn[data-action="stealth"]');
  stealth.click();
  await until(() => calls().length >= 3);
  check('stealth acts at once (no target to choose)', calls()[2].args.action === 'stealth_activate' && calls()[2].args.args.struct_id === '5-5');
  RV._applyStatusDelta({ struct_id: '5-5', status_old: 7, status: 23 });
  check('the HIDDEN bit confirms it and plays the cloak', S.structsById['5-5'].hidden === true && !RV._isLocked('1-9') && anims.some((x) => /stealth_activate/.test(x.p.path)));
  flush();
  fresh(); sel('5-5');
  check('…the button is now pressed (active-defense) and offers to leave stealth',
    !!chunk.querySelector('a.sui-panel-btn[data-action="stealth"].sui-mod-active-defense') && /Leave Stealth/.test(chunk.querySelector('a.sui-panel-btn[data-action="stealth"]').title));
  check('a hidden Submersible draws its periscope art, not a dimmed hull; any other hull dims',
    RV.stealthClass({ hidden: true, type_slug: 'submersible' }) === '' && RV.stealthClass({ hidden: true, type_slug: 'tank' }) === ' rv-stealth'
      && /submersible-struct-hidden/.test(d.querySelector('[id$="struct-5-5"] img:not(.rv-top):not(.rv-bottom)').src));
  RV._applyStatusDelta({ struct_id: '5-5', status_old: 23, status: 7 });
  flush();
  check('…and leaves it from the frame', S.structsById['5-5'].hidden === false);

  console.log('\n— move');
  fresh(); sel('5-5');
  chunk.querySelector('a.sui-panel-btn[data-action="move"]').click();
  const tiles = RV._tileAnchors();
  const moveTiles = Object.keys(tiles).filter((k) => tiles[k].classList.contains('rv-move-target'));
  check('Move marks the empty tiles of our side the struct may occupy — water only, for a Submersible — with the focus-move cursor',
    moveTiles.length > 0 && moveTiles.every((k) => k.startsWith('fleet|defender|water|')) && !Object.keys(tiles).some((k) => k.startsWith('fleet|attacker|') && tiles[k].classList.contains('rv-move-target')));
  tiles[moveTiles[0]].dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await until(() => calls().length >= 4);
  const mv = calls()[3].args;
  check('clicking a marked tile deploys there, within the FLEET (the game sends the struct\'s own location type)',
    mv.action === 'deploy' && mv.args.struct_id === '5-5' && mv.args.ambit === 'water' && typeof mv.args.slot === 'number' && mv.args.location_type === 'fleet');
  const toSlot = mv.args.slot;
  RV._applyMoveDelta({ struct_id: '5-5', ambit: 'water', slot: toSlot });
  check('the struct_move frame plays DEPART first', anims.some((x) => /move_depart/.test(x.p.path)) && S.structsById['5-5'].slot === 0);
  flush();
  check('…re-seats the struct when it ends, and plays ARRIVE at the new tile',
    S.structsById['5-5'].slot === toSlot && RV._occupied(RV._anchors()['fleet|defender|water|' + toSlot]) && anims.some((x) => /move_arrive/.test(x.p.path)));
  flush();
  check('…which releases the lock', !RV._isLocked('1-9'));
  fresh();
  // The Command Ship moves between the command tiles of its own side.
  sel('5-9');
  chunk.querySelector('a.sui-panel-btn[data-action="move"]').click();
  const cmdTiles = Object.keys(tiles).filter((k) => tiles[k].classList.contains('rv-move-target'));
  check('a Command Ship\'s Move targets the empty COMMAND tiles of its side (all four ambits are possible for it)',
    cmdTiles.length === 3 && cmdTiles.every((k) => k.startsWith('cmd|defender|')) && !cmdTiles.includes('cmd|defender|land'));
  // An unmarked EMPTY tile is inert the same way an unreachable struct is
  // (webapp 29fe0918's emptyTileInMoveModeDoesNothingTest): Move stays armed
  // and the tile does not take the selection away from the mover.
  const deadTile = Object.keys(tiles).find((k) => !tiles[k].classList.contains('rv-move-target'));
  const callsBefore = calls().length;
  tiles[deadTile].dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  check('an unmarked tile does nothing while Move is armed',
    !!S.pending && S.pending.kind === 'tile' && S.pending.struct.id === '5-9'
      && S.selectedId === '5-9' && !S.selectedTile && calls().length === callsBefore);
  RV.cancelPending();

  console.log('\n— defend');
  fresh(); sel('5-5');
  chunk.querySelector('a.sui-panel-btn[data-action="defend"]').click();
  check('Defend waits for a friendly struct: ours ringed, the raider\'s dimmed',
    S.pending && S.pending.kind === 'friendly' && d.querySelectorAll('.rv-can-target').length >= 3 && d.querySelector('[id$="slot-5-21"]').classList.contains('rv-invalid-target'));
  RV._anchors()[RV.anchorKeyFor(S.structsById['5-3'])].dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await until(() => calls().length >= 5);
  check('…and choosing one sets the defense', calls()[4].args.action === 'defend' && calls()[4].args.args.defender_id === '5-5' && calls()[4].args.args.protected_id === '5-3');
  RV._applyDefenseDelta(true, { defender_struct_id: '5-5', protected_struct_id: '5-3' });
  check('the struct_defense_add frame confirms it: both relations, the badges, the lock',
    S.structsById['5-5'].protects === '5-3' && S.structsById['5-5'].defending === true && S.structsById['5-3'].defended === true && !RV._isLocked('1-9')
      && RV._badgesFor(S.structsById['5-5']).includes('sui-icon-defending'));
  fresh(); sel('5-5');
  const clear = chunk.querySelector('a.sui-panel-btn[data-action="defend"]');
  check('a defender that already stands guard shows the button PRESSED and offers Clear Defense', !!clear && clear.classList.contains('sui-mod-active-defense') && /Clear Defense/.test(clear.title));
  clear.click();
  await until(() => calls().length >= 6);
  check('…and pressing it clears the defense at once', calls()[5].args.action === 'defense_clear' && calls()[5].args.args.defender_id === '5-5');
  RV._applyDefenseDelta(false, { defender_struct_id: '5-5', protected_struct_id: '5-3' });
  check('…confirmed by struct_defense_remove', S.structsById['5-5'].protects === null && !S.structsById['5-5'].defending && !RV._isLocked('1-9'));
  fresh();

  console.log('\n— not ours');
  sel('5-20'); // the raider's ship: not ours
  const atk = d.getElementById('rv-atk-chunk');
  check('a struct we do not control keeps the inert bar: every button disabled, no switch', atk.querySelectorAll('a.sui-panel-btn').length > 0 && [...atk.querySelectorAll('a.sui-panel-btn')].every((a) => a.classList.contains('sui-mod-disabled')) && !atk.querySelector('a.rv-switch'));

  console.log('\n— build');
  fresh();
  const airTile = RV._tileAnchors()['plan|air|0'];
  airTile.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  const deployDoor = chunk.querySelector('a.sui-panel-btn[data-action="deploy_menu"]');
  check('an empty slot on our side offers the game\'s deploy DOOR in the button group — and nothing else in the chunk',
    !!deployDoor && deployDoor.classList.contains('sui-mod-default') && !chunk.querySelector('select, input'));
  // The one bar button that used to explain nothing on a press-and-hold. Keyed
  // and titled as the game keys and titles it (webapp e3a190af).
  check('…and it explains itself, like every other button in the bar',
    deployDoor.getAttribute('data-sui-cheatsheet') === 'deploy' && deployDoor.title === 'Deploy');
  deployDoor.click();
  await until(() => d.querySelector('#rv-picker .rv-pick[data-type="SAM Launcher"]'));
  const picker = d.getElementById('rv-picker');
  check('pressing it opens the type list as a popover beside the bar, in the cheatsheet frame, not inside the chunk',
    !!picker && picker.classList.contains('sui-cheatsheet') && picker.parentElement === d.body && !chunk.contains(picker));
  check('…listing only the planet types whose possible ambits include this tile\'s',
    [...picker.querySelectorAll('.rv-pick')].map((r) => r.getAttribute('data-type')).join(',') === 'SAM Launcher');
  // The owner's charge (5) is below the build's level (8): the row is shown
  // but inert, as the game greys a type the battery cannot pay for.
  check('a type the battery cannot pay for is listed but inert', picker.querySelector('.rv-pick').classList.contains('rv-pick-off'));
  picker.querySelector('.rv-pick').click();
  check('…and pressing it sends nothing', calls().length === 6 && !!d.getElementById('rv-picker'));
  d.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  check('Escape closes the popover', !d.getElementById('rv-picker'));
  S.snapshot.owner_charge = 9;
  chunk.querySelector('a.sui-panel-btn[data-action="deploy_menu"]').click();
  await until(() => d.querySelector('#rv-picker .rv-pick[data-type="SAM Launcher"]:not(.rv-pick-off)'));
  const picker2 = d.getElementById('rv-picker');
  check('with the charge for it, the row is live', !!picker2);
  check('the deployable filter: command tiles take only the command ship, fleet tiles the rest of the fleet, each by ambit',
    RV._deployableTypes(S.catalog, 'cmd', 'space').map((t) => t.name).join() === 'Command Ship'
      && RV._deployableTypes(S.catalog, 'fleet', 'water').map((t) => t.name).join() === 'Submersible'
      && RV._deployableTypes(S.catalog, 'fleet', 'air').length === 0
      && RV._deployableTypes(S.catalog, 'plan', 'land').map((t) => t.name).sort().join() === 'Planetary Defense Cannon,SAM Launcher,Tank',
    ['cmd/space', 'fleet/water', 'fleet/air', 'plan/land'].map((k) => { const [a, b] = k.split('/'); return k + '=' + RV._deployableTypes(S.catalog, a, b).map((t) => t.name).join('+'); }).join(' '));
  picker2.querySelector('.rv-pick[data-type="SAM Launcher"]').click();
  check('choosing a type closes the popover', !d.getElementById('rv-picker'));
  S.snapshot.owner_charge = 5;
  await until(() => calls().length >= 7);
  const bd = calls()[6].args;
  check('Build signs as the planet owner for that ambit and slot', bd.player === '1-9' && bd.action === 'build' && bd.args.struct_type === 'SAM Launcher' && bd.args.ambit === 'air' && bd.args.slot === 0);
  check('the tile shows the deployment indicator while the build is on its way', !!S.pendingBuilds['plan|air|0'] && !!RV._anchors()['plan|air|0'].querySelector('.rv-pending img'));
  check('…which is not an occupant: the tile stays free for the struct', !RV._occupied(RV._anchors()['plan|air|0']));
  await new Promise((r) => setTimeout(r, 30));
  check('a build\'s lock ends at the broadcast (the struct follows in a snapshot; the indicator stays)',
    !RV._isLocked('1-9') && !!S.pendingBuilds['plan|air|0']);
  airTile.dispatchEvent(new w.MouseEvent('click', { bubbles: true })); airTile.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  check('…and its bar is the pending-build form: the type\'s abbreviation, a progress bar, cancel not yet possible',
    /SAM/.test(chunk.querySelector('.sui-screen-info').textContent) && !!chunk.querySelector('.sui-action-bar-progress-bar') && !!chunk.querySelector('a.sui-panel-btn.sui-mod-disabled i.icon-close'));
  // The chain names the struct before any snapshot seats it: cancel comes alive.
  RV._applyDelta({ category: 'struct_block_build_start', subject: 'structs.planet.2-1.1-194', detail: { struct_id: '5-77' } });
  check('a build-start frame for someone else\'s build names nothing of ours', S.pendingBuilds['plan|air|0'].structId === null);
  RV._applyDelta({ category: 'struct_block_build_start', subject: 'structs.planet.2-1.1-9', detail: { struct_id: '5-78' } });
  check('…ours takes the id from OUR build-start frame and the pending bar\'s cancel goes live',
    S.pendingBuilds['plan|air|0'].structId === '5-78' && !!chunk.querySelector('a.sui-panel-btn.sui-mod-default[data-action="build_cancel"][data-struct="5-78"]'));
  {
    const n1 = calls().length;
    chunk.querySelector('a.sui-panel-btn[data-action="build_cancel"]').click();
    await until(() => calls().length > n1);
    const cx = calls()[n1].args;
    check('pressing it cancels THAT struct as the planet owner', cx.player === '1-9' && cx.action === 'build_cancel' && cx.args.struct_id === '5-78');
    RV._applyDelta({ category: 'struct_status', subject: 'structs.planet.2-1.1-9', detail: { struct_id: '5-78', status_old: 1, status: 33 } });
    check('…and the frame that destroys the unbuilt struct frees the tile and the bar', !S.pendingBuilds['plan|air|0'] && !RV._isLocked('1-9')
      && !RV._anchors()['plan|air|0'].querySelector('.rv-pending'));
  }
  delete S.pendingBuilds['plan|air|0'];
  fresh();
  // A struct the chain is still building: the building bar, with a LIVE cancel for its owner.
  S.structsById['5-4'].built = false;
  sel('5-4');
  check('a struct still being built offers Cancel (build_cancel) to its owner', !!chunk.querySelector('a.sui-panel-btn.sui-mod-default[data-action="build_cancel"]'));
  const n2 = calls().length;
  chunk.querySelector('a.sui-panel-btn[data-action="build_cancel"]').click();
  await until(() => calls().length > n2);
  check('…and pressing it sends the cancel', calls()[n2].args.action === 'build_cancel' && calls()[n2].args.args.struct_id === '5-4');
  S.executing.clear(); S.structsById['5-4'].built = true;
  RV._applyStatusDelta({ struct_id: '5-4', status_old: 1, status: 3 });
  check('the BUILT bit arriving plays the deployment animation for that ambit', anims.some((x) => /deployment_land/.test(x.p.path)));
  flush();
  const enemyTile = RV._tileAnchors()['fleet|attacker|land|1'];
  enemyTile.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  check('an uncontrolled tile has no signing identity', !atk.querySelector('.rv-action-identity'));
  check('an empty slot on the raider\'s side offers no deploy door — we do not control the raider', !atk.querySelector('a[data-action="deploy_menu"]'));
  fresh(); sel('5-1');
  chunk.querySelector('a.sui-panel-btn[data-action="attack:primary"]').click();
  d.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  check('Escape cancels a pending action', !S.pending);
  const originalInvoke = w.__TAURI__.core.invoke;
  const staleSwitch = chunk.querySelector('a.rv-switch[data-action="deactivate"]');
  const countBefore = calls().length;
  let releaseOlder;
  w.__TAURI__.core.invoke = (cmd,args) => cmd === 'mcp_roster'
    ? new Promise(resolve => { releaseOlder = resolve; }) : originalInvoke(cmd,args);
  const older = refreshRoster();
  w.__TAURI__.core.invoke = (cmd,args) => cmd === 'mcp_roster'
    ? Promise.resolve({rows:[]}) : originalInvoke(cmd,args);
  await refreshRoster();
  releaseOlder({rows:[{player_id:'1-9'}]}); await older;
  staleSwitch.click(); await Promise.resolve();
  check('a roster removal clears the acting label and prevents a stale switch from submitting',
    !chunk.querySelector('.rv-action-identity') && !S.controlled['1-9'] && calls().length === countBefore);
  w.__TAURI__.core.invoke = originalInvoke;
  await refreshRoster();


  console.log('\n— receipts and frames release the lock');
  check('the façade\'s prose for "no tx went out" reads as a refusal, its one success shape does not',
    RV.actTextIsFailure('[vplayer 1] build failed: failed to execute message; player (1-271) cannot handle new load requirements')
      && RV.actTextIsFailure('BLOCKED: guild substation cannot power another player') && RV.actTextIsFailure('Error: build: unknown struct type')
      && !RV.actTextIsFailure('[vplayer 1] build submitted — tx 5D9F9B18\nRead the outcome via structs_intel'));
  let hashSequence = 0;
  const hashes = [];
  w.__TAURI__.core.invoke = async (cmd, args) => {
    const response = await originalInvoke(cmd, args);
    if (cmd !== 'mcp_struct_act') return response;
    const hash = (++hashSequence).toString(16).padStart(64, 'a').toUpperCase();
    hashes.push(hash);
    return 'submitted — tx ' + hash;
  };
  // A lock whose tx the chain rejects must not outlive the rejection.
  fresh(); sel('5-1');
  chunk.querySelector('a.sui-panel-btn[data-action="attack:primary"]').click();
  RV._anchors()[RV.anchorKeyFor(S.structsById['5-21'])].dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await until(() => S.executing.get('1-9')?.tx);
  RV._applyTxSettled({ transactionHash: 'ffff0000ffff0000ffff', status: 'failed', code: 5 });
  check('a receipt for some other tx changes nothing', RV._isLocked('1-9'));
  RV._applyTxSettled({ transactionHash: hashes.at(-1).toLowerCase(), status: 'failed', code: 5, error: 'out of charge' });
  check('the receipt for OUR tx, failed, releases the lock and says why',
    !RV._isLocked('1-9') && /failed on chain/.test(d.getElementById('rv-note').textContent) && RV._chargeOfPlayer('1-9') !== 0);
  // Redesign D: the ticker is one line in the bar under the board, in player words.
  const noteEl = d.getElementById('rv-note');
  check('the ticker sits in the bar under the board, not over it', d.getElementById('rv-foot').contains(noteEl) && !d.getElementById('rv-stage').contains(noteEl));
  check('…an act\'s result loses `[vplayer N]` and the tx hash',
    RV.playerWords('[vplayer 943] attack submitted — EFE530B5847D14AC7C5384A233F23F931167B0D0BE63B5E61383821A') === 'attack submitted'
      && RV.playerWords('[vplayer 1] build failed: cannot handle new load') === 'build failed: cannot handle new load');
  check('…a failure stays (click to dismiss) and names no hash', noteEl.classList.contains('stays') && /out of charge/.test(noteEl.textContent) && !/ABCDEF0123456789ABCD|\[vplayer/i.test(noteEl.textContent));
  RV._applySnapshot({ generation: S.generation, snapshot: S.snapshot });
  check('…a snapshot with nothing to say does not wipe it', /failed on chain/.test(noteEl.textContent));
  noteEl.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  check('…a click dismisses it', noteEl.textContent === '' && !noteEl.classList.contains('stays'));
  fresh(); sel('5-1');
  chunk.querySelector('a.sui-panel-btn[data-action="attack:primary"]').click();
  RV._anchors()[RV.anchorKeyFor(S.structsById['5-21'])].dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await until(() => S.executing.get('1-9')?.tx);
  RV._applyTxSettled({ transactionHash: hashes.at(-1), status: 'succeeded', code: 0 });
  check('…a success keeps an attack locked until its shots arrive', RV._isLocked('1-9'));
  RV._applyAttacks({ generation: S.generation, attacks: [{ attacker_id: '5-1', shots: [] }] });
  fresh();
  // Keep two owners' submissions outstanding and deliver the earlier build's failure last.
  S.snapshot.owner_charge = 9;
  airTile.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  chunk.querySelector('[data-action="deploy_menu"]').click();
  const pickAgain = await until(() => d.querySelector('#rv-picker .rv-pick[data-type="SAM Launcher"]:not(.rv-pick-off)'));
  pickAgain.click();
  await until(() => !RV._isLocked('1-9') && hashes.length === 3);
  const buildHash = hashes.at(-1);
  fresh(); sel('5-1');
  const staleAttackSwitch = chunk.querySelector('a.rv-switch[data-action="deactivate"]');
  chunk.querySelector('[data-action="attack:primary"]').click();
  RV._anchors()[RV.anchorKeyFor(S.structsById['5-21'])].dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await until(() => S.executing.get('1-9')?.tx);
  const attackHash = hashes.at(-1);
  const beforeDuplicate = calls().length;
  staleAttackSwitch.click();
  check('an old control cannot submit a second action for a busy player', calls().length === beforeDuplicate);
  const other = S.structsById['5-21'].owner;
  S.controlled[other] = true;
  sel('5-21');
  atk.querySelector('a.rv-switch[data-action="deactivate"]').click();
  await until(() => S.executing.get(other)?.tx);
  check('both players retain independent action bars while signing', RV._isLocked('1-9') && RV._isLocked(other));
  RV._applyTxSettled({transactionHash: buildHash, status: 'failed', error: 'insufficient power'});
  check('a rejected build clears its own tile after broadcast and preserves the later actions and charge',
    !S.pendingBuilds['plan|air|0'] && !RV._anchors()['plan|air|0'].querySelector('.rv-pending')
    && S.chargeOverride['1-9']?.tx === attackHash && RV._isLocked('1-9') && RV._isLocked(other));
  RV._applyTxSettled({transactionHash: attackHash, status: 'dropped'});
  check('a dropped attack unlocks only its owner', !RV._isLocked('1-9') && RV._isLocked(other));
  RV._applyTxSettled({transactionHash: hashes.at(-1), status: 'failed'});
  check('the second failure names its player and frees their bar', !RV._isLocked(other)
    && d.getElementById('rv-note').textContent.includes(other));
  delete S.controlled[other];
  w.__TAURI__.core.invoke = originalInvoke;
  S.snapshot.owner_charge = 5;
  // A build lock (pinned here as if the broadcast had not yet answered) is
  // released by the frame announcing the struct, on the acting player.
  S.executing.set('1-9', { player: '1-9', action: 'build', tileKey: 'plan|air|1', label: 'Build', since: Date.now(), expect: () => false });
  RV._applyDelta({ category: 'struct_block_build_start', subject: 'structs.planet.2-1.1-194', detail: { struct_id: '5-99' } });
  RV._applyDelta({ category: 'struct_block_build_start', subject: 'structs.planet.2-1', detail: { struct_id: '5-99' } });
  check('a build-start frame without the matching player does not release it', RV._isLocked('1-9'));
  RV._applyDelta({ category: 'struct_status', subject: 'structs.planet.2-1.1-9', detail: { struct_id: '5-98', status_old: 0, status: 1 } });
  check('the MATERIALIZED frame for the acting player does', !RV._isLocked('1-9'));
  S.executing.set('1-9', { player: '1-9', action: 'build', tileKey: 'plan|air|1', label: 'Build', since: Date.now(), expect: () => false });
  RV._applyDelta({ category: 'struct_block_build_start', subject: 'structs.planet.2-1.1-9', detail: { struct_id: '5-98' } });
  check('…and so does the build-start frame', !RV._isLocked('1-9'));
  S.pendingBuilds['plan|air|1'] = { type: 'Tank', actor: '1-9', at: Date.now() - 11 * 60000 };
  RV._applySnapshot({ generation: S.generation, snapshot: Object.assign({}, S.snapshot, { fetched_at_ms: S.snapshot.fetched_at_ms + 1 }) });
  check('an indicator nothing ever materialised behind expires with the snapshot', !S.pendingBuilds['plan|air|1']);

  console.log('\n— charge moves per block');
  // The snapshot carries the head and each player's lastAction; every block
  // heartbeat then moves the battery, as the game's CHARGE_LEVEL_CHANGED does.
  fresh();
  RV._applySnapshot({ generation: S.generation, snapshot: Object.assign({}, S.snapshot,
    { fetched_at_ms: S.snapshot.fetched_at_ms + 2, height: 1000, owner_last_action: 990, viewer_last_action: 996 }) });
  check('with the head and lastAction known, charge is height − (lastAction + 1), not the snapshot\'s frozen figure',
    RV._chargeOfPlayer('1-9') === 9 && S.height === 1000, String(RV._chargeOfPlayer('1-9')));
  check('…and the defender battery shows that level (level 5 of the ladder)',
    d.querySelectorAll('#rv-def-battery .sui-battery-chunk.sui-mod-filled').length === 5);
  RV._applyBlock({ height: 1003 });
  check('a block heartbeat advances it without a snapshot', RV._chargeOfPlayer('1-9') === 12 && S.height === 1003);
  RV._applyBlock({ height: 1001 });
  check('…and never rewinds it', S.height === 1003);
  RV._applySnapshot({ generation: S.generation, snapshot: Object.assign({}, S.snapshot,
    { fetched_at_ms: S.snapshot.fetched_at_ms + 3, height: 1004, owner_last_action: 1002 }) });
  check('an action the chain recorded resets it: 1 block since', RV._chargeOfPlayer('1-9') === 1);
  RV._applyBlock({ height: 1006 });
  check('…and it climbs again per block', RV._chargeOfPlayer('1-9') === 3);
  // An action sent from here zeroes charge at the current head until the
  // chain's own lastAction has caught up, then climbs from there.
  sel('5-1');
  S.chargeOverride['1-9'] = { block: 1006 };
  check('an action just sent reads as charge 0 at this head', RV._chargeOfPlayer('1-9') === 0);
  RV._applyBlock({ height: 1008 });
  check('…and accrues from the block it was sent at', RV._chargeOfPlayer('1-9') === 1);
  RV._applySnapshot({ generation: S.generation, snapshot: Object.assign({}, S.snapshot,
    { fetched_at_ms: S.snapshot.fetched_at_ms + 4, height: 1008, owner_last_action: 1002 }) });
  check('a snapshot whose lastAction predates the send keeps the local one (no charge handed back)', RV._chargeOfPlayer('1-9') === 1);
  RV._applySnapshot({ generation: S.generation, snapshot: Object.assign({}, S.snapshot,
    { fetched_at_ms: S.snapshot.fetched_at_ms + 5, height: 1009, owner_last_action: 1006 }) });
  check('…until the chain has it, which then stands', RV._chargeOfPlayer('1-9') === 2 && S.chargeOverride['1-9'] == null);
  RV._applySnapshot({ generation: S.generation, snapshot: Object.assign({}, S.snapshot, { fetched_at_ms: S.snapshot.fetched_at_ms + 6 }) });
  S.height = 0;
  fresh();

  console.log('\n— consume alpha');
  // The fixture has no generator; the button's form is checked on a stand-in.
  S.structTypes['14'].power_generation = 'smallGenerator';
  fresh(); sel('5-6');
  const consume = chunk.querySelector('a.sui-panel-btn[data-action="infuse"]');
  check('a controlled online generator gets a LIVE Consume Alpha button', !!consume && consume.classList.contains('sui-mod-default'));
  consume.click();
  const form = d.querySelector('#rv-picker .rv-infuse');
  check('…which opens the amount form as a popover, not in the bar', !!form && !!form.querySelector('input[type="number"]') && !chunk.querySelector('input'));
  form.querySelector('input').value = '3';
  const n0 = calls().length;
  form.querySelector('a.sui-screen-btn').click();
  await until(() => calls().length > n0);
  const infuse = calls()[n0].args;
  check('…and sends the infusion in ualpha, as the game converts it', infuse.action === 'generator_infuse' && infuse.args.struct_id === '5-6' && infuse.args.amount === '3000000ualpha');
  S.executing.clear();
  S.structTypes['14'].power_generation = 'noPowerGeneration';

  console.log('\n— animations do not erase the idle loop, snapshots wait for the fight');
  const ore = S.structsById['5-6'];
  // Off, then on again: the loop that started at boot (real lottie) is torn
  // down and restarted under the stub — the ShowStructStillEvent cycle.
  ore.online = false; RV._syncIdle(ore);
  const idleMount = d.getElementById(RV.domId('idle', '5-6'));
  check('switching an economic struct OFF stops its loop and shows the still',
    !!idleMount && !idleMount.querySelector('.stub-lottie, svg') && !d.getElementById(RV.domId('struct', '5-6')).classList.contains('rv-invisible'));
  ore.online = true; RV._syncIdle(ore);
  check('…and ON again starts the loop, with the still held until it is drawn',
    !d.getElementById(RV.domId('struct', '5-6')).classList.contains('rv-invisible'));
  draw(idleMount);
  check('…and then the still goes (the loop bundle carries the hull)',
    d.getElementById(RV.domId('struct', '5-6')).classList.contains('rv-invisible'));
  check('an online economic struct idles in its OWN layer, under the combat mount', !!idleMount && !!idleMount.querySelector('.stub-lottie') && idleMount.classList.contains('rv-idle'));
  RV._applyStatusDelta({ struct_id: '5-6', status_old: 1, status: 7 });   // a build completing: plays DEPLOYMENT over it
  check('a combat/status animation plays in the combat mount, HUD hidden meanwhile',
    !!d.getElementById(RV.domId('anim', '5-6')).querySelector('.stub-lottie') && d.getElementById(RV.domId('hud', '5-6')).classList.contains('rv-invisible'));
  const snapBefore = S.snapshot;
  RV._applySnapshot({ generation: S.generation, snapshot: Object.assign({}, snapBefore, { fetched_at_ms: snapBefore.fetched_at_ms + 1 }) });
  check('a snapshot landing mid-sequence is DEFERRED, not applied over the fight', RV._playing() && S.snapshot === snapBefore);
  flush();
  // Re-queried: the deferred snapshot below rebuilds the grid when the
  // queue drains, so the mount to look at is whichever one is in the
  // document now.
  const idleNow = d.getElementById(RV.domId('idle', '5-6'));
  check('when the sequence ends the idle loop is still there and the HUD is back',
    !!idleNow && !!idleNow.querySelector('.stub-lottie') && !d.getElementById(RV.domId('hud', '5-6')).classList.contains('rv-invisible'),
    idleNow ? idleNow.innerHTML.slice(0, 120) : 'no idle mount');
  check('…and the deferred snapshot is applied', S.snapshot !== snapBefore && S.snapshot.fetched_at_ms === snapBefore.fetched_at_ms + 1);
  w.lottie = realLottie;
}

/* ── Comms is a rail beside the map and a PAGE on its own ──────────────────
 *
 * jsdom computes no flex, so this is pinned as text. Two separate mistakes,
 * both of which look like "the window is too wide for the content":
 *
 *   `flex: 0 0 clamp(240px, 26vw, 340px)` is right for a rail sharing a row
 *   with the map. As `only=comms` it IS the row, and stayed pinned at its
 *   340px cap. `width: 100%` cannot undo that — in a flex row the BASIS is
 *   the used size — so the basis has to go, not be overridden.
 *
 *   The composer ships in a `fit-content` wrapper, and `main.css` centres
 *   text, so the wrapper shrank to its content and sat in the middle. The
 *   panel's own `width: 100%` measured against that wrapper, not the row.
 */
{
  const html = readFileSync(resolve(repo, 'frontend/raidview.html'), 'utf8');
  const solo = html.match(/html\[data-only="comms"\] #rv-chat \{[^}]*\}/);
  check('a Comms card that is the whole document gives up the rail\'s fixed width',
    solo !== null && /flex: 1 1 auto/.test(solo[0]) && !/flex: 0 0/.test(solo[0]), solo && solo[0]);
  check('…and the composer spans the row rather than shrinking to its content in the middle of it',
    /#rv-chat-entry \.sui-panel-wrapper-fit-content \{[^}]*width: 100%/.test(html)
    && /#rv-chat-entry \{ text-align: left/.test(html));
  check('…while the rail beside the map keeps the fixed width the map needs',
    /#rv-chat \{[\s\S]*?flex: 0 0 clamp\(240px, 26vw, 340px\)/.test(html));
}

/* ── Which layer a detail belongs on is the GAME's decision ─────────────────
 *
 * `StructStillBuilder` hands a struct's weapon art to `topDetailLayer1` for
 * some hulls and to `bottomDetailLayer1` for others — z-index 300 and 100,
 * either side of the hull at 200. The filename does not decide it: every
 * aircraft's `*-bottom-weapon.png` goes BELOW, and reading five of them off
 * the name painted the missiles across the fuselage.
 *
 * So this does not hardcode the answer. It reads the game's own builder,
 * hull by hull, and fails if either side moves.
 */
{
  const builder = readFileSync(resolve(repo, 'structs-webapp/src/js/builders/StructStillBuilder.js'), 'utf8');
  const artSet = readFileSync(resolve(repo, 'structs-webapp/src/js/builders/StructTypeArtSetBuilder.js'), 'utf8');
  const ours = readFileSync(resolve(repo, 'frontend/battle-art.js'), 'utf8');

  // The game: for each hull, which constructor slot each weapon lands in.
  //   args[2] topDetailLayer1  args[3] topDetailLayer2  args[6] bottomDetailLayer1
  const wantLayer = new Map();                       // "<dir>/<suffix>" → 'top' | 'bottom'
  for (const m of builder.matchAll(/build([A-Za-z]+)\(structType\)\s*\{[\s\S]*?new StructStillRenderer\(([\s\S]*?)\);/g)) {
    const args = m[2].split(',').map((a) => a.trim());
    if (args.length < 7) continue;
    const slotOf = (weapon) => (args[2].includes(weapon) || args[3].includes(weapon)) ? 'top'
      : args[6].includes(weapon) ? 'bottom' : null;
    // …and which FILE each weapon is, from the art-set builder.
    const body = artSet.match(new RegExp('build' + m[1] + '\\(structType\\)\\s*\\{([\\s\\S]*?)\\n  \\}'));
    if (!body) continue;
    for (const f of body[1].matchAll(/art\[STRUCT_WEAPON_SYSTEM\.(\w+)\][^;]*?\/([\w-]+)\/\2-([\w-]+)\.png/g)) {
      const layer = slotOf(f[1]);
      if (layer) wantLayer.set(f[2] + '/' + f[3], layer);
    }
  }
  check('the game names a layer for every weapon we draw', wantLayer.size >= 10, String(wantLayer.size));

  // Ours: the ART table, entry by entry.
  const wrong = [];
  for (const [key, layer] of wantLayer) {
    const [dir, suffix] = key.split('/');
    const row = ours.match(new RegExp("\\{ dir: '" + dir + "'[^}]*\\}"));
    if (!row) { wrong.push(dir + ': no ART entry'); continue; }
    const inTop = new RegExp("top: \\[[^\\]]*'" + suffix + "'").test(row[0]);
    const inBottom = new RegExp("bottom: \\[[^\\]]*'" + suffix + "'").test(row[0]);
    const have = inTop ? 'top' : inBottom ? 'bottom' : 'missing';
    if (have !== layer) wrong.push(`${dir}-${suffix}: game says ${layer}, we draw it ${have}`);
  }
  check('…and every one is on the layer the game puts it on — the filename does not decide it',
    wrong.length === 0, wrong.join(' · '));
}

// ── The target-selected burst (TargetSelectedIndicator parity) ─────────────
// The game flashes art on a tile the moment a valid target is picked: red for
// an attack, teal for a defend, yellow for a move. These pin the two things
// that go wrong — mounting it where an animation will wipe it, and reusing one
// URL for a non-looping gif (every play after the first then shows blank).
{
  const mount = RV._burstMountForStruct('5-3');
  check('the burst mounts in the struct\'s own wrapper, not the animation layer',
    !!mount && mount.classList.contains('rv-struct-wrap'), mount && mount.className);

  RV._playBurst(mount, 'enemy');
  const shots = () => mount.querySelectorAll('img.rv-target-selected');
  check('a play adds one burst over the struct', shots().length === 1);
  check('…pointing at the picked variant\'s art',
    /target-selected-enemy\.gif(\?\d+)?$/.test(shots()[0].getAttribute('src') || ''), shots()[0] && shots()[0].getAttribute('src'));

  const first = shots()[0];
  const firstSrc = first.getAttribute('src');
  RV._playBurst(mount, 'enemy');
  check('a second play replaces the first rather than stacking', shots().length === 1 && shots()[0] !== first);
  // Here there is no blob to make an object URL from (no fetch in the harness),
  // so the query is what gives the art a URL this page has not decoded before.
  check('…under a URL of its own, so the art runs again instead of ending blank',
    shots()[0].getAttribute('src') !== firstSrc, shots()[0].getAttribute('src'));

  // The reaction badge rides in the HUD tile, which is hidden for the whole
  // animation — so it has to opt back into visibility, or the mark the player
  // needs is the one thing they cannot see.
  const hud = w.document.createElement("div");
  hud.className = 'rv-hud rv-invisible';
  w.document.body.appendChild(hud);
  RV._showReactionBadge(hud, 'icon-defender-block');
  const mark = hud.querySelector('.rv-reaction-badge');
  check('the reaction badge mounts in the struct\'s HUD tile',
    !!mark && mark.tagName === 'IMG' && /icon-defender-block\.png$/.test(mark.getAttribute('src')),
    mark && mark.getAttribute('src'));
  RV._showReactionBadge(hud, 'icon-counter-attack');
  check('…one at a time, so a counter-chain never stacks marks',
    hud.querySelectorAll('.rv-reaction-badge').length === 1);
  const badgeRule = [...w.document.styleSheets].flatMap((sheet) => [...sheet.cssRules])
    .find((r) => r.selectorText === '.rv-reaction-badge');
  check('…and it is visible over a hidden HUD', !!badgeRule && /visible/.test(badgeRule.style.visibility),
    badgeRule && badgeRule.style.cssText);
  RV._showReactionBadge(hud, null);
  check('a plain animation shows no mark at all', !hud.querySelector('.rv-reaction-badge'));

  const rule = [...w.document.styleSheets].flatMap((sheet) => [...sheet.cssRules])
    .find((r) => r.selectorText === '.rv-target-selected');
  check('the burst has a rule of its own', !!rule);
  const css = (rule && rule.style.cssText) || '';
  check('…which fills the tile, ignores clicks and keeps the art crisp',
    /position:\s*absolute/.test(css) && /inset:\s*0/.test(css)
      && /pointer-events:\s*none/.test(css) && /image-rendering:\s*pixelated/.test(css), css);
  const z = Number((/z-index:\s*(\d+)/.exec(css) || [])[1]);
  check('…and sits above the focus ring, not under it', z > 515, String(z));

  const src = readFileSync(resolve(repo, 'frontend', 'raidview.js'), 'utf8');
  check('a defend plays the friendly variant, every other shot the enemy one',
    /playBurst\(burstMountForStruct\(t\.id\), p\.action === 'defend' \? 'friendly' : 'enemy'\)/.test(src));
  check('a move plays the neutral one, on the tile it moves to',
    /playBurst\(anchors\[tile\.key\], 'neutral'\)/.test(src));
  check('the art is fetched up front, and a context without fetch still boots',
    /if \(typeof fetch !== 'function'\) return;/.test(src) && /preloadBursts\(\);/.test(src));
  check('each play gets its own object URL, so a non-looping gif runs every time',
    /URL\.createObjectURL\(blob\)/.test(src) && /URL\.revokeObjectURL/.test(src));
}

// ── r24 6C (S2 frames 2–4): Pause, still art under reduced motion, the crowd,
// and a spectator's readout with no proof, odds or hash ─────────────────────
async function boot6c(qs, reduce) {
  const dm = await JSDOM.fromFile(harness, {
    url: pathToFileURL(harness).href + '?' + qs,
    runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true,
    beforeParse(window) {
      window.HTMLCanvasElement.prototype.getContext = () => ({
        fillStyle: null, fillRect() {}, drawImage() {}, getImageData: () => ({ data: [] }),
        clearRect() {}, canvas: { width: 0, height: 0 },
      });
      if (reduce) {
        window.matchMedia = (q) => ({ matches: /prefers-reduced-motion: reduce/.test(q), media: q,
          addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
      }
    },
  });
  const ww = dm.window;
  await until(() => ww.RaidView && ww.RaidView._state && ww.RaidView._state.snapshot);
  return ww;
}
{
  console.log('\n— r24 6C: Pause stops scene motion');
  const d = w.document;
  // The control is the framing window's (the map window's title strip, sx-mapwindow.test.mjs): it calls RaidView.setPaused.
  const stage = d.getElementById('rv-stage');
  check('the scene can be held (WCAG 2.2.2): a live stage, not paused, with the pause its window calls', typeof RV.setPaused === 'function' && !RV._scene.paused && stage.classList.contains('v-live') && !stage.classList.contains('paused'));
  const L = w.lottie || (w.lottie = {});
  let frozen = 0, thawed = 0;
  L.freeze = () => { frozen++; };
  L.unfreeze = () => { thawed++; };
  RV.setPaused(true);
  check('pressed: the stage holds (GIFs rest, CSS motion paused) and every lottie freezes',
    stage.classList.contains('paused') && RV._scene.paused && frozen === 1);
  const q = RV._queue();
  const before = q.length;
  let ended = 0;
  RV._enqueue({ structId: '5-none', names: [], onEnd: () => { ended++; } });
  check('…a beat that arrives while paused waits in the queue, unplayed', q.length === before + 1 && ended === 0 && !RV._playing());
  RV.setPaused(false);
  check('Resume: lottie thaws and the held beat plays', !RV._scene.paused && !stage.classList.contains('paused')
    && thawed === 1 && ended === 1 && q.length === before);
  // A GIF on a paused stage shows its still (the kit's rule, in this window's CSS).
  const css = [...d.querySelectorAll('style')].map((x) => x.textContent).join('\n');
  check('…the paused stage swaps every GIF for its still, and pauses CSS motion',
    /\.v-live\.paused \.v-gif-run\s*\{\s*display:\s*none/.test(css.replace(/, \.v-live/g, '\n.v-live')) || /\.v-live\.paused \.v-gif-run/.test(css));
  check('…and CSS animation holds', /\.v-live\.paused \*\s*\{\s*animation-play-state:\s*paused/.test(css));
}
{
  console.log('\n— r24 6C: under reduced motion GIFs are stills');
  const ww = await boot6c('planet=2-1&label=raid-harness', true);
  const d = ww.document, R = ww.RaidView;
  const gifs = [...d.querySelectorAll('#rv-map img')].filter((i) => /\.gif(\?|$)/.test(i.getAttribute('src') || ''));
  const beacons = d.querySelectorAll('#rv-map .rv-marker.v-gif');
  check('reduced motion is read', R.reducedMotion() === true);
  check('every beacon is the play-once part, resting from the start', beacons.length > 0 && [...beacons].every((b) => b.classList.contains('rest')), beacons.length);
  check('…no GIF on the scene plays: each is the hidden run of a resting part',
    gifs.length > 0 && gifs.every((i) => i.classList.contains('v-gif-run') && i.parentNode.classList.contains('rest')), gifs.length);
  check('…its still is the game\'s own (og-*.png)', [...beacons].every((b) => /img\/tiles\/beacon\/og-[a-z]+\.png$/.test((b.querySelector('.v-gif-rest') || {}).getAttribute('src') || '')));
  const idle = d.getElementById(R.domId('idle', '5-6'));
  check('…an online Ore Extractor idles as its still, not a loop', !!idle && !idle.firstChild && !R._state.structsById['5-6'].destroyed);
  R._enqueue({ structId: '5-1', names: ['IMPACT_LAND', 'SHAKE_LAND'], healthAfter: 1 });
  check('…a hit cuts straight to the frame after it', R._state.liveHealth['5-1'] === 1 && R._queue().length === 0);
  ww.close();
}
{
  console.log('\n— r24 6C: the crowd (32 in the room, reactions per beat); a hostile name stays text');
  const d = w.document;
  // Earlier checks moved this window's head; the room's beat is at 4,200,700.
  RV._state.height = 4200710;
  await RV._refreshCrowd(true);
  const crowd = await until(() => d.getElementById('rv-crowd'));
  const word = crowd && crowd.querySelector('.rv-beat .w');
  check('a hostile player name in a beat renders as text', !!word && /^<img src=x onerror=/.test(word.textContent) && !crowd.querySelector('img') && w.__PWN__ === undefined, crowd && crowd.outerHTML.slice(0, 600));
  check('…and a hostile reaction key too', !d.getElementById('pwnkey') && [...crowd.querySelectorAll('.rv-chip .k')].some((k) => k.textContent === '<b id="pwnkey">x</b>'));
  const source = crowd.querySelector('.rv-beat a[href]');
  check('the beat opens its Matrix notice under the reading account',
    source && source.getAttribute('href') === 'console/index.html#comms/0-1/!planet-2-1%3Ah/event/%24b4200700');
  const opt = crowd.querySelector('.rv-crowd-opt');
  check('beats to this room: an opt-in, off', !!opt && opt.getAttribute('aria-pressed') === 'false');
  opt.click();
  const set = await until(() => (w.__HARNESS_CROWD__.sets || [])[0]);
  check('…pressed, it asks for this planet\'s room by its whole id', !!set && set.planetId === '2-1' && set.on === true, JSON.stringify(set));
  const on = await until(() => { const b = d.querySelector('#rv-crowd .rv-crowd-opt'); return b && b.getAttribute('aria-pressed') === 'true' && b; });
  check('…and reads back on', !!on);
}
{
  console.log('\n— r24 6C: the spectator view prints no proof, odds or hash');
  const PRIVATE = /lands first|of 20|\bproof\b|difficulty|done ~|MH\/s|hash|\bNet\b/i;
  const ws = await boot6c('planet=2-8812&label=raid-harness&fixture=map&seat=spectator&block=2591376', false);
  const d = ws.document;
  const box = await until(() => { const b = d.getElementById('rv-race'); return b && b.querySelector('.rv-clock') && b; });
  const said = () => [box, d.getElementById('rv-move'), d.getElementById('rv-race-live')].map((n) => (n ? n.textContent : '')).join(' | ');
  check('a spectator\'s readout: the raid clock, as the chain shows it', !!box && box.querySelector('.rv-clock').textContent === 'raid clock · 22 blocks', box && box.textContent);
  check('…and no proof, odds or hash anywhere in it', !PRIVATE.test(said()), said());
  // Live updates must not bring them back (RaidMap redraws every block).
  ws.RaidMap.render();
  await new Promise((r) => setTimeout(r, 50));
  check('…after a redraw too', !PRIVATE.test(said()) && !!box.querySelector('.rv-clock'), said());
  await ws.RaidView._refreshCrowd(true);
  const crowd = await until(() => d.getElementById('rv-crowd'));
  const beats = crowd ? [...crowd.querySelectorAll('.rv-beat')].map((li) => li.querySelector('.b').textContent + ':' + (li.querySelector('.n') || {}).textContent) : [];
  check('reactions per beat, none past the current block', beats.join(' ') === '354:0 356:2 361:3 362:4 375:6 376:23', beats.join(' '));
  check('…the kill\'s reactions as keys with their meaning as their name',
    crowd.querySelector('.rv-crowd-to').textContent === 'Reactions to the kill · 23'
    && [...crowd.querySelectorAll('.rv-chip')].map((c) => c.getAttribute('aria-label')).join(' | ') === 'GG, good game, 11 | o7, salute, 7 | plus one, 5');
  ws.close();
  // The control: the commander's seat on the same raid does print odds, so
  // the checks above are about the seat and not an empty readout.
  const wc = await boot6c('planet=2-8812&label=raid-harness&fixture=map&seat=commander&block=2591376', false);
  const odds = await until(() => { const b = wc.document.getElementById('rv-race'); return b && b.querySelector('.odds'); });
  check('…the commander, on the same raid, still reads the odds', !!odds && /lands first in \d+ of 20/.test(odds.textContent), odds && odds.textContent);
  wc.close();
}

{
  console.log('\n— the corner HUD (the map window shows it in FULL MAP)');
  const d = w.document, st = RV._state, was = st.snapshot;
  RV._applySnapshot({ generation: st.generation, snapshot: Object.assign({}, was, { owner_energy: '7k/10k', fetched_at_ms: Date.now() + 1000 }) });
  check('power on the chip has its unit', d.getElementById('rv-energy').textContent === '7 KW / 10 KW', d.getElementById('rv-energy').textContent);
  const html = readFileSync(resolve(repo, 'frontend', 'raidview.html'), 'utf8');
  check('framed, the bar under the board takes room only while it holds a notice', /html\[data-embed\] #rv-foot \{ padding: 0; border-top-width: 0; \}/.test(html));
  check('no number chip is styled over a unit', !/\.rv-ord/.test(html));
  RV._applySnapshot({ generation: st.generation, snapshot: Object.assign({}, was, { fetched_at_ms: Date.now() + 2000 }) });
}

{
  /* The game draws most active loops as occasional idle movement: each struct
   * waits its own random time (up to ACTIVE_LOOP_MAX_START_DELAY_MS) before
   * starting, so a row of identical tanks does not twitch in step. Only
   * extractors, refineries and field generators run without a break and start
   * at once. Ours has to split them the same way, or adding the eleven fleet
   * bundles would have every hull on the scene start together. */
  console.log('\n— fleet idle loops wait their own delay; the works start at once');
  const ww = await boot6c('planet=2-1&label=raid-harness', false);
  const dd = ww.document, R = ww.RaidView;
  /* A stub lottie, so a started loop shows as a node instead of a fetch. It
   * holds its listeners, because the real one fires DOMLoaded only once the
   * bundle has been fetched and built — and that wait is now the moment the
   * still is allowed to go. Fired by hand here so the delay is a step in the
   * test rather than a race. */
  const anims = {};
  ww.lottie = { loadAnimation(p) {
    const on = {};
    if (p.container && p.container.appendChild) {
      const m = dd.createElement('svg'); m.className = 'stub-lottie'; p.container.appendChild(m);
    }
    const a = {
      isLoaded: true, destroy() {}, stop() {}, goToAndPlay() {}, play() {},
      addEventListener(name, fn) { (on[name] = on[name] || []).push(fn); },
      fire(name) { (on[name] || []).forEach((fn) => fn()); },
    };
    if (p.container) anims[p.container.id] = a;
    return a;
  } };
  const built = (id) => anims[R.domId('idle', id)];
  const loopNode = (id) => {
    const m = dd.getElementById(R.domId('idle', id));
    return !!m && !!m.querySelector('.stub-lottie');
  };
  const stillHidden = (id) => {
    const el = dd.getElementById(R.domId('struct', id));
    return !!el && el.classList.contains('rv-invisible');
  };

  const cont = R._continuousIdle();
  const types = R._idleTypes();
  const all = Object.values(R._state.structsById);
  const fleet = all.find((s) => types[s.type_slug] && !cont[s.type_slug] && s.built !== false && !s.destroyed);
  const works = all.find((s) => cont[s.type_slug] && s.built !== false && !s.destroyed);
  check('the scene has an intermittent hull and a continuous works to compare',
    !!fleet && !!works, (fleet ? fleet.type_slug : 'none') + ' / ' + (works ? works.type_slug : 'none'));

  if (fleet && works) {
    ww.Math.random = () => 0;                       // shortest possible wait
    fleet.online = false; R._syncIdle(fleet);
    fleet.online = true; R._syncIdle(fleet);
    check('an online hull arms a start and keeps showing its still',
      R._idlePending(fleet.id) && !loopNode(fleet.id) && !stillHidden(fleet.id), fleet.type_slug);
    await until(() => !R._idlePending(fleet.id));
    /* Hiding the still at load() left the tile blank while the bundle and its
     * images were fetched — longest on a type's first play, which is exactly
     * when a raid opens. */
    check('…and once the wait is over the loop is loading, with the still still up',
      loopNode(fleet.id) && !stillHidden(fleet.id), fleet.type_slug);
    built(fleet.id).fire('DOMLoaded');
    check('…and the still goes only once the loop is drawn over it',
      loopNode(fleet.id) && stillHidden(fleet.id), fleet.type_slug);

    works.online = false; R._syncIdle(works);
    works.online = true; R._syncIdle(works);
    check('a works starts at once, with nothing pending, still up',
      !R._idlePending(works.id) && loopNode(works.id) && !stillHidden(works.id), works.type_slug);
    built(works.id).fire('DOMLoaded');
    check('…and its still goes when the loop is drawn too',
      stillHidden(works.id), works.type_slug);

    // Going offline while the wait runs must drop it, or the loop starts on a
    // struct that is no longer online.
    const other = all.find((s) => types[s.type_slug] && !cont[s.type_slug] && s.id !== fleet.id && !s.destroyed);
    if (other) {
      ww.Math.random = () => 0.5;
      other.online = false; R._syncIdle(other);
      other.online = true; R._syncIdle(other);
      check('a second hull is waiting', R._idlePending(other.id), other.type_slug);
      other.online = false; R._syncIdle(other);
      check('…switching it off drops the pending start',
        !R._idlePending(other.id) && !loopNode(other.id) && !stillHidden(other.id), other.type_slug);
    }

    /* A loop torn down while its bundle was still loading used to hide the
     * still anyway when the fetch landed, leaving an empty tile for an offline
     * struct. */
    ww.Math.random = () => 0;
    fleet.online = false; R._syncIdle(fleet);
    fleet.online = true; R._syncIdle(fleet);
    await until(() => !R._idlePending(fleet.id));
    const loading = built(fleet.id);
    fleet.online = false; R._syncIdle(fleet);
    loading.fire('DOMLoaded');
    check('a loop stopped while it loaded leaves the still alone',
      !stillHidden(fleet.id) && !loopNode(fleet.id), fleet.type_slug);

    /* Stealth is drawn on the still — half opacity, or the Submersible's
     * periscope-only art — and the loop bundle carries the struct's own hull,
     * so a loop over a hidden struct erases the only sign it is hidden. */
    fleet.online = true; fleet.hidden = true; R._syncIdle(fleet);
    check('a hidden hull never arms its loop, and keeps its still',
      !R._idlePending(fleet.id) && !loopNode(fleet.id) && !stillHidden(fleet.id), fleet.type_slug);

    fleet.hidden = false; R._syncIdle(fleet);
    await until(() => !R._idlePending(fleet.id));
    built(fleet.id).fire('DOMLoaded');
    check('…leaving stealth starts it again',
      loopNode(fleet.id) && stillHidden(fleet.id), fleet.type_slug);

    fleet.hidden = true; R._syncIdle(fleet);
    check('…and going into stealth stops a running loop and brings the still back',
      !loopNode(fleet.id) && !stillHidden(fleet.id), fleet.type_slug);

    // Stealth landing while the wait runs: the state is read again when the
    // timer fires, so the loop never starts.
    fleet.hidden = false; R._syncIdle(fleet);
    check('a hull is waiting again', R._idlePending(fleet.id), fleet.type_slug);
    fleet.hidden = true;
    await until(() => !R._idlePending(fleet.id));
    check('…stealth landing during the wait cancels the start',
      !loopNode(fleet.id) && !stillHidden(fleet.id), fleet.type_slug);

    // Into stealth while the bundle loads: the still has to stay up.
    fleet.hidden = false; R._syncIdle(fleet);
    await until(() => !R._idlePending(fleet.id));
    const cloaking = built(fleet.id);
    fleet.hidden = true;
    cloaking.fire('DOMLoaded');
    check('…stealth landing while the loop loads keeps the still',
      !stillHidden(fleet.id), fleet.type_slug);
    fleet.hidden = false;
  }
  ww.close();
}
{
  /* The split itself is a list of types in the game's source, so unlike
   * hasActiveLoopAnimation it can be read and pinned exactly. */
  const st = readFileSync(resolve(repo, 'structs-webapp/src/js/models/StructType.js'), 'utf8');
  const body = st.slice(st.indexOf('hasContinuousActiveLoopAnimation()'));
  const want = [...body.slice(0, body.indexOf('}')).matchAll(/STRUCT_TYPES\.([A-Z_]+)/g)]
    .map((m) => m[1].toLowerCase()).sort();
  const rv = readFileSync(resolve(repo, 'frontend/raidview.js'), 'utf8');
  const mineBlock = rv.slice(rv.indexOf('var CONTINUOUS_IDLE = {'));
  const mine = [...mineBlock.slice(0, mineBlock.indexOf('};')).matchAll(/([a-z_]+):/g)].map((m) => m[1]).sort();
  check('the game still names the continuous loops', want.length > 0, want.join(', '));
  check('…and ours are exactly those', mine.join(',') === want.join(','), 'ours: ' + mine.join(', '));

  const anim = readFileSync(resolve(repo, 'structs-webapp/src/js/constants/AnimationConstants.js'), 'utf8');
  const cap = /ACTIVE_LOOP_MAX_START_DELAY_MS:\s*(\d+)/.exec(anim);
  const ourCap = /var IDLE_START_MAX_DELAY_MS = (\d+)/.exec(rv);
  check('our longest wait matches the game\'s',
    !!cap && !!ourCap && cap[1] === ourCap[1], (cap ? cap[1] : '?') + ' vs ' + (ourCap ? ourCap[1] : '?'));

  /* Two seams our choreography now leans on, pinned because either could move
   * back without a word and leave us suppressing loops the game plays, or
   * blanking a tile the game keeps filled. */
  const vc = readFileSync(resolve(repo,
    'structs-webapp/src/js/view_models/components/MapStructViewerComponent.js'), 'utf8');
  // The DEFINITION, at method indent — the name also appears at call sites and
  // in comments, and slicing from one of those captures the wrong lines.
  const bodyOf = (name) => {
    const m = new RegExp('^  ' + name + '\\(', 'm').exec(vc);
    if (!m) return '';
    return vc.slice(m.index, vc.indexOf('\n  }', m.index));
  };
  const canPlay = bodyOf('canPlayActiveLoop');
  check('the game still refuses the loop to a struct drawn in stealth',
    /[Ss]tealth/.test(canPlay), canPlay ? canPlay.split('\n').pop().trim() : '<no canPlayActiveLoop>');
  check('…and ours gates on hidden the same way',
    /if \(s\.hidden\) return;/.test(rv) && /\|\| s\.hidden\) stopIdle/.test(rv));

  const shown = bodyOf('handleActiveLoopShown');
  check('the game still hides the still only once the loop is drawn, images and all',
    /whenImagesLoaded/.test(shown) && /add\('invisible'\)/.test(shown),
    shown ? 'handleActiveLoopShown present' : '<no handleActiveLoopShown>');
  check('…and showStructStill no longer takes the still down itself',
    !/add\('invisible'\)/.test(bodyOf('showStructStill')));
}

/* Which structs idle.
 *
 * The game decides this from chain attributes (StructType.hasActiveLoopAnimation
 * calls hasPlanetaryMining/Refinery/PowerGeneration), so it cannot be read off
 * the source — but a loop can only play if its bundle ships. The folders under
 * the game's active_loop are therefore the list, and ours must equal it exactly:
 * a missing slug idles nothing, a surplus one requests a 404. Upstream added
 * command_ship on 2026-12-08 and nothing here noticed.
 */
{
  const dir = resolve(repo, 'structs-webapp/src/public/lottie/active_loop');
  const bundles = readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory()).map((e) => e.name).sort();
  check('the game ships active-loop bundles', bundles.length > 0, bundles.join(', '));

  // Just the literal, from the opening brace/bracket to its close.
  const slugsOf = (text, open, close) => {
    const from = text.indexOf(open);
    if (from < 0) return ['<no ' + open + '>'];
    const body = text.slice(from + open.length, text.indexOf(close, from));
    return [...body.matchAll(/[a-z_]+/g)].map((m) => m[0]).sort();
  };
  const rv = readFileSync(resolve(repo, 'frontend/raidview.js'), 'utf8');
  const idleTypes = slugsOf(rv, 'var IDLE_TYPES = {', '};');
  check('Raid View idles exactly the structs the game has a bundle for',
    idleTypes.join(',') === bundles.join(','), 'ours: ' + idleTypes.join(', '));

  const cat = readFileSync(resolve(repo, 'frontend/sound-catalogue.js'), 'utf8');
  const idleSlugs = slugsOf(cat, 'var IDLE_SLUGS = [', '];');
  check('…and the ambient cue list mirrors it, as its comment claims',
    idleSlugs.join(',') === bundles.join(','), 'ours: ' + idleSlugs.join(', '));
}

console.log(failures ? failures + ' failure(s)' : 'all checks passed');
w.close();
process.exit(failures ? 1 : 0);
{
  // Click-and-drag panning, mirroring the game's own MapPanController: a mouse
  // with no horizontal wheel cannot otherwise reach the far side of a planet.
  console.log('\n— click-and-drag panning');
  const sc = d.getElementById('rv-scroll');
  Object.defineProperty(sc, 'scrollLeft', { value: 0, writable: true, configurable: true });
  Object.defineProperty(sc, 'scrollTop', { value: 0, writable: true, configurable: true });
  const tile = d.querySelector('#rv-map') || sc;
  const pd = (type, x, y, opts) => {
    const ev = new w.Event(type, { bubbles: true, cancelable: true });
    Object.assign(ev, { pointerId: 1, pointerType: 'mouse', button: 0, clientX: x, clientY: y }, opts || {});
    (opts && opts.on ? opts.on : tile).dispatchEvent(ev);
    return ev;
  };
  pd('pointerdown', 200, 200);
  pd('pointermove', 203, 200, { on: d });
  check('a press that barely moves is not a pan', sc.scrollLeft === 0 && !d.body.classList.contains('is-map-panning'));
  pd('pointermove', 150, 180, { on: d });
  check('past the threshold the map tracks the cursor, and the body says it is panning', sc.scrollLeft === 50 && sc.scrollTop === 20 && d.body.classList.contains('is-map-panning'));
  pd('pointermove', 140, 180, { on: d });
  check('…and keeps tracking, one pixel per pixel', sc.scrollLeft === 60);
  pd('pointerup', 140, 180, { on: d });
  check('the pan ends with the body clean', !d.body.classList.contains('is-map-panning'));
  const click = new w.MouseEvent('click', { bubbles: true, cancelable: true });
  tile.dispatchEvent(click);
  check('the click closing a pan is swallowed, so it does not open a tile', click.defaultPrevented);
  const click2 = new w.MouseEvent('click', { bubbles: true, cancelable: true });
  tile.dispatchEvent(click2);
  check('…but the next click is a real click', !click2.defaultPrevented);
  const drag = new w.Event('dragstart', { bubbles: true, cancelable: true });
  pd('pointerdown', 200, 200);
  tile.dispatchEvent(drag);
  check('a press over a tile does not start a native drag', drag.defaultPrevented);
  pd('pointerup', 200, 200, { on: d });
}

