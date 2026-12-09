(function(){
 'use strict';
 window.ConsoleMessageText=({node,services,text,current})=>{
  const host=node('p',null,'message-body'),body=String(text??'');let at=0;
  for(const match of body.matchAll(/https?:\/\/[^\s<>"']+|(?<![\p{L}\p{N}_\/-])(?:0|1|2|3|4|5|6|9|10|11)-\d{1,9}(?![\p{L}\p{N}_\/-])/giu)){
   if(!/^https?:/i.test(match[0])){const id=match[0],names={0:'guild',1:'player',2:'planet',3:'reactor',4:'station',5:'Struct',6:'allocation',9:'fleet',10:'provider',11:'agreement'},link=node('a',id);link.href='#lab/lookup/object/'+id;link.title='Inspect '+names[id.split('-')[0]]+' '+id;link.setAttribute('aria-label',link.title);link.onclick=event=>{if(!current()||!host.isConnected){event.preventDefault();return;}host.closest('dialog')?.close();};host.append(document.createTextNode(body.slice(at,match.index)),link);at=match.index+id.length;continue;}
   let url=match[0].replace(/[.,!?;:]+$/,'');
   for(const [open,close] of [['(',')'],['[',']'],['{','}']])while(url.endsWith(close)&&url.split(close).length>url.split(open).length)url=url.slice(0,-1);
   try{const parsed=new URL(url);if(!['http:','https:'].includes(parsed.protocol)||!parsed.hostname)continue;}catch{continue;}
   host.append(document.createTextNode(body.slice(at,match.index)));const link=node('a',url),status=node('span');link.href=url;link.title='Open in browser: '+url;link.rel='noopener noreferrer';status.setAttribute('role','status');let opening=false;
   async function open(event){event.preventDefault();event.stopPropagation();if(opening||!current()||!host.isConnected)return;opening=true;status.textContent='';try{await services.commsOpenUrl(url);}catch(error){if(current()&&host.isConnected)status.textContent=' — Could not open link. '+String(error.message||error);}finally{opening=false;}}
   if(window.__BOARD_WEB__){link.target='_blank';const guard=event=>{event.stopPropagation();if(!current()||!host.isConnected)event.preventDefault();};link.onclick=guard;link.onauxclick=guard;}
   else {link.onclick=open;link.onauxclick=event=>{event.preventDefault();if(event.button===1)open(event);};}host.append(link,status);at=match.index+url.length;
  }
  host.append(document.createTextNode(body.slice(at)));return host;
 };
})();
