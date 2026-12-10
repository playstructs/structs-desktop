(function(){
 'use strict';
 window.ConsoleEnergyBalance=({host,data,node,power})=>{
  const supply=data.supply_mw,draw=data.draw_mw;
  if(!Number.isFinite(supply)||!Number.isFinite(draw)||supply<0||draw<0)return;
  const section=node('section',null,'energy-balance');section.setAttribute('aria-label','Supply and demand comparison');
  const heading=node('header'),gap=supply-draw;
  heading.append(node('h2','Power balance'),node('strong',power(Math.abs(gap))+(gap<0?' shortfall':' headroom'),gap<0?'power-shortfall':'power-headroom'));section.append(heading);
  const maximum=Math.max(supply,draw,1);
  for(const [label,value,kind] of [['Supply',supply,'supply'],['Demand',draw,'demand']]){
   const row=node('div',null,'balance-row'),track=node('div',null,'balance-track'),fill=node('span',null,'balance-fill '+kind);
   track.setAttribute('aria-hidden','true');fill.style.width=(value/maximum*100)+'%';track.append(fill);
   row.append(node('span',label),track,node('strong',power(value)));section.append(row);
  }
  host.append(section);
  if(!['own_mw','shared_mw','rented_mw'].some(key=>Object.hasOwn(data,key)))return;
  const sources=node('p',null,'balance-sources');
  for(const [label,value] of [['Own',data.own_mw],['Received',data.shared_mw],['Rented',data.rented_mw]])sources.append(node('span',label+' '+power(value)));
  section.append(sources);
 };
})();
