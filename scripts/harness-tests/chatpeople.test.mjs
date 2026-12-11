// chat-people.js: who is here, the channel directory, the player directory
// and starting a direct message — driven with a stub invoke.
import { JSDOM } from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';
// Values built inside jsdom's realm never deepEqual ours: compare by JSON.

const src = fs.readFileSync(new URL('../../frontend/chat-people.js', import.meta.url), 'utf8');
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

function boot(fixtures = {}) {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { runScripts: 'outside-only' });
  const w = dom.window;
  w.eval(fs.readFileSync(new URL('../../frontend/chat-room-authority.js', import.meta.url),'utf8'));
  w.eval(src);
  const calls = [];
  const S = { guildId: '0-1', roomId: '!r:x', view: 'members', members: [], browse: [], people: [], profile:{user_id:'@owner:x'}, room: { name: 'Galaxy Net' } };
  fixtures.matrix_room_roles ??= ({roomId})=>({actor:'@owner:x',room_id:roomId,create:{sender:'@owner:x',content:{room_version:'12'}},levels:{}});
  const el = (tag, cls, text) => { const n = w.document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const ctx = {
    el,
    icon: (name, size) => { const n = w.document.createElement('i'); n.className = size ? name + ' ' + size : name; return n; },
    invoke: (cmd, args) => { calls.push([cmd, args]); const f = fixtures[cmd]; return f instanceof Error ? Promise.reject(f) : Promise.resolve(typeof f === 'function' ? f(args) : f); },
    go: (v) => calls.push(['go', v]),
    pageHeader: (label) => el('div', 'hdr', label),
    noticeBlock: (t, d) => el('div', 'notice', t + ' ' + d),
    render: () => calls.push(['render']),
    showError: (m) => calls.push(['showError', m]),
    pfpPortrait: () => el('div', 'pfp'),
    presenceDot: (id) => (id ? el('i', 'dot') : null),
    roomRow: (r, browsing) => el('div', 'roomrow' + (browsing ? ' browsing' : ''), r.name),
    refreshRooms: () => { calls.push(['refreshRooms']); return Promise.resolve(); },
    openRoom: (id) => { calls.push(['openRoom', id]); return Promise.resolve(); },
    sendMessage: (b) => calls.push(['sendMessage', b]),
    say: (t, alert) => calls.push(['say', t, alert]),
    S, Chat: {},
  };
  return { w, pp: w.ChatPeople(ctx), calls, S };
}

// 1. A member row: a player can be messaged, a bot cannot, you are marked.
{
  const { pp, calls } = boot({ matrix_dm: { room_id: '!dm:x' } });
  const me = pp.memberRow({ player_id: '1-194', name: 'Marklifer', is_self: true, tag: 'SNC' });
  assert.ok(/Marklifer \(you\)/.test(me.textContent) && !me.querySelector('button'), 'you cannot message yourself');
  const bot = pp.memberRow({ user_id: '@bot:x', name: 'Herald' });
  assert.ok(bot.querySelector('.icon-computer') && !bot.querySelector('.pfp') && !bot.querySelector('.icon-phone'), 'a bot gets its own glyph and no Message button');
  const them = pp.memberRow({ player_id: '1-248', name: 'Phoniffer', presence: { status_msg: 'raiding' } });
  assert.ok(them.querySelector('.dot') && /raiding/.test(them.textContent), 'presence first, then what they say they are doing');
  [...them.querySelectorAll('button')].find((b) => /Message/.test(b.textContent)).click();
  await tick(5);
  assert.equal(JSON.stringify(calls.find((c) => c[0] === 'matrix_dm')[1]), JSON.stringify({ guildId: '0-1', playerId: '1-248' }));
  assert.ok(calls.some((c) => c[0] === 'refreshRooms') && calls.some((c) => c[0] === 'openRoom' && c[1] === '!dm:x'), 'a DM is refreshed into the list and opened');
}

