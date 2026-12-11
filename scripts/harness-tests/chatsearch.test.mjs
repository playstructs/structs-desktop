// chat-search.js: search, driven with a stub invoke.
// Pins that a search is a round trip on Enter only, that a slow answer to an
// old question never paints over a newer one, the two scopes, and that a hit
// opens the room it was in.
import { JSDOM } from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';
// Values built inside jsdom's realm never deepEqual ours: compare by JSON.

const src = fs.readFileSync(new URL('../../frontend/chat-search.js', import.meta.url), 'utf8');
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

function boot(fixtures = {}) {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { runScripts: 'outside-only' });
  const w = dom.window;
  w.eval(src);
  const calls = [];
  const S = { networks:[{guild_id:'0-1',user_id:'@1-271:x'}], guildId: '0-1', roomId: '!r:x', view: 'search', searchHits: [], searchRoom: null, searchQuery: '' };
  const el = (tag, cls, text) => { const n = w.document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const ctx = {
    el,
    icon: (name, size) => { const n = w.document.createElement('i'); n.className = size ? name + ' ' + size : name; return n; },
    invoke: (cmd, args) => { calls.push([cmd, args]); const f = fixtures[cmd]; const reply = typeof f === 'function' ? f(args) : f;
      return Promise.resolve(reply).then(data=>{
        if(cmd==='matrix_search')return {actor:'@1-271:x',query:args.query.trim(),...data};
        if(cmd==='matrix_message_context')return {actor:'@1-271:x',...data};
        return data;
      }); },
    go: (v) => calls.push(['go', v]),
    pageHeader: (label, back, right) => { const n = el('div', 'hdr', label); if (right) n.appendChild(right); return n; },
    noticeBlock: (t, d) => el('div', 'notice', t + ' ' + d),
    unreadFor: (id) => ({ name: 'Galaxy Net' }),
    messageNode: (m) => {
      const row=el('div','msg'), body=row.appendChild(el('div','chat-msg-body'));
      body.appendChild(el('a',null,m.body));return row;
    },
    openRoom: (id) => calls.push(['openRoom', id]),
    render: () => calls.push(['render']),
    showError: (m) => calls.push(['showError', m]),
    S, Chat: {},
  };
  return { w, sr: w.ChatSearch(ctx), calls, S };
}

// 1. Enter searches; typing does not.
{
  const { sr, calls, w } = boot({ matrix_search: { hits: [] } });
  const page = sr.renderSearch();
  const input = page.querySelector('#chat-search-query');
  input.value = 'raid';
  input.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'a' }));
  assert.ok(!calls.some((c) => c[0] === 'matrix_search'), 'a keystroke is not a question');
  input.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter' }));
  const q = calls.find((c) => c[0] === 'matrix_search');
  assert.equal(JSON.stringify(q[1]), JSON.stringify({ guildId: '0-1', expectedActor:'@1-271:x', query: 'raid' }), 'everywhere: no roomId');
}

// 2. Scoped to the conversation when asked.
{
  const { sr, calls, S } = boot({ matrix_search: { hits: [] } });
  sr.openSearch(true);
  assert.equal(S.searchRoom, '!r:x');
  assert.ok(calls.some((c) => c[0] === 'go' && c[1] === 'search'));
  sr.runSearch('ore');
  assert.equal(JSON.stringify(calls.find((c) => c[0] === 'matrix_search')[1]), JSON.stringify({ guildId: '0-1', expectedActor:'@1-271:x', query: 'ore', roomId: '!r:x' }));
  assert.equal(sr.roomNameOf('!r:x'), 'Galaxy Net');
}

