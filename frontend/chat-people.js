// Comms — people: who is in this room, the channel directory, the player
// directory, and starting a direct message.
//
// Every player is addressable without any prior contact: their Matrix id is
// their player id at their own guild's homeserver, and both halves are
// public. So these are directories, not friends lists — nothing to request
// and nothing to accept.
//
// Extracted from chat.js (2026-09-06). Collaborators arrive as a context so
// scripts/harness-tests/chatpeople.test.mjs can drive it with a stub `invoke`
// and no window boot:
//
//   window.ChatPeople({ el, icon, invoke, go, pageHeader, noticeBlock, render, showError,
//                       pfpPortrait, presenceDot, roomRow, refreshRooms, openRoom,
//                       sendMessage, say, S, Chat })
//     → { renderMembers, memberRow, loadMembers, browseOrder, renderBrowse, loadBrowse,
//         personRow, renderPeople, loadPeople, startDm, challenge }
(function () {
  'use strict';
  window.ChatPeople = function (ctx) {
    var el = ctx.el, icon = ctx.icon, invoke = ctx.invoke, go = ctx.go;
    var pageHeader = ctx.pageHeader, noticeBlock = ctx.noticeBlock, render = ctx.render, showError = ctx.showError;
    var pfpPortrait = ctx.pfpPortrait, presenceDot = ctx.presenceDot, roomRow = ctx.roomRow;
    var refreshRooms = ctx.refreshRooms, openRoom = ctx.openRoom, sendMessage = ctx.sendMessage, say = ctx.say;
    var S = ctx.S, Chat = ctx.Chat || {};

    var moderation = null, memberRead = 0, authority = null, authorityKey, permissionError = false;
    function roomAuthority() { return authorityKey === memberContext() ? authority : null; }
    function permissions(id, membership) { return roomAuthority()?.actions(id, membership) || []; }
    function memberActor() {
      var network=(S.networks || []).find(function(n){return n.guild_id===S.guildId;});
      return network?.user_id || S.profile?.user_id;
    }
    function memberContext() { return JSON.stringify([S.guildId, S.roomId, memberActor()]); }
    function memberScope() {
      var key = memberContext();
      if (S.memberFilterKey !== key) { S.memberFilterKey = key; S.memberFilter = ''; S.memberMode = 'join'; }
      return key;
    }
    var memberActions = { kick: 'Remove from room', ban: 'Ban member', unban: 'Unban member', invite: 'Invite member' };
    function sameRoom(m) { return S.guildId === m.guild && S.roomId === m.room && memberActor() === m.actor; }
    function beginModeration(user, membership) {
      var allowed = permissions(user, membership);
      if (!allowed.length) return;
      if (moderation && sameRoom(moderation) && moderation.pending) return;
      moderation = { guild:S.guildId, room:S.roomId, actor:memberActor(), roomName:(S.room && S.room.name) || S.roomId,
        user:user || '', membership:membership, action:allowed[0], reason:'', review:false, pending:false, error:'', result:'' };
      render();
      var field = document.getElementById('chat-member-target'); if (field) field.focus();
    }
    function moderationPanel() {
      var m = moderation;
      if (!m || !sameRoom(m)) return null;
      var panel = el('section', 'chat-member-manage');
      panel.setAttribute('aria-label', 'Manage room membership');
      panel.appendChild(el('h3', null, 'Manage membership'));
      if (m.result) {
        var result = panel.appendChild(el('p', null, m.result)); result.setAttribute('role','status');
      } else if (!m.review) {
        function field(title, node) { var label = panel.appendChild(el('label',null,title)); label.appendChild(node); return node; }
        var target = field('Matrix member ID', el('input')); target.id = 'chat-member-target'; target.value = m.user;
        target.readOnly=!!m.membership; target.placeholder = '@user:server'; target.autocomplete = 'off';
        target.addEventListener('input', function () { m.user = target.value; updateActions(); });
        var action = field('Action', el('select'));
        function choices() {
          var listed = S.members.find(function(member){return member.user_id === m.user.trim();});
          return permissions(m.user.trim(),m.membership || (listed && S.memberMode));
        }
        function updateActions() {
          var allowed=choices();
          action.replaceChildren();
          if(!allowed.includes(m.action)){
            m.action='';
            var prompt=action.appendChild(el('option',null,allowed.length?'Choose an action':'No available actions'));
            prompt.value='';prompt.disabled=true;
          }
          allowed.forEach(function (key) { var opt=action.appendChild(el('option',null,memberActions[key])); opt.value=key; });
          action.value=m.action;
          action.parentElement.hidden=allowed.length===1 && !!m.action;
          review.disabled=!m.action;
          panel.querySelector('h3').textContent=action.parentElement.hidden?memberActions[m.action]:'Manage membership';
        }
        action.addEventListener('change', function () { m.action=action.value; updateActions(); });
        var reason = field('Reason (optional)', el('input')); reason.value=m.reason;
        reason.addEventListener('input', function () { m.reason=reason.value; });
        var review = panel.appendChild(el('button','chat-ref-action','Review action')); review.type='button'; updateActions();
        review.addEventListener('click',function () {
          m.user=m.user.trim();
          if (!/^@[^\s:]+:[^\s]+$/.test(m.user)) { m.error='Enter the exact Matrix member ID (@user:server).'; render(); return; }
          if (!choices().includes(m.action)) return;
          m.manualTarget=!m.membership && !S.members.some(function(member){return member.user_id===m.user;});
          m.error=''; m.review=true; render();
          var confirm=document.getElementById('chat-member-confirm'); if(confirm) confirm.focus();
        });
      } else {
        panel.appendChild(el('p',null, memberActions[m.action] + ': ' + m.user));
        panel.appendChild(el('p',null, 'Room: ' + m.roomName + ' · ' + m.room));
        panel.appendChild(el('p',null,'Acting as '+m.actor));
        if (m.reason.trim()) panel.appendChild(el('p',null,'Reason: ' + m.reason.trim()));
        panel.appendChild(el('p','chat-member-help', m.action==='kick' ? 'They may rejoin if the room allows it.' : m.action==='ban' ? 'They cannot rejoin until the ban is lifted.' : m.action==='unban' ? 'Lifting the ban does not join them to the room.' : 'They will receive an invitation to this room.'));
        var allowed=permissions(m.user,m.membership).includes(m.action);
        if(!allowed && !m.pending)panel.appendChild(el('p',null,'Room permissions changed. Review the action again.'));
        var confirm=panel.appendChild(el('button','chat-ref-action',m.pending ? 'Sending…' : memberActions[m.action]));
        confirm.id='chat-member-confirm'; confirm.type='button'; confirm.disabled=m.pending||!allowed;
        confirm.addEventListener('click',function () {
          if(m.pending || moderation!==m || !sameRoom(m) || !permissions(m.user,m.membership).includes(m.action)) return;
          m.pending=true; m.error=''; render();
          invoke('matrix_membership',{guildId:m.guild,roomId:m.room,userId:m.user,action:m.action,reason:m.reason.trim() || null,expectedActor:m.actor,manualTarget:m.manualTarget})
            .then(function (result) {
              if (result?.ok!==true || result.room_id!==m.room || result.user_id!==m.user || result.action!==m.action) throw new Error('No matching confirmation returned. Refresh the member list before retrying.');
              m.pending=false; m.result=memberActions[m.action] + ' confirmed for ' + m.user + '.';
              if(sameRoom(m) && moderation===m && S.view==='members') { render(); loadMembers(); }
            }).catch(function (error) {
              m.pending=false; m.error='Action not confirmed: ' + String(error && error.message || error);
              if(sameRoom(m) && moderation===m && S.view==='members') render();
            });
        });
        var edit=panel.appendChild(el('button','chat-ref-action','Back')); edit.type='button'; edit.disabled=m.pending;
        edit.addEventListener('click',function () { m.review=false; m.error=''; render(); });
      }
      if(m.error) { var error=panel.appendChild(el('p','chat-member-error',m.error)); error.setAttribute('role','alert'); }
      var close=panel.appendChild(el('button','chat-ref-action',m.result ? 'Done' : 'Cancel')); close.type='button'; close.disabled=m.pending;
      close.addEventListener('click',function () { moderation=null; render(); var button=document.getElementById('chat-manage-members'); if(button) button.focus(); });
      return panel;
    }

    var roles = null;
    function openRoles() {
      if (roles && sameRoom(roles) && roles.pending) return;
      roles = {guild:S.guildId,room:S.roomId,actor:memberActor(),user:'',value:'0',useDefault:false,loading:false,pending:false,review:false};
      readRoles(roles);
    }
    function readRoles(r) {
      if (r.loading || r.pending || !sameRoom(r)) return;
      r.loading=true; r.error=''; r.review=false; r.snapshot=null; r.result=''; render();
      invoke('matrix_room_roles',{guildId:r.guild,roomId:r.room}).then(function (snapshot) {
        r.authority=window.ChatRoomAuthority(snapshot,r.actor,r.room);
        if (roles!==r || !sameRoom(r)) return;
        r.snapshot=snapshot;
      }).catch(function (e) { if(roles===r && sameRoom(r)) r.error=String(e && e.message || e); })
        .finally(function () { r.loading=false; if(roles===r && sameRoom(r)) render(); });
    }
    function roleValue(r) {
      var levels=r.snapshot.levels,power=r.authority.power(r.user);
      if(power===Infinity) return 'Creator · immutable';
      if(!levels && r.authority.creator===r.user) return '100 · creator default';
      return String(power)+(Object.hasOwn(levels?.users || {},r.user)?'':' · room default');
    }
    function rolesPanel() {
      var r=roles;
      if(!r || !sameRoom(r)) return null;
      var panel=el('section','chat-member-manage chat-room-roles'); panel.setAttribute('aria-label','Room roles');
      panel.appendChild(el('h3',null,'Room roles'));
      panel.appendChild(el('p',null,'Room ' + r.room + '. Power levels control room permissions; guild ranks are separate.'));
      function action(label,fn,disabled) { var b=panel.appendChild(el('button','chat-ref-action',label)); b.type='button'; b.disabled=!!disabled; b.addEventListener('click',fn); return b; }
      if(r.loading) panel.appendChild(el('p',null,'Reading current room roles…'));
      else if(r.result) { var result=panel.appendChild(el('p',null,r.result)); result.setAttribute('role','status'); }
      else if(r.snapshot && !r.review) {
        var assignments=panel.appendChild(el('details','chat-role-assignments'));
        assignments.appendChild(el('summary',null,'Current role assignments'));
        var create=r.snapshot.create, content=create.content || {}, modern=Number(content.room_version || '1')>=12;
        if(modern) assignments.appendChild(el('p',null,'Creators (immutable): ' + [create.sender].concat(content.additional_creators || []).filter(Boolean).join(', ')));
        var users=(r.snapshot.levels && r.snapshot.levels.users) || {};
        if(!Object.keys(users).length) assignments.appendChild(el('p',null,'No explicit member levels recorded.'));
        var readOnly=r.authority.roleRestriction();
        Object.keys(users).sort().forEach(function(user){
          if(readOnly){assignments.appendChild(el('p',null,user+' · '+users[user]));return;}
          var choose=assignments.appendChild(el('button','chat-ref-action',user + ' · ' + users[user])); choose.type='button';
          choose.addEventListener('click',function(){r.user=user;r.value=String(users[user]);r.useDefault=false;render();});
        });
        if(readOnly){
          panel.appendChild(el('p',null,readOnly));
          action('Read current roles',function(){readRoles(r);});action('Close roles',function(){roles=null;render();});
          return panel;
        }
        function field(title,node) { var label=panel.appendChild(el('label',null,title)); label.appendChild(node); return node; }
        var target=field('Matrix member ID',el('input')); target.value=r.user; target.placeholder='@user:server'; target.className='chat-role-target';
        target.addEventListener('input',function(){r.user=target.value;});
        var mode=field('Assignment',el('select')); [['custom','Set power level'],['default','Use room default']].forEach(function(v){var o=mode.appendChild(el('option',null,v[1]));o.value=v[0];});mode.value=r.useDefault?'default':'custom';
        var level=field('Power level',el('input')); level.type='number';level.step='1';level.max=String(r.authority.maximum);level.value=r.value;level.disabled=r.useDefault;level.className='chat-role-level';
        level.addEventListener('input',function(){r.value=level.value;});
        mode.addEventListener('change',function(){r.useDefault=mode.value==='default';level.disabled=r.useDefault;});
        panel.appendChild(el('p',null,'Room default: ' + (r.snapshot.levels && r.snapshot.levels.users_default != null ? r.snapshot.levels.users_default : 0) + '. Custom room rules may use any integer level.'));
        action('Review role change',function(){
          r.user=r.user.trim();
          if(!/^@[^\s:]+:[^\s]+$/.test(r.user)) r.error='Enter the exact Matrix member ID.';
          else if(!r.useDefault && (!r.value.trim() || !Number.isSafeInteger(Number(r.value)))) r.error='Enter a whole-number power level.';
          else if(r.authority.roleRestriction(r.user)) r.error=r.authority.roleRestriction(r.user);
          else if(!r.useDefault && Number(r.value)>r.authority.maximum) r.error='Your maximum assignable level is '+r.authority.maximum+'.';
          else {r.error='';r.review=true;} render();
        });
      } else if(r.snapshot && r.review) {
        panel.appendChild(el('p',null,r.user + ': ' + roleValue(r) + ' → ' + (r.useDefault?'Room default':r.value)));
        panel.appendChild(el('p',null,'Submitting as ' + r.snapshot.actor + '. The homeserver checks whether this change is allowed.'));
        action(r.pending?'Applying…':'Apply role change',function(){
          if(r.pending || roles!==r || !sameRoom(r)) return;
          r.pending=true;r.error='';render();
          invoke('matrix_room_role_set',{guildId:r.guild,roomId:r.room,userId:r.user,level:r.useDefault?null:Number(r.value),expectedLevels:r.snapshot.levels,expectedActor:r.snapshot.actor})
            .then(function(result){if(!result || result.ok!==true) throw new Error('No confirmation returned');r.result='Role change accepted for ' + r.user + '. Event ' + result.event_id;if(sameRoom(r)&&S.view==='members')loadMembers();})
            .catch(function(e){r.error='Change not confirmed: ' + String(e && e.message || e) + '. Read current roles before another attempt.';r.review=false;r.snapshot=null;})
            .finally(function(){r.pending=false;if(roles===r && sameRoom(r))render();});
        },r.pending);
        action('Back',function(){r.review=false;render();},r.pending);
      }
      if(r.error){var error=panel.appendChild(el('p','chat-member-error',r.error));error.setAttribute('role','alert');}
      action('Read current roles',function(){readRoles(r);},r.pending || r.loading);
      action('Close roles',function(){roles=null;render();},r.pending);
      return panel;
    }

    // The most basic question a room raises, and the window could not answer it
    // at all. Doubles as the address book: a name seen here is a name the
    // composer can complete and a person you can message.
    function renderMembers() {
      var page = el('div', 'chat-page chat-members-page');
      var name = (S.room && (S.room.name || S.room.canonical_alias)) || S.roomId || '';
      page.appendChild(pageHeader(name + ' · People', function () {
        // Back to the conversation, not to the channel list.
        if (S.roomId) { S.view = 'room'; render(); } else { go('channels'); }
      }, null));

      var filterKey = memberScope();
      var toolbar = page.appendChild(el('div', 'chat-people-filter'));
      var scopeLabel = toolbar.appendChild(el('label', null, 'Membership'));
      var scope = scopeLabel.appendChild(el('select')); scope.className = 'chat-member-scope';
      [['join','Joined'],['ban','Banned']].forEach(function (entry) { var option = scope.appendChild(el('option', null, entry[1])); option.value = entry[0]; });
      scope.value = S.memberMode;
      scope.addEventListener('change', function () { S.memberMode = scope.value; loadMembers(); render(); });
      var label = toolbar.appendChild(el('label', null, 'Find a member'));
      var input = label.appendChild(el('input')); input.type = 'search'; input.value = S.memberFilter || '';
      input.placeholder = 'Name, player ID, guild tag or Matrix ID';
      var count = toolbar.appendChild(el('span')); count.setAttribute('role', 'status');
      var entries = [];
      function filter() {
        var query = input.value.trim().toLowerCase(); S.memberFilter = input.value;
        var matches = 0;
        entries.forEach(function (entry) { var match = entry.text.indexOf(query) >= 0; entry.row.hidden = !match; if (match) matches++; });
        count.textContent = matches + ' of ' + entries.length + ' members';
      }
      input.addEventListener('input', filter);
      var manage=toolbar.appendChild(el('button','chat-ref-action','Manage membership')); manage.type='button'; manage.id='chat-manage-members';
      manage.addEventListener('click',function () { beginModeration(''); });
      var roleButton=toolbar.appendChild(el('button','chat-ref-action','Room roles')); roleButton.type='button'; roleButton.addEventListener('click',openRoles);
      var scroll = el('div', 'chat-scroll');
      var panel=moderationPanel(); if(panel) scroll.appendChild(panel);
      var rolePanel=rolesPanel(); if(rolePanel) scroll.appendChild(rolePanel);
      if (S.membersError && S.membersErrorKey === filterKey) {
        scroll.appendChild(noticeBlock('People unavailable', 'Could not read this room’s members.'));
        var retry = scroll.appendChild(el('button', 'chat-ref-action', 'Try again')); retry.type = 'button';
        retry.addEventListener('click', function () { loadMembers(); render(); });
      } else if (S.membersLoading) {
        scroll.appendChild(noticeBlock('Loading', S.memberMode === 'ban' ? 'Reading banned members.' : 'Asking who is in this room.'));
      } else if (!S.members.length) {
        scroll.appendChild(noticeBlock('Empty', S.memberMode === 'ban' ? 'No banned members returned for this room.' : 'Nobody else is here.'));
      } else {
        var table = el('div', 'sui-result-table');
        var list = el('div', 'sui-result-rows');
        S.members.forEach(function (p) {
          var row = list.appendChild(memberRow(p));
          entries.push({row:row, text:[p.name,p.player_id,p.tag,p.user_id].filter(Boolean).join(' ').toLowerCase()});
        });
        table.appendChild(list);
        scroll.appendChild(table);
      }
      page.appendChild(scroll);
      filter();
      input.disabled = !!S.membersLoading;
      var options=permissions('');
      if(options.length===1 && options[0]==='invite')manage.textContent='Invite member';
      manage.hidden=!options.length; manage.disabled=!!S.membersLoading;
      if(permissionError && authorityKey===filterKey){
        var retryPermissions=el('button','chat-ref-action','Retry room permissions');
        retryPermissions.type='button';retryPermissions.onclick=function(){loadMembers();render();};toolbar.appendChild(retryPermissions);
      }
      return page;
    }

    function memberRow(p) {
      var row = el('div', 'sui-result-row' + (p.membership === 'ban' ? ' chat-banned-member' : '') + (p.player_id ? ' chat-room-row' : ''));

      var left = el('div', 'sui-result-row-left-section');
      var portrait = el('div', 'sui-result-row-portrait');
      if (p.player_id) {
        portrait.appendChild(pfpPortrait(p.pfp_attrs));
      } else {
        // Not a player: a bot or a service account. Its own glyph, so the list
        // does not imply a person who is not one.
        var well = el('div', 'chat-room-icon');
        well.appendChild(icon('icon-computer', 'sui-icon-md'));
        portrait.appendChild(well);
      }
      left.appendChild(portrait);

      var info = el('div', 'sui-result-row-player-info');
      var block = el('div', 'sui-text-label-block');
      // "Who is here" is the question this whole list exists to answer, so the
      // dot goes first, before the name it belongs to.
      var here = p.membership === 'ban' ? null : presenceDot(p.player_id);
      if (here) block.appendChild(here);
      if (p.tag) block.appendChild(el('span', 'chat-msg-tag', '[' + p.tag + '] '));
      block.appendChild(el('span', null, p.name + (p.is_self ? ' (you)' : '')));
      block.appendChild(el('br'));
      // What they say they are doing, when they have chosen to say it. Most
      // will not have, so the id stays the fallback rather than the row going
      // blank.
      var said = p.presence && p.presence.status_msg;
      block.appendChild(el('span', 'sui-text-hint',
        said || (p.player_id ? 'PID #' + p.player_id : p.user_id)));
      if (p.membership === 'ban') {
        block.appendChild(el('span', 'sui-text-hint', 'Banned' + (p.banned_by ? ' by ' + p.banned_by : '')));
        block.appendChild(el('span', 'sui-text-hint', p.reason || 'No reason recorded'));
      }
      info.appendChild(block);
      left.appendChild(info);
      row.appendChild(left);

      // A player can be challenged and messaged; a bot cannot.
      if (p.player_id && !p.is_self && p.membership !== 'ban') {
        var right = el('div', 'sui-result-row-right-section');
        var fight = el('button', 'chat-ref-action');
        fight.title = 'Challenge to a battle';
        fight.setAttribute('aria-label', 'Challenge to a battle');
        fight.appendChild(icon('icon-raid', 'sui-icon-sm'));
        fight.addEventListener('click', function (ev) {
          ev.stopPropagation();
          challenge(p.player_id);
        });
        right.appendChild(fight);
        var btn = el('button', 'chat-ref-action');
        btn.appendChild(icon('icon-phone', 'sui-icon-sm'));
        btn.appendChild(el('span', null, 'Message'));
        btn.addEventListener('click', function (ev) {
          ev.stopPropagation();
          startDm(p.player_id);
        });
        right.appendChild(btn);
        row.appendChild(right);
        row.addEventListener('click', function () { startDm(p.player_id); });
      }
      var membership=p.membership==='ban'?'ban':'join';
      var permitted=permissions(p.user_id,membership);
      if (p.user_id && !p.is_self && permitted.length) {
        var manage=el('button','chat-ref-action',permitted.length>1?'Manage':{kick:'Remove',ban:'Ban',unban:'Unban'}[permitted[0]]); manage.type='button';
        manage.setAttribute('aria-label','Manage membership for ' + (p.name || p.user_id));
        manage.addEventListener('click',function (event) { event.stopPropagation(); beginModeration(p.user_id, membership); });
        var actions=row.querySelector('.sui-result-row-right-section');
        if(!actions) actions=row.appendChild(el('div','sui-result-row-right-section'));
        actions.appendChild(manage);
      }
      return row;
    }

    function loadMembers() {
      if (!S.roomId) return Promise.resolve();
      var room = S.roomId, guild = S.guildId, key = memberScope(), mode = S.memberMode, request = ++memberRead;
      function current() { return request === memberRead && memberContext() === key && S.memberMode === mode; }
      S.membersLoading = true; S.membersError = false;
      authority=null; authorityKey=key; permissionError=false;
      invoke('matrix_room_roles',{guildId:guild,roomId:room}).then(function(snapshot){
        if(current()) authority=window.ChatRoomAuthority(snapshot,memberActor(),room);
      }).catch(function(){if(current()) permissionError=true;}).finally(function(){if(current() && S.view==='members')render();});
      return invoke(mode === 'ban' ? 'matrix_banned_members' : 'matrix_members', { guildId: S.guildId, roomId: room })
        .then(function (res) {
          if (!current()) return;
          if (!res || !Array.isArray(res.members)) throw new Error('Member list unavailable');
          S.members = res.members;
          S.membersLoading = false;
          if (S.view === 'members') render();
        })
        .catch(function (e) {
          if (!current()) return;
          S.membersLoading = false;
          S.membersError = true; S.membersErrorKey = key;
          S.members = [];
          if (S.view === 'members') render();
        });
    }

    // ── Browse ────────────────────────────────────────────────────────────────
    // IRC's `/list`: everything public on the homeserver, searched server-side
    // because a busy server only ever hands us a page and filtering locally
    // would filter the wrong set.
    // Browse is for finding somewhere to go, so what you have NOT joined comes
    // first — a row you are already in answers a question you did not ask.
    //
    // Then busiest first. A directory in arrival order put a room with nobody
    // in it at the top, which is the least useful row it could possibly lead
    // with, and buried a 3,100-player channel below it.
    function browseOrder(a, b) {
      var ja = a.joined ? 1 : 0, jb = b.joined ? 1 : 0;
      if (ja !== jb) return ja - jb;
      var ma = Number(a.members) || 0, mb = Number(b.members) || 0;
      if (ma !== mb) return mb - ma;
      return String(a.name || '').localeCompare(String(b.name || ''));
    }
    Chat.browseOrder = browseOrder;

    function renderBrowse() {
      var page = el('div', 'chat-page');
      page.appendChild(pageHeader('Browse Channels', function () { go('channels'); }, null));

      var search = el('div');
      search.id = 'chat-people-search';
      var directory = el('label', 'chat-browse-directory', 'Directory');
      var select = el('select');
      select.id = 'chat-browse-server';
      directory.htmlFor = select.id;
      var combined = el('option', null, 'Home and known guild channels');
      combined.value = ''; select.appendChild(combined);
      var names = new Map();
      browseServers.forEach(function (entry) {
        if (!entry || !entry.server) return;
        var labels = names.get(entry.server) || new Set();
        if (entry.name || entry.tag) labels.add(entry.name || entry.tag);
        names.set(entry.server, labels);
      });
      if (S.browseServer && !names.has(S.browseServer)) names.set(S.browseServer, new Set());
      names.forEach(function (labels, server) {
        var option = el('option', null, labels.size ? Array.from(labels).join(' / ') + ' · ' + server : server);
        option.value = server; select.appendChild(option);
      });
      select.value = S.browseServer;
      select.onchange = function () { S.browseServer = select.value; loadBrowse(); };
      directory.appendChild(select); search.appendChild(directory);
      if (browseServersError) {
        var retryServers = el('button', 'chat-ref-action', 'Retry guild directories');
        retryServers.type = 'button'; retryServers.onclick = loadBrowseServers; search.appendChild(retryServers);
      }
      var label = el('label', 'sui-input-text');
      label.setAttribute('for', 'chat-browse-query');
      var input = el('input');
      input.type = 'text';
      input.id = 'chat-browse-query';
      input.name = 'chat-browse-query';
      input.placeholder = 'Search channels';
      input.setAttribute('aria-label', 'Search channels');
      input.autocomplete = 'off';
      input.value = S.browseQuery || '';
      label.appendChild(input);
      search.appendChild(label);
      page.appendChild(search);

      var scroll = el('div', 'chat-scroll');
      if (browseLimited) scroll.appendChild(noticeBlock('Known public channels', 'This server declined the directory request. Showing matching guild aliases.'));
      if (S.browseLoading && !S.browse.length) {
        scroll.appendChild(noticeBlock('Loading', 'Reading the channel directory.'));
      } else if (!S.browse.length && !browseError) {
        scroll.appendChild(noticeBlock(
          'Nothing found',
          S.browseQuery
            ? 'No channel matches “' + S.browseQuery + '”.'
            : 'No channels were found for this directory.'));
      } else {
        var table = el('div', 'sui-result-table');
        var list = el('div', 'sui-result-rows');
        (browseCursors.size ? S.browse : S.browse.slice().sort(browseOrder))
          .forEach(function (r) { list.appendChild(roomRow(r, true, S.browseServer)); });
        table.appendChild(list);
        scroll.appendChild(table);
      }
      if (browseError) scroll.appendChild(noticeBlock('Directory unavailable', browseError));
      if (browseError || browseNext) {
        var more = el('button', 'chat-ref-action', browseError ? 'Retry' : 'Load more channels');
        more.type = 'button';
        more.disabled = S.browseLoading || !!browseTimer;
        more.onclick = function () { more.disabled = true; loadBrowse(Boolean(browseNext)); };
        scroll.appendChild(more);
      }
      page.appendChild(scroll);

      input.addEventListener('input', function () {
        S.browseQuery = input.value;
        ++browseSerial;
        if (more) more.disabled = true;
        if (browseTimer) clearTimeout(browseTimer);
        var guild = S.guildId, actor = memberActor();
        browseTimer = setTimeout(function () {
          browseTimer = null;
          if (S.view === 'browse' && S.guildId === guild && memberActor() === actor) loadBrowse();
        }, 250);
      });
      return page;
    }

    var browseTimer = null, browseSerial = 0, browseNext = null, browseError = '';
    var browseCursors = new Set();

    S.browseServer ||= '';
    var browseServers = [], browseServersError = false, browseLimited = false;
    var serverRead = 0, browseOwner = '';
    async function loadBrowseServers() {
      var turn = ++serverRead;
      browseServersError = false;
      try {
        var result = await invoke('matrix_servers');
        if (turn !== serverRead) return;
        if (!Array.isArray(result?.servers)) throw Error('Missing guild directory');
        browseServers = result.servers;
      } catch {
        if (turn !== serverRead) return;
        browseServersError = true;
      }
      if (S.view === 'browse') render();
    }

    function openBrowse() {
      var owner = JSON.stringify([S.guildId, memberActor()]);
      if (owner !== browseOwner) {
        browseOwner = owner; S.browseServer = ''; S.browseQuery = '';
      }
      loadBrowseServers();
      return loadBrowse();
    }

    async function loadBrowse(append) {
      clearTimeout(browseTimer); browseTimer = null;
      if (append && (S.browseLoading || !browseNext)) return;
      var serial = ++browseSerial, guild = S.guildId, actor = memberActor(), query = S.browseQuery || null;
      var cursor = append ? browseNext : null, server = S.browseServer;
      function current() {
        return serial === browseSerial && server === S.browseServer && S.guildId === guild && memberActor() === actor && (S.browseQuery || null) === query;
      }
      if (!append) { browseNext = null; browseLimited = false; browseCursors.clear(); S.browse = []; }
      S.browseLoading = true; browseError = '';
      if (S.view === 'browse') render();
      try {
        var args = { guildId: guild, query: query };
        if (server) args.server = server;
        if (cursor) args.since = cursor;
        var page = await invoke('matrix_browse', args);
        if (!current()) return;
        if (page?.guild_id !== guild || (page.server || '') !== server || !Array.isArray(page.rooms))
          throw Error('Channel directory could not be verified.');
        browseLimited = page.directory_available === false;
        if (cursor) browseCursors.add(cursor);
        var known = new Set(S.browse.map(function (r) { return r.room_id; }));
        page.rooms.slice().sort(browseOrder).forEach(function (r) {
          if (r.room_id && !r.superseded && !r.system && !r.sim_match && !known.has(r.room_id)) { S.browse.push(r); known.add(r.room_id); }
        });
        browseNext = typeof page.next_batch === 'string' && !browseCursors.has(page.next_batch) ? page.next_batch : null;
      } catch (e) {
        if (!current()) return;
        browseError = String(e.message || e);
      }
      S.browseLoading = false;
      if (S.view === 'browse') render();
    }

    // ── People ────────────────────────────────────────────────────────────────
    // Every player is addressable without any prior contact: their Matrix id is
    // their player id at their own guild's homeserver, and both halves are
    // public. So this is a directory, not a friends list — there is nothing to
    // request and nothing to accept.
    function personRow(p) {
      var row = el('div', 'sui-result-row chat-room-row');

      var left = el('div', 'sui-result-row-left-section');
      var portrait = el('div', 'sui-result-row-portrait');
      portrait.appendChild(pfpPortrait(p.pfp_attrs));
      left.appendChild(portrait);

      var info = el('div', 'sui-result-row-player-info');
      var block = el('div', 'sui-text-label-block');
      if (p.tag) block.appendChild(el('span', 'chat-msg-tag', '[' + p.tag + '] '));
      block.appendChild(el('span', null, p.username || 'Name Redacted'));
      block.appendChild(el('br'));
      block.appendChild(el('span', 'sui-text-hint', 'PID #' + p.player_id));
      info.appendChild(block);
      left.appendChild(info);
      row.appendChild(left);

      var right = el('div', 'sui-result-row-right-section');
      var btn = el('button', 'sui-screen-btn sui-mod-secondary', 'Message');
      right.appendChild(btn);
      /* A group is picked one person at a time from the same list. The
       * button reads what it will do — Add, or Added — because a checkbox on
       * a row that also opens a DM is two meanings on one click. */
      var picked = groupPick().indexOf(p.player_id) >= 0;
      var add = el('button', 'sui-screen-btn ' + (picked ? 'sui-mod-primary' : 'sui-mod-secondary'), picked ? 'Added' : 'Add');
      add.addEventListener('click', function (ev) { ev.stopPropagation(); togglePick(p.player_id, p.username); render(); });
      right.appendChild(add);
      row.appendChild(right);

      var open = function () { startDm(p.player_id); };
      row.addEventListener('click', open);
      btn.addEventListener('click', function (ev) { ev.stopPropagation(); open(); });
      return row;
    }

    // ── Groups ────────────────────────────────────────────────────────────
    // Any set of players, on any homeserver, in one private room — the thing
    // a treaty, a trade or a raid plan needs and a DM cannot hold.
    function groupPick() { return S.groupPick || (S.groupPick = []); }
    function togglePick(playerId, name) {
      var list = groupPick(), i = list.indexOf(playerId);
      if (i >= 0) list.splice(i, 1); else list.push(playerId);
      // The strip names people, not ids: the name is known at the moment of
      // the click and may be gone from the list by the time the strip draws.
      S.groupNames = S.groupNames || {};
      if (name) S.groupNames[playerId] = name;
    }
    function pickName(id) { return (S.groupNames && S.groupNames[id]) || id; }
    function groupStrip() {
      var list = groupPick();
      if (!list.length) return null;
      var strip = el('div', 'chat-topic');
      strip.appendChild(el('span', null, 'Group with ' + list.map(pickName).join(', ') + ' '));
      var label = el('label', 'sui-input-text');
      label.setAttribute('for', 'chat-group-name');
      var name = el('input');
      name.type = 'text'; name.id = 'chat-group-name'; name.name = 'chat-group-name';
      name.placeholder = 'Name it (optional)'; name.autocomplete = 'off';
      name.value = S.groupName || '';
      name.addEventListener('input', function () { S.groupName = name.value; });
      label.appendChild(name);
      strip.appendChild(label);
      var make = el('button', 'sui-screen-btn sui-mod-primary', 'Create group');
      make.addEventListener('click', function () { createGroup(); });
      strip.appendChild(make);
      var clear = el('button', 'sui-screen-btn sui-mod-secondary', 'Clear');
      clear.addEventListener('click', function () { S.groupPick = []; S.groupName = ''; render(); });
      strip.appendChild(clear);
      return strip;
    }
    function createGroup() {
      var ids = groupPick().slice();
      if (!ids.length) return Promise.resolve();
      /* A group always gets a name. Left blank it is named by its people —
       * "JPEG, Phoniffer" — because a room without one is shown by whatever
       * the server can guess, and for a fresh group that is nothing. */
      var name = (S.groupName || '').trim() || ids.map(pickName).join(', ');
      return invoke('matrix_group', { guildId: S.guildId, playerIds: ids, name: name })
        .then(function (res) {
          S.groupPick = []; S.groupName = '';
          return refreshRooms().then(function () { if (res && res.room_id) return openRoom(res.room_id); });
        })
        .catch(function (e) { showError(String(e)); });
    }
    Chat.createGroup = createGroup;

    function renderPeople() {
      var page = el('div', 'chat-page');
      page.appendChild(pageHeader('New Message', function () { go('channels'); }, null));

      var search = el('div');
      search.id = 'chat-people-search';
      var label = el('label', 'sui-input-text');
      label.setAttribute('for', 'chat-people-query');
      var input = el('input');
      input.type = 'text';
      input.id = 'chat-people-query';
      input.name = 'chat-people-query';
      input.placeholder = 'Name or player id';
      input.autocomplete = 'off';
      input.value = S.peopleQuery || '';
      label.appendChild(input);
      search.appendChild(label);
      page.appendChild(search);
      var strip = groupStrip();
      if (strip) page.appendChild(strip);

      var scroll = el('div', 'chat-scroll');
      if (S.peopleLoading) {
        scroll.appendChild(noticeBlock('Loading', 'Reading the galaxy directory.'));
      } else if (!S.people.length) {
        scroll.appendChild(noticeBlock(
          'Nobody found',
          S.peopleQuery
            ? 'No player matches “' + S.peopleQuery + '”.'
            : 'The directory is empty.'));
      } else {
        var table = el('div', 'sui-result-table');
        var list = el('div', 'sui-result-rows');
        S.people.forEach(function (p) { list.appendChild(personRow(p)); });
        table.appendChild(list);
        scroll.appendChild(table);
      }
      page.appendChild(scroll);

      // Debounced so typing does not fire a lookup per keystroke.
      input.addEventListener('input', function () {
        S.peopleQuery = input.value;
        if (peopleTimer) clearTimeout(peopleTimer);
        peopleTimer = setTimeout(loadPeople, 200);
      });
      return page;
    }

    var peopleTimer = null;

    function loadPeople() {
      peopleTimer = null;
      S.peopleLoading = true;
      return invoke('matrix_people', { guildId: S.guildId, query: S.peopleQuery || null })
        .then(function (res) {
          S.people = (res && res.people) || [];
          S.peopleLoading = false;
          // render() carries the draft and the caret across for us.
          if (S.view === 'people') render();
        })
        .catch(function (e) {
          S.peopleLoading = false;
          S.people = [];
          showError(String(e));
        });
    }

    function startDm(playerId, body) {
      return invoke('matrix_dm', { guildId: S.guildId, playerId: playerId })
        .then(function (res) {
          return refreshRooms().then(function () {
            if (!res || !res.room_id) return;
            var opened = openRoom(res.room_id);
            // `/msg bob hello` opens the conversation AND says hello, which is
            // what /msg has meant since IRC.
            if (!body) return opened;
            return opened.then(function () { sendMessage(body); });
          });
        })
        // A DM that cannot be addressed is a normal outcome (their guild runs no
        // comms server), so it belongs in the timeline, not on an error page.
        .catch(failed);
    }
    Chat.startDm = startDm;

    // The simulator, opened addressed to this player — the same door their
    // card's "Challenge to a battle" opens.
    function challenge(playerId) {
      return invoke('sim_address_open', { playerId: playerId }).catch(failed);
    }

    // An action that did not happen is said where you are: in the timeline
    // inside a room, on the error page anywhere else.
    function failed(e) {
      if (S.view === 'room') say(String(e), true); else showError(String(e));
    }

    return {
      renderMembers: renderMembers, memberRow: memberRow, loadMembers: loadMembers,
      browseOrder: browseOrder, renderBrowse: renderBrowse, loadBrowse: loadBrowse, openBrowse: openBrowse,
      personRow: personRow, renderPeople: renderPeople, loadPeople: loadPeople, startDm: startDm, createGroup: createGroup,
      challenge: challenge,
    };
  };
})();
