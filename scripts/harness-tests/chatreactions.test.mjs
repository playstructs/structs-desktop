// chat-reactions.js: reaction glyphs, optimistic reactions, two-click removal.
import { JSDOM } from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const src = fs.readFileSync(new URL('../../frontend/chat-reactions.js', import.meta.url), 'utf8');
const tick = () => new Promise((r) => setTimeout(r, 0));

function boot(fixtures) {
  const dom = new JSDOM('<!doctype html><html><body><input id="chat-input"></body></html>', { runScripts: 'outside-only' });
  const w = dom.window;
  w.eval(src);
  const calls = [];
  let renders = 0;
  const errors = [];
  const S = { guildId: '0-1', roomId: '!r:x', messages: [], pins: [], reactPicker: null, reactStructs: false, editing: null, deleteArmed: null };
  const r = w.ChatReactions({
    el: (tag, cls, text) => { const n = w.document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; },
    icon: (name) => { const n = w.document.createElement('i'); n.className = name; return n; },
    byId: (id) => w.document.getElementById(id),
    invoke: (cmd, args) => { calls.push([cmd, args]); const f = fixtures[cmd]; return f instanceof Error ? Promise.reject(f) : Promise.resolve(f); },
    excerpt: (t) => String(t || '').slice(0, 20),
    moveCaretToEnd: () => {},
    render: () => { renders += 1; },
    showError: (e) => errors.push(e),
    S, Chat: {},
  });
  return { w, r, S, calls, errors, renders: () => renders };
}

// 1. Glyphs: a known shortcode is the game's icon, struct art is an image, anything else is itself.
{
  const { r } = boot({});
  assert.equal(r.reactionGlyph(':raid:').className, 'icon-raid');
  const art = r.reactionGlyph(':struct/tank:');
  assert.equal(art.tagName, 'IMG');
  assert.ok(art.getAttribute('src').endsWith('img/structs/tank/tank-struct-base.png'));
  assert.equal(r.reactionGlyph(':struct/not-a-hull:').textContent, ':struct/not-a-hull:', 'unknown hull is plain text');
  assert.equal(r.reactionGlyph('👍').textContent, '👍', 'an emoji from another client shows as itself');
}

// Opening the attribution list is separate from adding or withdrawing a reaction.
{
  const {r,calls}=boot({});
  const message={event_id:'$raid',reactions:[{key:':defend:',count:2,mine:true,who:['Mara','Tollan']}]};
  const row=r.reactionRow(message),panel=row.querySelector('details');
  panel.querySelector('summary').click();
  assert.equal(panel.open,true);
  assert.equal(panel.querySelector('p').textContent,':defend: · Mara, Tollan');
  assert.equal(row.querySelector('.chat-reaction').getAttribute('aria-pressed'),'true');
  assert.equal(calls.length,0);
  message.reactions[0].who=[];
  assert.equal(r.reactionRow(message).querySelector('details'),null);
}

// 2. Optimistic reactions: add, remove-to-zero, sort by count then key.
{
  const { r } = boot({});
  const before = [{ key: ':okay:', count: 2, mine: false, who: ['a', 'b'] }, { key: ':raid:', count: 1, mine: true, who: ['me'] }];
  const added = r.optimistic(before, ':mine:', true);
  assert.deepEqual(JSON.parse(JSON.stringify(added.map((x) => [x.key, x.count, x.mine]))), [[':okay:', 2, false], [':mine:', 1, true], [':raid:', 1, true]]);
  const removed = r.optimistic(before, ':raid:', false);
  assert.deepEqual(JSON.parse(JSON.stringify(removed.map((x) => x.key))), [':okay:'], 'a key nobody holds is gone, not zero');
}

// 3. Reacting sends the server id, applies at once, and rolls back on refusal.
{
  const ok = boot({ matrix_react: { reactions: [{ key: ':okay:', count: 1, mine: true, who: ['me'] }] } });
  const m = { event_id: '$e1', reactions: [] };
  ok.S.messages.push(m);
  await ok.r.react(m, ':okay:', true);
  assert.deepEqual(JSON.parse(JSON.stringify(ok.calls[0][1])), { guildId: '0-1', roomId: '!r:x', eventId: '$e1', key: ':okay:', on: true });
  assert.equal(m.reactions[0].count, 1);
  const bad = boot({ matrix_react: new Error('nope') });
  const m2 = { event_id: '$e2', reactions: [] };
  await bad.r.react(m2, ':okay:', true);
  assert.deepEqual(JSON.parse(JSON.stringify(m2.reactions)), [], 'put back; it did not happen');
  assert.equal(bad.errors.length, 1);
}

