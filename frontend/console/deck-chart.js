(function(){
 'use strict';
 window.ConsoleDeckChart=({host,services,node,button,current,card})=>{
  const params=card.params||{},status=node('p'),plot=node('section'),controls=node('div',null,'actions');host.replaceChildren(node('h3',card.title||params.name||'Recorded chart'),controls,status,plot);status.setAttribute('role','status');let serial=0,series,seconds;
  const link=node('a','Open Recorded charts');link.href='#lab/charts';controls.append(link);
  let display;try{display=window.ConsoleChartDefinition.describe(params);}catch(e){status.textContent=String(e.message||e);return;}
  async function load(){const token=++serial;refresh.disabled=true;status.textContent='Reading chart…';try{const definition=await window.ConsoleChartDefinition.resolve(params,services);if(!current()||token!==serial)return;series=definition.series;seconds=definition.seconds;const data=await services.chartSeries(series,seconds);if(!current()||token!==serial)return;if(!Array.isArray(data?.series)||data.series.length!==series.length||data.series.some((s,i)=>s.source!==series[i].source||s.metric!==series[i].metric||(s.subject||null)!==(series[i].subject||null)))throw Error('Chart response does not match this section.');plot.replaceChildren();window.ConsoleMetricPlots({host:plot,node,data});status.textContent=window.ConsoleChartDefinition.windowLabel(seconds)+' · Original units. '+definition.notes.join(' ');}catch(e){if(current()&&token===serial){plot.replaceChildren();status.textContent='Chart unavailable. '+String(e.message||e);}}finally{if(current()&&token===serial)refresh.disabled=false;}}
  const refresh=button('Read chart as measured',load);controls.prepend(refresh);
  if(String(params.index||'0')==='1'||params.scale==='log'||display.mode!=='line'){status.textContent='This saved chart uses '+[String(params.index||'0')==='1'?'indexed values':null,params.scale==='log'?'a logarithmic scale':null,display.mode!=='line'?display.mode:null].filter(Boolean).join(', ')+'. Choose Read chart as measured to inspect original-unit readings on linear, stepped plots. Saved settings stay intact.';}else load();
 };
})();
