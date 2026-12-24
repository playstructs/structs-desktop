// The planetary shield readout, exactly as the game draws it — one copy for
// every surface that shows it (the Raid View HUD, the Terminal's Raid card).
//
// Ported verbatim from structs-webapp so a spectator reads the same figure as
// the planet's own HUD: ShieldStatusComponent.getShieldReadout,
// KeyPlayer.setPlanetShieldHealth / getProjectedShieldBreachTime,
// PlanetRaid.isRaidActive, DifficultyEstimator and DateFormatter.formatDuration
// (TASK: 1550 ms blocks, 40 bits ahead, 30,000-block cap) and raidRange.
// scripts/harness-tests/raidhud.test.mjs runs the webapp's own source against
// this file.
//
// The STATE is the game's KeyPlayer.arePlanetaryDefenses{Secure,Breached}():
// secure while the defender's Command Ship is on station, breached when it is
// not AND a raid is running, vulnerable otherwise. It is never read off
// `planetaryShield`, which only prices the raid proof.
//
//   window.ShieldReadout.readout(secure, raidStatus, shield, blockStartRaid,
//                                height, showSecureText)
//     → { state: 'secure'|'vulnerable'|'breached'|null, text, warning }
(function () {
  'use strict';
  var ESTIMATED_BLOCK_TIME = 1550, MAX_BLOCKS_WHEN_ESTIMATING = 30000;
  var HASH_AHEAD_BITS = 40, OPENING_BITS = 31;
  var RAID_ACTIVE = { initiated: 1, ongoing: 1, shieldsVulnerable: 1 };

  // structsd RaidRange: what a displayed shield is worth to a raid. 0 = none.
  function raidRange(shield) {
    shield = Math.floor(Number(shield) || 0);
    if (shield < 25) return 0;
    var band = Math.min(shield - 25, 200);
    return shield - band + Math.floor(band * 75 / 100);
  }

  function estimatedBits(age, range) {
    if (age < 2 || range < 2) return 256;
    if (age >= range) return 4;
    return 256 - Math.floor(252 * Math.log(age) / Math.log(range));
  }

  // Pure in the range and up to 30,000 iterations, and the Raid View header
  // re-renders every block — so remember the answer per range.
  var memo = {};
  function totalBlocksNeeded(range) {
    if (memo[range] != null) return memo[range];
    var hashes = 0, ahead = 0;
    for (; ahead < MAX_BLOCKS_WHEN_ESTIMATING; ahead++) {
      var bits = estimatedBits(ahead, range);
      if (bits <= OPENING_BITS && hashes >= Math.pow(2, bits)) break;
      if (bits <= HASH_AHEAD_BITS) hashes += ESTIMATED_BLOCK_TIME;
    }
    return (memo[range] = ahead);
  }

  function timeRemaining(shield, blockStartRaid, currentBlock) {
    var range = raidRange(shield);
    if (range === 0) return 0;
    return Math.max(totalBlocksNeeded(range) - Math.max(currentBlock - blockStartRaid, 0), 0) * ESTIMATED_BLOCK_TIME;
  }

  function formatDuration(ms) {
    var seconds = Math.floor(ms / 1000), minutes = Math.floor(seconds / 60), hours = Math.floor(minutes / 60);
    if (hours > 0) return hours + 'h';
    if (minutes > 0) return minutes + 'm';
    return seconds + 's';
  }

  /**
   * @param {boolean|null|undefined} secure  the snapshot's owner_defenses_secure
   * @param {boolean} [showSecureText=true] spell out Secure while secure. The game's
   *   HUD stopped doing that in webapp 5ba96281 — StatusBarTopRightComponent now
   *   passes ShieldStatusComponent showSecureText false, so a secure planet's HUD
   *   reads blank and only a breach shows a countdown. Its card surfaces still
   *   spell it out, which is why this defaults to on.
   * @return {{state: string|null, text: string, warning: boolean}}
   *   state null = could not tell; a caller keeps whatever it last showed.
   */
  function readout(secure, raidStatus, shield, blockStartRaid, height, showSecureText) {
    if (secure == null) return { state: null, text: '—', warning: false };
    // The STATE stays 'secure' either way: it drives the icon, not the words.
    if (secure) return { state: 'secure', text: showSecureText === false ? '' : 'Secure', warning: false };
    var breached = !!RAID_ACTIVE[raidStatus];
    // The countdown only once breached, and only with a raid start and a head
    // to measure from; otherwise the projected time from scratch.
    if (breached && Number(height) && Number(blockStartRaid)) {
      return { state: 'breached', text: formatDuration(timeRemaining(shield, Number(blockStartRaid), Number(height))), warning: true };
    }
    return { state: breached ? 'breached' : 'vulnerable', text: formatDuration(timeRemaining(shield, 1, 1)), warning: true };
  }

  window.ShieldReadout = {
    readout: readout, formatDuration: formatDuration, totalBlocksNeeded: totalBlocksNeeded, timeRemaining: timeRemaining, raidRange: raidRange,
  };
})();
