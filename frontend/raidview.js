/* Raid View — read-only spectator renderer.
 *
 * Draws a planet the way the game draws it, from assets that already ship with
 * the app: 128px background tiles under layered struct PNGs under Lottie
 * animation layers. No canvas, no WebGL, no sprite sheets — the same plain-DOM
 * technique MapComponent uses.
 *
 * ── Why this is a reimplementation and not a reuse ───────────────────────────
 * MapComponent cannot serve here. Its struct lookup is hardcoded to five
 * `keyPlayers` buckets, which caps a GameState at ONE spectated planet; it
 * reads three bare-global `gameState` references; and MapStructViewerComponent
 * uses raw struct ids as DOM ids, so two windows on one planet would collide.
 * The geometry and the animation dispatch are transcribed from the game's own
 * constants (MapConstants.js, AnimationConstants.js, AnimationEventFactory.js,
 * StructTypeArtSetBuilder.js) so the two stay in agreement, but the plumbing is
 * ours and is per-window scoped throughout.
 *
 * ── Why nothing here can act ────────────────────────────────────────────────
 * This document is loaded WITHOUT the game's initialization script (raid-*
 * windows are built without one, exactly as the board/stream windows are). It
 * never touches localStorage, never opens a NATS socket, never starts a hasher
 * and cannot sign. It receives events and calls one read-only command.
 */
