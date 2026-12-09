/* Native contracts only. No dependency on the legacy card or screen renderers. */
(function () {
  'use strict';
  async function read(command, args) {
    const bridge = window.__TAURI__ && window.__TAURI__.core;
    if (!bridge) throw new Error('Desktop connection unavailable.');
    return bridge.invoke(command, args || {});
  }
  window.ConsoleServices = {
    async armada(fresh = false) {
      const [roster, profiles] = await Promise.all([
        read('mcp_roster', {refreshIfOlderMs:fresh ? 0 : 120000}), read('mcp_profiles_get')
      ]);
      if (!roster || !Array.isArray(roster.rows) || !profiles || !Array.isArray(profiles.profiles)) throw new Error('Armada records were not returned.');
      return {primary:roster.rows.find(r => r.role === 'primary'), rows:roster.rows.filter(r => r.player_id && r.role !== 'primary'), profiles:profiles.profiles.filter(p => p.id && p.id !== 'founder')};
    },
    async assign(plan, changed) {
      const current=await this.armada(true);
      if (!plan.operator || current.primary?.player_id!==plan.operator) throw new Error('Account changed. Reopen the review.');
      if (!current.profiles.some(p=>p.id===plan.target)) throw new Error('Behaviour is no longer available. Reopen the review.');
      const roster=new Map(current.rows.map(r=>[r.player_id,r]));
      if (plan.rows.some(r=>!roster.has(r.id) || (roster.get(r.id).profile || roster.get(r.id).behaviour || roster.get(r.id).role)!==r.before)) throw new Error('Selected assignments changed. Refresh Armada and review again.');
      const report={id:crypto.randomUUID(),operator:plan.operator,target:plan.target,at:Date.now(),rows:plan.rows.map(r=>({...r,state:'Not attempted'}))};
      const save=()=>{localStorage.setItem('structs.console.assignment.'+plan.operator,JSON.stringify(report));changed(report);};
      save();
      for(let offset=0;offset<report.rows.length;offset+=24) {
        if(offset){const observed=await read('mcp_roster',{refreshIfOlderMs:0});if(observed?.rows?.find(r=>r.role==='primary')?.player_id!==plan.operator)throw new Error('Account changed; remaining assignments were not attempted.');}
        const chunk=report.rows.slice(offset,offset+24);
        chunk.forEach(r=>{r.requestId=crypto.randomUUID();r.state='Unconfirmed';});save();
        await Promise.all(chunk.map(async r=>{
          try {const response=await read('mcp_config_set',{domain:'profile',payload:{action:'assign',id:plan.target,player:r.id,request_id:r.requestId}});
            if(!response || response.ok!==true) throw new Error('Assignment acknowledgement was not returned.');
            r.state='Confirmed';r.activity=response.activity || null;
          } catch(e) {r.error=String(e.message || e);}
        }));
        save();
        if(chunk.some(r=>r.state==='Unconfirmed')) break;
      }
      return report;
    },
    capacity: () => read('terminal_replication'),
    activity: id => read('mcp_feed_lines', {subject:{kind:'player',id},limit:100}),
    preview: (ids, behaviour) => read('mcp_behaviour_preview', {ids,behaviour})
  };
})();
