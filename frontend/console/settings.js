(function(){
 'use strict';
 // Rule edits belong to this Console window. Sound configuration opens in the same history.
 const drafts=new Map(),saving=new Set();
 const valueOf=(row,key)=>key==='sound'?row.cue:key==='mute'?row.mute_until_ms:row.dests[key]?.on;
 window.ConsoleSettings=({host,services,node,button,current})=>{
  host.replaceChildren();const header=node('header',null,'workspace-header'),intro=node('div');intro.append(node('h1','Settings'),node('p','Notifications','muted'));const sound=node('a','Sound mixer');sound.href='#lab/sound';header.append(intro,sound);host.append(header);
  const navigation=node('div',null,'energy-navigation');for(const [label,href] of [['Window layouts','#settings/layouts'],['Interface','#settings/interface'],['Event routing','#settings'],['Desktop alerts','#settings/desktop-alerts'],['Engine','#settings/engine'],['Price book','#settings/prices'],['Automation','#settings/automation'],['Access','#settings/access']]){const link=node('a',label);link.href=href;if(location.hash===href||(!location.hash&&href==='#settings'))link.setAttribute('aria-current','page');navigation.append(link);}host.append(navigation);
  if(location.hash==='#settings/layouts'){intro.querySelector('p').textContent='Window layouts';sound.remove();window.ConsoleWindowLayouts({host,services,node,button,current});return;}
  if(location.hash==='#settings/interface'){intro.querySelector('p').textContent='Interface';sound.remove();if(window.ConsoleInterfaceSettings)window.ConsoleInterfaceSettings({host,node});else host.append(node('p','Interface effects are unavailable. Controls remain usable.'));return;}
  if(location.hash==='#settings/access'){intro.querySelector('p').textContent='Access';sound.remove();window.ConsoleAccessSettings({host,services,node,button,current});return;}
  if(location.hash==='#settings/automation'){intro.querySelector('p').textContent='Automation';sound.textContent='Open Order activity';sound.href='#lab/operations';window.ConsoleAutomationSettings({host,services,node,button,current});return;}
  if(location.hash==='#settings/desktop-alerts'){intro.querySelector('p').textContent='Desktop alerts';window.ConsoleDesktopAlerts({host,services,node,button,current});return;}
  if(location.hash==='#settings/prices'){intro.querySelector('p').textContent='Price book';sound.textContent='Open Energy market';sound.href='#energy/market';window.ConsolePriceSettings({host,services,node,button,current});return;}
  if(location.hash==='#settings/engine'){intro.querySelector('p').textContent='Hashing engine';sound.textContent='Open Cluster';sound.href='#cluster';window.ConsoleEngineSettings({host,services,node,button,current});return;}
  const controls=node('div',null,'actions'),search=node('input'),group=node('select'),refresh=button('Refresh',load);search.type='search';search.placeholder='Find an event';search.setAttribute('aria-label','Find notification event');group.setAttribute('aria-label','Notification group');controls.append(search,group,refresh);
  const permission=node('p'),status=node('p'),layout=node('div',null,'settings-layout'),list=node('section'),editor=node('section',null,'settings-editor');status.setAttribute('role','status');layout.append(list,editor);host.append(controls,permission,status,layout);
  const names={os:'Desktop',alert:'Alerts',needs:'Needs you',feed:'Activity feed',hud:'Game HUD'};
  const origin=history.state?.notificationEditor;
  let data=null,selected=origin?.row,serial=0,returning=!!origin;
  search.value=origin?.query||'';
  const active=()=>current()&&host.contains(editor);
  const muted=row=>Number(row.mute_until_ms)>Date.now();
  const cueName=id=>data.cues.find(c=>c.id===id)?.label||id||'No sound';
  function stage(row,key,value){
    const edits=drafts.get(row.row)||{},before=valueOf(row,key);
    if(value===before||key==='mute'&&(value===null||value===0&&!muted(row)))delete edits[key];
    else edits[key]={before,after:value};
    if(Object.keys(edits).length)drafts.set(row.row,edits);else drafts.delete(row.row);
    status.textContent='';draw(key);
  }
  function followSound(event,route,cue,control){
    if(event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
    const row=data?.rows.find(r=>r.row===selected);
    if(!row)return;
    event.preventDefault();
    const scroll=list.querySelector('.table-scroll').scrollTop;
    history.replaceState({...history.state,notificationEditor:{row:row.row,group:group.value,query:search.value,scroll,control}},'',location.href);
    history.pushState({notificationSound:{cue,label:row.label}},'',route);
    window.dispatchEvent(new Event('hashchange'));
  }
  sound.onclick=event=>followSound(event,'#lab/sound',null,'mixer');
  function soundLink(id){
    const link=node('a','Configure '+cueName(id));
    const route='#lab/sound/cue/'+encodeURIComponent(id);link.href=route;link.dataset.setting='configure';
    link.onclick=event=>followSound(event,route,id,'configure');
    return link;
  }
  function draw(focus){
    const scrollTop=returning?origin.scroll:list.querySelector('.table-scroll')?.scrollTop;
    const query=search.value.trim().toLowerCase();
    const rows=data.rows.filter(r=>(!group.value||r.group===group.value)&&[r.label,r.group,cueName(r.cue)].join(' ').toLowerCase().includes(query));
    if(!rows.some(r=>r.row===selected))selected=rows[0]?.row;
    list.replaceChildren();const table=node('table'),head=node('thead'),tr=node('tr'),body=node('tbody');
    for(const name of ['Event','Delivery','Sound']){const th=node('th',name);th.scope='col';tr.append(th);}head.append(tr);table.append(head,body);
    for(const r of rows){
      const tr=node('tr'),name=node('th'),pick=button(r.label,()=>{selected=r.row;draw('title');});
      name.scope='row';pick.className='text-button';pick.setAttribute('aria-pressed',String(selected===r.row));pick.dataset.event=r.row;
      name.append(pick,node('small',r.group+(drafts.has(r.row)?' · Unsaved':'')));
      const pending=drafts.get(r.row)||{};
      const delivery=Object.entries(names).filter(([key])=>pending[key]?.after??r.dests[key]?.on).map(([,label])=>label).join(' · ')||'No destinations';
      const muteText=pending.mute?(pending.mute.after?'Mute for '+pending.mute.after+' min':''):muted(r)?'Muted until '+new Date(r.mute_until_ms).toLocaleTimeString():'';
      tr.append(name,node('td',muteText||delivery),node('td',cueName(pending.sound?pending.sound.after:r.cue)));
      if(selected===r.row)tr.className='selected';body.append(tr);
    }
    const scroll=node('div',null,'table-scroll');scroll.tabIndex=0;scroll.setAttribute('role','region');scroll.setAttribute('aria-label','Notification events');
    scroll.append(table);list.append(scroll);scroll.scrollTop=scrollTop||0;editor.replaceChildren();
    const row=rows.find(r=>r.row===selected);
    if(!row){list.append(node('p','No events match.'));return;}
    const edits=drafts.get(row.row)||{},busy=saving.has(row.row);
    const changed=Object.entries(edits),conflict=changed.some(([key,edit])=>valueOf(row,key)!==edit.before);
    const title=node('h2',row.label);title.tabIndex=-1;title.dataset.setting='title';editor.append(title,node('p',row.group,'muted'));
    const fields=node('fieldset');fields.append(node('legend','Deliver to'));
    for(const [key,label] of Object.entries(names)){
      const cell=row.dests[key];if(!cell?.allowed)continue;
      const wrap=node('label',null,'notification-toggle'),input=node('input');input.type='checkbox';
      input.checked=edits[key]?.after??cell.on;input.disabled=busy||cell.locked;input.dataset.setting=key;
      wrap.append(input,node('span',label+(cell.locked?' · Always on':'')));input.onchange=()=>stage(row,key,input.checked);fields.append(wrap);
    }
    editor.append(fields);
    function choice(label,key,options,value,change){
      const wrap=node('label',label),select=node('select');select.dataset.setting=key;select.disabled=busy;
      for(const [id,text] of options){const opt=node('option',text);opt.value=id;select.append(opt);}
      select.value=value;select.onchange=()=>change(select.value);wrap.append(select);editor.append(wrap);
    }
    const cue=edits.sound?edits.sound.after:row.cue,options=data.cues.map(c=>[c.id,c.label]);
    if(cue&&!options.some(([id])=>cue===id))options.push([cue,cue]);
    choice('Sound cue','sound',[['','No sound'],...options],cue||'',value=>stage(row,'sound',value||null));
    if(cue){
      const other=data.rows.filter(r=>r.row!==row.row&&r.cue===cue).map(r=>r.label);
      editor.append(soundLink(cue));
      if(other.length)editor.append(node('p','Also used by '+other.join(', ')+'.','muted'));
    }
    const until=muted(row)?'Until '+new Date(row.mute_until_ms).toLocaleString():'Off';
    const mutes=[['',until],['15','15 minutes'],['60','1 hour'],['240','4 hours']];
    if(muted(row))mutes.push(['0','Unmute']);
    choice('Mute interruptions','mute',mutes,edits.mute?String(edits.mute.after):'',v=>stage(row,'mute',v===''?null:Number(v)));
    editor.append(node('p','Mute pauses desktop alerts, in-app alerts and sound.','muted'));
    if(row.opens)editor.append(node('p','Opens '+row.opens,'muted'));
    if(changed.length){
      if(conflict)editor.append(node('p','This rule changed elsewhere. Discard your edits or choose the affected settings again.'));
      const actions=node('div',null,'actions rule-save');
      const keep=button('Keep changes',()=>save(row),'primary'),discard=button('Discard',()=>{drafts.delete(row.row);status.textContent='Edits discarded.';draw('title');});
      keep.disabled=saving.size>0||conflict;discard.disabled=busy;actions.append(keep,discard);fields.before(actions);
    }
    if(focus==='mixer')sound.focus();
    else if(focus){
      const target=editor.querySelector('[data-setting="'+focus+'"]')||title;
      target.focus();
    }
  }
  async function save(row){
    const edits=drafts.get(row.row);if(!active()||!edits||saving.size)return;
    saving.add(row.row);++serial;refresh.disabled=true;status.textContent='Saving '+row.label+'…';draw();
    try{
      const next=await services.saveNotificationEdits(row.row,edits);
      drafts.delete(row.row);
      if(active()){data=next;status.textContent=row.label+' saved.';}
    }catch(error){if(active())status.textContent=String(error.message||error);}
    finally{
      saving.delete(row.row);
      if(active()){refresh.disabled=false;draw(selected===row.row?'title':null);}
      else window.dispatchEvent(new Event('notification-rule-settled'));
    }
  }
  async function load(){
    if(saving.size)return;
    const token=++serial;refresh.disabled=true;status.textContent='Reading notification settings…';
    try{
      const [next,desktop]=await Promise.all([services.notificationRoutes(),services.desktopAlerts?.().catch(()=>null)]);
      if(!active()||token!==serial)return;
      if(!Array.isArray(next?.rows)||!Array.isArray(next?.cues))throw Error('Notification settings unavailable.');
      data=next;const was=returning?origin.group:group.value;group.replaceChildren();
      for(const name of ['',...new Set(data.rows.map(r=>r.group))]){const option=node('option',name||'All groups');option.value=name;group.append(option);}
      group.value=was||'';if(group.selectedIndex<0)group.value='';
      permission.textContent=[data.permission===false?'Desktop notifications are blocked by the operating system. In-app delivery is still configurable.':'',desktop?.enabled===false?'The desktop alert master switch is off. Open Desktop alerts to enable it.':''].filter(Boolean).join(' ');
      status.textContent=data.rows.length+' events';
      draw(returning&&data.rows.some(r=>r.row===selected)?(origin.control==='mixer'?'mixer':'configure'):null);returning=false;
    }catch(error){if(active()&&token===serial)status.textContent=String(error.message||error);}
    finally{if(active()&&token===serial)refresh.disabled=false;}
  }
  search.oninput=group.onchange=()=>{if(data)draw();};
  window.addEventListener('notification-rule-settled',load);
  host.consoleCleanup=()=>window.removeEventListener('notification-rule-settled',load);
  load();
 };
})();