// 1b. A member row: another player can be challenged — the simulator opens
//     addressed to them, and the row's own click (the DM) does not fire.
{
  const { pp, calls } = boot({ matrix_dm: { room_id: '!dm:x' }, sim_address_open: null });
  const fightOf = (row) => row.querySelector('button[title="Challenge to a battle"]');
  assert.ok(!fightOf(pp.memberRow({ player_id: '1-194', name: 'Marklifer', is_self: true })), 'you cannot challenge yourself');
  assert.ok(!fightOf(pp.memberRow({ user_id: '@bot:x', name: 'Herald' })), 'a bot cannot be challenged');
  const them = pp.memberRow({ player_id: '1-248', name: 'Phoniffer' });
  const fight = fightOf(them);
  assert.ok(fight && fight.classList.contains('chat-ref-action'), 'the challenge is a row action, like Message');
  assert.equal(fight.getAttribute('aria-label'), 'Challenge to a battle');
  assert.ok(fight.querySelector('.icon-raid.sui-icon-sm') && !fight.textContent.trim(), 'the crossed swords, no label');
  assert.ok(fight.nextElementSibling && /Message/.test(fight.nextElementSibling.textContent), 'before Message');
  fight.dispatchEvent(new fight.ownerDocument.defaultView.MouseEvent('click', { bubbles: true }));
  await tick(5);
  assert.equal(JSON.stringify(calls.filter((c) => c[0] === 'sim_address_open').map((c) => c[1])), JSON.stringify([{ playerId: '1-248' }]));
  assert.ok(!calls.some((c) => c[0] === 'matrix_dm'), 'challenging does not also open the DM');
  // A simulator that would not open is said, the way a failed DM is.
  const bad = boot({ sim_address_open: new Error('that is not a player') });
  bad.S.view = 'room';
  await bad.pp.challenge('1-x');
  assert.ok(bad.calls.some((c) => c[0] === 'say' && /not a player/.test(c[1]) && c[2] === true), 'said in the room, as an alert');
  bad.S.view = 'members';
  await bad.pp.challenge('1-x');
  assert.ok(bad.calls.some((c) => c[0] === 'showError' && /not a player/.test(c[1])), 'elsewhere, on the error page');
}

// 2. Members load for the room that asked, not the one you moved to.
{
  let release;
  const { pp, S, calls } = boot({ matrix_members: () => new Promise((r) => { release = r; }) });
  pp.loadMembers();
  S.roomId = '!other:x';
  release({ members: [{ player_id: '1-1', name: 'x' }] });
  await tick(5);
  assert.equal(S.members.length, 0, 'a stale answer for a room you left is dropped');
}

// 3. Browse: the unjoined and the busiest first; typing asks the server after a pause.
{
  const { pp, S, w, calls } = boot({ matrix_browse: { guild_id:'0-1', rooms: [] } });
  const rooms = [{ name: 'in', joined: true, members: 900 }, { name: 'empty', members: 0 }, { name: 'busy', members: 3100 }];
  assert.equal(JSON.stringify(rooms.slice().sort(pp.browseOrder).map((r) => r.name)), JSON.stringify(['busy', 'empty', 'in']));
  S.browse = rooms; S.view = 'browse';
  const page = pp.renderBrowse();
  assert.equal(page.querySelectorAll('.roomrow.browsing').length, 3, 'rows are drawn as directory rows');
  const input = page.querySelector('#chat-browse-query');
  input.value = 'tr'; input.dispatchEvent(new w.Event('input'));
  assert.ok(!calls.some((c) => c[0] === 'matrix_browse'), 'not per keystroke');
  await tick(300);
  assert.equal(JSON.stringify(calls.find((c) => c[0] === 'matrix_browse')[1]), JSON.stringify({ guildId: '0-1', query: 'tr' }));
}