// 3. A slow answer to an old question must not paint over a newer one.
{
  let release;
  const first = new Promise((r) => { release = r; });
  const { sr, S } = boot({ matrix_search: (args) => (args.query === 'old' ? first : Promise.resolve({ hits: [{ room_id: '!r:x', message: { body: 'new hit' } }] })) });
  sr.runSearch('old');
  sr.runSearch('new');
  await tick(5);
  assert.equal(S.searchHits.length, 1, 'the newer answer landed');
  release({ hits: [{ room_id: '!r:x', message: { body: 'stale' } }, { room_id: '!r:x', message: { body: 'stale2' } }] });
  await tick(5);
  assert.equal(S.searchHits.length, 1, 'the older answer was thrown away');
  assert.equal(S.searchHits[0].message.body, 'new hit');
}

// 4. An empty query clears rather than asks; a hit opens its room.
{
  const { sr, calls, S } = boot({ matrix_search: { hits: [] } });
  S.searchRan = true; S.searchHits = [{ room_id: '!a:x', message: { body: 'x' } }];
  sr.runSearch('   ');
  assert.equal(S.searchRan, false); assert.equal(JSON.stringify(S.searchHits), JSON.stringify([]));
  assert.ok(!calls.some((c) => c[0] === 'matrix_search'));
  const hit = sr.searchHit({ room_id: '!a:x', room_name: 'Trade', message: { body: 'ore for alpha' } });
  assert.ok(/Trade/.test(hit.textContent) && /ore for alpha/.test(hit.textContent));
  hit.querySelector('a').click();
  assert.ok(calls.some((c) => c[0] === 'openRoom' && c[1] === '!a:x'));
}

// 5. The scope toggle is only offered when there is a conversation to be narrower than.
{
  const { sr, S } = boot();
  assert.ok(sr.searchScopeToggle());
  S.roomId = null;
  assert.equal(sr.searchScopeToggle(), null);
}

console.log('chat-search: all checks passed');

// Equal query text does not authorize stale room/network results or errors.
for (const change of ['room', 'network', 'view', 'clear']) {
  for (const fails of [false, true]) {
    let resolve, reject;
    const pending = new Promise((yes, no) => { resolve = yes; reject = no; });
    const { sr, S } = boot({matrix_search: () => pending});
    const request = sr.runSearch('ore');
    if (change === 'room') S.searchRoom = '!other:x';
    if (change === 'network') S.guildId = '0-2';
    if (change === 'view') S.view = 'room';
    if (change === 'clear') sr.runSearch('');
    if (fails) reject(new Error('stale failure'));
    else resolve({hits:[{message:{body:'stale result'}}]});
    await request;
    assert.equal(S.searchHits.length, 0);
    assert.equal(S.searchError, null);
    if (change === 'clear') assert.equal(S.searchLoading, false);
  }
}

// Failed searches are distinct from no matches, with a usable retry.
{
  let attempt = 0;
  const { sr, S } = boot({matrix_search: () => ++attempt === 1
    ? Promise.reject(new Error('server unreachable')) : Promise.resolve({hits:[]})});
  await sr.runSearch('ore');
  const failed = sr.renderSearch();
  assert.match(failed.textContent, /Search unavailable/);
  assert.doesNotMatch(failed.textContent, /Nothing found/);
  failed.querySelector('.chat-search-retry').click();
  await tick();
  assert.equal(S.searchError, null);
  assert.match(sr.renderSearch().textContent, /Nothing found/);
}
console.log('search stale-response and failure checks passed');

// Historical context uses exact room/event identity and treats missing targets as failure.
for (const invalid of [false, true]) {
  const hit = {room_id:'!old:x',message:{event_id:'$old',body:'power'}};
  const { sr, calls } = boot({matrix_message_context:{room_id:'!old:x',event_id:'$old',messages:[
    {event_id:invalid ? '$wrong' : '$old',sender_name:'<img src=x>',body:'<script>unsafe</script>',ts:1}
  ]}});
  sr.searchHit(hit).querySelector('.chat-search-context-toggle').click();
  await tick();
  const view = sr.searchHit(hit);
  assert.equal(JSON.stringify(calls.find(c => c[0] === 'matrix_message_context')[1]),
    JSON.stringify({guildId:'0-1',roomId:'!old:x',eventId:'$old',expectedActor:'@1-271:x'}));
  if (invalid) assert.match(view.textContent,/requested message was not returned/);
  else {
    assert.match(view.textContent,/Matching message/);
    assert.match(view.textContent,/<script>unsafe/);
    assert.equal(view.querySelector('script,img'),null);
    const open=[...view.querySelectorAll('button')].find(b=>b.textContent==='Read from this message');
    open.click();await tick();
    assert.deepEqual(JSON.parse(JSON.stringify(calls.find(c=>c[0]==='open_console_window')[1])),{route:'comms/0-1/!old%3Ax/event/%24old'});
  }
}

