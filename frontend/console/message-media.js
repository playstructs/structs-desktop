/* Matrix thumbnails only; the native media service enforces MIME/size limits. */
(function(){
 'use strict';
 window.ConsoleMessageMedia=({node,button,services,inspect,message,network,current})=>{
  const host=node('figure',null,'message-media');if(message.kind!=='image')return host;
  if(typeof message.mxc!=='string'||!/^mxc:\/\/[^/\s]+\/[^\s]+$/.test(message.mxc)){host.append(node('p','Image unavailable: no readable media reference.'));return host;}
  function preview(target,size,visible,expand){let busy=false;const status=node('p'),control=button(size===320?'Show image':'Load larger preview',load);status.setAttribute('role','status');target.append(control,status);
   async function load(){if(busy)return;busy=true;control.disabled=true;status.textContent='Loading image…';try{const result=await services.commsMedia(network.guild_id,message.mxc,size);if(!visible()||!target.isConnected)return;if(!['image/png','image/jpeg','image/gif','image/webp'].includes(result?.mime)||typeof result.data_url!=='string'||!result.data_url.startsWith('data:'+result.mime+';base64,'))throw Error('Image format is unavailable.');const img=node('img');img.alt=message.body||'Shared image';img.decoding='async';img.onload=()=>{if(!visible())return;status.textContent='';control.hidden=true;if(expand&&inspect){const larger=button('Larger preview',()=>inspect(message.body||'Shared image',(body,shown)=>{body.append(node('p','Preview up to 800 pixels. Original-file download is unavailable.','muted'));preview(body,800,()=>shown()&&current(),false);}));target.append(larger);}};img.onerror=()=>{if(!visible())return;img.remove();status.textContent='Image could not be displayed.';control.hidden=false;control.disabled=false;control.textContent='Retry image';};img.src=result.data_url;target.append(img);control.hidden=true;control.disabled=false;}
    catch(error){if(visible()&&target.isConnected){status.textContent=String(error.message||error);control.textContent='Retry image';control.disabled=false;}}
    finally{busy=false;}
   }
  }
  preview(host,320,()=>current()&&host.isConnected,true);return host;
 };
})();
