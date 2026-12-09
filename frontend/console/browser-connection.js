(function(){
 'use strict';
 if(!window.__BOARD_WEB__)return;
 const banner=document.createElement('section'),message=document.createElement('span'),refresh=document.createElement('button');
 banner.className='browser-connection';banner.setAttribute('role','status');banner.hidden=true;
 refresh.textContent='Refresh view';refresh.onclick=()=>{window.dispatchEvent(new Event('hashchange'));banner.hidden=true;};banner.append(message,refresh);document.querySelector('.shell-header').after(banner);
 let interrupted=false;
 function paint(state){
  if(state==='expired'){interrupted=true;message.textContent='Session expired. Open a fresh access link from the Structs desktop app.';refresh.hidden=true;banner.hidden=false;}
  else if(state==='reconnecting'){interrupted=true;message.textContent='Updates disconnected. Reconnecting…';refresh.hidden=true;banner.hidden=false;}
  else if(state==='connected'&&interrupted){message.textContent='Updates reconnected. Refresh this view to check for missed changes.';refresh.hidden=false;banner.hidden=false;}
 }
 window.addEventListener('structs:browser-connection',event=>paint(event.detail));paint(window.__BOARD_CONNECTION__);
})();
