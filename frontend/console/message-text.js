(function(){
 'use strict';
 let referencePanelId=0;
 const kinds={0:'guild',1:'player',2:'planet',3:'reactor',4:'substation',5:'struct',6:'allocation',9:'fleet',10:'provider',11:'agreement'};
 window.ConsoleMessageTokens=text=>text.matchAll(/https?:\/\/[^\s<>"']+|(?<![\p{L}\p{N}_\/-])(?:0|1|2|3|4|5|6|9|10|11)-\d{1,9}(?![\p{L}\p{N}_\/-])/giu);
 window.ConsoleMessageText=context=>{
  const {node,button,services,text,current}=context;
  const host=node('p',null,'message-body'),body=String(text??'');let at=0;
  let wrapper,panel,expanded;
  function objectLink(id){
    const kind=kinds[id.split('-')[0]],link=node('a',id),ref={kind,id};
    link.href='#lab/lookup/object/'+id;link.title='Inspect '+kind+' '+id;
    link.setAttribute('aria-label',link.title);
    if(button && window.ConsoleObjectSummary){
      if(!wrapper){
        wrapper=node('div',null,'message-body');host.className='message-prose';
        panel=node('div',null,'message-reference');panel.id='message-reference-'+(++referencePanelId);
        wrapper.append(host,panel);
        wrapper.withEditedText=text=>window.ConsoleMessageText({...context,text});
      }
      link.setAttribute('aria-expanded','false');link.setAttribute('aria-controls',panel.id);
    }
    link.onclick=event=>{
      if(!current()||!host.isConnected){event.preventDefault();return;}
      if(event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
      if(!panel){host.closest('dialog')?.close();return;}
      event.preventDefault();
      const close=expanded===link;
      expanded?.setAttribute('aria-expanded','false');expanded=null;panel.replaceChildren();
      if(close)return;
      expanded=link;link.setAttribute('aria-expanded','true');
      const live=()=>current()&&panel.isConnected&&expanded===link;
      panel.append(window.ConsoleObjectSummary({...context,ping:{kind:'status',refs:[ref]},inline:true,current:live}));
    };
    return link;
  }
  for(const match of window.ConsoleMessageTokens(body)){
   if(!/^https?:/i.test(match[0])){
     host.append(document.createTextNode(body.slice(at,match.index)),objectLink(match[0]));
     at=match.index+match[0].length;continue;
   }
   let url=match[0].replace(/[.,!?;:]+$/,'');
   for(const [open,close] of [['(',')'],['[',']'],['{','}']])while(url.endsWith(close)&&url.split(close).length>url.split(open).length)url=url.slice(0,-1);
   try{const parsed=new URL(url);if(!['http:','https:'].includes(parsed.protocol)||!parsed.hostname)continue;}catch{continue;}
   host.append(document.createTextNode(body.slice(at,match.index)));const link=node('a',url),status=node('span');link.href=url;link.title='Open in browser: '+url;link.rel='noopener noreferrer';status.setAttribute('role','status');let opening=false;
   async function open(event){event.preventDefault();event.stopPropagation();if(opening||!current()||!host.isConnected)return;opening=true;status.textContent='';try{await services.commsOpenUrl(url);}catch(error){if(current()&&host.isConnected)status.textContent=' — Could not open link. '+String(error.message||error);}finally{opening=false;}}
   if(window.__BOARD_WEB__){link.target='_blank';const guard=event=>{event.stopPropagation();if(!current()||!host.isConnected)event.preventDefault();};link.onclick=guard;link.onauxclick=guard;}
   else {link.onclick=open;link.onauxclick=event=>{event.preventDefault();if(event.button===1)open(event);};}host.append(link,status);at=match.index+url.length;
  }
  host.append(document.createTextNode(body.slice(at)));if(!wrapper && button)host.withEditedText=text=>window.ConsoleMessageText({...context,text});
  return wrapper||host;
 };
})();
