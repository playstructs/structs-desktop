// Account navigation preserves the game’s existing controls. Explicit key
// export uses the game’s existing key-file writer; secrets stay in this window.
(function () {
  'use strict';
  window.StructsAccountNavigation = {
    open: function (section) {
      if(section && section!=='account' && section!=='devices')throw new Error('Unknown account section');
      var menu = window.menuPage;
      if (!menu || !menu.router || typeof menu.open !== 'function') throw new Error('Game menu unavailable');
      var gs = window.gameState;
      var player = gs && gs.keyPlayers && gs.keyPlayers.player;
      // Signed-out and training sessions retain their own authentication flow.
      if (player && player.id && gs.persistenceEnabled !== false && menu.router.currentController !== 'Auth') {
        menu.router.goto('Account', section==='devices'?'devices':'index');
      }
      menu.open();
    },
    exportKey: async function (expectedPlayer) {
      var gs=window.gameState,player=gs&&gs.keyPlayers&&gs.keyPlayers.player;
      if(!expectedPlayer||!player||player.id!==expectedPlayer||gs.persistenceEnabled===false)throw new Error('Account changed');
      if(!gs.mnemonic)throw new Error('Recovery key unavailable');
      var p=player.player||{};
      var result=await window.__TAURI__.core.invoke('save_identity_backup',{mnemonic:gs.mnemonic,dest:'download',username:p.username||p.name||null,guildId:p.guild_id||null,playerId:player.id});
      if(!result||typeof result.path!=='string'||!result.path)throw new Error('Export acknowledgement unavailable');
    }
  };
})();
