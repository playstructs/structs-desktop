(function(){
 'use strict';
 window.ConsoleCommandMenu=({node,button,commands,resolve,loadCatalog,getContext,getPlayer})=>{
  const dialog=node('dialog',null,'command-menu');dialog.setAttribute('aria-label','Commands');const header=node('header'),title=node('h2','Commands'),close=button('Close',()=>dialog.close());header.append(title,close);const input=node('input'),results=node('div'),status=node('p');input.type='search';input.placeholder='Open workspace, Inspect object, Find player…';input.setAttribute('aria-label','Search commands');results.id='console-command-results';results.setAttribute('role','listbox');input.setAttribute('role','combobox');input.setAttribute('aria-controls',results.id);input.setAttribute('aria-autocomplete','list');status.setAttribute('role','status');dialog.append(header,input,results,status);document.body.append(dialog);let matching=[],selected=0,keyboardChoice=null,previous=null,busy=false,extra=[],recent=[],scope=null,catalogSerial=0,browseAll=false,catalogNote='';const clear=button('Clear recent commands',async()=>{
    const player=scope,turn=catalogSerial;
    if(!player)return;
    const currentPlayer=getPlayer?await getPlayer().catch(()=>null):player;
    if(!dialog.open||turn!==catalogSerial)return;
    if(currentPlayer!==player){status.textContent='Account changed. Reopen Commands.';return;}
    await window.StructsCommandHistory.clear(player);
    if(dialog.open&&turn===catalogSerial){recent=window.StructsCommandHistory.read(player);draw();}
  });header.append(clear);
  let context=null,options=[],afterClose=null,sourceDialog=null;
  const key=c=>c.key||c.label;
  const workspaces=['#armada','#energy','#guild','#comms','#lab','#decks','#cluster','#spectator','#settings'];
  const browse=button('Browse all commands',()=>{
    browseAll=!browseAll;keyboardChoice=null;selected=0;draw();input.focus();results.scrollTop=0;
  });
  dialog.insertBefore(browse,status);
  function draw(){const q=input.value.trim().toLowerCase();const words=q.split(/\s+/);
    const matches=c=>{const text=[c.label,c.description,...(c.keywords||[])].join(' ').toLowerCase();return words.every(word=>text.includes(word));};
    const chartQuery=/^open\s+chart(?:\s+|$)/.test(q);
    const base=resolve?resolve(input.value):commands.filter(matches);
    const found=extra.filter(c=>(!chartQuery||c.label.startsWith('Open chart '))&&matches(c));
    const byKey=new Map();
    for(const command of base){
      // Chart names and aliases belong to the loaded account catalogue.
      if(chartQuery&&loadCatalog&&command.label.startsWith('Open chart '))continue;
      byKey.set(key(command),command);
    }
    const exactChart=q.replace(/^open\s+chart\s+/,'');
    if(chartQuery){
      const priority=c=>c.label.toLowerCase()===q?0:(c.keywords||[]).some(word=>String(word).toLowerCase()===exactChart)?1:2;
      found.sort((a,b)=>priority(a)-priority(b));
    }
    for(const command of found)byKey.set(key(command),command);
    const contextual=(context?.items||[]).filter(c=>!q||!chartQuery&&matches(c));
    for(const command of contextual)byKey.set(key(command),command);
    matching=[...byKey.values()];
    if(q&&contextual.some(c=>c.contextAction)){
      const priority=c=>c.label.toLowerCase()===q?0:c.contextAction?1:2;
      matching.sort((a,b)=>priority(a)-priority(b));
    }
    browse.hidden=true;
    let groups=null;
    if(!q){
      const recentItems=recent.flatMap(label=>{
        const command=matching.find(c=>key(c)===label)||(!label.startsWith('Open chart ')?resolve?.(label)?.find(c=>key(c)===label):null);
        return command?[{...command,recentPlayer:scope,description:'Recent · '+command.description}]:[];
      });
      const roots=workspaces.map(hash=>matching.find(c=>c.hash===hash)).filter(Boolean);
      browse.hidden=!roots.length||matching.every(c=>roots.includes(c));
      browse.textContent=browseAll?'Back to workspaces':'Browse all commands';
      const pinned=browseAll||browse.hidden?recentItems:recentItems.slice(0,4);
      const destinations=browseAll||browse.hidden?matching:roots;
      if(contextual.length){
        const added=new Set();
        const unique=items=>items.filter(c=>{if(added.has(key(c)))return false;added.add(key(c));return true;});
        groups=[[context.title,unique(browseAll?contextual:contextual.slice(0,4))],['Recent',unique(pinned)],[
          browseAll?'All commands':'Workspaces',unique(destinations)
        ]].filter(([,items])=>items.length);
        matching=groups.flatMap(([,items])=>items);
      }else matching=[...pinned,...destinations.filter(c=>!pinned.some(r=>key(r)===key(c)))];
    }
    if(keyboardChoice){
      const index=matching.findIndex(command=>key(command)===keyboardChoice);
      if(index>=0)selected=index;else keyboardChoice=null;
    }
    clear.hidden=!recent.length;selected=Math.min(selected,Math.max(0,matching.length-1));results.replaceChildren();options=[];
    for(const [title,items] of groups||[[null,matching]]){
      let parent=results;
      if(title){
        parent=node('div',null,'command-group');parent.setAttribute('role','group');parent.setAttribute('aria-label',title);
        const heading=node('div',title,'command-group-heading');heading.setAttribute('aria-hidden','true');
        parent.append(heading);results.append(parent);
      }
      for(const command of items){const i=options.length;const option=button('',()=>run(command));option.id='console-command-'+i;option.setAttribute('role','option');option.setAttribute('aria-selected',String(i===selected));option.tabIndex=-1;option.append(node('strong',command.label));if(!command.contextAction||!title)option.append(node('small',command.description));parent.append(option);options.push(option);}}input.setAttribute('aria-expanded','true');if(matching.length)input.setAttribute('aria-activedescendant','console-command-'+selected);else input.removeAttribute('aria-activedescendant');status.textContent=matching.length?matching.length+(matching.length===1?' command':' commands')+catalogNote:(chartQuery&&loadCatalog?(catalogNote?catalogNote.replace(/^ · /,''):'No matching saved charts.'):(window.ConsoleCommandSyntax?.hint(input.value)||'No matching commands.'));}
  async function run(command){
    if(busy)return;
    const turn=catalogSerial,active=()=>dialog.open&&turn===catalogSerial;
    busy=true;
    try{
      const initialPlayer=scope||(!command.contextAction&&getPlayer?getPlayer().catch(()=>null):null);
      if(command.recentPlayer && getPlayer){
        if(await getPlayer()!==command.recentPlayer)throw Error('Account changed. Reopen Commands.');
        if(!active())return;
      }
      const finish=await command.run(active);
      if(!active())return;
      const player=await initialPlayer;
      if(!active())return;
      if(player&&!command.contextAction){
        // A successful navigation may have outlasted an account switch.
        const currentPlayer=getPlayer?await getPlayer().catch(()=>null):player;
        if(currentPlayer===player)await window.StructsCommandHistory.remember(player,key(command));
        if(!active())return;
      }
      afterClose=typeof finish==='function'?finish:null;dialog.close();
    }catch(error){if(active())status.textContent=error.message||String(error);}
    finally{if(turn===catalogSerial)busy=false;}
  }
  function open(){if(dialog.open){input.focus();return;}previous=document.activeElement;sourceDialog=document.querySelector('dialog[open]');context=getContext?.(sourceDialog);afterClose=null;busy=false;input.value='';keyboardChoice=null;selected=0;browseAll=false;extra=[];recent=[];scope=null;catalogNote=loadCatalog?' · reading saved commands…':'';draw();dialog.showModal();input.focus();if(loadCatalog){const turn=++catalogSerial;Promise.resolve().then(loadCatalog).then(data=>{if(!dialog.open||turn!==catalogSerial)return;extra=data.commands||[];scope=data.scope||null;recent=window.StructsCommandHistory.read(scope);catalogNote=data.note?' · '+data.note:'';draw();if(keyboardChoice)options[selected]?.scrollIntoView?.({block:'nearest'});}).catch(()=>{if(dialog.open&&turn===catalogSerial){catalogNote=' · saved commands unavailable';draw();}});}}
  window.addEventListener('storage',event=>{
    if(!dialog.open||!window.StructsCommandHistory.changed(scope,event))return;
    recent=window.StructsCommandHistory.read(scope);
    if(!input.value.trim())draw();
  });
  input.oninput=()=>{keyboardChoice=null;selected=0;browseAll=false;draw();results.scrollTop=0;};input.onkeydown=event=>{
    if(event.isComposing)return;
    if(['ArrowDown','ArrowUp','PageDown','PageUp'].includes(event.key)){
      event.preventDefault();if(!matching.length)return;
      options[selected]?.setAttribute('aria-selected','false');
      const forward=event.key==='ArrowDown'||event.key==='PageDown',step=forward?1:-1;
      if(event.key.startsWith('Page')){
        const start=options[selected].offsetTop;
        while(selected+step>=0&&selected+step<matching.length){
          selected+=step;
          if(Math.abs(options[selected].offsetTop-start)>=results.clientHeight)break;
        }
      }else selected=(selected+step+matching.length)%matching.length;
      keyboardChoice=key(matching[selected]);
      const option=options[selected];option.setAttribute('aria-selected','true');
      input.setAttribute('aria-activedescendant',option.id);option.scrollIntoView?.({block:'nearest'});
    }else if(event.key==='Enter'){
      event.preventDefault();if(matching[selected])run(matching[selected]);
    }
  };
  dialog.addEventListener('close',()=>{if(dialog.open)return;++catalogSerial;input.setAttribute('aria-expanded','false');if(document.querySelector('dialog[open]')===sourceDialog){
    if(previous?.isConnected)previous.focus();
    afterClose?.();
  }afterClose=null;});document.addEventListener('keydown',event=>{if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==='k'){event.preventDefault();open();}});return {open};
 };
})();
