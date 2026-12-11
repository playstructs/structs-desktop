(function(){
  'use strict';

  function stationBalances(snapshot,station,player,before,guild){
    if(snapshot?.scope!==(guild?'guild:'+guild:'armada')||!Array.isArray(snapshot.cells))throw Error('Player readings unavailable.');
    const members=snapshot.cells.filter(row=>row?.substation===station&&row.id!==player);
    const counts=new Map();
    for(const {id} of members)counts.set(id,(counts.get(id)||0)+1);
    const rows=[];
    for(const member of members){
      const {id,share_mw,headroom_mw,capacity_mw,draw_mw}=member;
      if(!/^1-\d{1,9}$/.test(id)||counts.get(id)!==1||!Number.isSafeInteger(headroom_mw)||
        ![share_mw,capacity_mw,draw_mw].every(n=>Number.isSafeInteger(n)&&n>=0))continue;
      const share=BigInt(share_mw),now=BigInt(headroom_mw);
      if(share!==before||BigInt(capacity_mw)+share-BigInt(draw_mw)!==now)continue;
      rows.push({id,name:member.name||id,now});
    }
    return {rows,missing:members.length-rows.length};
  }

  window.ConsoleContributionSize=({host,services,node,button,station,player,guild,amount,format,current})=>{
    const details=node('details'),title=node('summary',guild?'Size from guild demand · '+guild:'Size from Armada demand');
    const controls=node('div'),status=node('p');
    status.setAttribute('role','status');details.append(title,controls,status);host.replaceChildren(details);
    let version=0;
    details.ontoggle=async()=>{
      const versionAtOpen=++version;
      const valid=()=>versionAtOpen===version&&current()&&details.open&&details.isConnected;
      controls.replaceChildren();status.textContent='';
      if(!valid())return;
      status.textContent='Reading station and player balances…';
      try{
        const [snapshot,quote]=await Promise.all([guild?services.guildDistribution(guild,station):services.stations(station),services.contributionEstimate(station,0)]);
        if(!valid())return;
        if(quote?.station!==station||!['current_mw','cap_mw','connections'].every(k=>typeof quote[k]==='string'&&/^\d+$/.test(quote[k])))throw Error('Station readings unavailable.');
        if(BigInt(quote.connections)===0n){status.textContent='No players connected at this reading.';return;}
        const before=BigInt(quote.current_mw),cap=BigInt(quote.cap_mw);
        const {rows,missing}=stationBalances(snapshot,station,player,before,guild);
        const short=rows.filter(row=>row.now<0n).sort((a,b)=>a.now===b.now?a.id.localeCompare(b.id):a.now<b.now?-1:1);
        const reachable=short.filter(row=>!cap||before-row.now<=cap);
        const coverage=node('p',[
          short.length+' of '+rows.length+' compared players short',
          short.length>reachable.length?(short.length-reachable.length)+' above the station cap':'',
          missing?missing+' readings excluded':''
        ].filter(Boolean).join(' · '));
        controls.append(coverage);
        if(short.length>reachable.length){
          const capLink=node('a','Review station cap');capLink.href='#energy/substations/'+station;
          capLink.onclick=()=>host.closest('dialog')?.close();controls.append(capLink);
        }
        if(!reachable.length){
          status.textContent=short.length?'The station cap limits every observed shortfall.':rows.length?'Observed players cover their demand.':guild?'No comparable guild balances.':'No comparable Armada balances.';
          return;
        }
        const label=node('label','Cover demand for'),select=node('select');
        const all=node('option',short.length===reachable.length?'All observed shortfalls':'All shortfalls within the cap');all.value='all';
        const result=node('div',null,'actions');label.append(select);
        const search=node('input'),count=node('p',null,'muted');
        if(reachable.length>50){
          search.type='search';search.setAttribute('aria-label','Find a player with a shortfall');search.placeholder='Player name or ID';
          controls.append(search,count);
        }
        controls.append(label,result);
        function options(){
          const term=search.value.trim().toLowerCase();
          const matches=term?reachable.filter(row=>row.id===term||String(row.name).toLowerCase().includes(term)||row.id.includes(term)):reachable;
          select.replaceChildren();
          if(!term)select.append(all);
          else if(matches.length){
            const pick=node('option','Choose a matching player');pick.value='';select.append(pick);
          }
          const exact=term&&matches.find(row=>row.id===term);
          const shown=exact?[exact,...matches.filter(row=>row!==exact).slice(0,49)]:matches.slice(0,50);
          for(const row of shown){const option=node('option',row.name+(row.name===row.id?'':' · '+row.id));option.value=row.id;select.append(option);}
          count.textContent=matches.length>50?'Showing 50 of '+matches.length.toLocaleString()+' players. Refine your search.':'';
          count.hidden=!count.textContent;
        }
        options();
        let request=0;
        async function size(){
          const sequence=++request;
          result.replaceChildren();
          if(!select.value){status.textContent=select.options.length?'Choose a player for the estimate.':'No matching players.';return;}
          status.textContent='Sizing contribution…';
          const target=before-(reachable.find(row=>row.id===select.value)||reachable[0]).now;
          try{
            const sized=await services.contributionEstimate(station,0,String(target));
            if(!valid()||sequence!==request)return;
            if(sized?.station!==station||sized.current_mw!==quote.current_mw||sized.connections!==quote.connections||sized.cap_mw!==quote.cap_mw||
                typeof sized.additional_mw!=='string'||!/^\d+$/.test(sized.additional_mw)||!/^\d+$/.test(sized.projected_mw)||BigInt(sized.projected_mw)<target)
              throw Error('Refresh the station and player readings.');
            const add=BigInt(sized.additional_mw);
            if(add===0n||add>BigInt(Number.MAX_SAFE_INTEGER))throw Error('Suggested amount is outside the supported contribution range.');
            const covered=short.filter(row=>row.now+BigInt(sized.projected_mw)-before>=0n).length;
            status.textContent=covered+' of '+short.length+' observed shortfalls covered across '+BigInt(quote.connections).toLocaleString()+' station connections.';
            const use=button('Use '+format(add),()=>{
              amount.value=add+' mW';details.open=false;amount.focus();
            });
            use.type='button';use.title=add.toLocaleString()+' mW';result.append(use);
          }catch(error){if(valid()&&sequence===request)status.textContent='Estimate unavailable. '+String(error.message||error);}
        }
        search.oninput=()=>{options();size();};select.onchange=size;await size();
      }catch(error){if(valid())status.textContent='Estimate unavailable. '+String(error.message||error);}
    };
  };

  // A player's headroom already includes its station share. Replace that share once.
  window.ConsoleContributionPlayers=async({host,services,node,button,station,player,guild,before,after,format,current,agreementPeriod,requestCoverage})=>{
    const section=node('section',null,'contribution-players');
    const status=node('p','Reading connected players…');
    status.setAttribute('role','status');
    section.append(node('h4',guild?'Guild '+guild+' at this station':'Your Armada at this station'),status);
    host.append(section);
    try{
      const snapshot=guild?await services.guildDistribution(guild,station):await services.stations(station);
      if(!current()||!section.isConnected)return;
      if(agreementPeriod&&(!Number.isSafeInteger(snapshot?.height)||snapshot.height<=0||BigInt(snapshot.height)<agreementPeriod.start||BigInt(snapshot.height)>agreementPeriod.end)){
        status.textContent='No Armada reading within the agreement period.';return;
      }
      const {rows:balances,missing}=stationBalances(snapshot,station,player,before,guild);
      if(!balances.length&&!missing){status.textContent=(player?'No other ':'No ')+(guild?'guild members':'Armada players')+' observed at this station.';return;}
      const rows=balances.map(row=>({...row,next:row.now+after-before}));
      const source=node('p',null,'muted');
      source.textContent=['Player balances'+(snapshot.height?' · Block '+snapshot.height.toLocaleString():''),
        missing?missing+' incomplete or inconsistent '+(missing===1?'reading':'readings')+' excluded':''].filter(Boolean).join(' · ');
      section.append(source);
      if(!rows.length){status.textContent='No player balances could be compared with this station reading.';return;}

      const short=rows.filter(row=>row.next<0n);
      const recovered=rows.filter(row=>row.now<0n&&row.next>=0n);
      const newlyShort=rows.filter(row=>row.now>=0n&&row.next<0n);
      const changes=[...recovered,...newlyShort];
      const changeText=recovered.length?recovered.length+' would cover demand. ':newlyShort.length?newlyShort.length+' would fall short. ':'';
      status.textContent=changeText+short.length+' of '+rows.length+' would be short after the change.';
      if(agreementPeriod){
        const alreadyShort=short.length-newlyShort.length;
        status.textContent=short.length+' of '+rows.length+(rows.length===1?' observed player':' observed players')+' would be short.'+
          (alreadyShort?' Already short at the current share · '+alreadyShort+'.':rows.length===1?' Currently covers demand.':' All currently cover demand.');
      }
      if(requestCoverage&&short.length){
        const worst=short.reduce((a,b)=>a.next<b.next||(a.next===b.next&&a.id<b.id)?a:b);
        const projection={compared:rows.length,short:short.length,alreadyShort:short.length-newlyShort.length,
          worstId:worst.id,deficit:-worst.next,height:snapshot.height};
        section.append(button('Request expiry coverage in Comms',()=>{
          if(current()&&section.isConnected)requestCoverage(projection);
        }));
      }
      const details=node('details'),summary=node('summary','Compare player balances');
      const filter=node('select');filter.setAttribute('aria-label','Players to compare');
      const groups=[['changed','Shortfall starts or ends',changes],['short','Short after change',short],['all','All compared players',rows]];
      for(const [key,label,items] of groups){
        const option=node('option',label+' · '+items.length);option.value=key;option.disabled=!items.length;filter.append(option);
      }
      filter.value=changes.length?'changed':short.length?'short':'all';
      const find=node('input');find.type='search';find.placeholder='Player name or ID';
      find.setAttribute('aria-label','Find a player in the comparison');find.hidden=rows.length<=10;
      const table=node('table'),head=node('thead'),titles=node('tr'),body=node('tbody');
      table.setAttribute('aria-label',agreementPeriod?'Player power balance at agreement expiry':'Player power balance before and after the proposed contribution');
      for(const title of ['Player','Now','Projected']){const th=node('th',title);th.scope='col';titles.append(th);}
      head.append(titles);table.append(head,body);
      const pager=node('div',null,'actions'),range=node('span');
      range.setAttribute('role','status');
      let page=0;
      const prev=button('Previous',()=>{page--;draw();}),next=button('Next',()=>{page++;draw();});
      pager.append(prev,range,next);
      const balance=mw=>mw===0n?'0 mW':(mw<0n?'−':'+')+format(mw<0n?-mw:mw);
      function draw(){
        const group=groups.find(([key])=>key===filter.value)[2];
        const query=find.value.trim().toLowerCase();
        const ordered=group.filter(row=>row.id.includes(query)||row.name.toLowerCase().includes(query)).sort((a,b)=>a.next===b.next?a.id.localeCompare(b.id,undefined,{numeric:true}):a.next<b.next?-1:1);
        const start=page*10;
        body.replaceChildren();
        for(const row of ordered.slice(start,start+10)){
          const tr=node('tr'),who=node('th'),a=node('a',row.name);
          who.scope='row';a.href='#lab/lookup/object/'+row.id;
          a.onclick=()=>section.closest('dialog')?.close();
          who.append(a);if(row.name!==row.id)who.append(node('small',row.id));
          const now=node('td',balance(row.now)),projected=node('td',balance(row.next),row.next<0n?'power-shortfall':'');
          now.title=row.now.toLocaleString()+' mW';projected.title=row.next.toLocaleString()+' mW';
          tr.append(who,now,projected);body.append(tr);
        }
        prev.hidden=next.hidden=ordered.length<=10;pager.hidden=prev.hidden&&!query;
        prev.disabled=page===0;next.disabled=start+10>=ordered.length;
        range.textContent=ordered.length?(start+1)+'–'+Math.min(start+10,ordered.length)+' of '+ordered.length:'No matching players in this group.';
      }
      filter.onchange=find.oninput=()=>{page=0;draw();};
      details.append(summary,filter,find,table,pager);section.append(details);
      details.ontoggle=()=>{if(details.open)draw();};
    }catch(error){
      if(current()&&section.isConnected)status.textContent=(guild?'Guild':'Armada')+' comparison unavailable. '+String(error.message||error);
    }
  };
})();
