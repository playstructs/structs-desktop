import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const w=new JSDOM('',{runScripts:'outside-only'}).window;
w.eval(fs.readFileSync('frontend/chat-room-authority.js','utf8'));
const me='@vesk:test',owner='@owner:test',pilot='@pilot:test',peer='@peer:test';
const snapshot={room_id:'!r:test',actor:me,actor_membership:'join',
  create:{sender:owner,content:{room_version:'12'}},
  levels:{users:{[me]:60,[peer]:60},kick:70,ban:60,invite:65}};
const read=()=>w.ChatRoomAuthority(snapshot,me,'!r:test');
const actions=(id,mode)=>Array.from(read().actions(id,mode));
assert.deepEqual(actions(pilot,'join'),['ban']);
assert.deepEqual(actions(pilot,'ban'),[]);
assert.deepEqual(actions(peer,'join'),[]);
assert.deepEqual(actions(owner,'join'),[]);
assert.equal(read().invite,false);
snapshot.levels.kick=60;assert.deepEqual(actions(pilot,'ban'),['unban']);
snapshot.create.content.additional_creators=[me];
assert.deepEqual(actions(peer,'join'),['kick','ban']);
assert.deepEqual(actions(owner,'join'),[]);
assert.equal(read().invite,true);
snapshot.actor_membership='leave';assert.deepEqual(actions(pilot,'join'),[]);assert.equal(read().invite,false);
assert.match(read().roleRestriction(pilot),/joined member/);
delete snapshot.actor_membership;
snapshot.create.content={room_version:'8',creator:me};snapshot.levels=null;
assert.equal(read().power(me),100);assert.deepEqual(actions(pilot,'join'),['kick','ban']);
snapshot.levels={users:{[me]:'24'},invite:'25',ban:'24',kick:'50'};
assert.deepEqual(actions(pilot,'join'),['ban']);assert.equal(read().invite,false);
snapshot.create.content.room_version='10';assert.deepEqual(actions(pilot,'join'),[]);
assert.throws(()=>w.ChatRoomAuthority(snapshot,'@wrong:test','!r:test'),/account/);
assert.throws(()=>w.ChatRoomAuthority(snapshot,me,'!other:test'),/account/);
w.close();console.log('Room authority: custom thresholds, unban, peers, creators, membership and scoped snapshots passed.');
