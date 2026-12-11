(function(){
  'use strict';

  // A player's headroom already includes its station share. Replace that share once.
  window.ConsoleContributionPlayers=async({host,services,node,button,station,player,before,after,format,current})=>{
    const section=node('section',null,'contribution-players');
    const status=node('p','Reading connected players…');
    status.setAttribute('role','status');
    section.append(node('h4','Your Armada at this station'),status);
    host.append(section);
    try{
      const snapshot=await services.stations(station);
      if(!current()||!section.isConnected)return;
      if(snapshot?.scope!=='armada'||!Array.isArray(snapshot.cells))throw Error('Player readings unavailable.');
      const members=snapshot.cells.filter(row=>row?.substation===station&&row.id!==player);
      if(!members.length){status.textContent='No other Armada players observed at this station.';return;}
      const counts=new Map();
      for(const {id} of members)counts.set(id,(counts.get(id)||0)+1);
      const rows=[];
      for(const member of members){
        const {id,share_mw,headroom_mw,capacity_mw,draw_mw}=member;
        if(!/^1-\d{1,9}$/.test(id)||counts.get(id)!==1||!Number.isSafeInteger(headroom_mw)||
          ![share_mw,capacity_mw,draw_mw].every(n=>Number.isSafeInteger(n)&&n>=0))continue;
        const share=BigInt(share_mw),now=BigInt(headroom_mw);
        if(share!==before||BigInt(capacity_mw)+share-BigInt(draw_mw)!==now)continue;
        rows.push({id,name:member.name||id,now,next:now+after-share});
      }
      const missing=members.length-rows.length;
      const source=node('p',null,'muted');
      source.textContent=['Player balances'+(snapshot.height?' · Block '+snapshot.height:''),
        missing?missing+' incomplete or inconsistent '+(missing===1?'reading':'readings')+' excluded':''].filter(Boolean).join(' · ');
      section.append(source);
      if(!rows.length){status.textContent='No player balances could be compared with this station reading.';return;}

      const short=rows.filter(row=>row.next<0n);
      const recovered=rows.filter(row=>row.now<0n&&row.next>=0n);
      const newlyShort=rows.filter(row=>row.now>=0n&&row.next<0n);
      const changes=[...recovered,...newlyShort];
      const changeText=recovered.length?recovered.length+' would cover demand. ':newlyShort.length?newlyShort.length+' would fall short. ':'';
      status.textContent=changeText+short.length+' of '+rows.length+' would be short after the change.';
      const details=node('details'),summary=node('summary','Compare player balances');
      const filter=node('select');filter.setAttribute('aria-label','Players to compare');
      const groups=[['changed','Shortfall starts or ends',changes],['short','Short after change',short],['all','All compared players',rows]];
      for(const [key,label,items] of groups){
        const option=node('option',label+' · '+items.length);option.value=key;option.disabled=!items.length;filter.append(option);
      }
      filter.value=changes.length?'changed':short.length?'short':'all';
      const table=node('table'),head=node('thead'),titles=node('tr'),body=node('tbody');
      table.setAttribute('aria-label','Player power balance before and after the proposed contribution');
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
        const ordered=[...group].sort((a,b)=>a.next===b.next?a.id.localeCompare(b.id,undefined,{numeric:true}):a.next<b.next?-1:1);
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
        pager.hidden=ordered.length<=10;prev.disabled=page===0;next.disabled=start+10>=ordered.length;
        range.textContent=(start+1)+'–'+Math.min(start+10,ordered.length)+' of '+ordered.length;
      }
      filter.onchange=()=>{page=0;draw();};
      details.append(summary,filter,table,pager);section.append(details);
      details.ontoggle=()=>{if(details.open)draw();};
    }catch(error){
      if(current()&&section.isConnected)status.textContent='Armada comparison unavailable. '+String(error.message||error);
    }
  };
})();
