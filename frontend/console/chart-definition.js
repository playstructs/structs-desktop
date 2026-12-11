/* Resolve saved chart definitions without changing them or borrowing another player's context. */
(function(){
 'use strict';
 const series=(source,metrics,subject=null)=>metrics.map(metric=>({source,metric,subject}));
 const templates={
  RATES:{name:'Energy market',seconds:604800,series:series('market',['best','median','open_capacity_mw','offers'])},
  OFFERS:{name:'Provider rates',seconds:604800,providers:true},
  RESERVES:{name:'My ore',seconds:604800,series:['player','planet','fleet'].map(kind=>({source:'stat',metric:'ore',subject:'{'+kind+'}'}))},
  LOAD:{name:'My power',seconds:86400,series:series('stat',['capacity','load','structs_load'],'{player}')},
  TOKEN:{name:'My guild token',seconds:2592000,series:series('bank',['ratio','collateral','supply'],'{guild}')},
  GALAXY:{name:'Galaxy energy',seconds:604800,series:[...series('galaxy',['capacity','load'],'substation'),...series('galaxy',['fuel'],'reactor')]},
  DEPOSITS:{name:'Galaxy ore',seconds:604800,series:['planet','player','fleet'].map(subject=>({source:'galaxy',metric:'ore',subject}))},
  PULSE:{name:'Chain pulse',seconds:3600,series:series('chain',['chain_tx','events','proofs'])},
  COMBAT:{name:'Combat',seconds:3600,series:series('chain',['raids','combat','transfers'])},
  ACTIVITY:{name:'My activity',seconds:2592000,mode:'bars',series:series('activity',['attacks_made','attacks_taken','raids_as_raider','raids_as_target'],'{player}')},
  TRAFFIC:{name:'Galaxy activity',seconds:604800,mode:'bars',series:series('traffic',['struct_attack','raid_status','fleet_arrive','struct_block_build_start'])}
 };
 function parse(params){
  const list=JSON.parse(params.series||'[]');
  if(!Array.isArray(list)||list.length>8||list.some(s=>!s||typeof s.source!=='string'||!s.source||typeof s.metric!=='string'||!s.metric||s.subject!=null&&typeof s.subject!=='string'))throw Error('This chart needs one to eight valid series.');
  const template=!list.length&&params.template?templates[String(params.template).toUpperCase()]:null;
  if(!list.length&&!template)throw Error(params.template?'Unknown saved chart template.':'This chart has no series.');
  const seconds=Number(params.window||template?.seconds||86400);
  if(!Number.isSafeInteger(seconds)||seconds<60||seconds>2592000)throw Error('Chart time window must be between one minute and 30 days.');
  return {list,template,seconds};
 }
 function displayOptions(params={}){const mode=params.mode||'line',scale=params.scale||'linear',index=String(params.index||'0');if(!['line','area','bars'].includes(mode)||!['linear','log'].includes(scale)||!['0','1'].includes(index))throw Error('Unsupported chart display settings.');return {mode,scale,index};}
 window.ConsoleChartControls=({host,node,value={},onChange})=>{
  const fields={},row=node('div',null,'chart-display');host.append(row);
  for(const [key,label,choices] of [['mode','Chart style',[['line','Stepped line'],['area','Filled area'],['bars','Bars']]],['scale','Axis scale',[['linear','Linear'],['log','Logarithmic']]],['index','Values',[['0','Original units'],['1','Index to 100']]]]){const wrap=node('label',label+' '),select=node('select');select.setAttribute('aria-label',label);for(const [id,text] of choices){const option=node('option',text);option.value=id;select.append(option);}wrap.append(select);row.append(wrap);fields[key]=select;select.onchange=()=>onChange(get());}
  function get(){return Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,v.value]));}
  function set(next){const valid=displayOptions(next);for(const key of Object.keys(fields))fields[key].value=valid[key];}
  set(value);return {get,set};
 };
 window.ConsoleChartDefinition={
  displayOptions,
  listTemplates(){return Object.entries(templates).map(([key,{name}])=>({key,name}));},
  isExplicit(params){try{const {list,template}=parse(params);return !template&&list.length>0&&list.every(s=>{
   if(['market','chain','traffic'].includes(s.source))return s.subject==null||s.subject==='';
   if(s.source==='galaxy')return ['planet','player','struct','fleet','reactor','substation','guild','infusion','allocation','provider','agreement'].includes(s.subject);
   const prefixes={stat:'(?:0|1|2|3|4|5|6|7|9|10|11)',bank:'0',provider:'10',activity:'1',vault:'0'},prefix=prefixes[s.source];return !!prefix&&new RegExp('^'+prefix+'-\\d{1,9}$').test(s.subject||'');
  });}catch{return false;}},
  windowLabel(seconds){for(const [size,unit] of [[86400,'day'],[3600,'hour'],[60,'minute']])if(seconds%size===0){const n=seconds/size;return 'Last '+n+' '+unit+(n===1?'':'s');}return 'Last '+seconds.toLocaleString()+' seconds';},
  describe(params){const {template,seconds}=parse(params);return {seconds,...displayOptions({...params,mode:params.mode||template?.mode||'line'})};},
  async resolve(params,services){
   const {list,template,seconds}=parse(params);let resolved=list,notes=[];
   if(template?.providers){const catalog=await services.chartCatalog(),known=catalog?.sources?.find(s=>s.source==='provider')?.known;if(!Array.isArray(known))throw Error('Provider catalogue unavailable.');const ids=[...new Set(known.filter(id=>typeof id==='string'&&/^10-\d{1,9}$/.test(id)))].sort((a,b)=>Number(a.slice(3))-Number(b.slice(3)));resolved=ids.slice(0,8).map(subject=>({source:'provider',metric:'rate',subject}));if(ids.length>8)notes.push('Showing the first 8 of '+ids.length+' known providers, ordered by ID.');}
   else if(template){resolved=template.series.map(s=>({...s}));}
   if(resolved.some(s=>/^\{/.test(s.subject||''))){
    const me=await services.chartContext();if(!me?.player_id||!/^1-\d{1,9}$/.test(me.player_id))throw Error('Primary player unavailable. Select an account before opening this chart.');
    const fields={'{player}':['player_id','1'],'{planet}':['planet_id','2'],'{fleet}':['fleet_id','9'],'{guild}':['guild_id','0']};
    resolved=resolved.flatMap(s=>{if(!/^\{/.test(s.subject||''))return [s];const field=fields[s.subject];if(!field)throw Error('Unknown chart subject '+s.subject);const id=me[field[0]];if(typeof id!=='string'||!new RegExp('^'+field[1]+'-\\d{1,9}$').test(id)){notes.push('No '+s.subject.slice(1,-1)+' available for '+me.player_id+'.');return [];}return [{...s,subject:id}];});
    notes.unshift('Player '+me.player_id+'.');
   }
   if(!resolved.length)throw Error('No subjects are available for this chart. '+notes.join(' '));
   return {series:resolved.map(s=>({...s,subject:s.subject||null})),seconds,notes};
  }
 };
})();
