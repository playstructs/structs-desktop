/* Remember navigation only. Account data and unfinished actions are re-read by each workspace. */
(function(){
 'use strict';
 const destinations=new Set((window.ConsoleDestinations||[]).map(d=>d.hash)),requested=new URLSearchParams(location.search).get('workspace'),slot=requested&&destinations.has('#'+requested)?requested:null,key='structs.console.last-workspace'+(slot?'.'+slot:'');
 function workspace(hash){
  if(/^#decks\/saved\/[A-Za-z0-9_-]{1,40}(?:\/(?:section|tab)\/[A-Za-z0-9_-]{1,40})?$/.test(hash))return hash;
  // Return to the guild workspace on restart. A shared event may have expired.
  const rally=/^(#guild\/0-\d{1,9}\/defence)\/rally\/%24[A-Za-z0-9_.!~*'()%-]{1,762}$/.exec(hash);
  if(rally)return rally[1];
  const station=/^#energy\/(station|distribution)\/(4-\d{1,9})(?:\/guild\/(0-\d{1,9}))?$/.exec(hash);
  if(station)return '#energy/station/'+station[2]+(station[3]?'/guild/'+station[3]:'');
  if(/^#energy\/guild\/0-\d{1,9}$/.test(hash))return hash;
  if(/^#guild\/0-\d{1,9}\/members\/(?:station\/4-\d{1,9}|raid-unread)$/.test(hash))return hash;
  if(/^#guild\/0-\d{1,9}(?:\/(?:members|defence|treasury|services))?$/.test(hash))return hash;if(hash.startsWith('#guild/0-'))return null;if(destinations.has(hash))return hash;const root=hash.split('/')[0];return destinations.has(root)?root:null;}
 if(!location.hash){
  let saved;try{saved=localStorage.getItem(key);}catch{}
  const route=workspace(saved||'')||(slot?'#'+slot:'#armada');
  history.replaceState(null,'',location.pathname+location.search+route);
 }
 function remember(){const route=workspace(location.hash);if(route)try{localStorage.setItem(key,route);}catch{}}
 window.addEventListener('hashchange',remember);window.addEventListener('console-deck-location',remember);remember();
 window.ConsoleWindowRecovery=state=>{
  if(!['adjusted','failed','clear'].includes(state))return;
  document.querySelector('.window-recovery')?.remove();if(state==='clear')return;
  const notice=document.createElement('aside'),message=document.createElement('p'),dismiss=document.createElement('button');notice.className='window-recovery';message.setAttribute('role','status');
  message.textContent=state==='adjusted'?'Console placement was adjusted for the available displays.':'Console placement could not be checked. Use your window controls to move or resize it.';
  dismiss.type='button';dismiss.textContent='Dismiss';dismiss.onclick=()=>notice.remove();notice.append(message,dismiss);
  document.querySelector('.shell-header')?.after(notice);
 };

})();
