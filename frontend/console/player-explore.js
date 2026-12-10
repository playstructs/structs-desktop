/* First exploration from a Replicant's dossier. The map opens on a confirmed planet ID. */
(function(){
  'use strict';
  window.ConsolePlayerExplore=async({links,player,name,services,node,button,current})=>{
    const status=node('p');
    status.setAttribute('role','status');
    try {
      if(!await services.canExplore(player) || !current())return;
    } catch(error){
      if(current())links.append(node('small','Explore controls unavailable. '+String(error.message||error)));
      return;
    }
    const review=node('section',null,'player-explore');
    const label=name && name!==player ? name+' · '+player : player;
    const open=button('Explore a planet',()=>{
      if(!current() || review.isConnected)return;
      open.disabled=true;
      const confirm=button('Confirm Explore',submit);
      const cancel=button('Cancel',()=>{
        review.remove();open.disabled=false;open.focus();
      });
      const actions=node('div',null,'player-overview-links');
      actions.append(confirm,cancel);
      review.replaceChildren(node('h4','Explore for '+label+'?'),
        node('p','This Replicant will sign for its first planet, fleet and command ship.'),actions,status);
      links.after(review);confirm.focus();

      async function submit(){
        if(!current() || confirm.disabled)return;
        confirm.disabled=true;cancel.remove();status.textContent='Submitting Explore…';
        try {
          const receipt=await services.explorePlayer(player);
          if(!current())return;
          status.textContent=receipt;
        } catch(error){
          if(!current())return;
          status.textContent='Explore could not be confirmed. '+String(error.message||error);
        }
        confirm.remove();
        const result=node('p');result.setAttribute('role','status');
        const check=button('Check planet',readPlanet);
        review.append(result,check);
        async function readPlanet(){
          if(!current() || check.disabled)return;
          check.disabled=true;result.textContent='Checking planet…';
          try {
            const data=await services.playerProfile(player);
            if(!current())return;
            const record=data?.entity?.Player;
            if(data?.player_id!==player || record?.id!==player)throw Error('Player lookup did not match.');
            if(!record.planetId){result.textContent='No planet recorded yet.';return;}
            if(!/^2-\d{1,9}$/.test(record.planetId))throw Error('Invalid planet ID.');
            result.textContent='Planet '+record.planetId;
            check.remove();
            window.ConsoleMapAction({host:review,id:record.planetId,node,button,services});
          } catch(error){
            if(current())result.textContent='Planet unavailable. '+String(error.message||error);
          } finally {check.disabled=false;}
        }
        await readPlanet();
      }
    });
    links.append(open);
  };
})();
