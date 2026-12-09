/* Shared language; each host supplies its own visual shell and navigation. */
(function(){
 'use strict';
 const kinds={guild:'0',player:'1',replicant:'1',planet:'2',reactor:'3',allocation:'6',agreement:'11',station:'4',substation:'4',struct:'5',fleet:'9',provider:'10'};
 const names={0:'guild',1:'player',2:'planet',3:'reactor',6:'allocation',11:'agreement',4:'station',5:'Struct',9:'fleet',10:'provider'};
 const aliases={'sell power':'power offer',providers:'provider controls',appearance:'replicant appearance',portraits:'replicant appearance',lab:'growth telemetry',market:'energy market',telemetry:'growth telemetry',aarrr:'growth telemetry',lookup:'data lookup',replication:'replication controls',guild:'guild members'};
 function parse(text){
  const value=String(text||'').trim(),key=value.replace(/^open\s+/i,'').toLowerCase();
  const destination=(window.ConsoleDestinations||[]).find(d=>d.label.toLowerCase()===(aliases[key]||key));
  if(destination)return {...destination,label:'Open '+destination.label};
  const find=/^find\s+player\s+(.+)$/i.exec(value);
  if(find){const query=find[1].trim();if(!query||query.length>120||/[\x00-\x1f\x7f]/.test(query))return null;return {label:'Find player '+query,description:'Search players by name or address',hash:'#lab/lookup/find/'+encodeURIComponent(query)};}
  const match=/^(?:inspect\s+)?(?:(guild|player|replicant|planet|reactor|allocation|agreement|station|substation|struct|fleet|provider)\s+)?((?:0|1|2|3|4|5|6|9|10|11)-\d{1,9})$/i.exec(value);
  if(!match||match[2].length>64)return null;
  const prefix=match[2].split('-')[0],kind=match[1]?.toLowerCase();if(kind&&kinds[kind]!==prefix)return null;
  return {label:'Inspect '+(kind==='replicant'?'Replicant':names[prefix])+' '+match[2],description:'Object details and recorded activity',hash:'#lab/lookup/object/'+match[2]};
 }
 function suggestions(text){
  const query=String(text||'').trim(),direct=parse(query);if(direct)return [direct];
  const search=query.replace(/^open\s*/i,'').toLowerCase();
  return (window.ConsoleDestinations||[]).filter(d=>!search||(d.label+' '+d.description).toLowerCase().includes(search)).map(d=>({...d,label:'Open '+d.label}));
 }
 window.ConsoleCommandSyntax={parse,suggestions};
})();
