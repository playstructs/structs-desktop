/* Shared language; each host supplies its own visual shell and navigation. */
(function(){
 'use strict';
 const kinds={guild:'0',player:'1',replicant:'1',planet:'2',reactor:'3',allocation:'6',agreement:'11',station:'4',substation:'4',struct:'5',fleet:'9',provider:'10'};
 const names={0:'guild',1:'player',2:'planet',3:'reactor',6:'allocation',11:'agreement',4:'station',5:'Struct',9:'fleet',10:'provider'};
 const aliases={agent:'agent activity',agents:'agent activity',substations:'substation controls','station caps':'substation controls','guild invitations':'guild inbox','membership requests':'guild inbox',access:'access settings','web board':'access settings',policies:'automation settings',protection:'automation settings',prices:'price book',valuations:'price book',engine:'hashing engine',hashing:'hashing engine',notifications:'settings','sell power':'power offer',providers:'provider controls','manage providers':'provider controls',agreements:'your agreements','compare offers':'compare a rental',appearance:'replicant appearance',portraits:'replicant appearance',lab:'growth telemetry',market:'energy market',telemetry:'growth telemetry',aarrr:'growth telemetry',lookup:'data lookup',replication:'replication controls','queue births':'replication queue','queue replicants':'replication queue','replication limits':'replication controls','roster ceiling':'replication controls',guild:'guild members'};
 const orders={harvest:'Harvest',build:'Build',infuse:'Infuse',sweep:'Sweep',replicate:'Replicate',cluster_work:'Cluster work',cluster_sign:'Cluster sign',defend:'Defend',response:'Response',raid:'Raid',patrol:'Patrol',rebuild_losses:'Rebuild losses',delegation:'Delegation',damage_control:'Damage control'};
 function destinationCommand(destination){
  const openLabel='Open '+destination.label;
  if(destination.hash==='#energy/market/compare')return {...destination,key:openLabel};
  return {...destination,label:openLabel};
 }
 function guildViews(id){
  return (window.ConsoleDestinations||[]).filter(d=>d.label.startsWith('Guild ')&&d.hash!=='#guild/inbox')
    .map(d=>({...d,label:'Open '+d.label+' '+id,hash:d.hash==='#energy/guild'?d.hash+'/'+id:d.hash.replace('#guild','#guild/'+id)}));
 }
 function reviewContribution(station,guild){
  return {label:'Review power contribution to '+station+(guild?' for guild '+guild:''),
    description:guild?'Energy · Size a contribution from guild member demand':'Energy · Review your contribution to this station',
    hash:'#energy/distribution/'+station+(guild?'/guild/'+guild:'')};
 }
 function stationPower(id,guild){
  return {label:'Open station power for '+id+(guild?' in guild '+guild:''),
    description:guild?'Energy · Station readings and affected guild members':'Energy · Supply, cap and affected players',
    hash:'#energy/station/'+id+(guild?'/guild/'+guild:'')};
 }
 function stationCommands(id,guild){
  return [
   stationPower(id,guild),
   {label:'Open affected Replicants at '+id,description:'Armada · Station power readings',hash:'#armada/station/'+id+'/affected'},
   reviewContribution(id,guild),
   {label:'Open substation controls for '+id,description:'Energy · Review the per-player power cap',hash:'#energy/substations/'+id},
   {label:'Open provider agreements at '+id,description:'Energy · Your providers and guild providers at this station',hash:'#energy/providers/'+id}
  ];
 }
 const trainingLabels=new Map([
   ['finished','Completed training'],['quit','Started without finishing'],
   ['skipped','Offered without starting'],['none','No training record']
 ]);
 const trainingLabel=key=>trainingLabels.get(key);
 function growthRoute(hash){
  const parts=/^#lab\/growth\/view\/(all|0-\d{1,9})\/(combined|interface|guild|replicant|tutorial)\/(players|everyone)\/(1|7|30|all)\/([0-8])\/(source|gap|rate|incomplete)\/([^/]{1,384})(?:\/history\/(7|30|60)\/(shared|separate)\/([a-z_,]{1,100}))?(?:\/retention\/(\d{4}-\d{2}-\d{2})\/([1-8]))?(?:\/cohort\/(\d{4}-\d{2}-\d{2}))?$/.exec(hash);
  if(!parts)return null;
  const [,guild,compare,population,period,returnWeek,ordering,encoded]=parts;
  let segment;
  try{segment=decodeURIComponent(encoded);}catch{return null;}
  if(!segment.trim()||/[\x00-\x1f\x7f]/.test(segment)||encodeURIComponent(segment)!==encoded)return null;
  const extra={};
  if(parts[8]){
    const keys=parts[10]==='none'?[]:parts[10].split(',');
    const allowed=['new','activations'];
    if(guild==='all'&&compare==='combined'&&population==='players')allowed.push('signup_starts_daily','signup_completions_daily','dau','wau','humans','replicants');
    if(keys.length>6||new Set(keys).size!==keys.length||!keys.every(k=>allowed.includes(k)))return null;
    extra.history={range:parts[8],shared:parts[9]==='shared',keys};
  }
  const joinWeek=value=>{
    const date=new Date(value+'T00:00:00Z');
    return date.getUTCDay()===1&&date.toISOString().slice(0,10)===value;
  };
  if(parts[11]){
    if(compare==='combined'||!joinWeek(parts[11]))return null;
    extra.retentionComparison={week:parts[11],period:parts[12]};
  }
  if(parts[13]){
    if(returnWeek==='1'||!joinWeek(parts[13]))return null;
    extra.pathWeek=parts[13];
  }
  return {filters:{guild:guild==='all'?null:guild,compare:compare==='combined'?null:compare,replicants:population==='everyone'},period,returnWeek,ordering,segment,...extra};
 }
 async function locateStruct(id,read){
  if(!/^5-\d{1,9}$/.test(id))throw Error('Enter a Struct ID.');
  const result=await read([id]);
  const entry=Array.isArray(result?.records)?result.records.find(row=>row?.id===id):null;
  if(entry?.error)throw Error(String(entry.error));
  const record=entry?.record?.Struct;
  if(record?.id!==id)throw Error('The chain did not return Struct '+id+'.');
  const location=record.locationId;
  if(!/^(2|9)-\d{1,9}$/.test(location))throw Error('Struct '+id+' has no recorded planet or fleet location.');
  return location;
 }
 function parse(text,charts=[]){
  const value=String(text||'').trim(),key=value.replace(/^open\s+/i,'').replace(/\s+/g,' ').toLowerCase();
  const growth=/^open growth view (#lab\/growth\/view\/\S+)$/i.exec(value);
  if(growth){
    const view=growthRoute(growth[1]);
    if(!view)return null;
    if(view.pathWeek)return {key:'Open growth view '+growth[1],label:'From join to return · Joined '+view.pathWeek,
      description:'Lab · '+view.segment+' · Week '+(Number(view.returnWeek)||2)+' return',hash:growth[1]};
    if(view.retentionComparison){
      const {week,period}=view.retentionComparison;
      return {key:'Open growth view '+growth[1],label:'Compare week '+period+' retention · Joined '+week,
        description:'Lab · Growth',hash:growth[1]};
    }
    const group=view.filters.compare==='tutorial'?trainingLabel(view.segment):null;
    return {key:'Open growth view '+growth[1],label:'Open growth view · '+(group??view.segment),
      description:'Lab · '+(view.period==='all'?'All recorded joiners':view.period+'-day join window'),hash:growth[1]};
  }
  const guildStation=/^station power for (4-\d{1,9}) in guild (0-\d{1,9})$/.exec(key);
  if(guildStation)return stationPower(guildStation[1],guildStation[2]);
  const contribution=/^review power contribution to (4-\d{1,9}) for guild (0-\d{1,9})$/.exec(key);
  if(contribution)return reviewContribution(contribution[1],contribution[2]);
  const stationMembers=/^open guild members (0-\d{1,9}) at (4-\d{1,9})$/.exec(value.replace(/\s+/g,' ').toLowerCase());
  if(stationMembers)return {label:'Open Guild members '+stationMembers[1]+' at '+stationMembers[2],description:'Guild · Members short on power at this station',hash:'#guild/'+stationMembers[1]+'/members/station/'+stationMembers[2]};
  const guild=/^open guild(?: ([a-z ]+))? (0-\d{1,9})$/i.exec(value.replace(/\s+/g,' '));
  if(guild){
    const label='Open Guild '+(guild[1]||'members')+' '+guild[2];
    return guildViews(guild[2]).find(d=>d.label.toLowerCase()===label.toLowerCase())||null;
  }
  const extension=/^extend\s+agreement\s+(11-\d{1,9})$/i.exec(value);
  if(extension)return {label:'Extend agreement '+extension[1],description:'Energy · Review duration and collateral',hash:'#energy/market/extend/'+extension[1]};
  const request=/^trace\s+request\s+([!-~]{1,128})\s+for\s+(?:player|replicant)\s+(1-\d{1,9})$/i.exec(value);
  if(request)return {label:'Trace request '+request[1]+' for player '+request[2],description:'Lab · Recorded activity for this player and request',hash:'#lab/lookup/request/'+request[2]+'/'+encodeURIComponent(request[1])};
  const message=/^message\s+(?:player|replicant)\s+(1-\d{1,9})$/i.exec(value);
  if(message)return {label:'Message player '+message[1],description:'Comms · Choose an account for a direct conversation',hash:'#comms/player/'+message[1]};
  const trace=/^trace\s+(?:player|replicant)\s+(1-\d{1,9})$/i.exec(value);
  if(trace)return {label:'Trace player '+trace[1],description:'Recorded activity by severity, actor or request',hash:'#armada/trace/'+trace[1]};
  const commandText=value.replace(/\s+/g,' ').toLowerCase();
  const stationId=/(?:^| )(4-\d{1,9})$/.exec(commandText);
  if(stationId){
    const action=stationCommands(stationId[1]).find(command=>command.label.toLowerCase()===commandText);
    if(action)return action;
  }
  const guards=/^inspect\s+planet\s+defences\s+(2-\d{1,9})$/i.exec(value);
  if(guards)return {label:'Inspect planet defences '+guards[1],description:'Spectator · Defending command ships and guards',hash:'#spectator/planet/'+guards[1]+'/guards'};
  const watch=/^(watch\s+planet|follow\s+fleet)\s+((?:2|9)-\d{1,9})$/i.exec(value);
  if(watch){
    const planet=/^watch/i.test(watch[1]),kind=planet?'planet':'fleet',id=watch[2];
    if(kinds[kind]!==id.split('-')[0])return null;
    return {label:(planet?'Watch planet ':'Follow fleet ')+id,description:'Spectator · '+(planet?'Planet activity and raid details':'Fleet location and activity'),hash:'#spectator/'+kind+'/'+id};
  }
  const discussion=/^discuss\s+(planet|fleet)\s+((?:2|9)-\d{1,9})$/i.exec(value);
  if(discussion){
    const kind=discussion[1].toLowerCase(),id=discussion[2];
    if(kinds[kind]!==id.split('-')[0])return null;
    return {label:'Discuss '+kind+' '+id,description:'Comms · Choose an account and open the object conversation',hash:'#comms/object/'+id};
  }
  const unit=/^show\s+struct\s+(5-\d{1,9})\s+on\s+map$/i.exec(value);
  if(unit)return {label:'Show Struct '+unit[1]+' on map',description:window.__BOARD_WEB__?'Spectator · Locate this Struct in the tactical view':'Focus this Struct on its planet or fleet map',hash:'#spectator/struct/'+unit[1],mapId:unit[1]};
  const map=/^open\s+(planet|fleet)\s+map\s+((?:2|9)-\d{1,9})$/i.exec(value);
  if(map){
    const kind=map[1].toLowerCase(),id=map[2];
    if(kinds[kind]!==id.split('-')[0])return null;
    return {label:'Open '+kind+' map '+id,description:window.__BOARD_WEB__?'Open this '+kind+' in Spectator':'Open the game map for this '+kind,hash:'#spectator/'+kind+'/'+id,mapId:id};
  }
  const behaviour=/^inspect\s+behaviour\s+([A-Za-z0-9_-]{1,64})$/i.exec(value);
  if(behaviour)return {label:'Inspect Behaviour '+behaviour[1],description:'Builds, activity rules and defence',hash:'#armada/behaviour/'+behaviour[1]};
  const order=/^(inspect|trace)\s+order\s+(.+?)(?:\s+for\s+((?:[0-6]|9|10|11)-\d{1,9}))?$/i.exec(value);
  if(order){
    const queryText=order[2].trim().replace(/\s+/g,' ').toLowerCase();
    const issues=order[1].toLowerCase()==='trace'&&queryText.endsWith(' failures and skips');
    const query=issues?queryText.slice(0,-' failures and skips'.length):queryText;
    const entry=Object.entries(orders).find(([id,name])=>query===id||query===name.toLowerCase());
    if(!entry||(order[3]&&order[1].toLowerCase()!=='trace'))return null;
    const [id,name]=entry,subject=order[3];
    return order[1].toLowerCase()==='trace'
      ?{label:'Trace Order '+name+(issues?' failures and skips':'')+(subject?' for '+subject:''),description:issues?'Lab · Failed and skipped attempts in the last hour':'Lab · Transaction attempts in the last hour',hash:'#lab/operations/order/'+id+(subject?'/subject/'+subject:'')+(issues?'/issues':'')}
      :{label:'Inspect Order '+name,description:'Settings, limits and activity',hash:'#armada/orders/'+id};
  }
  const chart=/^open\s+chart\s+(.+)$/i.exec(value);if(chart){const query=chart[1].trim(),saved=charts.find(c=>String(c.name||'').toLowerCase()===query.toLowerCase())||charts.find(c=>c.word&&String(c.word).toLowerCase()===query.toLowerCase()),name=saved?String(saved.name):query;if(name.length>40||! /^[\p{L}\p{N} _-]+$/u.test(name))return null;return {label:'Open chart '+name,description:'Saved chart',hash:'#lab/charts/saved/'+encodeURIComponent(name)};}
  const destination=(window.ConsoleDestinations||[]).find(d=>d.label.toLowerCase()===(aliases[key]||key));
  if(destination)return destinationCommand(destination);
  const find=/^find\s+player\s+(.+)$/i.exec(value);
  if(find){const query=find[1].trim();if(!query||query.length>120||/[\x00-\x1f\x7f]/.test(query))return null;return {label:'Find player '+query,description:'Search players by name or address',hash:'#lab/lookup/find/'+encodeURIComponent(query)};}
  const match=/^(?:inspect\s+)?(?:(guild|player|replicant|planet|reactor|allocation|agreement|station|substation|struct|fleet|provider)\s+)?((?:0|1|2|3|4|5|6|9|10|11)-\d{1,9})$/i.exec(value);
  if(!match||match[2].length>64)return null;
  const prefix=match[2].split('-')[0],kind=match[1]?.toLowerCase();if(kind&&kinds[kind]!==prefix)return null;
  return {label:'Inspect '+(kind==='replicant'?'Replicant':names[prefix])+' '+match[2],description:'Object details and recorded activity',hash:'#lab/lookup/object/'+match[2]};
 }
 function claims(text){return /^(?:open|inspect|discuss|show\s+struct|extend\s+agreement|message\s+(?:player|replicant)|watch\s+planet|follow\s+fleet|trace\s+(?:player|replicant|request|order)|find\s+player|review\s+power\s+contribution)(?:\s|$)/i.test(String(text||'').trim());}
 function hint(text){
  const value=String(text||'').trim();
  if(/^show\s+struct(?:\s|$)/i.test(value))return 'Show Struct 5-17 on map';
  if(/^extend(?:\s|$)/i.test(value))return 'Extend agreement followed by its ID, such as 11-84';
  if(/^inspect\s+behaviour(?:\s|$)/i.test(value))return 'Inspect Behaviour followed by its profile ID';
  if(/^inspect\s+order(?:\s|$)/i.test(value))return 'Inspect Order Raid · Inspect Order Cluster work';
  if(/^inspect\s+planet\s+defences(?:\s|$)/i.test(value))return 'Inspect planet defences 2-4410';
  if(/^inspect(?:\s|$)/i.test(value))return 'Inspect planet 2-4410 · Inspect Replicant 1-9';
  if(/^message\s+(?:player|replicant)(?:\s|$)/i.test(value))return 'Message player followed by a player ID';
  if(/^watch(?:\s|$)/i.test(value))return 'Watch planet followed by a planet ID, such as 2-4410';
  if(/^discuss(?:\s|$)/i.test(value))return 'Discuss planet 2-4410 · Discuss fleet 9-2';
  if(/^follow(?:\s|$)/i.test(value))return 'Follow fleet followed by a fleet ID, such as 9-2';
  if(/^trace\s+order(?:\s|$)/i.test(value))return 'Trace Order Raid · Trace Order Raid for 5-17';
  if(/^trace\s+request(?:\s|$)/i.test(value))return 'Trace request <request ID> for player <player ID>';
  if(/^trace(?:\s|$)/i.test(value))return 'Trace player followed by a player ID';
  if(/^find(?:\s|$)/i.test(value))return 'Find player followed by a name or address';
  if(/^open\s+(planet|fleet)\s+map(?:\s|$)/i.test(value))return /^open\s+planet/i.test(value)?'Open planet map 2-4410':'Open fleet map 9-2';
  if(/^open\s+guild members\b/i.test(value))return 'Open Guild members 0-1 at 4-7';
  if(/^open\s+station power(?:\s|$)/i.test(value))return 'Open station power for 4-7';
  if(/^open\s+substation controls for(?:\s|$)/i.test(value))return 'Open substation controls for 4-7';
  if(/^open\s+provider agreements(?:\s|$)/i.test(value))return 'Open provider agreements at 4-7';
  if(/^open\s+affected(?:\s|$)/i.test(value))return 'Open affected Replicants at 4-7';
  if(/^review\s+power(?:\s|$)/i.test(value))return 'Review power contribution to 4-7';
  if(/^open\s+chart(?:\s|$)/i.test(value))return 'Open chart followed by its saved name';
  if(/^open(?:\s|$)/i.test(value))return 'Open followed by a workspace name';
  return '';
 }
 function suggestions(text,charts=[]){
  const query=String(text||'').trim(),direct=parse(query,charts);
  const chartSearch=query.replace(/^open\s+chart(?:\s+|$)/i,'').toLowerCase();
  const saved=charts.filter(c=>!chartSearch||(String(c.name)+' '+String(c.word||'')).toLowerCase().includes(chartSearch)).map(c=>{const d=parse('Open chart '+c.name);return d?{...d,description:'Saved chart'+(c.word?' · '+c.word:'')}:null;}).filter(Boolean);
  const guild=/^(?:(?:open\s+)?guild\s+)?(0-\d{1,9})$/i.exec(query);
  if(guild&&direct){
    const views=guildViews(guild[1]);
    const first=[direct,...['members','defence','treasury'].map(view=>views.find(d=>d.label==='Open Guild '+view+' '+guild[1])).filter(Boolean)];
    return [...new Map([...first,...views].map(d=>[d.hash,d])).values(),...saved];
  }
  const player=/^(?:(?:inspect\s+)?(?:player|replicant)\s+)?(1-\d{1,9})$/i.exec(query);
  if(player&&direct)return [direct,parse('Trace player '+player[1]),parse('Message player '+player[1]),...saved];
  const agreement=/^(?:(?:inspect\s+)?agreement\s+)?(11-\d{1,9})$/i.exec(query);
  if(agreement&&direct)return [direct,parse('Extend agreement '+agreement[1]),...saved];
  const showUnit=/^show\s+struct\s+(5-\d{1,9})(?:\s+on(?:\s+m(?:a)?)?)?$/i.exec(query);
  if(showUnit)return [parse('Show Struct '+showUnit[1]+' on map'),...saved];
  const unit=/^(?:inspect\s+)?(?:struct\s+)?(5-\d{1,9})$/i.exec(query);
  if(unit&&direct)return [direct,parse('Show Struct '+unit[1]+' on map'),...saved];
  const station=/^(?:(?:inspect\s+)?(?:substation|station)\s+)?(4-\d{1,9})$/i.exec(query);
  if(station&&direct)return [direct,...stationCommands(station[1]),...saved];
  if(direct&&/^(?:inspect\s+)?(?:planet\s+|fleet\s+)?(?:2|9)-\d{1,9}$/i.test(query)){
    const id=query.split(/\s+/).pop(),kind=id.startsWith('2-')?'planet':'fleet';
    const spectator=parse((kind==='planet'?'Watch planet ':'Follow fleet ')+id);
    const discuss=parse('Discuss '+kind+' '+id);
    const commands=[direct];
    if(!window.__BOARD_WEB__)commands.push(parse('Open '+kind+' map '+id));
    commands.push(spectator,discuss);
    if(kind==='planet')commands.push(parse('Inspect planet defences '+id));
    return [...commands,...saved];
  }
  if(direct){const exact=saved.find(d=>d.hash===direct.hash);return exact?[exact,...saved.filter(d=>d.hash!==direct.hash)]:[...saved,direct];}
  if(/^open\s+chart(?:\s|$)/i.test(query))return saved;
  const order=/^(inspect|trace)\s+order(?:\s+(.*)|$)/i.exec(query);
  if(order){
    const search=(order[2]||'').trim().toLowerCase();
    const matches=[];
    for(const [id,name] of Object.entries(orders)){
      const term=(id+' '+name).toLowerCase();
      if(term.includes(search))matches.push(parse(order[1]+' Order '+id));
      else if(order[1].toLowerCase()==='trace'&&(term+' failures and skips').includes(search))matches.push(parse('Trace Order '+id+' failures and skips'));
    }
    return matches;
  }
  if(/^(?:inspect|find\s+player)(?:\s|$)/i.test(query))return [];
  const search=query.replace(/^open(?:\s+|$)/i,'').toLowerCase();
  const words=search.split(/\s+/);
  const destinations=(window.ConsoleDestinations||[]).filter(d=>{
    const text=(d.label+' '+d.description).toLowerCase();
    return words.every(word=>text.includes(word));
  });
  if(search){
    const rank=d=>d.label.toLowerCase().startsWith(search)?0:words.every(word=>d.label.toLowerCase().includes(word))?1:2;
    destinations.sort((a,b)=>rank(a)-rank(b));
  }
  return destinations.map(destinationCommand).concat(saved);
 }
 function contextForRoute(hash){
  const station=/^#(?:energy\/(?:station|distribution|providers|substations)\/(4-\d{1,9})|armada\/station\/(4-\d{1,9})\/affected)$/.exec(hash);
  const object=/^#(?:lab\/lookup\/object\/((?:[0-6]|9|10|11)-\d{1,9})|spectator\/planet\/(2-\d{1,9})(?:\/guards)?|spectator\/fleet\/(9-\d{1,9})|armada\/trace\/(1-\d{1,9}))$/.exec(hash);
  const guild=/^#guild\/(0-\d{1,9})(?:\/(members|treasury|defence|services|diplomacy|targets|conversations|permissions|administrators|settings))?$/.exec(hash);
  const distribution=/^#energy\/guild\/(0-\d{1,9})$/.exec(hash);
  const unreadRaids=/^#guild\/(0-\d{1,9})\/members\/raid-unread$/.exec(hash);
  if(unreadRaids)return {title:'Guild '+unreadRaids[1]+' · Members without a raid reading',items:guildViews(unreadRaids[1])};
  const membersAt=/^#guild\/(0-\d{1,9})\/members\/station\/(4-\d{1,9})$/.exec(hash);
  const reviewAt=/^#energy\/(?:distribution|station)\/(4-\d{1,9})\/guild\/(0-\d{1,9})$/.exec(hash);
  if(membersAt||reviewAt){
    const guildId=membersAt?.[1]||reviewAt[2],stationId=membersAt?.[2]||reviewAt[1];
    const views=guildViews(guildId);
    const power=views.find(c=>c.hash==='#energy/guild/'+guildId);
    const [readings,affected,contribute]=stationCommands(stationId,guildId);
    return {title:'Guild '+guildId+' · Station '+stationId,items:[
      readings,power,affected,contribute,parse('Open Guild members '+guildId+' at '+stationId),...views.filter(c=>c!==power)
    ].filter(command=>command&&command.hash!==hash)};
  }
  if(distribution||['permissions','administrators','settings'].includes(guild?.[2])){
    const id=(distribution||guild)[1];
    const views=distribution?['members','defence','treasury']:['administrators','rank permissions','settings','members','distribution'];
    const preferred=views.map(view=>parse('Open Guild '+view+' '+id)).filter(Boolean);
    const items=new Map([...preferred,...suggestions(id)].map(c=>[c.hash,c]));
    items.delete(hash);
    return {title:'Guild '+id,items:[...items.values()]};
  }
  const order=/^#(?:armada\/orders\/([a-z_]+)|lab\/operations\/order\/([a-z_]+)(?:\/subject\/((?:[0-6]|9|10|11)-\d{1,9}))?(?:\/issues)?)$/.exec(hash);
  if(order){
    const name=orders[order[1]||order[2]];
    if(!name||typeof name!=='string')return null;
    const suffix=order[3]?' for '+order[3]:'';
    return {title:name+' Order'+suffix,items:['Trace Order '+name+suffix,'Trace Order '+name+' failures and skips'+suffix,'Inspect Order '+name].map(text=>parse(text)).filter(c=>c&&c.hash!==hash)};
  }
  const id=station?.slice(1).find(Boolean)||guild?.[1]||object?.slice(1).find(Boolean);
  if(!id){
    const workspace={
      '#armada':['Armada','Orders','Replication controls','Replication queue'],
      '#energy':['Energy','Your agreements','Compare a rental','Energy production'],
      '#guild':['Guild','Guild defence','Guild treasury','Guild inbox'],
      '#lab':['Lab','Retention','Operations','Data lookup']
    }[hash||'#armada'];
    return Array.isArray(workspace)?{title:workspace[0],items:workspace.slice(1).map(text=>parse(text)).filter(Boolean)}:null;
  }
  const kind=names[id.split('-')[0]];
  const items=suggestions(id).filter(c=>c.mapId||c.hash!==hash);
  return {title:kind[0].toUpperCase()+kind.slice(1)+' '+id,items};
 }
 window.ConsoleCommandSyntax={parse,suggestions,claims,hint,locateStruct,growthRoute,trainingLabel,contextForRoute};
})();