// A failed continuation keeps the existing page, and retry sends its original cursor.
{
  let fail=true, settle;
  const room=id=>({room_id:'!'+id+':test',name:id});
  const {pp,S,calls}=boot({matrix_browse:({query,since})=>{
    if(query==='older')return new Promise(resolve=>settle=resolve);
    if(!since)return {guild_id:'0-1',rooms:[room('assembly')],next_batch:'next+/='};
    if(fail){fail=false;throw Error('Directory interrupted');}
    return {guild_id:'0-1',rooms:[room('assembly'),room('power')],next_batch:since};
  }});
  S.view='browse';await pp.loadBrowse();
  await pp.loadBrowse(true);assert.match(pp.renderBrowse().textContent,/Directory interrupted/);
  assert.deepEqual(Array.from(S.browse,r=>r.name),['assembly']);
  await pp.loadBrowse(true);assert.deepEqual(Array.from(S.browse,r=>r.name),['assembly','power']);
  assert.equal(calls.filter(c=>c[0]==='matrix_browse').at(-1)[1].since,'next+/=');
  assert.doesNotMatch(pp.renderBrowse().textContent,/Load more channels/);
  S.browseQuery='older';const old=pp.loadBrowse();S.browseQuery='newer';await pp.loadBrowse();
  settle({guild_id:'0-1',rooms:[room('late')]});await old;
  assert.deepEqual(Array.from(S.browse,r=>r.name),['assembly']);
}

// Choosing a published server fixes the scope of the first read, search and next page.
{
  const remote='matrix.guild.test:8448', rooms=[{room_id:'!assembly',name:'Assembly'}];
  let failServers=true,wrong=false;
  const {pp,S,calls,w}=boot({
    matrix_servers:()=>{if(failServers)throw Error('Offline');return {servers:[{server:remote,name:'Ashfall'},{server:remote,name:'North Ring'}]};},
    matrix_browse:({guildId,server,since})=>({guild_id:guildId,server:wrong?'another.test':server||null,rooms:server?rooms:[],
      directory_available:!since,next_batch:server&&!since?'two':null})
  });
  S.view='browse';await pp.openBrowse();
  failServers=false;pp.renderBrowse().querySelector('button').click();await tick();
  let page=pp.renderBrowse();const selector=page.querySelector('#chat-browse-server');
  assert.equal(selector.options.length,2);assert.match(selector.options[1].textContent,/Ashfall \/ North Ring/);
  selector.value=remote;selector.dispatchEvent(new w.Event('change'));await tick();
  let input=pp.renderBrowse().querySelector('#chat-browse-query');
  input.value='Assembly';input.dispatchEvent(new w.Event('input'));await tick(300);
  assert.equal(calls.filter(c=>c[0]==='matrix_browse').at(-1)[1].server,remote);
  await pp.loadBrowse(true);assert.match(pp.renderBrowse().textContent,/declined the directory/);
  assert.deepEqual(JSON.parse(JSON.stringify(calls.filter(c=>c[0]==='matrix_browse').at(-1)[1])),
    {guildId:'0-1',query:'Assembly',server:remote,since:'two'});
  wrong=true;await pp.loadBrowse();assert.match(pp.renderBrowse().textContent,/could not be verified/);
  wrong=false;S.guildId='0-2';await pp.openBrowse();
  assert.equal(pp.renderBrowse().querySelector('#chat-browse-server').value,'');
  assert.equal(S.browseQuery,'');
}

