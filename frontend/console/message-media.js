/* Network-scoped Matrix thumbnails; the native media service enforces MIME and size limits. */
(function(){
  'use strict';
  window.ConsoleMessageMedia=({node,button,services,inspect,message,network,current})=>{
    const host=node('figure',null,'message-media');
    if(message.kind!=='image')return host;
    if(typeof message.mxc!=='string'||!/^mxc:\/\/[^/\s]+\/[^\s]+$/.test(message.mxc)){
      host.append(node('p','Image unavailable. The message has no readable media reference.'));
      return host;
    }
    const attached=()=>current()&&host.isConnected;
    function preview(target,size,visible){
      const status=node('p'),control=button('Show image',load);
      status.setAttribute('role','status');target.append(control,status);
      function failed(reason){
        status.textContent=reason;control.textContent='Retry image';control.hidden=false;control.disabled=false;
      }
      async function load(){
        if(control.disabled||!visible())return;
        control.disabled=true;status.textContent='Loading image…';
        try{
          const result=await services.commsMedia(network.guild_id,message.mxc,size);
          if(!visible()||!target.contains(control))return;
          if(!attached()){status.textContent='The original image is no longer available.';control.hidden=true;return;}
          if(!['image/png','image/jpeg','image/gif','image/webp'].includes(result?.mime)||
              typeof result.data_url!=='string'||!result.data_url.startsWith('data:'+result.mime+';base64,')){
            throw Error('Image format is unavailable.');
          }
          const img=node('img');img.alt=message.body||'Shared image';img.decoding='async';
          img.onload=()=>{
            if(!visible()||!target.contains(img))return;
            if(!attached()){img.remove();status.textContent='The original image is no longer available.';return;}
            status.textContent='';
            if(size===320&&inspect){
              const larger=button('Larger preview',()=>{
                if(!attached())return;
                larger.focus();
                inspect(message.body||'Shared image',(body,shown)=>preview(body,800,shown));
              });
              target.append(larger);
            }
          };
          img.onerror=()=>{if(visible()&&target.contains(img)){img.remove();failed('Image could not be displayed.');}};
          target.append(img);control.hidden=true;img.src=result.data_url;
        }catch(error){if(visible()&&target.contains(control))failed(String(error.message||error));}
      }
      if(size===800){control.hidden=true;load();}
    }
    preview(host,320,attached);return host;
  };
})();