// 4. serverIdOf: only a real event id, or the id a send came back with.
{
  const { r } = boot({});
  assert.equal(r.serverIdOf({ event_id: '$abc' }), '$abc');
  assert.equal(r.serverIdOf({ event_id: 'local-1', echo_of: '$abc' }), '$abc');
  assert.equal(r.serverIdOf({ event_id: 'local-1' }), null);
  // A picker must never open on a local line: no id, no row.
  const { r: r2, S } = boot({});
  S.reactPicker = null;
  assert.equal(r2.reactionRow({ event_id: 'local-1', reactions: [] }), null);
}

// 5. Removal takes two clicks; a redaction from elsewhere rewrites the message.
{
  const { r, S, w, calls } = boot({ matrix_redact: {} });
  const m = { event_id: '$e3', body: 'oops', reactions: [{ key: ':okay:', count: 1 }] };
  S.messages.push(m);
  const b = r.deleteButton(m, '$e3');
  b.dispatchEvent(new w.Event('click'));
  assert.equal(S.deleteArmed.eventId, '$e3', 'first click arms');
  assert.equal(calls.length, 0, 'nothing sent yet');
  r.deleteButton(m, '$e3').dispatchEvent(new w.Event('click'));
  await tick();
  assert.equal(calls[0][0], 'matrix_redact');
  assert.equal(m.body, 'message removed');
  const other = { event_id: '$e4', body: 'gone', reactions: [{ key: ':x:' }] };
  S.messages.push(other);
  r.onRedacted({ guild_id: '0-1', room_id: '!r:x', event_id: '$e4' });
  assert.equal(other.kind, 'notice');
  assert.deepEqual(JSON.parse(JSON.stringify(other.reactions)), []);
  r.onRedacted({ guild_id: '0-9', room_id: '!r:x', event_id: '$e3' });
  assert.equal(m.body, 'message removed', 'another guild\'s room is ignored');
}

// 7. r24 6C (S2, G5): reactions per beat — the planet room's REGISTRY beats,
//    each with its own count (raidview-crowd.js over mcp_raid_room).
{
  const crowdSrc = fs.readFileSync(new URL('../../frontend/raidview-crowd.js', import.meta.url), 'utf8');
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { runScripts: 'outside-only' });
  const w = dom.window;
  w.eval(crowdSrc);
  const C = w.RaidCrowd;
  const k = (key, count) => ({ key, count });
  const beat = (block, words, keys) => ({ block, words, event_id: '$' + block, total: keys.reduce((t, x) => t + x.count, 0), keys });
  const room = { connected: true, room_id: '!p:h', in_room: 32, beats_on: false, beats: [
    beat(2591382, 'landed · 3,900 ore taken', [k('GG', 26), k('o7', 12), k('+1', 9)]),
    beat(2591354, 'fleet 9-4219 arrived', []),
    beat(2591356, "Tollan-3's Mobile Artillery hit Halcyon's Command Ship · 6 → 4", [k('+1', 2)]),
    beat(2591361, "Tollan-3's Battleship hit Halcyon's Command Ship · 4 → 2", [k('GG', 1), k('+1', 2)]),
    beat(2591362, "Halcyon's Frigate hit Tollan-3's Frigate · 3 → 1 · countered", [k('o7', 4)]),
    beat(2591375, "Halcyon's Refinery offline", [k('+1', 6)]),
    beat(2591376, "Tollan-3's Battleship destroyed Halcyon's Command Ship", [k('GG', 11), k('o7', 7), k('+1', 5)]),
  ] };
  const at376 = C.model(room, 2591376);
  assert.deepEqual(at376.beats.map((b) => [b.block % 1000, b.total]), [[354, 0], [356, 2], [361, 3], [362, 4], [375, 6], [376, 23]], 'per-beat counts, oldest first, none past the head');
  assert.equal(C.inRoomWords(room), '32 in the room');
  assert.equal(C.inRoomWords({ in_room: null }), null, 'members not read: no count, never 0');
  const node = C.render(w.document, room, { upTo: 2591376, onBeats: () => {} });
  const linked = C.render(w.document, room, { upTo: 2591356, linkBeat: (a, beat) => {
    if (beat.eventId === '$2591356') a.href = '#original';
  } });
  assert.equal(linked.querySelectorAll('.rv-beat a').length, 1);
  assert.equal(linked.querySelector('a').dataset.event, '$2591356');
  assert.ok(linked.querySelector('.rv-beat span.w'), 'a beat without a destination remains plain text');
  assert.equal(node.tagName, 'DETAILS');
  assert.equal(node.open, false);
  assert.equal(node.querySelector('summary').textContent, 'Raid crowd · 6 beats');
  const rows = [...node.querySelectorAll('.rv-beat')].map((li) => li.querySelector('.b').textContent + ':' + li.querySelector('.n').textContent);
  assert.deepEqual(rows, ['354:0', '356:2', '361:3', '362:4', '375:6', '376:23']);
  assert.equal(node.querySelectorAll('.rv-crowd-bar').length, 6, 'one bar per beat');
  assert.equal(node.querySelector('.rv-crowd-bar[data-block="2591376"]').style.getPropertyValue('--rv-bar'), '1', 'the kill is the tallest');
  assert.equal(node.querySelector('.rv-crowd-to').textContent, 'Reactions to the kill · 23');
  assert.deepEqual([...node.querySelectorAll('.rv-chip')].map((c) => c.textContent), ['GG 11', 'o7 7', '+1 5']);
  assert.deepEqual([...node.querySelectorAll('.rv-chip')].map((c) => c.getAttribute('aria-label')), ['GG, good game, 11', 'o7, salute, 7', 'plus one, 5']);
  // At the landing the latest beat with reactions is the landing's.
  const end = C.render(w.document, room, { upTo: 2591382 });
  assert.equal(end.querySelector('.rv-crowd-to').textContent, 'Reactions to the landing · 47');
  // Counts not read (the members were not): beats are drawn, counts are absent, not 0.
  const unread = C.render(w.document, { connected: true, in_room: null, beats: room.beats.map((b) => Object.assign({}, b, { total: null, keys: [] })) }, { upTo: 2591376 });
  assert.equal(unread.querySelectorAll('.rv-beat').length, 6);
  assert.equal(unread.querySelectorAll('.rv-beat .n').length, 0, 'no invented count');
  assert.equal(unread.querySelector('.rv-crowd-bars'), null);
  // A hostile name in a beat and a hostile key are text.
  const hostile = C.render(w.document, { connected: true, in_room: 2, beats: [beat(9, '<img src=x onerror="window.__PWN__=1">Vant-21 left', [k('<b id="pk">x</b>', 1)])] }, {});
  assert.equal(hostile.querySelector('img'), null);
  assert.equal(hostile.querySelector('#pk'), null);
  assert.equal(hostile.querySelector('.rv-beat .w').textContent, '<img src=x onerror="window.__PWN__=1">Vant-21 left');
  assert.equal(w.__PWN__, undefined);
  // Nothing to show and nothing to offer: no panel at all.
  assert.equal(C.render(w.document, { connected: false, beats: [] }, { onBeats: () => {} }), null);
}

