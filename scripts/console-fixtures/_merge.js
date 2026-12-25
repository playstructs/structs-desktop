/* The merged harness page loads every room's sample data at once, and rooms
 * answer some of the same commands (the roster, the orders, a config bundle)
 * with their own samples. Loaded after _base.js on that page only, this keeps
 * each file's answer apart and picks one per call:
 *
 *   1. a command the shell asks for in every room has one owner (ALWAYS);
 *   2. otherwise the file of the room on screen answers, as in that room's tests;
 *   3. otherwise the first file in ORDER that has an answer.
 *
 * The answer chosen is final: a sample refusal is never papered over by
 * another file. Tests and the per-room pages do not load this file.
 */
(function () {
  'use strict';
  const ROOM_FILE = { command: 'command', war: ['war', 'command'], armada: ['orders', 'command', 'armada'], spectator: ['orders', 'command', 'armada'], energy: ['energy', 'assets'], assets: ['assets', 'energy'], you: ['assets', 'energy', 'guild'], guild: 'guild', cluster: ['proofs', 'command', 'work'], work: ['proofs', 'command', 'work'], lab: 'intel', intel: 'intel',
    settings: 'system', system: 'system', metrics: 'metrics', comms: 'messages', messages: 'messages', map: 'map', sim: ['sim', 'shared'] };
  /* A2: the object pages' sample (objects.js) answers on an object page (an address with @<id>) before the room's, and
     otherwise after every room's: it wraps the answers before it for every id it does not name. */
  const ORDER = ['armada', 'energy', 'assets', 'guild', 'depots', 'messages', 'work', 'intel', 'system', 'metrics', 'map', 'sim', 'objects', 'shared', 'war', 'command', 'orders', 'proofs', 'base'];
  const ALWAYS = { mcp_needs_you: () => (['command', 'war', 'armada', 'cluster', 'work'].includes(root()) ? 'command' : 'shared'), matrix_unread: 'messages' };
  const defs = {}, target = window.__FIX__;
  let file = 'base', loading = false, all = false;
  for (const k of Object.keys(target)) defs[k] = { base: target[k] };
  /* The page names each fixture file before it loads it, and '' once they are all in. */
  window.__FIXTURE__ = name => { file = name || 'base'; loading = !!name; if (!name) all = true; };
  /* Since You Left stands under Command and tells War's story. */
  const root = () => (/^#\/?command\/away/.test(location.hash) ? 'war' : location.hash.replace(/^#\/?/, '').split('/')[0] || 'armada');
  function pick(command, not) {
    const d = defs[command], mine = ROOM_FILE[root()], page = /(^|\/)@/.test(location.hash.replace(/^#\/?/, '')) ? 'objects' : null;
    for (const f of [typeof ALWAYS[command] === 'function' ? ALWAYS[command]() : ALWAYS[command]].concat(['war', 'command', 'armada'].includes(root()) ? (/@(1|2)-/.test(location.hash) ? [].concat(mine, page) : [page].concat(mine)) : [page].concat(mine), ORDER)) if (f && !not.includes(f) && Object.prototype.hasOwnProperty.call(d, f)) return f;
  }
  /* The files already being asked for a command, outermost first: two that wrap the same answer would otherwise ask each
     other for ever. */
  const asked = {};
  window.__FIX__ = new Proxy(target, {
    set(t, k, v) { (defs[k] = defs[k] || {})[file] = v; t[k] = v; return true; },
    get(t, k) {
      if (typeof k !== 'string' || !defs[k]) return t[k];
      /* A file that reads an answer while it loads wants another file's (it wraps it). */
      const not = loading ? file : null;
      /* …unless it has given one already: then it is wrapping its own. (Once all are in, a file
         that names itself again asks for the others' answer.) */
      const own = loading && !all ? defs[k][file] : undefined;
      if (own !== undefined) return own;
      return args => {
        const chain = asked[k] = asked[k] || [], name = pick(k, not ? chain.concat(not) : chain);
        if (name === undefined) throw new Error('No sample data for ' + k);
        const f = defs[k][name];
        if (typeof f !== 'function') return JSON.parse(JSON.stringify(f));
        chain.push(name);
        try { return f(args); } finally { chain.pop(); }
      };
    },
  });
  /* Which file answers a command right now: __WHO__('mcp_roster') → 'armada'. */
  window.__WHO__ = command => { return (defs[command] && pick(command, [])) || null; };
})();
