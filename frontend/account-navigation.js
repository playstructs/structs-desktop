// The command layer opens the game's existing account controls. No account
// changes, key exports, sign-outs or device approvals happen on this path.
(function () {
  'use strict';
  window.StructsAccountNavigation = {
    open: function () {
      var menu = window.menuPage;
      if (!menu || !menu.router || typeof menu.open !== 'function') throw new Error('Game menu unavailable');
      var gs = window.gameState;
      var player = gs && gs.keyPlayers && gs.keyPlayers.player;
      // Signed-out and training sessions retain their own authentication flow.
      if (player && player.id && gs.persistenceEnabled !== false && menu.router.currentController !== 'Auth') {
        menu.router.goto('Account', 'index');
      }
      menu.open();
    }
  };
})();
