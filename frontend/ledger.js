// History / Signing — a door only (r24 Phase 5Y). Signing moved to the System
// room (system.js, board Y1 2): the machine signs, so its queue lives in the
// machine room. Since the Phase 5 integration nothing calls this door: History
// has no Signing tab, feed.rs and ROW_GO name `system/signing`, and command.js
// MOVED sends an old `ledger/signing` route there before any section draws.
// Every other tab of the section stays send.js's or its deck. Phase 7 deletes it.
(function () {
  'use strict';
  if (window.LedgerSigning) return;
  var R = window.CommandNative = window.CommandNative || {};
  var prev = R.ledger || null;
  function go() {
    var C = window.Command;
    if (C && C.go) C.go('system', 'signing');
  }
  R.ledger = {
    ready: function () { return prev && prev.ready ? Promise.resolve(prev.ready()).then(function (ok) { return !!ok; }, function () { return false; }) : Promise.resolve(true); },
    owns: function (tab) { return tab === 'signing' || !!(prev && prev.owns && prev.owns(tab)); },
    render: function (host, tab, o) {
      if (tab === 'signing') { setTimeout(go, 0); return; }
      return prev && prev.render ? prev.render(host, tab, o) : undefined;
    },
    unmount: function (host) { if (prev && prev.unmount) { try { prev.unmount(host); } catch (e) { /* not its host */ } } },
  };
  window.LedgerSigning = { moved: 'system/signing', go: go };
})();
