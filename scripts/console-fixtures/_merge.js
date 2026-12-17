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
  const ROOM_FILE = { armada: 'armada', spectator: 'armada', energy: ['energy', 'assets'], assets: ['assets', 'energy'], guild: 'guild', cluster: 'work', work: 'work', lab: 'intel', intel: 'intel',
    settings: 'system', system: 'system', comms: 'messages', messages: 'messages', map: 'map', sim: ['sim', 'shared'] };
  /* A2: the object pages' sample (objects.js) answers on an object page (an address with @<id>) before the room's, and
     otherwise after every room's: it wraps the answers before it for every id it does not name. */
  const ORDER = ['armada', 'energy', 'assets', 'guild', 'messages', 'work', 'intel', 'system', 'map', 'sim', 'objects', 'shared', 'base'];
  const ALWAYS = { mcp_needs_you: 'shared', matrix_unread: 'messages' };
  const defs = {}, target = window.__FIX__;
  let file = 'base', loading = false;
  for (const k of Object.keys(target)) defs[k] = { base: target[k] };
  /* The page names each fixture file before it loads it, and '' once they are all in. */
  window.__FIXTURE__ = name => { file = name || 'base'; loading = !!name; };
  const root = () => (location.hash.replace(/^#\/?/, '').split('/')[0] || 'armada');
  function pick(command, not) {
    const d = defs[command], mine = ROOM_FILE[root()], page = /(^|\/)@/.test(location.hash.replace(/^#\/?/, '')) ? 'objects' : null;
    for (const f of [ALWAYS[command], page].concat(mine, ORDER)) if (f && f !== not && Object.prototype.hasOwnProperty.call(d, f)) return d[f];
  }
  window.__FIX__ = new Proxy(target, {
    set(t, k, v) { (defs[k] = defs[k] || {})[file] = v; t[k] = v; return true; },
    get(t, k) {
      if (typeof k !== 'string' || !defs[k]) return t[k];
      /* A file that reads an answer while it loads wants the one before its own (it wraps it). */
      const not = loading ? file : null;
      return args => {
        const f = pick(k, not);
        if (f === undefined) throw new Error('No sample data for ' + k);
        return typeof f === 'function' ? f(args) : JSON.parse(JSON.stringify(f));
      };
    },
  });
  /* Which file answers a command right now: __WHO__('mcp_roster') → 'armada'. */
  window.__WHO__ = command => { const d = defs[command] || {}, f = pick(command); return Object.keys(d).find(n => d[n] === f) || null; };
})();
