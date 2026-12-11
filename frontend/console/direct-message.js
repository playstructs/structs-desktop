(function(){
 'use strict';
 window.ConsoleDirectMessage=({player,name,services,node,button,inspect,network:origin})=>inspect('Direct conversation',(body,current)=>{
   async function load(){
     body.replaceChildren(node('p','Reading Comms accounts…'));
     try{
       if(!/^1-\d+$/.test(player))throw Error('A player ID is required.');
       const state=await services.commsStatus(origin?.guild_id);
       if(!current())return;
       const networks=(state?.networks||[]).filter(n=>n.logged_in && n.user_id);
       body.replaceChildren(node('h3',name||player));
       if(name && name!==player)body.append(node('p',player));
       const account=origin?networks.find(n=>n.guild_id===origin.guild_id && n.user_id===origin.user_id):null;
       if(origin && !account)throw Error('This conversation’s Comms account is no longer connected.');
       if(!networks.length){body.append(node('p','No connected Comms account is available.'));return;}
       const choice=node('select');
       if(account){
         body.append(node('p','Speaking as '+account.user_id+' · '+(account.guild_name||account.guild_id)));
       }else{
         const label=node('label','Comms account','direct-message-account');
         for(const n of networks){
           const option=node('option',(n.guild_name||n.guild_id)+' · '+n.user_id);
           option.value=n.guild_id;choice.append(option);
         }
         if(networks.some(n=>n.guild_id===state.selected))choice.value=state.selected;
         label.append(choice);body.append(label);
       }
       body.append(node('p','Open the existing direct conversation, or create one and invite this player. You can write your message after it opens.'));
       const status=node('p');status.setAttribute('role','status');
       const open=button('Open direct conversation',async()=>{
         if(open.disabled||!current())return;
         open.disabled=true;choice.disabled=true;status.textContent='Opening conversation…';
         try{
           const network=account||networks.find(n=>n.guild_id===choice.value);
           const result=await services.commsDirect({network,player},current);
           if(!current())return;
           const route='#comms/'+encodeURIComponent(network.guild_id)+'/'+encodeURIComponent(result.room_id);
           status.textContent='Conversation ready.';
           if(location.hash===route)body.closest('dialog')?.close();
           else location.hash=route;
         }catch(error){if(current()){
           status.textContent=String(error.message||error)+' Refresh conversations before retrying.';
           const link=node('a','Open Comms');link.href='#comms';body.append(link);
         }}
       },'primary');
       body.append(open,status);
     }catch(error){if(current())body.replaceChildren(node('p',String(error.message||error)),button('Retry',load));}
   }
   load();
 });
})();
