/* Numbered Armada selections use the same per-player record as the Force and War views. */
(function(){
  'use strict';
  const slots=Array.from({length:9},(_,i)=>String(i+1));
  document.addEventListener('keydown',event=>{
    if(event.defaultPrevented||event.repeat||event.isComposing||event.altKey||!(event.metaKey||event.ctrlKey))return;
    const slot=/^Digit([1-9])$/.exec(event.code)?.[1]||(/^[1-9]$/.test(event.key)?event.key:null);
    if(!slot||document.querySelector('dialog[open]')||event.target.closest?.('input:not([type=checkbox]),textarea,select,[contenteditable]:not([contenteditable=false])'))return;
    const control=document.querySelector('#workspace .roster [data-control-groups]');
    if(control?.groupShortcut(slot,event.shiftKey)){
      event.preventDefault();
      if(!event.target.isConnected){
        const id=event.target.dataset?.id;
        const checkbox=id&&[...document.querySelectorAll('.roster tbody input[data-id]')].find(input=>input.dataset.id===id);
        (checkbox||control).focus({preventScroll:true});
      }
    }
  });

  window.ConsoleControlGroups=({host,node,button,inspect,operator,rows,selected,recall})=>{
    if(!/^1-\d{1,9}$/.test(operator||''))return;
    const key='structs.armada.groups.'+operator,route=location.hash;
    const control=button('Control groups',()=>open(),'text-button'),notice=node('span');
    control.clearNotice=()=>{notice.textContent='';};
    control.dataset.controlGroups='';notice.setAttribute('role','status');host.append(control,notice);
    const current=()=>control.isConnected&&location.hash===route;
    const available=new Map(rows.map(r=>[r.player_id,r.name||r.player_id]));
    const shortcut=/Mac/i.test(navigator.platform)?'⌘':'Ctrl+';
    function read(){
      const raw=localStorage.getItem(key);
      if(raw===null)return {v:1,groups:{}};
      const record=JSON.parse(raw);
      if(!record?.groups||typeof record.groups!=='object'||Array.isArray(record.groups)||
        !Object.entries(record.groups).every(([slot,g])=>slots.includes(slot)&&typeof g?.name==='string'&&Array.isArray(g.ids)&&g.ids.every(id=>typeof id==='string')))
        throw Error('Saved control groups could not be read.');
      return record;
    }
    function members(group){
      const ids=[...new Set(group.ids)],present=ids.filter(id=>available.has(id));
      return {present,missing:ids.length-present.length};
    }
    function withSelection(record,number,name){
      const ids=[...selected()].filter(id=>available.has(id));
      if(!ids.length)return null;
      const group={name:name||record.groups[number]?.name||'Group '+number,ids};
      return {...record,groups:{...record.groups,[number]:group}};
    }
    function selectGroup(group){
      const {present,missing}=members(group);
      if(present.length)recall(present);
      notice.textContent=group.name+' · '+present.length.toLocaleString()+' selected'+(missing?' · '+missing.toLocaleString()+' outside this roster':'');
      if(!present.length)notice.textContent=group.name+' has no members in this roster. Current selection kept.';
    }
    function open(){
      if(!current())return;
      inspect('Control groups',(body,visible)=>{
        let record;
        try{record=read();}catch(error){body.append(node('p',error.message));return;}
        const pane=node('section',null,'control-groups'),slot=node('select'),title=node('input'),info=node('p'),status=node('p');
        function field(text,input){const label=node('label',text);label.append(input);return label;}
        status.setAttribute('role','status');title.type='text';
        const slotLabel=field('Control group',slot),nameLabel=field('Group name',title);
        const membersView=node('details'),memberTitle=node('summary','Members'),find=node('input'),list=node('ul'),more=button('Show more members',()=>{limit+=50;drawMembers();});
        find.type='search';find.placeholder='Name or player ID';find.setAttribute('aria-label','Find group members');
        let limit=50;
        function drawMembers(){
          if(!membersView.open)return;
          const query=find.value.trim().toLowerCase(),ids=(record.groups[slot.value]?.ids||[]).filter(id=>(id+' '+(available.get(id)||'')).toLowerCase().includes(query));
          list.replaceChildren();
          for(const id of ids.slice(0,limit)){
            const name=available.get(id);
            list.append(node('li',name?(name===id?id:name+' · '+id):id+' · Outside this roster'));
          }
          if(!ids.length)list.append(node('li','No matching members.'));
          more.hidden=ids.length<=limit;
        }
        find.oninput=()=>{limit=50;drawMembers();};membersView.ontoggle=drawMembers;
        membersView.append(memberTitle,find,list,more);
        const actions=node('div',null,'actions');
        const pick=button('Select group',()=>{
          if(!fresh())return;
          selectGroup(record.groups[slot.value]);body.closest('dialog').close();
        },'primary');
        const save=button('Save selection',()=>change('save'));
        const rename=button('Rename',()=>change('rename'),'text-button');
        const remove=button('Remove group',()=>change('remove'),'text-button');
        const edit=node('details'),editTitle=node('summary','Edit group');
        actions.append(save,rename,remove);edit.append(editTitle,nameLabel,actions);
        function draw(number){
          slot.replaceChildren();
          for(const n of slots){
            const option=node('option',n+' · '+(record.groups[n]?.name||'Empty'));option.value=n;slot.append(option);
          }
          slot.value=number;
          const group=record.groups[number],count=selected().size;
          const {present,missing}=group?members(group):{present:[],missing:0};
          info.textContent=group?present.length.toLocaleString()+' in this roster'+(missing?' · '+missing.toLocaleString()+' outside this roster':''):'Empty group';
          edit.open=!group;editTitle.textContent=group?'Edit group':'Save current selection';
          membersView.hidden=!group;membersView.open=false;find.value='';limit=50;list.replaceChildren();
          title.value=group?.name||'';title.placeholder='Group '+number;
          pick.disabled=!present.length;pick.textContent='Select '+present.length.toLocaleString()+(present.length===1?' member':' members');
          save.disabled=!count;save.textContent=(group?'Replace with ':'Save ')+count.toLocaleString()+' selected';
          rename.hidden=remove.hidden=!group;pick.hidden=!group;
        }
        // Other windows may edit the same account while this inspector is open.
        function fresh(){
          if(!current()||!visible())return false;
          try{
            const latest=read(),number=slot.value,changed=JSON.stringify(latest.groups[number])!==JSON.stringify(record.groups[number]);
            record=latest;
            if(changed){draw(number);status.textContent='This group changed in another window. Review its current members.';return false;}
            return true;
          }catch(error){status.textContent=error.message;return false;}
        }
        function change(action){
          if(!fresh())return;
          const number=slot.value,old=record.groups[number];
          const name=title.value.trim()||old?.name||'Group '+number;
          const groups={...record.groups};
          let updated={...record,groups};
          if(action==='save')updated=withSelection(record,number,name);
          else if(action==='rename'&&old)groups[number]={...old,name};
          else if(action==='remove'&&old)delete groups[number];
          else return;
          if(!updated)return;
          try{localStorage.setItem(key,JSON.stringify(updated));}
          catch(error){status.textContent='Could not save control groups. '+error.message;return;}
          record=updated;draw(number);status.textContent=action==='remove'?'Group removed.':name+' saved.';
        }
        slot.onchange=()=>{draw(slot.value);status.textContent='';};
        pane.append(slotLabel,info,pick,membersView,edit,node('small',shortcut+'1–9 selects a group. Add Shift to save the current selection.'),status);body.append(pane);
        draw(slots.find(n=>record.groups[n])||'1');
      });
    }
    control.groupShortcut=(slot,saving)=>{
      if(!current())return false;
      try{
        const record=read();
        if(saving){
          const updated=withSelection(record,slot);if(!updated)return false;
          localStorage.setItem(key,JSON.stringify(updated));
          const group=updated.groups[slot];
          notice.textContent=group.name+' saved · '+group.ids.length.toLocaleString()+' members';return true;
        }
        const group=record.groups[slot];if(!group)return false;
        selectGroup(group);
      }catch(error){notice.textContent=error.message;}
      return true;
    };
    return control;
  };
})();
