(function(){
  'use strict';
  const sorts=[
    ['score','Raid score','score',-1],['ore','Stored ore','stored_ore',-1],
    ['shield','Weakest shield','planetary_shield',1],['raid_minutes','Quickest proof','raid_minutes',1]
  ];
  const number=value=>Number.isFinite(value)?value.toLocaleString(undefined,{maximumFractionDigits:1}):'Unknown';
  window.ConsoleDeckTargets=({host,card,services,node,button,inspect,current})=>{
    const controls=node('div',null,'actions'),sort=node('select'),search=node('input'),status=node('p'),content=node('section');
    const refresh=button('Refresh targets',load);
    sort.setAttribute('aria-label','Target sort');search.type='search';search.placeholder='Player, planet or guild';search.setAttribute('aria-label','Find raid targets');
    for(const [id,label] of sorts){const option=node('option',label);option.value=id;sort.append(option);}
    sort.value=card.params?.sort||'score';status.setAttribute('role','status');controls.append(search,sort,refresh);
    host.append(node('h3',card.title||'Raid targets'),controls,status,content);
    let data,page=0;
    search.oninput=sort.onchange=()=>{page=0;draw();};
    function draw(){
      if(!data)return;
      const [, ,field,direction]=sorts.find(s=>s[0]===sort.value);
      const query=search.value.toLowerCase().trim();
      const matches=data.targets.filter(r=>[r.name,r.player_id,r.planet_id,r.guild_id].some(v=>String(v||'').toLowerCase().includes(query)));
      matches.sort((a,b)=>{
        if(!Number.isFinite(a[field]))return Number.isFinite(b[field])?1:0;
        if(!Number.isFinite(b[field]))return -1;
        return direction*(a[field]-b[field]);
      });
      const pages=Math.max(1,Math.ceil(matches.length/25));page=Math.min(page,pages-1);
      status.textContent=matches.length+' of '+data.targets.length+' candidates'+(data.raid?.enabled===false?' · Raid Order off':'');
      content.replaceChildren();
      if(!matches.length){content.append(node('p',data.targets.length?'No matching targets.':'No targets in the recorded scan.'));return;}
      const scroll=node('div',null,'table-scroll'),table=node('table'),head=node('thead'),columns=node('tr'),body=node('tbody');
      for(const label of ['Player / planet','Ore (g)','Shield','Proof (min)','Command defenders','Score','Targeting','Actions']){
        const th=node('th',label);th.scope='col';columns.append(th);
      }
      head.append(columns);table.append(head,body);
      for(const r of matches.slice(page*25,page*25+25)){
        const row=node('tr'),who=node('td'),actions=node('td');
        const player=node('a',r.name||r.player_id);player.href='#lab/lookup/object/'+r.player_id;
        who.append(player,node('small',r.planet_id));
        window.ConsoleMapAction({host:actions,id:r.planet_id,node,button,services});
        if(!r.blocked_by)actions.append(button('Review raid',()=>window.ConsoleRaidReview({planet:r.planet_id,services,node,button,inspect})));
        row.append(who,...[r.stored_ore,r.planetary_shield,r.raid_minutes,r.defenders_on_cmd,r.score].map(v=>node('td',number(v))),
          node('td',r.blocked_by||r.vulnerability_reason||'No recorded blocker'),actions);body.append(row);
      }
      scroll.append(table);content.append(scroll);
      if(pages>1){
        const pager=node('div',null,'pagination'),prev=button('Previous targets',()=>{page--;draw();}),next=button('Next targets',()=>{page++;draw();});
        prev.disabled=!page;next.disabled=page+1===pages;pager.append(prev,node('span','Page '+(page+1)+' of '+pages),next);content.append(pager);
      }
    }
    async function load(){
      refresh.disabled=true;status.textContent='Reading target scan…';
      try{
        const next=await services.combatRelationships();if(!current())return;
        if(!Array.isArray(next?.targets)||!next.targets.every(r=>/^2-\d{1,9}$/.test(r?.planet_id)&&/^1-\d{1,9}$/.test(r.player_id)))throw Error('Invalid target scan.');
        data=next;draw();
      }catch(error){if(current()){data=null;content.replaceChildren();status.textContent='Target scan unavailable. '+String(error.message||error);}}
      finally{if(current())refresh.disabled=false;}
    }
    load();
  };
})();
