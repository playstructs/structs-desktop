(function(){
 'use strict';
 window.ConsoleMessageText=({node,services,text,current})=>{
  const host=node('p',null,'message-body'),body=String(text??'');let at=0;
  for(const match of body.matchAll(/https?:\/\/[^\s<>"']+/gi)){
   let url=match[0].replace(/[.,!?;:]+$/,'');
   for(const [open,close] of [['(',')'],['[',']'],['{','}']])while(url.endsWith(close)&&url.split(close).length>url.split(open).length)url=url.slice(0,-1);
   try{const parsed=new URL(url);if(!['http:','https:'].includes(parsed.protocol)||!parsed.hostname)continue;}catch{continue;}
   host.append(document.createTextNode(body.slice(at,match.index)));const link=node('a',url),status=node('span');link.href=url;link.title='Open in browser: '+url;link.rel='noopener noreferrer';status.setAttribute('role','status');let opening=false;
   async function open(event){event.preventDefault();event.stopPropagation();if(opening||!current()||!host.isConnected)return;opening=true;status.textContent='';try{await services.commsOpenUrl(url);}catch(error){if(current()&&host.isConnected)status.textContent=' — Could not open link. '+String(error.message||error);}finally{opening=false;}}
   link.onclick=open;link.onauxclick=event=>{event.preventDefault();if(event.button===1)open(event);};host.append(link,status);at=match.index+url.length;
  }
  host.append(document.createTextNode(body.slice(at)));return host;
 };
})();
