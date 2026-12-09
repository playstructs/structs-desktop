(function(){
 'use strict';
 window.ConsoleGuildReview=async({body,current,guild,services,node,button,facts,action,args,back,before})=>{
  const labels={approve:'admission',deny:'denial',invite:'invitation',invite_revoke:'withdrawal',set_rank:'rank change',kick:'member removal',grant_admin:'administrator grant',revoke_admin:'administrator removal'};
  body.replaceChildren();const status=node('p','Reading action preview…');status.setAttribute('role','status');body.append(status);
  try{const captured=JSON.parse(JSON.stringify(args)),preview=await services.guildPreview(guild.guild_id,action,captured);if(!current())return;if(!labels[action]||preview?.guild_id!==guild.guild_id||preview.action!==action||preview.target!==captured.player)throw Error('Preview does not match this action.');status.textContent='';body.append(node('h3',preview.summary||labels[action]));facts(body,[['Guild',guild.guild_id],['Player',captured.player],['Change',labels[action]]]);
   if(action==='set_rank')facts(body,[['Recorded rank',before?.rank??'Unknown'],['New rank',captured.rank]]);
   if(action==='kick')body.append(node('p','This removes the player’s guild membership. It does not ban them from Matrix rooms.'));
   if(action==='grant_admin'||action==='revoke_admin')body.append(node('p','This changes the player’s direct administrator permission on the guild. Rank-based permissions and Comms roles are separate.'));
   if(preview.impact?.substation)facts(body,[['Destination',preview.impact.substation],['Connections now',preview.impact.connections],['Member share now',window.ConsolePower(preview.impact.share_now_mw)],['Member share after admission',window.ConsolePower(preview.impact.share_after_mw)]]);
   for(const text of [...(preview.problems||[]),...(preview.warnings||[])])body.append(node('p',text,'energy-warning'));
   const controls=node('div',null,'actions'),cancel=button('Back',back),apply=button('Confirm '+labels[action],async()=>{if(apply.disabled)return;apply.disabled=true;cancel.disabled=true;status.textContent='Submitting guild change…';try{const result=await services.guildApply({guildId:guild.guild_id,operator:guild.me?.player_id,action,args:captured,preview,before});if(current())status.textContent='Submitted. '+(result.tx&&result.tx!=='(pending)'?'Transaction '+result.tx:'Transaction confirmation pending.')+' Refresh Guild to read the outcome.';}catch(error){if(current())status.textContent='Outcome needs checking. '+(error.message||error)+' Refresh Guild before another submission.';}});apply.disabled=preview.ok!==true;controls.append(cancel,apply);body.append(controls);
  }catch(error){if(current()){status.textContent=error.message||String(error);body.append(button('Back',back));}}
 };
})();