console.log('chatreactions: ok');

// An edited message or an identity switch invalidates the first click.
{
  const {r,S,calls}=boot({});
  S.profile={user_id:'@one:test'};
  const m={event_id:'$original',body:'before'};
  r.deleteButton(m,m.event_id).click();
  const confirm=r.deleteButton(m,m.event_id);m.body='after';confirm.click();
  assert.equal(calls.length,0);assert.equal(r.deleteButton(m,m.event_id).classList.contains('chat-mod-armed'),false);
  r.deleteButton(m,m.event_id).click();const next=r.deleteButton(m,m.event_id);
  S.profile={user_id:'@two:test'};next.click();assert.equal(calls.length,0);
}
// Removal keeps its target, avoids repeated submissions, and remains truthful on failure.
{
  let resolve;
  const pending=new Promise(done=>resolve=done);
  const {r,S,w,calls}=boot({matrix_redact:pending});
  const m={event_id:'$pending',body:'original'};
  const stale=r.deleteButton(m,'$pending');S.roomId='!other:x';
  stale.dispatchEvent(new w.Event('click'));assert.equal(calls.length,0,'old room control cannot act in new room');
  S.roomId='!r:x';
  r.deleteButton(m,'$pending').click();
  const confirmation=r.deleteButton(m,'$pending');
  assert.equal(confirmation.tagName,'BUTTON');assert.match(confirmation.textContent,/Remove for everyone/);
  confirmation.click();const again=r.redactMessage(m,'$pending');
  assert.equal(calls.length,1,'in-flight removal deduplicated');
  assert.equal(r.deleteButton(m,'$pending').disabled,true);
  resolve({});await again;assert.equal(m.redacted,true);
  assert.equal(JSON.stringify(calls[0][1]),JSON.stringify({guildId:'0-1',roomId:'!r:x',eventId:'$pending'}));
}
{
  const {r,S,w,calls,errors}=boot({matrix_redact:new Error('offline')});
  const m={event_id:'$fail',body:'keep this'};
  await r.redactMessage(m,'$fail');assert.equal(m.body,'keep this');assert.match(errors[0],/Could not confirm/);
  r.deleteButton(m,'$fail').click();
  r.deleteButton(m,'$fail').dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape'}));
  assert.equal(S.deleteArmed,null,'Escape cancels confirmation');
  assert.equal(calls.length,1,'cancelling never removes');
}
console.log('removal target, pending and failure checks passed');
