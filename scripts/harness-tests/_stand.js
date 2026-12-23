/* A stand-in Armada for the tests of the shell's plain frame (the one the Messages, map and menu windows keep): the real
   room brings the Console's own frame with it (rooms/frame.js). Two tabs, a heading each, one control. */
window.Shell.register('armada', { label: 'ARMADA', title: 'Armada', subs: [['field', 'FIELD'], ['orders', 'ORDERS']], render(ctx) {
  const K = window.Kit; ctx.host.append(K.sec(ctx.sub === 'orders' ? 'ORDERS' : 'FIELD', K.btn('ONE', 'secondary', () => {})));
} });