(function () {
  'use strict';

  // ══════════════════════════════════════════════════════════════════════════
  // Geometry — transcribed from constants/MapConstants.js
  // ══════════════════════════════════════════════════════════════════════════

  /* Mirrors `TERMINAL_STATUSES` in raid_view.rs and the game's
   * RaidStatusUtil.hasRaidEnded — the four statuses that mean the raid is
   * over and the attacker is no longer present. */
  var TERMINAL_RAID_STATUSES = [
    'attackerDefeated', 'attackerRetreated', 'raidSuccessful', 'demilitarized',
  ];

  var COL = {
    DEF_CMD: 'DEFENDER_COMMAND',
    DEF_PLAN: 'DEFENDER_PLANETARY',
    DEF_FLEET: 'DEFENDER_FLEET',
    DIVIDER: 'DIVIDER',
    ATK_FLEET: 'ATTACKER_FLEET',
    ATK_CMD: 'ATTACKER_COMMAND',
  };
  var COL_ORDER = [COL.DEF_CMD, COL.DEF_PLAN, COL.DEF_FLEET, COL.DIVIDER, COL.ATK_FLEET, COL.ATK_CMD];
  var DEFAULT_COL_COUNTS = {};
  DEFAULT_COL_COUNTS[COL.DEF_CMD] = 1;
  DEFAULT_COL_COUNTS[COL.DEF_PLAN] = 2;
  DEFAULT_COL_COUNTS[COL.DEF_FLEET] = 2;
  DEFAULT_COL_COUNTS[COL.DIVIDER] = 1;
  DEFAULT_COL_COUNTS[COL.ATK_FLEET] = 2;
  DEFAULT_COL_COUNTS[COL.ATK_CMD] = 1;

  var ROWS_PER_AMBIT = 2;              // MAP_TILE_ROWS_PER_AMBIT
  var AMBITS = ['space', 'air', 'land', 'water'];
  // The band drawn between two ambits. MAP_TRANSITION_TILE_LABELS.
  var TRANSITIONS = { 'space>air': 'atmosphere', 'air>land': 'horizon', 'land>water': 'shore' };
  // Only `horizon` has its own tile art; the others are drawn as a thin rule.
  var TRANSITION_ART = { horizon: 'horizon' };

  // Background colour behind each ambit's tile art, from main.css.
  var AMBIT_BG = { space: '#222034', air: '#80B2FF', land: '#B3A38C', water: '#408BFF' };

  // Tile art is a 9-slice: rows edge-top/top/middle/bottom/edge-bottom (0..4),
  // columns left/middle/right (1..3). With two rows per ambit we use the
  // `top` and `bottom` variants; `middle` covers any future taller ambit.
  var V_POS = ['edge-top', 'top', 'middle', 'bottom', 'edge-bottom'];

  function tileUrl(ambit, vIndex, hPos) {
    var v = V_POS[vIndex];
    var hIndex = hPos === 'left' ? 1 : (hPos === 'right' ? 3 : 2);
    return 'img/tiles/' + ambit + '/' + ambit + '-' + vIndex + '-' + hIndex + '-' + v + '-' + hPos + '.png';
  }

  // ══════════════════════════════════════════════════════════════════════════
  // Struct art — transcribed from builders/StructTypeArtSetBuilder.js
  //
  // `dir` is the (short, bespoke) art directory; `top`/`bottom` are extra
  // layers whose z-index puts them over/under the hull. The names do NOT
  // follow from the type name — hence an explicit table rather than a rule.
  // ══════════════════════════════════════════════════════════════════════════

  /* Which layer each detail belongs on is the GAME's decision, not the
   * filename's — `StructStillBuilder` passes a struct's weapon art to
   * `topDetailLayer1` for some hulls and to `bottomDetailLayer1` for others,
   * and the two are z-index 300 and 100 either side of the hull at 200.
   *
   * Every aircraft's underslung weapon (`*-bottom-weapon.png`) goes BELOW:
   * Frigate, High Altitude Interceptor, Pursuit Fighter, Stealth Bomber, and
   * the Starfighter's smart weapon — whose ballistic one goes above. Reading
   * those five off the filename put the missiles over the fuselage, which is
   * what a Pursuit Fighter with a missile painted across its nose looked
   * like. Cross-checked against `StructStillBuilder`'s argument order, hull
   * by hull.
   */
  var ART = window.BattleArt.ART;
  var artPath = window.BattleArt.artPath;

  // ══════════════════════════════════════════════════════════════════════════
  // Animation dispatch — transcribed from factories/AnimationEventFactory.js
  //
  // A pure lookup: (attackerType, attackerAmbit, targetAmbit, weapon) →
  // {impact, shake, projectile}. First match wins, and the order below is the
  // factory's own if/else order — reordering changes behaviour, because
  // Command Ship's "same ambit" clause would otherwise swallow the Battleship
  // and Tank cases above it.
  // ══════════════════════════════════════════════════════════════════════════

  var PRIMARY = 'primaryWeapon', SECONDARY = 'secondaryWeapon';
  var SPACE = 'space', AIR = 'air', LAND = 'land', WATER = 'water';

  // `atkAmbit`/`tgtAmbit` null means "any"; `same: true` means the two match.
  var ATTACK_RULES = [
    { name: 'horizontal cannon', impact: 'IMPACT_HORIZONTAL_CANNON', shake: 'SHAKE_HORIZONTAL_DEFAULT', projectile: 'CANNON',
      any: [
        { atk: 'Battleship', from: [SPACE], to: [SPACE], weapon: PRIMARY },
        { atk: 'Tank', from: [LAND], to: [LAND], weapon: PRIMARY },
      ] },
    { name: 'horizontal missile', impact: 'IMPACT_HORIZONTAL_MISSILE', shake: 'SHAKE_HORIZONTAL_DEFAULT', projectile: 'MISSILE',
      any: [
        { atk: 'Starfighter', from: [SPACE], to: [SPACE], weapon: PRIMARY },
        { atk: 'Frigate', from: [SPACE], to: [SPACE], weapon: PRIMARY },
        { atk: 'Pursuit Fighter', from: [AIR], to: [AIR], weapon: PRIMARY },
        { atk: 'Battleship', from: [SPACE], to: [SPACE], weapon: SECONDARY },
        { atk: 'Command Ship', same: true, weapon: PRIMARY },
      ] },
    { name: 'horizontal torpedo', impact: 'IMPACT_HORIZONTAL_TORPEDO', shake: 'SHAKE_HORIZONTAL_DEFAULT', projectile: 'TORPEDO',
      any: [{ atk: 'High Altitude Interceptor', from: [AIR], to: [AIR], weapon: PRIMARY }] },
    { name: 'horizontal gatling', impact: 'IMPACT_HORIZONTAL_GATLING', shake: 'SHAKE_HORIZONTAL_GATLING', projectile: 'GATLING',
      any: [{ atk: 'Starfighter', from: [SPACE], to: [SPACE], weapon: SECONDARY }] },

    { name: 'angled down missile', impact: 'IMPACT_ANGLED_DOWN_MISSILE', shake: 'SHAKE_ANGLED_DOWN_DEFAULT', projectile: 'MISSILE',
      any: [
        // The game's clause is LAND OR WATER; this table said LAND only, so a
        // Cruiser shooting another water hull counted as an unmatched shot.
        { atk: 'Cruiser', from: [WATER], to: [LAND, WATER], weapon: PRIMARY },
        { atk: 'Submersible', from: [WATER], to: [WATER], weapon: PRIMARY },
        { atk: 'Frigate', from: [SPACE], to: [AIR], weapon: PRIMARY },
      ] },
    { name: 'angled down torpedo', impact: 'IMPACT_ANGLED_DOWN_TORPEDO', shake: 'SHAKE_ANGLED_DOWN_DEFAULT', projectile: 'TORPEDO',
      any: [
        { atk: 'Destroyer', from: [WATER], to: [WATER], weapon: PRIMARY },
        { atk: 'Stealth Bomber', from: [AIR], to: [WATER, LAND], weapon: PRIMARY },
      ] },
    { name: 'angled down cannon', impact: 'IMPACT_ANGLED_DOWN_CANNON', shake: 'SHAKE_ANGLED_DOWN_DEFAULT', projectile: 'CANNON',
      any: [
        { atk: 'Mobile Artillery', from: [LAND], to: [WATER, LAND], weapon: PRIMARY },
        { atk: 'Battleship', from: [SPACE], to: [WATER, LAND], weapon: PRIMARY },
        { atk: 'Planetary Defense Cannon', from: [LAND, WATER], to: [WATER, LAND], weapon: PRIMARY },
      ] },

    { name: 'angled up cannon', impact: 'IMPACT_ANGLED_UP_CANNON', shake: 'SHAKE_ANGLED_UP_DEFAULT', projectile: 'CANNON',
      any: [{ atk: 'Planetary Defense Cannon', from: [LAND, WATER], to: [SPACE, AIR], weapon: PRIMARY }] },
    { name: 'angled up missile', impact: 'IMPACT_ANGLED_UP_MISSILE', shake: 'SHAKE_ANGLED_UP_DEFAULT', projectile: 'MISSILE',
      any: [
        { atk: 'SAM Launcher', from: [LAND], to: [AIR, SPACE], weapon: PRIMARY },
        { atk: 'Submersible', from: [WATER], to: [AIR, SPACE], weapon: PRIMARY },
      ] },
    { name: 'angled up torpedo', impact: 'IMPACT_ANGLED_UP_TORPEDO', shake: 'SHAKE_ANGLED_UP_DEFAULT', projectile: 'TORPEDO',
      any: [
        { atk: 'Destroyer', from: [WATER], to: [AIR], weapon: PRIMARY },
        { atk: 'High Altitude Interceptor', from: [AIR], to: [SPACE], weapon: PRIMARY },
      ] },
    { name: 'angled up gatling', impact: 'IMPACT_ANGLED_UP_GATLING', shake: 'SHAKE_ANGLED_UP_GATLING', projectile: 'GATLING',
      any: [{ atk: 'Cruiser', from: [WATER], to: [AIR], weapon: SECONDARY }] },
  ];

  // `evadedCause` (from the shot detail) → the bundle that depicts it.
  var EVADE_ART = {
    defensiveManeuver: 'DEFENSIVE_MANEUVER',
    signalJamming: 'SIGNAL_JAMMING',
    // A PLANETARY defence: the shot detail flags it as
    // evadedByPlanetaryDefenses (not `evaded`), and the game plays this art on
    // the planet's Jamming Satellite, not on the shot's target.
    lowOrbitBallisticInterceptorNetwork: 'LOW_ORBIT_BALLISTIC_INTERCEPTOR_NETWORK',
  };
  var EVADE_NAMES = Object.keys(EVADE_ART).map(function (k) { return EVADE_ART[k]; });
  function isEvadeName(n) { return EVADE_NAMES.indexOf(n) >= 0; }

  /* The game mirrors every impact_* and destroy_* layer (`sui-flip-horizontal`
   * on those containers in MapStructViewerComponent, since 2026-04) and
   * nothing else — the bundles are authored facing the other way. Missing
   * this put the defender's hits and wreckage on the wrong side. */
  function flipsLayer(name) {
    var n = String(name || '');
    return n.indexOf('IMPACT_') === 0 || n.indexOf('DESTROY_') === 0;
  }

  /* Stacking for layers that play together, from the game's own viewer
   * (MapStructViewerComponent declares its layers in this order and z-index
   * climbs with each): the still, then DESTROY, then SHAKE, then IMPACT on
   * top — the explosion over the shaking hull. Appending layers in the
   * event's name order put the SHAKE (which draws the struct) above the
   * IMPACT, hiding the explosion behind the ship it hit. */
  function layerZ(name) {
    var n = String(name || '');
    if (n.indexOf('IMPACT_') === 0) return 4;
    if (n.indexOf('SHAKE_') === 0) return 3;
    if (n.indexOf('DESTROY_') === 0) return 2;
    return 1;
  }

  /* The planet's one struct of a type — the game resolves the Jamming
   * Satellite and the Planetary Defense Cannon this way because the attack
   * detail never names them (getJammingSatelliteByKeyPlayer /
   * getPlanetaryDefenseCannonByKeyPlayer). */
  function planetaryStructOfType(structsById, slug) {
    var ids = Object.keys(structsById || {});
    for (var i = 0; i < ids.length; i++) {
      var s = structsById[ids[i]];
      if (s && s.type_slug === slug && s.category === 'planet' && !s.destroyed) return s;
    }
    return null;
  }

  function ruleMatches(clause, atkType, atkAmbit, tgtAmbit, weapon) {
    if (clause.atk !== atkType) return false;
    if (clause.weapon !== weapon) return false;
    if (clause.same) return !!atkAmbit && atkAmbit === tgtAmbit;
    if (clause.from && clause.from.indexOf(atkAmbit) < 0) return false;
    if (clause.to && clause.to.indexOf(tgtAmbit) < 0) return false;
    return true;
  }

  /* Resolve one shot to its animation names.
   *
   * Returns null when nothing matches. The game THROWS here; we must not — a
   * spectator hitting an unmapped combination should miss one flourish, not
   * lose the rest of the fight. Unmatched combinations are counted and
   * reported in the header rather than swallowed. */
  var unmatchedShots = 0;
  function resolveShotAnimation(atkType, atkAmbit, tgtAmbit, weapon, healthAfter, evaded, evadedCause) {
    if (evaded) {
      // `EVADE` is a logical name with no bundle of its own: the game picks
      // the art from the DEFENDER's capability (MapStructViewerComponent
      // .registerEvadeAnimation → defensive_maneuver or signal_jamming). The
      // shot detail names the defence that actually fired, which is both more
      // specific and per-shot, so resolve from that instead. `noUnitDefenses`
      // and anything unrecognised get no animation — the game registers none
      // in that case either.
      var evadeArt = EVADE_ART[evadedCause];
      return {
        names: evadeArt ? [evadeArt] : [],
        // The factory tags signal-jamming evasions with a torpedo projectile.
        projectile: evadedCause === 'signalJamming' ? 'TORPEDO' : '',
      };
    }
    var suffix = healthAfter > 0 ? 'FIRST' : 'LAST';
    for (var i = 0; i < ATTACK_RULES.length; i++) {
      var rule = ATTACK_RULES[i];
      for (var j = 0; j < rule.any.length; j++) {
        if (ruleMatches(rule.any[j], atkType, atkAmbit, tgtAmbit, weapon)) {
          return { names: [rule.impact, rule.shake + '_' + suffix], projectile: rule.projectile };
        }
      }
    }
    unmatchedShots++;
    return null;
  }

  /* Animation name → Lottie bundle path.
   *
   * Every ANIMATION.NAMES.* constant lowercases directly to its directory
   * under frontend/lottie/. Per-type bundles (attack, active_loop, stealth) take
   * the struct's asset slug as a second segment; shared effects (impact, shake,
   * destroy, evade) are a single data.json.
   *
   * PER_TYPE must match the on-disk layout: a dir listed here is read as
   * <dir>/<typeSlug>/data.json, one omitted as <dir>/data.json. Getting it wrong
   * fails silently — lottie just never loads. stealth_* ship as
   * stealth_bomber/ + submersible/ subdirs, so omitting them made the raid view
   * request lottie/stealth_activate/data.json (nonexistent) and drop every
   * stealth toggle animation the main game plays. */
  var PER_TYPE = {
    attack_primary_weapon: 1, attack_secondary_weapon: 1, active_loop: 1,
    stealth_activate: 1, stealth_deactivate: 1,
  };
  // The banner bundles predate the ANIMATION.NAMES convention and are named in
  // kebab case on disk, so they cannot be derived — map them explicitly rather
  // than let a lowercase() silently miss.
  var LITERAL_DIRS = { VICTORY_BANNER: 'victory-banner', DEFEAT_BANNER: 'defeat-banner' };
  function lottiePath(name, typeSlug) {
    var dir = LITERAL_DIRS[name] || String(name).toLowerCase();
    return PER_TYPE[dir] && typeSlug
      ? 'lottie/' + dir + '/' + typeSlug + '/data.json'
      : 'lottie/' + dir + '/data.json';
  }

  // ══════════════════════════════════════════════════════════════════════════
  // Window scope
  // ══════════════════════════════════════════════════════════════════════════

  var params = (function () {
    var out = {};
    (location.search || '').replace(/^\?/, '').split('&').forEach(function (kv) {
      if (!kv) return;
      var p = kv.split('=');
      out[decodeURIComponent(p[0])] = decodeURIComponent(p[1] || '');
    });
    return out;
  })();

  // `embed=1`: this view is inside a Terminal card. The card owns the frame,
  // and the log and Comms rails are cards of their own — see raidview.html.
  if (params.embed === '1') document.documentElement.setAttribute('data-embed', '');
  // `hud=0` (with `embed=1`): the page that frames this one (the map window,
  // the Simulator) carries the planet's readings itself, so the two corner
  // status bars and the where-chip stand down. The map, tile selection, both
  // action bars and every animation stay.
  if (params.embed === '1' && params.hud === '0') document.documentElement.setAttribute('data-hud', 'off');
  // `win=1` (with `embed=1&hud=0`): the map window (console/map-window.js) frames
  // this page edge to edge and draws the game's Status Bar, the ambit rail, the
  // ticker and its drawers over it. Here that means: no gutter and no bar under
  // the board, two fixed zoom steps the window chooses, the backdrop continued
  // beside the board, and the window told where the board stands.
  var WIN = params.embed === '1' && params.win === '1';
  if (WIN) document.documentElement.setAttribute('data-win', '');
  // `sim=1`: the Battle Simulator's board — two fleets away from home, served
  // by simulator-host.js through bridge.js. No Comms, no planet resources.
  if (params.sim === '1') document.documentElement.setAttribute('data-sim', '');
  // One rail only: the Terminal's `log` and `comms` cards are this page
  // showing a single rail, which is also what lets two of them coexist.
  if (params.only === 'log' || params.only === 'comms') document.documentElement.setAttribute('data-only', params.only);

  var TARGET = params.planet
    ? { kind: 'planet', id: params.planet }
    : (params.fleet ? { kind: 'fleet', id: params.fleet } : null);

  // Every DOM id is prefixed with this. Two windows on the SAME planet is a
  // supported case, and unprefixed struct ids are precisely why the game's own
  // component could not be reused.
  var SCOPE = 'rv-' + (TARGET ? TARGET.kind + '-' + TARGET.id : 'none') + '-';
  function domId(kind, id) { return SCOPE + kind + '-' + String(id).replace(/[^A-Za-z0-9_-]/g, '_'); }

  var state = {
    snapshot: null,
    generation: 0,
    structsById: {},
    // Live health overrides arriving from the stream ahead of the next
    // snapshot. Cleared when a snapshot for the same generation lands.
    liveHealth: {},
    lastEventMs: 0,
    /// Struct whose readout is open, if any. Survives rebuilds.
    selectedId: null,
    /// Empty tile whose readout is open — `{key, icon, label, side}`. Mutually
    /// exclusive with `selectedId`, as on the game's own map.
    selectedTile: null,
    /// Capability record per struct type id, from the snapshot. Drives the
    /// Action Chunk's properties screen and ability buttons.
    structTypes: {},
    planetaryShield: 0,
    raidStatus: null,
    /// Player ids this install holds keys for (the roster). A
    /// struct one of them owns gets a LIVE action bar; everyone else's is the
    /// readout it always was.
    controlled: {},
    /// Every struct type the chain knows, from the state pull — the deploy
    /// picker's list.
    catalog: [],
    /// An action waiting on a target: `{action, struct, weapon, prompt, kind}`
    /// where kind is 'enemy' (attack), 'friendly' (defend) or 'tile' (move).
    pending: null,
    /// What the roster knows about each controlled player beyond the
    /// snapshot — `{ [player_id]: { charge, overloaded } }`. Charge from the
    /// roster answers for a controlled player who is neither the owner nor
    /// the raider (a third fleet parked here), and `overloaded` is the
    /// game's `Player.isOverloaded()` from the same load/capacity pair.
    controlledInfo: {},
    /// The last charged action sent by each player, with its broadcast block,
    /// the head at the moment it went out. The chain resets a player's
    /// lastAction on every action; the snapshot that says so is up to 20 s
    /// away, and the game moves its own lastAction optimistically
    /// (setOptimisticLastActionBlockHeight) for the same reason. Charge is
    /// then derived from it per block; dropped once a snapshot's lastAction
    /// has caught up.
    chargeOverride: {},
    /// The chain's head as this window last heard it (the snapshot, then
    /// every `raid-block` heartbeat), and each known player's lastAction
    /// block — the two numbers charge is made of.
    height: 0,
    lastAction: {},
    /// An action on its way to the chain — the game's ActionBarLock. While
    /// set, that player's bar shows "Executing" and takes no other action;
    /// cleared by the stream frame that confirms it (`settleExecuting`), by a
    /// refusal, or by the timeout in EXECUTING_TIMEOUT_MS.
    /// `{ player, structId, tileKey, label, expect(struct) → bool, since }`.
    executing: new Map(),
    // A broadcast build frees the bar before its receipt can clear a rejected tile.
    pendingReceipts: new Map(),
    /// The one open popover (deploy list / consume form): `{key, node}`.
    popover: null,
    /// Builds sent from an empty tile, keyed by tile key, until the chain
    /// materialises the struct (the game's `pendingBuilds`). The tile shows
    /// the deployment indicator and its bar the pending-build form meanwhile.
    pendingBuilds: {},
  };
  /// How long an unconfirmed action holds the bar. The game holds it until
  /// the stream answers; here a dropped tx (chain_health, LCD stall) would
  /// otherwise wedge the bar for good, so it lets go and says so.
  var EXECUTING_TIMEOUT_MS = 120000;
  /// A build indicator with no struct behind it after this long was a tx
  /// that never landed and whose receipt this window never heard.
  var PENDING_BUILD_MAX_MS = 10 * 60000;
  /// Ambit bitmask → names, the chain's `possible_ambit` / `*_weapon_ambits`
  /// encoding (Water=2, Land=4, Air=8, Space=16, Local=32). `local` means
  /// "the attacker's own ambit" — the game's ambits_array carries the literal
  /// word and AmbitUtil.contains resolves it against the attacker.
  var AMBIT_BITS = { water: 2, land: 4, air: 8, space: 16, local: 32 };
  function ambitsOfMask(mask) {
    var out = [];
    mask = Number(mask) || 0;
    Object.keys(AMBIT_BITS).forEach(function (k) { if (mask & AMBIT_BITS[k]) out.push(k); });
    return out;
  }
  /* AmbitUtil.contains: does the list reach `target`, with `local` standing
   * for the attacker's own ambit? */
  function ambitsContain(list, target, local) {
    target = String(target || '').toLowerCase();
    local = String(local || '').toLowerCase();
    return (list || []).some(function (a) {
      a = String(a).toLowerCase();
      return a === target || (a === 'local' && !!local && local === target);
    });
  }
  // Port of ChargeCalculator: raw charge → level 0-5, and the game's
  // sufficiency rule compares LEVELS, not raw counts (isChargeLevelSufficient).
  var CHARGE_LADDER = [0, 1, 2, 3, 5, 8];
  function chargeLevelOf(charge) {
    if (charge == null) return 0;
    for (var i = 0; i < CHARGE_LADDER.length; i++) if (Number(charge) <= CHARGE_LADDER[i]) return i;
    return CHARGE_LADDER.length - 1;
  }
  function chargeSufficient(available, required) {
    return chargeLevelOf(available) >= chargeLevelOf(required);
  }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = String(text);
    return n;
  }

  // ══════════════════════════════════════════════════════════════════════════
  // Grid
  // ══════════════════════════════════════════════════════════════════════════

  /* How many planetary columns this planet needs — the game's
   * calcColsNeededBySlots: ceil(max slots per ambit / rows), floored at the
   * default 2 (MAP_DEFAULT_PLANETARY_COL_COUNT). */
  function planetaryColCount(slots) {
    var most = 0;
    AMBITS.forEach(function (a) { most = Math.max(most, Number((slots || {})[a] || 0)); });
    return Math.max(DEFAULT_COL_COUNTS[COL.DEF_PLAN], Math.ceil(most / ROWS_PER_AMBIT));
  }

  /* The flat list of column types, left to right.
   *
   * We always render the PLANET OWNER's view (`planetOwnerView = true` in
   * MapTerrainComponent). A spectator belongs to neither side, and the planet
   * is the subject of the window, so showing it as its owner sees it is the
   * least confusing choice — defenders left, raiders right. */
  function buildColumns(slots, noPlanet) {
    var counts = Object.assign({}, DEFAULT_COL_COUNTS);
    // `noPlanet`: the simulator's two fleets meet away from both homes, so
    // there is no planetary block between the left command column and fleet.
    counts[COL.DEF_PLAN] = noPlanet ? 0 : planetaryColCount(slots);
    var cols = [];
    COL_ORDER.forEach(function (type) {
      for (var i = 0; i < counts[type]; i++) cols.push(type);
    });
    return cols;
  }

  /* Which slot number a cell represents — the game's calcSlotNumber.
   *
   * Slots run RIGHT TO LEFT within their column block in the owner's view
   * (the left-to-right branch applies only when the board is mirrored for the
   * attacker, which we never do). `row` is the row WITHIN the ambit, not the
   * row within the whole map. */
  function slotAt(cols, colType, row, colIndex) {
    var first = cols.indexOf(colType);
    if (first < 0) return null;
    var last = cols.lastIndexOf(colType);
    var perRow = (last - first) + 1;
    return (last - colIndex) + row * perRow;
  }

  /* The cell-anchor key a struct mounts at. Three separate slot-spaces:
   * command (one per side PER AMBIT, always slot 0 — GenericMapLayerComponent
   * "Command structs are always slot 0 in a fleet"), planetary, and fleet. */
  function anchorKeyFor(s) {
    if (s.is_command) return 'cmd|' + s.side + '|' + s.ambit;
    if (s.category === 'planet') return 'plan|' + s.ambit + '|' + s.slot;
    return 'fleet|' + s.side + '|' + s.ambit + '|' + s.slot;
  }

  /* Which column block a struct belongs in — kept for the harness. */
  function colTypeFor(s) {
    if (s.category === 'planet') return COL.DEF_PLAN;
    if (s.is_command) return s.side === 'defender' ? COL.DEF_CMD : COL.ATK_CMD;
    return s.side === 'defender' ? COL.DEF_FLEET : COL.ATK_FLEET;
  }

  /* ── The board, built the way MapComponent builds it ─────────────────────
   *
   * The game stacks seven full-size layers (terrain, ornaments, markers,
   * structs, HUD, fog, selection). We collapse that into one flow of rows
   * where each CELL stacks its own layers — same visual result, and the
   * per-window DOM scoping the game's layers cannot give us. The row model
   * is transcribed exactly:
   *
   *   edge-top(space)                        ← transition row
   *   space ×2                               ← band rows
   *   edge-bottom(space) ⊕ edge-top(air)     ← transition row (layers STACK)
   *   air ×2
   *   edge-bottom(air) ⊕ HORIZON ⊕ edge-top(land)
   *   land ×2
   *   edge-bottom(land) ⊕ edge-top(water)
   *   water ×2
   *   edge-bottom(water)
   *
   * Terrain is CONTINUOUS across all nine columns — the divider is an empty
   * column of clean terrain, not a hole (the game draws the divider only in
   * its marker/selection layers). */

  // Anchor cells for struct mounting, rebuilt with the grid.
  var anchors = {};
  // The cell element behind each anchor, so an EMPTY tile can be selected and
  // outlined. Same keys as `anchors`.
  var tileAnchors = {};

  function edgeStrip(cols, ambit, edge) {
    // edge: 'top' (V_POS 0) or 'bottom' (V_POS 4).
    var strip = el('div', 'rv-strip');
    var v = edge === 'top' ? 0 : 4;
    for (var c = 0; c < cols.length; c++) {
      var t = el('div', 'rv-tile');
      t.style.backgroundImage = 'url("' + tileUrl(ambit, v, hPosOf(c, cols.length)) + '")';
      strip.appendChild(t);
    }
    return strip;
  }

  function horizonStrip(cols) {
    var strip = el('div', 'rv-strip');
    for (var c = 0; c < cols.length; c++) {
      var h = hPosOf(c, cols.length);
      var hIndex = h === 'left' ? 1 : (h === 'right' ? 3 : 2);
      var t = el('div', 'rv-tile');
      t.style.backgroundImage = 'url("img/tiles/horizon/horizon-1-' + hIndex + '-' + h + '.png")';
      strip.appendChild(t);
    }
    return strip;
  }

  function hPosOf(colIndex, colCount) {
    // The map window's board has no edge: its backdrop goes on beside it (layBackdrop), so every column is the
    // art that repeats. The game's `left`/`right` tiles end the picture and would stand as a seam mid-window.
    if (WIN) return 'middle';
    return colIndex === 0 ? 'left' : (colIndex === colCount - 1 ? 'right' : 'middle');
  }

  /* One transition row: previous ambit's edge-bottom layered OVER the next
   * ambit's edge-top (plus the horizon strip above land) — the overlap is
   * what blends the two bands; MapTransitionComponent stacks its layers
   * absolutely inside one tile-height block. */
  function transitionRow(cols, prevAmbit, nextAmbit) {
    var row = el('div', 'rv-row rv-transition');
    // What this row is beside the board (the map window continues it there):
    // the same layers, their `middle` tiles, top layer first.
    var bleed = [];
    if (nextAmbit) bleed.push('url("' + tileUrl(nextAmbit, 0, 'middle') + '")');
    if (nextAmbit === 'land') bleed.push('url("img/tiles/horizon/horizon-1-2-middle.png")');
    if (prevAmbit) bleed.push('url("' + tileUrl(prevAmbit, 4, 'middle') + '")');
    if (bleed.length) row.style.setProperty('--rv-bleed', bleed.join(', '));
    // Like the row's own tiles, nothing under the art.
    row.style.setProperty('--rv-bleed-bg', 'transparent');
    // Painter's order matters: the LAST child paints on top, and the builder
    // pushes topAmbit's edge first, horizon, then bottomAmbit's edge — so the
    // next ambit's edge-top ends up on top, exactly as in the game.
    if (prevAmbit) row.appendChild(edgeStrip(cols, prevAmbit, 'bottom'));
    if (nextAmbit === 'land') row.appendChild(horizonStrip(cols));
    if (nextAmbit) row.appendChild(edgeStrip(cols, nextAmbit, 'top'));
    return row;
  }

  function markerImg(cls, urls) {
    // Beacon art ships as gifs for some ambits and og-*.png stills for the
    // rest; try in order and hide when nothing exists rather than showing a
    // broken-image glyph.
    var img = document.createElement('img');
    img.className = cls;
    img.alt = '';
    var i = 0;
    img.addEventListener('error', function () {
      i++;
      if (i < urls.length) img.src = urls[i];
      else img.style.display = 'none';
    });
    img.src = urls[0];
    return img;
  }

  function blockedMarker(ambit) {
    return markerImg('rv-marker', ['img/tiles/blocked/' + ambit + '.png']);
  }

  function beaconMarker(ambit) {
    // r24 6C (K5): the beacon plays once and rests on the game's own still.
    if (window.GifOnce) return gifLayer('img/tiles/beacon/' + ambit + '.gif', 'img/tiles/beacon/og-' + ambit + '.png', 'rv-marker');
    return markerImg('rv-marker', [
      'img/tiles/beacon/' + ambit + '.gif',
      'img/tiles/beacon/og-' + ambit + '.png',
    ]);
  }

  /* Scale the board to the window. The game only integer-UPSCALES pixel art
   * (scale(2)/scale(4) at huge resolutions) and pans otherwise; a spectator
   * window instead fits the whole board: shrink continuously to fit narrow
   * windows, and on very large windows snap to INTEGER upscales so the pixel
   * art stays crisp. `zoom` rather than `transform` so the scroll box's
   * layout agrees with what is painted. */
  var boardCols = 9;

  /* ── Board zoom mode ──────────────────────────────────────────────────────
   * 'full' fits the WHOLE board — every ambit at once, which is what a
   * spectator wants when reading a position. 'zoom' is the game's own feel:
   * fit the width, upscale to whole pixels, and let the taller-than-window
   * board pan vertically. Neither is right for every moment, so it is a
   * toggle rather than a decision made for the operator.
   *
   * Persisted because it is a preference about how you like to look at a
   * board, not a property of any one raid.
   */
  var FIT_KEY = 'rv-fit-mode';
  // The simulator always opens on the whole board — a training battle is
  // read as a position — and a zoom chosen mid-battle lasts that battle only.
  var simFit = 'full';
  function fitMode() {
    if (params.sim === '1') return simFit;
    try { return localStorage.getItem(FIT_KEY) === 'zoom' ? 'zoom' : 'full'; }
    catch (e) { return 'full'; }
  }
  function setFitMode(m) {
    if (params.sim === '1') simFit = m;
    else try { localStorage.setItem(FIT_KEY, m); } catch (e) {}
    syncFitToggle();
    setBoardScale({ keepCentre: true });
    // A new zoom can bring the bubble's tile into view (or take it out):
    // nothing scrolled, so the scroll listener never asked.
    pipUpdateVisibility();
  }
  /* Hand what you are watching to Comms.
   *
   * Shares the id alone. Chat turns an id into a card with the live figures
   * on it, so a sentence typed here would only go stale — and the player is
   * about to add their own words anyway. */
  // ── What people have said about this planet ───────────────────────────────
  // Lives in raidview-comms.js: the rail beside the board that IS the
  // object's own room. `TARGET` is read through a thunk because the rail is
  // wired before the window has finished deciding what it is about.
  var comms = window.RaidComms({
    el: el, target: function () { return TARGET; },
    paintPfp: function (host, attrs) { return paintPfp(host, attrs); },
    paintBattery: function (b, c) { return paintBattery(b, c); },
    whoLine: function (n, i, u) { return whoLine(n, i, u); },
    fmtNum: function (n) { return fmtNum(n); },
  });
  var chatState = comms.chatState, objectTitle = comms.objectTitle, defaultTopic = comms.defaultTopic;
  var objectWord = comms.objectWord, mentionsObject = comms.mentionsObject, wireChat = comms.wireChat;
  var paintComposerIdentity = comms.paintComposerIdentity, inRoom = comms.inRoom, loadChat = comms.loadChat;
  var renderChat = comms.renderChat, syncComposer = comms.syncComposer, sendChat = comms.sendChat;
  var reachableRoom = comms.reachableRoom, wireComposer = comms.wireComposer;

  function syncFitToggle() {
    var a = document.getElementById('rv-fit-toggle');
    if (a) a.textContent = fitMode() === 'full' ? 'zoom in' : 'fit all';
  }

  /* Refit whenever the board's viewport changes size, whatever caused it —
   * the window resizing, the battle log opening, a future panel. A
   * ResizeObserver reports the size AFTER layout, which is the one thing the
   * click handlers could not know: they fire before the panel they toggled has
   * taken its new height.
   *
   * Safe against feedback: this watches the SCROLL BOX, whose size comes from
   * the flex layout, while a refit only changes the map's zoom inside it.
   */
  var boardObserver = null;
  var boardPositioned = false;
  function observeBoardViewport() {
    var sc = document.getElementById('rv-scroll');
    if (!sc || boardObserver || typeof ResizeObserver === 'undefined') return;
    var queued = false;
    boardObserver = new ResizeObserver(function () {
      if (queued) return;
      queued = true;
      requestAnimationFrame(function () {
        queued = false;
        setBoardScale({ keepCentre: true });
      });
    });
    boardObserver.observe(sc);
  }

  /* ── The map window's two zoom steps and its camera (`win=1`) ────────────
   * 1 is the game's own size: a 128px tile under the same 2x/4x doubling the
   * HUD takes (main.css breakpoints). 0.5 is half of that — at 1x the art's
   * own pixels. Both are whole device pixels, so neither resamples the art. */
  var winStep = 0.5;
  /* The step the HUD is drawn at: raidview.html sets `--rv-tier` in the same
   * media blocks that scale `#rv-hud`, so the two cannot disagree. */
  function hudTier() {
    var t = 1;
    try { t = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--rv-tier'), 10); } catch (e) { t = 1; }
    return t === 2 || t === 4 ? t : 1;
  }
  function setZoomStep(step) {
    winStep = Number(step) === 1 ? 1 : 0.5;
    if (!WIN) return;
    setBoardScale({ keepCentre: true, keep: true });
    pipUpdateVisibility();
    tellView();
  }
  /* The window is told where the board stands — each band's first row, in this
   * page's own pixels — so its rail can light the ambits in view. */
  var viewQueued = false, toldView = '';
  function tellView() {
    if (!WIN || !window.parent || window.parent === window || viewQueued) return;
    viewQueued = true;
    var send = function () {
      viewQueued = false;
      var bands = {};
      AMBITS.forEach(function (a) {
        var row = document.querySelector('#rv-map .rv-amb.' + a + ' .rv-row') || document.querySelector('#rv-map .rv-fold.' + a);
        if (!row) return;
        var b = row.getBoundingClientRect();
        bands[a] = { y: Math.round(b.top), h: Math.round(b.height) };
      });
      var msg = { type: 'rv-view', zoom: winStep, height: window.innerHeight || 0, bands: bands };
      var key = JSON.stringify(msg);
      if (key === toldView) return;
      toldView = key;
      var origin = String(location.origin || '');
      try { window.parent.postMessage(msg, origin === 'null' || !origin ? '*' : origin); } catch (e) { /* gone */ }
    };
    if (window.requestAnimationFrame) window.requestAnimationFrame(send); else setTimeout(send, 16);
  }
  /* Scroll a band to the top of the view, `inset` pixels down (clear of the
   * window's Status Bar). */
  function cameraBand(ambit, inset) {
    var sc = document.getElementById('rv-scroll');
    var row = document.querySelector('#rv-map .rv-amb.' + ambit + ' .rv-row') || document.querySelector('#rv-map .rv-fold.' + ambit) || document.querySelector('#rv-map .rv-amb.' + ambit);
    if (!sc || !row) return;
    var top = row.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop - (Number(inset) || 0);
    sc.scrollTop = Math.max(0, Math.min(sc.scrollHeight - sc.clientHeight, top));
    tellView();
  }
  /* A selected struct stands whole in view, clear of the HUD's top rows and the
   * Action Bars under it; the camera moves only as far as it must. */
  function keepInView(id) {
    var sc = document.getElementById('rv-scroll'), m = document.getElementById(domId('slot', id));
    if (!WIN || !sc || !m || !m.getBoundingClientRect) return;
    var t = hudTier(), box = sc.getBoundingClientRect(), b = m.getBoundingClientRect();
    if (!b.width && !b.height) return;
    var topEdge = box.top + (winInset.top || 84 * t), bottomEdge = box.bottom - (winInset.bottom || 100 * t);
    if (b.top < topEdge) sc.scrollTop += b.top - topEdge;
    else if (b.bottom > bottomEdge) sc.scrollTop += b.bottom - bottomEdge;
    if (b.left < box.left) sc.scrollLeft += b.left - box.left;
    else if (b.right > box.right) sc.scrollLeft += b.right - box.right;
    tellView();
  }
  /* How much of the window its HUD covers, top and bottom, in this page's
   * pixels (the Status Bar's rows; the Action Bars). The board may be panned
   * that far past its own edge, so its first and last bands can stand clear
   * of the HUD: the edge rows give what they can, padding the rest. */
  var winInset = { top: 0, bottom: 0 };
  function setInsets(top, bottom) {
    top = Math.max(0, Math.round(Number(top) || 0)); bottom = Math.max(0, Math.round(Number(bottom) || 0));
    if (top === winInset.top && bottom === winInset.bottom) return;
    var grew = top - winInset.top;
    winInset = { top: top, bottom: bottom };
    if (!WIN) return;
    var sc = document.getElementById('rv-scroll'), before = sc ? parseFloat(sc.style.paddingTop) || 0 : 0;
    setBoardScale();
    // What was in view stays where it was when the Status Bar gains or loses a row.
    if (sc && boardPositioned && grew) sc.scrollTop += (parseFloat(sc.style.paddingTop) || 0) - before;
    tellView();
  }
  /* Nothing selected, nothing armed: what Escape leaves once the window's
   * drawers are shut. */
  function clearSelection() {
    cancelPending();
    closePopover();
    state.selectedTile = null;
    state.selectedId = null;
    applySelection(null);
    if (window.RaidMap) window.RaidMap.syncSelection();
  }
  /* The two Action Bars and the focus brackets take the theme of whose side
   * they are to the viewer (`player` = yours or your guild's, `enemy` = anyone
   * else's). The board itself is never mirrored: the owner stays on the left. */
  var sideTheme = { def: 'player', atk: 'enemy' };
  /* The theme of whatever stands on a side of the board: by relation in the map
   * window, by the side itself elsewhere. */
  function themeOf(side) {
    var attacker = side === 'attacker';
    return WIN ? sideTheme[attacker ? 'atk' : 'def'] : attacker ? 'enemy' : 'player';
  }
  /* Who the window says is looking (`{id, name, pfp}`, given only on a planet
   * that is not theirs) and what each Player Chunk's portrait is called. */
  var winViewer = null, winSays = {};
  function setSides(sides) {
    ['def', 'atk'].forEach(function (k) {
      var want = sides && sides[k] === 'enemy' ? 'enemy' : sides && sides[k] === 'player' ? 'player' : sideTheme[k];
      sideTheme[k] = want;
    });
    if (WIN && sides) {
      var v = sides.viewer;
      winViewer = v && typeof v.id === 'string' && /^1-\d{1,9}$/.test(v.id) ? { id: v.id, name: typeof v.name === 'string' ? v.name : '', pfp: typeof v.pfp === 'string' ? v.pfp : null } : null;
      winSays = sides.says && typeof sides.says === 'object' ? sides.says : {};
    }
    seatBars();
    if (WIN && state.snapshot) renderHeader();
    if (state.selectedId || state.selectedTile) applySelection(state.selectedId);
  }
  /* ── Who stands in which Player Chunk (`win=1`) ───────────────────────────
   * The owner is always in one. On the viewer's own planet, and whenever a
   * fleet is at the planet (a raid, a visit), the bars are the board's own
   * sides, as the game seats them: the owner bottom left, the raider bottom
   * right. On someone else's planet with no fleet there, the viewer has the
   * game's own seat, bottom left, and the OWNER the mirrored bar bottom right,
   * in the theme of what they are to the viewer; the owner's Action Chunk goes
   * with them (the chunk and its connector change bars; nothing is redrawn). */
  function awaySeats() {
    var snap = state.snapshot;
    if (!WIN || !winViewer || !snap || !snap.owner || snap.owner === winViewer.id || state.controlled[snap.owner]) return false;
    return !(snap.raiding_fleet || state.raidingFleet);
  }
  var seatedAway = null;
  function seatBars() {
    var bl = document.querySelector('#rv-hud-bl > .sui-panel'), br = document.querySelector('#rv-hud-br > .sui-panel');
    if (!bl || !br) return;
    var away = awaySeats();
    var theme = function (panel, want) { panel.classList.toggle('sui-theme-player', want === 'player'); panel.classList.toggle('sui-theme-enemy', want === 'enemy'); };
    theme(bl, away ? 'player' : sideTheme.def);
    theme(br, away ? sideTheme.def : sideTheme.atk);
    if (!WIN || away === seatedAway) return;
    seatedAway = away;
    var dc = document.getElementById('rv-def-chunk'), dk = document.getElementById('rv-def-connector');
    var ac = document.getElementById('rv-atk-chunk'), ak = document.getElementById('rv-atk-connector');
    if (!dc || !dk || !ac || !ak) return;
    // Left bar: Player Chunk, connector, Action Chunk. Right bar: the mirror.
    var leftEnd = bl.querySelector('.sui-panel-edge-right'), rightStart = br.querySelector('.sui-panel-edge-left');
    var L = away ? [ak, ac] : [dk, dc], Rr = away ? [dc, dk] : [ac, ak];
    L.forEach(function (n) { bl.insertBefore(n, leftEnd); });
    Rr.slice().reverse().forEach(function (n) { br.insertBefore(n, rightStart.nextSibling); });
    document.documentElement.setAttribute('data-seats', away ? 'away' : 'board');
  }
  /* The seats for the HUD's two bars while the viewer is away from home
   * (raidview-hud.js `seats`); null leaves the board's own. */
  function winSeats(snap, viewerCharge) {
    if (!awaySeats()) return null;
    var me = winViewer;
    return {
      left: { id: me.id, name: me.name, charge: chargeOfPlayer(me.id, viewerCharge), pfp: me.pfp, label: 'You' },
      right: { id: snap.owner, name: snap.owner_name, charge: chargeOfPlayer(snap.owner, snap.owner_charge), pfp: snap.owner_pfp, label: snap.owner_label || 'Planet owner' },
    };
  }
  /* Each portrait says who it is and opens that player's dossier (the window
   * opens it: this page only says which player was pressed). */
  function namePortraits() {
    if (!WIN) return;
    var snap = state.snapshot || {}, away = awaySeats();
    var raider = snap.raider_id || '';
    [['def', away ? 'viewer' : 'owner'], ['atk', away ? 'owner' : 'raider']].forEach(function (pair) {
      var a = document.getElementById('rv-' + pair[0] + '-portrait');
      if (!a) return;
      var pid = pair[1] === 'viewer' ? (winViewer && winViewer.id) : pair[1] === 'owner' ? snap.owner : raider;
      var says = typeof winSays[pair[1]] === 'string' ? winSays[pair[1]] : '';
      a.setAttribute('data-seat', pair[1]);
      if (pid) a.setAttribute('data-player', pid); else a.removeAttribute('data-player');
      if (says) a.setAttribute('aria-label', says); else a.removeAttribute('aria-label');
      a.setAttribute('role', 'button');
      if (a._rvDoor) return;
      a._rvDoor = true;
      a.addEventListener('click', function (e) {
        e.preventDefault();
        var p = a.getAttribute('data-player');
        if (!p || !window.parent || window.parent === window) return;
        var origin = String(location.origin || '');
        try { window.parent.postMessage({ type: 'rv-dossier', player: p }, origin === 'null' || !origin ? '*' : origin); } catch (err) { /* gone */ }
      });
    });
  }

  function setBoardScale(opts) {
    var map = document.getElementById('rv-map');
    var sc = document.getElementById('rv-scroll');
    if (!map || !sc) return;
    if (WIN) return setWindowScale(map, sc, opts);
    var avail = (sc.clientWidth || 0) - 36; // padding + the ambit band gutter
    if (avail <= 0) return;                 // not laid out yet (or headless)
    var w = boardCols * 128;
    var scale = avail / w;

    // Where the reader is looking, as a fraction of the board on each axis — so
    // a change of zoom keeps the same rows under the eye instead of snapping to
    // the top (which on this board means the empty space ambit). Now that
    // 'zoom' snaps UP and overflows horizontally too, the x axis matters as
    // much as the y: without it, switching modes slams the view to the left
    // edge and hides the columns you were reading.
    // The FIRST fit centres the board. Left to itself the scroll box opens at
    // 0,0 — which on this board is the corner of the empty space ambit, the
    // one region with nothing in it. In 'zoom' the board is larger than the
    // viewport on both axes, so that corner is all you would see.
    var centre = null;
    // Gate on the grid EXISTING: `setBoardScale` also runs before the first
    // snapshot builds any rows, and consuming the flag on that empty pass left
    // the real board opening at 0,0 anyway.
    if (!boardPositioned && map.querySelectorAll('.rv-row').length > 0) {
      boardPositioned = true;
      centre = { x: 0.5, y: 0.5 };
    } else if (opts && opts.keepCentre) {
      centre = {
        y: sc.scrollHeight > sc.clientHeight
          ? (sc.scrollTop + sc.clientHeight / 2) / sc.scrollHeight : 0.5,
        x: sc.scrollWidth > sc.clientWidth
          ? (sc.scrollLeft + sc.clientWidth / 2) / sc.scrollWidth : 0.5,
      };
    }

    // ── Fit the HEIGHT too, in 'full' mode ────────────────────────────────
    // The original fitted width only, and a board is 13 rows — 1,664px — tall.
    // In any normally-proportioned window (1280x720: 1,244px of width, 689px of
    // height) the width fit returned 1, and everything below the space ambit
    // fell off the bottom. The container does scroll, but nothing said so, and
    // the ambit a raid is ABOUT — land, where the ore bunkers and the extractor
    // sit — was the part you could not see.
    //
    // 'zoom' does NOT fit at all — see quantiseScale: it snaps up to a whole
    // multiple and pans, which is what the game itself does.
    if (fitMode() === 'full') {
      // The usable band, MEASURED rather than derived from clientHeight minus
      // guesses. The collapsed log bar floats over the board (so the map gets
      // the full window height), and the scroll box carries its own vertical
      // padding — subtracting a flat 8px for one and the bar's height for the
      // other still left the last row 5px behind the bar, in the one mode
      // whose whole job is showing every row.
      //
      // The gap between the scroll box's top edge and whatever bounds the
      // bottom accounts for both at once, whatever their values.
      // The scroll box's CONTENT height — its client box less its own padding.
      // Every earlier attempt measured around this (clientHeight minus a
      // guessed 8px; the gap to the bar; the distance from the board's top) and
      // each missed one of the two 16px paddings, leaving the last row clipped
      // by a few pixels. The padding is the thing actually in the way, so read
      // it rather than infer it.
      var cs = getComputedStyle(sc);
      var padY = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
      var availH = Math.max(0, (sc.clientHeight || 0) - padY);
      if (availH > 0) {
        // Natural height DERIVED, not measured. The obvious approach — set
        // zoom to 1, read scrollHeight, put it back — does not work here:
        // WebKit relayouts `zoom` asynchronously, so the read returns the
        // still-zoomed height and the fit comes out far too large (measured:
        // 0.43 where 0.27 was needed, leaving 303px hanging behind the log).
        //
        // Rows are a whole number of 128px tiles, exactly like the columns the
        // width fit already counts, so the height is arithmetic.
        var rows = map.querySelectorAll('.rv-row').length;
        var naturalH = rows * 128;
        if (naturalH > 0) scale = Math.min(scale, availH / naturalH);
      }
    }

    scale = quantiseScale(scale, fitMode() === 'zoom');
    map.style.zoom = scale;

    // ── Correct, don't guess ───────────────────────────────────────────────
    // The height fit has to allow for chrome the map does not own — the log
    // bar, row padding, the ambit gutter — and a hard-coded allowance is a
    // guess that was wrong by 23px, leaving the bottom of the water ambit
    // clipped in the very mode whose job is to show everything. Measure what
    // actually overflowed and shrink by exactly that ratio, once.
    if (fitMode() === 'full' && sc.scrollHeight > sc.clientHeight && sc.scrollHeight > 0) {
      var corrected = quantiseScale(scale * (sc.clientHeight / sc.scrollHeight), false);
      if (corrected > 0 && corrected < scale) {
        scale = corrected;
        map.style.zoom = scale;
      }
    }

    if (centre != null) {
      // After the reflow the scrollable extent has changed; put the same
      // fraction of the board back under the middle of the viewport.
      var restore = function () {
        var top = centre.y * sc.scrollHeight - sc.clientHeight / 2;
        var left = centre.x * sc.scrollWidth - sc.clientWidth / 2;
        sc.scrollTop = Math.max(0, Math.min(sc.scrollHeight - sc.clientHeight, top));
        sc.scrollLeft = Math.max(0, Math.min(sc.scrollWidth - sc.clientWidth, left));
      };
      restore();
      // `zoom` relayouts asynchronously in WebKit, so the first read can be of
      // the OLD extent; settle on the next frame.
      if (window.requestAnimationFrame) window.requestAnimationFrame(restore);
    }
  }

  /* The backdrop beside a board narrower than the window (`win=1`). It is the
   * board's own art, made the way the board's cells are: every row carries, on
   * each side, a run of whole tiles of the art that row repeats (`--rv-bleed`,
   * the same `middle` tiles its columns show), the same size and the same
   * background rules as a cell, anchored to the row's own edge and cut where
   * the window ends. So it has the row's height, the row's place and the
   * board's scale by construction, at every step, size and scroll position.
   * `side` is the room each side, in the board's pixels (before its zoom). */
  function layBackdrop(map, side) {
    side = side > 0 ? side : 0;
    var n = Math.min(64, Math.ceil(side / 128));
    Array.prototype.forEach.call(map.querySelectorAll('.rv-row'), function (row) {
      var had = row.querySelectorAll(':scope > .rv-bleed');
      if (!n) { Array.prototype.forEach.call(had, function (b) { b.remove(); }); return; }
      var art = row.style.getPropertyValue('--rv-bleed') || 'none', under = row.style.getPropertyValue('--rv-bleed-bg') || 'transparent';
      ['l', 'r'].forEach(function (k, i) {
        var box = had[i];
        if (!box) { box = el('div', 'rv-bleed rv-bleed-' + k); box.setAttribute('aria-hidden', 'true'); row.appendChild(box); }
        while (box.childNodes.length > n) box.removeChild(box.lastChild);
        while (box.childNodes.length < n) {
          var t = el('div', 'rv-bleed-tile');
          t.style.backgroundImage = art; t.style.backgroundColor = under;
          box.appendChild(t);
        }
        box.style.width = side + 'px';
      });
    });
    // The fog runs on to the window's edge.
    var fog = map.querySelector('.rv-fog');
    if (fog) { fog.style.width = 'auto'; fog.style.right = (-side) + 'px'; }
    map.setAttribute('data-bleed', String(n));
  }

  /* The map window: no fit. The step the window chose, at the HUD's own tier;
   * the board pans in whatever it overflows. A quiet planet opens on the top of
   * the board (space, air and land at half size) with the board centred; the
   * strips beside a board narrower than the window continue its backdrop. */
  function setWindowScale(map, sc, opts) {
    if (!(sc.clientWidth > 0)) return;      // not laid out yet (or headless)
    var scale = winStep * hudTier();
    var first = !boardPositioned && map.querySelectorAll('.rv-row').length > 0;
    var centre = null;
    if (first) { boardPositioned = true; centre = { x: 0.5, y: 0 }; }
    else if (opts && opts.keepCentre) {
      centre = {
        y: sc.scrollHeight > sc.clientHeight ? (sc.scrollTop + sc.clientHeight / 2) / sc.scrollHeight : 0,
        // Coming from a board that fitted the width: with fog over the far side
        // the owner's own columns take the middle, else the board's middle does.
        x: sc.scrollWidth > sc.clientWidth ? (sc.scrollLeft + sc.clientWidth / 2) / sc.scrollWidth
          : (map.querySelector('.rv-fog') ? 2.5 / Math.max(boardCols, 1) : 0.5),
      };
    }
    map.style.zoom = scale;
    var edgeRow = 128 * scale, UNIT = 'px';
    sc.style.paddingTop = Math.max(0, Math.round(winInset.top - edgeRow)) + UNIT;
    sc.style.paddingBottom = Math.max(0, Math.round(winInset.bottom - edgeRow)) + UNIT;
    // The backdrop each side needs, in the board's own pixels: exactly what is
    // spare, so it never makes the view scrollable.
    var spare = sc.clientWidth - boardCols * 128 * scale;
    layBackdrop(map, spare > 0 ? spare / 2 / scale : 0);
    if (centre) {
      var restore = function () {
        sc.scrollTop = first ? 0 : Math.max(0, Math.min(sc.scrollHeight - sc.clientHeight, centre.y * sc.scrollHeight - sc.clientHeight / 2));
        sc.scrollLeft = Math.max(0, Math.min(sc.scrollWidth - sc.clientWidth, centre.x * sc.scrollWidth - sc.clientWidth / 2));
        // A selection stays whole in view across a change of step.
        if (opts && opts.keep && state.selectedId) keepInView(state.selectedId);
        tellView();
      };
      restore();
      if (window.requestAnimationFrame) window.requestAnimationFrame(restore);
    }
    tellView();
  }

  /* Open on the structs (redesign D, proposals/planet-map.md). The first fit
   * centres the BOARD, and in 'zoom' mode the board's middle is mostly the air
   * band's clouds: a raid window opened on sky with every struct off-screen.
   * Once, after the first snapshot has placed its structs, put the occupied
   * cells (folded bands aside: their words already show) under the middle of
   * the view. In 'full' mode everything already fits and nothing moves. */
  var openFocused = false;
  var RAID_LIVE = { initiated: 1, ongoing: 1, shieldsVulnerable: 1 };
  function occupiedRect() {
    var u = null;
    Object.keys(state.structsById || {}).forEach(function (id) {
      var m = document.getElementById(domId('slot', id));
      if (!m || (m.closest && m.closest('.rv-fold'))) return;
      var b = m.getBoundingClientRect();
      if (!b || (!b.width && !b.height)) return;
      u = u ? { top: Math.min(u.top, b.top), bottom: Math.max(u.bottom, b.bottom), left: Math.min(u.left, b.left), right: Math.max(u.right, b.right) }
        : { top: b.top, bottom: b.bottom, left: b.left, right: b.right };
    });
    return u;
  }
  function focusOnOpen() {
    if (openFocused) return;
    if (WIN && !RAID_LIVE[(state.snapshot || {}).raid_status]) { openFocused = true; return; }
    var map = document.getElementById('rv-map'), sc = document.getElementById('rv-scroll');
    if (!map || !sc || !map.querySelectorAll('.rv-row').length) return;
    if (!Object.keys(state.structsById || {}).length) return;   // nothing placed yet
    openFocused = true;
    var put = function () {
      var u = occupiedRect();
      if (!u) return;
      // The view is placed: a first fit that runs later (a window laid out
      // after its first snapshot) must not re-centre it on the sky.
      boardPositioned = true;
      var box = sc.getBoundingClientRect();
      var cy = (u.top + u.bottom) / 2 - box.top + sc.scrollTop;
      var cx = (u.left + u.right) / 2 - box.left + sc.scrollLeft;
      // A group taller than the view keeps its top in view, not its middle.
      var top = (u.bottom - u.top) > sc.clientHeight ? u.top - box.top + sc.scrollTop : cy - sc.clientHeight / 2;
      sc.scrollTop = Math.max(0, Math.min(sc.scrollHeight - sc.clientHeight, top));
      sc.scrollLeft = Math.max(0, Math.min(sc.scrollWidth - sc.clientWidth, cx - sc.clientWidth / 2));
    };
    put();
    // `zoom` relayouts asynchronously in WebKit (see setBoardScale): settle
    // after the first fit's own restore has run.
    if (window.requestAnimationFrame) window.requestAnimationFrame(put);
  }

  /* Snap a raw scale to something that paints cleanly.
   *
   * `fill` = 'zoom' mode: snap UP to a whole multiple and let the board pan.
   * This is the game's own behaviour (its CSS jumps to scale(2), then scale(4),
   * and pans) and it is the only way to both fill the window and keep pixel art
   * sharp. Two wrong turns got here:
   *
   *   · floor to an integer — 1.53 became 1, stranding a 1,152px board in an
   *     1,800px window with 36% of the width as black bars;
   *   · take the fraction — filled the window, but 1.53x resamples every sprite
   *     onto a non-integer pixel grid, which is exactly the blur pixel art is
   *     drawn to avoid.
   *
   * Snapping UP (ceil) does neither: 1.53 becomes 2, the board is larger than
   * the viewport, and the overflow pans. No bars, no resampling.
   *
   * SHRINKING is different — below 1x there is no whole multiple to snap to, so
   * the fraction is quantised to make one tile a whole number of DEVICE pixels,
   * which is what stops seams appearing between tiles. */
  function quantiseScale(scale, fill) {
    if (fill) {
      return Math.max(1, Math.ceil(scale));                   // whole multiples, pan the rest
    }
    if (scale >= 1) {
      return Math.max(1, Math.floor(scale));                  // crisp integers up
    } else {
      // Shrinking needs a fraction, but an ARBITRARY fraction paints hairlines
      // between tiles: at zoom 0.75434 a 128px cell becomes 96.555px, so cell
      // boundaries land mid-device-pixel and each box antialiases its own edge
      // against the next. The cells meet exactly in layout (measured gap: 0) —
      // the seam is pure rasterisation, which is why only SOME boundaries show
      // one, depending where each lands in the pixel grid.
      //
      // Quantise so one tile is a whole number of DEVICE pixels; every boundary
      // then falls on the grid and no edge needs blending. Floor rather than
      // round so the board can never grow past the space measured for it.
      var dpr = window.devicePixelRatio || 1;
      var tileDevicePx = Math.max(1, Math.floor(128 * scale * dpr));
      return Math.max(0.2, tileDevicePx / (128 * dpr));
    }
    // (unreachable — both branches return)
    // The board's left edge can still land on a half device pixel, because
    // `margin: 0 auto` centres on whatever space is left over. That is fine:
    // it offsets every boundary by the SAME fraction, so the tiles stay in
    // phase with each other and the seam is uniform rather than appearing at
    // scattered boundaries. Correcting it via margin was tried and is worse —
    // an explicit margin-left cancels the auto centring and slams the board
    // against the padding edge.
  }

  /* Build the whole board for a snapshot. Returns the anchor map. */
  function buildGrid(snap) {
    var cols = buildColumns(snap.slots, !!snap.sim);
    var map = document.getElementById('rv-map');
    map.innerHTML = '';
    anchors = {};
    tileAnchors = {};

    var slots = snap.slots || {};
    // A missing count means the backend could not read it — treat as the full
    // drawn capacity rather than zero, or every planetary cell would render
    // blocked. An explicit 0 stays 0 (that ambit has no slots).
    function slotsFor(a) {
      var v = slots[a];
      return v == null ? ROWS_PER_AMBIT * DEFAULT_COL_COUNTS[COL.DEF_PLAN] : Number(v);
    }
    var prevAmbit = '';
    // ── P5-M (Map, DESIGN §5e): four bands always. A band the raid can't reach
    // folds to one strip of its structs; a band with no slots and no structs
    // keeps only its seam row. Each band is one grid row (raidview-map.js). ──
    var bandPlan = (window.RaidMap && window.RaidMap.bandPlan) ? window.RaidMap.bandPlan(snap) : null;
    var ambits = AMBITS.filter(function (a) {
      // The game maps only ambits with slots; every current planet has all
      // four, but a zero-slot ambit must not draw an empty band.
      return snap.sim || bandPlan || slotsFor(a) > 0;
    });

    ambits.forEach(function (ambit) {
      map.appendChild(transitionRow(cols, prevAmbit, ambit));
      prevAmbit = ambit;
      var mode = bandPlan ? bandPlan[ambit] : 'full';
      if (mode === 'fold') { map.appendChild(window.RaidMap.foldStrip(ambit, snap)); return; }
      var bandNode = el('div', 'rv-amb ' + ambit + (mode === 'seam' ? ' rv-seam' : ''));
      bandNode.setAttribute('data-ambit', ambit);
      map.appendChild(bandNode);
      if (mode === 'seam') return;
      // ── /P5-M ──

      for (var r = 0; r < ROWS_PER_AMBIT; r++) {
        var rowNode = el('div', 'rv-row');
        rowNode.style.setProperty('--rv-bleed', 'url("' + tileUrl(ambit, r === 0 ? 1 : 3, 'middle') + '")');
        rowNode.style.setProperty('--rv-bleed-bg', AMBIT_BG[ambit] || 'transparent');
        if (r === 0) {
          var band = el('div', 'rv-band');
          band.appendChild(el('span', 'sui-text-label', ambit));
          rowNode.appendChild(band);
        }
        for (var c = 0; c < cols.length; c++) {
          rowNode.appendChild(cell(cols, slotsFor, ambit, r, c));
        }
        bandNode.appendChild(rowNode);
      }
    });
    map.appendChild(transitionRow(cols, prevAmbit, ''));
    boardCols = cols.length;
    renderFogOfWar(cols);
    setBoardScale();
    return anchors;
  }

  /* FOG OF WAR — the game's `MapFogOfWarComponent`, same condition and same
   * art. It covers everything from the DIVIDER to the right edge whenever
   * there is no attacker present (`shouldDisplayFogOfWar()`: no attacker and a
   * defender perspective). Without it an idle planet reads as though the
   * attacker half were simply empty, when in fact the game hides it.
   *
   * Drawn as a sibling overlay inside #rv-map so it scales with the board's
   * own zoom and needs no per-row participation. */
  function renderFogOfWar(cols) {
    var map = document.getElementById('rv-map');
    if (!map) return;
    var existing = map.querySelector('.rv-fog');
    if (existing) existing.remove();

    var raiding = (state.snapshot && state.snapshot.raiding_fleet) || state.raidingFleet;
    if (raiding) return;                        // an attacker is here: no fog

    var dividerIndex = cols.indexOf(COL.DIVIDER);
    if (dividerIndex < 0) return;
    var fog = el('div', 'rv-fog');
    fog.style.left = (dividerIndex * 128) + 'px';
    fog.style.width = ((cols.length - dividerIndex) * 128) + 'px';
    var edge = el('div', 'rv-fog-edge');
    var body = el('div', 'rv-fog-body');
    fog.appendChild(edge);
    fog.appendChild(body);
    map.appendChild(fog);
  }

  /** A slot the planet does not have. Selectable like any other tile — the
   * game gives it its own tile type and the `icon-blocked` property icon —
   * but it never anchors a struct. */
  function blockedCell(n, key, ambit, side) {
    tileAnchors[key] = n;
    n.addEventListener('click', function () {
      selectTile({ key: key, icon: TILE_ICON.BLOCKED, label: ambit, side: side });
    });
    return n;
  }

  function cell(cols, slotsFor, ambit, row, colIndex) {
    var colType = cols[colIndex];
    var n = el('div', 'rv-cell');

    // Terrain everywhere, divider included — continuity is the point.
    n.style.backgroundColor = AMBIT_BG[ambit] || 'transparent';
    n.style.backgroundImage = 'url("' + tileUrl(ambit, row === 0 ? 1 : 3, hPosOf(colIndex, cols.length)) + '")';

    if (colType === COL.DIVIDER) return n;

    var side = colIndex < cols.indexOf(COL.DIVIDER) ? 'defender' : 'attacker';
    var key = null;
    var tileIcon = null;

    if (colType === COL.DEF_CMD || colType === COL.ATK_CMD) {
      // One usable command slot per side per ambit (always slot 0); the
      // second row is blocked, exactly as createCommandSlotTracker deals it.
      if (row === 0) {
        key = 'cmd|' + side + '|' + ambit;
        tileIcon = TILE_ICON.COMMAND;
      } else {
        n.appendChild(blockedMarker(ambit));
        return blockedCell(n, 'cmdblk|' + side + '|' + ambit, ambit, side);
      }
    } else if (colType === COL.DEF_PLAN) {
      var pslot = slotAt(cols, COL.DEF_PLAN, row, colIndex);
      if (pslot >= slotsFor(ambit)) {
        n.appendChild(blockedMarker(ambit));
        return blockedCell(n, 'planblk|' + ambit + '|' + pslot, ambit, side);
      }
      key = 'plan|' + ambit + '|' + pslot;
      tileIcon = TILE_ICON.PLANETARY_SLOT;
      // The beacon renders whether or not the slot is occupied — the game's
      // marker layer never consults occupancy, and the struct simply draws
      // over it. That IS the platform a water struct appears to stand on.
      n.appendChild(beaconMarker(ambit));
    } else {
      var fslot = slotAt(cols, colType, row, colIndex);
      key = 'fleet|' + side + '|' + ambit + '|' + fslot;
      tileIcon = TILE_ICON.FLEET;
    }

    // The attacker's half is the enemy's ground; the game swaps in the
    // enemy-territory icon for it (`getPropertyIconForTileType`, align right).
    if (side === 'attacker') tileIcon = TILE_ICON.ENEMY_TERRITORY;

    // The mount a struct renders into. Right-side mounts are mirrored so
    // raiders face the planet (.map-struct-layer-tile.mod-side-right).
    var mount = el('div', 'rv-mount' + (side === 'attacker' ? ' rv-flip' : ''));
    n.appendChild(mount);
    anchors[key] = mount;
    tileAnchors[key] = n;

    // Selecting the EMPTY tile. A struct's own mount stops the event before it
    // reaches here, so an occupied tile still selects the struct.
    n.addEventListener('click', function () {
      if (targetTile({ key: key, side: side, label: ambit })) return;
      selectTile({ key: key, icon: tileIcon, label: ambit, side: side });
    });
    return n;
  }

  /* Does a mount hold a struct? The pending-build indicator that a sent
   * build paints there is not one — the tile stays free until the chain
   * materialises the struct. */
  function occupied(mount) {
    return !!(mount && mount.querySelector && mount.querySelector('.rv-struct-wrap'));
  }

  /* Mount every struct into its anchor. Returns how many had nowhere to go
   * (e.g. a third attacker command ship in one ambit — the game's own board
   * cannot seat that either). */
  function placeStructs(structs) {
    var unplaced = 0;
    (structs || []).forEach(function (s) {
      // P5-M: a struct in a folded band is drawn as text in the fold strip.
      if (window.RaidMap && window.RaidMap.isFolded(s)) return;
      var mount = anchors[anchorKeyFor(s)];
      if (!mount) { unplaced++; return; }
      if (occupied(mount)) { unplaced++; return; } // seat taken
      // The struct the pending build was waiting for has arrived.
      var pendingBox = mount.querySelector('.rv-pending');
      if (pendingBox) pendingBox.remove();
      mount.appendChild(structNode(s));
      // Selecting a struct opens its readout. The game's tile-selection layer
      // exists to choose a target for an ACTION; here the same gesture is
      // worth keeping for the INFORMATION it surfaces — what this thing is,
      // how hurt it is, whether it is online — which a spectator otherwise
      // has no way to ask for.
      mount.addEventListener('click', function (e) {
        // Beat the cell's empty-tile handler underneath.
        e.stopPropagation();
        if (targetStruct(s)) return;
        selectStruct(s.id);
      });
    });
    // A rebuild replaces every mount, so re-apply the ring to whatever is
    // still selected rather than silently dropping the selection.
    if (state.selectedId) applySelection(state.selectedId);
    // P5-M: grid roles, slot names, ordinal chips and `+N` over the new mounts.
    if (window.RaidMap) window.RaidMap.decorate();
    return unplaced;
  }

  /* ── Status indicators ─────────────────────────────────────────────────
   * Which icons a unit shows is FOCUS-DEPENDENT. From the Structs Design
   * System, "Unit Tile → Status Indicators":
   *
   *   Defended  — with nothing in focus, show on every defended unit;
   *               with a unit in focus, only on the unit the SELECTION guards.
   *   Defender  — with nothing in focus, show on every defending unit;
   *               with a unit in focus, only on the unit guarding the SELECTION.
   *   Destroyed — only when that tile is in focus.
   *   Stealth   — friendly: always. (Enemy visibility depends on what the
   *               selected unit can see, which a spectator cannot compute, so
   *               hidden enemies keep the half-opacity treatment instead.)
   *
   * The same document adds: "Reaction indicators supersede status indicators.
   * Status indicators should be hidden when a reaction indicator is active" —
   * so nothing is drawn while a combat animation is playing.
   */
  /** Ids of the structs currently guarding `s` — the game's
   * `Struct.defending_struct_ids`, which it gets from the API and we derive
   * from the inverse relation we already carry (`protects`). */
  function defendersOf(s) {
    var out = [];
    if (!s) return out;
    Object.keys(state.structsById).forEach(function (id) {
      if (state.structsById[id].protects === s.id) out.push(id);
    });
    return out;
  }

  /** Which indicators may show on `s` given the current selection.
   *
   * Ported from `MapStructHUDLayerComponent.getVisibleStatusIndicators`
   * (structs-webapp `8c4e0149`, "Contextual status indicators based on struct
   * selection"). With nothing selected — or on the selected struct itself —
   * everything shows. On every OTHER struct, a selection suppresses the
   * self-describing indicators (destroyed, offline) and leaves only the two
   * that describe a RELATIONSHIP TO THE SELECTION:
   *
   *   defended  → the struct the selection is guarding
   *   defending → the structs that are guarding the selection
   *
   * so picking a unit turns the board into a diagram of its defence web
   * instead of a wall of unrelated badges. */
  function visibleIndicators(s, sel) {
    if (!sel || s.id === sel.id) {
      return { destroyed: true, offline: true, defended: true, defending: true };
    }
    return {
      destroyed: false,
      offline: false,
      defended: s.id === sel.protects,
      defending: defendersOf(sel).indexOf(s.id) >= 0
    };
  }

  function badgesFor(s) {
    // A reaction supersedes these. On a live raid the whole board's indicators
    // step aside for the sequence — fights are sparse. The simulator animates
    // most of the time, and the board-wide blackout hid every wreck and guard
    // icon for most of a battle, so there only the tile acting steps aside.
    if (playing) {
      if (params.sim !== '1') return [];
      if (currentEvent && !currentEvent._ending && currentEvent.structId === s.id) return [];
    }
    var sel = state.selectedId ? state.structsById[state.selectedId] : null;
    var vis = visibleIndicators(s, sel);
    var out = [];
    // Each indicator is contextual visibility AND the struct's own state, in
    // the game's own order and with its own predicates: destroyed wins over
    // everything, offline additionally requires the struct to be BUILT, and
    // both defence icons are suppressed on wreckage.
    if (vis.destroyed && s.destroyed) out.push('sui-icon-destroyed');
    // The game splits two conditions we used to conflate: energy-deactivated
    // = this struct is switched off; no-power = the OWNER's whole grid is
    // overloaded. A spectator can't read a foreign player's power budget, so
    // only the first is shown (the game's own icon for exactly this state).
    if (vis.offline && !s.destroyed && s.built !== false && s.online === false) {
      out.push('sui-icon-energy-deactivated');
    }
    // `sui-icon-no-power` = the OWNER's grid is overloaded
    // (renderIndicatorIsOverloaded). Known for either combatant since the
    // snapshot carries `Player.isOverloaded()`, and for controlled players
    // from the roster; unknown owners simply never show it.
    if (vis.offline && !s.destroyed && s.built !== false && s.online !== false && overloaded(s.owner)) {
      out.push('sui-icon-no-power');
    }
    if (vis.defended && !s.destroyed && s.defended) out.push('sui-icon-defended');
    if (vis.defending && !s.destroyed && !!s.protects) out.push('sui-icon-defending');
    // No stealth badge: the game's indicator layer has only these four, and a
    // hidden struct is already shown at half opacity (`.rv-stealth`), which is
    // how the real client says it.
    return out;
  }

  function paintBadges(s) {
    var host = document.getElementById(domId('badges', s.id));
    if (!host) return;
    host.innerHTML = '';
    badgesFor(s).forEach(function (cls) {
      host.appendChild(el('i', 'sui-icon ' + cls + ' sui-icon-sm'));
    });
  }

  /** Repaint every tile's indicators — focus changed, or a sequence ended. */
  function repaintAllBadges() {
    Object.keys(state.structsById).forEach(function (id) {
      paintBadges(state.structsById[id]);
    });
  }

  /* ── Defence web overlay ──────────────────────────────────────────────────
   * The game expresses defend relations as paired badges gated on selection;
   * we keep that, and additionally DRAW the web: select a struct and lines
   * connect it to its defenders and to the struct it protects. Spectators
   * read a defence layout at a glance instead of hunting badge pairs.
   *
   * The SVG lives INSIDE #rv-map, so it inherits the board zoom and its
   * coordinates are plain layout pixels — no rescale on zoom or scroll. It is
   * rebuilt on selection change and after every grid rebuild (applySelection
   * runs in both paths). */
  function tileCenter(structId, map) {
    var node = document.getElementById(domId('slot', structId));
    // Membership by contains(), not by requiring the offsetParent walk to end
    // at the map: the map IS an offsetParent ancestor in a real browser
    // (position:relative), but jsdom has no layout and its chain is null —
    // this way the overlay stays assertable in the harness.
    if (!node || !map.contains(node)) return null;
    var x = node.offsetWidth / 2, y = node.offsetHeight / 2;
    var n = node;
    while (n && n !== map) {
      x += n.offsetLeft; y += n.offsetTop;
      n = n.offsetParent;
    }
    return { x: x, y: y };
  }
  var SVG_NS = 'http://www.w3.org/2000/svg';
  function renderDefendWeb(s) {
    var old = document.getElementById('rv-defweb');
    if (old) old.remove();
    if (!s || s.destroyed) return;
    var map = document.getElementById('rv-map');
    if (!map) return;
    var links = [];
    defendersOf(s).forEach(function (id) {
      links.push({ from: id, to: s.id });        // defenders → selected
    });
    if (s.protects && state.structsById[s.protects]) {
      links.push({ from: s.id, to: s.protects }); // selected → its ward
    }
    if (!links.length) return;
    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('id', 'rv-defweb');
    svg.setAttribute('class', 'rv-defweb' + (s.side === 'attacker' ? ' rv-defweb-enemy' : ''));
    svg.setAttribute('width', map.scrollWidth);
    svg.setAttribute('height', map.scrollHeight);
    links.forEach(function (l) {
      var a = tileCenter(l.from, map), b = tileCenter(l.to, map);
      if (!a || !b) return;
      var line = document.createElementNS(SVG_NS, 'line');
      line.setAttribute('x1', a.x); line.setAttribute('y1', a.y);
      line.setAttribute('x2', b.x); line.setAttribute('y2', b.y);
      svg.appendChild(line);
      // A dot marks the DEFENDING end, so direction reads without arrowheads.
      var dot = document.createElementNS(SVG_NS, 'circle');
      dot.setAttribute('cx', a.x); dot.setAttribute('cy', a.y);
      dot.setAttribute('r', 5);
      svg.appendChild(dot);
    });
    if (svg.childNodes.length) map.appendChild(svg);
  }

  /* ── Selection ─────────────────────────────────────────────────────────── */

  var requestedStruct = new URLSearchParams(location.hash.slice(1)).get('struct');
  if (!/^5-[0-9]{1,9}$/.test(requestedStruct)) requestedStruct = null;

  function showStruct(id) {
    if (!/^5-[0-9]{1,9}$/.test(id)) return;
    requestedStruct = id;
    if (state.snapshot) revealRequestedStruct();
  }

  function revealRequestedStruct() {
    var id = requestedStruct;
    if (!id) return;
    requestedStruct = null;
    cancelPending();
    closePopover();
    state.selectedTile = null;
    state.selectedId = state.structsById[id] ? id : null;
    applySelection(state.selectedId);
    if (window.RaidMap) window.RaidMap.syncSelection();
    if (!state.selectedId) {
      note('Struct ' + id + ' is no longer on this map.', 'sui-mod-warning', { stays: true });
      focusOnOpen();
      return;
    }
    openFocused = true;
    boardPositioned = true;
    if (window.RaidMap) window.RaidMap.focusStruct(id);
  }

  function selectStruct(id) {
    if (state.popover) closePopover();
    state.selectedTile = null;
    state.selectedId = (state.selectedId === id) ? null : id;  // click again to clear
    applySelection(state.selectedId);
    if (window.RaidMap) window.RaidMap.syncSelection();   // P5-M: aria-selected, the tab stop
  }

  /** An EMPTY tile is selectable too — the Design System's Action Chunk has a
   * documented empty-tile form ("LAND", the tile-type icon, no button group),
   * and without it half the board is inert to the pointer in a way the game's
   * map is not. `info` is `{key, icon, label, side}`. */
  function selectTile(info) {
    if (state.popover) closePopover();
    state.selectedId = null;
    var same = state.selectedTile && state.selectedTile.key === info.key;
    state.selectedTile = same ? null : info;
    applySelection(null);
    if (window.RaidMap) window.RaidMap.syncSelection();   // P5-M
  }

  // The page that frames this map (the map window, the Simulator) follows the
  // selection, so it is told what is selected. Ids only, same
  // origin only, and only when the selection actually changed.
  var toldSelection;
  function tellSelection(id) {
    if (params.embed !== '1' || !window.parent || window.parent === window) return;
    var tile = !id && state.selectedTile ? String(state.selectedTile.key || '') : null;
    var key = (id || '') + '|' + (tile || '');
    if (key === toldSelection) return;
    toldSelection = key;
    var origin = String(location.origin || '');
    try { window.parent.postMessage({ type: 'rv-select', struct: id || null, tile: tile }, origin === 'null' || !origin ? '*' : origin); } catch (e) { /* gone */ }
  }

  function applySelection(id) {
    tellSelection(id && state.structsById[id] ? id : null);
    // Clear any previous ring.
    var old = document.querySelectorAll('.rv-focus-ring');
    for (var i = 0; i < old.length; i++) old[i].remove();
    var oldTile = document.querySelectorAll('.rv-cell.rv-tile-selected');
    for (var t = 0; t < oldTile.length; t++) {
      oldTile[t].classList.remove('rv-tile-selected', 'rv-enemy-side');
    }

    var s = id ? state.structsById[id] : null;
    renderDefendWeb(s);
    if (!s) {
      keptInView = null;
      state.selectedId = null;
      repaintAllBadges();
      var tile = state.selectedTile;
      if (!tile) {
        showInfo('def', null);
        showInfo('atk', null);
        return;
      }
      var cellNode = tileAnchors[tile.key];
      if (cellNode) {
        cellNode.classList.add('rv-tile-selected');
        if (tile.side === 'attacker') cellNode.classList.add('rv-enemy-side');
      }
      var tside = tile.side === 'attacker' ? 'atk' : 'def';
      showInfo(tside, { tile: tile });
      showInfo(tside === 'def' ? 'atk' : 'def', null);
      return;
    }
    var wrap = document.getElementById(domId('slot', id));
    if (wrap) {
      // In the map window the bracket is by relation (yours and your guild's
      // friendly, anyone else's enemy); elsewhere by the side of the board.
      var hostile = themeOf(s.side) === 'enemy';
      var ring = el('div', 'rv-focus-ring map-tile-selection-tile ' + (hostile ? 'rv-enemy focus-enemy' : 'rv-friendly focus-friendly'));
      wrap.appendChild(ring);
    }
    // Indicator visibility is focus-dependent, so a selection change rewrites
    // every tile's icons, not just this one's.
    repaintAllBadges();
    // The readout appears on the side that owns the struct, which is where a
    // player's own HUD would show it.
    var side = s.side === 'attacker' ? 'atk' : 'def';
    showInfo(side, { struct: s });
    showInfo(side === 'def' ? 'atk' : 'def', null);
    // A fresh selection is brought whole into view; a repaint of the same one
    // (a snapshot, a charge tick) leaves the camera where the player put it.
    if (WIN && keptInView !== id) { keptInView = id; keepInView(id); }
  }
  var keptInView = null;

  /* ── Acting ──────────────────────────────────────────────────────────────
     The game's map lets the player act from the action bar; this view does
     the same for any struct owned by a player this install can sign for
     (the primary, or a virtual player). The message is the one the game's
     signer sends, signed as the OWNER through mcp_struct_act, so the owner's
     charge is what is spent. Availability follows ActionBarComponent's
     isActionAvailable: owned, online state matching, charge sufficient. */
  function controls(s) { return !!(s && s.owner && state.controlled[s.owner]); }
  /* A player's charge as this window best knows it: zero if they acted
   * since the last snapshot, else the snapshot's figure for the owner or the
   * raider, else the roster's (a controlled third party). */
  /* ChargeCalculator.calcCharge: blocks since the action after the last. */
  function chargeSince(lastAction) {
    if (lastAction == null || !(state.height > 0)) return null;
    return Math.max(0, state.height - (Number(lastAction) + 1));
  }
  function chargeOfPlayer(pid, fallback) {
    if (!pid) return fallback == null ? null : fallback;
    // Acted since the last snapshot: charge from that block, per heartbeat.
    if (state.chargeOverride[pid] != null) {
      var c = chargeSince(state.chargeOverride[pid].block);
      return c == null ? 0 : c;
    }
    // Known lastAction: derive it live, so the battery moves with the chain.
    var live = chargeSince(state.lastAction[pid]);
    if (live != null) return live;
    var snap = state.snapshot || {};
    if (pid === snap.owner && snap.owner_charge != null) return snap.owner_charge;
    if (pid === snap.raider_id && snap.raider_charge != null) return snap.raider_charge;
    var info = state.controlledInfo[pid];
    if (info && info.charge != null) return info.charge;
    return fallback == null ? null : fallback;
  }
  /* A block landed: the head moved, so every battery and every charge gate
   * may have. Cheap — the HUD repaint is a few nodes and the bar only
   * redraws while one is open. */
  function applyBlock(p) {
    // The simulator's battle clock rides on the heartbeat: elapsed time at
    // the moment it was sent, and whether it is running.
    if (p && p.clock_ms != null) {
      state.simClock = { ms: Number(p.clock_ms), running: !!p.running, at: Date.now() };
      paintSimClock();
    }
    if (p && p.fielded && typeof p.fielded === 'object') {
      simBeatFielded = p.fielded;
      paintSimStanding();
    }
    var h = Number(p && p.height) || 0;
    if (!(h > state.height)) return;
    state.height = h;
    renderHeader();
    refreshBar();
    if (window.RaidMap) window.RaidMap.render();          // P5-M: the race readout moves per block
  }
  function paintSimClock() {
    var c = state.simClock, n = document.getElementById('rv-clock');
    if (!c || !n) return;
    var sec = Math.floor((c.ms + (c.running ? Date.now() - c.at : 0)) / 1000);
    n.textContent = String(Math.floor(sec / 60)).padStart(2, '0') + ':' + String(sec % 60).padStart(2, '0');
  }
  if (params.sim === '1') setInterval(paintSimClock, 250);
  /* The simulator's standing: each side's structs as the game counts them
   * (PlanetCardComponent's deployed-structs resource) — "standing/fielded",
   * the viewer's beside the clock, the enemy's in the enemy panel. The board
   * is already drawn from the viewer's side (a live guest's is mirrored), so
   * `defender` is always "you". A destroyed struct leaves the chain a few
   * blocks later and a defeated fleet leaves the map, so every struct seen
   * is remembered: fielded counts them all, standing all but the destroyed.
   * A heartbeat that carries the host's own `fielded` (by player id) covers
   * a watcher who joined after the first losses were swept. */
  var simSeen = {}, simDead = {}, simBeatFielded = null;
  function paintSimStanding() {
    if (params.sim !== '1') return;
    var snap = state.snapshot;
    if (!snap) return;
    Object.keys(state.structsById).forEach(function (id) {
      var s = state.structsById[id];
      if (s.side === 'defender' || s.side === 'attacker') simSeen[id] = s.side;
      if (s.destroyed) simDead[id] = true;
    });
    var n = { defender: { standing: 0, fielded: 0 }, attacker: { standing: 0, fielded: 0 } };
    Object.keys(simSeen).forEach(function (id) {
      var side = n[simSeen[id]];
      side.fielded++;
      if (!simDead[id]) side.standing++;
    });
    if (simBeatFielded) {
      var mine = Number(simBeatFielded[snap.owner]), theirs = Number(simBeatFielded[snap.raider_id]);
      if (mine > n.defender.fielded) n.defender.fielded = mine;
      if (theirs > n.attacker.fielded) n.attacker.fielded = theirs;
    }
    setText('rv-sim-you-n', n.defender.standing + '/' + n.defender.fielded);
    setText('rv-sim-them-n', n.attacker.standing + '/' + n.attacker.fielded);
  }
  function chargeOf(s) { return chargeOfPlayer(s.owner); }
  /* `Player.isOverloaded()` for a player on this board: the snapshot's
   * answer for either combatant, the roster's for anyone else we control. */
  function overloaded(pid) {
    var snap = state.snapshot || {};
    if (pid && pid === snap.owner && snap.owner_overloaded != null) return !!snap.owner_overloaded;
    if (pid && pid === snap.raider_id && snap.raider_overloaded != null) return !!snap.raider_overloaded;
    var info = state.controlledInfo[pid];
    return !!(info && info.overloaded);
  }
  /* ActionBarComponent.isActionAvailable: ours, the right online state, no
   * lock held, the grid not overloaded (unless the action is the one that
   * relieves it), and charge at the level the action needs. */
  function canAct(s, cost, needOnline, requiresPower) {
    if (!controls(s) || s.destroyed) return false;
    if (s.built === false) return false;
    if (needOnline != null && (s.online !== false) !== needOnline) return false;
    if (isLocked(s.owner)) return false;
    if (requiresPower !== false && overloaded(s.owner)) return false;
    if (cost && !chargeSufficient(chargeOf(s), cost)) return false;
    return true;
  }
  /* The game's ActionBarLock.isLocked, per player: an action of theirs is
   * on its way to the chain and nothing else may be sent meanwhile. */
  function isLocked(pid) {
    return state.executing.has(pid);
  }
  /* Send one struct action as its owner. Locks the owner's bar until the
   * stream confirms it (`expect` describes the confirming state), spends
   * their charge locally, and reports the outcome in the notice strip. */
  function invokeAct(player, action, args, label, lock) {
    var T = window.__TAURI__;
    if (!T || !T.core) return Promise.resolve();
    if (!state.controlled[player]) {
      var unavailable = 'Player ' + player + ' is no longer in your roster.';
      note(unavailable, 'sui-mod-warning', { act: true, stays: true });
      return Promise.reject(new Error(unavailable));
    }
    if (isLocked(player)) return Promise.reject(new Error('Player ' + player + ' already has an action in progress.'));
    note(label + '…', 'sui-mod-secondary', { act: true, hold: true });
    lock = lock || {};
    var mine = {
      player: player, action: action, structId: lock.structId || (args && args.struct_id) || null,
      tileKey: lock.tileKey || null, label: label, expect: lock.expect || null, since: Date.now(),
    };
    mine.build = action === 'build' ? state.pendingBuilds[mine.tileKey] : null;
    state.executing.set(player, mine);
    refreshBar();
    return T.core.invoke('mcp_struct_act', { player: player, exactPlayer: true, action: action, args: args }).then(function (r) {
      var text = String(r || 'sent');
      // The façade answers in prose, and older builds answered a refusal
      // ("[vplayer 1] build failed: … cannot handle new load") as a success.
      // Read it as the refusal it is, whichever side forgot to.
      if (actTextIsFailure(text)) throw text;
      // Player words: the receipt's first line carries `[vplayer N]` and the
      // tx hash, which mean nothing at the table (the hash is kept below for
      // the settlement, and the act lands in the battle log).
      note(label + ' · sent', 'sui-mod-primary', { act: true, ttl: NOTE_SENT_MS });
      // The receipt names the tx; a settlement that later says it failed
      // (`raid-tx`) releases the lock by that hash.
      var m = /\btx ([0-9A-Fa-f]{16,})/.exec(text);
      if (m) {
        mine.tx = m[1].toUpperCase();
        state.pendingReceipts.set(mine.tx, mine);
        setTimeout(function () {
          if (state.pendingReceipts.get(mine.tx) === mine) state.pendingReceipts.delete(mine.tx);
        }, PENDING_BUILD_MAX_MS);
      }
      // A build's lock ends at the broadcast: the struct it makes arrives
      // with a later snapshot (the tile keeps its indicator until then), and
      // a chain rejection reaches the tile through `raid-tx`. Holding the bar
      // until the tile filled meant "Executing" for as long as the cache took
      // to learn the new struct — minutes, sometimes.
      if (mine.action === 'build' && state.executing.get(player) === mine) state.executing.delete(player);
      // The chain charges the player on inclusion; the bar says so now,
      // the way the game's optimistic last-action block does.
      if (lock.cost) {
        mine.block = state.height || 0;
        state.chargeOverride[player] = mine;
      }
      renderHeader();
      refreshBar();
      // A confirmation that never comes must not hold the bar for good.
      setTimeout(function () {
        if (state.executing.get(player) === mine) {
          state.executing.delete(player);
          note(label + ': no confirmation from the chain yet', 'sui-mod-warning', { act: true, stays: true });
          refreshBar();
        }
      }, EXECUTING_TIMEOUT_MS);
    }).catch(function (e) {
      /* The map window's ticket was put away: nothing was sent, and that is not a refusal. */
      if (String((e && e.message) || e) === 'Not sent.') note(label + ' · not sent', 'sui-mod-secondary', { act: true, ttl: NOTE_SENT_MS });
      else note(label + ' refused: ' + playerWords(e).slice(0, 160), 'sui-mod-destructive', { act: true, stays: true });
      if (state.executing.get(player) === mine) state.executing.delete(player);
      refreshBar();
      throw e;
    });
  }
  /* Mirror of `players::act_text_is_failure`: the only success shape is
   * "… submitted — tx …". */
  function actTextIsFailure(text) {
    var t = String(text || '').replace(/^\s+/, '');
    var lower = t.toLowerCase();
    return /^error:/i.test(t) || lower.indexOf('blocked:') === 0 || t.indexOf('No virtual player') === 0
      || t.indexOf('Virtual player has no on-chain id') === 0 || t.indexOf('Unknown ') === 0
      || lower.indexOf(' failed') >= 0 || lower.indexOf('refused') >= 0 || lower.indexOf('rejected') >= 0;
  }
  function act(s, action, args, label, lock) {
    // A refusal is already reported in the notice strip; the button's
    // caller has nothing more to do with it.
    return invokeAct(s.owner, action, args, label, Object.assign({ structId: s.id }, lock || {})).catch(function () {});
  }
  /* The frame (or snapshot) that answers the action in flight has landed:
   * release the lock. `expect` reads the struct's CURRENT state, so a
   * snapshot that already shows the end state settles it too. */
  function settleExecuting(hint) {
    var changed = false;
    state.executing.forEach(function (ex, player) {
      var done = false;
      if (hint && hint.attackerId && ex.action === 'attack' && hint.attackerId === ex.structId) done = true;
      else if (hint && hint.buildStarted && ex.action === 'build' && hint.player === player) done = true;
      else if (typeof ex.expect === 'function') {
        var s = ex.structId ? state.structsById[ex.structId] : null;
        try { done = !!ex.expect(s); } catch (e) { done = false; }
      }
      if (done) {
        state.executing.delete(player);
        changed = true;
      }
    });
    if (changed) refreshBar();
  }
  /* Redraw whichever bar is open — after a lock, a delta, or a charge
   * change. The selection itself is untouched. */
  function refreshBar() {
    if (state.selectedId || state.selectedTile) applySelection(state.selectedId);
  }
  /** Arm an action that needs a target, or disarm it when pressed again. */
  function arm(p) {
    var same = state.pending && state.pending.struct.id === p.struct.id && state.pending.action === p.action && state.pending.weapon === p.weapon;
    state.pending = same ? null : p;
    tellArmed();
    markTargets();
    if (state.selectedId) applySelection(state.selectedId);
  }
  /* The framing page (the simulator window) shows what its selected struct
   * has armed: the action waiting on a target, by name only. */
  function tellArmed() {
    if (params.embed !== '1' || !window.parent || window.parent === window) return;
    var p = state.pending, origin = String(location.origin || '');
    try {
      window.parent.postMessage({ type: 'rv-armed', struct: p ? p.struct.id : null, action: p ? String(p.action || '') : null, weapon: p ? String(p.weapon || '') : null },
        origin === 'null' || !origin ? '*' : origin);
    } catch (e) { /* gone */ }
  }
  function cancelPending() {
    if (!state.pending) return;
    state.pending = null;
    tellArmed();
    markTargets();
    if (state.selectedId) applySelection(state.selectedId);
  }
  /* The ambits the pending weapon can reach — StructType.primary_weapon_
   * ambits_array, decoded from the chain's bitmask. */
  function weaponAmbits(s, weapon) {
    var st = typeOf(s);
    if (!st) return [];
    return ambitsOfMask(weapon === 'secondary' ? st.secondary_weapon_ambits : st.primary_weapon_ambits);
  }
  /** Is `t` a valid target for the pending action?
   *
   * Attack: AttackTargetUtil.isValidTarget — not ours, within the weapon's
   * reach (with `local` meaning the attacker's own ambit), and not a struct
   * in stealth outside that ambit (concealed). Defend: the game's rule from
   * MapTileSelectionComponent — ours, and not the defender itself. */
  function validTarget(t) {
    var p = state.pending;
    if (!p || !t || t.destroyed) return false;
    if (p.kind === 'enemy') {
      if (t.owner === p.struct.owner || t.id === p.struct.id) return false;
      if (!ambitsContain(weaponAmbits(p.struct, p.weapon), t.ambit, p.struct.ambit)) return false;
      if (t.hidden && String(t.ambit).toLowerCase() !== String(p.struct.ambit).toLowerCase()) return false;
      return true;
    }
    if (p.kind === 'friendly') return t.owner === p.struct.owner && t.id !== p.struct.id;
    return false;
  }
  /* Move targets — MapTileSelectionComponent.showMoveTargets: the EMPTY
   * command tiles on the struct's own side whose ambit its `possible_ambit`
   * allows. Only the Command Ship is movable, and it lives in the command
   * column, so a fleet struct that is not the command ship (a hypothetical
   * movable one) would target the empty fleet tiles of its side instead. */
  function validTile(tile) {
    var p = state.pending;
    if (!p || p.kind !== 'tile' || !tile) return false;
    if (tile.side !== p.struct.side) return false;
    var key = tile.key.split('|');
    var want = p.struct.is_command ? 'cmd' : (p.struct.category === 'planet' ? 'plan' : 'fleet');
    if (key[0] !== want) return false;
    var ambit = key[0] === 'plan' ? key[1] : key[2];
    var st = typeOf(p.struct);
    var allowed = st && st.possible_ambit ? ambitsOfMask(st.possible_ambit) : [String(p.struct.ambit).toLowerCase()];
    if (allowed.indexOf(String(ambit).toLowerCase()) < 0) return false;
    var mount = anchors[tile.key];
    return !!mount && !occupied(mount);
  }
  /** Paint (or clear) the target markers for the pending action.
   *
   * The game dims every struct the action cannot land on
   * (`.mod-invalid-selection`, opacity .5) and marks move targets with the
   * focus-move cursor; the acting struct is left alone. The accent ring on
   * a valid target is this window's own addition — it reads at spectator
   * zoom where a dimmed neighbour does not. */
  function markTargets() {
    var marked = document.querySelectorAll('.rv-can-target, .rv-invalid-target, .rv-move-target');
    for (var i = 0; i < marked.length; i++) marked[i].classList.remove('rv-can-target', 'rv-invalid-target', 'mod-invalid-selection', 'rv-move-target');
    var p = state.pending;
    if (!p) return;
    if (p.kind === 'enemy' || p.kind === 'friendly') {
      Object.keys(state.structsById).forEach(function (id) {
        if (id === p.struct.id) return;
        var wrap = document.getElementById(domId('slot', id));
        if (!wrap) return;
        if (validTarget(state.structsById[id])) wrap.classList.add('rv-can-target');
        // What the armed weapon cannot reach is dimmed (the game's `mod-invalid-selection`).
        else wrap.classList.add('rv-invalid-target', 'mod-invalid-selection');
      });
    }
    if (p.kind === 'tile') {
      Object.keys(tileAnchors).forEach(function (key) {
        var parts = key.split('|');
        var side = parts[0] === 'plan' ? 'defender' : parts[1];
        var ambit = parts[0] === 'plan' ? parts[1] : parts[2];
        if (validTile({ key: key, side: side, label: ambit })) tileAnchors[key].classList.add('rv-move-target');
      });
    }
  }
  /** A struct was clicked while an action waits on a target. Returns true
   * when the click was consumed. */
  /* The burst that confirms a picked target — TargetSelectedIndicator: red
   * for offensive actions, teal for defensive, yellow for a move.
   *
   * The gifs do not loop and end blank, and a gif only runs from its first
   * frame the first time its URL is decoded — so every play gets its own
   * object URL of the already downloaded file, exactly as the game does.
   * Without that, the second selection onwards shows a blank last frame. */
  var BURST_MS = 800;
  var burstBlobs = {};
  var burstPlays = {};
  var burstPlayed = 0;
  function burstPath(variant) { return 'img/focus/target-selected-' + variant + '.gif'; }
  function preloadBursts() {
    // Guarded as the game guards it: a context without fetch (the jsdom
    // harness) must not take the whole window down on boot.
    if (typeof fetch !== 'function') return;
    ['enemy', 'friendly', 'neutral'].forEach(function (variant) {
      fetch(burstPath(variant))
        .then(function (r) { return r.ok ? r.blob() : null; })
        .then(function (blob) { if (blob) burstBlobs[variant] = blob; })
        // A play falls back to the path, which still runs the first time.
        .catch(function () {});
    });
  }
  /** @param {Element|null} mount @param {string} variant */
  function playBurst(mount, variant) {
    if (!mount) return;
    var prev = burstPlays[variant];
    if (prev) {
      clearTimeout(prev.timer);
      if (prev.el.parentNode) prev.el.remove();
      if (prev.url) URL.revokeObjectURL(prev.url);
    }
    var blob = burstBlobs[variant];
    var url = blob ? URL.createObjectURL(blob) : null;
    var img = document.createElement('img');
    img.className = 'rv-target-selected';
    img.alt = '';
    // Without a blob, the plain path still runs the first time, and a query
    // after that gives the art a URL this page has not decoded before — which
    // is the whole trick. The first play keeps the plain path, so a runtime
    // that will not serve the query is no worse off than it is today.
    burstPlayed += 1;
    img.src = url || (burstPlayed > 1 ? burstPath(variant) + '?' + burstPlayed : burstPath(variant));
    // r24 6C (K5): under reduced motion the selection shows its first frame.
    if (reducedMotion() && window.GifOnce) {
      img = window.GifOnce.mount(document, { src: img.src, alt: '' });
      img.classList.add('rv-target-selected');
    }
    mount.appendChild(img);
    burstPlays[variant] = { el: img, url: url, timer: setTimeout(function () {
      if (img.parentNode) img.remove();
      if (url) URL.revokeObjectURL(url);
      delete burstPlays[variant];
    }, BURST_MS) };
  }
  /** The struct's own wrapper, which outlives the animation mount's clearing. */
  function burstMountForStruct(id) { return document.getElementById(domId('slot', id)); }

  /* An invalid click does NOTHING while an action waits on a target (webapp
   * 29fe0918, MapTileSelectionComponent.handleTargetSelectionClick): it used
   * to call the action off and open the clicked struct's readout, which reads
   * as the action having gone through. The click is swallowed instead — the
   * same unit stays armed, and the action is called off from its own button
   * on the action bar, or with Escape. */
  function targetStruct(t) {
    var p = state.pending;
    if (!p) return false;
    if (!validTarget(t)) return true;
    var st = typeOf(p.struct) || {};
    playBurst(burstMountForStruct(t.id), p.action === 'defend' ? 'friendly' : 'enemy');
    if (p.action === 'attack') {
      act(p.struct, 'attack', { attacker_id: p.struct.id, target_id: t.id, weapon: p.weapon || 'primary' },
        (p.struct.type_name || p.struct.id) + ' fires at ' + (t.type_name || t.id),
        { cost: p.weapon === 'secondary' ? st.secondary_weapon_charge : st.primary_weapon_charge });
    } else if (p.action === 'defend') {
      var ward = t.id;
      act(p.struct, 'defend', { defender_id: p.struct.id, protected_id: t.id },
        (p.struct.type_name || p.struct.id) + ' defends ' + (t.type_name || t.id),
        { cost: st.defend_change_charge, expect: function (s) { return !!s && s.protects === ward; } });
    }
    cancelPending();
    return true;
  }
  function targetTile(tile) {
    var p = state.pending;
    if (!p) return false;
    // Same as targetStruct: an empty tile that is not a move target is inert
    // while anything is armed, rather than cancelling and selecting the tile.
    if (!validTile(tile)) return true;
    var parts = tile.key.split('|');
    var ambit = parts[0] === 'plan' ? parts[1] : parts[2];
    // Command tiles have one slot per ambit (always 0); fleet and planetary
    // keys end in their slot number.
    var slot = parts[0] === 'cmd' ? 0 : (Number(parts[parts.length - 1]) || 0);
    var st = typeOf(p.struct) || {};
    var mover = p.struct;
    playBurst(anchors[tile.key], 'neutral');
    act(p.struct, 'deploy', { struct_id: p.struct.id, ambit: ambit, slot: slot, location_type: p.struct.category === 'planet' ? 'planet' : 'fleet' },
      (p.struct.type_name || p.struct.id) + ' moves to ' + ambit + (parts[0] === 'cmd' ? '' : ' ' + (slot + 1)),
      { cost: st.move_charge, expect: function (s) {
        return !!s && String(s.ambit).toLowerCase() === ambit && Number(s.slot) === slot && s.id === mover.id;
      } });
    cancelPending();
    return true;
  }
  /** Who acts on an EMPTY tile: the planet owner on the defender side, the
   * raider on the attacker side — if this install controls them. */
  function tileActor(tile) {
    var snap = state.snapshot || {};
    var pid = tile.side === 'attacker' ? snap.raider_id : snap.owner;
    return pid && state.controlled[pid] ? pid : null;
  }
  /** The type catalogue rides on the state pull (`catalog`), so the picker
   * never asks Rust a second question. */
  function loadTypeCatalog() { return Promise.resolve(state.catalog || []); }
  /* The types the game's deploy menu lists for a tile —
   * StructTypeCollection.fetchAllByTileTypeAndAmbit: the tile's ambit must
   * be in the type's `possible_ambit`; planetary slots take planet types,
   * fleet tiles take fleet types that are not the command ship, command
   * tiles take only the command ship. A catalogue row without the mask
   * (an older backend) is offered everywhere its category allows. */
  function deployableTypes(types, tileKind, ambit) {
    return (types || []).filter(function (t) {
      if (t.possible_ambit != null && ambitsOfMask(t.possible_ambit).indexOf(String(ambit).toLowerCase()) < 0) return false;
      // A catalogue from before the flag existed names the command ship
      // the way the chain does.
      var isCmd = t.is_command != null ? !!t.is_command : /^command ship$/i.test(String(t.name || ''));
      if (tileKind === 'plan') return t.category === 'planet';
      if (tileKind === 'cmd') return isCmd;
      return t.category === 'fleet' && !isCmd;
    });
  }
  /* The empty tile's deploy door — the game's `icon-deploy` button in the
   * bar's button group (showEmptyTileActionBar). Live when the tile's owner
   * is ours and their bar is free; a press opens the type list as a POPOVER
   * beside the bar, the way the game's DeployOffcanvas opens beside its.
   * The list used to be a native <select> and a text button INSIDE the
   * chunk, which at the HUD's 2x made the bar twice the map's width. */
  function deployButton(tile, actor) {
    var live = actor && !isLocked(actor) ? {
      action: 'deploy_menu',
      onClick: function () { openDeployPicker(tile, actor); },
      active: state.popover && state.popover.key === 'deploy:' + tile.key ? 'sui-mod-active-defense' : null,
    } : null;
    // `data-sui-cheatsheet` on an action-bar button is how the game's own
    // Deploy door explains itself (webapp e3a190af) — the only button in the
    // bar that had no sheet at all until then.
    return abilityBtn('icon-deploy', 'Deploy',
      { 'data-sui-cheatsheet': 'deploy', 'data-action': 'deploy_menu', 'data-tile': tile.key }, live);
  }
  /* Send the build for a picked type; the tile shows its indicator at once. */
  function sendBuild(tile, actor, typeName) {
    var parts = tile.key.split('|');
    var kind = parts[0];
    var ambit = parts[0] === 'plan' ? parts[1] : parts[2];
    var slot = kind === 'cmd' ? 0 : (Number(parts[parts.length - 1]) || 0);
    var row = (state.catalog || []).filter(function (t) { return t.name === typeName; })[0] || {};
    var key = tile.key;
    if (isLocked(actor) || state.pendingBuilds[key]) return;
    var build = state.pendingBuilds[key] = { type: typeName, actor: actor, at: Date.now(), class_abbreviation: abbreviationFor(row), structId: null };
    paintPendingTile(key);
    invokeAct(actor, 'build', { struct_type: typeName, ambit: ambit, slot: slot },
      'Build ' + typeName + ' on ' + ambit + (kind === 'cmd' ? '' : ' ' + (slot + 1)),
      { tileKey: key, cost: row.build_charge, expect: function () { return occupied(anchors[key]); } }).then(function () {
      // Broadcast: the lock is already released; the indicator stays until
      // the struct lands, a receipt says the tx failed, or it goes stale.
    }, function () {
      if (state.pendingBuilds[key] !== build) return;
      delete state.pendingBuilds[key];
      paintPendingTile(key);
      refreshBar();
    });
    refreshBar();
  }
  /* The deploy list: one row per type the game's menu would offer this tile
   * (`deployableTypes`), its build charge beside it; a row the player's
   * battery cannot pay for yet is shown but inert, as the game greys it. */
  function openDeployPicker(tile, actor) {
    var parts = tile.key.split('|');
    var kind = parts[0];
    var ambit = parts[0] === 'plan' ? parts[1] : parts[2];
    var charge = chargeOfPlayer(actor);
    var body = el('div', 'rv-pick-list');
    loadTypeCatalog().then(function (types) {
      var rows = deployableTypes(types, kind, ambit);
      if (!rows.length) body.appendChild(el('div', 'sui-cheatsheet-description', 'Nothing can be built on this tile.'));
      rows.forEach(function (t) {
        var can = !(t.build_charge && charge != null && !chargeSufficient(charge, t.build_charge));
        var r = el('a', 'sui-cheatsheet-property rv-pick' + (can ? '' : ' rv-pick-off'));
        r.href = 'javascript: void(0)';
        r.setAttribute('data-type', t.name);
        var info = el('div', 'sui-cheatsheet-property-info');
        // A bare <div>, as the game's own property rows hold their lines:
        // `sui-cheatsheet-property-label` was invented here and sui.css has no
        // such rule, so it styled nothing and only looked like a system class.
        info.appendChild(el('div', null, t.name));
        r.appendChild(info);
        if (t.build_charge) r.appendChild(el('div', 'sui-cheatsheet-cost rv-pick-cost', String(t.build_charge)));
        if (can) {
          r.addEventListener('click', function (ev) {
            ev.preventDefault(); ev.stopPropagation();
            closePopover();
            sendBuild(tile, actor, t.name);
          });
        }
        body.appendChild(r);
      });
      // The rows arrive after the frame was placed: place it again at its
      // real height, or it grows down over the bar it was put above.
      placePopover();
    });
    openPopover('deploy:' + tile.key, 'Deploy · ' + ambit, body, themeOf(tile.side));
  }
  /* The Consume Alpha form, as a popover: an amount in Alpha (whole units,
   * as the game's stepper takes) and a send door. The chain takes ualpha,
   * so the message carries the game's own conversion. */
  function openInfusePicker(s) {
    var body = el('div', 'rv-pick-list rv-infuse');
    var input = el('input', 'sui-input-text');
    input.type = 'number'; input.min = '1'; input.step = '1'; input.value = '1';
    input.setAttribute('aria-label', 'Alpha to consume');
    body.appendChild(input);
    var go = el('a', 'sui-screen-btn sui-mod-primary', 'Consume');
    go.href = 'javascript: void(0)';
    go.addEventListener('click', function (ev) {
      ev.preventDefault(); ev.stopPropagation();
      var amount = Math.floor(Number(input.value));
      if (!(amount > 0) || isLocked(s.owner)) return;
      closePopover();
      act(s, 'generator_infuse', { struct_id: s.id, amount: String(amount * 1000000) + 'ualpha' },
        'Consume ' + amount + ' alpha in ' + (s.type_name || s.id),
        { expect: function () { return false; } });
    });
    body.appendChild(go);
    openPopover('infuse:' + s.id, 'Consume Alpha', body, themeOf(s.side));
    setTimeout(function () { try { input.focus(); input.select(); } catch (e) { /* not focusable yet */ } }, 0);
  }
  /* One popover at a time: the cheatsheet frame (sui.css's own), fixed,
   * placed beside the bar the way a cheatsheet is placed beside its
   * trigger. `key` says what it is for, so a second press on the same door
   * closes it and a press elsewhere replaces it. Closed by Escape, by a
   * click outside, by a snapshot that rebuilds the bar, or when it sends. */
  function openPopover(key, title, bodyNode, theme) {
    if (state.popover && state.popover.key === key) { closePopover(); return; }
    closePopover();
    var pop = el('div', 'sui-cheatsheet rv-popover sui-theme-' + (theme || 'player'));
    pop.id = 'rv-picker';
    pop.style.position = 'fixed';
    pop.appendChild(el('div', 'sui-cheatsheet-top-frame'));
    var t = el('div', 'sui-cheatsheet-title');
    t.appendChild(el('div', 'sui-cheatsheet-title-text', String(title || '').toUpperCase()));
    pop.appendChild(t);
    var content = el('div', 'sui-cheatsheet-content');
    content.appendChild(bodyNode);
    pop.appendChild(content);
    pop.addEventListener('mousedown', function (ev) { ev.stopPropagation(); });
    document.body.appendChild(pop);
    state.popover = { key: key, node: pop };
    placePopover();
    refreshBar();
  }
  /* Beside whichever bar is open — the door that opened it, else the chunk.
   * Re-run whenever the popover's content changes size. */
  function placePopover() {
    var pop = state.popover && state.popover.node;
    if (!pop) return;
    var anchor = document.querySelector('#rv-def-chunk:not(.hidden) a[data-action="deploy_menu"], #rv-atk-chunk:not(.hidden) a[data-action="deploy_menu"], #rv-def-chunk:not(.hidden) a[data-action="infuse"], #rv-atk-chunk:not(.hidden) a[data-action="infuse"]')
      || document.querySelector('#rv-def-chunk:not(.hidden), #rv-atk-chunk:not(.hidden)');
    if (anchor) placeCheatsheet(pop, anchor.getBoundingClientRect());
  }
  function closePopover() {
    if (!state.popover) return;
    var node = state.popover.node;
    state.popover = null;
    if (node && node.parentElement) node.parentElement.removeChild(node);
    refreshBar();
  }

  /* The header the game gives a type: its class abbreviation, which only
   * the type record carries; the catalogue row has the name. */
  function abbreviationFor(row) {
    var byId = row && row.id != null ? (state.structTypes || {})[String(row.id)] : null;
    return (byId && byId.class_abbreviation) || (row && row.name) || 'struct';
  }
  /* A tile with a build on its way shows the deployment indicator, as the
   * game's RenderDeploymentIndicatorEvent does the moment the deploy menu
   * sends. Cleared when the struct materialises or the build is refused. */
  function paintPendingTile(key) {
    var mount = anchors[key];
    if (!mount) return;
    var old = mount.querySelector('.rv-pending');
    if (old) old.remove();
    if (!state.pendingBuilds[key] || occupied(mount)) return;
    var box = el('div', 'rv-pending');
    box.appendChild(gifLayer('img/structs/deployment-indicator/deployment-indicator.gif', null, ''));
    mount.appendChild(box);
  }

  /* ── Action Bar ──────────────────────────────────────────────────────────
     Structs Design System, "Action Bar" (Figma 3815-187846):

       Action Bar  = Player Chunk + connector + Action Chunk, and the
                     connector and Action Chunk are HIDDEN when no tile is
                     selected. The Enemy style mirrors the order — Action
                     Chunk first, Player Chunk last — which is why the two
                     bars in raidview.html are built the way they are.
       Action Chunk = a header screen naming the selection, then a bottom row
                     of: Power Switch group · properties screen · button group.
       Power Switch = shown only when the tile holds a Struct, and NEVER in
                     the Enemy style.
       Button Group = present only when the Struct has actionable abilities.

     Every class below is the shipped `ActionBarComponent`'s, so sui.css
     styles this the same way it styles the game's own bar — including the
     decorative slivers, which the Design System requires on both groups and
     which sui.css already paints as their backgrounds.

     The buttons are deliberately inert: a spectator takes no actions, so they
     render in the `disabled` state rather than being omitted (the bar's shape
     is itself information — it says what this Struct can do). */

  /** STRUCT_EQUIPMENT_ICON_MAP, verbatim from the game's StructConstants. */
  var EQUIP_ICON = window.BattleArt.EQUIP_ICON;

  /** MAP_TILE_TYPE_ICONS, for the empty-tile case the spec calls out. */
  var TILE_ICON = {
    COMMAND: 'icon-cmd-post',
    PLANETARY_SLOT: 'icon-beacon',
    FLEET: 'icon-fleet-tile',
    BLOCKED: 'icon-blocked',
    ENEMY_TERRITORY: 'icon-enemy-tile'
  };

  /** The chain spells "this slot is empty" as `noUnitDefenses`,
   * `noPlanetaryDefense`, … — a `no` prefix on the capability's own name. */
  function equipped(v) { return !!v && !/^no[A-Z]/.test(v); }

  /** The struct type record for a struct, or null if the catalogue read that
   * fills it hasn't landed. Everything downstream degrades to a bare header. */
  function typeOf(s) {
    return (state.structTypes && state.structTypes[String(s.type_id)]) || null;
  }

  /** `<a>` wrapper the game uses inside the properties screen.
   *
   * The dataset IS the Cheatsheet's dispatch: `data-sui-cheatsheet` picks the
   * sheet, `data-selected-property` narrows it to one ability, `data-struct`
   * names the Struct whose type record to read. Same three attributes the
   * game's own ActionBarComponent writes. */
  function propIcon(iconClass, opts) {
    opts = opts || {};
    var a = el('a', null);
    a.href = 'javascript: void(0)';
    if (opts.key) a.setAttribute('data-sui-cheatsheet', opts.key);
    if (opts.property) a.setAttribute('data-selected-property', opts.property);
    if (opts.struct) a.setAttribute('data-struct', opts.struct.id);
    a.appendChild(el('i', 'sui-icon-md ' + iconClass));
    return a;
  }

  /** The properties screen's icons: the four standard equipment slots in the
   * game's own order, then the economic ones — or a single state icon when the
   * struct is wreckage or unpowered, which is what the game shows instead.
   *
   * Each icon carries the `selectedProperty` its Cheatsheet needs, so pressing
   * one opens that ability's card rather than the whole struct's.
   *
   * The game pairs the economic icons with live COUNTS (undiscovered ore, ore
   * ready, fuel). Those are dropped here rather than guessed: they read the
   * owner's inventory and the struct's fuel, neither of which a spectator can
   * see per-struct. The icon alone still says truthfully what the Struct does;
   * a number we invented would not. */
  function propertyIcons(s, st) {
    var out = [];
    if (s.destroyed) {
      out.push(propIcon('icon-wreckage', { key: 'icon-wreckage' }));
      return out;
    }
    if (s.online === false) {
      out.push(propIcon('icon-unpowered', { key: 'icon-unpowered' }));
      return out;
    }
    // Online but the owner's grid is over capacity: the game shows the
    // single `icon-disabled` and offers nothing (showStructActionBar).
    if (overloaded(s.owner)) {
      out.push(propIcon('icon-disabled', { key: 'icon-disabled' }));
      return out;
    }
    if (!st) return out;
    [
      ['passive_weaponry', st.passive_weaponry],
      ['unit_defenses', st.unit_defenses],
      ['ore_reserve_defenses', st.ore_reserve_defenses],
      ['planetary_defenses', st.planetary_defenses]
    ].forEach(function (pair) {
      if (!equipped(pair[1])) return;
      var icon = EQUIP_ICON[pair[1]];
      if (icon) out.push(propIcon(icon, { key: s.type_slug, property: pair[0], struct: s }));
    });
    // Economic capability — an extractor or refinery has no combat equipment
    // at all, so without these its properties screen would be empty. These are
    // keyed sheets, not properties: the chain has no per-ability copy for them.
    if (equipped(st.planetary_mining)) out.push(propIcon('icon-mine', { key: 'icon-mine' }));
    if (equipped(st.planetary_refinery)) out.push(propIcon('icon-ore-ready', { key: 'icon-ore-ready' }));
    if (equipped(st.power_generation)) {
      out.push(propIcon(EQUIP_ICON[st.power_generation] || 'icon-refine',
        { key: s.type_slug, property: 'power_generation', struct: s }));
    }
    return out;
  }

  /** One inert ability button, in the game's `sui-panel-btn` shape. `data`
   * carries the same Cheatsheet dispatch attributes the game's buttons do. */
  function abilityBtn(iconClass, title, data, live) {
    var a = el('a', 'sui-panel-btn ' + (live ? (live.active ? live.active : 'sui-mod-default') : 'sui-mod-disabled'));
    a.href = 'javascript: void(0)';
    a.title = title;
    // The tile is an icon: its name is also its accessible name, and the
    // framing window reads the selected struct's acts by this name.
    a.setAttribute('role', 'button');
    a.setAttribute('aria-label', title);
    if (!live) a.setAttribute('aria-disabled', 'true');
    Object.keys(data || {}).forEach(function (k) { a.setAttribute(k, data[k]); });
    a.appendChild(el('i', 'sui-icon-md ' + iconClass));
    // Named by its action whether or not it is live — the game's buttons
    // carry per-action ids in both states; only the handler is conditional.
    if (data && data['data-action']) a.setAttribute('data-action', data['data-action']);
    if (live) {
      a.setAttribute('data-action', live.action);
      a.addEventListener('click', function (ev) { ev.preventDefault(); ev.stopPropagation(); live.onClick(); });
    }
    return a;
  }
  /** The live form of a button when the viewer controls the struct and the
   * action is available; null (inert) otherwise. `armedClass` marks the
   * button whose target is being chosen, in the game's own active colour. */
  function liveIf(s, cost, needOnline, action, onClick, armedClass, pressed) {
    if (!canAct(s, cost, needOnline)) return null;
    var p = state.pending;
    var parts = action.split(':');
    var armed = p && p.struct.id === s.id && p.action === parts[0] && (p.weapon || '') === (parts[1] || '');
    return { action: action, onClick: onClick, active: (armed || pressed) ? armedClass : null };
  }

  /** The ability buttons this struct type would offer, in `buildStructAction
   * Buttons` order. All disabled — see the note at the top of this section.
   *
   * Titles come from the type's own copy where it exists (`primary_weapon_
   * label` is "Ballistic Weapon", not "Primary Weapon"), matching the hover
   * title the game puts on the same button. */
  function abilityButtons(s, st) {
    if (!st) return [];
    var out = [];
    var key = s.type_slug;
    if (equipped(st.primary_weapon)) {
      out.push(abilityBtn(
        st.primary_weapon_control === 'guided' ? 'icon-smart-weapon' : 'icon-ballistic-weapon',
        labelOr(st.primary_weapon_label, 'Primary Weapon'),
        { 'data-sui-cheatsheet': key, 'data-selected-property': 'primary_weapon', 'data-struct': s.id, 'data-action': 'attack:primary' },
        liveIf(s, st.primary_weapon_charge, true, 'attack:primary', function () {
          arm({ action: 'attack', weapon: 'primary', struct: s, prompt: 'Select Target', kind: 'enemy' });
        }, 'sui-mod-active-offense')));
    }
    if (equipped(st.secondary_weapon)) {
      out.push(abilityBtn(
        st.secondary_weapon_control === 'guided' ? 'icon-smart-weapon' : 'icon-ballistic-weapon',
        labelOr(st.secondary_weapon_label, 'Secondary Weapon'),
        { 'data-sui-cheatsheet': key, 'data-selected-property': 'secondary_weapon', 'data-struct': s.id, 'data-action': 'attack:secondary' },
        liveIf(s, st.secondary_weapon_charge, true, 'attack:secondary', function () {
          arm({ action: 'attack', weapon: 'secondary', struct: s, prompt: 'Select Target', kind: 'enemy' });
        }, 'sui-mod-active-offense')));
    }
    if (st.stealth_systems) {
      // Pressed (active-defense) while the struct IS hidden — the game's
      // data-active-defense on the stealth button.
      out.push(abilityBtn('icon-stealth', s.hidden ? 'Leave Stealth' : 'Stealth Mode',
        { 'data-sui-cheatsheet': key, 'data-selected-property': 'unit_defenses', 'data-struct': s.id,
          'data-active-defense': s.hidden ? '1' : '0', 'data-action': 'stealth' },
        liveIf(s, st.stealth_activate_charge, true, 'stealth', function () {
          var wantHidden = !s.hidden;
          act(s, wantHidden ? 'stealth_activate' : 'stealth_deactivate', { struct_id: s.id },
            (wantHidden ? 'Stealth: ' : 'Leave stealth: ') + (s.type_name || s.id),
            { cost: st.stealth_activate_charge, expect: function (x) { return !!x && !!x.hidden === wantHidden; } });
        }, 'sui-mod-active-defense', s.hidden)));
    }
    if (st.movable) {
      out.push(abilityBtn('icon-move', labelOr(st.drive_label, 'Move'),
        { 'data-sui-cheatsheet': key, 'data-selected-property': 'movable', 'data-struct': s.id, 'data-action': 'move' },
        liveIf(s, st.move_charge, true, 'move', function () {
          arm({ action: 'move', struct: s, prompt: 'Select Tile', kind: 'tile' });
        }, 'sui-mod-active-defense')));
    }
    // Defend is the game's one button keyed by action rather than property.
    // A defender that already stands guard offers to stand down instead.
    if (st.category === 'fleet') {
      // Pressed while the struct stands guard (data-active-defense) — a
      // press then clears the defence, exactly as the game's button does.
      out.push(abilityBtn('icon-defend', s.defending ? 'Clear Defense' : 'Defend',
        { 'data-sui-cheatsheet': key, 'data-action-button': 'defend', 'data-struct': s.id,
          'data-active-defense': s.defending ? '1' : '0', 'data-action': 'defend' },
        liveIf(s, st.defend_change_charge, true, 'defend', function () {
          if (s.defending) {
            act(s, 'defense_clear', { defender_id: s.id }, 'Clear defense: ' + (s.type_name || s.id),
              { cost: st.defend_change_charge, expect: function (x) { return !!x && !x.protects; } });
          } else arm({ action: 'defend', struct: s, prompt: 'Select Struct', kind: 'friendly' });
        }, 'sui-mod-active-defense', s.defending)));
    }
    // Scrap (MsgStructTrash): any struct of ours that stands, built; it costs the type's build charge and frees
    // the slot. In the map window the act waits on its ticket there; elsewhere it is sent as pressed, like the rest.
    if (WIN) {
      out.push(abilityBtn('icon-wreckage', 'Scrap',
        { 'data-struct': s.id, 'data-action': 'trash' },
        canAct(s, st.build_charge, null, false) ? { action: 'trash', active: null, onClick: function () {
          act(s, 'trash', { struct_id: s.id }, 'Scrap ' + (s.type_name || s.id),
            { cost: st.build_charge, expect: function (x) { return !x || !!x.destroyed; } });
        } } : null));
    }
    if (equipped(st.power_generation)) {
      // ConsumeAlphaOffcanvas: an amount of Alpha to burn into the
      // generator. No charge cost; online only.
      out.push(abilityBtn('icon-send-alpha', 'Consume Alpha',
        { 'data-sui-cheatsheet': key, 'data-selected-property': 'power_generation', 'data-struct': s.id, 'data-action': 'infuse' },
        liveIf(s, 0, true, 'infuse', function () {
          openInfusePicker(s);
        }, 'sui-mod-active-defense', !!(state.popover && state.popover.key === 'infuse:' + s.id))));
    }
    return out;
  }
  /** An Extractor or a Refinery whose owner has proven today's step of its
   * kind. Only what the roster has read: an owner it has not is never "done". */
  function stepDone(s) {
    var kind = /extractor/i.test(s.type_name || '') ? 'mine' : /refinery/i.test(s.type_name || '') ? 'refine' : null;
    var info = kind && (state.controlledInfo || {})[s.owner], run = info && info.day && info.day[kind];
    return Array.isArray(run) && run[2] === 'done';
  }
  /** The Power Switch group. Player style only, per the spec: "The Enemy style
   * of Action Chunk does not display the power switch."
   *
   * The art tracks the struct's real state rather than always showing the
   * `disabled` variant: nothing here is clickable, and on/off is the whole
   * point of the control as a readout. */
  function panelSwitch(s) {
    var group = el('div', 'sui-action-bar-panel-switch-group');
    var img = document.createElement('img');
    img.style.height = '48px';
    var st = typeOf(s);
    var off = s.online === false;
    // ActionBarComponent.getPanelSwitchState: ON when the struct is online
    // and may be switched off (no charge, power not required), OFF when it
    // is offline and the owner has the charge to activate it, DISABLED
    // otherwise — which is also the readout for a struct that is not ours.
    // Ours is decided by who signs, not by which side of the board it is
    // on: a controlled raider's struct gets the same switch.
    var switchState = 'disabled';
    // A rig whose step for the day is proven stays off until midnight UTC: the
    // chain refuses to switch it on, so the switch is the disabled one.
    if (canAct(s, 0, true, false)) switchState = 'on';
    else if (!stepDone(s) && canAct(s, st && st.activate_charge, false, false)) switchState = 'off';
    else if (!controls(s)) switchState = off ? 'off' : 'on';   // a spectator's readout
    // Relative, like every other asset here: the absolute `/img/…` the game
    // uses resolves at the origin root, which the web board does not serve.
    img.src = 'img/sui/panel/panel-switch-' + switchState + '.png';
    img.alt = switchState === 'disabled' ? 'switch unavailable' : (off ? 'powered off' : 'powered on');
    img.setAttribute('data-state', switchState);
    var canToggle = controls(s) && switchState !== 'disabled';
    img.style.cursor = canToggle ? 'pointer' : (controls(s) ? 'not-allowed' : 'default');
    if (canToggle) {
      var a = el('a', 'rv-switch');
      a.href = 'javascript: void(0)';
      a.title = off ? 'Activate' : 'Deactivate';
      a.setAttribute('role', 'button');
      a.setAttribute('aria-label', a.title);
      a.setAttribute('data-struct', s.id);
      a.setAttribute('data-action', off ? 'activate' : 'deactivate');
      a.appendChild(img);
      a.addEventListener('click', function (ev) {
        ev.preventDefault(); ev.stopPropagation();
        var wantOnline = off;
        act(s, wantOnline ? 'activate' : 'deactivate', { struct_id: s.id },
          (wantOnline ? 'Activate ' : 'Deactivate ') + (s.type_name || s.id),
          { cost: wantOnline ? (st && st.activate_charge) : 0,
            expect: function (x) { return !!x && (x.online !== false) === wantOnline; } });
      });
      group.appendChild(a);
    } else {
      group.appendChild(img);
    }
    return group;
  }
  /* The game's "Executing" bar: header, an animated progress bar in the
   * properties screen, no buttons (showExecutingActionBar). */
  function executingChunk(chunk) {
    var headWrap = el('div', 'sui-screen sui-screen-full-width');
    headWrap.appendChild(el('div', 'sui-screen-info', 'Executing'));
    chunk.appendChild(headWrap);
    var row = el('div', 'sui-action-bar-bottom-row');
    var screen = el('div', 'sui-screen');
    var props = el('div', 'sui-screen-properties');
    var wrap = el('div', 'sui-action-bar-progress-bar-wrapper');
    wrap.appendChild(el('div', 'sui-action-bar-progress-bar sui-mod-animated'));
    props.appendChild(wrap);
    screen.appendChild(props);
    row.appendChild(screen);
    chunk.appendChild(row);
  }
  /* Ten chunks, `filled` of them lit — ActionBarComponent.renderProgressBar. */
  function progressBar(fraction) {
    var bar = el('div', 'sui-action-bar-progress-bar');
    var filled = Math.floor(Math.max(0, Math.min(1, Number(fraction) || 0)) * 10);
    for (var i = 0; i < 10; i++) bar.appendChild(el('div', 'sui-action-bar-progress-bar-chunk' + (i < filled ? ' sui-mod-filled' : '')));
    return bar;
  }
  /* A struct still being built (showBuildingActionBar), or a build sent from
   * this tile and not yet materialised (showPendingBuildActionBar): the
   * abbreviation, a progress bar for the owner (a wreckage glyph for anyone
   * else — the game's `enemy-struct-deploying`), and a cancel door that is
   * live only for the owner of a struct the chain already knows. Build
   * progress is the hasher's, which this window does not read, so the
   * owner's bar is the animated one rather than a percentage it would be
   * guessing. */
  function buildingChunk(chunk, s, pendingKey) {
    var pend = pendingKey ? state.pendingBuilds[pendingKey] : null;
    var st = s ? typeOf(s) : null;
    var head = s ? ((st && st.class_abbreviation) || s.type_name || 'struct') : ((pend && pend.class_abbreviation) || 'struct');
    var headWrap = el('div', 'sui-screen sui-screen-full-width');
    headWrap.appendChild(el('div', 'sui-screen-info', head));
    chunk.appendChild(headWrap);
    var row = el('div', 'sui-action-bar-bottom-row');
    var screen = el('div', 'sui-screen');
    var props = el('div', 'sui-screen-properties');
    var owned = s ? controls(s) : !!(pend && state.controlled[pend.actor]);
    if (owned) {
      var wrap = el('div', 'sui-action-bar-progress-bar-wrapper');
      wrap.appendChild(s ? (function () { var b = progressBar(0); b.classList.add('sui-mod-animated'); return b; })() : progressBar(0));
      props.appendChild(wrap);
    } else {
      props.appendChild(propIcon('icon-wreckage', { key: 'enemy-struct-deploying' }));
    }
    screen.appendChild(props);
    row.appendChild(screen);
    if (owned) {
      var group = el('div', 'sui-action-bar-btn-group');
      // Cancelling needs no charge, no power and no online state — only
      // ownership, a struct the chain still knows, and a free bar.
      var live = null;
      if (s && controls(s) && !s.destroyed && !isLocked(s.owner)) {
        live = {
          action: 'build_cancel',
          onClick: function () {
            var victim = s.id;
            act(s, 'build_cancel', { struct_id: s.id }, 'Cancel build: ' + (s.type_name || s.id),
              { expect: function (x) { return !x || x.destroyed || !state.structsById[victim]; } });
          },
          active: null,
        };
      } else if (pend && pend.structId && !isLocked(pend.actor)) {
        // The chain has named the struct (build-start / materialised frame)
        // but no snapshot has seated it yet. The game's pending bar keeps
        // cancel inert only until the id is known — so does this one.
        var sid = pend.structId, actor = pend.actor, key = pendingKey;
        live = {
          action: 'build_cancel',
          onClick: function () {
            invokeAct(actor, 'build_cancel', { struct_id: sid }, 'Cancel build: ' + (pend.type || sid),
              { structId: sid, tileKey: key, expect: function () { return !state.pendingBuilds[key]; } }).catch(function () {});
          },
          active: null,
        };
      }
      group.appendChild(abilityBtn('icon-close', 'Cancel build', { 'data-struct': s ? s.id : (pend && pend.structId) || '', 'data-action': 'build_cancel' }, live));
      row.appendChild(group);
    }
    chunk.appendChild(row);
  }

  /** Fill (or clear) one action bar's Action Chunk.
   *
   * `sel` is either `{struct: <SpectatorStruct>}` or `{tile: {icon, label}}`
   * for the empty-tile case; a falsy `sel` hides the connector and the chunk,
   * which is the spec's "Tile Selected = False" state. */
  function showInfo(which, sel) {
    var chunk = document.getElementById('rv-' + which + '-chunk');
    var connector = document.getElementById('rv-' + which + '-connector');
    if (!chunk || !connector) return;
    if (!sel) {
      chunk.classList.add('hidden');
      connector.classList.add('hidden');
      chunk.innerHTML = '';
      return;
    }
    chunk.classList.remove('hidden');
    connector.classList.remove('hidden');
    chunk.innerHTML = '';

    var s = sel.struct || null;
    var st = s ? typeOf(s) : null;
    var theme = WIN ? sideTheme[which] : (which === 'def' ? 'player' : 'enemy');

    // The lock: while THIS side's player has an action on its way, the bar
    // shows Executing and nothing else (showActionBarFor's first branch).
    var sidePlayer = s ? s.owner : tileActor(sel.tile);
    if (sidePlayer && state.controlled[sidePlayer]) {
      var info = state.controlledInfo[sidePlayer] || {};
      var snapshot = state.snapshot || {};
      var name = info.name || (sidePlayer === snapshot.owner ? snapshot.owner_name : snapshot.raider_id === sidePlayer ? snapshot.raider_name : null);
      var identity = el('div', 'rv-action-identity');
      identity.appendChild(el('span', null, 'Acting as'));
      if (name && name !== sidePlayer) identity.appendChild(el('span', 'rv-action-name', name));
      identity.appendChild(el('strong', null, sidePlayer));
      if (info.role === 'primary') identity.appendChild(el('span', null, 'Primary'));
      identity.title = [name, sidePlayer, info.role === 'primary' ? 'Primary account' : ''].filter(Boolean).join(' · ');
      identity.setAttribute('role', 'group');
      identity.setAttribute('aria-label', 'Acting as ' + identity.title);
      chunk.appendChild(identity);
    }
    if (sidePlayer && isLocked(sidePlayer)) {
      executingChunk(chunk);
      return;
    }
    // A struct still being built, or a tile with a build on its way.
    if ((s && s.built === false) || (!s && sel.tile && state.pendingBuilds[sel.tile.key])) {
      buildingChunk(chunk, s, s ? null : sel.tile.key);
      var t2 = chunk.querySelectorAll('[data-sui-cheatsheet]');
      for (var j = 0; j < t2.length; j++) t2[j].setAttribute('data-sui-theme', theme);
      return;
    }

    // Header screen — the chain's own class abbreviation for a struct, the
    // tile's label for an empty tile. Uppercased by sui.css, not by us.
    var headText = s
      ? ((st && st.class_abbreviation) || s.type_name || s.type_slug || 'struct')
      : (sel.tile.label || 'tile');
    // While an action waits on a target the header turns into the prompt,
    // as the game's showTargetSelectionPrompt does — inverted, so the bar
    // reads as asking rather than naming.
    var prompting = s && state.pending && state.pending.struct.id === s.id;
    if (prompting) headText = state.pending.prompt;
    var headWrap = el('div', 'sui-screen sui-screen-full-width');
    var headScreen = el('div', 'sui-screen-info' + (prompting ? ' sui-mod-inverted' : ''), headText);
    // The header opens the WHOLE-STRUCT Cheatsheet — the card with the model
    // number, build cost and every equipped system. In the game that card is
    // reached from the deploy menu, which a spectator has no equivalent of;
    // without a trigger here the richest sheet would be unreachable.
    if (s) {
      headScreen.setAttribute('data-sui-cheatsheet', s.type_slug);
      headScreen.setAttribute('data-struct', s.id);
    }
    headWrap.appendChild(headScreen);
    chunk.appendChild(headWrap);

    var row = el('div', 'sui-action-bar-bottom-row');

    // Power switch: struct tiles. The spec's Enemy style has none because
    // an enemy's switch is nobody's to press; a struct THIS install signs
    // for gets its switch whichever side of the board it stands on.
    if (s && (which === 'def' || controls(s))) row.appendChild(panelSwitch(s));

    var screen = el('div', 'sui-screen');
    var props = el('div', 'sui-screen-properties');
    var icons = s
      ? propertyIcons(s, st)
      : [propIcon(sel.tile.icon, null, null)];
    // An empty properties screen collapses to a bare box; the game never
    // shows one, so fall back to the struct's own silhouette icon.
    if (!icons.length) icons = [propIcon('icon-unknown', s ? s.type_slug : null, s)];
    icons.forEach(function (n) { props.appendChild(n); });
    screen.appendChild(props);
    row.appendChild(screen);

    var btns = s ? abilityButtons(s, st) : [];
    // An empty slot on a controlled side offers the game's deploy door —
    // planetary slots, fleet tiles and the command tile alike. Someone
    // else's tile shows no door, as the game's right-hand bar shows none.
    if (!s && sel.tile) {
      var tparts = sel.tile.key.split('|');
      var actor = (tparts[0] === 'plan' || tparts[0] === 'fleet' || tparts[0] === 'cmd') ? tileActor(sel.tile) : null;
      if (actor) btns.push(deployButton(sel.tile, actor));
    }
    if (btns.length) {
      var group = el('div', 'sui-action-bar-btn-group');
      btns.forEach(function (n) { group.appendChild(n); });
      row.appendChild(group);
    }

    chunk.appendChild(row);

    // Every trigger in this chunk paints in its own bar's theme.
    var trigs = chunk.querySelectorAll('[data-sui-cheatsheet]');
    for (var i = 0; i < trigs.length; i++) trigs[i].setAttribute('data-sui-theme', theme);
  }

  /* ── Cheatsheet ──────────────────────────────────────────────────────────
     Lives in raidview-sheet.js: the press-and-hold popover, its placement,
     and the content builders ported from the game's CheatsheetContentBuilder.
     `state` and `EQUIP_ICON` are read through thunks — the sheet is wired
     before either has its final shape. */
  var sheet = window.RaidSheet({
    el: el, equipped: equipped, typeOf: typeOf,
    state: function () { return state; }, icons: function () { return EQUIP_ICON; },
  });
  var initCheatsheets = sheet.initCheatsheets, placeCheatsheet = sheet.placeCheatsheet, cheatsheetBody = sheet.cheatsheetBody;
  var labelOr = sheet.labelOr, humanise = sheet.humanise, fmtNumber = sheet.fmtNumber, ambitsOf = sheet.ambitsOf;
  var AMBIT_ORDER = sheet.AMBIT_ORDER;

  // ══════════════════════════════════════════════════════════════════════════
  // Structs
  // ══════════════════════════════════════════════════════════════════════════

  function structNode(s) {
    var wrap = el('div', 'rv-struct-wrap');
    wrap.id = domId('slot', s.id);

    var still = el('div', 'rv-struct'
      + (s.side === 'attacker' ? ' rv-attacker' : '')
      // Stealth is chain-visible (structAttributes.isHidden); the game shows a
      // hidden struct at half opacity rather than removing it — except the
      // Submersible, which has hidden-variant art instead (renderStill).
      + (stealthClass(s)));
    still.id = domId('struct', s.id);
    still.setAttribute('data-struct-id', s.id);
    renderStill(still, s);
    wrap.appendChild(still);

    // The idle loop (active_loop) gets a layer of its OWN, under the combat
    // mount. It used to share the combat mount: `runAnimation` clears that
    // mount when a sequence ends, which destroyed the loop's SVG while the
    // lottie instance lived on — `syncStill` then restarted a player with no
    // DOM and hid the still, and every economic struct that took a hit
    // simply vanished until the next snapshot rebuilt it.
    var idle = el('div', 'rv-idle');
    idle.id = domId('idle', s.id);
    wrap.appendChild(idle);
    // Lottie mounts here so an animation never replaces the still underneath —
    // the still has to stay visible for shake and impact to read correctly.
    var anim = el('div', 'rv-anim');
    anim.id = domId('anim', s.id);
    wrap.appendChild(anim);

    var hud = el('div', 'rv-hud');
    hud.id = domId('hud', s.id);
    renderHud(hud, s);
    wrap.appendChild(hud);
    return wrap;
  }

  /* Stacked PNG layers, following StructStillRenderer: extra "top" layers over
   * the hull, "bottom" layers under it, and the damaged hull variant swapped in
   * below full health. z-index decides the order, not DOM position. */
  function renderStill(node, s, healthOverride) {
    var art = ART[s.type_slug];
    node.innerHTML = '';
    // A struct still being built shows the deployment indicator, not a hull —
    // MapStructLayerComponent.renderStruct's !isBuilt() branch.
    if (s.built === false) {
      node.appendChild(gifLayer('img/structs/deployment-indicator/deployment-indicator.gif', null, ''));
      return;
    }
    if (!art) return;                                   // unknown type: no art, no crash
    var hp = healthOverride != null ? healthOverride : currentHealth(s);
    // Zero means destroyed ONLY when the health is actually known. An unknown
    // type has max_health 0, and treating that as destroyed would silently
    // erase every struct we couldn't look up.
    if (hp === 0 && healthKnown(s, healthOverride)) return;

    var damaged = s.max_health > 0 && hp > 0 && hp < s.max_health;
    (art.bottom || []).forEach(function (suffix) {
      node.appendChild(layer(artPath(art.dir, suffix), 'rv-bottom'));
    });
    // MapStructViewerComponent.renderStructStillInnerHTML: a hidden
    // Submersible draws its `struct-hidden` variant (periscope only) in place
    // of the hull, whatever its health.
    var hull = s.hidden && art.hidden ? 'struct-hidden' : (damaged ? 'struct-dmg' : 'struct-base');
    node.appendChild(layer(artPath(art.dir, hull), ''));
    (art.top || []).forEach(function (suffix) {
      node.appendChild(layer(artPath(art.dir, suffix), 'rv-top'));
    });
  }

  /* `.struct-stealth-active` in the game: half opacity for a hidden struct,
   * EXCEPT the Submersible, whose hidden variant art says it instead. */
  function stealthClass(s) {
    if (!s.hidden) return '';
    var art = ART[s.type_slug];
    return art && art.hidden ? '' : ' rv-stealth';
  }
  /* Re-draw one struct's still, badges and stealth class from its current
   * state — after a status delta changed it, without rebuilding the grid. */
  function repaintStruct(id) {
    var s = state.structsById[id];
    if (!s) return;
    var still = document.getElementById(domId('struct', id));
    var hud = document.getElementById(domId('hud', id));
    if (still) {
      still.classList.toggle('rv-stealth', stealthClass(s) !== '');
      renderStill(still, s);
    }
    if (hud) renderHud(hud, s);
  }

  function layer(src, cls) {
    var img = document.createElement('img');
    img.src = src;
    img.alt = '';
    if (cls) img.className = cls;
    // A missing art file must not leave a broken-image glyph on the map.
    img.addEventListener('error', function () { img.style.display = 'none'; });
    return img;
  }

  function currentHealth(s) {
    var live = state.liveHealth[s.id];
    return live != null ? live : (s.health != null ? s.health : s.max_health);
  }

  /* Whether the number `currentHealth` returned is real or a fallback. The
   * struct list carries no health at all (it lives only on the LCD entity), so
   * a failed lookup leaves it null and max_health stands in — which is 0 for a
   * type we could not resolve. */
  function healthKnown(s, override) {
    return override != null || state.liveHealth[s.id] != null || s.health != null;
  }

  /* Health bar + label. SEGMENTED, one cell per hit point, in a 48px dark box
   * pinned near the top of the tile — transcribed from
   * MapStructHUDLayerComponent.renderHealthBar + .map-struct-hud-status-bars.
   * We show it for foreign structs too, which the game deliberately hides;
   * health is public chain state, nothing privileged. */
  function renderHud(node, s, healthOverride) {
    node.innerHTML = '';
    var hp = healthOverride != null ? healthOverride : currentHealth(s);
    var max = s.max_health || 0;
    if (max > 0) {
      // The game's Unit Tile bars (MapStructHUDLayerComponent), by its own class
      // names beside ours: `.map-struct-hud-status-bars > .struct-health-bar >
      // .struct-health-bar-segment[.mod-filled]`.
      var box = el('div', 'rv-hudbox map-struct-hud-status-bars');
      var bar = el('div', 'rv-hp struct-health-bar');
      for (var i = 0; i < max; i++) {
        bar.appendChild(el('i', (i < hp ? 'rv-seg on' : 'rv-seg') + ' struct-health-bar-segment' + (i < hp ? ' mod-filled' : '')));
      }
      box.appendChild(bar);
      node.appendChild(box);
    }
    // Status indicators live in their own layer so focus changes can rewrite
    // them without rebuilding the struct. Contents decided by `badgesFor`.
    var badge = el('div', 'rv-status-badges map-struct-hud-status-indicators');
    badge.id = domId('badges', s.id);
    node.appendChild(badge);
    paintBadges(s);
    // NO type label. The game draws a health bar and status icons on a struct
    // tile and nothing else — verified by comparing the same art side by side
    // with the live client, where these tiles are unlabelled. A permanent
    // truncated caption ("ORBITAL SHIE…") under every struct was the single
    // most visible departure from the real map. Identity now comes from
    // SELECTING the struct, which is how the game answers the same question.
  }

  // ══════════════════════════════════════════════════════════════════════════
  // Animation queue — transcribed from data_structures/AnimationEventQueue.js
  //
  // Strictly serial: one animation plays, and its completion pulls the next.
  // Not a rAF loop. When it drains, deferred state reconciliation runs — that
  // is what stops a snapshot landing mid-sequence from clobbering the partial
  // health values the sequence is animating toward.
  // ══════════════════════════════════════════════════════════════════════════

  /* ── PiP bubble — combat happening off-screen ──────────────────────────
     Lives in raidview-pip.js. `state` is a thunk; the rest are declarations
     (hoisted whole), so the bubble can be wired here, above the queue that
     offers it every sequence. */
  var pipModule = window.RaidPip({
    state: function () { return state; }, domId: domId, currentHealth: currentHealth, renderStill: renderStill,
    stillFlags: stillFlags, flipsLayer: flipsLayer, lottiePath: lottiePath, layerZ: layerZ,
    // The bubble plays the SAME template bundle as the tile; without the
    // swap it showed the template's baked hull (a Destroyer for every water
    // fight) while the tile showed the right struct.
    injectStructArt: injectStructArt,
  });
  var isAttackSequence = pipModule.isAttackSequence, pip = pipModule.pip, pipClear = pipModule.pipClear;
  var pipOnAnimation = pipModule.pipOnAnimation, pipUpdateVisibility = pipModule.pipUpdateVisibility;
  var pipRequestHide = pipModule.pipRequestHide, pipOffscreen = pipModule.pipOffscreen;

  var queue = [];
  var playing = false;
  var pendingReconcile = null;
  var currentEvent = null;

  /* The simulator can outrun its own animations: two fleets firing on 2 s
   * blocks queue several sequences a block, the bars step only as each one
   * plays, and the map fell further behind every block (measured: a backlog
   * of 10 and growing). Past SIM_BACKLOG the queue FAST-FORWARDS: every
   * waiting event lands its health and wreckage at once, as if it had played,
   * and only the animations are skipped. Dropping them outright instead lost
   * their damage until the next quiet moment, which in a busy battle never
   * comes. Live raids keep every animation — 6 s blocks, sparse fights. */
  var SIM_BACKLOG = 3;
  function enqueue(ev) {
    if (params.sim === '1' && queue.length >= SIM_BACKLOG) {
      queue.forEach(applyEventHealth);
      applyEventHealth(ev);
      queue.length = 0;
      repaintAllBadges();
      return;
    }
    queue.push(ev);
    if (!playing && !scene.paused) playNext();
  }

  function playNext() {
    if (!queue.length) {
      playing = false;
      // Reaction indicators superseded the status ones while the sequence
      // ran (Design System, Unit Tile); the fight is over, so bring them back.
      repaintAllBadges();
      // The fight is over (for now) — retract the bubble the way the game
      // does on ANIMATION_QUEUE_EMPTY.
      if (pip.structId) pipRequestHide();
      if (pendingReconcile) {
        var fn = pendingReconcile;
        pendingReconcile = null;
        fn();
      }
      if (pendingBanner) {
        var banner = pendingBanner;
        pendingBanner = null;
        banner();
      }
      return;
    }
    // r24 6C: Pause holds the next beat; Resume plays it (resume() calls back here).
    if (scene.paused) { playing = false; return; }
    var wasIdle = !playing;
    playing = true;
    // First event of a sequence: clear the persistent icons so a reaction
    // indicator is never competing with them on the same tile.
    if (wasIdle) repaintAllBadges();
    var ev = queue.shift();
    currentEvent = ev;
    if (params.sim === '1' && state.structsById[ev.structId]) paintBadges(state.structsById[ev.structId]);
    runAnimation(ev, function () { currentEvent = null; playNext(); });
  }

  /* Still-visibility rules, straight from the factory's AnimationEvent flags:
   * `showStructStillDuringAnimation` is TRUE only for evades (the struct
   * visibly dodges); every attack/impact/shake/destroy HIDES the still while
   * it plays — the attack bundles contain the firing struct themselves, so a
   * visible still would double the sprite. `showStructStillAfterAnimation` is
   * false only for destroys. Derived from the names rather than carried as
   * flags, because the mapping is total. */
  function stillFlags(names) {
    var evadeOnly = names.length > 0 && names.every(isEvadeName);
    var destroys = names.some(function (n) { return String(n).indexOf('DESTROY_') === 0; });
    return { during: evadeOnly, after: !destroys };
  }

  function setStillHidden(structId, hidden) {
    var still = document.getElementById(domId('struct', structId));
    if (still) still.classList.toggle('rv-invisible', !!hidden);
  }

  /* Swap the struct's own art into a loaded lottie SVG — the game's
   * MapStructLottieAnimationSVG.configStructImages(), which we never
   * replicated. The type-agnostic bundles (deployment_*, destroy_*, move_*,
   * shake_*) are TEMPLATES: they ship with placeholder struct art baked into
   * tagged layers (`g.struct_init` in destroy_water is literally the
   * Destroyer hull), and the game replaces those images after the SVG builds.
   * Playing the bundle raw is why a Destroyer appeared whenever any water
   * struct was destroyed.
   *
   * Layer semantics, from StructStillBuilder/configStructImages: `init` shows
   * the struct's CURRENT state (dmg art unless at full health), `dmg` always
   * the damaged art, top/bottom layers the detail PNGs. A slot the struct has
   * no art for is emptied — the webapp's falsy-src branch clears the group
   * rather than leaving the placeholder. */
  var ANIM_ART_LAYERS = ['struct_init', 'struct_dmg',
    'struct_top_layer_1', 'struct_top_layer_2', 'struct_bottom_layer_1'];
  function injectStructArt(box, s, hp) {
    if (!box || !s) return;
    var art = ART[s.type_slug];
    var atFull = s.max_health > 0 && hp != null && hp >= s.max_health;
    var srcs = {
      struct_init: art ? artPath(art.dir, atFull ? 'struct-base' : 'struct-dmg') : null,
      struct_dmg: art ? artPath(art.dir, 'struct-dmg') : null,
      struct_top_layer_1: art && art.top && art.top[0] ? artPath(art.dir, art.top[0]) : null,
      struct_top_layer_2: art && art.top && art.top[1] ? artPath(art.dir, art.top[1]) : null,
      struct_bottom_layer_1: art && art.bottom && art.bottom[0] ? artPath(art.dir, art.bottom[0]) : null,
    };
    ANIM_ART_LAYERS.forEach(function (cls) {
      var g = box.querySelector('.' + cls);
      if (!g) return;                       // template has no such layer
      var img = g.querySelector('image');
      if (!img) return;
      if (srcs[cls]) {
        // Lottie writes xlink:href; new browsers read href. Set both.
        img.setAttribute('href', srcs[cls]);
        img.setAttribute('xlink:href', srcs[cls]);
      } else {
        img.parentNode.removeChild(img);
      }
    });
  }

  /* ── Sound ──
   * The cue table lives in sound-catalogue.js and is shared with the game
   * window, so the Map Viewer and the game name the same mount for the same
   * moment. Both engine and catalogue are optional here (the raid harness
   * loads neither). */
  var idleSounds = {};
  function soundCues(ev, names, s) {
    var S = window.StructsSound, C = window.StructsSoundCatalogue;
    if (!S || !C) return;
    try {
      var cues = C.animationCues(names, {
        typeSlug: ev.typeSlug || (s && s.type_slug),
        targetAmbit: s && s.ambit ? String(s.ambit).toLowerCase() : null,
        healthAfter: ev.healthAfter,
        counter: !!ev.counter,
        passiveWeaponry: s && s.passive_weaponry,
      });
      for (var i = 0; i < cues.length; i++) S.cue(cues[i].candidates, cues[i].ctx);
    } catch (e) { /* a sound must never stop the choreography */ }
  }
  function soundEndCues(names) {
    var S = window.StructsSound, C = window.StructsSoundCatalogue;
    if (!S || !C || !names || !names.length) return;
    try {
      var cues = C.animationEndCues(names[names.length - 1], {});
      for (var i = 0; i < cues.length; i++) S.cue(cues[i].candidates, cues[i].ctx);
    } catch (e) { /* silent */ }
  }
  function soundIdleStart(s) {
    var S = window.StructsSound;
    if (!S || idleSounds[s.id]) return;
    try { idleSounds[s.id] = S.loop(['ambient.' + s.type_slug], 'idle:' + s.id); } catch (e) { /* silent */ }
  }
  function soundIdleStop(structId) {
    var S = window.StructsSound, h = idleSounds[structId];
    if (!h) return;
    delete idleSounds[structId];
    if (S) { try { S.stop(h); } catch (e) { /* silent */ } }
  }

  /* Play one queue event over a struct, then hand back control.
   *
   * ALL of the event's names play SIMULTANEOUSLY — impact and shake are two
   * layers of one moment, and the event completes when the LAST of them does
   * (AnimationEvent: "the names of the animations to play simultaneously";
   * prepareAnimationLifecycle counts them down). `healthAfter` is applied at
   * completion, so a three-shot burst steps the bar down three times — and a
   * snapshot that has already moved past this shot cannot erase the
   * intermediate frames. */
  /* An event's outcome on the board — the health it lands on, and wreckage at
   * 0 — applied when its animation completes, or straight away when the
   * simulator fast-forwards a backlog (see enqueue). */
  function applyEventHealth(ev) {
    var s = state.structsById[ev.structId];
    if (ev.healthAfter == null || !s) return;
    var still = document.getElementById(domId('struct', ev.structId));
    var hud = document.getElementById(domId('hud', ev.structId));
    state.liveHealth[ev.structId] = ev.healthAfter;
    if (still) renderStill(still, s, ev.healthAfter);
    if (hud) renderHud(hud, s, ev.healthAfter);
    if (ev.healthAfter === 0 && still) still.innerHTML = '';
    // Mark wreckage in STATE, not just the DOM: the tile then shows the
    // destroyed badge (previously unreachable — snapshots drop destroyed
    // structs, so `destroyed` was never true) until the next snapshot
    // removes it, and nothing can resurrect the sprite meanwhile.
    if (ev.healthAfter === 0) s.destroyed = true;
    if (window.RaidMap) window.RaidMap.refreshCells(s.destroyed ? null : s.id);
  }

  /* The reaction badge lives INSIDE the HUD tile, which is hidden for the
   * duration of the animation — so it opts back into visibility, exactly as
   * the game's .map-struct-hud-reaction-badge does. One at a time. */
  function showReactionBadge(hud, badge) {
    clearReactionBadge(hud);
    if (!badge) return;
    var img = el('img', 'rv-reaction-badge');
    img.src = 'img/sui/icon/' + badge + '.png';
    img.alt = '';
    hud.appendChild(img);
  }
  function clearReactionBadge(hud) {
    var old = hud.querySelector('.rv-reaction-badge');
    if (old) old.remove();
  }

  function runAnimation(ev, done) {
    var mount = document.getElementById(domId('anim', ev.structId));
    var still = document.getElementById(domId('struct', ev.structId));
    var hud = document.getElementById(domId('hud', ev.structId));
    var s = state.structsById[ev.structId];
    var names = ev.names || [];
    var flags = stillFlags(names);

    var finish = function () {
      applyEventHealth(ev);
      // The HUD tile comes back once the animation is done (the game's
      // ANIMATION_END handler), already redrawn at the health it reached.
      if (hud) { clearReactionBadge(hud); hud.classList.remove('rv-invisible'); }
      // Restore the still unless this was a destroy — and never resurrect a
      // struct the sequence just emptied.
      if (still && flags.after && ev.healthAfter !== 0) syncStill(ev.structId);
      // A hook for sequences with side effects between their steps — the
      // game's `AnimationEvent.onAnimationEnd` (a move re-seats the struct
      // after DEPART and before ARRIVE).
      // The hook runs with this event still current, so a loop it wants to
      // start (a build completing on an extractor) must not read the event
      // as "still animating": mark it ending first.
      ev._ending = true;
      if (params.sim === '1' && state.structsById[ev.structId]) paintBadges(state.structsById[ev.structId]);
      if (typeof ev.onEnd === 'function') { try { ev.onEnd(); } catch (e) { /* a hook must not wedge the queue */ } }
      soundEndCues(names);
      done();
    };

    // r24 6C: with reduced motion the scene cuts straight to the frame after.
    if (!mount || !window.lottie || !names.length || reducedMotion()) { finish(); return; }
    // The game hides the HUD tile while any animation plays over it
    // (MapStructHUDLayerComponent on ANIMATION): a health bar over an
    // explosion is noise, and the bar is redrawn on the way back.
    // …and in its place, when this animation IS the reaction, the mark that
    // says why: the game shows it on the tile and in the bubble both
    // (MapStructHUDLayerComponent.showAnimationState, webapp e5bc7511).
    if (hud) { hud.classList.add('rv-invisible'); showReactionBadge(hud, ev.badge); }

    // Offer the sequence to the Animation Bubble. It decides whether to show
    // one: only for attack sequences, and only while the acting tile is fully
    // off the scroll viewport ("should not appear when a unit is in view" —
    // Design System, Animation Bubble). Without this call the whole bubble
    // path is unreachable, which is precisely what it was.
    pipOnAnimation(ev, names[0]);

    // Sound: the same names the game plays, offered as cues. The engine plays
    // what a designer has mapped and records the rest for the tape.
    soundCues(ev, names, s);

    // The still hides while the animation owns the tile (evades excepted),
    // and the idle loop pauses with it.
    if (!flags.during) {
      pauseIdle(ev.structId);
      setStillHidden(ev.structId, true);
    }

    var pending = names.length;
    var finished = false;
    var oneDone = function () {
      pending--;
      if (pending <= 0 && !finished) {
        finished = true;
        mount.innerHTML = '';
        finish();
      }
    };

    names.forEach(function (name) {
      var box = document.createElement('div');
      box.className = 'rv-anim-layer' + (flipsLayer(name) ? ' rv-flip-layer' : '');
      box.style.zIndex = String(layerZ(name));
      mount.appendChild(box);
      var anim;
      try {
        anim = window.lottie.loadAnimation({
          container: box,
          renderer: 'svg',
          loop: false,
          autoplay: true,
          path: lottiePath(name, ev.typeSlug),
        });
      } catch (e) { oneDone(); return; }
      // Once the SVG exists, replace the template's baked placeholder struct
      // with this struct's own art (the game does this for every animation;
      // for the per-type bundles it is a no-op swap of identical art).
      anim.addEventListener('DOMLoaded', function () {
        injectStructArt(box, s, ev.healthAfter != null ? ev.healthAfter : currentHealth(s));
      });
      // Once per layer, whichever of complete / failure / timeout comes
      // first — a second call would count the layer down twice and end a
      // multi-layer moment early.
      var layerDone = false;
      var cleanup = function () {
        if (layerDone) return;
        layerDone = true;
        try { anim.destroy(); } catch (e2) {}
        oneDone();
      };
      anim.addEventListener('complete', cleanup);
      // A bundle that fails to load must not wedge the queue for good.
      anim.addEventListener('data_failed', cleanup);
      setTimeout(function () { if (anim && !anim.isLoaded) cleanup(); }, 4000);
      // Nor may one that loads and never completes: snapshots now WAIT for
      // the queue, so a stuck layer would freeze the whole board. No bundle
      // runs anywhere near this long.
      setTimeout(cleanup, 15000);
    });
  }

  /* Idle animation for the structs that have one — the works and, since webapp
   * 4e0f65cb, every fleet hull. Looped, and always behind combat: an
   * active_loop is (re)started only while the queue is idle, so it can never
   * interleave with a fight. */
  var IDLE_TYPES = {
    battleship: 1, command_ship: 1, cruiser: 1, destroyer: 1, field_generator: 1,
    frigate: 1, high_altitude_interceptor: 1, jamming_satellite: 1, mobile_artillery: 1,
    orbital_shield_generator: 1, ore_bunker: 1, ore_extractor: 1, ore_refinery: 1,
    pursuit_fighter: 1, sam_launcher: 1, stealth_bomber: 1, submersible: 1, tank: 1,
  };
  /* The game splits them (StructType.hasContinuousActiveLoopAnimation): these
   * three run without a break from the moment the struct is online. Every other
   * loop is occasional idle movement, so each struct waits its own random time
   * before starting — otherwise a row of identical tanks all twitch in step. */
  var CONTINUOUS_IDLE = { field_generator: 1, ore_extractor: 1, ore_refinery: 1 };
  var IDLE_START_MAX_DELAY_MS = 15000;   // ANIMATION.ACTIVE_LOOP_MAX_START_DELAY_MS
  var idleAnims = {};
  var idleStartTimers = {};
  /* Whether a struct's loop has been drawn — the SVG built and its art in. The
   * still may only go once this is true, from every path, or re-showing a
   * struct mid-load blanks the tile the loading loop has yet to fill. */
  var idleDrawn = {};
  function cancelIdleStart(structId) {
    if (!idleStartTimers[structId]) return;
    try { clearTimeout(idleStartTimers[structId]); } catch (e) {}
    delete idleStartTimers[structId];
  }
  function startIdle(s) {
    if (!IDLE_TYPES[s.type_slug] || !window.lottie) return;
    // r24 6C: reduced motion shows the still; nothing on the scene loops.
    if (reducedMotion()) return;
    // The game plays the loop only while the struct is ONLINE
    // (showStructStill: offline → loop stops, still shows).
    if (s.online === false || s.built === false) return;
    // Stealth is drawn on the STILL — half opacity for most hulls, the
    // periscope-only art for a Submersible — and the loop bundle carries the
    // struct's own art, so a loop over a hidden struct erases the only sign
    // that it is hidden. The game's canPlayActiveLoop refuses the same way.
    if (s.hidden) return;
    if (idleAnims[s.id]) return;
    if (CONTINUOUS_IDLE[s.type_slug]) { beginIdle(s); return; }
    // A start already waiting keeps its delay rather than drawing a new one.
    if (idleStartTimers[s.id]) return;
    idleStartTimers[s.id] = setTimeout(function () {
      delete idleStartTimers[s.id];
      // It can go offline, die or start animating while the delay runs, so the
      // state is read again here rather than trusted from when it was armed.
      var now = (state.structsById && state.structsById[s.id]) || s;
      if (now.online === false || now.built === false || now.destroyed) return;
      if (now.hidden) return;
      if (isAnimating(now.id)) return;
      beginIdle(now);
    }, Math.random() * IDLE_START_MAX_DELAY_MS);
  }
  function beginIdle(s) {
    if (idleAnims[s.id]) return;
    var mount = document.getElementById(domId('idle', s.id));
    if (!mount) return;
    try {
      var anim = window.lottie.loadAnimation({
        container: mount, renderer: 'svg', loop: true, autoplay: true,
        path: lottiePath('ACTIVE_LOOP', s.type_slug),
      });
      idleAnims[s.id] = anim;
      /* The loop bundle CONTAINS the struct art, so the still has to hide or
       * the sprite doubles — but only once the loop is actually drawn. Fetching
       * the bundle and its images takes time, especially the first play of a
       * type, and hiding the still at load() left the tile empty for all of it
       * (webapp d394fa19: handleActiveLoopShown). The still is the bottom
       * layer, so leaving it up underneath until then cannot be seen. */
      var domReady = false;
      var settled = false;
      function drawn() {
        if (!domReady || settled) return;
        settled = true;
        // The loop can be torn down, or the struct go offline, die or vanish
        // into stealth, while its images load. Whatever did that has already
        // put the still where it belongs, so leave it alone.
        if (idleAnims[s.id] !== anim) return;
        var now = (state.structsById && state.structsById[s.id]) || s;
        if (now.online === false || now.built === false || now.destroyed || now.hidden) return;
        idleDrawn[s.id] = true;
        setStillHidden(s.id, true);
      }
      anim.addEventListener('DOMLoaded', function () {
        // Loop templates carry struct art layers too — swap in current-state
        // art so a damaged extractor doesn't idle at full health. This has to
        // land before the still goes, or the tile shows the template's
        // placeholder hull for a frame.
        injectStructArt(mount, s, currentHealth(s));
        domReady = true;
        // lottie fires loaded_images once every frame image has loaded or
        // failed; a bundle whose images are all ours, or that has none, never
        // fires it, so settle the wait here when the preloader is done.
        if (!anim.imagePreloader || anim.imagePreloader.loadedImages()) drawn();
      });
      anim.addEventListener('loaded_images', drawn);
      soundIdleStart(s);
    } catch (e) { /* no idle animation is not an error */ }
  }
  function pauseIdle(structId) {
    cancelIdleStart(structId);
    var a = idleAnims[structId];
    if (a) { try { a.stop(); } catch (e) {} }
    soundIdleStop(structId);
  }
  function stopIdle(structId) {
    cancelIdleStart(structId);
    var a = idleAnims[structId];
    soundIdleStop(structId);
    if (!a) return;
    try { a.destroy(); } catch (e) {}
    delete idleAnims[structId];
    delete idleDrawn[structId];
    var mount = document.getElementById(domId('idle', structId));
    if (mount) mount.innerHTML = '';
    setStillHidden(structId, false);
  }
  /* The struct's online state changed (a status delta, or its own switch):
   * the game's ShowStructStillEvent — start or stop the loop, and show
   * exactly one of loop/still. Never while the struct is animating: the
   * sequence's completion calls syncStill itself. */
  function syncIdle(s) {
    if (!s || isAnimating(s.id)) return;
    if (s.online === false || s.built === false || s.destroyed || s.hidden) stopIdle(s.id);
    else startIdle(s);
    syncStill(s.id);
  }
  function isAnimating(structId) {
    if (queue.some(function (ev) { return ev.structId === structId; })) return true;
    return !!(currentEvent && currentEvent.structId === structId && !currentEvent._ending);
  }
  /* Whichever of loop/still should show right now, show exactly one. */
  function syncStill(structId) {
    var a = idleAnims[structId];
    if (a) {
      try { a.goToAndPlay(0); } catch (e) {}
      // A loop that has not been drawn yet keeps the still up; beginIdle's own
      // wait takes it down when the art lands.
      setStillHidden(structId, !!idleDrawn[structId]);
      var idleStruct = state.structsById[structId];
      if (idleStruct) soundIdleStart(idleStruct);
    } else {
      setStillHidden(structId, false);
    }
  }
  function stopAllIdle() {
    Object.keys(idleAnims).forEach(stopIdle);
  }

  // ══════════════════════════════════════════════════════════════════════════
  // Choreography — turning a polled attack into a played sequence
  // ══════════════════════════════════════════════════════════════════════════

  /* The mark shown under a struct while it answers an attack, named as the game
   * names them (ANIMATION.BADGES, webapp e5bc7511). The target firing back is
   * NOT the same mark as a defender — or the planet's cannon — firing back on
   * its behalf, which is the distinction that release added. */
  var BADGE = {
    COUNTER_ATTACK: 'icon-counter-attack',
    DEFENDER_COUNTER: 'icon-defender-counter',
    BLOCK: 'icon-defender-block',
  };

  /* A weapon that fires several projectiles (the Starfighter's Attack Run)
   * writes one row for each, and only the volley's LAST row carries the
   * counters and the damage. Played row by row, the attack showed before the
   * counters that came first, once per projectile, so keep the last row alone
   * (StructListener.getVolleyResults, webapp b5278f3d). A row that leads up to
   * it has no outcome of its own, and the next row has the same target at the
   * same starting health. */
  function volleyResults(shots) {
    return (shots || []).filter(function (shot, i) {
      var next = shots[i + 1];
      return !(next
        && next.targetStructId === shot.targetStructId
        && numOf(next.targetHealthBefore) === numOf(shot.targetHealthBefore)
        && !truthy(shot.evaded) && !truthy(shot.evadedByPlanetaryDefenses) && !truthy(shot.targetCountered)
        && !(shot.eventAttackDefenderCounterDetail || []).length
        && !numOf(shot.damage));
    });
  }

  /* One attack row → the ordered animation events, sequenced exactly as the
   * game's StructListener does per volley:
   *   (a) each defender counter: its weapon animation, then the attacker's
   *       impact (and destroy if it killed the attacker);
   *   (b) the attacker's own weapon animation — unless (a) just killed it;
   *   (c) an evasion by the TARGET's own defence → its evade art; an
   *       interception by the planet's network → the Jamming Satellite's art;
   *   (d) a blocked shot lands on the BLOCKER, always;
   *   (e) the target's impact + shake ONLY when its health actually moved —
   *       an intercepted or absorbed shot shows nothing on the target;
   *   (f) the target's counter: its weapon, then the attacker's impact;
   *   (g) the planet's cannon: its weapon, then the attacker's impact.
   * Health is threaded from the shot's own before/after fields, never read
   * from live state (the poll runs seconds behind the stream). Pure, so the
   * harness can assert on it; choreograph feeds the result to the queue. */
  function planAttack(attack, structsById) {
    structsById = structsById || {};
    var events = [];
    var atk = structsById[attack.attacker_id];
    var atkType = attack.attacker_type || (atk && atk.type_name);
    var atkAmbit = attack.attacker_ambit || (atk && atk.ambit);
    var atkSlug = atk && atk.type_slug;
    var weapon = attack.weapon || PRIMARY;
    var running = numOf(attack.attacker_health_before);   // attacker HP as counters land
    var attackerDead = false;

    function attackAnim(structId, slug, weaponSystem, counter, badge) {
      events.push({
        structId: structId, typeSlug: slug,
        names: [weaponSystem === SECONDARY ? 'ATTACK_SECONDARY_WEAPON' : 'ATTACK_PRIMARY_WEAPON'],
        healthAfter: null,
        // A counter-fire, for the sound layer (the game's passive weaponry
        // cue); the animation itself is the same.
        counter: !!counter,
        // …and for the eye: the mark that says why this struct is firing.
        badge: badge || null,
      });
    }
    function destroyName(victim, ambitHint) {
      // Planetary structs sitting on water are destroyed with the LAND
      // animation — they stand on platforms. Straight from the factory.
      var ambit = ambitHint || (victim && victim.ambit);
      if (victim && victim.category === 'planet' && ambit === WATER) ambit = LAND;
      return 'DESTROY_' + String(ambit || LAND).toUpperCase();
    }
    function attackerHit(byType, byAmbit, byWeapon, dmg, killed) {
      var after = running == null ? null : Math.max(0, running - (dmg || 0));
      running = after;
      var r = resolveShotAnimation(byType, byAmbit, atkAmbit, byWeapon, after == null ? 1 : after, false, '');
      events.push({ structId: attack.attacker_id, typeSlug: atkSlug, names: r ? r.names : [], healthAfter: after });
      if (killed && !attackerDead) {
        attackerDead = true;
        events.push({ structId: attack.attacker_id, typeSlug: atkSlug, names: [destroyName(atk, atkAmbit)], healthAfter: 0 });
      }
    }

    volleyResults(attack.shots).forEach(function (shot) {
      (shot.eventAttackDefenderCounterDetail || []).forEach(function (c) {
        var cs = structsById[c.counterByStructId];
        attackAnim(c.counterByStructId, cs && cs.type_slug, c.counterByStructWeaponSystem, true,
          BADGE.DEFENDER_COUNTER);
        attackerHit(c.counterByStructType || (cs && cs.type_name),
          c.counterByStructOperatingAmbit || (cs && cs.ambit),
          c.counterByStructWeaponSystem, numOf(c.counterDamage), truthy(c.counterDestroyedAttacker));
      });
      if (!attackerDead && atk) attackAnim(attack.attacker_id, atkSlug, weapon);

      var tgt = structsById[shot.targetStructId];
      var tgtAmbit = shot.targetStructOperatingAmbit || (tgt && tgt.ambit);
      var hb = numOf(shot.targetHealthBefore), ha = numOf(shot.targetHealthAfter);
      // v0.22 (StructListener): a countered target's final health includes
      // REBOUND from an explosive attacker its counter killed, which happens
      // after the volley while the target is still alive. Show the volley's
      // own damage first, then the counter, then the rebound. An evaded or
      // blocked volley never damaged the target.
      var countered = truthy(shot.targetCountered);
      var missed = truthy(shot.evaded) || truthy(shot.evadedByPlanetaryDefenses) || truthy(shot.blocked);
      // Without a `damage` figure there is no volley/rebound split to make.
      var volleyDamage = missed ? 0 : numOf(shot.damage);
      var hv = (countered && hb != null && volleyDamage != null)
        ? Math.max(0, hb - volleyDamage)
        : ha;
      // A rebound only ever lowers health. Pre-v0.22 rows could pair a
      // mid-volley `targetHealthBefore` with the whole volley's `damage`;
      // never replay that as a heal.
      if (hv != null && ha != null && hv < ha) hv = ha;

      if (truthy(shot.evaded)) {
        var art = EVADE_ART[shot.evadedCause];
        events.push({ structId: shot.targetStructId, typeSlug: tgt && tgt.type_slug,
          names: art ? [art] : [], healthAfter: hv });
      } else if (truthy(shot.evadedByPlanetaryDefenses)
        && shot.evadedByPlanetaryDefensesCause === 'lowOrbitBallisticInterceptorNetwork') {
        var sat = planetaryStructOfType(structsById, 'jamming_satellite');
        if (sat) {
          events.push({ structId: sat.id, typeSlug: sat.type_slug,
            names: [EVADE_ART.lowOrbitBallisticInterceptorNetwork], healthAfter: null });
        }
      }

      if (truthy(shot.blocked) && shot.blockedByStructId) {
        var blocker = structsById[shot.blockedByStructId];
        var bAmbit = shot.blockedByStructOperatingAmbit || (blocker && blocker.ambit);
        var bAfter = numOf(shot.blockerHealthAfter);
        var rb = resolveShotAnimation(atkType, atkAmbit, bAmbit, weapon, bAfter == null ? 1 : bAfter, false, '');
        events.push({ structId: shot.blockedByStructId, typeSlug: blocker && blocker.type_slug,
          names: rb ? rb.names : [], healthAfter: bAfter, badge: BADGE.BLOCK });
        if (truthy(shot.blockerDestroyed)) {
          events.push({ structId: shot.blockedByStructId, typeSlug: blocker && blocker.type_slug,
            names: [destroyName(blocker, bAmbit)], healthAfter: 0 });
        }
      }

      if (hb != null && hv != null && hb !== hv) {
        var rt = resolveShotAnimation(atkType, atkAmbit, tgtAmbit, weapon, hv, false, '');
        events.push({ structId: shot.targetStructId, typeSlug: tgt && tgt.type_slug,
          names: rt ? rt.names : [], healthAfter: hv });
        if (truthy(shot.targetDestroyed) && !countered) {
          events.push({ structId: shot.targetStructId, typeSlug: tgt && tgt.type_slug,
            names: [destroyName(tgt, tgtAmbit)], healthAfter: 0 });
        }
      }

      if (countered) {
        attackAnim(shot.targetStructId, tgt && tgt.type_slug, shot.targetCounterWeaponSystem, true,
          BADGE.COUNTER_ATTACK);
        attackerHit(shot.targetStructType || (tgt && tgt.type_name), tgtAmbit,
          shot.targetCounterWeaponSystem, numOf(shot.targetCounteredDamage),
          truthy(shot.targetCounterDestroyedAttacker));
        // Rebound: the attacker's explosion lands after the counter.
        if (ha != null && hv !== ha) {
          var rr = resolveShotAnimation(atkType, atkAmbit, tgtAmbit, weapon, ha, false, '');
          events.push({ structId: shot.targetStructId, typeSlug: tgt && tgt.type_slug,
            names: rr ? rr.names : [], healthAfter: ha });
          if (truthy(shot.targetDestroyed)) {
            events.push({ structId: shot.targetStructId, typeSlug: tgt && tgt.type_slug,
              names: [destroyName(tgt, tgtAmbit)], healthAfter: 0 });
          }
        }
      }
    });

    if (truthy(attack.pdc_damage_to_attacker)) {
      var pdc = planetaryStructOfType(structsById, 'planetary_defense_cannon');
      if (pdc) {
        attackAnim(pdc.id, pdc.type_slug, PRIMARY, true, BADGE.DEFENDER_COUNTER);
        attackerHit('Planetary Defense Cannon', pdc.ambit, PRIMARY, numOf(attack.pdc_damage),
          truthy(attack.pdc_destroyed_attacker));
      }
    }

    // Safety net: whatever the parent detail says the attacker ended on
    // (recoil is not itemised per shot). Step the bar, and play the destroy
    // if it died and nothing above showed it.
    var after = numOf(attack.attacker_health_after);
    if (after != null && after !== running) {
      if (after === 0 && !attackerDead) {
        attackerDead = true;
        events.push({ structId: attack.attacker_id, typeSlug: atkSlug, names: [destroyName(atk, atkAmbit)], healthAfter: 0 });
      } else if (after !== 0) {
        events.push({ structId: attack.attacker_id, typeSlug: atkSlug, names: [], healthAfter: after });
      }
    }
    return events;
  }

  function choreograph(attack) {
    planAttack(attack, state.structsById).forEach(enqueue);
  }

  /* Arrivals and departures between two snapshots.
   *
   * A struct that appears was deployed (planetary) or flew in (fleet); one
   * that vanishes left. Destroyed structs are excluded — their destroy
   * animation has already played from the shot that killed them, and playing
   * a departure over the wreckage would read as an escape. */
  function choreographMovement(before, after) {
    Object.keys(after).forEach(function (id) {
      if (before[id]) {
        // Same struct, different seat, and no move frame played it (the
        // frame re-seats state before the snapshot, so a handled move shows
        // no difference here): arrive at the new tile.
        if (anchorKeyFor(before[id]) !== anchorKeyFor(after[id])) {
          enqueue({ structId: id, typeSlug: after[id].type_slug, names: ['MOVE_ARRIVE'], healthAfter: null });
        }
        return;
      }
      var s = after[id];
      var ambit = String(s.ambit || LAND).toUpperCase();
      enqueue({
        structId: id,
        typeSlug: s.type_slug,
        names: [s.category === 'planet' ? 'DEPLOYMENT_' + ambit : 'MOVE_ARRIVE'],
        healthAfter: null,
      });
    });
    Object.keys(before).forEach(function (id) {
      if (after[id]) return;
      if (state.liveHealth[id] === 0) return;      // destroyed, not departed
      enqueue({ structId: id, typeSlug: before[id].type_slug, names: ['MOVE_DEPART'], healthAfter: null });
    });
  }

  /* The banner the game shows when a raid ends. We render the PLANET OWNER's
   * view throughout, so a beaten-off raider is a victory and a successful raid
   * is a defeat — stated explicitly because the sign is easy to invert. */
  var TERMINAL_BANNER = {
    attackerDefeated: 'VICTORY_BANNER',
    attackerRetreated: 'VICTORY_BANNER',
    raidSuccessful: 'DEFEAT_BANNER',
    // `demilitarized` ends the raid without either side winning — no banner.
  };
  var bannerShownFor = null;
  var pendingBanner = null;

  /* The frame that ends a raid is emitted inside the transaction that
   * decided it, ahead of that transaction's attack event — so it arrives
   * before the volley that caused it has animated. Wait a moment for the
   * attack to land, then hold the banner until the sequence has played. */
  function requestBanner(status, fleetId) {
    setTimeout(function () {
      if (playing) pendingBanner = function () { showBanner(status, fleetId); };
      else showBanner(status, fleetId);
    }, 250);
  }

  function showBanner(status, fleetId) {
    var name = TERMINAL_BANNER[status];
    // A beaten fleet that is the LEFT side's own (only possible when neither
    // side is at home — the simulator) is that side's defeat.
    var snap = state.snapshot || {};
    if (status === 'attackerDefeated' && fleetId && snap.owner_fleet && fleetId === snap.owner_fleet) name = 'DEFEAT_BANNER';
    // ── P5-W: the banner by seat. The owner's view above is right for the defender
    // (and a spectator keeps it); when this install signs for the RAIDER, a landing
    // is its victory and a beaten-off raid its defeat (it read DEFEAT under "Raid landed").
    if (name && !snap.sim) {
      var raiderId = snap.raider_id || (window.RaidMap && window.RaidMap._mem ? window.RaidMap._mem().raider : null);
      if (raiderId && state.controlled && state.controlled[raiderId] && !(snap.owner && state.controlled[snap.owner])) {
        name = name === 'VICTORY_BANNER' ? 'DEFEAT_BANNER' : 'VICTORY_BANNER';
      }
    }
    // ── end P5-W ──
    if (!name) {
      // A non-terminal status means a fresh raid is under way, so re-arm the
      // banner — the same planet gets raided repeatedly (32% recur within an
      // hour) and each ending deserves its own.
      bannerShownFor = null;
      return;
    }
    if (bannerShownFor === status) return;
    bannerShownFor = status;
    if (window.StructsSound) {
      try { window.StructsSound.cue([name === 'VICTORY_BANNER' ? 'banner.victory' : 'banner.defeat'], { raid: status }); } catch (e) { /* silent */ }
    }
    if (!window.lottie) return;
    var host = document.getElementById('rv-banner');
    if (!host) return;
    host.innerHTML = '';
    host.style.display = 'flex';
    try {
      var a = window.lottie.loadAnimation({
        container: host, renderer: 'svg', loop: false, autoplay: true,
        path: lottiePath(name, null),
      });
      a.addEventListener('complete', function () {
        setTimeout(function () {
          try { a.destroy(); } catch (e) {}
          host.innerHTML = '';
          host.style.display = 'none';
        }, 2500);
      });
    } catch (e) { host.style.display = 'none'; }
  }

  function truthy(v) { return v === true || v === 'true' || v === 't' || v === 1 || v === '1'; }
  function numOf(v) {
    if (v == null) return null;
    var n = typeof v === 'number' ? v : parseFloat(String(v));
    return isNaN(n) ? null : n;
  }

  // ══════════════════════════════════════════════════════════════════════════
  // Header
  // ══════════════════════════════════════════════════════════════════════════
  // Lives in raidview-hud.js: the four HUD panels driven from the snapshot,
  // the portrait painter with its change guard, the battery ladder, and the
  // small formatters. `state`, `TARGET` and the comms module are read
  // through thunks.
  var hud = window.RaidHud({
    state: function () { return state; }, target: function () { return TARGET; },
    chat: function () { return chatState; }, paintComposerIdentity: function () { return paintComposerIdentity(); },
    // Live charge (per block heartbeat) for a player, else the snapshot's figure.
    chargeOfPlayer: function (pid, fallback) { return chargeOfPlayer(pid, fallback); },
    chargeSince: function (last) { return chargeSince(last); },
    seats: function (snap, viewerCharge) { return winSeats(snap, viewerCharge); },
  });
  /* The corner HUD's power reading carries its unit ("5 KW / 7 KW", not "5k/7k"). The map window shows that HUD
   * in FULL MAP; the Simulator has no power reading. */
  function wattsPair(text) {
    var m = /^\s*([\d.,]+)\s*([KMG]?)W?\s*\/\s*([\d.,]+)\s*([KMG]?)W?\s*$/i.exec(String(text == null ? '' : text));
    return m ? m[1] + ' ' + m[2].toUpperCase() + 'W / ' + m[3] + ' ' + m[4].toUpperCase() + 'W' : String(text == null ? '' : text).toUpperCase();
  }
  var renderHeader = function () {
    seatBars();
    hud.renderHeader();
    namePortraits();
    var snap = state.snapshot, energy = document.getElementById('rv-energy');
    if (energy && snap && !snap.sim && params.sim !== '1' && snap.owner_energy) energy.textContent = wattsPair(snap.owner_energy);
  };
  var renderSide = hud.renderSide, paintPfp = hud.paintPfp;
  var paintBattery = hud.paintBattery, whoLine = hud.whoLine, chargeLevel = hud.chargeLevel;
  var fmtAge = hud.fmtAge, humanStatus = hud.humanStatus, fmtNum = hud.fmtNum, setText = hud.setText;


  // ══════════════════════════════════════════════════════════════════════════
  // Tooltips — a port of the game's SUITooltip (sui/SUITooltip.js)
  // ══════════════════════════════════════════════════════════════════════════
  //
  // Same contract as the game's: press and hold (100 ms) on any element
  // carrying `data-sui-tooltip` shows a `.sui-tooltip` bubble positioned above
  // the trigger — or below it when `data-sui-mod-placement="bottom"` — and
  // releasing hides it. Ported rather than imported because the real one is an
  // ES module inside the game bundle, and this window must never load that
  // bundle (same origin as the game: it would share localStorage, which holds
  // the mnemonic). The styling comes from the shipped sui.css either way, so
  // the bubble is the game's, not a lookalike.
  //
  // This is the one piece of HUD interactivity kept live: a tooltip only
  // reveals information, which is precisely a spectator's job.
  function initTooltips() {
    var bubble = document.createElement('div');
    bubble.id = 'rv-tooltip';
    bubble.className = 'sui-tooltip';
    bubble.style.position = 'absolute';
    var timer = null;

    function hide() {
      bubble.classList.remove('sui-mod-show');
      if (bubble.parentElement) bubble.parentElement.removeChild(bubble);
      clearTimeout(timer);
    }

    function show(trigger) {
      clearTimeout(timer);
      if (bubble.parentElement) bubble.parentElement.removeChild(bubble);
      timer = setTimeout(function () {
        // The bubble lives in the HUD layer, not in the trigger's parent.
        // The game appends to the parent, and here that parent is the
        // portrait's 48px screen: an absolutely positioned box shrinks to
        // fit the width of its containing block, so the bubble came out one
        // word wide and wrapped every line ("Defender / — this / planet's").
        // The HUD layer is the full stage, scaled exactly as the panels are,
        // so the bubble keeps the panels' pixel size and the game's 320px
        // max width means what it says.
        var host = document.getElementById('rv-hud') || trigger.parentElement;
        if (!host) return;
        host.appendChild(bubble);
        // `esc` is what makes this safe, and it is NOT belt-and-braces: this
        // comment used to say the text was "ours (never user content)", which
        // is false — the defender portrait's tooltip carries a player's
        // on-chain NAME, and players choose those. Escaping each segment
        // is the only thing standing between a name of `<img src=x
        // onerror=…>` and script running in somebody else's raid window.
        // Do not remove it as redundant.
        //
        // Shape: the first line of a multi-line tooltip is what the thing IS
        // and is set as a label (the design system's small uppercase strip,
        // the way a data card names its row); the lines after it are the
        // facts, in body text. A one-line tooltip is just its line.
        var lines = String(trigger.dataset.suiTooltip || '').split('\n')
          .map(function (l) { return l.trim(); }).filter(function (l) { return l; });
        bubble.innerHTML = '';
        if (lines.length > 1) {
          var label = document.createElement('div');
          label.className = 'rv-tip-label sui-text-label';
          label.textContent = lines.shift();
          bubble.appendChild(label);
        }
        var body = document.createElement('div');
        body.className = 'rv-tip-body';
        body.innerHTML = lines.map(esc).join('<br>');
        bubble.appendChild(body);
        bubble.classList.add('sui-mod-show');
        place(bubble, trigger, host, trigger.dataset.suiModPlacement === 'bottom');
      }, 100);
    }

    /* The trigger's box in the host's LAYOUT coordinates — offsets summed up
     * the offset-parent chain, so the HUD's scale transform (which changes
     * screen pixels, not layout) cancels out. */
    function boxIn(node, host) {
      var x = 0, y = 0, n = node;
      while (n && n !== host) { x += n.offsetLeft; y += n.offsetTop; n = n.offsetParent; }
      return { left: x, top: y, width: node.offsetWidth, height: node.offsetHeight };
    }

    // Horizontally centre, then sit above/below — flipping to the other side
    // when there is not enough room, exactly as SUIUtil does — against the
    // HOST's edges, which are the stage's.
    function place(bub, origin, host, below) {
      var o = boxIn(origin, host);
      var W = host.clientWidth || window.innerWidth, H = host.clientHeight || window.innerHeight;
      var gap = 4;
      // `SUIUtil.horizontallyCenter`, ported in full. Centring plus a
      // `Math.max(0, …)` floor only guards the LEFT edge, so a trigger in the
      // right-hand action bar pushed most of its tooltip past the window —
      // there has to be a matching right-edge case that aligns the bubble's
      // right edge to the trigger's instead.
      var centred = o.left - (bub.offsetWidth - o.width) / 2;
      if (centred < gap) bub.style.left = Math.max(gap, o.left) + 'px';
      else if (centred + bub.offsetWidth > W - gap) bub.style.left = Math.max(gap, Math.min(o.left + o.width, W - gap) - bub.offsetWidth) + 'px';
      else bub.style.left = centred + 'px';
      var fitsBelow = (H - (o.top + o.height)) >= bub.offsetHeight + gap;
      var fitsAbove = o.top >= bub.offsetHeight + gap;
      var putBelow = below ? (fitsBelow || !fitsAbove) : (!fitsAbove && fitsBelow);
      bub.style.top = putBelow
        ? (o.top + o.height + gap) + 'px'
        : (o.top - bub.offsetHeight - gap) + 'px';
    }

    function triggerFor(node) {
      for (var n = node; n && n !== document.body; n = n.parentElement) {
        if (n.dataset && n.dataset.suiTooltip) return n;
      }
      return null;
    }

    document.body.addEventListener('mousedown', function (e) {
      var t = triggerFor(e.target);
      if (t) show(t);
    }, { passive: true });
    window.addEventListener('mouseup', hide, { passive: true });
    // A tooltip left showing while the pointer leaves would never clear.
    window.addEventListener('blur', hide, { passive: true });
  }

  /* Escapes BOTH quote characters, not just the double.
   *
   * Its one caller puts the result in element content, where a bare `'` is
   * harmless — so this is not a live hole. It is completed anyway because the
   * next caller is the dangerous one: a helper that is safe in element context
   * and unsafe in a single-quoted attribute is a trap for whoever reuses it,
   * and the Rust `html_escape()` this mirrors already covers both. */
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return {
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
      }[c];
    });
  }

  // ══════════════════════════════════════════════════════════════════════════
  // Battle log — every planet_activity row for this planet
  // ══════════════════════════════════════════════════════════════════════════
  //
  // The deliberate exception to map parity: the game never shows a planet's
  // whole recorded history in one place, and for a spectator that history IS
  // the story. Collapsed by default so the map stays the focus.
  // Lives in raidview-log.js: the rows, the live stream's ceiling, the
  // filter strip and the rendering. `state` is read through a thunk: the log
  // is wired before the first snapshot exists.
  var log = window.RaidLog({
    el: el, humanStatus: humanStatus, state: function () { return state; },
  });
  var logState = log.logState, applyLog = log.applyLog, refreshLog = log.refreshLog;
  var renderLog = log.renderLog, renderLogError = log.renderLogError, LOG_LIMIT = log.LOG_LIMIT;

  /* The bar under the board holds the ticker: a failure's line is dismissed by a click. (The rail beside the
   * board shows only where it is given a room of its own: the Simulator's talk, `data-sim-talk`.) */
  function wireFoot() {
    var n = document.getElementById('rv-note');
    if (n) n.addEventListener('click', function () { if (n.classList.contains('stays')) note(null); });
  }

  function initLog() {
    // The zoom toggle shares this bar; wire it here so both controls in the
    // strip are set up in one place.
    observeBoardViewport();
    /* Framed by the map window (`embed=1`), the rail is never drawn: the window that
     * frames this page reads and writes the place's Messages itself, so nothing is read for a rail nobody sees.
     * The Simulator's rail (its own room) is wired as before. */
    if (params.embed !== '1' || params.sim === '1') {
      wireChat();
      wireComposer();
    }
    var fit = document.getElementById('rv-fit-toggle');
    if (fit) {
      syncFitToggle();
      fit.addEventListener('click', function () {
        setFitMode(fitMode() === 'full' ? 'zoom' : 'full');
      });
    }
    /* A log that IS the card is never collapsed. The panel ships collapsed
     * because on the map it sits under the board and starts out of the way —
     * but here there is no board, and the control that would open it is
     * hidden (see `data-only="log"` in raidview.html), so the card rendered
     * as an empty black box with a `show` link that had no business existing. */
    if (document.documentElement.getAttribute('data-only') === 'log') {
      logState.open = true;
      var panel = document.getElementById('rv-log');
      if (panel) panel.classList.remove('rv-collapsed');
      refreshLog();
    }
    var toggle = document.getElementById('rv-log-toggle');
    if (!toggle) return;
    toggle.addEventListener('click', function () {
      logState.open = !logState.open;
      document.getElementById('rv-log').classList.toggle('rv-collapsed', !logState.open);
      toggle.textContent = logState.open ? 'hide' : 'show';
      // No refit call here: `observeBoardViewport` watches the scroll box and
      // refits whenever this panel actually changes its height. Doing it from
      // the click handler meant guessing how many frames the panel takes to
      // lay out — one frame was not enough, and the board stayed fitted to a
      // viewport that no longer existed.
      if (logState.open) refreshLog();
    });
  }

  /* The ticker in the bar under the board (redesign D). `opts.act` marks a
   * line about one of our acts: `hold` keeps it while the act is in flight,
   * `ttl` fades a success, `stays` keeps a failure until it is clicked. A
   * snapshot's empty notice (`opts.snapshot`) never wipes an act's line that
   * is still meant to show. */
  var noteTimer = null, noteAct = null;
  function note(text, kind, opts) {
    opts = opts || {};
    var n = document.getElementById('rv-note');
    if (!n) return;
    if (!text && opts.snapshot && noteAct && (noteAct.stays || Date.now() < noteAct.until)) return;
    clearTimeout(noteTimer);
    noteAct = null;
    n.innerHTML = '';
    // The simulator shows only what went WRONG: a refusal or a failed tx.
    // Progress ("…submitted — tx …") is already on the board as the bar's
    // lock and the animation that follows.
    if (params.sim === '1' && kind !== 'sui-mod-destructive') text = null;
    // The map window has no bar under the board: its ticker carries the line.
    if (WIN) {
      if (text && window.parent && window.parent !== window) {
        var origin = String(location.origin || '');
        try { window.parent.postMessage({ type: 'rv-note', text: String(text), kind: kind || '' }, origin === 'null' || !origin ? '*' : origin); } catch (e) { /* gone */ }
      }
      return;
    }
    if (!text) { n.className = ''; n.removeAttribute('title'); return; }
    n.className = 'on' + (opts.stays ? ' stays' : '');
    if (opts.stays) n.setAttribute('title', 'Click to dismiss'); else n.removeAttribute('title');
    var a = el('div', 'sui-message-inline-alert ' + (kind || 'sui-mod-secondary'));
    a.appendChild(el('i', 'icon-alert sui-icon sui-icon-md'));
    var t = el('div', 'sui-message-inline-alert-text', text);
    a.appendChild(t);
    n.appendChild(a);
    if (opts.act) noteAct = { until: opts.hold ? Infinity : Date.now() + (opts.ttl || 0), stays: !!opts.stays };
    if (opts.ttl) {
      noteTimer = setTimeout(function () {
        if (noteAct && !noteAct.stays) { noteAct = null; n.innerHTML = ''; n.className = ''; }
      }, opts.ttl);
    }
  }
  /* What an act's result says, in player words: no `[vplayer N]` and no
   * transaction hash (the façade's receipt carries both). */
  function playerWords(t) {
    return String(t == null ? '' : t)
      .replace(/\[vplayer \d+\]\s*/gi, '')
      .replace(/\b(?:tx\s+)?[0-9A-Fa-f]{16,}\b/g, '')
      .replace(/\s+([:·,.])/g, '$1')
      .replace(/[\s—–-]+$/, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }
  var NOTE_SENT_MS = 4000;

  // ══════════════════════════════════════════════════════════════════════════
  // Event wiring
  // ══════════════════════════════════════════════════════════════════════════

  function applySnapshot(payload) {
    var snap = payload.snapshot;
    if (!snap) return;
    var generationChanged = payload.generation !== state.generation;
    // A snapshot landing MID-SEQUENCE rebuilds every mount the sequence is
    // animating into: the lottie completes into a detached node and the
    // fight goes invisible. The game defers state-driven renders until the
    // queue drains (RENDER_STRUCT_HUD → deferredHudRenders); the whole
    // snapshot waits here for the same reason. The newest one wins. A
    // re-target (generation change) still lands at once — it clears the
    // queue itself.
    if (playing && !generationChanged) {
      pendingReconcile = function () { applySnapshot(payload); };
      return;
    }
    state.generation = payload.generation;
    state.snapshot = snap;
    // The log is per-planet: load it once the planet is known, and reload it
    // when a followed fleet re-targets us at a DIFFERENT planet (the old
    // planet's history is not this window's subject any more).
    if (logState.open && (logState.pending || logState.planetId !== snap.planet_id)) {
      logState.planetId = snap.planet_id;
      refreshLog();
    }
    if (generationChanged) {
      // The window re-targeted (a followed fleet moved). Nothing from the old
      // planet may survive — including in-flight animations.
      queue.length = 0;
      playing = false;
      stopAllIdle();
      pipClear();
      state.liveHealth = {};
      // A new planet gets its own end-of-raid banner; without this reset the
      // window would refuse to show one after having shown it elsewhere.
      bannerShownFor = null;
      pendingBanner = null;
      simSeen = {}; simDead = {}; simBeatFielded = null;
    }
    var previous = state.structsById;
    state.structsById = {};
    (snap.structs || []).forEach(function (s) { state.structsById[s.id] = s; });
    // Struct types are cached backend-side and never change; keep the last
    // good catalogue if a snapshot arrives without one rather than emptying
    // the Action Bar mid-raid.
    if (snap.struct_types && Object.keys(snap.struct_types).length) {
      state.structTypes = snap.struct_types;
    }
    state.planetaryShield = snap.planetary_shield;
    state.raidStatus = snap.raid_status;
    // The snapshot is authoritative about who (if anyone) is raiding; drop any
    // stream-tracked raider it contradicts, so a stale value can't keep the
    // enemy action bar open or hold the fog off a quiet planet.
    state.raidingFleet = snap.raiding_fleet || null;

    // Snapshot health is authoritative once the queue has drained; while it is
    // playing, the sequence's own values win.
    if (!playing) state.liveHealth = {};
    // The head and each player's lastAction, for per-block charge. A local
    // lastAction from an action sent since is kept until the chain's own
    // has caught up with it — a snapshot read just before inclusion would
    // otherwise hand the charge back for one cycle.
    if (Number(snap.height) > state.height) state.height = Number(snap.height);
    state.lastAction = {};
    if (snap.owner && snap.owner_last_action != null) state.lastAction[snap.owner] = Number(snap.owner_last_action);
    if (snap.raider_id && snap.raider_last_action != null) state.lastAction[snap.raider_id] = Number(snap.raider_last_action);
    Object.keys(state.chargeOverride).forEach(function (pid) {
      var known = state.lastAction[pid];
      if (known == null || known >= state.chargeOverride[pid].block) delete state.chargeOverride[pid];
    });

    // The rebuild replaces every mount, so every idle player must go first or
    // lottie keeps animating into detached nodes forever.
    var focusedStruct = document.activeElement.closest('#rv-map [data-sid]')?.dataset.sid;
    stopAllIdle();
    buildGrid(snap);
    var unplaced = placeStructs(snap.structs || []);
    (snap.structs || []).forEach(startIdle);
    if (!requestedStruct) focusOnOpen();
    // Only diff against a real previous state on the same planet — the first
    // snapshot would otherwise deploy the entire garrison at once.
    if (!generationChanged && Object.keys(previous).length) {
      choreographMovement(previous, state.structsById);
    }
    // A pending build whose tile is now occupied has materialised; an
    // in-flight action whose end state the snapshot shows has landed.
    Object.keys(state.pendingBuilds).forEach(function (key) {
      var mount = anchors[key];
      var stale = Date.now() - (state.pendingBuilds[key].at || 0) > PENDING_BUILD_MAX_MS;
      if (!mount || occupied(mount) || stale) delete state.pendingBuilds[key];
      else paintPendingTile(key);            // the rebuild wiped the indicator
    });
    settleExecuting();
    if (state.pending) markTargets();
    if (snap.raid_status) showBanner(snap.raid_status);
    renderHeader();
    paintSimStanding();
    if (window.RaidMap) window.RaidMap.render();          // P5-M: the race readout
    var notices = [];
    if (snap.warning) notices.push(snap.warning);
    // P5-M: the Map draws structs with no free tile under `+N`.
    if (unplaced && !window.RaidMap) notices.push(unplaced + ' struct(s) had no free tile (a second fleet contests the same slots).');
    if (unmatchedShots) notices.push(unmatchedShots + ' shot(s) had no matching animation and were shown as a health change only.');
    note(notices.join(' ') || null, snap.warning ? 'sui-mod-warning' : 'sui-mod-secondary', { snapshot: true });
    if (requestedStruct) revealRequestedStruct();
    else if (focusedStruct && state.structsById[focusedStruct] && window.RaidMap) window.RaidMap.focusStruct(focusedStruct, true);
  }

  /* A live delta from the GRASS stream. These arrive INSTANTLY, ahead of the
   * choreography describing them, so they update state and the HUD but never
   * jump the animation queue. */
  function applyDelta(d) {
    state.lastEventMs = Date.now();
    var detail = d.detail || {};

    if (d.category === 'shield_change') {
      var sh = numOf(detail.planetary_shield != null ? detail.planetary_shield : detail.shield);
      if (sh != null) state.planetaryShield = sh;
    } else if (d.category === 'raid_status') {
      state.raidStatus = detail.status || state.raidStatus;
      // Track WHO is raiding, not just the status: the HUD's enemy action bar
      // and the fog of war both key off an attacker being present, and the
      // stream knows seconds before the next snapshot does. A terminal status
      // means the attacker is gone, so the fog should close again.
      var over = TERMINAL_RAID_STATUSES.indexOf(detail.status) >= 0;
      // A status about ANOTHER fleet (one defeated while a different raider
      // stays) leaves the current raider in place.
      var aboutRaider = !detail.fleet_id || !state.raidingFleet || detail.fleet_id === state.raidingFleet;
      if (over && aboutRaider) state.raidingFleet = null;
      else if (!over) state.raidingFleet = detail.fleet_id || state.raidingFleet;
      renderHeader();
      // The fog spans the attacker half, so its presence changes with theirs.
      // ── P5-W: a rebuild replaces every mount, so the structs are placed again
      // (the map stood empty until the next snapshot) and the idle players restart
      // on the new mounts (they kept animating into detached nodes).
      if (state.snapshot) {
        stopAllIdle();
        buildGrid(state.snapshot);
        var nowStructs = Object.keys(state.structsById).map(function (k) { return state.structsById[k]; });
        placeStructs(nowStructs);
        nowStructs.forEach(startIdle);
        if (state.pending) markTargets();
        if (window.RaidMap) window.RaidMap.render();
      }
      // ── end P5-W ──
      // The stream is the first to know a raid ended — several seconds ahead
      // of the next snapshot, which is when the banner should land.
      if (detail.status) requestBanner(detail.status, detail.fleet_id);
    } else if (d.category === 'struct_health') {
      var id = detail.struct_id || detail.structId;
      var hp = numOf(detail.health);
      // While a sequence is playing, its own healthAfter values own the bar —
      // otherwise the stream would fast-forward past the frames being drawn.
      if (id && hp != null && !playing) {
        state.liveHealth[id] = hp;
        var s = state.structsById[id];
        var still = document.getElementById(domId('struct', id));
        var hud = document.getElementById(domId('hud', id));
        if (s && still) renderStill(still, s, hp);
        if (s && hud) renderHud(hud, s, hp);
        if (s && window.RaidMap) window.RaidMap.refreshCells(id);
      }
    } else if (d.category === 'struct_status') {
      detail.__subject = d.subject;
      applyStatusDelta(detail);
    } else if (d.category === 'struct_move') {
      applyMoveDelta(detail);
    } else if (d.category === 'struct_defense_add' || d.category === 'struct_defense_remove') {
      applyDefenseDelta(d.category === 'struct_defense_add', detail);
    } else if (d.category === 'struct_block_build_start') {
      // The chain has the struct; the forced snapshot brings its type and
      // seat. Nothing to draw yet, but a build sent from here is confirmed.
      settleExecuting({ buildStarted: true, player: subjectPlayer(d.subject) });
      noteBuildStarted(detail.struct_id || detail.structId, subjectPlayer(d.subject));
    }
    renderHeader();
    paintSimStanding();
    if (window.RaidMap) window.RaidMap.render();          // P5-M
  }

  /* The start frame supplies the ID needed by the pending tile's Cancel button. */
  function noteBuildStarted(structId, player) {
    if (!structId || !player) return;
    var builds = Object.values(state.pendingBuilds);
    if (builds.some(function (build) { return build.structId === structId; })) return;
    var candidates = builds.filter(function (build) { return !build.structId && build.actor === player; });
    // Without a slot on the frame, only the snapshot can disambiguate simultaneous builds.
    if (candidates.length !== 1) return;
    candidates[0].structId = structId;
    refreshBar();
  }
  /* The struct a pending build was waiting on is gone (its cancel landed,
   * or the chain undid it): the tile is free again. */
  function forgetPendingStruct(structId) {
    var hit = false;
    Object.keys(state.pendingBuilds).forEach(function (k) {
      if (state.pendingBuilds[k].structId === structId) { delete state.pendingBuilds[k]; paintPendingTile(k); hit = true; }
    });
    if (hit) { settleExecuting(); refreshBar(); }
  }

  /* `structs.planet.<planet>.<player>` — the player a planet-scoped frame is
   * about, or null when the subject does not say. */
  function subjectPlayer(subject) {
    var parts = String(subject || '').split('.');
    var last = parts[parts.length - 1];
    return /^1-\d+$/.test(last || '') ? last : null;
  }

  /* A `tx_settled` receipt for a tx this window sent. A failure or a drop
   * releases the lock and says why — the game's signing queue settles its
   * ActionBarLock the same way. A success for a BUILD releases it too: the
   * initiate is on the chain, and the struct follows in the next snapshot. */
  function applyTxSettled(p) {
    if (!p) return;
    var hash = String(p.transactionHash || p.hash || '').toUpperCase();
    var ex = state.pendingReceipts.get(hash);
    if (!ex) return;
    var status = String(p.status || '').toLowerCase();
    var code = p.code == null ? null : Number(p.code);
    var failed = status === 'failed' || status === 'dropped' || (code != null && code !== 0);
    if (!failed && status !== 'succeeded' && code !== 0) return;
    state.pendingReceipts.delete(hash);
    if (failed) {
      if (state.executing.get(ex.player) === ex) state.executing.delete(ex.player);
      if (state.chargeOverride[ex.player] === ex) delete state.chargeOverride[ex.player];
      if (ex.build && state.pendingBuilds[ex.tileKey] === ex.build) {
        delete state.pendingBuilds[ex.tileKey];
        paintPendingTile(ex.tileKey);
      }
      note('Player ' + ex.player + ' · ' + ex.label + ' failed on chain' + (p.error ? ': ' + playerWords(p.error).slice(0, 140) : ''), 'sui-mod-destructive', { act: true, stays: true });
      refreshBar();
    } else if (ex.action === 'build' && state.executing.get(ex.player) === ex) {
      state.executing.delete(ex.player);
      refreshBar();
    }
  }

  /* STRUCT_STATUS_FLAGS, the chain's status bitfield. */
  var STATUS = { MATERIALIZED: 1, BUILT: 2, ONLINE: 4, STORED: 8, HIDDEN: 16, DESTROYED: 32, LOCKED: 64 };

  /* One struct_status frame, decoded the way StructListener.handleStructStatus
   * decodes it: which bit flipped decides what plays and what re-renders.
   *   BUILT 0→1     the deployment animation (StructManager.refreshStruct)
   *   HIDDEN 0→1/1→0 the stealth activate / deactivate animation
   *   DESTROYED 0→1  wreckage (the destroy animation came with the shot)
   *   ONLINE change  loop/still swap, badges, the bar (ShowStructStillEvent)
   * Every transition re-reads the flags into state, so the bar and badges
   * describe the struct as the chain now has it. */
  function applyStatusDelta(detail) {
    var sid = detail.struct_id || detail.structId;
    var status = numOf(detail.status);
    if (!sid || status == null) return;
    var was = numOf(detail.status_old);
    var s = state.structsById[sid];
    var flipped = function (bit) { return was != null && ((was & bit) !== 0) !== ((status & bit) !== 0); };
    if ((status & STATUS.DESTROYED) !== 0) {
      // ALWAYS update state, even mid-sequence: emptying only the DOM node
      // let syncStill/renderStill resurrect the sprite until the next
      // snapshot. The visual clear still waits for the queue (its own
      // destroy event owns the frames while playing).
      if (s) s.destroyed = true;
      state.liveHealth[sid] = 0;
      if (!playing) {
        stopIdle(sid);
        var node = document.getElementById(domId('struct', sid));
        if (node) node.innerHTML = '';
        if (s) paintBadges(s);
      }
      // A struct destroyed before any snapshot seated it was a build this
      // map sent and then cancelled: its tile is free again.
      if (!s) forgetPendingStruct(sid);
      else if (window.RaidMap) window.RaidMap.refreshCells();
      settleExecuting();
      refreshBar();
      return;
    }
    if (!s) {
      // A struct the snapshot will bring — its first frame (materialised)
      // is the build confirmation the bar is waiting for.
      if ((status & STATUS.MATERIALIZED) !== 0 && (was == null || (was & STATUS.MATERIALIZED) === 0)) {
        settleExecuting({ buildStarted: true, player: subjectPlayer(detail.__subject) });
        noteBuildStarted(sid, subjectPlayer(detail.__subject));
      }
      return;
    }
    if (flipped(STATUS.BUILT) && (status & STATUS.BUILT) !== 0) {
      s.built = true;
      s.online = (status & STATUS.ONLINE) !== 0;
      enqueue({ structId: sid, typeSlug: s.type_slug, names: ['DEPLOYMENT_' + String(s.ambit || LAND).toUpperCase()], healthAfter: null,
        onEnd: function () { repaintStruct(sid); syncIdle(s); } });
      repaintStruct(sid);
    } else if (flipped(STATUS.HIDDEN)) {
      s.hidden = (status & STATUS.HIDDEN) !== 0;
      enqueue({ structId: sid, typeSlug: s.type_slug, names: [s.hidden ? 'STEALTH_ACTIVATE' : 'STEALTH_DEACTIVATE'], healthAfter: null,
        onEnd: function () { repaintStruct(sid); syncIdle(s); if (state.pending) markTargets(); } });
    }
    if (flipped(STATUS.ONLINE)) {
      s.online = (status & STATUS.ONLINE) !== 0;
      syncIdle(s);
      paintBadges(s);
    }
    if (window.RaidMap) window.RaidMap.refreshCells(sid);
    settleExecuting();
    refreshBar();
  }

  /* A struct changed seat: depart from the old tile, re-seat, arrive at the
   * new one — StructListener.handleStructMove, with the re-seat as the
   * depart event's onAnimationEnd. The frame names the new ambit and slot;
   * a command ship keeps slot 0 in its command column. */
  function applyMoveDelta(detail) {
    var sid = detail.struct_id || detail.structId;
    var s = sid && state.structsById[sid];
    if (!s) return;
    var ambit = String(detail.ambit || s.ambit).toLowerCase();
    var slot = numOf(detail.slot);
    if (slot == null) slot = s.slot;
    if (ambit === String(s.ambit).toLowerCase() && slot === s.slot) return;
    var reseat = function () {
      var from = anchors[anchorKeyFor(s)];
      s.ambit = ambit;
      s.slot = slot;
      var to = anchors[anchorKeyFor(s)];
      var wrap = document.getElementById(domId('slot', sid));
      if (wrap && to && !occupied(to)) { to.appendChild(wrap); }
      else if (wrap && from && to && to !== from) { /* seat taken: the snapshot will sort it out */ }
      if (state.selectedId === sid) applySelection(sid);
      if (state.pending) markTargets();
    };
    enqueue({ structId: sid, typeSlug: s.type_slug, names: ['MOVE_DEPART'], healthAfter: null, onEnd: reseat });
    enqueue({ structId: sid, typeSlug: s.type_slug, names: ['MOVE_ARRIVE'], healthAfter: null,
      onEnd: function () { settleExecuting(); refreshBar(); } });
  }

  /* A defence was set or cleared: both structs' relation flags follow, and
   * with them the badges, the web and the bar. */
  function applyDefenseDelta(added, detail) {
    var defender = state.structsById[detail.defender_struct_id];
    var ward = state.structsById[detail.protected_struct_id];
    if (defender) {
      defender.protects = added ? (detail.protected_struct_id || null) : null;
      defender.defending = added;
    }
    Object.keys(state.structsById).forEach(function (id) {
      var x = state.structsById[id];
      x.defended = defendersOf(x).length > 0;
    });
    if (ward) ward.defended = defendersOf(ward).length > 0;
    repaintAllBadges();
    if (window.RaidMap) window.RaidMap.refreshCells();
    if (state.selectedId) renderDefendWeb(state.structsById[state.selectedId]);
    settleExecuting();
    refreshBar();
  }

  function applyAttacks(payload) {
    // Before the first snapshot there is nothing to animate ON — processing
    // shots against an empty struct table is exactly what produced "11
    // shot(s) had no matching animation" over a bare terrain grid.
    if (!state.snapshot) return;
    if (payload.generation !== state.generation) return;   // stale planet
    state.lastEventMs = Date.now();
    (payload.attacks || []).forEach(function (attack) {
      choreograph(attack);
      // The shot that confirms an attack sent from this bar.
      settleExecuting({ attackerId: attack.attacker_id });
    });
    renderHeader();
  }

  // ── Click-and-drag panning ───────────────────────────────────────────────
  // The same affordance the game added to its own maps (MapPanController): a
  // mouse with no horizontal wheel cannot otherwise reach the far side of a
  // planet, and in a Terminal card the map is smaller than the planet more
  // often than not. The game pans the WINDOW because its maps are absolutely
  // positioned; here the scroller is `#rv-scroll`, so the deltas go to it.
  //
  // Thresholds, capture, click suppression and the `is-map-panning` body class
  // are the game's, so the two behave identically and share its cursor rule.
  var DRAG_THRESHOLD_PX = 5;
  // Inside a card, tell the page that embeds us to do something with this
  // card. Same origin only; `card` comes from the URL the card built.
  function tellCard(act, extra) {
    if (params.embed !== '1' || !params.card || !window.parent || window.parent === window) return;
    var origin = String(location.origin || '');
    var msg = { structs: 'card', card: params.card, act: act };
    if (extra) Object.keys(extra).forEach(function (k) { msg[k] = extra[k]; });
    try { window.parent.postMessage(msg, origin === 'null' || !origin ? '*' : origin); } catch (e) { /* gone */ }
  }

  function wireMapPan() {
    var sc = document.getElementById('rv-scroll');
    if (!sc) return;
    if (WIN) {
      // The window's rail follows the camera.
      sc.addEventListener('scroll', tellView, { passive: true });
      window.addEventListener('resize', tellView);
      // Focus order in the map window: the map's tiles, then its Action Bars.
      var hudNode = document.getElementById('rv-hud');
      if (hudNode && hudNode.parentNode === sc.parentNode) sc.parentNode.insertBefore(sc, hudNode);
    }

    // A wheel over an iframe never reaches the page behind it, so a map card
    // was a scroll trap: the page could not be scrolled past it. When the map
    // has no more to give in that direction, the scroll goes back to the card.
    sc.addEventListener('wheel', function (e) {
      var canV = sc.scrollHeight > sc.clientHeight + 1;
      var atTop = sc.scrollTop <= 0;
      var atBottom = sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 1;
      if (canV && !((e.deltaY < 0 && atTop) || (e.deltaY > 0 && atBottom))) return;
      if (!e.deltaY) return;
      tellCard('scroll', { dy: e.deltaY });
      e.preventDefault();
    }, { passive: false });
    var pointerId = null, panning = false, suppressClick = false;
    var originX = 0, originY = 0, lastX = 0, lastY = 0;

    document.addEventListener('pointerdown', function (e) {
      // A fresh press voids suppression left by a pan that ended off-window.
      suppressClick = false;
      // Touch and pen already pan by dragging; this is for the mouse.
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      if (!(e.target && e.target.closest) || !e.target.closest('#rv-scroll')) return;
      pointerId = e.pointerId;
      originX = lastX = e.clientX;
      originY = lastY = e.clientY;
    });

    document.addEventListener('pointermove', function (e) {
      if (e.pointerId !== pointerId) return;
      if (!panning) {
        if (Math.abs(e.clientX - originX) < DRAG_THRESHOLD_PX && Math.abs(e.clientY - originY) < DRAG_THRESHOLD_PX) return;
        panning = true;
        document.body.classList.add('is-map-panning');
        try { document.documentElement.setPointerCapture(pointerId); } catch (err) { /* released already */ }
        // The pixels spent reaching the threshold may have begun a selection.
        var sel = window.getSelection && window.getSelection();
        if (sel && sel.removeAllRanges) sel.removeAllRanges();
      }
      // Against the pointer delta, so the map tracks the cursor 1:1 — which
      // holds under the breakpoints that scale the HUD 2x and 4x.
      sc.scrollLeft += lastX - e.clientX;
      sc.scrollTop += lastY - e.clientY;
      lastX = e.clientX;
      lastY = e.clientY;
    });

    var end = function (e) {
      if (e.pointerId !== pointerId) return;
      if (panning) {
        document.body.classList.remove('is-map-panning');
        try { document.documentElement.releasePointerCapture(pointerId); } catch (err) { /* fine */ }
        // The click closing this press belongs to the pan, not to the tile
        // under the cursor. A cancelled pointer is followed by no click.
        suppressClick = e.type === 'pointerup';
      }
      pointerId = null;
      panning = false;
    };
    document.addEventListener('pointerup', end);
    document.addEventListener('pointercancel', end);

    // Capture phase, so a click that was the end of a pan is stopped before it
    // reaches the tile listeners.
    document.addEventListener('click', function (e) {
      if (!suppressClick) return;
      suppressClick = false;
      e.stopPropagation();
      e.preventDefault();
    }, true);

    // Tiles are anchors, which browsers drag natively; the ghost image would
    // otherwise appear as soon as a pan crossed one.
    document.addEventListener('dragstart', function (e) { if (pointerId !== null) e.preventDefault(); });
  }

  // ── r24 6C (S2 frames 2–4): the scene's motion, the room's crowd, and the
  // spectator's words ─────────────────────────────────────────────────────────
  // · Moving art plays once and rests on its first frame (K5's GifOnce); under
  //   prefers-reduced-motion it is a still, idle loops stay stills and a hit
  //   cuts straight to the frame after it.
  // · Pause (WCAG 2.2.2) holds the whole scene: lottie frozen, the next beat
  //   held in the queue, GIFs at rest, CSS motion paused.
  // · `32 in the room` and the reactions per beat come from the planet room
  //   (mcp_raid_room, the G5 tally; raidview-crowd.js draws them).
  // · A spectator's readout prints no proof, odds or hash rate (none is public
  //   chain state): the raid clock instead, `raid clock · 22 blocks`.
  var scene = { paused: false, room: null, roomAt: 0, roomPlanet: null, roomRead: null, fleetPlanet: null };
  function reducedMotion() {
    var G = window.GifOnce;
    return G ? G.reduced(window) : !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }
  /* A GIF on the scene: plays once, then rests (on `still` when the game ships
   * one, else its first frame). Without the kit it is the plain layer. */
  function gifLayer(src, still, cls) {
    var G = window.GifOnce;
    if (!G) return layer(src, cls);
    var box = G.mount(document, { src: src, still: still || null, alt: '' });
    box.classList.add('rv-gif');
    if (cls) box.classList.add(cls);
    return box;
  }
  function setPaused(on) {
    on = !!on;
    if (scene.paused === on) return;
    scene.paused = on;
    var L = window.lottie;
    if (L) {
      try { if (on) { if (L.freeze) L.freeze(); else L.pause(); } else if (L.unfreeze) L.unfreeze(); else L.play(); } catch (e) { /* no animations */ }
    }
    var stage = document.getElementById('rv-stage');
    if (stage) stage.classList.toggle('paused', on);
    if (!on && queue.length && !playing) playNext();
  }
  /* The stage is a `.v-live` scene: `setPaused` holds every moving part on it (GIFs rest, CSS motion pauses,
   * lotties freeze, beats wait). The control is the window's: the map window's title strip offers PAUSE while a
   * raid or a replay plays (`RaidView.setPaused`). */
  function initScene() {
    var stage = document.getElementById('rv-stage');
    if (stage) stage.classList.add('v-live');
  }
  function crowdPlanet() {
    if (TARGET && TARGET.kind === 'planet') return TARGET.id;
    return scene.fleetPlanet || null;
  }
  function setCrowdLocation(planet) {
    scene.fleetPlanet = planet || null;
    if (scene.roomPlanet !== crowdPlanet()) refreshCrowd();
  }
  function keepChatPosition(change) {
    var body = document.getElementById('rv-chat-body');
    var following = body && body.clientHeight > 0 && body.scrollHeight - body.scrollTop - body.clientHeight <= 4;
    var top = body && body.scrollTop;
    change();
    if (body) body.scrollTop = following ? body.scrollHeight : top;
  }
  function renderCrowd() {
    var room = scene.room;
    var chat = document.getElementById('rv-chat');
    var old = document.getElementById('rv-crowd');
    var focused = old && old.contains(document.activeElement) ? document.activeElement : null;
    var expanded = old && old.open;
    var scroll = old && old.scrollTop;
    var focusedSummary = focused && focused.tagName === 'SUMMARY';
    var focusedEvent = focused && focused.dataset.event;
    var focusedOpt = focused && focused.classList.contains('rv-crowd-opt');
    if (!chat || !room || !window.RaidCrowd || params.sim === '1') {
      if (old) keepChatPosition(function () { old.remove(); });
      return;
    }
    var node = window.RaidCrowd.render(document, room, {
      upTo: state.height || (state.snapshot && state.snapshot.height) || null,
      linkBeat: function (link, beat) {
        comms.roomLink(link, room.guild_id, room.room_id, beat.eventId,
          'Open ' + beat.words + ' in Comms, block ' + beat.block, room.connected);
      },
      onBeats: function (on) {
        var p = room.planet;
        if (p !== crowdPlanet()) return;
        if (!p) return;
        window.__TAURI__.core.invoke('mcp_raid_room_beats_set', { planetId: p, on: on })
          .then(function () { scene.roomAt = 0; refreshCrowd(true); })
          .catch(function (e) { note(String(e), 'sui-mod-warning'); });
      },
    });
    if (!node) {
      if (old) keepChatPosition(function () { old.remove(); });
      return;
    }
    node.open = !!expanded;
    node.id = 'rv-crowd';
    var head = document.getElementById('rv-chat-head');
    keepChatPosition(function () {
      if (old) old.replaceWith(node);
      else chat.insertBefore(node, head ? head.nextSibling : chat.firstChild);
    });
    var summary = node.querySelector('summary');
    summary.addEventListener('click', function (event) {
      event.preventDefault();
      keepChatPosition(function () { node.open = !node.open; });
    });
    if (expanded) node.scrollTop = scroll;
    if (focusedSummary || focusedEvent || focusedOpt) {
      var restore = summary;
      if (focusedOpt) restore = node.querySelector('.rv-crowd-opt');
      if (focusedEvent) restore = Array.from(node.querySelectorAll('[data-event]')).find(function (a) {
        return a.dataset.event === focusedEvent;
      });
      (restore || summary).focus({ preventScroll: true });
    }
  }
  /* Read the planet room (every 30 s, sooner after a beat). */
  function refreshCrowd(force) {
    var T = window.__TAURI__, p = crowdPlanet();
    if (scene.roomPlanet !== p) {
      scene.roomPlanet = p;
      scene.roomRead = null;
      scene.room = null;
      scene.roomAt = 0;
      renderCrowd();
    }
    if (!T || !T.core || !p || params.sim === '1') return Promise.resolve(null);
    if (scene.roomRead) return scene.roomRead;
    if (!force && scene.roomAt && Date.now() - scene.roomAt < 30000) return Promise.resolve(scene.room);
    var read = Promise.resolve(T.core.invoke('mcp_raid_room', { planetId: p })).then(function (room) {
      return room && room.planet === p ? room : null;
    }, function () { return null; }).then(function (room) {
      if (scene.roomRead !== read) return null;
      scene.roomRead = null;
      scene.room = room;
      scene.roomAt = Date.now();
      renderCrowd();
      return room;
    });
    scene.roomRead = read;
    return read;
  }
  /* The spectator's readout: RaidMap draws the race for every seat; for a
   * spectator this strips what is not public (the odds, the proof line, a
   * lever) and says the raid clock. The end band's take stays. */
  var PRIVATE_WORDS = /lands first|of 20 runs|\bproof\b|difficulty|done ~|MH\/s|hash|\bNet\b/i;
  function spectatorSeat() {
    var sn = state.snapshot;
    return !!(sn && window.RaidMap && window.RaidMap.seatOf && window.RaidMap.seatOf(sn) === 'spectator');
  }
  function scrubSpectator() {
    if (!spectatorSeat()) return;
    var box = document.getElementById('rv-race');
    if (box && !box.classList.contains('end')) {
      Array.prototype.forEach.call(box.querySelectorAll('.odds, .pl, .pr, .lev'), function (n) { n.remove(); });
      var mid = box.querySelector('.sb-c');
      var sn = state.snapshot, start = Number(sn && sn.block_start_raid) || 0;
      var h = Number(state.height || (sn && sn.height)) || 0;
      var clock = box.querySelector('.rv-clock');
      if (mid && start && h >= start) {
        var w = 'raid clock' + ' · ' + (h - start) + (h - start === 1 ? ' block' : ' blocks');
        if (!clock) { clock = el('p', 'rv-clock sui-text-paragraph'); var hd = mid.querySelector('.hd'); mid.insertBefore(clock, hd ? hd.nextSibling : mid.firstChild); }
        if (clock.textContent !== w) clock.textContent = w;
      }
    }
    var mv = document.getElementById('rv-move');
    if (mv && mv.querySelector('.lev')) { mv.innerHTML = ''; mv.classList.add('hidden'); }
    var live = document.getElementById('rv-race-live');
    if (live && PRIVATE_WORDS.test(live.textContent || '')) {
      var hdN = box && box.querySelector('.hd');
      live.textContent = hdN ? hdN.textContent : '';
    }
  }
  function watchSpectator() {
    if (!window.MutationObserver) return;
    ['rv-race', 'rv-move', 'rv-race-live'].forEach(function (id) {
      var n = document.getElementById(id);
      if (n) new MutationObserver(scrubSpectator).observe(n, { childList: true, subtree: true, characterData: true });
    });
  }

  function boot() {
    var T = window.__TAURI__;
    if (!T || !T.event) { setTimeout(boot, 150); return; }
    if (!TARGET) {
      note('This window was opened without a target.', 'sui-mod-destructive');
      return;
    }
    // PULL the first snapshot rather than waiting for a push: the watcher's
    // first emit can fire before these listeners exist, and Tauri drops
    // events nobody is listening for — the map then sat empty until the next
    // 20-second cycle. Same pattern as board.html pulling mcp_board_html.
    // Listeners are attached first so nothing lands in the gap.
    //
    // Names are namespaced with THIS window's label (spectator::emit appends
    // `::<label>`): a plain listen() registers target Any, which Tauri matches
    // against emits aimed at other windows too — without the namespace, two
    // raid windows would receive each other's snapshots and re-render to
    // whichever planet emitted last. The label arrives in the window URL.
    var LABEL = params.label || ('raid-' + (TARGET ? TARGET.id : 'none'));
    function scoped(name) { return name + '::' + LABEL; }
    wireMapPan();
    // Fetched up front so the first target selection isn't kept waiting on the
    // art (MapTileSelectionComponent preloads it in its constructor).
    preloadBursts();
    // Who this install can sign for is the roster: the primary and every
    // virtual player with an on-chain id. The cache answers at once.
    var rosterRead = 0;
    var loadRoster = function () {
      var generation = ++rosterRead;
      return T.core.invoke('mcp_roster', {}).then(function (snap) {
        if (generation !== rosterRead || !Array.isArray(snap && snap.rows)) return;
        var controlled = Object.create(null), info = Object.create(null);
        snap.rows.forEach(function (r) {
          if (!r || !r.player_id) return;
          controlled[r.player_id] = true;
          // Charge and the overload verdict, for the bar's gates:
          // `Player.isOverloaded()` is total load over total capacity.
          var load = Number(r.load || 0) + Number(r.structs_load || 0);
          var cap = Number(r.capacity || 0) + Number(r.connection_capacity || 0);
          info[r.player_id] = {
            name: r.name, role: r.role,
            charge: r.charge != null ? Number(r.charge) : null,
            // Only when the roster carries BOTH halves of the game's sum. A
            // row without the substation share (`connection_capacity`)
            // compares load against a capacity it under-states, and every
            // worker fed through the guild substation read as overloaded —
            // its whole bar dead. The snapshot's `owner_overloaded` is the
            // authoritative answer for the two combatants.
            overloaded: r.connection_capacity != null ? load > cap : false,
            // Today's two steps, `{mine: [steps, of, word], refine: [..]}`.
            day: r.day || null,
          };
        });
        state.controlled = controlled;
        state.controlledInfo = info;
        if (state.pending && !controls(state.pending.struct)) cancelPending();
        refreshBar();
      }).catch(function () { /* keep the last observed roster */ });
    };
    loadRoster();
    // Charge accrues per block; the roster's copy is refreshed so a bar that
    // was waiting on charge wakes up without a click.
    setInterval(loadRoster, 60000);
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      var own = !!state.pending || !!state.popover;
      cancelPending(); closePopover();
      // In the map window Escape then belongs to the window: a drawer shuts
      // first, then the selection is cleared.
      if (WIN && !own && window.parent && window.parent !== window) {
        var origin = String(location.origin || '');
        try { window.parent.postMessage({ type: 'rv-esc' }, origin === 'null' || !origin ? '*' : origin); } catch (err) { /* gone */ }
      }
    });
    // A press anywhere but inside the popover closes it (the popover stops
    // its own mousedown).
    document.addEventListener('mousedown', function () { if (state.popover) closePopover(); });
    var fleetLocationObserved = false;
    window.StructsEvents.listen(scoped('raid-snapshot'), function (e) {
      var payload = e.payload || {};
      if (TARGET.kind === 'fleet' && payload.snapshot) {
        fleetLocationObserved = true;
        setCrowdLocation(payload.snapshot.planet_id);
      }
      applySnapshot(payload);
    });
    window.StructsEvents.listen(scoped('raid-delta'), function (e) { applyDelta(e.payload || {}); });
    window.StructsEvents.listen(scoped('raid-attacks'), function (e) { applyAttacks(e.payload || {}); });
    window.StructsEvents.listen(scoped('raid-log'), function (e) {
      applyLog(e.payload || {});
      // r24 6C: a beat just happened; its notice and first reactions follow.
      setTimeout(function () { refreshCrowd(true); }, 4000);
    });
    window.StructsEvents.listen(scoped('raid-tx'), function (e) { applyTxSettled(e.payload || {}); });
    window.StructsEvents.listen(scoped('raid-block'), function (e) { applyBlock(e.payload || {}); });
    window.StructsEvents.listen(scoped('raid-target-moved'), function (e) {
      var p = e.payload || {};
      if (TARGET.kind === 'fleet' && p.fleet_id === TARGET.id) {
        fleetLocationObserved = true;
        setCrowdLocation(p.planet_id);
      }
      /* The planet by its name where the Console's kit knows one ("arrived at Oymop Major · 2-223"), else "planet 2-223". */
      var arrivedAt = p.planet_id && window.Kit && window.Kit.placeText ? window.Kit.placeText(p.planet_id, p.planet_name, true) : '';
      note('Fleet ' + p.fleet_id + (p.planet_id ? ' arrived at ' + (arrivedAt && arrivedAt !== p.planet_id ? arrivedAt : 'planet ' + p.planet_id) : ' left orbit'),
        'sui-mod-primary');
    });
    window.StructsEvents.listen(scoped('raid-detached'), function (e) {
      if (TARGET.kind === 'fleet') {
        fleetLocationObserved = true;
        setCrowdLocation(null);
      }
      note((e.payload && e.payload.reason) || 'No live location.', 'sui-mod-warning');
    });
    // Keep the "feed" freshness readout honest between events.
    setInterval(renderHeader, 5000);
    renderHeader();
    initTooltips();
    initCheatsheets();
    initLog();
    wireFoot();
    // r24 6C: Pause and the crowd over the scene; the spectator's words.
    initScene();
    watchSpectator();
    setInterval(refreshCrowd, 30000);

    // Scrolling the animating tile back into view retracts the bubble, and
    // scrolling it out mid-fight brings the bubble back — the same
    // scroll/resize re-evaluation the game's PIP does.
    var sc = document.getElementById('rv-scroll');
    if (sc) sc.addEventListener('scroll', pipUpdateVisibility);
    window.addEventListener('resize', function () {
      setBoardScale();
      pipUpdateVisibility();
    });
    setBoardScale();

    T.core.invoke('mcp_raid_state', {
      planetId: TARGET.kind === 'planet' ? TARGET.id : null,
      fleetId: TARGET.kind === 'fleet' ? TARGET.id : null,
    }).then(function (d) {
      d = d || {};
      if (!d.snapshot) {
        note(d.reason || 'no state available yet', 'sui-mod-warning');
        return;
      }
      // A pushed snapshot may have landed while the pull was in flight; the
      // newer fetched_at wins so a slow pull cannot roll the map backwards.
      if (Array.isArray(d.catalog)) state.catalog = d.catalog;
      var have = state.snapshot ? (state.snapshot.fetched_at_ms || 0) : -1;
      if (TARGET.kind === 'fleet' && !fleetLocationObserved) setCrowdLocation(d.snapshot.planet_id);
      if ((d.snapshot.fetched_at_ms || 0) > have) applySnapshot(d);
      refreshCrowd(true);
      scrubSpectator();
    }).catch(function (e) {
      note('could not load the planet: ' + e, 'sui-mod-destructive');
    });
  }

  // Exported for the jsdom harness: the pure pieces are worth asserting on
  // without a signed rebuild.
  window.RaidView = {
    showStruct: showStruct,
    // The map window's camera and seat (`win=1`).
    setZoomStep: setZoomStep,
    cameraBand: cameraBand,
    clearSelection: clearSelection,
    setSides: setSides,
    setInsets: setInsets,
    _sideTheme: function () { return sideTheme; },
    _tellView: tellView,
    // Bounded id matching — the prefix-collision guard the comms panel needs.
    mentionsObject: mentionsObject,
    resolveShotAnimation: resolveShotAnimation,
    planAttack: planAttack, volleyResults: volleyResults,
    flipsLayer: flipsLayer,
    EVADE_ART: EVADE_ART,
    lottiePath: lottiePath,
    tileUrl: tileUrl,
    artPath: artPath,
    ART: ART,
    ATTACK_RULES: ATTACK_RULES,
    buildColumns: buildColumns,
    slotAt: slotAt,
    colTypeFor: colTypeFor,
    anchorKeyFor: anchorKeyFor,
    planetaryColCount: planetaryColCount,
    buildGrid: buildGrid,
    placeStructs: placeStructs,
    _anchors: function () { return anchors; },
    _tileAnchors: function () { return tileAnchors; },
    cancelPending: cancelPending,
    _playBurst: playBurst,
    _burstMountForStruct: burstMountForStruct,
    _showReactionBadge: showReactionBadge,
    _clearReactionBadge: clearReactionBadge,
    COL: COL,
    domId: domId,
    _state: state,
    setPaused: setPaused,
    // The comms rail's room state — which of "a room of its own" and "a
    // search across every room" this panel is doing, and the two predicates
    // that everything else keys off.
    _chat: chatState,
    _inRoom: inRoom,
    _reachableRoom: reachableRoom,
    _syncComposer: syncComposer,
    _renderChat: renderChat,
    _objectWord: objectWord,
    _applySnapshot: applySnapshot,
    _applyAttacks: applyAttacks,
    _applyDelta: applyDelta,
    _queue: function () { return queue; },
    _layBackdrop: function (side) { var m = document.getElementById('rv-map'); if (m) layBackdrop(m, side); },
    isAttackSequence: isAttackSequence,
    // Status-indicator logic is a pure function of (struct, selection) and is
    // the part most likely to drift from the game — assert it directly.
    _badgesFor: badgesFor,
    _visibleIndicators: visibleIndicators,
    _defendersOf: defendersOf,
    stillFlags: stillFlags,
    setBoardScale: setBoardScale,
    _pip: pip,
    _pipOnAnimation: pipOnAnimation,
    _pipOffscreen: pipOffscreen,
    _pipUpdateVisibility: pipUpdateVisibility,
    _pipRequestHide: pipRequestHide,
    injectStructArt: injectStructArt,
    renderDefendWeb: renderDefendWeb,
    selectStruct: selectStruct,
    selectTile: selectTile,
    // The acting layer — pure enough to assert on without a chain.
    _validTarget: validTarget,
    _validTile: validTile,
    _markTargets: markTargets,
    _canAct: canAct,
    _isLocked: isLocked,
    _chargeOfPlayer: chargeOfPlayer,
    _deployableTypes: deployableTypes,
    _settleExecuting: settleExecuting,
    _applyTxSettled: applyTxSettled,
    _applyBlock: applyBlock,
    _noteBuildStarted: noteBuildStarted,
    actTextIsFailure: actTextIsFailure,
    playerWords: playerWords,
    _focusOnOpen: function () { openFocused = false; focusOnOpen(); },
    _applyStatusDelta: applyStatusDelta,
    _applyMoveDelta: applyMoveDelta,
    _applyDefenseDelta: applyDefenseDelta,
    _occupied: occupied,
    _syncIdle: syncIdle,
    _idlePending: function (structId) { return !!idleStartTimers[structId]; },
    _idleTypes: function () { return IDLE_TYPES; },
    _idleStartMaxDelayMs: function () { return IDLE_START_MAX_DELAY_MS; },
    _continuousIdle: function () { return CONTINUOUS_IDLE; },
    _refreshBar: refreshBar,
    _arm: arm,
    _openDeployPicker: openDeployPicker,
    _closePopover: closePopover,
    _playing: function () { return playing; },
    ambitsOfMask: ambitsOfMask,
    ambitsContain: ambitsContain,
    chargeLevelOf: chargeLevelOf,
    chargeSufficient: chargeSufficient,
    stealthClass: stealthClass,
    STATUS: STATUS,
    // r24 6C: the scene's Pause, the crowd, the spectator's words.
    _scene: scene,
    _setPaused: setPaused,
    _enqueue: enqueue,
    _refreshCrowd: refreshCrowd,
    _scrubSpectator: scrubSpectator,
    reducedMotion: reducedMotion,
  };

  // ── P5-M: the Map layer (raidview-map.js) reads the board through these. ──
  if (window.RaidMap) {
    window.RaidMap.attach({
      state: state, domId: domId, typeOf: typeOf, currentHealth: currentHealth,
      chargeOfPlayer: chargeOfPlayer, chargeLevelOf: chargeLevelOf, chargeSufficient: chargeSufficient,
      ambitsOfMask: ambitsOfMask, ambitsContain: ambitsContain, selectStruct: selectStruct,
      act: act, tileUrl: tileUrl, tileAnchors: function () { return tileAnchors; },
    });
  }
  // ── /P5-M ──

  boot();
})();
