/* Remember navigation only. Account data and unfinished actions are re-read by each workspace. */
(function(){
 'use strict';
 const key='structs.console.last-workspace',destinations=new Set((window.ConsoleDestinations||[]).map(d=>d.hash));
 function workspace(hash){if(destinations.has(hash))return hash;const root=hash.split('/')[0];return destinations.has(root)?root:null;}
 if(!location.hash){
  let saved;try{saved=localStorage.getItem(key);}catch{}
  const route=workspace(saved||'')||'#armada';
  history.replaceState(null,'',location.pathname+location.search+route);
 }
 function remember(){const route=workspace(location.hash);if(route)try{localStorage.setItem(key,route);}catch{}}
 window.addEventListener('hashchange',remember);remember();
})();
