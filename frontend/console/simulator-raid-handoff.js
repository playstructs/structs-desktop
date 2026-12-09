/* Existing Raid Ticket handoff contract, queued without interrupting active battles. */
(function(){
 'use strict';
 window.ConsoleRaidHandoff=({node,button,before,canOpen,onOpen})=>{
  const key='structs.sim.raid',root=node('section',null,'battle-setup'),label=node('p'),status=node('p');let pending=null,stored=null,disposed=false;status.setAttribute('role','status');root.hidden=true;
  const open=button('Open raid analysis',()=>{if(disposed||!pending||!canOpen())return;const request=pending;onOpen(request);consume();pending=null;root.hidden=true;});root.append(node('h2','Raid to analyze'),label,open,button('Dismiss raid',()=>{consume();pending=null;root.hidden=true;}),status);before.before(root);
  function valid(value){if(!value||!/^2-[0-9]{1,9}$/.test(value.planet))throw Error('Choose a valid planet for raid analysis.');if(value.raider!=null&&!/^1-[0-9]{1,9}$/.test(value.raider))throw Error('Invalid lead Replicant.');if(value.seed!=null&&(typeof value.seed!=='string'||value.seed.length>200))throw Error('Invalid raid seed.');const wait=value.wait==null?0:Number(value.wait);if(![0,10,20,40].includes(wait))throw Error('Unsupported raid wait.');return {planet:value.planet,raider:value.raider||null,seed:value.seed||null,wait};}
  function offer(value,raw=null){if(disposed)return false;try{const request=valid(value);pending=request;stored=raw;root.hidden=false;status.textContent='';refresh();return true;}catch(error){root.hidden=false;status.textContent=String(error.message||error);refresh();return false;}}
  function consume(){if(stored){try{if(localStorage.getItem(key)===stored)localStorage.removeItem(key);}catch{}}stored=null;}
  function read(raw){if(!raw||raw.length>4096)return;try{const value=JSON.parse(raw),age=Date.now()-Number(value.at_ms);if(!Number.isFinite(age)||age<0||age>60000)return;offer(value,raw);}catch{}}
  function refresh(){open.disabled=!pending||!canOpen();label.textContent=pending?pending.planet+(pending.raider?' · Lead '+pending.raider:'')+' · '+(pending.wait?'Wait '+pending.wait+' blocks':'No wait')+(canOpen()?'':' · Available after returning to setup'):'';}
  const storage=event=>{if(event.key===key)read(event.newValue);};window.addEventListener('storage',storage);
  window.SimRaidView={open:offer};const query=new URLSearchParams(window.location.search);if(query.has('raid'))offer({planet:query.get('raid'),raider:query.get('raider'),seed:query.get('seed'),wait:query.has('wait')?query.get('wait'):0});else try{read(localStorage.getItem(key));}catch{}
  return {refresh,dispose(){disposed=true;window.removeEventListener('storage',storage);root.remove();}};
 };
})();
