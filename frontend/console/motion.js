/* Optional presentation only: removing this script leaves all controls functional. */
(function(){
 'use strict';
 const key='structs-interface-motion-v1',reduced=window.matchMedia?.('(prefers-reduced-motion: reduce)'),active=new Set();let preference='subtle',saved=true,cleanupSettings=()=>{};
 try{if(localStorage.getItem(key)==='off')preference='off';}catch{saved=false;}
 function enabled(){return preference==='subtle'&&!reduced?.matches&&!document.hidden;}
 function cancel(){for(const animation of active)animation.cancel();active.clear();}
 function notify(){document.documentElement.dataset.interfaceMotion=enabled()?'subtle':'off';window.dispatchEvent(new Event('console-motion-change'));}
 function play(target,frames,duration){if(!enabled()||!target?.isConnected||typeof target.animate!=='function')return;for(const animation of [...active])if(animation.effect?.target===target)animation.cancel();const animation=target.animate(frames,{duration,easing:'cubic-bezier(.2,.7,.2,1)',fill:'none'});active.add(animation);animation.onfinish=animation.oncancel=()=>active.delete(animation);}
 window.ConsoleMotion={
  get preference(){return preference;},get reduced(){return !!reduced?.matches;},get saved(){return saved;},get activeCount(){return active.size;},
  set(value){if(!['off','subtle'].includes(value))return;preference=value;try{localStorage.setItem(key,value);saved=true;}catch{saved=false;}if(!enabled())cancel();notify();},
  panel(target){play(target,[{opacity:.7},{opacity:1}],100);},
  selection(target){if(!target)return;const rect=target.getBoundingClientRect();const clip=target.closest('.table-scroll')?.getBoundingClientRect();if(rect.bottom<=Math.max(0,clip?.top??0)||rect.top>=Math.min(innerHeight,clip?.bottom??innerHeight))return;play(target,[{backgroundColor:'#235b58'},{backgroundColor:getComputedStyle(target).backgroundColor}],180);},cancel
 };
 reduced?.addEventListener('change',()=>{if(!enabled())cancel();notify();});document.addEventListener('visibilitychange',()=>{if(document.hidden)cancel();notify();});window.addEventListener('pagehide',cancel);window.addEventListener('storage',event=>{if(event.key!==key)return;preference=event.newValue==='off'?'off':'subtle';if(!enabled())cancel();notify();});notify();
 window.ConsoleInterfaceSettings=({host,node})=>{
  cleanupSettings();
  const section=node('section'),label=node('label','Interface effects '),select=node('select'),status=node('p');select.setAttribute('aria-label','Interface effects');status.setAttribute('role','status');for(const [value,text] of [['subtle','Subtle'],['off','Off']]){const option=node('option',text);option.value=value;select.append(option);}label.append(select);section.append(node('h2','Motion'),label,status,node('p','Subtle adds a brief fade when opening a detail panel and a tint when selecting visible Replicants. Navigation and controls respond immediately.'));host.append(section);
  function update(){if(!section.isConnected){window.removeEventListener('console-motion-change',update);return;}select.value=preference;status.textContent=(reduced?.matches?'Your system requests reduced motion. Effects stay off.':preference==='off'?'Effects are off.':'Subtle effects are on.')+(saved?' Saved on this device.':' This choice could not be saved; it applies to this window.');}
  select.onchange=()=>window.ConsoleMotion.set(select.value);window.addEventListener('console-motion-change',update);cleanupSettings=()=>{window.removeEventListener('console-motion-change',update);window.removeEventListener('hashchange',cleanupSettings);};window.addEventListener('hashchange',cleanupSettings,{once:true});update();
 };
})();
