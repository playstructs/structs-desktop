(function(){
  'use strict';
  window.ConsoleDeckBounties=async ctx=>{
    const {host,services,node,facts,current,card}=ctx;
    const heading=node('h3',card.title||'Cluster bounties'),status=node('p','Reading contributions…');
    host.append(heading,status);
    try{
      const data=await services.clusterCrews();if(!current())return;
      if(!data?.player_id||!Array.isArray(data.crews))throw Error('Contribution records unavailable.');
      const crews=data.crews,room=node('select'),label=node('label','Contribution'),detail=node('section');
      label.append(room);host.append(label,detail);let revision=0;
      for(const c of crews){const option=node('option',c.name||c.room_id);option.value=c.room_id;room.append(option);}
      const saved=card.params?.room;
      room.value=saved||crews[0]?.room_id||'';
      function show(){
        const request=++revision,crew=crews.find(c=>c.room_id===room.value);
        detail.replaceChildren();
        if(!crew){status.textContent=saved?'Saved contribution unavailable. Choose a current contribution.':'No contributions recorded.';return;}
        status.textContent='';
        const terms=node('details');terms.append(node('summary','Reward terms'));
        if(crew.pay){
          const pay=crew.pay,unit=pay.denom==='ualpha'?'µAlpha':pay.denom;
          const amount=value=>Number.isFinite(value)&&unit?value.toLocaleString(undefined,{maximumFractionDigits:6})+' '+unit:'Unavailable';
          facts(terms,[['Room',crew.room_id],['Automatic payments',pay.enabled===true?'On':pay.enabled===false?'Off':'Unavailable'],
            ['Per difficulty',amount(pay.rate_per_difficulty)],['Per helper per epoch',pay.per_helper_cap===0?'Unlimited':amount(pay.per_helper_cap)],
            ['Epoch cap',pay.epoch_cap===0?'Unlimited':amount(pay.epoch_cap)],['Minimum payout',amount(pay.min_payout)],
            ['Epoch length',pay.epoch_secs==null?null:pay.epoch_secs+' s']]);
          terms.append(ctx.button('Edit reward terms',()=>window.ConsoleRewardTerms({...ctx,operator:data.player_id,guild:data.guild_id,crew,
            onSaved:updated=>{crew.pay=updated;if(current()&&request===revision)show();}})));
        }else terms.append(node('p','Reward terms unavailable.'));
        const ledger=node('section');detail.append(terms,ledger);
        window.ConsoleClusterBounty({...ctx,host:ledger,room:crew.room_id,operator:data.player_id,current:()=>current()&&request===revision});
      }
      room.onchange=show;show();
    }catch(error){if(current())status.textContent='Bounties unavailable. '+String(error.message||error);}
  };
})();
