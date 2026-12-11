(function(){
 'use strict';
 window.ConsoleGuildPublish=({guild,services,node,button,inspect,facts})=>inspect('Publish guild plan',(body,current)=>{
   async function load(){
     body.replaceChildren(node('p','Reading your current strategy…'));
     try{
       const data=await services.guildCommand(guild.guild_id);
       if(!current())return;
       if(data?.guild!==guild.guild_id||data.me?.player!==guild.me?.player_id||!data.me?.rights?.publish||
          !data.rally_room_id||!data.rally_user_id||!Array.isArray(data.draft)||!Array.isArray(data.plans))
         throw Error('Publishing is unavailable for this account and guild conversation.');
       edit(data);
     }catch(error){
       if(current())body.replaceChildren(node('p',String(error.message||error)),button('Retry',load));
     }
   }
   function destination(label,href){
     const link=node('a',label);link.href=href;
     link.onclick=()=>body.closest('dialog')?.close();
     return link;
   }
   function edit(data,selection=new Set()){
     body.replaceChildren(node('p','Choose the settings guild members can adopt for their Orders.'));
     facts(body,[['Guild',guild.name||guild.guild_id],['Publisher',guild.me.player_id]]);
     const list=node('div'),status=node('p');
     status.setAttribute('role','status');
     const review=button('Review publication',()=>reviewPlan(data,selection));
     review.disabled=!selection.size;
     for(const [index,item] of data.draft.entries()){
       const label=node('label',null,'plan-choice'),check=node('input'),text=node('span');
       check.type='checkbox';check.checked=selection.has(index);
       text.append(node('strong',item.words||'Setting description unavailable'),
         node('small',(item.loop||'Orders')+(item.new?' · Different from the latest plan':' · Included in the latest plan')));
       check.onchange=()=>{
         if(check.checked&&selection.size===16){check.checked=false;status.textContent='A plan can contain up to 16 settings.';return;}
         if(check.checked)selection.add(index);else selection.delete(index);
         status.textContent=selection.size+' selected';review.disabled=!selection.size;
       };
       label.append(check,text);list.append(label);
     }
     body.append(list);
     if(!data.draft.length)body.append(node('p','No publishable strategy settings were returned.'));
     body.append(status,review);
   }
   function reviewPlan(data,selection){
     const selected=[...selection].sort((a,b)=>a-b).map(index=>data.draft[index]);
     const title=node('h3','Publish to '+(guild.name||guild.guild_id)+'?');title.tabIndex=-1;
     const list=node('ol'),actions=node('div',null,'actions'),status=node('p');
     status.setAttribute('role','status');
     for(const item of selected)list.append(node('li',item.words));
     const back=button('Edit selection',()=>edit(data,selection));
     const publish=button('Publish plan',async()=>{
       if(publish.disabled||!current())return;
       publish.disabled=back.disabled=true;
       status.textContent='Publishing…';
       try{
         const result=await services.guildPlanPublish({
           guildId:guild.guild_id,operator:guild.me.player_id,original:data,lines:selected.map(item=>item.line)
         },current);
         if(!current())return;
         title.textContent='Plan '+result.version+' published.';
         body.replaceChildren(title,list,actions);
         actions.replaceChildren(
           destination('Open published plan','#guild/'+guild.guild_id+'/defence/plan/'+encodeURIComponent(result.event_id)),
           destination('Open plan in Comms',window.ConsoleCommsLink(guild.guild_id,result.room_id,result.event_id))
         );
         title.focus();
       }catch(error){
         if(!current())return;
         status.textContent=(error.beforeSubmission?'Not published. ':'Publication outcome needs checking. ')+String(error.message||error);
         actions.replaceChildren(error.beforeSubmission?button('Read current strategy',load):
           destination('Check guild plans','#guild/'+guild.guild_id+'/defence'));
       }
     },'primary');
     actions.append(back,publish);
     body.replaceChildren(title,list,node('p','Members choose which settings to adopt for their Orders.'),status,actions);
     title.focus();
   }
   load();
 });
})();
