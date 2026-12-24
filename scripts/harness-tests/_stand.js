/* A stand-in Armada and Energy for the tests of the shell's plain frame (the one the Messages, map and menu windows keep): the real
   room brings the Console's own frame with it (rooms/frame.js). Two tabs, a heading each, one control. */
window.Shell.register('armada', { label: 'ARMADA', title: 'Armada', subs: [['field', 'FIELD'], ['orders', 'ORDERS']], render(ctx) {
  const K = window.Kit; ctx.host.append(K.sec(ctx.sub === 'orders' ? 'ORDERS' : 'FIELD', K.btn('ONE', 'secondary', () => {})));
} });
window.Shell.register('energy', { label: 'ENERGY', title: 'Energy', subs: [['network', 'NETWORK'], ['stations', 'STATIONS']], render(ctx) {
  const K = window.Kit; ctx.host.append(K.sec(ctx.sub === 'stations' ? 'STATIONS' : 'NETWORK', K.btn('ONE', 'secondary', () => {})));
} });
window.Shell.register('you', { label: 'YOU', title: 'You', subs: [['balances', 'BALANCES'], ['send', 'SEND'], ['history', 'HISTORY']], render(ctx) {
  const K = window.Kit; ctx.host.append(K.sec('YOU', K.btn('ONE', 'secondary', () => {})));
} });
