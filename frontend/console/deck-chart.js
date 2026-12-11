(function(){
 'use strict';
 window.ConsoleDeckChart=({host,services,node,button,current,card,shared=false,compact=false,editorRoute})=>{
  const params=card.params||{},status=node('p'),plot=node('section',null,'deck-chart-plots'),controls=node('div',null,'actions');const heading=node('header',null,'deck-chart-heading');heading.append(node('h3',card.title||params.name||'Recorded chart'));host.replaceChildren(heading,controls,status,plot);status.setAttribute('role','status');let serial=0,series,seconds,lastData=null;
  const link=node('a',editorRoute?'Edit comparison in Lab':'Open Recorded charts');link.href=editorRoute||'#lab/charts';if(compact){const options=node('details',null,'chart-display-options');options.append(node('summary','Chart display'),controls,link);heading.replaceChildren(options);}else heading.append(link);
  if(shared){const provenance=node('p','Read for the named series using this app’s data sources. The owner’s private chart history is not shared.','muted');host.insertBefore(provenance,controls);if(!window.ConsoleChartDefinition.isExplicit(params)){status.textContent='Shared charts need explicit series and subjects.';return;}}
  let display;try{display=window.ConsoleChartDefinition.describe(params);}catch(e){status.textContent=String(e.message||e);return;}
  function syncEditorLink(value){
    if(!editorRoute)return;
    const defaults=window.ConsoleChartDefinition.displayOptions(),query=new URLSearchParams();
    for(const key of ['mode','scale','index'])if(value[key]!==defaults[key])query.set(key,value[key]);
    link.href=editorRoute+(query.size?'?'+query:'');
  }
  const settings=window.ConsoleChartControls({host:controls,node,value:display,onChange:value=>{
    syncEditorLink(value);plot.replaceChildren();
    if(lastData)window.ConsoleMetricPlots({host:plot,node,data:lastData,display:value});
  }});
  syncEditorLink(settings.get());
  async function load(){const token=++serial;refresh.disabled=true;status.textContent='Reading chart…';try{const definition=await window.ConsoleChartDefinition.resolve(params,services);if(!current()||token!==serial)return;series=definition.series;seconds=definition.seconds;const data=await services.chartSeries(series,seconds);if(!current()||token!==serial)return;if(!Array.isArray(data?.series)||data.series.length!==series.length||data.series.some((s,i)=>s.source!==series[i].source||s.metric!==series[i].metric||(s.subject||null)!==(series[i].subject||null)))throw Error('Chart response does not match this section.');plot.replaceChildren();lastData=data;window.ConsoleMetricPlots({host:plot,node,data,display:settings.get()});status.textContent=window.ConsoleChartDefinition.windowLabel(seconds)+'. '+definition.notes.join(' ');}catch(e){if(current()&&token===serial){lastData=null;plot.replaceChildren();status.textContent='Chart unavailable. '+String(e.message||e);}}finally{if(current()&&token===serial)refresh.disabled=false;}}
  const refresh=button('Refresh chart',load);heading.append(refresh);
  load();
 };
})();