// Closing a pending excerpt keeps it closed; a new search discards its old context.
{
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  const hit = {room_id:'!old:x',message:{event_id:'$old',body:'power'}};
  const { sr, S, calls } = boot({matrix_message_context:pending,matrix_search:{hits:[]}});
  sr.searchHit(hit).querySelector('button').click();
  sr.searchHit(hit).querySelector('button').click();
  release({room_id:'!old:x',event_id:'$old',messages:[{event_id:'$old',body:'context'}]});
  await tick();
  assert.equal(sr.searchHit(hit).querySelector('.chat-search-context'),null);
  await sr.runSearch('new');
  assert.equal(sr.searchHit(hit).querySelector('.chat-search-context'),null);
  assert.equal(calls.filter(c => c[0] === 'matrix_message_context').length,1);
}
console.log('historical context checks passed');

// An old context response cannot repopulate a newer search or changed network.
for (const fail of [false,true]) {
  let resolve, reject;
  const pending = new Promise((yes,no) => {resolve=yes; reject=no;});
  const {sr,S,calls} = boot({matrix_message_context:pending,matrix_search:{hits:[]}});
  const hit = {room_id:'!old:x',message:{event_id:'$old',body:'power'}};
  sr.searchHit(hit).querySelector('button').click();
  await sr.runSearch('different');
  S.guildId = '0-2';
  const renders = calls.filter(c=>c[0]==='render').length;
  if(fail) reject(new Error('late failure'));
  else resolve({room_id:'!old:x',event_id:'$old',messages:[{event_id:'$old',body:'stale'}]});
  await tick();
  assert.equal(calls.filter(c=>c[0]==='render').length,renders);
  assert.equal(sr.searchHit(hit).querySelector('.chat-search-context'),null);
}

// Paging preserves exact search scope, deduplicates overlaps, and retains results on retry.
{
  const hit = (id) => ({room_id:'!r:x',message:{event_id:id,body:id}});
  let attempt=0, release;
  const {sr,S,calls} = boot({matrix_search: args => {
    if(!args.nextBatch) return Promise.resolve({hits:[hit('$one')],next_batch:'opaque+/='});
    if(++attempt===1) return Promise.reject(new Error('offline'));
    return new Promise(resolve=>{release=resolve;});
  }});
  S.searchRoom='!r:x';
  await sr.runSearch('power');
  sr.renderSearch().querySelector('.chat-search-more').click();
  await tick();
  assert.equal(S.searchHits.length,1);
  assert.match(sr.renderSearch().textContent,/offline/);
  const retry=sr.renderSearch().querySelector('.chat-search-more');
  retry.click(); retry.click();
  assert.equal(attempt,2,'duplicate activation cannot request the same page twice');
  assert.equal(JSON.stringify(calls.filter(c=>c[0]==='matrix_search').at(-1)[1]),
    JSON.stringify({guildId:'0-1',expectedActor:'@1-271:x',query:'power',nextBatch:'opaque+/=',roomId:'!r:x'}));
  release({hits:[hit('$one'),hit('$two')],next_batch:'opaque+/='});
  await tick();
  assert.equal(S.searchHits.length,2);
  assert.match(sr.renderSearch().textContent,/repeated a results page/);
  assert.equal(sr.renderSearch().querySelector('.chat-search-more'),null);
}

