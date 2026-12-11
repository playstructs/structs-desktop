/* Guild-wide power readings come from one observed block. */
(function(){
  'use strict';
  const stationId = id => /^4-\d{1,9}$/.test(id);
  const playerId = id => /^1-\d{1,9}$/.test(id);
  const amount = value => Number.isSafeInteger(value) && value >= 0;
  function balance(member) {
    if (!stationId(member.substation) || !amount(member.share_mw) ||
        !amount(member.capacity_mw) || !amount(member.draw_mw)) return null;
    const result = member.capacity_mw + member.share_mw - member.draw_mw;
    return Number.isSafeInteger(result) && result === member.headroom_mw ? result : null;
  }
  window.ConsoleGuildDistribution=({host,services,node,button,inspect,current,guildId,intro})=>{
    let generation=0,selected,previousGuild,query='',filter='all',memberPage=0;
    const body=node('section',null,'guild-distribution'),status=node('p');
    status.setAttribute('role','status');host.append(status,body);
    const link=(label,href)=>{const a=node('a',label);a.href=href;return a;};
    async function refresh(){
      const turn=++generation,active=()=>current()&&generation===turn;
      status.textContent='Reading guild distribution…';
      try{
        let id=guildId;
        if(!id){
          const guild=await services.guildOverview();
          if(!active())return;
          if(guild?.ok!==true||!/^0-\d{1,9}$/.test(guild.guild_id))throw Error('No current guild returned.');
          id=guild.guild_id;
        }
        const data=await services.guildDistribution(id);
        if(!active())return;
        if(data?.scope!=='guild:'+id||!Array.isArray(data.cells)||!Array.isArray(data.substations))throw Error('No matching guild observation.');
        paint(id,data);
        status.textContent='';
      }catch(error){
        if(!active())return;
        body.replaceChildren();intro.querySelector('p').textContent='Guild distribution';
        status.textContent='Guild distribution unavailable. '+String(error.message||error);
      }
    }
    function paint(guild,data){
      if(previousGuild!==guild){selected=undefined;memberPage=0;query='';filter='all';previousGuild=guild;}
      const byId=new Map(),members=new Set();
      const observations=new Map(data.substations.map(station=>[station.id,station]));
      for(const m of data.cells){
        if(!playerId(m.id)||members.has(m.id))continue;
        members.add(m.id);
        const id=stationId(m.substation)?m.substation:'';
        if(!byId.has(id))byId.set(id,{id,station:observations.get(id),members:[],short:0,missing:0,worst:0});
        const group=byId.get(id),net=balance(m);
        group.members.push({id:m.id,name:m.name||m.id,net});
        if(net===null)group.missing++;
        else if(net<0){group.short++;group.worst=Math.max(group.worst,-net);}
      }
      const groups=[...byId.values()].sort((a,b)=>b.short-a.short||b.worst-a.worst||b.missing-a.missing||a.id.localeCompare(b.id,undefined,{numeric:true}));
      const label=g=>g.station?.name||(g.id?'Substation '+g.id:'No recorded station');
      const short=groups.reduce((n,g)=>n+g.short,0),missing=groups.reduce((n,g)=>n+g.missing,0);
      for(const group of groups)group.members.sort((a,b)=>(a.net??Infinity)-(b.net??Infinity)||a.name.localeCompare(b.name));
      intro.querySelector('p').replaceChildren(link(data.scope_word&&data.scope_word!==guild?data.scope_word:'Guild '+guild,'#guild/'+guild),document.createTextNode(' · '+(data.height>0?'Block '+data.height.toLocaleString():'Block unavailable')));
      body.replaceChildren();
      const summary=node('section',null,'distribution-summary');
      if(short){
        summary.classList.add('needs-power');
        const title=node('h2',short.toLocaleString()+(short===1?' guild member needs power':' guild members need power'));
        const hardest=groups.reduce((best,g)=>g.worst>best.worst?g:best,groups[0]),leader=hardest.members[0];
        const icon=node('img');icon.src='../img/sui/icon/icon-energy-insufficient.png';icon.alt='';title.prepend(icon);
        const review=button('Inspect member demand',()=>{
          search.value=query='';select.value=filter='all';selected=hardest.id;memberPage=0;filterRows();focusDetail();
        });
        review.classList.add('primary');
        summary.append(title,node('p',leader.name+' needs '+window.ConsolePower(-leader.net)+' more at '+label(hardest)+'.'),review);
      }else summary.append(node('h2',members.size&&!missing?'Member demand is covered':members.size?'No confirmed shortfalls':'No guild members observed'));
      const coverage=node('p',members.size.toLocaleString()+' observed'+(missing?' · '+missing.toLocaleString()+' with incomplete readings':''),'muted');
      summary.insertBefore(coverage,summary.querySelector('button'));body.append(summary);
      if(!groups.length)return;
      const layout=node('div',null,'guild-power-columns'),overview=node('section'),detail=node('section',null,'guild-power-detail');
      body.append(layout);layout.append(overview,detail);
      const heading=node('h2','Stations'),tools=node('div',null,'actions');
      const search=node('input');search.type='search';search.value=query;search.placeholder='Station, player name or ID';search.setAttribute('aria-label','Find station or guild member');
      const select=node('select');select.setAttribute('aria-label','Filter guild stations');
      for(const [value,text] of [['all','All stations'],['short','With shortfalls'],['missing','Incomplete readings']]){
        const option=node('option',text);option.value=value;select.append(option);
      }
      select.value=filter;tools.append(search,select);overview.append(heading,tools);
      const region=node('div',null,'table-scroll');region.tabIndex=0;region.setAttribute('role','region');region.setAttribute('aria-label','Guild station distribution');
      const table=node('table'),head=node('thead'),tr=node('tr'),rows=node('tbody');
      for(const text of ['Station','Short on power','Guild members','Share per connection']){
        const th=node('th',text);th.scope='col';tr.append(th);
      }
      head.append(tr);table.append(head,rows);region.append(table);overview.append(region);
      const empty=node('p','No stations match these filters.');overview.append(empty);
      const standbys=[];
      function focusDetail(){detail.querySelector('h2')?.focus();}
      function choose(group,move){
        if(selected!==group?.id)memberPage=0;
        selected=group?.id;
        for(const row of standbys)row.control.setAttribute('aria-pressed',String(row.group===group));
        detail.replaceChildren();detail.hidden=!group;
        if(!group)return;
        const title=node('h2',label(group));title.tabIndex=-1;detail.append(title);
        if(group.id){
          const observed=[];
          if(amount(group.station?.capacity_mw))observed.push(window.ConsolePower(group.station.capacity_mw)+' station capacity');
          if(amount(group.station?.share_mw))observed.push(window.ConsolePower(group.station.share_mw)+' per connection');
          if(amount(group.station?.connections))observed.push(group.station.connections.toLocaleString()+' total connections');
          if(observed.length)detail.append(node('p',observed.join(' · '),'muted'));
          const actions=node('div',null,'guild-power-actions');
          actions.append(link('Review contribution','#energy/distribution/'+group.id+'/guild/'+guild));
          if(group.short&&window.ConsoleShareReference){
            actions.append(button('Request power in Comms',()=>{
              if(!current())return;
              const affected=group.members.filter(m=>m.net!==null&&m.net<0);
              const relatedIds=affected.length<=3?[guild,...affected.map(m=>m.id)]:[guild];
              window.ConsoleShareReference({id:group.id,name:label(group),kind:'need_power',preferredGuild:guild,relatedIds,
                powerObservation:{scope:'guild',height:data.height,members:affected.map(m=>({id:m.id,headroom_mw:m.net}))},services,node,button,inspect});
            }));
          }
          detail.append(actions);
        }
        const term=query.trim().toLowerCase();
        const matchesStation=label(group).toLowerCase().includes(term)||group.id.includes(term);
        const shown=group.members.filter(m=>matchesStation||matchesMember(m,term));
        const pageSize=12;
        memberPage=Math.min(memberPage,Math.max(0,Math.ceil(shown.length/pageSize)-1));
        const list=node('ul',null,'guild-power-members');
        for(const member of shown.slice(memberPage*pageSize,(memberPage+1)*pageSize)){
          const li=node('li'),who=link(member.name,'#lab/lookup/object/'+member.id);
          if(member.name!==member.id)who.append(node('small',member.id));
          const reading=member.net===null?'Incomplete':window.ConsolePower(Math.abs(member.net))+(member.net<0?' short':' headroom');
          li.append(who,node('span',reading,member.net!==null&&member.net<0?'power-shortfall':''));list.append(li);
        }
        detail.append(list);
        if(shown.length>pageSize){
          const pager=node('div',null,'pagination');
          const turn=(step)=>{memberPage+=step;choose(group,true);};
          const prev=button('Previous',()=>turn(-1)),next=button('Next',()=>turn(1));
          prev.disabled=!memberPage;next.disabled=(memberPage+1)*pageSize>=shown.length;
          pager.append(prev,node('span',(memberPage*pageSize+1)+'–'+Math.min(shown.length,(memberPage+1)*pageSize)+' of '+shown.length),next);detail.append(pager);
        }
        if(move)focusDetail();
      }
      function matchesMember(member,term){return (member.name+' '+member.id).toLowerCase().includes(term);}
      for(const group of groups){
        const row=node('tr'),cell=node('td'),control=button(label(group),()=>choose(group,true));
        cell.append(control);
        if(group.station?.name&&group.station.name!==group.id)cell.append(node('small',group.id));
        const share=group.station?.share_mw;
        row.append(cell,node('td',group.short?group.short.toLocaleString():group.missing?'Unconfirmed':'0',group.short?'power-shortfall':''),
          node('td',group.members.length.toLocaleString()),node('td',amount(share)?window.ConsolePower(share):'Unavailable'));
        rows.append(row);standbys.push({group,row,control});
      }
      function filterRows(){
        const term=query.trim().toLowerCase();
        const visible=[];
        for(const item of standbys){
          const g=item.group;
          const match=(filter==='all'||(filter==='short'?g.short:g.missing))&&
            (label(g).toLowerCase().includes(term)||g.id.includes(term)||g.members.some(m=>matchesMember(m,term)));
          item.row.hidden=!match;if(match)visible.push(g);
        }
        empty.hidden=!!visible.length;region.hidden=!visible.length;
        choose(visible.find(g=>g.id===selected)||visible[0],false);
      }
      search.oninput=()=>{query=search.value;memberPage=0;filterRows();};
      select.onchange=()=>{filter=select.value;memberPage=0;filterRows();};
      filterRows();
    }
    refresh();return refresh;
  };
})();