// 4. People: a person row says who, and a DM with a body says it.
{
  const { pp, S, calls } = boot({ matrix_dm: { room_id: '!dm:x' }, matrix_people: { people: [] } });
  const row = pp.personRow({ player_id: '1-61', username: 'JPEG', tag: 'OH' });
  assert.ok(/\[OH\]/.test(row.textContent) && /JPEG/.test(row.textContent) && /PID #1-61/.test(row.textContent));
  assert.ok(/Name Redacted/.test(pp.personRow({ player_id: '1-9' }).textContent), 'no name is said plainly');
  await pp.startDm('1-61', 'hello');
  assert.ok(calls.some((c) => c[0] === 'sendMessage' && c[1] === 'hello'), '/msg bob hello opens the conversation AND says hello');
}

// 5. A DM that cannot be addressed lands in the timeline when you are in one.
{
  const { pp, S, calls } = boot({ matrix_dm: new Error('their guild runs no comms server') });
  S.view = 'room';
  await pp.startDm('1-7');
  assert.ok(calls.some((c) => c[0] === 'say' && /no comms server/.test(c[1]) && c[2] === true), 'said in the room, as an alert');
  assert.ok(!calls.some((c) => c[0] === 'showError'));
}

// 6. A group: pick people from the same list, name it, create it — one room,
//    every picked player invited, opened when the server answers.
{
  const { pp, S, calls, w } = boot({ matrix_group: { room_id: '!grp:x', invited: 2 }, matrix_people: { people: [] } });
  S.view = 'people';
  const a = pp.personRow({ player_id: '1-61', username: 'JPEG', tag: 'OH' });
  const b = pp.personRow({ player_id: '1-248', username: 'Phoniffer', tag: 'OH' });
  const addOf = (row) => [...row.querySelectorAll('button')].find((x) => /^Add/.test(x.textContent));
  assert.ok(addOf(a) && addOf(a).textContent === 'Add', 'a person row offers Add beside Message');
  addOf(a).click(); addOf(b).click();
  assert.deepEqual(JSON.parse(JSON.stringify(S.groupPick)), ['1-61', '1-248'], 'each Add picks that player');
  assert.equal(addOf(pp.personRow({ player_id: '1-61', username: 'JPEG' })).textContent, 'Added', 'a picked player reads Added');
  addOf(pp.personRow({ player_id: '1-61', username: 'JPEG' })).click();
  assert.deepEqual(JSON.parse(JSON.stringify(S.groupPick)), ['1-248'], 'Added un-picks');
  addOf(pp.personRow({ player_id: '1-61', username: 'JPEG' })).click();
  S.people = [{ player_id: '1-61', username: 'JPEG' }];
  const page = pp.renderPeople();
  const strip = page.querySelector('.chat-topic');
  assert.ok(strip && /Group with Phoniffer, JPEG/.test(strip.textContent), 'the page shows who is picked BY NAME, with a name box and Create');
  strip.querySelector('#chat-group-name').value = 'Ore deal';
  strip.querySelector('#chat-group-name').dispatchEvent(new w.Event('input'));
  [...strip.querySelectorAll('button')].find((x) => /Create group/.test(x.textContent)).click();
  await tick(5);
  const made = calls.find((c) => c[0] === 'matrix_group');
  assert.equal(JSON.stringify(made && made[1]), JSON.stringify({ guildId: '0-1', playerIds: ['1-248', '1-61'], name: 'Ore deal' }), 'one call, the picked ids, the name');
  // Left unnamed, a group is named by its people rather than left untitled.
  addOf(pp.personRow({ player_id: '1-61', username: 'JPEG' })).click();
  addOf(pp.personRow({ player_id: '1-248', username: 'Phoniffer' })).click();
  S.groupName = '';
  await pp.createGroup();
  const unnamed = calls.filter((c) => c[0] === 'matrix_group').pop();
  assert.equal(unnamed[1].name, 'JPEG, Phoniffer', 'a blank name becomes the members\' names');
  assert.ok(calls.some((c) => c[0] === 'openRoom' && c[1] === '!grp:x'), 'the new room is opened');
  assert.deepEqual(JSON.parse(JSON.stringify(S.groupPick)), [], 'the pick is spent');
}

console.log('chat-people: all checks passed');

// Member lookup is local, identity scoped, and distinguishes failed reads.
{
  const {w,pp,S}=boot();
  S.members=[{name:'Vesk',player_id:'1-195',tag:'OH',user_id:'@vesk:x'},{name:'Helper',user_id:'@helper:x'}];
  let page=pp.renderMembers();w.document.body.appendChild(page);
  const input=page.querySelector('input[type=search]');input.value='1-195';input.dispatchEvent(new w.Event('input'));
  assert.equal(page.querySelectorAll('.sui-result-row:not([hidden])').length,1);
  assert.match(page.textContent,/1 of 2 members/);
  input.value='not present';input.dispatchEvent(new w.Event('input'));
  assert.equal(page.querySelectorAll('.sui-result-row:not([hidden])').length,0);
  S.roomId='!other:x';page=pp.renderMembers();assert.equal(page.querySelector('input').value,'');
}
{
  const {pp,S}=boot({matrix_members:new Error('offline')});
  await pp.loadMembers();const page=pp.renderMembers();
  assert.match(page.textContent,/People unavailable/);
  assert.ok([...page.querySelectorAll('button')].some(b=>b.textContent==='Try again'));
  assert.doesNotMatch(page.textContent,/Nobody else is here/);
}
{
  let reject;
  const {pp,S}=boot({matrix_members:()=>new Promise((resolve,no)=>reject=no)});
  const request=pp.loadMembers();S.roomId='!new:x';S.members=[{name:'New room member'}];reject(new Error('late failure'));await request;
  assert.equal(S.members[0].name,'New room member');
}
console.log('member filtering, read failure and room-switch checks passed');

// Member moderation captures its room and target, requires review, and preserves refusals.
{
  let rejectAction;
  const {w,pp,S,calls}=boot({matrix_members:{members:[{user_id:'@pilot:x',name:'Pilot',player_id:'1-9'}]},matrix_membership:()=>new Promise((_,reject)=>{rejectAction=reject;})});
  const mount=()=>w.document.body.replaceChildren(pp.renderMembers());
  await pp.loadMembers();mount();
  w.document.querySelector('[aria-label="Manage membership for Pilot"]').click(); mount();
  assert.equal(w.document.querySelector('#chat-member-target').value,'@pilot:x');
  const select=w.document.querySelector('.chat-member-manage select'); select.value='ban'; select.dispatchEvent(new w.Event('change'));
  [...w.document.querySelectorAll('button')].find(b=>b.textContent==='Review action').click(); mount();
  assert.match(w.document.querySelector('.chat-member-manage').textContent,/Galaxy Net.*!r:x/);
  assert.equal(calls.filter(c=>c[0]==='matrix_membership').length,0);
  w.document.querySelector('#chat-member-confirm').click(); mount();
  assert.equal(w.document.querySelector('#chat-member-confirm').disabled,true);
  assert.deepEqual(JSON.parse(JSON.stringify(calls.find(c=>c[0]==='matrix_membership')[1])),{guildId:'0-1',roomId:'!r:x',userId:'@pilot:x',action:'ban',reason:null,expectedActor:'@owner:x',manualTarget:false});
  rejectAction(new Error('Forbidden')); await tick(); mount();
  assert.match(w.document.querySelector('[role=alert]').textContent,/not confirmed.*Forbidden/);
  assert.ok(w.document.querySelector('#chat-member-confirm'));
  w.document.querySelector('#chat-member-confirm').click();
  const count=calls.filter(c=>c[0]==='render').length;
  S.roomId='!other:x'; rejectAction(new Error('late failure')); await tick();
  assert.equal(calls.filter(c=>c[0]==='render').length,count,'old action cannot repaint another room');
  mount(); assert.equal(w.document.querySelector('.chat-member-manage'),null);
  w.close();
}
console.log('Member moderation checks passed');

// Successful invitations refresh the authoritative list, including targets outside it.
{
  const {w,pp,S,calls}=boot({matrix_membership:args=>({ok:true,room_id:args.roomId,user_id:args.userId,action:args.action}),matrix_members:{members:[]}});
  const mount=()=>w.document.body.replaceChildren(pp.renderMembers()); await pp.loadMembers();mount();
  w.document.getElementById('chat-manage-members').click(); mount();
  let target=w.document.getElementById('chat-member-target'); target.value='not-an-id'; target.dispatchEvent(new w.Event('input'));
  [...w.document.querySelectorAll('button')].find(b=>b.textContent==='Review action').click(); mount();
  assert.match(w.document.querySelector('[role=alert]').textContent,/exact Matrix/);
  target=w.document.getElementById('chat-member-target'); target.value='@new:x'; target.dispatchEvent(new w.Event('input'));
  let action=w.document.querySelector('.chat-member-manage select'); action.value='invite'; action.dispatchEvent(new w.Event('change'));
  const reason=w.document.querySelectorAll('.chat-member-manage input')[1]; reason.value='Defence crew'; reason.dispatchEvent(new w.Event('input'));
  [...w.document.querySelectorAll('button')].find(b=>b.textContent==='Review action').click(); mount();
  w.document.getElementById('chat-member-confirm').click(); await tick(); mount();
  assert.match(w.document.querySelector('.chat-member-manage [role=status]').textContent,/Invite member confirmed for @new:x/);
  assert.equal(calls.find(c=>c[0]==='matrix_membership')[1].reason,'Defence crew');
  assert.equal(calls.filter(c=>c[0]==='matrix_members').length,2);
  w.close();
}
console.log('Member invitation and refresh checks passed');

// Banned members are read separately, with exact-target review and stale-read guards.
{
  let resolveJoined;
  const fixtures = {matrix_members:()=>new Promise(r=>{resolveJoined=r;}), matrix_banned_members:{members:[{user_id:'@blocked:x',name:'Blocked member',membership:'ban',reason:'<img src=x>',banned_by:'@mod:x'}]}};
  const {w,pp,S,calls}=boot(fixtures);
  const mount=()=>w.document.body.replaceChildren(pp.renderMembers());
  const joined=pp.loadMembers(); mount();
  const scope=w.document.querySelector('.chat-member-scope'); scope.value='ban'; scope.dispatchEvent(new w.Event('change')); await tick(); mount();
  assert.match(w.document.body.textContent,/Blocked member/);
  assert.match(w.document.body.textContent,/@mod:x/);
  assert.equal(w.document.querySelector('img'),null);
  resolveJoined({members:[{name:'Late joined member'}]}); await joined;
  assert.equal(S.members[0].user_id,'@blocked:x');
  [...w.document.querySelectorAll('button')].find(b=>b.textContent==='Unban').click(); mount();
  assert.equal(w.document.querySelector('#chat-member-target').value,'@blocked:x');
  assert.equal(w.document.querySelector('.chat-member-manage select').value,'unban');
  assert.equal(calls.filter(c=>c[0]==='matrix_membership').length,0);
  fixtures.matrix_banned_members=new Error('Forbidden'); await pp.loadMembers(); mount();
  assert.match(w.document.body.textContent,/People unavailable/);
  assert.ok(w.document.querySelector('.chat-member-scope'),'membership switch stays available after refusal');
  fixtures.matrix_banned_members={members:[]}; await pp.loadMembers(); mount();
  assert.match(w.document.body.textContent,/No banned members/);
  fixtures.matrix_banned_members={}; await pp.loadMembers(); mount();
  assert.match(w.document.body.textContent,/People unavailable/,'malformed response is not an empty ban list');
  w.close();
}
console.log('Banned member browsing checks passed');

// A ban-only moderator sees only Ban on lower-level members and cannot unban.
{
  const snap={actor:'@owner:x',room_id:'!r:x',create:{sender:'@creator:x',content:{room_version:'12'}},levels:{users:{'@owner:x':55,'@peer:x':55},kick:60,ban:50,invite:70}};
  const fixtures={matrix_room_roles:snap,matrix_members:{members:[{name:'Pilot',user_id:'@pilot:x'},{name:'Peer',user_id:'@peer:x'}]},matrix_banned_members:{members:[{name:'Past member',user_id:'@past:x',membership:'ban'}]}};
  const {w,pp}=boot(fixtures),mount=()=>w.document.body.replaceChildren(pp.renderMembers());
  await pp.loadMembers();mount();
  assert.equal(w.document.querySelector('[aria-label="Manage membership for Pilot"]').textContent,'Ban');
  assert.equal(w.document.querySelector('[aria-label="Manage membership for Peer"]'),null);
  w.document.querySelector('[aria-label="Manage membership for Pilot"]').click();mount();
  assert.deepEqual([...w.document.querySelector('.chat-member-manage select').options].map(o=>o.value),['ban']);
  const list=w.document.querySelector('.chat-member-scope');list.value='ban';list.dispatchEvent(new w.Event('change'));await tick();mount();
  assert.equal(w.document.querySelector('[aria-label="Manage membership for Past member"]'),null);
  fixtures.matrix_room_roles=new Error('Offline');await pp.loadMembers();mount();
  assert.match(w.document.body.textContent,/Past member/);
  assert.ok(w.document.getElementById('chat-manage-members').hidden);
  w.close();
}
// Room roles review exact member and observed state; failures require a fresh read.
{
  const snapshot={actor:'@owner:x',room_id:'!r:x',create:{sender:'@owner:x',content:{room_version:'12'}},levels:{users:{'@member:x':20},users_default:5,events:{'custom.event':75}}};
  let rejectWrite;
  const fixtures={matrix_room_roles:snapshot,matrix_room_role_set:()=>new Promise((resolve,reject)=>{rejectWrite=reject;})};
  const {w,pp,S,calls}=boot(fixtures);
  const mount=()=>w.document.body.replaceChildren(pp.renderMembers());
  const click=text=>[...w.document.querySelectorAll('button')].find(b=>b.textContent===text).click();
  mount();click('Room roles');await tick();mount();
  click('@member:x · 20');mount();
  const level=w.document.querySelector('.chat-role-level');level.value='50';level.dispatchEvent(new w.Event('input'));
  click('Review role change');mount();assert.match(w.document.querySelector('.chat-room-roles').textContent,/@member:x: 20 → 50/);
  click('Apply role change');click('Apply role change');
  const sent=calls.filter(c=>c[0]==='matrix_room_role_set');assert.equal(sent.length,1);
  assert.deepEqual(JSON.parse(JSON.stringify(sent[0][1])),{guildId:'0-1',roomId:'!r:x',userId:'@member:x',level:50,expectedLevels:snapshot.levels,expectedActor:'@owner:x'});
  rejectWrite(new Error('Room roles changed'));await tick();mount();
  assert.match(w.document.body.textContent,/Room roles changed/);assert.equal(w.document.querySelector('.chat-role-target'),null);
  click('Read current roles');await tick();mount();assert.equal(w.document.querySelector('.chat-role-target').value,'@member:x');assert.equal(w.document.querySelector('.chat-role-level').value,'50');
  const target=w.document.querySelector('.chat-role-target');target.value='@owner:x';target.dispatchEvent(new w.Event('input'));click('Review role change');mount();
  assert.match(w.document.querySelector('.chat-room-roles [role=alert]').textContent,/Creator authority cannot be changed/);
  assert.equal(calls.filter(c=>c[0]==='matrix_room_role_set').length,1);
  const member=w.document.querySelector('.chat-role-target');member.value='@member:x';member.dispatchEvent(new w.Event('input'));
  const mode=w.document.querySelector('.chat-room-roles select');mode.value='default';mode.dispatchEvent(new w.Event('change'));
  fixtures.matrix_room_role_set={ok:true,event_id:'$roles-updated'};
  click('Review role change');mount();click('Apply role change');await tick();mount();
  assert.equal(calls.filter(c=>c[0]==='matrix_room_role_set').at(-1)[1].level,null);
  assert.match(w.document.querySelector('.chat-room-roles').textContent,/Role change accepted.*roles-updated/);
  S.profile={user_id:'@different:x'};mount();assert.equal(w.document.querySelector('.chat-room-roles'),null);
  w.close();
}
console.log('Room role review and recovery checks passed');
