/* Compare the saved activity rules for the Behaviours in an assignment review. */
(function(){
  'use strict';
  const rules=[
    ['auto_defends','Enable automatic defence','Disable automatic defence'],
    ['raids','Enable raids','Disable raids'],
    ['refines','Enable refining','Disable refining'],
    ['sweeps_alpha','Enable Alpha sweeps','Disable Alpha sweeps'],
    ['explore_when_drained_only','Wait for drained reserves to explore','Allow exploration before reserves drain']
  ];

  window.ConsoleAssignmentRules=(rows,target,profiles)=>{
    const counts=new Map();
    for(const row of rows)counts.set(row.before,(counts.get(row.before)||0)+1);
    const byId=new Map(profiles.map(p=>[p.id,p]));
    const snapshot=[...new Set([target,...counts.keys()])].sort().map(id=>{
      const caps=byId.get(id)?.capabilities;
      return [id,...rules.map(([key])=>typeof caps?.[key]==='boolean'?caps[key]:null)];
    });
    const values=new Map(snapshot.map(([id,...flags])=>[id,flags]));
    const proposed=values.get(target),groups=[],unknown=new Set();
    for(const [index,[,on,off]] of rules.entries()){
      const sources=new Set();
      for(const id of counts.keys()){
        if(id===target)continue;
        const before=values.get(id)[index];
        if(before===null||proposed[index]===null)unknown.add(id);
        else if(before!==proposed[index])sources.add(id);
      }
      if(sources.size)groups.push({label:proposed[index]?on:off,sources});
    }
    if(unknown.size)groups.push({label:'Some rules unavailable',sources:unknown});
    for(const group of groups){
      group.count=[...group.sources].reduce((sum,id)=>sum+counts.get(id),0);
    }
    return {snapshot,groups};
  };
})();
