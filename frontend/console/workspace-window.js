(function(){
 'use strict';
 const header=document.querySelector('.shell-header');if(!header)return;
 const button=document.createElement('button'),status=document.createElement('p');button.type='button';button.textContent='Separate window';button.title='Open this workspace in a separate window';button.className='workspace-window';status.className='workspace-window-status';status.setAttribute('role','status');status.hidden=true;header.append(button);header.after(status);let busy=false;
 const slot=new URLSearchParams(location.search).get('workspace');
 function update(){
  // A roster selection belongs to this window's history entry.
  button.hidden=location.hash==='#energy/margins/roster'||(!!slot&&slot===(location.hash.slice(1).split('/')[0]||'armada'));
  status.hidden=true;
 }
 update();window.addEventListener('hashchange',update);
 button.onclick=async()=>{
  if(busy||button.hidden)return;const route=location.hash.slice(1)||'armada',root=route.split('/')[0];
  if(!(window.ConsoleDestinations||[]).some(d=>d.hash==='#'+root)){status.textContent='Choose a workspace before opening a separate window.';status.hidden=false;return;}
  busy=true;button.disabled=true;status.hidden=true;
  try{
   if(window.__BOARD_WEB__){const url=new URL(location.href);url.searchParams.set('workspace',root);url.hash=route;const opened=window.open(url.href,'structs-console-'+root);if(!opened)throw Error('Allow pop-ups for this site, then try again.');opened.focus();}
   else await window.ConsoleServices.openWorkspaceWindow(route);
  }catch(error){status.textContent=String(error.message||error);status.hidden=false;}
  finally{busy=false;button.disabled=false;}
 };
})();
