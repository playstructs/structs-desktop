(function(){
 'use strict';
 window.ConsoleGuildRank=({guild,services,node,button,inspect,facts})=>inspect('Buy guild rank',(body,current)=>{
  let serial=0;const form=node('form',null,'guild-rank-form'),label=node('label','Target rank'),rank=node('input'),status=node('p'),review=node('section');rank.type='text';rank.inputMode='numeric';label.append(rank);status.setAttribute('role','status');
  const quoteButton=button('Review price',load);quoteButton.type='submit';quoteButton.onclick=null;form.append(label,quoteButton);form.onsubmit=event=>{event.preventDefault();load();};body.append(node('p','Lower rank numbers are better. Purchases use tokens in your vault.'),form,status,review);
  rank.oninput=()=>{serial++;review.replaceChildren();status.textContent='';};
  async function load(){const turn=++serial;review.replaceChildren();const value=rank.value.trim(),target=Number(value);if(!/^\d+$/.test(value)||!Number.isSafeInteger(target)||target<1){status.textContent='Enter a positive whole-number rank.';return;}status.textContent='Reading rank price…';try{
   const q=await services.guildRankQuote(guild.guild_id,target);if(!current()||serial!==turn)return;
   if(q?.guild_id!==guild.guild_id||q.target_rank!==target||!/^\d+$/.test(q.price)||typeof q.price!=='string'||typeof q.balance!=='string'||!/^\d+$/.test(q.balance)||q.denom!=='uguild.'+guild.guild_id||typeof q.member!=='boolean')throw Error('Rank quote is incomplete or does not match this guild.');
   const info=q.denom_info,formatted=amount=>{const value=window.ConsoleTransferDisplayUnits?.(amount,info?.exponent);return value!==null&&value!==undefined&&info?.display_name?value+' '+info.display_name:amount+' '+q.denom;};
   status.textContent='';review.append(node('h3',q.member?'Review rank purchase':'Review guild admission'));facts(review,[['Guild',guild.name||guild.guild_id],['Guild ID',guild.guild_id],['Player',guild.me?.player_id||'Unavailable'],['Current rank',q.member?q.current_rank:'Not a member'],['Target rank',q.target_rank],['Maximum price',formatted(q.price)],['Vault balance',formatted(q.balance)]]);
   if(info?.display_name&&window.ConsoleTransferDisplayUnits?.(q.price,info.exponent)!=null){const exact=node('details');exact.append(node('summary','Exact token amounts'));facts(exact,[['Maximum price',q.price+' '+q.denom],['Vault balance',q.balance+' '+q.denom]]);review.append(exact);}else review.append(node('p','Amounts shown in base token units.'));
   if(!q.member)review.append(node('p','This purchase joins '+guild.guild_id+(q.current_guild_id?' and leaves '+q.current_guild_id:'')+'.'));
   if(q.refusal)review.append(node('p',String(q.refusal),'energy-warning'));
   const confirm=button(q.member?'Buy rank':'Join and buy rank',async()=>{if(confirm.disabled||!current()||serial!==turn)return;confirm.disabled=true;rank.disabled=true;quoteButton.disabled=true;status.textContent='Submitting rank purchase…';try{const result=await services.guildRankPurchase({guildId:guild.guild_id,operator:guild.me?.player_id,quote:q},()=>current()&&serial===turn);if(current()&&serial===turn)status.textContent='Submitted. '+(result.tx&&result.tx!=='(pending)'?'Transaction '+result.tx:'Confirmation pending.')+' Refresh Guild to read the outcome.';}catch(error){if(current()&&serial===turn)status.textContent='Outcome needs checking. '+String(error.message||error)+' Refresh Guild before another purchase.';}},'primary');
   confirm.disabled=q.ok!==true||!guild.me?.player_id;review.append(confirm);
  }catch(error){if(current()&&serial===turn)status.textContent='Rank quote unavailable. '+String(error.message||error);}}
 });
})();
