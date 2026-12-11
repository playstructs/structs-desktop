(function(){
  'use strict';
  window.StructsGuildPlanPost=({message,network,open})=>{
    const plan=message.guild_plan;
    if(message.redacted||message.kind!=='guild_plan'||!Number.isInteger(plan?.version)||plan.version<1||
       plan.version>=10000||!Array.isArray(plan.settings)||!plan.settings.length||plan.settings.length>16||
       plan.settings.some(line=>typeof line!=='string'||!line.trim()))return null;
    const element=(tag,text)=>{
      const node=document.createElement(tag);
      if(text!==undefined)node.textContent=text;
      return node;
    };
    const post=element('section');
    post.className='guild-plan-post';
    post.append(element('strong','Guild plan '+plan.version));
    if(plan.settings.length===1)post.append(element('p',plan.settings[0]));
    else{
      const details=element('details'),list=element('ol');
      details.append(element('summary',plan.settings.length+' proposed settings'));
      for(const setting of plan.settings)list.append(element('li',setting));
      details.append(list);post.append(details);
    }
    const account=/^(0-\d{1,9})(?:#(1-\d{1,9}))?$/.exec(network||'');
    if(account&&/^\$[!-~]{1,254}$/.test(message.event_id)){
      const route='guild/'+account[1]+'/defence/plan/'+encodeURIComponent(message.event_id)+(account[2]?'/reader/'+account[2]:'');
      const link=element('a','Review in Guild defence');
      link.href=open?'console/index.html#'+route:'#'+route;
      if(open){
        const status=element('span');status.setAttribute('role','status');
        link.onclick=async event=>{
          if(event.button||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
          event.preventDefault();status.textContent='';
          try{await open(route);}catch{status.textContent='Could not open Guild defence. Try again.';}
        };
        post.append(link,status);
      }else post.append(link);
    }
    return post;
  };
})();
