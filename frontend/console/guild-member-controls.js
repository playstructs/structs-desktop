(function(){
 'use strict';
 window.ConsoleGuildMemberControls=({guild,member,services,node,button,inspect,facts})=>inspect('Manage member · '+(member.name||member.player_id),(body,current)=>{
  let generation=0;
  function edit(){generation++;body.replaceChildren();facts(body,[['Guild',guild.guild_id],['Member',member.player_id],['Recorded rank',member.rank??'Unknown']]);
   const form=node('form',null,'rental-form'),label=node('label','New rank'),rank=node('input'),status=node('p');rank.type='number';rank.min='1';rank.step='1';rank.required=true;rank.value=member.rank??'';label.append(rank);const review=button('Review rank change',()=>{});review.type='submit';form.append(label,node('p','Lower numbers have higher standing. Rank 1 is highest.','muted'),review,status);form.onsubmit=e=>{e.preventDefault();const value=Number(rank.value);if(!Number.isSafeInteger(value)||value<1){status.textContent='Enter a positive whole rank.';return;}show('set_rank',{player:member.player_id,rank:value});};body.append(form);
   const grant=guild.grants?.find(g=>g.player_id===member.player_id);body.append(node('h3','Administrator permission'),node('p',member.player_id===guild.owner?'The guild owner has owner authority.':grant?.admin?'Direct administrator permission recorded.':guild.permission_coverage?.direct===true?'No direct administrator permission recorded.':'Direct administrator status unavailable.'));
   if(member.player_id!==guild.owner)body.append(button(grant?.admin?'Review administrator removal':'Review administrator grant',()=>show(grant?.admin?'revoke_admin':'grant_admin',{player:member.player_id})));
   if(member.player_id!==guild.owner&&member.player_id!==guild.me?.player_id){body.append(node('h3','Membership'),button('Review member removal',()=>show('kick',{player:member.player_id})));}
  }
  function show(action,args){const token=++generation;window.ConsoleGuildReview({body,current:()=>current()&&token===generation,guild,services,node,button,facts,action,args,before:action==='set_rank'?{rank:member.rank??null}:undefined,back:edit});}
  edit();
 });
})();
