(function(){
 'use strict';
 window.ConsolePlayerChallenge=({player,services,node,button,current})=>{
  const actions=node('span',null,'player-challenge'),status=node('span');status.setAttribute('role','status');
  const open=button('Challenge player',async()=>{
   if(open.disabled||!current()||!actions.isConnected)return;
   open.disabled=true;status.textContent='Opening battle setup…';
   try{await services.challengePlayer(player);if(current()&&actions.isConnected)status.textContent='Battle setup opened.';}
   catch(error){if(current()&&actions.isConnected)status.textContent=String(error.message||error);}
   finally{if(current()&&actions.isConnected)open.disabled=false;}
  });
  open.title='Prepare a battle for '+player;if(window.__BOARD_WEB__){open.disabled=true;open.textContent='Challenge · desktop only';}actions.append(open,status);return actions;
 };
})();
