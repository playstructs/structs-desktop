/* Saved Deck content, presented as a focused workspace rather than a card grid. */
(function () {
  'use strict';
  window.ConsoleDecks=function({host,services,node,button,inspect,facts,current}) {
    const exactRoute=()=>location.hash.startsWith('#decks/saved/');
    const savedRoute=()=>/^#decks\/saved\/([A-Za-z0-9_-]{1,40})(?:\/(section|tab)\/([A-Za-z0-9_-]{1,40}))?$/.exec(location.hash);
    let generation=0,selected=savedRoute()?.[1]||'',query='',body,temporary=null;
    function remember(name,kind,id){
      if(location.hash!=='#decks'&&!exactRoute())return;
      let hash=name?'#decks/saved/'+name:'#decks';
      if(name&&kind&&/^[A-Za-z0-9_-]{1,40}$/.test(id))hash+='/'+kind+'/'+id;
      if(hash!==location.hash){
        history.replaceState(history.state,'',hash);
        window.dispatchEvent(new Event('console-deck-location'));
      }
    }
    const positions=new Map();
    const cleanup=()=>{body?.consoleCleanup?.();};host.consoleCleanup=cleanup;
    async function load(){
      const serial=++generation;cleanup();host.replaceChildren(node('h1','Decks'),node('p','Reading saved workspaces…'));
      try {
        const index=await services.decks();if(!current() || serial!==generation)return;
        const header=node('header',null,'workspace-header deck-header'),actions=node('div',null,'actions'),tools=node('div',null,'deck-tools');
        const toggle=button('Deck actions',()=>toggle.setAttribute('aria-expanded',String(toggle.getAttribute('aria-expanded')!=='true')));
        toggle.setAttribute('aria-expanded','false');actions.id='deck-library-actions';toggle.setAttribute('aria-controls',actions.id);
        tools.onkeydown=event=>{
          if(event.key==='Escape'&&toggle.offsetWidth&&toggle.getAttribute('aria-expanded')==='true'){
            toggle.setAttribute('aria-expanded','false');toggle.focus();event.stopPropagation();
          }
        };
        tools.append(toggle,actions);header.append(node('h1','Decks'),tools);
        actions.append(button('Open code',()=>window.ConsoleDeckImport({services,node,button,inspect,facts,onOpen:record=>{temporary=record;load();},onSaved:name=>{temporary=null;selected=name;load();}})),button('Shared codes',()=>window.ConsoleDeckShares({services,node,button,inspect,facts})),button('New deck',()=>window.ConsoleNewDeck({services,node,button,inspect,onSaved:name=>{temporary=null;selected=name;load();}})),button('Refresh',load));host.replaceChildren(header);
        if(!window.__BOARD_WEB__){
          const status=node('span');status.setAttribute('role','status');
          const layouts=button('Window layouts',async()=>{
            if(layouts.disabled)return;
            layouts.disabled=true;status.textContent='';
            try{await services.openWorkspaceWindow('settings/layouts');}
            catch(error){if(current()&&status.isConnected)status.textContent=String(error.message||error);}
            finally{layouts.disabled=false;}
          });
          actions.append(layouts,status);
        }
        const layout=node('div',null,'deck-workspace'),outline=node('aside'),workspace=node('section');layout.append(outline,workspace);host.append(layout);
        const find=node('input');find.type='search';find.placeholder='Find a deck';find.setAttribute('aria-label','Find a deck');find.value=query;outline.append(find);
        const list=node('div',null,'deck-list'),entries=new Map(),reads=new Map();
        const empty=node('p','No matching decks.');outline.append(list,empty);
        const readDeck=name=>{
          if(!reads.has(name))reads.set(name,services.deck(name).finally(()=>reads.delete(name)));
          return reads.get(name);
        };
        function drawList(){
          let visible=0;
          for(const [name,b] of entries){
            b.hidden=!b.textContent.toLowerCase().includes(query.toLowerCase())&&!name.toLowerCase().includes(query.toLowerCase());
            b.setAttribute('aria-pressed',String(name===selected));if(!b.hidden)visible++;
          }
          empty.hidden=visible>0;
        }
        for(const name of index.names){
          const b=button(Object.hasOwn(index.titles||{},name)&&index.titles[name]||name,()=>{temporary=null;open(name,null,true);});entries.set(name,b);list.append(b);
        }
        const pendingTitles=(index.titles?[]:index.names).values();
        async function readTitles(){
          for(const name of pendingTitles){
            if(!current()||serial!==generation)return;
            try{
              const deck=await readDeck(name);
              if(current()&&serial===generation){entries.get(name).textContent=deck.title||name;drawList();}
            }catch{/* Keep the saved name available so the player can reopen it. */}
          }
        }
        find.oninput=()=>{query=find.value;drawList();};drawList();
        let opening=0;
        async function open(name,shared,chosen=false){
          const request=++opening;selected=shared?'':name;
          const route=savedRoute();
          const target=!chosen&&!shared&&route?.[1]===name?route:null;
          if(exactRoute()||chosen)remember(shared?null:name,target?.[2],target?.[3]);
          cleanup();drawList();workspace.replaceChildren(node('p','Reading deck…'));
          const active=()=>current() && serial===generation && request===opening;
          try {const deck=shared?{...shared,seat:shared.seat?.kind==='owner'?{...shared.seat,code:shared.code}:null}:await readDeck(name);if(!active())return;
            const deckHeading=node('header',null,'deck-heading'),deckActions=node('div',null,'actions');deckHeading.append(node('h2',deck.title || name),deckActions);workspace.replaceChildren(deckHeading);
            if(shared)workspace.append(node('p','Opened once · Not saved to your decks','muted'),button('Add to my decks',()=>window.ConsoleDeckImport({services,node,button,inspect,facts,onSaved:name=>{temporary=null;selected=name;load();},initialCode:shared.code})));
            if(!shared&&!deck.seat)deckActions.append(button('Share deck',()=>window.ConsoleDeckShare({name,services,node,button,inspect,facts})),button('Edit deck',()=>window.ConsoleDeckEditor({name,original:deck,services,node,button,inspect,onSaved:()=>load()})));
            let ownerView;
            if(deck.seat){workspace.append(node('p','Shared seat · '+(deck.seat.name || deck.seat.owner || 'Owner unavailable')));ownerView=window.ConsoleDeckSeat?.({host:workspace,seat:deck.seat,services,node,button,inspect,facts,current:active});}
            const tabs=node('div',null,'deck-tabs'),sections=node('div',null,'deck-sections');body=node('div',null,'deck-content');tabs.hidden=(deck.tabs?.length||0)<2;workspace.append(tabs,sections,body);
            const positionKey=shared?'once:'+shared.code:'saved:'+name;
            const position=positions.get(positionKey)||{tab:null,cards:new Map()};
            positions.set(positionKey,position);
            tabs.setAttribute('role','group');tabs.setAttribute('aria-label','Deck tabs');
            sections.setAttribute('role','group');sections.setAttribute('aria-label','Deck sections');
            let sectionGeneration=0;
            const labels={banks:'Guild banks',tasks:'Proof tasks',results:'Transaction results',build:'Planet construction',halt:'Power margins',armada:'Armada',vetoes:'Protected and priority targets',grudges:'Rivals',crewpay:'Cluster bounties',pow:'Proof queue',solve:'Solve performance',next:'Needs you',posture:'War orders',incidents:'Defence incidents',targets:'Raid targets',raids:'Raid observations',substation:'Substation controls',substations:'Substations',provider:'Provider controls',log:'Planet activity',planet:'Planet view',map:'Planet or fleet view',fleet:'Fleet movement',guildmember:'Manage guild members',guildadmin:'Guild administrators',guildset:'Guild settings',gt:'Guild token',guild:'Guild workspace',rank:'Buy guild rank',player:'Player overview',deliver:'Send Alpha or tokens',record:'Service record',tally:'Hull tally',wallet:'Player wallet',crew:'Cluster',health:'Network health',sounds:'Sound',providers:'Energy providers',energy:'Energy',market:'Market',book:'Agreements',members:'Guild members',guildinbox:'Membership',replication:'Replication',page:'Controls',queue:'Transactions'};
            async function show(card,track=false){
              if(track&&!shared)remember(name,'section',card.id);
              position.cards.set(position.tab,card.id);cleanup();const view=++sectionGeneration;body.replaceChildren();sections.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.id===card.id)));
              const scoped=()=>active() && view===sectionGeneration;
              const p=card.params || {},keys=Object.keys(p),plain=!keys.length;
              const common={host:body,services,node,button,inspect,facts,current:scoped};
              if(card.type==='chart'&&(!deck.seat||window.ConsoleChartDefinition?.isExplicit(p)))return window.ConsoleDeckChart({...common,card,shared:!!deck.seat});
              const objectTargets=String(card.type==='inspector'?p.id||'':p.ids||'').trim().split(/[\s,]+/).filter(Boolean);
              const namedObjects=objectTargets.length>0&&objectTargets.every(id=>/^(?:0|1|2|3|4|5|6|9|10|11)-\d{1,9}$/.test(id));
              if((!deck.seat||namedObjects) && ((card.type==='inspector'&&keys.every(k=>k==='id'))||(card.type==='watchlist'&&keys.every(k=>k==='ids'))))return window.ConsoleDeckObjects({...common,card});
              const playerId=deck.seat && (p.id===undefined||p.id===''||p.id==='primary')?deck.seat.owner:p.id;
              const namedPlayer=typeof playerId==='string'&&/^1-\d{1,9}$/.test(playerId);
              if((!deck.seat||namedPlayer) && ['record','tally'].includes(card.type) && keys.every(k=>k==='id'||k===(card.type==='record'?'family':'columns')))return window.ConsoleServiceRecord({...common,player:playerId,family:card.type==='record'?p.family||'':'',columns:card.type==='tally'?p.columns||'':'',mode:card.type==='tally'?'tally':'record'});
              if(!deck.seat && card.type==='crewpay' && keys.every(k=>k==='room') && typeof (p.room??'')==='string')return window.ConsoleDeckBounties({...common,card});
              if(!deck.seat && card.type==='tasks' && keys.every(k=>k==='type'||k==='status') && ['','MINE','REFINE','BUILD','RAID'].includes(p.type??'') && ['','running','waiting','completed'].includes(p.status??''))return window.ConsoleDeckProofs({...common,card});
              if(!deck.seat && card.type==='results' && keys.every(k=>k==='outcome'||k==='signer') && ['','success','failed','skipped'].includes(p.outcome??'') && (!p.signer||/^1-\d{1,9}$/.test(p.signer)))return window.ConsoleLabOperations({...common,resultsCard:card,routeHash:'#lab/operations'});
              if(!deck.seat && plain && ['pow','solve'].includes(card.type))return window.ConsoleDeckProofs({...common,card});
              if(!deck.seat && plain && card.type==='halt')return window.ConsolePowerMargins({...common,card});
              if(!deck.seat && plain && card.type==='next')return window.ConsoleDeckAttention({...common,card});
              if(!deck.seat && card.type==='armada' && keys.every(k=>k==='role'||k==='sort'))return window.ConsoleDeckArmada({...common,card});
              if(!deck.seat && plain && card.type==='vetoes')return window.ConsoleProtectedLists({...common,title:card.title||undefined});
              if(!deck.seat && plain && card.type==='grudges')return window.ConsoleDeckRivals({...common,card});
              if(!deck.seat && plain && ['posture','incidents'].includes(card.type))return window.ConsoleDeckCombat({...common,card});
              if(!deck.seat && card.type==='targets' && keys.every(k=>k==='sort') && ['','score','ore','shield','raid_minutes'].includes(p.sort??''))return window.ConsoleDeckTargets({...common,card});
              if(!deck.seat && card.type==='raids' && keys.every(k=>k==='scope') && ['','live','ours','incoming','outgoing'].includes(p.scope??'')){
                return window.ConsoleSpectator({...common,routeHash:'',deckSection:{title:card.title||'Raid observations',scope:p.scope||'all'}});
              }
              if(['planet','map','log'].includes(card.type) && keys.every(k=>k==='id')){
                const id=p.id,valid=(card.type!=='map'?/^2-\d{1,9}$/:/^(2|9)-\d{1,9}$/).test(id||'');body.append(node('h3',card.title||(card.type==='log'?'Planet activity':card.type==='planet'?'Planet view':'Planet or fleet view')));
                if(!valid){body.append(node('p','Set an exact '+(card.type!=='map'?'planet':'planet or fleet')+' ID for this view.'));return;}
                const kind=id.startsWith('2-')?'planet':'fleet',route='#spectator/'+kind+'/'+id;body.append(node('p',id),button(card.type==='log'?'Open planet activity':'Open '+kind+' view',()=>{if(scoped())window.ConsoleSpectator({...common,routeHash:route,detailOnly:true,activityFirst:card.type==='log'});}));const link=node('a','Open in Spectator');link.href=route;body.append(link);return;
              }
              if(!deck.seat && ((card.type==='substation'&&keys.every(k=>k==='id'))||(card.type==='substations'&&plain))){
                const station=p.id||undefined;body.append(node('h3',card.title||'Substation controls'));if(station&&!/^4-\d{1,9}$/.test(station)){body.append(node('p','Set an exact substation ID for this section.'));return;}
                body.append(node('p',station||'Choose a substation to review its power sharing and per-player cap.'));const status=node('p');status.setAttribute('role','status');const open=button('Open substation controls',async()=>{if(!scoped()||open.disabled)return;open.disabled=true;try{const account=await services.accountContext();if(!scoped())return;if(!/^1-\d{1,9}$/.test(account?.player_id||''))throw Error('Account unavailable.');status.textContent='';window.ConsoleSubstations({...common,player:account.player_id,selectedStation:station});}catch(error){if(scoped())status.textContent='Substations unavailable. '+String(error.message||error);}finally{if(scoped())open.disabled=false;}});body.append(open,status);return;
              }
              if(!deck.seat && card.type==='provider' && keys.every(k=>k==='id')){
                const provider=p.id||undefined;body.append(node('h3',card.title||'Provider controls'));if(provider&&!/^10-\d{1,9}$/.test(provider)){body.append(node('p','Set an exact provider ID for this section.'));return;}
                body.append(node('p',provider||'Choose from your providers and guild providers.'));const status=node('p');status.setAttribute('role','status');const open=button('Open provider controls',async()=>{if(!scoped()||open.disabled)return;open.disabled=true;try{const account=await services.accountContext();if(!scoped())return;if(!/^1-\d{1,9}$/.test(account?.player_id||''))throw Error('Account unavailable.');status.textContent='';window.ConsoleEnergyProviders({...common,player:account.player_id,selectedProvider:provider});}catch(error){if(scoped())status.textContent='Providers unavailable. '+String(error.message||error);}finally{if(scoped())open.disabled=false;}});body.append(open,status);return;
              }
              if(card.type==='build' && keys.every(k=>k==='id') && (!deck.seat||/^2-\d{1,9}$/.test(p.id||''))){
                return window.ConsolePlanetConstruction({...common,planet:p.id,readOnly:!!deck.seat,title:card.title});
              }
              if(card.type==='fleet' && keys.every(k=>k==='id')){
                return window.ConsoleSavedFleet({...common,card,seat:deck.seat});
              }
              if(!deck.seat && card.type==='deliver' && keys.every(k=>['to','name'].includes(k))){
                body.append(node('h3',card.title||'Send Alpha or tokens'));const recipient=p.to||undefined;
                if(recipient!==undefined&&!/^1-\d{1,9}$/.test(recipient)){body.append(node('p','This saved recipient is not a supported player ID.'),node('code',String(recipient)));return;}
                body.append(node('p',recipient?'To '+(p.name?p.name+' · ':'')+recipient:'Choose a recipient, source and asset in Transfers.'));
                const status=node('p');status.setAttribute('role','status');const open=button('Open transfer review',async()=>{if(!scoped()||open.disabled)return;open.disabled=true;status.textContent='Reading account…';try{const account=await services.accountContext();if(!scoped())return;if(!account?.player_id)throw Error('Account unavailable.');status.textContent='';window.ConsoleTransfers({...common,operator:account.player_id,recipientId:recipient});}catch(error){if(scoped())status.textContent='Transfers unavailable. '+String(error.message||error);}finally{if(scoped())open.disabled=false;}});body.append(open,status);return;
              }
              if(!deck.seat && ['rank','guildset','guildadmin'].includes(card.type) && keys.every(k=>k==='id')){
                const guildId=typeof p.id==='string'?p.id.trim():p.id,settings=card.type==='guildset',administrators=card.type==='guildadmin';
                const title=administrators?'Guild administrators':settings?'Guild settings':'Buy guild rank';
                body.append(node('h3',card.title||title));
                if(guildId!==undefined&&guildId!==''&&!/^0-\d{1,9}$/.test(guildId)){body.append(node('p','This saved guild ID is not supported.'));return;}
                body.append(node('p',guildId?'Guild '+guildId:administrators?'Your current guild. Review direct grants and administrator access.':settings?'Your current guild. Review policy and token settings before submitting changes.':'Your current guild. Choose a target rank and review its price before purchasing.'));
                const status=node('p');status.setAttribute('role','status');const open=button(administrators?'Open administrators':settings?'Open guild settings':'Open rank purchase',async()=>{if(!scoped()||open.disabled)return;open.disabled=true;status.textContent='Reading guild…';try{const guild=await services.guildOverview(guildId||null);if(!scoped())return;if(!/^0-\d{1,9}$/.test(guild?.guild_id)||!guild.me?.player_id||(guildId&&guild.guild_id!==guildId))throw Error('Guild or account did not match.');status.replaceChildren();if(administrators){const workspace=node('a','Open guild workspace');workspace.href='#guild/'+guild.guild_id;status.append(workspace);}window[administrators?'ConsoleGuildAdministrators':settings?'ConsoleGuildSettings':'ConsoleGuildRank']({...common,guild});}catch(error){if(scoped())status.textContent=(title+' unavailable. ')+String(error.message||error);}finally{if(scoped())open.disabled=false;}});body.append(open,status);return;
              }
              if((!deck.seat||namedPlayer) && card.type==='player' && keys.every(k=>k==='id'))return window.ConsolePlayerOverview({...common,player:playerId,shared:!!deck.seat});
              const workspaceComponent={crew:'ConsoleCluster',health:'ConsoleLabNetwork',sounds:'ConsoleLabSound'}[card.type];
              if(!deck.seat && plain && workspaceComponent){const sectionNode=(tag,text,cls)=>node(/^h[1-4]$/.test(tag)?'h'+(Number(tag.slice(1))+2):tag,text,cls);return window[workspaceComponent]({...common,node:sectionNode});}
              if(card.type==='banks' && keys.every(key=>key==='sort') && ['','ratio','collateral','supply'].includes(p.sort??'')){
                return window.ConsoleGuildBanks({...common,card});
              }
              if(!deck.seat && card.type==='wallet' && keys.every(k=>k==='id'))return window.ConsoleDeckWallet({...common,card});
              if(deck.seat && ownerView && card.type==='page' && keys.length===1 && p.page==='config:loops'){
                ownerView.showOrders(body);return;
              }
              if(deck.seat && ownerView && plain && card.type==='energy'){
                const panel=node('section');body.append(panel);ownerView.showPower(panel);return;
              }
              if(!deck.seat && plain && card.type==='energy')return window.ConsoleEnergy({...common,embedded:true});
              if(!deck.seat && plain && card.type==='queue')return window.ConsoleLabOperations(common);
              if(!deck.seat && ['guild','members','guildmember','gt'].includes(card.type) && keys.every(k=>k==='id')){
                const id=p.id;
                if((['guild','gt'].includes(card.type)&&!id)||(id!==undefined&&id!==''&&!/^0-\d{1,9}$/.test(id))){body.append(node('p','Set an exact guild ID for this section.'));return;}
                const sectionNode=(tag,text,cls)=>node(/^h[1-4]$/.test(tag)?'h'+(Number(tag.slice(1))+2):tag,text,cls);
                return window.ConsoleGuild({...common,node:sectionNode,embedded:true,routeHash:id?'#guild/'+id+(card.type==='gt'?'/treasury':''):'#guild'});
              }
              if(!deck.seat && plain && card.type==='guildinbox')return window.ConsoleGuildInbox(common);
              if((card.type==='market'&&keys.every(k=>k==='policy')&&['','open','guild'].includes(p.policy??''))||(card.type==='book'&&keys.every(k=>k==='id'))){
                const book=card.type==='book';
                const saved=p.id??'primary';
                const relative=saved===''||saved==='primary';
                if(!relative&&!/^1-\d{1,9}$/.test(saved)){body.append(node('p','Set an exact player ID or primary for these agreements.'));return;}
                body.append(node('p','Reading agreements…'));
                try{
                  const account=deck.seat?null:await services.accountContext().catch(()=>null);
                  if(!scoped())return;
                  const subject=relative?(deck.seat?deck.seat.owner:account?.player_id):saved;
                  const portfolioPlayer=/^1-\d{1,9}$/.test(subject||'')?subject:null;
                  if(book&&!portfolioPlayer)throw Error('Agreement owner unavailable.');
                  const actor=!deck.seat&&account?.player_id===subject?subject:null;
                  return window.ConsoleEnergyMarket({...common,player:actor,portfolioPlayer,book,initialPolicy:{open:'openMarket',guild:'nonOpen'}[p.policy]||'all'});
                }catch(e){if(scoped())body.replaceChildren(node('p',String(e.message||e)));}return;
              }
              if(!deck.seat && card.type==='page' && keys.length===1){
                if(p.page==='config:profiles')return window.ConsoleDeckBehaviours(common);
                if(p.page==='config:appearance'){
                  const open=node('a','Open Replicant appearance');open.href='#armada/appearance';
                  body.append(node('h3',card.title||'Replicant appearance'),open);return;
                }
              }
              const control=!deck.seat && plain && card.type==='providers'?'ConsoleEnergyProviders':!deck.seat && plain && card.type==='replication'?'ConsoleReplication':!deck.seat && card.type==='page' && keys.length===1 && p.page==='config:loops'?'ConsoleOrders':null;
              if(control){body.append(node('h3',control==='ConsoleOrders'?'Orders':control==='ConsoleEnergyProviders'?'Energy providers':'Replication'),node('p','Review current controls and recorded activity.'));
                const status=node('p'),open=button('Open controls',async()=>{open.disabled=true;try {const data=await services.armada(true);if(!scoped())return;if(!data.primary?.player_id)throw Error('Account unavailable.');window[control]({...common,operator:data.primary.player_id,player:data.primary.player_id});}catch(e){if(scoped())status.textContent=String(e.message || e);}finally{if(scoped())open.disabled=false;}});body.append(open,status);return;
              }
              body.append(node('h3',card.title || labels[card.type] || card.type));
              body.append(node('p',deck.seat?'This section uses the shared owner’s data. Its new seat-aware view is not available yet.':'This saved section’s new workspace view is not available yet.'));
              const details=node('details');details.append(node('summary','Saved section settings'));const raw=node('pre');raw.textContent=JSON.stringify({type:card.type,params:p},null,2);details.append(raw);body.append(details);
            }
            function tab(key,track=false){position.tab=key;cleanup();++sectionGeneration;sections.replaceChildren();body.replaceChildren();tabs.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.key===key)));
              const first=deck.tabs?.[0]?.key;const cards=deck.cards.filter(c=>key===null || (c.tab || first)===key);
              sections.hidden=cards.length<2;cards.forEach(card=>{const pageNames={'config:profiles':'Behaviours','config:appearance':'Replicant appearance','config:loops':'Orders'};const b=button(card.title || (card.type==='page'&&pageNames[card.params?.page]) || labels[card.type] || card.type,()=>show(card,true));b.dataset.id=card.id;sections.append(b);});
              if(cards.length)show(cards.find(c=>c.id===position.cards.get(key))||cards[0],track);
              else{
                if(track&&!shared)remember(name,'tab',key);
                body.append(node('p','No sections in this tab.'));
              }
            }
            for(const t of deck.tabs || []){const b=button(t.label || t.key,()=>tab(t.key,true));b.dataset.key=t.key;tabs.append(b);}
            let initialTab=deck.tabs?.some(t=>t.key===position.tab)?position.tab:deck.tabs?.[0]?.key??null;
            if(target?.[2]){
              const matches=target[2]==='section'?deck.cards.filter(c=>c.id===target[3]):(deck.tabs||[]).filter(t=>t.key===target[3]);
              if(matches.length!==1){
                body.append(node('p','This saved '+target[2]+' is unavailable in '+(deck.title||name)+'.'),
                  button('Browse deck',()=>{remember(name);tab(initialTab);}));
                return;
              }
              if(target[2]==='tab')initialTab=target[3];
              else{
                initialTab=deck.tabs?.length?(matches[0].tab||deck.tabs[0].key):null;
                position.cards.set(initialTab,target[3]);
              }
            }
            tab(initialTab,chosen);
          }catch(e){if(active())workspace.replaceChildren(node('p','Deck unavailable. '+String(e.message || e)));}
        }
        for(let i=0;i<Math.min(4,index.names.length);i++)readTitles();
        if(temporary){const shared=await services.importDeck(temporary.code);if(!current()||serial!==generation)return;temporary=shared;open(null,shared);}else if(exactRoute()&&!index.names.includes(selected)){workspace.append(node('p','Saved deck unavailable. Choose another deck from the library.'));}else if(index.names.length)open(index.names.includes(selected)?selected:index.names.includes(index.active)?index.active:index.names[0]);else workspace.append(node('p','No saved decks.'));
      }catch(e){if(current() && serial===generation)host.replaceChildren(node('h1','Decks'),node('p',String(e.message || e)),button('Retry',load),button('Show saved decks',()=>{temporary=null;load();}));}
    }
    load();
  };
})();