// An empty filtered page can still continue; a late page cannot enter a new search.
{
  let release;
  const {sr,S} = boot({matrix_search:args => args.nextBatch
    ? new Promise(resolve=>{release=resolve;})
    : Promise.resolve({hits:[],next_batch:args.query==='first'?'page2':null})});
  await sr.runSearch('first');
  assert.ok(sr.renderSearch().querySelector('.chat-search-more'));
  assert.doesNotMatch(sr.renderSearch().textContent,/Nothing found/);
  sr.renderSearch().querySelector('.chat-search-more').click();
  await sr.runSearch('second');
  release({hits:[{room_id:'!r:x',message:{event_id:'$old',body:'old'}}],next_batch:null});
  await tick();
  assert.equal(S.searchHits.length,0);
}
console.log('search pagination checks passed');

const scopedHit = {room_id:'!r:x',message:{event_id:'$alert',body:'North Ring reserve'}};
{
  let release;
  const {sr,S,calls} = boot({matrix_search:args=>args.nextBatch
    ? new Promise(resolve=>{release=resolve;})
    : Promise.resolve({hits:[scopedHit],next_batch:'more'})});
  await sr.runSearch('reserve');
  const original=sr.renderSearch();
  const direct=original.querySelector('.chat-ref-action');
  direct.click();await tick();
  assert.equal(calls.find(c=>c[0]==='open_console_window')[1].route,'comms/0-1/!r%3Ax/event/%24alert');
  assert.equal(calls.filter(c=>c[0]==='matrix_message_context').length,0);
  original.querySelector('.chat-search-more').click();
  S.networks[0].user_id='@other:x';
  assert.doesNotMatch(sr.renderSearch().textContent,/North Ring reserve/);
  assert.equal(S.searchQuery,'');
  direct.click();
  assert.equal(calls.filter(c=>c[0]==='open_console_window').length,1);
  release({hits:[scopedHit]});await tick();
  assert.equal(S.searchHits.length,0);
}
for(const changed of [{actor:'@other:x'}, {query:'different'}, {hits:[{...scopedHit,room_id:'!other:x'}]}]){
  const {sr,S}=boot({matrix_search:{hits:[scopedHit],...changed}});
  sr.openSearch(true);await sr.runSearch('reserve');
  assert.ok(S.searchError);assert.equal(S.searchHits.length,0);
}
{
  const {sr,S}=boot({matrix_message_context:{actor:'@other:x',room_id:'!r:x',event_id:'$alert',messages:[scopedHit.message]}});
  sr.searchHit(scopedHit).querySelector('.chat-search-context-toggle').click();await tick();
  assert.equal(sr.searchHit(scopedHit).querySelector('.chat-context-entry'),null);
  S.networks=[];await sr.runSearch('reserve');assert.match(S.searchError,/connected Comms account/);
}

{
  const {sr,S}=boot();
  S.searchQuery='[v2]';
  const view=sr.searchHit({room_id:'!r:x',message:{event_id:'$log',body:'Copy [V2], then [v2].'}});
  assert.deepEqual(Array.from(view.querySelectorAll('.chat-msg-body a mark'),m=>m.textContent),['[V2]','[v2]']);
  assert.equal(view.querySelector('.chat-msg-body a').textContent,'Copy [V2], then [v2].');
}

// A room quote stays in its transcript when loaded, otherwise opens the exact historical event.
{
  const {sr,S,calls,w}=boot();
  const room='!north:x', id='$old/a+b', parent=w.document.createElement('div');
  S.roomId=room;
  let visible=true;
  const quote=sr.linkToMessage(parent,room,{event_id:id},'Read in conversation',event=>visible&&event===id);
  quote.click();
  assert.ok(!calls.some(([cmd])=>cmd==='open_console_window'));
  visible=false;quote.click();await tick();
  const opens=()=>calls.filter(([cmd])=>cmd==='open_console_window');
  assert.equal(opens()[0][1].route,'comms/0-1/!north%3Ax/event/%24old%2Fa%2Bb');
  S.roomId='!else:x';quote.click();
  S.roomId=room;S.networks[0].user_id='@other:x';quote.click();
  assert.equal(opens().length,1);
}
