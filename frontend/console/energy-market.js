/* Market terms and actual agreements share a workspace, not a card renderer. */
(function(){
 'use strict';
  const number=v=>v==null || v==='' || !Number.isFinite(Number(v))?'Unavailable':Number(v).toLocaleString(undefined,{maximumFractionDigits:6});
  const accessLabel=policy=>({openMarket:'Open',guildMarket:'Guild permission',closedMarket:'Closed'})[policy]||'Unknown';
  function comparablePrice(value){
    if(typeof value!=='number' && !(typeof value==='string' && value.trim()))return 'Unavailable';
    const price=Number(value);
    return Number.isFinite(price)&&price>=0?price.toLocaleString(undefined,{maximumSignificantDigits:6}):'Unavailable';
  }
  function alphaRate(provider){
    const quote=window.ConsoleEnergyQuotedRate(provider);
    if(quote===null)return null;
    if(provider.rate_denom==='ualpha'||quote===0)return quote;
    const converted=provider.rate_ualpha_per_mw_block;
    return Number.isFinite(converted)&&converted>0?converted:null;
  }
  function showRateHistory({ids,node,button,services,inspect}){
    const route='#lab/charts/providers/'+ids.join(',');
    const params={series:JSON.stringify(ids.map(subject=>({source:'provider',metric:'rate',subject}))),window:'604800'};
    inspect('Provider rate history',(body,isOpen)=>{
      const section=node('section',null,'provider-rate-history');body.append(section);
      window.ConsoleDeckChart({host:section,services,node,button,current:isOpen,
        editorRoute:route,card:{title:'Recorded asking rates',params}});
    });
  }
  window.ConsoleEnergyOfferTerms=({offer,node,button,services,inspect,player,rentalNote,openTreasury,draft,comparison})=>{
    const p=offer.provider||{},rate=window.ConsoleEnergyQuotedRate(p),power=window.ConsolePower;
    inspect(offer.title||offer.id,body=>{
      if(comparison){
        const quote=node('section',null,'offer-quote');
        quote.append(node('h3','Estimated upfront payment'),
          node('p',power(comparison.capacity)+' for '+number(comparison.duration)+(comparison.duration===1?' block':' blocks')),
          comparison.price.cloneNode(true));
        body.append(quote);
      }
      const list=node('dl',null,'object-facts');
      const fields=[
        ['Provider',offer.id],['Owner',offer.owner?.id||'Unavailable'],['Access',accessLabel(offer.policy)],
        ['Capacity range',power(p.capacity_min)+' – '+power(p.capacity_max)],
        ['Duration',number(p.duration_min)+' – '+number(p.duration_max)+' blocks'],
        ['Quoted rate',rate===null?'Unavailable':rate.toLocaleString()+' '+p.rate_denom+' / mW / block'],
        ['Comparable price',comparablePrice(p.alpha_per_kw_day)+' Alpha / kW / day'],['Conversion source',p.fx_source||'Unavailable']
      ];
      for(const [label,value] of fields)list.append(node('dt',label),node('dd',value));
      body.append(list);
      const actions=node('div',null,'actions');
      if(offer.policy==='openMarket' && !window.ConsoleRentalBounds(p)){
        body.append(node('p','Published rental limits are unavailable. Refresh offers to check this provider.','muted'));
      }else if(rate!==null && offer.policy==='openMarket' && player){
        actions.append(button('Arrange rental',()=>window.ConsoleEnergyRental({offer,player,services,node,button,inspect,draft})));
      }else if(rentalNote && offer.policy==='openMarket'){body.append(node('p',rentalNote,'muted'));}
      const guild=/^uguild\.(0-\d{1,9})$/.exec(p.rate_denom||'');
      if(guild){
        const treasury=node('a','View token backing · '+guild[1]);treasury.href='#guild/'+guild[1]+'/treasury';
        treasury.onclick=event=>{
          if(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
          body.closest('dialog')?.close();
          openTreasury?.(event,treasury.hash);
        };actions.append(treasury);
      }
      if(/^10-\d+$/.test(offer.id))actions.append(button('Rate history',()=>showRateHistory({ids:[offer.id],node,button,services,inspect})));
      body.append(actions,node('p','Availability and eligibility are checked when arranging a rental.','muted'));
    });
  };
 window.ConsoleEnergyMarket=({host,services,node,button,inspect,facts,current,player,portfolioPlayer=player,book=false,initialPolicy='all',marketSection,shortfallMw})=>{
  const root=node('section',null,'energy-market');host.replaceChildren(root);
  const visible=()=>current() && host.contains(root),power=window.ConsolePower,quotedRate=window.ConsoleEnergyQuotedRate;
  const market=node('section'),agreements=node('section'),offers=node('div');
  if(!book){
    root.dataset.workspaceCommands='';
    root.workspaceCommands=()=>{
      if(!visible())return null;
      const title=portfolioPlayer?'Energy market · '+portfolioPlayer:'Energy market';
      const items=[...agreements.querySelectorAll('[data-agreement-command]')].map(control=>({
        label:control.dataset.agreementCommand,description:title,contextAction:true,
        run:()=>{
          const available=()=>visible()&&agreements.contains(control)&&!control.disabled;
          if(!available())throw Error('Agreements changed. Reopen Commands.');
          return ()=>{
            if(!available())return;
            control.focus();
            if(control.tagName==='BUTTON')control.click();
          };
        }
      }));
      return items.length?{title,items}:null;
    };
  }
  const portfolioFirst=book||marketSection==='agreements';
  const canManage=Boolean(player&&player===portfolioPlayer);
  const portfolioTitle=canManage?'Your agreements':portfolioPlayer?'Agreements · '+portfolioPlayer:'Your agreements';
  if(!book)root.append(node('h2','Offers and agreements'));
  offers.append(node('p','Published limits describe provider terms. Check availability when arranging a rental. Market reads may be cached for up to one minute.','muted'));
  if(canManage){
    const controls=node('div',null,'actions');
    controls.append(button('Sell power',()=>window.ConsoleEnergySell({services,node,button,inspect,facts,player})),
      button('Manage providers',()=>window.ConsoleEnergyProviders({services,node,button,inspect,facts,player})));
    if(!portfolioFirst){
      const portfolio=node('a','Your agreements');portfolio.href='#energy/market/agreements';controls.append(portfolio);
    }
    offers.append(controls);
  }
  offers.append(market);
  const portfolio=node('div');portfolio.append(agreements);
  if(portfolioPlayer&&window.ConsoleRentalHistory)portfolio.append(window.ConsoleRentalHistory({player:portfolioPlayer,services,node,button,current:visible}));
  let offersDisclosure;
  if(book){
    offersDisclosure=node('details',null,'deck-market-offers');
    offersDisclosure.append(node('summary','Compare market offers'),offers);
    root.append(portfolio,offersDisclosure);
    offersDisclosure.ontoggle=()=>{if(offersDisclosure.open&&!marketRead)readMarket();};
  }else if(portfolioFirst)root.append(portfolio,offers);
  else root.append(offers,portfolio);
  function table(parent,labels,rows){const scroll=node('div',null,'table-scroll');scroll.tabIndex=0;scroll.setAttribute('role','region');scroll.setAttribute('aria-label',labels[0]+' table');const t=node('table'),head=node('thead'),hr=node('tr'),body=node('tbody');labels.forEach(label=>{const th=node('th',label);th.scope='col';hr.append(th);});head.append(hr);rows.forEach(cells=>{const tr=node('tr');cells.forEach((content,column)=>{const td=node('td');if(content?.nodeType)td.append(content);else td.textContent=content;if(labels[column])td.dataset.label=labels[column];tr.append(td);});body.append(tr);});t.append(head,body);scroll.append(t);parent.append(scroll);}
  const rateProviders=new Set();
  let choosingRates=false;
  const currentPages={offers:0,bought:0,sold:0,boughtExpiry:0,soldExpiry:0};
  function marketPager(key,title,onPage){
    const pageSize=25;
     const pager=node('nav',null,'actions'),page=node('select');
     pager.setAttribute('aria-label',title+' pages');
     page.setAttribute('aria-label',title+' page');
     const previous=button('Previous',()=>move(currentPages[key]-1,previous));
     const next=button('Next',()=>move(currentPages[key]+1,next));
     function move(index,control){
       currentPages[key]=index;onPage();
       (control.disabled?page:control).focus();
     }
     page.onchange=()=>move(Number(page.value),page);
     pager.append(previous,page,next);
     return {element:pager,slice(records,reset){
       if(reset)currentPages[key]=0;
       const pages=Math.ceil(records.length/pageSize);
       const index=Math.max(0,Math.min(currentPages[key],pages-1));
       currentPages[key]=index;
       pager.hidden=pages<=1;
       if(!pager.hidden){
         page.replaceChildren();
         for(let i=0;i<pages;i++){
           const first=i*pageSize+1,last=Math.min(first+pageSize-1,records.length);
           const option=node('option',first+'–'+last+' of '+records.length);
           option.value=String(i);page.append(option);
         }
         page.value=String(index);previous.disabled=index===0;next.disabled=index===pages-1;
       }
       return records.slice(index*pageSize,(index+1)*pageSize);
     }};
  }
  let marketRead=0,agreementRead=0,query='',policy=initialPolicy,request=null,replacementCapacity=null,fillReplacement=null;
  const rentalInputs={capacity:'',duration:'',needsComparison:false};
  const sourceRoute=location.hash;
  const marketRoute=!book && /^#energy\/market(?:\/(?:compare|shortfall|agreements))?$/.test(sourceRoute);
  const saved=marketRoute && history.state?.marketOfferView;
  const restoring=saved && saved.route===sourceRoute && saved.player===player && saved.portfolio===portfolioPlayer;
  let focusProvider=restoring?saved.provider:null;
  if(restoring){
    query=saved.query;policy=saved.policy;currentPages.offers=saved.page;
    Object.assign(rentalInputs,saved.inputs);
    const mw=window.StructsUnits.parsePowerExact(rentalInputs.capacity),blocks=Number(rentalInputs.duration);
    if(saved.applied && Number.isSafeInteger(mw)&&mw>0&&Number.isSafeInteger(blocks)&&blocks>0){
      request={input:rentalInputs.capacity,capacity:mw,duration:blocks};
    }
    for(const id of saved.rates||[])rateProviders.add(id);
    choosingRates=saved.choosingRates;
    marketSection=null;
  }
  function saveMarketView(provider,agreementView){
    const view={route:sourceRoute,player,portfolio:portfolioPlayer,provider,query,policy,page:currentPages.offers,
      inputs:{...rentalInputs},applied:Boolean(request),rates:[...rateProviders],choosingRates,agreementView};
    history.replaceState({...history.state,marketOfferView:view},'',location.href);
  }
  function visitTreasury(event,destination,provider){
    if(!marketRoute||!visible()||location.hash!==sourceRoute)return;
    event.preventDefault();
    saveMarketView(provider,null);
    history.pushState({marketOfferReturn:{provider,destination}},'',destination);
    window.dispatchEvent(new Event('hashchange'));
  }
  async function readMarket(){const token=++marketRead;fillReplacement=null;market.replaceChildren(node('h3','Published offers'),node('p','Reading offers…'));try{const data=await services.energyMarket();if(!visible()||token!==marketRead)return;if(!Array.isArray(data?.providers))throw Error('No provider list returned.');market.replaceChildren(node('h3','Published offers'));
   const filter=node('input');filter.type='search';filter.value=query;filter.placeholder='Find provider or owner';filter.setAttribute('aria-label','Find provider or owner');const access=node('select');access.setAttribute('aria-label','Market access');[['all','All access policies'],['openMarket','Open market'],['guildMarket','Guild market'],['closedMarket','Closed market'],['nonOpen','All except open market']].forEach(([value,label])=>{const option=node('option',label);option.value=value;access.append(option);});access.value=policy;const controls=node('div',null,'actions'),results=node('div',null,'market-offer-results');controls.append(filter,access,button('Refresh offers',readMarket));market.append(controls,results);
   const compare=node('details'),form=node('form',null,'actions'),capacity=node('input'),duration=node('input'),feedback=node('span');
   compare.append(node('summary','Compare a rental'),form);market.insertBefore(compare,results);
   capacity.placeholder='e.g. 1.5 kW';capacity.required=true;capacity.maxLength=80;
   duration.type='number';duration.min='1';duration.step='1';duration.required=true;
   for(const [title,input] of [['Capacity (mW unless specified)',capacity],['Duration (blocks)',duration]]){
     const label=node('label',title);label.append(input);form.append(label);
   }
   const comparison=node('details',null,'market-rate-comparison'),summary=node('summary','Compare rate history');
   const selected=node('div',null,'actions'),selectionStatus=node('span'),selectionActions=node('div',null,'actions');
   selectionStatus.setAttribute('role','status');
   const viewRates=button('View rate history',()=>showRateHistory({ids:[...rateProviders],node,button,services,inspect}));
   selectionActions.append(viewRates,selectionStatus);
   comparison.append(summary,selectionActions,selected);comparison.open=choosingRates;
   market.insertBefore(comparison,results);
   function syncRates(){
     selectionStatus.textContent=rateProviders.size?rateProviders.size+' of 8 selected':'Select providers in the offers table.';
     viewRates.disabled=!rateProviders.size;selected.replaceChildren();
     for(const id of rateProviders){
       const remove=button(id+' ×',()=>{
         rateProviders.delete(id);syncRates();
         (selected.querySelector('button')||summary).focus();
       });
       remove.setAttribute('aria-label','Remove provider '+id+' from comparison');selected.append(remove);
     }
     selected.hidden=!rateProviders.size;
     for(const box of results.querySelectorAll('input[data-rate-provider]')){
       box.checked=rateProviders.has(box.value);box.disabled=!box.checked && rateProviders.size>=8;
     }
   }
   comparison.ontoggle=()=>{
     if(choosingRates===comparison.open)return;
     choosingRates=comparison.open;draw();
   };
   const paging=marketPager('offers','Published offers',draw);
   market.insertBefore(paging.element,results);
   const apply=button('Compare offers',()=>{});apply.type='submit';
   function saveInputs(){
     rentalInputs.capacity=capacity.value;
     rentalInputs.duration=duration.value;
   }
   const clear=button('Clear comparison',()=>{
     request=null;rentalInputs.needsComparison=false;capacity.value='';duration.value='';
     saveInputs();feedback.textContent='';draw(true);
   });clear.type='button';
   feedback.setAttribute('role','status');form.append(apply,clear,feedback);
   capacity.value=rentalInputs.capacity;duration.value=rentalInputs.duration;
   if(request||capacity.value||duration.value||rentalInputs.needsComparison)compare.open=true;
   const revised='Compare offers again for the revised capacity and duration.';
   if(rentalInputs.needsComparison)feedback.textContent=revised;
   capacity.oninput=duration.oninput=()=>{
     saveInputs();
     if(request){
       request=null;rentalInputs.needsComparison=true;
       feedback.textContent=revised;draw(true);
     }
   };
   fillReplacement=()=>{
     if(replacementCapacity===null)return;
     request=null;filter.value=query='';access.value=policy='all';
     capacity.value=String(replacementCapacity);duration.value='';replacementCapacity=null;
     rentalInputs.needsComparison=false;saveInputs();
     compare.open=true;feedback.textContent='Choose a duration to compare offers for this capacity.';draw(true);duration.focus();
   };
   fillReplacement();
   if(marketSection==='shortfall'){
     marketSection=null;compare.open=true;
     if(Number.isSafeInteger(shortfallMw)&&shortfallMw>0){
       replacementCapacity=shortfallMw;fillReplacement();
       feedback.textContent='Observed account shortfall · '+power(shortfallMw)+'. Choose a duration.';
     }else{
       feedback.textContent=shortfallMw===0?'This account currently has no observed shortfall.':'Current shortfall unavailable. Enter a capacity to compare offers.';
       capacity.focus();
     }
   }
   if(marketSection==='compare'){marketSection=null;compare.open=true;capacity.focus();}
   form.onsubmit=e=>{
     e.preventDefault();saveInputs();const mw=window.StructsUnits.parsePowerExact(capacity.value),blocks=Number(duration.value);
     if(!Number.isSafeInteger(mw)||mw<=0||!Number.isSafeInteger(blocks)||blocks<=0){
       feedback.textContent='Enter positive power in whole milliwatts and a whole number of blocks.';return;
     }
     rentalInputs.needsComparison=false;feedback.textContent='';request={input:capacity.value,capacity:mw,duration:blocks};draw(true);
   };
   function draw(reset=false){
     results.replaceChildren();clear.hidden=!request&&!rentalInputs.needsComparison;
     const q=filter.value.trim().toLowerCase();
     const rows=data.providers.filter(o=>{
       const open=o.provider?.open===true||o.policy==='openMarket';
       if(access.value==='nonOpen'&&open)return false;
       if(access.value==='openMarket'&&!open)return false;
       if(['guildMarket','closedMarket'].includes(access.value)&&o.policy!==access.value)return false;
       if(![o.id,o.title,o.owner?.id,o.owner?.name].join(' ').toLowerCase().includes(q))return false;
       const p=o.provider||{};
       if(!request)return true;
       const bounds=window.ConsoleRentalBounds(p);
       return bounds&&request.capacity>=bounds.capacity_min&&request.capacity<=bounds.capacity_max&&
         request.duration>=bounds.duration_min&&request.duration<=bounds.duration_max;
     });
     if(request)rows.sort((left,right)=>{
       const a=left.provider,b=right.provider,rateA=quotedRate(a),rateB=quotedRate(b);
       const alphaA=alphaRate(a),alphaB=alphaRate(b);
       if(alphaA!==null && alphaB!==null && alphaA!==alphaB)return alphaA-alphaB;
       if((alphaA===null)!==(alphaB===null))return alphaA===null?1:-1;
       if(rateA===null || rateB===null)return Number(rateA===null)-Number(rateB===null);
       if(a.rate_denom!==b.rate_denom)return a.rate_denom<b.rate_denom?-1:1;
       return rateA-rateB;
     });
     const providerCount=rows.length.toLocaleString()+(rows.length===1?' provider':' providers');
     const requestedPower=request&&(/[a-z]/i.test(request.input)?request.input.trim():request.capacity.toLocaleString()+' mW');
     const resultSummary=request
       ?providerCount+' within published limits for '+requestedPower+' · '+request.duration.toLocaleString()+(request.duration===1?' block':' blocks')+' · Lowest estimated Alpha cost first'
       :providerCount+' · Prices shown in Alpha per kW per day.';
     results.append(node('p',resultSummary,'muted'));
     syncRates();
     const pageRows=paging.slice(rows,reset);
     if(!rows.length){results.append(node('p','No offers match this view.'));return;}
     table(results,['Provider','Capacity range',request?'Estimated upfront payment':'Alpha / kW / day','Access',''],pageRows.map(o=>{
       const p=o.provider||{},actions=node('div',null,'actions');let name=node('span');
       name.append(node('strong',o.title||o.id),node('small',o.owner?.name||o.owner?.id||'Owner unavailable'));const terms=button('Terms',()=>window.ConsoleEnergyOfferTerms({offer:o,node,button,services,inspect,player:canManage?player:null,
         draft:request?{capacity:request.input,duration:request.duration}:undefined,
         comparison:request?{capacity:request.capacity,duration:request.duration,price}:null,
         openTreasury:(event,destination)=>visitTreasury(event,destination,o.id)}));
       terms.dataset.provider=o.id;actions.append(terms);
       let price=comparablePrice(p.alpha_per_kw_day);
       if(request){
         const rate=quotedRate(p);
         price=node('span');
         if(rate===null)price.textContent='Quote unavailable';
         else{
           const total=BigInt(request.capacity)*BigInt(request.duration)*BigInt(rate);
           const quoted=total.toLocaleString()+' '+p.rate_denom;
           const converted=alphaRate(p),estimate=converted===null?null:converted*request.capacity*request.duration/1e6;
           const equivalent=p.rate_denom==='ualpha'?window.ConsoleTransferDisplayUnits(total.toString(),6)+' Alpha':
             Number.isFinite(estimate)?'≈ '+estimate.toLocaleString(undefined,{maximumSignificantDigits:6})+' Alpha':'Alpha conversion unavailable';
           if(p.rate_denom==='ualpha'||Number.isFinite(estimate))price.append(node('strong',equivalent),node('small','Pay '+quoted));
           else price.append(node('strong',quoted),node('small',equivalent));
         }
         if(rate!==null && canManage && o.policy==='openMarket')actions.append(button('Review rental',()=>window.ConsoleEnergyRental({offer:o,player,services,node,button,inspect,draft:{capacity:request.input,duration:request.duration}})));
       }
       if(choosingRates && /^10-\d+$/.test(o.id)){
         const box=node('input'),pick=node('label',null,'provider-rate-choice');
         box.type='checkbox';box.value=o.id;box.dataset.rateProvider='';
         box.setAttribute('aria-label','Compare rate for '+o.id);
         box.checked=rateProviders.has(o.id);box.disabled=!box.checked && rateProviders.size>=8;
         box.onchange=()=>{if(box.checked && rateProviders.size<8)rateProviders.add(o.id);else rateProviders.delete(o.id);syncRates();};
         pick.append(box,name);name=pick;
       }
       return [name,power(p.capacity_min)+' – '+power(p.capacity_max),price,accessLabel(o.policy),actions];
     }));
   }
   filter.oninput=()=>{query=filter.value;draw(true);};access.onchange=()=>{policy=access.value;draw(true);};draw();
   if(focusProvider){
     const previous=[...results.querySelectorAll('button[data-provider]')].find(b=>b.dataset.provider===focusProvider);
     (previous||filter).focus();focusProvider=null;
   }
  }catch(e){if(visible()&&token===marketRead)market.replaceChildren(node('h3','Published offers'),node('p','Offers unavailable. '+(e.message||e)),button('Retry offers',readMarket));}}
  let agreementQuery='',agreementState='',agreementOrder='expiry',expiryHorizon=null;
  const expiryOnly={bought:false,sold:false},reviewedEnd={bought:null,sold:null};
  const expiryOrder={bought:'date',sold:'date'};
  const prior=restoring?saved.agreementView:null;
  let focusRecord=prior?.record;
  if(prior){
    ({agreementQuery,agreementState,agreementOrder,expiryHorizon}=prior);
    Object.assign(expiryOnly,prior.expiryOnly);
    Object.assign(reviewedEnd,prior.reviewedEnd);
    Object.assign(expiryOrder,prior.expiryOrder);
    Object.assign(currentPages,prior.pages);
  }
  function expirySchedule(rows){
    const groups=new Map();
    for(const row of rows){
      const end=row.end_block;
      if(!groups.has(end))groups.set(end,{end,records:[],capacity:0});
      const group=groups.get(end);
      group.records.push(row);
      group.capacity=addCapacity(group.capacity,row.capacity);
    }
    const schedule=[...groups.values()].sort((a,b)=>a.end-b.end);
    let remaining=0;
    for(let i=schedule.length-1;i>=0;i--){
      schedule[i].remaining=remaining;
      remaining=addCapacity(remaining,schedule[i].capacity);
    }
    return schedule;
  }
  function addCapacity(left,right){
    return Number.isSafeInteger(left)&&Number.isSafeInteger(right)&&right>=0&&Number.isSafeInteger(left+right)?left+right:null;
  }
  async function readAgreements(refresh=false){const token=++agreementRead;agreements.replaceChildren(node('h3',portfolioTitle));if(!portfolioPlayer){agreements.append(node('p','Select an account to read agreements.'));return;}agreements.append(node('p','Reading agreements…'));try{const data=await services.energyAgreements(portfolioPlayer,refresh);if(!visible()||token!==agreementRead)return;if(data?.player!==portfolioPlayer||!Array.isArray(data.bought)||!Array.isArray(data.sold))throw Error('Account agreement response could not be verified.');agreements.replaceChildren(node('h3',portfolioTitle),node('p',(canManage?'Account '+portfolioPlayer+' · ':'')+'Block '+number(data.height),'muted'),button('Refresh agreements',()=>readAgreements(true)));
   function recordLink(value,prefix,label,key,agreementId){
     if(typeof value!=='string'||!value.startsWith(prefix+'-')||!/^\d+-\d{1,9}$/.test(value))return 'Unavailable';
     const link=node('a',value);link.href='#lab/lookup/object/'+value;
     link.setAttribute('aria-label','Inspect '+label+' '+value);
     link.dataset.record=[key,agreementId,label,value].join('/');
     link.onclick=event=>{
       if(!marketRoute||!visible()||location.hash!==sourceRoute||event.button||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
       saveMarketView(null,{record:link.dataset.record,agreementQuery,agreementState,agreementOrder,expiryHorizon,
         expiryOnly:{...expiryOnly},reviewedEnd:{...reviewedEnd},expiryOrder:{...expiryOrder},pages:{...currentPages}});
     };
     return link;
   }
   const draws=[];
   const heightKnown=Number.isSafeInteger(data.height)&&data.height>0;
   function lifecycle(a){
     if(!heightKnown)return 'Unknown';
     if(a.active===true)return 'Active';
     if(Number.isSafeInteger(a.start_block)&&a.start_block>data.height)return 'Scheduled';
     if(a.active===false&&Number.isSafeInteger(a.end_block)&&a.end_block>0&&a.end_block<data.height)return 'Ended';
     return 'Unknown';
   }
   if(book){
     const readings=node('dl',null,'replication-readings');
     for(const [rows,label,complete] of [[data.bought,'Rented',data.purchases_complete],[data.sold,'Sold',data.sales_complete]]){
       const active=rows.filter(a=>lifecycle(a)==='Active');
       const known=heightKnown&&
         active.every(a=>Number.isSafeInteger(a.capacity)&&a.capacity>=0);
       const partial=complete===false||rows.some(a=>lifecycle(a)==='Unknown');
       const total=known?active.reduce((sum,a)=>sum+a.capacity,0):null;
       const group=node('div');
       group.append(node('dt',label+' capacity'+(partial?' (known)':'')),node('dd',Number.isSafeInteger(total)?power(total):'Unavailable'));
       readings.append(group);
     }
     agreements.append(readings);
   }
   if(data.bought.length||data.sold.length){
     const controls=node('div',null,'actions'),find=node('input'),states=node('select');
     find.type='search';find.placeholder='Agreement, player, allocation or provider ID';find.value=agreementQuery;
     find.dataset.agreementCommand='Find an agreement by ID';
     find.setAttribute('aria-label','Find agreements by ID');states.setAttribute('aria-label','Agreement state');
     for(const state of ['','Active','Scheduled','Ended','Unknown']){
       const option=node('option',state||'All states');option.value=state;states.append(option);
     }
     states.value=agreementState;
     find.oninput=()=>{agreementQuery=find.value;draws.forEach(draw=>draw(true));};
     states.onchange=()=>{agreementState=states.value;draws.forEach(draw=>draw(true));};
     const order=node('select');
     order.setAttribute('aria-label','Agreement order');
     for(const [value,label] of [['expiry','Next active expiry first'],['capacity','Largest capacity first']]){
       const option=node('option',label);option.value=value;order.append(option);
     }
     order.value=agreementOrder;
     order.onchange=()=>{agreementOrder=order.value;draws.forEach(draw=>draw(true));};
     controls.append(find,states,order);
     if(heightKnown){
       const deadline=node('label','Expiring within (blocks) ');
       const blocks=node('input');blocks.type='number';blocks.min='0';blocks.step='1';
       blocks.dataset.agreementCommand='Filter agreements by blocks until expiry';
       blocks.placeholder='Any';blocks.value=expiryHorizon===null?'':String(expiryHorizon);
       blocks.oninput=()=>{
         const value=blocks.valueAsNumber;
         blocks.setCustomValidity('');
         if(blocks.validity.badInput||(blocks.value!==''&&(!Number.isSafeInteger(value)||value<0))){
           blocks.setCustomValidity('Enter a whole number of blocks, zero or greater.');
           blocks.reportValidity();return;
         }
         expiryHorizon=blocks.value===''?null:value;
         draws.forEach(draw=>draw(true));
       };
       deadline.append(blocks);controls.append(deadline);
     }else if(expiryHorizon!==null){
       const unavailable=node('span','Current block unavailable.');
       const clear=button('Clear '+expiryHorizon.toLocaleString()+'-block expiry window',()=>{
         expiryHorizon=null;unavailable.remove();clear.remove();
         draws.forEach(draw=>draw(true));find.focus();
       });
       controls.append(unavailable,clear);
     }
     agreements.append(controls);
   }
   for(const [key,title] of [['bought','Rented supply'],['sold','Sold capacity']]){
     agreements.append(node('h4',title));
     const purchases=key==='bought';
     const partial=(purchases?data.purchases_complete:data.sales_complete)===false;
     if(partial){
       const unresolved=purchases?data.unresolved_consumers:data.unresolved_providers;
       const count=Number.isSafeInteger(unresolved)&&unresolved>0?unresolved.toLocaleString()+' '+(unresolved===1?'agreement':'agreements'):null;
       const reason=purchases?'the consumer':'the provider owner';
       const text=count?'Could not identify '+reason+' for '+count+'.':
         purchases?'Some agreement consumers are unavailable.':'Some provider owners are unavailable.';
       agreements.append(node('p',text+' '+(purchases?'Rented supply':'Sold capacity')+' may be incomplete.'));
     }
     if(!data[key].length){expiryOnly[key]=false;reviewedEnd[key]=null;if(!partial)agreements.append(node('p',purchases?'No current rentals returned.':'No current sales returned.'));continue;}
     const height=data.height;
     const eligible=a=>a.active===true && Number.isSafeInteger(height) && height>0 &&
       Number.isSafeInteger(a.end_block) && a.end_block>=height;
     const active=data[key].filter(eligible);
     const schedule=expirySchedule(active);
     let selected=schedule.find(group=>group.end===reviewedEnd[key]);
     if(!selected){
       if(reviewedEnd[key]!==null)agreements.append(node('p','Block '+reviewedEnd[key].toLocaleString()+' is no longer listed as an active expiry.'));
       reviewedEnd[key]=null;expiryOnly[key]=false;
       selected=schedule[0];
     }
     if(selected?.records.length===data[key].length)expiryOnly[key]=false;
     const list=node('div'),expiryActions=node('div',null,'expiry-review');
     const incomplete=partial||data[key].some(a=>lifecycle(a)==='Unknown'||(a.active===true&&!eligible(a)));
     if(schedule.length>1){
       const detail=node('details',null,'expiry-schedule');
       detail.append(node('summary','Expiry schedule · '+schedule.length.toLocaleString()+' end blocks'));
       detail.append(node('p','Capacity remaining after each expiry assumes no extensions or new agreements. Includes agreements active at block '+height.toLocaleString()+'.'+(incomplete?' Only known expiry dates are shown.':''),'muted'));
       const dates=node('div'),pages=marketPager(key+'Expiry',title+' expiry schedule',drawSchedule);
       const order=node('select'),orderLabel=node('label','Order by ');
       order.setAttribute('aria-label',title+' expiry order');
       for(const [value,label] of [['date','Earliest block'],['capacity','Largest combined capacity']]){
         const option=node('option',label);option.value=value;order.append(option);
       }
       order.value=expiryOrder[key];
       order.onchange=()=>{expiryOrder[key]=order.value;currentPages[key+'Expiry']=0;drawSchedule();};
       orderLabel.append(order);detail.append(orderLabel,pages.element,dates);agreements.append(detail);
       drawSchedule();
       function drawSchedule(){
         dates.replaceChildren();
         const ordered=expiryOrder[key]==='capacity'
           ?schedule.slice().sort((a,b)=>(b.capacity??-1)-(a.capacity??-1)||a.end-b.end)
           :schedule;
         table(dates,['End block','Agreements','Ending',incomplete?'Known still booked':'Still booked'],pages.slice(ordered,false).map(group=>{
           const choose=button(group.end.toLocaleString(),()=>{
             selected=group;reviewedEnd[key]=group.end;expiryOnly[key]=true;
             detail.open=false;drawExpiry();draw(true);drawSchedule();
             expiryActions.querySelector('p').focus();
           });
           choose.setAttribute('aria-label','Review '+title.toLowerCase()+' at block '+group.end);
           choose.setAttribute('aria-pressed',String(group===selected));
           return [choose,group.records.length.toLocaleString(),power(group.capacity),power(group.remaining)];
         }));
       }
     }
     if(selected){agreements.append(expiryActions);drawExpiry();}
     function drawExpiry(){
       const {end,records,capacity}=selected,left=end-height,first=selected===schedule[0];
       const summary=node('p');summary.tabIndex=-1;
       const label=first?(incomplete?'Next known expiry':'Next expiry'):'Selected expiry';
       const amount=capacity===null?'Capacity unavailable':power(capacity);
       const when=left===0?'at the observed block':'in '+left.toLocaleString()+(left===1?' block':' blocks');
       summary.append(node('strong',label+' · '+when),document.createTextNode(' · '+amount+' across '+
         records.length.toLocaleString()+(records.length===1?' agreement':' agreements')+' at block '+end.toLocaleString()+'.'));
       expiryActions.replaceChildren(summary);
       if(window.ConsoleExpirySupply&&(records.length>1||schedule.length>1)){
         const trace=button(first?'Trace expiring supply':'Trace supply through this block',()=>{
           trace.focus();
           const earlier=first?[]:schedule.filter(group=>group.end<end).flatMap(group=>group.records);
           window.ConsoleExpirySupply({agreements:records,earlier,endBlock:end,partial:incomplete,side:key,compareArmada:canManage,services,node,button,inspect});
         });
         trace.dataset.agreementCommand='Trace '+title.toLowerCase()+(first?' expiring at block ':' through block ')+end;
         trace.setAttribute('aria-label',trace.dataset.agreementCommand);expiryActions.append(trace);
       }
       if(key==='bought'&&capacity>0){
         const replace=button(first?'Compare replacement supply':'Replace capacity ending at this block',()=>{
           replacementCapacity=capacity;
           if(offersDisclosure)offersDisclosure.open=true;
           if(fillReplacement)fillReplacement();else readMarket();
         });
         replace.dataset.agreementCommand='Compare replacement supply · '+power(capacity)+' ending at block '+end;
         expiryActions.append(replace);
       }
       if(records.length<data[key].length){
         const filter=button(first?'Show next expiry only':'Show selected expiry only',()=>{
           expiryOnly[key]=!expiryOnly[key];reviewedEnd[key]=end;filter.setAttribute('aria-pressed',String(expiryOnly[key]));draw(true);
         });
         filter.setAttribute('aria-pressed',String(expiryOnly[key]));expiryActions.append(filter);
       }
     }
     const paging=marketPager(key,title,draw);
     agreements.append(paging.element,list);draws.push(draw);draw();
     function draw(reset=false){
       const query=agreementQuery.trim().toLowerCase();
       const records=(expiryOnly[key]?selected.records:data[key]).filter(a=>
         (!agreementState||lifecycle(a)===agreementState)&&
         (expiryHorizon===null||(eligible(a)&&a.end_block-height<=expiryHorizon))&&
         (!query||[a.id,a.counterparty,a.allocation_id,a.provider_id].some(id=>String(id||'').toLowerCase().includes(query))));

       // Undated and inactive agreements do not compete with upcoming active expiries.
       const nextExpiry=a=>eligible(a)?a.end_block:Infinity;
       const capacity=a=>Number.isSafeInteger(a.capacity)&&a.capacity>=0?a.capacity:-1;
       records.sort((a,b)=>{
         if(agreementOrder==='capacity'&&capacity(a)!==capacity(b))return capacity(b)-capacity(a);
         return nextExpiry(a)-nextExpiry(b)||String(a.id).localeCompare(String(b.id),undefined,{numeric:true});
       });
       const pageRecords=paging.slice(records,reset);
       list.replaceChildren();
       if(!records.length){
         const message=expiryHorizon!==null&&!heightKnown?'Refresh agreements or clear the expiry window to review agreements.':'No matching agreements.';
         list.append(node('p',message));return;
       }
       if(query||agreementState||expiryOnly[key]||expiryHorizon!==null)list.append(node('p',records.length+' of '+data[key].length+' agreements','muted'));
       const rows=pageRecords.map(a=>{
         const state=lifecycle(a);
         let agreement=recordLink(a.id,11,'agreement',key,a.id);
         if(canManage&&purchases&&state==='Active'&&agreement.nodeType&&window.ConsoleAgreementExtension){
           const actions=node('div',null,'actions');
           const extend=button('Extend',()=>window.ConsoleAgreementExtension({
             agreement:a.id,player,services,node,button,inspect,onRecorded:()=>{if(visible())readAgreements(true);}
           }));
           extend.setAttribute('aria-label','Extend agreement '+a.id);actions.append(agreement,extend);
           agreement=actions;
         }
         let allocation=recordLink(a.allocation_id,6,'allocation',key,a.id);
         if(state==='Active'&&allocation.nodeType&&/^11-\d{1,9}$/.test(a.id)&&window.ConsoleAgreementSupply){
           const controls=node('div',null,'actions'),trace=button('Trace supply',()=>{
             trace.focus();window.ConsoleAgreementSupply({agreement:a,compareArmada:canManage,services,node,button,inspect});
           });
           trace.setAttribute('aria-label','Trace supply from agreement '+a.id);
           controls.append(allocation,trace);allocation=controls;
         }
         return [agreement,recordLink(a.counterparty,1,'player',key,a.id),power(a.capacity),state,number(a.end_block),
           allocation,recordLink(a.provider_id,10,'provider',key,a.id)];
       });
       table(list,['Agreement','Counterparty','Capacity','State','End block','Allocation','Provider'],rows);
     }
   }
   if(focusRecord){
     const link=[...agreements.querySelectorAll('a[data-record]')].find(a=>a.dataset.record===focusRecord);
     const target=link||agreements.querySelector('input[type=search]')||agreements.querySelector('button');
     target?.focus();
     focusRecord=null;
   }
   if(data.bought.length||data.sold.length)agreements.append(node('p','Prices are unavailable for these agreements. The market lists current provider rates.','muted'));
  }catch(e){if(visible()&&token===agreementRead)agreements.replaceChildren(node('h3',portfolioTitle),node('p','Agreements unavailable. '+(e.message||e)),button('Retry agreements',readAgreements));}}
  if(!book)readMarket();readAgreements();
  if(marketSection==='agreements'){agreements.tabIndex=-1;agreements.setAttribute('aria-label',portfolioTitle);agreements.focus();}
  return {refresh:()=>{if(!book||offersDisclosure.open)readMarket();readAgreements(true);}};
 };
})();
